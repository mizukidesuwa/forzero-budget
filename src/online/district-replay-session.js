// @ts-check
import { districtReplayRules as rules } from '../data/district-replay.js';
import { hasDistrictClockOrigin, makeDistrictReplayRecord, readDistrictRoundTrack, sampleDistrictTrack, startDistrictTrack } from '../replay/district-replay.js';

/** @typedef {import('../replay/district-replay.js').ClockSample} ClockSample */
/** @typedef {import('../replay/district-replay.js').RecordedRound} RecordedRound */
/** @typedef {import('../replay/district-replay.js').DistrictResult} DistrictResult */
/** @typedef {import('../replay/district-replay.js').DistrictRound} DistrictRound */
/** @typedef {import('../replay/district-replay.js').RoundEvent} RoundEvent */
/** @typedef {ReturnType<typeof makeDistrictReplayRecord>} Record */
/** @typedef {{format:string,matchId:string,phase:string,districtScene?:DistrictResult['scene'],districtResult?:DistrictResult | null,
 *   round?:DistrictRound | null,history:DistrictRound[],players:DistrictResult['participants'],roster?:DistrictResult['participants']}} Room */
/** @typedef {{id:string, mode?: 'chase', scene:DistrictResult['scene'], participants:DistrictResult['participants'], enabled:boolean,
 *   rounds: Map<string,DistrictRound>, local: Map<string,RecordedRound>, remote: Map<string,RecordedRound>,
 *   finished: Set<string>, closing: Set<string>, readyPeers: Set<string>, sentPeers: Set<string>, terminal: DistrictResult | null}} Match */
/** @typedef {{localId:string, enabled:()=>boolean, probeClock:()=>Promise<ClockSample | null>,
 *   send:(peerId:string,packet:string)=>boolean, publish:(record:Record)=>void, label:(event:RoundEvent)=>string}} Options */

/** @param {Options} options */
export function createDistrictReplaySession({localId,enabled,probeClock,send,publish,label}) {
  /** @type {Map<string,Match>} */
  const matches = new Map();
  /** @type {Match | null} */
  let active = null;
  /** @type {DistrictRound | null} */
  let liveRound = null;
  /** @type {number | null} */
  let lastFrame = null;

  /** @param {Match} match */
  function showRecord(match) {
    if (!match.terminal) return;
    publish(makeDistrictReplayRecord(match.terminal,localId,[...match.local.values(),...match.remote.values()],label));
  }

  /** @param {Match} match @param {string} peerId */
  function sendTracks(match,peerId) {
    if (match.terminal?.endReason!=='completed' || !match.readyPeers.has(peerId) || match.sentPeers.has(peerId) || match.closing.size) return;
    for (const round of match.terminal.rounds) {
      const track = match.local.get(round.id) ?? startDistrictTrack(round,match.id,localId,false);
      const packet = JSON.stringify({type:'round',matchId:match.id,roundId:round.id,track});
      if (packet.length>rules.maxPacketChars || !send(peerId,packet)) return;
    }
    match.sentPeers.add(peerId);
  }

  /** @param {Match} match @param {string} peerId */
  function announce(match,peerId) {
    if (match.terminal?.endReason!=='completed') return;
    send(peerId,JSON.stringify({type:'ready',matchId:match.id}));
    sendTracks(match,peerId);
  }

  /** @param {Match} match @param {DistrictRound} round */
  function observeRound(match,round) {
    match.rounds.set(round.id,round);
    if (match.local.has(round.id)) return;
    const track = startDistrictTrack(round,match.id,localId,match.enabled);
    match.local.set(round.id,track);
    if (!track.disabled) void probeClock().then(sample=>{ track.open=sample; },()=>{});
  }

  /** @param {Match} match @param {DistrictRound} round */
  function finishRound(match,round) {
    match.rounds.set(round.id,round);
    if (match.finished.has(round.id)) return;
    match.finished.add(round.id);
    const track = match.local.get(round.id);
    if (!track || track.disabled || !track.samples.length) return;
    match.closing.add(round.id);
    void probeClock().then(sample=>{ track.close=sample; },()=>{}).finally(()=>{
      match.closing.delete(round.id);
      showRecord(match);
      for (const {id} of match.participants) if (id!==localId) announce(match,id);
    });
  }

  return {
    /** @param {Room} state */
    observe(state) {
      if (!state.districtScene) return;
      let match = matches.get(state.matchId);
      if (!match) {
        if (state.phase!=='race' || !state.round) return;
        match = {
          id:state.matchId,mode:state.format==='chase'?'chase':undefined,scene:state.districtScene,participants:state.roster?.length?state.roster:state.players,
          enabled:enabled(),rounds:new Map(),local:new Map(),remote:new Map(),finished:new Set(),
          closing:new Set(),readyPeers:new Set(),sentPeers:new Set(),terminal:null,
        };
        matches.set(match.id,match);
        active = match;
        if (matches.size>rules.maxStoredMatches) {
          const oldest = matches.keys().next().value;
          if (oldest) matches.delete(oldest);
        }
      }
      if (match !== active) return;
      const nextRound = state.phase==='race' ? state.round??null : null;
      if (liveRound?.id!==nextRound?.id) lastFrame=null;
      liveRound = nextRound;
      for (const round of state.history) finishRound(match,round);
      if (liveRound) observeRound(match,liveRound);
      if (state.districtResult && !match.terminal) {
        match.terminal = match.mode==='chase' ? { ...state.districtResult, participants:match.participants } : state.districtResult;
        showRecord(match);
        for (const {id} of match.participants) if (id!==localId) announce(match,id);
      }
    },
    /** @param {number} now @param {number} serverOffset @param {readonly number[]} position */
    sample(now,serverOffset,position) {
      if (!active || !liveRound || active.terminal) return;
      const { goAt } = liveRound;
      if (hasDistrictClockOrigin(goAt) && (now + serverOffset < goAt || now + serverOffset >= goAt + liveRound.chase.durationMs)) return;
      const track = active.local.get(liveRound.id);
      if (track) {
        if (lastFrame!==null && (now<lastFrame || now-lastFrame>rules.maxFrameClockGapMs)) track.interrupted=true;
        lastFrame=now;
        sampleDistrictTrack(track,now,position,active.mode==='chase'?rules.chaseSampleIntervalMs:rules.sampleIntervalMs);
      }
    },
    interrupt() {
      const track = active && liveRound && active.local.get(liveRound.id);
      if (track) track.interrupted=true;
    },
    /** @param {string} peerId */
    opened(peerId) {
      for (const match of matches.values()) {
        if (match.participants.some(player=>player.id===peerId)) announce(match,peerId);
      }
    },
    /** @param {string} peerId @param {unknown} data */
    receive(peerId,data) {
      if (typeof data!=='string' || data.length>rules.maxPacketChars) return;
      let packet;
      try { packet=JSON.parse(data); } catch { return; }
      const match = matches.get(packet?.matchId);
      if (!match || peerId===localId || !match.participants.some(player=>player.id===peerId)) return;
      if (packet.type==='ready') {
        match.readyPeers.add(peerId);
        sendTracks(match,peerId);
        return;
      }
      if (packet.type!=='round' || match.terminal?.endReason!=='completed' ||
          !match.terminal.rounds.some(round=>round.id===packet.roundId)) return;
      const key = peerId+':'+packet.roundId;
      if (match.remote.has(key)) return;
      const track = readDistrictRoundTrack(packet.track,match.id,packet.roundId,peerId);
      if (!track) return;
      match.remote.set(key,track);
      showRecord(match);
    },
    leave() {
      if (!active || active.terminal || !active.rounds.size) return;
      active.terminal = {
        matchId:active.id,mode:active.mode,scene:active.scene,participants:active.participants,rounds:[...active.rounds.values()],
        endReason:'unconfirmed',
      };
      showRecord(active);
    },
  };
}
