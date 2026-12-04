import { IDENTITY, ROAD_Y, TAU, add, clamp, dot, length, multiply, placement, scale, subtract } from '../core/math.js';
import { Shape } from '../core/shape.js';
import { groundMeshBatching } from '../data/map-assets.js';
import { blindNavRules } from '../data/modes.js';
import { brakingPaint } from '../race/records.js';
import {
  cityVehicles, clearWorldShapes, courseFrame, foliage, masonry, offsetVertex,
  pavement, plannedSpeed, ribbon, road, scenery, signs, terrain, trackBanner, urban, water,
} from '../world/geometry.js';
import { getCampusProvider } from '../world/registry.js';
import { shunde2Road } from '../data/shunde2-road.js';
import { meshCells } from './bounds.js';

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
    if (gate.distance < from || gate.distance > to ||
        ((event.id === 'qingyun-lake' || event.id === 'shunde-endurance' ||
          event.id === 'shunde2-lake' || event.id === 'shunde2-grand') && gate.index === 0)) continue;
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
    const deckRiseAt = provider?.deckRiseAt;
    if (deckRiseAt) {
      for (const shape of [paint, braking]) {
        const { vertices } = shape;
        for (let i = 0; i < vertices.length; i += 11) {
          vertices[i + 1] += deckRiseAt([vertices[i], 0, vertices[i + 2]]);
        }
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

export function createNightCheckpointReflector(gpu) {
  const rules = blindNavRules.checkpointReflector;
  const strip = new Shape();
  for (const side of [-.44, .44]) {
    strip.box([0, 0, side], [.16, .014, .62], rules.color);
  }
  const mesh = new gpu.Mesh(strip);
  return (race, head) => {
    const gate = race.event.gates[race.nextGate];
    if (race.phase !== 'race' || !gate) return null;
    const [x, , z] = gate.p;
    const point = race.worldQuery.courseGround(race.event, [x, ROAD_Y + rules.height, z], gate.rise);
    const direction = subtract(point, head.pos);
    const distance = length(direction);
    if (distance > rules.distance || dot(direction, head.dir) < distance * rules.coneDot) return null;
    return [mesh, placement(point, 0, -Math.atan2(gate.f[2], gate.f[0]))];
  };
}

export function createNightSonarVisuals(gpu) {
  const ring = new Shape();
  const segments = 20;
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * TAU, a1 = ((i + 1) / segments) * TAU;
    ring.tube([Math.cos(a0), 0, Math.sin(a0)], [Math.cos(a1), 0, Math.sin(a1)], .045, .045, '#59e4b4', 6);
  }
  const beacon = new Shape();
  beacon.tube([0, .05, 0], [0, 2.9, 0], .12, .06, '#59e4b4', 6);
  beacon.ellipsoid([0, 3.15, 0], [.36, .36, .36], '#f7dd78', 8, 5);
  const ringMesh = new gpu.Mesh(ring);
  const beaconMesh = new gpu.Mesh(beacon);
  return (sonar, query, riderHeading = 0) => {
    if (!sonar) return [];
    const items = [];
    if (sonar.ringActive && sonar.origin) {
      const radius = 1.5 + clamp(sonar.progress, 0, 1) * (blindNavRules.sonarMaxRadius - 1.5);
      const y = (query?.rideElevation?.(sonar.origin[0], sonar.origin[2]) ?? sonar.origin[1]) + ROAD_Y + .08;
      const mat = multiply(
        placement([sonar.origin[0], y, sonar.origin[2]], 0, 0, 0),
        new Float32Array([radius, 0, 0, 0, 0, 1, 0, 0, 0, 0, radius, 0, 0, 0, 0, 1]),
      );
      items.push([ringMesh, mat]);
    }
    if (sonar.beaconActive && sonar.target) {
      const y = query?.rideElevation?.(sonar.target[0], sonar.target[2]) ?? sonar.target[1];
      items.push([beaconMesh, placement([sonar.target[0], y, sonar.target[2]], 0, riderHeading, 0)]);
    }
    return items;
  };
}

export function uploadRidingScene(gpu, campus) {
  const solid = meshCells(gpu, [masonry, scenery, urban, foliage], 0, undefined, { model: IDENTITY }).map(mesh => [mesh, IDENTITY]);
  const labels = signs.map(({ shape, canvas }) => [new gpu.Mesh(shape, 5, canvas), IDENTITY]);
  const ground = terrain.indices.length >= groundMeshBatching.minTriangles * 3
    ? meshCells(gpu, [terrain], 1, groundMeshBatching.cellWidth,
      campus === 'shunde2' ? { model: IDENTITY, terrainStep: shunde2Road.terrain.step } : null)
    : [new gpu.Mesh(terrain, 1)];
  const world = {
    labels,
    solid,
    surfaces: [
      ...meshCells(gpu, [road], 2), ...meshCells(gpu, [pavement], 4), ...meshCells(gpu, [water], 3),
    ].map(mesh => [mesh, IDENTITY]),
    mirrored: solid.concat(labels),
    ground: ground.map(mesh => [mesh, IDENTITY]),
    hasWater: campus !== 'ucl',
    waterBounds: getCampusProvider(campus)?.getReflectionBounds?.(),
  };
  gpu.bake(solid);
  clearWorldShapes();
  const cars = new Map();
  for (const actor of cityVehicles) {
    if (!cars.has(actor.model)) cars.set(actor.model, new gpu.Mesh(actor.model));
    if (actor.lodModel && !cars.has(actor.lodModel)) cars.set(actor.lodModel, new gpu.Mesh(actor.lodModel));
  }
  return { world, cars };
}

export function disposeRidingScene(world, cars, routeMeshes) {
  const meshes = new Set(cars.values());
  for (const [mesh] of [...world.solid, ...world.surfaces, ...world.labels, ...(world.rainPuddles ?? []), ...world.ground]) meshes.add(mesh.owner ?? mesh);
  for (const { arrows, braking } of routeMeshes.values()) {
    for (const [mesh] of [...arrows, ...braking]) meshes.add(mesh.owner ?? mesh);
  }
  for (const mesh of meshes) mesh.dispose();
  routeMeshes.clear();
}
