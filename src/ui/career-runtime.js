// @ts-check
import { bindGameplayProfile, getGameplayProfileId, personalProfileId, setGameplayProfileId } from '../core/gameplay-profiles.js';
import { getActiveCampus, worldState } from '../core/state.js';
import { mapDefinition } from '../data/maps.js';
import { createCareerRunner } from '../race/career-runner.js';
import { createCareerStore } from '../race/career-store.js';
import { courierLandmarkAt } from '../race/courier.js';
import { loadStoryPackage } from '../race/story-package.js';
import { getCampusProvider } from '../world/registry.js';
import { resolveRouteRef } from '../world/route-resolver.js';
import { makeNetworkCourse, makeSeedCourse, networkForCampus } from '../world/seed-courses.js';

/** @typedef {import('../race/story-package.js').StoryParameters} StoryParameters */
/** @typedef {import('../race/gameplay-session.js').GameplayAttempt} GameplayAttempt */
/** @typedef {import('../race/gameplay-session.js').GameplayLaunchResult} GameplayLaunchResult */
/** @typedef {import('../race/time-trial.js').TimeTrial} TimeTrial */

/** @param {StoryParameters} parameters */
function routeFor({ mapId, mapRevision, routeCode }) {
  const route = resolveRouteRef(routeCode, { mapRevision, makeSeedCourse, makeNetworkCourse, networkFor: networkForCampus });
  return route?.route?.campus === mapId ? route : null;
}

/**
 * @param {{ race: TimeTrial, ready: () => boolean, resetProfile: (profileId: string) => void, scheduleSave: (profileId: string) => void,
 * selectRoute: (route: NonNullable<ReturnType<typeof routeFor>>) => void,
 * launchTrial: (profileId: string, bind: (attempt: GameplayAttempt) => void, budget?: number) => GameplayLaunchResult }} options
 */
export function createCareerRuntime({ race, ready, resetProfile, scheduleSave, selectRoute, launchTrial }) {
  /** @type {string | null} */
  let profileRunId = null;
  /** @param {string} profileId */
  function chooseProfile(profileId) {
    if (getGameplayProfileId() === profileId) return;
    setGameplayProfileId(profileId);
    resetProfile(profileId);
  }

  /** @param {unknown} input */
  function validate(input) {
    return loadStoryPackage(input, {
      map: (id, revision) => Boolean(getCampusProvider(id, revision)),
      route: parameters => Boolean(routeFor(parameters)),
      landmark: ({ mapId, mapRevision, landmarkId }) => Boolean(courierLandmarkAt(mapId, landmarkId, mapRevision)),
    });
  }

  /** @type {import('../race/career-runner.js').StartActivity} */
  function startActivity(node, context, bind) {
    if (!ready()) return { reason: 'game-not-ready' };
    if (worldState.onlineRoom) return { reason: 'online-room-active' };
    if (race.phase !== 'free' && race.phase !== 'done') return { reason: 'activity-active' };
    const { mapId, mapRevision } = node.parameters;
    if (mapDefinition(mapId)?.mapRevision !== mapRevision) return { reason: 'map-revision-unavailable' };
    if (node.action !== 'travel' && mapId !== getActiveCampus()) return { reason: 'wrong-map' };
    const route = node.action === 'time-trial' ? routeFor(node.parameters) : null;
    if (node.action === 'time-trial' && !route) return { reason: 'route-unavailable' };
    const previousProfileId = getGameplayProfileId();
    chooseProfile(context.profileId);
    let result;
    if (route) {
      selectRoute(route);
      result = launchTrial(context.profileId, bind, node.parameters.budget);
    } else {
      if (node.action === 'courier' && race.phase !== 'free') race.freeRide('career-courier');
      result = race.gameplay.requestWithReason(node.action, {
        ...node.parameters, destination: mapId, profileId: context.profileId,
      }, { beforeStart: bind });
    }
    if ('reason' in result) chooseProfile(previousProfileId);
    else profileRunId = context.runId;
    return result;
  }

  return {
    validate,
    /**
     * @param {unknown} input
     * @param {{ profileId?: string, runId?: string, external?: boolean, migration?: Readonly<{fromVersion: string, nodes: Readonly<Record<string,string>>}> }} [options]
     */
    open(input, { profileId = personalProfileId, runId, external = false, migration } = {}) {
      const story = validate(input);
      if (external) story.id = 'ugc:' + story.id;
      const store = createCareerStore(bindGameplayProfile(profileId), scheduleSave);
      const runner = createCareerRunner({ story, store, runId, migration, startActivity,
        activeAttempt: attemptId => race.gameplay.active?.attemptId === attemptId });
      const unsubscribe = race.gameplay.subscribe(result => runner.report(result));
      return {
        ...runner,
        close() {
          const owned = runner.readView().task?.attemptId;
          if (owned && race.gameplay.active?.attemptId === owned) {
            race.gameplay.cancel(owned, 'career-exit');
            race.freeRide('career-exit');
          }
          unsubscribe();
          if (profileRunId === runner.id) {
            profileRunId = null;
            chooseProfile(personalProfileId);
          }
        },
      };
    },
  };
}
