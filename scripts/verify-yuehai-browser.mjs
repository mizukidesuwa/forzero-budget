// @ts-check
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { open } from '../lab/browser.mjs';
import { browserPart, yuehaiViews } from './lib/ci-browser.mjs';
import { driveFixedCourse } from './lib/drive-fixed-course.mjs';
import './build-yuehai.mjs';

const part = browserPart('yuehai-browser');
const out = resolve(import.meta.dirname, '../dist-v2/yuehai-p6');
const page = join(out, 'index.html');
const { call, close, evaluate, navigate, resize, shot, wait } = await open();
/** @type {Array<{name: string, campus: string, course: string, phase: string, position: number[],
 * speed: number, width: number, height: number, skyUpdates: number, camera:string, weather:string}>} */
const checks = [];

async function launch(resume = false) {
  await navigate(pathToFileURL(page).href, 'window.__FORZERO__?.ready && window.__SIX_FRAME__?.skyUpdates > 0');
  await evaluate('window.f = __FORZERO__; window.ui = f.ui; void 0');
  assert.deepEqual(await evaluate('[f.activeCampus, f.race.event.mapRevision, f.race.event.id, f.race.phase]'),
    ['yuehai', 'yuehai-p6', 'wenshan', 'free']);
  assert.match(await evaluate('ui.campusName.textContent'), /深圳大学.*粤海/);
  assert.deepEqual(await evaluate('[f.race.moved, ui.stationShortcut.hidden]'), [true, resume]);
}

/** @param {string} name @param {string} [campus] */
async function capture(name, campus = 'yuehai') {
  const state = await evaluate(`(async () => {
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
    const gl = f.canvas.getContext('webgl2'), frame = __SIX_FRAME__, rider = f.race.rider;
    return { campus: f.activeCampus, course: f.race.event.id, phase: f.race.phase,
      position: rider.position, speed: rider.speed, width: frame.width, height: frame.height,
      weather: frame.weather, reflection: frame.reflection, camera: f.preferences.cameraView,
      skyUpdates: frame.skyUpdates, gl: gl.getError(), lost: gl.isContextLost(), issues,
      network: performance.getEntriesByType('resource').filter(r => /^https?:/.test(r.name)).map(r => r.name) };
  })()`);
  assert.equal(state.campus, campus);
  assert.ok(state.position.every(Number.isFinite) && state.width > 0 && state.height > 0 && state.skyUpdates > 0);
  assert.equal(state.gl, 0);
  assert.equal(state.lost, false);
  assert.deepEqual(state.issues, []);
  assert.deepEqual(state.network, []);
  const controls = name === 'map' ? ['#mapReturn', '#mapLocate'] :
    name === 'race-setup' ? ['#startTrial'] : state.phase === 'free' ? ['#miniButton', '#menuButton'] : [];
  if (['desktop', 'fullscreen', 'travel-yuehai', 'portrait'].includes(name)) controls.push('#stationShortcut');
  if (['portrait', 'landscape', 'resume'].includes(name)) controls.push('.touch-stick', '[data-drive=sprint]');
  await checkInterface(name, controls);
  await shot(join(out, name + '.png'));
  checks.push({ name, ...state });
  console.log('Yuehai capture', checks.length, name, state.weather);
}

/** Check the entire DOM, including hidden panels. Probe live controls without
 * moving focus, scrolling the map or releasing a held driving input.
 * @param {string} name @param {string[]} controls */
async function checkInterface(name, controls) {
  const blocked = await evaluate(`(() => {
    if (document.querySelector('.yuehai-credit, [href*="openstreetmap" i]') ||
      /OpenStreetMap|Mapzen Terrain Tiles|ODbL 1\\.0/i.test(document.body.innerText))
      throw Error('Unexpected map attribution in ' + ${JSON.stringify(name)});
    return ${JSON.stringify(controls)}.filter(selector => {
      const el = document.querySelector(selector);
      if (!el || el.disabled) return true;
      const r = el.getBoundingClientRect();
      return !r.width || !r.height || !el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    });
  })()`);
  assert.deepEqual(blocked, [], name + ' blocked controls: ' + blocked.join(', '));
}

/** @param {string} selector */
async function click(selector) {
  const point = await evaluate(`(async () => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el || el.disabled) throw Error('Unavailable button ' + ${JSON.stringify(selector)});
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    await new Promise(requestAnimationFrame);
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (!r.width || !r.height || !el.contains(document.elementFromPoint(x, y))) throw Error('Blocked button ' + el.outerHTML.slice(0, 160));
    return { x, y };
  })()`);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await call('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
  }
}

/** @param {string} destination */
async function travel(destination) {
  await click('#menuButton');
  await click('#rcNav-explore');
  await click('#travel');
  if (!await evaluate('ui.travelDialog.open')) await click('#travel');
  await wait('ui.travelDialog.open');
  if (destination === 'tai-tam-tuk') assert.equal(await evaluate('ui.travelStation.textContent'), '图书馆南馆站');
  await click(`[data-destination="${destination}"]`);
  await wait(`f.activeCampus === '${destination}' && !f.pendingCampus && f.race.phase === 'free'`, 45000);
  if (await evaluate('ui.gameMenu.open')) await click('#menuClose');
  assert.equal(await evaluate('f.race.event.campus'), destination);
  await capture('travel-' + destination, destination);
}

// Separate static viewpoints from both the keyboard ride and the timed trial.
// Metres east, metres south, camera heading (radians).
async function views() {
  /** @type {Array<[string, number, number, number, string?, ('first'|'third')?]>} */
  const spots = [
    ['lixiang-shore', -570, -558, -0.25],
    ['pearl', -741, -746, -1.57],
    ['software', 141, 869, 0.01],
    ['virtual-campus', 925, -474, 1.57],
    ['virtual-lab', 809.8, 262, -1.75],
    ['nanhai', -419, -975, 1.55],
    ['sundial', -254, -108, 0.06],
    ['library-north', -44, -99, -1.84],
    ['huixing', 65, -297, -1.45],
    ['gym', 306, -353, -1.89],
    ['ligong', 369, -711, -1.59],
    ['track', 382, -437, -0.48],
    ['south-dining', 506, 154, 1.72],
    ['zhixin', 261, 483, -2.16],
    ['basketball', 290, 21, 1.33],
    ['lide', -346, -109, 0.02],
    ['baishi', 366, 186, 2.39],
    ['dorm', -173, 382, 2.62],
    ['north-grove', -134, -519, 3.12],
    ['club-night', 368, -669, -1.61, 'night'],
    ['software-night', 141, 869, 0.01, 'night'],
    ['grove-sunset', -134, -519, 3.12, 'sunset'],
    ['park-first', -570, -558, -0.25, 'day', 'first'],
    ['baishi-night', 366, 186, 2.39, 'night'],
    ['skyline', 925, -474, 1.57, 'sunset'],
    ['south-library', -14.6, -2.2, 1.413],
    ['library-east', 70, 12, 2.42],
    ['library-west', -54, 29, 0.56],
    ['library-portal', -11, 24, 1.39],
    ['wood-trail', -31.7, 236.5, -1.05],
    ['hill-road', -113, 171, 1.99],
    ['west-bank', -287, 216, -1.64],
    ['lower-lake', -456, 329, -1.16],
    ['lake-steps', -102, 113.5, 2.56],
    ['lake-east', -138.7, 137.7, -0.65],
    ['lake-library', -300, 214, -0.42],
    ['north-bank', -169, 49, 2.96],
    ['timber-walk', -104, 276.4, -1.72],
    ['forest-entry', -78.8, 127.9, 1.75],
    ['library-first', -12, 9, 1.419, 'day', 'first'],
    ['timber-first', -104, 276.4, -1.72, 'day', 'first'],
    ['lake-first', -138.7, 137.7, -0.65, 'day', 'first'],
    ['lake-sunset', -233.6, 84.2, 1.23, 'sunset'],
    ['library-sunset', -14.6, -2.2, 1.413, 'sunset'],
    ['hill-sunset', -113, 171, 1.99, 'sunset'],
    ['lake-library-sunset', -300, 214, -0.42, 'sunset'],
    ['library-rain', -12, 19, 1.42, 'rain'],
    ['hill-rain', -113, 171, 1.99, 'rain'],
    ['lake-library-rain', -300, 214, -0.42, 'rain'],
    ['lake-night', -138.7, 137.7, -0.65, 'night'],
    ['lake-library-night', -300, 214, -0.42, 'night'],
    ['library-night', -12.3, 9, 1.419, 'night'],
    ['hill-road-night', -113, 171, 1.99, 'night'],
    ['hill-night', -104, 276.4, -1.72, 'night'],
    ['wenshan-lake', -233.6, 84.2, 1.45],
    ['zhaonan-bridge', 159, 188, .83],
    ['zhounan-bridge', 366, -122, .79],
    ['hill-south', -22.5, 312.4, -1.5],
    ['south-campus', 244.9, 499.9, -.32],
    ['lixiang-park', -661.5, -558.4, 2.02],
  ];
  const selected = part ? yuehaiViews(spots, part) : spots;
  for (const [name, x, z, heading, weather = 'day', camera = 'third'] of selected) {
    for(let i=0;i<4 && await evaluate('f.preferences.cameraView')!==camera;i++)
      await click('#cameraToggle');
    assert.equal(await evaluate('f.preferences.cameraView'),camera);
    await evaluate(`(async () => {
      f.preferences.weather = '${weather}';
      f.setActiveWeather('${weather}');
      const r = f.race, q = r.worldQuery, x = ${x}, z = ${z};
      if (r.phase !== 'free' || !q.safeToRide(x, z, true)) throw Error('Invalid viewpoint ${name}');
      const position = q.courseGround(r.event, [x, r.event.spawn[1], z]);
      if ('${name}' === 'nanhai') {
        const y=q.flyoverAt(x,z);
        if (y===null || y-position[1]<4) throw Error('Missing Nanhai viaduct');
        position[1]=y;
      }
      Object.assign(r.rider, { position, heading: ${heading}, terrainContact: undefined });
      r.previousRiderPose = null;
      f.cameraRevision++;
      f.updateHud();
      for (let i = 0; i < 26; i++) await new Promise(requestAnimationFrame);
    })()`);
    await capture(name);
    assert.equal(checks.at(-1)?.weather,weather);
  }
  await evaluate('f.arriveAtStation()');
}

async function timeTrial() {
  await click('#menuButton');
  await click('#raceCenter');
  await click('#seedButton');
  await wait('ui.seedDialog.open');
  const code = await evaluate('ui.currentRouteCode.value');
  assert.equal(code, 'R1.yuehai.f.wenshan.forward.1');
  await evaluate(`ui.seedInput.value = ${JSON.stringify(code.replace('wenshan', 'missing'))}`);
  await click('#seedApply');
  assert.equal(await evaluate('ui.seedDialog.open'), true);
  assert.match(await evaluate('ui.seedStatus.textContent'), /无效/);
  await evaluate(`ui.seedInput.value = ${JSON.stringify(code)}`);
  await click('#seedApply');
  await wait("!ui.seedDialog.open && ui.coursePicker.value === 'wenshan'");
  await capture('race-setup');
  await click('#startTrial');
  // Feed ordinary bicycle controls to the active browser trial at the game's
  // fixed physics rate, independent of the host's WebGL drawing speed.
  const result = await evaluate(`(() => {
    const r = f.race, ticks = r.countdownTicks;
    if (r.phase !== 'count' || !ticks) throw Error('Missing race countdown');
    for (let i = 0; i < ticks; i++) r.step();
    if (r.phase !== 'race') throw Error('Time trial did not start');
    const run = (${driveFixedCourse.toString()})(r, f, { limitSeconds: 260, maxSpeed: 8.5 });
    f.updateHud();
    return { phase: r.phase, gates: r.event.gates.length, passed: r.nextGate, time: run?.time, splits: run?.splits,
      revision: run?.score?.mapRevision, id: run?.score?.routeRef?.id, record: r.record, saveError: r.saveError };
  })()`);
  assert.equal(result.phase, 'done', JSON.stringify(result));
  assert.ok(result.gates >= 3 && result.passed === result.gates && result.splits.length === result.gates);
  assert.ok(result.time > 0 && result.splits.at(-1) === result.time);
  for (let i = 1; i < result.gates; i++) assert.ok(result.splits[i] > result.splits[i - 1]);
  assert.equal(result.revision, 'yuehai-p6');
  assert.equal(result.id, 'wenshan');
  assert.equal(result.record, true);
  assert.equal(result.saveError, null);
  await wait("f.stage.dataset.phase === 'done' && !ui.raceReview.hidden");
  await capture('finish');
  return { code, ...result };
}

async function touchRide() {
  await navigate('about:blank', "location.href === 'about:blank'");
  await resize(390, 844, true);
  await launch();
  await capture('portrait');
  await resize(844, 390, true);
  await wait('innerWidth > innerHeight');
  await checkInterface('landscape station', ['#stationShortcut', '#miniButton', '.touch-stick', '[data-drive=sprint]']);
  const stick = await evaluate(`(() => {
    window.originPoint = f.race.rider.position.slice();
    const el = document.querySelector('.touch-stick'), r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (!r.width || !el.contains(document.elementFromPoint(x, y))) throw Error('Touch stick unavailable');
    return { x, y, id: 1 };
  })()`);
  await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [stick] });
  try {
    await call('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...stick, y: stick.y - 36 }] });
    await wait('f.updateDrive().gas && f.race.rider.speed > 1');
    await capture('landscape');
    await wait('Math.hypot(f.race.rider.position[0] - originPoint[0], f.race.rider.position[2] - originPoint[2]) > 14');
  } finally {
    await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await wait('!f.updateDrive().gas && !f.updateDrive().brake');
}

// Reload a real, off-station touch ride. The welcome view must not displace
// the player's saved position, and a reload must never restore momentum.
async function resumeRide() {
  await click('#menuButton');
  await click('#settingsButton');
  await wait('ui.settingsDialog.open');
  await checkInterface('settings', ['button[aria-controls="settingsInterface"]', '#settingsContinue']);
  await click('button[aria-controls="settingsInterface"]');
  await click('#settingsResume');
  await wait('f.preferences.resumeRide');
  const [x, , z] = await evaluate('f.race.rider.position');
  await navigate('about:blank', "location.href === 'about:blank'");
  await launch(true);
  const [u, , v] = await evaluate('f.race.rider.position');
  assert.ok(Math.hypot(x - u, z - v) < .1, 'Resume position differs from saved ride');
  assert.equal(await evaluate('f.race.rider.speed'), 0);
  await capture('resume');
}

async function verifyRide() {
  await capture('desktop');
  await click('#expand');
  await wait('document.fullscreenElement === f.stage');
  await capture('fullscreen');
  await click('#expand');
  await wait('!document.fullscreenElement');
  await click('#menuButton');
  await click('#rcNav-explore');
  await click('#rcMap');
  await wait('!ui.mapScreen.hidden');
  await capture('map');
  await click('#mapReturn');
  await click('#menuClose');
  await evaluate('window.originPoint = f.race.rider.position.slice(); void 0');
  const up = { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 };
  await call('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...up });
  try {
    await wait(`f.race.phase === 'free' && f.race.rider.speed > 1 &&
      Math.hypot(f.race.rider.position[0]-originPoint[0], f.race.rider.position[2]-originPoint[2]) > 2`);
    await capture('free-ride');
  } finally {
    await call('Input.dispatchKeyEvent', { type: 'keyUp', ...up });
  }
  await travel('tai-tam-tuk');
  await travel('yuehai');
  if (!part) await views();
  const trial = await timeTrial();
  await touchRide();
  await resumeRide();
  return trial;
}

try {
  await launch();
  const trial = part?.startsWith('views-') ? await views() : await verifyRide();
  const keys = await evaluate('Object.keys(localStorage)');
  if (!part || part === 'ride') {
    assert.ok(keys.some((/** @type {string} */ key) => key.includes('checkpoints:') && key.includes('wenshan')));
    console.log('Yuehai offline desktop, fullscreen, travel, timed ride, R1 import, touch and resume passed.', trial);
  }
  for (const key of keys) assert.ok(key.startsWith('forzero-install:lab-6-yuehai-p6:'), 'Unscoped storage key ' + key);
  const report = part ? 'browser-' + part + '.json' : 'browser.json';
  await writeFile(join(out, report), JSON.stringify({ trial, checks }, null, 2) + '\n');
} catch (error) {
  await shot(join(out, 'failure.png')).catch(() => {});
  throw error;
} finally {
  await close();
}
