import { createStudio, quaternionMatrix, StudioMesh } from '../preview.js';
import { multiply, placement } from '../../src/core/math.js';
import { Shape } from '../../src/core/shape.js';
import { identity } from '../../src/core/math.js';
import { createRiderPoseMesh } from '../../src/render/pose-stream.js';
import { defaultRiderSkin } from '../../src/data/rider-skins.js';
import { poweredRiderPose, riderSkinBodyCache, uploadPoweredRig } from '../../src/ride/models.js';
import { collider } from './course.js';

function provingGround(course, rain) {
  const base = new Shape(), detail = new Shape(), signs = new Shape();
  const slate = rain ? '#435765' : '#676f79';
  const indicator = '#fced8a';
  const white = '#f5f0de', accent = '#da5035', blue = '#173449';
  const {elevation} = course;
  for (const strip of course.strips) {
    const c=collider(strip);
    const surface = strip.kind==='gravel'?'#b59878':strip.kind==='paint'?'#dfaf48':slate;
    base.box([c.x,c.y,0],[c.length,c.thickness,c.width],surface,0,c.angle);
    for (const side of [-1,1]) {
      for (const z of [4.3,8.9]) base.box([c.x-.228*Math.sin(c.angle),c.y+.228*Math.cos(c.angle),z*side],[c.length,.008,z===4.3?.075:.17],white,0,c.angle);
      base.box([c.x-.228*Math.sin(c.angle),c.y+.228*Math.cos(c.angle),9.35*side],[c.length,.007,.33],indicator,0,c.angle);
    }
  }
  for (let i=-4;i<=120;i++) {
    const x=i*10, y=elevation(x);
    for(const side of [-1,1]) {
      for (const [z,color] of [[10.6,accent],[165,blue]]) {
        detail.box([x,y+.035,z*side],[.36,.07,.36],blue);
        detail.tube([x,y+.07,z*side],[x,y+.6,z*side],.145,.038,color,8);
        detail.tube([x,y+.26,z*side],[x,y+.39,z*side],.11,.084,white,8);
      }
      if (i%5===0 && i>0) {
        detail.box([x,y+1.2,side*14],[.18,2.5,.18],blue);
        detail.box([x,y+2.28,side*14],[.23,.9,1.26],white);
        detail.box([x-.12,y+2.28,side*14],[.03,.55,.55],accent,0,.34);
      }
    }
    if (i%10===0 || i===2) {
      for(let k=-8;k<8;k++) base.box([x,.009+y,(k+.5)*.52],[.36,.013,.52],k%2?white:blue);
    }
  }
  if (course.wall) {
    const c = collider(course.wall);
    detail.box([c.x,c.y,0],[c.length,c.thickness,c.width],blue);
    for (let z=-3.75;z<4;z+=.75) detail.box([c.x-.286,.75,z],[.02,1.23,.38],indicator);
  }
  for (const side of [-1,1]) {
    for(let i=0;i<28;i++) {
      const x = i * 52 - 70;
      const height = 33+Math.sin(i*.78)*16+Math.cos(i*.4)*13;
      signs.ellipsoid([x,0,(264+40*Math.sin(i*.8))*side],[94,height,74],i%2?'#6f9495':'#6f9191',7,5);
      if(i%3!==0) signs.ellipsoid([x+15,0,(224+40*Math.sin(i*.8))*side],[68,height*.69,62],i%2?'#608579':'#557e76',8,5);
    }
  }
  for(let i=0;i<12;i++) {
    const x=i*93-60;
    for(const side of [-1,1]) {
      const y=elevation(x);
      signs.box([x,y+1,side*54],[.4,6,.4],blue);
      signs.box([x,y+7,side*54],[.23,8,.21],white);
      signs.box([x,y+9,side*54],[.14,4.6,1.2],side>0?accent:indicator);
      for(let j=0;j<3;j++) signs.box([x-.08,y+8.4+j*.42,side*54],[.07,.17,.89],blue);
    }
  }
  for (let i=0;i<6;i++) {
    const x = 12+i*11;
    const y = elevation(x);
    signs.box([x,y+2,-34],[10.95,5.1,9],i%2?'#d6d9ce':'#b6c5c5');
    signs.box([x,y+3.28,-29.5],[10.3,.94,.2],blue);
    signs.box([x,y+4.93,-33],[11,1,11],blue);
    signs.box([x,y+4.35,-27.5],[11,.24,1],indicator);
    for (let j=-1;j<=1;j++) signs.box([x+j*3.45,y+1.12,-29.5],[3,2.22,.12],'#61777b');
  }
  // Start gantry, timing lights and a pair of survey beacons.
  for (const side of [-1,1]) {
    const z=side*12;
    detail.box([15,2.9,z],[.77,6.2,.7],blue);
    detail.box([15,.5,z],[1.25,1,1.1],white);
    detail.box([15,.8,z],[1.27,.29,1.13],accent);
    detail.box([15,5.2,z*.95],[1.15,1.54,1.53],accent);
    detail.box([15,6.5,z],[.14,2,.14],blue);
    detail.box([15,7.52,z],[.23,.18,.23],indicator);
    for (let n=0;n<4;n++) {
      detail.box([14.477,5.33,side*(8.8-.61*n)],[.1,.86,.38],indicator);
      detail.box([14.45,5.33,side*(8.8-.61*n)],[.04,.66,.29],accent);
    }
  }
  detail.box([15,5.34,0],[1,1.35,24],blue);
  detail.box([15,4.64,0],[1.08,.09,24],indicator);
  return [base,detail,signs].map(shape=>new StudioMesh(shape));
}

/** @param {HTMLCanvasElement} canvas */
export function createView(canvas) {
  const studio=createStudio(canvas);
  const gpu={Mesh:StudioMesh};
  const rig=uploadPoweredRig(gpu,'trail');
  const skin=riderSkinBodyCache(gpu,1).prepare(defaultRiderSkin);
  const limbs=createRiderPoseMesh(gpu);
  const local=identity(), yaw=placement([0,0,0],0,-Math.PI/2);
  let ground=[], rain=false;
  function load(course,wet) {
    const next=provingGround(course,wet);
    for(const mesh of ground) mesh.dispose();
    ground=next;
    rain=wet;
  }
  new ResizeObserver(()=>studio.setSize()).observe(canvas);
  studio.setSize();
  function draw(s,h,mode) {
    const root=s.quaternion ? multiply(quaternionMatrix(s.quaternion),yaw)
      : placement([s.x,s.y,s.z],s.lean,-s.heading,s.pitch);
    if(s.quaternion) {
      root[12]=s.x-h*root[4]; root[13]=s.y+h-h*root[5]; root[14]=s.z-h*root[6];
    }
    const parts=poweredRiderPose(rig,local,{steering:s.steering,travel:0,brakePitch:0},skin,limbs);
    const items=ground.map(g=>[g,local]);
    for(let i=0;i<parts.length;i++) {
      let [mesh,model]=parts[i];
      if(mesh===rig.wheels) {
        const rear=i===parts.length-2;
        model=multiply(model,placement([0,0,0],0,0,-(rear?s.rearAngle:s.frontAngle)));
        model[13]=rear?s.rearY:s.frontY;
      }
      items.push([mesh,multiply(root,model)]);
    }
    const [distance,side,height,look]=mode===0?[4.62,.42,2.18,3.66]:mode===1?[2.68,2.48,1.22,.28]:[.62,3.27,.92,0];
    const scale=Math.max(1,.91*canvas.height/canvas.width);
    const a=Math.cos(s.heading),b=Math.sin(s.heading), lift=Math.max(0,Math.min(.65,s.pitch*distance));
    studio.paint(items,[s.x-(a*distance+b*side)*scale,s.y+height*scale+lift,s.z+(a*side-b*distance)*scale],
      [s.x+a*look,s.y+.73,s.z+b*look],{rain});
  }
  return {load,draw};
}
