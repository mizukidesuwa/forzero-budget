// @ts-check
import { getActiveCampus, setActiveCampus, worldState } from '../core/state.js';
import { clearWorldShapes, sceneLists } from '../world/geometry.js';
import { buildRidingScene } from '../world/scene-builder.js';
import { prepareRoomMapReturn } from '../world/map-packages.js';

/**
 * @template T
 * @param {string} destination
 * @param {() => T} prepare
 * @returns {T}
 */
export function loadTravelDestination(destination, prepare) {
  const previous = getActiveCampus();
  const lists = sceneLists.map(items => items.slice());
  const { ridingObstacles, groundSurfaces, indexedRoads, seededLayout, trafficSceneRevision } = worldState;
  try {
    setActiveCampus(destination);
    buildRidingScene(destination);
    return prepare();
  } catch (error) {
    setActiveCampus(previous);
    for (const [index, items] of sceneLists.entries()) {
      items.length = 0;
      for (const item of lists[index]) items.push(item);
    }
    Object.assign(worldState, { ridingObstacles, groundSurfaces, indexedRoads, seededLayout, trafficSceneRevision });
    clearWorldShapes();
    throw error;
  }
}

/** The current scene stays alive through validation and upload. Only room exits may fall back to SZU.
 * @template T
 * @param {{initial:T, upload:(mapId:string)=>T, dispose:(scene:T)=>void}} adapters
 */
export function createWorldLifecycle({ initial, upload, dispose }) {
  let current = initial;
  /** @param {string} id @param {boolean} returning @param {()=>void} validate */
  function prepare(id, returning, validate) {
    const rollback = returning ? prepareRoomMapReturn(id) : null;
    try {
      return loadTravelDestination(id, () => {
        validate();
        return upload(id);
      });
    } catch (error) {
      rollback?.();
      throw error;
    }
  }
  return {
    get current() { return current; },
    /** @param {string} destination @param {boolean} returning @param {()=>void} [validate] */
    travel(destination, returning, validate = () => {}) {
      let next;
      try {
        next = prepare(destination, returning, validate);
      } catch (error) {
        if (!returning || destination === 'szu') throw error;
        next = prepare('szu', true, validate);
      }
      const previous = current;
      current = next;
      dispose(previous);
      return current;
    },
  };
}
