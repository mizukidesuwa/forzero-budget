// @ts-check
import { Shape, beveledBoxFaces } from '../core/shape.js';
import { ORIGIN, UP, TAU, normalize, placement } from '../core/math.js';
import { createTrailTubes } from '../ride/everyday-rider-mesh.js';
import { movingParts, movingPoweredSkinArms } from '../ride/models.js';

/** @typedef {number[]} Vec
 * @typedef {string|number[]} Color
 * @typedef {Readonly<import('../ride/rider-skin.js').SkinSpec>|null|undefined} Skin
 * @typedef {number|null|undefined} Channel */
/** @type {Map<number,number[][]>} */
const circles = new Map();
/** @param {number} sides */
function circle(sides) {
  let ring=circles.get(sides);
  if (!ring) circles.set(sides, ring=Array.from({ length: sides+1 }, (_,i) =>
    [Math.cos(TAU*i/sides), Math.sin(TAU*i/sides)]));
  return ring;
}

// The first pose supplies colors, UVs and topology. Later poses write the same vertex order.
class PoseStream extends Shape {
  /** @param {number} count */
  constructor(count) {
    super();
    this.data = new Float32Array(count*6);
    this.cursor = 0;
    this.part = 0;
    /** @type {Float64Array[]} */
    this.templates = [];
    this.matrix = new Float32Array(16);
    this.trailTubes = createTrailTubes(true);
    this.axis = [0,0,0];
    this.down = [0,0,0];
  }
  reset() {
    this.cursor = 0;
    this.part = 0;
    this.trailTubes.reset();
  }
  /** @param {Vec} p @param {Vec} n */
  vertex(p,n) {
    const i=this.cursor;
    this.data[i]=p[0]; this.data[i+1]=p[1]; this.data[i+2]=p[2];
    this.data[i+3]=n[0]; this.data[i+4]=n[1]; this.data[i+5]=n[2];
    this.cursor=i+6;
    return i/6;
  }
  /** @param {Vec} a @param {Vec} b @param {Vec} c @param {Color} color */
  triangle(a,b,c,color,n=UP) { this.vertex(a,n); this.vertex(b,n); this.vertex(c,n); }
  /** @param {Vec} a @param {Vec} b @param {Vec} c @param {Vec} d @param {Color} color */
  quad(a,b,c,d,color,n=UP) { this.triangle(a,b,c,color,n); this.vertex(d,n); }
  // Skin and rig identity are fixed for the lifetime of a stream. The
  // rigid parts repeat in mesh order, including duplicate accessories.
  /** @param {Vec} center @param {Vec} dimensions @param {Color} color */
  box(center,dimensions,color,yaw=0,roll=0) {
    let local=this.templates[this.part];
    if (!local) {
      const box=new Shape();
      box.box(ORIGIN,dimensions,color);
      local=new Float64Array(box.vertices.length/11*6);
      for (let i=0,j=0;i<box.vertices.length;i+=11) {
        for(let k=0;k<6;k++) local[j++]=box.vertices[i+k];
      }
      this.templates[this.part]=local;
    }
    this.rigid(local,center,yaw,roll);
  }
  /** @param {Vec} center @param {Vec} dimensions @param {Color} color @param {number} bevelFraction */
  beveledBox(center,dimensions,color,bevelFraction,yaw=0,roll=0) {
    let local=this.templates[this.part];
    if (!local) {
      /** @type {number[]} */
      const values=[];
      beveledBoxFaces(dimensions,bevelFraction,(face,normal) => {
        for (const point of face) values.push(...point,...normal);
      });
      this.templates[this.part]=local=new Float64Array(values);
    }
    this.rigid(local,center,yaw,roll);
  }
  /** @param {Float64Array} local @param {Vec} center @param {number} yaw @param {number} roll */
  rigid(local,center,yaw,roll) {
    this.part++;
    const m=placement(center,0,yaw,roll,this.matrix), out=this.data;
    let i=this.cursor;
    for (let k=0;k<local.length;k+=6) {
      const x=local[k], y=local[k+1], z=local[k+2];
      const u=local[k+3], v=local[k+4], w=local[k+5];
      out[i++]=m[0]*x+m[4]*y+m[8]*z+m[12];
      out[i++]=m[1]*x+m[5]*y+m[9]*z+m[13];
      out[i++]=m[2]*x+m[6]*y+m[10]*z+m[14];
      // Match transform(m,normal,0) including the sign of zero.
      out[i++]=m[0]*u+m[4]*v+m[8]*w+m[12]*0;
      out[i++]=m[1]*u+m[5]*v+m[9]*w+m[13]*0;
      out[i++]=m[2]*u+m[6]*v+m[10]*w+m[14]*0;
    }
    this.cursor=i;
  }
  /** @param {Vec} p @param {Vec} radii @param {Color} color */
  ellipsoid(p,radii,color,lon=10,lat=6,roll=0,yaw=0) {
    let local=this.templates[this.part];
    if (!local) {
      const values=[];
      for (let j=0;j<=lat;j++) {
        const y=Math.cos(Math.PI*j/lat), r=Math.sin(Math.PI*j/lat);
        for (const [c,s] of circle(lon)) {
          const n=[c*r,y,s*r];
          values.push(...n.map((v,i)=>v*radii[i]),...normalize(n.map((v,i)=>v/radii[i])));
        }
      }
      this.templates[this.part]=local=new Float64Array(values);
    }
    this.rigid(local,p,yaw,roll);
  }
  /** @param {Vec} a @param {Vec} b @param {number} r1 @param {number} r2 @param {Color} color */
  tube(a,b,r1,r2,color,sides=9,capped=true) {
    const dx=b[0]-a[0], dy=b[1]-a[1], dz=b[2]-a[2];
    const length=Math.hypot(dx,dy,dz), scale=1/Math.max(length,1e-8);
    const ax=dx*scale, ay=dy*scale, az=dz*scale;
    const vertical=Math.abs(ay)>.85;
    // Keep the zero terms of the cross product. They retain the sign
    // of axis-aligned normals produced by the original Shape.
    const sy=vertical ? 0 : 1, sz=vertical ? 1 : 0;
    const x0=ay*sz-az*sy, y0=az*0-ax*sz, z0=ax*sy-ay*0;
    const s0=1/Math.max(Math.hypot(x0,y0,z0),1e-8);
    const ux=x0*s0, uy=y0*s0, uz=z0*s0;
    const vx=ay*uz-az*uy, vy=az*ux-ax*uz, vz=ax*uy-ay*ux;
    const taper=(r1-r2)/Math.max(length,.001), ring=circle(sides);
    const out=this.data, start=this.cursor;
    let i=start;
    for (let j=0;j<=sides;j++) {
      const c=ring[j][0], s=ring[j][1];
      const x=ux*c+vx*s, y=uy*c+vy*s, z=uz*c+vz*s;
      const nx=x+ax*taper, ny=y+ay*taper, nz=z+az*taper;
      const inv=1/Math.max(Math.sqrt(nx*nx+ny*ny+nz*nz),1e-8);
      out[i++]=a[0]+x*r1; out[i++]=a[1]+y*r1; out[i++]=a[2]+z*r1;
      out[i++]=nx*inv; out[i++]=ny*inv; out[i++]=nz*inv;
      out[i++]=b[0]+x*r2; out[i++]=b[1]+y*r2; out[i++]=b[2]+z*r2;
      out[i++]=nx*inv; out[i++]=ny*inv; out[i++]=nz*inv;
    }
    this.cursor=i;
    if (capped) {
      const {axis,down}=this;
      axis[0]=ax; axis[1]=ay; axis[2]=az;
      down[0]=-ax; down[1]=-ay; down[2]=-az;
      // Cap vertices share positions with the side wall, but not normals.
      for(let k=start;k<start+sides*12;k+=12) {
        this.vertex(a,down);
        this.rim(k+12,down); this.rim(k,down);
        this.vertex(b,axis);
        this.rim(k+6,axis); this.rim(k+18,axis);
      }
    }
  }
  /** @param {number} k @param {Vec} n */
  rim(k,n) {
    const i=this.cursor, out=this.data;
    out[i]=out[k]; out[i+1]=out[k+1]; out[i+2]=out[k+2];
    out[i+3]=n[0]; out[i+4]=n[1]; out[i+5]=n[2];
    this.cursor=i+6;
  }
}

/** @typedef {{pedalPhase?:number, tuck?:number, stand?:number, brakePitch?:number, bodyRoll?:number, footStep?:number, weightShift?:number, impact?:number}} PoseOptions */
/** Each rider owns the animated stream for one GPU context. Callers that
 * change rigs or skin geometry must supply the new rig or skin instance.
 * @template {{update:(shape:Shape,changesTopology:boolean)=>void,updatePositions:(data:Float32Array)=>void}} Mesh
 * @param {{Mesh:new(shape:Shape,material:number,canvas:null,dynamic:boolean)=>Mesh}} gpu */
export function createRiderPoseMesh(gpu) {
  const mesh = new gpu.Mesh(new Shape(),0,null,true);
  /** @type {PoseStream|undefined} */
  let stream;
  /** @type {Float32Array|undefined} */
  let bodyPose;
  /** @type {{rig?:object, skin?:Skin, turn?:number, phase?:Channel, tuck?:Channel, stand?:Channel,
   * brake?:Channel, roll?:Channel, foot?:number, weight?:number, impact?:number}} */
  const last={};
  /** @param {object} rig @param {Skin} skin @param {number} turn @param {Channel} phase
   * @param {Channel} tuck @param {Channel} stand @param {Channel} brake @param {Channel} roll
   * @param {(shape:Shape)=>{shape:Shape,bodyPose?:Float32Array}} emit */
  function update(rig,skin,turn,phase,tuck,stand,brake,roll,emit,foot=0,weight=0,impact=0) {
    if (!stream || last.rig!==rig || last.skin!==skin) {
      const pose=emit(new Shape());
      mesh.update(pose.shape,true);
      stream=new PoseStream(pose.shape.vertices.length/11);
      bodyPose=pose.bodyPose;
    } else {
      if (weight===last.weight && impact===last.impact && foot===last.foot && turn===last.turn && phase===last.phase && tuck===last.tuck &&
          stand===last.stand && brake===last.brake && roll===last.roll) return bodyPose;
      stream.reset();
      bodyPose=emit(stream).bodyPose;
      if (stream.cursor!==stream.data.length) throw Error('Rider pose topology changed');
      mesh.updatePositions(stream.data);
    }
    last.weight=weight; last.impact=impact; last.foot=foot; last.rig=rig; last.skin=skin; last.turn=turn; last.phase=phase;
    last.tuck=tuck; last.stand=stand; last.brake=brake; last.roll=roll;
    return bodyPose;
  }
  return {
    mesh,
    /** @param {{grip:Vec}} rig @param {Skin} skin @param {number} turn
     * @param {Float32Array} steer @param {number} distance @param {PoseOptions} [options] */
    bicycle(rig,skin,turn,steer,distance,options={}) {
      return update(rig,skin,turn,options.pedalPhase??distance,options.tuck,options.stand,options.brakePitch,options.bodyRoll,
        shape=>movingParts(distance,steer,rig.grip,{...options,skin},shape), options.footStep, options.weightShift,options.impact);
    },
    /** @param {ReturnType<typeof import('../ride/models.js').uploadPoweredRig>} rig
     * @param {Skin} skin @param {number} turn */
    arms(rig,skin,turn,brakePitch=0) {
      update(rig,skin,turn,null,null,null,brakePitch,null,shape=>({ shape:movingPoweredSkinArms(skin,rig,turn,shape,brakePitch) }));
    },
  };
}
