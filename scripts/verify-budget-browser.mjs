import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { BUDGET_CHALLENGE_KEY } from '../src/race/budget-challenge-archive.js';
import { openTestBrowser } from './browser-runner.mjs';
import { driveFixedCourse } from './lib/drive-fixed-course.mjs';

const campus=process.argv.find(arg=>arg.startsWith('--campus='))?.slice(9)??'szu';
const settings={szu:['dujuan-climb','10f1945d',110],gdut:['gongyi','c4962dc9',150],zzu:['yuanhe','fbb0ab28',240]};
assert.ok(Object.hasOwn(settings,campus));
const [course,layout,limitSeconds]=settings[campus];
const desktop = resolve(process.env.FORZERO_RELEASE_DIR ?? 'dist-v2/desktop');
const url = pathToFileURL(resolve(desktop, 'index.html')).href;
const { rpc, close } = await openTestBrowser();
const sessions = [];

async function newProfile() {
  const { browserContextId } = await rpc('Target.createBrowserContext');
  sessions.push(browserContextId);
  const { targetId } = await rpc('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await rpc('Target.attachToTarget', { targetId, flatten: true });
  const evaluate = async expression => {
    const response = await rpc('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
    return response.result.value;
  };
  const wait = async (expression, detail) => {
    const until = Date.now() + 35_000;
    while (!await evaluate(expression)) {
      assert.ok(Date.now() < until, detail);
      await delay(70);
    }
  };
  await rpc('Page.enable', {}, sessionId);
  await rpc('Page.navigate', { url }, sessionId);
  await wait('globalThis.__FORZERO__?.ready', 'Budget challenge profile did not load');
  if(campus!=='szu'){
    await evaluate(`(()=>{const f=__FORZERO__;f.arriveAtStation();f.ui.travel.click();
      f.ui.travelChoices.querySelector('[data-destination="${campus}"]').click();})()`);
    await wait(`__FORZERO__.activeCampus==='${campus}' && !__FORZERO__.pendingCampus`,'Arrival for challenge');
  }
  const lifecycle = state => rpc('Page.setWebLifecycleState', { state }, sessionId);
  return { evaluate, wait, lifecycle, reload: () => rpc('Page.reload', {}, sessionId) };
}

// Software WebGL can stall a new scene upload when other profiles continuously draw.
// Only suspend idle profiles. The profile being verified stays fully rendered.
async function whileLoading(idle, open) {
  await Promise.all(idle.map(profile => profile.lifecycle('frozen')));
  try {
    return await open();
  } finally {
    await Promise.all(idle.map(profile => profile.lifecycle('active')));
  }
}

const archiveExpression = `JSON.parse(localStorage.getItem(${JSON.stringify(BUDGET_CHALLENGE_KEY)}))`;
const openWorkshop = '(() => { __FORZERO__.ui.seedButton.click(); document.getElementById("budgetChallengePanel").open = true; })()';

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
  const challenge = await alpha.evaluate(`(${archiveExpression}).entries[0].challenge`);
  assert.equal(challenge.layout,layout);
  assert.equal(challenge.routeRef.campus,campus);
  assert.equal(await beta.evaluate('__FORZERO__.preferences.weather'), 'day');
  await beta.evaluate(openWorkshop);
  await importFile(beta, { format: 'ChallengeResult', schemaVersion: 99 },
    'document.getElementById("budgetChallengeStatus").textContent === "schemaVersion · 文件版本不兼容"');
  assert.equal(await beta.evaluate(archiveExpression), null);
  await importFile(beta, challenge, `(${archiveExpression})?.entries.length === 1`);
  const legacyGhost = JSON.parse(readFileSync(new URL('./fixtures/map-regression.json', import.meta.url), 'utf8')).szu.ghost;
  const pending = await beta.evaluate(archiveExpression);
  await importFile(beta, legacyGhost, 'document.getElementById("budgetChallengeStatus").textContent === "预算未核实"');
  await importFile(beta, { format: 'ChallengeResult', schemaVersion: 99, snapshot: { challengeId: challenge.challengeId } },
    'document.getElementById("budgetChallengeStatus").textContent === "schemaVersion · 文件版本不兼容"');
  assert.deepEqual(await beta.evaluate(archiveExpression), pending);
  assert.equal(await beta.evaluate('document.getElementById("budgetChallengeBoard").children.length'), 0);
  const unframed = { tyres: 'stock', gears: 'short', brakes: 'stock', sprint: 'burst' };
  const rejectedBuilds = [
    [unframed, 'parts.frame · 缺少配件槽位'],
    [{ ...unframed, frame: 'unknown-frame' }, 'parts.frame · 该车型的槽位中没有此配件'],
    [{ ...unframed, frame: 'stock', gears: 'long', sprint: 'endurance' }, 'parts · 超预算 ¥20'],
    [{ ...unframed, frame: 'gravity' }, 'parts · 装有违禁魔改件'],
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
      await profile.reload();
      await profile.wait(`performance.timeOrigin !== ${origin} && globalThis.__FORZERO__?.ready`, 'Reload did not finish');
    });
    await profile.evaluate(`(async () => {
      localStorage.removeItem(${JSON.stringify(BUDGET_CHALLENGE_KEY)});
      await __FORZERO__.applySaveSnapshot(${JSON.stringify(backup)}, {preferIncoming:true});
    })()`);
    assert.deepEqual(await profile.evaluate(archiveExpression), before);
    await profile.evaluate(openWorkshop);
    const labels = await profile.evaluate('[...document.querySelectorAll("#budgetChallengeBoard li")].map(row => row.textContent)');
    assert.equal(labels.length, 2);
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
  assert.deepEqual(missingMap, { message: `routeRef · 无法重建 ${campus} 的路线，所需地图修订为 ${missingRevision}`,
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
  console.log(campus,course,layout,alphaResult.timeMs,betaResult.timeMs);
  console.log('Two independent browser profiles completed the rainy ¥400 route, exchanged and restored results without replay tracks.');
  console.log('Workshop launch and result import agreed on rejected builds, and an inactive stock e-bike could start.');
} finally {
  for (const browserContextId of sessions) await rpc('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
  await close();
}
