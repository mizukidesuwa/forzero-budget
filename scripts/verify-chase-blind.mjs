import assert from 'node:assert/strict';
import { getCourseVariant } from '../src/race/course-variants.js';
import { createDesktopHostLeases } from '../src/online/desktop-host.js';
import { BlindNav } from '../src/race/blind-nav.js';
import { ShadowChase } from '../src/race/chase.js';
import { LEGACY_RIDE_RULES_REVISION } from '../src/data/ride-controls.js';
import { scoreGroupKey } from '../src/race/score-group.js';
import { createRideSession, loadTravelDestination } from '../src/ui/ride-session.js';
import { applySaveSnapshot, buildSaveSnapshot } from '../src/ui/save-sync.js';
import {
  TimeTrial,
  blindNavRules,
  buildRidingScene,
  buildBike,
  chaseCourseKey,
  chaseRules,
  courseIsLoop,
  coursesByCampus,
  createBlindNav,
  createShadowChase,
  createWorldQuery,
  getActiveCampus,
  getActiveWeatherId,
  knownLaunchMode,
  loadBest,
  nearestCourierLandmark,
  relativeBearing,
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
assert.equal(knownLaunchMode('duel'), 'duel');
assert.equal(knownLaunchMode('chase'), 'chase');
assert.equal(knownLaunchMode('blind'), 'blind');
assert.equal(knownLaunchMode('turf-war'), 'solo');
assert.equal(knownLaunchMode(null), 'solo');
assert.ok(chaseRules.difficulties.standard.paceScale < 0.75, 'Standard runner must be slower than chaser');
assert.ok(chaseRules.difficulties.strong.paceScale < 0.85, 'Strong runner must still give chaser pace advantage');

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
if (loopCourse.campus !== 'szu') {
  setActiveCampus(loopCourse.campus);
  buildRidingScene(loopCourse.campus);
}
const loopBenchmark = vehicleBenchmark(loopCourse, 'bike').run;
setActiveCampus('szu');
buildRidingScene('szu');
assert.ok(p2pBenchmark?.samples?.length > 2, 'Point-to-point benchmark should have samples');
assert.ok(loopBenchmark?.samples?.length > 2, 'Loop benchmark should have samples');

// 1. ShadowChase lifecycle: headstart -> active -> ping -> flyover check -> catch -> storage isolation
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
  assert.ok(chase.lastPing?.position?.length === 3, 'Initial ping should exist');
  const overlay = chase.mapOverlay();
  assert.equal(overlay?.hideCourse, true);
  assert.ok(overlay?.chasePing, 'Overlay should expose chasePing');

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

  const pingAtBefore = chase.lastPing.atMs;
  sounds.length = 0;
  chase.tick(chaseRules.difficulties.standard.pingIntervalMs / 1000 + 0.05, rider, {
    playSound,
    landmarkAt: nearestCourierLandmark,
  });
  assert.equal(chase.phase, 'active');
  assert.ok(sounds.includes('ping'), 'Ping interval should trigger ping sound');
  assert.ok(chase.lastPing.atMs > pingAtBefore, 'Ping timestamp should advance');

  // Far away -> invisible & proximity 'far'
  assert.equal(chase.visible, false);
  assert.equal(chase.proximity, 'far');
  assert.equal(chase.visibleGhostPose(), null);

  // Within terrorDistance but outside revealDistance -> invisible & proximity 'near'
  rider.position = [
    chase.runnerPose.position[0] + (chaseRules.difficulties.standard.revealDistance + chaseRules.difficulties.standard.terrorDistance) * 0.5,
    chase.runnerPose.position[1],
    chase.runnerPose.position[2],
  ];
  chase.tick(0.05, rider, { playSound, landmarkAt: nearestCourierLandmark });
  assert.equal(chase.visible, false);
  assert.equal(chase.proximity, 'near');

  // Within revealDistance -> visible & locked, and within catchDistance horizontally but too high vertically -> NO catch
  rider.position = [
    chase.runnerPose.position[0] + 2,
    chase.runnerPose.position[1] + chaseRules.difficulties.standard.catchHeight + 1.5,
    chase.runnerPose.position[2],
  ];
  chase.tick(0.05, rider, { playSound, landmarkAt: nearestCourierLandmark });
  assert.equal(chase.visible, true);
  assert.equal(chase.proximity, 'locked');
  assert.ok(chase.visibleGhostPose(), 'Visible ghost pose should be emitted within revealDistance');
  assert.equal(chase.phase, 'active', 'Flyover vertical gap exceeding catchHeight must not trigger catch');

  // Close within both catchDistance and catchHeight -> caught
  rider.position = [
    chase.runnerPose.position[0] + 1,
    chase.runnerPose.position[1] + 0.5,
    chase.runnerPose.position[2],
  ];
  sounds.length = 0;
  chase.tick(0.05, rider, { playSound, landmarkAt: nearestCourierLandmark });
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
  rider.position = [...chase.runnerPose.position];
  chase.tick(0.05, rider);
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
  const jumpSec = (p2pBenchmark.time / 1000) / chaseRules.difficulties.strong.paceScale + 2;
  farRider.position = [5000, 0, 5000];
  chase.tick(jumpSec, farRider, { playSound: key => sounds.push(key) });
  assert.equal(chase.phase, 'escaped');
}

// 3. BlindNav weather save/restore, visibility flags, bell cooldown, hazard detection, storage isolation
{
  backing.clear();
  setActiveWeather('rain');
  assert.equal(getActiveWeatherId(), 'rain');

  const blind = createBlindNav();
  assert.deepEqual(blind.visibility(), {
    hideMinimap: false,
    hideBigMap: false,
    hideRoute: false,
    hideBrakeLine: false,
    showTouchBell: false,
  });

  // Enabled false -> enter does nothing
  assert.equal(blind.enter(getActiveWeatherId(), setActiveWeather), false);
  assert.equal(getActiveWeatherId(), 'rain');

  blind.setEnabled(true);
  assert.equal(blind.enter(getActiveWeatherId(), setActiveWeather), true);
  assert.equal(blind.active, true);
  assert.equal(getActiveWeatherId(), 'night');
  assert.deepEqual(blind.visibility(), {
    hideMinimap: true,
    hideBigMap: true,
    hideRoute: true,
    hideBrakeLine: true,
    showTouchBell: true,
  });

  // Relative bearing directions
  const rider = { position: [0, 0, 0], heading: 0, speed: 9.0, steering: 0.9, paved: true };
  assert.equal(relativeBearing(rider, [20, 0, 0]).label, '正前');
  assert.equal(relativeBearing(rider, [0, 0, 20]).label, '右侧');
  assert.equal(relativeBearing(rider, [-20, 0, 0]).label, '正后');
  assert.equal(relativeBearing(rider, [0, 0, -20]).label, '左侧');

  // Bell pulse and cooldown (updated 2000ms cooldown / 3500ms pulse)
  assert.equal(blindNavRules.bellCooldownMs, 2000);
  assert.equal(blindNavRules.bellPulseMs, 3500);
  const firstBell = blind.triggerBell(1000, rider, { position: [0, 0, 35], label: '演会厅' });
  assert.equal(firstBell.triggered, true);
  assert.equal(firstBell.bearing.label, '右侧');
  assert.equal(firstBell.bearing.distance, 35);
  assert.equal(blind.bellPulseUntilMs, 1000 + blindNavRules.bellPulseMs);

  // Active bell echo must never be overwritten by hazard tick
  const sounds = [];
  assert.equal(blind.tick(2200, rider, szuQuery, 'szu', key => sounds.push(key)), null, 'Bell pulse window must suppress hazards');

  // Cooldown press extends pulse instead of dropping to warning
  const blockedBell = blind.triggerBell(2200, rider, { position: [0, 0, 35], label: '演会厅' });
  assert.equal(blockedBell.triggered, false);
  assert.ok(blockedBell.cooldownMs > 0);
  assert.ok(blind.bellPulseUntilMs >= 2200 + 1500);

  const secondBell = blind.triggerBell(1000 + blindNavRules.bellCooldownMs + 1, rider, { position: [30, 0, 0], label: '南门' });
  assert.equal(secondBell.triggered, true);
  assert.equal(secondBell.bearing.label, '正前');

  // Hazard audio probe fires only after bell pulse expires, and triggerBell clears active hazard immediately
  const hazard = blind.tick(10_000, rider, szuQuery, 'szu', key => sounds.push(key));
  assert.ok(hazard, 'Sharp turn at speed should report a blind navigation hazard');
  assert.ok(sounds.includes('hazard'));
  assert.equal(blind.tick(10_500, rider, szuQuery, 'szu', key => sounds.push(key)), null, 'Hazard cooldown should suppress immediate repeat');
  blind.triggerBell(10_600, rider, { position: [30, 0, 0], label: '南门' });
  assert.equal(blind.hazardLabel, '', 'Pressing bell must immediately clear any displayed hazard');
  assert.equal(blind.hazardUntilMs, -Infinity);

  blind.clearBellPulse();
  assert.equal(blind.bellTarget, null, 'Passing checkpoint clearBellPulse resets target');
  assert.equal(blind.bellPulseUntilMs, -Infinity);
  assert.equal(blind.bellCooldownUntilMs, -Infinity);

  // A real Night finish writes progress once and leaves the standard best clean.
  const trial = new TimeTrial(p2pCourse, stockBike, 'bike', szuQuery);
  let progress;
  function finishBlind(time) {
    const onTerminal = (result, event, profile) => { progress = blind.recordClear(result, event, profile); };
    assert.notEqual(trial.start({ weather: 'night' }, { mode: 'blind', onTerminal }), false);
    trial.splits = p2pCourse.gates.map((_, index) => time * index / (p2pCourse.gates.length - 1));
    return trial.finishAt(time);
  }
  const clear = finishBlind(42_000);
  assert.deepEqual(progress, { clears: 1, isBest: true, bestMs: 42_000 });
  assert.equal(trial.phase, 'done');
  assert.equal(trial.lastRun.unranked, true);
  assert.equal(trial.lastRun.blind, true);
  assert.equal(loadBest(p2pCourse, 'bike'), null, 'Blind TimeTrial run must not write standard best');
  trial.freeRide();
  trial.setBike(buildBike('glue'));
  assert.equal(finishBlind(30_000).facts.nightEligible, false);
  assert.deepEqual(progress, { clears: 1, isBest: false, bestMs: null });
  assert.equal(JSON.parse(backing.get(blindNavRules.storageKey)).bestByKey[scoreGroupKey('night', clear.snapshot)], 42_000);

  // Leave restores previous weather
  assert.equal(blind.leave(setActiveWeather), true);
  assert.equal(blind.active, false);
  assert.equal(getActiveWeatherId(), 'rain');
}

// Gameplay results settle a normal night launch without rendering.
{
  backing.clear();
  BlindNav.refreshProgress();
  setActiveWeather('day');
  const trial = new TimeTrial(p2pCourse, stockBike, 'bike', szuQuery);
  const ride = createRideSession({ race: trial, clearInput: () => {} });
  const startNight = () => {
    assert.notEqual(trial.start({ weather: 'night' }, ride.timedContext('blind')), false);
    assert.equal(BlindNav.active, true);
    return trial.attemptId;
  };
  const finish = (attemptId, time) => {
    trial.splits = p2pCourse.gates.map((_, index) => time * index / (p2pCourse.gates.length - 1));
    return trial.finishAt(time, attemptId);
  };
  const first = startNight();
  const clear = finish(first, 89_017);
  assert.equal(clear.status, 'completed');
  assert.equal(clear.facts.nightEligible, true);
  assert.equal(clear.facts.personalEligible, false);
  assert.equal(trial.blindResult.bestMs, 89_017);
  assert.ok(Object.isFrozen(clear.facts.splitsMs) && Object.isFrozen(clear.snapshot.parts));
  assert.deepEqual(clear.snapshot.parts, { tyres: 'stock', gears: 'stock', brakes: 'stock', frame: 'stock', sprint: 'stock' });
  assert.equal(JSON.parse(backing.get(blindNavRules.storageKey)).clears, 1);
  const group = scoreGroupKey('night', clear.snapshot);
  assert.deepEqual(BlindNav.progress.attempts[first], { group, timeMs: 89_017, splitsMs: clear.facts.splitsMs });
  assert.deepEqual(BlindNav.recordClear(clear, p2pCourse), { clears: 1, bestMs: 89_017, isBest: false });
  assert.equal(BlindNav.active, false);
  assert.equal(getActiveWeatherId(), 'day');
  assert.ok(![...backing.keys()].some(key => key.startsWith('checkpoints:')));

  const cancelled = startNight();
  trial.freeRide();
  trial.setBike(buildBike('glue'));
  const illegal = startNight();
  assert.equal(trial.finishAt(87_000, cancelled).status, 'cancelled');
  assert.equal(trial.finishAt(87_000, first), clear);
  assert.equal(trial.attemptId, illegal);
  assert.equal(trial.phase, 'count');
  assert.equal(finish(illegal, 86_000).facts.nightEligible, false);
  trial.freeRide();
  trial.setBike(stockBike);
  trial.raceMode = 'duel';
  const ai = startNight();
  assert.equal(finish(ai, 85_000).facts.hasAi, true);
  const progress = JSON.parse(backing.get(blindNavRules.storageKey));
  assert.equal(progress.clears, 1);
  assert.deepEqual(Object.values(progress.bestByKey), [89_017]);
  assert.equal(trial.gameplay.getResult(first), clear);

  const current = await buildSaveSnapshot();
  const oldKey = `${p2pCourse.campus}:${p2pCourse.id}:bike:${clear.snapshot.environmentKey}`;
  const oldGroup = scoreGroupKey('night', { ...clear.snapshot, rulesRevision: LEGACY_RIDE_RULES_REVISION });
  const oldSplits = trial.event.gates.map((_, index) => 88_000 * (index / (trial.event.gates.length - 1)) ** 1.1);
  const oldId = '1'.repeat(32);
  const legacy = { ...current, storage: { [blindNavRules.storageKey]: JSON.stringify({
    clears: 2, bestByKey: { [oldKey]: 87_000 },
  }) } };
  const old = { ...current, storage: { [blindNavRules.storageKey]: JSON.stringify({
    clears: 1, legacyClears: 0,
    attempts: { [oldId]: { group: oldGroup, timeMs: 88_000, splitsMs: oldSplits } },
  }) } };
  for (const [firstSave, secondSave] of [[old, current], [current, old]]) {
    backing.clear();
    BlindNav.refreshProgress();
    await applySaveSnapshot(legacy, { preferIncoming: true });
    assert.deepEqual(BlindNav.progress.bestByKey, { [oldKey]: 87_000 });
    assert.equal(BlindNav.progress.clears, 2);
    await applySaveSnapshot(firstSave, { preferIncoming: true });
    await applySaveSnapshot(secondSave, { fromDisk: true });
    await applySaveSnapshot(old, { preferIncoming: true });
    await applySaveSnapshot(current, { preferIncoming: true });
    await applySaveSnapshot(legacy, { preferIncoming: true });
    BlindNav.refreshProgress();
    const restored = BlindNav.progress;
    assert.equal(restored.clears, 4);
    assert.deepEqual(restored.bestByKey, { [group]: 89_017, [oldGroup]: 88_000, [oldKey]: 87_000 });
    assert.deepEqual(restored.attempts[oldId].splitsMs, oldSplits);
    assert.deepEqual(restored.attempts[first].splitsMs, clear.facts.splitsMs);
  }
  trial.freeRide();
  trial.raceMode = 'solo';
  const next = startNight();
  finish(next, 88_910);
  assert.deepEqual(trial.blindResult, { clears: 5, bestMs: 88_910, isBest: true });
  assert.equal(BlindNav.progress.bestByKey[oldGroup], 88_000);
}

// Room ownership and a failed destination load cannot reset a later activity.
{
  const originalBike = buildBike('race');
  const trial = new TimeTrial(p2pCourse, originalBike, 'ebike', szuQuery);
  let cleared = 0;
  const ride = createRideSession({ race: trial, clearInput: () => cleared++ });
  trial.start({ weather: 'night' }, ride.timedContext('blind'));
  const nightId = trial.attemptId;
  const firstRoom = ride.enterRoom();
  assert.equal(trial.gameplay.getResult(nightId).status, 'cancelled');
  assert.equal(BlindNav.active, false);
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

// 4. Combo mode: ShadowChase + BlindNav simultaneously
{
  setActiveWeather('sunset');
  const chase = createShadowChase();
  const blind = createBlindNav();
  blind.setEnabled(true);
  chase.start({
    event: p2pCourse,
    vehicle: 'bike',
    difficulty: 'standard',
    reference: p2pBenchmark,
    campus: 'szu',
  });
  blind.enter(getActiveWeatherId(), setActiveWeather);
  assert.equal(chase.active, true);
  assert.equal(blind.active, true);
  assert.equal(getActiveWeatherId(), 'night');
  chase.stop();
  blind.leave(setActiveWeather);
  assert.equal(chase.active, false);
  assert.equal(blind.active, false);
  assert.equal(getActiveWeatherId(), 'sunset');
}

// The real record writers keep course variants separate and round-trip through a backup.
{
  backing.clear();
  const twoLaps = getCourseVariant(loopCourse,{direction:'forward',laps:2});
  const reverse = getCourseVariant(loopCourse,{direction:'reverse',laps:1});
  ShadowChase.refreshProgress();
  BlindNav.refreshProgress();
  for (const [event,time] of [[loopCourse,94_894],[twoLaps,188_164],[reverse,104_650]]) {
    Object.assign(ShadowChase,{phase:'active',event,vehicle:'bike',elapsedMs:time,unranked:false});
    ShadowChase.finishCaught();
    assert.equal(ShadowChase.bestMs,time);
    const race = new TimeTrial(event, stockBike, 'bike', szuQuery);
    const ride = createRideSession({ race, clearInput() {} });
    assert.notEqual(race.start({ weather: 'night' }, ride.timedContext('blind')), false);
    race.splits = event.gates.map((_, index) => time * index / (event.gates.length - 1));
    const result = race.finishAt(time);
    assert.equal(race.blindResult.bestMs, time);
    assert.equal(BlindNav.progress.bestByKey[scoreGroupKey('night', result.snapshot)], time);
  }
  const backup = await buildSaveSnapshot();
  assert.equal(JSON.parse(backup.storage[chaseRules.storageKey]).wins,3);
  assert.equal(JSON.parse(backup.storage[blindNavRules.storageKey]).clears,3);
  backing.clear();
  ShadowChase.refreshProgress();
  BlindNav.refreshProgress();
  await applySaveSnapshot(backup,{preferIncoming:true});
  assert.equal(ShadowChase.progress.wins,3);
  assert.equal(ShadowChase.progress.attempts,3);
  assert.equal(BlindNav.progress.clears,3);
  assert.deepEqual(Object.values(ShadowChase.progress.bestByKey),[94_894,188_164,104_650]);
  assert.deepEqual(Object.values(BlindNav.progress.bestByKey),[94_894,188_164,104_650]);
}

console.log('Shadow Chase and Blind Nav passed, including per-variant records and backup restoration.');
