import { openTestBrowser } from './browser-runner.mjs';
import { openCampusBuild } from './lib/campus-browser.mjs';
import { whut } from '../src/data/whut.js';
import { underpass } from '../src/world/maps/campuses/underpass.js';
import { resolve } from 'node:path';
import { mkdir,writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const has=k=>process.argv.includes('--'+k);
const noLight=has('no-shadow');
const before=has('before'),mobile=has('mobile'),quick=has('quick'),matrix=has('matrix');
const option=name=>process.argv.find(arg=>arg.startsWith('--'+name+'='))?.slice(name.length+3);
const source=option('build') || (before ? process.env.FORZERO_BASELINE_DIR : process.env.FORZERO_BUILD_DIR || 'dist-v2');
assert.ok(source,'Use --before --build=<baseline directory> or set FORZERO_BASELINE_DIR');
const dir=resolve(option('out') || 'dist-v2/whut-motion');
await mkdir(dir,{recursive:true});
const build=await openCampusBuild(mobile?'mobile':'desktop',resolve(source));
const {rpc,close}=await openTestBrowser({timeoutMs:120000,hardwarePreferred:true});
const {targetId}=await rpc('Target.createTarget',{url:'about:blank'});
const {sessionId}=await rpc('Target.attachToTarget',{targetId,flatten:true});
const call=(method,params={})=>rpc(method,params,sessionId);
async function evaluate(expression) {
  const {result,exceptionDetails}=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(exceptionDetails)throw Error(exceptionDetails.exception?.description??exceptionDetails.text);
  return result.value;
}
async function wait(test) {
  const deadline=Date.now()+45000;
  while(!await evaluate(test)) {
    if(Date.now()>deadline)throw Error(test);
    await delay(90);
  }
}
const results=[];
async function track(index,camera,weather,reverse,speed) {
  const tag=[noLight?'probe':before?'before':'after',index?'west':'nanhu',camera,weather,reverse?'back':'out',mobile?'touch':'pc'].join('-');
  const [a,b]=index?['parkN','parking']:['mouth','exit'];
  const t=underpass(whut.nodes[a],whut.nodes[b],index?3.5:4.3);
  const fps=20,n=Math.ceil(t.length/speed*fps);
  const stations=quick?[19,37.6,38.4,39.2,43.2,57,78,92,105,121,142,161,189.44,200.63]:Array.from({length:n},(_,i)=>i*t.length/n);
  const points=stations.map(d=>{
    const k=reverse?t.length-d:d,[x,z]=t.plan(k,0);
    return [x,t.grade(k)+.043,z,-t.yaw+(reverse?Math.PI:0),d];
  });
  const sample=await evaluate(`(async()=>{
    const {race,preferences,canvas}=f;
    Object.assign(preferences,{cameraView:'${camera}',cameraMotion:false,traffic:'off',weather:'${weather}',resolution:'fast',aa:'fxaa'});
    f.setActiveWeather('${weather}');
    const gl=canvas.getContext('webgl2'),temp=document.createElement('canvas'),ctx=temp.getContext('2d',{willReadFrequently:true});
    temp.width=${mobile?640:832};temp.height=${mobile?220:352};
    window.images=[],window.scan=[];
    const next=()=>new Promise(requestAnimationFrame);
    const place=([x,y,z,h])=>{
      Object.assign(race.rider,{position:[x,y,z],heading:h,speed:0,yawRate:0,terrainContact:undefined,terrainPitch:undefined});
      race.moved=true;race.previousRiderPose=null; f.cameraRevision++;
    };
    const poses=${JSON.stringify(points)};
    place(poses[0]);for(let j=0;j<10;j++)await next();
    for(const pose of poses) {
      place(pose);
      await next();
      ctx.drawImage(canvas,0,0,temp.width,temp.height);
      const w=temp.width,h=temp.height,part=ctx.getImageData(0,0,w,h).data;
      let edge=0,noise=0,count=0,mean=0;
      for(let x=10;x<w*.20;x+=3)for(let y=Math.floor(h*.35);y<h*.57;y++) {
        const i=(w*y+x)*4+1,d1=part[i]-part[i-4*w],d2=part[i+4*w]-part[i];
        if(d1*d2<0&&Math.min(Math.abs(d1),Math.abs(d2))>5)noise++;
        count++;edge+=Math.abs(d1);mean+=part[i];
      }
      scan.push([+pose[4].toFixed(2),noise/count,edge/count,mean/count,race.rider.position[1]]);
      if(!${matrix})images.push(temp.toDataURL('image/jpeg',.93).split(',')[1]);
    }
    return {scan,glError:gl.getError(),frames:images.length,quality:preferences.graphicsQuality,size:[canvas.width,canvas.height]};
  })()`);
  assert.equal(sample.glError,0);
  assert.ok(sample.scan.some(row=>row[4]<-5));
  assert.equal(sample.scan.length,points.length);
  assert.ok(sample.scan.every((row,i)=>Math.abs(row[4]-points[i][1])<.02));
  assert.ok(sample.scan.every(row=>row[3]>1&&row[3]<254));
  const mid=sample.scan.filter(([d])=>d>=100&&d<t.length-96);
  const noise=mid.reduce((sum,row)=>sum+row[1],0)/mid.length;
  if(!matrix&&!quick&&!before&&!noLight)assert.ok(noise<.00005,tag+' wall noise');
  console.log(tag,stations.length,noise,sample.size);
  results.push({tag,fps,speed,noise,...sample});
  let proc,done;
  if(!quick&&!matrix&&process.env.WHUT_ENCODER) {
    proc=spawn(process.env.WHUT_ENCODER,['-hide_banner','-loglevel','error','-y','-f','image2pipe','-vcodec','mjpeg','-r',String(fps),'-i','pipe:0','-vf','format=yuv420p','-an','-vcodec','libx264','-preset','fast','-crf','17','-movflags','+faststart',resolve(dir,tag+'.mp4')],{windowsHide:true,stdio:['pipe','ignore','inherit']});
    done=once(proc,'exit');
  }
  for(let i=0;i<sample.frames;i+=12) {
    const images=await evaluate('images.slice('+i+','+(i+12)+')');
    for(const [j,data]of images.entries()){
      const blob=Buffer.from(data,'base64');
      if(proc&&!proc.stdin.write(blob))await once(proc.stdin,'drain');
      const d=stations[i+j];
      if(quick||[20,55,85,100,120,150,200].some(t=>Math.round(d)===t))
        await writeFile(resolve(dir,tag+'-'+Math.round(d)+'.jpg'),blob);
    }
  }
  if(proc){proc.stdin.end();assert.equal((await done)[0],0);}
}
try {
  await call('Emulation.setDeviceMetricsOverride',{width:mobile?844:1280,height:mobile?390:720,mobile,deviceScaleFactor:1});
  if(mobile)await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  await call('Page.enable');
  if(noLight)await call('Page.addScriptToEvaluateOnNewDocument',{source:`
    const shader=WebGL2RenderingContext.prototype.shaderSource;
    WebGL2RenderingContext.prototype.shaderSource=function(handle,source) {
      const changed=source.replace(/shadow *= *sampleCascadeShadow[(]sunDot[)];/,'shadow = 1.0;');
      if(changed!==source)window.changed=true;
      return shader.call(this,handle,changed);
    };`});
  await call('Page.navigate',{url:build.url});
  await wait('globalThis.__FORZERO__?.ready');
  if(noLight)assert.equal(await evaluate('window.changed'),true);
  await evaluate("window.f=__FORZERO__; f.arriveAtStation();f.ui.travel.click();f.ui.travelChoices.querySelector('[data-destination=whut]').click();void 0");
  await wait('f.activeCampus==="whut"&&!f.pendingCampus');
  for(const i of [0,1]) {
    if(matrix){
      for(const dir of [false,true])for(const mode of ['first','third'])for(const weather of ['day','night','rain'])
        await track(i,mode,weather,dir,mode==='first'?6:18);
    }else await track(i,'third','day',false,16);
  }
  await writeFile(resolve(dir,'motion-'+(noLight?'probe':before?'before':'after')+(matrix?mobile?'-mobile':'-pc':quick?'-quick':'')+'.json'),JSON.stringify(results));
}finally{await close();build.close();}
