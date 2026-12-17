// @ts-check
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import esbuild from 'esbuild';
import {Shape} from '../../src/core/shape.js';
import {courseLayoutFingerprint} from '../../src/race/route-layout.js';
import {validateMapPackage} from '../../src/world/map-package-format.js';
import {createMapPackageScene} from '../../src/world/map-package-scene.js';
import {makeMapEditorPage} from '../../scripts/build-map-author-kit.mjs';
import {stampBuildIdentity} from '../../scripts/build-manifest.mjs';
import {compileSeries,hash} from './compile-scenery.mjs';
import {replacementRenderer} from './place-roadside.js';

const root=resolve(import.meta.dirname,'../..');
const args=process.argv.slice(2);
const trial=args.find(s=>s.startsWith('--trial='))?.slice(8)??'';
const input=args.find(s=>s.startsWith('--input='))?.slice(8);
assert.ok(/^[a-z0-9][a-z0-9-]{0,47}$/.test(trial)&&args.length===(input?2:1),
  'node lab/art/scenery.mjs --trial=coast-01 [--input=<models>]');
const base=join(root,'dist-v2/six/art'),out=join(base,trial);
const [batch,html,css,packBytes,editor,license,controls]=await Promise.all([
  compileSeries(input),readFile(join(root,'src/index.html'),'utf8'),
  esbuild.build({absWorkingDir:root,entryPoints:['src/styles/main.css'],bundle:true,write:false,minify:true}),
  readFile(join(root,'src/world/maps/packs/tai-tam-tuk.json')),
  makeMapEditorPage({compact:true}),readFile(join(root,'LICENSE')),
  readFile(join(import.meta.dirname,'scenery-ride.js'),'utf8'),
]);
const pack=validateMapPackage(JSON.parse(packBytes.toString('utf8')));
/** @type {Record<string,number>} */
const counts={};
const original=createMapPackageScene(pack);
const updated=createMapPackageScene(pack,{decorate:replacementRenderer(batch.models,counts)});
assert.deepEqual(updated.authoring.footprints,original.authoring.footprints,'碰撞占地变更');
const tracks=updated.events.map(courseLayoutFingerprint);
assert.deepEqual(tracks,original.events.map(courseLayoutFingerprint),'赛线布局变更');
assert.equal(tracks.length,4);
let triangles=0,originalTriangles=0;
for(const [i,spec] of pack.assets.entries()) {
  if(!Object.hasOwn(batch.models,spec.id))continue;
  const before=new Shape(),after=new Shape();
  assert.deepEqual(original.authoring.drawAsset(i,before),[]);
  assert.deepEqual(updated.authoring.drawAsset(i,after),[]);
  assert.ok(after.vertices.every(Number.isFinite));
  assert.ok(after.indices.every((/** @type {number} */ n)=>n>=0 && n<after.vertices.length/11));
  const times=spec.id==='road-chevron'?spec.count:1;
  assert.equal(after.indices.length,batch.models[spec.id].indices.length*times,spec.id);
  triangles+=after.indices.length/3;
  originalTriangles+=before.indices.length/3;
}
for(const item of batch.report)assert.ok(counts[item.id]>0,item.id+' 没有入图');

// Substitute exactly one application import in this trial build. No game
// source, player package, released editor or original GLB is overwritten.
const injected=`
  import {createMapPackageScene as make} from './src/world/map-package-scene.js';
  import {replacementRenderer} from './lab/art/place-roadside.js';
  const models=${JSON.stringify(batch.models)};
  const query=new URLSearchParams(location.search),active=query.get('props')??'all';
  const placed={};
  const used=Object.fromEntries(Object.entries(models).filter(([id])=>active==='all'||active===id));
  const decorate=replacementRenderer(used,placed);
  export function createMapPackageScene(pack) {
    const trial=pack.id===${JSON.stringify(pack.id)}&&pack.mapRevision===${JSON.stringify(pack.mapRevision)};
    if(trial)globalThis.__FORZERO_ART__={placed,active,revision:pack.mapRevision};
    return make(pack, trial&&active!=='original'?{decorate}:undefined);
  }`;
const code=await esbuild.build({
  absWorkingDir:root,format:'iife',target:'es2022',bundle:true,write:false,minify:true,metafile:true,
  stdin:{contents:"import {startRuntime} from './src/runtime.js';startRuntime(forzeroRuntime);",resolveDir:root},
  banner:{js:'(function forzeroRuntime(){'},footer:{js:'})();'},
  define:{'import.meta.forzeroSix':'true','import.meta.forzeroStudio':'false','import.meta.mapEditorPage':JSON.stringify(editor)},
  plugins:[{name:'art-trial',setup(build) {
    build.onResolve({filter:/^\.\/map-package-scene\.js$/},args=>
      args.importer===join(root,'src/world/map-packages.js')?{path:'roadside',namespace:'art'}:undefined);
    build.onLoad({filter:/^roadside$/,namespace:'art'},()=>({contents:injected,resolveDir:root}));
  }}],
});
assert.ok(Object.hasOwn(code.metafile.inputs,'art:roadside'),'装饰替换没有接入游戏');
assert.ok(!Object.keys(code.metafile.inputs).some(name=>/quaternius|maps\/(szu|ucl)[./]|retired-|test-exports/i.test(name)));
const page=stampBuildIdentity(html,{id:'6.0',label:'6.0 DEV · 香港资产试骑'},{labels:2,file:'src/index.html'})
  .replace('<head>','<head><meta name="forzero-platform" content="lab-6">')
  .replace('<!-- @style -->',()=>'<style>'+css.outputFiles[0].text+'</style>')
  .replace('<!-- @script -->',()=>'<script>'+code.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')+'</script><script>'+controls+'</script>');
const report={map:pack.id,revision:pack.mapRevision,mapSHA256:hash(packBytes),pageSHA256:hash(page),
  counts,triangles,originalTriangles,tracks,solids:original.authoring.footprints.length,assets:batch.report};
await mkdir(base,{recursive:true});
await mkdir(out);
await mkdir(join(out,'models'));
await Promise.all([
  writeFile(join(out,'index.html'),page),
  writeFile(join(out,'report.json'),JSON.stringify(report,null,2)),
  writeFile(join(out,'LICENSE.txt'),license),
  writeFile(join(out,'models','manifest.json'),JSON.stringify(batch.manifest,null,2)),
  ...Object.entries(batch.files).map(([name,bytes])=>writeFile(join(out,'models',name),bytes)),
]);
console.log(JSON.stringify({trial:out,counts,triangles,originalTriangles,tracks}));
