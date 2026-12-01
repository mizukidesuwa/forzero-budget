// @ts-check
import { mapDefinition } from '../data/maps.js';
import { recordRules } from '../data/race.js';
import { LEGACY_RIDE_RULES_REVISION, RIDE_RULES_REVISION } from '../data/ride-controls.js';
import tuning from '../ride/tuning-rules.js';
import { recordingRules, validReplay } from '../replay/ghost.js';
import { resolveRouteRef, routeRefForCourse } from '../world/route-resolver.js';
import { makeNetworkCourse, makeSeedCourse, networkForCampus } from '../world/seed-courses.js';
import { raceEnvironmentKey, rideEnvironmentFromKey } from './environment-key.js';
import { readPersonalGroupKey, scoreGroupKey } from './score-group.js';
import { canonicalRouteKey } from './route-key.js';

/** @typedef {import('./score-group.js').CompetitionConditions} CompetitionConditions */
/** @typedef {import('./route-code.js').RouteRef} RouteRef */
/** @typedef {'author'|'gold'|'silver'|'bronze'} AwardTier */
/** @typedef {Record<AwardTier, number>} AwardThresholds */
/** @typedef {{ attemptId: string, time: number, tier: AwardTier, thresholds: AwardThresholds, revision: string }} RaceMedal */
/** @typedef {CompetitionConditions & { schemaVersion: 1, routeRef: RouteRef, attemptId: string, parts: Record<string, string>, personalEligible: true, medalEnvironmentKey: string }} ScoreEvidence */
/** @typedef {{ time: number, splits: number[], samples: number[][], vehicle: string, environment: string, score: ScoreEvidence, medals: RaceMedal[], [key: string]: any }} ScoredRun */
/** @typedef {{ run: ScoredRun, conditions: CompetitionConditions, reason: string, medals: RaceMedal[] }} ReadScore */

export const groupMarker = ':group:';

/** @param {string} key */
export function personalGroupConditions(key) {
  const marker = key.lastIndexOf(groupMarker);
  if (!key.startsWith('checkpoints:') || marker < 0) return null;
  try {
    const encoded = key.slice(marker + groupMarker.length);
    const group = decodeURIComponent(encoded);
    return encodeURIComponent(group) === encoded ? readPersonalGroupKey(group) : null;
  } catch { return null; }
}

/**
 * @param {Parameters<typeof routeRefForCourse>[0]} event
 * @param {string} vehicle @param {string} environmentKey @param {string} [rulesRevision]
 */
export function personalConditions(event, vehicle, environmentKey, rulesRevision = RIDE_RULES_REVISION) {
  const ref = routeRefForCourse(event);
  return ref?.route.mapRevision && ref.route.layout && ref.key ? {
    mapId: ref.route.campus, mapRevision: ref.route.mapRevision, routeKey: ref.key, layout: ref.route.layout,
    vehicle, environmentKey, rulesRevision,
  } : null;
}

/** @param {string} base @param {CompetitionConditions} conditions */
export function personalGroupStorageKey(base, conditions) {
  return base + groupMarker + encodeURIComponent(scoreGroupKey('personal', conditions));
}

/** @param {number} time @param {unknown} splits @param {number} [gateCount] @param {number | null} [endTolerance] */
export function validResultTiming(time, splits, gateCount, endTolerance = 0) {
  return Number.isFinite(time) && time > recordRules.minTime && Number.isSafeInteger(Math.ceil(time)) &&
    Array.isArray(splits) && splits.length >= 2 && (gateCount === undefined || splits.length === gateCount) &&
    (endTolerance === null || Math.abs(splits.at(-1) - time) <= endTolerance) &&
    splits.every((split, index) => Number.isFinite(split) && split >= 0 && split <= time + (endTolerance ?? 0) &&
      (index === 0 || split > splits[index - 1]));
}

/** @param {number} time @param {AwardThresholds} thresholds @returns {AwardTier | ''} */
export function awardTier(time, thresholds) {
  if (time <= thresholds.author) return 'author';
  if (time <= thresholds.gold) return 'gold';
  if (time <= thresholds.silver) return 'silver';
  return time <= thresholds.bronze ? 'bronze' : '';
}

/** @param {AwardThresholds} thresholds */
function thresholdRevision({ author, gold, silver, bronze }) {
  return 'medals-v1:' + [author, gold, silver, bronze].join(':');
}

/** @param {AwardThresholds} value */
function validThresholds(value) {
  return value && [value.author, value.gold, value.silver, value.bronze].every(threshold => Number.isFinite(threshold) && threshold > 0) &&
    value.author <= value.gold && value.gold <= value.silver && value.silver <= value.bronze;
}

/** @param {string} attemptId @param {number} time @param {AwardThresholds} thresholds @returns {RaceMedal | null} */
export function earnedMedal(attemptId, time, thresholds) {
  if (!validThresholds(thresholds)) return null;
  const tier = awardTier(time, thresholds);
  return tier ? { attemptId, time, tier, thresholds: { ...thresholds }, revision: thresholdRevision(thresholds) } : null;
}

/** @param {readonly RaceMedal[]} [existing] @param {readonly RaceMedal[]} [incoming] */
export function mergeRaceMedals(existing = [], incoming = []) {
  /** @type {Map<string, RaceMedal>} */
  const awards = new Map();
  for (const receipt of [...existing, ...incoming]) {
    if (!receipt?.attemptId || !Number.isFinite(receipt.time) || receipt.time <= recordRules.minTime) continue;
    const award = earnedMedal(receipt.attemptId, receipt.time, receipt.thresholds);
    if (!award || award.tier !== receipt.tier || award.revision !== receipt.revision) continue;
    const prior = awards.get(award.revision);
    if (!prior || prior.attemptId !== award.attemptId && award.time < prior.time) awards.set(award.revision, award);
  }
  return [...awards.values()];
}

/** @param {CompetitionConditions} old @param {CompetitionConditions} current */
export function scoreDifference(old, current) {
  if (old.mapRevision !== current.mapRevision) return '地图修订已变更';
  if (old.layout !== current.layout) return '赛道布局已变更';
  if (old.rulesRevision !== current.rulesRevision) return '玩法规则已变更';
  return '';
}

/**
 * Read proof from a stored array of finish times without requiring a track.
 * Group identity is derived again from the launch, then checked against key and installed route.
 * @param {string | null} raw @param {string} key
 * @param {any} [currentEvent] @returns {ReadScore | null}
 */
export function readGroupedPersonalResult(raw, key, currentEvent) {
  const conditions = personalGroupConditions(key);
  if (!conditions || !raw || raw.length > recordRules.maxBytes) return null;
  try {
    const run = /** @type {ScoredRun} */ (JSON.parse(raw));
    const score = run?.score;
    const catalog = /** @type {Record<string, Record<string, Record<string, number>>>} */ (tuning.prices);
    const parts = catalog[conditions.vehicle];
    if (!score || score.schemaVersion !== 1 || score.personalEligible !== true || !score.attemptId ||
        run.unranked || run.blind || run.vehicle !== conditions.vehicle || run.environment !== conditions.environmentKey ||
        !Object.hasOwn(catalog, conditions.vehicle) || run.time > recordingRules(conditions.vehicle).limit ||
        scoreGroupKey('personal', score) !== scoreGroupKey('personal', conditions) ||
        !validResultTiming(run.time, run.splits) || !Array.isArray(run.samples) ||
        run.samples.length && !validReplay(run, run.splits.length)) return null;

    let reason = '';
    if (![LEGACY_RIDE_RULES_REVISION, RIDE_RULES_REVISION].includes(conditions.rulesRevision)) reason = '规则未核实';
    else if (!score.parts || Object.keys(score.parts).length !== Object.keys(parts).length ||
        Object.entries(parts).some(([slot, options]) => !Object.hasOwn(options, score.parts[slot]))) reason = '预算未核实';
    else if (tuning.summarize(conditions.vehicle, score.parts).illegal) return null;

    const ref = score.routeRef;
    if (!ref || ref.campus !== conditions.mapId || ref.mapRevision !== conditions.mapRevision || ref.layout !== conditions.layout) return null;
    const allowedMedals = !reason && score.medalEnvironmentKey === conditions.environmentKey && Array.isArray(run.medals)
      ? mergeRaceMedals(run.medals.filter(receipt => receipt?.time >= run.time && receipt.time <= recordingRules(conditions.vehicle).limit))
      : [];
    if (!mapDefinition(conditions.mapId, conditions.mapRevision)) reason ||= '地图修订未安装';
    else {
      if (canonicalRouteKey(ref) !== conditions.routeKey) return null;
      const resolved = resolveRouteRef(ref, { makeNetworkCourse, makeSeedCourse, networkFor: networkForCampus });
      let event = resolved?.key === conditions.routeKey ? resolved.event : null;
      if (!event && currentEvent) {
        const current = personalConditions(currentEvent, conditions.vehicle, conditions.environmentKey, conditions.rulesRevision);
        if (current && scoreGroupKey('personal', current) === scoreGroupKey('personal', conditions)) event = currentEvent;
      }
      if (!event) reason ||= '赛道布局未核实';
      else if (!rideEnvironmentFromKey(event, conditions.environmentKey) || !validResultTiming(run.time, run.splits, event.gates.length)) return null;
      const medals = event && raceEnvironmentKey(event) === conditions.environmentKey ? allowedMedals : [];
      return { run, conditions, reason, medals };
    }
    return { run, conditions, reason, medals: allowedMedals };
  } catch { return null; }
}

/** @param {string} key @param {string | null} current @param {string} incoming */
export function mergeGroupedPersonalResults(key, current, incoming) {
  const candidate = readGroupedPersonalResult(incoming, key);
  if (!candidate) return current;
  const existing = readGroupedPersonalResult(current, key);
  if (!existing) return incoming;
  if (candidate.reason || existing.run.score.attemptId === candidate.run.score.attemptId &&
      (existing.run.time !== candidate.run.time || JSON.stringify(existing.run.splits) !== JSON.stringify(candidate.run.splits))) return current;
  if (existing.reason) return incoming;
  const best = candidate.run.time < existing.run.time ? candidate.run : existing.run;
  const medals = mergeRaceMedals(existing.medals, candidate.medals);
  return JSON.stringify({ ...best, medals });
}
