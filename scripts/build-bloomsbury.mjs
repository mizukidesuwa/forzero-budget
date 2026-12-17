// @ts-check
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import esbuild from 'esbuild';
import { makeMapEditorPage } from './build-map-author-kit.mjs';
import { stampBuildIdentity } from './build-manifest.mjs';
import { writeGuide } from './lib/bloomsbury-guide.mjs';

const root = resolve(import.meta.dirname,'..');
export const output = join(root,'dist-v2/bloomsbury');
export const previewId = 'lab-6-bloomsbury-p6';
export const previewFile = join(output,'index.html');

// The same isolated player profile is used on first load and when resuming.
/** @type {import('esbuild').Plugin} */
const storage = {
  name:'bloomsbury-preview',
  setup(build) {
    build.onResolve({filter:/^\.\/platform\.js$/}, ({importer}) =>
      importer === join(root,'src/core/browser-storage.js') ? {path:'profile',namespace:'bloomsbury'} : undefined);
    build.onLoad({filter:/^profile$/,namespace:'bloomsbury'}, () => ({
      resolveDir:root, contents:`import { platform } from './src/core/platform.js';
        const preview = Object.freeze({...platform, storageId:'${previewId}'});
        export { preview as platform };`
    }));
  }
};

// The terrain worker must be able to evaluate the same bundle without a document.
const entry = `
  import { startRuntime } from './src/runtime.js';
  import { setActiveCampus } from './src/core/state.js';
  if (typeof document === 'undefined') startRuntime(forzeroRuntime);
  else import('./src/world/maps/bloomsbury.js').then(() => {
    setActiveCampus('bloomsbury');
    const boot = new MutationObserver(() => {
      boot.disconnect();
      const f=window.__FORZERO__;
      if(f?.ready && !f.pendingCampus && !f.race.moved && f.race.phase==='free'){
        f.arriveAtStation(); f.updateHud();
      }
    });
    boot.observe(document.getElementById('bootLoader'), {attributeFilter:['hidden']});
    startRuntime(forzeroRuntime);
  });
`;

const [template,styles,editor] = await Promise.all([
  readFile(join(root,'src/index.html'),'utf8'),
  esbuild.build({absWorkingDir:root,entryPoints:['src/styles/main.css'],bundle:true,write:false}),
  makeMapEditorPage({compact:true}),
]);
const bundle = await esbuild.build({
  absWorkingDir:root, stdin:{contents:entry,resolveDir:root},
  define:{'import.meta.forzeroSix':'true','import.meta.forzeroStudio':'false','import.meta.mapEditorPage':JSON.stringify(editor)},
  banner:{js:'(function forzeroRuntime() {'},footer:{js:'})();'},
  format:'iife',target:'es2022',bundle:true,write:false,metafile:true,plugins:[storage]
});
for (const key of ['src/world/maps/bloomsbury.js','src/world/bundled-maps.js','bloomsbury:profile'])
  assert.ok(Object.hasOwn(bundle.metafile.inputs,key),'Missing dependency '+key);
const page = stampBuildIdentity(template,{id:'bloomsbury-p6',label:'6.0 · 伦敦 UCL 试骑'},{labels:2,file:'src/index.html'})
  .replace('<head>', '<head>\n<meta name="forzero-platform" content="lab-6">')
  .replace(/<meta name="description"[^>]*>/,'<meta name="description" content="伦敦 UCL 独立试骑，含主庭院、工程学院与 Bloomsbury 街区。">')
  .replace('<!-- @style -->',()=>'<style>'+styles.outputFiles[0].text+'</style>')
  .replace('<!-- @script -->',()=>'<script>'+bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')+'</script>');
assert.doesNotMatch(template, /yuehai-credit|OpenStreetMap|ODbL|Mapzen Terrain Tiles|地形参考/i);
assert.doesNotMatch(page, /yuehai-credit|openstreetmap\.org\b|opendatacommons\.org\b/i);
await mkdir(output,{recursive:true});
await Promise.all([writeFile(previewFile,page),writeGuide(join(output,'guide.svg'))]);
console.log(previewFile,Buffer.byteLength(page),'bytes');
