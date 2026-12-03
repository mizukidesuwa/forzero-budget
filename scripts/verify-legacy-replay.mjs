import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { installHarbor } from './fixtures/harbor-map.mjs';
import { bindGameplayProfile, setGameplayProfileId } from '../src/core/gameplay-profiles.js';
import { mapDefinition } from '../src/data/maps.js';
import { createGameplaySession } from '../src/race/gameplay-session.js';
import { replayFromArchivedGhost } from '../src/replay/ghost-replay.js';
import { open } from '../src/replay/replay-player.js';
import { registerCourierActivity } from '../src/ui/courier-activity.js';
import {
  buildRidingScene, createWorldQuery, getActiveCampus, makeCyclist, makeGhostFile, moveCyclist, neutralDrive, PHYSICS_STEP,
  resolveMap, setActiveCampus, setStorage, stockBike, worldState,
} from '../src/test-exports.js';
import { CampusCourier, courierLandmarkAt } from '../src/race/courier.js';

const ref=installHarbor({height:4.952});
const time=4000.123;
const spl=[500.015,2200.546,time];
const ghost=makeGhostFile(ref.course,{
  time,splits:spl,vehicle:'bike',score:{mapRevision:ref.course.mapRevision,rulesRevision:'2.6.6'},samples:[
    [0,18,.5,0,0,0,0,0], [2000,42,.5,0,0,10,24,0], [time,83,.5,0,0,10,65,0],
  ],
},{name:'Harbor archive',paint:'classic'});
assert.equal(ghost.course.mapRevision,'1');
installHarbor({mapRevision:'2',height:9,rotation:Math.PI/2,barrierX:170});
setActiveCampus('harbor');
buildRidingScene('harbor');
const active=createWorldQuery('harbor');
const historic=replayFromArchivedGhost(JSON.stringify(ghost),'harbor-old');
const player=open(historic,resolveMap);
assert.equal(player.record.matchId,'ghost-harbor-old');
assert.equal(player.record.result.timeMs,time);
assert.deepEqual(player.record.result.splitsMs,spl);
assert.equal(player.seek(2000).positions[0].sample.y,5.452);
assert.equal(player.seek(0).view.map.mapRevision,'1');
assert.notDeepEqual(player.seek(0).view.map.projection(320,240).project([42,0,0]),
  resolveMap('harbor','2').projection(320,240).project([42,0,0]));
assert.equal(active.rideElevation(42,0),9);
assert.equal(getActiveCampus(),'harbor');
assert.equal(mapDefinition('harbor').mapRevision,'2');
assert.ok(active.buildingAt(170,0));
const cyclist=makeCyclist({campus:'harbor',spawn:[167,.041,0],heading:0},stockBike,'bike',null,active);
cyclist.speed=8;
for (let tick=0;tick<120;tick++) moveCyclist(cyclist,{...neutralDrive,gas:true},PHYSICS_STEP,false,null,null,[],active);
assert.ok(cyclist.position[0]<170 && cyclist.position[1]>9,'The active rider still stops at the active barrier');

const missing={...ghost,course:{...ghost.course,mapRevision:'missing'}};
const missingPlayer=open(replayFromArchivedGhost(JSON.stringify(missing),'missing'),resolveMap);
assert.deepEqual(missingPlayer.seek(time).view.requiredMap,{mapId:'harbor',mapRevision:'missing'});
assert.equal(missingPlayer.seek(time).positions.length,0);
assert.equal(missingPlayer.record.result.timeMs,time);
assert.deepEqual(missingPlayer.record.result.splitsMs,spl);
installHarbor({mapRevision:'missing',height:4.952,makeCurrent:false});
const reinstalled=open(replayFromArchivedGhost(JSON.stringify(missing),'missing'),resolveMap);
assert.equal(reinstalled.seek(2000).positions[0].sample.y,5.452);
assert.equal(active.rideElevation(42,0),9);

const mismatch={...ghost,course:{...ghost.course,layout:'00000000'}};
assert.equal(replayFromArchivedGhost(JSON.stringify(mismatch),'invalid').segments[0].tracks.length,0);
const unversioned={...ghost,course:{...ghost.course}};
delete unversioned.course.mapRevision;
assert.equal(replayFromArchivedGhost(JSON.stringify(unversioned),'unknown').result.mapRevisionKnown,false);
const {szu}=JSON.parse(await readFile(new URL('./fixtures/map-regression.json',import.meta.url),'utf8'));
const legacy=open(replayFromArchivedGhost(JSON.stringify(szu.ghost),'published-szu'),resolveMap);
assert.equal(legacy.segments[0].view?.mapRevision??legacy.segments[0].map?.mapRevision,'2.6.6');
assert.equal(legacy.record.result.timeMs,szu.ghost.run.time);
assert.equal(legacy.record.segments[0].tracks.length,1);

setActiveCampus('szu');
buildRidingScene('szu');
const storage=new Map();
setStorage({getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)});
const task='wenshan-lakeside';
const landmark=courierLandmarkAt('szu',task,'2.6.6');
const clock=()=>Math.round(performance.now());
const race={phase:'free',rider:{position:[landmark.p[0]+12,landmark.p[1],landmark.p[2]],vehicle:'bike',bike:stockBike},gameplay:createGameplaySession()};
worldState.race=race;
const courier=registerCourierActivity(race,()=>'Delivery QA');
assert.equal(race.gameplay.request('courier',{landmarkId:task,mapRevision:'wrong'}),null);
const first=race.gameplay.request('courier',{landmarkId:task});
CampusCourier.tick(.25,race.rider,'szu',clock());
race.rider.position=[...landmark.p];
CampusCourier.tick(.25,race.rider,'szu',clock());
const delivered=race.gameplay.getResult(first.attemptId);
assert.deepEqual(delivered.facts,{landmarkId:task,timeMs:500,mapId:'szu'});
const courierReplay=open(courier.lastReplay(),resolveMap);
assert.equal(courierReplay.record.matchId,first.attemptId);
assert.equal(courierReplay.seek(499).markers.length,0);
assert.equal(courierReplay.seek(500).markers[0].label,'已送达');
assert.deepEqual(courierReplay.seek(500).positions[0].sample,{tMs:500,x:landmark.p[0],y:landmark.p[1],z:landmark.p[2]});
setGameplayProfileId('courier-test');
assert.equal(courier.lastReplay(),null,'Another profile cannot read the completed courier record');
const second=race.gameplay.request('courier',{landmarkId:task,profileId:bindGameplayProfile().id});
race.gameplay.cancel(second.attemptId,'test-cancel');
assert.equal(courier.lastReplay(),null);
setGameplayProfileId('personal');
assert.equal(courier.lastReplay().matchId,first.attemptId);

const standalone=spawnSync(process.execPath,['--input-type=module','-e',`
  import assert from 'node:assert/strict';
  import {registerHooks} from 'node:module';
  registerHooks({resolve(specifier,context,next){
    if (/career-runner|career-runtime|story-package|district-chase|time-trial/.test(specifier)) throw Error('Unwanted concrete runtime '+specifier);
    return next(specifier,context);
  }});
  const {open}=await import('./src/replay/replay-player.js');
  const record={schemaVersion:1,matchId:'delivery',mode:'courier',rulesRevision:'courier-delivery-v1',
    participants:[{participantId:'rider',name:'Courier'}],
    segments:[{segmentId:'delivery',mapId:'szu',mapRevision:'2.6.6',startMs:0,endMs:500,tracks:[],
      markers:[{type:'delivery',label:'已送达',participantId:'rider',tMs:500}]}],result:{timeMs:500}};
  assert.equal(open(record,()=>null).seek(500).markers[0].label,'已送达');
  await import('./src/ui/courier-activity.js');
`],{encoding:'utf8'});
assert.equal(standalone.status,0,standalone.stderr);
// Free-roam multi-order CampusCourier: 3 distinct orders, out-of-order completion, collision & jolt penalties with cooldown
{
  const freeRace = { phase: 'free', rider: { position: [0, 0, 0], vehicle: 'bike', bike: stockBike, collisionCount: 0, contactImpulse: 0 } };
  worldState.race = freeRace;
  assert.equal(CampusCourier.start('szu', freeRace.rider.position, freeRace.rider), true);
  const initialOrders = CampusCourier.activeOrders();
  assert.equal(initialOrders.length, 3);
  assert.equal(new Set(initialOrders.map(order => order.id)).size, 3, 'Free courier spawns 3 distinct orders');

  // Heavy jolt & collision penalties obey cooldown
  const beforeJolt = CampusCourier.remaining;
  freeRace.rider.contactImpulse = .9;
  CampusCourier.tick(.1, freeRace.rider, 'szu', clock());
  assert.ok(beforeJolt - CampusCourier.remaining >= 1.5, 'Heavy jolt deducts courier time');
  const afterJolt = CampusCourier.remaining;
  freeRace.rider.collisionCount = 1;
  CampusCourier.tick(.1, freeRace.rider, 'szu', clock());
  assert.ok(afterJolt - CampusCourier.remaining < .5, 'Penalty cooldown prevents immediate double deduction');

  // Deliver the 3rd order out of order and verify replacement keeps 3 active distinct orders
  const thirdOrder = initialOrders[2];
  freeRace.rider.contactImpulse = 0;
  freeRace.rider.position = [...thirdOrder.p];
  CampusCourier.tick(.1, freeRace.rider, 'szu', clock());
  assert.equal(CampusCourier.deliveries, 1);
  assert.equal(CampusCourier.streak, 1);
  const afterDelivery = CampusCourier.activeOrders();
  assert.equal(afterDelivery.length, 3);
  assert.equal(new Set(afterDelivery.map(order => order.id)).size, 3);
  assert.ok(!afterDelivery.some(order => order.id === thirdOrder.id), 'Delivered order is replaced by a fresh landmark');
  CampusCourier.stop(false);
}

console.log('Archived ghost replay preserves exact timing, old projection and height, and active collisions. Independent courier replay, multi-order, delivery marker and profile isolation passed.');
