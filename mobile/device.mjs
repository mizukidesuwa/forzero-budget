// @ts-check
// Invoke only with a disposable emulator. Refuse an existing installation
// rather than clearing, replacing or adopting any data.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { appId, apk, checkWeb, digest, json, nativeWeb, reports, root } from './offline.mjs';
import { controls } from './ride.mjs';

const serial = process.argv[2];
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT ||
  join(process.env.LOCALAPPDATA || join(root,'.tools'), 'Android/Sdk');
const executable = join(sdk,'platform-tools',process.platform==='win32'?'adb.exe':'adb');
const output = join(reports,'device.json');
const marker = 'SixEmulator';
mkdirSync(reports,{recursive:true});
const home = join(root,'.tools');
/** @type {Record<string,unknown>} */
const result = { status:'pending', appId, scope:'android-emulator' };

/** @param {...string} args */
function adb(...args) {
  return execFileSync(executable, ['-P','5046','-s',serial,...args],{
    encoding:'utf8', timeout:60000, windowsHide:true, env:{
      ...process.env, HOME:home, USERPROFILE:home, ANDROID_USER_HOME:join(root,'.android'),
    },
  }).trim();
}

async function attach() {
  const limit = Date.now()+60000;
  const pid = adb('shell','pidof',appId);
  assert.match(pid,/^\d+$/);
  const port = adb('forward','tcp:0','localabstract:webview_devtools_remote_'+pid);
  assert.match(port,/^\d+$/);
  const remove = ()=>adb('forward','--remove','tcp:'+port);
  try {
    const url = 'http://127.0.0.1:'+port+'/json/list';
    let target;
    while (!target && Date.now()<limit) {
      try {
        /** @type {Array<{type:string,url:string,id:string}>} */
        const tabs = await (await fetch(url,{signal:AbortSignal.timeout(1500)})).json();
        target = tabs.find(t=>t.type==='page' && t.url==='https://localhost/');
      } catch { /* the debugger starts after the Android activity */ }
      if (!target) await delay(250);
    }
    assert.ok(target,'Local FORZERO WebView debugger unavailable');
    assert.match(target.id,/^[a-zA-Z0-9_.-]+$/);
    const socket = new WebSocket('ws://127.0.0.1:'+port+'/devtools/page/'+target.id);
    await once(socket,'open',{signal:AbortSignal.timeout(10000)});
    let id = 0;
    /** @type {import('./ride.mjs').CDP} */
    const call = (method,params={}) => new Promise((resolve,reject)=>{
      const current = ++id;
      const timeout = setTimeout(()=>{
        socket.removeEventListener('message', receive);
        reject(Error('CDP timeout '+method));
      },60000);
      /** @param {MessageEvent} event */
      function receive(event) {
        const response = JSON.parse(event.data);
        if (response.id!==current) return;
        socket.removeEventListener('message',receive);
        clearTimeout(timeout);
        if (response.error) reject(Error(response.error.message));
        else resolve(response.result);
      }
      socket.addEventListener('message',receive);
      socket.send(JSON.stringify({id:current,method,params}));
    });
    return {call,close(){socket.close(); remove();}};
  } catch (error) { remove(); throw error; }
}

async function launch() {
  const startup = adb('shell','am','start','-W','-n',appId+'/.MainActivity');
  assert.match(startup,/Status:\s*ok/);
  return attach();
}

async function verify() {
  if (!existsSync(executable) || !existsSync(apk)) {
    process.exitCode = 3;
    throw new Error('Android platform-tools and a successful debug build are required');
  }
  assert.ok(/^emulator-\d+$/.test(serial) && process.argv.length===3,'Specify one empty emulator, e.g. emulator-5554');
  const build = json(join(reports,'apk.json'));
  checkWeb(nativeWeb);
  assert.equal(build.debug,'built');
  assert.equal(build.sha256,digest(apk));
  assert.equal(build.manifest,digest(join(reports,'assets.json')));
  assert.equal(adb('shell','getprop','ro.kernel.qemu'),'1');
  const installed = adb('shell','pm','list','packages','-u',appId);
  assert.equal(installed,'','Use a fresh emulator without this app or retained data');
  assert.match(adb('install',apk),/Success/);
  result.installed = true;
  const page = await launch();
  try {
    const {ready,evaluate,drive,save,wait} = controls(page.call);
    await ready();
    assert.equal(await evaluate('Capacitor.getPlatform()'), 'android');
    assert.equal(await evaluate('Capacitor.isPluginAvailable("ForzeroSave")'),true);
    await page.call('Network.enable');
    await page.call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    result.speed = await drive();
    await save(marker);
    await evaluate('window.pauses=0;window.resumes=0;addEventListener("pagehide",()=>pauses++);addEventListener("pageshow",()=>resumes++);void 0');
    adb('shell','input','keyevent','KEYCODE_HOME');
    await delay(2000);
    adb('shell','am','start','-W','-n',appId+'/.MainActivity');
    await wait('pauses>0 && resumes>0 && f.ready && !document.hidden');
    result.resume = true;
  } finally { page.close(); }
  adb('shell','am','force-stop',appId);
  const restarted = await launch();
  try {
    const {ready,evaluate} = controls(restarted.call);
    await ready();
    assert.equal(await evaluate('f.ui.driverName.value'),marker);
    result.reload = true;
  } finally { restarted.close(); }
}

try { await verify(); result.status = 'passed'; }
catch (error) {
  process.exitCode ??= 1;
  result.status = process.exitCode===3?'environment-missing':'failed';
  result.error = String(error).slice(0,300);
}
writeFileSync(output,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));
