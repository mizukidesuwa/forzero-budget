// Local development page only. Both keyboard and touch change the same query.
(async()=>{
  const query=new URLSearchParams(location.search);
  if(query.has('comparison'))return;
  const views=[
    {label:'鹰嘴弯',id:'road-chevron',route:'parker-lmd-downhill',at:324,x:-171.73,z:-142.27},
    {label:'海滨道',id:'street-lamp',route:'corniche-road-gp',at:574,x:92.03,z:-67.49},
    {label:'南岬',id:'park-bench',route:'tai-tam-endurance',at:2535,x:-114.24,z:91.89,apron:[-111.4,.041,87.9]},
  ];
  const view=views.find(item=>item.id===query.get('spot'))??views[0];
  const started=performance.now();
  while(!window.__FORZERO__?.ready) {
    if(performance.now()-started>30000)throw Error('香港场景尚未就绪');
    await new Promise(done=>setTimeout(done,40));
  }
  const f=window.__FORZERO__, art=window.__FORZERO_ART__, r=f.race;
  if(f.activeCampus!=='tai-tam-tuk'||!art)throw Error('装饰预览没有进入香港');
  const weather=query.get('sky')==='night'?'night':'day';
  for(let i=0;i<3&&f.preferences.cameraView!=='first';i++)f.ui.cameraToggle.click();
  Object.assign(f.preferences,{weather,cameraMotion:false,traffic:'off',sound:false});
  f.setActiveWeather(weather);
  f.ui.coursePicker.value=view.route;
  f.ui.coursePicker.dispatchEvent(new Event('change'));
  r.abandon();
  if(r.event.id!==view.route)throw Error('未能选择指定路线');
  const frame=f.courseFrame(r.event.path,view.at);
  const p=view.apron&&r.worldQuery.safeToRide(view.apron[0],view.apron[2],true)?view.apron:frame.p;
  r.rider.position=f.courseGround(r.event,p);
  r.rider.heading=Math.atan2(view.z-p[2],view.x-p[0]);
  r.previousRiderPose=null;
  r.moved=true;
  f.cameraRevision++;
  f.stage.focus();
  const controls=document.createElement('div');
  controls.id='art-ride';
  // Hold the suspension at the surveyed pose until the rider gives input.
  const advance=r.advance;
  const hold=new AbortController();
  function ride(event) {
    if(event&&event.type!=='gamepadconnected'&&(controls.contains(event.target)||['F6','F7','F8'].includes(event.code)))return;
    hold.abort();
    r.advance=advance;
  }
  r.advance=function(dt,input) {
    if(this.phase==='free'&&!navigator.getGamepads?.().some(Boolean))return;
    ride();
    return advance.call(this,dt,input);
  };
  for(const type of ['keydown','pointerdown','gamepadconnected'])window.addEventListener(type,ride,{signal:hold.signal,capture:true});
  controls.setAttribute('role','group');
  controls.setAttribute('aria-label','香港实景资产检查');
  controls.style.cssText='position:fixed;z-index:9998;left:50%;top:max(14px,env(safe-area-inset-top));transform:translateX(-50%);display:flex;align-items:center;justify-content:center;gap:4px;flex-wrap:wrap;border-radius:12px;background:#132735ec;box-shadow:0 5px 18px #0d1d2b25;padding:6px;width:max-content;max-width:calc(100% - 20px)';
  const control=(id,label,selected,run)=>{
    const button=document.createElement('button');
    button.id=id;button.type='button';button.textContent=label;
    button.setAttribute('aria-pressed',String(selected));
    button.style.cssText='border:0;border-radius:7px;min-height:34px;padding:0 10px;font:600 13px system-ui;cursor:pointer;white-space:nowrap;color:'+
      (selected?'#18292b;background:#ffcf69':'#e9f4f5;background:#ffffff10');
    button.onclick=run;controls.append(button);
  };
  function change(field,value) {
    query.set(field,value);
    if(field==='spot'&&art.active!=='all'&&art.active!=='original')query.set('props',value);
    location.search=query.toString();
  }
  for(const item of views)control('art-'+item.id,item.label,item===view,()=>change('spot',item.id));
  control('art-original','原件',art.active==='original',()=>change('props','original'));
  control('art-one','仅换本件',art.active===view.id,()=>change('props',view.id));
  control('art-all','整批替换',art.active==='all',()=>change('props','all'));
  control('art-night',weather==='night'?'日景':'夜景',false,()=>change('sky',weather==='night'?'day':'night'));
  const compact=matchMedia('(max-width: 760px)');
  function fit(){controls.style.top=compact.matches?'max(66px,env(safe-area-inset-top))':'max(14px,env(safe-area-inset-top))';}
  compact.addEventListener('change',fit);fit();
  document.body.append(controls);
  window.addEventListener('keydown',event=>{
    if(event.repeat||event.target.matches('input,select,textarea'))return;
    if(event.code==='F6'){event.preventDefault();change('props',art.active==='original'?'all':'original');}
    if(event.code==='F7'){event.preventDefault();change('spot',views[(views.indexOf(view)+1)%views.length].id);}
    if(event.code==='F8'){event.preventDefault();controls.hidden=!controls.hidden;controls.style.display=controls.hidden?'none':'flex';}
  });
  controls.dataset.spot=view.id;
  controls.dataset.active=art.active;
})().catch(error=>{
  const line=document.createElement('p');
  line.textContent='试骑载入失败  '+error.message;
  line.style.cssText='position:fixed;z-index:9999;top:18%;left:12%;background:#222c;color:white;padding:16px';
  document.body.append(line);console.error(error);
});
