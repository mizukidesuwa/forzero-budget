// @ts-check

/** @typedef {{values: Float64Array, ids: Uint8Array | Uint16Array | Uint32Array}} Channel
 * @typedef {{channels: Channel[], indices: Uint32Array}} ChannelMesh */

// A tile shares its corners with neighbours, its normal with the other
// corners, and its UVs with almost every other tile. Index those attributes
// independently. The hash chooses a slot only. Compare every component,
// including the sign of zero, before sharing a tuple.
/** @param {Float64Array} vertices @param {Uint32Array} bits @param {Uint32Array} slots
 * @param {Uint32Array} ids @param {number} offset @param {number} size */
function channel(vertices, bits, slots, ids, offset, size) {
  const count = ids.length;
  const mask = slots.length - 1;
  slots.fill(0);
  let used = 0;
  for (let i = 0, p = offset; i < count; i++, p += 11) {
    let hash = 0;
    for (let j = 2*p; j < 2*(p+size); j++) hash = Math.imul(hash ^ bits[j], 16777619);
    let slot = (hash ^ (hash >>> 16)) & mask;
    while (slots[slot]) {
      const k = (slots[slot]-1) * 11 + offset;
      if (Object.is(vertices[p], vertices[k]) && Object.is(vertices[p+1], vertices[k+1]) &&
          (size === 2 || Object.is(vertices[p+2], vertices[k+2]))) break;
      slot = (slot+1) & mask;
    }
    if (!slots[slot]) {
      slots[slot] = i + 1;
      ids[i] = used++;
    } else ids[i] = ids[slots[slot]-1];
  }
  // A new ID is always the next integer. Copy just its first occurrence
  // into exact-size output, with no full-size double scratch dictionary.
  const values = new Float64Array(used*size);
  for (let i = 0, p = offset, next = 0; next < used; i++, p += 11) {
    if (ids[i] !== next) continue;
    for (let j = 0; j < size; j++) values[next*size+j] = vertices[p+j];
    next++;
  }
  return { values, ids: used <= 256 ? new Uint8Array(ids) : used <= 65536 ? new Uint16Array(ids) : ids.slice() };
}

/** @param {{vertices:Float64Array,indices:Uint32Array}} mesh @returns {ChannelMesh} */
export function packChannels({vertices, indices}) {
  if (vertices.length % 11) throw Error('Incomplete scene vertex');
  const count = vertices.length / 11;
  const bits = new Uint32Array(vertices.buffer, vertices.byteOffset, vertices.length*2);
  const slots = new Uint32Array(2 ** Math.ceil(Math.log2(Math.max(2, count*2))));
  const ids = new Uint32Array(count);
  const channels = [0, 3, 6, 9].map(offset => channel(vertices, bits, slots, ids, offset, offset === 9 ? 2 : 3));
  return { channels, indices };
}

/** Write straight into the requested precision. Uploads never need an
 * expanded double-precision copy.
 * @param {Channel[]} channels @param {Float32Array|Float64Array} output @param {number} [start] */
export function writeChannels(channels, output, start = 0) {
  for (let i = 0; i < channels.length; i++) {
    const {values, ids} = channels[i], size = i === 3 ? 2 : 3;
    for (let v = 0, p = start + i*3; v < ids.length; v++, p += 11) {
      const k = ids[v] * size;
      output[p] = values[k];
      output[p+1] = values[k+1];
      if (size === 3) output[p+2] = values[k+2];
    }
  }
}

/** Preserve the editable Shape and inspection API. A retained view is
 * stable but cannot pin the expanded mesh after the caller releases it.
 * @param {ChannelMesh} mesh */
export function borrowChannels({channels, indices}) {
  /** @type {WeakRef<Float64Array> | undefined} */
  let expanded;
  return {
    channels, indices,
    get vertices() {
      const current = expanded?.deref();
      if (current) return current;
      const data = new Float64Array(channels[0].ids.length * 11);
      writeChannels(channels, data);
      if (typeof WeakRef === 'function') expanded = new WeakRef(data);
      return data;
    },
  };
}
