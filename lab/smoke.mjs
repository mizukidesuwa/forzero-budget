import './transfers.mjs';
import assert from 'node:assert/strict';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdir,writeFile} from 'node:fs/promises';
import {open} from './browser.mjs';
import {serve} from '../scripts/start-six.mjs';

const out=resolve('dist-v2/six/smoke');
await mkdir(out,{recursive:true});
const server=await serve(0);
const url='http://127.0.0.1:'+server.address().port+'/';
const {navigate,call,evaluate,wait,resize,shot,close}=await open();
const results=[];
const check=async id=>{
  const sample=await evaluate(`(async()=>{
    for(let i=0;i<5;i++)await new Promise(requestAnimationFrame);
    const f=__FORZERO__,gl=f.canvas.getContext('webgl2');
    return {id:f.activeCampus,course:f.race.event.id,vehicle:f.race.rider.vehicle,profile:window.__SIX_FRAME__,gl:gl.getError(),issues};
  })()`);
  assert.deepEqual(sample.issues,[]);
  assert.equal(sample.gl,0);
  assert.ok(sample.profile?.skyUpdates>0 && sample.profile.width>0 && sample.profile.height>0,id+' missing frame');
  if(id==='economy'){
    assert.equal(sample.profile.volumeBytes,0);
    assert.ok(!sample.profile.passes.includes('volume'));
  }
  if(id==='first'||id==='clear'){
    assert.equal(sample.profile.bounces,2);
    assert.ok(sample.profile.passes.includes('volume'));
  }
  results.push(sample);
  return sample;
};
try {
  await navigate(url,'document.querySelector("#play")');
  await shot(join(out,'dashboard.png'));
  await evaluate("document.querySelector('[value=native]').click()");
  await wait('window.__SIX_READY__',40000);
  const first=await check('first');
  assert.equal(first.id,'tai-tam-tuk');
  assert.equal(first.course,'parker-lmd-downhill');
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'F3',code:'F3'});
  await wait('Array.from(document.querySelectorAll("output")).some(e=>e.textContent.includes("局部光照更新"))');
  await call('Runtime.evaluate',{expression:'document.documentElement.requestFullscreen()',awaitPromise:true,userGesture:true});
  await wait("document.fullscreenElement");
  await check('fullscreen');
  await evaluate('document.exitFullscreen()');
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'F2',code:'F2'});
  await wait('document.querySelector("#play")');
  await navigate(url+'native/index.html?play=1&section=dam&weather=cycle&studio=1');
  await wait('document.querySelector("#sixStudio")?.shadowRoot?.getElementById("palette")?.value==="cycle"');
  const setControl=(id,value,event='input')=>evaluate(`(()=>{
    const control=document.querySelector('#sixStudio').shadowRoot.getElementById(${JSON.stringify(id)});
    control.value=${JSON.stringify(value)};control.dispatchEvent(new Event('${event}'));
  })()`);
  await setControl('quality','ultra','change');
  await setControl('time',50);
  await wait('__SIX_FRAME__.precipitation>.7 && __SIX_FRAME__.wetness>.7 && !__FORZERO__.ui.weatherOverlay.hidden');
  const downpour=await check('downpour');
  assert.deepEqual(downpour.profile.shadows,[3072,2560]);
  await shot(join(out,'storm.png'));
  await setControl('time',90);
  await wait('__SIX_FRAME__.wetness>.5 && __FORZERO__.ui.weatherOverlay.hidden && __SIX_FRAME__.precipitation===0');
  await check('drying');
  await setControl('time',240);
  await wait('__SIX_FRAME__.minute>1200 && __SIX_FRAME__.wetness===0');
  const night=await check('night');
  await setControl('exposure',1.2);
  await wait('__SIX_FRAME__.exposure>'+night.profile.exposure);
  await evaluate("document.querySelector('#sixStudio').shadowRoot.getElementById('switch').click()");
  await wait('__SIX_FRAME__.exposure==='+night.profile.exposure);
  await evaluate("document.querySelector('#sixStudio').shadowRoot.getElementById('close').click()");
  await shot(join(out,'night.png'));
  const scenes=[
    ['whut','trail','night','first'],['shunde','ebike','day','second'],
    ['shunde2','bike','sunset','third'],['whut','chair','night','first'],
    ['zzu','bike','day','third'],['gdut','trail','rain','first'],
    ['yuehai','bike','sunset','third'],['yuehai','ebike','rain','first'],
    ['bloomsbury','bike','day','third'],
    ['tai-tam-tuk','bike','day','side'],
    ['tai-tam-tuk','bike','day','third'],
    ['tai-tam-tuk','bike','cycle','third'],
  ];
  for(const [map,vehicle,weather,view] of scenes) {
    await navigate(url+'native/index.html?'+new URLSearchParams({play:'1',map,vehicle,weather,view}));
    const row=await check(map);
    if(map==='shunde2'){
      for(const [aa,sky] of [['fxaa','rain'],['msaa','rain'],['fxaa','day'],['fxaa','rain'],['msaa','day']]) {
        await evaluate(`(()=>{ const f=__FORZERO__; Object.assign(f.preferences,${JSON.stringify({aa,weather:sky})}); f.setActiveWeather('${sky}'); })()`);
        const switched=await check('switch-'+aa+'-'+sky);
        if(aa==='fxaa'&&sky==='rain')assert.equal(switched.profile.reflection,'湿路场景');
      }
    }
    assert.equal(row.id,map);assert.equal(row.vehicle,vehicle);
  }
  for(const [section,course] of Object.entries({dam:'tai-tam-endurance',coast:'corniche-road-gp',bridge:'pumping-station-flyover'})){
    await navigate(url+'native/index.html?play=1&map=tai-tam-tuk&section='+section);
    const row=await check('hk-'+section);
    assert.equal(row.id,'tai-tam-tuk');
    assert.equal(row.course,course);
  }
  await resize(390,844,true);
  await navigate(pathToFileURL(resolve('dist-v2/six/hk-offline.html')).href,'window.__SIX_READY__');
  assert.equal((await check('hk-offline')).course,'parker-lmd-downhill');
  assert.equal(await evaluate('__FORZERO__.preferences.weather'),'day');
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'F2',code:'F2'});
  await wait("location.search.includes('section=coast') && window.__SIX_READY__");
  assert.equal((await check('hk-offline-coast')).course,'corniche-road-gp');
  assert.deepEqual(await evaluate("performance.getEntriesByType('resource').filter(r=>r.name.startsWith('http'))"),[]);
  await navigate(pathToFileURL(resolve('dist-v2/six/hk-rain-offline.html')).href,'window.__SIX_READY__');
  assert.equal((await check('hk-rain-offline')).course,'parker-lmd-downhill');
  assert.equal(await evaluate('__FORZERO__.preferences.weather'),'rain');
  assert.equal(await evaluate('__FORZERO__.ui.weatherOverlay.hidden'),false);
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'F2',code:'F2'});
  await wait("location.search.includes('section=coast') && window.__SIX_READY__");
  assert.equal((await check('hk-rain-coast')).course,'corniche-road-gp');
  assert.equal(await evaluate('__FORZERO__.preferences.weather'),'rain');
  assert.deepEqual(await evaluate("performance.getEntriesByType('resource').filter(r=>r.name.startsWith('http'))"),[]);
  await navigate(pathToFileURL(resolve('dist-v2/six/native-offline.html')).href,'window.__FORZERO__?.ready');
  assert.equal(await evaluate('__FORZERO__.activeCampus'), 'tai-tam-tuk');
  await evaluate("window.f=__FORZERO__; f.race.freeRide();f.setActiveWeather('rain');f.preferences.weather='rain';void 0");
  for(const [preset,aa] of [['ultra','fxaa'],['clear','msaa'],['economy','fxaa'],['standard','fxaa']]){
    await evaluate('Object.assign(f.preferences,'+JSON.stringify({graphicsQuality:preset,aa})+');void 0');
    await check(preset);
  }
  await shot(join(out,'portrait.png'));
  await resize(844,390,true);
  await check('wide');
  const [stick,skill] = await evaluate(`['.touch-stick','[data-drive=sprint]'].map((selector,id)=>{
    const el=document.querySelector(selector), r=el.getBoundingClientRect();
    const x=r.left+r.width/2, y=r.top+r.height/2;
    if (!r.width || !r.height || !el.contains(document.elementFromPoint(x,y))) throw Error(selector+' unavailable');
    return {x,y,id:id+1};
  })`);
  const touch=(type,touchPoints)=>call('Input.dispatchTouchEvent',{type,touchPoints});
  assert.ok(Math.abs(stick.y-skill.y)<1);
  await touch('touchStart',[stick]);
  try {
    await wait('!f.updateDrive().gas && !f.updateDrive().brake && f.updateDrive().steering===0 && !f.updateDrive().sprint');
    await touch('touchStart',[stick,skill]);
    await touch('touchMove',[{...stick,y:stick.y-36},skill]);
    await wait('f.updateDrive().gas && f.updateDrive().steering===0 && f.race.rider.speed>1 && f.updateDrive().sprint && f.race.rider.suspension.front.travel<0');
    await touch('touchMove',[{...stick,y:stick.y+30},skill]);
    await wait('f.updateDrive().brake && !f.updateDrive().gas && f.updateDrive().steering===0 && f.updateDrive().sprint && f.race.rider.suspension.front.travel>0');
  } finally {
    await touch('touchEnd',[]);
  }
  await wait('!f.updateDrive().gas && !f.updateDrive().brake && f.updateDrive().steering===0 && !f.updateDrive().sprint');
  await shot(join(out,'landscape.png'));
  await evaluate("window.loss=f.canvas.getContext('webgl2').getExtension('WEBGL_lose_context');loss.loseContext()");
  await wait("f.canvas.getContext('webgl2').isContextLost()");
  await evaluate('window.__SIX_FRAME__=null;loss.restoreContext()');
  await wait("!f.canvas.getContext('webgl2').isContextLost() && window.__SIX_FRAME__?.skyUpdates>0");
  await check('restore');
  assert.deepEqual(await evaluate("performance.getEntriesByType('resource').filter(r=>r.name.startsWith('http'))"),[]);
  await writeFile(join(out,'results.json'),JSON.stringify(results,null,2));
  console.log('Map switching, four vehicles, fullscreen, offline touch, MSAA and recovery passed');
} catch(error){
  await shot(join(out,'failure.png')).catch(()=>{});
  throw error;
} finally {
  await close();
  server.close();
}
