// @ts-check
import { getActiveCampus, setActiveCampus, worldState } from '../core/state.js';
import { clearWorldShapes, sceneLists } from '../world/geometry.js';
import { buildRidingScene } from '../world/scene-builder.js';
import { prepareRoomMapReturn } from '../world/map-packages.js';

function captureScene() {
  const previous = getActiveCampus();
  const lists = sceneLists.map(items => items.slice());
  const { ridingObstacles, groundSurfaces, indexedRoads, seededLayout, trafficSceneRevision } = worldState;
  return () => {
    setActiveCampus(previous);
    for (const [index, items] of sceneLists.entries()) {
      items.length = 0;
      for (const item of lists[index]) items.push(item);
    }
    Object.assign(worldState, { ridingObstacles, groundSurfaces, indexedRoads, seededLayout, trafficSceneRevision });
  };
}

/** Re-emit the lost geometry only. Restore the live actors before uploading
 * their models, since traffic formations look them up by object identity. */
export function rebuildRidingGeometry() {
  const restore = captureScene();
  try {
    buildRidingScene(getActiveCampus(), { geometryOnly: true, upload: true });
  } catch (error) {
    clearWorldShapes();
    throw error;
  } finally {
    restore();
  }
}

/**
 * @template T
 * @param {string} destination
 * @param {() => T} prepare
 * @returns {T}
 */
export function loadTravelDestination(destination, prepare) {
  const restore = captureScene();
  try {
    setActiveCampus(destination);
    buildRidingScene(destination, { upload: true });
    return prepare();
  } catch (error) {
    restore();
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
