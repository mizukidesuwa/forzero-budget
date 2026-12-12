// @ts-check
import { neutralDrive } from '../core/clock.js';
import { frameTiming } from '../data/frame-timing.js';

/** @param {number} now @param {number|undefined} previous */
export function frameTime(now, previous) {
  const wallTime = Math.max(0, (now - (previous ?? now)) / 1000);
  return { wallTime, dt: Math.min(wallTime, frameTiming.maxFreeStep) };
}

/** @typedef {{race:import('../race/time-trial.js').TimeTrial, chase:typeof import('../race/chase.js').ShadowChase,
 * courier:typeof import('../race/courier.js').CampusCourier, driveInput:{at:(time:number)=>import('../simulation/step.js').DriveInput},
 * setTrialPaused:(paused:boolean)=>void, clearInput:()=>void, playSound:(key:string)=>void,
 * landmarkAt:typeof import('../race/courier.js').nearestCourierLandmark, campus:string,
 * now:number, dt:number, wallTime:number, roomRacing:boolean, freeRunning:boolean, chaseLocked:boolean}} RideFrame */

/** Fixed ticks sample the input timeline. Local activities retain their own capped frame clock.
 * @param {RideFrame} frame
 */
export function advanceRideFrame({race, chase, courier, driveInput, setTrialPaused, clearInput, playSound,
  landmarkAt, campus, now, dt, wallTime, roomRacing, freeRunning, chaseLocked}) {
  if (!roomRacing && !freeRunning) return;
  if (!roomRacing && wallTime > frameTiming.pauseAfter && (race.phase === 'race' || race.phase === 'count' || chase.isRunning())) {
    setTrialPaused(true);
    clearInput();
  }
  const simulationTime = race.phase === 'free' ? dt : wallTime;
  const start = now - simulationTime * 1000;
  if (!chase.active || chase.isRunning()) {
    race.advance(simulationTime, chaseLocked ? neutralDrive : (/** @type {number} */ offset) => driveInput.at(start + offset * 1000));
  }
  if (!freeRunning || race.paused) return;
  if (chase.isRunning()) chase.tick(dt, race.rider, { playSound, landmarkAt });
  else if (race.phase === 'free' && !chase.active) courier.tick(dt, race.rider, campus, now);
}
