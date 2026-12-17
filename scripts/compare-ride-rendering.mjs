/* global window, document, requestAnimationFrame, WebGL2RenderingContext */
import { auditMultiDraw } from './lib/draw-audit.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { cpus, platform, release } from 'node:os';
import { compareRides } from './lib/ride-comparison.mjs';
import { openTestBrowser, isSoftwareRenderer } from './browser-runner.mjs';
import { weatherChoices } from '../src/render/atmosphere.js';
import { isRetiredMapId, mapDefinition } from '../src/data/maps.js';

const option = name => process.argv.find(arg => arg.startsWith('--'+name+'='))?.slice(name.length+3);
assert.ok(option('baseline'), 'Supply --baseline=<previous desktop directory>');
const riders = Number(option('riders') ?? 1);
assert.ok(riders===1 || riders===4, 'Use --riders=1 or --riders=4');
const touchImages=process.argv.includes('--touch-images');
const resolution = touchImages ? 'native' : option('resolution') ?? 'sharp';
if (touchImages) assert.ok(process.argv.includes('--images-only') && !option('resolution'), 'Touch image pairs use native resolution');
else assert.ok(['fast','sharp'].includes(resolution), 'Use --resolution=fast or sharp');
const traffic={before:option('traffic'),after:option('after-traffic')??option('traffic')};
for(const value of Object.values(traffic)) assert.ok(!value||['off','sparse','standard','rush'].includes(value));
const weather = option('weather') ?? 'rain';
// Use the real file input in an isolated profile. Record the pack independently
// of the game bundle, even when comparing two maps on the same client.
const packTexts = {}, mapPackages = {};
if (option('pack-before') || option('pack-after')) {
  assert.ok(option('course') && !process.argv.includes('--reuse-tab'), 'Map packages need --course and isolated tabs');
  for (const version of ['before', 'after']) {
    const file = option('pack-' + version);
    assert.ok(file, 'Supply both --pack-before and --pack-after');
    const text = await readFile(file, 'utf8');
    const { id, mapRevision, roads, courses } = JSON.parse(text);
    assert.match(id, /^[a-z][a-z0-9-]*$/);
    const course = courses.find(c => c.id === option('course'));
    assert.ok(course, 'Selected course missing from ' + version + ' package');
    packTexts[version] = text;
    mapPackages[version] = {
      id, mapRevision, sha256: createHash('sha256').update(text).digest('hex'),
      routeSha256: createHash('sha256').update(JSON.stringify([roads, course])).digest('hex'),
    };
  }
  assert.equal(mapPackages.before.id, mapPackages.after.id, 'Map IDs differ');
  assert.equal(mapPackages.before.routeSha256, mapPackages.after.routeSha256, 'Road or course definitions differ');
}
const campus = option('map') ?? mapPackages.before?.id ?? 'shunde2';
if (mapPackages.before) assert.equal(campus, mapPackages.before.id);
else assert.ok(campus === 'tai-tam-tuk' || mapDefinition(campus) || isRetiredMapId(campus), 'Choose an installed map');
assert.ok(['rain', 'day', 'sunset', 'night'].includes(weather), 'Use --weather=rain, day, sunset or night');
const targetCourse = option('course');
const trafficSeed=option('traffic-seed');
if(trafficSeed) assert.ok(traffic.before && traffic.after && /^dc1-[0-6]-[0-9]{1,10}$/.test(trafficSeed));
const scenario = weather === 'sunset' || weather === 'night'
  ? { start: 2, metersPerFrame: .016, speed: .96 }
  : { start: 1395, metersPerFrame: .23, speed: 13.8 };
if(trafficSeed) scenario.trafficSeed=trafficSeed;
// freeRide retains the previous rider. On gravel that also retains the
// vibration phase accumulated while waiting for the map to load.
if(campus==='tai-tam-tuk') scenario.freshRider=true;
const gate = process.argv.includes('--gate');
// Hong Kong is the new spawn. Time the same real transfer on both clients,
// even when the older one would normally leave a different campus at boot.
if (campus === 'tai-tam-tuk' && !process.argv.includes('--images-only')) scenario.via='whut';
const qualityPreset = option('quality') ?? 'standard';
assert.ok(['standard','clear','economy','ultra'].includes(qualityPreset));
const start = option('start') == null ? null : Number(option('start'));
assert.ok(start == null || Number.isFinite(start) && start >= 0);
const disableMultiDraw = process.argv.includes('--no-multi-draw');
const profile = process.argv.includes('--profile');
assert.ok(!profile || !gate, 'Extra GL instrumentation requires a separate run');
const imagesOnly = process.argv.includes('--images-only');
assert.ok(!gate || !imagesOnly, '--gate needs measured runs');
const fixedPrelude = process.argv.includes('--fixed-prelude');
assert.ok(!fixedPrelude || imagesOnly, '--fixed-prelude is only for untimed image comparisons');
const motion = process.argv.includes('--motion');
const visualFrames = motion ? Array.from({length:60}, (_, i) => 60 + 6 * i) : process.argv.includes('--bend') ? [233,308,395] : [80,220,370];
const captureOriginMs = 120000;
const capture = { frames:visualFrames, maxWidth:motion ? 640 : null };
const directories = { before: resolve(option('baseline')), after: resolve(option('candidate') ?? 'dist-v2/desktop') };
const output = resolve(option('out') ?? 'dist-v2/render-comparison');
await mkdir(output, { recursive: true });

async function bundleHash(directory) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(join(directory, 'game.js'))) hash.update(chunk);
  return hash.digest('hex');
}
const bundleSha256 = { before: await bundleHash(directories.before), after: await bundleHash(directories.after) };
const identities={};
for (const [side,dir] of Object.entries(directories)) {
  const raw=await readFile(join(dir,'identity.json'),'utf8').catch(error=>{
    if (error.code!=='ENOENT') throw error;
    return null;
  });
  if(raw) {
    identities[side]=JSON.parse(raw);
    assert.equal(identities[side].files['game.js'].sha256,bundleSha256[side],'Stale development build identity');
  }
}

// Sample actual rAF intervals. Drive the camera and physics on a fixed timeline so both builds draw the same poses.
function instrument(campus, audit, disableMulti, profileGL, preludeEpoch) {
  const clock = performance.now.bind(performance);
  const raf = requestAnimationFrame.bind(window);
  const lab = window.renderComparison = { active:false, frame:null, readyAt:null, arrivedAt:null };
  // The first synchronous draw and course changes initialize the game's
  // frame clock from performance.now(). Keep it on the same timeline as rAF.
  if (preludeEpoch) {
    lab.lastTimestamp=preludeEpoch-.002;
    performance.now=()=>lab.lastTimestamp;
  }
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
  const sunLocations = new WeakSet();
  const locations = new WeakMap();
  let active;
  const proto = WebGL2RenderingContext.prototype;
  const use=proto.useProgram;
  proto.useProgram=function(program) {
    if(this===lab.gl || !lab.gl) active=program;
    return use.call(this,program);
  };
  const getLocation = proto.getUniformLocation, uniform = proto.uniform1f;
  proto.getUniformLocation = function(program,name) {
    const location = getLocation.call(this,program,name);
    if (location && name==='uTime') timeLocations.add(location);
    if (location && name==='uSun') sunLocations.add(location);
    if (location) {
      if(!locations.has(program)) locations.set(program,Object.create(null));
      locations.get(program)[name]=location;
    }
    return location;
  };
  const setVector = proto.uniform3fv;
  const vector=proto.uniform3f;
  proto.uniform3f=function(location,x,y,z) {
    if(location && sunLocations.has(location)) lab.sun=[x,y,z];
    return vector.call(this,location,x,y,z);
  };
  proto.uniform3fv = function(location, value, ...rest) {
    if (location && sunLocations.has(location)) lab.sun = value;
    return setVector.call(this, location, value, ...rest);
  };
  proto.uniform1f = function(location,value) {
    if (lab.frame && timeLocations.has(location)) value=lab.sequence/60;
    return uniform.call(this,location,value);
  };
  function begin(gl) {
    // Read the linked scene program only on the untimed image path. Ignore
    // shadow, sky, post and HUD passes. Record the last main view after mirrors.
    if(lab.inspect && active && lab.observed!==active) {
      const loc=locations.get(active);
      const classic=loc?.uVp && loc.uEye && loc.uSun && loc.uTime;
      if(classic) {
        const value=name=>gl.getUniform(active,loc[name]);
        lab.observed=active;
        lab.scene={backend:'webgl2',vp:Array.from(value('uVp')),eye:Array.from(value('uEye')),
          sun:Array.from(value('uSun')),time:value('uTime'),
          viewport:Array.from(gl.getParameter(gl.VIEWPORT))};
      }
    }
    if (!lab.frame.calls && lab.timer && lab.pending.length<32) {
      lab.query=gl.createQuery();
      if (lab.query) gl.beginQuery(lab.timer.TIME_ELAPSED_EXT,lab.query);
    }
    lab.frame.calls++;
  }
  audit((gl,ranges,triangles)=>{
    if (!lab.frame || gl!==lab.gl) return;
    begin(gl);
    lab.frame.multi++;
    lab.frame.meshSubmissions+=ranges;
    lab.frame.triangles+=triangles;
  },disableMulti);
  if (profileGL) {
    for (const method of ['useProgram','bindVertexArray','bindTexture','uniform1i','uniformMatrix4fv','bufferData','bufferSubData']) {
      const original=proto[method];
      proto[method]=function(...args){
        if (lab.frame && this===lab.gl) {
          lab.frame[method]=(lab.frame[method]??0)+1;
          if (method==='bufferSubData') lab.frame.streamedBytes+=args[4]?args[4]*args[2].BYTES_PER_ELEMENT:args[2].byteLength;
        }
        return original.apply(this,args);
      };
    }
  }
  for (const [name,countIndex,instanceIndex] of [
    ['drawElements',1,0], ['drawArrays',2,0], ['drawElementsInstanced',1,4], ['drawArraysInstanced',2,3],
  ]) {
    const original = proto[name];
    proto[name] = function(...args) {
      if (lab.frame && this === lab.gl) {
        begin(this);
        const instances = instanceIndex ? args[instanceIndex] : 1;
        if (name.startsWith('drawElements')) lab.frame.meshSubmissions += instances;
        if (args[0] === this.TRIANGLES) lab.frame.triangles += args[countIndex] * instances / 3;
        else if (args[0] === this.TRIANGLE_STRIP) lab.frame.triangles += Math.max(0, args[countIndex] - 2) * instances;
      }
      return original.apply(this,args);
    };
  }
  window.requestAnimationFrame = callback => raf(now => {
    const f=window.__FORZERO__;
    if (!lab.active) {
      // CPU-animated venue markers accumulate time before the first sample.
      // Keep preparation still. Advance 0.002 ms once to cross the travel
      // notice's 0.001 ms deadline without advancing a whole simulation
      // step during dialog close. Timed rides use native timestamps.
      if (preludeEpoch) now=Number.isFinite(f?.pendingCampus?.at) ? preludeEpoch : lab.lastTimestamp;
      lab.lastTimestamp=now;
      callback(now);
      if (f?.ready && lab.readyAt===null) lab.readyAt=clock();
      if (f?.ready && f.activeCampus===campus && !f.pendingCampus && lab.arrivedAt===null) lab.arrivedAt=clock();
      return;
    }
    const row={calls:0,multi:0,streamedBytes:0,triangles:0,meshSubmissions:0,interval:now-lab.lastWall,atMs:clock()};
    lab.frame=row;
    lab.inspect=lab.capture && lab.capture.frames.includes(lab.sequence);
    lab.observed=lab.scene=null;
    const gl=lab.gl, ext=lab.timer;
    const start=clock();
    lab.lastTimestamp=lab.origin+lab.sequence*1000/60;
    callback(lab.lastTimestamp);
    row.callbackMs=clock()-start;
    if (lab.query) { gl.endQuery(ext.TIME_ELAPSED_EXT); lab.pending.push([lab.query,row]); lab.query=null; }
    if (lab.pending.length && gl.getParameter(ext.GPU_DISJOINT_EXT)) {
      for (const [q] of lab.pending) gl.deleteQuery(q);
      lab.pending.length=0;
    }
    while(lab.pending.length && gl.getQueryParameter(lab.pending[0][0],gl.QUERY_RESULT_AVAILABLE)) {
      const [q,r]=lab.pending.shift();
      r.gpu=gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6;
      gl.deleteQuery(q);
    }
    lab.frame=null;
    if (!row.calls) return;
    lab.lastWall=now;
    if (lab.sequence>=60) lab.rows.push(row);
    if (lab.capture && lab.capture.frames.includes(lab.sequence)) {
      const {rider,event}=f.race;
      lab.samples.push({frame:lab.sequence,scene:lab.scene,revision:event.mapRevision,vehicle:rider.vehicle,
        position:Array.from(rider.position),speed:rider.speed,heading:rider.heading,lean:rider.lean,
        surface:rider.surfaceKind,travel:rider.travel,pedalPhase:rider.pedalPhase});
      const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,bytes=new Uint8Array(w*h*4);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
      const c=document.createElement('canvas'); c.width=w; c.height=h;
      const ctx=c.getContext('2d'), img=ctx.createImageData(w,h);
      for(let y=0;y<h;y++) img.data.set(bytes.subarray(y*w*4,(y+1)*w*4),(h-y-1)*w*4);
      ctx.putImageData(img,0,0);
      let out=c;
      if (lab.capture.maxWidth && w>lab.capture.maxWidth) {
        out=document.createElement('canvas');out.width=lab.capture.maxWidth;out.height=Math.round(h*out.width/w);
        out.getContext('2d').drawImage(c,0,0,out.width,out.height);
      }
      lab.images.push(out.toDataURL().split(',')[1]);
    }
    if (++lab.sequence===420) { lab.active=false; lab.finish(); }
  });
}

function ride(capture,riderCount,scenario,epoch) {
  const f=window.__FORZERO__, lab=window.renderComparison, race=f.race;
  const gl=f.canvas.getContext('webgl2'), info=gl.getExtension('WEBGL_debug_renderer_info');
  const renderer=info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
  if (!renderer) throw Error('WebGL renderer unavailable');
  if(scenario.freshRider) race.abandon();
  else f.race.freeRide();
  if (riderCount===4) {
    f.ui.raceMode.value='team';
    f.ui.raceMode.dispatchEvent(new Event('change'));
    f.ui.aiCount.value='3';
    f.ui.startTrial.click();
    const rivals=[...race.rivals];
    if(rivals.length!==3 || rivals.some(r=>r.vehicle!=='bike')) throw Error('Expected three bicycle opponents');
    race.freeRide(); race.rivals=rivals;
  }
  if(scenario.trafficSeed) {
    race.freezeEnvironment(Object.freeze({...race.captureStartEnvironment(),trafficSeed:scenario.trafficSeed}));
    if(race.raceTraffic.seed!==scenario.trafficSeed) throw Error('Benchmark traffic mismatch');
  }
  f.stage.focus(); f.cameraRevision++;
  // Keep the timed rAF path on the browser timeline. Readback-only rides use a
  // common epoch so fractional particle emission cannot inherit sub-ms offsets
  // from page startup. The game caps the first integration step before warmup.
  // Starting the team trial may reset the game clock after the last rAF.
  // A stale first timestamp is rejected by the frame loop and cannot advance
  // this draw-driven sequence. Wall intervals still come from the native rAF.
  // A fixed touch prelude has just presented. Start the image sequence
  // one display interval later so the first draw is due on a capped device.
  const origin=capture ? epoch+(navigator.maxTouchPoints>0?1000/60:0) : Math.max(lab.lastTimestamp, performance.now())+1000/60;
  Object.assign(lab,{active:true,gl,timer:gl.getExtension('EXT_disjoint_timer_query_webgl2'),pending:[],rows:[],images:[],
    sequence:0,origin,lastWall:performance.now(),capture,samples:[]});
  const advance=race.advance;
  race.advance=function() {
    this.freeClock = lab.sequence / 60;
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
    for (const [q] of lab.pending) gl.deleteQuery(q);
    lab.pending.length=0;
    const intervals=lab.rows.map(r=>r.interval), gpu=lab.rows.map(r=>r.gpu).filter(Number.isFinite);
    const slowest=intervals.slice().sort((a,b)=>b-a).slice(0,Math.ceil(intervals.length*.01));
    // Include background work that completed after the first playable frame.
    const result={ renderer, workers:lab.workers, canvas:[gl.drawingBufferWidth,gl.drawingBufferHeight], course:race.event.id, sun:Array.from(lab.sun),
      frameCount:intervals.length, fps:1000/mean(intervals), p50:pct(intervals,.5), p95:pct(intervals,.95),p99:pct(intervals,.99),
      meanMs:mean(intervals), low1Fps:1000/mean(slowest), callbackMs:mean(lab.rows.map(r=>r.callbackMs)),
      multi:mean(lab.rows.map(r=>r.multi)), meshSubmissions:mean(lab.rows.map(r=>r.meshSubmissions)), frames:lab.rows,
      gpuMs:gpu.length?mean(gpu):null,gpuSamples:gpu.length,triangles:mean(lab.rows.map(r=>r.triangles)),draws:mean(lab.rows.map(r=>r.calls)),
      glError:gl.getError(),images:lab.images,samples:lab.samples,resources:window.__SIX_FRAME__??null,
      endHeap:performance.memory?.usedJSHeapSize??null };
    resolveRide(result);
  };});
}

const uncapped = process.argv.includes('--uncapped');
const launchArgs = ['--enable-precise-memory-info'];
if (uncapped) launchArgs.push('--disable-frame-rate-limit', '--disable-gpu-vsync');
const {rpc,close}=await openTestBrowser({hardwarePreferred:true,timeoutMs:120000,launchArgs});
const results=[], images={before:[],after:[]};
const imageRuns = {};
const observed={};
// Navigations in the same renderer can charge a later build for reclaiming
// hundreds of MiB from its predecessor. Isolate JS heaps and origin storage
// while keeping the same browser, driver, GPU process and fixed warmup.
const reuseTab = process.argv.includes('--reuse-tab');
async function openRidePage() {
  const {browserContextId}=await rpc('Target.createBrowserContext',{disposeOnDetach:true});
  const {targetId}=await rpc('Target.createTarget',{url:'about:blank',browserContextId});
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
  if (touchImages) await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  await call('Emulation.setDeviceMetricsOverride',touchImages
    ? {width:390,height:669,mobile:true,deviceScaleFactor:3}
    : {width:1280,height:720,mobile:false,deviceScaleFactor:1});
  await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`(${instrument})(${JSON.stringify(campus)},${auditMultiDraw},${disableMultiDraw},${profile},${fixedPrelude ? captureOriginMs : 0})`});
  await rpc('Target.activateTarget',{targetId});
  return {browserContextId, call, evaluate, wait};
}
try {
  const browser=(await rpc('Browser.getVersion')).product;
  const { gpu } = await rpc('SystemInfo.getInfo');
  const host = { os:platform(), release:release(), cpu:cpus()[0]?.model,
    drivers:gpu.devices.map(({deviceString,driverVersion})=>({deviceString,driverVersion})) };
  const order = imagesOnly ? ['before', 'after'] : ['before', 'after', 'after', 'before', 'before', 'after'];
  // Balance run position and driver warmup. Defer PNG readback until all timed runs finish.
  if (process.argv.includes('--reverse')) order.reverse();
  if (gate) order.push(...order.map(v=>v==='before'?'after':'before'));
  let referenceScenario;
  const sequence = imagesOnly ? order : order.concat(['before', 'after']);
  let page;
  for (const [index, version] of sequence.entries()) {
    if (!reuseTab && page) await rpc('Target.disposeBrowserContext',{browserContextId:page.browserContextId});
    if (!reuseTab || !page) page=await openRidePage();
    const {call, evaluate, wait}=page;
    await call('Page.navigate',{url:pathToFileURL(join(directories[version],'index.html')).href+'?comparison='+index});
    await wait('globalThis.renderComparison?.readyAt>0');
    await evaluate(`(()=>{const f=__FORZERO__;Object.assign(f.preferences,{graphicsQuality:${JSON.stringify(qualityPreset)},resolution:${JSON.stringify(resolution)},aa:'fxaa',weather:${JSON.stringify(weather)},
      cameraView:'third',cameraMotion:false,collision:false,traffic:${JSON.stringify(traffic[version])}??f.preferences.traffic,sound:false});f.race.freeRide();})()`);
    if(traffic[version]) assert.equal(await evaluate('__FORZERO__.preferences.traffic'),traffic[version]);
    if (packTexts[version]) {
      await evaluate(`(() => {
        __FORZERO__.openSettings();
        const files = new DataTransfer();
        files.items.add(new File([${JSON.stringify(packTexts[version])}], 'map.json', {type:'application/json'}));
        const input = document.querySelector('#mapPackageFile');
        input.files = files.files;
        input.dispatchEvent(new Event('change'));
      })()`);
      await wait("!document.querySelector('#mapPackageImport').disabled");
      assert.match(await evaluate("document.querySelector('#mapPackageStatus').textContent"), /已安装|installed/i);
      await evaluate('__FORZERO__.closeSettings();__FORZERO__.ui.exitActivity.click()');
    }
    if (scenario.via) {
      if (await evaluate('__FORZERO__.activeCampus') !== scenario.via) {
        await evaluate('__FORZERO__.arriveAtStation();__FORZERO__.ui.travel.click()');
        await wait(`document.querySelector('[data-destination="${scenario.via}"]:not(:disabled)') !== null`);
        await evaluate(`__FORZERO__.ui.travelChoices.querySelector('[data-destination="${scenario.via}"]').click()`);
        await wait(`__FORZERO__.activeCampus==='${scenario.via}' && !__FORZERO__.pendingCampus`);
      }
      await evaluate('renderComparison.arrivedAt=null');
    }
    if (await evaluate('__FORZERO__.activeCampus') !== campus) {
      await evaluate('__FORZERO__.arriveAtStation();__FORZERO__.ui.travel.click()');
      await delay(1200);
      await evaluate(`renderComparison.clicked=performance.now();__FORZERO__.ui.travelChoices.querySelector('[data-destination=${campus}]').click()`);
    }
    await wait('renderComparison.arrivedAt>0');
    const meta=await evaluate('({startupMs:renderComparison.readyAt,travelMs:renderComparison.clicked ? renderComparison.arrivedAt-renderComparison.clicked : null,workers:renderComparison.workers})');
    if (scenario.via) assert.ok(meta.travelMs>0,'Missing timed transfer into Hong Kong');
    if (targetCourse) {
      const active = await evaluate(`(() => {
        const f = __FORZERO__, picker = f.ui.coursePicker;
        picker.value = ${JSON.stringify(targetCourse)};
        picker.dispatchEvent(new Event('change'));
        return { id: f.race.event.id, mapRevision: f.race.event.mapRevision };
      })()`);
      assert.equal(active.id, targetCourse, 'Course not present in both builds');
      if (mapPackages[version]) {
        assert.equal(active.mapRevision, mapPackages[version].mapRevision,
          version + ' build selected a different revision of ' + campus + '. Use a build that activates the requested package.');
      }
    }
    if (campus !== 'shunde2' || targetCourse) {
      const length=await evaluate('__FORZERO__.race.event.length');
      scenario.start=length*.25;
      scenario.metersPerFrame=Math.min(.23,length*.5/420);
      scenario.speed=scenario.metersPerFrame*60;
    }
    if (start != null) {
      assert.ok(start + scenario.metersPerFrame * 419 < await evaluate('__FORZERO__.race.event.length'), 'Capture extends past course end');
      scenario.start = start;
    }
    referenceScenario ??= { ...scenario };
    assert.deepEqual(scenario, referenceScenario, 'Course change altered the benchmark path. Use a shared fixed section.');
    const {vehicle, preset, resolutionMode, aa} = await evaluate(`(() => {
      const {race, preferences:p} = __FORZERO__;
      return {vehicle:race.rider.vehicle, preset:p.graphicsQuality, resolutionMode:p.resolution, aa:p.aa};
    })()`);
    assert.deepEqual([preset, resolutionMode, aa], [qualityPreset, resolution, 'fxaa']);
    assert.equal(vehicle, 'bike');
    await evaluate('window.__FORZERO__.preferences.weather=' + JSON.stringify(weather) + ';window.__FORZERO__.setActiveWeather(' + JSON.stringify(weather) + ')');
    if (!imagesOnly && index < order.length) {
      meta.rideStartHeap=await evaluate('performance.memory?.usedJSHeapSize ?? null');
      const sample = await evaluate('(' + ride.toString() + ')(false,' + riders + ',' + JSON.stringify(scenario) + ')');
      assert.ok(!isSoftwareRenderer(sample.renderer), 'Hardware WebGL required');
      assert.equal(sample.glError, 0);
      assert.equal(sample.frameCount, 360);
      assert.ok(sample.sun.every((v,i)=>Math.abs(v-weatherChoices[weather].sun[i]) < 1e-5), 'Unexpected weather during ride');
      delete sample.images;
      results.push({ version, ...meta, ...sample });
      const { frames, ...summary } = results.at(-1);
      assert.equal(frames.length, 360);
      console.log(version, JSON.stringify(summary));
    } else {
      const visual=await evaluate('('+ride.toString()+')('+JSON.stringify(capture)+','+riders+','+JSON.stringify(scenario)+','+captureOriginMs+')');
      assert.equal(visual.glError,0);
      assert.equal(visual.images.length, visualFrames.length);
      assert.ok(visual.sun.every((v,i)=>Math.abs(v-weatherChoices[weather].sun[i]) < 1e-5), 'Unexpected weather during image capture');
      const { renderer, canvas, course } = visual;
      observed[version]=visual.samples;
      await writeFile(join(output,version+'-frames.json'),JSON.stringify(visual.samples,null,2));
      imageRuns[version] = { renderer, canvas, course };
      images[version]=visual.images;
      for(const [i,png] of visual.images.entries()) await writeFile(join(output,version+'-'+(i+1)+'.png'),Buffer.from(png,'base64'));
    }
  }
  assert.deepEqual(imageRuns.before, imageRuns.after, 'Image captures must match renderer, native canvas and course');
  if (Object.keys(identities).length || process.argv.includes('--observe')) {
    for(const side of ['before','after']) for(const [i,item] of observed[side].entries()) {
      const frame=visualFrames[i],ref=observed.before[i];
      assert.equal(item.frame,frame);
      assert.ok(item.scene && ref.scene,'No observable scene program at '+frame);
      const {scene,...state}=item;
      const {scene:reference,...control}=ref;
      assert.deepEqual(state,control,'Rider or revision mismatch at '+frame);
      assert.deepEqual(scene.viewport,reference.viewport,'Internal render viewport differs');
      assert.ok(scene.viewport[2]>0 && scene.viewport[3]>0);
      for(const key of ['vp','eye','sun']) {
        assert.ok(scene[key].every((v,j)=>Math.abs(v-reference[key][j])<.0002),'Camera or lighting mismatch '+key+' at '+frame);
      }
      assert.ok(Math.abs(scene.time-frame/60)<1e-4,'Clock did not reach GPU at '+frame);
      assert.ok(scene.sun.every((v,j)=>Math.abs(v-weatherChoices[weather].sun[j])<1e-5),'Observed sun mismatch at '+frame);
    }
  }
  const {evaluate}=page;
  const quality=[];
  for(let i=0;i<visualFrames.length;i++) {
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
    quality.push({distanceMeters:scenario.start+scenario.metersPerFrame*visualFrames[i],...score});
  }
  if (results.length) {
    for (const row of results) {
      assert.equal(row.renderer, results[0].renderer);
      assert.deepEqual(row.canvas, results[0].canvas);
      assert.equal(row.course, results[0].course);
    }
  }
  const comparison = results.length ? compareRides(results) : [];
  await writeFile(join(output,'comparison.json'),JSON.stringify({host,browser,traffic,reuseTab,disableMultiDraw,profile,uncapped,captureOriginMs,fixedPrelude,vehicle:'bike',qualityPreset,comparison,bundleSha256,identities,observed,mapPackages,riders,campus,scenario,capture,imageRuns,viewport:touchImages?[390,669]:[1280,720],settings:weather + ', ' + resolution + ', FXAA, third person',results,quality},null,2)+'\n');
  if (gate) {
    console.table(comparison);
    if (!comparison.some(row=>row.metric==='gpuMs')) console.warn('GPU timer unavailable. GPU acceptance pending.');
    assert.deepEqual(comparison.filter(row=>!row.pass), [], 'Ride regression against interleaved control');
  }
  console.log('Image comparison',JSON.stringify(quality));
} finally { await close(); }
