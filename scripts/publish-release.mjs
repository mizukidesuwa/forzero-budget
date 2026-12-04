import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { checkBuildFile, describeBuildFile, readSourceCommit, releaseMapPacks } from './build-manifest.mjs';

const directory = process.argv[2];
const repository = process.env.GITHUB_REPOSITORY;
const tag = process.env.FORZERO_RELEASE_TAG ?? (process.env.GITHUB_REF_TYPE === 'tag' ? process.env.GITHUB_REF_NAME : null);
const token = process.env.GH_TOKEN;
assert.ok(directory && /^[\w.-]+\/[\w.-]+$/.test(repository ?? '') && token &&
  /^v\d+\.\d+\.\d+$/.test(tag ?? ''), 'Expected a tagged GitHub Actions release');
const api = 'https://api.github.com/repos/' + repository;
const manifest = JSON.parse(readFileSync(join(directory, 'MANIFEST.json'), 'utf8'));
assert.equal(tag, 'v' + manifest.version);
const commit = readSourceCommit(manifest.sourceCommit);
assert.ok(commit, 'The staged assets must identify the source commit');
const references = execFileSync('git', ['ls-remote', '--tags', 'origin', 'refs/tags/' + tag, 'refs/tags/' + tag + '^{}'],
  { encoding: 'utf8' }).trim().split('\n').map(line => line.trim().split('\t'));
const ref = references.find(([, name]) => name?.endsWith('^{}')) ?? references[0];
assert.equal(ref?.[0], commit, 'The release tag must name the exact tested source commit');

const expectedFiles = [
  `forzero-budget-${manifest.version}.zip`,
  `forzero-budget-windows-x64-${manifest.version}.zip`,
  `forzero-budget-mobile-${manifest.version}.html`,
  `forzero-map-author-kit-${manifest.version}.zip`,
  ...releaseMapPacks,
];
assert.deepEqual(manifest.artifacts.map(({ file }) => file).sort(), expectedFiles.sort());
const artifacts = manifest.artifacts.map(item => checkBuildFile(directory, item));
const sums = artifacts.map(asset => `${asset.sha256} *${asset.file}\n`).join('');
assert.equal(readFileSync(join(directory, 'SHA256SUMS.txt'), 'utf8'), sums);
const attachments = new Map([...artifacts, ...['SHA256SUMS.txt', 'MANIFEST.json', 'RELEASE-NOTES.md'].map(file => describeBuildFile(directory, file))]
  .map(item => [item.file, item]));

async function request(url, { method = 'GET', json, upload } = {}) {
  const response = await fetch(url, {
    method,
    redirect: 'error',
    headers: {
      accept: 'application/vnd.github+json',
      authorization: 'Bearer ' + token,
      'x-github-api-version': '2026-03-10',
      ...(upload ? { 'content-type': 'application/octet-stream' } : json ? { 'content-type': 'application/json' } : {}),
    },
    body: upload ?? (json ? JSON.stringify(json) : undefined),
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw Error(`GitHub ${method} ${new URL(url).pathname} returned ${response.status}: ${detail.message ?? response.statusText}`);
  }
  return response.status === 204 ? null : response.json();
}

async function findRelease() {
  for (let page = 1; ; page++) {
    const releases = await request(api + '/releases?per_page=100&page=' + page);
    const match = releases.find(release => release.tag_name === tag);
    if (match || releases.length < 100) return match;
  }
}

function checkAttachment(asset) {
  const expected = attachments.get(asset.name);
  assert.ok(expected && asset.state === 'uploaded' && asset.size === expected.bytes &&
    asset.digest === 'sha256:' + expected.sha256, 'Release asset conflict: ' + asset.name);
}

let release = await findRelease();
if (!release) {
  release = await request(api + '/releases', { method: 'POST', json: {
    tag_name: tag, target_commitish: commit, name: 'FORZERO: BUDGET ' + tag,
    body: readFileSync(join(directory, 'RELEASE-NOTES.md'), 'utf8'), draft: true,
  } });
}
if (/^[a-f0-9]{40}$/.test(release.target_commitish)) {
  assert.equal(release.target_commitish, commit, 'Release commit conflict');
}
for (const asset of release.assets) checkAttachment(asset);
if (release.draft) {
  const uploaded = new Set(release.assets.map(({ name }) => name));
  const upload = new URL(release.upload_url.split('{')[0]);
  assert.ok(upload.protocol === 'https:' && upload.hostname === 'uploads.github.com', 'Unexpected GitHub upload URL');
  for (const file of attachments.keys()) {
    if (uploaded.has(file)) continue;
    assert.equal(file, basename(file));
    upload.searchParams.set('name', file);
    const asset = await request(upload, { method: 'POST', upload: readFileSync(join(directory, file)) });
    checkAttachment(asset);
  }
  release = await request(api + '/releases/' + release.id, { method: 'PATCH', json: { draft: false } });
}
assert.equal(release.assets.length, attachments.size);
for (const asset of release.assets) checkAttachment(asset);
console.log(release.html_url + ' · assets and source commit verified');
