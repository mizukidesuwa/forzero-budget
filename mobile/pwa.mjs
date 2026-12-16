// @ts-check
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openTestBrowser } from '../scripts/browser-runner.mjs';
import { writePagesBuild } from '../scripts/build-pages.mjs';
import { describeBuildFile } from '../scripts/build-manifest.mjs';
import { controls } from './ride.mjs';
import { checkWeb, reports, root, web } from './offline.mjs';

const folder = join(root,'pwa');
const scope = '/forzero-6/';
const serve = process.argv.includes('--serve');
const verify = process.argv.includes('--verify');
const report = join(reports,'pwa.json');
const types = new Map([
  ['html','text/html'], ['css','text/css'], ['js','text/javascript'], ['png','image/png'], ['json','application/manifest+json'],
]);
/** @type {Record<string,unknown>} */
const status = { build:'pending', browser:verify?'pending':'not-requested', iosDevice:'unverified' };
let offline = false;

function buildPwa() {
  checkWeb();
  // Native plugins belong to the Android bundle only. The existing Pages
  // producer versions the offline entry, CSS, JS and icons as one cache.
  const registration = "if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js', { updateViaCache:'none' }).catch(console.warn);";
  const hash = createHash('sha256').update(registration).digest('base64');
  const html = readFileSync(join(web,'index.html'),'utf8')
    .replace('<script src="shell.js"></script>', '')
    .replace("script-src 'self'", "script-src 'self' 'sha256-" + hash + "'");
  assert.ok(html.includes('name="forzero-platform" content="mobile-6"') && !html.includes('shell.js'));
  const dir = writePagesBuild(folder,join(root,'../src'),{
    html, css:readFileSync(join(web,'style.css')), script:readFileSync(join(web,'game.js')),
  });
  const assets = readdirSync(dir).sort();
  assert.ok(readFileSync(join(dir,'index.html'),'utf8').includes('<script>'+registration+'</script>'));
  assert.equal(assets.length,8);
  for (const name of assets) assert.match(name,/^(?:sw\.js|index\.html|manifest\.json|icon-(?:192|512)\.png|(?:index|style|game)-[a-f0-9]{20}\.(?:html|css|js))$/);
  status.build = 'passed';
  status.directory = dir;
  status.assets = assets.map(file=>describeBuildFile(dir,file));
  return new Map(assets.map(file=>[file,readFileSync(join(dir,file))]));
}

/** @param {string} site */
async function test(site) {
  const {rpc,close} = await openTestBrowser({hardwarePreferred:true,timeoutMs:60000});
  try {
    const {targetId} = await rpc('Target.createTarget',{url:'about:blank'});
    const {sessionId} = await rpc('Target.attachToTarget',{targetId,flatten:true});
    /** @type {import('./ride.mjs').CDP} */
    const call = (method,params={})=>rpc(method,params,sessionId);
    const {ready, wait, evaluate, save, drive} = controls(call);
    await call('Emulation.setDeviceMetricsOverride',{width:844,height:390,deviceScaleFactor:2,mobile:true});
    await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
    await call('Page.enable');
    await call('Page.navigate',{url:site});
    await ready();
    await wait('Boolean(navigator.serviceWorker.controller)');
    assert.deepEqual((await call('Page.getInstallabilityErrors')).installabilityErrors,[]);
    await save('SixPwa');
    const original = await evaluate('performance.timeOrigin');
    offline = true;
    await call('Page.navigate',{url:site+'?offline'});
    await wait('location.search==="?offline" && performance.timeOrigin!=='+original+' && globalThis.__FORZERO__?.ready');
    await ready();
    assert.equal(await evaluate('f.ui.driverName.value'), 'SixPwa');
    assert.equal(await evaluate('localStorage.getItem("szu-litchi-driver-1")'), null);
    assert.equal(await evaluate('fetch("online/time").then(r=>r.status)'),503);
    status.speed = await drive();
    status.browser = 'passed';
  } finally { await close(); }
}

async function run() {
  assert.ok(!(serve && verify));
  const assets = buildPwa();
  if (!serve && !verify) return;
  const server = createServer((req,res)=>{
    if (offline) return res.writeHead(503).end();
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (!path.startsWith(scope)) return res.writeHead(404).end();
    const name = path.slice(scope.length) || 'index.html';
    if (!assets.has(name)) return res.writeHead(404).end();
    const type = types.get(name.split('.').pop() ?? '');
    assert.ok(type);
    res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});
    res.end(assets.get(name));
  });
  server.listen(serve ? 6176 : 0, '127.0.0.1');
  await once(server,'listening');
  const address = server.address();
  assert.ok(address && typeof address!=='string');
  const site = 'http://127.0.0.1:'+address.port+scope;
  if (serve) { console.log(site); return; }
  try { await test(site); }
  finally { server.close(); server.closeAllConnections(); }
}

mkdirSync(reports,{recursive:true});
try { await run(); }
catch (error) {
  process.exitCode = 1;
  status.error = error instanceof Error ? error.stack : String(error);
  status[status.build==='passed' ? 'browser' : 'build'] = 'failed';
} finally {
  writeFileSync(verify ? report : join(reports,'pwa-build.json'),JSON.stringify(status,null,2)+'\n');
  console.log(JSON.stringify({build:status.build,browser:status.browser,error:String(status.error ?? '').slice(0,200),
    report:verify ? report : join(reports,'pwa-build.json')}));
}
