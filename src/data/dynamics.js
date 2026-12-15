// @ts-check
// Distances in metres, mass in kg including the rider, rates in radians/second.
export const chassis = Object.freeze({
  bike:  { mass: 87, front: .44, cog: .87, pivot: 1.09, response: 16, slide: .83, wheelie: 7.1, stop: 8.1 },
  ebike: { mass: 128, front: .47, cog: .68, pivot: .74, response: 14, slide: .72, wheelie: 7.4, stop: 9.6 },
  trail: { mass: 168, front: .46, cog: .72, pivot: .52, response: 12, slide: 1, wheelie: 7.6, stop: 8.3 },
  chair: { mass: 112, front: .31, cog: .46, pivot: 3.14, response: 18, slide: .91, wheelie: 6.8, stop: 10.8 },
});
export const traction = Object.freeze({
  walkDelay: .22, walkSpeed: .67, track: .56, roadDrag: .0032,
  glueGrip: 1.35, glueWet: .34, glueRolling: 1.48,
  capacitorCharge: .12, gravityLift: .15, engineBrake: .53,
  gears: [0, 6, 10.5, 15, 19], shiftTime: .115, downshiftGap: 1.4,
  windPush: .026, reverseResponse: 1.25,
  maxSlide: 1.26, recovery: .5, tipTime: .46,
  steeringRecovery: .30, recoveryDrag: .48, slideRetention: .64, landingRetention: .68, landingMinRetention: .40,
  trimPitch: .18, trimYaw: .10, trimResponse: 5, trickRamp: 4,
  trickDelay: .18, airPitch: 3.95, airYaw: 3.25, crashAngle: 1.06,
  collisionSpeed: 11.7, rebound: .17, landingSpeed: 8,
});
export const contactMaterials = Object.freeze({
  road:     { grip: 1, wet: 1, rolling: 1, bump: 0, vibration: 0 },
  tiles:    { grip: .96, wet: .87, rolling: 1.06, bump: .10, vibration: .19 },
  shoulder: { grip: .84, wet: .88, rolling: 1.32, bump: .31, vibration: .68 },
  gravel:   { grip: 1, wet: .95, rolling: 1, bump: .18, vibration: .77 },
  grass:    { grip: 1, wet: .91, rolling: 1, bump: .24, vibration: .44 },
  mud:      { grip: .79, wet: .89, rolling: 1.55, bump: .22, vibration: .34 },
  curb:     { grip: .94, wet: .89, rolling: 1.1, bump: .54, vibration: .32 },
});
