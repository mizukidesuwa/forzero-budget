import { assetIndex } from './lib/asset-index.mjs';
import { previewHtml } from './lib/asset-preview.mjs';
import { deckFixture } from './fixtures/deck-contract.mjs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, unlink, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { setTimeout as delay } from 'node:timers/promises';
import { makeMapAuthorKit } from './build-map-author-kit.mjs';
import { buildIdentity } from './build-manifest.mjs';
import { openTestBrowser } from './browser-runner.mjs';
import { createRideServer, loadStaticAssets } from '../server/server.mjs';
import { prepareHostedMap } from '../server/map-packages.mjs';
import { isRetiredMapId, mapDefinitions } from '../src/data/maps.js';
import { installStoragePrefix } from '../src/core/browser-storage.js';
import { buildRidingScene, coursesByCampus, setActiveCampus, setStorage } from '../src/test-exports.js';
import '../src/world/bundled-maps.js';
import { installMapPackage, installedMapPackagesKey } from '../src/world/map-packages.js';
import { rideCourse } from './lib/drive-course.mjs';

const { id } = buildIdentity(JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')));
const { archive } = await makeMapAuthorKit(id);
const files = new Map();
for (let at=0;archive.readUInt32LE(at)===0x04034b50;) {
  const end = at+30+archive.readUInt16LE(at+26), size = archive.readUInt32LE(at+18);
  const name = archive.toString('utf8',at+30,end);
  files.set(name,inflateRawSync(archive.subarray(end,end+size)));
  at=end+size;
}
const scratch = await mkdtemp(join(tmpdir(),'forzero-editor-'));
const editorPath = join(scratch,'map-editor.html');
const modelPath = join(scratch,'sculpture.html');
await writeFile(editorPath,files.get('map-editor.html'));
let browser, server;

try {
  browser = await openTestBrowser({launchArgs:['--window-size=1360,880']});
  const { rpc } = browser;
  async function page(url, isolate = false) {
    const context = isolate ? await rpc('Target.createBrowserContext',{disposeOnDetach:true}) : {};
    const { targetId } = await rpc('Target.createTarget',{url:'about:blank',...context});
    const { sessionId } = await rpc('Target.attachToTarget',{targetId,flatten:true});
    await rpc('Page.enable',{},sessionId);
    await rpc('Page.navigate',{url},sessionId);
    const evaluate = async expression => {
      const response = await rpc('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true},sessionId);
      if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
      return response.result.value;
    };
    const wait = async (expression,label) => {
      const until=Date.now()+45_000;
      while (!(await evaluate(expression))) {
        if (Date.now()>until) throw new Error(label+': '+await evaluate("document.getElementById('onlineStatus')?.textContent ?? document.getElementById('validation')?.textContent ?? ''"));
        await delay(120);
      }
    };
    return {sessionId,evaluate,wait};
  }

  const editor = await page(pathToFileURL(editorPath).href);
  await editor.wait("document.getElementById('validation')?.textContent.includes('校验通过')",'Offline map editor startup');
  await editor.evaluate(`(() => {
    const files = new DataTransfer(), select = document.getElementById('catalog-file');
    files.items.add(new File([${JSON.stringify(files.get('ASSETS.json').toString())}],'ASSETS.json'));
    select.files=files.files;
    select.dispatchEvent(new Event('change'));
    const config = [...document.querySelectorAll('#inspector label')].find(item=>item.firstChild.textContent==='地图 ID').querySelector('input');
    config.value='editor-roundtrip';
    config.dispatchEvent(new Event('change'));
  })()`);
  const assetCount = Object.keys(JSON.parse(files.get('ASSETS.json')).assets).length;
  await editor.wait("document.querySelectorAll('#assets button').length==="+assetCount,'v1–v9 asset catalog');
  const dimensions = await editor.evaluate(`(() => {
    document.getElementById('fit').click();
    const canvas = document.getElementById('canvas'), {x,y,width,height} = canvas.getBoundingClientRect();
    const scale=Math.min((width-44)/200,(height-44)/140);
    return {x:x+width/2,y:y+height/2,scale};
  })()`);
  const {x,y,scale} = dimensions;
  const send = (type,x,y,button='left',buttons=0) => rpc('Input.dispatchMouseEvent',{type,x,y,button,buttons,clickCount:type==='mouseMoved'?0:1},editor.sessionId);
  async function drag(x0,y0,x1,y1) {
    await send('mouseMoved',x0,y0,'none');
    await send('mousePressed',x0,y0,'left',1);
    await send('mouseMoved',x1,y1,'none',1);
    await send('mouseReleased',x1,y1);
  }
  await drag(x+80*scale,y,x+85*scale,y);
  await editor.evaluate("document.querySelector('[data-mode=terrain]').click()");
  await drag(x-100*scale,y-70*scale,x-100*scale,y-70*scale-15);
  await editor.evaluate(`(() => {
    const dataTransfer=new DataTransfer();
    dataTransfer.setData('application/x-forzero-asset','park-pavilion');
    document.getElementById('canvas').dispatchEvent(new DragEvent('drop',{clientX:${x},clientY:${y+28*scale},dataTransfer}));
  })()`);
  await editor.wait("!document.getElementById('export-map').disabled && document.getElementById('validation')?.textContent.includes('校验通过')",'Offline edited scene validation');

  async function verifyPreview(tab,name,triangles,solids) {
    await tab.wait("document.getElementById('asset-3d')?.dataset.view",'3D asset preview');
    const stats=await tab.evaluate(`(() => {
      const panel=document.getElementById('asset-preview');
      const canvas=panel.querySelector('#asset-3d'),gl=canvas.getContext('webgl2');
      const poses=[],images=[];
      for(const button of panel.querySelectorAll('footer button')) {
        button.click();
        poses.push(canvas.dataset.view);
        const bytes=new Uint8Array(canvas.width*canvas.height*4);
        gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
        let lit=0;
        for(let i=0;i<bytes.length;i+=4) if(bytes[i]>65 || bytes[i+1]>85) lit++;
        images.push(lit);
      }
      const overlay=panel.querySelector('canvas+canvas');
      const toggle=panel.querySelector('input'), previous=overlay.toDataURL();
      toggle.click();
      return {open:panel.open,name:panel.querySelector('strong').textContent,stats:panel.querySelector('output').textContent,
        poses,images,error:gl.getError(),toggle:overlay.toDataURL()!==previous};
    })()`);
    assert.equal(stats.name,name);
    assert.ok(stats.open && stats.stats.includes(triangles+' 三角面') && stats.stats.includes(solids+' 处足迹'),JSON.stringify(stats));
    assert.equal(stats.error,0);
    assert.equal(new Set(stats.poses).size,4);
    assert.ok(stats.images.every(lit=>lit>100) && new Set(stats.images).size>=3,JSON.stringify(stats));
    assert.equal(stats.toggle,solids>0);
  }
  await editor.evaluate("document.getElementById('inspect-asset').click()");
  await verifyPreview(editor,'park-pavilion',884,6);
  const box=await editor.evaluate("document.getElementById('asset-3d').getBoundingClientRect().toJSON()");
  await drag(box.x+60,box.y+60,box.x+140,box.y+90);
  assert.notEqual(await editor.evaluate("document.getElementById('asset-3d').dataset.view"),'0.000,1.570');
  await editor.evaluate("document.getElementById('asset-close').click()");
  await editor.wait("!document.getElementById('asset-preview').open",'Close preview');
  await writeFile(modelPath,await previewHtml(assetIndex().find(r=>r.id==='emitLeapingCarp')));
  const sculpture=await page(pathToFileURL(modelPath).href);
  await verifyPreview(sculpture,'emitLeapingCarp',924,0);
  console.log('Verified offline pavilion and standalone carp geometry, four rendered views, rotation and six footings.');

  const exportScene = () => editor.evaluate(`(async () => {
    const create=URL.createObjectURL, click=HTMLAnchorElement.prototype.click;
    let download;
    URL.createObjectURL=blob=>{download=blob;return create.call(URL,blob);};
    HTMLAnchorElement.prototype.click=()=>{};
    try { document.getElementById('export-map').click(); return JSON.parse(await download.text()); }
    finally { URL.createObjectURL=create; HTMLAnchorElement.prototype.click=click; }
  })()`);
  assert.equal((await exportScene()).assetVersion,6);
  await editor.evaluate(`(() => {
    const canvas=document.getElementById('canvas');
    for(const [i,id] of ['portal-crane','sawtooth-hall','transfer-plant','lock-gate','rock-bench'].entries()){
      const dataTransfer=new DataTransfer();
      dataTransfer.setData('application/x-forzero-asset',id);
      canvas.dispatchEvent(new DragEvent('drop',{clientX:${x}+(i-2)*37*${scale},clientY:${y-38*scale},dataTransfer}));
    }
  })()`);
  await editor.wait("!document.getElementById('export-map').disabled && document.getElementById('validation').textContent.includes('校验通过')",'Industrial scene validation');
  const industrial = await exportScene();
  assert.equal(industrial.id,'editor-roundtrip');
  assert.equal(industrial.assetVersion,8);
  assert.deepEqual(industrial.assets.slice(1).map(a=>a.id),['portal-crane','sawtooth-hall','transfer-plant','lock-gate','rock-bench']);
  await editor.evaluate(`(() => {
    for(const [i,id] of ['cycle-shelter','campus-arcade'].entries()){
      const dataTransfer=new DataTransfer();
      dataTransfer.setData('application/x-forzero-asset',id);
      document.getElementById('canvas').dispatchEvent(new DragEvent('drop',{
        clientX:${x+37*scale}-i*${scale*45},clientY:${y+34*scale},dataTransfer
      }));
    }
  })()`);
  await editor.wait("!document.getElementById('export-map').disabled && document.getElementById('validation').textContent.includes('校验通过')",'Campus gallery validation');
  const exported=await exportScene();
  assert.equal(exported.id,'editor-roundtrip');
  assert.equal(exported.assetVersion,9);
  assert.deepEqual(exported.assets.slice(0,-2),industrial.assets);
  assert.equal(exported.assets.at(-2).id,'cycle-shelter');
  assert.equal(exported.assets.at(-1).id,'campus-arcade');
  assert.ok(exported.assets.slice(1).every(a=>a.collides===false && a.scale===1));
  assert.equal(exported.assets[0].id,'park-pavilion');
  assert.ok(Math.abs(exported.roads[0].points[1][0]-85)<.5,JSON.stringify(exported.roads[0].points));
  assert.ok(Math.abs(exported.terrain.heights[0]-1.5)<.05);

  await editor.evaluate(`(() => {
    const transfer = new DataTransfer(), select = document.getElementById('map-file');
    transfer.items.add(new File([${JSON.stringify(deckFixture)}],'fixture-deck.json'));
    select.files=transfer.files; select.dispatchEvent(new Event('change'));
  })()`);
  await editor.wait(`document.getElementById('validation').textContent.includes('校验通过') &&
    [...document.querySelectorAll('#inspector input')].some(input=>input.value==='fixture-deck')`,'Open the v6 compatibility fixture in the offline editor');

  const storage = new Map();
  setStorage({getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)});
  installMapPackage(JSON.stringify(exported));
  setActiveCampus(exported.id);
  buildRidingScene(exported.id);
  const run = rideCourse(coursesByCampus[exported.id][0],false,90);
  assert.equal(run.phase,'done');
  assert.equal(run.passed,exported.courses[0].gates.length);

  const assets = await loadStaticAssets(pathToFileURL(resolve(process.env.FORZERO_RELEASE_DIR ?? 'dist-v2/desktop','index.html')));
  const hosted = prepareHostedMap(JSON.stringify(exported));
  const builtIn = mapDefinitions().filter(map => map.id!==hosted.id && !isRetiredMapId(map.id));
  assert.deepEqual(builtIn.map(map => map.id).sort(),
    ['bloomsbury','gdut','shunde','shunde2','tai-tam-tuk','whut','yuehai','zzu']);
  const storedMaps = `localStorage.getItem(${JSON.stringify(installStoragePrefix('desktop-6')+installedMapPackagesKey)})`;
  server = createRideServer({assets,maps:builtIn,iceServers:[]});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin = 'http://127.0.0.1:'+server.address().port;
  async function game(pack) {
    const app = await page(origin,true);
    await app.wait('globalThis.__FORZERO__?.ready===true','Game startup');
    assert.equal(await app.evaluate('__FORZERO__.activeCampus'),'tai-tam-tuk');
    assert.equal(await app.evaluate(storedMaps),null);
    if (!pack) return app;
    await app.evaluate(`(() => {
      const f=__FORZERO__; f.stage.style.display='none'; f.openSettings();
      const upload=new DataTransfer();
      upload.items.add(new File([${JSON.stringify(JSON.stringify(pack))}],'map.json',{type:'application/json'}));
      const input=document.getElementById('mapPackageFile');
      input.files=upload.files; input.dispatchEvent(new Event('change'));
    })()`);
    await app.wait("document.getElementById('mapPackageStatus').textContent.includes('已安装')",'Import editor export in game');
    assert.equal(JSON.parse(await app.evaluate(storedMaps))[0].id,pack.id);
    await app.evaluate('__FORZERO__.closeSettings()');
    return app;
  }
  const host = await game(exported);
  await host.evaluate(`(() => {
    const f=__FORZERO__; f.ui.exitActivity.click(); f.arriveAtStation(); f.ui.travel.click();
  })()`);
  await host.wait(`Boolean(__FORZERO__.ui.travelChoices.querySelector('[data-destination=${exported.id}]'))`,'Imported map appears at the travel station');
  await host.evaluate(`__FORZERO__.ui.travelChoices.querySelector('[data-destination=${exported.id}]').click()`);
  await host.wait(`__FORZERO__.activeCampus==='${exported.id}' && !__FORZERO__.pendingCampus`,'Host travel to authored course');
  await host.evaluate(`(() => {
    const u=__FORZERO__.ui;u.onlineButton.click();u.onlineFormat.value='bo1';u.onlineTuningTime.value='0';u.onlineCreate.click();
  })()`);
  await host.wait('__FORZERO__.onlineRoom?.course && __FORZERO__.onlineRoom.clockReady','Host the imported map');
  const route = await host.evaluate('__FORZERO__.onlineRoom.state.route');
  assert.equal(route.mapHash,hosted.mapHash);
  const code = await host.evaluate('__FORZERO__.onlineRoom.state.code');
  const protocol = await host.evaluate('__FORZERO__.onlineRoom.state.protocol');
  const postPackage = mapPackage => fetch(origin+'/online/rooms',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({protocol,format:'bo1',route,mapPackage}),
  });
  assert.equal((await postPackage({...exported,roads:[]})).status,400,'Reject a map with invalid scene data');
  assert.equal((await postPackage({...exported,name:'x'.repeat(280_000)})).status,413,'Enforce the upload size limit');
  const mapQuery = new URLSearchParams({map:route.campus,revision:route.mapRevision});
  assert.equal((await fetch(origin+'/online/map-package?'+mapQuery)).status,404,'The uploaded map is scoped to the room');
  async function submitJoin(app) {
    await app.evaluate(`(() => {
      const u=__FORZERO__.ui;u.onlineButton.click();u.onlineCodeInput.value=${JSON.stringify(code)};u.onlineJoinForm.requestSubmit();
    })()`);
  }
  const conflict = structuredClone(exported);
  conflict.assets[0].x += 5;
  const wrong = await game(conflict);
  await submitJoin(wrong);
  await wrong.wait("document.getElementById('onlineStatus').textContent==='地图包内容不同，请安装房主那一份。'",'Reject different same-revision content');
  assert.equal(await host.evaluate('__FORZERO__.onlineRoom.state.players.length'),1);
  const peer = await game();
  await peer.evaluate("Object.defineProperty(crypto,'subtle',{value:undefined})");
  await submitJoin(peer);
  await peer.wait('__FORZERO__.onlineRoom?.course && __FORZERO__.onlineRoom.clockReady','Guest receives and rebuilds the room map');
  assert.equal(await peer.evaluate(storedMaps),null);
  for (const app of [host,peer]) {
    await app.wait("__FORZERO__.onlineRoom.peers.size===1 && [...__FORZERO__.onlineRoom.peers.values()].some(p=>p.channel?.readyState==='open')",'Authored room WebRTC');
    await app.evaluate('__FORZERO__.ui.onlineReady.click()');
  }
  await host.wait('__FORZERO__.onlineRoom.state.players.every(p=>p.ready)','Both verified maps are ready');
  await host.evaluate('__FORZERO__.ui.onlineStart.click()');
  await peer.wait("__FORZERO__.onlineRoom.state.phase==='race' && __FORZERO__.race.online",'Launch authored online round');
  await peer.evaluate(`(() => {
    globalThis.qaLeaveErrors = [];
    window.addEventListener('error', event => globalThis.qaLeaveErrors.push(event.message || String(event.error)));
    window.addEventListener('unhandledrejection', event => globalThis.qaLeaveErrors.push(String(event.reason)));
    const nativeRaf = window.requestAnimationFrame.bind(window);
    let heldCallback = null;
    globalThis.qaLeaveFrames = 0;
    globalThis.qaLeaveBoundary = false;
    window.requestAnimationFrame = callback => {
      if (!globalThis.qaLeaveBoundary) {
        heldCallback = callback;
        globalThis.qaLeaveBoundary = true;
        return 0;
      }
      globalThis.qaLeaveFrames++;
      return nativeRaf(callback);
    };
    globalThis.qaResumeAfterLeave = () => {
      window.requestAnimationFrame = callback => {
        globalThis.qaLeaveFrames++;
        return nativeRaf(callback);
      };
      if (heldCallback) {
        const fn = heldCallback;
        heldCallback = null;
        nativeRaf(fn);
      }
    };
  })()`);
  await peer.wait('globalThis.qaLeaveBoundary===true','Hold peer at frame boundary before leaving room map');
  await peer.evaluate('__FORZERO__.ui.onlineLeave.click(); globalThis.qaResumeAfterLeave();');
  await peer.wait("!__FORZERO__.onlineRoom && __FORZERO__.activeCampus==='tai-tam-tuk' && !__FORZERO__.pendingCampus && globalThis.qaLeaveFrames>=12",'Guest returns cleanly to their local map without stopping animation frames');
  assert.deepEqual(await peer.evaluate('globalThis.qaLeaveErrors'),[]);
  assert.equal(await peer.evaluate(storedMaps),null);
  console.log('Offline editor passed file:// editing, import and finish, and room map upload, automatic guest load, conflict rejection, launch and cleanup.');
} finally {
  await browser?.close();
  if (server) await new Promise(resolveClose => server.close(resolveClose));
  await unlink(editorPath);
  await unlink(modelPath).catch(error=>{if(error.code!=='ENOENT') throw error;});
  await rmdir(scratch);
}
