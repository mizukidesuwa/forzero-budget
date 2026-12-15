import { IDENTITY, ROAD_Y, add, scale } from '../core/math.js';
import { SceneShape, Shape, readShapeGeometry } from '../core/shape.js';
import { worldState } from '../core/state.js';
import { groundCover as coverLayout, groundMeshBatching } from '../data/map-assets.js';
import { brakingPaint } from '../race/records.js';
import {
  trafficSources, clearWorldShapes, courseFrame, foliage, lampSites, masonry, offsetVertex,
  pavement, plannedSpeed, ribbon, road, scenery, signs, terrain, trackBanner, treeSites, urban, water,
} from '../world/geometry.js';
import { getCampusProvider } from '../world/registry.js';
import { courseDeckRiseAt } from '../world/query.js';
import { shunde2Road } from '../data/shunde2-road.js';
import { releaseStaging } from './mesh-resources.js';
import { meshCells } from './bounds.js';
import { sculptFoliageShape } from './foliage-sculpt.js';
import { emitTrafficChevron } from '../world/assets/index.js';
import { buildRoadsideProps } from './roadside-props.js';

export function courseDecor(gpu, event, stage) {
  const paint = new Shape(), arches = new Shape(), decals = [];
  const from = stage?.from ?? 0, to = Math.min(event.length, (stage?.to ?? event.length) + 12);
  for (let d = Math.max(5.5, from); d < Math.min(event.length - 3, to); d += 6.65) {
    const frame = courseFrame(event.path, d);
    const bend = plannedSpeed(event, d) <= 9.02;
    for (const side of [-1, 1]) {
      const p = offsetVertex(frame, side * .47, ROAD_Y + .0108);
      const tip = add(offsetVertex(frame, 0, ROAD_Y + .0108), scale(frame.f, .65));
      paint.quad(add(p, scale(frame.f, -.02)), add(p, scale(frame.f, .135)),
        add(tip, scale(frame.f, .135)), tip, bend ? '#f2b35e' : stage?.color ?? '#dcec9f');
    }
  }
  const provider = getCampusProvider(event.campus, event.mapRevision);
  const gateBanner = provider?.gateBanner;
  for (const gate of event.gates) {
    if (gate.distance < from || gate.distance > to || (event.hasPhysicalStartGate && gate.index === 0)) continue;
    if (gateBanner) gateBanner(gate, arches, decals);
    else trackBanner(gate, arches, decals, event.gates.length);
  }
  if (event.shortcut) {
    const path = event.shortcut.path;
    for (let d = .5; d < path.length - .4; d += 1.86) {
      ribbon(arches, path, -.12, .12, ROAD_Y + .023, '#f0d990', d, Math.min(d + 1.1, path.length));
    }
  }
  for (const cut of event.londonLines ?? []) {
    if (cut.from < from - 2 || cut.to > to) continue;
    for (let d = 1.4; d < cut.path.length - 1.2; d += 2.1) {
      ribbon(arches, cut.path, -.105, .105, ROAD_Y + .046, '#e9ba72', d, Math.min(d + 1.05, cut.path.length - .8));
    }
  }
  const braking = brakingPaint(event, from, to);
  if (event.flyover) {
    for (const shape of [paint, braking]) {
      const { vertices } = shape;
      // The first edge of each arrow half and braking ribbon follows travel.
      // A single workshop course can use both levels at the same XZ crossing.
      const stride=11;
      for (let v=0;v<vertices.length;v+=4*stride) {
        if (provider?.deckAligned && !provider.deckAligned([
          vertices[v+stride]-vertices[v],0,vertices[v+stride+2]-vertices[v+2],
        ],vertices[v],vertices[v+2])) continue;
        for(let i=v;i<v+4*stride;i+=stride)
          vertices[i+1]+=courseDeckRiseAt(provider,[vertices[i],0,vertices[i+2]],event);
      }
    }
  }
  const raiseMesh = provider?.raiseMesh;
  if (raiseMesh) {
    for (const shape of [paint, arches, braking, ...decals.map(decal => decal.shape)]) raiseMesh(shape);
  }
  const marks = [...meshCells(gpu, [arches]), ...decals.map(({ shape, canvas }) => new gpu.Mesh(shape, 5, canvas))];
  const placed = meshes => meshes.map(mesh => [mesh, IDENTITY]);
  return {
    arrows: placed(marks.concat(meshCells(gpu, [paint]))),
    braking: placed(marks.concat(meshCells(gpu, [braking]))),
  };
}

function releaseShapes(...shapes) {
  for (const shape of shapes) {
    // Prepared layers can be shared between visits. SceneShape owns its storage.
    if (shape instanceof SceneShape) releaseStaging(shape.vertices);
    shape.clearGeometry();
    if (shape.lodEllipsoids) shape.lodEllipsoids.length = 0;
  }
}

// Keep resources private until the entire scene has uploaded. meshCells can fail
// between owners, so record each allocation as soon as it succeeds.
export function uploadRidingScene(gpu, campus) {
  const owned = new Set();
  const retain = resource => {
    if (resource) owned.add(resource);
    return resource;
  };
  const staging = {
    Mesh: function (...args) { return retain(new gpu.Mesh(...args)); },
    bake: casters => gpu.bake(casters),
    groundCover: (...args) => retain(gpu.groundCover?.(...args)),
    instanceMeshes: entries => retain(gpu.instanceMeshes(entries)),
  };
  try {
    const scene = buildSceneResources(staging, campus);
    gpu.checkUpload?.();
    return scene;
  } catch (error) {
    for (const resource of owned) resource.dispose?.();
    clearWorldShapes();
    throw error;
  }
}

function buildSceneResources(gpu, campus) {
  const solid = meshCells(gpu, [masonry, scenery, urban], 0, undefined, { model: IDENTITY }, true).map(mesh => [mesh, IDENTITY]);
  releaseShapes(masonry, scenery, urban);
  const sculptedFoliage = sculptFoliageShape(foliage, true);
  const foliageMeshes = meshCells(gpu, [sculptedFoliage], 6, undefined, { model: IDENTITY }, true).map(mesh => [mesh, IDENTITY]);
  releaseShapes(sculptedFoliage);
  const shadowCasters = solid.concat(foliageMeshes);
  gpu.bake(shadowCasters);
  const labels = signs.map(({ shape, canvas }) => [new gpu.Mesh(shape, 5, canvas), IDENTITY]);
  signs.length = 0;
  const provider = getCampusProvider(campus);
  // A compact mountain grid still has thousands of triangles behind the rider.
  // Keep one buffer and refine the visibility ranges within its small domain.
  const groundCellWidth = provider?.groundCover?.size === coverLayout.compactSize
    ? groundMeshBatching.compactCellWidth : groundMeshBatching.cellWidth;
  const ground = (readShapeGeometry(terrain).indices.length >= groundMeshBatching.minTriangles * 3
    ? meshCells(gpu, [terrain], 1, groundCellWidth,
      campus === 'shunde2' ? { model: IDENTITY, terrainStep: shunde2Road.terrain.step } : null)
    : [new gpu.Mesh(terrain, 1)]).map(mesh => [mesh, IDENTITY]);
  releaseShapes(terrain);
  const layoutKey = worldState.seededLayout === provider ? provider : null;
  const roadsideProps = buildRoadsideProps(gpu, campus, treeSites, layoutKey);
  const groundCover = provider?.groundCover && gpu.groundCover?.(
    provider.groundCover, provider.groundCoverTrees?.() ?? treeSites, readShapeGeometry(road));
  const surfaces = [];
  for (const [shape, material] of [[road, 2], [pavement, 4], [water, 3]]) {
    for (const mesh of meshCells(gpu, [shape], material, undefined, null, true)) surfaces.push([mesh, IDENTITY]);
    releaseShapes(shape);
  }
  const world = {
    labels,
    solid,
    foliage: foliageMeshes,
    surfaces,
    mirrored: shadowCasters.concat(labels),
    shadowCasters,
    ground,
    groundCover,
    roadsideProps,
    lampSites: lampSites.slice(),
    hasWater: campus !== 'ucl',
    waterBounds: provider?.getReflectionBounds?.(),
    clearReflectionsOnly: provider?.clearReflectionsOnly === true,
  };
  clearWorldShapes();
  const cars = new Map();
  for(const lateral of [true,false]) {
    const shape=new Shape();
    emitTrafficChevron({lateral},{shape});
    cars.set(lateral?'crossing':'closing',new gpu.Mesh(shape));
  }
  for (const actor of trafficSources()) {
    for(const mesh of actor.district?.meshes??[]) if(!cars.has(mesh)) cars.set(mesh,new gpu.Mesh(mesh));
    if (!cars.has(actor.model)) cars.set(actor.model, new gpu.Mesh(actor.model));
    if (actor.pedalModel && !cars.has(actor.pedalModel)) cars.set(actor.pedalModel,new gpu.Mesh(actor.pedalModel));
    if (actor.lodModel && !cars.has(actor.lodModel)) cars.set(actor.lodModel, new gpu.Mesh(actor.lodModel));
  }
  return { world, cars };
}

export function disposeRidingScene(world, cars, routeMeshes) {
  const meshes = new Set(cars.values());
  for (const [mesh] of [
    ...world.solid, ...(world.foliage ?? []), ...world.surfaces, ...world.labels, ...(world.rainPuddles ?? []), ...world.ground,
  ]) meshes.add(mesh.owner ?? mesh);
  for (const { arrows, braking } of routeMeshes.values()) {
    for (const [mesh] of [...arrows, ...braking]) meshes.add(mesh.owner ?? mesh);
  }
  for (const mesh of meshes) mesh.dispose();
  world.groundCover?.dispose();
  world.roadsideProps?.dispose?.();
  routeMeshes.clear();
}
