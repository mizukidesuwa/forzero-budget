// @ts-check
const {
  ROUTE_RULES,
  CAMPUS_NETWORKS,
  ROUTE_TOKEN_PATTERN: TOKEN,
  ROUTE_NETWORK_PATTERN: NETWORK,
  encodeCanonicalRouteCode,
  mapDefinition,
  routeEnvelope,
  parseCanonicalRouteCode,
  supportsRouteSource,
} = require('./shared-rules.cjs');

/** @typedef {import('../src/data/shared-rules.cjs').RouteRef} RouteRef */
/** @typedef {(campus:string, revision?:string)=>Pick<import('../src/data/maps.cjs').MapDefinition,'seed'|'workshop'|'online'>|null} Lookup */
/** @param {string} value */
function campus(value) { return mapDefinition(value) ? value : null; }
/** @param {unknown} value @param {Lookup} [lookup] @returns {RouteRef|null} */
function normalizeRoute(value, lookup = mapDefinition) {
  const envelope = routeEnvelope(value);
  if (!envelope) return null;
  const {raw:input, route} = envelope;
  const {campus:camp, source, mapRevision} = route;
  const map = lookup(camp, mapRevision);
  if (!map || !(lookup === mapDefinition ? supportsRouteSource(camp, source, mapRevision) : map.online.includes(source))) return null;
  if (source === 'fixed') {
    if (typeof input.id !== 'string' || !TOKEN.test(input.id) || input.id.length > ROUTE_RULES.maxRouteIdLength) return null;
    route.id = input.id;
  } else if (source === 'seed') {
    const seed = typeof input.seed === 'string' ? input.seed : input.id;
    if (!map.seed || typeof seed !== 'string' || !/^[A-Z][0-9]-[A-Z0-9]{1,12}$/.test(seed) ||
        seed.slice(0, 2) !== map.seed.prefix + map.seed.version) return null;
    route.seed = seed;
    route.id = typeof input.id === 'string' && TOKEN.test(input.id) ? input.id : `seed-${seed}`;
  } else {
    if (!map.workshop) return null;
    route.networkRevision = typeof input.networkRevision === 'string' ? input.networkRevision : map.workshop.revision;
    if (!NETWORK.test(route.networkRevision) || route.networkRevision.length > ROUTE_RULES.maxNetworkRevisionLength) return null;
  }
  return route;
}
/** @param {unknown} route @param {Lookup} [lookup] @returns {string|null} */
function encodeRoute(route, lookup = mapDefinition) {
  return encodeCanonicalRouteCode(normalizeRoute(route, lookup), ROUTE_RULES);
}
/** @param {unknown} text @param {string} [mapRevision] @returns {RouteRef|null} */
function parseRouteCode(text, mapRevision) {
  return parseCanonicalRouteCode(text, campus, normalizeRoute, mapRevision, ROUTE_RULES);
}
module.exports = { CAMPUS_NETWORKS, normalizeRoute, parseRouteCode, encodeRoute };
