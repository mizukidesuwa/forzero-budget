// @ts-check

/** Only stage the same travel request once. Defer drawing while the old
 * targets are gone and through the callback that uploads the new map.
 * @param {ReturnType<typeof import('../runtime/ride-journal.js').createRideJournal>|null} journal
 * @param {()=>void} release */
export function createTravelFrames(journal, release) {
  /** @type {{destination:string}|null} */
  let staged = null;
  let first = '';
  return {
    /** @param {{destination:string}|null} trip @param {number} now */
    defer(trip,now) {
      if (!trip) staged = null;
      if (!journal || !trip || staged === trip) return false;
      staged = trip;
      first = '';
      journal.record(now, 'travel');
      journal.travel(performance.now(),trip.destination,'prepare');
      release();
      return true;
    },
    reset() { staged = null; },
    /** @param {string} map */
    uploaded(map) {
      staged = null;
      first = map;
      journal?.travel(performance.now(),map,'uploaded');
    },
    beforeDraw() {
      if (first) journal?.travel(performance.now(),first,'first-draw');
    },
    submitted() {
      if (!first) return;
      journal?.record(performance.now(),'submitted');
      first = '';
    },
  };
}

/** Own the sole scheduled frame. Context recovery may arrive before pageshow
 * or while hidden. Rebuild only when both the context and page are usable.
 * @param {HTMLCanvasElement} canvas
 * @param {{touch:boolean, frame:(now:number)=>void, suspend:()=>void, resume:()=>void,
 *   lost:()=>void, initialize:(restoring:boolean)=>void, failed:(error:unknown)=>void}} hooks */
export function startRenderLoop(canvas, hooks) {
  let scheduled = 0, hidden = document.hidden, away = false, lost = false;
  let initialized = false, rebuild = false, stopped = false;
  const active = () => !hidden && !away && !lost && !stopped;
  function cancel() {
    if (scheduled) cancelAnimationFrame(scheduled);
    scheduled = 0;
  }
  function schedule() {
    if (active() && !scheduled) scheduled = requestAnimationFrame(tick);
  }
  /** @param {number} now */
  function tick(now) {
    scheduled = 0;
    // A desktop profile can reload in a background tab and still needs its
    // save/garage bridge ready. Defer rendering and all touch GPU startup.
    if (!active() && (initialized || rebuild || hooks.touch)) return;
    try {
      if (!initialized || rebuild) {
        hooks.initialize(rebuild);
        initialized = true;
        rebuild = false;
        now = performance.now();
      }
      if (active()) hooks.frame(now);
    } catch (error) {
      // A GL call can fail before the browser dispatches the loss event.
      if (canvas.getContext('webgl2')?.isContextLost()) return;
      stopped = true;
      hooks.failed(error);
      return;
    }
    schedule();
  }
  /** @param {boolean} wasActive */
  function transition(wasActive) {
    if (active() === wasActive) return;
    if (active()) {
      hooks.resume();
      schedule();
    } else {
      cancel();
      if (initialized && !lost) hooks.suspend();
    }
  }
  document.addEventListener('visibilitychange', () => {
    const wasActive = active();
    hidden = document.hidden;
    transition(wasActive);
  });
  window.addEventListener('pagehide', () => {
    const wasActive = active();
    away = true;
    transition(wasActive);
  });
  window.addEventListener('pageshow', () => {
    const wasActive = active();
    away = false;
    hidden = document.hidden;
    transition(wasActive);
  });
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    lost = rebuild = true;
    cancel();
    hooks.lost();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    if (!lost) return;
    lost = stopped = false;
    transition(false);
  });
  tick(performance.now());
}
