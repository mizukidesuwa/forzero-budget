import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { RIDE_RULES_REVISION } from '../src/data/ride-controls.js';

const [captureArgument, ...extraArguments] = process.argv.slice(2);
const captureFlag = '--capture-from=';
const reference = captureArgument?.startsWith(captureFlag) && captureArgument.slice(captureFlag.length);
const captureCurrentPhysics = captureArgument === '--capture-current-physics';
if (extraArguments.length || (captureArgument && !reference && !captureCurrentPhysics)) {
  throw Error('Usage: node scripts/verify-esm-parity.mjs [--capture-from=<published tag checkout> | --capture-current-physics]');
}

const sourceRoot = reference ? resolve(reference) : fileURLToPath(new URL('..', import.meta.url));
const captureRelease = reference ? readReleaseIdentity(sourceRoot) : null;
const baselinePath = new URL('./fixtures/runtime-baseline.json', import.meta.url);
const baseline = captureRelease ? null : JSON.parse(readFileSync(baselinePath, 'utf8'));
if (baseline) {
  const park = JSON.parse(readFileSync(new URL('./fixtures/shunde-park-3.1.14.json', import.meta.url), 'utf8'));
  Object.assign(baseline.deterministic.batchStats.shunde.shapes, park.shapes);
  Object.assign(baseline.deterministic.batchStats.shunde, park.counts);
  Object.assign(baseline.deterministic.collisionProbes.shunde.grid, park.grid);
  const trees = JSON.parse(readFileSync(new URL('./fixtures/shunde-riding-art.json', import.meta.url), 'utf8'));
  Object.assign(baseline.deterministic.batchStats.shunde.shapes, trees.shapes);
  baseline.deterministic.batchStats.shunde.totalStaticTris = trees.totalStaticTris;
  const ucl = JSON.parse(readFileSync(new URL('./fixtures/ucl-streetscape-3.1.13.json', import.meta.url), 'utf8'));
  Object.assign(baseline.deterministic.batchStats.ucl.shapes, ucl.shapes);
  baseline.deterministic.batchStats.ucl.totalStaticTris = ucl.totalStaticTris;
  Object.assign(baseline.deterministic.batchStats.ucl, ucl.counts);
  Object.assign(baseline.deterministic.collisionProbes.ucl.grid, ucl.grid);
  const architecture = JSON.parse(readFileSync(new URL('./fixtures/campus-architecture-5.json', import.meta.url), 'utf8'));
  for (const campus of ['szu', 'ucl']) {
    const previous = baseline.deterministic.batchStats[campus], current = architecture[campus];
    assert.ok(current.totalStaticTris < previous.totalStaticTris, campus + ' frontage geometry savings');
    Object.assign(previous.shapes, current.shapes);
    previous.totalStaticTris = current.totalStaticTris;
  }
  for (const campus of ['szu', 'ucl', 'shunde']) {
    const previous = baseline.deterministic.batchStats[campus], landscape = architecture.landscapes[campus];
    // Retain the first frontage pass above. Only authored scenery may change.
    assert.ok(landscape.totalStaticTris <= previous.totalStaticTris * 1.05, campus + ' landscape allowance');
    Object.assign(previous.shapes, landscape.shapes);
    if (landscape.counts) Object.assign(previous, landscape.counts);
    if (landscape.grid) Object.assign(baseline.deterministic.collisionProbes[campus].grid, landscape.grid);
    previous.totalStaticTris = landscape.totalStaticTris;
  }
}
const physicsPath = new URL('./fixtures/ride-controls-runtime-v7.json', import.meta.url);
const v6Physics = JSON.parse(readFileSync(new URL('./fixtures/ride-controls-runtime-v6.json', import.meta.url),'utf8'));
const physics = captureRelease || captureCurrentPhysics ? null : JSON.parse(readFileSync(physicsPath, 'utf8'));
const game = await import(pathToFileURL(join(sourceRoot, 'src/test-exports.js')));
const snapshots = {};

function readReleaseIdentity(root) {
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  assert.equal(git('status', '--porcelain'), '', 'Reference release checkout must be clean');
  const commit = git('rev-parse', 'HEAD');
  assert.equal(commit, git('rev-parse', 'refs/tags/v' + version + '^{commit}'), 'Reference HEAD must match the release tag');
  return { version, commit };
}

function compareSnapshot(name, value) {
  if (captureRelease) {
    snapshots[name] = value;
    return;
  }
  assert.deepEqual(value, baseline.deterministic[name], name + ' mismatch vs v' + baseline.version);
}

function comparePhysicsSnapshot(name, value) {
  if (captureRelease || captureCurrentPhysics) {
    snapshots[name] = value;
    return;
  }
  // v8 adds selectable assistance. Standard handling must still replay the v7 inputs exactly.
  assert.equal(physics.rulesRevision, 'ride-controls-v7');
  assert.equal(RIDE_RULES_REVISION, 'ride-controls-v8');
  assert.deepEqual(value, physics[name], name + ' mismatch vs ' + physics.rulesRevision);
}

const round = (n, d = 6) => (Number.isFinite(n) ? Number(n.toFixed(d)) : n);
const roundArr = (arr, d = 6) => Array.from(arr, v => round(v, d));

// Use the same preferences for release capture and local verification.
game.setPreferences({
  soloBudget: 'open',
  weather: 'clear',
  windMode: 'off',
  windSpeed: 0,
  windDir: 0,
  traffic: 'sparse',
  collision: false,
});

// 1. Compare legacy releases separately from each native campus survey.
// The fixture starts with the two retired maps. Keep the original within-map
// order and include every registered course, including unexpected additions.
const archivedOrder = ['szu','ucl','shunde','shunde2','gdut','zzu','whut','yuehai','bloomsbury'];
const allCourses = Object.entries(game.coursesByCampus)
  .sort(([a],[b])=>archivedOrder.indexOf(a)-archivedOrder.indexOf(b))
  .flatMap(([camp, list]) => list.map(c => [camp, c]));
const coursesSummary = allCourses.map(([camp, c]) => ({
  id: c.id,
  name: c.name,
  campus: c.campus ?? camp,
  length: round(c.length, 4),
  gatesCount: c.gates.length,
  gates: c.gates.map(g => ({
    index: g.index,
    name: g.name,
    distance: round(g.distance, 4),
    half: round(g.half, 4),
    minCross: g.minCross !== undefined ? round(g.minCross, 4) : null,
    maxCross: g.maxCross !== undefined ? round(g.maxCross, 4) : null,
    rise: round(g.rise ?? 0, 4),
    p: roundArr(g.p, 4),
  })),
  medalTimes: c.medalTimes,
  benchmarkTime: round(c.benchmark?.time ?? 0, 2),
  stages: c.stages ? c.stages.map(s => ({ name: s.name, from: round(s.from, 4), to: round(s.to, 4) })) : null,
}));
if (captureRelease) compareSnapshot('coursesSummary',coursesSummary);
else {
  const campusCourses = JSON.parse(readFileSync(new URL('./fixtures/campus-courses.json',import.meta.url),'utf8'));
  assert.equal(baseline.deterministic.coursesSummary.length,24);
  assert.equal(campusCourses.length,12);
  for(const id of ['gdut','zzu']) assert.equal(campusCourses.filter(course=>course.campus===id).length,6);
  compareSnapshot('coursesSummary',coursesSummary.slice(0,24));
  const wuhan=JSON.parse(readFileSync(new URL('./fixtures/whut-courses.json',import.meta.url),'utf8'));
  assert.equal(wuhan.length,6);
  assert.ok(wuhan.every(course=>course.campus==='whut'));
  const yuehai=JSON.parse(readFileSync(new URL('./fixtures/yuehai-courses.json',import.meta.url),'utf8'));
  assert.equal(yuehai.length,8);
  assert.ok(yuehai.every(course=>course.campus==='yuehai'));
  const london=JSON.parse(readFileSync(new URL('./fixtures/bloomsbury-courses.json',import.meta.url),'utf8'));
  assert.equal(london.length,12);
  assert.ok(london.every(course=>course.campus==='bloomsbury'));
  assert.deepEqual(coursesSummary.slice(24),[...campusCourses,...wuhan,...yuehai,...london],'Native campus course or checkpoint change');
}

// 2. Verify all 3 campuses static batches, trees, Qingyun LoS, collision probes
const batchStats = {};
const treeSummary = {};
const collisionProbes = {};

const sampleGrid = (xs, zs, step) => {
  let rideTrue = 0, surfaceTrue = 0, waterTrue = 0, buildingTrue = 0, elevSum = 0;
  for (let x = xs[0]; x <= xs[1]; x += step) {
    for (let z = zs[0]; z <= zs[1]; z += step) {
      const r = Boolean(game.safeToRide(x, z, true));
      const s = Boolean(game.surfaceAt(x, z, true));
      const w = Boolean(game.waterHazardAt(x, z));
      const b = Boolean(game.buildingAt(x, z, 0));
      const e = round(game.rideElevation(x, z), 4);
      if (r) rideTrue++;
      if (s) surfaceTrue++;
      if (w) waterTrue++;
      if (b) buildingTrue++;
      elevSum += e;
    }
  }
  return { rideTrue, surfaceTrue, waterTrue, buildingTrue, elevSum: round(elevSum, 3) };
};

for (const c of ['szu', 'ucl', 'shunde']) {
  game.setActiveCampus(c);
  game.buildRidingScene(c);
  const shapes = {
    masonry: game.masonry, scenery: game.scenery, urban: game.urban, foliage: game.foliage,
    road: game.road, pavement: game.pavement, water: game.water, terrain: game.terrain,
  };
  const perShape = {};
  let totalStaticTris = 0;
  for (const [name, s] of Object.entries(shapes)) {
    const tris = s.indices.length / 3;
    const verts = s.vertices.length / 11;
    perShape[name] = { verts, tris };
    if (['masonry', 'scenery', 'urban', 'foliage', 'road', 'pavement', 'water'].includes(name)) {
      totalStaticTris += tris;
    }
  }
  batchStats[c] = {
    shapes: perShape,
    totalStaticTris,
    signs: game.signs.length,
    cityVehicles: game.cityVehicles.length,
    citySolid: game.citySolid.length,
    campusFixtures: game.campusFixtures.length,
    uclFixtures: game.uclFixtures.length,
  };
  treeSummary[c] = {
    count: game.treeSites.length,
    first5: game.treeSites.slice(0, 5).map(t => ({ x: round(t.x, 4), z: round(t.z, 4), r: round(t.r, 4), color: t.color })),
    last5: game.treeSites.slice(-5).map(t => ({ x: round(t.x, 4), z: round(t.z, 4), r: round(t.r, 4), color: t.color })),
    sumX: round(game.treeSites.reduce((a, t) => a + t.x, 0), 3),
    sumZ: round(game.treeSites.reduce((a, t) => a + t.z, 0), 3),
  };
  if (c === 'szu') {
    collisionProbes.szu = {
      grid: sampleGrid([-220, 320], [-260, 260], 20),
      lidePlaza: [game.safeToRide(-122, 16, true), game.surfaceAt(-122, 16, true), game.buildingAt(-122, 16, 0)],
      wenshanWater: [game.waterHazardAt(-104, 164), game.waterHazardAt(-31, 125), game.waterHazardAt(-78, -125.8)],
      dujuanPeak: round(game.rideElevation(32, 138), 4),
      flyoverDeck: game.flyoverAt(0, -245),
    };
  } else if (c === 'ucl') {
    collisionProbes.ucl = {
      grid: sampleGrid([-200, 380], [-140, 540], 20),
      quadCenter: [game.safeToRide(0, 0, true), game.surfaceAt(0, 0, true), game.buildingAt(0, 0, 0)],
      narrowAlley: [game.safeToRide(45, 202, true), game.surfaceAt(45, 202, true)],
    };
  } else if (c === 'shunde') {
    collisionProbes.shunde = {
      grid: sampleGrid([-60, 480], [-220, 260], 20),
      paifang: [game.safeToRide(0, 0, true), game.surfaceAt(0, 0, true), round(game.rideElevation(0, 0), 4)],
      pavilion: [game.safeToRide(168, 45, true), game.waterHazardAt(168, 45)],
      shenbuPeak: round(game.rideElevation(421.5, 106.0), 4),
      qingyunLoS: (() => {
        const triangles = [];
        for (const shape of [game.foliage]) {
          for (let i = 0; i < shape.indices.length; i += 3) {
            const a = shape.indices[i] * 11, b = shape.indices[i + 1] * 11, cc = shape.indices[i + 2] * 11;
            const p0 = [shape.vertices[a], shape.vertices[a + 1], shape.vertices[a + 2]];
            const p1 = [shape.vertices[b], shape.vertices[b + 1], shape.vertices[b + 2]];
            const p2 = [shape.vertices[cc], shape.vertices[cc + 1], shape.vertices[cc + 2]];
            triangles.push({
              a: p0, ab: game.subtract(p1, p0), ac: game.subtract(p2, p0),
              minX: Math.min(p0[0], p1[0], p2[0]), maxX: Math.max(p0[0], p1[0], p2[0]),
              minZ: Math.min(p0[2], p1[2], p2[2]), maxZ: Math.max(p0[2], p1[2], p2[2]),
            });
          }
        }
        const screened = (eye, target) => {
          const ray = game.subtract(target, eye);
          for (const t of triangles) {
            if (t.maxX < Math.min(eye[0], target[0]) || t.minX > Math.max(eye[0], target[0]) ||
                t.maxZ < Math.min(eye[2], target[2]) || t.minZ > Math.max(eye[2], target[2])) continue;
            const h = game.cross(ray, t.ac), det = game.dot(t.ab, h);
            if (Math.abs(det) < 1e-8) continue;
            const edge = game.subtract(eye, t.a), u = game.dot(edge, h) / det;
            if (u < 0 || u > 1) continue;
            const q = game.cross(edge, t.ab), w = game.dot(ray, q) / det;
            if (w < 0 || u + w > 1) continue;
            const hit = game.dot(t.ac, q) / det;
            if (hit > 0 && hit < 1) return true;
          }
          return false;
        };
        const visible = [], partial = [], hidden = [];
        for (let d = 0; d < game.parkPath.length; d += 4) {
          const { p, f, side } = game.courseFrame(game.parkPath, d);
          const eye = game.add(game.add(p, game.scale(f, -8.25)), game.scale(side, 1.24));
          eye[1] += 4.02 + game.parkHeight(p[0], p[2]);
          const [x, z] = game.parkTower;
          if (game.dot(f, game.normalize([x - eye[0], 0, z - eye[2]])) < .84 || Math.hypot(x - eye[0], z - eye[2]) > 200) continue;
          const lower = screened(eye, [x, 18, z]), upper = screened(eye, [x, 34, z]);
          (lower && upper ? hidden : lower || upper ? partial : visible).push(d);
        }
        return { visible, partial, hidden };
      })(),
    };
  }
}

const normalizeJson = (x) => JSON.parse(JSON.stringify(x));
compareSnapshot('batchStats', normalizeJson(batchStats));
compareSnapshot('treeSummary', normalizeJson(treeSummary));
compareSnapshot('collisionProbes', normalizeJson(collisionProbes));

// 3. Fixed-route laps via the shared auto-driver
const driveSrc = readFileSync(join(sourceRoot, 'scripts/lib/drive-path.js'), 'utf8');
const rideTest = vm.runInNewContext(driveSrc + '\nrideTest;', {
  TimeTrial: game.TimeTrial,
  along: game.along,
  clamp: game.clamp,
  subtract: game.subtract,
  plannedSpeed: game.plannedSpeed,
  MAX_SPRINT_SPEED: game.MAX_SPRINT_SPEED,
  medalName: game.medalName,
});

const savedMathRandom = Math.random;
Math.random = game.randomSource(1911);
const lapCourses = [
  ['szu', 'libraries', true, 120],
  ['szu', 'ring', true, 160],
  ['szu', 'dujuan-climb', true, 120],
  ['szu', 'canghai-tech', true, 180],
  ['ucl', 'quad-sprint', true, 120],
  ['ucl', 'square-circuit', true, 180],
  ['shunde', 'qingyun-lake', true, 160],
  ['shunde', 'shenbu-climb', true, 120],
  ['shunde', 'shenbu-descent', true, 120],
];
const laps = {};
for (const [camp, id, spr, sec] of lapCourses) {
  game.setActiveCampus(camp);
  game.buildRidingScene(camp);
  const ev = game.coursesByCampus[camp].find(c => c.id === id);
  const res = rideTest(ev, spr, sec);
  laps[id] = {
    phase: res.phase,
    passed: res.passed,
    elapsed: res.elapsed,
    medal: res.medal,
    deviation: round(res.deviation, 6),
    progress: round(res.progress, 6),
    position: roundArr(res.position, 6),
  };
}
Math.random = savedMathRandom;
if (baseline) {
  const lapGates = runs => Object.fromEntries(Object.entries(runs).map(([id, lap]) => [
    id, { phase: lap.phase, passed: lap.passed, medal: lap.medal, progress: lap.progress },
  ]));
  const reference = lapGates(baseline.deterministic.laps);
  // The v6 stock tyre is faster on gravel. Medal thresholds, gates and lengths stay fixed.
  for (const id of ['shenbu-climb', 'shenbu-descent']) {
    assert.equal(reference[id].medal, '金牌');
    assert.ok(laps[id].elapsed < baseline.deterministic.laps[id].elapsed, id + ' stock gravel improvement');
    reference[id].medal = '紫牌';
  }
  assert.deepEqual(lapGates(laps), reference, 'Current physics preserves reference lap completion');
  assert.deepEqual(lapGates(laps), lapGates(v6Physics.laps), 'All v6 gates and medals are retained');
  for (const [id, lap] of Object.entries(laps)) {
    assert.ok(Math.abs(lap.elapsed / v6Physics.laps[id].elapsed - 1) < .05, id + ' changes by less than 5%');
  }
}
comparePhysicsSnapshot('laps', laps);

// 4. Standalone Node 120 Hz physics trajectories using explicit createWorldQuery(campus)
const stepInputs = (tick) => {
  if (tick < 240) return { gas: true, brake: false, left: false, right: false, sprint: tick >= 120 };
  if (tick < 360) return { gas: true, brake: false, left: true, right: false, sprint: false };
  if (tick < 480) return { gas: true, brake: false, left: false, right: true, sprint: true };
  return { gas: false, brake: true, left: false, right: false, sprint: false };
};
const windVec = game.makeCustomWind(5.0, 1, 'rain');
game.setActiveWeather('rain');

const trajectories = {};
for (const veh of ['bike', 'trail', 'ebike', 'chair']) {
  trajectories[veh] = {};
  for (const [camp, cid] of [['szu', 'ring'], ['shunde', 'shenbu-climb']]) {
    game.setActiveCampus(camp);
    game.buildRidingScene(camp);
    // Deliberately point global activeCampus to a different campus to prove explicit worldQuery isolation!
    game.setActiveCampus(camp === 'szu' ? 'ucl' : 'szu');
    const worldQuery = game.createWorldQuery(camp);
    const ev = game.coursesByCampus[camp].find(c => c.id === cid);
    const rider = game.makeCyclist(ev, game.stockBike, veh, null, worldQuery);
    const checkpoints = [];
    for (let tick = 0; tick < 600; tick++) {
      const inp = stepInputs(tick);
      game.moveCyclist(
        rider,
        inp,
        game.PHYSICS_STEP,
        false,
        game.gustWind(windVec, tick * game.PHYSICS_STEP, 190, 'gust'),
        tick * game.PHYSICS_STEP,
        game.cityVehicles,
        worldQuery,
      );
      if (tick === 119 || tick === 239 || tick === 359 || tick === 479 || tick === 599) {
        checkpoints.push({
          tick,
          pos: roundArr(rider.position, 6),
          speed: round(rider.speed, 6),
          heading: round(rider.heading, 6),
          energy: round(rider.energy, 6),
          travel: round(rider.travel, 6),
          slip: round(rider.slip, 6),
          paved: rider.paved,
          gravel: rider.surfaceKind === 'gravel',
          puddle: Boolean(rider.inPuddle),
          skill: rider.skill ?? '',
        });
      }
    }
    trajectories[veh][cid] = { checkpoints };
  }
}

if (baseline) {
  const beforeBraking = runs => Object.fromEntries(['bike', 'chair'].map(vehicle => [
    vehicle, Object.fromEntries(Object.entries(runs[vehicle]).map(([route, { checkpoints }]) => [
      route, checkpoints.filter(checkpoint => checkpoint.tick < 240),
    ])),
  ]));
  for (const [id, run] of Object.entries(trajectories.ebike)) {
    assert.ok(v6Physics.trajectories.ebike[id].checkpoints.some(p=>p.skill === '超频'));
    assert.ok(run.checkpoints.every(p=>p.skill !== '超频' && p.energy === 1));
  }
  assert.deepEqual(beforeBraking(trajectories), beforeBraking(baseline.deterministic.trajectories),
    'Unchanged bicycle/chair straight-line physics before braking still agrees with the release snapshot');
}
comparePhysicsSnapshot('trajectories', trajectories);

if (captureRelease) {
  console.log(JSON.stringify({ ...captureRelease, deterministic: snapshots }, null, 2));
} else if (captureCurrentPhysics) {
  console.log(JSON.stringify({ rulesRevision: RIDE_RULES_REVISION, ...snapshots }, null, 2));
} else {
  console.log('Runtime parity vs v' + baseline.version + ' (' + baseline.commit.slice(0, 7) +
    '): courses, terrain and pre-braking trajectories passed. Fixed-route laps and full trajectories agree with ' + physics.rulesRevision + '.');
}
