/* global window, document, requestAnimationFrame, WebGL2RenderingContext */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { openTestBrowser } from './browser-runner.mjs';

const option = name => process.argv.find(arg => arg.startsWith('--'+name+'='))?.slice(name.length+3);
assert.ok(option('baseline'), 'Supply --baseline=<previous desktop directory>');
const riders = Number(option('riders') ?? 1);
assert.ok(riders===1 || riders===4, 'Use --riders=1 or --riders=4');
const weather = option('weather') ?? 'rain';
assert.ok(['rain', 'day', 'sunset', 'night'].includes(weather), 'Use --weather=rain, day, sunset or night');
const scenario = weather === 'sunset' || weather === 'night'
  ? { start: 2, metersPerFrame: .016, speed: .96 }
  : { start: 1395, metersPerFrame: .23, speed: 13.8 };
const imagesOnly = process.argv.includes('--images-only');
const directories = { before: resolve(option('baseline')), after: resolve(option('candidate') ?? 'dist-v2/desktop') };
const output = resolve(option('out') ?? 'dist-v2/render-comparison');
await mkdir(output, { recursive: true });

async function bundleHash(directory) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(join(directory, 'game.js'))) hash.update(chunk);
  return hash.digest('hex');
}
const bundleSha256 = { before: await bundleHash(directories.before), after: await bundleHash(directories.after) };

// Sample actual rAF intervals. Drive the camera and physics on a fixed timeline so both builds draw the same poses.
function instrument() {
  const clock = performance.now.bind(performance);
  const raf = requestAnimationFrame.bind(window);
  const lab = window.renderComparison = { active:false, frame:null, readyAt:null, arrivedAt:null };
  lab.workers=[];
  const NativeWorker=window.Worker;
  window.Worker=class extends NativeWorker {
    constructor(...args) {
      super(...args);
      const worker={start:clock(),ready:null,meshes:0};
      lab.workers.push(worker);
      this.addEventListener('message',e=>{worker.ready=clock();worker.meshes=Array.isArray(e.data)?e.data.length:0;});
    }
  };
  const timeLocations = new WeakSet();
  const proto = WebGL2RenderingContext.prototype;
  const getLocation = proto.getUniformLocation, uniform = proto.uniform1f;
  proto.getUniformLocation = function(program,name) {
    const location = getLocation.call(this,program,name);
    if (location && name==='uTime') timeLocations.add(location);
    return location;
  };
  proto.uniform1f = function(location,value) {
    if (lab.frame && timeLocations.has(location)) value=lab.sequence/60;
    return uniform.call(this,location,value);
  };
  for (const [name,countIndex,instanceIndex] of [
    ['drawElements',1,0], ['drawArrays',2,0], ['drawElementsInstanced',1,4], ['drawArraysInstanced',2,3],
  ]) {
    const original = proto[name];
    proto[name] = function(...args) {
      if (lab.frame) {
        if (!lab.frame.calls && lab.timer && lab.pending.length<32) {
          lab.query=this.createQuery(); this.beginQuery(lab.timer.TIME_ELAPSED_EXT,lab.query);
        }
        lab.frame.calls++;
        const instances = instanceIndex ? args[instanceIndex] : 1;
        if (args[0] === this.TRIANGLES) lab.frame.triangles += args[countIndex] * instances / 3;
        else if (args[0] === this.TRIANGLE_STRIP) lab.frame.triangles += Math.max(0, args[countIndex] - 2) * instances;
      }
      return original.apply(this,args);
    };
  }
  window.requestAnimationFrame = callback => raf(now => {
    const f=window.__FORZERO__;
    if (!lab.active) {
      callback(now);
      if (f?.ready && lab.readyAt===null) lab.readyAt=clock();
      if (f?.activeCampus==='shunde2' && !f.pendingCampus && lab.arrivedAt===null) lab.arrivedAt=clock();
      return;
    }
    const row={calls:0,triangles:0,interval:now-lab.lastWall};
    lab.frame=row;
    const gl=lab.gl, ext=lab.timer;
    callback(lab.origin+lab.sequence*1000/60);
    if (lab.query) { gl.endQuery(ext.TIME_ELAPSED_EXT); lab.pending.push([lab.query,row]); lab.query=null; }
    while(lab.pending.length && gl.getQueryParameter(lab.pending[0][0],gl.QUERY_RESULT_AVAILABLE)) {
      const [q,r]=lab.pending.shift();
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) r.gpu=gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6;
      gl.deleteQuery(q);
    }
    lab.frame=null;
    if (!row.calls) return;
    lab.lastWall=now;
    if (lab.sequence>=60) lab.rows.push(row);
    if (lab.capture && [80,220,370].includes(lab.sequence)) {
      const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,bytes=new Uint8Array(w*h*4);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
      const c=document.createElement('canvas'); c.width=w; c.height=h;
      const ctx=c.getContext('2d'), img=ctx.createImageData(w,h);
      for(let y=0;y<h;y++) img.data.set(bytes.subarray(y*w*4,(y+1)*w*4),(h-y-1)*w*4);
      ctx.putImageData(img,0,0); lab.images.push(c.toDataURL().split(',')[1]);
    }
    if (++lab.sequence===420) { lab.active=false; lab.finish(); }
  });
}

function ride(capture,riderCount,scenario) {
  const f=window.__FORZERO__, lab=window.renderComparison, race=f.race;
  const gl=f.canvas.getContext('webgl2'), info=gl.getExtension('WEBGL_debug_renderer_info');
  const renderer=info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
  if (!renderer || /swiftshader|software|llvmpipe|basic render/i.test(renderer)) throw Error('Hardware WebGL required');
  f.race.freeRide();
  if (riderCount===4) {
    f.ui.raceMode.value='team';
    f.ui.raceMode.dispatchEvent(new Event('change'));
    f.ui.aiCount.value='3';
    f.ui.startTrial.click();
    const rivals=[...race.rivals];
    if(rivals.length!==3 || rivals.some(r=>r.vehicle!=='bike')) throw Error('Expected three bicycle opponents');
    race.freeRide(); race.rivals=rivals;
  }
  f.stage.focus(); f.cameraRevision++;
  Object.assign(lab,{active:true,gl,timer:gl.getExtension('EXT_disjoint_timer_query_webgl2'),pending:[],rows:[],images:[],
    sequence:0,origin:performance.now(),lastWall:performance.now(),capture});
  const advance=race.advance;
  race.advance=function() {
    const distance=scenario.start+scenario.metersPerFrame*lab.sequence;
    const frame=f.courseFrame(this.event.path,distance);
    this.rider.position=f.courseGround(this.event,frame.p);
    this.rider.heading=Math.atan2(frame.f[2],frame.f[0]);
    this.rider.speed=scenario.speed; this.rider.travel=distance;
    this.rider.pedalPhase=lab.sequence*.025;
    const result=advance.call(this,1/60,{gas:scenario.speed>1,brake:false,steering:0});
    for (const [i,rival] of (this.rivals??[]).entries()) {
      const offset=f.courseFrame(this.event.path,distance+5+i*3);
      const p=offset.p.map((v,k)=>v+offset.side[k]*(i-1)*1.1);
      rival.pose={id:rival.id,vehicle:'bike',position:f.courseGround(this.event,p),heading:Math.atan2(offset.f[2],offset.f[0]),
        speed:scenario.speed,travel:distance+i,steering:Math.sin(lab.sequence*.02+i)*.1};
    }
    return result;
  };
  const pct=(xs,p)=>[...xs].sort((a,b)=>a-b)[Math.ceil(xs.length*p)-1];
  const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
  return new Promise(resolveRide=>{lab.finish=()=>{
    delete race.advance;
    const intervals=lab.rows.map(r=>r.interval), gpu=lab.rows.map(r=>r.gpu).filter(Number.isFinite);
    const result={ renderer, canvas:[gl.drawingBufferWidth,gl.drawingBufferHeight], course:race.event.id,
      frameCount:intervals.length, fps:1000/mean(intervals), p50:pct(intervals,.5), p95:pct(intervals,.95),p99:pct(intervals,.99),
      gpuMs:gpu.length?mean(gpu):null,gpuSamples:gpu.length,triangles:mean(lab.rows.map(r=>r.triangles)),draws:mean(lab.rows.map(r=>r.calls)),
      glError:gl.getError(),images:lab.images };
    resolveRide(result);
  };});
}

const {rpc,close}=await openTestBrowser({hardwarePreferred:true,timeoutMs:120000});
const results=[], images={before:[],after:[]};
try {
  const {targetId}=await rpc('Target.createTarget',{url:'about:blank'});
  const {sessionId}=await rpc('Target.attachToTarget',{targetId,flatten:true});
  const call=(method,params={})=>rpc(method,params,sessionId);
  const evaluate=async expression=>{
    const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);
    return r.result.value;
  };
  const wait=async condition=>{
    const deadline=Date.now()+60000;
    while (!await evaluate(condition)) {if(Date.now()>deadline)throw Error('Timed out: '+condition);await delay(40);}
  };
  await call('Page.enable');
  await call('Emulation.setDeviceMetricsOverride',{width:1280,height:720,mobile:false,deviceScaleFactor:1});
  await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+instrument.toString()+')()'});
  await rpc('Target.activateTarget',{targetId});
  const browser=(await rpc('Browser.getVersion')).product;
  const order = imagesOnly ? ['before', 'after'] : ['before', 'after', 'after', 'before', 'before', 'after'];
  for (const [index, version] of order.entries()) {
    await call('Page.navigate',{url:pathToFileURL(join(directories[version],'index.html')).href+'?comparison='+index});
    await wait('globalThis.renderComparison?.readyAt>0');
    await evaluate(`(()=>{const f=__FORZERO__;Object.assign(f.preferences,{resolution:'sharp',aa:'fxaa',weather:${JSON.stringify(weather)},
      cameraView:'third',cameraMotion:false,collision:false,sound:false});f.race.freeRide();f.arriveAtStation();f.ui.travel.click();})()`);
    // Fixed dwell represents choosing a destination from the travel dialog.
    await delay(1200);
    await evaluate(`renderComparison.clicked=performance.now();__FORZERO__.ui.travelChoices.querySelector('[data-destination=shunde2]').click()`);
    await wait('renderComparison.arrivedAt>0');
    const meta=await evaluate('({startupMs:renderComparison.readyAt,travelMs:renderComparison.arrivedAt-renderComparison.clicked,workers:renderComparison.workers})');
    await evaluate('window.__FORZERO__.setActiveWeather(' + JSON.stringify(weather) + ')');
    if (!imagesOnly) {
      const sample = await evaluate('(' + ride.toString() + ')(false,' + riders + ',' + JSON.stringify(scenario) + ')');
      assert.equal(sample.glError, 0);
      assert.equal(sample.frameCount, 360);
      delete sample.images;
      results.push({ version, ...meta, ...sample });
      console.log(version, JSON.stringify(results.at(-1)));
    }
    if(!images[version].length) {
      const visual=await evaluate('('+ride.toString()+')(true,'+riders+','+JSON.stringify(scenario)+')');
      assert.equal(visual.glError,0);
      assert.equal(visual.images.length, 3);
      images[version]=visual.images;
      for(const [i,png] of visual.images.entries()) await writeFile(join(output,version+'-'+(i+1)+'.png'),Buffer.from(png,'base64'));
    }
  }
  const quality=[];
  for(let i=0;i<3;i++) {
    const score=await evaluate(`(async()=>{
      const load=async raw=>{const image=new Image();image.src='data:image/png;base64,'+raw;await image.decode();
        const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const ctx=c.getContext('2d');
        ctx.drawImage(image,0,0);return ctx.getImageData(0,0,c.width,c.height);};
      const [a,b]=await Promise.all([${JSON.stringify(images.before[i])},${JSON.stringify(images.after[i])}].map(load));
      if(a.width!==b.width||a.height!==b.height) throw Error('Mismatched render dimensions');
      let sum=0,squared=0,changed8=0;const hist=new Uint32Array(256), pixels=a.width*a.height;
      for(let p=0;p<a.data.length;p+=4){let max=0;for(let c=0;c<3;c++){const d=Math.abs(a.data[p+c]-b.data[p+c]);sum+=d;squared+=d*d;max=Math.max(max,d);}
        hist[max]++;if(max>8)changed8++;}
      let total=0,p99=0;for(;p99<255;p99++){total+=hist[p99];if(total>=pixels*.99)break;}
      return {mae:sum/(pixels*3),psnrDb:squared?10*Math.log10(255*255*pixels*3/squared):null,p99,changedOver8Percent:100*changed8/pixels};
    })()`);
    quality.push({distanceMeters:scenario.start+scenario.metersPerFrame*[80,220,370][i],...score});
  }
  await writeFile(join(output,'comparison.json'),JSON.stringify({browser,bundleSha256,riders,viewport:[1280,720],settings:weather + ', sharp 125%, FXAA, third person',results,quality},null,2)+'\n');
  console.log('Image comparison',JSON.stringify(quality));
} finally { await close(); }
