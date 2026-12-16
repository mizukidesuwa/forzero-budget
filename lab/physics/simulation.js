// @ts-check
import { ROAD_Y } from '../../src/core/math.js';
import { registerCampus, getCampusProvider } from '../../src/world/registry.js';
import { createWorldQuery } from '../../src/world/query.js';
import { createRideSimulation } from '../../src/simulation/ride.js';
import { advanceSimulation } from '../../src/simulation/step.js';
import { createMotorcycle } from './jolt.js';
import { buildCourse } from './course.js';

/** @typedef {import('../../src/simulation/step.js').DriveInput} DriveInput */
/** @typedef {ReturnType<typeof buildCourse>} Course */
/** @typedef {ReturnType<typeof createMotorcycle>} Prototype */
/** @typedef {Omit<ReturnType<Prototype['snapshot']>, 'quaternion'> & {quaternion: number[] | null}} Telemetry */
/** @typedef {'stock'|'jolt'} Solver */
/** @param {Course} road @param {boolean} rain */
function stock(road, rain) {
  const campus = 'physics-lab-' + road.section;
  if (!getCampusProvider(campus)) registerCampus(campus, {
    rideElevation: road.section === 'bump' ? () => 0 : road.elevation,
    speedBumpAt: (/** @type {number} */ x) => road.bumps.find(b => Math.abs(x-b.x) < 1.5),
    riderGrade: road.section === 'bump' ? () => 0 : (/** @type {number[]} */ [x], /** @type {number} */ heading) => (road.elevation(x+.5)-road.elevation(x-.5)) * Math.cos(heading),
    surfaceKindAt: (/** @type {number} */ x) => road.sample(x).kind === 'gravel' ? 'gravel' : 'paved',
    surfaceAt: (/** @type {number} */ x) => road.sample(x).kind !== 'gravel',
    safeToRide: (/** @type {number} */ x, /** @type {number} */ z) => !road.wall || x < road.wall.from-.52 || x > road.wall.to+.52 || Math.abs(z) > 5.02,
  });
  const sim = createRideSimulation({
    world: Object.freeze({query: createWorldQuery(campus), actors: []}),
    event: { campus, spawn: [0, ROAD_Y, 0], heading: 0 },
    vehicle: 'trail', parts: {},
    environment: Object.freeze({
      weather: rain ? 'rain' : 'day', collision: false, trafficMode: 'off',
      trafficSeed: '0', wind: null, windSeed: '0', windMode: 'steady',
    }),
  });
  /** @returns {Telemetry} */
  function snapshot() {
    /** @type {typeof sim.rider & {terrainContact?: import('../../src/ride/terrain-contact.js').TerrainContact, lateralSpeed?: number}} */
    const r = sim.rider;
    const [x,y,z] = r.position;
    const terrain = r.terrainContact;
    return {
      x, y: y-ROAD_Y, z, heading:r.heading, pitch:terrain?.pitch ?? 0,
      lean:r.lean, speed:r.speed, lateral:r.lateralSpeed ?? 0, steering:r.steering,
      frontY:.317, rearY:.317, frontAngle:r.travel/.317, rearAngle:r.travel/.317,
      frontGround:null, rearGround:null,
      front:terrain?.front ?? true, rear:terrain?.rear ?? true, quaternion:null,
    };
  }
  return { step: sim.step, snapshot, dispose() {}, chassisY: 0 };
}

/** One solver owns one bike. The two paths share the game's fixed tick dispatcher.
 * @param {Solver} solver @param {import('./course.js').CourseId} section
 * @param {boolean} rain @param {Parameters<typeof createMotorcycle>[0]} J
 */
export function ride(solver, section, rain, J) {
  if (solver !== 'stock' && solver !== 'jolt') throw new Error('Unknown solver');
  const course = buildCourse(section);
  const engine = solver === 'jolt' ? createMotorcycle(J,course,rain) : stock(course,rain);
  let ticks = 0, disposed = false;
  const clock = {
    accumulator:0, paused:false,
    /** @param {DriveInput} input */
    step(input) {
      engine.step(input);
      ticks++;
    },
  };
  return {
    course, solver, rain, chassisY: engine.chassisY,
    get ticks() { return ticks; },
    get paused() { return clock.paused; },
    set paused(value) { clock.paused = value; },
    /** @param {number} dt @param {DriveInput | ((tick:number)=>DriveInput)} inputs */
    advance(dt,inputs) {
      if (disposed) throw new Error('Ride already released');
      advanceSimulation(clock,dt, typeof inputs === 'function' ? () => inputs(ticks) : inputs);
    },
    snapshot: engine.snapshot,
    dispose() {
      if (disposed) return;
      disposed = true;
      engine.dispose();
    },
  };
}
