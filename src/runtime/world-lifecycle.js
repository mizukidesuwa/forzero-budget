// @ts-check
import { getActiveCampus, setActiveCampus, worldState } from '../core/state.js';
import { startingMapId } from '../data/maps.js';
import { clearWorldShapes, sceneLists } from '../world/geometry.js';
import { buildRidingScene, buildRidingSteps } from '../world/scene-builder.js';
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

/** Keep the active scene through validation and upload. A local touch trip
 * may evict reproducible geometry buffers, never the old simulation. When
 * evicted, rebuild the old geometry on failure before returning control.
 * Only room exits may fall back to the starting map.
 * @template T
 * @param {{initial:T, upload:(mapId:string)=>T, dispose:(scene:T)=>void,
 *   evictGeometry?:(scene:T)=>void}} adapters
 */
export function createWorldLifecycle({ initial, upload, dispose, evictGeometry }) {
  let current = initial;
  let drawable = true;
  /** @type {{request:{destination:string}, enter:()=>void, layers:Generator<void,T,void>, release?:()=>void}|null} */
  let staged = null;
  /** @param {T} next */
  function commit(next) {
    const previous = current;
    current = next;
    drawable = true;
    dispose(previous);
    return current;
  }
  /** On context loss the renderer will re-emit the current map after restore.
   * @param {boolean} [lost] */
  function cancelLocal(lost = false) {
    const job = staged;
    staged = null;
    try {
      job?.layers.return(current);
    } finally {
      job?.release?.();
      if (!drawable) {
        clearWorldShapes();
        if (!lost) {
          rebuildRidingGeometry();
          commit(upload(getActiveCampus()));
        }
      }
    }
  }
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
    get drawable() { return drawable; },
    get pending() { return staged?.request; },
    cancelLocal,
    /** Advance one touch upload batch, after the caller has revalidated the
     * attempt and selected revision. Expose the previous actors and queries
     * between frames. Only the private geometry writers span callbacks.
     * @template {{flush:()=>boolean,dispose:()=>void}} P
     * @param {{destination:string}} request
     * @param {(id:string,pages?:P)=>Generator<void,T,void>} layers
     * @param {(id:string)=>P|undefined} [startPages]
     * @returns {T|undefined} */
    advanceLocal(request, layers, startPages) {
      if (staged && staged.request !== request) throw Error('Stale travel request');
      const restore = captureScene();
      try {
        if (!staged) {
          const id = request.destination;
          drawable = false;
          evictGeometry?.(current);
          setActiveCampus(id);
          const pages=startPages?.(id);
          function* prepareLayers() {
            yield* buildRidingSteps(id, {upload:true,flushSolids:pages?.flush});
            yield;
            return yield* layers(id,pages);
          }
          staged = {request, enter:()=>{}, layers:prepareLayers(), release:pages?.dispose};
        } else staged.enter();
        const step = staged.layers.next();
        if (step.done) {
          staged.release?.();
          staged = null;
          return commit(step.value);
        }
        staged.enter = captureScene();
        restore();
        return undefined;
      } catch (error) {
        restore();
        cancelLocal();
        throw error;
      }
    },
    /** @param {string} destination @param {boolean} returning @param {()=>void} [validate]
     * @param {boolean} [localTravel] Only after revalidating a local travel attempt. */
    travel(destination, returning, validate = () => {}, localTravel = false) {
      if (staged) throw Error('Unfinished local travel');
      let next;
      try {
        if (localTravel && !returning && evictGeometry && destination !== getActiveCampus()) {
          drawable = false;
          evictGeometry(current);
        }
        next = prepare(destination, returning, validate);
      } catch (error) {
        if (!drawable) {
          // loadTravelDestination has already restored actors, revision and indices.
          // Rebuild only visuals, keeping the original traffic object identities.
          cancelLocal();
          throw error;
        }
        const fallback = startingMapId();
        if (!returning || destination === fallback) throw error;
        next = prepare(fallback, true, validate);
      }
      return commit(next);
    },
  };
}
