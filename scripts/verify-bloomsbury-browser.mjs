// @ts-check
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { open } from '../lab/browser.mjs';
import { browserPart } from './lib/ci-browser.mjs';
import { driveFixedCourse } from './lib/drive-fixed-course.mjs';
import { PERFORMANCE_BUDGET, isSoftwareRenderer } from './lib/performance-budget.mjs';
import { output, previewFile, previewId } from './build-bloomsbury.mjs';

const part=browserPart('bloomsbury-browser');
const {navigate,resize,wait,call,evaluate,close,shot}=await open();
/** @type {Array<{name:string, campus:string, phase:string, position:number[], width:number, height:number}>} */
const samples=[];
async function launch(){
  await navigate(pathToFileURL(previewFile).href,'window.__FORZERO__?.ready && window.__SIX_FRAME__?.skyUpdates>0');
  await evaluate('window.f=__FORZERO__; window.ui=f.ui; void 0');
  assert.deepEqual(await evaluate('[f.activeCampus,f.race.event.mapRevision,f.race.phase]'),['bloomsbury','bloomsbury-p6','free']);
}

/** @param {string} selector */
async function click(selector){
  const coords=await evaluate(`(()=>{
    const e=document.querySelector(${JSON.stringify(selector)});
    if(!e || e.disabled)throw Error("Not available "+${JSON.stringify(selector)});
    e.scrollIntoView({block:"center"});
    const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
    if(!e.contains(document.elementFromPoint(x,y)))throw Error("Obscured "+${JSON.stringify(selector)});
    return {x,y};
  })()`);
  for(const type of ['mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{type,...coords,button:'left',clickCount:1});
}

/** @param {string} name */
async function capture(name) {
  const state=await evaluate(`(async()=>{
    for(let i=0;i<6;i++)await new Promise(requestAnimationFrame);
    const gl=f.canvas.getContext("webgl2");
    return {campus:f.activeCampus,phase:f.race.phase,position:f.race.rider.position,
      width:f.canvas.width,height:f.canvas.height,error:gl.getError(),lost:gl.isContextLost(),issues,
      network:performance.getEntriesByType('resource').filter(r=>/^https?:/.test(r.name)).map(r=>r.name)};
  })()`);
  assert.equal(state.error,0);
  assert(!state.lost && state.width>0 && state.height>0 && state.position.every(Number.isFinite));
  assert.deepEqual(state.issues,[]);
  assert.deepEqual(state.network,[]);
  assert(await evaluate(`!document.querySelector('.yuehai-credit, [href*="openstreetmap" i]') &&
    !/OpenStreetMap|ODbL|Mapzen Terrain Tiles|地形参考/i.test(f.stage.textContent)`),name+' has no source panel or link');
  samples.push({name,...state});
  await shot(join(output,name+'.png'));
  console.log('Bloomsbury capture',samples.length,name);
}

/** @param {string} map @param {string} [stop] */
async function travel(map,stop){
  await click('#menuButton');
  await click('#rcNav-explore');
  await click('#travel');
  if(!await evaluate('ui.travelDialog.open'))await click('#travel');
  await wait('ui.travelDialog.open');
  if(stop!==undefined){
    const selected=await evaluate(`(()=>{
      const select=ui.travelDialog.querySelector('select[data-arrival="bloomsbury"]');
      if(select.options.length!==14)throw Error('London destinations');
      select.value=${JSON.stringify(stop)};
      select.dispatchEvent(new Event('change',{bubbles:true}));
      return select.value;
    })()`);
    assert.equal(selected,stop);
  }
  await click('[data-destination="'+map+'"]');
  await wait(`f.activeCampus===${JSON.stringify(map)} && !f.pendingCampus && f.race.phase==='free'`,45000);
  if(await evaluate('ui.gameMenu.open'))await click('#menuClose');
  assert.equal(await evaluate('f.race.event.campus'),map);
  await capture(stop||map);
  if(map==='bloomsbury')assert(await evaluate('!ui.stationShortcut.hidden'));
}

// Isolate frame timings from the screenshots, UI tests and route physics.
async function measure(){
  const device=await evaluate(`(()=>{
    const gl=f.canvas.getContext('webgl2'), info=gl.getExtension('WEBGL_debug_renderer_info');
    return {renderer:gl.getParameter(info?.UNMASKED_RENDERER_WEBGL??gl.RENDERER),version:f.race.event.mapRevision,
      size:[f.canvas.width,f.canvas.height],quality:f.preferences.graphicsQuality,traffic:f.preferences.traffic};
  })()`);
  const scenes=[];
  for(const [name,weather,from,to] of [
    ['quad','day',[-99,-39.3],[-66,-61.6]],
    ['gower','rain',[-142,-79],[-95,-9.5]],
    ['mews','day',[-86,96],[-30,180]],
    ['malet','night',[79.8,128.3],[47.2,79.7]],
  ]){
    const frame=await evaluate(`(async()=>{
      const r=f.race,q=r.worldQuery,[[x,z],[u,v]]=${JSON.stringify([from,to])};
      const heading=Math.atan2(v-z,u-x),intervals=[];
      f.preferences.weather='${weather}'; f.setActiveWeather('${weather}'); f.cameraRevision++;
      let peak=0,last=0;
      for(let i=-40;i<=300;i++){
        const k=Math.max(0,i)/300,a=x+(u-x)*k,b=z+(v-z)*k;
        if(!q.safeToRide(a,b,true))throw Error('Invalid trace ${name} '+[a,b]);
        const position=q.courseGround(r.event,[a,r.event.spawn[1],b]);
        Object.assign(r.rider,{position,heading,speed:0,terrainContact:undefined});
        r.previousRiderPose=null;
        await new Promise(requestAnimationFrame);
        const now=performance.now();
        if(i>0){
          intervals.push(now-last);
          peak=Math.max(peak,performance.memory.usedJSHeapSize);
        }
        last=now;
      }
      intervals.sort((a,b)=>a-b);
      const gl=f.canvas.getContext('webgl2');
      return {frames:intervals.length,p95:intervals[284],p99:intervals[296],sampledJsHeapPeak:peak,
        size:[__SIX_FRAME__.width,__SIX_FRAME__.height],weather:__SIX_FRAME__.weather,
        lost:gl.isContextLost(),error:gl.getError(),issues};
    })()`);
    assert.deepEqual(frame.size,device.size);
    assert.equal(frame.weather,weather);
    assert.equal(frame.frames,300);
    assert.equal(frame.error,0);
    assert(!frame.lost);
    assert.deepEqual(frame.issues,[]);
    const budget=PERFORMANCE_BUDGET;
    assert(frame.p95>0 && frame.p95<=(isSoftwareRenderer(device.renderer)?budget.softwareP95Ms:budget.hardwareP95Ms));
    assert(frame.sampledJsHeapPeak>0 && frame.sampledJsHeapPeak<=budget.steadyJsHeapBytes);
    scenes.push({name,from,to,...frame});
    console.log(name,frame.p95.toFixed(2)+' ms P95',(frame.sampledJsHeapPeak/1048576).toFixed(1)+' MiB JS');
  }
  await writeFile(join(output,'render-traces.json'),JSON.stringify({device,scenes},null,2)+'\n');
  await evaluate('f.arriveAtStation();void 0');
}

async function gallery(){
  /** @type {[string, number, number, number, string, ('first'|'third')?][]} */
  const locations=[
    ['gower',-145,-82,.986,'day'],['mews',-66,126,1.02,'day'],
    ['engineering',79.8,128.3,-2.56,'day'],['garden',111,-11,-2.2,'day'],
    ['gates',84.5,135,-2.19,'night'],['engineering-rain',73.6,114.5,2.075,'rain','first'],['rain',-136,-71,.986,'rain'],
    ['portico',-92.83,-43.55,-.54,'sunset'],
    ['engineering-first',72,114.7,1.94,'day','first'],['torrington',43,161,-.886,'day','first'],
    ['student-centre',69,-82,-2.667,'day'],['theatre',59,-102,-2.62,'day'],
    ['gordon',79,-65,-2.15,'day'],['square',128,13,-2.17,'sunset'],
    ['euston-square',-184,-141,-.89,'day','first'],['russell',595.5,85,.89,'day','first'],
    ['kings-cross',668,-736,-1.48,'day','first'],
    ['st-pancras',550,-607,-1.86,'day'],['goodge',-92,376,2.48,'day','first'],
    ['warren',-337,-67,3.07,'day','first'],['euston-door',-171.5,-137.5,-1.43,'day','first'],
    ['mews-arch',-52,145,.855,'day'],['chenies',-82,101,1.035,'day'],
    ['euston',19,-301,2.51,'day','first'],
  ];
  for(const [name,x,z,direction,weather,camera='third'] of locations){
    for(let i=0;i<4 && await evaluate('f.preferences.cameraView')!==camera;i++)await click('#cameraToggle');
    assert.equal(await evaluate('f.preferences.cameraView'),camera);
    const valid=await evaluate(`(()=>{
      f.preferences.weather='${weather}'; f.setActiveWeather('${weather}');
      const r=f.race,q=r.worldQuery;
      Object.assign(r.rider,{position:q.courseGround(r.event,[${x},.041,${z}]),heading:${direction},terrainContact:undefined});
      r.previousRiderPose=null; f.cameraRevision++;f.updateHud();
      if('${name}'==='euston'){
        const bus=r.freeTraffic.vehicles.find(a=>a.route===390 && a.direction===1);
        const {times,period}=bus.timetable;
        const stop=times.find((a,i)=>a.distance===times[i+1]?.distance);
        r.freeClock=(stop.time-bus.start+period)%period+.25;
      }
      return q.safeToRide(${x},${z},true);
    })()`);
    assert(valid,name+' must be reachable');
    await capture(name);
  }
  for(let i=0;i<4 && await evaluate('f.preferences.cameraView')!=='third';i++)await click('#cameraToggle');
  await evaluate('f.preferences.weather="day"; f.setActiveWeather("day"); f.arriveAtStation();void 0');
}
async function streetActivities(){
  await click('#menuButton');
  await click('#settingsButton');
  await click('button[aria-controls="settingsRide"]');
  assert.deepEqual(await evaluate('[londonDayRow.hidden,londonDay.disabled,londonDay.value]'),[false,false,'48']);
  for(const period of ['24','96','real','fixed','6','48']){
    const setting=await evaluate(`(()=>{
      const s=document.getElementById('londonDay');
      s.value='${period}';s.dispatchEvent(new Event('change',{bubbles:true}));
      return f.preferences.londonDay;
    })()`);
    assert.equal(setting,period);
  }
  await capture('clock');
  for(const type of ['rawKeyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await wait('!ui.settingsDialog.open');
  if(await evaluate('ui.gameMenu.open'))await click('#menuClose');
  await wait(`(()=>{
    const phone=document.querySelector('#phoneToggle'),r=phone.getBoundingClientRect();
    return !ui.gameMenu.open && r.width>0 && phone.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  })()`);
  await click('#phoneToggle');
  await click('[data-app="venues"]');
  assert.equal(await evaluate('document.querySelectorAll("[data-venue]").length'),12);
  await click('[data-venue="student-steps"]');
  await wait('!phonePlace.hidden');await click('#phonePlace');
  await wait('!rideBanner.hidden && rideTarget.textContent.includes("学生中心")');
  await evaluate(`(()=>{
    const r=f.race;
    Object.assign(r.rider,{position:r.worldQuery.courseGround(r.event,[57,.041,-90]),heading:-2.60,speed:0,terrainContact:undefined});
    r.previousRiderPose=null;f.cameraRevision++;f.updateHud();
  })()`);
  await wait('!schoolBoard.hidden && schoolBoard.textContent.includes("学生中心")');
  await click('#schoolBoard');await wait('venueDialog.open');
  await click('[data-venue-item="counter"]');
  await wait('venueReceipt.textContent.includes("£3.50")');
  assert(!await evaluate('venueDialog.textContent.includes("¥")'));
  await capture('coffee');
  await click('#venueLeave');
  await wait('!venueDialog.open');
  await evaluate('f.arriveAtStation(); f.updateHud();void 0');
}
async function race(){
  await evaluate('f.preferences.traffic="off"');
  await click('#menuButton');
  await click('#raceCenter');
  await click('#seedButton');
  await wait('ui.seedDialog.open');
  assert.equal(await evaluate('ui.currentRouteCode.value'),'R1.bloomsbury.f.quad.forward.1');
  await evaluate('ui.seedInput.value="R1.bloomsbury.f.malet.forward.1"');
  await click('#seedApply');
  await wait('!ui.seedDialog.open && ui.coursePicker.value==="malet"');
  await click('#startTrial');
  const result=await evaluate(`(()=>{
    const r=f.race;
    if (r.phase!=='count') throw Error('Missing countdown');
    const run=(${driveFixedCourse.toString()})(r,f,{limitSeconds:210,maxSpeed:8.5});
    f.updateHud();
    return {phase:r.phase,passed:r.nextGate,time:run?.time,id:run?.score?.routeRef?.id,
      revision:run?.score?.mapRevision,saveError:r.saveError,splits:run?.splits,position:r.rider.position};
  })()`);
  assert.equal(result.phase,'done',JSON.stringify(result));
  assert.equal(result.id,'malet');
  assert.equal(result.revision,'bloomsbury-p6');
  assert.equal(result.passed,7);
  assert.equal(result.splits.at(-1),result.time);
  assert.equal(result.saveError,null);
  await capture('finish');
  return result;
}
async function mobile(){
  await navigate('about:blank','location.href==="about:blank"');
  await resize(390,844,true);
  await launch();
  await capture('portrait');
  await resize(844,390,true);
  await wait('innerWidth>innerHeight');
  const stick=await evaluate(`(()=>{
    const el=document.querySelector('.touch-stick'), r=el.getBoundingClientRect();
    if(!r.width||!el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)))throw Error('Blocked stick');
    return {x:r.left+r.width/2,y:r.top+r.height/2,id:1};
  })()`);
  await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[stick]});
  try{
    await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...stick,y:stick.y-55}]});
    await wait('f.race.rider.speed>1');
    await capture('landscape');
  }finally{await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
  await wait('!f.updateDrive().gas');
}
async function verifyRide(){
  await capture('quad');
  assert(await evaluate(`(() => {
    const button=ui.stationShortcut,r=button.getBoundingClientRect();
    return !button.hidden && r.width>0 && r.height>0 && button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  })()`),'Station shortcut is visible and clickable');
  await click('#expand');
  await wait('document.fullscreenElement===f.stage');
  await capture('fullscreen');
  await click('#expand');
  await wait('!document.fullscreenElement');
  await click('#menuButton');await click('#rcNav-explore');await click('#rcMap');
  await wait('!ui.mapScreen.hidden');
  await capture('map');
  await click('#mapReturn');await click('#menuClose');
  const up={key:'ArrowUp',code:'ArrowUp',windowsVirtualKeyCode:38};
  await call('Input.dispatchKeyEvent',{type:'rawKeyDown',...up});
  try {await wait('f.race.rider.speed>2 && f.race.rider.position[0]>-94');}
  finally {await call('Input.dispatchKeyEvent',{type:'keyUp',...up});}
  await travel('tai-tam-tuk');await travel('bloomsbury','russell-square');
  assert(await evaluate('Math.hypot(f.race.rider.position[0]-606.4,f.race.rider.position[2]-90)<.5'));
  await travel('tai-tam-tuk');await travel('bloomsbury');
  assert(await evaluate('Math.hypot(f.race.rider.position[0]-606.4,f.race.rider.position[2]-90)<.5'));
  await travel('tai-tam-tuk');await travel('bloomsbury','');
  assert(await evaluate('Math.hypot(f.race.rider.position[0]+96.65,f.race.rider.position[2]+40.93)<.5'));
  await streetActivities();
  if(process.argv.includes('--measure'))await measure();
  if(!part)await gallery();
  const run=await race();
  await mobile();
  return run;
}
try{
  await launch();
  const run=part==='gallery'?await gallery():await verifyRide();
  const keys=await evaluate('Object.keys(localStorage)');
  if(part!=='gallery')assert(keys.some((/** @type {string} */ k)=>k.includes('checkpoints:') && k.includes('malet')));
  for(const k of keys)assert(k.startsWith('forzero-install:'+previewId+':'),k);
  const report=part?'browser-'+part+'.json':'browser.json';
  await writeFile(join(output,report),JSON.stringify({run,samples},null,2)+'\n');
  console.log(samples.length,'offline WebGL samples',run);
} catch(error){
  await shot(join(output,'failure.png')).catch(()=>{});
  throw error;
} finally {await close();}
