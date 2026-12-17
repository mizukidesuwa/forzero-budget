// @ts-check
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { campusId, lakeCircuit, previewStation, revision, survey, terrainStep } from '../../src/data/yuehai.js';
import { getCampusProvider } from '../../src/world/registry.js';
import { elevation } from '../../src/world/maps/yuehai-terrain.js';

const credit='© OpenStreetMap contributors · ODbL 1.0';

/** SVG references are local drawing fragments only.
 * @param {URL} file @param {string} svg */
function writeGuide(file,svg) {
  assert(svg.includes(credit));
  assert.doesNotMatch(svg,/<a\b|openstreetmap\.|\b(?:href|src)\s*=\s*["'](?!#)/i);
  writeFileSync(file,svg);
}

/** Export the same centreline the stock bicycle just traversed.
 * @param {number[][]} route @param {number} length */
export function writeRideGuide(route,length) {
  const dir=new URL('../../dist-v2/yuehai-p6/',import.meta.url);
  mkdirSync(dir,{recursive:true});
  /** @param {number[][]} points */
  const line=points=>points.map(([x,z])=>x.toFixed(1)+','+z.toFixed(1)).join(' ');
  /** @param {number[][]} polygon */
  const path=polygon=>'M'+line(polygon)+'Z';
  /** @type {[number,number,string,string][]} */
  const stops=[
    [-332,-104,'立德门','从立德门出发，沿深大西路南下。'],
    [-61.9,33.7,'文山湖北岸','沿湖向东，到南馆西侧右转。'],
    [-129.5,200.8,'杜鹃山西麓','顺着山脚骑，接环校路向东北。'],
    [165.7,196.5,'召南桥','从桥头上坡，跨白石路进南区。'],
    [468.5,178.1,'南区餐厅','下桥向右折回，沿餐厅前的路向东。'],
    [536,161,'周南桥','过餐厅后左转上桥，回到北区。'],
    [317.2,-359.1,'元平体育馆','沿深大东路上行，向西经过汇星楼。'],
    [-205.1,-222.5,'深大西路','顺环路下坡，回到立德门。'],
  ];
  /** @type {[number,number,string][]} */
  const labels=[[-173,-96,'时光广场'],[-44,-155,'汇典楼'],[26,73,'汇智楼'],[-213,152,'文山湖'],[-459,294,'下文山湖'],
    [6,235,'杜鹃山'],[69,-356,'汇星楼'],[288,-426,'元平体育馆'],[502,-463,'北区田径场'],[286,22,'南区运动场'],
    [438,386,'致理楼'],[510,217,'南区餐厅'],[225,491,'南区'],[-180,302,'西南生活区'],[-224,-493,'西北高地'],
    [240,-115,'东区宿舍'],[178,-541,'北区'],[-443,-296,'南海大道']];
  const routePoints=line(route);
  const streets=[...survey.lines].sort((a,b)=>a[2]-b[2]).map(([,kind,half,points])=>
    '<polyline points="'+line(points)+'" stroke="'+(kind==='city'?'#b0bdbe':kind==='street'?'#fcfcf8':'#faf7eb')+'" stroke-width="'+2*half+'"/>').join('');
  const bounds=survey.blocks.map(b=>'<path d="'+b.walls.map(path).join('')+'"/>').join('');
  const pins=stops.map(([x,z],i)=>'<circle cx="'+x+'" cy="'+z+'" r="20" fill="'+(i?'#123f42':'#df6035')+'" stroke="white" stroke-width="4"/><text x="'+x+'" y="'+(z+7)+'" fill="white" font-size="21">'+(i+1)+'</text>').join('');
  const text=labels.map(([x,z,label])=>'<text x="'+x+'" y="'+z+'">'+label+'</text>').join('');
  const arrows=[[-240,57,-5],[-61,91,100],[-29,370,24],[94,287,-57],[252,268,35],[384,257,-48],[488,75,-115],[446,-230,-54],[210,-334,164],[-86,-275,160],[-257,-168,126]]
    .map(([x,y,a])=>'<path transform="translate('+x+' '+y+') rotate('+a+')" d="M-8 -6 L5 0 L-8 6" fill="none" stroke="white" stroke-width="4"/>').join('');
  const list=stops.map(([, ,title,hint],i)=>`<g transform="translate(44 ${245+i*101})">
    <circle cx="16" cy="0" r="16" fill="${i?'#bae2cd':'#ff9367'}"/>
    <text x="16" y="6" font-size="18" text-anchor="middle" fill="#122f32" font-weight="700">${i+1}</text>
    <text x="48" y="7" font-size="24" font-weight="700">${title}</text>
    <text x="48" y="40" font-size="18" fill="#d3e5df">${hint}</text>
  </g>`).join('');
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1760" height="1160" viewBox="0 0 1760 1160" font-family="Microsoft YaHei, PingFang SC, sans-serif">
  <title>深圳大学粤海校区 · 双桥试骑路线</title>
  <rect width="1760" height="1160" fill="#e4ebd9"/>
  <g transform="translate(588,580)" stroke-linejoin="round" stroke-linecap="round">
    <ellipse cx="5" cy="232" rx="105" ry="109" fill="#c0d8b0"/>
    <g fill="#cdc9bb" fill-rule="evenodd">${bounds}</g>
    <path fill="#85c1d4" fill-rule="evenodd" d="${[...survey.lakes,...survey.islands].map(path).join('')}"/>
    <g fill="none">${streets}
      <polyline points="${routePoints}" stroke="#fff" stroke-width="19"/>
      <polyline points="${routePoints}" stroke="#e85e31" stroke-width="11"/>
    </g>
    <g font-size="18" text-anchor="middle" font-weight="700" fill="#31504b" style="paint-order:stroke" stroke="#f7f7ee" stroke-width="5">
      ${text}<text transform="translate(303 211) rotate(-40)">白石路</text>
      <text transform="translate(205 329) rotate(43)">召南桥</text>
      <text transform="translate(496 -15) rotate(61)">周南桥</text>
    </g>
    <g text-anchor="middle" font-weight="bold">${arrows}${pins}</g>
  </g>
  <g fill="#173a38">
    <rect x="27" y="23" width="140" height="68" rx="9" fill="#fffdf7"/>
    <text x="97" y="52" text-anchor="middle" font-size="17" font-weight="700">100 m</text>
    <path fill="none" stroke="#173a38" stroke-width="3" d="M47 63 V73 H147 V63"/>
    <rect x="1160" y="20" width="62" height="96" rx="12" fill="#fffdf7"/>
    <text x="1191" y="48" text-anchor="middle" font-size="20" font-weight="700">北</text>
    <path d="M1191 57 L1176 102 L1191 91 L1206 102 Z"/>
    <rect x="0" y="1111" width="1260" height="49" fill="#f7f7ef"/>
    <metadata>${credit}</metadata>
    <text x="630" y="1142" text-anchor="middle" font-size="16">游戏试骑路线 · 仅供游戏内使用</text>
  </g>
  <g transform="translate(1260,0)" fill="#fffff9">
    <rect width="500" height="1160" fill="#153a39"/>
    <text x="44" y="60" font-size="19" font-weight="bold" fill="#a4d8c8" letter-spacing="2">FORZERO　6.0　/　粤海</text>
    <text x="40" y="123" font-size="45" font-weight="700">荔园双桥环线</text>
    <text x="44" y="166" font-size="21" fill="#e2f2e8">深圳大学 · 粤海校区　　${(length/1000).toFixed(2)} km</text>
    <path d="M44 198 H456 M44 1039 H456" stroke="#567573"/>
    ${list}
    <text x="44" y="1083" font-size="19" fill="#ffaf86" font-weight="bold">自由骑行　·　双向均可通行</text>
    <text x="44" y="1121" font-size="17" fill="#d3e5df">按 M 查看地图，按 V 切换视角。</text>
  </g></svg>`;
  writeGuide(new URL('loop.svg',dir),svg);
}

/** Intersect the same two terrain triangles as the riding surface with
 * horizontal planes at two-metre intervals. Map coordinates are metres.
 * @param {number[][]} corners */
function contour(corners) {
  const heights=corners.map(([x,z])=>elevation(x,z));
  const lines=[];
  // Odd levels skip the flat 14 m terrace around the upper lake.
  for(let h=1+2*Math.ceil((Math.min(...heights)-1)/2);h<Math.max(...heights);h+=2) {
    const points=[];
    for(let i=0;i<3;i++) {
      const j=(i+1)%3;
      if((heights[i]>h)===(heights[j]>h)) continue;
      const t=(h-heights[i])/(heights[j]-heights[i]);
      const [x,z]=corners[i], [a,b]=corners[j];
      points.push((x+(a-x)*t).toFixed(1)+','+(z+(b-z)*t).toFixed(1));
    }
    if(points.length===2 && points[0]!==points[1]) lines.push('M'+points.join(' '));
  }
  return lines.join('');
}

/** Render the registered forward course and its actual in-game timing
 * numbers. The station and both side trips are independent of gate order.
 * @param {number[][]} route Centreline [x,z] pairs.
 * @param {number} length Timed distance in metres. */
export function writeLakeGuide(route,length) {
  const dir=new URL('../../dist-v2/yuehai-p6/',import.meta.url);
  mkdirSync(dir,{recursive:true});
  /** @type {{p:number[],name:string,number:string,distance:number}[]} */
  const gates=getCampusProvider(campusId,revision)?.getCourses()
    .find(/** @param {{id:string}} c */ c=>c.id===lakeCircuit.id)?.gates;
  if(!gates?.length) throw Error('Register the Yuehai course before writing the lake guide');
  const tips=[
    '从南馆东侧起步，沿校道向西骑。','过南馆正门，在馆西路口左转。','沿山脚南下，顺着校道向右过弯。',
    '湖在右，山在左，沿校道过弯。','绕过西麓，在山脚岔路右转。','沿餐厅南侧向西，到路口右转。',
    '沿下文山湖东岸向北骑。','穿过两湖之间，向北再折向东南。','沿上湖北岸向东，保持在主路上。',
    '在馆西路口前冲过终点。',
  ];
  const ink='#163f3c',orange='#da5025',paper='#fffdf5',wood='#90602b',blue='#116782';
  const sx=988,sz=173,scale=1.78;
  /** @param {number[][]} points */
  const d=points=>'M'+points.map(([x,z])=>x.toFixed(1)+','+z.toFixed(1)).join(' ');
  /** @param {number[][]} ring */
  const polygon=ring=>d(ring)+'Z';
  /** @param {number[][]} points */
  const visible=points=>points.some(([x,z])=>x>=-580&&x<=190&&z>=-120&&z<=445);
  const roads=survey.lines.filter(l=>visible(l[3])).sort((a,b)=>a[2]-b[2]);
  const paths=roads.map(([,kind,half,points])=>
    `<path d="${d(points)}" stroke="${kind==='city'?'#b0bfb4':kind==='path'?'#fff9e6':paper}" stroke-width="${half*2}"/>`).join('');
  const walks=roads.filter(([id])=>[256680438,256680440,256680456].includes(id));
  const deck=walks.map(l=>d(l[3])).join('');
  const hillPath=walks.find(([id])=>id===256680440)?.[3];
  const lakePath=roads.find(([id])=>id===231781965)?.[3];
  if(!lakePath || !hillPath) throw Error('Missing upper lake or hill path');
  const [ax,az]=hillPath[hillPath.length-1], [bx,bz]=lakePath[1];
  const water=[...survey.lakes,...survey.islands].filter(visible).map(polygon).join('');
  const lots=survey.blocks.filter(b=>visible(b.points)).map(b=>
    `<path d="${b.walls.map(polygon).join('')}" fill="${b.id===237484981?'#699e9a':'#c9cabd'}"/>`).join('');
  const slope=[];
  for(let x=-562.5;x<175;x+=terrainStep) for(let z=-100;z<425;z+=terrainStep) {
    const a=[x,z],b=[x,z+terrainStep],c=[x+terrainStep,z+terrainStep],e=[x+terrainStep,z];
    slope.push(contour([a,b,c]),contour([a,c,e]));
  }
  const routePath=d(route);
  let metres=0, next=0;
  const arrows=[], at=[74,146,242,355,484,615,704,812,937,1022,1148,1207];
  for(let i=1;i<route.length;i++) {
    const [x,z]=route[i-1], dx=route[i][0]-x, dz=route[i][1]-z;
    const segment=Math.hypot(dx,dz);
    if(!segment) continue;
    while(at[next]<=metres+segment) {
      const t=(at[next++]-metres)/segment;
      arrows.push(`<path transform="translate(${x+t*dx} ${z+t*dz}) rotate(${Math.atan2(dz,dx)*180/Math.PI})" d="M-4 -2.6L1.5 0 -4 2.6Z"/>`);
    }
    metres+=segment;
  }
  /** @param {number} i */
  const badge=i=>i===0?'起':i===gates.length-1?'终':gates[i].number;
  const pins=gates.map(({p:[x,,z],name},i)=>`<g transform="translate(${x} ${z})">
    <title>${name}</title><circle r="12" fill="${i===0?orange:ink}" stroke="${paper}" stroke-width="1.9"/>
    <text y="4" fill="white" font-size="11.2">${badge(i)}</text></g>`).join('');
  const list=gates.map(({name,distance},i)=>`<g transform="translate(47 ${284+85*i})">
    <circle r="19" fill="${i===0?'#ff9964':i===gates.length-1?paper:'#a6decb'}"/>
    <text y="6.3" fill="${ink}" text-anchor="middle" font-size="18" font-weight="700">${badge(i)}</text>
    <text x="39" y="8" font-weight="700" font-size="24">${name}</text>
    <text x="435" y="7" font-size="19" text-anchor="end" fill="#bce2d5">${Math.round(distance).toLocaleString('en-US')} m</text>
    <text x="39" y="40" font-size="19" fill="#d8e9e2">${tips[i]}</text></g>`).join('');
  /** @type {[number,number,string][]} */
  const labels=[[-315,-66,'↑ 立德门'],[-162,-70,'↑ 时光广场'],[18,74,'汇智楼'],[-195,264,'文山湖餐厅'],
    [-227,143,'上文山湖'],[-471,305,'下文山湖'],[47,204,'杜鹃山'],[-301,369,'西南宿舍区'],
    [102,-24,'汇智楼东'],[-124,18,'湖畔终点']];
  const names=labels.map(([x,z,title])=>`<text x="${x}" y="${z}">${title}</text>`).join('');
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1800 1210" preserveAspectRatio="xMidYMin meet"
    font-family="Microsoft YaHei, PingFang SC, Noto Sans CJK SC, sans-serif" fill="${ink}">
    <title>深圳大学粤海校区 · ${lakeCircuit.name}正向试骑图</title><desc>${lakeCircuit.description}</desc>
    <defs>
      <clipPath id="map"><rect width="1278" height="924"/></clipPath>
      <path id="race" d="${routePath}"/>
      <linearGradient id="lake" x2=".18" y2="1">
        <stop stop-color="#a5d6d1"/><stop offset="1" stop-color="#68b1bd"/>
      </linearGradient>
      <linearGradient id="ground" x2="1" y2=".5">
        <stop stop-color="#e7ebde"/><stop offset=".65" stop-color="#dfebd5"/><stop offset="1" stop-color="#c9dfc5"/>
      </linearGradient>
    </defs>
    <rect width="1800" height="1210" fill="${paper}"/>
    <g clip-path="url(#map)">
      <rect width="1278" height="924" fill="url(#ground)"/>
      <g transform="translate(${sx} ${sz}) scale(${scale})" stroke-linejoin="round" stroke-linecap="round" text-anchor="middle" font-weight="700">
        <path d="${slope.join('')}" stroke="#84a48b" opacity=".43" stroke-width=".55" fill="none"/>
        <g fill-rule="evenodd" stroke="#b1bcac" stroke-width=".58">${lots}</g>
        <path d="${water}" fill-rule="evenodd" fill="url(#lake)" stroke="#6aa8ad" stroke-width="1.25"/>
        <g fill="none">${paths}
          <path d="${deck}" stroke="${wood}" stroke-width="3.1" stroke-linecap="butt" stroke-dasharray="4 1.5"/>
          <path d="${d(lakePath)}" stroke="${blue}" stroke-width="2.1" stroke-dasharray="1 3.6"/>
          <use href="#race" stroke="${paper}" stroke-width="11.7"/>
          <use href="#race" stroke="${orange}" stroke-width="7.7"/>
        </g>
        <g fill="${paper}">${arrows.join('')}</g>
        <g font-size="12.8" stroke="${paper}" stroke-width="3.2" style="paint-order:stroke">${names}
          <text x="45" y="-43">图书馆南馆站</text>
        </g>
        <path d="M45 -36L${previewStation.x} ${previewStation.z}" stroke="${ink}" stroke-width="1.25"/>
        <rect x="${previewStation.x-5}" y="${previewStation.z-5}" width="10" height="10" rx="1.8" fill="${ink}" stroke="${paper}" stroke-width="1.8"/>
        <g fill="${paper}" font-size="12.5">
          <circle cx="${ax}" cy="${az}" r="9.5" fill="${wood}" stroke="${paper}" stroke-width="1.8"/><text x="${ax}" y="${az+4.5}">A</text>
          <circle cx="${bx}" cy="${bz}" r="9.5" fill="${blue}" stroke="${paper}" stroke-width="1.8"/><text x="${bx}" y="${bz+4.5}">B</text>
        </g>
        ${pins}
      </g>
      <g transform="translate(28 28)">
        <rect width="320" height="58" rx="9" fill="${paper}"/>
        <path d="M17 38L30 17H48L35 38Z M43 38L56 17H65L52 38Z" fill="${orange}"/>
        <text x="82" y="37" font-weight="700" font-size="21" letter-spacing="2">FORZERO 6.0</text>
        <text x="260" y="37" font-weight="700" font-size="21" fill="${orange}">粤海</text>
      </g>
      <g transform="translate(1221 63)">
        <circle r="40" fill="${paper}"/><text y="-9" font-size="17" font-weight="700" text-anchor="middle">北</text>
        <path d="M0 -3L-12 27 0 21 12 27Z"/>
      </g>
      <g transform="translate(28 840)">
        <rect width="218" height="62" fill="${paper}" rx="9"/>
        <text x="20" y="26" font-size="16">0</text><text x="198" y="26" font-size="16" text-anchor="end">100 m</text>
        <path d="M20 37h178v7H20Z"/><path d="M109 37h89v7h-89Z" fill="#8aaba2"/>
      </g>
    </g>
    <g font-size="21" font-weight="700" transform="translate(42 972)">
      <path d="M0 -7h50" stroke="${orange}" stroke-width="10" stroke-linecap="round"/><path d="M20 -11L32 -7 20 -3Z" fill="white"/>
      <text x="66">正向赛线</text>
      <circle cx="224" cy="-7" r="15"/><text x="224" y="-1.5" fill="${paper}" text-anchor="middle" font-size="15">01</text>
      <text x="251">计时门</text>
      <rect x="376" y="-17" width="20" height="20" rx="4"/><text x="410">自由骑行出发点</text>
      <path d="M617 -7h54" stroke="${wood}" stroke-width="6" stroke-dasharray="9 4"/><text x="687">木步道</text>
      <path d="M814 -7h54" stroke="${blue}" stroke-width="5" stroke-dasharray="2 8" stroke-linecap="round"/><text x="885">上湖步道</text>
      <path d="M1040 -7h54" stroke="#84a48b" stroke-width="2"/><text x="1108">等高线</text>
    </g>
    <path d="M42 1006H1236M42 1140H1236" stroke="#bdcfc1"/>
    <g font-size="19">
      <circle cx="60" cy="1050" r="19" fill="${wood}"/><text x="60" y="1057" text-anchor="middle" fill="white" font-weight="700">A</text>
      <text x="94" y="1058" font-size="25" font-weight="700">杜鹃山木步道入口</text>
      <text x="42" y="1103">自由骑行时，从 02 门往南，过弯后向左进林，沿木板路骑。</text>
      <circle cx="679" cy="1050" r="19" fill="${blue}"/><text x="679" y="1057" text-anchor="middle" fill="white" font-weight="700">B</text>
      <text x="713" y="1058" font-size="25" font-weight="700">上湖平台入口</text>
      <text x="660" y="1103">沿上湖北侧步道向东，穿过两池之间的弯道，右转到平台。</text>
    </g>
    <g font-size="15.5" fill="#496861">
      <metadata>${credit}</metadata>
      <text x="639" y="1181" text-anchor="middle">等高距 2 米　·　仅供游戏使用</text>
    </g>
    <g transform="translate(1278 0)" fill="${paper}">
      <rect width="522" height="1210" fill="${ink}"/>
      <text x="39" y="57" font-size="21" fill="#ade0cc" letter-spacing="2">深圳大学　/　粤海校区</text>
      <text x="36" y="136" font-size="61" font-weight="700">${lakeCircuit.name}</text>
      <text x="41" y="198" font-size="28" font-weight="700" fill="#ffad78">${(length/1000).toFixed(2)} km　·　${gates.length} 门</text>
      <text x="482" y="198" text-anchor="end" font-size="21">正向试骑</text>
      <path d="M40 234H482M40 1128H482" stroke="#658c7d"/>
      <path d="M47 284V1049" stroke="#779e8f" stroke-width="2.4"/>
      ${list}
      <text x="41" y="1178" font-size="19" fill="#ade0cc">里程从起点累计，A、B 两处可在自由骑行时探访。</text>
    </g>
  </svg>`;
  writeGuide(new URL('lake-guide.svg',dir),svg);
}
