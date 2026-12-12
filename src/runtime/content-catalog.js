// @ts-check
import { mapContentKey, matchesMap } from '../core/content-identity.js';
import { mapDefinition } from '../data/maps.js';
import { courierLandmarkAt } from '../race/courier.js';
import { getCampusProvider } from '../world/registry.js';
import { resolveRouteRef } from '../world/route-resolver.js';
import { makeNetworkCourse, makeSeedCourse, networkForCampus } from '../world/seed-courses.js';

/** @typedef {import('../race/story-package.js').StoryParameters} ParametersForActivity */

/** Resolve on each use. Room overrides and deferred removal may change the selected revision.
 * @param {string} mapId @param {string|null} [revision]
 */
export function mapContent(mapId, revision = null) {
  const selected = mapDefinition(mapId);
  const mapRevision = revision ?? selected?.mapRevision;
  if (!mapRevision) return null;
  const dependency = { mapId, mapRevision };
  const definition = mapDefinition(mapId, mapRevision);
  const provider = getCampusProvider(mapId, mapRevision);
  if (!matchesMap(dependency, definition) || !provider) return null;
  return Object.freeze({
    ...dependency, key: mapContentKey(mapId, mapRevision), selected: matchesMap(dependency, selected),
    courses: provider.getCourses?.() ?? [],
    /** @param {string} id */
    landmark: id => courierLandmarkAt(mapId, id, mapRevision),
  });
}

/** A file can refer to an installed, currently unselected map revision.
 * @param {unknown} route @param {{mapRevision:string}} options
 */
export function resolveContentRoute(route, {mapRevision}) {
  const resolved = resolveRouteRef(route, { mapRevision, makeSeedCourse, makeNetworkCourse, networkFor: networkForCampus });
  if (!resolved?.route || resolved.mapRevision !== mapRevision || !mapContent(resolved.route.campus, mapRevision)) return null;
  return resolved;
}

/** @param {ParametersForActivity} parameters */
export function activityRoute({mapId, mapRevision, routeCode}) {
  const resolved = resolveContentRoute(routeCode, {mapRevision});
  return resolved?.route?.campus === mapId ? resolved : null;
}

/** @type {import('../race/story-package.js').StoryContent} */
export const storyContent = Object.freeze({
  map: (id, revision) => Boolean(mapContent(id, revision)),
  route: parameters => Boolean(activityRoute(parameters)),
  landmark: ({mapId, mapRevision, landmarkId}) => Boolean(landmarkId && mapContent(mapId, mapRevision)?.landmark(landmarkId)),
});
