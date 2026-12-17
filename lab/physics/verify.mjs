import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { sections, buildCourse } from './course.js';
import { PHYSICS_STEP } from '../../src/core/clock.js';

// Validate before importing any third-party runtime. All checks are local.
const cwd=import.meta.dirname;
for (const [dir,name] of [['../..','eslint'],['../..','typescript'],['../..','esbuild'],['.','jolt-physics']]) {
  if (!existsSync(join(cwd,dir,'node_modules',name,'package.json'))) {
    const prefix=dir==='.'?'lab/physics':dir==='..'?'lab':'.';
    console.error('[UNAVAILABLE] Missing '+name+'. Run npm ci --prefix '+prefix+' --ignore-scripts');
    process.exit(2);
  }
}
const {ESLint}=await import('eslint');
const config=(await import('../../eslint.config.mjs')).default;
const rules=pattern=>config.find(c=>c.files?.includes(pattern)).rules;
const globals=(await import('globals')).default;
const lint = new ESLint({
  cwd,overrideConfigFile:true,
  overrideConfig:[
    {files:['*.js'],languageOptions:{globals:globals.browser},rules:rules('src/**/*.js')},
    {files:['*.mjs'],languageOptions:{globals:globals.node},rules:rules('scripts/**/*.mjs')},
  ],
});
const diagnostics=await lint.lintFiles(['*.js','*.mjs']);
if(diagnostics.some(d=>d.errorCount)) {
  console.error((await lint.loadFormatter('stylish')).format(diagnostics));
  process.exit(1);
}
const compile=spawnSync(process.execPath,[join(cwd,'../../node_modules/typescript/bin/tsc'),'-p','jsconfig.json','--noEmit'],{cwd,stdio:'inherit'});
if(compile.error) throw compile.error;
if(compile.status!==0) process.exit(compile.status??1);
await import('./build.mjs');
const { initializeJolt, heap, createMotorcycle }=await import('./jolt.js');
const { ride }=await import('./simulation.js');

const digest = object => createHash('sha256').update(JSON.stringify(object)).digest('hex');
const out = join(import.meta.dirname, '../../dist-v2/physics-six',new Date().toISOString().replace(/[:.]/g,'-'));
await mkdir(out,{recursive:true});
const boot = performance.now();
const J = await initializeJolt();
const initMs = performance.now() - boot;
const J2 = await initializeJolt();
const baseline = heap(J), otherBaseline = heap(J2);
const bike = createMotorcycle(J,buildCourse('flat'),false);
const single = heap(J);
assert.throws(()=>createMotorcycle(J,buildCourse('flat'),false),/own WASM/);
assert.ok(bike.assisted && Math.abs(bike.wheelBase-1.431)<1e-6);
bike.dispose();
assert.throws(()=>bike.step({}),/released/);
assert.throws(()=>ride('unknown','flat',false,J),/solver/);
assert.throws(()=>ride('stock','unknown',false,J),/road/);
assert.deepEqual(heap(J),baseline);
const accelerate = tick=>({gas:tick<840, brake:tick>=840});
const steer = (tick, steering)=>({...accelerate(tick),steering});
const cases = [
  ['park','flat',false,()=>({})],
  ['launch','flat',false,accelerate],
  ['crawl','flat',false,t=>({gas:t<32,steering:t<180?.3:0})],
  ['slalom','flat',false,t=>steer(t,t<350 || t>=780 ? 0 : Math.sin((t-350)*Math.PI/75))],
  ['corner','flat',false,t=>steer(t,t>=600&&t<775?1:0)],
  ['rain-corner','flat',true,t=>steer(t,t>=600&&t<775?1:0)],
  ['recover','flat',true,t=>steer(t,t>=560&&t<660?1:t>=660&&t<735?-1:0)],
  ['rain-brake','flat',true,accelerate],
  ...Object.keys(sections).filter(id=>id!=='flat').map(id=>[id,id,false,accelerate]),
];
const duration = 1680;
const inputs=await Promise.all(['course.js','simulation.js','jolt.js','app.js','view.js','build.mjs','verify.mjs','package-lock.json','dist/manifest.json']
  .map(async file=>[file,digest(await readFile(join(cwd,file),'utf8'))]));
function runScenario(solver, [id,section,wet,command], fps, interleave=false) {
  const sim = ride(solver, section, wet, J);
  const other = interleave ? ride(solver, 'jump', !wet, J2) : null;
  const initial = sim.snapshot();
  sim.paused = true;
  sim.advance(1,{gas:true});
  assert.equal(sim.ticks,0);
  assert.deepEqual(sim.snapshot(),initial);
  sim.paused = false;
  const rows = [];
  let last;
  for (let n=0;n<duration;n+=120/fps) {
    sim.advance(1/fps,t=>{
      if (t) rows.push([t,last,sim.snapshot()]);
      last = command(t);
      return last;
    });
    other?.advance(1/fps,t=>({gas:true,steering:Math.cos(t*.01)}));
  }
  rows.push([sim.ticks,last,sim.snapshot()]);
  assert.equal(sim.ticks,duration);
  assert.equal(rows.length,duration);
  other?.dispose();
  sim.dispose();
  sim.dispose();
  assert.throws(()=>sim.advance(1,{}),/released/);
  return rows;
}
function evaluate(solver,id,rows) {
  const states = rows.map(([tick,,s],i)=>{
    assert.equal(tick,i+1);
    for (const [key,value] of Object.entries(s)) {
      if(typeof value==='number') assert.ok(Number.isFinite(value),solver+' '+id+' '+tick+' '+key);
    }
    assert.ok(Math.abs(s.y)<15 && Math.abs(s.speed)<50,solver+' '+id+' unstable at '+tick);
    return s;
  });
  const peak = key=> Math.max(...states.map(s=>Math.abs(s[key])));
  const moving = states.slice(120);
  const airTicks = moving.filter(s=>!s.front&&!s.rear).length;
  const end = states.at(-1), atBrake=states[839];
  const result = {
    solver, id, hash:digest(rows), speedAt7s:atBrake.speed, peakSpeed:peak('speed'),
    peakLeanRad:peak('lean'),peakLateralMS:peak('lateral'),peakHeight:peak('y'),
    peakHeadingRad:peak('heading'),airTicks, end,
  };
  if (id === 'park') assert.ok(peak('speed')<.08 && peak('x')<.1);
  if (id === 'crawl') assert.ok(peak('speed')>0 && peak('speed')<4 && peak('lean')<.4);
  if (id === 'launch' || id === 'rain-brake') {
    assert.ok(atBrake.speed>11 && Math.abs(end.speed)<.15,solver+' '+id+' failed to stop');
    const stop = states.findIndex((s,i)=>i>=840&&Math.abs(s.speed)<.15);
    result.brakeDistance = states[stop].x-atBrake.x;
    assert.ok(result.brakeDistance>0);
  }
  if (id==='corner'||id==='rain-corner') assert.ok(peak('lean')>.1 && peak('heading')>.1);
  if (id==='slalom'||id==='recover') assert.ok(states.some(s=>s.steering>.1)&&states.some(s=>s.steering<-.1));
  if (id==='jump') assert.ok(airTicks>10 && end.front && end.rear && end.x>65);
  if (id==='hill') assert.ok(peak('y')>5);
  if (id==='gravel'||id==='curb'||id==='bump') assert.ok(end.x>59);
  if (id==='wall') {
    assert.ok(peak('x')<54.1 && peak('x')>51);
    // Explicit reset uses the same teardown/recreate boundary as the R key.
    const retry=ride(solver,'wall',false,J);
    assert.equal(retry.ticks,0);
    assert.equal(retry.snapshot().x,0);
    retry.advance(1,{gas:true});
    assert.ok(retry.snapshot().speed>3);
    retry.dispose();
  }
  if (id==='recover') {
    assert.ok(peak('lateral')>.1 && Math.abs(end.lateral)<.05);
    assert.ok(Math.abs(end.lean)<.05);
  }
  if (id==='bump'&&solver==='jolt') {
    const first = wheel => states.findIndex(s=>s.x>28&&s[wheel]>.01);
    const front = first('frontGround'), rear=first('rearGround');
    assert.ok(front>0&&front<rear,'front must make contact with the bump before rear');
    for (const [tick,key] of [[front,'frontY'],[rear,'rearY']]) {
      assert.ok(states[tick+1][key]-states[tick-1][key]>.025,'wheel must compress on approach');
    }
    result.axleGapTicks = rear-front;
  }
  return result;
}
function benchmark(solver) {
  const sim = ride(solver,'flat',false,J);
  const times=[];
  const program = Array.from({length:4500},(_,t)=>({gas:t<3700, steering:Math.sin(t/120)*.4}));
  for (const input of program) {
    const start = performance.now();
    sim.advance(PHYSICS_STEP,input);
    times.push((performance.now()-start)*1000);
  }
  sim.dispose();
  const sorted=times.slice(500).sort((a,b)=>a-b);
  return {solver, ticks:sorted.length, medianUs:sorted[2000],p95Us:sorted[3800], p99Us:sorted[3960]};
}
function stopFrom15(solver,rain) {
  const sim=ride(solver,'flat',rain,J);
  while(sim.ticks<1200&&sim.snapshot().speed<15) sim.advance(PHYSICS_STEP,{gas:true});
  const start=sim.snapshot();
  assert.ok(start.speed>=15 && start.speed<15.2);
  while(sim.ticks<2800&&sim.snapshot().speed>.15) sim.advance(PHYSICS_STEP,{brake:true});
  const end=sim.snapshot();
  assert.ok(Math.abs(end.speed)<=.15);
  sim.dispose();
  return {solver,rain,initialMS:start.speed,distanceM:end.x-start.x};
}
const results=[];
try {
  for (const solver of ['stock','jolt']) {
    for (const scenario of cases) {
      const id=scenario[0], base=runScenario(solver,scenario,120);
      await writeFile(join(out,solver+'-'+id+'.json.gz'),gzipSync(JSON.stringify(base)));
      const result=evaluate(solver,id,base);
      for (const [fps,interleaved] of [[30,false],[60,false],[120,true]]) {
        const attempt=runScenario(solver,scenario,fps,interleaved);
        if (digest(attempt)!==result.hash) {
          const index=attempt.findIndex((row,i)=>digest(row)!==digest(base[i]));
          assert.deepEqual(attempt[index],base[index],solver+' '+id+' fps '+fps+' at '+(index+1));
        }
      }
      results.push(result);
    }
  }
  const stops=['stock','jolt'].flatMap(solver=>[false,true].map(wet=>stopFrom15(solver,wet)));
  for (let i=0;i<4;i+=2) assert.ok(stops[i].distanceM<stops[i+1].distanceM);
  const bench=['jolt','stock','stock','jolt'].map(benchmark);
  assert.deepEqual(heap(J),baseline,'WASM allocation mismatch after teardown');
  assert.deepEqual(heap(J2),otherBaseline,'Second instance failed to release resources');
  const summary={status:'passed',identity:digest(inputs),cases:results.length,frames:[30,60,120],interleaved:true,
    ticksPerRun:duration,cpu:cpus()[0].model,node:process.version,initMs,baseline,single,
    after:heap(J),stops,bench,out};
  await writeFile(join(out,'report.json'),JSON.stringify({...summary,inputs,results},null,2));
  console.log(JSON.stringify(summary));
} catch (error) {
  await writeFile(join(out,'failure.json'),JSON.stringify({status:'failed',error:error.stack,results},null,2));
  console.error('Failure evidence:',out);
  throw error;
}
