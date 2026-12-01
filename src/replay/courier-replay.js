// @ts-check
import { SAMPLE_MS } from '../core/clock.js';
import { readReplayRecord } from './replay-record.js';

/** @typedef {import('../race/gameplay-session.js').GameplayResult} GameplayResult */
/** @typedef {import('./replay-record.js').ReplaySample} ReplaySample */

export function createCourierRecording() {
  /** @type {ReplaySample[]} */
  const samples = [];
  return {
    /** @param {number} tMs @param {readonly number[]} position @param {boolean} [terminal] */
    sample(tMs,position,terminal=false) {
      const [x,y,z]=position;
      if (![tMs,x,y,z].every(Number.isFinite) || tMs<0) return;
      const last=samples.at(-1);
      if (last && (tMs<=last.tMs || !terminal && tMs-last.tMs<SAMPLE_MS)) return;
      samples.push({tMs,x,y,z});
    },
    /** @param {GameplayResult} result @param {string} name */
    finish(result,name) {
      const {attemptId,snapshot,facts}=result;
      const {mapId,mapRevision,rulesRevision}=snapshot;
      const {landmarkId,timeMs}=facts;
      if (result.actionId!=='courier' || result.status!=='completed' || typeof mapId!=='string' ||
          typeof mapRevision!=='string' || typeof rulesRevision!=='string' || typeof landmarkId!=='string' ||
          typeof timeMs!=='number' || !Number.isFinite(timeMs) || timeMs<0) return null;
      return readReplayRecord({
        schemaVersion:1,matchId:attemptId,mode:'courier',rulesRevision,
        participants:[{participantId:'rider',name}],
        segments:[{
          segmentId:attemptId,mapId,mapRevision,startMs:0,endMs:timeMs,
          tracks:samples.length?[{participantId:'rider',timeBasis:'match',samples,gaps:[]}]:[],
          markers:[{tMs:timeMs,type:'delivery',label:'已送达',participantId:'rider'}],
        }],
        result:{landmarkId,timeMs,splitsMs:[timeMs]},
      });
    },
  };
}
