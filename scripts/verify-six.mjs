// @ts-check
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { buildSix } from './build-six.mjs';
import { auditedPackages,bundledImport } from './lib/runtime-packages.mjs';
import { mirrorViewTurned, planFrame } from '../src/render/frame-plan.js';
import { needsLightingUpdate,lightingOrigin } from '../src/render/lighting-field.js';
import {compileGraph,sceneGraph,presentationGraph} from '../src/render/render-graph.js';
import {createRadianceGrid} from '../src/render/radiance-grid.js';
import {radianceGrid as grid} from '../src/data/lighting-field.js';
import {createHierarchy} from '../src/render/hlod.js';
import { score } from './score-six.mjs';
import { climateAt, clockText, cycleSeconds, parseClock, rideWeather, skySetting, sunlightAt } from '../src/data/weather.js';
import { currentWeather, previewLight, sampleAtmosphere, setActiveWeather } from '../src/render/atmosphere.js';
import { readGrade } from '../lab/scene-tools.js';
import { comparisonDirectory, comparisonShots, routeShots } from '../lab/comparison-output.mjs';
import { buildGallery } from '../lab/gallery.mjs';
import { graphicsPresets, usesRadiance } from '../src/data/display-resolution.js';

execFileSync(process.execPath,['node_modules/typescript/bin/tsc','-p','lab/jsconfig.json','--noEmit'],{stdio:'inherit'});
const pkg=JSON.parse(readFileSync('lab/package.json','utf8'));
const lock=JSON.parse(readFileSync('lab/package-lock.json','utf8'));
auditedPackages(pkg,lock);
assert.throws(()=>auditedPackages({...pkg,dependencies:{unlisted:'1.0.0'}},lock),/lock mismatch/);
const valid={dependencies:{'@demo/codec':'1.2.3'}};
const record={version:'1.2.3',license:'MIT',resolved:'https://registry.npmjs.org/@demo/codec/-/codec-1.2.3.tgz',
  integrity:'sha512-'+Buffer.alloc(64).toString('base64')};
const allowed=auditedPackages(valid,{packages:{'':valid,'node_modules/@demo/codec':record}});
assert.ok(bundledImport('src/render/probe.js','@demo/codec/decode',allowed));
for(const path of ['@demo/codec/../other','@demo/bad','https://example.org','@demo/codec/node_modules/x']) {
  assert.ok(!bundledImport('src/render/probe.js',path,allowed));
}
assert.ok(!bundledImport('server/server.mjs','@demo/codec',allowed));

// Verify both gallery modes without reading or replacing any measured captures.
const sandbox=mkdtempSync(join(tmpdir(),'forzero-gallery-'));
try {
  const bundleSha256={before:'a'.repeat(64),after:'b'.repeat(64)};
  for(const [folder,sha256] of [['baseline',bundleSha256.before],['native',bundleSha256.after]]) {
    mkdirSync(join(sandbox,folder));
    writeFileSync(join(sandbox,folder,'identity.json'),JSON.stringify({files:{'game.js':{sha256}}}));
  }
  const dir=comparisonDirectory(sandbox);
  const run={canvas:[16,9],course:'fixture'};
  const report={bundleSha256,imageRuns:{before:run,after:run},capture:{frames:[0]},scenario:{start:0,metersPerFrame:1}};
  for(const {name} of comparisonShots) {
    mkdirSync(join(dir,name),{recursive:true});
    writeFileSync(join(dir,name,'comparison.json'),JSON.stringify(report));
    writeFileSync(join(dir,name,'before-1.png'),'before');
    if(name!==comparisonShots[0].name)writeFileSync(join(dir,name,'after-1.png'),'after');
  }
  const args=['--hk','--baseline='+join(sandbox,'baseline')];
  const local=join(dir,'compare.html'),full=join(dir,'FORZERO-6-gallery.html'),rain=join(dir,'hk-rain-gallery.html');
  await assert.rejects(buildGallery(sandbox,args),/ENOENT.*after-1\.png/);
  assert.ok(!existsSync(local));
  writeFileSync(join(dir,comparisonShots[0].name,'after-1.png'),'after');
  await buildGallery(sandbox,args);
  const linked=readFileSync(local,'utf8');
  assert.ok(!linked.includes('data:image/')&&!existsSync(full)&&!existsSync(rain));
  for(const {name} of comparisonShots)for(const side of ['before','after']) {
    assert.ok(linked.includes('./'+name+'/'+side+'-1.png'));
  }
  await buildGallery(sandbox,[...args,'--standalone']);
  assert.equal(readFileSync(local,'utf8'),linked);
  const embedded=readFileSync(full,'utf8'),wet=readFileSync(rain,'utf8');
  assert.ok(embedded.includes('data:image/png;base64,'+Buffer.from('after').toString('base64')));
  for(const {label,weather} of comparisonShots) {
    assert.ok(embedded.includes(label));
    assert.equal(wet.includes(label),weather==='rain');
  }
  assert.deepEqual(routeShots.map(shot=>shot.name),['day','lake','whut','reservoir','motion']);
  const routeDir=comparisonDirectory(sandbox,false);
  assert.notEqual(dir,routeDir);
  for(const {name} of routeShots) {
    const folder=join(routeDir,name);
    mkdirSync(folder,{recursive:true});
    writeFileSync(join(folder,'comparison.json'),JSON.stringify(report));
    for(const side of ['before','after']) writeFileSync(join(folder,side+'-1.png'),side);
  }
  const routes=await buildGallery(sandbox,['--baseline='+join(sandbox,'baseline')]);
  assert.equal(routes.count,5);
  assert.equal(readFileSync(local,'utf8'),linked);
  const page=readFileSync(routes.name,'utf8');
  for(const {name,label} of routeShots) {
    assert.ok(page.includes(label) && page.includes('./'+name+'/after-1.png'));
  }
  assert.doesNotMatch(page,/杜鹃山|rain2/);
} finally {
  assert.equal(dirname(sandbox),resolve(tmpdir()));
  rmSync(sandbox,{recursive:true,maxRetries:3});
}

for (const [quality, preset] of Object.entries(graphicsPresets)) {
  assert.equal(usesRadiance(true,preset.effects),quality==='clear'||quality==='ultra');
  assert.equal(usesRadiance(false,preset.effects),quality!=='economy');
}
{
  const before=new Float32Array(16), after=before.slice();
  after[12]=.15;
  assert.ok(!mirrorViewTurned(after,before,true));
  assert.ok(mirrorViewTurned(after,before,false));
  after[8]=.06;
  assert.ok(mirrorViewTurned(after,before,true));
}
for(const rain of [true,false])for(const field of [true,false])for(const reduced of [true,false]){
  const args={rain,field,reduced,advanced:true};
  const standard=planFrame({...args,effects:'auto'});
  assert.equal(standard.near,!reduced&&!(rain&&field));
  assert.equal(standard.wet,rain&&!reduced);
  assert.equal(planFrame({...args,effects:'full'}).near,!reduced);
  assert.equal(planFrame({...args,effects:'off'}).wet,false);
  assert.equal(planFrame({...args,effects:'auto',advanced:false}).near,!reduced);
}
for(const p of [[0,0,0],[-37,-13,-91],[32,330,415]]){
  const origin=lightingOrigin(p);
  assert.ok(!needsLightingUpdate(origin,p));
  assert.ok(needsLightingUpdate(origin,[p[0]+100,p[1],p[2]]));
  assert.ok(needsLightingUpdate(origin,[p[0],p[1]+100,p[2]]));
}
// Missing dependencies and duplicate producers must fail before touching GL.
const reader={name:'read',reads:['cache'],writes:['screen']};
const writer={name:'write',reads:['world'],writes:['cache']};
assert.throws(()=>compileGraph([reader],[],['screen']),/Unbound/);
assert.throws(()=>compileGraph([reader,{...writer,reads:['screen']}],[],['screen']),/cycle/);
assert.throws(()=>compileGraph([writer,{...writer,name:'again'}],['world'],['cache']),/producer/);
assert.throws(()=>compileGraph([writer,writer],['world'],['cache']),/Duplicate pass/);
const execution=compileGraph([reader,writer,{name:'unused',reads:['world'],writes:['ghost']}],['world'],['screen']);
const trace=/** @type {string[]} */([]);
execution.execute({write:()=>trace.push('write'),read:()=>trace.push('read')},key=>trace.push('release '+key));
assert.deepEqual(trace,['write','read','release cache']);
for(let i=0;i<64;i++){
  const [near,wet,mirror,field,rain,controls]=[1,2,4,8,16,32].map(n=>!!(i&n));
  const layout={near,wet,mirror,field,rain,controls};
  const graph=sceneGraph(layout);
  assert.equal(graph,sceneGraph(layout));
  assert.equal(graph.steps.includes('reflection'),mirror);
  assert.equal(graph.steps.includes('nearShadow'),near);
  assert.equal(graph.steps.includes('capture'),wet);
  assert.equal(graph.steps.includes('indirect'),field);
  assert.equal(graph.steps.includes('cockpit'),controls);
  assert.equal(graph.steps.includes('puddles'),rain);
  assert.equal(graph.steps.at(-1),'present');
  const post=presentationGraph({ao:near,paired:wet,bloom:mirror,compact:field,reduced:rain,fxaa:controls});
  assert.equal(post.steps[0],'resolve');
  assert.equal(post.steps.includes('occlusion'),near&&!rain);
  assert.equal(post.steps.includes('downHalf'),mirror&&!field&&!rain);
  assert.equal(post.steps.includes('prefilter'),mirror&&!rain&&!(near&&wet&&!field));
  assert.equal(post.steps.at(-1),rain?'upscale':controls?'fxaa':'tone');
}
// In a daylight frame the depth attachment must survive until the tone pass.
for(const focus of [false,true]){
  const post=presentationGraph({ao:true,paired:false,bloom:true,compact:false,reduced:false,fxaa:true,focus});
  let active='';
  /** @type {string[]} */
  const retired=[];
  post.execute(Object.fromEntries(post.steps.map(name=>[name,()=>{active=name;}])),
    resource=>{if(resource==='depth')retired.push(active);});
  assert.deepEqual(retired,[focus?'tone':'occlusion']);
}

const active=sceneGraph({near:true,wet:false,mirror:true,controls:false,rain:false,field:true,volume:true}).steps;
assert.ok(active.indexOf('volume')>active.indexOf('indirect')&&active.indexOf('volume')<active.indexOf('reflection'));
const voxels=createRadianceGrid(),payload=new Uint8Array(grid.width**2*grid.slices*4);
assert.ok(!voxels.valid);
voxels.lamps([[-3,1,-1],[-3,17,-1]]);
voxels.extract([-128,-32,-128],payload);
const lamps=payload.reduce((n,v,i)=>n+Number(i%4===3&&v===255),0);
assert.equal(lamps,2,'Stacked lights collapsed to a single elevation');
assert.throws(()=>voxels.extract([1,0,0],payload),/Misaligned/);
voxels.extract([128,0,128],payload);
assert.ok(payload.every(n=>n===0),'Stale bytes after grid move');

// Exercise both halves of a slice, including bits 31 and 63, negative
// bricks, mixed materials and non-brick-aligned vertical clip origins.
const points=new Float32Array(11*64);
for(let i=0;i<64;i++){
  points.set([(i%8-8)*4,i%3*4,(Math.floor(i/8)-8)*4,0,1,0,i/64,.5,.3,0,0],i*11);
}
const faces=Uint32Array.from({length:64*3},(_,i)=>Math.floor(i/3));
voxels.rasterize(points,faces,faces.length,6);
voxels.rasterize(points,faces,faces.length,0);
voxels.lamps([[-1,0,-1],[-1,-1,-1],[28,28,28]]);
const clips=[[-128,-20,-128],[-32,0,-32],[0,4,0],[256,0,256]];
const original=clips.map(origin=>{voxels.extract(origin,payload);return payload.slice();});
const staging=voxels.bytes;
voxels.finish();
assert.ok(voxels.valid && voxels.bytes<staging);
for(const [i,origin] of clips.entries()){
  voxels.extract(origin,payload);
  assert.deepEqual(payload,original[i],'Compaction changed the lighting atlas at '+origin);
}
voxels.dispose();
assert.equal(voxels.bytes,0);
assert.ok(!voxels.valid);

const tree=createHierarchy(), owner={}, model=new Float32Array(16);
/** @typedef {Parameters<typeof tree.query>[0][number]} Cell */
/** @param {number} i @returns {Cell} */
function cell(i){
  const mesh={owner,material:6,vao:owner,texture:owner,count:60,offset:240*i,
    bounds:{low:[i*10,0,0],high:[i*10+8,10,8]}};
  return [{...mesh,distantEntry:[{...mesh,count:24,offset:480+i*96},model]},model];
}
const cells=[cell(0),cell(1)];
/** @type {Cell[]} */
const result=[];
tree.query(cells,[],[0,0,150],result);
assert.equal(tree.stats.parents,1);
assert.deepEqual(result.map(([m])=>[m.offset,m.count]),[[480,48]]);
assert.equal(tree.stats.saved,24);
tree.query(cells,[],[0,0,110],result);
assert.equal(tree.stats.parents,1);
tree.query(cells,[],[0,0,35],result);
assert.deepEqual(result,cells);
tree.query(cells,[[-1,0,0,9]],[0,0,170],result);
assert.deepEqual(result,[cells[0][0].distantEntry]);
tree.query(cells,[],[0,0,170],result,()=>true);
assert.equal(result.length,0);
tree.query([cell(0),cell(2)],[],[0,0,170],result);
assert.equal(result.length,2,'Non-contiguous ranges merged');

const aa=[{metric:'gpuMs',before:100,after:101}];
for(const [after,status] of /** @type {[number,string][]} */([[100,'no-gain'],[99,'no-gain'],[66,'lower'],[65,'lower'],[29,'lower']])) {
  const rows=score([{metric:'gpuMs',before:100,after}],aa);
  assert.equal(rows[0].status,status);
  assert.ok(rows.slice(1).every(row=>row.status==='unmeasured'));
}
assert.throws(()=>score([{metric:'gpuMs',before:0,after:30}],aa));
assert.ok(graphicsPresets.ultra.farShadow>graphicsPresets.clear.farShadow);
assert.ok(graphicsPresets.ultra.mirrorEdge>graphicsPresets.clear.mirrorEdge);
const grade={exposure:1.15,sky:1,sun:1,haze:.7,occlusion:.85};
assert.deepEqual(readGrade(grade),grade);
assert.throws(()=>readGrade({...grade,sky:Infinity}));
assert.throws(()=>readGrade({...grade,exposure:-1}));
assert.throws(()=>readGrade({}));
setActiveWeather('cycle');
for(let second=0;second<=cycleSeconds;second+=.25){
  const sample=climateAt(second);
  assert.deepEqual(sample,climateAt(second+cycleSeconds));
  assert.ok(sample.wetness>=0 && sample.wetness<=1 && sample.precipitation>=0 && sample.precipitation<=1);
  assert.ok(sample.gripScale>=rideWeather.rain.gripScale && sample.gripScale<=1);
  sampleAtmosphere(second);
  const light=currentWeather();
  assert.equal(light.wetness,sample.wetness);
  assert.equal(light.rain,sample.precipitation>.01);
  assert.ok(Math.abs(Math.hypot(...light.sun)-1)<1e-6);
}
assert.equal(climateAt(0).wetness,0);
assert.equal(climateAt(62).gripScale,rideWeather.rain.gripScale);
assert.equal(climateAt(90).precipitation,0);
assert.ok(climateAt(90).wetness>.6 && climateAt(90).brakeScale<1);
assert.equal(climateAt(135).gripScale,1);
for(let minute=0;minute<1440;minute++){
  const fixed=skySetting({minute,period:'fixed'});
  assert.ok(fixed);
  assert.equal(parseClock(clockText(minute)),minute);
  const phase=sunlightAt(987,fixed);
  assert.equal(climateAt(phase).minute,minute);
  sampleAtmosphere(47,phase);
  assert.equal(currentWeather().minute,minute);
}
for(const period of ['6','24','48','96']){
  const flow=skySetting({minute:1439,period});
  assert.ok(flow);
  assert.equal(climateAt(sunlightAt(Number(period)*60,flow)).minute,1439);
  assert.ok(climateAt(sunlightAt(Number(period),flow)).minute<60);
}
const dark=sunlightAt(0,{minute:1320,period:'fixed'});
for(const weather of ['cycle','day','cloudy','overcast','rain','heavy']){
  setActiveWeather(weather);
  sampleAtmosphere(47,dark);
  const night=currentWeather();
  assert.equal(night.minute,1320);
  assert.ok(night.headlight>.9 && !night.daylight);
  assert.equal(night.rain,['cycle','rain','heavy'].includes(weather));
  sampleAtmosphere(135,dark);
  assert.equal(currentWeather().minute,1320);
  assert.equal(currentWeather().rain,['rain','heavy'].includes(weather));
  sampleAtmosphere(135,0);
  assert.equal(currentWeather().minute,720);
  assert.ok(currentWeather().headlight<.5);
}
assert.ok(rideWeather.heavy.gripScale<rideWeather.rain.gripScale && rideWeather.heavy.brakeScale<rideWeather.rain.brakeScale);
setActiveWeather('cycle');
sampleAtmosphere(0);
const sky=currentWeather();
previewLight(grade);
assert.equal(currentWeather().exposure,sky.exposure*grade.exposure);
previewLight(null);
assert.equal(currentWeather(),sky);
setActiveWeather('day');
const [before,after]=await buildSix(process.env.FORZERO_SIX_TRIAL);
assert.notEqual(before.sha256,after.sha256);
console.log('Measured renderer bundle delta (bytes):',after.bytes-before.bytes);
console.log('Development builds, package policy, light cache, pass selection and scoring passed');
