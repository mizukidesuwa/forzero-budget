// @ts-check
import { cross, normalize, subtract, tint } from '../../core/math.js';

/** @typedef {Pick<import('../../core/shape.js').Shape, 'box' | 'ellipsoid' | 'quad' | 'triangle'>} BackdropMesh */

/**
 * A distant continuous ridgeline with two peaks, a saddle and buried foothills.
 * @param {{ x: number, z: number, rx: number, rz: number, height: number, color: string, yaw?: number, axis?: "x" | "z" }} spec
 * @param {{ scenery: Pick<import('../../core/shape.js').Shape, 'vertex' | 'indices'> }} sinks
 */
export function emitParkBackdropHill({ x, z, rx, rz, height, color, yaw = 0, axis }, { scenery }) {
  const phase = (Math.abs(x * 13 + z * 7) % 19) * .35;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const alongZ = axis ? axis === 'z' : rz > rx;
  const ridgeHeight = height * (height > 78 ? 1.38 : 1.65);
  const stations = [-1, -.82, -.61, -.42, -.20, .02, .23, .43, .61, .82, 1];
  const crossSection = [-1, -.51, 0, .51, 1];
  const terrainType = Math.abs(x + z) % 3;
  const peakA = -.52 + .55 * Math.sin(phase * 1.8);
  const peakB = .36 + .32 * Math.cos(phase * 1.3);
  /** @param {number} n @param {number} s */
  const gauss = (n, s) => Math.exp(-n * n / (s * s));
  /** @param {number} u @param {number} v */
  const hillPoint = (u, v) => {
    const taper = Math.max(0, 1 - Math.abs(u) ** 2.25);
    const mass = .29 + (.52 + .08 * terrainType) * gauss(u - peakA, .43 + .05 * terrainType)
      + (.31 + .14 * (2 - terrainType)) * gauss(u - peakB, .22 + .04 * terrainType)
      + .12 * Math.sin(u * 8 + phase) + .052 * Math.sin(u * 19 + phase * .60);
    const crest = ridgeHeight * (.035 + taper * mass);
    const width = .12 + .88 * Math.sqrt(taper);
    const spine = .22 * Math.sin(phase + u * 3.6) + .065 * Math.sin(u * 8 - phase);
    const k = Math.abs(v), spur = .10 * Math.sin(phase + u * 11 + (v < 0 ? -1 : 1) * .82);
    const rib = (1 - k) * (1 + k * (.38 + spur * 4));
    const h = -3 + crest * Math.max(0, rib) + k * (1-k) * crest * Math.sin(phase + u*8.2 + k*1.4) * .20;
    const across = (v + spine * (1 - k)) * width;
    const a = (alongZ ? across : u) * rx, b = (alongZ ? u : across) * rz;
    return [x + a*c + b*s, h, z - a*s + b*c];
  };
  const grid = stations.map(u => crossSection.map(v => {
    const p = hillPoint(u, v), step = .015;
    const du = subtract(hillPoint(u + step, v), hillPoint(u - step, v));
    const dv = subtract(hillPoint(u, v + step), hillPoint(u, v - step));
    const normal = normalize(alongZ ? cross(du, dv) : cross(dv, du));
    const bank = Math.sin(u * 8.2 + phase + v * 2.6) * .035;
    const base = tint(color, .87 + .15 * (1 - Math.abs(v)) + bank);
    const crest = Math.max(0, 1 - Math.abs(v) * 1.65) * Math.max(0, Math.min(1, (p[1] / ridgeHeight - .27) * 2.1));
    return scenery.vertex(p, normal, [base[0] + crest * .038, base[1] + crest * .020, base[2] + crest * .020]);
  }));
  for (let row = 1; row < grid.length; row++) {
    for (let col = 1; col < crossSection.length; col++) {
      const a = grid[row - 1][col - 1], b = grid[row][col - 1], c = grid[row][col], d = grid[row - 1][col];
      if (alongZ) scenery.indices.push(a, b, c, a, c, d);
      else scenery.indices.push(a, c, b, a, d, c);
    }
  }
}

/**
 * A low-detail distant building with a setback roof and horizontal window bands.
 * @param {{ x: number, z: number, width: number, depth: number, height: number, color: string, yaw?: number }} spec
 * @param {{ scenery: BackdropMesh }} sinks
 */
export function emitParkBackdropBuilding({ x, z, width, depth, height, color, yaw = 0 }, { scenery }) {
  scenery.box([x, height / 2, z], [width, height, depth], color, yaw);
  scenery.box([x, height + .45, z], [width * .72, .9, depth * .66], '#898f81', yaw);
  const ox = Math.sin(yaw) * (depth / 2 + .02), oz = Math.cos(yaw) * (depth / 2 + .02);
  for (let h = 3.2; h < height - 1; h += 4) {
    for (const side of [-1, 1]) {
      scenery.box([x + ox * side, h, z + oz * side], [width * .78, .65, .16], '#7a8a84', yaw);
    }
  }
}

/**
 * A low house with a tiled gable for the middle distance.
 * @param {{ x: number, z: number, base: number, width: number, depth: number, height: number, color: string, yaw?: number }} spec
 * @param {{ scenery: BackdropMesh }} sinks
 * @returns {number} Roof peak in world coordinates.
 */
export function emitParkBackdropHouse({ x, z, base, width, depth, height, color, yaw = 0 }, { scenery }) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  /** @param {number} u @param {number} y @param {number} v */
  const at = (u, y, v) => [x + u * c + v * s, base + y, z - u * s + v * c];
  scenery.box(at(0, height / 2, 0), [width, height, depth], color, yaw);
  const eave = width / 2 + .45, end = depth / 2 + .42, ridge = height + width * .19;
  const frontRidge = at(0, ridge, -end), backRidge = at(0, ridge, end);
  scenery.quad(at(-eave, height, -end), at(-eave, height, end), backRidge, frontRidge, '#835e4b');
  scenery.quad(frontRidge, backRidge, at(eave, height, end), at(eave, height, -end), '#946b55');
  for (const side of [-1, 1]) {
    const front = side * depth / 2;
    scenery.triangle(at(-side * width / 2, height, front), at(side * width / 2, height, front),
      at(0, ridge, front), color);
    scenery.box(at(0, height * .56, front + side * .035), [width * .58, .85, .12], '#67786f', yaw);
  }
  return base + ridge;
}
