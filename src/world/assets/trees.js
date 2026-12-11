// @ts-check
import { TAU, add, lerpPoint, scale, tint, unitRight } from '../../core/math.js';

/**
 * @typedef {{ tube: Function, ellipsoid: Function, box: Function }} PropScenerySink
 * @typedef {{ ellipsoid: Function, triangle: Function }} PropFoliageSink
 * @typedef {{ x: number, z: number, r: number, color: number }} TreeSiteEntry
 * @typedef {(root: number[], top: number[], radius: number) => void} TreeTrunkSink
 */

/**
 * Emit a procedural deciduous tree with branching limbs, multi-bulb canopy, and root flares.
 * @param {{ x: number, z: number, size: number, variant?: number, light?: boolean }} spec
 * @param {{ scenery: PropScenerySink, foliage: PropFoliageSink, treeSites: TreeSiteEntry[], range: (lo: number, hi: number) => number, trunkFootprint?: TreeTrunkSink }} sinks
 */
export function emitDeciduous({ x, z, size: s, variant = 0, light = true }, { scenery, foliage, treeSites, range, trunkFootprint }) {
  const b = [x, -.008, z];
  const h = range(3.1, 4.7) * s;
  const bend = [range(-.37, .37) * s, h * .72, range(-.37, .37) * s];
  const crown = add(b, [bend[0] * 1.6, h * .97, bend[2] * 1.6]);
  const palette = variant === 1
    ? ['#66814a', '#79914f', '#6f8745', '#869957', '#4b6b3c']
    : variant === 2
      ? ['#727d4a', '#8c955a', '#9ca36a', '#6c7c45', '#597342']
      : ['#4b7443', '#567f49', '#698b4b', '#487144', '#567b43'];
  const trunk = ['#675c43', '#6c5b42', '#7a6547'][variant];
  const fork = add(b, bend), trunkRadius = s * .184;
  scenery.tube(b, fork, trunkRadius, s * .101, trunk, light ? 6 : 8);
  trunkFootprint?.(b, fork, trunkRadius);
  scenery.tube(add(b, scale(bend, .85)), crown, s * .095, s * .048, '#786647', light ? 5 : 7);
  const radius = range(1.42, 2.01) * s;
  foliage.ellipsoid(crown, [radius * 1.05, radius * .92, radius], palette[0], light ? 8 : 11, light ? 5 : 7);
  for (let i = 0; i < 7; i++) {
    const a = TAU * i / 7 + range(-.30, .30), r = radius * range(.48, .98);
    const end = add(crown, [Math.cos(a) * r, range(-.5, .73) * s, Math.sin(a) * r]);
    const bulb = radius * range(.49, .79);
    const bt = i < 5 ? range(.66, .99) : 0;
    if (i < 5 && !light) scenery.tube(add(b, scale(bend, bt)), end, s * .085, s * .026, trunk, 6);
    foliage.ellipsoid(end, [bulb * range(.90, 1.27), bulb * range(.66, 1.17), bulb * range(.89, 1.22)], palette[i % palette.length], light ? 6 : 8, light ? 3 : 4, range(-.19, .19), a);
    const high = add(end, [range(-.4, .4) * s, .53 * s, range(-.4, .4) * s]);
    if (i % 2 === 0) foliage.ellipsoid(high, [bulb * .64, bulb * .53, bulb * .72], tint(palette[(i + 1) % palette.length], 1.07), light ? 5 : 7, light ? 3 : 4);
    if (variant === 1 && i % 3 === 0 && s > 1) {
      for (let j = 0; j < 7; j++) {
        const pos = add(end, [range(-.47, .47), -bulb * .62 + range(-.13, .10), range(-.43, .43)]);
        if (j % 2 === 0) scenery.box(pos, [.115, .120, .115], '#b6533e');
      }
    }
  }
  for (let i = 0; i < 4; i++) {
    const a = TAU * i / 4 + variant;
    scenery.tube([x + Math.sin(a) * .42 * s, .018, z + Math.cos(a) * .43 * s], add(b, [0, .31 * s, 0]), .035 * s, .12 * s, trunk, light ? 4 : 5, false);
  }
  treeSites.push({ x, z, r: radius * 1.35, color: variant });
}

/**
 * Emit a curved palm tree with arched frond triangles.
 * @param {{ x: number, z: number, size: number, light?: boolean }} spec
 * @param {{ scenery: PropScenerySink, foliage: PropFoliageSink, treeSites: TreeSiteEntry[], range: (lo: number, hi: number) => number }} sinks
 */
export function emitPalm({ x, z, size, light = true }, { scenery, foliage, treeSites, range }) {
  const base = [x, 0, z], trunk = '#8a8063';
  const top = [x + size * .55, size * 4.8, z - size * .2];
  let root = base;
  const trunkSteps = light ? 6 : 12, trunkSides = light ? 6 : 8, frondSteps = light ? 6 : 10;
  for (let i = 1; i <= trunkSteps; i++) {
    const u = i / trunkSteps, next = lerpPoint(base, top, u);
    next[0] -= .43 * Math.sin(Math.PI * u) * size;
    scenery.tube(root, next, (.168 - u * 12 * .0057) * size, (.163 - u * 12 * .0057) * size, tint(trunk, .91 + .055 * (i % 4)), trunkSides, false);
    root = next;
  }
  scenery.ellipsoid(top, [.31 * size, .41 * size, .31 * size], '#5b7141', light ? 6 : 10, light ? 4 : 5);
  for (let i = 0; i < 12; i++) {
    const bearing = i * 2.39996 + range(-.08, .08);
    const d = [Math.cos(bearing), 0, Math.sin(bearing)], side = unitRight(d);
    const reach = size * range(1.65, 3.13);
    const origin = add(top, [0, size * (i % 4) * .07, 0]);
    /** @param {number} t */
    const point = (t) => add(origin, [d[0] * t * reach, (Math.sin(t * Math.PI) * (.60 + (i % 5) * .16) - t * t * .63) * size, d[2] * t * reach]);
    for (let j = 0; j < frondSteps; j++) {
      const t = j / frondSteps, n = (j + 1) / frondSteps;
      const a = point(t), b = point(n), w = Math.pow(Math.sin(Math.PI * n), .77) * .45 * size;
      foliage.triangle(a, b, add(lerpPoint(a, b, .7), add(scale(side, w), [0, -.14 * size, 0])), i % 2 ? '#638043' : '#839454', [.07, .97, .20]);
      foliage.triangle(b, a, add(lerpPoint(a, b, .7), add(scale(side, -w), [0, -.19 * size, 0])), i % 3 ? '#738c4c' : '#556c39', [-.13, .95, -.20]);
    }
  }
  treeSites.push({ x, z, r: 2.2 * size, color: 1 });
}

/**
 * Emit a compact ornamental courtyard tree without consuming the map RNG stream.
 * @param {{ x: number, z: number, size: number, crown: string }} spec
 * @param {{ scenery: Pick<PropScenerySink, 'tube'>, foliage: Pick<PropFoliageSink, 'ellipsoid'>, trunkFootprint?: TreeTrunkSink }} sinks
 */
export function emitLowTree({ x, z, size, crown }, { scenery, foliage, trunkFootprint }) {
  const h = 2.45 * size;
  const root = [x, .02, z], top = [x, h, z], radius = .13 * size;
  scenery.tube(root, top, radius, .07 * size, '#6d5d45', 6, false);
  trunkFootprint?.(root, top, radius);
  foliage.ellipsoid([x, h + .18 * size, z], [1.15 * size, .92 * size, 1.04 * size], crown, 8, 4);
  foliage.ellipsoid([x - .42 * size, h - .05 * size, z + .18 * size],
    [.72 * size, .58 * size, .70 * size], crown, 7, 3);
  foliage.ellipsoid([x + .38 * size, h + .06 * size, z - .16 * size],
    [.68 * size, .55 * size, .64 * size], crown, 7, 3);
}

/**
 * Emit a lightweight hillside tree silhouette with optional LOD trunk detail.
 * @param {{ x: number, y: number, z: number, height: number, roadside?: boolean, withTrunk?: boolean }} spec
 * @param {{ scenery: Pick<PropScenerySink, 'tube'>, foliage: Pick<PropFoliageSink, 'ellipsoid'>, trunkFootprint?: TreeTrunkSink }} sinks
 */
export function emitMountainTree({ x, y, z, height, roadside = false, withTrunk = true }, { scenery, foliage, trunkFootprint }) {
  if (!roadside || !withTrunk || height < 1.6) {
    foliage.ellipsoid([x, y + height * .73, z], [height * .52, height * .47, height * .51],
      height > 5 ? '#4f7245' : '#668248', 6, 3);
    if (withTrunk) {
      const root = [x, y - .13, z], top = [x, y + height * .73, z], radius = .15;
      scenery.tube(root, top, radius, .07, '#756750', 4, false);
      trunkFootprint?.(root, top, radius);
    }
    return;
  }
  const hash = Math.sin(x * 2.894 + z * 4.172) * 43758.5453;
  const seed = hash - Math.floor(hash), yaw = seed * Math.PI * 2;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const wide = Math.sin(x * .12 + z * .083) + .45 * Math.cos(z * .33) > -.31;
  const bark = seed < .48 ? '#716452' : '#665741';
  const palettes = [['#618551','#51754a','#78914e'], ['#729051','#607e4a','#899b5c'], ['#587a4e','#4e704c','#769151']];
  const palette = palettes[Math.floor(seed * palettes.length)];
  /** @param {number} u @param {number} h @param {number} v */
  const point = (u, h, v) => [x + height * (u*c - v*s), y + h*height, z + height * (u*s + v*c)];
  const root = point(0, -.026, 0), fork = point(.035, .43, -.018), radius = height * .045;
  scenery.tube(root, fork, radius, height * .030, bark, 5, false);
  trunkFootprint?.(root, fork, radius);
  /** @param {number} u @param {number} h @param {number} v @param {number} width @param {number} rise
   * @param {number} hue @param {number} sides */
  function branch(u, h, v, width, rise, hue, sides) {
    const end = point(u, h, v);
    scenery.tube(fork, end, height * .028, height * .013, bark, 4, false);
    foliage.ellipsoid(end, [height * width, height * rise, height * width * .87], palette[hue], sides, 3, .055*s, yaw+u);
  }
  if (wide) {
    branch(.15, .86, .05, .46, .26, 0, 7);
    branch(-.33, .71, .10, .37, .22, 1, 5);
    branch(.06, .66, -.35, .34, .19, 2, 5);
  } else {
    branch(.065, .91, .015, .31, .41, 0, 7);
    branch(-.21, .67, .07, .29, .25, 1, 5);
    branch(.12, .61, -.14, .23, .16, 2, 5);
  }
}

/** A spreading pink orchid tree with blossom clusters at the ends of forked branches.
 * @param {{x:number,y:number,z:number,size:number,yaw:number}} spec
 * @param {{scenery:Pick<PropScenerySink,'tube'>,foliage:Pick<PropFoliageSink,'ellipsoid'>}} sinks
 */
export function emitFloweringTree({ x, y, z, size, yaw }, { scenery, foliage }) {
  const fork = [x, y + 2.4 * size, z];
  scenery.tube([x, y - .08, z], fork, .24 * size, .15 * size, '#736251', 7);
  const colors = ['#c28da4', '#d9a7ba', '#bf829b', '#cf9eb0', '#b8839a'];
  for (let i = 0; i < 5; i++) {
    const a = yaw + i * TAU / 5, dx = Math.cos(a) * size, dz = Math.sin(a) * size;
    const tip = [x + dx * 1.7, y + (3.7 + (i % 2) * .45) * size, z + dz * 1.7];
    scenery.tube(fork, tip, .11 * size, .05 * size, '#786452', 5, false);
    foliage.ellipsoid(tip, [1.45 * size, .95 * size, 1.6 * size], '#718a64', 7, 4);
    foliage.ellipsoid([tip[0]+dx*.24,tip[1]+size*.45,tip[2]+dz*.24],
      [1.45*size,.84*size,1.46*size], colors[i], 7, 4);
  }
}

/** Emergent marsh plants; the base is just below the water surface.
 * @param {{x:number,y:number,z:number,yaw:number}} spec
 * @param {{foliage:Pick<import('../../core/shape.js').Shape,'triangle'|'tube'>}} sinks
 */
export function emitReedClump({ x, y, z, yaw }, { foliage }) {
  for (let i = 0; i < 9; i++) {
    const a = yaw + i * 2.4, c = Math.cos(a), s = Math.sin(a);
    const radius = .15 + (i % 4) * .16, h = .62 + (i % 3) * .18;
    const px = x + c * radius, pz = z + s * radius;
    foliage.triangle([px - s * .055, y, pz + c * .055], [px + s * .055, y, pz - c * .055],
      [px + c * .35, y + h, pz + s * .35], i % 2 ? '#7e914f' : '#687e49');
    if (i % 3 === 0) {
      const tip = [px + c * .12, y + h + .33, pz + s * .12];
      foliage.tube([px, y, pz], tip, .022, .017, '#738044', 4, false);
      foliage.tube(tip, [tip[0], tip[1] + .19, tip[2]], .036, .028, '#876742', 5);
    }
  }
}

/**
 * Emit a symmetrical entrance palm using a local frame projection function.
 * @param {{ point: (u: number, y: number, v: number) => number[], u: number, v: number, height: number }} spec
 * @param {{ scenery: Pick<PropScenerySink, 'tube'>, foliage: Pick<PropFoliageSink, 'triangle'>, solid?: ((u: number, v: number, w: number, depth: number, height: number) => void) | null }} sinks
 */
export function emitGatePalm({ point: p, u, v, height: h }, { scenery, foliage, solid = null }) {
  const root = p(u, 0, v), top = p(u + .18, h, v - .15);
  scenery.tube(root, top, .14, .087, '#8e8271', 8);
  for (let i = 0; i < 13; i++) {
    const a = i * 2.39996, len = 1.65 + .22 * (i % 4);
    /**
     * @param {number} t
     * @param {number} off
     */
    const frond = (t, off) => p(u + .18 + Math.cos(a) * len * t - Math.sin(a) * off,
      h + .8 * Math.sin(t * Math.PI) - .46 * t * t, v - .15 + Math.sin(a) * len * t + Math.cos(a) * off);
    for (let j = 0; j < 5; j++) {
      const t = j / 5, next = (j + 1) / 5, wide = .24 * Math.sin(Math.PI * (next - .08));
      const tip = frond(next, 0), base = frond(t, 0);
      for (const side of [-1, 1]) foliage.triangle(base, tip, frond((t + next) / 2, wide * side),
        (i + j) % 3 ? '#557d45' : '#79964e', [.07, .96, .16]);
    }
  }
  solid?.(u, v, .30, .30, h);
}
