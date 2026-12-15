// @ts-check
import { getPreferences } from '../core/state.js';
import { equippedParts, roomBudgetState } from '../core/ride-services.js';
import tuning190 from './tuning-rules.js';

/** @typedef {Pick<import('../race/time-trial.js').TimeTrial, 'bike'|'rider'|'entryVehicle'>} BudgetTrial */
/** @typedef {ReturnType<typeof tuning190.summarize> & {limit:number|null, over:number}} Budget */

/** @param {BudgetTrial} trial @param {string} [vehicle] */
export function selectedParts(trial, vehicle = trial.rider.vehicle) {
  if (vehicle === 'bike') return trial.bike;
  if (trial.rider.vehicle === vehicle && trial.rider.tuning?.parts) return trial.rider.tuning.parts;
  return equippedParts(vehicle);
}

/** @param {Pick<BudgetTrial,'entryVehicle'|'bike'>} trial @param {string | number} [mode]
 * @param {Record<string,string>} [parts] @returns {Budget} */
export function soloBudget(trial, mode = getPreferences()?.soloBudget ?? 'open', parts) {
  const limit = tuning190.budgetLimit(mode), vehicle = trial.entryVehicle;
  const equipped = vehicle === 'bike' ? trial.bike : equippedParts(vehicle);
  const build = tuning190.summarize(vehicle, parts ?? equipped);
  return { ...build, limit, over: limit === null ? 0 : Math.max(0, build.total - limit) };
}

/** @param {BudgetTrial} trial @returns {Budget} */
export function workshopBudget(trial) {
  const room = roomBudgetState();
  if (!room) return soloBudget(trial);
  const vehicle = trial.rider.vehicle;
  const build = tuning190.summarize(vehicle, selectedParts(trial, vehicle));
  const limit = tuning190.currentRoomBudget(room);
  return { ...build, limit, over: limit === null ? 0 : Math.max(0, build.total - limit) };
}
