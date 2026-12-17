// @ts-check
import { climateAt, cycleSeconds } from '../src/data/weather.js';

const ranges = {
  exposure:['曝光', .65, 1.45], sun:['日照', .2, 1.8], sky:['环境光', .3, 1.8],
  haze:['空气透视', .25, 2], occlusion:['接触阴影', 0, 1.5],
};

/** @typedef {Record<string,number>} Grade */
/** @param {unknown} source @returns {Grade} */
export function readGrade(source) {
  if(!source || typeof source !== 'object')throw Error('无效的光照预设');
  const values=/** @type {Grade} */(source);
  return Object.fromEntries(Object.entries(ranges).map(([k,[label,min,max]])=>{
    const value=values[k];
    if(!Number.isFinite(value)||value<Number(min)||value>Number(max))throw Error(label+' 超出范围');
    return [k,value];
  }));
}

/** Only mounted by the local comparison launcher. No file writes to player storage.
 * @param {{stage:HTMLElement,preferences:{weather:string,graphicsQuality:string},race:{phase:string,freeClock:number,
 * rider:{speed:number,lean?:number,frontLoad?:number,slip?:number}},previewLight:(g:Grade|null)=>void,
 * setActiveWeather:(v:string)=>void}} game
 * @param {()=>{width:number,height:number,wetness:number,precipitation:number,shadows:number[],volumeBytes:number}|undefined} profile */
export function createSceneTools(game,profile){
  const host=document.createElement('aside');
  host.id='sixStudio';
  host.hidden=true;
  host.style.cssText='position:absolute;right:16px;top:92px;z-index:20;width:min(312px,90vw);max-height:calc(100% - 108px);overflow:auto;pointer-events:auto';
  const root=host.attachShadow({mode:'open'});
  root.innerHTML=`<style>
    *{box-sizing:border-box}section{background:#101921f5;color:#e7f1f4;padding:17px;border:1px solid #516370;border-radius:12px;font:13px/1.45 system-ui}
    b{font:750 14px system-ui} header,footer,label{display:flex;align-items:center;justify-content:space-between;gap:8px}
    header{margin:0 0 12px}i{font:700 11px monospace;letter-spacing:1px;color:#ffa577}
    label{margin:9px 0;color:#bacecf}input[type=range]{width:126px;margin:0;accent-color:#ff7644}
    input[type=file]{display:none}output{font:12px monospace;color:#f7fdfb;min-width:36px;text-align:right}
    button,select,.file{border:1px solid #3e5360;background:#1a2934;border-radius:5px;color:white;cursor:pointer;font:inherit;padding:6px 8px}
    button:hover,.file:hover{border-color:#ff7644}small{display:block;margin-top:10px;color:#a2c0c3}
    fieldset{border:0;border-top:1px solid #324450;padding:7px 0;margin:10px 0 0;min-width:0}
    pre{font:12px/1.6 monospace;color:#8ce0cd;white-space:pre-wrap;margin:8px 0}
    #switch[aria-pressed=true]{background:#d95223}#error{color:#ffc387}
  </style><section><header><b>实骑调光</b><i>STUDIO　/　F4</i><button id="close" aria-label="关闭">×</button></header>
  <label>画质<select id="quality"><option value="economy">节能</option><option value="standard">标准</option><option value="clear">清晰</option><option value="ultra">极致</option></select></label>
  <label>光照<select id="palette"><option value="cycle">动态晴雨</option><option value="day">晴天</option><option value="rain">雨天</option><option value="sunset">日落</option><option value="night">夜间</option></select></label>
  <label>环境时间<input type="range" id="time" min="0" max="${cycleSeconds}" step=".25"><output id="hour"></output></label>
  <fieldset id="controls"></fieldset><footer><button id="switch" aria-pressed="false">对照原图</button><button id="reset">重置</button><button id="save">导出</button><button id="load">导入</button><input type="file" id="file" accept=".json"></footer>
  <small id="error" role="alert"></small><pre></pre><small>调光仅在本次试骑生效。拖动时间可在自由骑行中预览天气变化。</small></section>`;
  game.stage.append(host);
  /** @param {string} id */
  const get=id=>/** @type {HTMLInputElement} */(root.getElementById(id));
  const initial=Object.fromEntries(Object.keys(ranges).map(key=>[key,1]));
  let grade={...initial}, reference=false;
  const controls=get('controls');
  for(const [key,[label,min,max]] of Object.entries(ranges)){
    const row=document.createElement('label');
    row.innerHTML=`${label}<input type="range" id="${key}" step=".01" min="${min}" max="${max}"><output id="${key}Value"></output>`;
    controls.append(row);
    get(key).oninput=()=>{grade[key]=Number(get(key).value);reference=false;apply();};
  }
  function apply(){
    for(const k of Object.keys(ranges)){
      get(k).value=String(grade[k]);
      get(k+'Value').textContent=grade[k].toFixed(2);
    }
    get('switch').setAttribute('aria-pressed',String(reference));
    get('switch').textContent=reference?'查看调色':'对照原图';
    game.previewLight(reference || Object.values(grade).every(x=>x===1)?null:grade);
  }
  get('quality').onchange=()=>{game.preferences.graphicsQuality=get('quality').value;};
  get('palette').onchange=()=>{
    if(game.race.phase!=='free')return;
    game.preferences.weather=get('palette').value;
    game.setActiveWeather(game.preferences.weather);
  };
  get('time').oninput=()=>{
    if(game.race.phase!=='free')return;
    get('palette').value=game.preferences.weather='cycle';
    game.setActiveWeather('cycle');
    game.race.freeClock=Number(get('time').value);
  };
  get('switch').onclick=()=>{reference=!reference;apply();};
  get('reset').onclick=()=>{grade={...initial};reference=false;apply();};
  get('save').onclick=()=>{
    const payload={format:'forzero-light',version:1,grade};
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));
    link.download='forzero-light.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  };
  get('load').onclick=()=>get('file').click();
  get('file').onchange=async()=>{
    const file=get('file').files?.[0];if(!file)return;
    get('file').value='';
    try{
      if(file.size>8192)throw Error('预设文件过大');
      const raw=JSON.parse(await file.text());
      if(raw?.format!=='forzero-light'||raw.version!==1)throw Error('未知预设格式');
      grade=readGrade(raw.grade);reference=false;apply();get('error').textContent='';
    }catch(error){get('error').textContent=String(error);}
  };
  const output=/** @type {HTMLPreElement} */(root.querySelector('pre'));
  function inspect(){
    if(host.hidden)return;
    const f=profile(), rider=game.race.rider;
    get('time').disabled=get('palette').disabled=game.race.phase!=='free';
    const t=game.race.freeClock % cycleSeconds;
    if(root.activeElement!==get('time'))get('time').value=String(t);
    const minute=climateAt(t).minute;
    get('hour').textContent=game.preferences.weather==='cycle'?
      String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0'):'固定';
    if(f)output.textContent=[
      `${f.width} × ${f.height}   阴影 ${f.shadows.join(' / ')}`,
      `降雨 ${Math.round(f.precipitation*100)}%　路面湿度 ${Math.round(f.wetness*100)}%`,
      `速度 ${(rider.speed*3.6).toFixed(1)} km/h　倾角 ${Math.round((rider.lean??0)*180/Math.PI)}°`,
    ].join('\n');
    timer=window.setTimeout(inspect,160);
  }
  let timer=0;
  function toggle(){
    host.hidden=!host.hidden;clearTimeout(timer);
    if(host.hidden){game.stage.focus();return;}
    get('quality').value=game.preferences.graphicsQuality;
    get('palette').value=game.preferences.weather;
    apply();inspect();
  }
  get('close').onclick=toggle;
  host.addEventListener('keydown',event=>{
    if(event.code==='Escape'){event.stopPropagation();toggle();}
  });
  window.addEventListener('keydown',event=>{
    if(event.code==='F4'&&!event.repeat&&!event.altKey){event.preventDefault();toggle();}
  });
  return toggle;
}
