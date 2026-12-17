import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { planVerification, sourceBatches } from './ci-scope.mjs';
import { browserJobs, browserPart, yuehaiViews } from './lib/ci-browser.mjs';
import { checkTypeDirectives } from './lib/source-contracts.mjs';
import { checks, distinctChecks, fastChecks, legacyBrowserChecks, localPerformanceChecks, releaseAllChecks, staticChecks } from './verification-catalog.mjs';
import { PERFORMANCE_BUDGET, assertPerformanceReport, isSoftwareRenderer } from './lib/performance-budget.mjs';
import { compareRides } from './lib/ride-comparison.mjs';
import { developmentModules, verificationModules } from './verification-modules.mjs';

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
for (const path of ['scripts/verify-summary.mjs','scripts/verify-all.mjs','scripts/lib/verification-inputs.mjs','scripts/lib/verification-summary.mjs']) {
  planned([path], ['verification-summary']);
  planned([path], [], {release:true});
}
planned(['src/core/platform.js'], ['save','personal-results','online','multiplayer-network','desktop-start']);
planned(['src/core/platform.js'], ['browser-startup','multiplayer-host','map-author-editor'], {release:true});
for (const file of ['lab/dashboard.js','scripts/score-six.mjs','scripts/verify-six.mjs','FORZERO-6.cmd']) {
  const scope = planned([file], ['six']);
  assert.ok(scope.build && scope.tools && scope.lint);
  assert.deepEqual(scope.localPerformance, ['player-performance','performance']);
  planned([file], [], {release:true});
}
planned(['AGENTS.md','FORZERO-WORK-GUIDE.md'], []);
planned(['scripts/lib/ci-browser.mjs'], ['verification-summary','browser','yuehai-browser','bloomsbury-browser']);
planned(['scripts/fixtures/phone-story.json'], ['phone','phone-browser']);
planned(['scripts/fixtures/whut-play.html','scripts/build-whut-preview.mjs'], ['whut','whut-browser']);
planned(['scripts/verify-whut-motion.mjs'], ['whut','whut-browser','touch-travel']);
planned(['scripts/sync-release-version.mjs'], ['release-staging','map-packages','desktop-start']);
planned(['src/race/chase-evade.js'], ['chase-blind','route-builder-chase','district-chase']);
planned(['src/ui/workshop-loadouts.js'], ['budget-challenge','browser','ui']);
planned(['scripts/lib/runtime-packages.mjs'], ['lint-rules']);
planned(['lab/smoke.mjs'],['six','six-preview']);
planned(['lab/verify-hlod.mjs'],['six','six-hlod']);
planned(['lab/transfers.mjs'],['six','six-preview']);
planned(['lab/physics/jolt.js'], ['six-physics']);
assert.equal(planned(['lab/art/bench.js'], ['six-art']).tools,true);
const mobile = planned(['mobile/package.json'], ['six-mobile']);
assert.ok(mobile.browser.includes('six-mobile') && mobile.build && mobile.tools);
planned(['lab/art/build.mjs','lab/physics/verify.mjs','mobile/verify.mjs'], ['six-art','six-physics','six-mobile']);
assert.deepEqual(checks['six-art'].args, ['lab/art/build.mjs']);
assert.deepEqual(checks['six-physics'].args, ['lab/physics/verify.mjs']);
assert.deepEqual(checks['six-mobile'].args, ['mobile/verify.mjs','--all']);
planned(['lab/preview.js'], ['six','six-art','six-physics']);
planned(['lab/package-lock.json'], ['six','six-art','six-physics']);
planned(['lab/art/build.mjs','lab/physics/jolt.js','mobile/verify.mjs'], [], {release:true});
assert.ok(!staticChecks.includes('six') && !releaseAllChecks.includes('six'));
for (const config of ['eslint.config.mjs', 'jsconfig.json', 'scripts/lib/source-contracts.mjs']) {
  const plan = planned([config], ['lint-rules']);
  assert.equal(plan.lint, true);
  assert.equal(plan.tools, true);
  assert.equal(plan.build, false);
  planned([config], [], { release:true });
}
assert.equal(planned(['scripts/verify-lint.mjs'], ['lint-rules']).tools, true);
assert.ok(fastChecks.includes('lint-rules'));
assert.ok(fastChecks.includes('properties') && fastChecks.includes('mutations'));
planned(['scripts/verify-properties.mjs'], ['properties','mutations']);
planned(['scripts/verify-mutations.mjs'], ['mutations']);
planned(['src/race/course-rules.js'], ['properties','mutations','route-builder-chase','map-registration']);
planned(['src/render/README.md', 'src/render/next-performance.md'], []);
planned(['src/runtime/PLAN.md', 'src/ui/README.md'], []);
planned(['src/data/interface.js'], ['data-rules','browser-startup','ui']);
planned(['src/race/feedback.js'], ['ride-audio','deterministic-race']);
const optIn = '// @ts-check\r\nexport const value = 1;';
const legacy = 'export const value = 2;';
checkTypeDirectives(['src/ui/view.js'], () => [legacy, optIn]);
checkTypeDirectives(['src/ui/view.js'], () => [optIn, optIn.replace('1', '2')]);
assert.throws(() => checkTypeDirectives(['src/ui/view.js'], () => [optIn, legacy]), /view\.js lost its/);
planned(['src/render/static-vertices.js', 'src/render/ground-cover.js'],
  ['assets', 'map-assets-perf', 'rider-skins', 'browser-startup', 'ride-presentation', 'render-visibility']);
planned(['scripts/lib/verify-lake-architecture.mjs'], ['assets', 'maps-shunde2']);
planned(['scripts/fixtures/campus-architecture-5.json'], ['runtime-parity', 'assets']);
assert.deepEqual(planned(['scripts/fixtures/next-generation-control.json'], ['map-assets-perf']).localPerformance,
  ['player-performance', 'performance']);
for (const path of ['scripts/compare-ride-rendering.mjs', 'scripts/lib/ride-comparison.mjs', 'scripts/lib/performance-budget.mjs']) {
  assert.deepEqual(planned([path], []).localPerformance, ['player-performance', 'performance']);
}
planned(['src/ui/audio.js'], ['ride-audio']);
planned(['scripts/verify-ride-audio.mjs'], ['ride-audio']);
planned(['src/ride/skin-animation.js', 'scripts/fixtures/rider-skin-quarry-models.json'], ['rider-skins']);
planned(['src/world/maps/shunde2/layout.js'], ['maps-shunde2']);
planned(['scripts/fixtures/deck-contract.mjs'], ['map-packages']);
const jsonOnlyPlan = planned(['src/world/maps/packs/new-map.json'], ['map-packages']);
assert.equal(jsonOnlyPlan.build, false);
assert.equal(jsonOnlyPlan.lint, false);
assert.equal(jsonOnlyPlan.tools, true, 'Checks importing build tools (e.g. map-packages -> esbuild) must request CI npm install');
planned(['src/world/maps/packs/new-map.json'], ['map-published-browser'], { release: true });
planned(['src/world/maps/packs/tai-tam-tuk.json'], ['map-packages','tai-tam-tuk','map-published-browser']);
planned(['scripts/generate-tai-tam-tuk.mjs'], ['tai-tam-tuk']);
planned(['scripts/generate-tai-tam-tuk.mjs'], ['map-published-browser'], { release: true });
planned(['.github/workflows/pages.yml'], []);
planned(['.github/workflows/pages.yml'], ['pages-pwa'], { release: true });
planned(['scripts/verify-pages-pwa.mjs'], ['pages-pwa'], { release: true });
planned(['scripts/verify-drafting-ai.mjs'], ['drafting-ai', 'deterministic-race']);
planned(['scripts/verify-drafting-ai.mjs'], ['ride-presentation'], { release: true });
const campusFile = 'scripts/verify-campuses.mjs';
const campusEntries = Object.keys(checks).filter(id => checks[id].args[0] === campusFile);
const campusVerifier = planned([campusFile], [...campusEntries, 'maps', 'map-assets-perf', 'runtime-parity']);
assert.equal(campusVerifier.build, true);
planned(['scripts/verify-campuses.mjs'], ['campus-browser'], { release: true });
planned(['src/world/maps/packs/tai-tam-tuk.json'], ['map-published-browser'], { release: true });
for (const file of ['src/entry.js', 'src/world/map-packages.js']) {
  for (const release of [false, true]) {
    assert.ok(filePlan([file], {}, { release }).browser.includes('map-published-browser'));
  }
}
planned(['scripts/fixtures/deck-contract.mjs'], ['map-lock-browser','career-browser','map-author-editor'], { release: true });
planned(['scripts/fixtures/deck-contract.mjs', 'src/ui/audio.js'], ['map-packages', 'ride-audio']);
planned(['server/route-rules.cjs'], ['online', 'multiplayer-network', 'properties', 'mutations']);
planned(['src/ui/save-sync.js'], ['personal-results', 'save', 'desktop-start']);
planned(['src/ride/physics.js'], ['terrain-transition', 'ride-controls', 'deterministic-race', 'runtime-parity']);
planned(['src/ui/audio.js', 'scripts/verify-map-packages.mjs'], [], { release: true });
assert.deepEqual(planned(['src/ride/physics.js'], ['browser'], { release: true }).localPerformance, ['player-performance']);
assert.deepEqual(planned(['src/render/webgl-renderer.js'], ['browser-startup', 'ride-presentation', 'touch-travel', 'mobile-lifecycle'], { release: true }).localPerformance,
  ['player-performance', 'performance']);
assert.deepEqual(planned(['scripts/verify-performance.mjs'], []).localPerformance, ['performance']);
assert.deepEqual(planned(['scripts/fixtures/hardware-perf.json'], []).localPerformance, ['player-performance', 'performance']);
planned(['server/route-rules.cjs'], ['map-author-editor','multiplayer-host'], { release: true });
planned(['scripts/assets.mjs','src/ui/asset-inspection.js'], ['asset-authoring']);
for (const file of ['src/ui/map-author-editor.html', 'src/ui/map-workshop-editor.js']) {
  planned([file], ['map-author-editor','map-contract-browser','map-handoff-browser','map-lock-browser','map-published-browser'], { release:true });
}
planned(['src/ui/settings-dialog.js', 'src/ui/app.js'], ['browser', 'ui', 'deterministic-race', 'multiplayer-network', 'save', 'mobile-lifecycle']);
planned(['src/ui/stage-modal-router.js'], ['runtime-architecture', 'browser-startup', 'ui']);
planned(['src/ui/stage-modal-router.js'], ['ui'], {release:true});
assert.equal(planned(['src/world/assets/quarry-block.js'], ['assets', 'asset-authoring', 'maps', 'maps-shunde2', 'map-assets-perf', 'map-packages']).lint, true);

const fullSource = filePlan([], {}, { full: true });
const largePlan = filePlan(['src/world/maps/bloomsbury.js','lab/verify-hlod.mjs','scripts/verify-whut-browser.mjs'], {}, {full:true});
for (const ids of [[], ['properties'], fullSource.node, largePlan.node]) {
  const batches = sourceBatches(ids);
  assert.deepEqual(batches.flatMap(batch => batch.checks).sort(), [...ids].sort(), 'Every Node check must be scheduled exactly once');
  assert.equal(new Set(batches.map(batch => batch.suite)).size, batches.length);
  if (ids.length < 16) assert.deepEqual(batches, [{suite:'source',checks:ids}]);
  else assert.ok(batches.length > 1 && batches.every(batch => batch.checks.length));
}
assert.deepEqual(sourceBatches(largePlan.node).map(batch => batch.suite).sort(), ['campuses','cities','maps','source']);
const registeredSource = verificationModules.flatMap(entry => entry.source);
const registeredWindows = verificationModules.flatMap(entry => entry.windows);
const sourceIds = [...fullSource.node, ...fullSource.browser, ...fullSource.localPerformance];
assert.deepEqual(distinctChecks([...sourceIds, ...registeredSource]), sourceIds,
  'Full source plan must cover every source check in verification-modules.mjs');
assert.deepEqual([...fullSource.windows].sort(), [...new Set(registeredWindows)].sort());
assert.ok(fullSource.node.includes('maps-shunde2'));
assert.ok(fullSource.windows.includes('desktop-start') && !fullSource.node.includes('desktop-start'));
assert.ok(fullSource.browser.includes('multiplayer-network') && !fullSource.browser.includes('browser-startup'));
assert.ok(fullSource.browser.includes('map-published-browser') && fullSource.browser.includes('ui'));
assert.ok(fullSource.lint && fullSource.tools && fullSource.build);
for (const file of ['src/future-module/new-contract.js', 'scripts/build.mjs', 'SIX.json']) {
  const fallback = filePlan([file]);
  assert.deepEqual(fallback.unknown, [file]);
  assert.equal(fallback.full, true);
  assert.ok(fallback.node.includes('runtime-parity') && fallback.browser.includes('browser'));
  assert.deepEqual(ids(fallback), ids(fullSource), file + ' must trigger the full source plan');
}
const full = filePlan([], {}, { full: true, release: true });
assert.equal(full.full, true);
const registeredRelease = verificationModules.flatMap(entry => entry.release);
const expectedBrowsers = distinctChecks([...legacyBrowserChecks, ...registeredRelease])
  .filter(id => !localPerformanceChecks.has(id))
  .map(id => id === 'four-player' ? 'multiplayer-host' : id).sort();
assert.deepEqual([...full.browser].sort(), expectedBrowsers, 'Full CI release must cover focused release checks');
assert.ok(full.browser.includes('multiplayer-host') && !full.browser.includes('four-player'));
const unknownRelease = filePlan(['src/future-module/new-contract.js'], {}, { release: true });
assert.deepEqual(unknownRelease.browser, full.browser, 'Unknown paths require the same release coverage as a missing base');
assert.ok(full.browser.includes('mobile-lifecycle'));
planned(['src/ui/render-loop.js'],['mobile-lifecycle']);
assert.ok(full.browser.includes('touch-travel'));
planned(['src/core/sign-source.js'], ['browser-startup','ride-presentation','touch-travel'], {release:true});
assert.ok(full.browser.includes('phone-browser'));
planned(['src/ui/phone/shell.js'],['phone','career']);
planned(['src/ui/phone/shell.js'],['phone-browser','career-browser'],{release:true});
assert.ok(full.browser.includes('whut-browser'));
planned(['src/data/whut.js'], ['whut','whut-day','career','runtime-parity']);
planned(['src/data/whut.js'], ['whut-browser'], {release:true});
assert.ok(full.browser.includes('campus-browser'));
planned(['src/data/gdut.js','src/world/maps/zzu.js'], ['campuses','campus-activities','campus-routes','campus-rivals','maps','runtime-parity','map-assets-perf']);
planned(['src/world/maps/campuses/layout.js'], ['campus-browser'], {release:true});
assert.ok(full.browser.includes('ui'));
planned(['src/ui/course-preview.js'], ['browser-startup','ui']);
planned(['src/ui/course-trace.js','src/styles/launch.css'], ['browser-startup','ui']);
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
const mapList = "export const releaseMapPacks = Object.freeze([]);";
const expanded = "export const releaseMapPacks = Object.freeze(['new-map.json']);";
assert.deepEqual(ids(filePlan([manifest], { [manifest]: [mapList, expanded] })), ['map-packages']);
assert.deepEqual(ids(filePlan([manifest], { [manifest]: [mapList, expanded] }, { release: true })), ['map-published-browser']);
assert.ok(ids(filePlan([manifest], { [manifest]: [mapList, expanded + '\notherChange();'] })).includes('release-staging'));

for (const { name, source, release, windows } of [...verificationModules,...developmentModules]) {
  for (const id of [...source, ...release, ...windows]) assert.ok(Object.hasOwn(checks, id), name + ': ' + id);
  for (const id of release) assert.ok(checks[id].browser, name + ' release checks must consume the release build');
}
for (const [id, check] of Object.entries(checks)) assert.ok(existsSync(resolve(root, check.args[0])), id + ' has no entry point');
const runner = ['scripts/verify-all.mjs', '--skip-build', '--dry-run'];
const dryRun = (...options) => JSON.parse(execFileSync(process.execPath, [...runner, ...options], { cwd: root, encoding: 'utf8' }));
assert.deepEqual(browserJobs([]), []);
const split = {
  browser: ['mobile','desktop','launcher','display-desktop','display-mobile'],
  'yuehai-browser': ['ride','views-1','views-2','views-3'],
  'bloomsbury-browser': ['ride','gallery'],
};
for (const checks of [full.browser, fullSource.browser, ['ui', ...Object.keys(split)]]) {
  const jobs = browserJobs(checks);
  assert.deepEqual([...new Set(jobs.map(job => job.check))], checks);
  for (const check of checks) {
    assert.deepEqual(jobs.filter(job => job.check === check).map(job => job.part), split[check] ?? ['']);
  }
}
for (const {check,part} of browserJobs(Object.keys(split))) {
  const flag = '--part=' + part;
  assert.equal(browserPart(check, [flag]), part);
  assert.deepEqual(dryRun('--check=' + check, flag), [{id:check,args:[...checks[check].args,flag]}]);
  assert.throws(() => browserPart(check, [flag, flag]));
}
for (const count of [3, 59, 60, 61]) {
  const views = Array.from({length:count}, (_, i) => i);
  const groups = split['yuehai-browser'].slice(1).map(name => yuehaiViews(views, name));
  assert.deepEqual(groups.flat(), views, 'Every viewpoint must run once, in order');
  assert.ok(groups.every(group => group.length && group.length <= Math.ceil(count / 3)));
}
for (const args of [['--part=desktop'], ['--check=browser','--part='], ['--check=browser','--part=ride'],
  ['--checks=browser,ui','--part=mobile'], ['--check=ui','--part=desktop']]) {
  assert.notEqual(spawnSync(process.execPath,[...runner,...args],{cwd:root}).status, 0);
}
const checkNeedsTools = (entryPath, seen = new Set()) => {
  const fullPath = resolve(root, entryPath);
  if (seen.has(fullPath) || !existsSync(fullPath)) return false;
  seen.add(fullPath);
  const code = readFileSync(fullPath, 'utf8');
  for (const match of code.matchAll(/^\s*import\s+(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]|['"](scripts\/build-map-author-kit\.mjs)['"]/gm)) {
    const dep = match[1] ?? match[2];
    if (!dep.startsWith('.') && !dep.startsWith('node:')) return true;
    if (dep.startsWith('.') && checkNeedsTools(resolve(dirname(fullPath), dep), seen)) return true;
    if (dep.startsWith('scripts/') && checkNeedsTools(dep, seen)) return true;
  }
  return false;
};
for (const [id, entry] of Object.entries(checks)) {
  if (checkNeedsTools(entry.args[0])) {
    assert.equal(entry.tools, true, `${id} depends on npm packages and must declare tools: true`);
  }
}
assert.deepEqual(dryRun('--check=ride-audio').map(step => step.id), ['ride-audio']);
assert.deepEqual(dryRun('--checks=player-performance,performance').map(step => step.id), full.localPerformance);
assert.deepEqual(dryRun('--module=skins').map(step => step.id), ['rider-skins','browser']);
assert.deepEqual(dryRun('--file=AGENTS.md').map(step => step.id), ['ci-scope','hygiene']);
const fileArgs = ['--file=src/ride/drafting.js', '--file=src\\race\\rival-pace.js', '--file=src/ride/drafting.js'];
assert.deepEqual(dryRun(...fileArgs).map(step => step.id), ['ci-scope','lint','typecheck','drafting-ai','deterministic-race']);
const withBuild = JSON.parse(execFileSync(process.execPath, ['scripts/verify-all.mjs','--dry-run',...fileArgs],
  { cwd:root, encoding:'utf8' }));
assert.deepEqual(withBuild.map(step => step.id), ['ci-scope','lint','typecheck','build','drafting-ai','deterministic-race']);
assert.deepEqual(dryRun('--file=src/ui/save-sync.js','--file=scripts/verify-browser-startup.mjs').map(step => step.id),
  ['ci-scope','lint','typecheck','personal-results','save','browser-startup','desktop-start']);
for (const invalid of [['--file='], ['--file=src'], ['--file=src/nonexistent.js'], ['--file=../package.json'],
  ['--file=AGENTS.md','--daily'], ['--file=AGENTS.md','--check=maps']]) {
  assert.notEqual(spawnSync(process.execPath, [...runner, ...invalid], {cwd:root}).status, 0);
}
const dailyIds = dryRun('--daily').map(step => step.id);
assert.deepEqual(dailyIds, dryRun('--fast').map(step => step.id));
assert.deepEqual(dailyIds, fastChecks);
assert.equal(new Set(dailyIds).size, dailyIds.length);
assert.deepEqual(dryRun('--e2e').map(step => step.id), legacyBrowserChecks);
const releaseIds = dryRun('--release-all').map(step => step.id);
assert.deepEqual(releaseIds, dryRun().map(step => step.id));
assert.deepEqual(releaseIds, releaseAllChecks);
assert.equal(new Set(releaseIds).size, releaseIds.length);
assert.deepEqual(releaseIds.filter(id => checks[id].browser && !localPerformanceChecks.has(id))
  .map(id => id === 'four-player' ? 'multiplayer-host' : id).sort(), expectedBrowsers,
  'Local and hosted release suites must agree after the multiplayer substitution');
for (const required of [...staticChecks, 'maps-shunde2', ...legacyBrowserChecks, 'map-published-browser', 'pages-pwa', 'ride-presentation']) {
  assert.ok(releaseIds.includes(required), `Full release suite must include ${required}`);
}
assert.deepEqual(dryRun('--hardware').map(step => step.id), [...localPerformanceChecks]);
assert.deepEqual(dryRun('--e2e', '--e2e-check=four-player')[0].args, checks['multiplayer-host'].args);
for (const option of ['--check=invalid', '--module=invalid', '--cehck=ride-audio']) {
  assert.notEqual(spawnSync(process.execPath, [...runner, option], { cwd: root }).status, 0);
}
assert.equal(isSoftwareRenderer('Microsoft Basic Render Driver'), true);
assert.equal(isSoftwareRenderer('Google SwiftShader'), true);
assert.equal(isSoftwareRenderer('ANGLE (AMD, AMD Radeon(TM) 610M Direct3D11, D3D11)'), false);
const hardware = dryRun('--hardware');
assert.ok(hardware.every(step => step.args.includes('--hardware')));
assert.ok(hardware.find(step => step.id === 'player-performance').args.includes('--require-target'));
const rides = Array.from({length:12}, (_, i) => ({
  version:i%2 ? 'after' : 'before', renderer:'ANGLE GPU', canvas:[920,389], course:'lake', frameCount:360,
  glError:0, meanMs:10, p95:12, p99:15, low1Fps:60, gpuMs:5, gpuSamples:356, callbackMs:1,
  travelMs:400, triangles:100000, draws:100,
}));
assert.ok(compareRides(rides).every(row => row.pass));
for (const metric of ['meanMs','p95','p99','gpuMs','callbackMs','travelMs','triangles','draws','low1Fps']) {
  const changed = rides.map(row => row.version === 'before' ? row : {...row,[metric]:metric === 'low1Fps' ? 40 : row[metric]*2});
  assert.deepEqual(compareRides(changed).filter(r=>!r.pass).map(r=>r.metric), [metric]);
}
for (const bad of [{renderer:'different GPU'}, {canvas:[1920,1080]}, {gpuSamples:4}, {glError:1}, {meanMs:NaN}]) {
  assert.throws(()=>compareRides([{...rides[0],...bad}, ...rides.slice(1)]));
}
assert.throws(()=>compareRides(rides.map(r=>({...r,renderer:'SwiftShader'}))));
assert.ok(!compareRides(rides.map(r=>({...r,gpuMs:null,gpuSamples:0}))).some(r=>r.metric==='gpuMs'));
const perfVersion = '3.1.18';
assertPerformanceReport([{
  version: perfVersion,
  renderer: 'ANGLE (AMD, AMD Radeon(TM) 610M)',
  scenes: [{
    campus: 'shunde2',
    cycle: 1,
    glError: 0,
    p95: 12,
    sampledJsHeapPeak: PERFORMANCE_BUDGET.steadyJsHeapBytes - 1024,
    switchHeap: { peak: PERFORMANCE_BUDGET.switchJsHeapBytes - 1024 },
  }],
}], { currentVersion: perfVersion });
assert.throws(() => assertPerformanceReport([{
  version: perfVersion,
  renderer: 'ANGLE (AMD, AMD Radeon(TM) 610M)',
  scenes: [{
    campus: 'shunde2',
    cycle: 2,
    glError: 0,
    p95: 12,
    sampledJsHeapPeak: PERFORMANCE_BUDGET.steadyJsHeapBytes - 1024,
    switchHeap: { peak: PERFORMANCE_BUDGET.switchJsHeapBytes + 1 },
  }],
}], { currentVersion: perfVersion }), /transient JS heap peak/);
const stable = {campus:'szu',cycle:2,glError:0,p95:10,sampledJsHeapPeak:1000,buffersLive:2,texturesLive:4,vertexArraysLive:3};
for (const key of ['buffersLive','texturesLive','vertexArraysLive']) {
  const scenes = [stable, {...stable, cycle:3, [key]:stable[key]+1}];
  assert.throws(()=>assertPerformanceReport([{scenes,version:perfVersion,renderer:'GPU'}],{currentVersion:perfVersion}), new RegExp(key));
}
console.log('Verification module ownership, changed-file plans, release boundaries, performance budget rules, and legacy entry points passed.');
