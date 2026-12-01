// @ts-check

/** @typedef {Pick<import('../../core/shape.js').Shape, 'box' | 'ellipsoid' | 'quad' | 'triangle'>} BackdropMesh */

/**
 * A low-poly landscaped ridge. The lower half of the hill is buried in the ground.
 * @param {{ x: number, z: number, rx: number, rz: number, height: number, color: string, yaw?: number }} spec
 * @param {{ scenery: BackdropMesh }} sinks
 */
export function emitParkBackdropHill({ x, z, rx, rz, height, color, yaw = 0 }, { scenery }) {
  scenery.ellipsoid([x, -height * .24, z], [rx, height * 1.24, rz], color, 16, 7, 0, yaw);
}

/**
 * A low-detail distant building with a setback roof and horizontal window bands.
 * @param {{ x: number, z: number, width: number, depth: number, height: number, color: string, yaw?: number }} spec
 * @param {{ scenery: BackdropMesh }} sinks
 */
export function emitParkBackdropBuilding({ x, z, width, depth, height, color, yaw = 0 }, { scenery }) {
  scenery.box([x, height / 2, z], [width, height, depth], color, yaw);
  scenery.box([x, height + .45, z], [width * .72, .9, depth * .66], '#898f81', yaw);
  const ox = Math.sin(yaw) * (depth / 2 + .02), oz = Math.cos(yaw) * (depth / 2 + .02);
  for (let h = 3.2; h < height - 1; h += 4) {
    for (const side of [-1, 1]) {
      scenery.box([x + ox * side, h, z + oz * side], [width * .78, .65, .16], '#7a8a84', yaw);
    }
  }
}

/**
 * A low house with a tiled gable for the middle distance.
 * @param {{ x: number, z: number, base: number, width: number, depth: number, height: number, color: string, yaw?: number }} spec
 * @param {{ scenery: BackdropMesh }} sinks
 * @returns {number} Roof peak in world coordinates.
 */
export function emitParkBackdropHouse({ x, z, base, width, depth, height, color, yaw = 0 }, { scenery }) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  /** @param {number} u @param {number} y @param {number} v */
  const at = (u, y, v) => [x + u * c + v * s, base + y, z - u * s + v * c];
  scenery.box(at(0, height / 2, 0), [width, height, depth], color, yaw);
  const eave = width / 2 + .45, end = depth / 2 + .42, ridge = height + width * .19;
  const frontRidge = at(0, ridge, -end), backRidge = at(0, ridge, end);
  scenery.quad(at(-eave, height, -end), at(-eave, height, end), backRidge, frontRidge, '#835e4b');
  scenery.quad(frontRidge, backRidge, at(eave, height, end), at(eave, height, -end), '#946b55');
  for (const side of [-1, 1]) {
    const front = side * depth / 2;
    scenery.triangle(at(-side * width / 2, height, front), at(side * width / 2, height, front),
      at(0, ridge, front), color);
    scenery.box(at(0, height * .56, front + side * .035), [width * .58, .85, .12], '#67786f', yaw);
  }
  return base + ridge;
}
