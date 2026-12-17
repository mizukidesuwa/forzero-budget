// Launch an isolated browser per arm. Record the existing journal checkpoints,
// actual draw submissions and the following rAF, never infer display latency.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { openTestBrowser } from './browser-runner.mjs';
import { openCampusBuild } from './lib/campus-browser.mjs';

function instrument(uploadMemory){
  const {WebGL2RenderingContext,requestAnimationFrame}=globalThis;
  const trace=globalThis.travelTrace={frames:[],phases:[],errors:[],parsed:[]};
  const now=()=>performance.now();
  localStorage.setItem('forzero-install:mobile-6:szu-litchi-display-1',
    JSON.stringify({resolution:'native',graphicsQuality:'standard',aa:'auto',frameLimit:'auto',weather:'day'}));
  globalThis.addEventListener('error',e=>trace.errors.push(e.message));
  const parse=JSON.parse;
  JSON.parse=function(text,...args) {
    if(typeof text!=='string'||text.length<100000)return parse(text,...args);
    const at=now(),result=parse(text,...args);
    trace.parsed.push([at,text.length,now()-at]);
    return result;
  };
  const save=Storage.prototype.setItem;
  Storage.prototype.setItem=function(key,value){
    if (key.endsWith('forzero-ride-diagnostics-6')) {
      const line=value.split('\n').at(-1);
      if(line.includes(' → ')||line.includes('submitted '))trace.phases.push([now(),line,performance.memory?.usedJSHeapSize]);
    }
    return save.call(this,key,value);
  };
  // In a separate memory run, also sample while JS still owns the bytes.
  // Numeric allocations reserve GPU space and are distinct from transfers.
  if(uploadMemory) {
    const proto=WebGL2RenderingContext.prototype;
    for(const method of ['bufferData','bufferSubData']){
      const original=proto[method];
      proto[method]=function(...args){
        const data=args[method==='bufferData'?1:2];
        const size=typeof data==='number'?data:data?.byteLength;
        if(size>=262144 && this.canvas.id==='world'){
          trace.uploads.push([now(),trace.phases.at(-1)?.[1],method,args[0],size,performance.memory.usedJSHeapSize]);
        }
        return original.apply(this,args);
      };
    }
    trace.uploads=[];
  }
  const flush=WebGL2RenderingContext.prototype.flush;
  WebGL2RenderingContext.prototype.flush=function(){
    flush.call(this);
    if(this.canvas.id==='world' && this.drawingBufferWidth>1)trace.frames.push(now());
  };
  const tick=()=>{
    if(globalThis.__FORZERO__?.ready && !trace.ready)trace.ready=now();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// Separate memory run. Pin this isolated Chrome instance's process IDs once
// at ready, then sample until after the final trip. Record exits explicitly.
async function workingSet(rpc) {
  assert.equal(process.platform,'win32','--working-set samples Windows process working sets');
  const {processInfo}=await rpc('SystemInfo.getProcessInfo');
  const ids=processInfo.map(p=>p.id);
  assert.ok(ids.length && ids.every(id=>Number.isSafeInteger(id)&&id>0));
  const script=`
    $ids=@(${ids.join(',')})
    $handles=@(foreach($id in $ids){ [System.Diagnostics.Process]::GetProcessById($id) })
    for ($i=0;$i -lt 1200;$i++) {
      $count=0
      $bytes=0L
      foreach ($item in $handles) {
        $item.Refresh()
        if ($item.HasExited) { continue }
        $bytes+=$item.WorkingSet64
        $count++
      }
      if (!$count) { break }
      Write-Output "$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()),$bytes,$count"
      Start-Sleep -Milliseconds 30
    }`;
  const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true});
  let output='';
  child.stdout.on('data',chunk=>{output+=chunk;});
  await once(child,'spawn');
  const closed=once(child,'close');
  for(let i=0;!output.includes('\n');i++){
    if (child.exitCode!==null || i>200){child.kill();throw Error('No working set samples');}
    await delay(25);
  }
  return async()=>{
    child.kill();
    await closed;
    return {ids,samples:output.trim().split(/\r?\n/).map(row=>row.split(',').map(Number)).filter(row=>row.length===3&&row.every(Number.isFinite))};
  };
}

async function measure(directory) {
  const build=await openCampusBuild('mobile',resolve(directory));
  const {rpc,close}=await openTestBrowser({hardwarePreferred:true,launchArgs:['--enable-precise-memory-info']});
  let stopSampling;
  try {
    const {targetId}=await rpc('Target.createTarget',{url:'about:blank'});
    const {sessionId}=await rpc('Target.attachToTarget',{targetId,flatten:true});
    const call=(method,params)=>rpc(method,params,sessionId);
    async function evaluate(expression) {
      const {result,exceptionDetails}=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
      if(exceptionDetails)throw Error(exceptionDetails.exception?.description??exceptionDetails.text);
      return result.value;
    }
    await call('Page.enable');
    await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+instrument.toString()+')('+process.argv.includes('--upload-memory')+')'});
    await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:669,deviceScaleFactor:3,mobile:true});
    await call('Page.navigate',{url:build.url});
    for(let i=0;!await evaluate('globalThis.travelTrace?.ready && travelTrace.frames.length>=4');i++){
      assert.ok(i<400,JSON.stringify(await evaluate('globalThis.travelTrace?.errors')));
      await delay(25);
    }
    const initial=await evaluate(`(()=>{
      const f=window.f=__FORZERO__,gl=f.canvas.getContext('webgl2');
      f.race.freeRide();
      return {renderer:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),
        dims:[gl.drawingBufferWidth,gl.drawingBufferHeight],trace:travelTrace,grid:__SIX_FRAME__.gridBytes};
    })()`);
    assert.deepEqual(initial.dims,[1170,2007]);
    initial.heap=await call('Runtime.getHeapUsage');
    if(process.argv.includes('--working-set'))stopSampling=await workingSet(rpc);
    initial.timeOrigin=await evaluate('performance.timeOrigin');
    const trips=[];
    for(const id of ['bloomsbury','tai-tam-tuk','yuehai','tai-tam-tuk','bloomsbury','yuehai']) {
      const trip=await evaluate(`(async()=>{
        f.arriveAtStation();f.ui.travel.click();
        const trace=travelTrace;
        trace.frames=[];trace.phases=[];trace.parsed=[];
        if(trace.uploads)trace.uploads.length=0;
        const start=performance.now(),callbacks=[];
        f.ui.travelChoices.querySelector('[data-destination="${id}"]').click();
        while (performance.now()-start<12000) {
          await new Promise(requestAnimationFrame);
          callbacks.push(performance.now()-start);
          if(f.activeCampus==='${id}'&&!f.pendingCampus&&trace.phases.some(([,line])=>line.includes('submitted ${id}')))break;
        }
        return {id:f.activeCampus,revision:f.race.event.mapRevision,start,callbacks,trace,
          grid:__SIX_FRAME__.gridBytes,free:f.race.phase==='free'&&!f.pendingCampus};
      })()`);
      assert.equal(trip.id,id);
      assert.ok(trip.free && trip.trace.phases.at(-1)?.[1].includes('submitted '+id),JSON.stringify(trip.trace));
      assert.deepEqual(trip.trace.errors,[]);
      trip.heap=await call('Runtime.getHeapUsage');
      trips.push(trip);
      await delay(200);
    }
    const memory=await stopSampling?.();
    stopSampling=undefined;
    return {directory,initial,trips,memory};
  } finally {await close();build.close();await stopSampling?.();}
}
const [out,...builds]=process.argv.slice(2).filter(arg=>arg!=='--working-set' && arg!=='--upload-memory');
assert.ok(builds.length>=2,'Pass report.json before/ after/ ...');
const rows=[];
for (const directory of builds) {
  const row=await measure(directory);
  rows.push(row);
  console.log(directory,row.initial.trace.ready,row.trips.map(t=>Math.round(t.callbacks.at(-1))));
  await writeFile(out,JSON.stringify(rows,null,2));
}
