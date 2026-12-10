import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { distantDetail } from '../src/data/map-assets.js';
import { createStaticCuller } from '../src/render/static-visibility.js';
import { uploadRidingScene } from '../src/render/scene-upload.js';
import {
  add, buildRidingScene, courseFrame, coursesByCampus, frustumPlanes, multiply, ortho, perspective,
  scale, setActiveCampus, shapeBounds, viewAt,
} from '../src/test-exports.js';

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
function cameraQueries(campus, world) {
  const queries = [];
  const event = coursesByCampus[campus][0];
  for (let i = 0; i < frames; i++) {
    const { p, f } = courseFrame(event.path, event.length * (i + .1) / frames);
    const eye = [p[0] - 4*f[0], p[1] + 2, p[2] - 4*f[2]];
    const target = [p[0] + 8*f[0], p[1] + 1, p[2] + 8*f[2]];
    const camera = frustumPlanes(multiply(perspective(.85, 16/9, .1, 1200), viewAt(eye, target).matrix));
    const center = [p[0] + 7*f[0], p[1] + .5, p[2] + 7*f[2]];
    const light = add(center, scale([.371, .63, .68], 52));
    const shadow = frustumPlanes(multiply(ortho(22, .1, 145), viewAt(light, center).matrix));
    queries.push([world.solid, camera, eye], [world.foliage, camera, eye], [world.surfaces, camera, null],
      [world.labels, camera, null], [world.ground, camera, eye], [world.shadowCasters, shadow, null]);
  }
  return queries;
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
  const { world } = uploadRidingScene(gpu, campus);
  const queries = cameraQueries(campus, world);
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
