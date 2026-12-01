// @ts-check
import { ROAD_Y, mix } from '../core/math.js';

/** @typedef {import('../data/district-scenes.cjs').DistrictScene} DistrictScene */
/** @typedef {typeof import('../data/district-rules.cjs').DISTRICT_CHASE_RULES} DistrictChaseRules */
/** @typedef {{buildingAt: (x: number, z: number, margin: number, y: number) => unknown, rideElevation: (x: number, z: number) => number}} DistrictWorldQuery */
/** @typedef {{scene: Readonly<DistrictScene>, rules: DistrictChaseRules, query: DistrictWorldQuery}} DistrictChaseContext */
/** @typedef {{triggered: boolean, clueId: string | null, zones: DistrictScene['zones']}} DistrictChaseView */
/** @typedef {import('./online-chase.js').OnlineChaseActiveSnapshot} ChaseSnapshot */
/** @typedef {import('./online-chase.js').OnlineChaseRemoteRider} RemoteRider */
/** @typedef {import('./online-chase.js').OnlineChasePeerEvaluation} PeerEvaluation */

/**
 * @param {DistrictChaseContext} context
 */
export function districtChaseSpawn({ scene, query }) {
  const { x, z, heading } = scene.start;
  return { position: [x, ROAD_Y + query.rideElevation(x, z), z], heading };
}

/**
 * @param {DistrictChaseContext} context
 * @param {readonly number[]} from
 * @param {readonly number[]} to
 * @returns {{distance: number, visible: boolean}}
 */
export function districtChaseContact({rules,query},from,to) {
  const distance = Math.hypot(to[0]-from[0],to[2]-from[2]);
  if (distance>rules.revealDistance || Math.abs(to[1]-from[1])>rules.catchHeight) return {distance,visible:false};
  const steps = Math.max(2,Math.ceil(distance/rules.sightStep));
  for (let i=1;i<steps;i++) {
    const t = i/steps;
    const x = mix(from[0],to[0],t), z = mix(from[2],to[2],t);
    const y = mix(from[1],to[1],t)+rules.sightHeight;
    if (query.buildingAt(x,z,0,y)) return {distance,visible:false};
  }
  return {distance,visible:true};
}

/**
 * @param {DistrictChaseContext} context
 * @param {ChaseSnapshot} snap
 * @param {{id:string,ms:number} | null | undefined} trigger
 * @param {readonly number[] | null | undefined} selfPos
 * @param {readonly RemoteRider[] | null | undefined} remoteRiders
 * @returns {PeerEvaluation}
 */
export function evaluateDistrictChase(context,snap,trigger,selfPos,remoteRiders) {
  const {scene,rules} = context;
  const playing = snap.phase==='race' && !snap.hunterLocked && !snap.isCaught && snap.remainingMs>0;
  const remote = playing ? remoteRiders?.find(r=>!snap.retiredIds.has(r.id)) : null;
  const contact = selfPos && remote ? districtChaseContact(context,selfPos,remote.position) : null;
  const clueId = trigger && snap.role==='hunter' && snap.elapsedMs-trigger.ms<rules.clueMs ? trigger.id : null;
  return {
    snap,
    district:{triggered:Boolean(trigger),clueId,zones:scene.zones},
    visibleRiders:remote && contact?.visible?[remote]:[],
    radarPings:[],
    proximity:contact?.visible?'locked':'far',
    nearestDistance:contact?.distance??Infinity,
    catchCandidate:snap.role==='hunter' && remote && contact?.visible && contact.distance<=rules.catchDistance
      ? {id:remote.id,name:remote.name,distance:contact.distance} : null,
  };
}
