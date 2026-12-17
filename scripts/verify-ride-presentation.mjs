/* global addEventListener, requestAnimationFrame, WebGL2RenderingContext */
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { identity, placement, subtract, transform } from '../src/core/math.js';
import { Shape } from '../src/core/shape.js';
import { cameraViews, knownCameraView } from '../src/data/interface.js';
import { bicycleMotion, firstPersonGrip, tirePresentation } from '../src/data/ride-presentation.js';
import everydayRider from '../src/data/everyday-rider.cjs';
import { trailKit } from '../src/data/rider-skin-trail.js';
import { riderContacts } from '../src/data/vehicles.js';
import { FRONT, bicycleBodyTransform, movingPoweredSkinArms, poweredRiderPose, riderSkinBodyCache, uploadPoweredRig } from '../src/ride/models.js';
import { createRiderView, rideTransform } from '../src/render/rider-view.js';
import { rideCamera } from '../src/render/ride-camera.js';
import { createRideFeedback } from '../src/ride/ride-feedback.js';
import { createRideClip } from '../src/replay/ride-clip.js';
import { bicyclePresentation, bicycleRenderPose, bicycleRiderOptions } from '../src/render/bicycle-presentation.js';
import { tireContactPoint, tireEffectRates } from '../src/render/tire-effects.js';
import { readBuildManifest } from './build-manifest.mjs';
import { openTestBrowser } from './browser-runner.mjs';

const telemetry = { vehicle: 'bike', speed: 12, throttle: 1, stand: .6, pedalPhase: Math.PI / 2 };
const brakeFeedback = { brakePitch: .04, compression: .02 };
const motion = bicyclePresentation(brakeFeedback, .24, false);
assert.equal(motion.forkTravel, bicycleMotion.maxForkTravel);
assert.ok(motion.bodyRoll > 0 && motion.bodyRoll < .24);
assert.equal(bicyclePresentation(brakeFeedback, -.24, false).bodyRoll, -motion.bodyRoll);
assert.equal(bicyclePresentation(brakeFeedback, 0, false).bodyRoll, 0);
assert.deepEqual(bicyclePresentation(brakeFeedback, .24, true), { forkTravel: 0, bodyRoll: 0 });
const rig = { pivot: [.483, .756, 0] };
const limbs = { bicycle: identity };
const level = bicycleRenderPose(rig, limbs, identity(), { turn: -.21, travel: 7 });
const dive = bicycleRenderPose(rig, limbs, identity(), { turn: -.21, travel: 7, forkTravel: motion.forkTravel });
assert.notDeepEqual(dive.items[0][1], level.items[0][1], 'The frame must pitch under compression');
assert.deepEqual(dive.items.slice(1, 3), level.items.slice(1, 3), 'Wheel contacts must stay anchored');
const axle = transform(dive.items[4][1], subtract(FRONT, rig.pivot));
assert.ok(axle.slice(0, 3).every((value, index) => Math.abs(value - level.items[2][1][12 + index]) < .0001));

function verifySuspension() {
  const near = (actual,expected,note) => assert.ok(Math.hypot(...subtract(actual,expected)) < 1e-5,note);
  const gpu = { Mesh: class {
    constructor(shape) { this.shape = shape; }
    dispose() { assert.ok(!this.disposed); this.disposed = true; }
  } };
  const entry = riderSkinBodyCache(gpu).prepare(everydayRider);
  assert.ok(entry.fitted, 'The default kit uses the same foot and hand constraints as fitted imports');
  const show = createRiderView(gpu);
  const camera = {eye:[0,0,0],back:[-1,0,0],up:[0,1,0],right:[0,0,1],tangent:[.30,.65]};
  const neutral = {steering:.72,brakePitch:0,compression:0,vibration:0,travel:2};
  const braking = {...neutral,frontTravel:.024,rearTravel:-.018,brakePitch:.035,compression:.024};
  const landing = {...neutral,frontTravel:.02,rearTravel:.02,compression:.02};
  let last = [];
  for (const vehicle of ['bike','trail','ebike','chair']) {
    const rider = {vehicle,position:[1,2,3],heading:.41,lean:.12,brake:.8,throttle:.61,speed:13};
    const root = visual => rideTransform(rider,rider.position,rider.heading,rider.lean,.06,visual,false,true);
    assert.deepEqual(root(braking),root(neutral),vehicle+' contact space is independent of suspension');
    const front = {travel:.023}, rear = {travel:-.005};
    const feedback = createRideFeedback(true);
    const state = {...rider,steering:.1,suspension:{front,rear}};
    for (const reduced of [true,false]) {
      const pose = feedback(state,.6,.05,reduced);
      assert.deepEqual([pose.frontTravel,pose.rearTravel],reduced ? [0,0] : [.023,-.005]);
    }
    const nearRig = {grip:[.43,1.05,.23]};
    const draw = (pose,speed) => show(camera,{...rider,speed},pose,nearRig,everydayRider,false);
    const still = draw(neutral,0), fast = draw(braking,20);
    assert.ok(last.every(([mesh]) => mesh.disposed),vehicle+' releases all near-view meshes on a vehicle change');
    assert.ok(fast.every(([mesh],i) => mesh===still[i][0]),vehicle+' arm motion does not reupload geometry');
    last = fast;
    const powered = vehicle==='trail' || vehicle==='ebike';
    if (powered) assert.notDeepEqual(draw(braking,0)[2][1],fast[2][1],vehicle+' dial follows actual speed');
    const hands = powered ? [4,7] : [3,6];
    for (const index of hands) near(transform(fast[index-1][1],firstPersonGrip.palm),
      transform(fast[index][1],firstPersonGrip.palm),vehicle+' rotating wrists meet their palms');
    if (vehicle==='bike') continue;
    const model = uploadPoweredRig(gpu,vehicle);
    const pose = visual => {
      const palms = [];
      class Probe extends Shape {
        beveledBox(p,size,color,...rest) {
          if (color===trailKit.glove) palms.push(p);
          super.beveledBox(p,size,color,...rest);
        }
      }
      const mesh = new Probe();
      const arms = (rig,skin,turn,pitch) => movingPoweredSkinArms(skin,rig,turn,mesh,pitch);
      const items = poweredRiderPose(model,root(visual),visual,entry,{arms,mesh});
      const matrix = obj => items.find(([part])=>part===obj)[1];
      const wheels = items.filter(([part])=>part===model.wheels || part===model.casters).map(([,m])=>m);
      const [x,y,z] = riderContacts[vehicle].sole;
      const local = p => p.map((v,k)=>(v-model.skinTransform[12+k])/model.skinTransform[0]);
      for (const s of [-1,1]) near(transform(items[1][1],local([x,y,z*s])),transform(items[0][1],[x,y,z*s]),vehicle+' soles meet deck');
      if (powered) {
        assert.equal(palms.length,2);
        const [gx,gy,gz] = model.grip;
        palms.forEach((p,i)=>near(transform(matrix(mesh),p),
          transform(matrix(model.steering),subtract([gx,gy,i ? gz : -gz],model.pivot)),vehicle+' glove meets grip'));
        near(transform(matrix(model.forkLower),subtract(model.mounts[1].center,model.pivot)),
          transform(wheels[1],[0,0,0]),vehicle+' lower fork meets steered hub');
        near(transform(matrix(model.swing),model.swingPivot),transform(items[0][1],model.swingPivot),vehicle+' swing pivot');
        near(transform(matrix(model.swing),model.mounts[0].center),transform(wheels[0],[0,0,0]),vehicle+' rear axle');
      } else {
        assert.deepEqual(matrix(model.base),root(visual));
        const {left,right} = riderContacts.chair;
        for (const p of [left,right]) near(transform(items[1][1],local(p)),transform(items[0][1],p),'chair joystick and armrest');
      }
      return {wheels,frame:items[0][1]};
    };
    const rest = pose(neutral);
    for (const action of [braking,landing]) {
      const moving = pose(action);
      assert.deepEqual(moving.wheels,rest.wheels,vehicle+' every hub remains on its contact');
      assert.notDeepEqual(moving.frame,rest.frame,vehicle+' sprung frame moves independently');
    }
  }
  const hip = (rider,visual) => transform(bicycleBodyTransform({bob:0,...bicycleRiderOptions(rider,visual,0)}),[-.222,.99,0]);
  const seated = hip({},neutral);
  assert.ok(hip({tuck:1},neutral)[0]-hip({},braking)[0]>.15,'tuck and brake change the rider’s reach');
  assert.ok(hip({stand:1},neutral)[1]>seated[1] && hip({},landing)[1]<seated[1],'stand lifts the hips and landing flexes the legs');
  const worldQuery = {buildingAt:()=>null,cityWallAt:()=>false,rideElevation:()=>0,terrainMeshHeight:()=>0};
  const ride = {worldQuery,phase:'free',moved:true,rider:{vehicle:'trail',position:[0,0,0],speed:12,heading:0}};
  const first = (pose,reduced=false) => rideCamera(ride,1.5,null,.5,'first',reduced,true,pose);
  assert.ok(first(landing).eye[1]<first(neutral).eye[1] && first(landing).right[1]===0,'eyes absorb landings without rolling');
  assert.equal(first(landing).eye[0],first(braking).eye[0],'suspension never pushes the camera through the bars');
  assert.ok(first(braking).eye[1]<first(neutral).eye[1],'the eye follows brake dive');
  assert.deepEqual(first(landing,true).eye,first(neutral).eye,'reduced motion suppresses head travel');
  const clip = createRideClip();
  for (const v of [braking,landing]) {
    assert.ok(clip.due(.2,12));
    clip.push({...v,...ride.rider,lean:0,stand:0,tuck:0,pedalPhase:0,sceneTime:0,trafficTime:0});
  }
  const halfway = clip.sample(.1);
  near([halfway.frontTravel,halfway.rearTravel,halfway.brakePitch],[.022,.001,.0175],'replay blends signed strokes and brake pitch');
  assert.equal('weightShift' in halfway,false);
}
verifySuspension();

function verifySideTracking() {
  assert.deepEqual(Object.keys(cameraViews),['third','first','second','side']);
  assert.equal(knownCameraView('side'),'side');
  assert.equal(knownCameraView('unknown'),'third');
  let wall = Infinity, tree = Infinity, bank = Infinity;
  const worldQuery = {
    buildingAt: (_x,z) => z >= wall, cityWallAt: () => false, rideElevation: () => 0,
    terrainMeshHeight: (_x,z) => z >= bank ? 6 : 0,
    treeBlocks: (_x,z,r) => Math.abs(z-tree) < r,
  };
  const rider = {vehicle:'bike', heading:0, position:[0,0,0], speed:0};
  const race = {worldQuery,phase:'free',moved:false,rider};
  const aspect = 16/9;
  const side = (prior,ratio=aspect,reduce=false) => rideCamera(race,ratio,prior,1/60,'side',reduce,true);
  const opening = rideCamera(race,aspect,null,1/60,'third',false);
  const start = side();
  assert.ok(opening.postcard && !start.postcard);
  assert.deepEqual(start.vp,opening.vp,'Landscape tracking opens on the dam postcard composition');
  rider.speed = 15;
  race.moved = true;
  assert.ok(!rideCamera(race,aspect,null,1/60,'third',false).postcard);
  assert.deepEqual(side(null,aspect,true).vp,start.vp,'Reduced motion removes the speed lead');
  const moving = side();
  assert.ok(moving.target[0]>start.target[0] && moving.right[0]>.96);
  assert.deepEqual(moving.tangent,start.tangent);
  function framed(view) {
    assert.equal(view.right[1],0);
    const points = [[-1,0,0],[1,0,0],[.18,2,0]].map(p=>transform(view.vp,p));
    assert.ok(points.every(([x,y,z,w])=>w>0 && Math.max(Math.abs(x),Math.abs(y),Math.abs(z))<w),'Rider and both wheels in frame');
    assert.ok(points[0][0]/points[0][3] < points[1][0]/points[1][3],'Rider faces screen right');
  }
  for(const ratio of [aspect,390/844]){
    framed(side(null,ratio));
    wall = 2;
    const inside = side(null,ratio);
    assert.ok(inside.eye[2]>0 && inside.eye[2]<wall);
    framed(inside);
    wall = Infinity;
    const easing = side(inside,ratio);
    assert.ok(easing.eye[2]>inside.eye[2] && easing.eye[2]<moving.eye[2]);
    tree = 4;
    assert.ok(side(null,ratio).eye[2]<tree);
    tree = Infinity;
    bank = 6;
    assert.ok(side(null,ratio).eye[2]<bank);
    bank = Infinity;
  }
  rider.heading = Math.PI - .07;
  const left = side();
  rider.heading = -Math.PI + .07;
  const right = side(left);
  assert.ok(right.eye[2]<0 && Math.abs(right.eye[0]-left.eye[0])<.3,'Yaw takes the short path across ±π');
  rider.heading = 0;
  rider.position = [42,6,7];
  race.phase = 'race';
  assert.deepEqual(side().eye,moving.eye.map((v,i)=>v+rider.position[i]),'Race follows translation without lag');

  // A thin trunk appears on the ray only briefly. The camera must have
  // started shortening its arm before it gets there, even at riding speed.
  let trunkTests = 0;
  race.worldQuery = {...worldQuery,treeBlocks(x,z,margin) {
    trunkTests++;
    return Math.abs(x-9)<margin && Math.abs(z-5)<margin;
  }};
  rider.position = [0,0,0];
  rideCamera(race,aspect,null,1/30,'third',false);
  assert.equal(trunkTests,0,'The standard chase view does not run the side sweep');
  let previous = null;
  for(let x=0;x<=22;x+=.5){
    rider.position = [x,0,0];
    const current = rideCamera(race,aspect,previous,1/30,'side',false);
    if(previous)assert.ok(previous.sideArm-current.sideArm<.08,'Approach a roadside trunk smoothly');
    if(x===5)assert.ok(current.sideArm<.9,'Start moving in before reaching the trunk');
    if(x===7.5)assert.ok(current.eye[2]<5,'The cyclist stays in front of the trunk');
    previous = current;
  }
  assert.ok(previous.sideArm>.88,'Return to the full side shot after the tree');
}
verifySideTracking();
assert.ok(tireEffectRates({ ...telemetry, surfaceKind: 'gravel' }, false).particleRate > 0);
assert.equal(tireEffectRates({ ...telemetry, surfaceKind: 'paved' }, false).particleRate, 0);
assert.ok(tireEffectRates({ ...telemetry, surfaceKind: 'paved', inPuddle: true }, false).particleRate > 0);
assert.ok(tireEffectRates({ ...telemetry, brake: .9, brakeDeceleration: 5 }, true).markStrength > 0);
assert.equal(tireEffectRates({ ...telemetry, slip: .9, hazard: 'water' }, true).markStrength, 0);
const query = { rideElevation: () => 0, flyoverAt: () => 4, surfaceKindAt: () => 'paved' };
assert.equal(tireContactPoint({ root: placement([0, 4, 0]), query, event: {} }, [.65, 0]).point[1], 4 + tirePresentation.markLift);
assert.ok(tireContactPoint({ root: identity(), query, event: {} }, [.65, 0]).point[1] < .1);

function installProbe() {
  const stats = globalThis.presentationStats = {
    feedback: 0, particles: 0, tracks: 0, lenses: 0, streetPasses: 0, closestLightCount: 0, errors: [], riderSample: null,
    controlDraws: 0, controlPass: false, cameraTangent: null, puddleDraws: 0, lastRipples: null,
  };
  addEventListener('error', event => stats.errors.push(event.message));
  addEventListener('unhandledrejection', event => stats.errors.push(String(event.reason)));
  const proto = WebGL2RenderingContext.prototype;
  const flush = proto.flush;
  stats.presented = 0;
  proto.flush = function() {
    if (this.canvas.id === 'world') stats.presented++;
    return flush.call(this);
  };
  const types = new WeakMap(), streetCounts = new WeakSet(), programs = new WeakMap(), modelMatrices = new WeakSet();
  const tangents = new WeakSet(), rippleUniforms = new WeakSet();
  const { getUniformLocation, getUniformBlockIndex, uniform1f, uniform1i, uniform2fv, uniformMatrix4fv, useProgram, beginTransformFeedback, drawArraysInstanced, drawElements } = proto;
  proto.getUniformLocation = function (program, name) {
    const location = getUniformLocation.call(this, program, name);
    if (name === 'uFill') types.set(program, 'particles');
    if (name === 'uClock') types.set(program, 'tracks');
    if (name === 'uRipples') {
      types.set(program, 'puddle');
      if (location) rippleUniforms.add(location);
    }
    if (name === 'uStreetLightCount' && location) streetCounts.add(location);
    if (name === 'uModel' && location) modelMatrices.add(location);
    if (name === 'uTangent' && location) tangents.add(location);
    return location;
  };
  proto.uniform1f = function (location, value) {
    if (rippleUniforms.has(location)) stats.lastRipples = value;
    return uniform1f.call(this, location, value);
  };
  proto.uniform2fv = function (location, value, ...range) {
    if (tangents.has(location)) stats.cameraTangent = [...value];
    return uniform2fv.call(this, location, value, ...range);
  };
  proto.uniformMatrix4fv = function (location, transpose, matrix, ...range) {
    const sample = stats.riderSample;
    if (sample && modelMatrices.has(location) &&
        Math.abs(matrix[12] - sample.position[0]) < .0001 && Math.abs(matrix[13] - sample.position[1]) < .0001 &&
        Math.abs(matrix[14] - sample.position[2]) < .0001) {
      sample.draws++;
      sample.roll = Math.max(sample.roll, Math.abs(matrix[9]));
    }
    return uniformMatrix4fv.call(this, location, transpose, matrix, ...range);
  };
  proto.getUniformBlockIndex = function (program, name) {
    const result = getUniformBlockIndex.call(this, program, name);
    if (name === 'RidingLights' && result !== this.INVALID_INDEX && !getUniformLocation.call(this, program, 'uStreetLightCount')) {
      types.set(program, 'lenses');
    }
    return result;
  };
  proto.useProgram = function (program) {
    programs.set(this, program);
    return useProgram.call(this, program);
  };
  proto.uniform1i = function (location, count) {
    if (streetCounts.has(location)) {
      stats.streetPasses++;
      stats.closestLightCount = Math.max(stats.closestLightCount, count);
    }
    return uniform1i.call(this, location, count);
  };
  proto.beginTransformFeedback = function (primitive) {
    stats.feedback++;
    return beginTransformFeedback.call(this, primitive);
  };
  proto.drawArraysInstanced = function (mode, first, size, count) {
    const kind = types.get(programs.get(this));
    if (kind) stats[kind] += count;
    return drawArraysInstanced.call(this, mode, first, size, count);
  };
  const depthRange = proto.depthRange;
  proto.depthRange = function (near, far) {
    stats.controlPass = near === 0 && far === .025;
    if (stats.controlPass) stats.controlMeshes = [];
    return depthRange.call(this, near, far);
  };
  proto.drawElements = function (mode, count, type, offset) {
    if (stats.controlPass && count > 0) {
      stats.controlDraws++;
      stats.controlMeshes.push(count);
    }
    if (types.get(programs.get(this)) === 'puddle') stats.puddleDraws++;
    return drawElements.call(this, mode, count, type, offset);
  };
}

async function sampleBicycleStart() {
  const { race } = globalThis.__FORZERO__;
  const { rider } = race, stats = globalThis.presentationStats;
  const [x, y, z] = rider.position;
  const samples = [];
  race.rider = { ...rider, speed: 2, throttle: 1, stand: 1, tuck: 0, lean: 0,
    brakeDeceleration: 0, contactImpulse: 0, surfaceKind: 'paved' };
  race.advance = () => {};
  race.interpolatedRiderPose = () => race.rider;
  try {
    for (const [lean, pedalPhase] of [[0, Math.PI / 2], [0, -Math.PI / 2], [.2, 0]]) {
      Object.assign(race.rider, { lean, pedalPhase });
      const sample = stats.riderSample = { position: [x, y + .004, z], draws: 0, roll: 0 };
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      samples.push(sample);
    }
    return samples;
  } finally {
    stats.riderSample = null;
    race.rider = rider;
    delete race.advance;
    delete race.interpolatedRiderPose;
  }
}

async function sampleRiderView(vehicle) {
  const { race, ui, preferences } = globalThis.__FORZERO__;
  const stats = globalThis.presentationStats;
  const next = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  ui.vehiclePicker.value = vehicle;
  ui.vehiclePicker.dispatchEvent(new Event('change'));
  race.freeRide();
  preferences.cameraView = 'third';
  const start = { position: race.rider.position.slice(), heading:race.rider.heading };
  for (let i=0;i<72;i++) race.step({ right:true });
  const pivot = race.rider.footStep;
  await next();
  // Restore the original departure pose after exercising the pivot.
  race.freeRide();
  Object.assign(race.rider, start, { steering:0, yawRate:0, speed:0 });
  race.previousRiderPose = null;
  const before = stats.controlDraws;
  ui.cameraToggle.click();
  for (let i=0;i<75;i++) race.step({gas:true,sprint:true});
  await next();
  const draws = stats.controlDraws - before;
  race.advance = () => {};
  const beforeImpact = stats.controlDraws;
  try {
    Object.assign(race.rider, {speed:0, crashTime:.4, contactImpulse:1});
    await next();
    if (stats.controlDraws <= beforeImpact) throw Error(vehicle + ' lost first-person controls on impact');
  } finally {
    Object.assign(race.rider, {crashTime:0, contactImpulse:0});
    delete race.advance;
  }
  return { draws, active: stats.controlPass, vehicle:race.rider.vehicle,
    pivot, errors: stats.errors, skill:race.rider.skill, hint:ui.sprintKeys.textContent, view:ui.cameraModeTag.textContent };
}

async function swapRiderHands(proposal) {
  const { ui } = globalThis.__FORZERO__;
  if (proposal) {
    ui.riderSkinImport.value = JSON.stringify(proposal);
    ui.riderSkinImportButton.click();
    globalThis.document.getElementById('riderSkinApply').click();
  } else {
    ui.riderSkin.value = 'default';
    ui.riderSkin.dispatchEvent(new Event('change'));
  }
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return { skin: ui.riderSkin.value, meshes: globalThis.presentationStats.controlMeshes };
}

async function sampleRaceCameras() {
  const f = globalThis.__FORZERO__, { race, ui, preferences } = f;
  const savedMode = ui.raceMode.value, savedView = preferences.cameraView;
  ui.raceMode.value = 'team';
  ui.raceMode.dispatchEvent(new Event('change'));
  ui.startTrial.click();
  const lineup = [race.rider, ...race.rivals.map(actor => actor.pose)].map(({ position: [x, , z] }) => [x, z]);
  const startingPhase = race.phase;
  while (race.phase === 'count') race.step({});
  race.advance = () => {};
  const stats = globalThis.presentationStats, lenses = {};
  try {
    for (const view of ['first', 'second', 'side', 'third']) {
      preferences.cameraView = view;
      f.cameraRevision++;
      lenses[view] = [];
      for (const speed of [0, 12, 18]) {
        Object.assign(race.rider, { speed, sprinting: speed === 18, drafting: speed === 18 });
        stats.cameraTangent = null;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        lenses[view].push(stats.cameraTangent);
      }
    }
    return { lineup, startingPhase, lenses };
  } finally {
    delete race.advance;
    race.freeRide();
    ui.raceMode.value = savedMode;
    ui.raceMode.dispatchEvent(new Event('change'));
    preferences.cameraView = savedView;
    f.cameraRevision++;
  }
}

async function sample(mode, frames) {
  const f = globalThis.__FORZERO__, { race } = f;
  const advance = race.advance;
  const before = { ...globalThis.presentationStats };
  const lampMode = mode === 'night' || mode === 'sunset';
  if (lampMode) globalThis.presentationStats.closestLightCount = 0;
  f.preferences.weather = lampMode || mode === 'rain' ? mode : 'day';
  f.setActiveWeather(f.preferences.weather);
  f.cameraRevision++;
  let start = lampMode ? 4 : 1395;
  if (mode === 'gravel') {
    const surfaceAt = distance => race.worldQuery.courseSurfaceKind(race.event, f.courseFrame(race.event.path, distance).p);
    start = 0;
    while (start < race.event.path.length - 10 && (surfaceAt(start) !== 'gravel' || surfaceAt(start + 10) !== 'gravel')) start += 2;
    if (start >= race.event.path.length - 10) throw Error('The climb fixture must have a continuous gravel section');
  }
  let step = 0;
  race.advance = function () {
    const distance = lampMode ? start : start + step++ * .255;
    const point = f.courseFrame(race.event.path, distance);
    const rider = race.rider;
    rider.position = f.courseGround(race.event, point.p);
    rider.heading = Math.atan2(point.f[2], point.f[0]);
    rider.speed = lampMode ? 0 : 13.8;
    rider.travel = distance;
    const result = advance.call(this, 1 / 60, { gas: false, brake: mode === 'rain', steering: 0 });
    if (mode === 'rain') {
      rider.slip = .41;
      rider.brake = 1;
      rider.brakeDeceleration = 5.5;
    }
    return result;
  };
  try {
    // Count complete submissions so that 30 and 60 Hz exercise the same number
    // of water, lighting and particle passes on high-refresh displays.
    await new Promise(resolve => {
      function next() {
        if (globalThis.presentationStats.presented - before.presented < frames) requestAnimationFrame(next);
        else resolve();
      }
      requestAnimationFrame(next);
    });
    const stats = globalThis.presentationStats;
    return {
      feedback: stats.feedback - before.feedback, particles: stats.particles - before.particles,
      tracks: stats.tracks - before.tracks, lenses: stats.lenses - before.lenses,
      streetPasses: stats.streetPasses - before.streetPasses, closestLightCount: stats.closestLightCount,
      puddleDraws: stats.puddleDraws - before.puddleDraws, lastRipples: stats.lastRipples,
      errors: stats.errors, glError: f.canvas.getContext('webgl2').getError(),
    };
  } finally {
    delete race.advance;
  }
}

const buildDir = resolve(process.env.FORZERO_BUILD_DIR ?? 'dist-v2');
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const { mobile } = readBuildManifest(buildDir, pkg);
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6);
if (out) await mkdir(out, { recursive: true });
const { rpc, close } = await openTestBrowser({ hardwarePreferred: process.argv.includes('--hardware') });
try {
  for (const entry of [
    { layout: 'desktop', file: resolve(buildDir, 'desktop/index.html'), width: 1280, height: 720, mobile: false },
    { layout: 'mobile', file: resolve(buildDir, mobile.file), width: 390, height: 844, mobile: true },
  ]) {
    const { targetId } = await rpc('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await rpc('Target.attachToTarget', { targetId, flatten: true });
    const call = (method, params = {}) => rpc(method, params, sessionId);
    const evaluate = async expression => {
      const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    };
    const waitFor = async (expression, label) => {
      const until = Date.now() + 35_000;
      while (!await evaluate(expression)) {
        assert.ok(Date.now() < until, label + ' timed out');
        await delay(60);
      }
    };
    await call('Page.enable');
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await call('Page.addScriptToEvaluateOnNewDocument', { source: '(' + installProbe.toString() + ')()' });
    if (entry.mobile) await call('Emulation.setTouchEmulationEnabled', {enabled:true, maxTouchPoints:5});
    await call('Emulation.setDeviceMetricsOverride', {
      width: entry.width, height: entry.height, mobile: entry.mobile, deviceScaleFactor: entry.mobile ? 2 : 1,
    });
    await rpc('Target.activateTarget', { targetId });
    await call('Page.navigate', { url: pathToFileURL(entry.file).href });
    await waitFor('globalThis.__FORZERO__?.ready', entry.layout + ' startup');
    await evaluate(`(() => {
      const f = __FORZERO__;
      Object.assign(f.preferences, { resolution: 'fast', aa: 'fxaa', sound: false, collision: false, cameraView: 'third' });
      f.race.freeRide();
    })()`);
    const [firstPedal, secondPedal, corner] = await evaluate('(' + sampleBicycleStart.toString() + ')()');
    assert.ok([firstPedal, secondPedal, corner].every(sample => sample.draws > 0), entry.layout + ' bicycle frame draws');
    assert.ok(Math.max(firstPedal.roll, secondPedal.roll) < .0001,
      entry.layout + ' straight starts must have no pedal-driven roll ' + JSON.stringify([firstPedal, secondPedal]));
    assert.ok(Math.abs(corner.roll - Math.sin(.2)) < .0001, entry.layout + ' lean when turning');
    for (const kind of ['ebike','chair','trail','bike']) {
      const view = await evaluate('(' + sampleRiderView.toString() + ')(' + JSON.stringify(kind) + ')');
      assert.deepEqual(view.errors, []);
      assert.equal(view.vehicle, kind);
      assert.equal(view.view,'1P');
      assert.ok(view.draws >= 6 && !view.active, entry.layout + ' 3D first-person controls ' + JSON.stringify(view));
      if (kind !== 'chair') assert.ok(view.pivot > 0);
      if (kind === 'ebike') {
        assert.notEqual(view.skill,'超频');
        assert.ok(!view.hint.includes('超频'));
      }
      if (out) {
        const { data } = await call('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(out, entry.layout + '-first-' + kind + '.png'), Buffer.from(data,'base64'));
      }
    }
    const defaultMeshes = await evaluate('globalThis.presentationStats.controlMeshes');
    const { medium } = JSON.parse(await readFile(new URL('./fixtures/rider-skin-quarry-models.json',import.meta.url),'utf8'));
    const selected = await evaluate('(' + swapRiderHands.toString() + ')(' + JSON.stringify(medium) + ')');
    assert.equal(selected.skin, medium.spec.id);
    assert.notDeepEqual(selected.meshes, defaultMeshes, entry.layout+' skin replaces first-person hand geometry');
    if (out) {
      const { data } = await call('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(out, entry.layout + '-first-custom.png'), Buffer.from(data,'base64'));
    }
    const restored = await evaluate('(' + swapRiderHands.toString() + ')()');
    assert.equal(restored.skin,'default');
    assert.deepEqual(restored.meshes,defaultMeshes,entry.layout+' restores the original hands without reloading');
    await evaluate('__FORZERO__.ui.cameraToggle.click(); __FORZERO__.ui.cameraToggle.click(); __FORZERO__.race.freeRide()');
    assert.deepEqual(await evaluate('[__FORZERO__.preferences.cameraView,__FORZERO__.ui.cameraModeTag.textContent]'),['side','SIDE']);
    await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
    if (out) {
      const { data } = await call('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(out, entry.layout + '-side.png'), Buffer.from(data,'base64'));
    }
    await evaluate('__FORZERO__.ui.cameraToggle.click()');
    assert.equal(await evaluate('__FORZERO__.preferences.cameraView'),'third');
    const { lineup, startingPhase, lenses } = await evaluate('(' + sampleRaceCameras.toString() + ')()');
    assert.equal(startingPhase, 'count');
    assert.equal(lineup.length, 4);
    for (const [i, [x, z]] of lineup.entries()) for (const [otherX, otherZ] of lineup.slice(i + 1)) {
      assert.ok(Math.hypot(x - otherX, z - otherZ) >= 1.45, entry.layout + ' four-rider launch spacing');
    }
    for (const [view, [stopped, riding, boosting]] of Object.entries(lenses)) {
      assert.ok(stopped?.length === 2 && stopped.every(value => Number.isFinite(value) && value > 0));
      assert.deepEqual(riding, stopped, entry.layout + ' stable ' + view + ' lens with speed');
      assert.deepEqual(boosting, stopped, entry.layout + ' stable ' + view + ' lens with sprint and wake');
    }
    await evaluate(`(() => {
      const f = __FORZERO__;
      f.arriveAtStation();
      f.ui.travel.click();
      f.ui.travelChoices.querySelector('[data-destination=shunde2]').click();
    })()`);
    await waitFor("__FORZERO__.activeCampus === 'shunde2' && !__FORZERO__.pendingCampus", entry.layout + ' travel');
    for (const mode of ['rain', 'coast', 'night', 'sunset', 'gravel']) {
      if (mode === 'gravel') await evaluate(`(() => {
        const picker = __FORZERO__.ui.coursePicker;
        picker.value = 'shunde2-climb';
        picker.dispatchEvent(new Event('change'));
      })()`);
      const result = await evaluate('(' + sample.toString() + ')(' + JSON.stringify(mode) + ', 26)');
      assert.equal(result.glError, 0, entry.layout + ' ' + mode);
      assert.deepEqual(result.errors, [], entry.layout + ' ' + mode);
      if (mode === 'rain') {
        assert.ok(result.feedback && result.particles && result.tracks, JSON.stringify(result));
        assert.ok(result.puddleDraws >= 20 && result.puddleDraws <= 30 && result.lastRipples === 1,
          entry.layout + ' rain draws single batched puddle mesh with ripples: ' + JSON.stringify(result));
      } else if (mode === 'night' || mode === 'sunset') {
        assert.equal(result.puddleDraws, 0, entry.layout + ' dry weather skips puddle pass');
      }
      if (mode === 'gravel') assert.ok(result.feedback && result.particles, JSON.stringify(result));
      if (mode === 'coast') assert.ok(result.tracks, 'Braking marks must remain after releasing the brake');
      if (mode === 'night' || mode === 'sunset') {
        assert.ok(result.lenses && result.streetPasses && result.closestLightCount >= 2, JSON.stringify(result));
      }
      if (out && mode !== 'coast') {
        const { data } = await call('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(out, entry.layout + '-' + mode + '.png'), Buffer.from(data, 'base64'));
      }
    }
    await evaluate("__FORZERO__.preferences.graphicsQuality = 'economy'");
    const econRain = await evaluate('(' + sample.toString() + ')("rain", 12)');
    assert.equal(econRain.glError, 0);
    assert.ok(econRain.puddleDraws >= 10 && econRain.lastRipples === 0,
      entry.layout + ' economy quality keeps puddle mesh and disables ripples: ' + JSON.stringify(econRain));
    await evaluate("__FORZERO__.preferences.graphicsQuality = 'standard'");
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    assert.equal(await evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches"), true);
    const reduced = await evaluate('(' + sample.toString() + ')("rain", 18)');
    assert.equal(reduced.glError, 0);
    assert.equal(reduced.feedback + reduced.particles, 0, 'Reduced motion must suppress moving wheel particles');
    await rpc('Target.closeTarget', { targetId });
    console.log(entry.layout + ' spaced AI start, fixed riding lenses, straight starts, cornering lean, particles, tracks, lamps and reduced motion passed.');
  }
} finally {
  await close();
}
