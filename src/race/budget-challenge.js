// @ts-check
import { mapDefinition } from '../data/maps.js';
import { routeRules, routeSources, workshopDurationMs } from '../data/routes.js';
import { rideEnvironmentFromKey } from './environment-key.js';
import { normalizeRouteSpec, parseRouteCode } from './route-code.js';
import { scoreGroupKey } from './score-group.js';

/**
 * @typedef {import('./route-code.js').RouteRef} RouteRef
 * @typedef {import('./score-group.js').CompetitionConditions} CompetitionConditions
 * @typedef {import('./environment-key.js').RaceCourse & {length?:number, gates: readonly unknown[]}} ChallengeCourse
 * @typedef {Readonly<{
 *   route: Readonly<RouteRef>, event: ChallengeCourse, key: string, layout: string, mapRevision: string
 * }>} ResolvedChallengeRoute
 * @typedef {Readonly<Record<string, string>>} ChallengeParts
 * @typedef {Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, number>>>>>>} PartPrices
 * @typedef {{
 *   prices: PartPrices,
 *   violation(vehicle: string, parts: ChallengeParts, policy: string, limit: number): string,
 *   summarize(vehicle: string, parts: ChallengeParts): {total: number},
 * }} ChallengeRuleSet
 * @typedef {{
 *   resolveRoute(route: Readonly<RouteRef>, options: {mapRevision: string}): ResolvedChallengeRoute | null,
 *   rulesFor(revision: string): ChallengeRuleSet | null,
 * }} ChallengeDependencies
 * @typedef {Readonly<{
 *   format: 'BudgetChallenge', schemaVersion: 1, challengeId: string, routeRef: Readonly<RouteRef>, layout: string,
 *   mapRevision: string, environmentKey: string, vehicle: string, budgetLimit: number, rulesRevision: string
 * }>} BudgetChallenge
 * @typedef {Readonly<{
 *   challenge: BudgetChallenge, route: ResolvedChallengeRoute,
 *   environment: import('../world/ride-environment.js').RideEnvironment, rules: ChallengeRuleSet, groupKey: string
 * }>} VerifiedBudgetChallenge
 * @typedef {CompetitionConditions & Readonly<{
 *   attemptId: string, gameVersion: string, challengeId: string, participantId: string, budgetLimit: number,
 *   parts: ChallengeParts
 * }>} BudgetAttemptSnapshot
 * @typedef {Readonly<{
 *   format: 'ChallengeResult', schemaVersion: 1, snapshot: BudgetAttemptSnapshot, timeMs: number, splitsMs: readonly number[]
 * }>} ChallengeResult
 * @typedef {{ status: string, attemptId: string, snapshot: unknown,
 *   facts?: { completion?: string, challengeEligible?: boolean, timeMs?: number, splitsMs?: readonly number[] }
 * }} CompletedChallengeAttempt
 */

export class BudgetChallengeError extends Error {
  /** @param {string} field @param {string} detail */
  constructor(field, detail) {
    super(`${field} ${detail}`);
    this.name = 'BudgetChallengeError';
    this.field = field;
  }
}

/** @param {unknown} value @param {string} field @returns {Record<string, unknown>} */
function readObject(value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new BudgetChallengeError(field, '需要 JSON 对象');
  }
  return /** @type {Record<string, unknown>} */ (value);
}

/** @param {unknown} value @param {string} field @returns {string} */
function readText(value, field) {
  if (typeof value !== 'string' || value.trim() !== value || !value) {
    throw new BudgetChallengeError(field, '缺少值或格式无效');
  }
  return value;
}

/** @param {Record<string, unknown>} value @param {string} format */
function checkFormat(value, format) {
  if (value.format !== format) throw new BudgetChallengeError('format', '文件类型无效');
  if (value.schemaVersion !== 1) throw new BudgetChallengeError('schemaVersion', '文件版本不兼容');
}

/** @param {unknown} value @param {string} field @param {unknown} expected */
function checkMatch(value, field, expected) {
  if (value !== expected) throw new BudgetChallengeError(field, '与挑战条件不符');
}

/**
 * @param {unknown} value
 * @param {ChallengeDependencies} dependencies
 * @param {boolean} issue
 * @returns {VerifiedBudgetChallenge}
 */
function prepareBudgetChallenge(value, { resolveRoute, rulesFor }, issue) {
  const input = readObject(value, 'challenge');
  if (!issue) checkFormat(input, 'BudgetChallenge');
  const challengeId = readText(input.challengeId, 'challengeId');
  const mapRevision = readText(input.mapRevision, 'mapRevision');
  const rulesRevision = readText(input.rulesRevision, 'rulesRevision');
  const vehicle = readText(input.vehicle, 'vehicle');
  const { budgetLimit } = input;
  if (typeof budgetLimit !== 'number' || !Number.isSafeInteger(budgetLimit) || budgetLimit <= 0) {
    throw new BudgetChallengeError('budgetLimit', '预算必须为正整数元');
  }
  const rules = rulesFor(rulesRevision);
  if (!rules) throw new BudgetChallengeError('rulesRevision', `缺少规则或价表 ${rulesRevision}`);
  if (!Object.hasOwn(rules.prices, vehicle)) throw new BudgetChallengeError('vehicle', '车型未知');

  const inputRoute = typeof input.routeRef === 'string' ? parseRouteCode(input.routeRef) : normalizeRouteSpec(input.routeRef);
  if (!inputRoute) {
    const archivedRoute = /** @type {Partial<RouteRef> | null} */ (input.routeRef);
    if (archivedRoute?.schemaVersion === routeRules.schemaVersion && archivedRoute.source && routeSources.includes(archivedRoute.source) &&
        typeof archivedRoute.campus === 'string' && archivedRoute.campus && archivedRoute.mapRevision === mapRevision &&
        !mapDefinition(archivedRoute.campus, mapRevision)) {
      throw new BudgetChallengeError('routeRef', `无法重建 ${archivedRoute.campus} 的路线，所需地图修订为 ${mapRevision}`);
    }
    throw new BudgetChallengeError('routeRef', '路线码或路线类型无效');
  }
  const { layout: declaredRouteLayout, ...routeToResolve } = inputRoute;
  const route = resolveRoute(routeToResolve, { mapRevision });
  if (!route) throw new BudgetChallengeError('routeRef', `无法重建 ${inputRoute.campus} 的路线，所需地图修订为 ${mapRevision}`);
  checkMatch(route.mapRevision, 'mapRevision', mapRevision);
  if (!/^[a-f0-9]{8}$/.test(route.layout)) throw new BudgetChallengeError('layout', '未取得实测赛道指纹');
  if (declaredRouteLayout !== undefined) checkMatch(declaredRouteLayout, 'routeRef.layout', route.layout);
  if (!issue || input.layout !== undefined) checkMatch(input.layout, 'layout', route.layout);
  const environmentKey = readText(input.environmentKey, 'environmentKey');
  const environment = rideEnvironmentFromKey(route.event, environmentKey);
  if (!environment) {
    throw new BudgetChallengeError('environmentKey', '无法还原指定路线的比赛环境');
  }
  const routeRef = Object.freeze({
    ...route.route,
    edges: Object.freeze(route.route.edges.map(edge => Object.freeze({ ...edge }))),
    variant: Object.freeze({ ...route.route.variant }),
    layout: route.layout,
  });
  /** @type {BudgetChallenge} */
  const challenge = Object.freeze({
    format: 'BudgetChallenge', schemaVersion: 1, challengeId, routeRef,
    layout: route.layout, mapRevision, environmentKey, vehicle, budgetLimit, rulesRevision,
  });
  const conditions = { ...challenge, mapId: routeRef.campus, routeKey: route.key };
  return Object.freeze({ challenge, route, environment, rules, groupKey: scoreGroupKey('budget-challenge', conditions, challenge) });
}

/** @param {unknown} draft @param {ChallengeDependencies} dependencies */
export function issueBudgetChallenge(draft, dependencies) {
  return prepareBudgetChallenge(draft, dependencies, true);
}

/** @param {unknown} file @param {ChallengeDependencies} dependencies */
export function readBudgetChallenge(file, dependencies) {
  return prepareBudgetChallenge(file, dependencies, false);
}

/**
 * @param {VerifiedBudgetChallenge} verified
 * @param {unknown} value
 * @returns {{parts: ChallengeParts, cost: number}}
 */
export function verifyChallengeParts({ challenge, rules }, value) {
  const input = readObject(value, 'parts');
  const catalog = rules.prices[challenge.vehicle];
  /** @type {Record<string, string>} */
  const parts = {};
  for (const [slot, options] of Object.entries(catalog)) {
    if (!Object.hasOwn(input, slot)) throw new BudgetChallengeError(`parts.${slot}`, '缺少配件槽位');
    const id = input[slot];
    if (typeof id !== 'string' || !Object.hasOwn(options, id)) {
      throw new BudgetChallengeError(`parts.${slot}`, '该车型的槽位中没有此配件');
    }
    parts[slot] = id;
  }
  for (const slot of Object.keys(input)) {
    if (!Object.hasOwn(catalog, slot)) throw new BudgetChallengeError(`parts.${slot}`, '该车型没有此槽位');
  }
  const violation = rules.violation(challenge.vehicle, parts, 'open', challenge.budgetLimit);
  if (violation) throw new BudgetChallengeError('parts', violation);
  return { parts: Object.freeze(parts), cost: rules.summarize(challenge.vehicle, parts).total };
}

/**
 * @param {VerifiedBudgetChallenge} verified
 * @param {unknown} value
 * @returns {{snapshot: BudgetAttemptSnapshot, cost: number}}
 */
export function verifyBudgetAttempt(verified, value) {
  const { challenge, route } = verified;
  const input = readObject(value, 'snapshot');
  const conditions = {
    challengeId: challenge.challengeId, mapId: challenge.routeRef.campus, routeKey: route.key,
    layout: challenge.layout, mapRevision: challenge.mapRevision, environmentKey: challenge.environmentKey,
    vehicle: challenge.vehicle, budgetLimit: challenge.budgetLimit, rulesRevision: challenge.rulesRevision,
  };
  for (const [field, expected] of Object.entries(conditions)) checkMatch(input[field], field, expected);
  const attemptId = readText(input.attemptId, 'attemptId');
  const gameVersion = readText(input.gameVersion, 'gameVersion');
  const participantId = readText(input.participantId, 'participantId');
  const { parts, cost } = verifyChallengeParts(verified, input.parts);
  return { snapshot: Object.freeze({ ...conditions, attemptId, gameVersion, participantId, parts }), cost };
}

/** @param {unknown} value */
function challengeResultEnvelope(value) {
  const input = readObject(value, 'result');
  checkFormat(input, 'ChallengeResult');
  return input;
}

/** @param {unknown} value */
export function challengeIdForResult(value) {
  const { snapshot } = challengeResultEnvelope(value);
  return readText(readObject(snapshot, 'snapshot').challengeId, 'challengeId');
}

/**
 * @param {VerifiedBudgetChallenge} verified
 * @param {unknown} value
 * @returns {{result: ChallengeResult, groupKey: string, cost: number}}
 */
export function readChallengeResult(verified, value) {
  const input = challengeResultEnvelope(value);
  const { snapshot, cost } = verifyBudgetAttempt(verified, input.snapshot);
  const { timeMs, splitsMs } = input;
  if (typeof timeMs !== 'number' || !Number.isFinite(timeMs) || timeMs <= 0 || !Number.isSafeInteger(Math.ceil(timeMs))) {
    throw new BudgetChallengeError('timeMs', '完赛用时无效');
  }
  if (verified.route.route.source === 'network' && timeMs > workshopDurationMs(verified.route.event.length)) {
    throw new BudgetChallengeError('timeMs', '工坊比赛已超时');
  }
  if (!Array.isArray(splitsMs) || splitsMs.length !== verified.route.event.gates.length ||
      splitsMs[0] < 0 || splitsMs.at(-1) !== timeMs ||
      splitsMs.some((split, index) => !Number.isFinite(split) || index > 0 && split <= splitsMs[index - 1])) {
    throw new BudgetChallengeError('splitsMs', '分段数量、顺序或终点用时与赛道不符');
  }
  const result = /** @type {ChallengeResult} */ (Object.freeze({
    format: 'ChallengeResult', schemaVersion: 1, snapshot, timeMs, splitsMs: Object.freeze([...splitsMs]),
  }));
  return { result, groupKey: verified.groupKey, cost };
}

/**
 * @param {VerifiedBudgetChallenge} verified
 * @param {CompletedChallengeAttempt} attempt
 * @returns {ChallengeResult}
 */
export function resultFromBudgetAttempt(verified, attempt) {
  if (attempt.status !== 'completed' || attempt.facts?.completion !== 'full' || attempt.facts.challengeEligible !== true) {
    throw new BudgetChallengeError('attemptId', '只有符合挑战规则的完整完赛才能导出成绩');
  }
  const { snapshot, attemptId, facts: { timeMs, splitsMs } } = attempt;
  const fields = readObject(snapshot, 'snapshot');
  checkMatch(fields.attemptId, 'attemptId', attemptId);
  return readChallengeResult(verified, { format: 'ChallengeResult', schemaVersion: 1, snapshot, timeMs, splitsMs }).result;
}
