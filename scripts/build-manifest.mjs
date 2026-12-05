import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const buildManifestName = 'build-manifest.json';
export const releaseMapPacks = Object.freeze(['grey-ridge-quarry.json', 'willow-lock-crossing.json']);
export const releaseMapDirectory = 'src/world/maps/packs';
const versionToken = '{{FORZERO_BUILD_VERSION}}';
const idToken = '{{FORZERO_BUILD_ID}}';

export function buildIdentity({ version }) {
  assert(typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version), 'Invalid version in package.json');
  return { version, id: version, label: version };
}

export function stampBuildIdentity(template, { id, label }, { labels, ids = 0, file }) {
  assert(template.split(versionToken).length === labels + 1 && template.split(idToken).length === ids + 1,
    `Unexpected build version markers in ${file}`);
  return template.replaceAll(versionToken, label).replaceAll(idToken, id);
}

export function mobileBuildFile({ id }, release) {
  if (release) return `forzero-budget-mobile-${id}.html`;
  return 'forzero-budget-mobile.html';
}

export function describeBuildFile(directory, file) {
  const content = readFileSync(join(directory, file));
  return { file, bytes:content.length, sha256:createHash('sha256').update(content).digest('hex') };
}

export function readSourceCommit(value) {
  if (value === undefined) return null;
  assert(typeof value === 'string' && /^[a-f0-9]{40}$/.test(value), 'Expected a full source commit SHA');
  return value;
}

export function readBuildManifest(directory, pkg) {
  const build = buildIdentity(pkg);
  const manifest = JSON.parse(readFileSync(join(directory, buildManifestName), 'utf8'));
  assert(manifest.version === build.version && (manifest.buildId ?? manifest.version) === build.id &&
    ['development','release'].includes(manifest.kind), `Expected a completed build manifest for ${build.id}. Run the build again.`);
  assert.equal(manifest.mobile?.file, mobileBuildFile(build, manifest.kind === 'release'), 'Unexpected mobile build path');
  if (manifest.sourceCommit != null) readSourceCommit(manifest.sourceCommit);
  return manifest;
}

export function checkBuildFile(directory, entry) {
  const actual = describeBuildFile(directory,entry.file);
  assert(actual.bytes>0 && actual.bytes===entry.bytes && actual.sha256===entry.sha256,
    `Build file does not match its manifest: ${entry.file}`);
  return actual;
}
