import assert from 'node:assert/strict';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { createAppShell, loadStaticAssets } from '../server/server.mjs';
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
    globalThis.AudioContext = class extends AudioContext {
      constructor(options) {
        super({ ...options, sinkId: { type: 'none' } });
      }
    };
  }
  const connect = AudioNode.prototype.connect;
  const edges = new Map();
  let mixer, freehub;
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

  function registerPcmMeter() {
    class PcmMeter extends globalThis.AudioWorkletProcessor {
      constructor({ processorOptions: { channels } }) {
        super();
        this.windows = Array.from({ length: channels }, () => new Float64Array(2048));
        this.sums = new Float64Array(channels);
        this.offset = 0;
        this.port.onmessage = ({ data }) => {
          this.measurement = { ...data, peaks: new Float64Array(channels) };
        };
      }

      process(inputs, outputs) {
        const length = outputs[0][0].length;
        const windowSize = this.windows[0].length;
        for (const [channel, window] of this.windows.entries()) {
          const input = inputs[channel][0];
          let sum = this.sums[channel];
          for (let i = 0; i < length; i++) {
            const offset = (this.offset + i) % windowSize;
            const energy = (input?.[i] ?? 0) ** 2;
            sum += energy - window[offset];
            window[offset] = energy;
          }
          this.sums[channel] = sum;
        }
        this.offset = (this.offset + length) % windowSize;

        const elapsed = globalThis.currentTime + length / globalThis.sampleRate;
        const recording = this.measurement;
        if (recording && elapsed >= recording.start) {
          for (const [channel, sum] of this.sums.entries()) {
            const rms = Math.sqrt(Math.max(0, sum) / windowSize);
            recording.peaks[channel] = Math.max(recording.peaks[channel], rms);
          }
          if (elapsed >= recording.end) {
            this.port.postMessage(recording.peaks);
            this.measurement = null;
          }
        }
        return true;
      }
    }
    globalThis.registerProcessor('forzero-pcm-meter', PcmMeter);
  }

  globalThis.rideAudioProbe = {
    async attach() {
      const nodes = [...edges.keys()];
      const surfaceFilter = nodes.find(node => node instanceof BiquadFilterNode && node.type === 'lowpass');
      const bandpasses = nodes.filter(node => node instanceof BiquadFilterNode && node.type === 'bandpass');
      const slipFilter = bandpasses.sort((a, b) => b.Q.value - a.Q.value)[0];
      if (!surfaceFilter || !slipFilter) return false;
      const surface = output(surfaceFilter), skid = output(slipFilter), mixed = output(surface);
      const master = output(mixed);
      const context = mixed.context;
      if (output(skid) !== mixed || !(master instanceof GainNode) ||
          output(master) !== context.destination || context.state !== 'running') return false;
      const silence = context.createGain();
      silence.gain.value = 0;
      connect.call(silence, context.destination);
      const script = new globalThis.Blob([`(${registerPcmMeter.toString()})()`], { type: 'text/javascript' });
      const url = globalThis.URL.createObjectURL(script);
      try {
        await context.audioWorklet.addModule(url);
      } finally {
        globalThis.URL.revokeObjectURL(url);
      }
      freehub = context.createGain();
      mixer = mixed;
      const sources = Object.entries({ surface, skid, freehub, mixed, output: master });
      this.names = sources.map(([name]) => name);
      this.capture = new globalThis.AudioWorkletNode(context, 'forzero-pcm-meter', {
        numberOfInputs: sources.length, channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [1],
        processorOptions: { channels: sources.length },
      });
      sources.forEach(([, source], index) => connect.call(source, this.capture, 0, index));
      connect.call(this.capture, silence);
      return true;
    },
    async measure({ settle = 330, duration = 300 } = {}) {
      if (settle) await new Promise(resolve => globalThis.requestAnimationFrame(resolve));
      const { context, port } = this.capture;
      const start = context.currentTime + settle / 1000;
      return new Promise((resolve, reject) => {
        const deadline = setTimeout(() => reject(Error('Web Audio clock stalled at ' + context.currentTime + 's')), 12000);
        port.onmessage = ({ data }) => {
          clearTimeout(deadline);
          resolve(Object.fromEntries(this.names.map((name, index) => [name, data[index]])));
        };
        // Measure every PCM window on the audio thread, even during stalled video frames.
        port.postMessage({ start, end: start + duration / 1000 });
      });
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
        if (rider.surfaceKind === surfaceKind) return state();
        if (rider.speed < .04 || index === road.length - 1) break;
      }
      throw Error('Physical ride missed ' + surfaceKind + ' at road row ' + index + ': ' + JSON.stringify(state()));
    },
  };
}

// Relative to full-scale PCM at the meter. This allows residual smoothing
// noise while requiring an order-of-magnitude separation for active channels.
const quiet = 0.0002;
const audible = 0.002;
const { rpc, close } = await openTestBrowser({ launchArgs: ['--mute-audio'] });
let shell;
try {
  const desktop = resolve(process.env.FORZERO_RELEASE_DIR ?? 'dist-v2/desktop');
  const assets = await loadStaticAssets(new URL('./', pathToFileURL(resolve(desktop, 'index.html'))));
  shell = createAppShell({ assets, soundDir: resolve(desktop, 'sound'), bootTimeoutMs: 0, idleMs: 0 });
  shell.server.listen(0, '127.0.0.1');
  await once(shell.server, 'listening');
  const origin = `http://127.0.0.1:${shell.server.address().port}`;

  const { targetId } = await rpc('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await rpc('Target.attachToTarget', { targetId, flatten: true });
  await rpc('Page.enable', {}, sessionId);
  await rpc('Page.addScriptToEvaluateOnNewDocument', { source: `(${tapAudio.toString()})()` }, sessionId);
  const nav = await rpc('Page.navigate', { url: origin }, sessionId);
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
  await travel('shunde2');
  await evaluate(`(${installDriver.toString()})(${JSON.stringify(roadProbe)})`);
  await rpc('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 }, sessionId);
  await rpc('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 }, sessionId);
  await wait('rideAudioProbe.attach()', 'Web Audio did not connect the rider mixer to its running output');
  const measure = (options = {}) => evaluate(`rideAudioProbe.measure(${JSON.stringify(options)})`);
  const measureBell = () => evaluate(`(() => {
    __FORZERO__.ui.touchBell.click();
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
      const saved = JSON.parse(localStorage.getItem(game.PREF_KEY));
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
  const paved = await measure({ duration: 900 });
  assert.ok(paved.surface < quiet && paved.skid < quiet && paved.mixed > quiet * 3, JSON.stringify(paved));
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
  assert.ok(pavementAgain.surface < quiet, JSON.stringify(pavementAgain));

  const placeOnGrass = () => evaluate(`rideAudioDrive.place(${JSON.stringify(grassProbe)}, ${Math.atan2(gravelFrame.f[2], gravelFrame.f[0])})`);
  const grassRider = await placeOnGrass();
  assert.equal(grassRider.surfaceKind, 'grass');
  const grass = await measure();
  assert.ok(Math.abs(grass.output / grass.mixed - 1) < .04, JSON.stringify(grass));
  assert.ok(grass.surface > audible && grass.surface < gravel.surface * .7, JSON.stringify({ grass, gravel }));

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

  const primary = { phase: 'free', moved: true, rider: { ...gravelRider, vehicle: 'bike' } };
  const regular = rideCamera(primary, 16 / 9, { speedFov: .14 }, 1 / 60, 'first', false);
  const reduced = rideCamera(primary, 16 / 9, { speedFov: .14 }, 1 / 60, 'first', true);
  assert.notEqual(regular.speedFov, reduced.speedFov, 'test must exercise distinct motion settings');
  for (const field of ['eye', 'target', 'right', 'up', 'back', 'matrix']) {
    assert.deepEqual(regular[field], reduced[field], `first-person horizon ${field} should not depend on reduced motion`);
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
  assert.ok(shundeGravel.surface > audible && shundeBackToPavement.surface < quiet, JSON.stringify({ shundeGravel, shundeBackToPavement }));

  const beforeReload = await evaluate('performance.timeOrigin');
  await rpc('Page.reload', {}, sessionId);
  await wait(`performance.timeOrigin !== ${beforeReload} && globalThis.__FORZERO__?.ready`, 'Game did not reload');
  assert.deepEqual(await changeSound(), soundControls(50), 'the slider and saved sound volume must survive reload');

  console.log('Browser Web Audio PCM:', JSON.stringify({
    paved, gravel, pavementAgain, grass, straightSound, wetGrip, lightSlip, wetSlide, recovered,
    shundeGravel, shundeBackToPavement, fullBell, halfBell, halfRide, zeroRide,
  }));
  console.log('Shunde and Shunde2 audio, freewheel, wet slip recovery, first-person horizon and saved output volume passed.');
} finally {
  try {
    await close();
  } finally {
    await shell?.shutdown();
  }
}
