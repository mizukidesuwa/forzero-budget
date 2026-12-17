import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { openTestBrowser, isSoftwareRenderer } from './browser-runner.mjs';
import { readBuildManifest } from './build-manifest.mjs';
import { graphicsPresets } from '../src/data/display-resolution.js';
import { frameTiming } from '../src/data/frame-timing.js';

const args = process.argv.slice(2);
const campus=args.find(arg=>arg.startsWith('--map='))?.slice(6)??'shunde2';
const section={whut:['morning',924],gdut:['gongyi',190],zzu:['yuanhe',895],yuehai:['wenshan',35],shunde2:null,'tai-tam-tuk':['parker-lmd-downhill',290]};
assert.ok(Object.hasOwn(section,campus),'Choose --map='+Object.keys(section).join(', '));
const weather=args.find(arg=>arg.startsWith('--weather='))?.slice(10)??'rain';
assert.ok(['rain','day'].includes(weather),'Choose --weather=rain or day');
const point=args.find(arg=>arg.startsWith('--section='))?.slice(10);
if(point) {
  const [course,metres,...extra]=point.split(',');
  assert.ok(campus!=='shunde2' && /^[a-z-]+$/.test(course) && /^\d+$/.test(metres) && !extra.length,
    'Use --section=course,metres with a survey campus');
  section[campus]=[course,Number(metres)];
}
const traffic=args.find(arg=>arg.startsWith('--traffic='))?.slice(10);
assert.ok(!traffic || ['off','sparse','standard','rush'].includes(traffic));
const requireHardware = args.includes('--hardware');
const enforceTarget = args.includes('--require-target');
const desktopOnly = args.includes('--desktop-only');
const touchAuto = args.includes('--touch-auto');
const soak = args.includes('--soak');
assert.ok(!soak || touchAuto, '--soak requires --touch-auto');
const baseline = args.find(arg => arg.startsWith('--baseline='))?.slice('--baseline='.length);
const quality = args.find(arg => arg.startsWith('--quality='))?.slice('--quality='.length) ?? 'standard';
assert.ok(Object.hasOwn(graphicsPresets, quality), '--quality must be economy, standard, clear or ultra');
assert.ok(!enforceTarget || requireHardware && desktopOnly, '--require-target needs --hardware --desktop-only');
assert.ok(!touchAuto || (!desktopOnly && !baseline), '--touch-auto measures the mobile build alone');

const output = resolve(process.env.FORZERO_PLAYER_PERF_OUTPUT ?? 'dist-v2/player-performance.verify.json');
const buildDir = process.env.FORZERO_BUILD_DIR ?? 'dist-v2';
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const diagnostic=args.includes('--six');
const devDir=diagnostic && process.env.FORZERO_RELEASE_DIR;
if(diagnostic){
  assert.ok(desktopOnly && devDir,'--six needs --desktop-only and FORZERO_RELEASE_DIR');
  assert.equal(JSON.parse(readFileSync(join(devDir,'identity.json'),'utf8')).backend,'native');
}
const { mobile } = readBuildManifest(buildDir, pkg);
const desktop = { name: 'desktop', width: 1280, height: 720, deviceScaleFactor: 1, mobile: false };
const phone = { name: 'phone-emulation', width: 412, height: 820, deviceScaleFactor: 2, mobile: true };
const scenarios = touchAuto ? [{
  version:pkg.version, file:join(buildDir, mobile.file),
  profile:{ name:'touch-auto', width:390, height:844, deviceScaleFactor:3, mobile:true },
}] : [
  ...(baseline ? [{ version: 'baseline', profile: desktop, file: join(baseline, 'index.html') }] : []),
  { version: diagnostic?'6.0-dev':pkg.version, profile: desktop, file: join(devDir || join(buildDir, 'desktop'), 'index.html') },
  ...desktopOnly ? [] : [{ version: pkg.version, profile: phone, file: join(buildDir, mobile.file) }],
];
if (baseline && process.env.FORZERO_PERF_ORDER === 'reverse') scenarios.reverse();
const refreshMs = 1000 / 60;
const desktopBudget = {
  p95Ms: refreshMs + 2, p99Ms: refreshMs * 2 + 2, lateFrameShare: .05, multiRefreshFrameShare: .01,
  inputResponseP95Ms: refreshMs * 3, firstFrameP95Ms: refreshMs * 4,
};
const samplesPerRun = soak ? 1800 : 360;
const inputBursts = 8;

function percentile(samples, fraction) {
  const ascending = [...samples].sort((a, b) => a - b);
  return ascending[Math.ceil(ascending.length * fraction) - 1];
}

function instrumentRide(frames, touch, bursts, useStick) {
  const { race, canvas } = globalThis.__FORZERO__;
  const gl = canvas.getContext('webgl2');
  const audit = { intervals: [], inputs: [], resizes: [], sceneChanges: [], travel: 0, glError: null, finished: false };
  let width = canvas.width, height = canvas.height;
  let previousStatus;
  globalThis.playerAudit = audit;
  const advance = race.advance;
  const draw = gl.drawElements;
  let pending, previous = null, submitted = false;
  const inputEvent = touch ? 'pointerdown' : 'keydown';
  const markInput = event => {
    // Include the initial contact in stick latency, just as for a button.
    const gas = touch ? event.target.closest(useStick ? '.touch-stick' : '[data-drive="gas"]') : event.code === 'ArrowUp';
    if (!event.isTrusted || !gas) return;
    pending = { inputAt: event.timeStamp, throttle: race.rider.throttle, responseMs: null, firstFrameMs: null };
    audit.inputs.push(pending);
  };
  globalThis.addEventListener(inputEvent, markInput, true);
  race.advance = function (...args) {
    const result = advance.apply(this, args);
    if (pending && pending.responseMs === null && this.rider.throttle > pending.throttle + .001) {
      pending.responseMs = performance.now() - pending.inputAt;
    }
    return result;
  };
  gl.drawElements = function (...args) {
    submitted = true;
    if (pending?.responseMs !== null && pending?.responseMs !== undefined && pending.firstFrameMs === null) {
      pending.firstFrameMs = performance.now() - pending.inputAt;
      pending = null;
    }
    return draw.apply(this, args);
  };
  const startTravel = race.rider.travel;
  const onFrame = now => {
    // Input and simulation can run on a faster clock than touch presentation.
    // A skipped rAF is time spent waiting for the next draw, not an extra frame.
    if (touch && !submitted) {
      globalThis.requestAnimationFrame(onFrame);
      return;
    }
    submitted = false;
    if (previous !== null && audit.intervals.length < frames) audit.intervals.push(now - previous);
    const status = globalThis.__FORZERO__.ui.settingsStatus.textContent;
    if (status !== previousStatus) {
      audit.sceneChanges.push({ afterIntervals: audit.intervals.length, status });
      previousStatus = status;
    }
    if (width !== canvas.width || height !== canvas.height) {
      width = canvas.width;
      height = canvas.height;
      audit.resizes.push({ afterIntervals: audit.intervals.length, width, height });
    }
    previous = now;
    audit.travel = Math.max(audit.travel, race.rider.travel - startTravel);
    if (audit.intervals.length >= frames && audit.inputs.length === bursts && !pending) {
      delete race.advance;
      delete gl.drawElements;
      globalThis.removeEventListener(inputEvent, markInput, true);
      audit.glError = gl.getError();
      audit.finished = true;
    } else {
      globalThis.requestAnimationFrame(onFrame);
    }
  };
  globalThis.requestAnimationFrame(onFrame);
}

async function measure({ version, profile, file }) {
  const timeoutMs = soak ? 360_000 : 120_000;
  const { rpc, close } = await openTestBrowser({ hardwarePreferred: requireHardware, timeoutMs });
  try {
    const { targetId } = await rpc('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await rpc('Target.attachToTarget', { targetId, flatten: true });
    await rpc('Page.enable', {}, sessionId);
    await rpc('Performance.enable', {}, sessionId);
    await rpc('Target.activateTarget', { targetId });
    const taskDuration = async () => (await rpc('Performance.getMetrics', {}, sessionId)).metrics
      .find(metric => metric.name === 'TaskDuration').value;
    const evaluate = async expression => {
      const result = await rpc('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    };
    const waitFor = async (condition, label, timeout = 30_000) => {
      const deadline = Date.now() + timeout;
      while (!await evaluate(condition)) {
        if (Date.now() >= deadline) {
          const detail = await evaluate(`JSON.stringify({ errors: globalThis.playerErrors,
            inputs: globalThis.playerAudit?.inputs, phase: globalThis.__FORZERO__?.race.phase,
            paused: globalThis.__FORZERO__?.race.paused })`);
          throw Error(profile.name + ': timed out waiting for ' + label + ' ' + detail);
        }
        await delay(50);
      }
    };
    const { name, ...viewport } = profile;
    await rpc('Emulation.setDeviceMetricsOverride', viewport, sessionId);
    await rpc('Emulation.setTouchEmulationEnabled', { enabled: profile.mobile }, sessionId);
    const navigation = await rpc('Page.navigate', { url: pathToFileURL(resolve(file)).href }, sessionId);
    assert.ok(!navigation.errorText, navigation.errorText);
    await waitFor('globalThis.__FORZERO__?.ready === true', 'build startup', 60_000);
    await evaluate(`
      globalThis.playerErrors = [];
      addEventListener('error', event => playerErrors.push(event.message));
      addEventListener('unhandledrejection', event => playerErrors.push(String(event.reason)));
    `);
    await evaluate(`(() => {
      const f = globalThis.__FORZERO__;
      Object.assign(f.preferences, { resolution: '${touchAuto ? 'auto' : 'fast'}', aa: '${touchAuto ? 'auto' : 'fxaa'}', collision: false, traffic: ${JSON.stringify(traffic)} ?? f.preferences.traffic });
      const control = f.ui.settingsGraphicsQuality;
      if (control) {
        control.value = ${JSON.stringify(quality)};
        control.dispatchEvent(new Event('change'));
      }
      f.race.freeRide();
      if (f.activeCampus===${JSON.stringify(campus)}) return;
      f.arriveAtStation();
      f.ui.travel.click();
      f.ui.travelChoices.querySelector('[data-destination="${campus}"]').click();
    })()`);
    await waitFor("globalThis.__FORZERO__.activeCampus === '"+campus+"' && !globalThis.__FORZERO__.pendingCampus", 'arrival');
    const browser = await rpc('Browser.getVersion');
    const target = await evaluate(`(async () => {
      const f = globalThis.__FORZERO__;
      f.preferences.weather = '${weather}';
      f.setActiveWeather('${weather}');
      f.race.freeRide();
      const section=${JSON.stringify(section[campus])};
      if (section) {
        if(f.race.event.id!==section[0]) {
          f.ui.coursePicker.value=section[0];
          f.ui.coursePicker.dispatchEvent(new Event('change'));
          f.race.freeRide();
        }
        if(f.race.event.id!==section[0]||section[1]>=f.race.event.length) throw Error('Unexpected input benchmark course or start');
        const {p,f:heading}=f.courseFrame(f.race.event.path,section[1]);
        Object.assign(f.race.rider,{position:f.courseGround(f.race.event,p),heading:Math.atan2(heading[2],heading[0])});
        f.race.moved=true;
        f.race.previousRiderPose=null;
        f.cameraRevision++;
      }
      f.stage.focus();
      for (let i = 0; i < ${touchAuto ? 1 : 20}; i++) await new Promise(requestAnimationFrame);
      if (f.ui.weatherOverlay.hidden !== ${weather==='day'}) throw Error('Weather overlay did not match the input benchmark');
      const gl = f.canvas.getContext('webgl2'), info = gl.getExtension('WEBGL_debug_renderer_info');
      // Historical releases expose the accelerator even if they also have
      // steering controls. Keep their original press/release measurement.
      const button = f.stage.querySelector('[data-drive="gas"]')?.getBoundingClientRect();
      const useStick = ${profile.mobile} && !button?.width;
      const pedal = useStick ? f.stage.querySelector('.touch-stick')?.getBoundingClientRect() : button;
      return { campus:f.activeCampus, mapRevision:f.race.event.mapRevision, section, renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        canvas: [f.canvas.width, f.canvas.height], course: f.race.event.id, graphicsQuality: f.preferences.graphicsQuality ?? 'standard',
        useStick, x: pedal ? pedal.left + pedal.width / 2 : 0, y: pedal ? pedal.top + pedal.height / 2 : 0,
        pedalWidth: pedal?.width ?? 0 };
    })()`);
    if (requireHardware) assert.ok(!isSoftwareRenderer(target.renderer), 'A hardware WebGL renderer is required');
    if (profile.mobile) assert.ok(target.pedalWidth > 0, 'Touch controls must be visible');
    assert.equal(await evaluate('document.visibilityState'), 'visible', 'Browser tab must remain visible');
    const taskBefore = await taskDuration();
    const inputWindowStart = performance.now();
    await evaluate(`(${instrumentRide.toString()})(${samplesPerRun}, ${profile.mobile}, ${inputBursts}, ${target.useStick})`);

    const gas = async pressed => {
      if (!profile.mobile) return rpc('Input.dispatchKeyEvent', { type: pressed ? 'rawKeyDown' : 'keyUp',
        key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 }, sessionId);
      if (!pressed) return rpc('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]}, sessionId);
      const point = { x:target.x, y:target.y };
      await rpc('Input.dispatchTouchEvent', {type:'touchStart',touchPoints:[point]}, sessionId);
      if (target.useStick) {
        await rpc('Input.dispatchTouchEvent', {type:'touchMove',touchPoints:[{...point,y:point.y-40}]}, sessionId);
      }
    };
    for (let i = 0; i < inputBursts; i++) {
      await gas(true);
      await waitFor(`globalThis.playerAudit.inputs[${i}]?.firstFrameMs != null`, 'accelerator response', 8000);
      await delay(400);
      await gas(false);
      await delay(160);
      // On a software renderer two key events can arrive between adjacent
      // simulation frames. Observe release before timing another pedal stroke.
      if(i+1<inputBursts) await waitFor('globalThis.__FORZERO__.race.rider.throttle < .95', 'accelerator release', 8000);
    }
    await waitFor('globalThis.playerAudit.finished', 'all frame samples', timeoutMs - 15_000);
    const { intervals, inputs, travel, glError, resizes, sceneChanges } = await evaluate('globalThis.playerAudit');
    assert.equal(glError, 0, 'WebGL error during ride');
    assert.ok(travel > 2, 'Driving must move the rider');
    assert.equal(inputs.length, inputBursts);
    const delays = inputs.flatMap(({ responseMs, firstFrameMs }) => [responseMs, firstFrameMs]);
    assert.ok(delays.every(value => typeof value === 'number' && value >= 0 && Number.isFinite(value)), 'Invalid input timestamp');
    assert.equal(intervals.length, samplesPerRun);
    const p95Ms = percentile(intervals, .95);
    const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
    const slowest = intervals.slice().sort((a, b) => b - a).slice(0, Math.ceil(intervals.length * .01));
    const browserTaskMs = ((await taskDuration()) - taskBefore) * 1000;
    const inputWindowMs = performance.now() - inputWindowStart;
    let run = 0, longestRun = 0;
    for (const ms of intervals) {
      run = ms >= frameTiming.slowMs ? run + 1 : 0;
      longestRun = Math.max(longestRun, run);
    }
    const result = { version, traffic:await evaluate("__FORZERO__.preferences.traffic"), profile: name, viewport, browser: browser.product, renderer: target.renderer,
      accelerator: profile.mobile ? (target.useStick ? 'stick' : 'button') : 'keyboard',
      campus: target.campus, mapRevision:target.mapRevision, section:target.section,
      canvas: target.canvas, course: target.course, weather, resolution: touchAuto ? 'auto' : 'fast', aa: touchAuto ? 'auto' : 'fxaa',
      slowFrames: intervals.filter(ms => ms >= frameTiming.slowMs).length,
      severeFrames: intervals.filter(ms => ms >= frameTiming.severeMs).length,
      longestSlowRun: longestRun, resizes, sceneChanges,
      graphicsQuality: target.graphicsQuality,
      samples: intervals.length, inputs: inputs.length, travel, browserTaskMs, inputWindowMs,
      meanMs: mean(intervals), fps: 1000 / mean(intervals), low1Fps: 1000 / mean(slowest),
      p50Ms: percentile(intervals, .50), p95Ms, p99Ms: percentile(intervals, .99),
      longestMs: Math.max(...intervals),
      lateFrameShare: intervals.filter(ms => ms > refreshMs + 2).length / intervals.length,
      multiRefreshFrameShare: intervals.filter(ms => ms > refreshMs * 2 + 2).length / intervals.length,
      inputResponseP95Ms: percentile(inputs.map(input => input.responseMs), .95),
      firstFrameP95Ms: percentile(inputs.map(input => input.firstFrameMs), .95),
    };
    assert.deepEqual(await evaluate('globalThis.playerErrors'), [], 'Browser runtime errors during ride');
    console.log(JSON.stringify(result));
    return { ...result, intervals, inputEvents: inputs };
  } finally {
    await close();
  }
}

const results = [];
for (const scenario of scenarios) results.push(await measure(scenario));
if (baseline) {
  const [first, second] = results.filter(result => result.profile === desktop.name);
  assert.equal(first.renderer, second.renderer, 'Compare builds on the same renderer');
  assert.equal(first.browser, second.browser, 'Compare builds in the same browser');
  assert.deepEqual(first.canvas, second.canvas, 'Compare builds at the same internal resolution');
  assert.equal(first.course, second.course, 'Compare builds on the same course');
}
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify({ refreshMs, desktopBudget, results }, null, 2) + '\n');
// Preserve the frame sequence and touch timestamps when a run exceeds its budget.
for (const result of results) {
  assert.ok(result.p95Ms <= 250, result.profile + ': player frame smoke budget exceeded');
}
if (enforceTarget) {
  const candidate = results.find(result => result.version === (diagnostic?'6.0-dev':pkg.version));
  for (const [metric, limit] of Object.entries(desktopBudget)) {
    assert.ok(candidate[metric] <= limit, `${metric}: ${candidate[metric]} exceeds ${limit}`);
  }
}
console.log('Real-input frame and response report:', output);
