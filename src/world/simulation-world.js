// @ts-check
import { worldState } from '../core/state.js';
import { campusFixtures, cityVehicles } from './geometry.js';
import { createWorldQuery } from './query.js';

/** Retain collision indices and actor definitions, never scene meshes or GPU resources.
 * @param {string} campus @param {string|null} [revision]
 */
export function captureSimulationWorld(campus, revision = null) {
  const { ridingObstacles, indexedRoads, groundSurfaces } = worldState;
  const index = /** @type {ReturnType<typeof import('./collision-index.js').indexRidingObstacles>|null} */ (ridingObstacles);
  if (!index || index.region !== campus || revision && index.mapRevision !== revision) {
    throw new Error('Build the requested scene before capturing its simulation world');
  }
  const scene = { activeCampus: campus, ridingObstacles, indexedRoads, groundSurfaces, fixtures: campusFixtures.slice() };
  const query = createWorldQuery(campus, index.mapRevision, scene);
  if (!query.available) throw new Error('Unavailable simulation map revision');
  return Object.freeze({ query, actors: cityVehicles.slice() });
}
