import { spawnSync } from 'node:child_process';
import path from 'node:path';
import {
  checks, allChecks, fastChecks, legacyBrowserChecks, localPerformanceChecks, releaseAllChecks,
} from './verification-catalog.mjs';
import { verificationModules } from './verification-modules.mjs';

const root = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const has = flag => args.includes(flag);
const option = name => args.find(arg => arg.startsWith(name + '='))?.slice(name.length + 1);
const flags = new Set([
  '--list', '--fast', '--daily', '--release-all', '--hardware', '--e2e', '--skip-build', '--dry-run', '--release-build',
]);
const selectors = new Set(['--check', '--checks', '--module', '--e2e-group', '--e2e-check']);
for (const arg of args) {
  const separator = arg.indexOf('=');
  if (!flags.has(arg) && (separator < 0 || !selectors.has(arg.slice(0, separator)))) {
    throw Error('Unknown verification option: ' + arg);
  }
}
const suiteModeFlags = [has('--fast') || has('--daily'), has('--release-all'), has('--hardware'), has('--e2e')].filter(Boolean).length;
if (option('--check') !== undefined && option('--checks') !== undefined || suiteModeFlags > 1) {
  throw Error('Choose one verification selector');
}

const fast = has('--fast') || has('--daily');
const releaseAll = has('--release-all');
const hardware = has('--hardware');
const e2e = has('--e2e');
const selected = option('--check') ?? option('--checks');
const moduleName = option('--module');
const e2eGroup = option('--e2e-group');
const e2eCheck = option('--e2e-check');

if (has('--list')) {
  for (const id of allChecks) console.log(id + '\t' + checks[id].args.join(' '));
  console.log('Suites: --daily (--fast), --release-all (default), --hardware');
  console.log('Modules: ' + verificationModules.map(entry => entry.name).join(', '));
  process.exit(0);
}
const exclusiveOptions = [selected, moduleName, e2eGroup, e2eCheck].filter(value => value !== undefined);
if (exclusiveOptions.length > 1 || ((selected !== undefined || moduleName !== undefined) && suiteModeFlags > 0)) {
  throw Error('Choose one check, checks or module selector');
}
if ((e2eGroup !== undefined || e2eCheck !== undefined) && (!e2e || fast || releaseAll || hardware)) {
  throw Error('Use --e2e with --e2e-group or --e2e-check');
}
const module = verificationModules.find(entry => entry.name === moduleName);
if (moduleName !== undefined && !module) throw Error('Unknown verification module: ' + moduleName);
if (e2eGroup !== undefined && !legacyBrowserChecks.some(id => checks[id].group === e2eGroup)) {
  throw Error('Unknown browser group: ' + e2eGroup);
}
if (e2eCheck !== undefined && !legacyBrowserChecks.includes(e2eCheck)) {
  throw Error('Unknown browser check: ' + e2eCheck);
}

let requested;
if (selected !== undefined) requested = selected.split(',');
else if (module) requested = [...module.source, ...module.release, ...module.windows];
else if (fast) requested = fastChecks;
else if (hardware) requested = [...localPerformanceChecks];
else if (e2eCheck !== undefined) requested = [e2eCheck];
else if (e2e) requested = legacyBrowserChecks.filter(id => e2eGroup === undefined || checks[id].group === e2eGroup);
else requested = releaseAllChecks;

const ids = [...new Set(requested)];
for (const id of ids) if (!Object.hasOwn(checks, id)) throw Error('Unknown check: ' + id);
const plan = [];
const isFocused = selected !== undefined || Boolean(module);
const releaseBuild = (!fast && !isFocused) || has('--release-build');
if (!has('--skip-build') && (!isFocused || ids.some(id => checks[id].build))) {
  plan.push({ id: e2e || has('--release-build') ? 'build-release' : 'build',
    args: ['scripts/build.mjs', ...(releaseBuild ? ['--release'] : [])] });
}
for (const id of ids) {
  const entry = checks[id];
  // Preserve the named legacy release probe. The unrestricted suite still checks every participant.
  const argv = hardware && id === 'player-performance' ? [...entry.args, '--hardware', '--desktop-only', '--require-target'] :
    hardware && id === 'performance' ? [...entry.args, '--hardware'] :
    id === 'four-player' && (e2eGroup === 'multiplayer' || e2eCheck === 'four-player') ?
    checks['multiplayer-host'].args : entry.args;
  plan.push({ id, args: argv, ...(entry.env ? { env: entry.env } : {}) });
}
if (has('--dry-run')) {
  console.log(JSON.stringify(plan, null, 2));
  process.exit(0);
}

const suiteStart = Date.now();
for (const check of plan) {
  const started = Date.now();
  const result = spawnSync(process.execPath, check.args, {
    cwd: root,
    stdio: 'inherit',
    ...(check.env ? { env: { ...process.env, ...check.env } } : {}),
  });
  const elapsed = ((Date.now() - started) / 1000).toFixed(2);
  if (result.status !== 0) {
    console.error('[FAIL] ' + check.id + ' (' + elapsed + 's, exit ' + (result.status ?? 'null') + ')');
    const hostOnly = check.id === 'four-player' && (e2eGroup === 'multiplayer' || e2eCheck === 'four-player');
    const reproduction = check.id.startsWith('build') ? 'node ' + check.args.join(' ') :
      'node scripts/verify-all.mjs --skip-build --check=' + (hostOnly ? 'multiplayer-host' : check.id);
    console.error('Reproduce: ' + reproduction);
    process.exit(result.status ?? 1);
  }
  console.log('[PASS] ' + check.id + ' (' + elapsed + 's)');
}
console.log('Verification passed: ' + plan.length + ' checks in ' + ((Date.now() - suiteStart) / 1000).toFixed(2) + 's.');
