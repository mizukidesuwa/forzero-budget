// @ts-check
import { districtReplayRules } from '../data/district-replay.js';
import { onlineChaseRules } from '../data/modes.js';

/** @typedef {import('../replay/district-replay.js').DistrictRound} ReplayRound */
/** @typedef {import('../replay/district-replay.js').DistrictResult} ReplayResult */
/** @typedef {Omit<ReplayRound, 'chase' | 'results'> & {replayMap?:ReplayRound['map'],
 * results:readonly {ms:number | null,retired?:boolean}[],
 * chase:{hunterId:string,durationMs:number,caught:Record<string,number>}}} ChaseRound */
/** @typedef {{format:string,matchId:string,phase:string,route:{campus:string,mapRevision:string},
 * round:ChaseRound | null,history:ChaseRound[],players:ReplayResult['participants'],
 * standing:ReplayResult['standing'],winners:ReplayResult['winners']}} ChaseRoom */

/** @param {ChaseRoom} state */
export function chaseReplayState(state) {
  const fallbackMap = { mapId:state.route.campus,mapRevision:state.route.mapRevision };
  const scene = { ...(state.round?.replayMap ?? fallbackMap), rulesRevision:districtReplayRules.chaseRulesRevision };
  /** @param {ChaseRound} round @returns {ReplayRound} */
  const normalize = round => ({
    ...round, map:round.replayMap ?? fallbackMap,
    chase:{ ...round.chase, events:Object.entries(round.chase.caught ?? {})
      .map(([actorId,ms]) => ({ type:'catch',actorId,ms })).sort((a,b) => a.ms-b.ms) },
  });
  const history = state.history.map(normalize);
  const complete = history.length === onlineChaseRules.rounds && state.history.every(round => round.results.every(row => !row.retired));
  /** @type {ReplayResult | null} */
  const result = state.phase==='done' && history.length ? {
    matchId:state.matchId,mode:'chase',scene,participants:state.players,rounds:history,
    endReason:complete?'completed':'retired',standing:state.standing,winners:state.winners,
  } : null;
  return { ...state,history,round:state.round ? normalize(state.round) : null,districtScene:scene,districtResult:result };
}
