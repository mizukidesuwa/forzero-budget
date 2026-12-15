// @ts-check
import { getGameplayProfileId } from '../core/gameplay-profiles.js';
import { getActiveCampus } from '../core/state.js';
import { mapContent } from './content-catalog.js';

/** @typedef {{destination:string, mapRevision?:string, targetCourseId?:string, at?:number, profileId?:string}} TravelRequest */
/** @typedef {TravelRequest & {attemptId:string, at:number}} PendingTravel */
/** @typedef {import('../race/time-trial.js').TimeTrial['event']} Course */

/** @param {string} destination @param {string} [mapRevision] @param {string|null} [targetCourseId]
 * @returns {{reason:'map-revision-unavailable'|'route-unavailable'} | {mapRevision:string,course:Course|null}}
 */
function resolveDestination(destination, mapRevision, targetCourseId) {
  const content = mapContent(destination, mapRevision);
  if (!content?.selected || !content.courses.length) return { reason: 'map-revision-unavailable' };
  const course = targetCourseId == null ? null :
    content.courses.find((/** @type {{id:string}} */ event) => event.id === targetCourseId);
  if (targetCourseId != null && !course) return { reason: 'route-unavailable' };
  return { mapRevision: content.mapRevision, course };
}

/** @param {import('../race/time-trial.js').TimeTrial} race
 * @param {{ready:()=>boolean, inRoom:()=>boolean, prepare:()=>void, arrive:(selected:Course|null)=>void,
 * getPending:()=>PendingTravel|null, setPending:(pending:PendingTravel|null)=>void}} host
 */
export function registerTravelActivity(race, host) {
  /** @param {string} attemptId @param {string} destination @param {Course|null} course */
  function arrive(attemptId, destination, course) {
    if (race.gameplay.active?.attemptId !== attemptId || destination !== getActiveCampus()) return;
    if (course) race.select(course);
    host.arrive(course);
    race.gameplay.finish(attemptId, 'completed', { mapId: destination, courseId: race.event.id });
  }

  race.gameplay.register('travel', input => {
    const { destination, mapRevision, targetCourseId, at, profileId = getGameplayProfileId() } =
      /** @type {TravelRequest} */ (input ?? {});
    if (!host.ready()) return { reason: 'game-not-ready' };
    if (host.inRoom()) return { reason: 'online-room-active' };
    const content = resolveDestination(destination, mapRevision, targetCourseId);
    if ('reason' in content) return content;
    return {
      profileId,
      snapshot: { mapId: destination, mapRevision: content.mapRevision, targetCourseId: targetCourseId ?? null },
      start({attemptId}) {
        host.prepare();
        race.freeRide('travel-started');
        if (destination === getActiveCampus()) {
          arrive(attemptId, destination, content.course);
          return;
        }
        host.setPending({ destination, targetCourseId, at: at ?? performance.now(), attemptId });
      },
      release({attemptId}) {
        if (host.getPending()?.attemptId === attemptId) host.setPending(null);
      },
    };
  });

  // Revalidate the frozen request after preloading. Only commit once the new scene is live.
  /** @param {string} attemptId @param {string} destination */
  return function prepareArrival(attemptId, destination) {
    const active = race.gameplay.active;
    if (active?.attemptId !== attemptId || active.actionId !== 'travel') return null;
    const {mapId, mapRevision, targetCourseId} = active.snapshot;
    if (mapId !== destination || typeof mapRevision !== 'string') {
      race.gameplay.finish(attemptId, 'failed', { reason: 'map-revision-unavailable', mapId });
      return null;
    }
    const content = resolveDestination(destination, mapRevision, typeof targetCourseId === 'string' ? targetCourseId : null);
    if ('reason' in content) {
      race.gameplay.finish(attemptId, 'failed', { reason: content.reason, mapId: destination });
      return null;
    }
    return (/** @type {Course} */ fallback) => arrive(attemptId, destination, content.course ?? fallback);
  };
}
