// @ts-check
import { distantDetail, visibilityBlockSize } from '../data/map-assets.js';

/** @typedef {{low: number[], high: number[]}} Bounds */
/** @typedef {[{bounds: Bounds, distantEntry?: Entry}, ...unknown[]]} Entry */

/** @param {number[]} plane @param {number[]} low @param {number[]} high */
function outsidePlane(plane, low, high) {
  const x = plane[0], y = plane[1], z = plane[2];
  return x * (x >= 0 ? high[0] : low[0]) + y * (y >= 0 ? high[1] : low[1]) +
    z * (z >= 0 ? high[2] : low[2]) + plane[3] < -.001;
}

/** @param {number[][]} planes @param {Bounds} bounds @param {number} count @returns {boolean} */
export function seesBounds(planes, { low, high }, count = planes.length) {
  for (let i = 0; i < count; i++) if (outsidePlane(planes[i], low, high)) return false;
  return true;
}

/** @param {Entry} entry @param {number[] | null} eye */
function selectLevel(entry, eye) {
  const { bounds, distantEntry } = entry[0];
  if (eye && distantEntry) {
    const dx = Math.max(0, bounds.low[0] - eye[0], eye[0] - bounds.high[0]);
    const dz = Math.max(0, bounds.low[2] - eye[2], eye[2] - bounds.high[2]);
    if (dx * dx + dz * dz > distantDetail.distance ** 2) return distantEntry;
  }
  return entry;
}

/** Linear query for one-off or mutable lists.
 * @param {Entry[]} entries @param {number[][]} planes @param {number[] | null} eye @returns {Entry[]}
 */
export function visibleStatic(entries, planes, eye = null) {
  const result = [];
  for (const entry of entries) {
    if (seesBounds(planes, entry[0].bounds)) result.push(selectLevel(entry, eye));
  }
  return result;
}

/** Bound consecutive draw ranges together so queries preserve EBO order and decal layering.
 * @param {Entry[]} entries @returns {Bounds[]}
 */
function buildBlocks(entries) {
  const blocks = [];
  for (let start = 0; start < entries.length; start += visibilityBlockSize) {
    const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
    const end = Math.min(entries.length, start + visibilityBlockSize);
    for (let i = start; i < end; i++) {
      const bounds = entries[i][0].bounds;
      for (let axis = 0; axis < 3; axis++) {
        low[axis] = Math.min(low[axis], bounds.low[axis]);
        high[axis] = Math.max(high[axis], bounds.high[axis]);
      }
    }
    blocks.push({ low, high });
  }
  return blocks;
}

/** Return the planes that cut a block. A plane rejecting the whole block ends the query.
 * @param {number[][]} planes @param {Bounds} bounds @param {number[][]} partial
 */
function intersectBlock(planes, {low, high}, partial) {
  let count = 0;
  for (const plane of planes) {
    if (outsidePlane(plane, low, high)) return -1;
    if (outsidePlane(plane, high, low)) partial[count++] = plane;
  }
  return count;
}

/** A renderer owns this cache. Scene and course uploads supply immutable lists of world-space bounds.
 * Switching a scene or route supplies new lists; unused keys can be collected with their meshes.
 * @returns {typeof visibleStatic}
 */
export function createStaticCuller() {
  /** @type {WeakMap<Entry[], Bounds[]>} */
  const cache = new WeakMap();
  /** @type {number[][]} */
  const partial = [];
  return (entries, planes, eye = null) => {
    if (entries.length <= visibilityBlockSize) return visibleStatic(entries, planes, eye);
    let blocks = cache.get(entries);
    if (!blocks) {
      blocks = buildBlocks(entries);
      cache.set(entries, blocks);
    }
    const result = [];
    for (let b = 0; b < blocks.length; b++) {
      const count = intersectBlock(planes, blocks[b], partial);
      if (count < 0) continue;
      const start = b * visibilityBlockSize, end = Math.min(start + visibilityBlockSize, entries.length);
      for (let i = start; i < end; i++) {
        const entry = entries[i];
        if (!count || seesBounds(partial, entry[0].bounds, count)) result.push(selectLevel(entry, eye));
      }
    }
    return result;
  };
}
