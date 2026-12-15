import assert from 'node:assert/strict';
import * as game from '../src/test-exports.js';
import { raceLaunchOptions } from '../src/race/launch-options.js';
import { sessionSeed } from '../src/data/traffic-session.js';
import { rivalContactAt } from '../src/ride/rival-contact.js';

const { chargeSeconds, burstSeconds, vehicles } = game.draftingRules;
const leader = { id: 'opponent', speed: 8, heading: 0, position: [37, 0, 0] };
for (const vehicle of Object.keys(vehicles)) {
  const rider = { vehicle, paved: true, heading: 0, speed: 7, position: [30, 0, 0] };
  const find = tracked => game.findWake(rider, [leader], tracked);
  assert.ok(find(), vehicle);
  let draft = null;
  for (let i = 0; i < 150; i++) draft = game.advanceDraft(draft, find(leader.id), chargeSeconds / 150, true);
  assert.equal(draft.charge, 1, vehicle);
  assert.equal(game.advanceDraft(draft, null, .01, true).burst, 0, 'losing the leader straight ahead does not trigger');
  rider.position[2] = 2;
  const cut = find(leader.id);
  assert.ok(cut && !cut.inside);
  const nearer = {...leader, id:'second', position:[34, 0, 2]};
  assert.equal(game.findWake(rider, [nearer, leader], leader.id).id, leader.id, 'Stay with the tracked leader through lateral exit');
  const replacement = game.findWake(rider, [nearer], leader.id);
  const restart = game.advanceDraft(draft, replacement, chargeSeconds / 2, true);
  assert.equal(restart.charge, .5, 'Charge belongs to one leader');
  assert.equal(game.advanceDraft(restart, cut, .01, true).burst, 0, 'Switching leaders cannot release a stored burst');
  assert.equal(game.advanceDraft(draft, cut, .01, false).burst, 0, 'braking does not trigger');
  draft = game.advanceDraft(draft, cut, .01, true);
  assert.equal(draft.burst, burstSeconds);
  assert.equal(game.advanceDraft(draft, cut, burstSeconds, true).burst, 0);
  rider.position = [30, 5, 0];
  assert.equal(find(leader.id), null, 'different bridge level');
  rider.position = [30, 0, 0];
  assert.ok(game.findWake(rider, [{ id: 'opponent', speed: 8, heading: 0, position: [37, 0, 0] }]));
}
console.log('Four-vehicle wake tracking, charge, lateral exit and bridge separation passed.');

const storage = new Map();
game.setStorage({
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
});
game.setActiveCampus('shunde');
game.buildRidingScene('shunde');
const loop = game.parkCourse, query = game.createWorldQuery('shunde');
const drive = { gas: true, brake: false, left: false, right: false, sprint: false };
for (const vehicle of Object.keys(vehicles)) {
  const rider = game.makeCyclist(loop, game.stockBike, vehicle, null, query);
  const [x, y, z] = rider.position, { heading } = rider;
  rider.speed = 7;
  const forward = [Math.cos(heading), 0, Math.sin(heading)];
  const ahead = game.add(rider.position, game.scale(forward, 8));
  const npc = { path: game.travelTable([rider.position, game.add(ahead, game.scale(forward, 8))]),
    start: 8, direction: 1, offset: 0, speed: 8, halfL: 2.25 };
  game.moveCyclist(rider, drive, game.PHYSICS_STEP, false, null, 0, [npc], query);
  assert.equal(rider.draft.wake, null, vehicle + ' has no NPC wake');
  Object.assign(rider, { position: [x, y, z], heading, speed: 7, paved: true });
  rider.rivalPoses = [{ ...leader, heading, position: ahead }];
  game.moveCyclist(rider, drive, game.PHYSICS_STEP, false, null, 0, [npc], query);
  assert.equal(rider.draft.wake?.id, leader.id, vehicle + ' follows a race opponent');
}
assert.ok(game.courseIsLoop(loop));
const reverse = game.getCourseVariant(loop, { direction: 'reverse', laps: 3 });
assert.equal(game.getCourseVariant(loop, { direction: 'reverse', laps: 3 }), reverse);
assert.equal(reverse.variant.laps, 3);
assert.ok(Math.abs(reverse.length - loop.length * 3) < .01);
assert.equal(reverse.gates.length, (loop.gates.length - 1) * 3 + 1);
assert.equal(reverse.benchmark.splits.length, reverse.gates.length);
assert.equal(reverse.stages.at(-1).to, reverse.length);
assert.ok(game.recordKey(reverse, 'chair').endsWith(':chair:rev:3lap'));
const { run } = game.vehicleBenchmark(reverse, 'chair');
const file = game.readGhostFile(JSON.stringify(game.makeGhostFile(reverse, { ...run, vehicle: 'chair' }, { name: 'QA', paint: 'classic' })));
assert.equal(game.loadFriendGhost(file, 'shunde').event, reverse);
assert.equal(game.getCourseVariant(game.mountainUpCourse ?? game.coursesByCampus.shunde[1], { laps: 3 }).variant, undefined);

const trial = new game.TimeTrial(reverse, game.stockBike, 'chair', query);
trial.start();
for (const [i, gate] of reverse.gates.entries()) {
  trial.rider.position = game.courseGround(reverse, game.add(gate.p, game.scale(gate.f, .3)), gate.rise);
  const before = game.courseGround(reverse, game.add(gate.p, game.scale(gate.f, -.3)), gate.rise);
  trial.elapsed = 1200 + i * 6000;
  const finished = trial.recordCheckpoint(before);
  assert.equal(trial.nextGate, i + 1, 'ordered gate ' + i);
  assert.equal(finished, i === reverse.gates.length - 1);
}
assert.equal(trial.phase, 'done');
assert.equal(trial.splits.length, reverse.gates.length);
const reverseBest = game.checkpointRecordKey(reverse, 'chair', trial.environmentKey);
assert.deepEqual([...storage.keys()].filter(key => key.startsWith('checkpoints:')), [reverseBest],
  'The reverse route did not create a result for the underlying loop');

function assertSpread(trial) {
  const lineup = [trial.rider, ...trial.rivals.map(actor => ({ ...actor.pose, startProtected: false }))];
  for (const [i, first] of lineup.entries()) for (const second of lineup.slice(i + 1)) {
    assert.ok(Math.hypot(first.position[0] - second.position[0], first.position[2] - second.position[2]) >= 1.45,
      `${trial.event.id} ${first.vehicle} starting positions must leave space between every pair`);
    assert.equal(rivalContactAt(first, second), null, 'Starting vehicle footprints are disjoint');
  }
  assert.ok(trial.rivals.every(actor => actor.pose.startProtected && actor.splits.length === 0));
}

for (const vehicle of Object.keys(vehicles)) {
  const team = new game.TimeTrial(loop, game.stockBike, vehicle, query);
  team.raceMode = 'team';
  team.start();
  const [ace, second, third] = team.rivals;
  assert.ok(ace.progress > second.progress && second.progress > third.progress);
  assertSpread(team);
  assert.ok(ace.grid.lane * second.grid.lane < 0 && third.grid.lead <= second.grid.lead - 2.8,
    'A wide road starts the field on two staggered rows');
  const medals = game.vehicleBenchmark(loop, vehicle).medals;
  assert.ok(ace.target <= medals.silver && ace.target >= medals.gold, `${vehicle} standard AI sits between gold and silver (${ace.target})`);
  assert.ok(ace.run.bursts.length > 0);
  const oneRival = new game.TimeTrial(loop, game.stockBike, vehicle, query);
  oneRival.raceMode = 'team';
  oneRival.aiCount = 1;
  oneRival.start();
  assert.equal(oneRival.rivals.length, 1, 'aiCount = 1 spawns a single rival');
  const twoRivals = new game.TimeTrial(loop, game.stockBike, vehicle, query);
  twoRivals.raceMode = 'team';
  twoRivals.aiCount = 2;
  twoRivals.start();
  assert.equal(twoRivals.rivals.length, 2, 'aiCount = 2 spawns two rivals');
  const strong = new game.TimeTrial(loop, game.stockBike, vehicle, query);
  strong.aiDifficulty = 'strong';
  strong.raceMode = 'team';
  strong.aiCount = 1;
  strong.start();
  assertSpread(strong);
  assert.ok(strong.rivals[0].target < ace.target);
  assert.ok(strong.rivals[0].target >= game.authorMedalTime(loop, vehicle));
  team.finishAt(72000);
  assert.equal(game.aiWins(loop, vehicle, 'standard'), 1);
  assert.equal(game.aiWins(loop, vehicle, 'strong'), 0);
  team.finishAt(72000);
  strong.unranked = true;
  strong.finishAt(72000);
  assert.equal(game.aiWins(loop, vehicle, 'standard'), 1);
  assert.deepEqual([...storage.keys()].filter(key => key.startsWith('checkpoints:')), [reverseBest],
    `${vehicle} AI results must not enter the environment-scoped personal bests`);
  assert.equal(game.trialMedal(team), '');
}

function startAi(event, bike, vehicle, difficulty, count = 3) {
  const trial = new game.TimeTrial(event, bike, vehicle, query);
  trial.aiDifficulty = difficulty;
  trial.raceMode = 'team';
  trial.aiCount = count;
  assert.notEqual(trial.start(), false);
  return trial;
}

// The old launch selection and saved wins both carry forward to the shared mode.
assert.deepEqual(raceLaunchOptions({ mode: 'duel', difficulty: 'strong', aiCount: 3 }),
  raceLaunchOptions({ mode: 'team', difficulty: 'strong', aiCount: 1 }));
{
  const key = 'szu-litchi-ai-wins:' + game.recordKey(loop, 'bike');
  storage.set(key + ':duel:strong', '3');
  assert.equal(game.aiWins(loop, 'bike', 'strong'), 3);
  const race = startAi(loop, game.stockBike, 'bike', 'strong', 1);
  race.finishAt(72000);
  race.finishAt(72000);
  assert.equal(race.aiWinCount, 4);
  assert.equal(game.aiWins(loop, 'bike', 'strong'), 4);
  assert.equal(storage.get(key + ':duel:strong'), '3');
  assert.equal(storage.get(key + ':team:strong'), '1');
  assert.equal(game.aiWins(loop, 'trail', 'strong'), 0);
}

const eliteGrid = { difficulty: 'elite', count: 3 };
const elite = startTactics(loop, eliteGrid);
assert.ok(Math.abs(elite.rivals[0].target - game.authorMedalTime(loop)) <= 10);
assert.ok(elite.rivals[2].target / elite.rivals[0].target < 1.07, 'The field remains close');
const tuned = startTactics(loop, { ...eliteGrid, bike: game.buildBike('race', 'long', 'stock', 'aero') });
assert.equal(tuned.rivals[0].target, elite.rivals[0].target, 'AI target stays fixed regardless of player garage tuning');
while (elite.phase === 'count') elite.step({});
for (let k = 0; k < 240; k++) elite.step({ gas: true });
assert.ok(elite.rivals[0].progress - (elite.rider.travel - game.benchmarkRules.startOffset) < 4,
  'Elite AI launches wheel-to-wheel without rocketing away in the first 2 seconds');
assert.equal(elite.rivals[0].pose.skill, '', 'Elite AI does not fire an instant start-line sprint');
const personal = startAi(reverse, game.stockBike, 'chair', 'personal', 1);
assert.equal(personal.best, trial.lastRun.time);
assert.equal(personal.rivals[0].target, personal.best, 'PB difficulty matches a faster compatible personal best');
const noBest = startAi(loop, game.stockBike, 'bike', 'personal');
assert.equal(noBest.rivals[0].target, elite.rivals[0].target, 'Without a PB, the target is the elite pace');

const singleFile = startAi({ ...reverse, path: { ...reverse.path, width: .9 } }, game.stockBike, 'trail', 'standard');
assertSpread(singleFile);
assert.ok(singleFile.rivals.every(actor => actor.grid.lane === 0), 'A narrow reverse start uses staggered centerline slots');

function startTactics(event, { bike = game.stockBike, difficulty = 'strong', count = 1 } = {}) {
  const prior = game.getPreferences();
  let race;
  try {
    game.setPreferences({ ...prior, traffic: 'off', collision: true });
    race = startAi(event, bike, 'bike', difficulty, count);
  } finally {
    game.setPreferences(prior);
  }
  assert.equal(race.rideEnvironment.trafficMode, 'off');
  assert.equal(race.rideEnvironment.collision, true, 'Tactics require rider contact');
  assert.equal(race.raceTraffic.vehicles.length, 0, 'Traffic braking or avoidance would mask AI tactics');
  return race;
}

function measureWakeStep(race, lateralOffset) {
  const rival = race.rivals[0];
  race.trafficElapsed = 8;
  rival.pose.speed = 7;
  const { heading, position, side } = rival.pose;
  const forward = [Math.cos(heading), 0, Math.sin(heading)];
  const ahead = game.add(position, game.scale(forward, 7));
  Object.assign(race.rider, { heading, speed: 8, position: game.add(ahead, game.scale(side, lateralOffset)) });
  const before = rival.clock;
  game.stepRivals(race, game.PHYSICS_STEP);
  return rival.clock - before;
}

const control = startTactics(loop);
const normalStep = measureWakeStep(control, game.draftingRules.maxSide + 1);
assert.equal(control.rivals[0].draft.charge, 0, 'Outside the wake the AI cannot build charge');
assert.equal(normalStep, game.PHYSICS_STEP * 1000, 'Outside the wake the AI keeps its normal pace');
control.freeRide('qa-cleanup');

const duel = startTactics(loop);
const ace = duel.rivals[0];
const wakeStep = measureWakeStep(duel, 0);
assert.ok(ace.draft.charge > 0, 'AI recognizes the player wake');
assert.ok(wakeStep > normalStep, 'Riding in the wake raises the AI pace');

// Riding into a rival costs both riders momentum and sends the outside rider off their line.
assert.equal('_actor' in ace.pose, false, 'Rival pose must not leak internal _actor object');
assert.equal(typeof duel.rider.onRivalContact, 'function', 'Active rival race exposes rider contact callback');
{
  const { pose } = ace;
  pose.speed = 9;
  duel.rider.position = game.add(pose.position, game.scale(pose.side, -.88));
  duel.rider.heading = pose.heading + .3;
  duel.rider.speed = 10;
  const [x, y, z] = game.add(pose.position, game.scale(pose.side, -.72));
  const hit = (time, enabled = true) => game.resolveVehicleCollisions(duel.rider, x, z, y, time, () => true, [], query, enabled, []);
  assert.equal(hit(8, false)[2], false, 'Collision disabled leaves rivals passable');
  pose.startProtected = true;
  assert.equal(hit(8)[2], false, 'Launch protection blocks AI impacts');
  pose.startProtected = false;
  assert.equal(hit(8)[2], true);
  assert.ok(ace.lateralVel > 4 && ace.contactShake > .8, 'An angled hit gives the AI pronounced lateral momentum');
  assert.ok(game.dot([duel.rider.contactDrift[0], 0, duel.rider.contactDrift[1]], pose.side) < -3, 'The player recoils too');
  assert.ok(duel.rider.speed > pose.speed * (1 + ace.speedOffset), 'Initiating a side impact keeps a short speed advantage');
  assert.equal(duel.rider.collisionCount, 1);
  const recoil = ace.lateralVel;
  hit(8.1);
  assert.equal(duel.rider.collisionCount, 1, 'Holding contact must not reapply the impact inside the cooldown');
  assert.equal(ace.lateralVel, recoil);
  assert.equal(rivalContactAt(duel.rider, { ...pose, position: [x, y + 2, z] }, x, z, y), null, 'Separate bridge levels must not touch');
}
for (let k = 0; k < 45; k++) game.stepRivals(duel, game.PHYSICS_STEP);
assert.ok(Math.abs(ace.contactOffset) > .65 && ace.contactShake < 1, 'The hit moves the AI over half a meter off its line');
for (let k = 0; k < 295; k++) game.stepRivals(duel, game.PHYSICS_STEP);
assert.ok(Math.abs(ace.contactOffset) < .05 && Math.abs(ace.speedOffset) < .01, 'AI recovers smoothly back onto racing line');

// An aggressive rival steers into a nearby rider when contact is enabled.
{
  const pressing = startTactics(loop);
  while (pressing.phase === 'count') pressing.step({});
  pressing.trafficElapsed = 8;
  const driver = pressing.rivals[0];
  const samples = driver.run.samples;
  const start = samples.findIndex((sample, i) => sample[6] > 50 && samples[i + 11] &&
    samples.slice(i, i + 12).every(point => Math.abs(point[7]) < .08));
  assert.ok(start > 0, 'The pressure test needs a straight section after the grid merge');
  driver.clock = samples[start][0];
  driver.lane = driver.lanePosition = .9;
  driver.pose = game.rivalPose(loop, driver);
  driver.pose.speed = driver.pose.nominalSpeed;
  const rider = pressing.rider;
  for (let tick = 0; tick < 80 && !rider.collisionCount; tick++) {
    const { pose } = driver;
    const center = game.courseFrame(loop.path, pose.progress).p;
    Object.assign(rider, { position: game.courseGround(loop, center), heading: pose.heading, speed: pose.nominalSpeed });
    pressing.trafficElapsed += game.PHYSICS_STEP;
    game.stepRivals(pressing, game.PHYSICS_STEP);
    const [x, y, z] = rider.position, travel = rider.speed * game.PHYSICS_STEP;
    game.resolveVehicleCollisions(rider, x + Math.cos(rider.heading) * travel, z + Math.sin(rider.heading) * travel, y,
      pressing.trafficElapsed, () => true, [], query, true, []);
  }
  assert.equal(rider.collisionCount, 1, 'The nearby AI initiates a real contact');
  assert.ok(rider.speed < driver.pose.nominalSpeed * .85 && driver.speedOffset > -.1,
    'The attacked rider loses more speed than the AI that initiated the side impact');
  assert.ok(driver.lateralVel > 2 && game.dot([rider.contactDrift[0], 0, rider.contactDrift[1]], driver.pose.side) < -2,
    'Both riders move apart when the AI makes the hit');
}

// Apex line & situational final-sprint skill
const cornerIdx = ace.run.samples.findIndex(sample => Math.abs(sample[7]) >= .22);
assert.ok(cornerIdx > 0);
ace.clock = ace.run.samples[cornerIdx][0];
ace.pose = game.rivalPose(loop, ace);
ace.pose.steering = ace.run.samples[cornerIdx][7];
ace.apexOffset = 0;
for (let k = 0; k < 30; k++) game.stepRivals(duel, game.PHYSICS_STEP);
assert.equal(Math.sign(ace.apexOffset), Math.sign(ace.pose.steering), 'AI leans toward corner apex');

ace.clock = Math.max(0, ace.run.time - 2000);
ace.skillCooldownUntil = -Infinity;
duel.elapsed = 70000;
duel.trafficElapsed = 10;
ace.pose = game.rivalPose(loop, ace);
game.stepRivals(duel, game.PHYSICS_STEP);
assert.ok(ace.skillBoostRate > 1 && ace.pose.skill, 'AI fires situational sprint near finish');

// Narrow road disables AI lateral blocking
const narrowRoad = { ...loop, path: { ...loop.path, width: 2.6 } };
const narrowRace = startTactics(narrowRoad);
const narrowAce = narrowRace.rivals[0];
narrowRace.trafficElapsed = 6;
narrowAce.pose = game.rivalPose(narrowRoad, narrowAce);
const narrowForward = [Math.cos(narrowAce.pose.heading), 0, Math.sin(narrowAce.pose.heading)];
const narrowSide = narrowAce.pose.side;
Object.assign(narrowRace.rider, {
  heading: narrowAce.pose.heading, speed: 9,
  position: game.add(game.add(narrowAce.pose.position, game.scale(narrowForward, -5)), game.scale(narrowSide, .6)),
});
narrowRace.nextGate = 1;
const beforeLane = narrowAce.lanePosition;
for (let k = 0; k < 20; k++) game.stepRivals(narrowRace, game.PHYSICS_STEP);
assert.ok(Math.sign(narrowAce.lanePosition - beforeLane) !== 1, 'Strong AI does not actively chop across narrow roads');

// The pace target describes an unobstructed lap. Check it both with the
// pre-5.10.2 collision setting and with collisions on and an empty road.
function measurePace(traffic, collision) {
  const prior = game.getPreferences();
  let paceRace;
  try {
    game.setPreferences({ ...prior, traffic, collision });
    paceRace = startAi(loop, game.stockBike, 'bike', 'strong', 1);
  } finally {
    game.setPreferences(prior);
  }
  paceRace.freezeEnvironment(Object.freeze({ ...paceRace.rideEnvironment, trafficSeed: sessionSeed(0, 0) }));
  assert.equal(paceRace.rideEnvironment.collision, collision);
  assert.equal(paceRace.rideEnvironment.trafficMode, traffic);
  assert.equal(paceRace.raceTraffic.vehicles.length > 0, traffic !== 'off');
  const paceAce = paceRace.rivals[0];
  while (paceRace.phase === 'count') paceRace.step({});
  let slowedMs = 0;
  const tickMs = game.PHYSICS_STEP * 1000;
  for (let k = 0; k < 120 * 140 && paceAce.finished === null; k++) {
    const before = paceAce.clock;
    paceRace.step({});
    // Exclude launch reaction and the partial tick at the finish.
    if (before > 0 && paceAce.finished === null) {
      slowedMs += Math.max(0, tickMs - (paceAce.clock - before));
    }
  }
  assert.ok(Number.isFinite(paceAce.finished), 'Strong AI finishes the loop');
  paceRace.freeRide('qa-cleanup');
  assert.equal(paceRace.rider.onRivalContact, null, 'freeRide clears rival contact callback');
  return { target: paceAce.target, actual: paceAce.finished, slowedMs };
}

const clear = measurePace('off', true);
const passThrough = measurePace('sparse', false);
for (const { actual, target } of [clear, passThrough]) {
  assert.ok(Math.abs(actual - target) <= 600,
    'Honest AI pace within 600ms of target (diff=' + (actual - target) + ')');
}
assert.equal(passThrough.target, clear.target);
const sharedRoad = measurePace('sparse', true);
assert.ok(sharedRoad.slowedMs > clear.slowedMs, 'Traffic adds braking time on this fixed route');
assert.equal(sharedRoad.target, clear.target);
assert.ok(Math.abs(sharedRoad.actual - sharedRoad.target - (sharedRoad.slowedMs - clear.slowedMs)) <= 600,
  'Traffic delay must account for any schedule overrun beyond 600ms');
assert.ok(sharedRoad.actual > clear.actual, 'The AI slows for traffic on the shared loop');
console.log('Reverse-lap timing, ghost round-trip, tuned AI grids, PB pace, bidirectional contact, apex lines, tactics and wake isolation passed.');
