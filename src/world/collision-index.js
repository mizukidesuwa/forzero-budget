import { worldState } from '../core/state.js';
import { readShapeGeometry } from '../core/shape.js';
import { terrainIndexCellLimit } from '../data/surfaces.js';
import {
  campusFixtures, citySolid, closeToBlock, indexFootprint, indexStreets,
  putObstacle, streetCell, streetGapSquared, terrain, terrainSpans, treeSites, uclFixtures,
} from './geometry.js';
import { indexSurfaceTriangles, preparedTerrainIndex } from './mesh-surface.js';
import { getCampusProvider } from './registry.js';
import { trunkInCell } from './spatial-grid.js';

export const OBSTACLE_MARGIN = 2;

export function resetStreetIndex() {
  worldState.indexedRoads = null;
}

export function indexRidingObstacles(region, mapRevision = null) {
  const buildings = new Map(), trees = new Map(), fixtures = new Map(), city = new Map();
  const lots = getCampusProvider(region, mapRevision)?.getBuildings?.() ?? campusFixtures;
  for (const lot of lots) {
    for (const part of lot.parts ?? [lot]) {
      indexFootprint(buildings, { lot, part }, part, part.obstacleMargin ?? OBSTACLE_MARGIN);
    }
  }
  for (const tree of treeSites) putObstacle(trees, tree, tree.x, tree.z, .31, .31);
  if (region === 'ucl') for (const lot of uclFixtures) indexFootprint(fixtures, lot, lot, .28);
  if (region === 'szu') for (const b of citySolid) {
    if (b.depth === undefined) putObstacle(city, b, b.x, b.z, b.w / 2 + .34, b.d / 2 + .34);
    else indexFootprint(city, b, b, .34);
  }
  const maxCellsPerFace = terrainIndexCellLimit;
  const geometry = readShapeGeometry(terrain);
  // A cached index is complete. Additional scene spans must be appended to a private index.
  const ground = terrain.borrowedGeometry && !terrainSpans.length
    ? preparedTerrainIndex(terrain.borrowedGeometry, maxCellsPerFace)
    : indexSurfaceTriangles(geometry, 0, geometry.indices.length, { maxCellsPerFace });
  for (const { mesh, from, to } of terrainSpans) {
    indexSurfaceTriangles(readShapeGeometry(mesh), from, to, { index: ground, maxCellsPerFace });
  }
  return { region, mapRevision, buildings, trees, fixtures, city, ground };
}

export function uclFixtureAt(x, z, scene = worldState) {
  const nearby = scene.ridingObstacles?.region === 'ucl'
    ? scene.ridingObstacles.fixtures.get(streetCell(x, z))
    : uclFixtures;
  return nearby?.some(lot => closeToBlock(x, z, lot, .28)) ?? false;
}

export function treeBlocks(x, z, margin, scene = worldState) {
  const candidates = scene.ridingObstacles?.region === scene.activeCampus
    ? scene.ridingObstacles.trees.get(streetCell(x, z))
    : treeSites;
  return trunkInCell(candidates, x, z, margin);
}

export function nearestStreet(x, z, skip = null, scene = worldState) {
  if (!scene.indexedRoads) {
    const roads = getCampusProvider(scene.activeCampus)?.getRoads?.() ?? [];
    scene.indexedRoads = indexStreets(roads);
  }
  const candidates = scene.indexedRoads.get(streetCell(x, z)) ?? [];
  let best = Infinity, street = null;
  for (const s of candidates) {
    if (s.path === skip) continue;
    const d = streetGapSquared(s, x, z);
    if (d < best) { best = d; street = s.path; }
  }
  return { distance: Math.sqrt(best), street };
}
