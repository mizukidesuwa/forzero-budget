// @ts-check
export const interfaceScale = Object.freeze({ min: 50, max: 150, step: 5, normal: 100 });
export const soundVolumeRange = Object.freeze({ min: 0, max: 100, step: 1, defaultValue: 100 });
export const preferredAudioSampleRate = 48000;

/** @param {unknown} value @returns {number} */
export function knownSoundVolume(value) {
  const { min, max, defaultValue } = soundVolumeRange;
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : defaultValue;
}

export const desktopSaveTiming = Object.freeze({ debounceMs: 400, retryMs: 5000, timeoutMs: 8000, pendingConflictRetries: 3 });
export const mapWorkshopTiming = Object.freeze({ deleteConfirmMs: 5000, downloadRevokeMs: 1000 });

export const cameraViews = Object.freeze({
  third: { tag: '3P', label: '第三人称' },
  first: { tag: '1P', label: '第一人称' },
  second: { tag: '2P', label: '第二人称（前方回看）' },
});

/** @param {unknown} value @returns {keyof typeof cameraViews} */
export function knownCameraView(value) {
  return typeof value === 'string' && Object.hasOwn(cameraViews, value) ? /** @type {keyof typeof cameraViews} */ (value) : 'third';
}

export const alternateCamera = Object.freeze({
  // Lens height above the rider position in world meters.
  first: Object.freeze({
    eye: { bike: 1.78, ebike: 1.72, trail: 1.82, chair: 1.42 },
    forward: .18, look: 14, near: .20, fov: 1.02, portraitFov: 1.15,
    // Aim at the road, in radians. Keep the horizon level through turns.
    gazeDown: 6 * Math.PI / 180, slopeWeight: .82, maxSlope: 13 * Math.PI / 180,
    leadSeconds: .11, maxLead: 5 * Math.PI / 180, leadSpeed: 7,
    tuckDrop: .12, standRise: .05, response: 10,
  }),
  second: { forward: 6, side: .7, height: 2.65, lookHeight: 1.30 },
  third: Object.freeze({
    distance: 6.3, portraitDistance: 6.7, height: 3.05, shoulder: .94,
    lookAhead: 5.0, lookHeight: 1.82,
    apexOffset: .85,
    apexSteeringWeight: .36,
    apexSpeed: 9,
    maxRoll: .75 * Math.PI / 180,
    maxElasticOffset: .30,
    elasticAcceleration: 5,
    motionResponse: 5.5,
  }),
  terrainClearance: .12,
});

/** @type {Readonly<Record<string, number>>} */
const previousTouchSizes = { compact: 80, standard: 100, large: 110 };

/** @template T @param {unknown} value @param {T} fallback @returns {number | T} */
function normaliseScale(value, fallback) {
  if (typeof value === 'string' && /^\d+$/.test(value)) value = Number(value);
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const { min, max, step } = interfaceScale;
  return Math.max(min, Math.min(max, Math.round(value / step) * step));
}

/** @param {unknown} value @returns {number | 'auto'} */
export function knownHudScale(value) {
  return normaliseScale(value, 'auto');
}

/** @param {unknown} value @returns {number} */
export function knownTouchSize(value) {
  const legacy = typeof value === 'string' && Object.hasOwn(previousTouchSizes, value);
  return normaliseScale(legacy ? previousTouchSizes[value] : value, interfaceScale.normal);
}
