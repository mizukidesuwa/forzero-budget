// @ts-check
import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { places,revision,survey,terrainStep } from '../../src/data/yuehai.js';
import { mapVenuesFor,VENUE_CATEGORY_META } from '../../src/data/map-venues.js';
import { getCourseVariant } from '../../src/race/course-variants.js';
import { courseMedalThresholds,medalName } from '../../src/race/records.js';
import { courseFrame } from '../../src/world/geometry.js';
import { createWorldQuery } from '../../src/world/query.js';
import { getCampusProvider } from '../../src/world/registry.js';
import { routeRefForCourse } from '../../src/world/route-resolver.js';
import { coursesByCampus } from '../../src/world/scene-builder.js';
import { elevation } from '../../src/world/maps/yuehai-terrain.js';

const directory=new URL('../../dist-v2/yuehai-p6/',import.meta.url);
const provider=getCampusProvider('yuehai',revision);
assert(provider?.shuttle);
const query=createWorldQuery('yuehai',revision);
const {minX,minZ,maxX,maxZ}=survey.bounds;
const colors=['#087e99','#c34f25','#4160b0','#8a409a','#b73d72','#24814e','#86592e','#d34526'];
const ink='#173c35';
/** @param {number} v */
const round=v=>Math.round(v*10)/10;
/** @param {number[][]} points */
const line=points=>'M'+points.map(([x,z])=>round(x)+','+round(z)).join(' ');
/** @param {number[][]} points */
const polygon=points=>line(points)+'Z';
/** @param {number} value */
const pad=value=>String(value).padStart(2,'0');
/** @param {number} ms */
const time=ms=>Math.floor(ms/60000)+':'+(ms%60000/1000).toFixed(2).padStart(5,'0');
/** @param {string} s */
const escapeText=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

/** Match the ground triangles at the game's grid resolution. */
function contours() {
  const d=terrainStep;
  let path='';
  /** @param {number[][]} corners */
  function triangle(corners) {
    const values=corners.map(p=>p[2]);
    for(let h=1+4*Math.ceil((Math.min(...values)-1)/4);h<Math.max(...values);h+=4) {
      const intersections=[];
      for(let i=0;i<3;i++) {
        const [x,z,y]=corners[i],[a,b,c]=corners[(i+1)%3];
        if((y>h)===(c>h)) continue;
        const t=(h-y)/(c-y);
        intersections.push([x+t*(a-x),z+t*(b-z)]);
      }
      if(intersections.length===2) path+=line(intersections);
    }
  }
  /** @param {number} x @param {number} z */
  const sample=(x,z)=>[x,z,elevation(x,z)];
  for(let x=minX;x<maxX;x+=d) for(let z=minZ;z<maxZ;z+=d) {
    const a=sample(x,z),b=sample(x+d,z+d);
    triangle([a,b,sample(x+d,z)]);triangle([a,b,sample(x,z+d)]);
  }
  return path;
}

/** @typedef {{id:string,name:string,description:string,length:number,path:Parameters<typeof courseFrame>[0],
 *   gates:{number:string,name:string,distance:number,p:number[],rise:number}[]}} Course */
/** @param {Course} source @param {boolean} reversed */
function run(source,reversed) {
  const variant={direction:reversed?'reverse':'forward',laps:1};
  const event=getCourseVariant(source,variant);
  const code=routeRefForCourse(source,variant)?.code;
  assert(code);
  const count=Math.ceil(event.length/3);
  // Keep bridge approaches distinct from the road below, including in reverse.
  const trace=Array.from({length:count+1},(_,i)=>{
    const {p,f}=courseFrame(event.path,event.length*i/count);
    const [x,y,z]=query.courseGround(event,p,undefined,f);
    return [round(x),round(z),Math.round(y*100)/100];
  });
  const heights=trace.map(p=>p[2]);
  const climb=heights.reduce((sum,y,i)=>sum+Math.max(0,y-(heights[i-1]??y)),0);
  /** @type {Course['gates']} */
  const registeredGates=event.gates;
  const gates=registeredGates.map(g=>{
    const [x,y,z]=query.courseGround(event,g.p,g.rise);
    return {name:g.name,num:g.number,d:Math.round(g.distance),x:round(x),z:round(z),y:round(y)};
  });
  const medals=Object.values(courseMedalThresholds(event)).map(ms=>[medalName(event,ms),time(ms)]);
  return {trace,code,gates,medals,climb:round(climb),low:round(Math.min(...heights)),high:round(Math.max(...heights))};
}

/** @type {Course[]} */
const courses=coursesByCampus.yuehai;
const routes=courses.map((event,i)=>{
  const forward=run(event,false),reverse=run(event,true);
  return {id:event.id,title:event.name,description:event.description,n:pad(i+1),color:colors[i],
    distance:Math.round(event.length),path:line(forward.trace),runs:[forward,reverse]};
});
const venues=mapVenuesFor('yuehai').map(v=>({name:v.name,x:v.entry[0],z:v.entry[1],district:v.district,
  type:VENUE_CATEGORY_META[v.kind].zh,note:v.summary,items:v.items.map(it=>it.name+' · '+(it.price?'¥'+it.price:'免费'))}));
/** @type {import('../../src/world/maps/yuehai-shuttle.js').Shuttle} */
const service=provider.shuttle;
const stops=service.stops.map(s=>({name:s.name,x:s.x,z:s.z,type:'荔园小巴',district:'双向候车',
  note:'近站按 E 或点「候车」，选择目的站。小巴停稳后点「上车」，沿途停站均可下车。',
  items:service.stops.filter(t=>t!==s).map(t=>t.name+' · '+Math.round(service.route(s.id,t.id)?.span??0)+' m')}));
const points=[...venues,...stops];
const data={routes,points,places,bounds:survey.bounds};
assert.equal(routes.length,8);
assert.equal(new Set(routes.flatMap(r=>r.runs.map(s=>s.code))).size,16);
assert(venues.length===23&&stops.length===7);

const blocks=survey.blocks.map(b=>b.walls.map(polygon).join('')).join('');
const roads=[...survey.lines].sort((a,b)=>a[2]-b[2]);
const turf=survey.fields.faces.flatMap((v,i,a)=>i%3?[]:[polygon([v,a[i+1],a[i+2]].map(k=>survey.fields.points[k]))]).join('');
/** @type {{rows:{p:number[]}[]}[]} */
const decks=provider.crossings.paths;
const bridges=decks.map(p=>line(p.rows.map(({p})=>[p[0],p[2]]))).join('');
const paper=`<defs>
<radialGradient id="grove"><stop stop-color="#9fca93"/><stop offset="1" stop-color="#bdd6a7" stop-opacity="0"/></radialGradient>
<pattern id="grid" width="200" height="200" patternUnits="userSpaceOnUse"><path d="M0 200V0H200" stroke="#45685c" opacity=".12" fill="none" stroke-width="1.8"/></pattern>
<path id="blocks" d="${blocks}" fill-rule="evenodd"/>
<clipPath id="limit"><rect x="${minX}" y="${minZ}" width="${maxX-minX}" height="${maxZ-minZ}"/></clipPath></defs>
<g clip-path="url(#limit)">
<rect x="${minX}" y="${minZ}" width="${maxX-minX}" height="${maxZ-minZ}" fill="#e3e8d5"/>
<g fill="url(#grove)"><ellipse cx="-104" cy="-502" rx="440" ry="412"/><ellipse cx="-36" cy="211" rx="285" ry="267"/><ellipse cx="-695" cy="-512" rx="275" ry="413"/></g>
<path d="${contours()}" fill="none" stroke="#71997c" stroke-width="1.1" opacity=".38"/>
<path d="${turf}" fill="#96c9a4" stroke="#96c9a4"/>
<path d="${survey.lakes.map(polygon).join('')+survey.islands.map(polygon).join('')}" fill-rule="evenodd" fill="#76bbc1" stroke="#5ca6b3" stroke-width="2"/>
<use href="#blocks" fill="#94a695" transform="translate(3 4)" opacity=".6"/>
<use href="#blocks" fill="#c7c9ba" stroke="#a8b5a6" stroke-width="1.7"/>
<g fill="none" stroke-linejoin="round" stroke-linecap="round">${[true,false].map(base=>roads.map(([,kind,half,p])=>
  '<path d="'+line(p)+'" stroke="'+(base?'#c1cbb9':kind==='city'?'#f7f3dd':'#fffef3')+'" stroke-width="'+(half*2+(base?3:0))+'"/>').join('')).join('')}
<path d="${bridges}" stroke="#7d9589" stroke-width="16"/><path d="${bridges}" stroke="#fffced" stroke-width="10"/></g>
<rect x="${minX}" y="${minZ}" width="${maxX-minX}" height="${maxZ-minZ}" fill="url(#grid)"/></g>`;

/** @param {number[][]} trace */
function bounds(trace) {
  const x=trace.map(p=>p[0]),z=trace.map(p=>p[1]);
  const a=Math.min(...x),b=Math.min(...z),w=Math.max(...x)-a,h=Math.max(...z)-b;
  return [a-30,b-30,w+60,h+60].join(' ');
}
const rail=routes.map((r,i)=>`<button data-route="${i}" style="--paint:${r.color}" aria-keyshortcuts="${i+1}">
<b>${r.n}</b><span>${r.title}<small>${(r.distance/1000).toFixed(2)} km · ${r.runs[0].gates.length} 道门</small></span>
<svg aria-hidden="true" viewBox="${bounds(r.runs[0].trace)}"><path d="${r.path}" stroke="currentColor" stroke-width="2.3" stroke-linejoin="round" stroke-linecap="round" fill="none" vector-effect="non-scaling-stroke"/></svg></button>`).join('');
const routeLines=routes.map((r,i)=>`<path id="r${i}" d="${r.path}" stroke="${r.color}" vector-effect="non-scaling-stroke"/>`).join('');
const credit='© OpenStreetMap contributors · ODbL 1.0';
const north='<path d="M15 0 28 35 15 27 2 35Z" fill="#173c35"/><path d="M15 7V24L6 30Z" fill="#fffef4"/>';

// This is also the printable overview. The interactive page uses the same plan.
const poster=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3060 2330" width="3060" height="2330" font-family="Microsoft YaHei,system-ui,sans-serif">
<rect width="3060" height="2330" fill="#f8f7ee"/><g transform="translate(1060 1110)">
${paper}<g fill="none" stroke-width="11" stroke-linecap="round" stroke-linejoin="round">${routes.map(r=>'<path d="'+r.path+'" stroke="'+r.color+'"/>').join('')}</g>
<g text-anchor="middle" font-size="26" fill="${ink}" stroke="#fffef6" stroke-width="6" paint-order="stroke">${places.map(([name,x,z])=>'<text x="'+x+'" y="'+z+'">'+escapeText(name)+'</text>').join('')}</g>
<path d="M-945 995v16h200v-16" stroke="${ink}" stroke-width="6" fill="none"/><text x="-945" y="980" font-size="29">200 m</text>
<g transform="translate(1175 -948) scale(2)"><text x="15" y="-6" font-size="17" text-anchor="middle">N</text>${north}</g></g>
<g transform="translate(2420 0)" fill="#fffef6"><rect width="640" height="2330" fill="${ink}"/>
<text x="55" y="130" fill="#c1e6a2" font-size="38" font-weight="800">FORZERO　 /　 6.0</text>
<text x="55" y="244" font-size="78" font-weight="800">粤海骑行图</text>
<text x="55" y="322" font-size="32">深圳大学 · 2026 年 6 月</text>
${routes.map((r,i)=>`<g transform="translate(55 ${460+i*191})"><rect width="66" height="58" rx="10" fill="${r.color}"/><text x="33" y="42" font-size="34" text-anchor="middle" font-weight="bold">${r.n}</text><text x="98" y="46" font-size="47">${r.title}</text><text x="98" y="108" font-size="30" fill="#b9d7bd">${r.distance} m　爬升 ${r.runs[0].climb} m</text></g>`).join('')}
<text x="55" y="2100" font-size="31">正向单圈 · 以游戏内地形为准</text><text x="55" y="2170" font-size="31">仅作游戏导览</text></g>
<metadata>${credit}</metadata></svg>`;

const css=`
*{box-sizing:border-box}body{margin:0;background:#f9f8f0;color:#173c35;font:14px/1.55 system-ui,"Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
button,a,input{font:inherit;color:inherit;cursor:pointer;touch-action:manipulation}button{border:none;background:none}a{text-underline-offset:3px}
button:focus-visible,a:focus-visible,input:focus-visible,#map:focus-visible{outline:3px solid #ec8925;outline-offset:-3px}
button:hover,a:hover{filter:brightness(.95)}button{font-weight:650}
header{height:70px;padding:0 23px;display:flex;align-items:center;gap:20px;background:#163c36;color:white}
header strong{font-size:22px;font-weight:950;letter-spacing:-.9px;font-style:italic}header strong i{color:#bee893}
header h1{margin:0;font-size:17px;font-weight:650;letter-spacing:.04em;padding-left:20px;border-left:1px solid #fff4}
header span{margin-right:auto;color:#b2cbc1;font:12px monospace;letter-spacing:.1em}
.play{background:#c6ee98;color:#183930;font-weight:750;border-radius:8px;padding:10px 19px;text-decoration:none}
main{display:grid;height:calc(100dvh - 70px);grid-template-columns:clamp(231px,19vw,303px) minmax(0,1fr) clamp(308px,24vw,385px)}
nav,aside{overflow:auto;scrollbar-width:thin;background:#fcfbf5}
nav{padding:18px 14px 12px;display:flex;flex-direction:column;gap:4px;border-right:1px solid #173c3525}
nav h2,aside h3{font-size:13px;margin:0 0 9px;display:flex;align-items:center;justify-content:space-between;letter-spacing:.05em}
nav h2{padding:0 7px}nav h2 span,aside h3 small{color:#74867f;font-size:11px;font-weight:500}
nav button{display:flex;align-items:center;gap:11px;text-align:left;width:100%;min-height:57px;padding:9px 10px;border-radius:10px;flex:1;max-height:86px;white-space:nowrap}
nav button:hover,.row:hover{background:#f0f1e7}
nav button b{border-radius:6px;color:white;background:var(--paint);width:29px;height:29px;display:grid;place-items:center;font:700 14px monospace}
nav button span{line-height:1.35;font-size:15px}nav button small{display:block;font-size:11px;color:#64736d;margin-top:4px;font-weight:500}
nav button[aria-pressed=true]{box-shadow:inset 0 0 0 1.6px var(--paint);background:color-mix(in srgb,var(--paint) 9%,white)}
nav svg{width:40px;height:35px;margin-left:auto;color:var(--paint)}
nav>p{margin:auto 7px 0;padding-top:12px;color:#71807a;font-size:11px}
article{position:relative;overflow:hidden;background:#dfe7db;isolation:isolate}
#map{position:absolute;inset:0;touch-action:none;cursor:grab;user-select:none;background:repeating-linear-gradient(-45deg,#e8ebdf 0 1px,#e4e9dc 1px 6px)}
#map:active{cursor:grabbing}#map>svg,#pins{position:absolute;inset:0;width:100%;height:100%;overflow:hidden}
#pins{pointer-events:none}.pin,.label{position:absolute;transform:translate(-50%,-50%);white-space:nowrap}
.leader{position:absolute;transform-origin:left center;height:1px;background:#274e48}
.arrow{position:absolute;display:block;width:9px;height:9px;border-top:2.5px solid white;border-right:2.5px solid white;filter:drop-shadow(0 0 2px #2f433c)}
.pin{padding:0;pointer-events:auto;width:24px;height:24px;display:grid;place-items:center;border:2px solid #fff;border-radius:50%;background:var(--color);color:white;font:bold 11px system-ui;box-shadow:0 1px 3px #15271644}
.pin.stop{border-radius:6px;background:#156864}.pin.venue{background:#87465e}.pin.edge{width:30px;height:30px;background:#173c35}
.pin:hover,.pin.on{z-index:2;outline:3px solid #fff;transform:translate(-50%,-50%) scale(1.25)}
.label{text-shadow:0 0 4px white;font-size:11px;font-weight:650;paint-order:stroke fill;-webkit-text-stroke:3px #fafbf2d9;color:#385448}
#cursor{display:none;position:absolute;transform:translate(-50%,-50%);z-index:3;width:19px;height:19px;background:#fcda52;border:4px solid #173c35;border-radius:50%;box-shadow:0 0 0 3px white}
#caption{display:none;position:absolute;z-index:4;transform:translate(-50%,-100%);border-radius:6px;background:#173c35;color:#fff;white-space:nowrap;font-size:12px;font-weight:bold;padding:6px 10px}
.float{position:absolute;box-shadow:0 2px 9px #173c3522;border:1px solid #173c3525;background:#fffef8f5;border-radius:10px;display:flex;gap:3px;padding:4px}
.float button,.flip button{border-radius:7px;padding:7px 14px;font-size:13px;min-height:34px}
.float button:hover,.flip button:hover{background:#e4ebe1}.float button[aria-pressed=true],.flip button[aria-pressed=true]{background:#173c35;color:white}
#layers{top:15px;left:15px}.north{position:absolute;top:15px;right:17px;text-align:center;font-weight:850;font-size:12px;pointer-events:none}
.north svg{width:24px;display:block}.zoom{right:16px;bottom:16px;flex-direction:column}.zoom button{width:42px;font-size:12px;padding:4px}.zoom button:nth-child(-n+2){font-size:20px}
.scale{position:absolute;bottom:16px;left:16px;background:#fffef8ed;border-radius:6px;padding:4px 8px;font-size:11px;font-weight:700;line-height:1.1}
.scale i{display:block;border:2px solid;border-top:none;height:6px;margin-top:3px}
aside{padding:20px 21px;border-left:1px solid #173c3525}
.direction{display:flex;align-items:center;justify-content:space-between;font-size:11px;font-weight:800;letter-spacing:.12em;color:var(--color)}
.flip{display:flex;gap:2px;border:1px solid #ced9cf;border-radius:9px;padding:2px;color:#173c35}
.flip button{padding:4px 10px;min-height:28px;font-size:12px}
h2{margin:5px 0;font-size:26px;line-height:1.32;letter-spacing:-.03em}aside p{margin:6px 0 14px;font-size:13px;color:#50685d}
.facts{display:grid;grid-template-columns:1.4fr 1fr 1fr;gap:6px;padding:11px 0;border-block:1px solid #d9e1d4}
.facts strong{display:block;font-size:22px;letter-spacing:-.04em;line-height:1.3}.facts strong small{font-size:12px;letter-spacing:0}.facts>div{font-size:11px;color:#557269}.facts strong{color:#173c35}
aside h3{margin:15px 0 6px}.plot{position:relative;margin:6px 0 0;height:65px}
.plot svg{display:block;width:100%;height:100%}.plot input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:crosshair}
.plot:focus-within{outline:2px solid #a49849}.plot i{position:absolute;bottom:0;width:2px;background:#163c36;pointer-events:none}
.medals{display:grid;grid-template-columns:repeat(4,1fr);gap:5px}.medals b{font-size:12px;color:#173c35;display:block}.medals div{padding:5px 2px;background:#eff1e8;border-radius:6px;text-align:center;font-size:11px}
.medals span::before{content:'';display:inline-block;width:9px;height:9px;margin-right:4px;border-radius:50%;background:var(--tone)}
.row{display:flex;align-items:center;gap:10px;text-align:left;padding:7px 4px;width:100%;border-top:1px solid #e0e4dc;font-weight:550;font-size:13px}
.row em{font-style:normal;min-width:28px;color:var(--color);font-weight:750;text-align:center;font-size:12px}
.row small{margin-left:auto;color:#65776e;font-weight:450;white-space:nowrap}
.row.on{background:#e3eedd}.code{border:1px solid #ced9cf;background:#f6f7ef;border-radius:7px;display:flex;align-items:center;padding:7px;margin:12px 0;gap:5px}
.code input{color:#364d41;border:0;background:none;min-width:0;flex:1;width:100%;font:11px monospace}
.code button{font-size:12px;white-space:nowrap;padding:2px}.info{margin-bottom:12px;background:#eff2e6;padding:10px;border-radius:8px}.info p{margin:6px 0}.info div{font-size:12px;line-height:1.85}
@media(max-width:1100px){main{grid-template-columns:206px minmax(0,1fr) 284px}nav svg{width:29px}nav{padding:15px 7px}aside{padding:16px 13px}header{gap:12px}.float button{padding-inline:9px}}
@media(max-width:900px){
header{padding:0 13px;height:55px;gap:12px}header h1{font-size:15px;margin-right:auto;padding-left:12px}header strong{font-size:18px}header span{display:none}header a{font-size:12px}.play{padding:8px 11px}
main{display:flex;height:auto;flex-direction:column}nav{flex:none;display:flex;flex-direction:row;gap:6px;overflow-x:auto;padding:8px;scrollbar-width:none}nav h2,nav p{display:none}
nav button{flex:none;width:auto;padding:6px 10px;min-height:49px;gap:7px}nav button span{font-size:13px}nav button b{height:25px;width:25px;font-size:12px}
nav svg{display:none}article{height:clamp(340px,52dvh,640px)}aside{padding:16px 18px}aside h2{font-size:22px}aside p{font-size:14px}
.row{padding:10px 7px}.float button{min-height:31px}.zoom{bottom:9px;right:9px}.scale{bottom:9px;left:9px}.zoom button{width:36px;padding:3px}#layers{left:9px;top:9px}.north{top:8px;right:10px}
}
@media(max-width:560px){header h1{font-size:14px}header strong{font-size:16px}header a:not(.play){display:none}header h1 span{display:none}.pin{width:21px;height:21px;font-size:10px}.pin.edge{width:24px;height:24px}.label{font-size:10px}}
@media(max-width:370px){header h1{font-size:12px;padding-left:7px}header{gap:6px}.play{padding:7px 8px}}
@media(orientation:landscape) and (max-width:900px){article{height:max(275px,calc(100dvh - 120px))}}
`;

/** Inline only the offline UI, with trusted built-in data.
 * @param {typeof data} atlas */
function installAtlas(atlas) {
  const {document,HTMLInputElement,HTMLButtonElement,ResizeObserver}=globalThis;
  const {routes:catalog,points:sites,bounds:box}=atlas;
  /** @param {string} id */
  function el(id) {
    const node=document.getElementById(id);
    if(!node) throw Error(id);
    return node;
  }
  const map=el('map'),pins=el('pins'),details=el('details'),caption=el('caption');
  let index=7,reverse=0,layer='route',active=-1,focusRoute=false;
  let cx=0,cy=0,k=1,minimum=.1;
  const chosen=()=>catalog[index].runs[reverse];
  const list=()=>sites.map((p,i)=>({...p,i})).filter(p=>layer==='stop'?p.type==='荔园小巴':p.type!=='荔园小巴');
  /** @param {number} x @param {number} z */
  const project=(x,z)=>[(x-cx)*k+map.clientWidth/2,(z-cy)*k+map.clientHeight/2];
  /** @param {number} x @param {number} y @param {string} text */
  function show(x,y,text) {
    caption.textContent=text;
    caption.style.display='block';
    const half=caption.offsetWidth/2+5;
    caption.style.left=Math.max(half,Math.min(map.clientWidth-half,x))+'px';
    caption.style.top=(y<105?y+46:y-17)+'px';
  }
  /** @param {number} id */
  function selectPoint(id) {
    active=id;
    const p=layer==='route'?chosen().gates[id]:sites[id];
    if(!p) return;
    const [u,v]=project(p.x,p.z);
    if(u<55||u>map.clientWidth-55||v<84||v>map.clientHeight-73) {cx=p.x;cy=p.z;}
    if(layer!=='route') fill();
    paint();
    details.querySelectorAll('.row').forEach(b=>{
      const match=b.getAttribute('data-pt')===String(id);
      b.classList.toggle('on',match);
      if(match&&globalThis.innerWidth>900&&layer==='route') b.scrollIntoView({block:'nearest'});
    });
  }
  function paint() {
    const r=catalog[index],w=map.clientWidth,h=map.clientHeight;
    el('sheet').setAttribute('viewBox',[cx-w/(2*k),cy-h/(2*k),w/k,h/k].join(' '));
    const step=[500,250,200,100,50,25,10].find(n=>n*k<112)??10;
    el('ruler').style.width=step*k+'px';
    el('unit').textContent=step+' m';
    pins.replaceChildren();
    caption.style.display=el('cursor').style.display='none';
    /** @type {number[][]} */
    const occupied=[[126,29,129,29],[w-30,37,26,40],[w-41,h-117,35,90],[67,h-51,69,31]];
    /** @param {number} x @param {number} y @param {number} width @param {number} height */
    const clear=(x,y,width,height)=>x>width&&x<w-width&&y>height&&y<h-height-24&&
      !occupied.some(([a,b,c,d])=>Math.abs(x-a)<width+c&&Math.abs(y-b)<height+d);
    const entries=layer==='route'?chosen().gates.map((p,i)=>({...p,i})):list();
    if(layer==='route') {
      const {trace,gates}=chosen();
      for(let i=1;i<gates.length;i++) {
        if((gates[i].d-gates[i-1].d)*k<57) continue;
        const m=Math.round((gates[i].d+gates[i-1].d)*(trace.length-1)/(2*r.distance));
        const [x,y]=project(trace[m][0],trace[m][1]);
        if(x<0||y<0||x>w||y>h) continue;
        const angle=Math.atan2(trace[m+1][1]-trace[m-1][1],trace[m+1][0]-trace[m-1][0]);
        const arrow=document.createElement('span');
        arrow.className='arrow';arrow.style.cssText='left:'+x+'px;top:'+y+'px;transform:translate(-50%,-50%) rotate('+(angle+Math.PI/4)+'rad)';
        pins.append(arrow);
        occupied.push([x,y,7,7]);
      }
    }
    for(const entry of entries) {
      const {x,z,i,name}=entry,[u,v]=project(x,z);
      if(u<0||u>w||v<0||v>h) continue;
      const edge=layer==='route'&&(i===0||i===entries.length-1);
      const origin=entries[0];
      const loop=layer==='route'&&Math.hypot(origin.x-entries[entries.length-1].x,origin.z-entries[entries.length-1].z)*k<21;
      if(loop&&i===entries.length-1&&active!==i) continue;
      if(loop&&i===0&&active===entries.length-1) continue;
      let left=u,top=v;
      // Stagger close entrances on a phone, leaving a leader to the road.
      if(layer!=='route'&&!clear(u,v,11,11)) {
        for(let n=0;n<72;n++) {
          const d=7+Math.floor(n/12)*6,angle=n*Math.PI/6;
          const a=u+d*Math.cos(angle),b=v+d*Math.sin(angle);
          if(!clear(a,b,11,11)) continue;
          left=a;top=b;
          const leader=document.createElement('i');
          leader.className='leader';
          leader.style.cssText='left:'+u+'px;top:'+v+'px;width:'+d+'px;transform:rotate('+angle+'rad)';
          pins.prepend(leader);
          break;
        }
      }
      const b=document.createElement('button');
      b.className='pin '+layer+(edge?' edge':'')+(active===i?' on':'');
      b.textContent='num' in entry?edge?loop?'环':i?'终':'起':entry.num:layer==='stop'?'巴':String(i+1);
      b.title=name;
      b.setAttribute('aria-label',name);
      b.style.left=left+'px';b.style.top=top+'px';
      b.onclick=()=>selectPoint(i);
      pins.append(b);
      occupied.push([left,top,13,13]);
      if(active===i) show(left,top,name+('d' in entry?' · '+entry.d+' m':''));
    }
    for(const [name,x,z] of atlas.places) {
      const [u,v]=project(x,z),hw=name.length*6+3;
      if(!clear(u,v,hw,10)) continue;
      const b=document.createElement('span');
      b.className='label';b.textContent=name;b.style.left=u+'px';b.style.top=v+'px';
      pins.append(b);
      occupied.push([u,v,hw,10]);
    }
    map.style.setProperty('--color',r.color);
  }
  function fit() {
    const w=map.clientWidth,h=map.clientHeight;
    const points=focusRoute?chosen().trace:[[box.minX,box.minZ],[box.maxX,box.maxZ]];
    const xs=points.map(p=>p[0]),zs=points.map(p=>p[1]);
    const x1=Math.min(...xs),x2=Math.max(...xs),z1=Math.min(...zs),z2=Math.max(...zs);
    minimum=Math.min(w/(box.maxX-box.minX),(h-24)/(box.maxZ-box.minZ));
    k=focusRoute?Math.min((w-116)/(x2-x1),(h-145)/(z2-z1)):minimum;
    cx=(x1+x2)/2;cy=(z1+z2)/2+(focusRoute?-8:12)/k;
    paint();
  }
  /** @param {number} m @param {number} [u] @param {number} [v] */
  function zoom(m,u=map.clientWidth/2,v=map.clientHeight/2) {
    const previous=k;
    k=Math.max(minimum,Math.min(7,k*m));
    cx+=(u-map.clientWidth/2)*(1/previous-1/k);
    cy+=(v-map.clientHeight/2)*(1/previous-1/k);
    if(k===minimum) {focusRoute=false;fit();} else paint();
  }
  /** @param {number} i */
  function probe(i) {
    const r=chosen(),[x,z,y]=r.trace[i];
    const [u,v]=project(x,z),f=i/(r.trace.length-1);
    el('read').textContent=Math.round(f*catalog[index].distance)+' m　高程 '+y.toFixed(1)+' m';
    el('needle').style.left=f*100+'%';
    el('needle').style.height='100%';
    const mark=el('cursor');
    mark.style.display='block';mark.style.left=u+'px';mark.style.top=v+'px';
  }
  function fill() {
    const r=catalog[index],trip=chosen();
    details.style.setProperty('--color',r.color);
    if(layer==='route') {
      const {trace,low,high,gates}=trip;
      const curve=trace.map((p,i)=>(400*i/(trace.length-1)).toFixed(1)+','+(63-59*(p[2]-low)/Math.max(.1,high-low)).toFixed(1)).join(' ');
      const start=gates[0],last=gates[gates.length-1];
      const description=reverse?'从'+r.runs[0].gates[gates.length-1].name+'反向出发，经'+gates[1].name+'，终点在'+r.runs[0].gates[0].name+'。':r.description;
      details.innerHTML=`<div class="direction">ROUTE　${r.n}<div class="flip"><button id="ahead" aria-pressed="${!reverse}">正向</button><button id="back" aria-pressed="${!!reverse}">反向</button></div></div>
      <h2>${r.title}</h2><p>${description}</p>
      <div class="facts"><div><strong>${r.distance.toLocaleString('en-US')} <small>m</small></strong>里程</div><div><strong>${trip.climb} <small>m</small></strong>累计爬升</div><div><strong>${gates.length}</strong>计时门</div></div>
      <h3>高程剖面<small id="read">${low} – ${high} m</small></h3>
      <div class="plot"><svg viewBox="0 0 400 68" preserveAspectRatio="none" aria-hidden="true"><path d="M0 7H400M0 35H400M0 65H400" stroke="#ccd6ca" stroke-dasharray="4 5"/><path fill="${r.color}" opacity=".16" d="M0 68 L${curve} L400 68Z"/><polyline points="${curve}" stroke="${r.color}" fill="none" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
      <input id="profile" type="range" min="0" aria-label="查看沿途高程" max="${trace.length-1}" value="0"><i id="needle"></i></div>
      <h3>原装自行车 <small>单圈奖牌时间</small></h3><div class="medals">${trip.medals.map(([name,t],i)=>'<div><span style="--tone:'+['#9863bc','#da9d16','#82939c','#ad6635'][i]+'">'+name+'</span><b>'+t+'</b></div>').join('')}</div>
      <div class="code"><input id="code" aria-label="路线代码" value="${trip.code}" readonly><button id="copy">复制代码</button></div>
      <h3>沿线计时门<small>点选定位 · 里程</small></h3>
      ${gates.map((g,i)=>'<button class="row" data-pt="'+i+'"><em>'+g.num+'</em>'+g.name+'<small>'+g.d+' m</small></button>').join('')}`;
      el('ahead').onclick=()=>{reverse=0;switchTo(index);};
      el('back').onclick=()=>{reverse=1;switchTo(index);};
      const profile=el('profile');
      if(profile instanceof HTMLInputElement) {
        profile.oninput=()=>probe(profile.valueAsNumber);
        profile.onpointermove=e=>probe(Math.round((trace.length-1)*Math.max(0,Math.min(1,e.offsetX/profile.clientWidth))));
      }
      el('copy').onclick=async()=>{
        const input=el('code');
        if(!(input instanceof HTMLInputElement)) return;
        input.select();
        try {await navigator.clipboard.writeText(input.value);el('copy').textContent='已复制';}
        catch {el('copy').textContent='请手动复制';}
      };
      if(start.d!==0 || last.d!==r.distance) throw Error('Inconsistent route length');
    } else {
      const chosenSite=sites[active],bus=layer==='stop',all=list();
      details.innerHTML=`<div class="direction">YUEHAI　/　${bus?'SHUTTLE':'PLACES'}</div><h2>${bus?'荔园小巴':'地点与消费'}</h2>
      <p>${bus?'七站双向行驶。各站站距按校内线路估算，仅供游戏使用。':'在手机的「地点与消费」中选择导航，靠近标识停稳后按 E 进入。各点均可定点投递。'}</p>
      ${chosenSite?'<section class="info"><strong>'+chosenSite.name+'</strong><p>'+chosenSite.note+'</p><div>'+chosenSite.items.join('<br>')+'</div></section>':''}
      <h3>${bus?'站点':'全部地点'}<small>${all.length} 处</small></h3>
      ${all.map(p=>'<button class="row" data-pt="'+p.i+'"><em>'+(bus?'巴':p.i+1)+'</em>'+p.name+'<small>'+p.district+'</small></button>').join('')}`;
      details.scrollTop=0;
    }
    for(const b of details.querySelectorAll('button[data-pt]')) {
      b.addEventListener('click',()=>selectPoint(Number(b.getAttribute('data-pt'))));
    }
  }
  /** @param {number} n @param {string} [mode] */
  function switchTo(n,mode='route') {
    index=n;active=-1;layer=mode;
    for(const b of document.querySelectorAll('[data-route]')) {
      const selected=Number(b.getAttribute('data-route'))===n;
      b.setAttribute('aria-pressed',String(mode==='route'&&selected));
      if(selected&&globalThis.innerWidth<=900) b.scrollIntoView({inline:'nearest',block:'nearest'});
    }
    for(const b of document.querySelectorAll('[data-layer]')) b.setAttribute('aria-pressed',String(b.getAttribute('data-layer')===mode));
    const selected=el('selected');
    selected.setAttribute('d',catalog[n].path);
    el('outlined').setAttribute('d',catalog[n].path);
    selected.setAttribute('stroke',catalog[n].color);
    el('routes').setAttribute('opacity',mode==='route'?'.5':'.12');
    el('highlight').setAttribute('opacity',mode==='route'?'1':'0');
    for(const [i] of catalog.entries()) el('r'+i).setAttribute('opacity',n===i?'0':'1');
    focusRoute=mode==='route'&&n!==7;
    fill();details.scrollTop=0;fit();
  }
  for(const b of document.querySelectorAll('button[data-route]')) b.addEventListener('click',()=>switchTo(Number(b.getAttribute('data-route'))));
  for(const b of document.querySelectorAll('button[data-layer]')) b.addEventListener('click',()=>switchTo(index,b.getAttribute('data-layer')??'route'));
  el('in').onclick=()=>zoom(1.5);
  el('out').onclick=()=>zoom(1/1.5);
  el('all').onclick=()=>{focusRoute=false;fit();};
  el('fit').onclick=()=>{if(layer!=='route') switchTo(index);focusRoute=true;fit();};
  map.onwheel=e=>{
    e.preventDefault();
    const rect=map.getBoundingClientRect();
    zoom(Math.exp(-Math.sign(e.deltaY)*.21),e.clientX-rect.left,e.clientY-rect.top);
  };
  /** @type {Map<number,number[]>} */
  const fingers=new Map();
  map.onpointerdown=e=>{
    if(e.target instanceof HTMLButtonElement) return;
    map.setPointerCapture(e.pointerId);fingers.set(e.pointerId,[e.clientX,e.clientY]);
  };
  map.onpointermove=e=>{
    const was=fingers.get(e.pointerId);
    if(!was) return;
    const x=e.clientX,y=e.clientY;
    fingers.set(e.pointerId,[x,y]);
    if(fingers.size===2) {
      const other=[...fingers].find(([id])=>id!==e.pointerId)?.[1];
      if(!other) return;
      const rect=map.getBoundingClientRect();
      zoom(Math.hypot(x-other[0],y-other[1])/Math.max(1,Math.hypot(was[0]-other[0],was[1]-other[1])),
        (x+other[0])/2-rect.left,(y+other[1])/2-rect.top);
    } else {
      cx=Math.max(box.minX,Math.min(box.maxX,cx-(x-was[0])/k));
      cy=Math.max(box.minZ,Math.min(box.maxZ,cy-(y-was[1])/k));
      paint();
    }
  };
  map.onpointerup=map.onpointercancel=map.onlostpointercapture=e=>{fingers.delete(e.pointerId);};
  document.onkeydown=e=>{
    if(e.target instanceof HTMLInputElement||e.metaKey||e.altKey||e.ctrlKey)return;
    if(/^[1-8]$/.test(e.key))switchTo(Number(e.key)-1);
    else if(e.key==='+'||e.key==='=')zoom(1.4);
    else if(e.key==='-')zoom(1/1.4);
    else if(e.key==='0'||e.key==='Escape'){active=-1;focusRoute=false;fit();}
    else if(e.key.startsWith('Arrow')&&document.activeElement===map) {
      e.preventDefault();
      cx+=(e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0)*60/k;
      cy+=(e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0)*60/k;
      paint();
    }
  };
  switchTo(index);
  new ResizeObserver(fit).observe(map);
}

const page=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>粤海骑行图 · FORZERO 6.0</title>
<meta name="copyright" content="${credit}">
<style>${css}</style></head><body>
<header><strong>FOR<i>ZERO</i></strong><h1>粤海骑行图</h1><span>深圳大学　 /　 2026.06</span>
<a href="./atlas.svg" download>下载全图</a><a href="./index.html" class="play">开始骑行 ↗</a></header>
<main><nav aria-label="固定赛道"><h2>全部赛道<span>08 条</span></h2>${rail}<p>按 1–8 选线，按 0 查看全图。<br>路线与高程仅作游戏导览。</p></nav>
<article>
<div id="map" tabindex="0" aria-label="粤海地图，可拖动、缩放，按方向键平移">
<svg aria-hidden="true" id="sheet" xmlns="http://www.w3.org/2000/svg">${paper}
<g fill="none" stroke-linecap="round" stroke-linejoin="round">
<g id="routes" stroke-width="2.7">${routeLines}</g>
<g id="highlight"><path id="outlined" stroke="#fffef6" stroke-width="8" vector-effect="non-scaling-stroke"/><path id="selected" stroke-width="5" vector-effect="non-scaling-stroke"/></g>
</g></svg>
<div id="pins"></div><div id="cursor"></div><div id="caption" aria-live="polite"></div></div>
<div id="layers" class="float"><button data-layer="route">计时门</button><button data-layer="venue">地点</button><button data-layer="stop">小巴站</button></div>
<div class="north">N<svg viewBox="0 0 30 36" aria-label="北">${north}</svg></div>
<div class="zoom float"><button id="in" aria-label="放大">＋</button><button id="out" aria-label="缩小">−</button><button id="fit">赛线</button><button id="all">全图</button></div>
<div class="scale"><span id="unit"></span><i id="ruler"></i></div>
</article>
<aside id="details" aria-label="地图详情"></aside></main>
<script>(${installAtlas.toString()})(${JSON.stringify(data).replaceAll('<','\\u003c')});</script>
</body></html>`;

for(const markup of [page,poster]){
  assert(markup.includes(credit));
  assert.doesNotMatch(markup,/openstreetmap\.|\b(?:href|src)\s*=\s*["'](?!#|\.\/(?:atlas\.svg|index\.html)["'])/i);
}
await mkdir(directory,{recursive:true});
await Promise.all([writeFile(new URL('atlas.html',directory),page),writeFile(new URL('atlas.svg',directory),poster)]);
console.log('粤海骑行图',fileURLToPath(directory),routes.length,'条赛道',venues.length,'处地点',stops.length,'座车站');

if(process.argv.includes('--browser')) {
  const {open}=await import('../../lab/browser.mjs');
  const {navigate,wait,call,evaluate,resize,close,shot}=await open();
  try {
    await resize(1440,900);
    await navigate(new URL('atlas.html',directory).href,'document.querySelectorAll("#pins .pin").length>0');
    assert.doesNotMatch(await evaluate('document.body.innerText'),/OpenStreetMap|ODbL|Mapzen|地形参考/i);
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('a')].map(a=>{
      const r=a.getBoundingClientRect();
      if(!r.width||!a.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))throw Error('Blocked '+a.textContent);
      return [a.href,a.hasAttribute('download')];
    })`),[[new URL('atlas.svg',directory).href,true],[new URL('index.html',directory).href,false]]);
    await shot(fileURLToPath(new URL('atlas.png',directory)));
    for(const [i,route] of routes.entries()) {
      await call('Input.dispatchKeyEvent',{type:'keyDown',key:String(i+1),code:'Digit'+(i+1)});
      await call('Input.dispatchKeyEvent',{type:'keyUp',key:String(i+1),code:'Digit'+(i+1)});
      assert.deepEqual(await evaluate('[document.querySelector("#details h2").textContent,code.value,document.querySelectorAll("#details .row").length]'),
        [route.title,route.runs[0].code,route.runs[0].gates.length]);
      await evaluate('back.click()');
      assert.equal(await evaluate('code.value'),route.runs[1].code);
      await evaluate('ahead.click()');
    }
    await resize(390,844,true);
    await wait('innerWidth===390');
    /** @param {string} selector */
    async function touch(selector) {
      const point=await evaluate(`(()=>{
        const b=document.querySelector(${JSON.stringify(selector)});
        b.scrollIntoView({block:'nearest',inline:'nearest'});
        const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
        if(!r.width||!b.contains(document.elementFromPoint(x,y))) throw Error('Blocked '+b.outerHTML.slice(0,100));
        return {x,y};
      })()`);
      await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }
    await touch('[data-layer=venue]');
    await wait('document.querySelectorAll(".row").length===23');
    await touch('button[data-pt="10"]');
    await wait('caption.textContent.includes("荔枝")');
    await touch('[data-layer=stop]');
    await wait('document.querySelectorAll(".row").length===7');
    await touch('[data-route="0"]');
    await wait('code.value.includes("wenshan")');
    await touch('#back');
    await wait('code.value.includes("reverse")');
    await resize(844,390,true);
    await wait('innerWidth===844');
    await touch('#all');
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
    assert.deepEqual(await evaluate('issues'),[]);
    await navigate(new URL('atlas.svg',directory).href,'document.documentElement.tagName==="svg"');
    assert.equal(await evaluate('document.querySelector("parsererror,a")===null'),true);
    console.log('离线图册键盘、触屏、双向路线码和 SVG 验证通过');
  } finally {await close();}
}
