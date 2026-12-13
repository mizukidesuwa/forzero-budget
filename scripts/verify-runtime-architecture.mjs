import { uploadRidingScene } from '../src/render/scene-upload.js';
import { registerTravelActivity } from '../src/runtime/travel-activity.js';
import { activityRoute, mapContent, storyContent } from '../src/runtime/content-catalog.js';
import { routeRefForCourse } from '../src/world/route-resolver.js';
import { createWorldLifecycle } from '../src/runtime/world-lifecycle.js';
import { frameTime, advanceRideFrame } from '../src/runtime/ride-frame.js';
import { createFrameDiagnostics } from '../src/runtime/frame-diagnostics.js';
import { createAdaptiveQuality, requestedRenderScale } from '../src/data/display-resolution.js';
import { presentationUpdates } from '../src/ui/presentation-updates.js';
import { captureSimulationWorld } from '../src/world/simulation-world.js';
import { createRideSimulation } from '../src/simulation/ride.js';
import { createRideEnvironment } from '../src/world/ride-environment.js';
import assert from 'node:assert/strict';
import * as game from '../src/test-exports.js';
import { registerChaseActivity } from '../src/race/chase-activity.js';
import { resultPolicy } from '../src/race/result-policy.js';
import { createRideSession } from '../src/ui/ride-session.js';

const store = new Map();
game.setStorage({ getItem:key => store.get(key) ?? null, setItem:(key, value) => store.set(key, value), removeItem:key => store.delete(key) });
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
registerTravelActivity(race, {
  ready:()=>true, inRoom:()=>false, prepare:session.prepareTravel, arrive(){},
  getPending:()=>pending, setPending:value=>{pending=value;},
});
const before = race.gameplay.active;
assert.equal(race.gameplay.requestWithReason('travel', {destination:'szu', mapRevision:'missing'}).reason, 'map-revision-unavailable');
assert.equal(race.gameplay.requestWithReason('travel', {destination:'szu', targetCourseId:'missing'}).reason, 'route-unavailable');
assert.equal(race.gameplay.active, before);
const travel = race.gameplay.request('travel', {destination:'ucl'});
assert.equal(travel.snapshot.mapRevision, mapContent('ucl').mapRevision);
assert.equal(pending.attemptId, travel.attemptId);
race.gameplay.cancel(travel.attemptId, 'room-entered');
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
