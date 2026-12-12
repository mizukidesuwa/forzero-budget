import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { compareRides } from './lib/ride-comparison.mjs';

// Compare each pair locally. The intermediate build was sampled twice.
const args = process.argv.slice(2);
const paths = args.filter(arg => !arg.startsWith('--'));
const out = args.find(arg => arg.startsWith('--out='))?.slice(6);
assert.ok(paths.length === 2 || paths.length === 3,
  'Supply A-to-B and B-to-C comparison directories, and optionally A-to-C');
const [art, optimized, end] = await Promise.all(paths.map(async path =>
  JSON.parse(await readFile(join(path, 'comparison.json'), 'utf8'))));
const builds = [art.bundleSha256.before, art.bundleSha256.after, optimized.bundleSha256.after];
assert.ok(builds.every(hash => /^[0-9a-f]{64}$/.test(hash)));
assert.equal(optimized.bundleSha256.before, builds[1], 'The two middle builds differ');
if (end) assert.deepEqual(end.bundleSha256, { before: builds[0], after: builds[2] });
const packages = [art.mapPackages?.before, art.mapPackages?.after, optimized.mapPackages?.after];
assert.deepEqual(optimized.mapPackages?.before, packages[1], 'The two middle map packages differ');
if (packages.some(Boolean)) {
  for (const pack of packages) {
    assert.equal(pack.id, art.campus);
    assert.match(pack.sha256, /^[0-9a-f]{64}$/);
    assert.equal(pack.routeSha256, packages[0].routeSha256);
  }
}
if (end) assert.deepEqual([end.mapPackages?.before, end.mapPackages?.after], [packages[0], packages[2]]);

function verify(report) {
  for (const key of ['host','browser','viewport','vehicle','qualityPreset','riders','campus',
    'scenario','settings','capture','imageRuns','reuseTab','disableMultiDraw']) {
    assert.deepEqual(report[key], art[key], 'Mismatched test condition: ' + key);
  }
  assert.equal(report.profile, false, 'Profiled runs do not qualify as timing runs');
  assert.equal(report.results.length, 12);
  const order = report.results.map(r => r.version === 'before' ? 'A' : 'B').join('');
  assert.match(order, /^(ABBAABBAABBA|BAABBAABBAAB)$/);
  const measurements = compareRides(report.results);
  assert.deepEqual(measurements, report.comparison, 'Recomputed budgets differ from the recorded values');
  assert.deepEqual(measurements.filter(r => !r.pass), [], 'One or more interleaved ride budgets exceeded');
  assert.deepEqual(report.imageRuns.before, report.imageRuns.after);
  const { course, canvas, renderer } = report.imageRuns.after;
  assert.equal(report.capture.frames.length, report.quality.length);
  assert.ok(report.quality.length >= 3);
  for (const run of report.results) {
    assert.deepEqual([run.course, run.canvas, run.renderer], [course,canvas,renderer]);
    assert.equal(run.frames.length,360);
    assert.ok(run.frames.every(frame => frame.calls > 0 && frame.triangles > 0));
  }
  return Object.fromEntries(measurements.map(r => [r.metric,[r.before, r.after]]));
}

const first = verify(art), second = verify(optimized);
assert.deepEqual(Object.keys(first), Object.keys(second), 'The two runs measured different metrics');
if (!first.gpuMs) console.warn('No timer queries. Hardware GPU time remains unverified.');
const direct = end && verify(end);
if (args.includes('--identical')) {
  assert.ok(optimized.quality.every(frame => frame.mae === 0 && frame.changedOver8Percent === 0),
    'Image differences found during optimization');
  assert.equal(second.triangles[0],second.triangles[1], 'Different mesh load');
}
const summary = Object.fromEntries(Object.keys(first).map(key => [key, [...first[key],...second[key]]]));
console.table(Object.fromEntries(Object.entries(summary).map(([key,[a,b,c,d]]) =>
  [key,{control:a,visualInFirstPair:b,visualInSecondPair:c,optimized:d}])));
if (out) {
  const {host,browser,viewport,vehicle,qualityPreset,riders,campus,scenario,settings,imageRuns} = art;
  await writeFile(out, JSON.stringify({ builds, packages:packages[0] ? packages : undefined, host, browser, viewport, vehicle, qualityPreset, riders,
    campus, scenario, settings, view:imageRuns.after, series:summary, direct, optimizationImages:optimized.quality },null,2)+'\n');
}
