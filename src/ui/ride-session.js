// @ts-check
import { BlindNav } from '../race/blind-nav.js';
import { ShadowChase } from '../race/chase.js';
import { CampusCourier } from '../race/courier.js';
import { getActiveWeatherId, setActiveWeather } from '../render/atmosphere.js';
import { getActiveCampus, getPreferences, setActiveCampus, worldState } from '../core/state.js';
import { clearWorldShapes, sceneLists } from '../world/geometry.js';
import { buildRidingScene } from '../world/scene-builder.js';

/**
 * @param {{ race: import('../race/time-trial.js').TimeTrial, clearInput: () => void }} options
 */
export function createRideSession({ race, clearInput }) {
  /** @typedef {Record<string, Record<string, string>>} VehicleTunings */
  let nextRoomId = 0;
  /** @type {{ id: number, vehicle: string, bike: typeof race.bike, tunings: VehicleTunings | null } | null} */
  let room = null;

  /** @param {string} reason */
  function exitLocalActivity(reason) {
    const active = race.gameplay.active;
    if (active) race.gameplay.cancel(active.attemptId, reason);
    prepareTravel();
  }

  function prepareTravel() {
    CampusCourier.stop(false);
    ShadowChase.stop();
    leaveBlind();
    clearInput();
  }

  function leaveBlind() {
    BlindNav.leave(setActiveWeather);
    BlindNav.setEnabled(false);
  }

  function syncWeather() {
    if (worldState.onlineRoom) return;
    const environment = race.phase === 'done' && race.blindRun ? null : race.rideEnvironment;
    setActiveWeather(environment?.weather ?? race.event.environment?.weather ?? getPreferences().weather);
  }

  return {
    /** @param {string} mode */
    timedContext(mode) {
      const snapshot = { gameVersion: typeof document === 'undefined' ? null : document.title.split(' ').at(-1) };
      if (mode !== 'blind') return { mode, snapshot, onStart: syncWeather, onRelease: clearInput };
      return {
        mode,
        snapshot,
        onStart() {
          BlindNav.setEnabled(true);
          BlindNav.enter(getActiveWeatherId(), setActiveWeather);
        },
        /**
         * @param {import('../race/gameplay-session.js').GameplayResult} result
         * @param {typeof race.event} event
         * @param {import('../core/gameplay-profiles.js').GameplayProfile} profile
         */
        onTerminal(result, event, profile) {
          if (result.status === 'completed') race.blindResult = BlindNav.recordClear(result, event, profile);
        },
        onRelease() {
          leaveBlind();
          clearInput();
        },
      };
    },
    exitLocalActivity,
    prepareTravel,
    syncWeather,
    enterRoom() {
      room = { id: ++nextRoomId, vehicle: race.vehicle, bike: race.bike, tunings: structuredClone(worldState.vehicleTunings) };
      exitLocalActivity('room-entered');
      race.practice = null;
      race.abandon();
      return room.id;
    },
    /** @param {number} roomId */
    leaveRoom(roomId) {
      if (room?.id !== roomId) return false;
      const { vehicle, bike, tunings } = room;
      room = null;
      exitLocalActivity('room-left');
      race.online = false;
      race.vehicle = vehicle;
      race.bike = bike;
      const currentTunings = /** @type {VehicleTunings | null} */ (worldState.vehicleTunings);
      if (tunings && currentTunings) Object.assign(currentTunings, tunings);
      race.abandon();
      syncWeather();
      return true;
    },
  };
}

/**
 * @template T
 * @param {string} destination
 * @param {() => T} prepare
 * @returns {T}
 */
export function loadTravelDestination(destination, prepare) {
  const previous = getActiveCampus();
  const lists = sceneLists.map(items => items.slice());
  const { ridingObstacles, groundSurfaces, indexedRoads, trafficSceneRevision } = worldState;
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
    Object.assign(worldState, { ridingObstacles, groundSurfaces, indexedRoads, trafficSceneRevision });
    clearWorldShapes();
    throw error;
  }
}
