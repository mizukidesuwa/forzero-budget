import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { checkTypeDirectives } from './lib/source-contracts.mjs';
import { browserJobs } from './lib/ci-browser.mjs';
import { allChecks, checks, distinctChecks, localPerformanceChecks, releaseBrowserChecks, staticChecks } from './verification-catalog.mjs';
import { developmentModules, verificationModules } from './verification-modules.mjs';

const git = (...args) => execFileSync('git', args, {
  cwd: new URL('../', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
});
const version = /^\d+\.\d+\.\d+$/;
const commitHash = /^[a-f0-9]{40}$/;
const releaseTag = /^v\d+\.\d+\.\d+$/;
const docsOrConfig = /^(?:[^/]+\.md|\.editorconfig|\.gitignore|LICENSE|server\/README\.md|server\/sound-readme\.txt|src\/.*\.md)$/;
const activeCode = /^(?:src\/.*\.(?:js|cjs|css|html)|server\/(?!verify\.mjs$).*\.(?:mjs|cjs))$/;
const planFiles = new Set([
  'scripts/ci-scope.mjs', 'scripts/verification-catalog.mjs', 'scripts/verification-modules.mjs',
  'scripts/verify-ci-scope.mjs', 'scripts/verify-hygiene.mjs', 'scripts/verify-reviewed-source.mjs',
  'scripts/verify-runtime-parity.mjs', 'scripts/serve-phone.mjs',
]);
const lintSettings = /^(?:eslint\.config\.mjs|jsconfig\.json|scripts\/lib\/(?:runtime-packages|source-contracts)\.mjs)$/;
const packList = /^export const releaseMapPacks = Object\.freeze\(\[(?:'(?:[\w.-]+\.json)'(?:, )?)*\]\);$/m;
const saveHistory = "const desktopSaveVersions = [";

const testFiles = new Map();
for (const id of allChecks) {
  const [file] = checks[id].args;
  const entries = testFiles.get(file) ?? [];
  entries.push(id);
  testFiles.set(file, entries);
}
for (const [file, ids] of Object.entries({
  'scripts/lib/ci-browser.mjs': ['verification-summary', 'browser', 'bloomsbury-browser', 'yuehai-browser'],
  'scripts/fixtures/phone-story.json': ['phone', 'phone-browser'],
  'scripts/fixtures/whut-play.html': ['whut', 'whut-browser'],
  'scripts/build-whut-preview.mjs': ['whut', 'whut-browser'],
  'scripts/verify-whut-motion.mjs': ['whut', 'whut-browser', 'touch-travel'],
  'scripts/verify-properties.mjs': ['properties', 'mutations'],
  'scripts/verify-data.mjs': ['data'],
  'scripts/verify-maps.mjs': ['maps'],
  'scripts/verify-map-packages.mjs': ['map-packages', 'map-contract-browser', 'map-handoff-browser', 'map-lock-browser', 'map-published-browser'],
  'scripts/verify-four-player.mjs': ['multiplayer-network', 'multiplayer-host'],
  'scripts/browser-runner.mjs': ['browser-startup', 'multiplayer-network', 'ride-audio'],
  'scripts/lib/drive-fixed-course.mjs': ['budget-browser', 'career-browser'],
  'scripts/lib/display-resolution-check.mjs': ['browser'],
  'scripts/lib/drive-path.js': ['runtime-parity'],
  'scripts/lib/verify-lake-architecture.mjs': ['assets', 'maps-shunde2'],
  'scripts/lib/rider-skin-authoring.mjs': ['rider-skins'],
  'scripts/lib/rider-skin-previews.mjs': ['rider-skins'],
  'scripts/fixtures/rider-skin-reference.mjs': ['rider-skins','ui'],
  'scripts/lib/draw-audit.mjs': ['player-performance','performance'],
  'scripts/lib/ride-comparison.mjs': ['player-performance', 'performance'],
  'scripts/verify-ride-stages.mjs': ['player-performance', 'performance'],
  'scripts/compare-ride-rendering.mjs': ['player-performance', 'performance'],
  'scripts/lib/performance-budget.mjs': ['player-performance', 'performance'],
})) testFiles.set(file, ids);

const fixtureTests = [
  [/\/campus-architecture-5\.json$/, ['runtime-parity', 'assets']],
  [/\/next-generation-control\.json$/, ['map-assets-perf', 'player-performance', 'performance']],
  [/\/(?:harbor-ugc|riverworks-ugc|map-author-budget)\.json$/, ['map-packages', 'map-contract-browser', 'map-handoff-browser']],
  [/\/(?:map-registration|map-registered-regression|harbor-map)\.[^/]+$/, ['maps', 'map-registration']],
  [/\/map-regression\.json$/, ['maps', 'browser']],
  [/\/map-assets-[^/]+\.json$/, ['assets', 'map-assets-perf']],
  [/\/rider-skin-[^/]+\.json$/, ['rider-skins']],
  [/\/(?:runtime-baseline|ride-controls-[^/]+)\.json$/, ['runtime-parity', 'ride-controls']],
  [/\/district-chase-[^/]+\.json$/, ['district-chase']],
  [/\/career-placeholder\.json$/, ['career']],
  [/\/hardware-perf\.json$/, ['player-performance', 'performance']],
];

function matchesAfterRedacting(before, after, line) {
  return before !== null && after !== null && line.test(before) && line.test(after) &&
    before.replace(line, '') === after.replace(line, '');
}

function packageHasOnlyVersionChange(file, before, after) {
  if (before === null || after === null) return false;
  const oldPackage = JSON.parse(before);
  const nextPackage = JSON.parse(after);
  const from = oldPackage.version;
  const to = nextPackage.version;
  if (!version.test(from) || !version.test(to) || from === to) return false;
  oldPackage.version = to;
  if (file === 'package-lock.json') {
    if (oldPackage.packages?.['']?.version !== from || nextPackage.packages?.['']?.version !== to) return false;
    oldPackage.packages[''].version = to;
  }
  return isDeepStrictEqual(oldPackage, nextPackage);
}

function versionOnly(file, files, read) {
  if (file === 'package.json' || file === 'package-lock.json') {
    return packageHasOnlyVersionChange(file, ...read(file));
  }
  if (file !== 'server/server.mjs' || !files.includes('package.json')) return false;
  const [before, after] = read(file);
  const [oldPackage, nextPackage] = read('package.json');
  return before !== null && after !== null &&
    packageHasOnlyVersionChange('package.json', oldPackage, nextPackage) &&
    before.includes(saveHistory) &&
    before.replace(saveHistory, saveHistory + "'" + JSON.parse(oldPackage).version + "',") === after;
}

export function planVerification(files, read = () => [null, null], { release = false, full = false } = {}) {
  const modules = new Set();
  const selected = new Set();
  const windows = new Set();
  const unknown = [];
  function selectSource(entry) {
    for (const id of entry.source) selected.add(id);
    for (const id of entry.windows) windows.add(id);
  }
  let sourceChanged = false;
  let lint = false;
  for (const file of files) {
    if (docsOrConfig.test(file) || planFiles.has(file) || versionOnly(file, files, read)) continue;
    if (lintSettings.test(file)) {
      lint = true;
      if (!release) selected.add('lint-rules');
      continue;
    }
    const test = testFiles.get(file) ??
      (file.startsWith('scripts/fixtures/') ? fixtureTests.find(([path]) => path.test(file))?.[1] : undefined);
    // A verifier can also be an input to other checks declared in verification-modules.mjs.
    if (test && !release) {
      modules.add('verifier');
      for (const id of test) if (id !== 'hygiene') selected.add(id);
    }

    const packListOnly = file === 'scripts/build-manifest.mjs' && matchesAfterRedacting(...read(file), packList);
    const owners = packListOnly ?
      verificationModules.filter(entry => ['map-packs', 'published-maps'].includes(entry.name)) :
      [...verificationModules, ...developmentModules].filter(entry => entry.paths.test(file));
    if (owners.length === 0) {
      if (!test && !file.startsWith('.github/')) unknown.push(file);
      continue;
    }
    sourceChanged ||= activeCode.test(file);
    lint ||= owners.some(entry => developmentModules.includes(entry) || entry.name === 'verification-summary');
    for (const entry of owners) {
      modules.add(entry.name);
      if (release) {
        for (const id of entry.release) selected.add(id);
      } else selectSource(entry);
    }
  }

  const useFull = full || unknown.length > 0;
  if (useFull) {
    if (!release) {
      for (const id of staticChecks) if (!['hygiene', 'desktop-start'].includes(id)) selected.add(id);
      for (const entry of verificationModules) selectSource(entry);
    } else {
      for (const id of releaseBrowserChecks) selected.add(id === 'four-player' ? 'multiplayer-host' : id);
    }
  }
  const ids = distinctChecks(allChecks.filter(id => selected.has(id)));
  const hosted = ids.filter(id => !localPerformanceChecks.has(id));
  return {
    modules: [...modules],
    unknown,
    full: useFull,
    lint: !release && (lint || sourceChanged || useFull),
    build: !release && (sourceChanged || useFull || hosted.some(id => checks[id].build)),
    tools: !release && (lint || sourceChanged || useFull || hosted.some(id => checks[id].build || checks[id].tools)),
    node: hosted.filter(id => !checks[id].browser),
    browser: hosted.filter(id => checks[id].browser),
    windows: allChecks.filter(id => windows.has(id) && !localPerformanceChecks.has(id)),
    localPerformance: ids.filter(id => localPerformanceChecks.has(id)),
  };
}

function readAt(ref, file) {
  try {
    return ref ? git('show', ref + ':' + file) : readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  } catch (error) {
    if (error.status === 128 || error.code === 'ENOENT') return null;
    throw error;
  }
}

async function latestPublishedBase(target) {
  const { GH_TOKEN, GITHUB_API_URL, GITHUB_REPOSITORY } = process.env;
  const response = await fetch(GITHUB_API_URL + '/repos/' + GITHUB_REPOSITORY + '/releases/latest', {
    headers: { accept: 'application/vnd.github+json', ...(GH_TOKEN ? { authorization: 'Bearer ' + GH_TOKEN } : {}) },
    signal: AbortSignal.timeout(15_000),
    redirect: 'error',
  });
  if (response.status === 404) return undefined;
  if (!response.ok) throw Error('Latest release lookup returned HTTP ' + response.status);
  const { tag_name: tag, target_commitish: source } = await response.json();
  if (!releaseTag.test(tag) || !commitHash.test(source)) return undefined;
  if (git('rev-parse', 'refs/tags/' + tag + '^{commit}').trim() !== source) {
    throw Error('Published release and tag disagree');
  }
  try {
    git('merge-base', '--is-ancestor', source, target);
  } catch (error) {
    if (error.status === 1) return undefined;
    throw error;
  }
  return source;
}

// Both the CI job and local --changed must account for deleted, renamed and untracked files.
function gitScope(base, target, release, full) {
  let files = [];
  if (base) {
    if (!commitHash.test(base)) throw Error('Invalid comparison commit');
    files = git('diff', '--no-renames', '--name-only', '-z', base, ...(target ? [target] : []), '--').split('\0').filter(Boolean);
    if (!release) {
      const directives = git('diff', '--name-only', '-z', '--diff-filter=M', '-G@ts-check', base, ...(target ? [target] : []),
        '--', 'src/*.js', 'src/*.cjs', 'server/*.cjs', 'server/*.mjs', 'scripts/*.mjs').split('\0').filter(Boolean);
      checkTypeDirectives(directives, file => [readAt(base, file), readAt(target, file)]);
    }
    if (!target) files.push(...git('ls-files', '--others', '--exclude-standard', '-z').split('\0').filter(Boolean));
  }
  const plan = planVerification(files, file => [readAt(base, file), readAt(target, file)], {
    release, full: !base || full,
  });
  return { base, files, plan };
}

/** @param {string} [ref] */
export function workTreeScope(ref = 'HEAD') {
  if (!ref) throw Error('Provide a Git base for the local work tree');
  return gitScope(git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}').trim(), undefined, false, false);
}

/**
 * Keep small diffs in one process. Large plans fan out by independent suites
 * so a failing group can be rerun without replaying unrelated simulations.
 * @param {string[]} node @returns {{suite:string, checks:string[]}[]}
 */
export function sourceBatches(node) {
  if (node.length < 16) return [{suite:'source', checks:node}];
  const suites = new Map();
  for (const id of node) {
    const suite = /^(?:yuehai(?:-|$)|bloomsbury$|six-hlod$)/.test(id) ? 'cities' :
      /^(?:campus|whut|dynamic-campus$)/.test(id) ? 'campuses' :
      /^(?:map|assets?$|asset-authoring$|tai-tam-tuk$|render-visibility$)/.test(id) ? 'maps' : 'source';
    if (!suites.has(suite)) suites.set(suite, []);
    suites.get(suite).push(id);
  }
  return Array.from(suites, ([suite, checks]) => ({suite, checks}));
}

async function main() {
  const started = Math.floor(Date.now() / 1000);
  const args = process.argv.slice(2);
  const local = args.find(arg => arg.startsWith('--base='))?.slice('--base='.length);
  const tag = process.env.FORZERO_RELEASE_TAG;
  let base = process.env.FORZERO_PR_BASE;
  let target = 'HEAD';
  if (local !== undefined) {
    if (!local || tag) throw Error('Provide a Git base for the local work tree');
    base = git('rev-parse', '--verify', '--end-of-options', local + '^{commit}').trim();
    target = undefined;
  } else if (tag) {
    if (!releaseTag.test(tag)) throw Error('Invalid release tag');
    target = git('rev-parse', 'refs/tags/' + tag + '^{commit}').trim();
    base = await latestPublishedBase(target);
  }
  const { plan } = gitScope(base, target, Boolean(tag), args.includes('--full'));
  console.log('Verification plan for ' + (target ?? 'working tree') + ' against ' + (base ?? 'no known baseline'));
  console.log(JSON.stringify(plan, null, 2));
  const output = process.env.GITHUB_OUTPUT;
  if (output) {
    const sessions = browserJobs(plan.browser);
    const batches = sourceBatches(plan.node);
    const budget = tag ? 20 : plan.full || plan.node.length >= 16 || plan.browser.length >= 8 ? 15 : 5;
    appendFileSync(output, 'started=' + started + '\nbudget=' + budget + '\n');
    appendFileSync(output, 'browser=' + JSON.stringify(sessions) + '\n');
    appendFileSync(output, 'batches=' + JSON.stringify(batches) + '\n');
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, [
        '### 验证计划',
        `目标 ${budget} 分钟 · Node ${plan.node.length} 项 · 浏览器 ${plan.browser.length} 项分为 ${sessions.length} 组 · Windows ${plan.windows.length} 项`,
        plan.full ? `全量检查，${plan.unknown.length} 个未登记路径。详见选测日志。` : '按变更文件选测。',
        '',
      ].join('\n'));
    }
    for (const name of ['node', 'windows', 'build', 'lint', 'tools']) {
      appendFileSync(output, name + '=' + JSON.stringify(plan[name]) + '\n');
    }
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main();
