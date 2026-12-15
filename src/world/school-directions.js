// @ts-check
import { schoolDay as rules } from '../data/whut-day.js';
import { clamp,ROAD_Y } from '../core/math.js';
import { shortestNetworkLeg } from './route-builder.js';
/** @typedef {ReturnType<typeof import('./maps/campuses/layout.js').campusLayout>['graph']} Network */
/** @param {Record<string,readonly number[]>} points @param {string[]} path
 * @param {number[]} position @param {number} speed */
export function upcomingTurn(points,path,[x,,z],speed){
  const limit=clamp(Math.abs(speed)*rules.turnLead,rules.turnMin,rules.turnMax);
  let distance=0;
  for(let i=0;i+1<path.length;i++){
    const [a,b]=points[path[i]],[c,d]=points[path[i+1]];
    distance+=Math.hypot(a-x,b-z);
    if(distance>limit)break;
    const angle=Math.atan2(d-b,c-a)-Math.atan2(b-z,a-x);
    const turn=Math.atan2(Math.sin(angle),Math.cos(angle));
    if(Math.abs(turn)>=rules.turnAngle)return {turn,distance,now:distance<=rules.turnNow};
    x=a;z=b;
  }
  return null;
}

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
  function update([x,y,z],speed=0) {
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
    while(path.length>1){
      const [ux,uz]=points[path[0]],[vx,vz]=points[path[1]];
      const dx=vx-ux,dz=vz-uz,span=Math.hypot(dx,dz);
      const reached=dist(path[0])<=rules.advance;
      // A rider cutting a corner can join the outgoing leg without crossing the node.
      const passed=span>0&&((x-ux)*dx+(z-uz)*dz)>rules.advance*span&&
        Math.abs((x-ux)*dz-(z-uz)*dx)<rules.advance*span;
      if(!reached&&!passed)break;
      path.shift();
    }
    const [a,b]=points[path[0]],distance=dist(path[0]);
    const next=path.length>1?points[path[1]]:null;
    const cue=upcomingTurn(points,path,[x,y,z],speed);
    const where=distance<rules.turnNow&&next?next:[a,b];
    return {line:[[x,y,z],...path.map(mark)],distance,cue,turn:cue?.turn??0,
      heading:Math.atan2(where[1]-z,where[0]-x),street:graph.roadNames[path[0]]};
  }
  return {update};
}
