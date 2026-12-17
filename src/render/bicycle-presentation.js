// @ts-check

import { clamp, multiply, placement, scale, subtract, transform } from '../core/math.js';
import { bicycleMotion } from '../data/ride-presentation.js';
import { FRONT, REAR, TYRE_RADIUS } from '../ride/models.js';

/**
 * @param {{ brakePitch: number, compression: number, frontTravel?:number, rearTravel?:number }} feedback
 * @param {number} lean
 * @param {boolean} reducedMotion
 */
export function bicyclePresentation(feedback, lean, reducedMotion) {
  if (reducedMotion) return { forkTravel: 0, bodyRoll: 0 };
  const stroke = feedback.frontTravel === undefined ? 0 :
    feedback.frontTravel - (feedback.rearTravel ?? 0);
  return {
    bodyRoll: Math.round(lean * bicycleMotion.cornerShoulderRoll * 512) / 512,
    forkTravel: clamp(feedback.brakePitch * bicycleMotion.brakeDive * (feedback.frontTravel === undefined ? 1 : .55) +
      Math.max(stroke, feedback.compression * bicycleMotion.impactTravel), 0, bicycleMotion.maxForkTravel),
  };
}

/** Quantize continuous pose inputs for the rider mesh cache in live rides and replays.
 * @param {{pedalPhase?:number, tuck?:number, stand?:number, footStep?:number, speed?:number, airtime?:number}} rider
 * @param {{brakePitch:number, frontTravel?:number, rearTravel?:number}} feedback
 * @param {number} bodyRoll
 */
export function bicycleRiderOptions(rider, feedback, bodyRoll) {
  const impact = Math.max(0, Math.min(feedback.frontTravel ?? 0, feedback.rearTravel ?? 0));
  const reverse = rider.airtime ? 0 : clamp(-(rider.speed ?? 0) / .4, 0, 1);
  return {
    pedalPhase: rider.pedalPhase ?? 0, footStep: reverse || rider.footStep, reversing: reverse > 0, bodyRoll,
    tuck: Math.round((rider.tuck ?? 0) * 256) / 256,
    stand: Math.round((rider.stand ?? 0) * 256) / 256,
    brakePitch: Math.round(feedback.brakePitch * 1024) / 1024,
    impact: Math.round(impact * 1024) / 1024,
  };
}

/**
 * @param {ReturnType<ReturnType<typeof import('../ride/models.js').bicycleRigCache>['prepare']>} rig
 * @param {ReturnType<typeof import('./pose-stream.js').createRiderPoseMesh>} limbs
 * @param {Float32Array} root
 * @param {{ turn: number, travel: number, skin?: any, body?: any, options?: Partial<ReturnType<typeof bicycleRiderOptions>>, forkTravel?: number }} pose
 */
export function bicycleRenderPose(rig, limbs, root, { turn, travel, skin, body, options, forkTravel = 0 }) {
  const fork = placement(rig.pivot, 0, turn);
  const steer = multiply(fork, placement(scale(rig.pivot, -1)));
  const front = transform(steer, FRONT);
  const spin = -travel / TYRE_RADIUS;
  let chassis = root, offsetFork = fork;
  if (forkTravel > 0) {
    // Pitch around the rear hub and telescope the fork to the original front hub.
    const dive = -Math.atan2(forkTravel, front[0] - REAR[0]);
    chassis = multiply(root, multiply(placement(REAR, 0, 0, dive), placement(scale(REAR, -1))));
    const frontInChassis = transform(placement(REAR, 0, 0, -dive), subtract(front, REAR));
    offsetFork = multiply(placement(subtract(frontInChassis, front)), fork);
  }
  const bodyPose = multiply(chassis, limbs.bicycle(rig, skin, turn, steer, travel, options));
  const forkItems = forkTravel > 0
    ? [[rig.forkUpper, multiply(chassis, fork)], [rig.forkLower, multiply(chassis, offsetFork)]]
    : [[rig.fork, multiply(root, fork)]];
  return {
    bodyPose,
    items: [
      [rig.frame, chassis],
      [rig.wheel, multiply(root, placement(REAR, 0, 0, spin))],
      [rig.wheel, multiply(root, placement(front, 0, turn, spin))],
      ...forkItems,
      [body ?? rig.body, bodyPose],
      [limbs.mesh, chassis],
    ],
  };
}
