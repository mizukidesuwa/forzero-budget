// @ts-check

/** @typedef {{values: Float64Array, ids: Uint8Array | Uint16Array | Uint32Array}} Channel
 * @typedef {{channels: Channel[], indices: Uint32Array}} ChannelMesh */

// A tile shares its corners with neighbours, its normal with the other
// corners, and its UVs with almost every other tile. Index those attributes
// independently. The hash chooses a slot only. Compare every component,
// including the sign of zero, before sharing a tuple.
/** @param {Float64Array} vertices @param {number} offset @param {number} size */
function channel(vertices, offset, size) {
  const count = vertices.length / 11;
  const bits = new Uint32Array(vertices.buffer, vertices.byteOffset, vertices.length * 2);
  const slots = new Uint32Array(2 ** Math.ceil(Math.log2(Math.max(2, count * 2))));
  const mask = slots.length - 1;
  const ids = new Uint32Array(count);
  const data = new Float64Array(count * size);
  let used = 0;
  for (let i = 0, p = offset; i < count; i++, p += 11) {
    let hash = 0;
    for (let j = 2*p; j < 2*(p+size); j++) hash = Math.imul(hash ^ bits[j], 16777619);
    let slot = (hash ^ (hash >>> 16)) & mask;
    while (slots[slot]) {
      const k = (slots[slot]-1) * size;
      if (Object.is(vertices[p], data[k]) && Object.is(vertices[p+1], data[k+1]) &&
          (size === 2 || Object.is(vertices[p+2], data[k+2]))) break;
      slot = (slot+1) & mask;
    }
    if (!slots[slot]) {
      for (let j = 0; j < size; j++) data[used*size+j] = vertices[p+j];
      slots[slot] = ++used;
    }
    ids[i] = slots[slot]-1;
  }
  return { values: data.slice(0, used*size),
    ids: used <= 256 ? new Uint8Array(ids) : used <= 65536 ? new Uint16Array(ids) : ids };
}

/** @param {{vertices:Float64Array,indices:Uint32Array}} mesh @returns {ChannelMesh} */
export function packChannels({vertices, indices}) {
  if (vertices.length % 11) throw Error('Incomplete scene vertex');
  return { channels: [channel(vertices,0,3), channel(vertices,3,3), channel(vertices,6,3), channel(vertices,9,2)], indices };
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
