import sharedRules from './shared-rules.cjs';
import districtScenesCatalog from './district-scenes.cjs';

export const launchModes = Object.freeze(['solo', 'team', 'duel', 'chase', 'blind', 'blind-random']);

export const knownLaunchMode = value => launchModes.includes(value) ? value : 'solo';

export const chaseRules = Object.freeze({
  storageKey: 'forzero-chase-v1',
  rulesRevision: 'v2',
  loopLaps: 2,
  rejoinPenaltyMs: 2000,
  pingFadeMs: 4200,
  sightHeight: 1.1,
  sightStep: .7,
  catchHeight: 1.6,
  immediateCatchDistance: .85,
  lockDurationMs: 650,
  difficulties: Object.freeze({
    standard: Object.freeze({
      countdownSec: 3,
      leadRatio: .09,
      leadMinSec: 1.5,
      leadMaxSec: 5,
      revealDistance: 28,
      catchDistance: 3.5,
    }),
    strong: Object.freeze({
      countdownSec: 3,
      leadRatio: .11,
      leadMinSec: 2,
      leadMaxSec: 7,
      revealDistance: 23,
      catchDistance: 3,
    }),
  }),
});

export const blindNavRules = Object.freeze({
  storageKey: 'forzero-blind-v1',
  weather: 'night',
  seedAttempts: 6,
  roadbookLookAhead: 95,
  roadbookAheadMeters: 48,
  roadbookPulseMs: 2400,
  roadbookTurnFloor: Math.PI / 12,
  roadbookTightTurn: Math.PI / 2.25,
  sonarDurationMs: 1400,
  sonarMaxRadius: 42,
  sonarBeaconMs: 1800,
  headlightSpeedScale: .004,
  headlightSprintPitch: .03,
  headlightSonarBoost: .035,
  checkpointReflector: Object.freeze({
    distance: 19,
    coneDot: .88,
    height: .035,
    color: '#a0a986',
  }),
  bellCooldownMs: 2000,
  bellPulseMs: 3500,
  hazardCooldownMs: 3500,
  hazardPulseMs: 1200,
  hazardProbeDistances: Object.freeze([5.5, 9.0]),
  hazardTurnSpeedThreshold: 8.0,
});

export const onlineChaseRules = sharedRules.ONLINE_CHASE_RULES;
export const districtChaseRules = sharedRules.DISTRICT_CHASE_RULES;
export const districtRules = sharedRules.districtRules;
export const {
  UCL_DISTRICT_SCENE, SZU_DISTRICT_SCENE, SHUNDE2_DISTRICT_SCENE,
  districtScene, districtScenes, districtSceneForMap, districtSceneReference, districtChaseZoneAt, registerDistrictScene,
} = districtScenesCatalog;
export const isChaseFormat = sharedRules.isChaseFormat;
