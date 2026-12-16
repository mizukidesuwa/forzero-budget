const byId=id=>document.getElementById(id);
const form=byId('play');
const qs=new URLSearchParams(location.search);
for(const el of form.querySelectorAll('select')) {
  if([...el.options].some(opt=>opt.value===qs.get(el.name))) el.value=qs.get(el.name);
}
function showSections(){
  const enabled=form.elements.namedItem('map').value==='tai-tam-tuk';
  byId('hk').style.display=enabled?'':'none';
  form.elements.namedItem('section').disabled=!enabled;
}
showSections();
form.addEventListener('change',showSections);
form.addEventListener('submit',event=>{
  event.preventDefault();
  const query=new URLSearchParams(new FormData(form));
  query.set('play','1');
  const studio=event.submitter.value==='studio';
  if(studio)query.set('studio','1');
  location.href='/'+(studio?'native':event.submitter.value)+'/index.html?'+query;
});
const labels={rain2:'杜鹃山 · 雨天',reverse:'杜鹃山 · 反序复测',day:'杜鹃山 · 晴天',motion:'杜鹃山 · 动态',avenue:'深圳大学 · 林荫路',lake:'栖霭湖 · 山道',whut:'武汉理工 · 校道',reservoir:'香港 · 水库',repeat:'A/A · 两次旧版',fallback:'禁用 multi-draw'};
const names={meanMs:'平均帧时 ms',p95:'P95 ms',p99:'P99 ms',gpuMs:'GPU ms',callbackMs:'主线程回调 ms',low1Fps:'1% 低帧 FPS',draws:'绘制调用 / 帧',triangles:'三角形 / 帧',travelMs:'切图 ms'};
const menu=byId('set'),tick=byId('tick'),auto=byId('auto');
let timer;
function pause(){clearInterval(timer);timer=null;auto.textContent='播放';}
fetch('reports.json').then(r=>r.json()).then(data=>{
  if ([data['hk-rain'],data.rain2].some(entry=>entry?.comparison?.some(row=>row.pass===false))) {
    const status=byId('status');
    status.className='warn';
    status.textContent='原生光照仍在测试，雨天高分辨率可能掉帧。';
    status.hidden=false;
  }
  for(const [id,row] of Object.entries(data)) if(row.label) menu.add(new Option(row.label,id));
  for(const [id,label] of Object.entries(labels)) if(data[id]) menu.add(new Option(label,id));
  if(!menu.value){document.getElementById('compare').hidden=true;return;}
  if(data['hk-ridge'])byId('cover').src='/hk-ridge/after-2.png';
  function show() {
    const name=menu.value,row=data[name];
    for(const side of ['before','after']) byId(side).src='/'+name+'/'+side+'-'+tick.value+'.png';
    const frame=row.frames[tick.value-1];
    byId('frame').textContent='帧 '+frame+'　'+(row.scenario.start+frame*row.scenario.metersPerFrame).toFixed(1)+' 米';
  }
  function change(){
    pause();const row=data[menu.value];
    byId('reference').textContent=row.reference||'经典 WebGL';
    tick.max=row.frames.length;tick.value=1;
    byId('candidate').textContent=menu.value==='repeat'?'5.10.4　WebGL':'6.0　原生光照';
    byId('condition').textContent=[row.browser,row.canvas.join(' × '),row.settings,row.runs?'每版 '+row.runs/2+' 轮':'仅截图',row.device].join('　·　');
    const table=document.createElement('table');
    for(const record of [{metric:'',before:'对照',after:'候选',limit:'限制'},...row.comparison]) {
      const tr=table.insertRow();
      for(const key of ['metric','before','after','limit']) {
        const cell=tr.insertCell(),v=record[key];
        cell.textContent=key==='metric'?names[v]??v:typeof v==='number'?v.toFixed(2):v;
        if(key==='after'&&record.pass===false)cell.className='warn';
      }
    }
    byId('metrics').replaceChildren(...(row.runs?[table]:[]));show();
  }
  menu.onchange=change;
  tick.oninput=()=>{pause();show();};
  auto.onclick=()=>{
    if(timer)return pause();
    auto.textContent='暂停';
    timer=setInterval(()=>{tick.value=Number(tick.value)%Number(tick.max)+1;show();},tick.max>3?100:1300);
  };
  change();
});

fetch('/compare.html',{method:'HEAD'}).then(r=>{byId('split').hidden=!r.ok;}).catch(()=>{});
