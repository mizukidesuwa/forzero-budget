import { londonTraffic, trafficRules } from '../data/traffic.js';
import { clamp, randomSource } from '../core/math.js';
import { getActiveCampus, getPreferences, worldState } from '../core/state.js';
import { commuteDistance,scheduleCommute } from './commute.js';
import { commuteRules,trafficAtMinute } from '../data/commute.js';
import { trafficSources, courseFrame, offsetVertex } from './geometry.js';
import { getCampusProvider } from './registry.js';

export function trafficPosition(actor, time) {
  const { path, start, speed, direction, offset, reentryDistance = 0, terminalFade } = actor;
  const cycle = path.length + reentryDistance;
  const distance=actor.timetable?commuteDistance(actor,time):wrapDistance(start+direction*speed*time,cycle);
  if(distance===null || distance>=path.length) return null;
  const frame = courseFrame(path, distance, actor.loop);
  const opacity = terminalFade ? clamp(Math.min(distance, path.length - distance) / terminalFade, 0, 1) : 1;
  return { frame, point: offsetVertex(frame, offset, .042), opacity,
    pedal:actor.pedalModel && Math.floor(distance/commuteRules.pedalMeters)%2===1 };
}

// Physics advances traffic on a fixed clock. Keep the last pose for each actor
// so rendering the same clock value does not repeat the path-frame calculation.
// The uncached function above remains the public pure calculation used when a
// caller needs an independent pose object.
const trafficPoseCache = new WeakMap();

export function cachedTrafficPosition(actor, time) {
  const { path, start, speed, direction, offset, reentryDistance = 0, terminalFade, loop } = actor;
  const cached = trafficPoseCache.get(actor);
  if (cached && cached.time === time && cached.path === path && cached.start === start &&
      cached.speed === speed && cached.direction === direction && cached.offset === offset &&
      cached.reentryDistance === reentryDistance && cached.terminalFade === terminalFade &&
      cached.loop === loop) return cached.pose;
  const pose = trafficPosition(actor, time);
  trafficPoseCache.set(actor, {
    time, path, start, speed, direction, offset, reentryDistance, terminalFade, loop, pose,
  });
  return pose;
}

// Index each formation on a fixed half-second boundary. Expand each
// indexed point by the maximum displacement until the next boundary,
// including the invisible part of an open route's return. Always check
// exact pose, height and collision at the original physics clock.
const buckets=new WeakMap();
export function trafficCandidates(actors,time,x,z,radius) {
  if(!actors?.length || actors.length<commuteRules.near || !Number.isFinite(time)) return actors;
  const {cellSize,bucketSeconds,guard}=commuteRules;
  const tick=Math.floor(time/bucketSeconds);
  let state=buckets.get(actors);
  if(state?.tick!==tick || state.size!==actors.length) {
    const grid=new Map();
    for(let i=0;i<actors.length;i++) {
      const actor=actors[i],t=tick*bucketSeconds;
      // Some legacy routes wrap directly from the last point to the
      // first. Index both sides of that discontinuity for this time bucket.
      const pose=cachedTrafficPosition(actor,t);
      const wraps=!actor.timetable && !actor.reentryDistance &&
        Math.floor((actor.start+t*actor.direction*actor.speed)/actor.path.length)!==
        Math.floor((actor.start+(t+bucketSeconds)*actor.direction*actor.speed)/actor.path.length);
      let first;
      const add=entry=>{
        if(!entry) return;
        const key=Math.floor(entry.point[0]/cellSize)*4096+Math.floor(entry.point[2]/cellSize);
        if(key===first) return;
        first=key;
        if(!grid.has(key)) grid.set(key,[]);
        grid.get(key).push(i);
      };
      add(pose);
      if(!pose || wraps) add(cachedTrafficPosition(actor,t+bucketSeconds));
    }
    state={tick,size:actors.length,grid,lookups:new Map()};buckets.set(actors,state);
  }
  const lo=Math.floor((x-radius-guard)/cellSize),hi=Math.floor((x+radius+guard)/cellSize);
  const top=Math.floor((z-radius-guard)/cellSize),bottom=Math.floor((z+radius+guard)/cellSize);
  const key=lo+','+hi+','+top+','+bottom;
  let list=state.lookups.get(key);
  if(!list) {
    const found=[];
    for(let i=lo;i<=hi;i++) for(let j=top;j<=bottom;j++) {
      const group=state.grid.get(i*4096+j);
      if(group) found.push(...group);
    }
    list=[...new Set(found)].sort((a,b)=>a-b).map(i=>actors[i]);
    state.lookups.set(key,list);
  }
  return list;
}

const wrapDistance = (distance, cycle) => ((distance % cycle) + cycle) % cycle;

export function knownTraffic(mode) {
  return mode === 'off' || mode === 'standard' || mode==='rush' ? mode : 'sparse';
}

export function knownTrafficPreference(value) {
  return value==='auto'?'auto':knownTraffic(value);
}

// Only live input reads wall time. Fixed-step simulation and replay consume
// a frozen mode, including rooms created with the host's local time.
let sampledMinute=-1,localDensity;
export function liveTraffic(value) {
  if(value!=='auto') return knownTraffic(value);
  const minute=Math.floor(Date.now()/60000);
  if(minute!==sampledMinute) {
    const clock=new Date(minute*60000);
    localDensity=trafficAtMinute(clock.getHours()*60+clock.getMinutes());
    sampledMinute=minute;
  }
  return localDensity;
}

export function trafficSeedFor(event, round) {
  if (round) return round.trafficSeed ?? (event.id + ':' + round.goAt);
  if (event?.seed) return event.seed;
  const variant = event?.variant
    ? `${event.variant.direction ?? 'forward'}:${event.variant.laps ?? 1}`
    : 'forward:1';
  const environment = event?.environment;
  const weather = environment?.weather ?? 'day';
  const wind = environment
    ? `${Number(environment.speed ?? 0).toFixed(1)}@${Number(environment.angle ?? 0).toFixed(3)}`
    : 'none';
  return [trafficRules.seedPrefix, trafficRules.seedVersion, event?.campus ?? 'unknown', event?.id ?? 'course', variant, weather, wind].join(':');
}

/** @param {number[] | null} [spawn] @param {number | null} [heading] */
export function makeTrafficFormation(actors, mode, seed, spawn = null, countdown = 3, heading = null) {
  if (mode === 'off') return [];
  let hash = 2166136261;
  for (const ch of String(seed)) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  const random = randomSource(hash >>> 0);
  const parkPath = getCampusProvider('shunde')?.parkPath ?? null;
  const groups = new Map(), lineup = [],scheduled=[];
  for (const actor of actors) {
    if(actor.timetable) { scheduled.push(actor); continue; }
    if (!groups.has(actor.path)) groups.set(actor.path, []);
    groups.get(actor.path).push(actor);
  }
  for (const [path, pool] of groups) {
    const park = Boolean(parkPath && path === parkPath);
    const { formation, reentryDistance = 0 } = pool[0];
    const cycle = path.length + reentryDistance;
    const cap = mode==='rush'?pool.length:formation?.[mode] ?? (park ? (mode === 'standard' ? 5 : 3) : (mode === 'standard' ? 7 : 4));
    const count = Math.min(cap, pool.length);
    const speedByDirection = {
      1: pool[0].speed * (.86 + random() * .25),
      '-1': pool[0].speed * (.86 + random() * .25),
    };
    const placed = [];
    let busCount = 0;
    const firstDirection = random() < .5 ? -1 : 1;
    for (let i = 0; i < count; i++) {
      const pair = !formation && i % 3 === 1 && (mode === 'standard' || random() < .38);
      const leader = pair ? placed.at(-1) : null;
      const direction = leader?.direction ?? (i % 2 ? -firstDirection : firstDirection);
      const available = pool.filter(actor =>
        actor.direction === direction && (actor.kind !== 'bus' || busCount < londonTraffic.busesPerRoute));
      if (!available.length) continue;
      const pick = available[Math.floor(random() * available.length)];
      const speed = speedByDirection[direction];
      for (let tries = 0; tries < 30; tries++) {
        const ahead = leader && tries === 0 ? leader.start + direction * (park ? 29 : 22) : random() * cycle;
        const start = wrapDistance(ahead, cycle);
        const actor = { ...pick, direction, start, speed };
        if (placed.some(other => {
          if (direction !== other.direction) return false;
          const gap = Math.abs(start - other.start);
          return Math.min(gap, cycle - gap) < (formation?.gap ?? (park ? 27 : 20));
        })) continue;
        if (spawn) {
          let blocked = false;
          for (let t = -countdown; t <= 2; t += .25) {
            const pose = trafficPosition(actor, t);
            if (!pose) continue;
            const dx = pose.point[0] - spawn[0], dz = pose.point[2] - spawn[2];
            const range = Math.hypot(dx, dz);
            if (range < 28 + speed * .125 || (t === -countdown && formation && heading !== null &&
                range < formation.sightDistance && dx * Math.cos(heading) + dz * Math.sin(heading) > range * formation.sightDot)) {
              blocked = true;
              break;
            }
          }
          if (blocked) continue;
        }
        placed.push(actor);
        if (actor.kind === 'bus') busCount++;
        break;
      }
    }
    lineup.push(...placed);
  }
  return lineup.concat(scheduleCommute(scheduled,mode,random,spawn,countdown,heading));
}

export function trialTraffic(trial) {
  if ((trial.rideEnvironment || trial.phase !== 'free') && trial.raceTraffic) return trial.raceTraffic;
  const session = worldState.onlineRoom;
  const prefs = getPreferences();
  const mode = liveTraffic(session ? session.state.traffic : prefs?.traffic);
  const activeCampus = getActiveCampus();
  const revision = worldState.trafficSceneRevision;
  const cache = trial.freeTraffic;
  const sameScene=cache?.campus===activeCampus && cache.revision===revision;
  const auto=!session && prefs?.traffic==='auto';
  const time=trial.freeClock??0;
  if(sameScene && cache.mode===mode && cache.auto===auto) {
    if(!cache.incoming || Math.abs(time-cache.checked)<commuteRules.transitionSeconds) return cache;
  } else if(auto && sameScene && cache.auto) {
    cache.incoming=makeTrafficFormation(trafficSources(),mode,'free:'+activeCampus);
    cache.outgoing=cache.vehicles;
    cache.admitted=[];
    cache.mode=mode;
  } else return trial.freeTraffic={
    mode,campus:activeCampus,revision,auto,
    vehicles:makeTrafficFormation(trafficSources(),mode,'free:'+activeCampus),
  };
  // Keep close traffic on its current trajectory, and introduce the next
  // timetable at a distance so a period change cannot spawn a car on the rider.
  const [x,,z]=trial.rider.position;
  const near=actor=>{
    const p=cachedTrafficPosition(actor,time)?.point;
    return p && Math.hypot(p[0]-x,p[2]-z)<commuteRules.transitionRange;
  };
  cache.checked=time;
  cache.outgoing=cache.outgoing.filter(near);
  const waiting=[];
  for(const actor of cache.incoming) (near(actor)?waiting:cache.admitted).push(actor);
  cache.vehicles=cache.outgoing.concat(cache.admitted);
  cache.incoming=cache.outgoing.length || waiting.length?waiting:null;
  return cache;
}

export function stageRaceTraffic(trial, environment = null) {
  const session = worldState.onlineRoom;
  const prefs = getPreferences();
  const mode = environment?.trafficMode ?? liveTraffic(session ? session.state.traffic : prefs?.traffic);
  const seed = environment?.trafficSeed ?? trafficSeedFor(trial.event, session?.state.round);
  trial.trafficElapsed = 0;
  trial.raceTraffic = {
    mode, seed,
    vehicles: makeTrafficFormation(trafficSources(), mode, seed, trial.rider.position, trial.countdown, trial.rider.heading),
  };
}

export function raceTrafficTime(trial) {
  if (trial.phase === 'count') return -trial.countdown;
  return trial.phase === 'free' ? trial.freeClock : trial.trafficElapsed ?? 0;
}
