import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import path from 'node:path';
import { planVerification } from './ci-scope.mjs';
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
const selectors = new Set(['--check', '--checks', '--module', '--file', '--e2e-group', '--e2e-check']);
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
const files = args.filter(arg => arg.startsWith('--file=')).map(arg => {
  const input = arg.slice('--file='.length).replaceAll('\\', '/');
  const file = path.relative(root, path.resolve(root, input)).split(path.sep).join('/');
  if (!file || file.startsWith('../') || path.isAbsolute(file) || !statSync(path.join(root, file), { throwIfNoEntry:false })?.isFile()) {
    throw Error('Expected an existing repository file: ' + input);
  }
  return file;
});
const e2eGroup = option('--e2e-group');
const e2eCheck = option('--e2e-check');

if (has('--list')) {
  for (const id of allChecks) console.log(id + '\t' + checks[id].args.join(' '));
  console.log('Suites: --daily (--fast), --release-all (default), --hardware');
  console.log('Modules: ' + verificationModules.map(entry => entry.name).join(', '));
  console.log('File checks: --file=src/ride/drafting.js [--file=...] [--dry-run]');
  process.exit(0);
}
const exclusiveOptions = [selected, moduleName, option('--file'), e2eGroup, e2eCheck].filter(value => value !== undefined);
if (exclusiveOptions.length > 1 || ((selected !== undefined || moduleName !== undefined || files.length) && suiteModeFlags > 0)) {
  throw Error('Choose one check, checks, module or file selector');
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

const scope = files.length ? planVerification(files) : null;
let requested;
if (scope) {
  if (scope.unknown.length) console.warn('Expanded CI coverage for unregistered files: ' + scope.unknown.join(', '));
  if (scope.localPerformance.length) console.warn('Run separately on representative hardware: ' + scope.localPerformance.join(', '));
  requested = [...scope.node, ...scope.browser, ...scope.windows];
} else if (selected !== undefined) requested = selected.split(',');
else if (module) requested = [...module.source, ...module.release, ...module.windows];
else if (fast) requested = fastChecks;
else if (hardware) requested = [...localPerformanceChecks];
else if (e2eCheck !== undefined) requested = [e2eCheck];
else if (e2e) requested = legacyBrowserChecks.filter(id => e2eGroup === undefined || checks[id].group === e2eGroup);
else requested = releaseAllChecks;

const ids = [...new Set(requested)];
for (const id of ids) if (!Object.hasOwn(checks, id)) throw Error('Unknown check: ' + id);
const plan = [];
if (scope) {
  plan.push({ id:'ci-scope', args:['scripts/verify-ci-scope.mjs'] });
  if (scope.lint) {
    for (const id of ['lint', 'typecheck']) plan.push({ id, npm:true, args:['run', id] });
  } else plan.push({ id:'hygiene', args:checks.hygiene.args });
}
const isFocused = selected !== undefined || Boolean(module) || Boolean(scope);
const releaseBuild = (!fast && !isFocused) || has('--release-build');
if (!has('--skip-build') && (!isFocused || scope?.build || ids.some(id => checks[id].build))) {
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
  const npmCli = check.npm && process.env.npm_execpath;
  const directNpm = check.npm && !npmCli;
  const result = spawnSync(directNpm ? 'npm' : process.execPath, npmCli ? [npmCli, ...check.args] : check.args, {
    cwd: root,
    stdio: 'inherit',
    shell: Boolean(directNpm && process.platform === 'win32'),
    ...(check.env ? { env: { ...process.env, ...check.env } } : {}),
  });
  const elapsed = ((Date.now() - started) / 1000).toFixed(2);
  if (result.status !== 0) {
    console.error('[FAIL] ' + check.id + ' (' + elapsed + 's, exit ' + (result.status ?? 'null') + ')');
    const hostOnly = check.id === 'four-player' && (e2eGroup === 'multiplayer' || e2eCheck === 'four-player');
    const reproduction = check.npm ? 'npm ' + check.args.join(' ') :
      !Object.hasOwn(checks, check.id) ? 'node ' + check.args.join(' ') :
      'node scripts/verify-all.mjs --skip-build --check=' + (hostOnly ? 'multiplayer-host' : check.id);
    console.error('Reproduce: ' + reproduction);
    process.exit(result.status ?? 1);
  }
  console.log('[PASS] ' + check.id + ' (' + elapsed + 's)');
}
console.log('Verification passed: ' + plan.length + ' checks in ' + ((Date.now() - suiteStart) / 1000).toFixed(2) + 's.');
