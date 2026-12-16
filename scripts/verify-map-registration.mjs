import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import esbuild from 'esbuild';
import { createRideServer } from '../server/server.mjs';
import { mapDefinitions, supportsRouteSource } from '../src/data/maps.js';
import { COURIER_KEY, courierLandmarks, readExplorerProgress } from '../src/race/courier.js';
import { courseLayoutFingerprint } from '../src/race/route-layout.js';
import { makeGhostFile } from '../src/replay/ghost.js';
import {
  buildRidingScene, canonicalRouteKey, checkpointRecordKey, coursesByCampus, createWorldQuery, loadBest, routeHash,
  readGhostFile, resolveMap, resolveRouteRef, routeRefForCourse, setActiveCampus, setStorage, tuning190,
} from '../src/test-exports.js';
import { installHarbor } from './fixtures/harbor-map.mjs';
import { isSoftwareRenderer, openTestBrowser } from './browser-runner.mjs';

const missingBudget = spawnSync(process.execPath, ['--input-type=module', '-e', `
  import { mapDefinition, registerMapDefinition } from './src/data/maps.js';
  registerMapDefinition({ ...mapDefinition('whut'), id: 'missing-budget' });
  await import('./scripts/verify-map-assets-perf.mjs');
`], { cwd: resolve(import.meta.dirname, '..'), encoding: 'utf8' });
assert.equal(missingBudget.status, 1);
assert.match(missingBudget.stderr, /Missing map asset performance baseline: missing-budget/);

const harbor = installHarbor();
const code = 'R1.harbor.f.ring.forward.1';
const route = routeRefForCourse(harbor.course).route;
assert.equal(routeRefForCourse(harbor.course).code, code);
assert.equal(resolveRouteRef(code).event, harbor.course);
assert.equal(supportsRouteSource('harbor', 'fixed'), true);
for (const [source, routeCode] of [
  ['seed', 'R1.harbor.s.S2-326.forward.1'],
  ['network', 'R1.harbor.n.harbor-network.forward.1.e0~1'],
]) {
  assert.equal(supportsRouteSource('harbor', source), false);
  assert.equal(resolveRouteRef(routeCode), null);
}

const gateCode = 'R1.szu.f.dujuan-climb.forward.1';
const resolved = resolveRouteRef(gateCode);
assert.equal(routeHash(canonicalRouteKey(resolved.route)), '8e6ac5db');
assert.equal(resolved.layout, '10f1945d');
assert.equal(routeRefForCourse(resolved.event).route.layout, resolved.layout);
const gates = resolved.event.gates.map((gate, index) => index === 0
  ? { ...gate, p: [gate.p[0] + 2, ...gate.p.slice(1)] } : gate);
const altered = { ...resolved.event, gates };
const changedCourses = { szu: [altered] };
assert.equal(resolveRouteRef(gateCode, { coursesByCampus: changedCourses }).layout, '53948305');
assert.equal(courseLayoutFingerprint(altered), '53948305');
assert.equal(resolveRouteRef(resolved.route, { coursesByCampus: changedCourses }), null);

const mapFixture = JSON.parse(await readFile(new URL('./fixtures/map-regression.json', import.meta.url), 'utf8'));
const store = new Map();
setStorage({ getItem: key => store.get(key) ?? null });
for (const [id, snapshot] of Object.entries(mapFixture)) {
  const ghost = readGhostFile(JSON.stringify(snapshot.ghost));
  const event = coursesByCampus[id].find(course => course.id === ghost.course.id);
  assert.equal(resolveRouteRef(routeRefForCourse(event).code).layout, ghost.course.layout);
  store.set(checkpointRecordKey(event, 'bike'), JSON.stringify(ghost.run));
  assert.equal(loadBest(event).time, ghost.run.time);
}
const realRing = coursesByCampus.szu.find(course => course.id === 'ring');
assert.notEqual(checkpointRecordKey(realRing, 'bike'), checkpointRecordKey(harbor.course, 'bike'));
store.set(checkpointRecordKey(harbor.course, 'bike'), JSON.stringify(harbor.course.benchmark));
assert.equal(loadBest(harbor.course).time, harbor.course.benchmark.time);
assert.equal(loadBest(realRing).time, mapFixture.szu.ghost.run.time);

const originalSites = courierLandmarks('szu');
const renamedCourses = { szu: coursesByCampus.szu.map(event => event.id === 'lakes'
  ? { ...event, gates: event.gates.map(g => g.name === '上文山湖' ? { ...g, name: '改名后的文山湖' } : g) } : event) };
const renamedSites = courierLandmarks('szu', renamedCourses);
assert.equal(originalSites.length, 10);
assert.deepEqual(renamedSites, originalSites);
store.set(COURIER_KEY, JSON.stringify({ discovered: { szu: ['文山湖畔'] } }));
assert.deepEqual(readExplorerProgress().discovered.szu, ['wenshan-lakeside']);

const harborV1 = resolveMap('harbor', '1');
const installV2 = () => installHarbor({ mapRevision: '2', height: 3, rotation: Math.PI / 2, barrierX: 170 });
const harborV2 = installV2();
setActiveCampus('harbor');
buildRidingScene('harbor');
const query = createWorldQuery('harbor');
assert.ok(query.buildingAt(170, 0));
assert.equal(query.terrainMeshHeight(50, 0), 3);
assert.equal(harborV1.rideElevation(50, 0), 0);
assert.equal(resolveMap('harbor', '2').rideElevation(50, 0), 3);
assert.equal(resolveMap('harbor', 'missing'), null);
assert.notDeepEqual(harborV1.projection(320, 240).project([150, 0, 0]),
  resolveMap('harbor', '2').projection(320, 240).project([150, 0, 0]));
assert.ok(Object.isFrozen(harborV1.polylines[0][0]));
assert.equal(resolveRouteRef(code).event, harborV2.course);
assert.equal(resolveRouteRef(code, { mapRevision: '1' }).event, harbor.course);
assert.ok(query.buildingAt(170, 0), 'opening the old revision leaves active collision in place');

async function startServer(options) {
  const server = createRideServer({ iceServers: [], ...options });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, url: 'http://127.0.0.1:' + server.address().port };
}

const encodedRoute = { ...route, code };
const channel = new AbortController();
const serverOptions = { maps: [...mapDefinitions().filter(map => map.id !== 'harbor'), harbor.map, harborV2.map] };
const { server, url } = await startServer(serverOptions);
const missing = await startServer({ maps: serverOptions.maps.filter(map => map.id !== 'harbor') });
async function post(base, path, body, expected = 200, token) {
  const response = await fetch(base + path, { method: 'POST', headers: {
    'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}),
  }, body: JSON.stringify(body) });
  const data = await response.json();
  assert.equal(response.status, expected, JSON.stringify(data));
  return data;
}
try {
  const create = { name: 'Harbor host', protocol: tuning190.protocol, format: 'bo1' };
  const rooms = '/online/rooms';
  for (const unsupported of [
    { ...encodedRoute, id: 'seed-S2-326', seed: 'S2-326' },
    { ...encodedRoute, networkRevision: 'harbor-network', edges: [{ id: 'e0', direction: 1 }] },
  ]) {
    const failure = await post(url, rooms, { ...create, route: unsupported }, 400);
    assert.match(JSON.stringify(failure), /路线类型/);
  }
  for (const [base, mapRevision] of [[missing.url, '1'], [url, 'absent']]) {
    const failure = await post(base, rooms, { ...create, route: { ...encodedRoute, mapRevision } }, 400);
    assert.match(JSON.stringify(failure), new RegExp('harbor@' + mapRevision));
  }
  const host = await post(url, rooms, { ...create, route: encodedRoute });
  assert.equal(host.room.route.mapRevision, '1');
  const guest = await post(url, rooms, { code: host.room.code, name: 'Harbor guest', protocol: tuning190.protocol });
  const roomUrl = rooms + '/' + host.room.code;
  const entrants = [host, guest];
  const streams = await Promise.all(entrants.map(async player => {
    const response = await fetch(url + roomUrl + '/events?id=' + player.id + '&token=' + player.token, { signal: channel.signal });
    assert.equal(response.status, 200);
    const reader = response.body.getReader();
    return { reader, player, buffer: '' };
  }));
  async function command(player, action, fields = {}) {
    return post(url, roomUrl + '/command?id=' + player.id, { action, ...fields }, 200, player.token);
  }
  for (const player of entrants) await command(player, 'ready', { ready: true, mapRevision: '1', routeCode: code, routeLayout: route.layout });
  await command(host, 'start', { mapRevision: '1', routeCode: code, routeLayout: route.layout });
  for (const stream of streams) {
    const deadline = performance.now() + 8000;
    while (!stream.buffer.includes('"phase":"race"')) {
      assert.ok(performance.now() < deadline, 'Harbor room did not go live');
      const chunk = await stream.reader.read();
      assert.equal(chunk.done, false);
      stream.buffer += new TextDecoder().decode(chunk.value);
    }
    assert.match(stream.buffer, /"mapRevision":"1"/);
  }
} finally {
  channel.abort();
  await Promise.all([server, missing.server].map(instance => new Promise(done => instance.close(done))));
}
console.log('Map catalogue, legacy records, exact-revision views, stable landmarks, route geometry and Harbor room passed.');

if (!process.argv.includes('--browser')) process.exit(0);
const root = resolve(import.meta.dirname, '..');
const browserFixture = `
  import './src/ui/retired-charts.js';
  import { installHarbor } from './scripts/fixtures/harbor-map.mjs';
  import { mapDefinition } from './src/data/maps.js';
  import { worldState } from './src/core/state.js';
  import { mapReplay } from './src/replay/map-replay.js';
  import { createWorldQuery } from './src/world/query.js';
  import { courierLandmarkAt } from './src/race/courier.js';
  installHarbor({height:4.952});
  installHarbor({mapRevision:'2',height:9,rotation:Math.PI/2,barrierX:170});
  globalThis.qaInstallReplayRevision=()=>installHarbor({mapRevision:'uninstalled',height:4.952,makeCurrent:false});
  globalThis.qaCourierTarget=()=>courierLandmarkAt('szu','wenshan-lakeside','2.6.6').p;
  globalThis.qaOpenReplay=record=>worldState.hooks.openReplayRecord(record);
  globalThis.qaReplay=()=>{
    const frame=mapReplay.frame, map=frame?.view?.map;
    return {
      mapRevision: map?.mapRevision??null, mapId:map?.mapId??null,
      height:frame?.positions[0]?.sample?.y??null,marker:frame?.markers.at(-1)?.label??null,
      matchId:mapReplay.player?.record.matchId??null,
      time: mapReplay.time,
      result:mapReplay.player?.record.result??null,
      activeRevision:mapDefinition('harbor').mapRevision, liveHeight:createWorldQuery('harbor').terrainMeshHeight(42,0),
      activeBarrier:Boolean(createWorldQuery('harbor').buildingAt(170,0)),
      projected:map?.projection(320,240).project([42,0,0])??null,
    };
  };
  import('./src/entry.js');
`;
const [bundle, css, template] = await Promise.all([
  esbuild.build({ stdin: { contents: browserFixture, resolveDir: root },
    bundle: true, format: 'iife', target: 'es2022', write: false }),
  esbuild.build({ entryPoints: [resolve(root, 'src/styles/main.css')], bundle: true, write: false }),
  readFile(resolve(root, 'src/index.html'), 'utf8'),
]);
const page = template.replace('<!-- @style -->', () => '<style>' + css.outputFiles[0].text + '</style>')
  .replace('<!-- @script -->', () => '<script>' + bundle.outputFiles[0].text + '</script>');
const browserApp = await startServer({ page: Buffer.from(page) });
const { rpc, close } = await openTestBrowser();
try {
  const { targetId } = await rpc('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await rpc('Target.attachToTarget', { targetId, flatten: true });
  await rpc('Page.enable', {}, sessionId);
  await rpc('Page.navigate', { url: browserApp.url }, sessionId);
  async function evaluate(expression) {
    const result = await rpc('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  }
  async function wait(expression, label, timeout = 30_000) {
    const until = Date.now() + timeout;
    while (!(await evaluate(expression))) {
      assert.ok(Date.now() < until, label);
      await delay(100);
    }
  }
  await wait('globalThis.__FORZERO__?.ready', 'Game did not initialize');
  await evaluate("document.getElementById('menuButton').click();document.getElementById('rcNav-explore').click()");
  assert.deepEqual(await evaluate(`(() => {
    const workshop = document.getElementById('rcRoute');
    return [workshop.disabled, document.getElementById('routeAvailability').hidden,workshop.getClientRects().length>0];
  })()`), [false,true,true]);
  await evaluate("document.getElementById('menuClose').click()");
  const exactEnd=583.2000000000003;
  await evaluate(`qaOpenReplay(${JSON.stringify({
    schemaVersion:1,matchId:'range-endpoint',mode:'courier',rulesRevision:'courier-delivery-v1',
    participants:[{participantId:'rider',name:'Courier'}],
    segments:[{segmentId:'delivery',mapId:'szu',mapRevision:'2.6.6',startMs:0,endMs:exactEnd,tracks:[],
      markers:[{type:'delivery',label:'已送达',participantId:'rider',tMs:exactEnd}]}],
    result:{timeMs:exactEnd,splitsMs:[exactEnd]},
  })})`);
  async function seekCourierFraction(fraction) {
    await evaluate(`(() => {
      const seek=__FORZERO__.ui.replaySeek;
      seek.value=String(Number(seek.max)*${fraction});
      seek.dispatchEvent(new Event('input'));
    })()`);
  }
  await seekCourierFraction(.75);
  await wait(`qaReplay().time===${exactEnd*.75}`,'Replay range did not seek to the selected fraction');
  assert.equal(await evaluate('qaReplay().marker'),null);
  await seekCourierFraction(1);
  await wait(`qaReplay().time===${exactEnd} && qaReplay().marker==='已送达'`,'Replay range did not reach the exact final marker');
  assert.deepEqual(await evaluate('qaReplay().result'),{timeMs:exactEnd,splitsMs:[exactEnd]});
  assert.equal(await evaluate('(()=>{__FORZERO__.ui.replayPlay.click();return qaReplay().time})()'),0,'Play restarts from the exact endpoint');
  await evaluate('__FORZERO__.ui.mapReturn.click()');

  const errorParticipants = [{ participantId:'hunter', name:'Hunter' }, { participantId:'runner', name:'Runner' }];
  await evaluate(`qaOpenReplay(${JSON.stringify({
    schemaVersion:1, matchId:'combined-clock-test', mode:'district-chase', rulesRevision:'clock-fixture',
    participants:errorParticipants, result:{},
    segments:[{
      segmentId:'round', mapId:'szu', mapRevision:'2.6.6', startMs:0, endMs:1000,
      overlayIssue:'combined-clock-error', combinedClockErrorMs:101,
      tracks:errorParticipants.map(({ participantId })=>({
        participantId, timeBasis:'match', samples:[{ tMs:0,x:0,y:0,z:0 }], gaps:[],
      })),
    }],
  })})`);
  await wait("__FORZERO__.ui.replayDetail.textContent.includes('合计校时误差 101.00 毫秒')", 'Combined error value missing from browser replay');
  assert.deepEqual(await evaluate("Array.from(document.getElementById('replayTrack').options, option=>option.textContent)"),
    ['对局时间','round Hunter','round Runner']);
  await evaluate('__FORZERO__.ui.mapReturn.click()');

  await evaluate(`(() => {
    const f=__FORZERO__, point=qaCourierTarget();
    f.race.rider.position=[point[0]+12,point[1],point[2]];
    document.getElementById('courierLaunch').open=true;
    document.getElementById('courierDestination').value='wenshan-lakeside';
    document.getElementById('courierLaunchTarget').click();
    globalThis.qaStandaloneDelivery=f.race.gameplay.active.attemptId;
  })()`);
  await delay(250);
  await evaluate('__FORZERO__.race.rider.position=[...qaCourierTarget()]');
  await wait("__FORZERO__.race.gameplay.getResult(qaStandaloneDelivery)?.status==='completed' && !document.getElementById('courierReview').hidden",
    'Standalone fixed delivery did not settle');
  async function courierReplay(attempt) {
    await evaluate("document.getElementById('courierReview').click();");
    await wait(`!__FORZERO__.ui.mapReplay.hidden && qaReplay().matchId===${attempt}`,'Courier ReplayRecord did not open');
    await evaluate(`(() => {
      const seek=__FORZERO__.ui.replaySeek;
      seek.value=seek.max;
      seek.dispatchEvent(new Event('input'));
    })()`);
    try {
      await wait(`qaReplay().marker==='已送达' && qaReplay().matchId===${attempt}`,'Delivered marker did not appear in the replay player');
    } catch(error) {
      console.log('Courier replay state:',await evaluate('qaReplay()'));
      throw error;
    }
    assert.equal(await evaluate(`qaReplay().result.timeMs===__FORZERO__.race.gameplay.getResult(${attempt}).facts.timeMs`),true);
    await evaluate('__FORZERO__.ui.mapReturn.click()');
  }
  await courierReplay('qaStandaloneDelivery');
  const story = await readFile(new URL('./fixtures/career-placeholder.json',import.meta.url),'utf8');
  await evaluate(`(() => {
    const f=__FORZERO__, point=qaCourierTarget();
    f.race.rider.position=[point[0]+12,point[1],point[2]];
    const runner=f.openCareerPackage(${story}), view=()=>runner.readView().viewId;
    runner.advance(view());
    runner.advance(view());
    runner.choose(view(),'a');
    runner.advance(view());
    globalThis.qaStoryDelivery=runner.start(view()).attemptId;
    globalThis.qaStoryRunner=runner;
  })()`);
  await delay(250);
  await evaluate('__FORZERO__.race.rider.position=[...qaCourierTarget()]');
  await wait("qaStoryRunner.readView().nodeId==='climb'", 'Story did not consume the fixed delivery outcome');
  assert.notEqual(await evaluate('qaStoryDelivery'),await evaluate('qaStandaloneDelivery'));
  await courierReplay('qaStoryDelivery');
  await evaluate('qaStoryRunner.close()');

  await evaluate("const { ui } = __FORZERO__; __FORZERO__.arriveAtStation(); ui.travel.click(); ui.travelChoices.querySelector('[data-destination=harbor]').click()");
  await wait("__FORZERO__.activeCampus==='harbor' && !__FORZERO__.pendingCampus", 'Harbor travel failed');
  assert.equal(await evaluate('ui.campusName.textContent'), 'Harbor');
  assert.equal(await evaluate('ui.seedButton.hidden && !ui.routeCodeButton.hidden'), true);
  await evaluate("document.getElementById('menuButton').click();document.getElementById('rcNav-explore').click()");
  assert.deepEqual(await evaluate(`(() => {
    const workshop = document.getElementById('rcRoute');
    return [workshop.disabled, document.getElementById('routeAvailability').hidden,workshop.getClientRects().length>0];
  })()`), [true,false,true]);
  await evaluate("document.getElementById('rcMap').click()");
  assert.equal(await evaluate('ui.mapTitle.textContent'), 'Harbor map');
  assert.equal(await evaluate('ui.mapRouteBuild.hidden'), true);
  await evaluate("ui.mapReturn.click(); document.getElementById('menuBack').click();document.getElementById('raceCenter').click(); ui.routeCodeButton.click()");
  assert.equal(await evaluate('ui.currentRouteCode.value'), code);
  assert.equal(await evaluate('ui.weeklySection.hidden && ui.seedRandom.hidden'), true);
  for (const bad of ['R1.harbor.s.S2-326.forward.1', 'R1.harbor.n.harbor-network.forward.1.e0~1']) {
    await evaluate('ui.seedInput.value=' + JSON.stringify(bad) + ';ui.seedForm.requestSubmit()');
    assert.match(await evaluate('ui.seedStatus.textContent'), /不支持/);
  }
  await evaluate('ui.seedInput.value=' + JSON.stringify(code) + ';ui.seedForm.requestSubmit()');
  assert.equal(await evaluate("ui.coursePicker.value==='ring' && !ui.seedDialog.open"), true);
  await evaluate('ui.startTrial.click()');
  await wait("__FORZERO__.race.phase==='race'", 'Harbor timing did not start');
  const arrow = { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38, nativeVirtualKeyCode: 38 };
  await rpc('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...arrow }, sessionId);
  await wait("__FORZERO__.race.phase==='done'", 'Harbor ride did not finish', 45_000);
  await rpc('Input.dispatchKeyEvent', { type: 'keyUp', ...arrow }, sessionId);
  const result = await evaluate('({ time: __FORZERO__.race.lastRun.time, splits: __FORZERO__.race.lastRun.splits })');
  assert.equal(result.splits.length, 3);
  assert.equal(result.splits.at(-1), result.time);
  if (process.env.FORZERO_BROWSER_FUNCTIONAL_ONLY !== '1') {
    const renderer = await evaluate("(()=>{const gl=__FORZERO__.canvas.getContext('webgl2');const ext=gl.getExtension('WEBGL_debug_renderer_info');return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)})()");
    const budget = isSoftwareRenderer(renderer) ? 250 : 120;
    const p95 = await evaluate("new Promise(resolve => { const samples=[]; let previous=performance.now(); const step=now=>{samples.push(now-previous);previous=now;if(samples.length<60)requestAnimationFrame(step);else resolve(samples.slice(1).sort((a,b)=>a-b).at(55))};requestAnimationFrame(step) })");
    assert.ok(p95 <= budget, 'Harbor browser frame p95 exceeded ' + budget + ' ms budget: ' + p95);
    console.log('Harbor frame p95: ' + p95.toFixed(1) + ' ms on ' + renderer + '.');
  }
  const oldTime=4000.123;
  const oldGhost=makeGhostFile(harbor.course,{time:oldTime,splits:[500.015,2200.546,oldTime],vehicle:'bike',
    score:{mapRevision:harbor.course.mapRevision,rulesRevision:'2.6.6'},samples:[
    [0,18,.5,0,0,0,0,0],[2000,42,.5,0,0,10,24,0],[oldTime,83,.5,0,0,10,65,0],
  ]},{name:'Old Harbor',paint:'classic'});
  const absentGhost={...oldGhost,course:{...oldGhost.course,mapRevision:'uninstalled'},rider:{...oldGhost.rider,name:'Uninstalled Harbor'}};
  await evaluate(`(async()=> {
    const f=__FORZERO__;
    f.ui.exitActivity.click();
    const friends=${JSON.stringify([oldGhost,absentGhost])}.map(ghost=>({
      score:{campus:'harbor',courseId:'ring',seed:null,layout:ghost.course.layout,name:ghost.rider.name,vehicle:'bike',time:ghost.run.time},
      replay:JSON.stringify(ghost),
    }));
    await f.applySaveSnapshot({format:'litchi-save',version:1,storage:{},friends});
  })()`);
  async function openArchive(name) {
    await evaluate('__FORZERO__.ui.friendButton.click()');
    await wait(`(() => {
      const action = [...document.querySelectorAll('.friend-replay')].find(button => button.ariaLabel.includes(${JSON.stringify(name)}));
      if (!action) return false;
      action.click();
      return true;
    })()`, 'Archived score replay action was unavailable');
    await wait('!ui.mapReplay.hidden && !ui.friendDialog.open','Archive did not open the shared replay controls');
  }
  await openArchive('Old Harbor');
  assert.equal(await evaluate('ui.mapZoom.hidden && ui.stationList.hidden && ui.mapRouteBuild.hidden'),true);
  assert.deepEqual(await evaluate(`(() => {
    const replay=qaReplay();
    return {mapId:replay.mapId,revision:replay.mapRevision,height:replay.height,activeRevision:replay.activeRevision,
      liveHeight:replay.liveHeight,barrier:replay.activeBarrier,campus:__FORZERO__.activeCampus};
  })()`),{mapId:'harbor',revision:'1',height:5.452,activeRevision:'2',liveHeight:9,barrier:true,campus:'harbor'});
  assert.deepEqual(await evaluate('qaReplay().projected'),resolveMap('harbor','1').projection(320,240).project([42,0,0]));
  await evaluate('ui.mapReturn.click()');
  await openArchive('Uninstalled Harbor');
  assert.equal(await evaluate('qaReplay().height'),null);
  assert.deepEqual(await evaluate('[qaReplay().result.timeMs,qaReplay().result.splitsMs]'),[oldTime,oldGhost.run.splits]);
  assert.match(await evaluate('ui.replayDetail.textContent'),/harbor.*uninstalled/);
  await evaluate('ui.mapReturn.click(); qaInstallReplayRevision();');
  await openArchive('Uninstalled Harbor');
  assert.equal(await evaluate('qaReplay().height'),5.452);
  assert.equal(await evaluate('qaReplay().activeRevision'), '2');
  console.log('Browser friend history kept current terrain and restored the old revision. Standalone and career fixed deliveries shared the replay marker.');
  console.log('Harbor browser travel, projection, R1 import and timed finish (' + Math.round(result.time) + ' ms) passed.');
} finally {
  await close();
  await new Promise(done => browserApp.server.close(done));
}
