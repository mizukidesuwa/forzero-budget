const {
  ROUTE_RULES,
  CAMPUS_NETWORKS,
  ROUTE_TOKEN_PATTERN: TOKEN,
  ROUTE_NETWORK_PATTERN: NETWORK,
  encodeCanonicalRouteCode,
  mapDefinition,
  normalizeRouteDirection: direction,
  normalizeRouteEdges: normalizeEdges,
  parseCanonicalRouteCode,
  supportsRouteSource,
} = require('./shared-rules.cjs');

function campus(value) { return mapDefinition(value) ? value : null; }
function normalizeRoute(input, lookup = mapDefinition) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const schemaVersion = Number(input.schemaVersion ?? 1);
  const camp = String(input.campus ?? '').toLowerCase();
  if (schemaVersion !== 1 || !camp) return null;
  const source = input.source ?? (input.networkRevision || input.edges?.length ? 'network' : input.seed ? 'seed' : 'fixed');
  if (!['fixed', 'seed', 'network'].includes(source)) return null;
  const variant = input.variant ?? {};
  const dir = direction(variant.direction ?? input.direction);
  const laps = Number(variant.laps ?? input.laps ?? 1);
  const edges = normalizeEdges(input.edges, ROUTE_RULES);
  if (!dir || !Number.isInteger(laps) || laps < 1 || laps > ROUTE_RULES.maxLaps || !edges) return null;
  const mapRevision = input.mapRevision;
  if (mapRevision !== undefined && (typeof mapRevision !== 'string' || !TOKEN.test(mapRevision))) return null;
  const map = lookup(camp, mapRevision);
  if (!map || !(lookup === mapDefinition ? supportsRouteSource(camp, source, mapRevision) : map.online.includes(source)) ||
      (source !== 'network' && edges.length)) return null;
  const route = { schemaVersion: 1, campus: camp, source, id: null, seed: null, networkRevision: null, edges, variant: { direction: dir, laps }, ...(mapRevision === undefined ? {} : { mapRevision }) };
  if (source === 'fixed') {
    if (typeof input.id !== 'string' || !TOKEN.test(input.id) || input.id.length > ROUTE_RULES.maxRouteIdLength) return null;
    route.id = input.id;
  } else if (source === 'seed') {
    const seed = typeof input.seed === 'string' ? input.seed : input.id;
    if (typeof seed !== 'string' || !/^[A-Z][0-9]-[A-Z0-9]{1,12}$/.test(seed) ||
        seed.slice(0, 2) !== map.seed.prefix + map.seed.version) return null;
    route.seed = seed;
    route.id = typeof input.id === 'string' && TOKEN.test(input.id) ? input.id : `seed-${seed}`;
  } else {
    route.networkRevision = typeof input.networkRevision === 'string' ? input.networkRevision : map.workshop.revision;
    if (!NETWORK.test(route.networkRevision) || route.networkRevision.length > ROUTE_RULES.maxNetworkRevisionLength || !edges.length) return null;
  }
  return route;
}
function encodeRoute(route, lookup = mapDefinition) {
  return encodeCanonicalRouteCode(normalizeRoute(route, lookup), ROUTE_RULES);
}
function parseRouteCode(text, mapRevision) {
  return parseCanonicalRouteCode(text, campus, normalizeRoute, mapRevision, ROUTE_RULES);
}
module.exports = { CAMPUS_NETWORKS, normalizeRoute, parseRouteCode, encodeRoute };
