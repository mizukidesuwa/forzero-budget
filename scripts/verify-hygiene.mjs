import { bundledImport } from './lib/runtime-packages.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { buildIdentity, stampBuildIdentity } from './build-manifest.mjs';
import { playerDownloads } from './sync-release-version.mjs';
import { englishText } from '../src/data/english-text.js';
import { brokenGuideLinks, liveDependencyPath, messageSlots, missingTranslations, staticSpecifiers } from './lib/source-contracts.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const require = createRequire(import.meta.url);

function walkFiles(dir, extensions, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(fullPath, extensions, out);
    else if (extensions.some(ext => entry.name.endsWith(ext))) out.push(fullPath);
  }
  return out;
}

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = pkg.version;
const build = buildIdentity(pkg);
const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
assert.equal(lock.version, version, 'Lockfile version must match package.json');
assert.equal(lock.packages[''].version, version, 'Locked root package must match package.json');
const playerReadme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
const published = pkg.publishedVersion ?? version;
assert.ok(published.localeCompare(version, 'en', {numeric:true}) <= 0, 'Published version ahead of build');
assert.equal(playerDownloads(playerReadme, published), playerReadme, 'Player downloads must match published version in package.json');

const indexHtml = fs.readFileSync(path.join(ROOT, 'src', 'index.html'), 'utf8');
stampBuildIdentity(indexHtml, build, { labels: 2, file: 'src/index.html' });

const onlineReadme = fs.readFileSync(path.join(ROOT, 'server', 'README.md'), 'utf8');
stampBuildIdentity(onlineReadme, build, { labels: 2, ids: 1, file: 'server/README.md' });

const srcShared = require(path.join(ROOT, 'src', 'data', 'shared-rules.cjs'));
const onlineShared = require(path.join(ROOT, 'server', 'shared-rules.cjs'));
assert.deepEqual(onlineShared, srcShared, 'server/shared-rules.cjs must match src/data/shared-rules.cjs');

const srcTuning = require(path.join(ROOT, 'src', 'data', 'tuning-190.cjs'));
const onlineTuning = require(path.join(ROOT, 'server', 'tuning-190.cjs'));
assert.deepEqual(onlineTuning, srcTuning, 'server/tuning-190.cjs must match src/data/tuning-190.cjs');

const sharedConsumers = new Set([
  'src/data/modes.js', 'src/data/routes.js', 'src/data/rider-skins.js',
  'server/room-rules.cjs', 'server/route-rules.cjs', 'server/server.mjs',
]);

const eslintConfigPath = path.join(ROOT, 'eslint.config.mjs');
assert(fs.existsSync(eslintConfigPath), 'Missing eslint.config.mjs');
const eslintConfig = fs.readFileSync(eslintConfigPath, 'utf8');
assert(eslintConfig.includes("'no-undef'"), 'eslint.config.mjs must enforce no-undef');

const jsconfigPath = path.join(ROOT, 'jsconfig.json');
assert(fs.existsSync(jsconfigPath), 'Missing jsconfig.json');
const jsconfig = JSON.parse(fs.readFileSync(jsconfigPath, 'utf8'));
assert.equal(jsconfig.compilerOptions?.checkJs, false, 'jsconfig.json must keep compilerOptions.checkJs === false for progressive @ts-check');
assert.equal(jsconfig.compilerOptions.allowJs, true);
for (const pattern of ['src/**/*.js', 'src/**/*.cjs', 'server/**/*.cjs', 'server/**/*.mjs', 'scripts/**/*.mjs']) {
  assert(jsconfig.include.includes(pattern), 'Missing typecheck input: ' + pattern);
}
assert(typeof pkg.scripts?.typecheck === 'string' && pkg.scripts.typecheck.includes('tsc -p jsconfig.json --noEmit'),
  'package.json must define scripts.typecheck using tsc -p jsconfig.json --noEmit');

const appSource = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'app.js'), 'utf8');
const appLineCount = appSource.split(/\r?\n/).length;
const appLineReviewThreshold = 1700;
if (appLineCount > appLineReviewThreshold) {
  console.warn(`Review module boundaries in src/ui/app.js (${appLineCount} lines, review threshold ${appLineReviewThreshold}).`);
}

const entrySource = fs.readFileSync(path.join(ROOT, 'src', 'entry.js'), 'utf8');
assert(!/Object\.assign\s*\(\s*globalThis\b/.test(entrySource) && !/Object\.defineProperty\s*\(\s*globalThis\b/.test(entrySource),
  'src/entry.js must not write directly to globalThis; use src/debug-bridge.js');

const assetFiles = walkFiles(path.join(ROOT, 'src', 'world', 'assets'), ['.js']);
for (const file of assetFiles) {
  const source = fs.readFileSync(file, 'utf8');
  const rel = path.relative(ROOT, file);
  assert(!/\b(window|document)\./.test(source), `${rel} must not access DOM/window`);
  assert(!/\bworldState\b/.test(source), `${rel} must not read global worldState`);
  assert(!/Math\.random\s*\(/.test(source), `${rel} must not call Math.random()`);
}

const runtimeFiles = [
  ...walkFiles(path.join(ROOT, 'src'), ['.js', '.cjs', '.mjs']),
  ...walkFiles(path.join(ROOT, 'server'), ['.mjs', '.cjs']),
];
const srcGraph = new Map();
for (const file of runtimeFiles) {
  const source = fs.readFileSync(file, 'utf8');
  const rel = path.relative(ROOT, file).split(path.sep).join('/');
  const isSrc = file.startsWith(path.join(ROOT, 'src') + path.sep);
  const specs = staticSpecifiers(source);
  if (specs.has('./shared-rules.cjs')) sharedConsumers.delete(rel);
  const deps = [];
  for (const spec of specs) {
    if (bundledImport(rel,spec)) continue;
    if (!isSrc && spec.startsWith('node:')) continue;
    assert(/^\.\.?\//.test(spec), rel + ' has a non-local import: ' + spec);
    const dep = path.resolve(path.dirname(file), spec);
    assert(fs.statSync(dep, { throwIfNoEntry: false })?.isFile(), rel + ' has an unresolved import: ' + spec);
    if (isSrc) deps.push(dep);
  }
  if (isSrc) srcGraph.set(file, deps);
}
assert.deepEqual([...sharedConsumers], [], 'Missing required imports of ./shared-rules.cjs');
const relativeSource = file => path.relative(ROOT, file).split(path.sep).join('/');
const livePath = liveDependencyPath(new Map([...srcGraph].map(([file, deps]) =>
  [relativeSource(file), deps.map(relativeSource)])));
assert.equal(livePath, null, 'A standalone rule depends on live state or presentation via ' + livePath?.join(' -> '));

{
  let index = 0;
  const indices = new Map(), low = new Map(), stack = [], onStack = new Set(), cycles = [];
  function strongConnect(node) {
    indices.set(node, index);
    low.set(node, index);
    index++;
    stack.push(node);
    onStack.add(node);
    for (const next of srcGraph.get(node) ?? []) {
      if (next === node) cycles.push([path.relative(ROOT, node)]);
      if (!indices.has(next)) {
        strongConnect(next);
        low.set(node, Math.min(low.get(node), low.get(next)));
      } else if (onStack.has(next)) {
        low.set(node, Math.min(low.get(node), indices.get(next)));
      }
    }
    if (low.get(node) === indices.get(node)) {
      const scc = [];
      while (true) {
        const w = stack.pop();
        onStack.delete(w);
        scc.push(w);
        if (w === node) break;
      }
      if (scc.length > 1) cycles.push(scc.map(p => path.relative(ROOT, p)).sort());
    }
  }
  for (const node of srcGraph.keys()) if (!indices.has(node)) strongConnect(node);
  assert.equal(cycles.length, 0, `src/ static import graph must be acyclic, found SCC(s): ${JSON.stringify(cycles)}`);
}

const missingLabels = missingTranslations(indexHtml, englishText);
for (const [label, translation] of Object.entries(englishText)) {
  assert(translation.trim(), 'Empty translation: ' + label);
  assert.deepEqual(messageSlots(translation), messageSlots(label), 'Translation placeholders changed: ' + label);
}
assert.equal(missingLabels.length, 0, 'Missing English translations for src/index.html labels: ' + missingLabels.join(', '));

const pagesWorkflowPath = path.join(ROOT, '.github', 'workflows', 'pages.yml');
assert(fs.existsSync(pagesWorkflowPath), 'Missing .github/workflows/pages.yml');
const pagesWorkflow = fs.readFileSync(pagesWorkflowPath, 'utf8');
for (const token of ['npm run verify:hygiene', 'npm run build -- --pages', 'dist-v2/pages', 'actions/upload-pages-artifact']) {
  assert(pagesWorkflow.includes(token), `.github/workflows/pages.yml missing "${token}"`);
}

const releaseWorkflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
for (const token of ['workflow_call:', 'npm run build:release', 'npm run release:stage', 'verify-desktop-start.mjs',
  'verify-desktop-start.mjs --portable', 'needs: [scope, build]', 'uses: ./.github/workflows/browser-checks.yml',
  'forzero-release-candidate', 'needs: [scope, build, browser]', 'publish-release.mjs', 'FORZERO_SOURCE_COMMIT',
  "needs.scope.result == 'success'", "needs.build.result == 'success'",
  "(needs.browser.result == 'success' || needs.browser.result == 'skipped')"]) {
  assert(releaseWorkflow.includes(token), '.github/workflows/release.yml missing ' + token);
}
assert(!releaseWorkflow.includes('--clobber'), 'Release uploads must preserve existing attachments');

const browserWorkflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'browser-checks.yml'), 'utf8');
for (const token of ['workflow_call:', 'include: ${{ fromJSON(inputs.checks) }}', 'actions/download-artifact@v4',
  'fail-fast: false', 'CHECK: ${{ matrix.check }}', 'PART: ${{ matrix.part }}', '--part=$PART', '"${args[@]}"',
  'git diff --exit-code', 'sourceCommit', 'FORZERO_BROWSER_FUNCTIONAL_ONLY', 'verify-all.mjs --skip-build --check=']) {
  assert(browserWorkflow.includes(token), 'Browser workflow missing ' + token);
}
assert(!browserWorkflow.includes('npm run build'), 'Browser jobs must share the uploaded build');

const ciWorkflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
for (const token of ['windows-latest', 'npm run lint:ast', 'npm run typecheck', 'npm run build', 'node scripts/ci-scope.mjs',
  'include: ${{ fromJSON(needs.scope.outputs.batches) }}', "join(matrix.checks, ',')", 'fail-fast: false',
  'strategy.job-index == 0', 'needs.scope.outputs.budget', 'GITHUB_STEP_SUMMARY',
  'node scripts/verify-ci-scope.mjs', 'node scripts/verify-all.mjs --skip-build --checks=',
  'needs.scope.outputs.tools', 'forzero-ci-build', 'uses: ./.github/workflows/browser-checks.yml']) {
  assert(ciWorkflow.includes(token), '.github/workflows/ci.yml missing ' + token);
}
for (const job of ['source','browser']) {
  const block = ciWorkflow.split('\n  ' + job + ':')[1]?.split(/\n  \w+:/)[0] ?? '';
  assert(block.includes('needs: [scope, build]') && block.includes("needs.build.result == 'success'") &&
    block.includes('forzero-ci-build'), job + ' must use the shared build independently');
}
assert.equal(ciWorkflow.match(/run: npm run build\b/g)?.length, 1, 'Build only once for Linux checks');
const acceptance = ciWorkflow.match(/^  acceptance:\r?\n((?:    [^\r\n]*\r?\n)+)/m)?.[1] ?? '';
for (const token of ['name: Required checks', 'always()', 'needs: [scope, build, source, browser, windows]',
  'needs.build.result', 'require_result "$BUILD_SELECTED" "$BUILD"',
  'needs.scope.result', 'needs.source.result', 'needs.browser.result', 'needs.windows.result', 'test "$PLAN" = success',
  'test "$2" = success', 'test "$2" = skipped', 'require_result "$SOURCE_SELECTED" "$SOURCE"',
  'require_result "$BROWSER_SELECTED" "$BROWSER"', 'require_result "$WINDOWS_SELECTED" "$WINDOWS"',
  'node scripts/verify-reviewed-source.mjs']) {
  assert(acceptance.includes(token), 'Required checks missing ' + token);
}
for (const [job, workflow] of [['pages',pagesWorkflow],['release',releaseWorkflow]]) {
  assert(workflow.includes('workflow_call:') && !/^  (?:push|workflow_dispatch):/m.test(workflow), `${job} must run through CI`);
  const block = ciWorkflow.match(new RegExp(`^  ${job}:\\r?\\n((?:    [^\\r\\n]*\\r?\\n)+)`, 'm'))?.[1] ?? '';
  assert(block.includes('needs: acceptance') && block.includes(`uses: ./.github/workflows/${job}.yml`) &&
    block.includes("needs.acceptance.result == 'success'") && block.includes('!cancelled()'),
    `${job} must depend on verification of the exact reviewed source tree`);
}

const readGuide = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const guides = ['AGENTS.md', 'FORZERO-WORK-GUIDE.md', 'CONTRIBUTING.md', 'src/runtime/PLAN.md',
  'src/ui/README.md', 'src/render/README.md', 'src/world/maps/README.md', 'src/world/maps/UGC.md'];
const campusGuides = 'src/world/maps/campus-plan';
for (const name of fs.readdirSync(path.join(ROOT, campusGuides))) {
  if (name.endsWith('.md') && name !== 'GOAL.md') guides.push(campusGuides + '/' + name);
}
const touchSkill = '.dsh/skills/verify-forzero';
if (fs.existsSync(path.join(ROOT, touchSkill))) guides.push(touchSkill + '/SKILL.md', touchSkill + '/features/README.md');
const broken = guides.flatMap(file => brokenGuideLinks(file, readGuide(file),
  target => fs.existsSync(path.join(ROOT, target)), readGuide).map(link => file + ' -> ' + link));
assert.deepEqual(broken, [], 'Update guide links to existing source files or headings: ' + broken.join(', '));
const workGuide = readGuide('FORZERO-WORK-GUIDE.md');
for (const retiredScript of ['verify-210.mjs', 'verify-212.mjs']) {
  assert(!workGuide.includes(retiredScript), `FORZERO-WORK-GUIDE.md must not reference retired script ${retiredScript}`);
}

console.log(`verify-hygiene passed: v${version}, app.js ${appLineCount} lines, ${assetFiles.length} asset modules, ${runtimeFiles.length} runtime files, 0 src SCC cycles, 0 untranslated UI labels.`);
