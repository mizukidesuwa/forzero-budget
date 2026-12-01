// @ts-check
import { readReplayRecord } from './replay-record.js';

/** @typedef {import('./replay-record.js').ReplayRecord} ReplayRecord */
/** @typedef {import('./replay-record.js').ReplayTrack} ReplayTrack */
/** @typedef {import('./replay-record.js').ReplaySample} ReplaySample */
/** @typedef {import('./replay-record.js').ReplayMarker} ReplayMarker */

/** @param {ReplayTrack} track @param {number} tMs @returns {ReplaySample | null} */
function positionAt({ samples, gaps }, tMs) {
  if (tMs < samples[0].tMs || tMs > samples[samples.length - 1].tMs ||
      gaps.some(gap => tMs > gap.startMs && tMs < gap.endMs)) return null;
  let low = 0;
  let high = samples.length - 1;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (samples[mid].tMs < tMs) low = mid + 1;
    else high = mid;
  }
  const after = samples[low];
  if (after.tMs === tMs) return after;
  const before = samples[low - 1];
  if (gaps.some(gap => gap.startMs < after.tMs && gap.endMs > before.tMs)) return null;
  const fraction = (tMs - before.tMs) / (after.tMs - before.tMs);
  return Object.freeze({
    tMs,
    x: before.x * (1 - fraction) + after.x * fraction,
    y: before.y * (1 - fraction) + after.y * fraction,
    z: before.z * (1 - fraction) + after.z * fraction,
  });
}

/**
 * @template MapView
 * @param {unknown} input
 * @param {(mapId: string, mapRevision: string) => MapView | null} resolveMap
 * @param {Readonly<Record<string, (marker: ReplayMarker, record: ReplayRecord) => string>>} [presenters]
 */
export function open(input, resolveMap, presenters = {}) {
  const record = readReplayRecord(input);
  /** @type {Map<string, MapView | null>} */
  const views = new Map();
  const segments = Object.freeze(record.segments.map(segment => {
    const key = JSON.stringify([segment.mapId, segment.mapRevision]);
    if (!views.has(key)) views.set(key, resolveMap(segment.mapId, segment.mapRevision));
    const map = views.get(key) ?? null;
    return Object.freeze({
      segment, map,
      requiredMap: map ? null : Object.freeze({ mapId: segment.mapId, mapRevision: segment.mapRevision }),
    });
  }));
  const durationMs = record.segments[record.segments.length - 1]?.endMs ?? 0;

  /** @param {number} tMs */
  function seek(tMs) {
    if (!Number.isFinite(tMs) || tMs < 0 || tMs > durationMs) return null;
    const view = segments.find(({ segment }, index) => tMs >= segment.startMs && tMs <= segment.endMs &&
      tMs !== segments[index + 1]?.segment.startMs);
    if (!view) return { tMs, view: null, positions: [], markers: [], overlayAllowed: false };
    const { segment, map } = view;
    const positions = segment.tracks.filter(track => track.timeBasis === 'match').map(track => ({
      participantId: track.participantId,
      sample: map ? positionAt(track, tMs) : null,
    }));
    const markers = segment.markers.filter(marker => marker.tMs <= tMs).map(marker => ({
      ...marker,
      detail: Object.hasOwn(presenters, marker.type) ? presenters[marker.type](marker, record) : marker.label,
    }));
    return { tMs, view, positions, markers, overlayAllowed: Boolean(map && positions.length > 1 && !segment.overlayIssue) };
  }

  /** @param {string} segmentId @param {string} participantId @param {number} localMs */
  function seekLocal(segmentId, participantId, localMs) {
    if (!Number.isFinite(localMs) || localMs < 0) return null;
    const view = segments.find(({ segment }) => segment.segmentId === segmentId);
    const track = view?.segment.tracks.find(track => track.participantId === participantId && track.timeBasis === 'local');
    if (!view || !track) return null;
    return {
      view, participantId, localMs,
      sample: view.map ? positionAt(track, localMs) : null,
      timing: track.timing,
    };
  }

  return Object.freeze({ record, segments, durationMs, seek, seekLocal });
}
