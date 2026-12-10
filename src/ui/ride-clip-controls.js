// @ts-check
import { createRideClip } from '../replay/ride-clip.js';
import { roadsideReplay } from '../data/ride-presentation.js';

/** @param {{stage: HTMLElement, allowed: () => boolean, closeMenus: () => void, clearInput: () => void}} context */
export function createRideClipControls({ stage, allowed, closeMenus, clearInput }) {
  const clip = createRideClip();
  const buttons = stage.querySelectorAll('button[data-ride-clip]');
  const exit = /** @type {HTMLButtonElement} */ (stage.querySelector('#exitRideClip'));
  let playing = false, elapsed = 0, shown = false, shot = -1;
  /** @type {ReturnType<typeof clip.sample>} */
  let anchor = null;
  /** @type {HTMLElement | null} */
  let opener = null;
  function sync() {
    const enabled = clip.available && allowed();
    if (playing && !enabled) stop();
    if (enabled === shown) return;
    shown = enabled;
    for (const button of buttons) if (button instanceof HTMLButtonElement) button.disabled = !enabled;
  }
  function stop() {
    if (!playing) return;
    playing = false;
    stage.classList.remove('show-ride-clip');
    exit.hidden = true;
    clearInput();
    (opener?.offsetWidth ? opener : stage).focus({ preventScroll: true });
  }
  for (const button of buttons) button.addEventListener('click', () => {
    if (!clip.available || !allowed()) return;
    opener = /** @type {HTMLElement} */ (button);
    closeMenus();
    clearInput();
    elapsed = 0; shot = -1;
    playing = true;
    stage.classList.add('show-ride-clip');
    exit.hidden = false;
    exit.focus({ preventScroll: true });
  });
  exit.addEventListener('click', stop);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  return {
    clip, sync, stop,
    get playing() { return playing; },
    reset() { stop(); clip.clear(); sync(); },
    /** @param {number} dt */
    next(dt) {
      if (!playing) return null;
      if (!allowed() || elapsed > clip.duration()) { stop(); return null; }
      const shots = Math.max(1, Math.round(clip.duration() / roadsideReplay.shotSeconds));
      const length = clip.duration() / shots;
      const index = Math.min(shots - 1, Math.floor(elapsed / length));
      if (shot !== index) {
        shot = index;
        anchor = clip.sample((index + .55) * length);
      }
      const sample = clip.sample(elapsed);
      elapsed += dt;
      return sample && anchor ? { sample, anchor, side: index % 2 ? -1 : 1 } : null;
    },
  };
}
