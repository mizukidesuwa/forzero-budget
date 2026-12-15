import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import * as game from '../src/test-exports.js';
import { daySummary,schoolActions,scheduleDay,schoolDay,whutStory } from '../src/data/whut-day.js';
import { campusEvents,nearbyEvents,newDiary,recordEvent,outing,reply,ruleText } from '../src/data/whut-events.js';
import { createCareerRuntime } from '../src/ui/career-runtime.js';
import { createWhutSession } from '../src/ui/whut-session.js';
import { createGameplaySession } from '../src/race/gameplay-session.js';
import { trafficAtMinute,schoolRush } from '../src/data/commute.js';
import { sessionSeed,tideAt } from '../src/data/traffic-session.js';
import { answerMessage,chats,checkMessages,incoming,letter } from '../src/data/whut-messages.js';
import {schoolPhone} from '../src/ui/whut-phone.js';
import {smallTalk} from '../src/data/whut-chats.js';
import {lifeEvents} from '../src/data/whut-life.js';
import {lessonPhase,courseFor,courses,studyOptions,canStudy,usefulStop} from '../src/data/whut-schedule.js';
import {schoolClock,schoolTime,rollSeconds,prepareDay,updateAgenda} from '../src/data/whut-agenda.js';
import { englishSchoolMessage } from '../src/data/whut-english.js';
import { whut } from '../src/data/whut.js';
import { transitSites } from '../src/world/geometry.js';
import { arcade,arcadePose } from '../src/data/whut-arcade.js';
import { standingRider } from '../src/ride/models.js';
import everyday from '../src/data/everyday-rider.cjs';
import { campusLayout } from '../src/world/maps/campuses/layout.js';
import { rideWeather } from '../src/data/weather.js';
import { emitSpeedBump,emitUnderpass } from '../src/world/assets/index.js';
import { boardShuttle } from '../src/world/school-shuttle.js';
import { loadStoryPackage } from '../src/race/story-package.js';
import { createVenueLedger, mapVenuesFor, nearbyVenue, recordVenuePurchase, venueLedgerSummary } from '../src/data/map-venues.js';
import { createVenueController } from '../src/ui/venue-controller.js';
import { localModel } from '../src/world/assets/local-model.js';

const out=resolve(process.argv.find(s=>s.startsWith('--out='))?.slice(6)??'dist-v2/whut-5.6.1-checks');
const id='whut',provider=game.getCampusProvider(id);
game.setActiveCampus(id);
game.buildRidingScene(id);
const q=game.createWorldQuery(id),graph=provider.buildNetwork();
const content={localActions:schoolActions,apps:['schedule','map','messages'],map:(map,revision)=>map===id&&revision==='whut-1',
  landmark:spec=>game.courierLandmarks(id).find(l=>l.id===spec.landmarkId)};
const days=[];
const {upcomingTurn}=await import('../src/world/school-directions.js');
const junctions={a:[20,0],b:[65,0],c:[65,40],d:[120,40]};
const turns=(x,speed)=>upcomingTurn(junctions,['a','b','c','d'],[x,0,0],speed);
assert.equal(turns(0,5),null);
assert.deepEqual(turns(0,15),{turn:Math.PI/2,distance:65,now:false});
assert.equal(turns(15,5).distance,50);
assert.deepEqual(upcomingTurn(junctions,['b','c','d'],[58,0,0],7),{turn:Math.PI/2,distance:7,now:true});
assert.deepEqual(upcomingTurn(junctions,['c','d'],[65,0,5],7),{turn:-Math.PI/2,distance:35,now:false});
assert.equal(upcomingTurn(junctions,['d'],[100,0,40],15),null);
assert.equal(rollSeconds(schoolDay.morning),210);
assert.equal(schoolTime(schoolDay.morning,210,false),schoolDay.deadline);
for(const n of [0,48,209,210,290,391]){
  const skipped=schoolTime(schoolDay.morning,n,false);
  let riding=schoolDay.morning;
  for(let i=0;i<n*60;i++)riding=schoolTime(riding,1/60,false);
  assert.ok(Math.abs(skipped-riding)<1e-6);
}
for(let day=0;day<28;day++) {
  const schedule=scheduleDay(day,42070);
  assert.deepEqual(schedule,scheduleDay(day,42070));
  assert.ok(!(schedule.regular&&schedule.extra));
  assert.equal(schedule.meeting!=='none',schedule.regular||schedule.extra);
  const story=loadStoryPackage(whutStory(schedule),content);
  assert.equal(story.chapters[0].entry,'roam');
  assert.equal(story.schemaVersion,2);
  assert.equal(story.version,'4');
  assert.throws(()=>loadStoryPackage(story,{...content,localActions:undefined}),/校内任务/);
  assert.notEqual(daySummary(schedule,{again:'last'},{late:true}),daySummary(schedule,{},{late:false}));
  days.push(schedule);
}
for(let i=0;i<28;i+=7)assert.equal(days.slice(i,i+7).filter(d=>d.regular).length,1);
assert.equal(new Set(days.map(d=>d.meeting)).size,5);
assert.ok(days.some(d=>d.cancelled)&&!days[0].cancelled);
{
  const day=days[0],log=newDiary();
  const phase=t=>lessonPhase(day,log,t);
  assert.deepEqual([479,480,485,485.01,539.99,540,1200].map(phase),
    ['upcoming','roll','roll','late','late','absent','absent']);
  for(const minute of [480,485,539.99]){
    updateAgenda(day,log,minute,1,{});
    assert.ok(!nearbyEvents(day,log,minute,()=>0).some(e=>e.id==='missed0'));
    assert.ok(!log.mail.seen.includes('missed0'));
  }
  const attended=newDiary(log,true);
  attended.done.class=day.day;
  updateAgenda(day,attended,540,2,{});
  assert.equal(lessonPhase(day,attended,540),'attended');
  assert.ok(!attended.mail.seen.includes('missed0'));
  const cancelled={...day,cancelled:true},off=newDiary();
  updateAgenda(cancelled,off,480,1,{});
  assert.equal(lessonPhase(cancelled,off,480),'cancelled');
  updateAgenda(cancelled,off,708,2,{});
  assert.ok(off.mail.seen.includes('cancelled')&&!off.mail.seen.includes('missed0'));
  assert.equal(off.skipped.class,undefined);
  log.active='roll0';
  updateAgenda(day,log,540,2,{});
  assert.equal(log.active,'');
  assert.equal(log.skipped.class,0);
  assert.equal(log.mail.letters.find(m=>m.id==='seat').status,'expired');
  const resumed=newDiary(log,true);
  updateAgenda(day,resumed,721,3,{});
  assert.equal(resumed.mail.letters.filter(m=>m.id==='missed0').length,1);
  assert.ok(resumed.mail.seen.includes('lunch'));
  assert.match(daySummary(day,{},{diary:resumed}),/缺勤/);
  assert.equal(lessonPhase(days[1],newDiary(resumed),475),'upcoming');
}
assert.equal(courses.length,8);
assert.equal(new Set(courses.map(c=>c.id)).size,8);
assert.equal(lifeEvents.length,50);
assert.equal(lifeEvents.filter(e=>e.rare).length,10);
assert.equal(smallTalk.length+chats.length,50);
assert.equal(new Set([...smallTalk,...lifeEvents].map(e=>e.id)).size,93);
for(const c of courses){
  const day=scheduleDay(1,7,c.id);
  assert.equal(day.course.node,c.node);
  assert.ok(whut.nodes[c.node]&&content.landmark({landmarkId:c.place}));
  const story=loadStoryPackage(whutStory(day),content);
  assert.equal(story.schedule[0].place.landmarkId,c.place);
  const point=id=>[whut.nodes[id][0],0,whut.nodes[id][1]];
  const phone=schoolPhone({day,story,point,diary:newDiary(),en:()=>false,t:s=>s,
    state:()=>({valid:true,minute:c.start,elapsed:0,choices:{},variables:{},task:'roam'}),copy:()=>['',''],
    checkpoint(){},depart(){throw Error('Previewing a class started navigation');}});
  assert.deepEqual(phone.location(c.place)?.arrival,point(c.node));
  assert.deepEqual(phone.location('library')?.arrival,point('library'));
  if(c.station!=='nh'){
    const shuttle=boardShuttle(graph,'nh',c.station);
    const [x,z]=whut.nodes[c.node],[sx,sz]=whut.nodes[c.station];
    assert.ok(rollSeconds(c.start)>shuttle.duration+Math.hypot(sx-x,sz-z)/5+25,c.id);
  }
}
const budgets=new Set(),seenLife=new Set();
for(let i=1;i<=2000;i++){
  const day=scheduleDay(i,51),a=newDiary(),b=newDiary();
  prepareDay(day,a);prepareDay(day,b);
  assert.deepEqual(a,b);
  const slots=a.plan.filter(e=>e.id.startsWith('life-'));
  budgets.add(slots.length+a.roadLimit);
  for(const event of slots)seenLife.add(event.id);
  if(day.moved){
    assert.notEqual(day.course.place,courseFor(i,51).place);
    assert.equal(day.previousRoom,courseFor(i,51).name);
  }
}
assert.deepEqual([...budgets].sort(),[0,1,2,3,4,5]);
assert.equal(seenLife.size,50);
for(const event of [...lifeEvents,...smallTalk]){
  for(const en of [true,false]){
    const day=scheduleDay(0,91),diary=newDiary();
    diary.plan=[{id:event.id,at:620,until:680}];
    let minute=620;
    const phoneFor=(d,log)=>schoolPhone({day:d,diary:log,story:whutStory(d),en:()=>en,t:s=>s,
      state:()=>({valid:true,minute,elapsed:4,choices:{},variables:{},task:'roam'}),copy:()=>['',''],
      checkpoint(){},depart(){throw Error('A reply replaced the ride');}});
    const phone=phoneFor(day,diary);
    phone.update();
    const message=phone.chat.messages().find(r=>r.id===event.id);
    assert.ok(message.title&&message.text&&!message.text.includes('·'));
    assert.equal(message.actions.length,event.id.startsWith('life-')?2:1);
    const outcomes=new Set();
    for(const action of message.actions){
      const copy=newDiary(diary,true);
      const view=phoneFor(day,copy);
      view.chat.respond(event.id,action.id);
      const once=structuredClone(copy);
      view.chat.respond(event.id,action.id==='a'?'b':'a');
      assert.deepEqual(once,copy);
      assert.equal(view.chat.messages().find(r=>r.id===event.id).reply,action.text);
      if(action.id==='reply'){
        assert.ok(view.chat.messages().find(r=>r.id===event.id).follow);
        continue;
      }
      const next=newDiary(copy),tomorrow=scheduleDay(1,91,undefined,next.decisions);
      const second=phoneFor(tomorrow,next);
      second.update();second.update();
      const callbacks=second.chat.messages().filter(m=>m.id==='next-'+event.id);
      assert.equal(callbacks.length,1);
      outcomes.add(callbacks[0].text);
      assert.ok(!next.plan.some(e=>e.id===event.id));
      if(event.id==='life-alarm')assert.equal(tomorrow.early,action.id==='a');
    }
    if(message.actions.length===2)assert.equal(outcomes.size,2);
    minute=680;phone.chat.respond(event.id,message.actions[0].id);
    assert.equal(diary.mail.letters.find(r=>r.id===event.id).status,'expired');
  }
}
assert.deepEqual(studyOptions(708),[]);
assert.deepEqual(studyOptions(1109),[]);
assert.deepEqual(studyOptions(1110),[1180,1210,1275]);
assert.deepEqual(studyOptions(1163),[1193,1223,1275]);
assert.deepEqual(studyOptions(1344),[1350]);
assert.deepEqual(studyOptions(1350),[]);
assert.equal(canStudy(1150,true),false);
const studied=newDiary();
studied.studied=true;studied.studyMinutes=30;
updateAgenda(days[0],studied,1150,1,{});
assert.ok(!studied.mail.letters.some(m=>m.id==='library'));
assert.match(daySummary(days[0],{game:'one'},{diary:studied}),/一把.*30 分钟/);
const stopDistance=(a,b)=>Math.hypot(...whut.nodes[a].map((v,i)=>v-whut.nodes[b][i]));
const stations=Object.keys(schoolDay.stops);
assert.equal(usefulStop('jh','horse',stations,stopDistance),'westBus');
assert.equal(usefulStop('jh','teach4',stations,stopDistance),'eastBus');
assert.equal(usefulStop('jh','main',stations,stopDistance),'');
assert.equal(usefulStop('jh','',stations,stopDistance),'');
console.log('8 courses, 2,000 daily plans, 50 choices with callbacks, chats, study and route stops passed');
const copy=whutStory(days[0]);
copy.chapters[0].nodes[1].parameters.task='invalid';
assert.throws(()=>loadStoryPackage(copy,content),/校内任务/);
// Inspect the emitted geometry in station/offset coordinates. Prohibit a
// second coplanar curb and a sky-facing normal on either vertical face.
for(const bore of campusLayout(provider.getCampusPlan()).tunnels) {
  const masonry=new game.Shape(),road=new game.Shape(),scenery=new game.Shape();
  emitUnderpass(bore,{masonry,road,scenery,lamp:()=>{}});
  const sides=[[],[]];
  for(const shape of [masonry,scenery]) {
    const v=shape.vertices;
    for(let i=0;i<v.length;i+=44) {
      const corners=[i,i+11,i+22,i+33].map(j=>[bore.offset(v[j],v[j+2]),bore.station(v[j],v[j+2]),v[j+1]]);
      for(const side of [-1,1]) {
        if(!corners.every(c=>Math.abs(c[0]-side*bore.width)<.00025))continue;
        assert.ok(Math.abs(v[i+4])<.001);
        const d=corners.map(c=>c[1]);
        sides[side===1?0:1].push({from:Math.min(...d),to:Math.max(...d),corners});
      }
    }
  }
  for(const side of sides)for(let d=12.33;d<bore.length-12;d+=.67) {
    const sections=side.filter(r=>r.from<d&&r.to>d).map(r=>{
      const [a,b,c,e]=r.corners;
      const t=(d-r.from)/(r.to-r.from);
      return [a[2]*(1-t)+t*b[2],e[2]*(1-t)+t*c[2]];
    }).sort((a,b)=>a[0]-b[0]);
    assert.equal(sections.length,d>bore.from&&d<bore.to?6:5,JSON.stringify({d,sections}));
    for(let i=1;i<sections.length;i++)assert.ok(Math.abs(sections[i-1][1]-sections[i][0])<.001);
  }
}
const instances=Object.fromEntries([...new Set(transitSites.map(s=>s.mode))].map(mode=>[mode,transitSites.filter(s=>s.mode===mode).length]));
const parking=(instances.rack+instances.shelter)*6;
assert.ok(parking>=1000&&instances.tower>=80&&instances.plane>3000&&instances.locker>0&&instances.notice>0);
const layout=campusLayout(whut);
// Every rendered band has the same local frame as the 120 Hz wheel probes.
const bumps=layout.speedBumps;
assert.equal(bumps.length,25);
assert.ok(!game.createWorldQuery('gdut').speedBumpAt&&!game.createWorldQuery('zzu').speedBumpAt);
const bumpResults=[];
const coasting={gas:false,brake:false,left:false,right:false,sprint:false};
const context={weather:rideWeather.day,collision:false,onlinePoses:[],now:0};
function coastOver(b,vehicle,speed,angle=0,side=0) {
  const heading=Math.atan2(b.dz,b.dx)+angle;
  const ux=Math.cos(heading),uz=Math.sin(heading);
  const x=b.x-2.5*ux-side*b.dz,z=b.z-2.5*uz+side*b.dx;
  const rider=game.makeCyclist({campus:id,spawn:[x,b.y+.002,z],heading},undefined,vehicle,null,q);
  rider.speed=speed;
  let peak=0,air=0,landings=0,passed=false;
  for(let i=0;i<480;i++){
    game.moveCyclist(rider,coasting,game.PHYSICS_STEP,true,null,null,[],q,null,context);
    const c=rider.terrainContact,[px,py,pz]=rider.position;
    peak=Math.max(peak,py-b.y-.002);
    if(!c.front&&!c.rear)air++;
    if(c.landing>0)landings++;
    if((px-b.x)*ux+(pz-b.z)*uz>7){passed=true;break;}
  }
  return {peak,air,landings,passed,grounded:rider.terrainContact.groundedSupport};
}
for(const b of bumps){
  const pavement=new game.Shape();
  emitSpeedBump(b,{pavement});
  const section=q.speedBumpAt(b.x,b.z);
  assert.deepEqual(section,b);
  const levels=new Set();
  for(let i=0;i<pavement.vertices.length;i+=11){
    const [x,y,z]=pavement.vertices.slice(i,i+3);
    const d=(x-b.x)*b.dx+(z-b.z)*b.dz;
    const side=(z-b.z)*b.dx-(x-b.x)*b.dz;
    assert.ok(Math.abs(d)<=b.length/2+1e-6&&Math.abs(side)<=b.halfWidth+1e-6);
    const j=Math.round((d/b.length+.5)*(b.profile.length-1));
    if(Math.abs(side)<b.halfWidth-1e-6)assert.ok(Math.abs(y-b.y-b.profile[j])<1e-6);
    levels.add(Math.round((y-b.y)*1000));
  }
  assert.deepEqual([...levels].sort((a,b)=>a-b),[0,27,44,50]);
  for(const vehicle of ['bike','ebike','chair','trail'])for(const angle of [0,Math.PI]){
    const normal=coastOver(b,vehicle,6,angle),fast=coastOver(b,vehicle,15,angle);
    assert.ok(normal.passed&&normal.grounded&&normal.air===0&&normal.landings===0&&normal.peak>.02&&normal.peak<=.055);
    assert.ok(fast.passed&&fast.grounded&&fast.air>0&&fast.landings===1&&fast.peak>.1&&fast.peak<.21);
    bumpResults.push({normal,fast});
  }
}
const sampleBump=bumps[1];
assert.ok(coastOver(sampleBump,'bike',15,0,sampleBump.halfWidth+.35).peak<.001);
assert.equal(coastOver(sampleBump,'bike',15,Math.PI/3).air,0);
assert.equal(coastOver(sampleBump,'bike',15,Math.PI/2).air,0);
assert.equal(coastOver(sampleBump,'bike',15,.35).landings,1);
assert.ok(coastOver(sampleBump,'trail',24).peak<.21);
const bumpSummary={sites:bumps.length,passes:bumpResults.length*2,
  normalMax:Math.max(...bumpResults.map(r=>r.normal.peak)),fastMax:Math.max(...bumpResults.map(r=>r.fast.peak))};
console.log('Bidirectional bump tests, 4 vehicles, edges and glancing passes',bumpSummary);
for(const site of transitSites){
  assert.ok([site.x,site.z,site.yaw].every(Number.isFinite));
  if(['rack','shelter','notice','locker'].includes(site.mode)){
    assert.ok(!layout.paved(site.x,site.z,1.2)&&!layout.wet(site.x,site.z));
  }
}
const vehicles=game.trafficSources();
const street=vehicles.filter(actor=>!actor.timetable&&actor.kind==='car');
assert.ok(street.length&&street.every(a=>Math.abs(a.speed-12.075)<1e-9));
const commuter=vehicles.find(a=>a.kind==='car'&&a.timetable);
assert.ok(Math.abs(commuter.speed-9.43)<1e-9);
const {times}=commuter.timetable;
const rates=times.slice(1).map((b,i)=>(b.distance-times[i].distance)/(b.time-times[i].time));
assert.ok(Math.abs(Math.max(...rates)-commuter.speed)<1e-8&&Math.min(...rates)<commuter.speed);
assert.ok(vehicles.some(a=>a.kind==='shuttle')&&vehicles.filter(a=>a.kind==='shuttle').every(a=>a.speed===6));
const flows=[476,708,1140,1379].map(minute=>{
  const seed=sessionSeed(tideAt(minute),444),sources=game.trafficSources();
  const regular=()=>game.makeTrafficFormation(sources,trafficAtMinute(minute),seed).map(a=>[a.direction,a.start,a.offset]);
  const before=regular();
  const story=game.makeTrafficFormation(sources,trafficAtMinute(minute),seed,null,3,null,[],schoolRush(minute));
  assert.deepEqual(regular(),before);
  const line=story.filter(a=>a.schoolLine?.startsWith('dorm '));
  const towardClass=line.filter(a=>a.direction>0).length;
  const towardDorm=line.length-towardClass;
  assert.ok(minute<540?towardClass>towardDorm:towardClass<towardDorm);
  return {minute,mode:trafficAtMinute(minute),towardClass,towardDorm,total:story.length};
});
assert.ok(flows[0].towardClass>flows[1].towardClass&&flows[3].total<flows[1].total);
const stories=[];
assert.equal(campusEvents.length,54);
assert.equal(new Set(campusEvents.map(e=>e.id)).size,campusEvents.length);
const sequences=campusEvents.filter(e=>!e.prev).length;
assert.equal(sequences,18);
const date={...scheduleDay(24,42),rain:true,hidden:true,meeting:'move'};
const studyInvite=englishSchoolMessage('library',date,{lunch:'yes'},{diary:newDiary()})[1];
assert.match(studyInvite,/Coming to the library/);
assert.doesNotMatch(studyInvite,/Boxue|shuttle|seat/i);
const helped=newDiary();
helped.done.favour=date.day;
assert.match(englishSchoolMessage('library',date,{}, {diary:helped})[1],/Saved you a window seat/);
assert.match(englishSchoolMessage('again',date,{}, {})[1],/lock up/);
for(const e of campusEvents){
  const diary=newDiary();
  const {origin,target,via,prev}=e;
  for(const label of [e.title,e.en])assert.ok(label && !/附近|Nearby|[·•]/i.test(label),e.id);
  assert.ok(e.text&&e.enText&&!e.text.includes(e.end)&&!e.enText.includes(e.finish));
  if(e.id==='parcel0')assert.doesNotMatch([e.title,e.text,e.en,e.enText].join(' '),
    /巴掌|巨型|纸箱|衣柜|XXL|伞|折起|oversiz|umbrella|box|closet/i);
  for(const k of [origin,target,via].filter(Boolean)){
    const [x,z]=graph.points[k];
    assert.ok(q.safeToRide(x,z,true),e.id+' '+k);
  }
  const minute=[477,710,933,1151,1330].find(t=>{
    if(prev)diary.done[prev]=23;
    if(e.mode==='friend')diary.done.favour=23;
    return nearbyEvents(date,diary,t,()=>0).some(r=>r.id===e.id);
  });
  assert.ok(minute,e.id);
  const [x,z]=whut.nodes[origin];
  const distance=k=>Math.hypot(whut.nodes[k][0]-x,whut.nodes[k][1]-z);
  let delivered=false;
  for(let seed=1;seed<=180&&!delivered;seed++){
    const copy=newDiary(diary,true);
    checkMessages({...date,seed},copy,minute,12,100,distance);
    if(incoming(copy)!==e)continue;
    assert.equal(answerMessage(copy,e.id,'yes',date.day,12),'ride');
    assert.equal(copy.active,e.id);
    assert.equal(checkMessages(date,copy,minute,150,1000,distance),false);
    delivered=true;
  }
  assert.ok(delivered,'No message at '+origin+' for '+e.id);
  for(const en of [false,true]){
    const label=en?e.en:e.title,request=en?e.enText:e.text;
    const book=newDiary(diary,true);
    Object.assign(book.inbox,{id:e.id,minute,at:12});
    const phone=schoolPhone({day:date,diary:book,story:whutStory(date),en:()=>en,t:s=>s,
      state:()=>({valid:true,minute,elapsed:12,choices:{},variables:{},task:'roam'}),copy:()=>['',''],
      checkpoint(){},depart(){throw Error('Reading a message started an activity');}});
    phone.update();
    const titles=phone.schedule().items.map(item=>item.label??item.action.text);
    assert.ok(!titles.some(title=>campusEvents.some(item=>title===item.title||title===item.en)));
    assert.doesNotMatch(titles.join(' '),/附近|Nearby|[•]/i);
    const note=letter(e,en),screen=phone.chat.messages().find(m=>m.id===e.id);
    assert.ok(note.sender&&screen.title&&screen.time===schoolClock(minute),e.id);
    assert.ok(screen.text.includes(label)&&screen.text.includes(request));
    assert.equal(screen.tip,ruleText(e,en));
    assert.ok(!screen.text.includes(screen.tip));
    assert.equal(reply(e,true,en),(en?'Missed. ':'未完成。')+screen.tip);
    assert.equal(screen.actions[0].text,note.answer);
    assert.deepEqual(screen.actions.map(b=>b.id),['yes','no']);
    phone.chat.read(screen.thread);
    assert.equal(book.mail.letters.find(m=>m.id===e.id).status,'pending');
    assert.ok(!screen.text.includes(reply(e,false,en)));
  }
  const available=(d,diary,time,r=0)=>nearbyEvents(d,diary,time,()=>r).some(row=>row.id===e.id);
  assert.equal(available(date,diary,minute,outing.radius+1),false);
  assert.equal(available(date,diary,1380),false);
  if(prev)assert.equal(available(date,newDiary(),minute),false);
  if(e.mode==='friend')assert.equal(available(date,newDiary(),minute),false);
  if(e.mode==='rain')assert.equal(available({...date,rain:false},diary,minute),false);
  if(e.mode==='rare')assert.equal(available({...date,hidden:false},diary,minute),false);
  diary.active=e.id;
  assert.equal(nearbyEvents(date,diary,minute,()=>0).length,0);
  const declined=newDiary(diary,true);
  assert.ok(recordEvent(declined,e,24,false));
  assert.ok(!available(date,declined,minute));
  assert.ok(recordEvent(diary,e,24,true));
  assert.ok(!recordEvent(diary,e,24,true));
  assert.ok(!available(date,diary,minute));
  assert.ok(!available({...date,day:25},newDiary(diary),minute));
  assert.deepEqual(newDiary(diary,true),diary);
  stories.push({id:e.id,origin,target,via,prev,mode:e.mode,minute});
}
const sample=(seed,minute=477,location='zhiyuan')=>{
  const diary=newDiary(),day=scheduleDay(0,seed),[x,z]=whut.nodes[location];
  const distance=k=>Math.hypot(whut.nodes[k][0]-x,whut.nodes[k][1]-z);
  assert.equal(checkMessages(day,diary,minute,0,0,distance),false);
  assert.equal(diary.inbox.draw,0);
  checkMessages(day,diary,minute,1,105,distance);
  return {day,diary,distance};
};
const results=new Set();
for(let seed=1;seed<=150;seed++)results.add(sample(seed).diary.inbox.id);
assert.ok(results.has('')&&results.size>=4);
assert.equal(sample(2,1380).diary.inbox.id,'');
const {day:mailDay,diary:mail,distance:here}=sample(2);
assert.equal(incoming(mail).id,'parcel0');
assert.deepEqual(newDiary(mail,true),mail);
assert.deepEqual(newDiary(mail).inbox,newDiary().inbox);
assert.deepEqual(newDiary({done:{class:0}},true).inbox,newDiary().inbox);
const blank=newDiary();
checkMessages(mailDay,blank,477,1,500,()=>Infinity);
assert.equal(blank.inbox.id,'');
assert.equal(checkMessages(mailDay,mail,478,4,600,here),false);
assert.equal(mail.inbox.draw,1);
for(const [minute,elapsed,dist] of [[477,50,here],[503,2,here],[477,2,()=>381]]){
  const copy=newDiary(mail,true);
  assert.ok(checkMessages(mailDay,copy,minute,elapsed,0,dist));
  assert.equal(copy.inbox.id,'');
  assert.equal(answerMessage(copy,'parcel0','yes',0,elapsed),'stale');
  assert.equal(checkMessages(mailDay,copy,minute,elapsed+1,500,here),false);
  assert.equal(checkMessages(mailDay,copy,minute,elapsed+80,0,here),false);
  assert.ok(!copy.miss&&!copy.active);
  assert.deepEqual(copy.skipped,{});
  assert.deepEqual(copy.done,{});
  checkMessages(mailDay,copy,minute,elapsed+81,5,here);
  assert.equal(copy.inbox.draw,2);
  assert.notEqual(copy.inbox.id,'parcel0');
}
for(const action of ['yes','no','ignore']){
  const d=newDiary(mail,true);
  assert.equal(answerMessage(d,'keys0',action,0,2),'stale');
  assert.equal(answerMessage(d,'parcel0',action,0,2),action==='yes'?'ride':'stay');
  assert.equal(answerMessage(d,'parcel0',action,0,2),'stale');
  assert.equal(d.active,action==='yes'?'parcel0':'');
  assert.deepEqual(d.skipped,action==='no'?{parcel0:0}:{});
}
assert.equal(chats.length,7);
for(const c of chats){
  let found=false;
  for(let seed=1;seed<=250&&!found;seed++){
    const {day,diary,distance}=sample(seed,c.from,c.origin);
    if(incoming(diary)!==c)continue;
    found=true;
    const late=newDiary(diary,true);
    checkMessages(day,late,c.to,2,0,distance);
    assert.equal(late.inbox.id,'');
    assert.notEqual(sample(seed,c.from-1,c.origin).diary.inbox.id,c.id);
    assert.equal(answerMessage(diary,c.id,'yes',0,3),'stay');
    assert.equal(answerMessage(diary,c.id,'yes',0,3),'stale');
    assert.ok(diary.inbox.answered&&!diary.active);
    assert.equal(checkMessages(day,diary,c.from,9,0,distance),true);
    assert.equal(diary.inbox.id,'');
    assert.deepEqual(diary.done,{});
    assert.deepEqual(diary.skipped,{});
  }
  assert.ok(found,c.id);
}
const messages={chats:chats.length,samples:150,distinct:results.size-1,quiet:results.has('')};
console.log('Message gates, expiry, ignore, optional reply and resume passed',messages);
const poses=[];
for(const kit of [everyday,{...everyday,id:'whut-custom-test'}])for(const replay of [true,false]){
  const rig=standingRider(kit),contacts=new Set();
  for(let frame=0;frame<=arcade.duration*30;frame++){
    const t=frame/30,pose=arcadePose(t,replay);
    const {bodyPose,headPose}=rig.pose(pose);
    assert.ok([...bodyPose,...headPose].every(Number.isFinite)&&rig.limbs.vertices.every(Number.isFinite));
    for(const hit of pose.hits)if(hit.age<.034){
      const [y,z]=arcade.pads[hit.pad];
      assert.ok(pose.hands.some(([x,a,b])=>Math.hypot(x+.045-arcade.face,a-y,b-z)<.05));
      contacts.add(hit.key);
    }
  }
  assert.ok(contacts.size>=24);
  poses.push({kit:kit.id,replay,hits:contacts.size,frames:1+30*arcade.duration});
}
const trips=[];
assert.throws(()=>boardShuttle(graph,'nh','nh'));
assert.throws(()=>boardShuttle(graph,'nh','main'));
for(const start of Object.keys(schoolDay.stops))for(const end of Object.keys(schoolDay.stops)) {
  if(start===end)continue;
  const trip=boardShuttle(graph,start,end);
  const distance=trip.sample(0).remaining;
  assert.deepEqual(trip.sample(0),trip.sample(schoolDay.layover));
  let last=distance,low=0,maxSpeed=0,bores=0;
  const intervals=Math.ceil(trip.duration*12);
  for(let i=0;i<=intervals;i++){
    const t=trip.duration*(i/intervals);
    const {remaining,p:[x,,z],heading}=trip.sample(t);
    assert.ok(q.safeToRide(x,z,true),JSON.stringify({start,end,x,z,t}));
    const y=q.trafficElevation(x,z,[Math.cos(heading),0,Math.sin(heading)]);
    if(y<-5&&low>=-5)bores++;
    low=y;
    assert.ok(remaining<=last+1e-6);
    maxSpeed=Math.max(maxSpeed,(last-remaining)*intervals/trip.duration);
    last=remaining;
  }
  assert.ok(maxSpeed<=schoolDay.cruise+.05&&maxSpeed>10);
  const {p,remaining}=trip.sample(trip.duration);
  const [x,z]=graph.points[end];
  assert.ok(Math.hypot(p[0]-x,p[2]-z)<.05&&remaining<.01);
  const campus={nh:0,jh:1,westBus:2,eastBus:2};
  assert.equal(bores,Math.abs(campus[start]-campus[end]));
  assert.deepEqual(trip.sample(trip.duration+99),trip.sample(trip.duration));
  trips.push({start,end,distance,seconds:trip.duration,bores,maxSpeed});
}
await mkdir(out,{recursive:true});
await writeFile(resolve(out,'events.json'),JSON.stringify({sequences,stories,messages,bumpSummary,poses,flows,instances,parking,lots:whut.lots.length},null,2));
console.log(stories.length,'event gates and idempotent outcomes,',poses.length,'standing pose runs,',parking,'rack spaces.');
await writeFile(resolve(out,'timetable.json'),JSON.stringify({days,trips},null,2));
console.log(days.length,'days, 4 regular meetings, all variants,',trips.length,'directed shuttle trips, continuous road checks passed.');
const whutVenues=mapVenuesFor('whut');
assert.equal(whutVenues.length,15);
const whutLayout=campusLayout(whut);
for(const v of whutVenues){
  const [vx,vz]=v.entry;
  assert.ok(v.name.trim()&&v.enName.trim()&&v.summary.trim()&&v.enSummary.trim(),v.id);
  assert.ok(q.safeToRide(vx,vz,true),v.id+' must be safeToRide');
  assert.equal(whutLayout.paved(vx,vz,0),false,v.id+' must sit outside road pavement');
  let minRoadGap=Infinity;
  for(const line of whutLayout.lines){
    for(let i=1;i<line.path.rows.length;i++){
      const a=line.path.rows[i-1].p,b=line.path.rows[i].p;
      const dx=b[0]-a[0],dz=b[2]-a[2],len2=dx*dx+dz*dz||1;
      const t=Math.max(0,Math.min(1,((vx-a[0])*dx+(vz-a[2])*dz)/len2));
      const d=Math.hypot(vx-a[0]-t*dx,vz-a[2]-t*dz)-(line.path.width+1.75);
      if(d<minRoadGap)minRoadGap=d;
    }
  }
  assert.ok(minRoadGap>0,`${v.id} must be outside road+curb (gap=${minRoadGap.toFixed(2)})`);
  assert.equal(nearbyVenue('whut',[vx,0,vz],0)?.id,v.id);
  assert.equal(nearbyVenue('whut',[vx,0,vz],5),undefined);
  for(const item of v.items){
    assert.ok(item.name.trim()&&item.enName.trim()&&item.reply.trim()&&item.enReply.trim()&&item.price>=0&&item.timeCost>=0);
  }
}
const ledger=createVenueLedger();
recordVenuePurchase(ledger,{venueId:'zhiyuan-canteen',venueName:'智苑食堂',enVenueName:'Zhiyuan Canteen',itemId:'reganmian',itemName:'招牌热干面',enItemName:'House hot dry noodles',price:6,minute:490});
recordVenuePurchase(ledger,{venueId:'dila-dx',venueName:'佰港城 · 滴蜡DX',enVenueName:'Baigang Dila DX',itemId:'coin',itemName:'滴蜡DX 投币',enItemName:'Dila DX coin',price:4,minute:1200});
assert.equal(venueLedgerSummary(ledger,false).total,10);
assert.equal(venueLedgerSummary(ledger,true).count,2);
const sampleDay=scheduleDay(0,42070);
const diaryWithTab=newDiary({purchases:ledger.purchases},true);
assert.match(daySummary(sampleDay,{},{diary:diaryWithTab}),/今日消费 ¥10/);
assert.match(englishSchoolMessage('summary',sampleDay,{},{diary:diaryWithTab})[1],/Spent ¥10 today/);
const emptyDiary=newDiary();
assert.equal(daySummary(sampleDay,{},{diary:emptyDiary}),daySummary(sampleDay,{},{diary:{...emptyDiary,purchases:undefined}}));
const mallLot=whut.lots.find(l=>l.name==='维佳佰港城');
const {p:mallPoint}=localModel({...mallLot,collides:false},{});
for(const [label,x,z] of [
  ['mall locker',-1330.5,1156.3],
  ['mall rack',-1240.4,1181.3],
  ['mall bollard',mallPoint(14,0,78.5)[0],mallPoint(14,0,78.5)[2]],
  ['mall planter',mallPoint(24,0,64)[0],mallPoint(24,0,64)[2]],
  ['mall cafe',mallPoint(34,0,65)[0],mallPoint(34,0,65)[2]],
  ['mall bin',mallPoint(21,0,58.5)[0],mallPoint(21,0,58.5)[2]],
  ['mall bike rack',mallPoint(50,0,62)[0],mallPoint(50,0,62)[2]],
]){
  assert.equal(q.safeToRide(x,z,true),false,label+' must have collision');
}
assert.equal(q.safeToRide(whut.nodes.mall[0],whut.nodes.mall[1],true),true);
{
  // Test venue-controller across WHUT (with story adapter) and a non-WHUT map.
  const canteen = whutVenues.find(v => v.id === 'zhiyuan-canteen');
  assert.ok(canteen);
  let activeMap = 'whut', storyActive = false, storyDocked = false, specialPrompt = null, closedCount = 0;
  const storyLedger = createVenueLedger();
  const rider = { position: [canteen.entry[0], 0, canteen.entry[1]], speed: 0, heading: 0 };
  const ctrl = createVenueController({
    getMapId: () => activeMap,
    getProfileId: () => 'personal',
    isOnline: () => false,
    getPhase: () => 'free',
    isPaused: () => false,
    isGameplayActive: () => false,
    getRider: () => rider,
    getWorldQuery: () => ({ trafficElevation: () => 0 }),
    isAvailable: () => true,
    requestVenueAttempt: (_m, venueId) => {
      const handler = ctrl.createAttemptHandler({ mapId: activeMap, venueId });
      if (!handler) return false;
      handler.start({ attemptId: 'att-1' });
      return true;
    },
    finishVenueAttempt: () => { closedCount++; },
    getMapRevision: () => 'whut-1',
    getNetwork: () => graph,
    getLanguage: () => 'zh',
    translate: s => s,
    nowMinutes: () => 500,
    openFreeArcade: () => {},
    onCloseDialog: () => { closedCount++; },
    turnPrompt: () => '',
  });
  ctrl.registerAdapter({
    mapId: 'whut',
    isStoryActive: () => storyActive,
    dockedInStoryTrip: () => storyDocked,
    getStoryContext: () => storyActive ? {
      active: true, minute: 500, ledger: storyLedger,
      canEnterVenue: () => true,
      recordPurchase: (v, item) => recordVenuePurchase(storyLedger, {
        venueId: v.id, venueName: v.name, enVenueName: v.enName,
        itemId: item.id, itemName: item.name, enItemName: item.enName, price: item.price, minute: 500,
      }),
      extraActions: () => [],
      openArcade: () => {},
    } : null,
    getSpecialPrompt: () => specialPrompt,
  });
  // Free roam venue prompt + purchase isolation.
  assert.equal(ctrl.resolvePrompt()?.venue?.id, canteen.id);
  assert.equal(ctrl.enterVenue(canteen), true);
  assert.equal(ctrl.session?.mode, 'free');
  ctrl.purchase(canteen.items[0]);
  assert.equal(ctrl.activeLedger().purchases.length, 1);
  assert.equal(storyLedger.purchases.length, 0);
  ctrl.closeSession();
  assert.equal(closedCount, 1);
  // Special prompt takes priority over roadside venue.
  specialPrompt = { label: '智园站　上车', run: () => {} };
  assert.equal(ctrl.resolvePrompt()?.label, '智园站　上车');
  specialPrompt = null;
  // Story session opens, isolates ledger, and auto-closes on map switch (map-venues.js:324 fix).
  storyActive = storyDocked = true;
  assert.equal(ctrl.dockedInStoryTrip(), true);
  assert.equal(ctrl.enterVenue(canteen), true);
  assert.equal(ctrl.session?.mode, 'story');
  assert.equal(ctrl.session?.mapId, 'whut');
  ctrl.purchase(canteen.items[0]);
  assert.equal(storyLedger.purchases.length, 1);
  activeMap = 'szu';
  ctrl.tick();
  assert.equal(ctrl.session, null);
  assert.equal(ctrl.dockedInStoryTrip(), false);
  // Non-WHUT map resolves cleanly without WHUT adapter interference, and venues work with no story adapter.
  storyActive = storyDocked = false;
  assert.equal(ctrl.snapshot().mapId, 'szu');
  assert.equal(ctrl.resolvePrompt(), null);
  const standalone = createVenueController({
    getMapId: () => 'whut',
    getProfileId: () => 'personal',
    isOnline: () => false,
    getPhase: () => 'free',
    isPaused: () => false,
    isGameplayActive: () => false,
    getRider: () => ({ position: [canteen.entry[0], 0, canteen.entry[1]], speed: 0, heading: 0 }),
    getWorldQuery: () => ({ trafficElevation: () => 0 }),
    isAvailable: () => true,
    requestVenueAttempt: () => true,
    finishVenueAttempt: () => {},
    getMapRevision: () => 'whut-1',
    getNetwork: () => graph,
    getLanguage: () => 'zh',
    translate: s => s,
    nowMinutes: () => 500,
    openFreeArcade: () => {},
    turnPrompt: () => '',
  });
  assert.equal(standalone.resolvePrompt()?.venue?.id, canteen.id);
}
{
  // Headless DOM-less WHUT day session tests: migration, roll-call/late, road events, arcade commit/rewind.
  const mem = new Map();
  game.setStorage({
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
  });
  const gameplay = createGameplaySession();
  const rider = { position: [whut.nodes.dorm[0], 0, whut.nodes.dorm[1]], heading: 0, speed: 0, travel: 0 };
  const fakeRace = {
    phase: 'free', paused: false, gameplay, rider,
    freeRide: () => {}, refreshPreviewRecords: () => {},
  };
  const career = createCareerRuntime({
    race: fakeRace, ready: () => true, resetProfile: () => {}, scheduleSave: () => {},
    selectRoute: () => {}, launchTrial: () => ({ reason: 'unused' }),
  });
  for (const appId of ['schedule', 'map', 'messages']) career.registerApp(appId);
  let paused = false, courierLeft = 120, currentMinute = null, arcadeHandler = null, arcadeCoins = 0, panels = [];
  const session = createWhutSession({
    career,
    getMapId: () => 'whut',
    getProfileId: () => 'personal',
    isOnline: () => false,
    getPhase: () => 'free',
    isPaused: () => paused,
    setPaused: p => { paused = p; },
    getGameplayActive: () => gameplay.active,
    requestAttempt: (actionId, params) => Boolean(gameplay.request(actionId, params)),
    finishAttempt: (id, st, facts) => { gameplay.finish(id, st, facts); },
    cancelAttempt: (id, reason) => { gameplay.cancel(id, reason); },
    subscribeResults: fn => gameplay.subscribe(fn),
    getRider: () => rider,
    locateRider: (pos, h) => { rider.position = pos; rider.heading = h; rider.speed = 0; },
    getCourierRemaining: () => courierLeft,
    setCourierRemaining: v => { courierLeft = v; },
    advanceCourierElapsed: () => {},
    getGraph: () => graph,
    getRideElevation: () => 0,
    getTrafficElevation: () => () => 0,
    safeToRide: () => true,
    isAvailable: () => true,
    getLanguage: () => 'zh',
    en: () => false,
    t: s => s,
    daySeed: () => 42070,
    getSkin: () => null,
    openArcade: opts => { arcadeHandler = opts; return { dispose() { arcadeHandler = null; } }; },
    panel: (title, text, buttons) => { panels.push({ title, text, buttons }); },
    closeDialog: () => {},
    isDialogOpen: () => false,
    setTripHidden: () => {},
    setSkipHidden: () => {},
    setPauseHidden: () => {},
    setPauseLabel: () => {},
    setExitHidden: () => {},
    updateEntry: () => {},
    onMinuteChange: m => { currentMinute = m; },
    onArcadeCoin: () => { arcadeCoins++; },
    clearInput: () => {},
    focusStage: () => {},
    closeSettings: () => {},
    resetView: () => {},
    pauseTrial: () => { paused = !paused; },
  });
  gameplay.register('campus-ride', session.handleRideAttempt);
  gameplay.register('campus-arcade', session.handleArcadeAttempt);
  gameplay.register('campus-shuttle', session.handleShuttleAttempt);
  // Seed legacy revision 2 save and confirm migration + legacyRoom preservation.
  mem.set('szu-litchi-career-1', JSON.stringify({
    version: 1,
    runs: {
      'whut-day': {
        id: 'whut-day', packageId: 'whut-day', packageVersion: '2', chapterId: 'morning', nodeId: 'walk',
        viewRevision: 3, choices: {}, variables: { day: 1, seed: 42070, elapsed: 42 }, completedChapters: [],
        nextTask: null, lastAttemptId: null, finished: false,
      },
    },
    results: {}, receipts: {},
  }));
  session.open(false, 'personal');
  assert.equal(session.storyActive, true);
  assert.equal(career.peekRun('whut-day').packageVersion, '4');
  assert.equal(career.peekRun('whut-day').variables.legacyRoom, true);
  assert.ok(currentMinute > schoolDay.morning);
  session.exit();
  assert.equal(currentMinute, null);
  // Fresh day 0: verify roll call -> late -> dismissal and arcade rewind/commit.
  mem.clear();
  session.open(true, 'personal');
  assert.equal(session.controls, true);
  for (let i = 0; i < 6; i++) session.tick(60);
  assert.ok(currentMinute >= schoolDay.deadline);
  const mallVenue = mapVenuesFor('whut').find(v => v.id === 'dila-dx');
  assert.ok(mallVenue);
  rider.position = [mallVenue.entry[0], 0, mallVenue.entry[1]];
  rider.speed = 0;
  session.tick(0.1);
  const prompt = session.venueAdapter.getSpecialPrompt();
  assert.ok(prompt?.label.includes('DX'));
  prompt.run();
  assert.ok(panels.at(-1).buttons.length >= 1);
  panels.at(-1).buttons[0][1]();
  assert.ok(arcadeHandler, 'Arcade scene should open via CareerRunner');
  arcadeHandler.exit();
  assert.equal(career.peekRun('whut-day').nodeId, 'roam', 'Arcade cancel rewinds via CareerRunner.rewind');
  assert.equal(arcadeCoins, 0);
  session.exit();
}
console.log('15 WHUT roadside venues, purchasing ledger and Baigangcheng plaza collisions passed.');
