// @ts-check
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { release } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { buildManifestName } from '../build-manifest.mjs';

/** @param {Buffer|string} data */
export const sha = data => createHash('sha256').update(data).digest('hex');

/** @param {string} root */
export function inputIdentity(root) {
  /** @param {...string} args */
  const git = (...args) => execFileSync('git', args, {
    cwd: root, encoding: 'utf8', stdio: ['ignore','pipe','pipe'], maxBuffer: 16 * 1024 * 1024,
  });
  const common = {
    root, node: process.version, platform: process.platform, arch: process.arch, os: release(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    environment: sha(JSON.stringify([process.execArgv,Object.entries(process.env).filter(([name]) =>
      /^(?:FORZERO_|NODE_|LC_|TZ$|LANG$)/i.test(name)).sort()])),
  };
  try {
    if (resolve(git('rev-parse', '--show-toplevel').trim()) !== root) throw Error('No project worktree');
    const commit = git('rev-parse', 'HEAD').trim();
    const names = git('ls-files', '-z', '--cached', '--others', '--exclude-standard', '--',
      'src', 'server', 'scripts', 'lab', 'mobile', '.github', 'package*.json', 'eslint.config.mjs',
      'jsconfig.json', 'AGENTS.md', 'README.md', 'FORZERO-WORK-GUIDE.md', 'CHANGELOG.md', 'FORZERO-6.cmd');
    const tree = createHash('sha256');
    const locks = {};
    // Hash actual bytes, including unstaged changes. Never traverse archive, save or generated trees.
    for (const file of [...new Set(names.split('\0'))].sort()) {
      if (!file || /(^|\/)(?:save|node_modules|dist-v2|release|szu-litchi-dev|player-data\.json.*|HISTORY\.md|game\.js|szu-litchi-loop\.html|forzero-budget-.*)(?:\/|$)/i.test(file)) continue;
      const path = join(root, file);
      const stat = lstatSync(path, {throwIfNoEntry:false});
      if (stat && !stat.isFile()) throw Error('Unhashable input ' + file);
      const digest = stat ? sha(readFileSync(path)) : 'deleted';
      tree.update(file + '\0' + digest + '\0');
      if (file.endsWith('package-lock.json')) Object.assign(locks, { [file]:digest });
    }
    return { ...common, commit, tree: tree.digest('hex'), locks };
  } catch (error) {
    // Source exports may not have .git. They can be tested but never serve as a cache.
    return { ...common, tree:null, reason:String(error).slice(0, 240) };
  }
}

/** @param {string} root */
export function buildStamp(root) {
  const file = join(root, 'dist-v2', buildManifestName);
  return existsSync(file) ? sha(readFileSync(file)) : null;
}

// Only pure, source-only checks. No tools, GPU, browser, build, network or real-time checks.
const repeatable = new Set(['data-rules', 'properties', 'assets', 'maps-shunde2', 'maps-szu', 'map-assets-perf',
  'runtime-parity', 'ride-controls', 'runtime-architecture', 'deterministic-race', 'render-visibility']);

/** @param {string} directory @param {string} previous @param {ReturnType<typeof inputIdentity>} identity */
export function previousResults(directory, previous, identity) {
  const report = resolve(identity.root, previous);
  if (!/^[\w-]+[\\/]report\.json$/.test(relative(directory, report)) ||
      realpathSync(report) !== report) throw Error('Expected a local verification report.json');
  const data = JSON.parse(readFileSync(report, 'utf8'));
  if (data.schema !== 1 || data.status !== 'passed' || data.exitCode !== 0 || !data.stable ||
      !identity.tree || !isDeepStrictEqual(data.identity, identity) || !Array.isArray(data.results)) {
    throw Error('Cannot reuse an incomplete, changed or unverified run');
  }
  const valid = new Map();
  for (const row of data.results) {
    if (!repeatable.has(row.id) || row.status !== 'passed' || row.exitCode !== 0) continue;
    const file = join(dirname(report), row.id + '.log');
    if (realpathSync(file) !== file || !row.bytes || sha(readFileSync(file)) !== row.sha256) {
      throw Error('Missing or altered verification log for ' + row.id);
    }
    valid.set(row.id, file);
  }
  return valid;
}
