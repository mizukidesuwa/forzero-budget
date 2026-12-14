// @ts-check
import { schoolDay as rules } from '../data/whut-day.js';
import { clamp,ROAD_Y } from '../core/math.js';
import { shortestNetworkLeg } from './route-builder.js';
/** @typedef {ReturnType<typeof import('./maps/campuses/layout.js').campusLayout>['graph']} Network */
/** Guidance reuses the workshop graph. Never change levels merely because two
 * road centre lines touch on the map.
 * @param {Network} graph @param {string} goal
 * @param {(x:number,z:number,direction:number[])=>number} height */
export function schoolDirections(graph,goal,height) {
  /** @type {string[]} */
  let path=[];
  /** @type {number[]} */
  let last=[];
  const {points}=graph;
  /** @param {string} id @returns {number[]} */
  function mark(id) {
    const [x,z]=points[id];
    return [x,ROAD_Y,z];
  }
  /** @param {number[]} p */
  function update([x,y,z]) {
    /** @param {string} key */
    const dist=key=>Math.hypot(points[key][0]-x,points[key][1]-z);
    if(!path.length||Math.hypot(x-last[0],z-last[1])>rules.reroute) {
      last=[x,z];
      let best=Infinity;
      /** @type {string[]} */
      let starts=[];
      for(const id of graph.edgeIds) {
        const edge=graph.edgeById(id);
        if(!edge||id.endsWith('r'))continue;
        const [a,b]=points[edge.from],[c,d]=points[edge.to],dx=c-a,dz=d-b;
        const f=clamp(((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz),0,1);
        const px=a+f*dx,pz=b+f*dz;
        const distance=Math.hypot(px-x,pz-z,2*(height(px,pz,[dx,0,dz])-y));
        if(distance<best){best=distance;starts=[edge.from,edge.to];}
      }
      const routes=starts.map(key=>{
        const edges=key===goal?[]:shortestNetworkLeg(graph,key,goal);
        if(!edges)return {cost:Infinity,path:[goal]};
        return {cost:dist(key)+edges.reduce((sum,e)=>sum+e.span,0),path:[key,...edges.map(e=>e.to)]};
      });
      path=routes.sort((a,b)=>a.cost-b.cost)[0].path;
    }
    while(path.length>1&&dist(path[0])<rules.advance)path.shift();
    const [a,b]=points[path[0]],distance=dist(path[0]);
    const next=path.length>1?points[path[1]]:null;
    const turn=next?Math.atan2(next[1]-b,next[0]-a)-Math.atan2(b-z,a-x):0;
    const where=distance<rules.nearTurn&&next?next:[a,b];
    return {line:[[x,y,z],...path.map(mark)],distance,turn:Math.atan2(Math.sin(turn),Math.cos(turn)),
      heading:Math.atan2(where[1]-z,where[0]-x),street:graph.roadNames[path[0]]};
  }
  return {update};
}
