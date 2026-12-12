// @ts-check
import { UP, WATER_Y, rgb } from '../../core/math.js';

/**
 * Even-odd fill for a closed, possibly folded shoreline. Split where two
 * banks exchange order, so each wet interval is a trapezoid. Bank depth
 * can fade at an open channel. The supplied ring repeats the first point.
 * @param {{bank:number[][], shallows:number, deepUv:number, foamUv:number}} spec
 * @param {{water:Pick<import('../../core/shape.js').Shape,'vertex'|'indices'>,
 *   opening:(x:number,z:number)=>number}} sinks
 */
export function emitWaterBasin({ bank, shallows, deepUv, foamUv }, { water, opening }) {
  const levels = new Set(bank.slice(0, -1).map(p => p[1]));
  const edges = [];
  for (let i = 1; i < bank.length; i++) {
    const [x,z] = bank[i-1], [u,v] = bank[i === bank.length - 1 ? 0 : i];
    if (z === v) continue;
    const slope = (u-x) / (v-z), min = Math.min(z,v), max = Math.max(z,v);
    /** @param {number} y */
    const at = y => x + slope * (y-z);
    for (const e of edges) {
      const a = Math.max(min, e.min), b = Math.min(max, e.max);
      if (a >= b || (at(a)-e.at(a)) * (at(b)-e.at(b)) >= 0) continue;
      levels.add(a + (e.at(a)-at(a)) / (slope-e.slope));
    }
    edges.push({ min, max, at, slope });
  }
  const color = rgb('#6caa99');
  /** @param {number} x @param {number} u @param {number} z */
  function row(x,u,z) {
    const inset = u-x > 1e-8 ? Math.min((u-x) * .36, shallows) : 0;
    const left = foamUv - opening(x,z) * (foamUv-deepUv);
    const right = foamUv - opening(u,z) * (foamUv-deepUv);
    const depth = Math.max(deepUv, Math.min(left,right) - inset / shallows * (foamUv-deepUv));
    return [water.vertex([x, WATER_Y, z], UP, color, left, 0),
      water.vertex([x+inset, WATER_Y, z], UP, color, depth, 0),
      water.vertex([u-inset, WATER_Y, z], UP, color, depth, 0),
      water.vertex([u, WATER_Y, z], UP, color, right, 0)];
  }
  const heights = [...levels].sort((a,b) => a-b);
  for (let i = 1; i < heights.length; i++) {
    const a = heights[i-1], b = heights[i], z = (a+b) / 2;
    if (b-a < 1e-8) continue;
    const hits = edges.filter(e => e.min < z && z < e.max).sort((p,q) => p.at(z)-q.at(z));
    for (let k = 0; k < hits.length; k += 2) {
      const p = hits[k], q = hits[k+1];
      const l = p.at(a), r = q.at(a), u = p.at(b), v = q.at(b);
      const near = row(l,r,a), far = row(u,v,b);
      for (let j = 0; j < 3; j++) {
        if (v-u > 1e-8) water.indices.push(near[j], far[j], far[j+1]);
        if (r-l > 1e-8) water.indices.push(near[j], far[j+1], near[j+1]);
      }
    }
  }
}
