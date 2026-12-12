import { getPreferences, worldState } from '../core/state.js';
import tuning190 from './tuning-rules.js';

export function selectedParts(trial, vehicle = trial.rider.vehicle) {
  if (vehicle === 'bike') return trial.bike;
  if (trial.rider.vehicle === vehicle && trial.rider.tuning?.parts) return trial.rider.tuning.parts;
  return worldState.vehicleTunings?.[vehicle] ?? null;
}

/** @param {string | number} [mode] */
export function soloBudget(trial, mode = getPreferences()?.soloBudget ?? 'open', parts) {
  const limit = tuning190.budgetLimit(mode), vehicle = trial.entryVehicle;
  const equipped = vehicle === 'bike' ? trial.bike : worldState.vehicleTunings?.[vehicle];
  const build = tuning190.summarize(vehicle, parts ?? equipped);
  return { ...build, limit, over: limit === null ? 0 : Math.max(0, build.total - limit) };
}

export function workshopBudget(trial) {
  const room = worldState.onlineRoom?.state ?? null;
  if (!room) return soloBudget(trial);
  const vehicle = trial.rider.vehicle;
  const build = tuning190.summarize(vehicle, selectedParts(trial, vehicle));
  const limit = tuning190.currentRoomBudget(room);
  return { ...build, limit, over: limit === null ? 0 : Math.max(0, build.total - limit) };
}
