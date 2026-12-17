// @ts-check
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { clamp, subtract } from '../src/core/math.js';
import { setActiveCampus } from '../src/core/state.js';
import { campusId as id, revision } from '../src/data/yuehai.js';
import scenes from '../src/data/district-scenes.cjs';
import server from '../server/route-rules.cjs';
import { medalName } from '../src/race/records.js';
import { seedRandom, weeklySeed } from '../src/race/seed-code.js';
import { TimeTrial } from '../src/race/time-trial.js';
import { MAX_SPRINT_SPEED } from '../src/ride/vehicles.js';
import { along, plannedSpeed } from '../src/world/geometry.js';
import { getCampusProvider } from '../src/world/registry.js';
import { buildRidingScene, coursesByCampus } from '../src/world/scene-builder.js';
import { buildCustomNetworkRoute } from '../src/world/route-builder.js';
import { networkForCampus, makeNetworkCourse, makeSeedCourse } from '../src/world/seed-courses.js';
import { resolveRouteRef, routeRefForCourse } from '../src/world/route-resolver.js';
import { createWorldQuery } from '../src/world/query.js';

setActiveCampus(id);
buildRidingScene(id);
const provider=getCampusProvider(id);
assert(provider);
const query=createWorldQuery(id,revision);
const network=networkForCampus(id);
const scene=scenes.districtSceneForMap(id);
assert(scene && scene.mapRevision===revision);
for(const {x,z} of [scene.start,...scene.zones]) assert(query.safeToRide(x,z)&&query.surfaceAt(x,z));
const pool=provider.getSeedRoutes();
const options={coursesByCampus,makeSeedCourse,makeNetworkCourse,networkFor:networkForCampus};
const weekly=weeklySeed(id,new Date(2026,11,16));
assert.equal(weekly,'Y1-W20261214');
const drive=runInNewContext(readFileSync(new URL('./lib/drive-path.js', import.meta.url),'utf8')+'\nrideTest;',
  {TimeTrial,along,clamp,subtract,plannedSpeed,MAX_SPRINT_SPEED,medalName});
const results=[];
/** @param {string} code */
function verify(code) {
  const run=resolveRouteRef(code,options);
  assert(run?.route && run.code===code && run.mapRevision===revision,code);
  assert.equal(server.encodeRoute(server.parseRouteCode(code,revision)),code);
  const ref=routeRefForCourse(run.event);
  assert(ref && ref.code===code && ref.route.layout===run.route.layout,code);
  return run.event;
}
for(const course of coursesByCampus[id]) {
  const ref=routeRefForCourse(course);
  assert(ref?.code);
  verify(ref.code);
}
const networkCodes=[];
for(const ids of pool) {
  const nodes=ids.map(/** @param {string} key */ key=>network.edgeById(key).from);
  nodes.push(network.edgeById(ids.at(-1)).to);
  const draft=buildCustomNetworkRoute(id,nodes,network);
  assert(draft.valid&&draft.code,JSON.stringify({ids,error:draft.error}));
  verify(draft.code);
  networkCodes.push(draft.code);
}
const code=networkCodes[0];
assert.equal(resolveRouteRef(code.replace('network-v1','network-v2'),options),null);
assert.equal(resolveRouteRef(code.replace(/e\d+/,'e999999'),options),null);
const week=verify('R1.yuehai.s.'+weekly+'.forward.1');
assert.equal(week.environment.seed,weekly);
assert.deepEqual(makeSeedCourse(weekly,id).environment,week.environment);
const exercised=new Set();
for(let i=1;i<=4096&&exercised.size<2*pool.length;i++) {
  const seed='Y1-'+i.toString(36).toUpperCase();
  const key=Math.floor(seedRandom(seed)()*pool.length*2);
  if(exercised.has(key)) continue;
  exercised.add(key);
  const event=verify('R1.yuehai.s.'+seed+'.forward.1');
  const result=drive(event,false,Math.max(175,event.length/6));
  const row={seed,course:key%pool.length,reverse:key>=pool.length,length:event.length,gates:event.gates.length,
    phase:result.phase,passed:result.passed,time:result.elapsed};
  results.push(row);
  if(row.phase!=='done'||row.gates!==row.passed) console.log('Incomplete',row,result.position,result.progress);
}
assert.equal(exercised.size,2*pool.length);
assert(results.every(r=>r.phase==='done'&&r.gates===r.passed));
const out=new URL('../dist-v2/yuehai-p6/',import.meta.url);
mkdirSync(out,{recursive:true});
writeFileSync(new URL('routes.json',out),JSON.stringify({weekly,results,networkCodes},null,2)+'\n');
console.log(network.edgeIds.length+' directed edges, '+network.navigationEdgeIds.length+' connected, '+networkCodes.length+
  ' workshop routes, '+exercised.size+' seeded rides, '+weekly+' weekly challenge, and '+scene.sceneId+' verified.');
