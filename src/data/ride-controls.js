// @ts-check

export const LEGACY_RIDE_RULES_REVISION = '2.6.6';
export const RIDE_RULES_REVISION = 'ride-controls-v1';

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
  gravelGain: .085,
  gravelGrainBaseRate: 12,
  gravelGrainRateAtSpeed: 3,
  gravelGrainDepth: .45,
  grassGain: .053,
  slipGain: .095,
  audioFullSpeed: 12,
  surfaceMinimumSpeed: 1.2,
  gravelFrequency: 500,
  gravelFrequencyAtSpeed: 35,
  grassFrequency: 225,
  slipFrequency: 760,
  slipFrequencyAtFullLoad: 600,
  soundNoiseSeed: 118583,
});
