// @ts-check
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROAD_Y } from '../src/core/math.js';
import { setActiveCampus } from '../src/core/state.js';
import { mapDefinition } from '../src/data/maps.js';
import { mapVenuesFor,nearbyVenue } from '../src/data/map-venues.js';
import { campusId,revision } from '../src/data/yuehai.js';
import { liyuan,yuehaiTraffic } from '../src/data/yuehai-life.js';
import { courierLandmarks } from '../src/race/courier.js';
import { createGameplaySession } from '../src/race/gameplay-session.js';
import { createRoadsideShuttle } from '../src/ui/roadside-shuttle.js';
import { courseFrame,offsetVertex,trafficSources } from '../src/world/geometry.js';
import { createWorldQuery } from '../src/world/query.js';
import { getCampusProvider } from '../src/world/registry.js';
import { createPointRoadPlanner } from '../src/world/road-guidance.js';
import { buildRidingScene,coursesByCampus } from '../src/world/scene-builder.js';
import { networkForCampus } from '../src/world/seed-courses.js';
import { makeTrafficFormation,trafficPosition } from '../src/world/traffic.js';

const definition=mapDefinition(campusId,revision);
const provider=getCampusProvider(campusId,revision);
assert(provider?.shuttle && definition);
setActiveCampus(campusId);
buildRidingScene(campusId);
const query=createWorldQuery(campusId,revision);
/** @type {import('../src/world/maps/yuehai-shuttle.js').Shuttle} */
const shuttle=provider.shuttle;
const {arrival}=definition.display;
const network=networkForCampus(campusId,revision);
assert(network);
const gates=coursesByCampus[campusId].flatMap(/** @param {{gates:{name:string,p:number[]}[]}} event */ event=>event.gates);
/** @param {number[]} point @param {string} id */
function checkStop(point,id) {
  const [x,y,z]=point;
  assert(query.safeToRide(x,z,true)&&query.surfaceAt(x,z),id+' entrance must be rideable');
  assert(Math.abs(y-query.rideElevation(x,z)-ROAD_Y)<.001,id+' entrance height');
  for(const gate of gates) assert(Math.hypot(x-gate.p[0],z-gate.p[2])>10,id+' near gate '+gate.name);
  const planner=createPointRoadPlanner(network,point,query.trafficElevation);
  const line=planner.update(arrival.slice(),4).line;
  assert(line && line.length>2,id+' has no guided route from arrival');
  assert.deepEqual(line.at(-1),point);
  for(let i=1;i<line.length;i++) assert(gap(line[i-1],line[i])<=13,id+' has a navigation gap');
  if(['south-food','south-dorm','zhixin'].includes(id)) {
    const deck=line.filter(([u,,v])=>provider?.crossings.flyoverAt(u,v)!==null);
    assert(deck.length>=12,id+' must cross Baishi Road on a bridge');
  }
}

/** @param {readonly number[]} a @param {readonly number[]} b */
function gap(a,b) { return Math.hypot(a[0]-b[0],a[2]-b[2]); }

const venues=mapVenuesFor(campusId);
const deliveries=courierLandmarks(campusId,coursesByCampus,revision);
if(process.argv.includes('--browser')) await browserCheck();
assert(venues.length>=20&&venues.length<=30);
assert.equal(new Set(venues.map(v=>v.id)).size,venues.length);
assert.equal(deliveries.length,venues.length);
for(const venue of venues) {
  const site=deliveries.find(d=>d.id===venue.id);
  assert(site&&site.name===venue.name);
  assert.deepEqual([site.p[0],site.p[2]],venue.entry);
  checkStop([...site.p],site.id);
  assert.equal(nearbyVenue(campusId,site.p,0),venue);
  assert.equal(nearbyVenue(campusId,site.p,3),undefined);
  assert.equal(shuttle.nearby(site.p),undefined);
  assert(venue.items.length>0 && venue.items.every(item=>item.name&&item.reply&&item.enName&&item.enReply));
}
console.log(venues.length+' 个入口、闪送目的地及从南馆出发的路网导航通过');

let trips=0;
assert.equal(shuttle.stops.length,7);
for(const a of shuttle.stops) {
  assert(gap(a.platforms[0].p,a.platforms[1].p)>7);
  for(const platform of a.platforms) {
    checkStop(platform.p,a.id);
    assert.equal(shuttle.nearby(platform.p),a);
    assert.equal(nearbyVenue(campusId,platform.p),undefined);
  }
  for(const b of shuttle.stops) {
    const ride=shuttle.board(a.id,b.id);
    if(a===b) { assert.equal(ride,null);continue; }
    assert(ride&&ride.duration>0);
    assert.equal(shuttle.nearby(ride.waiting.p),a);
    assert(gap(ride.approach(ride.wait).p,ride.sample(0).p)<.25);
    assert(ride.approach(0).p.every(Number.isFinite));
    for(const leg of ride.legs) {
      const parked=ride.sample(leg.arrival+.3);
      assert(parked.parked && parked.stop===leg.stop);
      assert(gap(parked.p,parked.platform.p)<2.5);
      assert.deepEqual(parked.p,ride.sample(leg.arrival+liyuan.dwell-.1).p);
    }
    let previous=ride.sample(0);
    const step=.2;
    for(let t=step;t<=ride.duration;t+=step) {
      const state=ride.sample(t),[x,,z]=state.p;
      assert(query.safeToRide(x,z,true)&&query.surfaceAt(x,z),a.id+' → '+b.id+' at '+[x,z]);
      assert(gap(previous.p,state.p)/step<=35/3.6);
      assert(state.remaining<=previous.remaining+.01);
      previous=state;
    }
    assert.equal(ride.sample(ride.duration).stop,b);
    trips++;
  }
}
console.log(trips+' 条站间行程，双向候车、限速、停靠、门位及下车点通过');

function sessionTest() {
  const gameplay=createGameplaySession();
  const rider={position:arrival.slice(),heading:0,speed:0,travel:0};
  let paused=false,online=false,activeRevision=revision;
  const controller=createRoadsideShuttle({
    getService:()=>shuttle,getRevision:()=>activeRevision,getMapId:()=>campusId,
    getProfileId:()=>'personal',getRider:()=>rider,getPhase:()=>'free',isPaused:()=>paused,
    getGameplayActive:()=>gameplay.active,isOnline:()=>online,isAvailable:()=>true,
    isDialogOpen:()=>false,en:()=>false,panel(){},setPaused(value){paused=value;},
    locateRider(position,heading){ Object.assign(rider,{position,heading}); },
    clearInput(){},focusStage(){},resetView(){},controls(){},
    requestAttempt:(id,p)=>Boolean(gameplay.request(id,p)),
    finishAttempt(id,status,facts){assert(status==='completed');gameplay.finish(id,status,{stop:String(facts.stop)});},
    cancelAttempt:gameplay.cancel,
  });
  gameplay.register('campus-shuttle',controller.prepare);
  const request=()=>gameplay.request('campus-shuttle',{start:'ligong',end:'clinic'});
  assert.equal(request(),null);
  const origin=shuttle.stops[0].platforms[0].p;
  rider.position=origin;
  online=true;assert.equal(request(),null);online=false;
  assert(controller.prompt()?.label.includes('候车'));
  const ticket=request();
  assert(ticket&&controller.approaching);
  assert.equal(request(),null);
  controller.action();
  assert(controller.approaching);
  gameplay.setPaused(ticket.attemptId,true);
  const held=controller.approaching;
  controller.tick(15);
  assert.deepEqual(controller.approaching,held);
  gameplay.setPaused(ticket.attemptId,false);
  controller.tick(5);
  controller.action();
  assert(!controller.approaching);
  controller.tick(7);
  assert(gap(origin,rider.position)>15);
  controller.action();
  assert.equal(shuttle.nearby(rider.position)?.id,'clinic');
  assert(!controller.active && !gameplay.active);
  rider.position=origin;
  assert(request());controller.cancel();assert(!controller.active);
  assert(request());activeRevision='changed';controller.tick(.1);assert(!controller.active);
  activeRevision=revision;
  assert(request());controller.tick(5);controller.action();
  const trip=shuttle.board('ligong','clinic');
  assert(trip);
  controller.tick(trip.legs[0].arrival+.5);controller.action();
  assert.equal(shuttle.nearby(rider.position)?.id,'yuanping');
  rider.position=origin;
  assert(request());controller.tick(5);controller.action();controller.tick(trip.duration+.1);
  assert.equal(shuttle.nearby(rider.position)?.id,'clinic');
  assert(!controller.active);
}
sessionTest();

const traffic=trafficSources();
assert.equal(traffic.length,yuehaiTraffic.length);
for(const {path,lane,halfW,oneWay} of traffic) for(let d=0;d<path.length;d+=1.75) {
  for(const sign of oneWay?[1]:[1,-1]) {
    const [x,,z]=offsetVertex(courseFrame(path,d),sign*lane,0);
    assert(query.surfaceAt(x,z)&&!query.buildingAt(x,z,halfW),String([x,z]));
  }
}
let previous=0;
for(const mode of ['off','sparse','standard','rush']) {
  const formation=makeTrafficFormation(traffic,mode,'dc1-1-77',arrival.slice());
  if(mode==='off') { assert.equal(formation.length,0); continue; }
  assert(formation.length>previous);
  previous=formation.length;
  assert(formation.some(a=>a.kind==='car')&&formation.some(a=>a.kind==='ebike'));
  for(const actor of formation) {
    if(actor.oneWay) assert.equal(actor.direction,1);
    for(let t=-3;t<=2;t+=.25) {
      const pose=trafficPosition(actor,t);
      if(pose) assert(gap(pose.point,arrival)>30);
    }
  }
}
console.log('活动拒绝、候车暂停、上下车、切换修订、车流密度及发车保护通过');

async function browserCheck() {
  const {open}=await import('../lab/browser.mjs');
  const {call,close,evaluate,navigate,resize,shot,wait}=await open();
  const dir=resolve(import.meta.dirname,'../dist-v2/yuehai-p6');
  let touch=false;
  /** @param {string} selector */
  async function click(selector) {
    const el=JSON.stringify(selector);
    const point=await evaluate(`(async()=>{
      const b=document.querySelector(${el});
      if(!b||b.disabled) throw Error('Missing '+${el});
      b.scrollIntoView({block:'center',behavior:'instant'});
      await new Promise(requestAnimationFrame);
      const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      if(!r.width||!b.contains(document.elementFromPoint(x,y))) throw Error('Blocked '+${el});
      return {x,y};
    })()`);
    if(touch) {
      await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else for(const type of ['mousePressed','mouseReleased']) {
      await call('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
    }
  }
  /** @param {readonly number[]} pos */
  async function park(pos) {
    await evaluate(`(()=>{
      const r=f.race;
      Object.assign(r.rider,{position:${JSON.stringify(pos)},heading:1.55,speed:0,terrainContact:undefined});
      r.previousRiderPose=null;f.cameraRevision++;f.updateHud();
    })()`);
  }
  /** Do not open menus or disturb an active trip to check the HUD.
   * @param {...string} actions */
  async function checkHud(...actions) {
    const controls=['#miniButton',...actions];
    await wait(`(() => {
      if(document.querySelector('.yuehai-credit, [href*="openstreetmap" i]') ||
        /OpenStreetMap|Mapzen Terrain Tiles|ODbL 1\\.0/i.test(document.body.innerText))
        throw Error('Unexpected map attribution during Yuehai trip');
      return ${JSON.stringify(controls)}.every(selector=>{
        const el=document.querySelector(selector);
        if(!el||el.disabled)return false;
        const r=el.getBoundingClientRect();
        return r.width&&r.height&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      });
    })()`,2500);
  }
  try {
    for(const mobile of [false,true]) {
      touch=mobile;
      if(mobile) await resize(390,844,true);
      await navigate(pathToFileURL(resolve(dir,'index.html')).href,'window.__FORZERO__?.ready && window.__SIX_FRAME__?.skyUpdates>0');
      await evaluate('window.f=__FORZERO__;void 0');
      assert.equal(await evaluate('f.activeCampus'),campusId);
      const venue=deliveries.find(v=>v.id==='lychee');
      assert(venue);
      await click('#phoneToggle');
      await click('[data-app="venues"]');
      assert.equal(await evaluate('document.querySelectorAll("[data-venue]").length'),venues.length);
      await click('[data-venue="lychee"]');
      await wait('!phonePlace.hidden');
      await click('#phonePlace');
      await wait('!rideBanner.hidden&&rideTarget.textContent.includes("荔枝")');
      await checkHud('#rideLocation');
      await park(venue.p);
      await wait('!schoolBoard.hidden&&schoolBoard.textContent.includes("荔枝")');
      await checkHud('#schoolBoard');
      await click('#schoolBoard');
      await wait('venueDialog.open');
      await click('[data-venue-item="fruit"]');
      await wait('venueReceipt.textContent.includes("荔枝")');
      await click('#venueLeave');
      await wait('!venueDialog.open');
      await click('#menuButton');
      await click('#deliveryMenu');
      await click('#courierLaunch summary');
      assert.equal(await evaluate('courierDestination.options.length'),venues.length);
      await evaluate('courierDestination.value="south-library"');
      await click('#courierLaunchTarget');
      await wait('f.race.gameplay.active?.actionId==="courier"&&!rideBanner.hidden');
      // Delivery cues have no venue link. Check both lines of the cue and
      // the live controls on either side without interrupting the delivery.
      await checkHud('#menuButton','#rideLocation:disabled #rideTarget','#rideHint');
      await evaluate('window.ticket=f.race.gameplay.active.attemptId');
      const destination=deliveries.find(v=>v.id==='south-library');
      assert(destination);
      await park(destination.p);
      await wait('f.race.gameplay.getResult(ticket)?.status==="completed"&&!courierReview.hidden');
      if(!mobile) {
        await click('#expand');
        await wait('document.fullscreenElement===f.stage');
      }
      await park(shuttle.stops[0].platforms[0].p);
      await wait('!schoolBoard.hidden&&schoolBoard.textContent.includes("候车")');
      await checkHud('#schoolBoard');
      // The delivery receipt expires on wall time and moves the button up one row.
      // Check both layouts and take the click coordinates only after the move.
      await wait('rideBanner.hidden&&!schoolBoard.hidden&&schoolBoard.textContent.includes("候车")');
      await checkHud('#schoolBoard');
      await click('#schoolBoard');
      await wait('schoolDialog.open&&schoolActions.children.length===7');
      await click('#schoolActions button:first-child');
      await wait('f.race.gameplay.active?.actionId==="campus-shuttle"&&!schoolTrip.hidden');
      await click('#schoolPause');
      await wait('f.race.paused');
      await click('#schoolPause');
      await wait('!f.race.paused&&!schoolSkip.hidden&&schoolSkip.textContent==="上车"',35000);
      await checkHud('#schoolSkip','#schoolPause');
      await shot(resolve(dir,mobile?'shuttle-touch.png':'shuttle-fullscreen.png'));
      await click('#schoolSkip');
      await wait('schoolSkip.textContent==="跳过行程"&&f.race.rider.position[2]>-684');
      if(mobile) await resize(844,390,true);
      await checkHud('#schoolSkip','#schoolPause');
      await click('#schoolSkip');
      await wait('!f.race.gameplay.active&&schoolTrip.hidden&&schoolBoard.textContent.includes("元平")');
      assert.deepEqual(await evaluate('[issues,f.canvas.getContext("webgl2").getError(),f.race.phase]'),[[],0,'free']);
      if(!mobile) {
        await click('#expand');
        await wait('!document.fullscreenElement');
        await navigate('about:blank',"location.href==='about:blank'");
      }
    }
    console.log('窗口、全屏与离线触屏下的手机导航、荔枝领取、定点投递、候车、暂停、上下车及骑行控件遮挡检查通过');
  } catch(error) {
    await shot(resolve(dir,'shuttle-failure.png')).catch(()=>{});
    throw error;
  } finally { await close(); }
}
