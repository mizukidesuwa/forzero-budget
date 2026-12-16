// @ts-check
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as pause} from 'node:timers/promises';
import esbuild from 'esbuild';
import {open} from '../browser.mjs';
import {Shape} from '../../src/core/shape.js';
import {emitStreetLamp} from '../../src/world/assets/index.js';
import {compilePrototype,compileSeries,hash} from './compile-scenery.mjs';
import {replacementRenderer} from './place-roadside.js';

const trial=process.argv[2]?.match(/^--trial=([a-z0-9][a-z0-9-]{0,47})$/)?.[1];
assert.ok(trial,'node lab/art/verify-scenery.mjs --trial=coast-01');
const base=resolve(import.meta.dirname,'../../dist-v2/six/art',trial);
const file=join(base,'index.html');
/** @param {boolean} native */
async function verifyGameGraph(native) {
  const result=await esbuild.build({
    absWorkingDir:resolve(import.meta.dirname,'../..'),entryPoints:['src/runtime.js'],
    bundle:true,write:false,metafile:true,target:'es2022',format:'iife',
    define:{'import.meta.forzeroSix':String(native),'import.meta.forzeroStudio':'false','import.meta.mapEditorPage':'null'},
  });
  const names=Object.keys(result.metafile.inputs);
  assert.deepEqual(names.filter(p=>/maps\/(szu|ucl)[./]|retired-|test-exports|^lab\/|quaternius|\.gl(tf|b)$/i.test(p)),[]);
}
const [reportText,page,batch,pack]=await Promise.all([
  readFile(join(base,'report.json'),'utf8'),readFile(file),compileSeries(join(base,'models')),
  readFile(resolve(import.meta.dirname,'../../src/world/maps/packs/tai-tam-tuk.json')),
  verifyGameGraph(true),verifyGameGraph(false),
]);
const report=JSON.parse(reportText);
assert.equal(report.pageSHA256,hash(page));
assert.equal(report.mapSHA256,hash(pack));
assert.deepEqual(report.counts,{'road-chevron':55,'street-lamp':41,'park-bench':18});
for(const model of batch.report) {
  const entry=report.assets.find((/** @type {{id:string}} */ item)=>item.id===model.id);
  await Promise.all(Object.keys(entry.hashes).map(async name=>{
    assert.ok(name===model.id+'.glb'||name===model.id+'.gltf');
    assert.equal(entry.hashes[name],hash(await readFile(join(base,'models',name))));
  }));
  assert.equal(entry.hashes[model.file],model.hashes[model.file]);
  assert.equal(entry.license,model.license);
  assert.equal(entry.source,model.source);
  assert.equal(entry.triangles,model.triangles);
  assert.equal(model.collision,false);
}

// Synthetic rejection cases use the kit's own meshes regardless of what an
// artist supplied. Neither a remote buffer nor a translated seat may enter.
const standard=await compileSeries(undefined);
const invalid=JSON.parse(standard.files['park-bench.gltf'].toString('utf8'));
// The fourth float after this colour is a UV of zero in the generated kit.
invalid.accessors[2].type='VEC4';
await assert.rejects(compilePrototype('park-bench',Buffer.from(JSON.stringify(invalid))),/完全不透明/);
invalid.accessors[2].type='VEC3';
invalid.nodes[0].translation=[0,.15,0];
await assert.rejects(compilePrototype('park-bench',Buffer.from(JSON.stringify(invalid))),/地面原点/);
invalid.buffers[0].uri='https://example.invalid/external.bin';
await assert.rejects(compilePrototype('park-bench',Buffer.from(JSON.stringify(invalid))),/嵌入/);
await assert.rejects(compilePrototype('street-lamp',standard.files['road-chevron.glb']),/宽度/);
const place=replacementRenderer(batch.models,{});
const groundAt=(/** @type {number} */ x,/** @type {number} */ z)=>.09*x-.05*z+2;
const scenery=new Shape(),x=3,z=7,yaw=.75;
/** @type {number[][]} */
const anchors=[];
/** @type {number[][]} */
const expected=[];
const lamp=(/** @type {number[]} */ p)=>anchors.push(p);
emitStreetLamp({x,z,direction:[Math.cos(yaw),0,-Math.sin(yaw)]},{scenery:new Shape(),
  lamp:([u,h,w])=>expected.push([u,h+groundAt(x,z),w])});
assert.ok(place({id:'street-lamp',x,z,yaw,collides:false},{scenery,groundAt,lamp}));
assert.deepEqual(anchors,expected);
const seat=new Shape();
assert.ok(place({id:'park-bench',x,z,yaw,collides:false},{scenery:seat,groundAt,lamp}));
const local=batch.models['park-bench'].vertices;
let feet=0;
for(let k=0;k<local.length;k+=11) {
  if(Math.abs(local[k+1])>1e-5)continue;
  const actual=seat.vertices[k+1],target=groundAt(seat.vertices[k],seat.vertices[k+2]);
  assert.ok(Math.abs(actual-target)<1e-5,'长椅支脚没有贴坡');
  feet++;
}
assert.ok(feet>=4);

const out=join(base,'check-'+Date.now());
await mkdir(out);
const browser=await open();
const {navigate,shot,call,evaluate,wait,resize}=browser;
/** @type {{name:string,route:string,map:string,placed:Record<string,number>,position:number[]}[]} */
const rows=[];
/** @param {string} slot @param {string} active @param {string} name */
async function capture(slot,active,name) {
  await wait('document.querySelector("#art-ride")?.dataset.active==='+JSON.stringify(active)+
    '&&document.querySelector("#art-ride").dataset.spot==='+JSON.stringify(slot));
  await pause(300);
  const state=await evaluate(`(()=>{
    const f=__FORZERO__,a=__FORZERO_ART__,gl=f.canvas.getContext('webgl2');
    const bounds=document.querySelector('#art-ride').getBoundingClientRect();
    return {issues,gl:gl.getError(),map:f.activeCampus,revision:a.revision,placed:a.placed,paused:f.race.paused,
      route:f.race.event.id,view:f.preferences.cameraView,position:f.race.rider.position,
      within:bounds.left>=0&&bounds.right<=innerWidth+1&&bounds.bottom<=innerHeight,
      network:performance.getEntriesByType('resource').filter(e=>e.name.startsWith('http')).length};
  })()`);
  assert.deepEqual(state.issues,[]);
  assert.equal(state.gl,0);
  assert.equal(state.paused,false);
  assert.equal(state.network,0);
  assert.equal(state.map,report.map);
  assert.equal(state.revision,report.revision);
  assert.equal(state.view,'first');
  assert.equal(state.within,true);
  const totals=active==='original'?{}:active==='all'?report.counts:{[active]:report.counts[active]};
  assert.deepEqual(state.placed,totals);
  await shot(join(out,name+'.png'));
  rows.push({name,...state});
  return state;
}
/** @param {string} id @param {boolean} [touch] */
async function click(id,touch=false) {
  await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
  const p=await evaluate(`(()=>{const b=document.getElementById(${JSON.stringify(id)}).getBoundingClientRect();
    return {x:b.left+b.width/2,y:b.top+b.height/2}})()`);
  if(touch) {
    await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p]});
    await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  } else {
    for(const type of ['mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{type,...p,button:'left',clickCount:1});
  }
}
/** @param {number} number */
async function shortcut(number) {
  const code='F'+number;
  for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,code,key:code,windowsVirtualKeyCode:111+number});
}
try{
  await navigate(pathToFileURL(file).href,'document.getElementById("art-ride")');
  const first=await capture('road-chevron','all','01-kit');
  await shortcut(8);
  await wait('document.getElementById("art-ride").hidden');
  await shortcut(8);
  await wait('!document.getElementById("art-ride").hidden');
  await call('Input.dispatchKeyEvent',{type:'keyDown',code:'KeyW',key:'w',windowsVirtualKeyCode:87});
  await wait('__FORZERO__.race.rider.speed>.6',8000);
  await call('Input.dispatchKeyEvent',{type:'keyUp',code:'KeyW',key:'w',windowsVirtualKeyCode:87});
  await click('art-original');
  const baseline=await capture('road-chevron','original','02-original');
  assert.deepEqual(first.position,baseline.position);
  await click('art-one');
  const one=await capture('road-chevron','road-chevron','03-chevron');
  assert.deepEqual(one.position,baseline.position);
  await click('art-street-lamp');
  await capture('street-lamp','street-lamp','04-lamp');
  await click('art-night');
  await wait('document.getElementById("art-night")?.textContent==="日景"');
  await capture('street-lamp','street-lamp','05-night');
  await click('art-night');
  await wait('document.getElementById("art-night")?.textContent==="夜景"');
  await click('art-park-bench');
  await capture('park-bench','park-bench','06-seat');
  await call('Runtime.evaluate',{expression:'document.documentElement.requestFullscreen()',userGesture:true,awaitPromise:true});
  await wait('document.fullscreenElement');
  await capture('park-bench','park-bench','07-fullscreen');
  await evaluate('document.exitFullscreen()');
  await resize(390,844,true);
  await click('art-all',true);
  await capture('park-bench','all','08-touch');
  await resize(844,390,true);
  await click('art-original',true);
  await capture('park-bench','original','09-rollback');
  await resize();
  await shortcut(7);
  const back=await capture('road-chevron','original','10-return');
  assert.deepEqual(back.position,baseline.position);
  await shortcut(6);
  const again=await capture('road-chevron','all','11-replace');
  assert.deepEqual(again.position,first.position);
  await writeFile(join(out,'result.json'),JSON.stringify(rows,null,2));
  console.log(JSON.stringify({out,views:rows.length,placements:report.counts,negativeTests:4,gameGraphs:2}));
}catch(error){
  await shot(join(out,'failure.png')).catch(()=>{});
  throw error;
}finally{
  await browser.close();
}
