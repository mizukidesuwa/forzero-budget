// @ts-check
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { reports } from './offline.mjs';

/** @typedef {(method:string, params?:Record<string,unknown>)=>Promise<any>} CDP */

/** @param {CDP} call */
export function controls(call) {
  /** @param {string} expression */
  async function evaluate(expression) {
    const {result,exceptionDetails} = await call('Runtime.evaluate', {expression, returnByValue:true, awaitPromise:true, userGesture:true});
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  }
  /** @param {string} condition */
  async function wait(condition) {
    const until = Date.now()+45000;
    while (!await evaluate(condition)) {
      assert.ok(Date.now()<until, condition+' '+JSON.stringify(await evaluate('[globalThis.errors,globalThis.__FORZERO__?.activeCampus]')));
      await sleep(60);
    }
  }
  /** @param {string} id */
  async function screenshot(id) {
    const {data} = await call('Page.captureScreenshot', {format:'png'});
    writeFileSync(join(reports, id+'.png'), Buffer.from(data,'base64'));
  }
  async function ready() {
    await wait('globalThis.__FORZERO__?.ready');
    await evaluate('window.f=__FORZERO__; f.race.freeRide(); void 0');
    assert.equal(await evaluate('document.querySelector(\'meta[name="forzero-platform"]\').content'), 'mobile-6');
    assert.equal(await evaluate('Boolean(f.canvas.getContext("webgl2"))'), true);
  }
  async function drive() {
    const [stick, weight] = await evaluate(`['.touch-steer .touch-stick','.touch-weight'].map((selector,index)=>{
      const control=document.querySelector(selector);
      const rect=control?.getBoundingClientRect();
      if (!rect?.width || !rect.height) throw Error('Missing touch control '+selector);
      const x=rect.left+rect.width/2, y=rect.top+rect.height/2;
      if (!control.contains(document.elementFromPoint(x,y))) throw Error('Obscured touch control '+selector);
      return {id:index+1,x,y};
    })`);
    const original = await evaluate('[...f.race.rider.position]');
    await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[stick,weight]});
    try {
      await wait('!f.updateDrive().gas && !f.updateDrive().brake && f.updateDrive().steering===0 && f.updateDrive().weightShift===0');
      const forward = {...stick,y:stick.y-36};
      await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[forward,weight]});
      await wait('f.updateDrive().gas && f.updateDrive().steering===0 && f.updateDrive().weightShift===0 && f.race.rider.speed>1');
      await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[forward,{...weight,x:weight.x+24}]});
      await wait('f.updateDrive().gas && f.updateDrive().steering===0 && f.updateDrive().weightShift>0 && f.race.rider.suspension?.weightShift>.1');
      await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...forward,x:stick.x+36},{...weight,x:weight.x-24}]});
      await wait('f.updateDrive().gas && f.updateDrive().steering>0 && f.updateDrive().weightShift<0 && f.race.rider.speed>1');
      await wait('Math.hypot(...f.race.rider.position.map((x,i)=>x-'+JSON.stringify(original)+'[i])) > 0.5');
      return await evaluate('f.race.rider.speed');
    } finally {
      await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await wait('!f.updateDrive().gas && !f.updateDrive().brake && f.updateDrive().steering===0 && f.updateDrive().weightShift===0');
    }
  }
  /** @param {string} marker */
  async function save(marker) {
    await evaluate('f.openSettings();f.ui.driverName.value='+JSON.stringify(marker)+';f.ui.driverName.dispatchEvent(new Event("change"));f.closeSettings();void 0');
    const name = await evaluate('JSON.parse(localStorage.getItem("forzero-install:mobile-6:szu-litchi-driver-1"))?.name');
    assert.equal(name, marker);
    const snapshot = await evaluate('f.buildSaveSnapshot()');
    assert.equal(snapshot.format, 'forzero-6-save');
    assert.equal(JSON.parse(snapshot.storage['szu-litchi-driver-1']).name, marker);
    const databases = await evaluate('indexedDB.databases().then(d=>d.map(b=>b.name))');
    assert.ok(databases.includes('szu-litchi-friends-mobile-6'), JSON.stringify(databases));
    assert.ok(!databases.includes('szu-litchi-friends'));
  }
  return { evaluate, wait, screenshot, ready, drive, save };
}
