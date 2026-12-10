/* global addEventListener, requestAnimationFrame, WebGL2RenderingContext */
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { identity, placement, subtract, transform } from '../src/core/math.js';
import { bicycleMotion, tirePresentation } from '../src/data/ride-presentation.js';
import { FRONT } from '../src/ride/models.js';
import { bicyclePresentation, bicycleRenderPose } from '../src/render/bicycle-presentation.js';
import { tireContactPoint, tireEffectRates } from '../src/render/tire-effects.js';
import { readBuildManifest } from './build-manifest.mjs';
import { openTestBrowser } from './browser-runner.mjs';

const telemetry = { vehicle: 'bike', speed: 12, throttle: 1, stand: .6, pedalPhase: Math.PI / 2 };
const motion = bicyclePresentation(telemetry, { brakePitch: .04, compression: .02 }, .11, .24, false);
assert.equal(motion.forkTravel, bicycleMotion.maxForkTravel);
assert.ok(motion.rock > .08 && motion.bodyRoll > 0);
assert.deepEqual(bicyclePresentation(telemetry, { brakePitch: .04, compression: .02 }, .11, .24, true),
  { rock: 0, forkTravel: 0, bodyRoll: 0 });
const rig = { pivot: [.483, .756, 0] };
const limbs = { bicycle: identity };
const level = bicycleRenderPose(rig, limbs, identity(), { turn: -.21, travel: 7 });
const dive = bicycleRenderPose(rig, limbs, identity(), { turn: -.21, travel: 7, forkTravel: motion.forkTravel });
assert.notDeepEqual(dive.items[0][1], level.items[0][1], 'The frame must pitch under compression');
assert.deepEqual(dive.items.slice(1, 3), level.items.slice(1, 3), 'Wheel contacts must stay anchored');
const axle = transform(dive.items[4][1], subtract(FRONT, rig.pivot));
assert.ok(axle.slice(0, 3).every((value, index) => Math.abs(value - level.items[2][1][12 + index]) < .0001));
assert.ok(tireEffectRates({ ...telemetry, surfaceKind: 'gravel' }, false).particleRate > 0);
assert.equal(tireEffectRates({ ...telemetry, surfaceKind: 'paved' }, false).particleRate, 0);
assert.ok(tireEffectRates({ ...telemetry, surfaceKind: 'paved', inPuddle: true }, false).particleRate > 0);
assert.ok(tireEffectRates({ ...telemetry, brake: .9, brakeDeceleration: 5 }, true).markStrength > 0);
assert.equal(tireEffectRates({ ...telemetry, slip: .9, hazard: 'water' }, true).markStrength, 0);
const query = { rideElevation: () => 0, flyoverAt: () => 4, surfaceKindAt: () => 'paved' };
assert.equal(tireContactPoint({ root: placement([0, 4, 0]), query, event: {} }, [.65, 0]).point[1], 4 + tirePresentation.markLift);
assert.ok(tireContactPoint({ root: identity(), query, event: {} }, [.65, 0]).point[1] < .1);

function installProbe() {
  const stats = globalThis.presentationStats = {
    feedback: 0, particles: 0, tracks: 0, lenses: 0, streetPasses: 0, closestLightCount: 0, errors: [],
  };
  addEventListener('error', event => stats.errors.push(event.message));
  addEventListener('unhandledrejection', event => stats.errors.push(String(event.reason)));
  const proto = WebGL2RenderingContext.prototype;
  const types = new WeakMap(), streetCounts = new WeakSet(), programs = new WeakMap();
  const { getUniformLocation, getUniformBlockIndex, uniform1i, useProgram, beginTransformFeedback, drawArraysInstanced } = proto;
  proto.getUniformLocation = function (program, name) {
    const location = getUniformLocation.call(this, program, name);
    if (name === 'uFill') types.set(program, 'particles');
    if (name === 'uClock') types.set(program, 'tracks');
    if (name === 'uStreetLightCount' && location) streetCounts.add(location);
    return location;
  };
  proto.getUniformBlockIndex = function (program, name) {
    const result = getUniformBlockIndex.call(this, program, name);
    if (name === 'RidingLights' && result !== this.INVALID_INDEX && !getUniformLocation.call(this, program, 'uStreetLightCount')) {
      types.set(program, 'lenses');
    }
    return result;
  };
  proto.useProgram = function (program) {
    programs.set(this, program);
    return useProgram.call(this, program);
  };
  proto.uniform1i = function (location, count) {
    if (streetCounts.has(location)) {
      stats.streetPasses++;
      stats.closestLightCount = Math.max(stats.closestLightCount, count);
    }
    return uniform1i.call(this, location, count);
  };
  proto.beginTransformFeedback = function (primitive) {
    stats.feedback++;
    return beginTransformFeedback.call(this, primitive);
  };
  proto.drawArraysInstanced = function (mode, first, size, count) {
    const kind = types.get(programs.get(this));
    if (kind) stats[kind] += count;
    return drawArraysInstanced.call(this, mode, first, size, count);
  };
}

async function sample(mode, frames) {
  const f = globalThis.__FORZERO__, { race } = f;
  const advance = race.advance;
  const before = { ...globalThis.presentationStats };
  const lampMode = mode === 'night' || mode === 'sunset';
  if (lampMode) globalThis.presentationStats.closestLightCount = 0;
  f.preferences.weather = lampMode || mode === 'rain' ? mode : 'day';
  f.setActiveWeather(f.preferences.weather);
  f.cameraRevision++;
  let start = lampMode ? 4 : 1395;
  if (mode === 'gravel') {
    const surfaceAt = distance => race.worldQuery.courseSurfaceKind(race.event, f.courseFrame(race.event.path, distance).p);
    start = 0;
    while (start < race.event.path.length - 10 && (surfaceAt(start) !== 'gravel' || surfaceAt(start + 10) !== 'gravel')) start += 2;
    if (start >= race.event.path.length - 10) throw Error('The climb fixture must have a continuous gravel section');
  }
  let step = 0;
  race.advance = function () {
    const distance = lampMode ? start : start + step++ * .255;
    const point = f.courseFrame(race.event.path, distance);
    const rider = race.rider;
    rider.position = f.courseGround(race.event, point.p);
    rider.heading = Math.atan2(point.f[2], point.f[0]);
    rider.speed = lampMode ? 0 : 13.8;
    rider.travel = distance;
    const result = advance.call(this, 1 / 60, { gas: false, brake: mode === 'rain', steering: 0 });
    if (mode === 'rain') {
      rider.slip = .41;
      rider.brake = 1;
      rider.brakeDeceleration = 5.5;
    }
    return result;
  };
  try {
    await new Promise(resolve => {
      function next() {
        if (--frames) requestAnimationFrame(next);
        else resolve();
      }
      requestAnimationFrame(next);
    });
    const stats = globalThis.presentationStats;
    return {
      feedback: stats.feedback - before.feedback, particles: stats.particles - before.particles,
      tracks: stats.tracks - before.tracks, lenses: stats.lenses - before.lenses,
      streetPasses: stats.streetPasses - before.streetPasses, closestLightCount: stats.closestLightCount,
      errors: stats.errors, glError: f.canvas.getContext('webgl2').getError(),
    };
  } finally {
    delete race.advance;
  }
}

const buildDir = resolve(process.env.FORZERO_BUILD_DIR ?? 'dist-v2');
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const { mobile } = readBuildManifest(buildDir, pkg);
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6);
if (out) await mkdir(out, { recursive: true });
const { rpc, close } = await openTestBrowser({ hardwarePreferred: process.argv.includes('--hardware') });
try {
  for (const entry of [
    { layout: 'desktop', file: resolve(buildDir, 'desktop/index.html'), width: 1280, height: 720, mobile: false },
    { layout: 'mobile', file: resolve(buildDir, mobile.file), width: 390, height: 844, mobile: true },
  ]) {
    const { targetId } = await rpc('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await rpc('Target.attachToTarget', { targetId, flatten: true });
    const call = (method, params = {}) => rpc(method, params, sessionId);
    const evaluate = async expression => {
      const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    };
    const waitFor = async (expression, label) => {
      const until = Date.now() + 35_000;
      while (!await evaluate(expression)) {
        assert.ok(Date.now() < until, label + ' timed out');
        await delay(60);
      }
    };
    await call('Page.enable');
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await call('Page.addScriptToEvaluateOnNewDocument', { source: '(' + installProbe.toString() + ')()' });
    await call('Emulation.setDeviceMetricsOverride', {
      width: entry.width, height: entry.height, mobile: entry.mobile, deviceScaleFactor: entry.mobile ? 2 : 1,
    });
    await rpc('Target.activateTarget', { targetId });
    await call('Page.navigate', { url: pathToFileURL(entry.file).href });
    await waitFor('globalThis.__FORZERO__?.ready', entry.layout + ' startup');
    await evaluate(`(() => {
      const f = __FORZERO__;
      Object.assign(f.preferences, { resolution: 'fast', aa: 'fxaa', sound: false, collision: false, cameraView: 'third' });
      f.race.freeRide();
      f.arriveAtStation();
      f.ui.travel.click();
      f.ui.travelChoices.querySelector('[data-destination=shunde2]').click();
    })()`);
    await waitFor("__FORZERO__.activeCampus === 'shunde2' && !__FORZERO__.pendingCampus", entry.layout + ' travel');
    for (const mode of ['rain', 'coast', 'night', 'sunset', 'gravel']) {
      if (mode === 'gravel') await evaluate(`(() => {
        const picker = __FORZERO__.ui.coursePicker;
        picker.value = 'shunde2-climb';
        picker.dispatchEvent(new Event('change'));
      })()`);
      const result = await evaluate('(' + sample.toString() + ')(' + JSON.stringify(mode) + ', 26)');
      assert.equal(result.glError, 0, entry.layout + ' ' + mode);
      assert.deepEqual(result.errors, [], entry.layout + ' ' + mode);
      if (mode === 'rain') assert.ok(result.feedback && result.particles && result.tracks, JSON.stringify(result));
      if (mode === 'gravel') assert.ok(result.feedback && result.particles, JSON.stringify(result));
      if (mode === 'coast') assert.ok(result.tracks, 'Braking marks must remain after releasing the brake');
      if (mode === 'night' || mode === 'sunset') {
        assert.ok(result.lenses && result.streetPasses && result.closestLightCount >= 2, JSON.stringify(result));
      }
      if (out && mode !== 'coast') {
        const { data } = await call('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(out, entry.layout + '-' + mode + '.png'), Buffer.from(data, 'base64'));
      }
    }
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    assert.equal(await evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches"), true);
    const reduced = await evaluate('(' + sample.toString() + ')("rain", 18)');
    assert.equal(reduced.glError, 0);
    assert.equal(reduced.feedback + reduced.particles, 0, 'Reduced motion must suppress moving wheel particles');
    await rpc('Target.closeTarget', { targetId });
    console.log(entry.layout + ' gravel and rain transform feedback, persistent braking marks, dusk/night lamps and reduced motion passed.');
  }
} finally {
  await close();
}
