import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as game from '../src/test-exports.js';
import { mapDetailPerformanceBudget } from '../src/data/map-assets.js';
import { mapDefinitions } from '../src/data/maps.js';
import { installHarbor } from './fixtures/harbor-map.mjs';
import { uploadRidingScene, disposeRidingScene } from '../src/render/scene-upload.js';
import { uploadStaticInstances } from '../src/render/mesh-resources.js';
import { buildRoadsideProps } from '../src/render/roadside-props.js';

if (process.argv.includes('--harbor')) installHarbor();

const baseline = JSON.parse(readFileSync(new URL('./fixtures/map-assets-2.1.2.json', import.meta.url)));
const registered = JSON.parse(readFileSync(new URL('./fixtures/map-registration.json', import.meta.url)));
const fakeGpu = { Mesh: class {} };
const shapeNames = baseline.shapeOrder;

// Record scene uploads in Node. Byte counts describe the GL payload and the
// input canvas area. Browser process memory and driver allocations are sampled separately.
function inspectUploads(campus) {
  const sources = new Set(game.signs.map(sign => sign.canvas));
  const labelSourcePixels = [...sources].reduce((sum, image) => sum + image.width * image.height, 0);
  let prototypeBytes = 0, instanceBytes = 0, allocated = 0, released = 0, prototypes = 0;
  const gl = {
    createBuffer() { allocated++; return {}; },
    deleteBuffer() { released++; },
    bufferData(_target, array) { instanceBytes += array.byteLength; },
    createVertexArray: () => ({}), deleteVertexArray() {}, bindVertexArray() {},
    bindBuffer() {}, enableVertexAttribArray() {}, vertexAttribPointer() {}, vertexAttribDivisor() {},
  };
  const gpu = {
    Mesh: class { dispose() {} },
    bake() {},
    instanceMeshes(entries) {
      return uploadStaticInstances(gl, entries, shape => {
        prototypes++;
        prototypeBytes += (shape.vertices.length + shape.indices.length) * 4;
        allocated += 2;
        return { count: shape.indices.length, dispose() { released += 2; } };
      });
    },
  };
  const { world, cars } = uploadRidingScene(gpu, campus);
  const batches = world.roadsideProps.batches.length;
  const instances = world.roadsideProps.batches.reduce((sum, batch) => sum + batch.count, 0);
  assert.equal(instances * 32, instanceBytes);
  assert.equal(allocated, prototypes * 2 + (batches ? 1 : 0));
  disposeRidingScene(world, cars, new Map());
  assert.equal(released, allocated);
  // Reopening a seeded revision must produce the same instances and independent GPU owners.
  const plans = [];
  const capture = { instanceMeshes(entries) {
    plans.push(entries);
    return { meshes: entries.map(() => ({})), dispose() {} };
  } };
  const key = game.worldState.seededLayout;
  const reopened = buildRoadsideProps(capture, campus, game.treeSites, key);
  const separateContext = buildRoadsideProps(capture, campus, game.treeSites, key);
  const fresh = buildRoadsideProps(capture, campus, game.treeSites);
  assert.equal(plans[0], plans[1]);
  assert.notEqual(plans[0], plans[2]);
  assert.deepEqual(plans[0], plans[2], campus + ' cached offsets, transforms, styles and culling bounds');
  assert.ok(reopened.batches.every((batch, i) => batch.mesh !== separateContext.batches[i].mesh));
  reopened.dispose();
  assert.equal(separateContext.batches.length, batches);
  separateContext.dispose();
  fresh.dispose();
  console.log(JSON.stringify({ campus, labelSources: sources.size, labelSourcePixels, batches, instances, prototypes,
    prototypeBytes, instanceBytes, propBuffers: allocated, releasedPropBuffers: released }));
}

const expectations = mapDefinitions().map(({ id }) => {
  const expected = baseline.campuses[id] ?? registered[id];
  assert.ok(expected, 'Missing map asset performance baseline: ' + id);
  return [id, expected];
});
for (const [campus, expected] of expectations) {
  game.setActiveCampus(campus);
  game.buildRidingScene(campus);
  const triangles = game.worldShapes.map(shape => shape.indices.length / 3);
  const currentTotal = triangles.reduce((sum, count) => sum + count, 0);
  const baselineTotal = expected.shapeTriangles.reduce((sum, count) => sum + count, 0);
  const cells = game.meshCells(fakeGpu, [game.masonry, game.scenery, game.urban, game.foliage, game.road, game.pavement, game.water, game.terrain]).length;
  assert.equal(triangles.length, shapeNames.length, campus + ' shape order');
  assert.ok(currentTotal <= baselineTotal * mapDetailPerformanceBudget.maxTriangleMultiplier,
    campus + ' triangle budget exceeded');
  assert.ok(cells <= expected.meshCells * mapDetailPerformanceBudget.maxMeshCellMultiplier,
    campus + ' mesh-cell budget exceeded');
  console.log(campus + ': ' + currentTotal + ' triangles, ' + cells + ' mesh cells, baseline ' + baselineTotal + '/' + expected.meshCells);
  if (process.argv.includes('--uploads')) inspectUploads(campus);
}
console.log('Registered map asset performance budgets passed.');
