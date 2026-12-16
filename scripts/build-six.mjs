import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve, relative, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import esbuild from 'esbuild';
import { makeMapEditorPage } from './build-map-author-kit.mjs';
import { stampBuildIdentity } from './build-manifest.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const read=path=>readFile(join(root,path),'utf8');
const hash=data=>createHash('sha256').update(data).digest('hex');
export const output=join(root,'dist-v2/six');

/** Snapshot a trial under a fresh name without replacing either playable control. */
export async function buildSix(trial) {
  const destination=trial===undefined?output:join(output,'trials',trial);
  if(trial!==undefined) {
    assert.match(trial,/^[a-z0-9][a-z0-9-]{0,47}$/);
    await mkdir(join(output,'trials'),{recursive:true});
    await mkdir(destination);
  }
  const [html,style,editor,ride]=await Promise.all([
    read('src/index.html'),read('dist-v2/desktop/style.css'),
    makeMapEditorPage({compact:true}),
    esbuild.build({absWorkingDir:root,entryPoints:['lab/ride.js'],format:'iife',bundle:true,target:'es2022',write:false}),
  ]);
  const reports=[];
  for(const backend of ['classic','native']) {
    const dir=join(destination,backend);
    await mkdir(dir,{recursive:true});
    const result=await esbuild.build({
      absWorkingDir:root,
      stdin:{contents:"import {startRuntime} from './src/runtime.js';startRuntime(forzeroRuntime);",resolveDir:root},
      define:{'import.meta.forzeroSix':String(backend==='native'),'import.meta.forzeroStudio':'true','import.meta.mapEditorPage':JSON.stringify(editor)},
      banner:{js:'(function forzeroRuntime(){'},footer:{js:'})();'},
      format:'iife',bundle:true,target:'es2022',write:false,metafile:true,
    });
    const files=Object.keys(result.metafile.inputs).filter(p=>p!=='<stdin>').sort();
    const source=createHash('sha256');
    for(const path of files) {
      assert.match(path,/^(src|node_modules)\//);
      source.update(path).update(await readFile(join(root,path)));
    }
    const game=result.outputFiles[0].contents;
    const template=stampBuildIdentity(html,{label:'6.0 DEV · '+(backend==='classic'?'WebGL':'原生光照')},{labels:2,file:'src/index.html'})
      .replace('<head>','<head>\n<meta name="forzero-platform" content="lab-6">')
      .replace('<!-- @style -->','<link rel="stylesheet" href="style.css">')
      .replace('<!-- @script -->','<script src="game.js"></script><script src="ride.js"></script>');
    if(backend==='native') {
      const offline=template.replace('content="lab-6"','content="mobile-6"')
        .replace('<link rel="stylesheet" href="style.css">',()=>'<style>\n'+style+'\n</style>')
        .replace('<script src="game.js"></script><script src="ride.js"></script>',()=>'<script>\n'+result.outputFiles[0].text+'\n</script>');
      await writeFile(join(destination,'native-offline.html'),offline);
      // Keep the regular offline entry unchanged. This separate copy boots
      // straight into the Hong Kong test section, even from a local file.
      const launch=ride.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
      const playable=offline.replace(/<\/body>\s*<\/html>\s*$/i,end=>'<script>\n'+launch+'\n</script>\n'+end);
      assert.ok(playable.includes(launch),'Missing standalone ride controller');
      for(const suffix of ['','-rain']) {
        const hongKong=playable.replace('<head>', '<head><meta name="six-ride" content="hong-kong'+suffix+'">');
        await writeFile(join(destination,'hk'+suffix+'-offline.html'),hongKong);
      }
    }
    const assets={'game.js':game,'style.css':style,'index.html':template,'ride.js':ride.outputFiles[0].contents};
    const manifest={backend,commit:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),
      source:source.digest('hex'),lock:hash(await read('package-lock.json')),
      esbuild:esbuild.version,files:{}};
    for(const [name,data] of Object.entries(assets)) {
      await writeFile(join(dir,name),data);
      manifest.files[name]={sha256:hash(data),bytes:Buffer.byteLength(data)};
    }
    await writeFile(join(dir,'identity.json'),JSON.stringify(manifest,null,2));
    reports.push({backend,bytes:game.length,sha256:hash(game)});
  }
  console.log(JSON.stringify({directory:relative(root,destination),reports}));
  return reports;
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const args=process.argv.slice(2);
  assert.ok(!args.length || (args.length===1 && args[0].startsWith('--trial=')),'Use --trial=<new-name>');
  await buildSix(args[0]?.slice(8));
}
