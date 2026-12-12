// @ts-check

export const nearShadowResolution = Object.freeze({
  economy: 384, compact: 640, full: 1024, clear: 1792, enterCompact: 480, leaveCompact: 540,
});

export const graphicsPresets = Object.freeze({
  economy: Object.freeze({ effects: 'off', propDistance: 64, propFade: [46, 62], propShadowDistance: 24, propDensity: .5,
    farShadow: 896, mirrorScale: .33, mirrorEdge: 384, mirrorHz: 20 }),
  standard: Object.freeze({ effects: 'auto', propDistance: 95, propFade: [64, 84], propShadowDistance: 34, propDensity: 1,
    farShadow: 1536, mirrorScale: .44, mirrorEdge: 640, mirrorHz: 30 }),
  clear: Object.freeze({ effects: 'full', propDistance: 134, propFade: [96, 128], propShadowDistance: 44, propDensity: 1,
    farShadow: 2048, mirrorScale: .625, mirrorEdge: 960, mirrorHz: 60 }),
});

/** @param {unknown} value @returns {keyof typeof graphicsPresets} */
export function knownGraphicsQuality(value) {
  return value === 'economy' || value === 'clear' ? value : 'standard';
}

/** @param {{ resolution?: unknown, fixedShortEdge?: unknown, aa?: unknown, graphicsQuality?: unknown }} [saved] */
export function displayPreferences(saved = {}) {
  const { resolution, fixedShortEdge, aa, graphicsQuality } = saved;
  return {
    resolution: knownResolution(resolution),
    fixedShortEdge: knownShortEdge(fixedShortEdge),
    aa: aa === 'off' || aa === 'fxaa' || aa === 'msaa' ? aa : 'auto',
    graphicsQuality: knownGraphicsQuality(graphicsQuality),
  };
}

export const terrainFieldLayout = Object.freeze({ size: 512, metersPerTexel: 0.5 });

export const fixedShortEdges = Object.freeze([540, 720, 900, 1080, 1440]);
export const defaultShortEdge = 1080;

/** @param {unknown} value */
export function knownShortEdge(value) {
  return typeof value === 'number' && fixedShortEdges.includes(value) ? value : defaultShortEdge;
}

/** @param {unknown} value */
export function knownResolution(value) {
  return value === 'native' || value === 'fixed' || value === 'sharp' || value === 'fast' ? value : 'auto';
}

/** @param {string} mode @param {number} shortEdge @param {number} width @param {number} height
 * @param {number} pixelRatio @param {number} adaptive */
export function requestedRenderScale(mode, shortEdge, width, height, pixelRatio, adaptive) {
  if (width <= 0 || height <= 0) return 1;
  if (mode === 'native') return pixelRatio;
  if (mode === 'fixed') return shortEdge / Math.min(width, height);
  // Keep the 3.1.7 adaptive, performance and supersampling budgets for existing profiles.
  const factor = mode === 'sharp' ? 1.25 : mode === 'fast' ? .75 : adaptive;
  const budget = mode === 'sharp' ? 2580000 : mode === 'fast' ? 930000 : 1680000;
  return Math.min(Math.min(pixelRatio, 1.60) * factor, Math.sqrt(budget / (width * height)));
}

/** Track riding frames only. The frame after travel or a modal closes can include its blocking work. */
export function createAdaptiveQuality() {
  const levels = ['fxaa', 'msaa2', 'msaa'];
  let level = levels.length - 1, scale = 1;
  let elapsed = 0, frames = 0, stable = 0, skipNext = false;
  return {
    get scale() { return scale; },
    get aa() { return levels[level]; },
    /** @param {number} dt @param {boolean} suspended @param {string} aa @param {string} resolution */
    sample(dt, suspended, aa, resolution) {
      if (suspended || skipNext || dt === 0) {
        elapsed = frames = stable = 0;
        skipNext = suspended;
        return;
      }
      if (dt < .004) return;
      frames++;
      elapsed += dt;
      if (elapsed < .55) return;
      const interval = elapsed / frames;
      if (interval > .021) {
        stable = 0;
        if (aa === 'auto' && level > 0) level--;
        else if (resolution === 'auto') scale = Math.max(.64, scale - .09);
      } else if (interval < .0178) {
        stable += elapsed;
        if (stable >= 6) {
          if (resolution === 'auto' && scale < 1) scale = Math.min(1, scale + .06);
          else if (aa === 'auto' && level < levels.length - 1) level++;
          stable = 0;
        }
      } else stable = 0;
      elapsed = frames = 0;
    },
  };
}
