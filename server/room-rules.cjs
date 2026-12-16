// @ts-check
const {randomBytes,randomInt}=require('node:crypto');
const tuning190=require('./tuning-190.cjs');
const {ROOM_ROUNDS,ALL_ROUND_VEHICLES,canChangeRoomPhase,ONLINE_CHASE_RULES,DISTRICT_CHASE_RULES,isChaseFormat,workshopDurationMs}=require('./shared-rules.cjs');
const {districtChaseResults,tallyDistrictChase}=require('./district-chase.cjs');
/**
 * @typedef {import('../src/data/shared-rules.cjs').RoomPhase} RoomPhase
 * @typedef {import('../src/data/shared-rules.cjs').RoomFormat} RoomFormat
 * @typedef {import('./district-chase.cjs').Rider} Rider
 * @typedef {import('./district-chase.cjs').Standing} Standing
 * @typedef {import('./district-chase.cjs').DistrictChaseRound} DistrictChase
 * @typedef {typeof ALL_ROUND_VEHICLES[number]} Vehicle
 * @typedef {Record<string,string>} Parts
 * @typedef {Rider & {vehicle:Vehicle, bike:Parts, tuning?:Parts, tunings?:Partial<Record<Vehicle,Parts>>,
 *   ready:boolean, roundIdentity?:boolean, stream?:{destroyed?:boolean,writableEnded?:boolean}|null}} Player
 * @typedef {{id:string,ms:number|null,retired?:boolean,won?:boolean,role?:'hunter'|'runner',
 *   caughtAt?:number|null,survived?:boolean}} Result
 * @typedef {{hunterId:string, headStartMs:number,durationMs:number,caught:Record<string,number>,
 *   settledReason:'timeout'|'sweep'|null, cloaks:Record<string,{until:number,readyAt:number}>}} Chase
 * @typedef {{number:number,id:string,poseNumber:number,goAt:number,deadline:number,trafficSeed:number,
 *   trafficMinute:number,windSeed:number,windMode:string,budget:number|null,blindSeed:number|null,
 *   replayMap?:{mapId:string,mapRevision:string},chase?:Chase|DistrictChase,results:Result[],
 *   builds:Record<string,{vehicle:Vehicle,parts:Parts,usedStock?:boolean}>}} Round
 * @typedef {{vehicleRule:Vehicle|'any',budgetRule?:import('../src/data/tuning-190.cjs').RoomBudgetRule,
 *   budget?:string,blind?:boolean,allowIllegalParts?:boolean,phase:RoomPhase,round:Round|null,
 *   tuning:{seconds:number,endsAt:number,seed:number,budget:number|null}|null}} RoomSettings
 * @typedef {RoomSettings & {matchId:string,roundSerial:number,format:RoomFormat,windMode:string,tuningSeconds:number,
 *   players:Map<string,Player>,roster:Rider[],history:Round[],standing:Standing[],winners:string[],
 *   route:{campus:string,mapRevision:string,networkRevision?:string,raceMetres?:number},districtRules?:typeof DISTRICT_CHASE_RULES}} Room
 * @typedef {'escaped'|'caught'|'timeout'|'retired'} DistrictResult
 */

/** @param {Pick<Room,'phase'>} room @param {RoomPhase} next */
function changeRoomPhase(room, next) {
  if (!canChangeRoomPhase(room.phase, next)) throw new Error('Invalid room transition ' + room.phase + ' -> ' + next);
  room.phase = next;
}

/** @param {{stream?: {destroyed?: boolean, writableEnded?: boolean} | null}} player */
function roomPlayerOnline({stream}) {
  return Boolean(stream && !stream.destroyed && !stream.writableEnded);
}

/** @param {{players: Map<string, Parameters<typeof roomPlayerOnline>[0]>}} room */
function roomRosterOnline(room) {
  return room.players.size >= 2 && [...room.players.values()].every(roomPlayerOnline);
}

/** @param {Room} room */
function lockRoomVehicle(room) {
  if (room.format === 'triathlon') {
    room.vehicleRule = ALL_ROUND_VEHICLES[Math.min(room.history.length, ALL_ROUND_VEHICLES.length - 1)];
  }
}

/** @param {Pick<Room,'vehicleRule'>} room @param {Player} player @returns {Vehicle} */
function roomVehicle(room,player) {
  return room.vehicleRule==='any'?player.vehicle:room.vehicleRule;
}

/** @param {RoomSettings} room @param {Player} player */
function roomParts(room,player) {
  const vehicle=roomVehicle(room,player);
  return vehicle==='bike'?player.bike:player.tunings?.[vehicle]??player.tuning;
}

/** @param {RoomSettings} room @param {Player} player @returns {string} */
function roomBuildProblem(room,player) {
  return tuning190.roomBuildViolation(roomVehicle(room,player),roomParts(room,player),
    tuning190.currentRoomBudget(room),tuning190.roomAllowsIllegal(room));
}

/** @param {Room} room */
function roomBudgetProblems(room) {
  return [...room.players.values()].flatMap(player=>{
    const reason=roomBuildProblem(room,player);
    return reason?[{id:player.id,name:player.name,reason}]:[];
  });
}

/** @param {number} seed @param {unknown} policy */
function blindBudget(seed,policy) {
  const tiers=tuning190.blindBudgetTiers;
  const cap=tuning190.budgetLimit(policy)??tiers[tiers.length-1];
  const choices=tiers.filter(limit=>limit<=cap);
  return choices[(seed>>>0)%choices.length];
}

/** @param {Result} result @returns {result is import('./district-chase.cjs').DistrictResult} */
function isDistrictResult(result) {
  return typeof result.won === 'boolean' && typeof result.retired === 'boolean' && !!result.role;
}

/** @param {Room} room @returns {string[]} */
function tally(room) {
  if (room.format === DISTRICT_CHASE_RULES.format) {
    const history = room.history.map(round => {
      if (!round.results.every(isDistrictResult)) throw new Error('Missing district result');
      return {results:round.results};
    });
    const {standing,leaders} = tallyDistrictChase(room.roster,history);
    room.standing = standing;
    return leaders;
  }
  const totals = new Map(room.roster.map(({id,name})=>[id,{id,name,wins:0,points:0,finishes:0,time:0}]));
  if (room.format === 'chase') {
    for (const round of room.history) {
      const chase = round.chase;
      const caughtCount = chase ? Object.keys(chase.caught ?? {}).length : 0;
      const sweep = chase?.settledReason === 'sweep' && caughtCount > 0;
      for (const result of round.results) {
        const total = totals.get(result.id);
        if (!total || result.retired) continue;
        if (result.role === 'hunter') {
          total.points += caughtCount * ONLINE_CHASE_RULES.pointsPerCatch + (sweep ? ONLINE_CHASE_RULES.sweepBonus : 0);
          if (sweep) {
            total.wins += 1;
            total.finishes += 1;
            if (result.ms != null) total.time += result.ms;
          }
        } else if (result.survived) {
          total.points += ONLINE_CHASE_RULES.survivePoints;
          total.wins += 1;
          total.finishes += 1;
          total.time += result.ms ?? 0;
        } else if (result.caughtAt != null) {
          if (result.caughtAt >= ONLINE_CHASE_RULES.halfSurviveMs) total.points += ONLINE_CHASE_RULES.halfSurvivePoints;
          total.time += result.caughtAt;
        }
      }
    }
    /** @param {Standing} a @param {Standing} b */
    const comparePerformance = (a, b) => (b.points - a.points) || (b.wins - a.wins) || (b.finishes - a.finishes) || (a.time - b.time);
    /** @param {Standing} a @param {Standing} b */
    const compareDisplay = (a, b) => comparePerformance(a, b) || a.id.localeCompare(b.id);
    room.standing = [...totals.values()].sort(compareDisplay);
    return room.standing.filter(player => (player.points > 0 || player.finishes > 0) && comparePerformance(player, room.standing[0]) === 0).map(player => player.id);
  }
  for (const round of room.history) {
    const finishers = round.results.filter(/** @returns {result is Result & {ms:number}} */ result=>result.ms!==null).sort((a,b)=>a.ms-b.ms);
    let rank = 0;
    for (const [index,result] of finishers.entries()) {
      if (index && result.ms!==finishers[index-1].ms) rank = index;
      const total = totals.get(result.id);
      if (!total) throw new Error('Result outside room roster');
      total.finishes++;
      total.wins += Number(rank===0);
      total.points += room.roster.length-rank;
      total.time += result.ms;
    }
  }
  /** @param {Standing} a @param {Standing} b */
  const compare = (a,b) => {
    const wins = b.wins-a.wins, points = b.points-a.points;
    return ((room.format==='league'||room.format==='random'||room.format==='triathlon')?points||wins:wins||points) || b.finishes-a.finishes || a.time-b.time;
  };
  room.standing = [...totals.values()].sort(compare);
  return room.standing.filter(player=>player.finishes>0 && compare(player,room.standing[0])===0).map(player=>player.id);
}

/** @param {Room} room */
function settle(room) {
  if (room.phase!=='race' || !room.round || room.round.results.length<room.roster.length) return;
  room.history.push(room.round);
  const leaders = tally(room);
  const count = room.history.length;
  const remaining = (room.districtRules?.rounds ?? ROOM_ROUNDS[room.format])-count;
  const byWins = room.standing.map(player=>player.wins).sort((a,b)=>b-a);
  const clinched = room.format==='bo3' && byWins[0]>byWins[1]+remaining;
  const done = remaining===0 || clinched || room.players.size<2;
  changeRoomPhase(room, done ? 'done' : 'between');
  if (!done) lockRoomVehicle(room);
  room.winners = done ? leaders : [];
  for (const player of room.players.values()) player.ready = false;
}

/**
 * @param {Room} room
 * @param {DistrictResult} reason
 * @param {string} winnerId
 * @param {number} ms
 * @param {string | null} [retiredId]
 * @returns {boolean}
 */
function settleDistrictRound(room, reason, winnerId, ms, retiredId = null) {
  if (room.phase !== 'race' || room.format !== DISTRICT_CHASE_RULES.format || !room.round?.chase) return false;
  const chase = room.round.chase;
  if (!('events' in chase)) return false;
  if (reason === 'timeout') chase.events.push({ type: 'timeout', ms, actorId: winnerId });
  if (reason === 'retired' && retiredId) chase.events.push({ type: 'retire', ms, actorId: retiredId });
  chase.settledReason = reason;
  room.round.results = districtChaseResults(room.roster,chase.hunterId,winnerId,ms,retiredId);
  settle(room);
  return true;
}

/** @param {Room} room @param {boolean} [timedOut] */
function settleChaseRound(room, timedOut = false) {
  if (room.phase !== 'race' || !isChaseFormat(room.format) || !room.round?.chase) return false;
  const chase = room.round.chase;
  if (room.format === DISTRICT_CHASE_RULES.format) {
    return settleDistrictRound(room,timedOut?'timeout':'caught',chase.hunterId,
      timedOut?chase.durationMs:Object.values(chase.caught)[0]);
  }
  chase.settledReason = timedOut ? 'timeout' : 'sweep';
  const retiredSet = new Set(room.round.results.filter(r => r.retired || r.ms === null).map(r => r.id));
  const caughtEntries = Object.values(chase.caught);
  const maxCatchMs = caughtEntries.length ? Math.max(...caughtEntries) : null;
  room.round.results = room.roster.map(({ id }) => {
    const role = id === chase.hunterId ? 'hunter' : 'runner';
    const caughtAt = chase.caught[id] ?? null;
    if (retiredSet.has(id)) {
      return { id, role, caughtAt, ms: null, retired: true, survived: false };
    }
    if (role === 'hunter') {
      return { id, role, caughtAt: null, ms: timedOut ? null : maxCatchMs, survived: false };
    }
    const survived = caughtAt === null;
    return { id, role, caughtAt, ms: survived ? chase.durationMs : caughtAt, survived };
  });
  settle(room);
  return true;
}

/** @param {Room} room @param {string} hunterId @param {string} targetId @param {number} ms */
function tagChaseRunner(room, hunterId, targetId, ms) {
  if (room.phase !== 'race' || !isChaseFormat(room.format) || !room.round?.chase) return false;
  const chase = room.round.chase;
  if (chase.hunterId !== hunterId || targetId === hunterId) return false;
  if (!room.roster.some(player => player.id === targetId)) return false;
  const retiredSet = new Set(room.round.results.filter(r => r.retired || r.ms === null).map(r => r.id));
  if (retiredSet.has(targetId) || retiredSet.has(hunterId)) return false;
  if (chase.caught[targetId] !== undefined) return false;
  chase.caught[targetId] = ms;
  if ('events' in chase) chase.events.push({ type: 'catch', ms, actorId: hunterId, targetId });
  const activeRunners = room.roster.filter(player => player.id !== chase.hunterId && !retiredSet.has(player.id));
  if (activeRunners.every(player => chase.caught[player.id] !== undefined)) {
    settleChaseRound(room, false);
  }
  return true;
}

/** @param {Room} room @param {string} id */
function retire(room,id) {
  if (room.phase!=='race'||!room.round||room.round.results.some(result=>result.id===id)) return;
  if (room.format===DISTRICT_CHASE_RULES.format && room.round?.chase) {
    if (!room.roster.some(player=>player.id===id)) return;
    const opponent = room.roster.find(player=>player.id!==id);
    if (opponent) {
      const elapsed = Math.max(0,Math.min(room.round.chase.durationMs,Date.now()-room.round.goAt));
      settleDistrictRound(room,'retired',opponent.id,elapsed,id);
    }
    return;
  }
  if (room.format === 'chase' && room.round?.chase) {
    room.round.results.push({ id, ms: null, retired: true });
    const chase = room.round.chase;
    const retiredSet = new Set(room.round.results.filter(r => r.retired || r.ms === null).map(r => r.id));
    if (id === chase.hunterId) {
      settleChaseRound(room, true);
      return;
    }
    const activeRunners = room.roster.filter(player => player.id !== chase.hunterId && !retiredSet.has(player.id));
    if (!activeRunners.length || activeRunners.every(player => chase.caught[player.id] !== undefined)) {
      settleChaseRound(room, false);
    }
    return;
  }
  room.round.results.push({id,ms:null});
  settle(room);
}

/** @param {Room} room @param {number} now */
function beginTuning(room,now) {
  if (!canChangeRoomPhase(room.phase,'tuning')) return false;
  if (room.phase==='lobby' || !room.roster?.length) room.roster = [...room.players.values()].map(({id,name})=>({id,name}));
  lockRoomVehicle(room);
  const rule=tuning190.roomBudgetSelection(room);
  const seconds = room.tuningSeconds || (rule.mode==='random'?tuning190.defaultRandomTuningSeconds:0);
  const seed=randomBytes(4).readUInt32LE();
  const budget=rule.mode==='random'
    ? (room.budgetRule ? randomInt(rule.min,rule.max+1) : blindBudget(seed,room.budget))
    : tuning190.currentRoomBudget(room);
  room.tuning = {seconds,endsAt:now+seconds*1000,seed,budget};
  room.round = null;
  changeRoomPhase(room,'tuning');
  for (const player of room.players.values()) player.ready = false;
  return true;
}

/** @param {Room} room @param {number} now */
function tuningDeadlineReached(room,now) {
  return room.phase==='tuning' && !!room.tuning && Number.isFinite(room.tuning.endsAt) && now>=room.tuning.endsAt;
}

/**
 * @param {{ format: string, phase: string, roster?: { id: string }[], players: Map<string, { id: string }>,
 *   history: { chase?: { hunterId: string } }[] }} room
 * @param {{ id: string }[]} [roster]
 * @returns {string | null}
 */
function nextChaseHunterId(room, roster = room.roster?.length ? room.roster : [...room.players.values()]) {
  if (!isChaseFormat(room.format) || room.phase === 'done') return null;
  const previous = roster.findIndex(player => player.id === room.history.at(-1)?.chase?.hunterId);
  for (let offset = 1; offset <= roster.length; offset++) {
    const { id } = roster[(previous + offset) % roster.length];
    if (room.players.has(id)) return id;
  }
  return null;
}

/** @param {Room} room @param {number} now @returns {{kind: 'connections' | 'budget' | 'phase', message: string} | null} */
function beginRoomRound(room,now) {
  if (!canChangeRoomPhase(room.phase,'race')) return {kind:'phase',message:'当前无法发车。'};
  const players = [...room.players.values()];
  const roster = room.phase==='lobby' || !room.roster?.length || room.history.length===0
    ? players.map(({id,name})=>({id,name})) : room.roster;
  const isChase = isChaseFormat(room.format);
  const district = room.format === DISTRICT_CHASE_RULES.format;
  const chaseRules = district ? room.districtRules ?? DISTRICT_CHASE_RULES : ONLINE_CHASE_RULES;
  const hunterId = nextChaseHunterId(room,roster);
  if (!roomRosterOnline(room) || (district && players.length!==(room.districtRules ?? DISTRICT_CHASE_RULES).players) ||
      (isChase && (!hunterId || !roster.some(({id})=>id!==hunterId&&room.players.has(id))))) {
    return {kind:'connections',message:'等待骑手重连后再发车。'};
  }
  lockRoomVehicle(room);
  const expiry=tuningDeadlineReached(room,now);
  const blocked=roomBudgetProblems(room);
  if(blocked.length && !expiry) {
    return {kind:'budget',message:blocked.map(({name,reason})=>name+'：'+reason).join('；')};
  }
  const blockedPlayers=new Set(blocked.map(({id})=>id));
  room.roster = roster;
  const budget=tuning190.currentRoomBudget(room);
  const blindSeed=tuning190.roomBudgetSelection(room).mode==='random'?room.tuning?.seed??null:null;
  room.tuning = null;
  const goAt = now+5000;
  const number = room.history.length+1;
  room.roundSerial = (room.roundSerial ?? 0) + 1;
  const poseNumber = players.every(player=>player.roundIdentity) ? room.roundSerial & 0xffff : number;
  room.round = {number,id:`${room.matchId}:${number}`,poseNumber,goAt,deadline:goAt+(isChase?chaseRules.durationMs:room.route?.networkRevision?workshopDurationMs(room.route.raceMetres):20*60_000),
    trafficSeed:randomBytes(4).readUInt32LE(),
    trafficMinute:new Date(goAt).getHours()*60+new Date(goAt).getMinutes(),
    windSeed:randomBytes(4).readUInt32LE(),windMode:room.windMode,budget,blindSeed,
    ...(isChase && hunterId ? {
      ...(district ? {} : { replayMap:{ mapId:room.route.campus,mapRevision:room.route.mapRevision } }),
      chase: {
        hunterId,
        headStartMs: chaseRules.headStartMs,
        durationMs: chaseRules.durationMs,
        caught: {},
        settledReason: null,
        ...(district ? {trigger:null,exit:null,events:[]} : {cloaks:{}}),
      },
    } : {}),
    builds:Object.fromEntries(players.map(player=>{
      const vehicle=roomVehicle(room,player);
      const usedStock=expiry&&(!player.ready||blockedPlayers.has(player.id));
      return [player.id,{vehicle,parts:tuning190.sanitize(vehicle,usedStock?null:roomParts(room,player)),
        ...(usedStock&&{usedStock:true})}];
    })),
    results:room.roster.filter(player=>!room.players.has(player.id)).map(({id})=>isChase?{id,ms:null,retired:true}:{id,ms:null})};
  changeRoomPhase(room,'race');
  return null;
}

module.exports = {changeRoomPhase,ROOM_ROUNDS,ALL_ROUND_VEHICLES,ONLINE_CHASE_RULES,lockRoomVehicle,tally,settle,settleChaseRound,settleDistrictRound,tagChaseRunner,retire,beginTuning,beginRoomRound,nextChaseHunterId,
  roomVehicle,roomParts,roomBuildProblem,roomBudgetProblems,tuningDeadlineReached,roomPlayerOnline,roomRosterOnline};
