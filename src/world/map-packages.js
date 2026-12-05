// @ts-check
import { getActiveCampus, getStorage, worldState } from '../core/state.js';
import { mapAuthoringLimits as limits } from '../data/map-authoring.js';
import { mapDefinition, registerMapDefinition, selectMapRevision } from '../data/maps.js';
import { MapPackageError, parseMapPackage, validateMapPackage } from './map-package-format.js';
import { createMapPackageScene } from './map-package-scene.js';
import { registerCampus } from './registry.js';
import { refreshPlayableMaps } from './scene-builder.js';

export const installedMapPackagesKey = 'szu-litchi-map-content-v1';
/** @typedef {import('./map-package-format.js').MapPackage} MapPackage */
/** @type {Map<string, string>} */
const installed = new Map();
/** @type {Map<string, string>} */
const desired = new Map();

/** @param {MapPackage} pack */
const identity = pack => pack.id + '@' + pack.mapRevision;

/** @param {string} id @param {string} revision */
export function installedMapPackageContent(id, revision) {
  return installed.get(id + '@' + revision) ?? null;
}

/** @param {MapPackage} pack */
function preparePackage(pack) {
  const key = identity(pack), text = JSON.stringify(pack);
  const existing = installed.get(key);
  if (existing !== undefined) {
    if (text !== existing) throw new MapPackageError(key, 'revision is already installed with different content');
    return null;
  }
  if (mapDefinition(pack.id) && !desired.has(pack.id)) throw new MapPackageError(pack.id, 'this ID belongs to an installed game map');
  return { key, text, scene: createMapPackageScene(pack) };
}

/** @param {MapPackage} pack @param {NonNullable<ReturnType<typeof preparePackage>>} prepared */
function registerPackage(pack, prepared) {
  const { key, text, scene } = prepared;
  registerMapDefinition({
    id: pack.id, mapRevision: pack.mapRevision,
    display: {
      name: pack.name, station: pack.station, arrival: scene.arrival.p, heading: scene.arrival.heading, bounds: pack.bounds,
    },
    labels: {
      title: pack.name, button: '地图', free: pack.name, zoom: '看全图', stationHint: pack.station, rotation: pack.rotation,
    },
    fixedCourses: pack.courses.map(course => course.id),
    online: ['fixed'],
    recordPrefix: key + ':',
  }, { makeCurrent: !mapDefinition(pack.id) });
  registerCampus(pack.id, scene.provider, pack.mapRevision);
  installed.set(key, text);
}

/** Activate newly installed revisions on maps that do not have a running scene. */
export function refreshInstalledMapRevisions() {
  const active = getActiveCampus();
  let updated = false;
  for (const [id, revision] of desired) {
    if (id !== active && mapDefinition(id)?.mapRevision !== revision && selectMapRevision(id, revision)) updated = true;
  }
  if (updated) refreshPlayableMaps();
}

/** @param {string | null | undefined} text @returns {unknown[]} */
function storedPackages(text) {
  if (!text || text.length > limits.installedBytes) return [];
  try {
    const data = JSON.parse(text);
    return Array.isArray(data) && data.length <= limits.installedRevisions ? data : [];
  } catch { return []; }
}

/** Restore installation metadata after the launcher or browser applies the player's saved library. */
export function restoreInstalledMapPackages() {
  const storage = getStorage();
  let raw;
  try { raw = storedPackages(storage?.getItem(installedMapPackagesKey)); } catch { return; }
  for (const item of raw) {
    try {
      const pack = validateMapPackage(item);
      const prepared = preparePackage(pack);
      if (prepared) registerPackage(pack, prepared);
      desired.set(pack.id, pack.mapRevision);
    } catch (error) {
      if (!(error instanceof MapPackageError)) throw error;
    }
  }
  refreshInstalledMapRevisions();
  refreshPlayableMaps();
}

/** Validate and persist a complete map before exposing it to route, travel, and replay lookups. @param {string} text */
export function installMapPackage(text) {
  const pack = parseMapPackage(text);
  const prepared = preparePackage(pack);
  const storage = getStorage();
  if (!storage) throw new MapPackageError(identity(pack), 'local map storage is unavailable');
  const saved = storedPackages(storage.getItem(installedMapPackagesKey)).filter(item => {
    const entry = /** @type {Partial<MapPackage> | null} */ (item);
    return entry?.id !== pack.id || entry.mapRevision !== pack.mapRevision;
  });
  const combined = JSON.stringify([...saved, pack]);
  if (saved.length >= limits.installedRevisions || new TextEncoder().encode(combined).length > limits.installedBytes) {
    throw new MapPackageError(identity(pack), 'installed map library reached its storage limit');
  }
  try { storage.setItem(installedMapPackagesKey, combined); }
  catch { throw new MapPackageError(identity(pack), 'could not save the map on this installation'); }
  if (prepared) registerPackage(pack, prepared);
  desired.set(pack.id, pack.mapRevision);
  refreshInstalledMapRevisions();
  refreshPlayableMaps();
  worldState.hooks.scheduleSave?.();
  return {
    id: pack.id, mapRevision: pack.mapRevision, name: pack.name,
    deferred: mapDefinition(pack.id)?.mapRevision !== pack.mapRevision,
  };
}
