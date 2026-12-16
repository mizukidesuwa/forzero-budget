// @ts-check

import { TAU, clamp, mix } from '../core/math.js';
import { motorAudio, rideFeedback } from '../data/ride-controls.js';
import { chassis } from '../data/dynamics.js';
import { terrainContactRules } from '../data/surfaces.js';

/** @typedef {{ speed: number, steering: number, brakeDeceleration?: number, throttle?: number, brake?: number, slip?: number, paved?: boolean, surfaceKind?: string, vehicle?: string, gripLoad?: number, contactImpulse?: number, regenDrag?: number, skillForce?: number,
 *   suspension?:import('./dynamics.js').Suspension,
 *   roughness?: number, rpm?: number, dynamicLoad?: number, crashTime?: number, landingImpulse?: number, terrainContact?: { front: boolean, rear: boolean, frontSurface?: string | null,
 *   rearSurface?: string | null, landing?: number, pitch?:number }, frontLoad?:number }} RideTelemetry */

/** Signed rider response, positive for compression. The simulation filters
 * acceleration including gravity. Compensate for grade so uphill coasting
 * does not look like braking. Read only, including on replay and reset.
 * @param {RideTelemetry} rider @returns {number} */
export function loadResponse(rider) {
  const kind=/** @type {keyof typeof chassis} */ (rider.vehicle);
  const car=chassis[kind], contact=rider.terrainContact;
  if(!car || rider.frontLoad===undefined || !contact) {
    return clamp((rider.brakeDeceleration??0)/rideFeedback.brakeDecelerationAtFullPitch,0,1);
  }
  if(rider.speed<=0 || rider.crashTime || !contact.front || !contact.rear) return 0;
  const [rear,front]=terrainContactRules.axles[kind];
  const grade=Math.tan(contact.pitch??0);
  const shift=rider.frontLoad-car.front-car.cog*grade/(front-rear);
  const {deadBand,fullDive,fullDrive,driveLimit,moving}=rideFeedback.loadResponse;
  const dive=clamp((shift-deadBand)/(fullDive-deadBand),0,1);
  const drive=clamp((-shift-deadBand)/(fullDrive-deadBand),0,1);
  return (dive-driveLimit*drive)*Math.min(1,rider.speed/moving);
}

/** @param {number} rate @param {number} dt */
function filter(rate, dt) {
  return 1 - Math.exp(-rate * dt);
}

export function createRideFeedback(axleFeedback=false) {
  /** @type {RideTelemetry | undefined} */
  let previousRider;
  let steering = 0, brakePitch = 0, vibration = 0, phase = 0;
  /**
   * @param {RideTelemetry} rider
   * @param {number} target
   * @param {number} dt
   * @param {boolean} reducedMotion
   * @returns {{ steering: number, brakePitch: number, vibration: number, compression: number, frontTravel: number, rearTravel: number, weightShift: number }}
   */
  return (rider, target, dt, reducedMotion) => {
    if (rider !== previousRider) {
      previousRider = rider;
      steering = rider.steering;
      brakePitch = vibration = phase = 0;
    }
    steering = mix(steering, target, filter(target ? rideFeedback.steeringRate : rideFeedback.centeringRate, dt));
    const spring = axleFeedback ? rider.suspension : undefined;
    const stroke = spring ? spring.front.travel - spring.rear.travel : 0;
    const response = axleFeedback ? clamp(loadResponse(rider) + stroke * 3, -.78, 1) :
      clamp((rider.brakeDeceleration ?? 0) / rideFeedback.brakeDecelerationAtFullPitch, 0, 1);
    brakePitch = axleFeedback && reducedMotion ? 0 :
      mix(brakePitch, response * rideFeedback.brakePitchMax, filter(rideFeedback.brakePitchRate, dt));
    const [front, rear] = wheelMaterials(rider);
    const gravelShare = ((front === 'gravel' ? 1 : 0) + (rear === 'gravel' ? 1 : 0)) / 2;
    const roughness = reducedMotion ? 0 : Math.max(gravelShare, rider.roughness ?? 0) * clamp(Math.abs(rider.speed) / rideFeedback.gravelVibrationFullSpeed, 0, 1);
    vibration = reducedMotion ? 0 : mix(vibration, roughness * rideFeedback.gravelVibrationMax, filter(rideFeedback.gravelVibrationRate, dt));
    phase = (phase + dt * rideFeedback.gravelVibrationFrequency * TAU) % TAU;
    const impact = rideFeedback.terrainImpact;
    const compression = Math.max(landingStrength(rider), (rider.contactImpulse ?? 0) * impact.edgeCompressionScale,
      spring ? clamp(spring.front.travel / impact.compressionMax, 0, 1) : 0);
    const pulse = !reducedMotion && rider.crashTime ? (rider.contactImpulse ?? 0) * impact.vibrationMax : 0;
    // Keep both signed strokes. The rear wheel may be unloading while the
    // front dives, or both wheels may compress together on a landing.
    const posture = reducedMotion ? undefined : spring;
    return { steering, brakePitch, vibration: Math.sin(phase) * (vibration + pulse),
      frontTravel: posture?.front.travel ?? 0, rearTravel: posture?.rear.travel ?? 0,
      weightShift: posture?.weightShift ?? 0,
      compression: reducedMotion ? 0 : compression * impact.compressionMax };
  };
}

/** @param {RideTelemetry} rider @returns {[string | null, string | null]} */
function wheelMaterials(rider) {
  const contact = rider.terrainContact;
  const center = rider.surfaceKind ?? (rider.paved === false ? 'grass' : 'paved');
  return !contact ? [center, center] : [
    contact.front ? contact.frontSurface ?? center : null,
    contact.rear ? contact.rearSurface ?? center : null,
  ];
}

/** @param {RideTelemetry} rider */
function landingStrength(rider) {
  return clamp(rider.landingImpulse ?? rider.terrainContact?.landing ?? 0, 0, 1);
}

/** @param {string | null} material */
function rollingAudio(material) {
  const profiles = rideFeedback.rollingAudio;
  return material === null ? null : material === 'gravel' || material === 'grass' ? profiles[material] : profiles.paved;
}

/**
 * @param {RideTelemetry} rider
 */
export function rideAudioTargets(rider) {
  const speed = Math.abs(rider.speed);
  const speedScale = clamp((speed - rideFeedback.surfaceMinimumSpeed) / rideFeedback.audioFullSpeed, 0, 1);
  const [front, rear] = wheelMaterials(rider);
  const frontTone = rollingAudio(front), rearTone = rollingAudio(rear);
  const fallbackTone = frontTone ?? rearTone ?? rideFeedback.rollingAudio.paved;
  const firstTone = frontTone ?? fallbackTone, secondTone = rearTone ?? fallbackTone;
  const wheelNoise = frontTone || rearTone ? speedScale : 0;
  const surfaceGain = wheelNoise * (1 + (rider.roughness ?? 0) * .36) * ((frontTone?.gain ?? 0) + (rearTone?.gain ?? 0)) / 2;
  const grit = ((front === 'gravel' ? 1 : 0) + (rear === 'gravel' ? 1 : 0)) / 2;
  const slip = clamp(rider.slip ?? 0, 0, 1);
  const load = Math.max(rider.gripLoad ?? 0, rider.dynamicLoad ?? 0);
  const warning = clamp((load - rideFeedback.gripWarningStart) / (rideFeedback.gripWarningFull - rideFeedback.gripWarningStart), 0, 1);
  const overload = clamp((load - rideFeedback.gripOverload) / (1 - rideFeedback.gripOverload), 0, 1);
  const skid = Math.max(slip, overload);
  const vehicle = /** @type {keyof typeof motorAudio} */ (rider.vehicle);
  const motor = motorAudio[vehicle];
  const powered = motor ? {
    wave: motor.wave,
    frequency: motor.base + (vehicle === 'trail' && rider.rpm ? rider.rpm / 86 : speed * motor.speedPitch) + Math.max(0, (rider.skillForce ?? 1) - 1) * motor.skillPitch +
      (rider.regenDrag ? motor.regenPitch : 0) + slip * motor.slipPitch,
    gain: motor.gain * Math.max(speedScale * .35, rider.throttle ?? 0, rider.regenDrag ? speedScale : 0),
  } : null;
  const freewheel = rider.vehicle === 'bike' && rider.speed > 2.8 && (rider.throttle ?? 0) < .08 && (rider.brake ?? 0) < .1;
  const impact = rideFeedback.terrainImpact;
  const landing = landingStrength(rider);
  const edge = Math.max(0, (rider.contactImpulse ?? 0) - landing);
  return {
    surfaceGain,
    surfaceFrequency: (firstTone.frequency + secondTone.frequency +
      speed * (firstTone.frequencyAtSpeed + secondTone.frequencyAtSpeed)) / 2,
    grainRate: rideFeedback.gravelGrainBaseRate + speed * rideFeedback.gravelGrainRateAtSpeed,
    grainDepth: wheelNoise * grit * rideFeedback.rollingAudio.gravel.gain * rideFeedback.gravelGrainDepth,
    slipGain: wheelNoise * Math.max(warning * rideFeedback.gripWarningGain, skid * rideFeedback.slipGain),
    slipFrequency: mix(rideFeedback.gripWarningFrequency, rideFeedback.slipFrequency + slip * rideFeedback.slipFrequencyAtFullLoad, skid),
    thump: landing * impact.landingGain + edge * impact.edgeGain,
    thumpFrequency: landing ? mix(impact.lightFrequency, impact.heavyFrequency, landing) : impact.edgeFrequency,
    landingNoise: landing * landing * impact.landingNoiseGain,
    motor: powered,
    freewheelRate: freewheel ? Math.min(16, 4 + speed * .72) : 0,
  };
}
