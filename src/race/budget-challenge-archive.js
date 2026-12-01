// @ts-check
import { BudgetChallengeError, readBudgetChallenge, readChallengeResult } from './budget-challenge.js';

/** @typedef {import('./budget-challenge.js').BudgetChallenge} BudgetChallenge */
/** @typedef {import('./budget-challenge.js').ChallengeDependencies} ChallengeDependencies */
/** @typedef {import('./budget-challenge.js').ChallengeResult} ChallengeResult */
/** @typedef {{ challenge: BudgetChallenge, results: ChallengeResult[] }} ChallengeEntry */
/** @typedef {{ format: 'BudgetChallengeArchive', schemaVersion: 1, entries: ChallengeEntry[] }} ChallengeArchive */

export const BUDGET_CHALLENGE_KEY = 'szu-litchi-budget-challenges-v1';

/** @returns {ChallengeArchive} */
function emptyArchive() {
  return { format: 'BudgetChallengeArchive', schemaVersion: 1, entries: [] };
}

/**
 * Read the archive envelope even when a referenced map or rule revision is no
 * longer installed. Each entry is verified separately before it can rank.
 * @param {string | null} raw
 * @returns {ChallengeArchive}
 */
export function readChallengeArchive(raw) {
  if (raw === null) return emptyArchive();
  /** @type {ChallengeArchive} */
  const data = JSON.parse(raw);
  if (data?.format !== 'BudgetChallengeArchive' || data.schemaVersion !== 1 || !Array.isArray(data.entries) ||
      data.entries.some(entry => entry?.challenge?.format !== 'BudgetChallenge' ||
        entry.challenge.schemaVersion !== 1 || typeof entry.challenge.challengeId !== 'string' ||
        !Array.isArray(entry.results) || entry.results.some(result =>
          result?.format !== 'ChallengeResult' || result.schemaVersion !== 1 ||
          result.snapshot?.challengeId !== entry.challenge.challengeId || typeof result.snapshot.participantId !== 'string' ||
          typeof result.snapshot.attemptId !== 'string' || typeof result.timeMs !== 'number' ||
          !Number.isFinite(result.timeMs) || result.timeMs <= 0 ||
          !Array.isArray(result.splitsMs) || !result.splitsMs.every(Number.isFinite)))) {
    throw new BudgetChallengeError('archive', '挑战档案版本或记录格式无效');
  }
  return data;
}

/** @param {unknown} value @returns {unknown} */
function canonicalJson(value) {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (value && typeof value === 'object') return Object.fromEntries(
    Object.keys(value).sort().map(key => [key, canonicalJson(/** @type {Record<string, unknown>} */ (value)[key])]),
  );
  return value;
}

/** @param {unknown} a @param {unknown} b */
const sameContent = (a, b) => JSON.stringify(canonicalJson(a)) === JSON.stringify(canonicalJson(b));

/** @param {ChallengeResult} result */
const resultIdentity = ({ snapshot }) => JSON.stringify([snapshot.challengeId, snapshot.participantId, snapshot.attemptId]);

/**
 * Merge two persisted archives without replacing an already accepted attempt.
 * All snapshots stay in their original challenge, even if it cannot currently
 * be played on this installation.
 * @param {string | null} current
 * @param {string} incoming
 * @returns {{ raw: string, conflicts: string[] }}
 */
export function mergeChallengeArchives(current, incoming) {
  const merged = emptyArchive();
  /** @type {Map<string, {challenge: BudgetChallenge, results: Map<string, ChallengeResult>}>} */
  const entries = new Map();
  const conflicts = [];
  for (const archive of [readChallengeArchive(current), readChallengeArchive(incoming)]) {
    for (const entry of archive.entries) {
      const { challenge, results } = entry;
      const { challengeId } = challenge;
      let target = entries.get(challengeId);
      if (!target) {
        target = { challenge, results: new Map() };
        entries.set(challengeId, target);
      }
      if (!sameContent(target.challenge, challenge)) {
        conflicts.push(challengeId);
        continue;
      }
      for (const result of results) {
        const identity = resultIdentity(result);
        const existing = target.results.get(identity);
        if (!existing) target.results.set(identity, result);
        else if (!sameContent(existing, result)) conflicts.push(result.snapshot.attemptId);
      }
    }
  }
  for (const { challenge, results } of entries.values()) {
    merged.entries.push({ challenge, results: [...results.values()] });
  }
  return { raw: JSON.stringify(merged), conflicts };
}

/**
 * Reports unverified rows alongside ranked results. Equal raw elapsed times
 * share a place, with the next place based on the number of preceding results.
 * @param {ChallengeEntry} entry
 * @param {ChallengeDependencies} dependencies
 */
export function reviewChallengeEntry(entry, dependencies) {
  const { challenge, results } = entry;
  try {
    const verified = readBudgetChallenge(challenge, dependencies);
    /** @type {ReturnType<typeof readChallengeResult>[]} */
    const ranked = [];
    const unverified = [];
    const seen = new Set();
    for (const result of results) {
      const identity = resultIdentity(result);
      if (seen.has(identity)) continue;
      seen.add(identity);
      try { ranked.push(readChallengeResult(verified, result)); }
      catch (error) { unverified.push({ result, reason: error instanceof Error ? error.message : String(error) }); }
    }
    ranked.sort((a, b) => a.result.timeMs - b.result.timeMs);
    let place = 0;
    return {
      verified,
      ranked: ranked.map((row, index) => {
        if (index === 0 || ranked[index - 1].result.timeMs !== row.result.timeMs) place = index + 1;
        return { ...row, place };
      }),
      unverified,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { verified: null, reason, ranked: [], unverified: results.map(result => ({ result, reason })) };
  }
}
