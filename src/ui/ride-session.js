// @ts-check
import { ShadowChase } from '../race/chase.js';
import { CampusCourier } from '../race/courier.js';
import { setActiveWeather } from '../world/weather.js';
import { getPreferences, worldState } from '../core/state.js';
export { loadTravelDestination } from '../runtime/world-lifecycle.js';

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
    clearInput();
  }

  function syncWeather(/** @type {string|undefined} */ storyWeather=undefined) {
    if (worldState.onlineRoom) return;
    const prefs=getPreferences();
    setActiveWeather(race.rideEnvironment?.weather ?? (prefs.sky ? prefs.weather : storyWeather ?? race.event.environment?.weather ?? prefs.weather));
  }

  return {
    /** @param {string} mode */
    timedContext(mode) {
      const snapshot = { gameVersion: typeof document === 'undefined' ? null : document.title.split(' ').at(-1) };
      return { mode, snapshot, onStart: syncWeather, onRelease: clearInput };
    },
    exitLocalActivity,
    prepareTravel,
    syncWeather,
    /** @param {number} now @param {number} dt */
    syncChaseClock(now,dt) {
      const session=/** @type {{state:{round?:{chase?:unknown,goAt:number}},clockReady:boolean,serverOffset:number}|null} */ (worldState.onlineRoom);
      const round=session?.state?.round;
      // The free-movement integrator advances dt below. Align its start to
      // the room, including a late snapshot or a recovered background tab.
      if(round?.chase && session?.clockReady && race.rideEnvironment)
        race.freeClock=(now+session.serverOffset-round.goAt)/1000-dt;
    },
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
