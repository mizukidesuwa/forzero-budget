import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {visitContract} from './fixtures/visit-contract.mjs';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {openTestBrowser} from './browser-runner.mjs';
import {openCampusBuild} from './lib/campus-browser.mjs';

const arg=(name,fallback)=>process.argv.find(a=>a.startsWith('--'+name+'='))?.split('=')[1]??fallback;
const platform=arg('platform','desktop'),mobile=platform==='mobile';
const out=resolve(arg('out','dist-v2/phone-evidence'));
await mkdir(out,{recursive:true});
const build=await openCampusBuild(platform,resolve(arg('build',process.env.FORZERO_BUILD_DIR || 'dist-v2')));
const {rpc,close}=await openTestBrowser({timeoutMs:60000,hardwarePreferred:true});
const {targetId}=await rpc('Target.createTarget',{url:'about:blank'});
const {sessionId}=await rpc('Target.attachToTarget',{targetId,flatten:true});
const call=(method,params={})=>rpc(method,params,sessionId);
async function evaluate(expression){
  const {result,exceptionDetails}=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(exceptionDetails)throw Error(exceptionDetails.exception?.description??exceptionDetails.text);
  return result.value;
}
async function wait(test){
  const tries=process.env.FORZERO_BROWSER_FUNCTIONAL_ONLY==='1'?2240:280;
  for(let i=0;i<tries;i++){if(await evaluate(test))return;await delay(60);}
  throw Error('Timeout '+test);
}

async function click(selector){
  const point=await evaluate(`(()=>{const b=document.querySelector(${JSON.stringify(selector)});
    if(!b||b.disabled)return null;b.scrollIntoView({block:'nearest'});
    const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
    return b.contains(document.elementFromPoint(x,y))?{x,y}:null;})()`);
  assert.ok(point,selector);
  if(mobile){
    await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...point,id:1}]});
    await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }else for(const type of ['mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
  await delay(150);
}
async function key(code,down){
  for(const type of down===undefined?['keyDown','keyUp']:[down?'keyDown':'keyUp'])
    await call('Input.dispatchKeyEvent',{type,code,key:code.replace('Key',''),windowsVirtualKeyCode:code==='Escape'?27:code.at(-1).charCodeAt(0)});
}
async function shot(name){
  const {data}=await call('Page.captureScreenshot',{format:'png'});
  await writeFile(resolve(out,platform+'-'+name+'.png'),Buffer.from(data,'base64'));
}
const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
const landscape=()=>mobile?resize(844,390):resize(1280,720);
const phoneOpen=()=>mobile?click('#phoneToggle'):key('KeyT');
const hide=()=>mobile?click('#phoneClose'):key('KeyT');
const frozen=()=>evaluate('[f.race.freeClock,f.race.rider.position,f.race.rider.travel,f.race.paused]');
async function setup(){
  await wait('globalThis.__FORZERO__?.ready');
  await evaluate('window.f=__FORZERO__;void 0');
}
async function files(){
  await click('#menuButton');await click('#settingsButton');
  await click('[aria-controls="settingsFiles"]');
  if(!await evaluate('storyWorkshop.open'))await click('#storyWorkshop summary');
}
async function upload(path){
  const {root}=await call('DOM.getDocument');
  const {nodeId}=await call('DOM.querySelector',{nodeId:root.nodeId,selector:'#storyFile'});
  await call('DOM.setFileInputFiles',{nodeId,files:[resolve(path)]});
  await wait('!storyFormal.disabled');
}
async function reload(){
  assert.deepEqual(await evaluate('issues'),[]);
  await call('Page.reload');await delay(650);await setup();
}
async function secondMap(){
  const text=JSON.stringify(visitContract(true));
  const file=resolve(out,platform+'-whut.json');
  await writeFile(file,text);
  await click('#menuButton');await click('#rcNav-explore');await click('#travel');
  if(!await evaluate('travelDialog.open'))await click('#travel');
  await click('[data-destination=whut]');
  await wait('f.activeCampus==="whut"&&!f.pendingCampus');
  await files();await upload(file);await click('#storyRehearsal');
  await wait('!phoneAlert.hidden');await click('#phoneAlert');await click('[data-option=yes]');
  await wait('!phoneAlert.hidden');await click('#phoneAlert');await click('.phone-location');await click('#phonePlace');
  await wait('f.race.gameplay.active?.actionId==="visit"');
  console.log('WHUT start',await evaluate('f.race.rider.position'));
  const path=await rideToGate(1);
  await wait('storyScene.open');await shot('whut-scene');await click('#storyScene button');await click('#storyScene button');
  const state=await evaluate('JSON.parse(localStorage.getItem("forzero-install:"+document.querySelector("meta[name=forzero-platform]").content+":szu-litchi-profile-1:rehearsal:szu-litchi-career-1"))');
  assert.equal(Object.values(state.receipts)[0].rewardId,'first');
  assert.ok(!await evaluate('localStorage.getItem("forzero-install:"+document.querySelector("meta[name=forzero-platform]").content+":szu-litchi-career-1")'));
  console.log('WHUT alternate map and branch',path);
}
async function invitation(){
  await files();
  const file=resolve(out,platform+'-visit.json');
  await writeFile(file,JSON.stringify(visitContract()));
  await upload(file);
  await click('#storyFormal');
  await wait('!phoneAlert.hidden');
  await wait('!rideStatus.hidden&&rideTarget.innerText.includes("17:10")');
  await shot('invite');await click('#rideDismiss');await wait('rideStatus.hidden');
  await click('#phoneAlert');
  await shot('chat');
  await evaluate('window.staleReply=phoneBody.querySelector("[data-option=yes]");void 0');
  await click('.phone-location');await wait('!phonePlace.hidden');
  assert.ok(await evaluate('phonePlace.disabled&&!f.race.gameplay.active'));
  await evaluate('staleReply.click()');
  assert.ok(await evaluate('!mapScreen.hidden&&!f.race.gameplay.active&&!phone.open'));
  await click('#mapReturn');await hide();
  await reload();await files();await wait('!storyFormal.disabled');await click('#storyFormal');
  if(await evaluate('settingsDialog.open')){await click('#settingsContinue');await click('#menuClose');}
  await phoneOpen();await click('[data-app=messages]');await click('[data-thread=qa]');
  await click('[data-option=yes]');
  await wait('!phoneAlert.hidden');
  await click('#phoneAlert');await click('.phone-location');
  await shot('meet');
  await click('#phonePlace');await wait('f.race.gameplay.active?.actionId==="visit"');
  const first=await evaluate('f.race.gameplay.active.attemptId');
  await key('KeyW',true);await wait('f.race.rider.travel>5');await key('KeyW',false);
  await phoneOpen();const freeze=await frozen();await delay(400);assert.deepEqual(await frozen(),freeze);
  await hide();await reload();await files();await wait('!storyFormal.disabled');await click('#storyFormal');
  await wait('f.race.gameplay.active?.actionId==="visit"');
  assert.notEqual(await evaluate('f.race.gameplay.active.attemptId'),first);
  const path=await rideToGate(1);
  await wait('storyScene.open');
  await shot('dialogue');
  await click('#storyScene button');await shot('choice');
  await click('#storyScene button:nth-of-type(2)');
  const save='JSON.parse(localStorage.getItem("forzero-install:"+document.querySelector("meta[name=forzero-platform]").content+":szu-litchi-career-1"))';
  const state=await evaluate(save);
  assert.equal(Object.values(state.receipts)[0].rewardId,'second');
  assert.equal(Object.values(state.runs)[0].finished,true);
  await files();await click('#storyRehearsal');await wait('!phoneAlert.hidden');
  await click('#phoneAlert');await click('[data-option=no]');
  assert.deepEqual(await evaluate(save),state);
  const trial=await evaluate('JSON.parse(localStorage.getItem("forzero-install:"+document.querySelector("meta[name=forzero-platform]").content+":szu-litchi-profile-1:rehearsal:szu-litchi-career-1"))');
  assert.equal(Object.values(trial.runs)[0].nodeId,'solo');
  const proof={path,formal:state,rehearsal:trial};
  await writeFile(resolve(out,platform+'-invite.json'),JSON.stringify(proof,null,2));
  console.log(platform,'mail, return, visit resume, choice, isolated receipt',path);
}
async function rideToGate(index){
  const result=await evaluate(`(()=>{
    const race=f.race,start=race.rider.travel,path=race.event.path;
    const target=race.event.gates[${index}], [a,,b]=target.p;
    let i=0;
    for(let k=0;k<120*90;k++){
      const {position:[x,,z],speed,heading,yawRate}=race.rider,d=Math.hypot(a-x,b-z);
      if(d<6&&speed<.3)return {meters:race.rider.travel-start,d,steps:k};
      const error=p=>Math.hypot(p.p[0]-x,p.p[2]-z);
      while(i+1<path.rows.length && error(path.rows[i+1])<error(path.rows[i]))i++;
      const point=d<10?target.p:f.along(path,Math.min(path.length,path.rows[i].distance+3.8));
      const h=Math.atan2(point[2]-z,point[0]-x)-heading;
      const desired=d<4?0:Math.min(7,1.45+d*.29);
      race.step({gas:speed<desired-.04,brake:speed>desired+.1,steering:Math.max(-1,Math.min(1,Math.atan2(Math.sin(h),Math.cos(h))*2.3-yawRate*.13))});
    }
    return {stuck:race.rider.position};
  })()`);
  assert.ok(result.meters>0,JSON.stringify(result));return result;
}
async function standalone(){
  assert.equal(await evaluate('f.activeCampus'),'tai-tam-tuk');
  assert.ok(await evaluate('rideBanner.hidden'));
  await evaluate(`(()=>{
    const field=document.createElement('textarea');document.body.append(field);
    const press=(target,options)=>target.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyT',bubbles:true,...options}));
    for(const options of [{ctrlKey:true},{altKey:true},{shiftKey:true},{repeat:true},{isComposing:true}])press(window,options);
    field.focus();press(field,{});field.remove();stage.focus();
  })()`);
  assert.ok(!await evaluate('phone.open'));
  await key('KeyW',true);
  await wait('f.race.rider.speed>1');
  await phoneOpen();
  await wait('phone.open');
  await key('KeyW',false);
  const pos=await frozen();
  assert.ok(pos[3]);
  assert.equal(await evaluate('phoneBody.querySelectorAll("[data-app]").length'),2);
  await shot('home');
  await click('[data-app=ride]');
  assert.match(await evaluate('phoneBody.innerText'),/km\/h/);
  await shot('ride');
  await key('Escape');
  await click('[data-app=map]');
  await wait('!mapScreen.hidden&&!phone.open');
  await click('#mapIn');
  await click('#mapLocate');
  await shot('map');
  await click('#mapReturn');
  assert.deepEqual(await frozen(),pos);
  assert.ok(await evaluate('phone.open&&phone.contains(document.activeElement)'));
  if(mobile){
    await resize(360,740);await delay(300);
    await shot('portrait');await click('[data-app=ride]');await click('#phoneBack');
    await landscape();
  }
  await hide();
  await wait('!phone.open&&!f.race.paused');
  await key('KeyP');await phoneOpen();await hide();
  assert.ok(await evaluate('f.race.paused'));
  await key('KeyP');
  await key('KeyM');await wait('!mapScreen.hidden');await key('KeyM');
  await wait('mapScreen.hidden');
  await click('#menuButton');await click('#settingsButton');
  await key('KeyT');assert.ok(await evaluate('!phone.open&&settingsDialog.open'));
  await click('#settingsContinue');
  assert.ok(await evaluate('gameMenu.open&&!settingsDialog.open'));
  await click('#settingsButton');
  assert.ok(await evaluate('gameMenu.open&&settingsDialog.open'));
  await key('Escape');
  await wait('!gameMenu.open&&!settingsDialog.open&&!phone.open&&document.activeElement===f.stage');
  await key('KeyW',true);await wait('f.race.rider.travel>'+ (pos[2]+2));await key('KeyW',false);
  await click('#menuButton');await click('#raceCenter');await click('#startTrial');
  await wait('f.race.phase==="count"');
  await key('KeyT');assert.ok(await evaluate('!phone.open&&phoneToggle.hidden'));
  await wait('f.race.phase==="race"');await key('KeyT');
  assert.ok(await evaluate('!phone.open&&phoneToggle.hidden'));
  console.log(platform,'independent phone, focus, map, resume, countdown and race lockout',pos);
}
try{
  await call('Page.enable');await landscape();
  if(mobile)await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`window.issues=[];
    addEventListener('error',e=>issues.push(e.message));addEventListener('unhandledrejection',e=>issues.push(String(e.reason)));`});
  await call('Page.navigate',{url:build.url});await setup();
  if(process.argv.includes('--whut'))await secondMap();
  else if(process.argv.includes('--story'))await invitation();else await standalone();
  assert.deepEqual(await evaluate('issues'),[]);
}catch(error){
  await shot('debug');
  console.log(await evaluate('[issues,document.activeElement?.id,document.querySelector("dialog[open]")?.id,storyStatus.textContent,phoneBody.innerText,f.race.gameplay.active]'));
  throw error;
}finally{await close();build.close();}
