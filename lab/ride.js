import { hkSections } from './hong-kong.js';
import { createSceneTools } from './scene-tools.js';
// Only installed on the two experimental pages. The comparison runner owns
// its own clock, input and course selection and never starts this controller.
(async () => {
  const query=new URLSearchParams(location.search);
  const standalone=document.querySelector('meta[name="six-ride"]')?.content;
  if(query.has('comparison') || !standalone && !query.has('play') && !query.has('weather') && !query.has('map')) return;
  async function until(test) {
    const start=performance.now();
    while(!test()) {
      if(performance.now()-start>45000) throw Error('等待场景加载超时');
      await new Promise(resolve=>setTimeout(resolve,35));
    }
  }
  await until(()=>globalThis.__FORZERO__?.ready);
  const f=globalThis.__FORZERO__,r=f.race;
  const campus=query.get('map')||'tai-tam-tuk',vehicle=query.get('vehicle')||'bike';
  const select=(key,values,defaultId)=>values.includes(query.get(key))?query.get(key):defaultId;
  const weather=select('weather',['day','rain','sunset','night','cycle'],standalone==='hong-kong-rain'?'rain':'day');
  const cameraView=select('view',['first','second','third','side'],'third');
  const change=(el,v)=>{ el.value=v; el.dispatchEvent(new Event('change')); };
  Object.assign(f.preferences,{weather,cameraView,sound:false,traffic:query.get('traffic')==='on'?'sparse':'off'});
  f.setActiveWeather(weather); r.freeRide();
  if(f.activeCampus!==campus) {
    f.arriveAtStation(); f.ui.travel.click();
    await until(()=>f.ui.travelChoices.querySelector('[data-destination="'+CSS.escape(campus)+'"]'));
    f.ui.travelChoices.querySelector('[data-destination="'+CSS.escape(campus)+'"]').click();
    await until(()=>f.activeCampus===campus && !f.pendingCampus);
  }
  const section=campus==='tai-tam-tuk' ? hkSections[select('section',Object.keys(hkSections),'ridge')] : null;
  if(section) change(f.ui.coursePicker,section.course);
  change(f.ui.vehiclePicker,vehicle);
  if(campus==='tai-tam-tuk') r.abandon();
  else r.freeRide();
  if(r.rider.vehicle!==vehicle) throw Error('车型不可用');
  if(section) {
    if(r.event.id!==section.course || section.start>=r.event.length) throw Error('试驾路段不可用');
    const frame=f.courseFrame(r.event.path,section.start);
    r.rider.position=f.courseGround(r.event,frame.p);
    r.rider.heading=Math.atan2(frame.f[2],frame.f[0]);
    r.previousRiderPose=null;
    r.moved=true;
  }
  f.cameraRevision++;f.stage.focus();
  globalThis.__SIX_READY__=performance.now();
  if(f.previewLight && !standalone) {
    const toggle=createSceneTools(f,()=>window.__SIX_FRAME__);
    if(query.get('studio')==='1')toggle();
  }
  const panel=document.createElement('output');
  panel.hidden=true;
  panel.style.cssText='position:fixed;left:12px;top:12px;background:#101823e8;padding:12px;color:#fff;border-radius:8px;white-space:pre;pointer-events:none;z-index:99999;font:13px/1.6 monospace';
  document.body.append(panel);
  function inspect() {
    if(panel.hidden)return;
    const r=window.__SIX_FRAME__;
    panel.textContent=r?['FORZERO   /   6.0     F3 隐藏',r.width+' × '+r.height,r.shadow+' · '+r.reflection,'局部光照更新 '+r.skyUpdates+' 次 · '+r.bounces+' 次反弹',
      '立体光照  '+(r.volumeBytes?(r.volumeBytes/1048576).toFixed(2)+' MiB · 更新 '+r.solves+' 次':'关闭'),
      'HLOD  '+r.hlod.cells+' 格 · 节省 '+r.hlod.saved+' 三角形',
      '帧图  '+r.passes.length+' 步 · 后处理 '+(r.post?.length??0)+' 步',
      r.samples?r.samples+'× MSAA + FXAA':'单采样'].join('\n'):'WebGL 经典对照';
    requestAnimationFrame(inspect);
  }
  window.addEventListener('keydown',e=>{
    if(e.target.matches('input,textarea,select,[contenteditable]')) return;
    if(e.code==='Backspace' && r.phase==='free') { e.preventDefault();location.reload(); }
    if(e.code==='F3'&&!e.repeat) {e.preventDefault();panel.hidden=!panel.hidden;inspect();}
    if(e.code==='F2'&&!e.repeat) {
      e.preventDefault();
      if(standalone){
        const ids=Object.keys(hkSections);
        query.set('section',ids[(ids.indexOf(select('section',ids,'ridge'))+1)%ids.length]);
        location.search=query.toString();
      }else location.href='../index.html'+location.search;
    }
  });
})().catch(error=>{
  console.error(error);
  const link=document.createElement('a');
  link.href=location.protocol==='file:'?location.pathname:'../index.html';
  link.textContent=(location.protocol==='file:'?'重新试驾':'返回开发台')+' · '+error.message;
  link.style.cssText='position:fixed;top:40%;left:10%;background:#101b24;color:white;padding:16px;z-index:99999';
  document.body.append(link);
});
