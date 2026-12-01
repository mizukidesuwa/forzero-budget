// @ts-check
import { legacyGhostMapRevisions } from '../data/legacy-ghosts.js';
import { parseRouteCode } from '../race/route-code.js';
import { riderName } from '../ride/vehicles.js';
import { resolveMap } from '../world/registry.js';
import { resolveRouteRef } from '../world/route-resolver.js';
import { makeNetworkCourse, makeSeedCourse, networkForCampus } from '../world/seed-courses.js';
import { GhostFileError, parseGhostEnvelope, validGhostRun, validReplayTiming } from './ghost.js';
import { readReplayRecord } from './replay-record.js';
import { worldTrackFromPose } from './timed-replay.js';

/** @param {unknown} value @returns {value is string} */
function identifier(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(value);
}

/** @param {{campus:string,id:string,seed:string|null,layout:string,routeCode?:string,variant?:unknown}} course
 * @param {string} revision @param {number} checkpointCount
 */
function verifyLayout(course, revision, checkpointCount) {
  const {campus,id,seed,layout,routeCode,variant} = course;
  const encoded = routeCode === undefined ? null : parseRouteCode(routeCode,revision);
  if (routeCode !== undefined && (!encoded || encoded.source!=='network' || encoded.campus!==campus)) return null;
  const route = encoded ? {...encoded,layout} :
    {campus,source:seed?'seed':'fixed',id,seed,layout,variant:variant??{direction:'forward',laps:1}};
  const resolved = resolveRouteRef(route,{mapRevision:revision,makeNetworkCourse,makeSeedCourse,networkFor:networkForCampus});
  if (!resolved || resolved.event.id!==id || resolved.event.gates.length!==checkpointCount) return null;
  return resolved.event;
}

/** @param {string} text @param {string} archiveId */
export function replayFromArchivedGhost(text,archiveId) {
  const {course,rider,run} = parseGhostEnvelope(text);
  if (!identifier(course?.campus) || !identifier(course.id) || typeof course.layout!=='string' ||
      !/^[0-9a-f]{8}$/.test(course.layout) || typeof rider?.name!=='string' || rider.name.length>48 ||
      !validReplayTiming(run,run?.splits?.length) || Math.abs(run.splits.at(-1)-run.time)>1) {
    throw new GhostFileError('影子文件里的骑行轨迹或计时数据无效。');
  }
  const declared = identifier(course.mapRevision) ? course.mapRevision : null;
  const legacy = course.mapRevision===undefined && Object.hasOwn(legacyGhostMapRevisions,course.campus);
  const candidate = declared ?? (legacy ? legacyGhostMapRevisions[course.campus] : null);
  const view = candidate ? resolveMap(course.campus,candidate) : null;
  const event = candidate && view && verifyLayout(course,candidate,run.splits.length);
  const verified = Boolean(event);
  const revision = declared ?? (verified ? candidate : null);
  let track = null;
  if (event && view?.rideElevation && validGhostRun(run,view.bounds)) {
    const frames = run.samples.slice();
    // Old exports may round the final sample by up to one millisecond.
    const end = frames.length-1;
    if (frames[end][0]>run.time) frames[end]=[run.time,...frames[end].slice(1)];
    track = worldTrackFromPose(frames,run.time,view.rideElevation);
  }
  const matchId = 'ghost-'+archiveId, participantId = 'rider';
  return readReplayRecord({
    schemaVersion:1,matchId,mode:'time-trial',
    rulesRevision:identifier(course.rulesRevision)?course.rulesRevision:'unverified',
    participants:[{participantId,name:riderName(rider.name)}],
    segments:[{
      segmentId:matchId,mapId:course.campus,mapRevision:revision??'unverified',startMs:0,endMs:run.time,
      tracks:track?[{...track,participantId,timeBasis:'match'}]:[],
      missingTracks:track?[]:[{participantId,reason:verified?'invalid-track':revision?'map-or-layout-unavailable':'map-revision-unverified'}],
    }],
    result:{timeMs:run.time,splitsMs:run.splits,courseId:course.id,layout:course.layout,mapRevisionKnown:revision!==null},
  });
}
