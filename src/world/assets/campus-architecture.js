// @ts-check
import { TAU, UP, tint } from '../../core/math.js';
import { frontageMaterial, teachingWing, lakesidePlanting } from '../../data/map-assets.js';
import { emitFrontageCourse } from './frontage-course.js';

/** @typedef {Pick<import('../../core/shape.js').Shape, 'vertex'|'indices'|'box'|'quad'|'triangle'>} CampusMesh */
/** @typedef {{width:number, point:(u:number,y:number,v:number)=>number[], normal:number[]}} Face */

/**
 * One analytic pane grid, with real projecting heads to shade the windows below.
 * The blades share both ends with the building's corner piers or parapet.
 * @param {{face:Face,base:number,top:number,bays:number,floors:number,family:number,
 *   color:string,trim:string,projection:number,inset?:number}} spec
 * @param {{masonry:CampusMesh}} sinks
 */
export function emitShadedCourse({face,base,top,bays,floors,family,color,trim,projection,inset=0},{masonry}) {
  const right=face.width/2-inset, left=-right;
  if (right<=0 || top<=base || floors<1 || bays<1) return;
  emitFrontageCourse({face,left,right,base,top,bays,floors,family,color,offset:.028},{masonry});
  const pitch=(top-base)/floors, p=face.point, shade=tint(trim,.78);
  for(let i=1;i<=floors;i++) {
    const topY=base+i*pitch, lowY=topY-Math.min(.14,.055*pitch);
    const a=p(left,lowY,projection), b=p(right,lowY,projection);
    const c=p(right,topY,projection), d=p(left,topY,projection);
    masonry.quad(a,b,c,d,trim,face.normal);
    masonry.quad(d,c,p(right,topY,0),p(left,topY,0),trim,UP);
    masonry.quad(p(left,lowY,0),p(right,lowY,0),b,a,shade,[0,-1,0]);
  }
}

/**
 * Shenzhen teaching wing with a recessed arcade, fins, sunshades and roof lanterns.
 * @param {{x:number,z:number,w:number,depth:number,floors:number,palette:string[]}} spec
 * @param {{masonry:CampusMesh, faceAt:(side:number)=>Face}} sinks
 */
export function emitTeachingWing({x,z,w,depth,floors,palette},{masonry,faceAt}) {
  const [plaster,trim,dark,roof]=palette;
  const {ground,storey,bay,overhang}=teachingWing;
  const h=ground+floors*storey, bays=Math.floor(w/bay), front=z+depth/2;
  masonry.box([x,.16,z+.7],[w+1.6,.32,depth+2.9],'#b6b295');
  masonry.box([x,.34,z+.4],[w+.83,.23,depth+1.8],trim);
  masonry.box([x,1.38,z-.28],[w-.2,2.34,depth-.80],dark);
  masonry.box([x,(ground+h)/2,z],[w,h-ground,depth],plaster);
  masonry.box([x,ground,z+.18],[w+.38,.28,depth+.89],trim);
  // The recessed pane plane sits just ahead of the ground-floor core.
  emitFrontageCourse({face:faceAt(0),left:-w/2+.12,right:w/2-.12,base:.42,top:ground-.12,
    bays,floors:1,family:frontageMaterial.shop,color:dark,offset:-.62},{masonry});
  for(let i=0;i<=bays;i++) {
    const px=x-w/2+.12+(w-.24)*i/bays;
    masonry.box([px,1.37,front-.02],[.35,2.18,.50],trim);
    masonry.box([px,.37,front],[.45,.29,.61],tint(trim,.8));
    if(i%2===0 || i===bays) masonry.box([px,(h+ground)/2,front+.15],[.15,h-ground,.38],trim);
  }
  for(let side=0;side<4;side++) {
    const face=faceAt(side);
    emitShadedCourse({face,base:ground+.11,top:h,bays:Math.floor(face.width/bay),floors,
      family:frontageMaterial.classroom,color:plaster,trim,projection:side%2?.17:overhang},{masonry});
  }
  masonry.box([x,h+.12,z],[w+.78,.28,depth+.86],trim);
  masonry.box([x,h+.37,z],[w+.45,.27,depth+.36],roof);
  masonry.box([x,h+.54,z],[w+.73,.10,depth+.57],tint(roof,1.12));
  masonry.box([x,h+.74,z],[w-1.67,.35,depth-1.34],tint(plaster,.94));
  for(let i=0;i<Math.floor(w/8);i++) {
    const sx=x-w/2+3.6+i*7.3;
    masonry.box([sx,h+1.02,z-1.6],[2.15,.56,2.75],'#a6aaa0');
    masonry.box([sx,h+1.37,z-1.6],[2.34,.15,2.91],tint(roof,1.09));
  }
}

/**
 * Fixed clumps around sheltered reed beds. Pads are inside the water outline.
 * @param {{bank:(angle:number,inset:number)=>number[],angle:number,index:number}} spec
 * @param {{scenery:CampusMesh}} sinks
 */
export function emitLakeGarden({bank,angle,index},{scenery}) {
  const {pads,petals}=lakesidePlanting;
  for(let i=0;i<7;i++) {
    const [x,y,z]=bank(angle+.034*(i-3),.64+((i*5+index)%7)*.21);
    const radius=.16+.04*((index+i)%4), h=y+.019+.006*(i%3);
    /** @param {number} k */
    const leaf=k=>[x+radius*Math.cos(k*.81+i),h+.017,z+radius*Math.sin(k*.81+i)];
    for(let k=0;k<7;k++) scenery.triangle([x,h,z],leaf(k+1),leaf(k),pads[(index+i)%3],UP);
    if(i!==2 && i!==5) continue;
    /** @param {number} k */
    const tip=k=>[x+.105*Math.cos(k*TAU/6),h+(k%2?.165:.09),z+.105*Math.sin(k*TAU/6)];
    for(let k=0;k<6;k++) scenery.triangle([x,h+.035,z],tip(k+1),tip(k),petals[k%2],UP);
  }
}

/**
 * Bougainvillea baskets hang outside the straight span. Leave the stair turns clear.
 * @param {import('./cycle-footbridge.js').CycleFootbridge} bridge
 * @param {{scenery:CampusMesh}} sinks
 */
export function emitBridgePlanters({point,half,w,yaw,top},{scenery}) {
  const {bridge,foliage}=lakesidePlanting;
  const count=Math.floor((half-w)/2.4);
  for(const side of [-1,1]) for(let i=-count;i<count;i++) {
    const u=(i+.5)*2.4, v=side*(w+.165);
    scenery.box(point(u,top+.42,v),[2.26,.29,.36],'#425f52',yaw);
    for(let j=0;j<5;j++) {
      const a=u+(j-2)*.428, h=top+.60+.036*((i+j+count)%3);
      scenery.box(point(a,h,v),[.46,.21,.42],foliage[j%2],yaw);
      if((i+j+count)%4===0) continue;
      scenery.box(point(a,h+.03,v+side*.16),[.34,.21,.20],bridge[(i+j+count)%3],yaw+.18);
      if(j%2) scenery.box(point(a,h-.17,v+side*.21),[.18,.25,.13],bridge[j%3],yaw);
    }
  }
}
