// @ts-check

/**
 * @typedef {{ name: string, paths: RegExp, source: string[], release: string[], windows: string[] }} VerifyModule
 */

/**
 * @param {string} name @param {RegExp} paths @param {string[]} source
 * @param {string[]} [release] @param {string[]} [windows] @returns {VerifyModule}
 */
function module(name, paths, source, release = [], windows = []) {
  return { name, paths, source, release, windows };
}

// Match boundaries that have their own checks. Shared contracts deliberately match each affected boundary.
export const verificationModules = [
  module('display-resolution', /^src\/data\/display-resolution\.js$/, ['browser'], ['browser', 'player-performance']),
  module('map-packs', /^src\/world\/maps\/packs\/[^/]+\.json$/, ['map-packages']),
  module('published-maps', /^src\/world\/maps\/packs\/[^/]+\.json$/, [], ['map-published-browser']),
  module('bundled-maps', /^src\/(?:(?:entry|world\/map-packages)\.js|world\/maps\/packs\/tai-tam-tuk\.json)$/,
    ['map-published-browser'], ['map-published-browser']),
  module('tai-tam-tuk', /^(?:src\/world\/(?:maps\/packs\/tai-tam-tuk\.json|assets\/(?:mountain-scenery|masonry-arch|cycle-footbridge)\.js)|scripts\/generate-tai-tam-tuk\.mjs)$/,
    ['tai-tam-tuk'], ['map-published-browser']),
  module('deck-contract', /^scripts\/fixtures\/deck-contract\.mjs$/, ['map-packages'], ['map-lock-browser','career-browser','map-author-editor']),
  module('map-import', /^(?:src\/world\/map-package[^/]*\.js|src\/ui\/(?:map-package-controls\.js|map-author-editor\.(?:js|html))|scripts\/build-map-author-kit\.mjs)$/,
    ['map-packages'], ['map-contract-browser', 'map-handoff-browser', 'map-lock-browser', 'map-author-editor']),
  module('mesh-preview', /^src\/render\/preview-mesh\.js$/, ['asset-authoring','browser'], ['map-author-editor','browser']),
  module('asset-authoring', /^(?:scripts\/(?:assets|lib\/asset-[^/]+|verify-asset-authoring)\.mjs|src\/(?:ui\/asset-[^/]+|data\/asset-examples|world\/map-package-(?:scene|format))\.js)$/, ['asset-authoring'], ['map-author-editor']),
  module('map-assets', /^(?:src\/world\/assets\/|src\/data\/(?:industry|map-(?:assets|authoring))\.js$)/,
    ['assets', 'asset-authoring', 'maps', 'maps-shunde2', 'map-assets-perf', 'map-packages'], ['map-handoff-browser', 'map-lock-browser']),
  module('szu', /^src\/world\/maps\/szu(?:\/|\.js$)/, ['maps-szu', 'route-builder-chase']),
  module('ucl', /^src\/world\/maps\/ucl(?:\/|\.js$)/, ['maps-ucl']),
  module('shunde', /^src\/world\/maps\/shunde(?:\/|\.js$)/, ['maps-shunde']),
  module('shunde2', /^(?:src\/world\/maps\/shunde2(?:\/|\.js$)|src\/data\/shunde2-(?:places|road)\.js$)/, ['maps-shunde2']),
  module('world', /^(?:src\/world\/(?:collision-index|geometry|ground-paving|mesh-surface|query|registry|scene-builder|spatial-grid)\.js|src\/data\/maps\.(?:cjs|js))$/,
    ['maps', 'maps-shunde2', 'map-registration', 'map-packages', 'runtime-parity'], ['harbor-browser', 'map-contract-browser']),
  module('routes', /^(?:src\/world\/(?:route-(?:builder|resolver)|road-network|seed-courses)\.js|src\/race\/(?:route-[^/]+|seed-code|course-variants)\.js|src\/data\/routes\.js|src\/ui\/(?:seed-dialog|map-controls|race-options)\.js)$/,
    ['route-builder-chase', 'map-registration'], ['harbor-browser']),
  module('controls', /^(?:src\/ride\/control-state\.js|src\/data\/ride-controls\.js|src\/ui\/drive-input\.js)$/,
    ['ride-controls', 'runtime-parity', 'browser-startup'], ['browser', 'player-performance']),
  module('physics', /^(?:src\/ride\/(?:physics|rider-contact|terrain-contact|terrain-transition|live-physics-context)\.js|src\/world\/surfaces\.js|src\/data\/surfaces\.js|scripts\/verify-terrain-transition\.mjs)$/,
    ['ride-controls', 'terrain-transition', 'deterministic-race', 'runtime-parity'], ['browser', 'player-performance']),
  module('environment', /^(?:src\/world\/(?:environment|ride-environment|weather|traffic)\.js|src\/data\/(?:environment|weather|traffic)\.js|src\/race\/environment-key\.js|src\/ui\/ride-location\.js)$/,
    ['terrain-transition', 'deterministic-race', 'runtime-parity'], ['browser-startup']),
  module('drafting', /^(?:src\/ride\/(?:drafting|rival-contact)\.js|src\/race\/(?:rivals|rival-pace|ai-results)\.js|src\/ui\/draft-hud\.js|scripts\/verify-drafting-ai\.mjs)$/,
    ['drafting-ai', 'deterministic-race'], ['ride-presentation']),
  module('tuning', /^(?:src\/data\/(?:parts|vehicles|vehicle-skills|tuning-190)\.[^/]+|src\/ride\/(?:vehicles|budget|tuning-rules)\.js|server\/tuning-190\.cjs)$/,
    ['data-rules', 'budget-challenge', 'online'], ['budget-browser']),
  module('skins', /^(?:src\/data\/(?:rider-skin[s-][^/]*\.js|everyday-rider\.cjs)|src\/ride\/(?:rider-skin|skin-animation|everyday-rider-mesh|models)\.js|src\/ui\/workshop-skin-[^/]+\.js|src\/render\/workshop-preview\.js)$/, ['rider-skins'], ['browser']),
  module('audio', /^src\/(?:ui\/audio|ride\/ride-feedback|race\/feedback)\.js$/, ['ride-audio']),
  module('budget', /^(?:src\/race\/budget-challenge(?:-archive)?|src\/ui\/budget-challenge-ui)\.js$/,
    ['budget-challenge'], ['budget-browser']),
  module('career', /^(?:src\/(?:race\/(?:career-[^/]+|courier|story-package)|data\/(?:career-actions|courier-sites)|ui\/(?:career-runtime|courier-activity|story-workshop))\.js|src\/data\/stories\/[^/]+\.json)$/,
    ['career'], ['career-browser']),
  module('chase', /^(?:src\/race\/(?:chase|chase-contact|night-results)|src\/data\/modes)\.js$/,
    ['chase-blind', 'route-builder-chase', 'district-chase'], ['browser-startup']),
  module('district', /^(?:src\/(?:race\/district-chase|replay\/district-replay|online\/district-replay-session|data\/district-(?:rules|scenes|replay))\.[^/]+|server\/district-chase\.cjs)$/,
    ['district-chase', 'district-replay', 'online'], ['multiplayer-host']),
  module('racing', /^(?:src\/race\/(?:gameplay-session|launch-options|race-review|score-group|time-trial)|src\/ui\/ride-session|src\/data\/race)\.js$/,
    ['deterministic-race', 'personal-results', 'chase-blind'], ['multiplayer-host']),
  module('workshop-advice', /^src\/(?:race\/workshop-advice|ui\/race-review-ui)\.js$/, ['map-packages'], ['career-browser']),
  module('records', /^src\/(?:race\/(?:course-benchmarks|personal-results|records)|ui\/(?:medal-travel|friend-duel))\.js$/,
    ['personal-results', 'replay-record', 'maps', 'maps-shunde2'], ['browser-startup']),
  module('replay', /^(?:src\/replay\/|src\/data\/legacy-ghosts\.js$|src\/ui\/map-review\.js$)/,
    ['replay-record', 'legacy-replay', 'personal-results'], ['map-contract-browser']),
  module('saves', /^(?:src\/core\/(?:browser-storage|desktop-save-journal|gameplay-profiles)|src\/ui\/save-sync)\.js$/,
    ['save', 'personal-results'], ['browser-startup'], ['desktop-start']),
  module('online', /^(?:src\/online\/|src\/(?:race\/online-chase|ride\/rider-contact|data\/traffic)\.js$|server\/(?:server\.mjs|map-packages\.mjs|room-rules\.cjs|route-rules\.cjs)$)/,
    ['online', 'multiplayer-network'], ['multiplayer-host', 'map-author-editor']),
  module('shared-rules', /^(?:src\/data|server)\/shared-rules\.cjs$/,
    ['data-rules', 'rider-skins', 'budget-challenge', 'save', 'online', 'route-builder-chase', 'district-chase'], ['multiplayer-host']),
  module('desktop', /^(?:server\/(?:server\.mjs|start-game\.bat)|src\/online\/desktop-host\.js)$/,
    ['save', 'release-staging'], [], ['desktop-start']),
  module('graphics', /^(?:src\/render\/|src\/core\/(?:canvas|shape)\.js$|src\/data\/ride-presentation\.js$|scripts\/verify-(?:ride-presentation|render-visibility)\.mjs$)/,
    ['assets', 'map-assets-perf', 'rider-skins', 'browser-startup', 'ride-presentation', 'render-visibility'], ['browser-startup', 'ride-presentation', 'player-performance', 'performance']),
  module('interface', /^(?:src\/styles\/|src\/ui\/(?:control-groups|course-trace|projected-labels|hud-controls|language|launch-menus|first-turn-guide|minimap|mode-hud|presentation-text|race-hud|scene-hud|settings-dialog|workshop-(?:ui|layout|vehicle-view|bike-view))\.js$|src\/data\/(?:english-text|interface)\.js$)/,
    ['browser-startup', 'ui'], ['ui']),
  module('app', /^(?:src\/(?:index\.html|entry\.js|runtime\.js|debug-bridge\.js|ui\/app\.js|core\/state\.js))$/,
    ['browser', 'deterministic-race', 'save', 'multiplayer-network'], ['browser', 'player-performance', 'performance']),
  module('core', /^src\/core\/(?:clock|math)\.js$/, ['runtime-parity', 'deterministic-race', 'ride-controls', 'replay-record', 'maps', 'drafting-ai'], ['browser', 'player-performance']),
  module('fixture-api', /^src\/test-exports\.js$/, ['runtime-parity', 'data-rules', 'map-packages', 'replay-record']),
  module('course-verification', /^scripts\/lib\/drive-course\.mjs$/,
    ['maps-szu', 'maps-shunde2', 'map-packages']),
  module('packaging', /^scripts\/(?:publish-release|stage-release|build-manifest|deterministic-zip)\.mjs$/,
    ['release-staging', 'map-packages'], [], ['desktop-start']),
  module('pages', /^(?:src\/pages\/|scripts\/(?:build-pages|verify-pages-pwa)\.mjs$|\.github\/workflows\/pages\.yml$)/,
    [], ['pages-pwa']),
];
