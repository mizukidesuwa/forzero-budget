import { TAU, ROAD_Y, range } from '../../../core/math.js';
import { campusGeometry as style } from '../../../data/campus-survey.js';
import { emitCampusArcade, emitCycleShelter, emitMountainTree, emitStreetTreeBed, emitParkBench, emitStreetLamp } from '../../assets/index.js';
import {
  addLampSite, campusFootprint, closeToBlock, courseFrame, deciduous, foliage, indexFootprint, offsetVertex,
  palm, pavement, scenery, streetCell, treeSites,
} from '../../geometry.js';

function court(pave,{x,z,rx,rz,form}) {
  const fill=(points,tone)=>pave(pavement,points,ROAD_Y-.006,tone);
  if(form==='ring') {
    const point=(angle,r)=>[x+Math.cos(angle)*rx*r,z+Math.sin(angle)*rz*r];
    for(let i=0;i<48;i++) {
      const a=i*TAU/48,b=(i+1)*TAU/48;
      for(const [u,v,tone] of [[0,.32,'#c2b698'],[.32,.38,'#ece2c9'],[.38,.82,'#caa97d'],[.82,.86,'#ece2c9'],[.86,1,'#b79d7b']]) {
        const color=i%6===0?style.pathTrim:tone;
        fill(u?[point(a,u),point(b,u),point(b,v),point(a,v)]:[[x,z],point(b,v),point(a,v)],color);
      }
    }
  } else {
    const edge=(a,b,paint)=>fill([[a,z-rz],[b,z-rz],[b,z+rz],[a,z+rz]],paint);
    const count=Math.ceil(rx/5);
    for(let i=0;i<count;i++) {
      const l=x-rx+2*rx*i/count,r=x-rx+2*rx*(i+1)/count;
      edge(l,r-.47,i%2?'#cbbda5':'#c4bba6');
      edge(r-.47,r,style.pathTrim);
    }
  }
}

export function squares(layout,pave) {
  for (const item of layout.survey.courts) court(pave,item);
}

function seats({survey},put) {
  for(const {x,z,rx,rz,form} of survey.courts) {
    if(form!=='ring') continue;
    for(let i=0;i<16;i++) {
      const t=TAU*(i+.5)/16;
      const u=x+Math.cos(t)*rx*.94, v=z+Math.sin(t)*rz*.94;
      if(!put.clear(u,v,2)) continue;
      emitParkBench({x:u,z:v,yaw:-t-Math.PI/2},{scenery});
    }
  }
}

export function plantAvenues(layout,solids) {
  const {survey,wet,paved,deckAt}=layout;
  const south=Boolean(survey.nodes.cs);
  const index=new Map();
  function indexSolid(f) { indexFootprint(index,f,f,4); }
  for(const f of solids) indexSolid(f);
  function put(x,z,w,d,yaw,top) {
    const entry=campusFootprint(x,z,w,d,yaw,top);
    solids.push(entry);
    indexSolid(entry);
  }
  const clear=(x,z,d)=>!wet(x,z) && !layout.gravel(x,z,d) && !paved(x,z,d) && deckAt(x,z)===null &&
    !index.get(streetCell(x,z))?.some(f=>closeToBlock(x,z,f,d));
  if (!south) {
    for(const s of [-1,1]) for(const i of [-1,0,1]) {
      const [x,z]=survey.point(768+i*12/survey.scale,916+s*28);
      emitCampusArcade({x,z,collides:true},{scenery,footprint:put});
    }
  }
  for(const lot of survey.lots) if(survey.cycleParking.has(lot.name)) {
    const x=lot.x+lot.w*.2,z=lot.z+lot.depth/2+4;
    emitCycleShelter({x,z,yaw:lot.yaw,collides:true},{scenery,footprint:put});
  }
  seats(layout,{clear});
  // Preserve the long southern view of the belfry and the staircase axes.
  function openView(x,z) {
    const u=x/survey.scale+survey.u0, v=z/survey.scale+survey.v0;
    if(south) return (u>698 && u<716 && v>537 && v<583) || (Math.abs(u-753)<11 && v>569 && v<623) || (u>632 && u<679 && v>424 && v<449);
    return (v>1442 && v<1480 && Math.abs(u-464)<9) || layout.plaza(x,z) || (v>949 && v<1040 && Math.abs(u-(576+(v-907)*.235))<15) ||
      (Math.abs(v-914)<14 && u>614 && u<812);
  }
  for(const line of layout.lines) {
    if(line.kind==='deck'||line.kind==='bridge') continue;
    const {path}=line;
    const featured=south ? ['知行大道','工学一号馆前场','工学馆东路','环校南路','挑战路'].includes(line.name)
      : ['天健大道','厚德大道','湖滨路','培英路','毓秀路','核心教学区'].includes(line.name);
    const pitch=style.treePitch*(featured ? .73:line.kind==='path'?1.5:1.13);
    const count=Math.floor(path.length/pitch);
    for(let i=0;i<count;i++) {
      const frame=courseFrame(path,(i+.5)*path.length/count);
      for(const side of [-1,1]) {
        const off=path.width+style.walk+1.35;
        const [x,,z]=offsetVertex(frame,side*off,0);
        if(!clear(x,z,2.6) || openView(x,z)) continue;
        if(featured && south && layout.plaza(x,z)) {
          emitStreetTreeBed({x,z,yaw:-Math.atan2(frame.f[2],frame.f[0]),includeTree:false},{scenery,footprint:put});
        }
        const size=range(1.55,2.25);
        if(featured && south && i%5===0) palm(x,z,size);
        else if(featured && i%9===0) deciduous(x,z,size,i%3);
        else {
          const habitat=line.name.includes('湖')?'bank':'grove';
          // Interleave low-detail crowns along long boulevards, keeping every trunk.
          const roadside=featured ? i%style.groveDetailInterval!==2 : i%8===0;
          emitMountainTree({x,y:0,z,height:size*4.18,roadside,habitat},{scenery,foliage});
          treeSites.push({x,z,r:size*1.93,color:i%3});
        }
        indexSolid(campusFootprint(x,z,.5,.5));
      }
    }
    const lamps=Math.floor(path.length/(featured?style.lampPitch*.65:style.lampPitch));
    for(let i=0;i<lamps;i++) {
      const frame=courseFrame(path,(i+.5)*path.length/lamps);
      const side=i%2?1:-1;
      const [x,,z]=offsetVertex(frame,side*(path.width+style.walk+.4),0);
      if(!clear(x,z,1.25) || openView(x,z)) continue;
      emitStreetLamp({x,z,direction:frame.side.map(n=>-side*n)},{scenery,lamp:addLampSite});
      put(x,z,.21,.21,0,3.55);
    }
  }
}
