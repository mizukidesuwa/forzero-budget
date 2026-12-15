// @ts-check

import { getStorage } from '../core/state.js';
import { scheduleSave } from '../core/ride-services.js';
import { loadoutRules } from '../data/parts.js';
import { tuning190 } from './tuning-rules.js';
import { bicycleStyle, knownPaint } from './vehicles.js';

/** @typedef {'bike' | 'ebike' | 'chair' | 'trail'} LoadoutVehicle */
/** @typedef {{ category?: string, rim?: string, sidewall?: string, accessory?: string, trim?: string }} BicycleLook */
/** @typedef {{ name: string, customName: boolean, parts: Record<string, string>, paint?: string, look?: BicycleLook }} LoadoutSlot */
/** @typedef {{ bike: LoadoutSlot[], ebike: LoadoutSlot[], chair: LoadoutSlot[], trail: LoadoutSlot[] }} LoadoutLibrary */
/** @typedef {{ getItem(key: string): string | null, setItem(key: string, value: string): void }} StorageLike */

export const LOADOUT_KEY = loadoutRules.storageKey;

/** @type {readonly LoadoutVehicle[]} */
const loadoutVehicles = ['bike', 'ebike', 'chair', 'trail'];

/**
 * Normalizes a custom loadout slot name without bidi or control characters.
 * @param {unknown} value
 * @param {string} fallback
 * @returns {string}
 */
export function sanitizeLoadoutName(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const clean = value.normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu, '').trim();
  return Array.from(clean).slice(0, loadoutRules.maxNameLength).join('') || fallback;
}

/**
 * @param {LoadoutVehicle} vehicle
 * @param {unknown} raw
 * @param {LoadoutSlot | { name: string, parts: Record<string, string>, paint?: string, look?: BicycleLook }} fallback
 * @returns {LoadoutSlot}
 */
export function normalizeLoadoutSlot(vehicle, raw, fallback) {
  const candidate = raw && typeof raw === 'object' ? /** @type {Record<string, unknown>} */ (raw) : null;
  const fallbackName = sanitizeLoadoutName(fallback?.name, '自定义构筑');
  const name = sanitizeLoadoutName(candidate?.name, fallbackName);
  const customName = candidate && typeof candidate.customName === 'boolean'
    ? candidate.customName
    : name !== fallbackName;
  const parts = tuning190.sanitize(vehicle, candidate?.parts ?? fallback?.parts);
  if (vehicle !== 'bike') return { name, customName, parts };
  const paint = knownPaint(candidate?.paint ?? fallback?.paint);
  const look = bicycleStyle(candidate?.look ?? fallback?.look);
  return { name, customName, parts, paint, look };
}

/**
 * Returns a fresh copy of the 4 default loadout slots for one vehicle.
 * @param {LoadoutVehicle} vehicle
 * @returns {LoadoutSlot[]}
 */
export function defaultVehicleLoadouts(vehicle) {
  const templates = loadoutRules.defaults[vehicle] ?? loadoutRules.defaults.bike;
  return templates.slice(0, loadoutRules.slotCount).map(template => ({
    ...normalizeLoadoutSlot(vehicle, template, template),
    customName: false,
  }));
}

/**
 * Normalizes a parsed storage payload into a complete 4-vehicle loadout library.
 * @param {unknown} raw
 * @returns {LoadoutLibrary}
 */
export function normalizeLoadoutLibrary(raw) {
  const source = raw && typeof raw === 'object' ? /** @type {Record<string, unknown>} */ (raw) : null;
  return {
    bike: normalizeVehicleLoadouts('bike', source?.bike),
    ebike: normalizeVehicleLoadouts('ebike', source?.ebike),
    chair: normalizeVehicleLoadouts('chair', source?.chair),
    trail: normalizeVehicleLoadouts('trail', source?.trail),
  };
}

/**
 * @param {LoadoutVehicle} vehicle
 * @param {unknown} rawList
 * @returns {LoadoutSlot[]}
 */
function normalizeVehicleLoadouts(vehicle, rawList) {
  const defaults = defaultVehicleLoadouts(vehicle);
  const items = Array.isArray(rawList) ? rawList : [];
  return defaults.map((fallback, index) => normalizeLoadoutSlot(vehicle, items[index], fallback));
}

/**
 * Reads saved loadouts from storage, falling back cleanly to defaults.
 * @param {StorageLike | null | undefined} [storage]
 * @returns {LoadoutLibrary}
 */
export function readLoadoutLibrary(storage = getStorage()) {
  try {
    const raw = storage?.getItem(LOADOUT_KEY);
    return normalizeLoadoutLibrary(raw ? JSON.parse(raw) : null);
  } catch {
    return normalizeLoadoutLibrary(null);
  }
}

/**
 * Persists the normalized loadout library and schedules desktop save sync.
 * @param {unknown} library
 * @param {StorageLike | null | undefined} [storage]
 * @returns {LoadoutLibrary}
 */
export function storeLoadoutLibrary(library, storage = getStorage()) {
  const normalized = normalizeLoadoutLibrary(library);
  try { storage?.setItem(LOADOUT_KEY, JSON.stringify(normalized)); } catch {}
  scheduleSave();
  return normalized;
}

/**
 * Captures the currently equipped vehicle setup into a normalized slot payload.
 * @param {LoadoutVehicle} vehicle
 * @param {{ name: unknown, defaultName: string, templateName?: string, bike?: Record<string, string>, tuning?: Record<string, string>, driverProfile?: { paint?: string, look?: BicycleLook } }} current
 * @returns {LoadoutSlot}
 */
export function captureLoadoutSlot(vehicle, { name, defaultName, templateName, bike, tuning, driverProfile }) {
  const cleanFallback = sanitizeLoadoutName(defaultName, '自定义构筑');
  const cleanName = sanitizeLoadoutName(name, cleanFallback);
  const customName = cleanName !== sanitizeLoadoutName(templateName ?? cleanFallback, cleanFallback);
  const parts = tuning190.sanitize(vehicle, vehicle === 'bike' ? bike : tuning);
  if (vehicle !== 'bike') return { name: cleanName, customName, parts };
  return {
    name: cleanName,
    customName,
    parts,
    paint: knownPaint(driverProfile?.paint),
    look: bicycleStyle(driverProfile?.look),
  };
}

/**
 * Checks whether the current equipped build matches a saved loadout slot.
 * @param {LoadoutVehicle} vehicle
 * @param {LoadoutSlot} slot
 * @param {{ bike?: Record<string, string>, tuning?: Record<string, string>, driverProfile?: { paint?: string, look?: BicycleLook } }} current
 * @returns {boolean}
 */
export function matchesLoadoutSlot(vehicle, slot, { bike, tuning, driverProfile }) {
  const activeParts = tuning190.sanitize(vehicle, vehicle === 'bike' ? bike : tuning);
  for (const [key, value] of Object.entries(activeParts)) {
    if (slot.parts[key] !== value) return false;
  }
  if (vehicle !== 'bike') return true;
  if (knownPaint(slot.paint) !== knownPaint(driverProfile?.paint)) return false;
  const activeLook = bicycleStyle(driverProfile?.look);
  const slotLook = bicycleStyle(slot.look);
  return Object.keys(activeLook).every(key => activeLook[key] === slotLook[key]);
}

/**
 * Returns the first matching slot index for the current build, or -1 if custom.
 * @param {LoadoutVehicle} vehicle
 * @param {readonly LoadoutSlot[]} slots
 * @param {{ bike?: Record<string, string>, tuning?: Record<string, string>, driverProfile?: { paint?: string, look?: BicycleLook } }} current
 * @returns {number}
 */
export function findMatchingLoadoutIndex(vehicle, slots, current) {
  return slots.findIndex(slot => matchesLoadoutSlot(vehicle, slot, current));
}

/**
 * Computes total part price and banned-part status for a saved slot.
 * @param {LoadoutVehicle} vehicle
 * @param {LoadoutSlot} slot
 * @returns {{ total: number, illegal: boolean }}
 */
export function loadoutBudgetSummary(vehicle, slot) {
  const safeVehicle = loadoutVehicles.includes(vehicle) ? vehicle : 'bike';
  const summary = tuning190.summarize(safeVehicle, slot.parts);
  return { total: summary.total, illegal: summary.illegal };
}
