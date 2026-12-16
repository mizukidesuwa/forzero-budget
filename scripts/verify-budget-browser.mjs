import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { BUDGET_CHALLENGE_KEY } from '../src/race/budget-challenge-archive.js';
import { installStoragePrefix } from '../src/core/browser-storage.js';
import { platformCapabilities } from '../src/core/platform.js';
import { openTestBrowser } from './browser-runner.mjs';
import { driveFixedCourse } from './lib/drive-fixed-course.mjs';
import { readBuildManifest } from './build-manifest.mjs';

const campus=process.argv.find(arg=>arg.startsWith('--campus='))?.slice(9)??'tai-tam-tuk';
const registered = JSON.parse(readFileSync(new URL('./fixtures/map-registered-regression.json', import.meta.url),'utf8'));
const settings={'tai-tam-tuk':['pumping-station-flyover','55a7fb92',110],
  szu:['dujuan-climb','10f1945d',110], gdut:['gongyi',registered.gdut.ghost.course.layout,150],
  zzu:['yuanhe',registered.zzu.ghost.course.layout,240]};
assert.ok(Object.hasOwn(settings,campus));
const [course,layout,limitSeconds]=settings[campus];
const mobile = process.argv.includes('--mobile');
const root = resolve(process.env.FORZERO_BUILD_DIR ?? 'dist-v2');
const desktop = resolve(process.env.FORZERO_RELEASE_DIR ?? resolve(root,'desktop'));
const pkg = JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
const entry = mobile ? process.env.FORZERO_MOBILE_HTML ?? resolve(root,readBuildManifest(root,pkg).mobile.file)
  : resolve(desktop, 'index.html');
const url = pathToFileURL(entry).href;
const { rpc, close } = await openTestBrowser();
const sessions = [];

async function newProfile() {
  const { browserContextId } = await rpc('Target.createBrowserContext');
  sessions.push(browserContextId);
  const { targetId } = await rpc('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await rpc('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, options) => rpc(method, options, sessionId);
  if (mobile) {
    await send('Emulation.setDeviceMetricsOverride', { width:390,height:844,deviceScaleFactor:1,mobile:true });
    await send('Emulation.setTouchEmulationEnabled',{ enabled:true,maxTouchPoints:2 });
    await send('Emulation.setFocusEmulationEnabled', {enabled:true});
  }
  const evaluate = async expression => {
    const response = await rpc('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
    return response.result.value;
  };
  const wait = async (expression, detail) => {
    const until = Date.now() + 35_000;
    while (!await evaluate(expression)) {
      if (Date.now() >= until) {
        const state = await evaluate(`[document.readyState, document.visibilityState, performance.timeOrigin,
          globalThis.__FORZERO__?.ready, document.getElementById('notice')?.textContent,
          document.getElementById('bootLoader')?.textContent, globalThis.qaBudgetErrors]`);
        assert.fail(detail + ' ' + JSON.stringify(state));
      }
      await delay(70);
    }
  };
  await rpc('Page.enable', {}, sessionId);
  await send('Page.addScriptToEvaluateOnNewDocument',{source:`
    globalThis.qaBudgetErrors=[];
    addEventListener('error',event=>qaBudgetErrors.push(event.message));
    addEventListener('unhandledrejection',event=>qaBudgetErrors.push(String(event.reason)));
  `});
  await rpc('Page.navigate', { url }, sessionId);
  await wait('globalThis.__FORZERO__?.ready', 'Budget challenge profile did not load');
  if(await evaluate('__FORZERO__.activeCampus') !== campus){
    await evaluate(`(()=>{const f=__FORZERO__;f.arriveAtStation();f.ui.travel.click();
      f.ui.travelChoices.querySelector('[data-destination="${campus}"]').click();})()`);
    await wait(`__FORZERO__.activeCampus==='${campus}' && !__FORZERO__.pendingCampus`,'Arrival for challenge');
  }
  const lifecycle = state => rpc('Page.setWebLifecycleState', { state }, sessionId);
  return { evaluate, wait, send, lifecycle, reload: () => rpc('Page.reload', {}, sessionId) };
}

// Software WebGL can stall a new scene upload when other profiles continuously draw.
// Only suspend idle profiles. The profile being verified stays fully rendered.
async function whileLoading(idle, open) {
  // A frozen mobile WebView stays hidden across navigation until its surface is foregrounded.
  if (mobile) return open();
  await Promise.all(idle.map(profile => profile.lifecycle('frozen')));
  try {
    return await open();
  } finally {
    await Promise.all(idle.map(profile => profile.lifecycle('active')));
  }
}

const physicalKey = installStoragePrefix(platformCapabilities(mobile ? 'mobile-6' : 'desktop-6').storageId) + BUDGET_CHALLENGE_KEY;
const archiveExpression = `JSON.parse(localStorage.getItem(${JSON.stringify(physicalKey)}))`;
const openWorkshop = '(() => { const u = __FORZERO__.ui; (u.seedButton.hidden ? u.routeCodeButton : u.seedButton).click(); document.getElementById("budgetChallengePanel").open = true; })()';

async function importFile(profile, file, expected) {
  await profile.evaluate(`(() => {
    const input = document.getElementById('budgetChallengeFile');
    const transfer = new DataTransfer();
    transfer.items.add(new File([${JSON.stringify(JSON.stringify(file))}], 'friend.json', { type: 'application/json' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change'));
  })()`);
  await profile.wait(`(${expected}) && document.getElementById('budgetChallengeFile').files.length === 0`,
    'Budget challenge import did not update the archive');
}

async function finishProfile(profile, sprint) {
  const saved = await profile.evaluate(`(() => {
    const f = __FORZERO__, r = f.race;
    r.setBike({...r.bike, tyres:'stock', gears:'short', brakes:'stock', frame:'stock', sprint:${JSON.stringify(sprint)}});
    document.getElementById('budgetChallengeRecordReplay').checked = false;
    document.getElementById('budgetChallengeStart').click();
    if (!r.gameplay.active || r.rideEnvironment.weather !== 'rain') throw Error(document.getElementById('budgetChallengeStatus').textContent);
    const run = (${driveFixedCourse.toString()})(r, f, {limitSeconds:${limitSeconds}});
    if (!run || r.phase !== 'done') throw Error('${course} did not finish at gate ' + r.nextGate);
    const result = (${archiveExpression}).entries[0].results.at(-1);
    return { result, time: run.time, splits: run.splits, noTrack: run.samples.length === 0 };
  })()`);
  assert.equal(saved.result.timeMs, saved.time);
  assert.deepEqual(saved.result.splitsMs, saved.splits);
  assert.equal(saved.noTrack, true);
  assert.equal(saved.result.snapshot.parts.sprint, sprint);
  return saved.result;
}

async function verifyGarage({evaluate, wait, send}) {
  const click = async selector => {
    const point = await evaluate(`(async()=>{
      const element = document.querySelector(${JSON.stringify(selector)});
      element.scrollIntoView({block:'center',behavior:'instant'});
      await new Promise(requestAnimationFrame);
      const rect = element.getBoundingClientRect();
      const x=rect.x+rect.width/2, y=rect.y+rect.height/2;
      if (!rect.width || !rect.height || !element.contains(document.elementFromPoint(x,y))) throw Error('Unreachable ' + ${JSON.stringify(selector)});
      return {x,y};
    })()`);
    if (mobile) {
      await send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{...point, id:1}]});
      await send('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
    } else {
      for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
    }
  };
  const opened = '__FORZERO__.ui.settingsDialog.open && !__FORZERO__.ui.bikeSettings.hidden';
  await evaluate(`(() => {
    const f=__FORZERO__;
    f.ui.coursePicker.value='${course}';
    f.ui.coursePicker.dispatchEvent(new Event('change'));
    f.ui.menuButton.click();
    document.getElementById('raceCenter').click();
  })()`);
  await click('#rcCurrentBuild');
  await wait(opened,'Course preview must open the garage');
  await click('#rcBudgetBoard [data-budget-class="400"]');
  await wait('__FORZERO__.preferences.soloBudget==="400"', 'Budget button did not select the cap');
  const swap = await evaluate(`(() => {
    const f=__FORZERO__, q=s=>document.querySelector(s), choose=(slot,part)=>{
      q('#rcSlots [data-slot="'+slot+'"]').click();
      q('#rcChoices [data-choice="'+part+'"]').click();
    };
    choose('tyres','traction');
    const wet = q('#rcCompare').textContent.includes('雨地抓地');
    q('#rcInstall').click();
    choose('gears','short'); q('#rcInstall').click();
    choose('sprint','burst');
    const dialog=f.ui.settingsDialog;
    return [wet, q('#rcBudgetSwap').textContent, f.race.bike.sprint,
      dialog.scrollWidth <= dialog.clientWidth + 1, f.race.recordBudget];
  })()`);
  assert.deepEqual(swap, [true,'装上并将轮胎换回原厂 · ¥400','stock',true,'400']);
  await click('#rcBudgetSwap');
  await wait('__FORZERO__.race.bike.sprint==="burst"', 'Suggested swap was not applied');
  assert.deepEqual(await evaluate('[__FORZERO__.race.bike.tyres,__FORZERO__.race.bike.gears,__FORZERO__.ui.budgetReadout.dataset.over]'),
    ['stock','short','false']);
  await evaluate('__FORZERO__.ui.settingsContinue.click()');
  await wait('!__FORZERO__.ui.settingsDialog.open && __FORZERO__.ui.gameMenu.open', 'Preview did not return after tuning');
  const run = await evaluate(`(() => {
    const f=__FORZERO__, r=f.race;
    f.ui.startTrial.click();
    const result=(${driveFixedCourse.toString()})(r,f,{limitSeconds:${limitSeconds}});
    if (!result || r.phase!=='done') throw Error('Budget trial stopped at gate '+r.nextGate);
    const summary=[result.score.budgetClass,result.score.parts.sprint,r.record,r.best===result.time];
    f.updateHud();
    f.ui.exitActivity.click();
    return summary;
  })()`);
  assert.deepEqual(run,['400','burst',true,true]);
  if (!mobile) {
    await click('#expand');
    await wait('document.fullscreenElement===__FORZERO__.stage||__FORZERO__.stage.classList.contains("expanded")', 'Fullscreen not entered');
  }
  await evaluate('__FORZERO__.ui.menuButton.click()');
  await click('#bikeButton');
  await wait(opened, 'Garage could not reopen');
  await click('#rcBudgetBoard [data-budget-class="700"]');
  await wait('__FORZERO__.preferences.soloBudget==="700"', 'Second budget class not selected');
  assert.deepEqual(await evaluate('[__FORZERO__.race.best,document.getElementById("rcBestBuild").hidden]'),[null,true]);
  await evaluate(`(() => {const u=__FORZERO__.ui;u.bikeSprint.value='stock';u.bikeSprint.dispatchEvent(new Event('change'));})()`);
  await click('#rcBudgetBoard [data-budget-class="400"]');
  await wait('!document.getElementById("rcBestBuild").hidden && !document.getElementById("rcBestBuild").disabled','Missing best build');
  await click('#rcBestBuild');
  await wait('__FORZERO__.race.bike.sprint==="burst"', 'Could not restore best parts');
  assert.equal(await evaluate('__FORZERO__.race.reference.score?.budgetClass'),'400');
  if (!mobile) {
    await evaluate('__FORZERO__.ui.settingsContinue.click();document.getElementById("menuClose").click();__FORZERO__.ui.expand.click()');
    await wait('!document.fullscreenElement && !__FORZERO__.stage.classList.contains("expanded")','Fullscreen not exited');
  }
}

try {
  const alpha = await newProfile();
  const beta = await whileLoading([alpha], newProfile);
  assert.equal(await alpha.evaluate(archiveExpression), null);
  assert.equal(await beta.evaluate(archiveExpression), null);
  await alpha.evaluate(`(() => {
    const f = __FORZERO__;
    f.ui.coursePicker.value = '${course}';
    f.ui.coursePicker.dispatchEvent(new Event('change'));
    ${openWorkshop};
    document.getElementById('budgetChallengeWeather').value = 'rain';
    document.getElementById('budgetChallengeIssue').click();
  })()`);
  const challenge = await alpha.evaluate(`(${archiveExpression})?.entries[0].challenge`);
  if (!challenge) throw Error(await alpha.evaluate('document.getElementById("budgetChallengeStatus").textContent'));
  assert.equal(challenge.layout,layout);
  assert.equal(challenge.routeRef.campus,campus);
  assert.equal(await beta.evaluate('__FORZERO__.preferences.weather'), 'cycle');
  await beta.evaluate(openWorkshop);
  await importFile(beta, { format: 'ChallengeResult', schemaVersion: 99 },
    'document.getElementById("budgetChallengeStatus").textContent === "schemaVersion 文件版本不兼容"');
  assert.equal(await beta.evaluate(archiveExpression), null);
  await importFile(beta, challenge, `(${archiveExpression})?.entries.length === 1`);
  const legacyGhost = JSON.parse(readFileSync(new URL('./fixtures/map-regression.json', import.meta.url), 'utf8')).szu.ghost;
  const pending = await beta.evaluate(archiveExpression);
  await importFile(beta, legacyGhost, 'document.getElementById("budgetChallengeStatus").textContent === "预算未核实"');
  await importFile(beta, { format: 'ChallengeResult', schemaVersion: 99, snapshot: { challengeId: challenge.challengeId } },
    'document.getElementById("budgetChallengeStatus").textContent === "schemaVersion 文件版本不兼容"');
  assert.deepEqual(await beta.evaluate(archiveExpression), pending);
  assert.equal(await beta.evaluate('document.getElementById("budgetChallengeBoard").children.length'), 0);
  const unframed = { tyres: 'stock', gears: 'short', brakes: 'stock', sprint: 'burst' };
  const rejectedBuilds = [
    [unframed, 'parts.frame 缺少配件槽位'],
    [{ ...unframed, frame: 'unknown-frame' }, 'parts.frame 该车型的槽位中没有此配件'],
    [{ ...unframed, frame: 'stock', gears: 'long', sprint: 'endurance' }, 'parts 超预算 ¥20'],
    [{ ...unframed, frame: 'gravity' }, 'parts 装有违禁魔改件'],
  ];
  for (const [parts, expected] of rejectedBuilds) {
    const launch = await beta.evaluate(`(() => {
      const { race } = __FORZERO__;
      const priorBike = race.bike;
      const invalidParts = ${JSON.stringify(parts)};
      const invalidBike = { ...priorBike, ...invalidParts };
      if (!Object.hasOwn(invalidParts, 'frame')) delete invalidBike.frame;
      race.setBike(invalidBike);
      document.getElementById('budgetChallengeStart').click();
      const result = { active: Boolean(race.gameplay.active), phase: race.phase,
        message: document.getElementById('budgetChallengeStatus').textContent };
      race.setBike(priorBike);
      return result;
    })()`);
    assert.deepEqual(launch, { active: false, phase: 'free', message: expected });
  }
  assert.deepEqual(await beta.evaluate(archiveExpression), pending);
  const alphaResult = await finishProfile(alpha, 'burst');
  const betaResult = await finishProfile(beta, 'endurance');
  assert.equal(await beta.evaluate('__FORZERO__.preferences.weather'), 'cycle', 'A rainy budget challenge must preserve the selected weather');
  assert.notEqual(alphaResult.snapshot.participantId, betaResult.snapshot.participantId);
  for (const [profile, incoming] of [[alpha, betaResult], [beta, alphaResult]]) {
    await profile.evaluate(openWorkshop);
    if (profile === beta) {
      const before = await profile.evaluate(archiveExpression);
      for (const [parts, expected] of rejectedBuilds) {
        const invalid = { ...incoming, snapshot: { ...incoming.snapshot, parts } };
        await importFile(profile, invalid,
          `document.getElementById('budgetChallengeStatus').textContent === ${JSON.stringify(expected)}`);
      }
      assert.deepEqual(await profile.evaluate(archiveExpression), before);
    }
    await importFile(profile, incoming, `(${archiveExpression}).entries[0].results.length === 2`);
    const before = await profile.evaluate(archiveExpression);
    await importFile(profile, incoming, `(${archiveExpression}).entries[0].results.length === 2`);
    const backup = await profile.evaluate('__FORZERO__.buildSaveSnapshot()');
    const origin = await profile.evaluate('performance.timeOrigin');
    await whileLoading([profile === alpha ? beta : alpha], async () => {
      await profile.send('Page.bringToFront',{});
      await profile.reload();
      await profile.wait(`performance.timeOrigin !== ${origin} && globalThis.__FORZERO__?.ready`, 'Reload did not finish');
    });
    await profile.evaluate(`(async () => {
      localStorage.removeItem(${JSON.stringify(physicalKey)});
      await __FORZERO__.applySaveSnapshot(${JSON.stringify(backup)}, {preferIncoming:true});
    })()`);
    assert.deepEqual(await profile.evaluate(archiveExpression), before);
    await profile.evaluate(openWorkshop);
    const labels = await profile.evaluate('[...document.querySelectorAll("#budgetChallengeBoard li")].map(row => row.textContent)');
    assert.equal(labels.length, 2);
    const compared = await profile.evaluate(`(()=>{
      const panel = document.getElementById('budgetChallengeCompare');
      panel.open = true;
      const choice = panel.querySelector('select'), rows=panel.querySelector('table').rows;
      const builds = Array.from(choice.options, (_, index) => {
        choice.selectedIndex=index;
        choice.dispatchEvent(new Event('change'));
        return [rows[5].cells[2].textContent, rows[6].cells[2].textContent];
      });
      return {visible: !panel.hidden, rows:rows.length, builds};
    })()`);
    assert.equal(compared.visible, true);
    assert.equal(compared.rows, 7, 'All five challenge slots and total must be available');
    assert.deepEqual(compared.builds.map(row=>row[1]).sort(),['¥340','¥400']);
    assert.notEqual(compared.builds[0][0], compared.builds[1][0]);
    const prices = labels.map(label => Number(label.match(/¥(\d+)$/)?.[1]));
    if (alphaResult.timeMs === betaResult.timeMs) {
      assert.ok(labels.every(label => label.startsWith('1.')));
      assert.deepEqual(prices.sort((a, b) => a - b), [340, 400]);
    } else {
      assert.deepEqual(prices, alphaResult.timeMs < betaResult.timeMs ? [400, 340] : [340, 400]);
    }
  }
  const backup = await alpha.evaluate('__FORZERO__.buildSaveSnapshot()');
  const archive = JSON.parse(backup.storage[BUDGET_CHALLENGE_KEY]);
  const original = structuredClone(archive);
  const duplicate = archive.entries[0].results.find(result => result.snapshot.attemptId === betaResult.snapshot.attemptId);
  duplicate.timeMs += 1000;
  duplicate.splitsMs[duplicate.splitsMs.length - 1] = duplicate.timeMs;
  backup.storage[BUDGET_CHALLENGE_KEY] = JSON.stringify(archive);
  await alpha.evaluate(`(() => {
    const f = __FORZERO__, input = f.ui.saveFile, transfer = new DataTransfer();
    if (f.ui.seedDialog.open) f.ui.seedDialog.close();
    f.openSettings();
    transfer.items.add(new File([${JSON.stringify(JSON.stringify(backup))}], 'challenge-backup.json', { type: 'application/json' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change'));
  })()`);
  await alpha.wait(`(() => {
    const status = __FORZERO__.ui.saveStatus.textContent;
    return status.startsWith('存档已导入') && status.includes(${JSON.stringify(duplicate.snapshot.attemptId)});
  })()`, 'Backup restore did not report the conflicting challenge attempt');
  assert.deepEqual(await alpha.evaluate(archiveExpression), original);

  const missingRevision = 'uninstalled-map-revision';
  const oldId = `${challenge.challengeId}-historical`;
  const historical = {
    challenge: { ...challenge, challengeId: oldId, mapRevision: missingRevision,
      routeRef: { ...challenge.routeRef, mapRevision: missingRevision } },
    results: original.entries[0].results.map(result => ({ ...result,
      snapshot: { ...result.snapshot, challengeId: oldId, mapRevision: missingRevision } })),
  };
  const betaBackup = await beta.evaluate('__FORZERO__.buildSaveSnapshot()');
  betaBackup.storage[BUDGET_CHALLENGE_KEY] = JSON.stringify({ ...original, entries: [historical] });
  await beta.evaluate(`(async () => {
    const f = __FORZERO__;
    if (f.ui.seedDialog.open) f.ui.seedDialog.close();
    await f.applySaveSnapshot(${JSON.stringify(betaBackup)}, {preferIncoming:true});
  })()`);
  await beta.evaluate(openWorkshop);
  const missingMap = await beta.evaluate(`(() => {
    const select = document.getElementById('budgetChallengeSelect');
    select.dispatchEvent(new Event('change'));
    select.value = ${JSON.stringify(oldId)};
    select.dispatchEvent(new Event('change'));
    return { message: document.getElementById('budgetChallengeStatus').textContent,
      disabled: document.getElementById('budgetChallengeStart').disabled,
      rows: document.getElementById('budgetChallengeBoard').children.length,
      entry: (${archiveExpression}).entries.find(({challenge}) => challenge.challengeId === select.value) };
  })()`);
  assert.deepEqual(missingMap, { message: `routeRef 无法重建 ${campus} 的路线，所需地图修订为 ${missingRevision}`,
    disabled: true, rows: 2, entry: historical });

  const fresh = await whileLoading([alpha, beta], newProfile);
  await fresh.evaluate(openWorkshop);
  const stockLaunch = await fresh.evaluate(`(() => {
    const { race } = __FORZERO__;
    const priorVehicle = race.rider.vehicle;
    document.getElementById('budgetChallengeVehicle').value = 'ebike';
    document.getElementById('budgetChallengeIssue').click();
    document.getElementById('budgetChallengeStart').click();
    return { priorVehicle, phase: race.phase, vehicle: race.rider.vehicle, parts: race.gameplay.active?.snapshot.parts };
  })()`);
  assert.deepEqual(stockLaunch, { priorVehicle: 'bike', phase: 'count', vehicle: 'ebike',
    parts: { tyres: 'stock', motor: 'stock', brakes: 'stock', geometry: 'stock', thermal: 'stock' } });
  const garage = await whileLoading([alpha,beta,fresh],newProfile);
  await whileLoading([alpha,beta,fresh],() => verifyGarage(garage));
  console.log('Budget class selection, wet grip, stock swap and best-build restore passed', mobile ? 'on offline touch' : 'in window and fullscreen');
  console.log(campus,course,layout,alphaResult.timeMs,betaResult.timeMs);
  console.log('Two independent browser profiles completed the rainy ¥400 route, exchanged and restored results without replay tracks.');
  console.log('Workshop launch and result import agreed on rejected builds, and an inactive stock e-bike could start.');
} finally {
  for (const browserContextId of sessions) await rpc('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
  await close();
}
