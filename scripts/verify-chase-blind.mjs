import assert from 'node:assert/strict';
import { getCourseVariant } from '../src/race/course-variants.js';
import { createDesktopHostLeases } from '../src/online/desktop-host.js';
import { BlindNav, nightBellTarget } from '../src/race/blind-nav.js';
import { ShadowChase } from '../src/race/chase.js';
import { LEGACY_RIDE_RULES_REVISION } from '../src/data/ride-controls.js';
import { scoreGroupKey } from '../src/race/score-group.js';
import { createNightCheckpointReflector } from '../src/render/scene-upload.js';
import { randomNightCourse } from '../src/world/seed-courses.js';
import { seedRandom } from '../src/race/seed-code.js';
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

{
  const random = seedRandom('night test');
  const first = randomNightCourse('szu', null, random);
  const second = randomNightCourse('szu', first, random);
  assert.ok(first?.seed && second?.seed, 'Two playable seed courses');
  assert.notDeepEqual(first.gates.map(gate => gate.p), second.gates.map(gate => gate.p), 'A new seed changes the route');
  const gate = { distance: 50, p: [50, 0, 0], name: 'QA checkpoint' };
  const bend = { entry: { distance: 15, p: [15, 0, 0], f: [1, 0, 0] }, exit: { f: [0, 0, 1] } };
  const race = { phase: 'race', nextGate: 1, progressEstimate: 0, onGuide: true,
    event: { gates: [null, gate], corners: [bend] } };
  assert.deepEqual(nightBellTarget(race), { position: bend.entry.p, label: '右急弯' });
  assert.deepEqual(nightBellTarget({ ...race, onGuide: false }), { position: gate.p, label: gate.name });
}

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

// 3. BlindNav weather save/restore, visibility flags, bell cooldown, hazard detection, storage isolation
{
  class TestMesh {
    constructor(shape) { assert.ok(shape.indices.length > 0); }
  }
  const reflector = createNightCheckpointReflector({ Mesh: TestMesh });
  const gate = { p: [0, 0, 0], f: [1, 0, 0], rise: 4 };
  const race = {
    phase: 'race', nextGate: 0, event: { gates: [gate] },
    worldQuery: { courseGround: (_event, [x, y, z], rise) => [x, y + 2 + rise, z] },
  };
  const head = { pos: [-9, 6.9, 0], dir: [1, 0, 0] };
  const visible = reflector(race, head);
  assert.ok(visible, 'A nearby illuminated checkpoint has a reflector');
  assert.ok(visible[1][13] > 6, 'Reflector follows the road elevation and deck rise');
  assert.equal(reflector(race, { ...head, pos: [-20, 6.9, 0] }), null, 'Outside range');
  assert.equal(reflector(race, { ...head, dir: [0, 0, 1] }), null, 'Outside beam');
  assert.equal(reflector(race, { ...head, pos: [-9, 1, 0] }), null, 'On a lower road deck');
  assert.equal(reflector({ ...race, phase: 'done' }, head), null, 'After finish');
}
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

// Stereo pan, 3D sonar ring lifecycle, and auto roadbook deduplication
{
  const blind = createBlindNav();
  blind.setEnabled(true);
  blind.enter('day', setActiveWeather);
  const rider = { position: [0, 0, 0], heading: 0, speed: 9, steering: 0 };
  const rightEcho = blind.triggerBell(1000, rider, { position: [0, 0, 40], label: '右' });
  assert.equal(rightEcho.triggered, true);
  assert.ok(rightEcho.pan > .9, 'Target to the right produces positive stereo pan');
  assert.ok(blind.sonarState(1400)?.ringActive && blind.sonarState(1400)?.beaconActive);
  assert.ok(!blind.sonarState(1000 + blindNavRules.sonarDurationMs)?.ringActive);
  assert.ok(!blind.sonarState(1000 + Math.max(blindNavRules.sonarDurationMs, blindNavRules.sonarBeaconMs) + 1));

  const leftEcho = blind.triggerBell(1000 + blindNavRules.bellCooldownMs + 5, rider, { position: [0, 0, -40], label: '左' });
  assert.ok(leftEcho.pan < -.9, 'Target to the left produces negative stereo pan');

  const bendCourse = loopCourse.corners.find(c => {
    const [ax, , az] = c.entry.f, [bx, , bz] = c.exit.f;
    return Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz)) >= blindNavRules.roadbookTurnFloor;
  });
  assert.ok(bendCourse);
  const mockRace = {
    phase: 'race', onGuide: true, nextGate: 1,
    progressEstimate: Math.max(0, bendCourse.entry.distance - 20),
    event: loopCourse, worldQuery: szuQuery,
  };
  const note = blind.updateRoadbook(5000, mockRace, szuQuery);
  assert.ok(note && note.distance <= blindNavRules.roadbookAheadMeters, 'Auto roadbook announces upcoming bend');
  assert.equal(blind.updateRoadbook(5100, mockRace, szuQuery), null, 'Auto roadbook deduplicates same corner');
  blind.leave(setActiveWeather);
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

console.log('Shadow Chase and Blind Nav passed, including per-variant records and backup restoration.');
