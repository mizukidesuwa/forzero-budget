// Optional local build only. Timer queries are resolved asynchronously. Keep
// the frame interval series separate from the instrumented pass timings.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { openTestBrowser } from './browser-runner.mjs';
import { openCampusBuild } from './lib/campus-browser.mjs';

function probe(){
  const f=globalThis.__FORZERO__,gl=f.canvas.getContext('webgl2');
  const timer=gl.getExtension('EXT_disjoint_timer_query_webgl2'),pending=[];
  const trace=globalThis.trace={timer:!!timer,disjoint:0,passes:[],inputs:[],frames:[]};
  const flush=gl.flush.bind(gl);
  gl.flush=()=>{
    flush();
    if(trace.active)trace.frames.push(performance.now());
  };
  for(const event of ['touchstart','touchmove'])globalThis.addEventListener(event,e=>{
    if(trace.active)trace.inputs.push(e.timeStamp);
  },{capture:true,passive:true});
  globalThis.forzeroPassProbe=(context,graph,commands)=>{
    if(timer && gl.getParameter(timer.GPU_DISJOINT_EXT)){
      trace.disjoint++;
      for(const {query} of pending)gl.deleteQuery(query);
      pending.length=0;
    }
    while(pending.length && gl.getQueryParameter(pending[0].query,gl.QUERY_RESULT_AVAILABLE)){
      const {query,row}=pending.shift();
      row.gpu=gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6;
      gl.deleteQuery(query);
    }
    if(!trace.active)return graph.execute(commands);
    const record={};
    for(const key of graph.steps){
      const row=record[key]={};
      const query=timer&&pending.length<240?gl.createQuery():null;
      if(query)gl.beginQuery(timer.TIME_ELAPSED_EXT,query);
      const start=performance.now();
      commands[key]();
      row.cpu=performance.now()-start;
      if(query){
        gl.endQuery(timer.TIME_ELAPSED_EXT);
        pending.push({query,row});
      }
    }
    trace.passes.push(record);
  };
}

const [directory,output]=process.argv.slice(2);
const build=await openCampusBuild('mobile',resolve(directory));
const {rpc,close}=await openTestBrowser({hardwarePreferred:true});
try {
  const {targetId}=await rpc('Target.createTarget',{url:'about:blank'});
  const {sessionId}=await rpc('Target.attachToTarget',{targetId,flatten:true});
  const call=(method,params)=>rpc(method,params,sessionId);
  const evaluate=async expression=>{
    const {result,exceptionDetails}=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(exceptionDetails)throw Error(exceptionDetails.exception?.description??exceptionDetails.text);
    return result.value;
  };
  await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:669,deviceScaleFactor:3,mobile:true});
  const rows=[];
  for(const [map,weather] of [['tai-tam-tuk','day'],['tai-tam-tuk','rain'],['bloomsbury','day'],['yuehai','day']]){
    await call('Page.navigate',{url:build.url});
    for(let i=0;!await evaluate('!!globalThis.__FORZERO__?.ready');i++){
      assert.ok(i<500);
      await delay(40);
    }
    await evaluate(`window.f=__FORZERO__; f.race.freeRide();Object.assign(f.preferences,
      {resolution:'native',graphicsQuality:'standard',aa:'auto',weather:'${weather}'});
      if(f.activeCampus!=='${map}') {
        f.arriveAtStation();f.ui.travel.click();f.ui.travelChoices.querySelector('[data-destination="${map}"]').click();
      } void 0`);
    for(let i=0;!await evaluate(`f.activeCampus==='${map}'&&!f.pendingCampus`);i++){
      assert.ok(i<300);
      await delay(40);
    }
    await delay(1400);
    const point=await evaluate(`(()=>{
      (${probe.toString()})();
      const r=f.stage.querySelector('.touch-stick').getBoundingClientRect();
      trace.active=true;
      return {x:r.left+r.width/2,y:r.top+r.height/2};
    })()`);
    const finger=(type,touchPoints)=>call('Input.dispatchTouchEvent',{type,touchPoints});
    await finger('touchStart',[point]);
    for(let i=0;i<24;i++){
      await finger('touchMove',[{x:point.x+Math.sin(i*Math.PI/6)*8,y:point.y-60}]);
      await delay(155);
    }
    await finger('touchEnd',[]);
    await evaluate('trace.active=false');
    await delay(300);
    const row=await evaluate(`(()=>{
      const gl=f.canvas.getContext('webgl2');
      return {trace,map:f.activeCampus,revision:f.race.event.mapRevision,weather:__SIX_FRAME__.weather,
        dims:[gl.drawingBufferWidth,gl.drawingBufferHeight],renderer:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),
        distance:f.race.rider.travel,error:gl.getError()};
    })()`);
    assert.deepEqual(row.dims,[1170,2007]);
    assert.equal(row.error,0);
    assert.equal(row.weather,weather);
    assert.ok(row.trace.passes.length>30 && row.distance>2,'Build with --profile-passes and ride');
    console.log(row.map,row.weather,row.trace.passes.length,row.trace.timer,row.distance);
    rows.push(row);
    await writeFile(output,JSON.stringify(rows));
  }
} finally {await close();build.close();}
