import assert from 'node:assert/strict';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { createRideServer, loadStaticAssets } from '../server/server.mjs';
import { installStoragePrefix } from '../src/core/browser-storage.js';
import { preferredAudioSampleRate } from '../src/data/interface.js';
import { shunde2Road } from '../src/data/shunde2-road.js';
import { rideCamera } from '../src/render/ride-camera.js';
import {
  buildRidingScene, courseFrame, createWorldQuery, mountainRoads, setActiveCampus,
} from '../src/test-exports.js';
import { park2Path, park2RoadDistance } from '../src/world/maps/shunde2/layout.js';
import { openTestBrowser } from './browser-runner.mjs';

const { from, to } = shunde2Road.mountainGravel;
const roadStart = park2RoadDistance(from - 12);
const roadEnd = park2RoadDistance(to + 16);
const roadProbe = park2Path.rows.filter(row => row.distance >= roadStart && row.distance <= roadEnd);
const roadFrame = station => courseFrame(park2Path, park2RoadDistance(station));
const wetApproach = roadFrame(2394);
setActiveCampus('shunde2');
buildRidingScene('shunde2');
const query = createWorldQuery('shunde2');
const gravelFrame = roadFrame(to - 12);
const grassProbe = [-1, 1].flatMap(sign => [6, 8, 10, 12].map(offset =>
  gravelFrame.p.map((value, axis) => value + sign * offset * gravelFrame.side[axis]))).find(([x, , z]) =>
  query.surfaceKindAt(x, z) === 'grass' && query.safeToRide(x, z));
assert.ok(grassProbe, 'sample near the gravel road must be safe grass');
const shunde = mountainRoads[0];
const [shundeStart, shundeEnd] = shunde.gravel[0];
const shundeRoadProbe = shunde.path.rows.filter(row => row.distance >= shundeStart - 12 && row.distance <= shundeEnd + 16);

function tapAudio() {
  const { AudioContext, AudioNode, OscillatorNode, GainNode, BiquadFilterNode } = globalThis;
  if ('setSinkId' in AudioContext.prototype) {
    // Keep rendering PCM on hosted browsers without a physical audio device.
    const startup = { contexts: [], switches: 0 };
    globalThis.audioStartup = startup;
    globalThis.AudioContext = class extends AudioContext {
      constructor(options) {
        super({ ...options, sinkId: { type: 'none' } });
        startup.contexts.push(options);
        startup.context = this;
      }
      setSinkId() {
        startup.switches++;
        return Promise.resolve();
      }
    };
  }

  // Freehub ticks and landing impacts are brief. Latch their PCM on the audio
  // thread while SwiftShader can occupy the browser thread for several ticks.
  function registerPeakMeter() {
    class PeakMeter extends globalThis.AudioWorkletProcessor {
      constructor() {
        super();
        this.window = new Float32Array(2048);
        this.port.onmessage = ({ data }) => {
          if (data === 'start') {
            this.window.fill(0);
            this.offset = this.power = this.frames = this.peak = 0;
          }
          this.active = data === 'start';
          this.port.postMessage(this.peak);
        };
      }
      process([input], [output]) {
        if (!this.active) return true;
        const signal = input[0], count = output[0].length;
        for (let i = 0; i < count; i++) {
          const square = (signal?.[i] ?? 0) ** 2;
          this.power -= this.window[this.offset];
          this.window[this.offset] = square;
          this.power += this.window[this.offset];
          this.offset = (this.offset + 1) % this.window.length;
        }
        this.frames += count;
        if (this.frames >= this.window.length) {
          this.peak = Math.max(this.peak, Math.sqrt(Math.max(0, this.power) / this.window.length));
        }
        return true;
      }
    }
    globalThis.registerProcessor('forzero-peak-meter', PeakMeter);
  }

  const connect = AudioNode.prototype.connect;
  const edges = new Map();
  let mixer, freehub, landing;
  const feedsMixer = node => [...edges].some(([source, links]) => source instanceof OscillatorNode && links.has(node));
  AudioNode.prototype.connect = function (destination, ...ports) {
    const result = connect.call(this, destination, ...ports);
    if (destination instanceof AudioNode) {
      if (!edges.has(this)) edges.set(this, new Set());
      edges.get(this).add(destination);
      if (destination === mixer && this instanceof GainNode && feedsMixer(this)) connect.call(this, freehub);
    }
    return result;
  };
  const output = node => [...(edges.get(node) ?? [])][0];
  globalThis.rideAudioProbe = {
    async attach() {
      const nodes = [...edges.keys()];
      const surfaceFilter = nodes.find(node => node instanceof BiquadFilterNode && node.type === 'lowpass');
      const bandpasses = nodes.filter(node => node instanceof BiquadFilterNode && node.type === 'bandpass');
      const slipFilter = bandpasses.sort((a, b) => b.Q.value - a.Q.value)[0];
      const impactFilter = bandpasses.at(-1);
      if (!surfaceFilter || !slipFilter || impactFilter === slipFilter) return false;
      const surface = output(surfaceFilter), skid = output(slipFilter), mixed = output(surface);
      const master = output(mixed);
      const context = mixed.context;
      if (output(skid) !== mixed || !(master instanceof GainNode) ||
          output(master) !== context.destination || context.state !== 'running') return false;
      const silence = context.createGain();
      silence.gain.value = 0;
      connect.call(silence, context.destination);
      const tap = source => {
        const analyser = context.createAnalyser();
        analyser.fftSize = 2048;
        if (source) connect.call(source, analyser);
        connect.call(analyser, silence);
        return analyser;
      };
      const moduleUrl = URL.createObjectURL(new Blob([`(${registerPeakMeter.toString()})()`], { type: 'text/javascript' }));
      try { await context.audioWorklet.addModule(moduleUrl); }
      finally { URL.revokeObjectURL(moduleUrl); }
      const createMeter = () => {
        const node = new globalThis.AudioWorkletNode(context, 'forzero-peak-meter', { channelCount: 1, outputChannelCount: [1] });
        connect.call(node, silence);
        return node;
      };
      freehub = createMeter();
      landing = createMeter();
      connect.call(output(impactFilter), landing);
      mixer = mixed;
      this.channels = { surface: tap(surface), skid: tap(skid), mixed: tap(mixed), output: tap(master) };
      return true;
    },
    async measure({ settle = 330, duration = 300, minFrames = 0 } = {}, trigger) {
      if (settle) await new Promise(resolve => globalThis.requestAnimationFrame(resolve));
      const { context } = this.channels.output;
      const cutoff = performance.now() + 20000;
      const waitForSample = async () => {
        if (performance.now() >= cutoff) throw Error('Web Audio clock stalled at ' + context.currentTime + 's');
        await new Promise(resolve => setTimeout(resolve, 15));
      };
      const meter = (node, command) => new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(Error('PCM meter did not answer ' + command)), 5000);
        node.port.onmessage = ({ data }) => { clearTimeout(timeout); resolve(data); };
        node.port.postMessage(command);
      });

      // Browser and Web Audio clocks can diverge during shader compilation.
      const start = context.currentTime + settle / 1000;
      while (context.currentTime < start) await waitForSample();
      const channels = Object.entries(this.channels);
      const peaks = Object.fromEntries(channels.map(([channel]) => [channel, 0]));
      const samples = new Float32Array(channels[0][1].fftSize);
      await Promise.all([meter(freehub, 'start'), meter(landing, 'start')]);
      trigger?.();
      // The game submits the impact gain from its render callback. Keep the
      // meters armed through that callback before timing the full PCM window.
      if (trigger) {
        await new Promise(resolve => globalThis.requestAnimationFrame(resolve));
        await new Promise(resolve => globalThis.requestAnimationFrame(resolve));
      }
      // The game schedules ticks on render updates. Give it time to emit
      // several under load, then read the latched PCM rather than a snapshot.
      let observedFrames = 0;
      const nextFrame = () => { if (++observedFrames < minFrames) globalThis.requestAnimationFrame(nextFrame); };
      if (minFrames) globalThis.requestAnimationFrame(nextFrame);
      const end = context.currentTime + duration / 1000;
      do {
        for (const [channel, analyser] of channels) {
          analyser.getFloatTimeDomainData(samples);
          const rms = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
          peaks[channel] = Math.max(peaks[channel], rms);
        }
        await waitForSample();
      } while (context.currentTime < end || observedFrames < minFrames);
      [peaks.freehub, peaks.landing] = await Promise.all([meter(freehub, 'stop'), meter(landing, 'stop')]);
      return peaks;
    },
  };
}

function installDriver(road) {
  const game = globalThis.__FORZERO__;
  const { race } = game;
  // Let the packaged game's render loop keep driving Web Audio while the test
  // advances the normal physics in batches between PCM observation windows.
  race.advance = () => {};
  const neutral = { gas: false, brake: false, left: false, right: false, sprint: false };
  const heading = frame => Math.atan2(frame.f[2], frame.f[0]);
  const state = () => {
    const { speed, surfaceKind, brake, throttle, slip, lean, position, heading } = race.rider;
    return { speed, surfaceKind, brake, throttle, slip, lean, position, heading };
  };
  let index = 0;
  globalThis.rideAudioDrive = {
    place(point, direction, speed = 7.2) {
      race.abandon();
      const { rider } = race;
      rider.position = game.courseGround(race.event, point);
      rider.heading = direction;
      rider.speed = speed;
      return this.step(1);
    },
    step(count, input = {}) {
      for (let i = 0; i < count; i++) race.step({ ...neutral, ...input });
      return state();
    },
    begin(frame) {
      index = 0;
      return this.place(frame.p, heading(frame));
    },
    drop(frame, height) {
      this.begin(frame);
      const { rider } = race;
      rider.position[1] += height;
      Object.assign(rider.terrainContact, { front: false, rear: false, verticalSpeed: 0, awaitingLanding: true });
      this.step(1);
      if (rider.terrainContact.front || rider.terrainContact.rear) throw Error('Drop must begin airborne');
    },
    land() {
      const { rider } = race;
      for (let i = 0; i < 100; i++) {
        this.step(1);
        if (rider.terrainContact.landing > 0) {
          const impulse = rider.terrainContact.landing;
          this.step(2);
          if (rider.terrainContact.landing || rider.landingImpulse <= 0) throw Error('Presentation missed a landing between render frames');
          return impulse;
        }
      }
      throw Error('Drop missed the paved road');
    },
    until(surfaceKind) {
      for (let tick = 0; tick < 4800; tick++) {
        const rider = race.rider;
        let nearest = Infinity;
        for (let i = Math.max(0, index - 7); i < Math.min(road.length, index + 25); i++) {
          const [x, , z] = road[i].p;
          const gap = (rider.position[0] - x) ** 2 + (rider.position[2] - z) ** 2;
          if (gap < nearest) { nearest = gap; index = i; }
        }
        const [x, , z] = road[Math.min(road.length - 1, index + 2)].p;
        const error = Math.atan2(z - rider.position[2], x - rider.position[0]) - rider.heading - rider.yawRate * .085;
        const turn = Math.atan2(Math.sin(error), Math.cos(error));
        race.step({ ...neutral, gas: rider.speed < 7.2, brake: rider.speed > 8, left: turn < -.035, right: turn > .035 });
        if (rider.surfaceKind === surfaceKind && rider.terrainContact?.frontSurface === surfaceKind &&
            rider.terrainContact?.rearSurface === surfaceKind) return state();
        if (rider.speed < .04 || index === road.length - 1) break;
      }
      throw Error('Physical ride missed ' + surfaceKind + ' at road row ' + index + ': ' + JSON.stringify(state()));
    },
  };
}

// Relative to full-scale PCM at the analyser. This allows residual smoothing
// noise while requiring an order-of-magnitude separation for active channels.
const quiet = 0.0002;
const audible = 0.002;
const desktop = resolve(process.env.FORZERO_RELEASE_DIR ?? 'dist-v2/desktop');
const assets = await loadStaticAssets(pathToFileURL(resolve(desktop, 'index.html')));
const server = createRideServer({ assets });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
let browser;
try {
  browser = await openTestBrowser({ launchArgs: ['--mute-audio'] });
  const { rpc } = browser;
  const { targetId } = await rpc('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await rpc('Target.attachToTarget', { targetId, flatten: true });
  await rpc('Page.enable', {}, sessionId);
  await rpc('Page.addScriptToEvaluateOnNewDocument', { source: `(${tapAudio.toString()})()` }, sessionId);
  const nav = await rpc('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port }, sessionId);
  assert.ok(!nav.errorText, nav.errorText);
  async function evaluate(expression) {
    const result = await rpc('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  }
  async function wait(expression, label) {
    const until = Date.now() + 30000;
    while (!await evaluate(expression)) {
      assert.ok(Date.now() < until, label);
      await delay(100);
    }
  }
  async function travel(campus) {
    const destination = JSON.stringify('[data-destination="' + campus + '"]');
    await evaluate(`(() => {
      const f = __FORZERO__;
      f.arriveAtStation();
      f.ui.travel.click();
      f.ui.travelChoices.querySelector(${destination}).click();
    })()`);
    await wait(`__FORZERO__.activeCampus === ${JSON.stringify(campus)} && !__FORZERO__.pendingCampus`, 'Cannot reach ' + campus);
  }
  await wait('globalThis.__FORZERO__?.ready', 'Game did not start');
  const startup = await evaluate(`globalThis.audioStartup && ({
    contexts: audioStartup.contexts, switches: audioStartup.switches, state: audioStartup.context?.state
  })`);
  if (startup) assert.deepEqual(startup, {
    contexts: [{ sampleRate: preferredAudioSampleRate }], switches: 0, state: 'suspended',
  }, 'Prepare one suspended context on the default output without switching devices');
  await travel('shunde2');
  await evaluate(`(${installDriver.toString()})(${JSON.stringify(roadProbe)})`);
  await rpc('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 }, sessionId);
  await rpc('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 }, sessionId);
  await wait('rideAudioProbe.attach()', 'Web Audio did not connect the rider mixer to its running output');
  if (startup) assert.ok(await evaluate('audioStartup.contexts.length === 1 && audioStartup.switches === 0'),
    'The first input must reuse the prepared audio output');
  const measure = (options = {}) => evaluate(`rideAudioProbe.measure(${JSON.stringify(options)})`);
  const measureBell = () => evaluate(`(() => {
    dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyB' }));
    return rideAudioProbe.measure({ settle: 0, duration: 300 });
  })()`);
  const changeSound = (volume, enabled) => evaluate(`(({ volume, enabled }) => {
    const game = __FORZERO__;
    game.openSettings();
    const slider = document.getElementById('soundVolume');
    if (volume !== undefined) {
      slider.value = String(volume);
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      if (game.preferences.soundVolume !== volume) throw Error('Sound volume did not update during input');
      const saved = JSON.parse(localStorage.getItem(${JSON.stringify(installStoragePrefix('desktop-6'))} + game.PREF_KEY));
      if (saved?.soundVolume !== volume) throw Error('Sound volume did not persist without a change event');
    }
    if (enabled !== undefined) {
      game.ui.settingsSound.checked = enabled;
      game.ui.settingsSound.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const result = {
      percent: game.preferences.soundVolume, value: slider.value,
      type: slider.type, min: slider.min, max: slider.max, enabled: game.ui.settingsSound.checked,
    };
    game.closeSettings();
    return result;
  })(${JSON.stringify({ volume, enabled })})`);
  const soundControls = (volume, enabled = true) => ({
    percent: volume, value: String(volume), type: 'range', min: '0', max: '100', enabled,
  });
  assert.deepEqual(await changeSound(), soundControls(100));

  const start = await evaluate(`rideAudioDrive.begin(${JSON.stringify(roadFrame(from - 10))})`);
  assert.equal(start.surfaceKind, 'paved');
  const paved = await measure({ minFrames: 12 });
  assert.ok(paved.surface > quiet * 3 && paved.skid < quiet && paved.mixed > quiet * 3, JSON.stringify(paved));
  assert.ok(paved.freehub > audible, 'coasting must emit freewheel PCM ' + JSON.stringify(paved));
  const pedal = await evaluate('rideAudioDrive.step(24, { gas: true })');
  assert.ok(pedal.throttle > .7 && pedal.speed > 2.8);
  assert.ok((await measure()).freehub < quiet, 'pedaling must stop the freewheel');

  const gravelRider = await evaluate("rideAudioDrive.until('gravel')");
  const gravel = await measure();
  assert.ok(gravel.surface > audible && gravel.mixed > audible, JSON.stringify(gravel));
  const after = await evaluate("rideAudioDrive.until('paved')");
  assert.ok(after.speed > 4);
  const pavementAgain = await measure();
  assert.ok(pavementAgain.surface > quiet * 3 && pavementAgain.surface < gravel.surface * .65,
    JSON.stringify({ gravel, pavementAgain }));

  const placeOnGrass = () => evaluate(`rideAudioDrive.place(${JSON.stringify(grassProbe)}, ${Math.atan2(gravelFrame.f[2], gravelFrame.f[0])})`);
  const grassRider = await placeOnGrass();
  assert.equal(grassRider.surfaceKind, 'grass');
  const grass = await measure();
  assert.ok(Math.abs(grass.output / grass.mixed - 1) < .04, JSON.stringify(grass));
  assert.ok(grass.surface > audible && grass.surface < gravel.surface * .7, JSON.stringify({ grass, gravel }));

  const drop = height => evaluate(`rideAudioDrive.drop(${JSON.stringify(roadFrame(from - 12))}, ${height})`);
  await drop(.12);
  const flying = await measure();
  assert.ok(flying.surface < quiet && flying.landing < quiet, JSON.stringify(flying));
  const measureLanding = () => evaluate(`(async () => {
    let impulse;
    const sound = await rideAudioProbe.measure({ settle: 0 }, () => { impulse = rideAudioDrive.land(); });
    return { impulse, sound };
  })()`);
  const { impulse: lightImpulse, sound: lightLanding } = await measureLanding();
  // The airborne pitch lowers the front wheel. Leave enough fall distance
  // for a distinct heavy impact on the same section of road.
  await drop(1);
  const { impulse: heavyImpulse, sound: heavyLanding } = await measureLanding();
  assert.ok(lightImpulse > 0 && heavyImpulse > lightImpulse * 1.5 && lightLanding.landing > quiet &&
    heavyLanding.landing > lightLanding.landing * 1.9, JSON.stringify({ lightImpulse, heavyImpulse, lightLanding, heavyLanding }));
  await evaluate('rideAudioDrive.step(80)');
  assert.ok((await measure()).landing < quiet, 'Landing sound must fade after the impact');

  const seedTurn = `rideAudioDrive.begin(${JSON.stringify(wetApproach)})`;
  const straight = await evaluate(`(() => { ${seedTurn}; return rideAudioDrive.step(4, { brake: true }); })()`);
  assert.ok(straight.brake > 0 && straight.slip === 0 && straight.surfaceKind === 'paved');
  const straightSound = await measure();
  assert.ok(straightSound.skid < quiet, JSON.stringify(straightSound));

  const initialWet = await evaluate(`(() => {
    const f = __FORZERO__;
    f.preferences.weather = 'rain';
    f.setActiveWeather('rain');
    return rideAudioDrive.place(${JSON.stringify(wetApproach.p)}, ${Math.atan2(wetApproach.f[2], wetApproach.f[0])}, 10.2);
  })()`);
  assert.equal(initialWet.slip, 0);
  const wetGrip = await measure();
  const loadingTurn = await evaluate('rideAudioDrive.step(20, { right: true, gas: true })');
  const lightSlip = await measure();
  const sliding = await evaluate('rideAudioDrive.step(23, { right: true, gas: true })');
  assert.ok(sliding.slip > .2 && sliding.surfaceKind === 'paved', JSON.stringify(sliding));
  const wetSlide = await measure();
  assert.ok(loadingTurn.slip < sliding.slip && wetSlide.skid > Math.max(audible, lightSlip.skid * 1.5) && wetGrip.skid < quiet,
    JSON.stringify({ wetSlide, lightSlip, wetGrip }));
  const centered = await evaluate('rideAudioDrive.step(100)');
  assert.ok(centered.slip < .005 && centered.speed > 2.8 && centered.surfaceKind === 'paved', JSON.stringify(centered));
  const recovered = await measure();
  assert.ok(recovered.skid < quiet && recovered.skid < wetSlide.skid / 10, JSON.stringify({ wetSlide, recovered }));
  const stopped = await evaluate('rideAudioDrive.step(240, { brake: true })');
  assert.equal(stopped.speed, 0);
  assert.ok((await measure()).freehub < quiet, 'stopping must silence the freewheel');

  const primary = { phase: 'race', moved: true, rider: { ...gravelRider, vehicle: 'bike', speed: 18, sprinting: true } };
  const regular = rideCamera(primary, 16 / 9, undefined, 1 / 60, 'first', false);
  const reduced = rideCamera(primary, 16 / 9, undefined, 1 / 60, 'first', true);
  for (const field of ['eye', 'target', 'right', 'up', 'back', 'matrix', 'tangent', 'vp']) {
    assert.deepEqual(regular[field], reduced[field], `First-person projection and horizon agree under both motion settings (${field})`);
  }

  assert.ok((await measure()).output < quiet, 'standing still must leave the output quiet before the bell');
  const fullBell = await measureBell();
  assert.ok(fullBell.output > audible && fullBell.mixed < quiet, JSON.stringify(fullBell));
  assert.deepEqual(await changeSound(50), soundControls(50));
  await delay(250);
  const halfBell = await measureBell();
  const bellRatio = halfBell.output / fullBell.output;
  assert.ok(bellRatio > .4 && bellRatio < .6, JSON.stringify({ fullBell, halfBell }));

  await placeOnGrass();
  const halfRide = await measure();
  const assertHalfRide = sample => {
    assert.ok(sample.mixed > quiet * 3 && Math.abs(sample.output / sample.mixed - .5) < .05, JSON.stringify(sample));
  };
  assertHalfRide(halfRide);
  assert.deepEqual(await changeSound(undefined, false), soundControls(50, false));
  assert.ok((await measure()).output < quiet, 'the settings mute must silence the actual output while moving');
  assert.deepEqual(await changeSound(undefined, true), soundControls(50));
  assertHalfRide(await measure());
  assert.deepEqual(await changeSound(0), soundControls(0));
  const zeroRide = await measure();
  assert.ok(zeroRide.mixed > quiet * 3 && zeroRide.output < quiet, JSON.stringify(zeroRide));
  assert.deepEqual(await changeSound(50), soundControls(50));
  await evaluate('__FORZERO__.preferences.weather = "day"');
  await travel('shunde');
  await evaluate(`(${installDriver.toString()})(${JSON.stringify(shundeRoadProbe)})`);
  const shundePaved = await evaluate(`rideAudioDrive.begin(${JSON.stringify(courseFrame(shunde.path, shundeStart - 10))})`);
  assert.equal(shundePaved.surfaceKind, 'paved');
  await evaluate("rideAudioDrive.until('gravel')");
  const shundeGravel = await measure();
  await evaluate("rideAudioDrive.until('paved')");
  const shundeBackToPavement = await measure();
  assert.ok(shundeGravel.surface > audible && shundeBackToPavement.surface > quiet * 3 &&
    shundeBackToPavement.surface < shundeGravel.surface * .65, JSON.stringify({ shundeGravel, shundeBackToPavement }));

  const beforeReload = await evaluate('performance.timeOrigin');
  await rpc('Page.reload', {}, sessionId);
  await wait(`performance.timeOrigin !== ${beforeReload} && globalThis.__FORZERO__?.ready`, 'Game did not reload');
  assert.deepEqual(await changeSound(), soundControls(50), 'the slider and saved sound volume must survive reload');

  console.log('Browser Web Audio PCM:', JSON.stringify({
    paved, gravel, pavementAgain, grass, flying, lightLanding, heavyLanding, straightSound, wetGrip, lightSlip, wetSlide, recovered,
    shundeGravel, shundeBackToPavement, fullBell, halfBell, halfRide, zeroRide,
  }));
  console.log('Shunde and Shunde2 audio, freewheel, wet slip recovery, first-person horizon and saved output volume passed.');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
