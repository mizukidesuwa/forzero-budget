import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { access,mkdir,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import everyday from '../src/data/everyday-rider.cjs';
import { DRIVER_KEY as driverKey } from '../src/ride/vehicles.js';
import { installStoragePrefix } from '../src/core/browser-storage.js';
import { whut } from '../src/data/whut.js';
import { campusLayout } from '../src/world/maps/campuses/layout.js';
import { careerSaveKey as careerKey } from '../src/race/career-store.js';
import { COURIER_KEY as courierKey } from '../src/race/courier.js';
import { openTestBrowser } from './browser-runner.mjs';
import { openCampusBuild } from './lib/campus-browser.mjs';

const option=(name,fallback)=>process.argv.find(arg=>arg.startsWith('--'+name+'='))?.split('=')[1]??fallback;
const out=resolve(option('out','dist-v2/phone-evidence'));
const root=resolve(option('build',process.env.FORZERO_BUILD_DIR || 'dist-v2'));
const platform=option('platform','desktop');
const mobile=platform==='mobile';
const storagePlatform=platform==='desktop'?'desktop-6':'mobile-6';
const prefix=installStoragePrefix(storagePlatform);
const careerSaveKey=prefix+careerKey, DRIVER_KEY=prefix+driverKey, COURIER_KEY=prefix+courierKey;
const skip=process.argv.includes('--skip');
const memoryCheck=process.argv.includes('--memory');
const returnDestination='tai-tam-tuk';
await mkdir(out,{recursive:true});
const build=await openCampusBuild(platform,root);
const {rpc,close}=await openTestBrowser({timeoutMs:60000,hardwarePreferred:true});
const {targetId}=await rpc('Target.createTarget',{url:'about:blank'});
const {sessionId}=await rpc('Target.attachToTarget',{targetId,flatten:true});
const call=(method,params={})=>rpc(method,params,sessionId);
async function evaluate(expression) {
  const {result,exceptionDetails}=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(exceptionDetails) throw Error(exceptionDetails.exception?.description??exceptionDetails.text);
  return result.value;
}
async function wait(test,ms=25000) {
  // Hosted software rendering can advance the ride clock much slower than wall time.
  // Keep the same controls, in-game deadlines, gates and arrival assertions.
  const deadline=Date.now()+ms*(process.env.FORZERO_BROWSER_FUNCTIONAL_ONLY==='1'?8:1);
  while(!await evaluate(test)) {
    if(Date.now()>deadline) throw Error(test+' '+JSON.stringify(await evaluate('[issues,globalThis.__FORZERO__?.race?.rider.position,rideTarget.textContent]')));
    await delay(45);
  }
}
async function shot(key) {
  const {data}=await call('Page.captureScreenshot',{format:'png'});
  await writeFile(resolve(out,platform+'-'+key+'.png'),Buffer.from(data,'base64'));
}
async function centre(selector) {
  const coord=await evaluate(`(()=>{
    const el=document.querySelector(${JSON.stringify(selector)});
    if(!el||el.disabled||!el.getClientRects().length)return null;
    el.scrollIntoView({block:'nearest'});
    const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
    return el.contains(document.elementFromPoint(x,y))?{x,y}:null;
  })()`);
  assert.ok(coord,'Cannot click '+selector);
  return coord;
}
const touch=point=>call('Input.dispatchTouchEvent',{type:point?'touchStart':'touchEnd',touchPoints:point?[{...point,id:1}]:[]});
async function click(sel) {
  const p=await centre(sel);
  if(mobile){await touch(p);await touch();}
  else for(const type of ['mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{type,...p,button:'left',clickCount:1});
  await delay(150);
}
async function pedal(key,down) {
  if(mobile) {
    if(!down)return touch();
    const stick=await centre('.touch-stick');
    await touch(stick);
    return call('Input.dispatchTouchEvent',{type:'touchMove',
      touchPoints:[{x:stick.x,y:stick.y+(key==='gas'?-40:30),id:1}]});
  }
  const name=key==='gas'?'W':'S';
  await call('Input.dispatchKeyEvent',{type:down?'keyDown':'keyUp',key:name.toLowerCase(),code:'Key'+name,windowsVirtualKeyCode:name.charCodeAt(0)});
}
async function straight() {
  await pedal('gas',true);
  await wait("parseInt(rideTarget.textContent.match(/[0-9]+ (?=米|m)/)?.[0])<=Math.max(6,f.race.rider.speed**2/11+2)");
  await pedal('gas',false);
  await pedal('brake',true);
  await wait("schoolDialog.open||!schoolBoard.hidden||Math.abs(f.race.rider.speed)<.3",5600);
  await pedal('brake',false);
  console.log(await evaluate('[rideTarget.textContent,rideHint.textContent,f.race.rider.position]'));
}
// Accelerate longer legs by feeding steering inputs into the live fixed-step
// bicycle. Arrival and story decisions stay with the ordinary frame loop.
async function cycle(nodes) {
  const extra={dila:[-1260,1119],'zhiyuan-canteen':[-774,85]};
  const path=nodes.split(' ').map(key=>key==='lamp'?whut.point(269.2,349):whut.nodes[key]??extra[key]);
  assert.ok(path.every(Boolean));
  const result=await evaluate(`(()=>{
    const path=${JSON.stringify(path)},race=f.race,start=race.rider.travel;
    let i=0,minY=0,stopped=0;
    for(let k=0;k<120*900;k++){
      const {position:[x,y,z],speed,heading,yawRate}=race.rider;
      const [a,b]=path[i],d=Math.hypot(a-x,b-z);
      minY=Math.min(minY,y);
      if(d<2.7&&i<path.length-1){i++;continue;}
      const h=Math.atan2(b-z,a-x)-heading;
      const turn=Math.atan2(Math.sin(h),Math.cos(h));
      const desired=d<3&&i===path.length-1?0:Math.min(9,1.45+d*.29)/(1+Math.abs(turn)*.95);
      race.step({gas:speed<desired-.04,brake:speed>desired+.1,
        steering:Math.max(-1,Math.min(1,turn*2.3-yawRate*.13))});
      if(i===path.length-1&&d<6&&speed<.3)return {i,minY,meters:race.rider.travel-start,x,z};
      stopped=speed<.15?stopped+1:0;
      if(stopped>300)break;
    }
    return {stuck:true,i,pos:race.rider.position,target:path[i]};
  })()`);
  console.log(nodes.split(' ').at(-1),result);
  assert.ok(!result.stuck,JSON.stringify(result));
  return result;
}
const run=()=>evaluate(`JSON.parse(localStorage.getItem('${careerSaveKey}')).runs['whut-day']`);
async function choose(i=1) {
  await wait('schoolDialog.open',4000);
  await click('#schoolActions button:nth-child('+i+')');
}
async function travel() {
  await click('#menuButton');await click('#rcNav-explore');
  await click('#travel');
  if(!await evaluate('travelDialog.open')){
    if(!await evaluate('travel.getClientRects().length'))await click('#rcNav-explore');
    await click('#travel');
  }
  await click('[data-destination="whut"]');
  await wait("f.activeCampus==='whut'&&!f.pendingCampus");
}
async function today(){
  await wait('!phoneToggle.hidden&&!schoolTrip.hidden');
  await click('#phoneToggle');await click('[data-app=schedule]');
  await wait('phone.open&&phoneBody.dataset.page==="schedule"');
}
async function phoneAction(id){
  await click('[data-option="'+id+'"]');
  if(await evaluate('phone.open&&!!phoneBody.querySelector(".phone-primary")'))await click('.phone-primary');
}
async function navigate(place,confirm=true){
  await today();
  await click('[data-place="'+place+'"]');
  await wait('!phonePlace.hidden&&!phonePlace.disabled');
  await click('#phonePlace');
  if(await evaluate('!phonePlace.hidden&&phonePlace.dataset.confirm==="yes"')){
    if(confirm)await click('#phonePlace');
    else {await click('#mapReturn');await click('#phoneClose');}
  }
}
async function rest(until){
  for(let i=0;i<9&&await evaluate('f.race.storyMinute<'+until);i++){
    await today();await phoneAction('rest');
  }
  assert.ok(await evaluate('f.race.storyMinute>='+until));
}
async function chatAt(thread,option){
  await click('#phoneToggle');await click('[data-app=messages]');await click('[data-thread="'+thread+'"]');
  if(option)await phoneAction(option);
}
async function builtin(mode='personal'){
  await click('#menuButton');await click('#rcNav-story');await click('#rcStoryWorkshop');
  await wait('settingsDialog.open&&storyWorkshop.open');
  await click('[data-work="whut-day"][data-mode="'+mode+'"]');
  await wait('!schoolTrip.hidden&&!settingsDialog.open');
}
async function calendar(){
  await seededMorning(7);
  await navigate('library');
  assert.equal((await run()).nodeId,'browse');
  await cycle('nh west boW bo bookW library');
  await wait('schoolDialog.open');
  assert.equal(await evaluate('schoolActions.children.length'),1);
  assert.match(await evaluate('schoolText.innerText'),/19:10/);
  await shot('library-morning');
  await choose();
  assert.equal((await run()).nodeId,'roam');
  assert.equal((await run()).variables.diary.studied,false);
  await rest(1030);
  await readMessage('life-tea');
  await shot('tea');
  await phoneAction('a');
  const diary=(await run()).variables.diary;
  assert.equal(diary.decisions['life-tea'].choice,'a');
  await click('#schoolExit');await builtin();
  assert.deepEqual((await run()).variables.diary.decisions,diary.decisions);
  await today();await phoneAction('sleep');await choose();
  await wait('rideTarget.textContent.includes("东院教四楼")');
  const day=(await run()).variables;
  assert.equal(day.course,'lab');
  assert.equal(day.minute,467);
  await today();
  assert.doesNotMatch(await evaluate('phoneBody.innerText'),/[·]|模拟/);
  assert.match(await evaluate('phoneBody.innerText'),/材料实验.*东院教四楼/);
  await shot('east-schedule');
  await click('#phoneClose');await chatAt('class');
  assert.match(await evaluate('phoneBody.innerText'),/东院教四楼/);
  await click('#phoneClose');
  await cycle('nh');await wait('!schoolBoard.hidden');await click('#schoolBoard');
  assert.equal(await evaluate('schoolActions.querySelectorAll(".route-stop").length'),0);
  assert.equal(await evaluate('schoolActions.querySelectorAll("span").length'),3);
  assert.doesNotMatch(await evaluate('schoolDialog.innerText'),/推荐|建议|Recommended/);
  await shot('east-unselected');
  await pick('继续骑行');
  await navigate('east');await wait('!schoolBoard.hidden');
  assert.equal((await run()).nodeId,'lesson');
  await click('#schoolBoard');
  assert.deepEqual(await evaluate('[...schoolActions.children].map(b=>b.classList.contains("route-stop"))'),[false,false,true,false]);
  await shot('east-bus');
  if(mobile){
    await call('Emulation.setDeviceMetricsOverride',{width:350,height:720,deviceScaleFactor:1,mobile});
    await delay(300);
    await shot('east-portrait');
    assert.ok(await evaluate('schoolActions.children[1].offsetTop>schoolActions.children[0].offsetTop'));
    assert.ok(await evaluate('schoolDialog.scrollWidth<=schoolDialog.clientWidth+1&&schoolDialog.scrollHeight<=schoolDialog.clientHeight+1'));
    assert.ok(await evaluate('[...schoolActions.children].every(b=>b.getBoundingClientRect().height>=40)'));
    await call('Emulation.setDeviceMetricsOverride',{width:844,height:390,deviceScaleFactor:1,mobile});
    await delay(300);
  }
  await choose(3);
  await wait('!schoolSkip.hidden');await click('#schoolSkip');
  await cycle('teach4');await wait('schoolDialog.open');
  assert.equal((await run()).nodeId,'here');
  assert.equal((await run()).variables.diary.done.class,1);
  await choose();await rest(540);
  await chatAt('chat-desk');
  assert.match(await evaluate('phoneBody.innerText'),/三分冰/);
  await shot('tea-next');await click('#phoneClose');
  assert.deepEqual(await evaluate('issues'),[]);
  console.log('Daytime library, persistent choice, callback, East course, shuttle and roll call passed',platform);
}
async function continueNight(){
  const before=await run();
  assert.equal(before.nodeId,'summary');
  assert.ok(await evaluate('schoolClose.hidden&&!schoolDialog.innerText.includes("退出")'));
  assert.deepEqual(await evaluate('[...schoolActions.children].map(b=>b.textContent)'),['进入明天','继续骑行']);
  await choose(2);
  await wait('!schoolDialog.open&&!schoolTrip.hidden&&!schoolExit.hidden&&f.race.storyMinute>=1380');
  const after=await run();
  assert.equal(after.finished,false);
  assert.equal(after.nodeId,'roam');
  assert.equal(after.variables.day,before.variables.day);
  assert.deepEqual(after.variables.position,before.variables.position);
  assert.ok(await evaluate('f.race.gameplay.active?.actionId==="campus-ride"'));
  await shot('night-ride');
}
async function evening(){
  await seededMorning(7);
  const changeClock=async(minute,legacy=false)=>{
    await click('#schoolExit');
    await evaluate(`(()=>{
      const key='${careerSaveKey}',d=JSON.parse(localStorage.getItem(key)),r=d.runs['whut-day'];
      r.variables.minute=${minute};
      if(${legacy}){
        r.packageVersion='3'; r.variables.day=1;
        delete r.variables.course;delete r.variables.legacyRoom;
        delete r.variables.diary.decisions;delete r.variables.diary.history;
        delete r.variables.diary.plan;delete r.variables.diary.roadLimit;
      }
      localStorage.setItem(key,JSON.stringify(d));
    })()`);
    await click('#menuButton');await click('#rcNav-story');await click('#schoolStart');await wait('!schoolTrip.hidden');
  };
  await changeClock(476,true);
  assert.equal((await run()).packageVersion,'4');
  assert.equal((await run()).variables.course,'math');
  await wait('rideTarget.innerText.includes("鉴湖主楼")');
  await changeClock(1110);
  await navigate('library');
  await cycle('nh west boW bo bookW library');
  await wait('schoolDialog.open');
  assert.match(await evaluate('schoolText.innerText'),/19:10/);
  assert.match(await evaluate('schoolActions.innerText'),/19:40/);
  await shot('early-study');
  await choose();
  const waited=await run();
  assert.equal(waited.variables.minute,1180);
  assert.equal(waited.variables.diary.studyMinutes,30);
  assert.ok(!waited.variables.diary.mail.letters.some(row=>row.id==='library'&&row.status==='pending'));
  await choose();await click('#schoolExit');await click('#menuButton');await click('#rcNav-story');await click('#schoolRestart');
  await wait('!schoolTrip.hidden');
  await changeClock(1245);
  await navigate('mall');await cycle('dormS canteen sports arena culture ding junction corner mallGate mall dila');
  await wait('schoolDialog.open');await choose();await wait('document.querySelector("#arcadeSkip")');
  await click('#arcadeSkip');await pick('去补晚自习');
  await cycle('mallGate corner junction ding culture arena sports canteen libW bookW library');
  await wait('schoolDialog.open');
  assert.equal((await run()).nodeId,'study');
  assert.match(await evaluate('schoolActions.innerText'),/22:30/);
  await shot('late-study');await choose();await wait('schoolTitle.innerText.includes("自习室")');
  await choose();await today();await phoneAction('sleep');
  const text=await evaluate('schoolText.innerText');
  assert.match(text,/一把/);assert.match(text,/30 分钟/);
  await shot('study-after-arcade');
  await continueNight();
  await today();await phoneAction('sleep');
  assert.equal((await run()).nodeId,'summary');
  await choose();
  await wait('!schoolTrip.hidden');
  assert.equal((await run()).variables.day,2);
  assert.deepEqual(await evaluate('issues'),[]);
  console.log('Revision 3, early arrival, late catch-up, game and study summary passed',platform);
}
async function changed(){
  await seededMorning(1);
  await today();await phoneAction('sleep');await choose();
  await wait('!schoolTrip.hidden');assert.equal((await run()).variables.meeting,'move');
  await rest(708);await navigate('pegasus');
  assert.equal((await run()).nodeId,'meet');
  await cycle('nh');await click('#schoolBoard');await pick('西院站');await wait('!schoolSkip.hidden');await click('#schoolSkip');
  await wait('f.race.storyMinute>=720');
  await cycle('wut horse');await wait('schoolDialog.open');
  assert.match(await evaluate('schoolText.textContent'),/东院教四楼/);
  await shot('old-place');await choose();
  await today();assert.ok(await evaluate('!!phoneBody.querySelector("[data-place=east]")&&!phoneBody.querySelector("[data-place=pegasus]")'));
  await shot('changed-schedule');await click('[data-thread=project]');
  assert.match(await evaluate('phoneBody.innerText'),/东院教四楼/);
  await click('.phone-location');await wait('!phonePlace.hidden');
  assert.match(await evaluate('phonePlace.innerText'),/东院教四楼/);
  await click('#mapReturn');await phoneAction('join');
  assert.equal((await run()).nodeId,'move');
  await wait('rideTarget.textContent.includes("东院教四楼")');
  await shot('changed-route');
  console.log('Schedule, old location, project chat, target and ride updated together.');
}
async function attendance(){
  // Advance only the isolated profile, then let real riding frames cross each boundary.
  async function resumeAt(minute){
    await click('#schoolExit');
    await evaluate(`(()=>{
      const key='${careerSaveKey}',save=JSON.parse(localStorage.getItem(key));
      save.runs['whut-day'].variables.minute=${minute};
      localStorage.setItem(key,JSON.stringify(save));
    })()`);
    await click('#menuButton');await click('#rcNav-story');await click('#schoolStart');await wait('!schoolTrip.hidden');
  }
  await resumeAt(484.92);
  await wait('f.race.storyMinute>485&&rideStatus.hidden');
  await today();
  assert.match(await evaluate('phoneBody.innerText'),/已迟到，09:00 下课/);
  await click('#phoneClose');
  await navigate('hall');
  await wait('!rideStatus.hidden&&rideTarget.innerText.includes("09:00")');
  await resumeAt(539);
  await wait('f.race.storyMinute>=540&&rideStatus.hidden');
  const missed=await run();
  assert.equal(missed.nodeId,'roam');
  assert.equal(missed.variables.diary.skipped.class,0);
  assert.equal(missed.variables.diary.done.class,undefined);
  await today();
  assert.match(await evaluate('phoneBody.innerText'),/缺勤/);
  assert.ok(await evaluate('!phoneBody.querySelector("[data-place=hall]")'));
  await shot('attendance-closed');await click('#phoneClose');
  await resumeAt(708);
  const later=await run();
  assert.equal(later.variables.diary.mail.letters.filter(m=>m.id==='missed0').length,1);
  assert.ok(later.variables.diary.mail.letters.some(m=>m.id==='lunch'&&m.status==='pending'));
  await navigate('mall');await wait('rideTarget.innerText.includes("佰港城")');
  assert.deepEqual(await evaluate('issues'),[]);
  console.log('Automatic roll call, voluntary late route, dismissal, restored absence and afternoon travel passed',platform);
}
async function paths(){
  assert.ok(await evaluate('!phone.open&&!schoolDialog.open&&rideTarget.textContent.includes("08:00")&&rideTarget.textContent.includes("08:05")'));
  const first=await run();
  await shot('morning-status');
  await cycle('nh west boW bo boE ridge east circle portal mouth exit turn plaza bend jh main');
  await wait('schoolDialog.open',4000);
  const arrival=await run();
  assert.equal(arrival.nodeId,'here');
  assert.equal(arrival.variables.diary.done.class,0);
  assert.ok(arrival.variables.diary.mail.letters.find(m=>m.id==='seat').read===false);
  await shot('self-ride');
  await choose();await wait('!schoolTrip.hidden');
  assert.ok(await evaluate('f.race.storyMinute<540&&!schoolDialog.open'));
  await click('#schoolExit');
  await builtin();
  const resumed=await run();
  assert.equal(resumed.variables.seed,first.variables.seed);
  assert.equal(resumed.variables.diary.done.class,0);
  await click('#schoolExit');
  await click('#menuButton');await click('#rcNav-story');await click('#schoolRestart');
  await wait('!rideStatus.hidden');
  await click('#rideDismiss');await wait('rideStatus.hidden');
  assert.ok(await evaluate('!schoolTrip.hidden&&!phone.open'));
  await rest(720);
  const missed=await run();
  assert.ok(!Object.hasOwn(missed.variables.diary.done,'class'));
  const invitations=missed.variables.diary.mail.letters.filter(m=>m.status==='pending').map(m=>m.id);
  assert.ok(['missed0','lunch','notice'].every(id=>invitations.includes(id)));
  await click('#phoneToggle');await click('[data-app=messages]');await shot('inbox');
  await click('[data-thread=room]');await shot('lunch');await click('#phoneClose');
  await click('#schoolExit');
  const deferred=await run();
  assert.equal(deferred.variables.diary.mail.letters.find(m=>m.id==='lunch').status,'pending');
  await builtin();await chatAt('room','yes');
  assert.equal((await run()).nodeId,'food');
  await navigate('library',false);assert.equal((await run()).nodeId,'food');
  await click('#schoolExit');
  const delivery=await run();
  await builtin();assert.equal((await run()).nodeId,'food');
  assert.ok((await run()).variables.foodLeft<=delivery.variables.foodLeft);
  await navigate('library');assert.equal((await run()).nodeId,'browse');
  assert.equal((await run()).variables.diary.studied,false);
  await today();await phoneAction('sleep');
  assert.equal((await run()).nodeId,'summary');await shot('missed');
  await choose();await wait('!schoolTrip.hidden');assert.equal((await run()).variables.day,1);
  await click('#schoolExit');
  const formal=JSON.stringify(await run());
  await builtin('rehearsal');
  await wait('f.race.gameplay.active?.profileId==="rehearsal"');
  await click('#schoolExit');
  assert.equal(JSON.stringify(await run()),formal);
  await builtin();await click('#schoolExit');
  await click('#menuButton');await click('#rcNav-story');await click('#schoolStart');await wait('!schoolTrip.hidden');
  assert.equal((await run()).variables.day,1);
  assert.deepEqual(await evaluate('issues'),[]);
  await writeFile(resolve(out,platform+'-paths.json'),JSON.stringify({first,arrival,resumed,missed,deferred,delivery,day2:await run()},null,2));
  console.log('Self-ride, morning return, missed class, parallel invitations, route cancellation, delivery resume, workshop & rehearsal passed',platform);
}
async function branches() {
  const board=async()=>{
    await wait('!schoolBoard.hidden',4200);
    await click('#schoolBoard');
    await choose();
    await wait('!schoolSkip.hidden');
  };
  const resume=async(restart=false)=>{
    await click('#menuButton');await click('#rcNav-story');
    await click(restart?'#schoolRestart':'#schoolStart');
  };
  const reload=async()=>{
    assert.deepEqual(await evaluate('issues'),[]);
    await call('Page.reload');
    await delay(600);
    await wait('globalThis.__FORZERO__?.ready');
    await evaluate('window.f=__FORZERO__;void 0');
    if(await evaluate('f.activeCampus!=="whut"'))await travel();
  };
  await navigate('hall');
  await cycle('nh');
  await board();
  await delay(2700);
  await click('#schoolPause');
  assert.ok(await evaluate('f.race.paused'));
  const p=await evaluate('f.race.rider.position');
  await delay(400);
  assert.deepEqual(await evaluate('f.race.rider.position'),p);
  await click('#schoolExit');
  assert.ok(await evaluate('schoolTrip.hidden&&!f.race.gameplay.active&&!f.race.paused'));
  const state=await run();
  assert.ok(state.variables.aboard.time>1.6);
  await resume();
  await wait('!schoolSkip.hidden');
  const count=await evaluate(`Object.keys(JSON.parse(localStorage.getItem('${careerSaveKey}')).results).length`);
  await evaluate('schoolSkip.click();schoolSkip.click()');
  await wait('rideTarget.textContent.includes("鉴湖主楼")');
  assert.equal((await run()).nodeId,'lesson');
  assert.equal(await evaluate(`Object.keys(JSON.parse(localStorage.getItem('${careerSaveKey}')).results).length`),count);
  assert.equal((await run()).variables.aboard,null);
  await reload();
  await resume();
  await wait('!schoolTrip.hidden');
  assert.equal((await run()).nodeId,'lesson');
  assert.equal((await run()).variables.seed,state.variables.seed);
  await reload();
  await resume(true);
  assert.equal((await run()).nodeId,'roam');
  await navigate('hall');
  assert.equal((await run()).nodeId,'lesson');
  await cycle('nh west boW bo boE ridge east circle portal mouth');
  await click('#schoolExit');
  // Simulate time spent waiting in the isolated browser profile only.
  await evaluate(`(()=>{
    const key='${careerSaveKey}',d=JSON.parse(localStorage.getItem(key));
    const old=d.runs['whut-day'];
    old.packageVersion='1';
    delete old.variables.diary;
    old.variables.elapsed=211;
    localStorage.setItem(key,JSON.stringify(d));
  })()`);
  await resume();
  await wait('rideTarget.textContent.includes("迟到")');
  assert.equal((await run()).packageVersion,'4');
  assert.equal((await run()).variables.seed,state.variables.seed);
  const lower=await cycle('exit turn plaza bend jh main');
  assert.ok(lower.minY<-5);
  await wait('schoolDialog.open',3300);
  assert.equal((await run()).nodeId,'late');
  await shot('late');
  await choose();await rest(708);await chatAt('room','no');await choose();
  await rest(720);await chatAt('project','decline');await choose();
  const declined=await run();
  assert.equal(declined.choices.lunch,'no');
  assert.equal(declined.choices.notice,'decline');
  await rest(1150);await chatAt('room','study');
  assert.equal((await run()).nodeId,'study');
  await cycle('jh');
  await board();
  await click('#schoolSkip');
  await cycle('west canteen sports arena culture ding junction corner mallGate mall dila');
  await wait('schoolDialog.open',3500);
  assert.equal((await run()).nodeId,'game');
  await choose(2);
  await delay(1350);
  assert.equal((await run()).nodeId,'study');
  await cycle('mallGate corner junction ding culture arena sports canteen libW bookW library');
  await wait('schoolDialog.open',3800);
  assert.equal((await run()).nodeId,'study');
  assert.ok(!((await run()).variables.diary.studied));
  assert.match(await evaluate('schoolActions.innerText'),/30 分钟/);
  const arrived=await evaluate('f.race.storyMinute');
  await choose();
  await wait("schoolDialog.open&&schoolTitle.innerText.includes('自习室')");
  assert.equal((await run()).variables.minute,Math.ceil(arrived)+30);
  assert.equal((await run()).variables.diary.studyMinutes,30);
  assert.equal((await run()).nodeId,'quiet');
  await shot('study');
  await choose();await navigate('dorm');
  await cycle('bookW bo boW west nh dorm');
  await wait('schoolDialog.open',3500);
  assert.match(await evaluate('schoolText.textContent'),/23:00/);await choose();
  assert.equal((await run()).nodeId,'summary');
  await shot('study-summary');
  await continueNight();
  await click('#schoolExit');
  await wait('schoolTrip.hidden&&f.race.storyMinute==null&&!f.race.gameplay.active');
  await resume();
  await wait('!schoolTrip.hidden&&f.race.storyMinute>=1380');
  assert.equal((await run()).variables.diary.studyMinutes,30);
  await click('#schoolExit');
  await resume(true);
  await navigate('hall');
  await cycle('nh');
  await board();
  await evaluate("f.ui.travel.click()");
  await wait("schoolTrip.hidden&&f.race.storyMinute==null&&f.ui.travel.textContent==='选择目的地'");
  await evaluate(`if(!f.ui.travelDialog.open)f.ui.travel.click();f.ui.travelChoices.querySelector('[data-destination="${returnDestination}"]').click()`);
  await wait(`f.activeCampus==="${returnDestination}"&&!f.pendingCampus`);
  assert.ok(await evaluate('!f.race.gameplay.active&&schoolEntry.hidden'));
  await travel();
  await resume();
  await wait('!schoolSkip.hidden');
  await evaluate('f.ui.startTrial.click()');
  await wait('schoolTrip.hidden&&f.race.phase!=="free"',3800);
  assert.ok(await evaluate('f.race.storyMinute==null && f.race.gameplay.active.actionId!=="campus-ride"'));
  assert.deepEqual(await evaluate('issues'),[]);
  console.log('Pause, cancellation, restoration, double skip, campus transfer, refresh, restart, late self-ride, declined lunch & meeting, unexpected mall, study, return and race replacement passed.');
}
// Count actual texture sources. Do not retain the canvases, textures or scene.
function trackMapUploads() {
  const {WebGL2RenderingContext,HTMLCanvasElement}=globalThis;
  const seen=new WeakSet(),labels=new WeakMap(),scratch=new WeakMap(),readTargets=new WeakMap();
  // "live" counts full-resolution sign images, including layers sharing a texture.
  globalThis.uploadStats={canvases:0,labels:0,pixels:0,maskPixels:0,live:0,workers:0,arrays:0,liveArrays:0,
    mipLayers:0,copiedLayers:0,liveScratch:0};
  const stats=globalThis.uploadStats;
  globalThis.addEventListener('webglcontextlost',()=>globalThis.issues.push('lost WebGL context'),true);
  if(globalThis.Worker)globalThis.Worker=new Proxy(globalThis.Worker,{construct(target,args){
    stats.workers++;
    return Reflect.construct(target,args);
  }});
  const proto=WebGL2RenderingContext.prototype;
  const named=(w,h)=>(w===512&&h===100)||(w===1050&&h===205);
  // Each plate still has four vertices and six indices. Only identical
  // artwork may use the same array layer. Observe both sides of that link.
  const text=new WeakMap(),ctx=globalThis.CanvasRenderingContext2D.prototype;
  const fill=ctx.fillText,buffer=proto.bufferData;
  let batch=null;
  ctx.fillText=function(value,...args) {
    if(named(this.canvas.width,this.canvas.height)){
      if(!text.has(this.canvas))text.set(this.canvas,[]);
      text.get(this.canvas).push(String(value));
    }
    return fill.call(this,value,...args);
  };
  proto.bufferData=function(target,data,...args) {
    if(batch&&target===this.ARRAY_BUFFER&&data instanceof Float32Array){
      for(let p=0;p<data.length;p+=15)
        batch.vertices.push([data[p+14],...data.subarray(p+11,p+14),...data.subarray(p+6,p+9)]);
    }else if(batch&&target===this.ELEMENT_ARRAY_BUFFER&&data instanceof Uint32Array){
      batch.indices=[...data];
      globalThis.signBatch=batch;
      batch=null;
    }
    return buffer.call(this,target,data,...args);
  };
  function record(canvas,mask) {
    if(!seen.has(canvas)){seen.add(canvas);stats.canvases++;}
    stats.labels++;
    stats.pixels+=canvas.width*canvas.height;
    if(mask)stats.maskPixels+=canvas.width*canvas.height;
    const words=text.get(canvas);
    text.delete(canvas);
    return words;
  }
  const upload=proto.texImage2D,remove=proto.deleteTexture;
  const allocate=proto.texStorage3D,uploadLayer=proto.texSubImage3D,mipmap=proto.generateMipmap;
  const storage=proto.texStorage2D,stage=proto.texSubImage2D,attach=proto.framebufferTexture2D,copy=proto.copyTexSubImage3D;
  function recordLayer(array,level,x,y,layer,width,height,depth) {
    if(!array||level!==0||x!==0||y!==0||depth!==1||!Number.isInteger(layer)||layer<0||layer>=array.depth||
        array.layers.has(layer)||width!==array.width||height!==array.height) {
      globalThis.issues.push('Expected one complete, distinct array layer per campus sign');
    } else array.layers.add(layer);
  }
  proto.texImage2D=function(...args) {
    const canvas=args[5];
    if(args.length===6&&canvas instanceof HTMLCanvasElement&&named(canvas.width,canvas.height)) {
      const texture=this.getParameter(this.TEXTURE_BINDING_2D);
      labels.set(texture,{depth:1});
      stats.live++;
      record(canvas,args[2]===this.R8&&args[3]===this.RED&&args[4]===this.UNSIGNED_BYTE);
    }
    return upload.apply(this,args);
  };
  proto.texStorage3D=function(...args) {
    const [target,levels,format,width,height,depth]=args;
    if(target===this.TEXTURE_2D_ARRAY&&named(width,height)) {
      const texture=this.getParameter(this.TEXTURE_BINDING_2D_ARRAY);
      labels.set(texture,{width,height,depth,format,levels,layers:new Set(),text:[]});
      stats.live+=depth;
      stats.arrays++;
      stats.liveArrays++;
    }
    return allocate.apply(this,args);
  };
  proto.texSubImage3D=function(...args) {
    const [target,level,x,y,layer,width,height,depth,format,type,canvas]=args;
    if(target===this.TEXTURE_2D_ARRAY&&canvas instanceof HTMLCanvasElement&&named(canvas.width,canvas.height)) {
      const array=labels.get(this.getParameter(this.TEXTURE_BINDING_2D_ARRAY));
      recordLayer(array,level,x,y,layer,width,height,depth);
      if(width!==canvas.width||height!==canvas.height)globalThis.issues.push('Cropped campus sign');
      array.text[layer]=record(canvas,array.format===this.R8&&format===this.RED&&type===this.UNSIGNED_BYTE);
    }
    return uploadLayer.apply(this,args);
  };
  proto.texStorage2D=function(...args) {
    const [target,levels,format,width,height]=args;
    if(target===this.TEXTURE_2D&&levels===1&&named(width,height)) {
      scratch.set(this.getParameter(this.TEXTURE_BINDING_2D),{width,height,format,pending:false});
      stats.liveScratch++;
    }
    return storage.apply(this,args);
  };
  proto.framebufferTexture2D=function(...args) {
    const [target,attachment,,texture]=args;
    if(target===this.READ_FRAMEBUFFER&&attachment===this.COLOR_ATTACHMENT0&&scratch.has(texture))
      readTargets.set(this.getParameter(this.READ_FRAMEBUFFER_BINDING),scratch.get(texture));
    return attach.apply(this,args);
  };
  proto.texSubImage2D=function(...args) {
    const [target,level,x,y,format,type,canvas]=args;
    if(target===this.TEXTURE_2D&&canvas instanceof HTMLCanvasElement&&named(canvas.width,canvas.height)) {
      const image=scratch.get(this.getParameter(this.TEXTURE_BINDING_2D));
      if(!image||image.pending||level!==0||x!==0||y!==0||image.width!==canvas.width||image.height!==canvas.height)
        globalThis.issues.push('Missing, overwritten or partial campus sign staging texture');
      else image.pending=true;
      image.words=record(canvas,image.format===this.R8&&format===this.RED&&type===this.UNSIGNED_BYTE);
    }
    return stage.apply(this,args);
  };
  proto.copyTexSubImage3D=function(...args) {
    const [target,level,x,y,layer,sx,sy,width,height]=args;
    if(target===this.TEXTURE_2D_ARRAY&&named(width,height)) {
      const array=labels.get(this.getParameter(this.TEXTURE_BINDING_2D_ARRAY));
      const image=readTargets.get(this.getParameter(this.READ_FRAMEBUFFER_BINDING));
      recordLayer(array,level,x,y,layer,width,height,1);
      if(!image?.pending||sx!==0||sy!==0||image.width!==width||image.height!==height||image.format!==array?.format)
        globalThis.issues.push('Expected a full copy from the matching campus sign attachment');
      else {array.text[layer]=image.words;image.pending=false;stats.copiedLayers++;}
    }
    return copy.apply(this,args);
  };
  proto.generateMipmap=function(target) {
    if(target===this.TEXTURE_2D_ARRAY) {
      const array=labels.get(this.getParameter(this.TEXTURE_BINDING_2D_ARRAY));
      if(array) {
        if(array.layers.size!==array.depth||array.levels!==1+Math.floor(Math.log2(Math.max(array.width,array.height))))
          globalThis.issues.push('Incomplete campus sign mip chain');
        stats.mipLayers+=array.layers.size;
        batch={text:array.text,vertices:[]};
      }
    }
    return mipmap.call(this,target);
  };
  proto.deleteTexture=function(texture) {
    if(scratch.delete(texture))stats.liveScratch--;
    const label=labels.get(texture);
    if(labels.delete(texture)) {
      stats.live-=label.depth;
      if(label.layers)stats.liveArrays--;
    }
    return remove.call(this,texture);
  };
}

// Derive the expected layers from the unmasked paint commands, independent
// of texture identity. Keep the original face counts even for shared text.
async function expectedPlates(id,faces) {
  const game=await import('../src/test-exports.js');
  game.setActiveCampus(id);
  game.buildRidingScene(id);
  const keys=new Map(),text=[],vertices=[],indices=[];
  try{
    assert.equal(game.signs.length,faces);
    for(const {canvas,shape} of game.signs){
      const words=[],colors=[];
      canvas.paint({fillRect(){},fillText(value){words.push(String(value));},
        set fillStyle(value){colors.push(value);}},canvas.width,canvas.height);
      const key=JSON.stringify([words,colors]);
      if(!keys.has(key)){
        keys.set(key,keys.size);
        text.push(words);
      }
      const palette=colors.flatMap(color=>game.rgb(color).map(Math.fround));
      assert.equal(palette.length,6);
      const base=vertices.length;
      for(let i=0;i<4;i++)vertices.push([keys.get(key),...palette]);
      for(const index of shape.indices)indices.push(base+index);
    }
    assert.equal(indices.length,faces*6);
    return {text,vertices,indices};
  }finally{game.clearWorldShapes();}
}

async function measureTravel(before) {
  const cycles=[];
  const expected=new Map();
  const checkLabels=async(id,prior)=>{
    const now=await evaluate('uploadStats');
    assert.equal(now.liveScratch,0,'Sign staging texture left allocated after upload');
    const faces={whut:97,gdut:13,zzu:13}[id];
    if(faces){
      if(!expected.has(id))expected.set(id,await expectedPlates(id,faces));
      const original=expected.get(id),count=original.text.length;
      assert.equal(count,faces-(id==='whut'?21:1),'Only duplicate sign artwork is shared');
      const uploaded=await evaluate('signBatch');
      assert.equal(uploaded.vertices.length,faces*4);
      assert.deepEqual(uploaded,original,id+' plate text, layer, paper, ink and triangle order');
      assert.equal(now.canvases,1,'All named signs use the same scratch canvas');
      assert.equal(now.labels-prior.labels,count);
      assert.equal(now.live,count,'Previous campus textures still allocated');
      assert.equal(now.arrays-prior.arrays,1,'Same-sized campus signs share one array texture');
      assert.equal(now.liveArrays,1,'Previous campus sign array still allocated');
      assert.equal(now.mipLayers-prior.mipLayers,count,'Every sign layer has its own complete mip chain');
      assert.equal(now.pixels-prior.pixels,count*(mobile?512*100:1050*205));
      assert.equal(now.maskPixels-prior.maskPixels,now.pixels-prior.pixels,'All two-colour campus signs retain full resolution in R8');
      if(mobile)assert.equal(now.workers,0,'Speculative map generation on touch');
    }
    return now;
  };
  await checkLabels('whut',before);
  for(let i=0;i<6;i++) {
    const id=i%2?'whut':returnDestination;
    const prior=await evaluate('uploadStats');
    const start=performance.now();
    await evaluate(`f.arriveAtStation(); f.ui.travel.click();
      f.ui.travelChoices.querySelector('[data-destination="${id}"]').click()`);
    await wait(`f.activeCampus==='${id}'&&!f.pendingCampus`);
    const load=performance.now()-start;
    await evaluate('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
    const glError=await evaluate("f.canvas.getContext('webgl2').getError()");
    assert.equal(glError,0);
    await call('HeapProfiler.collectGarbage');
    const memory=await call('Runtime.getHeapUsage');
    cycles.push({id,loadMs:load,glError,...memory,uploads:await checkLabels(id,prior)});
  }
  if(mobile) {
    const visits=[];
    for(const id of ['gdut','zzu','whut','zzu','gdut','whut','shunde2']){
      const prior=await evaluate('uploadStats');
      const portrait=visits.length%2===1;
      await call('Emulation.setDeviceMetricsOverride',{width:portrait?390:844,height:portrait?664:390,deviceScaleFactor:3,mobile});
      await wait('innerWidth==='+ (portrait?390:844));
      await evaluate('f.arriveAtStation();f.ui.travel.click()');
      await click('[data-destination="'+id+'"]');
      await wait('f.activeCampus==="'+id+'"&&!f.pendingCampus');
      const uploads=await checkLabels(id,prior);
      await click('#phoneToggle');await click('[data-app=map]');await wait('!mapScreen.hidden');
      await click('#mapIn');await click('#mapLocate');await click('#mapReturn');await click('#phoneClose');
      await wait('mapScreen.hidden&&!phone.open');
      assert.equal(await evaluate("f.canvas.getContext('webgl2').getError()"),0);
      visits.push({id,portrait,uploads,heap:await call('Runtime.getHeapUsage')});
    }
    await writeFile(resolve(out,'touch-travel.json'),JSON.stringify(visits,null,2));
  }
  console.log(cycles.map(row=>[row.id,row.loadMs,row.usedSize]));
  await writeFile(resolve(out,'travel-memory.json'),JSON.stringify(cycles,null,2));
  assert.ok(cycles.every(c=>c.usedSize>0));
  assert.deepEqual(await evaluate('issues'),[]);
}
async function english() {
  await click('#schoolExit');
  await evaluate("f.openSettings();f.ui.settingsLanguage.value='en';f.ui.settingsLanguage.dispatchEvent(new Event('change'));f.closeSettings();f.updateHud();void 0");
  await click('#menuButton');await click('#rcNav-story');
  assert.equal(await evaluate('schoolStart.textContent'),'Resume story');
  await click('#schoolStart');
  await today();
  assert.match(await evaluate('phoneBody.innerText'),/Jianhu Main Hall/);
  assert.ok(await evaluate('phoneBody.scrollWidth<=phoneBody.clientWidth+1'));
  await shot('english-schedule');
  if(mobile){
    await call('Emulation.setDeviceMetricsOverride',{width:350,height:720,deviceScaleFactor:1,mobile});
    await delay(300);await shot('english-portrait');
    assert.ok(await evaluate('phoneBody.scrollWidth<=phoneBody.clientWidth+1'));
    await call('Emulation.setDeviceMetricsOverride',{width:844,height:390,deviceScaleFactor:1,mobile});await delay(250);
  }
  await click('#phoneClose');
  await cycle('nh');
  await click('#schoolBoard');
  await choose();
  await wait('!schoolSkip.hidden');
  assert.match(await evaluate('rideTarget.textContent'),/Shuttle/);
  await click('#schoolSkip');
  await cycle('main');
  await wait('schoolDialog.open');
  assert.match(await evaluate('schoolText.textContent'),/Right on time/);
  assert.deepEqual(await evaluate('issues'),[]);
  await shot('english');
}
async function pick(label) {
  await wait('schoolDialog.open');
  const index=await evaluate(`[...schoolActions.children].findIndex(b=>b.textContent.includes(${JSON.stringify(label)}))`);
  assert.ok(index>=0,label+' '+await evaluate('schoolActions.innerText'));
  await choose(index+1);
}
async function publicLights(){
  await cycle('nh');
  await rest(1377);await navigate('dorm');
  await evaluate('f.race.rider.heading=-1.04;f.cameraRevision++;void 0');
  await wait('f.race.storyMinute>=1379',30000);
  assert.ok(await evaluate('f.race.storyMinute<1380'));
  await shot('public-on');
  await wait('f.race.storyMinute>=1380',12000);
  await delay(210);await shot('public-out');
  await click('#schoolExit');
  assert.deepEqual(await evaluate('issues'),[]);
  console.log('Zhiyuan canteen lights at 22:59 and 23:00.');
}
async function shuttleFilm(){
  assert.equal((await run()).nodeId,'roam');
  await cycle('nh');
  await wait('!schoolBoard.hidden');
  await click('#schoolBoard');await pick('西院站');await wait('!schoolSkip.hidden');
  const passages=[];
  for(const place of ['nanhu','west']){
    await wait('f.race.rider.position[1]<-.35',160000);
    const encoder=spawn(process.env.WHUT_ENCODER,['-loglevel','error','-y','-f','image2pipe','-vcodec','mjpeg','-r','12','-i','pipe:0','-vf','format=yuv420p','-an','-vcodec','libx264','-preset','fast','-crf','18','-movflags','+faststart',resolve(out,place+'-shuttle.mp4')],{windowsHide:true,stdio:['pipe','ignore','inherit']});
    const done=once(encoder,'exit');
    let frames=0,lowest=0;
    const start=await evaluate('f.race.freeClock');
    for(;;){
      const [now,h]=await evaluate('[f.race.freeClock,f.race.rider.position[1]]');
      lowest=Math.min(lowest,h);
      if(h>-.1||now-start>25)break;
      if(frames<12*(now-start)){
        const {data}=await call('Page.captureScreenshot',{format:'jpeg',quality:93});
        while(frames<12*(now-start)){
          if(!encoder.stdin.write(Buffer.from(data,'base64')))await once(encoder.stdin,'drain');
          frames++;
        }
      }else await delay(20);
    }
    encoder.stdin.end();assert.equal((await done)[0],0);
    assert.ok(lowest<-5&&frames>120);
    passages.push({place,frames,lowest});console.log(passages.at(-1));
  }
  await click('#schoolSkip');await wait('schoolSkip.hidden');
  const pos=await evaluate('f.race.rider.position');
  assert.ok(Math.hypot(pos[0]-whut.nodes.westBus[0],pos[2]-whut.nodes.westBus[1])<1);
  await click('#schoolExit');
  assert.deepEqual(await evaluate('issues'),[]);
  await writeFile(resolve(out,'shuttle.json'),JSON.stringify({passages,pos},null,2));
}
// Seed only the test profile. Delivery still requires riding to the right place.
async function seededMorning(seed) {
  await click('#schoolExit');
  await evaluate(`(()=>{
    const key='${careerSaveKey}',save=JSON.parse(localStorage.getItem(key));
    save.runs['whut-day'].variables.seed=${seed};
    localStorage.setItem(key,JSON.stringify(save));
  })()`);
  await click('#menuButton');await click('#rcNav-story');await click('#schoolRestart');await wait('!schoolTrip.hidden');
  assert.equal((await run()).variables.seed,seed);
  assert.ok(await evaluate('!phoneToggle.hidden&&!schoolDialog.open&&!phone.open'));
  assert.equal((await run()).variables.diary.inbox.id,'');
}
async function readMessage(id) {
  await wait(`JSON.parse(localStorage.getItem('${careerSaveKey}')).runs['whut-day'].variables.diary.mail.letters.some(m=>m.id==='${id}'&&m.status==='pending')`,4000);
  const item=(await run()).variables.diary.mail.letters.find(m=>m.id===id);
  assert.ok(item&&!item.read);
  await chatAt(item.thread);
  assert.ok(await evaluate('phone.open&&phoneBody.querySelector(".bubble").innerText.length>0'));
  assert.ok((await run()).variables.diary.mail.letters.find(m=>m.id===id).read);
}
async function chat() {
  await seededMorning(287);
  await pedal('gas',true);
  await wait('phoneAlert.innerText.includes("闹钟")',20000);
  assert.ok(await evaluate('f.race.rider.speed>1.15&&!schoolDialog.open'));
  assert.equal((await run()).variables.diary.inbox.id,'breakfast');
  await pedal('gas',false);
  await click('#phoneAlert');
  assert.ok(await evaluate('phone.open&&f.race.rider.speed>1.15'));
  const pose=await evaluate('f.race.rider.position');
  await delay(320);assert.deepEqual(await evaluate('f.race.rider.position'),pose);
  assert.ok(await evaluate('phoneAlert.hidden&&!schoolDialog.open'));
  await shot('banter-request');await phoneAction('yes');
  await chatAt('road-breakfast');
  assert.match(await evaluate('phoneBody.innerText'),/机器人/);
  assert.equal((await run()).variables.diary.active,'');
  await shot('banter');await click('#phoneClose');
  await wait(`!JSON.parse(localStorage.getItem('${careerSaveKey}')).runs['whut-day'].variables.diary.inbox.id`,13000);
  assert.ok(await evaluate('!schoolDialog.open&&!phone.open&&!schoolTrip.hidden'));
  await click('#schoolExit');
  assert.deepEqual(await evaluate('issues'),[]);
  console.log('Live riding, immediate chat, casual reply and return to free riding passed on',platform);
}
async function freeShuttle() {
  const save=()=>evaluate(`localStorage.getItem('${careerSaveKey}')`);
  const before=await save();
  const visible='Boolean(schoolBoard.getClientRects().length)';
  console.log('Free arrival',await evaluate('[f.race.rider.position,f.race.gameplay.active,schoolTrip.hidden]'));
  assert.ok(!await evaluate(visible));
  assert.ok(await evaluate("!f.race.gameplay.request('campus-shuttle',{start:'nh',end:'jh'})"));
  await pedal('gas',true);
  await wait(visible,12000);
  await pedal('gas',false);
  assert.ok(await evaluate('f.race.rider.speed>1.15&&!schoolDialog.open'));
  await shot('free-stop');
  await click('#schoolBoard');
  assert.ok(await evaluate('schoolDialog.open&&schoolClose.hidden&&schoolActions.children.length===4'));
  assert.equal(await evaluate('schoolActions.querySelectorAll(".route-stop").length'),0);
  await pick('继续骑行');
  await cycle('nh');
  await delay(350);
  console.log('At Zhiyuan',await evaluate('[f.race.rider.position,schoolTrip.hidden,schoolBoard.hidden,'+visible+']'));
  assert.ok(await evaluate(visible),'No boarding control at Zhiyuan with story off');
  const ride=async name=>{
    await wait(visible);
    await click('#schoolBoard');
    await pick(name);
    await wait('!schoolSkip.hidden&&!schoolTrip.hidden');
    assert.ok(await evaluate("f.race.gameplay.active?.actionId==='campus-shuttle'&&!phoneToggle.hidden&&schoolExit.hidden&&f.race.storyMinute==null"));
  };
  const skip=async stop=>{
    await click('#schoolSkip');
    await wait(visible);
    assert.ok(await evaluate(`schoolTrip.hidden&&!f.race.gameplay.active&&schoolBoard.textContent.includes('${stop}')`));
  };
  await ride('鉴湖站');
  const p=await evaluate('f.race.rider.position');
  await delay(2950);
  await click('#schoolPause');
  const paused=await evaluate('f.race.rider.position');
  assert.notDeepEqual(p,paused);
  await delay(300);
  assert.deepEqual(await evaluate('f.race.rider.position'),paused);
  await shot('free-ride');
  await click('#schoolPause');
  await skip('鉴湖站');
  await ride('西院站');await skip('西院站');
  // Stand beside the West Campus shelter, beyond the radius of the road node.
  const west=whut.lots.find(x=>x.form==='station'&&x.name==='西院站');
  await evaluate(`Object.assign(f.race.rider,{position:[${west.x},.043,${west.z+3}],speed:0});void 0`);
  await delay(350);
  const [x,,z]=await evaluate('f.race.rider.position');
  assert.ok(Math.hypot(x-whut.nodes.westBus[0],z-whut.nodes.westBus[1])>22);
  await shot('free-shelter');
  await ride('东院站');await skip('东院站');
  await ride('南湖智园站');await skip('南湖智园站');
  await cycle('dorm');await wait('schoolBoard.hidden');
  assert.equal(await save(),before);
  await cycle('nh');await wait(visible);
  await click('#menuButton');await click('#rcNav-story');await click('#schoolStart');await wait('!schoolTrip.hidden');
  await cycle('nh');await wait(visible);
  assert.ok(await evaluate('schoolTrip.contains(schoolBoard)&&!phoneToggle.hidden&&document.querySelectorAll("#schoolBoard").length===1'));
  await click('#schoolBoard');await pick('继续骑行');await click('#schoolExit');
  await wait(visible);
  const savedStory=await save();
  assert.ok(savedStory&&savedStory!==before);
  await ride('鉴湖站');await skip('鉴湖站');
  assert.equal(await save(),savedStory);
  await ride('南湖智园站');
  await click('#menuButton');await click('#rcNav-explore');await click('#travel');
  await wait('schoolTrip.hidden&&!f.race.gameplay.active');
  assert.ok(await evaluate('!f.race.paused&&f.race.storyMinute==null'));
  assert.deepEqual(await evaluate('issues'),[]);
  console.log('Free shuttle passed: moving, decline, pause, four stops, shelter, resume riding, no story save and travel cancellation on',platform);
}
async function moving() {
  const movingDialog=async selector=>{
    await pedal('gas',false);
    const clock=await evaluate('f.race.storyMinute');
    await click(selector);
    assert.ok(await evaluate('(schoolDialog.open||phone.open)&&f.race.rider.speed>1.15'));
    const frozen=await evaluate('[f.race.rider.position,f.race.storyMinute]');
    assert.ok(frozen[1]>=clock);
    await delay(300);
    assert.deepEqual(await evaluate('[f.race.rider.position,f.race.storyMinute]'),frozen);
  };
  assert.equal((await run()).nodeId,'roam');
  assert.ok(await evaluate('schoolBoard.hidden'));
  await pedal('gas',true);await wait('f.race.rider.speed>4');
  await movingDialog('#phoneToggle');await click('[data-app=schedule]');
  await shot('today-moving');await click('#phoneClose');
  await pedal('gas',true);
  await wait('!schoolBoard.hidden');
  assert.ok(await evaluate('!schoolDialog.open&&f.race.rider.speed>1.15'));
  await shot('nearby-shuttle');
  await movingDialog('#schoolBoard');
  assert.match(await evaluate('schoolTitle.innerText'),/智园站/);
  await shot('shuttle-moving');
  await pick('继续骑行');
  assert.ok(await evaluate('schoolSkip.hidden&&!schoolDialog.open'));
  await click('#schoolBoard');await pick('鉴湖站');
  await wait('!schoolSkip.hidden');
  await today();
  const paused=await evaluate('[f.race.storyMinute,f.race.rider.position]');
  await delay(320);assert.deepEqual(await evaluate('[f.race.storyMinute,f.race.rider.position]'),paused);
  await click('#phoneClose');
  assert.ok(await evaluate('!schoolSkip.hidden'));
  await click('#schoolSkip');
  await wait('rideTarget.textContent.includes("鉴湖主楼")');
  await cycle('main');await wait('schoolDialog.open');
  await choose();await rest(708);await chatAt('room','yes');
  assert.equal((await run()).nodeId,'food');
  await navigate('library',false);assert.equal((await run()).nodeId,'food');
  await navigate('library');
  const next=await run();
  assert.equal(next.nodeId,'browse');
  assert.equal(next.variables.diary.studied,false);
  assert.equal(next.variables.diary.done.favour,undefined);
  await cycle('jh');
  for(const name of ['西院站','东院站','南湖智园站']){
    await wait('!schoolBoard.hidden');
    await click('#schoolBoard');await pick(name);await wait('!schoolSkip.hidden');
    await click('#schoolSkip');
  }
  await wait('!schoolBoard.hidden');
  await click('#schoolBoard');await pick('鉴湖站');await wait('!schoolSkip.hidden');
  await navigate('mall');
  assert.equal((await run()).nodeId,'mall');
  assert.ok(await evaluate('schoolSkip.hidden&&!schoolDialog.open'));
  await click('#schoolExit');
  // Starting a delivery from Nanhu leaves enough time for one real timetable.
  await click('#menuButton');await click('#rcNav-story');await click('#schoolRestart');await wait('!schoolTrip.hidden');
  await rest(708);await chatAt('room','yes');
  await cycle('nh');await wait('!schoolBoard.hidden');await click('#schoolBoard');await pick('鉴湖站');
  await wait('!schoolSkip.hidden');
  const lunch=(await run()).variables;
  assert.ok(lunch.foodLeft>90&&lunch.aboard.end==='jh');
  await click('#schoolExit');
  await evaluate(`(()=>{const key='${careerSaveKey}',d=JSON.parse(localStorage.getItem(key)),r=d.runs['whut-day'];r.packageVersion='2';delete r.variables.diary.mail;localStorage.setItem(key,JSON.stringify(d));})()`);
  await click('#menuButton');await click('#rcNav-story');await click('#schoolStart');
  assert.equal((await run()).packageVersion,'4');
  assert.equal((await run()).variables.course,'math');
  await wait('!schoolSkip.hidden');await click('#schoolSkip');await wait('schoolDialog.open',4500);
  assert.equal((await run()).nodeId,'thanks');
  assert.equal((await run()).variables.diary.done.favour,0);
  await choose();await today();await phoneAction('sleep');await choose();
  await wait('!schoolTrip.hidden');
  assert.equal((await run()).variables.day,1);
  await chatAt('room','yes');
  assert.equal((await run()).variables.diary.active,'friend0');
  await cycle('dormS canteen');await wait('schoolDialog.open');
  assert.match(await evaluate('schoolText.textContent'),/豆浆/);
  await shot('breakfast');await click('#schoolClose');assert.deepEqual(await evaluate('issues'),[]);
  console.log('Moving Today and boarding, resume, all four stations, lunch and onboard changes passed on',platform);
}
async function bumpRide(){
  assert.equal((await run()).nodeId,'roam');
  const site=campusLayout(whut).speedBumps[1];
  const samples=await evaluate(`(async()=>{
    const {race,preferences}=f,b=${JSON.stringify(site)};
    const rider=race.rider;
    Object.assign(preferences,{traffic:'off',cameraView:'first',cameraMotion:false});
    const place=(d,speed=0)=>{
      Object.assign(rider,{position:[b.x+b.dx*d,b.y+.002,b.z+b.dz*d],heading:Math.atan2(b.dz,b.dx),
        speed,steering:0,yawRate:0,terrainContact:undefined,terrainPitch:undefined});
      race.moved=true;race.previousRiderPose=null;f.cameraRevision++;
    };
    const trace=[];
    for(const start of [6,15]){
      place(-3,start);
      let height=0,air=0,landings=0;
      for(let i=0;i<360;i++){
        race.step({gas:false,brake:false,steering:0});
        height=Math.max(height,rider.position[1]-b.y-.002);
        const c=rider.terrainContact;
        if(!c.front&&!c.rear)air++;
        if(c.landing>0)landings++;
        if((rider.position[0]-b.x)*b.dx+(rider.position[2]-b.z)*b.dz>7)break;
      }
      trace.push({start,height,air,landings,ground:rider.terrainContact.groundedSupport});
    }
    place(-4.6);
    return trace;
  })()`);
  assert.ok(samples[0].height>.025&&samples[0].height<.06&&samples[0].air===0&&samples[0].ground);
  assert.ok(samples[1].height>.10&&samples[1].height<.22&&samples[1].air>5&&samples[1].landings===1&&samples[1].ground);
  await delay(600);await shot('bump');
  assert.deepEqual(await evaluate('issues'),[]);
  await writeFile(resolve(out,platform+'-bump.json'),JSON.stringify(samples,null,2));
  console.log('Bump ride passed',platform,samples);
}
async function parcel() {
  const quiet=async()=>{
    assert.doesNotMatch(await evaluate('[rideHint,rideTarget,phoneAlert.hidden?null:phoneAlert,phone.open?phoneBody:null].map(n=>n?.innerText).join(" ")'),
      /附近|巴掌|巨型|纸箱|衣柜|取件码末尾|XXL|雨伞|一把伞|折起来/);
  };
  const ride=async(start=true)=>{
    if(start)await seededMorning(2);
    else await wait('!schoolTrip.hidden');
    await quiet();await today();await quiet();
    assert.doesNotMatch(await evaluate('phoneBody.innerText'),/取件|取个件|钥匙|同桌/);
    await shot('today');await click('#phoneClose');
    assert.equal((await run()).variables.diary.inbox.draw,0);
    await cycle('zhiyuan');await wait('phoneAlert.innerText.includes("帮我取个件")',3500);await quiet();
    assert.match(await evaluate('phoneAlert.innerText'),/室友[\s\S]*帮我取个件/);
  };
  await ride();await shot('incoming');
  await readMessage('parcel0');await quiet();
  assert.match(await evaluate('phoneBody.innerText'),/慧园/);
  await shot('parcel-invite');
  await phoneAction('yes');await quiet();
  assert.equal((await run()).variables.diary.active,'parcel0');
  await today();await quiet();await click('#phoneClose');
  await cycle('dorm dormS hui food');await wait('schoolDialog.open');
  assert.equal((await run()).variables.diary.done.parcel0,0);
  assert.match(await evaluate('schoolText.textContent'),/衣柜[\s\S]*一把伞/);
  await choose();await click('#schoolExit');
  const restart=async()=>{
    await click('#menuButton');await click('#rcNav-story');await click('#schoolRestart');await wait('!schoolTrip.hidden');
    await ride(false);
  };
  await restart();
  const {inbox}=(await run()).variables.diary;
  await click('#schoolExit');await click('#menuButton');await click('#rcNav-story');await click('#schoolStart');
  assert.deepEqual((await run()).variables.diary.inbox,inbox);
  await readMessage('parcel0');await phoneAction('no');
  assert.equal((await run()).variables.diary.skipped.parcel0,0);
  await click('#schoolExit');await restart();
  await cycle('dorm nh west boW bo boE ridge');
  await wait(`!JSON.parse(localStorage.getItem('${careerSaveKey}')).runs['whut-day'].variables.diary.inbox.id`,3500);
  const diary=(await run()).variables.diary;
  assert.ok(!diary.active&&!diary.miss&&!diary.inbox.id);
  assert.deepEqual(diary.skipped,{});assert.deepEqual(diary.done,{});
  assert.equal(diary.mail.letters.find(m=>m.id==='parcel0').status,'expired');
  await today();assert.doesNotMatch(await evaluate('phoneBody.innerText'),/取件|取个件|钥匙|同桌/);
  await click('#phoneClose');await click('#schoolExit');
  await click('#menuButton');await click('#rcNav-story');await click('#schoolRestart');await wait('!schoolTrip.hidden');
  await navigate('mall');
  assert.equal((await run()).nodeId,'mall');
  await cycle('zhiyuan');
  await wait('phoneAlert.innerText.includes("帮我取个件")');
  await wait('phoneAlert.hidden',16000);
  assert.ok(await evaluate('!schoolDialog.open&&!phoneToggle.querySelector("b").hidden'));
  await readMessage('parcel0');
  assert.match(await evaluate('phoneBody.innerText'),/改道/);
  await click('#phoneClose');
  const after=await run();
  assert.equal(after.nodeId,'mall');
  assert.equal(after.variables.diary.mail.letters.find(m=>m.id==='parcel0').status,'pending');
  assert.deepEqual(after.variables.diary.skipped,{});
  assert.ok(await evaluate('!phone.open&&!schoolDialog.open&&rideTarget.textContent.includes("佰港城")'));
  await click('#schoolExit');
  assert.deepEqual(await evaluate('issues'),[]);
  console.log('No spoilers, accept, ignore while navigating, resume unread, decline and ride away passed on',platform);
}
async function openDay() {
  const next=async()=>{
    await today();await phoneAction('sleep');
    assert.equal((await run()).nodeId,'summary');
    await choose();
    assert.equal((await run()).nodeId,'roam');
  };
  const turns=[];
  await seededMorning(764);
  await cycle('zhiyuan');await readMessage('keys0');await phoneAction('yes');
  assert.equal((await run()).variables.diary.active,'keys0');
  await cycle('dorm nh');await wait('schoolDialog.open');
  const state=await run();
  assert.equal(state.nodeId,'report');assert.equal(state.variables.diary.done.keys0,0);
  await shot('keys');await choose();
  await next();
  await cycle('nh');await readMessage('keys1');await phoneAction('yes');
  const before=await run();assert.equal(before.variables.diary.active,'keys1');
  await click('#schoolExit');await click('#menuButton');await click('#rcNav-story');await click('#schoolStart');
  const resumed=await run();
  assert.equal(resumed.variables.diary.active,'keys1');
  assert.equal(resumed.variables.seed,before.variables.seed);
  await cycle('west canteen');
  await wait('schoolDialog.open');
  assert.equal((await run()).variables.diary.done.keys1,1);
  await shot('tomorrow');await choose();
  for(let day=2;day<=10;day++){
    await next();
    const r=await run();
    assert.equal(r.variables.day,day);
    assert.equal(r.variables.seed,before.variables.seed);
    turns.push({day,meeting:r.variables.meeting,cancelled:r.variables.cancelled});
    if(day===2){
      await cycle('dormS');await readMessage('keys2');await phoneAction('yes');
      await today();await phoneAction('free');
      assert.equal((await run()).variables.diary.skipped.keys2,day);
    }else{
      await rest(708);
      assert.ok(await evaluate('f.race.storyMinute>=708'));
      if(day===8||day===9){
        assert.equal(r.variables.cancelled,true);
        const log=(await run()).variables.diary;
        assert.ok(log.mail.seen.includes('cancelled')&&!log.mail.seen.includes('missed0'));
        assert.notEqual(log.skipped.class,day);
      }
    }
  }
  await cycle('nh');await readMessage('missed0');await shot('week-two');await phoneAction('yes');
  await cycle('dorm zhiyuan');await wait('schoolDialog.open');
  assert.equal((await run()).variables.diary.done.missed0,10);
  await choose();await click('#schoolExit');
  assert.ok(await evaluate('!f.race.gameplay.active&&f.race.storyMinute==null'));
  assert.deepEqual(await evaluate('issues'),[]);
  await writeFile(resolve(out,platform+'-open.json'),JSON.stringify({turns,diary:(await run()).variables.diary},null,2));
  console.log('Open day passed. Accept, stop, restore, abort, next-day reply, ten day changes and missed roll call.');
}
async function arcade() {
  const scene='document.querySelector("#schoolArcade[open]")';
  await today();await shot('today');await click('#phoneClose');
  await navigate('mall');
  assert.equal((await run()).nodeId,'mall');
  await cycle('dormS canteen sports arena culture ding junction corner mallGate mall dila');
  await wait('schoolDialog.open',4200);
  const start=await run();
  assert.equal(start.nodeId,'game');
  assert.match(await evaluate('schoolTitle.textContent'),/滴蜡DX/);
  assert.ok(start.variables.minute<540);
  await shot('early');
  await choose();
  await wait(scene,2500);
  await evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyT'}))");
  assert.ok(await evaluate('phoneToggle.hidden&&!phone.open'));
  const skin=await evaluate('schoolArcade.dataset.kit');
  assert.equal(skin,mobile?'whut-coral':'everyday-rider');
  await click('#arcadePause');
  const progress='document.querySelector("#schoolArcade progress").value';
  const t=await evaluate(progress);
  await delay(310);assert.equal(await evaluate(progress),t);
  await click('#arcadePause');
  let encoder,done;
  if(process.env.WHUT_ENCODER){
    encoder=spawn(process.env.WHUT_ENCODER,['-loglevel','error','-y','-f','image2pipe','-vcodec','mjpeg','-r','15','-i','pipe:0','-vf','format=yuv420p','-an','-vcodec','libx264','-preset','fast','-crf','17','-movflags','+faststart',resolve(out,platform+'-dila.mp4')],{windowsHide:true,stdio:['pipe','ignore','inherit']});
    done=once(encoder,'exit');
  }
  let frames=0;
  const beats=[[1.7,'dila'],[4.8,'hands'],[6.02,'cross'],[14.35,'miss'],[17.94,'phone'],[19.45,'pair']];
  while(await evaluate(scene)){
    const at=await evaluate('document.querySelector("#schoolArcade progress")?.value??21');
    if(at>=20.99)break;
    if(beats.length&&at>=beats[0][0])await shot(beats.shift()[1]);
    if(encoder&&frames<Math.round(at*15)) {
      const {data}=await call('Page.captureScreenshot',{format:'jpeg',quality:92});
      while(frames<Math.round(at*15)){
        if(!encoder.stdin.write(Buffer.from(data,'base64')))await once(encoder.stdin,'drain');
        frames++;
      }
    }else await delay(22);
  }
  if(encoder){encoder.stdin.end();assert.equal((await done)[0],0);}
  await wait('schoolDialog.open');
  assert.equal(beats.length,0);
  const after=await run();
  assert.equal(after.nodeId,'again');
  assert.equal(after.variables.minute,start.variables.minute+39);
  await choose();
  await wait(scene);
  await delay(1480);await shot('encore');
  await call('Page.reload');
  await delay(670);await wait('globalThis.__FORZERO__?.ready');
  await evaluate('window.f=__FORZERO__;void 0');
  if(await evaluate('f.activeCampus!=="whut"'))await travel();
  await click('#menuButton');await click('#rcNav-story');await click('#schoolStart');
  await wait(scene);
  assert.equal((await run()).nodeId,'encore');
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await wait('!document.querySelector("#schoolArcade")&&schoolDialog.open',2400);
  assert.equal((await run()).nodeId,'again');
  await choose();await wait(scene);
  await click('#arcadeSkip');
  await wait('!schoolTrip.hidden');
  const last=await run();
  assert.equal(last.nodeId,'home');assert.ok(Math.abs(last.variables.minute-after.variables.minute-74)<.01);
  assert.deepEqual(last.variables.position,start.variables.position);
  await chatAt('room');assert.match(await evaluate('phoneBody.innerText'),/充电宝/);await click('#phoneClose');
  assert.equal((await run()).nodeId,'home');
  await delay(1160);
  assert.equal((await run()).nodeId,'home');
  assert.deepEqual(await evaluate('issues'),[]);
  const result={platform,frames,skin,minutes:[start,after,last].map(r=>r.variables.minute),
    position:last.variables.position,paused:true,reloaded:true,cancelled:true,skip:true};
  await writeFile(resolve(out,platform+'-arcade.json'),JSON.stringify(result,null,2));
  console.log('Arcade passed',result);
}
async function afternoon() {
  const before=await evaluate(`localStorage.getItem('${COURIER_KEY}')`);
  await choose();
  assert.ok(await evaluate('!schoolDialog.open&&f.race.storyMinute<540'));
  await rest(708);await chatAt('room');await shot('lunch');await phoneAction('yes');
  assert.equal((await run()).nodeId,'food');
  await cycle('jh');
  await wait('schoolDialog.open',4500);
  assert.equal((await run()).nodeId,'thanks');
  assert.equal(await evaluate(`localStorage.getItem('${COURIER_KEY}')`),before);
  await choose();
  await rest(875);await chatAt('project');await shot('meeting');await phoneAction('join');
  await wait('!schoolBoard.hidden');
  await click('#schoolBoard');
  assert.deepEqual(await evaluate('[...schoolActions.children].map(b=>b.classList.contains("route-stop"))'),[false,true,false,false]);
  await choose(2);
  await wait('!schoolSkip.hidden');
  await click('#schoolSkip');
  await cycle('wut horse');
  await choose();await rest(1150);await chatAt('room','mall');
  await cycle('wut westBus');
  await wait('!schoolBoard.hidden');
  await click('#schoolBoard');
  await choose(1);
  await wait('!schoolSkip.hidden');
  await click('#schoolSkip');
  await cycle('west canteen sports arena culture ding junction corner mallGate mall dila');
  await wait('schoolDialog.open',3800);
  assert.equal((await run()).nodeId,'game');
  await shot('game');
  await choose();
  await wait('document.querySelector("#schoolArcade[open]")');
  await click('#arcadeSkip');
  await choose(2);
  assert.equal((await run()).nodeId,'home');
  await rest(1377);await navigate('dorm');
  await cycle('mallGate corner junction ding culture arena sports canteen dormS lamp');
  await wait("f.race.storyMinute>=1377");
  assert.ok(await evaluate('f.race.storyMinute<1380'));
  await evaluate('f.race.rider.heading=-2.09;f.cameraRevision++;void 0');
  await wait('f.race.storyMinute>=1379',30000);
  assert.ok(await evaluate('f.race.storyMinute<1380'));
  await shot('lights-on');
  await wait('f.race.storyMinute>=1380',18000);
  await delay(250);
  assert.equal(await evaluate('rideHint.textContent'),'宿舍已断电');
  await shot('lights-out');
  await cycle('dorm');
  await wait('schoolDialog.open',3500);
  assert.equal((await run()).nodeId,'summary');
  assert.doesNotMatch(await evaluate('schoolText.textContent'),/路灯/);
  await shot('summary');
  await choose();
  assert.equal((await run()).variables.day,1);
  assert.equal((await run()).nodeId,'roam');
  await click('#schoolExit');
  assert.ok(await evaluate('f.race.phase==="free"&&!f.race.gameplay.active&&schoolTrip.hidden&&f.race.storyMinute==null'));
}
async function openPlay() {
  const url=pathToFileURL(resolve(root,'PLAY.html')).href;
  const entry=process.argv.includes('--root')?pathToFileURL(resolve('PLAY.html')).href:url;
  await call('Page.navigate',{url:entry});
  await wait("document.readyState==='complete'&&!!document.querySelector('.hero')");
  assert.equal(await evaluate('location.href'),url);
  const audit=await evaluate(`(()=>{
    const images=[...document.images];
    const range=document.querySelector('input[type=range]');
    range.value='75';
    range.dispatchEvent(new Event('input'));
    const moved=document.querySelector('.compare').style.getPropertyValue('--pos');
    return {overflow:document.documentElement.scrollWidth-innerWidth,broken:images.filter(i=>!i.naturalWidth).map(i=>i.src),
      moved,images:images.length,files:[...document.links].filter(a=>a.protocol==='file:'&&!a.hash).map(a=>a.href),
      errors:issues,rows:document.querySelectorAll('tbody tr').length};
  })()`);
  assert.deepEqual(audit.broken,[]);
  assert.deepEqual(audit.errors,[]);
  assert.equal(audit.rows,8);
  assert.equal(audit.moved,'75%');
  const videos=await evaluate(`Promise.all([...document.querySelectorAll('video')].map(video=>new Promise((resolve,reject)=>{
    video.addEventListener('loadeddata',()=>resolve([video.videoWidth,video.videoHeight,video.duration]),{once:true});
    video.onerror=()=>reject(Error(video.error?.message||video.src));
    video.preload='auto';video.load();
  })))`);
  assert.equal(videos.length,3);
  assert.ok(videos.every(([w,h,d])=>w>600&&h>300&&d>12));
  console.log('Video decoding',videos);
  assert.ok(audit.overflow<=0);
  await Promise.all(audit.files.map(f=>access(fileURLToPath(f))));
  if(mobile) {
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile});
    await delay(250);
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await shot('play-portrait');
    await call('Emulation.setDeviceMetricsOverride',{width:844,height:390,deviceScaleFactor:1,mobile});
    await delay(250);
  }
  await shot('play');
  await click('#'+platform);
  await wait('globalThis.__FORZERO__?.ready');
  assert.equal(await evaluate('location.href'),build.url);
  console.log('PLAY',platform,audit.files.length,'links,',audit.images,'images, no viewport overflow. Entered',build.url);
}
async function morning() {
  const vehicle=await evaluate("[f.race.rider.vehicle,f.preferences.cameraView]");
  await shot('roll');
  await today();await shot('timetable');
  assert.match(await evaluate('phoneBody.innerText'),/08:00[\s\S]*08:05/);
  await click('[data-place=hall]');await shot('hall-map');await click('#mapReturn');
  assert.ok(await evaluate('phone.open&&phoneBody.dataset.page==="schedule"'));
  await click('#phoneClose');
  await wait('!schoolTrip.hidden');
  await cycle('nh');
  await wait('!schoolBoard.hidden',1800);
  await click('#schoolBoard');
  await wait('schoolDialog.open');
  await click('#schoolActions button');
  await wait('!schoolSkip.hidden');
  await shot('shuttle');
  if(skip)await click('#schoolSkip');
  else {
    await wait('f.race.rider.position[1]<-5',160000);
    await delay(1600);
    await shot('inside');
  }
  await wait('schoolSkip.hidden&&rideTarget.textContent.includes("鉴湖主楼")',75000);
  console.log('Alighted',await evaluate('[f.race.rider.position,f.race.rider.heading]'));
  assert.deepEqual(await evaluate("[f.race.rider.vehicle,f.preferences.cameraView]"),vehicle);
  await shot('alight');
  await straight();
  await wait('schoolDialog.open',3200);
  await shot('here');
  const evidence=await evaluate('[schoolTitle.textContent,schoolText.textContent,issues,f.race.rider.position]');
  assert.deepEqual(evidence[2],[]);
  assert.match(evidence[1],/正好/);
  await writeFile(resolve(out,platform+'-morning.json'),JSON.stringify({build:build.url,skip,evidence},null,2));
  console.log('Morning passed',platform,evidence);
  if(process.argv.includes('--day')){
    await afternoon();
    assert.deepEqual(await evaluate('issues'),[]);
    console.log('Lunch, meeting, mall, lights, summary and day two passed.');
  }
}
try {
  await call('Page.enable');
  const portrait=mobile&&memoryCheck;
  await call('Emulation.setDeviceMetricsOverride',portrait?{width:390,height:664,deviceScaleFactor:3,mobile}:
    {width:mobile?844:1280,height:mobile?390:720,deviceScaleFactor:1,mobile});
  if(memoryCheck)await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+trackMapUploads.toString()+')()'});
  if(mobile)await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`
    window.issues=[];addEventListener('error',e=>issues.push(e.message));addEventListener('unhandledrejection',e=>issues.push(String(e.reason)));
  `});
  if(mobile&&process.argv.includes('--arcade')){
    const spec={...everyday,id:'whut-coral',label:'Coral',palette:{...everyday.palette,shirt:'#ef4844',hair:'#243453',shoe:'#f2b034'}};
    spec.model=structuredClone(spec.model);
    for(const p of spec.model.parts){
      if(p.id==='parted_hair'){p.center=[.058,1.71,0];p.size=[.17,.121,.162];}
      if(p.id.endsWith('_hand'))p.material='hair';
    }
    await call('Page.addScriptToEvaluateOnNewDocument',{source:`if(location.href.startsWith('file:')||location.href.startsWith('http'))localStorage.setItem('${DRIVER_KEY}',JSON.stringify(${JSON.stringify({skinId:spec.id,skinSpec:spec})}));`});
  }
  if(process.argv.includes('--play'))await openPlay();
  else await call('Page.navigate',{url:build.url});
  await wait('globalThis.__FORZERO__?.ready');
  await evaluate('window.f=__FORZERO__;void 0');
  const before=memoryCheck?await evaluate('uploadStats'):null;
  assert.equal(await evaluate('document.querySelector("meta[name=forzero-platform]").content'),storagePlatform);
  assert.equal(await evaluate('f.activeCampus'),returnDestination,'Travel starts at the active default map');
  if(process.argv.includes('--calendar')){
    await click('#menuButton');await click('#rcNav-story');
    assert.ok(await evaluate('schoolEntry.hidden&&!rcStoryTravel.hidden&&!settingsDialog.open'));
    await click('#rcStoryTravel');
    await wait('travelDialog.open');
    assert.equal(await evaluate('document.activeElement.dataset.destination'),'whut');
    await click('[data-destination="whut"]');
    await wait("f.activeCampus==='whut'&&!f.pendingCampus");
  }else await travel();
  assert.ok(await evaluate('schoolTrip.hidden&&!schoolDialog.open'));
  if(process.argv.includes('--mall')){
    const pressKey=async(code,key,vk)=>{
      await call('Input.dispatchKeyEvent',{type:'keyDown',key,code,windowsVirtualKeyCode:vk});
      await call('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:vk});
      await delay(150);
    };
    const before=await evaluate(`localStorage.getItem('${careerSaveKey}')`);
    await click('#miniButton');await shot('mall-map');await click('#mapReturn');
    await cycle('dormS canteen sports arena culture ding junction corner mallGate mall');
    await delay(120);
    assert.ok(await evaluate('schoolBoard.hidden'),'Road center mall must not trigger Dila DX');
    await cycle('dila');
    for(let i=0;i<2;i++){
      await wait('!schoolBoard.hidden&&schoolBoard.innerText.includes("DX")');
      await shot('mall-entry');
      await click('#schoolBoard');await wait('document.querySelector("#arcadeSkip")');
      await click('#arcadeSkip');await wait('!f.race.gameplay.active');
    }
    assert.equal(await evaluate(`localStorage.getItem('${careerSaveKey}')`),before);
    await click('#phoneToggle');
    await wait('phone.open');
    await click('[data-app="venues"]');
    await wait('Boolean(document.querySelector("[data-venue=\\"zhiyuan-canteen\\"]"))');
    assert.match(await evaluate('phoneBody.innerText'),/¥8/);
    await click('[data-venue="zhiyuan-canteen"]');
    await wait('!phonePlace.hidden');
    await click('#phonePlace');
    await wait('!rideBanner.hidden&&!rideStatus.hidden');
    await cycle('mallGate corner junction ding culture arena sports canteen dormS dorm nh zhiyuan-canteen');
    await wait('!schoolBoard.hidden&&schoolBoard.innerText.includes("智苑食堂")');
    if(mobile)await click('#schoolBoard');
    else await pressKey('KeyE','e',69);
    await wait('venueDialog.open');
    await click('[data-venue-item="reganmian"]');
    await wait('venueReceipt.innerText.includes("¥14")');
    await shot('venue-canteen');
    await pressKey('Escape','Escape',27);
    await wait('!venueDialog.open&&!f.race.gameplay.active');
    assert.equal(await evaluate(`localStorage.getItem('${careerSaveKey}')`),before);
    assert.deepEqual(await evaluate('issues'),[]);
    await click('#menuButton');await click('#rcNav-story');await click('#schoolStart');await wait('!schoolTrip.hidden');
    await cycle('nh zhiyuan-canteen');
    await wait('!schoolBoard.hidden&&schoolBoard.innerText.includes("智苑食堂")');
    await click('#schoolBoard');
    await wait('venueDialog.open');
    await click('[data-venue-item="reganmian"]');
    await wait('venueReceipt.innerText.includes("¥6")');
    await pressKey('Escape','Escape',27);
    await wait('!venueDialog.open&&!schoolTrip.hidden');
    await today();await phoneAction('sleep');await continueNight();
    await navigate('mall');
    await cycle('dormS canteen sports arena culture ding junction corner mallGate mall dila');
    await wait('schoolDialog.open');
    await choose();await wait('document.querySelector("#arcadeSkip")');
    await pressKey('Escape','Escape',27);
    await wait('!document.querySelector("#schoolArcade")&&!schoolTrip.hidden');
    await wait('!schoolBoard.hidden&&schoolBoard.innerText.includes("DX")');
    await click('#schoolBoard');await wait('schoolDialog.open');
    await choose();await wait('document.querySelector("#arcadeSkip")');await click('#arcadeSkip');
    await pick('先去别处逛逛');
    await wait('!schoolBoard.hidden&&schoolBoard.innerText.includes("DX")');
    await click('#schoolBoard');await wait('schoolDialog.open');
    const savedRun=await run();
    assert.equal(savedRun.nodeId,'game');
    assert.equal(savedRun.variables.day,0);
    assert.ok(savedRun.variables.diary.purchases.length>=2);
    assert.ok(await evaluate('f.race.storyMinute>=1380'));
    console.log('Repeatable mall and roadside venues passed');
  }else if(process.argv.includes('--free-shuttle'))await freeShuttle();
  else if(memoryCheck)await measureTravel(before);
  else {
    await click('#menuButton');await click('#rcNav-story');
    assert.ok(await evaluate('!rcStory.hidden&&!settingsDialog.open&&!schoolEntry.hidden&&!settingsGeneral.contains(schoolStart)'));
    assert.equal(await evaluate('schoolStart.textContent'),'开启剧情');
    await shot('story-menu');
    await click('#schoolStart');
    await wait('!schoolTrip.hidden&&!rideStatus.hidden&&rideTarget.textContent.includes("08:00")');
    assert.ok(await evaluate('!schoolDialog.open&&!phone.open'));
    if(process.argv.includes('--evening'))await evening();
    else if(process.argv.includes('--calendar'))await calendar();
    else if(process.argv.includes('--changed'))await changed();
    else if(process.argv.includes('--attendance'))await attendance();
    else if(process.argv.includes('--paths'))await paths();
    else if(process.argv.includes('--play')){
      assert.match(await evaluate('rideTarget.textContent'),/08:00.*鉴湖主楼/);
      assert.deepEqual(await evaluate('issues'),[]);
      console.log('Opened WHUT from PLAY and enabled the story from the top menu.');
    } else if(process.argv.includes('--branches'))await branches();
    else if(process.argv.includes('--public'))await publicLights();
    else if(process.argv.includes('--film'))await shuttleFilm();
    else if(process.argv.includes('--moving'))await moving();
    else if(process.argv.includes('--bump'))await bumpRide();
    else if(process.argv.includes('--chat'))await chat();
    else if(process.argv.includes('--parcel'))await parcel();
    else if(process.argv.includes('--open'))await openDay();
    else if(process.argv.includes('--arcade'))await arcade();
    else if(process.argv.includes('--english'))await english();
    else await morning();
  }
} catch(e) {
  await shot('debug');
  console.log(await evaluate('[issues,globalThis.f?.activeCampus,document.querySelector("dialog[open]")?.id]'));
  throw e;
} finally {
  await close();
  build.close();
}
