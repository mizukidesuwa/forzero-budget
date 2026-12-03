import { spawnSync } from 'node:child_process';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const args = new Set(process.argv.slice(2));
const fastOnly = args.has('--fast');
const e2eOnly = args.has('--e2e');
const skipBuild = args.has('--skip-build');
const e2eGroup = [...args].find(value => value.startsWith('--e2e-group='))?.slice('--e2e-group='.length);
const e2eCheck = [...args].find(value => value.startsWith('--e2e-check='))?.slice('--e2e-check='.length);

const FAST_CHECKS = [
  ['hygiene', ['scripts/verify-hygiene.mjs']],
  ['data', ['scripts/verify-data.mjs']],
  ['budget-challenge', ['scripts/verify-budget-challenge.mjs']],
  ['personal-results', ['scripts/verify-personal-results.mjs']],
  ['replay-record', ['scripts/verify-replay-record.mjs']],
  ['legacy-replay', ['scripts/verify-legacy-replay.mjs']],
  ['assets', ['scripts/verify-assets.mjs']],
  ['maps', ['scripts/verify-maps.mjs']],
  ['map-registration', ['scripts/verify-map-registration.mjs']],
  ['map-packages', ['scripts/verify-map-packages.mjs']],
  ['terrain-transition', ['scripts/verify-terrain-transition.mjs']],
  ['ride-controls', ['scripts/verify-ride-controls.mjs']],
  ['chase-blind', ['scripts/verify-chase-blind.mjs']],
  ['career', ['scripts/verify-career.mjs']],
  ['route-builder-chase', ['scripts/verify-route-builder-chase.mjs']],
  ['district-chase', ['scripts/verify-district-chase.mjs']],
  ['district-replay', ['scripts/verify-district-replay.mjs']],
  ['save', ['scripts/verify-save.mjs']],
  ['desktop-start', ['scripts/verify-desktop-start.mjs']],
  ['release-staging', ['scripts/verify-release-staging.mjs']],
  ['online', ['server/verify.mjs']],
  ['runtime-parity', ['scripts/verify-esm-parity.mjs']],
];

const EXTRA_CHECKS = [
  ['drafting-ai', ['scripts/verify-drafting-ai.mjs']],
  ['deterministic-race', ['scripts/verify-deterministic-race.mjs']],
  ['map-assets-perf', ['scripts/verify-map-assets-perf.mjs']],
];

const E2E_GROUPS = {
  browser: [
    ['browser', ['scripts/verify-browser.mjs']],
  ],
  activities: [
    ['budget-browser', ['scripts/verify-budget-browser.mjs']],
    ['harbor-browser', ['scripts/verify-map-registration.mjs', '--browser']],
    ['career-browser', ['scripts/verify-career-browser.mjs']],
    ['map-package-browser', ['scripts/verify-map-packages.mjs', '--browser']],
  ],
  multiplayer: [
    ['four-player', ['scripts/verify-four-player.mjs', ...(e2eGroup === 'multiplayer' || e2eCheck === 'four-player' ? ['--host-render-only'] : [])]],
  ],
  performance: [
    ['ride-audio', ['scripts/verify-ride-audio.mjs']],
    ['player-performance', ['scripts/verify-player-performance.mjs']],
    ['performance', ['scripts/verify-performance.mjs', '--repeat-maps', '--route', '--memory'], {
      FORZERO_PERF_OUTPUT: path.join(ROOT, 'dist-v2', 'hardware-perf.verify.json'),
    }],
  ],
};
if (e2eGroup !== undefined && (!e2eOnly || fastOnly || !Object.hasOwn(E2E_GROUPS, e2eGroup))) {
  throw Error('Use --e2e-group with --e2e and choose browser, activities, multiplayer or performance');
}
const allE2eChecks = Object.values(E2E_GROUPS).flat();
const namedCheck = allE2eChecks.find(([name]) => name === e2eCheck);
if (e2eCheck !== undefined && (!e2eOnly || fastOnly || e2eGroup !== undefined || !namedCheck)) {
  throw Error('Use --e2e-check with --e2e and choose ' + allE2eChecks.map(([name]) => name).join(', '));
}
const E2E_CHECKS = namedCheck ? [namedCheck] : e2eGroup === undefined ? allE2eChecks : E2E_GROUPS[e2eGroup];

function runStep(label, nodeArgs, extraEnv) {
  const started = Date.now();
  const result = spawnSync(process.execPath, nodeArgs, {
    cwd: ROOT,
    stdio: 'inherit',
    ...(extraEnv ? { env: { ...process.env, ...extraEnv } } : {}),
  });
  const elapsed = ((Date.now() - started) / 1000).toFixed(2);
  if (result.status !== 0) {
    console.error(`[FAIL] ${label} (${elapsed}s, exit ${result.status ?? 'null'})`);
    process.exit(result.status ?? 1);
  }
  console.log(`[PASS] ${label} (${elapsed}s)`);
}

const suiteStart = Date.now();
const plan = [];
if (!skipBuild && !e2eOnly) {
  plan.push(['build', ['scripts/build.mjs', ...(fastOnly ? [] : ['--release'])]]);
} else if (!skipBuild && e2eOnly) {
  plan.push(['build-release', ['scripts/build.mjs', '--release']]);
}

if (fastOnly) plan.push(...FAST_CHECKS);
else if (e2eOnly) plan.push(...E2E_CHECKS);
else plan.push(...FAST_CHECKS, ...EXTRA_CHECKS, ...E2E_CHECKS);

for (const [label, nodeArgs, extraEnv] of plan) runStep(label, nodeArgs, extraEnv);

const totalSeconds = ((Date.now() - suiteStart) / 1000).toFixed(2);
console.log(`verify-all passed: ${plan.length} checks in ${totalSeconds}s.`);
