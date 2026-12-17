// @ts-check
import {radianceGrid as grid} from '../data/lighting-field.js';
import {frontageMaterial as wall} from '../data/map-assets.js';

const {brick:B,cell,width:N,slices:H,columns:C}=grid;
/** @param {number} x @param {number} y @param {number} z */
function key(x,y,z){return (y*65536+z)*65536+x;}

/** Sparse world-space surface samples. CPU staging is consumed during upload,
 * so store only a compact albedo and a coverage/material code per occupied cell.
 * Terrain and road height are injected from the live ground projection.
 */
export function createRadianceGrid(){
  /** @type {Map<number,Uint32Array>} */
  const pages=new Map();
  let samples=0,overflow=false;
  function discard(){pages.clear();overflow=true;}
  /** @param {number} x @param {number} y @param {number} z @param {number} word */
  function put(x,y,z,word){
    const a=Math.floor(x/B),b=Math.floor(y/B),c=Math.floor(z/B);
    if(Math.max(Math.abs(a),Math.abs(b),Math.abs(c))>=32768)return;
    const id=key(a,b,c);
    let page=pages.get(id);
    if(!page){
      if(pages.size>=grid.maxBricks){discard();return;}
      pages.set(id,page=new Uint32Array(B*B*B));
    }
    const i=((y-b*B)*B+z-c*B)*B+x-a*B;
    if((page[i]>>>24)<(word>>>24))page[i]=word;
  }
  /** @param {Float32Array} v @param {Uint32Array} ix @param {number} end @param {number} material */
  function rasterize(v,ix,end,material){
    if(overflow||!(material===0||material===6))return;
    for(let i=0;i<end;i+=3){
      const a=ix[i]*11,b=ix[i+1]*11,c=ix[i+2]*11;
      const x=v[a]/cell,y=v[a+1]/cell,z=v[a+2]/cell;
      const dx=v[b]/cell-x,dy=v[b+1]/cell-y,dz=v[b+2]/cell-z;
      const ex=v[c]/cell-x,ey=v[c+1]/cell-y,ez=v[c+2]/cell-z;
      const span=Math.max(Math.abs(dx),Math.abs(dy),Math.abs(dz),Math.abs(ex),Math.abs(ey),Math.abs(ez));
      if(samples>grid.maxSamples){discard();return;}
      // Long railings and trim can span many cells while covering almost
      // no solid angle. Keep the load proportional to surface area.
      if(span>.5 && (dy*ez-dz*ey)**2+(dz*ex-dx*ez)**2+(dx*ey-dy*ex)**2 < span*span*.0025)continue;
      const family=v[a+10]<=-wall.origin?Math.floor((v[a+9]+.0001)/wall.familyStride):-1;
      const code=material===6?72:family===wall.residence?224:family>=0&&family!==wall.brickwork?200:156;
      const word=code<<24 | Math.min(255,Math.max(0,v[a+6]*255)) |
        Math.min(255,Math.max(0,v[a+7]*255))<<8 | Math.min(255,Math.max(0,v[a+8]*255))<<16;
      if(span<.5){
        samples++;
        put(Math.floor(x+(dx+ex)/3),Math.floor(y+(dy+ey)/3),Math.floor(z+(dz+ez)/3),word);
      }else{
        const sx=Math.max(0,dx,ex)-Math.min(0,dx,ex);
        const sy=Math.max(0,dy,ey)-Math.min(0,dy,ey);
        const sz=Math.max(0,dz,ez)-Math.min(0,dz,ez);
        const axis=sx>=sy&&sx>=sz?0:sy>=sz?1:2;
        let lo=a,mid=b,hi=c,tmp;
        if(v[lo+axis]>v[mid+axis]){tmp=lo;lo=mid;mid=tmp;}
        if(v[mid+axis]>v[hi+axis]){tmp=mid;mid=hi;hi=tmp;}
        if(v[lo+axis]>v[mid+axis]){tmp=lo;lo=mid;mid=tmp;}
        const steps=Math.min(grid.maxEdgeSteps,Math.ceil(Math.max(sx,sy,sz)*1.15));
        for(let j=0;j<steps;j++){
          const t=(j+.5)/steps;
          const point=v[lo+axis]+(v[hi+axis]-v[lo+axis])*t;
          const pivot=point<v[mid+axis]?lo:hi;
          const u=(point-v[pivot+axis])/(v[mid+axis]-v[pivot+axis]);
          const px=v[lo]+(v[hi]-v[lo])*t,py=v[lo+1]+(v[hi+1]-v[lo+1])*t,pz=v[lo+2]+(v[hi+2]-v[lo+2])*t;
          const ax=v[pivot]+(v[mid]-v[pivot])*u-px;
          const ay=v[pivot+1]+(v[mid+1]-v[pivot+1])*u-py;
          const az=v[pivot+2]+(v[mid+2]-v[pivot+2])*u-pz;
          const across=Math.max(1,Math.min(grid.maxEdgeSteps,Math.ceil(Math.max(Math.abs(ax),Math.abs(ay),Math.abs(az))/cell)));
          samples+=across;
          for(let k=0;k<across;k++){
            const f=(k+.5)/across;
            put(Math.floor((px+ax*f)/cell),Math.floor((py+ay*f)/cell),Math.floor((pz+az*f)/cell),word);
          }
        }
      }
      if(overflow)return;
    }
  }
  /** @param {number[][]} sites */
  function lamps(sites){
    for(const site of sites){
      if(overflow)return;
      put(Math.floor(site[0]/cell),Math.floor(site[1]/cell),Math.floor(site[2]/cell),0xff428cff);
    }
  }
  /** @param {ArrayLike<number>} origin Lower corner, aligned to the probe grid.
   * @param {Uint8Array} data RGBA8 slice atlas in row-major order. */
  function extract(origin,data){
    if(data.length!==N*N*H*4)throw RangeError('Radiance atlas size');
    const dest=new Uint32Array(data.buffer,data.byteOffset,data.length/4);
    dest.fill(0);
    const x=origin[0]/cell,y=origin[1]/cell,z=origin[2]/cell;
    if(x%B||z%B||!Number.isInteger(y))throw RangeError('Misaligned radiance clip');
    for(let j=0;j<H;j++){
      const by=Math.floor((y+j)/B),layer=(y+j-by*B)*B*B;
      const base=Math.floor(j/C)*N*N*C+(j%C)*N;
      for(let k=0;k<N;k+=B)for(let i=0;i<N;i+=B){
        const page=pages.get(key((x+i)/B,by,(z+k)/B));
        if(!page)continue;
        for(let r=0;r<B;r++){
          const out=base+(k+r)*N*C+i;
          for(let q=0;q<B;q++)dest[out+q]=page[layer+r*B+q];
        }
      }
    }
  }
  return {rasterize,lamps,extract,get valid(){return !overflow&&pages.size>0;},
    get bytes(){return pages.size*B*B*B*4;},get samples(){return samples;}};
}
