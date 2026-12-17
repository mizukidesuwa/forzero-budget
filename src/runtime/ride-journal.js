// @ts-check
import { touchTiming } from '../data/frame-timing.js';

// Outside the save engine's namespace. No position, player name or input history.
export const rideJournalKey = 'forzero-ride-diagnostics-6';
export const previousRideKey = rideJournalKey + '-previous';
const maxLines = 8;

/** @typedef {ReturnType<typeof import('./frame-diagnostics.js').createFrameDiagnostics>} Monitor
 * @typedef {{map:string, phase:string, resolution:string, display:string, limited:boolean, target:number}} State */

/** Retain one small, printable tail across reloads, including abrupt exits with no pagehide.
 * @param {Pick<Storage,'getItem'|'setItem'>|null} storage
 * @param {Monitor} monitor @param {()=>State} state */
export function createRideJournal(storage, monitor, state) {
  let previous = '';
  try {
    previous = storage?.getItem(rideJournalKey)?.slice(0, 2048) ?? '';
    // A browser may immediately restart the game. Keep that first new sample
    // from destroying the record the tester needs on the lightweight page.
    if (previous) storage?.setItem(previousRideKey, previous);
  } catch { storage = null; }
  /** @type {string[]} */
  const lines = [];
  let last = -Infinity, frames = 0, duration = 0, map = '';
  /** @param {string} line */
  function append(line) {
    lines.push(line);
    if (lines.length > maxLines) lines.shift();
    try { storage?.setItem(rideJournalKey, lines.join('\n')); } catch { storage = null; }
  }
  /** @param {number} now @param {string} event */
  function record(now, event) {
    if (!storage) return;
    const s = state(), report = monitor.snapshot();
    if (map !== s.map || report.frames < frames || report.durationMs < duration) {
      frames = duration = 0;
      map = s.map;
    }
    const fps = report.durationMs > duration ?
      (1000 * (report.frames - frames) / (report.durationMs - duration)).toFixed(1) : '–';
    frames = report.frames;
    duration = report.durationMs;
    last = now;
    append([
      Math.floor(now / 1000) + 's', event, map.slice(0,40), s.phase, s.resolution, s.display.slice(0,64),
      fps + '/' + (s.target || '∞') + ' FPS', 'max ' + Math.round(report.worstMs) + 'ms',
      s.limited ? '↓' : '',
    ].join(' ').trim());
  }
  return {
    previous, record,
    /** Write synchronously before costly work. A browser process may exit
     * without a final callback. Avoid reporting the previous map's dimensions.
     * @param {number} now @param {string} destination @param {string} phase */
    travel(now, destination, phase) {
      if (!storage) return;
      const marker = ' → ' + destination.slice(0,40) + ' ';
      // One replaceable checkpoint per trip leaves the pre-travel FPS and
      // any preceding pause in the same eight-line record.
      if (phase !== 'prepare' && lines.at(-1)?.includes(marker)) lines.pop();
      append((now/1000).toFixed(2) + 's' + marker + phase);
    },
    /** @param {number} now */
    sample(now) {
      if (now - last < touchTiming.reportMs) return false;
      last = now;
      record(now, 'ride');
      return true;
    },
  };
}
