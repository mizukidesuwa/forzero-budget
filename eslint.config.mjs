import { bundledImport } from './scripts/lib/runtime-packages.mjs';
import { isBuiltin } from 'node:module';
import path from 'node:path';
import globals from 'globals';
import { independentRule, liveDependency } from './scripts/lib/source-contracts.mjs';

const commonRules = {
  'no-undef': 'error',
  'no-const-assign': 'error',
  'no-dupe-args': 'error',
  'no-dupe-keys': 'error',
  'no-duplicate-case': 'error',
  'no-func-assign': 'error',
  'no-import-assign': 'error',
  'no-redeclare': 'error',
  'no-self-assign': 'error',
  'no-unreachable': 'error',
  'no-debugger': 'error',
  'use-isnan': 'error',
  'valid-typeof': 'error',
  'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
  'no-warning-comments': ['error', { terms: ['@ts-ignore', '@ts-nocheck', '@ts-expect-error'], location: 'start' }],
};

const sharedRandom = new Set(['random', 'range', 'choose', 'getRandom', 'setRandom', 'withRandom']);
const runtimeImports = {
  create(context) {
    const file = path.relative(import.meta.dirname, context.filename).split(path.sep).join('/');
    const server = file.startsWith('server/');
    const isolated = independentRule(file) || file.startsWith('src/simulation/');
    const gameplay = /^src\/(?:race|ride|replay)\//.test(file);
    const phoneApp = file.startsWith('src/ui/phone/') && file !== 'src/ui/phone/install.js';
    function check(node, source) {
      const spec = source?.value;
      const reject = message => context.report({ node: source ?? node, message });
      if (typeof spec !== 'string') return reject('Use a literal runtime dependency so the build can resolve it.');
      if (!isolated && !phoneApp && bundledImport(file,spec)) return;
      if (server && spec.startsWith('node:') && isBuiltin(spec)) return;
      const target = path.posix.join(path.posix.dirname(file), spec);
      if (!/^\.\.?\//.test(spec) || /[\\?#%]/.test(spec) || target.includes('/node_modules/') ||
          !(target.startsWith('src/') || (server && target.startsWith('server/')))) {
        return reject('Runtime imports must stay in the source tree. Only the server can use node: built-ins.');
      }
      if (file.startsWith('src/core/') && !/^src\/(?:core|data)\//.test(target)) {
        return reject('Core code may only import core utilities and data at runtime.');
      }
      if (isolated && liveDependency(target)) return reject('Inject a snapshot or operation at assembly time.');
      if (file === 'src/ride/physics.js' && target === 'src/ride/models.js') {
        return reject('Keep shared measurements in src/data/vehicles.js. Physics must not load rider models.');
      }
      if (gameplay && target === 'src/core/state.js') {
        const readers = ['getActiveCampus', 'getStorage', 'getPreferences'];
        if (node.type !== 'ImportDeclaration' || node.specifiers.some(s => !readers.includes(s.imported?.name))) {
          return reject('Use a named reader or a scoped ride service. Gameplay cannot access worldState or change the active world.');
        }
      }
      if (gameplay && /^src\/(?:online\/|test-exports\.js|entry\.js|debug-bridge\.js)/.test(target)) {
        return reject('Gameplay receives network and application actions through its caller.');
      }
      if ((isolated || gameplay) && /^src\/(?:ui|render)\//.test(target)) {
        return reject('Pass presentation data through the caller instead of importing UI or rendering code.');
      }
      if (phoneApp && /^src\/(?:core\/(?:state|ride-services|browser-storage|gameplay-profiles)\.js|online\/|test-exports\.js)/.test(target)) {
        return reject('Inject the required snapshot or operation at assembly time.');
      }
      if (phoneApp && /^src\/(?:race|world|runtime|simulation)\/|^src\/ui\/(?:app|phone\/install)\.js$/.test(target)) {
        return reject('Phone apps receive snapshots and actions from install.js.');
      }
      if (isolated && target === 'src/core/math.js' && (!node.specifiers?.length ||
          node.specifiers.some(s => sharedRandom.has(s.imported?.name ?? s.local?.name) || s.type === 'ImportNamespaceSpecifier'))) {
        reject('Use an injected generator or a local randomSource(seed) instead of the shared random stream.');
      }
    }
    return {
      ImportDeclaration: node => check(node, node.source),
      ExportNamedDeclaration(node) { if (node.source) check(node, node.source); },
      ExportAllDeclaration: node => check(node, node.source),
      ImportExpression: node => check(node, node.source),
      'CallExpression[callee.name="require"]': node => check(node, node.arguments[0]),
    };
  },
};

const phaseWrites = {
  create(context) {
    const trial = context.filename.endsWith('time-trial.js');
    function check(node, target) {
      if (target.type !== 'MemberExpression' || (target.computed ? target.property.value : target.property.name) !== 'phase') return;
      if (trial && target.object.type !== 'ThisExpression') return;
      const owner = context.sourceCode.getAncestors(node).reverse().find(parent =>
        ['FunctionDeclaration', 'MethodDefinition', 'ArrowFunctionExpression'].includes(parent.type));
      const allowed = trial ? owner?.key?.name === 'transition' :
        context.filename.endsWith('room-rules.cjs') && owner?.id?.name === 'changeRoomPhase';
      if (!allowed) context.report({ node, message: trial ? 'Change phase through this.transition().' :
        'Change room phase through changeRoomPhase().' });
    }
    return {
      AssignmentExpression: node => check(node, node.left),
      UpdateExpression: node => check(node, node.argument),
    };
  },
};

const checkedModule = {
  create(context) {
    return {
      Program(node) {
        if (!/^\/\/ @ts-check\r?(\n|$)/.test(context.sourceCode.text)) {
          context.report({ node, message: 'Start this contract module with // @ts-check and type its public API with JSDoc.' });
        }
      },
    };
  },
};

const dom = ['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'indexedDB'];
const restricted = (...names) => ['error', { globals: names, checkGlobalObject: true }];

export default [
  {
    ignores: [
      'dist-v2/**', 'github-upload-*/**', 'szu-litchi-dev/**', 'szu-litchi-loop/**',
      'legacy/**', 'node_modules/**', 'scripts/fixtures/**', 'scripts/lib/drive-path.js',
    ],
  },
  {
    files: ['src/**/*.js', 'server/browser-mock.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: globals.browser },
    rules: commonRules,
  },
  {
    files: ['src/world/bundled-maps.js', 'src/data/yuehai.js', 'src/data/bloomsbury.js'],
    languageOptions: { ecmaVersion: 2025 },
  },
  {
    files: ['src/**/*.cjs', 'server/**/*.cjs'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'commonjs', globals: globals.node },
    rules: commonRules,
  },
  {
    files: ['server/**/*.mjs', 'scripts/**/*.mjs', 'eslint.config.mjs'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: globals.node },
    rules: commonRules,
  },
  {
    files: ['server/browser-mock.js'],
    languageOptions: { sourceType: 'script' },
    rules: { 'no-unused-vars': 'off' }, // Globals called from the browser harness.
  },
  {
    files: ['src/**/*.{js,cjs}', 'server/**/*.{mjs,cjs}'],
    ignores: ['server/verify.mjs'],
    plugins: { forzero: { rules: { 'runtime-imports': runtimeImports, 'checked-module': checkedModule, 'phase-writes': phaseWrites } } },
    rules: { 'forzero/runtime-imports': 'error' },
  },
  {
    files: ['src/race/time-trial.js', 'server/server.mjs', 'server/room-rules.cjs'],
    rules: { 'forzero/phase-writes': 'error' },
  },
  {
    files: ['src/{data,race,ride,runtime,simulation,world/assets,ui/phone}/**/*.{js,cjs}', 'server/**/*.cjs', 'server/map-packages.mjs', 'src/core/ride-services.js', 'src/core/clock.js'],
    ignores: [
      'src/race/{courier,course-variants,records,time-trial}.js',
      'src/ride/{models,physics,vehicles}.js', 'src/world/assets/campus-v220.js', 'src/ui/phone/install.js',
    ],
    rules: { 'forzero/checked-module': 'error' },
  },
  {
    files: ['src/{race,ride}/**/*.js'],
    rules: { 'no-restricted-globals': restricted(...dom) },
  },
  {
    files: ['src/{data,simulation,world/assets}/**/*.{js,cjs}', 'src/core/clock.js',
      'src/ride/{control-state,drafting,vehicle-skills}.js', 'src/race/{result-policy,course-rules,route-code}.js'],
    rules: {
      'no-restricted-globals': restricted(...dom, 'Date', 'performance', 'crypto', 'requestAnimationFrame', 'setTimeout', 'setInterval'),
      'no-restricted-properties': ['error', { object: 'Math', property: 'random', message: 'Inject a seeded generator.' }],
    },
  },
  {
    files: ['src/ui/phone/**/*.js', 'src/ui/story-*.js', 'src/ui/career-runtime.js'],
    rules: {
      'no-restricted-properties': ['error', ...['innerHTML', 'outerHTML', 'insertAdjacentHTML'].map(property =>
        ({ property, message: 'Render story text with textContent or append().' }))],
    },
  },
  {
    files: ['src/ui/phone/**/*.js'],
    ignores: ['src/ui/phone/install.js'],
    rules: { 'no-restricted-globals': restricted('localStorage', 'sessionStorage', 'indexedDB', 'requestAnimationFrame', 'setInterval') },
  },
];
