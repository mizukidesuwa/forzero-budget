import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const version = /^\d+\.\d+\.\d+$/;
const commitHash = /^[a-f0-9]{40}$/;
const releaseTag = /^v\d+\.\d+\.\d+$/;
const ciFiles = new Set([
  'scripts/ci-scope.mjs', 'scripts/verify-ci-scope.mjs', 'scripts/verify-hygiene.mjs',
  'scripts/verify-reviewed-source.mjs',
]);
const docsOrConfig = /^(?:[^/]+\.md|\.github\/.*|\.editorconfig|\.gitignore|LICENSE|server\/README\.md|server\/sound-readme\.txt|src\/world\/maps\/[^/]+\.md)$/;
const mapPack = /^src\/world\/maps\/packs\/[^/]+\.json$/;
const mapAsset = /^(?:src\/world\/assets\/.*|src\/data\/map-(?:assets|authoring)\.js)$/;
const mapTools = /^(?:scripts\/(?:build-map-author-kit|verify-map-packages)\.mjs)$/;
const packList = /^export const releaseMapPacks = Object\.freeze\(\[(?:'(?:[\w.-]+\.json)'(?:, )?)*\]\);$/m;
const buildVersion = /^export const VERSION = '\d+\.\d+\.\d+';$/m;
const saveHistory = "const desktopSaveVersions = [";
const scopeOrder = ['repository', 'map-packs', 'map-assets', 'runtime'];
const browserVerifiers = new Map([
  ['scripts/verify-browser.mjs', 'browser'],
  ['scripts/verify-four-player.mjs', 'multiplayer'],
  ['scripts/verify-budget-browser.mjs', 'budget-browser'],
  ['scripts/verify-map-registration.mjs', 'harbor-browser'],
  ['scripts/verify-career-browser.mjs', 'career-browser'],
  ['scripts/verify-ride-audio.mjs', 'ride-audio'],
  ['scripts/verify-player-performance.mjs', 'player-performance'],
  ['scripts/verify-performance.mjs', 'performance'],
]);

export function selectBrowserChecks(files, scope) {
  const checks = scope === 'runtime' ? ['browser', 'multiplayer'] : [];
  for (const file of files) {
    if (browserVerifiers.has(file)) checks.push(browserVerifiers.get(file));
  }
  return [...new Set(checks)];
}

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
    if (oldPackage.packages?.['']?.version !== from ||
        nextPackage.packages?.['']?.version !== to) return false;
    oldPackage.packages[''].version = to;
  }
  return isDeepStrictEqual(oldPackage, nextPackage);
}

export function checkScope(files, readChanged, { publishedBase = false } = {}) {
  const scopes = files.map(file => {
    // Release comparisons use the published game as the baseline. Test scripts run on PRs.
    if (publishedBase && /^scripts\/verify-[^/]+\.mjs$/.test(file)) return 'repository';
    if (mapAsset.test(file)) return 'map-assets';
    if (mapPack.test(file) || mapTools.test(file)) return 'map-packs';
    if (docsOrConfig.test(file) || ciFiles.has(file) || browserVerifiers.has(file)) return 'repository';

    if (file === 'package.json' || file === 'package-lock.json') {
      if (packageHasOnlyVersionChange(file, ...readChanged(file))) return 'repository';
    } else if (file === 'scripts/build.mjs') {
      if (matchesAfterRedacting(...readChanged(file), buildVersion)) return 'repository';
    } else if (file === 'scripts/build-manifest.mjs') {
      if (matchesAfterRedacting(...readChanged(file), packList)) return 'map-packs';
    } else if (file === 'server/server.mjs' && files.includes('package.json')) {
      const [before, after] = readChanged(file);
      const [oldPackage, nextPackage] = readChanged('package.json');
      if (before !== null && after !== null &&
          packageHasOnlyVersionChange('package.json', oldPackage, nextPackage) &&
          before.includes(saveHistory) &&
          before.replace(saveHistory, saveHistory + "'" + JSON.parse(oldPackage).version + "',") === after) {
        return 'repository';
      }
    }
    return 'runtime';
  });
  return scopeOrder.findLast(scope => scopes.includes(scope)) ?? 'repository';
}

function readAt(ref, file) {
  try {
    return git('show', ref + ':' + file);
  } catch (error) {
    if (error.status === 128) return null;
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
  if (!response.ok) throw Error('Latest release lookup returned HTTP ' + response.status);
  const { tag_name: tag, target_commitish: source } = await response.json();
  if (!releaseTag.test(tag) || !commitHash.test(source)) throw Error('Latest release lacks a recorded source commit');
  if (git('rev-parse', 'refs/tags/' + tag + '^{commit}').trim() !== source) {
    throw Error('Published release and tag disagree');
  }
  git('merge-base', '--is-ancestor', source, target);
  return source;
}

async function main() {
  const tag = process.env.FORZERO_RELEASE_TAG;
  let base = process.env.FORZERO_PR_BASE;
  let target = 'HEAD';
  if (tag) {
    base = undefined;
    if (!releaseTag.test(tag)) throw Error('Invalid release tag');
    target = git('rev-parse', 'refs/tags/' + tag + '^{commit}').trim();
    try {
      base = await latestPublishedBase(target);
    } catch (error) {
      console.log('Full release checks selected. ' + error.message);
    }
  }
  let scope = 'runtime';
  let files = [];
  if (base) {
    if (!commitHash.test(base)) throw Error('Invalid comparison commit');
    files = git('diff', '--no-renames', '--name-only', '-z', base, target).split('\0').filter(Boolean);
    scope = checkScope(files, file => [readAt(base, file), readAt(target, file)], { publishedBase: Boolean(tag) });
  }
  console.log('CI scope: ' + scope + ' (' + (base ?? 'full check requested') + ' → ' + target + ')');
  if (process.env.GITHUB_OUTPUT) {
    const browser = tag ? [] : selectBrowserChecks(files, scope);
    appendFileSync(process.env.GITHUB_OUTPUT, 'scope=' + scope + '\nbrowser=' + JSON.stringify(browser) + '\n');
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main();
