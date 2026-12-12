// @ts-check
import { frontageMaterial } from '../data/map-assets.js';

// Cell vertices have one owner. Only compact the temporary Float32 staging buffer,
// after computing bounds and distant indices. Editable shapes and worker data stay intact.
export const staticStride = 28;

/**
 * Keep world positions and UVs (including chainage and facade codes) at full precision.
 * Signed normalized bytes cover unit normals. Colors are in display space.
 * @param {Float32Array} staging
 * @returns {Uint8Array | null} A view of the same allocation, or null for extended-range data.
 */
export function compactStaticVertices(staging) {
  if (staging.length % 11) throw Error('Incomplete scene vertex');
  // Check the entire buffer before writing. Imported meshes may use extended colors.
  for (let i = 0; i < staging.length; i += 11) {
    if (Math.abs(staging[i+3]) > 1 || Math.abs(staging[i+4]) > 1 || Math.abs(staging[i+5]) > 1 ||
        staging[i+6] < 0 || staging[i+6] > 1 || staging[i+7] < 0 || staging[i+7] > 1 ||
        staging[i+8] < 0 || staging[i+8] > 1) return null;
  }
  const bytes = new Uint8Array(staging.buffer, staging.byteOffset, staging.length / 11 * staticStride);
  for (let i = 0, out = 0; i < staging.length; i += 11, out += 7) {
    // Store a per-wall seed in the spare color channel. Project with the original
    // normal: even slight quantization can put the two ends of a long wall in
    // different integer bins, splitting one window into two lighting states.
    const wall = staging[i+10] <= -frontageMaterial.origin
      ? Math.floor((staging[i] * staging[i+3] + staging[i+2] * staging[i+5]) * .73 + .379) : 255;
    staging[out] = staging[i];
    staging[out+1] = staging[i+1];
    staging[out+2] = staging[i+2];
    const k = out * 4 + 12;
    // Read each source channel before overwriting it, including the first vertex.
    bytes[k] = Math.round(staging[i+3] * 127);
    bytes[k+1] = Math.round(staging[i+4] * 127);
    bytes[k+2] = Math.round(staging[i+5] * 127);
    bytes[k+3] = 0;
    bytes[k+4] = Math.round(staging[i+6] * 255);
    bytes[k+5] = Math.round(staging[i+7] * 255);
    bytes[k+6] = Math.round(staging[i+8] * 255);
    bytes[k+7] = wall;
    staging[out+5] = staging[i+9];
    staging[out+6] = staging[i+10];
  }
  return bytes;
}

/** @param {WebGL2RenderingContext} gl */
export function enableStaticAttributes(gl) {
  for (let index = 0; index < 4; index++) gl.enableVertexAttribArray(index);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, staticStride, 0);
  gl.vertexAttribPointer(1, 4, gl.BYTE, true, staticStride, 12);
  gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, staticStride, 16);
  gl.vertexAttribPointer(3, 2, gl.FLOAT, false, staticStride, 20);
}
