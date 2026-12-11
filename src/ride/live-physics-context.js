// @ts-check
import { getPreferences, worldState } from '../core/state.js';
import { knownWeather, rideWeather } from '../data/weather.js';
import { getActiveWeatherId } from '../world/weather.js';

/** @typedef {import('../world/ride-environment.js').RideEnvironment} RideEnvironment */
/** @typedef {{phase: string}} PhysicsSession */
/** @typedef {import('./rider-contact.js').ContactPeer} PhysicsPose */

export function vehicleCollisionEnabled() {
  const room = /** @type {{state?: {collision?: boolean}} | null} */ (worldState.onlineRoom);
  return room ? Boolean(room.state?.collision) : Boolean(getPreferences()?.collision);
}

/** @param {string} vehicle */
export function selectedVehicleParts(vehicle) {
  return worldState.vehicleTunings?.[vehicle] ?? null;
}

/** @param {number} now @param {PhysicsSession | null} [race] @returns {PhysicsPose[] | null} */
export function sampleOnlineRiders(now, race = worldState.race) {
  const current = /** @type {PhysicsSession | null} */ (worldState.race);
  if (!worldState.onlineRoom || current !== race || (race?.phase !== 'race' && race?.phase !== 'free')) return null;
  const sample = /** @type {((at: number) => PhysicsPose[]) | null} */ (worldState.hooks.onlineRiderPoses);
  return sample?.(now) ?? [];
}

/** @param {RideEnvironment | null} environment @param {PhysicsSession | null} [race] */
export function capturePhysicsStep(environment, race = worldState.race) {
  const now = performance.now();
  return {
    now,
    weather: rideWeather[environment ? knownWeather(environment.weather) : getActiveWeatherId()],
    collision: environment?.collision ?? vehicleCollisionEnabled(),
    onlinePoses: sampleOnlineRiders(now, race),
    sendOnlineRiderContact: /** @type {import('./rider-contact.js').SendRiderContact | undefined} */
      (worldState.hooks.sendOnlineRiderContact ?? undefined),
    playSound: worldState.hooks.playSound,
  };
}
