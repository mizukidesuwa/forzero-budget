// @ts-check

/**
 * Geometry used for timing and replay identity. Distances and coordinates are in meters.
 * @typedef {{ length: number, path: { rows: readonly {p: readonly number[]}[] },
 * gates: readonly {distance: number, p: readonly number[], f: readonly number[], rise: number, half: number, minCross?: number, maxCross?: number}[] }} CourseLayout
 */

/** @param {CourseLayout} event @returns {string} */
export function courseLayoutFingerprint(event) {
  let hash = 2166136261;
  const addNumber = (/** @type {number} */ value) => { hash = Math.imul(hash ^ Math.round(value * 100), 16777619); };
  addNumber(event.length);
  addNumber(event.path.rows.length);
  for (const { p: [x, , z] } of event.path.rows) { addNumber(x); addNumber(z); }
  for (const gate of event.gates) {
    for (const field of [gate.distance, gate.p[0], gate.p[2], gate.f[0], gate.f[2], gate.rise,
      gate.minCross ?? -gate.half, gate.maxCross ?? gate.half]) addNumber(field);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
