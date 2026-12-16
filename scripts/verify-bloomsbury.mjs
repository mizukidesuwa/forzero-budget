// @ts-check
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { ROAD_Y, clamp, subtract } from '../src/core/math.js';
import { setActiveCampus } from '../src/core/state.js';
import { campusId, revision, survey, maletStreetLine, arrival, engineering } from '../src/data/bloomsbury.js';
import { commuteRules } from '../src/data/commute.js';
import { londonEncounters } from '../src/data/bloomsbury-traffic.js';
import { encounterRules } from '../src/data/campus-events.js';
import { sessionSeed } from '../src/data/traffic-session.js';
import { mapDefinition, isRetiredMapId } from '../src/data/maps.js';
import { medalName } from '../src/race/records.js';
import { TimeTrial } from '../src/race/time-trial.js';
import { makeCyclist, moveCyclist } from '../src/ride/physics.js';
import { stockBike, MAX_SPRINT_SPEED } from '../src/ride/vehicles.js';
import { along, treeSites, cityVehicles, courseFrame, offsetVertex, plannedSpeed } from '../src/world/geometry.js';
import { makeLayout } from '../src/world/maps/bloomsbury-layout.js';
import { makeTrafficFormation,trafficPosition } from '../src/world/traffic.js';
import { createWorldQuery } from '../src/world/query.js';
import { resolveRouteRef, routeRefForCourse } from '../src/world/route-resolver.js';
import { buildRidingScene, coursesByCampus } from '../src/world/scene-builder.js';
import { rideStreetWaypoints } from './lib/verify-cycle-crossing.mjs';
import { verifyLondonNetwork } from './lib/bloomsbury-routes.mjs';
import { verifyLondonRivals } from './lib/bloomsbury-rivals.mjs';
import { stations } from '../src/data/bloomsbury-stations.js';
import { mapVenuesFor, nearbyVenue, venueLedgerSummary } from '../src/data/map-venues.js';
import { courierLandmarks } from '../src/race/courier.js';
import { districtSceneForMap } from '../src/data/modes.js';
import { createPointRoadPlanner } from '../src/world/road-guidance.js';
import { networkForCampus } from '../src/world/seed-courses.js';
import { englishText } from '../src/data/english-text.js';
import { climateAt, londonSkySeconds } from '../src/data/weather.js';

assert.equal(mapDefinition('ucl'),null);
assert(isRetiredMapId('ucl'));
assert.deepEqual(mapDefinition(campusId)?.fixedCourses,['quad','malet','fitzroy','russell','euston','museum','argyle','holborn','woburn','oxford','fields','grays-inn']);
setActiveCampus(campusId);
buildRidingScene(campusId);
const query=createWorldQuery(campusId,revision);
const events=coursesByCampus[campusId];
assert.equal(events.length,12);
assert.equal(mapDefinition(campusId)?.mapRevision,revision);
assert.deepEqual(mapDefinition(campusId)?.display.bounds,survey.bounds);
const {x,z}=arrival;
assert(query.safeToRide(x,z) && query.surfaceAt(x,z));
const layout=makeLayout();
const district=districtSceneForMap(campusId);
assert(district && district.mapRevision===revision);
for(const point of [district.start,...district.zones])assert(query.safeToRide(point.x,point.z,true));
const venues=mapVenuesFor(campusId),dropoffs=courierLandmarks(campusId,coursesByCampus,revision);
assert.equal(venues.length,12);
assert.equal(dropoffs.length,venues.length);
const network=networkForCampus(campusId);
for(const venue of venues){
  const destination=dropoffs.find(stop=>stop.id===venue.id);
  assert(destination);
  const p=[...destination.p];
  assert(query.safeToRide(p[0],p[2],true) && query.surfaceAt(p[0],p[2]),venue.id);
  assert.equal(nearbyVenue(campusId,p,0),venue);
  assert.equal(nearbyVenue(campusId,p,3),undefined);
  const planner=createPointRoadPlanner(network,p,query.trafficElevation);
  const route=planner.update([x,ROAD_Y,z],6);
  assert(route?.line?.length,venue.id+' must have a road approach');
}
const receipt={purchases:[{venueId:'student-steps',venueName:'Coffee',itemId:'counter',itemName:'Coffee',price:3.5}]};
assert(venueLedgerSummary(receipt,true,campusId).text.includes('£3.50'));
assert(venueLedgerSummary(receipt,false,'whut').text.includes('¥3.5'));
for(const event of events)for(const label of [event.name,event.description,...event.gates.map(/** @param {{name:string}} g */ g=>g.name)]){
  if(/[\u4e00-\u9fff]/.test(label))assert(Object.hasOwn(englishText,label),label);
}
assert.equal(stations.length,13);
for(const stop of stations){
  for(let d=0;d<25;d+=.5){
    assert(query.safeToRide(stop.x+Math.cos(stop.heading)*d,stop.z+Math.sin(stop.heading)*d,true),stop.id+' '+d);
  }
}
for(const period of ['6','24','48','96']){
  const seconds=Number(period)*60;
  assert.equal(londonSkySeconds(seconds,period),360);
  assert.equal(climateAt(londonSkySeconds(seconds/2,period)).minute,1110);
}
assert.equal(londonSkySeconds(480,undefined),60);
assert.equal(londonSkySeconds(1000,'fixed'),0);
for(let minute=0;minute<1440;minute++)assert(Math.abs(climateAt(londonSkySeconds(5,'real',minute)).minute-minute)<=1);
assert.equal(layout.lines.length,survey.lines.length);
for(const [u,v] of [[59,135],[44,114],[34,96],[engineering.x,engineering.z]]){
  assert(query.buildingAt(u,v,.24,ROAD_Y) && !query.safeToRide(u,v,true),'Closed exterior '+[u,v]);
}
const poles=treeSites.filter(p=>p.kind==='streetlamp'||p.kind==='quadlamp');
assert(poles.some(p=>p.kind==='quadlamp') && poles.some(p=>p.kind==='streetlamp'));
for(const pole of poles){
  assert(!query.safeToRide(pole.x,pole.z,true) && !query.safeToRide(pole.x,pole.z,false));
  assert(query.treeBlocks(pole.x,pole.z,.31));
}
const lamp=poles.find(p=>p.kind==='streetlamp' && Math.hypot(p.x,p.z)<210 &&
  Array.from({length:22},(_,i)=>query.safeToRide(p.x-5+i*.21,p.z,true)).every(Boolean));
assert(lamp);
const bike=makeCyclist(events[0],stockBike,'bike',null,query);
Object.assign(bike,{position:[lamp.x-5,ROAD_Y,lamp.z],heading:0,speed:8});
for(let step=0;step<140;step++){
  moveCyclist(bike,{gas:true,steering:0,brake:false},1/120,true,null,null,[],query);
  assert(bike.position[0]<lamp.x-.29);
}
assert(bike.position[0]>lamp.x-.65);
console.log('Lamp posts',poles.length,'impact gap',lamp.x-bike.position[0]);
let samples=0;
for(const {id,path} of layout.lines){
  const count=Math.ceil(path.length);
  for(let step=0;step<=count;step++){
    const [u,,v]=along(path,path.length*step/count);
    assert(query.safeToRide(u,v,true) && query.surfaceAt(u,v),'Blocked way '+id+' at '+[u,v]);
    const height=query.terrainMeshHeight(u,v);
    assert(height!==null && Math.abs(height-query.rideElevation(u,v))<.002,'Ground mismatch on '+id);
    samples++;
  }
}
console.log('Checked',samples,'centreline samples including street endpoints');
const courtyard=layout.lines.find(line=>line.id===1515047052);
assert(courtyard);
for(const lane of [courtyard.points,[...courtyard.points].reverse()]){
  const ride=rideStreetWaypoints(lane.map(([u,v])=>[u,ROAD_Y,v]),query,events[1],'Roberts');
  assert(ride.meters>23);
  console.log('Roberts',ride.meters.toFixed(1)+' m');
}
assert.equal(cityVehicles.length,12);
assert(cityVehicles.some(v=>v.route===390 && v.kind==='bus'));
assert.equal(makeTrafficFormation(cityVehicles,'off','ucl-check').length,0);
for(const [index,mode] of ['sparse','standard','rush'].entries()){
  const actors=makeTrafficFormation(cityVehicles,mode,'ucl-check');
  assert.equal(actors.length,cityVehicles.reduce((n,v)=>n+v.counts[index],0));
  assert(actors.every(actor=>actor.direction*actor.offset<0));
}
for(const line of cityVehicles){
  const {times}=line.timetable;
  let stops=0;
  for(let i=1;i<times.length;i++){
    const a=times[i-1],b=times[i];
    assert(b.distance>=a.distance && b.time>a.time);
    if(b.distance===a.distance){
      assert(Math.abs(b.time-a.time-commuteRules.stopSeconds)<1e-6);
      stops++;
    }
  }
  assert.equal(stops,line.kind==='bus'?3:0);
  for(let d=0;d<line.path.length;d+=.25){
    const frame=courseFrame(line.path,d);
    for(const dir of [1,-1]){
      const [u,,v]=offsetVertex(frame,dir*line.lane,0);
      assert(layout.paved(u,v) && !query.buildingAt(u,v,line.halfW),line.street+' '+d+' m');
    }
  }
  console.log(line.street,line.route??line.kind,stops+' stops');
}
const kerbs=new Set(),turns=new Set(),roles=new Set();
for(let i=0;i<70;i++){
  const seed=sessionSeed(i%7,10+i);
  const formation=makeTrafficFormation(cityVehicles,['sparse','standard','rush'][i%3],seed);
  for(const actor of formation){
    assert(actor.direction*actor.offset<0,'All moving and stationary traffic keeps left');
    if(!actor.action)continue;
    const {role,at,advance}=actor.action;
    if(role==='pilot')kerbs.add(actor.via);
    if(role==='yield')turns.add(actor.via);
    roles.add(role);
    if(role==='cone'){
      const warning=trafficPosition(actor,advance-.1-actor.start);
      const live=trafficPosition(actor,advance+.1-actor.start);
      assert(warning?.entering&&warning.opacity===1&&live&&!live.entering);
      assert(Math.abs(actor.offset)-actor.halfW>encounterRules.clearLane);
      const [x,,z]=courseFrame(actor.path,at).p;
      assert(query.safeToRide(x,z,true));
    }
    for(let t=0;t<actor.timetable.duration;t+=.25){
      const pose=trafficPosition(actor,t-actor.start);
      assert(pose);
      const [x,,z]=pose.point,{p,side}=pose.frame;
      assert((x-p[0])*side[0]+(z-p[2])*side[2]<0);
      assert(layout.paved(x,z)&&!query.buildingAt(x,z,actor.halfW)&&!query.treeBlocks(x,z,actor.halfW),actor.via+' '+[x,z]);
    }
  }
}
assert.deepEqual(kerbs,new Set(londonEncounters.sites.map(site=>site.via)));
assert.deepEqual(turns,new Set([...londonEncounters.trips,...londonEncounters.gates].flat()));
assert.deepEqual(roles,new Set(['pilot','cone','yield','pass','through']));
for(const event of events)for(let band=0;band<7;band++){
  const vehicles=makeTrafficFormation(cityVehicles,'rush',sessionSeed(band,42),event.spawn,3,event.heading,event.gates);
  for(const actor of vehicles){
    if(actor.action?.role==='pilot'){
      const [x,,z]=courseFrame(actor.path,actor.action.at).p;
      for(const g of event.gates)assert(Math.hypot(g.p[0]-x,g.p[2]-z)>encounterRules.gateClear);
    }
    for(let t=-3;t<=2;t+=.25){
      const p=trafficPosition(actor,t)?.point;
      if(p)assert(Math.hypot(p[0]-event.spawn[0],p[2]-event.spawn[2])>=commuteRules.spawnRadius);
    }
  }
}
console.log('London traffic',kerbs.size,'kerb sites',turns.size,'turns',events.length*7,'rush starts');
const drive=runInNewContext(readFileSync(new URL('./lib/drive-path.js', import.meta.url),'utf8')+'\nrideTest;',
  {TimeTrial,along,clamp,subtract,plannedSpeed,MAX_SPRINT_SPEED,medalName});
for (const course of events) {
  assert(course.length>600);
  for(let i=0;i<course.length;i+=.25){
    const [u,,v]=courseFrame(course.path,i).p;
    assert(query.safeToRide(u,v,true),'Obstruction on '+course.id+' '+i+'m at '+[u,v]);
    const actual=query.terrainMeshHeight(u,v);
    assert(actual!==null && Math.abs(actual-query.rideElevation(u,v))<.002);
  }
  for(const direction of ['forward','reverse']){
    const ref=routeRefForCourse(course,{direction,laps:1});
    assert(ref);
    const trial=resolveRouteRef(ref.code);
    assert(trial && trial.mapRevision===revision && trial.route?.variant.direction===direction);
    assert.equal(trial.key,ref.key);
    const [u,,v]=trial.event.spawn;
    assert(query.safeToRide(u,v),'Grid '+ref.code);
    const result=drive(trial.event,false);
    assert.equal(result.phase,'done',JSON.stringify(result));
    assert.equal(result.passed,course.gates.length);
    console.log(ref.code,Math.round(course.length)+' m', result.passed+' gates',result.elapsed+' ms');
  }
}
for (const route of [
  [[-109.7,-32.3],[-102,-37.3],[-94,-42.6],[-85,-48.5],[-76,-54.5],[-64,-63]],
  maletStreetLine,
]) {
  for(const path of [route,[...route].reverse()]){
    const result=rideStreetWaypoints(path.map(([u,v])=>[u,ROAD_Y,v]),query,events[1],'UCL',120,
      ({position:[u,y,v],hazard})=>{
        assert(!hazard && query.inBounds?.(u,v) && !query.buildingAt(u,v,.24,y));
        assert(query.surfaceAt(u,v) && Math.abs(y-query.rideElevation(u,v)-ROAD_Y)<.15);
      });
    assert(result.meters>40);
    console.log('Street',path[0],result.meters.toFixed(1)+' m');
  }
}
verifyLondonNetwork(drive);
verifyLondonRivals();
console.log('OSM',survey.lines.length,'stretches',survey.blocks.length,'building parts');
