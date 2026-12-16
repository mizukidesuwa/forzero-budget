// @ts-check
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { arrival, engineering, survey } from '../../src/data/bloomsbury.js';
import { wilkinsIds } from '../../src/data/bloomsbury-wilkins.js';
import { courseFrame } from '../../src/world/geometry.js';
import { makeRides } from '../../src/world/maps/bloomsbury-layout.js';

/** @typedef {{p:number[],distance:number}} Sample
 * @typedef {{name:string,length:number,path:{rows:Sample[]},gates:(Sample & {number:string})[]}} Ride */

const ink='#142e41', paper='#fffdf6', teal='#006b70', rust='#c34720';
const origin=570, scale=2.4;

/** @param {number[][]} points */
function line(points) {
  return 'M'+points.map(([x,z])=>x.toFixed(1)+','+z.toFixed(1)).join(' ');
}

/** A north-up crop of the survey. Draw inner courtyards as holes. */
function streets() {
  /** @param {number[][]} points */
  const visible=points=>points.some(([x,z])=>Math.abs(x)<280 && Math.abs(z)<280);
  const parks=survey.parks.filter(visible).map(ring=>line(ring)+'Z').join('');
  const roads=survey.lines.filter(road=>visible(road[3])).map(([,kind,half,points])=>
    `<path d="${line(points)}" stroke="${kind==='path'?'#faf8f0':'#fffefa'}" stroke-width="${half*2}"/>`).join('');
  const blocks=survey.blocks.filter(block=>visible(block.points)).map(({id,walls})=>{
    const fill=engineering.ids.has(id)?'#f3b392':wilkinsIds.has(id)?'#a8c3c4':'#d8d5ca';
    return `<path d="${walls.map(ring=>line(ring)+'Z').join('')}" fill="${fill}"/>`;
  }).join('');
  const trees=survey.trees.filter(point=>visible([point])).map(([x,z])=>`<circle cx="${x}" cy="${z}" r="2.7"/>`).join('');
  return `<rect width="1140" height="1140" fill="#eeece2"/>
    <g transform="translate(${origin} ${origin}) scale(${scale})">
      <path fill="#bad5b2" d="${parks}"/>
      <g fill="none">${roads}</g>
      <g fill-rule="evenodd" stroke="#c3c3b9" stroke-width=".4">${blocks}</g>
      <g fill="#87b596" opacity=".68">${trees}</g>
    </g>`;
}

/** Offset the orange ink to the west on Gower Street and south on
 * Torrington Place so neither course hides the other. Fade at the forks.
 * @param {boolean} mews @param {Sample} sample */
function plot(mews,{p:[x,,z],distance}) {
  let dx=0,dz=0;
  if(mews) {
    const gower=Math.max(0,Math.min(1,(99-distance)/16));
    const torrington=Math.max(0,Math.min(1,(distance-444)/14,(528-distance)/14));
    dx=-17*gower+10*torrington;
    dz=14*gower+16*torrington;
  }
  return [origin+x*scale+dx,origin+z*scale+dz];
}

/** @param {Ride} ride @param {boolean} mews */
function course(ride,mews) {
  const color=mews?rust:teal;
  const d=line(ride.path.rows.map(row=>plot(mews,row)));
  const arrows=(mews?[34,148,255,309,392,441,604]:[66,161,313,418,572,680,791,894]).map(distance=>{
    const {p,f}=courseFrame(ride.path,distance);
    const [x,y]=plot(mews,{p,distance});
    return `<path transform="translate(${x} ${y}) rotate(${Math.atan2(f[2],f[0])*180/Math.PI})" d="M-4 -4L2 0L-4 4" stroke="white" stroke-width="3.3"/>`;
  }).join('');
  const gates=ride.gates.map((gate,i)=>{
    const [x,y]=plot(mews,gate);
    const end=i===ride.gates.length-1;
    const r=i && !end?15:20;
    const face=mews?`<rect x="-${r}" y="-${r}" width="${r*2}" height="${r*2}" rx="6"/>`:`<circle r="${r}"/>`;
    // Lead A's fourth label clear of the turn onto Malet Place.
    const offset=!mews && i===4;
    return `<g transform="translate(${x} ${y})">
      ${offset?`<path d="M0 0L49 35" stroke="white" stroke-width="7"/><path d="M0 0L49 35" stroke="${teal}" stroke-width="2.5"/>
      <circle r="5" fill="white" stroke="${teal}" stroke-width="3"/>`:''}
      <g transform="translate(${offset?'49 35':'0 0'})">
      <g stroke="white" stroke-width="10">${face}</g>
      <g stroke="${color}" stroke-width="4" fill="${r===15?paper:color}">${face}</g>
      ${end?'<path fill="white" d="M-12 -12h8v8h-8zm16 0h8v8h-8zm-8 8h8v8h-8zm-8 8h8v8h-8zm16 0h8v8h-8z"/>':
    `<text y="${i?6:10}" font-size="${i?17:29}" fill="${i?color:'white'}">${i?gate.number:mews?'B':'A'}</text>`}
    </g></g>`;
  }).join('');
  return {stroke:`<path d="${d}" stroke="white" stroke-width="19"/><path d="${d}" stroke="${color}" stroke-width="13"/>${arrows}`,gates};
}

/** @param {number} x @param {number} y @param {string} title @param {string} english
 * @param {string} [color] @param {string} [anchor] */
function label(x,y,title,english,color=ink,anchor='start') {
  return `<g transform="translate(${x} ${y})" text-anchor="${anchor}">
    <text font-size="23" font-weight="700" fill="${color}">${title}</text>
    <text y="24" font-size="18" font-weight="600">${english}</text>
  </g>`;
}

function mapKey() {
  const x=origin+arrival.x*scale,y=origin+arrival.z*scale;
  return `<g fill="${ink}">
    <rect x="32" y="30" width="218" height="81" fill="${paper}" rx="4"/>
    <path d="M68 43L53 84L68 76L83 84Z"/>
    <text x="68" y="101" text-anchor="middle" font-weight="700" font-size="16">N</text>
    <text x="166" y="65" text-anchor="middle" font-size="20" font-weight="700">50 m</text>
    <path d="M106 74V84h${50*scale}V74" fill="none" stroke="${ink}" stroke-width="3"/>
    <g transform="translate(${x} ${y})">
      <path d="M0 0L52 -34H83" stroke="${paper}" stroke-width="7" fill="none"/>
      <path d="M0 0L52 -34H83" stroke="${ink}" stroke-width="2.5" fill="none"/>
      <path d="M0 0Q-19 -19 -19 -29a19 19 0 1 1 38 0Q19 -19 0 0Z" stroke="${paper}" stroke-width="3"/>
      <circle cy="-29" r="6" fill="white"/>
    </g>
    <g transform="translate(492 292)" stroke="${paper}" stroke-width="2">
      <path d="M-26 0V-7a26 26 0 0 1 52 0V0Z M-5 -33v-10h10v10Z"/>
      <path d="M-52 0L0 -17L52 0V5H-52Z"/>
      <path d="M-48 23H48M-53 30H53" fill="none" stroke="${ink}" stroke-width="4"/>
      <path d="${Array.from({length:10},(_,i)=>'M'+(i*10-45)+' 7v12').join('')}" stroke="${ink}" stroke-width="5"/>
    </g>
    <g stroke="${paper}" stroke-width="6" style="paint-order:stroke">
      ${label(524,84,'A 起点 · Start','Gower Place',teal)}
      ${label(655,178,'A 终点 · Finish','Gordon Street',teal)}
      ${label(250,315,'高尔街北口','Gower Street')}
      ${label(260,511,'UCL 主门','Main Gate',ink,'end')}
      ${label(443,730,'达尔文楼','Darwin Building',ink,'end')}
      ${label(811,958,'托灵顿街','Torrington Place')}
      ${label(947,762,'宾街','Byng Place')}
      ${label(906,547,'戈登广场','Gordon Square')}
      ${label(766,352,'学生中心','Student Centre')}
      ${label(165,408,'B 起点 · Start','Gower Street',rust,'end')}
      ${label(253,577,'大学街','University Street',ink,'end')}
      ${label(204,781,'亨特利街','Huntley Street',ink,'end')}
      ${label(390,927,'后巷','Chenies Mews',ink,'end')}
      ${label(735,781,'工程学院正门','UCL Engineering',rust)}
      ${label(640,620,'B 终点 · Finish','Malet Place',rust)}
      ${label(435,437,'主庭院 · 自由骑行','UCL Main Quad')}
      ${label(492,354,'威尔金斯主楼','Wilkins Building',ink,'middle')}
    </g>
  </g>`;
}

/** Rotate the actual street and course geometry so the rider comes in from
 * the left, with the Malet Place frontage on the left after the turn.
 * @param {Ride} ride */
function entranceDetail(ride) {
  const {x,z,yaw,gateV,posts,returns}=engineering,c=Math.cos(yaw),s=Math.sin(yaw);
  const zoom=8.4;
  /** @param {number[]} point */
  const local=([a,b])=>[310+zoom*((a-x)*c-(b-z)*s),740+zoom*((a-x)*s+(b-z)*c)];
  /** @param {Sample} sample */
  const project=({p:[a,,b]})=>local([a,b]);
  const course=ride.path.rows.filter(row=>row.distance>=ride.gates[4].distance).map(project);
  const gate=ride.gates[5],[gx,gy]=project(gate);
  const iron=posts.map((post,i)=>`<path d="M${returns[i]*zoom} 0H${post*zoom}v-22"/>
    <circle cx="${post*zoom}" r="4" fill="${ink}"/>`).join('');
  const blocks=survey.blocks.filter(block=>block.points.some(([a,b])=>Math.hypot(a-x,b-z)<48))
    .map(({id,walls})=>`<path d="${walls.map(ring=>line(ring.map(local))+'Z').join('')}"
      fill="${id===engineering.front?'#ffc29e':engineering.ids.has(id)?'#e7d7c6':'#d7d8cf'}"/>`).join('');
  const roads=survey.lines.filter(([,kind,,points,name])=>
    (name==='Malet Place'||name==='Torrington Place'&&kind!=='path')&&
    points.some(([a,b])=>Math.hypot(a-x,b-z)<48)).map(([,,half,points])=>
    `<path d="${line(points.map(local))}" stroke-width="${zoom*2*half}"/>`).join('');
  return `<defs><clipPath id="corner"><rect x="44" y="574" width="452" height="364" rx="6"/></clipPath></defs>
  <g clip-path="url(#corner)" fill="${ink}">
    <rect x="44" y="574" width="452" height="364" fill="#f1ede2"/>
    <g fill="none" stroke="#fffefa">${roads}</g>
    <g stroke="#b7b7af" stroke-width="1.6" fill-rule="evenodd">${blocks}</g>
    <g fill="none" stroke="${rust}" stroke-width="13">
      <path d="${line(course)}"/>
      <path d="M132 877l6 5 -6 5 M261 880l6 5 -6 5 M341 662l5 -6 5 6" stroke="white" stroke-width="3.3"/>
    </g>
    <g transform="translate(310 ${740+gateV*zoom})" fill="none" stroke="${ink}" stroke-width="4">${iron}</g>
    <g transform="translate(${gx} ${gy})">
      <rect x="-15" y="-15" width="30" height="30" rx="6" fill="${paper}" stroke="${rust}" stroke-width="4"/>
      <text y="6" font-size="17" text-anchor="middle" fill="${rust}" font-weight="bold">${gate.number}</text>
    </g>
    <path d="M263 740H310" stroke="${ink}" stroke-width="2.5"/>
    <circle cx="310" cy="740" r="9" stroke="white" stroke-width="3"/>
    <g font-weight="bold" style="paint-order:stroke" stroke="#f1ede2" stroke-width="5">
      ${label(396,787,'铁门','Iron gate')}
      ${label(66,610,'直行至终点','Malet Place finish',rust)}
      ${label(66,826,'托灵顿街','Torrington Place')}
    </g>
    <g font-weight="bold">
      <text x="66" y="724" font-size="23">工程学院正门</text>
      <text x="66" y="751" font-size="20">UCL Engineering</text>
      <text x="66" y="774" font-size="18">Main Entrance</text>
    </g>
  </g>`;
}

/** @param {Ride} ride @param {boolean} mews */
function summary(ride,mews) {
  const color=mews?'#ff9467':'#68dfce';
  return `<g transform="translate(44 ${mews?402:260})">
    ${mews?`<rect y="-28" width="48" height="48" rx="8" fill="${color}"/>`:`<circle cx="24" cy="-4" r="24" fill="${color}"/>`}
    <text x="24" y="6" fill="${ink}" font-weight="700" font-size="29" text-anchor="middle">${mews?'B':'A'}</text>
    <text x="66" y="6" font-size="29" font-weight="700">${ride.name}</text>
    <text x="452" y="6" text-anchor="end" font-size="26" fill="${color}" font-weight="700">${Math.round(ride.length)} m</text>
    <text y="51" font-size="21" fill="#dfebeb">${mews?'在大学街右转，经亨特利街进入后巷。':'在托灵顿街左转，沿戈登广场西侧向北骑。'}</text>
    <text y="80" font-size="18" fill="#c4d7de">${mews?'Take University Street to Chenies Mews via Huntley St.':'Turn left onto Torrington Place for Gordon Square.'}</text>
  </g>`;
}

/** Write a standalone, offline SVG of both forward courses.
 * @param {string | URL} file Destination in an existing folder. */
export async function writeGuide(file) {
  const [quad,mews]=makeRides();
  const a=course(quad,false),b=course(mews,true);
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1680" height="1200" viewBox="0 0 1680 1200"
    font-family="Arial, Microsoft YaHei, PingFang SC, sans-serif" stroke-linecap="round" stroke-linejoin="round">
    <title>伦敦 UCL · Bloomsbury 试骑导览</title>
    <metadata>© OpenStreetMap contributors · ODbL 1.0</metadata>
    <desc>A 线从 Gower Place 出发，沿校园外围骑到戈登街。B 线从高尔街出发，经后巷和托灵顿街左转进 Malet Place，经过左侧的工程学院正门后直行至终点。</desc>
    ${streets()}
    <g fill="none">${a.stroke}${b.stroke}</g>
    <g text-anchor="middle" font-weight="bold">${a.gates}${b.gates}</g>
    ${mapKey()}
    <rect width="1140" y="1140" height="60" fill="${paper}"/>
    <g fill="${ink}" font-size="17">
      <text x="570" y="1177" text-anchor="middle">数字为计时门，方格旗为终点　·　Checkpoints and finish flag</text>
    </g>
    <g transform="translate(1140 0)" fill="${paper}">
      <rect width="540" height="1200" fill="${ink}"/>
      <text x="44" y="55" fill="#94d8d1" font-weight="700" letter-spacing="2.5" font-size="19">FORZERO　 /　 LONDON</text>
      <text x="40" y="135" font-size="73" font-family="Georgia,serif" font-weight="700">Bloomsbury</text>
      <text x="44" y="187" font-size="29" font-weight="bold">伦敦 UCL 试骑导览</text>
      <text x="496" y="186" text-anchor="end" font-size="19" fill="#c4d7de">Ride guide</text>
      <path d="M44 208H496M44 509H496M44 1110H496" stroke="#547081"/>
      ${summary(quad,false)}${summary(mews,true)}
      <text x="44" y="551" font-size="25" font-weight="700">B 线 · 工程学院路口</text>
      <text x="496" y="550" font-size="18" text-anchor="end" fill="#ffac80">Malet Place turn</text>
      ${entranceDetail(mews)}
      <g font-size="21">
        <text x="44" y="978">从托灵顿街左转，过铁门后左侧就是正门。</text>
        <text x="44" y="1009">经过 05 号计时门，沿 Malet Place 直行至终点。</text>
      </g>
      <g font-size="18" fill="#c4d7de">
        <text x="44" y="1047">Turn left onto Malet Place. The main entrance is on</text>
        <text x="44" y="1074">your left past the iron gate. Ride straight to the finish.</text>
      </g>
      <text x="44" y="1159" font-size="20" font-weight="bold">仅供游戏内试骑</text>
      <text x="496" y="1159" font-size="18" fill="#c4d7de" text-anchor="end">For in-game use only</text>
    </g>
  </svg>`;
  assert.doesNotMatch(svg,/<a\b|openstreetmap\.|\b(?:href|src)\s*=|<text\b[^>]*>[^<]*OpenStreetMap/i);
  await writeFile(file,svg);
}
