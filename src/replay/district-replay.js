// @ts-check
import { districtReplayRules as rules } from '../data/district-replay.js';

/** @typedef {{before: number, after: number, serverNow: number}} ClockSample */
/** @typedef {[localMs: number, x: number, y: number, z: number]} LocalSample */
/** @typedef {{matchId: string, roundId: string, participantId: string, disabled: boolean, interrupted: boolean,
 *   open: ClockSample | null, close: ClockSample | null, samples: LocalSample[]}} RecordedRound */
/** @typedef {{id: string, name: string}} Rider */
/** @typedef {{type: string, ms: number, actorId: string, zoneId?: string}} RoundEvent */
/** @typedef {{mapId:string, mapRevision:string, rulesRevision:string}} ReplayVenue */
/** @typedef {{id: string, number: number, goAt?: number | null, deadline?: number,
 *   map?: Pick<ReplayVenue, 'mapId' | 'mapRevision'>,
 *   chase: {hunterId: string, durationMs: number, events: readonly RoundEvent[]},
 *   results: readonly {ms: number | null}[]}} DistrictRound */
/** @typedef {{matchId: string, mode?: 'chase', scene: ReplayVenue, participants: readonly Rider[],
 *   rounds: readonly DistrictRound[], standing?: readonly unknown[], winners?: readonly string[], endReason: 'completed' | 'retired' | 'unconfirmed'}} DistrictResult */

/** @param {ClockSample | null} sample */
function clockOffset(sample) {
  if (!sample || ![sample.before,sample.after,sample.serverNow].every(Number.isFinite) ||
      sample.before < 0 || sample.after < sample.before) return null;
  return { rtt: sample.after - sample.before, offset: sample.serverNow - (sample.before + sample.after) / 2 };
}

/** @param {RecordedRound} track */
export function districtClockEvidence(track) {
  const first = track.samples[0]?.[0], last = track.samples.at(-1)?.[0];
  const opened = clockOffset(track.open), closed = clockOffset(track.close);
  const covered = first !== undefined && last !== undefined && track.open && track.close &&
    track.open.after <= first && last <= track.close.before && track.open.after <= track.close.before;
  const errorMs = opened && closed ? Math.max(opened.rtt,closed.rtt) / 2 + Math.abs(closed.offset-opened.offset) : null;
  const reason = track.interrupted ? 'clock-interrupted' : !covered || !opened || !closed ? 'clock-evidence-missing'
    : errorMs !== null && errorMs > rules.alignmentToleranceMs ? 'clock-error-exceeded' : null;
  return { errorMs, reason, offset: reason ? null : opened?.offset ?? null, open: track.open, close: track.close };
}

/** @param {unknown} input @param {string} matchId @param {string} roundId @param {string} participantId @returns {RecordedRound | null} */
export function readDistrictRoundTrack(input, matchId, roundId, participantId) {
  if (!input || typeof input !== 'object') return null;
  const track = /** @type {RecordedRound} */ (input);
  if (track.matchId!==matchId || track.roundId!==roundId || track.participantId!==participantId ||
      typeof track.disabled!=='boolean' || typeof track.interrupted!=='boolean' || !Array.isArray(track.samples) ||
      track.samples.length>rules.maxSamples || (track.disabled && track.samples.length)) return null;
  let previous = -1, first = null;
  for (const row of track.samples) {
    if (!Array.isArray(row) || row.length!==4 || !row.every(Number.isFinite) || row[0]<=previous) return null;
    first ??= row[0];
    if (row[0]-first > 2*rules.maxSamples*rules.sampleIntervalMs) return null;
    previous = row[0];
  }
  return {
    matchId,roundId,participantId,disabled:track.disabled,interrupted:track.interrupted,
    open:clockOffset(track.open) ? track.open : null, close:clockOffset(track.close) ? track.close : null,
    samples:track.samples.map(([t,x,y,z])=>/** @type {LocalSample} */ ([t,x,y,z])),
  };
}

/** @param {RecordedRound} source @param {number | null} clockOrigin @param {number} startMs @param {number} endMs @param {boolean} confirmed */
function makeTrack(source, clockOrigin, startMs, endMs, confirmed) {
  if (!source.samples.length) return null;
  const evidence = districtClockEvidence(source);
  const reason = !confirmed ? 'unconfirmed-result' : clockOrigin === null ? 'clock-origin-missing' : evidence.reason;
  const offset = confirmed && clockOrigin !== null && evidence.offset !== null ? evidence.offset-clockOrigin : null;
  const mapped = offset !== null;
  const delta = offset ?? -source.samples[0][0];
  const samples = source.samples.map(([localMs,x,y,z])=>({tMs:localMs+delta,x,y,z}))
    .filter(sample=>!mapped || (sample.tMs>=startMs && sample.tMs<=endMs));
  if (!samples.length) return null;
  const gaps = [];
  for (let i=1;i<samples.length;i++) {
    if (samples[i].tMs-samples[i-1].tMs>rules.gapThresholdMs) gaps.push({startMs:samples[i-1].tMs,endMs:samples[i].tMs});
  }
  if (mapped && samples[0].tMs-startMs>rules.gapThresholdMs) gaps.unshift({startMs,endMs:samples[0].tMs});
  const lastMs = samples.at(-1)?.tMs ?? startMs;
  if (mapped && endMs-lastMs>rules.gapThresholdMs) gaps.push({startMs:lastMs,endMs});
  return {
    participantId:source.participantId,timeBasis:mapped?'match':'local',samples,gaps,
    timing:{...evidence, reason, rawTimes:source.samples.map(row=>row[0])},
  };
}

/** @param {number | null | undefined} goAt @returns {goAt is number} */
export function hasDistrictClockOrigin(goAt) {
  return typeof goAt === 'number' && Number.isFinite(goAt) && goAt >= 0;
}

/** @param {DistrictResult} game @param {string} localId @param {readonly RecordedRound[]} sources
 * @param {(event: RoundEvent) => string} label
 */
export function makeDistrictReplayRecord(game,localId,sources,label) {
  if (!game.rounds.length) return null;
  const firstGoAt = game.rounds[0].goAt;
  const confirmed = game.endReason!=='unconfirmed';
  const participants = game.participants.map(({id,name})=>({participantId:id,name}));
  let previousEndMs = 0;
  return {
    schemaVersion:1,matchId:game.matchId,mode:game.mode ?? 'district-chase',rulesRevision:game.scene.rulesRevision,participants,
    result:{status:confirmed?'confirmed':'unconfirmed',endReason:game.endReason,scene:game.scene,
      standing:game.standing??[],winners:game.winners??[],rounds:game.rounds.map(({id,number,results})=>({id,number,results}))},
    segments:game.rounds.map((round,index)=>{
      const declaredStart = hasDistrictClockOrigin(firstGoAt) && hasDistrictClockOrigin(round.goAt) ? round.goAt-firstGoAt : null;
      const hasMatchTime = declaredStart !== null && declaredStart >= previousEndMs;
      const clockOrigin = hasMatchTime ? firstGoAt ?? null : null;
      // Keep unanchored rounds browsable in order, with both sides of a round boundary individually seekable.
      const startMs = hasMatchTime ? declaredStart : index === 0 ? 0 : previousEndMs + 1;
      const local = sources.find(track=>track.participantId===localId && track.matchId===game.matchId && track.roundId===round.id);
      const rawDuration = (local?.samples.at(-1)?.[0]??0)-(local?.samples[0]?.[0]??0);
      const clockEnd = confirmed ? Math.max(0,...round.results.map(result=>result.ms??0),...round.chase.events.map(event=>event.ms))
        : Math.min(round.chase.durationMs,Math.max(rawDuration,0,...round.chase.events.map(event=>event.ms)));
      const endMs = startMs+clockEnd;
      previousEndMs = endMs;
      const tracks = [], missingTracks = [];
      for (const {participantId} of participants) {
        const available = participantId===localId || game.endReason==='completed';
        const raw = available && sources.find(track=>track.participantId===participantId && track.matchId===game.matchId && track.roundId===round.id);
        const track = raw ? makeTrack(raw,clockOrigin,startMs,endMs,confirmed) : null;
        if (track) tracks.push(track);
        else missingTracks.push({participantId,reason:!available?'early-finish':raw && raw.disabled?'recording-disabled':'track-not-received'});
      }
      const combinedError = tracks.reduce((sum,track)=>sum+(track.timing.errorMs??0),0);
      const overlayIssue = clockOrigin === null ? 'clock-origin-missing' :
        tracks.length < 2 ? null : tracks.some(track=>track.timeBasis === 'local') ? 'clock-not-aligned' :
          combinedError > rules.alignmentToleranceMs ? 'combined-clock-error' : null;
      return {
        segmentId:round.id,mapId:round.map?.mapId ?? game.scene.mapId,mapRevision:round.map?.mapRevision ?? game.scene.mapRevision,
        startMs,endMs,tracks,missingTracks,overlayIssue,
        ...(overlayIssue === 'combined-clock-error' && { combinedClockErrorMs: combinedError }),
        roles:Object.fromEntries(participants.map(({participantId})=>[participantId,participantId===round.chase.hunterId?'hunter':'runner'])),
        markers:round.chase.events.map(event=>({tMs:startMs+event.ms,type:event.type,label:label(event),participantId:event.actorId})),
      };
    }),
  };
}

/** @param {DistrictRound} round @param {string} matchId @param {string} participantId @param {boolean} enabled @returns {RecordedRound} */
export function startDistrictTrack(round,matchId,participantId,enabled) {
  return {matchId,roundId:round.id,participantId,disabled:!enabled,interrupted:false,open:null,close:null,samples:[]};
}

/** @param {RecordedRound} track @param {number} now @param {readonly number[]} position @param {number} [interval] */
export function sampleDistrictTrack(track,now,position,interval=rules.sampleIntervalMs) {
  if (track.disabled || track.samples.length>=rules.maxSamples || !Number.isFinite(now) ||
      !position.slice(0,3).every(Number.isFinite) || position.length<3) return;
  const previous = track.samples.at(-1)?.[0] ?? -Infinity;
  if (now<previous) {track.interrupted=true;return;}
  if (now-previous<interval) return;
  const [x,y,z] = position;
  track.samples.push([now,Math.round(x*1000)/1000,Math.round(y*1000)/1000,Math.round(z*1000)/1000]);
}
