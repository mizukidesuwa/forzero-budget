// @ts-check

import { clamp, multiply, placement, scale, subtract, transform } from '../core/math.js';
import { bicycleMotion } from '../data/ride-presentation.js';
import { FRONT, REAR, TYRE_RADIUS } from '../ride/models.js';

/**
 * @param {{ stand?: number, pedalPhase?: number, throttle?: number }} rider
 * @param {{ brakePitch: number, compression: number }} feedback
 * @param {number} grade
 * @param {number} lean
 * @param {boolean} reducedMotion
 */
export function bicyclePresentation(rider, feedback, grade, lean, reducedMotion) {
  if (reducedMotion) return { rock: 0, forkTravel: 0, bodyRoll: 0 };
  const climb = clamp((grade - bicycleMotion.climbStart) / bicycleMotion.climbRamp, 0, 1) *
    clamp(rider.throttle ?? 0, 0, 1);
  const rock = ((rider.stand ?? 0) * bicycleMotion.seatedRock + climb * bicycleMotion.climbRock) *
    Math.sin(rider.pedalPhase ?? 0);
  return {
    rock,
    bodyRoll: Math.round((lean * bicycleMotion.cornerShoulderRoll - rock * .32) * 512) / 512,
    forkTravel: clamp(feedback.brakePitch * bicycleMotion.brakeDive +
      feedback.compression * bicycleMotion.impactTravel, 0, bicycleMotion.maxForkTravel),
  };
}

/**
 * @param {ReturnType<ReturnType<typeof import('../ride/models.js').bicycleRigCache>['prepare']>} rig
 * @param {ReturnType<typeof import('./pose-stream.js').createRiderPoseMesh>} limbs
 * @param {Float32Array} root
 * @param {{ turn: number, travel: number, skin?: any, body?: any, options?: {pedalPhase?: number, tuck?: number, stand?: number, brakePitch?: number, bodyRoll?: number}, forkTravel?: number }} pose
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
