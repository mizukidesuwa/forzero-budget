// @ts-check
import { clamp } from '../core/math.js';
import { schoolDay as rules } from '../data/whut-day.js';
import { along } from './geometry.js';
import { shortestNetworkLeg } from './route-builder.js';
import { upcomingTurn } from './school-directions.js';

/** @typedef {ReturnType<typeof import('./road-network.js').seedRoadNetwork>} Graph */
/** @typedef {NonNullable<ReturnType<Graph['edgeById']>>} Edge */
/** @typedef {{edge:Edge, at:number}} Snap */
/** @typedef {(x:number,z:number,forward:number[])=>number} Height */
/** @typedef {{edge:Edge, start:number, end:number}} Leg */

/** Courier gates can lie between intersections. Match the correct deck first.
 * @param {Graph} graph @param {number[]} position @param {Height} height
 * @returns {Snap | undefined}
 */
function snap(graph, [x,y,z], height) {
  let best = Infinity, result;
  for (const id of graph.edgeIds) {
    if (id.endsWith('r')) continue;
    const edge = graph.edgeById(id);
    if (!edge || !edge.span) continue;
    const steps = Math.ceil(edge.span / rules.turnNow);
    let a = along(edge.path,edge.start);
    for (let i=1;i<=steps;i++) {
      const b = along(edge.path,edge.start+(edge.end-edge.start)*i/steps);
      const dx=b[0]-a[0], dz=b[2]-a[2], length=dx*dx+dz*dz;
      const t = length ? clamp(((x-a[0])*dx+(z-a[2])*dz)/length,0,1) : 0;
      const px=a[0]+t*dx, pz=a[2]+t*dz;
      const flat=(px-x)**2+(pz-z)**2;
      if (flat < best) {
        const d = flat + 4*(height(px,pz,[dx,0,dz])-y)**2;
        if (d < best) {
          best=d;
          result={edge,at:edge.start+(edge.end-edge.start)*(i-1+t)/steps};
        }
      }
      a=b;
    }
  }
  return result;
}

/** @param {Graph} graph @param {Snap} start @param {Snap} end @returns {Leg[]} */
function connect(graph,start,end) {
  if (start.edge.id===end.edge.id) return [{edge:start.edge,start:start.at,end:end.at}];
  /** @type {Leg[]} */
  let best=[];
  let cost=Infinity;
  for (const a of ['from','to']) for (const b of ['from','to']) {
    const from=a==='from'?start.edge.from:start.edge.to;
    const to=b==='from'?end.edge.from:end.edge.to;
    const first=a==='from'?start.edge.start:start.edge.end;
    const last=b==='from'?end.edge.start:end.edge.end;
    /** @type {Edge[] | null} */
    const middle=from===to?[]:shortestNetworkLeg(graph,from,to);
    if (!middle) continue;
    const distance=Math.abs(first-start.at)+middle.reduce((sum,e)=>sum+e.span,0)+Math.abs(last-end.at);
    if (distance>=cost) continue;
    cost=distance;
    best=[{edge:start.edge,start:start.at,end:first},
      ...middle.map(edge=>({edge,start:edge.start,end:edge.end})),
      {edge:end.edge,start:last,end:end.at}];
  }
  return best;
}

/** One planner per active order. Reuse the story turn thresholds and the workshop road graph.
 * @param {Graph | null} graph @param {number[]} target @param {Height} height
 */
export function courierDirections(graph,target,height) {
  const goal=graph && snap(graph,target,height);
  /** @type {number[] | undefined} */
  let last;
  /** @type {number[][]} */
  let route=[];
  /** @param {number[]} position @param {number} speed */
  function update(position,speed) {
    const [x,y,z]=position;
    const direct=Math.hypot(x-target[0],z-target[2]);
    const bearing=Math.atan2(target[2]-z,target[0]-x);
    if (!graph || !goal) return {distance:direct,heading:bearing,cue:null,line:null};
    if (!last || Math.hypot(x-last[0],z-last[2])>rules.reroute) {
      last=[x,y,z];
      const start=snap(graph,position,height);
      const legs=start?connect(graph,start,goal):[];
      route=[];
      for (const leg of legs) {
        const count=Math.ceil(Math.abs(leg.end-leg.start)/rules.turnNow);
        for (let i=1;i<=count;i++) {
          const p=along(leg.edge.path,leg.start+(leg.end-leg.start)*i/count);
          const previous=route.at(-1)??position;
          if (Math.hypot(p[0]-previous[0],p[2]-previous[2])>rules.advance) route.push(p);
        }
      }
      if (legs.length) route.push(target);
    }
    if (!route.length) return {distance:direct,heading:bearing,cue:null,line:null};
    while (route.length>1) {
      const [a,,b]=route[0], [c,,d]=route[1], dx=c-a,dz=d-b;
      const passed=(x-a)*dx+(z-b)*dz>0 && Math.abs((x-a)*dz-(z-b)*dx)<rules.advance*Math.hypot(dx,dz);
      if (!passed && Math.hypot(x-a,z-b)>rules.advance) break;
      route.shift();
    }
    const line=[position,...route];
    let distance=0;
    /** @type {Record<string,number[]>} */
    const points={};
    /** @type {string[]} */
    const path=[];
    for(let i=1;i<line.length;i++) {
      const p=line[i], prev=line[i-1];
      if (distance<=rules.turnMax) {points[i]=[p[0],p[2]];path.push(String(i));}
      distance+=Math.hypot(p[0]-prev[0],p[2]-prev[2]);
    }
    const cue=direct>rules.nearTurn ? upcomingTurn(points,path,position,speed) : null;
    const next=cue?.now && route.length>1 ? route[1] : route[0];
    return {line,distance,cue,heading:Math.atan2(next[2]-z,next[0]-x)};
  }
  return {update};
}
