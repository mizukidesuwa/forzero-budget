import { createServer } from 'node:http';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, extname, resolve, relative, isAbsolute } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { comparisonDirectory, comparisonShots as hkShots } from '../lab/comparison-output.mjs';

const root=resolve(import.meta.dirname,'..');
const dir=join(root,'dist-v2/six');
const mime={'.js':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json',
  '.wasm':'application/wasm','.glb':'model/gltf-binary','.gltf':'model/gltf+json','.txt':'text/plain','.png':'image/png'};
const routes={
  native:join(dir,'native'),classic:join(dir,'classic'),
  physics:join(root,'lab/physics/dist'),art:join(root,'lab/art/dist'),
};
const labFiles=new Set(['index.html','dashboard.css','dashboard.js']);
const reports=['repeat','rain2','reverse','day','motion','lake','whut','reservoir','avenue','fallback'];
reports.unshift(...hkShots.map(row=>row.name));
function hashOf(backend) {
  const path=join(dir,backend,'identity.json');
  return existsSync(path)?JSON.parse(readFileSync(path)).files['game.js'].sha256:null;
}

function data() {
  const result={};
  const current=hashOf('native'),classic=hashOf('classic');
  const screenshots=comparisonDirectory(dir);
  for(const name of reports) {
    const path=join(name.startsWith('hk-')?screenshots:dir,name,'comparison.json');
    if(!existsSync(path)) continue;
    const {browser,settings,results,comparison,capture,imageRuns,campus,scenario,bundleSha256}=JSON.parse(readFileSync(path));
    if(!current || bundleSha256?.after!==current) continue;
    const reference=bundleSha256.before===classic?'经典 WebGL':'6.0 · '+bundleSha256.before.slice(0,10);
    const label=hkShots.find(row=>row.name===name)?.label;
    result[name]={browser,settings,reference,label,comparison,frames:capture.frames,canvas:imageRuns.after.canvas,campus,scenario,
      runs:results.length,device:imageRuns.after.renderer};
  }
  return result;
}

export function serve(port=6160) {
  const server=createServer((req,res)=>{
    function end(status,message) { res.writeHead(status,{'Content-Type':'text/plain'});res.end(message); }
    if(!['GET','HEAD'].includes(req.method)) return end(405,'Read-only');
    if(req.headers.host!=='127.0.0.1:'+server.address().port) return end(403,'Invalid host');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cache-Control','no-store');
    try {
      const path=new URL(req.url,'http://127.0.0.1').pathname.slice(1)||'index.html';
      if(path==='compare.html' && existsSync(join(comparisonDirectory(dir),'compare.html'))) {
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
        res.end(readFileSync(join(comparisonDirectory(dir),'compare.html')));
        return;
      }
      if(path==='reports.json') {
        res.writeHead(200,{'Content-Type':'application/json'});
        res.end(JSON.stringify(data()));
        return;
      }
      const [folder,...parts]=path.split('/');
      let base=Object.hasOwn(routes,folder)?routes[folder]:null;
      let file=parts.join('/')||'index.html';
      if(labFiles.has(path)) {base=join(root,'lab');file=path;}
      if(reports.includes(folder) && /^(before|after)-[0-9]+\.png$/.test(file))
        base=join(folder.startsWith('hk-')?comparisonDirectory(dir):dir,folder);
      if(!base || !/^[\w.-]+$/.test(file) || !Object.hasOwn(mime,extname(file))) return end(404,'Unknown resource');
      const source=realpathSync(join(base,file));
      const local=relative(realpathSync(base),source);
      if(isAbsolute(local)||local.startsWith('..')||!statSync(source).isFile()) return end(403,'Forbidden');
      res.setHeader('Content-Type',mime[extname(file)]);
      res.end(readFileSync(source));
    } catch { end(404,'Missing resource'); }
  });
  return new Promise((ok,fail)=>{
    server.once('error',fail);
    server.listen(port,'127.0.0.1',()=>ok(server));
  });
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  if(!existsSync(join(dir,'native/index.html'))) throw Error('Run npm run build and node scripts/build-six.mjs first');
  const server=await serve();
  const url='http://127.0.0.1:'+server.address().port+'/';
  console.log('FORZERO 6.0   '+url+'   Ctrl+C to stop');
  if(process.argv.includes('--open')) {
    const exe=[process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.LOCALAPPDATA].filter(Boolean)
      .flatMap(base=>['Google/Chrome/Application/chrome.exe','Microsoft/Edge/Application/msedge.exe'].map(path=>join(base,path))).find(existsSync);
    if(exe) spawn(exe,['--user-data-dir='+join(dir,'profile'),'--no-first-run','--no-default-browser-check',url],
      {detached:true,stdio:'ignore'}).unref();
    else console.log('Open '+url+' in a browser.');
  }
}
