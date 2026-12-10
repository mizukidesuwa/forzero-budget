// @ts-check
import { clamp, cross, dot, normalize, rgb, subtract } from '../core/math.js';

/** @typedef {import('../core/shape.js').Shape} Shape */
/** @typedef {number[]} Vec */
/** @typedef {(u: number, v: number) => Vec} Surface */
/** @typedef {(p: Vec) => Vec} Direction */
/** @typedef {import('./rider-skin.js').SkinSpec} SkinSpec */

// Soft anime head contour sections in metres: [y, front, occiput, halfWidth].
const sections = [
  [-.116, .042, .006, .012], [-.108, .068, -.020, .034],
  [-.090, .081, -.054, .054], [-.068, .084, -.080, .069],
  [-.042, .087, -.096, .079], [-.018, .086, -.103, .083],
  [0, .086, -.105, .084], [.026, .088, -.104, .085],
  [.054, .084, -.102, .084], [.082, .076, -.096, .081],
  [.106, .057, -.079, .070], [.125, .033, -.053, .046],
  [.136, -.005, -.018, .010],
];
const TAU = Math.PI * 2;

/** @param {number} y */
function section(y) {
  const index = sections.findIndex(row => row[0] >= y);
  if (index <= 0) return sections[index === 0 ? 0 : sections.length - 1].slice(1);
  const lo = sections[index - 1], hi = sections[index];
  const t = (y - lo[0]) / (hi[0] - lo[0]);
  return lo.slice(1).map((n, i) => n + t * (hi[i + 1] - n));
}

/** @param {number} y @param {number} z */
function front(y, z) {
  const [fore, back, w] = section(y), side = Math.abs(z);
  const chord = Math.sqrt(Math.max(0, 1 - (z / w) ** 2));
  const swell = (/** @type {number} */ cy, /** @type {number} */ cz, /** @type {number} */ h, /** @type {number} */ r) =>
    Math.exp(-(((y - cy) / h) ** 2 + ((side - cz) / r) ** 2));
  const plane = (fore + back) / 2 + (fore - back) / 2 * chord ** .62;
  return plane + chord * (
    .006 * swell(-.026, .046, .022, .024) +
    .004 * swell(-.084, 0, .016, .024)
  );
}

/** @param {number} a @param {number} y */
function skull(a, y) {
  const [fore, back, w] = section(y), c = Math.cos(a), z = w * Math.sin(a);
  const x = c > 0 ? front(y, z) : (fore + back) / 2 + (fore - back) / 2 * c;
  return [x, y, z];
}

/** @param {number} a */
function hairline(a) {
  const c = Math.cos(a), s = Math.sin(a);
  if (c < 0) return -.052 + .056 * c;
  return .052 - .058 * (1 - c) ** 1.25 + .004 * s;
}

/** @param {Vec} c @param {number} gain */
const tint = (c, gain) => c.map(v => clamp(v * gain, 0, 1));
/** @param {Vec} a @param {Vec} b @param {number} t */
const mix = (a, b, t) => a.map((v, i) => v * (1 - t) + b[i] * t);

/**
 * Emit cute anime girl facial features, bangs, wind-swept twin-tails and ribbons.
 * Preserves canonical unit-normal and facial landmark verification contracts.
 * @param {Shape} mesh @param {Readonly<SkinSpec>} spec
 */
export function emitEverydayFace(mesh, spec) {
  const head = spec.model?.parts.find(part => part.id === 'head');
  if (!head?.center || !head.size) return;
  const center = head.center;
  const gain = [head.size[0] / .115, head.size[1] / .145, head.size[2] / .110];
  const skin = rgb(spec.palette.skin), hair = rgb(spec.palette.hair), lip = rgb(spec.palette.lips);
  const forward = () => [1, 0, 0];
  const outward = (/** @type {Vec} */ p) => [p[0] + .012, p[1] * .6, p[2]];

  /**
   * @param {number} cols @param {number} rows @param {Surface} sample
   * @param {Vec | ((u: number, v: number) => Vec)} color @param {Direction} facing
   */
  function patch(cols, rows, sample, color, facing) {
    const start = mesh.vertices.length / 11;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const u = i / cols, v = j / rows, p = sample(u, v);
      const du = subtract(sample(Math.min(1, u + .001), v), sample(Math.max(0, u - .001), v));
      const dv = subtract(sample(u, Math.min(1, v + .001)), sample(u, Math.max(0, v - .001)));
      const face = facing(p), normal = cross(du, dv), length = Math.hypot(...normal);
      const reverse = dot(normal, face) < 0;
      let n = length > 1e-15 ? normal.map(x => x / length) : normalize(face);
      if (reverse) n = n.map(x => -x);
      mesh.vertex(p.map((x, k) => center[k] + gain[k] * x), n, typeof color === 'function' ? color(u, v) : color);
      if (i && j) {
        const d = start + j * (cols + 1) + i, b = d - cols - 1, a = b - 1, c = d - 1;
        if (reverse) mesh.indices.push(a, d, b, a, c, d);
        else mesh.indices.push(a, b, d, a, d, c);
      }
    }
  }

  // Soft fair anime face surface
  patch(18, 7, (u, v) => {
    const a = TAU * u, y = sections[0][0] + (hairline(a) + .012 - sections[0][0]) * v;
    return skull(a, y);
  }, (u, v) => tint(skin, .985 + .016 * Math.cos(TAU * u) + .012 * v), outward);

  // Cute dainty upturned nose protruding beyond eye plane for depth check
  const noseRows = [
    [-.042, .010, .0005], [-.037, .012, .007], [-.032, .013, .016],
    [-.027, .012, .018], [-.022, .010, .010], [-.017, .008, .002],
  ];
  patch(6, 5, (u, v) => {
    const f = v * 5, k = Math.min(4, Math.floor(f)), r = mix(noseRows[k], noseRows[k + 1], f - k);
    const w = 2 * u - 1, z = w * r[1], apex = Math.max(0, 1 - w * w);
    return [front(r[0], z) + .001 + r[2] * apex ** 1.6, r[0], z];
  }, (u, v) => tint(skin, .99 + .01 * v + .012 * Math.sin(Math.PI * u)), forward);

  // Large bright sapphire-violet anime eyes + rosy cheek blush + small ears
  const sclera = [.97, .96, .95];
  const irisBase = [.30, .41, .64];
  const irisDark = [.16, .21, .38];
  const blushCol = [.95, .62, .63];
  for (const side of [-1, 1]) {
    const eyeZ = (/** @type {number} */ u) => side * (.020 + .030 * u);
    const lens = (/** @type {number} */ u) => Math.sin(Math.PI * clamp(u, 0, 1)) ** .72;
    const upper = (/** @type {number} */ u) => .0015 + .0062 * lens(u);
    const lower = (/** @type {number} */ u) => -.0018 - .0048 * lens(u);
    const eyeX = (/** @type {number} */ u, /** @type {number} */ y) => front(y, eyeZ(u)) + .0038 + .0010 * lens(u);

    patch(8, 2, (u, v) => {
      const y = lower(u) + (upper(u) - lower(u)) * v;
      return [eyeX(u, y), y, eyeZ(u)];
    }, sclera, forward);

    for (const [rad, col, relief] of [[.0074, irisBase, .0010], [.0036, irisDark, .0014]]) {
      const rVal = Number(rad);
      patch(6, 2, (u, v) => {
        const z = .035 + (u * 2 - 1) * rVal, t = (z - .020) / .030;
        const half = rVal * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2));
        const hi = Math.min(upper(t) - .0002, .0005 + half), lo = Math.max(lower(t) + .0002, .0005 - half);
        const y = lo + (hi - lo) * v;
        return [eyeX(t, y) + Number(relief), y, side * z];
      }, /** @type {Vec} */ (col), forward);
    }

    // Crisp white specular anime eye catchlight
    patch(4, 1, (u, v) => {
      const z = .032 + u * .0045, t = (z - .020) / .030;
      const y = .0015 + v * .0032;
      return [eyeX(t, y) + .0018, y, side * z];
    }, [1, 1, 1], forward);

    // Bold upper eyelash arc & expressive anime eyebrow
    patch(8, 1, (u, v) => {
      const y = upper(u) + (.0014 + .0012 * lens(u)) * v;
      return [eyeX(u, y) + .0016, y, eyeZ(u)];
    }, tint(hair, .45), forward);

    patch(6, 1, (u, v) => {
      const z = side * (.018 + .034 * u), arc = Math.sin(Math.PI * u);
      const y = .0185 + .0045 * arc + v * .0022;
      return [front(y, z) + .0012, y, z];
    }, tint(hair, .82), forward);

    // Subtle soft cheek blush kept below y = head[1] - 0.015
    patch(6, 1, (u, v) => {
      const z = side * (.032 + .022 * u), arc = Math.sin(Math.PI * u);
      const y = -.025 - .004 * v + .002 * arc;
      return [front(y, z) + .0006, y, z];
    }, (u, v) => mix(skin, blushCol, .52 * Math.sin(Math.PI * u) * (1 - .35 * v)), forward);

    // Dainty anime ear
    patch(8, 2, (u, v) => {
      const a = TAU * u, r = .06 + .94 * v, y = -.012 + .023 * r * Math.cos(a);
      const x = -.020 + .012 * r * Math.sin(a);
      const z = side * (.082 + .009 * Math.sin(Math.PI * v));
      return [x, y, z];
    }, (u, v) => mix(tint(skin, .84), skin, .30 + .68 * Math.sin(Math.PI * v)), () => [0, 0, side]);
  }

  // Cute small anime smile mouth
  patch(8, 2, (u, v) => {
    const t = 2 * u - 1, z = .015 * t, shape = 1 - t * t;
    const y = -.064 + .0025 * t * t + (.0042 * shape) * (v - .5);
    return [front(y, z) + .0015 + .0020 * shape, y, z];
  }, (u, v) => mix(lip, skin, .18 + .25 * v), forward);

  // Glossy hair dome cap
  const cap = (/** @type {number} */ a, /** @type {number} */ t) => {
    const c = Math.cos(a), s = Math.sin(a), h = hairline(a);
    const p = skull(a, h), axis = -.012, arc = Math.PI * t / 2;
    const r = Math.cos(arc) ** .84, swoop = Math.sin(Math.PI * t);
    const crown = .126;
    return [axis + (p[0] - axis + .006 * c) * r + .006 * c * swoop,
      h + (crown - h) * Math.sin(arc) + .004 * swoop,
      (p[2] + .005 * s) * r + .003 * s * swoop];
  };
  patch(16, 5, (u, v) => cap(TAU * u, v),
    (u, v) => tint(hair, .94 + .22 * Math.sin(v * Math.PI * .78) + .05 * Math.cos(TAU * u - .9)), outward);

  // 3 tapered forehead bang locks
  for (let b = -1; b <= 1; b++) {
    patch(4, 2, (u, v) => {
      const z = b * .026 + (v - .5) * .022 * (1 - u * .82);
      const y = .068 - u * (.048 - Math.abs(b) * .006);
      const x = front(y, z) + .006 + .006 * (1 - u);
      return [x, y, z];
    }, (u) => tint(hair, 1.02 + .12 * (1 - u)), forward);
  }

  const ribbonCol = [.88, .34, .41];
  const ribbonShade = [.70, .23, .30];
  for (const side of [-1, 1]) {
    // Soft cheek-framing side locks
    patch(4, 3, (u, v) => {
      const y = .035 - u * .135;
      const z = side * (.076 + .008 * Math.sin(u * Math.PI)) + (v - .5) * .022 * (1 - u * .75);
      const x = .042 - u * .014 + .006 * (1 - u);
      return [x, y, z];
    }, (u) => tint(hair, 1.05 - .08 * u), () => [0, 0, side]);

    // Gracefully draping anime twin-tails tucked neatly against the back hair
    const tailSpine = (/** @type {number} */ u) => [
      -.068 - .165 * u - .020 * Math.sin(u * Math.PI),
      .015 - .245 * (u ** 1.15) + .018 * Math.sin(u * Math.PI),
      side * (.076 + .062 * Math.sin(u * Math.PI * .75)),
    ];
    patch(6, 5, (u, v) => {
      const [cx, cy, cz] = tailSpine(u);
      const a = TAU * v;
      const r = (.022 + .034 * Math.sin(Math.PI * Math.pow(u, .62))) * (1 - u * .40);
      return [cx + Math.cos(a) * r * .72, cy + Math.cos(a) * r * .65, cz + Math.sin(a) * r];
    }, (u, v) => tint(hair, .92 + .18 * Math.sin(u * Math.PI) + .06 * Math.sin(TAU * v)),
      (p) => [p[0] + .04, p[1], p[2]]);

    // Coral-red twin-tail ribbon bow & trailing tails anchored cleanly at twin-tail roots
    const [rx, ry, rz] = [-.068, .018, side * .080];
    for (const wy of [-1, 1]) {
      const c0 = [rx, ry, rz], w0 = [rx - .024, ry + wy * .034, rz + side * .036];
      const w1 = [rx - .034, ry + wy * .008, rz + side * .038];
      const tailEnd = [rx - .062, ry - .072, rz + side * (wy > 0 ? .028 : .004)];
      const bowCol = wy > 0 ? ribbonCol : ribbonShade;
      const nBow = normalize(cross(subtract(w0, c0), subtract(w1, c0)));
      const nSafe = dot(nBow, [-1, 0, side]) >= 0 ? nBow : nBow.map(val => -val);
      mesh.triangle(
        c0.map((val, k) => center[k] + gain[k] * val),
        w0.map((val, k) => center[k] + gain[k] * val),
        w1.map((val, k) => center[k] + gain[k] * val),
        bowCol,
        nSafe,
      );
      const tL = [rx - .006, ry - .004, rz + side * (wy > 0 ? .012 : -.004)];
      const nTail = normalize([-1, .2, side * .3]);
      mesh.triangle(
        c0.map((val, k) => center[k] + gain[k] * val),
        tL.map((val, k) => center[k] + gain[k] * val),
        tailEnd.map((val, k) => center[k] + gain[k] * val),
        bowCol,
        nTail,
      );
    }
  }
}

/**
 * Sailor blouse, navy collar flap with white trim, front ribbon, and pleated cycling mini-skirt.
 * @param {Shape} mesh @param {Readonly<SkinSpec>} spec
 */
function emitShirt(mesh, spec) {
  const cloth = rgb(spec.palette.shirt);
  const navy = rgb(spec.palette.pants);
  const navyShade = tint(navy, .78);
  const cream = [.96, .97, .98];
  const ribbon = [.88, .34, .41];

  // Slim youthful anime torso & narrow shoulders for authentic 1:5 head-to-body silhouette
  const sections = [
    [1.015, -.208, .084, .106, .010], [1.072, -.180, .098, .110, .008],
    [1.198, -.130, .106, .120, .000], [1.320, -.082, .098, .132, .001],
    [1.376, -.061, .088, .130, .004], [1.404, -.049, .078, .110, .004],
    [1.425, -.030, .050, .058, -.016],
  ];
  const cols = 12, start = mesh.vertices.length / 11;
  for (let j = 0; j < sections.length; j++) for (let i = 0; i <= cols; i++) {
    const a = TAU * i / cols, c = Math.cos(a), s = Math.sin(a);
    const row = sections[j], before = sections[Math.max(j - 1, 0)], after = sections[Math.min(j + 1, sections.length - 1)];
    const p = [row[1] + row[2] * c, row[0] + row[4] * c, row[3] * s];
    const along = [-row[2] * s, -row[4] * s, row[3] * c];
    const up = [after[1] - before[1] + (after[2] - before[2]) * c, after[0] - before[0] + (after[4] - before[4]) * c, (after[3] - before[3]) * s];
    mesh.vertex(p, normalize(cross(up, along)), cloth);
    if (i && j) { const d = start + j * (cols + 1) + i, b = d - cols - 1; mesh.indices.push(b - 1, d, b, b - 1, d - 1, d); }
  }

  // Navy sailor collar flap draping neatly across slim shoulders & upper back
  const collarTop = [[-.102, 1.426, -.066], [-.128, 1.430, 0], [-.102, 1.426, .066]];
  const collarBot = [[-.224, 1.245, -.102], [-.242, 1.242, 0], [-.224, 1.245, .102]];
  const collarTrim = [[-.227, 1.230, -.104], [-.245, 1.227, 0], [-.227, 1.230, .104]];
  const backN = normalize([-.85, .52, 0]);
  for (let i = 0; i < 2; i++) {
    mesh.quad(collarTop[i], collarBot[i], collarBot[i + 1], collarTop[i + 1], navy, backN);
    mesh.quad(collarBot[i], collarTrim[i], collarTrim[i + 1], collarBot[i + 1], cream, backN);
  }
  for (const side of [-1, 1]) {
    const shTop = [-.064, 1.404, side * .116], shFront = [.040, 1.385, side * .026];
    const backCorner = [-.102, 1.426, side * .066], backLow = [-.224, 1.245, side * .102];
    const nSide = normalize([.2, .7, side * .68]);
    mesh.triangle(backCorner, shTop, shFront, navy, nSide);
    mesh.triangle(backCorner, backLow, shTop, navyShade, normalize([-.55, .45, side * .70]));
  }

  // Coral-red front sailor neck ribbon
  const rTop = [.046, 1.382, 0], rL = [.054, 1.320, -.026], rR = [.054, 1.320, .026];
  mesh.triangle(rTop, rL, rR, ribbon, normalize([.95, .25, 0]));

  // Cute pleated cycling mini-skirt flaring softly over navy shorts
  const skirtCols = 12;
  for (let i = 0; i < skirtCols; i++) {
    const a0 = TAU * i / skirtCols, a1 = TAU * (i + 1) / skirtCols;
    const pleat = i % 2 === 0 ? 1.06 : 0.96;
    const [wx, wy] = [-.204, 1.040], [hx, hy] = [-.244, .928], [sx, sy] = [-.250, .912];
    const w0 = [wx + .112 * Math.cos(a0), wy + .010 * Math.cos(a0), .136 * Math.sin(a0)];
    const w1 = [wx + .112 * Math.cos(a1), wy + .010 * Math.cos(a1), .136 * Math.sin(a1)];
    const h0 = [hx + .176 * pleat * Math.cos(a0), hy + .012 * Math.cos(a0), .198 * pleat * Math.sin(a0)];
    const h1 = [hx + .176 * (i % 2 === 0 ? 0.96 : 1.06) * Math.cos(a1), hy + .012 * Math.cos(a1), .198 * (i % 2 === 0 ? 0.96 : 1.06) * Math.sin(a1)];
    const s0 = [sx + .184 * pleat * Math.cos(a0), sy + .012 * Math.cos(a0), .206 * pleat * Math.sin(a0)];
    const s1 = [sx + .184 * (i % 2 === 0 ? 0.96 : 1.06) * Math.cos(a1), sy + .012 * Math.cos(a1), .206 * (i % 2 === 0 ? 0.96 : 1.06) * Math.sin(a1)];
    const nOut = normalize([Math.cos((a0 + a1) * .5), .32, Math.sin((a0 + a1) * .5)]);
    mesh.quad(w0, h0, h1, w1, i % 2 === 0 ? navy : navyShade, nOut);
    mesh.quad(h0, s0, s1, h1, cream, nOut);
  }
}

/**
 * Replace the canonical declaration's body and head with the anime girl model.
 * @param {Shape} mesh @param {import('./skin-animation.js').ScaledSkinPart} part
 * @param {Readonly<SkinSpec>} spec @returns {boolean}
 */
export function emitEverydayPart(mesh, part, spec) {
  if (part.id === 'body') { emitShirt(mesh, spec); return true; }
  if (part.id === 'head') emitEverydayFace(mesh, spec);
  return part.anchor === 'head' || part.id.endsWith('_collar');
}
