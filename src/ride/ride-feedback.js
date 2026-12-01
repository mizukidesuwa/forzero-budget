// @ts-check

import { TAU, clamp, mix } from '../core/math.js';
import { rideFeedback } from '../data/ride-controls.js';

/** @typedef {{ speed: number, steering: number, brakeDeceleration?: number, throttle?: number, brake?: number, slip?: number, paved?: boolean, surfaceKind?: string, vehicle?: string }} RideTelemetry */

/** @param {number} rate @param {number} dt */
function filter(rate, dt) {
  return 1 - Math.exp(-rate * dt);
}

export function createRideFeedback() {
  /** @type {RideTelemetry | undefined} */
  let previousRider;
  let steering = 0, brakePitch = 0, vibration = 0, phase = 0;
  /**
   * @param {RideTelemetry} rider
   * @param {number} target
   * @param {number} dt
   * @param {boolean} reducedMotion
   * @returns {{ steering: number, brakePitch: number, vibration: number }}
   */
  return (rider, target, dt, reducedMotion) => {
    if (rider !== previousRider) {
      previousRider = rider;
      steering = rider.steering;
      brakePitch = vibration = phase = 0;
    }
    steering = mix(steering, target, filter(target ? rideFeedback.steeringRate : rideFeedback.centeringRate, dt));
    const deceleration = clamp((rider.brakeDeceleration ?? 0) / rideFeedback.brakeDecelerationAtFullPitch, 0, 1);
    brakePitch = mix(brakePitch, deceleration * rideFeedback.brakePitchMax, filter(rideFeedback.brakePitchRate, dt));
    const gravel = rider.surfaceKind === 'gravel' && !reducedMotion;
    const roughness = gravel ? clamp(Math.abs(rider.speed) / rideFeedback.gravelVibrationFullSpeed, 0, 1) : 0;
    vibration = reducedMotion ? 0 : mix(vibration, roughness * rideFeedback.gravelVibrationMax, filter(rideFeedback.gravelVibrationRate, dt));
    phase = (phase + dt * rideFeedback.gravelVibrationFrequency * TAU) % TAU;
    return { steering, brakePitch, vibration: Math.sin(phase) * vibration };
  };
}

/**
 * @param {RideTelemetry} rider
 * @returns {{ surfaceGain: number, surfaceFrequency: number, grainRate: number, grainDepth: number, slipGain: number, slipFrequency: number, freewheelRate: number }}
 */
export function rideAudioTargets(rider) {
  const speed = Math.abs(rider.speed);
  const speedScale = clamp((speed - rideFeedback.surfaceMinimumSpeed) / rideFeedback.audioFullSpeed, 0, 1);
  const gravel = rider.surfaceKind === 'gravel';
  const grass = rider.surfaceKind === 'grass' || (!rider.paved && !rider.surfaceKind);
  const surfaceGain = speedScale * (gravel ? rideFeedback.gravelGain : grass ? rideFeedback.grassGain : 0);
  const slip = clamp(rider.slip ?? 0, 0, 1);
  const freewheel = rider.vehicle === 'bike' && rider.speed > 2.8 && (rider.throttle ?? 0) < .08 && (rider.brake ?? 0) < .1;
  return {
    surfaceGain,
    surfaceFrequency: gravel ? rideFeedback.gravelFrequency + speed * rideFeedback.gravelFrequencyAtSpeed : rideFeedback.grassFrequency,
    grainRate: rideFeedback.gravelGrainBaseRate + speed * rideFeedback.gravelGrainRateAtSpeed,
    grainDepth: gravel ? surfaceGain * rideFeedback.gravelGrainDepth : 0,
    slipGain: speedScale * slip * rideFeedback.slipGain,
    slipFrequency: rideFeedback.slipFrequency + slip * rideFeedback.slipFrequencyAtFullLoad,
    freewheelRate: freewheel ? Math.min(16, 4 + speed * .72) : 0,
  };
}
