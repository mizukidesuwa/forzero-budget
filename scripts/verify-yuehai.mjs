// @ts-check
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { neutralDrive, PHYSICS_STEP } from '../src/core/clock.js';
import { clamp, multiply, perspective, ROAD_Y, subtract, viewAt } from '../src/core/math.js';
import { setActiveCampus } from '../src/core/state.js';
import { isRetiredMapId, mapDefinition } from '../src/data/maps.js';
import { bridgeSpecs, campusId, lakeCircuit, places, revision, survey, trial, viaductWays } from '../src/data/yuehai.js';
import { gateSites, frontDoors } from '../src/data/yuehai-campus.js';
import { campusFixtures } from '../src/world/maps/yuehai-gates.js';
import { medalName } from '../src/race/records.js';
import { TimeTrial } from '../src/race/time-trial.js';
import { makeCyclist, moveCyclist } from '../src/ride/physics.js';
import { MAX_SPRINT_SPEED } from '../src/ride/vehicles.js';
import { frustumPlanes } from '../src/render/bounds.js';
import { reflectionAreaForView } from '../src/render/webgl-renderer.js';
import { along, courseFrame, lampSites, offsetVertex, plannedSpeed, travelTable, treeSites } from '../src/world/geometry.js';
import '../src/world/maps/yuehai.js';
import { createWorldQuery } from '../src/world/query.js';
import { getCampusProvider, resolveMap } from '../src/world/registry.js';
import { resolveRouteRef, routeRefForCourse } from '../src/world/route-resolver.js';
import { buildRidingScene, coursesByCampus } from '../src/world/scene-builder.js';
import { rideStreetWaypoints } from './lib/verify-cycle-crossing.mjs';
import { writeLakeGuide, writeRideGuide } from './lib/yuehai-guide.mjs';

assert.equal(mapDefinition('szu'), null);
assert(isRetiredMapId('szu'));
const definition = mapDefinition('yuehai');
assert(definition && definition.mapRevision === revision && revision === 'yuehai-p6');
assert.deepEqual(definition.fixedCourses, ['wenshan','first-ride','shuttle-run','hill-trail','dorm-run','park-loop','baishi','endurance']);
const { arrival, heading } = definition.display;
setActiveCampus(campusId);
buildRidingScene(campusId);
const query = createWorldQuery(campusId, revision);
const provider = getCampusProvider(campusId, revision);
assert(provider && query.available);
/** @type {ReturnType<typeof import('../src/world/maps/yuehai-bridge.js').createCrossings>} */
const crossings = provider.crossings;
assert.equal(crossings.paths.length, 4);
assert.equal(resolveMap(campusId, revision)?.polylines.length, survey.lines.length + crossings.paths.length);
const [lakeEvent,event] = coursesByCampus[campusId];
assert.equal(lakeEvent.id, lakeCircuit.id);
assert.equal(lakeEvent.gates.length, lakeCircuit.gates.length);
assert.equal(event.id, trial.id);
assert.equal(event.mapRevision, revision);
assert.equal(event.gates.length, trial.gates.length);

/** @param {string} name */
function site(name) {
  const entry = places.find(([label]) => label === name);
  assert(entry, name);
  return [entry[1], entry[2]];
}

function terrainAndArrival() {
  const [x, y, z] = arrival;
  assert(query.safeToRide(x, z) && query.surfaceAt(x, z));
  assert(Math.abs(y - query.rideElevation(x, z) - ROAD_Y) < .001);
  const samples = [[0, 0], [x, z], trial.start, trial.finish, site('文山湖'), site('杜鹃山'),
    ...bridgeSpecs.flatMap(s => [s.from, s.to])];
  for (const [a, b] of samples) {
    const mesh = query.terrainMeshHeight(a, b);
    assert(mesh !== null && Math.abs(mesh - query.rideElevation(a, b)) < .001, 'Terrain mismatch at ' + [a, b]);
  }
  const ride = new TimeTrial(event);
  ride.rider.position = [...arrival];
  ride.rider.heading = heading;
  for (let i = 0; i < 2 / PHYSICS_STEP; i++) ride.step({ ...neutralDrive, gas: true });
  const [u, , v] = ride.rider.position;
  assert(!ride.freeHazardNotice && query.safeToRide(u, v) && Math.hypot(u - x, v - z) > 4);
  const west = survey.lines.find(([id]) => id === trial.west);
  assert(west);
  const at = west[3].findIndex(([a, b]) => a === trial.start[0] && b === trial.start[1]);
  assert(at >= 0 && at + 1 < west[3].length);
  const [jx, jz] = west[3][at + 1];
  const trip = rideStreetWaypoints([[-332,ROAD_Y,-104.2], [jx, ROAD_Y, jz], event.gates[0].p], query, event, '立德门至起点');
  assert(trip.meters > Math.hypot(trial.start[0]+332, trial.start[1]+104.2));
  console.log('立德门至起点 ' + trip.meters.toFixed(1) + ' m，地形网格核对 ' + samples.length + ' 点');
}

function lakeRecovery() {
  for (const ring of survey.lakes) {
    const levels=ring.map(([x,z])=>query.rideElevation(x,z));
    assert(Math.max(...levels)-Math.min(...levels)<.001,'Sloping water surface');
  }
  assert(query.waterHazardAt(-495,300), 'Lower lake should trigger water recovery');
  assert(!query.waterHazardAt(-440,275), 'Lower lake island is dry land');
  const [x, z] = site('文山湖'), y = query.rideElevation(x, z) + ROAD_Y;
  assert(query.waterHazardAt(x, z) && !query.safeToRide(x, z));
  const safe = query.nearestSafeRoad(x, z, y);
  assert(safe);
  const [a, h, b] = safe.p;
  assert(query.safeToRide(a, b) && query.surfaceAt(a, b) && !query.waterHazardAt(a, b));
  assert(Math.abs(h - query.rideElevation(a, b) - ROAD_Y) < .001);
  const ride = new TimeTrial(event);
  ride.rider.position = [x, y, z];
  ride.step(neutralDrive);
  assert(ride.freeHazardNotice);
  assert.deepEqual(ride.rider.position, safe.p);
  assert.equal(ride.rider.heading, safe.heading);
  assert.equal(ride.rider.speed, 0);
  console.log('文山湖落水复位 ' + [a.toFixed(1), b.toFixed(1)].join(', '));
}

function checkGateOpenings() {
  assert.equal(new Set(gateSites.map(([name])=>name)).size,11);
  assert.equal(frontDoors.length,21);
  const fixtures=campusFixtures();
  for(const {x,z} of fixtures) assert(query.buildingAt(x,z,.24),'Missing campus obstacle '+[x,z]);
  // Test fixed lanes, including both sides of the planted medians.
  const lanes=new Map([['立德门',[-5,5]],['立功门',[-9,0,7]],['致和门',[-3,7]],['致诚门',[-4,5]]]);
  let rides=0;
  for(const [name,x,z,yaw] of gateSites) {
    const c=Math.cos(yaw),s=Math.sin(yaw);
    for(const u of lanes.get(name)??[0]) {
      const points=[-5,0,5].map(v=>[x+c*u+s*v,ROAD_Y,z-s*u+c*v]);
      for(const direction of [points,points.slice().reverse()]) {
        const run=rideStreetWaypoints(direction,query,event,name,12,({position:[a,y,b],hazard})=>{
          assert(!hazard&&query.surfaceAt(a,b)&&!query.buildingAt(a,b,.48,y),name+' '+[a,b]);
        });
        assert(run.meters>9,name);
        rides++;
      }
    }
  }
  console.log(gateSites.length+' 座校门双向通行 '+rides+' 趟，校内设施碰撞 '+fixtures.length+' 处');
}

function checkStreetCentres() {
  let count=0;
  for(const [id,kind,,points] of survey.lines) {
    if (kind==='path') continue;
    for (let i=1;i<points.length;i++) {
      const [a,b]=points[i-1], [x,z]=points[i];
      const steps=Math.ceil(Math.hypot(x-a,z-b)/2);
      for(let j=0;j<steps;j++) {
        const u=a+(x-a)*j/steps,v=b+(z-b)*j/steps;
        assert(query.safeToRide(u,v) && query.surfaceAt(u,v),'Blocked road '+id+' at '+[u,v]);
        const mesh=query.terrainMeshHeight(u,v);
        assert(mesh!==null && Math.abs(mesh-query.rideElevation(u,v))<.001,'Mismatched road height '+[u,v]);
        count++;
      }
    }
  }
  assert(count>50000);
  console.log('主路与支路中心线通行及高程核对 '+count+' 点');
}

// Exercise braking on real grades, including the two levels of Baishi Road.
function holdAtGates() {
  const brake={...neutralDrive,brake:true};
  let count=0;
  for(const course of coursesByCampus[campusId]) for(const {p,rise,distance,name} of course.gates) {
    const rider=makeCyclist(course,undefined,'bike',null,query);
    const {f}=courseFrame(course.path,distance);
    rider.heading=Math.atan2(f[2],f[0]);
    rider.position=query.courseGround(course,p,rise);
    rider.speed=3;
    rider.yawRate=.04;
    const tick=()=>moveCyclist(rider,brake,PHYSICS_STEP,true,null,null,[],query);
    for(let i=0;i<120;i++) tick();
    const parked=rider.position.slice();
    assert.equal(rider.speed,0,name);
    assert(parked.every(Number.isFinite),name);
    for(let i=0;i<240;i++) {
      tick();
      assert.equal(rider.speed,0,name);
      assert.deepEqual(rider.position,parked,name);
    }
    count++;
  }
  assert.equal(count,83);
  console.log(count+' 道计时门刹停后连续两秒保持原位');
}

function raceBothWays() {
  // Supply the shared driver with the Yuehai runtime directly. The legacy test
  // export bundle would also register retired maps in this process.
  const drive = runInNewContext(readFileSync(new URL('./lib/drive-path.js', import.meta.url), 'utf8') + '\nrideTest;',
    { TimeTrial, along, clamp, subtract, plannedSpeed, MAX_SPRINT_SPEED, medalName });
  for (const course of coursesByCampus[campusId]) for (const direction of ['forward', 'reverse']) {
    const ref = routeRefForCourse(course, { direction, laps: 1 });
    assert(ref);
    const run = resolveRouteRef(ref.code);
    assert(run && run.mapRevision === revision && run.route?.variant.direction === direction);
    assert.equal(run.key, ref.key);
    for (const {p,rise} of run.event.gates) {
      const [x,y,z]=query.courseGround(run.event,p,rise);
      if(rise>0) assert(crossings.onDeck(x,z,y) && !query.buildingAt(x,z,.38,y),'Gate on deck '+[x,y,z]);
      else assert(query.surfaceAt(x,z) && query.safeToRide(x,z),'Gate on road '+[x,z]);
    }
    const result = drive(run.event, false, Math.max(175,run.event.length/6));
    assert.equal(result.phase, 'done', JSON.stringify(result));
    assert.equal(result.passed, course.gates.length);
    console.log(ref.code + ' · ' + result.passed + ' 门 · ' + result.elapsed + ' ms');
  }
}

/** @param {number} id */
function approach(id) {
  const line = survey.lines.find(([key]) => key === id);
  assert(line, 'Missing bridge approach ' + id);
  return line[3].map(([x, z]) => {
    assert(query.surfaceAt(x, z) && query.safeToRide(x, z), 'Blocked approach ' + [x, z]);
    return [x, ROAD_Y, z];
  });
}

/** Ride at both rails on the span. A rail must stop a bicycle above the
 * carriageway while leaving the same ground location passable below.
 * @param {ReturnType<typeof travelTable>} path */
function rideAtRails(path) {
  const { p: [x, , z], side } = courseFrame(path, path.length / 2);
  const deck = query.flyoverAt(x, z);
  assert(deck !== null);
  for (const sign of [-1, 1]) {
    const ride = new TimeTrial(event);
    ride.rider.position = [x, deck, z];
    ride.rider.heading = Math.atan2(sign * side[2], sign * side[0]);
    for (let tick = 0; tick < 3 / PHYSICS_STEP; tick++) ride.step({ ...neutralDrive, gas: true });
    const [u, y, v] = ride.rider.position;
    const lateral = sign * ((u - x) * side[0] + (v - z) * side[2]);
    assert(crossings.onDeck(u, v, y) && lateral > path.width - .75 && lateral < path.width - .2);
    const [a, , b] = offsetVertex(courseFrame(path, path.length / 2), sign * (path.width - .1), deck);
    assert(!query.buildingAt(a, b, .24, query.rideElevation(a, b)));
  }
}

function rideBridges() {
  let openings=0;
  for (const [i, path] of crossings.paths.entries()) {
    rideAtRails(path);
    const n = Math.ceil(path.length / 7);
    const waypoints = [...(i<2?approach(-2 * i - 1).reverse():[along(path,0)]),
      ...Array.from({ length: n - 1 }, (_, j) => along(path, path.length * (j + 1) / n)),
      ...(i<2?approach(-2 * i - 2):[along(path,path.length)])];
    for (const s of [0, path.length]) {
      const foot = courseFrame(path, s);
      for (const v of [.55 - path.width, 0, path.width - .55]) {
        const [x, , z] = offsetVertex(foot, v, 0), h = query.flyoverAt(x, z);
        assert(h !== null && Math.abs(h - query.rideElevation(x, z) - ROAD_Y) < .01, 'Landing at ' + [x, z]);
      }
    }
    for (let s = 0; s < path.length; s += .5) {
      const frame = courseFrame(path, s), [x, , z] = frame.p;
      const y = query.flyoverAt(x, z);
      assert(y !== null && y >= query.rideElevation(x, z), 'Missing deck at ' + [x, z]);
      assert(crossings.deckAligned(frame.f, x, z) && !crossings.deckAligned(frame.side, x, z));
      assert(!query.buildingAt(x, z, .24, y), 'Blocked deck at ' + [x, z]);
      for (const sign of [-1, 1]) {
        const [a, , b] = offsetVertex(frame, sign * (path.width - .1), y);
        if(crossings.mergeAt(a,b)) {
          assert.equal(i,2,'Only the west carriageway has ramp openings');
          assert(a< -419 && (b< -907 || (b> -815 && b< -755)));
          openings++;
          continue;
        }
        assert(query.flyoverAt(a, b) === null && query.buildingAt(a, b, .24, y), 'Missing rail at ' + [a, b]);
      }
    }
    for (const reverse of [false, true]) {
      const route = reverse ? [...waypoints].reverse() : waypoints;
      let crossed = false;
      // On the northern approach the hill rises above the main span, so
      // peak world Y alone cannot prove that the bicycle used the deck.
      /** @type {typeof query} */
      const probe = { ...query, riderGrade(position, heading) {
        const [x, y, z] = position;
        if (y > query.rideElevation(x, z) + 5 && crossings.onDeck(x, z, y)) crossed = true;
        return query.riderGrade(position, heading);
      } };
      const label = ['召南桥', '周南桥','南海大道西幅','南海大道东幅'][i] + (reverse ? ' 回程' : ' 去程');
      const ride = rideStreetWaypoints(route, probe, event, label, 150);
      const [x, , z] = route[route.length - 1];
      assert(crossed && Math.abs(ride.finish - query.rideElevation(x, z) - ROAD_Y) < .15, label);
      console.log(label + ' ' + ride.meters.toFixed(1) + ' m');
    }
  }
  assert(openings>80&&openings<120,'Unexpected missing guardrail length');
}

function interchange() {
  /** @param {ReturnType<typeof travelTable>} path @param {number} [start] @param {number} [end] */
  function collect(path,start=0,end=path.length) {
    const n=Math.ceil((end-start)/5);
    return Array.from({length:n+1},(_,i)=>along(path,start+i*(end-start)/n));
  }
  const ramps=crossings.ramps;
  assert.deepEqual(ramps.map(r=>r.id),[182832990,374801333]);
  const main=crossings.paths[2];
  const via=[...collect(ramps[1].path).reverse(),...collect(main,141,242),...collect(ramps[0].path)];
  for(const reverse of [false,true]) {
    let climbed=false;
    const trip=rideStreetWaypoints(reverse?[...via].reverse():via,query,event,'深南麒麟立交西侧匝道',160,
      ({position:[x,y,z],hazard})=>{
        assert(!hazard && crossings.onDeck(x,z,y),'Left connecting ramp at '+[x,y,z]);
        if(y-query.rideElevation(x,z)>5) climbed=true;
      });
    assert(climbed && trip.meters>360);
  }
  // Approach lanes on the east remain on the lower level even when
  // parallel to the deck. Test them all the way through the interchange.
  for(const id of [143527684,374783451,529249832,529249835,633620700,1050921384]) {
    const path=pathOf(id);
    for(const reverse of [false,true]) {
      const route=collect(path);
      const trip=rideStreetWaypoints(reverse?route.reverse():route,query,event,'立交下层 '+id,240,
        ({position:[x,y,z],hazard})=>{
          assert(!hazard && Math.abs(y-query.rideElevation(x,z)-ROAD_Y)<.1,'Layer switch on '+id);
        });
      assert(trip.meters>path.length*.9);
    }
  }
  console.log('深南麒麟立交双向连骑两条匝道，桥下 6 路双向通过');
}

/** @param {number} id */
function pathOf(id) { return travelTable(way(id).map(([x,z])=>[x,ROAD_Y,z])); }

function rideBelow() {
  // Sample both surveyed carriageways. Counting span hits also catches a
  // crossing that has moved off the road or lost its height query.
  let spans = 0;
  for (const [id, kind, half, points] of survey.lines) {
    if (kind !== 'city'||viaductWays.has(id)) continue;
    const path = travelTable(points.map(([x, z]) => [x, ROAD_Y, z]), half);
    for (let s = 0; s < path.length; s++) {
      const [x, , z] = along(path, s), deck = query.flyoverAt(x, z);
      if (deck === null) continue;
      if (x<0 && z< -650) continue; // Nanhai is checked end to end in interchange().
      assert(!crossings.deckAligned(courseFrame(path, s).f, x, z));
      const points = [-12, 0, 12, 22].map(d => along(path, s + d));
      for (const route of [points, [...points].reverse()]) {
        const ride = rideStreetWaypoints(route, query, event, '白石路 ' + id);
        assert(ride.highest < deck - 4 && ride.meters > 32, 'Underpass at ' + [x, z]);
      }
      spans++;
      s += 24;
    }
  }
  assert.equal(spans, 4);
  console.log('白石路桥下双向通行 ' + spans * 2 + ' 趟');
}

/** @param {number} id */
function way(id) {
  const line = survey.lines.find(([key]) => key === id);
  assert(line, 'Missing road ' + id);
  return line[3];
}

function checkLakeViews() {
  for(const [x,z] of [[-129.75,127.99],[-294.1,138],[-10,37]]) {
    assert(query.surfaceAt(x,z) && !query.waterHazardAt(x,z));
    assert.equal(query.surfaceKindAt(x,z),'paved');
  }
  const waterBounds=provider?.getReflectionBounds();
  assert(waterBounds?.length);
  // Near the isthmus the wrong mirror visibly displaces the opposite shore.
  for(const [x,z,u,v,level] of [[-233,84,-215,125,14.062],[-456,329,-429,267,11.562],
    [-354,241,-307,193,14.062],[-354,241,-447,284,11.562]]) {
    const eye=[x,query.rideElevation(x,z)+3.5,z];
    const vp=multiply(perspective(.85,16/9,.1,1200),viewAt(eye,[u,level,v]).matrix);
    const area=reflectionAreaForView({hasWater:true,waterBounds},{eye,vp},frustumPlanes(vp),{effects:'full'});
    assert(area && 'mirrorY' in area);
    assert.equal(area.mirrorY,level,'Incorrect visible lake at '+[x,z,u,v]);
    assert(area.left<area.right && area.bottom<area.top);
  }
}

function checkCanopy() {
  assert(treeSites.length>500 && lampSites.length>100);
  let closest=Infinity;
  for(const {x,z} of treeSites) {
    assert(!query.safeToRide(x,z,true),'Unregistered trunk at '+[x,z]);
    assert(!query.surfaceAt(x,z),'Trunk on a road or path at '+[x,z]);
    for(let at=0;at<=lakeEvent.length;at+=2) {
      const [u,,v]=along(lakeEvent.path,at);
      closest=Math.min(closest,(x-u)**2+(z-v)**2);
    }
  }
  assert(closest>5.5**2,'Trunk inside the course verge');
  console.log('树木与竹丛',treeSites.length,'灯位',lampSites.length,'离赛线最近的树干',Math.sqrt(closest).toFixed(2)+' m');
}

function woodlandRide() {
  const paths=[
    {name:'杜鹃山穿林线',points:[...way(256680456),...way(256680438).slice(3)]},
    {name:'杜鹃山西麓',points:way(256680440)},
    {name:'上湖北岸至亲水平台',points:way(231781965)},
    {name:'上湖西南岸',points:way(231781971)},
  ];
  for(const {name,points} of paths) for(const reverse of [false,true]) {
    const course=points.map(([x,z])=>[x,ROAD_Y,z]);
    const trip=rideStreetWaypoints(reverse?course.reverse():course,query,lakeEvent,name,240,
      ({position:[x,,z],hazard})=>{
        assert(!hazard && query.safeToRide(x,z,true),name+' blocked at '+[x,z]);
        assert(query.surfaceAt(x,z),name+' left path at '+[x,z]);
      },3.6);
    assert(trip.meters>200);
    console.log(name+(reverse?'逆向':'正向'),trip.meters.toFixed(1)+' m');
  }
}

// Continuous rides catch blocked turns at the foot of a ramp that isolated
// bridge and gate probes cannot detect. Keep the same checkpoints both ways.
function campusLoop() {
  /** @param {number} index */
  const bridge = index=>{
    const path=crossings.paths[index];
    const n=Math.ceil(path.length/6);
    return Array.from({length:n-1},(_,i)=>{
      const [x,,z]=along(path,(i+1)*path.length/n);
      return [x,z];
    });
  };
  const route = [[-332,-104.2],[-301.2,-103.4],[-334.3,-35.1],
    ...way(231530787).slice(5).reverse(), ...way(231530782).slice(1),
    ...way(488453361).slice(20,28).reverse(), ...way(-1).slice().reverse(),
    ...bridge(0), ...way(-2), ...way(1266340893).slice(1,12),
    ...way(-4).slice().reverse(), ...bridge(1).reverse(), ...way(-3),
    ...way(488453361).slice(0,12).reverse(), ...way(1434756580).slice(0,-1).reverse(),
    ...way(231407864).slice(-8,-1).reverse(),[-332,-104.2]];
  for(const reverse of [false,true]) {
    const points=reverse?[...route].reverse():route;
    let paved=0, steps=0;
    const spans=new Set();
    const trip=rideStreetWaypoints(points.map(([x,z])=>[x,ROAD_Y,z]),query,event,'荔园双桥环线',1400,
      ({position:[x,y,z],hazard})=>{
        assert(!hazard && query.inBounds?.(x,z));
        steps++;
        if (crossings.onDeck(x,z,y)) {
          if(y>query.rideElevation(x,z)+4) spans.add(x<350?'召南桥':'周南桥');
          paved++;
        } else if(query.surfaceAt(x,z)) paved++;
      });
    assert.equal(spans.size,2);
    assert(paved/steps>.99);
    assert(trip.meters>3200 && trip.meters<3400);
    if(!reverse) writeRideGuide(route,trip.meters);
    console.log('双桥环校'+(reverse?'反向':'正向'),trip.meters.toFixed(1)+' m', '路面或桥面占比 '+(100*paved/steps).toFixed(2)+'%');
  }
}

function verifyGateRide() {
  // Leave by the north side of Lide Gate, loop across the Nanhai Avenue
  // junction and return on the south side without repositioning the rider.
  const gate = way(679999331);
  const route = [...way(220071398), ...gate.slice(0, 13).reverse(),
    ...way(1273530490).slice(0, 1), ...way(1460680552).slice(1), ...way(1273530489).slice(1),
    ...way(1460680549).slice(1), ...way(1055022190).slice(1, 2), ...way(1460680550).slice(1),
    ...way(1460680551).slice(1), ...way(679999329).slice(1), ...way(220071404).slice(4, 5),
    ...gate.slice(12, -1).reverse(), ...way(220071403).slice(1)];
  let outside = false, returned = false;
  const trip = rideStreetWaypoints(route.map(([x,z]) => [x, ROAD_Y, z]), query, event, '立德门往返南海大道', 240,
    ({position: [x, y, z], hazard}) => {
      assert(!hazard && query.inBounds?.(x, z) && !query.buildingAt(x, z, .24, y));
      assert(query.flyoverAt(x, z) === null);
      assert(query.surfaceAt(x, z) && Math.abs(y - query.rideElevation(x, z) - ROAD_Y) < .1, 'Ground contact at ' + [x, z]);
      if (x < -425) outside = true;
      if (outside && x > -200) returned = true;
    });
  assert(outside && returned && trip.meters > 700);
  console.log('立德门往返南海大道 ' + trip.meters.toFixed(1) + ' m');
}

terrainAndArrival();
checkGateOpenings();
checkStreetCentres();
lakeRecovery();
checkLakeViews();
checkCanopy();
woodlandRide();
holdAtGates();
raceBothWays();
rideBridges();
interchange();
rideBelow();
verifyGateRide();
campusLoop();
writeLakeGuide(lakeEvent.path.rows.map(/** @param {{p:number[]}} row */ ({p})=>[p[0],p[2]]),lakeEvent.length);
