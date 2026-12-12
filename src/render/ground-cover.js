// @ts-check
import { groundCover } from '../data/map-assets.js';

/** @typedef {{x:number,z:number,shoulders:boolean,size?:number}} Domain */
/** @typedef {{vertices:ArrayLike<number>,indices:ArrayLike<number>}} Road */
/** @typedef {{x:number,z:number,r:number}} Tree */

/**
 * One byte per square metre. Below 128 marks canopy cover, above 128 marks
 * compacted soil. A road edge wins where it passes below a tree crown.
 * @param {Domain} domain @param {Iterable<Tree>} trees @param {Road} road
 * @returns {Uint8Array}
 */
export function groundCoverPixels(domain, trees, road) {
  const { size = groundCover.size } = domain;
  const { rootMin, canopyFactor, verge } = groundCover;
  const pixels = new Uint8Array(size * size).fill(128);
  // Coordinates are in texel centres. Leave a guard band for clamp-to-edge.
  for (const site of trees) {
    const cx = site.x - domain.x - .5, cz = site.z - domain.z - .5;
    const radius = Math.max(rootMin, site.r * canopyFactor);
    const inverse = 1 / (radius * radius);
    for (let z = Math.max(1, Math.ceil(cz - radius)); z <= Math.min(size-2, cz + radius); z++) {
      for (let x = Math.max(1, Math.ceil(cx - radius)); x <= Math.min(size-2, cx + radius); x++) {
        const d2 = ((x-cx)**2 + (z-cz)**2) * inverse;
        const i = z * size + x;
        if (d2 < 1) pixels[i] = Math.min(pixels[i], Math.round(128 * (2 - d2) * d2));
      }
    }
  }
  if (!domain.shoulders) return pixels;
  // Use only authored outer rails of clipped strips. Interior diagonals,
  // ordinary mesh UVs, cross-lane edges and junction cuts do not form verges.
  const { vertices: v, indices } = road;
  for (let i = 0; i < indices.length; i++) {
    const a = indices[i] * 11, b = indices[i%3 === 2 ? i-2 : i+1] * 11;
    if (Math.abs(v[a+9]) < .99999 || v[a+9] * v[b+9] < .99998 ||
        (v[a+10] >= 0 && v[a+10] <= 1 && v[b+10] >= 0 && v[b+10] <= 1)) continue;
    const ax = v[a] - domain.x - .5, az = v[a+2] - domain.z - .5;
    const dx = v[b] - v[a], dz = v[b+2] - v[a+2];
    const scale = 1 / (dx*dx + dz*dz);
    if (!Number.isFinite(scale)) continue;
    const left = Math.max(1, Math.ceil(ax + Math.min(0,dx) - verge));
    const right = Math.min(size-2, ax + Math.max(0,dx) + verge);
    const top = Math.max(1, Math.ceil(az + Math.min(0,dz) - verge));
    const bottom = Math.min(size-2, az + Math.max(0,dz) + verge);
    for (let z = top; z <= bottom; z++) for (let x = left; x <= right; x++) {
      const t = Math.max(0, Math.min(1, ((x-ax)*dx + (z-az)*dz) * scale));
      const d2 = (x-ax-t*dx)**2 + (z-az-t*dz)**2;
      const k = z * size + x;
      if (d2 < verge*verge) pixels[k] = Math.max(pixels[k], 128 + Math.round(127 * (1 - d2 / (verge*verge))**2));
    }
  }
  return pixels;
}

/** @param {WebGL2RenderingContext} gl @param {Domain} domain @param {Iterable<Tree>} trees @param {Road} road */
export function uploadGroundCover(gl, domain, trees, road) {
  const texture = gl.createTexture();
  if (!texture) return null;
  const { size = groundCover.size } = domain;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, size, size, 0, gl.RED, gl.UNSIGNED_BYTE, groundCoverPixels(domain, trees, road));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return { texture, domain: new Float32Array([domain.x, domain.z, 1/size]), dispose: () => gl.deleteTexture(texture) };
}
