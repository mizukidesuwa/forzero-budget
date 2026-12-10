// @ts-check

import { TAU, clamp, mix } from '../core/math.js';
import { motorAudio, rideFeedback } from '../data/ride-controls.js';

/** @typedef {{ speed: number, steering: number, brakeDeceleration?: number, throttle?: number, brake?: number, slip?: number, paved?: boolean, surfaceKind?: string, vehicle?: string, gripLoad?: number, contactImpulse?: number, regenDrag?: number, skillForce?: number,
 *   terrainContact?: { front: boolean, rear: boolean } }} RideTelemetry */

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
   * @returns {{ steering: number, brakePitch: number, vibration: number, compression: number }}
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
    const gravel = rider.surfaceKind === 'gravel' && !reducedMotion && hasWheelContact(rider);
    const roughness = gravel ? clamp(Math.abs(rider.speed) / rideFeedback.gravelVibrationFullSpeed, 0, 1) : 0;
    vibration = reducedMotion ? 0 : mix(vibration, roughness * rideFeedback.gravelVibrationMax, filter(rideFeedback.gravelVibrationRate, dt));
    phase = (phase + dt * rideFeedback.gravelVibrationFrequency * TAU) % TAU;
    return { steering, brakePitch, vibration: Math.sin(phase) * vibration,
      compression: reducedMotion ? 0 : (rider.contactImpulse ?? 0) * rideFeedback.terrainImpact.compressionMax };
  };
}

/** @param {RideTelemetry} rider */
function hasWheelContact(rider) {
  const contact = rider.terrainContact;
  return !contact || contact.front || contact.rear;
}

/**
 * @param {RideTelemetry} rider
 */
export function rideAudioTargets(rider) {
  const speed = Math.abs(rider.speed);
  const speedScale = clamp((speed - rideFeedback.surfaceMinimumSpeed) / rideFeedback.audioFullSpeed, 0, 1);
  const gravel = rider.surfaceKind === 'gravel';
  const grass = rider.surfaceKind === 'grass' || (!rider.paved && !rider.surfaceKind);
  const wheelNoise = hasWheelContact(rider) ? speedScale : 0;
  const surfaceGain = wheelNoise * (gravel ? rideFeedback.gravelGain : grass ? rideFeedback.grassGain : 0);
  const slip = clamp(rider.slip ?? 0, 0, 1);
  const load = rider.gripLoad ?? 0;
  const warning = clamp((load - rideFeedback.gripWarningStart) / (rideFeedback.gripWarningFull - rideFeedback.gripWarningStart), 0, 1);
  const overload = clamp((load - rideFeedback.gripOverload) / (1 - rideFeedback.gripOverload), 0, 1);
  const skid = Math.max(slip, overload);
  const vehicle = /** @type {keyof typeof motorAudio} */ (rider.vehicle);
  const motor = motorAudio[vehicle];
  const powered = motor ? {
    wave: motor.wave,
    frequency: motor.base + speed * motor.speedPitch + Math.max(0, (rider.skillForce ?? 1) - 1) * motor.skillPitch +
      (rider.regenDrag ? motor.regenPitch : 0) + slip * motor.slipPitch,
    gain: motor.gain * Math.max(speedScale * .35, rider.throttle ?? 0, rider.regenDrag ? speedScale : 0),
  } : null;
  const freewheel = rider.vehicle === 'bike' && rider.speed > 2.8 && (rider.throttle ?? 0) < .08 && (rider.brake ?? 0) < .1;
  return {
    surfaceGain,
    surfaceFrequency: gravel ? rideFeedback.gravelFrequency + speed * rideFeedback.gravelFrequencyAtSpeed : rideFeedback.grassFrequency,
    grainRate: rideFeedback.gravelGrainBaseRate + speed * rideFeedback.gravelGrainRateAtSpeed,
    grainDepth: gravel ? surfaceGain * rideFeedback.gravelGrainDepth : 0,
    slipGain: wheelNoise * Math.max(warning * rideFeedback.gripWarningGain, skid * rideFeedback.slipGain),
    slipFrequency: mix(rideFeedback.gripWarningFrequency, rideFeedback.slipFrequency + slip * rideFeedback.slipFrequencyAtFullLoad, skid),
    thump: (rider.contactImpulse ?? 0) * rideFeedback.terrainImpact.gain,
    motor: powered,
    freewheelRate: freewheel ? Math.min(16, 4 + speed * .72) : 0,
  };
}
