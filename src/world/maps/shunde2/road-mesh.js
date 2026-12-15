// @ts-check
import { ROAD_Y, cross, lerpPoint, mix, normalize, subtract } from '../../../core/math.js';
import { ROAD_CELL, courseFrame, putObstacle, streetCell } from '../../geometry.js';

/** @typedef {[number, number]} Point */
/** @typedef {[number, number]} UV */
/** @typedef {[number, number, number]} Point3 */
/** @typedef {Point[]} Polygon */
/** @typedef {{ minX: number, maxX: number, minZ: number, maxZ: number }} Bounds */
/** @typedef {{ kind: 'paved' | 'gravel', color: string, shoulder?: string }} Material */
/** @typedef {ReturnType<typeof import('../../geometry.js').travelTable>} RoadPath */
/** @typedef {{ path: RoadPath, halfWidthAt: (distance: number) => number, materialAt: (distance: number) => Material, breaks?: number[], step?: number, markings?: boolean }} RoadStrip */
/** @typedef {{ polygon: Polygon, uvs?: UV[], bounds: Bounds, material: Material, color: string, heights?: number[] }} RoadFace */
/** @typedef {Pick<import('../../../core/shape.js').Shape, 'triangle'>} MeshSink */
/** @typedef {[Point3, Point3]} RoadEdge */
/** @typedef {Pick<import('../../../core/shape.js').Shape, 'triangle' | 'quad'>} VergeSink */

const epsilon = 1e-7;

// The riding query needs the original clipped triangles in insertion order.
// The render mesh cannot substitute for them: stitched edges and extra centre
// fans would change the epsilon test at a material boundary.
/** @param {RoadFace[]} faces @returns {Float64Array} */
function materialTriangles(faces) {
  const data = new Float64Array(faces.length * 7);
  let i = 0;
  for (const {polygon, material} of faces) {
    for (const [x, z] of polygon) { data[i++] = x; data[i++] = z; }
    data[i++] = material.kind === 'paved' ? 1 : 0;
  }
  return data;
}

/** @param {Float64Array} data */
export function materialLookup(data) {
  /** @type {Map<number, number[]>} */
  const cells = new Map();
  for (let i = 0; i < data.length; i += 7) {
    const left = Math.min(data[i],data[i+2],data[i+4]), right = Math.max(data[i],data[i+2],data[i+4]);
    const top = Math.min(data[i+1],data[i+3],data[i+5]), bottom = Math.max(data[i+1],data[i+3],data[i+5]);
    putObstacle(cells, i, (left+right)/2, (top+bottom)/2, (right-left)/2, (bottom-top)/2);
  }
  /** @param {number} x @param {number} z @returns {'paved'|'gravel'|'grass'} */
  return function materialAt(x, z) {
    const offsets = cells.get(streetCell(x,z));
    if (offsets) for (const i of offsets) {
      const ax = data[i], az = data[i+1], bx = data[i+2], bz = data[i+3], cx = data[i+4], cz = data[i+5];
      if (x < Math.min(ax,bx,cx)-epsilon || x > Math.max(ax,bx,cx)+epsilon ||
          z < Math.min(az,bz,cz)-epsilon || z > Math.max(az,bz,cz)+epsilon) continue;
      if ((bx-ax)*(z-az)-(bz-az)*(x-ax) >= -epsilon &&
          (cx-bx)*(z-bz)-(cz-bz)*(x-bx) >= -epsilon &&
          (ax-cx)*(z-cz)-(az-cz)*(x-cx) >= -epsilon) return data[i+6] ? 'paved' : 'gravel';
    }
    return 'grass';
  };
}

/** @param {Point} a @param {Point} b @param {Point} p */
const turn = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);

/** @param {Polygon} polygon @returns {Bounds} */
function boundsOf(polygon) {
  const xs = polygon.map(p => p[0]), zs = polygon.map(p => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
}

/** @param {Bounds} a @param {Bounds} b */
const overlaps = (a, b) => a.minX < b.maxX && b.minX < a.maxX && a.minZ < b.maxZ && b.minZ < a.maxZ;

/** @param {Polygon} polygon */
function area2(polygon) {
  let sum = 0;
  for (let i = 2; i < polygon.length; i++) sum += turn(polygon[0], polygon[i - 1], polygon[i]);
  return sum;
}

/** @param {Polygon} polygon @param {Point} a @param {Point} b @param {UV[]} uvs */
function splitAtEdge(polygon, a, b, uvs) {
  /** @type {Polygon} */
  const inside = [], outside = [];
  /** @type {UV[]} */
  const insideUvs = [], outsideUvs = [];
  let previous = polygon[polygon.length - 1], previousSide = turn(a, b, previous);
  let previousUv = uvs[uvs.length - 1];
  for (let idx = 0; idx < polygon.length; idx++) {
    const p = polygon[idx], uv = uvs[idx];
    const side = turn(a, b, p);
    if ((side > epsilon && previousSide < -epsilon) || (side < -epsilon && previousSide > epsilon)) {
      const t = previousSide / (previousSide - side);
      /** @type {Point} */
      const intersection = [mix(previous[0], p[0], t), mix(previous[1], p[1], t)];
      /** @type {UV} */
      const interUv = [mix(previousUv[0], uv[0], t), mix(previousUv[1], uv[1], t)];
      inside.push(intersection);
      outside.push(intersection);
      insideUvs.push(interUv);
      outsideUvs.push(interUv);
    }
    if (side >= -epsilon) {
      inside.push(p);
      insideUvs.push(uv);
    }
    if (side <= epsilon) {
      outside.push(p);
      outsideUvs.push(uv);
    }
    previous = p;
    previousSide = side;
    previousUv = uv;
  }
  return { inside, insideUvs, outside, outsideUvs };
}

// Clip convex fragments against previously emitted faces. Preserve the original
// polygon if the triangles only touch, so adjacent road strips stay cheap.
/** @param {Polygon} polygon @param {UV[]} uvs @param {Polygon} triangle @returns {{ poly: Polygon, uvs: UV[] }[]} */
function subtractFace(polygon, uvs, triangle) {
  /** @type {{ poly: Polygon, uvs: UV[] }[]} */
  const pieces = [];
  let inside = polygon, curUvs = uvs;
  for (let i = 0; i < 3; i++) {
    const split = splitAtEdge(inside, triangle[i], triangle[(i + 1) % 3], curUvs);
    if (area2(split.inside) <= epsilon) return [{ poly: polygon, uvs }];
    if (area2(split.outside) > epsilon) pieces.push({ poly: split.outside, uvs: split.outsideUvs });
    inside = split.inside;
    curUvs = split.insideUvs;
  }
  return pieces;
}

/** @param {RoadPath} path @param {number} distance @param {number} half @param {number[]} lanes @param {number} vTag @returns {{ points: Polygon, uvs: UV[] }} */
function section(path, distance, half, lanes, vTag) {
  const { p, side } = courseFrame(path, distance);
  return {
    points: lanes.map(lane => [p[0] + side[0] * half * lane, p[2] + side[2] * half * lane]),
    uvs: lanes.map(lane => [lane, vTag]),
  };
}

/** @param {RoadStrip[]} strips @param {{ heightAt: (x: number, z: number) => number, step: number }} options */
export function buildRoadCoverage(strips, { heightAt, step }) {
  /** @type {Map<number, RoadFace[]>} */
  const cells = new Map();
  /** @type {RoadFace[]} */
  const faces = [];

  /** @param {Polygon} polygon @param {UV[]} uvs */
  function uncoveredWithUvs(polygon, uvs) {
    const bounds = boundsOf(polygon);
    const candidates = new Set();
    for (let x = Math.floor(bounds.minX / ROAD_CELL); x <= Math.floor(bounds.maxX / ROAD_CELL); x++) {
      for (let z = Math.floor(bounds.minZ / ROAD_CELL); z <= Math.floor(bounds.maxZ / ROAD_CELL); z++) {
        for (const face of cells.get(x * 4096 + z) ?? []) {
          if (overlaps(bounds, face.bounds)) candidates.add(face);
        }
      }
    }
    const flip = area2(polygon) < 0;
    let pieces = [{
      poly: flip ? polygon.slice().reverse() : polygon,
      uvs: flip ? uvs.slice().reverse() : uvs,
    }];
    for (const face of candidates) {
      pieces = pieces.flatMap(piece => overlaps(boundsOf(piece.poly), face.bounds)
        ? subtractFace(piece.poly, piece.uvs, face.polygon)
        : [piece]);
      if (!pieces.length) break;
    }
    return pieces;
  }

  /** @param {Polygon} polygon @returns {Polygon[]} */
  function uncovered(polygon) {
    return uncoveredWithUvs(polygon, polygon.map(() => /** @type {UV} */ ([0, 0]))).map(piece => piece.poly);
  }

  /** @param {Polygon} polygon @param {Material} material @param {string} color @param {UV[]} uvs */
  function cover(polygon, material, color, uvs) {
    if (Math.abs(area2(polygon)) <= epsilon) return;
    for (const { poly: piece, uvs: pieceUvs } of uncoveredWithUvs(polygon, uvs)) {
      for (let i = 2; i < piece.length; i++) {
        const triangle = [piece[0], piece[i - 1], piece[i]];
        if (area2(triangle) <= epsilon) continue;
        /** @type {UV[]} */
        const triUvs = [pieceUvs[0], pieceUvs[i - 1], pieceUvs[i]];
        const bounds = boundsOf(triangle);
        const face = { polygon: triangle, uvs: triUvs, bounds, material, color };
        faces.push(face);
        const { minX, maxX, minZ, maxZ } = bounds;
        putObstacle(cells, face, (minX + maxX) / 2, (minZ + maxZ) / 2, (maxX - minX) / 2, (maxZ - minZ) / 2);
      }
    }
  }

  for (const { path, halfWidthAt, materialAt, breaks = [], step: sampleStep = step, markings = true } of strips) {
    const endpoints = [0, ...breaks, path.length];
    for (let i = 1; i < endpoints.length; i++) {
      const from = endpoints[i - 1], to = endpoints[i];
      const material = materialAt((from + to) / 2);
      const vTagAt = (/** @type {number} */ d) => (material.kind !== 'paved' ? -1.0 : markings === false ? -2.0 : d + 1.0);
      const lanes = material.shoulder ? [-1, -.81, 0, .81, 1] : [-1, 0, 1];
      const count = Math.ceil((to - from) / sampleStep);
      let a = section(path, from, halfWidthAt(from), lanes, vTagAt(from));
      for (let j = 1; j <= count; j++) {
        const d = mix(from, to, j / count);
        const b = section(path, d, halfWidthAt(d), lanes, vTagAt(d));
        for (let lane = 1; lane < lanes.length; lane++) {
          const color = (lane === 1 || lane === lanes.length - 1) && material.shoulder || material.color;
          cover(
            [a.points[lane - 1], b.points[lane - 1], b.points[lane]],
            material,
            color,
            [a.uvs[lane - 1], b.uvs[lane - 1], b.uvs[lane]],
          );
          cover(
            [a.points[lane - 1], b.points[lane], a.points[lane]],
            material,
            color,
            [a.uvs[lane - 1], b.uvs[lane], a.uvs[lane]],
          );
        }
        a = b;
      }
    }
  }

  /** @param {number} x @param {number} z */
  function faceAt(x, z) {
    /** @type {Point} */
    const p = [x, z];
    return cells.get(streetCell(x, z))?.find(({ polygon: [a, b, c], bounds }) =>
      x >= bounds.minX - epsilon && x <= bounds.maxX + epsilon &&
      z >= bounds.minZ - epsilon && z <= bounds.maxZ + epsilon &&
      turn(a, b, p) >= -epsilon && turn(b, c, p) >= -epsilon && turn(c, a, p) >= -epsilon) ?? null;
  }

  /** @param {Polygon} polygon @param {number[]} heights @param {Point} p */
  function faceHeight([a, b, c], [y0, y1, y2], p) {
    return (y0 * turn(b, c, p) + y1 * turn(c, a, p) + y2 * turn(a, b, p)) / turn(a, b, c);
  }

  /** @param {number} x @param {number} z */
  function deckAt(x, z) {
    const face = faceAt(x, z);
    return face?.heights ? faceHeight(face.polygon, face.heights, [x, z]) : null;
  }

  /** @param {Point} p */
  const pointKey = ([x, z]) => `${x.toFixed(7)}:${z.toFixed(7)}`;

  /** @param {MeshSink} mesh @param {MeshSink} bed @param {number} bedDepth */
  function emit(mesh, bed, bedDepth) {
    /** @type {Map<string, number>} */
    const heightsByPoint = new Map();
    /** @type {Map<number, Point[]>} */
    const pointsByCell = new Map();
    /** @type {Map<string, RoadEdge>} */
    const perimeter = new Map();
    const preparedFaces = faces.map(face => {
      const heights = face.polygon.map((p, i) => {
        const [x, z] = p, key = pointKey(p);
        if (heightsByPoint.has(key)) return /** @type {number} */ (heightsByPoint.get(key));
        // A clipped edge can land halfway along another face. Use that face's
        // plane to meet it at the same height, even on an inclined junction.
        const height = face.heights?.[i] ?? deckAt(x, z) ?? heightAt(x, z) + ROAD_Y;
        heightsByPoint.set(key, height);
        putObstacle(pointsByCell, p, x, z, epsilon, epsilon);
        return height;
      });
      face.heights = heights;
      return { polygon: face.polygon, uvs: face.uvs ?? /** @type {UV[]} */ ([[0, 0], [0, 0], [0, 0]]), color: face.color, heights };
    });

    for (const { polygon, uvs, color, heights } of preparedFaces) {
      const [a, b, c] = polygon.map(([x, z], i) => /** @type {Point3} */ ([x, heights[i], z]));
      const normal = normalize(cross(subtract(c, a), subtract(b, a)));
      // A shallow base under the deck seals sub-pixel joints on sloped crossings.
      bed.triangle([a[0], a[1] - bedDepth, a[2]], [c[0], c[1] - bedDepth, c[2]], [b[0], b[1] - bedDepth, b[2]], color, normal);
      /** @type {Point3[]} */
      const outline = [];
      /** @type {UV[]} */
      const outlineUvs = [];
      for (let i = 0; i < polygon.length; i++) {
        const nextIdx = (i + 1) % polygon.length;
        const p = polygon[i], q = polygon[nextIdx];
        const uvP = uvs[i], uvQ = uvs[nextIdx];
        outline.push([p[0], heights[i], p[1]]);
        outlineUvs.push(uvP);
        const dx = q[0] - p[0], dz = q[1] - p[1], span = dx * dx + dz * dz;
        const bounds = boundsOf([p, q]), candidates = new Set();
        for (let x = Math.floor(bounds.minX / ROAD_CELL); x <= Math.floor(bounds.maxX / ROAD_CELL); x++) {
          for (let z = Math.floor(bounds.minZ / ROAD_CELL); z <= Math.floor(bounds.maxZ / ROAD_CELL); z++) {
            for (const point of pointsByCell.get(x * 4096 + z) ?? []) candidates.add(point);
          }
        }
        const inserts = [];
        for (const point of candidates) {
          const t = ((point[0] - p[0]) * dx + (point[1] - p[1]) * dz) / span;
          if (t > epsilon && t < 1 - epsilon && Math.abs(turn(p, q, point)) < epsilon) inserts.push({ t, point });
        }
        inserts.sort((left, right) => left.t - right.t);
        for (const { point: [x, z], t } of inserts) {
          outline.push([x, mix(heights[i], heights[nextIdx], t), z]);
          outlineUvs.push([mix(uvP[0], uvQ[0], t), mix(uvP[1], uvQ[1], t)]);
        }
      }

      // Paired edges are interior. Keep the split outline of the actual deck so
      // every surviving span has one road plane and its exact rendered heights.
      for (const [i, p] of outline.entries()) {
        const q = outline[(i + 1) % outline.length];
        const from = pointKey([p[0], p[2]]), to = pointKey([q[0], q[2]]);
        if (from === to) continue;
        const key = from < to ? `${from}|${to}` : `${to}|${from}`;
        if (!perimeter.delete(key)) perimeter.set(key, [p, q]);
      }
      if (outline.length === 3) {
        mesh.triangle(a, c, b, color, normal, [uvs[0], uvs[2], uvs[1]]);
        continue;
      }
      // Keep both sides of an edge split at matching stations. This removes
      // raster gaps when a clipped road segment meets an existing face.
      /** @type {Point3} */
      const center = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
      /** @type {UV} */
      const centerUv = [(uvs[0][0] + uvs[1][0] + uvs[2][0]) / 3, (uvs[0][1] + uvs[1][1] + uvs[2][1]) / 3];
      for (let i = 0; i < outline.length; i++) {
        const nextIdx = (i + 1) % outline.length;
        mesh.triangle(center, outline[nextIdx], outline[i], color, normal, [centerUv, outlineUvs[nextIdx], outlineUvs[i]]);
      }
    }
    return [...perimeter.values()];
  }

  /** @param {number} x @param {number} z */
  const materialAt = (x, z) => faceAt(x, z)?.material.kind ?? 'grass';

  return { deckAt, emit, uncovered, materialAt, materials: () => materialTriangles(faces) };
}

/**
 * Cut a verge where it meets the canal so the bank stays joined and the bridge spans open water.
 * @param {RoadEdge} edge @param {Polygon} water
 * @param {(x: number, z: number, polygon: Polygon) => boolean} inWater @returns {RoadEdge[]}
 */
export function dryVergeEdges(edge, water, inWater) {
  const [start, end] = edge, bounds = boundsOf([[start[0], start[2]], [end[0], end[2]]]);
  const cuts = [0, 1];
  for (const [i, a] of water.entries()) {
    const b = water[(i + 1) % water.length];
    if (Math.max(a[0], b[0]) < bounds.minX || Math.min(a[0], b[0]) > bounds.maxX ||
        Math.max(a[1], b[1]) < bounds.minZ || Math.min(a[1], b[1]) > bounds.maxZ) continue;
    const from = turn(a, b, [start[0], start[2]]), to = turn(a, b, [end[0], end[2]]);
    if (from * to >= 0) continue;
    const t = from / (from - to), x = mix(start[0], end[0], t), z = mix(start[2], end[2], t);
    if (x >= Math.min(a[0], b[0]) - epsilon && x <= Math.max(a[0], b[0]) + epsilon &&
        z >= Math.min(a[1], b[1]) - epsilon && z <= Math.max(a[1], b[1]) + epsilon) cuts.push(t);
  }
  cuts.sort((a, b) => a - b);
  /** @type {RoadEdge[]} */
  const spans = [];
  for (let i = 1; i < cuts.length; i++) {
    const from = cuts[i - 1], to = cuts[i], mid = (from + to) * .5;
    if (to - from <= epsilon || inWater(mix(start[0], end[0], mid), mix(start[2], end[2], mid), water)) continue;
    if (from === 0 && to === 1) return [edge];
    spans.push([/** @type {Point3} */ (lerpPoint(start, end, from)), /** @type {Point3} */ (lerpPoint(start, end, to))]);
  }
  return spans;
}

/** @param {RoadEdge} edge @param {Polygon} facet */
function clipVergeEdge([[px, , pz], [qx, , qz]], facet) {
  /** @type {Point} */
  const p = [px, pz];
  /** @type {Point} */
  const q = [qx, qz];
  // A segment on a tile or diagonal boundary belongs to the grass-side facet.
  if (!facet.some(point => turn(p, q, point) < -epsilon)) return null;
  let first = 0, last = 1;
  for (const [i, a] of facet.entries()) {
    const b = facet[(i + 1) % facet.length];
    const start = turn(a, b, p), end = turn(a, b, q);
    if (start < -epsilon && end < -epsilon) return null;
    if (start < -epsilon) first = Math.max(first, start / (start - end));
    if (end < -epsilon) last = Math.min(last, start / (start - end));
    if (last - first <= epsilon) return null;
  }
  return [first, last];
}

/**
 * Connect a deck edge to each grass facet it crosses. The vertical faces have
 * zero area in plan view, so the game's height queries ignore the seam itself.
 * @param {VergeSink} mesh @param {RoadEdge} edge @param {Polygon} facet
 * @param {(x: number, z: number) => number} groundAt @param {number[]} color
 * @param {{ minLift: number, up: number }} style
 */
export function emitRoadVerge(mesh, edge, facet, groundAt, color, { minLift, up }) {
  const range = clipVergeEdge(edge, facet);
  if (!range) return;
  const [start, end] = edge;
  const length = Math.hypot(end[0] - start[0], end[2] - start[2]);
  if (length <= epsilon) return;
  const [p, q] = range.map(t => start.map((value, i) => mix(value, end[i], t)));
  const floorP = [p[0], groundAt(p[0], p[2]), p[2]], floorQ = [q[0], groundAt(q[0], q[2]), q[2]];
  const liftP = p[1] - floorP[1], liftQ = q[1] - floorQ[1];
  if (Math.max(Math.abs(liftP), Math.abs(liftQ)) < minLift) return;
  const nx = (end[2] - start[2]) / length, nz = (start[0] - end[0]) / length;
  const normal = (/** @type {number} */ lift) => {
    const sign = Math.sign(lift);
    return normalize([nx * sign, up, nz * sign]);
  };
  if (liftP * liftQ < 0) {
    const crossing = p.map((value, i) => mix(value, q[i], liftP / (liftP - liftQ)));
    mesh.triangle(crossing, floorP, p, color, normal(liftP));
    mesh.triangle(floorQ, crossing, q, color, normal(liftQ));
  } else {
    mesh.quad(floorQ, floorP, p, q, color, normal(liftP + liftQ));
  }
}
