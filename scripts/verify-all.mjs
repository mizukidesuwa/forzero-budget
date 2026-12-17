// @ts-check
import { statSync } from 'node:fs';
import path from 'node:path';
import { planVerification, workTreeScope } from './ci-scope.mjs';
import { runVerification } from './lib/verification-summary.mjs';
import { browserPart } from './lib/ci-browser.mjs';
import {
  checks, allChecks, fastChecks, legacyBrowserChecks, localPerformanceChecks, releaseAllChecks,
} from './verification-catalog.mjs';
import { developmentModules, verificationModules } from './verification-modules.mjs';

const root = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const brief = args.includes('--json') || args.includes('--summary');
const modules = [...verificationModules, ...developmentModules];

function prepare() {
  /** @param {string} flag */
  const has = flag => args.includes(flag);
  /** @param {string} name */
  const option = name => args.find(arg => arg.startsWith(name + '='))?.slice(name.length + 1);
  const flags = new Set([
    '--json', '--summary', '--changed',
    '--list', '--fast', '--daily', '--release-all', '--hardware', '--e2e', '--skip-build', '--dry-run', '--release-build',
  ]);
  const selectors = new Set(['--base', '--reuse', '--check', '--checks', '--module', '--file', '--e2e-group', '--e2e-check', '--part']);
  for (const arg of args) {
    const separator = arg.indexOf('=');
    if (!flags.has(arg) && (separator < 0 || !selectors.has(arg.slice(0, separator)))) {
      throw Error('Unknown verification option: ' + arg);
    }
  }
  for (const name of selectors) {
    if (name !== '--file' && args.filter(arg => arg.startsWith(name + '=')).length > 1) {
      throw Error('Duplicate verification option: ' + name);
    }
  }
  if (option('--reuse') !== undefined && (!brief || has('--dry-run') || !option('--reuse'))) {
    throw Error('Use --reuse=<previous report.json> with --json or --summary on a measured run');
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
  const part = browserPart(option('--check') ?? '', args);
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
    if (brief) throw Error('Use --dry-run to request a JSON plan');
    for (const id of allChecks) console.log(id + '\t' + checks[id].args.join(' '));
    console.log('Suites: --daily (--fast), --release-all (default), --hardware');
    console.log('Modules: ' + modules.map(entry => entry.name).join(', '));
    console.log('File checks: --changed [--base=HEAD] or --file=src/ride/drafting.js [--file=...]');
    console.log('Reports: --json [--dry-run | --reuse=<previous report.json>]');
    process.exit(0);
  }
  const changed = has('--changed') || option('--base') !== undefined;
  const exclusiveOptions = [selected, moduleName, option('--file'), e2eGroup, e2eCheck, changed || undefined].filter(value => value !== undefined);
  if (exclusiveOptions.length > 1 || ((selected !== undefined || moduleName !== undefined || files.length || changed) && suiteModeFlags > 0)) {
    throw Error('Choose one check, checks, module or file selector');
  }
  if ((e2eGroup !== undefined || e2eCheck !== undefined) && (!e2e || fast || releaseAll || hardware)) {
    throw Error('Use --e2e with --e2e-group or --e2e-check');
  }
  const module = modules.find(entry => entry.name === moduleName);
  if (moduleName !== undefined && !module) throw Error('Unknown verification module: ' + moduleName);
  if (e2eGroup !== undefined && !legacyBrowserChecks.some(id => checks[id].group === e2eGroup)) {
    throw Error('Unknown browser group: ' + e2eGroup);
  }
  if (e2eCheck !== undefined && !legacyBrowserChecks.includes(e2eCheck)) {
    throw Error('Unknown browser check: ' + e2eCheck);
  }

  const changes = changed ? workTreeScope(option('--base')) : null;
  const scope = changes?.plan ?? (files.length ? planVerification(files) : null);
  const owners = module ? [module] : modules.filter(entry => scope?.modules.includes(entry.name));
  const separate = [...localPerformanceChecks].filter(id => scope?.full || scope?.localPerformance.includes(id) ||
    owners.some(entry => entry.release.includes(id) || entry.source.includes(id)));
  if (!brief && separate.length) console.warn('Run separately on representative hardware: ' + separate.join(', '));
  let requested;
  if (scope) {
    if (!brief && scope.unknown.length) console.warn('Expanded CI coverage for unregistered files: ' + scope.unknown.join(', '));
    requested = [...scope.node, ...scope.browser, ...scope.windows];
  } else if (selected !== undefined) requested = selected.split(',');
  else if (module) requested = [...module.source, ...module.release, ...module.windows]
    .filter(id => !developmentModules.includes(module) || !localPerformanceChecks.has(id));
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
    plan.push({ id, args: part ? [...argv, '--part=' + part] : argv, ...(entry.env ? { env: entry.env } : {}) });
  }
  return { plan, scope, files: changes?.files ?? files, base: changes?.base, separate };
}

process.exitCode = runVerification(root, args, prepare);
