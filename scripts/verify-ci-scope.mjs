import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { planVerification } from './ci-scope.mjs';
import { checks } from './verification-catalog.mjs';
import { verificationModules } from './verification-modules.mjs';

const root = resolve(import.meta.dirname, '..');
const ids = plan => [...plan.node, ...plan.browser, ...plan.windows].sort();
const filePlan = (files, inputs = {}, options) => planVerification(files, file => inputs[file] ?? [null, null], options);
const planned = (files, expected, options) => {
  const plan = filePlan(files, {}, options);
  assert.equal(plan.full, false, files.join(', '));
  assert.deepEqual(ids(plan), expected.sort(), files.join(', '));
  return plan;
};

planned(['README.md', '.github/workflows/release.yml', 'scripts/verify-ci-scope.mjs'], []);
assert.equal(planned(['eslint.config.mjs'], []).lint, true);
planned(['src/ui/audio.js'], ['ride-audio']);
planned(['scripts/verify-ride-audio.mjs'], ['ride-audio']);
planned(['src/ride/skin-animation.js', 'scripts/fixtures/rider-skin-quarry-models.json'], ['rider-skins']);
planned(['src/world/maps/shunde2/layout.js'], ['maps-shunde2']);
planned(['src/world/maps/packs/grey-ridge-quarry.json'], ['map-packages']);
assert.equal(planned(['src/world/maps/packs/new-map.json'], ['map-packages']).build, false);
planned(['src/world/maps/packs/new-map.json'], ['map-published-browser'], { release: true });
planned(['src/world/maps/packs/grey-ridge-quarry.json'], ['map-quarry-browser'], { release: true });
planned(['src/world/maps/packs/grey-ridge-quarry.json', 'src/ui/audio.js'], ['map-packages', 'ride-audio']);
planned(['server/route-rules.cjs'], ['online', 'multiplayer-network']);
planned(['src/ui/save-sync.js'], ['personal-results', 'save', 'desktop-start']);
planned(['src/ride/physics.js'], ['terrain-transition', 'ride-controls', 'deterministic-race', 'runtime-parity']);
planned(['src/ui/audio.js', 'scripts/verify-map-packages.mjs'], [], { release: true });
assert.deepEqual(planned(['src/ride/physics.js'], ['browser'], { release: true }).localPerformance, ['player-performance']);
assert.deepEqual(planned(['src/render/webgl-renderer.js'], ['browser-startup'], { release: true }).localPerformance,
  ['player-performance', 'performance']);
assert.deepEqual(planned(['scripts/verify-performance.mjs'], []).localPerformance, ['performance']);
assert.deepEqual(planned(['scripts/fixtures/hardware-perf.json'], []).localPerformance, ['player-performance', 'performance']);
planned(['server/route-rules.cjs'], ['map-author-editor','multiplayer-host'], { release: true });
planned(['src/ui/map-author-editor.html'], ['map-author-editor','map-contract-browser','map-handoff-browser','map-quarry-browser'], { release:true });
planned(['src/ui/settings-dialog.js', 'src/ui/app.js'], ['browser', 'deterministic-race', 'multiplayer-network', 'save']);
assert.equal(planned(['src/world/assets/quarry-block.js'], ['assets', 'maps', 'maps-shunde2', 'map-assets-perf', 'map-packages']).lint, true);

for (const file of ['src/future-module/new-contract.js', 'scripts/build.mjs']) {
  const fallback = filePlan([file]);
  assert.deepEqual(fallback.unknown, [file]);
  assert.equal(fallback.full, true);
  assert.ok(fallback.node.includes('runtime-parity') && fallback.browser.includes('browser'));
}
const full = filePlan([], {}, { full: true, release: true });
assert.equal(full.full, true);
assert.equal(full.browser.length, 8);
assert.ok(full.browser.includes('ride-audio') && full.browser.includes('map-package-browser'));
assert.deepEqual(full.localPerformance, ['player-performance', 'performance']);
assert.ok(full.localPerformance.every(id => !ids(full).includes(id)));

const versionFiles = ['package.json', 'package-lock.json', 'server/server.mjs'];
const compatible = {
  'package.json': ['{"version":"3.0.2","scripts":{"test":"a"}}', '{"version":"3.0.3","scripts":{"test":"a"}}'],
  'package-lock.json': [
    '{"version":"3.0.2","packages":{"":{"version":"3.0.2"},"node_modules/a":{"version":"1.0.0"}}}',
    '{"version":"3.0.3","packages":{"":{"version":"3.0.3"},"node_modules/a":{"version":"1.0.0"}}}',
  ],
  'server/server.mjs': [
    "const desktopSaveVersions = ['3.0.1','3.0.0'];\nconst flag = true;",
    "const desktopSaveVersions = ['3.0.2','3.0.1','3.0.0'];\nconst flag = true;",
  ],
};
assert.deepEqual(ids(filePlan(versionFiles, compatible)), []);
assert.deepEqual(ids(filePlan(versionFiles, compatible, { release: true })), []);
assert.ok(ids(filePlan(['scripts/build.mjs'])).includes('release-staging'));
for (const file of versionFiles) {
  const [before, after] = compatible[file];
  const changed = file.endsWith('.json') ? after.replace('"1.0.0"', '"2.0.0"').replace('"test":"a"', '"test":"b"') :
    after.replace('flag = true', 'flag = false');
  assert.ok(ids(filePlan(versionFiles, { ...compatible, [file]: [before, changed] })).length > 0, file);
  assert.ok(ids(filePlan(versionFiles, { ...compatible, [file]: [before, null] })).length > 0, file + ' removed');
}

const manifest = 'scripts/build-manifest.mjs';
const mapList = "export const releaseMapPacks = Object.freeze(['grey-ridge-quarry.json']);";
const expanded = "export const releaseMapPacks = Object.freeze(['grey-ridge-quarry.json', 'new-map.json']);";
assert.deepEqual(ids(filePlan([manifest], { [manifest]: [mapList, expanded] })), ['map-packages']);
assert.deepEqual(ids(filePlan([manifest], { [manifest]: [mapList, expanded] }, { release: true })), ['map-published-browser']);
assert.ok(ids(filePlan([manifest], { [manifest]: [mapList, expanded + '\notherChange();'] })).includes('release-staging'));

for (const { name, source, release, windows } of verificationModules) {
  for (const id of [...source, ...release, ...windows]) assert.ok(Object.hasOwn(checks, id), name + ': ' + id);
  for (const id of release) assert.ok(checks[id].browser, name + ' release checks must consume the release build');
}
for (const [id, check] of Object.entries(checks)) assert.ok(existsSync(resolve(root, check.args[0])), id + ' has no entry point');
const runner = ['scripts/verify-all.mjs', '--skip-build', '--dry-run'];
const dryRun = (...options) => JSON.parse(execFileSync(process.execPath, [...runner, ...options], { cwd: root, encoding: 'utf8' }));
assert.deepEqual(dryRun('--check=ride-audio').map(step => step.id), ['ride-audio']);
assert.deepEqual(dryRun('--checks=player-performance,performance').map(step => step.id), full.localPerformance);
assert.deepEqual(dryRun('--module=skins').map(step => step.id), ['rider-skins','browser']);
assert.equal(dryRun('--fast').length, 22);
assert.equal(dryRun('--e2e').length, 10);
assert.equal(dryRun().length, 35);
assert.deepEqual(dryRun('--e2e', '--e2e-check=four-player')[0].args, checks['multiplayer-host'].args);
for (const option of ['--check=invalid', '--module=invalid', '--cehck=ride-audio']) {
  assert.notEqual(spawnSync(process.execPath, [...runner, option], { cwd: root }).status, 0);
}
console.log('Verification module ownership, changed-file plans, release boundaries, and legacy entry points passed.');
