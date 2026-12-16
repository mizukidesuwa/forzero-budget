// @ts-check
// Exercise the standard game's two file: entries with fresh, disposable browser
// profiles. FORZERO_BUILD_DIR selects an existing build, including versioned mobile files.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { open } from '../lab/browser.mjs';
import { stations } from '../src/data/bloomsbury-stations.js';
import { readBuildManifest } from './build-manifest.mjs';

const everyStation=process.argv.includes('--all-stations');
const root=resolve(process.env.FORZERO_BUILD_DIR ?? 'dist-v2');
const pkg=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
const manifest=readBuildManifest(root,pkg);
const output=join(root,'bloomsbury-release-check');
const hk='tai-tam-tuk',london='bloomsbury';
const selector='select[data-arrival="bloomsbury"]';
const quad={id:'',name:'UCL 主庭院',enName:'UCL Main Quad',x:-96.65,z:-40.93,heading:-.536};
const stops=[quad,...stations];
assert.equal(stations.length,13);
assert.equal(new Set(stops.map(s=>s.id)).size,14);
await mkdir(output,{recursive:true});

/** @typedef {typeof quad} Stop
 * @typedef {{name:string,campus:string,version:string,position:number[],heading:number,
 *   ready:boolean,safe:boolean,shortcut:string|null,viewport:number[],canvas:number[],
 *   error:number,lost:boolean,issues:string[],network:string[]}} Arrival
 * @typedef {{language:string,title:string,city:string,label:string,value:string,options:string[][],
 *   width:number,height:number,overflow:number,selected:string}} Menu */

/** @param {boolean} mobile */
async function verify(mobile){
  const platform=mobile?'mobile':'desktop';
  const file=mobile?manifest.mobile.file:'desktop/index.html';
  const {navigate,wait,resize,shot,evaluate,call,close}=await open();
  /** @type {Arrival[]} */
  const arrivals=[];
  /** @type {Menu[]} */
  const menus=[];
  let english=false;
  /** @param {Stop} stop */
  const title=stop=>english?stop.enName:stop.id?stop.name+' '+stop.enName:stop.name;
  /** @param {string} name */
  const capture=name=>shot(join(output,platform+'-'+name+'.png'));

  /** @param {string} query */
  async function centre(query) {
    return evaluate(`(async()=>{
      const el=document.querySelector(${JSON.stringify(query)});
      if(!el||el.disabled||!el.getClientRects().length)throw Error('Unavailable '+${JSON.stringify(query)});
      el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
      await new Promise(requestAnimationFrame);
      const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
      if(!el.contains(document.elementFromPoint(x,y)))throw Error('Blocked '+${JSON.stringify(query)});
      return {x,y};
    })()`);
  }
  /** @param {string} query */
  async function press(query) {
    const p=await centre(query);
    if(mobile){
      await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...p,id:1}]});
      await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }else for(const type of ['mousePressed','mouseReleased'])
      await call('Input.dispatchMouseEvent',{...p,type,button:'left',clickCount:1});
    await evaluate('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
  }
  /** @param {string} key @param {number} vk @param {string} type */
  const keyEvent=(key,vk,type)=>call('Input.dispatchKeyEvent',{key,code:key,windowsVirtualKeyCode:vk,type});
  /** @param {string} key @param {number} vk */
  async function keyPress(key,vk){
    await keyEvent(key,vk,'rawKeyDown');
    await keyEvent(key,vk,'keyUp');
  }
  /** Chrome headless has no system picker. Navigate the real focused select
   * with trusted keyboard events, including under touch emulation.
   * @param {string} query @param {string} value */
  async function choose(query,value){
    await centre(query);
    const index=await evaluate(`(()=>{
      const el=document.querySelector(${JSON.stringify(query)});
      el.focus();
      if(el!==document.activeElement)throw Error('Select unavailable');
      return [...el.options].findIndex(o=>o.value===${JSON.stringify(value)});
    })()`);
    assert(index>=0,'Missing option '+value);
    await keyPress('Home',36);
    for(let i=0;i<index;i++)await keyPress('ArrowDown',40);
    assert.equal(await evaluate(`document.querySelector(${JSON.stringify(query)}).value`),value);
  }
  async function closeMenu(){
    if(await evaluate('ui.gameMenu.open'))await press('#menuClose');
    await wait('!ui.gameMenu.open');
  }
  async function switchLanguage(){
    await press('#menuButton');
    await press('#settingsButton');
    await wait('ui.settingsDialog.open');
    await choose('#settingsLanguage','en');
    await wait('document.documentElement.lang==="en"');
    english=true;
    await press('#settingsContinue');
    await closeMenu();
  }
  async function openTravel(){
    if(await evaluate('!ui.stationShortcut.hidden')){
      await press('#stationShortcut');
    }else{
      await press('#menuButton');
      await press('#rcNav-explore');
      await press('#travel');
      if(!await evaluate('ui.travelDialog.open'))await press('#travel');
    }
    await wait('ui.travelDialog.open');
  }
  /** @param {Stop} remembered @param {Stop} target @param {string} name */
  async function selectLondon(remembered,target,name){
    await openTravel();
    const menu=await evaluate(`(()=>{
      const s=document.querySelector('${selector}'),d=ui.travelDialog;
      return {language:document.documentElement.lang,title:document.querySelector('#travelTitle').textContent,
        city:document.querySelector('[data-destination="bloomsbury"] strong').textContent,
        label:s.getAttribute('aria-label'),value:s.value,options:[...s.options].map(o=>[o.value,o.text]),
        width:innerWidth,height:innerHeight,overflow:d.scrollWidth-d.clientWidth};
    })()`);
    assert.equal(menu.language,english?'en':'zh-CN');
    assert.equal(menu.title,english?'Travel':'站点旅行');
    assert.equal(menu.city,english?'London UCL':'伦敦 UCL');
    assert.equal(menu.label,english?'Arrival station':'到达站');
    assert.equal(menu.value,remembered.id,'Previously used stop');
    assert.deepEqual(menu.options,stops.map(s=>[s.id,title(s)]));
    assert(menu.overflow<=1,'Travel dialog horizontal overflow '+menu.overflow);
    if(target!==remembered)await choose(selector,target.id);
    await centre(selector);
    assert.equal(await evaluate('document.querySelector(\'[data-destination="bloomsbury"] small\').textContent'),title(target));
    menus.push({...menu,selected:target.id});
    await capture(name+'-picker');
    await arrive(london,name,target);
  }
  /** @param {string} destination @param {string} name @param {Stop} [stop] */
  async function arrive(destination,name,stop){
    await press('[data-destination="'+destination+'"]');
    await wait(`f.activeCampus===${JSON.stringify(destination)}&&!f.pendingCampus&&!ui.travelDialog.open&&f.race.phase==='free'`,60000);
    await closeMenu();
    const state=await evaluate(`(async()=>{
      for(let i=0;i<5;i++)await new Promise(requestAnimationFrame);
      const gl=f.canvas.getContext('webgl2'),r=f.race,[x,y,z]=r.rider.position;
      return {campus:r.event.campus,version:r.event.mapRevision,position:[x,y,z],heading:r.rider.heading,
        ready:f.ready,safe:r.worldQuery.safeToRide(x,z,true),shortcut:ui.stationShortcut.hidden?null:ui.stationShortcut.textContent,
        viewport:[innerWidth,innerHeight],canvas:[f.canvas.width,f.canvas.height],error:gl.getError(),lost:gl.isContextLost(),
        issues,network:performance.getEntriesByType('resource').filter(e=>/^https?:/.test(e.name)).map(e=>e.name)};
    })()`);
    assert.equal(state.campus,destination);
    assert(await evaluate(`!document.querySelector('.yuehai-credit, [href*="openstreetmap" i]') &&
      !/OpenStreetMap|ODbL|Mapzen Terrain Tiles|地形参考/i.test(f.stage.textContent)`),name+' has no source panel or link');
    assert(state.ready&&state.safe&&state.position.every(Number.isFinite));
    assert(state.canvas[0]>0&&state.canvas[1]>0&&!state.lost);
    assert.equal(state.error,0);
    assert.deepEqual(state.issues,[]);
    assert.deepEqual(state.network,[]);
    if(stop){
      assert(Math.hypot(state.position[0]-stop.x,state.position[2]-stop.z)<.5,'Wrong arrival '+name);
      assert(Math.abs(state.heading-stop.heading)<.01,'Wrong heading '+name);
      assert.equal(state.shortcut,english?'Choose Destination':'选择目的地');
    }
    if(mobile){
      const conflicts=await evaluate(`(()=>{
        const bounds=ui.stationShortcut.getBoundingClientRect();
        if(!bounds.width||!bounds.height)return ['unavailable'];
        return [...document.querySelectorAll('[data-drive=sprint],.touch-stick')].filter(el=>{
          const r=el.getBoundingClientRect();
          return r.width>0&&r.height>0&&Math.min(bounds.right,r.right)>Math.max(bounds.left,r.left)
            &&Math.min(bounds.bottom,r.bottom)>Math.max(bounds.top,r.top);
        }).map(el=>el.className);
      })()`);
      assert.deepEqual(conflicts,[],name+' travel shortcut must clear touch controls');
    }
    arrivals.push({name,...state});
    console.log(platform,name,state.position,state.viewport);
    await capture(name);
  }
  /** @param {Stop} stop @param {string} label */
  async function returnToHK(stop,label){
    await openTravel();
    assert.equal(await evaluate('ui.travelStation.textContent'),title(stop));
    await arrive(hk,label);
  }
  async function ride(){
    if(mobile){
      const p=await centre('.touch-stick');
      await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...p,id:1}]});
      try{
        await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...p,y:p.y-48,id:1}]});
        await wait('f.race.rider.speed>1');
      }finally{await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
    }else{
      await keyEvent('ArrowUp',38,'rawKeyDown');
      try{await wait('f.race.rider.speed>1');}
      finally{await keyEvent('ArrowUp',38,'keyUp');}
    }
    await wait('!f.updateDrive().gas');
  }

  try{
    if(mobile)await resize(390,844,true);
    await call('Network.enable');
    await call('Network.setBlockedURLs',{urls:['http://*','https://*','ws://*','wss://*']});
    await navigate(pathToFileURL(join(root,file)).href,'window.__FORZERO__?.ready');
    assert.deepEqual(await evaluate(`window.f=__FORZERO__;window.ui=f.ui;
      [location.protocol,f.activeCampus,f.race.phase,document.documentElement.lang,
       document.querySelector('meta[name="forzero-platform"]').content]`),['file:',hk,'free','zh-CN',platform+'-6']);
    await capture('hong-kong-start');
    const second=stations.find(s=>s.id===(mobile?'russell-square':'euston-square'));
    assert(second);
    await selectLondon(quad,quad,'main-quad');
    await returnToHK(quad,'back-zh');
    await switchLanguage();
    if(mobile){
      await resize(844,390,true);
      await wait('innerWidth>innerHeight');
    }
    await selectLondon(quad,second,'station');
    await returnToHK(second,'back-en');
    if(mobile){
      await resize(390,844,true);
      await wait('innerWidth<innerHeight');
    }
    await selectLondon(second,second,'remembered');
    await ride();
    await returnToHK(second,'finish');
    if(everyStation){
      let previous=second;
      for(const stop of stations){
        if(stop===second)continue;
        await selectLondon(previous,stop,stop.id);
        await returnToHK(stop,stop.id+'-return');
        previous=stop;
      }
    }
    return {platform,file,arrivals,menus};
  }catch(error){
    await capture('failure').catch(()=>{});
    throw error;
  }finally{await close();}
}

const desktop=await verify(false);
const phone=await verify(true);
await writeFile(join(output,'report.json'),JSON.stringify({version:manifest.version,everyStation,desktop,phone},null,2)+'\n');
console.log('Standard game travel checks passed',output);
