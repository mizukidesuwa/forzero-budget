import { distantDetail } from '../data/map-assets.js';
import { releaseStaging } from './mesh-resources.js';
import { distantIndexBuffer } from './distant-detail.js';
import { clamp, identity, mix, multiply, transform } from '../core/math.js';
import { SceneShape, readShapeGeometry } from '../core/shape.js';
import { writeChannels } from '../core/mesh-channels.js';
import { seesBounds } from './static-visibility.js';
export { seesBounds, visibleStatic } from './static-visibility.js';

export function emptyBounds() {
  return { low: [Infinity, Infinity, Infinity], high: [-Infinity, -Infinity, -Infinity] };
}

export function addToBounds({ low, high }, vertices, start) {
  for (let axis = 0; axis < 3; axis++) {
    const coordinate = vertices[start + axis];
    low[axis] = Math.min(low[axis], coordinate);
    high[axis] = Math.max(high[axis], coordinate);
  }
}

export function shapeBounds(vertices) {
  const bounds = emptyBounds();
  for (let i = 0; i < vertices.length; i += 11) addToBounds(bounds, vertices, i);
  return bounds;
}

export function frustumPlanes(matrix) {
  const planes = [];
  for (let axis = 0; axis < 3; axis++) {
    for (const side of [-1, 1]) {
      planes.push(Array.from({ length: 4 }, (_, column) =>
        matrix[column * 4 + 3] + side * matrix[column * 4 + axis]));
    }
  }
  return planes;
}

// Only a scene upload may consume its independent layers. Narrow binary64
// forward in its own storage, then fill the gaps. A write-only layer can
// already have the final precision and transfer directly into the result.
// Borrowed layers, course meshes and inspection calls remain read-only.
function stageVertices(sources, lengths, consume) {
  const total = lengths.reduce((sum, length) => sum + length, 0);
  let owner = consume ? sources.findIndex(source => source instanceof SceneShape &&
    source.vertices.buffer.byteLength >= total * Float32Array.BYTES_PER_ELEMENT) : -1;
  if (owner < 0 && consume && ArrayBuffer.prototype.transferToFixedLength) {
    owner = sources.findIndex(source => source instanceof SceneShape && source.vertices instanceof Float32Array);
  }
  let vertices;
  if (owner < 0) vertices = new Float32Array(total);
  else {
    const data = sources[owner].vertices;
    const buffer = data.buffer;
    if (data instanceof Float64Array) {
      const narrow = new Float32Array(buffer, 0, data.length);
      for (let i = 0; i < data.length; i++) narrow[i] = data[i];
    }
    // WebGL uploads need a fixed backing store.
    vertices = buffer.resizable || buffer.byteLength < total * 4
      ? new Float32Array(buffer.transferToFixedLength(total * 4))
      : new Float32Array(buffer, 0, total);
    if (owner) vertices.copyWithin(lengths.slice(0, owner).reduce((a,b) => a+b, 0), 0, lengths[owner]);
  }
  let position = 0;
  for (const [i, source] of sources.entries()) {
    if (i !== owner) {
      if (source.channels) writeChannels(source.channels, vertices, position);
      else vertices.set(source.vertices, position);
    }
    if (consume && source instanceof SceneShape) {
      if (i !== owner) releaseStaging(source.vertices);
      source.vertices = [];
    }
    position += lengths[i];
  }
  return vertices;
}

export function meshCells(gpu, shapes, material = 0, cellWidth = 32, lod = null, consume = false) {
  const cellsByKey = new Map();
  const cells = [];
  const sources = shapes.map(readShapeGeometry);
  const lengths = sources.map(shape => shape.channels ? shape.channels[0].ids.length * 11 : shape.vertices.length);
  const count = sources.reduce((sum, shape) => sum + shape.indices.length, 0);
  if (!count) return [];
  const crowns = new Map();
  if (lod) {
    let base = 0;
    for (const [i, shape] of shapes.entries()) {
      for (const ring of shape.lodEllipsoids ?? []) {
        if (ring.lon > distantDetail.minColumns || ring.lat > distantDetail.minRows) crowns.set(base + ring.start, ring);
      }
      base += lengths[i] / 11;
    }
  }
  const combined = crowns.size || lod?.terrainStep ? new Uint32Array(count * 2) : null;
  const packedIndices = combined ? combined.subarray(0, count) : new Uint32Array(count);
  const vertices = stageVertices(sources, lengths, consume);
  const triangleCells = new Uint32Array(packedIndices.length / 3);
  let position = 0, triangle = 0;
  // Count each cell's indices and retain one cell number per triangle for the packing pass.
  for (const [layer, shape] of sources.entries()) {
    const { indices } = shape, base = position / 11;
    position += lengths[layer];
    for (let i = 0; i < indices.length; i += 3) {
      const a = (indices[i] + base) * 11, b = (indices[i + 1] + base) * 11, c = (indices[i + 2] + base) * 11;
      const x = Math.floor((vertices[a] + vertices[b] + vertices[c]) / (3 * cellWidth));
      const z = Math.floor((vertices[a + 2] + vertices[b + 2] + vertices[c + 2]) / (3 * cellWidth));
      const key = x * 4096 + z;
      let cell = cellsByKey.get(key);
      if (!cell) {
        cell = { key, number: cells.length, count: 0, cursor: 0, bounds: emptyBounds() };
        cellsByKey.set(key, cell);
        cells.push(cell);
      }
      triangleCells[triangle++] = cell.number;
      cell.count += 3;
      const {low, high} = cell.bounds;
      for (let axis = 0; axis < 3; axis++) {
        const u = vertices[a+axis], v = vertices[b+axis], w = vertices[c+axis];
        low[axis] = Math.min(low[axis], u, v, w);
        high[axis] = Math.max(high[axis], u, v, w);
      }
    }
  }
  let first = 0;
  const ranges = cells.slice().sort((a, b) => a.key - b.key).map(cell => {
    const { count, bounds } = cell;
    cell.cursor = first;
    const range = { offset: first * Uint32Array.BYTES_PER_ELEMENT, count, bounds };
    first += count;
    return range;
  });
  position = 0;
  triangle = 0;
  for (const [layer, { indices }] of sources.entries()) {
    const base = position / 11;
    for (let i = 0; i < indices.length; i += 3) {
      const cell = cells[triangleCells[triangle++]];
      packedIndices[cell.cursor++] = indices[i] + base;
      packedIndices[cell.cursor++] = indices[i + 1] + base;
      packedIndices[cell.cursor++] = indices[i + 2] + base;
    }
    position += lengths[layer];
  }
  releaseStaging(triangleCells);
  const buffers = combined
    ? distantIndexBuffer(vertices, packedIndices, ranges, crowns, lod.terrainStep ?? 0, combined)
    : { indices: packedIndices, distant: new Map() };
  const owner = new gpu.Mesh({ vertices, indices: buffers.indices, cellBuffer: true }, material);
  const { vao, texture } = owner;
  return ranges.map(range => {
    const mesh = { ...range, vao, texture, material, owner };
    const far = buffers.distant.get(range);
    if (far) mesh.distantEntry = [{ ...mesh, ...far }, lod.model];
    return mesh;
  });
}

export function waterReflectionArea(camera, frustum, lakes) {
  let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity;
  const extend = ([x, y, , w]) => {
    left = Math.min(left, x / w); right = Math.max(right, x / w);
    bottom = Math.min(bottom, y / w); top = Math.max(top, y / w);
  };
  for (const lake of lakes) {
    if (Math.hypot(lake.x - camera.eye[0], lake.z - camera.eye[2]) >= 116 || !seesBounds(frustum, lake)) continue;
    const { low, high } = lake, y = low[1];
    const corners = [[low[0], y, low[2]], [high[0], y, low[2]], [high[0], y, high[2]], [low[0], y, high[2]]]
      .map(p => transform(camera.vp, p));
    // Clip the perimeter at the near plane before dividing by clip-space w.
    for (let i = 0; i < corners.length; i++) {
      const a = corners[i], b = corners[(i + 1) % corners.length];
      const da = a[2] + a[3], db = b[2] + b[3];
      if (da >= 0) extend(a);
      if ((da < 0) !== (db < 0)) extend(a.map((v, j) => mix(v, b[j], da / (da - db))));
    }
  }
  if (left === Infinity) return null;
  const pad = .030;
  left = clamp(left - pad, -1, 1); right = clamp(right + pad, -1, 1);
  bottom = clamp(bottom - pad, -1, 1); top = clamp(top + pad, -1, 1);
  if (right <= left || top <= bottom) return null;
  return { left, right, bottom, top };
}

export function reflectionCrop(projection, area, width, height) {
  const x0 = Math.max(0, Math.floor((area.left * .5 + .5) * width) - 2);
  const y0 = Math.max(0, Math.floor((area.bottom * .5 + .5) * height) - 2);
  const x1 = Math.min(width, Math.ceil((area.right * .5 + .5) * width) + 2);
  const y1 = Math.min(height, Math.ceil((area.top * .5 + .5) * height) + 2);
  const crop = identity(), w = x1 - x0, h = y1 - y0;
  crop[0] = width / w; crop[5] = height / h;
  crop[12] = (width - x0 - x1) / w; crop[13] = (height - y0 - y1) / h;
  return { x: x0, y: y0, width: w, height: h, planes: frustumPlanes(multiply(crop, projection)) };
}
