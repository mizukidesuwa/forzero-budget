import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { buildIdentity } from './build-manifest.mjs';

// Only the release link and distribution names belong to the current release.
// Historical versions elsewhere in the player's guide retain their meaning.
export function playerDownloads(readme, version) {
  const projected = readme
    .replace(/(下载 FORZERO )\d+\.\d+\.\d+(?= [^\n]*?\]\(https:\/\/github\.com\/[^)]+\/releases\/tag\/v)/g, (_, prefix) => prefix + version)
    .replace(/(\/releases\/download\/v)\d+\.\d+\.\d+(?=\/tai-tam-tuk\.json\))/g, (_, prefix) => prefix + version)
    .replace(/(forzero-(?:budget-(?:windows-x64-|mobile-)?|map-author-kit-)|\/releases\/tag\/v|Releases（`v)\d+\.\d+\.\d+/g,
      (_, prefix) => prefix + version);
  for (const name of [`下载 FORZERO ${version} `, `/releases/download/v${version}/tai-tam-tuk.json)`, `/releases/tag/v${version})`, `forzero-budget-${version}.zip`,
    `forzero-budget-windows-x64-${version}.zip`, `forzero-budget-mobile-${version}.html`,
    `forzero-map-author-kit-${version}.zip`]) {
    assert.ok(projected.includes(name), 'Missing player download in README: ' + name);
  }
  return projected;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = name => new URL('../' + name, import.meta.url);
  const read = name => readFileSync(file(name), 'utf8');
  const pkg = JSON.parse(read('package.json'));
  const { version } = buildIdentity(pkg);
  const readme = read('README.md');
  const published = readme.match(/\/releases\/tag\/v(\d+\.\d+\.\d+)\)/)?.[1];
  const previous = process.env.npm_old_version ?? published;
  buildIdentity({ version: previous });
  const updated = playerDownloads(readme, pkg.publishedVersion ?? version);
  if (previous !== version) {
    assert.ok(published === (pkg.publishedVersion ?? previous) || published === version, 'Unexpected README release tag');
    assert.deepEqual([previous, version].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })), [previous, version],
      'The next release must follow the previous version');
    const server = read('server/server.mjs');
    const prefix = 'const desktopSaveVersions = [';
    assert.equal(server.split(prefix).length, 2, 'Missing desktop save version list');
    if (!server.includes(prefix + "'" + previous + "'")) {
      writeFileSync(file('server/server.mjs'), server.replace(prefix, prefix + "'" + previous + "',"));
    }
  }
  if (updated !== readme) writeFileSync(file('README.md'), updated);
}
