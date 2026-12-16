import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const captureFrom = process.argv.find(argument => argument.startsWith('--capture-from='))?.slice(15);
const sourceRevision = '031cf5e67e7337861dc9cef132e5f97cec796c70';
if (captureFrom) {
  const git = (...args) => execFileSync('git', args, { cwd: captureFrom, encoding: 'utf8' }).trim();
  assert.equal(git('rev-parse', 'HEAD'), sourceRevision, 'Capture the published v2.6.6 source');
  assert.equal(git('status', '--porcelain'), '', 'The v2.6.6 checkout must be clean');
}
const source = captureFrom ? pathToFileURL(path.resolve(captureFrom, 'src/')).href + '/' : new URL('../src/', import.meta.url);
const game = await import(new URL('test-exports.js', source));
const step = game.PHYSICS_STEP;
const neutral = game.neutralDrive;
const left = { ...neutral, left: true };
const right = { ...neutral, right: true };
const braking = { ...neutral, brake: true };
const vehicles = ['bike', 'ebike', 'chair', 'trail'];
const weatherIds = ['day', 'rain'];
const round = value => Math.round(value * 1e7) / 1e7;
const probeQueries = new Map();

function makeRig(vehicle, weather, grade = 0, parts = {}) {
  const campus = `ride-controls-probe-${grade}`;
  if (!probeQueries.has(grade)) {
    game.registerCampus(campus, {
      rideElevation: x => x * grade,
      riderGrade: () => grade,
      safeToRide: () => true,
      surfaceAt: () => true,
    });
    probeQueries.set(grade, game.createWorldQuery(campus));
  }
  const query = probeQueries.get(grade);
  const bike = game.buildBike(parts.tyres, parts.gears, parts.brakes, parts.frame, parts.sprint);
  const tuning = vehicle === 'bike' ? null : game.buildVehicleTuning(vehicle, parts);
  const rider = game.makeCyclist({ campus, spawn: [0, game.ROAD_Y, 0], heading: 0 }, bike, vehicle, tuning, query);
  return {
    rider,
    tick: input => game.moveCyclist(rider, input, step, false, null, null, [], query, { weather, collision: false }),
  };
}


async function verifyV7Dynamics() {
  const full = { ...neutral, gas: true, sprint: true };
  const run = (rig, input, steps) => { for (let i=0;i<steps;i++) rig.tick(input); };
  const stock = makeRig('ebike','day'), held = makeRig('ebike','day');
  for (let i=0;i<1200;i++) {
    stock.tick({...full,sprint:false});
    held.tick(full);
    assert.equal(held.rider.speed, stock.rider.speed);
    assert.equal(held.rider.skill,'');
    assert.equal(held.rider.skillForce,1);
    assert.equal(held.rider.skillLimit,1);
    assert.equal(held.rider.energy,1);
    assert.equal(held.rider.overheat,0);
  }
  assert.ok(Math.abs(held.rider.speed - 25/3.6) < 1e-9);
  for (const motor of ['standard','smooth','torque','capacitor']) {
    held.rider.tuning = game.buildVehicleTuning('ebike',{motor});
    held.tick(full);
    assert.equal(held.rider.skill,'超频');
    held.rider.tuning = game.buildVehicleTuning('ebike',{motor:'stock',thermal:'quickCooling'});
    held.tick(full);
    assert.equal(held.rider.skill,'');
    assert.equal(held.rider.skillLimit,1);
  }
  const cap = makeRig('ebike','day',0,{motor:'capacitor',thermal:'regenTuning'});
  run(cap,full,420);
  assert.ok(cap.rider.overheat > 0 && cap.rider.overclockLocked, 'An unlimited capacitor cannot bypass overheat');
  const compound = makeRig('ebike','rain',0,{motor:'rocket',tyres:'glue'});
  compound.rider.speed=10;
  run(compound,{...full,steering:1},120);
  assert.ok(compound.rider.slip > .1 && compound.rider.rearGrip < compound.rider.tuning.roadGrip);
  const slope = makeRig('ebike','day',-.16);
  run(slope,full,480);
  assert.ok(slope.rider.speed>25/3.6 && slope.rider.skillForce===1);
  for (const kind of vehicles) {
    const rig = makeRig(kind,'day');
    run(rig,right,20);
    assert.ok(rig.rider.steering > 0);
    if(kind === 'chair') {
      assert.ok(rig.rider.heading > .1);
      assert.equal(rig.rider.leftWheelSpeed,-rig.rider.rightWheelSpeed);
    } else assert.equal(rig.rider.heading,0);
    run(rig,right,110);
    assert.ok(Math.abs(rig.rider.heading)>.15);
    assert.equal(rig.rider.travel,0);
    const heavy = makeRig(kind,'day');
    heavy.rider.speed=10;
    heavy.tick(neutral);
    const load=heavy.rider.frontLoad;
    run(heavy,braking,20);
    assert.ok(heavy.rider.frontLoad>load);
  }
  const road='v7-wheels';
  game.registerCampus(road,{
    rideElevation:()=>0, riderGrade:()=>0, safeToRide:()=>true,
    surfaceKindAt:(_x,z)=>z>.15?'grass':'paved',
    detailAt:(x,_z,kind)=>kind==='paved' && x>0?'tiles':undefined,
  });
  const query=game.createWorldQuery(road);
  const rig=(kind,weather,advancedRide=false,custom=query)=>{
    const rider=game.makeCyclist({campus:road,spawn:[0,game.ROAD_Y,0],heading:0},game.stockBike,kind,null,custom);
    return {rider,tick:input=>game.moveCyclist(rider,input,step,false,null,null,[],custom,{weather,collision:false,advancedRide})};
  };
  const chair=rig('chair','rain');
  chair.rider.speed=4;
  chair.tick(neutral);
  assert.deepEqual(chair.rider.wheelMaterials,['road','mud','tiles','mud']);
  assert.ok(chair.rider.splitGrip>0 && chair.rider.yawRate>0);
  const slide=advanced=>{
    const track={...query,surfaceKindAt:()=>'gravel'};
    const moto=rig('trail','rain',advanced,track);
    moto.rider.speed=10;
    let peak=0;
    for (let i=0;i<120;i++) {
      moto.tick({...full,steering:.87});
      peak=Math.max(peak,Math.abs(moto.rider.lateralSpeed));
    }
    assert.ok(peak>1 && moto.rider.rearSlip>0);
    run(moto,neutral,120);
    assert.ok(Math.abs(moto.rider.lateralSpeed)<.1);
    return peak;
  };
  assert.ok(slide(true)>slide(false),'reduced assist permits more lateral velocity');
  const drop={...query,rideElevation:x=>x<0?5:0,cliffHazardAt:(x,_z,y)=>x>=0&&y>4,
    surfaceKindAt:()=>'paved'};
  const fly=rig('trail','day',false,drop);
  Object.assign(fly.rider,{speed:10,position:[-.1,5+game.ROAD_Y,0]});
  let flight=0;
  for(let tick=0;tick<240;tick++) {
    fly.tick(neutral);
    if(fly.rider.airtime)flight++;
  }
  assert.ok(flight>75 && fly.rider.position[0]>10 && fly.rider.position[1]<.2);
  assert.ok(!fly.rider.hazard && !fly.rider.dropOrigin && fly.rider.speed>0);
  const tricks=rig('trail','day',true,drop);
  Object.assign(tricks.rider,{speed:10,position:[-.1,5+game.ROAD_Y,0]});
  let yaw=0,pitch=0,failed=false;
  for(let i=0;i<240;i++) {
    tricks.tick(tricks.rider.airtime>0 ? {...full,steering:1} : neutral);
    yaw=Math.max(yaw,Math.abs(tricks.rider.airYaw ?? 0));
    pitch=Math.max(pitch,Math.abs(tricks.rider.airPitch ?? 0));
    failed ||= tricks.rider.crashTime>0;
  }
  assert.ok(yaw>1 && pitch>1 && failed,'Large rotations can spoil the landing');
  await verifyImpactAndFlight(rig,drop);
  await verifyBankedImpacts(rig,query);
  const boundary=rig('trail','day',false,{...drop,inBounds:x=>x<0});
  Object.assign(boundary.rider,{speed:10,position:[-.03,5+game.ROAD_Y,0]});
  boundary.tick(neutral);
  assert.equal(boundary.rider.hazard,'cliff');
  assert.ok(!boundary.rider.dropOrigin && boundary.rider.position[0]<0,'Outside the map is never a free-flight zone');
  const wall=rig('trail','day',false,{...drop,rideElevation:()=>0,cliffHazardAt:()=>false,safeToRide:x=>x<1});
  wall.rider.speed=18;
  run(wall,neutral,12);
  assert.ok(wall.rider.crashTime>0);
  run(wall,neutral,180);
  assert.equal(wall.rider.crashTime,0);
  assert.equal(wall.rider.speed,0);
  console.log('V7 stock controller, powered swap, coasting, pivot, load transfer, split contact, slide recovery, controlled flight and impact recovery passed.');
}
async function verifySelectableHandling() {
  const [{selectedRideMode}, {createRideEnvironment}, {capturePhysicsStep}, {createRideSimulation}, {createDriveInput}] = await Promise.all([
    import('../src/data/ride-controls.js'), import('../src/world/ride-environment.js'),
    import('../src/ride/live-physics-context.js'), import('../src/simulation/ride.js'), import('../src/ui/drive-input.js'),
  ]);
  const campus = 'v8-handling';
  game.registerCampus(campus,{rideElevation:()=>0, riderGrade:()=>0, safeToRide:()=>true, surfaceKindAt:()=>'paved'});
  const query = game.createWorldQuery(campus);
  const event = {campus,id:'handling',spawn:[0,game.ROAD_Y,0],heading:0};
  assert.equal(selectedRideMode({advancedRide:true}),'advanced');
  assert.equal(selectedRideMode({advancedRide:true,rideMode:'standard'}),'standard');
  const controls = createDriveInput(null,{enabled:()=>true,touchSize:()=>100});
  const key = code => ({code,timeStamp:performance.now()});
  for (const code of ['KeyQ','KeyZ','KeyI','KeyK']) assert.equal(controls.hasKey(code),false);
  controls.press(key('KeyW'));
  controls.press(key('KeyA'));
  controls.press(key('ShiftLeft'));
  assert.ok(controls.current().gas && controls.current().sprint && controls.at(performance.now()+250).steering<0);
  controls.release(key('ShiftLeft'));
  assert.ok(!controls.current().sprint && controls.current().gas && controls.at(performance.now()+250).steering<0);
  controls.release(key('KeyA'));
  controls.press(key('KeyD'));
  assert.ok(controls.current().gas && controls.at(performance.now()+250).steering>0);
  controls.clear();
  assert.ok(!controls.current().gas && !controls.current().sprint && controls.current().steering===0);
  assert.equal('weightShift' in controls.current(),false);

  const modes=['standard','advanced','pro'];
  const environment = (rideMode, rule, weather='rain') =>
    createRideEnvironment(event,{rideMode,weather,traffic:'off'},rule?{rideModeRule:rule,weather,traffic:'off'}:null,null,{});
  for (const mode of modes) for (const rule of [null,'free',...modes]) {
    const frozen = environment(mode, rule);
    assert.ok(Object.isFrozen(frozen));
    assert.equal(frozen.rideMode,rule && rule!=='free' ? rule : mode);
    assert.equal(capturePhysicsStep(frozen,{phase:'race'}).rideMode,frozen.rideMode);
  }
  const make = (mode, vehicle='trail', weather='rain', parts={}) => {
    const simulation = createRideSimulation({world:{query,actors:[]},event,vehicle,parts,environment:environment(mode,null,weather)});
    simulation.rider.speed=10;
    return simulation;
  };
  const controlsFor = tick => tick<70 ? {gas:true, steering:.60}
    : tick<99 ? {brake:true, steering:.68, brakePressure:.88} : tick<126 ? {steering:-.48} : {};
  const comparison=[];
  for(const vehicle of vehicles) {
    const simultaneous = modes.map(mode=>make(mode,vehicle));
    const pending = [...simultaneous];
    const separate = modes.map(mode=>make(mode,vehicle));
    for (const simulation of separate) for (let tick=0;tick<360;tick++) simulation.step(controlsFor(tick));
    for (let tick=0;tick<360;tick++) {
      for (const simulation of pending.reverse()) simulation.step(controlsFor(tick));
    }
    for (const [i,sim] of simultaneous.entries()) {
      assert.deepEqual(sim.rider,separate[i].rider);
      assert.ok(sim.rider.position.every(Number.isFinite) && Math.abs(sim.rider.lateralSpeed)<.05);
    }
    const pro = simultaneous[2];
    const live = game.makeCyclist(event,game.stockBike,vehicle,vehicle==='bike'?null:game.buildVehicleTuning(vehicle,{}),query);
    live.speed=10;
    for (let tick=0;tick<360;tick++) game.moveCyclist(live,controlsFor(tick),step,false,null,tick*step,[],query,pro.environment);
    assert.deepEqual(live,pro.rider,vehicle+' live and standalone professional handling must agree');
    for (const mode of modes) {
      const braking = make(mode,vehicle), coasting = make(mode,vehicle);
      braking.advance(.25,{brake:true});
      coasting.advance(.25,{});
      assert.ok(braking.rider.frontLoad > coasting.rider.frontLoad,vehicle+' brakes load the front axle in '+mode);
      assert.ok(braking.rider.suspension.front.travel > coasting.rider.suspension.front.travel &&
        braking.rider.suspension.rear.travel < coasting.rider.suspension.rear.travel,vehicle+' independent strokes in '+mode);
      assert.equal('weightShift' in braking.rider.suspension,false);
    }
    const hard = make('pro',vehicle), light = make('pro',vehicle);
    hard.rider.speed=light.rider.speed=14;
    hard.advance(.4,{brake:true, steering:1});
    light.advance(.4,{brake:true, brakePressure:.25, steering:1});
    assert.ok(hard.rider.speed < light.rider.speed && hard.rider.frontGrip < light.rider.frontGrip);
    assert.ok(hard.rider.brakeLock > light.rider.brakeLock && hard.rider.suspension.front.brakeUse > 0);
    comparison.push(hard.rider.speed);
    const dry = make('pro',vehicle,'day');
    dry.rider.speed=14;
    dry.advance(.4,{brake:true,steering:1});
    assert.ok(hard.rider.speed > dry.rider.speed,vehicle+' needs more stopping room when wet');
    assert.notDeepEqual(simultaneous[0].rider.position,simultaneous[1].rider.position);
    assert.notDeepEqual(simultaneous[1].rider.position,simultaneous[2].rider.position);
  }
  assert.equal(new Set(comparison).size,vehicles.length);
  const soft=make('pro','trail','day',{suspension:'soft'}), stiff=make('pro','trail','day',{suspension:'stiff'});
  soft.advance(.35,braking); stiff.advance(.35,braking);
  assert.ok(soft.rider.suspension.front.travel>stiff.rider.suspension.front.travel,'fork compression responds to spring selection');
  console.log('Handling v8: frozen solo and room choices, automatic load transfer, tyre saturation, wet brakes, spring rates and interleaved four-vehicle parity passed.');
}
async function verifyRideRewind() {
  const {createRideRewind} = await import('../src/race/ride-rewind.js');
  const prior = game.getPreferences();
  const campus = game.getActiveCampus();
  try {
    game.setActiveCampus('shunde');
    game.buildRidingScene('shunde');
    game.setPreferences({...prior, weather:'rain', collision:true, traffic:'off', rideMode:'pro'});
    const event = game.coursesByCampus.shunde[0];
    const trial = new game.TimeTrial(event);
    let available = true;
    const buffer = createRideRewind(trial,()=>available);
    const move = (frames, input) => {
      for (let tick=0; tick<frames; tick++) {
        trial.step(input);
        buffer.record();
      }
    };
    assert.equal(buffer.restore(),false);
    move(240,{gas:true});
    const checkpoint = structuredClone(trial.rider), firstClock = trial.freeClock;
    move(600,{brake:true,steering:-.4});
    const after = structuredClone(trial.rider);
    assert.equal(buffer.restore(), true);
    assert.deepEqual(trial.rider, checkpoint);
    assert.equal(trial.freeClock,firstClock);
    assert.equal(trial.rider.terrainContact.position,trial.rider.position);
    assert.equal(buffer.restore(),false,'The abandoned branch must not be reachable twice');
    move(600,{brake:true,steering:-.4});
    assert.deepEqual(trial.rider, after);
    available = false;
    assert.equal(buffer.restore(),false);
    buffer.record();
    available = true;
    assert.equal(buffer.available,false);
    move(160,{gas:true});
    assert.ok(buffer.available);
    trial.setVehicle('trail');
    assert.equal(buffer.restore(),false,'A different vehicle cannot inherit a rewind');
    trial.setVehicle('bike');
    trial.start();
    while(trial.phase==='count') trial.step(neutral);
    move(180,neutral);
    assert.equal(trial.rideEnvironment.rideMode,'pro');
    assert.equal(buffer.restore(),false,'An official ride must never rewind');
    trial.freeRide();
    trial.startPractice(0,1);
    while(trial.phase==='count') trial.step(neutral);
    move(240,{gas:true});
    const state = () => [trial.elapsed,trial.nextGate,trial.routeAnchor,trial.splits.slice(),trial.frames.length,trial.trafficElapsed];
    const practice = state();
    move(600,braking);
    assert.equal(buffer.restore(),true);
    assert.deepEqual(state(),practice);
    const result = trial.finishAt(2500);
    assert.equal(result.facts.personalEligible,false);
    assert.equal(trial.practiceBest.size,0,'A rewound practice cannot claim a sector record');
    trial.startPractice(0,1);
    assert.equal(trial.rewoundPractice,false);
    assert.equal(buffer.restore(),false);
    trial.freeRide();
    console.log('Rewind: five-second branch, exact physical resimulation, activity and vehicle isolation, practice clock, score and retry passed.');
  } finally {
    game.setPreferences(prior);
    game.setActiveCampus(campus);
  }
}
if (!captureFrom) {
  await verifyV7Dynamics();
  await verifySelectableHandling();
  await verifyRideRewind();
}

async function verifyBankedImpacts(rig, query) {
  const { recoverImpact, clearMotion } = await import('../src/ride/dynamics.js');
  const track = { ...query, surfaceKindAt:()=>'paved', detailAt:()=>undefined, safeToRide:x=>x<5 };
  const bank = rider => rider.vehicle==='chair' ? rider.chairRoll : rider.lean;
  for (const vehicle of vehicles) for (const side of [-1,1]) for (const after of [side,0,-side]) {
    const { rider, tick } = rig(vehicle,'day',false,track);
    rider.speed=18;
    let before=0;
    for (let n=0;n<72 && !rider.crashTime;n++) {
      before=bank(rider);
      tick({ gas:true, steering:side*.85 });
    }
    const start=bank(rider), heading=rider.heading;
    assert.ok(rider.crashTime>0 && before*side>.08, vehicle+' enters impact banked');
    assert.ok(Math.abs(start-before)<.015, vehicle+' retains its bank at contact');
    for (let n=1;n<=60;n++) {
      const prior=bank(rider);
      tick({ gas:true, steering:after });
      const now=bank(rider);
      assert.ok(now*side>=0 && Math.abs(now)<=Math.abs(prior) && Math.abs(now-prior)<.045,
        vehicle+' unwinds progressively without snapping or bouncing');
      assert.ok(Math.abs(rider.heading-heading)<1e-8 && rider.speed===0, 'a stopped chassis must not pivot during recovery');
      if(n===12) assert.ok(Math.abs(now)>.25*Math.abs(start) && Math.abs(now)<.65*Math.abs(start));
    }
    assert.ok(Math.abs(bank(rider))<.02 && !rider.crashTime);
    assert.ok(Math.abs(rider.steering-after)<.01, 'steering tracks held, released and reversed inputs');
    clearMotion(rider);
    assert.equal(bank(rider),0);
  }
  // Keep a full-speed approach from rest. The last turn is almost normal
  // to the wall even though the motorcycle is still banked at 35 degrees.
  for (const side of [-1,1]) {
    const { rider, tick } = rig('trail','day',false,{ ...track, safeToRide:x=>x<19.37 });
    rider.heading=-side*.37429;
    for(let i=0;i<240;i++) tick({gas:true});
    for(let i=0;i<72;i++) tick({gas:true,steering:side});
    const before=rider.lean;
    assert.ok(!rider.crashTime && side*before>.60);
    tick({gas:true,steering:side});
    assert.ok(rider.crashTime>0 && Math.abs(rider.lean-before)<.005);
    for(let i=0;i<60;i++) tick({gas:true,steering:side});
    assert.ok(Math.abs(rider.lean)<.02 && rider.steering*side>.99);

    const rolling=rig('trail','day',false,track);
    Object.assign(rolling.rider,{speed:10,steering:side,lean:.28*side});
    recoverImpact(rolling.rider,.6);
    assert.equal(rolling.rider.lean,.28*side);
    let early=0;
    for(let i=1;i<=60;i++) {
      rolling.tick({steering:side});
      if (i===6) early=rolling.rider.yawRate*side;
      if (i===36) assert.ok(early>0 && early<.1 && rolling.rider.yawRate*side>.5);
    }
    assert.ok(rolling.rider.heading*side>.1 && rolling.rider.speed>0 && !rolling.rider.crashTime);
  }
}

async function verifyImpactAndFlight(rig, drop) {
  const { rideTransform } = await import('../src/render/rider-view.js');
  const { createRideFeedback, rideAudioTargets } = await import('../src/ride/ride-feedback.js');
  const { clearMotion } = await import('../src/ride/dynamics.js');
  const wall = { ...drop, rideElevation:()=>0, cliffHazardAt:()=>false, safeToRide:x=>x<1 };
  const ledge = { ...wall, rideElevation:x=>x<1?0:1, safeToRide:()=>true };
  for (const vehicle of vehicles) {
    for (const obstacle of [wall, ledge]) {
      const { rider, tick } = rig(vehicle, 'day', false, obstacle);
      rider.speed = 18;
      const feedback = createRideFeedback();
      for (let i=0; i<20 && !rider.crashTime; i++) tick(neutral);
      assert.ok(rider.crashTime>0 && rider.crashTime<=.5, vehicle+' hard contact');
      assert.equal(rider.speed, 0);
      assert.ok(rideAudioTargets(rider).thump>0);
      assert.equal(feedback(rider,0,step,true).vibration, 0);
      let peak=0, ticks=0;
      while (rider.crashTime && ticks<61) {
        const motion = feedback(rider,0,step,false);
        peak=Math.max(peak,Math.abs(motion.vibration));
        const root = rideTransform(rider,rider.position,rider.heading,rider.lean,0,motion,false);
        assert.ok(root[5]>.99 && Math.abs(root[9])<.01, vehicle+' stays upright throughout recovery');
        assert.equal(rider.heading,0);
        tick(braking);
        ticks++;
      }
      assert.ok(ticks<=60 && peak>0 && peak<.01, vehicle+' mild vibration and quick recovery');
      for(let i=0;i<48;i++) tick(braking);
      assert.equal(rider.speed,0, 'continuous braking after contact must not reverse');
      tick(neutral);
      for(let i=0;i<48;i++) tick(braking);
      assert.ok(rider.speed<0, 'release and reapply still reverses');
    }
  }

  const jump = (advanced, controls, height=5) => {
    const { rider, tick } = rig('trail','day',advanced,{...drop,rideElevation:x=>x<0?height:0});
    Object.assign(rider,{speed:18,position:[-.1,height+game.ROAD_Y,0]});
    let yaw=0,pitch=0,air=0;
    for(let i=0;i<480;i++) {
      tick(controls(air));
      if (rider.airtime) {
        air++;
        yaw=Math.max(yaw,Math.abs(rider.airYaw));
        pitch=Math.max(pitch,Math.abs(rider.airPitch));
      } else if (air) break;
    }
    assert.ok(air>75 && !rider.airtime && !rider.heldTurn && !rider.heldGas && !rider.heldBrake);
    return {rider, yaw, pitch, tick};
  };
  for (const advanced of [false,true]) {
    for (const pressed of [{gas:true}, {brake:true}, {gas:true, steering:-1}, {brake:true, steering:1}]) {
      const {rider,yaw,pitch}=jump(advanced,()=>pressed,18);
      assert.ok(pitch>0 && pitch<.2 && yaw<.12 && !rider.crashTime && rider.speed>0,
        'held take-off controls stay bounded, even over a long drop');
    }
    const turn=jump(advanced,air=>({gas:true,steering:air>2?1:0}));
    assert.ok(turn.yaw>1 && turn.pitch<.2 && turn.rider.crashTime>0);
    assert.ok(Math.abs(turn.rider.heading)<.1 && turn.rider.speed>0, 'missed turn keeps forward momentum');
    for(let i=0;i<60;i++) turn.tick({gas:true});
    assert.ok(!turn.rider.crashTime && turn.rider.speed>0);
    const flip=jump(advanced,air=>({gas:air<2||air>7, steering:Math.min(1,.15+air*.05)}));
    assert.ok(flip.pitch>1 && flip.yaw<.12 && flip.rider.crashTime>0, 'only the re-pressed axis unlocks');
    const spin=jump(advanced, air=>({steering:air<5?-1:1}),18);
    assert.ok(spin.yaw>3 && spin.pitch===0, 'an intentional reversal can still rotate through pi');
    const reset=jump(advanced,()=>({gas:true})).rider;
    Object.assign(reset,{heldGas:true,heldBrake:true,heldTurn:1,airPitch:1,airYaw:2,airtime:1});
    clearMotion(reset);
    assert.ok(!reset.heldGas && !reset.heldBrake && !reset.heldTurn && !reset.airPitch && !reset.airYaw && !reset.airtime);
  }
}

function checkHeldTrail() {
  for (const traction of ['stock','quickEngage','longDrive']) {
    const rig = makeRig('trail','day',0,{traction}), plain = makeRig('trail','day',0,{traction});
    const gas = {...neutral, gas:true}, held = {...gas,sprint:true};
    let starts = 0, exit = 0;
    for (let i = 0; i < Math.round(30/step); ++i) {
      const prior = rig.rider.skill;
      rig.tick(held);
      plain.tick(gas);
      if (!prior && rig.rider.skill) starts++;
      if (!exit && prior && !rig.rider.skill) exit = (i+1)*step;
    }
    console.log(traction, {starts,exit,held:rig.rider.speed*3.6,plain:plain.rider.speed*3.6});
    assert.equal(starts,1);
    assert.equal(rig.rider.boostBonus,0);
    assert.ok(Math.abs(rig.rider.speed-plain.rider.speed)<.001);
    rig.tick(gas);
    rig.tick(held);
    assert.equal(rig.rider.skill,'降档增压');
  }
}
if (!captureFrom) checkHeldTrail();

function verifyClimbingParts() {
  // Compare real launches, corner exits and sustained speed on the same terrain.
  const pull = (vehicle, parts, grade, start = 0, seconds = 6, boost = false) => {
    const { rider, tick } = makeRig(vehicle, 'day', grade, parts);
    rider.speed = start;
    const input = { ...neutral, gas: true, sprint: boost };
    for (let i = 0; i < Math.round(seconds / step); i++) tick(input);
    return rider;
  };
  for (const [vehicle, fast, climb, grade] of [
    ['bike', { gears: 'long' }, { gears: 'short' }, .08],
    ['ebike', { motor: 'standard' }, { motor: 'torque' }, .08],
    ['trail', { gears: 'speed' }, { gears: 'climb' }, .12],
    ['chair', { motor: 'cruise' }, { motor: 'climb' }, .08],
  ]) {
    const flat = pull(vehicle, fast, 0).speed, hill = pull(vehicle, climb, grade).speed;
    assert.ok(flat > pull(vehicle, climb, 0).speed, vehicle + ' cruising gearing wins on flat pavement');
    assert.ok(hill > pull(vehicle, fast, grade).speed, vehicle + ' climbing gearing holds more speed uphill');
    assert.ok(hill < flat, vehicle + ' cannot gain speed from a climb');
    assert.ok(pull(vehicle, climb, 0, 4, .7).speed > pull(vehicle, fast, 0, 4, .7).speed,
      vehicle + ' climbing gearing accelerates faster after a tight turn');
  }
  const burst = pull('bike', { sprint: 'burst' }, 0, 7, 2, true);
  const endurance = pull('bike', { sprint: 'endurance' }, 0, 7, 2, true);
  assert.ok(burst.travel > endurance.travel && burst.energy < endurance.energy);
  const chair = pull('chair', { motor: 'cruise', motorSplit: 'sustained' }, 0, 10, 1, true);
  assert.ok(Math.abs(chair.speed - 10.7) < 1e-6 && chair.tuning.skillTuning.recovery === 1.28);
}

function turning(vehicle, weather, speed, fullTurn) {
  const { rider, tick } = makeRig(vehicle, weather);
  const samples = [];
  for (let index = 0; index < 360; index++) {
    rider.speed = speed;
    tick(index < 240 ? fullTurn : index < 300 ? neutral : fullTurn === left ? right : left);
    if ([0, 1, 11, 119, 239, 240, 251, 299, 300, 311, 359].includes(index)) {
      samples.push([round(rider.steering), round(rider.heading), round(rider.lean)]);
    }
    if (index === 239) samples.push(round(speed / Math.abs(rider.yawRate)));
  }
  return samples;
}

function stopping(vehicle, weather, grade = 0) {
  const { rider, tick } = makeRig(vehicle, weather, grade);
  rider.speed = 9;
  tick(braking);
  const first = rider.speed;
  let stopTick = 1;
  while (rider.speed > .03 && stopTick < 600) {
    tick(braking);
    stopTick++;
  }
  const distance = rider.position[0];
  const beforeHold = rider.position.slice();
  for (let index = 0; index < 240; index++) tick(braking);
  if (!captureFrom) assert.deepEqual(rider.position, beforeHold, vehicle + '/' + weather + ' holds all position axes');
  return { first: round(first), stopTick, distance: round(distance), heldSpeed: round(rider.speed), heldDistance: round(rider.position[0] - beforeHold[0]) };
}

function verifyGrassShoulder() {
  const campus = 'grass-cut-probe';
  let approach, width;
  game.registerCampus(campus, {
    rideElevation: () => 0, riderGrade: () => 0, safeToRide: () => true,
    surfaceKindAt: x => x >= 0 && x < width ? 'grass' : approach,
  });
  const query = game.createWorldQuery(campus);
  const gas = { ...neutral, gas: true };
  function cross(vehicle, surface, meters, { parts = {}, lightBrake = false, startSpeed } = {}) {
    approach = surface;
    width = meters;
    const bike = game.buildBike(parts.tyres);
    const build = vehicle === 'bike' ? bike : game.buildVehicleTuning(vehicle, parts);
    const gravel = vehicle === 'bike' ? game.bicycleGravelSpeed(build) : build.gravelSpeed;
    const top = surface === 'gravel' ? gravel : build.roadSpeed;
    const rider = game.makeCyclist({ campus, spawn: [-2, game.ROAD_Y, 0], heading: 0 }, bike, vehicle, build, query);
    rider.speed = startSpeed ?? top;
    rider.throttle = 1;
    let exit = null;
    for (let i = 0; i < 1200; i++) {
      const onGrass = rider.terrainContact?.rearSurface === 'grass';
      const input = onGrass && lightBrake ? { ...braking, brakePressure: .01 } : gas;
      game.moveCyclist(rider, input, step, false, null, null, [], query, { weather: 'day', collision: false });
      if (onGrass) {
        exit = rider.speed;
        assert.ok(exit <= top + 1e-8, vehicle + ' cannot gain speed from the shoulder on ' + surface);
      }
      if (exit !== null && rider.pavedStableTime > 1.2) {
        assert.equal(rider.offroadDist, 0);
        assert.equal(rider.offroadTime, 0);
        return { exit, top, build };
      }
    }
    assert.fail(vehicle + ' failed to leave the grass and recover');
  }

  for (const vehicle of vehicles) {
    for (const surface of ['paved', 'gravel']) {
      const { top, exit } = cross(vehicle, surface, 2);
      assert.ok(exit < top && exit > top * .93, vehicle + ' keeps a forgiving 2 m shoulder on ' + surface);
      const long = cross(vehicle, surface, 30);
      assert.ok(Math.abs(long.exit - long.build.grassSpeed) < 1e-8, vehicle + ' settles at its original grass limit');
      const slow = cross(vehicle, surface, 30, { startSpeed: 0 });
      assert.ok(Math.abs(slow.exit - long.exit) < 1e-8, vehicle + ' accelerates out of grass from low speed');
    }
  }
  const short = cross('trail', 'paved', 2), medium = cross('trail', 'paved', 8), long = cross('trail', 'paved', 20);
  assert.ok(short.exit * 3.6 > 75 && medium.exit * 3.6 > 67 && medium.exit * 3.6 < 71);
  assert.ok(long.exit * 3.6 > 47 && long.exit * 3.6 < 52, 'A long cut sheds speed without an instant clamp');
  assert.ok(cross('trail', 'paved', 20, { lightBrake: true }).exit <= long.exit + 1e-8, 'Feathering the brake cannot bypass grass drag');
  assert.ok(cross('trail', 'paved', 20, { parts: { suspension: 'soft' } }).exit > long.exit);
  assert.ok(cross('trail', 'paved', 20, { parts: { tyres: 'road' } }).exit < long.exit);
  assert.equal(game.grassSlowdownScale(20, 2), 1.08);
  assert.ok(game.grassSlowdownScale(20, 5) > game.grassSlowdownScale(10, 5));
  assert.equal(game.grassSlowdownScale(20, 8), game.grassSlowdownScale(20, 20));
  assert.equal(game.grassSlowdownScale(50, 8), game.grassSlowdownScale(80, 8));
}

const matrix = Object.fromEntries(vehicles.flatMap(vehicle => weatherIds.map(weather => [
  vehicle + '/' + weather,
  {
    lowTurn: turning(vehicle, weather, 4, right),
    highTurn: turning(vehicle, weather, 11, right),
    brake: stopping(vehicle, weather),
    downhillBrake: stopping(vehicle, weather, -.07),
  },
])));

if (captureFrom) {
  console.log(JSON.stringify({ sourceRevision, matrix }, null, 2));
} else {
  const { createRideFeedback, rideAudioTargets, loadResponse } = await import('../src/ride/ride-feedback.js');
  const { rampKeyboardSteering } = await import('../src/ride/control-state.js');
  const { keyboardSteering, vehicleHandling } = await import('../src/data/ride-controls.js');
  // Observe the real filtered front load. Uphill coasting changes speed but
  // should barely change the response compared to the same free roll on level ground.
  for(const vehicle of vehicles) {
    const observe = (grade, input, speed, count) => {
      const {rider,tick}=makeRig(vehicle,'day',grade);
      rider.speed=speed;
      const feedback=createRideFeedback(true);
      let visual;
      for(let i=0;i<count;i++) {
        tick(input);
        visual=feedback(rider,0,step,false);
      }
      const state=structuredClone(rider);
      const response=loadResponse(rider);
      assert.equal(feedback(rider,0,step,true).brakePitch,0);
      assert.deepEqual(rider,state);
      assert.equal(loadResponse({...rider,speed:0}),0);
      assert.equal(loadResponse({...rider,crashTime:.1}),0);
      for(const axle of ['front','rear']) {
        assert.equal(loadResponse({...rider,terrainContact:{...rider.terrainContact,[axle]:false}}),0);
      }
      return {response,pitch:visual.brakePitch};
    };
    const level=observe(0,neutral,9,68);
    for(const grade of [-.08,0,.08]){
      const coast=observe(grade,neutral,9,68);
      const stop=observe(grade,braking,9,28);
      const drive=observe(grade,{...neutral,gas:true},1,48);
      assert.ok(Math.abs(coast.response-level.response)<.01,vehicle+' gravity leakage');
      assert.ok(stop.response>.6 && stop.pitch>coast.pitch+.01,vehicle+' compression');
      assert.ok(drive.response<-.2 && drive.pitch<-.006,vehicle+' drive posture');
    }
  }
  verifyGrassShoulder();
  verifyClimbingParts();
  // Cross a grass strip under full throttle. The workshop value must survive
  // the actual speed limiter and the rear wheel's shoulder grace period.
  const strip = 'glue-grass-probe';
  let paved = true;
  game.registerCampus(strip, {
    rideElevation: () => 0, riderGrade: () => 0, safeToRide: () => true, surfaceAt: () => paved,
  });
  const stripQuery = game.createWorldQuery(strip);
  for (const vehicle of vehicles) {
    paved = true;
    const bike = game.buildBike('glue');
    const tuning = game.buildVehicleTuning(vehicle, { [vehicle === 'chair' ? 'wheels' : 'tyres']: 'glue' });
    const build = vehicle === 'bike' ? bike : tuning;
    const rider = game.makeCyclist({ campus: strip, spawn: [0, game.ROAD_Y, 0], heading: 0 }, bike, vehicle, tuning, stripQuery);
    const ride = (ticks, sprint = false) => {
      for (let i = 0; i < ticks; i++) game.moveCyclist(rider, { ...neutral, gas: true, sprint }, step,
        false, null, null, [], stripQuery, { weather: 'day', collision: false });
    };
    ride(1200);
    const road = rider.speed;
    assert.ok(Math.abs(road - build.roadSpeed) < 1e-6, vehicle + ' reaches its paved limit');
    paved = false;
    ride(6);
    assert.ok(rider.speed < road && rider.speed > build.grassSpeed, vehicle + ' slows progressively on entry');
    ride(600);
    assert.ok(Math.abs(rider.speed - road * .88) < 1e-6, vehicle + ' cannot accelerate past its road speed on grass');
    if (vehicle === 'bike') {
      ride(60, true);
      assert.ok(rider.sprinting && rider.speed < road, 'grass sprint cannot bypass the limit');
    }
    paved = true;
    ride(600);
    assert.ok(Math.abs(rider.speed - road) < 1e-6, vehicle + ' regains speed on pavement');
  }
  const baseline = JSON.parse(fs.readFileSync(new URL('fixtures/ride-controls-v2.6.6.json', import.meta.url)));
  assert.equal(baseline.sourceRevision, sourceRevision);
  for (const [key, actual] of Object.entries(matrix)) {
    const former = baseline.matrix[key];
    const [vehicle, weather] = key.split('/');
    const handling = vehicleHandling[vehicle];
    for (const [label, speed] of [['lowTurn', 4], ['highTurn', 11]]) {
      const rate = game.mix(handling.steerRateLow, handling.steerRateHigh, game.clamp(speed / handling.speedNorm, 0, 1));
      const expectedFirstSteer = round(1 - Math.exp(-rate * step));
      assert.ok(Math.abs(actual[label][0][0] - expectedFirstSteer) <= 1e-4, key + ' initial steering rate matches vehicleHandling');
      const radius = actual[label][5], formerRadius = former[label][5];
      if (weather === 'rain' && label === 'highTurn') {
        assert.ok(Number.isFinite(radius) && radius > matrix[`${vehicle}/day`][label][5], key + ' rain widens turning radius');
      } else {
        assert.ok(Number.isFinite(radius) && radius >= formerRadius * .92, key + ' steady turn respects grip cap');
      }
      if (label === 'highTurn' && vehicle !== 'chair') {
        assert.ok(Math.abs(actual[label][10][2]) <= handling.maxLean + .05, key + ' flip inertia transitions within lean cap');
      }
      const mirrored = turning(vehicle, weather, speed, left);
      assert.deepEqual(mirrored, actual[label].map(sample => Array.isArray(sample) ? sample.map(value => value === 0 ? 0 : -value) : sample));
    }
    for (const label of ['brake', 'downhillBrake']) {
      assert.ok(actual[label].first < former[label].first, key + ' stronger initial bite');
      const brakeAllowance = vehicle === 'trail' ? (weather === 'rain' ? 1.12 : 1.06) : (weather === 'rain' ? 1.08 : 1.01);
      assert.ok(actual[label].distance <= former[label].distance * brakeAllowance, key + ' stopping distance within v4 envelope');
      assert.ok(actual[label].distance > former[label].distance * .75, key + ' preserves the effective brake limit');
      assert.equal(actual[label].heldSpeed, 0, key + ' remains stationary with brake held');
      assert.equal(actual[label].heldDistance, 0, key + ' holds position with brake held');
      assert.equal(former[label].heldSpeed, -2.18, key + ' captures former reverse behavior');
    }
    const roll = makeRig(vehicle, weather), tap = makeRig(vehicle, weather);
    roll.rider.speed = tap.rider.speed = 4;
    roll.tick(neutral);
    tap.tick(braking);
    assert.ok(tap.rider.speed < roll.rider.speed, key + ' tap decelerates on the first step');
    const { rider, tick } = makeRig(vehicle, weather);
    tick(neutral);
    const start = rider.position.slice();
    tick(braking);
    tick(neutral);
    assert.deepEqual([rider.position[0], rider.position[2], rider.speed], [start[0], start[2], 0], key + ' a stationary tap does not reverse');
    for (let index = 0; index < 60; index++) tick(braking);
    assert.ok(rider.speed < 0 && rider.position[0] < start[0], key + ' a separate sustained press reverses');
  }
  const telemetry = { speed: 8, steering: 0, surfaceKind: 'paved', vehicle: 'bike' };
  assert.equal(rampKeyboardSteering(1, 0), 0);
  assert.equal(rampKeyboardSteering(-1, keyboardSteering.precisionMs), -keyboardSteering.precisionSteer);
  assert.equal(rampKeyboardSteering(1, keyboardSteering.fullSteerMs), 1);
  const halfBrake = makeRig('bike', 'day'), fullBrake = makeRig('bike', 'day');
  halfBrake.rider.speed = fullBrake.rider.speed = 9;
  halfBrake.tick({ brake: true, brakePressure: .5 });
  fullBrake.tick(braking);
  assert.equal(halfBrake.rider.brake, fullBrake.rider.brake * .5);
  const halfGas = makeRig('bike', 'day'), fullGas = makeRig('bike', 'day');
  halfGas.tick({ gas: true, gasPressure: .5 });
  fullGas.tick({ gas: true });
  assert.equal(halfGas.rider.throttle, fullGas.rider.throttle * .5);
  const loaded = rideAudioTargets({ ...telemetry, gripLoad: .86 });
  const sliding = rideAudioTargets({ ...telemetry, gripLoad: 1, slip: .8 });
  assert.ok(loaded.slipGain > 0 && sliding.slipFrequency > loaded.slipFrequency, 'Tire load builds before audible skidding');
  assert.ok(rideAudioTargets({ ...telemetry, contactImpulse: .7 }).thump > 0);
  const motorWaves = new Set(['ebike', 'chair', 'trail'].map(vehicle => rideAudioTargets({ ...telemetry, vehicle, throttle: .5 }).motor.wave));
  assert.equal(motorWaves.size, 3);
  const frame = createRideFeedback();
  assert.ok(frame(telemetry, -1, 1 / 60, false).steering < 0, 'The handlebar turns in the first frame');
  for (let index = 0; index < 60; index++) frame(telemetry, -1, 1 / 60, false);
  let previous = frame(telemetry, -1, 1 / 60, false).steering, centerCrossings = 0;
  for (let index = 0; index < 60; index++) {
    const next = frame(telemetry, 1, 1 / 60, false).steering;
    assert.ok(next > previous, 'A reversal moves toward the opposite side in its first frame');
    centerCrossings += Number(previous < 0 && next >= 0);
    previous = next;
  }
  assert.equal(centerCrossings, 1);
  for (let index = 0; index < 30; index++) {
    const next = frame(telemetry, 0, 1 / 60, false).steering;
    assert.ok(next >= 0 && next < previous, 'Release centers without overshooting');
    previous = next;
  }
  telemetry.brakeDeceleration = 5;
  assert.ok(frame(telemetry, 0, 1 / 60, false).brakePitch > 0);
  let pitch = frame(telemetry, 0, 1 / 60, false).brakePitch;
  telemetry.brakeDeceleration = 0;
  for (let index = 0; index < 30; index++) {
    const next = frame(telemetry, 0, 1 / 60, false).brakePitch;
    assert.ok(next >= 0 && next < pitch, 'Released brake pitch returns monotonically');
    pitch = next;
  }
  const rolled = rideAudioTargets(telemetry);
  assert.ok(rolled.freewheelRate > 0);
  assert.equal(rideAudioTargets({ ...telemetry, throttle: 1 }).freewheelRate, 0);
  assert.equal(rideAudioTargets({ ...telemetry, speed: 0 }).freewheelRate, 0);
  assert.equal(rideAudioTargets({ ...telemetry, brake: .24, slip: 0 }).slipGain, 0, 'Straight braking does not trigger a skid');
  const gravelTargets = rideAudioTargets({ ...telemetry, surfaceKind: 'gravel' });
  const grassTargets = rideAudioTargets({ ...telemetry, surfaceKind: 'grass' });
  assert.ok(0 < rolled.surfaceGain && rolled.surfaceGain < grassTargets.surfaceGain && grassTargets.surfaceGain < gravelTargets.surfaceGain);
  assert.ok(grassTargets.surfaceFrequency < rolled.surfaceFrequency && rolled.surfaceFrequency < gravelTargets.surfaceFrequency);
  assert.ok(gravelTargets.grainDepth > 0 && grassTargets.grainDepth === 0 && rolled.grainDepth === 0);
  const splitSurface = rideAudioTargets({ ...telemetry,
    terrainContact: { front: true, frontSurface: 'gravel', rear: true, rearSurface: 'paved' } });
  assert.ok(rolled.surfaceGain < splitSurface.surfaceGain && splitSurface.surfaceGain < gravelTargets.surfaceGain);
  assert.equal(splitSurface.grainDepth, gravelTargets.grainDepth / 2);
  const singleAxle = rideAudioTargets({ ...telemetry, terrainContact: { front: false, rear: true, rearSurface: 'paved' } });
  assert.equal(singleAxle.surfaceGain, rolled.surfaceGain / 2);
  const airborne = rideAudioTargets({ ...telemetry, slip: .8, terrainContact: { front: false, rear: false } });
  assert.equal(airborne.surfaceGain, 0);
  assert.equal(airborne.slipGain, 0);
  const lightLanding = rideAudioTargets({ ...telemetry, landingImpulse: .25, contactImpulse: .25 });
  const heavyLanding = rideAudioTargets({ ...telemetry, landingImpulse: .9, contactImpulse: .9 });
  assert.ok(heavyLanding.thump > lightLanding.thump && heavyLanding.thumpFrequency < lightLanding.thumpFrequency);
  assert.ok(heavyLanding.landingNoise > lightLanding.landingNoise && lightLanding.landingNoise > 0);
  assert.equal(rideAudioTargets({ ...telemetry, contactImpulse: .9 }).landingNoise, 0, 'A road edge is not a landing');
  assert.ok(rideAudioTargets({ ...telemetry, surfaceKind: 'gravel', speed: 9 }).grainRate > gravelTargets.grainRate);
  assert.ok(rideAudioTargets({ ...telemetry, slip: .7 }).slipGain > rideAudioTargets({ ...telemetry, slip: .2 }).slipGain);
  telemetry.surfaceKind = 'gravel';
  assert.notEqual(frame(telemetry, 0, 1 / 60, false).vibration, 0);
  assert.equal(frame(telemetry, 0, 1 / 60, true).vibration, 0, 'Reduced motion removes the frame vibration');

  game.setActiveCampus('szu');
  game.buildRidingScene('szu');
  game.setPreferences({ weather: 'rain', windSpeed: 0, collision: false, traffic: 'off', soloBudget: '400' });
  const event = game.coursesByCampus.szu.find(course => course.id === 'dujuan-climb');
  const course = game.createWorldQuery('szu');
  const bike = game.buildBike('stock', 'short', 'stock', 'stock', 'burst');
  const launch = () => {
    const trial = new game.TimeTrial(event, bike, 'bike', course);
    assert.equal(game.soloBudget(trial).total, 400);
    trial.start();
    assert.equal(trial.rideEnvironment.weather, 'rain');
    while (trial.phase === 'count') trial.step(neutral);
    return trial;
  };
  const live = launch(), inputs = [], expected = [];
  const snapshot = rider => [...rider.position, rider.speed, rider.heading, rider.lean, rider.slip];
  let nearest = 0;
  while (live.phase === 'race' && inputs.length < 120 * 90) {
    const rider = live.rider, path = event.path;
    let distance = Infinity;
    for (let index = Math.max(0, nearest - 7), end = Math.min(path.rows.length, nearest + 76); index < end; index++) {
      const [x, , z] = path.rows[index].p;
      const deviation = (rider.position[0] - x) ** 2 + (rider.position[2] - z) ** 2;
      if (deviation < distance) { distance = deviation; nearest = index; }
    }
    const progress = path.rows[nearest].distance;
    const lookahead = game.clamp(1.7 + rider.speed * .29, 1.85, 5.8);
    const forward = game.along(path, Math.min(event.length, progress + lookahead));
    const target = game.subtract(forward, rider.position);
    const delta = Math.atan2(target[2], target[0]) - rider.heading - rider.yawRate * .085;
    const heading = Math.atan2(Math.sin(delta), Math.cos(delta));
    const goal = Math.min(game.plannedSpeed(event, progress + .65), Math.abs(heading) > .75 ? 5.4 : Math.abs(heading) > .38 ? 7.9 : 10.8);
    const input = { ...neutral, gas: rider.speed < goal - .06, brake: rider.speed > goal + .32, left: heading < -.025, right: heading > .025 };
    inputs.push(input);
    live.step(input);
    expected.push(snapshot(live.rider));
  }
  assert.equal(live.phase, 'done', 'The rainy ¥400 Dujuan ride finishes through actual gates');
  assert.ok(inputs.some(input => input.brake) && inputs.some(input => input.left) && inputs.some(input => input.right));
  for (const [fps, sound, reducedMotion] of [[30, false, true], [60, true, false], [120, false, false]]) {
    const trial = launch(), present = createRideFeedback(), actual = [];
    const physicalStep = trial.step.bind(trial);
    trial.step = input => {
      physicalStep(input);
      actual.push(snapshot(trial.rider));
    };
    let tick = 0;
    while (trial.phase === 'race' && tick < inputs.length) {
      trial.advance(1 / fps, () => inputs[tick++]);
      const input = inputs[tick - 1];
      present(trial.rider, Number(input.right) - Number(input.left), 1 / fps, reducedMotion);
      if (sound) rideAudioTargets(trial.rider);
    }
    assert.deepEqual(actual, expected, fps + ' FPS: feedback settings do not affect any physical step');
    assert.equal(trial.lastRun.time, live.lastRun.time);
    assert.deepEqual(trial.splits, live.splits);
  }
  // Trail braking vs high-lean heavy braking, plus 45-deg tangential wall slide
  const wallCampus = 'wall-slide-probe';
  game.registerCampus(wallCampus, {
    rideElevation: () => 0,
    riderGrade: () => 0,
    safeToRide: (x, z) => x + z <= 12,
    surfaceAt: () => true,
  });
  const wallQuery = game.createWorldQuery(wallCampus);
  const trailRig = game.makeCyclist({ campus: wallCampus, spawn: [0, game.ROAD_Y, 0], heading: 0 }, undefined, 'bike', null, wallQuery);
  const heavyRig = game.makeCyclist({ campus: wallCampus, spawn: [0, game.ROAD_Y, 0], heading: 0 }, undefined, 'bike', null, wallQuery);
  trailRig.speed = heavyRig.speed = 11;
  trailRig.lean = .04;
  heavyRig.lean = .32;
  for (let i = 0; i < 15; i++) {
    game.moveCyclist(trailRig, { ...neutral, brake: true, brakePressure: .28, right: true }, step, false, null, null, [], wallQuery, { weather: 'day', collision: false });
    game.moveCyclist(heavyRig, { ...neutral, brake: true, brakePressure: .95, right: true }, step, false, null, null, [], wallQuery, { weather: 'day', collision: false });
  }
  assert.ok(trailRig.yawRate > heavyRig.yawRate && trailRig.slip < heavyRig.slip, 'Light trail braking turns in cleaner than heavy braking at high lean');

  const slideRider = game.makeCyclist({ campus: wallCampus, spawn: [5.5, game.ROAD_Y, 5.5], heading: 0 }, undefined, 'bike', null, wallQuery);
  slideRider.speed = 10;
  for (let i = 0; i < 60; i++) {
    game.moveCyclist(slideRider, { ...neutral, gas: true }, step, false, null, null, [], wallQuery, { weather: 'day', collision: false });
  }
  assert.ok(slideRider.speed > 5 && slideRider.position[0] > 6.5 && slideRider.position[2] < 5.0, '45-deg wall scrape slides tangentially without dead-stopping');

  // Camera sway is subtle and defaults to off, and callouts avoid harsh rule-unverified or inverted AI labels
  const { rideCamera } = await import('../src/render/ride-camera.js');
  const { alternateCamera } = await import('../src/data/interface.js');
  const { describeRaceCallout } = await import('../src/ui/race-hud.js');
  game.setActiveCampus('szu');
  const camRace = {
    phase: 'free', moved: true, onGuide: false, nextGate: 0, event,
    rider: { position: [0, game.ROAD_Y, 0], heading: 0, speed: 10, yawRate: .8, steering: .6, vehicle: 'bike' },
  };
  const camBase = rideCamera({ ...camRace, rider: { ...camRace.rider, speed: 6 } }, 16 / 9, null, 1 / 60, 'third', false);
  const camSteady = rideCamera(camRace, 16 / 9, camBase, 1 / 60, 'third', false);
  assert.equal(camSteady.roll, 0, 'Third-person dynamic sway is disabled by default');
  assert.equal(camSteady.elastic, 0, 'Third-person speed pull is disabled by default');
  const camSway = rideCamera(camRace, 16 / 9, camBase, .2, 'third', false, true);
  assert.ok(camSway.roll !== 0 && Math.abs(camSway.roll) <= alternateCamera.third.maxRoll + 1e-9, 'Opted-in sway roll stays within gentle limit');
  assert.ok(camSway.elastic !== 0 && Math.abs(camSway.elastic) <= alternateCamera.third.maxElasticOffset + 1e-9);
  assert.ok(alternateCamera.third.maxRoll <= .8 * Math.PI / 180 && alternateCamera.third.maxElasticOffset <= .35);

  const first = (rider, prior, dt = 1 / 60, reduced = false) =>
    rideCamera({ ...camRace, rider }, 16 / 9, prior, dt, 'first', reduced);
  const straight = { ...camRace.rider, yawRate: 0 };
  const drifting = first({...straight, slideAngle:.65});
  const recovering = first(straight, drifting);
  assert.ok(recovering.travel>0 && recovering.travel<drifting.travel && recovering.right[1]===0);
  assert.ok(first(straight,recovering,.5).travel<.002);
  assert.equal(first(straight,drifting,step,true).travel,0);
  const level = first(straight);
  assert.ok(level.target[1] < level.eye[1] && level.target[0] > level.eye[0], '1P looks down the road');
  const bend = { ...camRace.rider, tuck: 1, terrainContact: { position: straight.position, pitch: .2 } };
  const turn = first(bend, level);
  const settled = first(bend, level, .5);
  assert.ok(turn.target[2] > level.target[2] && turn.target[2] < settled.target[2], 'gaze eases into the turn');
  assert.ok(turn.gaze > 0 && turn.gaze < settled.gaze && settled.target[1] > settled.eye[1], 'gaze follows wheel slope smoothly');
  assert.ok(settled.eye[1] < level.eye[1] && settled.right[1] === 0, 'tuck lowers the eye without rolling the horizon');
  assert.ok(first({ ...bend, yawRate: -4 }, level, 1).lead >= -alternateCamera.first.maxLead);
  const still = first(bend, level, .5, true);
  assert.equal(still.lead, 0);
  assert.deepEqual(still.eye, level.eye);
  assert.equal(still.gaze, settled.gaze);
  let fine = level;
  for (let i = 0; i < 60; i++) fine = first(bend, fine, 1 / 120);
  for (const field of ['gaze', 'lead', 'lift']) assert.ok(Math.abs(fine[field] - settled[field]) < 1e-9, '1P response is frame-rate independent');

  const playerWinCallout = describeRaceCallout({
    phase: 'done', paused: false, practice: null, unranked: false,
    elapsed: 46480, best: 45000, record: false, opponent: null, extraOpponents: [],
    rivals: [{ id: 'a', finished: 48000, progress: 100 }], aiWinCount: 3,
    rider: { vehicle: 'bike' }, event,
    historicalBest: { run: { time: 42990 }, reason: '规则未核实' },
  }, { clock: '00:46.48', online: false, blindNote: '', timeLabel: ms => (ms / 1000).toFixed(2), friendResult: () => '' });
  assert.ok(!playerWinCallout.detail.includes('规则未核实') && !playerWinCallout.detail.includes('历史最佳'), 'Finish screen omits legacy rule-unverified text');
  assert.ok(playerWinCallout.detail.includes('战胜 AI 累计 3 胜') && !playerWinCallout.detail.includes('AI 夺冠'), 'Player beating AI reports player win');

  // v4 chassis differentiation, wet friction circle, and grass-shoulder dual limits.
  assert.ok(matrix['chair/day'].brake.distance < matrix['ebike/day'].brake.distance &&
    matrix['ebike/day'].brake.distance < matrix['bike/day'].brake.distance &&
    matrix['bike/day'].brake.distance < matrix['trail/day'].brake.distance,
    'Four-vehicle dry braking distances follow chair < ebike < bike < trail');
  assert.ok(Math.abs(matrix['trail/day'].highTurn[4][2]) > Math.abs(matrix['bike/day'].highTurn[4][2]),
    'Motorcycle leans deeper in steady high-speed turns than bicycle');

  const wetBrakeTurn = makeRig('bike', 'rain'), wetCoastTurn = makeRig('bike', 'rain');
  wetBrakeTurn.rider.speed = wetCoastTurn.rider.speed = 9;
  for (let i = 0; i < 30; i++) {
    wetBrakeTurn.tick({ ...neutral, right: true, steering: .65 });
    wetCoastTurn.tick({ ...neutral, right: true, steering: .65 });
  }
  const steadySlip = wetBrakeTurn.rider.slip;
  for (let i = 0; i < 15; i++) {
    wetBrakeTurn.tick({ ...neutral, brake: true, brakePressure: .85, right: true, steering: .65 });
    wetCoastTurn.tick({ ...neutral, right: true, steering: .65 });
  }
  assert.ok(wetBrakeTurn.rider.yawRate < wetCoastTurn.rider.yawRate && wetBrakeTurn.rider.slip > wetCoastTurn.rider.slip,
    'Wet friction circle reduces available cornering grip under heavy braking');
  const slipDuringBrake = wetBrakeTurn.rider.slip, yawDuringBrake = wetBrakeTurn.rider.yawRate;
  for (let i = 0; i < 45; i++) wetBrakeTurn.tick({ ...neutral, right: true, steering: .65 });
  assert.ok(wetBrakeTurn.rider.slip < slipDuringBrake * .75 && wetBrakeTurn.rider.slip <= steadySlip + .05 &&
    wetBrakeTurn.rider.yawRate > yawDuringBrake,
    'Releasing the brake restores wet cornering stability');

  console.log('Ride controls v8 climbing gearing, boost, grass entry, progressive cuts, recovery, steering symmetry, vehicle differentiation, wet friction circle, flip inertia, trail braking, wall slide, brake taps, slope holds and reverse passed.');
  console.log('Responsive feedback, skid/surface/freewheel targets and the rainy ¥400 Dujuan finish at 30/60/120 FPS passed.');
}
