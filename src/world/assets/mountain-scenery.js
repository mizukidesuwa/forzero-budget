// @ts-check
import { clamp, cross, lerpPoint, subtract, TAU } from '../../core/math.js';
import {
  brickChimneyStyle,
  cliffOutcropStyle,
  colonialHouseStyle,
  mountainPineStyle,
  roadChevronStyle,
  timberJettyStyle,
  trailArchStyle,
  valveTowerStyle,
} from '../../data/map-authoring.js';
import { emitMountainTree } from './trees.js';

/**
 * @typedef {{ box(center: number[], size: number[], color: string, yaw?: number): void, quad(a: number[], b: number[], c: number[], d: number[], color: string, normal?: number[]): void, triangle(a: number[], b: number[], c: number[], color: string, normal?: number[]): void, tube(a: number[], b: number[], r1: number, r2: number, color: string, sides?: number, capped?: boolean): void }} ScenerySink
 * @typedef {{ ellipsoid(center: number[], radii: number[], color: string, lon?: number, lat?: number, roll?: number, yaw?: number): void, triangle(a: number[], b: number[], c: number[], color: string, normal?: number[]): void }} FoliageSink
 * @typedef {(x: number, z: number, width: number, depth: number, yaw: number, height: number) => void} FootprintSink
 * @typedef {(x: number, z: number, radius: number) => void} TreeSiteSink
 */

/** @param {number} a @param {number} b @param {number} [c] */
function hash01(a, b, c = 0) {
  const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
  return v - Math.floor(v);
}

/** @param {number[]} a @param {number[]} b @param {number[]} c */
function faceNormal(a, b, c) {
  const n = cross(subtract(b, a), subtract(c, a));
  const len = Math.hypot(n[0], n[1], n[2]);
  return len > 1e-6 ? [n[0] / len, n[1] / len, n[2] / len] : [0, 1, 0];
}

/**
 * Emit a complete watertight Hong Kong colonial / waterworks building with pitched tiled roof.
 * @param {{ x: number, z: number, width: number, depth: number, height?: number, style?: 'brick' | 'ochre' | 'stone', yaw?: number }} spec
 * @param {{ scenery: ScenerySink, footprint?: FootprintSink | null }} sinks
 */
export function emitColonialHouse(
  { x, z, width, depth, height = 6.5, style = 'brick', yaw = 0 },
  { scenery, footprint = null },
) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  /** @param {number} u @param {number} y @param {number} v */
  const pt = (u, y, v) => [x + u * cos + v * sin, y, z - u * sin + v * cos];
  /** @param {number} nu @param {number} ny @param {number} nv */
  const dir = (nu, ny, nv) => [nu * cos + nv * sin, ny, nv * cos - nu * sin];

  const plinthH = 0.55;
  const roofH = clamp(Math.min(width, depth) * 0.24, 1.35, Math.max(1.35, height * 0.34));
  const wallTop = Math.max(2.6, height - roofH);
  const wallCol = colonialHouseStyle.walls[style] ?? colonialHouseStyle.walls.brick;

  // Grounded granite plinth and main masonry body.
  scenery.box(pt(0, (plinthH - 0.28) * 0.5, 0), [width + 0.34, plinthH + 0.28, depth + 0.34], colonialHouseStyle.plinth, yaw);
  scenery.box(pt(0, (plinthH + wallTop) * 0.5, 0), [width, wallTop - plinthH, depth], wallCol, yaw);
  scenery.box(pt(0, wallTop - 0.09, 0), [width + 0.24, 0.18, depth + 0.24], colonialHouseStyle.trim, yaw);

  // Granite corner quoins for crisp silhouette edges.
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      scenery.box(
        pt(su * (width * 0.5 - 0.14), (plinthH + wallTop - 0.18) * 0.5, sv * (depth * 0.5 - 0.14)),
        [0.42, wallTop - plinthH - 0.18, 0.42],
        colonialHouseStyle.quoin,
        yaw,
      );
    }
  }

  // Facade windows along front/back and sides.
  const floors = Math.max(1, Math.min(3, Math.round((wallTop - plinthH - 0.5) / 2.25)));
  const floorSpan = (wallTop - plinthH - 0.45) / floors;
  const frontBays = Math.max(1, Math.min(5, Math.floor((width - 1.4) / 2.3)));
  const sideBays = Math.max(1, Math.min(4, Math.floor((depth - 1.4) / 2.3)));

  /** @param {number} u @param {number} yc @param {number} v @param {number} w @param {number} h @param {boolean} zFace @param {number} sign */
  const emitWindow = (u, yc, v, w, h, zFace, sign) => {
    const n = zFace ? dir(0, 0, sign) : dir(sign, 0, 0);
    /** @param {number} du @param {number} dy @param {number} out */
    const wp = (du, dy, out) => zFace
      ? pt(u + du, yc + dy, v + sign * out)
      : pt(u + sign * out, yc + dy, v + du);
    const frameQ = (/** @type {number} */ hw, /** @type {number} */ hh, /** @type {number} */ out, /** @type {string} */ col) => {
      const a = wp(-hw * sign, -hh, out), b = wp(hw * sign, -hh, out);
      const c = wp(hw * sign, hh, out), d = wp(-hw * sign, hh, out);
      if (zFace) scenery.quad(a, b, c, d, col, n);
      else scenery.quad(d, c, b, a, col, n);
    };
    frameQ(w * 0.5 + 0.11, h * 0.5 + 0.11, 0.025, colonialHouseStyle.trim);
    frameQ(w * 0.5, h * 0.5, 0.042, colonialHouseStyle.glass);
    frameQ(0.035, h * 0.5, 0.055, colonialHouseStyle.trim);
    scenery.box(wp(0, -h * 0.5 - 0.11, 0.07), zFace ? [w + 0.30, 0.11, 0.18] : [0.18, 0.11, w + 0.30], colonialHouseStyle.sill, yaw);
  };

  for (let f = 0; f < floors; f++) {
    const yc = plinthH + 0.25 + floorSpan * (f + 0.52);
    const wh = Math.min(1.38, floorSpan * 0.58);
    for (let b = 0; b < frontBays; b++) {
      const u = ((b + 0.5) / frontBays - 0.5) * (width - 1.5);
      for (const s of [-1, 1]) {
        if (f === 0 && s === 1 && b === Math.floor(frontBays / 2)) {
          // Ground-floor arched stone doorway on front (+Z) face.
          scenery.box(pt(u, plinthH + 1.05, depth * 0.5 + 0.06), [1.35, 2.1, 0.16], colonialHouseStyle.quoin, yaw);
          scenery.box(pt(u, plinthH + 0.98, depth * 0.5 + 0.11), [0.96, 1.92, 0.10], colonialHouseStyle.eaves, yaw);
          continue;
        }
        emitWindow(u, yc, s * depth * 0.5, 1.05, wh, true, s);
      }
    }
    for (let b = 0; b < sideBays; b++) {
      const v = ((b + 0.5) / sideBays - 0.5) * (depth - 1.5);
      for (const s of [-1, 1]) emitWindow(s * width * 0.5, yc, v, 1.0, wh, false, s);
    }
  }

  // Watertight hipped terracotta roof with overhanging eaves and granite chimney.
  const oh = 0.45;
  const hw = width * 0.5 + oh, hd = depth * 0.5 + oh;
  const fl = pt(-hw, wallTop, hd), fr = pt(hw, wallTop, hd);
  const br = pt(hw, wallTop, -hd), bl = pt(-hw, wallTop, -hd);
  const soffitN = dir(0, -1, 0);
  scenery.quad(fl, bl, br, fr, colonialHouseStyle.eaves, soffitN);

  if (width >= depth) {
    const ridgeHalf = Math.max(0.35, (width - depth * 0.62) * 0.5);
    const rl = pt(-ridgeHalf, height, 0), rr = pt(ridgeHalf, height, 0);
    scenery.quad(fl, fr, rr, rl, colonialHouseStyle.roof, faceNormal(fl, fr, rr));
    scenery.quad(br, bl, rl, rr, colonialHouseStyle.roofDark, faceNormal(br, bl, rl));
    scenery.triangle(bl, fl, rl, colonialHouseStyle.roofDark, faceNormal(bl, fl, rl));
    scenery.triangle(fr, br, rr, colonialHouseStyle.roof, faceNormal(fr, br, rr));
    scenery.box(pt(0, height + 0.03, 0), [ridgeHalf * 2 + 0.24, 0.14, 0.24], colonialHouseStyle.ridge, yaw);
    scenery.box(pt(ridgeHalf * 0.55, height + 0.28, -depth * 0.16), [0.58, 0.85, 0.58], colonialHouseStyle.quoin, yaw);
  } else {
    const ridgeHalf = Math.max(0.35, (depth - width * 0.62) * 0.5);
    const rf = pt(0, height, ridgeHalf), rb = pt(0, height, -ridgeHalf);
    scenery.quad(fr, br, rb, rf, colonialHouseStyle.roof, faceNormal(fr, br, rb));
    scenery.quad(bl, fl, rf, rb, colonialHouseStyle.roofDark, faceNormal(bl, fl, rf));
    scenery.triangle(fl, fr, rf, colonialHouseStyle.roof, faceNormal(fl, fr, rf));
    scenery.triangle(br, bl, rb, colonialHouseStyle.roofDark, faceNormal(br, bl, rb));
    scenery.box(pt(0, height + 0.03, 0), [0.24, 0.14, ridgeHalf * 2 + 0.24], colonialHouseStyle.ridge, yaw);
    scenery.box(pt(-width * 0.16, height + 0.28, ridgeHalf * 0.55), [0.58, 0.85, 0.58], colonialHouseStyle.quoin, yaw);
  }

  footprint?.(x, z, width, depth, yaw, height);
}

/**
 * Emit a deterministic cluster of sculpted hillside broadleaf trees grounded per-tree on slopes.
 * @param {{ x: number, z: number, radius?: number, height?: number, density?: number, yaw?: number }} spec
 * @param {{ scenery: ScenerySink, foliage: FoliageSink, footprint?: FootprintSink | null, treeSite?: TreeSiteSink | null, groundOffset?: (tx: number, tz: number) => number }} sinks
 */
export function emitTreeGrove(
  { x, z, radius = 7, height = 6.5, density = 5, yaw = 0 },
  { scenery, foliage, footprint = null, treeSite = null, groundOffset = () => 0 },
) {
  const count = clamp(Math.round(density), 3, 7);
  /** @type {{ tx: number, tz: number }[]} */
  const placed = [];
  for (let i = 0; i < count; i++) {
    const rFrac = i === 0 ? 0.08 * hash01(x, z, i + 1) : 0.40 + 0.52 * Math.sqrt(i / Math.max(1, count - 1));
    const angle = yaw + i * 2.399963229728653 + (hash01(x, z, i + 7) - 0.5) * 0.45;
    let tx = x + Math.cos(angle) * radius * rFrac;
    let tz = z + Math.sin(angle) * radius * rFrac;
    // Push apart slightly if two stems fall too close.
    for (const prev of placed) {
      const dx = tx - prev.tx, dz = tz - prev.tz, d = Math.hypot(dx, dz);
      if (d < 2.2) {
        const push = (2.2 - d) + 0.2;
        const a = d > 1e-4 ? Math.atan2(dz, dx) : angle;
        tx += Math.cos(a) * push;
        tz += Math.sin(a) * push;
      }
    }
    placed.push({ tx, tz });
    const hScale = i === 0 ? 0.96 + hash01(x, z, 3) * 0.18 : 0.72 + hash01(tx, tz, i + 11) * 0.42;
    const th = clamp(height * hScale, 2.6, 11);
    const ty = groundOffset(tx, tz);
    emitMountainTree(
      { x: tx, y: ty, z: tz, height: th, roadside: true, withTrunk: true },
      {
        scenery,
        foliage,
        trunkFootprint: (root, top, trunkRadius) =>
          footprint?.(root[0], root[2], Math.max(0.38, trunkRadius * 2.1), Math.max(0.38, trunkRadius * 2.1), 0, ty + Math.max(2.2, top[1] - ty)),
      },
    );
    treeSite?.(tx, tz, th * 0.45);
  }

  // Two low grounded forest-floor mossy boulders at grove core.
  for (let s = 0; s < 2; s++) {
    const a = yaw + s * 2.4 + hash01(x, z, s + 31) * 1.1;
    const bx = x + Math.cos(a) * Math.min(2.2, radius * 0.28);
    const bz = z + Math.sin(a) * Math.min(2.2, radius * 0.28);
    const by = groundOffset(bx, bz);
    scenery.box([bx, by + 0.08, bz], [0.85 + s * 0.25, 0.36, 0.68], s === 0 ? '#68645b' : '#585c49', yaw + a);
  }
}

/**
 * Emit a multi-faceted sculptural LMD granite crag / outcrop embedded into terrain slopes.
 * @param {{ x: number, z: number, width: number, depth: number, height: number, yaw?: number }} spec
 * @param {{ scenery: ScenerySink, footprint?: FootprintSink | null }} sinks
 */
export function emitCliffOutcrop(
  { x, z, width, depth, height, yaw = 0 },
  { scenery, footprint = null },
) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  /** @param {number} u @param {number} y @param {number} v */
  const pt = (u, y, v) => [x + u * cos + v * sin, y, z - u * sin + v * cos];

  /** @param {number} ox @param {number} oz @param {number} rx @param {number} ry @param {number} rz @param {number} twist @param {boolean} mossyTop */
  const emitPrism = (ox, oz, rx, ry, rz, twist, mossyTop) => {
    const sides = 5;
    /** @type {number[][]} */
    const base = [];
    /** @type {number[][]} */
    const shoulder = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * TAU + twist;
      const wob = 0.86 + 0.24 * Math.sin(i * 2.7 + twist * 2.1);
      base.push(pt(ox + Math.cos(a) * rx * wob, -0.45, oz + Math.sin(a) * rz * wob));
      const a2 = a + 0.22;
      const wob2 = 0.62 + 0.20 * Math.cos(i * 1.9 - twist);
      shoulder.push(pt(ox + Math.cos(a2) * rx * wob2, ry * (0.64 + 0.14 * (i % 2)), oz + Math.sin(a2) * rz * wob2));
    }
    const peak = pt(ox + rx * 0.08, ry, oz - rz * 0.06);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const sideCol = i % 2 === 0 ? cliffOutcropStyle.mid : cliffOutcropStyle.shadow;
      const capCol = mossyTop && i % 2 === 0 ? cliffOutcropStyle.moss : cliffOutcropStyle.top;
      scenery.triangle(base[i], base[j], shoulder[j], cliffOutcropStyle.base, faceNormal(base[i], base[j], shoulder[j]));
      scenery.triangle(base[i], shoulder[j], shoulder[i], sideCol, faceNormal(base[i], shoulder[j], shoulder[i]));
      scenery.triangle(shoulder[i], shoulder[j], peak, capCol, faceNormal(shoulder[i], shoulder[j], peak));
    }
  };

  emitPrism(0, 0, width * 0.44, height, depth * 0.44, 0.25, true);
  emitPrism(-width * 0.24, depth * 0.14, width * 0.28, height * 0.72, depth * 0.30, 1.35, false);
  emitPrism(width * 0.22, -depth * 0.16, width * 0.25, height * 0.56, depth * 0.26, 2.45, true);

  footprint?.(x, z, width * 0.9, depth * 0.9, yaw, height);
}

/**
 * Emit a deterministic curved subtropical Hong Kong coastal palm.
 * @param {{ x: number, z: number, height?: number, yaw?: number }} spec
 * @param {{ scenery: Pick<ScenerySink, 'tube'>, foliage: FoliageSink, footprint?: FootprintSink | null, treeSite?: TreeSiteSink | null }} sinks
 */
export function emitCoastalPalm(
  { x, z, height = 6.5, yaw = 0 },
  { scenery, foliage, footprint = null, treeSite = null },
) {
  const s = height / 6.0;
  const leanX = Math.cos(yaw) * 0.75 * s, leanZ = -Math.sin(yaw) * 0.75 * s;
  const base = [x, -0.05, z];
  const top = [x + leanX, height * 0.86, z + leanZ];
  let prev = base;
  const steps = 6;
  for (let i = 1; i <= steps; i++) {
    const u = i / steps;
    const next = lerpPoint(base, top, u);
    next[0] -= Math.sin(Math.PI * u) * leanX * 0.35;
    next[2] -= Math.sin(Math.PI * u) * leanZ * 0.35;
    const col = i % 2 === 0 ? '#85785d' : '#786c52';
    scenery.tube(prev, next, (0.19 - u * 0.07) * s, (0.18 - u * 0.07) * s, col, 6, false);
    prev = next;
  }
  foliage.ellipsoid(top, [0.34 * s, 0.40 * s, 0.34 * s], '#5d7442', 6, 4);
  const fronds = 10;
  for (let i = 0; i < fronds; i++) {
    const bearing = yaw + i * 2.399963229728653;
    const dx = Math.cos(bearing), dz = Math.sin(bearing);
    const sx = -dz, sz = dx;
    const reach = (2.0 + 0.65 * hash01(x, z, i + 1)) * s;
    const arch = 0.58 + (i % 3) * 0.14;
    const origin = [top[0], top[1] + (i % 3) * 0.07 * s, top[2]];
    /** @param {number} t */
    const pt = t => [
      origin[0] + dx * t * reach,
      origin[1] + (Math.sin(t * Math.PI) * arch - t * t * 0.68) * s,
      origin[2] + dz * t * reach,
    ];
    for (let j = 0; j < 5; j++) {
      const t0 = j / 5, t1 = (j + 1) / 5;
      const a = pt(t0), b = pt(t1);
      const w = Math.pow(Math.sin(Math.PI * t1), 0.78) * 0.44 * s;
      const mid = lerpPoint(a, b, 0.7);
      const colL = i % 2 === 0 ? '#648144' : '#7b9350';
      const colR = i % 3 === 0 ? '#556f3c' : '#6e8949';
      foliage.triangle(a, b, [mid[0] + sx * w, mid[1] - 0.14 * s, mid[2] + sz * w], colL, [0.06, 0.96, 0.18]);
      foliage.triangle(b, a, [mid[0] - sx * w, mid[1] - 0.18 * s, mid[2] - sz * w], colR, [-0.12, 0.95, -0.18]);
    }
  }
  footprint?.(x, z, 0.42, 0.42, 0, height * 0.86);
  treeSite?.(x, z, 2.0 * s);
}

/**
 * Emit a Hong Kong country park timber-and-granite trailhead archway with open center passage.
 * @param {{ x: number, z: number, width?: number, height?: number, yaw?: number }} spec
 * @param {{ scenery: ScenerySink, footprint?: FootprintSink | null }} sinks
 */
export function emitTrailArch(
  { x, z, width = 7.2, height = 4.6, yaw = 0 },
  { scenery, footprint = null },
) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  /** @param {number} u @param {number} y @param {number} v */
  const pt = (u, y, v) => [x + u * cos + v * sin, y, z - u * sin + v * cos];
  const postU = width * 0.5 - 0.42;
  const beamBase = height - 0.82;
  for (const s of [-1, 1]) {
    const u = s * postU;
    const [px, , pz] = pt(u, 0, 0);
    scenery.box(pt(u, 0.32, 0), [0.84, 0.96, 0.84], trailArchStyle.plinth, yaw);
    scenery.box(pt(u, (0.80 + beamBase) * 0.5, 0), [0.46, beamBase - 0.80, 0.46], trailArchStyle.timber, yaw);
    footprint?.(px, pz, 0.84, 0.84, yaw, height);
  }
  scenery.box(pt(0, beamBase + 0.22, 0), [width + 0.56, 0.42, 0.58], trailArchStyle.timber, yaw);
  scenery.box(pt(0, beamBase + 0.22, 0), [width * 0.62, 0.34, 0.66], trailArchStyle.sign, yaw);
  // Pitched country-park roof cap above cross-beam.
  const hw = width * 0.5 + 0.58, hd = 0.95;
  const y0 = beamBase + 0.42, yTop = height + 0.22;
  const fl = pt(-hw, y0, hd), fr = pt(hw, y0, hd), br = pt(hw, y0, -hd), bl = pt(-hw, y0, -hd);
  const rl = pt(-hw + 0.25, yTop, 0), rr = pt(hw - 0.25, yTop, 0);
  scenery.quad(fl, fr, rr, rl, trailArchStyle.roof, faceNormal(fl, fr, rr));
  scenery.quad(br, bl, rl, rr, trailArchStyle.roofDark, faceNormal(br, bl, rl));
  scenery.triangle(bl, fl, rl, trailArchStyle.roofDark, faceNormal(bl, fl, rl));
  scenery.triangle(fr, br, rr, trailArchStyle.roof, faceNormal(fr, br, rr));
}

/**
 * Emit a decorative row of high-contrast mountain-road corner apex chevron boards along local X.
 * @param {{ x: number, z: number, count?: number, spacing?: number, yaw?: number }} spec
 * @param {{ scenery: Pick<ScenerySink, 'box' | 'triangle'> }} sinks
 */
export function emitRoadChevron(
  { x, z, count = 3, spacing = 2.4, yaw = 0 },
  { scenery },
) {
  const n = clamp(Math.round(count), 1, 5);
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  /** @param {number} u @param {number} y @param {number} v */
  const pt = (u, y, v) => [x + u * cos + v * sin, y, z - u * sin + v * cos];
  /** @param {number} nu @param {number} ny @param {number} nv */
  const dir = (nu, ny, nv) => [nu * cos + nv * sin, ny, nv * cos - nu * sin];
  const frontN = dir(0, 0, 1), backN = dir(0, 0, -1);

  for (let i = 0; i < n; i++) {
    const u = (i - (n - 1) * 0.5) * spacing;
    scenery.box(pt(u, 0.65, 0), [0.09, 1.48, 0.09], roadChevronStyle.post, yaw);
    scenery.box(pt(u, 1.32, 0), [1.04, 0.62, 0.07], roadChevronStyle.board, yaw);
    for (const [sign, norm, col] of /** @type {const} */ ([[1, frontN, roadChevronStyle.chevron], [-1, backN, roadChevronStyle.chevronBack]])) {
      const v = sign * 0.042;
      const tip = pt(u + 0.24, 1.32, v);
      const top = pt(u - 0.22, 1.54, v);
      const bot = pt(u - 0.22, 1.10, v);
      const inner = pt(u - 0.02, 1.32, v);
      if (sign > 0) {
        scenery.triangle(bot, tip, inner, col, norm);
        scenery.triangle(inner, tip, top, col, norm);
      } else {
        scenery.triangle(tip, bot, inner, col, norm);
        scenery.triangle(tip, inner, top, col, norm);
      }
    }
  }
}

/**
 * Emit an octagonal granite reservoir dam sluice valve tower with flared plinth and conical dome.
 * @param {{ x: number, z: number, height?: number, radius?: number, yaw?: number }} spec
 * @param {{ scenery: ScenerySink, footprint?: FootprintSink | null }} sinks
 */
export function emitValveTower(
  { x, z, height = 7.5, radius = 2.0, yaw = 0 },
  { scenery, footprint = null },
) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  /** @param {number} u @param {number} y @param {number} v */
  const pt = (u, y, v) => [x + u * cos + v * sin, y, z - u * sin + v * cos];
  const plinthTop = Math.min(1.6, height * 0.22);
  const shaftTop = height * 0.78;
  const coneTop = height;

  // Deeply inset flared granite plinth + octagonal masonry tower shaft.
  scenery.tube(pt(0, -2.5, 0), pt(0, plinthTop, 0), radius * 1.18, radius * 1.06, valveTowerStyle.plinth, 8, true);
  scenery.tube(pt(0, plinthTop - 0.05, 0), pt(0, shaftTop, 0), radius, radius * 0.94, valveTowerStyle.masonry, 8, true);
  scenery.tube(pt(0, shaftTop - 0.04, 0), pt(0, shaftTop + 0.28, 0), radius * 1.08, radius * 1.10, valveTowerStyle.cornice, 8, true);

  // Subtle vertical granite buttress ribs and recessed stone-framed arched openings on 4 cardinal faces.
  for (let i = 0; i < 4; i++) {
    const a = yaw + (i * Math.PI) / 2;
    const rc = Math.cos(a), rs = Math.sin(a);
    const rr = radius * 0.95;
    scenery.box([x + rr * rc, (plinthTop + shaftTop) * 0.5, z - rr * rs], [0.22, shaftTop - plinthTop - 0.12, 0.22], valveTowerStyle.rib, a);
    const oa = a + Math.PI / 4;
    const oc = Math.cos(oa), os = Math.sin(oa);
    const wy = plinthTop + (shaftTop - plinthTop) * 0.52;
    const wr = radius * 0.89;
    scenery.box([x + wr * oc, wy, z - wr * os], [0.16, (shaftTop - plinthTop) * 0.42, radius * 0.46], valveTowerStyle.recess, oa);
  }

  // Conical 8-sided roof + small bronze/granite finial.
  scenery.tube(pt(0, shaftTop + 0.26, 0), pt(0, coneTop - 0.25, 0), radius * 1.12, radius * 0.14, valveTowerStyle.dome, 8, true);
  scenery.box(pt(0, coneTop - 0.08, 0), [0.28, 0.42, 0.28], valveTowerStyle.finial, yaw);

  footprint?.(x, z, radius * 2.05, radius * 2.05, yaw, height);
}

/**
 * Emit a tapered 1907 Hong Kong pumping station red-brick chimney with granite banding.
 * @param {{ x: number, z: number, height?: number, width?: number, yaw?: number }} spec
 * @param {{ scenery: ScenerySink, footprint?: FootprintSink | null }} sinks
 */
export function emitBrickChimney(
  { x, z, height = 14, width = 2.2, yaw = 0 },
  { scenery, footprint = null },
) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  /** @param {number} u @param {number} y @param {number} v */
  const pt = (u, y, v) => [x + u * cos + v * sin, y, z - u * sin + v * cos];
  const plinthH = clamp(height * 0.18, 1.8, 3.2);
  const shaftBot = plinthH;
  const shaftTop = height - 0.85;
  const baseR = width * 0.52;
  const topR = width * 0.31;

  // Square granite base pedestal + belt course.
  scenery.box(pt(0, (plinthH - 0.65) * 0.5, 0), [width * 1.15, plinthH + 0.65, width * 1.15], brickChimneyStyle.plinth, yaw);
  scenery.box(pt(0, plinthH + 0.12, 0), [width * 1.24, 0.26, width * 1.24], brickChimneyStyle.band, yaw);

  // Two-stage tapered octagonal brick stack + stone belt rings + corbelled crown.
  const midY = shaftBot + (shaftTop - shaftBot) * 0.52;
  const midR = (baseR + topR) * 0.5;
  scenery.tube(pt(0, shaftBot + 0.20, 0), pt(0, midY, 0), baseR, midR, brickChimneyStyle.brick, 8, true);
  scenery.tube(pt(0, midY - 0.08, 0), pt(0, midY + 0.16, 0), midR * 1.10, midR * 1.08, brickChimneyStyle.band, 8, true);
  scenery.tube(pt(0, midY + 0.14, 0), pt(0, shaftTop, 0), midR, topR, brickChimneyStyle.brickDark, 8, true);
  scenery.tube(pt(0, shaftTop - 0.04, 0), pt(0, height - 0.28, 0), topR * 1.22, topR * 1.32, brickChimneyStyle.brick, 8, true);
  scenery.tube(pt(0, height - 0.30, 0), pt(0, height, 0), topR * 1.36, topR * 1.30, brickChimneyStyle.band, 8, true);
  scenery.box(pt(0, height + 0.02, 0), [topR * 1.15, 0.12, topR * 1.15], brickChimneyStyle.flue, yaw);

  footprint?.(x, z, width * 1.15, width * 1.15, yaw, height);
}

/**
 * Emit a waterside timber-pile jetty extending along local +Z from v = 0 to v = length.
 * @param {{ x: number, z: number, length?: number, width?: number, yaw?: number }} spec
 * @param {{ scenery: ScenerySink, footprint?: FootprintSink | null }} sinks
 */
export function emitTimberJetty(
  { x, z, length = 12, width = 3.2, yaw = 0 },
  { scenery, footprint = null },
) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  /** @param {number} u @param {number} y @param {number} v */
  const pt = (u, y, v) => [x + u * cos + v * sin, y, z - u * sin + v * cos];
  const deckY = 0.52;
  const hw = width * 0.5;
  const bents = Math.max(2, Math.round(length / 3.2));

  // Longitudinal timber stringers and side kerbs.
  for (const u of [-hw * 0.72, 0, hw * 0.72]) {
    scenery.box(pt(u, deckY - 0.14, length * 0.5), [0.18, 0.20, length], timberJettyStyle.beam, yaw);
  }
  for (const s of [-1, 1]) {
    scenery.box(pt(s * (hw - 0.10), deckY + 0.08, length * 0.5), [0.16, 0.14, length], timberJettyStyle.kerb, yaw);
  }

  // Cross bents with deep underwater timber piles + bollards at alternating bents.
  for (let i = 0; i <= bents; i++) {
    const v = 0.4 + ((length - 0.8) * i) / bents;
    for (const s of [-1, 1]) {
      const pu = s * (hw - 0.24);
      const topY = i === 0 || i === bents ? deckY + 0.42 : deckY - 0.02;
      scenery.tube(pt(pu, -3.2, v), pt(pu, topY, v), 0.14, 0.13, timberJettyStyle.pile, 6, true);
      if (i === bents) {
        scenery.tube(pt(pu, topY, v), pt(pu, topY + 0.16, v), 0.16, 0.11, timberJettyStyle.bollard, 6, true);
      }
    }
    scenery.box(pt(0, deckY - 0.24, v), [width - 0.15, 0.18, 0.20], timberJettyStyle.beam, yaw);
  }

  // Planked timber decking.
  const planks = Math.max(6, Math.round(length / 0.75));
  const step = length / planks;
  for (let i = 0; i < planks; i++) {
    const v = (i + 0.5) * step;
    scenery.box(
      pt(0, deckY, v),
      [width - 0.06, 0.09, step * 0.88],
      i % 2 === 0 ? timberJettyStyle.plankA : timberJettyStyle.plankB,
      yaw,
    );
  }

  const [cx, , cz] = pt(0, 0, length * 0.5);
  footprint?.(cx, cz, width, length, yaw, 1.1);
}

/**
 * Emit a layered conical mountain pine contrasting sharply with rounded broadleaf canopies.
 * @param {{ x: number, z: number, height?: number, yaw?: number }} spec
 * @param {{ scenery: Pick<ScenerySink, 'tube'>, foliage: FoliageSink, footprint?: FootprintSink | null, treeSite?: TreeSiteSink | null }} sinks
 */
export function emitMountainPine(
  { x, z, height = 7.5, yaw = 0 },
  { scenery, foliage, footprint = null, treeSite = null },
) {
  const s = height / 7.5;
  const trunkTop = height * 0.72;
  scenery.tube([x, -0.35, z], [x, trunkTop, z], 0.22 * s, 0.07 * s, mountainPineStyle.trunk, 6, false);

  const layers = 5;
  const colors = [
    mountainPineStyle.low,
    mountainPineStyle.low,
    mountainPineStyle.mid,
    mountainPineStyle.high,
    mountainPineStyle.crown,
  ];
  for (let l = 0; l < layers; l++) {
    const t = l / (layers - 1);
    const y0 = height * (0.28 + t * 0.50);
    const y1 = height * (0.50 + t * 0.46) + (l === layers - 1 ? 0.35 * s : 0);
    const r = (2.15 * (1 - t * 0.62) + (l % 2 === 0 ? 0.14 : -0.06)) * s;
    const sides = 6;
    const rot = yaw + l * 0.42;
    const col = colors[l];
    /** @type {number[][]} */
    const ring = [];
    for (let i = 0; i < sides; i++) {
      const a = rot + (i / sides) * TAU;
      const wob = 0.88 + 0.20 * hash01(x, z, l * 7 + i);
      ring.push([x + Math.cos(a) * r * wob, y0 + (i % 2 === 0 ? 0.12 : -0.10) * s, z + Math.sin(a) * r * wob]);
    }
    const apex = [x + Math.cos(rot) * 0.05 * s, y1, z + Math.sin(rot) * 0.05 * s];
    const center = [x, y0 - 0.08 * s, z];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      foliage.triangle(ring[i], ring[j], apex, col, faceNormal(ring[i], ring[j], apex));
      const midAngle = rot + ((i + 0.5) / sides) * TAU;
      const underNormal = [Math.cos(midAngle) * 0.34, -0.45, Math.sin(midAngle) * 0.34];
      const uLen = Math.hypot(underNormal[0], underNormal[1], underNormal[2]);
      foliage.triangle(
        ring[j],
        ring[i],
        center,
        mountainPineStyle.low,
        [underNormal[0] / uLen, underNormal[1] / uLen, underNormal[2] / uLen],
      );
    }
  }

  footprint?.(x, z, 0.44, 0.44, 0, trunkTop);
  treeSite?.(x, z, height * 0.34);
}
