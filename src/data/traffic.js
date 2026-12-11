export const trafficRules = {
  seedVersion: 1,
  seedPrefix: 'traffic',
  collision: {
    sameVehicleImmunityMs: 780,
    globalRecoveryMs: 160,
    unstuckWindowMs: 960,
    minDisplacement: .04,
    pushOut: .06,
    rollbackSpeed: 1.2,
    sideImpactThreshold: .44,
    sideSpeedScale: .78,
    frontalSpeedScale: .45,
    playerPushScale: .68,
    riderSpeedScale: .72,
  },
};

export const flyoverClearance = { accessHeight: .40, obstructionHeight: 2.78, deckTolerance: .34 };

export const onlineContactRules = {
  // Longitudinal extents follow the front and rear of each vehicle model.
  // Mass is relative to the stock bicycle and rider.
  bodies: {
    bike: {front:1.0,rear:.97,halfWidth:.27,mass:1},
    ebike: {front:.98,rear:.92,halfWidth:.27,mass:1.15},
    trail: {front:1.07,rear:1.0,halfWidth:.32,mass:1.6},
    chair: {front:.55,rear:.42,halfWidth:.35,mass:1.1},
  },
  maxHeightGap:1.55, nearDistance:3.6, coincidentDistance:.20, clearance:.025,
  minimumApproach:.45, restitution:.22, maxImpulse:6, maxSpeed:30,
  driftDecay:5, driftStop:.04, contactCooldownMs:700, packetAgeMs:650,
};

export const londonTraffic = {
  routes: [
    { roads: ['euston'], count: 8, speed: 11.8, buses: true },
    { roads: ['gower'], count: 6, speed: 9.5, buses: true },
    { roads: ['court'], count: 7, speed: 10.8, buses: true },
    { roads: ['bedford'], count: 4, speed: 8.7 },
    { roads: ['woburnPlace', 'woburnLower'], count: 6, speed: 10.2, buses: true },
    { roads: ['russellNorth', 'russellEast', 'russellSouth', 'russellWest'], count: 5, speed: 8.3, loop: true },
  ],
  lane: 2.05, wideLane: 2.6, busEvery: 4, busesPerRoute: 1,
  reentryDistance: 48, terminalFade: 17, collisionOpacity: .7,
  formation: { sparse: 3, standard: 5, gap: 34, sightDistance: 110, sightDot: .66 },
  render: { detailDistance: 75, fadeDistance: 166, drawDistance: 190 },
  dimensions: { cab: { halfL: 2.25, halfW: .96, height: 1.8 }, bus: { halfL: 4.65, halfW: 1.20, height: 3.8 } },
};
