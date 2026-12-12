import { createRangeDrawer } from '../src/render/range-drawer.js';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { WATER_Y, identity } from '../src/core/math.js';
import { graphicsPresets } from '../src/data/display-resolution.js';
import { distantDetail } from '../src/data/map-assets.js';
import { reflectionCrop, waterReflectionArea } from '../src/render/bounds.js';
import { createStaticCuller } from '../src/render/static-visibility.js';
import { uploadRidingScene } from '../src/render/scene-upload.js';
import { reflectionAreaForView } from '../src/render/webgl-renderer.js';
import {
  add, buildRidingScene, courseFrame, coursesByCampus, frustumPlanes, multiply, ortho, perspective,
  scale, setActiveCampus, shapeBounds, viewAt, water,
} from '../src/test-exports.js';

// Independent expansion verifies draw order, byte offsets, split buffers and uniform boundaries.
function testRanges(extension) {
  const output=[], input=[], expected=[];
  const vao={id:1}, second={id:2}, texture={}, other={}, model={}, rotated={};
  let current, state, calls=0, multi=0;
  function record(count,offset) {
    for(let i=0;i<count;i+=3) output.push([current,state,offset+4*i]);
  }
  const gl={
    TRIANGLES:4, UNSIGNED_INT:5125,
    getExtension(name) {
      assert.equal(name,'WEBGL_multi_draw');
      return extension && {
        multiDrawElementsWEBGL(mode,counts,start,type,offsets,base,n) {
          assert.equal(mode,4); assert.equal(type,5125);
          assert.ok(n>1 && n<=counts.length && n<=offsets.length);
          calls++; multi++;
          for(let i=0;i<n;i++) record(counts[start+i],offsets[base+i]);
        },
      };
    },
    bindVertexArray(vao) { current=vao; },
    drawElements(mode,count,type,offset) {
      assert.equal(mode,4); assert.equal(type,5125);
      calls++;
      record(count,offset);
    },
  };
  const bind=(mesh,m)=>{state=[mesh.material,mesh.texture===texture,m===model];};
  for(let i=0;i<405;i++) {
    const mesh={vao:i<401?vao:second,material:i<399?0:1,texture:i<400?texture:other,offset:(i+Math.floor(i/2))*12,count:3};
    const matrix=i<398?model:rotated;
    input.push([mesh,matrix]);
    expected.push([mesh.vao,[mesh.material,mesh.texture===texture,matrix===model],mesh.offset]);
  }
  const draw=createRangeDrawer(gl);
  draw([],bind);
  assert.equal(calls,0);
  draw(input,bind);
  assert.deepEqual(output,expected);
  assert.ok(extension ? multi>=3 && calls<15 : multi===0 && calls>190 && calls<210);
}
testRanges(false);
testRanges(true);

// Independent full scan of the uploaded cells, with the existing distance-to-AABB LOD rule.
function intersects(planes, {low, high}) {
  for (const [x, y, z, w] of planes) {
    if (x * (x >= 0 ? high[0] : low[0]) + y * (y >= 0 ? high[1] : low[1]) +
        z * (z >= 0 ? high[2] : low[2]) + w < -.001) return false;
  }
  return true;
}

function reference(entries, planes, eye) {
  const result = [];
  for (const entry of entries) {
    const mesh = entry[0], bounds = mesh.bounds;
    if (!intersects(planes, bounds)) continue;
    if (eye && mesh.distantEntry) {
      const dx = Math.max(0, bounds.low[0] - eye[0], eye[0] - bounds.high[0]);
      const dz = Math.max(0, bounds.low[2] - eye[2], eye[2] - bounds.high[2]);
      if (dx * dx + dz * dz > distantDetail.distance ** 2) {
        result.push(mesh.distantEntry);
        continue;
      }
    }
    result.push(entry);
  }
  return result;
}

const gpu = {
  Mesh: class {
    constructor(shape) {
      if (!ArrayBuffer.isView(shape.vertices)) this.bounds = shapeBounds(shape.vertices);
    }
  },
  bake() {},
  instanceMeshes(entries) { return { meshes: entries.map(() => ({})), dispose() {} }; },
};

const frames = 128;
function checkCampusLakes(world, vertices) {
  assert.equal(world.waterBounds.length, 3);
  // Each basin is a centre followed by the 144-interval closed shore.
  const stride = (1 + 145) * 11;
  assert.equal(vertices.length, stride * world.waterBounds.length);
  for (const [i, basin] of world.waterBounds.entries()) {
    const { x, z, low, high } = basin, start = i * stride;
    assert.deepEqual([x, WATER_Y, z], Array.from(vertices.slice(start, start + 3)));
    assert.deepEqual({ low, high }, shapeBounds(vertices.slice(start, start + stride)), 'Reflection bounds must match the rendered shore');
    const eye = [x, WATER_Y + 2, high[2] + 6];
    const vp = multiply(perspective(.85, 16/9, .1, 1200), viewAt(eye, [x, WATER_Y, z]).matrix);
    const camera = { eye, vp }, planes = frustumPlanes(vp);
    assert.ok(waterReflectionArea(camera, planes, [basin]), 'The camera must see this basin');
    const area = reflectionAreaForView(world, camera, planes, graphicsPresets.clear);
    assert.ok(area, 'Clear quality must reflect the campus lakes');
    assert.deepEqual(area, waterReflectionArea(camera, planes, world.waterBounds));
    for (const preset of [graphicsPresets.standard, graphicsPresets.economy]) {
      assert.equal(reflectionAreaForView(world, camera, planes, preset), null, 'No extra campus pass below clear quality');
    }
  }
}

function cameraQueries(campus, world) {
  const queries = [], reflections = [];
  const event = coursesByCampus[campus][0];
  const mirror = identity();
  mirror[5] = -1;
  mirror[13] = 2 * WATER_Y;
  const graphics = campus === 'szu' ? graphicsPresets.clear : graphicsPresets.standard;
  const { mirrorScale, mirrorEdge } = graphics;
  const reduction = Math.min(mirrorScale, mirrorEdge / 1280);
  const width = Math.round(1280 * reduction), height = Math.round(720 * reduction);
  for (let i = 0; i < frames; i++) {
    const { p, f } = courseFrame(event.path, event.length * (i + .1) / frames);
    const eye = [p[0] - 4*f[0], p[1] + 2, p[2] - 4*f[2]];
    const target = [p[0] + 8*f[0], p[1] + 1, p[2] + 8*f[2]];
    const vp = multiply(perspective(.85, 16/9, .1, 1200), viewAt(eye, target).matrix);
    const camera = frustumPlanes(vp);
    const area = reflectionAreaForView(world, { eye, vp }, camera, graphics);
    if (area) {
      const crop = reflectionCrop(multiply(vp, mirror), area, width, height);
      reflections.push({ eye, planes: crop.planes });
    }
    const center = [p[0] + 7*f[0], p[1] + .5, p[2] + 7*f[2]];
    const light = add(center, scale([.371, .63, .68], 52));
    const shadow = frustumPlanes(multiply(ortho(22, .1, 145), viewAt(light, center).matrix));
    queries.push([world.solid, camera, eye], [world.foliage, camera, eye], [world.surfaces, camera, null],
      [world.labels, camera, null], [world.ground, camera, eye], [world.shadowCasters, shadow, null]);
  }
  return { queries, reflections };
}

// Reflection uses the cropped, mirrored frustum and the original meshes without eye-based LOD.
// Check the renderer's in-place distance pass against an independent full scan in upload order.
function checkReflections(campus, world, reflections, query) {
  const original = world.mirrored.slice();
  let kept = 0, distant = 0;
  for (const { eye: [x, , z], planes } of reflections) {
    const direct = original.filter(([{ bounds }]) => {
      const { low, high } = bounds;
      const dx = Math.max(low[0] - x, x - high[0], 0), dz = Math.max(low[2] - z, z - high[2], 0);
      return Math.hypot(dx, dz) <= 275 && intersects(planes, bounds);
    });
    const indexed = query(world.mirrored, planes);
    let n = 0;
    for (const entry of indexed) {
      const { low, high } = entry[0].bounds;
      const dx = x < low[0] ? low[0] - x : x > high[0] ? x - high[0] : 0;
      const dz = z < low[2] ? low[2] - z : z > high[2] ? z - high[2] : 0;
      if (dx * dx + dz * dz <= 75625) indexed[n++] = entry;
    }
    distant += indexed.length - n;
    indexed.length = n;
    kept += n;
    assert.equal(indexed.length, direct.length, campus + ' reflection mesh count');
    assert.ok(indexed.every((entry, i) => entry === direct[i]), campus + ' reflection mesh identity and order');
  }
  assert.equal(world.mirrored.length, original.length);
  assert.ok(original.every((entry, i) => entry === world.mirrored[i]), campus + ' reflection source order');
  if (campus === 'szu' || campus === 'shunde' || campus === 'shunde2') {
    assert.ok(kept > 0 && distant > 0, campus + ' must exercise both sides of the 275 m reflection cutoff');
  }
  if (reflections.length) console.log(campus, reflections.length, 'reflection crops,', kept, 'kept,', distant, 'distant');
}

function timeQueries(queries, query) {
  const repeats = 8;
  let count = 0;
  const started = performance.now();
  for (let i = 0; i < repeats; i++) {
    for (const [entries, planes, eye] of queries) count += query(entries, planes, eye).length;
  }
  return { ms: (performance.now() - started) / (repeats * frames), count };
}

const query = createStaticCuller();
for (const campus of ['szu', 'ucl', 'shunde', 'shunde2']) {
  setActiveCampus(campus);
  buildRidingScene(campus);
  const lakeVertices = campus === 'szu' ? water.vertices.slice() : null;
  const { world } = uploadRidingScene(gpu, campus);
  if (lakeVertices) checkCampusLakes(world, lakeVertices);
  const { queries, reflections } = cameraQueries(campus, world);
  checkReflections(campus, world, reflections, query);
  let submissions = 0;
  for (const [entries, planes, eye] of queries) {
    const indexed = query(entries, planes, eye), direct = reference(entries, planes, eye);
    assert.equal(indexed.length, direct.length);
    assert.ok(indexed.every((entry, i) => entry === direct[i]), campus + ' visible mesh, LOD and order');
    submissions += direct.length;
  }
  console.log(campus, queries.length, 'queries,', submissions, 'ordered mesh ranges');
  if (!process.argv.includes('--benchmark')) continue;
  timeQueries(queries, reference);
  timeQueries(queries, query);
  for (let round = 0; round < 4; round++) {
    const row = {};
    for (const fn of round % 2 ? [query, reference] : [reference, query]) {
      const sample = timeQueries(queries, fn);
      assert.equal(sample.count, submissions * 8);
      row[fn === reference ? 'linearMs' : 'indexedMs'] = sample.ms;
    }
    console.log(JSON.stringify({ campus, round, ...row }));
  }
}
