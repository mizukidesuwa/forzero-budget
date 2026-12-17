import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PreparedShape, readShapeGeometry } from '../src/core/shape.js';
import { borrowChannels, packChannels, writeChannels } from '../src/core/mesh-channels.js';
import { terrainIndexCellLimit } from '../src/data/surfaces.js';
import { indexSurfaceTriangles, preparedTerrainIndex, sampleMeshSurface } from '../src/world/mesh-surface.js';
import { meshCells } from '../src/render/bounds.js';
import { rideCourse } from './lib/drive-course.mjs';
import serverRouteRules from '../server/route-rules.cjs';
import { WATER_Y, rgb } from '../src/core/math.js';
import { mapDefinition } from '../src/data/maps.js';
import { englishText } from '../src/data/english-text.js';
import { shunde2Names as names } from '../src/data/shunde2-places.js';
import { shunde2Road } from '../src/data/shunde2-road.js';
import { deriveCourseVariant } from '../src/race/course-variants.js';
import { COURIER_KEY, readExplorerProgress } from '../src/race/courier.js';
import { COURIER_SITE_SPECS } from '../src/data/courier-sites.js';
import { normalizeRouteSpec, parseRouteCode } from '../src/race/route-code.js';
import { weeklySeed } from '../src/race/seed-code.js';
import { routeValidationError } from '../src/race/route-validation.js';
import { checkpointRecordKey, legacyCheckpointRecordKey, loadBest, personalResultHistory, readRecord, recordKey } from '../src/race/records.js';
import { campusFixtures, pointDistance, putObstacle, streetCell } from '../src/world/geometry.js';
import { resolveRouteRef, routeRefForCourse } from '../src/world/route-resolver.js';
import { park2DirectionSigns, pointInPoly2D } from '../src/world/maps/shunde2.js';
import {
  SURFACE_WORKER_TIMEOUT_MS, requestSurfaceMeshes, setSurfaceWorkerSource,
} from '../src/world/maps/shunde2/surface-worker.js';
import { park2NorthRoads, park2PerimeterRoads, park2RoadDistance, park2WestWalk } from '../src/world/maps/shunde2/layout.js';
import { shunde2Detail, shunde2LakeSculpture, shunde2Neighborhoods } from '../src/world/maps/shunde2/details.js';
import { campuses } from '../src/world/scene-builder.js';
import {
  ROAD_Y,
  TimeTrial,
  along,
  buildCustomNetworkRoute,
  buildRidingScene,
  captureRideEnvironment,
  courseFrame,
  courseIsLoop,
  coursesByCampus,
  courierLandmarks,
  createShadowChase,
  createWorldQuery,
  foliage,
  getActiveWeatherId,
  guideProgressAt,
  liveDeltaMs,
  makeCyclist,
  makeNetworkCourse,
  makeSeedCourse,
  masonry,
  moveCyclist,
  nearestCourierLandmark,
  networkForCampus,
  park2Bridge,
  park2BridgeHeightAt,
  park2BridgePath,
  park2CanalPoly,
  park2FootHeightAt,
  park2FootPath,
  park2FootSide,
  park2Fixture,
  park2Gate,
  park2Height,
  park2InWater,
  park2LakePoly,
  park2NearestRoad,
  park2Path,
  park2Paved,
  park2Qingyun,
  park2Rideable,
  park2RouteHeightAt,
  park2Taiping,
  park2WidthAt,
  raceEnvironmentKey,
  road,
  scenery,
  setActiveCampus,
  setActiveWeather,
  setStorage,
  shunde2Courses,
  stockBike,
  terrain,
  triangulatePoly2D,
  vehicleBenchmark,
  water,
} from '../src/test-exports.js';

const backing = new Map();
setStorage({
  getItem: key => (backing.has(key) ? backing.get(key) : null),
  setItem: (key, value) => backing.set(key, String(value)),
  removeItem: key => backing.delete(key),
});

setActiveCampus('shunde2');
buildRidingScene('shunde2');
const query = createWorldQuery('shunde2');
const preparedLayers = [road, terrain].map(mesh => mesh.borrowedGeometry);
assert.ok(preparedLayers.every(source => source?.vertices instanceof Float64Array && source.indices instanceof Uint32Array));
function geometryDigest({ vertices, indices }) {
  return createHash('sha256').update(vertices instanceof Float64Array ? vertices : new Float64Array(vertices))
    .update(indices instanceof Uint32Array ? indices : new Uint32Array(indices)).digest('hex');
}
const preparedDigests = preparedLayers.map(geometryDigest);

// Packed transport is lossless at the Shape boundary. Count actual buffers,
// including index and dictionary storage, independently of browser heap size.
{
  let raw = 0, packed = 0;
  for (const layer of preparedLayers) {
    const {vertices, indices, channels} = layer;
    raw += vertices.byteLength + indices.byteLength;
    packed += indices.byteLength;
    for (const {values, ids} of channels) packed += values.buffer.byteLength + ids.buffer.byteLength;
    const target = new Float32Array(vertices.length+11);
    writeChannels(channels, target, 11);
    assert.deepEqual(target.subarray(11), Float32Array.from(vertices));
  }
  assert.ok(packed < raw / 2, 'Channel dictionaries must save at least half of prepared mesh storage');
  console.log('Prepared surface bytes', {raw, packed});
  const ground = preparedLayers[1];
  const editable = indexSurfaceTriangles(ground, 0, ground.indices.length, { maxCellsPerFace: terrainIndexCellLimit });
  const compact = preparedTerrainIndex(ground, terrainIndexCellLimit);
  const p = ground.vertices;
  for (let i = 0; i < p.length; i += 11*13) {
    for (const d of [0, 1e-8, -.37]) {
      const x = p[i]+d, z = p[i+2]-d;
      assert.deepEqual(sampleMeshSurface(compact,x,z), sampleMeshSurface(editable,x,z));
    }
  }
}

// Cover all dictionary widths, including signed zero, hash collisions and
// identical normals/UVs shared by otherwise distinct neighbouring vertices.
{
  const vertices = new Float64Array(65537*11);
  for (let i = 0; i < 65537; i++) {
    vertices[i*11] = i/7;
    vertices[i*11+4] = i%2 ? -0 : 0;
    vertices[i*11+7] = (i%257)/256;
  }
  const source = { vertices, indices: new Uint32Array([0,256,65536]) };
  const packed = packChannels(source);
  assert.deepEqual(packed.channels.map(c=>c.ids.BYTES_PER_ELEMENT), [4,1,2,1]);
  assert.equal(new Set(packed.channels.flatMap(c=>[c.values.buffer,c.ids.buffer])).size,8);
  assert.deepEqual(Array.from(packed.channels[0].ids), Array.from({length:65537},(_,i)=>i));
  assert.deepEqual(Array.from(packed.channels[1].values), [0,0,0,0,-0,0]);
  assert.ok(packChannels({vertices:new Float64Array(),indices:new Uint32Array()}).channels
    .every(c=>!c.values.length&&!c.ids.length));
  const copy = structuredClone(packed, {transfer: packed.channels.flatMap(c=>[c.values.buffer,c.ids.buffer])});
  assert.equal(geometryDigest(borrowChannels(copy)), geometryDigest(source));
}

// Prepared layers keep their source precision, working offsets and public Array editing API.
{
  const shape = new PreparedShape();
  shape.triangle([.123456789123, 0, 0], [2, 1, 0], [0, 0, 2], '#eee');
  const source = { vertices: new Float64Array(shape.vertices), indices: new Uint32Array(shape.indices) };
  const reference = { vertices: shape.vertices.slice(), indices: shape.indices.slice() };
  const uploads = [];
  const gpu = { Mesh: class { constructor(data) { uploads.push(data); } } };
  meshCells(gpu, [shape]);
  shape.clearGeometry();
  shape.appendPrepared(source);
  meshCells(gpu, [shape]);
  assert.equal(readShapeGeometry(shape), source, 'packing keeps the immutable source attached');
  assert.deepEqual(uploads[1], uploads[0], 'packed vertices and ordered indices match the editable layer');
  assert.ok(uploads[1].vertices instanceof Float32Array && uploads[1].indices instanceof Uint32Array);
  assert.deepEqual(shape.vertices, reference.vertices);
  assert.deepEqual(shape.indices, reference.indices);
  assert.equal(shape.borrowedGeometry, null);
  shape.vertices[0] += 1;
  assert.equal(source.vertices[0], reference.vertices[0]);
  shape.appendPrepared(source);
  assert.deepEqual(shape.indices, [0, 1, 2, 3, 4, 5], 'appending to a populated layer rebases indices');
  shape.clearGeometry();
  shape.appendPrepared(source);
  shape.clearGeometry();
  assert.deepEqual(shape.vertices, []);
  assert.deepEqual(shape.indices, []);
  assert.equal(source.vertices[0], reference.vertices[0]);
}

// The shared palm emitter gives its fronds these two facet normals.
const foliageVertices = foliage.vertices;
assert.ok(!foliageVertices.some((nx, i) => i % 11 === 3 && (
  (nx === .07 && foliageVertices[i + 1] === .97 && foliageVertices[i + 2] === .20) ||
  (nx === -.13 && foliageVertices[i + 1] === .95 && foliageVertices[i + 2] === -.20)
)), 'Shunde2 foliage contains a palm frond');

// Authored rocks must reach the baked terrain, including along the steep road cuts.
{
  const rockColors = ['#8b8271', '#7d7667', '#968d79'].map(rgb);
  let rocks = 0;
  for (const { start, lon, lat } of foliage.lodEllipsoids) {
    if (lon !== 6 || lat !== 3) continue;
    const bottom = (start + lat * (lon + 1)) * 11;
    if (!rockColors.some(color => color.every((value, channel) => value === foliageVertices[bottom + 6 + channel]))) continue;
    const [x, y, z] = foliageVertices.slice(bottom, bottom + 3);
    const ground = query.terrainMeshHeight(x, z);
    rocks++;
    assert.ok(ground !== null && y <= ground + .001, `Rock at ${x}, ${z} floats ${y - ground} m above terrain`);
  }
  assert.ok(rocks > 0, 'The map still has grounded rocks');
}

// 1. Qingyun Pagoda Hill mesh grounding
{
  const [qx, qz] = park2Qingyun;
  const baseH = park2Height(qx, qz);
  assert.ok(baseH > 12.0 && baseH < 14.0, `Expected Qingyun hill ~13m, got ${baseH}`);
  let foundVerts = 0;
  let maxVertGap = 0;
  for (let i = 0; i < terrain.vertices.length; i += 11) {
    const vx = terrain.vertices[i], vy = terrain.vertices[i + 1], vz = terrain.vertices[i + 2];
    if (Math.hypot(vx - qx, vz - qz) <= 6.0) {
      foundVerts++;
      const expected = park2Height(vx, vz) - 0.185;
      maxVertGap = Math.max(maxVertGap, Math.abs(vy - expected));
    }
  }
  assert.ok(foundVerts >= 6, `Qingyun Hill must emit terrain vertices under pagoda, got ${foundVerts}`);
  assert.ok(maxVertGap < 0.05, `Terrain vertices under Qingyun Pagoda drifted by ${maxVertGap}`);
}

{
  const options = { makeSeedCourse };
  const week = weeklySeed('shunde2',new Date(2026,10,26));
  assert.equal(week,'Q1-W20261123');
  const course = makeSeedCourse(week,'shunde2');
  assert.equal(course.environment.seed,week);
  const layouts = new Set();
  for (const code of ['Q1-QA0','Q1-QA1','Q1-QA2','Q1-QA3','Q1-QA5','Q1-QA7',week]) {
    const seed = makeSeedCourse(code,'shunde2');
    const ref = routeRefForCourse(seed);
    assert.equal(ref.code,`R1.shunde2.s.${code}.forward.1`);
    assert.deepEqual(serverRouteRules.parseRouteCode(ref.code),parseRouteCode(ref.code));
    assert.equal(resolveRouteRef(ref.code,options).layout,ref.route.layout);
    layouts.add(ref.route.layout);
    const run = rideCourse(seed,false,145);
    assert.equal(run.phase,'done',JSON.stringify(run));
    assert.equal(run.passed,seed.gates.length);
  }
  assert.equal(layouts.size,6,'Cover every published seed route and direction');
}

// 2. Northeast bridge road connection & water clearance
{
  const start = park2BridgePath.rows[0].p;
  const end = park2BridgePath.rows.at(-1).p;
  assert.ok(Math.hypot(start[0] - 399.3, start[2] - 53.6) < 0.5, 'Bridge path must start at north loop apron');
  assert.ok(Math.hypot(end[0] - 366.8, end[2] - 227.5) < 0.5, 'Bridge path must join south loop road');

  let maxArchRise = 0;
  for (let d = 0; d <= park2BridgePath.length; d += 2.0) {
    const p = along(park2BridgePath, Math.min(d, park2BridgePath.length));
    assert.equal(park2InWater(p[0], p[2]), false, `Bridge deck point (${p[0].toFixed(1)}, ${p[2].toFixed(1)}) must not be in water`);
    assert.equal(park2Paved(p[0], p[2]), true, `Bridge deck point d=${d.toFixed(1)} must be paved`);
    maxArchRise = Math.max(maxArchRise, park2BridgeHeightAt(d) - 0.9);
  }
  assert.ok(maxArchRise >= 2.5, `Expected bridge arch rise >= 2.5m over canal, got ${maxArchRise}`);

  const recovered = park2NearestRoad(399, 88);
  assert.equal(park2InWater(recovered.p[0], recovered.p[2]), false);
  assert.ok(Math.hypot(recovered.p[0] - 399, recovered.p[2] - 88) < 5.0, 'Recover on arch bridge should land on bridge');

  const frame = courseFrame(park2BridgePath, 34);
  const drive = { gas: true, brake: false, left: false, right: false, sprint: false };
  for (const side of [-1, 1]) {
    const dx = frame.side[0] * side, dz = frame.side[2] * side;
    const point = offset => [frame.p[0] + dx * offset, frame.p[2] + dz * offset];
    assert.ok(!park2InWater(...point(3.45)) && park2InWater(...point(4.15)), 'Only the paved bridge width is dry over the canal');
    assert.equal(park2Fixture(...point(2.9), .28), null, 'The inner deck remains clear');
    const rail = park2Fixture(...point(3.5), 0, park2BridgeHeightAt(34));
    assert.equal(rail?.kind, 'bridge-rail');
    assert.equal(park2Fixture(...point(3.5), 0, rail.base - .3), null, 'The rail must not block underneath the bridge');
    const rider = makeCyclist(shunde2Courses[0], stockBike, 'bike', null, query);
    Object.assign(rider, { position: query.onCampusGround(frame.p), heading: Math.atan2(dz, dx), speed: 12 });
    for (let i = 0; i < 140; i++) moveCyclist(rider, drive, 1 / 120, false, null, null, [], query);
    const outward = dx * (rider.position[0] - frame.p[0]) + dz * (rider.position[2] - frame.p[2]);
    assert.ok(outward > 2.9 && outward < 3.1 && rider.speed < .1 && !rider.hazard, 'The visible rail must stop the rider before the water');
  }

  // The west bank used to change height abruptly 9 m from the bridge center.
  for (let z = 58; z <= 68; z += .2) {
    for (let x = 386; x <= 394; x += .12) {
      assert.ok(Math.abs(park2Height(x, z) - park2Height(x + .12, z)) < .12, `North landing has an invisible step at ${x}, ${z}`);
    }
  }
}

// Nearby vegetation registers the root of each visible trunk, excluding the canopy.
{
  const trunks = campusFixtures.filter(fixture => fixture.kind === 'tree-trunk');
  assert.ok(trunks.length > 1000, 'The reachable park trees should have individual, indexed trunks');
  for (const { x, z, base, radius, w, depth } of trunks) {
    assert.ok(radius > 0 && w === 2 * radius && depth === w && !park2InWater(x, z) && !park2Paved(x, z));
    const ground = query.terrainMeshHeight(x, z);
    assert.ok(ground !== null && Math.abs(ground - base) < .30, `Trunk at ${x}, ${z} touches the rendered surface`);
  }
  const tree = trunks.find(({ x, z }) => Math.hypot(x - 389.297, z - 138.878) < .02);
  assert.ok(tree, 'Keep the tree beside the south approach');
  const { x, z, radius } = tree, y = query.rideElevation(x, z);
  assert.equal(park2Fixture(x + radius - .02, z, 0, y), tree);
  assert.equal(park2Fixture(x + radius + .02, z, 0, y), null);
  assert.ok(query.safeToRide(x, z + radius + .35, true), 'The rider can pass next to the visible trunk');
  const rider = makeCyclist(shunde2Courses[0], stockBike, 'bike', null, query);
  Object.assign(rider, { position: query.onCampusGround([x - 2, ROAD_Y, z]), heading: 0, speed: 5 });
  const drive = { gas: true, brake: false, left: false, right: false, sprint: false };
  for (let i = 0; i < 140; i++) moveCyclist(rider, drive, 1 / 120, false, null, null, [], query);
  assert.ok(Math.abs(rider.position[0] - (x - radius - .28)) < .06 && rider.speed < .1 && !rider.hazard,
    'A straight ride toward the tree stops at its trunk');
}

// 3. Road height consistency across all 3 roads & junctions
{
  let maxDeckDiff = 0;
  for (let d = 0; d <= park2Path.length; d += 3) {
    const f = courseFrame(park2Path, Math.min(d, park2Path.length));
    const diff = Math.abs(park2Height(f.p[0], f.p[2]) - park2RouteHeightAt(d));
    if (diff > maxDeckDiff) maxDeckDiff = diff;
    assert.equal(park2Paved(f.p[0], f.p[2]), true, `Main path d=${d} should have a continuous road surface`);
  }
  for (let d = 0; d <= park2FootPath.length; d += 3) {
    const f = courseFrame(park2FootPath, Math.min(d, park2FootPath.length));
    const diff = Math.abs(park2Height(f.p[0], f.p[2]) - park2FootHeightAt(d));
    if (diff > maxDeckDiff) maxDeckDiff = diff;
    assert.equal(park2Paved(f.p[0], f.p[2]), true, `Foot path d=${d} should be paved`);
  }
  for (let d = 0; d <= park2BridgePath.length; d += 3) {
    const f = courseFrame(park2BridgePath, Math.min(d, park2BridgePath.length));
    const diff = Math.abs(park2Height(f.p[0], f.p[2]) - park2BridgeHeightAt(d));
    if (diff > maxDeckDiff) maxDeckDiff = diff;
  }
  assert.ok(maxDeckDiff < 0.05, `Expected road deck vs park2Height mismatch < 0.05m, got ${maxDeckDiff}`);

  // Specific parallel / junction height checks
  const referenceHeight = d => park2RouteHeightAt(park2RoadDistance(d));
  assert.ok(Math.abs(referenceHeight(2140) - referenceHeight(3108)) < 0.05, 'Loop parallel roads d=2140 vs 3108 must match elevation');
  assert.ok(Math.abs(referenceHeight(2803) - referenceHeight(3481)) < 0.05, 'Summit descent parallel roads d=2803 vs 3481 must match elevation');

  const northStart = along(park2BridgePath, 0);
  const northMain = along(park2Path, 0);
  assert.ok(Math.abs(park2Height(northStart[0], northStart[2]) - park2Height(northMain[0], northMain[2])) < 0.12);

  const southEnd = along(park2BridgePath, park2BridgePath.length);
  assert.ok(Math.abs(park2BridgeHeightAt(park2BridgePath.length) - park2Height(southEnd[0], southEnd[2])) < 0.12);
}

// 4. Uphill lateral slope softening & corrected lakeside sign
{
  assert.equal(park2FootSide(113.7, 265.2).lakeSide, true, 'Lake center must be flagged as lakeSide');
  assert.equal(park2FootSide(340, 360).lakeSide, false, 'Taiping Mountain flank must not be flattened as lakeSide');

  let maxSlope = 0, maxPrePinchSlope = 0;
  for (let ref = 1750; ref <= 2150; ref += 15) {
    const f = courseFrame(park2Path, park2RoadDistance(ref));
    const roadH = park2Height(f.p[0], f.p[2]);
    for (const offset of [8, 16]) {
      for (const side of [-1, 1]) {
        const sx = f.p[0] + f.side[0] * offset * side;
        const sz = f.p[2] + f.side[2] * offset * side;
        if (offset === 16 && park2FootSide(sx, sz).gap <= 12) continue;
        const slope = Math.abs(park2Height(sx, sz) - roadH) / offset;
        if (slope > maxSlope) maxSlope = slope;
        if (ref <= 2110 && slope > maxPrePinchSlope) maxPrePinchSlope = slope;
      }
    }
  }
  assert.ok(maxPrePinchSlope <= 0.50, `Uphill slope prior to 22m pinch should stay <= 0.50, got ${maxPrePinchSlope.toFixed(3)}`);
  assert.ok(maxSlope < 0.62, `Uphill lateral terrain slope should stay below 0.62, got ${maxSlope.toFixed(3)}`);
}

// 5. Water single source of truth: lake + canal polygons share one truth for collision & rendering
{
  const probe = (x, z, label) => {
    assert.equal(park2InWater(x, z), false, `Water bug: ${label} point (${x.toFixed(2)}, ${z.toFixed(2)}) fell into water`);
  };

  for (let d = 0; d <= park2Path.length; d += 1.5) {
    const f = courseFrame(park2Path, Math.min(d, park2Path.length));
    probe(f.p[0], f.p[2], `main path d=${d.toFixed(1)} center`);
    const half = park2WidthAt(d) * 0.5 + 1.5;
    for (const side of [-1, 1]) {
      probe(f.p[0] + f.side[0] * half * side, f.p[2] + f.side[2] * half * side, `main path d=${d.toFixed(1)} side=${side}`);
    }
  }
  for (let d = 0; d <= park2FootPath.length; d += 1.5) {
    const f = courseFrame(park2FootPath, Math.min(d, park2FootPath.length));
    probe(f.p[0], f.p[2], `foot path d=${d.toFixed(1)} center`);
    for (const side of [-1, 1]) {
      probe(f.p[0] + f.side[0] * 5 * side, f.p[2] + f.side[2] * 5 * side, `foot path d=${d.toFixed(1)} side=${side}`);
    }
  }
  for (let d = 0; d <= park2BridgePath.length; d += 1.5) {
    const f = courseFrame(park2BridgePath, Math.min(d, park2BridgePath.length));
    probe(f.p[0], f.p[2], `bridge path d=${d.toFixed(1)} center`);
    for (const side of [-1, 1]) {
      probe(f.p[0] + f.side[0] * 3.5 * side, f.p[2] + f.side[2] * 3.5 * side, `bridge path d=${d.toFixed(1)} side=${side}`);
    }
  }

  const shoelace = poly => {
    let sum = 0;
    for (let i = 0; i < poly.length; i++) {
      const [x0, z0] = poly[i], [x1, z1] = poly[(i + 1) % poly.length];
      sum += x0 * z1 - x1 * z0;
    }
    return Math.abs(sum) / 2;
  };
  const triArea = tri => Math.abs(
    (tri[1][0] - tri[0][0]) * (tri[2][1] - tri[0][1]) - (tri[2][0] - tri[0][0]) * (tri[1][1] - tri[0][1]),
  ) / 2;

  const lakeTris = triangulatePoly2D(park2LakePoly);
  assert.equal(lakeTris.length, park2LakePoly.length - 2, 'Lake polygon ear clipping must yield n-2 triangles');
  const lakeSum = lakeTris.reduce((sum, tri) => sum + triArea(tri), 0);
  const lakeAnalytic = shoelace(park2LakePoly);
  assert.ok(Math.abs(lakeSum - lakeAnalytic) < 0.5, `Lake triangulation area ${lakeSum.toFixed(2)} vs polygon ${lakeAnalytic.toFixed(2)} must match within 0.5m²`);

  const canalTris = triangulatePoly2D(park2CanalPoly);
  assert.equal(canalTris.length, park2CanalPoly.length - 2, 'Canal polygon ear clipping must yield n-2 triangles');

  // The two polygons overlap by 99.63415 m². Two crossings and the removal
  // of three enclosed bank vertices leave 61 reaches in the external shore.
  const reaches = 61, triangles = 2 * reaches + (reaches - 2);
  assert.equal(water.indices.length, triangles * 3);
  assert.equal(water.vertices.length, triangles * 3 * 11);
  const { foamUv, deepUv } = shunde2Road.shoreline;
  const edges = new Map(), depth = new Map();
  let wetArea = 0;
  for (let i = 0; i < water.indices.length; i += 3) {
    const tri = water.indices.slice(i, i + 3).map(index => {
      const offset = index * 11;
      const [x, y, z, , ny, , , , , u, v] = water.vertices.slice(offset, offset + 11);
      assert.equal(y, WATER_Y);
      assert.ok(ny > .9, 'Water normals point up');
      assert.ok(v === 0 && (u === foamUv || u === deepUv));
      const key = [x, z].join();
      assert.equal(depth.get(key) ?? u, u, 'Water depth is continuous across triangle edges');
      depth.set(key, u);
      return [x, z];
    });
    const [a, b, c] = tri;
    assert.ok((b[1] - a[1]) * (c[0] - a[0]) > (b[0] - a[0]) * (c[1] - a[1]), 'No inverted shoal');
    wetArea += triArea(tri);
    for (const [j, p] of tri.entries()) {
      const q = tri[(j + 1) % 3], key = p.join() + '/' + q.join();
      assert.ok(!edges.has(key), 'No duplicate wet face');
      if (!edges.delete(q.join() + '/' + p.join())) edges.set(key, [p, q]);
    }
  }
  assert.ok(Math.abs(wetArea - (lakeAnalytic + shoelace(park2CanalPoly) - 99.63415043306)) < 1e-6);
  assert.equal(edges.size, reaches);
  assert.equal([...depth.values()].filter(u => u === deepUv).length, reaches);
  const wet = (x, z) => pointInPoly2D(x, z, park2LakePoly) || pointInPoly2D(x, z, park2CanalPoly);
  for (const [p, q] of edges.values()) {
    assert.equal(depth.get(p.join()), foamUv);
    const x = (p[0] + q[0]) * .5, z = (p[1] + q[1]) * .5;
    const dx = (q[1] - p[1]) * .0001, dz = (p[0] - q[0]) * .0001;
    assert.ok(wet(x + dx, z + dz) && !wet(x - dx, z - dz), 'Foam marks a physical water boundary');
  }
}

// 6. Landmark placement & clearance
{
  for (let x = -6; x <= 6; x += 1) {
    assert.equal(park2Rideable(x, park2Gate[1]), true, `Stone gate apron must be rideable at x=${x}, z=${park2Gate[1]}`);
  }

  const taipingGap = Math.hypot(park2Taiping[0] - 285.8, park2Taiping[1] - 620.9);
  assert.ok(taipingGap >= 10.0, `Taiping Pagoda must stay >= 10m clear of summit road, got ${taipingGap.toFixed(2)}m`);
  const taipingH = park2Height(park2Taiping[0], park2Taiping[1]);
  assert.ok(taipingH >= 45.5, `Taiping Pagoda ground must be >= 45.5m, got ${taipingH.toFixed(2)}m`);

  const lake = shunde2Courses[0];
  const bridgeGate = lake.gates.find(gate => gate.name === names.bridge);
  assert.ok(bridgeGate, 'shunde2-lake must include the arch bridge checkpoint');
  const bridgeGap = Math.hypot(bridgeGate.p[0] - park2Bridge[0], bridgeGate.p[2] - park2Bridge[1]);
  assert.ok(bridgeGap < 3.0, `Arch bridge checkpoint must sit on the bridge, got ${bridgeGap.toFixed(2)}m away`);

  const towerGate = lake.gates.find(gate => gate.name === names.towerFoot);
  assert.ok(towerGate, 'shunde2-lake must include the Indigo Shoal Pagoda north slope checkpoint');
  assert.ok(Math.abs(towerGate.p[0] - park2Qingyun[0]) < 15.0,
    `Tower checkpoint must sit by the pagoda, got ${towerGate.p[0].toFixed(1)} vs ${park2Qingyun[0]}`);
}

// Local place names and discoveries stay distinct from the official maps.
{
  assert.equal(campuses.shunde2.name, `华南 · ${names.map}`);
  assert.equal(campuses.shunde2.station, names.station);
  const officialNames = new Set();
  for (const campus of ['szu', 'ucl', 'shunde']) {
    officialNames.add(campuses[campus].name).add(campuses[campus].station);
    for (const course of coursesByCampus[campus]) {
      officialNames.add(course.name);
      for (const gate of course.gates) officialNames.add(gate.name);
      for (const stage of course.stages ?? []) officialNames.add(stage.name);
    }
    for (const site of COURIER_SITE_SPECS[campus]) officialNames.add(site.name).add(site.district);
  }
  const officialEnglish = new Set([...officialNames].map(label => englishText[label]).filter(Boolean));
  for (const label of Object.values(names)) {
    assert.ok(englishText[label], `Missing English name for ${label}`);
    assert.ok(!officialNames.has(label) && !officialEnglish.has(englishText[label]), `Shared official map name: ${label}`);
  }
  backing.set(COURIER_KEY, JSON.stringify({ discovered: {
    shunde: ['青云塔山脚'],
    shunde2: ['跨水拱桥', names.bridge, '石牌坊广场'],
  } }));
  const { discovered } = readExplorerProgress();
  assert.deepEqual(discovered.shunde2, ['weixi-bridge', 'wuying-plaza']);
  assert.deepEqual(discovered.shunde, ['qingyun-pagoda']);
  backing.delete(COURIER_KEY);
}

// 7. Four courses, route guidance, live delta speed curve, courier sites & 2.4.0 modes
{
  assert.equal(shunde2Courses.length, 4, 'shunde2 must expose 4 courses');
  assert.equal(coursesByCampus.shunde2.length, 4);
  assert.deepEqual(shunde2Courses.map(course => course.id),
    ['shunde2-lake', 'shunde2-climb', 'shunde2-descent', 'shunde2-grand']);
  assert.equal(courseIsLoop(shunde2Courses[0]), true, 'shunde2-lake must be a closed loop');
  assert.equal(courseIsLoop(shunde2Courses[3]), true, 'shunde2-grand must be a closed loop');
  assert.equal(shunde2Courses[3].stages.length, 2, 'shunde2-grand must expose 2 stages');

  for (const event of shunde2Courses) {
    for (let i = 1; i < event.gates.length; i++) {
      const gap = event.gates[i].distance - event.gates[i - 1].distance;
      assert.ok(gap <= 270, `${event.id} checkpoint gap #${i} = ${gap.toFixed(1)}m exceeds 270m`);
    }
    assert.ok(event.elevation.profile.length >= 20, `${event.id} elevation profile too coarse (${event.elevation.profile.length})`);
    const bench = vehicleBenchmark(event, 'bike').run;
    assert.ok(bench.samples.length > 20, `${event.id} benchmark samples too few (${bench.samples.length})`);

    let nextGate = 1, previous = 0;
    for (let d = 0; d <= event.length; d += 5) {
      while (nextGate < event.gates.length - 1 && d > event.gates[nextGate].distance) nextGate++;
      const f = courseFrame(event.path, Math.min(d, event.length));
      const progress = guideProgressAt(event,
        [f.p[0], park2Height(f.p[0], f.p[2]) + 0.02, f.p[2]],
        Math.atan2(f.f[2], f.f[0]), previous, nextGate);
      assert.ok(progress !== null, `${event.id} guideProgressAt returned null at d=${d}`);
      assert.ok(Math.abs(progress - d) < 12, `${event.id} guide progress ${progress.toFixed(1)} drifted at d=${d}`);
      previous = progress;
    }
  }

  const climb = shunde2Courses[1];
  const climbBench = vehicleBenchmark(climb, 'bike').run;
  const nextGate = 3;
  const prevGate = climb.gates[nextGate - 1];
  const gate = climb.gates[nextGate];
  const from = prevGate.distance + 20, to = gate.distance - 20;
  const startOffset = climbBench.samples[0][6];
  const sample = climbBench.samples.find(row => row[6] - startOffset >= from && row[6] - startOffset <= to);
  assert.ok(sample, 'shunde2-climb benchmark must cover the graded segment used by liveDeltaMs');
  const [sampleTime, , , , , , sampleTravel] = sample;

  // 与 records.js 相同的 travel<->time 反查，用来把采样点换算成赛段里程比例。
  const travelAt = time => {
    const rows = climbBench.samples;
    if (time <= rows[0][0]) return rows[0][6];
    if (time >= rows.at(-1)[0]) return rows.at(-1)[6];
    let lo = 0, hi = rows.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (rows[mid][0] <= time) lo = mid; else hi = mid;
    }
    const a = rows[lo], b = rows[hi];
    const f = Math.min(1, Math.max(0, (time - a[0]) / Math.max(1e-5, b[0] - a[0])));
    return a[6] + (b[6] - a[6]) * f;
  };
  const startTravel = travelAt(climbBench.splits[prevGate.index]);
  const endTravel = travelAt(climbBench.splits[gate.index]);
  assert.ok(endTravel > startTravel + 0.5, 'shunde2-climb benchmark must gain travel inside the graded segment');
  const frac = Math.min(1, Math.max(0, (sampleTravel - startTravel) / (endTravel - startTravel)));
  const progressEstimate = prevGate.distance + frac * (gate.distance - prevGate.distance);

  const delta = liveDeltaMs({
    phase: 'race',
    event: climb,
    reference: climbBench,
    nextGate,
    elapsed: sampleTime,
    progressEstimate,
  });
  assert.ok(Number.isFinite(delta), 'liveDeltaMs must return a finite value on benchmark time-travel samples');
  assert.ok(Math.abs(delta) < 250, `liveDeltaMs must follow the reference speed curve, offset ${delta.toFixed(1)}ms`);

  const event = shunde2Courses[0];
  const bench = vehicleBenchmark(event, 'bike').run;

  const chase = createShadowChase();
  assert.equal(chase.start({
    event,
    vehicle: 'bike',
    difficulty: 'standard',
    reference: bench,
    campus: 'shunde2',
    landmarkAt: nearestCourierLandmark,
  }), true);
  assert.equal(chase.phase, 'headstart');
  chase.stop();

  setActiveWeather('night');
  assert.equal(getActiveWeatherId(), 'night');
  const trial = new TimeTrial(event, stockBike, 'bike', null, query);
  trial.start({ weather: 'night' });
  assert.equal(trial.phase, 'count');
  assert.equal(trial.rideEnvironment.weather, 'night');
  setActiveWeather('day');

  assert.equal(courierLandmarks('shunde2').length, 10, 'shunde2 must expose 10 courier landmarks');
}

// 8. Mountain rail blocks the grass cuts while the summit fork stays rideable.
{
  const { path } = shunde2Courses[1];
  for (const [start, end] of [[495, 710], [530, 710], [510, 675], [565, 710], [545, 675]]) {
    const [ax, , az] = along(path, start), [bx, , bz] = along(path, end);
    const samples = Math.ceil(Math.hypot(bx - ax, bz - az) / .25);
    let blocked = false;
    for (let i = 1; i < samples; i++) {
      const t = i / samples;
      blocked ||= !query.safeToRide(ax + (bx - ax) * t, az + (bz - az) * t, true);
    }
    assert.ok(blocked, `Mountain grass cut ${start}–${end} m must meet the rail`);
  }
  for (const event of shunde2Courses) {
    for (let d = 0; d <= event.length; d += 1) {
      const [x, , z] = along(event.path, d);
      assert.ok(query.safeToRide(x, z, true), `${event.id} must stay rideable at ${d} m`);
    }
  }
  const { step } = shunde2Road.rail;
  for (const { from, to, side, setback = shunde2Road.rail.setback } of shunde2Detail.cliffRails) {
    const shoulder = (ref) => {
      const d = park2RoadDistance(ref), f = courseFrame(park2Path, d);
      const offset = side * (park2WidthAt(d) / 2 + setback);
      return [f.p[0] + f.side[0] * offset, f.p[2] + f.side[2] * offset];
    };
    for (let ref = from; ref < to; ref += step) {
      const [ax, az] = shoulder(ref), [bx, bz] = shoulder(Math.min(to, ref + step));
      const x = (ax + bx) / 2, z = (az + bz) / 2;
      assert.ok(!park2Paved(x, z) && !query.safeToRide(x, z, true, true), `Open or misplaced roadside rail at ${ref} m`);
      assert.equal(park2Fixture(x, z, .28, park2Height(x, z))?.name, '山路护栏', `Missing solid rail at ${ref} m`);
    }
  }
}

// 9. Fast outward runs hit the guardrail, and a real elevation drop triggers recovery.
{
  const event = shunde2Courses[1];
  const input = { gas: true, brake: false, left: false, right: false, sprint: false };
  const startAt = (ref, side, rider) => {
    const frame = courseFrame(park2Path, park2RoadDistance(ref));
    const position = query.onCampusGround(frame.p);
    const dx = frame.side[0] * side, dz = frame.side[2] * side;
    Object.assign(rider, { position, heading: Math.atan2(dz, dx), speed: 18 });
    return { position, dx, dz };
  };

  for (const [ref, side, vehicle] of [[1854, 1, 'bike'], [2146, 1, 'bike'], [2268, -1, 'trail'],
    [3068, -1, 'bike'], [3106, -1, 'trail'], [3192, 1, 'trail'], [3333, 1, 'bike'], [3410, -1, 'bike'], [3571, 1, 'trail']]) {
    const rider = makeCyclist(event, stockBike, vehicle, null, query);
    const { position, dx, dz } = startAt(ref, side, rider);
    for (let i = 0; i < 180 && !rider.hazard; i++) moveCyclist(rider, input, 1 / 120, false, null, null, [], query);
    const [x, y, z] = rider.position;
    const outward = dx * (x - position[0]) + dz * (z - position[2]);
    assert.ok(outward > 3 && outward < 9 && rider.speed < .5, `The rail must stop ${vehicle} at ${ref} m`);
    assert.ok(rider.hazard === null && Math.abs(y - position[1]) < .75, `Rider went over the edge at ${ref} m`);
  }

  const trial = new TimeTrial(event, stockBike, 'trail', null, query);
  trial.freeRide();
  // This probe starts on the high side of the drop, beyond the guardrail.
  const edgeX = 241.5996, edgeZ = 434.2672;
  const position = [edgeX, query.rideElevation(edgeX, edgeZ) + ROAD_Y, edgeZ];
  const heading = -2.498092;
  const dropX = edgeX + .1 * Math.cos(heading), dropZ = edgeZ + .1 * Math.sin(heading);
  assert.ok(position[1] - query.rideElevation(dropX, dropZ) >= shunde2Road.cliffDrop);
  Object.assign(trial.rider, { position, heading, speed: 12, paved: false });
  let airborneSteps = 0;
  for (let i = 0; i < 140; i++) {
    trial.step(input);
    assert.equal(trial.freeHazardNotice, null, 'No teleport while descending through open air');
    if (trial.rider.airtime > 0) airborneSteps++;
  }
  assert.ok(airborneSteps > 100 && trial.rider.position[1] < position[1] - 6);
  // The original landing site is an unsafe bank. Keep the original recovery checks.
  for (let i = 0; i < 280 && !trial.freeHazardNotice; i++) trial.step(input);
  const [x, y, z] = trial.rider.position;
  assert.match(trial.freeHazardNotice?.text ?? '', /冲出山路/);
  assert.ok(park2Paved(x, z) && trial.rider.speed === 0 && Math.abs(y - position[1]) < 1, 'Recovery must return to the upper road');

  const [summitX, summitZ] = park2Taiping;
  for (let x = summitX - 12; x <= summitX; x++) {
    assert.ok(query.safeToRide(x, summitZ, true), 'The summit lookout approach must stay open');
  }
}

// Follow the two approaches from the reported switchback and the southern grass slope.
{
  const input = { gas: true, brake: false, left: false, right: false, sprint: false };
  function ride(fromX, fromZ, heading, speed, vehicle, reached) {
    const rider = makeCyclist(shunde2Courses[1], stockBike, vehicle, null, query);
    const position = [fromX, query.rideElevation(fromX, fromZ) + ROAD_Y, fromZ];
    Object.assign(rider, { position, heading, speed, paved: query.surfaceAt(fromX, fromZ) });
    for (let i = 0; i < 2400 && !reached(rider.position); i++) {
      const before = rider.position[1];
      moveCyclist(rider, input, 1 / 120, false, null, null, [], query);
      assert.equal(rider.hazard, null, `${vehicle} hit a false hazard`);
      assert.ok(Math.abs(rider.position[1] - before) < .15, `${vehicle} hit a height step`);
    }
    assert.ok(reached(rider.position), `${vehicle} got stuck from ${fromX}, ${fromZ}`);
  }
  for (const vehicle of ['bike', 'ebike', 'chair', 'trail']) {
    ride(326.5, 342.5, 1.2, 5, vehicle, ([x, , z]) => z >= 355 && query.surfaceAt(x, z));
    ride(331.36, 355, 1.2 + Math.PI, 5, vehicle, ([x, , z]) => z <= 343 && query.surfaceAt(x, z));
    ride(127, 559, .31, 1.2, vehicle, ([x]) => x >= 136);
  }
  ride(90, 553, .42, 1.2, 'bike', ([x]) => x >= 136);

  for (let z = 346.5; z <= 352; z += .25) {
    const x = 326.5 + (z - 342.5) * Math.cos(1.2) / Math.sin(1.2);
    const ground = query.terrainMeshHeight(x, z);
    assert.ok(ground !== null && Math.abs(ground - query.rideElevation(x, z)) < .55,
      `The switchback bed must support the entire crossing at ${x}, ${z}`);
  }

  const shoreLimit = Math.max(...park2LakePoly.map(([, z]) => z)) + shunde2Road.shoreDistance.exactTo;
  assert.ok(Math.abs(query.rideElevation(90, shoreLimit - .01) - query.rideElevation(90, shoreLimit + .01)) < .04,
    'The lake-distance transition must not introduce an off-road step');
}

// Cross the open Pinestring verge from both paved sides and across the western road edge.
{
  const savedWeather = getActiveWeatherId();
  const input = { gas: true, brake: false, left: false, right: false, sprint: false };
  const course = shunde2Courses.at(-1);
  const cuts = [[1783, 1814], [1790, 1816]].map(stations => stations.map(ref => along(park2Path, park2RoadDistance(ref))));
  const vergePoint = (ref, beyondEdge) => {
    const d = park2RoadDistance(ref), { p, side } = courseFrame(park2Path, d);
    const offset = park2WidthAt(d) * .5 + beyondEdge;
    return [p[0] + side[0] * offset, 0, p[2] + side[2] * offset];
  };
  for (const [ref, end] of [[1767, 1771], [1770, 1770], [1773, 1769]]) cuts.push([vergePoint(ref, -.7), vergePoint(end, 3.5)]);
  try {
    for (const weather of ['day', 'rain']) {
      setActiveWeather(weather);
      for (const points of cuts) for (const [[x, , z], [fx, , fz]] of [points, [...points].reverse()]) {
        const finishSurface = query.surfaceKindAt(fx, fz);
        for (const vehicle of ['bike', 'ebike', 'chair', 'trail']) {
          const rider = makeCyclist(course, stockBike, vehicle, null, query);
          Object.assign(rider, { position: [x, query.rideElevation(x, z) + ROAD_Y, z],
            heading: Math.atan2(fz - z, fx - x), speed: 1.1 });
          let onGrass = false, onRoad = false, reached = false;
          for (let tick = 0; tick < 2400 && !reached; tick++) {
            const before = rider.position[1];
            moveCyclist(rider, input, 1 / 120, false, null, null, [], query);
            assert.equal(rider.hazard, null, `Unexpected hazard on the Pinestring verge (${vehicle})`);
            assert.ok(Math.abs(rider.position[1] - before) < .12, `Height step on the Pinestring verge (${vehicle})`);
            const [px, , pz] = rider.position;
            onGrass ||= rider.surfaceKind === 'grass';
            onRoad ||= rider.surfaceKind === 'paved';
            reached = rider.surfaceKind === finishSurface && Math.hypot(px - fx, pz - fz) < .9;
          }
          assert.ok(onGrass && onRoad && reached, `Pinestring verge ${weather}: ${vehicle} crosses between ${x}, ${z} and ${fx}, ${fz}`);
        }
      }
    }
  } finally {
    setActiveWeather(savedWeather);
  }
}

// 10. Junction widths blend through the turn and benches stay off the road.
{
  for (const { at, span, before, after } of shunde2Detail.widthTransitions) {
    assert.ok(Math.abs(park2WidthAt(park2RoadDistance(at - span / 2)) - before) < 1e-8);
    assert.ok(Math.abs(park2WidthAt(park2RoadDistance(at)) - (before + after) / 2) < 1e-8);
    assert.ok(Math.abs(park2WidthAt(park2RoadDistance(at + span / 2)) - after) < 1e-8);
  }
  const { vertices } = readShapeGeometry(scenery);
  function pointsByColor(hex) {
    const color = rgb(hex), points = [];
    for (let i = 0; i < vertices.length; i += 11) {
      if (color.every((n, j) => n === vertices[i + 6 + j])) points.push(vertices.slice(i, i + 6));
    }
    return points;
  }
  const hatches = pointsByColor(shunde2Road.mergeApron.color);
  assert.equal(hatches.length, shunde2Road.mergeApron.count * 2 * 4);
  for (const [x, y, z] of hatches) {
    assert.ok(park2Paved(x, z) && !park2InWater(x, z), 'Merge apron stripe extends beyond the paved road');
    const lift = y - park2Height(x, z) - ROAD_Y;
    assert.ok(lift > 0 && lift < .015, 'Hatching must clear the road without floating');
  }
  const feet = pointsByColor('#3f5145').filter(p => p[4] < -.99), back = pointsByColor('#ab784d');
  for (const { x, z } of shunde2Detail.benches) {
    assert.ok(!park2Paved(x, z) && !park2InWater(x, z), 'Lookout bench must sit beside the road on dry ground');
    const nearby = ([u, , v]) => Math.hypot(x - u, z - v) < 1.2;
    const contacts = feet.filter(nearby);
    assert.equal(contacts.length, 8, 'Both bench feet must have four contacts');
    for (const [u, y, v] of contacts) {
      const ground = query.terrainMeshHeight(u, v);
      assert.ok(ground !== null && y <= ground + .001, `Bench at ${x}, ${z} floats above the baked terrain`);
    }
    const levels = back.filter(nearby).map(p => p[1]);
    assert.ok(Math.abs(Math.max(...levels) - Math.min(...levels) - .382) < .0001, 'Bench timbers must stay level');
  }
}

// Check the new road widths and ride the bridgehead and the perimeter lanes.
{
  for (const { path, name, kind } of [...park2NorthRoads, ...park2PerimeterRoads]) {
    let lastHeight = null;
    for (let d = .25; d < path.length - .25; d += .25) {
      const { p: [x, , z], side } = courseFrame(path, d);
      const height = query.rideElevation(x, z);
      assert.ok(lastHeight === null || Math.abs(height - lastHeight) < .075, `${name} has a step at ${x}, ${z}`);
      lastHeight = height;
      for (const edge of [-.7, 0, .7]) {
        const px = x + side[0] * path.width * edge, pz = z + side[2] * path.width * edge;
        const material = query.surfaceKindAt(px, pz);
        assert.ok(material === kind || (kind === 'gravel' && material === 'paved'), `${name} loses its rideable width`);
        assert.ok(query.safeToRide(px, pz, true), `${name} is blocked at ${px}, ${pz}`);
      }
    }
  }

  function rideLocalRoad({ path, name, kind }, vehicle, direction) {
    const start = direction > 0 ? 1.5 : path.length - 1.5;
    const finish = along(path, direction > 0 ? path.length - .4 : .4);
    const frame = courseFrame(path, start);
    const [x, , z] = frame.p;
    const rider = makeCyclist(shunde2Courses[0], stockBike, vehicle, null, query);
    const position = [x, query.rideElevation(x, z) + ROAD_Y, z];
    Object.assign(rider, { position, heading: Math.atan2(direction * frame.f[2], direction * frame.f[0]),
      speed: 3.5, paved: query.surfaceAt(x, z) });
    let index = path.rows.findIndex(row => row.distance >= start);
    for (let tick = 0; tick < 10000; tick++) {
      const [px, py, pz] = rider.position;
      if (Math.hypot(finish[0] - px, finish[2] - pz) < 1.35) return;
      let nearest = Infinity;
      const first = Math.max(0, index - 24), last = Math.min(index + 25, path.rows.length);
      for (let i = first; i < last; i++) {
        const [rx, , rz] = path.rows[i].p;
        const distance = Math.hypot(px - rx, pz - rz);
        if (distance < nearest) { nearest = distance; index = i; }
      }
      const target = along(path, path.rows[index].distance + direction * 3.2);
      const angle = Math.atan2(target[2] - pz, target[0] - px) - rider.heading - rider.yawRate * .085;
      const steer = Math.atan2(Math.sin(angle), Math.cos(angle));
      moveCyclist(rider, { gas: rider.speed < 5.7, brake: rider.speed > 6.1,
        right: steer > .025, left: steer < -.025, sprint: false }, 1 / 120, false, null, null, [], query);
      assert.equal(rider.hazard, null, `${vehicle} hit a false hazard on ${name}`);
      const material = query.surfaceKindAt(rider.position[0], rider.position[2]);
      assert.ok(material === kind || (kind === 'gravel' && material === 'paved'),
        `${vehicle} left ${name} at ${rider.position[0]}, ${rider.position[2]}`);
      assert.ok(Math.abs(rider.position[1] - py) < .12, `${vehicle} hit a step on ${name}`);
    }
    assert.fail(`${vehicle} could not ride through ${name} in direction ${direction}`);
  }

  const turn = park2NorthRoads.find(({ name }) => name === names.bridgeTurn);
  const street = park2NorthRoads.find(({ name }) => name === names.gardenStreet);
  const gateBend = park2NorthRoads.find(({ name }) => name === names.gate);
  const hillsideLanes = new Set([names.villageLane, names.eastLane, names.eastPath]);
  for (const direction of [-1, 1]) {
    for (const vehicle of ['bike', 'ebike', 'chair', 'trail']) rideLocalRoad(turn, vehicle, direction);
    rideLocalRoad(street, 'bike', direction);
    rideLocalRoad(gateBend, 'bike', direction);
    for (const lane of park2PerimeterRoads) {
      const vehicles = hillsideLanes.has(lane.name) ? ['bike', 'ebike', 'chair', 'trail'] : ['bike'];
      for (const vehicle of vehicles) rideLocalRoad(lane, vehicle, direction);
    }
  }
}

// Each perimeter road connects back to the ring at both ends.
{
  assert.equal(park2PerimeterRoads.length, 8);
  const joined = [park2Path, park2BridgePath];
  const contains = (path, x, z) => path.rows.some(({ p: [ax, , az] }, index) => {
    const next = path.rows[index + 1];
    if (!next) return false;
    const dx = next.p[0] - ax, dz = next.p[2] - az;
    const span = dx * dx + dz * dz;
    if (!span) return false;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / span));
    return Math.hypot(x - ax - t * dx, z - az - t * dz) < .05;
  });
  for (const { name, path } of park2PerimeterRoads) {
    for (const { p: [x, , z] } of [path.rows[0], path.rows.at(-1)]) {
      assert.ok(joined.some(parent => contains(parent, x, z)), `${name} has a dead end at ${x}, ${z}`);
      assert.ok(park2Paved(x, z) && query.safeToRide(x, z, true), `${name} cannot connect at ${x}, ${z}`);
    }
    joined.push(path);
  }
  for (const { name, lots } of shunde2Neighborhoods) {
    for (const [x, z] of lots) {
      assert.equal(query.buildingAt(x, z, .1)?.name, name, `${name} must have collisions only on its lots`);
      assert.equal(query.surfaceKindAt(x, z), 'grass', 'A house must leave the street clear');
    }
  }
}

// The through route branches gently at the dike, joins the village, and enters Pinestring from the ring.
{
  const lane = name => park2PerimeterRoads.find(road => road.name === name).path;
  const dike = lane(names.westDikeRoad), village = lane(names.villageLane);
  const link = lane(names.dikeVillageLane), east = lane(names.eastLane);
  const [linkStart, linkEnd] = [link.rows[0], link.rows.at(-1)].map(({ p }) => [p[0], p[2]]);
  const eastStart = east.rows.at(-1).p;
  const ringJoin = pointDistance(park2Path, [eastStart[0], eastStart[2]]);
  assert.ok(Math.hypot(eastStart[0] - park2BridgePath.rows.at(-1).p[0], eastStart[2] - park2BridgePath.rows.at(-1).p[2]) < .08,
    'Pinestring must be reachable directly from the south bridge junction');
  const tangents = [
    [courseFrame(dike, pointDistance(dike, linkStart)).f, courseFrame(link, 0).f],
    [courseFrame(link, link.length).f, courseFrame(village, pointDistance(village, linkEnd)).f],
    [courseFrame(park2Path, ringJoin).f, courseFrame(east, east.length).f.map(n => -n)],
  ];
  for (const [from, to] of tangents) {
    assert.ok(from[0] * to[0] + from[2] * to[2] > Math.cos(Math.PI / 6), 'Through junction must turn by less than 30 degrees');
  }
  for (const { x, z, title, subtitle } of park2DirectionSigns) {
    assert.ok(subtitle && !park2Paved(x, z) && !park2InWater(x, z), `${title} must be bilingual and stand on a dry verge`);
    assert.ok(!park2Fixture(x, z, .1, query.rideElevation(x, z)), `${title} must have an unobstructed verge`);
  }
}

// 11. The main line bypasses the original bend, with the walk still accessible.
{
  const [x, , z] = along(park2WestWalk, park2WestWalk.length / 2);
  assert.ok(park2Paved(x, z) && query.safeToRide(x, z, true));
  assert.ok(park2RoadDistance(830) < 780, 'Refined west bank should remove the old detour');
  const road = shunde2Courses[0].path;
  assert.ok(road.rows.filter(row => row.distance < 300).every(({ p }) => park2Paved(p[0], p[2])));
}

// 12. Keep every pre-B4 local score out of the revised road and gravel courses.
{
  const reverse = deriveCourseVariant(shunde2Courses[0], { direction: 'reverse', laps: 2 });
  for (const event of [...shunde2Courses, reverse]) {
    const suffix = event === reverse ? ':rev:2lap' : '';
    const score = vehicleBenchmark(event, 'bike').run;
    for (const oldVersion of [1, 2]) {
      const oldKey = `checkpoints:shunde2-loop-${oldVersion}:${event.id}${suffix}`;
      backing.set(oldKey, JSON.stringify(score));
      assert.equal(readRecord(event, oldKey)?.time, score.time, 'Old fixture must be a structurally valid record');
    }
    assert.equal(loadBest(event), null, 'Old scores must not enter the B4 scoreboard');
    assert.equal(recordKey(event), `shunde2-loop-3:${event.id}${suffix}`);

    const environment = raceEnvironmentKey(event, captureRideEnvironment(event));
    assert.ok(environment);
    const key = checkpointRecordKey(event, 'bike', environment);
    const oldScoped = legacyCheckpointRecordKey(event, 'bike', environment);
    backing.set(oldScoped, JSON.stringify({ ...score, vehicle: 'bike', environment }));
    assert.equal(loadBest(event, 'bike', environment), null, 'Pre-revision times must stay outside the active group');
    assert.deepEqual(personalResultHistory(event, 'bike', environment)[0].run.splits, score.splits);
    const trial = new TimeTrial(event);
    trial.start();
    trial.splits = [...score.splits];
    trial.finishAt(score.time);
    assert.ok(backing.has(key), 'A confirmed finish records the fully qualified group');
    assert.equal(loadBest(event, 'bike', environment)?.time, score.time);
    assert.equal(loadBest(event), null, 'Environment-specific scores must stay out of the unscoped archive');

    const ref = routeRefForCourse(event, event.variant);
    assert.ok(ref, 'A fixed map route must have a route code');
    assert.deepEqual(serverRouteRules.parseRouteCode(ref.code), parseRouteCode(ref.code));
    const resolved = resolveRouteRef({ ...ref.route, code: ref.code }, { coursesByCampus });
    assert.ok(resolved);
    assert.equal(recordKey(resolved.event), recordKey(event));
  }
  assert.match(recordKey(coursesByCampus.shunde[0]), /^shunde-qingyun-1:/);
  const seed = { campus: 'shunde2', source: 'seed', seed: 'S2-QA' };
  assert.equal(normalizeRouteSpec(seed), null);
  assert.equal(serverRouteRules.normalizeRoute(seed), null);
}

// The map publishes a local workshop network and keeps its original room modes.
{
  assert.deepEqual(mapDefinition('shunde2').online, ['fixed']);
  const network = networkForCampus('shunde2');
  const options = { networkFor: () => network, makeNetworkCourse };
  const cases = [
    [['westEntry', 'westCrossing', 'westPathExit'], 'e11~1,e14~1', 237.5, 3, 237.5, 3],
    [['gate', 'westEntry', 'westCrossing', 'westFork', 'dikeVillageFork', 'villageWestMerge', 'villageCrossing', 'villageExit'],
      'e1~1,e11~1,e12~1,e15~1,e20~1,e18~1,e19~1', 893, 8, 868, 7],
    [['bridgeNorth', 'eastEntry', 'eastCrossing', 'eastReturn', 'bridgeSouth'], 'e9~1,e22~1,e23~1,e24~1', 212.1, 5, 199.1, 3],
  ];
  for (const [nodes, edges, length, gates, workshopLength, workshopCount] of cases) {
    const draft = buildCustomNetworkRoute('shunde2', nodes, network);
    assert.equal(draft.code, 'R1.shunde2.n.shunde2-network-v1.forward.1.' + edges);
    const published = makeNetworkCourse(draft.route, network, true);
    assert.ok(Math.abs(published.length-length)<.12);
    assert.equal(published.gates.length,gates);
    assert.equal(draft.preview.gates.length,workshopCount);
    for (const direction of ['forward', 'reverse']) {
      const expected = draft.code.replace('.forward.', '.' + direction + '.');
      const decoded = parseRouteCode(expected);
      assert.deepEqual(serverRouteRules.parseRouteCode(expected), decoded);
      assert.equal(serverRouteRules.encodeRoute(decoded), expected);
      const { event, route, layout } = resolveRouteRef(expected, options);
      assert.equal(routeRefForCourse(event).code, expected);
      assert.equal(resolveRouteRef(route, options).layout, layout);
      assert.equal(resolveRouteRef({ ...route, layout: 'deadbeef' }, options), null);
      assert.ok(Math.abs(event.length - workshopLength) < .12);
      assert.equal(event.gates.length, workshopCount);
      const run = rideCourse(event, false, 125);
      assert.equal(run.phase, 'done', JSON.stringify(run));
      assert.equal(run.passed, workshopCount);
      console.log('Shunde2 workshop ' + direction + ': ' + event.length.toFixed(1) + ' m, ' +
        workshopCount + ' gates, ' + (run.elapsed / 1000).toFixed(3) + ' s.');
    }
  }
  for (const [override, error] of [
    [{ edges: ['qa-edge'] }, /道路边不存在/],
    [{ networkRevision: 'shunde2-network-v0' }, /道路网络版本不匹配/],
    [{ edges: ['e1', 'e9'] }, /道路边未首尾连接/],
  ]) {
    const route = { campus: 'shunde2', source: 'network', networkRevision: network.revision, edges: ['e11', 'e14'], ...override };
    assert.match(routeValidationError(route, options), error);
    assert.equal(resolveRouteRef(route, options), null);
  }
  const loop = buildCustomNetworkRoute('shunde2',
    ['villageEntry', 'villageWestMerge', 'villageCrossing', 'villageExit', 'villagePathEntry', 'villageEntry'], network);
  const base = resolveRouteRef(loop.code, options).event;
  assert.ok(courseIsLoop(base));
  assert.equal(resolveRouteRef('R1.shunde2.n.shunde2-network-v1.forward.2.' + cases[0][1], options), null);
  for (const direction of ['forward', 'reverse']) {
    const code = loop.code.replace('.forward.1.', '.' + direction + '.3.');
    const { event } = resolveRouteRef(code, options);
    assert.equal(routeRefForCourse(event).code, code);
    assert.ok(Math.abs(event.length - 3 * base.length) < .01);
    assert.equal(event.gates.length, 3 * (base.gates.length - 1) + 1);
    const trial = new TimeTrial(event);
    trial.start();
    const { position, heading } = trial.rider;
    const gate = event.gates[0];
    assert.ok(query.safeToRide(position[0], position[2]) && trial.rider.surfaceKind !== 'grass');
    assert.ok((gate.p[0] - position[0]) * Math.cos(heading) + (gate.p[2] - position[2]) * Math.sin(heading) > 1);
    const run = rideCourse(event, false, 220);
    assert.equal(run.phase, 'done', JSON.stringify(run));
    assert.equal(run.passed, event.gates.length);
  }
}

// 13. Compare the emitted road and ground triangles independently of the road query.
{
  const meshIndex = mesh => {
    const cells = new Map();
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const triangle = mesh.indices.slice(i, i + 3).map(index => mesh.vertices.slice(index * 11, index * 11 + 3));
      const xs = triangle.map(p => p[0]), zs = triangle.map(p => p[2]);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
      putObstacle(cells, triangle, (minX + maxX) / 2, (minZ + maxZ) / 2, (maxX - minX) / 2, (maxZ - minZ) / 2);
    }
    return cells;
  };
  const sample = (cells, x, z) => {
    const heights = [];
    for (const [a, b, c] of cells.get(streetCell(x, z)) ?? []) {
      const denominator = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
      if (Math.abs(denominator) < 1e-7) continue;
      const u = ((x - a[0]) * (c[2] - a[2]) - (z - a[2]) * (c[0] - a[0])) / denominator;
      const v = ((z - a[2]) * (b[0] - a[0]) - (x - a[0]) * (b[2] - a[2])) / denominator;
      if (u > 1e-6 && v > 1e-6 && u + v < 1 - 1e-6) heights.push(a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]));
    }
    return heights;
  };
  const roadCells = meshIndex(road), groundCells = meshIndex(terrain);
  const areas = [
    [85, 113, 480, 498],    // former lakeside overlap
    [352, 378, 214, 244],   // bridge approach junction
    [372, 412, 44, 73],    // north bridge landings and the rounded road merge
    [-161, -67, 216, 241], // west lane and its gravel connection
    [-39, 8, 571, 603],    // village loop and field path junction
    [370, 418, 188, 241],  // eastern perimeter connections
    [307, 349, 327, 362],   // inside the first mountain switchback
    [277, 291, 594, 621],   // former summit spur
    [-98, -74, 128, 148],   // two entries to the west-bank walk
  ];
  for (const [minX, maxX, minZ, maxZ] of areas) {
    for (let x = minX + .123; x <= maxX; x += .73) for (let z = minZ + .079; z <= maxZ; z += .71) {
      const decks = sample(roadCells, x, z);
      const ground = sample(groundCells, x, z);
      assert.ok(decks.length <= 1, `Overlapping road faces at ${x}, ${z}`);
      if (decks.length) {
        assert.ok(park2Paved(x, z), `Road treatment missing at ${x}, ${z}`);
        assert.ok(ground.every(y => y < decks[0]), `Terrain penetrates road at ${x}, ${z}`);
      }
      if (ground.length) {
        const height = query.terrainMeshHeight(x, z);
        assert.ok(height !== null && Math.abs(height - Math.max(...ground)) < 1e-4,
          `Shared terrain index must match the rendered mesh at ${x}, ${z}`);
      }
    }
  }
  for (const [x, z] of [[88.3, 484.2], [98.6, 483.5], [280.5, 603.9]]) {
    assert.equal(query.surfaceKindAt(x, z), 'grass', `Dead-end pavement still present at ${x}, ${z}`);
  }

  // Check the actual emitted road perimeter against the visible verge faces from the side.
  const edgePointKey = ([x, , z]) => `${x.toFixed(6)}:${z.toFixed(6)}`;
  const exterior = new Map();
  for (const triangle of new Set([...roadCells.values()].flat())) {
    for (const [i, p] of triangle.entries()) {
      const q = triangle[(i + 1) % 3];
      const key = [edgePointKey(p), edgePointKey(q)].sort().join('|');
      if (!exterior.delete(key)) exterior.set(key, [p, q]);
    }
  }
  const vergeCells = new Map([...groundCells].map(([key, faces]) => [key, faces.filter(([a, b, c]) =>
    Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) < 1e-9)]));
  const meetsVerge = ([a, b, c], x, y, z, axis) => {
    const along = (axis === 0 ? x : z) - a[axis], rise = y - a[1];
    const db = b[axis] - a[axis], dc = c[axis] - a[axis], hb = b[1] - a[1], hc = c[1] - a[1];
    const det = db * hc - dc * hb;
    if (Math.abs(det) < 1e-9) return false;
    const u = (along * hc - dc * rise) / det, v = (db * rise - along * hb) / det;
    const across = 2 - axis;
    return u >= -1e-5 && v >= -1e-5 && u + v <= 1 + 1e-5 &&
      Math.abs(a[across] + u * (b[across] - a[across]) + v * (c[across] - a[across]) - (axis === 0 ? z : x)) < 1e-5;
  };
  let seamSamples = 0;
  for (const [p, q] of exterior.values()) {
    const dx = q[0] - p[0], dz = q[2] - p[2], length = Math.hypot(dx, dz);
    if (length < .02) continue;
    const nx = -.002 * dz / length, nz = .002 * dx / length, axis = Math.abs(dx) > Math.abs(dz) ? 0 : 2;
    for (const t of length > .5 ? [.2, .5, .8] : [.5]) {
      const x = p[0] + dx * t, z = p[2] + dz * t, y = p[1] + (q[1] - p[1]) * t;
      if (query.surfaceKindAt(x + nx, z + nz) !== 'grass' || query.surfaceKindAt(x - nx, z - nz) === 'grass' ||
          query.waterHazardAt(x + nx, z + nz) || pointInPoly2D(x, z, park2CanalPoly)) continue;
      const ground = query.terrainMeshHeight(x + nx, z + nz);
      if (ground === null || Math.abs(ground - y) < .024) continue;
      const middle = ground * .53 + y * .47;
      assert.ok(vergeCells.get(streetCell(x, z))?.some(face => meetsVerge(face, x, middle, z, axis)),
        `Open road-to-grass seam at ${x.toFixed(3)}, ${z.toFixed(3)}`);
      seamSamples++;
    }
  }
  assert.ok(seamSamples > 15000, 'Probe the full dry verge network, including the east slope and the bridge bank');
  console.log(`${seamSamples} road-to-grass seam samples meet the rendered deck and terrain.`);
}

// 14. Gravel is a rideable road and the visible material and physics agree at both ends.
{
  const { from, to } = shunde2Road.mountainGravel;
  for (const [ref, kind] of [[from - 1, 'paved'], [from + 1, 'gravel'], [to - 1, 'gravel'], [to + 1, 'paved']]) {
    const { p, side } = courseFrame(park2Path, park2RoadDistance(ref));
    for (const offset of [-2.5, 0, 2.5]) {
      const x = p[0] + side[0] * offset, z = p[2] + side[2] * offset;
      assert.equal(query.surfaceKindAt(x, z), kind, `Wrong surface at ${ref} m, offset ${offset}`);
      assert.equal(query.surfaceAt(x, z, true), kind === 'paved');
      assert.equal(query.safeToRide(x, z, true), true);
    }
  }
  const [x, , z] = along(park2WestWalk, park2WestWalk.length / 2);
  assert.equal(query.surfaceKindAt(x, z), 'gravel');
  assert.equal(query.safeToRide(x, z, true), true);
  const frame = courseFrame(park2Path, park2RoadDistance((from + to) / 2));
  for (const vehicle of ['bike', 'ebike', 'chair', 'trail']) {
    const rider = makeCyclist(shunde2Courses[1], stockBike, vehicle, null, query);
    rider.position = query.onCampusGround(frame.p);
    rider.heading = Math.atan2(frame.f[2], frame.f[0]);
    const input = { gas: true, brake: false, left: false, right: false, sprint: false };
    for (let i = 0; i < 30; i++) moveCyclist(rider, input, 1 / 120, true, null, null, [], query);
    assert.equal(rider.surfaceKind, 'gravel', `${vehicle} must take the gravel branch of riding physics`);
    assert.ok(rider.speed > 0 && rider.hazard === null);
  }
  for (const event of shunde2Courses) {
    for (let d = 0; d <= event.length; d += .9) {
      const [px, , pz] = along(event.path, d);
      assert.notEqual(query.surfaceKindAt(px, pz), 'grass', `${event.id} has a road gap at ${d} m`);
    }
  }
}

// 15. The bronze sculpture stands offshore, outside every road and recovery lane.
{
  const { x, z, size } = shunde2LakeSculpture;
  const radius = size * 5.9;
  for (const [u, v] of [[0, 0], [radius, 0], [-radius, 0], [0, radius], [0, -radius]]) {
    assert.equal(query.waterHazardAt(x + u, z + v), true);
    assert.equal(park2Paved(x + u, z + v), false);
  }
  const heights = [];
  for (let i = 0; i < masonry.vertices.length; i += 11) {
    const [px, y, pz] = masonry.vertices.slice(i, i + 3);
    if (Math.hypot(px - x, pz - z) < radius) heights.push(y);
  }
  assert.ok(heights.some(y => y < 0) && heights.some(y => y > 20), 'Lake sculpture must rise at least 20 m above its submerged base');
}

// A world query must lose its old terrain when travelling to the other Shunde map.
{
  const [x, z] = park2Qingyun;
  const otherMap = createWorldQuery('shunde');
  const probes = [[x, z], [399.1, 64], [394.5, 58.3], [400, 40]];
  const ground = probes.map(([px, pz]) => query.terrainMeshHeight(px, pz));
  const meshSizes = [road, terrain].map(mesh => [mesh.vertices.length, mesh.indices.length]);
  assert.deepEqual([road, terrain].map(geometryDigest), preparedDigests, 'ordinary Float64/Uint32 geometry is byte-identical');
  assert.ok(ground[0] > 0);
  assert.ok(ground.every(height => height !== null));
  assert.equal(otherMap.terrainMeshHeight(x, z), null);
  setActiveCampus('shunde');
  buildRidingScene('shunde');
  assert.equal(query.terrainMeshHeight(x, z), null);
  assert.equal(otherMap.terrainMeshHeight(0, 0), -.18);
  setActiveCampus('shunde2');
  buildRidingScene('shunde2');
  for (const [i, shape] of [road, terrain].entries()) assert.equal(readShapeGeometry(shape), preparedLayers[i]);
  assert.deepEqual(preparedLayers.map(geometryDigest), preparedDigests, 're-entry retains immutable road and terrain bytes');
  assert.deepEqual([road, terrain].map(mesh => [mesh.vertices.length, mesh.indices.length]), meshSizes);
  assert.deepEqual(probes.map(([px, pz]) => query.terrainMeshHeight(px, pz)), ground);
  assert.equal(otherMap.terrainMeshHeight(0, 0), null);
}

// T04: Worker timeout, cancellation, superseded response ignoring, and Blob URL cleanup.
{
  assert.ok(SURFACE_WORKER_TIMEOUT_MS >= 1000);
  const instances = [];
  const revoked = [];
  let urlSeq = 0;
  setSurfaceWorkerSource(() => new Blob(['/* qa worker stub */'], { type: 'text/javascript' }));

  class FakeWorker {
    constructor(url) {
      this.url = url;
      this.terminated = false;
      this.onmessage = null;
      this.onerror = null;
      this.onmessageerror = null;
      instances.push(this);
    }
    postMessage(msg) { this.lastMessage = msg; }
    terminate() { this.terminated = true; }
  }
  const deps = {
    WorkerCtor: FakeWorker,
    createUrl: () => `blob:qa-worker-${++urlSeq}`,
    revokeUrl: url => revoked.push(url),
  };

  // 1. Hung worker rejects on timeout, terminates worker, revokes URL once, and ignores late message.
  await assert.rejects(
    requestSurfaceMeshes({ ...deps, timeoutMs: 25 }),
    /timed out/,
  );
  assert.equal(instances[0].terminated, true);
  assert.deepEqual(revoked, ['blob:qa-worker-1']);

  // 2. AbortSignal cancels worker cleanly and revokes Blob URL once.
  const ac = new AbortController();
  const aborted = requestSurfaceMeshes({ ...deps, timeoutMs: 5000, signal: ac.signal });
  ac.abort();
  await assert.rejects(aborted, /cancelled/);
  assert.equal(instances[1].terminated, true);
  assert.deepEqual(revoked, ['blob:qa-worker-1', 'blob:qa-worker-2']);

  // 3. Stale requestId ignored when a newer request succeeds.
  let holdFirst;
  class OrderedWorker extends FakeWorker {
    postMessage(msg) {
      super.postMessage(msg);
      if (instances.length === 3) {
        holdFirst = () => this.onmessage?.({ data: [{ vertices: new Float64Array(11), indices: new Uint32Array(3) }, { vertices: new Float64Array(11), indices: new Uint32Array(3) }] });
      } else if (instances.length === 4) {
        queueMicrotask(() => this.onmessage?.({
          data: [
            { vertices: new Float64Array(22), indices: new Uint32Array(3) },
            { vertices: new Float64Array(22), indices: new Uint32Array(3) },
          ],
        }));
      }
    }
  }
  const reqOld = requestSurfaceMeshes({ ...deps, WorkerCtor: OrderedWorker, timeoutMs: 5000 });
  const reqNew = requestSurfaceMeshes({ ...deps, WorkerCtor: OrderedWorker, timeoutMs: 5000 });
  holdFirst?.();
  await assert.rejects(reqOld, /Superseded/);
  const freshMeshes = await reqNew;
  assert.equal(freshMeshes[0].vertices.length, 22);
  assert.equal(instances[2].terminated, true);
  assert.equal(instances[3].terminated, true);
  assert.equal(revoked.length, 4);
  setSurfaceWorkerSource(undefined);
}

console.log('verify-shunde2 passed: 4 routes, perimeter loops, neighborhood footprints, shared terrain, grounded rocks, switchback crossings, slope exploration, road/ground junctions, gravel, water, rail impacts, cliff recovery, sculpture, gameplay modes, scoped records and fixed route codes.');
