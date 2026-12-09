// @ts-check
import sharedRules from '../data/shared-rules.cjs';
import { readSeedCode } from './seed-code.js';
import {
  routeCampus, routeNetworkRevision, routeRules, routeSources,
} from '../data/routes.js';
import { supportsRouteSource } from '../data/maps.js';

const {
  ROUTE_NETWORK_PATTERN: NETWORK_PATTERN,
  ROUTE_TOKEN_PATTERN: TOKEN_PATTERN,
  encodeCanonicalRouteCode,
  normalizeRouteDirection: normalizeDirection,
  normalizeRouteEdges,
  parseCanonicalRouteCode,
} = sharedRules;

/**
 * @typedef {ReturnType<typeof routeCampus> & string} RouteCampus
 * @typedef {'fixed' | 'seed' | 'network'} RouteSource
 * @typedef {'forward' | 'reverse'} RouteDirection
 * @typedef {{ id: string, direction: 1 | -1 }} RouteEdge
 * @typedef {{ direction: RouteDirection, laps: number }} RouteVariant
 * @typedef {object} RouteRef
 * @property {number} schemaVersion
 * @property {RouteCampus} campus
 * @property {RouteSource} source
 * @property {string | null} id
 * @property {string | null} seed
 * @property {string | null} networkRevision
 * @property {readonly RouteEdge[]} edges
 * @property {Readonly<RouteVariant>} variant
 * @property {string} [layout]
 * @property {string} [mapRevision]
 */

/**
 * @param {unknown} edges
 * @returns {RouteEdge[] | null}
 */
function normalizeEdges(edges) {
  return normalizeRouteEdges(edges, routeRules);
}

/**
 * @param {unknown} value
 * @param {RouteCampus} campus
 * @param {string | undefined} mapRevision
 * @returns {string | null}
 */
function normalizeSeed(value, campus, mapRevision) {
  if (typeof value !== 'string') return null;
  const seed = readSeedCode(value, campus, mapRevision);
  return seed && seed.length <= routeRules.maxSeedLength ? seed : null;
}

/**
 * @param {RouteRef} route
 * @returns {Readonly<RouteRef>}
 */
function freezeRoute(route) {
  if (route.edges) Object.freeze(route.edges);
  if (route.variant) Object.freeze(route.variant);
  return Object.freeze(route);
}

/**
 * Convert a route-like object to the small, serializable RouteRef contract.
 * This function deliberately does not inspect a map.  Map connectivity and
 * length checks belong to the resolver/validation layer.
 * @param {unknown} input
 * @returns {Readonly<RouteRef> | null}
 */
export function normalizeRouteSpec(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const raw = /** @type {Record<string, any>} */ (input);
  const schemaVersion = Number(raw.schemaVersion ?? routeRules.schemaVersion);
  if (schemaVersion !== routeRules.schemaVersion) return null;
  const campus = /** @type {RouteCampus | null} */ (routeCampus(raw.campus));
  if (!campus) return null;
  let source = raw.source;
  if (!source) source = raw.edges?.length ? 'network' : raw.seed ? 'seed' : 'fixed';
  if (!routeSources.includes(source)) return null;
  const routeSource = /** @type {RouteSource} */ (source);

  const variantInput = raw.variant ?? {};
  const direction = normalizeDirection(variantInput.direction ?? raw.direction);
  const laps = Number(variantInput.laps ?? raw.laps ?? 1);
  if (!direction || !Number.isInteger(laps) || laps < 1 || laps > routeRules.maxLaps) return null;
  const edges = normalizeEdges(raw.edges);
  if (!edges) return null;
  const mapRevision = raw.mapRevision;
  if (mapRevision !== undefined && (typeof mapRevision !== 'string' || !TOKEN_PATTERN.test(mapRevision))) return null;
  if (!supportsRouteSource(campus, routeSource, mapRevision) || (routeSource !== 'network' && edges.length)) return null;

  /** @type {RouteRef} */
  const route = {
    schemaVersion,
    campus,
    source: routeSource,
    id: null,
    seed: null,
    networkRevision: null,
    edges,
    variant: { direction, laps },
    ...(mapRevision === undefined ? {} : { mapRevision }),
  };
  if (routeSource === 'fixed') {
    if (typeof raw.id !== 'string' || !TOKEN_PATTERN.test(raw.id) || raw.id.length > routeRules.maxRouteIdLength) return null;
    route.id = raw.id;
  } else if (routeSource === 'seed') {
    route.seed = normalizeSeed(raw.seed ?? raw.id, campus, mapRevision);
    if (!route.seed) return null;
    route.id = typeof raw.id === 'string' && TOKEN_PATTERN.test(raw.id) ? raw.id : `seed-${route.seed}`;
  } else {
    const rev = typeof raw.networkRevision === 'string' ? raw.networkRevision : routeNetworkRevision(campus, mapRevision);
    route.networkRevision = rev;
    if (!rev || !NETWORK_PATTERN.test(rev) || rev.length > routeRules.maxNetworkRevisionLength || !edges.length) return null;
  }
  if (raw.layout !== undefined) {
    if (typeof raw.layout !== 'string' || !/^[0-9a-f]{8}$/i.test(raw.layout)) return null;
    route.layout = raw.layout.toLowerCase();
  }
  return freezeRoute(route);
}

/**
 * Parse the compact `R1.campus.source.payload.direction.laps[.edges]` form.
 * @param {unknown} text
 * @param {string} [mapRevision]
 * @returns {Readonly<RouteRef> | null}
 */
export function parseRouteCode(text, mapRevision) {
  return parseCanonicalRouteCode(text, routeCampus, normalizeRouteSpec, mapRevision, routeRules);
}

/**
 * Encode a route spec into a shareable `R1...` code string.
 * @param {unknown} input
 * @returns {string | null}
 */
export function encodeRouteCode(input) {
  return encodeCanonicalRouteCode(normalizeRouteSpec(input), routeRules);
}

/**
 * @param {unknown} input
 * @returns {boolean}
 */
export function isValidRouteSpec(input) {
  return normalizeRouteSpec(input) !== null;
}

export { normalizeDirection as normalizeRouteDirection };
