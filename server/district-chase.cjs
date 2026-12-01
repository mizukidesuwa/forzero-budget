// @ts-check
const { districtChaseZoneAt, districtSceneReference } = require('./shared-rules.cjs');

/** @typedef {{id: string, name: string}} Rider */
/** @typedef {{id: string, role: 'hunter' | 'runner', ms: number | null, won: boolean, retired: boolean}} DistrictResult */
/** @typedef {Rider & {wins: number, points: number, finishes: number, time: number}} Standing */
/** @typedef {import('../src/data/district-scenes.cjs').DistrictScene} DistrictScene */
/** @typedef {{type: 'trigger' | 'escape' | 'catch' | 'timeout' | 'retire', ms: number, actorId: string, targetId?: string, zoneId?: string}} DistrictEvent */
/** @typedef {{hunterId: string, headStartMs: number, durationMs: number, caught: Record<string, number>, settledReason: string | null,
 * trigger: {id: string, ms: number} | null, exit: {id: string, ms: number} | null, events: DistrictEvent[]}} DistrictChaseRound */
/** @typedef {{id: string, number: number, goAt: number, deadline: number, chase: DistrictChaseRound, results: readonly DistrictResult[]}} DistrictRound */

/**
 * @param {Readonly<DistrictScene>} scene
 * @param {DistrictRound} round
 * @param {readonly Rider[]} roster
 * @param {string} actorId
 * @param {{zoneId?: string, x?: number, z?: number}} sample
 * @param {number} now
 */
function districtZoneEvent(scene, round, roster, actorId, sample, now) {
  const { chase, goAt, deadline } = round;
  if (chase.hunterId === actorId || !roster.some(player => player.id === actorId)) {
    return { error: '只有逃跑者可以触发区域或撤离。', status: 403 };
  }
  if (now < goAt || now >= deadline) return { error: '当前不可触发区域或撤离。', status: 409 };
  const kind = scene.zones.find(zone => zone.id === sample.zoneId)?.kind;
  const zone = kind && districtChaseZoneAt(scene, sample.x ?? NaN, sample.z ?? NaN, kind);
  if (!zone || zone.id !== sample.zoneId) return { error: '当前位置未进入该区域。', status: 400 };
  if (zone.kind === 'exit' && !chase.trigger) return { error: '先经过任一触发区，再前往出口。', status: 409 };
  if (zone.kind === 'trigger' && chase.trigger) return {};
  /** @type {DistrictEvent} */
  const event = { type: zone.kind === 'trigger' ? 'trigger' : 'escape', ms: now - goAt, actorId, zoneId: zone.id };
  return { event, marker: { id: zone.id, ms: event.ms } };
}

/**
 * @param {{matchId: string, phase: string, districtScene?: Readonly<DistrictScene>, districtRules?: {rounds: number},
 *   roster: readonly Rider[], history: readonly DistrictRound[], standing: readonly Standing[], winners: readonly string[]}} room
 */
function districtMatchResult(room) {
  if (room.phase !== 'done' || !room.districtScene || !room.districtRules || !room.history.length) return null;
  const endReason = room.history.length < room.districtRules.rounds || room.history.some(round => round.chase.settledReason === 'retired')
    ? 'retired' : 'completed';
  return {
    matchId: room.matchId,
    scene: districtSceneReference(room.districtScene),
    participants: room.roster.map(({ id, name }) => ({ id, name })),
    rounds: room.history.map(({ id, number, goAt, chase, results }) => ({ id, number, goAt, chase, results })),
    standing: room.standing,
    winners: room.winners,
    endReason,
  };
}

/**
 * @param {readonly Rider[]} roster
 * @param {string} hunterId
 * @param {string} winnerId
 * @param {number} ms
 * @param {string | null} retiredId
 * @returns {DistrictResult[]}
 */
function districtChaseResults(roster,hunterId,winnerId,ms,retiredId) {
  return roster.map(({id})=>({
    id, role:id===hunterId?'hunter':'runner', ms:id===retiredId?null:ms,
    won:id===winnerId, retired:id===retiredId,
  }));
}

/**
 * @param {readonly Rider[]} roster
 * @param {readonly {results: readonly DistrictResult[]}[]} history
 * @returns {{standing: Standing[], leaders: string[]}}
 */
function tallyDistrictChase(roster,history) {
  const totals = new Map(roster.map(({id,name})=>[id,{id,name,wins:0,points:0,finishes:0,time:0}]));
  for (const round of history) {
    for (const result of round.results) {
      const total = totals.get(result.id);
      if (!total || !result.won) continue;
      total.wins++;
      total.points++;
      total.finishes++;
      total.time += result.ms ?? 0;
    }
  }
  const standing = [...totals.values()].sort((a,b)=>b.wins-a.wins);
  const leaders = standing.filter(player=>player.wins>0&&player.wins===standing[0].wins).map(player=>player.id);
  return {standing,leaders};
}

module.exports = {districtChaseResults,tallyDistrictChase,districtZoneEvent,districtMatchResult};
