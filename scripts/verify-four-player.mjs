import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { once } from 'node:events';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { openTestBrowser } from './browser-runner.mjs';
import { districtChaseRules, districtScene, districtSceneForMap } from '../src/data/modes.js';
import { districtReplayRules } from '../src/data/district-replay.js';
import { normalizeSkinSpec, skinSpecHash } from '../src/ride/rider-skin.js';
import tuning190 from '../server/tuning-190.cjs';
import { lanRiderSkin } from './fixtures/lan-rider-skin.mjs';

const { protocol } = tuning190;

// Real localhost HTTP, four isolated browser profiles and real WebRTC data
// channels. --drive uses accelerated fixed-step auto-driving; without it finish
// times are simulated API submissions.
const rush = process.argv.includes('--rush');
const longRoute = process.argv.includes('--long');
const drive = process.argv.includes('--drive');
const networkOnly = process.argv.includes('--network-only');
const hostRenderOnly = process.argv.includes('--host-render-only');
const shunde2 = process.argv.includes('--shunde2');
const campus = process.argv.find(arg=>arg.startsWith('--campus='))?.slice(9);
const routeKind = process.argv.find(arg=>arg.startsWith('--route-kind='))?.slice(13) ?? 'fixed';
assert.ok(!campus || ['gdut','zzu','whut','yuehai','bloomsbury'].includes(campus) && !shunde2);
assert.ok(['fixed','network','seed'].includes(routeKind));
assert.ok(!longRoute || campus && routeKind==='network');
const selectedDistrict = campus ? districtSceneForMap(campus) : districtScene();
const {start:districtStart}=selectedDistrict;
const londonRoutes=[];

async function campusReference(id) {
  const game=await import('../src/test-exports.js');
  game.setActiveCampus(id);
  game.buildRidingScene(id);
  const fixed=process.argv.find(arg=>arg.startsWith('--course='))?.slice(9);
  let event=fixed?game.coursesByCampus[id].find(e=>e.id===fixed):game.coursesByCampus[id][0];
  assert.ok(event && (!fixed || routeKind==='fixed'),'Unknown fixed campus course '+fixed);
  const seed=()=>game.makeSeedCourse(game.readSeedCode('326',id),id);
  function workshop() {
    const london=longRoute?
      [[-684.4,11.6],[-434.6,-21.6],[-109.9,465.2],[154,769.3],[372.9,689],[637,534.6],[814.9,724.8],[1147.2,669.2],[1332.3,639.1]]:
      [[462,381.5],[614.9,277.4],[500.6,132],[358.6,233.4],[462,381.5]];
    function yuehaiNodes() {
      const network=game.networkForCampus(id);
      const edges=game.getCampusProvider(id).getSeedRoutes()[longRoute?5:7].map(key=>network.edgeById(key));
      return [edges[0].from,...edges.map(edge=>edge.to)];
    }
    const names=id==='bloomsbury'?london.map(p=>p.join(',')):
      id==='yuehai'?yuehaiNodes():
      longRoute?(id==='whut'?'dorm jh parking horse eastDoor eastBus':id==='gdut'?'south outerA east metro westJoin cricket culture cs south':'southL pine north med southR southL').split(' '):
      game.getCampusProvider(id).getCampusPlan().routes[1].nodes;
    const draft=game.buildCustomNetworkRoute(id,names,game.networkForCampus(id));
    assert.ok(draft.valid,draft.error);
    return game.resolveRouteRef(draft.code,{networkFor:game.networkForCampus,makeNetworkCourse:game.makeNetworkCourse}).event;
  }
  if(id==='bloomsbury') {
    const {onlineRoutePayload}=await import('../src/online/room-session.js');
    const events={fixed:event,seed:seed(),network:workshop()};
    event=events[routeKind];
    // Cycle all three sources at each lobby size, restoring the chosen race last.
    for(const course of [...Object.values(events).filter(e=>e!==event),event]) {
      const payload=onlineRoutePayload(course);
      assert.ok(payload?.code);
      londonRoutes.push(payload);
    }
  } else {
    if(routeKind==='seed') event=seed();
    if(routeKind==='network') event=workshop();
  }
  const ref=game.routeRefForCourse(event);
  return {code:ref.code,layout:ref.route.layout,mapRevision:event.mapRevision,eventId:event.id};
}
const expected=campus ? await campusReference(campus) : null;
const districtClock = process.argv.includes('--district-clock');
const districtReplayEdges = process.argv.includes('--district-replay-edges');
const desktop = resolve(process.env.FORZERO_RELEASE_DIR ??
  (process.env.FORZERO_BUILD_DIR && join(process.env.FORZERO_BUILD_DIR,'desktop')) ??
  (existsSync('dist-v2/desktop/index.html') ? 'dist-v2/desktop' : '.'));
const serverUrl = pathToFileURL(join(desktop, 'server.mjs')).href;
const { createRideServer, loadStaticAssets } = await import(serverUrl);
const assets = await loadStaticAssets(pathToFileURL(desktop + '/'));
// Exercise the experimental renderer with this fixture's temporary desktop
// service. The independent lab page itself must never gain hosting capability.
if(process.argv.includes('--six')) {
  const candidate=await loadStaticAssets(pathToFileURL(resolve('dist-v2/six/native')+'/'));
  assert.ok(candidate['/game.js']?.body.length,'Build the native development client first');
  assets['/game.js']=candidate['/game.js'];
}
const server = createRideServer({ assets, iceServers: [] });
const eventStreams = new Map();
server.on('request', (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (req.method !== 'GET' || !/^\/online\/rooms\/[A-Z2-9]{8}\/events$/.test(url.pathname)) return;
  const id = url.searchParams.get('id');
  eventStreams.set(id, res);
  res.once('close', () => { if (eventStreams.get(id) === res) eventStreams.delete(id); });
});
console.log('[1/7] Starting local HTTP server...');
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  try {
    const health = await fetch(origin + '/', { signal: AbortSignal.timeout(5000) });
    assert.equal(health.status, 200);
  } catch (error) {
    throw new Error(`Localhost HTTP cannot be reached: ${error.cause?.code ?? error.message}`);
  }
  console.log('[1/7] Local HTTP is reachable. Starting Chrome...');
  const timeoutMs = Math.max(45_000, Number(process.env.FORZERO_BROWSER_RPC_TIMEOUT_MS ?? 0));
  browser = await openTestBrowser({ timeoutMs });
  const { rpc } = browser;
  async function open() {
    const { browserContextId } = await rpc('Target.createBrowserContext', { disposeOnDetach: true });
    const { targetId } = await rpc('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await rpc('Target.attachToTarget', { targetId, flatten: true });
    await rpc('Runtime.enable', {}, sessionId);
    await rpc('Page.enable', {}, sessionId);
    await rpc('Network.enable', {}, sessionId);
    const evalPage = async expression => {
      const result = await rpc('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    };
    const nav = await rpc('Page.navigate', { url: origin + '/' }, sessionId);
    assert.ok(!nav.errorText, nav.errorText);
    return { evalPage, sessionId };
  }
  async function wait(page, expression, label, timeout = 60_000) {
    const end = Date.now() + timeout;
    let nextUpdate = Date.now() + 10_000;
    while (!await page.evalPage(expression)) {
      if (Date.now() > nextUpdate || Date.now() > end) {
        const state = await page.evalPage(`(()=>{const f=__FORZERO__;return {status:document.getElementById('onlineStatus')?.textContent??'',
          phase:f.onlineRoom?.state?.phase??null,players:f.onlineRoom?.state?.players?.length??0,
          peers:f.onlineRoom?[...f.onlineRoom.peers.values()].map(p=>[p.pc.connectionState,p.channel?.readyState??null]):[]}})()`);
        if (Date.now() > end) throw Error(label + ' timeout: ' + JSON.stringify(state));
        console.log('  Waiting:', label, JSON.stringify(state));
        nextUpdate = Date.now() + 10_000;
      }
      await delay(200);
    }
  }
  const pages = [];
  for (let i = 0; i < 4; i++) {
    console.log(`[2/7] Starting browser ${i + 1}/4...`);
    const page = await open();
    await wait(page, "globalThis.__FORZERO__?.ready===true", 'game initialization');
    if(process.argv.includes('--six'))await wait(page, 'window.__SIX_FRAME__?.skyUpdates>0','native lighting frame');
    // Let each guest initialize before the host starts submitting frames on software-rendered runners.
    if (networkOnly || hostRenderOnly) {
      await page.evalPage("__FORZERO__.stage.style.setProperty('display','none','important')");
    }
    if (i % 2) await page.evalPage("(()=>{const f=__FORZERO__;f.openSettings();f.ui.settingsLanguage.value='en';f.ui.settingsLanguage.dispatchEvent(new Event('change'));f.closeSettings()})()");
    pages.push(page);
  }
  if (hostRenderOnly && !networkOnly) {
    await pages[0].evalPage(`(() => {
      const { preferences, stage } = __FORZERO__;
      preferences.resolution = 'fast';
      preferences.aa = 'fxaa';
      stage.style.removeProperty('display');
    })()`);
    await wait(pages[0], '__FORZERO__.stage.clientWidth > 0 && __FORZERO__.canvas.width > 0', 'host viewport');
  }
  console.log('[3/7] Creating the test room...');
  const setupPage=pages[0];
  await rpc('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:1,mobile:true},setupPage.sessionId);
  if(campus) {
    await setupPage.evalPage(`(()=>{
      const f=__FORZERO__,u=f.ui;
      f.arriveAtStation();u.travel.click();u.travelChoices.querySelector('[data-destination="${campus}"]').click();
    })()`);
    await wait(setupPage,`__FORZERO__.activeCampus==='${campus}'&&!__FORZERO__.pendingCampus`,'host arrival');
    await setupPage.evalPage(`(()=>{
      const u=__FORZERO__.ui;
      u.menuButton.click();document.getElementById('raceCenter').click();
      (u.seedButton.hidden?u.routeCodeButton:u.seedButton).click();u.seedInput.value=${JSON.stringify(expected.code)};u.seedForm.requestSubmit();document.getElementById('menuClose').click();
    })()`);
    await wait(setupPage,`!__FORZERO__.ui.seedDialog.open && __FORZERO__.race.event.id===${JSON.stringify(expected.eventId)}`,'host route import');
  }
  await setupPage.evalPage('__FORZERO__.ui.onlineButton.click()');
  assert.ok(await setupPage.evalPage(`(()=>{
    const u=__FORZERO__.ui;
    return u.onlineDialog.open && u.onlineDialog.scrollWidth<=u.onlineDialog.clientWidth &&
      u.onlineRuleFields.parentElement===u.onlineSetupRules && !u.onlineEnvironment.open &&
      u.onlineBudgetRange.hidden && u.onlineJoinForm.contains(u.onlineHostInput) &&
      u.onlineRideModeRule.value === 'free';
  })()`),'One compact settings form and a visible join form on mobile');
  await rpc('Emulation.clearDeviceMetricsOverride',{},setupPage.sessionId);
  if(rush) await setupPage.evalPage("(()=>{const u=__FORZERO__.ui;u.onlineTraffic.value='rush';u.onlineCollision.checked=false})()");
  await setupPage.evalPage("(()=>{const u=__FORZERO__.ui;u.onlineFormat.value='bo1';u.onlineTuningTime.value='0';u.onlineCreate.click()})()");
  await wait(pages[0], '__FORZERO__.onlineRoom&&__FORZERO__.onlineRoom.course&&__FORZERO__.onlineRoom.clockReady', 'create room');
  const code = await pages[0].evalPage('__FORZERO__.onlineRoom.state.code');
  assert.match(code, /^[A-Z0-9]{8}$/);
  assert.ok(await setupPage.evalPage(`(()=>{
    const u=__FORZERO__.ui;
    return !u.onlineHostControls.open && u.onlineRuleFields.parentElement===u.onlineLobbyRules &&
      document.querySelectorAll('#onlineRuleFields').length===1;
  })()`),'The lobby reuses the setup form');
  await wait(setupPage, '!__FORZERO__.ui.onlineBudget.disabled', 'room budget control enabled');
  for (const mode of ['pro','free']) {
    await setupPage.evalPage(`(()=>{
      const u=__FORZERO__.ui;
      u.onlineHostControls.open=true;
      u.onlineRideModeRule.value=${JSON.stringify(mode)};
      u.onlineRideModeRule.dispatchEvent(new Event('change'));
    })()`);
    await wait(setupPage,`__FORZERO__.onlineRoom.state.rideModeRule===${JSON.stringify(mode)} && !__FORZERO__.ui.onlineRideModeRule.disabled`, 'host handling rule');
  }
  await setupPage.evalPage(`(()=>{
    const u=__FORZERO__.ui;
    u.onlineHostControls.open=true;
    u.onlineBudget.value='custom';
    u.onlineBudget.dispatchEvent(new Event('change'));
    u.onlineBudgetMin.value='235';
    u.onlineBudgetMax.value='570';
    u.onlineBudgetApply.click();
  })()`);
  // The server can broadcast the new rule before the command response frees the controls.
  await wait(setupPage, `(() => {
    const { onlineRoom, ui } = __FORZERO__;
    const rule = onlineRoom.state.budgetRule;
    return rule?.mode === 'random' && rule.min === 235 && rule.max === 570 && !ui.onlineBudget.disabled;
  })()`, 'custom room budget applied and control enabled');
  await setupPage.evalPage(`(()=>{
    const u=__FORZERO__.ui;
    u.onlineBudget.value='open';
    u.onlineBudget.dispatchEvent(new Event('change'));
    u.onlineHostControls.open=false;
  })()`);
  await wait(setupPage,"__FORZERO__.onlineRoom.state.budgetRule?.mode==='open' && __FORZERO__.ui.onlineBudgetRange.hidden",'open budget hides the custom range');
  await pages[1].evalPage(`(()=>{
    const {ui}=__FORZERO__;
    const mode=ui.raceMode;
    mode.value='chase'; mode.dispatchEvent(new Event('change'));
    ui.startTrial.click();
    if(ui.activityHud.dataset.mode!=='shadow-chase') throw Error('Failed to launch Shadow Chase for participant 2');
  })()`);
  const localAttempt = await pages[2].evalPage(`(()=>{
    const {ui,race,openSettings,closeSettings}=__FORZERO__;
    openSettings();
    ui.settingsRideMode.value='advanced';
    ui.settingsRideMode.dispatchEvent(new Event('change'));
    closeSettings();
    openSettings('bike');
    ui.bikeGears.value='short';
    ui.bikeGears.dispatchEvent(new Event('change'));
    closeSettings();
    ui.raceMode.value='solo';
    ui.raceMode.dispatchEvent(new Event('change'));
    ui.startTrial.click();
    if(race.phase!=='count' || race.bike.gears!=='short' || !ui.onlineButton.disabled) throw Error('Timed ride must lock room entry');
    if(race.rideEnvironment.rideMode!=='advanced') throw Error('Timed rides must honour personal handling');
    const attempt = race.attemptId;
    ui.exitActivity.click();
    return attempt;
  })()`);
  const roomCommand = (page, body) => page.evalPage(`(()=>{
    const s=__FORZERO__.onlineRoom;
    return fetch(s.url+'/command?id='+s.id,{method:'POST',headers:{'content-type':'application/json',
      authorization:'Bearer '+s.token},body:${JSON.stringify(JSON.stringify(body))}}).then(r=>r.status);
  })()`);
  for (const page of pages.slice(1)) {
    console.log(`[4/7] Joining participant ${pages.indexOf(page) + 1}/4...`);
    await page.evalPage(`(()=>{const u=__FORZERO__.ui;u.onlineButton.click();u.onlineCodeInput.value=${JSON.stringify(code)};u.onlineJoinForm.requestSubmit()})()`);
    await wait(page, '__FORZERO__.onlineRoom&&__FORZERO__.onlineRoom.course&&__FORZERO__.onlineRoom.clockReady', 'join room');
    for(const route of londonRoutes) {
      const count=pages.indexOf(page)+1;
      assert.equal(await roomCommand(setupPage,{action:'config',route}),200,route.code);
      await Promise.all(pages.slice(0,count).map(async rider=>{
        await wait(rider,`__FORZERO__.onlineRoom.state.players.length===${count} &&
          __FORZERO__.onlineRoom.course?.id===${JSON.stringify(route.id)} &&
          __FORZERO__.race.event.id===${JSON.stringify(route.id)} &&
          __FORZERO__.activeCampus==='bloomsbury' && !__FORZERO__.pendingCampus`,'London lobby route '+route.id);
        const loaded=await rider.evalPage(`(()=>{
          const {state,course}=__FORZERO__.onlineRoom;
          return [state.route.code,state.route.layout,course.mapRevision,course.id];
        })()`);
        assert.deepEqual(loaded,[route.code,route.layout,route.mapRevision,route.id]);
      }));
      console.log('PASS: London lobby',count,'riders',route.id,route.layout);
    }
  }
  assert.equal(await pages[1].evalPage('__FORZERO__.ui.activityHud.hidden'), true, 'Room entry kept the shadow-chase HUD');
  assert.equal(await pages[2].evalPage(`__FORZERO__.race.gameplay.getResult(${JSON.stringify(localAttempt)})?.status`), 'cancelled');
  await pages[2].evalPage(`(()=>{
    const {ui,race,openSettings,closeSettings}=__FORZERO__;
    ui.onlineClose.click();
    openSettings('bike');
    ui.bikeGears.value='long';
    ui.bikeGears.dispatchEvent(new Event('change'));
    if(race.bike.gears!=='long') throw Error('Failed to change the room tuning');
    closeSettings();
  })()`);
  console.log('[5/7] Waiting for 12 WebRTC channels (up to two minutes)...');
  for (const page of pages) {
    await wait(page, `(()=>{const r=__FORZERO__.onlineRoom;return r.state.protocol===${protocol} && r.state.players.length===4 && r.peers.size===3 &&
      r.state.players.every(player=>player.raceProgress===true) &&
      [...r.peers.values()].every(p=>p.pc.connectionState==='connected' && p.channel?.readyState==='open' &&
        p.channel.label==='ride-v${protocol}' && p.contactChannel?.readyState==='open')})()`, 'WebRTC peers', 120_000);
  }
  assert.equal(await pages[0].evalPage('document.documentElement.lang'), 'zh-CN');
  assert.equal(await pages[1].evalPage('document.documentElement.lang'), 'en');
  assert.equal(await pages[0].evalPage('__FORZERO__.ui.onlineReady.textContent'), '准备');
  assert.equal(await pages[1].evalPage('__FORZERO__.ui.onlineReady.textContent'), 'Ready');
  assert.equal(await pages[1].evalPage('/[\\p{Script=Han}]/u.test(__FORZERO__.ui.onlineBike.textContent)'), false);
  console.log(`PASS: real HTTP room, protocol v${protocol}, four browsers and 12 connected peer channels`);
  const [host, guest] = pages;
  await host.evalPage(`(()=>{
    const u=__FORZERO__.ui;
    u.onlineTime.value='22:37';
    u.onlineTimeFlow.checked=false;
    u.onlineWeather.value='cloudy';
    u.onlineWeather.dispatchEvent(new Event('change'));
  })()`);
  for(const page of pages){
    await wait(page,`__FORZERO__.onlineRoom.state.sky?.minute===1357 &&
      __FORZERO__.onlineRoom.state.sky.period==='fixed' && __FORZERO__.onlineRoom.state.weather==='cloudy' &&
      document.querySelector('#roadClimate time').textContent==='22:37'`,'host sky synced to all four riders');
  }
  assert.equal(await guest.evalPage('__FORZERO__.ui.onlineHostControls.hidden'),true);
  await wait(host,'!__FORZERO__.ui.onlineTime.disabled','host can edit time');
  await host.evalPage(`(()=>{
    const u=__FORZERO__.ui;
    u.onlineTime.value='12:00';
    u.onlineTimeFlow.checked=true;
    u.onlinePeriod.value='6';
    u.onlineWeather.value='cycle';
    u.onlineTime.dispatchEvent(new Event('change'));
  })()`);
  await wait(host,"!__FORZERO__.ui.onlineTime.disabled && __FORZERO__.onlineRoom.state.sky?.period==='6'",'restore flowing day');
  if (shunde2) {
    await host.evalPage(`(() => {
      const selector = __FORZERO__.ui.onlineLobbyCampus;
      selector.value = 'shunde2';
      selector.dispatchEvent(new Event('change'));
    })()`);
    for (const page of pages) {
      await wait(page, "__FORZERO__.onlineRoom.state.route.code==='R1.shunde2.f.shunde2-lake.forward.1' && __FORZERO__.race.event.id==='shunde2-lake'",
        'Shunde2 fixed course selected and loaded');
    }
    assert.equal(await host.evalPage('__FORZERO__.ui.onlineLobbySeed.hidden'), true);
    console.log('PASS: Shunde2 lobby map and fixed course loaded on all four clients');
  }
  const originalRoute = await host.evalPage('__FORZERO__.onlineRoom.state.route');
  if (campus) {
    for(const page of pages) {
      await wait(page,`__FORZERO__.onlineRoom.course?.id===${JSON.stringify(expected.eventId)} && __FORZERO__.activeCampus==='${campus}'`,'all clients rebuilt route');
      const loaded=await page.evalPage(`(()=>{
        const {state,course}=__FORZERO__.onlineRoom;
        return {code:state.route.code,layout:state.route.layout,mapRevision:course.mapRevision,eventId:course.id};
      })()`);
      assert.deepEqual(loaded,expected);
    }
    console.log('Four clients rebuilt',JSON.stringify(expected));
  }
  if(campus){
    for(const change of [{mapRevision:campus+'-0'},{routeLayout:'ffffffff'}]) {
      assert.equal(await roomCommand(guest,{action:'ready',ready:true,routeCode:originalRoute.code,
        mapRevision:originalRoute.mapRevision,routeLayout:originalRoute.layout,...change}),409);
    }
    assert.equal(await guest.evalPage('__FORZERO__.onlineRoom.state.players.find(p=>p.id===__FORZERO__.onlineRoom.id).ready'),false);
    console.log('PASS: incompatible campus revision and course fingerprint cannot ready the guest');
  }
  await guest.evalPage(`(()=>{
    const requestFrame=window.requestAnimationFrame;
    let latestFrame;
    window.qaFramePaused=false;
    window.requestAnimationFrame=callback=>{latestFrame=callback;window.qaFramePaused=true;return 0};
    window.qaResumeFrame=()=>{window.requestAnimationFrame=requestFrame;if(latestFrame) requestFrame(latestFrame)};
  })()`);
  try {
    await wait(guest,'globalThis.qaFramePaused===true','participant frame paused before changing course');
    await host.evalPage(`(()=>{
      const selector=__FORZERO__.ui.onlineLobbyCampus;
      selector.value='shunde';selector.dispatchEvent(new Event('change'));
    })()`);
    await wait(guest,"__FORZERO__.pendingCampus?.online?.route.id==='qingyun-lake'",'first cross-campus course pending');
    await wait(host,"__FORZERO__.onlineRoom.course?.id==='qingyun-lake' && !__FORZERO__.ui.onlineLobbyCourse.disabled",'host loaded first course');
    await host.evalPage(`(()=>{
      const selector=__FORZERO__.ui.onlineLobbyCourse;
      selector.value='shenbu-climb';selector.dispatchEvent(new Event('change'));
    })()`);
    await wait(guest,"__FORZERO__.onlineRoom.state.route.id==='shenbu-climb'",'newer course arrived during first load');
    assert.equal(await guest.evalPage('__FORZERO__.ui.onlineReady.disabled'),true);
    assert.equal(await roomCommand(guest,{action:'ready',ready:true,routeCode:originalRoute.code,routeLayout:originalRoute.layout}),409,
      'A stale ready request must not ready the player for a different route');
  } finally {
    await guest.evalPage('qaResumeFrame()');
  }
  await wait(guest,"__FORZERO__.onlineRoom.course?.id==='shenbu-climb' && __FORZERO__.race.event.id==='shenbu-climb'",'latest route applied without another config update');
  if (originalRoute.mapHash) {
    // After switching to a built-in course, a room no longer owns the previous
    // package. Use the actual host selector to send the authenticated map again.
    await host.evalPage(`(()=>{
      const selector=__FORZERO__.ui.onlineLobbyCampus;
      selector.value=${JSON.stringify(originalRoute.campus)};
      selector.dispatchEvent(new Event('change'));
    })()`);
    await wait(host,`__FORZERO__.onlineRoom.state.route.mapHash===${JSON.stringify(originalRoute.mapHash)} &&
      __FORZERO__.onlineRoom.course?.campus===${JSON.stringify(originalRoute.campus)} &&
      !__FORZERO__.ui.onlineLobbyCourse.disabled`, 'host restored the original map package');
  }
  assert.equal(await roomCommand(host,{action:'config',route:originalRoute}),200);
  for (const page of pages) {
    await wait(page, `__FORZERO__.onlineRoom.state.route.code===${JSON.stringify(originalRoute.code)} &&
      __FORZERO__.onlineRoom.course?.campus===${JSON.stringify(originalRoute.campus)} &&
      __FORZERO__.race.event.id===${JSON.stringify(originalRoute.id)}`, 'restore the original course');
  }
  console.log('PASS: overlapping cross-campus course changes converge and stale readiness is rejected');

  const skins = pages.map((_,i)=>lanRiderSkin(`lan-rider-qa-${i+1}`,i===3?'':`LAN QA Rider ${i+1}`));
  const skinHashes = skins.map(skinSpecHash);
  async function sendAppearance(page,spec) {
    const status = await page.evalPage(`(async()=>{
      const s=__FORZERO__.onlineRoom;
      const self=s.state.players.find(player=>player.id===s.id);
      const response=await fetch(s.url+'/command?id='+s.id,{method:'POST',headers:{
        'content-type':'application/json',authorization:'Bearer '+s.token},
        body:JSON.stringify({...self,action:'profile',skinId:${JSON.stringify(spec.id)},skinSpec:${JSON.stringify(spec)}})});
      return response.status;
    })()`);
    assert.equal(status,200);
  }
  const studio=['animal','human','robot','alien'].map((kind,i)=>normalizeSkinSpec({
    schemaVersion:2,id:'qss-room-'+i,base:{kind,species:'red-panda',outfit:'jacket'},
  }));
  assert.ok(studio.every(Boolean));
  for(const [i,page] of pages.entries())await sendAppearance(page,studio[i]);
  const studioHashes=studio.map(skinSpecHash);
  for(const page of pages)await wait(page,`${JSON.stringify(studioHashes)}.every(hash=>__FORZERO__.onlineRoom.remoteSkins.get(hash)?.schemaVersion===2)`,
    'four canonical QSS 2 skins');
  console.log('PASS: all four clients validated four distinct QSS 2 skins before switching to legacy skins');
  for(const [i,page] of pages.entries())await sendAppearance(page,skins[i]);
  for (const [index,page] of pages.entries()) {
    await wait(page,`${JSON.stringify(skinHashes)}.every(hash=>__FORZERO__.onlineRoom.remoteSkins.get(hash)?.model.parts.length===72)`,
      'four verified room skins');
    const roster = await page.evalPage('__FORZERO__.ui.onlinePlayers.textContent');
    const prefix = index%2 ? 'Skin: ' : '皮肤：';
    for (const spec of skins) assert.ok(roster.includes(prefix+(spec.label || spec.id)),roster);
  }

  console.log('[5/7] Interrupting one signaling stream and checking reconnection...');
  const reconnecting = pages[3];
  const acceptedBadHash = await reconnecting.evalPage(`(()=>{
    const room=__FORZERO__.onlineRoom, badHash='fnv1a-00000000';
    const players=room.state.players.map(player=>player.skinSpecHash===${JSON.stringify(skinHashes[0])}
      ? {...player,skinSpecHash:badHash,skinSpec:room.remoteSkins.get(player.skinSpecHash)} : player);
    room.events.dispatchEvent(new MessageEvent('room',{data:JSON.stringify({...room.state,players})}));
    return room.remoteSkins.has(badHash);
  })()`);
  assert.equal(acceptedBadHash,false,'The browser must reject a model whose advertised hash does not match');
  const reconnectId = await reconnecting.evalPage(`(()=>{
    const room=__FORZERO__.onlineRoom;
    room.events.addEventListener('room',event=>{
      const players=JSON.parse(event.data).players;
      globalThis.qaSkinReconnect={bytes:new TextEncoder().encode(event.data).length,
        models:players.filter(player=>player.skinSpec?.model.parts.length===72).length};
    },{once:true});
    return room.id;
  })()`);
  const stream = eventStreams.get(reconnectId);
  assert.ok(stream, 'participant event stream is missing');
  stream.destroy();
  await wait(host, `__FORZERO__.onlineRoom.state.players.find(p=>p.id===${JSON.stringify(reconnectId)})?.online===false`, 'participant offline', 20_000);
  await wait(reconnecting, `__FORZERO__.onlineRoom.id===${JSON.stringify(reconnectId)} && __FORZERO__.onlineRoom.events?.readyState===1`, 'participant event stream reconnect', 30_000);
  await wait(host, `__FORZERO__.onlineRoom.state.players.find(p=>p.id===${JSON.stringify(reconnectId)})?.online===true`, 'participant online', 30_000);
  await wait(reconnecting,'Boolean(globalThis.qaSkinReconnect)','full skin snapshot after reconnect');
  const reconnectedSkins = await reconnecting.evalPage('qaSkinReconnect');
  assert.equal(reconnectedSkins.models,4);
  assert.ok(reconnectedSkins.bytes>65_536);
  assert.equal(await reconnecting.evalPage(`__FORZERO__.onlineRoom.remoteSkins.has(${JSON.stringify(skinHashes[0])})`),true);
  console.log('PASS: interrupted event stream reconnected under the same player identity');
  console.log(`PASS: four browsers verified four 72-part skins and localized labels; reconnect delivered ${reconnectedSkins.bytes} SSE data bytes`);

  console.log('[6/7] Readying players and starting the race...');
  for (const page of pages) {
    await wait(page, '!__FORZERO__.ui.onlineReady.disabled', 'ready button');
    await page.evalPage('__FORZERO__.ui.onlineReady.click()');
    await wait(page, '__FORZERO__.onlineRoom.state.players.find(p=>p.id===__FORZERO__.onlineRoom.id)?.ready', 'ready update');
  }
  await wait(pages[0], '!__FORZERO__.ui.onlineStart.disabled', 'start button');
  await pages[0].evalPage('__FORZERO__.ui.onlineStart.click()');
  for (const page of pages) await wait(page, "__FORZERO__.onlineRoom.state.phase==='race' && __FORZERO__.onlineRoom.state.round", 'race start');
  const goAt = await pages[0].evalPage('__FORZERO__.onlineRoom.state.round.goAt');
  const original = await pages[0].evalPage('(()=>{const s=__FORZERO__.onlineRoom.state;return {route:s.route.code,weather:s.weather,matchId:s.matchId,roundId:s.round.id,poseNumber:s.round.poseNumber}})()');
  await delay(Math.max(0, goAt - Date.now() + 250));
  for (const page of pages) {
    await wait(page, "__FORZERO__.onlineRoom.startedRound===__FORZERO__.onlineRoom.state.round.id && [...__FORZERO__.onlineRoom.peers.values()].every(p=>Number.isFinite(p.samples.at(-1)?.progress))", 'receive race positions and progress', 60_000);
    await wait(page, "__FORZERO__.race.phase==='race' && __FORZERO__.race.elapsed>0", 'local BO1 timing, including the participant who selected Shadow Chase');
    const elapsed = await page.evalPage('__FORZERO__.race.elapsed');
    await wait(page, `__FORZERO__.race.elapsed>${elapsed}`, 'local BO1 timer advances');
  }
  assert.equal(await pages[2].evalPage('__FORZERO__.race.rideEnvironment.rideMode'),'advanced');
  console.log('PASS: all four players received position and progress from all three opponents');
  const hostId = await host.evalPage('__FORZERO__.onlineRoom.id');
  const guestId = await guest.evalPage('__FORZERO__.onlineRoom.id');
  const setGuestProgress = enabled => host.evalPage(`__FORZERO__.onlineRoom.state.players.find(p=>p.id===${JSON.stringify(guestId)}).raceProgress=${enabled}`);
  const guestSample = `__FORZERO__.onlineRoom.peers.get(${JSON.stringify(hostId)}).samples.at(-1)`;
  await setGuestProgress(false);
  try {
    await wait(guest,`${guestSample}?.progress===null`,'legacy peer still receives compatible poses');
  } finally {
    await setGuestProgress(true);
  }
  await wait(guest,`Number.isFinite(${guestSample}?.progress)`,'extended poses resume for supported peers');
  const rank = await pages[0].evalPage(`(()=>{
    const f=__FORZERO__, s=f.onlineRoom, course=s.course, anchor=f.race.routeAnchor;
    const peers=[...s.peers.values()], saved=peers.map(peer=>peer.samples);
    try {
      s.course={...course,path:{rows:[{p:[0,0,0],distance:0},{p:[0,0,100],distance:100}]}};
      f.race.routeAnchor=0;
      for (const [i,peer] of peers.entries()) {
        peer.samples=[{...saved[i].at(-1),position:[0,0,i===0?100:0],speed:0,progress:null,at:performance.now()}];
      }
      f.updateHud();
      return f.ui.onlineRank.textContent;
    } finally {
      s.course=course;
      f.race.routeAnchor=anchor;
      peers.forEach((peer,i)=>{peer.samples=saved[i]});
    }
  })()`);
  assert.match(rank,/第 2 \/ 4 名.*落后 100 米/,'The HUD projects remote world X/Z onto the course');
  const multiLapRank = await pages[0].evalPage(`(()=>{
    const f=__FORZERO__, s=f.onlineRoom, course=s.course, anchor=f.race.routeAnchor;
    const peers=[...s.peers.values()], saved=peers.map(peer=>peer.samples);
    try {
      const rows=Array.from({length:7},(_,i)=>({p:[0,0,(i%2)*100],distance:i*100}));
      s.course={...course,length:600,variant:{direction:'reverse',laps:3},path:{rows}};
      f.race.routeAnchor=10;
      for (const [i,peer] of peers.entries()) {
        peer.samples=[{...saved[i].at(-1),position:[0,0,10],speed:0,progress:i===0?210:0,at:performance.now()}];
      }
      f.updateHud();
      const shown=f.ui.onlineRank.textContent;
      f.race.routeAnchor=410;
      f.updateHud();
      const ahead=f.ui.onlineRank.textContent;
      peers[0].samples[0].progress=null;
      f.updateHud();
      return {shown,ahead,hidden:f.ui.onlineRank.hidden};
    } finally {
      s.course=course;
      f.race.routeAnchor=anchor;
      peers.forEach((peer,i)=>{peer.samples=saved[i]});
    }
  })()`);
  assert.match(multiLapRank.shown,/第 2 \/ 4 名.*落后 200 米/,'Identical positions on different laps must use validated progress');
  assert.match(multiLapRank.ahead,/第 1 \/ 4 名/);
  assert.equal(multiLapRank.hidden,true,'A legacy pose cannot determine a rank on overlapping laps');
  if (drive) {
    if(rush) {
      const samples=await Promise.all(pages.map(async page=>{
        await wait(page,"__FORZERO__.race.phase==='race'",'rush start');
        return page.evalPage(`(()=>{const f=__FORZERO__,t=f.race.raceTraffic,s=f.onlineRoom.state;
          return [s.traffic,t.mode,t.seed,s.round.deadline-s.round.goAt,t.vehicles.map(a=>[a.kind,a.start,a.offset,a.direction,a.via,a.action?.role,
              ...[0,13.75,76.5,183].map(clock=>f.trafficPosition(a,clock)?.point)])]})()`);
      }));
      assert.deepEqual(samples[0].slice(0,2),['rush','rush']);
      if(longRoute) assert.equal(samples[0][3],3600000);
      assert.ok(samples[0][4].length>0);
      assert.match(samples[0][2],/^dc1-/);
      if(['gdut','zzu','whut'].includes(campus)) assert.ok(samples[0][4].some(row=>row[5]==='pilot'));
      for(const sample of samples) assert.deepEqual(sample,samples[0]);
      console.log('PASS: matching rush traffic on all four clients',samples[0][4].length);
    }
    console.log('[7/7] Auto-driving four laps with accelerated fixed physics steps...');
    for (const page of pages) {
      await wait(page, "__FORZERO__.race.phase==='race'", 'actual race start');
      await page.evalPage(`(()=>{
        const f=__FORZERO__, race=f.race;
        let nearest=0,steps=0;const advance=race.advance,limit=Math.max(55000,Math.ceil(race.event.length/7+60)*110);
        window.qaLap=null;
        race.advance=function(dt,input){
          if(this.phase!=='race')return advance.call(this,dt,input);
          for(let j=0;j<60 && this.phase==='race' && steps<limit;j++,steps++){
            const rider=this.rider,event=this.event,rows=event.path.rows,p=rider.position;
            let error=Infinity;
            for(let k=Math.max(0,nearest-7);k<Math.min(rows.length,nearest+76);k++){
              const q=rows[k].p,d=(p[0]-q[0])**2+(p[2]-q[2])**2;if(d<error){error=d;nearest=k;}
            }
            const distance=rows[nearest].distance;
            const target=f.along(event.path,Math.min(event.length,distance+f.clamp(1.7+rider.speed*.29,1.85,5.8)));
            const turn=Math.atan2(target[2]-p[2],target[0]-p[0])-rider.heading-rider.yawRate*.085;
            const angle=Math.atan2(Math.sin(turn),Math.cos(turn));
            let goal=Math.min(10.8,f.plannedSpeed(event,distance+.65)*1.04);
            if(Math.abs(angle)>.38)goal=Math.min(goal,7.9);if(Math.abs(angle)>.75)goal=Math.min(goal,5.4);
            advance.call(this,1/110,{gas:rider.speed<goal-.06,brake:rider.speed>goal+.32,left:angle<-.025,right:angle>.025,sprint:false});
          }
          if(this.phase==='done'||steps>=limit){window.qaLap={phase:this.phase,steps,elapsed:this.elapsed,
            gates:this.event.gates.length,splits:Array.from(this.splits),rejoined:Number.isFinite(this.lastRejoin)};delete this.advance;}
        };
      })()`);
    }
    for (const page of pages) {
      await wait(page, 'Boolean(window.qaLap)', 'accelerated lap', 180_000);
      const lap = await page.evalPage('window.qaLap');
      assert.equal(lap.phase, 'done', JSON.stringify(lap));
      assert.equal(lap.splits.length, lap.gates, JSON.stringify(lap));
      assert.ok(lap.splits.every((time, index) => index === 0 || time > lap.splits[index - 1]));
      assert.equal(lap.rejoined, false, JSON.stringify(lap));
      console.log('Driven lap:', JSON.stringify(lap));
    }
  } else {
    console.log('[7/7] Submitting simulated finish times and checking ranking...');
    for (let i = 0; i < pages.length; i++) {
      const result = await pages[i].evalPage(`(async()=>{const s=__FORZERO__.onlineRoom;const r=await fetch(s.url+'/command?id='+s.id,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+s.token},body:JSON.stringify({action:'finish',round:s.state.round.number,roundId:s.state.round.id,ms:${35000 + i * 1000}})});return {ok:r.ok,status:r.status}})()`);
      assert.equal(result.ok, true, `simulated finish ${i}: HTTP ${result.status}`);
    }
  }
  for (const page of pages) await wait(page, "__FORZERO__.onlineRoom.state.phase==='done'", 'race settlement', 180_000);
  const standing = await pages[0].evalPage('__FORZERO__.onlineRoom.state.standing.map(p=>({id:p.id,finishes:p.finishes,points:p.points}))');
  assert.equal(standing.length, 4);
  assert.ok(standing.every(p => p.finishes === 1));
  if (!drive) assert.deepEqual(standing.map(p => p.points), [4, 3, 2, 1]);
  console.log(drive ? 'PASS: four accelerated driven laps and room settlement' : 'PASS: four simulated finish submissions and ranking');
  if (drive) {
    await pages[0].evalPage("__FORZERO__.ui.onlineRounds.querySelector('button').click()");
    await wait(pages[0],"!__FORZERO__.ui.mapScreen.hidden && !__FORZERO__.ui.mapReplay.hidden",'open finished local round replay');
    await pages[0].evalPage('__FORZERO__.ui.mapReturn.click(); __FORZERO__.ui.onlineButton.click()');
  }

  const weather = original.weather==='rain' ? 'day' : 'rain';
  await pages[0].evalPage(`(()=>{const select=__FORZERO__.ui.onlineWeather;select.value=${JSON.stringify(weather)};select.dispatchEvent(new Event('change'))})()`);
  for (const page of pages) {
    await wait(page, `__FORZERO__.onlineRoom.state.phase==='lobby' && __FORZERO__.onlineRoom.state.weather===${JSON.stringify(weather)}`, 'BO1 rematch lobby');
  }
  assert.equal(await roomCommand(host,{action:'config',tuningSeconds:3,collision:true,traffic:'off',rideModeRule:'pro'}),200);
  for (const page of pages) {
    await wait(page, '__FORZERO__.onlineRoom.state.tuningSeconds===3 && __FORZERO__.onlineRoom.state.collision', 'rematch rules');
    await wait(page, '!__FORZERO__.ui.onlineReady.disabled', 'rematch ready button');
    await page.evalPage('__FORZERO__.ui.onlineReady.click()');
    await wait(page, '__FORZERO__.onlineRoom.state.players.find(p=>p.id===__FORZERO__.onlineRoom.id)?.ready', 'rematch ready update');
  }
  await wait(pages[0], '!__FORZERO__.ui.onlineStart.disabled', 'rematch start button');
  await pages[0].evalPage('__FORZERO__.ui.onlineStart.click()');
  await wait(host,"__FORZERO__.onlineRoom.state.phase==='tuning' && !__FORZERO__.ui.settingsTuneBar.hidden",'timed tuning opened');
  for (const page of pages) {
    await wait(page, "__FORZERO__.onlineRoom.state.phase==='race' && __FORZERO__.race.phase==='race' && __FORZERO__.onlineRoom.startedRound===__FORZERO__.onlineRoom.state.round.id && [...__FORZERO__.onlineRoom.peers.values()].every(p=>p.samples.at(-1)?.round===__FORZERO__.onlineRoom.startedRound)", 'same-course BO1 rematch');
    const rematch = await page.evalPage('(()=>{const s=__FORZERO__.onlineRoom.state;return {route:s.route.code,matchId:s.matchId,round:s.round}})()');
    assert.equal(rematch.route,original.route);
    assert.equal(await page.evalPage('__FORZERO__.race.rideEnvironment.rideMode'),'pro');
    assert.equal(rematch.round.number,1);
    assert.notEqual(rematch.matchId,original.matchId);
    assert.notEqual(rematch.round.id,original.roundId);
    assert.notEqual(rematch.round.poseNumber,original.poseNumber);
    assert.ok(Object.values(rematch.round.builds).every(build=>build.usedStock&&Object.values(build.parts).every(part=>part==='stock')));
    assert.ok(await page.evalPage("!__FORZERO__.ui.settingsDialog.open && __FORZERO__.race.rider.bike.gears==='stock'"));
  }
  console.log('PASS: tuning expired with four garages open, equipped this round’s stock parts and started together');

  const originPose=await host.evalPage('(()=>{const r=__FORZERO__.race.rider;r.speed=4;return {p:r.position,h:r.heading}})()');
  await wait(host,`(()=>{
    const [x,,z]=__FORZERO__.race.rider.position;
    const [sx,,sz]=${JSON.stringify(originPose.p)};
    return Math.hypot(x-sx,z-sz)>2.2;
  })()`,'leave the shared starting position with collision enabled',10_000);
  assert.equal(await host.evalPage('__FORZERO__.race.rider.collisionCount??0'),0);
  await Promise.all(pages.map(page=>page.evalPage('__FORZERO__.race.paused=true')));
  for (const [index,page] of pages.entries()) {
    const offset=[0,3.2,-10,-16][index];
    await page.evalPage(`(()=>{
      const g=__FORZERO__, {p,h}=${JSON.stringify(originPose)};
      const position=g.race.worldQuery.onCampusGround([p[0]+Math.cos(h)*${offset},p[1],p[2]+Math.sin(h)*${offset}]);
      Object.assign(g.race.rider,{position,heading:h,speed:0,terrainContact:null,collisionCount:0});
      globalThis.qaContactPackets=0;
      for (const peer of g.onlineRoom.peers.values()) {
        peer.contactChannel.addEventListener('message',()=>{globalThis.qaContactPackets++});
      }
    })()`);
  }
  // Wait for fresh stationary poses on both sides before resuming physics.
  for (const [page,otherId] of [[host,guestId],[guest,hostId]]) {
    await wait(page,`(()=>{
      const g=__FORZERO__, [x,,z]=g.race.rider.position;
      const samples=g.onlineRoom.peers.get(${JSON.stringify(otherId)}).samples.slice(-3);
      return samples.length===3 && samples.every(({position:[px,,pz],speed})=>
        Math.abs(Math.hypot(px-x,pz-z)-3.2)<.1 && Math.abs(speed)<.05);
    })()`,'separate real rider poses before contact',15_000);
  }
  await Promise.all(pages.map(page=>page.evalPage(`(()=>{
    const {race}=__FORZERO__;
    Object.assign(race.rider,{speed:0,collisionCount:0,contactDrift:null,riderContactUntil:null});
    globalThis.qaContactPackets=0;
  })()`)));
  // Use the same fixed-step driver as the course tests. Keep automatic
  // advancement paused until both ends have observed this single impact.
  // A slow host draw can otherwise outlive the received pose's validity.
  await host.evalPage(`(async()=>{
    const {race,onlineRoom}=__FORZERO__;
    const peer=onlineRoom.peers.get(${JSON.stringify(guestId)});
    const before=peer.samples.at(-1);
    const deadline=performance.now()+10000;
    while(peer.samples.at(-1)===before) {
      if(performance.now()>deadline)throw Error('Missing fresh guest pose for contact');
      await new Promise(resolve=>setTimeout(resolve,10));
    }
    race.rider.speed=7;
    for(let i=0;i<48;i++)race.step({gas:false,brake:false,left:false,right:false,sprint:false});
  })()`);
  await Promise.all([
    wait(host,'__FORZERO__.race.rider.collisionCount===1 && __FORZERO__.race.rider.speed<6','trailing rider receives recoil',10_000),
    wait(guest,'__FORZERO__.race.rider.collisionCount===1 && __FORZERO__.race.rider.speed>0.5','leading rider receives momentum',10_000),
  ]);
  const contactPackets=await Promise.all([host,guest].map(page=>page.evalPage('qaContactPackets')));
  assert.ok(contactPackets.some(count=>count>0),'A rider impulse crossed the reliable peer channel');
  assert.ok(contactPackets[1]>0,'The leading rider must receive the host impact');
  await Promise.all(pages.map(page=>page.evalPage('__FORZERO__.race.paused=false')));
  console.log('PASS: riders separated at launch, then one impact slowed the trailing rider and moved the leading rider over WebRTC');
  const staleFinish = await pages[0].evalPage(`(async()=>{const s=__FORZERO__.onlineRoom;const r=await fetch(s.url+'/command?id='+s.id,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+s.token},body:JSON.stringify({action:'finish',round:1,roundId:${JSON.stringify(original.roundId)},ms:35000})});return r.ok})()`);
  assert.equal(staleFinish,false,'A delayed finish for round 1 must not settle the next match');
  console.log('PASS: same-course BO1 rematch restarted every browser and rejected a previous finish');

  for (const page of pages) await page.evalPage('globalThis.qaDepartedSkinCache=__FORZERO__.onlineRoom.remoteSkins');
  await guest.evalPage('__FORZERO__.ui.onlineLeave.click()');
  await wait(host,`!__FORZERO__.onlineRoom.remoteSkins.has(${JSON.stringify(skinHashes[1])}) &&
    __FORZERO__.onlineRoom.remoteSkins.size===3`,'remaining host prunes the departed rider skin');
  await Promise.all([host,...pages.slice(2)].map(page=>page.evalPage('__FORZERO__.ui.onlineLeave.click()')));
  await wait(host, '!__FORZERO__.onlineRoom', 'host left the rematch');
  await wait(guest, '!__FORZERO__.onlineRoom', 'guest left the rematch');
  await wait(pages[2], '!__FORZERO__.onlineRoom && __FORZERO__.race.phase===\'free\'', 'night rider left the rematch');
  for (const page of pages) assert.equal(await page.evalPage('qaDepartedSkinCache.size'),0);
  console.log('PASS: leaving pruned the departed model for peers and cleared all four room caches');
  assert.equal(await pages[2].evalPage('__FORZERO__.race.bike.gears'), 'short', 'Room tuning replaced the original personal build');
  assert.equal(await pages[2].evalPage('__FORZERO__.preferences.rideMode'),'advanced','Host rule changed the driver preference');
  await host.evalPage(`(()=>{
    const u=__FORZERO__.ui;
    u.onlineButton.click();
    u.onlineFormat.value='chase';
    u.onlineTuningTime.value='0';
    u.onlineCreate.click();
  })()`);
  await wait(host, "__FORZERO__.onlineRoom?.state.format==='chase' && __FORZERO__.onlineRoom.clockReady", 'create chase room');
  if(campus) assert.equal(await host.evalPage('__FORZERO__.onlineRoom.state.route.campus'),campus);
  const chaseCode = await host.evalPage('__FORZERO__.onlineRoom.state.code');
  await guest.evalPage(`(()=>{
    const u=__FORZERO__.ui;
    u.onlineButton.click();
    u.onlineCodeInput.value=${JSON.stringify(chaseCode)};
    u.onlineJoinForm.requestSubmit();
  })()`);
  for (const page of [host, guest]) {
    await wait(page, "__FORZERO__.onlineRoom?.state.format==='chase' && !__FORZERO__.ui.onlineReady.disabled", 'chase ready button');
    await page.evalPage('__FORZERO__.ui.onlineReady.click()');
    await wait(page, '__FORZERO__.onlineRoom.state.players.find(p=>p.id===__FORZERO__.onlineRoom.id)?.ready', 'chase readiness');
  }
  await wait(host, '!__FORZERO__.ui.onlineStart.disabled', 'start chase');
  await host.evalPage('__FORZERO__.ui.onlineStart.click()');
  await Promise.all([host,guest].map(page=>wait(page,`(()=>{
    const {onlineRoom,ui}=__FORZERO__;
    return onlineRoom.state.phase==='race' && onlineRoom.state.round?.chase?.hunterId &&
      !ui.activityHud.hidden && ui.activityHud.dataset.mode==='online-chase' &&
      ui.timing.hidden && ui.next.hidden && ui.routeWarning.hidden;
  })()`,'online chase activity replaces the timing panel',20_000)));
  for (const [page, hunter, runner] of [[host, '捉人者', '逃跑者'], [guest, 'Hunter', 'Runner']]) {
    const [isHunter, title] = await page.evalPage(`(() => {
      const {onlineRoom, ui} = __FORZERO__;
      return [onlineRoom.state.round.chase.hunterId === onlineRoom.id, ui.activityTitle.textContent];
    })()`);
    assert.equal(title, isHunter ? hunter : runner, 'Countdown shows the assigned role in the selected language');
  }
  const chaseMatchId = await host.evalPage('__FORZERO__.onlineRoom.state.matchId');
  for (let number=1;number<=3;number++) {
    if (number>1) {
      for (const page of [host,guest]) {
        await wait(page,'!__FORZERO__.ui.onlineReady.disabled','next chase round ready');
        await page.evalPage('__FORZERO__.ui.onlineReady.click()');
      }
      await wait(host,'!__FORZERO__.ui.onlineStart.disabled','start the next chase round');
      await host.evalPage('__FORZERO__.ui.onlineStart.click()');
      await Promise.all([host,guest].map(page=>wait(page,`__FORZERO__.onlineRoom.state.round?.number===${number} &&
        __FORZERO__.onlineRoom.state.phase==='race'`,'new chase round')));
    }
    const hunter = await host.evalPage('__FORZERO__.onlineRoom.state.round.chase.hunterId===__FORZERO__.onlineRoom.id') ? host : guest;
    await wait(hunter,`(() => {
      const s=__FORZERO__.onlineRoom;
      return s.state.phase!=='race' || performance.now()+s.serverOffset>=s.state.round.goAt+s.state.round.chase.headStartMs;
    })()`,'chase head start ends');
    const tagged = await hunter.evalPage(`(async()=>{
      const s=__FORZERO__.onlineRoom, round=s.state.round;
      if (s.state.phase!=='race') return true;
      const response=await fetch(s.url+'/command?id='+s.id,{
        method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+s.token},
        body:JSON.stringify({action:'tag',round:round.number,roundId:round.id,targetId:s.state.players.find(p=>p.id!==s.id).id})
      });
      return response.ok || s.state.phase!=='race';
    })()`);
    assert.equal(tagged,true);
    await Promise.all([host,guest].map(page=>wait(page,`__FORZERO__.onlineRoom.state.history.length===${number}`,'chase round is settled')));
  }
  const chaseArchive = `__FORZERO__.getDistrictReplayRecord(${JSON.stringify(chaseMatchId)})`;
  for (const page of [host,guest]) await wait(page,`${chaseArchive}?.segments.every(seg=>seg.tracks.length===2)`,'both riders share chase tracks after settlement');
  assert.deepEqual(await host.evalPage(`${chaseArchive}.segments.map(seg=>seg.markers.map(marker=>marker.type))`),[['catch'],['catch'],['catch']]);
  await host.evalPage("document.getElementById('onlineCurrentReplay').click()");
  await wait(host,'!__FORZERO__.ui.mapScreen.hidden && !__FORZERO__.ui.mapReplay.hidden','open current chase replay');
  await host.evalPage('__FORZERO__.ui.mapReturn.click(); __FORZERO__.ui.onlineButton.click()');
  await host.evalPage("[...__FORZERO__.ui.onlineRounds.querySelectorAll('button')].find(btn=>btn.textContent==='抓捕瞬间').click()");
  await wait(host,`Number(__FORZERO__.ui.replayDetail.dataset.timeMs)===${chaseArchive}.segments[0].markers[0].tMs`,'seek to the exact chase capture time');
  await host.evalPage('__FORZERO__.ui.mapReturn.click(); __FORZERO__.ui.onlineButton.click()');
  console.log('PASS: three 1-vs-N rounds exchange tracks, open the match directly, and seek to capture timestamps.');
  await Promise.all([host,guest].map(async page=>{
    await page.evalPage('__FORZERO__.ui.onlineLeave.click()');
    await wait(page,`(()=>{
      const {onlineRoom,race,ui}=__FORZERO__;
      return !onlineRoom && race.phase==='free' && ui.activityHud.hidden && ui.timing.hidden && ui.callout.hidden;
    })()`,'leaving chase clears the previous HUD',20_000);
  }));
  console.log('PASS: the online chase round shows its localized activity and clears it on leaving');

  async function connectDistrictRoom() {
    await host.evalPage(`(()=>{
      const u=__FORZERO__.ui;
      if (!u.onlineDialog.open) u.onlineButton.click();
      u.onlineFormat.value=${JSON.stringify(districtChaseRules.format)};
      u.onlineFormat.dispatchEvent(new Event('change'));
      u.onlineDistrictScene.value=${JSON.stringify(selectedDistrict.sceneId)};
      u.onlineDistrictScene.dispatchEvent(new Event('change'));u.onlineCreate.click();
    })()`);
    await wait(host, `__FORZERO__.onlineRoom?.state.format===${JSON.stringify(districtChaseRules.format)} && __FORZERO__.onlineRoom.clockReady`, 'create district room');
    const roomCode = await host.evalPage('__FORZERO__.onlineRoom.state.code');
    await guest.evalPage(`(()=>{
      const u=__FORZERO__.ui;
      if (!u.onlineDialog.open) u.onlineButton.click();
      u.onlineCodeInput.value=${JSON.stringify(roomCode)};u.onlineJoinForm.requestSubmit();
    })()`);
  }
  for (const page of [host,guest]) {
    await page.evalPage(`(() => {
      const send=RTCDataChannel.prototype.send;
      globalThis.qaDistrictPackets=[];
      RTCDataChannel.prototype.send=function(packet) {
        if (this.label===${JSON.stringify(districtReplayRules.channel)} && typeof packet==='string') {
          const message=JSON.parse(packet);
          const {type,matchId,roundId}=message;
          qaDistrictPackets.push({type,matchId,roundId});
          const fault=globalThis.qaDistrictReplayFault;
          if (type==='round' && matchId===fault?.matchId) {
            if (fault.kind==='held') {
              fault.heldRounds.push(roundId);
              return;
            }
            if (roundId===fault.roundId) {
              const {open,samples}=message.track;
              const offset=open&&open.serverNow-(open.before+open.after)/2;
              if (!Number.isFinite(offset)) throw Error('Missing real sender clock at the gap injection');
              const start=fault.goAt-offset;
              const delta=offset-fault.firstGoAt;
              message.track.samples=samples.filter(([local])=>local<=start+5000||local>=start+8000);
              fault.expectedGap=[
                message.track.samples.findLast(([local])=>local<=start+5000)[0]+delta,
                message.track.samples.find(([local])=>local>=start+8000)[0]+delta,
              ];
              packet=JSON.stringify(message);
            }
          }
        }
        return send.call(this,packet);
      };
    })()`);
  }
  await connectDistrictRoom();

  async function startDistrictRound(number) {
    for (const page of [host,guest]) {
      await wait(page, `__FORZERO__.activeCampus==='${selectedDistrict.mapId}' && __FORZERO__.onlineRoom.state.districtScene?.sceneId==='${selectedDistrict.sceneId}' && !__FORZERO__.ui.onlineReady.disabled`, 'district ready on '+selectedDistrict.mapId);
      await page.evalPage('__FORZERO__.ui.onlineReady.click()');
      await wait(page, '__FORZERO__.onlineRoom.state.players.find(p=>p.id===__FORZERO__.onlineRoom.id)?.ready', 'district ready confirmed');
    }
    await wait(host, '!__FORZERO__.ui.onlineStart.disabled', 'district start');
    await host.evalPage('__FORZERO__.ui.onlineStart.click()');
    await Promise.all([host,guest].map(page=>wait(page,`(()=>{const s=__FORZERO__.onlineRoom;return s.state.phase==='race'&&s.state.round.number===${number}&&s.startedRound===s.state.round.id})()`, 'district countdown',20_000)));
  }
  const serverNow = 'performance.now()+__FORZERO__.onlineRoom.serverOffset';
  const districtGoAt = '__FORZERO__.onlineRoom.state.round.goAt';
  const putRider = (page,x,z) => page.evalPage(`Object.assign(__FORZERO__.race.rider,{position:[${x},.041,${z}],speed:0})`);
  // Due north of the London grid is a solid facade. Follow Torrington Place
  // for the same starting separation. Old district fixtures keep their axis.
  const runnerLead=campus==='bloomsbury'
    ? [districtStart.x+44*Math.cos(districtStart.heading),districtStart.z+44*Math.sin(districtStart.heading)]
    : [districtStart.x,districtStart.z-44];

  if (districtClock) {
    for (const [index,page] of [host,guest].entries()) {
      await page.evalPage(`(() => {
        const fetchOnline=window.fetch.bind(window);
        const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
        const outbound=${JSON.stringify(index ? [18,37,28] : [5,12,30])};
        const inbound=${JSON.stringify(index ? [2,12,4] : [1,3,7])};
        let probe=0;
        globalThis.qaDistrictClock=[];
        window.fetch=async (input,options)=>{
          if (!String(input).endsWith('/online/time')) return fetchOnline(input,options);
          const index=probe++%3;
          await delay(outbound[index]);
          const before=performance.now();
          const response=await fetchOnline(input,options);
          const after=performance.now();
          const {now}=await response.clone().json();
          qaDistrictClock.push({serverNow:now,before,after});
          await delay(inbound[index]);
          return response;
        };
      })()`);
    }
  }
  await startDistrictRound(1);
  const recordedMatchId = await host.evalPage('__FORZERO__.onlineRoom.state.matchId');
  assert.equal(await host.evalPage('__FORZERO__.onlineRoom.state.round.chase.hunterId===__FORZERO__.onlineRoom.id'),true);
  assert.match(await guest.evalPage('__FORZERO__.ui.activityTitle.textContent'),/^District Chase/);
  await putRider(guest,...runnerLead);
  await wait(host,`${serverNow}>=${districtGoAt}+${districtChaseRules.headStartMs}`, 'first hunter unlocks');
  const [trigger,,,eastExit] = selectedDistrict.zones;
  await putRider(guest,trigger.x,trigger.z);
  await wait(host,`__FORZERO__.onlineRoom.state.round.chase.trigger?.id===${JSON.stringify(trigger.id)}`, 'district trigger reached');
  await wait(host,`__FORZERO__.ui.activityDetail.textContent.includes(${JSON.stringify(trigger.name)})`,'one-time trigger clue',4000);
  if (!networkOnly) {
    await host.evalPage(`(()=>{
      const ctx=__FORZERO__.ui.miniMap.getContext('2d');
      const {drawImage,rotate,fillText}=ctx;
      ctx.drawImage=function(...args){globalThis.qaDistrictMap={rotations:0,labels:[]};return drawImage.apply(this,args)};
      ctx.rotate=function(...args){qaDistrictMap.rotations++;return rotate.apply(this,args)};
      ctx.fillText=function(label,...args){qaDistrictMap.labels.push(label);return fillText.call(this,label,...args)};
    })()`);
    await wait(host,"globalThis.qaDistrictMap?.labels.join('')==='12AB' && qaDistrictMap.rotations===1",'public district markers and only the local rider');
  }
  await host.evalPage('__FORZERO__.ui.miniButton.click()');
  assert.equal(await host.evalPage('!__FORZERO__.ui.mapScreen.hidden && __FORZERO__.ui.mapZoom.hidden && __FORZERO__.ui.stationList.hidden'),true);
  await host.evalPage('__FORZERO__.ui.mapReturn.click()');
  await wait(host,`!__FORZERO__.ui.activityDetail.textContent.includes(${JSON.stringify(trigger.name)})`,'clue expires',6000);
  await putRider(guest,eastExit.x,eastExit.z);
  await wait(host,"__FORZERO__.onlineRoom.state.phase==='between' && __FORZERO__.onlineRoom.state.history[0].chase.exit.id==='B'", 'runner escapes from east exit');
  for (const page of [host,guest]) {
    assert.equal(await page.evalPage(`__FORZERO__.getDistrictReplayRecord(${JSON.stringify(recordedMatchId)})`),null,'Round one stays private while the room changes sides');
  }

  await startDistrictRound(2);
  assert.equal(await guest.evalPage('__FORZERO__.onlineRoom.state.round.chase.hunterId===__FORZERO__.onlineRoom.id'),true);
  await putRider(host,districtStart.x,districtStart.z-14);
  if (districtClock) {
    await wait(guest,`${serverNow}>=${districtGoAt}+800`,'collect initial samples before freezing one browser');
    await guest.evalPage(`(() => {
      const resumeAt=performance.now()+650;
      while (performance.now()<resumeAt) {}
    })()`);
  }
  await wait(guest,`${serverNow}>=${districtGoAt}+${districtChaseRules.headStartMs}`, 'roles swap and hunter unlocks');
  assert.equal(await guest.evalPage('__FORZERO__.ui.onlineTag0.hidden'),true);
  await putRider(guest,districtStart.x,districtStart.z-11);
  await wait(host,"__FORZERO__.onlineRoom.state.phase==='done' && __FORZERO__.onlineRoom.state.history[1].chase.settledReason==='caught'", 'continuous district lock at three meters');
  assert.equal(await guest.evalPage('__FORZERO__.onlineRoom.state.winners.includes(__FORZERO__.onlineRoom.id)'),true);
  const recorded = `__FORZERO__.getDistrictReplayRecord(${JSON.stringify(recordedMatchId)})`;
  for (const page of [host,guest]) {
    await wait(page,`${recorded}?.segments.length===2 && ${recorded}.segments.every(segment=>segment.tracks.length===2)`,'both District Replay tracks after terminal result');
    const observation = await page.evalPage(`${recorded}.segments.map(s=>({
      markers:s.markers.map(m=>m.type), alignment:s.overlayIssue,
      samples:s.tracks.map(t=>t.samples.length), errors:s.tracks.map(t=>t.timing.errorMs), reasons:s.tracks.map(t=>t.timing.reason)
    }))`);
    assert.deepEqual(observation.map(round=>round.markers),[['trigger','escape'],['catch']]);
    console.log('District replay browser clock and sample evidence:',JSON.stringify(observation));
  }
  await host.evalPage("[...__FORZERO__.ui.onlineRounds.querySelectorAll('button')].find(btn=>btn.textContent==='抓捕瞬间').click()");
  await wait(host,`Number(__FORZERO__.ui.replayDetail.dataset.timeMs)===${recorded}.segments[1].markers[0].tMs`,'district capture opens exactly on round two');
  await host.evalPage('__FORZERO__.ui.mapReturn.click(); __FORZERO__.ui.onlineButton.click()');
  if (districtClock) {
    const basis = await host.evalPage(`(() => {
      const state=__FORZERO__.onlineRoom.state;
      const record=${recorded};
      const first=state.history[0];
      return {
        firstGoAt:first.goAt, roundClock:first.chase.events[0].ms, trigger:record.segments[0].markers[0].tMs,
        rounds:record.segments.map(segment=>({issue:segment.overlayIssue,tracks:segment.tracks.map(track=>({
          id:track.participantId,basis:track.timeBasis,timing:track.timing
        }))})),
      };
    })()`);
    assert.equal(basis.trigger,basis.roundClock,'Replay marker retains server-relative time');
    assert.equal(basis.rounds[0].issue,null,'Asymmetric latency and jitter remain inside the first-round tolerance');
    const measured=await Promise.all([host,guest].map(async page=>{
      const id=await page.evalPage('__FORZERO__.onlineRoom.id');
      const track=basis.rounds[0].tracks.find(item=>item.id===id);
      assert.equal(track.basis,'match');
      return page.evalPage(`(() => {
        const actual=${JSON.stringify(track.timing)};
        const reference=window.qaDistrictClock.find(probe=>probe.serverNow===actual.open.serverNow &&
          probe.before>=actual.open.before && probe.after<=actual.open.after);
        if (!reference) throw Error('Independent transport sample not found');
        const eventAt=${basis.firstGoAt + basis.trigger};
        const localEvent=eventAt-(reference.serverNow-(reference.before+reference.after)/2);
        return localEvent+actual.offset-${basis.firstGoAt};
      })()`);
    }));
    const deviations=[Math.abs(measured[0]-basis.trigger),Math.abs(measured[1]-basis.trigger),Math.abs(measured[0]-measured[1])];
    assert.ok(deviations.every(ms=>ms<=100),'Both tracks and server event align within 100 ms under injected delays: '+JSON.stringify(deviations));
    assert.equal(basis.rounds[1].issue,'clock-not-aligned');
    assert.ok(basis.rounds[1].tracks.some(track=>track.basis==='local' && track.timing.reason==='clock-interrupted'));
    assert.ok(basis.rounds[1].tracks.some(track=>track.basis==='match'));
    console.log('Injected clock latency/jitter and main-thread suspension passed. Host-to-event, guest-to-event and peer-to-peer deviations (ms):',deviations);
  }
  const outcome = `(() => {
    const state=__FORZERO__.onlineRoom.state;
    return {
      winners:state.winners, standing:state.standing.map(({id,wins,points})=>({id,wins,points})),
      rounds:state.history.map(({chase,results})=>({
        hunter:chase.hunterId, reason:chase.settledReason,
        events:chase.events.map(({type,actorId,zoneId})=>({type,actorId,zoneId})),
        winners:results.filter(row=>row.won).map(row=>row.id),
      })),
    };
  })()`;
  const recordedOutcome = await host.evalPage(outcome);
  async function reopenDistrict() {
    await host.evalPage('__FORZERO__.ui.onlineStart.click()');
    await Promise.all([host,guest].map(page=>wait(page,
      "__FORZERO__.onlineRoom.state.phase==='lobby' && __FORZERO__.onlineRoom.state.history.length===0",'district rematch')));
  }
  async function setDistrictRecording(enabled) {
    for (const page of [host,guest]) assert.equal(await page.evalPage(`(() => {
      const toggle=document.getElementById('districtReplayRecording');
      if (toggle.checked!==${enabled}) toggle.click();
      return toggle.checked;
    })()`),enabled,'District recording setting can change before a match');
  }
  await reopenDistrict();
  assert.equal(await guest.evalPage(`${recorded}.segments.length`),2,'Previous replay remains available after reopening');

  await setDistrictRecording(false);
  await startDistrictRound(1);
  const unrecorded = await host.evalPage('__FORZERO__.onlineRoom.state.matchId');
  await putRider(guest,...runnerLead);
  await wait(host,`${serverNow}>=${districtGoAt}+${districtChaseRules.headStartMs}`,'first hunter unlocks without recording');
  await putRider(guest,trigger.x,trigger.z);
  await wait(host,`__FORZERO__.onlineRoom.state.round.chase.trigger?.id===${JSON.stringify(trigger.id)}`,'district trigger without recording');
  await wait(host,`__FORZERO__.ui.activityDetail.textContent.includes(${JSON.stringify(trigger.name)})`,'clue appears without recording',4000);
  await wait(host,`!__FORZERO__.ui.activityDetail.textContent.includes(${JSON.stringify(trigger.name)})`,'clue expires without recording',6000);
  await putRider(guest,eastExit.x,eastExit.z);
  await wait(host,"__FORZERO__.onlineRoom.state.phase==='between' && __FORZERO__.onlineRoom.state.history[0].chase.exit.id==='B'",'escape without recording');
  await startDistrictRound(2);
  await putRider(host,districtStart.x,districtStart.z-14);
  await wait(guest,`${serverNow}>=${districtGoAt}+${districtChaseRules.headStartMs}`,'swapped roles unlock without recording');
  await putRider(guest,districtStart.x,districtStart.z-11);
  await Promise.all([host,guest].map(page=>wait(page,"__FORZERO__.onlineRoom.state.phase==='done'",'both rounds finish without recording')));
  assert.deepEqual(await host.evalPage(outcome),recordedOutcome,'Recording changes neither authoritative events nor standings');
  assert.deepEqual(await guest.evalPage(outcome),recordedOutcome);
  for (const page of [host,guest]) {
    const optionalRecord = `__FORZERO__.getDistrictReplayRecord(${JSON.stringify(unrecorded)})`;
    await wait(page,`${optionalRecord}?.segments.length===2 && ${optionalRecord}.segments.every(segment=>
      !segment.tracks.length && segment.missingTracks.every(track=>track.reason==='recording-disabled'))`,
    'Both players retain their confirmed results without exchanging tracks');
  }
  await reopenDistrict();
  await setDistrictRecording(true);
  async function settleFirstDistrictRound() {
    await putRider(guest,...runnerLead);
    await wait(host,`${serverNow}>=${districtGoAt}+${districtChaseRules.headStartMs}`,'district first-round head start');
    await putRider(guest,trigger.x,trigger.z);
    await wait(host,`__FORZERO__.onlineRoom.state.round.chase.trigger?.id===${JSON.stringify(trigger.id)}`, 'district first-round trigger');
    await putRider(guest,eastExit.x,eastExit.z);
    await Promise.all([host,guest].map(page=>wait(page,
      "__FORZERO__.onlineRoom.state.phase==='between' && __FORZERO__.onlineRoom.state.history[0].chase.exit.id==='B'",
      'district first-round escape')));
  }

  function districtReplay(matchId) {
    return `__FORZERO__.getDistrictReplayRecord(${JSON.stringify(matchId)})`;
  }

  async function openDistrictReplay(page, matchId) {
    await page.evalPage(`(() => {
      const {ui}=__FORZERO__;
      if (!ui.onlineDialog.open) ui.onlineButton.click();
      document.getElementById('districtReplayList').value=${JSON.stringify(matchId)};
      document.getElementById('districtReplayOpen').click();
    })()`);
  }

  for (const departure of ['first round','between rounds','second round']) {
    if (departure!=='first round') await connectDistrictRoom();
    await startDistrictRound(1);
    const matchId = await host.evalPage('__FORZERO__.onlineRoom.state.matchId');
    const archived = districtReplay(matchId);
    const riders = await Promise.all([host,guest].map(page=>page.evalPage('__FORZERO__.onlineRoom.id')));
    if (departure!=='first round') {
      await settleFirstDistrictRound();
      for (const page of [host,guest]) {
        assert.equal(await page.evalPage(archived),null,'Neither rider can view the first-round replay while switching roles');
      }
    }
    if (departure==='second round') await startDistrictRound(2);
    if (departure!=='between rounds') {
      await Promise.all([host,guest].map(page=>wait(page,`${serverNow}>=${districtGoAt}+1000`,'both riders record before early departure')));
    }
    await guest.evalPage('__FORZERO__.ui.onlineLeave.click()');
    await wait(host,`${archived}?.result.endReason==='retired'`,'remaining rider reads confirmed retirement');
    await wait(guest,`${archived}?.result.status==='unconfirmed'`,'departing rider retains local unconfirmed replay');
    const authoritative = await host.evalPage('__FORZERO__.onlineRoom.state.districtResult');
    const expectedRounds = departure==='second round' ? 2 : 1;
    assert.equal(authoritative.endReason,'retired');
    assert.equal(authoritative.rounds.length,expectedRounds);
    for (const [index,page] of [host,guest].entries()) {
      const archive = await page.evalPage(archived);
      assert.equal(archive.segments.length,expectedRounds);
      assert.deepEqual(archive.segments.map(segment=>segment.tracks.map(track=>track.participantId)),
        Array.from({length:expectedRounds},()=>[riders[index]]),'Early departure retains only the local rider and actual rounds');
      assert.ok(archive.segments.every(segment=>segment.missingTracks.some(track=>track.participantId===riders[1-index] && track.reason==='early-finish')));
      assert.equal(await page.evalPage(`qaDistrictPackets.filter(packet=>packet.matchId===${JSON.stringify(matchId)}).length`),0,
        'Early retirement must not send ready or replay packets');
      if (index===0) {
        assert.deepEqual(archive.result.winners,authoritative.winners);
        assert.deepEqual(archive.result.standing, authoritative.standing);
        assert.deepEqual(archive.result.rounds.map(round=>round.results),authoritative.rounds.map(round=>round.results));
        assert.deepEqual(archive.segments.map(segment=>Object.keys(segment.roles).find(id=>segment.roles[id]==='hunter')),
          authoritative.rounds.map(round=>round.chase.hunterId));
        assert.deepEqual(archive.segments.map(segment=>segment.markers.map(marker=>[marker.type,marker.tMs-segment.startMs])),
          authoritative.rounds.map(round=>round.chase.events.map(event=>[event.type,event.ms])));
      } else {
        assert.equal(archive.result.status,'unconfirmed');
        assert.ok(archive.segments.every(segment=>segment.tracks[0].timeBasis==='local'));
      }
    }
    await openDistrictReplay(host,matchId);
    await wait(host, `!__FORZERO__.ui.replayDetail.hidden && __FORZERO__.ui.replayDetail.textContent.includes('提前退房')`,
      'retirement replay description');
    const retirement = await host.evalPage(`(() => {
      const record=${archived}, description=__FORZERO__.ui.replayDetail.textContent;
      return {
        roles:record.segments.every(round=>record.participants.every(person=>description.includes(
          person.name+(round.roles[person.participantId]==='hunter'?' 捉人者':' 逃跑者')))),
        hasFirstRound:description.includes('第 1 轮'),
        hasSecondRound:description.includes('第 2 轮'),
      };
    })()`);
    assert.deepEqual(retirement,{roles:true,hasFirstRound:true,hasSecondRound:expectedRounds===2});
    await host.evalPage('__FORZERO__.ui.mapReturn.click(); __FORZERO__.ui.onlineLeave.click()');
    console.log('PASS: both browsers preserved the correct local-only retirement replay',departure);
  }
  if (districtReplayEdges) {
    for (const faultKind of ['held','gap']) {
      await connectDistrictRoom();
      await startDistrictRound(1);
      const matchId = await host.evalPage('__FORZERO__.onlineRoom.state.matchId');
      const firstGoAt = await host.evalPage(districtGoAt);
      const archived = districtReplay(matchId);
      await settleFirstDistrictRound();
      await startDistrictRound(2);
      const round = await host.evalPage('__FORZERO__.onlineRoom.state.round');
      for (const page of faultKind==='held'?[host,guest]:[guest]) {
        await page.evalPage(`globalThis.qaDistrictReplayFault=${JSON.stringify({
          kind:faultKind,matchId,firstGoAt,roundId:round.id,goAt:round.goAt,heldRounds:[],
        })}`);
      }
      await putRider(host,districtStart.x,districtStart.z-14);
      await wait(guest,`${serverNow}>=${districtGoAt}+${faultKind==='held'?districtChaseRules.headStartMs:9200}`,
        'finished recording the second round test interval');
      await putRider(guest,districtStart.x,districtStart.z-11);
      await Promise.all([host,guest].map(page=>wait(page,`${archived}?.result.endReason==='completed'`,
        'normal confirmed finish in both browsers')));
      assert.deepEqual(await host.evalPage(outcome),await guest.evalPage(outcome));
      const guestId = await guest.evalPage('__FORZERO__.onlineRoom.id');
      if (faultKind==='held') {
        for (const page of [host,guest]) await wait(page,'qaDistrictReplayFault.heldRounds.length===2',
          'both clients attempt the exchange events while packets are held');
        const beforeLeave = await host.evalPage(archived);
        await guest.evalPage('__FORZERO__.ui.onlineLeave.click()');
        await wait(host,"__FORZERO__.onlineRoom.state.players.every(player=>player.id===__FORZERO__.onlineRoom.id || !player.online)",
          'other rider leaves before sending either held track');
        assert.deepEqual(await host.evalPage(archived),beforeLeave);
        assert.ok(beforeLeave.segments.every(segment=>segment.tracks.length===1 &&
          segment.missingTracks.some(track=>track.participantId===guestId && track.reason==='track-not-received')));
        console.log('PASS: survivor could review both original rounds immediately when the other browser exited before exchange');
        await host.evalPage('__FORZERO__.ui.onlineLeave.click()');
        continue;
      }

      await wait(host,`${archived}.segments.every(segment=>segment.tracks.length===2)`,'both tracks received with the injected gap');
      const expected = await guest.evalPage('qaDistrictReplayFault.expectedGap');
      assert.ok(expected,'The outgoing second-round packet was cut before transmission');
      const replay = await host.evalPage(archived);
      const second = replay.segments[1], guestTrack = second.tracks.find(track=>track.participantId===guestId);
      assert.equal(guestTrack.timeBasis,'match');
      assert.deepEqual(guestTrack.gaps.find(gap=>gap.startMs===expected[0]),{startMs:expected[0],endMs:expected[1]});
      const sampleInGap = second.startMs + 6500;
      assert.ok(expected[0]<sampleInGap && sampleInGap<expected[1]);
      if (networkOnly) await host.evalPage("__FORZERO__.stage.style.removeProperty('display')");
      await host.evalPage(`(() => {
        const ctx=__FORZERO__.ui.bigMap.getContext('2d');
        const {setTransform,arc,stroke}=ctx;
        ctx.setTransform=function(...args) {
          globalThis.qaDistrictGapFrame={dots:0,strokes:{}};
          return setTransform.call(this,...args);
        };
        ctx.arc=function(...args) { qaDistrictGapFrame.dots++; return arc.call(this,...args); };
        ctx.stroke=function(...args) {
          const color=ctx.strokeStyle;
          qaDistrictGapFrame.strokes[color]=(qaDistrictGapFrame.strokes[color]??0)+1;
          return stroke.call(this,...args);
        };
      })()`);
      await openDistrictReplay(host,matchId);
      const duration = second.endMs;
      await host.evalPage(`(() => {
        const seek=__FORZERO__.ui.replaySeek;
        seek.value=String(${sampleInGap/duration});
        seek.dispatchEvent(new Event('input'));
      })()`);
      const guestName = replay.participants.find(person=>person.participantId===guestId).name;
      await wait(host,`__FORZERO__.ui.replayDetail.textContent.includes(${JSON.stringify(guestName+' 缺段')}) && qaDistrictGapFrame?.dots===1`,
        'gap UI names the affected rider and draws only the other rider');
      const guestColor = ['#ff8a50','#80dadd'][replay.participants.findIndex(person=>person.participantId===guestId)];
      assert.ok(await host.evalPage(`qaDistrictGapFrame.strokes[${JSON.stringify(guestColor)}]>=2`),
        'Each side of the missing interval is drawn as a separate trajectory');
      await host.evalPage('__FORZERO__.ui.mapReturn.click()');
      if (networkOnly) await host.evalPage("__FORZERO__.stage.style.setProperty('display','none','important')");
      await guest.evalPage('__FORZERO__.ui.onlineLeave.click()');
      await host.evalPage('__FORZERO__.ui.onlineLeave.click()');
      console.log('PASS: a real second-round recording gap at 5 to 8 seconds stayed isolated in the browser replay');
    }
  }
  console.log('PASS: District Chase showed public targets and a temporary clue, accepted an escape, swapped roles, caught a nearby rider and reopened the room.');
} finally {
  if (browser) await browser.close();
  server.closeAllConnections?.();
  await new Promise(resolve => server.close(resolve));
}
