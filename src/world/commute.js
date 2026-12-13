// @ts-check
import { clamp,mix } from '../core/math.js';
import { Shape } from '../core/shape.js';
import { commuteLines,commuteRules as rules } from '../data/commute.js';
import { courseFrame,joinTrack,offsetVertex } from './geometry.js';
import { emitCampusCommuter } from './assets/traffic-vehicles.js';

/** @typedef {import('../data/commute.js').VehicleKind} Kind */
/** @typedef {import('../data/commute.js').Line} Line */
/** @typedef {{length:number,rows:{p:number[],distance:number}[],width:number}} Path */
/** @typedef {{time:number,distance:number}} Station */
/** @typedef {{model:Shape,lodModel:Shape,pedalModel?:Shape}} Models */
/** @typedef {ReturnType<typeof buildCommute>[number]} Template */
/** @typedef {Template & {direction:number,start:number,offset:number}} ScheduledActor */

/** @param {Kind} kind @param {Shape} distantBike @returns {Models} */
function vehicle(kind,distantBike) {
  const {paint}=rules.shapes[kind];
  const mesh=(detail=true,phase=1)=>{
    const shape=new Shape();
    emitCampusCommuter({kind,paint,detail,phase},{shape});
    return shape;
  };
  const bike=rules.shapes[kind].halfW<.5;
  return {model:mesh(),lodModel:bike?distantBike:mesh(false),pedalModel:bike?mesh(true,-1):undefined};
}

/** All riders on a line share a monotone distance/time table. The dwell
 * is a repeated distance, so seeking in a replay needs no mutable AI clock.
 * @param {Path} path @param {number} speed @param {number} [stop] */
function timetable(path,speed,stop) {
  const count=Math.ceil(path.length/rules.pitch),step=path.length/count;
  const station=stop?Math.round(count*stop):-1;
  const times=[{time:0,distance:0}];
  let time=0;
  for(let i=1;i<=count;i++) {
    const d=i*step;
    const a=courseFrame(path,d-rules.pitch).f,b=courseFrame(path,d+rules.pitch).f;
    const bend=clamp(a[0]*b[0]+a[2]*b[2],0,1);
    const braking=station<0?1:Math.min(1,Math.sqrt(Math.abs(i-.5-station)*step/rules.brakingDistance));
    time+=step/(speed*Math.min(braking,mix(rules.bendScale,1,bend)));
    times.push({time,distance:d});
    if(i===station) times.push({time:time+=rules.stopSeconds,distance:d});
  }
  return {times,duration:time,period:time+rules.reentry/speed};
}

/** @param {string} campus @param {{getReplayPaths?:()=>Iterable<Path>,buildNetwork?:()=>any}} provider */
export function buildCommute(campus,provider) {
  const lines=commuteLines[campus];
  if(!lines) return [];
  const paths=Array.from(provider.getReplayPaths?.()??[]);
  const network=lines.some(line=>typeof line.via==='string')?provider.buildNetwork?.():null;
  /** @type {Map<Kind,Models>} */
  const meshes=new Map();
  const distantBike=new Shape();
  emitCampusCommuter({kind:'bike',paint:rules.shapes.shared.paint,detail:false},{shape:distantBike});
  return lines.map(({via,kind,counts,stop,lane})=>{
    const spec=rules.shapes[kind];
    if(!meshes.has(kind)) meshes.set(kind,vehicle(kind,distantBike));
    /** @type {Path} */
    let path;
    if(typeof via==='number') path=paths[via];
    else {
      const ids=via.split(' ');
      const parts=ids.slice(1).map((to,i)=>{
        const edge=network.edges.get(ids[i])?.find((/** @type {{to:string}} */ e)=>e.to===to);
        if(!edge || network.elevated?.(edge)) throw Error('Missing at-grade commute link '+ids[i]+' → '+to);
        return edge;
      });
      path=joinTrack(parts);
      path.width=Math.min(...parts.map(p=>p.path.width));
    }
    const cycling=spec.halfW<.5;
    const offset=lane??path.width*(cycling?rules.cycleLane:rules.motorLane);
    const leftHand=campus==='ucl';
    return {...spec,.../** @type {Models} */(meshes.get(kind)),kind,path,counts,
      timetable:timetable(path,spec.speed,stop),lane:leftHand?-offset:offset,
      terminalFade:rules.fade,reentryDistance:rules.reentry,collisionOpacity:rules.collisionOpacity};
  });
}

/** @param {ScheduledActor} actor @param {number} clock */
export function commuteDistance(actor,clock) {
  const {times,period,duration}=actor.timetable;
  const t=((actor.start+actor.direction*clock)%period+period)%period;
  if(t>duration) return null;
  let a=0,b=times.length-1;
  while(b-a>1) {
    const m=(a+b)>>1;
    if(times[m].time<t) a=m;else b=m;
  }
  const p=times[a],q=times[b];
  return mix(p.distance,q.distance,(t-p.time)/(q.time-p.time));
}

/** @param {Template[]} templates @param {string} mode @param {()=>number} random
 * @param {number[]|null} spawn @param {number} countdown @param {number|null} heading */
export function scheduleCommute(templates,mode,random,spawn,countdown,heading) {
  /** @type {ScheduledActor[]} */
  const actors=[];
  if(mode==='off') return actors;
  /** @param {ScheduledActor} actor */
  function clearStart(actor) {
    if(!spawn) return true;
    for(let t=-countdown;t<=2;t+=.25) {
      const d=commuteDistance(actor,t);
      if(d===null) continue;
      const [x,,z]=offsetVertex(courseFrame(actor.path,d),actor.offset,0);
      const dx=x-spawn[0],dz=z-spawn[2],range=Math.hypot(dx,dz);
      if(range<rules.spawnRadius+actor.speed*.125 || t===-countdown && heading!==null &&
        range<rules.sight && dx*Math.cos(heading)+dz*Math.sin(heading)>range*rules.sightDot) return false;
    }
    return true;
  }
  for(const line of templates) {
    const count=line.counts[mode==='rush'?2:mode==='standard'?1:0];
    const flip=random()<.5?1:-1;
    for(const sign of [1,-1]) {
      const direction=sign*flip,n=sign===1?Math.ceil(count/2):Math.floor(count/2);
      if(!n) continue;
      const period=line.timetable.period,spacing=period/n,phase=random()*period;
      let previous=-Infinity;
      for(let i=0;i<n;i++) {
        // Short platoons alternate with open stretches. Shuttles have a
        // minimum time headway longer than the entire stop.
        const paired=i%3===1 && line.halfW<.5 && random()<(mode==='rush'?.86:.38);
        const clock=paired?previous+rules.groupSpacing/line.speed:
          phase+spacing*(i+(random()-.5)*rules.spacingJitter);
        previous=clock;
        const actor={...line,direction,offset:direction*line.lane,start:clock%period};
        if(clearStart(actor)) actors.push(actor);
      }
    }
  }
  return actors;
}
