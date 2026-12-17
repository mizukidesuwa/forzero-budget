// @ts-check
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { openTestBrowser } from '../scripts/browser-runner.mjs';
import { platformCapabilities } from '../src/core/platform.js';
import { createPrefixedStorage } from '../src/core/browser-storage.js';
import { assertLocalPage, auditPackages, checkWeb, digest, json, nativeWeb, reports, root, web } from './offline.mjs';
import { controls } from './ride.mjs';

const origin = process.argv.includes('--android-assets') ? nativeWeb : web;
const output = join(reports, 'browser.json');
const marker = 'SixRider';
const legacy = 'LegacyOnly';
const key = 'szu-litchi-driver-1';
/** @type {string[]} */
const seen = [];
/** @type {Record<string,unknown>} */
const result = { status:'running', scope:'desktop-browser', web:origin, requests:seen };
mkdirSync(reports, {recursive:true});

function contracts() {
  checkWeb(origin);
  result.manifest = digest(join(reports,'assets.json'));
  const pkgs = json(join(root,'package-lock.json')).packages;
  auditPackages(pkgs);
  const added = {'node_modules/unknown':{...pkgs['node_modules/tslib']}};
  assert.throws(() => auditPackages({...pkgs,...added}), /Unreviewed/);
  assert.throws(() => auditPackages({...pkgs,'node_modules/tslib':{...pkgs['node_modules/tslib'],license:'unknown'}}));
  const page = readFileSync(join(origin,'index.html'),'utf8');
  assert.throws(() => assertLocalPage(page.replace('src="shell.js"', 'src="https://invalid.example/shell.js"')));
  assert.throws(() => platformCapabilities('mobile-7'));
  assert.equal(platformCapabilities(null).saveFormat,'litchi-save');
  assert.equal(platformCapabilities(null).localServices,true);
  const store = new Map([[key, legacy]]);
  /** @type {Storage} */
  const mock = {
    get length() { return store.size; }, key:i=>[...store.keys()][i]??null, getItem:k=>store.get(k)??null,
    removeItem:k=>store.delete(k), setItem:(k,v)=>store.set(k,v), clear:()=>store.clear(),
  };
  for (const target of ['mobile-6', 'lab-6', 'a'.repeat(64)]) {
    const storage = createPrefixedStorage(mock,target);
    assert.ok(storage);
    assert.equal(storage.getItem(key), null);
    storage.setItem(key, target);
    assert.equal(storage.length, 1);
    assert.equal(storage.getItem(key), target);
    assert.equal(mock.getItem(key), legacy);
  }
  assert.equal(mock.length, 4);
  for (const target of ['mobile-6','lab-6']) {
    assert.equal(platformCapabilities(target).localServices,false);
    assert.equal(platformCapabilities(target).saveFormat,'forzero-6-save');
  }
  result.contracts = 'passed';
}

async function verify() {
  contracts();
  const allowed = new Map([['/', 'text/html'], ['/game.js','text/javascript'], ['/shell.js','text/javascript'], ['/style.css','text/css']]);
  const server = createServer((req,res) => {
    const name = req.url ?? '';
    seen.push(name);
    if (!allowed.has(name)) return res.writeHead(404).end();
    res.writeHead(200, {'Content-Type':allowed.get(name)+'; charset=utf-8','Cache-Control':'no-store'});
    res.end(readFileSync(join(origin,name==='/'?'index.html':name.slice(1))));
  });
  const {rpc,close} = await openTestBrowser({hardwarePreferred:true, timeoutMs:60000});
  try {
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const other = await rpc('Target.createTarget',{url:'about:blank'});
    const {targetId} = await rpc('Target.createTarget',{url:'about:blank'});
    const {sessionId} = await rpc('Target.attachToTarget',{targetId,flatten:true});
    /** @type {import('./ride.mjs').CDP} */
    const call = (method,params={})=>rpc(method,params,sessionId);
    const {evaluate,wait,drive,save,screenshot,ready} = controls(call);
    /** @param {number} width @param {number} height */
    const size = (width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:2,mobile:true});
    /** @param {boolean} offline */
    const network = offline=>call('Network.emulateNetworkConditions',{offline,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await call('Page.enable');
    await call('Network.enable');
    await call('Network.setBlockedURLs',{urls:['https://*']});
    await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
    await size(390,844);
    await call('Page.addScriptToEvaluateOnNewDocument',{source:
      'window.errors=[];window.workers=[];window.dbReads=[];window.oldReads=[];'+
      'addEventListener("error",e=>errors.push(String(e.message)));'+
      'addEventListener("unhandledrejection",e=>errors.push(String(e.reason)));'+
      'addEventListener("securitypolicyviolation",e=>errors.push(e.violatedDirective+" "+e.blockedURI));'+
      'localStorage.setItem("szu-litchi-driver-1",JSON.stringify({name:"LegacyOnly"}));'+
      'for(const fn of ["getItem","setItem","removeItem"]){const orig=Storage.prototype[fn];Storage.prototype[fn]=function(k,...v){if(!k.startsWith("forzero-install:mobile-6:"))oldReads.push([fn,k]);return orig.call(this,k,...v)}}'+
      'const openDb=indexedDB.open.bind(indexedDB);indexedDB.open=(n,...args)=>{dbReads.push(n);return openDb(n,...args)};'+
      'window.Worker=new Proxy(Worker,{construct(cls,args){workers.push(args[0]);return Reflect.construct(cls,args)}});'});
    await call('Page.navigate',{url:'http://127.0.0.1:'+address.port+'/'});
    await ready();
    assert.notEqual(await evaluate('f.ui.driverName.value'), legacy);
    assert.deepEqual(await evaluate('errors'), []);
    await network(true);
    await wait('f.canvas.height>f.canvas.width');
    result.portrait = await evaluate('[f.canvas.width,f.canvas.height]');
    await screenshot('portrait');
    await size(844,390);
    await wait('f.canvas.width>f.canvas.height');
    result.landscape = await evaluate('[f.canvas.width,f.canvas.height]');
    await evaluate('f.ui.expand.click()');
    await wait('document.fullscreenElement===f.stage||f.stage.classList.contains("expanded")');
    result.fullscreen = await evaluate('document.fullscreenElement===f.stage?"native":"css"');
    result.speed = await drive();
    await screenshot('drive');
    await evaluate('f.ui.expand.click()');
    await wait('!document.fullscreenElement&&!f.stage.classList.contains("expanded")');
    await evaluate('f.ui.onlineButton.click()');
    await wait('f.ui.onlineDialog.open');
    assert.ok(await evaluate('f.ui.onlineCreate.disabled && f.ui.onlineJoin.disabled'));
    await evaluate('f.ui.onlineHostInput.value="https://invalid.example";f.ui.onlineHostInput.dispatchEvent(new Event("input"))');
    assert.equal(await evaluate('f.ui.onlineCreate.disabled'), true);
    assert.equal(await evaluate('f.ui.onlineJoin.disabled'), !(await evaluate('Boolean(window.RTCPeerConnection)')));
    await evaluate('f.ui.onlineClose.click()');
    await save(marker);
    const rejected = await evaluate('(async()=>{try{await f.applySaveSnapshot({format:"litchi-save",version:1,storage:{"szu-litchi-driver-1":JSON.stringify({name:"Leak"})}},{preferIncoming:true});return false}catch(e){return e.message}})()');
    assert.equal(rejected,'请选择有效的 FORZERO: BUDGET（或荔园环骑）存档文件。');
    assert.equal(await evaluate('f.ui.driverName.value'), marker);
    await evaluate('window.forzeroExportSave=async(name,body)=>{window.backup={name,data:JSON.parse(body)}};f.ui.saveExport.click()');
    await wait('window.backup?.data?.format==="forzero-6-save"');
    assert.match(await evaluate('backup.name'), /^forzero-6-save-.*\.json$/);
    await evaluate('window.forzeroExportSave=async()=>{throw Error("cancelled-test")};f.ui.saveExport.click()');
    await wait('f.ui.saveStatus.textContent.includes("cancelled-test")');
    await evaluate('delete window.forzeroExportSave;backup.data.storage["szu-litchi-driver-1"]=JSON.stringify({name:"RestoreSix"});f.applySaveSnapshot(backup.data,{preferIncoming:true})');
    assert.equal(await evaluate('f.ui.driverName.value'), 'RestoreSix');
    assert.deepEqual(await evaluate('oldReads'), []);
    assert.ok(await evaluate('dbReads.length>0 && dbReads.every(k=>k==="szu-litchi-friends-mobile-6")'));
    assert.equal(await evaluate('JSON.parse(localStorage["szu-litchi-driver-1"]).name'), legacy);
    result.storage = 'passed';
    await evaluate('f.arriveAtStation(); f.ui.travel.click(); f.ui.travelChoices.querySelector("[data-destination=shunde2]").click()');
    await wait('f.activeCampus==="shunde2"&&!f.pendingCampus&&f.ready');
    assert.ok(await evaluate('workers.some(url=>url.startsWith("blob:"))'));
    result.worker = 'shunde2';
    await screenshot('lake');
    const start = await evaluate('performance.timeOrigin');
    await rpc('Target.activateTarget',other);
    await wait('document.hidden');
    await call('Page.setWebLifecycleState',{state:'frozen'});
    await call('Page.setWebLifecycleState',{state:'active'});
    await call('Page.bringToFront');
    await wait('!document.hidden && f.ready');
    await evaluate('window.before=f.race.rider; window.lose=f.canvas.getContext("webgl2").getExtension("WEBGL_lose_context"); lose.loseContext()');
    await wait('!f.ready');
    await evaluate('lose.restoreContext()');
    await wait('f.ready&&f.race.rider===before&&f.activeCampus==="shunde2"');
    assert.equal(await evaluate('performance.timeOrigin'), start);
    assert.deepEqual(await evaluate('errors'), []);
    result.resume = 'passed';
    await network(false);
    await call('Page.reload',{ignoreCache:true});
    await wait('performance.timeOrigin!=='+start+' && globalThis.__FORZERO__?.ready');
    assert.equal(await evaluate('__FORZERO__.ui.driverName.value'), 'RestoreSix');
    assert.deepEqual(await evaluate('oldReads'), []);
    assert.deepEqual(await evaluate('errors'), []);
    assert.ok(seen.every(name=>allowed.has(name)), JSON.stringify(seen));
    result.reload = 'passed';
  } finally {
    server.close();
    server.closeAllConnections();
    await close();
  }
}

function verifyAll() {
  const summary = join(reports,'checks.json');
  const checks = [];
  for (const [id, ...args] of [
    ['typecheck','../node_modules/typescript/bin/tsc','-p','jsconfig.json','--noEmit'],
    ['sync','build.mjs','--sync'],
    ['browser','verify.mjs','--android-assets'],
    ['pwa','pwa.mjs','--verify'],
  ]) {
    const run = spawnSync(process.execPath,args,{cwd:root, windowsHide:true, encoding:'utf8'});
    const log = join(reports,id+'.log');
    const detail = (run.stdout || '')+(run.stderr || '')+(run.error?.message || '');
    writeFileSync(log,detail);
    checks.push({id,exitCode:run.status,signal:run.signal,log});
    if (run.status !== 0) {
      process.exitCode = run.status ?? 1;
      console.error('[FAIL] '+id+' '+detail.split('\n').filter(Boolean).slice(-2).join(' ').slice(0,320));
      break;
    }
  }
  const state = {status:process.exitCode?'failed':'passed',checks,apk:'not-tested',emulator:'not-tested',ios:'not-tested'};
  writeFileSync(summary,JSON.stringify(state,null,2)+'\n');
  console.log(JSON.stringify({status:state.status,checks:checks.length,report:summary}));
}

if (process.argv.length>3 || (process.argv[2] && !['--all','--android-assets'].includes(process.argv[2]))) {
  throw new Error('Expected --all or --android-assets');
} else if (['@capacitor/app','@capacitor/core','@capacitor/android','@capacitor/cli','tslib']
  .some(pkg=>!existsSync(join(root,'node_modules',pkg,'package.json')))) {
  console.error('[UNAVAILABLE] npm ci --prefix mobile --ignore-scripts');
  process.exitCode = 3;
} else if (process.argv.includes('--all')) {
  verifyAll();
} else {
  try {
    await verify();
    result.status = 'passed';
  } catch (error) {
    process.exitCode = 1;
    result.status = 'failed';
    result.error = error instanceof Error ? error.stack : String(error);
  } finally {
    writeFileSync(output, JSON.stringify(result,null,2)+'\n');
    console.log(JSON.stringify({status:result.status, error:String(result.error ?? '').slice(0,260), report:output}));
  }
}
