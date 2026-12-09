import { desktopInstallId } from '../core/browser-storage.js';
import { changedDesktopSaveKeys, confirmDesktopProfileBatch, extendDesktopSaveJournal, pendingDesktopProfileBatch,
  pendingDesktopSaveKey, pendingDesktopSaveKeys } from '../core/desktop-save-journal.js';
import { gameplaySaveKeyOwner, getGameplayProfileId, personalProfileId } from '../core/gameplay-profiles.js';
import { getPreferences, getStorage, worldState } from '../core/state.js';
import { desktopSaveTiming } from '../data/interface.js';
import { blindNavRules, chaseRules } from '../data/modes.js';
import { recordRules } from '../data/race.js';
import { BlindNav } from '../race/blind-nav.js';
import { BUDGET_CHALLENGE_KEY, mergeChallengeArchives, readChallengeArchive } from '../race/budget-challenge-archive.js';
import { careerSaveKey, mergeCareerProgress, storyFileKey } from '../race/career-store.js';
import { ShadowChase } from '../race/chase.js';
import { knownRaceEnvironmentKey } from '../race/environment-key.js';
import { mergeNightProgress, parseNightProgress } from '../race/night-results.js';
import { checkpointRecordEnvironment } from '../race/records.js';
import { mergeGroupedPersonalResults, personalGroupConditions, readGroupedPersonalResult, validResultTiming } from '../race/personal-results.js';
import { CampusCourier } from '../race/courier.js';
import { restoreInstalledMapPackages } from '../world/map-packages.js';
import saveRules from '../data/shared-rules.cjs';
import {
  bumpFriendArchiveRevision, friendArchiveTransaction, friendScoreKey, getFriendArchiveRevision,
  readFriendScores, readSavedFriendGhost, recordingRules, validReplay,
} from '../replay/ghost.js';
import { setActiveWeather } from '../world/weather.js';
import {
  CUSTOM_SKIN_KEY, DELETED_SKIN_KEY, mergeDeletedSkinIds, refreshRiderSkinRegistry, restoredRiderSkinLibrary,
} from '../ride/rider-skin.js';
import { DRIVER_KEY, knownVehicle, readDriverProfile, savedBike, savedVehicleTunings } from '../ride/vehicles.js';
import { message, translate } from './language.js';

export const SAVE_FORMAT = 'litchi-save';
export const SAVE_VERSION = 1;
const { MAX_SAVE_BYTES } = saveRules;
const saveEncoder = new TextEncoder();
const pendingRecordImportKey = 'forzero-pending-record-import';
const retrySaveMessage = '桌面存档写入失败，正在重试。';
const rollbackSaveMessage = '浏览器拒绝还原旧存档，请检查可用存储空间。';
const retryLauncherImportMessage = '存档已在此浏览器生效，启动器暂未保存，正在重试。';
let saveSyncTimer = null;
let saveSyncBusy = false;
let saveHydrated = false;
let saveRollbackFailed = false;
let saveViewTag = null;
let launcherProgressWrite = null;
let desktopSaveRead = null;
let observedPersonalSave = null;
let retryStatusText = null;
let restoreVehiclePending = false;
let pendingRestores = 0;
let restoreQueue = Promise.resolve();
const pendingUnsavedRecords = new Map();
const quotaFullMessage = '存储空间已满，本场成绩未写入浏览器存档，请导出备份。';
const quotaCompactedMessage = '存储空间较紧，已精简轨迹保存本次个人最佳。';
const FRIEND_ARCHIVE_OVERFLOW = Object.freeze({ overflow: true });
const friendEntryEncodeCache = new WeakMap();
let friendArchiveCache = null;

function encodePersonalSnapshot(snapshot) {
  const personal = JSON.stringify({ ...snapshot, friends: null });
  const personalBytes = saveEncoder.encode(personal).length;
  if (personalBytes > MAX_SAVE_BYTES) throw new Error('个人存档过大。');
  return { personal, personalBytes };
}

function serializedFriendEntry(item) {
  if (!item || typeof item !== 'object') return null;
  if (typeof item.replay === 'string' && item.score && typeof item.score === 'object' && Object.keys(item).length === 2) {
    const scoreJson = JSON.stringify(item.score);
    const cached = friendEntryEncodeCache.get(item);
    if (cached && cached.replay === item.replay && cached.scoreJson === scoreJson) return cached;
    const json = `{"score":${scoreJson},"replay":${JSON.stringify(item.replay)}}`;
    const entry = { replay: item.replay, scoreJson, json, bytes: saveEncoder.encode(json).length };
    friendEntryEncodeCache.set(item, entry);
    return entry;
  }
  const json = JSON.stringify(item);
  return { replay: null, scoreJson: null, json, bytes: saveEncoder.encode(json).length };
}

function encodeFriendsWithinBudget(friends, remainingBytes) {
  const parts = [];
  // Empty array `[]` replaces `null` (`-4` bytes), adding `2` bytes (`+` commas).
  let totalBytes = 2;
  const effectiveBudget = remainingBytes + 4;
  if (effectiveBudget < 2) return null;
  for (const item of friends) {
    const sep = parts.length ? 1 : 0;
    if (typeof item?.replay === 'string' && totalBytes + sep + item.replay.length > effectiveBudget) {
      return null;
    }
    const encoded = serializedFriendEntry(item);
    totalBytes += sep + encoded.bytes;
    if (totalBytes > effectiveBudget) return null;
    parts.push(encoded.json);
  }
  return { parts, totalBytes };
}

function physicalSaveKey(profileId, key) {
  return profileId === personalProfileId ? key : `szu-litchi-profile-1:${profileId}:${key}`;
}

function mergePendingUnsavedStorage(storage) {
  if (!pendingUnsavedRecords.size) return storage;
  const merged = { ...storage };
  for (const [physicalKey, entry] of pendingUnsavedRecords) {
    const combined = mergeGroupedPersonalResults(entry.key, merged[physicalKey] ?? null, JSON.stringify(entry.run));
    if (combined) merged[physicalKey] = combined;
  }
  return merged;
}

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

export function applyPendingSaveVehicle({ restarting = false } = {}) {
  if (!restoreVehiclePending) return;
  const { race, driverProfile, vehicleTunings, ui } = worldState;
  const room = saveCallbacks.getOnlineRoom();
  if ((!restarting && race && race.phase !== 'free') || room?.state?.phase === 'race' || saveCallbacks.isVehicleRestoreLocked()) return;
  restoreVehiclePending = false;
  if (driverProfile) {
    const profile = readDriverProfile();
    if (!profile.skinSpec) {
      delete driverProfile.skinSpec;
      delete driverProfile.skinSpecHash;
    }
    Object.assign(driverProfile,profile);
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

const skinSaveKeys = new Set([CUSTOM_SKIN_KEY, DELETED_SKIN_KEY]);
const standaloneSaveKeys = new Set([...skinSaveKeys, blindNavRules.storageKey, chaseRules.storageKey]);
const isSaveKey = key => standaloneSaveKeys.has(key) || key.startsWith('szu-litchi-') || key.startsWith('checkpoints:');

function pendingRecordImports(raw) {
  try {
    const keys = JSON.parse(raw)?.keys;
    return new Set(Array.isArray(keys) ? keys : []);
  } catch { return new Set(); }
}

function observePersonalSave(current) {
  const storage = getStorage();
  const previous = storage.getItem(pendingDesktopSaveKey);
  const pending = extendDesktopSaveJournal(previous, changedDesktopSaveKeys(observedPersonalSave ?? current, current));
  if (pending !== previous) storage.setItem(pendingDesktopSaveKey, pending);
  observedPersonalSave = current;
  return pending;
}

function savedRecord(raw, gateCount, environment = null) {
  if (!raw || raw.length > recordRules.maxBytes) return null;
  try {
    const record = JSON.parse(raw);
    return record && validResultTiming(record.time, record.splits, gateCount, null) &&
      (!record.samples?.length || validReplay(record, gateCount ?? record.splits.length)) && !record.unranked && !record.blind &&
      (!environment || record.environment === environment) &&
      record.time > recordRules.minTime && record.time <= recordingRules(knownVehicle(record.vehicle)).limit ? record : null;
  } catch { return null; }
}

function keepBrowserRecord(existing, incoming, imported, environment) {
  const diskRecord = savedRecord(incoming, undefined, environment);
  const localRecord = savedRecord(existing, diskRecord?.splits.length, environment);
  return Boolean(localRecord && (imported || !diskRecord || localRecord.time < diskRecord.time));
}

function groupedAttempts(storage) {
  const attempts = new Map();
  const keys = storage.keys?.() ?? Array.from({ length: storage.length }, (_, index) => storage.key(index));
  for (const physicalKey of keys) {
    const source = physicalKey && gameplaySaveKeyOwner(physicalKey);
    if (!source || !personalGroupConditions(source.key)) continue;
    const result = readGroupedPersonalResult(storage.getItem(physicalKey), source.key);
    if (result) attempts.set(JSON.stringify([source.profileId, result.run.score.attemptId]), physicalKey);
  }
  return attempts;
}

function savedFriendEnvironment(score, replay) {
  try {
    const { course, rider, run } = JSON.parse(replay);
    if (course?.campus === score.campus && course.id === score.courseId && course.layout === score.layout &&
        rider?.vehicle === score.vehicle && run?.time === score.time) return knownRaceEnvironmentKey(course.environment);
  } catch {}
  return null;
}

export function collectLocalStorageSave() {
  const storage = {};
  try {
    const browserStorage = getStorage();
    if (!browserStorage) throw new Error();
    const keys = browserStorage.keys?.() ?? Array.from({ length: browserStorage.length }, (_, i) => browserStorage.key(i));
    for (const key of keys) {
      if (key && isSaveKey(key)) {
        const value = browserStorage.getItem(key);
        if (value !== null) storage[key] = value;
      }
    }
  } catch { throw new Error('无法读取浏览器存档。'); }
  return storage;
}

export async function collectFriendArchiveSave({
  maxBytes = Infinity,
  overflowValue = null,
  readScores = readFriendScores,
  readGhost = readSavedFriendGhost,
  revision = getFriendArchiveRevision(),
} = {}) {
  if (Number.isFinite(maxBytes) && maxBytes <= 0) return overflowValue;
  const usingCustom = readScores !== readFriendScores || readGhost !== readSavedFriendGhost;
  const cached = !usingCustom ? friendArchiveCache : null;
  if (cached && cached.revision === revision) {
    if (!cached.overflow) {
      return cached.bytes <= maxBytes ? cached.friends : overflowValue;
    }
    if (maxBytes < cached.minOverflowBytes) return overflowValue;
  }
  const friends = [];
  let bytes = 2;
  try {
    const scores = await readScores();
    for (const score of scores ?? []) {
      const replay = await readGhost(score.id);
      if (typeof replay !== 'string') return null;
      const item = { score, replay };
      const encoded = serializedFriendEntry(item);
      bytes += (friends.length ? 1 : 0) + encoded.bytes;
      if (bytes > maxBytes) {
        if (!usingCustom) {
          friendArchiveCache = { revision, overflow: true, minOverflowBytes: bytes, friends: null, bytes };
        }
        return overflowValue;
      }
      friends.push(item);
    }
  } catch { return null; }
  if (!usingCustom) {
    friendArchiveCache = { revision, overflow: false, minOverflowBytes: Infinity, friends, bytes };
  }
  return friends;
}

export async function buildSaveSnapshot() {
  const base = {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    updatedAt: new Date().toISOString(),
    storage: mergePendingUnsavedStorage(collectLocalStorageSave()),
    friends: null,
  };
  const { personalBytes } = encodePersonalSnapshot(base);
  const remainingBytes = Math.max(0, MAX_SAVE_BYTES - personalBytes + 4);
  base.friends = await collectFriendArchiveSave({ maxBytes: remainingBytes, overflowValue: FRIEND_ARCHIVE_OVERFLOW });
  return base;
}

export function encodeSaveSnapshot(snapshot) {
  const { personal, personalBytes } = encodePersonalSnapshot(snapshot);
  if (snapshot.friends === FRIEND_ARCHIVE_OVERFLOW) return { body: personal, archiveTooLarge: true };
  if (!Array.isArray(snapshot.friends)) return { body: personal, archiveTooLarge: false };
  const encoded = encodeFriendsWithinBudget(snapshot.friends, MAX_SAVE_BYTES - personalBytes);
  if (!encoded) return { body: personal, archiveTooLarge: true };
  const body = personal.endsWith(',"friends":null}')
    ? `${personal.slice(0, -5)}[${encoded.parts.join(',')}]}`
    : JSON.stringify(snapshot);
  if (saveEncoder.encode(body).length <= MAX_SAVE_BYTES) return { body, archiveTooLarge: false };
  return { body: personal, archiveTooLarge: true };
}

export function applySaveSnapshot(snapshot, options) {
  pendingRestores++;
  const result = restoreQueue.then(() => restoreSaveSnapshot(snapshot, options)).finally(() => { pendingRestores--; });
  restoreQueue = result.catch(() => {});
  return result;
}

async function restoreSaveSnapshot(snapshot, {
  preferIncoming = false, fromDisk = false, rememberImport = false, launcherPendingKeys = new Set(), expectedViewTag,
} = {}) {
  const currentView = () => expectedViewTag === undefined || expectedViewTag === saveViewTag;
  if (!currentView()) return;
  if (!snapshot || snapshot.format !== SAVE_FORMAT || snapshot.version !== SAVE_VERSION ||
      !snapshot.storage || typeof snapshot.storage !== 'object' || Array.isArray(snapshot.storage)) {
    throw new Error('请选择有效的 FORZERO: BUDGET（或荔园环骑）存档文件。');
  }
  const storage = getStorage();
  if (!storage) throw new Error('无法写入浏览器存档。');
  const updatedRecords = new Map();
  const changes = [];
  const applied = [];
  const importKeys = [];
  const challengeConflicts = new Set();
  let imported;
  const stage = (key, value, previous) => {
    if (rememberImport) importKeys.push(key);
    if (value !== previous) changes.push({ key, value, previous });
  };
  const writeChange = (key, value, previous) => {
    if (previous !== value) {
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, value);
      applied.push({ key, value, previous });
    }
  };
  const restoreSkinLibrary = pending => {
    const previousDeleted = storage.getItem(DELETED_SKIN_KEY);
    const deleted = mergeDeletedSkinIds(
      launcherPendingKeys.has(DELETED_SKIN_KEY) && !pending?.has(DELETED_SKIN_KEY) ? null : previousDeleted,
      pending?.has(DELETED_SKIN_KEY) ? null : snapshot.storage[DELETED_SKIN_KEY],
    );
    if (!pending?.has(DELETED_SKIN_KEY)) {
      const value = deleted.size ? JSON.stringify([...deleted]) : null;
      writeChange(DELETED_SKIN_KEY, value, previousDeleted);
      if (rememberImport && (value !== null || previousDeleted !== null)) importKeys.push(DELETED_SKIN_KEY);
    }
    if (pending?.has(CUSTOM_SKIN_KEY)) return;
    const previousLibrary = storage.getItem(CUSTOM_SKIN_KEY);
    const raw = snapshot.storage[CUSTOM_SKIN_KEY];
    const launcherLibrary = launcherPendingKeys.has(CUSTOM_SKIN_KEY);
    let profile = null;
    try { profile = JSON.parse(storage.getItem(DRIVER_KEY)); } catch {}
    const library = launcherLibrary && raw === undefined ? null :
      restoredRiderSkinLibrary(raw, launcherLibrary ? null : previousLibrary, profile, preferIncoming, deleted);
    writeChange(CUSTOM_SKIN_KEY, library, previousLibrary);
    if (rememberImport && (library !== null || previousLibrary !== null)) importKeys.push(CUSTOM_SKIN_KEY);
  };
  const write = () => {
    try {
      if (!currentView()) return;
      const pending = fromDisk ? pendingDesktopSaveKeys(storage.getItem(pendingDesktopSaveKey)) : null;
      let attempts = null;
      for (const change of changes) {
        const { key } = change;
        let { value } = change;
        const owner = gameplaySaveKeyOwner(key);
        const challengeArchive = owner?.key === BUDGET_CHALLENGE_KEY;
        const nightProgress = owner?.key === blindNavRules.storageKey;
        const grouped = owner && personalGroupConditions(owner.key);
        if (pending?.has(key) && (value === null || !challengeArchive && !nightProgress && !grouped)) continue;
        const previous = storage.getItem(key);
        if (challengeArchive && value !== null) {
          const { raw, conflicts } = mergeChallengeArchives(previous, value);
          for (const conflict of conflicts) challengeConflicts.add(conflict);
          writeChange(key, raw, previous);
          continue;
        }
        if (nightProgress && value !== null) {
          writeChange(key, mergeNightProgress(previous, value), previous);
          continue;
        }
        const checkpoint = owner?.key.startsWith('checkpoints:');
        if (grouped && value !== null) {
          const incoming = readGroupedPersonalResult(value, owner.key);
          if (!incoming) continue;
          attempts ??= groupedAttempts(storage);
          const identity = JSON.stringify([owner.profileId, incoming.run.score.attemptId]);
          if (attempts.has(identity) && attempts.get(identity) !== key) continue;
          value = mergeGroupedPersonalResults(owner.key, previous, value);
          const merged = readGroupedPersonalResult(value, owner.key);
          if (merged) attempts.set(JSON.stringify([owner.profileId, merged.run.score.attemptId]), key);
        } else if (fromDisk && checkpoint && !launcherPendingKeys.has(key) && previous !== value && previous !== change.previous &&
            keepBrowserRecord(previous, value, imported.has(key), checkpointRecordEnvironment(owner.key))) continue;
        if (value !== null && owner?.key === careerSaveKey && previous !== change.previous) value = mergeCareerProgress(previous, value);
        writeChange(key, value, previous);
        if (checkpoint) {
          if (!updatedRecords.has(owner.profileId)) updatedRecords.set(owner.profileId, new Set());
          updatedRecords.get(owner.profileId).add(owner.key);
        }
      }
      // Resolve the skin library against the latest local deletions at write time.
      restoreSkinLibrary(pending);
      if (rememberImport) {
        // Journal deliberate imports in the same rollback as their data.
        const previous = storage.getItem(pendingDesktopSaveKey);
        const pending = extendDesktopSaveJournal(previous, importKeys);
        writeChange(pendingDesktopSaveKey, pending, previous);
      }
    } catch { throw new Error('无法写入浏览器存档。'); }
  };
  const rollback = () => {
    for (const { key, value, previous } of applied.reverse()) {
      if (storage.getItem(key) !== value) continue;
      if (previous === null) storage.removeItem(key);
      else storage.setItem(key, previous);
    }
  };
  const entries = Object.entries(snapshot.storage).filter(([key]) => isSaveKey(key));
  if (entries.some(([,value]) => typeof value !== 'string') ||
      (snapshot.friends != null && !Array.isArray(snapshot.friends))) {
    throw new Error('存档包含无效的玩家资料。');
  }
  try {
    imported = pendingRecordImports(fromDisk ? storage.getItem(pendingRecordImportKey) : null);
    const pending = fromDisk ? pendingDesktopSaveKeys(storage.getItem(pendingDesktopSaveKey)) : null;
    for (const [key, value] of entries) {
      const owner = gameplaySaveKeyOwner(key);
      const grouped = owner && personalGroupConditions(owner.key);
      const nightProgress = owner?.key === blindNavRules.storageKey;
      if (!owner || skinSaveKeys.has(key) || pending?.has(key) && owner.key !== BUDGET_CHALLENGE_KEY && !nightProgress && !grouped) continue;
      const existing = storage.getItem(key);
      if (grouped) {
        if (readGroupedPersonalResult(value, owner.key)) stage(key, value, existing);
        continue;
      }
      if (nightProgress) {
        if (parseNightProgress(value)) stage(key, value, existing);
        continue;
      }
      if (owner.key === BUDGET_CHALLENGE_KEY) {
        readChallengeArchive(value);
        stage(key, value, existing);
        continue;
      }
      if (owner.key === careerSaveKey) {
        const merged = mergeCareerProgress(existing, value);
        if (merged !== null) stage(key, merged, existing);
        continue;
      }
      const checkpoint = owner.key.startsWith('checkpoints:');
      const environment = checkpointRecordEnvironment(owner.key);
      const incomingRecord = environment ? savedRecord(value, undefined, environment) : null;
      if (environment && !incomingRecord) continue;
      if (checkpoint && existing && fromDisk && !launcherPendingKeys.has(key) && existing !== value) {
        if (keepBrowserRecord(existing, value, imported.has(key), environment)) continue;
      } else if (checkpoint && existing && !preferIncoming) {
        if (environment) {
          const localRecord = savedRecord(existing, incomingRecord.splits.length, environment);
          if (localRecord && localRecord.time <= incomingRecord.time) continue;
        } else {
          try {
            const cur = JSON.parse(existing), inc = JSON.parse(value);
            if (typeof cur?.time === 'number' && typeof inc?.time === 'number' && cur.time <= inc.time) continue;
          } catch {}
        }
      }
      if (existing === null || preferIncoming || checkpoint) {
        stage(key, value, existing);
      }
    }
    for (const key of launcherPendingKeys) {
      if (isSaveKey(key) && !skinSaveKeys.has(key) && !pending?.has(key) && !Object.hasOwn(snapshot.storage, key)) {
        stage(key, null, storage.getItem(key));
      }
    }
  } catch { throw new Error('无法写入浏览器存档。'); }

  try {
    if (snapshot.friends?.length) {
      await friendArchiveTransaction(['scores', 'replays'], 'readwrite', transaction => {
        const scores = transaction.objectStore('scores'), replays = transaction.objectStore('replays');
        for (const item of snapshot.friends) {
          if (!item?.score || typeof item.replay !== 'string') continue;
          const { campus, courseId, seed, layout, name, vehicle, time } = item.score;
          if (!campus || !courseId || !layout || !name || !vehicle || typeof time !== 'number') continue;
          const cleanScore = { campus, courseId, seed: seed ?? null, layout, name, vehicle, time,
            environment: savedFriendEnvironment(item.score, item.replay) };
          const matches = scores.index('result').openKeyCursor(friendScoreKey.map(field => cleanScore[field]));
          matches.onsuccess = () => {
            const match = matches.result;
            if (!match) {
              const write = scores.add(cleanScore);
              write.onsuccess = () => replays.add(item.replay, write.result);
              return;
            }
            const cur = replays.get(match.primaryKey);
            cur.onsuccess = () => { if (cur.result !== item.replay) match.continue(); };
          };
        }
        write();
      });
      bumpFriendArchiveRevision();
      friendArchiveCache = null;
    } else write();
  } catch (error) {
    try { rollback(); }
    catch {
      saveHydrated = false;
      saveRollbackFailed = true;
      clearTimeout(saveSyncTimer);
      saveSyncTimer = null;
      throw new Error(rollbackSaveMessage);
    }
    if (error.message === '无法写入浏览器存档。') throw error;
    throw new Error('无法写入友人对战记录。');
  }

  refreshRiderSkinRegistry();
  const mapPackages = restoreInstalledMapPackages();
  const changedKeys = applied.map(entry => entry.key);
  const storyChanged = changedKeys.some(key => {
    const baseKey = gameplaySaveKeyOwner(key)?.key ?? key;
    return baseKey === storyFileKey || baseKey === careerSaveKey;
  });
  for (const [profileId, keys] of updatedRecords) worldState.race?.refreshRestoredRecords(keys, profileId);
  const updatedProfiles = new Set([getGameplayProfileId()]);
  for (const { key } of applied) {
    const profileId = gameplaySaveKeyOwner(key)?.profileId;
    if (profileId) updatedProfiles.add(profileId);
  }
  for (const profileId of updatedProfiles) {
    ShadowChase.refreshProgress(profileId);
    BlindNav.refreshProgress(profileId);
    CampusCourier.refreshProgress(profileId);
  }
  const preferences = getPreferences();
  const race = worldState.race;
  const onlineRoom = saveCallbacks.getOnlineRoom?.() ?? worldState.onlineRoom;
  if (preferences) Object.assign(preferences, saveCallbacks.readPreferences());
  saveCallbacks.fillPreferences();
  saveCallbacks.applyTouchSize?.();
  if (!onlineRoom) setActiveWeather(race?.rideEnvironment?.weather ?? race?.event?.environment?.weather ?? preferences.weather);
  restoreVehiclePending = true;
  applyPendingSaveVehicle();
  race?.refreshPreviewRecords();
  saveCallbacks.rebuildCourseHud();
  saveCallbacks.updateHud();
  const result = {
    challengeConflicts: [...challengeConflicts],
    mapPackages,
    storyChanged,
    recordsChanged: updatedRecords.size > 0 || updatedProfiles.size > 0,
    changedKeys,
  };
  worldState.hooks.onSaveRestored?.(result);
  return result;
}

function challengeConflictWarning(conflicts) {
  return conflicts?.length ? message`挑战档案有冲突，已保留原记录 ${conflicts.join(', ')}。` : '';
}

async function writeLauncherProgress(keepalive) {
  const storage = getStorage();
  let conflicts = 0;
  for (;;) {
    if (desktopSaveRead) await desktopSaveRead;
    if (pendingRestores) await restoreQueue;
    if (saveRollbackFailed) throw new Error(rollbackSaveMessage);
    const personal = mergePendingUnsavedStorage(collectLocalStorageSave());
    const revision = observePersonalSave(personal);
    const keys = pendingDesktopProfileBatch(revision);
    if (!keys.length) return;
    if (!saveViewTag) {
      if (keepalive || !await readDesktopSave() || !saveViewTag) throw new Error(retrySaveMessage);
      continue;
    }
    const baseTag = saveViewTag;
    const patch = Object.fromEntries(keys.map(key => [key, Object.hasOwn(personal, key) ? personal[key] : null]));
    const response = await fetch('/app/save/pending', {
      method: 'POST', keepalive, cache: 'no-store',
      signal: keepalive ? undefined : AbortSignal.timeout(desktopSaveTiming.timeoutMs),
      headers: { 'Content-Type': 'application/json', 'X-Forzero-Installation': desktopInstallId, 'If-Match': baseTag },
      body: JSON.stringify({ version: SAVE_VERSION, storage: patch }),
    });
    if (response.status === 412 && !keepalive && conflicts < desktopSaveTiming.pendingConflictRetries) {
      conflicts++;
      if (await readDesktopSave()) continue;
    }
    const ackTag = response.headers.get('ETag');
    if (!response.ok || !ackTag) throw new Error(retrySaveMessage);
    if (saveViewTag === baseTag) saveViewTag = ackTag;
    if (storage.getItem(pendingDesktopSaveKey) === revision) {
      const remaining = confirmDesktopProfileBatch(revision, keys);
      if (!remaining) {
        storage.removeItem(pendingDesktopSaveKey);
        return;
      }
      storage.setItem(pendingDesktopSaveKey, remaining);
    }
    if (keepalive) return;
    conflicts = 0;
  }
}

function saveLauncherProgress(keepalive = false) {
  if (!launcherProgressWrite) {
    launcherProgressWrite = writeLauncherProgress(keepalive).finally(() => { launcherProgressWrite = null; });
  }
  return launcherProgressWrite;
}

export async function flushLocalSave(keepalive = false) {
  if (saveRollbackFailed || !desktopInstallId || !saveCallbacks.isOnlineAppMode()) return;
  if (!saveHydrated || saveSyncBusy || pendingRestores) {
    if (keepalive && !pendingRestores) void saveLauncherProgress(true).catch(() => {});
    else if (!keepalive && saveHydrated) queueLocalSave();
    return;
  }
  saveSyncBusy = true;
  const ui = worldState.ui;
  let retry = false;
  try {
    await saveLauncherProgress(keepalive);
    const storage = getStorage();
    const pendingImport = storage?.getItem(pendingRecordImportKey);
    const personal = mergePendingUnsavedStorage(collectLocalStorageSave());
    const baseTag = saveViewTag;
    const baseSnapshot = { format: SAVE_FORMAT, version: SAVE_VERSION, updatedAt: new Date().toISOString(), storage: personal, friends: null };
    const { personalBytes } = encodePersonalSnapshot(baseSnapshot);
    const snapshot = {
      ...baseSnapshot,
      friends: keepalive ? null : await collectFriendArchiveSave({
        maxBytes: Math.max(0, MAX_SAVE_BYTES - personalBytes + 4),
        overflowValue: FRIEND_ARCHIVE_OVERFLOW,
      }),
    };
    let { body, archiveTooLarge } = encodeSaveSnapshot(snapshot);
    const post = body => {
      if (saveRollbackFailed) throw new Error(rollbackSaveMessage);
      return fetch('/app/save', {
        method: 'POST',
        keepalive,
        cache: 'no-store',
        signal: keepalive ? undefined : AbortSignal.timeout(desktopSaveTiming.timeoutMs),
        headers: { 'Content-Type': 'application/json', 'X-Forzero-Installation': desktopInstallId,
          ...(baseTag && { 'If-Match': baseTag }) },
        body,
      });
    };
    let response = await post(body);
    if (response.status===413 && Array.isArray(snapshot.friends) && !archiveTooLarge) {
      ({ body } = encodeSaveSnapshot({ ...snapshot, friends:null }));
      archiveTooLarge = true;
      response = await post(body);
    }
    const ackTag = response.headers.get('ETag');
    if (response.ok && (!baseTag || ackTag)) {
      if (saveViewTag !== baseTag) {
        if (saveSyncTimer === null && !keepalive) queueLocalSave();
        return;
      }
      saveViewTag = ackTag;
      if (storage.getItem(pendingDesktopSaveKey)) {
        if (saveSyncTimer === null && !keepalive) queueLocalSave();
        return;
      }
      if (pendingImport && storage.getItem(pendingRecordImportKey) === pendingImport) storage.removeItem(pendingRecordImportKey);
      if (ui?.saveStatus) {
        if (archiveTooLarge) saveCallbacks.setText(ui.saveStatus, '友人对战档案过大，已自动保存个人成绩、车库和皮肤库。');
        else if (retryStatusText && ui.saveStatus.textContent === retryStatusText) saveCallbacks.setText(ui.saveStatus, '桌面存档已保存。');
      }
      retryStatusText = null;
    } else if (response.status === 412 || response.ok) {
      retry = !keepalive;
      if (retry && await readDesktopSave()) scheduleLocalSave();
    } else if (response.status === 409 || response.status === 413) {
      const data = await response.json().catch(() => null);
      if (ui?.saveStatus) saveCallbacks.setText(ui.saveStatus, data?.error ?? '桌面存档写入失败。');
    } else {
      retry = response.status >= 500 || response.status === 408 || response.status === 429;
      if (!retry && ui?.saveStatus) saveCallbacks.setText(ui.saveStatus, '桌面存档写入失败。');
    }
  } catch (error) {
    if (error?.message==='个人存档过大。') {
      if (ui?.saveStatus) saveCallbacks.setText(ui.saveStatus,error.message);
    } else retry = true;
  } finally {
    saveSyncBusy = false;
    if (retry && !keepalive && saveHydrated) {
      if (ui?.saveStatus && ui.saveStatus.textContent !== retryStatusText) {
        saveCallbacks.setText(ui.saveStatus, retrySaveMessage);
        retryStatusText = ui.saveStatus.textContent;
      }
      if (saveSyncTimer === null) queueLocalSave(desktopSaveTiming.retryMs);
    }
  }
}

function queueLocalSave(delay = desktopSaveTiming.debounceMs) {
  if (saveRollbackFailed) return;
  clearTimeout(saveSyncTimer);
  saveSyncTimer = setTimeout(() => {
    saveSyncTimer = null;
    void flushLocalSave(false);
  }, delay);
}

export function scheduleLocalSave(delay = desktopSaveTiming.debounceMs) {
  if (saveRollbackFailed || !desktopInstallId || !saveCallbacks.isOnlineAppMode()) return;
  if (observedPersonalSave && !pendingRestores) {
    try {
      if (observePersonalSave(collectLocalStorageSave())) void saveLauncherProgress().catch(() => {});
    } catch {}
  }
  queueLocalSave(delay);
}

function readDesktopSave() {
  if (!desktopSaveRead) desktopSaveRead = loadDesktopSave().finally(() => { desktopSaveRead = null; });
  return desktopSaveRead;
}

async function loadDesktopSave() {
  const ui = worldState.ui;
  const requestedTag = saveViewTag;
  const response = await fetch('/app/save', { cache: 'no-store', signal: AbortSignal.timeout(desktopSaveTiming.timeoutMs) });
  if (!response.ok) {
    if (response.status === 409) {
      const data = await response.json();
      if (ui?.saveStatus) saveCallbacks.setText(ui.saveStatus, data.error);
    }
    return false;
  }
  const payload = await response.json().catch(() => null);
  if (payload?.instanceId !== desktopInstallId || typeof payload.exists !== 'boolean') return false;
  if (saveRollbackFailed) return false;
  if (saveViewTag !== requestedTag) return true;
  if (payload.exists && payload.data) {
    const launcherPendingKeys = new Set(Array.isArray(payload.pendingKeys) ? payload.pendingKeys.filter(key => typeof key === 'string') : []);
    const restored = await applySaveSnapshot(payload.data, { preferIncoming: true, fromDisk: true, launcherPendingKeys, expectedViewTag: requestedTag });
    const warning = challengeConflictWarning(restored?.challengeConflicts);
    if (warning && ui?.saveStatus) saveCallbacks.setText(ui.saveStatus, warning);
  } else if (payload.exists) return false;
  if (saveRollbackFailed) return false;
  if (saveViewTag !== requestedTag) return true;
  saveViewTag = response.headers.get('ETag');
  observedPersonalSave = payload.data?.storage ?? {};
  saveHydrated = true;
  return true;
}

export async function hydrateLocalSave() {
  if (!desktopInstallId || !saveCallbacks.isOnlineAppMode()) return;
  const ui = worldState.ui;
  try {
    observedPersonalSave = collectLocalStorageSave();
    if (await readDesktopSave()) scheduleLocalSave();
  } catch (error) {
    if (ui?.saveStatus) saveCallbacks.setText(ui.saveStatus, error.message);
  }
}

export async function exportSaveFile() {
  const ui = worldState.ui;
  let snapshot, output;
  try { snapshot = await buildSaveSnapshot(); output = encodeSaveSnapshot(snapshot); }
  catch (error) { if (ui?.saveStatus) saveCallbacks.setText(ui.saveStatus, error.message); return; }
  const url = URL.createObjectURL(new Blob([output.body], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `litchi-save-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  if (ui?.saveStatus) {
    saveCallbacks.setText(ui.saveStatus, output.archiveTooLarge
      ? '友人对战档案过大，已导出个人成绩、车库和皮肤库。'
      : snapshot.friends === null
      ? '已导出个人存档，暂时无法读取友人对战记录。'
      : '已导出存档备份（含个人最佳、全车型改装与友人对战）。');
  }
}

export async function importSaveFile(file) {
  const ui = worldState.ui;
  if (!file) return;
  if (ui?.saveStatus) saveCallbacks.setText(ui.saveStatus, '正在导入存档…');
  try {
    if (file.size > MAX_SAVE_BYTES) throw new Error('存档文件过大。');
    const parsed = JSON.parse(await file.text());
    const restored = await applySaveSnapshot(parsed, { preferIncoming: true, rememberImport: Boolean(desktopInstallId) });
    const warning = challengeConflictWarning(restored.challengeConflicts);
    const report = status => {
      if (ui?.saveStatus) saveCallbacks.setText(ui.saveStatus, warning ? translate(status) + ' ' + warning : status);
    };
    if (desktopInstallId) {
      try { await saveLauncherProgress(); }
      catch {
        if (ui?.saveStatus) {
          report(retryLauncherImportMessage);
          retryStatusText = ui.saveStatus.textContent;
        }
        queueLocalSave(desktopSaveTiming.retryMs);
        return;
      }
    }
    scheduleLocalSave();
    report(restoreVehiclePending
      ? '存档已导入。车辆配置将在离开本场或重新发车时生效。'
      : '存档已导入并生效。');
  } catch (error) {
    if (ui?.saveStatus) saveCallbacks.setText(ui.saveStatus, error?.message ?? '存档导入失败。');
  }
}

worldState.hooks.scheduleSave = scheduleLocalSave;
worldState.hooks.onSaveWriteFailed = ({ profileId, key, run }) => {
  if (!profileId || !key || !run) return;
  const physicalKey = physicalSaveKey(profileId, key);
  const existing = pendingUnsavedRecords.get(physicalKey);
  const nextRaw = existing
    ? mergeGroupedPersonalResults(key, JSON.stringify(existing.run), JSON.stringify(run))
    : JSON.stringify(run);
  try {
    const parsed = nextRaw ? JSON.parse(nextRaw) : run;
    pendingUnsavedRecords.set(physicalKey, { profileId, key, run: parsed });
  } catch {
    pendingUnsavedRecords.set(physicalKey, { profileId, key, run });
  }
  const ui = worldState.ui;
  if (ui?.saveStatus) saveCallbacks.setText(ui.saveStatus, quotaFullMessage);
};
worldState.hooks.onRecordCommitted = ({ profileId, key, compacted }) => {
  if (profileId && key) pendingUnsavedRecords.delete(physicalSaveKey(profileId, key));
  const ui = worldState.ui;
  if (compacted && ui?.saveStatus) saveCallbacks.setText(ui.saveStatus, quotaCompactedMessage);
};

if (typeof globalThis.addEventListener === 'function') {
  globalThis.addEventListener('storage', event => {
    if (!event.key) return;
    const prefix = desktopInstallId ? `forzero-install:${desktopInstallId}:` : '';
    if (prefix && !event.key.startsWith(prefix)) return;
    const rawKey = prefix ? event.key.slice(prefix.length) : event.key;
    const owner = gameplaySaveKeyOwner(rawKey);
    if (!owner?.key.startsWith('checkpoints:')) return;
    worldState.race?.refreshRestoredRecords(new Set([owner.key]), owner.profileId);
    saveCallbacks.updateHud?.();
  });
}
