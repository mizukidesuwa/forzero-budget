import { auditMultiDraw } from './lib/draw-audit.mjs';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { openTestBrowser } from './browser-runner.mjs';
import { PERFORMANCE_BUDGET, assertPerformanceReport, isSoftwareRenderer } from './lib/performance-budget.mjs';
import { mapDefinitions } from '../src/data/maps.js';

const args = process.argv.slice(2);
const requireHardware = args.includes('--hardware');
assert.ok(!requireHardware || !args.includes('--software'), 'Choose either hardware or software');
const baselineArg = args.find(arg => arg.startsWith('--baseline='));
const baselineDir = baselineArg?.slice('--baseline='.length) ?? (args.includes('--baseline') ? process.env.FORZERO_BASELINE_DIR : null);
if ((baselineArg || args.includes('--baseline')) && !baselineDir) throw Error('Provide a directory with --baseline=<directory> or FORZERO_BASELINE_DIR');
const baselineCurrentMaps = args.includes('--baseline-current-maps');
assert.ok(!baselineCurrentMaps || baselineDir, '--baseline-current-maps requires --baseline');
const diagnostic=args.includes('--six');
const currentVersion = diagnostic ? '6.0-dev' : JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
if(diagnostic) assert.ok(process.env.FORZERO_RELEASE_DIR && existsSync(join(process.env.FORZERO_RELEASE_DIR,'identity.json')), 'Set FORZERO_RELEASE_DIR to a development build');
const editions = [
  ...(baselineDir ? [['historical baseline', join(baselineDir, 'index.html')]] : []),
  [currentVersion, join(process.env.FORZERO_RELEASE_DIR ?? 'dist-v2/desktop', 'index.html')],
];
for (const [version, file] of editions) assert.ok(existsSync(file), `${version}: missing browser build at ${resolve(file)}`);
if (process.env.FORZERO_PERF_ORDER === 'reverse') editions.reverse();
const output = [];
const execFileAsync = promisify(execFile);
const gpuMemory = args.includes('--gpu-memory');
const retainedHeap = args.includes('--retained-heap');
assert.ok(!gpuMemory || process.platform === 'win32', '--gpu-memory uses Windows GPU Process Memory counters');
const measureMemory = gpuMemory || args.includes('--memory');
const followRoute = args.includes('--route');
const measureTravelInput = args.includes('--travel-input');
const cyclesArg = args.find(arg => arg.startsWith('--cycles='));
const cycles = cyclesArg ? Number(cyclesArg.slice('--cycles='.length)) : args.includes('--repeat-maps') ? 4 : 1;
assert.ok(Number.isSafeInteger(cycles) && cycles > 0, '--cycles requires a positive integer');

async function sampleProcessMemory(ids) {
  if (process.platform !== 'win32') {
    const { stdout } = await execFileAsync('ps', ['-o', 'rss=', '-p', ids.join(',')], { timeout: 5000 });
    return { bytes: stdout.trim().split(/\s+/).reduce((total, rss) => total + Number(rss) * 1024, 0) };
  }
  const workingSet = `Get-Process | Where-Object { $_.Id -in @(${ids.join(',')}) } | Measure-Object -Property WorkingSet64 -Sum | Select-Object -ExpandProperty Sum`;
  const command = gpuMemory ? `
    $wanted = @(${ids.join(',')})
    $bytes = ${workingSet}
    $gpu = @(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory -ErrorAction Stop |
      Where-Object { $_.Name -match '^pid_(\\d+)_' -and [int]$Matches[1] -in $wanted })
    [pscustomobject]@{ bytes=$bytes; adaptersAndProcesses=$gpu.Count;
      dedicated=($gpu | Measure-Object DedicatedUsage -Sum).Sum;
      shared=($gpu | Measure-Object SharedUsage -Sum).Sum;
      committed=($gpu | Measure-Object TotalCommitted -Sum).Sum } | ConvertTo-Json -Compress
  ` : workingSet;
  const options = ['-NoProfile', '-NonInteractive', '-Command', command];
  let result;
  try {
    result = await execFileAsync('pwsh', options, { timeout: 5000 });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    result = await execFileAsync('powershell', options, { timeout: 5000 });
  }
  return gpuMemory ? JSON.parse(result.stdout) : { bytes: Number(result.stdout.trim()) };
}

for (const [version, file] of editions) {
  const editionStarted = performance.now();
  const { rpc, close } = await openTestBrowser({
    hardwarePreferred: !args.includes('--software'),
    launchArgs: ['--window-size=1280,720', '--enable-precise-memory-info'],
    timeoutMs: 120_000,
  });
  let stopMemory = false;
  const memorySamples = [];
  const memoryMonitor = measureMemory ? (async () => {
    while (!stopMemory) {
      try {
        const { processInfo } = await rpc('SystemInfo.getProcessInfo');
        const ids = processInfo.map(info => info.id).filter(Number.isSafeInteger);
        if (ids.length) {
          const sample = await sampleProcessMemory(ids);
          if (Number.isFinite(sample.bytes) && sample.bytes > 0) memorySamples.push({ at: performance.now(), ...sample, processes: ids.length });
        }
      } catch (error) {
        console.log('Memory sampling warning:', error.message);
      }
      if (!stopMemory) await delay(250);
    }
  })() : null;
  try {
    const { product: browserVersion } = await rpc('Browser.getVersion');
    const { targetId } = await rpc('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await rpc('Target.attachToTarget', { targetId, flatten: true });
    await rpc('Runtime.enable', {}, sessionId);
    await rpc('Page.enable', {}, sessionId);
    await rpc('Performance.enable', {}, sessionId);
    const metrics = async () => Object.fromEntries((await rpc('Performance.getMetrics', {}, sessionId)).metrics.map(item => [item.name, item.value]));
    await rpc('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false }, sessionId);
    await rpc('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.gpuAudit={created:0,deleted:0,buffers:0,draws:0,triangles:0,meshSubmissions:0,textures:0,vertexArrays:0};
      if (${diagnostic}) {
        // Buffer allocations requested through WebGL. Do not equate these
        // payloads with resident driver pages or browser process counters.
        const sizes=new WeakMap(), proto=WebGL2RenderingContext.prototype;
        const upload=proto.bufferData, remove=proto.deleteBuffer;
        Object.assign(gpuAudit,{bufferBytes:0,bufferPeak:0,uploaded:0});
        proto.bufferData=function(target,source,usage,...range) {
          const result=upload.call(this,target,source,usage,...range);
          if(target===this.ARRAY_BUFFER || target===this.ELEMENT_ARRAY_BUFFER) {
            const handle=this.getParameter(target===this.ARRAY_BUFFER ? this.ARRAY_BUFFER_BINDING : this.ELEMENT_ARRAY_BUFFER_BINDING);
            if(handle) {
              const bytes=this.getBufferParameter(target,this.BUFFER_SIZE);
              gpuAudit.bufferBytes+=bytes-(sizes.get(handle)??0);
              gpuAudit.uploaded+=bytes;
              gpuAudit.bufferPeak=Math.max(gpuAudit.bufferPeak,gpuAudit.bufferBytes);
              sizes.set(handle,bytes);
            }
          }
          return result;
        };
        proto.deleteBuffer=function(buffer) {
          gpuAudit.bufferBytes-=sizes.get(buffer)??0;
          sizes.delete(buffer);
          return remove.call(this,buffer);
        };
      }
      // Count live GL handles, ignoring null and repeated deletion. Never keep objects alive through the probe.
      for (const [type, metric] of [['Buffer','buffers'],['Texture','textures'],['VertexArray','vertexArrays']]) {
        const live=new WeakSet(), proto=WebGL2RenderingContext.prototype;
        const create=proto['create'+type], dispose=proto['delete'+type];
        proto['create'+type]=function(){
          const item=create.call(this);
          if (item) {
            live.add(item);
            gpuAudit[metric]++;
            if (type==='Buffer') gpuAudit.created++;
          }
          return item;
        };
        proto['delete'+type]=function(item){
          if (live.delete(item)) {
            gpuAudit[metric]--;
            if (type==='Buffer') gpuAudit.deleted++;
          }
          return dispose.call(this,item);
        };
      }
      if (${measureMemory}) {
        globalThis.sampleTravelHeap = () => {
          const span = globalThis.travelHeap, used = performance.memory?.usedJSHeapSize;
          if (span === null || used == null) return;
          span.peak = Math.max(span.peak, used);
          span.samples++;
        };
        globalThis.travelHeap = null;
        const bufferData = WebGL2RenderingContext.prototype.bufferData;
        WebGL2RenderingContext.prototype.bufferData = function(...args) {
          if (globalThis.travelHeap && (args[1]?.byteLength ?? 0) >= 1024 * 1024) globalThis.sampleTravelHeap();
          return bufferData.apply(this, args);
        };
      }
      (${auditMultiDraw})((gl,ranges,triangles)=>{
        gpuAudit.draws++;
        gpuAudit.triangles+=triangles;
        gpuAudit.meshSubmissions+=ranges;
      });
      for(const [method,countIndex,instancesIndex] of [
        ['drawElements',1,0],['drawArrays',2,0],['drawElementsInstanced',1,4],['drawArraysInstanced',2,3]
      ]) {
        const original=WebGL2RenderingContext.prototype[method];
        WebGL2RenderingContext.prototype[method]=function(...args){
          const count=args[countIndex], instances=instancesIndex?args[instancesIndex]:1;
          gpuAudit.draws++;
          if(method.startsWith('drawElements'))gpuAudit.meshSubmissions+=instances;
          if(args[0]===this.TRIANGLES)gpuAudit.triangles+=instances*count/3;
          else if(args[0]===this.TRIANGLE_STRIP)gpuAudit.triangles+=instances*Math.max(0,count-2);
          return original.apply(this,args);
        };
      }` }, sessionId);
    const evalPage = async expression => {
      const result = await rpc('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    };
    const started = performance.now();
    const nav = await rpc('Page.navigate', { url: pathToFileURL(resolve(file)).href }, sessionId);
    assert.ok(!nav.errorText, nav.errorText);
    const deadline = Date.now() + 60_000;
    while (!await evalPage("globalThis.__FORZERO__?globalThis.__FORZERO__.ready===true:(typeof ready!=='undefined'&&ready)")) {
      if (Date.now() > deadline) throw Error(version + ': initialization timeout');
      await delay(100);
    }
    const coldMs = performance.now() - started;
    const renderer = await evalPage(`(()=>{const c=globalThis.__FORZERO__?globalThis.__FORZERO__.canvas:canvas;const g=c.getContext('webgl2'), e=g.getExtension('WEBGL_debug_renderer_info');return e?g.getParameter(e.UNMASKED_RENDERER_WEBGL):g.getParameter(g.RENDERER)})()`);
    console.log(version, 'renderer:', renderer);
    if (requireHardware) assert.ok(renderer && !isSoftwareRenderer(renderer), 'Hardware renderer required');
    if (baselineDir && isSoftwareRenderer(renderer)) throw Error('Browser selected software rendering; historical hardware GPU comparison requires a hardware renderer');
    await evalPage("(()=>{const f=globalThis.__FORZERO__;if(f){f.preferences.aa='fxaa';f.preferences.resolution='fast';f.preferences.weather='day';f.setActiveWeather('day');f.race.freeRide()}else{preferences.aa='fxaa';preferences.resolution='fast';setActiveWeather('day');race.freeRide()}})()");
    const scenes = [];
    const campuses = version === currentVersion || baselineCurrentMaps
      ? mapDefinitions().map(map => map.id) : ['szu', 'ucl', 'shunde'];
    // Desktop and offline builds register this official map in the browser
    // entry point. Historical control builds only have the original stops.
    if (!baselineDir || diagnostic && baselineCurrentMaps) campuses.unshift('tai-tam-tuk');
    const first = campuses[0];
    if (await evalPage('globalThis.__FORZERO__?.activeCampus') !== first && (version === currentVersion || baselineCurrentMaps)) {
      await evalPage(`(async()=>{
        const f=__FORZERO__;f.arriveAtStation();f.ui.travel.click();
        f.ui.travelChoices.querySelector('[data-destination="${first}"]').click();
        const start=performance.now();
        while(f.activeCampus!=='${first}' || f.pendingCampus) {
          if(performance.now()-start>20000)throw Error('Initial map timeout');
          await new Promise(requestAnimationFrame);
        }
      })()`);
    }
    const campusSequence = Array.from({ length: cycles }, () => campuses).flat();
    for (const [index, campus] of campusSequence.entries()) {
      const sampleStart=performance.now()-editionStarted;
      if (diagnostic) await evalPage('gpuAudit.bufferPeak=gpuAudit.bufferBytes');
      let switchMs = 0, switchToControlMs = null;
      let switchWork = null, switchHeap = null;
      if (index !== 0) {
        const beforeMetrics = await metrics();
        const travel = await evalPage(`(async()=>{
          const f=globalThis.__FORZERO__, travelUi=f?f.ui:ui;
          (f?f.arriveAtStation:arriveAtStation)();travelUi.travel.click();
          const start=performance.now();
          const before=performance.memory?.usedJSHeapSize;
          if (${measureMemory} && before != null) globalThis.travelHeap={before,peak:before,samples:1};
          travelUi.travelChoices.querySelector('[data-destination="${campus}"]').click();
          while((f?f.activeCampus:activeCampus)!=='${campus}'||(f?f.pendingCampus:pendingCampus)){
            if(performance.now()-start>20000)throw Error('Map switch timeout: ${campus}');
            await new Promise(resolve=>requestAnimationFrame(resolve));
            globalThis.sampleTravelHeap?.();
          }
          globalThis.sampleTravelHeap?.();
          const heap=globalThis.travelHeap;
          if (heap) heap.after=performance.memory.usedJSHeapSize;
          globalThis.travelHeap=null;
          const rider = (f?f.race:race).rider;
          return {start,ms:performance.now()-start,heap:heap??null,throttle:rider.throttle};
        })()`);
        switchMs = travel.ms;
        switchHeap = travel.heap;
        const afterMetrics = await metrics();
        switchWork = Object.fromEntries(['TaskDuration', 'ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration']
          .map(name => [name, 1000 * ((afterMetrics[name] ?? 0) - (beforeMetrics[name] ?? 0))]));
        if (measureTravelInput) {
          const key = { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 };
          await rpc('Input.dispatchKeyEvent', { ...key, type: 'keyDown' }, sessionId);
          try {
            switchToControlMs = await evalPage(`(async()=>{
              const r=globalThis.__FORZERO__?.race ?? race;
              while (r.rider.throttle <= ${travel.throttle}) {
                if (performance.now()-${travel.start}>20000) throw Error('No throttle response after traveling to ${campus}');
                await new Promise(resolve=>requestAnimationFrame(resolve));
              }
              return performance.now()-${travel.start};
            })()`);
          } finally {
            await rpc('Input.dispatchKeyEvent', { ...key, type: 'keyUp' }, sessionId);
          }
        }
      }
      const sample = await evalPage(`(async()=>{
        const f=globalThis.__FORZERO__, c=f?f.canvas:canvas, r=f?f.race:race, cf=f?f.courseFrame:courseFrame, cg=f?f.courseGround:courseGround;
        const gl=c.getContext('webgl2'), frame=()=>new Promise(res=>requestAnimationFrame(()=>{gl.finish();res(performance.now())}));
        // The first throttle tick can still have zero cadence. Exercise the shared
        // pose stream before counting owners, independent of key release timing.
        const pedalWarmup = ${index === 0} && r.rider.vehicle === 'bike';
        const phase = r.rider.pedalPhase ?? 0;
        for(let i=0;i<30;i++) {
          if (pedalWarmup && (i===2 || i===4)) {
            r.rider.pedalPhase = i===2 ? phase+.25 : phase;
            if (f) f.cameraRevision++; else cameraRevision++;
          }
          await frame();
        }
        let last=await frame(),peak=performance.memory?.usedJSHeapSize??null,low=peak;
        const before={...gpuAudit},times=[],heapSamples=[];
        for(let i=0;i<300;i++){
          if(${followRoute}) {
            const framePos=cf(r.event.path, r.event.length * i / 300);
            Object.assign(r.rider,{position:cg(r.event,framePos.p),heading:Math.atan2(framePos.f[2],framePos.f[0]),speed:0});
            r.moved=true;if(f){f.cameraRevision++;}else{cameraRevision++;}
          }
          const now=await frame();times.push(now-last);last=now;
          if(peak!==null){
            const used=performance.memory.usedJSHeapSize;
            heapSamples.push(used);
            peak=Math.max(peak,used);
            low=Math.min(low,used);
          }
        }
        const sorted=times.slice().sort((a,b)=>a-b);
        heapSamples.sort((a,b)=>a-b);
        const mean=xs=>xs.reduce((sum,value)=>sum+value,0)/xs.length;
        const delta=Object.fromEntries(Object.keys(before).map(k=>[k,gpuAudit[k]-before[k]]));
        return {pedalWarmup,intervals:times,meanMs:mean(times),fps:1000/mean(times),low1Fps:1000/mean(sorted.slice(-3)),
          p95:sorted[284],p99:sorted[296],median:sorted[149],drawCallsPerFrame:delta.draws/times.length,
          trianglesPerFrame:delta.triangles/times.length,meshSubmissions:delta.meshSubmissions/times.length,
          buffersCreated:delta.created,buffersDeleted:delta.deleted,buffersLive:gpuAudit.buffers,
          texturesLive:gpuAudit.textures,vertexArraysLive:gpuAudit.vertexArrays,
          sampledJsHeapPeak:peak,sampledJsHeapLow:low,
          sampledJsHeapMedian:heapSamples.length ? (heapSamples[149]+heapSamples[150])/2 : null,
          glError:gl.getError(),canvas:[c.width,c.height]};
      })()`);
      if (retainedHeap) {
        // Separate diagnostic run. Forced collection can change later switch peaks.
        await rpc('HeapProfiler.collectGarbage', {}, sessionId);
        sample.retainedHeap = await rpc('Runtime.getHeapUsage', {}, sessionId);
      }
      if(diagnostic) {
        sample.diagnostic=await evalPage(`({actual:window.__SIX_FRAME__??null,bufferBytes:gpuAudit.bufferBytes,
          peakBytes:gpuAudit.bufferPeak,uploaded:gpuAudit.uploaded,revision:__FORZERO__.race.worldQuery.mapRevision})`);
        sample.diagnostic.start=sampleStart;
        sample.diagnostic.end=performance.now()-editionStarted;
      }
      scenes.push({ campus, cycle: Math.floor(index / campuses.length) + 1, switchMs, switchToControlMs, switchWork, switchHeap, ...sample });
      const { intervals, ...summary } = scenes.at(-1);
      assert.equal(intervals.length, 300);
      console.log(version, campus, JSON.stringify(summary));
    }
    stopMemory = true;
    await memoryMonitor;
    const sampledProcessPeak = memorySamples.length ? Math.max(...memorySamples.map(sample => sample.bytes)) : null;
    if (measureMemory && sampledProcessPeak === null) throw Error('No browser process memory samples obtained');
    if (gpuMemory) assert.ok(memorySamples.some(sample => sample.adaptersAndProcesses > 0 && sample.committed > 0),
      'No Windows GPU process memory counters for the test browser');
    output.push({
      version, browserVersion, renderer, coldMs, elapsedMs: performance.now() - editionStarted, budgets: PERFORMANCE_BUDGET,
      sampling:'synchronous GL finish, 30 warmup + 300 frames per visit',
      settings: { viewport: [1280, 720], deviceScaleFactor: 1, weather: 'day', aa: 'fxaa', resolution: 'fast',
        cycles, followRoute, measureTravelInput, measureMemory, gpuMemory, retainedHeap }, scenes,
      ...(measureMemory ? { sampledProcessPeak, memorySamples } : {}),
    });
    if (measureMemory) console.log(version, 'sampled total working-set peak:', sampledProcessPeak, 'bytes; samples:', memorySamples.length);
  } finally {
    stopMemory = true;
    await memoryMonitor;
    await close();
  }
}
const outFile = resolve(process.env.FORZERO_PERF_OUTPUT ?? 'dist-v2/hardware-perf.verify.json');
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, JSON.stringify(output, null, 2) + '\n');
console.log('Saved', outFile);

assertPerformanceReport(output, { currentVersion, measureMemory });
