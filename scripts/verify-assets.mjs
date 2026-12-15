import { groundCoverPixels } from '../src/render/ground-cover.js';
import { groundCover } from '../src/data/map-assets.js';
import { stoneParapetStyle } from '../src/data/map-authoring.js';
import { createSignRasterizer, signSource } from '../src/core/sign-source.js';
import { touchSignWidth } from '../src/data/display-resolution.js';
import { SceneShape } from '../src/core/shape.js';
import { cross, dot, subtract } from '../src/core/math.js';
import { compactStaticVertices, staticStride, enableStaticAttributes } from '../src/render/static-vertices.js';
import { verifyLakeArchitecture } from './lib/verify-lake-architecture.mjs';
import { emitFrontageCourse } from '../src/world/assets/index.js';
import { frontageMaterial } from '../src/data/map-assets.js';
import { createLabelTextures, releaseStaging, uploadStaticInstances } from '../src/render/mesh-resources.js';
import assert from 'node:assert/strict';
import { createTerrainField } from '../src/render/terrain-field.js';
import { sculptFoliageShape } from '../src/render/foliage-sculpt.js';
import { createPropSelector } from '../src/render/roadside-props.js';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as game from '../src/test-exports.js';
import { emitBarrier } from '../src/world/assets/barriers.js';
import { commuteRules } from '../src/data/commute.js';
import { emitCampusCommuter, emitLondonTrafficVehicle } from '../src/world/assets/traffic-vehicles.js';
import { emitRailFence } from '../src/world/assets/rail-fence.js';
import {
  emitCityTrafficVehicle,
  emitCourtyardBench,
  emitGatePalm,
  emitIronGateRail,
  emitLeapingCarp,
  emitLowHedgeBorder,
  emitLowTree,
  emitMountainTree,
  emitParkBackdropBuilding,
  emitParkBench,
  emitParkShuttleVehicle,
  emitPlanter,
  emitSlopedCourtRail,
  emitStoneRail,
  emitTrailPost,
  emitRockCascade,
  emitMasonryArch,
  emitStoneParapet,
  emitColonialHouse,
  emitTreeGrove,
  emitCliffOutcrop,
  emitCoastalPalm,
  emitTrailArch,
  emitRoadChevron,
  emitValveTower,
  emitBrickChimney,
  emitTimberJetty,
  emitMountainPine,
} from '../src/world/assets/index.js';

verifyLakeArchitecture();
{
  const sections=[{x:2,y:5,z:0,half:4},{x:4,y:5,z:4,half:3},{x:3,y:0,z:10,half:2}];
  const draw=()=>{
    const sinks={scenery:new game.Shape(),water:new game.Shape()};
    emitRockCascade({sections},sinks);
    return sinks;
  };
  const a=draw(),b=draw();
  assert.deepEqual(a,b);
  assert.equal(a.water.indices.length,(sections.length-1)*8*3);
  assert.ok(a.scenery.indices.length>0);
  for(const mesh of Object.values(a)) {
    assert.ok(mesh.vertices.every(Number.isFinite));
    assert.ok(mesh.indices.every(n=>n>=0 && n<mesh.vertices.length/11));
  }
  for(const [i,row] of sections.entries()) {
    const from=(i===0?0:i*10-5)*11;
    assert.equal(a.water.vertices[from],row.x-row.half);
    assert.equal(a.water.vertices[from+44],row.x+row.half);
    assert.equal(a.water.vertices[from+2],row.z);
  }
}

// Cross staging growth boundaries, edit a previously emitted vertex and
// append again. Preserve the same indices and binary64 values as Shape.
{
  const staged = new SceneShape(), reference = new game.Shape();
  for (const mesh of [staged, reference]) {
    for (let i = 0; i < 175; i++) {
      mesh.ellipsoid([i/7, 1, i/11], [.51, .92, .7], '#89a578', 9, 7);
      if (i === 2) mesh.vertices[1] += .1234567890123;
    }
    mesh.box([5, 2, 1], [1, 2, 3], '#998876', .78);
  }
  assert.deepEqual(staged.vertices, Float64Array.from(reference.vertices));
  assert.deepEqual(staged.indices, reference.indices);
  staged.clearGeometry();
  assert.equal(staged.vertices.buffer.byteLength, 0);
  assert.equal(staged.indices.length, 0);
  assert.equal(staged.vertex([1,2,3], [0,1,0], [1,1,1]), 0);
  assert.equal(staged.vertices.length, 11);
}

// Retained views only belong to the current scene. Older engines still clear
// geometry through the regular lifecycle when transfer is unavailable.
{
  const stage = new SceneShape();
  const prefix = stage.resizeVertices(2, 8);
  prefix[0] = 42;
  stage.resizeVertices(1);
  assert.equal(stage.vertex([1,2,3], [0,1,0], [1,1,1]), 1);
  assert.equal(stage.vertices[0], 42);
  assert.equal(stage.vertices.buffer, prefix.buffer);
  releaseStaging(stage.vertices);
  if (ArrayBuffer.prototype.transfer) assert.equal(prefix.byteLength, 0);
  stage.clearGeometry();
  assert.equal(stage.vertex([1,2,3], [0,1,0], [1,1,1]), 0);
  const legacy = { buffer: {byteLength: 1024} };
  releaseStaging(legacy);
  assert.equal(legacy.buffer.byteLength, 1024);
}

// A scene may narrow into its own backing store. Put that owner in the
// middle and check both neighbours, winding and bounds against a read-only pack.
{
  const layers = [new SceneShape(), new SceneShape(), new SceneShape()];
  for (const [i, layer] of layers.entries()) {
    layer.resizeVertices(0, i === 1 ? 1024 : 3);
    layer.triangle([i*40,1,0],[i*40,0,1],[i*40+1,0,0], '#94b133');
  }
  const storage = layers[1].vertices.buffer, uploads = [];
  const gpu = {Mesh:class { constructor(shape) { uploads.push(shape); } }};
  const expected = game.meshCells(gpu, layers);
  const actual = game.meshCells(gpu, layers, 0, 32, null, true);
  assert.equal(uploads[1].vertices.buffer, storage);
  assert.deepEqual(uploads[1], uploads[0]);
  assert.deepEqual(actual.map(m=>m.bounds), expected.map(m=>m.bounds));
  assert.ok(layers.every(layer => layer.vertices.length === 0));
}

// Cross-lane edges must not paint a dirt stripe through the centre of the road.
{
  const road = new game.Shape();
  road.triangle([4.5,0,3.5],[4.5,0,15.5],[16.5,0,15.5],'#aaa',[0,1,0],[[1,4],[1,16],[-1,16]]);
  const domain = { x:0, z:0, shoulders:true };
  const sites = [{ x:25.5, z:10.5, r:3 }];
  const pixels = groundCoverPixels(domain, sites, road);
  const read = (x,z) => pixels[x+z*groundCover.size];
  assert.equal(read(4,8), 255);
  assert.ok(read(5,8) > read(6,8));
  assert.equal(read(10,15), 128);
  assert.equal(read(25,10), 0);
  assert.ok(read(26,10) < read(27,10));
  assert.equal(groundCoverPixels({...domain,shoulders:false},sites,road)[4+8*groundCover.size],128);
  assert.deepEqual(pixels, groundCoverPixels(domain,sites,road));
}

// The shader consumes the same world coordinates and UVs, even for long road chains
// and negative frontage codes. Test aliasing on a nonzero typed array offset.
{
  const source = new Float32Array(11 * 101 + 2).subarray(1, -1);
  const random = game.randomSource(555);
  for (let i = 0; i < source.length; i += 11) {
    source.set([i, -i, random(), ...game.normalize([random()-.5, random()-.5, random()-.5]),
      random(), random(), random(), i * 17.13, -i * 18.549], i);
  }
  const extended = source.slice();
  extended[extended.length - 3] = 1.01;
  const original = extended.slice();
  assert.equal(compactStaticVertices(extended), null);
  assert.deepEqual(extended, original);
  const before = source.slice(), bytes = compactStaticVertices(source);
  assert.equal(bytes.buffer, source.buffer);
  assert.equal(bytes.byteLength, 101 * staticStride);
  const signed = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0, j = 0; i < before.length; i += 11, j += staticStride) {
    for (let a = 0; a < 3; a++) {
      assert.equal(source[j/4+a], before[i+a]);
      assert.ok(Math.abs(signed[j+12+a]/127 - before[i+3+a]) <= .5/127 + 1e-7);
      assert.ok(Math.abs(bytes[j+16+a]/255 - before[i+6+a]) <= .5/255 + 1e-7);
    }
    assert.equal(source[j/4+5], before[i+9]);
    assert.equal(source[j/4+6], before[i+10]);
  }
  const pointers = [];
  enableStaticAttributes({ FLOAT: 1, BYTE: 2, UNSIGNED_BYTE: 3, enableVertexAttribArray() {},
    vertexAttribPointer(...args) { pointers.push(args); } });
  assert.deepEqual(pointers, [[0,3,1,false,28,0],[1,4,2,true,28,12],[2,4,3,true,28,16],[3,2,1,false,28,20]]);
}

// The fifth building in the north-bank row is oblique. Its packed normal
// crosses a projection bin within a single pane grid, unlike the authored one.
{
  const scenery = new game.Shape(), yaw = .05;
  emitParkBackdropBuilding({ x:-51 + 97 * Math.cos(yaw), z:-157 + 97 * Math.sin(yaw),
    width:17, depth:14, height:25, yaw, color:'#c2b29b' }, { scenery });
  const source = Float32Array.from(scenery.vertices);
  const bytes = compactStaticVertices(source.slice());
  const signed = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const project = (index, packed) => {
    const i = index * 11, n = index * staticStride + 12;
    const nx = packed ? signed[n] / 127 : source[i+3];
    const nz = packed ? signed[n+2] / 127 : source[i+5];
    return Math.floor((source[i] * nx + source[i+2] * nz) * .73 + .379) & 255;
  };
  let split = 0;
  for (let i = 0; i < scenery.indices.length; i += 3) {
    const face = scenery.indices.slice(i, i + 3);
    if (source[face[0] * 11 + 10] > -frontageMaterial.origin) continue;
    const expected = project(face[0], false);
    if (face.some(v => project(v, true) !== project(face[0], true))) split++;
    for (const v of face) {
      assert.equal(project(v, false), expected, 'The authored wall lies in one lighting bin');
      assert.equal(bytes[v * staticStride + 19], expected, 'All corners retain the pre-quantization window seed');
    }
  }
  assert.ok(split > 0, 'The fixture must reproduce the split caused by projecting packed normals');
}

const fence = game.gordonNorthFence;
const fakeGpu = { Mesh: class { } };

// A cache miss moves the texture on the same world lattice. Unsupported targets
// and shader failures leave the analytic terrain path available.
{
  const origins = [], released = [];
  const gl = new Proxy({
    FRAMEBUFFER_COMPLETE: 1,
    createTexture: () => ({}), createFramebuffer: () => ({}),
    checkFramebufferStatus: () => 1,
    deleteFramebuffer: handle => released.push(handle),
    deleteTexture: handle => released.push(handle),
    uniform2f: (_, x, z) => origins.push([x, z]),
  }, { get: (target, key) => target[key] ?? (() => {}) });
  const program = () => ({ p: {}, u: {} });
  const field = createTerrainField(gl, program, {});
  field.update([-.25, 0, 1.25]);
  field.update([1, 0, 2]);
  field.update([1000.6, 0, -2000.2]);
  assert.equal(origins.length, 2);
  assert.ok(origins.flat().every(x => Number.isInteger(x * 2)));
  assert.equal(createTerrainField(gl, () => { throw Error('compile'); }, {}), null);
  gl.checkFramebufferStatus = () => 0;
  assert.equal(createTerrainField(gl, program, {}), null);
  gl.createTexture = () => null;
  assert.equal(createTerrainField(gl, program, {}), null);
  assert.equal(released.filter(Boolean).length, 5);
}
const [x, z] = fence.from;
const [xx, zz] = fence.to;
const length = Math.hypot(xx - x, zz - z);
const point = (t, offset) => [
  game.mix(x, xx, t) - (zz - z) / length * offset,
  game.mix(z, zz, t) + (xx - x) / length * offset,
];
const [cx, cz] = point(.5, 0);
const { matrix: view } = game.viewAt([cx, 5, cz - 14], [cx, .7, cz]);
const planes = game.frustumPlanes(game.multiply(game.perspective(Math.PI / 3, 16 / 9, .1, 180), view));

function digest(shape) {
  return createHash('sha256')
    .update(Buffer.from(Float64Array.from(shape.vertices).buffer))
    .update(Buffer.from(Uint32Array.from(shape.indices).buffer)).digest('hex');
}

// Keep the preallocation boundary between retained rings, indexed triangles and new crowns.
{
  const source = new game.Shape();
  source.lodEllipsoids = [];
  source.triangle([0, 0, 0], [1, 0, 0], [0, 0, 1], '#777777');
  source.ellipsoid([10, 3, 2], [1.6, 1.6, 1.6], '#4a9059', 6, 3);
  source.ellipsoid([20, 2, 1], [2, 1.3, 1], '#4b8a43', 8, 5);
  const sculpted = sculptFoliageShape(source);
  assert.deepEqual(sculpted.lodEllipsoids, [
    { start: 0, lon: 8, lat: 5 }, { start: 57, lon: 7, lat: 4 }, { start: 97, lon: 6, lat: 3 },
  ]);
  assert.equal(digest(sculpted), 'e2ac3a5b1fbb99106c4235ce9dc2055e5fc2b24713a07dedc9ff818650d2bd90');
  const exclusive = new SceneShape();
  exclusive.vertices = source.vertices;
  exclusive.indices = source.indices.slice();
  exclusive.lodEllipsoids = source.lodEllipsoids.slice();
  assert.equal(sculptFoliageShape(exclusive, true), exclusive);
  assert.deepEqual(exclusive.vertices, sculpted.vertices);
  assert.deepEqual(exclusive.indices, sculpted.indices);
  assert.deepEqual(exclusive.lodEllipsoids, sculpted.lodEllipsoids);
}

// Front and back signs share a texture. Reusing a canvas after the last mesh is
// released must upload a fresh texture, including after a map round trip.
{
  const canvas = {}, removed = [];
  const labels = createLabelTextures(() => ({}), texture => removed.push(texture));
  const front = labels.acquire(canvas), back = labels.acquire(canvas);
  assert.equal(front, back);
  const original = front.texture;
  labels.release(front);
  assert.deepEqual(removed, []);
  labels.release(back);
  assert.deepEqual(removed, [original]);
  const next = labels.acquire(canvas);
  assert.notEqual(next.texture, original);
  labels.release(next);
  assert.equal(removed.length, 2);
}

// Raster reuse must never merge different sign identities or leak a failed paint.
{
  const calls = [];
  const ctx = { save() { calls.push('save'); }, restore() { calls.push('restore'); },
    scale(x, y) { calls.push([x,y]); }, clearRect() {}, beginPath() {} };
  let canvases = 0;
  const raster = createSignRasterizer(touchSignWidth, () => {
    canvases++;
    return { getContext: () => ctx };
  });
  const labels = createLabelTextures(source => {
    const pixels = raster(source);
    return { width: pixels.width, height: pixels.height };
  }, () => {});
  const label = text => signSource(1050, 205, (context, w, h) => {
    assert.equal(context, ctx);
    calls.push([text,w,h]);
  });
  const a = label('A'), b = label('B');
  const front = labels.acquire(a), back = labels.acquire(a), next = labels.acquire(b);
  assert.equal(front, back);
  assert.notEqual(front.texture, next.texture);
  assert.deepEqual(next.texture, { width: 512, height: 100 });
  assert.deepEqual(calls, ['save',[512/1050,100/205],['A',1050,205],'restore',
    'save',[512/1050,100/205],['B',1050,205],'restore']);
  assert.throws(() => raster(signSource(80, 20, () => { throw Error('paint'); })), /paint/);
  assert.equal(calls.at(-1), 'restore');
  const image = { width: 144, height: 96 };
  assert.equal(raster(image), image);
  assert.equal(canvases, 1);
  for (const owner of [front, back, next]) labels.release(owner);
}

// Nonadjacent cells share a prototype. Each VAO retains its instance offsets
// and the disposal path releases both shared buffers and per-cell views.
{
  const a = { id: 'a' }, b = { id: 'b' }, layouts = [], elements = [], freed = [], buffer = { id: 'instances' };
  let vao, upload, nextView = 0;
  const gl = {
    ARRAY_BUFFER: 1, ELEMENT_ARRAY_BUFFER: 2,
    createBuffer: () => buffer,
    createVertexArray: () => ({ view: nextView++ }),
    bindVertexArray: value => { vao = value; },
    bindBuffer: (target, value) => { if (target === gl.ELEMENT_ARRAY_BUFFER) elements.push([vao, value]); },
    enableVertexAttribArray() {}, vertexAttribDivisor() {},
    vertexAttribPointer: (attribute, size, type, normalized, stride, offset) => {
      if (attribute === 4 || attribute === 5) layouts.push([vao, attribute, stride, offset]);
    },
    bufferData: (_target, data) => { assert.equal(upload, undefined); upload = data; },
    deleteVertexArray: view => freed.push(view),
    deleteBuffer: object => freed.push(object),
  };
  const entries = [[a, 8], [b, 16], [a, 8]].map(([shape, length], index) =>
    ({ shape, instances: Array(length).fill(index + .125) }));
  const created = [];
  const resources = uploadStaticInstances(gl, entries, shape => {
    created.push(shape);
    return { index: shape.id, count: shape === a ? 6 : 3, offset: 0, dispose: () => freed.push(shape) };
  });
  const views = resources.meshes.map(mesh => mesh.vao);
  assert.deepEqual(created, [a, b]);
  assert.deepEqual([...upload], entries.flatMap(entry => entry.instances));
  assert.deepEqual(resources.meshes.map(mesh => mesh.count), [6, 3, 6]);
  const offsets = [0, 32, 96];
  assert.deepEqual(elements, views.map((view, i) => [view, entries[i].shape.id]));
  assert.deepEqual(layouts, views.flatMap((view, i) =>
    [[view, 4, 32, offsets[i]], [view, 5, 32, offsets[i] + 16]]));
  resources.dispose();
  resources.dispose();
  assert.deepEqual(freed, [...views, buffer, a, b]);
  freed.length = 0;
  upload = undefined;
  assert.throws(() => uploadStaticInstances({ ...gl, createVertexArray: () => null }, entries,
    shape => ({ dispose: () => freed.push(shape) })), /allocate the instance vertex array/);
  assert.deepEqual(freed, [buffer, a]);
}

// Preserve the original density prefix, include hidden near-shadow casters
// and restore the correct instance bytes after repeated changes of view.
{
  const instances = Float32Array.from([-8, 2, 4, 6, 22].flatMap(x=>[x,0,0,1,0,0,1,0]));
  const before = instances.slice(), writes = [];
  const batch = {instances, count:5, castsShadow:true, extent:{radius:1, bottom:0, top:1}};
  const select = createPropSelector((_mesh, data, count) => writes.push([...data.slice(0,8*count)].filter((_,i)=>i%8===0)));
  const front = [[1,0,0,0]], back = [[-1,0,0,0]], eye = [0,0,0];
  assert.equal(select(batch,1,front,null,eye,10),3);
  assert.deepEqual(writes.at(-1), [2,4,6]);
  assert.equal(select(batch,.5,front,null,eye,10),2);
  assert.equal(writes.length,1, 'A shorter matching prefix does not require a new upload');
  assert.equal(select(batch,1,front,back,eye,10),4);
  assert.deepEqual(writes.at(-1),[-8,2,4,6]);
  assert.equal(select(batch,1,front,null,eye,21.01),4);
  assert.deepEqual(writes.at(-1),[2,4,6,22]);
  assert.equal(select(batch,1,front,null,eye,0),0);
  assert.deepEqual(instances,before);
}

const railShape = new game.Shape();
const footprints = [];
game.withRandom(() => { throw new Error('Rail consumed the map random stream'); }, () => {
  emitRailFence(fence, { scenery: railShape, footprint: (...args) => footprints.push(game.campusFootprint(...args)) });
});
assert.equal(footprints.length, 2);
assert.equal(railShape.indices.length / 3, 512);

// Distance-only terrain LOD retains all sixteen boundary vertices of a four-by-four patch.
{
  const patch = new game.Shape(), model = game.IDENTITY;
  for (let z=0; z<4; z++) for (let x=0; x<4; x++) {
    patch.quad([x,0,z],[x,0,z+1],[x+1,0,z+1],[x+1,0,z],'#666666');
  }
  const gpu = { Mesh: class { constructor(shape) { this.indices = shape.indices; } } };
  const cells = game.meshCells(gpu,[patch],1,32,{model,terrainStep:1}).map(mesh=>[mesh,model]);
  const near = game.visibleStatic(cells,[],[0,2,0])[0][0];
  const far = game.visibleStatic(cells,[],[200,2,200])[0][0];
  assert.equal(near.count,96); assert.equal(far.count,48);
  assert.deepEqual([...near.owner.indices.slice(0,near.count)],patch.indices);
  const rim=new Set();
  for (const vertex of far.owner.indices.slice(far.offset/4,far.offset/4+far.count)) {
    const x=patch.vertices[vertex*11], z=patch.vertices[vertex*11+2];
    if (x===0 || z===0 || x===4 || z===4) rim.add(x+','+z);
  }
  assert.equal(rim.size,16);
  const crown = new game.Shape();
  crown.lodEllipsoids = [];
  crown.ellipsoid([16,3,16],[3,3,3],'#688755',12,8);
  const [cell]=game.meshCells(gpu,[crown],0,32,{model});
  assert.ok(cell.distantEntry[0].count < cell.count);
  assert.ok([...cell.owner.indices].every(index=>index<crown.vertices.length/11));
  // Unchanged cells on either side of a simplified crown retain both contiguous
  // far offsets and their fine triangles, even with deferred copying.
  for (const x of [-16, 64]) crown.triangle([x,0,0], [x+1,0,0], [x,0,1], '#445566');
  const mixed = game.meshCells(gpu, [crown], 0, 32, { model });
  assert.equal(mixed.length, 3);
  let nextByte = mixed.reduce((sum, mesh) => sum + mesh.count * 4, 0);
  for (const mesh of mixed) {
    const far = mesh.distantEntry[0], indices = mesh.owner.indices;
    assert.equal(far.offset, nextByte);
    nextByte += far.count * 4;
    if (mesh.count === 3) assert.deepEqual(indices.subarray(far.offset/4, nextByte/4),
      indices.subarray(mesh.offset/4, mesh.offset/4 + mesh.count));
  }
  assert.equal(nextByte, mixed[0].owner.indices.byteLength);
}

// The sculpture is a self-contained prop with a deterministic transform.
{
  const standard = new game.Shape(), repeat = new game.Shape(), turned = new game.Shape();
  const origin = { x: 0, y: 0, z: 0 };
  game.withRandom(() => { throw Error('Lake sculpture consumed the map random stream'); }, () => {
    emitLeapingCarp(origin, { masonry: standard });
    emitLeapingCarp(origin, { masonry: repeat });
    emitLeapingCarp({ x: 20, y: 3, z: 14, yaw: Math.PI / 2, size: 2 }, { masonry: turned });
  });
  assert.equal(digest(standard), digest(repeat));
  // Pre-extraction v5.0.3 mesh, including colours, winding and per-face normals.
  assert.equal(digest(standard),'72cbbecf8fca1aa27f456d9bee93d7c94dff010176f6d72180005ad62eddd84c');
  const scaled=new game.Shape();
  emitLeapingCarp({x:17,y:1,z:-29,yaw:.371,size:1.3},{masonry:scaled});
  assert.equal(digest(scaled),'dca7cd4f14561fdad745d0f19bdcae95b3f854ac702689692b7b0325b549caba');
  assert.deepEqual(standard.indices, turned.indices);
  assert.ok(standard.indices.length / 3 > 450 && standard.indices.length / 3 < 1200);
  assert.ok(standard.vertices.every(Number.isFinite) && turned.vertices.every(Number.isFinite));
  for (let i = 0; i < standard.vertices.length; i += 11) {
    const [x, y, z] = standard.vertices.slice(i, i + 3);
    const [a, b, c] = turned.vertices.slice(i, i + 3);
    assert.ok(Math.hypot(a - (20 - 2 * z), b - (3 + 2 * y), c - (14 + 2 * x)) < 1e-7);
  }
}

function snapshot(legacyUclFence) {
  game.setActiveCampus('ucl');
  game.buildRidingScene('ucl', { legacyUclFence });
  const query = game.createWorldQuery('ucl');
  const probes = [0, .25, .5, .75, 1].map(station => {
    const passage = Array.from({ length: 41 }, (_, i) => {
      const p = point(station, (i - 20) / 20);
      const candidates = game.worldState.ridingObstacles.fixtures.get(game.streetCell(...p));
      return {
        safe: query.safeToRide(...p, true),
        fixture: game.uclFixtures.indexOf(candidates?.find(lot => game.closeToBlock(...p, lot, .28))),
      };
    });
    return { firstHit: passage.findIndex(p => !p.safe), passage };
  });
  const drawCells = game.meshCells(fakeGpu, [game.masonry, game.scenery, game.urban, game.foliage]);
  const draw = game.visibleStatic(drawCells.map(mesh => [mesh]), planes);
  assert.ok(draw.length > 0 && draw.length < drawCells.length, 'the fixed camera must exercise frustum culling');
  const railLots = game.uclFixtures.filter(lot => lot.height === 1.13 && lot.depth === .12 &&
    footprints.some(f => f.x === lot.x && f.z === lot.z));
  assert.deepEqual(railLots, footprints);
  assert.equal(probes[2].firstHit, -1, 'the center gap must be traversable');
  for (const [probe, lot] of [[probes[1], railLots[0]], [probes[3], railLots[1]]]) {
    assert.ok(probe.firstHit > 0);
    assert.equal(probe.passage[probe.firstHit].fixture, game.uclFixtures.indexOf(lot));
    assert.equal(probe.passage.at(-1).safe, true);
  }
  return {
    geometry: game.worldShapes.map(digest),
    triangles: game.worldShapes.map(shape => shape.indices.length / 3),
    cells: drawCells.length,
    submissions: draw.length,
    fixtures: structuredClone(game.uclFixtures),
    trees: structuredClone(game.treeSites),
    probes,
  };
}

const modern = snapshot(false);
const rollback = snapshot(true);
assert.deepEqual(modern, rollback);
console.log(`UCL fence and rollback match byte-for-byte: ${railShape.indices.length / 3} fence triangles, ${modern.cells} solid cells, ${modern.submissions} visible submissions, both rail hits and open center gap.`);

for (const [kind, spec] of Object.entries(commuteRules.shapes)) {
  const models = [new game.Shape(), new game.Shape(), new game.Shape()];
  for (const [i,shape] of models.entries()) {
    emitCampusCommuter({kind,paint:spec.paint,detail:i!==0,phase:i===2?-1:1},{shape});
    assert.ok(shape.vertices.every(Number.isFinite) && shape.indices.length>0);
    assert.ok(shape.indices.length/3 <= (i===0 ? 120 : 1200),kind);
  }
  assert.ok(models[0].indices.length<models[1].indices.length,kind);
  if(spec.halfW<.5) assert.notDeepEqual(models[1].vertices,models[2].vertices);
}

const sampleBarrier = new game.Shape();
const sampleCab = new game.Shape(), sampleBus = new game.Shape();
const barrierFootprints = [];
game.withRandom(() => { throw Error('2.1 assets consumed the map random stream'); }, () => {
  emitBarrier({ x: 0, z: 0, width: 8, yaw: .5 }, { scenery: sampleBarrier, footprint: (...args) => barrierFootprints.push(args) });
  emitLondonTrafficVehicle({ kind: 'cab' }, { scenery: sampleCab });
  emitLondonTrafficVehicle({ kind: 'bus' }, { scenery: sampleBus });
});
assert.deepEqual(barrierFootprints[0].slice(0, 5), [0, 0, 8, .34, .5]);
for (const shape of [sampleBarrier, sampleCab, sampleBus]) {
  assert.ok(shape.indices.length > 0 && shape.indices.length / 3 <= 480);
  assert.ok(shape.vertices.every(Number.isFinite));
}

const propShapes = Array.from({ length: 12 }, () => new game.Shape());
const gateRailFootprints = [];
const gatePalmSolids = [];
game.withRandom(() => { throw new Error('Pure prop consumed the map random stream'); }, () => {
  emitLowTree({ x: 0, z: 0, size: 1, crown: '#5f8148' }, { scenery: propShapes[0], foliage: propShapes[0] });
  emitMountainTree({ x: 0, y: 1, z: 0, height: 4.5, roadside: true, withTrunk: true }, { scenery: propShapes[1], foliage: propShapes[1] });
  emitGatePalm({ point: (u, y, v) => [u, y, v], u: 0, v: 0, height: 3.4 }, { scenery: propShapes[2], foliage: propShapes[2], solid: (...args) => gatePalmSolids.push(args) });
  emitStoneRail({ from: [0, 0], to: [0, 6], height: 1.05, rail: '#c8bea7' }, { scenery: propShapes[3] });
  emitIronGateRail({ from: [0, 0], to: [4, 0], height: 1.68 }, { masonry: propShapes[4], footprint: (...args) => gateRailFootprints.push(args) });
  emitLowHedgeBorder({ x: 0, z: 0, length: 2.4, yaw: .25 }, { scenery: propShapes[5] });
  emitSlopedCourtRail({ point: (u, y, v) => [u, y, v], z: 0 }, { scenery: propShapes[6] });
  emitParkBench({ x: 0, z: 0, yaw: .4 }, { scenery: propShapes[7] });
  emitCourtyardBench({ x: 0, z: 0, yaw: -.4 }, { scenery: propShapes[8] });
  emitPlanter({ x: 0, z: 0, width: 4, depth: 3, paving: '#c8c0ad', planter: '#b6aa94' }, { pavement: propShapes[9], scenery: propShapes[9] });
  emitTrailPost({ x: 0, y: .5, z: 0, firm: true }, { masonry: propShapes[10] });
  emitCityTrafficVehicle({ paint: '#5d9f92', bus: false }, { shape: propShapes[11] });
  emitCityTrafficVehicle({ paint: '#5d9f92', bus: true }, { shape: propShapes[11] });
  emitParkShuttleVehicle({ paint: '#5c9a79' }, { shape: propShapes[11] });
});
const masonryArchShape = new game.Shape();
const stoneParapetShape = new game.Shape();
const archFootprints = [];
const parapetFootprints = [];
game.withRandom(() => { throw new Error('v7 masonry assets consumed the map random stream'); }, () => {
  emitMasonryArch({ x: 10, z: -4, width: 18, depth: 3.2, height: 8, bays: 3, yaw: .3 },
    { scenery: masonryArchShape, footprint: (...args) => archFootprints.push(args) });
  emitStoneParapet({ x: -6, z: 12, width: 14, depth: .7, height: 1.15, yaw: -.25 },
    { scenery: stoneParapetShape, footprint: (...args) => parapetFootprints.push(args) });
});
assert.deepEqual(archFootprints, [[10, -4, 18, 3.2, .3, 8]]);
assert.deepEqual(parapetFootprints, [[-6, 12, 14, .7, -.25, 1.15]]);
// Flush faces must meet along one edge, or their materials flicker as the camera moves.
for (const height of [.6, 1.05, 4.5]) {
  const blocks = [];
  emitStoneParapet({ x: 0, z: 0, width: 12.41, depth: .55, height }, {
    scenery: { box([, y], [, h], color) { blocks.push({ color, bottom: y - h / 2, top: y + h / 2 }); } },
  });
  const plinth = blocks.find(b => b.color === stoneParapetStyle.base);
  const piers = blocks.filter(b => b.color === stoneParapetStyle.pier);
  assert.ok(piers.length >= 2);
  for (const pier of piers) {
    assert.ok(Math.abs(pier.bottom - plinth.top) < 1e-8, 'parapet pier must sit on the plinth');
  }
  const wall = blocks.find(b => b.color === stoneParapetStyle.wall);
  const drip = blocks.find(b => b.color === stoneParapetStyle.drip);
  assert.ok(Math.abs(drip.bottom - wall.top) < 1e-8, 'parapet wall must end at the drip course');
}
for (const shape of [masonryArchShape, stoneParapetShape]) {
  assert.ok(shape.indices.length > 0);
  assert.ok(shape.vertices.every(Number.isFinite));
}
const mountainShapes = Array.from({ length: 6 }, () => new game.Shape());
const houseFootprints = [];
const groveFootprints = [];
const groveSites = [];
const outcropFootprints = [];
const palmFootprints = [];
const palmSites = [];
const archGateFootprints = [];
game.withRandom(() => { throw new Error('v7 mountain scenery asset consumed map random stream'); }, () => {
  emitColonialHouse({ x: 4, z: -8, width: 12, depth: 8, height: 6.5, style: 'brick', yaw: .2 },
    { scenery: mountainShapes[0], footprint: (...args) => houseFootprints.push(args) });
  emitTreeGrove({ x: -12, z: 6, radius: 7, height: 6.5, density: 5, yaw: .4 },
    { scenery: mountainShapes[1], foliage: mountainShapes[1], footprint: (...args) => groveFootprints.push(args), treeSite: (...args) => groveSites.push(args) });
  emitCliffOutcrop({ x: 18, z: 14, width: 10, depth: 7, height: 8, yaw: -.3 },
    { scenery: mountainShapes[2], footprint: (...args) => outcropFootprints.push(args) });
  emitCoastalPalm({ x: -4, z: 16, height: 6.4, yaw: .8 },
    { scenery: mountainShapes[3], foliage: mountainShapes[3], footprint: (...args) => palmFootprints.push(args), treeSite: (...args) => palmSites.push(args) });
  emitTrailArch({ x: 0, z: -18, width: 7.2, height: 4.6, yaw: 0 },
    { scenery: mountainShapes[4], footprint: (...args) => archGateFootprints.push(args) });
  emitRoadChevron({ x: 22, z: -4, count: 3, spacing: 2.4, yaw: .5 },
    { scenery: mountainShapes[5] });
});
const landmarkShapes = Array.from({ length: 4 }, () => new game.Shape());
const valveFootprints = [];
const chimneyFootprints = [];
const jettyFootprints = [];
const pineFootprints = [];
const pineSites = [];
game.withRandom(() => { throw new Error('v7 landmark scenery asset consumed map random stream'); }, () => {
  emitValveTower({ x: -10, z: 24, height: 8, radius: 2.1, yaw: .2 },
    { scenery: landmarkShapes[0], footprint: (...args) => valveFootprints.push(args) });
  emitBrickChimney({ x: 14, z: -12, height: 15, width: 2.2, yaw: .4 },
    { scenery: landmarkShapes[1], footprint: (...args) => chimneyFootprints.push(args) });
  emitTimberJetty({ x: -20, z: -16, length: 12, width: 3.2, yaw: .5 },
    { scenery: landmarkShapes[2], footprint: (...args) => jettyFootprints.push(args) });
  emitMountainPine({ x: 8, z: 10, height: 8.5, yaw: .3 },
    { scenery: landmarkShapes[3], foliage: landmarkShapes[3], footprint: (...args) => pineFootprints.push(args), treeSite: (...args) => pineSites.push(args) });
});
assert.equal(valveFootprints.length, 1);
assert.equal(chimneyFootprints.length, 1);
assert.equal(jettyFootprints.length, 1);
assert.equal(pineFootprints.length, 1);
assert.equal(pineSites.length, 1);
for (const shape of landmarkShapes) {
  assert.ok(shape.indices.length > 0);
  assert.ok(shape.vertices.every(Number.isFinite));
}
assert.deepEqual(houseFootprints, [[4, -8, 12, 8, .2, 6.5]]);
assert.equal(groveFootprints.length, 5);
assert.equal(groveSites.length, 5);
assert.deepEqual(outcropFootprints, [[18, 14, 9, 6.3, -.3, 8]]);
assert.equal(palmFootprints.length, 1);
assert.equal(palmSites.length, 1);
assert.equal(archGateFootprints.length, 2);
for (const shape of mountainShapes) {
  assert.ok(shape.indices.length > 0);
  assert.ok(shape.vertices.every(Number.isFinite));
}
// Imported v7 assets must keep their physical envelope while the lit surfaces change.
const hallSpec = { x: 162, z: 111, width: 16, depth: 9, height: 7.5, style: 'brick', yaw: .38 };
const hall = new game.Shape(), duplicateHall = new SceneShape(), villa = new game.Shape(), narrowArcade = new game.Shape();
emitColonialHouse(hallSpec, { scenery: hall });
emitColonialHouse(hallSpec, { scenery: duplicateHall });
assert.equal(digest(hall), digest(duplicateHall));
emitColonialHouse({ x: 0, z: 0, width: 7, depth: 5, height: 4, style: 'stone' }, { scenery: villa });
emitMasonryArch({ x: 0, z: 0, width: 4, depth: 1.4, height: 3, bays: 8 }, { scenery: narrowArcade });
assert.deepEqual(chimneyFootprints, [[14, -12, 2.2 * 1.15, 2.2 * 1.15, .4, 15]]);
for (const [name, shape, limit] of [
  ['Tai Tam engine hall', hall, 960], ['cottage', villa, 300], ['stack', landmarkShapes[1], 196],
  ['granite arcade', masonryArchShape, 380], ['narrow arcade', narrowArcade, 760],
  ['parapet', stoneParapetShape, 180], ['pine', landmarkShapes[3], 72], ['crag', mountainShapes[2], 45],
]) {
  const { vertices, indices } = shape;
  assert.ok(indices.length > 0 && indices.length <= limit * 3, name + ' triangle budget');
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = indices.slice(i, i + 3).map(index => vertices.slice(index * 11, index * 11 + 6));
    const face = cross(subtract(b, a), subtract(c, a));
    assert.ok(Math.hypot(...face) > 1e-8, name + ' collapsed face ' + i / 3);
    for (const v of [a, b, c]) assert.ok(dot(face, v.slice(3)) > 0, name + ' inverted normal ' + i / 3);
  }
}
// A reversed face and reversed normal agree with each other, but blacken a sunlit crown.
for (const shape of [landmarkShapes[3], mountainShapes[2]]) {
  const v = shape.vertices, ys = v.filter((_, i) => i % 11 === 1), peak = Math.max(...ys);
  for (let i = 0; i < v.length; i += 11) if (v[i + 1] === peak) assert.ok(v[i + 4] > 0);
}
const rim = new Set(), flue = landmarkShapes[1].vertices;
for (let i = 0; i < flue.length; i += 11) if (flue[i + 1] === 15) rim.add([flue[i], flue[i + 2]].join(','));
assert.equal(rim.size, 8, 'square chimney lip and open flue');
assert.equal(gatePalmSolids.length, 1);
assert.equal(gateRailFootprints.length, 1);
assert.deepEqual(gateRailFootprints[0].slice(0, 4), [2, 0, 4, .085]);
assert.equal(gateRailFootprints[0][5], 1.68);
for (const shape of propShapes) {
  assert.ok(shape.indices.length > 0);
  assert.ok(shape.vertices.every(Number.isFinite));
}

// 2.2.0 adds the reference-based map detail layer. UCL traffic is uploaded separately.
// Hash geometry in generation order,
// including material channels, and every tree position and radius.
const materialProbe = new game.Shape();
const face = { point:(u,y,v)=>[u,y,v], normal:[0,0,1] };
emitFrontageCourse({face,left:-3,right:3,base:4,top:13,bays:3,floors:3,
  family:frontageMaterial.stone,color:'#a07763'},{masonry:materialProbe});
assert.deepEqual(materialProbe.indices,[0,1,2,0,2,3]);
assert.deepEqual([materialProbe.vertices[9],materialProbe.vertices[10],materialProbe.vertices[31],materialProbe.vertices[32]],
  [frontageMaterial.familyStride,-frontageMaterial.origin,frontageMaterial.familyStride+3,-frontageMaterial.origin-3]);
const architecture = JSON.parse(readFileSync(new URL('./fixtures/campus-architecture-5.json', import.meta.url), 'utf8'));
for (const campus of ['shunde', 'szu', 'ucl', 'shunde2']) {
  game.setActiveCampus(campus);
  game.buildRidingScene(campus);
  const expected = architecture.landscapes[campus];
  let staticTriangles = 0;
  for (const [key, stats] of Object.entries(expected.shapes)) {
    const shape = game[key];
    assert.deepEqual({verts: shape.vertices.length/11, tris: shape.indices.length/3}, stats, campus+' '+key);
  }
  const hash = createHash('sha256');
  for (const shape of game.worldShapes) {
    if (shape !== game.terrain) staticTriangles += shape.indices.length / 3;
    hash.update(Buffer.from(Float64Array.from(shape.vertices).buffer));
    hash.update(Buffer.from(Uint32Array.from(shape.indices).buffer));
  }
  hash.update(JSON.stringify(game.treeSites));
  assert.equal(hash.digest('hex'), expected.geometryHash, campus);
  assert.equal(staticTriangles, expected.totalStaticTris, campus+' non-terrain geometry');
  let rockVertices = 0;
  for (const shape of [game.masonry,game.scenery,game.urban]) {
    const v = shape.vertices;
    for (let i = 0; i < v.length; i += 11) {
      if (v[i+9] <= 1.99 || Math.abs(v[i+10]) >= .001) continue;
      assert.equal(shape === game.scenery && campus === 'shunde', true, 'Only Shenbu cuts use the rock tag');
      assert.ok(v[i+4] > 0 && v[i+9] === 2 && v[i+10] === 0, 'Upright cut normal and exact rock tag');
      rockVertices++;
    }
  }
  assert.equal(rockVertices, campus === 'shunde' ? 904*3 : 0, campus+' tagged rock vertices');
}
console.log('All 4 maps match the ordered geometry snapshots, materials and tree positions.');
