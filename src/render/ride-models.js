import { createRiderView } from './rider-view.js';
import { createRiderPoseMesh } from './pose-stream.js';
import { bicycleRigCache, riderSkinBodyCache, uploadPoweredRig } from '../ride/models.js';
import { distantSkin } from '../ride/skin-studio.js';
import { skinAllowedOnVehicle, skinForProfile } from '../ride/rider-skin.js';

// One cache per WebGL context generation. Keep the default body independent
// of custom skin eviction and never reuse a mesh from a lost context.
export function createRideModels(gpu) {
  const motorRigs = new Map(), riderSkins = riderSkinBodyCache(gpu);
  const distantEntries=riderSkinBodyCache(gpu,4);
  const standardSkinEntry = riderSkinBodyCache(gpu, 1).prepare(skinForProfile(null));
  return {
    riderView: createRiderView(gpu),
    limbs: createRiderPoseMesh(gpu), ghostLimbs: createRiderPoseMesh(gpu), roomLimbs: [],
    motorRigs, riderSkins, standardSkinEntry, bicycleRigs: bicycleRigCache(gpu),
    addLimbs: () => createRiderPoseMesh(gpu),
    resolveSkinEntry(profile) {
      const skin = skinForProfile(profile);
      return skin.id === 'default' ? standardSkinEntry : riderSkins.prepare(skin);
    },
    remoteSkin(entry, vehicle, distance, economy, rider) {
      // An explicitly hidden peer must override previously cached geometry.
      if(rider.skin?.id==='default'||!entry||!skinAllowedOnVehicle(entry.skin,vehicle))return standardSkinEntry;
      if(entry.skin.schemaVersion!==2||distance<(economy?12:24))return entry;
      return distantEntries.prepare(distantSkin(entry.skin));
    },
    vehicleSkin(entry, vehicle) {
      return entry && skinAllowedOnVehicle(entry.skin, vehicle) ? entry : standardSkinEntry;
    },
    prepareMotor(vehicle) {
      if (vehicle !== 'bike' && !motorRigs.has(vehicle)) motorRigs.set(vehicle, uploadPoweredRig(gpu, vehicle));
    },
  };
}
