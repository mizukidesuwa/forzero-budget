// @ts-check
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import esbuild from 'esbuild';
import { makeMapEditorPage } from './build-map-author-kit.mjs';
import { stampBuildIdentity } from './build-manifest.mjs';

const root = resolve(import.meta.dirname, '..');
const out = join(root, 'dist-v2/yuehai-p6');

// Keep the ordinary offline capabilities. Give this bundle its own namespace
// before the first player preference, high score or storage listener is read.
/** @type {import('esbuild').Plugin} */
const previewStorage = {
  name: 'yuehai-storage',
  setup(build) {
    build.onResolve({ filter: /^\.\/platform\.js$/, namespace: 'file' }, ({ importer }) => {
      if (importer === join(root, 'src/core/browser-storage.js')) {
        return { path: 'platform', namespace: 'yuehai' };
      }
    });
    build.onLoad({ filter: /^platform$/, namespace: 'yuehai' }, () => ({
      resolveDir: root,
      contents: `import { platform as lab } from './src/core/platform.js';
        export const platform = Object.freeze({ ...lab, storageId: 'lab-6-yuehai-p6' });`,
    }));
  },
};

// The terrain worker reuses the whole bundle. Only the page loads the extra
// map and synchronizes the active campus after its provider has registered.
const entry = `
  import { startRuntime } from './src/runtime.js';
  import { setActiveCampus } from './src/core/state.js';
  if (typeof document === 'undefined') startRuntime(forzeroRuntime);
  else import('./src/world/maps/yuehai.js').then(() => {
    setActiveCampus('yuehai');
    // Initialization restores a saved stop (moved) or queues its destination
    // before hiding the loader. Only place an untouched rider at the South Library.
    const arrival = new MutationObserver(() => {
      arrival.disconnect();
      const game = window.__FORZERO__;
      if (game?.ready && !game.pendingCampus && !game.race.moved && game.race.phase === 'free') {
        game.arriveAtStation();
        game.updateHud();
      }
    });
    arrival.observe(document.getElementById('bootLoader'), { attributeFilter: ['hidden'] });
    startRuntime(forzeroRuntime);
  });
`;

const [html, style, editor] = await Promise.all([
  readFile(join(root, 'src/index.html'), 'utf8'),
  esbuild.build({ absWorkingDir: root, entryPoints: ['src/styles/main.css'], bundle: true, write: false }),
  makeMapEditorPage({ compact: true }),
]);
const game = await esbuild.build({
  absWorkingDir: root,
  stdin: { contents: entry, resolveDir: root },
  define: {
    'import.meta.forzeroSix': 'true',
    'import.meta.forzeroStudio': 'false',
    'import.meta.mapEditorPage': JSON.stringify(editor),
  },
  banner: { js: '(function forzeroRuntime() {' },
  footer: { js: '})();' },
  format: 'iife', bundle: true, target: 'es2022', write: false, metafile: true,
  plugins: [previewStorage],
});
for (const key of ['src/world/maps/yuehai.js', 'src/world/bundled-maps.js', 'yuehai:platform']) {
  assert.ok(Object.hasOwn(game.metafile.inputs, key), 'Missing preview dependency ' + key);
}
const page = stampBuildIdentity(html, { id: 'yuehai-p6', label: '6.0 · 深圳大学粤海校区 全图骑行' }, { labels: 2, file: 'src/index.html' })
  .replace('<head>', '<head>\n<meta name="forzero-platform" content="lab-6">')
  .replace(/<meta name="description"[^>]*>/, '<meta name="description" content="深圳大学粤海校区 全图骑行，支持自由骑行、计时赛和站点旅行。">')
  .replace('<!-- @style -->', () => '<style>\n' + style.outputFiles[0].text + '\n</style>')
  .replace('<!-- @script -->', () => '<script>\n' + game.outputFiles[0].text.replace(/<\/script/gi, '<\\/script') + '\n</script>');
assert.doesNotMatch(html, /yuehai-credit|OpenStreetMap|ODbL|Mapzen Terrain Tiles|地形参考/i);
assert.doesNotMatch(page, /yuehai-credit|openstreetmap\.org\b|opendatacommons\.org\b/i);
await mkdir(out, { recursive: true });
const file = join(out, 'index.html');
await writeFile(file, page);
console.log(file, Buffer.byteLength(page), 'bytes');
