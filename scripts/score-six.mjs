// @ts-check
import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {compareRides} from './lib/ride-comparison.mjs';

/** @typedef {{metric:string,before:number,after:number}} Row */
/** Evaluate deltas independently of the normal regression gate. Never credit
 * a missing measurement, frame callback time as render CPU, or extra triangles as capacity.
 * @param {Row[]} rows @param {Row[]} repeatability */
export function score(rows,repeatability){
  return ['gpuMs','callbackMs','draws','triangles'].map(metric=>{
    const row=rows.find(r=>r.metric===metric);
    const control=repeatability.find(r=>r.metric===metric);
    if(!row||!control)return {metric,status:'unmeasured'};
    for(const n of [row.before,row.after,control.before,control.after])assert.ok(Number.isFinite(n)&&n>0);
    const ratio=row.after/row.before;
    const gain=(1-ratio)*100;
    const noise=Math.abs(control.after/control.before-1);
    const status=gain>100*noise?'lower':'no-gain';
    return {metric,status,actual:+gain.toFixed(3),noisePercent:+(noise*100).toFixed(3)};
  });
}

/** @param {string} controlDir @param {string} runDir */
export async function assess(controlDir,runDir){
  const [control,run]=await Promise.all([controlDir,runDir].map(async dir=>
    JSON.parse(await readFile(join(dir,'comparison.json'),'utf8'))));
  for(const key of ['browser','campus','scenario','qualityPreset','settings','riders','traffic','uncapped','disableMultiDraw','imageRuns']){
    assert.deepEqual(control[key],run[key],'Different conditions '+key);
  }
  assert.equal(control.bundleSha256.before,control.bundleSha256.after);
  assert.equal(control.bundleSha256.before,run.bundleSha256.before,'Re-run the matching control');
  assert.notEqual(run.bundleSha256.before,run.bundleSha256.after);
  for(const report of [control,run]) {
    assert.equal(report.results.length,12);
    assert.ok(report.results.every(/** @param {{gpuSamples:number}} r */r=>r.gpuSamples>=324),'Incomplete GPU timing');
  }
  assert.ok(control.quality.length>=3 && control.quality.every(/** @param {{mae:number}} row */row=>Number.isFinite(row.mae)&&row.mae>=0),'Incomplete control image measurements');
  const exact=control.quality.every(/** @param {{mae:number}} row */row=>row.mae===0);
  const aa=compareRides(control.results);
  assert.ok(aa.every(row=>row.pass),'Unstable control');
  const comparison=compareRides(run.results);
  // Report timing regressions even when the image control is inconclusive.
  // Positive performance claims still require an exact visual control.
  const deltas=exact?score(comparison,aa):[];
  const report={regression:comparison.every(row=>row.pass),calibration:exact?'exact':'Control pixels differ',
    comparable:exact,controlQuality:control.quality,deltas};
  await writeFile(join(runDir,'deltas.json'),JSON.stringify(report,null,2)+'\n');
  return report;
}
if(process.argv[1]&&resolve(process.argv[1])===import.meta.filename) {
  const result=await assess(process.argv[2],process.argv[3]);
  console.log(JSON.stringify(result));
  if(!result.regression||!result.comparable)process.exitCode=1;
}
