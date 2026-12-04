// @ts-check
import { clamp, cross, dot, normalize, rgb, subtract } from '../core/math.js';

/** @typedef {import('../core/shape.js').Shape} Shape */
/** @typedef {number[]} Vec */
/** @typedef {(u: number, v: number) => Vec} Surface */
/** @typedef {(p: Vec) => Vec} Direction */
/** @typedef {import('./rider-skin.js').SkinSpec} SkinSpec */

// Transverse sections of an adult head in metres: elevation, front, occiput and half-width.
const sections = [
  [-.121, .044, .010, .012], [-.114, .072, -.016, .034],
  [-.098, .086, -.054, .054], [-.078, .084, -.082, .068],
  [-.052, .087, -.098, .077], [-.025, .087, -.106, .083],
  [0, .085, -.107, .081], [.024, .090, -.107, .082],
  [.052, .086, -.105, .084], [.081, .078, -.099, .083],
  [.106, .059, -.081, .072], [.126, .034, -.055, .048],
  [.137, -.006, -.019, .010],
];
const TAU = Math.PI * 2;
/** @param {number} y */
function section(y) {
  const index = sections.findIndex(row => row[0] >= y);
  if (index <= 0) return sections[index === 0 ? 0 : sections.length - 1].slice(1);
  const lo = sections[index - 1], hi = sections[index];
  const t = (y - lo[0]) / (hi[0] - lo[0]);
  return lo.slice(1).map((n, i) => n + t * (hi[i + 1] - n));
}
/** @param {number} y @param {number} z */
function front(y, z) {
  const [fore, back, w] = section(y), side = Math.abs(z);
  const chord = Math.sqrt(Math.max(0, 1 - (z / w) ** 2));
  const swell = (/** @type {number} */ cy, /** @type {number} */ cz, /** @type {number} */ h, /** @type {number} */ r) =>
    Math.exp(-(((y - cy) / h) ** 2 + ((side - cz) / r) ** 2));
  const plane = (fore + back) / 2 + (fore - back) / 2 * chord ** .65;
  return plane + chord * (
    .004 * swell(.013,.033,.008,.020) - .006 * swell(.001,.033,.010,.018) +
    .007 * swell(-.031,.046,.021,.024) + .004 * swell(-.076,.009,.020,.028) +
    .005 * swell(-.102,0,.013,.026)
  );
}
/** @param {number} a @param {number} y */
function skull(a, y) {
  const [fore, back, w] = section(y), c = Math.cos(a), z = w * Math.sin(a);
  const x = c > 0 ? front(y,z) : (fore + back) / 2 + (fore - back) / 2 * c;
  return [x,y,z];
}
/** @param {number} a */
function hairline(a) {
  const c=Math.cos(a),s=Math.sin(a);
  if (c < 0) return -.017+.046*c;
  return .049-.062*(1-c)**1.3+.006*s+.005*Math.sin(a*4-.4)*c
    -.015*Math.exp(-(((c-.14)/.12)**2));
}
/** @param {Vec} c @param {number} gain */
const tint = (c, gain) => c.map(v => clamp(v * gain, 0, 1));
/** @param {Vec} a @param {Vec} b @param {number} t */
const mix = (a,b,t) => a.map((v,i) => v*(1-t)+b[i]*t);

/**
 * Build the canonical commute rider's face from its declared head and palette.
 * The face uses the same static mesh in the garage, on the course and in replays.
 * @param {Shape} mesh @param {Readonly<SkinSpec>} spec
 */
export function emitEverydayFace(mesh, spec) {
  const head = spec.model?.parts.find(part => part.id === 'head');
  if (!head?.center || !head.size) return;
  const center = head.center;
  const gain = [head.size[0] / .115, head.size[1] / .145, head.size[2] / .110];
  const skin = rgb(spec.palette.skin), hair = rgb(spec.palette.hair), lip = rgb(spec.palette.lips);
  const forward = () => [1,0,0];
  const outward = (/** @type {Vec} */ p) => [p[0]+.012,p[1]*.6,p[2]];
  /**
   * Emit a regular parametric surface with smooth geometric normals and outward winding.
   * @param {number} cols @param {number} rows @param {Surface} sample
   * @param {Vec | ((u: number, v: number) => Vec)} color @param {Direction} facing
   */
  function patch(cols, rows, sample, color, facing) {
    const start = mesh.vertices.length / 11;
    for (let j=0; j<=rows; j++) for (let i=0; i<=cols; i++) {
      const u=i/cols, v=j/rows, p=sample(u,v);
      const du=subtract(sample(Math.min(1,u+.001),v),sample(Math.max(0,u-.001),v));
      const dv=subtract(sample(u,Math.min(1,v+.001)),sample(u,Math.max(0,v-.001)));
      const face = facing(p), normal = cross(du,dv), length = Math.hypot(...normal);
      const reverse = dot(normal,face)<0;
      let n = length > 1e-15 ? normal.map(x=>x/length) : normalize(face);
      if (reverse) n=n.map(x=>-x);
      mesh.vertex(p.map((x,k)=>center[k]+gain[k]*x), n, typeof color === 'function' ? color(u,v) : color);
      if (i && j) {
        const d=start+j*(cols+1)+i, b=d-cols-1, a=b-1, c=d-1;
        if (reverse) mesh.indices.push(a,d,b,a,c,d);
        else mesh.indices.push(a,b,d,a,d,c);
      }
    }
  }

  // Face band rows follow the jaw and cheek sections, so the chin does not end in a sphere.
  patch(28,9,(u,v)=>{
    const a=TAU*u, y=sections[0][0]+(hairline(a)+.012-sections[0][0])*v;
    return skull(a,y);
  },(u,v)=>tint(skin,.985+.018*Math.cos(TAU*u)+.012*v),outward);

  // A single bridge-to-tip surface blends into the cheeks; each row narrows at the radix.
  const noseRows=[
    [-.051,.019,.0003],[-.046,.022,.005],[-.041,.023,.015],
    [-.035,.021,.022],[-.027,.019,.018],[-.012,.018,.011],
    [.006,.017,.005],[.020,.016,.0003],
  ];
  patch(8,7,(u,v)=>{
    const f=v*7,k=Math.min(6,Math.floor(f)),r=mix(noseRows[k],noseRows[k+1],f-k);
    const w=2*u-1, z=w*r[1], apex=Math.max(0,1-w*w);
    const wing=.005*Math.exp(-(((Math.abs(w)-.62)/.27)**2+((r[0]+.043)/.007)**2));
    return [front(r[0],z)+.0005+r[2]*apex**2+wing,r[0]+.002*w*w,z];
  },(u,v)=>tint(skin,.985+.01*v+.012*Math.sin(Math.PI*u)),forward);

  const sclera=mix(skin,[.85,.81,.75],.65), iris=tint(hair,1.32);
  for (const side of [-1,1]) {
    const eyeZ=(/** @type {number} */ u)=>side*(.016+.030*u);
    const line=(/** @type {number} */ u)=>-.0005+.0028*u;
    const lens=(/** @type {number} */ u)=>Math.sin(Math.PI*clamp(u,0,1))**.78;
    const upper=(/** @type {number} */ u)=>line(u)+.0041*lens(u);
    const lower=(/** @type {number} */ u)=>line(u)-.0027*lens(u);
    const eyeX=(/** @type {number} */ u,/** @type {number} */ y) =>
      front(y,eyeZ(u))+.0036+.0012*lens(u);
    patch(10,2,(u,v)=>{const y=lower(u)+(upper(u)-lower(u))*v;return [eyeX(u,y),y,eyeZ(u)];},sclera,forward);
    // Iris and pupil are clipped by the lids, as in a relaxed forward gaze.
    for(const [radius,color,relief] of [[.0061,iris,.0010],[.0027,tint(hair,.55),.0014]]) {
      const rad=Number(radius);
      patch(7,2,(u,v)=>{
        const z=.0308+(u*2-1)*rad, t=(z-.016)/.030;
        const half=rad*Math.sqrt(Math.max(0,1-(2*u-1)**2));
        const hi=Math.min(upper(t)-.00005,.0012+half),lo=Math.max(lower(t)+.00005,.0012-half);
        const y=lo+(hi-lo)*v;
        return [eyeX(t,y)+Number(relief),y,side*z];
      },/** @type {Vec} */(color),forward);
    }
    patch(10,1,(u,v)=>{
      const y=upper(u)+(.001+.001*lens(u))*v;
      return [eyeX(u,y)+.0015,y,eyeZ(u)];
    },mix(skin,hair,.50),forward);
    patch(8,1,(u,v)=>{
      const y=lower(u)-.0014*lens(u)*v;
      return [eyeX(u,y)+.0004,y,eyeZ(u)];
    },tint(skin,.93),forward);
    patch(8,1,(u,v)=>{
      const z=side*(.014+.041*u), arc=Math.sin(Math.PI*u);
      const y=.0125+.0045*arc+.002*u + (v-.5)*(.0006+.0037*arc**.6);
      return [front(y,z)+.0012,y,z];
    },mix(skin,hair,.72),forward);
    // The outer pinna and inset concha read in profile, including the lower lobe.
    patch(10,2,(u,v)=>{
      const a=TAU*u,r=.06+.94*v,y=-.012+.027*r*Math.cos(a);
      const x=-.023+.014*r*Math.sin(a)+.005*r*Math.cos(a);
      const z=side*(.082+.010*Math.sin(Math.PI*v)+.0005*r*Math.cos(a));
      return [x,y,z];
    },(u,v)=>mix(tint(skin,.80),skin,.24+.72*Math.sin(Math.PI*v)),()=>[0,0,side]);
  }

  const mouth=(/** @type {number} */ t)=>-.067 + .0024*t*t-.0010*Math.exp(-(((Math.abs(t)-.39)/.24)**2));
  for(const top of [true,false]) {
    patch(12,2,(u,v)=>{
      const t=2*u-1,z=.024*t,shape=1-t*t;
      const h=top ? (.0032+.0025*Math.exp(-(((Math.abs(t)-.25)/.19)**2)))*shape : -.0054*shape;
      const y=mouth(t)+h*v;
      return [front(y,z)+.001+.0038*shape*(.55+.45*Math.sin(Math.PI*v)),y,z];
    },(u,v)=>top ? mix(lip,skin,.20+.22*v) : mix(lip,skin,.24+.24*v),forward);
  }
  patch(12,1,(u,v)=>{const t=2*u-1,z=.024*t,y=mouth(t)+v*.0010*(1-t*t);
    return [front(y,z)+.0012+.0022*(1-t*t),y,z];},tint(lip,.90),forward);

  const cap=(/** @type {number} */ a,/** @type {number} */ t)=>{
    const c=Math.cos(a), s=Math.sin(a),h=hairline(a);
    const p=skull(a,h),axis=-.012,arc=Math.PI*t/2;
    const r=Math.cos(arc)**.86, swoop=Math.sin(Math.PI*t);
    const crown=.122;
    return [axis+(p[0]-axis+.003*c)*r+.005*c*swoop,
      h+(crown-h)*Math.sin(arc)+.003*swoop*s,
      (p[2]+.003*s)*r+.0023*s*swoop-.009*(1-r)];
  };
  patch(24,6,(u,v)=>cap(TAU*u,v),(u,v)=>tint(hair,.93+.16*v+.04*Math.cos(TAU*u-.9)),outward);
  for(let i=0;i<4;i++) {
    patch(5,1,(u,v)=>{
      const a=-.9+i*.36+.65*u+(v-.5)*.031*Math.sin(Math.PI*u);
      const p=cap(a,.12+.76*u);
      p[0]+=.0009*Math.cos(a);p[2]+=.0009*Math.sin(a);p[1]+=.0008*u;
      return p;
    },tint(hair,1.16),outward);
  }
}

/**
 * Fabric follows the ribcage and the slope from the shoulders to the collar.
 * @param {Shape} mesh @param {Readonly<SkinSpec>} spec
 */
function emitShirt(mesh,spec) {
  const cloth=rgb(spec.palette.shirt);
  // Elevation, fore/aft centre, depth, width, vertical slope around the neck opening.
  const sections=[
    [1.008,-.209,.109,.137,.012], [1.064,-.181,.128,.143,.010],
    [1.201,-.129,.137,.153,.000], [1.326,-.081,.125,.171,.001],
    [1.379,-.061,.114,.169,.004], [1.405,-.049,.101,.141,.004],
    [1.427,-.030,.063,.074,-.018],
  ];
  const cols=14,start=mesh.vertices.length/11;
  for(let j=0;j<sections.length;j++) for(let i=0;i<=cols;i++){
    const a=TAU*i/cols,c=Math.cos(a),s=Math.sin(a);
    const row=sections[j],before=sections[Math.max(j-1,0)],after=sections[Math.min(j+1,sections.length-1)];
    const p=[row[1]+row[2]*c,row[0]+row[4]*c,row[3]*s];
    const along=[-row[2]*s,-row[4]*s,row[3]*c];
    const up=[after[1]-before[1]+(after[2]-before[2])*c,after[0]-before[0]+(after[4]-before[4])*c,(after[3]-before[3])*s];
    mesh.vertex(p,normalize(cross(up,along)),cloth);
    if(i&&j){const d=start+j*(cols+1)+i,b=d-cols-1;mesh.indices.push(b-1,d,b,b-1,d-1,d);}
  }
  // A folded collar runs around the nape and opens at the top button.
  const shade=tint(cloth,.91),edge=tint(cloth,1.16);
  for(const side of [-1,1]){
    const inner=[.033,1.416,side*.012], outer=[.021,1.432,side*.052],
      tip=[.051,1.386,side*.046], front=[.053,1.395,side*.017];
    mesh.quad(inner,outer,tip,front,edge,normalize([.65,.7,side*.25]));
    let previous=outer;
    for(let i=1;i<=4;i++) {
      const a=Math.PI*i/4,p=[-.026+.047*Math.cos(a),1.433+.012*(1-Math.cos(a)),side*(.050+.012*Math.sin(a))];
      mesh.quad(previous,p,[p[0]-.002,p[1]-.014,p[2]+side*.008],
        [previous[0]-.002,previous[1]-.014,previous[2]+side*.008],shade,normalize([Math.cos(a),.35,side]));
      previous=p;
    }
  }
}

/**
 * Replace the canonical declaration's body and head with their anatomical surfaces.
 * Imported and built-in instances share this same mesh entry point.
 * @param {Shape} mesh @param {import('./skin-animation.js').ScaledSkinPart} part
 * @param {Readonly<SkinSpec>} spec @returns {boolean}
 */
export function emitEverydayPart(mesh,part,spec) {
  if(part.id==='body'){emitShirt(mesh,spec);return true;}
  if(part.id==='head') emitEverydayFace(mesh,spec);
  return part.anchor==='head' || part.id.endsWith('_collar');
}
