// @ts-check
import { frameLimit, touchTiming as timing } from '../data/frame-timing.js';

/** Schedule only the 3D presentation. Keep servicing input and simulation on every rAF.
 * Timing uses milliseconds between submissions, never the time spent hidden or paused.
 * @param {boolean} touch */
export function createFramePacing(touch) {
  let mode = frameLimit('auto'), last = -1, due = 0, riding = false;
  let elapsed = 0, count = 0, slow = 0, stable = 0, retry = 0;
  let low = false, protectedView = false;
  function clearWindow() {
    elapsed = count = stable = slow = 0;
  }
  function reset() {
    clearWindow();
    last = -1;
    due = retry = 0;
    low = protectedView = false;
  }
  function target() {
    if (!touch || mode === 'unlimited') return 0;
    return mode === '30' || low ? timing.low : timing.high;
  }
  /** @param {number} gap */
  function observe(gap) {
    // A single compilation stall should not change the sustained rate.
    elapsed += Math.min(gap, 100);
    count++;
    if (elapsed < timing.windowMs) return;
    const mean = elapsed / count;
    const budget = target() === timing.low ? 1000 / timing.low : 0;
    const overloaded = mean > Math.max(timing.pressureMs, budget + 4);
    const smooth = mean <= Math.max(timing.recoverMs, budget + 2);
    slow = overloaded ? slow + elapsed : 0;
    stable = smooth ? stable + elapsed : 0;
    retry = Math.max(0, retry - elapsed);
    elapsed = count = 0;
    if (overloaded) protectedView = true;
    if (mode === 'auto' && !low && slow >= 3 * timing.windowMs && mean >= timing.fallbackMs) {
      low = true;
      clearWindow();
    } else if (low && !retry && stable >= timing.probeMs) {
      // Probe 60 first with effects still reduced. Back off after a failed probe.
      low = false;
      retry = timing.retryMs;
      clearWindow();
    } else if (!low && stable >= timing.stableMs) protectedView = false;
  }
  return {
    reset,
    get target() { return target(); },
    get limited() { return protectedView; },
    /** Return seconds since the last presentation, or -1 to skip this draw.
     * @param {number} now @param {unknown} limit @param {boolean} active @param {boolean} force */
    next(now, limit, active, force) {
      if (mode !== frameLimit(limit)) {
        mode = frameLimit(limit);
        reset();
      }
      if (riding !== active) {
        clearWindow();
        riding = active;
        last = -1;
      }
      const hz = target();
      if (hz && last >= 0 && !force && now + timing.slackMs < due) return -1;
      const gap = last < 0 ? 0 : now - last;
      if (touch && active && gap > 0) observe(gap);
      // Carry sub-frame error across e.g. 90 Hz displays. Never replay missed frames.
      const step = hz ? 1000 / hz : 0;
      due = (gap <= 0 || force || now - due >= step ? now : due) + step;
      last = now;
      return gap / 1000;
    },
  };
}
