// @ts-check
import { isSoftwareRenderer } from './performance-budget.mjs';

/** @param {boolean|string} valid @param {string} message */
function requireSample(valid, message) {
  if (!valid) throw Error(message);
}

// Median of interleaved runs. Floors in ms account for timer precision and scheduling.
// A/A on the control varied by 0.26 ms on CPU, 102 ms on travel and 1.12 ms on GPU.
// GPU clock changes on laptops warrant an absolute allowance on very fast GPUs.
const budgets = {
  meanMs: [.05, .15], p95: [.08, .5], p99: [.1, 1],
  low1Fps: [-.20, 0], callbackMs: [.15, .20], travelMs: [.18, 80],
  gpuMs: [.15, .60], triangles: [.08, 0], draws: [.08, 0],
};

/** @typedef {{version: string, renderer: string, course: string, canvas: number[], frameCount: number,
 * glError: number, gpuSamples: number, gpuMs: number|null, travelMs: number|null,
 * meanMs: number, p95: number, p99: number, low1Fps: number, callbackMs: number, triangles: number, draws: number}} Run */

/** @param {number[]} xs */
function median(xs) {
  requireSample(xs.length > 0 && xs.every(n => Number.isFinite(n) && n > 0), 'Invalid benchmark metric');
  xs.sort((a,b) => a-b);
  return (xs[(xs.length - 1) >> 1] + xs[xs.length >> 1]) / 2;
}

/** Compare only two builds sampled in one browser session.
 * @param {Run[]} runs @returns {{metric:string, before:number, after:number, limit:number, pass:boolean}[]}
 */
export function compareRides(runs) {
  const reference = runs.filter(r => r.version === 'before');
  const candidate = runs.filter(r => r.version === 'after');
  requireSample(reference.length >= 3 && reference.length === candidate.length && runs.length === reference.length * 2, 'Need equal groups of at least three runs');
  const first = reference[0];
  requireSample(first.renderer && !isSoftwareRenderer(first.renderer), 'Hardware WebGL required for relative acceptance');
  for (const row of runs) {
    requireSample(row.renderer === first.renderer && row.course === first.course &&
      row.canvas.length === 2 && row.canvas.every((v,i) => v === first.canvas[i]), 'Mismatched renderer, course or resolution');
    requireSample(row.frameCount === 360 && row.glError === 0, 'Incomplete ride or WebGL error');
    if (row.gpuMs != null) requireSample(row.gpuSamples >= row.frameCount * .9, 'Insufficient valid GPU timer queries');
  }
  const rows = [];
  for (const metric of /** @type {(keyof typeof budgets)[]} */ (Object.keys(budgets))) {
    if ((metric === 'gpuMs' || metric === 'travelMs') && runs.every(r => r[metric] == null)) continue;
    const before = median(reference.map(r => Number(r[metric])));
    const after = median(candidate.map(r => Number(r[metric])));
    const [fraction, floor] = budgets[metric];
    const limit = before + (fraction < 0 ? before * fraction : Math.max(before * fraction, floor));
    rows.push({ metric, before, after, limit, pass: fraction < 0 ? after >= limit : after <= limit });
  }
  return rows;
}
