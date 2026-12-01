// @ts-check
import { ROAD_Y, cross, mix, normalize, subtract } from '../../../core/math.js';
import { ROAD_CELL, courseFrame, putObstacle, streetCell } from '../../geometry.js';

/** @typedef {[number, number]} Point */
/** @typedef {[number, number, number]} Point3 */
/** @typedef {Point[]} Polygon */
/** @typedef {{ minX: number, maxX: number, minZ: number, maxZ: number }} Bounds */
/** @typedef {{ kind: 'paved' | 'gravel', color: string, shoulder?: string }} Material */
/** @typedef {ReturnType<typeof import('../../geometry.js').travelTable>} RoadPath */
/** @typedef {{ path: RoadPath, halfWidthAt: (distance: number) => number, materialAt: (distance: number) => Material, breaks?: number[], step?: number }} RoadStrip */
/** @typedef {{ polygon: Polygon, bounds: Bounds, material: Material, color: string, heights?: number[] }} RoadFace */
/** @typedef {Pick<import('../../../core/shape.js').Shape, 'triangle'>} MeshSink */

const epsilon = 1e-7;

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

/** @param {Polygon} polygon @param {Point} a @param {Point} b */
function splitAtEdge(polygon, a, b) {
  /** @type {Polygon} */
  const inside = [], outside = [];
  let previous = polygon[polygon.length - 1], previousSide = turn(a, b, previous);
  for (const p of polygon) {
    const side = turn(a, b, p);
    if ((side > epsilon && previousSide < -epsilon) || (side < -epsilon && previousSide > epsilon)) {
      const t = previousSide / (previousSide - side);
      /** @type {Point} */
      const intersection = [mix(previous[0], p[0], t), mix(previous[1], p[1], t)];
      inside.push(intersection);
      outside.push(intersection);
    }
    if (side >= -epsilon) inside.push(p);
    if (side <= epsilon) outside.push(p);
    previous = p;
    previousSide = side;
  }
  return { inside, outside };
}

// Clip convex fragments against previously emitted faces. Preserve the original
// polygon if the triangles only touch, so adjacent road strips stay cheap.
/** @param {Polygon} polygon @param {Polygon} triangle @returns {Polygon[]} */
function subtractFace(polygon, triangle) {
  /** @type {Polygon[]} */
  const pieces = [];
  let inside = polygon;
  for (let i = 0; i < 3; i++) {
    const split = splitAtEdge(inside, triangle[i], triangle[(i + 1) % 3]);
    if (area2(split.inside) <= epsilon) return [polygon];
    if (area2(split.outside) > epsilon) pieces.push(split.outside);
    inside = split.inside;
  }
  return pieces;
}

/** @param {RoadPath} path @param {number} distance @param {number} half @param {number[]} lanes @returns {Polygon} */
function section(path, distance, half, lanes) {
  const { p, side } = courseFrame(path, distance);
  return lanes.map(lane => [p[0] + side[0] * half * lane, p[2] + side[2] * half * lane]);
}

/** @param {RoadStrip[]} strips @param {{ heightAt: (x: number, z: number) => number, step: number }} options */
export function buildRoadCoverage(strips, { heightAt, step }) {
  /** @type {Map<number, RoadFace[]>} */
  const cells = new Map();
  /** @type {RoadFace[]} */
  const faces = [];

  /** @param {Polygon} polygon */
  function uncovered(polygon) {
    const bounds = boundsOf(polygon);
    const candidates = new Set();
    for (let x = Math.floor(bounds.minX / ROAD_CELL); x <= Math.floor(bounds.maxX / ROAD_CELL); x++) {
      for (let z = Math.floor(bounds.minZ / ROAD_CELL); z <= Math.floor(bounds.maxZ / ROAD_CELL); z++) {
        for (const face of cells.get(x * 4096 + z) ?? []) {
          if (overlaps(bounds, face.bounds)) candidates.add(face);
        }
      }
    }
    let pieces = [area2(polygon) < 0 ? polygon.slice().reverse() : polygon];
    for (const face of candidates) {
      pieces = pieces.flatMap(piece => overlaps(boundsOf(piece), face.bounds) ? subtractFace(piece, face.polygon) : [piece]);
      if (!pieces.length) break;
    }
    return pieces;
  }

  /** @param {Polygon} polygon @param {Material} material @param {string} color */
  function cover(polygon, material, color) {
    if (Math.abs(area2(polygon)) <= epsilon) return;
    for (const piece of uncovered(polygon)) {
      for (let i = 2; i < piece.length; i++) {
        const triangle = [piece[0], piece[i - 1], piece[i]];
        if (area2(triangle) <= epsilon) continue;
        const bounds = boundsOf(triangle);
        const face = { polygon: triangle, bounds, material, color };
        faces.push(face);
        const { minX, maxX, minZ, maxZ } = bounds;
        putObstacle(cells, face, (minX + maxX) / 2, (minZ + maxZ) / 2, (maxX - minX) / 2, (maxZ - minZ) / 2);
      }
    }
  }

  for (const { path, halfWidthAt, materialAt, breaks = [], step: sampleStep = step } of strips) {
    const endpoints = [0, ...breaks, path.length];
    for (let i = 1; i < endpoints.length; i++) {
      const from = endpoints[i - 1], to = endpoints[i];
      const material = materialAt((from + to) / 2);
      const lanes = material.shoulder ? [-1, -.81, 0, .81, 1] : [-1, 0, 1];
      const count = Math.ceil((to - from) / sampleStep);
      let a = section(path, from, halfWidthAt(from), lanes);
      for (let j = 1; j <= count; j++) {
        const d = mix(from, to, j / count);
        const b = section(path, d, halfWidthAt(d), lanes);
        for (let lane = 1; lane < lanes.length; lane++) {
          const color = (lane === 1 || lane === lanes.length - 1) && material.shoulder || material.color;
          cover([a[lane - 1], b[lane - 1], b[lane]], material, color);
          cover([a[lane - 1], b[lane], a[lane]], material, color);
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
      return { polygon: face.polygon, color: face.color, heights };
    });

    for (const { polygon, color, heights } of preparedFaces) {
      const [a, b, c] = polygon.map(([x, z], i) => /** @type {Point3} */ ([x, heights[i], z]));
      const normal = normalize(cross(subtract(c, a), subtract(b, a)));
      // A shallow base under the deck seals sub-pixel joints on sloped crossings.
      bed.triangle([a[0], a[1] - bedDepth, a[2]], [c[0], c[1] - bedDepth, c[2]], [b[0], b[1] - bedDepth, b[2]], color, normal);
      /** @type {Point3[]} */
      const outline = [];
      for (let i = 0; i < polygon.length; i++) {
        const p = polygon[i], q = polygon[(i + 1) % polygon.length];
        outline.push([p[0], heights[i], p[1]]);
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
        for (const { point: [x, z], t } of inserts) outline.push([x, mix(heights[i], heights[(i + 1) % 3], t), z]);
      }

      if (outline.length === 3) {
        mesh.triangle(a, c, b, color, normal);
        continue;
      }
      // Keep both sides of an edge split at matching stations. This removes
      // raster gaps when a clipped road segment meets an existing face.
      /** @type {Point3} */
      const center = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
      for (let i = 0; i < outline.length; i++) {
        mesh.triangle(center, outline[(i + 1) % outline.length], outline[i], color, normal);
      }
    }
  }

  /** @param {number} x @param {number} z */
  const materialAt = (x, z) => faceAt(x, z)?.material.kind ?? 'grass';

  return { deckAt, emit, uncovered, materialAt };
}
