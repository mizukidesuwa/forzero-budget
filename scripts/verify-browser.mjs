import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync, statSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { inflateSync } from 'node:zlib';
import { openTestBrowser } from './browser-runner.mjs';
import { verifyDisplaySettings } from './lib/display-resolution-check.mjs';
import { browserPart } from './lib/ci-browser.mjs';
import { checkBuildFile, readBuildManifest } from './build-manifest.mjs';
import { createAppShell, loadStaticAssets } from '../server/server.mjs';
import { createPrefixedStorage, installStoragePrefix } from '../src/core/browser-storage.js';
import '../src/world/bundled-maps.js';
import { defaultRiderSkin } from '../src/data/rider-skins.js';
import { park2Bounds } from '../src/world/maps/shunde2/layout.js';
import saveRules from '../src/data/shared-rules.cjs';
import { getCourseVariant } from '../src/race/course-variants.js';
import { makeGhostFile } from '../src/replay/ghost.js';
import { archivedNightProgressKey } from '../src/race/night-results.js';
import { buildCustomNetworkRoute, buildRidingScene, captureRideEnvironment, coursesByCampus, createWorldQuery,
  getPreferences, makeNetworkCourse, networkForCampus, raceEnvironmentKey, setActiveCampus, setPreferences } from '../src/test-exports.js';

function roadHudSample(campus, courseId, gateName) {
  const course = coursesByCampus[campus].find(item => item.id === courseId);
  const gate = course.gates.find(item => item.name === gateName);
  const query = createWorldQuery(campus);
  const position = query.courseGround(course, gate.p, gate.rise);
  const [x, , z] = position;
  return {
    position,
    heading: Math.atan2(gate.f[2], gate.f[0]),
    paved: query.surfaceAt(x, z),
    surfaceKind: query.surfaceKindAt(x, z),
  };
}

const reservoirStart = roadHudSample('tai-tam-tuk', 'tai-tam-endurance', '坝上发车');
const reservoirSlope = roadHudSample('tai-tam-tuk', 'tai-tam-endurance', '山腰别舍');
const shenbuGravel = roadHudSample('shunde', 'shenbu-climb', '林中折返');

function pngColorCount(base64Png) {
  const buf = Buffer.from(base64Png, 'base64');
  let pos = 8, width = 0, height = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    if (type === 'IHDR') { width = buf.readUInt32BE(pos + 8); height = buf.readUInt32BE(pos + 12); }
    else if (type === 'IDAT') idat.push(buf.subarray(pos + 8, pos + 8 + len));
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4, colors = new Set();
  let prev = new Uint8Array(stride);
  const paeth = (a, b, c) => {
    const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < height; y++) {
    const off = y * (stride + 1), filter = raw[off], row = new Uint8Array(stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= 4 ? row[i - 4] : 0, b = prev[i], c = i >= 4 ? prev[i - 4] : 0, x = raw[off + 1 + i];
      row[i] = filter === 0 ? x : filter === 1 ? (x + a) & 255 : filter === 2 ? (x + b) & 255
        : filter === 3 ? (x + ((a + b) >> 1)) & 255 : (x + paeth(a, b, c)) & 255;
      if ((i & 3) === 3) {
        colors.add((row[i - 3] << 16) | (row[i - 2] << 8) | row[i - 1]);
        if (colors.size >= 8) return colors.size;
      }
    }
    prev = row;
  }
  return colors.size;
}

function environmentGhost(event, run, profile, { windSpeed = 0, trafficSeed } = {}) {
  const previous = getPreferences();
  setPreferences({ ...previous, weather:'day', traffic:'sparse', collision:false, windSpeed, windDir:0, windMode:'steady' });
  try {
    const settings = captureRideEnvironment(event);
    const environment = raceEnvironmentKey(event, { ...settings, trafficSeed: trafficSeed ?? settings.trafficSeed });
    return makeGhostFile(event,{ ...run, environment },profile);
  } finally { setPreferences(previous); }
}

const buildDir = resolve(process.env.FORZERO_BUILD_DIR ?? 'dist-v2');
const desktop = resolve(process.env.FORZERO_RELEASE_DIR ?? join(buildDir,'desktop'));
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const mobileEntry = process.env.FORZERO_MOBILE_HTML ? null : readBuildManifest(buildDir, pkg).mobile;
const mobile = resolve(process.env.FORZERO_MOBILE_HTML || join(buildDir,mobileEntry.file));
assert.ok(statSync(mobile,{throwIfNoEntry:false})?.isFile(), `Missing mobile build: ${mobile}`);
if (mobileEntry) checkBuildFile(buildDir,mobileEntry);
const fixtures = JSON.parse(await readFile(new URL('./fixtures/map-regression.json', import.meta.url), 'utf8'));
const part = browserPart('browser') ?? (process.argv.includes('--mobile-only') ? 'mobile' : undefined);
const { rpc, close } = await openTestBrowser();
try {
  if (!part || part.startsWith('display-')) {
    await verifyDisplaySettings(rpc, join(desktop, 'index.html'), mobile, part);
  }
  const { targetId } = await rpc('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await rpc('Target.attachToTarget', { targetId, flatten: true });
  await rpc('Page.enable', {}, sessionId);
  await rpc('Page.addScriptToEvaluateOnNewDocument', { source: `
    globalThis.qaErrors = [];
    (() => {
      const installStoragePrefix = ${installStoragePrefix.toString()};
      const scoped = ${createPrefixedStorage.toString()};
      Object.defineProperty(globalThis, 'qaPlayerStorage', {get() {
        const platform = document.querySelector('meta[name="forzero-platform"]')?.content;
        const id = document.querySelector('meta[name="forzero-installation"]')?.content;
        return scoped(localStorage, id ? platform + '-' + id : platform);
      }});
    })();
    globalThis.qaTrafficDraws = 0;
    // A queued rAF can predate the new race or viewport and be ignored by
    // the game. Wait for the first fresh frame and the interval after it.
    globalThis.qaSceneReady = async () => {
      const changed = performance.now();
      let timestamp;
      do { timestamp = await new Promise(requestAnimationFrame); } while (timestamp < changed);
      await new Promise(requestAnimationFrame);
    };
    const proto = WebGL2RenderingContext.prototype;
    const drawInstances = proto.drawElementsInstanced;
    const programs = new WeakMap(), vehicles = new WeakSet(), wrapped = new WeakSet();
    const use = proto.useProgram, locate = proto.getUniformLocation, extension = proto.getExtension;
    proto.useProgram = function(program) {
      programs.set(this,program);
      return use.call(this,program);
    };
    proto.getUniformLocation = function(program,name) {
      const location = locate.call(this,program,name);
      if (name==='uVehicles' && location) vehicles.add(program);
      return location;
    };
    function checkInstances(gl) {
      if (gl.getError() !== gl.NO_ERROR) qaErrors.push('WebGL instanced draw failed');
      if (vehicles.has(programs.get(gl))) qaTrafficDraws++;
    }
    proto.getExtension = function(name) {
      const ext=extension.call(this,name);
      if (name==='WEBGL_multi_draw' && ext && !wrapped.has(ext)) {
        wrapped.add(ext);
        const draw=ext.multiDrawElementsInstancedWEBGL, gl=this;
        ext.multiDrawElementsInstancedWEBGL=function(...args) {
          draw.apply(this,args);
          checkInstances(gl);
        };
      }
      return ext;
    };
    WebGL2RenderingContext.prototype.drawElementsInstanced = function (...args) {
      drawInstances.apply(this, args);
      checkInstances(this);
    };
    addEventListener('error', event => qaErrors.push(event.message));
    addEventListener('unhandledrejection', event => qaErrors.push(String(event.reason)));
    const error = console.error;
    console.error = (...args) => { qaErrors.push(args.join(' ')); error(...args); };
  ` }, sessionId);

  function pageTools(send, defaultSession) {
    async function evaluate(expression, targetSession = defaultSession) {
      const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, targetSession);
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    }

    async function wait(expression, label, targetSession = defaultSession) {
      const until = Date.now() + 35_000;
      while (!await evaluate(expression, targetSession)) {
        if (Date.now() >= until) {
          const state = await evaluate(`(() => {
            const f=globalThis.__FORZERO__, r=f?.race;
            return { viewport:[innerWidth,innerHeight], campus:f?.activeCampus, phase:r?.phase, paused:r?.paused,
              speed:r?.rider?.speed, position:r?.rider?.position, visibility:document.visibilityState,
              dialog:document.querySelector('dialog[open]')?.id, errors:globalThis.qaErrors?.slice(-2) };
          })()`, targetSession).catch(() => null);
          throw Error(label + ' ' + JSON.stringify(state));
        }
        await delay(100);
      }
    }
    return { evaluate, wait };
  }
  const { evaluate, wait } = pageTools(rpc, sessionId);

  async function verifyRestoredEntertainment() {
    const result = await evaluate(`(() => {
      const { ui, race, checkpointRecordKey, updateHud } = __FORZERO__;
      const preview = { motor: race.rider.tuning?.parts.motor, warning: ui.soloRulesStatus.textContent,
        canStart: !ui.startTrial.disabled };
      ui.startTrial.click();
      const key = checkpointRecordKey(race.event, race.rider.vehicle, race.environmentKey);
      const attempt = { phase: race.phase, motor: race.gameplay.active?.snapshot.parts.motor, unranked: race.unranked };
      const time = 120000;
      race.splits = race.event.gates.map((_, index) => time * index / (race.event.gates.length - 1));
      race.finishAt(time);
      updateHud();
      return { preview, attempt, unranked: race.lastRun.unranked, record: race.record,
        medals: race.lastRun.medals ?? [], exportHidden: ui.friendExport.hidden,
        stored: qaPlayerStorage.getItem(key) !== null };
    })()`);
    assert.deepEqual(result, {
      preview: { motor: 'rocket', warning: '娱乐改装不计榜', canStart: true },
      attempt: { phase: 'count', motor: 'rocket', unranked: true },
      unranked: true, record: false, medals: [], exportHidden: true, stored: false,
    });
  }

  async function travelTo(campus) {
    const attemptId = await evaluate(`(() => {
      const { ui, race } = __FORZERO__;
      ui.exitActivity.click();
      ui.travel.click();
      if (!ui.travelDialog.open) ui.travel.click();
      ui.travelChoices.querySelector('[data-destination="' + ${JSON.stringify(campus)} + '"]').click();
      return race.gameplay.active?.attemptId;
    })()`);
    assert.ok(attemptId, 'Travel control did not begin a gameplay attempt');
    await wait(`__FORZERO__.activeCampus===${JSON.stringify(campus)} && !__FORZERO__.pendingCampus`, `Travel to ${campus} did not finish`);
    assert.equal(await evaluate(`__FORZERO__.race.gameplay.getResult(${JSON.stringify(attemptId)})?.facts.mapId`),campus);
  }

  async function verifyShunde2Ui({ workshop = false } = {}) {
    await travelTo('shunde2');
    assert.deepEqual(await evaluate("[...__FORZERO__.ui.coursePicker.options].map(option=>option.value)"),
      ['shunde2-lake', 'shunde2-climb', 'shunde2-descent', 'shunde2-grand']);
    assert.deepEqual(await evaluate("[...__FORZERO__.ui.coursePicker.options].map(option=>option.textContent)"),
      ['Mistperch Lake Circuit', 'Layercrag Ridge Climb', 'Layercrag Ridge Downhill', 'Mistperch Lake and Ridge Endurance']);
    assert.equal(await evaluate('__FORZERO__.ui.campusName.textContent'), 'Mistperch Lake & Ridge Road');
    assert.equal(await evaluate('__FORZERO__.ui.seedButton.hidden'), false);
    await evaluate('__FORZERO__.ui.miniButton.click()');
    assert.equal(await evaluate('__FORZERO__.ui.mapScreen.hidden'), false);
    assert.equal(await evaluate("__FORZERO__.ui.miniButton.getAttribute('aria-expanded')"), 'true');
    assert.equal(await evaluate("document.querySelector('.stage-controls #mapToggle, .stage-controls [aria-controls=mapScreen]')"), null);
    for (const expectedHidden of [true, false]) {
      await rpc('Input.dispatchKeyEvent', { type: 'keyDown', key: 'm', code: 'KeyM' }, sessionId);
      await rpc('Input.dispatchKeyEvent', { type: 'keyUp', key: 'm', code: 'KeyM' }, sessionId);
      assert.equal(await evaluate('__FORZERO__.ui.mapScreen.hidden'), expectedHidden);
    }
    assert.equal(await evaluate('__FORZERO__.ui.mapTitle.textContent'), 'Mistperch Lake & Ridge Road Map');
    assert.equal(await evaluate('__FORZERO__.ui.mapCourse.textContent'), 'Roads Around Mistperch Lake');
    if (workshop) {
      await verifyShunde2Workshop();
      await evaluate("__FORZERO__.ui.menuButton.click();document.getElementById('rcNav-explore').click()");
      assert.equal(await evaluate("document.getElementById('rcRoute').disabled"), false, 'Shunde2 must enable route workshop shortcut in explore drawer');
      await evaluate("document.getElementById('menuClose').click()");
    } else await evaluate('__FORZERO__.ui.mapReturn.click()');
    await evaluate(`(() => {
      const { ui } = __FORZERO__;
      ui.coursePicker.value = 'shunde2-climb';
      ui.coursePicker.dispatchEvent(new Event('change'));
      ui.raceMode.value = ui.raceMode.options[0].value;
      ui.raceMode.dispatchEvent(new Event('change'));
      ui.startTrial.click();
    })()`);
    await wait("__FORZERO__.race.event.id==='shunde2-climb' && ['count','race'].includes(__FORZERO__.race.phase)", 'Shunde2 climb did not start');
    await evaluate('__FORZERO__.ui.exitActivity.click()');
    const week = await evaluate('__FORZERO__.ui.seedButton.click(); __FORZERO__.ui.weeklyCode.value');
    assert.match(week,/^Q1-W\d{8}$/);
    await evaluate('__FORZERO__.ui.weeklyPlay.click(); __FORZERO__.ui.startTrial.click()');
    await wait(`__FORZERO__.race.event.seed===${JSON.stringify(week)} && __FORZERO__.race.phase==='count'`,'Shunde2 weekly challenge starts');
    await evaluate('__FORZERO__.ui.exitActivity.click()');
  }

  async function verifyShunde2Workshop() {
    const network = networkForCampus('shunde2');
    const waypoints = ['westEntry', 'westCrossing', 'westPathExit'];
    const draft = buildCustomNetworkRoute('shunde2', waypoints, network);
    await rpc('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
    const click = async ({ x, y }) => {
      for (const type of ['mousePressed', 'mouseReleased']) {
        await rpc('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }, sessionId);
      }
    };
    assert.equal(await evaluate('__FORZERO__.ui.mapRouteBuild.hidden'), false);
    await evaluate('__FORZERO__.ui.mapRouteBuild.click()');
    const points = waypoints.map(id => network.points[id]);
    const pixels = await evaluate(`(() => {
      const canvas = __FORZERO__.ui.bigMap;
      const box = canvas.getBoundingClientRect(), width = canvas.clientWidth, height = canvas.clientHeight;
      const { minX, maxX, minZ, maxZ } = ${JSON.stringify(park2Bounds)};
      const fit = Math.min((width - 48) / (maxX - minX + 18), (height - 48) / (maxZ - minZ + 18));
      return ${JSON.stringify(points)}.map(([x, z]) => ({
        x: box.left + width / 2 + (x - (minX + maxX) / 2) * fit,
        y: box.top + height / 2 + (z - (minZ + maxZ) / 2) * fit,
      }));
    })()`);
    for (const point of pixels) await click(point);
    assert.equal(await evaluate('__FORZERO__.ui.routeBuilderCode.value'), draft.code);
    const preview = await evaluate('[__FORZERO__.ui.routeBuilderStatus.textContent, document.getElementById("routeMeter").max]');
    assert.ok(preview[0].includes((draft.totalLength/1000).toFixed(2)));
    assert.ok(preview[0].includes(String(draft.preview.gates.length-2)));
    assert.equal(Number(preview[1]),20000);
    await evaluate('__FORZERO__.ui.routeBuildCopy.scrollIntoView({block:"nearest"})');
    await click(await evaluate(`(() => {
      const { x, y, width, height } = __FORZERO__.ui.routeBuildCopy.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    })()`));
    const shareCode = await evaluate('navigator.clipboard.readText()');
    assert.equal(shareCode, draft.code);
    await evaluate('__FORZERO__.ui.routeBuildApply.click()');
    assert.equal(await evaluate('__FORZERO__.ui.mapScreen.hidden'), true);
    const generated = await evaluate('__FORZERO__.race.event.id');
    assert.equal(generated, makeNetworkCourse(draft.route, network).id);
    await evaluate(`(() => {
      const { ui } = __FORZERO__;
      ui.coursePicker.value = 'shunde2-lake';
      ui.coursePicker.dispatchEvent(new Event('change'));
      ui.seedButton.click();
    })()`);
    assert.equal(await evaluate('!__FORZERO__.ui.weeklySection.hidden && !__FORZERO__.ui.seedRandom.hidden'), true);
    await rpc('Input.insertText', { text: shareCode }, sessionId);
    await evaluate('__FORZERO__.ui.seedForm.requestSubmit()');
    await wait(`!__FORZERO__.ui.seedDialog.open && __FORZERO__.race.event.id===${JSON.stringify(generated)}`,
      'Shunde2 share code did not recreate the selected workshop course');
    console.log('Shunde2 workshop map clicks, course generation, clipboard and import passed.');
  }

  async function chooseLanguage(language) {
    await evaluate(`(()=>{const f=__FORZERO__;f.openSettings();f.ui.settingsLanguage.value=${JSON.stringify(language)};
      f.ui.settingsLanguage.dispatchEvent(new Event('change'));})()`);
    assert.equal(await evaluate('document.documentElement.lang'), language);
  }

  async function verifySideCamera(label) {
    const view = await evaluate(`(async()=>{
      await globalThis.qaSceneReady();
      const { stage, preferences, ui, canvas } = __FORZERO__;
      const toggle = ui.cameraToggle;
      return [stage.dataset.cameraView, preferences.cameraView, ui.cameraModeTag.textContent,
        toggle.getAttribute('aria-label'), toggle.title, canvas.getContext('webgl2').getError()];
    })()`);
    assert.deepEqual(view,['side','side','SIDE',label,label,0],'Side tracking view must render and identify itself');
  }

  async function verifyKeyboardBindings(reload) {
    const key = (code,down) => rpc('Input.dispatchKeyEvent', {
      type:down?'rawKeyDown':'keyUp', code,
      key:code==='Escape'?'Escape':code.slice(3).toLowerCase(),
      windowsVirtualKeyCode:code==='Escape'?27:code.charCodeAt(3),
    },sessionId);
    const tap = async code => { await key(code,true); await key(code,false); };
    const bindings = () => evaluate(`(() => {
      const {KeyW='KeyW',KeyS='KeyS'}=__FORZERO__.preferences.bindings ?? {};
      return [KeyW,KeyS];
    })()`);
    const open = () => evaluate(`(() => {
      const f=__FORZERO__;
      if (!f.ui.settingsDialog.open) f.openSettings('display','settingsInterface');
      const panel=document.querySelector('details#keyBindings');
      if (!panel.open) panel.querySelector('summary').click();
      if (!panel.open || !panel.getClientRects().length) throw Error('Keyboard bindings are unavailable');
    })()`);
    const selectAccelerator = () => evaluate(`(() => {
      if (document.querySelector('#bindingGrid [data-binding=KeyI], #bindingGrid [data-binding=KeyK]')) throw Error('Removed controls in keyboard bindings');
      const button=document.querySelector('#bindingGrid button[data-binding=KeyW]');
      if (!button.getClientRects().length || button.disabled) throw Error('Acceleration key cannot be selected');
      button.scrollIntoView({block:'center'});
      button.focus();
      button.click();
    })()`);
    const closePanel = () => evaluate('__FORZERO__.closeSettings()');
    const drive = async (code,expected) => {
      const state = () => evaluate(`(() => {
        const d=__FORZERO__.updateDrive();
        return [d.gas,d.brake,d.steering,d.sprint,'weightShift' in d];
      })()`);
      await key(code,true);
      try {
        assert.deepEqual(await state(),[expected===1,expected===-1,0,false,false],'Drive input from '+code);
      } finally { await key(code,false); }
      assert.deepEqual(await state(),[false,false,0,false,false],'Release '+code);
    };
    assert.deepEqual(await bindings(),['KeyW','KeyS']);
    await open();
    try {
      await selectAccelerator();
      await tap('KeyU');
      assert.deepEqual(await bindings(),['KeyU','KeyS']);
      await closePanel();
      await reload();
      assert.deepEqual(await bindings(),['KeyU','KeyS'],'Custom keyboard controls must survive reload');
      await evaluate('__FORZERO__.stage.focus()');
      await drive('KeyW',0);
      await key('KeyA',true);
      try {
        await wait('!__FORZERO__.updateDrive().gas && __FORZERO__.updateDrive().steering<0','A should only steer');
        await key('KeyU',true);
        assert.deepEqual(await evaluate(`(() => {
          const d=__FORZERO__.updateDrive(); return [d.gas,d.steering<0,d.gasPressure];
        })()`),[true,true,1],'Remapped throttle must work during a powered left turn');
      } finally {
        for (const code of ['KeyU','KeyA']) await key(code,false);
      }
      await open();
      await selectAccelerator();
      await tap('Escape');
      await tap('KeyJ');
      assert.equal(await evaluate('__FORZERO__.ui.settingsDialog.open'),true,'Escape cancels capture only');
      assert.deepEqual(await bindings(),['KeyU','KeyS'],'A cancelled capture must ignore the next key');
      await selectAccelerator();
      await tap('KeyS');
      assert.ok(await evaluate('document.getElementById("swapBinding").getClientRects().length>0'),'Conflict must offer a swap');
      assert.deepEqual(await bindings(),['KeyU','KeyS'],'Do not swap before confirmation');
      await evaluate('document.getElementById("swapBinding").click()');
      assert.deepEqual(await bindings(),['KeyS','KeyU'],'The two actions must exchange bindings');
      await closePanel();
      await drive('KeyS',1);
      await drive('KeyU',-1);
    } finally {
      await open();
      await evaluate('document.getElementById("resetBindings").click()');
      await closePanel();
    }
    assert.deepEqual(await bindings(),['KeyW','KeyS']);
    await reload();
    assert.deepEqual(await bindings(),['KeyW','KeyS'],'Default bindings must persist after reset');
    await evaluate('__FORZERO__.stage.focus()');
    await drive('KeyU',0);
    await drive('KeyW',1);
    await drive('KeyS',-1);
    await drive('KeyI',0);
    await drive('KeyK',0);
    console.log('Keyboard rebinding, powered turns, cancellation, conflict swap and persisted reset passed.');
  }

  async function scaleHud(hud, touch) {
    await evaluate(`(()=>{const f=__FORZERO__;f.openSettings();for (const [control,value] of [[f.ui.settingsHudScale,${hud}],[f.ui.settingsTouchSize,${touch}]]) {
      control.value=value;control.dispatchEvent(new Event('input'));control.dispatchEvent(new Event('change'));
    } f.closeSettings()})()`);
  }

  async function verifyRideInterfaceCopy() {
    const launch = await evaluate(`(() => {
      const main = document.querySelector('main');
      const rewind = main.querySelector('#rewindRide');
      const help = [...main.querySelectorAll('#guideSettings li')].find(node => /倒回|rewind/i.test(node.textContent));
      if (!rewind || !help || !/单练|sector practice/i.test(rewind.title) || !/单练|sector practice/i.test(help.textContent) ||
          !/最佳|record/i.test(rewind.title) || !/最佳|record/i.test(help.textContent)) throw Error('Rewind eligibility missing');
      const {ui,preferences,race}=__FORZERO__;
      const toggle=ui.settingsResume;
      const label=toggle.labels[0].textContent.trim();
      if (!/自由骑行|free ride/i.test(label) || !/停留处|last.*location/i.test(label)) throw Error('Missing resume location label');
      const before=Boolean(preferences.resumeRide);
      const saved=toggle.checked;
      toggle.click();
      const changed=preferences.resumeRide===!before && toggle.checked===!saved;
      toggle.click();
      const launchers=[...main.querySelectorAll('button,[role=button],option')].filter(node=>
        [node.textContent,node.title,node.getAttribute('aria-label')].some(text=>/^(自由骑行|free ride)$/i.test(text?.trim())));
      return [race.phase,Boolean(race.gameplay.active),saved===before,changed,preferences.resumeRide===before,launchers.length];
    })()`);
    assert.deepEqual(launch, ['free',false,true,true,true,0], 'Ride opens directly and toggling resume must leave the rider free');
    assert.equal(await evaluate("document.querySelector('#rcGuideBtn, #rcRideGuide')"), null, 'The first-turn guide must be absent');
    assert.equal(await evaluate('__FORZERO__.canvas.parentElement === __FORZERO__.stage'), true, 'The riding canvas belongs to the stage');
    assert.equal(await evaluate('__FORZERO__.ui.exitActivity.hidden'), true, 'An idle rider should not see an activity exit');
  }

  async function uploadGhost(ghost) {
    await evaluate(`(()=>{
      const f=__FORZERO__;
      f.race.freeRide();f.ui.friendButton.click();
      const upload = new DataTransfer();
      upload.items.add(new File([${JSON.stringify(JSON.stringify(ghost))}], 'regression.ghost.json', {type:'application/json'}));
      f.ui.friendFile.files = upload.files;
      f.ui.friendFile.dispatchEvent(new Event('change'));
    })()`);
  }

  const {course:archiveCourse,rider:archiveRider,run:archiveRun} = fixtures.shunde.ghost;
  const rocketSave = {
    'szu-litchi-driver-1': JSON.stringify({ name: 'Saved rocket rider', vehicle: 'chair' }),
    'szu-litchi-tuning-1': JSON.stringify({ chair: { motor: 'rocket' } }),
  };
  if (!part || part === 'desktop') await verifyDesktop();
  if (!part || part === 'launcher') await verifyLauncher();
  async function verifyDesktop() {
  const nav = await rpc('Page.navigate', { url: pathToFileURL(join(desktop, 'index.html')).href }, sessionId);
  assert.ok(!nav.errorText, nav.errorText);
  await wait('globalThis.__FORZERO__?.ready===true', 'Game initialization timed out');
  const previousGarage = await evaluate(`(() => Object.entries(${JSON.stringify(rocketSave)}).map(([key, value]) => {
    const previous = qaPlayerStorage.getItem(key);
    qaPlayerStorage.setItem(key, value);
    return [key, previous];
  }))()`);
  async function reloadGarage() {
    const oldTime = await evaluate('performance.timeOrigin');
    await rpc('Page.reload', {}, sessionId);
    await wait(`performance.timeOrigin !== ${oldTime} && globalThis.__FORZERO__?.ready === true`, 'Saved garage did not reload');
  }
  try {
    await reloadGarage();
    await verifyRestoredEntertainment();
  } finally {
    await evaluate(`${JSON.stringify(previousGarage)}.forEach(([key, value]) =>
      value === null ? qaPlayerStorage.removeItem(key) : qaPlayerStorage.setItem(key, value))`);
    await reloadGarage();
  }
  console.log('Saved powered loadout is ready before the first browser race and cannot write a ranked result.');
  await verifyKeyboardBindings(reloadGarage);
  assert.equal(await evaluate('__FORZERO__.ui.startTrial.disabled'), false, 'The default course can start directly');
  assert.equal(await evaluate(`Array.from(__FORZERO__.ui.raceMode.options, option => option.value).join(',')`),
    'solo,team,chase', 'One-off AI races use the team count selector');
  const nightGuidance = await evaluate(`(async () => {
    const { ui, race, preferences, courseGround, updateHud, setActiveWeather } = __FORZERO__;
    const saved = { brakeLine: preferences.brakeLine, weather: preferences.weather };
    const mode = ui.raceMode.value;
    async function sample(weather) {
      preferences.weather = weather;
      setActiveWeather(weather);
      ui.raceMode.value = 'solo';
      ui.startTrial.click();
      try {
        race.phase = 'race';
        race.nextGate = 1;
        const gate = race.event.gates[1];
        const corner = race.event.corners[0];
        race.onGuide = true;
        race.routeAnchor = (corner.approach + corner.holdUntil) / 2;
        race.rider.heading = Math.atan2(gate.f[2], gate.f[0]);
        race.rider.position = courseGround(race.event, [gate.p[0] - gate.f[0] * 26, gate.p[1],
          gate.p[2] - gate.f[2] * 26], gate.rise);
        race.rider.speed = 40;
        updateHud();
        const advice = !ui.brakeHint.hidden;
        const route = !ui.next.hidden;
        race.rider.speed = 0;
        race.paused = true;
        await globalThis.qaSceneReady();
        return { weather: race.rideEnvironment.weather, advice, route, tag: !ui.gateTag.hidden };
      } finally { ui.exitActivity.click(); }
    }
    try {
      preferences.brakeLine = true;
      return { day: await sample('day'), night: await sample('night') };
    } finally {
      Object.assign(preferences, saved);
      setActiveWeather(saved.weather);
      ui.raceMode.value = mode;
      updateHud();
    }
  })()`);
  assert.deepEqual(nightGuidance, {
    day: { weather: 'day', advice: true, route: true, tag: true },
    night: { weather: 'night', advice: true, route: true, tag: true },
  });
  console.log('Ordinary night weather retains timed checkpoints and coaching.');
  const rivalDifficulties = await evaluate(`(() => {
    const { ui, race, updateHud } = __FORZERO__;
    const initial = [ui.raceMode.value, ui.aiDifficulty.value, ui.aiCount.value];
    try {
      ui.raceMode.value = 'team';
      updateHud();
      ui.aiDifficulty.value = 'elite';
      ui.aiCount.value = '3';
      ui.startTrial.click();
      const eliteStarted = race.aiDifficulty === 'elite' && race.rivals.length === 3;
      ui.exitActivity.click();
      ui.aiCount.value = '1';
      ui.startTrial.click();
      const singleStarted = race.raceMode === 'team' && race.aiDifficulty === 'elite' && race.rivals.length === 1;
      ui.exitActivity.click();
      ui.raceMode.value = 'chase';
      updateHud();
      const chaseUsesStandard = ui.aiDifficulty.value === 'standard';
      const chaseOptions = Array.from(ui.aiDifficulty.options).filter(option => !option.disabled).map(option => option.value);
      return { eliteStarted, singleStarted, chaseUsesStandard, chaseOptions };
    } finally {
      ui.raceMode.value = initial[0];
      ui.aiDifficulty.value = initial[1];
      ui.aiCount.value = initial[2];
      updateHud();
    }
  })()`);
  assert.deepEqual(rivalDifficulties, { eliteStarted: true, singleStarted: true, chaseUsesStandard: true, chaseOptions: ['standard', 'strong'] });
  await rpc('Emulation.setFocusEmulationEnabled', { enabled: true }, sessionId);
  const padInput = await evaluate(`(async () => {
    const { race, updateDrive, updateHud } = __FORZERO__;
    const buttons = Array.from({ length: 8 }, () => ({ pressed: false, value: 0 }));
    const axes = [0,0,0,1];
    const read = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(updateDrive()))));
    Object.defineProperty(navigator, 'getGamepads', { configurable: true,
      value: () => [{ mapping: 'standard', axes, buttons }] });
    try {
      const idle = await read();
      axes[0] = .56;
      axes[3] = -1;
      buttons[6].value = .25;
      buttons[7].value = .5;
      const engaged = await read();
      delete navigator.getGamepads;
      const released = await read();
      return [idle.steering, idle.gas, idle.brake, idle.sprint, 'weightShift' in idle || 'weightShift' in engaged,
        Math.round(engaged.steering * 100), engaged.gasPressure, engaged.brakePressure,
        released.steering, released.gas, released.brake];
    } finally {
      delete navigator.getGamepads;
      race.abandon();
      updateHud();
    }
  })()`);
  await rpc('Emulation.setFocusEmulationEnabled', { enabled: false }, sessionId);
  assert.deepEqual(padInput, [0,false,false,false,false,50,.5,.25,0,false,false],
    'Right stick stays idle, left stick and analog triggers engage then release on disconnect');
  await evaluate('__FORZERO__.race.freeRide();__FORZERO__.stage.focus()');
  await rpc('Input.dispatchKeyEvent', { type:'keyDown', key:'w', code:'KeyW' }, sessionId);
  try {
    await wait('!document.querySelector("#displaySettings [data-ride-clip]").disabled', 'A real ride should unlock roadside replay');
    await evaluate('__FORZERO__.openSettings("display");document.querySelector("#displaySettings [data-ride-clip]").click()');
    await wait('__FORZERO__.stage.classList.contains("show-ride-clip")', 'Replay opens from ride settings');
    const stationary = await evaluate('(async()=>{const r=__FORZERO__.race.rider;const a=[...r.position];await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return a.every((n,i)=>n===r.position[i]);})()');
    assert.equal(stationary, true, 'Reviewing must not advance the live rider');
    await rpc('Input.dispatchKeyEvent', {type:'keyDown',key:'Escape',code:'Escape'}, sessionId);
    await rpc('Input.dispatchKeyEvent', {type:'keyUp',key:'Escape',code:'Escape'}, sessionId);
    await wait('!__FORZERO__.stage.classList.contains("show-ride-clip") && !__FORZERO__.ui.settingsDialog.open', 'Escape returns to the ride');
  } finally {
    await rpc('Input.dispatchKeyEvent', {type:'keyUp',key:'w',code:'KeyW'}, sessionId);
    await evaluate('document.getElementById("exitRideClip").click();__FORZERO__.race.abandon();__FORZERO__.updateHud()');
  }
  await wait("__FORZERO__.ui.fpsCounter && !__FORZERO__.ui.fpsCounter.hidden && /^FPS [0-9]+$/.test(__FORZERO__.ui.fpsCounter.textContent)", 'FPS HUD did not update');
  assert.equal(await evaluate('document.documentElement.lang'), 'zh-CN');
  await verifyRideInterfaceCopy();
  await evaluate(`(()=>{
    const f=__FORZERO__, driver='szu-litchi-driver-1', bike='szu-litchi-bike-1';
    const previous=[qaPlayerStorage.getItem(driver),qaPlayerStorage.getItem(bike)];
    qaPlayerStorage.setItem(driver,JSON.stringify({name:'Original QA Rider'}));
    qaPlayerStorage.setItem(bike,JSON.stringify({tyres:'stock'}));
    const setItem=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value) {
      if (key.endsWith(':'+bike) && JSON.parse(value).tyres==='race') throw new DOMException('QA quota','QuotaExceededError');
      return setItem.call(this,key,value);
    };
    const upload=new DataTransfer();
    upload.items.add(new File([JSON.stringify({format:'forzero-6-save',version:1,storage:{
      [driver]:JSON.stringify({name:'Imported QA Rider'}),[bike]:JSON.stringify({tyres:'race'}),
    }})],'quota-backup.json'));
    f.openSettings();
    f.ui.saveFile.files=upload.files;
    f.ui.saveFile.dispatchEvent(new Event('change'));
    globalThis.restoreQaStorage=()=>{
      Storage.prototype.setItem=setItem;
      [driver,bike].forEach((key,i)=>previous[i]===null?qaPlayerStorage.removeItem(key):qaPlayerStorage.setItem(key,previous[i]));
      f.closeSettings();
    };
  })()`);
  await wait("__FORZERO__.ui.saveStatus.textContent==='无法写入浏览器存档。'", 'Quota error did not surface');
  assert.deepEqual(await evaluate(`[
    JSON.parse(qaPlayerStorage.getItem('szu-litchi-driver-1')).name,
    JSON.parse(qaPlayerStorage.getItem('szu-litchi-bike-1')).tyres,
  ]`), ['Original QA Rider','stock'], 'A quota error rolled back the earlier driver write');
  await evaluate('restoreQaStorage()');

  const garage = await evaluate(`(()=>{
    const f=__FORZERO__, u=f.ui;
    const keys=['szu-litchi-driver-1','szu-litchi-bike-1','szu-litchi-tuning-1',f.PREF_KEY];
    const saved=keys.map(key=>qaPlayerStorage.getItem(key));
    const select=(control,value)=>{
      control.value=value;
      control.dispatchEvent(new Event('change',{bubbles:true}));
    };
    const configure=(controls,values)=>{
      controls.forEach((control,index)=>control.value=values[index]);
      controls[0].dispatchEvent(new Event('change'));
    };
    const labels=['雨地抓地','雨地带刹抓地','雨地直线制动'];
    const poweredParts=()=>Array.from(u.vehSlots.querySelectorAll('select'));
    const choosePowered=(key,value)=>select(u.vehSlots.querySelector('select[name="'+key+'"]'),value);
    const start=${JSON.stringify(reservoirStart)}, slope=${JSON.stringify(reservoirSlope)};
    const readRoadHud=(rider,sample,heading=sample.heading)=>{
      Object.assign(rider,sample,{heading});
      f.updateHud();
      return {
        grade:u.slopeGrade.textContent,
        surface:u.surfaceType.textContent,
        visible:u.slopeGrade.getBoundingClientRect().width>0 && u.surfaceType.getBoundingClientRect().width>0,
        sharedRow:u.slopeGrade.closest('.drive-road-row')===u.surfaceType.closest('.drive-road-row') &&
          Boolean(u.slopeGrade.closest('.speedometer')),
      };
    };
    const visibleWind=()=>u.windPill.getBoundingClientRect().width>0 && Boolean(u.windPill.closest('.speedometer .speed-badges'));
    const read=panel=>{
      const rows=new Map(Array.from(panel.children,row=>[row.firstElementChild.textContent,row.querySelector('output').textContent]));
      return labels.map(label=>rows.get(label));
    };
    const inspectVehicle=(vehicle,panel)=>{
      select(u.vehiclePicker,vehicle);
      const root=u.bikeSettings;
      const selected=()=>root.querySelector('#rcSlots [aria-pressed="true"]')?.dataset.slot;
      const controls=vehicle==='bike' ? [u.bikeTyres,u.bikeGears,u.bikeBrakes,u.bikeFrame,u.bikeSprint] : poweredParts();
      const slots=Array.from(root.querySelectorAll('#rcSlots button'),button=>button.dataset.slot);
      const pins=Array.from(root.querySelectorAll('#rcDiagram [data-part]'));
      const editorVisible=root.querySelector('#rcEditor').getBoundingClientRect().width>0;
      const canvas=root.querySelector('#rcDiagram canvas'), rect=canvas.getBoundingClientRect();
      // Part centres on the 600 × 300 diagram, including the brake beside the bicycle tyre.
      const [part,x,y]={
        bike:['brakes',431,118], ebike:['motor',167,203],
        trail:['suspension',432,143], chair:['caster',431,227],
      }[vehicle];
      canvas.dispatchEvent(new MouseEvent('click',{clientX:rect.left+x*rect.width/600,clientY:rect.top+y*rect.height/300}));
      if(selected()!==part) throw Error('Vehicle diagram did not select '+vehicle+' '+part);
      const workingSlots=controls.length===slots.length && pins.length===slots.length && controls.every((control,index)=>{
        const key=slots[index], prior=control.value;
        pins.find(pin=>pin.dataset.part===key)?.click();
        if(selected()!==key || !root.querySelector('button[data-part="'+key+'"][aria-pressed="true"]')) return false;
        const choices=Array.from(root.querySelectorAll('#rcChoices button'));
        if(choices.length!==control.options.length || choices.some((b,i)=>b.dataset.choice!==control.options[i].value)) return false;
        const other=choices.find(b=>b.dataset.choice!==prior);
        other.click();
        const rowFor=label=>Array.from(root.querySelectorAll('#rcCompare .rcCompareRow'))
          .find(row=>row.firstElementChild.textContent===label);
        const metric=['tyres','wheels'].includes(key)?'碎石极速':
          ['gears','motor','frame'].includes(key)?'8% 坡极速':null;
        if(metric && !rowFor(metric)?.children[2].textContent.endsWith(' km/h'))
          throw Error('Missing speed comparison for '+vehicle+'/'+key);
        if(key==='traction' && root.querySelectorAll('#rcCompare .rcCompareRow:not(.rcBudget) .changed').length!==3)
          throw Error('The boost comparison must show mid-range force, drain and recovery changes');
        if(control.value!==prior || !root.querySelector('#rcCompare .rcPartNote')?.textContent || root.querySelector('#rcInstall').disabled) return false;
        root.querySelector('#rcInstall').click();
        const applied=control.value===other.dataset.choice && (vehicle==='bike'?f.race.bike:f.race.rider.tuning.parts)[key]===control.value;
        root.querySelector('#rcChoices [data-choice="'+prior+'"]').click();
        root.querySelector('#rcInstall').click();
        return applied && control.value===prior;
      });
      if(!editorVisible || !workingSlots) throw Error('Interactive garage failed for '+vehicle);
      const meter=document.querySelector('#gripMeter[role=meter]'), instrument=meter.closest('.speedometer');
      const gripValue=document.querySelector('#gripValue'), gripLabel=document.querySelector('#gripLabel');
      const r=f.race;
      const previous={rider:r.rider,freeClock:r.freeClock,previousRiderPose:r.previousRiderPose,
        moved:r.moved,freeHazardNotice:r.freeHazardNotice};
      try {
        r.rider={...r.rider,position:r.rider.position.slice(),speed:6,steering:.9,yawRate:0,draft:null};
        const atRest=Number(meter.getAttribute('aria-valuenow'));
        r.step({gas:false,brake:false,left:false,right:true,sprint:false});
        f.updateHud();
        const turning=Number(meter.getAttribute('aria-valuenow'));
        return {
          vehicle:r.rider.vehicle,
          labels:Array.from(panel.children,row=>row.firstElementChild.textContent),
          slots:vehicle==='bike'?[]:poweredParts().map(control=>control.name),
          hud:Boolean(instrument && instrument.contains(u.sprintMeter) && instrument.contains(gripValue) &&
            instrument.contains(gripLabel) && meter.getBoundingClientRect().width>0 && gripLabel.textContent==='抓地余量'),
          responsive:atRest===100 && turning>0 && turning<atRest && gripValue.textContent===turning+'%',
          road:[readRoadHud(r.rider,slope),readRoadHud(r.rider,slope,slope.heading+Math.PI),readRoadHud(r.rider,start)],
        };
      } finally {
        Object.assign(r,previous);
        f.updateHud();
      }
    };
    u.bikeButton.click();
    const initialVehicle=u.vehiclePicker.value;
    const initialBudget=u.budgetPicker.value;
    const {windSpeed,windMode}=f.preferences;
    const bikeParts=[u.bikeTyres,u.bikeGears,u.bikeBrakes,u.bikeFrame,u.bikeSprint];
    const initialBike=bikeParts.map(control=>control.value);
    let initialEbike;
    try {
      const vehicles=['bike','ebike','chair','trail'].map(vehicle=>inspectVehicle(vehicle,vehicle==='bike'?u.bikeAbility:u.vehAbility));
      select(u.vehiclePicker,'bike');
      configure(bikeParts,['usedSlick','stock','stock','stock','stock']);
      const usedSlick=read(u.bikeAbility);
      configure(bikeParts,['traction','stock','control','stock','stock']);
      const tractionControl=read(u.bikeAbility);
      const grass=Array.from(u.bikeAbility.children).some(row=>row.firstElementChild.textContent==='草地表现');
      select(u.vehiclePicker,'ebike');
      initialEbike=Object.fromEntries(poweredParts().map(control=>[control.name,control.value]));
      for (const control of poweredParts()) select(control,'stock');
      choosePowered('tyres','grip');
      choosePowered('brakes','combo');
      const powered=read(u.vehAbility);
      const geometry=u.vehSlots.querySelector('select[name=geometry]');
      select(geometry,'shortWheelbase');
      const geometrySaved=f.race.rider.tuning.parts.geometry==='shortWheelbase' &&
        JSON.parse(qaPlayerStorage.getItem('szu-litchi-tuning-1')).ebike.geometry==='shortWheelbase' && geometry.isConnected;
      select(geometry,'stock');
      choosePowered('motor','standard');
      choosePowered('thermal','regenTuning');
      select(u.budgetPicker,'700');
      const at710=u.budgetReadout.textContent;
      f.closeSettings();
      u.startTrial.click();
      const rejected=f.race.phase==='free' && u.settingsDialog.open && !u.bikeSettings.hidden &&
        u.vehSlots.querySelector('select[name=thermal]').dataset.overBudget==='true';
      choosePowered('thermal','quickCooling');
      const at660=u.budgetReadout.textContent;
      const budgetCleared=u.budgetReadout.dataset.over==='false' && !u.vehSlots.querySelector('[data-over-budget]');
      f.closeSettings();
      Object.assign(f.preferences,{windSpeed:4,windMode:'steady'});
      f.updateHud();
      const freeWind=visibleWind();
      u.startTrial.click();
      const accepted=f.race.phase==='count' && f.race.rider.tuning.parts.thermal==='quickCooling';
      const timedRoad=readRoadHud(f.race.rider,slope);
      const timedWind=visibleWind();
      u.bikeButton.click();
      const locked=poweredParts().length===5 && poweredParts().every(control=>control.disabled);
      return {usedSlick,tractionControl,grass,powered,vehicles,timedRoad,freeWind,timedWind,
        budget:{at710,at660,geometrySaved,rejected,budgetCleared,accepted,locked}};
    } finally {
      Object.assign(f.preferences,{windSpeed,windMode});
      if (f.race.phase!=='free') {
        f.closeSettings();
        u.exitActivity.click();
      }
      if (!u.settingsDialog.open) u.bikeButton.click();
      if (initialEbike) {
        select(u.vehiclePicker,'ebike');
        for (const [slot,value] of Object.entries(initialEbike)) choosePowered(slot,value);
      }
      select(u.budgetPicker,initialBudget);
      select(u.vehiclePicker,'bike');
      configure(bikeParts,initialBike);
      select(u.vehiclePicker,initialVehicle);
      keys.forEach((key,index)=>saved[index]===null?qaPlayerStorage.removeItem(key):qaPlayerStorage.setItem(key,saved[index]));
      f.closeSettings();
    }
  })()`);
  const { vehicles, budget, timedRoad, freeWind, timedWind, ...rainStats } = garage;
  assert.deepEqual(rainStats, {
    usedSlick:['-48%','-48%','持平'], tractionControl:['+12%','+21%','-1%'],
    grass:true, powered:['+12%','+21%','持平'],
  }, 'Garage rain grip, braking grip and straight braking deltas');
  const sharedStats = ['铺装抓地','低速推力','直线制动','雨地抓地','雨地带刹抓地','雨地直线制动'];
  const expectedSlots = {
    bike: [],
    ebike: ['tyres','motor','brakes','geometry','thermal'],
    chair: ['wheels','motor','caster','brakes','motorSplit'],
    trail: ['tyres','gears','suspension','brakes','traction'],
  };
  assert.deepEqual(vehicles.map(({ vehicle }) => vehicle), ['bike','ebike','chair','trail']);
  const asphalt = grade => ({grade,surface:'柏油路面',visible:true,sharedRow:true});
  for (const { vehicle, labels, slots, hud, responsive, road } of vehicles) {
    assert.equal(labels.length, sharedStats.length + 2, vehicle + ' garage stat count');
    assert.deepEqual(labels.slice(0, sharedStats.length), sharedStats, vehicle + ' shared garage stats');
    assert.deepEqual(slots, expectedSlots[vehicle], vehicle + ' powered tuning slots');
    assert.ok(hud && responsive, vehicle + ' shared grip HUD did not respond to turning');
    assert.deepEqual(road, ['+7.5%','−7.5%','0.0%'].map(asphalt), vehicle + ' Hong Kong uphill/downhill/flat HUD');
  }
  assert.deepEqual(timedRoad, asphalt('+7.5%'), 'Timed and free riding share the same surface and grade row');
  assert.ok(freeWind && timedWind, 'Wind is visible in the main instrument in free and timed riding');
  assert.match(budget.at710, /¥710.*¥700.*¥10/);
  assert.match(budget.at660, /¥660.*¥700/);
  for (const key of ['geometrySaved','rejected','budgetCleared','accepted','locked']) {
    assert.equal(budget[key], true, 'Five-slot powered workshop ' + key);
  }

  const environment = await evaluate(`(()=>{
    const f=__FORZERO__, u=f.ui, r=f.race;
    const controls=[[u.settingsWeather,'weather'],[u.settingsWindSpeed,'windSpeed'],
      [u.settingsWindMode,'windMode'],[u.settingsWindDir,'windDir']];
    const saved=qaPlayerStorage.getItem(f.PREF_KEY);
    const settings=controls.map(([,key])=>f.preferences[key]);
    const change=(control,value)=>{control.value=String(value);control.dispatchEvent(new Event('change'));};
    const edit=values=>{
      f.openSettings();
      controls.forEach(([control],index)=>change(control,values[index]));
      f.closeSettings();
      f.updateHud();
    };
    const snapshot=()=>({phase:r.phase,environment:r.environmentKey,wind:u.windPill.hidden?'':u.windPill.textContent,
      dry:u.weatherOverlay.hidden});
    try {
      edit(['day',0,'steady',0]);
      u.startTrial.click();
      const initial=snapshot();
      edit(['rain',9,'steady',0]);
      const countdown=snapshot();
      const ticks=r.countdownTicks;
      for(let i=0;i<ticks;i++) r.step();
      edit(['rain',15,'steady',0]);
      r.rider.heading=Math.PI;
      r.step({gas:false,brake:false,left:false,right:false,sprint:false});
      f.updateHud();
      const racing=snapshot(), headwind=r.feedbackStats.headwindLoad;
      u.exitActivity.click();
      u.startTrial.click();
      f.updateHud();
      return {initial,countdown,racing,headwind,next:snapshot()};
    } finally {
      if(r.phase!=='free') u.exitActivity.click();
      edit(settings);
      if(saved===null) qaPlayerStorage.removeItem(f.PREF_KEY);
      else qaPlayerStorage.setItem(f.PREF_KEY,saved);
    }
  })()`);
  assert.deepEqual(environment.initial,{phase:'count',environment:environment.initial.environment,wind:'',dry:true});
  assert.ok(environment.initial.environment, 'Time trial did not capture an environment identity');
  assert.deepEqual(environment.countdown,environment.initial,'Settings reconfigured the live countdown environment');
  assert.deepEqual(environment.racing,{...environment.initial,phase:'race'},'Settings affected live race weather or wind');
  assert.equal(environment.headwind,0,'Mid-race physics used the next race’s headwind');
  assert.equal(environment.next.phase,'count');
  assert.notEqual(environment.next.environment,environment.initial.environment);
  assert.match(environment.next.wind,/15\.0/);
  assert.equal(environment.next.dry,false,'The next launch did not use the saved rain setting');

  const hudModes = await evaluate(`(()=>{
    const {race:r,ui:u,updateHud}=__FORZERO__;
    const previousMode=u.raceMode.value;
    const visible=element=>element.getClientRects().length>0;
    const state=()=>({
      driving:[u.velocity,u.slopeGrade,u.gripMeter,u.sprintMeter].every(visible),
      timing:visible(u.timing),
      activity:visible(u.activityHud)?u.activityHud.dataset.mode:null,
      callout:visible(u.callout)?u.callout.dataset.mode:null,
      warning:visible(u.routeWarning)?u.routeWarning.textContent:null,
    });
    try {
      const free=state();
      u.courierButton.click();
      const courier=state();
      const courierAction=r.gameplay.active?.actionId;
      u.raceMode.value='solo';
      u.startTrial.click();
      const countdown=state(), timedExit=u.exitActivity.textContent;
      const ticks=r.countdownTicks;
      for (let i=0;i<ticks;i++) r.step();
      updateHud();
      const next=u.next.textContent;

      // Cross a future checkpoint while the current one is still outstanding.
      const gate=r.event.gates[r.nextGate+1];
      const before=r.rider.position;
      const at=offset=>r.worldQuery.courseGround(r.event,gate.p.map((axis,index)=>axis+gate.f[index]*offset),gate.rise);
      r.rider.position=at(.5);
      r.recordCheckpoint(at(-.5));
      r.rider.position=before;
      updateHud();
      const missed={flag:r.missedGate,warning:u.routeWarning.textContent,
        both:visible(u.next)&&visible(u.routeWarning),sameRoute:next===u.next.textContent};
      u.recover.click();
      const rejoined={warning:u.routeWarning.textContent,both:visible(u.next)&&visible(u.routeWarning)};
      u.exitActivity.click();
      u.raceMode.value='chase';
      u.startTrial.click();
      const chase=state(), chaseExit=u.exitActivity.textContent;
      const chaseTitle=u.activityTitle.textContent;
      const chaseAttempt=r.gameplay.active;
      u.pause.click();
      const paused=state();
      u.miniButton.click();
      const mapHidesCallout=!visible(u.callout)&&visible(u.mapScreen);
      u.mapReturn.click();
      const resumedCallout=state();
      const retained=chaseAttempt && chaseAttempt.attemptId===r.gameplay.active?.attemptId;
      u.exitActivity.click();
      const chaseResult=chaseAttempt && r.gameplay.getResult(chaseAttempt.attemptId);
      return {free,courier,courierAction,countdown,timedExit,missed,rejoined,chase,chaseTitle,chaseExit,paused,
        chaseSession:[chaseAttempt?.actionId, retained, chaseResult?.status, r.gameplay.active],
        mapHidesCallout,resumedCallout,after:state()};
    } finally {
      if (!u.mapScreen.hidden) u.mapReturn.click();
      u.raceMode.value=previousMode;
      updateHud();
    }
  })()`);
  const emptyHud = {driving:true,timing:false,activity:null,callout:null,warning:null};
  assert.deepEqual(hudModes.chaseSession, ['shadow-chase', true, 'cancelled', null]);
  assert.deepEqual(hudModes.free, emptyHud);
  assert.deepEqual(hudModes.courier, emptyHud,'Delivery must not duplicate navigation in a second card');
  assert.equal(hudModes.courierAction, 'courier');
  assert.deepEqual(hudModes.countdown, {...emptyHud,timing:true,callout:'count'});
  assert.equal(hudModes.timedExit, '退出比赛');
  assert.equal(hudModes.chaseExit, '退出追捕');
  assert.match(hudModes.missed.warning, /漏过检查点.*按 F/);
  assert.ok(hudModes.missed.flag && hudModes.missed.both && hudModes.missed.sameRoute,
    'Missed checkpoint warning must coexist with the unchanged route');
  assert.equal(hudModes.rejoined.warning, '罚时 2 秒');
  assert.ok(hudModes.rejoined.both, 'Rejoin penalty must coexist with route guidance');
  assert.deepEqual(hudModes.chase, {...emptyHud,activity:'shadow-chase',callout:'count'});
  assert.match(hudModes.chaseTitle, /^影子追捕/);
  assert.deepEqual(hudModes.paused, {...hudModes.chase,callout:'paused'});
  assert.ok(hudModes.mapHidesCallout, 'Map must hide the paused chase callout');
  assert.deepEqual(hudModes.resumedCallout, hudModes.paused, 'Closing the map restores the current callout');
  assert.deepEqual(hudModes.after, emptyHud, 'Returning to free ride clears the previous mode');
  const budgetExchange = await evaluate(`(async () => {
    const f = __FORZERO__, r = f.race, u = f.ui;
    const key = 'szu-litchi-budget-challenges-v1';
    const identity = 'szu-litchi-budget-participant-v1';
    const recent = 'szu-litchi-budget-last-result-v1';
    const keys = [key, identity, recent], previous = keys.map(name => qaPlayerStorage.getItem(name));
    const originalBike = r.bike, originalCourse = r.event.id;
    const element = id => document.getElementById(id);
    const archive = () => JSON.parse(qaPlayerStorage.getItem(key));
    const choose = (control, value) => { control.value = value; control.dispatchEvent(new Event('change')); };
    const open = () => {
      (u.seedButton.hidden ? u.routeCodeButton : u.seedButton).click();
      element('budgetChallengePanel').open = true;
    };
    function finish() {
      while (r.phase === 'count') r.step();
      for (const [index, gate] of r.event.gates.entries()) {
        const at = offset => r.worldQuery.courseGround(r.event, gate.p.map((axis, i) => axis + gate.f[i] * offset), gate.rise);
        r.elapsed = 2000 + index * 5000;
        r.rider.position = at(0.4);
        r.recordCheckpoint(at(-0.4));
      }
      if (r.phase !== 'done') throw Error('Challenge checkpoint sequence did not finish');
    }
    try {
      choose(u.coursePicker, 'pumping-station-flyover');
      r.setBike({ ...r.bike, tyres: 'stock', gears: 'short', brakes: 'stock', frame: 'stock', sprint: 'burst' });
      open();
      choose(element('budgetChallengeWeather'), 'rain');
      element('budgetChallengeIssue').click();
      const entry = archive().entries[0];
      element('budgetChallengeRecordReplay').checked = false;
      element('budgetChallengeStart').click();
      const initial = r.gameplay.active;
      if (!initial) throw Error(element('budgetChallengeStatus').textContent);
      const launched = [r.rideEnvironment.weather, r.rider.bike.gears, r.rider.bike.sprint];
      finish();
      f.updateHud();
      const firstRun = r.lastRun;
      const before = archive().entries[0].results[0];
      u.settingsButton.click();
      const resultExits = [u.exitActivity.textContent, u.settingsExit.textContent, u.settingsExit.hidden];
      f.closeSettings();
      u.exitActivity.click();
      r.setBike({ ...r.bike, sprint: 'endurance' });
      open();
      element('budgetChallengeStart').click();
      const retry = r.gameplay.active;
      u.settingsButton.click();
      const priorAvailable = !element('budgetChallengePauseResult').hidden;
      f.closeSettings();
      u.exitActivity.click();
      const cancelled = r.gameplay.getResult(retry.attemptId).status;
      const immutablePrior = JSON.stringify(archive().entries[0].results[0]) === JSON.stringify(before);
      const originalBackup = await f.buildSaveSnapshot();
      qaPlayerStorage.removeItem(key);
      await f.applySaveSnapshot(originalBackup, { preferIncoming: true });
      await f.applySaveSnapshot(originalBackup, { preferIncoming: true });
      return {
        layout: entry.challenge.layout, launched, resultExits, before: before.snapshot.parts.sprint, archived: archive().entries[0].results.length,
        splitCount: before.splitsMs.length, gateCount: r.event.gates.length, noTrack: firstRun.samples.length === 0,
        retry: retry.attemptId !== initial.attemptId, cancelled, priorAvailable, immutablePrior,
      };
    } finally {
      if (u.seedDialog.open) u.seedDialog.close();
      if (r.phase !== 'free') u.exitActivity.click();
      r.setBike(originalBike);
      choose(u.coursePicker, originalCourse);
      keys.forEach((name, index) => previous[index] === null ? qaPlayerStorage.removeItem(name) : qaPlayerStorage.setItem(name, previous[index]));
      element('budgetChallengeRecordReplay').checked = true;
    }
  })()`);
  assert.deepEqual(budgetExchange, {
    layout:'55a7fb92', launched:['rain','short','burst'], resultExits:['关闭成绩','关闭成绩',false], before:'burst', archived:1,
    splitCount:budgetExchange.gateCount, gateCount:budgetExchange.gateCount, noTrack:true,
    retry:true, cancelled:'cancelled', priorAvailable:true, immutablePrior:true,
  });
  console.log('Budget challenge workshop issue, rain launch, real checkpoint sequence, retry and duplicate backup restore passed.');
  console.log('Shared HUD passed mode switching, route warnings and paused chase map transitions.');

  // B08 & B09: native form controls keep arrow navigation/text keys, and one Escape returns to the menu without opening Settings.
  await evaluate(`(() => {
    const f = __FORZERO__, u = f.ui;
    u.menuButton.click(); document.getElementById('raceCenter').click();
    u.raceMode.value = 'solo';
    u.raceMode.focus();
  })()`);
  await rpc('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 }, sessionId);
  await rpc('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 }, sessionId);
  assert.deepEqual(await evaluate('__FORZERO__.updateDrive().brake'), false, 'ArrowDown on raceMode select must not engage brake');
  assert.equal(await evaluate("document.getElementById('raceSetup').hidden"), false);
  await rpc('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, sessionId);
  await rpc('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, sessionId);
  assert.deepEqual(await evaluate("[document.getElementById('raceSetup').hidden,__FORZERO__.ui.gameMenu.open,__FORZERO__.ui.settingsDialog.open]"),
    [true, true, false], 'Single Escape must return to main menu without opening Settings');
  await rpc('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, sessionId);
  await rpc('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, sessionId);
  assert.equal(await evaluate('__FORZERO__.ui.gameMenu.open'), false, 'Second Escape returns to the ride');
  await evaluate(`(() => {
    const f = __FORZERO__;
    f.ui.menuButton.click();f.ui.settingsButton.click();f.ui.driverName.focus();
  })()`);
  await rpc('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87 }, sessionId);
  await rpc('Input.dispatchKeyEvent', { type: 'keyUp', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87 }, sessionId);
  assert.equal(await evaluate('__FORZERO__.updateDrive().gas'), false, 'KeyW inside driverName input must not engage throttle');
  await evaluate("__FORZERO__.closeSettings(); document.getElementById('menuClose').click()");

  await travelTo('shunde2');
  await evaluate(`(()=>{
    const f=__FORZERO__,u=f.ui,r=f.race;
    const originalCourse=u.coursePicker.value;
    u.coursePicker.value='shunde2-grand';u.coursePicker.dispatchEvent(new Event('change'));
    u.miniButton.click();
    const start=u.stationList.querySelector('.practice-btn');
    if (!start || r.event.id!=='shunde2-grand' || !r.event.stages?.length) throw Error('Endurance map practice is missing');
    start.click();
    if (r.phase!=='count' || r.practice?.fromGate!==0 || r.practice?.toGate!==1) throw Error('First segment did not start');
    // Run the real countdown and physics with fixed steps so a slow renderer cannot pause practice.
    const countdownTicks=r.countdownTicks;
    for (let i=0;i<countdownTicks;i++) r.step();
    let nearest=0;
    for (let step=0;r.phase==='race' && step<5400;step++) {
      const {rider,event}=r, rows=event.path.rows, p=rider.position;
      let error=Infinity;
      for (let k=Math.max(0,nearest-7);k<Math.min(rows.length,nearest+76);k++) {
        const q=rows[k].p,d=(p[0]-q[0])**2+(p[2]-q[2])**2;
        if (d<error) { error=d;nearest=k; }
      }
      const distance=rows[nearest].distance;
      const target=f.along(event.path,Math.min(event.length,distance+f.clamp(1.7+rider.speed*.29,1.85,5.8)));
      const turn=Math.atan2(target[2]-p[2],target[0]-p[0])-rider.heading-rider.yawRate*.085;
      const angle=Math.atan2(Math.sin(turn),Math.cos(turn));
      let goal=Math.min(10.8,f.plannedSpeed(event,distance+.65)*1.04);
      if (Math.abs(angle)>.38) goal=Math.min(goal,7.9);
      if (Math.abs(angle)>.75) goal=Math.min(goal,5.4);
      r.step({gas:rider.speed<goal-.06,brake:rider.speed>goal+.32,left:angle<-.025,right:angle>.025,sprint:false});
    }
    if (r.phase!=='done') throw Error('Practice driver missed the finish gate at '+r.progressEstimate+' m');

    // Observe actual game frames after the finish. An exception in the finish HUD stops this count.
    const advance=r.advance;
    globalThis.qaPractice={framesAfterFinish:0,originalCourse};
    r.advance=function(dt,input) {
      if (this.phase==='done' && ++qaPractice.framesAfterFinish===3) delete this.advance;
      return advance.call(this,dt,input);
    };
  })()`);
  await wait('qaPractice.framesAfterFinish===3', 'Game frame loop did not continue after endurance practice');
  assert.deepEqual(await evaluate(`(()=>{
    const {race:r,ui:u}=__FORZERO__;
    return [r.phase,r.practiceBest.get(r.practice.key)>0,u.raceReview.hidden,u.practiceExit.hidden,u.callTitle.textContent];
  })()`), ['done',true,true,false,'完赛']);
  assert.deepEqual(await evaluate('qaErrors'), [], 'Endurance segment practice errors');
  await evaluate(`(()=>{
    const u=__FORZERO__.ui;
    u.practiceExit.click();
    u.coursePicker.value=qaPractice.originalCourse;
    u.coursePicker.dispatchEvent(new Event('change'));
  })()`);
  console.log('Endurance map practice finished through physics and the game continued running.');
  await travelTo('tai-tam-tuk');
  const originalCourse = await evaluate('__FORZERO__.race.event.name');
  const originalKey = await evaluate('__FORZERO__.checkpointRecordKey(__FORZERO__.race.event,__FORZERO__.race.rider.vehicle)');
  const clickCamera = () => evaluate(`(() => {
    const { ui, stage } = __FORZERO__;
    ui.cameraToggle.click();
    return [stage.dataset.cameraView, ui.cameraModeTag.textContent];
  })()`);
  assert.deepEqual(await clickCamera(), ['first','1P']);
  assert.deepEqual(await clickCamera(), ['second','2P']);
  assert.deepEqual(await clickCamera(), ['side','SIDE']);
  await verifySideCamera('切换视角，当前侧面跟拍');
  assert.deepEqual(await clickCamera(), ['third','3P']);
  await chooseLanguage('en');
  await verifyRideInterfaceCopy();
  assert.equal(await evaluate('__FORZERO__.ui.settingsTitle.textContent'), 'Settings');
  assert.equal(await evaluate("document.querySelector('label[for=settingsLanguage]').textContent"), 'Language');
  assert.equal(await evaluate('__FORZERO__.ui.startTrial.textContent'), 'Start Time Trial');
  assert.equal(await evaluate('__FORZERO__.race.event.name'), originalCourse);
  assert.equal(await evaluate('__FORZERO__.checkpointRecordKey(__FORZERO__.race.event,__FORZERO__.race.rider.vehicle)'), originalKey);
  assert.equal(await evaluate("__FORZERO__.buildSaveSnapshot().then(save => save.storage['forzero-language'])"), undefined);
  await evaluate('__FORZERO__.ui.settingsGuideBtn.click()');
  assert.equal(await evaluate('__FORZERO__.ui.settingsTitle.textContent'), 'How to Play');
  assert.equal(await evaluate('/[\\p{Script=Han}]/u.test(__FORZERO__.ui.guideSettings.innerText)'), false);
  await rpc('Page.reload', {}, sessionId);
  await wait("globalThis.__FORZERO__?.ready===true && document.documentElement.lang==='en'", 'English preference did not survive reload');
  await evaluate(`(async()=>{
    const f=__FORZERO__;
    const save=await f.buildSaveSnapshot();
    save.storage[f.PREF_KEY]=JSON.stringify({...f.preferences,hudScale:'115',touchSize:'large'});
    await f.applySaveSnapshot(save,{preferIncoming:true});
  })()`);
  assert.deepEqual(await evaluate('[__FORZERO__.preferences.hudScale,__FORZERO__.preferences.touchSize,__FORZERO__.preferences.cameraView]'), [115, 110, 'third']);
  assert.deepEqual(await evaluate(`(async () => {
    const f = __FORZERO__;
    const selector = document.getElementById('riderSkinPromptFreedom');
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const copied = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async text => { copied.push(text); }
    } });
    try {
      for (const option of selector.options) {
        selector.value = option.value;
        f.ui.riderSkinPrompt.click();
      }
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async text => { copied.push(text); }
      } });
      f.ui.riderSkinImport.value = '{"spec":{"id":"draft-qa"}}';
      document.getElementById('riderSkinRefineFace').click();
      document.getElementById('riderSkinCompleteBody').click();
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async () => { throw Error('Clipboard unavailable'); }
      } });
      const originalDraft = f.ui.riderSkinImport.value;
      document.getElementById('riderSkinRefineFace').click();
      await Promise.resolve();
      const manual = document.getElementById('riderSkinManualPrompt');
      if (!manual?.readOnly || manual.value !== copied[4] || f.ui.riderSkinImport.value !== originalDraft)
        throw Error('Manual prompt copying must keep the refinement draft intact');
      f.ui.riderSkinClear.click();
      if (document.getElementById('riderSkinManualPrompt')) throw Error('Stale prompt after clearing');
      selector.value = 'high';
      f.ui.riderSkinPrompt.click();
      await Promise.resolve();
      return [
        Array.from(selector.options, option => option.textContent),
        new Set(copied).size,
        copied.slice(0, 4).every((prompt, index) => prompt.includes(selector.options[index].textContent)),
        copied[4].includes('"id":"draft-qa"') && copied[5].includes('"id":"draft-qa"'),
        f.ui.riderSkinImport.value === copied[3],
      ];
    } finally {
      if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
      else delete navigator.clipboard;
      f.ui.riderSkinImport.value = '';
    }
  })()`), [['Very low freedom', 'Low freedom', 'Medium freedom', 'High freedom'], 6, true, true, true]);
  await evaluate(`(()=>{
    const f=__FORZERO__, r=f.race;
    globalThis.finishBackupTrial = time => {
      r.splits = r.event.gates.map((_, i) => time * i / (r.event.gates.length - 1));
      r.finishAt(time);
    };
    r.start();
    finishBackupTrial(120000);
    r.start();
    f.openSettings();
    const key=f.checkpointRecordKey(r.event, r.rider.vehicle, r.environmentKey);
    const previous=JSON.parse(qaPlayerStorage.getItem(key));
    const restored={...previous, time:100000, splits:previous.splits.map(t=>t*5/6),
      score:{...previous.score,attemptId:'imported-faster-finish'},
      samples:previous.samples.map(([t,...pose])=>[t*5/6,...pose])};
    const backup={format:'forzero-6-save', version:1, storage:{
      [key]:JSON.stringify(restored), 'szu-litchi-bike-1':JSON.stringify({tyres:'traction'})
    }};
    const upload=new DataTransfer();
    upload.items.add(new File([JSON.stringify(backup)], 'backup.json', {type:'application/json'}));
    f.ui.saveFile.files=upload.files;
    f.ui.saveFile.dispatchEvent(new Event('change'));
  })()`);
  await wait('__FORZERO__.race.best===100000 && __FORZERO__.ui.saveStatus.textContent.length>0', 'Restored personal best did not refresh while a trial was active');
  assert.deepEqual(await evaluate(`(()=>{
    const r=__FORZERO__.race;
    return [r.phase, r.reference.time, r.bike.tyres, r.rider.bike.tyres, r.unranked];
  })()`), ['count', 120000, 'stock', 'stock', false]);
  await evaluate('finishBackupTrial(110000);__FORZERO__.closeSettings()');
  assert.deepEqual(await evaluate(`(()=>{
    const f=__FORZERO__,r=f.race;
    return [r.record,JSON.parse(qaPlayerStorage.getItem(f.checkpointRecordKey(r.event,r.rider.vehicle,r.environmentKey))).time,r.rider.bike.tyres];
  })()`), [false, 100000, 'stock']);
  await evaluate('__FORZERO__.ui.exitActivity.click()');
  await wait("__FORZERO__.race.phase==='free' && __FORZERO__.race.rider.bike.tyres==='traction'", 'Restored tyres did not apply after returning to free ride');
  await evaluate(`(async()=>{
    const f=__FORZERO__,r=f.race;
    r.start(); f.openSettings();
    await f.applySaveSnapshot({format:'forzero-6-save',version:1,storage:{'szu-litchi-bike-1':'{"tyres":"race"}'}},{preferIncoming:true});
    if(r.rider.bike.tyres!=='traction') throw Error('Active setup changed on restore');
    finishBackupTrial(110000);
    f.closeSettings();
    f.ui.startTrial.click();
    delete globalThis.finishBackupTrial;
  })()`);
  await wait("__FORZERO__.race.phase==='count' && __FORZERO__.race.rider.bike.tyres==='race'", 'Restored tyres did not apply on direct restart');
  await evaluate('__FORZERO__.ui.exitActivity.click()');
  assert.equal(await evaluate(`(async () => {
    const f = __FORZERO__, dialog = f.ui.settingsDialog;
    f.openSettings('bike');
    const previousClose = new Promise(resolve => dialog.addEventListener('close', resolve, { once: true }));
    f.closeSettings();
    f.openSettings('bike');
    await previousClose;
    f.closeSettings();
    return dialog.open;
  })()`), false, 'A queued close event must leave the reopened settings modal closable');
  const generatedModels = JSON.parse(readFileSync(new URL('./fixtures/rider-skin-prompt-models.json', import.meta.url), 'utf8'));
  const quarryModels = JSON.parse(readFileSync(new URL('./fixtures/rider-skin-quarry-models.json', import.meta.url), 'utf8'));
  await evaluate("__FORZERO__.openSettings('bike'); document.getElementById('riderSkinGroup').open=true");
  const invalidSkin = structuredClone(Object.values(generatedModels)[0]);
  invalidSkin.spec.model.parts[1].size = [0.1,99,0.1];
  await evaluate(`(() => {
    const { ui } = __FORZERO__;
    ui.riderSkinImport.value = ${JSON.stringify(JSON.stringify(invalidSkin,null,2))};
    ui.riderSkinImportButton.click();
    const field = [...document.querySelectorAll('#riderSkinDiagnostics button')].find(btn => btn.textContent.includes('spec.model.parts[1].size[1]'));
    if (!field) throw Error('The wrapped model did not report the exact invalid size axis');
    field.click();
  })()`);
  assert.equal(await evaluate(`__FORZERO__.ui.riderSkinImport.value.slice(__FORZERO__.ui.riderSkinImport.selectionStart,__FORZERO__.ui.riderSkinImport.selectionEnd)`),'99','Field diagnostics select the invalid JSON value');
  for (const [tier, proposal] of [...Object.entries(generatedModels), ...Object.entries(quarryModels)]) {
    await evaluate(`(() => {
      const { ui } = __FORZERO__;
      const input = document.getElementById('riderSkinFileInput'), files = new DataTransfer();
      files.items.add(new File([${JSON.stringify(JSON.stringify(proposal))}], ${JSON.stringify(tier + '.json')}, { type: 'application/json' }));
      input.files = files.files;
      input.dispatchEvent(new Event('change'));
    })()`);
    await wait(`JSON.parse(__FORZERO__.ui.riderSkinImport.value || 'null')?.spec.id === ${JSON.stringify(proposal.spec.id)}`,
      'The ' + tier + ' reference-generated file did not load in the garage');
    const previousSkin = await evaluate('__FORZERO__.ui.riderSkin.value');
    await evaluate("__FORZERO__.ui.riderSkinImportButton.click()");
    await wait(`(() => { const canvas=document.getElementById('riderSkinCanvas');
      return !document.getElementById('riderSkinPreview').hidden && !canvas.hidden &&
        (canvas.width!==300 || canvas.height!==150); })()`, 'The ' + tier + ' preview did not render');
    assert.equal(await evaluate('__FORZERO__.ui.riderSkin.value'), previousSkin, 'Previewing a draft must preserve the equipped skin');
    assert.ok((await evaluate("document.getElementById('riderSkinCost').textContent")).includes('Parts ' + proposal.spec.model.parts.length + '/'),
      'Preview must show part usage for the current model');
    const previewRect = await evaluate(`(async () => {
      const canvas = document.getElementById('riderSkinCanvas');
      const action = document.getElementById('riderSkinPreviewAction');
      action.value = 'ride';
      action.dispatchEvent(new Event('change'));
      canvas.scrollIntoView({ block: 'center', behavior: 'instant' });
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const rect = canvas.getBoundingClientRect();
      return { x: Math.round(rect.left), y: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) };
    })()`);
    const clip = { ...previewRect, scale: 1 };
    const fullPreviewPng = (await rpc('Page.captureScreenshot', { format: 'png', clip }, sessionId)).data;
    assert.ok(pngColorCount(fullPreviewPng) >= 8, 'The ' + tier + ' full-body WebGL preview rendered uniform background only');
    const faceLabel = await evaluate(`(async () => {
      const focus = document.getElementById('riderSkinPreviewFocus');
      if (focus.textContent !== 'Face Close-Up') throw Error('Unexpected initial preview focus label: ' + focus.textContent);
      focus.click();
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      return focus.textContent;
    })()`);
    assert.equal(faceLabel, 'Full-Body View', 'Preview focus did not toggle to face view');
    const facePreviewPng = (await rpc('Page.captureScreenshot', { format: 'png', clip }, sessionId)).data;
    assert.ok(pngColorCount(facePreviewPng) >= 8, 'The ' + tier + ' face close-up WebGL preview rendered uniform background only');
    assert.notEqual(facePreviewPng, fullPreviewPng, 'The ' + tier + ' face close-up did not change the rendered camera view');
    await evaluate(`(() => {
      const action = document.getElementById('riderSkinPreviewAction');
      const focus = document.getElementById('riderSkinPreviewFocus');
      focus.click();
      if (focus.textContent !== 'Face Close-Up') throw Error('Preview focus did not restore full view: ' + focus.textContent);
      action.value = 'steer';
      action.dispatchEvent(new Event('change'));
      document.getElementById('riderSkinApply').click();
    })()`);
    assert.equal(await evaluate('__FORZERO__.ui.riderSkin.value'), proposal.spec.id, 'The ' + tier + ' reference-generated skin did not apply');
  }
  const savedDriver = "JSON.parse(qaPlayerStorage.getItem('szu-litchi-driver-1'))";
  const managedSkin = await evaluate(`(() => {
    const f = __FORZERO__, name = document.getElementById('riderSkinName');
    const before = ${savedDriver}.skinSpecHash;
    if (name.value !== f.ui.riderSkin.selectedOptions[0].textContent) throw Error('Skin name did not follow the selection');
    name.value = '   ';
    document.getElementById('riderSkinRename').click();
    if (f.ui.riderSkinStatus.textContent !== 'Enter a skin name between 1 and 32 characters.') {
      throw Error('Unexpected blank-name status: ' + f.ui.riderSkinStatus.textContent);
    }
    name.value = '  Garage QA Renamed  ';
    document.getElementById('riderSkinRename').click();
    const { skinId: id, skinSpec: spec, skinSpecHash: hash } = ${savedDriver};
    if (hash === before || name.value !== spec.label || f.ui.riderSkin.selectedOptions[0].textContent !== spec.label) {
      throw Error('Renamed skin did not update the equipped profile and garage options');
    }
    return { id, label: spec.label, hash };
  })()`);
  assert.equal(managedSkin.label, 'Garage QA Renamed');
  assert.deepEqual(await evaluate('qaErrors'), [], 'desktop rider skin preview and rename errors');
  const garageTimeOrigin = await evaluate('performance.timeOrigin');
  await evaluate('__FORZERO__.closeSettings()');
  await rpc('Page.reload', {}, sessionId);
  await wait(`globalThis.__FORZERO__?.ready === true && performance.timeOrigin !== ${garageTimeOrigin}`, 'Desktop garage did not reload');
  assert.deepEqual(await evaluate(`(() => {
    const f = __FORZERO__;
    f.openSettings('bike');
    document.getElementById('riderSkinGroup').open = true;
    return { id: f.ui.riderSkin.value, label: document.getElementById('riderSkinName').value, hash: ${savedDriver}.skinSpecHash };
  })()`), managedSkin, 'The renamed skin and equipped hash must survive a page reload');
  assert.equal(await evaluate(`(() => {
    const f = __FORZERO__, { phase } = f.race;
    f.closeSettings();
    f.race.phase = 'count';
    f.openSettings('bike');
    const locked = f.ui.riderSkin.disabled && document.getElementById('riderSkinManage').hidden;
    f.closeSettings();
    f.race.phase = phase;
    f.openSettings('bike');
    return locked && !document.getElementById('riderSkinManage').hidden;
  })()`), true, 'Active skin management should hide during countdown');
  const dragPreviewRect = await evaluate(`(async () => {
    const f = __FORZERO__, canvas = document.getElementById('riderSkinCanvas');
    document.getElementById('riderSkinLoadDraft').click();
    const draft = f.ui.riderSkinImport.value;
    if (draft !== JSON.stringify(${savedDriver}.skinSpec, null, 2) || document.getElementById('riderSkinPreview').hidden) {
      throw Error('Loading the saved model did not open its draft preview');
    }
    if (getComputedStyle(canvas).touchAction !== 'none') throw Error('Touch drag can scroll the preview canvas');
    canvas.scrollIntoView({ block: 'center', behavior: 'instant' });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const { left, top, width, height } = canvas.getBoundingClientRect();
    return { x: Math.round(left), y: Math.round(top), width: Math.round(width), height: Math.round(height), scale: 1 };
  })()`);
  const previewFrame = async () => (await rpc('Page.captureScreenshot', { format: 'png', clip: dragPreviewRect }, sessionId)).data;
  const beforeDrag = await previewFrame();
  assert.ok(pngColorCount(beforeDrag) >= 8, 'Loaded draft must render model geometry');
  const dragStart = { x: dragPreviewRect.x + Math.round(dragPreviewRect.width / 4), y: dragPreviewRect.y + Math.round(dragPreviewRect.height / 2) };
  const dragEnd = { ...dragStart, x: dragStart.x + Math.round(dragPreviewRect.width / 4) };
  await rpc('Input.dispatchMouseEvent', { type: 'mousePressed', ...dragStart, button: 'left', buttons: 1, clickCount: 1 }, sessionId);
  await rpc('Input.dispatchMouseEvent', { type: 'mouseMoved', ...dragEnd, buttons: 1 }, sessionId);
  await rpc('Input.dispatchMouseEvent', { type: 'mouseReleased', ...dragEnd, button: 'left', clickCount: 1 }, sessionId);
  await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  const afterDrag = await previewFrame();
  assert.ok(pngColorCount(afterDrag) >= 8);
  assert.notEqual(afterDrag, beforeDrag, 'Pointer drag must change the idle preview frame');
  await evaluate(`(async () => {
    document.getElementById('riderSkinPreviewRotate').click();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  })()`);
  const afterRotateButton = await previewFrame();
  assert.notEqual(afterRotateButton, afterDrag, 'The rotate button must still change the frame after dragging');
  await evaluate(`(async () => {
    const canvas = document.getElementById('riderSkinCanvas');
    const dispatch = (type, clientX) => canvas.dispatchEvent(new PointerEvent(type, {
      pointerId: 42, pointerType: 'touch', isPrimary: true, button: 0, clientX,
    }));
    dispatch('pointerdown', ${dragEnd.x});
    dispatch('pointermove', ${dragStart.x});
    dispatch('pointercancel', ${dragStart.x});
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  })()`);
  const afterTouch = await previewFrame();
  assert.notEqual(afterTouch, afterRotateButton, 'Touch drag must change the idle preview frame');
  await evaluate(`(async () => {
    document.getElementById('riderSkinCanvas').dispatchEvent(new PointerEvent('pointermove', {
      pointerId: 42, pointerType: 'touch', clientX: ${dragEnd.x},
    }));
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  })()`);
  assert.equal(await previewFrame(), afterTouch, 'A cancelled pointer must stop rotating the preview');

  assert.deepEqual(await evaluate(`(async () => {
    const f = __FORZERO__, click = HTMLAnchorElement.prototype.click;
    let download;
    HTMLAnchorElement.prototype.click = function () {
      download = fetch(this.href).then(async response => ({
        filename: this.download, type: response.headers.get('Content-Type'), matches: await response.text() === f.ui.riderSkinImport.value,
      }));
    };
    try { document.getElementById('riderSkinExport').click(); return await download; }
    finally { HTMLAnchorElement.prototype.click = click; }
  })()`), { filename: `${managedSkin.id}.json`, type: 'application/json', matches: true }, 'Garage export must download plain SkinSpec JSON');

  const staleSkinSave = await evaluate('__FORZERO__.buildSaveSnapshot()');
  assert.deepEqual(await evaluate(`(() => {
    const f = __FORZERO__, remove = document.getElementById('riderSkinDelete'), select = f.ui.riderSkin;
    const id = select.value;
    remove.click();
    const armed = [remove.textContent, ${savedDriver}.skinId, select.value];
    select.value = 'default';
    select.dispatchEvent(new Event('change'));
    const switched = [remove.textContent, document.getElementById('riderSkinManage').hidden];
    select.value = id;
    select.dispatchEvent(new Event('change'));
    remove.click();
    f.closeSettings();
    f.openSettings('bike');
    const reopened = remove.textContent;
    remove.click();
    return { armed, switched, reopened };
  })()`), {
    armed: ['Confirm Delete', managedSkin.id, managedSkin.id], switched: ['Delete Skin', true], reopened: 'Delete Skin',
  });
  await wait("document.getElementById('riderSkinDelete').textContent === 'Delete Skin'", 'Delete confirmation did not expire');
  assert.deepEqual(await evaluate(`(() => {
    const f = __FORZERO__, remove = document.getElementById('riderSkinDelete');
    remove.click();
    remove.click();
    const { skinId, skinVersion, skinSpec, skinSpecHash } = ${savedDriver};
    return { skinId, skinVersion, skinSpec, skinSpecHash, value: f.ui.riderSkin.value,
      hasDeleted: Array.from(f.ui.riderSkin.options, option => option.value).includes(${JSON.stringify(managedSkin.id)}),
      hidden: document.getElementById('riderSkinManage').hidden, status: f.ui.riderSkinStatus.textContent };
  })()`), {
    skinId: 'default', skinVersion: defaultRiderSkin.schemaVersion, skinSpec: null, skinSpecHash: null, value: 'default',
    hasDeleted: false, hidden: true, status: 'Skin deleted.',
  });
  assert.equal(await evaluate(`(async () => {
    const f = __FORZERO__;
    await f.applySaveSnapshot(${JSON.stringify(staleSkinSave)}, { preferIncoming: true });
    return f.ui.riderSkin.value === 'default' && !Array.from(f.ui.riderSkin.options).some(option => option.value === ${JSON.stringify(managedSkin.id)});
  })()`), true, 'An older backup must keep the deleted skin out of the garage');
  await evaluate('__FORZERO__.closeSettings()');
  assert.deepEqual(await evaluate('qaErrors'), [], 'desktop rider skin management errors');
  console.log('Garage skin rename, reload, draft, JSON export, drag rotation, and confirmed deletion passed.');

  const model = {
    ...defaultRiderSkin, id:'qa_save_skin', label:'Save QA', class:'model',
    headMode:'integrated', limbMode:'full', accessories:[],
    bounds:{width:.90,height:1.60,depth:.80},triangleBudget:2400,
    model:{version:1,parts:[
      {id:'body',primitive:'ellipsoid',material:'bodyMain',center:[-.15,1.15,0],size:[.20,.28,.20]},
      {id:'head',primitive:'ellipsoid',material:'bodyMain',center:[.05,1.55,0],size:[.15,.16,.15]},
      {id:'foot_anchor',primitive:'box',material:'bodyMain',center:[-.20,.55,0],size:[.10,.06,.10]},
    ]},
    palette:{bodyMain:'#112233'},
  };
  assert.deepEqual(await evaluate(`(async()=>{
    const f=__FORZERO__, model=${JSON.stringify(model)}, extra={...model,id:'qa_second_skin'};
    const library='forzero-rider-skins-v1', driver='szu-litchi-driver-1';
    const snapshot=storage=>({format:'forzero-6-save',version:1,storage});
    const options=()=>Array.from(f.ui.riderSkin.options,option=>option.value);
    qaPlayerStorage.removeItem(library);
    await f.applySaveSnapshot(snapshot({[driver]:JSON.stringify({skinId:model.id,skinSpec:model})}),{preferIncoming:true});
    const embedded=[f.ui.riderSkin.value,options().includes(model.id)];
    await f.applySaveSnapshot(snapshot({[library]:JSON.stringify([model,extra]),[driver]:JSON.stringify({skinId:extra.id})}),{preferIncoming:true});
    const saved=await f.buildSaveSnapshot();
    qaPlayerStorage.removeItem(library);qaPlayerStorage.removeItem(driver);
    await f.applySaveSnapshot(saved,{preferIncoming:true});
    const restored=[f.ui.riderSkin.value,JSON.parse(saved.storage[library]).length,options().includes(model.id)];
    return [embedded,restored];
  })()`), [['qa_save_skin',true],['qa_second_skin',2,true]]);

  await rpc('Page.bringToFront', {}, sessionId);
  const { x: expandX, y: expandY, target } = await evaluate(`(async () => {
    const button = __FORZERO__.ui.expand;
    button.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    await new Promise(resolve => requestAnimationFrame(resolve));
    const bounds = button.getBoundingClientRect();
    const x = bounds.left + bounds.width / 2, y = bounds.top + bounds.height / 2;
    const hit = document.elementFromPoint(x, y);
    return { x, y, target: button.contains(hit) ? button.id : hit?.id || hit?.tagName || null };
  })()`);
  assert.equal(target, 'expand', 'Fullscreen button must be visible and receive the pointer');
  const expand = { x: expandX, y: expandY };
  await rpc('Input.dispatchMouseEvent',{type:'mousePressed',...expand,button:'left',clickCount:1},sessionId);
  await rpc('Input.dispatchMouseEvent',{type:'mouseReleased',...expand,button:'left',clickCount:1},sessionId);
  await wait("document.fullscreenElement===__FORZERO__.stage||__FORZERO__.stage.classList.contains('expanded')", 'Stage did not go fullscreen');
  assert.equal(await evaluate('__FORZERO__.stage.contains(__FORZERO__.ui.cameraToggle) && __FORZERO__.ui.cameraToggle.getBoundingClientRect().width > 0'), true);
  await evaluate('__FORZERO__.ui.menuButton.click()');
  const onStage = id => evaluate(`(() => {
    const b=document.getElementById(${JSON.stringify(id)}), r=b.getBoundingClientRect();
    return __FORZERO__.stage.contains(b) && r.width>0 && r.height>0 && r.left>=0 && r.top>=0 &&
      r.right<=innerWidth+1 && r.bottom<=innerHeight+1 && b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  })()`);
  for (const id of ['medalButton','bikeButton','rcNav-story','onlineButton','raceCenter']) {
    assert.ok(await onStage(id),'Full screen must keep '+id+' reachable');
  }
  await evaluate("document.getElementById('raceCenter').click()");
  for (const id of ['coursePicker','raceMode','startTrial','rcCurrentBuild']) assert.ok(await onStage(id),id);
  await evaluate("document.getElementById('menuClose').click();__FORZERO__.ui.cameraToggle.click()");
  assert.deepEqual(await evaluate('[__FORZERO__.stage.dataset.cameraView,__FORZERO__.ui.cameraModeTag.textContent,__FORZERO__.ui.cameraToggle.getAttribute("aria-label")]'),
    ['first', '1P', 'Switch camera, current: First-person view']);
  await evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyV'}))");
  assert.deepEqual(await evaluate('[__FORZERO__.stage.dataset.cameraView,__FORZERO__.ui.cameraModeTag.textContent]'), ['second', '2P']);
  assert.equal(await evaluate("document.fullscreenElement===__FORZERO__.stage||__FORZERO__.stage.classList.contains('expanded')"), true);
  await evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyV'}))");
  await verifySideCamera('Switch camera, current: Side tracking');
  assert.ok(await onStage('cameraToggle'),'Side tracking keeps the fullscreen camera toggle reachable');
  await evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyV'}));__FORZERO__.ui.expand.click()");
  await wait("!document.fullscreenElement&&!__FORZERO__.stage.classList.contains('expanded')", 'Stage did not leave fullscreen');
  assert.equal(await evaluate('__FORZERO__.stage.dataset.cameraView'), 'third');
  assert.deepEqual(await evaluate('[__FORZERO__.preferences.cameraView,__FORZERO__.ui.cameraModeTag.textContent]'), ['third','3P']);

  await evaluate(`(()=>{
    const f=__FORZERO__,u=f.ui;
    f.openSettings();
    // Archived clear-day ghosts were recorded under the fixed noon preset.
    const flow=document.getElementById('timeFlow');
    if(flow.checked)flow.click();
    document.querySelector('#skyControls [data-minute="720"]').click();
    if(f.preferences.sky.minute!==720 || f.preferences.sky.period!=='fixed')throw Error('Fixed noon preset');
    for (const [control,value] of [[u.settingsWeather,'day'],[u.settingsTraffic,'sparse'],
      [u.settingsWindSpeed,'0'],[u.settingsWindDir,'0'],[u.settingsWindMode,'steady']]) {
      control.value=value;control.dispatchEvent(new Event('change'));
    }
    u.settingsCollision.checked=false;u.settingsCollision.dispatchEvent(new Event('change'));
    f.closeSettings();
  })()`);
  // Check the four fixed choices before adding a weekly race and a workshop route to the same picker.
  await verifyShunde2Ui({ workshop: true });
  const calmCourse = coursesByCampus.shunde.find(event=>event.id===fixtures.shunde.ghost.course.id);
  const windyGhost = environmentGhost(calmCourse,{...fixtures.shunde.ghost.run,vehicle:fixtures.shunde.ghost.rider.vehicle},
    {...fixtures.shunde.ghost.rider,name:'Wind QA'},{ windSpeed:15 });
  await uploadGhost(windyGhost);
  await wait(`__FORZERO__.ui.friendStatus.textContent==='Ghost conditions differ from the current settings. The ghost was archived.'`,
    'Different wind did not report an incompatible ghost');
  assert.deepEqual(await evaluate(`(async()=>{
    const f=__FORZERO__, saved=await f.buildSaveSnapshot(), archived=saved.friends.some(({score})=>score.name===${JSON.stringify(windyGhost.rider.name)});
    return {archived, opponent:f.race.opponent, phase:f.race.phase};
  })()`),{archived:true,opponent:null,phase:'free'},'Different wind file entered live comparison');
  await evaluate('__FORZERO__.ui.friendClose.click()');

  const added=JSON.parse(await readFile(new URL('./fixtures/map-registered-regression.json',import.meta.url),'utf8'));
  for (const campus of ['gdut','zzu','whut','shunde2','shunde']) {
    const ghost = (fixtures[campus]??added[campus]).ghost;
    await uploadGhost(ghost);
    await wait(`__FORZERO__.ui.friendStatus.textContent==='Ghost conditions are unverified. The ghost was archived.'`,
      `${campus} unverified ghost did not report archive status`);
    const archive = await evaluate(`(async()=>{
      const f=__FORZERO__, saved=await f.buildSaveSnapshot();
      const archived=saved.friends.find(({score})=>score.campus===${JSON.stringify(campus)} && score.name===${JSON.stringify(ghost.rider.name)});
      return {layout:archived?JSON.parse(archived.replay).course.layout:null,opponent:f.race.opponent?.name??null};
    })()`);
    assert.equal(archive.layout,ghost.course.layout,`${campus} unverified ghost replay did not survive archival`);
    assert.notEqual(archive.opponent,ghost.rider.name,`${campus} unverified ghost entered live comparison`);
    await evaluate('__FORZERO__.ui.friendClose.click()');
    const legacyEvent = coursesByCampus[campus].find(event=>event.id===ghost.course.id);
    const verified = environmentGhost(legacyEvent,{...ghost.run,vehicle:ghost.rider.vehicle},{...ghost.rider,name:`Verified ${campus} QA`});
    await uploadGhost(verified);
    await wait(`__FORZERO__.activeCampus===${JSON.stringify(campus)} && __FORZERO__.race.event.id===${JSON.stringify(ghost.course.id)} && __FORZERO__.race.opponent?.name===${JSON.stringify(verified.rider.name)} && !__FORZERO__.ui.friendDialog.open`, `${campus} matching ghost import or map travel failed`);
    assert.equal(await evaluate('__FORZERO__.race.opponent.time'), ghost.run.time);
    assert.equal(await evaluate('__FORZERO__.race.opponent.environment'),verified.course.environment);
    assert.equal(await evaluate(`/[\\p{Script=Han}]/u.test(__FORZERO__.ui.courseBrief.textContent + __FORZERO__.ui.stationList.textContent + __FORZERO__.ui.campusName.textContent)`), false, `${campus} course copy or checkpoint names`);
    console.log(campus, 'unverified ghost archived and matching ghost accepted through the packaged browser UI');
    if (campus === 'gdut') {
      const roomGhost = environmentGhost(legacyEvent, {...ghost.run, vehicle:ghost.rider.vehicle},
        {...ghost.rider, name:'Room Seed QA'}, { trafficSeed:2318273997 });
      await uploadGhost(roomGhost);
      await wait("__FORZERO__.race.opponent?.name==='Room Seed QA' && !__FORZERO__.ui.friendDialog.open", 'matching room-seeded ghost was archived without starting a challenge');
      await evaluate('__FORZERO__.ui.friendButton.click()');
      await wait("__FORZERO__.ui.friendScores.textContent.includes('Uses the Recorded Room Seeds') && [...__FORZERO__.ui.friendScores.querySelectorAll('.friend-play:not(:disabled)')].some(button=>button.getAttribute('aria-label').includes('Room Seed QA'))",
        'archived room-seeded ghost was unavailable');
      await evaluate("[...__FORZERO__.ui.friendScores.querySelectorAll('.friend-play:not(:disabled)')].find(button=>button.getAttribute('aria-label').includes('Room Seed QA')).click()");
      await wait('!__FORZERO__.ui.friendDialog.open', 'room-seeded replay did not load from archive');
      await evaluate('__FORZERO__.ui.startTrial.click()');
      await wait("__FORZERO__.race.phase==='count'&&__FORZERO__.race.raceTraffic.seed==='2318273997'&&__FORZERO__.race.environmentKey===__FORZERO__.race.opponent.environment",
        'solo race did not use the recorded room formation');
      await evaluate('__FORZERO__.ui.exitActivity.click()');
    }
    if (campus === 'zzu') {
      await wait('qaTrafficDraws > 0', 'Traffic instancing was not exercised');
      console.log('Traffic drew through WebGL instancing.');
    }
    if (campus === 'shunde') {
      await evaluate('__FORZERO__.ui.exitActivity.click()');
      await evaluate("__FORZERO__.ui.menuButton.click();document.getElementById('rcNav-explore').click()");
      assert.equal(await evaluate("document.getElementById('rcRoute').disabled"), true, 'Shunde without workshop network must disable route workshop shortcut');
      await evaluate("document.getElementById('menuClose').click()");
      console.log('Shunde2 desktop travel, English map, course selector and start passed.');
      continue;
    }
    const weeklyCode = await evaluate('__FORZERO__.ui.seedButton.click();__FORZERO__.ui.weeklyCode.value');
    const seedPrefix={gdut:'G1',zzu:'Z1',whut:'W1',shunde2:'Q1'}[campus];
    assert.match(weeklyCode,new RegExp(`^${seedPrefix}-W\\d{8}$`));
    await evaluate('__FORZERO__.ui.weeklyPlay.click()');
    await wait(`__FORZERO__.race.event.seed===${JSON.stringify(weeklyCode)} && !__FORZERO__.ui.seedDialog.open`, `${campus} weekly route was not selected`);
    assert.equal(await evaluate('__FORZERO__.race.opponent===null && Boolean(__FORZERO__.race.event.environment?.weather)'), true);
    await evaluate('__FORZERO__.ui.startTrial.click()');
    await wait("__FORZERO__.race.phase==='count'||__FORZERO__.race.phase==='race'", `${campus} weekly route did not start`);
    await evaluate('__FORZERO__.ui.exitActivity.click()');
    await wait("__FORZERO__.race.phase==='free'", `${campus} failed to return to free ride`);
    console.log(campus, 'weekly route selected and started', weeklyCode);

    setActiveCampus(campus);
    buildRidingScene(campus);
    const network = networkForCampus(campus);
    const waypoints = {gdut:['south','cs','east','cs','south','cs','east'],zzu:['southR','towerE','east'],whut:['dorm','west','east']}[campus] ??
      Object.keys(network.endpoints).slice(0, 3);
    const route = buildCustomNetworkRoute(campus, waypoints, network);
    assert.equal(route.valid, true);
    const event = makeNetworkCourse(route.route, network);
    if (campus === 'gdut') {
      assert.ok(route.totalLength > 1280 && route.code.length > 256);
      await evaluate('__FORZERO__.ui.miniButton.click()');
      assert.equal(await evaluate("document.getElementById('hospitalRoute') === null"), true);
      assert.equal(await evaluate('__FORZERO__.ui.mapRouteBuild.hidden'), false);
      await evaluate('__FORZERO__.ui.mapRouteBuild.click()');
      assert.match(await evaluate('__FORZERO__.ui.routeBuilderStatus.textContent'), /max 20000 m and 1024 road segments/);
      assert.equal(await evaluate('__FORZERO__.ui.routeBuildApply.disabled'), true);
      await evaluate('__FORZERO__.ui.mapReturn.click();__FORZERO__.ui.seedButton.click();__FORZERO__.ui.seedInput.select()');
      assert.equal(await evaluate('__FORZERO__.ui.seedInput.maxLength'), saveRules.ROUTE_RULES.maxCodeLength);
      await rpc('Input.insertText', { text: route.code }, sessionId);
      assert.equal(await evaluate('__FORZERO__.ui.seedInput.value'), route.code);
      await evaluate('__FORZERO__.ui.seedForm.requestSubmit()');
      await wait(`!__FORZERO__.ui.seedDialog.open && __FORZERO__.race.event.id===${JSON.stringify(event.id)}`, 'GDUT long workshop code did not import');
      await evaluate('__FORZERO__.ui.startTrial.click()');
      await wait("__FORZERO__.race.phase==='count'||__FORZERO__.race.phase==='race'", 'GDUT long workshop route did not start');
      await evaluate('__FORZERO__.ui.exitActivity.click()');
    }
    const networkGhost = environmentGhost(event, { ...event.benchmark, vehicle: 'bike' }, { name: 'Workshop QA', paint: 'classic' });
    await uploadGhost(networkGhost);
    await wait(`__FORZERO__.race.event.id===${JSON.stringify(event.id)} && __FORZERO__.race.opponent?.name==='Workshop QA' && !__FORZERO__.ui.friendDialog.open`,
      `${campus} workshop ghost did not reconstruct its course`);
    await evaluate('__FORZERO__.ui.friendButton.click()');
    await wait("Boolean(__FORZERO__.ui.friendScores.querySelector('.friend-play:not(:disabled)'))", `${campus} workshop ghost was missing from the archive`);
    assert.equal(await evaluate('__FORZERO__.ui.friendCourse.value'), event.id);
    await evaluate("__FORZERO__.ui.friendScores.querySelector('.friend-play').click()");
    await wait("__FORZERO__.race.opponent?.name==='Workshop QA' && !__FORZERO__.ui.friendDialog.open", `${campus} archive could not reload workshop ghost`);
  }
  setActiveCampus('shunde');
  buildRidingScene('shunde');
  const lake = getCourseVariant(coursesByCampus.shunde.find(event=>event.id==='qingyun-lake'),{direction:'reverse',laps:3});
  const variantGhost = environmentGhost(lake,{...lake.benchmark,vehicle:'bike'},{name:'Reverse QA',paint:'classic'});
  await uploadGhost(variantGhost);
  await wait("__FORZERO__.race.opponent?.name==='Reverse QA' && !__FORZERO__.ui.friendDialog.open", 'Reverse three-lap ghost did not import');
  await evaluate('__FORZERO__.ui.friendButton.click()');
  await wait(`[...__FORZERO__.ui.friendScores.querySelectorAll('.friend-play:not(:disabled)')].some(button=>button.getAttribute('aria-label').includes('Reverse'))`, 'Archived reverse three-lap ghost was disabled');
  await evaluate(`[...__FORZERO__.ui.friendScores.querySelectorAll('.friend-play:not(:disabled)')].find(button=>button.getAttribute('aria-label').includes('Reverse')).click()`);
  await wait("!__FORZERO__.ui.friendDialog.open && __FORZERO__.race.opponent?.name?.startsWith('Reverse')", 'Archived reverse three-lap ghost did not launch');
  assert.deepEqual(await evaluate('__FORZERO__.race.event.variant'),{direction:'reverse',laps:3});
  await evaluate(`(()=>{
    const f=__FORZERO__,u=f.ui;
    f.openSettings();u.settingsWindSpeed.value='15';u.settingsWindSpeed.dispatchEvent(new Event('change'));
    f.closeSettings();u.startTrial.click();
  })()`);
  await wait("__FORZERO__.ui.friendDialog.open && __FORZERO__.ui.friendStatus.textContent==='Conditions differ. Cannot race.'",
    'A selected friend ghost did not recheck the environment at race start');
  assert.equal(await evaluate('__FORZERO__.race.phase'),'free');
  assert.ok(await evaluate(`(()=>{
    const f=__FORZERO__,u=f.ui,r=f.race;
    u.friendClose.click();f.openSettings();u.settingsWindSpeed.value='0';u.settingsWindSpeed.dispatchEvent(new Event('change'));
    f.closeSettings();u.startTrial.click();
    const matched=r.phase==='count' && r.opponent?.name==='Reverse QA' && r.opponent.environment===r.environmentKey;
    const frozen = r.environmentKey;
    f.openSettings();u.settingsWindSpeed.value='15';u.settingsWindSpeed.dispatchEvent(new Event('change'));
    f.closeSettings();u.startTrial.click();
    const guarded = r.phase==='count' && r.environmentKey===frozen && !u.notice.hidden && u.notice.textContent==='Conditions differ. Cannot race.';
    f.openSettings();u.settingsWindSpeed.value='0';u.settingsWindSpeed.dispatchEvent(new Event('change'));f.closeSettings();
    u.exitActivity.click();
    return matched && guarded;
  })()`),'Matching wind must allow launch and a rejected restart must keep the current countdown');
  await evaluate(`(()=>{
    const u=__FORZERO__.ui;
    u.coursePicker.disabled = false;
    u.coursePicker.value = 'qingyun-lake';
    u.coursePicker.dispatchEvent(new Event('change'));
  })()`);
  await wait("!__FORZERO__.ui.courseVariants.hidden && !__FORZERO__.ui.courseLaps.hidden", 'Loop options did not appear');
  await evaluate(`(()=>{
    const u=__FORZERO__.ui;
    u.courseDirection.value = 'reverse';
    u.courseDirection.dispatchEvent(new Event('change'));
    u.courseLaps.value = '3';
    u.courseLaps.dispatchEvent(new Event('change'));
    u.raceMode.value = 'team';
    u.raceMode.dispatchEvent(new Event('change'));
    u.aiDifficulty.value = 'strong';
    u.startTrial.click();
  })()`);
  await wait("__FORZERO__.race.phase==='count' && __FORZERO__.race.rivals.length===3", 'Reverse three-lap AI race failed to start');
  assert.deepEqual(await evaluate('__FORZERO__.race.event.variant'), { direction: 'reverse', laps: 3 });
  assert.equal(await evaluate('__FORZERO__.race.aiDifficulty'), 'strong');
  assert.equal(await evaluate('__FORZERO__.ui.callTitle.textContent'), '');
  assert.match(await evaluate('__FORZERO__.ui.callValue.textContent'), /^[1-9]$/);
  await evaluate('(()=>{const f=__FORZERO__;f.race.splits=Array.from(f.race.reference.splits);f.race.nextGate=f.race.event.gates.length;f.race.finishAt(f.race.splits.at(-1));f.updateHud()})()');
  assert.equal(await evaluate('__FORZERO__.ui.callTitle.textContent'), 'Finished');
  assert.deepEqual(await evaluate(`(() => {
    const { race, ui } = __FORZERO__, record = race.lastRun.replayRecord;
    ui.reviewMapButton.click();
    return [record.matchId === race.attemptId, record.result.timeMs === race.lastRun.time,
      record.result.splitsMs.length === race.lastRun.splits.length, record.segments[0].mapId === race.event.campus];
  })()`), [true, true, true, true]);
  await wait('!__FORZERO__.ui.mapReplay.hidden', 'Timed replay controls did not open after a race');
  await evaluate(`(() => {
    const selector = document.getElementById('replaySplit');
    selector.selectedIndex = 2;
    selector.dispatchEvent(new Event('change'));
  })()`);
  await wait('Number(__FORZERO__.ui.replayDetail.dataset.timeMs) === __FORZERO__.race.lastRun.splits[1]',
    'Timed replay did not seek to the chosen original split time');
  await evaluate('__FORZERO__.ui.mapReturn.click()');
  assert.equal(await evaluate('/[\\p{Script=Han}]/u.test(__FORZERO__.ui.raceReview.innerText)'), false);
  await chooseLanguage('zh-CN');
  await evaluate('__FORZERO__.closeSettings();__FORZERO__.updateHud()');
  assert.equal(await evaluate('__FORZERO__.ui.callTitle.textContent'), '完赛');
  assert.deepEqual(await evaluate('__FORZERO__.race.event.variant'), { direction: 'reverse', laps: 3 });

  // Verify every gate sector in RaceReview (including the final sector) can launch practice,
  // and non-zero fromGate practice anchors the ghost at practice origin and aligns split deltas.
  const reviewPracticeProbe = await evaluate(`(() => {
    const f = __FORZERO__, u = f.ui, r = f.race;
    const savedCourse = u.coursePicker.value;
    const savedMode = u.raceMode.value;
    const savedDirection = u.courseDirection.value;
    const savedLaps = u.courseLaps.value;
    const savedCheckpoints = qaPlayerStorage.keys().map(key => [key,qaPlayerStorage.getItem(key)]).filter(([k]) => k.startsWith('checkpoints:'));
    try {
      const stageRows = [...u.sectorRows.querySelectorAll('tr')];
      if (r.event.stages && (stageRows.length !== r.event.stages.length || stageRows.some(tr => !tr.querySelector('.practice-btn')))) {
        throw Error('Staged race review practice buttons missing');
      }
      u.exitActivity.click();
      for (const k of qaPlayerStorage.keys()) {
        if (k.startsWith('checkpoints:')) qaPlayerStorage.removeItem(k);
      }
      u.raceMode.value = 'solo';
      u.raceMode.dispatchEvent(new Event('change'));
      u.coursePicker.disabled = false;
      if (u.courseDirection.value !== 'forward') {
        u.courseDirection.value = 'forward';
        u.courseDirection.dispatchEvent(new Event('change'));
      }
      if (u.courseLaps.value !== '1') {
        u.courseLaps.value = '1';
        u.courseLaps.dispatchEvent(new Event('change'));
      }
      if (r.event.stages || r.event.gates.length < 4) {
        throw Error('Expected non-staged multi-gate course, got ' + JSON.stringify({ id: r.event.id, gates: r.event.gates.length, stages: Boolean(r.event.stages) }));
      }
      const totalGates = r.event.gates.length;
      r.start({ weather: 'day' }, { recordReplay: true });
      while (r.phase === 'count') r.step({ gas: false, brake: false, left: false, right: false, sprint: false });
      f.updateHud();
      const rowSamples = r.event.path.rows.map((row, idx, arr) => [
        Math.round(90000 * idx / Math.max(1, arr.length - 1)),
        row.p[0], row.p[1], row.p[2], 0, 8, 0, 0,
      ]);
      const gateSplits = r.event.gates.map((gate, i) => {
        if (i === 0) return 0;
        if (i === totalGates - 1) return 90000;
        const frac = gate.distance / r.event.length;
        const sample = rowSamples[Math.min(rowSamples.length - 1, Math.round(frac * (rowSamples.length - 1)))];
        sample[1] = gate.p[0]; sample[2] = gate.p[1]; sample[3] = gate.p[2];
        return sample[0];
      });
      r.splits = gateSplits;
      r.replay = { finish: () => rowSamples };
      r.nextGate = totalGates;
      r.finishAt(90000);
      f.updateHud();

      const reviewRows = [...u.sectorRows.querySelectorAll('tr')];
      const buttons = reviewRows.map(tr => tr.querySelector('.practice-btn'));
      if (reviewRows.length !== totalGates || buttons[0] !== null || buttons.slice(1).some(b => !b)) {
        throw Error('Race review practice buttons missing: ' + JSON.stringify({
          id: r.event.id, reviewRows: reviewRows.length, totalGates, phase: r.phase,
          hidden: u.raceReview.hidden, stages: Boolean(r.event.stages), buttons: buttons.map(Boolean),
        }));
      }
      buttons.at(-1).click();
      const lastPractice = { ...r.practice };
      if (lastPractice.fromGate !== totalGates - 2 || lastPractice.toGate !== totalGates - 1) {
        throw Error('Final sector practice launched wrong gates: ' + JSON.stringify(lastPractice));
      }
      u.practiceExit.click();

      u.miniButton.click();
      const mapButtons = [...u.stationList.querySelectorAll('.practice-btn')];
      if (!u.mapScreen.hidden) {
        mapButtons[1].click();
      }
      if (!r.practice || r.practice.fromGate !== 1 || r.practice.toGate !== 2) {
        throw Error('Expected gate 1->2 practice, got ' + JSON.stringify(r.practice));
      }
      while (r.phase === 'count') r.step({ gas: false, brake: false, left: false, right: false, sprint: false });
      r.step({ gas: false, brake: false, left: false, right: false, sprint: false });
      const ghostPos = r.ghost.position;
      const riderPos = r.rider.position;
      const ghostGapDist = Math.hypot(ghostPos[0] - riderPos[0], ghostPos[2] - riderPos[2]);
      const g2 = r.event.gates[2];
      const expectedSector = r.reference.splits[2] - r.reference.splits[1];
      const deltaMs = 175;
      r.elapsed = expectedSector + deltaMs;
      const at = off => {
        const px = g2.p[0] + g2.f[0] * off;
        const pz = g2.p[2] + g2.f[2] * off;
        const py = r.worldQuery.courseGround(r.event, [px, g2.p[1], pz], g2.rise)[1];
        return [px, py, pz];
      };
      r.rider.position = at(0.4);
      if (!r.recordCheckpoint(at(-0.4))) {
        throw Error('Failed synthetic Gate 2 checkpoint pass on ' + r.event.id);
      }
      f.updateHud();
      const sectorDelta = r.sector(2).delta;
      const lastGap = r.lastGap;
      const gapMatch = Math.abs(lastGap - sectorDelta) < 1e-6 && Math.abs(lastGap - deltaMs) < 20;
      u.practiceExit.click();
      if (!u.mapScreen.hidden) u.mapReturn.click();
      return { lastPractice, ghostGapDist, gapMatch, lastGap, sectorDelta, expectedSector, refTime: r.reference?.time ?? null };
    } finally {
      if (r.phase !== 'free') r.abandon();
      if (!u.mapScreen.hidden) u.mapReturn.click();
      for (const k of qaPlayerStorage.keys()) {
        if (k.startsWith('checkpoints:')) qaPlayerStorage.removeItem(k);
      }
      for (const [k, v] of savedCheckpoints) qaPlayerStorage.setItem(k, v);
      u.raceMode.value = savedMode;
      u.raceMode.dispatchEvent(new Event('change'));
      u.coursePicker.value = savedCourse;
      u.coursePicker.dispatchEvent(new Event('change'));
      u.courseDirection.value = savedDirection;
      u.courseDirection.dispatchEvent(new Event('change'));
      u.courseLaps.value = savedLaps;
      u.courseLaps.dispatchEvent(new Event('change'));
    }
  })()`);
  assert.ok(reviewPracticeProbe.ghostGapDist < 3, `Expected practice ghost near rider (<3m), got ${reviewPracticeProbe.ghostGapDist}`);
  assert.equal(reviewPracticeProbe.gapMatch, true, JSON.stringify(reviewPracticeProbe));

  assert.deepEqual(await evaluate('qaErrors'), [], 'desktop errors');

  const exported = await evaluate(`(async()=>{
    const f=__FORZERO__, course=${JSON.stringify(archiveCourse)}, rider=${JSON.stringify(archiveRider)};
    const time=${archiveRun.time}, pose=${JSON.stringify(archiveRun.samples[0].slice(1))};
    const splits=${JSON.stringify(archiveRun.splits)};
    const samples=Array.from({length:8100},(_,i)=>[i===8099?time:i*time/8099,...pose]);
    const friends=Array.from({length:40},(_,i)=>{
      const name='Archive '+i;
      return {score:{campus:course.campus,courseId:course.id,seed:course.seed,layout:course.layout,name,vehicle:rider.vehicle,time},
        replay:JSON.stringify({format:'litchi-ghost',version:1,course,rider:{...rider,name},run:{time,splits,samples}})};
    });
    await f.applySaveSnapshot({format:'forzero-6-save',version:1,storage:{},friends});
    f.openSettings();
    const create=URL.createObjectURL, click=HTMLAnchorElement.prototype.click;
    let blob;
    URL.createObjectURL=value=>{blob=value;return create.call(URL,value)};
    HTMLAnchorElement.prototype.click=()=>{};
    try {
      f.ui.saveExport.click();
      const deadline=performance.now()+10000;
      while(!blob && performance.now()<deadline) await new Promise(resolve=>setTimeout(resolve,25));
      if(!blob) throw Error('Oversized archive export did not produce an importable personal save');
      const data=JSON.parse(await blob.text());
      await f.applySaveSnapshot(data,{preferIncoming:true});
      return {size:blob.size,format:data.format,friends:data.friends,status:f.ui.saveStatus.textContent};
    } finally {
      URL.createObjectURL=create;HTMLAnchorElement.prototype.click=click;f.closeSettings();
    }
  })()`);
  assert.ok(exported.size>0 && exported.size<=saveRules.MAX_SAVE_BYTES);
  assert.equal(exported.format,'forzero-6-save');
  assert.equal(exported.friends,null);
  assert.equal(exported.status,'友人对战档案太大，只导出了个人成绩、车库和皮肤库。');
  assert.deepEqual(await evaluate('qaErrors'), [], 'desktop save export errors');
  }

  async function verifyLauncher() {
    const temp = await mkdtemp(join(tmpdir(),'forzero-install-saves-'));
    const assets = await loadStaticAssets(new URL('./',pathToFileURL(join(desktop,'index.html'))));
    const driver = 'szu-litchi-driver-1';
    const explorerKey = 'szu-litchi-explorer-1';
    const explorerProgress = totalDeliveries => JSON.stringify({ totalDeliveries, bestStreak: 1, discovered: {szu:[],ucl:[],shunde:[]} });
    function makeSaveShell(install) {
      const { saveDir, instanceId } = install;
      const shell = createAppShell({assets,saveDir,instanceId,bootTimeoutMs:0,idleMs:0});
      const [handleRequest] = shell.server.listeners('request');
      shell.server.off('request',handleRequest);
      shell.server.on('request',(req,res)=>{
        if (req.method==='POST' && req.url==='/app/save/pending' && install.blockPending) {
          req.resume();
          res.writeHead(500,{'content-type':'application/json'}).end('{"error":"QA pending write failed"}');
          return;
        }
        if (req.method==='POST' && req.url==='/app/save') {
          if (install.blockWrites) {
            req.resume();
            res.writeHead(500,{'content-type':'application/json'}).end('{"error":"QA disk write failed"}');
            return;
          }
          if (install.holdNextSave) {
            install.holdNextSave = false;
            const end = res.end.bind(res);
            res.end = (...args) => {
              install.heldSave = {status: res.statusCode, release: () => {
                if (!res.destroyed && !res.writableEnded) end(...args);
              }};
              return res;
            };
          }
        }
        handleRequest(req,res);
      });
      return shell;
    }
    const makeInstall = async (name, progress = {}) => {
      const saveDir = join(temp,name);
      const file = join(saveDir,'player-data.json');
      const instanceId = createHash('sha256').update(saveDir).digest('hex');
      const snapshot = {
        format:'forzero-6-save',version:1,updatedAt:'2000-01-01T00:00:00Z',
        storage:{[driver]:JSON.stringify({name}), ...progress},
        friends:[{score:{campus:archiveCourse.campus,courseId:archiveCourse.id,layout:archiveCourse.layout,
          name,vehicle:archiveRider.vehicle,time:archiveRun.time},replay:JSON.stringify(fixtures.shunde.ghost)}],
      };
      await mkdir(saveDir);
      await writeFile(file,JSON.stringify(snapshot));
      const install = {saveDir,file,instanceId,shell:null,blockWrites:false,blockPending:false,holdNextSave:false,heldSave:null};
      install.shell = makeSaveShell(install);
      return install;
    };
    const loadSave = async install => JSON.parse(await readFile(install.file,'utf8'));
    async function waitForAutosave(install, name) {
      const deadline = Date.now()+12_000;
      for (;;) {
        const saved = await loadSave(install);
        if (saved.updatedAt!=='2000-01-01T00:00:00Z') {
          assert.equal(JSON.parse(saved.storage[driver]).name,name);
          assert.deepEqual(saved.friends.map(({score})=>score.name),[name]);
          return;
        }
        if (Date.now()>=deadline) throw Error('Desktop autosave did not run for '+name);
        await delay(100);
      }
    }
    async function start(shell, port) {
      shell.server.listen(port,'127.0.0.1');
      await once(shell.server,'listening');
      return shell.server.address().port;
    }
    async function verifySaveHandoff(closeBeforeAck, restart = null) {
      const name = restart ?? (closeBeforeAck ? 'Close before save acknowledgement' : 'Older save acknowledged after import');
      const install = await makeInstall(name, { [explorerKey]: explorerProgress(1) });
      const tabs = new Set();
      const shells = new Set([install.shell]);
      let freshBrowser;
      let send = rpc;
      let { evaluate, wait } = pageTools(send);
      const diskDeliveries = async () => JSON.parse((await loadSave(install)).storage[explorerKey]).totalDeliveries;
      const browserDeliveries = `(async()=>JSON.parse((await __FORZERO__.buildSaveSnapshot()).storage[${JSON.stringify(explorerKey)}]).totalDeliveries)()`;
      const pendingFile = join(install.saveDir,'player-data.pending.json');
      const pendingSaveOnDisk = () => readFile(pendingFile,'utf8').then(JSON.parse, error => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      });
      const launcherSave = async url => {
        const response = await fetch(`${url}app/save`);
        assert.equal(response.status,200);
        const saved = await response.json();
        assert.equal(saved.instanceId,install.instanceId,`${name}: launcher must recover the same installation`);
        return saved;
      };
      async function closeTab(targetId) {
        const result = await send('Target.closeTarget',{targetId});
        assert.equal(result.success,true);
        tabs.delete(targetId);
      }
      async function openTab(url, expectedStatus) {
        const { targetId } = await send('Target.createTarget',{url:'about:blank'});
        tabs.add(targetId);
        const { sessionId: tabSession } = await send('Target.attachToTarget',{targetId,flatten:true});
        await send('Page.enable',{},tabSession);
        await send('Page.bringToFront',{},tabSession);
        await send('Emulation.setDeviceMetricsOverride',{width:640,height:360,deviceScaleFactor:1,mobile:false},tabSession);
        await send('Page.addScriptToEvaluateOnNewDocument',{source:`
          globalThis.qaSaveStatuses = [];
          globalThis.qaExplorerAtDocumentStart = localStorage.getItem(${JSON.stringify(`forzero-install:desktop-6-${install.instanceId}:${explorerKey}`)});
          const requestSave = fetch.bind(globalThis);
          globalThis.fetch = async (url, options) => {
            const response = await requestSave(url, options);
            if (url === '/app/save' && options?.method === 'POST') qaSaveStatuses.push(response.status);
            return response;
          };
        `},tabSession);
        const nav = await send('Page.navigate',{url},tabSession);
        assert.ok(!nav.errorText,nav.errorText);
        try {
          await wait(`globalThis.__FORZERO__?.ready && qaSaveStatuses.includes(${expectedStatus})`,
            `${name}: browser did not hydrate and attempt a save`,tabSession);
        } catch (error) {
          console.error(name, await evaluate(`({
            ready: globalThis.__FORZERO__?.ready, state: document.readyState,
            visibility: document.visibilityState, saves: globalThis.qaSaveStatuses,
            expected: ${expectedStatus}
          })`, tabSession));
          throw error;
        }
        return { targetId, tabSession };
      }
      async function importDeliveries(tab, count, status = '存档已导入') {
        const backup = {format:'forzero-6-save',version:1,storage:{[explorerKey]:explorerProgress(count)}};
        await evaluate(`(()=>{
          const f=__FORZERO__, upload=new DataTransfer();
          f.openSettings();
          upload.items.add(new File([${JSON.stringify(JSON.stringify(backup))}],'delivery-progress.json',{type:'application/json'}));
          f.ui.saveFile.files=upload.files;
          f.ui.saveFile.dispatchEvent(new Event('change'));
        })()`,tab.tabSession);
        await wait(`(async()=>__FORZERO__.ui.saveStatus.textContent.startsWith(${JSON.stringify(status)}) && (await ${browserDeliveries})===${count})()`,
          `${name}: the UI did not confirm the ${count}-delivery import`,tab.tabSession);
      }
      try {
        const port = await start(install.shell,0);
        let url = `http://127.0.0.1:${port}/`;
        const tab = await openTab(url,200);
        assert.equal(await evaluate(browserDeliveries,tab.tabSession),1);
        const acknowledged = await evaluate('qaSaveStatuses.length',tab.tabSession);
        install.holdNextSave = true;
        await importDeliveries(tab,2);
        const timeout = Date.now()+15_000;
        while (!install.heldSave) {
          assert.ok(Date.now()<timeout,`${name}: the old response was not held`);
          await delay(25);
        }
        assert.equal(install.heldSave.status,200);
        assert.equal(await diskDeliveries(),2,`${name}: the older POST must reach disk before the newer import`);
        assert.equal(await evaluate('qaSaveStatuses.length',tab.tabSession),acknowledged);
        install.blockWrites = true;
        await importDeliveries(tab,134);
        const staged = restart ? await launcherSave(url) : null;
        const persisted = restart ? await pendingSaveOnDisk() : null;
        if (!closeBeforeAck) {
          install.heldSave.release();
          await wait(`qaSaveStatuses.slice(${acknowledged}).includes(200)`,`${name}: the older acknowledgement did not reach Chrome`,tab.tabSession);
        }
        if (restart) assert.equal(await evaluate(`qaSaveStatuses.slice(${acknowledged}).includes(200)`,tab.tabSession),false,
          `${name}: the old save response must still be held when closing the tab`);
        await closeTab(tab.targetId);
        install.heldSave.release();
        assert.equal(await diskDeliveries(),2);
        let recovered;
        if (restart) {
          const original = install.shell, replacement = makeSaveShell(install);
          shells.add(replacement);
          if (restart === 'Different port') {
            // Reserve another port while the original is still bound, then stop the original before navigating.
            const nextPort = await start(replacement,0);
            assert.notEqual(nextPort,port);
            await original.shutdown();
            url = `http://127.0.0.1:${nextPort}/`;
          } else {
            await original.shutdown();
            await start(replacement,port);
            // Reopen the same URL with an independent, empty Chrome profile.
            // No incognito window, shared renderer or previous installation storage.
            freshBrowser = await openTestBrowser();
            send = freshBrowser.rpc;
            ({ evaluate, wait } = pageTools(send));
          }
          install.shell = replacement;
          recovered = await launcherSave(url);
        }
        const reopened = await openTab(url,500);
        if (restart) assert.equal(await evaluate('qaExplorerAtDocumentStart',reopened.tabSession),null,
          `${name}: reopened browser must have no installation progress before hydration`);
        assert.equal(await evaluate(browserDeliveries,reopened.tabSession),134,
          `${name}: reopening must preserve the locally confirmed import even while disk still contains 2 deliveries`);
        if (restart) {
          assert.equal(typeof staged.pendingRevision,'string',`${name}: launcher must persist pending progress before closing`);
          assert.equal(JSON.parse(staged.data.storage[explorerKey]).totalDeliveries,134);
          assert.equal(JSON.parse(persisted?.storage?.[explorerKey] ?? 'null')?.totalDeliveries,134,
            `${name}: the launcher must hold a durable pending copy next to the canonical file`);
          assert.equal(recovered.pendingRevision,staged.pendingRevision,`${name}: launcher restart lost the pending revision`);
          assert.equal(JSON.parse(recovered.data.storage[explorerKey]).totalDeliveries,134);
        }
        assert.equal(await diskDeliveries(),2);
        install.blockWrites = false;
        await wait('qaSaveStatuses.includes(200)',`${name}: reopened page did not resume the pending save`,reopened.tabSession);
        assert.equal(await diskDeliveries(),134,`${name}: recovery must also reach the desktop save file`);
        if (restart) {
          assert.equal((await launcherSave(url)).pendingRevision,null,`${name}: successful canonical save should clear the pending revision`);
          console.log(`${name} ${port} -> ${new URL(url).port}: fresh browser storage, canonical 2, recovered and committed 134.`);
        }
        if (closeBeforeAck && restart !== 'Fresh browser context') {
          await closeTab(reopened.targetId);
          const later = await loadSave(install);
          later.storage[explorerKey] = explorerProgress(135);
          const response = await fetch(`${url}app/save`, {method:'POST', headers:{
            'Content-Type':'application/json', 'X-Forzero-Installation':install.instanceId,
          }, body:JSON.stringify(later)});
          assert.equal(response.status,200);
          if (restart) {
            const originalPort = makeSaveShell(install);
            shells.add(originalPort);
            await install.shell.shutdown();
            await start(originalPort,port);
            url = `http://127.0.0.1:${port}/`;
          }
          const subsequent = await openTab(url,200);
          assert.equal(await evaluate(browserDeliveries,subsequent.tabSession),135,
            'The acknowledged browser revision must not override a later authoritative disk save');
          if (restart) {
            install.blockPending = install.blockWrites = true;
            await importDeliveries(subsequent,136,'浏览器已保存，桌面存档正重试。');
            assert.equal(await diskDeliveries(),135,`${name}: rejected pending write must not advance the canonical save`);
            assert.equal((await launcherSave(url)).pendingRevision,null,`${name}: rejected pending write must not advertise recovery`);
          }
        }
      } finally {
        install.heldSave?.release();
        await Promise.allSettled([...tabs].map(closeTab));
        await freshBrowser?.close();
        await Promise.all([...shells].map(shell => shell.shutdown()));
      }
    }
    async function openInstall(url, name) {
      const oldTime = await evaluate('performance.timeOrigin');
      const nav = await rpc('Page.navigate',{url},sessionId);
      assert.ok(!nav.errorText,nav.errorText);
      await wait(`performance.timeOrigin!==${oldTime} && globalThis.__FORZERO__?.ready===true && __FORZERO__.ui.driverName.value===${JSON.stringify(name)}`,
        'Desktop did not restore its own driver: '+name);
    }
    async function waitForDiskBest(install, key, time) {
      const deadline = Date.now()+15_000;
      while (JSON.parse((await loadSave(install)).storage[key] ?? 'null')?.time !== time) {
        if (Date.now() >= deadline) throw Error(`Desktop save did not write personal best ${time}`);
        await delay(100);
      }
    }
    const finishTrial = time => evaluate(`(()=>{
      const f=__FORZERO__, r=f.race;
      r.start();
      r.splits=r.event.gates.map((_,i)=>${time}*i/(r.event.gates.length-1));
      r.finishAt(${time});
      return f.checkpointRecordKey(r.event,r.entryVehicle,r.environmentKey);
    })()`);
    const retrying = "__FORZERO__.ui.saveStatus.textContent==='桌面存档写入失败，正在重试。'";
    let first, second, reverse, rocketInstall;
    try {
      rocketInstall = await makeInstall('Saved rocket rider', rocketSave);
      const rocketPort = await start(rocketInstall.shell, 0);
      const { identifier: holdRestore } = await rpc('Page.addScriptToEvaluateOnNewDocument', { source: `
        const originalFetch = globalThis.fetch.bind(globalThis);
        globalThis.fetch = async (url, options) => {
          const response = await originalFetch(url, options);
          if (url === '/app/save' && !options?.method) {
            await new Promise(resolve => { globalThis.qaResumeInitialDiskSave = resolve; });
          }
          return response;
        };
      ` }, sessionId);
      try {
        const navigation = await rpc('Page.navigate', { url: `http://127.0.0.1:${rocketPort}/` }, sessionId);
        assert.ok(!navigation.errorText, navigation.errorText);
        await wait('Boolean(globalThis.qaResumeInitialDiskSave && globalThis.__FORZERO__)', 'Initial desktop save was not held');
        assert.deepEqual(await evaluate(`(() => {
          const { ui, race, ready } = __FORZERO__;
          ui.startTrial.click();
          return [ready, ui.startTrial.disabled, race.phase];
        })()`), [false, true, 'free']);
        await evaluate('qaResumeInitialDiskSave()');
        await wait('globalThis.__FORZERO__?.ready === true', 'Restored desktop garage did not become playable');
        await verifyRestoredEntertainment();
      } finally {
        await rpc('Page.removeScriptToEvaluateOnNewDocument', { identifier: holdRestore }, sessionId);
      }
      console.log('The desktop launcher blocks the first race during disk restore and uses the restored parts when starting.');
      // Release the previous WebGL scene while testing the launcher in other tabs.
      await rpc('Page.navigate', {url:'about:blank'}, sessionId);
      await wait("location.href==='about:blank'", 'Previous installation did not close');
      await verifySaveHandoff(true);
      await verifySaveHandoff(false);
      await verifySaveHandoff(true,'Different port');
      await verifySaveHandoff(true,'Fresh browser context');
      console.log('Desktop progress survived tab close with a held or outdated save acknowledgement.');
      console.log('Launcher recovery retained 134 deliveries across a port change and a fresh browser context, then committed them to disk.');
      // Keep all three installs in the same traffic band. A real clock boundary
      // changes the preview leaderboard even when both records are on disk.
      // Choose a fixed offset with local time between 00:00 and 05:59, leaving
      // at least 30 minutes before the 06:30 band. Wall time still advances.
      const zones = ['UTC', 'Etc/GMT+6', 'Etc/GMT-12', 'Etc/GMT-6'];
      await rpc('Emulation.setTimezoneOverride', { timezoneId: zones[Math.floor(new Date().getUTCHours() / 6)] }, sessionId);
      first = await makeInstall('Driver A');
      second = await makeInstall('Driver B');
      const port = await start(first.shell,0);
      const url = `http://127.0.0.1:${port}/`;
      await openInstall(url,'Driver A');
      await waitForAutosave(first,'Driver A');
      const recordKey = await finishTrial(100000);
      await waitForDiskBest(first,recordKey,100000);
      first.blockWrites = true;
      assert.equal(await finishTrial(90000),recordKey);
      await wait(retrying,'Failed desktop autosave did not show its retry status');
      await openInstall(url,'Driver A');
      await wait(retrying,'Reload did not finish hydration and attempt an autosave');
      assert.equal(await evaluate('__FORZERO__.race.best'),90000,'Same-install reload lost the faster personal best');
      assert.equal(JSON.parse((await loadSave(first)).storage[recordKey]).time,100000);
      first.blockWrites = false;
      await waitForDiskBest(first,recordKey,90000);

      first.blockWrites = true;
      const historyKey = await evaluate(`(async()=>{
        const f=__FORZERO__, backup=await f.buildSaveSnapshot(), key=${JSON.stringify(recordKey)};
        const record=JSON.parse(backup.storage[key]);
        const scale=110000/record.time;
        record.time=110000;
        record.splits=record.splits.map(t=>Math.min(record.time,t*scale));
        record.samples=record.samples.map(([t,...pose])=>[Math.min(record.time,t*scale),...pose]);
        record.score={...record.score,rulesRevision:'2.6.6',attemptId:'imported-older-rules-finish'};
        const historyKey=f.checkpointRecordKey(f.race.event,record.vehicle,record.environment,record.score.rulesRevision);
        backup.storage[historyKey]=JSON.stringify(record);
        const upload=new DataTransfer();
        upload.items.add(new File([JSON.stringify(backup)],'desktop-save.json',{type:'application/json'}));
        f.ui.saveFile.files=upload.files;
        f.ui.saveFile.dispatchEvent(new Event('change'));
        return historyKey;
      })()`);
      await wait('__FORZERO__.race.historicalBest?.run.time===110000','Explicit desktop import did not retain the older-rule best');
      assert.equal(await evaluate('__FORZERO__.race.best'),90000,'The older rules cannot replace the current time');
      await wait(retrying,'The imported desktop save did not attempt a disk write');
      await openInstall(url,'Driver A');
      await wait(retrying,'Reload did not reattempt the imported desktop save');
      assert.equal(await evaluate('__FORZERO__.race.best'),90000,'Reload retained neither the current best nor its eligibility');
      assert.equal(await evaluate('__FORZERO__.race.historicalBest?.run.time'),110000,'Reload lost the historical time');
      assert.equal(JSON.parse((await loadSave(first)).storage[recordKey]).time,90000);
      first.blockWrites = false;
      await waitForDiskBest(first,historyKey,110000);
      const savedA = await loadSave(first);
      await first.shell.shutdown();
      await start(second.shell,port);
      assert.equal(await evaluate(`fetch('/app/save',{method:'POST',headers:{'content-type':'application/json',
        'x-forzero-installation':${JSON.stringify(first.instanceId)}},body:${JSON.stringify(JSON.stringify(savedA))}}).then(r=>r.status)`),409);
      await openInstall(url,'Driver B');
      await waitForAutosave(second,'Driver B');
      assert.equal((await loadSave(second)).storage[recordKey],undefined,'Desktop installs must keep their personal bests separate');
      assert.deepEqual(await loadSave(first),savedA);
      const savedB = await loadSave(second);
      await assert.rejects(evaluate(`(async()=>{
        const driver='szu-litchi-driver-1', bike='szu-litchi-bike-1';
        const setItem=Storage.prototype.setItem;
        Storage.prototype.setItem=function(key,value) {
          if (key.endsWith(':'+bike) || (key.endsWith(':'+driver) && JSON.parse(value).name==='Driver B')) {
            throw new DOMException('QA quota during import and rollback','QuotaExceededError');
          }
          return setItem.call(this,key,value);
        };
        try {
          await __FORZERO__.applySaveSnapshot({format:'forzero-6-save',version:1,storage:{
            [driver]:JSON.stringify({name:'Failed import'}),[bike]:JSON.stringify({tyres:'race'}),
          }},{preferIncoming:true});
        } finally { Storage.prototype.setItem=setItem; }
      })()`), /浏览器拒绝还原旧存档/);
      await evaluate(`(() => {
        const request = fetch.bind(globalThis);
        globalThis.qaSaveRequestsAfterRollback = [];
        globalThis.fetch = (url, options) => {
          if (options?.method === 'POST' && (url === '/app/save' || url === '/app/save/pending')) {
            qaSaveRequestsAfterRollback.push(url);
          }
          return request(url, options);
        };
        dispatchEvent(new PageTransitionEvent('pagehide'));
      })()`);
      await delay(600);
      assert.deepEqual(await evaluate('qaSaveRequestsAfterRollback'), [],
        'A failed rollback must disable both canonical and launcher pending saves');
      assert.deepEqual(await loadSave(second),savedB,'Failed rollback must also stop desktop autosave');
      assert.deepEqual(await evaluate('qaErrors'), [], 'desktop installation switch errors');
      await second.shell.shutdown();
      reverse = await makeInstall('Driver C');
      await start(reverse.shell,port);
      await openInstall(url,'Driver C');
      await waitForAutosave(reverse,'Driver C');
      for (const [key, time] of [[historyKey, 110000], [recordKey, 90000], [historyKey, 110000]]) {
        const data = { format:'forzero-6-save', version:1, storage:{ [key]:savedA.storage[key] } };
        await evaluate(`(()=>{
          const input=__FORZERO__.ui.saveFile;
          const upload=new DataTransfer();
          upload.items.add(new File([${JSON.stringify(JSON.stringify(data))}],'personal-groups.json',{type:'application/json'}));
          input.files=upload.files;
          input.dispatchEvent(new Event('change'));
        })()`);
        await waitForDiskBest(reverse,key,time);
      }
      const groups = (await loadSave(reverse)).storage;
      assert.deepEqual([recordKey, historyKey].map(key => JSON.parse(groups[key]).time), [90000, 110000],
        'The desktop file must retain both current and previous rules before relaunch');
      await openInstall(url,'Driver C');
      await wait('__FORZERO__.race.best===90000 && __FORZERO__.race.historicalBest?.run.time===110000',
        'Old-then-current restore lost an independently saved desktop group after relaunch');
      console.log('Desktop installs reused the same browser origin and kept their own drivers and friend archives on disk.');
    } finally {
      await rpc('Emulation.setTimezoneOverride', { timezoneId: '' }, sessionId);
      await Promise.all([first?.shell.shutdown(),second?.shell.shutdown(),reverse?.shell.shutdown(),rocketInstall?.shell.shutdown()]);
      await rm(temp,{recursive:true,force:true});
    }
  }

  if (!part || part === 'mobile') {
    await rpc('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
    await rpc('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 }, sessionId);
    const navMobile = await rpc('Page.navigate', { url: pathToFileURL(mobile).href }, sessionId);
    assert.ok(!navMobile.errorText, navMobile.errorText);
    await wait('globalThis.__FORZERO__?.ready===true && navigator.maxTouchPoints===2', 'Mobile build did not load');
    await chooseLanguage('en');
    await evaluate('__FORZERO__.closeSettings()');
    await verifyRideInterfaceCopy();
    async function verifyTouchLayout(stick) {
      const mode = await evaluate(`(() => {
        const shown = selector => document.querySelector(selector).getClientRects().length > 0;
        return [__FORZERO__.preferences.touchStick, shown('.touch-stick'), !!document.querySelector('.touch-weight'),
          ...['left','right','gas','brake','sprint'].map(name => shown('[data-drive='+name+']'))];
      })()`);
      assert.deepEqual(mode,[stick,stick,false,!stick,!stick,!stick,!stick,true],
        'Only the stick and skill should be present in stick mode');
    }
    async function switchTouchLayout(stick) {
      const state = await evaluate(`(async() => {
        const f = __FORZERO__;
        f.openSettings('display','settingsInterface');
        const option = document.getElementById('settingsTouchStick');
        const before = [option.type, option.checked, option.getClientRects().length > 0, !option.disabled];
        option.click();
        f.closeSettings();
        await globalThis.qaSceneReady();
        return [...before, option.checked];
      })()`);
      assert.deepEqual(state,['checkbox',!stick,true,true,stick],'The interface checkbox switches between the stick and two buttons');
      await verifyTouchLayout(stick);
    }
    await verifyTouchLayout(true);
    for(const [width,height,swap] of [[1024,768,false],[768,1024,true],[390,844,false],[844,390,true]]){
      await rpc('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true},sessionId);
      await wait(`innerWidth===${width} && innerHeight===${height}`,'Touch viewport');
      const dimensions=await evaluate(`(async()=>{
        const f=__FORZERO__,u=f.ui;
        f.openSettings('display','settingsInterface');
        const slider=u.settingsStickSize;
        if(!slider.getClientRects().length || slider.max!=='300')throw Error('Missing stick slider');
        if(u.settingsSwapHands.checked!==${swap})u.settingsSwapHands.click();
        slider.value=300;
        slider.dispatchEvent(new Event('input'));
        slider.dispatchEvent(new Event('change'));
        f.closeSettings();
        await globalThis.qaSceneReady();
        const rect=s=>document.querySelector(s).getBoundingClientRect();
        const stick=rect('.touch-stick'),ring=rect('.touch-stick i'),button=rect('[data-drive=sprint]');
        const map=rect('.mini'),phone=rect('#phoneToggle');
        if(phone.width && map.width && map.right>phone.left && map.left<phone.right && map.bottom>phone.top && map.top<phone.bottom)
          throw Error('Large stick pushed the map into the phone shortcut');
        const hit=(r,s)=>Boolean(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest(s));
        return {size:f.preferences.stickSize,buttons:f.preferences.touchSize,width:ring.width,
          fit:stick.left>=0 && stick.right<=innerWidth && stick.bottom<=innerHeight && stick.top>=0 &&
            (stick.right<button.left || button.right<stick.left) && Math.abs(stick.y+stick.height/2-button.y-button.height/2)<1 &&
            hit(stick,'.touch-stick') && hit(button,'[data-drive=sprint]')};
      })()`);
      assert.equal(dimensions.size,300);
      assert.equal(dimensions.buttons,100);
      assert.ok(dimensions.fit && (Math.min(width,height)<700 || dimensions.width>=245),JSON.stringify({width,height,dimensions}));
    }
    await rpc('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true},sessionId);
    await evaluate(`(()=>{
      const f=__FORZERO__,u=f.ui;
      f.openSettings('display','settingsInterface');
      u.settingsSwapHands.click();
      u.settingsStickSize.value=100;
      u.settingsStickSize.dispatchEvent(new Event('change'));
      f.closeSettings();
      f.openSettings('display','settingsRide');
      const time=document.getElementById('rideTime'),flow=document.getElementById('timeFlow');
      if(flow.checked)flow.click();
      time.value='00:05';
      time.dispatchEvent(new Event('change'));
      u.settingsWeather.value='heavy';
      u.settingsWeather.dispatchEvent(new Event('change'));
      f.closeSettings();
    })()`);
    await wait("document.querySelector('#roadClimate time').textContent==='00:05' && !__FORZERO__.ui.weatherOverlay.hidden",'Fixed night rain');
    assert.deepEqual(await evaluate(`(()=>{
      const f=__FORZERO__;
      f.openSettings('display','settingsRide');
      const snapshot=[f.preferences.sky,f.preferences.weather,document.getElementById('rideTime').value];
      document.querySelector('[data-minute="1110"]').click();
      snapshot.push(f.preferences.sky);
      document.getElementById('timeFlow').click();
      snapshot.push(f.preferences.sky);
      document.getElementById('resetSky').click();
      f.closeSettings();
      return snapshot;
    })()`),[{minute:5,period:'fixed'},'heavy','00:05',{minute:1110,period:'fixed'},{minute:1110,period:'6'}]);
    const mobileSlots = await evaluate(`(()=>{
      const f=__FORZERO__, u=f.ui;
      f.openSettings('bike');
      const initialVehicle=u.vehiclePicker.value;
      const selectVehicle=value=>{
        u.vehiclePicker.value=value;
        u.vehiclePicker.dispatchEvent(new Event('change'));
      };
      try {
        selectVehicle('ebike');
        const controls=Array.from(u.vehSlots.querySelectorAll('select'));
        const thermal=u.vehSlots.querySelector('select[name=thermal]');
        const pin=u.bikeSettings.querySelector('#rcDiagram [data-part=thermal]');
        pin.click();
        const preview=Array.from(u.bikeSettings.querySelectorAll('#rcChoices button')).find(option=>option.dataset.choice!==thermal.value);
        preview.click();
        preview.scrollIntoView({block:'center'});
        const inDialog=element=>{
          const rect=element.getBoundingClientRect(), dialog=u.settingsDialog.getBoundingClientRect();
          return rect.width>0 && rect.left>=dialog.left && rect.right<=dialog.right && rect.top>=dialog.top && rect.bottom<=dialog.bottom;
        };
        const previewVisible=inDialog(preview) && pin.getAttribute('aria-pressed')==='true' &&
          u.bikeSettings.querySelector('#rcCompare .changed')!==null;
        const notes=thermal.closest('details');
        if(!notes.open) notes.querySelector('summary').click();
        thermal.scrollIntoView({block:'center'});
        return {
          slotCount:controls.length,
          localized:/^[A-Za-z]/.test(thermal.labels[0]?.textContent) && /^[A-Za-z]/.test(thermal.selectedOptions[0]?.textContent),
          inView:inDialog(thermal),previewVisible,
        };
      } finally {
        selectVehicle(initialVehicle);
        f.closeSettings();
      }
    })()`);
    assert.deepEqual(mobileSlots, {slotCount:5,localized:true,inView:true,previewVisible:true}, 'Powered workshop fifth slot in English on mobile');
    const laps = await evaluate(`(() => {
      const {race, ui} = __FORZERO__;
      const select = id => {
        ui.coursePicker.value = id;
        ui.coursePicker.dispatchEvent(new Event('change'));
        return [race.event.id, ui.courseLaps.hidden];
      };
      return [[race.event.id, ui.courseLaps.hidden], select('pumping-station-flyover'), select('tai-tam-endurance')];
    })()`);
    assert.deepEqual(laps, [['tai-tam-endurance',false], ['pumping-station-flyover',true], ['tai-tam-endurance',false]],
      'Only the Hong Kong loop should offer extra laps');
    await scaleHud(100, 100);
    const originalDetail = await evaluate('__FORZERO__.preferences.hudDetail');
    await setTouchDetail('detailed');
    await verifyTouchStick();
    for (const [width,height] of [[844,390],[390,844]]) {
      await rpc('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:2,mobile:true},sessionId);
      await wait(`innerWidth===${width} && innerHeight===${height}`, 'Stick viewport did not resize');
      await evaluate(`(async()=>{
        await globalThis.qaSceneReady();
        if (__FORZERO__.race.paused) __FORZERO__.ui.pause.click();
      })()`);
      await verifyTouchLayout(true);
      if (width===844) {
        await chooseLanguage('zh-CN');
        await evaluate('__FORZERO__.closeSettings()');
        await verifyTouchStick();
        await chooseLanguage('en');
        await evaluate('__FORZERO__.closeSettings()');
      }
    }
    await setTouchDetail(originalDetail);
    await switchTouchLayout(false);
    assert.equal(await evaluate("document.querySelector('[data-drive=gas]').textContent"), 'Accelerate');
    const info = await evaluate(`(()=>{
      const button = document.querySelector('[data-drive="gas"]');
      const input = document.querySelector('input[type="text"], textarea');
      const {x,y,width,height} = button.getBoundingClientRect();
      return {
        x:x+width/2, y:y+height/2, width, height,
        select:getComputedStyle(button).webkitUserSelect,
        inputSelect:getComputedStyle(input).webkitUserSelect,
        overflow:document.documentElement.scrollWidth > innerWidth + 2,
        lapsHidden:__FORZERO__.ui.courseLaps.hidden,
        blocked:['touchstart','contextmenu','selectstart'].map(type =>
          !button.dispatchEvent(new Event(type, {bubbles:true,cancelable:true}))),
      };
    })()`);
    assert.ok(info.width > 30 && info.height > 30 && !info.overflow && !info.lapsHidden, JSON.stringify(info));
    assert.equal(info.select, 'none');
    assert.equal(info.inputSelect, 'text');
    assert.deepEqual(info.blocked, [true, true, true]);
    await rpc('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: info.x, y: info.y, id: 1 }] }, sessionId);
    await wait("document.querySelector('[data-drive=gas]').classList.contains('active')", 'Touch did not register');
    await delay(550);
    assert.equal(await evaluate('getSelection().toString()'), '');
    await rpc('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }, sessionId);
    await wait("!document.querySelector('[data-drive=gas]').classList.contains('active')", 'Touch did not release');
    async function setTouchDetail(detail) {
      await evaluate(`(async () => {
        const f = __FORZERO__, option = f.ui.settingsHudDetail;
        f.openSettings('display','settingsInterface');
        option.value = ${JSON.stringify(detail)};
        option.dispatchEvent(new Event('change'));
        f.closeSettings();
        await globalThis.qaSceneReady();
      })()`);
    }
    async function readTouchLoad() {
      const state = await evaluate(`(() => {
        const f = __FORZERO__;
        f.updateHud();
        const bar = selector => {
          const root = document.querySelector(selector), [left,right] = root.querySelectorAll('span');
          const rail = root.querySelector('i').getBoundingClientRect(), knob = root.querySelector('i>b').getBoundingClientRect();
          if (!(rail.width && knob.width && left.getBoundingClientRect().right <= rail.left + 1 &&
            right.getBoundingClientRect().left >= rail.right - 1)) throw Error('Hidden or reversed meter '+selector);
          return {labels:[left.textContent,right.textContent], position:knob.left+knob.width/2-rail.left, width:rail.width};
        };
        return {en:document.documentElement.lang==='en', meter:bar('#axleLoad'),
          load:Math.round(100*f.race.rider.frontLoad), css:document.getElementById('axleLoad').style.getPropertyValue('--load')};
      })()`);
      const {en, meter, load, css} = state;
      assert.deepEqual(meter.labels,[(en?'R ':'后 ')+(100-load)+'%',(en?'F ':'前 ')+load+'%']);
      assert.equal(css,load+'%');
      assert.ok(Math.abs(meter.position-meter.width*load/100)<1,'Load pointer must indicate the measured front load');
      return {load, pointer:meter.position/meter.width};
    }
    async function verifyTouchStick() {
      console.log('Touch stick and sprint', await evaluate('[innerWidth,innerHeight]'));
      // Each orientation needs the same clear run-up. The previous gesture
      // ends with a powered turn whose travel depends on render latency.
      await evaluate(`(async()=>{
        const f=__FORZERO__;
        if(f.race.phase!=='free')throw Error('Expected free ride for stick input');
        f.race.abandon();
        f.updateHud();
        await globalThis.qaSceneReady();
      })()`);
      const {start, second, skill, position, heading} = await evaluate(`(() => {
        const point = (selector,x,y,id) => {
          const area = document.querySelector(selector), rect = area.getBoundingClientRect();
          const p = {x:rect.left+rect.width*x,y:rect.top+rect.height*y,id};
          if (!area.contains(document.elementFromPoint(p.x,p.y))) throw Error(selector+' is obstructed');
          return p;
        };
        const skill = point('[data-drive=sprint]',.5,.5,32);
        const center = point('.touch-stick',.5,.5,31);
        if (Math.abs(center.y-skill.y)>1) throw Error('Skill and stick must be level');
        const rider = __FORZERO__.race.rider;
        return {start:point('.touch-stick',.64,.33,31),second:point('.touch-stick',.31,.64,31),
          skill,position:rider.position,heading:rider.heading};
      })()`);
      const touch = (type, touchPoints) => rpc('Input.dispatchTouchEvent',{type,touchPoints},sessionId);
      const move = (point,dx,dy=0) => ({...point,x:point.x+dx,y:point.y+dy});
      const check = (steer,gas,brake,sprint,label) => wait(`(() => {
        const d = __FORZERO__.updateDrive();
        const match = (value,expected) => expected===0 ? value===0 : Math.abs(value-expected)<.08;
        return match(d.steering,${steer}) && d.sprint===Boolean(${sprint}) &&
          match(d.gasPressure,${gas}) && match(d.brakePressure,${brake}) &&
          d.gas===${gas>0} && d.brake===${brake>0} && !('weightShift' in d);
      })()`, 'Touch stick: '+label);
      const remember = (selector,key) => evaluate(`document.querySelector('${selector}').addEventListener('touchstart',event=>{
        globalThis.${key}=Array.from(event.changedTouches).find(t=>event.currentTarget.contains(t.target));
      },{once:true,capture:true})`);
      const cancel = key => evaluate(`window.dispatchEvent(new TouchEvent('touchcancel',{changedTouches:[globalThis.${key}]}))`);

      await touch('touchStart',[start]);
      await check(0,0,0,0,'an off-center press must start at neutral');
      await touch('touchMove',[move(start,-2,2)]);
      await evaluate('globalThis.qaSceneReady()');
      await check(0,0,0,0,'thumb jitter must leave both axes centered');
      await touch('touchMove',[move(start,0,-18)]);
      await check(0,.5,0,0,'partial upward travel gives half throttle without sprinting');
      const forward = move(start,2,-40);
      await touch('touchMove',[forward]);
      await check(0,1,0,0,'the left thumb alone can ride straight at full throttle');
      await remember('[data-drive=sprint]','qaSkillTouch');
      await touch('touchStart',[forward,skill]);
      await check(0,1,0,1,'sprinting must not disturb straight acceleration');
      await wait('__FORZERO__.race.rider.speed>2.5','Sprint must move the rider');
      const accelerating = await readTouchLoad();
      {
        const rider = await evaluate(`(() => {
          const {position,heading,steering} = __FORZERO__.race.rider;
          return {position,heading,steering};
        })()`);
        const x = rider.position[0]-position[0], z = rider.position[2]-position[2];
        assert.equal(rider.steering,0,'Sprinting alone must not steer the front wheel');
        assert.ok(Math.abs(Math.sin(rider.heading-heading))<.001 && x*Math.cos(heading)+z*Math.sin(heading)>0 &&
          Math.abs(z*Math.cos(heading)-x*Math.sin(heading))<.01,'The rider should travel straight under power with both thumbs down');
      }
      await touch('touchMove',[move(start,0,34),skill]);
      await check(0,0,1,1,'braking takes priority over sprint throttle');
      await wait('__FORZERO__.race.rider.frontLoad>'+(accelerating.load+5)/100,'Braking must load the front wheel');
      const braking = await readTouchLoad();
      assert.ok(braking.load>accelerating.load && braking.pointer>accelerating.pointer,
        'The load meter must move toward the front wheel under braking');
      await touch('touchMove',[move(start,-44,-40),skill]);
      await check(-1,1,0,1,'combine a left turn and throttle with sprint');
      await cancel('qaSkillTouch');
      await check(-1,1,0,0,'cancelling the skill preserves steering and throttle');
      await touch('touchMove',[move(start,22,-18),skill]);
      await check(.5,.5,0,0,'intermediate travel gives independent analog input');
      await touch('touchMove',[move(start,50),skill]);
      await check(1,0,0,0,'horizontal turn without changing speed');
      await touch('touchMove',[move(start,0,18),skill]);
      await check(0,0,.5,0,'partial downward travel gives half brake');
      await touch('touchMove',[move(start,0,34),skill]);
      await check(0,0,1,0,'pulling down gives full brake');
      await touch('touchEnd',[]);
      await check(0,0,0,0,'lifting both fingers clears all inputs');
      await remember('.touch-stick','qaStickTouch');
      await touch('touchStart',[second]);
      await check(0,0,0,0,'each new press sets its own origin');
      await touch('touchStart',[second,skill]);
      await check(0,1,0,1,'skill supplies throttle with a neutral stick');
      await touch('touchMove',[move(second,48,-38),skill]);
      await check(1,1,0,1,'combine a right turn and throttle with sprint');
      await cancel('qaStickTouch');
      await check(0,1,0,1,'cancelling the stick preserves the skill alone');
      await touch('touchEnd',[]);
      await check(0,0,0,0,'releasing the other thumb returns to neutral');
    }
    async function verifyTouchSteering() {
      const { steer, gas, width, buttonWidth, leftEdge, rightEdge, top, brake, sprint, gasLeft, gasTop } = await evaluate(`(() => {
        const center = action => {
          const button = document.querySelector('[data-drive=' + action + ']');
          const rect = button.getBoundingClientRect();
          if (!rect.width || !button.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))) {
            throw Error('Touch target unavailable: '+action+', paused='+__FORZERO__.race.paused);
          }
          return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        };
        const recordSteeringTouch = event => {
          const contact = Array.from(event.changedTouches).find(touch => touch.target.closest('[data-drive=left]'));
          if (!contact) return;
          globalThis.qaSteeringTouch = contact;
          window.removeEventListener('touchstart', recordSteeringTouch, true);
        };
        window.addEventListener('touchstart', recordSteeringTouch, true);
        const left = document.querySelector('[data-drive=left]').getBoundingClientRect();
        const right = document.querySelector('[data-drive=right]').getBoundingClientRect();
        const pedal = document.querySelector('[data-drive=gas]').getBoundingClientRect();
        return {
          steer: center('left'), gas: center('gas'),
          brake: center('brake'), sprint: center('sprint'), gasLeft: pedal.left, gasTop: pedal.top,
          buttonWidth: left.width, leftEdge: left.right, rightEdge: right.left, top: left.top,
          width: document.querySelector('.touch-steer').getBoundingClientRect().width,
        };
      })()`);
      const touch = (type, touchPoints) => rpc('Input.dispatchTouchEvent', { type, touchPoints }, sessionId);
      const both = offset => [{ ...steer, x: steer.x + offset, id: 11 }, { ...gas, id: 12 }];
      await touch('touchStart', both(0));
      await wait('__FORZERO__.updateDrive().steering===-1 && __FORZERO__.updateDrive().gas', 'Two-finger acceleration and full steering did not register');
      const vertical = both(0);
      vertical[0].y -= 80;
      await touch('touchMove',vertical);
      assert.deepEqual(await evaluate(`(() => {
        const {steering,sprint,gas} = __FORZERO__.updateDrive();
        return [steering,sprint,gas];
      })()`),[-1,false,true],'Dragging a direction button vertically must not sprint');
      await touch('touchMove',both(0));
      await touch('touchMove', both(2));
      assert.equal(await evaluate('__FORZERO__.updateDrive().steering'), -1, 'Small finger movement stays in the dead zone');
      await touch('touchMove', both(10));
      assert.equal(await evaluate('__FORZERO__.updateDrive().steering'), -1, 'Thumb drift must not reverse a held left button');
      await touch('touchMove', both(width * .15));
      await wait('__FORZERO__.updateDrive().steering < 0', 'Moving inside Left must not turn right');
      const gap = (leftEdge + rightEdge) / 2;
      const slideTo = x => touch('touchMove', both(x - steer.x));
      await slideTo(leftEdge - buttonWidth * .09);
      await wait('__FORZERO__.updateDrive().steering < -.25 && __FORZERO__.updateDrive().steering > -.35', 'Left must fade towards the gap');
      await slideTo(gap);
      await wait('__FORZERO__.updateDrive().steering === 0 && __FORZERO__.updateDrive().gas', 'The gap must center steering without releasing gas');
      await slideTo(gap + 2);
      assert.equal(await evaluate('__FORZERO__.updateDrive().steering'), 0, 'The neutral gap must absorb jitter');
      await slideTo(rightEdge + buttonWidth * .09);
      await wait('__FORZERO__.updateDrive().steering > .25 && __FORZERO__.updateDrive().steering < .35', 'Touch did not enter proportional steering across center');
      await touch('touchMove', both(width * .55));
      await wait('__FORZERO__.updateDrive().steering === 1', 'Large drag does not reach full steering');
      await slideTo(gap);
      await wait('__FORZERO__.updateDrive().steering === 0 && __FORZERO__.updateDrive().gas', 'Returning to the gap did not center the steering');
      await slideTo(leftEdge - buttonWidth * .06);
      await wait('__FORZERO__.updateDrive().steering < -.15 && __FORZERO__.updateDrive().steering > -.25', 'Crossing the gap did not reverse the steering');
      await touch('touchMove', both(0));
      await wait('__FORZERO__.updateDrive().steering === -1', 'Returning to the Left button must restore full left');
      const outside = { ...steer, x: gap, y: top - 30, id: 11 };
      for (const [point, expected] of [
        [{ ...gas, y: gasTop - 2 }, 'gas'], [sprint, 'sprint'], [{ ...gas, y: gasTop - 2 }, 'sprint'],
        [gas, 'gas'], [{ ...gas, x: gasLeft - 2 }, 'gas'], [brake, 'brake'],
        [{ ...gas, x: gasLeft - 2 }, 'brake'], [gas, 'gas'],
      ]) {
        await touch('touchMove', [outside, { ...point, id: 12 }]);
        await wait(`(() => {
          const d=__FORZERO__.updateDrive();
          return d.steering === -1 && d.gas === ${expected !== 'brake'} && d.brake === ${expected === 'brake'}
            && d.sprint === ${expected === 'sprint'} && !!document.querySelector('[data-drive=${expected}].active');
        })()`, 'Pedal slide or steering outside button failed at ' + expected);
      }
      await evaluate("window.dispatchEvent(new TouchEvent('touchcancel',{changedTouches:[globalThis.qaSteeringTouch]}))");
      await wait('__FORZERO__.updateDrive().steering === 0 && __FORZERO__.updateDrive().gas', 'Steering cancellation did not retain the other finger');
      await evaluate("window.dispatchEvent(new Event('blur'))");
      await wait('__FORZERO__.updateDrive().steering === 0 && !__FORZERO__.updateDrive().gas', 'Losing focus did not clear both hands');
      await touch('touchEnd', []);
      for (const [x, y, sign] of [[steer.x, top - 7, -1], [gap - 1, steer.y, -1], [gap + 1, steer.y, 1]]) {
        await touch('touchStart', [{ x, y, id: 13 }]);
        await wait('__FORZERO__.updateDrive().steering === ' + sign, 'Touch margin or nearest direction missed');
        await touch('touchEnd', []);
      }
    }
    async function verifyTouchRightToLeft() {
      const { left, right, gas } = await evaluate(`(() => {
        const center = action => {
          const button = document.querySelector('[data-drive=' + action + ']');
          const rect = button.getBoundingClientRect();
          if (!rect.width || !button.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))) {
            throw Error('Touch target unavailable: '+action+', paused='+__FORZERO__.race.paused);
          }
          return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        };
        globalThis.qaIgnoreTouchPointerMove = event => {
          if (event.pointerType === 'touch') event.stopImmediatePropagation();
        };
        window.addEventListener('pointermove', globalThis.qaIgnoreTouchPointerMove, true);
        return { left: center('left'), right: center('right'), gas: center('gas') };
      })()`);
      const accelerator = { ...gas, id: 22 };
      try {
        await rpc('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{...right,id:21}, accelerator]}, sessionId);
        await wait('__FORZERO__.updateDrive().steering === 1 && __FORZERO__.updateDrive().gas', 'Right steering and acceleration did not start');
        assert.equal(await evaluate('__FORZERO__.updateDrive().tap.fullMs'), 155, 'Normal presses keep gradual steering');
        await delay(300);
        await rpc('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{...right,x:right.x-10,id:21}, accelerator]}, sessionId);
        assert.equal(await evaluate('__FORZERO__.updateDrive().steering'), 1, 'Thumb drift must not reverse a held right button');
        await rpc('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{...left,id:21}, accelerator]}, sessionId);
        await wait('__FORZERO__.updateDrive().steering === -1 && __FORZERO__.updateDrive().gas',
          'The same held touch must reverse at the left button without a touch pointermove');
      } finally {
        await evaluate("window.removeEventListener('pointermove', globalThis.qaIgnoreTouchPointerMove, true)");
        await rpc('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]}, sessionId);
      }
      await wait('__FORZERO__.updateDrive().steering === 0 && !__FORZERO__.updateDrive().gas', 'Both touches did not release');
      const first = { ...right, id: 31 }, second = { ...left, id: 32 };
      await rpc('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[first] }, sessionId);
      await wait('__FORZERO__.updateDrive().steering === 1', 'First direction did not engage');
      await evaluate(`window.addEventListener('touchstart', event => {
        globalThis.qaLastDirection = event.changedTouches[0];
      }, { capture: true, once: true })`);
      await rpc('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[first, second] }, sessionId);
      await wait(`__FORZERO__.updateDrive().steering === -1 && document.querySelector('[data-drive=left].active')
        && !document.querySelector('[data-drive=right].active')`, 'Overlapping buttons must follow the newest direction');
      assert.equal(await evaluate('__FORZERO__.updateDrive().tap.fullMs'), 70, 'Countersteering must build faster');
      await evaluate("window.dispatchEvent(new TouchEvent('touchcancel',{changedTouches:[globalThis.qaLastDirection]}))");
      await wait(`__FORZERO__.updateDrive().steering === 1 && document.querySelector('[data-drive=right].active')
        && !document.querySelector('[data-drive=left].active')`, 'Cancelling the newer touch must restore the held direction');
      await rpc('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] }, sessionId);
      await wait('__FORZERO__.updateDrive().steering === 0', 'Releasing both directions must center steering');
      // Deliver a backlog in one task. Only the second reversal was fast at the source.
      const ramps = await evaluate(`(() => {
        const start = performance.now() - 500;
        const finger = (type, side, id, offset) => {
          const target = document.querySelector('[data-drive=' + side + ']');
          const r = target.getBoundingClientRect();
          const contact = new Touch({identifier:id, target, clientX:r.x+r.width/2, clientY:r.y+r.height/2});
          const event = new TouchEvent(type, {bubbles:true,cancelable:true,changedTouches:[contact]});
          Object.defineProperty(event, 'timeStamp', {value:start+offset});
          target.dispatchEvent(event);
          return __FORZERO__.updateDrive().tap?.fullMs;
        };
        window.dispatchEvent(new Event('blur'));
        finger('touchstart','left',41,0);
        finger('touchend','left',41,80);
        const normal = finger('touchstart','right',42,260);
        finger('touchend','right',42,350);
        const fast = finger('touchstart','left',43,410);
        finger('touchend','left',43,470);
        return [normal,fast,__FORZERO__.updateDrive().steering];
      })()`);
      assert.deepEqual(ramps, [155,70,0], 'Delayed delivery must preserve physical press intervals');
    }
    await verifyTouchRightToLeft();
    const normalHeight = await evaluate("document.querySelector('[data-drive=gas]').getBoundingClientRect().height");
    await scaleHud(50, 50);
    const smallHeight = await evaluate("document.querySelector('[data-drive=gas]').getBoundingClientRect().height");
    assert.ok(Math.abs(smallHeight / normalHeight - .5) < .03, 'Touch buttons did not shrink to 50%');
    await verifyTouchSteering();
    await scaleHud(150, 150);
    const largeHeight = await evaluate("document.querySelector('[data-drive=gas]').getBoundingClientRect().height");
    assert.ok(Math.abs(largeHeight / normalHeight - 1.5) < .03, 'Touch buttons did not reach 150% height');
    await verifyTouchSteering();
    const brake = await evaluate(`(() => {
      const rect = document.querySelector('[data-drive=brake]').getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, id: 14 };
    })()`);
    await rpc('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [brake] }, sessionId);
    await wait('__FORZERO__.updateDrive().brake', 'Touch brake did not register');
    const heldThroughPause = await evaluate(`(() => {
      const f = __FORZERO__, r = f.race;
      const initialPaused = r.paused;
      r.rider.speed = 3;
      for (let index = 0; index < 120; index++) r.step(f.updateDrive());
      const before = r.rider.position.slice();
      const stopped = r.rider.speed === 0;
      f.ui.pause.click();
      const paused = r.paused;
      f.ui.pause.click();
      const resumed = !r.paused;
      for (let index = 0; index < 240; index++) r.step(f.updateDrive());
      return { initialPaused, stopped, paused, resumed, held: f.updateDrive().brake,
        speed: r.rider.speed, fixed: r.rider.position.every((value, i) => value === before[i]) };
    })()`);
    assert.deepEqual(heldThroughPause, { initialPaused: false, stopped: true, paused: true, resumed: true, held: true, speed: 0, fixed: true },
      'A held touch brake should retain the stopped state after pause/resume');
    await rpc('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }, sessionId);
    await wait('!__FORZERO__.updateDrive().brake', 'Touch brake did not release');
    await rpc('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [brake] }, sessionId);
    await wait('__FORZERO__.updateDrive().brake', 'A separate touch brake press did not register');
    assert.equal(await evaluate(`(() => {
      const f = __FORZERO__, r = f.race;
      for (let index = 0; index < 60; index++) r.step(f.updateDrive());
      return r.rider.speed < 0;
    })()`), true, 'A separate sustained touch press should reverse after braking to rest');
    await rpc('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }, sessionId);
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.speedometer')).scale"), '1.5');
    const previousMobileWind = await evaluate(`(()=>{
      const f=__FORZERO__, r=f.race;
      const {windSpeed,windMode}=f.preferences;
      Object.assign(f.preferences,{windSpeed:4,windMode:'steady'});
      f.ui.startTrial.click();
      if(r.phase!=='count' || r.countdownTicks<=0) throw Error('Mobile trial did not start its countdown');
      // Layout checks use the game countdown without relying on frame timing in a headless browser.
      const countdownTicks=r.countdownTicks;
      for(let i=0;i<countdownTicks;i++) r.step();
      f.updateHud();
      return {windSpeed,windMode};
    })()`);
    await wait("__FORZERO__.race.phase==='race' && !__FORZERO__.ui.next.hidden && !__FORZERO__.ui.fpsCounter.hidden", 'Mobile race guidance did not appear');
    for (const [width,height] of [[320,568],[390,844],[844,390],[568,320]]) {
      await rpc('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:2,mobile:true},sessionId);
      await wait(`innerWidth===${width}`, 'Mobile viewport did not resize');
      // Resizing a software-rendered canvas can stall a frame for over one
      // second. The game then pauses and intentionally hides both touch groups.
      // Exercise that state on every host, then resume through the player UI.
      const pausedControls = await evaluate(`(async () => {
        const {race,ui}=__FORZERO__;
        if (!race.paused) ui.pause.click();
        const hidden = selector => document.querySelector(selector).getClientRects().length === 0;
        const state=[race.paused,ui.callout.dataset.mode,hidden('.touch-steer'),hidden('.touch-pedals')];
        // Keep the resize gap inside the pause, before steering and accelerating together.
        await globalThis.qaSceneReady();
        ui.pause.click();
        if (race.paused) throw Error('Resume button failed after resize');
        // The first unpaused frame also reallocates the driving view on slow GPUs.
        // Let the player resume after any automatic pause before measuring controls.
        await globalThis.qaSceneReady();
        if (race.paused) ui.pause.click();
        return [...state,race.paused];
      })()`);
      assert.deepEqual(pausedControls,[true,'paused',true,true,false], 'Paused touch controls at ' + width);
      if (width === 844) {
        // A landscape resize can queue more than one expensive GPU frame. Require
        // uninterrupted racing before the first two-finger input. Never replay a touch.
        await wait(`(async () => {
          const {race,ui}=__FORZERO__;
          if (race.phase!=='race') throw Error('Lost race during landscape resize');
          if (race.paused) {
            if (ui.callout.dataset.mode!=='paused') throw Error('Missing pause controls after resize');
            ui.pause.click();
            if (race.paused) throw Error('Could not resume the landscape race');
          }
          await globalThis.qaSceneReady();
          if (race.paused) return false;
          await globalThis.qaSceneReady();
          return !race.paused && race.phase==='race' && innerWidth===844 && innerHeight===390;
        })()`, 'Race did not settle after landscape resize');
        await verifyTouchRightToLeft();
        await verifyTouchSteering();
        await scaleHud(50, 50);
        await verifyTouchSteering();
        await scaleHud(150, 150);
      }
      const fit = await evaluate(`(()=>{
        const f=__FORZERO__, u=f.ui, r=f.race, box=element=>element.getBoundingClientRect();
        if (r.paused) u.pause.click();
        if (r.paused || r.phase !== 'race') throw Error('An active race is required for HUD measurements');
        const rider=r.rider, campus=f.activeCampus, query=r.worldQuery;
        const missedGate=r.missedGate;
        const sample=${JSON.stringify(shenbuGravel)};
        const fitsHorizontally=(inner,outer)=>inner.width>0 && inner.left>=outer.left && inner.right<=outer.right;
        try {
          f.activeCampus='shunde';
          r.worldQuery=f.createWorldQuery('shunde');
          // Keep the layout sample independent of shelter accumulated during the touch checks.
          r.rider={...rider,...sample,speed:30,inPuddle:true,draft:{charge:.6},windExposure:1};
          r.missedGate=true;
          f.updateHud();
          const view=box(f.stage), fps=box(u.fpsCounter), next=box(u.next), warning=box(u.routeWarning), camera=box(u.cameraToggle),
            left=box(document.querySelector('.touch-steer')), right=box(document.querySelector('.touch-pedals')),
            speedometer=box(document.querySelector('.speedometer')), grip=box(u.gripMeter),
            speed=box(document.querySelector('.speed-readout')), road=box(document.querySelector('.drive-road-row')),
            surface=box(u.surfaceType), grade=box(u.slopeGrade), roadName=document.querySelector('#roadName');
          const statuses=[u.windPill,u.puddleStatus,u.draftPill];
          return {
            guidance:fps.width>0 && next.width>0 && fps.top>=next.bottom,
            routeFits:next.right <= view.right && next.left >= view.left,
            buttonsFit:left.width>0 && right.width>0 && left.left>=view.left && right.right<=view.right && left.right<=right.left,
            cameraFits:camera.width>0 && camera.left>=view.left && camera.right<=view.right,
            gripFits:fitsHorizontally(grip,speedometer),
            speedFits:u.velocity.textContent==='108' && fitsHorizontally(speed,speedometer),
            roadFits:u.surfaceType.textContent==='Gravel' && u.slopeGrade.textContent==='+8.2%' &&
              fitsHorizontally(surface,road) && fitsHorizontally(grade,road) &&
              (surface.right<=grade.left || grade.right<=surface.left || surface.bottom<=grade.top || grade.bottom<=surface.top),
            roadNameFits:Boolean(roadName && !roadName.hidden && roadName.textContent==='Shenbu Mountain Ascent' &&
              fitsHorizontally(box(roadName),speedometer)),
            statusFits:statuses.every(element=>!element.hidden &&
              fitsHorizontally(box(element),view)) && u.windPill.textContent.includes('4.0'),
            statusBounds:statuses.map(element=>[element.textContent,box(element).left,box(element).right]),
            warningFits:fitsHorizontally(warning,view) && warning.top>=view.top && warning.bottom<=view.bottom &&
              next.height>0 && (warning.bottom<=next.top || next.bottom<=warning.top),
            touchRecovery:u.routeWarning.textContent,
            bounds:[view,next,warning,left,right].map(({left,right,top,bottom})=>[left,right,top,bottom]),
          };
        } finally {
          r.rider=rider;
          r.missedGate=missedGate;
          r.worldQuery=query;
          f.activeCampus=campus;
          f.updateHud();
        }
      })()`);
      const { bounds, statusBounds, guidance, routeFits, buttonsFit, cameraFits, warningFits, touchRecovery, ...drivingFit } = fit;
      const layout = `${width}×${height} at 150%, stage/route/warning/steering/pedal bounds ${JSON.stringify(bounds)}`;
      assert.deepEqual(drivingFit,{gripFits:true,speedFits:true,roadFits:true,roadNameFits:true,statusFits:true},
        `Driving HUD: ${layout}, status text and horizontal bounds ${JSON.stringify(statusBounds)}`);
      assert.ok(warningFits,'Route warning and next checkpoint: '+layout);
      assert.match(touchRecovery,/Rejoin in Menu/,'Touch route recovery: '+layout);
      assert.deepEqual({guidance,routeFits,buttonsFit,cameraFits},
        {guidance:true,routeFits:true,buttonsFit:true,cameraFits:true},'Navigation and controls: '+layout);
    }
    await evaluate(`Object.assign(__FORZERO__.preferences,${JSON.stringify(previousMobileWind)})`);
    const timeOrigin = await evaluate('performance.timeOrigin');
    await rpc('Page.reload',{},sessionId);
    await wait(`performance.timeOrigin!==${timeOrigin} && globalThis.__FORZERO__?.ready===true && __FORZERO__.preferences.hudScale===150 && __FORZERO__.preferences.touchSize===150`, 'Custom scales did not survive reload');
    await verifyTouchLayout(false);
    await switchTouchLayout(true);
    const restoredOrigin = await evaluate('performance.timeOrigin');
    assert.deepEqual(await evaluate('qaErrors'), [], 'mobile two-button layout errors');
    await rpc('Page.reload',{},sessionId);
    await wait(`performance.timeOrigin!==${restoredOrigin} && globalThis.__FORZERO__?.ready===true`, 'Touch stick layout did not reload');
    await verifyTouchLayout(true);
    const mobileNight = await evaluate(`(() => {
      const { ui, race, preferences, updateHud, courseGround, setActiveWeather } = __FORZERO__;
      const key = ${JSON.stringify(archivedNightProgressKey)};
      const archive = qaPlayerStorage.getItem(key);
      const previousWeather = preferences.weather;
      const previousMode = ui.raceMode.value;
      const modes = Array.from(ui.raceMode.options, option => option.value);
      preferences.weather = 'night';
      setActiveWeather('night');
      ui.raceMode.value = 'solo';
      ui.startTrial.click();
      try {
        const timing = !ui.timing.hidden, cloak = !ui.touchBell.hidden;
        const weather = race.rideEnvironment.weather;
        const attemptId = race.attemptId;
        const gate = race.event.gates.at(-1);
        const position = offset => courseGround(race.event,
          [gate.p[0] + gate.f[0] * offset, gate.p[1], gate.p[2] + gate.f[2] * offset], gate.rise);
        race.phase = 'race';
        race.nextGate = race.event.gates.length - 1;
        race.elapsed = 89000;
        race.splits = race.reference.splits.slice(0, -1).map(time => time / race.reference.time * race.elapsed);
        race.rider.position = position(0.25);
        const crossed = race.recordCheckpoint(position(-0.25));
        const result = race.gameplay.getResult(attemptId);
        for (let index = 0; index < 10; index++) updateHud();
        return { modes, weather, timing, cloak, crossed, completed: result?.status === 'completed',
          stable: result === race.gameplay.getResult(attemptId) && race.lastRun?.time === result?.facts.timeMs,
          archived: qaPlayerStorage.getItem(key) === archive };
      } finally {
        ui.exitActivity.click();
        preferences.weather = previousWeather;
        setActiveWeather(previousWeather);
        ui.raceMode.value = previousMode;
        updateHud();
      }
    })()`);
    assert.deepEqual(mobileNight, { modes: ['solo', 'team', 'chase'], weather: 'night', timing: true, cloak: false,
      crossed: true, completed: true, stable: true, archived: true });
    await evaluate('__FORZERO__.ui.courierButton.click()');
    await wait("!document.getElementById('rideBanner').hidden && !document.getElementById('rideArrow').hidden",'Missing delivery guidance');
    const mobileCourier = await evaluate(`(()=>{
      const {ui,stage}=__FORZERO__;
      const banner=document.getElementById('rideBanner');
      const card=banner.getBoundingClientRect(),view=stage.getBoundingClientRect();
      const title = document.getElementById('rideTarget').textContent;
      const hint = document.getElementById('rideHint').textContent;
      const metrics = /^[0-9]+ m to go$/.test(title) ? title + ', ' + hint : hint;
      return {onlyBanner:ui.activityHud.hidden && banner.classList.contains('courier-navigation') &&
          !banner.textContent.includes('·') && /^[0-9]+ m to go, [0-9]+ s left$/.test(metrics),
        timing:!ui.timing.hidden,cloak:!ui.touchBell.hidden,
        fits:card.width>0 && card.left>=view.left && card.right<=view.right &&
          card.top>=view.top && card.bottom<=view.bottom};
    })()`);
    assert.deepEqual(mobileCourier,{onlyBanner:true,timing:false,cloak:false,fits:true});
    await evaluate('__FORZERO__.ui.courierButton.click()');
    await verifyShunde2Ui();
    console.log('Shunde2 mobile travel, English map, course selector and start passed.');
    assert.deepEqual(await evaluate('qaErrors'), [], 'mobile errors');
  }
  console.log(part ? 'Browser session passed: ' + part : 'Desktop language persistence, race UI and mobile English touch controls passed.');
} finally {
  await close();
}
