// @ts-check
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { open } from '../lab/browser.mjs';
import { PERFORMANCE_BUDGET as budget, isSoftwareRenderer } from './lib/performance-budget.mjs';

// Compare identical metres and camera headings on the same GPU. These are
// render traces, independent of keyboard latency and of the physical rides.
const out=resolve(import.meta.dirname,'../dist-v2/yuehai-p6');
const baseline=process.argv.find(s=>s.startsWith('--baseline='))?.slice('--baseline='.length);
const pages=baseline?[resolve(baseline),resolve(out,'index.html')]:[resolve(out,'index.html')];
const traces=[
  {scene:'南馆',weather:'day',a:[75,7.88],b:[-5,23.61]},
  {scene:'山脚',weather:'day',a:[-78.8,127.9],b:[-109.4,165.5]},
  {scene:'湖岸',weather:'sunset',a:[-160.4,73.9],b:[-182.2,76.6]},
  {scene:'雨骑',weather:'rain',a:[-175.3,49.5],b:[-212.8,53.9]},
  {scene:'北区',weather:'day',a:[370.8,-652.8],b:[372.9,-474.9]},
  {scene:'南区',weather:'night',a:[504.6,171.3],b:[469.1,172.1]},
  {scene:'荔香公园',weather:'day',a:[-818.2,-691.2],b:[-787.8,-726.9]},
  {scene:'白石路',weather:'night',a:[461.1,100.7],b:[330.7,216.9]},
];
const {navigate,evaluate,close}=await open();
/** @type {{renderer:string,pixels:number[],quality:string,version:string,scenes:unknown[]}[]} */
const result=[];
try {
  for(const page of pages) {
    await navigate(pathToFileURL(page).href,'window.__FORZERO__?.ready && window.__SIX_FRAME__?.skyUpdates>0');
    const info=await evaluate(`(() => {
      window.f=__FORZERO__;
      const gl=f.canvas.getContext('webgl2'), ext=gl.getExtension('WEBGL_debug_renderer_info');
      return {version:f.race.event.mapRevision,renderer:gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL??gl.RENDERER),
        pixels:[f.canvas.width,f.canvas.height],quality:f.preferences.graphicsQuality};
    })()`);
    assert(info.quality && info.version);
    if(result.length) {
      assert.equal(info.renderer,result[0].renderer);
      assert.deepEqual(info.pixels,result[0].pixels);
      assert.equal(info.quality,result[0].quality);
    }
    const scenes=[];
    for(const trace of traces) {
      const frame=await evaluate(`(async () => {
        const {a,b,weather}=${JSON.stringify(trace)}, r=f.race, q=r.worldQuery;
        const heading=Math.atan2(b[1]-a[1],b[0]-a[0]);
        f.preferences.weather=weather; f.setActiveWeather(weather); f.cameraRevision++;
        let start=0, heap=0;
        const t=[];
        for(let i=-40;i<=300;i++) {
          const k=Math.max(i,0)/300, x=a[0]+(b[0]-a[0])*k, z=a[1]+(b[1]-a[1])*k;
          const position=q.courseGround(r.event,[x,r.event.spawn[1],z]);
          Object.assign(r.rider,{position,heading,terrainContact:undefined,speed:0});
          r.previousRiderPose=null;
          await new Promise(requestAnimationFrame);
          const end=performance.now();
          if(i>0) {
            t.push(end-start);
            heap=Math.max(heap,performance.memory.usedJSHeapSize);
          }
          start=end;
        }
        const gl=f.canvas.getContext('webgl2');
        t.sort((a,b)=>a-b);
        return {frames:t.length,mean:t.reduce((a,b)=>a+b,0)/t.length,p95:t[284],p99:t[296],heap,
          rendered:__SIX_FRAME__.weather,pixels:[__SIX_FRAME__.width,__SIX_FRAME__.height],
          gl:gl.getError(),lost:gl.isContextLost(),issues};
      })()`);
      assert.equal(frame.gl,0);
      assert.equal(frame.lost,false);
      assert.deepEqual(frame.issues,[]);
      assert.equal(frame.frames,300);
      assert.equal(frame.rendered,trace.weather);
      assert.deepEqual(frame.pixels,info.pixels);
      assert(frame.p95>0 && frame.p95<=(isSoftwareRenderer(info.renderer)?budget.softwareP95Ms:budget.hardwareP95Ms));
      assert(frame.heap>0 && frame.heap<=budget.steadyJsHeapBytes);
      scenes.push({...trace,...frame});
      console.log(info.version,trace.scene,'p95',frame.p95.toFixed(2)+' ms','JS',(frame.heap/1048576).toFixed(1)+' MiB');
    }
    result.push({...info,scenes});
  }
  await writeFile(resolve(out,'render-traces.json'),JSON.stringify(result,null,2)+'\n');
} finally {
  await close();
}
