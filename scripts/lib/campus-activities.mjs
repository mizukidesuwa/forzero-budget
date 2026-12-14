import assert from 'node:assert/strict';
import * as game from '../../src/test-exports.js';
import { courseFrame,offsetVertex } from '../../src/world/geometry.js';
import { commuteDistance } from '../../src/world/commute.js';
import { captureSimulationWorld } from '../../src/world/simulation-world.js';
import { createRideEnvironment } from '../../src/world/ride-environment.js';
import { createRideSimulation } from '../../src/simulation/ride.js';
import { districtSceneForMap, onlineChaseRules } from '../../src/data/modes.js';
import { chaseContact } from '../../src/race/chase-contact.js';
import { createWorldLifecycle } from '../../src/runtime/world-lifecycle.js';
import { registerChaseActivity } from '../../src/race/chase-activity.js';
import { registerCourierActivity } from '../../src/ui/courier-activity.js';
import { createRideSession } from '../../src/ui/ride-session.js';
import { mapDefinition } from '../../src/data/maps.js';
import { rideStreetWaypoints } from './verify-cycle-crossing.mjs';
import { driveFixedCourse } from './drive-fixed-course.mjs';

const saved=new Map();
game.setStorage({getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k),keys:()=>[...saved.keys()]});
game.setPreferences({...game.getPreferences(),soloBudget:'open',weather:'day',collision:false,traffic:'sparse',windSpeed:0});

const simulations=[];
function independentRides(id,event) {
  const world=captureSimulationWorld(id,event.mapRevision);
  const spec={world,event,vehicle:'bike',parts:{gears:'climb'},environment:createRideEnvironment(event,
    {weather:'rain',traffic:'standard',windSpeed:3,collision:true},null,null,{})};
  const drive={gas:true,steering:.027};
  const solo=createRideSimulation(spec);
  solo.advance(6,drive);
  assert.equal(solo.ticks,720);
  assert.ok(solo.rider.travel>10);
  simulations.push({spec,solo});
  const repeats=simulations.map(item=>createRideSimulation(item.spec));
  for(let i=0;i<360;i++){
    for(const sim of repeats)sim.advance(1/60,drive);
  }
  for(const [i,sim] of repeats.entries())assert.deepEqual(sim.rider,simulations[i].solo.rider);
  assert.equal(game.getActiveCampus(),id);
  return {ticks:solo.ticks,distance:solo.rider.travel,simultaneous:repeats.map(sim=>sim.rider.travel)};
}

function district(id,survey) {
  const scene=districtSceneForMap(id);
  const q=game.createWorldQuery(id);
  const net=game.networkForCampus(id);
  assert.equal(scene.mapRevision,q.mapRevision);
  const sites=[scene.start,...scene.zones].map(({x,z})=>{
    assert.ok(q.safeToRide(x,z,true)&&q.surfaceAt(x,z,true));
    const nearest=game.nearestNetworkNode(net,x,z,1);
    assert.ok(nearest);
    return nearest.id;
  });
  assert.equal(new Set(sites).size,5);
  const sight=(from,to)=>chaseContact(from,to,onlineChaseRules,q).visible;
  assert.ok(sight([scene.start.x,.04,scene.start.z],[scene.start.x+1,.04,scene.start.z]));
  const lot=survey.lots.find(l=>id==='whut'?l.form==='boxue':l.zone===(id==='gdut'?'G03':'Z02'));
  const blocked=game.getCampusProvider(id).getBuildings().find(b=>{
    if(b.name!==lot.name || b.height<2 || b.w>12) return false;
    const a=[b.x-b.w/2-2,.041,b.z],z=[b.x+b.w/2+2,.041,b.z];
    return q.safeToRide(a[0],a[2],true) && q.safeToRide(z[0],z[2],true) && !sight(a,z);
  });
  assert.ok(blocked,id+' occluder');
  if(id==='gdut')assert.equal(sight([survey.nodes.bridgeN[0],.04,survey.nodes.rampW[1]],
    [survey.nodes.bridgeN[0],5.64,survey.nodes.rampW[1]]),false);
  return {id:scene.sceneId,sites,obstruction:blocked.name};
}

function arrive(id) {
  const from=game.getActiveCampus();
  game.buildRidingScene(from);
  const old=game.worldState.ridingObstacles;
  const origin=game.campuses[from].arrival;
  const initial={campus:from},disposed=[];
  let reject=true;
  const lifecycle=createWorldLifecycle({initial,upload(campus) {
    assert.equal(campus,id);
    if(reject)throw Error('test upload rejection');
    return {campus};
  },dispose:scene=>disposed.push(scene)});
  const road=game.createWorldQuery(from);
  assert.throws(()=>lifecycle.travel(id,false),/test upload rejection/);
  assert.equal(lifecycle.current,initial);
  assert.equal(game.getActiveCampus(),from);
  assert.equal(game.worldState.ridingObstacles,old);
  assert.equal(disposed.length,0);
  assert.ok(road.safeToRide(origin[0],origin[2],true));
  const rider=game.makeCyclist(game.coursesByCampus[from][0],game.stockBike,'bike',null,road);
  for(let i=0;i<240;i++) game.moveCyclist(rider,{gas:true},game.PHYSICS_STEP,true,null,null,[],road);
  assert.ok(rider.travel>1);
  reject=false;
  assert.equal(lifecycle.travel(id,false).campus,id);
  assert.deepEqual(disposed,[initial]);
  assert.equal(game.worldState.ridingObstacles.region,id);
  return {from,restoredTravel:rider.travel,to:id};
}

function deliver(id,trial,survey) {
  const courier=game.CampusCourier;
  const controller=registerCourierActivity(trial,()=> 'Courier');
  const sites=game.courierLandmarks(id);
  assert.equal(sites.length,id==='whut'?12:id==='gdut'?12:14);
  assert.equal(new Set(sites.map(s=>s.id)).size,sites.length);
  const seen=[];
  for(const site of sites) {
    const [x,,z]=site.p;
    assert.ok(trial.worldQuery.safeToRide(x,z,true) && trial.worldQuery.surfaceAt(x,z,true),site.name);
    assert.equal(game.nearestCourierLandmark(id,x,z),site.name);
    seen.push(site.id);
  }
  const target=sites.find(s=>s.id===(id==='whut'?'hall':'east'));
  const points=(id==='whut'?survey.routes[0].nodes.slice(0,-1):survey.routes[0].nodes).map(n=>[survey.nodes[n][0],game.ROAD_Y,survey.nodes[n][1]]);
  points[points.length-1]=target.p;
  trial.rider.position=points[0];
  const start=()=>trial.gameplay.request('courier',{mapId:id,landmarkId:target.id}).attemptId;
  const first=start();
  trial.gameplay.cancel(first,'retry');
  assert.equal(courier.active,false);
  const attempt=start(),limit=courier.remaining;
  const ride=rideStreetWaypoints(points,trial.worldQuery,trial.event,id+' delivery',400,(rider,dt)=>{
    courier.tick(dt,rider,id,courier.elapsedMs);
  },8.8);
  const result=trial.gameplay.getResult(attempt);
  assert.equal(result?.status,'completed',JSON.stringify({id,ride,limit,result}));
  const {markers,tracks,mapRevision}=controller.lastReplay().segments[0];
  assert.equal(mapRevision,trial.event.mapRevision);
  assert.equal(markers.at(-1).type,'delivery');
  assert.equal(markers.at(-1).tMs,result.facts.timeMs);
  assert.ok(tracks[0].samples.length>100);
  const progress=courier.refreshProgress();
  assert.deepEqual(progress.discovered[id],[target.id]);
  if(id==='zzu')assert.deepEqual(progress.discovered.gdut,['east']);
  return {sites:seen,completed:target.name,limit,...ride,markers,samples:tracks[0].samples.length};
}

function chaseTrial(id,event) {
  const race=new game.TimeTrial(event);
  const chase=game.createShadowChase();
  registerChaseActivity(race,chase,game.networkForCampus);
  const session=createRideSession({race,clearInput(){}});
  const start=()=>race.gameplay.request('shadow-chase',session.timedContext('chase'));
  race.online=true;
  assert.ok(!start());
  race.online=false;
  const first=start().attemptId;
  assert.ok(race.gameplay.setPaused(first,true) && race.paused);
  assert.ok(race.gameplay.setPaused(first,false) && !race.paused);
  const second=start().attemptId;
  race.gameplay.cancel(first,'late');
  assert.equal(race.gameplay.active.attemptId,second);
  let probes=0;
  while(chase.isRunning() && probes<9000) {
    chase.tick(.1,race.rider);
    const [x,y,z]=chase.runnerPose.position;
    const q=race.worldQuery;
    const high=q.flyoverAt(x,z);
    assert.ok(high!==null && Math.abs(high-y)<.1 || q.safeToRide(x,z,true) && q.surfaceAt(x,z,true),JSON.stringify({id,x,y,z}));
    probes++;
  }
  assert.ok(!chase.isRunning() && probes>50,JSON.stringify({event:event.id,probes,phase:chase.phase}));
  const end=race.gameplay.getResult(second);
  assert.ok(['caught','escaped'].includes(end.facts.outcome));
  const caught=start().attemptId;
  for(let i=0;i<100 && chase.phase==='headstart';i++)chase.tick(.1,race.rider);
  race.rider.position=chase.runnerPose.position.slice();
  chase.tick(game.PHYSICS_STEP,race.rider);
  assert.equal(chase.phase,'caught');
  const count=chase.progress.attempts;
  chase.finishCaught();
  assert.equal(chase.progress.attempts,count);
  assert.equal(race.gameplay.getResult(caught).facts.outcome,'caught');
  const final=start().attemptId;
  session.exitLocalActivity('travel-started');
  assert.equal(race.gameplay.getResult(final).facts.reason,'travel-started');
  assert.equal(chase.active,false);
  assert.equal(race.gameplay.getResult(first).facts.reason,'replaced');
  return {event:event.id,probes,firstOutcome:end.facts.outcome,contact:chase.progress.attempts};
}

export function commuteChecks() {
  for(const id of ['szu','ucl','shunde','shunde2','gdut','zzu','whut']) {
    game.setActiveCampus(id);
    game.buildRidingScene(id);
    const query=game.createWorldQuery(id);
    const formation=mode=>game.makeTrafficFormation(game.trafficSources(),mode,'free:'+id);
    const [none,light,normal,rush]=['off','sparse','standard','rush'].map(formation);
    assert.equal(none.length,0);
    assert.ok(light.length>0 && normal.length>light.length && rush.length>normal.length);
    assert.deepEqual(formation('rush'),rush);
    let positions=0,stops=0;
    for(const line of game.commuters) {
      for(let d=0;d<line.path.length;d++) for(const sign of [-1,1]) {
        const [x,,z]=offsetVertex(courseFrame(line.path,d),sign*line.lane,0);
        assert.ok(query.safeToRide(x,z,true) && query.surfaceKindAt(x,z)!=='grass',id+' '+line.kind+' '+d);
        positions++;
      }
      if(line.kind==='shuttle') {
        const actor={...line,start:0,direction:1},table=line.timetable.times;
        const stop=table.find((s,i)=>s.distance===table[i-1]?.distance);
        assert.ok(stop);
        assert.equal(commuteDistance(actor,stop.time-3),commuteDistance(actor,stop.time-1));
        stops++;
      }
    }
    assert.ok(positions>0);
    if(id==='gdut'||id==='zzu') assert.ok(stops>0);
    for(const clock of [-3,-.005,0,.25,.499,1.999,12.124,72.496,290.333,1440.499]) {
      for(const actor of rush) {
        const pose=game.trafficPosition(actor,clock);
        if(!pose) continue;
        const [x,,z]=pose.point;
        assert.ok(game.trafficCandidates(rush,clock,x,z,10).includes(actor),id+' '+clock);
        if(actor.timetable) assert.equal(actor.offset*actor.direction<0,id==='ucl');
      }
    }
    console.log(id,{light:light.length,standard:normal.length,rush:rush.length,positions,stops});
  }
}

function testTraffic(id,trial) {
  const all=game.cityVehicles;
  const formation=mode=>game.makeTrafficFormation(all,mode,id,trial.event.spawn,3,trial.event.heading);
  const actors=formation('standard'),sparse=formation('sparse');
  assert.equal(formation('off').length,0);
  assert.ok(actors.length>sparse.length && sparse.length>0);
  let checks=0;
  for(const actor of actors) {
    assert.ok(actor.direction*actor.offset>0);
    for(let t=0;t<120;t+=.5) {
      const pose=game.trafficPosition(actor,t);
      if(!pose || pose.opacity<.7) continue;
      const [x,,z]=pose.point;
      assert.ok(trial.worldQuery.surfaceAt(x,z,true) && trial.worldQuery.safeToRide(x,z,true),JSON.stringify({id,x,z}));
      checks++;
    }
  }
  const van=actors.find(a=>game.trafficPosition(a,0)?.opacity===1);
  const [x,y,z]=game.trafficPosition(van,0).point;
  const collide=enabled=>game.resolveVehicleCollisions(trial.rider,x,z,y,0,()=>true,[van],trial.worldQuery,enabled,[],0);
  assert.deepEqual(collide(false),[x,z,false]);
  assert.notDeepEqual(collide(true).slice(0,2),[x,z]);
  return {standard:actors.length,sparse:sparse.length,checks};
}

function recovery(id,trial,survey) {
  const q=trial.worldQuery;
  let start;
  for(const bank of survey.lakes) for(const [u,v] of bank) {
    for(let dx=-4;dx<=4&&!start;dx++)for(let dz=-4;dz<=4&&!start;dz++){
      const x=u+dx,z=v+dz;
      if(q.safeToRide(x,z,true) && q.waterHazardAt(x+.35,z))start=[x,game.ROAD_Y,z];
    }
  }
  assert.ok(start);
  const splash=()=>{
    trial.rider.position=start.slice();trial.rider.heading=0;trial.rider.speed=6;
    for(let i=0;i<16 && !trial.freeHazardNotice && !trial.rejoinReason;i++) trial.step({gas:true});
  };
  splash();
  assert.match(trial.freeHazardNotice?.text??'',/落水/);
  assert.ok(q.safeToRide(trial.rider.position[0],trial.rider.position[2],true));
  trial.freeHazardNotice=null;
  trial.start();
  while(trial.phase==='count')trial.step();
  const first=trial.attemptId;
  const {p,f}=trial.event.gates[1];
  trial.rider.position=game.add(p,f);
  trial.recordCheckpoint(game.subtract(p,f));
  assert.ok(trial.missedGate && trial.nextGate===0);
  splash();
  assert.equal(trial.rejoinReason,'落水');
  assert.ok(trial.elapsed>1000 && !trial.missedGate);
  const penalty=trial.elapsed;
  trial.start();
  assert.notEqual(trial.attemptId,first);
  assert.equal(trial.gameplay.getResult(first).status,'cancelled');
  assert.ok(trial.elapsed===0 && trial.nextGate===0);
  trial.freeRide();
  return {entry:start,penalty};
}

function records(id,event) {
  const budget=new game.TimeTrial(event);
  budget.setBike(game.buildBike('stock','short','control','stock','burst'));
  assert.equal(game.soloBudget(budget,400).over,160);
  assert.equal(budget.start(undefined,{storyBudget:400}),false);
  assert.equal(budget.gameplay.active,null);
  let archived,friend;
  const records=[];
  for(const mode of ['personal','illegal','practice','challenge','ai','online','friend']) {
    const trial=new game.TimeTrial(event);
    const environment={...trial.captureStartEnvironment(),weather:'rain',trafficSeed:'607'};
    const parts={tyres:'stock',gears:'short',brakes:'stock',frame:'stock',sprint:'burst'};
    const prev=archived && saved.get(archived);
    if(mode==='illegal') trial.setBike(game.buildBike('stock','stock','stock','stock','rocket'));
    if(mode==='ai')Object.assign(trial,{raceMode:'team',aiCount:3});
    if(mode==='online')trial.online=true;
    if(mode==='friend')trial.opponent=friend;
    if(mode==='challenge')assert.notEqual(trial.start(undefined,{mode:'challenge',launch:{vehicle:'bike',parts,environment},
      snapshot:{challengeId:id+'-rain',participantId:'test',budgetLimit:400}}),false);
    else if(mode==='practice')assert.notEqual(trial.startPractice(2,4),false);
    else assert.notEqual(trial.start(),false);
    const attempt=trial.attemptId;
    const run=driveFixedCourse(trial,game,{limitSeconds:300});
    const result=trial.gameplay.getResult(attempt);
    assert.equal(result?.status,'completed',id+mode);
    const facts=result.facts;
    const eligible=mode==='personal'||mode==='friend';
    assert.equal(facts.personalEligible,eligible,mode);
    assert.equal(facts.challengeEligible,mode==='challenge');
    assert.equal(facts.illegal,mode==='illegal');
    assert.equal(facts.hasAi,mode==='ai');
    assert.equal(facts.completion,mode==='practice'?'practice':'full');
    if(!eligible)assert.equal(saved.get(archived),prev);
    if(mode==='personal') {
      archived=game.checkpointRecordKey(event,'bike',run.environment);
      assert.ok(saved.has(archived));
      assert.equal(game.loadBest(event,'bike',run.environment).time,run.time);
      const ghost=game.readGhostFile(JSON.stringify(game.makeGhostFile(event,run,{name:'Campus test',paint:'classic'})));
      assert.equal(ghost.course.mapRevision,event.mapRevision);
      assert.equal(ghost.course.layout,game.ghostCourseKey(event));
      friend=game.loadFriendGhost(ghost,id).opponent;
      for(const change of [{layout:'00000000'},{mapRevision:id+'-0'}]) {
        assert.throws(()=>game.loadFriendGhost({...ghost,course:{...ghost.course,...change}},id),/布局/);
      }
      assert.ok(game.bestCourseAchievement(event));
    }
    if(mode==='practice')assert.equal(trial.practiceBest.size,1);
    else {
      assert.ok(run.replayRecord.segments[0].tracks[0].samples.length>100);
      assert.equal(run.replayRecord.segments[0].mapRevision,event.mapRevision);
      if(facts.illegal||facts.hasAi||facts.challengeEligible)assert.throws(()=>game.makeGhostFile(event,run,{}),/影子/);
      if(mode==='friend') {
        for(let ms=0;ms<Math.min(friend.time,run.time);ms+=500) {
          for(const track of [friend,run])assert.ok(game.replayAt(track,ms,id).position.every(Number.isFinite));
        }
        assert.equal(saved.get(archived),prev);
      }
    }
    records.push({mode,ms:facts.timeMs,personal:eligible,medal:eligible?game.medalName(event,run.time,'bike'):null,
      samples:run?.samples.length,segments:run?.replayRecord.segments.length,weather:trial.rideEnvironment?.weather});
  }
  return {archived,records};
}

export function campusActivities(id) {
  const travel=arrive(id);
  const survey=game.getCampusProvider(id).getCampusPlan();
  const events=game.coursesByCampus[id];
  const data={travel,mapRevision:mapDefinition(id).mapRevision,district:district(id,survey),simulation:independentRides(id,events[0])};
  for(const test of [testTraffic,recovery,deliver]){
    const result=test(id,new game.TimeTrial(events[0]),survey);
    data[test.name]=result;
    console.log(id,test.name,JSON.stringify(result));
  }
  data.chases=[events[0],events[2],events[4],events.at(-1)].map(event=>chaseTrial(id,event));
  console.log(id,JSON.stringify(data.chases));
  data.trailSimulation=independentRides(id,events.at(-1));
  data.scores=records(id,events[0]);
  console.log(id,JSON.stringify(data.scores));
  return data;
}
