import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { driveFixedCourse } from './drive-fixed-course.mjs';
import { readBuildManifest } from '../build-manifest.mjs';
import * as game from '../../src/test-exports.js';
import { campusEnglish } from '../../src/data/campus-english.js';

export async function openCampusBuild(platform,root) {
  const manifest=readBuildManifest(root,JSON.parse(await readFile('package.json','utf8')));
  if(platform!=='pages') {
    assert.ok(['desktop','mobile'].includes(platform));
    const path=platform==='desktop'?'desktop/index.html':manifest.mobile.file;
    return {url:pathToFileURL(resolve(root,path)).href,close(){}};
  }
  const types={html:'text/html',js:'text/javascript',css:'text/css',json:'application/manifest+json',png:'image/png'};
  const files=new Map(await Promise.all((await readdir(resolve(root,'pages'))).map(async file=>[file,await readFile(resolve(root,'pages',file))])));
  const server=createServer((req,res)=>{
    const file=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
    if(!files.has(file))return res.writeHead(404).end();
    res.writeHead(200,{'Content-Type':types[file.split('.').at(-1)]}).end(files.get(file));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return {url:'http://127.0.0.1:'+server.address().port+'/',close(){server.close();server.closeAllConnections();}};
}

export function campusControls({call,evaluate,wait,out,platform}) {
  const touch=platform==='mobile';
  const finger=(type,points=[])=>call('Input.dispatchTouchEvent',{type,touchPoints:points});
  async function click({x,y}) {
    if(touch) {
      await finger('touchStart',[{x,y,id:1}]);
      await finger('touchEnd');
    } else for(const type of ['mousePressed','mouseReleased'])
      await call('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
    await delay(100);
  }
  async function snapshot(id,label) {
    const {data}=await call('Page.captureScreenshot',{format:'png'});
    await writeFile(resolve(out,platform+'-'+id+'-'+label+'.png'),Buffer.from(data,'base64'));
  }
  async function mapGestures(id,map,network) {
    const press=async name=>{
      await evaluate("document.getElementById('"+name+"').click()");
      await delay(100);
    };
    const scale=()=>evaluate("parseFloat(document.getElementById('mapScale').textContent)");
    await press('mapFold');
    assert.equal(await evaluate("ui.mapScreen.classList.contains('fold-map')"),true);
    const [left,top,w,h]=await evaluate(`(()=>{const r=ui.bigMap.getBoundingClientRect();
      return [r.left,r.top,r.width,r.height]})()`);
    const {project}=game.resolveMap(id,map.mapRevision).projection(w,h,16);
    const [node,u,v]=Object.entries(network.points).filter(([key])=>network.edges.get(key)?.length)
      .map(([key,[x,z]])=>[key,...project([x,0,z])])
      .sort((a,b)=>Math.hypot(a[1]-w/2,a[2]-h/2)-Math.hypot(b[1]-w/2,b[2]-h/2))[0];
    const x=Math.round(left+u),y=Math.round(top+v);
    if(touch) {
      const fingers=d=>[{id:1,x:x-d,y},{id:2,x:x+d,y}];
      await finger('touchStart',fingers(35));
      for(const span of [50,80,105]) await finger('touchMove',fingers(span));
      await finger('touchEnd');
      await finger('touchStart',[{id:1,x,y}]);
      await finger('touchMove',[{id:1,x:x+58,y:y+20}]);
      await finger('touchEnd');
    } else {
      await call('Input.dispatchMouseEvent',{type:'mouseWheel',x,y,deltaX:0,deltaY:-550});
      await delay(130);
      for(const type of ['mousePressed','mouseMoved','mouseReleased']) {
        const move=type!=='mousePressed';
        await call('Input.dispatchMouseEvent',{type,x:x+(move?58:0),y:y+(move?20:0),button:'left',clickCount:1});
      }
    }
    await delay(150);
    assert.ok(Math.abs(await scale()-3)<.12);
    assert.ok(await evaluate('ui.routeBuildUndo.disabled'),'Dragging and zooming must not pick a node');
    await click({x:x+58,y:y+20});
    assert.equal(await evaluate('ui.routeBuildUndo.disabled'),false,'Pick transformed '+node);
    await press('mapFit');
    assert.ok(await scale()>=4);
    await snapshot(id,'zoom');
    await press('mapHome');
    assert.equal(await scale(),1);
    await click({x:left+u,y:top+v});
    assert.ok(await evaluate('ui.routeBuildUndo.disabled'),'Tapped the same node in both coordinate systems');
    await press('mapLocate');
    assert.equal(await scale(),4);
    await press('mapHome');
    await press('mapFold');
  }
  async function language(lang) {
    await evaluate(`f.openSettings();ui.settingsLanguage.value='${lang}';
      ui.settingsLanguage.dispatchEvent(new Event('change'));f.closeSettings();f.updateHud();void 0`);
    assert.equal(await evaluate('document.documentElement.lang'),lang);
  }
  async function explore(id,map,code) {
    const english=campusEnglish[map.display.name];
    await language('en');
    const en=await evaluate(`[ui.campusName.textContent,ui.coursePicker.selectedOptions[0].textContent,
      document.documentElement.scrollWidth,innerWidth,document.getElementById('courierDestination').options.length]`);
    console.log('English arrival',en);
    assert.equal(en[0],english);
    assert.doesNotMatch(en[1],/[\u4e00-\u9fff]/);
    assert.ok(en[2]<=en[3]+1);
    assert.equal(en[4],id==='whut'?12:id==='gdut'?12:14);
    await snapshot(id,'arrival');
    await evaluate("document.getElementById('menuButton').click();document.getElementById('rcNav-explore').click();document.getElementById('rcMap').click()");
    assert.equal(await evaluate('ui.mapTitle.textContent'),campusEnglish[map.labels.title]);
    await evaluate('ui.mapZoom.click()');
    await delay(140);
    await snapshot(id,'route');
    assert.equal(await evaluate('ui.mapRouteBuild.hidden'),false);
    await evaluate("ui.mapRouteBuild.click();ui.bigMap.scrollIntoView({block:'center'})");
    await delay(180);
    const names=id==='whut'?['bo','mouth','main']:id==='gdut'?['south','cs','east']:['southR','towerE','east'];
    const network=game.networkForCampus(id);
    const draft=game.buildCustomNetworkRoute(id,names,network);
    assert.ok(draft.valid);
    await mapGestures(id,map,network);
    for(const name of names) {
      const box=await evaluate(`(()=>{const c=ui.bigMap,r=c.getBoundingClientRect();
        return [r.left,r.top,c.clientWidth,c.clientHeight]})()`);
      const [left,top,w,h]=box;
      const [u,v]=network.points[name];
      const [dx,dy]=game.resolveMap(id,map.mapRevision).projection(w,h,16).project([u,0,v]);
      await click({x:left+dx,y:top+dy});
    }
    const [actual,notice]=await evaluate('[ui.routeBuilderCode.value,ui.routeBuilderStatus.textContent]');
    await evaluate("document.getElementById('mapFit').click()");
    await delay(120);
    assert.equal(await evaluate("document.getElementById('routeMeter').value"),draft.totalLength);
    await snapshot(id,'workshop');
    assert.equal(actual,draft.code,notice+' '+actual+' vs '+draft.code);
    await evaluate('ui.routeBuildApply.click()');
    assert.deepEqual(await evaluate('f.race.event.networkEdges'),draft.route.edges);
    await language('zh-CN');
    assert.equal(await evaluate('ui.campusName.textContent'),map.display.name.replace(' · ',''));
    await evaluate("document.getElementById('menuButton').click();document.getElementById('raceCenter').click();ui.routeCodeButton.click()");
    assert.equal(await evaluate('ui.currentRouteCode.value'),draft.code);
    let workshopRide;
    if(id==='whut') {
      await evaluate(`ui.seedInput.value=${JSON.stringify(actual)};ui.seedForm.requestSubmit()`);
      assert.deepEqual(await evaluate('f.race.event.networkEdges'),draft.route.edges);
      await startTrial();
      workshopRide=await evaluate(`(()=>{
        const r=f.race,run=(${driveFixedCourse.toString()})(r,f,{limitSeconds:450});
        f.updateHud();
        return {phase:r.phase,gates:r.nextGate,total:r.event.gates.length,time:run?.time,rescued:Number.isFinite(r.lastRejoin)};
      })()`);
      assert.equal(workshopRide.phase,'done');
      assert.equal(workshopRide.gates,workshopRide.total);
      assert.equal(workshopRide.rescued,false);
      assert.ok(workshopRide.time>0);
      await evaluate('ui.exitActivity.click();f.race.freeRide();ui.routeCodeButton.click()');
    }
    const week=await evaluate('ui.weeklyCode.value');
    assert.match(week,new RegExp('^'+map.seed.prefix+'1-W[0-9]{8}$'));
    const seed=game.readSeedCode('326',id);
    await evaluate(`ui.seedInput.value='R1.${id}.s.${seed}.forward.1';ui.seedForm.requestSubmit()`);
    assert.equal(await evaluate('f.race.event.seed'),seed);
    await evaluate(`ui.routeCodeButton.click();ui.seedInput.value='${code}';ui.seedForm.requestSubmit()`);
    assert.equal(await evaluate('ui.coursePicker.value'),map.fixedCourses[0]);
    if(touch) {
      // Import closes the code dialog, leaving the race centre above the controls.
      if(await evaluate('ui.gameMenu.open')) {
        await click(await evaluate(`(()=>{const r=document.getElementById('menuClose').getBoundingClientRect();
          return {x:r.left+r.width/2,y:r.top+r.height/2}})()`));
      }
      await wait('!document.querySelector("dialog[open]") && !f.race.paused');
      const stick=await evaluate(`(()=>{const {x,y,width,height}=document.querySelector('.touch-stick').getBoundingClientRect();
        if(!width || !height) throw Error('Touch stick missing after route import');
        return {x:x+width/2,y:y+height/2,id:8}})()`);
      await finger('touchStart',[stick]);
      await finger('touchMove',[{...stick,y:stick.y-40}]);
      await wait('f.updateDrive().gas && !f.updateDrive().steering && !f.updateDrive().sprint');
      await delay(650);
      const speed=await evaluate('f.race.rider.speed');
      await finger('touchEnd');
      assert.ok(speed>0,'Touch accelerator '+JSON.stringify({speed,stick}));
      await wait('!f.updateDrive().gas');
      await evaluate('f.arriveAtStation()');
    }
    return {english:en.slice(0,2),workshop:actual,workshopRide,week,seed,touch};
  }
  async function review(id,prefix='') {
    await evaluate('f.updateHud();ui.reviewMapButton.click()');
    await wait('!ui.mapReplay.hidden');
    await evaluate(`(()=>{const pick=document.getElementById('replaySplit');pick.selectedIndex=2;pick.dispatchEvent(new Event('change'));})()`);
    await wait('Number(ui.replayDetail.dataset.timeMs)===f.race.lastRun.splits[1]');
    await evaluate("document.getElementById('mapIn').click()");
    await wait("parseFloat(document.getElementById('mapScale').textContent)>1");
    await snapshot(id,prefix+'replay');
    await evaluate("document.getElementById('mapOut').click()");
    await wait("document.getElementById('mapScale').textContent==='1×'");
    assert.equal(await evaluate('Number(ui.replayDetail.dataset.timeMs)===f.race.lastRun.splits[1]'),true);
    await evaluate('ui.mapReturn.click()');
    const score=await evaluate(`(async()=>{const s=await f.buildSaveSnapshot();
      const key=Object.keys(s.storage).find(k=>k.startsWith('checkpoints:${id}:'+f.race.event.id+':group:'));
      return {key,score:key?JSON.parse(s.storage[key]).time:null,expected:f.race.lastRun.time};})()`);
    assert.equal(score.score,score.expected,JSON.stringify(score));
    return score;
  }
  async function failArrival(id) {
    const from=await evaluate(`(()=>{
      ui.exitActivity.click();f.arriveAtStation();
      const proto=WebGL2RenderingContext.prototype,create=proto.createBuffer;
      window.failureAt=null;
      proto.createBuffer=function(){
        if(f.activeCampus!=='${id}')return create.call(this);
        proto.createBuffer=create;
        window.failureAt=f.activeCampus;
        throw Error('Simulated campus upload failure');
      };
      const attempt=f.race.gameplay.request('travel',{destination:'${id}'});
      window.testTravel=attempt.attemptId;
      return f.activeCampus;
    })()`);
    await wait("f.race.gameplay.getResult(testTravel)?.status==='failed'");
    const status=await evaluate(`(()=>{
      const q=f.createWorldQuery(),[x,,z]=f.race.rider.position;
      return [failureAt,f.activeCampus,f.race.gameplay.getResult(testTravel).facts.reason,
        q.safeToRide(x,z,true),f.race.phase,f.canvas.getContext('webgl2').getError()];
    })()`);
    assert.deepEqual(status,[id,from,'map-load-failed',true,'free',0]);
    return {from,target:id,oldSceneUsable:true};
  }
  // Use the game's own countdown steps. Slow software rendering can otherwise
  // trigger the rider's auto-pause between the click and the first racing frame.
  async function startTrial() {
    const start=await evaluate(`(()=>{
      ui.startTrial.click();
      const r=f.race,phase=r.phase,ticks=r.countdownTicks;
      if(phase==='count') for(let i=0;i<ticks;i++) r.step();
      return {phase,ticks,remaining:r.countdownTicks,started:r.phase};
    })()`);
    assert.equal(start.phase,'count');
    assert.ok(Number.isSafeInteger(start.ticks) && start.ticks>0);
    assert.equal(start.remaining,0);
    assert.equal(start.started,'race');
  }
  async function exchange(id,score,event=game.coursesByCampus[id][0]) {
    const source=await evaluate('f.race.lastRun');
    const ghost=game.makeGhostFile(event,source,{name:'Campus Rider',paint:'classic'});
    assert.equal(ghost.course.mapRevision,event.mapRevision);
    await evaluate(`(()=>{
      ui.exitActivity.click();f.race.freeRide();ui.friendButton.click();
      const transfer=new DataTransfer();
      transfer.items.add(new File([${JSON.stringify(JSON.stringify(ghost))}],'campus.ghost.json',{type:'application/json'}));
      ui.friendFile.files=transfer.files;ui.friendFile.dispatchEvent(new Event('change'));
    })()`);
    await wait("f.race.opponent?.name==='Campus Rider' && !ui.friendDialog.open");
    assert.equal(await evaluate('f.race.opponent.time'),score.expected);
    await startTrial();
    await wait("f.race.phase==='race'");
    const comparison=await evaluate(`(()=>{
      const run=(${driveFixedCourse.toString()})(f.race,f,{limitSeconds:300,maxSpeed:${event.elevation?5.8:8.5}});
      f.updateHud();
      return [f.race.phase,run?.time,f.race.reference.name,f.race.reference.time,f.race.nextGate];
    })()`);
    console.log('Duel',id,comparison);
    assert.deepEqual(comparison,['done',comparison[1],'Campus Rider',score.expected,event.gates.length]);
    assert.ok(comparison[1]>score.expected);
    await evaluate('ui.reviewMapButton.click()');
    await wait('!ui.mapReplay.hidden');
    await evaluate("ui.replaySeek.value='.45';ui.replaySeek.dispatchEvent(new Event('input'))");
    await wait("ui.replayDetail.textContent.includes('速度差')");
    await snapshot(id,event.elevation?'trail-comparison':'comparison');
    await evaluate('ui.mapReturn.click()');
    const after=await evaluate(`f.buildSaveSnapshot().then(s=>JSON.parse(s.storage[${JSON.stringify(score.key)}]).time)`);
    assert.equal(after,score.expected);
    const target=game.courierLandmarks(id).find(l=>l.id==='east');
    await evaluate(`(()=>{
      ui.exitActivity.click();f.race.freeRide();f.arriveAtStation();
      document.getElementById('courierLaunch').open=true;
      document.getElementById('courierDestination').value='east';
      document.getElementById('courierLaunchTarget').click();
      window.deliveryId=f.race.gameplay.active.attemptId;
    })()`);
    await delay(330);
    // The complete journey is covered separately by the unassisted physics ride.
    // Use the same endpoint here to exercise only the actual UI replay controls.
    await evaluate(`f.race.rider.position=${JSON.stringify(target.p)};void 0`);
    await wait("f.race.gameplay.getResult(deliveryId)?.status==='completed'&&!document.getElementById('courierReview').hidden");
    await evaluate("document.getElementById('courierReview').click()");
    await wait('!ui.mapReplay.hidden');
    await evaluate("ui.replaySeek.value=ui.replaySeek.max;ui.replaySeek.dispatchEvent(new Event('input'))");
    await wait("ui.replayDetail.textContent.includes('已送达')");
    await snapshot(id,'delivery');
    await evaluate('ui.mapReturn.click()');
    return {comparison,mapRevision:ghost.course.mapRevision,layout:ghost.course.layout,courierReplay:target.id};
  }
  return {explore,review,exchange,failArrival,startTrial};
}

// Send the exact code displayed by one client to a second, isolated browser profile.
// Keep the system clipboard and the player's own save files untouched.
export async function compareCampusCodes(rpc,root,id,refs,source) {
  const {browserContextId}=await rpc('Target.createBrowserContext',{});
  const mobile=await openCampusBuild('mobile',root);
  try {
    const {targetId}=await rpc('Target.createTarget',{url:'about:blank',browserContextId});
    const {sessionId}=await rpc('Target.attachToTarget',{targetId,flatten:true});
    const target=async expression=>{
      const {result,exceptionDetails}=await rpc('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true},sessionId);
      if(exceptionDetails)throw Error(exceptionDetails.exception?.description);
      return result.value;
    };
    const wait=async expression=>{
      const deadline=Date.now()+45000;
      while(!await target(expression)) {
        assert.ok(Date.now()<deadline,'Second profile '+expression);
        await delay(100);
      }
    };
    await rpc('Emulation.setDeviceMetricsOverride',{width:844,height:390,mobile:true,deviceScaleFactor:1},sessionId);
    await rpc('Page.navigate',{url:mobile.url},sessionId);
    await wait('window.__FORZERO__?.ready');
    await target(`window.f=__FORZERO__;window.ui=f.ui;f.arriveAtStation();ui.travel.click();
      ui.travelChoices.querySelector('[data-destination="${id}"]').click()`);
    await wait(`f.activeCampus==='${id}'&&!f.pendingCampus`);
    const read=(evaluate,code)=>evaluate(`(()=>{
      ui.routeCodeButton.click();ui.seedInput.value=${JSON.stringify(code)};ui.seedForm.requestSubmit();
      if(ui.seedDialog.open)throw Error(ui.seedStatus.textContent);
      ui.routeCodeButton.click();
      const {mapRevision,gates,spawn}=f.race.event;
      const current=ui.currentRouteCode.value;
      ui.seedDialog.close();
      return {current,mapRevision,spawn,points:gates.map(g=>g.p)};
    })()`);
    const transferred=[];
    for(const {code,route} of refs) {
      const sent=await read(source,code);
      assert.equal(sent.current,code);
      assert.equal(sent.mapRevision,id+'-1');
      assert.ok(sent.points.length>=5 && sent.points.every(p=>p?.length===3 && p.every(Number.isFinite)));
      const received=await read(target,sent.current);
      assert.deepEqual(received,sent);
      transferred.push({code,layout:route.layout,variant:route.variant,gates:sent.points.length});
    }
    const [fixed,seed,network]=refs.map(r=>r.code);
    const invalid=[fixed.replace(id,id==='gdut'?'zzu':'gdut'),seed.replace('R1.','R9.'),
      network.replace('-network-v1','-network-v0'),network.replace(/e\d+r?~/,'e99999~')];
    const rejected=await target(`(()=>{
      const before=f.race.event;
      ui.routeCodeButton.click();
      const rejected=${JSON.stringify(invalid)}.map(code=>{
        ui.seedInput.value=code;ui.seedForm.requestSubmit();
        return ui.seedDialog.open && f.race.event===before && ui.seedStatus.textContent;
      });
      ui.seedDialog.close();
      return rejected;
    })()`);
    assert.ok(rejected.every(reason=>typeof reason==='string'&&reason.length>0));
    // The travel loop also checks the original selection on return.
    const original=game.routeRefForCourse(game.coursesByCampus[id][0]).code;
    assert.equal((await read(source,original)).current,original);
    return {transferred,invalid,rejected};
  } finally {
    mobile.close();
    await rpc('Target.disposeBrowserContext',{browserContextId});
  }
}
