import assert from 'node:assert/strict';
import { getCourseVariant } from '../src/race/course-variants.js';
import { createDesktopHostLeases } from '../src/online/desktop-host.js';
import { archivedNightProgressKey, parseNightProgress } from '../src/race/night-results.js';
import { ShadowChase } from '../src/race/chase.js';
import { LEGACY_RIDE_RULES_REVISION } from '../src/data/ride-controls.js';
import { scoreGroupKey } from '../src/race/score-group.js';
import { createRideSession, loadTravelDestination } from '../src/ui/ride-session.js';
import { applySaveSnapshot, buildSaveSnapshot } from '../src/ui/save-sync.js';
import {
  TimeTrial,
  buildRidingScene,
  buildBike,
  chaseCourseKey,
  chaseRules,
  courseIsLoop,
  coursesByCampus,
  createShadowChase,
  createWorldQuery,
  getActiveCampus,
  getActiveWeatherId,
  knownLaunchMode,
  loadBest,
  nearestCourierLandmark,
  sampleChaseRunner,
  setActiveCampus,
  setActiveWeather,
  setStorage,
  stockBike,
  vehicleBenchmark,
  worldState,
} from '../src/test-exports.js';

const backing = new Map();
setStorage({
  get length() { return backing.size; },
  key: index => [...backing.keys()][index] ?? null,
  getItem: key => (backing.has(key) ? backing.get(key) : null),
  setItem: (key, value) => backing.set(key, String(value)),
  removeItem: key => backing.delete(key),
});

assert.equal(knownLaunchMode('solo'), 'solo');
assert.equal(knownLaunchMode('team'), 'team');
assert.equal(knownLaunchMode('duel'), 'team');
assert.equal(knownLaunchMode('chase'), 'chase');
assert.equal(knownLaunchMode('blind'), 'solo');
assert.equal(knownLaunchMode('blind-random'), 'solo');
assert.equal(knownLaunchMode('turf-war'), 'solo');
assert.equal(knownLaunchMode(null), 'solo');

setActiveCampus('szu');
buildRidingScene('szu');
const szuQuery = createWorldQuery('szu');

const szuCourses = coursesByCampus.szu;
const allCourses = [...coursesByCampus.szu, ...coursesByCampus.ucl, ...coursesByCampus.shunde];
const loopCourse = allCourses.find(c => courseIsLoop(c));
const p2pCourse = szuCourses.find(c => !courseIsLoop(c));
assert.ok(loopCourse, 'Expected at least one loop course across campuses');
assert.ok(p2pCourse, 'Expected at least one SZU point-to-point course');

// A late room teardown is harmless, and a new room cannot race an in-flight desktop stop.
{
  const calls = [];
  let stopped;
  const host = createDesktopHostLeases({
    start: async () => { calls.push('start'); },
    stop: () => new Promise(resolve => { calls.push('stop'); stopped = resolve; }),
  });
  const old = host.acquire();
  await old.started;
  const next = host.acquire();
  await host.release(old.lease);
  assert.deepEqual(calls, ['start', 'start']);
  const teardown = host.release(next.lease);
  await Promise.resolve();
  assert.deepEqual(calls, ['start', 'start', 'stop']);
  const after = host.acquire();
  await Promise.resolve();
  assert.deepEqual(calls, ['start', 'start', 'stop']);
  stopped();
  await teardown;
  await after.started;
  assert.deepEqual(calls, ['start', 'start', 'stop', 'start']);
}

const p2pBenchmark = vehicleBenchmark(p2pCourse, 'bike').run;
const p2pMedals = vehicleBenchmark(p2pCourse, 'bike').medals;
if (loopCourse.campus !== 'szu') {
  setActiveCampus(loopCourse.campus);
  buildRidingScene(loopCourse.campus);
}
const loopBenchmark = vehicleBenchmark(loopCourse, 'bike').run;
setActiveCampus('szu');
buildRidingScene('szu');
assert.ok(p2pBenchmark?.samples?.length > 2, 'Point-to-point benchmark should have samples');
assert.ok(loopBenchmark?.samples?.length > 2, 'Loop benchmark should have samples');

// 1. Shadow Chase lifecycle, observed sightings, continuous lock and ranked storage isolation
{
  backing.clear();
  const chase = createShadowChase();
  const sounds = [];
  const playSound = key => sounds.push(key);

  const started = chase.start({
    event: p2pCourse,
    vehicle: 'bike',
    difficulty: 'standard',
    reference: p2pBenchmark,
    targetMs: p2pMedals.gold,
    runnerProfile: { name: 'Benchmark Runner', vehicle: 'bike' },
    unranked: false,
    campus: 'szu',
    landmarkAt: nearestCourierLandmark,
  });
  assert.equal(started, true);
  assert.equal(chase.phase, 'headstart');
  assert.equal(chase.isRunning(), true);
  assert.equal(chase.active, true);
  assert.equal(chase.headStartTotalSec, chaseRules.difficulties.standard.countdownSec);
  assert.ok(chase.runnerElapsedMs > 0 && chase.runnerElapsedMs <= p2pBenchmark.time * 0.28 + 1, 'Runner must spawn ahead on the course');
  assert.equal(chase.paceScale, p2pBenchmark.time / p2pMedals.gold, 'The runner advances at the selected reference pace');
  assert.equal(chase.lastPing, null, 'No radar location before a sighting');
  const overlay = chase.mapOverlay();
  assert.equal(overlay?.hideCourse, true);
  assert.equal(overlay?.chasePing, null, 'The map hides the course and has no unobserved ping');

  const rider = {
    position: [p2pCourse.gates[0].p[0] + 1000, p2pCourse.gates[0].p[1], p2pCourse.gates[0].p[2] + 1000],
    heading: 0,
    speed: 0,
    yawRate: 0,
    throttle: 0,
    brake: 0,
  };

  for (let i = 0; i < chase.headStartTotalSec; i += 1) {
    chase.tick(1.0, rider, { playSound, landmarkAt: nearestCourierLandmark });
  }
  assert.equal(chase.phase, 'active');
  assert.ok(sounds.includes('go'), 'Transition out of headstart must emit go sound');
  assert.ok(sounds.includes('countdown'), 'Headstart seconds must emit countdown sound');

  const sample = (distance, { height = 0, blocked = false } = {}) => {
    const dt = .05;
    const next = sampleChaseRunner(p2pCourse, p2pBenchmark, chase.runnerElapsedMs + dt * 1000 * chase.paceScale);
    rider.position = [next.position[0] + distance, next.position[1] + height, next.position[2]];
    return chase.tick(dt, rider, { playSound, landmarkAt: nearestCourierLandmark, query: { buildingAt: () => blocked } });
  };
  sounds.length = 0;
  chase.tick(4, rider, { playSound, landmarkAt: nearestCourierLandmark });
  assert.equal(chase.phase, 'active');
  assert.equal(chase.lastPing, null, 'Waiting does not reveal the hidden runner');

  // Far away -> invisible & proximity 'far'
  assert.equal(chase.visible, false);
  assert.equal(chase.proximity, 'far');
  assert.equal(chase.visibleGhostPose(), null);

  sample(12);
  assert.equal(chase.visible, true);
  assert.equal(chase.proximity, 'locked');
  assert.ok(chase.visibleGhostPose(), 'Visible ghost pose should be emitted within revealDistance');
  const sighting = chase.lastPing;
  assert.ok(sighting?.position?.length === 3);
  sample(2, { height: chaseRules.catchHeight + 1.5 });
  assert.equal(chase.visible, false);
  assert.equal(chase.phase, 'active', 'Flyover vertical gap exceeding catchHeight must not trigger catch');
  assert.deepEqual(chase.mapOverlay().chasePing.position, sighting.position, 'Map retains last sight instead of tracking through the deck');

  sample(.6, { blocked: true });
  assert.equal(chase.visible, false);
  assert.equal(chase.phase, 'active', 'Even immediate contact cannot catch through a wall');
  assert.equal(chase.lastPing, sighting);

  sample(2);
  assert.ok(chase.lockMs > 0);
  assert.equal(chase.phase, 'active', 'A single close frame does not catch the runner');
  sample(2, { blocked: true });
  assert.equal(chase.lockMs, 0, 'Occlusion resets the continuous lock');

  sounds.length = 0;
  for (let i = 0; i < chaseRules.lockDurationMs / 50; i++) sample(2);
  assert.equal(chase.phase, 'caught');
  assert.ok(sounds.includes('catch'));
  assert.equal(chase.progress.wins, 1);
  assert.equal(chase.progress.attempts, 1);
  assert.equal(chase.isBest, true);
  assert.ok(chase.progress.bestByKey[chaseCourseKey(p2pCourse, 'bike')] > 0);
  assert.equal(loadBest(p2pCourse, 'bike'), null, 'ShadowChase must never overwrite standard TimeTrial best');

  // Unranked chase does not write wins/best
  const prevWins = chase.progress.wins;
  const prevAttempts = chase.progress.attempts;
  chase.start({
    event: p2pCourse,
    vehicle: 'bike',
    difficulty: 'standard',
    reference: p2pBenchmark,
    unranked: true,
    campus: 'szu',
  });
  for (let i = 0; i < chase.headStartTotalSec; i += 1) chase.tick(1.0, rider);
  sample(.4);
  assert.equal(chase.phase, 'caught');
  assert.equal(chase.progress.wins, prevWins);
  assert.equal(chase.progress.attempts, prevAttempts);
}

// 2. Loop course 2-lap escape vs P2P single-run escape + rejoin penalty
{
  const midLoop = sampleChaseRunner(loopCourse, loopBenchmark, loopBenchmark.time * 1.15, loopCourse.campus);
  assert.ok(midLoop && midLoop.escaped === false, 'Loop chase runner should not escape after lap 1');
  const endLoop = sampleChaseRunner(loopCourse, loopBenchmark, loopBenchmark.time * chaseRules.loopLaps + 100, loopCourse.campus);
  assert.equal(endLoop.escaped, true, 'Loop chase runner should escape after loopLaps');

  const endP2p = sampleChaseRunner(p2pCourse, p2pBenchmark, p2pBenchmark.time + 10, 'szu');
  assert.equal(endP2p.escaped, true, 'Point-to-point chase runner should escape at finish');

  const chase = createShadowChase();
  chase.start({
    event: p2pCourse,
    vehicle: 'bike',
    difficulty: 'strong',
    reference: p2pBenchmark,
    campus: 'szu',
  });
  const farRider = { position: [5000, 0, 5000], heading: 0, speed: 5, yawRate: 1, throttle: 1, brake: 0 };
  for (let i = 0; i < chase.headStartTotalSec; i += 1) chase.tick(1.0, farRider);
  const beforeElapsed = chase.elapsedMs;
  const sounds = [];
  const rejoined = chase.rejoin(farRider, szuQuery, key => sounds.push(key));
  assert.equal(rejoined, true);
  assert.ok(sounds.includes('rejoin'));
  assert.equal(chase.elapsedMs, beforeElapsed + chaseRules.rejoinPenaltyMs);
  assert.equal(farRider.speed, 0);

  // Advance beyond escape time
  const jumpSec = (p2pBenchmark.time / 1000) / chase.paceScale + 2;
  farRider.position = [5000, 0, 5000];
  chase.tick(jumpSec, farRider, { playSound: key => sounds.push(key) });
  assert.equal(chase.phase, 'escaped');
}

// Ordinary night timing uses personal records. Archived Night Blind results still merge on import.
{
  backing.clear();
  setActiveWeather('day');
  const trial = new TimeTrial(p2pCourse, stockBike, 'bike', szuQuery);
  const ride = createRideSession({ race: trial, clearInput: () => {} });
  const startNight = () => {
    assert.notEqual(trial.start({ weather: 'night' }, ride.timedContext('solo')), false);
    assert.equal(getActiveWeatherId(), 'night');
    return trial.attemptId;
  };
  const finish = (attemptId, time) => {
    trial.splits = p2pCourse.gates.map((_, index) => time * index / (p2pCourse.gates.length - 1));
    return trial.finishAt(time, attemptId);
  };
  const first = startNight();
  const clear = finish(first, 89_017);
  assert.equal(clear.status, 'completed');
  assert.equal(clear.facts.personalEligible, true);
  assert.ok(Object.isFrozen(clear.facts.splitsMs) && Object.isFrozen(clear.snapshot.parts));
  assert.deepEqual(clear.snapshot.parts, { tyres: 'stock', gears: 'stock', brakes: 'stock', frame: 'stock', sprint: 'stock' });
  assert.equal(loadBest(p2pCourse, 'bike', clear.snapshot.environmentKey)?.time, 89_017);
  assert.equal(backing.has(archivedNightProgressKey), false);

  const cancelled = startNight();
  trial.freeRide();
  trial.setBike(buildBike('glue'));
  const illegal = startNight();
  assert.equal(trial.finishAt(87_000, cancelled).status, 'cancelled');
  assert.equal(trial.finishAt(87_000, first), clear);
  assert.equal(trial.attemptId, illegal);
  assert.equal(trial.phase, 'count');
  assert.equal(finish(illegal, 86_000).facts.personalEligible, false);
  trial.freeRide();
  trial.setBike(stockBike);
  trial.raceMode = 'team';
  trial.aiCount = 1;
  const ai = startNight();
  assert.equal(finish(ai, 85_000).facts.hasAi, true);
  assert.equal(backing.has(archivedNightProgressKey), false);
  assert.equal(trial.gameplay.getResult(first), clear);

  const backup = await buildSaveSnapshot();
  const group = scoreGroupKey('night', clear.snapshot);
  const oldKey = [p2pCourse.campus, p2pCourse.id, 'bike', clear.snapshot.environmentKey].join(':');
  const oldGroup = scoreGroupKey('night', { ...clear.snapshot, rulesRevision: LEGACY_RIDE_RULES_REVISION });
  const oldSplits = trial.event.gates.map((_, index) => 88_000 * (index / (trial.event.gates.length - 1)) ** 1.1);
  const oldId = '1'.repeat(32);
  const savedId = '2'.repeat(32);
  const archivedSave = progress => ({ ...backup, storage: { [archivedNightProgressKey]: JSON.stringify(progress) } });
  const readArchive = () => parseNightProgress(backing.get(archivedNightProgressKey));
  const legacy = archivedSave({ clears: 2, bestByKey: { [oldKey]: 87_000 } });
  const old = archivedSave({ clears: 1, legacyClears: 0,
    attempts: { [oldId]: { group: oldGroup, timeMs: 88_000, splitsMs: oldSplits } } });
  const current = archivedSave({ clears: 1, legacyClears: 0,
    attempts: { [savedId]: { group, timeMs: 89_017, splitsMs: clear.facts.splitsMs } } });
  for (const [firstSave, secondSave] of [[old, current], [current, old]]) {
    backing.clear();
    await applySaveSnapshot(legacy, { preferIncoming: true });
    assert.deepEqual(readArchive().bestByKey, { [oldKey]: 87_000 });
    assert.equal(readArchive().clears, 2);
    await applySaveSnapshot(firstSave, { preferIncoming: true });
    await applySaveSnapshot(secondSave, { fromDisk: true });
    await applySaveSnapshot(old, { preferIncoming: true });
    await applySaveSnapshot(current, { preferIncoming: true });
    await applySaveSnapshot(legacy, { preferIncoming: true });
    const restored = readArchive();
    assert.equal(restored.clears, 4);
    assert.deepEqual(restored.bestByKey, { [group]: 89_017, [oldGroup]: 88_000, [oldKey]: 87_000 });
    assert.deepEqual(restored.attempts[oldId].splitsMs, oldSplits);
    assert.deepEqual(restored.attempts[savedId].splitsMs, clear.facts.splitsMs);
    assert.equal((await buildSaveSnapshot()).storage[archivedNightProgressKey], backing.get(archivedNightProgressKey));
  }
  trial.freeRide();
  setActiveWeather('day');
}

// Room ownership and a failed destination load cannot reset a later activity.
{
  const originalBike = buildBike('race');
  const trial = new TimeTrial(p2pCourse, originalBike, 'ebike', szuQuery);
  let cleared = 0;
  const ride = createRideSession({ race: trial, clearInput: () => cleared++ });
  trial.start({}, ride.timedContext('solo'));
  const timedId = trial.attemptId;
  const firstRoom = ride.enterRoom();
  assert.equal(trial.gameplay.getResult(timedId).status, 'cancelled');
  trial.setVehicle('bike');
  trial.setBike(stockBike);
  assert.equal(ride.leaveRoom(firstRoom), true);
  assert.equal(trial.bike, originalBike);
  assert.equal(trial.vehicle, 'ebike');
  const afterFirstLeave = cleared;
  assert.equal(ride.leaveRoom(firstRoom), false);
  assert.equal(cleared, afterFirstLeave);
  const secondRoom = ride.enterRoom();
  trial.setVehicle('bike');
  assert.equal(ride.leaveRoom(firstRoom), false);
  assert.equal(trial.vehicle, 'bike');
  assert.equal(ride.leaveRoom(secondRoom), true);
  assert.equal(trial.vehicle, 'ebike');

  const previous = { campus: getActiveCampus(), obstacles: worldState.ridingObstacles, revision: worldState.trafficSceneRevision };
  assert.throws(() => loadTravelDestination('ucl', () => {
    assert.equal(getActiveCampus(), 'ucl');
    assert.notEqual(worldState.ridingObstacles, previous.obstacles);
    throw new Error('destination upload failed');
  }), /destination upload failed/);
  assert.equal(getActiveCampus(), previous.campus);
  assert.equal(worldState.ridingObstacles, previous.obstacles);
  assert.equal(worldState.trafficSceneRevision, previous.revision);
}

// Shadow Chase keeps course variants separate through backup and restore.
{
  backing.clear();
  const twoLaps = getCourseVariant(loopCourse, { direction: 'forward', laps: 2 });
  const reverse = getCourseVariant(loopCourse, { direction: 'reverse', laps: 1 });
  ShadowChase.refreshProgress();
  for (const [event, time] of [[loopCourse, 94_894], [twoLaps, 188_164], [reverse, 104_650]]) {
    Object.assign(ShadowChase, { phase: 'active', event, vehicle: 'bike', elapsedMs: time, unranked: false });
    ShadowChase.finishCaught();
    assert.equal(ShadowChase.bestMs, time);
  }
  const backup = await buildSaveSnapshot();
  assert.equal(JSON.parse(backup.storage[chaseRules.storageKey]).wins, 3);
  backing.clear();
  ShadowChase.refreshProgress();
  await applySaveSnapshot(backup, { preferIncoming: true });
  assert.equal(ShadowChase.progress.wins, 3);
  assert.equal(ShadowChase.progress.attempts, 3);
  assert.deepEqual(Object.values(ShadowChase.progress.bestByKey), [94_894, 188_164, 104_650]);
}

// Dynamic road-network evader for SZU / UCL solo Shadow Chase
{
  const { networkForCampus } = await import('../src/world/seed-courses.js');
  const net = networkForCampus('szu');
  assert.ok(net);
  const chase = createShadowChase();
  assert.equal(chase.start({
    event: loopCourse, vehicle: 'bike', difficulty: 'strong',
    reference: loopCourse.benchmark, targetMs: 60_000, campus: 'szu', network: net, seed: 42,
  }), true);
  for (let i = 0; i < 36; i++) chase.tick(.1, { position: [0, 0, 0], heading: 0, speed: 0 }, {});
  assert.equal(chase.phase, 'active');
  const farPos = chase.runnerPose.position.slice();
  const prevDist = Math.hypot(farPos[0], farPos[2]);
  for (let i = 0; i < 40; i++) chase.tick(.25, { position: farPos, heading: 0, speed: 8 }, {});
  const nextPos = chase.runnerPose.position;
  assert.ok(Math.hypot(nextPos[0] - farPos[0], nextPos[2] - farPos[2]) > 20, 'Network evader moves away from approaching hunter');
  assert.ok(prevDist >= 0);

  // Catch at close unobstructed distance
  const closeRider = { position: [...nextPos], heading: 0, speed: 8 };
  for (let i = 0; i < 15 && chase.phase === 'active'; i++) {
    closeRider.position = [...chase.runnerPose.position];
    chase.tick(.1, closeRider, {});
  }
  assert.equal(chase.phase, 'caught');
  chase.stop();
}

console.log('Shadow Chase, ordinary night timing and archived Night Blind backup restoration passed.');
