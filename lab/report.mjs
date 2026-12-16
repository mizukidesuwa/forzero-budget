// @ts-check
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {assess} from '../scripts/score-six.mjs';
const dir=join(import.meta.dirname,'../dist-v2/six');
/** @param {string} file */
async function read(file) {return JSON.parse(await readFile(join(dir,file),'utf8'));}
const [player,editions,race,control,native]=await Promise.all(['player.json','memory.json','rain2/comparison.json',
  'repeat/comparison.json','native/identity.json'].map(read));
assert.equal(race.bundleSha256.after,native.files['game.js'].sha256);
assert.deepEqual(control.imageRuns,race.imageRuns);
// Preserve failed calibration and its nonzero status. Continue writing the raw
// observations so a failed run is as inspectable as a successful one.
let result;
try {
  result=await assess(join(dir,'repeat'),join(dir,'rain2'));
  if(!result.comparable){process.exitCode=1;console.error(result.calibration);}
} catch(error) {
  if(!(error instanceof assert.AssertionError))throw error;
  process.exitCode=1;
  console.error(error.message);
  const invalid={regression:false,calibration:error.message,deltas:[]};
  await writeFile(join(dir,'rain2/deltas.json'),JSON.stringify(invalid,null,2)+'\n');
}
const reversePath=join(dir,'reverse/comparison.json');
const reverse=await readFile(reversePath,'utf8').then(text=>JSON.parse(text),error=>{
  if(error.code!=='ENOENT')throw error;
  return null;
});
if(reverse){
  assert.deepEqual(reverse.bundleSha256,race.bundleSha256);
  for(const key of ['settings','browser','campus','scenario','imageRuns','traffic','qualityPreset','uncapped'])assert.deepEqual(reverse[key],race[key]);
}
const [a,b]=editions;
const [old,current]=player.results;
assert.equal(current.version,'6.0-dev');
assert.equal(b.version,'6.0-dev');
for(const row of [a,b,old,current])assert.equal(row.renderer,race.imageRuns.before.renderer);
/** @typedef {{campus:string,switchMs:number,sampledJsHeapPeak:number,switchHeap?:{peak:number},glError:number,diagnostic:{peakBytes:number,bufferBytes:number}}} Scene
 * @typedef {{scenes:Scene[],sampledProcessPeak:number,memorySamples:Record<string,number>[]}} Edition */
/** @param {Edition} data */
function summarize(data) {
  assert.deepEqual(data.scenes.map(row=>row.campus).sort(),['gdut','shunde','shunde2','tai-tam-tuk','whut','zzu']);
  assert.ok(data.scenes.every(r=>r.glError===0));
  const changes=data.scenes.map(r=>r.switchMs).filter(ms=>ms>0).sort((x,y)=>x-y);
  assert.equal(changes.length,data.scenes.length-1);
  /** @param {string} key */
  const memory=key=>Math.max(...data.memorySamples.map(r=>r[key]));
  return [changes[3],changes[6],data.sampledProcessPeak,
    Math.max(...data.scenes.map(r=>r.sampledJsHeapPeak)),Math.max(...data.scenes.map(r=>r.switchHeap?.peak??0)),
    Math.max(...data.scenes.map(r=>r.diagnostic.peakBytes)),memory('committed'),memory('dedicated'),memory('shared')];
}
const left=summarize(a),right=summarize(b);
assert.deepEqual(a.scenes.map(/** @param {Scene} r */r=>r.campus),b.scenes.map(/** @param {Scene} r */r=>r.campus));
const labels=['切图中位数','最慢切图','进程工作集峰值','实骑 JS 堆峰值','切图 JS 堆峰值',
  '顶点与索引缓冲申请峰值','浏览器 GPU 已提交峰值','专用显存采样峰值','共享显存采样峰值'];
const table=['# FORZERO 6.0 原生光照实测','',race.browser+' · '+current.renderer,
  '','## '+race.campus+' · '+race.settings+'','',
  '' + (race.uncapped?'解除帧率上限。':'')+'原装自行车，关闭车流，标准档，'+race.imageRuns.after.canvas.join(' × ')+'，FXAA。两版各六轮交错，每轮预热 60 帧并采集 360 帧。截图另跑，锁定地图修订、姿态、相机、时钟和太阳。','',
  '| 指标 | 经典 | 原生光照 | 原回归检查 |','| --- | ---: | ---: | --- |'];
for(const r of race.comparison)table.push('| '+r.metric+' | '+r.before.toFixed(3)+' | '+r.after.toFixed(3)+' | '+(r.pass?'通过':'超限')+' |');
if(!result?.comparable){
  table.push('','**同版校准未通过，原始计时仅供排查。**');
} else {
  table.push('','| 指标 | 实测降幅 | 同版波动 |','| --- | ---: | ---: |');
  for(const r of result.deltas){
    if(r.actual!=null) table.push('| '+r.metric+' | '+r.actual+'% | '+r.noisePercent+'% |');
  }
}
if(reverse){
  table.push('','## 交换起跑顺序复测','','仅调换首个运行版本。两次独立列出。','',
    '| 指标 | 经典 | 原生光照 | 原回归检查 |','| --- | ---: | ---: | --- |');
  for(const r of reverse.comparison)table.push('| '+r.metric+' | '+r.before.toFixed(3)+' | '+r.after.toFixed(3)+' | '+(r.pass?'通过':'超限')+' |');
}
table.push('','## 栖霭湖雨天输入','',
  '1280 × 720、快渲染、FXAA、实际键盘事件。各跑一轮。','',
  '| 指标 | 经典 | 原生光照 | 上限 |','| --- | ---: | ---: | ---: |');
for(const k of ['p95Ms','p99Ms','inputResponseP95Ms','firstFrameP95Ms']){
  table.push('| '+k+' | '+old[k].toFixed(2)+' | '+current[k].toFixed(2)+' | '+player.desktopBudget[k].toFixed(2)+' |');
}
table.push('','## 在役地图旅行','',
  '晴天沿赛线，每版每图一次，每次预热 30 帧后采集 300 帧，逐帧同步 GPU。进程采样与 JS 峰值可发生在不同时间。','',
  '| 指标 | 经典 | 原生光照 |','| --- | ---: | ---: |');
for(const [i,name] of labels.entries()){
  const divisor=i<2?1:1048576;
  table.push('| '+name+(i<2?'（ms）':'（MiB）')+' | '+(left[i]/divisor).toFixed(2)+' | '+(right[i]/divisor).toFixed(2)+' |');
}
table.push('','绘制回调包含其他游戏工作。浏览器显存采样包含渲染目标与驱动开销。单次跨图数据独立列出，均不充当纯渲染 CPU、场景显存和切图的重复样本。',
  '','候选脚本 SHA-256　'+race.bundleSha256.after,'');
await writeFile(join(dir,'performance.md'),table.join('\n'));
console.log('Performance report ready',right.map((n,i)=>(n/(i<2?1:1048576)).toFixed(2)));
