/* global document, requestAnimationFrame, __FORZERO__ */
import assert from 'node:assert/strict';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { openTestBrowser } from '../browser-runner.mjs';
import { skinReferences } from '../fixtures/rider-skin-reference.mjs';
import { validateSkinProposal } from '../../src/ride/rider-skin.js';
import { inspectSkinImport } from '../../src/ui/workshop-skin-import.js';
import sharedRules from '../../src/data/shared-rules.cjs';

async function preview(vehicle, action, face) {
  const canvas = document.getElementById('riderSkinCanvas');
  for (const [suffix,value] of [['Vehicle',vehicle],['Action',action]]) {
    const selector = document.getElementById('riderSkinPreview'+suffix);
    selector.value = value;
    if (selector.value !== value) throw Error('Missing preview choice '+value);
    selector.dispatchEvent(new Event('change'));
  }
  if (face) document.getElementById('riderSkinPreviewFocus').click();
  canvas.scrollIntoView({block:'center', behavior:'instant'});
  for (let n=0; n<8; n++) await new Promise(requestAnimationFrame);
  const gl = canvas.getContext('webgl2');
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height || canvas.hidden || gl.isContextLost() || gl.getError()) throw Error('Invalid preview');
  return {x:Math.round(rect.x),y:Math.round(rect.y),width:Math.round(rect.width),height:Math.round(rect.height),scale:1};
}

// Place three actual model skins on the AI rendering path at fixed offsets for inspection.
export async function fourRiders(skins) {
  const f = __FORZERO__, { race } = f;
  f.closeSettings();
  race.freeRide();
  f.ui.raceMode.value = 'team';
  f.ui.raceMode.dispatchEvent(new Event('change'));
  f.ui.aiCount.value = '3';
  f.ui.startTrial.click();
  const rivals = [...race.rivals];
  if (rivals.length !== 3) throw Error('Expected three rivals');
  race.freeRide();
  race.rivals = rivals;
  rivals.forEach((rival,i) => Object.assign(rival,{skinId:skins[i].id,skinSpec:skins[i]}));
  f.openSettings('bike');
  f.ui.riderSkin.dispatchEvent(new Event('change'));
  f.closeSettings();
  f.preferences.cameraView = 'third';
  f.stage.focus();
  f.cameraRevision++;
  let steps = 0;
  const advance = race.advance;
  race.advance = function () {
    const distance = 15 + steps++ * .1;
    const frame = f.courseFrame(this.event.path,distance);
    Object.assign(this.rider, { position:f.courseGround(this.event,frame.p), heading:Math.atan2(frame.f[2],frame.f[0]),
      speed:6, travel:distance, pedalPhase:steps*.025 });
    const result = advance.call(this,1/60,{gas:true,brake:false,steering:0});
    for (const [i, rival] of this.rivals.entries()) {
      const ahead = f.courseFrame(this.event.path,distance+1.6+(i===1?1.5:0));
      const p = ahead.p.map((v,k)=>v+ahead.side[k]*(i-1)*1.32);
      rival.pose = {id:rival.id,name:skins[i].label,vehicle:'bike',position:f.courseGround(this.event,p),
        heading:Math.atan2(ahead.f[2],ahead.f[0]), speed:6,travel:distance+i,steering:Math.sin(steps*.02+i)*.1};
    }
    return result;
  };
  for (let n=0; n<35; n++) await new Promise(requestAnimationFrame);
  const gl = f.canvas.getContext('webgl2');
  if (!steps || gl.isContextLost() || gl.getError()) throw Error('Four-rider scene did not advance cleanly');
  return [steps, ...race.rivals.map(r => r.skinId)];
}

// Keep the original reply intact, including wrappers and Markdown. Only reference
// samples are written back to disk. An invalid reply must not reuse the last preview.
async function previewInputs(samples, output) {
  const inputs = Object.entries(skinReferences).map(([name,proposal]) =>
    ({ name, proposal, text:JSON.stringify(proposal) }));
  for (const [index,file] of samples.entries()) {
    assert.ok(!Object.keys(skinReferences).some(name =>
      resolve(output,name+'.json').toLowerCase() === resolve(file).toLowerCase()),
    'Use a separate directory for reference exports and input samples');
    const text = await readFile(file,'utf8');
    const {spec, diagnostics} = inspectSkinImport(text);
    assert.ok(spec, file+' '+JSON.stringify(diagnostics));
    const name = 'sample-'+(index+1);
    console.log(name, file, spec.model.parts.length, 'parts', sharedRules.skinTriangleCount(spec.model.parts), 'triangles');
    inputs.push({ name, text });
  }
  return inputs;
}

export async function captureSkinPreviews(desktop, output, mobile, samples=[]) {
  const inputs = await previewInputs(samples,output);
  const entry = mobile ? resolve(mobile) : resolve(desktop,'index.html');
  await access(entry);
  await mkdir(output, {recursive:true});
  const { rpc, close } = await openTestBrowser({hardwarePreferred:true, timeoutMs:90000});
  try {
    const {browserContextId}=await rpc('Target.createBrowserContext',{disposeOnDetach:true});
    const {targetId}=await rpc('Target.createTarget',{url:'about:blank',browserContextId});
    const {sessionId}=await rpc('Target.attachToTarget',{targetId,flatten:true});
    const call = (method, params={}) => rpc(method, params, sessionId);
    const evaluate = async expression => {
      const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    const capture = async (name,clip) => {
      const {data} = await call('Page.captureScreenshot',{format:'png',clip});
      await writeFile(join(output,name+'.png'),Buffer.from(data,'base64'));
    };
    await call('Page.enable');
    const viewport = mobile ? {width:390,height:844,mobile:true} : {width:1360,height:900,mobile:false};
    await call('Emulation.setDeviceMetricsOverride',{...viewport,deviceScaleFactor:1});
    if (mobile) await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
    await rpc('Target.activateTarget',{targetId});
    const nav = await call('Page.navigate',{url:pathToFileURL(entry).href});
    assert.ok(!nav.errorText,nav.errorText);
    const deadline = Date.now()+60000;
    while (!await evaluate('globalThis.__FORZERO__?.ready')) {
      if (Date.now()>deadline) throw Error('Game did not become ready');
      await delay(50);
    }
    await evaluate("__FORZERO__.openSettings('bike');document.getElementById('riderSkinGroup').open=true");
    const riders = [];
    for (const {name,proposal,text} of inputs) {
      if (proposal) await writeFile(join(output,name+'.json'),JSON.stringify(proposal,null,2)+'\n');
      const status = await evaluate(`(() => {
        const {ui} = __FORZERO__;
        ui.riderSkinImport.value = ${JSON.stringify(text)};
        ui.riderSkinImportButton.click();
        if (document.getElementById('riderSkinPreview').hidden) throw Error(ui.riderSkinStatus.textContent);
        return document.getElementById('riderSkinCost').textContent;
      })()`);
      // A count such as 3144/4000 also contains "4/4". Only the last field is the rig.
      assert.match(status,/(?:^|\s)4\/4\s*$/);
      console.log(name,status);
      for (const args of [['bike','ride'],['chair','idle'],['trail','steer'],['ebike','brake'],['bike','idle',true]]) {
        const clip = await evaluate(`(${preview.toString()})(...${JSON.stringify(args)})`);
        await capture(name+'-'+(args[2]?'face':args[0]),clip);
      }
      if (['low','medium','high'].includes(name)) riders.push(validateSkinProposal(proposal).proposal.spec);
    }
    if (mobile) await call('Emulation.setDeviceMetricsOverride',{width:844,height:390,mobile:true,deviceScaleFactor:1});
    const shown = await evaluate(`(${fourRiders.toString()})(${JSON.stringify(riders)})`);
    assert.deepEqual(shown.slice(1),riders.map(s=>s.id));
    console.log('Four-rider scene',shown);
    await capture('four-riders');
  } finally { await close(); }
}
