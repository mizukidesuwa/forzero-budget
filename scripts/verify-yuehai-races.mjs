// @ts-check
import assert from 'node:assert/strict';
import { PHYSICS_STEP } from '../src/core/clock.js';
import { clamp } from '../src/core/math.js';
import { getPreferences, setActiveCampus, setPreferences, setStorage, worldState } from '../src/core/state.js';
import { campusId, revision } from '../src/data/yuehai.js';
import { soloBudgetClasses, validSoloBuild } from '../src/data/solo-budget.js';
import { createShadowChase } from '../src/race/chase.js';
import { registerChaseActivity } from '../src/race/chase-activity.js';
import { stepRivals } from '../src/race/rivals.js';
import { TimeTrial } from '../src/race/time-trial.js';
import { GhostFileError, loadFriendGhost, makeGhostFile, readGhostFile, replayAt } from '../src/replay/ghost.js';
import { open } from '../src/replay/replay-player.js';
import { soloBudget } from '../src/ride/budget.js';
import tuning from '../src/ride/tuning-rules.js';
import { buildBike, stockBike, vehicleChoices } from '../src/ride/vehicles.js';
import { along, plannedSpeed } from '../src/world/geometry.js';
import { resolveMap } from '../src/world/registry.js';
import { buildRidingScene, coursesByCampus } from '../src/world/scene-builder.js';
import { networkForCampus } from '../src/world/seed-courses.js';
import { driveFixedCourse } from './lib/drive-fixed-course.mjs';

// Store scores and chase progress for this process only.
const records = new Map();
setStorage({
  get length() { return records.size; },
  key: (/** @type {number} */ i) => [...records.keys()][i] ?? null,
  getItem: (/** @type {string} */ k) => records.get(k) ?? null,
  setItem: (/** @type {string} */ k, /** @type {string} */ value) => records.set(k, value),
  removeItem: (/** @type {string} */ k) => records.delete(k),
});
setActiveCampus(campusId);
setPreferences({ ...getPreferences(), traffic: 'off', collision: false, soloBudget: '400' });
buildRidingScene(campusId);
const courses = coursesByCampus[campusId];
assert.equal(courses.length, 8);

/** @typedef {TimeTrial['event']} Course */
const vehicles = Object.keys(vehicleChoices);
assert.equal(vehicles.length, 4);
const network = networkForCampus(campusId);
assert(network?.edges.size);

/** A paid but otherwise legal setup must be rejected in 400 and accepted in 700.
 * @param {Course} event */
function budgets(event) {
  const builds = {
    bike: { tyres:'race', gears:'short' }, chair: { motor:'climb', caster:'steady' },
    ebike: { motor:'torque', brakes:'disc' }, trail: { tyres:'road', suspension:'stiff' },
  };
  /** @type {{vehicleTunings:Record<string, Record<string,string>> | null}} */
  const garage = worldState;
  const previous = garage.vehicleTunings;
  try {
    for (const [vehicle, choices] of Object.entries(builds)) {
      const parts = tuning.sanitize(vehicle, choices);
      garage.vehicleTunings = { [vehicle]: parts };
      const race = new TimeTrial(event, buildBike('race', 'short'), vehicle);
      for (const budget of soloBudgetClasses) {
        setPreferences({ ...getPreferences(), soloBudget: budget });
        const preview = soloBudget(race);
        assert(!preview.illegal && preview.total > 400 && preview.total <= 700);
        assert.equal(validSoloBuild(vehicle, parts, budget), budget !== '400');
        const result = race.gameplay.requestWithReason('time-trial', {});
        if (budget === '400') {
          assert.deepEqual(result, { reason: 'budget-exceeded' });
          assert.equal(race.gameplay.active, null);
        } else {
          assert(!('reason' in result));
          assert.equal(result.snapshot.budgetClass, budget);
          assert.deepEqual(result.snapshot.parts, parts);
          race.freeRide();
        }
      }
    }
  } finally {
    garage.vehicleTunings = previous;
  }
}

/** @param {TimeTrial} race */
function drive(race) {
  const { event } = race;
  assert.notEqual(race.start(), false);
  const run = driveFixedCourse(race, { along, clamp, plannedSpeed }, { limitSeconds: Math.ceil(event.length / 4) + 40 });
  assert.equal(race.phase, 'done', event.id + ' / ' + race.vehicle);
  assert.equal(race.lastRejoin, -Infinity);
  assert.equal(race.nextGate, event.gates.length);
  assert.equal(run.splits.length, event.gates.length);
  assert.equal(run.splits.at(-1), run.time);
  return run;
}

/** @param {Course} event @param {string} vehicle @param {string} difficulty */
function fleet(event, vehicle, difficulty) {
  const race = new TimeTrial(event, stockBike, vehicle);
  Object.assign(race, { raceMode:'team', aiCount:3, aiDifficulty:difficulty });
  const run = drive(race);
  assert.equal(race.rivals.length, 3);
  assert(run.unranked && run.comparison && !run.score);
  assert.throws(() => makeGhostFile(event, run, { name:'P6' }), GhostFileError);
  // Let riders behind the player cross the line after the player's clock stops.
  race.rider.position = [...event.spawn];
  for (let n = 0; n < 180 / PHYSICS_STEP && race.rivals.some(r => r.finished === null); n++) {
    stepRivals(race, PHYSICS_STEP);
    race.elapsed += PHYSICS_STEP * 1000;
  }
  for (const rider of race.rivals) {
    assert.equal(rider.vehicle, vehicle);
    assert.equal(rider.difficulty, difficulty);
    const finish = rider.finished;
    assert(finish && Number.isFinite(finish), event.id + ' / ' + rider.name);
    assert.equal(rider.nextGate, event.gates.length);
    assert.equal(rider.splits.length, event.gates.length);
    assert(rider.splits.every((t, i) => t > (rider.splits[i - 1] ?? 0) && t <= finish));
    assert(rider.pose?.position.every(Number.isFinite));
  }
}

/** @param {Course} event @param {string} vehicle */
function solo(event, vehicle) {
  const race = new TimeTrial(event, stockBike, vehicle);
  const run = drive(race);
  assert.equal(run.score?.budgetClass, getPreferences().soloBudget);
  assert.equal(run.score?.mapRevision, revision);
  assert(!run.unranked && !race.saveError);
  const file = readGhostFile(JSON.stringify(makeGhostFile(event, run, { name:'P6' })));
  assert.equal(file.course.mapRevision, revision);
  assert.equal(file.course.budgetClass, run.score.budgetClass);
  const friend = loadFriendGhost(file);
  assert.equal(friend.event.id, event.id);
  assert.equal(friend.opponent.vehicle, vehicle);
  assert.deepEqual(friend.opponent.splits, run.splits);
  // The wire format represents -0 as 0.
  assert.equal(JSON.stringify(friend.opponent.samples), JSON.stringify(run.samples));
  assert.throws(() => loadFriendGhost({ ...file, course:{ ...file.course, mapRevision:'yuehai-p2' } }), GhostFileError);
  const playback = open(JSON.parse(JSON.stringify(run.replayRecord)), resolveMap);
  assert.equal(playback.durationMs, run.time);
  const { map, segment } = playback.segments[0];
  assert(map && segment.mapId === campusId && segment.mapRevision === revision);
  const [track] = segment.tracks;
  assert.equal(track.samples.length, run.samples.length);
  assert.equal(track.gaps.length, 0);
  // Check retained world heights as well as X/Z, including elevated crossings.
  for (const sample of track.samples) {
    const at = playback.seek(sample.tMs)?.positions[0]?.sample;
    const pose = replayAt(friend.opponent, sample.tMs, campusId);
    assert(at && pose && Math.hypot(at.x - pose.position[0], at.y - pose.position[1], at.z - pose.position[2]) < .002);
  }
  return friend.opponent;
}

/** Exercise the same activity registration as the game for the network AI
 * and the imported opponent. Place the hunter in contact only at the end.
 * @param {Course} event @param {ReturnType<typeof loadFriendGhost>['opponent'] | null} opponent */
function chase(event, opponent) {
  const race = new TimeTrial(event);
  race.select(event, opponent);
  const mode = createShadowChase();
  registerChaseActivity(race, mode, networkForCampus);
  const attempt = race.gameplay.request('shadow-chase', {});
  assert(attempt && attempt.snapshot.mapRevision === revision);
  assert.equal(mode.phase, 'headstart');
  assert.equal(mode.campus, campusId);
  assert.equal(mode.tick(mode.headStartTotalSec, race.rider), 'active');
  assert(mode.runnerPose && mode.mapOverlay()?.hideCourse);
  const start = mode.runnerPose.travel, replayClock = mode.runnerElapsedMs;
  for (let i = 0; i < 2 / PHYSICS_STEP; i++) assert.equal(mode.tick(PHYSICS_STEP, race.rider), 'active');
  assert(mode.runnerPose.travel > start && mode.runnerPose.position.every(Number.isFinite));
  if (opponent) assert.deepEqual(mode.runnerPose.position, replayAt(opponent, mode.runnerElapsedMs, campusId)?.position);
  else assert.equal(mode.runnerElapsedMs, replayClock, 'Network evasion must not fall back to a replay');
  race.rider.position = mode.runnerPose.position.slice();
  assert.equal(mode.tick(PHYSICS_STEP, race.rider), 'caught');
  const result = race.gameplay.getResult(attempt.attemptId);
  assert(result?.status === 'completed' && result.facts.outcome === 'caught' && !result.facts.personalEligible);
  assert.equal(race.gameplay.active, null);
}

for (const [i,event] of courses.entries()) {
  budgets(event);
  setPreferences({ ...getPreferences(), soloBudget: soloBudgetClasses[i % soloBudgetClasses.length] });
  for (const vehicle of vehicles) {
    const opponent = solo(event, vehicle);
    fleet(event, vehicle, i % 2 ? 'strong' : 'standard');
    if (vehicle === 'bike') {
      chase(event, null);
      chase(event, opponent);
    }
  }
  console.log(event.id + ' · ' + event.gates.length + ' 门，四载具计时、预算、回放、影子、三车 AI 与双模式追逃通过');
}
