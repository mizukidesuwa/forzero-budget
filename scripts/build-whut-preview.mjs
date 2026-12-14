import assert from 'node:assert/strict';
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { whut } from '../src/data/whut.js';
import { readBuildManifest } from './build-manifest.mjs';

const pkg=JSON.parse(await readFile('package.json','utf8'));
const root=resolve('dist-v2/whut-'+pkg.version),out=resolve(root,'evidence');
const {mobile}=readBuildManifest(root,pkg);
const input=resolve(root+'-checks'),archive=resolve('dist-v2/whut2-evidence');
const current=new Set(await readdir(input));
const evidencePath=f=>resolve(current.has(f)?input:archive,f);
const txt=f=>readFile(evidencePath(f),'utf8');
for(const f of ['rides.json','events.json','timetable.json','day-live.log','mobile-branches.log','budget.log','lights.json','bump-profile.png'])
  assert.ok(current.has(f),'Missing current evidence '+f);
const json=f=>txt(f+'.json').then(JSON.parse);
const reports={events:'54 件校园趣事与场景统计','mobile-open':'触屏自由选择','desktop-open':'跨周选择','desktop-arcade':'默认骑手过场','mobile-arcade':'自定义骑手过场',
  'motion-before':'通道改前','motion-after':'通道改后','motion-after-pc':'桌面逐帧扫描','motion-after-mobile':'触屏逐帧扫描',shuttle:'校车连续穿行',rides:'赛线与道路',activities:'闪送与追捕',generated:'种子与每周',opponents:'AI 与车辆',
  'browser-desktop':'桌面比赛','browser-mobile':'触屏比赛',transfer:'跨端路线',timetable:'排程与站点',
  'desktop-morning':'桌面早八','mobile-morning':'触屏早八',peak:'高峰帧时',tunnel:'隧道帧时','travel-memory':'换图内存'};
const gallery=[
  ['nanhu','南湖南院 · 博学楼','https://zs.whut.edu.cn/material/2024/images/banner-2.jpg'],
  ['canteen','智园站 · 食堂路口','https://upload.wikimedia.org/wikipedia/commons/a/a6/South_Lake_Campus_IMG_20141012_164437.jpg'],
  ['library','博学广场 · 图书馆','https://youimg1.c-ctrip.com/target/100e180000013sfj37C02.jpg'],
  ['northGate','南湖北院 · 孵化楼路口','https://www.whut.edu.cn/xiaoyuanwenhua/lgfw/index_5.shtml'],
  ['northLife','北院 · 学海公寓路','https://gis.whut.edu.cn/index.shtml'],
  ['eastLife','东院 · 林荫生活街','https://upload.wikimedia.org/wikipedia/commons/1/10/East_Campus_IMG_20140927_075416.jpg'],
  ['jianhu','鉴湖 · 主楼双塔','https://upload.wikimedia.org/wikipedia/commons/b/b2/Jianhu_Campus_IMG_20141104_125447.jpg'],
  ['west','西院 · 飞马广场','https://upload.wikimedia.org/wikipedia/commons/3/38/%E6%AD%A6%E6%B1%89%E7%90%86%E5%B7%A5%E9%A3%9E%E9%A9%AC%E5%B9%BF%E5%9C%BA.jpg'],
  ['east','东院 · 教四楼','https://commons.wikimedia.org/wiki/File:East_Campus_IMG_20141023_175332.jpg'],
  ['bole','伯乐山 · 林间碎石弯','https://www.whut.edu.cn/xiaoyuanwenhua/lgfw/index_9.shtml'],
  ['westEntry','工大路 · 西院通道','https://news.whut.edu.cn/zhxw/202509/t20250907_1348041.shtml'],
  ['mall','校外 · 维佳佰港城','https://www.wjbgc.cn/images/0loupantu/w2.jpg'],
];
const [source,ride,screen,roomLog,peak,tunnel,memory,views,day,branches,asset]=await Promise.all([
  readFile(new URL('./fixtures/whut-play.html',import.meta.url),'utf8'),json('rides'),json('browser-desktop'),txt('room-final.log'),
  json('peak'),json('tunnel'),json('travel-memory'),json('views'),txt('day-live.log'),txt('mobile-branches.log'),txt('budget.log')]);
const {runs}=ride.whut;
assert.equal(runs.length,16);
assert.ok(runs.every(r=>r.phase==='done'&&r.missed===0&&r.rescues===0));
assert.equal(ride.whut.triangles,192688);
const [events,pc,touch,base,final,lights,open,trip,show,custom]=await Promise.all(['events','motion-after-pc','motion-after-mobile',
  'motion-before','motion-after','lights','desktop-open','shuttle','desktop-arcade','mobile-arcade'].map(json));
assert.equal(events.stories.length,54);
assert.equal(events.bumpSummary.sites,25);
assert.equal(events.bumpSummary.passes,400);
assert.ok(events.messages.chats===7&&events.messages.distinct>=3&&events.messages.quiet);
const messageChecks=await Promise.all(['desktop','mobile'].map(async platform=>{
  const [chat,parcel,days,moving]=await Promise.all(['chat','parcel','open','moving'].map(k=>readFile(resolve(input,platform+'-'+k+'.log'),'utf8')));
  assert.ok(moving.includes('all four stations, lunch and onboard changes passed on '+platform));
  const [normal,fast]=JSON.parse(await readFile(resolve(input,platform+'-bump.json'),'utf8'));
  assert.ok(normal.air===0&&normal.ground&&fast.air>0&&fast.landings===1&&fast.ground);
  assert.ok(chat.includes('casual reply and return to free riding passed on '+platform));
  assert.ok(parcel.includes('resume unread, decline and ride away passed on '+platform));
  assert.ok(days.includes('Open day passed.'));
  const progress=await json(platform+'-open');
  assert.equal(progress.turns.at(-1).day,8);
  assert.equal(progress.diary.done.missed0,8);
  return {platform,normal,fast,results:[chat,parcel,days,moving].map(log=>log.trim().split('\n').at(-1))};
}));
assert.equal(events.parking,1524);
assert.equal(events.lots,135);
assert.equal(open.turns.at(-1).day,8);
assert.ok(trip.passages.length===2&&trip.passages.every(p=>p.lowest<-5));
assert.ok([show,custom].every(r=>r.frames>=190&&r.reloaded&&r.cancelled&&r.skip));
assert.notEqual(show.skin,custom.skin);
assert.ok([pc,touch].every(r=>r.length===24&&r.every(x=>x.glError===0&&x.scan.length>260)));
assert.ok(final.length===2&&final.every((r,i)=>r.scan.length===base[i].scan.length&&r.noise<base[i].noise));
assert.ok(lights.dorm[1]<lights.dorm[0]*.45);
for(const sample of [lights.road,lights.hall])assert.ok(Math.abs(sample[0]-sample[1])<3);
assert.match(day,/day two passed/);
assert.match(branches,/race replacement passed/);
assert.match(roomLog,/four accelerated driven laps and room settlement/);
const room={
  route:JSON.parse(roomLog.match(/Four clients rebuilt (.+)/)[1]),
  connections:roomLog.match(/PASS: real HTTP room.+/)[0],
  traffic:roomLog.match(/PASS: matching rush traffic.+/)[0],
  laps:[...roomLog.matchAll(/Driven lap: (.+)/g)].map(match=>JSON.parse(match[1])),
};
assert.equal(room.laps.length,4);
assert.ok(room.laps.every(r=>r.phase==='done'&&r.gates===8&&!r.rejoined));
assert.equal(room.route.mapRevision,'whut-1');
const workshop=screen.whut.controlsReport;
const cards=gallery.map(([file,title,ref])=>`<figure><a class="frame" href="evidence/whut-${file}.png"><img alt="${title}" src="evidence/whut-${file}.png"></a><figcaption><strong>${title}</strong><a href="evidence/old-whut-${file}.png">改前</a><a href="${ref}">实景 ↗</a></figcaption></figure>`).join('\n');
const sec=ms=>(ms/1000).toFixed(3);
const races=runs.filter(r=>r.code.includes('.forward.')).map(r=>{
  const id=r.code.split('.')[3],laps=r.code.split('.')[5];
  const name=id==='bole'?'伯乐山起伏':whut.routes.find(route=>route.id===id).name;
  const reverse=runs.find(b=>b.code===r.code.replace('.forward.','.reverse.'));
  assert.equal(r.gates,reverse.gates);
  return `<tr><td>${name}${laps==='1'?'':' × '+laps}</td><td>${r.length.toFixed(1)}</td><td>${r.gates}</td><td>${sec(r.timeMs)}</td><td>${sec(reverse.timeMs)}</td></tr>`;
}).join('\n');
for(const report of [peak,tunnel]){
  const [previous,desktop,phone]=report.results;
  assert.equal(previous.version,'baseline');
  assert.equal(desktop.profile,'desktop');
  assert.equal(phone.profile,'phone-emulation');
  assert.ok(report.results.every(x=>x.samples===360&&x.weather==='rain'&&x.graphicsQuality==='standard'&&x.traffic==='rush'));
}
const perf='Chrome 158 · RTX 5070 Ti Laptop · 雨天高峰，第三人称，标准画质，快速分辨率，FXAA。各取 360 个骑行帧间隔。'+
  [peak,tunnel].map(({results:[previous,pc,touch]},i)=>(i?'通道 924 米处':'出发后 44 米处')+'，旧版桌面 '+previous.fps.toFixed(1)+' FPS，P95 '+previous.p95Ms.toFixed(1)+' ms，新版桌面 '+pc.fps.toFixed(1)+' FPS，P95 '+pc.p95Ms.toFixed(1)+
  ' ms。手机视口模拟 '+touch.fps.toFixed(1)+' FPS，P95 '+touch.p95Ms.toFixed(1)+' ms。').join('');
const fields={cards,races,brightness:'宿舍窗户 '+lights.dorm.join(' → ')+'，公共路面 '+lights.road.join(' → ')+'，智苑食堂 '+lights.hall.join(' → '),
  frames:[...pc,...touch].reduce((n,r)=>n+r.scan.length,0),custom:sec(workshop.workshopRide.time),code:workshop.workshop,
  room:room.laps.map(r=>sec(r.elapsed)).join('、'),perf,
  memory:memory.filter(r=>r.id==='whut').map(r=>(r.usedSize/1048576).toFixed(2)).join('、'),
  reports:Object.entries(reports).map(([f,label])=>'<a href="evidence/'+f+'.json">'+label+'</a>').join('')+
    '<a href="evidence/acceptance.json">验收摘要和校验值</a>'};
const html=source.replaceAll('forzero-budget-mobile.html',mobile.file).replace(/\{\{(\w+)\}\}/g,(_,key)=>{assert.ok(fields[key]);return fields[key];});
await mkdir(out,{recursive:true});
const files=new Set([...html.matchAll(/(?:href|src)="evidence\/([^"]+)"/g)].map(m=>m[1]));
for(const pic of views.whut.pictures)files.add(pic.file);
const hashes={};
const inputs=['desktop/index.html','desktop/style.css','desktop/game.js',mobile.file];
await Promise.all(inputs.map(async file=>{
  hashes[file]=createHash('sha256').update(await readFile(resolve(root,file))).digest('hex');
}));
const upload=JSON.parse(asset.split(/\r?\n/).find(row=>row.startsWith('{"campus":"whut"')));
const summary={version:pkg.version,hashes,upload,bumps:events.bumpSummary,
  references:[...files].filter(f=>!current.has(f)&&!['WHUT.md','acceptance.json'].includes(f)),events:events.stories.length,messages:events.messages,messageChecks,
  parking:events.parking,open,show,custom,trip,frames:fields.frames,
  directedStoryTraffic:events.flows,physicalPhone:false,customSkin:custom.skin,
  wallProbes:final.map((run,i)=>({tag:run.tag,frames:run.scan.length,before:base[i].noise,after:run.noise})),
  tests:'指定视区高频反差比例仅作定位辅助，非所有像素的时间稳定性证明。通道对照按给定速度逐帧推进机位，校车另录游戏实际乘坐。',renderer:peak.results[0].renderer,route:workshop.workshop,
  workshop:workshop.workshopRide,day:day.trim().split('\n').at(-1),branches:branches.trim().split('\n').at(-1),
  room,lights:{before:'22:59',after:'23:00',place:'智园南路与智园站，两个固定机位'},
  brightness:'Screenspace Y = 0.2126 R + 0.7152 G + 0.0722 B (8-bit channels, rectangular crops with exclusive right/bottom). See lights.json.',
  method:'Chrome，手机为触屏仿真。首程两端均未跳过，后续长段固定步进输入。迟到用隔离档模拟等待。来信抽查在隔离档固定随机种子。闲聊使用实时输入，邀约路线使用固定步进。'};
await Promise.all([...files].map(async f=>{
  assert.match(f,/^[a-zA-Z0-9-]+\.(?:json|png|md|mp4)$/);
  const dest=resolve(out,f);
  if(f==='WHUT.md') {
    const survey=await readFile('src/world/maps/campus-plan/WHUT.md','utf8');
    return writeFile(dest,survey.replace(/\[whut\.js\]\([^)]+\)/,'`src/data/whut.js`')
      .replace(/\[工程索引\]\([^)]+\)/,'源码仓库的 FORZERO-WORK-GUIDE.md'));
  }
  if(f==='room.json'||f==='acceptance.json')return writeFile(dest,JSON.stringify(f==='room.json'?room:summary,null,2));
  return copyFile(f.startsWith('old-')?resolve(archive,'original',f.slice(4)):evidencePath(f),dest);
}));
await writeFile(resolve(root,'PLAY.html'),html);
console.log(files.size,'verified evidence files linked from or indexed by PLAY.html');
