// @ts-check

import { brakingControls } from '../data/ride-controls.js';
import { clamp, mix } from '../core/math.js';

/** @typedef {{ steering?: number, left?: boolean, right?: boolean }} SteeringInput */
/** @typedef {{ brake: number, speed: number, stationaryBrake: number, brakeHeldFromMotion?: boolean, brakePress?: number, brakeDeceleration?: number }} BrakeState */
/** @typedef {{ brake?: boolean, brakePress?: number }} BrakeInput */

/** @param {SteeringInput} input @returns {number} */
export function steeringAxis(input) {
  const axis = input.steering;
  if (typeof axis === 'number' && Number.isFinite(axis)) return clamp(axis, -1, 1);
  return Number(Boolean(input.right)) - Number(Boolean(input.left));
}

/**
 * @param {BrakeState} rider
 * @param {BrakeInput} input
 * @param {number} dt
 */
export function updateBrakePressure(rider, input, dt) {
  const { engageRate, releaseRate, forwardStopSpeed, initialBite } = brakingControls;
  if (!input.brake || (input.brakePress !== undefined && rider.brakePress !== input.brakePress)) {
    rider.brakeHeldFromMotion = false;
    rider.stationaryBrake = 0;
  }
  rider.brakePress = input.brakePress;
  rider.brakeDeceleration = 0;
  const rate = input.brake ? engageRate : releaseRate;
  rider.brake = mix(rider.brake, input.brake ? 1 : 0, 1 - Math.exp(-rate * dt));
  if (input.brake && rider.speed > forwardStopSpeed && !rider.brakeHeldFromMotion) {
    rider.brakeHeldFromMotion = true;
    rider.brake = Math.max(initialBite, rider.brake);
  }
}

/**
 * @param {BrakeState} rider
 * @param {number} deceleration
 * @param {number} dt
 */
export function applyBraking(rider, deceleration, dt) {
  const { forwardStopSpeed, reverseHoldSeconds, maxReverseSpeed, reverseAcceleration } = brakingControls;
  if (rider.brakeHeldFromMotion) {
    const previous = rider.speed;
    rider.speed = Math.max(0, previous - Math.max(0, deceleration) * dt);
    if (rider.speed <= forwardStopSpeed) rider.speed = 0;
    rider.brakeDeceleration = Math.max(0, (previous - rider.speed) / dt);
    return;
  }
  if (rider.speed > 0) rider.speed = 0;
  rider.stationaryBrake += dt;
  if (rider.stationaryBrake > reverseHoldSeconds) {
    rider.speed = Math.max(-maxReverseSpeed, rider.speed - rider.brake * reverseAcceleration * dt);
  }
}
