import { ROAD_Y, UP } from '../../../core/math.js';
import { campusGeometry as style } from '../../../data/campus-survey.js';
import { emitWaterBasin } from '../../assets/index.js';
import { campusFootprint, emitTerrain, masonry, road, water } from '../../geometry.js';
import { landscape, markings } from './grounds.js';
import { squares, plantAvenues } from './avenues.js';
import { buildLandmark } from './landmarks.js';
import { createPavingSurface } from '../../ground-paving.js';

function elevatedRoad({nodes,half},{survey,deckAt}) {
  const [[a,z],[b]]=nodes.map(key=>survey.nodes[key]);
  const at=(x,side)=>[x,deckAt(x,z),z+side*half];
  const steps=Math.ceil((b-a)/3);
  for (let i=1;i<=steps;i++) {
    const l=a+(b-a)*(i-1)/steps, r=a+(b-a)*i/steps;
    road.quad(at(l,-1),at(l,1),at(r,1),at(r,-1),style.asphalt);
    for (const side of [-1,1]) {
      const p=at(l,side),q=at(r,side);
      masonry.quad(p,q,[r,q[1]-.58,q[2]],[l,p[1]-.58,p[2]],'#acb0ac');
    }
  }
}

function layStreets(layout) {
  const pave=createPavingSurface();
  for (const walk of [false,true]) {
    if (walk) squares(layout,pave);
    for (const line of layout.lines) {
      if (line.kind==='deck') { if (!walk) elevatedRoad(line,layout); continue; }
      if (walk && line.kind==='bridge') continue;
      const w=line.half+(walk?style.walk:0), color=walk?style.curb:line.kind==='path'?style.path:style.asphalt;
      const rows=line.path.rows;
      for (let i=1;i<rows.length;i++) {
        const [x,,z]=rows[i-1].p,[u,,v]=rows[i].p;
        const span=rows[i].distance-rows[i-1].distance;
        const nx=(z-v)*w/span,nz=(u-x)*w/span;
        pave(road,[[x+nx,z+nz],[u+nx,v+nz],[u-nx,v-nz],[x-nx,z-nz]],ROAD_Y,color);
      }
      for (const {p:[x,,z]} of rows) {
        pave(road,Array.from({length:12},(_,i)=>[x+w*Math.cos(i*Math.PI/6),z+w*Math.sin(i*Math.PI/6)]),ROAD_Y,color);
      }
    }
  }
}

/** @param {import('./layout.js').CampusLayout} layout @param {import('../../../data/maps.cjs').MapBounds} bounds */
export function buildCampusScene(layout,{minX,maxX,minZ,maxZ}) {
  const solids=[];
  emitTerrain(mesh=>mesh.quad([minX,0,minZ],[minX,0,maxZ],[maxX,0,maxZ],[maxX,0,minZ],style.grass,UP));
  layStreets(layout);
  for (const bank of layout.survey.lakes) {
    emitWaterBasin({bank,...style},{water,opening:(x,z)=>layout.paved(x,z)?1:0});
  }
  for (const lot of layout.survey.lots) {
    buildLandmark(lot,(x,z,w,d,yaw,top)=>solids.push({...campusFootprint(x,z,w,d,yaw,top),name:lot.name}));
  }
  landscape(layout,solids);
  markings(layout);
  plantAvenues(layout,solids);
  return solids;
}
