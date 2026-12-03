import assert from 'node:assert/strict';
import { checkScope, selectBrowserChecks } from './ci-scope.mjs';

const scopes = (files, changed = {}, options) =>
  checkScope(files, file => changed[file] ?? [null, null], options);

assert.equal(scopes([]), 'repository');
assert.equal(scopes(['README.md', '.github/workflows/release.yml', 'scripts/verify-hygiene.mjs']), 'repository');
assert.equal(scopes(['src/world/maps/packs/grey-ridge-quarry.json', 'CHANGELOG.md']), 'map-packs');
assert.equal(scopes(['scripts/verify-map-packages.mjs']), 'map-packs');
assert.equal(scopes(['src/world/maps/packs/new.json', 'src/world/assets/quarry-block.js']), 'map-assets');
assert.equal(scopes(['src/world/maps/packs/new.json', 'src/ride/physics.js']), 'runtime');
assert.equal(scopes(['src/world/maps/packs/unexpected.js']), 'runtime');
assert.equal(scopes(['server/server.mjs']), 'runtime');
assert.equal(scopes(['.gitattributes']), 'runtime');
assert.equal(scopes(['scripts/verify-ride-audio.mjs']), 'repository');
assert.deepEqual(selectBrowserChecks(['scripts/verify-ride-audio.mjs'], 'repository'), ['ride-audio']);
assert.deepEqual(selectBrowserChecks(['scripts/verify-four-player.mjs'], 'runtime'), ['browser', 'multiplayer']);
assert.deepEqual(selectBrowserChecks(['README.md'], 'repository'), []);
assert.deepEqual(selectBrowserChecks(['scripts/verify-player-performance.mjs'], 'map-packs'), ['player-performance']);
assert.equal(scopes(['scripts/verify-ride-audio.mjs'], {}, { publishedBase: true }), 'repository');

const versionFiles = ['package.json', 'package-lock.json', 'scripts/build.mjs', 'server/server.mjs'];
const compatible = {
  'package.json': ['{"version":"3.0.2","scripts":{"test":"a"}}', '{"version":"3.0.3","scripts":{"test":"a"}}'],
  'package-lock.json': [
    '{"version":"3.0.2","packages":{"":{"version":"3.0.2"},"node_modules/a":{"version":"1.0.0"}}}',
    '{"version":"3.0.3","packages":{"":{"version":"3.0.3"},"node_modules/a":{"version":"1.0.0"}}}',
  ],
  'scripts/build.mjs': ["export const VERSION = '3.0.2';\nconst flag = true;", "export const VERSION = '3.0.3';\nconst flag = true;"],
  'server/server.mjs': [
    "const desktopSaveVersions = ['3.0.1','3.0.0'];\nconst flag = true;",
    "const desktopSaveVersions = ['3.0.2','3.0.1','3.0.0'];\nconst flag = true;",
  ],
};
assert.equal(scopes(versionFiles, compatible), 'repository');

for (const file of versionFiles) {
  const [before, after] = compatible[file];
  const changedAfter = file.endsWith('.json') ? after.replace('"1.0.0"', '"2.0.0"').replace('"test":"a"', '"test":"b"') :
    after.replace('flag = true', 'flag = false');
  assert.equal(scopes(versionFiles, { ...compatible, [file]: [before, changedAfter] }), 'runtime', file);
  assert.equal(scopes(versionFiles, { ...compatible, [file]: [before, null] }), 'runtime', file + ' removed');
}

const manifest = 'scripts/build-manifest.mjs';
const mapList = "export const releaseMapPacks = Object.freeze(['grey-ridge-quarry.json']);";
const expanded = "export const releaseMapPacks = Object.freeze(['grey-ridge-quarry.json', 'new-map.json']);";
assert.equal(scopes([manifest], { [manifest]: [mapList, expanded] }), 'map-packs');
assert.equal(scopes([manifest], { [manifest]: [mapList, expanded + '\notherChange();'] }), 'runtime');
console.log('Verified CI scope for repository, standalone packs, shared assets, version updates, and runtime changes.');
