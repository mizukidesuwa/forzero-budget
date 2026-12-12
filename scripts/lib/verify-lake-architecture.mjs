import assert from 'node:assert/strict';
import { ROAD_Y, cross, dot, normalize, subtract, withRandom } from '../../src/core/math.js';
import { Shape } from '../../src/core/shape.js';
import { frontageMaterial } from '../../src/data/map-assets.js';
import { shunde2Road } from '../../src/data/shunde2-road.js';
import {
  emitCanalBridge, emitPagoda, emitPagodaBase, emitParkBackdropBuilding, emitParkBackdropHouse,
  emitParkGate, pagodaPalettes,
} from '../../src/world/assets/index.js';
import { courseFrame } from '../../src/world/geometry.js';
import { park2BridgeHeightAt, park2BridgeNear } from '../../src/world/maps/shunde2.js';
import { shunde2Backdrop, shunde2Neighborhoods } from '../../src/world/maps/shunde2/details.js';
import { park2BridgePath } from '../../src/world/maps/shunde2/layout.js';

function checkFaces({ vertices, indices }, label) {
  assert.ok(vertices.every(Number.isFinite) && indices.length > 0, label);
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = indices.slice(i, i + 3).map(j => vertices.slice(j * 11, j * 11 + 6));
    const normal = normalize(cross(subtract(b, a), subtract(c, a)));
    for (const v of [a, b, c]) assert.ok(dot(v.slice(3), normal) > .25, label + ' winding at triangle ' + i / 3);
  }
}

function verifyBridge(masonry) {
  const { bridgeRail: rail, bridgeSupports: supports } = shunde2Road;
  const rails = [];
  const frameAt = d => courseFrame(park2BridgePath, d);
  emitCanalBridge({ rail, supports }, {
    masonry, frameAt, heightAt: park2BridgeHeightAt, footprint: (...lot) => rails.push(lot),
  });
  const { from, to, beamStep, curbOffset, curbRadius, height, railRadius, curbDrop } = rail;
  const count = Math.ceil((to - from) / beamStep);
  assert.equal(rails.length, 2 * count);
  for (const [i, [x, z, width, depth, yaw, top, base]] of rails.entries()) {
    const start = from + Math.floor(i / 2) * beamStep, end = Math.min(start + beamStep, to);
    for (const [d, direction] of [[start, -1], [end, 1]]) {
      const { p, side } = frameAt(d);
      const offset = (i % 2 ? 1 : -1) * curbOffset;
      const dx = x + Math.cos(yaw) * direction * width / 2 - (p[0] + side[0] * offset);
      const dz = z - Math.sin(yaw) * direction * width / 2 - (p[2] + side[2] * offset);
      assert.ok(Math.hypot(dx, dz) < 1e-7, 'Both ends of the visible curb must match the rail hitbox');
    }
    const levels = [park2BridgeHeightAt(start), park2BridgeHeightAt(end)];
    assert.equal(depth, 2 * curbRadius);
    assert.ok(Math.abs(top - Math.max(...levels) - height - railRadius) < 1e-7);
    assert.ok(Math.abs(base - Math.min(...levels) - ROAD_Y + curbDrop + curbRadius) < 1e-7);
  }

  // Check both edges of each full-width pier, not just the support station.
  // The downhill edge can otherwise show through the pavement.
  const { indices, vertices } = masonry;
  let across = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const points = indices.slice(i, i + 3).map(j => vertices.slice(j * 11, j * 11 + 3));
    if (!points.some(p => Math.hypot(p[0] - points[0][0], p[2] - points[0][2]) > 6)) continue;
    for (const [x, y, z] of points) {
      const d = park2BridgeNear(x, z).distance;
      assert.ok(park2BridgeHeightAt(d) + ROAD_Y - y > .06, 'Bridge structure must stay below the lane');
    }
    across++;
  }
  assert.ok(across > 2 * count, 'A full-width soffit must span the canal');
}

export function verifyLakeArchitecture() {
  withRandom(() => { throw Error('Lake architecture consumed the world random stream'); }, () => {
    const masonry = new Shape(), lights = [], columns = [];
    verifyBridge(masonry);
    emitParkGate({ base: 2 }, { masonry, campusFixtures: columns, lamp: p => lights.push(p) });
    assert.equal(columns.length, 12);
    assert.equal(lights.length, 4);
    for (const [x, y, z] of lights) {
      assert.equal(y, 4.65);
      assert.ok(columns.some(p => p.x === x && p.z === Math.sign(z) * 8.75 && Math.abs(p.z - z) < p.depth / 2));
    }
    for (const palette of Object.values(pagodaPalettes)) {
      emitPagodaBase({ x:0, z:0, base:0 }, { masonry });
      emitPagoda({ x:0, z:0, base:.72 }, { masonry, palette });
    }
    const scenery = new Shape();
    for (const { lots } of shunde2Neighborhoods) {
      for (const [x, z, width, depth, height, yaw] of lots) {
        const top = emitParkBackdropHouse({ x, z, width, depth, height, yaw, base:2, color:'#ccc5a9', inhabited:true },
          { scenery, groundAt: () => 2 });
        assert.equal(top, 2 + (height + width * .19), 'The original solid envelope is shared with collisions');
      }
    }
    for (const [rows, emit] of [[shunde2Backdrop.buildings, emitParkBackdropBuilding], [shunde2Backdrop.houses, emitParkBackdropHouse]]) {
      for (const row of rows) for (const [, width, depth, height] of row.blocks) {
        emit({ ...row, width, depth, height, base:0, color:'#a79481' }, { scenery });
      }
    }
    checkFaces(masonry, 'Lake monuments');
    checkFaces(scenery, 'Village and city');
    const faces = (masonry.indices.length + scenery.indices.length) / 3;
    // 4.1.0 used 13,780 triangles across the same lots and monuments.
    assert.ok(faces <= 13780 * 1.05, 'Lake architecture exceeded the 5% geometry allowance');
    console.log('Lake architecture passed with ' + faces + ' triangles and ' + columns.length + ' gate columns.');

    const slope = new Shape(), groundAt = x => 2 + (x + 4.5) * .35;
    emitParkBackdropHouse({ x:0, z:0, width:9, depth:7, height:5, base:2, color:'#ccc5a9', inhabited:true },
      { scenery:slope, groundAt });
    let windows = 0;
    for (let i = 0; i < slope.vertices.length; i += 11) {
      if (slope.vertices[i + 10] > -frontageMaterial.origin) continue;
      assert.ok(slope.vertices[i + 1] >= groundAt(slope.vertices[i]) + .4, 'Uphill window sill buried in terrain');
      windows++;
    }
    assert.ok(windows >= 16, 'Window courses reach all four sides');
  });
}
