// @ts-check
import { clamp } from '../../core/math.js';
import { masonryArchStyle as archStyle, stoneParapetStyle as parapetStyle } from '../../data/map-authoring.js';

/**
 * @typedef {{ box(center: number[], size: number[], color: string, yaw?: number): void, quad(a: number[], b: number[], c: number[], d: number[], color: string, normal?: number[]): void }} MasonryShapeSink
 * @typedef {(x: number, z: number, width: number, depth: number, yaw: number, height: number) => void} MasonryFootprintSink
 */

/**
 * Emit a multi-bay dressed granite arched viaduct or reservoir dam wall along local X.
 * @param {{ x: number, z: number, width: number, depth?: number, height: number, bays?: number, yaw?: number }} spec
 * @param {{ scenery: MasonryShapeSink, footprint?: MasonryFootprintSink | null }} sinks
 */
export function emitMasonryArch({ x, z, width, depth = 3.2, height, bays = 3, yaw = 0 }, { scenery, footprint = null }) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  /** @param {number} u @param {number} y @param {number} v */
  const point = (u, y, v) => [x + u * cos + v * sin, y, z - u * sin + v * cos];
  /** @param {number} nu @param {number} ny @param {number} nv */
  const normal = (nu, ny, nv) => [nu * cos + nv * sin, ny, nv * cos - nu * sin];

  const bayCount = Math.max(1, Math.round(bays));
  const pierW = clamp((width / bayCount) * 0.24, 0.55, Math.min(1.45, (width / bayCount) * 0.42));
  const innerSpan = Math.max(0.5, width - pierW);
  const bayPitch = innerSpan / bayCount;
  const corniceBase = height - 0.35;
  const footingTop = 0.35;
  const wallHalfD = depth * 0.47;

  // Continuous darkened granite footing for grounded Contact AO.
  scenery.box(point(0, (footingTop - archStyle.groundInset) * 0.5, 0),
    [width + 0.24, footingTop + archStyle.groundInset, depth + 0.26], archStyle.base, yaw);

  // Buttress piers spaced along local X within [-width/2, +width/2].
  for (let i = 0; i <= bayCount; i++) {
    const u = -innerSpan * 0.5 + i * bayPitch;
    scenery.box(point(u, (corniceBase - archStyle.groundInset) * 0.5, 0),
      [pierW, corniceBase + archStyle.groundInset, depth * 1.04], archStyle.pier, yaw);
    scenery.box(point(u, footingTop + 0.14, 0),
      [pierW + 0.14, 0.28, depth * 1.10], archStyle.base, yaw);
  }

  // Arched spandrel bays and shadowed recesses between piers.
  const archSegments = 6;
  for (let i = 0; i < bayCount; i++) {
    const uLeft = -innerSpan * 0.5 + i * bayPitch + pierW * 0.5;
    const uRight = uLeft + (bayPitch - pierW);
    if (uRight - uLeft < 0.4) continue;
    const uc = (uLeft + uRight) * 0.5;
    const openW = uRight - uLeft;
    const r = openW * 0.5;
    const springY = clamp(height - Math.min(height * 0.46, r + 0.85), 0.75, Math.max(0.75, corniceBase - 0.75));
    const crownY = clamp(springY + Math.min(r * 0.90, corniceBase - springY - 0.35), springY + 0.35, corniceBase - 0.18);
    const ry = crownY - springY;

    // Deep recessed shadowed backing inside each arch bay.
    scenery.box(point(uc, (footingTop + crownY) * 0.5, 0),
      [openW + 0.04, crownY - footingTop + 0.02, depth * 0.50], archStyle.recess, yaw);

    // Continuous spandrel band above arch crown.
    if (corniceBase - crownY > 0.04) {
      scenery.box(point(uc, (crownY + corniceBase) * 0.5, 0),
        [openW + 0.06, corniceBase - crownY, depth * 0.94], archStyle.wall, yaw);
    }

    // Side pier-haunch fills below spring line if needed, plus 6-segment semicircular arch.
    const frontN = normal(0, 0, 1);
    const backN = normal(0, 0, -1);
    for (let k = 0; k < archSegments; k++) {
      const a0 = (k / archSegments) * Math.PI;
      const a1 = ((k + 1) / archSegments) * Math.PI;
      const u0 = uc - r * Math.cos(a0), y0 = springY + ry * Math.sin(a0);
      const u1 = uc - r * Math.cos(a1), y1 = springY + ry * Math.sin(a1);

      // Spandrel triangles/quads filling from the arch curve up to crownY.
      scenery.quad(point(u0, y0, wallHalfD), point(u1, y1, wallHalfD),
        point(u1, crownY, wallHalfD), point(u0, crownY, wallHalfD), archStyle.wall, frontN);
      scenery.quad(point(u1, y1, -wallHalfD), point(u0, y0, -wallHalfD),
        point(u0, crownY, -wallHalfD), point(u1, crownY, -wallHalfD), archStyle.wall, backN);

      // Curved shadowed stone intrados soffit.
      const midA = (a0 + a1) * 0.5;
      const soffitN = normal(Math.cos(midA), -Math.sin(midA), 0);
      scenery.quad(point(u0, y0, wallHalfD), point(u0, y0, -wallHalfD),
        point(u1, y1, -wallHalfD), point(u1, y1, wallHalfD), archStyle.soffit, soffitN);

      // Proud voussoir/keystone ring band for crisp LMD readability.
      const rimOut = 0.045;
      const rimThickness = Math.min(0.26, r * 0.22);
      const uo0 = uc - (r + rimThickness) * Math.cos(a0), yo0 = springY + (ry + rimThickness) * Math.sin(a0);
      const uo1 = uc - (r + rimThickness) * Math.cos(a1), yo1 = springY + (ry + rimThickness) * Math.sin(a1);
      const rimColor = k === 2 || k === 3 ? archStyle.coping : archStyle.voussoir;
      scenery.quad(point(u0, y0, wallHalfD + rimOut), point(u1, y1, wallHalfD + rimOut),
        point(uo1, Math.min(corniceBase, yo1), wallHalfD + rimOut),
        point(uo0, Math.min(corniceBase, yo0), wallHalfD + rimOut), rimColor, frontN);
      scenery.quad(point(u1, y1, -wallHalfD - rimOut), point(u0, y0, -wallHalfD - rimOut),
        point(uo0, Math.min(corniceBase, yo0), -wallHalfD - rimOut),
        point(uo1, Math.min(corniceBase, yo1), -wallHalfD - rimOut), rimColor, backN);
    }
  }

  // Cantilevered stringcourse and chamfered granite coping cornice.
  scenery.box(point(0, corniceBase + 0.09, 0), [width + 0.16, 0.18, depth * 1.08], archStyle.voussoir, yaw);
  scenery.box(point(0, height - 0.085, 0), [width + 0.24, 0.17, depth * 1.12], archStyle.coping, yaw);

  footprint?.(x, z, width, depth, yaw, height);
}

/**
 * Emit a low Hong Kong dressed granite dam parapet or hillside retaining wall along local X.
 * @param {{ x: number, z: number, width: number, depth?: number, height?: number, yaw?: number }} spec
 * @param {{ scenery: Pick<MasonryShapeSink, 'box'>, footprint?: MasonryFootprintSink | null }} sinks
 */
export function emitStoneParapet({ x, z, width, depth = 0.7, height = 1.15, yaw = 0 }, { scenery, footprint = null }) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  /** @param {number} u @param {number} y @param {number} v */
  const point = (u, y, v) => [x + u * cos + v * sin, y, z - u * sin + v * cos];

  const plinthTop = Math.min(0.16, height * 0.28);
  const bodyTop = Math.max(plinthTop + 0.15, height - parapetStyle.bevel);

  scenery.box(point(0, (plinthTop - parapetStyle.groundInset) * 0.5, 0),
    [width + 0.08, plinthTop + parapetStyle.groundInset, depth + 0.12], parapetStyle.base, yaw);
  scenery.box(point(0, (plinthTop + bodyTop) * 0.5, 0),
    [width, bodyTop - plinthTop, depth], parapetStyle.wall, yaw);
  scenery.box(point(0, (bodyTop + height) * 0.5, 0),
    [width + 0.14, height - bodyTop, depth + 0.14], parapetStyle.coping, yaw);

  const pilasterCount = Math.max(1, Math.round(width / 4.5));
  const span = Math.max(0.4, width - 0.44);
  for (let i = 0; i <= pilasterCount; i++) {
    const u = -span * 0.5 + (span * i) / pilasterCount;
    scenery.box(point(u, (height + 0.05 - parapetStyle.groundInset) * 0.5, 0),
      [0.42, height + 0.05 + parapetStyle.groundInset, depth + 0.12], parapetStyle.pier, yaw);
    scenery.box(point(u, height + 0.08, 0),
      [0.48, 0.08, depth + 0.18], parapetStyle.coping, yaw);
  }

  footprint?.(x, z, width, depth, yaw, height);
}
