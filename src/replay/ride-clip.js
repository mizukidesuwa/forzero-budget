// @ts-check
import { lerpPoint, mix } from '../core/math.js';
import { roadsideReplay } from '../data/ride-presentation.js';

/**
 * @typedef {{ position: number[], heading: number, travel: number, speed: number, vehicle: string,
 *   lean: number, chairRoll?: number, terrainPitch?: number, steering: number, brakePitch: number, vibration: number, compression: number,
 *   frontTravel?: number, rearTravel?: number, weightShift?: number,
 *   stand: number, tuck: number, pedalPhase: number, sceneTime: number, trafficTime: number }} RideSample
 * @typedef {RideSample & { time: number }} TimedSample
 */

const { samplesPerSecond, seconds, minimumSeconds } = roadsideReplay;
const capacity = seconds * samplesPerSecond + 1;

/** @param {number} from @param {number} to @param {number} t */
function turn(from, to, t) {
  return from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * t;
}

/** In-memory, single-rider recording. No GPU resources are allocated by the recorder. */
export function createRideClip() {
  /** @type {TimedSample[]} */
  const frames = [];
  let next = 0, time = 0, dueAt = 0;
  /** @param {number} i */
  const at = i => frames[(next - frames.length + capacity + i) % capacity];
  const firstTime = () => Math.max(at(0).time, at(frames.length - 1).time - seconds);
  const duration = () => frames.length ? at(frames.length - 1).time - firstTime() : 0;
  function clear() { frames.length = next = time = dueAt = 0; }

  return {
    clear, duration,
    get available() { return duration() >= minimumSeconds; },
    /** @param {number} dt @param {number} speed @param {boolean} [settling] */
    due(dt, speed, settling = false) {
      if (!(dt > 0)) return false;
      const last = frames.length ? at(frames.length - 1) : null;
      // Keep the end of a banked stop, including the first level sample.
      if (!settling && Math.abs(speed) < .12 && (!last || (Math.abs(last.speed) < .12 &&
        Math.abs(last.lean) < roadsideReplay.settledRoll && Math.abs(last.chairRoll ?? 0) < roadsideReplay.settledRoll))) return false;
      time += dt;
      if (time + .000001 < dueAt) return false;
      dueAt += (Math.floor(Math.max(0, time - dueAt) * samplesPerSecond) + 1) / samplesPerSecond;
      return true;
    },
    /** @param {RideSample} pose */
    push(pose) {
      const last = frames.length ? at(frames.length - 1) : null;
      if (last && (last.vehicle !== pose.vehicle || Math.hypot(pose.position[0] - last.position[0],
        pose.position[2] - last.position[2]) > 5 + Math.abs(pose.speed) * (time - last.time))) clear();
      frames[next] = { ...pose, position: [...pose.position], time };
      next = (next + 1) % capacity;
    },
    /** @param {number} elapsed @returns {TimedSample | null} */
    sample(elapsed) {
      if (!frames.length) return null;
      const clock = firstTime() + Math.max(0, elapsed);
      if (clock <= at(0).time) return at(0);
      if (clock >= at(frames.length - 1).time) return at(frames.length - 1);
      let lo = 0, hi = frames.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (at(mid).time <= clock) lo = mid; else hi = mid;
      }
      const a = at(lo), b = at(hi), t = (clock - a.time) / (b.time - a.time);
      return {
        time: clock, vehicle: a.vehicle, position: lerpPoint(a.position, b.position, t),
        heading: turn(a.heading, b.heading, t), pedalPhase: turn(a.pedalPhase, b.pedalPhase, t),
        travel: mix(a.travel,b.travel,t), speed: mix(a.speed,b.speed,t), lean: mix(a.lean,b.lean,t),
        chairRoll: mix(a.chairRoll ?? 0, b.chairRoll ?? 0, t),
        terrainPitch: a.terrainPitch === undefined || b.terrainPitch === undefined
          ? a.terrainPitch ?? b.terrainPitch : mix(a.terrainPitch, b.terrainPitch, t),
        steering: mix(a.steering,b.steering,t), brakePitch: mix(a.brakePitch,b.brakePitch,t),
        vibration: mix(a.vibration,b.vibration,t), compression: mix(a.compression,b.compression,t),
        frontTravel: mix(a.frontTravel ?? 0,b.frontTravel ?? 0,t), rearTravel: mix(a.rearTravel ?? 0,b.rearTravel ?? 0,t),
        weightShift: mix(a.weightShift ?? 0,b.weightShift ?? 0,t),
        stand: mix(a.stand,b.stand,t), tuck: mix(a.tuck,b.tuck,t),
        sceneTime: mix(a.sceneTime,b.sceneTime,t), trafficTime: mix(a.trafficTime,b.trafficTime,t),
      };
    },
  };
}
