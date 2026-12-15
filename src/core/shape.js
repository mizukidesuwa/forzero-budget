import { TAU, UP, add, cross, dot, length, normalize, placement, rgb, scale, subtract, transform } from './math.js';
import { sceneStorage } from '../data/map-assets.js';

const ellipsoidAngles = new Map();

function sphereAngles(longitudes, latitudes) {
  const key = longitudes + '/' + latitudes;
  if (!ellipsoidAngles.has(key)) {
    const azimuths = Array.from({ length: longitudes + 1 }, (_, i) => {
      const angle = TAU * i / longitudes;
      return [Math.cos(angle), Math.sin(angle)];
    });
    const rings = Array.from({ length: latitudes + 1 }, (_, i) => {
      const angle = Math.PI * i / latitudes;
      return [Math.cos(angle), Math.sin(angle)];
    });
    ellipsoidAngles.set(key, { azimuths, rings });
  }
  return ellipsoidAngles.get(key);
}

/**
 * Visit the 18 quads and 8 triangles in mesh order, before placement.
 * @param {number[]} dimensions
 * @param {number} bevelFraction
 * @param {(face:number[][], normal:number[])=>void} visit
 */
export function beveledBoxFaces(dimensions, bevelFraction, visit) {
  const half = scale(dimensions, .5);
  const bevel = Math.min(...dimensions) * bevelFraction;
  const inner = half.map(value => value - bevel);
  const axes = [0, 1, 2], signs = [-1, 1];
  const corner = (direction, face) => direction.map((sign, axis) => sign * (axis === face ? half[axis] : inner[axis]));
  const emit = face => {
    const [a, b, c] = face;
    let normal = normalize(cross(subtract(b, a), subtract(c, a)));
    if (dot(a, normal) < 0) {
      face.reverse();
      normal = scale(normal, -1);
    }
    visit(face, normal);
  };
  for (const axis of axes) {
    const a = (axis + 1) % 3, b = (axis + 2) % 3;
    const point = (along, first, second, face) => {
      const direction = [];
      direction[axis] = along;
      direction[a] = first;
      direction[b] = second;
      return corner(direction, face);
    };
    for (const sign of signs) {
      emit([point(sign, -1, -1, axis), point(sign, 1, -1, axis), point(sign, 1, 1, axis), point(sign, -1, 1, axis)]);
    }
    for (const u of signs) for (const v of signs) {
      emit([point(-1, u, v, a), point(1, u, v, a), point(1, u, v, b), point(-1, u, v, b)]);
    }
  }
  for (const x of signs) for (const y of signs) for (const z of signs) {
    emit(axes.map(face => corner([x, y, z], face)));
  }
}

export class Shape {
  constructor() {
    this.vertices = [];
    this.indices = [];
  }

  clearGeometry() {
    this.vertices.length = this.indices.length = 0;
  }

  vertex(p, n, c, u = 0, v = 0) {
    const index = this.vertices.length / 11;
    this.vertices.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], u, v);
    return index;
  }

  /**
   * @param {number[]} a
   * @param {number[]} b
   * @param {number[]} c
   * @param {string | number[]} color
   * @param {number[]} [normal]
   * @param {[number, number][] | null} [uvs]
   */
  triangle(a, b, c, color, normal = UP, uvs = null) {
    const tint = rgb(color);
    const start = uvs
      ? this.vertex(a, normal, tint, uvs[0][0], uvs[0][1])
      : this.vertex(a, normal, tint);
    if (uvs) {
      this.vertex(b, normal, tint, uvs[1][0], uvs[1][1]);
      this.vertex(c, normal, tint, uvs[2][0], uvs[2][1]);
    } else {
      this.vertex(b, normal, tint);
      this.vertex(c, normal, tint);
    }
    this.indices.push(start, start + 1, start + 2);
  }

  quad(a, b, c, d, color, normal = UP) {
    const tint = rgb(color);
    const start = this.vertex(a, normal, tint, 0, 0);
    this.vertex(b, normal, tint, 1, 0);
    this.vertex(c, normal, tint, 1, 1);
    this.vertex(d, normal, tint, 0, 1);
    this.indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }

  box(center, dimensions, color, yaw = 0, roll = 0) {
    const [x, y, z] = scale(dimensions, 0.5);
    const m = placement(center, 0, yaw, roll);
    const coords = [[-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z], [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]];
    const p = coords.map(point => transform(m, point));
    const faces = [
      [4, 5, 6, 7, [0, 0, 1]], [1, 0, 3, 2, [0, 0, -1]],
      [0, 4, 7, 3, [-1, 0, 0]], [5, 1, 2, 6, [1, 0, 0]],
      [3, 7, 6, 2, UP], [0, 1, 5, 4, [0, -1, 0]]
    ];
    for (const [a, b, c, d, normal] of faces) {
      this.quad(p[a], p[b], p[c], p[d], color, transform(m, normal, 0));
    }
  }

  beveledBox(center, dimensions, color, bevelFraction, yaw = 0, roll = 0) {
    const pose = placement(center, 0, yaw, roll);
    beveledBoxFaces(dimensions, bevelFraction, (face, normal) => {
      const [p, q, r, s] = face.map(point => transform(pose, point));
      const direction = transform(pose, normal, 0);
      if (s) this.quad(p, q, r, s, color, direction);
      else this.triangle(p, q, r, color, direction);
    });
  }

  ellipsoid(p, radii, color, lon = 10, lat = 6, roll = 0, yaw = 0) {
    const m = placement(p, 0, yaw, roll);
    const start = this.vertices.length / 11;
    if (this.lodEllipsoids) this.lodEllipsoids.push({ start, lon, lat });
    const c = rgb(color);
    const [rx, ry, rz] = radii, { azimuths, rings } = sphereAngles(lon, lat);
    for (let j = 0; j <= lat; j++) {
      const [y, ring] = rings[j];
      for (let i = 0; i <= lon; i++) {
        const [cos, sin] = azimuths[i], x = cos * ring, z = sin * ring;
        const point = [x * rx, y * ry, z * rz];
        const normal = normalize([x / rx, y / ry, z / rz]);
        this.vertex(transform(m, point), transform(m, normal, 0), c);
        if (j && i) {
          const d = start + j * (lon + 1) + i;
          const a = d - lon - 2;
          if (j > 1) this.indices.push(a, a + 1, d);
          if (j < lat) this.indices.push(a, d, d - 1);
        }
      }
    }
  }

  tube(a, b, r1, r2, color, sides = 9, capped = true) {
    const axis = normalize(subtract(b, a));
    const u = normalize(cross(axis, Math.abs(axis[1]) > .85 ? [0, 0, 1] : UP));
    const v = cross(axis, u);
    const c = rgb(color);
    const start = this.vertices.length / 11;
    const taper = (r1 - r2) / Math.max(length(subtract(b, a)), 0.001);
    const bottom = [], top = [];
    for (let i = 0; i <= sides; i++) {
      const angle = TAU * i / sides;
      const n = add(scale(u, Math.cos(angle)), scale(v, Math.sin(angle)));
      const normal = normalize(add(n, scale(axis, taper)));
      bottom.push(add(a, scale(n, r1)));
      top.push(add(b, scale(n, r2)));
      this.vertex(bottom[i], normal, c);
      this.vertex(top[i], normal, c);
      if (i > 0) {
        const current = start + i * 2;
        this.indices.push(current - 2, current, current + 1, current - 2, current + 1, current - 1);
      }
    }
    if (capped) {
      for (let i = 1; i <= sides; i++) {
        this.triangle(a, bottom[i], bottom[i - 1], c, scale(axis, -1));
        this.triangle(b, top[i - 1], top[i], c, axis);
      }
    }
  }

  torus(radius, thickness, color, segments = 48, slices = 7, squash = 1) {
    const start = this.vertices.length / 11;
    const c = rgb(color);
    for (let i = 0; i <= segments; i++) {
      const a = TAU * i / segments;
      const x = Math.cos(a), y = Math.sin(a);
      for (let j = 0; j <= slices; j++) {
        const angle = TAU * j / slices;
        const out = Math.cos(angle);
        const r = radius + thickness * out;
        const side = Math.sin(angle);
        this.vertex([r * x, r * y, thickness * side * squash], [x * out, y * out, side], c);
        if (i && j) {
          const d = start + i * (slices + 1) + j;
          const b = d - slices - 1;
          this.indices.push(b - 1, b, d, b - 1, d, d - 1);
        }
      }
    }
  }
}

/** @typedef {{vertices: Float64Array, indices: Uint32Array, channels?: import('./mesh-channels.js').Channel[]}} PreparedGeometry */

/**
 * Read an immutable layer without expanding it into the editable Shape arrays.
 * @template {{vertices: ArrayLike<number>, indices: ArrayLike<number>, borrowedGeometry?: PreparedGeometry | null}} T
 * @param {T} shape
 * @returns {T | PreparedGeometry}
 */
export function readShapeGeometry(shape) {
  return shape.borrowedGeometry ?? shape;
}

// Large world layers stream directly into double-precision staging buffers.
// Only the live prefix is visible. Re-read it after extending a layer, as a
// growth step may have replaced the backing allocation.
export class SceneShape extends Shape {
  /** @param {ArrayLike<number>} values */
  set vertices(values) {
    this.exclusive = false;
    this.storage = new Float64Array(values);
    this.used = values.length;
    this.view = this.storage;
  }

  /** Only for exclusive, short-lived scene layers. Providers can opt in
   * to final float precision for write-only solids. Collision, editing and
   * procedural work always retain double precision.
   * @param {number} count @param {boolean} visualOnly */
  beginUpload(count, visualOnly) {
    const Type = visualOnly ? Float32Array : Float64Array;
    const limit = sceneStorage.reserveVertices * 11 * Type.BYTES_PER_ELEMENT;
    this.exclusive = true;
    this.storage = new Type(count * 11);
    if (!count && ArrayBuffer.prototype.resize && ArrayBuffer.prototype.transferToFixedLength) {
      // A browser may refuse the virtual reservation before any pages are used.
      try { this.storage = new Type(new ArrayBuffer(0, { maxByteLength: limit })); }
      catch (error) { if (!(error instanceof RangeError)) throw error; }
    }
    this.used = 0;
    this.view = this.storage.subarray(0, 0);
  }

  /** @returns {Float64Array | Float32Array} */
  get vertices() {
    if (this.view.length !== this.used) this.view = this.storage.subarray(0, this.used);
    return this.view;
  }

  clearGeometry() {
    this.indices.length = 0;
    this.vertices = [];
  }

  /** Reserve a contiguous prefix for indexed copies, followed by normal vertex emission.
   * @param {number} count @param {number} [capacity] @returns {Float64Array} */
  resizeVertices(count, capacity = count) {
    const used = count * 11;
    if (capacity < count) throw new RangeError('Insufficient vertex capacity');
    if (capacity * 11 > this.storage.length) {
      const next = new Float64Array(capacity * 11);
      next.set(this.vertices);
      if (this.exclusive) this.storage.buffer.transfer?.(0);
      this.storage = next;
    } else if (used > this.used) this.storage.fill(0, this.used, used);
    this.used = used;
    this.view = this.storage.subarray(0, used);
    return this.view;
  }

  /** Keep allocation and fallback work out of the vertex writer. */
  growStorage() {
    const data = this.storage, buffer = data.buffer;
    const step = sceneStorage.blockVertices * 11;
    const bytes = (this.used + step) * data.BYTES_PER_ELEMENT;
    if (buffer.resizable && bytes <= buffer.maxByteLength) {
      buffer.resize(bytes);
      return data;
    }
    const Type = data instanceof Float32Array ? Float32Array : Float64Array;
    const length = Math.max(step, Math.ceil(this.used * 1.5 / 11) * 11);
    const next = new Type(length);
    next.set(data);
    if (this.exclusive) buffer.transfer?.(0);
    this.storage = next;
    return next;
  }

  /** @param {number[]} p @param {number[]} n @param {number[]} c
   * @param {number} [u] @param {number} [v] @returns {number} */
  vertex(p, n, c, u = 0, v = 0) {
    const i = this.used;
    const data = i + 11 <= this.storage.length ? this.storage : this.growStorage();
    data[i] = p[0]; data[i+1] = p[1]; data[i+2] = p[2];
    data[i+3] = n[0]; data[i+4] = n[1]; data[i+5] = n[2];
    data[i+6] = c[0]; data[i+7] = c[1]; data[i+8] = c[2];
    data[i+9] = u; data[i+10] = v;
    this.used += 11;
    return i / 11;
  }
}

// Complete prepared layers can borrow their retained source until a caller
// requests editable arrays. Ordinary dynamically generated Shapes stay unchanged.
export class PreparedShape extends Shape {
  constructor() {
    super();
    /** @type {PreparedGeometry | null} */
    this.borrowedGeometry = null;
  }

  get vertices() { this.makeWritable(); return this.editableVertices; }
  set vertices(value) { this.makeWritable(); this.editableVertices = value; }
  get indices() { this.makeWritable(); return this.editableIndices; }
  set indices(value) { this.makeWritable(); this.editableIndices = value; }

  makeWritable() {
    const source = this.borrowedGeometry;
    if (!source) return;
    this.editableVertices = Array.from(source.vertices);
    this.editableIndices = Array.from(source.indices);
    this.borrowedGeometry = null;
  }

  /** Append an immutable source. Populated layers keep their existing vertex offsets.
   * @param {PreparedGeometry} source */
  appendPrepared(source) {
    if (!this.borrowedGeometry && !this.editableVertices.length && !this.editableIndices.length) {
      this.borrowedGeometry = source;
      return;
    }
    this.makeWritable();
    const base = this.editableVertices.length / 11;
    for (const value of source.vertices) this.editableVertices.push(value);
    for (const index of source.indices) this.editableIndices.push(base + index);
  }

  clearGeometry() {
    this.borrowedGeometry = null;
    super.clearGeometry();
  }
}
