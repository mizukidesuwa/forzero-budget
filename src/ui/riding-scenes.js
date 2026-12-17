// @ts-check
import { getActiveCampus } from '../core/state.js';
import { graphicsPresets, usesRadiance } from '../data/display-resolution.js';
import { solidPages } from '../data/map-assets.js';
import { createSolidPages, supportsSolidPages } from '../render/solid-pages.js';
import { getCampusProvider } from '../world/registry.js';
import { createWorldLifecycle, rebuildRidingGeometry } from '../runtime/world-lifecycle.js';
import { disposeRidingScene, syncRidingLight, uploadRidingLayers, uploadRidingScene } from '../render/scene-upload.js';

/** One renderer owns the current scene and at most one unfinished local trip.
 * @param {ReturnType<typeof import('../render/webgl-renderer.js').renderer>} gpu
 * @param {Map<unknown,unknown>} routes
 * @param {boolean} touch
 * @param {()=>keyof typeof graphicsPresets} quality
 * @param {ReturnType<typeof import('../runtime/ride-journal.js').createRideJournal>|null} journal */
export function createRidingScenes(gpu, routes, touch, quality, journal) {
  const lighting = () => usesRadiance(touch,graphicsPresets[quality()].effects);
  /** @param {string} id */
  const checkpoint = id => journal ? (/** @type {string} */ phase) => journal.travel(performance.now(),id,phase) : undefined;
  /** @param {string} id @param {ReturnType<typeof createSolidPages>} [pages] */
  const layers = (id,pages) => uploadRidingLayers(gpu,id,checkpoint(id),!pages && lighting(),pages);
  /** @param {string} id */
  function startPages(id) {
    if (lighting() || !gpu.hlod || !supportsSolidPages(id)) return;
    const provider=getCampusProvider(id);
    if (!provider?.visualSolids || !provider.buildSteps) return;
    const count=solidPages.capacity[/** @type {keyof typeof solidPages.capacity} */(id)];
    return createSolidPages(gpu.solidBuffer(count));
  }
  const scenes = createWorldLifecycle({
    initial:uploadRidingScene(gpu,getActiveCampus(),undefined,lighting()),
    upload:id=>uploadRidingScene(gpu,id,checkpoint(id),lighting()),
    evictGeometry:touch ? scene=>gpu.evictGeometry(scene.world) : undefined,
    dispose:scene=>disposeRidingScene(scene.world,scene.cars,routes),
  });
  return {
    get current() { return scenes.current; },
    get drawable() { return scenes.drawable; },
    get pending() { return scenes.pending; },
    cancelLocal:scenes.cancelLocal,
    /** @param {string} effects */
    updateLight(effects) {
      const {world}=scenes.current;
      const enabled=usesRadiance(touch,effects);
      if (gpu.voxelLight && !!world.radiance!==enabled) {
        syncRidingLight(world,getActiveCampus(),enabled,rebuildRidingGeometry);
      }
    },
    /** @param {{destination:string,returnFromRoom?:boolean}} request
     * @param {boolean} local @param {()=>void} validate */
    travel(request, local, validate) {
      const {destination, returnFromRoom}=request;
      if (!scenes.pending) journal?.travel(performance.now(),destination,'build');
      if (touch && local && !returnFromRoom) return scenes.advanceLocal(request,layers,startPages);
      return scenes.travel(destination,Boolean(returnFromRoom),validate);
    },
  };
}
