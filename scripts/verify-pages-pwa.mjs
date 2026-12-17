import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { openTestBrowser } from './browser-runner.mjs';

// A standalone Pages build also writes a desktop and a development manifest.
// Keep it out of the release candidate consumed by subsequent checks.
const root = resolve(process.env.FORZERO_BUILD_DIR ?? 'dist-v2');
const output = process.argv.includes('--prebuilt') ? root : join(root,'pwa-check');
if (!process.argv.includes('--prebuilt')) {
  const build = spawnSync(process.execPath,['scripts/build.mjs','--pages','--out='+output],{ cwd:resolve(import.meta.dirname,'..'),stdio:'inherit' });
  assert.equal(build.status,0);
}
const directory = join(output,'pages');
const worker = await readFile(join(directory,'sw.js'),'utf8');
const assets = JSON.parse(/const assets = new Set\((\[[^\n]+\])\.map/.exec(worker)[1]);
const firstHash = /const cacheName = cachePrefix \+ "([a-f0-9]+)"/.exec(worker)[1];
const secondHash = firstHash.slice(0,-1) + (firstHash.endsWith('0')?'1':'0');
const version = 'PWA upgrade test';
const files = new Map(await Promise.all(['index.html', ...assets].map(async file=>[file,await readFile(join(directory,file))])));
const firstEntry = assets.find(file=>/^index-[a-f0-9]{20}\.html$/.test(file));
assert.deepEqual(files.get(firstEntry), files.get('index.html'), 'Offline entry must match the published page');
const firstPage = files.get('index.html').toString('utf8');
const firstWorker = firstPage.match(/\.\/sw\.js\?build=[a-f0-9]{20}/)?.[0];
assert.ok(firstWorker, 'Published page must identify its worker revision');
// Simulate both changes made by the Pages builder when the page title changes.
const secondWorker = './sw.js?build=' + secondHash;
assert.notEqual(firstWorker, secondWorker);
const updatedPage = Buffer.from(firstPage.replace('<title>','<title>'+version+' · ').replace(firstWorker,secondWorker));
const secondEntry = `index-${createHash('sha256').update(updatedPage).digest('hex').slice(0,20)}.html`;
const updatedFiles = new Map(files).set('index.html', updatedPage).set(secondEntry, updatedPage);
updatedFiles.delete(firstEntry);
const updatedWorker = worker.replace(firstHash, secondHash).replaceAll(firstEntry, secondEntry);
const scope = '/forzero-budget/';
let offline = false, updated = false;
const types = { html:'text/html', js:'text/javascript', css:'text/css', json:'application/manifest+json', png:'image/png' };

const server = createServer((req,res)=>{
  if (offline) { res.writeHead(503).end(); return; }
  const path = new URL(req.url,'http://localhost').pathname;
  if (!path.startsWith(scope)) { res.writeHead(404).end(); return; }
  const file = path.slice(scope.length) || 'index.html';
  const data = file==='sw.js' ? (updated?updatedWorker:worker) : (updated?updatedFiles:files).get(file);
  if (!data) { res.writeHead(404).end(); return; }
  res.writeHead(200,{'Content-Type':types[file.split('.').at(-1)],'Cache-Control':'no-store'});
  res.end(data);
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
      sessionId,evaluate,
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
  assert.equal(await page.evaluate('navigator.serviceWorker.controller.scriptURL'), new URL(firstWorker, site).href);
  const installability = await rpc('Page.getInstallabilityErrors',{},page.sessionId);
  assert.deepEqual(installability.installabilityErrors,[],'Chromium must find the Pages build installable');
  const manifest = await page.evaluate("fetch(new URL('manifest.json',location.href)).then(response=>response.json())");
  assert.equal(new URL(manifest.start_url,site).href,site);
  assert.equal(manifest.display,'standalone');
  assert.deepEqual(manifest.icons.map(icon=>icon.sizes),['192x192','512x512']);
  await page.evaluate(`(async()=>{
    const f=__FORZERO__;
    localStorage.setItem('szu-litchi-bike-1','prior-installation');
    localStorage.setItem('forzero-language','zh-CN');
    f.openSettings();
    const setting=f.ui.settingsLanguage;
    setting.value='en'; setting.dispatchEvent(new Event('change'));
    f.ui.settingsGraphicsQuality.value='economy';
    f.ui.settingsGraphicsQuality.dispatchEvent(new Event('change'));
    f.closeSettings();
    f.openSettings('bike');
    f.ui.bikeGears.value='short'; f.ui.bikeGears.dispatchEvent(new Event('change'));
    f.closeSettings();
    await caches.open('unrelated-app-cache');
  })()`);
  assert.equal(await page.evaluate("localStorage.getItem('forzero-install:desktop-6:forzero-language')"),'en');
  const save = await page.evaluate("localStorage.getItem('forzero-install:desktop-6:szu-litchi-bike-1')");
  assert.equal(JSON.parse(save).gears,'short');

  offline = true;
  await page.navigate(site+'?offline');
  await page.wait('globalThis.__FORZERO__?.ready && location.search === "?offline"');
  assert.equal(await page.evaluate('__FORZERO__.preferences.graphicsQuality'),'economy');
  await page.evaluate(`(() => {
    const f=__FORZERO__;
    f.openSettings();
    f.ui.settingsGraphicsQuality.value='clear';
    f.ui.settingsGraphicsQuality.dispatchEvent(new Event('change'));
    f.closeSettings();
  })()`);
  assert.equal(await page.evaluate("localStorage.getItem('forzero-install:desktop-6:szu-litchi-bike-1')"),save);
  assert.equal(await page.evaluate("fetch('/forzero-budget/online/time').then(response=>response.status)"),503);

  offline = false;
  updated = true;
  const existingDocument = await page.evaluate('performance.timeOrigin');
  const next = await tab();
  await next.navigate(site+'?updated-online');
  await next.wait(`globalThis.__FORZERO__?.ready && document.title.includes(${JSON.stringify(version)})`);
  await next.wait(`navigator.serviceWorker.getRegistration().then(async registration=>{
    const keys=await caches.keys();
    return registration.active?.state==='activated' && !registration.waiting &&
      registration.active.scriptURL===${JSON.stringify(new URL(secondWorker,site).href)} &&
      keys.includes(${JSON.stringify(cache+secondHash)}) && !keys.includes(${JSON.stringify(cache+firstHash)}) &&
      keys.includes('unrelated-app-cache');
  })`);
  assert.ok(!(await page.evaluate('document.title')).includes(version));
  assert.equal(await page.evaluate('performance.timeOrigin'), existingDocument, 'The open game must retain its document');
  offline = true;
  await next.navigate(site+'index.html?updated-offline');
  await next.wait(`globalThis.__FORZERO__?.ready && location.search==='?updated-offline' &&
    document.title.includes(${JSON.stringify(version)})`);
  assert.equal(await next.evaluate("localStorage.getItem('forzero-install:desktop-6:szu-litchi-bike-1')"),save);
  assert.deepEqual(await next.evaluate("[localStorage.getItem('szu-litchi-bike-1'),localStorage.getItem('forzero-language')]"),['prior-installation','zh-CN']);
  assert.equal(await next.evaluate("document.documentElement.lang"),'en');
  assert.equal(await next.evaluate('__FORZERO__.race.bike.gears'),'short');
  assert.equal(await next.evaluate('__FORZERO__.preferences.graphicsQuality'),'clear');
  console.log('Pages PWA passed online upgrades, offline restart, scoped cache cleanup, API bypass, and saved language, graphics quality and bike build.');
} finally {
  await browser?.close();
  await new Promise(done=>server.close(done));
}
