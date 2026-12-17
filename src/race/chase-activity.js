// @ts-check
import { authorMedalTime, vehicleBenchmark } from './records.js';
import { prepareRideLaunch } from './ride-launch.js';
import { chaseRules } from '../data/modes.js';

/** @typedef {import('./time-trial.js').TimeTrial} Trial */
/** @typedef {ReturnType<typeof import('./chase.js').createShadowChase>} Chase */
/** @typedef {import('./ride-launch.js').LaunchRequest & {onStart?:()=>void, onRelease?:()=>void}} ChaseRequest */

/** Free movement and chase objectives have separate clocks. Only the chase owns an attempt.
 * @param {Trial} race
 * @param {Chase} chase
 * @param {typeof import('../world/seed-courses.js').networkForCampus} networkForCampus
 */
export function registerChaseActivity(race, chase, networkForCampus) {
  race.gameplay.register('shadow-chase', input => {
    if (race.online) return { reason: 'online-room-active' };
    const request = /** @type {ChaseRequest} */ (input ?? {});
    const launch = prepareRideLaunch(race, { ...request, mode: 'chase', practice: undefined });
    if (launch.reason !== undefined) return { reason: launch.reason };
    const { profileId, profile, snapshot, rider, event, environment, environmentKey, illegal } = launch;
    const { vehicle } = rider;
    const difficulty = race.aiDifficulty === 'strong' ? 'strong' : 'standard';
    const { run, medals } = vehicleBenchmark(event, vehicle);
    const seed = Math.floor(race.freeClock * 1000) + 1;
    return {
      profileId,
      snapshot: { ...snapshot, difficulty, seed, illegal, chaseRevision: chaseRules.rulesRevision },
      start({ attemptId }) {
        race.resetRide();
        race.rider = rider;
        race.moved = true;
        race.attemptProfile = profile;
        race.freezeEnvironment(environment, snapshot.budgetClass);
        race.freeClock = 0;
        const strong = difficulty === 'strong';
        const reference = race.opponent ?? (strong && race.bestRun?.samples?.length ? race.bestRun : run);
        const targetMs = race.opponent?.time ?? (strong
          ? Math.min(reference === run ? Infinity : reference.time, authorMedalTime(event, vehicle)) : medals.gold);
        const started = chase.start({
          event, vehicle, difficulty, reference, targetMs, profile, seed, unranked: illegal, environmentKey,
          runnerProfile: race.opponent ? { ...race.opponent, vehicle } : { name: '逃跑影子', vehicle },
          campus: event.campus, network: race.opponent ? null : networkForCampus(event.campus),
          reportResult(outcome) {
            if (outcome === 'cancelled') race.gameplay.cancel(attemptId, 'chase-stopped');
            else race.gameplay.finish(attemptId, outcome === 'caught' ? 'completed' : 'failed',
              { outcome, timeMs: chase.elapsedMs, illegal, personalEligible: false });
          },
        });
        if (!started) throw new Error('追捕缺少有效的目标轨迹');
        request.onStart?.();
      },
      setPaused(paused) { race.paused = paused; },
      release(result) {
        // Keep a terminal pose for the results HUD until the next activity.
        if (result.status === 'cancelled' || result.facts.reason === 'start-failed') {
          if (chase.active) chase.stop();
          race.resetRide();
        }
        request.onRelease?.();
      },
    };
  });
}
