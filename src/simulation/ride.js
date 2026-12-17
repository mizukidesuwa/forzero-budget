// @ts-check
import { COUNTDOWN_TICKS, PHYSICS_STEP, STEP_MS } from '../core/clock.js';
import { rideWeather, knownWeather } from '../data/weather.js';
import { selectedRideMode } from '../data/ride-controls.js';
import { makeCyclist } from '../ride/physics.js';
import { buildBike, buildVehicleTuning, stockBike, vehicleChoices } from '../ride/vehicles.js';
import { gustWind } from '../world/environment.js';
import { makeTrafficFormation } from '../world/traffic.js';
import { advanceSimulation, stepRider } from './step.js';

/** @typedef {import('./step.js').DriveInput} DriveInput */
/** @typedef {ReturnType<typeof import('../world/simulation-world.js').captureSimulationWorld>} SimulationWorld */
/** @typedef {{campus:string, mapRevision?:string, spawn:number[], heading:number, gates?:{p:number[]}[]}} SimulationCourse */
/** @typedef {{world:SimulationWorld, event:SimulationCourse, vehicle:string, parts:Record<string,string>,
 * environment:import('./step.js').RideEnvironment}} SimulationSpec */

/** Standalone, unranked riding from the start line. Callers own route completion and scoring.
 * @param {SimulationSpec} spec
 */
export function createRideSimulation({ world, event, vehicle, parts, environment }) {
  const { query } = world;
  if (query.campus !== event.campus || event.mapRevision && query.mapRevision !== event.mapRevision) {
    throw new Error('Simulation course and scene do not match');
  }
  if (!Object.hasOwn(vehicleChoices, vehicle)) throw new Error('Unknown simulation vehicle');
  const cycling = vehicle === 'bike';
  const bike = cycling ? buildBike(parts.tyres, parts.gears, parts.brakes, parts.frame, parts.sprint) : stockBike;
  const tuning = cycling ? null : buildVehicleTuning(vehicle, { ...parts });
  const rider = makeCyclist(event, bike, vehicle, tuning, query);
  const { wind, windSeed, windMode, trafficMode, trafficSeed, collision } = environment;
  const frozenWind = wind && Object.freeze({ ...wind, vector: Object.freeze([...wind.vector]) });
  const frozen = Object.freeze({ ...environment, wind: frozenWind });
  const actors = makeTrafficFormation(world.actors, trafficMode, trafficSeed, rider.position,
    COUNTDOWN_TICKS * PHYSICS_STEP, rider.heading,event.gates);
  const context = {
    now: 0, rideMode: selectedRideMode(frozen), weather: rideWeather[knownWeather(environment.weather)], collision,
    onlinePoses: null, sendOnlineRiderContact: undefined, playSound: null,
  };
  let ticks = 0;
  /** @param {DriveInput} input */
  function step(input) {
    const clock = ticks * PHYSICS_STEP;
    context.now = ticks * STEP_MS;
    const previous = stepRider(rider, input, query, frozen, clock, actors,
      gustWind(frozenWind, clock, windSeed, windMode), context);
    ticks++;
    return previous;
  }
  const clock = { step, accumulator: 0 };
  return {
    step,
    /** @param {number} seconds @param {DriveInput|((offset:number)=>DriveInput)} input */
    advance(seconds, input) { advanceSimulation(clock, seconds, input); },
    get rider() { return rider; },
    get ticks() { return ticks; },
    get elapsed() { return ticks * PHYSICS_STEP; },
    environment: frozen,
  };
}
