// Compare two independent source trees without changing either scene's
// global state during measurement. Camera probes are not frame timings.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const baseline = process.argv.find(arg => arg.startsWith('--baseline='))?.slice(11);
assert.ok(baseline, 'Pass --baseline=<source tree containing src/>');
const active = process.argv.includes('--active');
assert.ok(!active || process.argv.includes('--uploads'), '--active requires --uploads');
const cameraSteps = 5000, roadSteps = 60000;
const digest = values => createHash('sha256').update(values).digest('hex');

async function load(root) {
  const module = name => import(pathToFileURL(resolve(root, 'src', name)).href);
  if (active) {
    await module('world/bundled-maps.js');
    const [state, builder, layers, query, catalog, light, geometry, scene, packing, resources] =
      await Promise.all(['core/state.js','world/scene-builder.js','world/geometry.js','world/query.js',
        'data/maps.js','data/lighting-field.js','core/shape.js','render/scene-upload.js',
        'render/static-vertices.js','render/mesh-resources.js'].map(module));
    const lifecycle = await module('runtime/world-lifecycle.js');
    return {game:{...state,...builder,...layers,...query}, catalog, light, geometry, scene, packing, resources, lifecycle};
  }
  const [game, lake, camera, geometry, scene, packing, resources] = await Promise.all([
    module('test-exports.js'), module('world/maps/shunde2.js'),
    module('render/ride-camera.js'), module('core/shape.js'),
    module('render/scene-upload.js'), module('render/static-vertices.js'), module('render/mesh-resources.js'),
  ]);
  return {game, lake, camera, geometry, scene, packing, resources};
}

// This is a deterministic live-byte count at the end of construction.
// It excludes JS objects, indices, borrowed layers and driver storage.
function inspectUpload({game, geometry, scene, packing, resources, catalog, light, lifecycle}, campus, upgrade=false) {
  game.setActiveCampus(campus);
  game.buildRidingScene(campus, {upload:true});
  const layers = game.worldShapes.filter(shape => shape instanceof geometry.SceneShape);
  const storage = new Set(layers.flatMap(shape=>[shape.vertices.buffer,shape.sharedUpload]).filter(Boolean));
  const bytes = [...storage].reduce((total, buffer) => total + buffer.byteLength, 0);
  const hash = createHash('sha256');
  const result = scene.uploadRidingScene({
    hlod:active, voxelLight:active,
    Mesh: class {
      constructor(shape, material) {
        if (!shape.cellBuffer) {
          if (active && material===1) {
            const raw = geometry.readShapeGeometry(shape);
            hash.update(new Float32Array(raw.vertices)).update(new Uint32Array(raw.indices));
          }
          return;
        }
        const {vertices, indices} = shape;
        if (active) hash.update(vertices).update(indices);
        const packed = packing.packStaticMesh(vertices, indices, material, active ? shape.layers : null);
        if (active && shape.layers) hash.update(JSON.stringify(shape.layers));
        hash.update(packed?.data ?? vertices).update(indices);
        resources.releaseStaging(vertices);
        resources.releaseStaging(indices);
      }
      dispose() {}
    },
    bake() {},
    instanceMeshes(entries) {
      if (active) for (const entry of entries) hash.update(entry.instances);
      return {meshes:entries.map(()=>({})),dispose(){}};
    },
  }, campus, undefined, !upgrade);
  let probes;
  if (active) {
    if (upgrade) {
      assert.equal(result.world.radiance,null);
      const actors=game.trafficSources(), revision=game.worldState.trafficSceneRevision;
      scene.syncRidingLight(result.world,campus,true,lifecycle.rebuildRidingGeometry);
      assert.equal(game.worldState.trafficSceneRevision,revision);
      assert.equal(game.trafficSources().length,actors.length);
      game.trafficSources().forEach((actor,i)=>assert.equal(actor,actors[i]));
    }
    const {minX,minZ,maxX,maxZ}=catalog.mapDefinition(campus).display.bounds;
    const query=game.createWorldQuery(campus);
    const heights=new Float64Array(256*256);
    for(let j=0;j<256;j++) for(let i=0;i<256;i++){
      const x=minX+(maxX-minX)*i/255, z=minZ+(maxZ-minZ)*j/255;
      heights[j*256+i]=query.terrainMeshHeight(x,z)??-Infinity;
    }
    const {radiance}=result.world;
    assert.ok(radiance.valid,campus+' missing voxel grid');
    const {width,slices,cell}=light.radianceGrid, span=width*cell;
    const atlas=new Uint8Array(width*width*slices*4), voxels=createHash('sha256');
    for(let z=Math.floor(minZ/span)*span;z<=maxZ;z+=span){
      for(let x=Math.floor(minX/span)*span;x<=maxX;x+=span){
        const y=query.terrainMeshHeight(x+span/2,z+span/2)??0;
        radiance.extract([x, (Math.floor(y/cell)-4)*cell, z],atlas);
        voxels.update(atlas);
      }
    }
    probes={terrain:digest(heights),light:voxels.digest('hex'),voxelBytes:radiance.bytes};
    if (upgrade) {
      scene.syncRidingLight(result.world,campus,false,lifecycle.rebuildRidingGeometry);
      assert.equal(result.world.radiance,null);
      assert.equal(radiance.bytes,0);
    }
  }
  scene.disposeRidingScene(result.world, result.cars, new Map());
  return {bytes, digest:hash.digest('hex'),probes};
}

function prepare({game, lake, camera, geometry}, campus) {
  game.setActiveCampus(campus);
  game.buildRidingScene(campus);
  const worldQuery = game.createWorldQuery(campus);
  const event = game.coursesByCampus[campus][0];
  const frames = Array.from({length:cameraSteps}, (_, i) => {
    const {p,f} = game.courseFrame(event.path, event.length*i/cameraSteps);
    return {worldQuery, event, phase:'free', moved:true,
      rider:{position:game.courseGround(event,p), heading:Math.atan2(f[2],f[0]), speed:10}};
  });
  const poses = new Float64Array(cameraSteps*6);
  function follow() {
    let prior;
    for (let i = 0; i < frames.length; i++) {
      prior = camera.rideCamera(frames[i], 16/9, prior, 1/60, 'third', false);
      poses.set(prior.eye, i*6);
      poses.set(prior.target, i*6+3);
    }
    return poses;
  }
  const tests = {follow};
  if (campus === 'shunde2') {
    const hash = createHash('sha256');
    for (const shape of [game.road, game.terrain]) {
      const {vertices, indices} = geometry.readShapeGeometry(shape);
      hash.update(vertices).update(indices);
    }
    const d = [0,3,24,55], points = new Float64Array(roadSteps*d.length*2);
    for (let i = 0; i < roadSteps; i++) {
      const {p,side} = game.courseFrame(lake.park2Path, lake.park2Path.length*i/roadSteps);
      for (let k = 0; k < d.length; k++) {
        const j = i + k*roadSteps, offset = d[k]*Math.sin(j*.283754);
        points[j*2] = p[0]+side[0]*offset;
        points[j*2+1] = p[2]+side[2]*offset;
      }
    }
    const heights = new Float64Array(roadSteps);
    const surface = new Float64Array(points.length);
    for (let i = 0; i < points.length; i += 2) {
      const x = points[i], z = points[i+1];
      surface[i] = worldQuery.terrainMeshHeight(x,z) ?? -Infinity;
      surface[i+1] = ['paved','grass','gravel'].indexOf(lake.park2SurfaceKind(x,z));
    }
    for (const [k, offset] of d.entries()) {
      tests['height±'+offset] = () => {
        for (let i = 0, j = k*roadSteps*2; i < roadSteps; i++, j += 2)
          heights[i] = lake.park2Height(points[j],points[j+1]);
        return heights;
      };
    }
    return {tests, evidence:hash.update(points).update(surface).digest('hex')};
  }
  return {tests, evidence:event.id};
}

const trees = await Promise.all([load(baseline), load(resolve(import.meta.dirname,'..'))]);
assert.notEqual(trees[0].game, trees[1].game, 'Need two independent source trees');
const results = [];
if (process.argv.includes('--uploads')) {
  const campuses = tree => tree.catalog.mapDefinitions().map(map=>map.id);
  if (active) assert.deepEqual(campuses(trees[0]),campuses(trees[1]),'Active maps differ');
  for (const campus of active ? campuses(trees[0]) : ['szu','ucl','shunde','shunde2','gdut','zzu','whut']) {
    for (const visit of ['first','repeat']) {
      const [before, after] = trees.map(tree => inspectUpload(tree, campus));
      assert.equal(before.digest, after.digest, campus+' '+visit+' packed vertices and indices');
      if (active) {
        assert.equal(before.probes.terrain,after.probes.terrain,campus+' '+visit+' terrain');
        assert.equal(before.probes.light,after.probes.light,campus+' '+visit+' lighting atlas');
        if(process.argv.includes('--lighting-cycle')) {
          const upgraded=inspectUpload(trees[1],campus,true);
          assert.equal(upgraded.digest,before.digest,campus+' skipped radiance changed geometry');
          assert.deepEqual(upgraded.probes,after.probes,campus+' restored radiance');
        }
      }
      results.push({campus,visit,before:before.bytes,after:after.bytes,sha256:after.digest,
        ...(active ? {probes:after.probes,previousVoxelBytes:before.probes.voxelBytes} : {})});
    }
  }
  console.log(JSON.stringify({node:process.version, units:'owned scene vertex bytes',results}, null, 2));
} else {
  for (const campus of ['shunde2','szu']) {
    const pair = trees.map(tree => prepare(tree, campus));
    assert.equal(pair[0].evidence, pair[1].evidence, campus+' geometry, terrain and material probes');
    for (const name of Object.keys(pair[0].tests)) {
      const probes = pair.map(item => item.tests[name]);
      const expected = digest(probes[0]());
      assert.equal(digest(probes[1]()), expected, campus+' '+name);
      const timings = [[],[]];
      for (const version of [0,1,1,0,0,1,1,0,0,1,1,0]) {
        const start = performance.now();
        const values = probes[version]();
        timings[version].push(performance.now()-start);
        assert.equal(digest(values), expected);
      }
      const [before, after] = timings.map(group => {
        const sorted = group.slice().sort((a,b) => a-b);
        return (sorted[2]+sorted[3])/2;
      });
      results.push({campus, name, samples:name==='follow'?cameraSteps:roadSteps, sha256:expected,
        before, after, speedup:before/after, timings});
    }
  }
  console.log(JSON.stringify({node:process.version, units:'ms per batch', results}, null, 2));
}
