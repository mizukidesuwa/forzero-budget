// @ts-check
import sharedRules from './shared-rules.cjs';
import { mapDefinition } from './maps.js';

export const routeRules = sharedRules.ROUTE_RULES;
/** @type {readonly import('./maps.cjs').RouteSource[]} */
export const routeSources = Object.freeze(['fixed', 'seed', 'network']);
export const routeDirections = Object.freeze(['forward', 'reverse']);

/** @param {unknown} value */
export function routeCampus(value) {
  const campus = String(value ?? '').trim().toLowerCase();
  return mapDefinition(campus) ? campus : null;
}

/** @param {string} campus @param {string | null} [mapRevision] */
export function routeNetworkRevision(campus, mapRevision) {
  return mapDefinition(campus, mapRevision)?.workshop?.revision ?? null;
}
