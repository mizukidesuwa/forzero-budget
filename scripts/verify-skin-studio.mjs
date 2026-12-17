// @ts-check
/* global document, requestAnimationFrame */
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { openTestBrowser } from './browser-runner.mjs';
import { fourRiders } from './lib/rider-skin-previews.mjs';
import { inspectSkinImport } from '../src/ui/workshop-skin-import.js';
import { distantSkin } from '../src/ride/skin-studio.js';
import shared from '../src/data/shared-rules.cjs';

/** @param {string} key */
const option=key=>process.argv.find(v=>v.startsWith('--'+key+'='))?.slice(key.length+3);
const mobile=option('mobile'),output=resolve(option('out')??'dist-v2/skin-studio-qa');
const samplePaths=process.argv.filter(v=>v.startsWith('--sample=')).map(v=>v.slice(9));
const entry=resolve(mobile??'dist-v2/desktop/index.html');
const samples=await Promise.all(samplePaths.map(p=>readFile(p,'utf8')));
assert.ok(samples.length===0||samples.length===4,'Pass four models or none');
const {skinTriangleCount}=shared;
const models=['animal','human','chibi','robot'].map((kind,i)=>{
  const base={schemaVersion:2,id:'studio-'+i,base:{kind,species:'red-panda',outfit:'raincoat',hair:'pony'}};
  const {spec,diagnostics}=inspectSkinImport(samples[i]??JSON.stringify(base));
  assert.ok(spec?.model,JSON.stringify(diagnostics));
  const compact=distantSkin(spec);
  assert.ok(compact.model&&skinTriangleCount(compact.model.parts)<=skinTriangleCount(spec.model.parts));
  return spec;
});
/** @param {any} skin */
async function exercise(skin){
  const f=Reflect.get(globalThis,'__FORZERO__');
  const el=/** @param {string} id */id=>/** @type {any} */ (document.getElementById(id));
  const click=/** @param {string} id */id=>el(id).click();
  const wait=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  f.openSettings('bike');el('riderSkinGroup').open=true;
  click('riderSkinClear');
  el('skinBaseKind').value='animal';click('skinGenerate');await wait();await wait();
  if(el('riderSkinPreview').hidden)throw Error(el('riderSkinDiagnostics').textContent);
  click('skinExpand');
  const input=el('riderSkinImport');
  const raw=JSON.parse(input.value);
  if(!raw.model.parts.length)throw Error('empty expansion');
  click('skinPin');
  const locks=el('skinLocked');
  locks.value='head';
  raw.palette.skin='#FFC724';
  input.value=JSON.stringify(raw);click('riderSkinImportButton');
  if(!el('riderSkinPreview').hidden)throw Error('locked color changed');
  click('skinRelease');click('riderSkinImportButton');click('skinPin');
  raw.palette.coat='#184FBC';
  input.value=JSON.stringify(raw);click('riderSkinImportButton');
  click('skinCompare');
  if(!el('riderSkinApply').disabled||!el('skinFreeze').checked)throw Error('unfrozen comparison');
  click('skinCompare');click('riderSkinClear');
  input.value=JSON.stringify(skin);click('riderSkinImportButton');await wait();await wait();
  if(el('riderSkinPreview').hidden||el('riderSkinCanvas').hidden)throw Error('failed candidate '+el('riderSkinDiagnostics').textContent);
  el('riderSkinCanvas').scrollIntoView({block:'center',behavior:'instant'});
  const overflow=el('riderSkinGroup').scrollWidth-el('riderSkinGroup').clientWidth;
  return {overflow,summary:el('riderSkinCost').textContent};
}
/** @param {string} view @param {number} frames */
async function sample(view,frames){
  const f=Reflect.get(globalThis,'__FORZERO__');
  f.preferences.cameraView=view;
  f.cameraRevision++;
  /** @type {number[]} */
  const times=[];
  for(let i=0;i<=frames+12;i++) {
    const t=await new Promise(resolve=>requestAnimationFrame(resolve));
    if(i>=12)times.push(t);
  }
  const state=f.canvas.getContext('webgl2');
  if(state.getError()||state.isContextLost())throw Error('context failed');
  const elapsed=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b);
  return {frames,median:elapsed[Math.floor(frames*.5)],p95:elapsed[Math.floor(frames*.95)],view:f.preferences.cameraView};
}
await mkdir(output,{recursive:true});
const {rpc,close}=await openTestBrowser({hardwarePreferred:true,timeoutMs:90000});
try{
  const {browserContextId}=await rpc('Target.createBrowserContext',{disposeOnDetach:true});
  const {targetId}=await rpc('Target.createTarget',{url:'about:blank',browserContextId});
  const {sessionId}=await rpc('Target.attachToTarget',{targetId,flatten:true});
  /** @param {string} method @param {any} params */
  const call=(method,params={})=>rpc(method,params,sessionId);
  /** @param {string} expression */
  const ev=async expression=>{
    const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);
    return r.result.value;
  };
  /** @param {string} file */
  const shot=async file=>writeFile(join(output,file+'.png'),Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await call('Page.enable');
  await call('Emulation.setDeviceMetricsOverride',{width:mobile?390:1360,height:mobile?844:900,mobile:!!mobile,deviceScaleFactor:1});
  if(mobile)await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
  await rpc('Target.activateTarget',{targetId});
  await call('Page.navigate',{url:pathToFileURL(entry).href});
  const deadline=Date.now()+80000;
  while(!await ev('globalThis.__FORZERO__?.ready')){
    if(Date.now()>deadline)throw Error('startup timed out');
    await delay(100);
  }
  const report=await ev('('+exercise.toString()+')('+JSON.stringify(models[0])+')');
  console.log(report);
  assert.ok(report.overflow<=2,'skin editor horizontal overflow');
  await shot('garage');
  if(!mobile){
    await ev('document.documentElement.requestFullscreen()');
    await ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    assert.ok(await ev('!!document.fullscreenElement'));
    await shot('fullscreen');
    await ev('document.exitFullscreen()');
  }
  const installed=await ev("document.getElementById('riderSkinApply').click();__FORZERO__.ui.riderSkin.value");
  assert.equal(installed,models[0].id);
  if(mobile)await call('Emulation.setDeviceMetricsOverride',{width:844,height:390,mobile:true,deviceScaleFactor:1});
  const AI=await ev('('+fourRiders.toString()+')('+JSON.stringify(models.slice(1))+')');
  assert.deepEqual(AI.slice(1),models.slice(1).map(s=>s.id));
  const timings=[];
  for(const view of ['third','first']){
    const timing=await ev('('+sample.toString()+')("'+view+'",120)');
    assert.equal(timing.view,view);timings.push(timing);await shot(view);
  }
  const totals=models.map(s=>s.model?skinTriangleCount(s.model.parts):0);
  const log={report,AI,installed,timings,totals};
  await writeFile(join(output,'result.json'),JSON.stringify(log,null,2));
  console.log(JSON.stringify(log));
}finally{await close();}
