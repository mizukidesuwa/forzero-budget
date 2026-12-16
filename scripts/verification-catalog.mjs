// @ts-check
import { verificationModules } from './verification-modules.mjs';

/**
 * @typedef {'fast'|'extra'|'browser'|'activities'|'multiplayer'|'performance'|'focused'} CheckGroup
 * @typedef {{ group: CheckGroup, args: string[], build: boolean, browser: boolean, tools: boolean, env?: Record<string, string> }} Check
 * @typedef {{ args?: string[], build?: boolean, browser?: boolean, tools?: boolean, env?: Record<string, string> }} CheckOptions
 */

/** @param {string} file @param {CheckGroup} [group] @param {CheckOptions} [options] @returns {Check} */
function check(file, group = 'fast', options = {}) {
  const browser = options.browser ?? !['fast', 'extra', 'focused'].includes(group);
  const build = options.build ?? browser;
  return {
    group,
    args: [file, ...(options.args ?? [])],
    browser,
    build,
    tools: options.tools ?? false,
    env: options.env,
  };
}

/** @type {Readonly<Record<string, Check>>} */
export const checks = Object.freeze({
  hygiene: check('scripts/verify-hygiene.mjs'),
  'verification-summary': check('scripts/verify-summary.mjs'),
  six: check('scripts/verify-six.mjs', 'focused', { build:true, tools:true }),
  'six-hlod': check('lab/verify-hlod.mjs','focused',{tools:true}),
  'six-preview': check('lab/smoke.mjs','focused',{browser:true,build:true,tools:true}),
  'bloomsbury': check('scripts/verify-bloomsbury.mjs','focused'),
  'bloomsbury-browser': check('scripts/verify-bloomsbury-browser.mjs','focused',{browser:true,tools:true}),
  'bloomsbury-release': check('scripts/verify-bloomsbury-release.mjs','focused',{browser:true,tools:true,build:true}),
  'yuehai': check('scripts/verify-yuehai.mjs','focused'),
  'yuehai-routes': check('scripts/verify-yuehai-routes.mjs','focused'),
  'yuehai-races': check('scripts/verify-yuehai-races.mjs','focused'),
  'yuehai-life': check('scripts/verify-yuehai-life.mjs','focused'),
  'yuehai-browser': check('scripts/verify-yuehai-browser.mjs','focused',{browser:true,tools:true}),
  'yuehai-interactions': check('scripts/verify-yuehai-life.mjs','focused',{args:['--browser'],browser:true,tools:true}),
  'yuehai-atlas': check('scripts/lib/yuehai-atlas.mjs','focused',{args:['--browser'],browser:true,tools:true}),
  'six-art': check('scripts/lib/verification-experiment.mjs', 'focused', { args:['art'], tools:true }),
  'six-physics': check('scripts/lib/verification-experiment.mjs', 'focused', { args:['physics'], tools:true }),
  'six-mobile': check('scripts/lib/verification-experiment.mjs', 'focused', { args:['mobile'], browser:true, build:true, tools:true }),
  'lint-rules': check('scripts/verify-lint.mjs', 'fast', { tools: true }),
  properties: check('scripts/verify-properties.mjs'),
  mutations: check('scripts/verify-mutations.mjs'),
  data: check('scripts/verify-data.mjs'),
  'budget-challenge': check('scripts/verify-budget-challenge.mjs'),
  'personal-results': check('scripts/verify-personal-results.mjs'),
  'replay-record': check('scripts/verify-replay-record.mjs'),
  'legacy-replay': check('scripts/verify-legacy-replay.mjs'),
  'asset-authoring': check('scripts/verify-asset-authoring.mjs'),
  assets: check('scripts/verify-assets.mjs'),
  maps: check('scripts/verify-maps.mjs'),
  'traffic-sight': check('scripts/verify-traffic-sight.mjs','focused',{browser:true}),
  'dynamic-campus': check('scripts/verify-dynamic-campus.mjs','extra'),
  campuses: check('scripts/verify-campuses.mjs'),
  whut: check('scripts/verify-campuses.mjs','fast',{args:['--whut']}),
  'whut-day': check('scripts/verify-whut.mjs'),
  'touch-travel': check('scripts/verify-whut-browser.mjs','activities',{args:['--build=dist-v2','--platform=mobile','--memory','--out=dist-v2/touch-travel']}),
  'mobile-lifecycle': check('scripts/verify-mobile-lifecycle.mjs','activities',{args:['--rounds=1']}),
  'whut-browser': check('scripts/verify-whut-browser.mjs','activities',{args:['--build=dist-v2','--skip','--day']}),
  'campus-activities': check('scripts/verify-campuses.mjs','fast',{args:['--activities']}),
  'campus-routes': check('scripts/verify-campuses.mjs','fast',{args:['--generated']}),
  'campus-rivals': check('scripts/verify-campuses.mjs','extra',{args:['--opponents']}),
  'campus-browser': check('scripts/verify-campuses.mjs','activities',{args:['--browser']}),
  'map-registration': check('scripts/verify-map-registration.mjs', 'fast', { tools: true }),
  'map-packages': check('scripts/verify-map-packages.mjs', 'fast', { tools: true }),
  'terrain-transition': check('scripts/verify-terrain-transition.mjs'),
  'ride-controls': check('scripts/verify-ride-controls.mjs'),
  'runtime-architecture': check('scripts/verify-runtime-architecture.mjs'),
  'chase-blind': check('scripts/verify-chase-blind.mjs'),
  phone: check('scripts/verify-phone.mjs'),
  'phone-browser': check('scripts/verify-phone-browser.mjs','activities',{args:['--build=dist-v2','--platform=mobile','--story']}),
  career: check('scripts/verify-career.mjs'),
  'route-builder-chase': check('scripts/verify-route-builder-chase.mjs'),
  'district-chase': check('scripts/verify-district-chase.mjs'),
  'district-replay': check('scripts/verify-district-replay.mjs'),
  save: check('scripts/verify-save.mjs'),
  'desktop-start': check('scripts/verify-desktop-start.mjs', 'fast', { build: true }),
  'release-staging': check('scripts/verify-release-staging.mjs'),
  online: check('server/verify.mjs'),
  'runtime-parity': check('scripts/verify-esm-parity.mjs'),

  'drafting-ai': check('scripts/verify-drafting-ai.mjs', 'extra'),
  'deterministic-race': check('scripts/verify-deterministic-race.mjs', 'extra'),
  'map-assets-perf': check('scripts/verify-map-assets-perf.mjs', 'extra', { args: ['--uploads'] }),
  'render-visibility': check('scripts/verify-render-visibility.mjs', 'extra'),
  'tai-tam-tuk': check('scripts/generate-tai-tam-tuk.mjs', 'extra', { args: ['--check'] }),

  browser: check('scripts/verify-browser.mjs', 'browser'),
  ui: check('scripts/verify-ui.mjs', 'activities'),
  'budget-browser': check('scripts/verify-budget-browser.mjs', 'activities'),
  'harbor-browser': check('scripts/verify-map-registration.mjs', 'activities', { args: ['--browser'], tools: true }),
  'career-browser': check('scripts/verify-career-browser.mjs', 'activities'),
  'pages-pwa': check('scripts/verify-pages-pwa.mjs', 'focused', { build: false, browser: true, tools: true }),
  'map-package-browser': check('scripts/verify-map-packages.mjs', 'activities', { args: ['--browser'], tools: true }),
  'map-author-editor': check('scripts/verify-map-author-editor.mjs', 'activities', { tools: true }),
  'four-player': check('scripts/verify-four-player.mjs', 'multiplayer'),
  'ride-audio': check('scripts/verify-ride-audio.mjs', 'performance'),
  'player-performance': check('scripts/verify-player-performance.mjs', 'performance'),
  performance: check('scripts/verify-performance.mjs', 'performance', {
    args: ['--repeat-maps', '--route', '--memory'],
    env: { FORZERO_PERF_OUTPUT: 'dist-v2/hardware-perf.verify.json' },
  }),

  'data-rules': check('scripts/verify-data.mjs', 'focused', { args: ['--rules-only'] }),
  'rider-skins': check('scripts/verify-rider-skins.mjs', 'focused'),
  'maps-szu': check('scripts/verify-maps.mjs', 'focused', { args: ['szu'] }),
  'maps-ucl': check('scripts/verify-maps.mjs', 'focused', { args: ['ucl'] }),
  'maps-shunde': check('scripts/verify-maps.mjs', 'focused', { args: ['shunde'] }),
  'maps-shunde2': check('scripts/verify-shunde2.mjs', 'focused'),
  'browser-startup': check('scripts/verify-browser-startup.mjs', 'focused', { browser: true }),
  'ride-presentation': check('scripts/verify-ride-presentation.mjs', 'focused', { browser: true }),
  'map-published-browser': check('scripts/verify-map-packages.mjs', 'focused', { browser: true, tools: true, args: ['--browser-case=published'] }),
  'map-lock-browser': check('scripts/verify-map-packages.mjs', 'focused', { browser: true, tools: true, args: ['--browser-case=lock'] }),
  'map-handoff-browser': check('scripts/verify-map-packages.mjs', 'focused', { browser: true, tools: true, args: ['--browser-case=handoff'] }),
  'map-contract-browser': check('scripts/verify-map-packages.mjs', 'focused', { browser: true, tools: true, args: ['--browser-case=contract'] }),
  'multiplayer-network': check('scripts/verify-four-player.mjs', 'focused', { browser: true, args: ['--network-only'] }),
  'multiplayer-host': check('scripts/verify-four-player.mjs', 'focused', { browser: true, args: ['--host-render-only'] }),
});

export const allChecks = Object.keys(checks);
export const fastChecks = allChecks.filter(id => checks[id].group === 'fast');
export const staticChecks = allChecks.filter(id => ['fast', 'extra'].includes(checks[id].group));
export const legacyBrowserChecks = allChecks.filter(id => checks[id].browser && checks[id].group !== 'focused');
export const localPerformanceChecks = new Set(['player-performance', 'performance']);

/** @type {Readonly<Record<string, string>>} */
const coveredBy = {
  'data-rules': 'data',
  'rider-skins': 'data',
  'maps-szu': 'maps',
  'maps-ucl': 'maps',
  'maps-shunde': 'maps',
  'browser-startup': 'browser',
  'map-contract-browser': 'map-package-browser',
  'map-handoff-browser': 'map-package-browser',
  'map-lock-browser': 'map-package-browser',
  'multiplayer-host': 'four-player',
};

/** Preserve execution order and omit probes already run by a broader check.
 * @param {Iterable<string>} ids @returns {string[]} */
export function distinctChecks(ids) {
  const selected = new Set(ids);
  return [...selected].filter(id => !selected.has(coveredBy[id]));
}

export const releaseBrowserChecks = distinctChecks([
  ...legacyBrowserChecks, ...verificationModules.flatMap(entry => entry.release),
]);
export const releaseAllChecks = [...staticChecks, 'maps-shunde2', ...releaseBrowserChecks];
