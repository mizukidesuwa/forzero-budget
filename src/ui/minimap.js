import { TAU, add, headingVector } from '../core/math.js';
import { resetChart, sizeCanvas } from '../core/canvas-size.js';
import { getLanguage, translate } from './language.js';
import { getActiveCampus, getPreferences, worldState } from '../core/state.js';
import { CampusCourier } from '../race/courier.js';
import { replayAt } from '../replay/ghost.js';
import { mapReplay } from '../replay/map-replay.js';
import { fullView,mapView,mapProjection } from './map-viewport.js';
import { mapNavigation } from '../data/map-navigation.js';
import { drawArchivedReplay } from './map-review.js';
import { along, courseFrame, offsetVertex } from '../world/geometry.js';
import {
  mountainRoads, parkBounds, parkEdgesList, parkFrames, parkPavilion, parkTower,
  pavilionWalk, shundeHighRiskShortcuts,
} from '../world/maps/shunde.js';
import { guihaiWalk, orchidIsland, orchidIslandRim } from '../world/maps/shunde/layout.js';
import { summitCenter } from '../world/maps/shunde/overlook.js';
import { createMapProjection, getCampusProvider, resolveMap } from '../world/registry.js';
import { mapDefinition } from '../data/maps.js';
import { mapVenuesFor, VENUE_CATEGORY_META } from '../data/map-venues.js';
import { campuses } from '../world/scene-builder.js';

export const mapCache = new WeakMap();

export function releaseMap(element) {
  const layout = mapCache.get(element);
  if (layout) sizeCanvas(layout.canvas, 1, 1);
  mapCache.delete(element);
  sizeCanvas(element, 1, 1);
}
let showMapComparison = true;

export function getShowMapComparison() {
  return showMapComparison;
}

export function setShowMapComparison(value) {
  showMapComparison = Boolean(value);
  return showMapComparison;
}

export function mapPath(ctx, project, points, close = false) {
  ctx.beginPath();
  points.forEach((p, index) => {
    const [x,y] = project(p);
    if (index) ctx.lineTo(x,y);
    else ctx.moveTo(x,y);
  });
  if (close) ctx.closePath();
}

export function drawCourseMap(ctx,project,compact,event) {
  const solid=event.path.rows.filter(r=>r.distance<event.length).map(r=>r.p);
  solid.push(event.gates.at(-1).p);
  mapPath(ctx,project,solid);
  ctx.strokeStyle = compact ? '#162c23b8' : '#39563c';
  ctx.lineWidth = compact ? 3.70 : 6.45;
  ctx.stroke();
  ctx.lineWidth = compact ? 1.55 : 2.98;
  if(event.stages) {
    for(const stage of event.stages) {
      const points=[along(event.path,stage.from),...event.path.rows
        .filter(row=>row.distance>stage.from&&row.distance<stage.to).map(row=>row.p),along(event.path,stage.to)];
      mapPath(ctx,project,points);
      ctx.strokeStyle=stage.color;
      ctx.stroke();
    }
  } else {
    ctx.strokeStyle = getCampusProvider(event.campus, event.mapRevision)?.courseColor ?? (compact?'#d6e697':'#edeeac');
    ctx.stroke();
  }
  if (!compact && event.shortcut) {
    ctx.save();
    mapPath(ctx, project, event.shortcut.path.rows.map(row => row.p));
    ctx.setLineDash([3.4, 2.5]);
    ctx.strokeStyle = '#8c683a';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.restore();
  }
  if (!compact) {
    for (let d = 13; d < event.length-7; d += event.stages?79:33) {
      const p = courseFrame(event.path,d);
      const [x,y] = project(p.p);
      ctx.save();
      ctx.translate(x,y);
      ctx.rotate(Math.atan2(p.f[2],p.f[0]));
      ctx.beginPath();
      ctx.moveTo(-3,-3); ctx.lineTo(2,0); ctx.lineTo(-3,3);
      ctx.strokeStyle = '#2a4e39';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }
  }
}


export function travelPin(ctx,project,campus,compact) {
  const [x,y]=project(campuses[campus].arrival), radius=compact?3.2:5.4;
  ctx.beginPath();
  ctx.arc(x,y,radius,0,TAU);
  ctx.fillStyle='#9fd9de';
  ctx.strokeStyle='#183b42';
  ctx.lineWidth=1.5;
  ctx.fill();
  ctx.stroke();
  if(!compact) {
    ctx.font='700 10px "Microsoft YaHei", sans-serif';
    ctx.textAlign='center';
    ctx.lineWidth=2.8;
    ctx.strokeStyle='#e8eee4';
    ctx.fillStyle='#18454c';
    const station = translate(campuses[campus].station);
    ctx.strokeText(station,x,y+12);
    ctx.fillText(station,x,y+12);
  }
}

export function parkChart(width,height,dpr,compact,event,focus,exploring,cityView,_text,camera=fullView,canvas=document.createElement('canvas')) {
  const ctx=resetChart(canvas,Math.floor(width*dpr),Math.floor(height*dpr));
  if (!ctx) return null;
  ctx.scale(dpr,dpr);
  const pad=compact?8:24;
  const {minX,maxX,minZ,maxZ}=focus?event.extent:parkBounds;
  const centerX=(minX+maxX)/2,centerZ=(minZ+maxZ)/2;
  const k=camera.zoom*Math.min((width-2*pad)/(maxX-minX+18),(height-2*pad)/(maxZ-minZ+18));
  const midX=width*(camera.zoom/2+camera.x),midY=height*(camera.zoom/2+camera.y);
  const project=([x,,z])=>[midX+(x-centerX)*k,midY+(z-centerZ)*k];
  const unproject=(x,y)=>[(x-midX)/k+centerX,(y-midY)/k+centerZ];
  const path=(points,closed=true)=>{ctx.beginPath();points.forEach((p,i)=>ctx[i?'lineTo':'moveTo'](...project(p)));if(closed) ctx.closePath();};
  ctx.fillStyle='#304f40';ctx.fillRect(0,0,width,height);
  path(parkEdgesList.map(e=>e.bank));ctx.fillStyle='#477e77';ctx.fill();
  const channel=parkFrames.map((f,i)=>[f,parkEdgesList[i]]).filter(([,e])=>e.crossing>0);
  path([...channel.map(([,e])=>e.bank),...channel.reverse().map(([f,e])=>offsetVertex(f,e.outerWater,0))]);ctx.fill();
  path(parkFrames.map(f=>f.p));ctx.strokeStyle='#e2d5ab';ctx.lineWidth=compact?1.7:3.4;ctx.stroke();
  path(orchidIslandRim.map(([x,z])=>[x,0,z]));ctx.fillStyle='#9aab82';ctx.fill();
  path(guihaiWalk.rows.map(r=>r.p),false);ctx.strokeStyle='#dbbf9a';ctx.lineWidth=compact?1.2:2.2;ctx.stroke();
  path(pavilionWalk.rows.map(r=>r.p),false);ctx.strokeStyle='#e2bc89';ctx.lineWidth=compact?1.2:2.2;ctx.stroke();
  for(const [lane,tone] of [[mountainRoads[0],'#e8aa6d'],[mountainRoads[1],'#92cfd0']]) {
    path(lane.path.rows.map(r=>r.p),false);ctx.strokeStyle=tone;ctx.stroke();
  }
  if(!compact) {
    ctx.save();
    ctx.setLineDash([4,4]);ctx.lineWidth=1.8;ctx.strokeStyle='#ff9a52';
    for(const cut of shundeHighRiskShortcuts) {
      path(cut.points.map(([x,z])=>[x,0,z]),false);ctx.stroke();
    }
    ctx.restore();
  }
  if(!exploring||focus) {
    path(event.path.rows.map(r=>r.p),false);ctx.strokeStyle='#fff0b0';ctx.lineWidth=compact?2:4.4;ctx.stroke();
  }
  travelPin(ctx,project,'shunde',compact);
  if(!compact) {
    ctx.font='bold 12px sans-serif';ctx.textAlign='center';ctx.fillStyle='#eafaec';
    for(const [x,z,label] of [[-104,58,'桂海芳丛'],[-28,175,'青云湖'],[153,186,'伏波桥'],[...parkTower,'青云塔'],[...parkPavilion,'湖心亭'],
      [322,150,'上山 林荫折返'],[311,-28,'下山 碎石连弯'],[summitCenter[0],summitCenter[2],'神步山观景台']]) {
      const [sx,sy]=project([x,0,z]);ctx.fillText(translate(label),sx,sy-9);
    }
  }
  if(!compact) {
    const [sx,sy]=project([orchidIsland[0],0,orchidIsland[1]]);
    ctx.fillText(translate('紫荆岛'),sx,sy+15);
  }
  return {canvas,width,height,dpr,event,focus,exploring,cityView,project,unproject};
}

export function drawReplayPins(ctx,project,race,compact) {
  if(compact||!mapReplay.run||mapReplay.run!==race.lastRun||race.phase!=='done') return false;
  const run=race.lastRun, ref=run.comparison??race.reference;
  if (ref?.samples?.length) mapPin(ctx,project,replayAt(ref,Math.min(mapReplay.time,ref.time)),false,true);
  const sample = mapReplay.frame?.positions[0]?.sample;
  if (sample) mapPin(ctx, project, { position: [sample.x, sample.y, sample.z], heading: 0 }, false);
  else if (!mapReplay.player && run.samples?.length) mapPin(ctx,project,replayAt(run,Math.min(mapReplay.time,run.time)),false);
  return true;
}

export function drawComparisonTraces(ctx, project, race, compact) {
  if (compact || !showMapComparison || !race.lastRun?.samples?.length) return;
  const drawPolyline = (samples, fromTime, toTime, color, width, dash = []) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash(dash);
    ctx.beginPath();
    let prev = null;
    for (const sample of samples) {
      if (sample[0] < fromTime - 1 || sample[0] > toTime + 1) continue;
      if (prev && Math.hypot(sample[1] - prev[1], sample[3] - prev[3]) > 15) {
        ctx.stroke();
        ctx.beginPath();
        prev = null;
      }
      const [x, y] = project([sample[1], 0, sample[3]]);
      if (!prev) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      prev = sample;
    }
    ctx.stroke();
    ctx.restore();
  };

  const ref=race.lastRun.comparison??race.reference;
  if (ref?.samples?.length) {
    drawPolyline(ref.samples, 0, ref.time + 1, 'rgba(126, 224, 232, 0.78)', 2.4, [6, 5]);
  }
  const splits = race.lastRun.splits ?? [];
  const refSplits = ref?.splits ?? [];
  let startMs = 0;
  for (let i = 0; i < splits.length; i++) {
    const endMs = splits[i];
    const dur = endMs - startMs;
    const refDur = refSplits[i] !== undefined ? refSplits[i] - (refSplits[i - 1] ?? 0) : null;
    const color = refDur === null || Math.abs(dur - refDur) < 25 ? '#f5b85b' : dur < refDur ? '#7ef089' : '#ff8c69';
    drawPolyline(race.lastRun.samples, startMs, endMs, color, 3.1);
    startMs = endMs;
  }
}

export function mapPin(ctx, project, rider, compact, ghost=false) {
  const [x,y] = project(rider.position);
  const r = compact ? 4.2 : 7.2;
  ctx.save();
  ctx.translate(x,y);
  const [aheadX,aheadY]=project(add(rider.position,headingVector(rider.heading)));
  ctx.rotate(Math.atan2(aheadY-y,aheadX-x)+Math.PI/2);
  ctx.beginPath();
  ctx.moveTo(0,-r*1.48); ctx.lineTo(r*.83,r*.83); ctx.lineTo(0,r*.41); ctx.lineTo(-r*.83,r*.83); ctx.closePath();
  ctx.fillStyle = ghost?'#91dadc':'#f2ad6a';
  ctx.strokeStyle = ghost?'#214b50':'#46372c';
  ctx.lineWidth = compact ? 1.15 : 1.8;
  ctx.fill(); ctx.stroke();
  ctx.restore();
  if (!compact && !ghost) {
    ctx.font = '700 13px "Microsoft YaHei","PingFang SC",sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#253f34';
    ctx.fillStyle = '#fff6da';
    ctx.strokeText(worldState.driverProfile.name,x+10,y+1);
    ctx.fillText(worldState.driverProfile.name,x+10,y+1);
  }
}

function drawDistrictZones(ctx,project,district,compact) {
  const radius = compact ? 6.5 : 10;
  ctx.save();
  ctx.font = `700 ${compact?9:12}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const zone of district.zones) {
    const [x,y] = project([zone.x,0,zone.z]);
    const clue = district.clueId===zone.id;
    ctx.beginPath();
    ctx.arc(x,y,radius,0,TAU);
    ctx.fillStyle = zone.kind==='exit' ? (district.triggered?'#9ce7ad':'#b9bfbb') : '#ffd780';
    ctx.strokeStyle = '#252e2b';
    ctx.lineWidth = 1.5;
    ctx.fill();
    ctx.stroke();
    if (clue) {
      ctx.beginPath();
      ctx.arc(x,y,radius+(compact?4:7),0,TAU);
      ctx.strokeStyle = '#ff934b';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    ctx.fillStyle = '#1e2b27';
    ctx.fillText(zone.id,x,y+.4);
  }
  ctx.restore();
}

const builtInCharts = new Map([['shunde', parkChart]]);

export function registerMapChart(campus, chart) {
  if (builtInCharts.has(campus)) throw new Error('Map chart already registered: ' + campus);
  builtInCharts.set(campus, chart);
}

function surveyMap(ctx,plan,project,width,height,compact,event,showCourse,zoom) {
  const px=Math.hypot(...project([1,0,0]).map((n,i)=>n-project([0,0,0])[i]));
  ctx.save();
  for(const {x,z,rx,rz} of plan.hills) {
    const [u,v]=project([x,0,z]);
    ctx.beginPath();
    ctx.ellipse(u,v,rx*px,rz*px,0,0,TAU);
    ctx.fillStyle=compact?'#3e5749':'#a5be8d';
    ctx.fill();
  }
  for(const bank of plan.stream.length?[...plan.lakes,plan.stream]:plan.lakes) {
    mapPath(ctx,project,bank.map(([x,z])=>[x,0,z]),true);
    ctx.fillStyle=compact?'#357282':'#73b8c9';
    ctx.fill();
  }
  for(const lot of plan.lots) {
    if(lot.form==='pool') continue;
    if(plan.buildingRings && !compact){
      ctx.beginPath();
      for(const ring of plan.buildingRings(lot)){
        for(let i=0;i<ring.length;i++){
          const [a,b]=project([ring[i][0],0,ring[i][1]]);
          if(i===0)ctx.moveTo(a,b);else ctx.lineTo(a,b);
        }
        ctx.closePath();
      }
      ctx.fillStyle='#c5aa8d';
      ctx.fill('evenodd');
      continue;
    }
    const sports=['track','courts','cricket','ball','stadium'].includes(lot.form);
    const [x,y]=project([lot.x,0,lot.z]);
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(-lot.yaw);
    ctx.fillStyle=compact?'#48584f':sports?'#94b784':lot.form==='clock'?'#aa4e2d':'#c5aa8d';
    ctx.fillRect(-lot.w*px/2,-lot.depth*px/2,lot.w*px,lot.depth*px);
    ctx.restore();
  }
  ctx.lineCap='round';
  ctx.lineJoin='round';
  for(const {path} of plan.trails) {
    mapPath(ctx,project,path.rows.map(r=>r.p));
    ctx.strokeStyle=compact?'#ebc694':'#956039';
    ctx.lineWidth=Math.max(compact?1.6:2.4,px*path.width*2);
    ctx.stroke();
  }
  for(const r of plan.roads) {
    mapPath(ctx,project,r.nodes.map(id=>{const [x,z]=plan.nodes[id];return [x,0,z];}));
    ctx.lineWidth=Math.max(compact ? .8 : 1.4,px*r.half*2);
    ctx.strokeStyle=compact?'#8fa49b':r.kind==='city'?'#818887':r.kind==='path'?'#f8f0d2':'#fcf9ec';
    ctx.stroke();
    if(r.kind==='deck') {
      ctx.strokeStyle='#687875';
      ctx.lineWidth=Math.max(1,ctx.lineWidth*.5);
      ctx.stroke();
    }
  }
  if(showCourse) {
    mapPath(ctx,project,event.path.rows.map(row=>row.p));
    ctx.lineWidth=compact?2.2:3.4;
    ctx.strokeStyle=compact?'#ffd97a':'#d07931';
    ctx.stroke();
  }
  if(!compact) {
    const taken=[], named=new Set();
    if(plan.venueLabelsFirst) {
      travelPin(ctx,project,event.campus,false);
      const {arrival,station}=campuses[event.campus], [x,y]=project(arrival);
      taken.push({x,y,half:10},{x,y:y+12,half:ctx.measureText(translate(station)).width/2+6});
      drawMapVenues(ctx,project,event.campus,plan,false,width,height,taken,named);
    }
    ctx.textAlign='center';
    ctx.font='600 11px "Microsoft YaHei",sans-serif';
    ctx.lineWidth=3;
    ctx.strokeStyle='#f9f5e6';
    ctx.fillStyle='#2e4740';
    const labelGap=height<320?22:17;
    const labels=plan.labels.map(([name,u,v])=>[name,...plan.point(u,v)]);
    if(zoom>=mapNavigation.detailZoom) {
      for(const line of plan.roads) {
        const mid=Math.floor(line.nodes.length/2),a=plan.nodes[line.nodes[mid-1]],b=plan.nodes[line.nodes[mid]];
        labels.push([line.name,(a[0]+b[0])/2,(a[1]+b[1])/2]);
      }
      for(const lot of plan.lots) labels.push([lot.name,lot.x,lot.z]);
    }
    for(const [label,x,z] of labels) {
      if(!label || named.has(label)) continue;
      const text=translate(label);
      const half=ctx.measureText(text).width/2+7;
      const [a,b]=project([x,0,z]), cx=Math.max(half,Math.min(width-half,a));
      if(a<0 || a>width) continue;
      for(const dy of [3,-11,17]) {
        if (b+dy<12||b+dy>height-3||taken.some(p=>Math.abs(p.y-b-dy)<labelGap&&Math.abs(p.x-cx)<half+p.half)) continue;
        taken.push({x:cx,y:b+dy,half});
        ctx.strokeText(text,cx,b+dy);
        ctx.fillText(text,cx,b+dy);
        break;
      }
    }
  }
  ctx.restore();
}

function registeredMapChart(width,height,dpr,compact,event,focus,exploring,cityView,_text,camera=fullView,canvas=document.createElement('canvas')) {
  const revision=mapDefinition(event.campus)?.mapRevision;
  const view=resolveMap(event.campus,revision);
  const ctx = resetChart(canvas, Math.max(1, Math.round(width*dpr)), Math.max(1, Math.round(height*dpr)));
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = compact ? '#293137' : '#dadfcd';
  ctx.fillRect(0, 0, width, height);
  const plan=getCampusProvider(event.campus,revision)?.getCampusPlan?.();
  const { project, unproject } = mapProjection(plan && focus && !compact
    ? createMapProjection(event.extent,0,width,height,Math.min(32,width/6,height/6))
    : view.projection(width, height, compact ? 6 : 16),camera,width,height);
  ctx.strokeStyle = compact ? '#b7c0a9' : '#556450';
  ctx.lineWidth = compact ? 2 : 4;
  ctx.lineJoin = 'round';
  if(plan) surveyMap(ctx,plan,project,width,height,compact,event,focus||!exploring,camera.zoom);
  else for (const points of view.polylines) {
    mapPath(ctx, project, points);
    ctx.stroke();
  }
  if(compact || !plan?.venueLabelsFirst) {
    travelPin(ctx, project, event.campus, compact);
    drawMapVenues(ctx, project, event.campus, plan, compact, width, height);
  }
  return { canvas, width, height, dpr, event, focus, exploring, cityView, project, unproject };
}

function drawMapVenues(ctx, project, campus, plan, compact, width, height, taken = [], named = null) {
  const isEn = getLanguage() === 'en';
  ctx.save();
  const stations = getCampusProvider(campus)?.shuttle?.stops ??
    getCampusProvider(campus)?.travelStops ??
    (campus === 'whut' && plan?.lots?.filter(lot => lot.form === 'station'));
  const venues = [...mapVenuesFor(campus)].sort((a, b) => Number(b.id === 'dila-dx') - Number(a.id === 'dila-dx'));
  if (named) {
    // Reserve every pin before placing text, including pins drawn later.
    for (const [u,v] of [...(stations || []).map(s => [s.x,s.z]), ...venues.map(v => v.entry)]) {
      const [x,y]=project([u,0,v]);
      taken.push({x,y:y+3,half:9});
    }
  }
  if (stations) {
    for (const lot of stations) {
      const [px, py] = project([lot.x, 0, lot.z]);
      const half = compact ? 3 : 5.5;
      ctx.fillStyle = '#16202b';
      ctx.strokeStyle = '#57d9b8';
      ctx.lineWidth = compact ? 1.5 : 2.2;
      ctx.fillRect(px - half, py - half, half * 2, half * 2);
      ctx.strokeRect(px - half, py - half, half * 2, half * 2);
      ctx.fillStyle = '#d8fff4';
      ctx.fillRect(px - half * 0.35, py - half * 0.35, half * 0.7, half * 0.7);
      if (!compact) {
        const label = isEn && lot.enName ? lot.enName : translate(lot.name);
        ctx.font = '700 11px "Microsoft YaHei",system-ui,sans-serif';
        ctx.textAlign = 'center';
        const hw = ctx.measureText(label).width / 2 + 5;
        const cx = Math.max(hw, Math.min(width - hw, px));
        for (const dy of (named ? [21,-15] : [15,-10])) {
          if (py + dy < 12 || py + dy > height - 4 || taken.some(p => Math.abs(p.y - py - dy) < 14 && Math.abs(p.x - cx) < hw + p.half)) continue;
          taken.push({ x: cx, y: py + dy, half: hw });
          named?.add(lot.name);
          ctx.lineWidth = 3; ctx.strokeStyle = '#16202b';
          ctx.strokeText(label, cx, py + dy);
          ctx.fillStyle = '#9ef5dd';
          ctx.fillText(label, cx, py + dy);
          break;
        }
      }
    }
  }
  for (const venue of venues) {
    const [px, py] = project([venue.entry[0], 0, venue.entry[1]]);
    const meta = VENUE_CATEGORY_META[venue.kind];
    const r = compact ? (venue.id === 'dila-dx' ? 4 : 3.1) : (venue.id === 'dila-dx' ? 8 : 6.6);
    ctx.fillStyle = '#16202b';
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = compact ? 1.8 : 2.6;
    ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(px, py, r * 0.35, 0, TAU); ctx.fill();
    if (!compact) {
      const label = venue.id === 'dila-dx' ? (isEn ? 'Dila DX' : '滴蜡DX') : (isEn ? venue.enName : venue.name);
      ctx.font = venue.id === 'dila-dx' ? 'bold 13px system-ui' : '600 11px "Microsoft YaHei",system-ui,sans-serif';
      ctx.textAlign = 'center';
      const hw = ctx.measureText(label).width / 2 + 5;
      const cx = Math.max(hw, Math.min(width - hw, px));
      for (const dy of (named ? [-14,21] : [-12,16,-24])) {
        if (py + dy < 12 || py + dy > height - 4 || taken.some(p => Math.abs(p.y - py - dy) < 14 && Math.abs(p.x - cx) < hw + p.half)) continue;
        taken.push({ x: cx, y: py + dy, half: hw });
        named?.add(venue.name);
        ctx.lineWidth = 3.5; ctx.strokeStyle = '#16202b';
        ctx.strokeText(label, cx, py + dy);
        ctx.fillStyle = meta.color;
        ctx.fillText(label, cx, py + dy);
        break;
      }
    }
  }
  ctx.restore();
}

export function renderCampusMap(element,race,compact,focused=false,overlay=null,guidance=null) {
  const width = element.clientWidth, height = element.clientHeight;
  if (!width || !height) return;
  const dpr=Math.min(2,devicePixelRatio||1),event=race.event;
  if (!compact && mapReplay.external) {
    if (mapCache.has(element)) releaseMap(element);
    drawArchivedReplay(element, width, height, dpr, mapReplay.external, mapReplay.frame);
    return;
  }
  const camera=compact?fullView:mapView(element);
  const district = overlay?.district;
  const exploring = Boolean(district) || race.phase === 'free';
  if (district) focused = false;
  const provider = getCampusProvider(getActiveCampus());
  const outside = provider?.inCampus && !provider.inCampus(race.rider.position[0],race.rider.position[2]);
  const cityView = Boolean(provider?.inCampus && (exploring&&!compact&&!focused || outside&&(exploring||!event.cityAccess)));
  let layout = mapCache.get(element);
  if (!layout || layout.width !== width || layout.height !== height || layout.dpr !== dpr || layout.event!==event ||
      layout.camera!==camera || layout.language!==getLanguage() || layout.focus!==focused || layout.exploring!==exploring || layout.cityView!==cityView || layout.campus!==getActiveCampus()) {
    const campus = getActiveCampus();
    const chart = provider?.chart ?? builtInCharts.get(campus) ?? registeredMapChart;
    layout = chart(width,height,dpr,compact,event,focused,exploring,cityView,translate,camera,layout?.canvas);
    if (!layout) {
      releaseMap(element);
      return;
    }
    layout.camera=camera;
    layout.campus=getActiveCampus();
    layout.cityView=cityView;
    layout.language=getLanguage();
    sizeCanvas(element, layout.canvas.width, layout.canvas.height);
    mapCache.set(element,layout);
  }
  const ctx = element.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(1,0,0,1,0,0);
  ctx.drawImage(layout.canvas,0,0);
  ctx.setTransform(dpr,0,0,dpr,0,0);
  if(exploring&&guidance?.length&&!worldState.onlineRoom) {
    ctx.save();
    ctx.beginPath();
    for(const point of guidance)ctx.lineTo(...layout.project(point));
    ctx.lineJoin='round';
    ctx.strokeStyle='#082c39';
    ctx.lineWidth=compact?4:7;
    ctx.stroke();
    ctx.strokeStyle='#ffd377';
    ctx.lineWidth=compact?2:4;
    ctx.stroke();
    const [x,y]=layout.project(guidance.at(-1));
    ctx.beginPath();ctx.arc(x,y,compact?3.5:7,0,TAU);ctx.fillStyle='#ffdc7b';ctx.fill();
    ctx.restore();
  }
  for(const gate of (exploring || overlay?.hideCourse) && !focused ? [] : event.gates) {
    const [x,y] = layout.project(gate.p);
    const active = race.phase !== 'free' && race.phase !== 'done' && race.nextGate === gate.index;
    const passed = race.phase !== 'free' && race.nextGate > gate.index;
    const terminal = gate.index === 0 || gate.index===event.gates.length-1;
    const r = compact ? (active ? 3.5 : 2.65) : (active ? 9 : 7);
    ctx.beginPath();
    ctx.arc(x,y,r,0,TAU);
    ctx.fillStyle = active ? '#eaf5a1' : passed ? '#6b8b58' : terminal ? '#f2d291' : '#405e49';
    ctx.strokeStyle = compact ? '#b3cbab' : '#eff2d1';
    ctx.lineWidth = active ? 1.75 : 1.3;
    ctx.fill(); ctx.stroke();
    if (!compact) {
      ctx.font = '700 9px "Microsoft YaHei","PingFang SC",sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = active || terminal ? '#294535' : '#f1f4d9';
      ctx.fillText(terminal ? translate(gate.number)[0] : String(gate.index),x,y+.2);
    }
  }
  let replay = false;
  if (district) {
    drawDistrictZones(ctx,layout.project,district,compact);
  } else {
    const shadow=getPreferences().ghost?race.ghost:null;
    drawComparisonTraces(ctx,layout.project,race,compact);
    replay=drawReplayPins(ctx,layout.project,race,compact);
    if(!replay&&shadow&&!worldState.onlineRoom&&!race.rivals?.length) mapPin(ctx,layout.project,shadow,compact,true);
    if(!replay) for(const rival of race.rivals??[]) if(rival.pose) mapPin(ctx,layout.project,rival.pose,compact,true);
    if(getPreferences().ghost&&!worldState.onlineRoom) for (const extra of race.extraGhosts) mapPin(ctx,layout.project,extra,compact,true);
    for (const rider of (worldState.hooks.onlineRiderPoses ?? (() => []))(performance.now())) mapPin(ctx,layout.project,rider,compact,true);
  }
  if(!worldState.onlineRoom&&CampusCourier.active&&CampusCourier.target&&CampusCourier.campus===getActiveCampus()&&race.phase==='free') {
    for (const [idx, order] of CampusCourier.activeOrders().entries()) {
      const primary = order.id === CampusCourier.target.id;
      const [cx,cy]=layout.project(order.p);
      ctx.beginPath();ctx.arc(cx,cy,primary?(compact?4.5:9):(compact?3.2:6.5),0,TAU);
      ctx.fillStyle=primary?'#67f2bf':'#67f2bf99';ctx.strokeStyle='#15392d';ctx.lineWidth=primary?2:1.4;ctx.fill();ctx.stroke();
      if (!compact && !primary) {
        ctx.fillStyle='#15392d';ctx.font='700 9px "Microsoft YaHei","PingFang SC",sans-serif';
        ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(idx+1),cx,cy+.3);
      }
    }
  }
  if(!compact&&overlay?.destination){
    const [x,y]=layout.project(overlay.destination);
    ctx.save();
    ctx.lineWidth=4;ctx.strokeStyle='#103438';ctx.fillStyle='#ffc751';
    ctx.beginPath();ctx.arc(x,y,10,0,TAU);ctx.fill();ctx.stroke();
    ctx.restore();
  }
  const pings = overlay?.chasePings ?? (overlay?.chasePing ? [overlay.chasePing] : []);
  for (const ping of pings) {
    const [px, py] = layout.project(ping.position);
    const ratio = Math.min(1, Math.max(0, (ping.ageMs ?? 0) / Math.max(1, ping.fadeMs ?? 5500)));
    const ringR = (compact ? 6 : 11) + ratio * (compact ? 9 : 18);
    ctx.save();
    ctx.globalAlpha = Math.max(.25, 1 - ratio * .7);
    ctx.beginPath();
    ctx.arc(px, py, ringR, 0, TAU);
    ctx.strokeStyle = ping.role === 'hunter' ? '#ff725e' : '#ff9852';
    ctx.lineWidth = compact ? 1.5 : 2.3;
    ctx.stroke();
    ctx.restore();
    mapPin(ctx, layout.project, ping, compact, true);
  }
  const rb = !compact ? overlay?.routeBuilder : null;
  if(!replay && rb?.active) mapPin(ctx,layout.project,race.rider,compact);
  if (rb?.active && rb.network?.points) {
    const next=rb.network.edges.get(rb.waypoints.at(-1))??[];
    const connected=new Set(next.map(e=>e.to));
    for(const edge of next) {
      ctx.beginPath();
      const steps=Math.ceil(edge.span/7);
      for(let i=0;i<=steps;i++) {
        const p=along(edge.path,edge.start+(edge.end-edge.start)*i/steps);
        ctx[i?'lineTo':'moveTo'](...layout.project(p));
      }
      ctx.lineWidth=3.2;ctx.strokeStyle='#13797fbb';ctx.stroke();
    }
    // In a dense overview, pick only displayed junctions. At street level
    // every node is selectable. Selected and adjacent points always survive.
    const selected=new Set(rb.waypoints);
    const occupied=new Set();
    const dense=rb.network.edges.size>mapNavigation.denseNetwork;
    layout.workshopNodes=dense&&camera.zoom<mapNavigation.junctionZoom?new Set():null;
    const detailed=camera.zoom>=mapNavigation.detailZoom;
    const grid=detailed?mapNavigation.detailGrid:mapNavigation.junctionGrid;
    for (const [id, pt] of Object.entries(rb.network.points)) {
      if (!rb.network.edges?.get(id)?.length) continue;
      const [nx, ny] = layout.project([pt[0], 0, pt[1]]);
      if(nx< -20||ny< -20||nx>width+20||ny>height+20) continue;
      const named = Boolean(rb.network.endpoints?.[id]);
      const near=connected.has(id),hover=id===rb.hover;
      if(!hover&&!near&&!selected.has(id)&&camera.zoom<mapNavigation.junctionZoom) {
        const links=rb.network.edges.get(id);
        if(!detailed&&links.length<3&&(dense||!named)) continue;
        const cell=Math.floor(ny/grid)*(Math.ceil(width/grid)+2)+Math.floor(nx/grid);
        if(occupied.has(cell)) continue;
        occupied.add(cell);
      }
      layout.workshopNodes?.add(id);
      if(hover) {
        ctx.beginPath();ctx.arc(nx,ny,14,0,TAU);ctx.strokeStyle='#103f4d';ctx.lineWidth=2.5;ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(nx,ny,near||hover?6.4:dense?3:named?4.4:camera.zoom>2?4:2.8,0,TAU);
      ctx.fillStyle = near||hover?'#6affdf':dense?'#fff8e6bd':named ? '#ffe088b8' : '#90dfbab0';
      ctx.strokeStyle = '#14261ec8';
      ctx.lineWidth = 1.2;
      ctx.fill();
      ctx.stroke();
    }
    if (rb.draft?.polyline?.length >= 2) {
      ctx.save();
      ctx.beginPath();
      rb.draft.polyline.forEach((pt, idx) => {
        const [px, py] = layout.project([pt[0], 0, pt[1]]);
        if (idx) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      });
      ctx.strokeStyle='#102c39dc';
      ctx.lineWidth=7;
      ctx.stroke();
      ctx.strokeStyle = rb.draft.valid ? '#7ef3a8' : '#f4b86a';
      ctx.lineWidth = 4.2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    }
    const preview=rb.draft?.preview;
    if(preview) {
      ctx.save();
      for(const p of preview.gates.slice(1,-1)) {
        const [x,y]=layout.project(p);
        if(x< -8||y< -8||x>width+8||y>height+8) continue;
        const r=detailed?6:4.5;
        ctx.beginPath();
        ctx.moveTo(x,y-r);ctx.lineTo(x+r,y);ctx.lineTo(x,y+r);ctx.lineTo(x-r,y);ctx.closePath();
        ctx.fillStyle='#43c2ff'; ctx.fill();
        ctx.strokeStyle='#0b3958'; ctx.lineWidth=1.6; ctx.stroke();
      }
      ctx.restore();
    }
    rb.waypoints?.forEach((id, idx) => {
      if(preview?.loop&&idx===rb.waypoints.length-1) return;
      const pt = rb.network.points[id];
      if (!pt) return;
      const [wx, wy] = layout.project([pt[0], 0, pt[1]]);
      ctx.beginPath();
      ctx.arc(wx, wy, 8, 0, TAU);
      ctx.fillStyle = idx === 0 ? '#7ef3a8' : '#ffd56f';
      ctx.strokeStyle = '#182b22';
      ctx.lineWidth = 1.6;
      ctx.fill();
      ctx.stroke();
      ctx.font = '700 10px "Microsoft YaHei","PingFang SC",sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#182b22';
      ctx.fillText(String(idx + 1), wx, wy + .3);
    });
    if(preview) {
      const [sx,sy]=layout.project(preview.gates[0]);
      const [fx,fy]=layout.project(preview.gates.at(-1));
      ctx.save();
      ctx.beginPath();ctx.arc(sx,sy,10,0,TAU);
      ctx.strokeStyle='#0f302a';ctx.lineWidth=4;ctx.stroke();
      ctx.strokeStyle='#64ffbb';ctx.lineWidth=2.3;ctx.stroke();
      // Anchor the flag at the actual finish rather than the picked junction.
      ctx.translate(fx,fy);
      if(fy<28) ctx.scale(1,-1);
      if(fx>width-19) ctx.scale(-1,1);
      ctx.fillStyle='#10202c';ctx.fillRect(-1.5,-25,3,25);ctx.fillRect(0,-25,18,14);
      for(let j=0;j<3;j++) for(let i=0;i<4;i++) {
        ctx.fillStyle=(i+j)%2?'#162631':'#fff';
        ctx.fillRect(1+i*4,-24+j*4,4,4);
      }
      ctx.restore();
    }
  }
  if(!replay && !rb?.active) mapPin(ctx,layout.project,race.rider,compact);
}

