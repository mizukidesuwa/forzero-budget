// @ts-check

import { add, clamp, mix, scale } from '../core/math.js';
import { packPose, replayAt } from '../replay/ghost.js';
import { courseFrame } from '../world/geometry.js';
import { courseGround, safeToRide } from '../world/query.js';
import { makeBenchmark, vehicleBenchmark } from './records.js';

import { rivalPaceProfile } from './rival-pace.js';
import { advanceDraft, findWake } from '../ride/drafting.js';
import { buildVehicleTuning, stockBike } from '../ride/vehicles.js';
import { benchmarkRules, draftingRules, rivalDrivers, rivalRules, rivalStartProtection } from '../data/race.js';

export { rivalDrivers, rivalStartProtection } from '../data/race.js';

/** @typedef {import('./time-trial.js').TimeTrial} TimeTrial */
/** @typedef {keyof typeof rivalRules.difficulty} AiDifficulty */
/** @typedef {keyof typeof draftingRules.vehicles} Vehicle */
/** @typedef {'aggressive' | 'drafter' | 'steady'} RivalStyle */
/** @typedef {{ position: number[], heading: number, speed: number }} RidePose */
/** @typedef {RidePose & { id: string, name: string, vehicle: Vehicle, progress: number, travel: number, steering: number, nominalSpeed: number, side: number[], skill: string, style?: RivalStyle, contactShake?: number, rival?: boolean, startProtected?: boolean }} RivalPose */
/** @typedef {{ name: string, paint: string, lane: number, style?: RivalStyle, apexBias?: number, defendGain?: number, skillAffinity?: number, id: string, vehicle: Vehicle, difficulty: AiDifficulty, clock: number, place: number, nextGate: number, splits: number[], samples: number[][], run: ReturnType<typeof rivalPaceProfile>, target: number, reaction: number, gridLead: number, behavior: typeof rivalRules.behavior.standard, lineBias: number, progress: number, lanePosition: number, apexOffset: number, contactOffset: number, lateralVel: number, speedOffset: number, contactShake: number, contactUntil: number, prevAhead: boolean, wasInCorner: boolean, skillBoostUntil: number, skillBoostRate: number, skillBoostName: string, skillCooldownUntil: number, pose: RivalPose | null, finished: number | null, draft: ReturnType<typeof advanceDraft> | null }} Rival */

/** @param {unknown} value */
export const knownRaceMode = value => value === 'team' || value === 'duel' ? value : 'solo';

/** @param {unknown} value */
export const knownAiCount = value => {
  const count = Math.round(Number(value));
  return count === 1 || count === 2 ? count : 3;
};

/** @param {unknown} value @returns {AiDifficulty} */
export const knownAiDifficulty = value => typeof value === 'string' && Object.hasOwn(rivalRules.difficulty, value)
  ? /** @type {AiDifficulty} */ (value) : 'standard';

/** @type {WeakMap<object, Map<Vehicle, number>>} */
const stockBuildRuns = new WeakMap();

/** @param {TimeTrial['event']} event @param {TimeTrial['rider']} rider @param {ReturnType<typeof makeBenchmark>} reference */
function rivalBuildPace(event, rider, reference) {
  const vehicle = /** @type {Vehicle} */ (rider.vehicle);
  const cycling = vehicle === 'bike';
  const drive = cycling ? rider.bike : rider.tuning;
  const parts = cycling ? [drive.tyres, drive.gears, drive.brakes, drive.frame, drive.sprint] : Object.values(drive.parts ?? {});
  if (parts.every(part => part === 'stock')) return { run: reference, ratio: 1 };

  let stockRuns = stockBuildRuns.get(event);
  if (!stockRuns) stockBuildRuns.set(event, stockRuns = new Map());
  let stockTime = stockRuns.get(vehicle);
  if (stockTime === undefined) {
    const stock = cycling ? stockBike : buildVehicleTuning(vehicle);
    stockTime = makeBenchmark(event, vehicle, stock, true).time;
    stockRuns.set(vehicle, stockTime);
  }
  const run = makeBenchmark(event, vehicle, drive, true);
  return { run, ratio: clamp(mix(1, run.time / stockTime, .40), .955, 1.05) };
}

/** @param {RidePose} rider @param {RidePose[]} others */
export function draftingFrom(rider, others) {
  return Boolean(findWake(rider, others));
}

/** @param {TimeTrial} trial @returns {Rival[]} */
export function prepareRivals(trial) {
  const mode = knownRaceMode(trial.raceMode);
  if (mode === 'solo' || trial.online || trial.opponent || trial.practice) return [];
  const { rider, event } = trial;
  const { vehicle } = rider;
  const { run, medals } = vehicleBenchmark(trial.event, vehicle);
  const difficultyName = knownAiDifficulty(trial.aiDifficulty);
  const difficulty = rivalRules.difficulty[difficultyName];
  const behaviorName = difficultyName === 'standard' ? 'standard' : 'strong';
  const behavior = rivalRules.behavior[behaviorName];
  const { run: pace, ratio } = rivalBuildPace(event, rider, run);
  const referenceTime = medals.gold * difficulty * ratio;
  const targetTime = difficultyName === 'personal' ? Math.min(referenceTime, trial.best ?? Infinity) : referenceTime;
  const roster = mode === 'duel' ? [{ ...rivalDrivers[0], ...rivalRules.duel }] : rivalDrivers.slice(0, knownAiCount(trial.aiCount));
  const roadHalf = (event.path?.width ?? 6.5) * .5;
  const maxLane = clamp(roadHalf - 1.35, .45, 1.25);
  return roster.map((driver, i) => {
    const reaction = rivalRules.reaction + i * rivalRules.reactionSpacing;
    const target = targetTime * driver.target;
    const initialLane = clamp(driver.lane, -maxLane, maxLane);
    return {
      ...driver, id: 'rival-' + i, vehicle, difficulty: difficultyName, clock: 0, place: i, nextGate: 0, splits: [], samples: [],
      style: /** @type {RivalStyle} */ (driver.style ?? 'steady'),
      run: rivalPaceProfile(event, pace, vehicle, target - reaction * 1000, behaviorName, i),
      target, reaction, gridLead: mode === 'duel' ? rivalRules.duelLead : rivalRules.gridLead[i],
      behavior, lineBias: behavior.laneBias * (i % 2 ? -1 : 1),
      progress: -benchmarkRules.startOffset, lane: initialLane, lanePosition: initialLane, apexOffset: 0,
      contactOffset: 0, lateralVel: 0, speedOffset: 0, contactShake: 0, contactUntil: -Infinity,
      prevAhead: false, wasInCorner: false, skillBoostUntil: -Infinity, skillBoostRate: 1,
      skillBoostName: '', skillCooldownUntil: -Infinity,
      pose: null, finished: null, draft: null,
    };
  });
}

/** @param {TimeTrial['event']} event @param {Rival} actor @returns {RivalPose} */
export function rivalPose(event, actor) {
  const step = replayAt(actor.run, actor.clock, event.campus);
  if (!step) throw new Error('Rival clock is outside its pace profile');
  const merge = clamp(step.travel / rivalRules.gridMerge, 0, 1);
  const progress = step.travel - benchmarkRules.startOffset + actor.gridLead * (1 - merge);
  const frame = courseFrame(event.path, Math.max(0, progress));
  const base = progress < 0 ? add(event.gates[0].p, scale(event.gates[0].f, progress)) : frame.p;
  const line = (actor.lineBias ?? 0) + (actor.behavior?.lineResponse ?? 0) * clamp(step.steering, -1, 1) +
    (actor.apexOffset ?? 0) + (actor.contactOffset ?? 0);
  const shifted = add(base, scale(frame.side, actor.lanePosition + line));
  const offsetSafe = safeToRide(shifted[0], shifted[2], event.campus === 'szu', false, event.campus);
  const baseSkill = actor.run.bursts.some(({ start, end }) => actor.clock >= start && actor.clock < end) ? actor.run.skill : '';
  const tacticalSkill = actor.skillBoostName && actor.skillBoostRate > 1 ? actor.skillBoostName : '';
  /** @type {RivalPose} */
  const pose = {
    id: actor.id, name: actor.name, vehicle: actor.vehicle,
    position: courseGround(event, offsetSafe ? shifted : base),
    progress, heading: step.heading, travel: step.travel - actor.gridLead * merge,
    steering: step.steering, nominalSpeed: step.speed, side: frame.side, speed: 0,
    skill: tacticalSkill || baseSkill,
    style: /** @type {RivalStyle} */ (actor.style ?? 'steady'),
    contactShake: actor.contactShake ?? 0,
  };
  Object.defineProperty(pose, '_actor', { value: actor, configurable: true });
  return pose;
}

/**
 * Apply bidirectional lateral push, speed scrub, and shake onto an AI rival on rider contact.
 * Accepts either `(rivals, rivalId, sideDir, frontLoad, timelineMs)` or `(pose, sideDir, frontLoad, timelineMs)`.
 * @param {Rival[] | (RivalPose & { _actor?: Rival })} target
 * @param {string | number} rivalIdOrSide
 * @param {number} sideOrFront
 * @param {number} frontOrTime
 * @param {number} [maybeTime]
 */
export function applyRivalContactImpulse(target, rivalIdOrSide, sideOrFront, frontOrTime, maybeTime) {
  let actor = null, sideDir = 1, frontLoad = .5, timelineMs = 0;
  if (Array.isArray(target)) {
    actor = target.find(item => item.id === rivalIdOrSide) ?? null;
    sideDir = Number(sideOrFront) || 1;
    frontLoad = Number(frontOrTime) || 0;
    timelineMs = Number(maybeTime) || 0;
  } else {
    actor = target?._actor ?? null;
    sideDir = Number(rivalIdOrSide) || 1;
    frontLoad = Number(sideOrFront) || 0;
    timelineMs = Number(frontOrTime) || 0;
  }
  if (!actor || actor.finished !== null || timelineMs < (actor.contactUntil ?? -Infinity)) return false;
  const { lateralImpulse, speedLoss, maxSpeedLoss, cooldownMs } = rivalRules.contact;
  const dir = sideDir >= 0 ? 1 : -1;
  actor.lateralVel += dir * lateralImpulse * (1 - clamp(frontLoad, 0, 1) * .35);
  actor.speedOffset = Math.max(-maxSpeedLoss, (actor.speedOffset ?? 0) - speedLoss * (.5 + .5 * clamp(frontLoad, 0, 1)));
  actor.contactShake = 1;
  actor.contactUntil = timelineMs + cooldownMs;
  return true;
}

/** @param {RivalPose} pose @param {RidePose} rider */
export function rivalPlayerAhead(pose, rider) {
  const [x, y, z] = rider.position;
  const dx = x - pose.position[0], dz = z - pose.position[2];
  if (Math.abs(y - pose.position[1]) > rivalRules.maxHeight || Math.cos(pose.heading - rider.heading) < rivalRules.headingDot) return null;
  const gap = dx * Math.cos(pose.heading) + dz * Math.sin(pose.heading);
  const side = dx * pose.side[0] + dz * pose.side[2];
  return gap >= rivalRules.minFollowGap && gap < rivalRules.maxFollowGap && Math.abs(side) < rivalRules.maxFollowSide ? { gap, side } : null;
}

/** @param {RivalPose} pose @param {RidePose} rider */
function rivalPlayerBehind(pose, rider) {
  const [x, y, z] = rider.position;
  const dx = x - pose.position[0], dz = z - pose.position[2];
  if (Math.abs(y - pose.position[1]) > rivalRules.maxHeight || Math.cos(pose.heading - rider.heading) < rivalRules.headingDot) return null;
  const gap = -(dx * Math.cos(pose.heading) + dz * Math.sin(pose.heading));
  const side = dx * pose.side[0] + dz * pose.side[2];
  return gap > .2 && gap <= rivalRules.defendDistance && Math.abs(side) <= rivalRules.defendSideWindow ? { gap, side } : null;
}

/** @param {RivalPose} pose @param {RidePose} rider @param {number} x @param {number} z */
export function rivalYieldsContact(pose, rider, x, z) {
  if (!pose.rival) return false;
  if (pose.startProtected) return true;
  void rider; void x; void z;
  return false;
}

/** @param {TimeTrial} trial @param {number} dt */
export function stepRivals(trial, dt) {
  const rivals = trial.rivals;
  if (!rivals?.length) return;
  const poses = rivals.map(actor => actor.pose);
  const sinceGo = trial.trafficElapsed ?? 0;
  const elapsedMs = trial.elapsed ?? 0;
  const courseLength = trial.event.length ?? 0;
  for (const [i, actor] of rivals.entries()) {
    if (actor.finished !== null) continue;
    const old = actor.pose;
    if (old) {
      const activeTime = clamp(sinceGo - actor.reaction, 0, dt);
      if (dt > 0) {
        const { springStiffness, springDamping, speedRecoveryRate, shakeDecay } = rivalRules.contact;
        actor.lateralVel += (-springStiffness * actor.contactOffset - springDamping * actor.lateralVel) * dt;
        actor.contactOffset = clamp(actor.contactOffset + actor.lateralVel * dt, -2.1, 2.1);
        actor.speedOffset = mix(actor.speedOffset, 0, 1 - Math.exp(-speedRecoveryRate * dt));
        actor.contactShake = Math.max(0, actor.contactShake - shakeDecay * dt);
      }
      const others = poses.filter((_, j) => i !== j);
      const turn = Math.min(1, Math.abs(old.steering));
      const roadHalf = (trial.event.path?.width ?? 6.5) * .5;
      const maxLane = clamp(roadHalf - 1.35, .45, 1.25);
      const apexLimit = Math.min(rivalRules.apexMaxOffset, maxLane * .65);
      const lookStep = replayAt(actor.run, Math.min(actor.run.time, actor.clock + rivalRules.apexLookAheadMs), trial.event.campus);
      const futureSteer = lookStep?.steering ?? old.steering;
      const apexBias = actor.apexBias ?? .7;
      const apexTarget = Math.abs(old.steering) >= .07
        ? clamp(old.steering * rivalRules.apexTurnGain * apexBias, -apexLimit, apexLimit)
        : Math.abs(futureSteer) >= .14
          ? -Math.sign(futureSteer) * rivalRules.apexEntrySwing * apexBias
          : 0;
      actor.apexOffset = mix(actor.apexOffset ?? 0, apexTarget, 1 - Math.exp(-4.2 * dt));

      const crowded = others.some(other => other && Math.abs(other.progress - old.progress) < 2.2 &&
        Math.hypot(other.position[0] - old.position[0], other.position[2] - old.position[2]) < 1.15);
      const player = trial.nextGate === 0 && old.progress > 30 ? null : rivalPlayerAhead(old, trial.rider);
      const behind = player ? null : rivalPlayerBehind(old, trial.rider);
      const wake = findWake(old, [trial.rider, ...others], actor.draft?.wake?.id);
      actor.draft = advanceDraft(actor.draft, wake, activeTime, true);
      const slingshotCut = actor.draft.charge === 1 || actor.draft.burst > 0
        ? (actor.place % 2 ? -1 : 1) * rivalRules.slingshotCutOffset : 0;
      const canDefend = behind && actor.difficulty !== 'standard' && roadHalf >= rivalRules.defendMinRoadHalf &&
        behind.gap >= rivalRules.defendMinGap && (actor.defendGain ?? 0) > .35;
      const defendShift = canDefend ? clamp(behind.side, -1, 1) * (actor.defendGain ?? 0) * rivalRules.defendMaxShift : 0;
      const yieldShift = behind && behind.gap < rivalRules.defendMinGap ? (behind.side >= 0 ? -1 : 1) * rivalRules.yieldSideShift : 0;
      const passOffset = player ? (player.side >= 0 ? -Math.min(1.5, maxLane) : Math.min(1.5, maxLane))
        : slingshotCut || defendShift || yieldShift || (crowded ? (actor.place % 2 ? -.45 : .45) : 0);
      const desired = clamp(actor.lane + passOffset, -maxLane, maxLane) * (1 - turn * .35);
      actor.lanePosition = mix(actor.lanePosition, desired, 1 - Math.exp(-3.4 * dt));

      const inCorner = Math.abs(old.steering) >= rivalRules.maximumCurve;
      const exitingCorner = actor.wasInCorner && !inCorner;
      actor.wasInCorner = inCorner;
      const nearFinish = courseLength > 0 && courseLength - old.progress <= rivalRules.tactics.finalSprintMeters;
      const playerJustPassed = Boolean(player && !actor.prevAhead);
      actor.prevAhead = Boolean(player);
      if (elapsedMs >= actor.skillCooldownUntil && sinceGo > 1.5) {
        if (nearFinish) {
          actor.skillBoostUntil = elapsedMs + rivalRules.tactics.counterDurationMs;
          actor.skillBoostRate = rivalRules.tactics.finalSprintRate;
          actor.skillBoostName = actor.run.skill;
          actor.skillCooldownUntil = elapsedMs + rivalRules.tactics.cooldownMs;
        } else if (actor.difficulty !== 'standard' && playerJustPassed && (actor.skillAffinity ?? 1) >= .95) {
          actor.skillBoostUntil = elapsedMs + rivalRules.tactics.counterDurationMs;
          actor.skillBoostRate = rivalRules.tactics.counterRate;
          actor.skillBoostName = actor.run.skill;
          actor.skillCooldownUntil = elapsedMs + rivalRules.tactics.cooldownMs;
        } else if (exitingCorner && (actor.skillAffinity ?? 1) >= 1) {
          actor.skillBoostUntil = elapsedMs + rivalRules.tactics.exitBoostDurationMs;
          actor.skillBoostRate = rivalRules.tactics.exitBoostRate;
          actor.skillBoostName = actor.run.skill;
          actor.skillCooldownUntil = elapsedMs + rivalRules.tactics.cooldownMs;
        }
      }
      if (elapsedMs >= actor.skillBoostUntil) {
        actor.skillBoostRate = 1;
        actor.skillBoostName = '';
      }

      const followGain = actor.behavior?.followGain ?? rivalRules.followGain;
      const followSpeed = Math.max(0, trial.rider.speed) + Math.max(0, (player?.gap ?? 0) - rivalRules.followGap) * followGain;
      const wakeTuning = draftingRules.vehicles[actor.vehicle];
      const rawBoost = (actor.draft.burst > 0 ? wakeTuning.burstLimit : wake?.inside ? wakeTuning.draftLimit : 1) * (actor.skillBoostRate ?? 1);
      const boost = actor.clock > elapsedMs + rivalRules.tactics.scheduleLeadMarginMs ? 1 + (rawBoost - 1) * .25 : rawBoost;
      const maxRate = boost * Math.max(.55, 1 + (actor.speedOffset ?? 0));
      const rate = player ? Math.min(maxRate, followSpeed / Math.max(1, old.speed)) : maxRate;
      actor.clock = Math.min(actor.run.time, actor.clock + activeTime * 1000 * rate);
    }
    const pose = actor.pose = rivalPose(trial.event, actor);
    pose.rival = true;
    pose.startProtected = sinceGo < rivalStartProtection;
    if (old && dt > 0 && actor.clock < actor.run.time) pose.speed = Math.max(0, (pose.progress - old.progress) / dt);
    actor.progress = pose.progress;
    const time = trial.elapsed + dt * 1000;
    while (trial.event.gates[actor.nextGate]?.distance <= actor.progress + .002) actor.splits[actor.nextGate++] = time;
    if (actor.clock >= actor.run.time) actor.finished = time;
    if (time - (actor.samples.at(-1)?.[0] ?? -Infinity) >= 100 || actor.finished !== null) {
      actor.samples.push(packPose(actor.samples.length ? time : 0, pose));
    }
  }
  trial.rider.rivalPoses = rivals.filter(actor => actor.finished === null).map(actor => actor.pose);
}

/** @param {TimeTrial} trial */
export function aiRank(trial) {
  if (!trial.rivals?.length) return null;
  const done = trial.phase === 'done';
  const progress = trial.nextGate === 0 ? -benchmarkRules.startOffset : trial.progressEstimate;
  const ahead = trial.rivals.filter(actor => actor.finished !== null
    ? !done || actor.finished < trial.elapsed : !done && actor.progress > progress).length;
  return { rank: 1 + ahead, total: 1 + trial.rivals.length };
}

/** @param {TimeTrial} trial */
export function rivalComparison(trial) {
  const rival = trial.rivals?.reduce((/** @type {Rival | null} */ best, x) => !best || x.progress > best.progress ||
    (x.finished !== null && (best.finished === null || x.finished < best.finished)) ? x : best, null);
  if (!rival || rival.samples.length < 2) return null;
  return { name: rival.name, kind: rival.name, samples: rival.samples, splits: rival.splits, time: rival.samples[rival.samples.length - 1][0] };
}
