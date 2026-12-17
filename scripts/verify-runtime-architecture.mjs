import { uploadRidingScene } from '../src/render/scene-upload.js';
import { registerTravelActivity } from '../src/runtime/travel-activity.js';
import { readStop, rememberStop, resumeStop } from '../src/runtime/resume-ride.js';
import { activityRoute, mapContent, storyContent } from '../src/runtime/content-catalog.js';
import { routeRefForCourse } from '../src/world/route-resolver.js';
import { createWorldLifecycle, rebuildRidingGeometry } from '../src/runtime/world-lifecycle.js';
import { createViewport } from '../src/render/viewport.js';
import { trafficSources } from '../src/world/geometry.js';
import { frameTime, advanceRideFrame } from '../src/runtime/ride-frame.js';
import { createFrameDiagnostics } from '../src/runtime/frame-diagnostics.js';
import { createAdaptiveQuality, requestedRenderScale, allowAutoSamples, ridingPreset, graphicsPresets } from '../src/data/display-resolution.js';
import { createFramePacing } from '../src/runtime/frame-pacing.js';
import { createRideJournal, rideJournalKey, previousRideKey } from '../src/runtime/ride-journal.js';
import { presentationUpdates } from '../src/ui/presentation-updates.js';
import { captureSimulationWorld } from '../src/world/simulation-world.js';
import { createRideSimulation } from '../src/simulation/ride.js';
import { canRideFreely, courierRider, equippedParts, onlineRiderSample, roomBudgetState } from '../src/core/ride-services.js';
import { advanceSimulation } from '../src/simulation/step.js';
import { createRideEnvironment } from '../src/world/ride-environment.js';
import assert from 'node:assert/strict';
import * as game from '../src/test-exports.js';
import { registerChaseActivity } from '../src/race/chase-activity.js';
import { resultPolicy } from '../src/race/result-policy.js';
import { createRideSession } from '../src/ui/ride-session.js';
import { createModalStack, evaluateStageLocks, routeHotkey } from '../src/ui/stage-modal-router.js';

{
  const {race, onlineRoom, vehicleTunings, hooks} = game.worldState;
  const ride = {phase:'free', rider:{vehicle:'bike', position:[2,3,4], bike:{roadSpeed:9}}};
  const room = {state:{phase:'race', round:{budget:400, builds:{}}, budgetRule:{mode:'fixed',limit:400}}};
  try {
    Object.assign(game.worldState, {race:ride, onlineRoom:null, vehicleTunings:{chair:{motor:'stock'}},
      hooks:{...hooks, onlineRiderPoses:at=>[{id:'peer',at}]}});
    assert.ok(canRideFreely());
    const rider = courierRider();
    rider.position[0] = -1;
    rider.bike.roadSpeed = -1;
    assert.deepEqual(ride.rider.position, [2,3,4]);
    assert.equal(ride.rider.bike.roadSpeed, 9);
    equippedParts('chair').motor = 'changed';
    assert.equal(equippedParts('chair').motor, 'stock');
    game.worldState.onlineRoom = room;
    assert.equal(canRideFreely(), false);
    const snapshot = roomBudgetState();
    assert.deepEqual(snapshot.round, {budget:400});
    snapshot.round.budget = snapshot.budgetRule.limit = 0;
    assert.equal(room.state.round.budget, 400);
    assert.equal(room.state.budgetRule.limit, 400);
    assert.deepEqual(onlineRiderSample(42, ride), [{id:'peer',at:42}]);
    game.worldState.race = {...ride};
    assert.equal(onlineRiderSample(43, ride), null, 'A replaced trial cannot sample online riders');
    game.worldState.onlineRoom = null;
    assert.equal(roomBudgetState(), null);
  } finally { Object.assign(game.worldState, {race, onlineRoom, vehicleTunings, hooks}); }
}
const store = new Map();
game.setStorage({ getItem:key => store.get(key) ?? null, setItem:(key, value) => store.set(key, value), removeItem:key => store.delete(key) });
{
  game.setActiveCampus('whut');
  game.buildRidingScene('whut');
  const trial = new game.TimeTrial(game.coursesByCampus.whut[0]);
  let raw = null;
  const storage = { getItem: () => raw, setItem: (_,value) => { raw=value; } };
  trial.freeClock = 445;
  trial.rider.speed = 8;
  rememberStop(trial, storage);
  const stop = readStop(storage);
  assert.equal(stop?.map, 'whut');
  assert.equal(stop.clock, 85);
  assert.equal(resumeStop(trial, { ...stop, revision:'mismatch' }), false);
  assert.equal(resumeStop(trial, { ...stop, position:[0,99999,0] }), false);
  assert.equal(trial.rider.speed, 8);
  assert.ok(resumeStop(trial, stop));
  assert.equal(trial.rider.speed, 0);
  assert.equal(trial.freeClock, 85);
  for (let i=0;i<240;i++) trial.step({});
  assert.deepEqual(trial.rider.position,stop.position);
  assert.equal(trial.rider.speed,0);
  assert.ok(trial.freeClock>85);
  trial.step({gas:true});
  assert.equal(trial.rider.parkedOnResume,false);
  assert.ok(trial.rider.throttle>0);
  const saved=raw;
  trial.phase='race';
  trial.freeClock=18;
  rememberStop(trial, storage);
  assert.equal(raw, saved);
  assert.equal(resumeStop(trial, stop), false);
  for (const change of [{revision:'mismatch'},{position:[0,0,null]},{clock:-1},{clock:360},{heading:null}]) {
    raw=JSON.stringify({...stop,...change});
    assert.equal(readStop(storage), null);
  }
  raw='{';
  assert.equal(readStop(storage),null);
}
game.setActiveCampus('szu');
game.buildRidingScene('szu');
const event = game.coursesByCampus.szu.find(course => !game.courseIsLoop(course));
const race = new game.TimeTrial(event);
const chase = game.ShadowChase;
registerChaseActivity(race, chase, game.networkForCampus);
const session = createRideSession({ race, clearInput() {} });
const results = [];
race.gameplay.subscribe(result => results.push(result));
function startChase() {
  const attempt = race.gameplay.request('shadow-chase', session.timedContext('chase'));
  assert.ok(attempt);
  assert.equal(race.gameplay.active, attempt);
  assert.equal(chase.phase, 'headstart');
  assert.equal(race.phase, 'free');
  assert.equal(attempt.snapshot.environmentKey, race.environmentKey);
  assert.ok(Object.isFrozen(attempt.snapshot.parts));
  return attempt.attemptId;
}
const first = startChase();
assert.equal(results.length, 0);
assert.equal(race.gameplay.setPaused(first, true), true);
assert.ok(race.paused);
assert.equal(race.gameplay.setPaused(first, false), true);
const second = startChase();
assert.equal(race.gameplay.getResult(first).facts.reason, 'replaced');
race.gameplay.cancel(first, 'late');
assert.equal(race.gameplay.active.attemptId, second);
function activate() {
  for (let tick = 0; tick < 100 && chase.phase === 'headstart'; tick++) chase.tick(.1, race.rider);
  assert.equal(chase.phase, 'active');
}
activate();
chase.finishCaught();
chase.finishCaught();
assert.equal(race.gameplay.getResult(second).facts.outcome, 'caught');
assert.equal(results.length, 2);
assert.equal(chase.phase, 'caught');
const third = startChase();
activate();
chase.finishEscaped();
assert.equal(race.gameplay.getResult(third).status, 'failed');
assert.equal(chase.progress.attempts, 2);
const cancelled = startChase();
session.exitLocalActivity('travel-started');
assert.equal(chase.active, false);
assert.equal(race.gameplay.getResult(cancelled).facts.reason, 'travel-started');
const inRoom = startChase();
const room = session.enterRoom();
assert.equal(race.gameplay.getResult(inRoom).facts.reason, 'room-entered');
assert.ok(session.leaveRoom(room));
race.setBike(game.buildBike('stock','stock','stock','stock','rocket'));
const illegal = startChase();
activate();
chase.finishCaught();
assert.equal(race.gameplay.getResult(illegal).facts.illegal, true);
assert.equal(chase.progress.attempts, 2);
assert.ok(results.every(r => r.actionId === 'shadow-chase' && !r.facts.personalEligible));
assert.deepEqual([...store.keys()], [game.chaseRules.storageKey]);
for (let bits = 0; bits < 32; bits++) {
  const [online, illegal, hasAi, practice, challenge] = [1,2,4,8,16].map(mask => Boolean(bits & mask));
  const policy = resultPolicy({ online, illegal, hasAi, practice, challenge });
  assert.equal(policy.personalEligible, bits === 0);
  assert.equal(policy.challengeEligible, bits === 16);
  assert.equal(policy.recordReplay, !practice);
}
console.log('Chase lifecycle and all 32 finish eligibility combinations passed.');

session.exitLocalActivity('end-test');
const szu = captureSimulationWorld('szu');
const initial = { campus:'szu' };
const previous = game.worldState.ridingObstacles;
const layout = game.worldState.seededLayout;
const actorsBefore = trafficSources();
const priorRevision = game.worldState.trafficSceneRevision;
rebuildRidingGeometry();
assert.equal(game.worldState.ridingObstacles,previous);
assert.equal(game.worldState.trafficSceneRevision,priorRevision);
assert.equal(game.worldState.seededLayout,layout);
assert.equal(trafficSources().length,actorsBefore.length);
assert.ok(trafficSources().every((actor,i)=>actor===actorsBefore[i]));
const disposed = [];
let rejectUpload = true;
const scenes = createWorldLifecycle({
  initial,
  upload(campus) {
    if (rejectUpload) throw Error('simulated upload failure');
    return { campus };
  },
  dispose(scene) { disposed.push(scene); },
});
const environment = createRideEnvironment(event, { weather:'rain', traffic:'sparse', collision:true }, null, null, {});
const spec = { world:szu, event, vehicle:'bike', parts:{ gears:'climb' }, environment };
const sample = (world, course) => course.gates.map(({p:[x,,z]}) => [
  world.query.safeToRide(x, z), world.query.surfaceKindAt(x, z), world.query.terrainMeshHeight(x, z),
]);
const probes = sample(szu, event);
const input = { gas:true, steering:.03 };
const solo = createRideSimulation(spec);
solo.advance(3, input);
assert.equal(solo.ticks, 360);
assert.throws(() => scenes.travel('ucl', false), /upload failure/);
assert.equal(scenes.current, initial);
assert.deepEqual(disposed, []);
assert.equal(game.worldState.ridingObstacles, previous);
assert.equal(game.worldState.seededLayout, layout);
assert.equal(game.getActiveCampus(), 'szu');
{
  const calls = [];
  const local = createWorldLifecycle({
    initial,
    evictGeometry(scene) { calls.push('evict-' + scene.campus); },
    upload(campus) {
      calls.push('upload-' + campus);
      if(campus==='ucl') throw Error('destination rejected');
      return {campus};
    },
    dispose(scene) { calls.push('dispose-' + scene.campus); },
  });
  assert.throws(()=>local.travel('ucl',false,undefined,true),/destination rejected/);
  assert.deepEqual(calls,['evict-szu','upload-ucl','upload-szu','dispose-szu']);
  assert.ok(local.drawable);
  assert.notEqual(local.current,initial);
  assert.equal(local.current.campus,'szu');
  const job={destination:'ucl'};
  let freed=0;
  function* layers(id) {
    assert.equal(game.getActiveCampus(),id);
    try { yield; throw Error('second layer failed'); }
    finally { freed++; }
  }
  for(const cancel of [true,false]) {
    assert.equal(local.advanceLocal(job,layers),undefined);
    assert.equal(local.advanceLocal(job,layers),undefined);
    assert.equal(game.getActiveCampus(),'szu');
    assert.equal(game.worldState.ridingObstacles,previous);
    assert.equal(local.drawable,false);
    assert.throws(()=>local.advanceLocal({...job},layers),/Stale travel/);
    if(cancel)local.cancelLocal();
    else assert.throws(()=>local.advanceLocal(job,layers),/second layer failed/);
    assert.ok(local.drawable && !local.pending);
    assert.equal(local.current.campus,'szu');
  }
  assert.equal(freed,2);
  assert.equal(game.worldState.ridingObstacles,previous);
  assert.equal(game.worldState.trafficSceneRevision,priorRevision);
  assert.equal(game.worldState.seededLayout,layout);
  for (const [i,actor] of trafficSources().entries()) assert.equal(actor,actorsBefore[i]);
}
rejectUpload = false;
scenes.travel('ucl', false);
assert.deepEqual(disposed, [initial]);
assert.equal(game.getActiveCampus(), 'ucl');
const ucl = captureSimulationWorld('ucl');
assert.throws(() => captureSimulationWorld('szu'), /Build the requested scene/);
assert.throws(() => createRideSimulation({...spec, world:ucl}), /do not match/);
const uclEvent = game.coursesByCampus.ucl[0];
const other = { world:ucl, event:uclEvent, vehicle:'ebike', parts:{motor:'torque'},
  environment:createRideEnvironment(uclEvent, {traffic:'standard',collision:true,windSpeed:4}, null, null, {}) };
const london = createRideSimulation(other);
london.advance(3, input);
{
  const dt = game.PHYSICS_STEP;
  const copy = structuredClone(other.environment);
  const one = createRideSimulation({...other, environment:copy});
  const two = createRideSimulation(other);
  copy.wind.vector[0] += 1;
  copy.weather = 'rain';
  assert.deepEqual(one.environment, other.environment);
  for (const value of [one.environment, one.environment.wind, one.environment.wind.vector]) assert.ok(Object.isFrozen(value));
  // Two fractional frames must not combine across riders. Sample at the tick boundary within each frame.
  const samples = [];
  const sampleAt = t => { samples.push(t); return input; };
  one.advance(.75 * dt, sampleAt);
  two.advance(.75 * dt, sampleAt);
  assert.deepEqual([one.ticks, two.ticks, samples.length], [0, 0, 0]);
  one.advance(1.25 * dt, sampleAt);
  assert.deepEqual([one.ticks, two.ticks], [2, 0]);
  assert.equal(samples.length, 2);
  assert.ok(Math.abs(samples[0] - .25 * dt) < 1e-12 && Math.abs(samples[1] - 1.25 * dt) < 1e-12);
  two.advance(1.25 * dt, input);
  assert.deepEqual(one.rider, two.rider);
  const clock = {accumulator: dt / 2, step: () => assert.fail('Inactive simulation stepped')};
  for (const state of [{paused:true}, {phase:'done'}]) {
    const inactive = {...clock, ...state};
    advanceSimulation(inactive, 2 * dt, sampleAt);
    assert.equal(inactive.accumulator, clock.accumulator);
  }
  assert.equal(samples.length, 2);
}
const a = createRideSimulation(spec), b = createRideSimulation(other);
game.setPreferences({ ...game.getPreferences(), weather:'night', collision:false, traffic:'off' });
for (let i = 0; i < 180; i++) {
  a.advance(1/60, input);
  b.step(input);
  b.step(input);
}
assert.deepEqual(a.rider, solo.rider);
assert.deepEqual(b.rider, london.rider);
assert.deepEqual(sample(szu, event), probes);
assert.equal(game.getActiveCampus(), 'ucl');
assert.deepEqual([...store.keys()], [game.chaseRules.storageKey]);
const londonScene = scenes.current;
assert.equal(scenes.travel('missing-map', true).campus, 'szu');
assert.deepEqual(disposed, [initial, londonScene]);
assert.equal(game.getActiveCampus(), 'szu');
console.log('Two independent 360-tick rides, world rollback, room fallback and one-time release passed.');

assert.deepEqual(frameTime(123, undefined), {wallTime:0, dt:0});
assert.deepEqual(frameTime(2000, 0), {wallTime:2, dt:.16});
{
  const monitor = createFrameDiagnostics();
  const tick = (now, cost = 1, width = 390) => monitor.record(now, cost, .5, cost - .5, width, 600);
  tick(0);
  tick(16, 220, 360);
  tick(346);
  tick(446);
  tick(696);
  tick(712);
  monitor.suspend();
  tick(12345);
  tick(12645);
  assert.deepEqual(monitor.snapshot(), {
    frames:6, durationMs:1012, slow:4, severe:3, longestRun:3, worstMs:330,
    callbackMs:220, simulationMs:.5, sceneMs:219.5, resized:true, width:360, height:600, reducedFrames:0,
  });
  monitor.reset();
  tick(35000);
  assert.equal(monitor.snapshot().frames, 0, 'Reset starts a new continuous measurement');
  monitor.record(35100, 3, 1, 2, 195, 300, true);
  assert.equal(monitor.snapshot().reducedFrames, 0);
  tick(35200);
  assert.equal(monitor.snapshot().reducedFrames, 1, 'Count completed reduced views, including slow frames');
  const touch = createAdaptiveQuality({ touch:true, pixelRatio:3 });
  const sample = (dt, n = 1) => {
    for (let i = 0; i < n; i++) touch.sample(dt, false, 'auto', 'auto');
  };
  const initial = touch.scale;
  assert.equal(touch.aa, 'fxaa');
  assert.equal(initial, .64);
  sample(.055, 50);
  assert.equal(touch.scale, initial, 'Avoid repeated canvas reallocations under sustained load');
  sample(1/60, 1500);
  assert.equal(touch.scale, 1);
  assert.equal(touch.aa, 'msaa');
  touch.sample(2, true, 'auto', 'auto');
  sample(.4);
  sample(.32);
  sample(1/60);
  assert.equal(touch.scale, 1, 'Pausing and a single hitch cannot trigger a resize');
  sample(.25, 2);
  assert.equal(touch.scale, initial, 'A burst drops directly to the safe scale');
  assert.equal(touch.aa, 'fxaa');
  sample(1/60, 720);
  assert.equal(touch.scale, initial, 'Do not bounce back immediately after a costly drop');
  sample(1/60, 1500);
  assert.equal(touch.scale, 1, 'Recover when sustained headroom returns');
  assert.equal(requestedRenderScale('fixed', 540, 390, 844, 3, initial), 540/390);
  assert.equal(requestedRenderScale('native', 540, 390, 844, 3, initial), 3);
  const stressed = createAdaptiveQuality({ touch:true, pixelRatio:3 });
  const load = (dt, n = 1) => {
    for (let i = 0; i < n; i++) stressed.sample(dt, false, 'auto', 'auto');
  };
  load(.055, 50);
  assert.equal(stressed.sceneScale, 1, 'Moderate load keeps the normal rendering path');
  load(.3);
  load(.016);
  assert.equal(stressed.sceneScale, 1, 'An isolated hitch does not lower detail');
  load(.12, 2);
  assert.equal(stressed.sceneScale, .5, 'A slow streak at the floor reduces scene pixels');
  load(.12, 88);
  assert.equal(stressed.scale, initial, 'Even a long streak keeps the canvas allocation');
  assert.equal(stressed.sceneScale, .5);
  load(1/60, 150);
  stressed.sample(1, true, 'auto', 'auto');
  load(1/60, 150);
  assert.equal(stressed.sceneScale, .5, 'Pausing interrupts the recovery window');
  load(1/60, 150);
  assert.equal(stressed.sceneScale, 1, 'Sustained recovery restores the full viewport');
  load(.085, 16);
  assert.equal(stressed.sceneScale, .5, 'Sustained overload also triggers relief below the slow-frame threshold');
  for (const [aa, resolution] of [['fxaa','auto'],['auto','native'],['auto','fixed']]) {
    for (let i = 0; i < 5; i++) stressed.sample(.15, false, aa, resolution);
    assert.equal(stressed.sceneScale, 1, 'Respect manual rendering choices');
  }
  const desktop = createAdaptiveQuality();
  assert.equal(desktop.aa, 'msaa');
  assert.equal(desktop.scale, 1);
  for (let i = 0; i < 30; i++) desktop.sample(.2, false, 'auto', 'auto');
  assert.equal(desktop.sceneScale, 1, 'Touch overload handling does not apply to desktop');
  console.log('Uncapped slow frames, pause boundaries, previous callback attribution and touch recovery passed.');
}
{
  for (const hz of [60,90,120,144]) {
    for (const [limit, rate] of [['auto',60],['60',60],['30',30],['unlimited',hz]]) {
      const clock = createFramePacing(true);
      let draws = 0;
      for (let i=0;i<hz*10;i++) if(clock.next(i*1000/hz,limit,true,false)>=0) draws++;
      assert.equal(draws,rate*10,`${hz} Hz / ${limit}`);
      assert.equal(clock.limited,false);
    }
  }
  const clock = createFramePacing(true);
  let now=0;
  function feed(ms, count) { for(let i=0;i<count;i++) clock.next(now+=ms,'auto',true,false); }
  feed(1000/60,60);
  feed(2000,1);
  feed(1000/60,120);
  assert.equal(clock.target,60);
  assert.equal(clock.limited,false);
  feed(32,100);
  assert.equal(clock.target,30);
  assert.equal(clock.limited,true);
  feed(1000/60,480);
  assert.equal(clock.target,30);
  assert.equal(clock.next(now+=60000,'auto',false,false),0);
  feed(1000/60,420);
  assert.equal(clock.target,30,'A pause must not satisfy the recovery window');
  feed(1000/60,420);
  assert.equal(clock.target,60);
  assert.equal(clock.limited,true,'Restore cadence before effects');
  feed(1000/60,480);
  assert.equal(clock.limited,false);
  const desktop=createFramePacing(false);
  for(let i=0;i<120;i++) assert.ok(desktop.next(i*1000/120,'30',true,false)>=0);
  const quality=createAdaptiveQuality({touch:true,pixelRatio:3});
  for(let i=0;i<2000;i++) quality.sample(1/60,false,'auto','native',allowAutoSamples(true,'native',100000));
  assert.equal(quality.aa,'fxaa');
  assert.equal(allowAutoSamples(true,'auto',2600000),false);
  assert.equal(allowAutoSamples(false,'native',4000000),true);
  assert.equal(requestedRenderScale('native',540,390,844,3,.64,true),3);
  assert.ok(requestedRenderScale('auto',540,390,844,3,.64,true)>=1.5);
  assert.equal(requestedRenderScale('auto',540,390,844,3,1,true),2.4);
  assert.deepEqual(ridingPreset('standard',true,4000000,true),{...graphicsPresets.economy,ripples:true});
  assert.equal(ridingPreset('standard',false,4000000,true),graphicsPresets.standard);
  const monitor = createFrameDiagnostics();
  const state=()=>({map:'yuehai',phase:'free',resolution:'native',display:'1170 × 2532 FXAA',limited:false,target:60});
  const saved=new Map(), store={getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)};
  const journal=createRideJournal(store,monitor,state);
  journal.record(10,'pause/stall');
  assert.equal(journal.sample(1000),false);
  journal.record(1100,'resume/controls');
  assert.equal(saved.size,1);
  const reloaded=createRideJournal(store,monitor,state);
  assert.match(reloaded.previous,/pause\/stall.*yuehai.*\n.*resume\/controls/);
  for(let i=0;i<100;i++) journal.sample(10000*i);
  assert.equal(saved.size,2);
  assert.equal(saved.get(previousRideKey),reloaded.previous);
  assert.equal(saved.get(rideJournalKey).split('\n').length,8);
  journal.record(1000100,'travel');
  journal.travel(1000110,'bloomsbury','prepare');
  journal.travel(1000200,'bloomsbury','build');
  journal.travel(1000500,'bloomsbury','buildings');
  assert.match(saved.get(rideJournalKey),/travel yuehai.*\n.*→ bloomsbury buildings$/);
  assert.equal(saved.get(rideJournalKey).split('\n').length,8);
  assert.ok(!saved.get(rideJournalKey).includes('prepare'));
  assert.doesNotThrow(()=>createRideJournal({...store,setItem(){throw Error('quota');}},monitor,state).sample(10));
  console.log('Touch frame caps, overload recovery, native AA and local ride diagnostics passed.');
}
const deadlines = { now:35, lastHud:0, lastMapAt:0, targetChanged:false, progressChanged:false,
  graphicsChanged:false, settingsOpen:false, mapOpen:false };
assert.deepEqual(presentationUpdates(deadlines), {hud:true, scene:true, map:false});
assert.deepEqual(presentationUpdates({...deadlines,mapOpen:true}), {hud:true, scene:false, map:true});
const timestamps = [];
const frame = { race, chase, courier:game.CampusCourier, campus:'szu', now:1000, dt:1/60, wallTime:1/60,
  roomRacing:false, freeRunning:true, chaseLocked:false, driveInput:{at(t){timestamps.push(t); return input;}},
  setTrialPaused(paused){race.paused=paused;}, clearInput(){} };
race.start();
advanceRideFrame(frame);
assert.equal(timestamps.length, 2);
assert.equal(timestamps[1], 1000);
advanceRideFrame({...frame, wallTime:2, dt:.16});
assert.ok(race.paused);
assert.equal(timestamps.length, 2);
console.log('Frame input timestamps, auto pause and independent view deadlines passed.');

const content = mapContent('szu');
const params = {mapId: 'szu', mapRevision:content.mapRevision, routeCode:routeRefForCourse(event).code};
assert.equal(content.key, 'szu@' + content.mapRevision);
assert.equal(activityRoute(params).event.id, event.id);
assert.ok(storyContent.route(params));
assert.equal(mapContent('szu', 'missing'), null);
assert.equal(activityRoute({...params, mapRevision:'missing'}), null);
assert.equal(storyContent.route({...params, mapId:'ucl'}), false);
assert.equal(storyContent.landmark({...params, landmarkId:'no-such-site'}), false);
assert.equal(storyContent.landmark({...params, landmarkId:game.courierLandmarks('szu')[0].id}), true);
let pending = null;
const prepareArrival = registerTravelActivity(race, {
  ready:()=>true, inRoom:()=>false, prepare:session.prepareTravel, arrive(){},
  getPending:()=>pending, setPending:value=>{pending=value;},
});
const before = race.gameplay.active;
assert.equal(race.gameplay.requestWithReason('travel', {destination:'szu', mapRevision:'missing'}).reason, 'map-revision-unavailable');
assert.equal(race.gameplay.requestWithReason('travel', {destination:'szu', targetCourseId:'missing'}).reason, 'route-unavailable');
assert.equal(race.gameplay.active, before);
const localTarget = content.courses.find(course => course.id !== race.event.id);
const sameMap = race.gameplay.request('travel', {destination:'szu', targetCourseId:localTarget.id});
assert.equal(race.event.id, localTarget.id, 'Same-map travel must select the requested course');
assert.deepEqual(race.gameplay.getResult(sameMap.attemptId).facts, {mapId:'szu',courseId:localTarget.id});
assert.equal(pending, null);
const station = race.gameplay.request('travel', {destination:'szu'});
assert.equal(race.gameplay.getResult(station.attemptId).facts.courseId, localTarget.id);
const londonTarget = mapContent('ucl').courses[1];
const travel = race.gameplay.request('travel', {destination:'ucl',targetCourseId:londonTarget.id});
assert.equal(travel.snapshot.mapRevision, mapContent('ucl').mapRevision);
assert.equal(pending.attemptId, travel.attemptId);
const cancelledArrival = prepareArrival(travel.attemptId, 'ucl');
race.gameplay.cancel(travel.attemptId, 'room-entered');
assert.equal(pending, null);
const retry = race.gameplay.request('travel', {destination:'ucl',targetCourseId:londonTarget.id});
assert.equal(prepareArrival(travel.attemptId, 'ucl'), null);
const arrive = prepareArrival(retry.attemptId, 'ucl');
assert.equal(race.event.id, localTarget.id, 'Course selection must wait for scene upload');
scenes.travel('ucl', false);
cancelledArrival(game.coursesByCampus.ucl[0]);
assert.equal(race.event.id, localTarget.id);
assert.equal(race.gameplay.active, retry);
arrive(game.coursesByCampus.ucl[0]);
assert.equal(race.event.id, londonTarget.id);
assert.deepEqual(race.gameplay.getResult(retry.attemptId).facts, {mapId:'ucl',courseId:londonTarget.id});
assert.equal(pending, null);
console.log('Versioned content, route/landmark dependencies, rejected requests and travel cancellation passed.');

const meshes = [];
const staging = {
  Mesh: class {
    constructor() { this.disposals = 0; meshes.push(this); }
    dispose() { this.disposals++; }
  },
  bake() { throw new Error('interrupted bake'); },
};
assert.throws(() => uploadRidingScene(staging, 'szu'), /interrupted bake/);
assert.ok(meshes.length > 0);
assert.ok(meshes.every(mesh => mesh.disposals === 1));
console.log('An interrupted upload released every staged mesh exactly once.');

{
  const canvas = { width: 1, height: 1 };
  const viewport = createViewport(canvas, true);
  let releases = 0;
  const fit = (w, h, time) => viewport.fit(w, h, 3, time, () => releases++);
  fit(390,844,0);
  fit(0,0,16);
  fit(844,844,32);
  fit(844,401,48);
  fit(844,390,64);
  assert.deepEqual([canvas.width,canvas.height,releases],[1170,2532,1]);
  fit(844,390,80);
  assert.deepEqual([canvas.width,canvas.height,releases],[2532,1170,2]);
  for (let i=0;i<10;i++) fit(844,391+i,96+i*16);
  assert.equal(releases,3,'Continuous changes still advance the viewport');
  viewport.suspend();
  assert.deepEqual([canvas.width,canvas.height],[1,1]);
  fit(390,844,300);
  assert.deepEqual([canvas.width,canvas.height,releases],[1170,2532,4]);
}

{
  const baseState = {
    ready: true,
    online: false,
    pendingCampus: false,
    settingsOpen: false,
    menuOpen: false,
    mapOpen: false,
    clipPlaying: false,
    schoolDialogue: false,
    storyDialogue: false,
    venueDialogue: false,
    chaseActive: false,
    chaseLocked: false,
    courierActive: false,
    dialogOpen: false,
    paused: false,
    documentHidden: false,
    phase: 'free',
    roomRacing: false,
  };
  const freeLocks = evaluateStageLocks(baseState);
  assert.equal(freeLocks.freeRunning, true);
  assert.equal(freeLocks.riding, true);
  assert.equal(freeLocks.driveEnabled, true);
  assert.equal(freeLocks.audioEnabled, true);
  assert.equal(freeLocks.venueAvailable, true);
  assert.equal(freeLocks.phoneAvailable, true);
  assert.equal(freeLocks.menuReady, true);
  assert.equal(freeLocks.seedAvailable, true);

  const menuLocks = evaluateStageLocks({ ...baseState, menuOpen: true });
  assert.equal(menuLocks.freeRunning, false);
  assert.equal(menuLocks.riding, false);
  assert.equal(menuLocks.driveEnabled, false);
  assert.equal(menuLocks.gamepadEnabled, false);
  assert.equal(menuLocks.audioEnabled, false);
  assert.equal(menuLocks.waterRunning, false);
  assert.equal(menuLocks.venueAvailable, false);

  const schoolDlgLocks = evaluateStageLocks({ ...baseState, schoolDialogue: true });
  assert.equal(schoolDlgLocks.freeRunning, true);
  assert.equal(schoolDlgLocks.phoneAvailable, false);
  assert.equal(schoolDlgLocks.menuReady, false);
  assert.equal(schoolDlgLocks.audioEnabled, false);

  const onlineRaceLocks = evaluateStageLocks({ ...baseState, online: true, roomRacing: true, phase: 'race' });
  assert.equal(onlineRaceLocks.freeRunning, false);
  assert.equal(onlineRaceLocks.riding, true);
  assert.equal(onlineRaceLocks.gamepadEnabled, true);
  assert.equal(onlineRaceLocks.seedAvailable, false);

  const keyBase = {
    code: 'KeyR',
    defaultPrevented: false,
    repeat: false,
    isComposing: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    isFormControl: false,
    isInteractiveButton: false,
    isDriveKey: false,
  };
  const hotBase = {
    ready: true,
    clipPlaying: false,
    anyDialogOpen: false,
    settingsOpen: false,
    pendingCampus: false,
    mapOpen: false,
    phoneOpen: false,
    phoneShowingMap: false,
    phoneMayOpen: true,
    venuePromptAvailable: false,
  };

  assert.equal(routeHotkey({ ...keyBase, code: 'Escape' }, { ...hotBase, phoneOpen: true, anyDialogOpen: true }).action, 'phone-back');
  assert.equal(routeHotkey({ ...keyBase, code: 'KeyM' }, { ...hotBase, phoneShowingMap: true, mapOpen: true }).action, 'phone-back');
  assert.equal(routeHotkey({ ...keyBase, code: 'KeyR' }, { ...hotBase, phoneShowingMap: true, mapOpen: true }).action, 'consume');
  const phoneMap = { ...hotBase, phoneOpen:true, phoneShowingMap:true, mapOpen:true, phoneMayOpen:false };
  for (const code of ['KeyR','KeyP','KeyM','KeyF','Escape','ShiftLeft','KeyW']) {
    const input = {...keyBase, code, shiftKey:true, isDriveKey:code === 'ShiftLeft' || code === 'KeyW'};
    assert.deepEqual(routeHotkey(input, phoneMap), {action:'consume',preventDefault:false,stopPropagation:true}, code);
  }
  for (const skip of ['isComposing','isFormControl','defaultPrevented','ctrlKey','altKey','metaKey']) {
    assert.equal(routeHotkey({...keyBase, [skip]:true}, phoneMap).action, 'none', skip);
  }
  assert.equal(routeHotkey({...keyBase, code:'ShiftLeft', isDriveKey:true, shiftKey:true}, hotBase).action, 'drive-press');
  assert.equal(routeHotkey({ ...keyBase, code: 'KeyT' }, hotBase).action, 'phone-toggle');
  assert.equal(routeHotkey({ ...keyBase, code: 'Escape' }, { ...hotBase, clipPlaying: true }).action, 'clip-stop');
  assert.equal(routeHotkey({ ...keyBase, code: 'KeyR' }, { ...hotBase, clipPlaying: true }).action, 'none');
  assert.equal(routeHotkey({ ...keyBase, code: 'Escape' }, { ...hotBase, anyDialogOpen: true }).action, 'none');
  assert.equal(routeHotkey({ ...keyBase, code: 'Escape' }, { ...hotBase, mapOpen: true }).action, 'close-map');
  assert.equal(routeHotkey({ ...keyBase, code: 'Escape' }, hotBase).action, 'open-menu');
  assert.equal(routeHotkey({ ...keyBase, code: 'KeyE' }, { ...hotBase, venuePromptAvailable: true }).action, 'venue-prompt');
  assert.equal(routeHotkey({ ...keyBase, code: 'KeyE' }, hotBase).action, 'none');
  assert.equal(routeHotkey({ ...keyBase, isFormControl: true }, hotBase).action, 'none');
  assert.equal(routeHotkey({ ...keyBase, code: 'Space', isInteractiveButton: true, isDriveKey: true }, hotBase).action, 'none');
  assert.deepEqual(routeHotkey({ ...keyBase, code: 'KeyW', isDriveKey: true }, hotBase), { action: 'drive-press', preventDefault: true, stopPropagation: false });
  assert.equal(routeHotkey({ ...keyBase, code: 'KeyV' }, hotBase).action, 'cycle-camera');
  assert.equal(routeHotkey({ ...keyBase, code: 'KeyM' }, hotBase).action, 'open-map');
  assert.equal(routeHotkey({ ...keyBase, code: 'KeyP' }, hotBase).action, 'pause-trial');
  assert.equal(routeHotkey({ ...keyBase, code: 'KeyF' }, hotBase).action, 'recover-trial');
  assert.equal(routeHotkey({ ...keyBase, code: 'KeyB' }, hotBase).action, 'ring-bell');

  const stack = createModalStack();
  stack.push('menu', 'home');
  stack.push('settings', 'menu');
  assert.equal(stack.depth, 2);
  assert.equal(stack.has('menu'), true);
  assert.deepEqual(stack.top(), { id: 'settings', origin: 'menu' });
  assert.deepEqual(stack.pop('menu'), { id: 'menu', origin: 'home' });
  assert.equal(stack.depth, 1);
  stack.clear();
  assert.equal(stack.depth, 0);
  console.log('Stage lock matrix, hotkey router and modal stack passed.');
}
