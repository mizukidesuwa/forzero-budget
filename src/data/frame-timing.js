// @ts-check

/** Wall-clock seconds for stepping and pause detection. HUD deadlines use rAF milliseconds. */
export const frameTiming = Object.freeze({
  maxFreeStep: .16,
  pauseAfter: 1,
  hudMs: 30,
  mapMs: 30,
  minimapMs: 48,
  slowMs: 100,
  severeMs: 250,
});
