// @ts-check
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { runVerification } from './lib/verification-summary.mjs';
import { previousResults } from './lib/verification-inputs.mjs';

const root = resolve(import.meta.dirname, '..');
const directory = join(root, 'dist-v2', 'verification-tests');
/** @type {Map<string,string[]>} */
const fixtures = new Map();
const probes = new Map([
  ['assert', "require('node:assert/strict').equal(1, 2, 'wheel mismatch at tick 37')"],
  ['exit', "console.error('fixture failed'); process.exitCode = 29"],
  ['missing', "require('./missing-verification-runtime.cjs')"],
  ['insufficient', "console.log('[INCOMPARABLE] 2 of 6 runs')"],
  ['skip', "console.log('[SKIP] device absent')"],
  ['empty', ''],
  ['report', ''],
]);

/** @param {string[]} args @param {string} expected @param {number} exit */
function run(args, expected, exit) {
  const result = spawnSync(process.execPath, args, {cwd:root, encoding:'utf8',env:{...process.env, FORZERO_VERIFY_FIXTURES:'1'}});
  assert.equal(result.status, exit, result.stderr || result.stdout);
  assert.equal(result.stderr, '');
  const summary = JSON.parse(result.stdout);
  assert.equal(summary.status, expected, result.stdout);
  assert.equal(summary.exitCode, exit);
  if (exit !== 0) assert.ok(summary.failure.reproduce);
  if (args.at(-1) !== 'report') {
    const folder = dirname(summary.report);
    assert.equal(dirname(folder), directory);
    assert.equal(summary.report, join(folder, 'report.json'));
    assert.equal(realpathSync(summary.report), summary.report);
    const report = JSON.parse(readFileSync(summary.report, 'utf8'));
    assert.equal(report.status, expected);
    assert.equal(report.exitCode, exit);
    assert.ok(basename(folder).startsWith(report.start + '-') && !fixtures.has(folder));
    const names = ['report.json'];
    if (report.failure?.id === 'plan') names.push('error.log');
    for (const row of report.results) if (row.log) {
      assert.ok(row.id === 'properties' || probes.has(row.id));
      assert.equal(row.log, join(folder, row.id + '.log'));
      names.push(row.id + '.log');
    }
    fixtures.set(folder, names);
  }
  return summary;
}

// Validate the whole batch first. Keep unexpected failures and concurrent runs intact.
function removeFixtures() {
  for (const [folder, names] of fixtures) {
    assert.equal(realpathSync(folder), folder);
    assert.deepEqual(readdirSync(folder).sort(), names.sort());
    for (const name of names) assert.ok(lstatSync(join(folder, name)).isFile());
  }
  for (const [folder, names] of fixtures) {
    for (const name of names) unlinkSync(join(folder, name));
    rmdirSync(folder);
    assert.equal(existsSync(folder), false);
  }
}

if (process.argv[2] === '--probe') {
  const id = process.argv[3];
  const script = probes.get(id);
  assert.notEqual(script, undefined);
  process.exitCode = runVerification(id === 'report' ? import.meta.filename : root, ['--json'], () => ({
    files:[], plan:[{id, args:['--eval', script ?? '']}, {id:'must-not-run', args:['--eval', 'process.exit(8)']}],
  }));
} else {
  const runner = ['scripts/verify-all.mjs', '--json'];
  const pass = run([...runner, '--check=properties'], 'passed', 0);
  assert.equal(pass.counts.passed, 1);
  assert.ok(pass.rawBytes > 0);
  const report = JSON.parse(readFileSync(pass.report, 'utf8'));
  assert.equal(report.results[0].bytes, readFileSync(report.results[0].log).length);
  assert.throws(() => previousResults(directory, pass.report, {...report.identity,tree:'changed'}), /Cannot reuse/);
  if (report.stable) assert.equal(previousResults(directory, pass.report, report.identity).get('properties'), report.results[0].log);
  for (const arg of ['--bad', '--file=src/missing-contract.js', '--base=', '--check=unknown']) {
    assert.equal(run([...runner, arg], 'failed', 1).failure.id, 'plan');
  }
  const full = run([...runner, '--file=package.json', '--dry-run'], 'planned', 0);
  assert.ok(full.full && full.unknown.includes('package.json'));
  assert.deepEqual(full.hardware, ['player-performance', 'performance']);
  assert.ok(full.plan.includes('lint') && full.plan.includes('build') && full.plan.includes('browser'));
  const perf = run([...runner, '--file=scripts/compare-ride-rendering.mjs', '--dry-run'], 'planned', 0);
  assert.deepEqual(perf.hardware, ['player-performance', 'performance']);
  assert.ok(perf.hardware.every((/** @type {string} */ id) => !perf.plan.includes(id)));
  assert.deepEqual(run([...runner, '--file=src/render/scene-upload.js', '--dry-run'], 'planned', 0).hardware, perf.hardware);
  for (const id of probes.keys()) {
    const status = id === 'missing' ? 'unavailable' : id === 'insufficient' ? 'incomparable' :
      id === 'skip' ? 'skipped' : 'failed';
    const failure = run([import.meta.filename, '--probe', id], status, id === 'exit' ? 29 : 1);
    assert.equal(failure.failure.id, id);
    if (id === 'assert') assert.match(failure.failure.reason, /wheel mismatch at tick 37/);
    if (id === 'report') assert.ok(failure.reportError);
    else assert.ok(failure.counts.skipped >= 1);
  }
  const missing = join(directory, 'missing', 'report.json');
  assert.notEqual(run([...runner, '--reuse=' + missing, '--check=properties'], 'unavailable', 1).counts.reused, 1);
  removeFixtures();
  console.log('Verification summary, planner, hardware separation, failed assertions, skipped or missing evidence and raw child exit codes passed.');
}
