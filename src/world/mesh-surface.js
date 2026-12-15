// @ts-check
import { ROAD_CELL, streetCell } from './spatial-grid.js';

/**
 * @typedef {{ x: number, y: number, z: number, dx: number, dz: number, ex: number, ez: number,
 * dy: number, ey: number, inverse: number, minX: number, maxX: number, minZ: number, maxZ: number,
 * hard: boolean }} SurfaceTriangle
 * @typedef {{ cells: Map<number, SurfaceTriangle[]>, largeFaces: SurfaceTriangle[] }} SurfaceIndex
 * @typedef {import('../core/mesh-channels.js').Channel} Channel
 * @typedef {{vertices: Float64Array, indices: Uint32Array, channels?: Channel[]}} PreparedGeometry
 * @typedef {{positions: Float64Array, offsets: Uint32Array, cells: Map<number, number[]>, largeFaces: number[]}} PreparedIndex
 */

/** @type {readonly SurfaceTriangle[]} */
const noFaces = [];
/** @type {readonly number[]} */
const noOffsets = [];

/** @type {WeakMap<Float64Array | Channel, WeakMap<Uint32Array, {maxCellsPerFace: number, index: WeakRef<PreparedIndex>}>>} */
const preparedTerrain = new WeakMap();

/**
 * Borrowed terrain outlives the upload. A cell needs only offsets into its
 * immutable index stream, in draw order. Never use this for editable layers
 * whose vertices can be detached or reused as soon as the upload completes.
 * @param {PreparedGeometry} geometry @param {number} limit
 * @returns {PreparedIndex}
 */
function indexOffsets(geometry, limit) {
  const channel = geometry.channels?.[0];
  const v = channel?.values ?? geometry.vertices;
  const ix = geometry.indices.map(i => channel ? channel.ids[i]*3 : i*11);
  /** @type {Map<number, number[]>} */
  const cells = new Map();
  const largeFaces = [];
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i], b = ix[i+1], c = ix[i+2];
    const det = (v[b]-v[a])*(v[c+2]-v[a+2]) - (v[b+2]-v[a+2])*(v[c]-v[a]);
    if (Math.abs(det) < .000001) continue;
    const left = Math.floor(Math.min(v[a], v[b], v[c]) / ROAD_CELL);
    const right = Math.floor(Math.max(v[a], v[b], v[c]) / ROAD_CELL);
    const top = Math.floor(Math.min(v[a+2], v[b+2], v[c+2]) / ROAD_CELL);
    const bottom = Math.floor(Math.max(v[a+2], v[b+2], v[c+2]) / ROAD_CELL);
    if ((right-left+1) * (bottom-top+1) > limit) {
      largeFaces.push(i);
      continue;
    }
    for (let col = left; col <= right; col++) for (let row = top; row <= bottom; row++) {
      const key = streetCell(col * ROAD_CELL, row * ROAD_CELL);
      const bucket = cells.get(key);
      if (bucket) bucket.push(i);
      else cells.set(key, [i]);
    }
  }
  return {positions: v, offsets: ix, cells, largeFaces};
}

/**
 * Index a whole immutable terrain supplied by its scene producer. A different index
 * stream or grid policy needs its own pass even when the vertex storage is shared.
 * Idle maps can release their collision objects independently of the prepared mesh.
 * @param {PreparedGeometry} geometry
 * @param {number} maxCellsPerFace
 * @returns {PreparedIndex}
 */
export function preparedTerrainIndex(geometry, maxCellsPerFace) {
  const { indices } = geometry;
  const vertices = geometry.channels?.[0] ?? geometry.vertices;
  if (typeof WeakRef === 'undefined') {
    return indexOffsets(geometry, maxCellsPerFace);
  }
  let byIndices = preparedTerrain.get(vertices);
  if (!byIndices) preparedTerrain.set(vertices, byIndices = new WeakMap());
  const previous = byIndices.get(indices);
  if (previous?.maxCellsPerFace === maxCellsPerFace) {
    const cached = previous.index.deref();
    if (cached) return cached;
  }
  const index = indexOffsets(geometry, maxCellsPerFace);
  byIndices.set(indices, { maxCellsPerFace, index: new WeakRef(index) });
  return index;
}

/**
 * Index a range of triangles from the scene's actual mesh.
 * @param {{ vertices: ArrayLike<number>, indices: ArrayLike<number> }} mesh
 * @param {number} from
 * @param {number} to
 * @param {{ index?: SurfaceIndex, hard?: boolean, upwardOnly?: boolean, maxCellsPerFace?: number }} [options]
 * @returns {SurfaceIndex}
 */
export function indexSurfaceTriangles(mesh, from, to, {
  index = { cells: new Map(), largeFaces: [] }, hard = false, upwardOnly = false, maxCellsPerFace = Infinity,
} = {}) {
  const { vertices, indices } = mesh;
  for (let i = from; i < to; i += 3) {
    const a = indices[i] * 11, b = indices[i + 1] * 11, c = indices[i + 2] * 11;
    if (upwardOnly && vertices[a + 4] + vertices[b + 4] + vertices[c + 4] < .6) continue;
    const x = vertices[a], z = vertices[a + 2], y = vertices[a + 1];
    const bx = vertices[b], bz = vertices[b + 2], cx = vertices[c], cz = vertices[c + 2];
    const dx = bx - x, dz = bz - z, ex = cx - x, ez = cz - z;
    const det = dx * ez - dz * ex;
    if (Math.abs(det) < .000001) continue;
    const minX = Math.min(x, bx, cx), maxX = Math.max(x, bx, cx);
    const minZ = Math.min(z, bz, cz), maxZ = Math.max(z, bz, cz);
    const triangle = {
      x, z, y, dx, dz, ex, ez, dy: vertices[b + 1] - y, ey: vertices[c + 1] - y,
      inverse: 1 / det, minX, maxX, minZ, maxZ, hard,
    };
    const left = Math.floor(minX / ROAD_CELL), right = Math.floor(maxX / ROAD_CELL);
    const firstRow = Math.floor(minZ / ROAD_CELL), lastRow = Math.floor(maxZ / ROAD_CELL);
    // A map-sized base quad needs only one copy of each face.
    if ((right - left + 1) * (lastRow - firstRow + 1) > maxCellsPerFace) {
      index.largeFaces.push(triangle);
      continue;
    }
    for (let col = left; col <= right; col++) {
      for (let row = firstRow; row <= lastRow; row++) {
        const key = streetCell(col * ROAD_CELL, row * ROAD_CELL);
        let bucket = index.cells.get(key);
        if (!bucket) index.cells.set(key, bucket = []);
        bucket.push(triangle);
      }
    }
  }
  return index;
}

/**
 * @param {SurfaceIndex | PreparedIndex | null | undefined} index
 * @param {number} x
 * @param {number} z
 * @returns {{ height: number, hard: boolean } | null}
 */
export function sampleMeshSurface(index, x, z) {
  if (!index) return null;
  if ('offsets' in index) return samplePrepared(index, x, z);
  const local = index.cells.get(streetCell(x, z)) ?? noFaces;
  const { largeFaces } = index, count = largeFaces.length + local.length;
  let top = -Infinity, hard = false;
  for (let i = 0; i < count; i++) {
    const face = i < largeFaces.length ? largeFaces[i] : local[i - largeFaces.length];
    if (x < face.minX || x > face.maxX || z < face.minZ || z > face.maxZ) continue;
    const dx = x - face.x, dz = z - face.z;
    const u = (dx * face.ez - dz * face.ex) * face.inverse;
    const v = (face.dx * dz - face.dz * dx) * face.inverse;
    if (u < -.00001 || v < -.00001 || u + v > 1.00001) continue;
    const height = face.y + u * face.dy + v * face.ey;
    if (height >= top - .00001) {
      top = height;
      hard = face.hard;
    }
  }
  return top === -Infinity ? null : { height: top, hard };
}

/** Match the editable path's bounds, determinant cut, arithmetic order and
 * last-hit tie rule. Prepared terrain has no hard-paving overlays.
 * @param {PreparedIndex} index @param {number} x @param {number} z
 */
function samplePrepared({positions: p, offsets: ix, cells, largeFaces}, x, z) {
  const local = cells.get(streetCell(x, z)) ?? noOffsets;
  const count = largeFaces.length + local.length;
  let top = -Infinity;
  for (let j = 0; j < count; j++) {
    const i = j < largeFaces.length ? largeFaces[j] : local[j-largeFaces.length];
    const a = ix[i], b = ix[i+1], c = ix[i+2];
    const ax = p[a], bx = p[b], cx = p[c];
    if (x < Math.min(ax,bx,cx) || x > Math.max(ax,bx,cx)) continue;
    const az = p[a+2], bz = p[b+2], cz = p[c+2];
    if (z < Math.min(az,bz,cz) || z > Math.max(az,bz,cz)) continue;
    const dx = bx-ax, dz = bz-az, ex = cx-ax, ez = cz-az;
    const det = dx*ez - dz*ex;
    const inverse = 1/det;
    const u = ((x-ax)*ez - (z-az)*ex)*inverse;
    const v = (dx*(z-az) - dz*(x-ax))*inverse;
    if (u < -.00001 || v < -.00001 || u+v > 1.00001) continue;
    const y = p[a+1], height = y + u*(p[b+1]-y) + v*(p[c+1]-y);
    if (height >= top - .00001) top = height;
  }
  return top === -Infinity ? null : {height: top, hard: false};
}
