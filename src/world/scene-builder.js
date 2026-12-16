import { withRandom } from '../core/math.js';
import { worldState } from '../core/state.js';
import { deferCourseBenchmarks } from '../race/records.js';
import { indexRidingObstacles, resetStreetIndex } from './collision-index.js';
import { getCampusProvider } from './registry.js';
import { buildCommute } from './commute.js';
import { clearWorldShapes, commuters, foliage, masonry, road, scenery, terrain, urban, sceneLists, worldShapes } from './geometry.js';
import { SceneShape } from '../core/shape.js';
import { mapDefinition, mapDefinitions, startingMapId } from '../data/maps.js';
import './maps/shunde.js';
import './maps/shunde2.js';
import './maps/gdut.js';
import './maps/zzu.js';
import './maps/whut.js';
import './maps/yuehai.js';
import './maps/bloomsbury.js';

export const campuses = Object.create(null);
export const coursesByCampus = Object.create(null);
export const courseByCampus = Object.create(null);
export let courses;

worldState.campuses = campuses;
worldState.coursesByCampus = coursesByCampus;

export function refreshPlayableMaps() {
  for (const id of Object.keys(campuses)) {
    if (mapDefinition(id)) continue;
    delete campuses[id];
    delete coursesByCampus[id];
    delete courseByCampus[id];
  }
  for (const map of mapDefinitions()) {
    const provider = getCampusProvider(map.id);
    if (!provider || coursesByCampus[map.id]?.[0]?.mapRevision === map.mapRevision) continue;
    const fixed = provider.getCourses?.();
    if (!provider.buildScene || !provider.safeToRide || !provider.surfaceAt || !provider.rideElevation ||
        !fixed || fixed.map(course => course.id).join(',') !== map.fixedCourses.join(',')) {
      throw new Error('Incomplete map provider: ' + map.id + '@' + map.mapRevision);
    }
    if ((map.workshop || map.seed) && !provider.timingSpan) throw new Error('Missing route timing geometry for ' + map.id);
    const spawnPoints = provider.getSpawnPoints?.();
    campuses[map.id] = spawnPoints ? { ...map.display, spawnPoints } : map.display;
    coursesByCampus[map.id] = fixed;
    courseByCampus[map.id] = fixed[0];
    for (const course of fixed) deferCourseBenchmarks(course);
  }
  courses = coursesByCampus[startingMapId()];
}

refreshPlayableMaps();

// A seeded revision usually emits exactly the same number of vertices on
// the return trip. Cache lengths only. A different count still grows normally.
const stagedLayers = worldShapes.filter(shape => shape instanceof SceneShape);
const layerSizes = new WeakMap();

export function buildRidingScene(campus, { legacyUclFence = false, geometryOnly = false, upload = false } = {}) {
  const definition = mapDefinition(campus);
  const provider = getCampusProvider(campus, definition?.mapRevision);
  if (!provider?.buildScene) throw new Error('Missing map provider: ' + campus);
  worldState.trafficSceneRevision++;
  worldState.ridingObstacles = null;
  worldState.seededLayout = null;
  worldState.groundSurfaces = null;
  resetStreetIndex();
  clearWorldShapes();
  const sizes = !legacyUclFence && layerSizes.get(provider);
  if (upload) {
    road.beginUpload(sizes?.road?.vertices ?? 0, sizes?.road?.indices, provider.visualRoads === true);
    terrain.beginUpload(sizes?.terrain?.vertices ?? 0, sizes?.terrain?.indices);
  }
  stagedLayers.forEach((shape, i) => {
    const size = sizes?.layers?.[i];
    // Foliage is permuted in place. Use fixed buffers for that hot pass.
    if (upload) shape.beginUpload(size?.vertices ?? 0,
      provider.visualSolids === true && (shape === masonry || shape === scenery || shape === urban),
      size?.indices, shape === foliage);
    else if (size) shape.resizeVertices(0, size.vertices);
  });
  // Only providers with write-only solids may defer foliage. In particular,
  // SZU raises already emitted vertices to the campus hill before upload.
  if (upload && provider.visualSolids === true) foliage.deferPrimitives();
  for (const items of sceneLists) items.length = 0;
  withRandom(definition?.sceneSeed ?? 30986, () => {
    provider.buildScene({ legacyUclFence });
    if (geometryOnly) return;
    provider?.buildTraffic?.();
    commuters.push(...buildCommute(campus,provider));
    worldState.ridingObstacles = indexRidingObstacles(campus, definition?.mapRevision ?? null);
    provider.refineCourses?.();
  });
  // The standard seed and provider revision determine immutable static placements.
  worldState.seededLayout = legacyUclFence ? null : provider;
  if (!legacyUclFence) {
    const capacity = shape => shape.borrowedGeometry ? null : { vertices: shape.vertices.length / 11, indices: shape.indices.length };
    layerSizes.set(provider, { layers: stagedLayers.map(capacity), road: capacity(road), terrain: capacity(terrain) });
  }
}
