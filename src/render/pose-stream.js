import { Shape } from '../core/shape.js';
import { UP, TAU, add, cross, length, normalize, placement, scale, subtract, transform } from '../core/math.js';
import { movingParts, movingPoweredSkinArms } from '../ride/models.js';

const circles = new Map();
function circle(sides) {
  if (!circles.has(sides)) circles.set(sides, Array.from({ length: sides+1 }, (_,i) =>
    [Math.cos(TAU*i/sides), Math.sin(TAU*i/sides)]));
  return circles.get(sides);
}

// The first pose supplies colors, UVs and topology. Later poses write the same vertex order.
class PoseStream extends Shape {
  constructor(count) {
    super();
    this.data = new Float32Array(count*6);
    this.cursor = 0;
    this.ellipsoids = new Map();
  }
  vertex(p,n) {
    const i=this.cursor;
    this.data[i]=p[0]; this.data[i+1]=p[1]; this.data[i+2]=p[2];
    this.data[i+3]=n[0]; this.data[i+4]=n[1]; this.data[i+5]=n[2];
    this.cursor=i+6;
  }
  triangle(a,b,c,color,n=UP) { this.vertex(a,n); this.vertex(b,n); this.vertex(c,n); }
  quad(a,b,c,d,color,n=UP) { this.triangle(a,b,c,color,n); this.vertex(d,n); }
  ellipsoid(p,radii,color,lon=10,lat=6,roll=0,yaw=0) {
    const key=[...radii,lon,lat].join(',');
    let template=this.ellipsoids.get(key);
    if (!template) {
      template=[];
      for (let j=0;j<=lat;j++) {
        const y=Math.cos(Math.PI*j/lat), r=Math.sin(Math.PI*j/lat);
        for (const [c,s] of circle(lon)) {
          const n=[c*r,y,s*r];
          template.push([n.map((v,i)=>v*radii[i]),normalize(n.map((v,i)=>v/radii[i]))]);
        }
      }
      this.ellipsoids.set(key,template);
    }
    const m=placement(p,0,yaw,roll);
    for (const [point,normal] of template) this.vertex(transform(m,point),transform(m,normal,0));
  }
  tube(a,b,r1,r2,color,sides=9,capped=true) {
    const delta=subtract(b,a), axis=normalize(delta);
    const u=normalize(cross(axis,Math.abs(axis[1])>.85?[0,0,1]:UP)), v=cross(axis,u);
    const taper=(r1-r2)/Math.max(length(delta),.001), bottom=[],top=[];
    for (const [c,s] of circle(sides)) {
      const n=add(scale(u,c),scale(v,s)), normal=normalize(add(n,scale(axis,taper)));
      const lower=add(a,scale(n,r1)), upper=add(b,scale(n,r2));
      this.vertex(lower,normal); this.vertex(upper,normal);
      if (capped) {bottom.push(lower);top.push(upper);}
    }
    if (capped) {
      const down=scale(axis,-1);
      for(let i=1;i<=sides;i++) {
        this.triangle(a,bottom[i],bottom[i-1],color,down);
        this.triangle(b,top[i-1],top[i],color,axis);
      }
    }
  }
}

export function createRiderPoseMesh(gpu) {
  const mesh = new gpu.Mesh(new Shape(),0,null,true);
  let lastRig, lastSkin, stream, bodyPose, previousTurn, previousPhase, previousTuck, previousStand, previousBrake, previousRoll;
  function update(rig,skin,turn,phase,tuck,stand,brake,roll,emit) {
    const reset=lastRig!==rig || lastSkin!==skin || !stream;
    if (!reset && turn===previousTurn && phase===previousPhase && tuck===previousTuck &&
        stand===previousStand && brake===previousBrake && roll===previousRoll) return bodyPose;
    if (reset) {
      const pose=emit(new Shape());
      mesh.update(pose.shape,true);
      stream=new PoseStream(pose.shape.vertices.length/11);
      bodyPose=pose.bodyPose;
    } else {
      stream.cursor=0;
      bodyPose=emit(stream).bodyPose;
      if (stream.cursor!==stream.data.length) throw Error('Rider pose topology changed');
      mesh.updatePositions(stream.data);
    }
    lastRig=rig;lastSkin=skin;previousTurn=turn;previousPhase=phase;
    previousTuck=tuck;previousStand=stand;previousBrake=brake;previousRoll=roll;
    return bodyPose;
  }
  return {
    mesh,
    bicycle(rig,skin,turn,steer,distance,options={}) {
      return update(rig,skin,turn,options.pedalPhase??distance,options.tuck,options.stand,options.brakePitch,options.bodyRoll,
        shape=>movingParts(distance,steer,rig.grip,{...options,skin},shape));
    },
    arms(rig,skin,turn) {
      update(rig,skin,turn,null,null,null,null,null,shape=>({ shape:movingPoweredSkinArms(skin,rig,turn,shape) }));
    },
  };
}
