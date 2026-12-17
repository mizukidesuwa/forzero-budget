// @ts-check
import { rewindRules } from '../data/race.js';

/** @typedef {import('./time-trial.js').TimeTrial} Trial
 * @typedef {{vehicleUntil: WeakMap<object,number>, bumper:{van:object,since:number,last:number,side:number}|null,
 *   blockedSince:number|null, globalUntil:number, wallUntil:number}} Collision
 * @typedef {ReturnType<typeof import('../ride/physics.js').makeCyclist> & {
 *   suspension?: import('../ride/dynamics.js').Suspension, contactDrift?:number[]|null,
 *   trafficKick?:{x:number,z:number,position:number[],lift:number}|null,
 *   riderContactUntil?:Map<string,number>, collisionState?:Collision
 * }} Rider
 */

/** Terrain, position, and drafting observations are replaced each step. Copy only
 * mutable integrators. Retain active actor identities for cooldowns, never the map.
 * @param {Rider} rider @param {object[]} actors @param {number} clock */
function saveRider(rider, actors, clock) {
  const copy = {...rider};
  const { suspension, trafficKick, contactDrift, riderContactUntil, collisionState } = rider;
  if (suspension) copy.suspension = {...suspension, front:{...suspension.front}, rear:{...suspension.rear}};
  if (trafficKick) copy.trafficKick = {...trafficKick};
  if (contactDrift) copy.contactDrift = contactDrift.slice();
  if (riderContactUntil) copy.riderContactUntil = new Map(riderContactUntil);
  if (collisionState) {
    const vehicleUntil = new WeakMap();
    for (const actor of actors) {
      const until = collisionState.vehicleUntil.get(actor);
      if (until !== undefined && until > clock * 1000) vehicleUntil.set(actor, until);
    }
    const bumper = collisionState.bumper && {...collisionState.bumper};
    Object.defineProperty(copy, 'collisionState', {writable:true, configurable:true,
      value:{...collisionState, vehicleUntil, bumper}});
  }
  return copy;
}

/** Only a local practice attempt owns mutable split times. Its pose buffer is
 * append-only between compactions and can be trimmed instead of copied.
 * @param {Trial} trial @param {number} clock */
function sample(trial, clock) {
  if (!trial.frames || !trial.splits || !trial.cornerScores) throw Error('Cannot rewind an uninitialised ride');
  const practice = trial.phase === 'race';
  const traffic = practice ? trial.raceTraffic : trial.freeTraffic;
  const { elapsed, nextGate, routeAnchor, lastGatePass, lastRejoin, rejoinReason, missedGate, onGuide,
    cornerIndex, cornerEntryAt, lastCorner, nextRecording, trafficElapsed, freeClock, moved } = trial;
  return {
    clock,
    rider:saveRider(trial.rider, traffic?.vehicles ?? [], clock),
    freeClock, moved,
    practice:practice ? {
      elapsed, nextGate, routeAnchor, lastGatePass, lastRejoin, rejoinReason, missedGate, onGuide,
      cornerIndex, cornerEntryAt, lastCorner, nextRecording, trafficElapsed,
      feedbackStats:{...trial.feedbackStats}, splits:trial.splits.slice(), cornerScores:trial.cornerScores.slice(),
    } : null,
    frameCount:trial.frames.length,
  };
}

/** A per-player, single-branch history. Nothing is written to disk. The host
 * supplies activity and scene availability because practice has no UI dependency.
 * @param {Trial} trial
 * @param {() => boolean} allowed
 */
export function createRideRewind(trial, allowed) {
  const {seconds, samplesPerSecond, minimumSeconds} = rewindRules;
  const capacity = seconds * samplesPerSecond + 1;
  /** @type {ReturnType<typeof sample>[]} */
  const frames = [];
  let cursor = 0, lastBucket = -Infinity;
  /** @type {{rider:Trial['rider'], event:Trial['event'], attemptId:Trial['attemptId'],
   *   bike:unknown, tuning:unknown, world:Trial['worldQuery'], environment:Trial['rideEnvironment'],
   *   poses:Trial['frames'], trafficSeed:unknown}|null} */
  let owner = null;
  const clock = () => trial.phase === 'race' ? trial.trafficElapsed : trial.freeClock;
  const trafficSeed = () => trial.phase === 'race' ? trial.raceTraffic?.seed : trial.freeTraffic?.seed;

  function eligible() {
    if (!allowed() || trial.online || trial.challengeRun || trial.rivals.length) return false;
    const active = trial.gameplay.active;
    if (trial.phase === 'free') return !trial.rideEnvironment && !active;
    return trial.phase === 'race' && Boolean(trial.practice) && active?.actionId === 'time-trial' &&
      active.attemptId === trial.attemptId;
  }

  function sameRide() {
    return owner && owner.event === trial.event && owner.world === trial.worldQuery &&
      owner.rider === trial.rider && owner.bike === trial.rider.bike && owner.tuning === trial.rider.tuning &&
      owner.attemptId === trial.attemptId && owner.environment === trial.rideEnvironment &&
      owner.poses === trial.frames && owner.trafficSeed === trafficSeed();
  }

  function clear() {
    owner = null;
    frames.length = cursor = 0;
    lastBucket = -Infinity;
  }

  function record() {
    if (!eligible()) {
      if (owner) clear();
      return;
    }
    const time = clock();
    const bucket = Math.floor(time * samplesPerSecond + 1e-8);
    if (!sameRide() || bucket < lastBucket) {
      clear();
      owner = {event:trial.event, rider:trial.rider, bike:trial.rider.bike, tuning:trial.rider.tuning,
        world:trial.worldQuery, attemptId:trial.attemptId, environment:trial.rideEnvironment,
        poses:trial.frames, trafficSeed:trafficSeed()};
    }
    if (bucket === lastBucket) return;
    lastBucket = bucket;
    frames[cursor] = sample(trial, time);
    cursor = (cursor + 1) % capacity;
  }

  function target() {
    if (!eligible() || !sameRide() || !frames.length) return null;
    const time = clock();
    const first = frames.length < capacity ? 0 : cursor;
    for (let i = 0; i < frames.length; i++) {
      const frame = frames[(first + i) % capacity];
      const age = time - frame.clock;
      if (age > seconds + 1e-7) continue;
      return age + 1e-7 >= minimumSeconds ? frame : null;
    }
    return null;
  }

  function restore() {
    const frame = target();
    if (!frame || !trial.frames) return false;
    trial.rider = frame.rider;
    trial.previousRiderPose = null;
    trial.freeClock = frame.freeClock;
    trial.freeHazardNotice = null;
    trial.moved = frame.moved;
    trial.accumulator = 0;
    if (frame.practice) {
      Object.assign(trial,frame.practice);
      trial.frames.length = frame.frameCount;
      trial.rewoundPractice = true;
    }
    clear();
    return true;
  }

  return {record, clear, restore, get available() { return target() !== null; }};
}
