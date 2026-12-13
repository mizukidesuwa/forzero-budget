// @ts-check
import { frameTiming } from '../data/frame-timing.js';

/** Frame gaps belong to the preceding callback. Keep totals and one worst frame,
 * without retaining per-frame samples, scene references or player data.
 * @typedef {{frames:number, durationMs:number, slow:number, severe:number, longestRun:number,
 *   worstMs:number, callbackMs:number, simulationMs:number, sceneMs:number,
 *   resized:boolean, width:number, height:number, reducedFrames:number}} FrameReport
 */
/** @returns {FrameReport} */
function emptyReport() {
  return { frames:0, durationMs:0, slow:0, severe:0, longestRun:0, worstMs:0,
    callbackMs:0, simulationMs:0, sceneMs:0, resized:false, width:0, height:0, reducedFrames:0 };
}

/** Aggregate consecutive visible riding frames on the same map using unscaled rAF time. */
export function createFrameDiagnostics() {
  let report = emptyReport();
  let previous = -1, run = 0;
  let work = 0, simulation = 0, scene = 0, resized = false, width = 0, height = 0, reduced = false;
  function suspend() {
    previous = -1;
    run = 0;
  }
  function reset() {
    suspend();
    report = emptyReport();
  }
  /** @param {number} now @param {number} callbackMs @param {number} simulationMs
   * @param {number} sceneMs @param {number} w @param {number} h */
  function record(now, callbackMs, simulationMs, sceneMs, w, h, reducedView = false) {
    const gap = now - previous;
    if (previous >= 0 && gap > 0) {
      report.frames++;
      if (reduced) report.reducedFrames++;
      report.durationMs += gap;
      if (gap >= frameTiming.slowMs) {
        report.slow++;
        if (gap >= frameTiming.severeMs) report.severe++;
        report.longestRun = Math.max(report.longestRun, ++run);
      } else run = 0;
      if (gap > report.worstMs) {
        report.worstMs = gap;
        report.callbackMs = work;
        report.simulationMs = simulation;
        report.sceneMs = scene;
        report.resized = resized;
        report.width = width;
        report.height = height;
      }
    }
    resized = previous >= 0 && (w !== width || h !== height);
    reduced = reducedView;
    previous = now;
    work = callbackMs;
    simulation = simulationMs;
    scene = sceneMs;
    width = w;
    height = h;
  }
  return { record, suspend, reset, snapshot: () => ({ ...report }) };
}
