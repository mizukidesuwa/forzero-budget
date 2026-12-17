import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { openTestBrowser } from './browser-runner.mjs';
import { openCampusBuild } from './lib/campus-browser.mjs';
import { isRetiredMapId, mapDefinitions } from '../src/data/maps.js';

// Track requested storage only. Neither browser swap chains, in-flight
// commands, allocator padding nor driver copies are visible to JavaScript.
function instrument() {
  const { HTMLCanvasElement, WebGL2RenderingContext, addEventListener } = globalThis;
  const stats = globalThis.audit = { issues: [], losses: 0, restores: 0, sizes: [], draws: 0,
    live: 0, peak: 0, requested: 0, samples: 0, uploadsAt: [], hidden: [],
    meshBytes:0, peakMeshBytes:0, retainedBeforeUpload:[], solidWrites:0 };
  let bufferBytes = new WeakMap(), vertexBuffer;
  let storage = new WeakMap(), textures = [], slot = 0, rb;
  addEventListener('error', e => stats.issues.push(e.message));
  addEventListener('unhandledrejection', e => stats.issues.push(String(e.reason)));
  addEventListener('webglcontextlost', e => {
    if (e.target.id !== 'world') return;
    stats.losses++;
    storage = new WeakMap();
    bufferBytes = new WeakMap();
    vertexBuffer = null;
    stats.meshBytes = 0;
    textures = [];
    slot = stats.live = stats.samples = 0;
  }, true);
  addEventListener('webglcontextrestored', e => { if (e.target.id === 'world') stats.restores++; }, true);
  for (const key of ['width','height']) {
    const proto = HTMLCanvasElement.prototype, property = Object.getOwnPropertyDescriptor(proto, key);
    Object.defineProperty(proto, key, { ...property, set(value) {
      property.set.call(this, value);
      if (this.id === 'world') stats.sizes.push([this.width, this.height]);
    } });
  }
  function hook(method, observe) {
    const proto = WebGL2RenderingContext.prototype, original = proto[method];
    proto[method] = function(...args) {
      const result = original.apply(this, args);
      if (this.canvas.id === 'world') observe(this, ...args);
      return result;
    };
  }
  const account = (handle, bytes, samples = false) => {
    if (!handle) return;
    const old = storage.get(handle);
    stats.live += bytes - (old?.bytes ?? 0);
    stats.samples += (samples ? bytes : 0) - (old?.samples ?? 0);
    stats.requested += bytes;
    stats.peak = Math.max(stats.peak, stats.live);
    if (bytes) storage.set(handle, { bytes, samples: samples ? bytes : 0 });
    else storage.delete(handle);
  };
  const pixel = (gl, format) => format === gl.R8 ? 1 : format === gl.DEPTH_COMPONENT16 ? 2 : format === gl.RGBA16F ? 8 : 4;
  hook('activeTexture', (gl, n) => { slot = n - gl.TEXTURE0; });
  hook('bindTexture', (gl, target, texture) => { if (target === gl.TEXTURE_2D) textures[slot] = texture; });
  hook('bindRenderbuffer', (_, target, buffer) => { rb = buffer; });
  hook('texImage2D', (gl, ...args) => {
    if (args.length === 9 && args[8] === null) account(textures[slot], args[3]*args[4]*pixel(gl,args[2]));
  });
  hook('renderbufferStorage', (gl, target, format, w, h) => account(rb, w*h*pixel(gl,format)));
  hook('renderbufferStorageMultisample', (gl, target, n, format, w, h) => account(rb, w*h*pixel(gl,format)*n, true));
  for (const type of ['Texture','Renderbuffer']) hook('delete'+type, (_, handle) => account(handle, 0));
  // Large static vertex buffers only. The index binding is VAO-local.
  hook('bindBuffer', (gl,target,buffer)=>{ if(target===gl.ARRAY_BUFFER) vertexBuffer=buffer; });
  function forget(buffer) {
    stats.meshBytes-=bufferBytes.get(buffer)??0;
    bufferBytes.delete(buffer);
  }
  hook('deleteBuffer',(_,buffer)=>forget(buffer));
  hook('bufferData', (gl, target, data, usage) => {
    const size=typeof data==='number'?data:data?.byteLength;
    if (target===gl.ARRAY_BUFFER && vertexBuffer) {
      forget(vertexBuffer);
      if (usage===gl.STATIC_DRAW && size>=1048576) {
        stats.retainedBeforeUpload.push(stats.meshBytes);
        bufferBytes.set(vertexBuffer,size);
        stats.meshBytes+=size;
        stats.peakMeshBytes=Math.max(stats.meshBytes,stats.peakMeshBytes);
      }
    }
    if (usage === gl.STATIC_DRAW && size >= 1048576) stats.uploadsAt.push(stats.live);
  });
  hook('bufferSubData',(gl,target,offset,data)=>{
    if(target===gl.ARRAY_BUFFER && data instanceof Uint8Array && bufferBytes.has(vertexBuffer))stats.solidWrites++;
  });
  hook('drawArrays', (gl, mode, first, count) => {
    if (mode === gl.TRIANGLES && count === 3) stats.draws++;
  });
}

const option = name => process.argv.find(arg => arg.startsWith('--'+name+'='))?.split('=')[1];
const root = resolve(option('build') ?? process.env.FORZERO_BUILD_DIR ?? 'dist-v2');
const rounds = Number(option('rounds') ?? 2);
assert.ok(Number.isSafeInteger(rounds) && rounds > 0);
const baseline = process.argv.includes('--measure-only');
const rideSeconds = Number(option('ride-seconds') ?? 0);
const tablet = process.argv.includes('--tablet');
const london = process.argv.includes('--london');
const resolution = option('resolution') ?? 'native';
assert.ok(['native','auto'].includes(resolution) && Number.isSafeInteger(rideSeconds) && rideSeconds >= 0);
const build = await openCampusBuild('mobile', root);
// Native-resolution SwiftShader readback can exceed the local one-minute RPC limit.
const timeoutMs = Math.max(60000, Number(process.env.FORZERO_BROWSER_RPC_TIMEOUT_MS ?? 60000));
const { rpc, close } = await openTestBrowser({ hardwarePreferred: true, timeoutMs });
const started = Date.now();
let phase = 'startup';
function progress(label) {
  phase = label;
  console.log('[mobile ' + Math.round((Date.now()-started)/1000) + 's]', label);
}
async function runLifecycle() {
  const other = await rpc('Target.createTarget', {url:'about:blank'});
  const {targetId} = await rpc('Target.createTarget', {url:'about:blank'});
  const {sessionId} = await rpc('Target.attachToTarget', {targetId, flatten:true});
  const call = (method, params = {}) => rpc(method, params, sessionId);
  async function evaluate(expression) {
    const {result, exceptionDetails} = await call('Runtime.evaluate', {expression, returnByValue:true, awaitPromise:true});
    if (exceptionDetails) throw Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }
  async function wait(test) {
    const until = Date.now()+30000;
    while (!await evaluate(test)) {
      assert.ok(Date.now()<until, test+' '+JSON.stringify(await evaluate('[globalThis.audit?.issues,globalThis.__FORZERO__?.activeCampus]')));
      await delay(40);
    }
  }
  const frames = n => evaluate(`(async()=>{for(let i=0;i<${n};i++) await new Promise(requestAnimationFrame)})()`);
  const resize = (width,height) => call('Emulation.setDeviceMetricsOverride', { width,height,deviceScaleFactor:3,mobile:true });
  await call('Page.enable');
  await call('Page.addScriptToEvaluateOnNewDocument', {source:'('+instrument.toString()+')()'});
  await call('Emulation.setTouchEmulationEnabled', {enabled:true, maxTouchPoints:5});
  if (rideSeconds && tablet) await call('Emulation.setDeviceMetricsOverride',{width:1194,height:834,deviceScaleFactor:2,mobile:true});
  else await resize(390,london ? 669 : 844);
  await call('Page.navigate', {url:build.url});
  await wait('globalThis.__FORZERO__?.ready');
  if (rideSeconds) {
    progress('Hong Kong departure, free ride');
    await evaluate(`window.f=__FORZERO__; window.gl=f.canvas.getContext('webgl2');
      f.race.freeRide();Object.assign(f.preferences,{aa:'auto',resolution:'${resolution}',graphicsQuality:'standard',resumeRide:true});
      window.originTime=performance.timeOrigin; window.startMap=f.activeCampus;
      window.presented=[]; const flush=gl.flush.bind(gl);
      gl.flush=()=>{flush(); if(f.activeCampus===window.destination)presented.push(performance.now());};void 0`);
    assert.equal(await evaluate('startMap'),'tai-tam-tuk');
    await delay(9500);
    const hongKong = await evaluate('({status:f.ui.settingsStatus.textContent,samples:audit.samples,live:audit.live})');
    if (process.argv.includes('--interrupt')) {
      assert.ok(!baseline && london);
      for(const mode of ['partial','cancel','loss']) {
        await evaluate(`window.prior=f.race.rider;window.oldBytes=audit.meshBytes;window.startWrites=audit.solidWrites;
          f.arriveAtStation(); f.ui.travel.click();
          f.ui.travelChoices.querySelector('[data-destination="bloomsbury"]').click();void 0`);
        const checkpoint=await evaluate(`(async()=>{
          while(f.pendingCampus) {
            await new Promise(requestAnimationFrame);
            const phase=localStorage.getItem('forzero-install:mobile-6:forzero-ride-diagnostics-6');
            if('${mode}'==='partial'){
              if(audit.solidWrites<=startWrites || !phase?.endsWith('→ bloomsbury build'))continue;
            }else if(!phase?.endsWith('→ bloomsbury buildings'))continue;
            const at=f.activeCampus;
            if('${mode}'==='loss'){
              window.lose=gl.getExtension('WEBGL_lose_context');
              lose.loseContext();
            }
            f.pendingCampus=null;
            return at;
          }
        })()`);
        assert.equal(checkpoint,'tai-tam-tuk');
        if(mode==='loss'){
          await wait('!f.ready && audit.losses===1');
          await evaluate('lose.restoreContext()');
          await wait('f.ready && audit.restores===1');
        }
        await frames(8);
        assert.ok(await evaluate(`f.activeCampus===startMap&&f.race.rider===prior&&!f.pendingCampus&&
          oldBytes===audit.meshBytes&&oldBytes>0&&!gl.getError()`),mode);
      }
      await evaluate(`f.arriveAtStation();f.ui.travel.click();
        f.ui.travelChoices.querySelector('[data-destination="bloomsbury"]').click()`);
      await wait("f.activeCampus==='bloomsbury'&&!f.pendingCampus&&__SIX_FRAME__.gridBytes===0");
      await frames(8);
      assert.ok(await evaluate('audit.losses===1&&audit.restores===1&&!audit.issues.length&&!gl.getError()'));
      console.log('Cancelled between layers, restored after deliberate loss and retried');
      return;
    }
    const partial=process.argv.includes('--fail-page');
    if (partial || process.argv.includes('--fail-upload')) {
      assert.ok(!baseline && london,'Test rollback with --london and a current build');
      const rollback=await evaluate(`(async()=>{
        const method='${partial?'bufferSubData':'bufferData'}';
        const original=gl[method], prior=f.race.rider, before=audit.meshBytes, writes=audit.solidWrites;
        let failed=false;
        gl[method]=function(target,data,...args){
          const inject=method==='bufferSubData'
            ? target===gl.ARRAY_BUFFER && args[0] instanceof Uint8Array && audit.solidWrites-writes>=2
            : (typeof data==='number'?data:data?.byteLength)>=1048576;
          if(!failed && f.activeCampus==='bloomsbury' && inject) {
            failed=true;
            throw Error('Injected destination upload failure');
          }
          return original.call(this,target,data,...args);
        };
        try {
          f.arriveAtStation();f.ui.travel.click();
          f.ui.travelChoices.querySelector('[data-destination="bloomsbury"]').click();
          while(!failed || f.pendingCampus)await new Promise(requestAnimationFrame);
          const draws=audit.draws;
          while(audit.draws===draws)await new Promise(requestAnimationFrame);
          const pixel=new Uint8Array(4);
          gl.readPixels(gl.drawingBufferWidth>>1,gl.drawingBufferHeight>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
          return {map:f.activeCampus,phase:f.race.phase,before,after:audit.meshBytes,
            rider:prior===f.race.rider,visible:pixel.slice(0,3).some(x=>x>0&&x<255),error:gl.getError()};
        }finally{delete gl[method];}
      })()`);
      assert.equal(rollback.map,'tai-tam-tuk');
      assert.equal(rollback.phase,'free');
      assert.equal(rollback.error,0);
      assert.ok(rollback.rider && rollback.visible && rollback.before>0 && rollback.before===rollback.after, JSON.stringify(rollback));
      console.log('Recovered original scene after failed destination upload',rollback);
    }
    const allMaps=process.argv.includes('--all-maps');
    const route=[london?'bloomsbury':'yuehai'];
    if (allMaps) {
      const others=mapDefinitions().filter(map=>!map.packageMap && !isRetiredMapId(map.id) && map.id!==route[0]);
      route.push(...others.map(map=>map.id),'tai-tam-tuk');
    }
    for (const id of route) {
      progress(id);
      await evaluate(`f.arriveAtStation();f.ui.travel.click();audit.uploadsAt=[];audit.retainedBeforeUpload=[];
        audit.peakMeshBytes=audit.meshBytes;presented.length=0;window.destination='${id}';
        f.ui.travelChoices.querySelector('[data-destination="${id}"]').click()`);
      await wait("f.activeCampus===destination&&!f.pendingCampus&&presented.length>1");
      if (!baseline && london && id==='bloomsbury') {
        // Check now, before longer rides rotate the eight most recent events.
        const log=await evaluate("localStorage.getItem('forzero-install:mobile-6:forzero-ride-diagnostics-6')");
        assert.match(log,/→ bloomsbury first-draw\n.*submitted bloomsbury/);
      }
      const startTravel=await evaluate('f.race.rider.travel');
      const point=await evaluate(`(()=>{const r=f.stage.querySelector('.touch-stick').getBoundingClientRect();
        return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
      const finger=(type,touchPoints=[])=>call('Input.dispatchTouchEvent',{type,touchPoints});
      const move=async()=>{
        await finger('touchStart',[point]);
        await finger('touchMove',[{...point,y:point.y-60}]);
      };
      await move();
      await delay(rideSeconds*500);
      await finger('touchEnd');
      // Exercise the same callout and button. This does not assert why a device paused.
      await evaluate('f.ui.pause.click()');
      await wait('f.race.paused && f.ui.callAction.getBoundingClientRect().width>0');
      const pause=await evaluate('f.ui.callAction.textContent');
      await evaluate('f.ui.callAction.click()');
      await wait('!f.race.paused');
      const resumed=await evaluate('presented.length');
      await move();
      await delay(rideSeconds*500);
      await finger('touchEnd');
      const session=await evaluate(`({renderer:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),
        status:f.ui.settingsStatus.textContent,phase:f.race.phase,travel:f.race.rider.travel-${startTravel},origin:performance.timeOrigin===originTime,
        map:f.activeCampus,error:gl.getError(),dims:[gl.drawingBufferWidth,gl.drawingBufferHeight],
        native:[f.stage.clientWidth*devicePixelRatio,f.stage.clientHeight*devicePixelRatio],audit,presented})`);
      const {presented,audit}=session;
      const gaps=presented.slice(1).map((v,i)=>v-presented[i]);
      const longestMs=gaps.reduce((max,ms)=>Math.max(max,ms),0);
      const output=resolve(root,'ride-'+(tablet?'tablet':'phone')+'-'+resolution+(allMaps||london?'-'+id:''));
      await writeFile(output+'.json',JSON.stringify({hongKong,rideSeconds,pause,resumed,longestMs,...session}));
      await writeFile(output+'.png',Buffer.from((await call('Page.captureScreenshot')).data,'base64'));
      console.log({id,longestMs,status:session.status,travel:session.travel,pause,draws:presented.length,
        retained:audit.retainedBeforeUpload[0],peakMeshBytes:audit.peakMeshBytes,
        live:audit.live,peak:audit.peak,samples:audit.samples,output});
      assert.ok(session.origin && session.map===id && session.phase==='free' && session.travel>2);
      assert.ok(presented.length>resumed+2 && audit.uploadsAt.length && !audit.losses && !session.error);
      assert.deepEqual(audit.issues,[]);
      if(resolution==='native') assert.deepEqual(session.dims,session.native);
      if(!baseline){
        if (resolution==='native') assert.equal(audit.samples,0);
        assert.equal(audit.retainedBeforeUpload[0],0,'Large old vertex buffers overlapped destination upload');
        assert.ok(audit.sizes.some(([w,h])=>w===1 && h===1),'Touch surface not retired');
        assert.equal(hongKong.samples,0);
        assert.ok(audit.uploadsAt.every(n=>n===0));
      }
    }
    return;
  }
  await evaluate(`window.f=__FORZERO__; window.gl=f.canvas.getContext('webgl2');
    f.race.freeRide();Object.assign(f.preferences,{aa:'msaa',resolution:'native',weather:'rain'});void 0`);
  const renderer = await evaluate("gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)");
  console.log(renderer);
  async function sample() {
    const row = await evaluate(`(async()=>{
      const before=audit.draws;
      // A capped renderer can skip rAFs. Read the non-preserved framebuffer
      // on the fourth submitted frame, before the browser composites it.
      let draws=before;
      for(let i=0;i<4;) {
        await new Promise(requestAnimationFrame);
        if(audit.draws>draws){draws=audit.draws;i++;}
      }
      const p=new Uint8Array(4), w=gl.drawingBufferWidth, h=gl.drawingBufferHeight;
      gl.readPixels(w>>1,h>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);
      return {id:f.activeCampus,w,h,live:audit.live,samples:audit.samples,draws:audit.draws-before,
        pixel:[...p],error:gl.getError(),origin:performance.timeOrigin,issues:audit.issues};
    })()`);
    assert.equal(row.error,0);
    assert.deepEqual(row.issues,[]);
    assert.ok(row.draws>0 && row.pixel.slice(0,3).some(v=>v>0 && v<255), JSON.stringify(row));
    return row;
  }
  const portrait = await sample();
  if (!baseline) {
    await evaluate('window.originalRider=f.race.rider;window.meshBytes=audit.meshBytes');
    for (const quality of ['standard','clear','economy','ultra','standard']) {
      await evaluate(`f.preferences.graphicsQuality='${quality}'`);
      await sample();
      const {grid,volume,same}=await evaluate(`({grid:__SIX_FRAME__.gridBytes,volume:__SIX_FRAME__.volumeBytes,
        same:originalRider===f.race.rider && meshBytes===audit.meshBytes})`);
      const high=quality==='clear'||quality==='ultra';
      assert.ok(same);
      assert.equal(grid>0,high,quality+' grid');
      assert.equal(volume>0,high,quality+' volume');
    }
  }
  await evaluate('audit.sizes=[];audit.requested=0');
  await resize(844,390);
  const landscape = await sample();
  const firstTurn = await evaluate('({sizes:audit.sizes,requested:audit.requested})');
  const maxArea = Math.max(portrait.w*portrait.h,landscape.w*landscape.h);
  if (!baseline) assert.ok(firstTurn.sizes.every(([w,h])=>w*h<=maxArea), JSON.stringify(firstTurn));
  assert.ok(landscape.w>landscape.h && portrait.h>portrait.w);
  await evaluate("f.preferences.aa='fxaa'");
  const fxaa = await sample();
  if (!baseline) assert.equal(fxaa.samples,0);
  console.log({portrait,landscape,firstTurn,fxaa});
  if (!baseline) {
    // A driver may refuse just the multisample attachments. Keep presenting
    // the resolved scene, then recover MSAA on the next explicit change.
    await evaluate("gl.createRenderbuffer=()=>null;f.preferences.aa='msaa'");
    assert.equal((await sample()).samples,0);
    await evaluate("delete gl.createRenderbuffer;f.preferences.aa='off'");
    const off=await sample();
    assert.ok(off.live<fxaa.live);
    await evaluate("f.preferences.aa='msaa'");
    assert.equal((await sample()).samples,landscape.samples);
  }
  async function forceRecovery(i) {
    progress('WebGL recovery ' + i);
    if (i===3) await evaluate('f.ui.startTrial.click()');
    const identity=await evaluate(`window.sameRider=f.race.rider;window.sameRace=f.race;window.eventBefore=f.race.event;
      window.lose=gl.getExtension('WEBGL_lose_context'); lose.loseContext();f.activeCampus`);
    await wait('!f.ready && audit.losses==='+i);
    await resize(...(i%2?[390,844]:[844,390]));
    if (i===2) await evaluate("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}))");
    await evaluate('lose.restoreContext()');
    if (i===2) {
      await wait('audit.restores===2');
      await frames(3);
      assert.ok(await evaluate('!f.ready'),'Restoring while the page is suspended');
      await evaluate("dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}))");
    }
    await wait('f.ready && audit.restores==='+i);
    const restored=await sample();
    assert.equal(restored.origin,portrait.origin);
    assert.equal(restored.id,identity);
    assert.ok(await evaluate('sameRider===f.race.rider && sameRace===f.race && f.race.event===eventBefore'));
    if (i===3) assert.ok(await evaluate("f.race.paused && ['race','count'].includes(f.race.phase)"));
  }
  const travels=[];
  const choices = await evaluate(`(()=>{
    f.arriveAtStation();f.ui.travel.click();
    const ids = Array.from(f.ui.travelChoices.querySelectorAll('[data-destination]'),node=>node.dataset.destination);
    f.ui.travelClose.click();
    return ids;
  })()`);
  if (!baseline) {
    const official = mapDefinitions().filter(map=>!map.packageMap && !isRetiredMapId(map.id)).map(map=>map.id);
    assert.equal(portrait.id,'tai-tam-tuk');
    assert.deepEqual([...choices].sort(),official.sort(),'All current destinations must be reachable');
  }
  const maps = [...choices,portrait.id];
  for(let i=0;i<rounds*maps.length;i++) {
    const id=maps[i%maps.length];
    const step = (i+1) + '/' + (rounds*maps.length) + ' ' + id;
    progress(step + ' travel');
    const weather = baseline ? ['day','rain','sunset','night'] : ['day','rain','sunset','night','cycle'];
    await evaluate(`f.preferences.weather=${JSON.stringify(weather[i%weather.length])};
      f.preferences.resolution=${i%3===0?"'native'":"'auto'"};
      f.preferences.aa=${i%3===0?"'msaa'":"'fxaa'"};
      f.arriveAtStation(); f.ui.travel.click();audit.uploadsAt=[];
      f.ui.travelChoices.querySelector('[data-destination="${id}"]').click()`);
    await resize(...(i%2?[844,390]:[390,844]));
    await wait(`f.activeCampus==='${id}'&&!f.pendingCampus`);
    progress(step + ' readback');
    const row=await sample();
    const uploads=await evaluate('audit.uploadsAt');
    assert.ok(uploads.length);
    row.uploadPeak=Math.max(...uploads);
    if (!baseline) assert.equal(row.uploadPeak,0,'screen buffers overlap destination upload');
    if (i%2===0) {
      progress(step + ' map');
      await evaluate("document.querySelector('#phoneToggle').click();document.querySelector('[data-app=map]').click()");
      await wait('!f.ui.mapScreen.hidden');
      await resize(844,390);
      await frames(3);
      await evaluate("document.querySelector('#mapIn').click();f.ui.mapReturn.click();document.querySelector('#phoneClose').click()");
      await wait('f.ui.mapScreen.hidden');
      if (!baseline) assert.equal(await evaluate('f.ui.bigMap.width*f.ui.bigMap.height'),1);
    }
    progress(step + ' suspend');
    await rpc('Target.activateTarget',other);
    await wait('document.hidden');
    await evaluate('audit.hidden.push(audit.live)');
    await call('Page.setWebLifecycleState',{state:'frozen'});
    await call('Page.setWebLifecycleState',{state:'active'});
    await call('Page.bringToFront');
    await wait('!document.hidden');
    progress(step + ' resume');
    assert.equal((await sample()).origin,portrait.origin);
    if (!baseline && i===0) await forceRecovery(1);
    if (!baseline && i===2) await forceRecovery(2);
    travels.push(row);
  }
  if (!baseline) await forceRecovery(3);
  const audit=await evaluate('audit');
  assert.deepEqual(audit.issues,[]);
  if (!baseline) {
    assert.ok(audit.hidden.length>=travels.length && audit.hidden.every(n=>!n), JSON.stringify(audit.hidden));
    assert.equal(audit.losses,3);
  }
  await writeFile(resolve(root,'mobile-lifecycle.json'),JSON.stringify({renderer,portrait,landscape,firstTurn,fxaa,travels,audit},null,2));
  console.log('Trips',travels.length,'peak live target bytes',audit.peak,'hidden bytes',audit.hidden,'restores',audit.restores);
}
try {
  await runLifecycle();
} catch (error) {
  console.error('Mobile lifecycle failed during',phase,'(RPC limit '+timeoutMs+'ms)');
  throw error;
} finally {
  await close();
  build.close();
}
