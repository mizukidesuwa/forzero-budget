// @ts-check
import { frontageMaterial as finish, londonBoundaryRail } from '../data/map-assets.js';
import { add, clamp, ROAD_Y, scale } from '../core/math.js';
import { flyoverClearance } from '../data/traffic.js';
import { terrainStepRules } from '../data/surfaces.js';
import { facadeMaterials, mapAuthoringLimits as limits, mapColliderMargin, mapTerrainAppearance } from '../data/map-authoring.js';
import { emitFloweringTree, emitReedClump, emitParkPavilion, emitFrontageCourse, emitBoundaryRail, emitSashWindow, emitCantedBay, emitSteppedGable, createCycleFootbridge, emitCycleFootbridge, emitCampusPortal, emitBarrier, emitParkBench, emitQuarryBlock, emitStreetLamp, emitStreetTreeBed } from './assets/index.js';
import {
  addLampSite, along, courseFrame, foliage, campusFootprint, closeToBlock, emitTerrain, indexStreets, joinTrack,
  makeCourse, nearestPathSpot, ribbon, road, scenery, street, streetCell, streetGapSquared,
} from './geometry.js';
import { MapPackageError } from './map-package-format.js';
import { courseDeckRiseAt } from './query.js';

/** @typedef {import('./map-package-format.js').MapPackage} MapPackage */
/** @typedef {import('./map-package-format.js').MapAsset} MapAsset */
/** @typedef {import('./map-package-format.js').MapSpawn} MapSpawn */
/** @typedef {ReturnType<typeof street>} RoadPath */
/** @typedef {{scenery: Pick<typeof scenery, 'box' | 'quad' | 'tube' | 'triangle'>, foliage: Pick<typeof foliage, 'ellipsoid'|'tube'|'triangle'>, footprint?: (x: number, z: number, width: number, depth: number, yaw: number, height: number) => void, lamp?: (position: number[]) => void}} MapAssetSinks */

/** @param {MapAsset} spec @param {MapAssetSinks} sinks */
function emitMapAsset(spec, sinks) {
  switch (spec.id) {
    case 'sash-window': return emitSashWindow({...spec,...facadeMaterials},{masonry:sinks.scenery});
    case 'canted-bay': return emitCantedBay({...spec,...facadeMaterials,projection:Math.min(1.5,spec.width*.2)},{masonry:sinks.scenery});
    case 'stepped-gable': return emitSteppedGable({...spec,...facadeMaterials},{masonry:sinks.scenery});
    case 'boundary-rail': {
      const {x,z,width,yaw}=spec, dx=Math.cos(yaw)*width/2,dz=-Math.sin(yaw)*width/2;
      sinks.footprint?.(x,z,width,.39,yaw,londonBoundaryRail.height);
      return emitBoundaryRail({from:[x-dx,z-dz],to:[x+dx,z+dz],style:londonBoundaryRail,endPost:true},sinks);
    }
    case 'flowering-tree':
      sinks.footprint?.(spec.x, spec.z, .46, .46, 0, 2.4);
      return emitFloweringTree({ ...spec, y: 0, size: 1 }, sinks);
    case 'reed-clump': return emitReedClump({ ...spec, y: -.08 }, sinks);
    case 'park-pavilion': return emitParkPavilion(spec, sinks);
    case 'campus-portal': return emitCampusPortal(spec,sinks);
    case 'tree-planter': return emitStreetTreeBed(spec,sinks);
    case 'barrier': return emitBarrier(spec, sinks);
    case 'quarry-block': return emitQuarryBlock(spec, sinks);
    case 'park-bench': return emitParkBench(spec, sinks);
    case 'street-lamp': return emitStreetLamp({ ...spec, direction: [Math.cos(spec.yaw), 0, -Math.sin(spec.yaw)] }, sinks);
  }
}

/** @param {MapPackage} pack */
export function createMapPackageScene(pack) {
  const { bounds, terrain, roads, courses, spawn, resetPoints, assets, courierSites = [], water: ponds = [], cliffs = [] } = pack;
  const { minX, maxX, minZ, maxZ } = bounds;
  const { rows, columns, heights, color } = terrain;
  const dx = (maxX - minX) / (columns - 1), dz = (maxZ - minZ) / (rows - 1);
  /** @param {number} column @param {number} row */
  const height = (column, row) => heights[row * columns + column];

  /** @param {number} x @param {number} z */
  function rideElevation(x, z) {
    const gx = clamp((x - minX) / dx, 0, columns - 1), gz = clamp((z - minZ) / dz, 0, rows - 1);
    const column = Math.min(columns - 2, Math.floor(gx)), row = Math.min(rows - 2, Math.floor(gz));
    const u = gx - column, v = gz - row;
    const a = height(column, row), b = height(column + 1, row);
    const c = height(column + 1, row + 1), d = height(column, row + 1);
    return u >= v ? a + u * (b - a) + v * (c - b) : a + v * (d - a) + u * (c - d);
  }

  /** @param {number} x @param {number} z */
  const inside = (x, z) => x >= minX && x <= maxX && z >= minZ && z <= maxZ;
  const belowBoundary = Math.min(...heights) - ROAD_Y;
  const lanes = roads.map(spec => ({ ...spec, path: street(spec.points, spec.halfWidth) }));
  if (lanes.reduce((sum, lane) => sum + lane.path.length, 0) > limits.roadMeters) throw new MapPackageError('roads', 'total paved and gravel length exceeds ' + limits.roadMeters + ' m');
  for (const lane of lanes) {
    if (lane.path.rows.some((/** @type {{ p: number[] }} */ { p: [x, , z] }) => !inside(x, z))) throw new MapPackageError(lane.id, 'smoothed road leaves map bounds');
  }
  const paths = lanes.map(lane => lane.path);
  const laneById = new Map(lanes.map(lane => [lane.id, lane]));
  const streetIndex = indexStreets(paths);
  const terrainSurface = new Map(lanes.map(lane => [lane.path, lane.surface]));
  const assetsAtHeight = assets.map(spec => ({ spec, y: rideElevation(spec.x, spec.z) }));
  /** @type {ReturnType<typeof campusFootprint>[]} */
  const footprints = [];
  /** @type {Map<ReturnType<typeof campusFootprint>, ReturnType<typeof createCycleFootbridge>>} */
  const pierBridges = new Map();
  const bridges = assets.flatMap(spec => spec.id === 'cycle-footbridge' ? [createCycleFootbridge(spec,rideElevation)] : []);
  for(const bridge of bridges) {
    for(const side of [-1,1]) for(const v of [-bridge.w,bridge.run+4]) {
      const [x,,z]=bridge.point(side*(bridge.half+bridge.w),0,v);
      if(!inside(x,z)) throw new MapPackageError('cycle-footbridge','place both ramps within the map bounds');
    }
    for (const pier of bridge.piers) {
      const footprint = campusFootprint(pier.x, pier.z, pier.width, pier.depth, bridge.yaw, pier.high);
      footprints.push(footprint);
      pierBridges.set(footprint, bridge);
    }
  }
  /** @param {number} x @param {number} z */
  function flyoverAt(x,z) {
    for(const bridge of bridges){const y=bridge.deckAt(x,z);if(y!==null)return y;}
    return null;
  }
  const surfaces = { flyoverAt, rideElevation };
  for (const { spec, y } of assetsAtHeight) {
    if (!spec.collides) continue;
    emitMapAsset(spec, {
      scenery: { box() {}, quad() {}, tube() {}, triangle() {} },
      foliage: { ellipsoid() {}, tube() {}, triangle() {} },
      footprint: (x, z, w, depth, yaw, top) => footprints.push(campusFootprint(x, z, w, depth, yaw, y + top)),
    });
  }

  /** @param {number} x @param {number} z @param {number} [margin] @param {number} [y] */
  const buildingAt = (x, z, margin = .38, y = rideElevation(x, z)) =>
    footprints.find(lot => {
      if ((lot.height ?? Infinity) + .2 < y || !closeToBlock(x, z, lot, margin)) return false;
      const deck = pierBridges.get(lot)?.deckAt(x, z);
      return deck == null || y < deck - flyoverClearance.deckTolerance;
    }) ?? null;
  /** @param {import('../data/maps.cjs').MapBounds} box @param {number} x @param {number} z */
  const contains = (box, x, z) => x >= box.minX && x <= box.maxX && z >= box.minZ && z <= box.maxZ;
  /** @param {number} x @param {number} z @param {number | null} [deck] */
  const waterHazardAt = (x, z, deck = null) => ponds.some(pond => contains(pond, x, z) &&
    rideElevation(x, z) < pond.level && (deck === null || deck <= pond.level));
  /** @param {number} x @param {number} z @param {number} [_y] @param {number | null} [deck] */
  const cliffHazardAt = (x, z, _y = 0, deck = null) => !inside(x, z) ||
    ((deck === null || deck <= rideElevation(x, z) + flyoverClearance.accessHeight) &&
      cliffs.some(region => contains(region, x, z)));
  /** @param {number} x @param {number} z */
  const safeToRide = (x, z, _exploring = false, skipHazard = false) => inside(x, z) &&
    !buildingAt(x, z, mapColliderMargin) && (skipHazard || (!waterHazardAt(x, z) && !cliffHazardAt(x, z)));

  /** @param {number} x @param {number} z @returns {'paved' | 'gravel' | 'grass'} */
  function surfaceKindAt(x, z) {
    let closest = Infinity;
    /** @type {'paved' | 'gravel' | 'grass'} */
    let surface = 'grass';
    for (const segment of streetIndex.get(streetCell(x, z)) ?? []) {
      const distance = streetGapSquared(segment, x, z);
      if (distance > segment.path.width ** 2 || distance >= closest) continue;
      closest = distance;
      surface = terrainSurface.get(segment.path) ?? 'grass';
    }
    return surface === 'grass' && bridges.some(bridge=>bridge.landingAt(x,z)) ? 'paved' : surface;
  }

  /** @param {MapSpawn} item @param {string} path */
  function spawnLocation(item, path) {
    const [x, z] = item.point;
    if (!safeToRide(x, z) || surfaceKindAt(x, z) === 'grass') throw new MapPackageError(path, 'place this point on an open road surface');
    return { p: [x, rideElevation(x, z) + ROAD_Y, z], heading: item.heading };
  }
  const arrival = spawnLocation(spawn, 'spawn');
  const recovery = [arrival, ...resetPoints.map((item, i) => spawnLocation(item, 'resetPoints[' + i + ']'))];

  /** @param {number} x @param {number} z */
  function nearestSafeRoad(x, z) {
    const nearest = nearestPathSpot(paths, x, z, rideElevation);
    if (nearest && safeToRide(nearest.p[0], nearest.p[2])) return nearest;
    return recovery.reduce((best, item) => Math.hypot(x - item.p[0], z - item.p[2]) < Math.hypot(x - best.p[0], z - best.p[2]) ? item : best);
  }

  const events = courses.map(course => {
    const sections = course.sections.map(part => {
      const lane = laneById.get(part.road);
      if (!lane) throw new MapPackageError(course.id, 'unknown road ' + part.road);
      return { path: lane.path, start: part.start * lane.path.length, end: part.end * lane.path.length };
    });
    const totalLength = sections.reduce((sum, part) => sum + Math.abs(part.end - part.start), 0);
    if (totalLength > limits.maxCourseLength) throw new MapPackageError(course.id, 'course exceeds ' + limits.maxCourseLength + ' m');
    for (let i = 1; i < sections.length; i++) {
      const previous = sections[i - 1], current = sections[i];
      const a = along(previous.path, previous.end), b = along(current.path, current.start);
      if (Math.hypot(a[0] - b[0], a[2] - b[2]) > limits.sectionConnection) {
        throw new MapPackageError(course.id + '.sections[' + i + ']', 'section endpoints do not connect within ' + limits.sectionConnection + ' m');
      }
    }
    const path = joinTrack(sections, []);
    if (path.length < limits.minCourseLength) throw new MapPackageError(course.id, 'course requires at least ' + limits.minCourseLength + ' m');
    if (course.flyover) {
      const { probeSpacing, maxStepUp } = terrainStepRules;
      let lastHeight = null, hasRaisedDeck = false;
      for (let i = 0, count = Math.ceil(path.length / probeSpacing); i <= count; i++) {
        const point = along(path, path.length * i / count);
        const [x, , z] = point;
        const rise = courseDeckRiseAt(surfaces, point, course);
        const y = rideElevation(x, z) + ROAD_Y + rise, deck = flyoverAt(x, z);
        if (cliffHazardAt(x, z, y, deck) || waterHazardAt(x, z, deck) || buildingAt(x, z, mapColliderMargin, y) ||
            (lastHeight !== null && Math.abs(y - lastHeight) > maxStepUp)) {
          throw new MapPackageError(course.id, 'deck course must follow connected ramps and clear all obstacles');
        }
        hasRaisedDeck ||= rise > maxStepUp;
        lastHeight = y;
      }
      if (!hasRaisedDeck) throw new MapPackageError(course.id, 'deck course must use a raised bridge');
    } else if (path.rows.some((/** @type {{ p: number[] }} */ { p: [x, , z] }) => !safeToRide(x, z))) {
      throw new MapPackageError(course.id, 'course centerline crosses an obstacle or map boundary');
    }
    for (let i = 1; i < course.gates.length; i++) {
      if ((course.gates[i].at - course.gates[i - 1].at) * path.length < limits.minGateSpacing) {
        throw new MapPackageError(course.id + '.gates[' + i + ']', 'timing gates must be at least ' + limits.minGateSpacing + ' m apart');
      }
    }
    const event = makeCourse(course.id, course.name, course.description, path,
      course.gates.map(gate => [gate.at, gate.name, gate.halfWidth]), path.length,
      { campus: pack.id, mapRevision: pack.mapRevision, flyover: course.flyover, surfaces, bounds });
    /** @param {readonly number[]} origin @param {readonly number[]} forwardTangent */
    const safeStartApproach = (origin, forwardTangent) => {
      for (const backOffset of [1.6, 5.2]) {
        const [x, , z] = add(origin, scale(forwardTangent, -backOffset));
        const deck = course.flyover ? flyoverAt(x, z) : null;
        const ok = inside(x, z) && (deck === null
          ? safeToRide(x, z) && surfaceKindAt(x, z) !== 'grass'
          : !waterHazardAt(x, z, deck) && !cliffHazardAt(x, z, deck, deck) && !buildingAt(x, z, mapColliderMargin, deck));
        if (!ok) return false;
      }
      return true;
    };
    const firstFrame = courseFrame(path, 0);
    if (!safeStartApproach(firstFrame.p, firstFrame.f)) {
      throw new MapPackageError(course.id, 'allow room for a paved or gravel start approach');
    }
    const lastFrame = courseFrame(path, path.length);
    return Object.assign(event, {
      supportsReverse: safeStartApproach(lastFrame.p, scale(lastFrame.f, -1)),
    });
  });

  const eventById = new Map(events.map(event => [event.id, event]));
  for (const [i, site] of courierSites.entries()) {
    const gate = eventById.get(site.courseId)?.gates[site.gateIndex];
    if (!gate || gate.rise > flyoverClearance.accessHeight || !safeToRide(gate.p[0], gate.p[2]) || surfaceKindAt(gate.p[0], gate.p[2]) === 'grass') {
      throw new MapPackageError('courierSites[' + i + '].gateIndex', 'use an open paved or gravel ground-level gate');
    }
  }

  function buildScene() {
    for (const { minX, minZ, maxX, maxZ, level } of ponds) {
      scenery.quad([minX, level, minZ], [minX, level, maxZ], [maxX, level, maxZ], [maxX, level, minZ], mapTerrainAppearance.water);
    }
    emitTerrain(mesh => {
      for (let row = 0; row < rows - 1; row++) for (let column = 0; column < columns - 1; column++) {
        const x = minX + column * dx, z = minZ + row * dz;
        const a = [x, height(column, row), z], b = [x + dx, height(column + 1, row), z];
        const c = [x + dx, height(column + 1, row + 1), z + dz], d = [x, height(column, row + 1), z + dz];
        mesh.quad(a, d, c, b, color);
      }
    });
    const roadSurface = {
      /** @param {number[]} a @param {number[]} b @param {number[]} c @param {number[]} d @param {string} color */
      quad(a, b, c, d, color) {
        const withHeight = (/** @type {number[]} */ [x, y, z]) => [x, y + rideElevation(x, z), z];
        road.quad(withHeight(a), withHeight(b), withHeight(c), withHeight(d), color);
      },
    };
    for (const lane of lanes) ribbon(roadSurface, lane.path, -lane.halfWidth, lane.halfWidth, ROAD_Y,
      mapTerrainAppearance[lane.surface], 0, lane.path.length);
    for(const bridge of bridges) emitCycleFootbridge(bridge,{scenery});
    for (const { spec, y } of assetsAtHeight) {
      /** @param {number[]} p */
      const lift = ([x, base, z]) => [x, y + base, z];
      if(spec.id==='street-frontage') {
        const {x,z,yaw,width,height}=spec,c=Math.cos(yaw),s=Math.sin(yaw);
        const face={normal:[s,0,c],point:(/** @type {number} */ u,/** @type {number} */ h,/** @type {number} */ v)=>
          [x+u*c+v*s,h+y+spec.y,z-u*s+v*c]};
        const {family,color}={brick:{family:finish.sash,color:'#a07863'},stone:{family:finish.stone,color:'#c4b8a1'},
          steel:{family:finish.steel,color:'#aaa89d'}}[spec.finish];
        emitFrontageCourse({face,left:-width/2,right:width/2,base:0,top:height,bays:Math.max(1,Math.round(width/2.8)),
          floors:Math.max(1,Math.round(height/3.15)),family,color,offset:0},{masonry:scenery});
        continue;
      }
      emitMapAsset(spec, {
        lamp: position => addLampSite(lift(position)),
        foliage: {
          ellipsoid(p,r,color,lon,lat,roll,yaw) { foliage.ellipsoid(lift(p),r,color,lon,lat,roll,yaw); },
          tube(a,b,r1,r2,color,sides,capped) { foliage.tube(lift(a),lift(b),r1,r2,color,sides,capped); },
          triangle(a,b,c,color,normal) { foliage.triangle(lift(a),lift(b),lift(c),color,normal); },
        },
        scenery: {
          box(center, size, color, yaw) { scenery.box(lift(center), size, color, yaw); },
          triangle(a,b,c,color,normal) { scenery.triangle(lift(a),lift(b),lift(c),color,normal); },
          quad(a, b, c, d, color, normal) { scenery.quad(lift(a), lift(b), lift(c), lift(d), color, normal); },
          tube(a, b, r1, r2, color, sides, capped) { scenery.tube(lift(a), lift(b), r1, r2, color, sides, capped); },
        },
      });
    }
  }

  return {
    arrival,
    events,
    authoring: { lanes, footprints, bridges },
    provider: {
      buildScene, getCourses: () => events, getReplayPaths: () => paths, getBuildings: () => footprints,
      getSpawnPoints: () => recovery.map(({ p, heading }, i) => ({ position: p, heading, name: i ? '复位点 ' + i : pack.station })),
      buildingAt, safeToRide, surfaceKindAt, flyoverAt, courierSites, waterHazardAt, cliffHazardAt,
      rivalLineAt: (/** @type {number} */ x, /** @type {number} */ z, /** @type {boolean} */ followsDeck) => {
        const deck = followsDeck ? flyoverAt(x, z) : null;
        return deck === null ? !followsDeck && safeToRide(x, z) :
          !waterHazardAt(x, z, deck) && !cliffHazardAt(x, z, deck, deck) && !buildingAt(x, z, mapColliderMargin, deck);
      },
      surfaceAt: (/** @type {number} */ x, /** @type {number} */ z) => surfaceKindAt(x, z) === 'paved',
      // The rectangular map ends at the terrain edge. A sloping edge must
      // still trigger recovery when crossed in an uphill direction.
      rideElevation: (/** @type {number} */ x, /** @type {number} */ z) => inside(x, z) ? rideElevation(x, z) : belowBoundary,
      raiseMesh: (/** @type {{vertices: number[]}} */ { vertices }) => {
        for (let i = 0; i < vertices.length; i += 11) vertices[i + 1] += rideElevation(vertices[i], vertices[i + 2]);
      },
      terrainMeshHeight: (/** @type {number} */ x, /** @type {number} */ z) => inside(x, z) ? rideElevation(x, z) : null,
      nearestSafeRoad,
      riderGrade: (/** @type {number[]} */ [x, y, z], /** @type {number} */ heading) => {
        const a = Math.cos(heading) * .5, b = Math.sin(heading) * .5;
        const deck=flyoverAt(x,z);
        if(deck!==null && Math.abs(deck-y)<=flyoverClearance.deckTolerance)
          return (flyoverAt(x+a,z+b)??deck)-(flyoverAt(x-a,z-b)??deck);
        return rideElevation(x + a, z + b) - rideElevation(x - a, z - b);
      },
    },
  };
}
