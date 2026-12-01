// @ts-check
import { mapDefinition } from '../data/maps.js';
import { getActiveCampus, worldState } from '../core/state.js';
import { sampleMeshSurface } from './mesh-surface.js';
import { getCampusProvider } from './registry.js';

/** @param {number} x @param {number} z */
export function safeToRide(x, z, exploring = false, skipHazard = false, campus = getActiveCampus()) {
  const p = getCampusProvider(campus);
  return p?.safeToRide ? p.safeToRide(x, z, exploring, skipHazard) : false;
}

/** @param {number} x @param {number} z */
export function surfaceAt(x, z, exploring = false, campus = getActiveCampus()) {
  const p = getCampusProvider(campus);
  return p?.surfaceAt ? p.surfaceAt(x, z, exploring) : false;
}

/** @param {number} x @param {number} z */
export function surfaceKindAt(x, z, exploring = false, campus = getActiveCampus()) {
  return providerSurfaceKind(getCampusProvider(campus), x, z, exploring);
}

/** @param {ReturnType<typeof getCampusProvider>} provider @param {number} x @param {number} z @param {boolean} exploring */
function providerSurfaceKind(provider, x, z, exploring) {
  return provider?.surfaceKindAt?.(x, z, exploring) ?? (provider?.surfaceAt?.(x, z, exploring) ? 'paved' : 'grass');
}

/** @param {number} x @param {number} z */
export function buildingAt(x, z, margin = .38, y = 0, campus = getActiveCampus()) {
  const p = getCampusProvider(campus);
  return p?.buildingAt ? p.buildingAt(x, z, margin, y) : null;
}

/** @param {number} x @param {number} z */
export function cityWallAt(x, z, y = 0, campus = getActiveCampus()) {
  const p = getCampusProvider(campus);
  return p?.cityWallAt ? p.cityWallAt(x, z, y) : false;
}

/** @param {number} x @param {number} z */
export function rideElevation(x, z, campus = getActiveCampus()) {
  const p = getCampusProvider(campus);
  return p?.rideElevation ? p.rideElevation(x, z) : terrainMeshHeight(x, z, campus) ?? 0;
}

/** World-space height sampled from the rendered terrain, when available. @param {number} x @param {number} z */
export function terrainMeshHeight(x, z, campus = getActiveCampus()) {
  const revision = mapDefinition(campus)?.mapRevision ?? null;
  return revisionMeshHeight(campus, revision, x, z, getCampusProvider(campus, revision));
}

/**
 * @param {string} campus @param {string | null} revision @param {number} x @param {number} z
 * @param {ReturnType<typeof getCampusProvider>} provider
 * @returns {number | null}
 */
function revisionMeshHeight(campus, revision, x, z, provider) {
  const obstacles = /** @type {ReturnType<typeof import('./collision-index.js').indexRidingObstacles> | null} */ (worldState.ridingObstacles);
  if (obstacles && obstacles.region === campus && obstacles.mapRevision === revision) {
    return sampleMeshSurface(obstacles.ground, x, z)?.height ?? null;
  }
  return provider?.terrainMeshHeight?.(x, z) ?? null;
}

/** @param {readonly number[]} position */
export function onCampusGround([x, y, z], campus = getActiveCampus()) {
  return [x, y + rideElevation(x, z, campus), z];
}

/** @param {readonly number[]} position @param {number} heading */
export function riderGrade(position, heading, campus = getActiveCampus()) {
  const p = getCampusProvider(campus);
  return p?.riderGrade ? p.riderGrade(position, heading) : 0;
}

/** @param {number} x @param {number} z */
export function waterHazardAt(x, z, campus = getActiveCampus()) {
  const p = getCampusProvider(campus);
  return p?.waterHazardAt ? p.waterHazardAt(x, z) : false;
}

/** @param {number} x @param {number} z */
export function nearestSafeRoad(x, z, campus = getActiveCampus()) {
  const p = getCampusProvider(campus);
  return p?.nearestSafeRoad ? p.nearestSafeRoad(x, z) : null;
}

/** @param {number} x @param {number} z */
export function flyoverAt(x, z, campus = getActiveCampus()) {
  const p = getCampusProvider(campus);
  return p?.flyoverAt ? p.flyoverAt(x, z) : null;
}

/** @param {number} x @param {number} z */
export function cliffHazardAt(x, z, y = 0, campus = getActiveCampus()) {
  const p = getCampusProvider(campus);
  return p?.cliffHazardAt ? p.cliffHazardAt(x, z, y) : null;
}

/** @typedef {{campus?: string, mapRevision?: string | null, flyover?: boolean}} CourseGroundReference */

/**
 * @param {CourseGroundReference | null | undefined} event @param {readonly number[]} p
 * @param {number | null | undefined} [rise] @returns {number[]}
 */
export function courseGround(event, p, rise) {
  const [x, y, z] = p;
  const campus = event?.campus ?? 'szu';
  const revision = event?.mapRevision ?? mapDefinition(campus)?.mapRevision ?? null;
  const provider = getCampusProvider(campus, revision);
  const ground = provider?.rideElevation?.(x, z) ?? revisionMeshHeight(campus, revision, x, z, provider) ?? 0;
  const deck = rise ?? (event?.flyover ? provider?.deckRiseAt?.(p) ?? 0 : 0);
  return [x, y + ground + deck, z];
}

/**
 * Bind every spatial lookup to one registered map revision. The live terrain
 * index is shared only when its map and revision match this query.
 * @param {string} [campus] @param {string | null} [mapRevision]
 */
export function createWorldQuery(campus = getActiveCampus(), mapRevision = null) {
  const revision = mapRevision ?? mapDefinition(campus)?.mapRevision ?? null;
  const provider = getCampusProvider(campus, revision);
  /** @param {number} x @param {number} z */
  const meshHeight = (x, z) => revisionMeshHeight(campus, revision, x, z, provider);
  /** @param {number} x @param {number} z */
  const elevation = (x, z) => provider?.rideElevation?.(x, z) ?? meshHeight(x, z) ?? 0;

  return {
    campus,
    mapRevision: revision,
    available: provider !== null,
    hasSurfaceKinds: Boolean(provider?.surfaceKindAt),
    /** @param {number} x @param {number} z */
    safeToRide: (x, z, exploring = false, skipHazard = false) => provider?.safeToRide?.(x, z, exploring, skipHazard) ?? false,
    /** @param {number} x @param {number} z */
    surfaceAt: (x, z, exploring = false) => provider?.surfaceAt?.(x, z, exploring) ?? false,
    /** @param {number} x @param {number} z */
    surfaceKindAt: (x, z, exploring = false) => providerSurfaceKind(provider, x, z, exploring),
    /** @param {number} x @param {number} z */
    buildingAt: (x, z, margin = .38, y = 0) => provider?.buildingAt?.(x, z, margin, y) ?? null,
    /** @param {number} x @param {number} z */
    cityWallAt: (x, z, y = 0) => provider?.cityWallAt?.(x, z, y) ?? false,
    rideElevation: elevation,
    terrainMeshHeight: meshHeight,
    /** @param {readonly number[]} position */
    onCampusGround: ([x, y, z]) => [x, y + elevation(x, z), z],
    /** @param {readonly number[]} position @param {number} heading */
    riderGrade: (position, heading) => provider?.riderGrade?.(position, heading) ?? 0,
    /** @param {number} x @param {number} z */
    waterHazardAt: (x, z) => provider?.waterHazardAt?.(x, z) ?? false,
    /** @param {number} x @param {number} z */
    nearestSafeRoad: (x, z) => provider?.nearestSafeRoad?.(x, z) ?? null,
    /** @param {number} x @param {number} z */
    flyoverAt: (x, z) => provider?.flyoverAt?.(x, z) ?? null,
    /** @param {number} x @param {number} z */
    cliffHazardAt: (x, z, y = 0) => provider?.cliffHazardAt?.(x, z, y) ?? null,
    /** @param {CourseGroundReference | null | undefined} event @param {readonly number[]} p @param {number | null} [rise] */
    courseGround(event, p, rise) {
      const [x, y, z] = p;
      const deck = rise ?? (event?.flyover ? provider?.deckRiseAt?.(p) ?? 0 : 0);
      return [x, y + elevation(x, z) + deck, z];
    },
  };
}
