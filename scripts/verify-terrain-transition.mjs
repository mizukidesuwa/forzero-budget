import assert from 'node:assert/strict';
import {
  CITY_ASPHALT, PHYSICS_STEP, ROAD_Y, buildRidingScene, clearWorldShapes, createWorldQuery, emitTerrain, getPreferences,
  makeCyclist, moveCyclist, registerCampus, scenery, setActiveCampus, setActiveWeather, setPreferences, water,
} from '../src/test-exports.js';
import { rideWeather } from '../src/data/weather.js';
import { travelTable } from '../src/world/geometry.js';
import { resolveVehicleCollisions } from '../src/ride/physics.js';
import { rideCamera } from '../src/render/ride-camera.js';
import { cacheLastElevation } from '../src/world/query.js';
import { indexStreets, streetCell } from '../src/world/spatial-grid.js';
import { PreparedShape, readShapeGeometry, Shape } from '../src/core/shape.js';
import { worldState } from '../src/core/state.js';
import { indexSceneTerrain, indexSurfaceTriangles, preparedTerrainIndex, sampleMeshSurface } from '../src/world/mesh-surface.js';
import { terrainContactRules } from '../src/data/surfaces.js';
import { crossesRaceLine } from '../src/race/records.js';
import { onlineContactRules } from '../src/data/traffic.js';
import { applyRiderContactImpulse, resolveOnlineRiderContacts } from '../src/ride/rider-contact.js';
import { readRiderContact } from '../src/online/rider-contact-channel.js';

{
  const path = { width: 2, rows: [{ p: [-12, 0, -13] }, { p: [12, 0, -13] }] };
  const candidates = indexStreets([path], 25);
  for (const [x, z] of [[-37, -13], [37, -13], [0, -38], [0, 12]]) {
    assert.deepEqual(candidates.get(streetCell(x, z))?.map(segment => segment.row), [1],
      'A segment is present once at the exact influence radius, across signed cell boundaries');
  }
  assert.equal(candidates.has(streetCell(0, -60)), false);
  assert.equal(indexStreets([path]).has(streetCell(0, -38)), false, 'Default collision reach stays narrower');

  const cross = {width: 2, rows: [{p:[0,0,-42]}, {p:[0,0,47]}]};
  const junction = indexStreets([path,cross], 25, true);
  assert.deepEqual(junction, indexStreets([path,cross], 25), 'Shared lists preserve exact coverage and segment order');
  assert.equal(junction.get(streetCell(0,-13)),junction.get(streetCell(12,-13)));
  assert.notEqual(junction.get(streetCell(-37,-13)),junction.get(streetCell(12,-13)));

  let samples = 0;
  const elevation = cacheLastElevation((x, z) => { samples++; return x + z; });
  assert.equal(elevation(1, -2), -1);
  assert.equal(elevation(1, -2), -1);
  assert.equal(samples, 1);
  assert.equal(elevation(1 + Number.EPSILON, -2), -1 + Number.EPSILON);
  assert.equal(samples, 2, 'Adjacent positions always receive their exact height');
}

{
  // Use the editable triangle path as the reference for both the grid
  // representation and the generic fallbacks. Include exact shared edges.
  const mesh = new Shape();
  const point = (i,j) => [i*12.5, Math.sin(i*2+j)*5, j*8];
  for (let j=-2;j<2;j++) for (let i=-3;i<3;i++) {
    const a=point(i,j), b=point(i,j+1), c=point(i+1,j+1), d=point(i+1,j);
    mesh.triangle(a,b,c,'#ffffff');
    mesh.triangle(a,c,d,'#ffffff');
  }
  const span={mesh,from:0,to:mesh.indices.length};
  function compare(limit,regular) {
    const indexed=indexSceneTerrain([span],limit);
    assert.equal('heights' in indexed,regular);
    const reference=indexSurfaceTriangles(mesh,0,span.to,{maxCellsPerFace:limit});
    for(let i=-25;i<=25;i++)for(let j=-17;j<=17;j++)for(const epsilon of [0,1e-10,-1e-10,.00005]){
      const x=12.5*i/8+epsilon,z=j;
      assert.deepEqual(sampleMeshSurface(indexed,x,z),sampleMeshSurface(reference,x,z),x+','+z);
    }
  }
  compare(64,true);
  compare(1,false);
  mesh.vertices[3*11+1]+=.000001;
  compare(64,false);
  const layer=new PreparedShape();
  const paving=()=>layer.triangle(point(1,1),point(2,2),point(1,2),'#337711');
  for (const upload of [false,true,true]) {
    layer.clearGeometry();
    if(upload)layer.beginUpload(0,0,true);
    layer.triangle(point(0,0),point(1,1),point(1,0),'#ffff00');
    layer.visualPrefix(paving);
    layer.quad(point(2,2),point(3,2),point(3,3),point(2,3),'#ffffff');
    assert.equal(layer.vertex([0,0,0],[0,1,0],[1,1,1]),10);
    const {indices,vertices}=readShapeGeometry(layer);
    assert.deepEqual(Array.from(indices),[0,1,2,3,4,5,6,7,8,6,8,9]);
    assert.equal(vertices[3*11],12.5);
    assert.equal(vertices[6*11],25);
  }
  layer.beginUpload(0,0,true);
  layer.visualPrefix(()=>{throw Error('Stale paving after failed travel');});
  layer.clearGeometry();
  assert.equal(layer.vertices.length,0);
}

const roadY = ROAD_Y + .002;
const drive = { gas: true, brake: false, left: false, right: false, sprint: false };
const step = (rider, query, input = drive) => moveCyclist(rider, input, PHYSICS_STEP, false, null, null, [], query);

function terrain(campus, rideElevation, overrides = {}) {
  registerCampus(campus, { rideElevation, safeToRide: () => true, surfaceAt: () => true, ...overrides });
  return createWorldQuery(campus);
}

function riderAt(query, { x, y = ROAD_Y, z = 0, heading = 0, speed = 6, vehicle = 'ebike' }) {
  const rider = makeCyclist({ campus: query.campus, spawn: [x, y, z], heading }, undefined, vehicle, null, query);
  rider.speed = speed;
  return rider;
}

// The chassis is still settling into a changing grade when the wheels stop.
// Continued brake input must hold the same XYZ even as the pitch filter settles.
{
  let rise=0;
  const road=terrain('test-brake-curve',(x,z)=>.018*x*x+.015*z+rise);
  const rider=riderAt(road,{x:0,heading:-.15,speed:3,vehicle:'bike'});
  rider.yawRate=.04;
  const braking={...drive,gas:false,brake:true};
  for(let i=0;i<120;i++) step(rider,road,braking);
  assert.equal(rider.speed,0);
  assert.ok(rider.position[0]>.1 && rider.terrainContact.groundedSupport);
  const parked=rider.position.slice();
  for(let i=0;i<240;i++) {
    step(rider,road,braking);
    assert.deepEqual(rider.position,parked,'Parking on a bend must retain the exact support height');
  }
  // A genuine half-millimetre change is smaller than contactSlop but
  // must still move the support. The parking tolerance is far smaller.
  rise=.0005;
  step(rider,road,braking);
  assert.ok(Math.abs(rider.position[1]-parked[1]-rise)<.000002);
  step(rider,road,{...braking,brake:false});
  for(let i=0;i<60;i++) step(rider,road,braking);
  assert.ok(rider.speed<0 && rider.position[0]<parked[0]);
}

// A real moving traffic body hits the rider at the front of its box.
{
  const road=terrain('test-traffic',()=>0);
  const wall=terrain('test-traffic-wall',()=>0,{safeToRide:x=>x<3.3});
  const hill=terrain('test-traffic-hill',x=>x*.06);
  const path=travelTable([[-100,0,0],[100,0,0]],5);
  const actor={path,direction:1,speed:11,start:100,offset:0,halfL:2,halfW:.9,kind:'car'};
  function driveImpact({steps=190,query=road,enabled=true,heading=0,x=2.42,z=0,speed=0,van=actor,vehicle='bike'}={}) {
    const bike=riderAt(query,{x,z,speed,heading,vehicle,y:query.rideElevation(x,z)+ROAD_Y});
    let peak=0,landings=0,launch,after;
    const frame={weather:rideWeather.day,collision:enabled,onlinePoses:[],now:0};
    for(let i=0;i<steps;i++) {
      const time=i*PHYSICS_STEP;
      frame.now=time*1000;
      moveCyclist(bike,{...drive,gas:false},PHYSICS_STEP,false,null,time,[van],query,null,frame);
      const {position,terrainContact}=bike;
      if(i===0) launch=bike.speed;
      if(terrainContact.landing>0) {landings++;after=bike.speed;}
      peak=Math.max(peak,position[1]-terrainContact.floor);
      assert.ok(position.every(Number.isFinite));
      assert.ok(query.safeToRide(position[0],position[2],true));
    }
    return {peak,landings,launch,after,count:bike.collisionCount??0,x:bike.position[0],z:bike.position[2]};
  }
  const rear=driveImpact(),side=driveImpact({heading:Math.PI/2}),head=driveImpact({heading:Math.PI,speed:7});
  assert.ok(rear.launch>9 && rear.after<rear.launch && rear.peak>.24 && rear.landings===1,JSON.stringify(rear));
  assert.ok(side.x>4 && Math.abs(side.z)<.01 && side.peak>.24 && side.count===1,JSON.stringify(side));
  assert.ok(head.peak>rear.peak && head.peak<1.1 && head.x>3 && head.landings===1,JSON.stringify(head));
  assert.deepEqual(driveImpact(),rear);
  const sustained=driveImpact({heading:Math.PI/2,steps:480});
  assert.ok(sustained.count===1 && sustained.x<32 && Math.abs(sustained.z)>1.35,JSON.stringify(sustained));
  const slow=driveImpact({van:{...actor,speed:3}}),light=driveImpact({van:{...actor,kind:'shared'}});
  assert.ok(slow.peak<.01 && slow.launch<rear.launch && light.launch<rear.launch);
  const disabled=driveImpact({enabled:false}),barrier=driveImpact({query:wall});
  assert.ok(disabled.count===0 && disabled.peak===0 && disabled.x===2.42);
  assert.ok(barrier.x<3.3 && barrier.peak<=.9 && barrier.count===1,JSON.stringify(barrier));
  const hillRun=driveImpact({query:hill});
  assert.ok(hillRun.landings===1 && hillRun.peak>.1,JSON.stringify(hillRun));
  const scrape=driveImpact({x:0,z:1.34,heading:-Math.PI/2,speed:1.6});
  assert.ok(scrape.count===1 && scrape.peak<.01,JSON.stringify(scrape));
  const bridge=riderAt(road,{x:2.42,y:ROAD_Y,speed:0,vehicle:'bike'});
  assert.deepEqual(resolveVehicleCollisions(bridge,2.42,0,5,0,()=>true,[actor],road,true,[],0),[2.42,0,false]);
  console.log('Traffic impacts: rear, side, head-on, brush, wall, grade, bridge separation and disabled.',{rear,side,head});
}

const ledge = x => x >= 0 ? 8 : 0;
const cliff = terrain('test-cliff', ledge, {
  riderGrade: ([x], heading) => ledge(x + .5 * Math.cos(heading)) - ledge(x - .5 * Math.cos(heading)),
});
for (const vehicle of ['bike', 'ebike', 'trail', 'chair']) {
  const rider = riderAt(cliff, { x: -20, speed: 0, vehicle });
  for (let tick = 0; tick < 9 / PHYSICS_STEP; tick++) step(rider, cliff);
  assert.ok(rider.position[0] > -.1 && rider.position[0] < 0, vehicle + ' stops at the cliff');
  assert.ok(Math.abs(rider.position[1] - roadY) < .001, vehicle + ' remains on the lower surface');
  assert.equal(rider.hazard, null);
  assert.ok(Math.abs(rider.travel - (20 + rider.position[0])) < 1e-6, vehicle + ' gains no vertical travel at the wall');
}

const reversing = riderAt(cliff, { x: -.01, heading: Math.PI, speed: -2 });
reversing.stationaryBrake = .3;
step(reversing, cliff, { ...drive, gas: false, brake: true });
assert.equal(reversing.position[0], -.01, 'reverse cannot climb the cliff either');

const alongFace = riderAt(cliff, { x: -.02, heading: Math.PI / 4 });
step(alongFace, cliff);
assert.equal(alongFace.position[0], -.02);
assert.ok(alongFace.position[2] > 0, 'oblique approach slides along the face');

const markedCliff = terrain('test-marked-cliff', ledge, {
  cliffHazardAt: (x, _z, previousY) => x >= 0 || previousY > 4,
});
const belowCliff = riderAt(markedCliff, { x: -.03 });
step(belowCliff, markedCliff);
assert.ok(belowCliff.position[0] < 0);
assert.equal(belowCliff.hazard, null, 'hitting an uphill face is not a fall');
const aboveCliff = riderAt(markedCliff, { x: .03, heading: Math.PI });
step(aboveCliff, markedCliff);
assert.ok(aboveCliff.position[0] < 0);
assert.equal(aboveCliff.hazard, 'cliff', 'descending off a marked cliff still triggers recovery');

const slopedCliff = terrain('test-sloped-cliff', x => Math.max(0, x) * .5, {
  cliffHazardAt: x => x >= 0,
});
const belowSlope = riderAt(slopedCliff, { x: -.02 });
step(belowSlope, slopedCliff);
assert.equal(belowSlope.position[0], -.02, 'a continuous marked cliff also blocks uphill entry');
assert.equal(belowSlope.hazard, null, 'an uphill approach cannot trigger recovery onto the cliff');

const angledEdge = terrain('test-angled-edge', () => 0, {
  safeToRide: (x, z) => x <= 0 || z <= 0,
  cliffHazardAt: (x, z) => x > 0 && z < 0,
});
const slidingToEdge = riderAt(angledEdge, { x: -.019, z: -.019, heading: Math.PI / 6, speed: 8 });
step(slidingToEdge, angledEdge);
assert.ok(slidingToEdge.position[0] > 0 && slidingToEdge.position[2] < 0);
assert.equal(slidingToEdge.hazard, 'cliff', 'an axis slide classifies the position it actually reached');

const curb = terrain('test-curb', x => x >= 0 ? .15 : 0);
const curbRider = riderAt(curb, { x: -.02 });
step(curbRider, curb);
assert.ok(curbRider.position[0] > 0 && curbRider.terrainContact.pitch > 0, 'the front wheel rises first at a passable curb');
for (let i = 0; i < 80; i++) step(curbRider, curb);
assert.ok(curbRider.position[0] > 1 && Math.abs(curbRider.position[1] - (.15 + roadY)) < .002,
  'both wheels clear the curb and settle onto its upper surface');
assert.ok(curbRider.terrainContact.front && curbRider.terrainContact.rear);

const stepLimit = terrain('test-step-limit', x => x >= 0 ? 8.4 : 8);
const atStepLimit = riderAt(stepLimit, { x: -.02 });
step(atStepLimit, stepLimit);
assert.ok(atStepLimit.position[0] > 0, 'a 0.40 m step remains passable at elevation');

const grassCurb = terrain('test-grass-curb', x => x >= 0 ? .15 : 0, { surfaceAt: () => false });
const grassRider = riderAt(grassCurb, { x: -.02 });
step(grassRider, grassCurb);
assert.ok(grassRider.position[0] > 0, 'a short grass step stays passable');

const steepGrass = terrain('test-steep-grass', x => 4 * Math.max(0, x), { surfaceAt: () => false });
for (const speed of [1, 12]) {
  const climbing = riderAt(steepGrass, { x: -.003, speed });
  step(climbing, steepGrass);
  assert.equal(climbing.position[0], -.003, 'a steep grass bank cannot be climbed at speed ' + speed);
}

const ramp = terrain('test-ramp', x => 10 * Math.max(0, x));
const rampRider = riderAt(ramp, { x: -.02, speed: 12, vehicle: 'trail' });
step(rampRider, ramp);
const [rampX, rampY, rampZ] = rampRider.position;
assert.ok(rampX > 0 && rampY >= ramp.rideElevation(rampX, rampZ) - terrainContactRules.chassisClearance,
  'a continuous rise is passable and stays above the chassis clearance floor');

const drop = terrain('test-contact-drop', x => x < 0 ? 1 : 0);
const coast = { ...drive, gas: false };
for (const vehicle of ['bike', 'ebike', 'trail', 'chair']) {
  const rider = riderAt(drop, { x: -2, speed: 9, vehicle });
  let singleWheel = false;
  for (let tick = 0; tick < 90; tick++) {
    step(rider, drop, coast);
    const { front, rear } = rider.terrainContact;
    singleWheel ||= front !== rear;
    if (!front && !rear && rider.position[0] > 0) break;
  }
  assert.ok(singleWheel, `${vehicle} must ride through a single-wheel contact phase`);
  assert.ok(rider.position[0] > 0 && rider.position[1] > .8 && !rider.terrainContact.front && !rider.terrainContact.rear,
    `${vehicle} must go airborne over the edge while retaining its height`);
  const airStart = rider.position[1], airVelocity = rider.terrainContact.verticalSpeed;
  const brake = structuredClone(rider), pedal = structuredClone(rider);
  brake.yawRate = pedal.yawRate = .35;
  brake.lean = pedal.lean = .20;
  for (let tick = 1; tick <= 12; tick++) {
    step(brake, drop, { ...coast, brake: true, steering: 1 });
    step(pedal, drop, { ...drive, steering: -1 });
    assert.deepEqual(brake.position, pedal.position, `${vehicle} airborne input cannot change its trajectory`);
    assert.equal(brake.speed, pedal.speed);
    assert.equal(brake.gripLoad, 0);
    const t = tick * PHYSICS_STEP;
    assert.ok(Math.abs(brake.position[1] - (airStart + airVelocity * t - .5 * terrainContactRules.gravity * t * t)) < 1e-9,
      `${vehicle} must follow a gravity-driven trajectory`);
  }
  let landing = 0;
  for (let tick = 0; tick < 120; tick++) {
    step(rider, drop, coast);
    landing = Math.max(landing, rider.terrainContact.landing);
  }
  assert.ok(landing > .5 && rider.terrainContact.front && rider.terrainContact.rear && Math.abs(rider.position[1] - roadY) < .002,
    `${vehicle} must register landing and settle back to two-wheel contact`);
  step(rider, drop, { ...coast, brake: true });
  assert.ok(rider.brakeDeceleration > 1, `${vehicle} must regain braking grip after landing`);
  pedal.position = [10, roadY, 0];
  pedal.speed = 0;
  step(pedal, drop, coast);
  assert.ok(pedal.terrainContact.front && pedal.terrainContact.rear && Math.abs(pedal.terrainContact.verticalSpeed) < .001,
    `${vehicle} must discard airborne momentum on relocation`);
}

const ripple = terrain('test-contact-ripple', x => .02 * Math.sin(x * 30));
const roughRider = riderAt(ripple, { x: -2, speed: 9, vehicle: 'bike' });
let rawPeak = 0, chassisPeak = 0;
for (let tick = 0; tick < 100; tick++) {
  const [x, y] = roughRider.position;
  step(roughRider, ripple);
  assert.ok(roughRider.terrainContact.front && roughRider.terrainContact.rear, 'small repeated facets retain traction');
  if (tick < 10) continue;
  rawPeak = Math.max(rawPeak, Math.abs(ripple.rideElevation(x, 0) - ripple.rideElevation(roughRider.position[0], 0)));
  chassisPeak = Math.max(chassisPeak, Math.abs(roughRider.position[1] - y));
}
assert.ok(chassisPeak < rawPeak * .7, `wheel support reduces repeated chassis jumps from ${rawPeak} to ${chassisPeak}`);

const crestHeight = x => x < 0 ? .22 * x : -.17 * Math.min(4, x);
const crest = terrain('test-contact-crest', crestHeight, { riderGrade: ([x]) => crestHeight(x + .5) - crestHeight(x - .5) });
const crestRider = riderAt(crest, { x: -4, speed: 12, vehicle: 'bike' });
let positiveLaunch = false, peakY = -Infinity, impacts = 0;
for (let tick = 0; tick < 150; tick++) {
  step(crestRider, crest, coast);
  const { front, rear, verticalSpeed, landing } = crestRider.terrainContact;
  if (!front && !rear && verticalSpeed > 0) positiveLaunch = true;
  peakY = Math.max(peakY, crestRider.position[1]);
  if (landing > 0) impacts++;
}
assert.ok(positiveLaunch && peakY > roadY + .10, 'a fast rider carries uphill momentum into flight over a convex crest');
assert.equal(impacts, 1, 'landing dissipates vertical velocity in a single impact');

// Cross a wet shoulder obliquely while the chassis is already over the grass.
{
  setActiveWeather('rain');
  const shoulder = terrain('test-wet-shoulder', () => 0, { surfaceAt: (_x, z) => z < 0 });
  const paved = terrain('test-wet-paved', () => 0);
  const grass = terrain('test-wet-grass', () => 0, { surfaceAt: () => false });
  const setups = [shoulder, paved, grass].map(query => {
    const rider = riderAt(query, { x: 0, z: -.075, speed: 6, vehicle: 'bike', heading: Math.PI / 6 });
    rider.throttle = 1;
    return { rider, query };
  });
  const steer = { ...drive, steering: .85 };
  for (let i = 0; i < 8; i++) for (const { rider, query } of setups) step(rider, query, steer);
  const [mixed, onPavement, onGrass] = setups.map(({ rider }) => rider);
  assert.equal(mixed.surfaceKind, 'grass');
  assert.equal(mixed.terrainContact.rearSurface, 'paved');
  assert.equal(mixed.terrainContact.frontSurface, 'grass');
  assert.ok(Math.abs(mixed.speed - onPavement.speed) < .02 && mixed.speed > onGrass.speed + .07,
    'The driven rear tyre keeps its asphalt traction until it actually crosses the edge');
  assert.ok(mixed.gripLoad > onPavement.gripLoad + .06 && Math.abs(mixed.gripLoad - onGrass.gripLoad) < .02,
    'Steering grip follows the front tyre onto the grass first');

  for (const vehicle of ['bike', 'chair']) {
    const rider = riderAt(drop, { x: -2, speed: 9, vehicle, heading: .15 });
    let landed = false, braking = false;
    for (let i = 0; i < 135; i++) {
      const before = rider.speed;
      const inFlight = rider.terrainContact?.awaitingLanding;
      step(rider, drop, inFlight || landed ? { ...coast, brake: true, steering: .35 } : coast);
      if (rider.terrainContact.landing > 0) {
        assert.ok(!landed && !rider.hazard && before - rider.speed < .2, 'An oblique wet landing must not instantly stop the vehicle');
        landed = true;
      } else if (landed) braking ||= rider.brakeDeceleration > 1;
    }
    assert.ok(braking, `${vehicle} regains braking after an oblique wet landing`);
  }
  setActiveWeather('day');
}

const visibleBank = terrain('test-mesh-bank', () => 0, {
  buildScene() {
    emitTerrain(ground => ground.quad([-1000, -.05, -1000], [0, -.05, -1000], [0, -.05, 1000], [-1000, -.05, 1000], '#80735c'));
    emitTerrain(ground => ground.quad([-1, 0, -1], [0, 4, -1], [0, 4, 1], [-1, 0, 1], '#80735c'), scenery);
    scenery.box([-.5, 8, 0], [1, 1, 2], '#9f9f91');
    water.quad([-1, 6, -1], [0, 6, -1], [0, 6, 1], [-1, 6, 1], '#6caa99');
  },
});
setActiveCampus(visibleBank.campus);
assert.equal(visibleBank.terrainMeshHeight(-.5, 0), null, 'terrain is available after scene assembly');
buildRidingScene(visibleBank.campus);
clearWorldShapes(); // The renderer releases the staging meshes after upload.
assert.equal(visibleBank.terrainMeshHeight(1, 0), null);
assert.equal(visibleBank.terrainMeshHeight(-500, 500), -.05, 'a broad base surface is sampled across the map');
assert.equal(visibleBank.terrainMeshHeight(-.5, 0), 2, 'only declared ground contributes to the shared terrain height');
const atBank = riderAt(visibleBank, { x: -.94, speed: 8 });
step(atBank, visibleBank);
assert.equal(atBank.position[0], -.94, 'the rendered mesh blocks even with flat analytical ground');
assert.equal(atBank.hazard, null);
atBank.speed = -2;
atBank.stationaryBrake = .3;
step(atBank, visibleBank, { ...drive, gas: false, brake: true });
assert.ok(atBank.position[0] < -.94, 'the rider can back away from the rendered bank');
const facingBank = riderAt(visibleBank, { x: -2, speed: 0 });
const bankCamera = rideCamera({ rider: facingBank, phase: 'free', moved: true }, 16 / 9, null, 1 / 60, 'second', true);
assert.ok(bankCamera.eye[0] > -1 && bankCamera.eye[0] < -.5, 'the camera stops before the rendered bank');

const meshRamp = terrain('test-mesh-ramp', undefined, {
  buildScene() {
    emitTerrain(ground => ground.quad([0, 0, -2], [4, 2, -2], [4, 2, 2], [0, 0, 2], '#80735c'));
  },
});
setActiveCampus(meshRamp.campus);
buildRidingScene(meshRamp.campus);
assert.equal(visibleBank.terrainMeshHeight(-.5, 0), null, 'a query can only read its own built scene');
assert.equal(meshRamp.terrainMeshHeight(-.5, 0), null, 'map travel clears the previous terrain');
assert.equal(meshRamp.rideElevation(2, 0), 1, 'the mesh supplies height in the absence of an analytical surface');
const meshRider = riderAt(meshRamp, { x: 2, y: 1 + roadY });
step(meshRider, meshRamp);
assert.ok(meshRider.position[0] > 2 && meshRider.position[1] > 1 + roadY, 'riding follows the mesh slope');
setActiveCampus('szu');

// Borrowed grid data can be reused verbatim. Extra scene spans and mutable
// shapes get their own index, so appending a deck never contaminates a later ride.
{
  const shape = new Shape();
  shape.quad([0,0,0], [0,0,2], [2,2,2], [2,2,0], '#888888');
  const source = { vertices: Float64Array.from(shape.vertices), indices: Uint32Array.from(shape.indices) };
  let extra = false;
  const query = terrain('test-prepared-bank', undefined, {
    buildScene() {
      emitTerrain(ground => ground.appendPrepared(source));
      if (extra) emitTerrain(ground => ground.quad([0,4,0], [0,4,2], [2,4,2], [2,4,0], '#888888'), scenery);
    },
  });
  setActiveCampus(query.campus);
  worldState.groundSurfaces = { cells: new Map(), largeFaces: [] };
  buildRidingScene(query.campus);
  const first = worldState.ridingObstacles.ground;
  assert.equal(worldState.groundSurfaces, null, 'travel releases the previous paved-surface index');
  assert.equal(query.terrainMeshHeight(1, 1), 1);
  buildRidingScene(query.campus);
  assert.equal(worldState.ridingObstacles.ground, first, 'reuse the prepared mesh when it is still reachable');
  extra = true;
  buildRidingScene(query.campus);
  assert.notEqual(worldState.ridingObstacles.ground, first);
  assert.equal(query.terrainMeshHeight(1, 1), 4);
  assert.equal(sampleMeshSurface(first, 1, 1).height, 1);
  assert.notEqual(preparedTerrainIndex(source, 0), first, 'large face threshold participates in reuse');
  const alternate = preparedTerrainIndex({ ...source, indices: new Uint32Array() }, 0);
  assert.equal(sampleMeshSurface(alternate, 1, 1), null, 'a changed index stream invalidates reuse');
  setActiveCampus('szu');
}

const ridge = terrain('test-ridge', x => x >= 0 && x < .10 ? 2 : 0);
const ridgeRider = riderAt(ridge, { x: -.025, speed: 18, vehicle: 'trail' });
step(ridgeRider, ridge);
assert.ok(ridgeRider.position[0] < 0, 'a narrow ridge blocks even when the end point is beyond it');

const deck = terrain('test-deck', () => 0, { flyoverAt: x => x < 0 ? 6 : 14 });
const belowDeck = riderAt(deck, { x: -.02 });
step(belowDeck, deck);
assert.ok(belowDeck.position[0] > 0 && belowDeck.position[1] < .1, 'ground travel ignores the deck overhead');
const onDeck = riderAt(deck, { x: -.02, y: 6 + roadY - CITY_ASPHALT });
step(onDeck, deck);
assert.equal(onDeck.position[0], -.02, 'a step within the active deck surface blocks travel');
assert.ok(Math.abs(onDeck.position[1] - (6 + roadY - CITY_ASPHALT)) < .001);

// Ordinary gates and overlapping route layers use the height at the crossing itself.
{
  const gate = { p: [0, 8 + ROAD_Y, 0], f: [1, 0, 0], side: [0, 0, -1], half: 2, rise: 0 };
  const cross = (fromY, toY, event, query, target = gate) =>
    crossesRaceLine(target, [-.25, fromY, 0], [.25, toY, 0], event, query);
  const road = terrain('test-ground-gate', () => 8);
  const event = { campus: road.campus };
  assert.equal(cross(8 + ROAD_Y, 8 + ROAD_Y, event, road), .5);
  assert.equal(cross(8.3, 8.7, event, road), .5, 'A low jump still passes an ordinary gate');
  assert.equal(cross(8.8, 9.4, event, road), null, 'An ordinary gate rejects a high crossing');
  assert.equal(cross(6.5, 6.5, event, road), null, 'An ordinary gate rejects a crossing below the road');
  const layers = terrain('test-layered-gates', () => 8, { flyoverAt: () => 14 });
  const raised = { ...gate, rise: 6 };
  const layered = { campus: layers.campus, flyover: true };
  assert.equal(cross(14.2, 14.4, layered, layers, raised), .5, 'The bridge gate admits a low jump on the bridge');
  assert.equal(cross(8.1, 8.3, layered, layers, raised), null, 'Riding underneath does not pass the bridge gate');
  assert.equal(cross(14.2, 14.4, layered, layers), null, 'Riding on the bridge does not pass a lower gate');
  const bore = terrain('test-below-grade', () => -6, { flyoverAt: () => 0 });
  const upper = { ...raised, p: [0, ROAD_Y, 0] };
  const crossing = { campus: bore.campus, flyover: true };
  assert.equal(cross(.1, .3, crossing, bore, upper), .5, 'Street gate over a tunnel uses the negative terrain offset once');
  assert.equal(cross(-5.9, -5.7, crossing, bore, upper), null, 'Tunnel traffic cannot trigger the street gate');
  assert.equal(cross(.1, .3, crossing, bore, { ...upper, rise: 0 }), null, 'Street traffic cannot trigger the tunnel gate');
}

const bridgeOverCliff = terrain('test-bridge-over-cliff', ledge, { flyoverAt: () => 14 });
const upperRider = riderAt(bridgeOverCliff, { x: -.02, y: 14 + roadY - CITY_ASPHALT });
step(upperRider, bridgeOverCliff);
assert.ok(upperRider.position[0] > 0, 'a cliff below the active bridge does not block it');
assert.ok(Math.abs(upperRider.position[1] - (14 + roadY - CITY_ASPHALT)) < .001);
const lowerRider = riderAt(bridgeOverCliff, { x: -.02 });
step(lowerRider, bridgeOverCliff);
assert.equal(lowerRider.position[0], -.02, 'the bridge does not make the cliff below it passable');

const elevatedGround = terrain('test-elevated-ground', () => 8, { flyoverAt: () => 2 });
const aboveRoad = riderAt(elevatedGround, { x: -.02 });
step(aboveRoad, elevatedGround);
assert.ok(aboveRoad.position[0] > 0 && aboveRoad.position[1] > 8, 'a lower deck does not pull a rider off elevated ground');

const buriedDeck = terrain('test-buried-deck', x => x < 0 ? 8 : 10, { flyoverAt: () => 7.8 });
const ridingAboveDeck = riderAt(buriedDeck, { x: -.02, y: roadY });
step(ridingAboveDeck, buriedDeck);
assert.equal(ridingAboveDeck.position[0], -.02, 'a deck just below the ground cannot hide a step');
assert.ok(Math.abs(ridingAboveDeck.position[1] - (8 + roadY)) < .001);

const cliffAboveDeck = terrain('test-cliff-above-deck', ledge, { flyoverAt: () => 6 });
const ridingIntoCliff = riderAt(cliffAboveDeck, { x: -.02, y: 6 + roadY - CITY_ASPHALT });
step(ridingIntoCliff, cliffAboveDeck);
assert.equal(ridingIntoCliff.position[0], -.02, 'a ground step above an active deck blocks the rider');

const deckEntry = terrain('test-deck-entry', () => 8, { flyoverAt: x => x < 0 ? null : 8.39 });
const enteringDeck = riderAt(deckEntry, { x: -.02 });
step(enteringDeck, deckEntry);
assert.ok(enteringDeck.position[0] > 0 && enteringDeck.terrainContact.overDeck && enteringDeck.terrainContact.pitch > 0,
  'the front axle climbs the shallow deck entry on elevated terrain');
for (let tick = 0; tick < 90; tick++) step(enteringDeck, deckEntry);
assert.ok(enteringDeck.position[0] > 1 && Math.abs(enteringDeck.position[1] - (8.39 + roadY - CITY_ASPHALT)) < .001 &&
  enteringDeck.terrainContact.front && enteringDeck.terrainContact.rear, 'both axles settle on the deck');

const preferences = getPreferences();
try {
  setPreferences({ ...preferences, collision: true });
  const contactEdge = terrain('test-contact-edge', () => 0, { cliffHazardAt: x => x >= 0 });
  for (const query of [cliff, contactEdge]) {
    const pushed = riderAt(query, { x: -.008, heading: Math.PI / 2 });
    pushed.contactDrift = [-4, 0];
    pushed.rivalPoses = [{ id: 'rival', vehicle: 'ebike', heading: Math.PI / 2, speed: 6, position: [-.553, roadY, 0] }];
    step(pushed, query);
    assert.equal(pushed.collisionCount, 1, 'The side impact applies momentum');
    assert.equal(pushed.position[0], -.008, 'Rider separation stops before a cliff face or hazard');
  }
} finally {
  setPreferences(preferences);
}

{
  const sender={position:[0,0,0],heading:0,vehicle:'bike',speed:8};
  const receiver={id:'receiver',position:[2.03,0,0],heading:0,vehicle:'ebike',speed:1};
  const impulses=[];
  const open=()=>true;
  const [x,,hit]=resolveOnlineRiderContacts(sender,.16,0,0,[receiver],open,100,
    (id,dx,dz)=>impulses.push({id,dx,dz}));
  assert.ok(hit&&x<.16&&sender.speed<8,'The following rider recoils before passing through the rear wheel');
  assert.equal(impulses.length,1);
  const [{id,dx,dz}]=impulses;
  assert.equal(id,receiver.id);
  assert.ok(applyRiderContactImpulse(receiver,'sender',dx,dz,100)&&receiver.speed>1);
  assert.ok(Math.abs(sender.speed-8+(receiver.speed-1)*onlineContactRules.bodies.ebike.mass)<1e-9,
    'The impact transfers equal and opposite momentum between different vehicles');
  assert.equal(applyRiderContactImpulse(receiver,'sender',dx,dz,110),false,'Each rider accepts one impulse per contact');
  assert.equal(readRiderContact(JSON.stringify(['old',100,dx,dz]),'round',100),null);
  assert.equal(readRiderContact(JSON.stringify(['round',100,dx,dz]),'round',2000),null);
  assert.deepEqual(readRiderContact(JSON.stringify(['round',100,dx,dz]),'round',110),[dx,dz]);
  assert.deepEqual(resolveOnlineRiderContacts(sender,.16,0,0,[{...receiver,position:[0,0,.60]}],open,200),[.16,0,false],
    'A neighbouring bike clears the new width');
  assert.deepEqual(resolveOnlineRiderContacts(sender,.16,0,0,[{...receiver,position:[0,2,0]}],open,200),[.16,0,false],
    'A different bridge level is clear');

  const stacked={position:[0,0,0],heading:0,vehicle:'bike',speed:1};
  const pinned={id:'pinned',position:[0,0,0],heading:0,vehicle:'bike',speed:0};
  const fencedLane=(px,pz)=>Math.abs(pz)<.1;
  for (let tick=0;tick<28;tick++) {
    const next=stacked.position[0]+.09;
    const [px,pz]=resolveOnlineRiderContacts(stacked,next,0,0,[pinned],fencedLane,1000+tick*10);
    assert.equal(px,next,'An already overlapping rider can ride out along a narrow lane');
    stacked.position=[px,0,pz];
  }
  assert.ok(stacked.position[0]>2&&stacked.collisionCount===undefined,'A coincident start separates without an artificial hit');
}

// v4: flat crest launches, micro-seam spike suppression, airborne pitch transition and landing stability cap.
{
  const seamDrop = terrain('test-v4-seam-drop', x => x < 0 ? 0 : x < .25 ? .025 : -1);
  const seamRider = riderAt(seamDrop, { x: -2, speed: 12, vehicle: 'trail' });
  let launchVy = null;
  for (let tick = 0; tick < 80; tick++) {
    step(seamRider, seamDrop, coast);
    if (!seamRider.terrainContact.front && !seamRider.terrainContact.rear) {
      launchVy = seamRider.terrainContact.verticalSpeed;
      break;
    }
  }
  assert.ok(launchVy !== null && launchVy <= .16, `120 Hz micro-seam must not launch rider upward (vy=${launchVy})`);

  const mildCrest = terrain('test-v4-mild-crest', x => x < 0 ? .06 * x : -.14 * Math.min(4, x),
    { riderGrade: ([x]) => x < 0 ? .06 : -.14 });
  const mildRider = riderAt(mildCrest, { x: -4, speed: 14, vehicle: 'trail' });
  let mildPeakLaunch = -Infinity;
  for (let tick = 0; tick < 120; tick++) {
    step(mildRider, mildCrest, coast);
    if (!mildRider.terrainContact.front && !mildRider.terrainContact.rear) {
      mildPeakLaunch = Math.max(mildPeakLaunch, mildRider.terrainContact.verticalSpeed);
    }
  }
  assert.ok(mildPeakLaunch <= .16, `6% mild crest must launch flat rather than upward (vy=${mildPeakLaunch})`);

  const airPitchRider = riderAt(drop, { x: -2, speed: 12, vehicle: 'trail' });
  let airPitchStart = null;
  let airPitchEnd = null;
  for (let tick = 0; tick < 80; tick++) {
    step(airPitchRider, drop, coast);
    if (!airPitchRider.terrainContact.front && !airPitchRider.terrainContact.rear) {
      if (airPitchStart === null) airPitchStart = airPitchRider.terrainContact.pitch;
      airPitchEnd = airPitchRider.terrainContact.pitch;
    }
  }
  assert.ok(airPitchStart !== null && airPitchEnd < airPitchStart - .04,
    'Airborne pitch transitions smoothly toward the ballistic arc instead of freezing');

  const deckIsolated = terrain('test-v4-deck-isolation', x => x * .18, { flyoverAt: x => x >= 0 && x < 2 ? .5 : null });
  const deckRider = riderAt(deckIsolated, { x: -2, speed: 10, vehicle: 'trail' });
  for (let tick = 0; tick < 50; tick++) {
    step(deckRider, deckIsolated, coast);
    if (deckRider.terrainContact.overDeck) {
      assert.equal(deckRider.terrainContact.historyOverDeck, true);
      assert.ok(deckRider.terrainContact.supportHistory.every(s => s.height >= .4),
        'Deck transition resets ground slope history');
      break;
    }
  }
}

console.log(`Terrain transitions passed: launch, single-wheel support, wet shoulder and landing, airborne inputs, ${chassisPeak.toFixed(3)} m vs ${rawPeak.toFixed(3)} m peak rise over small facets, reverse, wall slides, cliffs, ramps, curbs, mesh collision, checkpoint heights, bridge layers and online rider contact.`);
