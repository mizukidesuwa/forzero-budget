import { desktopInstallId, installStoragePrefix, storageId } from '../core/browser-storage.js';
import { gameplaySaveKeyOwner, getGameplayProfileId } from '../core/gameplay-profiles.js';
import { platform } from '../core/platform.js';
import { getPreferences, getStorage, worldState } from '../core/state.js';
import { desktopSaveTiming } from '../data/interface.js';
import saveRules from '../data/shared-rules.cjs';
import { CampusCourier } from '../race/courier.js';
import { ShadowChase } from '../race/chase.js';
import {
  bumpFriendArchiveRevision, friendArchiveTransaction,
  getFriendArchiveRevision, readFriendScores, readSavedFriendGhost,
} from '../replay/ghost.js';
import { refreshRiderSkinRegistry } from '../ride/rider-skin.js';
import { readDriverProfile, savedBike, savedVehicleTunings } from '../ride/vehicles.js';
import { restoreInstalledMapPackages } from '../world/map-packages.js';
import { setActiveWeather } from '../world/weather.js';
import { message, translate } from './language.js';
import {
  SAVE_FORMAT, SAVE_VERSION, createSaveSyncEngine,
} from './save-sync-engine.js';

export { SAVE_FORMAT, SAVE_VERSION };

const { MAX_SAVE_BYTES } = saveRules;

let saveCallbacks = {
  getOnlineRoom: () => worldState.onlineRoom,
  isOnlineAppMode: () => false,
  isVehicleRestoreLocked: () => false,
  readPreferences: () => getPreferences(),
  fillPreferences: () => {},
  applyTouchSize: () => {},
  showBikeSetup: () => {},
  rebuildCourseHud: () => {},
  updateHud: () => {},
  setText: (el, text) => { if (el && el.textContent !== text) el.textContent = text; },
};

export function bindSaveUi(callbacks) {
  saveCallbacks = { ...saveCallbacks, ...callbacks };
}

function setSaveStatus(text) {
  const el = worldState.ui?.saveStatus;
  if (el) saveCallbacks.setText(el, text);
}

const engine = createSaveSyncEngine({
  getStorage,
  getInstallId: () => desktopInstallId,
  isOnlineAppMode: () => saveCallbacks.isOnlineAppMode(),
  getActiveProfileId: getGameplayProfileId,
  friendArchive: {
    getRevision: getFriendArchiveRevision,
    bumpRevision: bumpFriendArchiveRevision,
    readScores: readFriendScores,
    readGhost: readSavedFriendGhost,
    async writeEntries(cleanFriends, writeStorage) {
      await friendArchiveTransaction(['scores', 'replays'], 'readwrite', transaction => {
        const scores = transaction.objectStore('scores'), replays = transaction.objectStore('replays');
        for (const item of cleanFriends) {
          const matches = scores.index('result').openKeyCursor(item.key);
          matches.onsuccess = () => {
            const match = matches.result;
            if (!match) {
              const write = scores.add(item.score);
              write.onsuccess = () => replays.add(item.replay, write.result);
              return;
            }
            const cur = replays.get(match.primaryKey);
            cur.onsuccess = () => { if (cur.result !== item.replay) match.continue(); };
          };
        }
        writeStorage();
      });
    },
  },
  desktopHost: {
    async readSave() {
      const response = await fetch('/app/save', { cache: 'no-store', signal: AbortSignal.timeout(desktopSaveTiming.timeoutMs) });
      const data = await response.json().catch(() => null);
      return { ok: response.ok, status: response.status, etag: response.headers.get('ETag'), data, error: data?.error };
    },
    async postPending({ installId, baseTag, body, keepalive }) {
      const response = await fetch('/app/save/pending', {
        method: 'POST', keepalive, cache: 'no-store',
        signal: keepalive ? undefined : AbortSignal.timeout(desktopSaveTiming.timeoutMs),
        headers: { 'Content-Type': 'application/json', 'X-Forzero-Installation': installId, 'If-Match': baseTag },
        body,
      });
      return { ok: response.ok, status: response.status, etag: response.headers.get('ETag') };
    },
    async postSave({ installId, baseTag, body, keepalive }) {
      const response = await fetch('/app/save', {
        method: 'POST', keepalive, cache: 'no-store',
        signal: keepalive ? undefined : AbortSignal.timeout(desktopSaveTiming.timeoutMs),
        headers: { 'Content-Type': 'application/json', 'X-Forzero-Installation': installId, ...(baseTag && { 'If-Match': baseTag }) },
        body,
      });
      const error = (response.status === 409 || response.status === 413)
        ? (await response.json().catch(() => null))?.error
        : undefined;
      return { ok: response.ok, status: response.status, etag: response.headers.get('ETag'), error };
    },
  },
  onStatus: setSaveStatus,
  getStatusText: () => worldState.ui?.saveStatus?.textContent ?? '',
  formatConflictWarning: conflicts => conflicts?.length ? message`挑战档案有冲突，已保留原记录 ${conflicts.join(', ')}。` : '',
  formatImportStatus: (status, warning) => warning ? translate(status) + ' ' + warning : status,
  applyRestoredSideEffects({ updatedRecords, updatedProfiles }) {
    refreshRiderSkinRegistry();
    const mapPackages = restoreInstalledMapPackages();
    for (const [profileId, keys] of updatedRecords) worldState.race?.refreshRestoredRecords(keys, profileId);
    for (const profileId of updatedProfiles) {
      ShadowChase.refreshProgress(profileId);
      CampusCourier.refreshProgress(profileId);
    }
    const preferences = getPreferences();
    const race = worldState.race;
    const onlineRoom = saveCallbacks.getOnlineRoom?.() ?? worldState.onlineRoom;
    if (preferences) Object.assign(preferences, saveCallbacks.readPreferences());
    saveCallbacks.fillPreferences();
    saveCallbacks.applyTouchSize?.();
    if (!onlineRoom) setActiveWeather(race?.rideEnvironment?.weather ?? (preferences.sky ? preferences.weather : race?.event?.environment?.weather ?? preferences.weather));
    applyPendingSaveVehicle();
    race?.refreshPreviewRecords();
    saveCallbacks.rebuildCourseHud();
    saveCallbacks.updateHud();
    return { mapPackages, recordsChanged: false };
  },
});

engine.subscribeSaveRestored(result => {
  worldState.hooks.onSaveRestored?.(result);
});

export const subscribeSaveRestored = engine.subscribeSaveRestored;
export const collectLocalStorageSave = engine.collectLocalStorageSave;
export const collectFriendArchiveSave = engine.collectFriendArchiveSave;
export const buildSaveSnapshot = engine.buildSaveSnapshot;
export const encodeSaveSnapshot = engine.encodeSaveSnapshot;
export const applySaveSnapshot = engine.applySaveSnapshot;
export const flushLocalSave = engine.flushLocalSave;
export const scheduleLocalSave = engine.scheduleLocalSave;
export const hydrateLocalSave = engine.hydrateLocalSave;

export function applyPendingSaveVehicle({ restarting = false } = {}) {
  if (!engine.hasPendingVehicleRestore()) return;
  const { race, driverProfile, vehicleTunings, ui } = worldState;
  const room = saveCallbacks.getOnlineRoom();
  if ((!restarting && race && race.phase !== 'free') || room?.state?.phase === 'race' || saveCallbacks.isVehicleRestoreLocked()) return;
  engine.clearPendingVehicleRestore();
  if (driverProfile) {
    const profile = readDriverProfile();
    if (!profile.skinSpec) {
      delete driverProfile.skinSpec;
      delete driverProfile.skinSpecHash;
    }
    Object.assign(driverProfile, profile);
  }
  if (vehicleTunings) Object.assign(vehicleTunings, savedVehicleTunings());
  if (race) {
    if (race.phase !== 'free') race.freeRide();
    race.setBike(savedBike());
    if (!room && driverProfile) race.setVehicle(driverProfile.vehicle);
    worldState.hooks.refreshBicycleModels?.();
  }
  if (ui?.driverName && driverProfile) ui.driverName.value = driverProfile.name;
  saveCallbacks.showBikeSetup();
}

export async function exportSaveFile() {
  let snapshot, output;
  try { snapshot = await buildSaveSnapshot(); output = encodeSaveSnapshot(snapshot); }
  catch (error) { setSaveStatus(error.message); return; }
  const filename = `${SAVE_FORMAT}-${new Date().toISOString().slice(0, 10)}.json`;
  if (platform.storageId === 'mobile-6' && globalThis.forzeroExportSave) {
    try { await globalThis.forzeroExportSave(filename, output.body); }
    catch (error) { setSaveStatus(error.message); return; }
  } else {
    const url = URL.createObjectURL(new Blob([output.body], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  setSaveStatus(output.archiveTooLarge
    ? '友人对战档案太大，只导出了个人成绩、车库和皮肤库。'
    : snapshot.friends === null
    ? '已导出个人存档，暂时无法读取友人对战记录。'
    : '已导出存档备份（含个人最佳、全车型改装与友人对战）。');
}

export async function importSaveFile(file) {
  if (!file) return;
  setSaveStatus('正在导入存档…');
  try {
    if (file.size > MAX_SAVE_BYTES) throw new Error('存档文件过大。');
    await engine.importSaveText(await file.text());
  } catch (error) {
    setSaveStatus(error?.message ?? '存档导入失败。');
  }
}

worldState.hooks.scheduleSave = scheduleLocalSave;
worldState.hooks.onSaveWriteFailed = ({ profileId, key, run }) => {
  engine.recordWriteFailed({ profileId, key, run });
};
worldState.hooks.onRecordCommitted = ({ profileId, key, compacted }) => {
  engine.recordCommitted({ profileId, key, compacted });
};

if (typeof globalThis.addEventListener === 'function') {
  globalThis.addEventListener('storage', event => {
    if (!event.key) return;
    const prefix = installStoragePrefix(storageId);
    if (prefix && !event.key.startsWith(prefix)) return;
    const rawKey = prefix ? event.key.slice(prefix.length) : event.key;
    const owner = gameplaySaveKeyOwner(rawKey);
    if (!owner?.key.startsWith('checkpoints:')) return;
    worldState.race?.refreshRestoredRecords(new Set([owner.key]), owner.profileId);
    saveCallbacks.updateHud?.();
  });
}
