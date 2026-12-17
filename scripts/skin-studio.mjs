// @ts-check
/* global document, HTMLAnchorElement, requestAnimationFrame */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { openTestBrowser } from './browser-runner.mjs';
import { inspectSkinImport } from '../src/ui/workshop-skin-import.js';
import { editableSkin, skinDocument } from '../src/ride/skin-studio.js';
import { skinStudioPrompt } from '../src/data/rider-skin-prompt.js';
import { analyzeSkinLimbs } from '../src/ride/skin-animation.js';
import { fittedSkinChains } from '../src/ride/models.js';
import shared from '../src/data/shared-rules.cjs';

/** Executed in an isolated game tab. Capture through the real garage export path.
 * @param {string} text @param {string} vehicle @param {string} action */
async function sheet(text,vehicle,action){
  const el=/** @param {string} id */ id=>/** @type {any} */ (document.getElementById(id));
  const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  el('riderSkinImport').value=text;
  el('riderSkinImportButton').click();
  if(el('riderSkinPreview').hidden)throw Error(el('riderSkinDiagnostics').textContent);
  el('skinFreeze').checked=true;
  for(const [key,value] of [['Vehicle',vehicle],['Action',action]]){
    const select=el('riderSkinPreview'+key);
    select.value=value;
    if(!select.value)throw Error('Unavailable '+value);
    select.dispatchEvent(new Event('change'));
  }
  await frame();await frame();
  const canvas=el('riderSkinCanvas');
  if(canvas.hidden||!canvas.width||canvas.getContext('webgl2').getError())throw Error('Preview unavailable');
  const original=HTMLAnchorElement.prototype.click;
  let image='';
  try {
    HTMLAnchorElement.prototype.click=function(){ image=this.href; };
    el('skinSheet').click();
  } finally {HTMLAnchorElement.prototype.click=original;}
  if(!image.startsWith('data:image/png;base64,'))throw Error('No PNG exported');
  return image.split(',')[1];
}

/** @param {string} entry @param {boolean} mobile @param {string} output
 * @param {{name:string,text:string,vehicles:readonly string[]}[]} inputs @param {boolean} [all] */
export async function captureStudio(entry,mobile,output,inputs,all=false){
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
      const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);
      return r.result.value;
    };
    await call('Page.enable');
    await call('Emulation.setDeviceMetricsOverride',{width:mobile?390:1360,height:mobile?844:900,mobile,deviceScaleFactor:1});
    if(mobile)await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
    await rpc('Target.activateTarget',{targetId});
    await call('Page.navigate',{url:pathToFileURL(resolve(entry)).href});
    const end=Date.now()+60000;
    while(!await ev('globalThis.__FORZERO__?.ready')){
      if(Date.now()>end)throw Error('Game startup timed out');
      await delay(75);
    }
    await ev("__FORZERO__.openSettings('bike');document.getElementById('riderSkinGroup').open=true");
    for(const {name,text,vehicles} of inputs){
      for(const vehicle of all?vehicles:vehicles.slice(0,1)){
        const action=vehicle==='bike'?'ride':vehicle==='trail'?'steer':vehicle==='ebike'?'brake':'idle';
        const data=await ev('('+sheet.toString()+')(...'+JSON.stringify([text,vehicle,action])+')');
        await writeFile(join(output,name+(all?'-'+vehicle:'')+'.png'),Buffer.from(data,'base64'));
      }
      console.log('Rendered',name);
    }
  }finally{await close();}
}

async function main(){
  const [command,...args]=process.argv.slice(2);
  if(command==='prompt'){
    const tier=args[0]??'medium';
    if(!['auto','low','medium','high'].includes(tier))throw Error('auto | low | medium | high');
    console.log(skinStudioPrompt(args.includes('en')?'en':'zh',/** @type {import('../src/data/rider-skin-prompt.js').StudioTier} */ (tier)));
    return;
  }
  if(command==='bases'){console.log(JSON.stringify(shared.skinV2.options,null,2));return;}
  const files=args.filter(v=>!v.startsWith('--'));
  if(!['check','expand','views'].includes(command)||!files.length){
    console.log('skin-studio.mjs bases | prompt [auto|low|medium|high] [en] | check FILE... | expand FILE | views FILE... [--all] [--out=DIR] [--mobile=HTML]');
    return;
  }
  const inputs=[];
  const contents=await Promise.all(files.map(file=>readFile(file,'utf8')));
  for(const [i,file] of files.entries()){
    const text=contents[i],{spec,diagnostics}=inspectSkinImport(text);
    if(!spec||!spec.model){
      console.error(JSON.stringify({file,diagnostics}));process.exitCode=1;continue;
    }
    if(command==='expand'){
      const draft=editableSkin(spec);
      if(!draft)throw Error('Cannot expand this v1 skin within QSS 2 limits');
      console.log(skinDocument(draft));
    }else if(command==='check'){
      console.log(JSON.stringify({file,id:spec.id,version:spec.schemaVersion,parts:spec.model.parts.length,
        triangles:shared.skinTriangleCount(spec.model.parts),bindings:fittedSkinChains(analyzeSkinLimbs(spec)),bytes:Buffer.byteLength(JSON.stringify(spec))}));
    }else inputs.push({name:basename(file).replace(/\.json$/i,''),vehicles:spec.allowedVehicles,text});
  }
  const mobile=args.find(v=>v.startsWith('--mobile='))?.slice(9);
  if(inputs.length)await captureStudio(mobile??'dist-v2/desktop/index.html',!!mobile,
    args.find(v=>v.startsWith('--out='))?.slice(6)??'dist-v2/skin-views',inputs,args.includes('--all'));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await main();
