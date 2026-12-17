// @ts-check
/** @typedef {{bounds:{low:number[],high:number[]},detail:number}} Cell
 * @typedef {{resident:number,perFrame:number,delay:number,range:number}} Limits
 * @typedef {{point:number[],ahead:number[]}} View */

/** Experimental visual cache. Coarse geometry is pinned outside this budget.
 * Recompute demand on every step so no queued destination survives a turn.
 * Loads are synchronous and the supplied handle owns exactly one detail cell.
 * @template T
 * @param {Cell[]} cells @param {Limits} limits
 * @param {(index:number)=>T} upload @param {(handle:T)=>void} drop */
export function partitionCache(cells,limits,upload,drop){
  /** @type {Map<number,{handle:T,last:number}>} */
  const active=new Map();
  let bytes=0,tick=0;
  /** Distance to the current or predicted road point, including large cells.
   * @param {Cell} cell @param {number[]} eye */
  function distance({bounds:{low,high}},eye){
    return Math.hypot(Math.max(0,low[0]-eye[0],eye[0]-high[0]),Math.max(0,low[2]-eye[2],eye[2]-high[2]));
  }
  return {
    /** @param {View} view */
    step({point,ahead}) {
      tick++;
      const wanted=[];
      let submitted=0,missing=0,reused=0;
      for(const [index,cell] of cells.entries()){
        if(!cell.detail)continue;
        const near=distance(cell,point), future=distance(cell,ahead);
        if(Math.min(near,future)>limits.range)continue;
        const item=active.get(index);
        if(item){
          if(item.last<tick-1)reused++;
          item.last=tick;
        } else wanted.push({index,size:cell.detail,near,priority:Math.min(near,future+limits.range/2)});
      }
      for(const [index,item] of active)if(tick-item.last>limits.delay){
        drop(item.handle);
        active.delete(index);
        bytes-=cells[index].detail;
      }
      wanted.sort((a,b)=>a.priority-b.priority);
      for(const {index,size,near} of wanted){
        if(bytes+size>limits.resident || submitted+size>limits.perFrame){
          if(near<=limits.range)missing++;
          continue;
        }
        active.set(index,{handle:upload(index),last:tick});
        submitted+=size;
        bytes+=size;
      }
      return {bytes,submitted,missing,reused};
    },
    clear(){
      for(const item of active.values())drop(item.handle);
      active.clear();
      bytes=0;
    },
  };
}
