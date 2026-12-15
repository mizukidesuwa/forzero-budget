// @ts-check
import { sizeCanvas } from '../core/canvas-size.js';
import { viewportSettleMs } from '../data/display-resolution.js';

/** Wait for a second matching touch layout, bounding the delay during
 * continuous resizing. Initial layout and explicit quality changes are immediate.
 * @param {HTMLCanvasElement} canvas @param {boolean} touch */
export function createViewport(canvas, touch) {
  let width = 0, height = 0, pendingWidth = 0, pendingHeight = 0, since = -1;
  return {
    /** @param {number} w @param {number} h @param {number} scale
     * @param {number} now @param {() => void} release */
    fit(w, h, scale, now, release) {
      if (!w || !h) return;
      if (touch && width && (w !== width || h !== height)) {
        if (since < 0) since = now;
        if ((pendingWidth !== w || pendingHeight !== h) && now - since < viewportSettleMs) {
          pendingWidth = w;
          pendingHeight = h;
          return;
        }
      }
      since = -1;
      pendingWidth = pendingHeight = 0;
      width = w;
      height = h;
      const rw = Math.max(1, Math.round(w * scale)), rh = Math.max(1, Math.round(h * scale));
      if (canvas.width === rw && canvas.height === rh) return;
      if (touch) release();
      sizeCanvas(canvas, rw, rh);
    },
    suspend() {
      width = height = pendingWidth = pendingHeight = 0;
      since = -1;
      if (touch) sizeCanvas(canvas, 1, 1);
    },
  };
}
