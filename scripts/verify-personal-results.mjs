import assert from 'node:assert/strict';
import { bindGameplayProfile } from '../src/core/gameplay-profiles.js';
import { LEGACY_RIDE_RULES_REVISION, RIDE_RULES_REVISION } from '../src/data/ride-controls.js';
import { readGroupedPersonalResult } from '../src/race/personal-results.js';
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

console.log('Personal score groups preserve raw splits, legacy times, attempt identities and earlier medal thresholds across scoped restore.');
