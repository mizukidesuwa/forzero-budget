// @ts-check
import { getGameplayProfileId } from '../core/gameplay-profiles.js';
import { getActiveCampus } from '../core/state.js';
import { mapContent } from './content-catalog.js';

/** @typedef {{destination:string, mapRevision?:string, targetCourseId?:string, at?:number, profileId?:string}} TravelRequest */
/** @typedef {TravelRequest & {attemptId:string, at:number}} PendingTravel */

/** @param {import('../race/time-trial.js').TimeTrial} race
 * @param {{ready:()=>boolean, inRoom:()=>boolean, prepare:()=>void, arrive:()=>void,
 * getPending:()=>PendingTravel|null, setPending:(pending:PendingTravel|null)=>void}} host
 */
export function registerTravelActivity(race, host) {
  race.gameplay.register('travel', input => {
    const { destination, mapRevision, targetCourseId, at, profileId = getGameplayProfileId() } =
      /** @type {TravelRequest} */ (input ?? {});
    if (!host.ready()) return { reason: 'game-not-ready' };
    if (host.inRoom()) return { reason: 'online-room-active' };
    const content = mapContent(destination, mapRevision);
    if (!content?.selected || !content.courses.length) return { reason: 'map-revision-unavailable' };
    if (targetCourseId && !content.courses.some((/** @type {{id:string}} */ event) => event.id === targetCourseId)) {
      return { reason: 'route-unavailable' };
    }
    return {
      profileId,
      snapshot: { mapId: destination, mapRevision: content.mapRevision, targetCourseId: targetCourseId ?? null },
      start({attemptId}) {
        host.prepare();
        race.freeRide('travel-started');
        if (destination === getActiveCampus()) {
          host.arrive();
          race.gameplay.finish(attemptId, 'completed', { mapId: destination, courseId: race.event.id });
          return;
        }
        host.setPending({ destination, targetCourseId, at: at ?? performance.now(), attemptId });
      },
      release({attemptId}) {
        if (host.getPending()?.attemptId === attemptId) host.setPending(null);
      },
    };
  });
}
