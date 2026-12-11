// @ts-check

export const LEGACY_RIDE_RULES_REVISION = '2.6.6';
export const RIDE_RULES_REVISION = 'ride-controls-v3';
export const KNOWN_RIDE_RULES_REVISIONS = Object.freeze([
  LEGACY_RIDE_RULES_REVISION,
  'ride-controls-v1',
  'ride-controls-v2',
  RIDE_RULES_REVISION,
]);

/** @param {unknown} revision */
export function isKnownRideRulesRevision(revision) {
  return typeof revision === 'string' && KNOWN_RIDE_RULES_REVISIONS.includes(revision);
}

/** @param {unknown} revision */
export function isLegacyRideRulesRevision(revision) {
  return isKnownRideRulesRevision(revision) && revision !== RIDE_RULES_REVISION;
}

export const corneringPhysics = Object.freeze({
  flipLeanFloor: .04,
  flipLeanFull: .26,
  flipYawRateScale: .72,
  flipLeanRateScale: .84,
  saturationStart: .90,
  saturationSpan: .12,
  saturationCapGain: .10,
  understeerStart: 1.0,
  understeerSlope: .14,
  understeerFloor: .72,
  overLimitScrub: 2.1,
  chairOverLimitScrub: 1.1,
  trailBrakeMin: .08,
  trailBrakePeak: .28,
  trailBrakeMax: .46,
  trailLeanFade: .24,
  trailTurnInBonus: .09,
  highLeanBrakeStart: .44,
  highLeanBrakePenalty: .38,
  highLeanBrakeSlip: .16,
  pedalPulseAmp: .075,
  pedalPulseLowSpeed: 5.5,
});

export const wallSlidePhysics = Object.freeze({
  deadStopImpact: .88,
  frontalThreshold: .74,
  scrapeDrag: 1.65,
  frontalMinScale: .36,
  frontalMaxScale: .68,
  deadStopScale: .38,
  impactCooldownMs: 180,
});

export const brakingControls = Object.freeze({
  engageRate: 18,
  releaseRate: 24,
  initialBite: .24,
  forwardStopSpeed: .03,
  reverseHoldSeconds: .18,
  maxReverseSpeed: 2.18,
  reverseAcceleration: 2.35,
});

export const touchSteering = Object.freeze({
  deadZoneRatio: .035,
  minimumDeadZone: 4,
  fullTravelRatio: .5,
});

export const keyboardSteering = Object.freeze({ precisionMs: 90, precisionSteer: .36, fullSteerMs: 195 });

export const gamepadControls = Object.freeze({
  deadZone: .12,
  triggerThreshold: .04,
  vibrationIntervalMs: 100,
  vibrationDurationMs: 100,
  gravelVibration: .16,
  limitVibration: .27,
  impactVibration: .48,
});

export const rideFeedback = Object.freeze({
  steeringRate: 22,
  centeringRate: 26,
  brakePitchRate: 12,
  brakePitchMax: .04,
  brakeDecelerationAtFullPitch: 8,
  gravelVibrationRate: 8,
  gravelVibrationMax: .007,
  gravelVibrationFullSpeed: 10,
  gravelVibrationFrequency: 21,
  rollingAudio: Object.freeze({
    paved: Object.freeze({ gain: .035, frequency: 365, frequencyAtSpeed: 10 }),
    gravel: Object.freeze({ gain: .085, frequency: 500, frequencyAtSpeed: 35 }),
    grass: Object.freeze({ gain: .053, frequency: 225, frequencyAtSpeed: 0 }),
  }),
  gravelGrainBaseRate: 12,
  gravelGrainRateAtSpeed: 3,
  gravelGrainDepth: .45,
  slipGain: .095,
  audioFullSpeed: 12,
  surfaceMinimumSpeed: 1.2,
  slipFrequency: 760,
  slipFrequencyAtFullLoad: 600,
  gripWarningStart: .72,
  gripWarningFull: .88,
  gripOverload: .90,
  gripWarningFrequency: 305,
  gripWarningGain: .034,
  terrainImpact: Object.freeze({
    decayRate: 16, compressionMax: .037,
    edgeImpulse: .33, minimumSpeed: 3,
    edgeCompressionScale: .58, edgeGain: .043, edgeFrequency: 104,
    landingGain: .15, lightFrequency: 92, heavyFrequency: 61, landingNoiseGain: .12,
    landingNoiseFrequency: 480, landingAttack: .008, landingRelease: .024,
  }),
  soundNoiseSeed: 118583,
});

export const motorAudio = Object.freeze({
  ebike: { wave: 'sine', base: 104, speedPitch: 17, skillPitch: 64, slipPitch: 0, regenPitch: 36, gain: .035 },
  chair: { wave: 'triangle', base: 61, speedPitch: 7, skillPitch: 33, slipPitch: 0, regenPitch: 0, gain: .037 },
  trail: { wave: 'sawtooth', base: 33, speedPitch: 4.2, skillPitch: 18, slipPitch: 32, regenPitch: 0, gain: .049 },
});
