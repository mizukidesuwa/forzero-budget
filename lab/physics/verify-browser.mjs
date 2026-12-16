import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { open } from '../browser.mjs';
import { sections } from './course.js';

const here=import.meta.dirname;
const out=join(here,'../../dist-v2/physics-six/browser',new Date().toISOString().replace(/[:.]/g,'-'));
await mkdir(out,{recursive:true});
const allowed = new Map([
  ...['index.html','style.css','app.js','jolt-physics.wasm.js','jolt-physics.wasm.wasm'].map(name=>['/physics/'+name,join(here,'dist',name)]),
]);
const mime={'.js':'text/javascript','.html':'text/html','.wasm':'application/wasm','.css':'text/css'};
const server=createServer(async (req,res)=>{
  try {
    const path=allowed.get(req.url);
    if(!path) return res.writeHead(404).end();
    const bytes=await readFile(path);
    res.writeHead(200,{'Content-Type':mime[extname(path)]});
    res.end(bytes);
  } catch { res.writeHead(500).end(); }
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const entry=process.argv[2]??'http://127.0.0.1:'+server.address().port+'/physics/index.html';
let browser;
const rows=[];
try {
  browser=await open();
  const {call,evaluate,wait,navigate,shot,resize}=browser;
  await navigate(entry,'globalThis.physicsLab');
  const screenshot=name=>shot(join(out,name+'.png'));
  const state=()=>evaluate('physicsLab()');
  const click=id=>evaluate('document.getElementById('+JSON.stringify(id)+').click()');
  const select=(id,v)=>evaluate('(()=>{const el=document.getElementById('+JSON.stringify(id)+'); el.value='+JSON.stringify(v)+'; el.dispatchEvent(new Event("change"));})()');
  const key=(code,down)=>call('Input.dispatchKeyEvent',{type:down?'keyDown':'keyUp',code:'Key'+code,key:code.toLowerCase(),windowsVirtualKeyCode:code.charCodeAt(0)});
  await screenshot('jolt-start');
  for(const solver of ['jolt','stock']) {
    await select('motor',solver);
    await key('W',true);
    await wait('physicsLab().speed>5');
    await key('D',true);
    await wait('physicsLab().heading>.18');
    await key('D',false);
    await key('W',false);
    const turn=await state();
    assert.equal(turn.solver,solver);
    await screenshot(solver+'-turn');
    await key('S',true);
    await wait('physicsLab().speed<.5');
    await key('S',false);
    await click('pause');
    const brake=await state();
    assert.ok(brake.brakeDistance>0);
    await sleep(150);
    assert.deepEqual(await state(),brake);
    await click('reset');
    await wait('physicsLab().x<.01&&!physicsLab().paused');
    rows.push({turn,brake});
  }
  await select('motor','jolt');
  await click('camera');
  await click('rain');
  for (const course of Object.keys(sections)) {
    await select('track',course);
    await wait('physicsLab().ticks>2');
    assert.equal((await state()).course,course);
    assert.equal((await state()).rain,true);
  }
  await select('track','jump');
  await click('auto');
  await wait('physicsLab().x>55');
  await click('pause');
  const jump=await state();
  assert.ok(!jump.front&&!jump.rear&&jump.y>1.8);
  await screenshot('jolt-jump');
  await click('pause');
  await wait('physicsLab().x>83');
  const landing=await state();
  assert.ok(landing.front&&landing.rear);
  rows.push({jump,landing});
  await click('reset');
  await click('rain');
  await click('camera');
  await resize(844,390,true);
  const touchPoint=await evaluate(`(()=>{const {x,y,width,height}=document.querySelector('[data-key="KeyW"]').getBoundingClientRect();return{x:x+width/2,y:y+height/2}})()`);
  await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[touchPoint]});
  await wait('physicsLab().speed>3');
  await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await screenshot('touch');
  await resize(390,844,true);
  await sleep(200);
  await screenshot('portrait');
  assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
  await resize();
  await call('Runtime.evaluate',{expression:'document.documentElement.requestFullscreen()',awaitPromise:true,userGesture:true});
  await wait('document.fullscreenElement');
  await screenshot('fullscreen');
  await evaluate('document.exitFullscreen()');
  await evaluate('window.loss=document.querySelector("canvas").getContext("webgl2").getExtension("WEBGL_lose_context");loss.loseContext()');
  await wait('physicsLab().paused');
  await sleep(200);
  await evaluate('loss.restoreContext()');
  await wait('!document.querySelector("canvas").getContext("webgl2").isContextLost()');
  await click('pause');
  await wait('!physicsLab().paused');
  await sleep(350);
  await screenshot('restored');
  assert.equal(await evaluate('document.querySelector("canvas").getContext("webgl2").getError()'),0);
  assert.deepEqual(await evaluate('issues'),[]);
  await writeFile(join(out,'report.json'),JSON.stringify({rows,entry},null,2));
  console.log('Passed browser verification',out);
} catch(error) {
  await browser?.shot(join(out,'failure.png')).catch(()=>{});
  await writeFile(join(out,'failure.json'),JSON.stringify({error:error.stack,rows},null,2));
  console.error('Failure evidence:',out);
  throw error;
} finally {
  await browser?.close();
  server.close();
}
