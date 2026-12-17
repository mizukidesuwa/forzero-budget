// @ts-check
import { gameplaySaveKeyOwner, personalProfileId } from '../core/gameplay-profiles.js';
import { platform } from '../core/platform.js';
import { desktopSaveTiming } from '../data/interface.js';
import { chaseRules } from '../data/modes.js';
import { recordRules } from '../data/race.js';
import saveRules from '../data/shared-rules.cjs';
import { BUDGET_CHALLENGE_KEY, mergeChallengeArchives, readChallengeArchive } from '../race/budget-challenge-archive.js';
import { careerSaveKey, mergeCareerProgress, storyFileKey } from '../race/career-store.js';
import { knownRaceEnvironmentKey } from '../race/environment-key.js';
import { archivedNightProgressKey, mergeNightProgress, parseNightProgress } from '../race/night-results.js';
import { mergeGroupedPersonalResults, personalGroupConditions, readGroupedPersonalResult, validResultTiming } from '../race/personal-results.js';
import { checkpointRecordEnvironment } from '../race/records.js';
import { friendScoreKey, recordingRules, validReplay } from '../replay/ghost.js';
import { CUSTOM_SKIN_KEY, DELETED_SKIN_KEY, mergeDeletedSkinIds, restoredRiderSkinLibrary } from '../ride/rider-skin.js';
import { DRIVER_KEY, knownVehicle } from '../ride/vehicles.js';

/** @typedef {import('../core/browser-storage.js').PlayerStorage} PlayerStorage */
/** @typedef {{
 *   challengeConflicts: string[],
 *   mapPackages: unknown,
 *   storyChanged: boolean,
 *   recordsChanged: boolean,
 *   changedKeys: string[],
 * }} SaveRestoredInfo */
/** @typedef {(info: SaveRestoredInfo) => void} SaveRestoredListener */

export const SAVE_FORMAT = platform.saveFormat;
export const SAVE_VERSION = 1;
export const pendingDesktopSaveKey = 'forzero-pending-desktop-save';
export const pendingRecordImportKey = 'forzero-pending-record-import';

const { MAX_SAVE_BYTES } = saveRules;
const saveEncoder = new TextEncoder();
const retrySaveMessage = '桌面存档写入失败，正在重试。';
const rollbackSaveMessage = '浏览器拒绝还原旧存档，请检查可用存储空间。';
const retryLauncherImportMessage = '浏览器已保存，桌面存档正重试。';
const quotaFullMessage = '浏览器空间已满，本场成绩未保存。请导出备份。';
const quotaCompactedMessage = '空间不足，已精简轨迹并保存个人最佳。';
const FRIEND_ARCHIVE_OVERFLOW = Object.freeze({ overflow: true });
const skinSaveKeys = new Set([CUSTOM_SKIN_KEY, DELETED_SKIN_KEY]);
const standaloneSaveKeys = new Set([...skinSaveKeys, archivedNightProgressKey, chaseRules.storageKey]);
const isSaveKey = (/** @type {string} */ key) =>
  standaloneSaveKeys.has(key) || key.startsWith('szu-litchi-') || key.startsWith('checkpoints:');

/** @param {string | null} raw @returns {Set<string>} */
export function pendingDesktopSaveKeys(raw) {
  const keys = new Set();
  try {
    const journal = JSON.parse(raw ?? 'null');
    if (typeof journal?.revision === 'string' && Array.isArray(journal.keys)) {
      for (const key of journal.keys) if (typeof key === 'string') keys.add(key);
    }
  } catch {}
  return keys;
}

/** @param {string | null} raw @param {string[]} keys @param {() => string} [newId] */
export function extendDesktopSaveJournal(raw, keys, newId = () => crypto.randomUUID()) {
  if (!keys.length) return raw;
  const pending = pendingDesktopSaveKeys(raw);
  for (const key of keys) pending.add(key);
  return JSON.stringify({ revision: newId(), keys: [...pending] });
}

/** @param {string | null} raw */
export function pendingDesktopProfileBatch(raw) {
  const all = pendingDesktopSaveKeys(raw);
  const first = all.values().next().value;
  if (!first) return [];
  const profileId = gameplaySaveKeyOwner(first)?.profileId;
  return [...all].filter(key => gameplaySaveKeyOwner(key)?.profileId === profileId);
}

/** @param {string | null} raw @param {readonly string[]} confirmed @param {() => string} [newId] */
export function confirmDesktopProfileBatch(raw, confirmed, newId = () => crypto.randomUUID()) {
  const pending = pendingDesktopSaveKeys(raw);
  for (const key of confirmed) pending.delete(key);
  return extendDesktopSaveJournal(null, [...pending], newId);
}

/** @param {Record<string, string>} before @param {Record<string, string>} after */
export function changedDesktopSaveKeys(before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter(key => before[key] !== after[key]);
}

/** @param {string} profileId @param {string} key */
export function physicalSaveKey(profileId, key) {
  return profileId === personalProfileId ? key : `szu-litchi-profile-1:${profileId}:${key}`;
}

/**
 * Create an isolated, zero-DOM, zero-global-state save & desktop two-phase sync engine.
 * @param {{
 *   getStorage: () => PlayerStorage | null,
 *   getInstallId: () => string | null,
 *   isOnlineAppMode: () => boolean,
 *   getActiveProfileId: () => string,
 *   friendArchive: {
 *     getRevision: () => number,
 *     bumpRevision: () => void,
 *     readScores: () => Promise<any[]>,
 *     readGhost: (id: any) => Promise<string | null>,
 *     writeEntries: (items: any[], writeStorage: () => void) => Promise<void>,
 *   },
 *   desktopHost?: {
 *     readSave: () => Promise<{ ok: boolean, status: number, etag: string | null, data?: any, error?: string }>,
 *     postPending: (args: { installId: string, baseTag: string, body: string, keepalive: boolean }) => Promise<{ ok: boolean, status: number, etag: string | null }>,
 *     postSave: (args: { installId: string, baseTag: string | null, body: string, keepalive: boolean }) => Promise<{ ok: boolean, status: number, etag: string | null, error?: string }>,
 *   },
 *   timers?: { setTimeout: (fn: () => void, delay?: number) => any, clearTimeout: (id: any) => void },
 *   nowIso?: () => string,
 *   newId?: () => string,
 *   onStatus?: (text: string) => void,
 *   getStatusText?: () => string,
 *   formatConflictWarning?: (conflicts: string[]) => string,
 *   formatImportStatus?: (status: string, warning: string) => string,
 *   applyRestoredSideEffects?: (info: {
 *     updatedRecords: Map<string, Set<string>>,
 *     applied: Array<{ key: string, value: string | null, previous: string | null }>,
 *     updatedProfiles: Set<string>,
 *   }) => { mapPackages: unknown, recordsChanged: boolean },
 * }} adapters
 */
export function createSaveSyncEngine({
  getStorage,
  getInstallId,
  isOnlineAppMode,
  getActiveProfileId,
  friendArchive,
  desktopHost,
  timers = {
    setTimeout: (/** @type {() => void} */ fn, /** @type {number | undefined} */ delay) => globalThis.setTimeout(fn, delay),
    clearTimeout: (/** @type {any} */ id) => globalThis.clearTimeout(id),
  },
  nowIso = () => new Date().toISOString(),
  newId = () => crypto.randomUUID(),
  onStatus = () => {},
  getStatusText = () => '',
  formatConflictWarning = conflicts => conflicts.length ? `挑战档案有冲突，已保留原记录 ${conflicts.join(', ')}。` : '',
  formatImportStatus = (status, warning) => warning ? `${status} ${warning}` : status,
  applyRestoredSideEffects = () => ({ mapPackages: null, recordsChanged: false }),
}) {
  /** @type {ReturnType<typeof globalThis.setTimeout> | null} */
  let saveSyncTimer = null;
  let saveSyncBusy = false;
  let saveHydrated = false;
  let saveRollbackFailed = false;
  /** @type {string | null} */
  let saveViewTag = null;
  /** @type {Promise<void> | null} */
  let launcherProgressWrite = null;
  /** @type {Promise<boolean> | null} */
  let desktopSaveRead = null;
  /** @type {Record<string, string> | null} */
  let observedPersonalSave = null;
  /** @type {string | null} */
  let retryStatusText = null;
  let restoreVehiclePending = false;
  let pendingRestores = 0;
  let restoreQueue = Promise.resolve();
  /** @type {Map<string, { profileId: string, key: string, run: any }>} */
  const pendingUnsavedRecords = new Map();
  const friendEntryEncodeCache = new WeakMap();
  /** @type {{ revision: number, overflow: boolean, minOverflowBytes: number, friends: any[] | null, bytes: number } | null} */
  let friendArchiveCache = null;
  /** @type {Set<SaveRestoredListener>} */
  const restoredListeners = new Set();

  /** @param {SaveRestoredListener} listener */
  function subscribeSaveRestored(listener) {
    restoredListeners.add(listener);
    return () => { restoredListeners.delete(listener); };
  }

  /** @param {any} snapshot */
  function encodePersonalSnapshot(snapshot) {
    const personal = JSON.stringify({ ...snapshot, friends: null });
    const personalBytes = saveEncoder.encode(personal).length;
    if (personalBytes > MAX_SAVE_BYTES) throw new Error('个人存档过大。');
    return { personal, personalBytes };
  }

  /** @param {any} item */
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

  /** @param {any[]} friends @param {number} remainingBytes */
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
      if (!encoded) return null;
      totalBytes += sep + encoded.bytes;
      if (totalBytes > effectiveBudget) return null;
      parts.push(encoded.json);
    }
    return { parts, totalBytes };
  }

  /** @param {Record<string, string>} storage */
  function mergePendingUnsavedStorage(storage) {
    if (!pendingUnsavedRecords.size) return storage;
    const merged = { ...storage };
    for (const [physicalKey, entry] of pendingUnsavedRecords) {
      const combined = mergeGroupedPersonalResults(entry.key, merged[physicalKey] ?? null, JSON.stringify(entry.run));
      if (combined) merged[physicalKey] = combined;
    }
    return merged;
  }

  /** @param {string | null} raw */
  function pendingRecordImports(raw) {
    try {
      const keys = raw ? JSON.parse(raw)?.keys : null;
      return new Set(Array.isArray(keys) ? keys : []);
    } catch { return new Set(); }
  }

  /** @param {Record<string, string>} current */
  function observePersonalSave(current) {
    const storage = getStorage();
    if (!storage) return null;
    const previous = storage.getItem(pendingDesktopSaveKey);
    const pending = extendDesktopSaveJournal(previous, changedDesktopSaveKeys(observedPersonalSave ?? current, current), newId);
    if (pending !== previous && pending !== null) storage.setItem(pendingDesktopSaveKey, pending);
    observedPersonalSave = current;
    return pending;
  }

  /** @param {string | null} raw @param {number | undefined} gateCount @param {string | null} [environment] */
  function savedRecord(raw, gateCount, environment = null) {
    if (!raw || raw.length > recordRules.maxBytes) return null;
    try {
      const record = JSON.parse(raw);
      return record && validResultTiming(record.time, record.splits, gateCount, null) &&
        (!record.samples?.length || validReplay(record, gateCount ?? record.splits.length)) && !record.unranked && !record.blind &&
        (!environment || record.environment === environment) &&
        record.time > recordRules.minTime && record.time <= recordingRules(knownVehicle(record.vehicle), record.score?.routeRef?.source === 'network',record.score?.raceMetres).limit ? record : null;
    } catch { return null; }
  }

  /** @param {string | null} existing @param {string | null} incoming @param {boolean} imported @param {string | null} environment */
  function keepBrowserRecord(existing, incoming, imported, environment) {
    const diskRecord = savedRecord(incoming, undefined, environment);
    const localRecord = savedRecord(existing, diskRecord?.splits.length, environment);
    return Boolean(localRecord && (imported || !diskRecord || localRecord.time < diskRecord.time));
  }

  /** @param {PlayerStorage} storage */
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

  /** @param {any} score @param {string} replay */
  function savedFriendEnvironment(score, replay) {
    try {
      const { course, rider, run } = JSON.parse(replay);
      if (course?.campus === score.campus && course.id === score.courseId && course.layout === score.layout &&
          rider?.vehicle === score.vehicle && run?.time === score.time) return knownRaceEnvironmentKey(course.environment);
    } catch {}
    return null;
  }

  /** @returns {Record<string, string>} */
  function collectLocalStorageSave() {
    /** @type {Record<string, string>} */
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

  /**
   * @param {{
   *   maxBytes?: number,
   *   overflowValue?: any,
   *   readScores?: () => Promise<any[]>,
   *   readGhost?: (id: any) => Promise<string | null>,
   *   revision?: number,
   * }} [options]
   */
  async function collectFriendArchiveSave({
    maxBytes = Infinity,
    overflowValue = null,
    readScores,
    readGhost,
    revision,
  } = {}) {
    if (Number.isFinite(maxBytes) && maxBytes <= 0) return overflowValue;
    const usingCustom = Boolean(readScores || readGhost || revision !== undefined);
    const activeRevision = revision ?? friendArchive.getRevision();
    const fetchScores = readScores ?? friendArchive.readScores;
    const fetchGhost = readGhost ?? friendArchive.readGhost;
    const cached = !usingCustom ? friendArchiveCache : null;
    if (cached && cached.revision === activeRevision) {
      if (!cached.overflow) {
        return cached.bytes <= maxBytes ? cached.friends : overflowValue;
      }
      if (maxBytes < cached.minOverflowBytes) return overflowValue;
    }
    const friends = [];
    let bytes = 2;
    try {
      const scores = await fetchScores();
      for (const score of scores ?? []) {
        const replay = await fetchGhost(score.id);
        if (typeof replay !== 'string') return null;
        const item = { score, replay };
        const encoded = serializedFriendEntry(item);
        if (!encoded) return null;
        bytes += (friends.length ? 1 : 0) + encoded.bytes;
        if (bytes > maxBytes) {
          if (!usingCustom) {
            friendArchiveCache = { revision: activeRevision, overflow: true, minOverflowBytes: bytes, friends: null, bytes };
          }
          return overflowValue;
        }
        friends.push(item);
      }
    } catch { return null; }
    if (!usingCustom) {
      friendArchiveCache = { revision: activeRevision, overflow: false, minOverflowBytes: Infinity, friends, bytes };
    }
    return friends;
  }

  async function buildSaveSnapshot() {
    /** @type {{ format: string, version: number, updatedAt: string, storage: Record<string, string>, friends: any }} */
    const base = {
      format: SAVE_FORMAT,
      version: SAVE_VERSION,
      updatedAt: nowIso(),
      storage: mergePendingUnsavedStorage(collectLocalStorageSave()),
      friends: null,
    };
    const { personalBytes } = encodePersonalSnapshot(base);
    const remainingBytes = Math.max(0, MAX_SAVE_BYTES - personalBytes + 4);
    base.friends = await collectFriendArchiveSave({ maxBytes: remainingBytes, overflowValue: FRIEND_ARCHIVE_OVERFLOW });
    return base;
  }

  /** @param {any} snapshot */
  function encodeSaveSnapshot(snapshot) {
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

  /**
   * @param {any} snapshot
   * @param {{ preferIncoming?: boolean, fromDisk?: boolean, rememberImport?: boolean, launcherPendingKeys?: Set<string>, expectedViewTag?: string | null }} [options]
   * @returns {Promise<SaveRestoredInfo | undefined>}
   */
  function applySaveSnapshot(snapshot, options) {
    pendingRestores++;
    const result = restoreQueue.then(() => restoreSaveSnapshot(snapshot, options)).finally(() => { pendingRestores--; });
    restoreQueue = result.then(() => {}, () => {});
    return result;
  }

  /**
   * @param {any} snapshot
   * @param {{ preferIncoming?: boolean, fromDisk?: boolean, rememberImport?: boolean, launcherPendingKeys?: Set<string>, expectedViewTag?: string | null }} [options]
   * @returns {Promise<SaveRestoredInfo | undefined>}
   */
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
    /** @type {Map<string, Set<string>>} */
    const updatedRecords = new Map();
    /** @type {Array<{ key: string, value: string | null, previous: string | null }>} */
    const changes = [];
    /** @type {Array<{ key: string, value: string | null, previous: string | null }>} */
    const applied = [];
    /** @type {string[]} */
    const importKeys = [];
    /** @type {Set<string>} */
    const challengeConflicts = new Set();
    /** @type {Set<string>} */
    let imported;
    /** @param {string} key @param {string | null} value @param {string | null} previous */
    const stage = (key, value, previous) => {
      if (rememberImport) importKeys.push(key);
      if (value !== previous) changes.push({ key, value, previous });
    };
    /** @param {string} key @param {string | null} value @param {string | null} previous */
    const writeChange = (key, value, previous) => {
      if (previous !== value) {
        if (value === null) storage.removeItem(key);
        else storage.setItem(key, value);
        applied.push({ key, value, previous });
      }
    };
    /** @param {Set<string> | null} pending */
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
      try {
        const rawDriver = storage.getItem(DRIVER_KEY);
        if (rawDriver) profile = JSON.parse(rawDriver);
      } catch {}
      const library = launcherLibrary && raw === undefined ? null :
        restoredRiderSkinLibrary(raw, launcherLibrary ? null : previousLibrary, profile, preferIncoming, deleted);
      writeChange(CUSTOM_SKIN_KEY, library, previousLibrary);
      if (rememberImport && (library !== null || previousLibrary !== null)) importKeys.push(CUSTOM_SKIN_KEY);
    };
    const write = () => {
      try {
        if (!currentView()) return;
        const pending = fromDisk ? pendingDesktopSaveKeys(storage.getItem(pendingDesktopSaveKey)) : null;
        /** @type {Map<string, string> | null} */
        let attempts = null;
        for (const change of changes) {
          const { key } = change;
          let { value } = change;
          const owner = gameplaySaveKeyOwner(key);
          const challengeArchive = owner?.key === BUDGET_CHALLENGE_KEY;
          const nightProgress = owner?.key === archivedNightProgressKey;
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
          const checkpoint = Boolean(owner?.key.startsWith('checkpoints:'));
          if (grouped && value !== null) {
            const incoming = readGroupedPersonalResult(value, /** @type {string} */ (owner?.key));
            if (!incoming) continue;
            attempts ??= groupedAttempts(storage);
            const identity = JSON.stringify([owner?.profileId, incoming.run.score.attemptId]);
            if (attempts.has(identity) && attempts.get(identity) !== key) continue;
            value = mergeGroupedPersonalResults(/** @type {string} */ (owner?.key), previous, value);
            if (value === null) continue;
            const merged = readGroupedPersonalResult(value, /** @type {string} */ (owner?.key));
            if (merged) attempts.set(JSON.stringify([owner?.profileId, merged.run.score.attemptId]), key);
          } else if (fromDisk && checkpoint && owner && !launcherPendingKeys.has(key) && previous !== value && previous !== change.previous &&
              keepBrowserRecord(previous, value, imported.has(key), checkpointRecordEnvironment(owner.key))) continue;
          if (value !== null && owner?.key === careerSaveKey && previous !== change.previous) value = mergeCareerProgress(previous, value);
          writeChange(key, value, previous);
          if (checkpoint && owner) {
            let recordSet = updatedRecords.get(owner.profileId);
            if (!recordSet) {
              recordSet = new Set();
              updatedRecords.set(owner.profileId, recordSet);
            }
            recordSet.add(owner.key);
          }
        }
        // Resolve the skin library against the latest local deletions at write time.
        restoreSkinLibrary(pending);
        if (rememberImport) {
          // Journal deliberate imports in the same rollback as their data.
          const previous = storage.getItem(pendingDesktopSaveKey);
          const pending = extendDesktopSaveJournal(previous, importKeys, newId);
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
    if (entries.some(([, value]) => typeof value !== 'string') ||
        (snapshot.friends != null && !Array.isArray(snapshot.friends))) {
      throw new Error('存档包含无效的玩家资料。');
    }
    try {
      imported = pendingRecordImports(fromDisk ? storage.getItem(pendingRecordImportKey) : null);
      const pending = fromDisk ? pendingDesktopSaveKeys(storage.getItem(pendingDesktopSaveKey)) : null;
      for (const [key, rawValue] of entries) {
        const value = /** @type {string} */ (rawValue);
        const owner = gameplaySaveKeyOwner(key);
        const grouped = owner && personalGroupConditions(owner.key);
        const nightProgress = owner?.key === archivedNightProgressKey;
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
          if (environment && incomingRecord) {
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
        /** @type {any[]} */
        const cleanFriends = [];
        for (const item of snapshot.friends) {
          if (!item?.score || typeof item.replay !== 'string') continue;
          const { campus, courseId, seed, layout, name, vehicle, time } = item.score;
          if (!campus || !courseId || !layout || !name || !vehicle || typeof time !== 'number') continue;
          const cleanScore = {
            campus, courseId, seed: seed ?? null, layout, name, vehicle, time,
            environment: savedFriendEnvironment(item.score, item.replay),
          };
          cleanFriends.push({ score: cleanScore, replay: item.replay, key: friendScoreKey.map(field => cleanScore[/** @type {keyof typeof cleanScore} */ (field)]) });
        }
        await friendArchive.writeEntries(cleanFriends, write);
        friendArchive.bumpRevision();
        friendArchiveCache = null;
      } else {
        write();
      }
    } catch (error) {
      try { rollback(); }
      catch {
        saveHydrated = false;
        saveRollbackFailed = true;
        if (saveSyncTimer !== null) timers.clearTimeout(saveSyncTimer);
        saveSyncTimer = null;
        throw new Error(rollbackSaveMessage);
      }
      if (error instanceof Error && error.message === '无法写入浏览器存档。') throw error;
      throw new Error('无法写入友人对战记录。');
    }

    const changedKeys = applied.map(entry => entry.key);
    const storyChanged = changedKeys.some(key => {
      const baseKey = gameplaySaveKeyOwner(key)?.key ?? key;
      return baseKey === storyFileKey || baseKey === careerSaveKey;
    });
    const updatedProfiles = new Set([getActiveProfileId()]);
    for (const { key } of applied) {
      const profileId = gameplaySaveKeyOwner(key)?.profileId;
      if (profileId) updatedProfiles.add(profileId);
    }
    restoreVehiclePending = true;
    const { mapPackages, recordsChanged } = applyRestoredSideEffects({ updatedRecords, applied, updatedProfiles });
    /** @type {SaveRestoredInfo} */
    const result = {
      challengeConflicts: [...challengeConflicts],
      mapPackages,
      storyChanged,
      recordsChanged: recordsChanged || updatedRecords.size > 0 || updatedProfiles.size > 0,
      changedKeys,
    };
    for (const listener of [...restoredListeners]) listener(result);
    return result;
  }

  /** @param {boolean} keepalive */
  async function writeLauncherProgress(keepalive) {
    const installId = getInstallId();
    const storage = getStorage();
    if (!installId || !storage || !desktopHost) return;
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
      const response = await desktopHost.postPending({
        installId,
        baseTag,
        keepalive,
        body: JSON.stringify({ version: SAVE_VERSION, storage: patch }),
      });
      if (response.status === 412 && !keepalive && conflicts < desktopSaveTiming.pendingConflictRetries) {
        conflicts++;
        if (await readDesktopSave()) continue;
      }
      const ackTag = response.etag;
      if (!response.ok || !ackTag) throw new Error(retrySaveMessage);
      if (saveViewTag === baseTag) saveViewTag = ackTag;
      if (storage.getItem(pendingDesktopSaveKey) === revision) {
        const remaining = confirmDesktopProfileBatch(revision, keys, newId);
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

  /** @param {number} [delay] */
  function queueLocalSave(delay = desktopSaveTiming.debounceMs) {
    if (saveRollbackFailed) return;
    if (saveSyncTimer !== null) timers.clearTimeout(saveSyncTimer);
    saveSyncTimer = timers.setTimeout(() => {
      saveSyncTimer = null;
      void flushLocalSave(false);
    }, delay);
  }

  /** @param {boolean} [keepalive] */
  async function flushLocalSave(keepalive = false) {
    const installId = getInstallId();
    if (saveRollbackFailed || !installId || !isOnlineAppMode() || !desktopHost) return;
    if (!saveHydrated || saveSyncBusy || pendingRestores) {
      if (keepalive && !pendingRestores) void saveLauncherProgress(true).catch(() => {});
      else if (!keepalive && saveHydrated) queueLocalSave();
      return;
    }
    saveSyncBusy = true;
    let retry = false;
    try {
      await saveLauncherProgress(keepalive);
      const storage = getStorage();
      const pendingImport = storage?.getItem(pendingRecordImportKey);
      const personal = mergePendingUnsavedStorage(collectLocalStorageSave());
      const baseTag = saveViewTag;
      const baseSnapshot = { format: SAVE_FORMAT, version: SAVE_VERSION, updatedAt: nowIso(), storage: personal, friends: null };
      const { personalBytes } = encodePersonalSnapshot(baseSnapshot);
      const snapshot = {
        ...baseSnapshot,
        friends: keepalive ? null : await collectFriendArchiveSave({
          maxBytes: Math.max(0, MAX_SAVE_BYTES - personalBytes + 4),
          overflowValue: FRIEND_ARCHIVE_OVERFLOW,
        }),
      };
      let { body, archiveTooLarge } = encodeSaveSnapshot(snapshot);
      /** @param {string} payload */
      const post = payload => {
        if (saveRollbackFailed) throw new Error(rollbackSaveMessage);
        return desktopHost.postSave({ installId, baseTag, keepalive, body: payload });
      };
      let response = await post(body);
      if (response.status === 413 && Array.isArray(snapshot.friends) && !archiveTooLarge) {
        ({ body } = encodeSaveSnapshot({ ...snapshot, friends: null }));
        archiveTooLarge = true;
        response = await post(body);
      }
      const ackTag = response.etag;
      if (response.ok && (!baseTag || ackTag)) {
        if (saveViewTag !== baseTag) {
          if (saveSyncTimer === null && !keepalive) queueLocalSave();
          return;
        }
        saveViewTag = ackTag;
        if (storage?.getItem(pendingDesktopSaveKey)) {
          if (saveSyncTimer === null && !keepalive) queueLocalSave();
          return;
        }
        if (pendingImport && storage?.getItem(pendingRecordImportKey) === pendingImport) storage.removeItem(pendingRecordImportKey);
        if (archiveTooLarge) onStatus('友人对战档案过大，已自动保存个人成绩、车库和皮肤库。');
        else if (retryStatusText && getStatusText() === retryStatusText) onStatus('桌面存档已保存。');
        retryStatusText = null;
      } else if (response.status === 412 || response.ok) {
        retry = !keepalive;
        if (retry && await readDesktopSave()) scheduleLocalSave();
      } else if (response.status === 409 || response.status === 413) {
        onStatus(response.error ?? '桌面存档写入失败。');
      } else {
        retry = response.status >= 500 || response.status === 408 || response.status === 429;
        if (!retry) onStatus('桌面存档写入失败。');
      }
    } catch (error) {
      if (error instanceof Error && error.message === '个人存档过大。') {
        onStatus(error.message);
      } else retry = true;
    } finally {
      saveSyncBusy = false;
      if (retry && !keepalive && saveHydrated) {
        if (getStatusText() !== retryStatusText) {
          onStatus(retrySaveMessage);
          retryStatusText = getStatusText();
        }
        if (saveSyncTimer === null) queueLocalSave(desktopSaveTiming.retryMs);
      }
    }
  }

  /** @param {number} [delay] */
  function scheduleLocalSave(delay = desktopSaveTiming.debounceMs) {
    if (saveRollbackFailed || !getInstallId() || !isOnlineAppMode()) return;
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
    const installId = getInstallId();
    if (!desktopHost || !installId) return false;
    const requestedTag = saveViewTag;
    const response = await desktopHost.readSave();
    if (!response.ok) {
      if (response.status === 409 && response.error) onStatus(response.error);
      return false;
    }
    const payload = response.data;
    if (payload?.instanceId !== installId || typeof payload.exists !== 'boolean') return false;
    if (saveRollbackFailed) return false;
    if (saveViewTag !== requestedTag) return true;
    if (payload.exists && payload.data) {
      const launcherPendingKeys = new Set(Array.isArray(payload.pendingKeys)
        ? payload.pendingKeys.filter((/** @type {unknown} */ key) => typeof key === 'string') : []);
      const restored = await applySaveSnapshot(payload.data, { preferIncoming: true, fromDisk: true, launcherPendingKeys, expectedViewTag: requestedTag });
      const warning = formatConflictWarning(restored?.challengeConflicts ?? []);
      if (warning) onStatus(warning);
    } else if (payload.exists) return false;
    if (saveRollbackFailed) return false;
    if (saveViewTag !== requestedTag) return true;
    saveViewTag = response.etag;
    observedPersonalSave = payload.data?.storage ?? {};
    saveHydrated = true;
    return true;
  }

  async function hydrateLocalSave() {
    if (!getInstallId() || !isOnlineAppMode()) return;
    try {
      observedPersonalSave = collectLocalStorageSave();
      if (await readDesktopSave()) scheduleLocalSave();
    } catch (error) {
      onStatus(error instanceof Error ? error.message : String(error));
    }
  }

  /** @param {string} rawText */
  async function importSaveText(rawText) {
    onStatus('正在导入存档…');
    try {
      if (saveEncoder.encode(rawText).length > MAX_SAVE_BYTES) throw new Error('存档文件过大。');
      const parsed = JSON.parse(rawText);
      const installId = getInstallId();
      const restored = await applySaveSnapshot(parsed, { preferIncoming: true, rememberImport: Boolean(installId) });
      const warning = formatConflictWarning(restored?.challengeConflicts ?? []);
      const report = (/** @type {string} */ status) => {
        onStatus(formatImportStatus(status, warning));
      };
      if (installId) {
        try { await saveLauncherProgress(); }
        catch {
          report(retryLauncherImportMessage);
          retryStatusText = getStatusText();
          queueLocalSave(desktopSaveTiming.retryMs);
          return;
        }
      }
      scheduleLocalSave();
      report(restoreVehiclePending
        ? '存档已导入。退出本场或重新发车后，配装生效。'
        : '存档已导入并生效。');
    } catch (error) {
      onStatus(error instanceof Error ? error.message : '存档导入失败。');
    }
  }

  /** @param {{ profileId?: string, key?: string, run?: any }} info */
  function recordWriteFailed({ profileId, key, run }) {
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
    onStatus(quotaFullMessage);
  }

  /** @param {{ profileId?: string, key?: string, compacted?: boolean }} info */
  function recordCommitted({ profileId, key, compacted }) {
    if (profileId && key) pendingUnsavedRecords.delete(physicalSaveKey(profileId, key));
    if (compacted) onStatus(quotaCompactedMessage);
  }

  function clearFriendArchiveCache() {
    friendArchiveCache = null;
  }

  return {
    subscribeSaveRestored,
    collectLocalStorageSave,
    collectFriendArchiveSave,
    buildSaveSnapshot,
    encodeSaveSnapshot,
    applySaveSnapshot,
    flushLocalSave,
    scheduleLocalSave,
    hydrateLocalSave,
    importSaveText,
    recordWriteFailed,
    recordCommitted,
    clearFriendArchiveCache,
    hasPendingVehicleRestore: () => restoreVehiclePending,
    clearPendingVehicleRestore: () => { restoreVehiclePending = false; },
    get hydrated() { return saveHydrated; },
    get rollbackFailed() { return saveRollbackFailed; },
    get viewTag() { return saveViewTag; },
  };
}
