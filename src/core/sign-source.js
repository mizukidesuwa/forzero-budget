// @ts-check

/** @typedef {(ctx: CanvasRenderingContext2D, width: number, height: number) => void} SignPainter */
/** @typedef {Readonly<{width: number, height: number, paint: SignPainter}>} SignSource */

/** Keep one identity per label, with no backing store until its first upload.
 * @param {number} width @param {number} height @param {SignPainter} paint
 * @returns {SignSource} */
export function signSource(width, height, paint) {
  return Object.freeze({ width, height, paint });
}

/** The scratch pixels are valid only until the next synchronous texture upload.
 * @param {number} maxWidth
 * @param {() => HTMLCanvasElement} [createCanvas] */
export function createSignRasterizer(maxWidth, createCanvas = () => document.createElement('canvas')) {
  /** @type {HTMLCanvasElement | undefined} */
  let scratch;
  /** @param {SignSource | HTMLCanvasElement} source @returns {HTMLCanvasElement} */
  return function rasterize(source) {
    if (!('paint' in source)) return source;
    const { width, height, paint } = source;
    const canvas = scratch ??= createCanvas();
    const w = Math.min(width, maxWidth);
    const h = Math.max(1, Math.round(height * w / width));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Cannot draw map labels');
    ctx.save();
    try {
      ctx.clearRect(0, 0, w, h);
      ctx.beginPath();
      ctx.scale(w / width, h / height);
      paint(ctx, width, height);
    } finally {
      ctx.restore();
    }
    return canvas;
  };
}
