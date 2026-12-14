import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {openTestBrowser} from './browser-runner.mjs';
import {openCampusBuild} from './lib/campus-browser.mjs';

const out=resolve(process.argv.find(a=>a.startsWith('--out='))?.slice(6)??'dist-v2/traffic-sight');
await mkdir(out,{recursive:true});
const {rpc,close}=await openTestBrowser({hardwarePreferred:true,timeoutMs:90000});
const report=[];
try {
  for(const mobile of [false,true]) {
    const platform=mobile?'mobile':'desktop';
    const build=await openCampusBuild(platform,resolve('dist-v2'));
    const {browserContextId}=await rpc('Target.createBrowserContext',{disposeOnDetach:true});
    const {targetId}=await rpc('Target.createTarget',{url:'about:blank',browserContextId});
    const {sessionId}=await rpc('Target.attachToTarget',{targetId,flatten:true});
    const call=(method,params={})=>rpc(method,params,sessionId);
    const evaluate=async expression=>{
      const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
      if(r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);
      return r.result.value;
    };
    async function wait(expression) {
      const until=Date.now()+60000;
      while(!await evaluate(expression)) {
        if(Date.now()>until) throw Error(expression);
        await delay(70);
      }
    }
    await call('Page.enable');
    await call('Emulation.setDeviceMetricsOverride',{width:mobile?844:1280,height:mobile?390:720,mobile,deviceScaleFactor:1});
    if(mobile) await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
    await call('Page.navigate',{url:build.url});
    await wait('globalThis.__FORZERO__?.ready');
    await evaluate(`window.f=__FORZERO__;window.r=f.race;Object.assign(f.preferences,{traffic:'rush',sound:false,collision:false,
      cameraView:'first',cameraMotion:false,graphicsQuality:'${mobile?'economy':'standard'}',resolution:'fast',aa:'fxaa'});
      f.arriveAtStation();f.ui.travel.click();void 0`);
    await wait('f.ui.travelDialog.open');
    await evaluate("f.ui.travelChoices.querySelector('[data-destination=zzu]').click()");
    await wait("f.activeCampus==='zzu'&&!f.pendingCampus");
    await evaluate(`r.setVehicle('trail');f.stage.focus();r.rider.speed=6;
      window.inputs=[];window.advance=r.advance;
      r.advance=function(dt,sample){
        const input=typeof sample==='function'?sample(dt):sample;
        if(input?.sprint)inputs.push([input.gas,input.sprint]);
      };void 0`);
    if(mobile) {
      const point=await evaluate(`(()=>{const b=document.querySelector('[data-drive=sprint]').getBoundingClientRect();
        return {x:b.x+b.width/2,y:b.y+b.height/2,id:1}})()`);
      await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    } else await call('Input.dispatchKeyEvent',{type:'keyDown',code:'ShiftLeft',key:'Shift',modifiers:8});
    await wait('inputs.length>=2');
    assert.deepEqual(await evaluate('inputs[0]'),[true,true]);
    if(mobile) await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    else await call('Input.dispatchKeyEvent',{type:'keyUp',code:'ShiftLeft',key:'Shift'});
    await evaluate(`window.frames=async n=>{for(let i=0;i<n;i++)await new Promise(requestAnimationFrame)};
      window.seed='dc1-1-77';r.freeRide();r.moved=true;r.previousRiderPose=null;
      r.freezeEnvironment({...r.captureStartEnvironment(),trafficSeed:seed});
      window.fleet=r.raceTraffic.vehicles;
      window.car=fleet.find(a=>a.kind==='car'&&!a.timetable&&a.path.length>2100);
      window.crossing=fleet.find(a=>a.action?.role==='yield'&&a.via.startsWith('lingE coreS'));
      window.sample=async(type,weather,vehicle,seconds)=>{
        const speed=vehicle==='trail'?80/3.6:10.8;
        const cross=type==='cross',opposing=type==='head';
        const cycle=type==='tail' && vehicle==='bike';
        const a=cross?crossing:cycle?fleet.find(v=>v.kind==='bike'&&v.path.length>1800&&v.direction===1):car;
        const offset=cross?a.action.turn:360;
        const contact=cross||cycle?a.timetable.times.find(row=>row.distance>=offset).time-a.start:
          (offset-a.start)/(a.speed*a.direction);
        const pose=f.trafficPosition(a,contact),p=pose.point;
        const heading=cross?Math.PI/2:Math.atan2(pose.frame.f[2]*a.direction,pose.frame.f[0]*a.direction)+(opposing?Math.PI:0);
        const x=p[0]-Math.cos(heading)*seconds*speed,z=p[2]-Math.sin(heading)*seconds*speed;
        r.freeClock=contact-seconds;
        r.raceTraffic.vehicles=[a];
        f.preferences.weather=weather;f.setActiveWeather(weather);
        r.rideEnvironment=Object.freeze({...r.rideEnvironment,weather});
        Object.assign(r.rider,{vehicle,position:[x,r.worldQuery.rideElevation(x,z)+.043,z],heading,speed,lean:0});
        r.previousRiderPose=null;f.cameraRevision++;
        await frames(8);
        const current=f.trafficPosition(a,r.freeClock);
        return {speed,heading,time:r.freeClock,seconds,x,z,via:a.via,kind:a.kind,distance:Math.hypot(current.point[0]-x,current.point[2]-z),
          opacity:current.opacity,entering:current.entering,size:[f.canvas.width,f.canvas.height],
          gl:f.canvas.getContext('webgl2').getError(),png:f.canvas.toDataURL().split(',')[1]};
      };void 0`);
    for(const vehicle of ['trail','bike']) {
      await evaluate(`r.setVehicle('${vehicle}');r.freezeEnvironment({...r.captureStartEnvironment(),trafficSeed:seed});void 0`);
      for(const weather of mobile?['night','rain']:['day']) {
        for(const type of ['head','tail','cross']) {
          for(const seconds of [4.5,4,2]) {
            const result=await evaluate(`sample('${type}','${weather}','${vehicle}',${seconds})`);
            const file=[platform,vehicle,weather,type,seconds].join('-')+'.png';
            const {png,...row}=result;
            assert.equal(row.gl,0);
            assert.ok(row.opacity>=.85 && !row.entering);
            await writeFile(resolve(out,file),Buffer.from(png,'base64'));
            report.push({file,...row});
          }
        }
      }
    }
    console.log(platform,'sprint+gas',report.length,'frames');
    await rpc('Target.disposeBrowserContext',{browserContextId});
  }
  await writeFile(resolve(out,'sight.json'),JSON.stringify(report,null,2));
} finally {await close();}
