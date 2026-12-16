// @ts-check
import assert from 'node:assert/strict';
import { ROAD_Y } from '../../src/core/math.js';
import { campusId, revision } from '../../src/data/bloomsbury.js';
import { courseIsLoop } from '../../src/race/course-variants.js';
import { readSeedCode, weeklySeed } from '../../src/race/seed-code.js';
import { along } from '../../src/world/geometry.js';
import { createWorldQuery } from '../../src/world/query.js';
import { getCampusProvider } from '../../src/world/registry.js';
import { createPointRoadPlanner } from '../../src/world/road-guidance.js';
import { buildCustomNetworkRoute, nearestNetworkNode } from '../../src/world/route-builder.js';
import { resolveRouteRef, routeRefForCourse } from '../../src/world/route-resolver.js';
import { makeNetworkCourse, makeSeedCourse, networkForCampus } from '../../src/world/seed-courses.js';

/** @typedef {NonNullable<ReturnType<typeof resolveRouteRef>>['event']} Event
 * @typedef {(event:Event,sprint:boolean,seconds:number)=>{phase:string,passed:number}} Driver */

/** Called after the caller has installed and built the London scene.
 * @param {Driver} drive */
export function verifyLondonNetwork(drive) {
  const network=networkForCampus(campusId,revision);
  assert(network);
  assert.equal(network.revision,'bloomsbury-network-v1');
  const options={networkFor:networkForCampus,makeNetworkCourse,makeSeedCourse,mapRevision:revision};
  const query=createWorldQuery(campusId,revision);

  /** @param {Event} event */
  function finish(event) {
    const [x,,z]=event.spawn;
    assert(query.safeToRide(x,z),'Blocked start '+event.id);
    const result=drive(event,false,175*(event.variant?.laps??1));
    assert.equal(result.phase,'done',JSON.stringify(result));
    assert.equal(result.passed,event.gates.length);
  }

  /** @param {Event} base @param {'forward'|'reverse'} direction @param {number} [laps] */
  function rebuild(base,direction,laps=1) {
    const ref=routeRefForCourse(base,{direction,laps});
    assert(ref?.code);
    const loaded=resolveRouteRef(ref.code,options);
    assert(loaded,ref.code);
    assert.equal(loaded.key,ref.key);
    assert.equal(loaded.layout,ref.route.layout);
    assert.equal(loaded.mapRevision,revision);
    assert.equal(loaded.route?.variant.direction,direction);
    assert.equal(loaded.route?.variant.laps,laps);
    assert.equal(loaded.event.gates.length,1+(base.gates.length-1)*laps);
    return loaded.event;
  }

  // Click an open cross-campus ride and close a lap around Russell Square.
  const gower=[-169.8,-120.7],russell=[462,381.5];
  for(const points of [[gower,russell],[russell,[614.9,277.4],[500.6,132],[358.6,233.4],russell]]) {
    const nodes=points.map(([x,z])=>{
      const hit=nearestNetworkNode(network,x,z,1);
      assert(hit);
      return hit.id;
    });
    const loop=nodes[0]===nodes.at(-1);
    const draft=buildCustomNetworkRoute(campusId,nodes,network);
    assert(draft.valid&&draft.code);
    const original=resolveRouteRef(draft.code,options);
    assert(original);
    assert.equal(courseIsLoop(original.event),loop);
    assert.equal(original.route?.source,'network');
    assert.equal(resolveRouteRef(draft.code,{...options,expectedRevision:'bloomsbury-network-v0'}),null);
    assert.equal(resolveRouteRef({...draft.route,edges:[draft.edges[0],draft.edges.at(-1)]},options),null);
    if(!loop) assert(draft.edges.some(edge=>network.edgeById(edge.id)?.workshopOnly));
    for(const direction of /** @type {const} */ (['forward','reverse'])) {
      finish(rebuild(original.event,direction,loop?2:1));
    }
  }

  // The shorter workshop route cuts across Torrington Square. Navigation
  // between the same endpoints must stay on Malet Street to Montague Place.
  const streets=network.navigationGraph;
  assert(streets&&streets.edgeIds.length>0&&streets.edgeIds.length<network.edgeIds.length);
  for(const id of streets.edgeIds) assert.equal(streets.edgeById(id)?.workshopOnly,false);
  const [start,goal]=[gower,russell].map(([x,z])=>[x,ROAD_Y+query.rideElevation(x,z),z]);
  const plan=createPointRoadPlanner(network,goal,query.rideElevation).update(start,6);
  assert(plan.line&&plan.street);
  assert(plan.line.some(([x,,z])=>Math.hypot(x-295,z-437.8)<10),'Missed Montague Place');
  assert(plan.line.every(([x,,z])=>Math.hypot(x-256.1,z-250.3)>50),'Used a footpath');

  /** @type {readonly (readonly string[])[]|undefined} */
  const pool=getCampusProvider(campusId,revision)?.getSeedRoutes?.();
  assert(pool&&pool.length===13);
  assert.equal(new Set(pool.map(ids=>ids.join(','))).size,pool.length);
  for(const ids of pool) {
    const base=makeNetworkCourse({campus:campusId,mapRevision:revision,networkRevision:network.revision,
      source:'network',variant:{direction:'forward',laps:1},edges:ids.map(id=>({id,direction:1}))},network);
    assert(base);
    for(let m=0;m<base.length;m+=.5) {
      const [x,,z]=along(base.path,m);
      assert(query.safeToRide(x,z,true)&&query.surfaceAt(x,z),'Blocked seed '+base.id+' at '+m);
    }
    finish(rebuild(base,'forward'));
    finish(rebuild(base,'reverse'));
  }

  const week=weeklySeed(campusId,new Date(2026,11,16));
  assert.equal(week,'B1-W20261214');
  assert.notEqual(weeklySeed(campusId,new Date(2026,11,21)),week);
  assert.equal(readSeedCode('Y1-4321',campusId,revision),null);
  for(const code of [week,readSeedCode('4321',campusId,revision)]) {
    assert(code);
    const seed=makeSeedCourse(code,campusId,revision);
    assert(seed);
    assert.equal(seed.environment?.seed,code===week?code:undefined);
    for(const direction of /** @type {const} */ (['forward','reverse'])) {
      const restored=rebuild(seed,direction);
      assert.equal(restored.seed,code);
      assert.deepEqual(restored.environment,seed.environment);
    }
  }
  console.log('London workshop',network.edges.size,'nodes',network.edgeIds.length,'edges',
    streets.edgeIds.length,'navigation edges',pool.length,'two-way seed routes',week);
}
