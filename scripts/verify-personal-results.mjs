import assert from 'node:assert/strict';
import { bindGameplayProfile } from '../src/core/gameplay-profiles.js';
import { LEGACY_RIDE_RULES_REVISION, RIDE_RULES_REVISION } from '../src/data/ride-controls.js';
import { readGroupedPersonalResult } from '../src/race/personal-results.js';
import { MAX_RETAINED_RESULTS, createGameplaySession } from '../src/race/gameplay-session.js';
import {
  bestCourseAchievement, checkpointRecordKey, courseMedalThresholds, coursePaintStats, deferCourseBenchmarks, hasVehicleBenchmark,
  isPaintUnlocked, legacyCheckpointRecordKey, loadBest, personalResultHistory,
} from '../src/race/records.js';
import { applySaveSnapshot, buildSaveSnapshot } from '../src/ui/save-sync.js';
import { buildRidingScene, coursesByCampus, getPreferences, setActiveCampus, setPreferences, setStorage, stockBike, TimeTrial } from '../src/test-exports.js';

const storage = new Map();
const backing = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: key => storage.delete(key),
  keys: () => [...storage.keys()],
};
setStorage(backing);
const fixedCourses = Object.values(coursesByCampus).flat();
const vehicles = ['bike', 'ebike', 'chair', 'trail'];
assert.ok(fixedCourses.every(event => !hasVehicleBenchmark(event)), 'Registering maps must leave fixed benchmarks cold');
assert.deepEqual(coursePaintStats(), { goldPlus: 0, authorCount: 0 });
assert.ok(fixedCourses.every(event => vehicles.every(vehicle => !hasVehicleBenchmark(event, vehicle))),
  'An empty garage profile must leave every vehicle benchmark cold');
const lake = coursesByCampus.shunde2.find(event => event.id === 'shunde2-lake');
const lakeMedals = lake.medalTimes;
assert.ok(hasVehicleBenchmark(lake) && lake.benchmark.samples.length && lake.corners.length);
assert.strictEqual(lake.medalTimes, lakeMedals, 'Reading another benchmark field must reuse the same result');
assert.ok(fixedCourses.every(event => event === lake || !hasVehicleBenchmark(event)), 'Only the requested course may warm');

setActiveCampus('szu');
buildRidingScene('szu');
const course = coursesByCampus.szu.find(event => event.id === 'dujuan-climb');
setPreferences({ ...getPreferences(), weather: 'rain' });
const empty = () => new TimeTrial(course, stockBike);
const finish = (time, weather = 'rain') => {
  const trial = empty();
  trial.start({ weather }, { recordReplay: false });
  trial.splits = trial.event.gates.map((_, index, gates) => time * index / (gates.length - 1));
  trial.finishAt(time);
  return trial;
};
const snapshot = (key, value) => ({
  format: 'litchi-save', version: 1, storage: { [key]: JSON.stringify(value) },
});
const current = finish(91000);
const environment = current.environmentKey;
const currentKey = checkpointRecordKey(course, 'bike', environment);
const olderKey = checkpointRecordKey(course, 'bike', environment, LEGACY_RIDE_RULES_REVISION);
assert.notEqual(currentKey, olderKey);
const live = JSON.parse(storage.get(currentKey));
assert.equal(live.score.rulesRevision, RIDE_RULES_REVISION);
assert.equal(live.score.layout, '10f1945d');
assert.deepEqual(live.samples, []);
assert.equal(loadBest(course, 'bike', environment).time, 91000);
assert.equal(empty().best, 91000);
assert.equal(empty().reference.kind, '基准影子', 'A trackless best cannot be used as a rider reference');

const old = {
  ...live, time: 89000,
  splits: live.splits.map(value => value * (89000 / 91000)),
  score: { ...live.score, rulesRevision: LEGACY_RIDE_RULES_REVISION, attemptId: 'older-run' },
};
old.splits[old.splits.length - 1] = old.time;
const first = snapshot(olderKey, old);
const second = snapshot(currentKey, live);
for (const incoming of [[first, second], [second, first]]) {
  storage.clear();
  for (const save of incoming) await applySaveSnapshot(save, { preferIncoming: true });
  assert.equal(loadBest(course, 'bike', environment).time, 91000);
  const rows = personalResultHistory(course, 'bike', environment);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].reason, '玩法规则已变更');
  assert.equal(rows[0].run.time, 89000);
  assert.deepEqual(rows[0].run.splits, old.splits);
  const backup = await buildSaveSnapshot();
  storage.clear();
  await applySaveSnapshot(backup, { fromDisk: true });
  await applySaveSnapshot(first);
  await applySaveSnapshot(second);
  assert.equal(loadBest(course, 'bike', environment).time, 91000);
  assert.deepEqual(personalResultHistory(course, 'bike', environment)[0].run.splits, old.splits);

  const improved = finish(90500);
  assert.equal(improved.best, 90500);
  assert.equal(personalResultHistory(course, 'bike', environment)[0].run.time, 89000);
  const newBest = JSON.parse(storage.get(currentKey));
  await applySaveSnapshot(snapshot(currentKey, {
    ...newBest, time: 87500, splits: newBest.splits.map((time, index, all) => index === all.length - 1 ? 87500 : time),
  }), { preferIncoming: true });
  assert.equal(loadBest(course, 'bike', environment).time, 90500, 'A conflicting payload from the same attempt cannot replace the result');
  assert.equal(loadBest(course, 'bike', environment, bindGameplayProfile('preview').storage), null);
}

const unverifiedKey = legacyCheckpointRecordKey(course, 'bike', environment);
const { score, ...oldStyle } = old;
assert.equal(score.attemptId, 'older-run');
const earlySplit = { ...oldStyle, splits: [...oldStyle.splits.slice(0, -1), oldStyle.time - 100] };
await applySaveSnapshot(snapshot(unverifiedKey, earlySplit));
const legacy = personalResultHistory(course, 'bike', environment).find(row => row.reason === '规则未核实');
assert.equal(legacy.run.time, 89000);
assert.deepEqual(legacy.run.splits, earlySplit.splits, 'The v2 save reader allowed a split recorded before the finish time');
assert.equal(loadBest(course, 'bike', environment).time, 90500);
const unknownParts = { ...old, score: { ...old.score, parts: {}, attemptId: 'missing-price-proof' } };
assert.equal(readGroupedPersonalResult(JSON.stringify(unknownParts), olderKey).reason, '预算未核实');
const illegal = { ...old, score: { ...old.score, parts: { ...old.score.parts, sprint: 'rocket' } } };
assert.equal(readGroupedPersonalResult(JSON.stringify(illegal), olderKey), null);
const currentAttempt = JSON.parse(storage.get(currentKey)).score.attemptId;
const copiedAttempt = { ...old, time: 88000, score: { ...old.score, attemptId: currentAttempt },
  splits: old.splits.map((time, index, all) => index === all.length - 1 ? 88000 : time) };
await applySaveSnapshot(snapshot(olderKey, copiedAttempt), { preferIncoming: true });
assert.equal(JSON.parse(storage.get(olderKey)).time, 89000, 'Reassigning a current attempt to earlier rules cannot create a second entry');
const unavailableRules = 'archived-price-book';
const unavailableKey = checkpointRecordKey(course, 'bike', environment, unavailableRules);
const unavailable = { ...old, score: { ...old.score, rulesRevision: unavailableRules, attemptId: 'archived-price-proof' } };
await applySaveSnapshot(snapshot(unavailableKey, unavailable));
await applySaveSnapshot(snapshot(unavailableKey, unavailable), { fromDisk: true });
const archive = personalResultHistory(course, 'bike', environment);
assert.equal(archive.filter(row => row.run.score?.attemptId === unavailable.score.attemptId).length, 1);
assert.equal(archive.find(row => row.run.score?.attemptId === unavailable.score.attemptId).reason, '规则未核实');
assert.deepEqual(archive.find(row => row.run.score?.attemptId === unavailable.score.attemptId).run.splits, old.splits);

for (const rulesRevision of ['ride-controls-v2', 'ride-controls-v4', 'ride-controls-v5', 'ride-controls-v6']) {
  const attemptId = 'previous-physics-run-' + rulesRevision;
  const previousPhysics = { ...old, score: { ...old.score, rulesRevision, attemptId } };
  const previousPhysicsKey = checkpointRecordKey(course, 'bike', environment, rulesRevision);
  await applySaveSnapshot(snapshot(previousPhysicsKey, previousPhysics));
  const previousRun = personalResultHistory(course, 'bike', environment).find(row => row.run.score?.attemptId === attemptId);
  assert.equal(previousRun?.reason, '玩法规则已变更');
  assert.deepEqual(previousRun.run.splits, old.splits);
  assert.equal(loadBest(course, 'bike', environment).time, 90500);
}

setPreferences({ ...getPreferences(), weather: 'day', traffic: 'sparse', collision: false, windSpeed: 0 });
const day = finish(course.medalTimes.gold - 100, 'day');
const award = day.lastRun.medals[0];
assert.equal(award.tier, 'gold');
assert.equal(award.thresholds.gold, course.medalTimes.gold);
const rainFast = finish(course.medalTimes.gold - 200, 'rain');
assert.equal(rainFast.lastRun.medals[0]?.tier, 'gold', 'Any compliant solo environment earns medals');
const currentRain = JSON.parse(storage.get(currentKey));
storage.set(currentKey, JSON.stringify({
  ...currentRain, medals: [{ ...award, time: currentRain.time - 1, thresholds: { gold: 92000, silver: 95000, bronze: 99000, author: 89000 },
    revision: 'medals-v1:89000:92000:95000:99000' }],
}));
assert.deepEqual(loadBest(course, 'bike', environment).medals, [], 'Tampered medal time faster than run is rejected');
storage.set(currentKey, JSON.stringify(currentRain));
const stricter = { ...course, medalTimes: { gold: award.time - 100, silver: award.time + 2000, bronze: award.time + 4000 } };
const afterThresholdChange = bestCourseAchievement(stricter);
assert.equal(afterThresholdChange.tier, 'gold', 'Holding a game-recorded medal does not depend on today’s threshold');
assert.equal(afterThresholdChange.medal.historical, true);
assert.equal(afterThresholdChange.medal.thresholds.gold, award.thresholds.gold);

const dayKey = checkpointRecordKey(course, 'bike', day.environmentKey);
const originalAwarded = JSON.parse(storage.get(dayKey));
const adjusted = new TimeTrial(stricter, stockBike);
adjusted.start({weather: 'day'}, { recordReplay: false, snapshot: { gameVersion: 'presentation-update' } });
const adjustedTime = award.time - 10;
adjusted.splits = stricter.gates.map((_, index, gates) => adjustedTime * index / (gates.length - 1));
adjusted.finishAt(adjustedTime);
assert.equal(adjusted.lastRun.medals[0].tier, 'silver');
assert.equal(checkpointRecordKey(stricter, 'bike', adjusted.environmentKey), dayKey);
const adjustedAwarded = JSON.parse(storage.get(dayKey));
assert.equal(adjustedAwarded.score.gameVersion, 'presentation-update');
assert.equal(adjustedAwarded.medals.length, 2);
for (const entries of [[originalAwarded, adjustedAwarded], [adjustedAwarded, originalAwarded]]) {
  storage.delete(dayKey);
  await applySaveSnapshot(snapshot(dayKey, entries[0]));
  await applySaveSnapshot(snapshot(dayKey, entries[1]));
  await applySaveSnapshot(snapshot(dayKey, originalAwarded));
  assert.equal(loadBest(course, 'bike', day.environmentKey).time, adjustedTime);
  assert.deepEqual(loadBest(course, 'bike', day.environmentKey).medals.map(receipt => [receipt.tier, receipt.revision]).sort(),
    adjustedAwarded.medals.map(receipt => [receipt.tier, receipt.revision]).sort());
}

storage.clear();
const preGroupedFast = { ...oldStyle, time: course.medalTimes.silver - 100,
  splits: oldStyle.splits.map((t, idx, arr) => idx === arr.length - 1 ? course.medalTimes.silver - 100 : t * ((course.medalTimes.silver - 100) / oldStyle.time)) };
storage.set(legacyCheckpointRecordKey(course, 'bike', day.environmentKey), JSON.stringify(preGroupedFast));
assert.equal(bestCourseAchievement(course).tier, 'silver', 'Legacy pre-3.0 ungrouped finish earns its medal in summary');

storage.clear();
const rainOnly = finish(course.medalTimes.gold - 50, 'rain');
const rainSummary = bestCourseAchievement(course);
assert.equal(rainSummary.tier, 'gold', 'Non-default compliant solo environment counts toward course medals');
assert.equal(rainSummary.currentTime, rainOnly.lastRun.time, 'Non-default compliant solo environment updates currentTime');
assert.deepEqual(coursePaintStats(), { goldPlus: 1, authorCount: 0 });

storage.clear();
const lazyProbeCourse = { ...course };
bestCourseAchievement(lazyProbeCourse);
for (const powered of ['ebike', 'chair', 'trail']) {
  assert.equal(hasVehicleBenchmark(lazyProbeCourse, powered), false,
    `bestCourseAchievement skips unused ${powered} physics benchmarks`);
}

const poweredTrial = new TimeTrial(course, stockBike, 'ebike');
poweredTrial.start({ weather: 'day' }, { recordReplay: false });
const authorTime = courseMedalThresholds(course, 'ebike').author - 100;
poweredTrial.splits = course.gates.map((_, index, gates) => authorTime * index / (gates.length - 1));
poweredTrial.finishAt(authorTime);
const poweredKey = checkpointRecordKey(course, 'ebike', poweredTrial.environmentKey);
const poweredRun = JSON.parse(storage.get(poweredKey));
const coldCourse = { ...course };
deferCourseBenchmarks(coldCourse);
const paintCourses = { szu: [coldCourse] };
const poweredStats = coursePaintStats(paintCourses);
assert.deepEqual(poweredStats, { goldPlus: 1, authorCount: 1 }, 'A saved non-bicycle award counts toward paint unlocks');
assert.equal(isPaintUnlocked('amethyst', poweredStats), true);
assert.equal(isPaintUnlocked('obsidian', poweredStats), true);
assert.ok(vehicles.every(vehicle => !hasVehicleBenchmark(coldCourse, vehicle)), 'A stored award must not generate replay or medal benchmarks');

storage.set(poweredKey, JSON.stringify({ ...poweredRun, unranked: true }));
assert.deepEqual(coursePaintStats(paintCourses), { goldPlus: 0, authorCount: 0 }, 'Unranked awards cannot unlock paint');
assert.ok(vehicles.every(vehicle => !hasVehicleBenchmark(coldCourse, vehicle)));
storage.clear();
storage.set(legacyCheckpointRecordKey(course, 'ebike'), JSON.stringify({ vehicle: 'ebike', time: authorTime, splits: poweredRun.splits }));
assert.deepEqual(coursePaintStats(paintCourses), poweredStats, 'A legacy result still earns its paint unlock through the current thresholds');
assert.ok(hasVehicleBenchmark(coldCourse, 'ebike'));
assert.equal(hasVehicleBenchmark(coldCourse, 'chair'), false);
assert.equal(hasVehicleBenchmark(coldCourse, 'trail'), false);
storage.clear();

const pauseTrial = empty();
pauseTrial.start({ weather: 'day' }, { recordReplay: false });
pauseTrial.paused = true;
assert.equal(pauseTrial.gameplay.setPaused(pauseTrial.attemptId, false), true);
assert.equal(pauseTrial.paused, false, 'gameplay.setPaused resynchronizes unpause even after direct paused mutation');
pauseTrial.abandon();

// Concurrent stale slower finishes must not overwrite faster disk records or corrupt in-memory best.
storage.clear();
const fastRun = finish(91000);
assert.equal(fastRun.record, true);
assert.equal(fastRun.best, 91000);
const fastKey = checkpointRecordKey(course, 'bike', fastRun.environmentKey);
const staleTab = empty();
staleTab.start({ weather: 'rain' }, { recordReplay: false });
staleTab.splits = course.gates.map((_, index, gates) => 94000 * index / (gates.length - 1));
staleTab.finishAt(94000);
assert.equal(staleTab.record, false, 'Slower concurrent finish must not claim a new record');
assert.equal(staleTab.best, 91000, 'Slower concurrent finish must sync in-memory best to faster persisted record');
assert.equal(readGroupedPersonalResult(storage.get(fastKey), fastKey, course).run.time, 91000);

// QuotaExceededError compacts replay samples to fit when possible, and when storage is completely full
// preserves disk truth, honest saveError/record/best flags, and surfaces unsaved best in snapshot backup.
const baseSetItem = backing.setItem;
let byteLimit = Infinity;
backing.setItem = (key, value) => {
  if (String(value).length > byteLimit) {
    const err = new Error('QuotaExceededError');
    err.name = 'QuotaExceededError';
    throw err;
  }
  return baseSetItem(key, value);
};
try {
  const sampleRun = empty();
  sampleRun.start({ weather: 'rain' }, { recordReplay: true });
  sampleRun.splits = course.gates.map((_, index, gates) => 89000 * index / (gates.length - 1));
  const paddedSamples = Array.from({ length: 600 }, (_, i) => [i * 50, i * 0.5, 0, i * 0.2, 0, 5, 0, 0]);
  sampleRun.replay = { finish: () => paddedSamples };
  const sampleRawSize = JSON.stringify({ runs: { [sampleRun.environmentKey]: { time: 89000, samples: paddedSamples } } }).length;
  byteLimit = Math.min(24000, Math.floor(sampleRawSize * 0.45));
  sampleRun.finishAt(89000);
  assert.equal(sampleRun.saveError, null, 'Quota pressure should succeed after compacting replay samples');
  assert.equal(sampleRun.best, 89000);
  assert.equal(readGroupedPersonalResult(storage.get(fastKey), fastKey, course).run.time, 89000);

  byteLimit = 0;
  const unsavedFaster = empty();
  unsavedFaster.start({ weather: 'rain' }, { recordReplay: false });
  unsavedFaster.splits = course.gates.map((_, index, gates) => 85000 * index / (gates.length - 1));
  unsavedFaster.finishAt(85000);
  assert.equal(unsavedFaster.saveError, 'quota');
  assert.equal(unsavedFaster.record, false, 'Full quota must not mark an unpersisted run as saved');
  assert.equal(unsavedFaster.best, 89000, 'Full quota leaves in-memory best aligned with disk record');
  assert.equal(readGroupedPersonalResult(storage.get(fastKey), fastKey, course).run.time, 89000);
  const emergencyBackup = await buildSaveSnapshot();
  assert.equal(readGroupedPersonalResult(emergencyBackup.storage[fastKey], fastKey, course).run.time, 85000,
    'Emergency save snapshot must include unsaved faster record');

  const freshLake = new TimeTrial(lake, stockBike);
  freshLake.start({ weather: 'rain' }, { recordReplay: false });
  const lakeKey = checkpointRecordKey(lake, 'bike', freshLake.environmentKey);
  freshLake.splits = lake.gates.map((_, index, gates) => 86000 * index / (gates.length - 1));
  freshLake.finishAt(86000);
  assert.equal(freshLake.saveError, 'quota');
  assert.equal(freshLake.record, false);
  assert.equal(freshLake.best, null);
  assert.equal(storage.get(lakeKey), undefined);
  const freshBackup = await buildSaveSnapshot();
  assert.equal(readGroupedPersonalResult(freshBackup.storage[lakeKey], lakeKey, lake).run.time, 86000);
  byteLimit = Infinity;
  const flushLake = new TimeTrial(lake, stockBike);
  flushLake.start({ weather: 'rain' }, { recordReplay: false });
  flushLake.splits = lake.gates.map((_, index, gates) => 84000 * index / (gates.length - 1));
  flushLake.finishAt(84000);
  const clearFast = empty();
  clearFast.start({ weather: 'rain' }, { recordReplay: false });
  clearFast.splits = course.gates.map((_, index, gates) => 83000 * index / (gates.length - 1));
  clearFast.finishAt(83000);
} finally {
  backing.setItem = baseSetItem;
  storage.clear();
}

// T02: Bounded gameplay session retention (10,000 cycles) + late-settlement deduplication.
{
  let seq = 0, settleCalls = 0, releaseCalls = 0, listenerCalls = 0;
  const session = createGameplaySession({ createId: () => `attempt-${++seq}` });
  session.subscribe(() => { listenerCalls++; });
  session.register('bench', req => ({
    profileId: 'personal',
    snapshot: { n: req.n, payload: 'x'.repeat(256) },
    start() {},
    settle() { settleCalls++; },
    release() { releaseCalls++; },
  }));
  const first = session.request('bench', { n: 1 });
  const r1 = session.finish(first.attemptId, 'completed', { ok: true });
  const r2 = session.finish(first.attemptId, 'failed', { ok: false });
  assert.equal(r1, r2, 'Duplicate finish in retention window must return exact original frozen result');
  assert.equal(settleCalls, 1);
  assert.equal(releaseCalls, 1);
  assert.equal(listenerCalls, 1);

  for (let i = 2; i <= 10_000; i++) {
    const attempt = session.request('bench', { n: i });
    assert.ok(attempt);
    session.cancel(attempt.attemptId, 'replaced-benchmark');
  }
  assert.equal(session.getResult(first.attemptId), null, 'Old attempts beyond MAX_RETAINED_RESULTS must be evicted');
  assert.equal(session.finish(first.attemptId, 'completed', { late: true }), null,
    'Late finish for evicted attempt must be an inert no-op');
  assert.equal(session.getResult(`attempt-${10_000 - MAX_RETAINED_RESULTS}`) , null);
  assert.equal(session.getResult('attempt-10000')?.snapshot.n, 10_000);
}

console.log('Personal score groups preserve raw splits, legacy times, attempt identities and earlier medal thresholds across scoped restore.');
