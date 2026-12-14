// @ts-check
import { bindGameplayProfile, getGameplayProfileId, personalProfileId, setGameplayProfileId } from '../core/gameplay-profiles.js';
import { getActiveCampus, worldState } from '../core/state.js';
import { activityRoute, mapContent, storyContent } from '../runtime/content-catalog.js';
import { createCareerRunner } from '../race/career-runner.js';
import { createCareerStore } from '../race/career-store.js';
import { loadStoryPackage } from '../race/story-package.js';

/** @typedef {import('../race/gameplay-session.js').GameplayAttempt} GameplayAttempt */
/** @typedef {import('../race/gameplay-session.js').GameplayLaunchResult} GameplayLaunchResult */
/** @typedef {import('../race/time-trial.js').TimeTrial} TimeTrial */

/**
 * @param {{ race: TimeTrial, ready: () => boolean, resetProfile: (profileId: string) => void, scheduleSave: (profileId: string) => void,
 * selectRoute: (route: NonNullable<ReturnType<typeof activityRoute>>) => void,
 * launchTrial: (profileId: string, bind: (attempt: GameplayAttempt) => void, budget?: number) => GameplayLaunchResult }} options
 */
export function createCareerRuntime({ race, ready, resetProfile, scheduleSave, selectRoute, launchTrial }) {
  /** @type {Set<string>} */
  const apps=new Set();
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
    return loadStoryPackage(input, {...storyContent,apps:[...apps]});
  }

  /** @param {import('../race/story-package.js').ActivityNode} node @param {import('../race/career-runner.js').StoryTaskContext} context @param {(attempt: GameplayAttempt)=>void} bind @param {boolean} storyOnly @returns {GameplayLaunchResult} */
  function startActivity(node, context, bind, storyOnly=false) {
    if (!ready()) return { reason: 'game-not-ready' };
    if (worldState.onlineRoom) return { reason: 'online-room-active' };
    if (race.phase !== 'free' && race.phase !== 'done') return { reason: 'activity-active' };
    const { mapId, mapRevision } = node.parameters;
    if (!mapContent(mapId, mapRevision)?.selected) return { reason: 'map-revision-unavailable' };
    if (node.action !== 'travel' && mapId !== getActiveCampus()) return { reason: 'wrong-map' };
    const route = node.action === 'time-trial' ? activityRoute(node.parameters) : null;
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
        mapId,mapRevision,landmarkId:node.parameters.landmarkId,task:node.parameters.task,
        destination:mapId,profileId:context.profileId,storyOnly,
      }, { beforeStart: bind });
    }
    if ('reason' in result) chooseProfile(previousProfileId);
    else profileRunId = context.runId;
    return result;
  }

  return {
    validate,
    /** @param {string} id */
    registerApp(id){apps.add(id);},
    /**
     * @param {unknown} input
     * @param {{ profileId?: string, runId?: string, external?: boolean, localActions?:import('../race/story-package.js').StoryContent['localActions'], migration?: Readonly<{fromVersion: string, nodes: Readonly<Record<string,string>>}> }} [options]
     */
    open(input, { profileId = personalProfileId, runId, external = false, migration, localActions } = {}) {
      const story = external ? validate(input) : loadStoryPackage(input,{...storyContent,apps:[...apps],localActions});
      if (external) story.id = 'ugc:' + story.id;
      const store = createCareerStore(bindGameplayProfile(profileId), scheduleSave);
      const runner = createCareerRunner({ story, store, runId, migration,
        startActivity:(node,context,bind)=>startActivity(node,context,bind,Boolean(localActions)),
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
