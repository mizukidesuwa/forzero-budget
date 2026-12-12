import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { internalSample } from './asset-examples.mjs';
import { exampleMap, inspectPlacement } from '../../src/ui/asset-inspection.js';
import { parseMapPackage } from '../../src/world/map-package-format.js';
import { createMapPackageScene } from '../../src/world/map-package-scene.js';

const root=resolve(import.meta.dirname,'../..');

export async function previewHtml(item) {
  let sample;
  if(item.kind==='public') {
    const map=exampleMap(item.id);
    if(map.assets[0].collides===false && item.definition.parameters.collides?.values===undefined &&
        item.definition.parameters.collides?.type==='boolean') map.assets[0].collides=true;
    const pack=parseMapPackage(JSON.stringify(map));
    sample=inspectPlacement(createMapPackageScene(pack),0,pack.assets[0]);
  } else sample=internalSample(item.symbol);
  const script=await build({absWorkingDir:root,stdin:{resolveDir:root,
    contents:"import {showAssetPreview} from './src/ui/asset-preview.js';showAssetPreview(JSON.parse(document.getElementById('sample').textContent),undefined,true);"},
    bundle:true,write:false,target:'es2022',format:'iife',legalComments:'none'});
  const data=JSON.stringify(sample).replaceAll('<','\\u003c');
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>FORZERO · '+item.id+'</title><body style="background:#131b19"><script id="sample" type="application/json">'+data+
    '</script><script>'+script.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')+'</script></body></html>';
}

export async function writeAssetPreview(item) {
  const directory=resolve(root,'dist-v2','asset-preview');
  await mkdir(directory,{recursive:true});
  const path=resolve(directory,item.id+'.html');
  await writeFile(path,await previewHtml(item));
  return path;
}
