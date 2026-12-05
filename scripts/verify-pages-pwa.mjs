import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { openTestBrowser } from './browser-runner.mjs';

const output = resolve(process.env.FORZERO_BUILD_DIR ?? 'dist-v2');
if (!process.argv.includes('--prebuilt')) {
  const build = spawnSync(process.execPath,['scripts/build.mjs','--pages','--out='+output],{ cwd:resolve(import.meta.dirname,'..'),stdio:'inherit' });
  assert.equal(build.status,0);
}
const directory = join(output,'pages');
const worker = await readFile(join(directory,'sw.js'),'utf8');
const assets = JSON.parse(/const assets = new Set\((\[[^\n]+\])\.map/.exec(worker)[1]);
const firstHash = /const cacheName = cachePrefix \+ "([a-f0-9]+)"/.exec(worker)[1];
const secondHash = firstHash.slice(0,-1) + (firstHash.endsWith('0')?'1':'0');
const files = new Map(await Promise.all(assets.map(async file=>[file,await readFile(join(directory,file))])));
const scope = '/forzero-budget/';
const version = 'PWA upgrade test';
let offline = false, updated = false;
const types = { html:'text/html', js:'text/javascript', css:'text/css', json:'application/manifest+json', png:'image/png' };

const server = createServer((req,res)=>{
  if (req.url==='/probe') { res.writeHead(200,{'Content-Type':'text/html'}).end('<title>Probe</title>'); return; }
  if (offline) { res.writeHead(503).end(); return; }
  const path = new URL(req.url,'http://localhost').pathname;
  if (!path.startsWith(scope)) { res.writeHead(404).end(); return; }
  const file = path.slice(scope.length) || 'index.html';
  const data = file==='sw.js' ? (updated?worker.replace(firstHash,secondHash):worker) : files.get(file);
  if (!data) { res.writeHead(404).end(); return; }
  res.writeHead(200,{'Content-Type':types[file.split('.').at(-1)],'Cache-Control':'no-store'});
  res.end(updated && file==='index.html' ? data.toString('utf8').replace('<title>','<title>'+version+' · ') : data);
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const site = origin+scope;
const cache = 'forzero-pages:' + site + ':';
let browser;
try {
  browser = await openTestBrowser();
  const {rpc} = browser;
  async function tab() {
    const {targetId} = await rpc('Target.createTarget',{url:'about:blank'});
    const {sessionId} = await rpc('Target.attachToTarget',{targetId,flatten:true});
    await rpc('Page.enable',{},sessionId);
    async function evaluate(expression) {
      const result = await rpc('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},sessionId);
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    }
    return {
      sessionId,evaluate,close:()=>rpc('Target.closeTarget',{targetId}),
      async navigate(url) { assert.ok(!(await rpc('Page.navigate',{url},sessionId)).errorText); },
      async wait(expression) {
        const deadline = Date.now()+20_000;
        while (!await evaluate(expression)) {
          if (Date.now()>deadline) throw Error('Timed out: '+expression);
          await delay(125);
        }
      },
    };
  }

  const page = await tab();
  await page.navigate(site);
  await page.wait('globalThis.__FORZERO__?.ready && Boolean(navigator.serviceWorker.controller)');
  const installability = await rpc('Page.getInstallabilityErrors',{},page.sessionId);
  assert.deepEqual(installability.installabilityErrors,[],'Chromium must find the Pages build installable');
  const manifest = await page.evaluate("fetch(new URL('manifest.json',location.href)).then(response=>response.json())");
  assert.equal(new URL(manifest.start_url,site).href,site);
  assert.equal(manifest.display,'standalone');
  assert.deepEqual(manifest.icons.map(icon=>icon.sizes),['192x192','512x512']);
  await page.evaluate(`(async()=>{
    const f=__FORZERO__;
    f.openSettings();
    const setting=f.ui.settingsLanguage;
    setting.value='en'; setting.dispatchEvent(new Event('change'));
    f.closeSettings();
    f.openSettings('bike');
    f.ui.bikeGears.value='short'; f.ui.bikeGears.dispatchEvent(new Event('change'));
    f.closeSettings();
    await caches.open('unrelated-app-cache');
  })()`);
  assert.equal(await page.evaluate("localStorage.getItem('forzero-language')"),'en');
  const save = await page.evaluate("localStorage.getItem('szu-litchi-bike-1')");
  assert.equal(JSON.parse(save).gears,'short');

  offline = true;
  await page.navigate(site+'?offline');
  await page.wait('globalThis.__FORZERO__?.ready && location.search === "?offline"');
  assert.equal(await page.evaluate("localStorage.getItem('szu-litchi-bike-1')"),save);
  assert.equal(await page.evaluate("fetch('/forzero-budget/online/time').then(response=>response.status)"),503);

  offline = false;
  updated = true;
  await page.evaluate("navigator.serviceWorker.getRegistration().then(reg=>reg.update()).then(()=>true)");
  await page.wait("navigator.serviceWorker.getRegistration().then(reg=>reg.waiting?.state==='installed')");
  assert.ok(!(await page.evaluate('document.title')).includes(version));
  const probe = await tab();
  await probe.navigate(origin+'/probe');
  await page.close();
  await probe.wait(`caches.keys().then(keys=>keys.includes(${JSON.stringify(cache+secondHash)}) &&
    !keys.includes(${JSON.stringify(cache+firstHash)}) && keys.includes('unrelated-app-cache'))`);
  offline = true;
  const next = await tab();
  await next.navigate(site+'?updated-offline');
  await next.wait(`globalThis.__FORZERO__?.ready && document.title.includes(${JSON.stringify(version)})`);
  assert.equal(await next.evaluate("localStorage.getItem('szu-litchi-bike-1')"),save);
  assert.equal(await next.evaluate("document.documentElement.lang"),'en');
  assert.equal(await next.evaluate('__FORZERO__.race.bike.gears'),'short');
  console.log('Pages PWA passed scoped offline startup, API bypass, worker replacement, and saved language and bike build across an offline restart.');
} finally {
  await browser?.close();
  await new Promise(done=>server.close(done));
}
