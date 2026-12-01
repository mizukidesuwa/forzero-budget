// @ts-check
import { blindNavRules } from '../data/modes.js';
import { vehicleChoices } from '../ride/vehicles.js';
import { readRaceEnvironmentKey } from './environment-key.js';
import { personalConditions, validResultTiming } from './personal-results.js';
import { readScoreGroupKey, scoreGroupKey } from './score-group.js';

/** @typedef {import('./gameplay-session.js').GameplayResult} GameplayResult */
/** @typedef {{ group: string, timeMs: number, splitsMs: number[] }} NightAttempt */
/** @typedef {{ clears: number, legacyClears: number, bestByKey: Record<string, number>, attempts: Record<string, NightAttempt> }} NightProgress */

/** @returns {NightProgress} */
export function defaultBlindProgress() {
  return { clears: 0, legacyClears: 0, bestByKey: {}, attempts: {} };
}

/** @param {string} attemptId @param {NightAttempt | null} attempt */
function validNightAttempt(attemptId, attempt) {
  if (!/^[a-f0-9]{32}$/.test(attemptId) || typeof attempt?.group !== 'string' ||
      !validResultTiming(attempt.timeMs, attempt.splitsMs)) return false;
  const conditions = readScoreGroupKey('night', attempt.group);
  const environment = readRaceEnvironmentKey(conditions?.environmentKey);
  return Boolean(conditions && Object.hasOwn(vehicleChoices, conditions.vehicle) &&
    environment?.campus === conditions.mapId && environment.weather === blindNavRules.weather);
}

/** @param {Record<string, number>} bestByKey @param {string} group @param {number} timeMs */
function keepBest(bestByKey, group, timeMs) {
  const best = Object.hasOwn(bestByKey, group) ? Math.min(bestByKey[group], timeMs) : timeMs;
  Object.defineProperty(bestByKey, group, { value: best, enumerable: true, writable: true, configurable: true });
}

/** @param {NightProgress} progress @param {string} attemptId @param {NightAttempt} attempt */
export function appendNightAttempt(progress, attemptId, attempt) {
  if (Object.hasOwn(progress.attempts, attemptId)) return false;
  progress.attempts[attemptId] = attempt;
  const prior = progress.bestByKey[attempt.group] ?? Infinity;
  keepBest(progress.bestByKey, attempt.group, attempt.timeMs);
  progress.clears += 1;
  return attempt.timeMs < prior;
}

/** @param {string | null | undefined} value @returns {NightProgress | null} */
export function parseNightProgress(value) {
  if (!value) return null;
  try {
    const raw = JSON.parse(value);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const progress = defaultBlindProgress();
    const legacyClears = raw.legacyClears ?? (raw.attempts === undefined ? raw.clears : 0);
    if (Number.isSafeInteger(legacyClears) && legacyClears >= 0) progress.clears = progress.legacyClears = legacyClears;
    const bestByKey = raw.bestByKey && typeof raw.bestByKey === 'object' && !Array.isArray(raw.bestByKey) ? raw.bestByKey : {};
    for (const [key, time] of Object.entries(bestByKey)) {
      if (!key.startsWith('race-group:1:') && typeof time === 'number' && Number.isFinite(time) && time > 0) {
        keepBest(progress.bestByKey, key, time);
      }
    }
    for (const [id, attempt] of Object.entries(/** @type {Record<string, NightAttempt>} */ (raw.attempts ?? {}))) {
      if (validNightAttempt(id, attempt)) appendNightAttempt(progress, id, attempt);
    }
    return progress;
  } catch { return null; }
}

/** @param {string | null} previous @param {string} next @returns {string | null} */
export function mergeNightProgress(previous, next) {
  const incoming = parseNightProgress(next);
  if (!incoming) return previous;
  const progress = parseNightProgress(previous);
  if (!progress) return JSON.stringify(incoming);
  const legacyClears = Math.max(progress.legacyClears, incoming.legacyClears);
  progress.clears += legacyClears - progress.legacyClears;
  progress.legacyClears = legacyClears;
  for (const [key, time] of Object.entries(incoming.bestByKey)) {
    if (!key.startsWith('race-group:1:')) keepBest(progress.bestByKey, key, time);
  }
  for (const [id, attempt] of Object.entries(incoming.attempts)) appendNightAttempt(progress, id, attempt);
  return JSON.stringify(progress);
}

/**
 * Use the shared run's actual launch conditions and terminal data.
 * @param {GameplayResult} result @param {Parameters<typeof personalConditions>[0]} event
 * @returns {NightAttempt | null}
 */
export function nightAttemptFromResult({ status, facts, snapshot, attemptId }, event) {
  const { vehicle, environmentKey, rulesRevision } = snapshot;
  if (status !== 'completed' || facts.nightEligible !== true || typeof facts.timeMs !== 'number' ||
      !Array.isArray(facts.splitsMs) || typeof vehicle !== 'string' || typeof environmentKey !== 'string' ||
      typeof rulesRevision !== 'string') return null;
  const conditions = personalConditions(event, vehicle, environmentKey, rulesRevision);
  if (!conditions || Object.entries(conditions).some(([key, value]) => snapshot[key] !== value) ||
      !validResultTiming(facts.timeMs, facts.splitsMs, event.gates.length)) return null;
  const attempt = { group: scoreGroupKey('night', conditions), timeMs: facts.timeMs, splitsMs: [...facts.splitsMs] };
  return validNightAttempt(attemptId, attempt) ? attempt : null;
}
