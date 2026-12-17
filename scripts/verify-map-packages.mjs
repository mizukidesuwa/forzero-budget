import { createMapPackageScene } from '../src/world/map-package-scene.js';
import { readRaceEnvironmentKey } from '../src/race/environment-key.js';
import { deckFixture, deliveryStory } from './fixtures/deck-contract.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { rideCourse } from './lib/drive-course.mjs';
import { CampusCourier, courierLandmarkAt } from '../src/race/courier.js';
import { loadStoryPackage } from '../src/race/story-package.js';
import { verifyCycleCrossing } from './lib/verify-cycle-crossing.mjs';
import { createCycleFootbridge, emitSashWindow, emitCantedBay, emitSteppedGable } from '../src/world/assets/index.js';
import { facadeMaterials } from '../src/data/map-authoring.js';
import { Shape } from '../src/core/shape.js';
import { scenery } from '../src/world/geometry.js';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { inflateRawSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { createRideServer, loadStaticAssets } from '../server/server.mjs';
import { mapAssetDefinitions } from '../src/data/map-authoring.js';
import { mapDefinition } from '../src/data/maps.js';
import { LEGACY_RIDE_RULES_REVISION, RIDE_RULES_REVISION } from '../src/data/ride-controls.js';
import { getCourseVariant } from '../src/race/course-variants.js';
import { crossesRaceLine, courseMedalThresholds } from '../src/race/records.js';
import { replayFromArchivedGhost } from '../src/replay/ghost-replay.js';
import { open as openReplay } from '../src/replay/replay-player.js';
import { getStorage } from '../src/core/state.js';
import { courseDecor, disposeRidingScene, uploadRidingScene } from '../src/render/scene-upload.js';
import { groundCoverPixels } from '../src/render/ground-cover.js';
import { readShapeGeometry } from '../src/core/shape.js';
import { applySaveSnapshot } from '../src/ui/save-sync.js';
import {
  ROAD_Y, TimeTrial, buildRidingScene, checkpointRecordKey, coursesByCampus, createWorldQuery, getCampusProvider, meshCells, resolveMap, resolveRouteRef,
  road, setActiveCampus, setStorage, terrain, treeSites, water, worldShapes,
} from '../src/test-exports.js';
import {
  beginMapPackageEdit, exportMapPackage, installMapPackage, installedMapPackageContent, installedMapPackagesKey, listInstalledMapPackages,
  refreshInstalledMapRevisions, registerBundledMapPackage, releaseDeferredMapPackages, releaseRoomMapPackages, selectRoomMapPackage,
  restoreInstalledMapPackages, uninstallMapPackage,
} from '../src/world/map-packages.js';
import { MapPackageError, parseMapPackage } from '../src/world/map-package-format.js';
import { buildIdentity, checkBuildFile, readBuildManifest, releaseMapDirectory, releaseMapPacks } from './build-manifest.mjs';
import { isSoftwareRenderer, openTestBrowser } from './browser-runner.mjs';

const root = resolve(import.meta.dirname, '..');
const buildDir = resolve(process.env.FORZERO_BUILD_DIR ?? join(root, 'dist-v2'));
const pkg = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
const build = buildIdentity(pkg);
const filename = 'forzero-map-author-kit-' + build.id + '.zip';
const buildKit = () => {
  const result = spawnSync(process.execPath, ['scripts/build-map-author-kit.mjs', '--out=' + buildDir], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return readFile(join(buildDir, filename));
};
const archive = await buildKit();
assert.deepEqual(await buildKit(), archive, 'author kits must be reproducible');
const files = new Map();
for (let at = 0; archive.readUInt32LE(at) === 0x04034b50;) {
  const bytes = archive.readUInt32LE(at + 18);
  const end = at + 30 + archive.readUInt16LE(at + 26);
  const path = archive.toString('utf8', at + 30, end);
  const inflated = inflateRawSync(archive.subarray(end, end + bytes));
  assert.equal(inflated.length, archive.readUInt32LE(at + 22));
  assert.ok(!files.has(path), 'duplicate ZIP member: ' + path);
  files.set(path, inflated.toString('utf8'));
  at = end + bytes;
}
assert.equal(JSON.parse(files.get('MAP-KIT.json')).gameVersion, build.id);
assert.deepEqual(JSON.parse(files.get('ASSETS.json')).assets, mapAssetDefinitions);
assert.match(files.get('ASSETS.md'), /collides/);
assert.match(files.get('map-editor.html'), /id="asset-catalog"/);
assert.doesNotMatch(files.get('map-editor.html'), /<script[^>]+src=/i);
for (const { source } of Object.values(mapAssetDefinitions)) {
  assert.equal(files.get(source), await readFile(resolve(root, source), 'utf8'));
}
assert.equal(files.get('src/core/math.js'), await readFile(resolve(root, 'src/core/math.js'), 'utf8'));
const uniqueEmitterSources = [...new Set(Object.values(mapAssetDefinitions).map(asset => asset.source))];
assert.equal(uniqueEmitterSources.length, 14, 'Expected 14 distinct asset emitter modules');
assert.ok(uniqueEmitterSources.includes('src/world/assets/campus-architecture.js'));
const kitSmokeDir = await mkdtemp(join(tmpdir(), 'forzero-kit-smoke-'));
try {
  for (const [entryPath, content] of files) {
    const dest = join(kitSmokeDir, entryPath);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, content, 'utf8');
  }
  for (const source of uniqueEmitterSources) {
    const imported = await import(pathToFileURL(join(kitSmokeDir, source)).href);
    assert.ok(Object.keys(imported).length > 0, `Empty export in extracted author kit module ${source}`);
  }
} finally {
  await rm(kitSmokeDir, { recursive: true, force: true });
}

const content = name => readFile(resolve(root, 'scripts/fixtures', name), 'utf8');
assert.match(files.get('README.md'),/制作配套剧情/);
assert.ok(![...files.keys()].some(file=>file.includes('visit-contract')));
for(const path of ['src/ui/phone/shell.js','src/ui/phone/ride-apps.js']){
  assert.equal(files.get(path),await readFile(resolve(root,path),'utf8'));
}
const harborText = await content('harbor-ugc.json');
const crossingText = await content('cycle-crossing-ugc.json');
for (const name of files.keys()) {
  if (name.endsWith('.json') && !['MAP-KIT.json','ASSETS.json','package.json'].includes(name)) {
    assert.ok(releaseMapPacks.includes(name), 'Undeclared test content in author kit: ' + name);
  }
}
const sample = JSON.parse(harborText);
const name = sample.name;
const v2 = structuredClone(sample);
v2.mapRevision = '2';
v2.roads.find(road => road.surface === 'gravel').surface = 'paved';
v2.rotation = Math.PI / 2;
v2.terrain.heights = v2.terrain.heights.map(height => height + 2);
v2.assets[0].x = 205;
const unknownAsset = structuredClone(sample);
unknownAsset.assets[0].id = 'unknown-gate-model';
const incompatible = { ...sample, schemaVersion: 99 };
const conflicted = structuredClone(sample);
conflicted.assets[0].width += 1;

const saved = new Map();
setStorage({ getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) });
assert.throws(() => installMapPackage(JSON.stringify(unknownAsset)), /assets\[0\].id: unknown public asset unknown-gate-model/);
assert.throws(() => installMapPackage(JSON.stringify(incompatible)), /requires forzero-map version 1/);
assert.throws(() => installMapPackage(JSON.stringify({ ...sample, id: 'szu' })), /installed game map/);
assert.equal(saved.size, 0);
assert.equal(installMapPackage(harborText).mapRevision, '1');
const oldState = saved.get(installedMapPackagesKey);
assert.throws(() => installMapPackage(JSON.stringify(conflicted)), /revision is already installed/);
assert.equal(saved.get(installedMapPackagesKey), oldState);
setActiveCampus('harbor');
buildRidingScene('harbor');
let query = createWorldQuery('harbor');
assert.ok(query.buildingAt(190, 0));
assert.equal(query.buildingAt(75, -8), null, 'visual barrier must not register a footprint');
assert.equal(query.surfaceKindAt(224, 12), 'gravel');
assert.equal(query.surfaceKindAt(80, 0), 'paved');
assert.equal(query.rideElevation(50, 0), query.terrainMeshHeight(50, 0));
assert.ok(query.cliffHazardAt(40, 23));
const recovery = query.nearestSafeRoad(40, 23);
assert.ok(query.safeToRide(recovery.p[0], recovery.p[2]));
assert.ok(query.surfaceAt(recovery.p[0], recovery.p[2]));
const triangles = worldShapes.reduce((sum, shape) => sum + shape.indices.length / 3, 0);
const cells = meshCells({ Mesh: class {} }, worldShapes).length;
const budget = JSON.parse(await readFile(new URL('./fixtures/map-author-budget.json', import.meta.url), 'utf8'));
assert.deepEqual(JSON.parse(files.get('MAP-KIT.json')).examplePerformanceBudget, budget);
assert.ok(triangles <= budget.maxTriangles, 'triangle budget for authored Harbor');
assert.ok(cells <= budget.maxMeshCells, 'mesh budget for authored Harbor');
const firstCourse = coursesByCampus.harbor[0];
const key = checkpointRecordKey(firstCourse, 'bike');
const oldView = resolveMap('harbor', '1');
const oldQuery = createWorldQuery('harbor', '1');
const oldHeight = query.rideElevation(50, 0);
assert.equal(installMapPackage(JSON.stringify(v2)).deferred, true);
assert.equal(mapDefinition('harbor').mapRevision, '1');
assert.ok(query.buildingAt(190, 0));
setActiveCampus('szu');
refreshInstalledMapRevisions();
assert.equal(mapDefinition('harbor').mapRevision, '2');
assert.notEqual(checkpointRecordKey(coursesByCampus.harbor[0], 'bike'), key);
restoreInstalledMapPackages();
assert.equal(resolveRouteRef('R1.harbor.f.harbor-straight.forward.1', { mapRevision: '1' }).event, firstCourse);
assert.equal(oldView.rideElevation(50, 0), oldHeight);
setActiveCampus('harbor');
buildRidingScene('harbor');
query = createWorldQuery('harbor');
assert.ok(!query.buildingAt(190, 0) && query.buildingAt(205, 0));
assert.equal(query.rideElevation(50, 0), oldView.rideElevation(50, 0) + 2);
assert.equal(oldQuery.mapRevision, '1');
assert.equal(oldQuery.rideElevation(50, 0), oldHeight);
assert.equal(oldQuery.terrainMeshHeight(50, 0), oldHeight);
assert.equal(query.terrainMeshHeight(50, 0), oldHeight + 2);
assert.equal(oldQuery.onCampusGround([50, 1, 0])[1], oldHeight + 1);
assert.equal(oldQuery.courseGround(firstCourse, [50, 1, 0])[1], oldHeight + 1);
assert.equal(oldQuery.surfaceKindAt(224, 12), 'gravel');
assert.equal(query.surfaceKindAt(224, 12), 'paved');
assert.ok(!oldQuery.safeToRide(190, 0) && query.safeToRide(190, 0));
assert.ok(oldQuery.buildingAt(190, 0) && !oldQuery.buildingAt(205, 0));
const unavailableQuery = createWorldQuery('harbor', 'missing');
assert.equal(unavailableQuery.available, false);
assert.equal(unavailableQuery.surfaceAt(80, 0), false);
assert.equal(unavailableQuery.terrainMeshHeight(50, 0), null);
assert.equal(unavailableQuery.buildingAt(205, 0), null);
assert.notDeepEqual(oldView.projection(360, 160).project([80, 0, 0]), resolveMap('harbor', '2').projection(360, 160).project([80, 0, 0]));
console.log('Author kit and loaded map passed: ' + triangles + ' triangles, ' + cells + ' mesh cells, separate revisions and checked imports.');

const handoffText = await readFile(new URL('./fixtures/riverworks-ugc.json', import.meta.url), 'utf8');
const handoff = JSON.parse(handoffText);
assert.equal(installMapPackage(handoffText).id, handoff.id);
setActiveCampus(handoff.id);
buildRidingScene(handoff.id);
const handoffTriangles = worldShapes.reduce((sum, shape) => sum + shape.indices.length / 3, 0);
const handoffCells = meshCells({ Mesh: class {} }, worldShapes).length;
assert.ok(handoffTriangles <= budget.maxTriangles && handoffCells <= budget.maxMeshCells);
assert.ok(createWorldQuery(handoff.id).buildingAt(24, 25));

// Exercise the same catalogue, import and terrain transform that an author uses.
const frontage = { ...sample, id: 'frontage-test', assetVersion: 4, assets: [] };
const emitters = { 'sash-window': emitSashWindow, 'canted-bay': emitCantedBay, 'stepped-gable': emitSteppedGable };
for (const [index, id] of Object.keys(emitters).entries()) {
  const asset = { id, x: 40 + index * 45, z: 12, y: 4, width: 3, height: 2, yaw: Math.PI / 2 };
  for (const [overrides, pattern] of [[{ height: -1 }, /height/], [{ collides: true }, /expected false/]]) {
    assert.throws(() => parseMapPackage(JSON.stringify({ ...frontage, assets: [{ ...asset, ...overrides }] })), pattern);
  }
  assert.throws(() => parseMapPackage(JSON.stringify({ ...frontage, assetVersion: 3, assets: [asset] })), /version 4/);
  frontage.assets.push(asset);
}
installMapPackage(JSON.stringify(frontage));
setActiveCampus(frontage.id);
buildRidingScene(frontage.id);
const frontageQuery = createWorldQuery(frontage.id);
const expectedPositions = [];
for (const asset of frontage.assets) {
  const ground = frontageQuery.rideElevation(asset.x, asset.z);
  assert.ok(ground > 0);
  assert.equal(frontageQuery.buildingAt(asset.x, asset.z), null);
  const mesh = new Shape();
  emitters[asset.id]({ ...asset, ...facadeMaterials, x: 0, y: 0, z: 0, yaw: 0, projection: .6 }, { masonry: mesh });
  for (let i = 0; i < mesh.vertices.length; i += 11) {
    const [x, y, z] = mesh.vertices.slice(i, i + 3);
    expectedPositions.push(asset.x + z, ground + asset.y + y, asset.z - x);
  }
}
assert.equal(scenery.vertices.length / 11, expectedPositions.length / 3);
for (let i = 0; i < expectedPositions.length; i++) {
  const actual = scenery.vertices[Math.floor(i / 3) * 11 + i % 3];
  // Shape.box uses a Float32 placement matrix. Allow one ULP at the largest test coordinate.
  assert.ok(Math.abs(actual - expectedPositions[i]) <= 2 ** -16,
    `Imported facade coordinate ${i}: expected ${expectedPositions[i]}, rendered ${actual}`);
}

const wall={id:'street-frontage',x:50,z:12,y:3,width:10,height:9,yaw:Math.PI/2,finish:'steel'};
const rail={id:'boundary-rail',x:88,z:12,width:12,yaw:Math.PI/2};
const streetKit={...sample,id:'street-kit-test',assetVersion:5,assets:[wall,rail]};
for(const item of streetKit.assets) {
  assert.throws(()=>parseMapPackage(JSON.stringify({...streetKit,assetVersion:4,assets:[item]})),/version 5/);
}
assert.throws(()=>parseMapPackage(JSON.stringify({...streetKit,assets:[{...wall,finish:'missing'}]})),/finish/);
assert.throws(()=>parseMapPackage(JSON.stringify({...streetKit,assets:[{...rail,collides:false}]})),/collides/);
installMapPackage(JSON.stringify(streetKit));
setActiveCampus(streetKit.id);
buildRidingScene(streetKit.id);
const streetQuery=createWorldQuery(streetKit.id);
assert.equal(streetQuery.buildingAt(50,12),null);
for(const z of [7,12,17]) assert.ok(streetQuery.buildingAt(88,z));
assert.equal(streetQuery.buildingAt(89.5,12),null);
const raised=streetQuery.rideElevation(50,12)+3;
assert.deepEqual(scenery.vertices.slice(0,3),Float64Array.of(50,raised,17));
assert.deepEqual(scenery.vertices.slice(22,25),Float64Array.of(50,raised+9,7));
assert.ok(scenery.vertices[10]<0 && scenery.vertices[32]<scenery.vertices[10]);

const shelter = { id: 'park-pavilion', x: 88, z: 12, yaw: Math.PI / 6 };
const parkKit = { ...sample, id: 'park-kit-test', assetVersion: 6, assets: [shelter, {id:'flowering-tree',x:74,z:14}, {id:'reed-clump',x:68,z:15}] };
assert.throws(() => parseMapPackage(JSON.stringify({ ...parkKit, assetVersion: 5 })), /version 6/);
installMapPackage(JSON.stringify(parkKit));
setActiveCampus(parkKit.id);
buildRidingScene(parkKit.id);
const parkQuery = createWorldQuery(parkKit.id);
assert.ok(parkQuery.safeToRide(shelter.x, shelter.z));
assert.ok(parkQuery.buildingAt(74,14) && parkQuery.safeToRide(68,15));
for (let i = 0; i < 6; i++) {
  const a = i * Math.PI / 3 - shelter.yaw;
  assert.ok(parkQuery.buildingAt(shelter.x + Math.cos(a) * 3.18, shelter.z + Math.sin(a) * 3.18));
}
assert.ok(scenery.indices.length > 100 && scenery.vertices.every(Number.isFinite));

{
  const hillTree = { id: 'hillside-tree', x: 74, z: 18, height: 6.2, yaw: 0.4 };
  const damArch = { id: 'masonry-arch', x: 40, z: -24, width: 18, depth: 3.2, height: 8, bays: 3, yaw: 0 };
  const parapet = { id: 'stone-parapet', x: 40, z: -18, width: 16, depth: 0.7, height: 1.15, yaw: 0 };
  const house = { id: 'colonial-house', x: 110, z: 24, width: 12, depth: 8, height: 6.5, style: 'ochre', yaw: 0 };
  const grove = { id: 'tree-grove', x: 140, z: 22, radius: 6, height: 6.5, density: 5, yaw: 0.2 };
  const crag = { id: 'cliff-outcrop', x: 170, z: 24, width: 9, depth: 6, height: 7, yaw: 0.3 };
  const palm = { id: 'coastal-palm', x: 64, z: -20, height: 6.4, yaw: 0.5 };
  const trailGate = { id: 'trail-arch', x: 120, z: 0, width: 7.2, height: 4.6, yaw: Math.PI / 2 };
  const chevron = { id: 'road-chevron', x: 185, z: -10, count: 3, spacing: 2.2, yaw: 0 };
  const valveTower = { id: 'valve-tower', x: 32, z: -30, height: 7.5, radius: 2.0, yaw: 0.2 };
  const chimney = { id: 'brick-chimney', x: 152, z: 26, height: 14, width: 2.2, yaw: 0 };
  const jetty = { id: 'timber-jetty', x: 38, z: -26, length: 10, width: 3.0, yaw: Math.PI };
  const pine = { id: 'mountain-pine', x: 96, z: 22, height: 8.0, yaw: 0.1 };
  const v7Kit = {
    ...sample, schemaVersion: 2, id: 'v7-kit-test', assetVersion: 7,
    bounds: { minX: -20, maxX: 250, minZ: -60, maxZ: 60 },
    terrain: { columns: 3, rows: 3, heights: [0, 0, 0, 0, 0, 0, 0, 0, 120], color: '#8d9b75' },
    water: [{ minX: 20, maxX: 60, minZ: -55, maxZ: -25, level: 0.02 }],
    assets: [hillTree, damArch, parapet, house, grove, crag, palm, trailGate, chevron, valveTower, chimney, jetty, pine],
  };
  for (const item of v7Kit.assets) {
    assert.throws(() => parseMapPackage(JSON.stringify({ ...v7Kit, assetVersion: 6, assets: [item] })), /version 7/);
  }
  installMapPackage(JSON.stringify(v7Kit));
  setActiveCampus(v7Kit.id);
  buildRidingScene(v7Kit.id);
  const v7Query = createWorldQuery(v7Kit.id);
  assert.ok(v7Query.buildingAt(74, 18), 'hillside-tree must register trunk footprint');
  assert.ok(v7Query.buildingAt(40, -24), 'masonry-arch must register footprint');
  assert.ok(v7Query.buildingAt(40, -18), 'stone-parapet must register footprint');
  assert.ok(v7Query.buildingAt(110, 24), 'colonial-house must register footprint');
  assert.ok(v7Query.buildingAt(170, 24), 'cliff-outcrop must register footprint');
  assert.ok(v7Query.buildingAt(64, -20), 'coastal-palm must register trunk footprint');
  assert.ok(v7Query.buildingAt(32, -30), 'valve-tower must register footprint');
  assert.ok(v7Query.buildingAt(152, 26), 'brick-chimney must register footprint');
  assert.equal(v7Query.buildingAt(38, -30), null, 'decorative timber-jetty must not register footprint');
  assert.ok(v7Query.buildingAt(96, 22), 'mountain-pine must register trunk footprint');
  assert.ok(v7Query.safeToRide(120, 0) && !v7Query.safeToRide(120, 3.22), 'trail-arch must leave center open and block posts');
  assert.equal(v7Query.buildingAt(185, -10), null, 'road-chevron must be decorative');
  assert.ok(treeSites.some(site => site.x === 74 && site.z === 18), 'hillside-tree must register treeSite');
  assert.ok(treeSites.some(site => site.x === 64 && site.z === -20), 'coastal-palm must register treeSite');
  assert.ok(treeSites.some(site => site.x === 96 && site.z === 22), 'mountain-pine must register treeSite');
  assert.ok(treeSites.length >= 8, 'tree-grove must register per-tree treeSites');
  assert.ok(water.indices.length === 30 && water.vertices.every(Number.isFinite), 'sea-level pond must emit reflective water mesh + outer ocean skirt');
  let hasDistantHill = false;
  for (let i = 0; i < scenery.vertices.length; i += 11) {
    const vx = scenery.vertices[i], vz = scenery.vertices[i + 2];
    if (vx < v7Kit.bounds.minX - 100 || vx > v7Kit.bounds.maxX + 100 || vz < v7Kit.bounds.minZ - 100 || vz > v7Kit.bounds.maxZ + 100) {
      hasDistantHill = true;
      break;
    }
  }
  assert.ok(hasDistantHill, 'sea-level v7 scene must emit distant backdrop hills outside bounds');
  let hasSteepNormal = false;
  for (let i = 4; i < terrain.vertices.length; i += 11) if (terrain.vertices[i] < 0.76) hasSteepNormal = true;
  assert.ok(hasSteepNormal, 'steep terrain faces must emit real geometric normals (< 0.76) for cliff shading');
  let hasMarkedRoadUv = false;
  for (let i = 10; i < road.vertices.length; i += 11) if (road.vertices[i] > 1.0001) hasMarkedRoadUv = true;
  assert.ok(hasMarkedRoadUv, 'v7 paved highways must emit marked road UVs (> 1.0001)');
  const v7Provider = getCampusProvider(v7Kit.id);
  assert.ok(v7Provider.getReflectionBounds().length > 0, 'sea-level pond must expose reflection bounds');

  const bigGrid = {
    ...v7Kit, id: 'v7-grid-limit',
    terrain: { columns: 97, rows: 97, heights: Array(97 * 97).fill(0), color: '#8d9b75' },
    assets: Array.from({ length: 640 }, (_, i) => ({ id: 'reed-clump', x: 10 + (i % 32) * 2, z: -20 - Math.floor(i / 32), yaw: 0 })),
  };
  assert.doesNotThrow(() => parseMapPackage(JSON.stringify(bigGrid)));
  const grid = parseMapPackage(JSON.stringify(bigGrid));
  for (const [width, size] of [[504, 512], [505, 1024], [1016, 1024], [1017, undefined]]) {
    const bounds = { ...grid.bounds, maxX: grid.bounds.minX + width };
    assert.equal(createMapPackageScene({ ...grid, bounds }).provider.groundCover?.size, size);
  }
  assert.throws(() => parseMapPackage(JSON.stringify({
    ...bigGrid, terrain: { columns: 98, rows: 2, heights: Array(196).fill(0), color: '#8d9b75' },
  })), /terrain\.columns/);
  assert.throws(() => parseMapPackage(JSON.stringify({
    ...bigGrid, assets: [...bigGrid.assets, { id: 'reed-clump', x: 12, z: -12, yaw: 0 }],
  })), /0–640 items/);
}

const packDir = resolve(root, releaseMapDirectory);
assert.deepEqual(releaseMapPacks, ['tai-tam-tuk.json'], 'Player downloads must contain only the official Hong Kong map');
const hongKong = JSON.parse(files.get('tai-tam-tuk.json'));
assert.deepEqual([hongKong.id, hongKong.mapRevision], ['tai-tam-tuk','5']);
// Compare the original gates and the landmarks they serve against the
// unchanged revision 3 digest. Only the new intermediate gates are omitted.
const { roads, spawn, resetPoints } = hongKong;
const coastGates = ['北湾坡道', '东崖直道', '西脊弯道'];
const forestGates = ['松林山脊', '北坡林径', '西坡林径'];
const addedGates = [
  [...coastGates, ...forestGates, '蕨谷', '西湾林隙', '棕榈湾南坡', '回坝路'],
  coastGates, forestGates, [],
];
const courses = hongKong.courses.map((course, i) => {
  const added = addedGates[i];
  assert.deepEqual(course.gates.filter(g => added.includes(g.name)).map(g => g.name).sort(), [...added].sort());
  return { ...course, gates: course.gates.filter(g => !added.includes(g.name)) };
});
const courierSites = hongKong.courierSites.map(site => {
  const i = courses.findIndex(course => course.id === site.courseId);
  const gate = hongKong.courses[i].gates[site.gateIndex];
  return { ...site, gateIndex: courses[i].gates.indexOf(gate) };
});
assert.equal(createHash('sha256').update(JSON.stringify([roads,courses,spawn,resetPoints,courierSites])).digest('hex'),
  '1b39fe3ffaef574739895075304d82d9fd08c2a2dffb9415e873acb616596be1', 'Tai Tam revision 3 route and station continuity');
{
  const { id, mapRevision } = hongKong;
  installMapPackage(files.get('tai-tam-tuk.json'));
  setActiveCampus(id);
  buildRidingScene(id);
  const domain = getCampusProvider(id).groundCover;
  assert.deepEqual(domain, { x: -256, z: -256, size: 512, shoulders: true });
  const pixels = groundCoverPixels(domain, treeSites, readShapeGeometry(road));
  assert.equal(pixels.byteLength, 256 * 1024);
  assert.ok(pixels.some(v => v < 32), 'Tai Tam tree roots');
  assert.ok(pixels.some(v => v > 224), 'Tai Tam road verges');
  for (let i = 0; i < domain.size; i++) {
    const row = i * domain.size;
    assert.ok([i, pixels.length - 1 - i, row, row + domain.size - 1].every(k => pixels[k] === 128), 'neutral border');
  }
  const live = new Set();
  class BufferOwner {
    constructor() { live.add(this); }
    dispose() { assert.ok(live.delete(this), 'dispose a shared resource exactly once'); }
  }
  const { world, cars } = uploadRidingScene({
    Mesh: BufferOwner, bake() {},
    groundCover(layout) { assert.deepEqual(layout, domain); return new BufferOwner(); },
    instanceMeshes(entries) { return Object.assign(new BufferOwner(), { meshes: entries.map(() => ({})) }); },
  }, id);
  const ranges = world.ground.map(([mesh]) => mesh);
  assert.ok(ranges.length > 1 && ranges.length <= 144, 'bounded terrain visibility groups');
  assert.ok(ranges[0].owner && ranges.every(m => m.owner === ranges[0].owner));
  let indices = 0;
  for (const range of ranges) {
    assert.equal(range.offset, indices * Uint32Array.BYTES_PER_ELEMENT);
    indices += range.count;
  }
  assert.equal(indices, 6 * (hongKong.terrain.columns - 1) * (hongKong.terrain.rows - 1));
  disposeRidingScene(world, cars, new Map());
  assert.equal(live.size, 0);
  setActiveCampus('szu');
  buildRidingScene('szu');
  uninstallMapPackage(id, mapRevision);
}
const packFiles = (await readdir(packDir).catch(error => {
  if (error.code === 'ENOENT' && releaseMapPacks.length === 0) return [];
  throw error;
})).filter(file => file.endsWith('.json'));
for (const file of releaseMapPacks) {
  assert.ok(packFiles.includes(file), 'Missing release map pack: ' + file);
}
for (const file of packFiles) {
  const text = await readFile(resolve(packDir, file), 'utf8');
  assert.doesNotThrow(() => parseMapPackage(text), 'Invalid map pack: ' + file);
  if (releaseMapPacks.includes(file)) assert.equal(files.get(file), text, 'Incorrect author kit copy of ' + file);
}
// Catalogue v2 remains available for player maps. Exercise it on a compact
// synthetic loop and a measured 450 m gravel section, outside the release list.
const block = {id:'quarry-block',x:110,z:8,width:3.2,depth:1.6,height:.94,yaw:.48,collides:true};
const industrial = {...sample,id:'asset-catalogue-two',assetVersion:2,
  bounds:{minX:-20,minZ:-35,maxX:510,maxZ:150},
  spawn:{point:[80,0],heading:0},resetPoints:[{point:[70,0],heading:0},{point:[35,-23],heading:0}],
  assets:[block,{...block,x:137,collides:false},{id:'street-lamp',x:140,z:13},{id:'park-bench',x:158,z:12}],
  roads:[
    {id:'loop',halfWidth:4,surface:'paved',points:[[85,0],[210,0],[260,40],[240,110],[65,126],[0,85],[0,16],[22,0],[85,0]]},
    {id:'gravel',halfWidth:5,surface:'gravel',points:[[0,-23],[155,-23],[310,-23],[500,-23]]}],
  courses:['loop','gravel'].map((id,i)=>({...sample.courses[0],id:'sample-'+id,
    sections:[{road:id,start:i?.05:0,end:i?.95:1}]}))};
assert.throws(()=>installMapPackage(JSON.stringify({...industrial,assetVersion:1})),/quarry-block requires public asset catalogue version 2/);
assert.throws(()=>installMapPackage(JSON.stringify({...industrial,assets:[{...block,height:-2}]})),/assets\[0\]\.height/);
assert.equal(installMapPackage(JSON.stringify(industrial)).id,industrial.id);
setActiveCampus(industrial.id);
buildRidingScene(industrial.id);
const industrialQuery=createWorldQuery(industrial.id);
assert.ok(industrialQuery.buildingAt(block.x,block.z),'Solid quarry block must register a footprint');
assert.equal(industrialQuery.buildingAt(137,8),null,'Decorative quarry block must have no footprint');
for(const prop of industrial.assets.slice(2)){
  assert.equal(industrialQuery.buildingAt(prop.x,prop.z),null,prop.id+' is decorative');
  assert.throws(()=>installMapPackage(JSON.stringify({...industrial,assets:[{...prop,collides:true}]})),/expected false for decorative asset/);
}
const [closedCourse,gravelCourse]=coursesByCampus[industrial.id];
assert.deepEqual(closedCourse.gates[0].p,closedCourse.gates.at(-1).p,'Loop must close at the timing line');
assert.ok(Math.abs(gravelCourse.length-450)<1);
assert.ok(gravelCourse.path.rows.every(({p:[x,,z]})=>industrialQuery.surfaceKindAt(x,z)==='gravel'));
const industrialTriangles=worldShapes.reduce((sum,shape)=>sum+shape.indices.length/3,0);
const industrialCells=meshCells({Mesh:class{}},worldShapes).length;
assert.ok(industrialTriangles<=9500&&industrialCells<=300,JSON.stringify({industrialTriangles,industrialCells}));
console.log('Catalogue 2 passed loop, gravel, footprints and geometry budgets.');

{
  const assets = [
    {id:'rock-bench',x:50,z:60,collides:true},
    {id:'transfer-plant',x:100,z:60,scale:.7,collides:true},
    {id:'portal-crane',x:150,z:60,yaw:Math.PI/2,scale:1.5,collides:true},
    {id:'sawtooth-hall',x:200,z:60,yaw:Math.PI/2,collides:true},
    {id:'lock-gate',x:320,z:60,collides:true},
    {id:'transfer-plant',x:410,z:60},
  ];
  const site = {...industrial,id:'industrial-contract',assetVersion:8,assets};
  for (const item of assets) {
    const text = change => JSON.stringify({...site,assets:[{...item,...change}]});
    assert.throws(()=>parseMapPackage(JSON.stringify({...site,assetVersion:7,assets:[item]})),/version 8/);
    for(const scale of [.49,2.01,'1']) assert.throws(()=>parseMapPackage(text({scale})),/\.scale/);
    assert.throws(()=>parseMapPackage(text({collides:1})),/\.collides/);
  }
  assert.equal(parseMapPackage(JSON.stringify(site)).assets.at(-1).collides,false);
  assert.equal(installMapPackage(JSON.stringify(site)).id,site.id);
  setActiveCampus(site.id);
  buildRidingScene(site.id);
  const q=createWorldQuery(site.id);
  for (const [x,z] of [[50,60],[100,60],[144,52.5],[156,67.5],[200,72],[314,61.6],[326,61.6]]) {
    assert.ok(q.buildingAt(x,z), 'Missing industrial footprint at '+[x,z]);
  }
  for (const [x,z] of [[150,60],[200,74],[211,60],[410,60],[320,65]]) {
    assert.equal(q.buildingAt(x,z),null,'Unexpected industrial footprint at '+[x,z]);
  }
  for (const scale of [.5,1,2]) for (const yaw of [0,.37,Math.PI/2]) {
    const gate={id:'lock-gate',x:320,z:60,collides:true,scale,yaw};
    const {provider}=createMapPackageScene(parseMapPackage(JSON.stringify({...site,assets:[gate]})));
    const point=(u,d)=>[320+scale*(u*Math.cos(yaw)+d*Math.sin(yaw)),60+scale*(d*Math.cos(yaw)-u*Math.sin(yaw))];
    for(const side of [-1,1]) {
      for(const [u,d] of [[16,16*Math.tan(.26)],[12.55,3.24],[6,6*Math.tan(.26)]]) {
        const [x,z]=point(side*u,d);
        assert.ok(provider.buildingAt(x,z,0),JSON.stringify({gate,u,d,side}));
        assert.equal(provider.safeToRide(x,z),false);
      }
      assert.equal(provider.buildingAt(...point(side*16,7),0),null);
    }
  }
  const faces=scenery.indices.length/3;
  assert.ok(faces>1500 && faces<=3100, 'Industrial geometry: '+faces);
  const before=Array.from(scenery.vertices);
  assert.ok(before.every(Number.isFinite));
  buildRidingScene(site.id);
  assert.deepEqual(Array.from(scenery.vertices),before);
  console.log('Catalogue 8 passed 5 emitters, shared footprint transforms and '+faces+' deterministic scenery faces.');
}
{
  const gallery={id:'campus-arcade',x:150,z:60,collides:true};
  const testSite=(change={},assetVersion=9)=>JSON.stringify({...industrial,id:'gallery-contract',assetVersion,assets:[{...gallery,...change}]});
  assert.throws(()=>parseMapPackage(testSite({},8)),/version 9/);
  assert.throws(()=>parseMapPackage(testSite({id:'cycle-shelter'},8)),/version 9/);
  const {provider:shelter}=createMapPackageScene(parseMapPackage(testSite({id:'cycle-shelter',yaw:Math.PI/2})));
  assert.ok(shelter.buildingAt(150,63,0));
  assert.equal(shelter.buildingAt(151.3,60,0),null);
  assert.throws(()=>parseMapPackage(testSite({id:'emitAcademicWing'})),/unknown public asset/);
  assert.throws(()=>parseMapPackage(testSite({scale:.49})),/\.scale/);
  for (const scale of [.5,1,2]) for(const yaw of [0,.61,Math.PI/2]) for(const collides of [false,true]) {
    const {provider}=createMapPackageScene(parseMapPackage(testSite({scale,yaw,collides})));
    const hit=(u,v)=>provider.buildingAt(150+scale*(u*Math.cos(yaw)+v*Math.sin(yaw)),60+scale*(v*Math.cos(yaw)-u*Math.sin(yaw)),0);
    for(const u of [-5.6,0,5.6]) {
      for(const side of [-1,1]) assert.equal(Boolean(hit(u,side*2.1)),collides);
      assert.equal(hit(u,0),null);
    }
  }
}
const crossing=JSON.parse(crossingText);
assert.throws(()=>installMapPackage(JSON.stringify({...crossing,assetVersion:2})),/requires public asset catalogue version 3/);
installMapPackage(crossingText);
setActiveCampus(crossing.id);
buildRidingScene(crossing.id);
const crossingQuery=createWorldQuery(crossing.id);
const bridgeSpec=crossing.assets.find(a=>a.id==='cycle-footbridge');
verifyCycleCrossing(createCycleFootbridge(bridgeSpec,crossingQuery.rideElevation),crossingQuery,coursesByCampus[crossing.id][0]);
for(const prop of crossing.assets){
  if(prop.id==='tree-planter') assert.ok(!crossingQuery.safeToRide(prop.x,prop.z));
  if(prop.id==='campus-portal'){
    assert.ok(crossingQuery.safeToRide(prop.x,prop.z));
    assert.ok(!crossingQuery.safeToRide(prop.x+3.72,prop.z));
  }
}

// Give two fixed routes a gate at the same crossing, with gravel below the paved deck.
const layers = structuredClone(crossing);
layers.id = 'cycle-crossing-layers';
layers.roads[0].surface = 'gravel';
layers.roads.push({
  id: 'bridge-approach', surface: 'paved', halfWidth: 1.5,
  points: [[-16, 55], [-16, 7], [-16, 2], [-15.45, .68], [-14, 0], [-10, 0], [0, 0], [10, 0],
    [14, 0], [15.45, .68], [16, 2], [16, 7], [16, 55]],
});
layers.courses[0].gates[1].at = (33 / 97 - .12) / (.80 - .12);
layers.courses[0].gates[1].halfWidth = 1.5;
layers.courses.push({
  id: 'deck-run', name: '桥面往返', flyover: true,
  sections: [{ road: 'bridge-approach', start: .045, end: .955 }],
  gates: [{ at: 0, name: '坡脚' }, { at: .5, name: '桥面', halfWidth: 1.5 }, { at: 1, name: '对岸' }],
});
const invalidDeck = course => ({ ...layers, courses: [course] });
assert.throws(() => installMapPackage(JSON.stringify(invalidDeck({ ...layers.courses[1], flyover: 'true' }))), /expected a boolean/);
assert.throws(() => installMapPackage(JSON.stringify(invalidDeck({ ...layers.courses[0], flyover: true }))), /must follow connected ramps/);
assert.throws(() => installMapPackage(JSON.stringify(invalidDeck({ ...layers.courses[0], flyover: true,
  sections: [{ road: 'underpass', start: .5, end: .95 }] }))), /must use a raised bridge/);
assert.equal(installMapPackage(JSON.stringify(layers)).id, layers.id);
setActiveCampus(layers.id);
buildRidingScene(layers.id);
const layeredQuery = createWorldQuery(layers.id);
for (const direction of ['forward', 'reverse']) {
  const [under, over] = coursesByCampus[layers.id].map(event => getCourseVariant(event, { direction }));
  assert.ok(Math.hypot(under.gates[1].p[0] - over.gates[1].p[0], under.gates[1].p[2] - over.gates[1].p[2]) < .05);
  for (const [event, material] of [[under, 'gravel'], [over, 'paved']]) {
    const gate = event.gates[1], other = event === over ? under : over;
    const [x, , z] = gate.p;
    const y = layeredQuery.courseGround(event, gate.p)[1], wrong = layeredQuery.courseGround(other, gate.p)[1];
    const point = (height, offset) => [x + gate.f[0] * offset, height, z + gate.f[2] * offset];
    assert.ok(Math.abs(y - wrong) > 5);
    assert.equal(layeredQuery.courseSurfaceKind(event, gate.p), material);
    assert.ok(crossesRaceLine(gate, point(y, -.3), point(y, .3), event, layeredQuery) > 0);
    assert.equal(crossesRaceLine(gate, point(wrong, -.3), point(wrong, .3), event, layeredQuery), null);
    const trial = new TimeTrial(event);
    trial.start();
    trial.advance(3.001, { gas: false });
    trial.nextGate = 2;
    trial.routeAnchor = gate.distance + 3.1;
    assert.equal(trial.rejoin(), true);
    assert.ok(Math.abs(trial.rider.position[1] - y) < .01);
    assert.equal(trial.rider.surfaceKind, material);
    assert.equal(trial.nextGate, 2);
    const marker = event.markers.reduce((best, mark) => Math.abs(mark.distance - gate.distance) < Math.abs(best.distance - gate.distance) ? mark : best);
    assert.ok(event.flyover ? marker.rise > 5 : marker.rise === 0);
    const medals = courseMedalThresholds(event, 'bike');
    assert.ok(medals.gold > 0 && medals.gold < medals.silver && medals.silver < medals.bronze);
    const run = rideCourse(event, false, 60);
    assert.equal(run.phase, 'done', JSON.stringify(run));
    assert.equal(run.passed, event.gates.length);
    console.log('Authored ' + event.id + ' ' + direction + ': ' + (run.elapsed / 1000).toFixed(3) + ' s.');
  }
}
const activities = { ...sample,id:'harbor-activities',schemaVersion:2,
  courierSites:[{id:'gate-delivery',name:'Breakwater delivery',courseId:'harbor-straight',gateIndex:1}],
  water:[{minX:30,maxX:50,minZ:8,maxZ:13,level:1}],cliffs:[{minX:60,maxX:80,minZ:8,maxZ:13}] };
assert.throws(() => parseMapPackage(JSON.stringify({...activities,schemaVersion:1})),/require version 2/);
assert.throws(() => parseMapPackage(JSON.stringify({...activities,courierSites:[{...activities.courierSites[0],gateIndex:50}]})),/courierSites\[0\]\.gateIndex/);
assert.throws(() => installMapPackage(JSON.stringify({...activities,id:'blocked-activities',
  water:[{...activities.water[0],minZ:-2}]})),/road surface|obstacle|hazard|boundary/);
installMapPackage(JSON.stringify(activities));
setActiveCampus(activities.id);
buildRidingScene(activities.id);
const authoredEvent = coursesByCampus[activities.id][0];
const authoredQuery = createWorldQuery(activities.id,'1');
assert.equal(authoredQuery.waterHazardAt(40,10),true);
assert.equal(authoredQuery.waterHazardAt(40,10,2),false, 'A supported deck above water must stay dry');
assert.equal(authoredQuery.cliffHazardAt(70,10),true);
assert.equal(authoredQuery.cliffHazardAt(70,10,2,2),false, 'A supported upper deck must cross a marked drop');
for (const [x,label] of [[40,'落水'],[70,'冲出山路']]) {
  const trial = new TimeTrial(authoredEvent,undefined,'bike',authoredQuery);
  for (const timed of [false,true]) {
    if (timed) {
      trial.start();
      trial.advance(3.1,{});
      assert.equal(trial.phase,'race');
    }
    Object.assign(trial.rider,{position:[x,authoredQuery.rideElevation(x,7.95)+ROAD_Y,7.95],heading:Math.PI/2,speed:4});
    for (let i=0;i<60 && !(trial.freeHazardNotice || trial.rejoinReason);i++) trial.step({gas:true});
    assert.match(timed ? trial.rejoinReason ?? '' : trial.freeHazardNotice?.text ?? '',new RegExp(label));
    assert.ok(authoredQuery.safeToRide(trial.rider.position[0],trial.rider.position[2]));
    if (timed) assert.ok(trial.elapsed>=2000,'Timed recovery must apply the existing penalty');
  }
}
const target = courierLandmarkAt(activities.id,'gate-delivery','1');
const courierTrial = new TimeTrial(authoredEvent);
let delivery;
assert.equal(CampusCourier.start(activities.id,courierTrial.rider.position,courierTrial.rider,
  {target,report:(status,facts)=>{delivery={status,facts};}}),true);
courierTrial.rider.position = [...target.p];
CampusCourier.tick(1/60,courierTrial.rider,activities.id,0);
assert.equal(delivery.status,'completed');
assert.equal(delivery.facts.landmarkId,'gate-delivery');
for (const count of [1, 3]) {
  const trial = new TimeTrial(authoredEvent);
  Object.assign(trial, { raceMode: 'team', aiCount: count });
  trial.start();
  assert.equal(trial.rivals.length, count);
  for (let i=0;i<120*90 && ['count','race'].includes(trial.phase);i++) trial.step({gas:true});
  assert.equal(trial.phase,'done');
  assert.equal(trial.nextGate,authoredEvent.gates.length);
}
console.log('Map format v2 passed fixed delivery, both hazard recoveries and fixed-course AI starts.');

const deckMap = installMapPackage(deckFixture);
const deckMapPack = parseMapPackage(deckFixture);
assert.equal(deckMapPack.schemaVersion,2);
assert.equal(deckMapPack.assetVersion,6);
setActiveCampus(deckMap.id);
buildRidingScene(deckMap.id);
const deckMapQuery = createWorldQuery(deckMap.id,deckMap.mapRevision);
assert.equal(deckMapQuery.waterHazardAt(-82,-12),true);
assert.equal(deckMapQuery.cliffHazardAt(109,108),true);
assert.ok(!deckMapQuery.safeToRide(81,72),'Flowering tree trunk must have collision');
const [lock,deck] = coursesByCampus[deckMap.id];
assert.ok(Math.hypot(lock.gates[1].p[0]-deck.gates[1].p[0],lock.gates[1].p[2]-deck.gates[1].p[2]) < .05);
assert.ok(deckMapQuery.courseGround(deck,deck.gates[1].p)[1] - deckMapQuery.courseGround(lock,lock.gates[1].p)[1] > 5);
for (const route of coursesByCampus[deckMap.id]) {
  for (const direction of ['forward','reverse']) {
    const run = rideCourse(getCourseVariant(route,{ direction }),false,75);
    assert.equal(run.phase,'done',JSON.stringify(run));
    assert.equal(run.passed,route.gates.length);
    console.log(`Deck fixture ${route.id} ${direction}: ${(run.elapsed/1000).toFixed(3)} s.`);
  }
}
for (const count of [1, 3]) {
  const trial = new TimeTrial(lock);
  Object.assign(trial, { raceMode: 'team', aiCount: count });
  trial.start();
  assert.equal(trial.rivals.length,count);
  for (let i=0;i<120*60 && ['count','race'].includes(trial.phase);i++) trial.step({gas:true});
  assert.equal(trial.phase,'done');
  assert.equal(trial.lastRun.advice?.name,'越野胎');
  assert.equal(trial.lastRun.advice?.total,180);
}
assert.equal(loadStoryPackage(JSON.parse(deliveryStory),{
  map:(id,revision)=>Boolean(resolveMap(id,revision)),
  route:({routeCode})=>Boolean(resolveRouteRef(routeCode)),
  landmark:({mapId,mapRevision,landmarkId})=>Boolean(courierLandmarkAt(mapId,landmarkId,mapRevision)),
}).id,'fixture-dispatch');

// B13: reverse start approach near boundary/obstacle disables reverse instead of spawning out-of-bounds.
{
  const oneWay = structuredClone(sample);
  oneWay.id = 'end-of-pier-v2';
  oneWay.bounds.maxX = 240;
  oneWay.assets = [];
  oneWay.courses[0].sections[0].end = 1;
  installMapPackage(JSON.stringify(oneWay));
  setActiveCampus(oneWay.id);
  buildRidingScene(oneWay.id);
  const oneWayEvent = coursesByCampus[oneWay.id][0];
  assert.equal(oneWayEvent.supportsReverse, false);
  assert.notEqual(getCourseVariant(oneWayEvent, { direction: 'reverse' }).variant?.direction, 'reverse');
  assert.equal(resolveRouteRef(`R1.${oneWay.id}.f.${oneWayEvent.id}.reverse.1`, { mapRevision: oneWay.mapRevision }), null);
  assert.equal(getCourseVariant(coursesByCampus.harbor[0], { direction: 'reverse' }).variant?.direction, 'reverse');
  const unsafeForward = structuredClone(sample);
  unsafeForward.id = 'unsafe-forward-v2';
  unsafeForward.assets = [];
  unsafeForward.courses[0].sections[0].start = 0;
  assert.throws(() => installMapPackage(JSON.stringify(unsafeForward)), /start approach/);
}

// B15: physical start-arch flag lives on the built-in course, never suppressing identically named UGC courses.
{
  const renamed = structuredClone(sample);
  renamed.id = 'harbor-qingyun-alias';
  renamed.courses[0].id = 'qingyun-lake';
  installMapPackage(JSON.stringify(renamed));
  setActiveCampus(renamed.id);
  buildRidingScene(renamed.id);
  const aliasCourse = coursesByCampus[renamed.id][0];
  assert.notEqual(aliasCourse.hasPhysicalStartGate, true);
  let aliasDecals = 0;
  courseDecor({ Mesh: class { constructor(_geom, _mat, canvas) { if (canvas) aliasDecals++; } } }, aliasCourse);
  setActiveCampus('shunde');
  buildRidingScene('shunde');
  const shundeCourse = coursesByCampus.shunde.find(course => course.id === 'qingyun-lake');
  assert.equal(shundeCourse.hasPhysicalStartGate, true);
  let shundeDecals = 0;
  courseDecor({ Mesh: class { constructor(_geom, _mat, canvas) { if (canvas) shundeDecals++; } } }, shundeCourse);
  assert.equal(aliasDecals, aliasCourse.gates.length * 2);
  assert.equal(shundeDecals, (shundeCourse.gates.length - 1) * 2);
}

// B11: save restore reconciles removed map packages immediately or after leaving the active map.
{
  const mem = new Map();
  const prevWorldStorage = getStorage();
  setStorage({
    getItem: k => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, v),
    removeItem: k => mem.delete(k),
    keys: () => [...mem.keys()],
  });
  try {
    setActiveCampus('szu');
    buildRidingScene('szu');
    const tempPack = structuredClone(sample);
    tempPack.id = 'b11-temp';
    installMapPackage(JSON.stringify(tempPack));
    assert.equal(mapDefinition('b11-temp')?.mapRevision, '1');
    await applySaveSnapshot({ format: 'litchi-save', version: 1, storage: { [installedMapPackagesKey]: '[]' }, friends: [] },
      { preferIncoming: true });
    assert.equal(mapDefinition('b11-temp'), null);
    assert.equal(coursesByCampus['b11-temp'], undefined);
    assert.equal(installedMapPackageContent('b11-temp', '1'), null);

    const activePack = structuredClone(sample);
    activePack.id = 'b11-deferred';
    installMapPackage(JSON.stringify(activePack));
    setActiveCampus('b11-deferred');
    buildRidingScene('b11-deferred');
    const restoreResult = await applySaveSnapshot(
      { format: 'litchi-save', version: 1, storage: { [installedMapPackagesKey]: '[]' }, friends: [] },
      { preferIncoming: true },
    );
    assert.ok(restoreResult.mapPackages.deferred.includes('b11-deferred@1'));
    assert.equal(mapDefinition('b11-deferred')?.mapRevision, '1');
    setActiveCampus('szu');
    buildRidingScene('szu');
    releaseRoomMapPackages();
    assert.equal(mapDefinition('b11-deferred'), null);
    assert.equal(coursesByCampus['b11-deferred'], undefined);

    // Verify user-initiated uninstall (immediate, deferred active, built-in guard, and reload persistence).
    const directPack = structuredClone(sample);
    directPack.id = 'uninstall-direct';
    const deferredPack = structuredClone(sample);
    deferredPack.id = 'uninstall-active';
    installMapPackage(JSON.stringify(directPack));
    installMapPackage(JSON.stringify(deferredPack));
    assert.deepEqual(listInstalledMapPackages().map(m => m.id), ['uninstall-direct', 'uninstall-active']);
    assert.throws(() => uninstallMapPackage('szu', '1'), MapPackageError);
    assert.throws(() => exportMapPackage('szu', '1'), MapPackageError);
    const original = exportMapPackage(directPack.id, '1');
    assert.equal(original.filename, directPack.id + '-1.json');
    assert.deepEqual(JSON.parse(original.text), parseMapPackage(JSON.stringify(directPack)));
    const edit = beginMapPackageEdit(directPack.id, '1');
    assert.throws(() => edit.save(original.text), /choose a new map revision/);
    assert.throws(() => edit.save('invalid'), MapPackageError);
    const edited = { ...JSON.parse(edit.text), name: 'Second edition' };
    assert.equal(edited.mapRevision, '2');
    const savedLibrary = mem.get(installedMapPackagesKey);
    const otherTab = JSON.stringify([...JSON.parse(savedLibrary), edited]);
    mem.set(installedMapPackagesKey, otherTab);
    assert.throws(() => edit.save(edit.text), /choose a new map revision/);
    assert.equal(mem.get(installedMapPackagesKey), otherTab);
    const replacedSource = JSON.stringify([{ ...directPack, name: 'Different source' }, deferredPack]);
    mem.set(installedMapPackagesKey, replacedSource);
    assert.throws(() => edit.save(edit.text), /source revision changed/);
    assert.throws(() => uninstallMapPackage(directPack.id, '1'), /stored revision changed/);
    assert.equal(mem.get(installedMapPackagesKey), replacedSource);
    mem.set(installedMapPackagesKey, savedLibrary);
    assert.equal(edit.save(JSON.stringify(edited)).name, edited.name);
    assert.throws(() => edit.save(edit.text), /choose a new map revision/);
    assert.equal(JSON.parse(beginMapPackageEdit(directPack.id, '1').text).mapRevision, '3');
    assert.deepEqual(exportMapPackage(directPack.id, '1'), original);
    assert.deepEqual(JSON.parse(exportMapPackage(directPack.id, '2').text), edited);
    assert.equal(uninstallMapPackage(directPack.id, '2').deferred, false);
    assert.equal(mapDefinition(directPack.id)?.mapRevision, '1');

    const directResult = uninstallMapPackage('uninstall-direct', '1');
    assert.equal(directResult.deferred, false);
    assert.equal(mapDefinition('uninstall-direct'), null);
    assert.equal(coursesByCampus['uninstall-direct'], undefined);
    assert.equal(installedMapPackageContent('uninstall-direct', '1'), null);
    assert.throws(() => edit.save(edit.text), /source revision changed/);
    restoreInstalledMapPackages();
    assert.equal(mapDefinition('uninstall-direct'), null);

    setActiveCampus('uninstall-active');
    buildRidingScene('uninstall-active');
    const backup = exportMapPackage(deferredPack.id, '1');
    const liveProvider = getCampusProvider(deferredPack.id);
    const deferredResult = uninstallMapPackage('uninstall-active', '1');
    assert.equal(deferredResult.deferred, true);
    assert.deepEqual(listInstalledMapPackages(), []);
    assert.equal(mapDefinition('uninstall-active')?.mapRevision, '1');
    assert.throws(() => exportMapPackage(deferredPack.id, '1'), MapPackageError);
    assert.throws(() => installMapPackage(JSON.stringify({ ...deferredPack, name:'Other' })), /different content/);
    assert.equal(installMapPackage(backup.text).deferred, false);
    assert.equal(getCampusProvider(deferredPack.id), liveProvider);
    assert.equal(uninstallMapPackage(deferredPack.id, '1').deferred, true);
    setActiveCampus('szu');
    buildRidingScene('szu');
    assert.equal(releaseDeferredMapPackages('szu'), true);
    assert.equal(mapDefinition('uninstall-active'), null);
    assert.equal(coursesByCampus['uninstall-active'], undefined);
    assert.equal(mem.get(installedMapPackagesKey), '[]');
  } finally {
    setStorage(prevWorldStorage);
    setActiveCampus('szu');
    buildRidingScene('szu');
    restoreInstalledMapPackages();
  }
}

// Reproduce a clean launch, then an upgrade with existing library entries.
// Keep earlier revisions addressable for records and temporary room selection.
{
  const { id, mapRevision } = hongKong;
  const text = files.get('tai-tam-tuk.json');
  const official = parseMapPackage(text);
  const older = { ...official, mapRevision: '3' };
  const memory = new Map();
  const previous = getStorage();
  setStorage({ getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) });
  try {
    registerBundledMapPackage(hongKong);
    restoreInstalledMapPackages();
    const checkDefault = () => {
      assert.equal(mapDefinition(id)?.mapRevision, mapRevision);
      assert.deepEqual(coursesByCampus[id].map(event => event.id), official.courses.map(course => course.id));
      assert.equal(installedMapPackageContent(id, mapRevision), JSON.stringify(official), 'Official LAN content');
    };
    checkDefault();
    assert.deepEqual(listInstalledMapPackages(), []);
    assert.equal(installMapPackage(text).mapRevision, mapRevision);
    assert.throws(() => installMapPackage(JSON.stringify({ ...hongKong, station: 'Conflicting station' })), MapPackageError);
    assert.throws(() => uninstallMapPackage(id, mapRevision), MapPackageError);
    assert.throws(() => exportMapPackage(id, mapRevision), MapPackageError);
    assert.throws(() => beginMapPackageEdit(id, mapRevision), MapPackageError);
    assert.equal(memory.has(installedMapPackagesKey), false, 'Bundled maps must not consume library storage');
    selectRoomMapPackage(older);
    assert.throws(() => exportMapPackage(id, older.mapRevision), MapPackageError);
    assert.throws(() => beginMapPackageEdit(id, older.mapRevision), MapPackageError);
    assert.equal(mapDefinition(id)?.mapRevision, '3');
    releaseRoomMapPackages();
    checkDefault();
    assert.equal(memory.has(installedMapPackagesKey), false);
    const records = coursesByCampus[id].map(event => checkpointRecordKey(event, 'bike'));
    for (const existing of [[older], [official], [official, older], []]) {
      const stored = JSON.stringify(existing);
      memory.set(installedMapPackagesKey, stored);
      restoreInstalledMapPackages();
      checkDefault();
      assert.equal(memory.get(installedMapPackagesKey), stored, 'Restore must preserve the player library');
      if (existing.includes(older)) {
        assert.equal(installedMapPackageContent(id, '3'), JSON.stringify(older));
        selectRoomMapPackage(older);
        const oldKeys = coursesByCampus[id].map(event => checkpointRecordKey(event, 'bike'));
        assert.equal(new Set([...records, ...oldKeys]).size, 8, 'Tai Tam revision-specific records');
        releaseRoomMapPackages();
        checkDefault();
      }
    }
    console.log('Bundled Tai Tam passed clean launch, library restore, revision-specific records and room return.');
  } finally {
    setStorage(previous);
    restoreInstalledMapPackages();
  }
}

const browserCase = process.argv.slice(2).find(arg => arg.startsWith('--browser-case='))?.split('=')[1];
assert.ok(browserCase === undefined || ['contract', 'handoff', 'lock', 'published'].includes(browserCase), 'Unknown map browser case');
if (browserCase === undefined && !process.argv.includes('--browser')) process.exit(0);

function followCourse({ race, along, clamp }, maxSeconds) {
  let nearest = 0;
  for (let tick = 0; tick < 120 * maxSeconds && race.phase === 'race'; tick++) {
    const { rider, event: { path } } = race;
    let gap = Infinity;
    for (let i = Math.max(0, nearest - 8); i < Math.min(path.rows.length, nearest + 65); i++) {
      const p = path.rows[i].p, distance = Math.hypot(rider.position[0] - p[0], rider.position[2] - p[2]);
      if (distance < gap) { nearest = i; gap = distance; }
    }
    const aim = along(path, path.rows[nearest].distance + clamp(2.5 + rider.speed * 0.22, 3, 5.4));
    const delta = Math.atan2(aim[2] - rider.position[2], aim[0] - rider.position[0]) - rider.heading - rider.yawRate * 0.085;
    const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
    race.advance(1 / 120, { gas: rider.speed < 8, brake: rider.speed > 8.6, left: turn < -0.03, right: turn > 0.03, sprint: false });
  }
}

const desktop = resolve(process.env.FORZERO_RELEASE_DIR ?? join(buildDir, 'desktop'));
const site = await loadStaticAssets(pathToFileURL(resolve(desktop, 'index.html')));
const originalPage = site['/index.html'].body.toString('utf8');
const displayUpdate = originalPage.replace('<title>FORZERO: BUDGET', '<title>FORZERO: BUDGET · Map review');
assert.notEqual(displayUpdate, originalPage, 'Display-only update must change the page title');
site['/map-review-update.html'] = { ...site['/index.html'], body: Buffer.from(displayUpdate) };
const server = createRideServer({ assets: site });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
let browser;
try {
  browser = await openTestBrowser();
  const { rpc } = browser;
  const { targetId } = await rpc('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await rpc('Target.attachToTarget', { targetId, flatten: true });
  await rpc('Page.enable', {}, sessionId);
  const origin = 'http://127.0.0.1:' + server.address().port;
  await rpc('Page.navigate', { url: origin }, sessionId);
  async function evaluate(expression) {
    const result = await rpc('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  }
  async function wait(expression, detail, timeout = 30_000) {
    const until = Date.now() + timeout;
    while (!(await evaluate(expression))) {
      assert.ok(Date.now() < until, detail);
      await delay(100);
    }
  }
  async function importPackage(pack, success, evidence) {
    const json = typeof pack === 'string' ? pack : JSON.stringify(pack);
    await evaluate(`(() => {
      if (!__FORZERO__.ui.settingsDialog.open) __FORZERO__.openSettings();
      const upload = new DataTransfer();
      upload.items.add(new File([${JSON.stringify(json)}], 'map.json', {type:'application/json'}));
      const input = document.querySelector('#mapPackageFile');
      input.files = upload.files;
      input.dispatchEvent(new Event('change'));
    })()`);
    await wait("!document.querySelector('#mapPackageImport').disabled", 'Map input did not settle');
    const status = await evaluate("document.querySelector('#mapPackageStatus').textContent");
    assert.match(status, success ? /已安装/ : /导入失败/);
    if (evidence) assert.match(status, evidence);
    await evaluate('__FORZERO__.closeSettings()');
  }
  async function travelTo(campus, expectedName) {
    const destination = await evaluate(`(() => {
      const f = __FORZERO__;
      f.ui.exitActivity.click();
      f.arriveAtStation(); f.ui.travel.click();
      const choices = f.ui.travelChoices.querySelectorAll('[data-destination=${campus}]');
      const button = choices[0];
      const visible = f.ui.travelDialog.open && button && !button.disabled && button.getClientRects().length > 0;
      const label = button?.querySelector('strong')?.textContent;
      button?.click();
      return [choices.length, Boolean(visible), label];
    })()`);
    if (expectedName) assert.deepEqual(destination, [1, true, expectedName], 'Unique playable travel destination ' + campus);
    await wait(`__FORZERO__.activeCampus==='${campus}' && !__FORZERO__.pendingCampus`, 'Travel failed: ' + campus);
  }
  async function key(type) {
    return rpc('Input.dispatchKeyEvent', { type, key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38, nativeVirtualKeyCode: 38 }, sessionId);
  }
  async function finishHarbor(trafficNonce=null) {
    await evaluate(`(() => {
      const { race, ui } = __FORZERO__;
      const gas = { gas: true, brake: false, left: false, right: false, sprint: false };
      ui.exitActivity.click();
      // Isolate the collision revision. Reuse only the previous run's
      // traffic draw, leaving the complete environment comparison intact.
      const nonce = ${JSON.stringify(trafficNonce)};
      const random = crypto.getRandomValues;
      try {
        if (nonce !== null) crypto.getRandomValues = function(values) {
          if (values instanceof Uint32Array && values.length === 1) {
            values[0] = nonce;
            return values;
          }
          return random.call(this, values);
        };
        ui.startTrial.click();
      } finally {
        if (nonce !== null) delete crypto.getRandomValues;
      }
      for (let tick = 0; tick < 120 * 60 && ['count', 'race'].includes(race.phase); tick++) race.step(gas);
    })()`);
    assert.equal(await evaluate('__FORZERO__.race.phase'), 'done', 'Harbor must complete the whole course through gameplay');
  }
  async function exportGhost(name) {
    const ghost = await evaluate(`(async () => {
      const create = URL.createObjectURL, click = HTMLAnchorElement.prototype.click;
      let download;
      URL.createObjectURL = blob => { download = blob; return create.call(URL, blob); };
      HTMLAnchorElement.prototype.click = () => {};
      try {
        __FORZERO__.ui.friendExport.click();
        return JSON.parse(await download.text());
      } finally { URL.createObjectURL = create; HTMLAnchorElement.prototype.click = click; }
    })()`);
    return { ...ghost, rider: { ...ghost.rider, name } };
  }
  async function importGhost(ghost) {
    await evaluate(`(() => {
      const { ui } = __FORZERO__;
      if (!ui.friendDialog.open) ui.friendButton.click();
      const transfer = new DataTransfer();
      transfer.items.add(new File([${JSON.stringify(JSON.stringify(ghost))}], 'harbor-ghost.json'));
      ui.friendFile.files = transfer.files;
      ui.friendFile.dispatchEvent(new Event('change'));
    })()`);
    await wait('!__FORZERO__.ui.friendClose.disabled', 'Ghost import did not settle');
  }
  async function reviewGhost(ghost, revision, canRace) {
    const rider = JSON.stringify(ghost.rider.name);
    const score = `Array.from(document.querySelectorAll('.friend-score')).find(row => row.querySelector('.friend-score-name').textContent === ${rider})`;
    await evaluate('if (!__FORZERO__.ui.friendDialog.open) __FORZERO__.ui.friendButton.click()');
    await wait(`__FORZERO__.ui.friendScores.getAttribute('aria-busy') === 'false' && Boolean(${score})`,
      'Imported ' + ghost.rider.name + ' could not be found after the archive refreshed');
    assert.equal(await evaluate(`${score}.querySelector('.friend-play').disabled`), !canRace);
    await evaluate(`(() => {
      const map = __FORZERO__.ui.bigMap, ctx = map.getContext('2d'), arc = ctx.arc;
      globalThis.qaRestoreArchiveCanvas = () => { ctx.arc = arc; };
      ctx.arc = function (x, y, radius, ...tail) {
        if (radius === 5) globalThis.qaArchiveDot = { x, y, width: map.clientWidth, height: map.clientHeight };
        return arc.call(this, x, y, radius, ...tail);
      };
      ${score}.querySelector('.friend-replay').click();
    })()`);
    await wait('!__FORZERO__.ui.mapReplay.hidden && !__FORZERO__.ui.friendDialog.open', 'Archived ghost did not open the replay');
    assert.deepEqual(await evaluate('Array.from(document.getElementById("replaySplit").options).slice(1).map(option => Number(option.value))'),
      ghost.run.splits, 'Playback must preserve original unrounded splits');
    if (revision) {
      await wait(`globalThis.qaArchiveDot && __FORZERO__.ui.mapTitle.textContent.includes('修订 ${revision}')`,
        'Archived ghost did not draw against Harbor revision ' + revision);
      const dot = await evaluate('qaArchiveDot');
      const view = resolveMap('harbor', revision);
      const frame = openReplay(replayFromArchivedGhost(JSON.stringify(ghost), 'package-test'), resolveMap).seek(0);
      const { x, y, z } = frame.positions[0].sample;
      const [, , aboveGround] = ghost.run.samples[0];
      assert.equal(y, Math.round((view.rideElevation(x, z) + aboveGround) * 1000) / 1000);
      const [px, py] = view.projection(dot.width, dot.height, 18).project([x, y, z]);
      assert.ok(Math.hypot(px - dot.x, py - dot.y) < .01, 'Replay must project the rider on the installed revision');
    } else {
      assert.match(await evaluate('__FORZERO__.ui.replayDetail.textContent'), /缺少地图 harbor 修订 1/);
      assert.equal(await evaluate('typeof globalThis.qaArchiveDot'), 'undefined', 'An uninstalled revision cannot draw an archived rider');
    }
    await evaluate('__FORZERO__.ui.mapReturn.click(); qaRestoreArchiveCanvas(); delete globalThis.qaArchiveDot');
  }
  const probeBuiltIn = () => evaluate(`(() => {
    const { race, ui, courseGround } = __FORZERO__;
    const gas = { gas: true, brake: false, left: false, right: false, sprint: false };
    const probe = (x, z, heading) => {
      ui.exitActivity.click();
      Object.assign(race.rider, { position: courseGround(race.event, [x, 0, z]), heading, speed: 0 });
      for (let tick = 0; tick < 300; tick++) race.step(gas);
      return [race.rider.position[2], race.rider.speed].map(value => Math.round(value * 1000) / 1000);
    };
    return { courses: Array.from(ui.coursePicker.options).map(option => option.value),
      wall: probe(-848, 100, -Math.PI / 2), open: probe(-864, 100, Math.PI / 2) };
  })()`);
  await wait('globalThis.__FORZERO__?.ready', 'Player build did not initialize');
  // Persist the same conditions across the display-only update and both map revisions.
  await evaluate(`(() => {
    const {ui,preferences}=__FORZERO__;
    Object.assign(preferences,{resolution:'fast',aa:'fxaa'});
    for (const [control,value] of [[ui.settingsWeather,'day'],[ui.settingsTraffic,'sparse']]) {
      control.value=value;
      control.dispatchEvent(new Event('change'));
    }
  })()`);
  await travelTo('whut');
  const builtin = await probeBuiltIn();
  assert.ok(builtin.wall[0] > 94 && builtin.wall[0] < 99 && builtin.wall[1] < 1 && builtin.open[0] > 106, 'Built-in collision probe must stop at the WHUT wall and cross the open lane '+JSON.stringify(builtin));
  const benchmarkGraphics = { resolution: budget.quality.resolution, aa: budget.quality.antiAliasing };
  const checkFrameBudget = async label => {
    if (process.env.FORZERO_BROWSER_FUNCTIONAL_ONLY === '1') return;
    const frame = await evaluate(`new Promise(resolve => {
      const game = __FORZERO__;
      Object.assign(game.preferences, ${JSON.stringify(benchmarkGraphics)});
      const gl=game.canvas.getContext('webgl2'), ext=gl.getExtension('WEBGL_debug_renderer_info');
      const gpu=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
      const samples=[];let last, warmup = 12;
      function step(time) {
        if(warmup > 0) warmup--;
        else if(last!==undefined)samples.push(time-last);
        last=time;
        if(samples.length<80)requestAnimationFrame(step);
        else resolve({gpu,p95:samples.sort((a,b)=>a-b)[75],canvas:[game.canvas.width, game.canvas.height],
          resolution:game.preferences.resolution,aa:game.preferences.aa});
      }
      requestAnimationFrame(step);
    })`);
    const software = isSoftwareRenderer(frame.gpu);
    assert.ok(frame.p95 < (software ? budget.softwareP95Ms : budget.hardwareP95Ms), JSON.stringify(frame));
    console.log(label + ' frame p95: ' + frame.p95.toFixed(1) + ' ms on ' + frame.gpu + '.');
  };

  if (browserCase === undefined || browserCase === 'contract') {
    await importPackage(harborText, true);
    await travelTo('harbor');
    assert.equal(await evaluate('__FORZERO__.ui.campusName.textContent'), name);
    // B14: medal dialog dynamically renders installed UGC courses matching total denominator.
    const medalProbe = await evaluate(`(() => {
      const { ui } = __FORZERO__;
      ui.medalButton.click();
      const summary = ui.medalSummary.textContent;
      const items = ui.medalSections.querySelectorAll('.medal-list li').length;
      const headings = [...ui.medalSections.querySelectorAll('.medal-group-title')].map(h => h.textContent);
      ui.medalClose.click();
      return { summary, items, headings };
    })()`);
    const summaryTotal = Number(/\/(\d+)/.exec(medalProbe.summary)?.[1] ?? 0);
    assert.equal(medalProbe.items, summaryTotal, 'Medal dialog rows must equal summary denominator');
    assert.ok(medalProbe.headings.some(text => text.includes(name)), 'Installed UGC map must appear in medal dialog');
    await evaluate('__FORZERO__.ui.startTrial.click()');
    await wait("__FORZERO__.race.phase==='race'", 'Harbor race did not start');
    await evaluate(`(() => {
      const f=__FORZERO__, r=f.race, first=r.event.gates[0], last=r.event.gates.at(-1);
      r.rider.position=f.courseGround(r.event,[first.p[0]-.5,first.p[1],0]);
      r.rider.speed=6;
      window.qaFinishX=last.p[0];
    })()`);
    await key('rawKeyDown');
    await wait('__FORZERO__.race.nextGate===1', 'The first gate did not register');
    await key('keyUp');
    await evaluate(`(() => {
      const f=__FORZERO__, r=f.race, g=r.event.gates.at(-1);
      r.rider.position=f.courseGround(r.event,[qaFinishX-1,g.p[1],0]);
      r.rider.speed=8;
    })()`);
    await key('rawKeyDown');
    await wait('__FORZERO__.race.missedGate', 'Skipping a gate did not prevent the finish');
    await key('keyUp');
    assert.equal(await evaluate('__FORZERO__.race.nextGate'), 1);
    await evaluate('__FORZERO__.ui.exitActivity.click();__FORZERO__.ui.startTrial.click()');
    await wait("__FORZERO__.race.phase==='race'", 'Harbor retry did not start');
    await key('rawKeyDown');
    await wait("__FORZERO__.race.phase==='done'", 'Harbor complete run failed', 45_000);
    await key('keyUp');
    const result = await evaluate(`(() => {
      const f = __FORZERO__, r = f.race;
      const key = f.checkpointRecordKey(r.event,r.rider.vehicle,r.environmentKey);
      return { key, time: r.lastRun.time, splits: r.lastRun.splits };
    })()`);
    assert.equal(result.splits.length, 3);
    assert.equal(result.splits.at(-1), result.time);
    await evaluate('__FORZERO__.ui.exitActivity.click()');
    await key('rawKeyDown');
    await wait('__FORZERO__.race.rider.position[0] > 188 && Math.abs(__FORZERO__.race.rider.speed) < 1', 'The rider did not stop at the visible barrier');
    const collisionX = await evaluate('__FORZERO__.race.rider.position[0]');
    await delay(700);
    const stoppedX = await evaluate('__FORZERO__.race.rider.position[0]');
    await key('keyUp');
    assert.ok(collisionX < 190 && stoppedX < 190 && stoppedX - collisionX < .25,
      'The rider must remain before the visible barrier while accelerating: ' + stoppedX);
    await evaluate(`(() => {
      const f=__FORZERO__,r=f.race;
      r.rider.position=f.courseGround(r.event,[40,0.041,21.8]);
      r.rider.heading=Math.PI/2; r.rider.speed=8;
    })()`);
    await wait("Boolean(__FORZERO__.race.freeHazardNotice) && Math.abs(__FORZERO__.race.rider.position[2])<4", 'Boundary recovery did not return to a road');
    await checkFrameBudget(name);
    await rpc('Page.navigate', { url: origin + '/map-review-update.html' }, sessionId);
    await wait("globalThis.__FORZERO__?.ready && document.title.includes('Map review')", 'Display-only build did not open');
    await travelTo('harbor');
    assert.equal(await evaluate('__FORZERO__.race.event.mapRevision'), '1');
    assert.deepEqual(await evaluate('[__FORZERO__.preferences.weather,__FORZERO__.preferences.traffic]'), ['day','sparse']);
    assert.equal(await evaluate('__FORZERO__.race.best'), result.time);
    await finishHarbor();
    const oldGhost = await exportGhost('Harbor v1');
    assert.equal(oldGhost.course.mapRevision, '1');
    const oldBest = await evaluate(`JSON.parse(localStorage.getItem("forzero-install:desktop-6:"+${JSON.stringify(result.key)}))`);
    assert.equal(oldBest.time, Math.min(result.time, oldGhost.run.time));
    await importPackage(v2, true, /^Harbor（2）已安装。先去别的地图，再回来启用此版本。$/);
    assert.equal(await evaluate('__FORZERO__.race.event.mapRevision'), '1');
    await travelTo('whut');
    await travelTo('harbor');
    assert.equal(await evaluate('__FORZERO__.race.event.mapRevision'), '2');
    assert.equal(await evaluate(`JSON.parse(localStorage.getItem("forzero-install:desktop-6:"+${JSON.stringify(result.key)})).time`), oldBest.time);
    assert.equal(await evaluate('__FORZERO__.race.best'), null, 'Revised map scored against its archived predecessor');
    assert.deepEqual(await evaluate('__FORZERO__.race.historicalBest.run.splits'), oldBest.splits);
    assert.equal(await evaluate('__FORZERO__.race.historicalBest.reason'), '地图修订已变更');
    const oldPage = await evaluate('performance.timeOrigin');
    await rpc('Page.reload', {}, sessionId);
    await wait('performance.timeOrigin !== ' + oldPage + ' && globalThis.__FORZERO__?.ready', 'Player build did not reload');
    await travelTo('harbor');
    assert.equal(await evaluate('__FORZERO__.race.event.mapRevision'), '2');
    assert.equal(await evaluate('__FORZERO__.race.historicalBest.run.time'), oldBest.time);
    const currentMapState = `JSON.stringify([__FORZERO__.race.event.mapRevision, __FORZERO__.race.historicalBest.run,
      localStorage.getItem("forzero-install:desktop-6:"+${JSON.stringify(installedMapPackagesKey)})])`;
    const beforeErrors = await evaluate(currentMapState);
    await importPackage(unknownAsset, false, /unknown-gate-model/);
    await importPackage(incompatible, false, /requires forzero-map version 1/);
    await importPackage(conflicted, false, /revision is already installed/);
    assert.equal(await evaluate(currentMapState), beforeErrors, 'Invalid imports must leave the active map, library and score intact');
    const oldSeed = readRaceEnvironmentKey(oldGhost.course.environment)?.trafficSeed;
    assert.match(oldSeed, /^dc1-[0-6]-[0-9]+$/, 'The first launch must use the versioned traffic schedule');
    await finishHarbor(Number(oldSeed.split('-')[2]));
    const currentGhost = await exportGhost('Harbor v2');
    assert.equal(currentGhost.course.mapRevision, '2');
    assert.equal(currentGhost.course.rulesRevision, RIDE_RULES_REVISION);
    assert.equal(currentGhost.course.layout, oldGhost.course.layout, 'The imports must exercise a collision revision with unchanged route geometry');
    assert.equal(currentGhost.course.environment, oldGhost.course.environment);
    await evaluate('__FORZERO__.ui.exitActivity.click()');
    await importGhost(currentGhost);
    await reviewGhost(currentGhost, '2', true);
    await evaluate('__FORZERO__.ui.exitActivity.click()');
    for (const [revision, rider, expected] of [
      [LEGACY_RIDE_RULES_REVISION, 'Earlier Play', /玩法规则已变更/],
      ['future-ride', 'Future Play', /玩法规则未核实/],
    ]) {
      const ghost = { ...currentGhost, course: { ...currentGhost.course, rulesRevision: revision },
        rider: { ...currentGhost.rider, name: rider } };
      await importGhost(ghost);
      assert.match(await evaluate('__FORZERO__.ui.friendStatus.textContent'), expected,
        'A declared incompatible rules revision must archive even when map, layout and environment agree');
      await reviewGhost(ghost, '2', false);
    }
    const legacyGhost = structuredClone(currentGhost);
    legacyGhost.rider.name = 'Legacy Play';
    delete legacyGhost.course.rulesRevision;
    await importGhost(legacyGhost);
    await reviewGhost(legacyGhost, '2', true);
    await evaluate('__FORZERO__.ui.exitActivity.click(); __FORZERO__.ui.friendButton.click()');
    const readHeadings = `Object.fromEntries(Array.from(document.querySelectorAll('.friend-score')).map(row => [
      row.querySelector('.friend-score-name').textContent, row.closest('ol,ul').previousElementSibling.textContent,
    ]))`;
    let friendHeadings;
    const headingsDeadline = Date.now() + 30_000;
    do {
      friendHeadings = await evaluate(readHeadings);
      if (Object.keys(friendHeadings).length === 4) break;
      assert.ok(Date.now() < headingsDeadline, 'Four rules cohorts did not appear in the friend archive');
      await delay(100);
    } while (true);
    assert.equal(new Set(Object.values(friendHeadings)).size, 4, 'Current, legacy, older and unknown rules must render separate groups');
    assert.match(friendHeadings['Legacy Play'], /规则未核实/);
    assert.match(friendHeadings['Earlier Play'], /玩法规则已变更.*2\.6\.6/);
    assert.match(friendHeadings['Future Play'], /规则未核实.*future-ride/);
    await evaluate('__FORZERO__.ui.friendClose.click()');
    const liveBefore = await evaluate('(() => { const f=__FORZERO__; return [f.race.event.mapRevision, f.courseGround(f.race.event,[50,0,0])[1]]; })()');
    await importGhost(oldGhost);
    assert.equal(await evaluate('__FORZERO__.ui.friendStatus.textContent'), '地图版本不同，影子已归档。', 'An exported older installed revision must import into the friend archive');
    await reviewGhost(oldGhost, '1', false);
    const liveAfter = await evaluate('(() => { const f=__FORZERO__; return [f.race.event.mapRevision, f.courseGround(f.race.event,[50,0,0])[1]]; })()');
    assert.deepEqual(liveAfter, liveBefore, 'Old replay must not change the live revision or terrain');
    const revisedBarrier = await evaluate(`(() => {
      const f = __FORZERO__, rider = f.race.rider;
      Object.assign(rider, { position: f.courseGround(f.race.event, [186, 0, 0]), heading: 0, speed: 0 });
      for (let tick = 0; tick < 600; tick++) f.race.step({gas:true, brake:false, left:false, right:false, sprint:false});
      return [f.race.rider.position[0], f.race.rider.speed];
    })()`);
    assert.ok(revisedBarrier[0] > 203 && revisedBarrier[0] < 205 && revisedBarrier[1] < 1,
      'The live Harbor 2 barrier must still be in place after opening the Harbor 1 replay');
    const beforeMissing = await evaluate('performance.timeOrigin');
    await evaluate(`(() => {
      const key = "forzero-install:desktop-6:"+${JSON.stringify(installedMapPackagesKey)};
      const packs = JSON.parse(localStorage.getItem(key));
      localStorage.setItem(key, JSON.stringify(packs.filter(pack => pack.id !== 'harbor' || pack.mapRevision !== '1')));
    })()`);
    await rpc('Page.reload', {}, sessionId);
    await wait(`performance.timeOrigin !== ${beforeMissing} && globalThis.__FORZERO__?.ready`, 'Only-current map profile did not reload');
    await travelTo('harbor');
    assert.equal(await evaluate('__FORZERO__.race.event.mapRevision'), '2');
    await reviewGhost(oldGhost, null, false);
    await importPackage(harborText, true, /^Harbor（1）已安装。先去别的地图，再回来启用此版本。$/);
    await reviewGhost(oldGhost, '1', false);
    assert.deepEqual(await evaluate('(() => { const f=__FORZERO__; return [f.race.event.mapRevision, f.courseGround(f.race.event,[50,0,0])[1]]; })()'), liveBefore);
    console.log('Player build imported, blocked at ' + collisionX.toFixed(2) + ' m, recovered, required all gates, timed ' +
      result.time.toFixed(2) + ' ms, finished again after a display-only update, and replayed both installed revisions.');
  }

  if (browserCase === undefined || browserCase === 'handoff') {
    await importPackage(crossingText,true);
    await travelTo(crossing.id);
    assert.equal(await evaluate('__FORZERO__.race.event.campus'),crossing.id);
    const crossingRun = await evaluate(`(() => {
      const f = __FORZERO__, { race, ui } = f;
      ui.exitActivity.click();
      ui.startTrial.click();
      for (let i = 0; i < 1000 && race.phase === 'count'; i++) race.step();
      (${followCourse})(f, 60);
      return { id: race.event.id, phase: race.phase, splits: race.lastRun?.splits, time: race.lastRun?.time };
    })()`);
    assert.equal(crossingRun.id, crossing.courses[0].id);
    assert.equal(crossingRun.phase, 'done', JSON.stringify(crossingRun));
    assert.equal(crossingRun.splits.length, crossing.courses[0].gates.length);
    assert.equal(crossingRun.splits.at(-1), crossingRun.time);
    console.log('Author kit bridge course finished through all three gates in ' + (crossingRun.time / 1000).toFixed(2) + ' s.');
    await evaluate('__FORZERO__.ui.exitActivity.click()');
    await importPackage(handoffText, true);
    await travelTo(handoff.id);
    assert.equal(await evaluate('__FORZERO__.ui.campusName.textContent'), handoff.name);
    assert.equal(await evaluate('__FORZERO__.race.event.id'), 'tailrace-sprint');
    const tested = await evaluate(`(() => {
      const f = __FORZERO__, r = f.race, ui = f.ui;
      const accelerate = { gas: true, brake: false, left: false, right: false, sprint: false };
      const gates = r.event.gates;
      const start = () => {
        ui.exitActivity.click();
        ui.startTrial.click();
        for (let i = 0; i < 1000 && r.phase === 'count'; i++) r.step();
        if (r.phase !== 'race') throw Error('Alderwick timing did not start');
      };
      const pass = gate => {
        r.rider.position = f.courseGround(r.event, gate.p.map((p, i) => p - 0.5 * gate.f[i]));
        r.rider.heading = Math.atan2(gate.f[2], gate.f[0]);
        r.rider.speed = 7;
        for (let i = 0; i < 24 && r.phase === 'race'; i++) r.step(accelerate);
      };
      start();
      pass(gates[0]);
      pass(gates[2]);
      pass(gates[3]);
      const missBlocked = r.phase === 'race' && r.nextGate === 1 && r.missedGate;
      start();
      (${followCourse})(f, 60);
      const finish = r.lastRun && { timeMs: r.lastRun.time, splits: r.lastRun.splits };
      ui.exitActivity.click();
      r.rider.position = f.courseGround(r.event, [24, 0, 7]);
      r.rider.heading = Math.PI / 2;
      for (let i = 0; i < 600; i++) r.step(accelerate);
      const collision = { z: r.rider.position[2], speed: r.rider.speed };
      r.rider.position = f.courseGround(r.event, [152, 0, 38]);
      r.rider.heading = Math.atan2(1, 2);
      r.rider.speed = 8;
      for (let i = 0; i < 360 && !r.freeHazardNotice; i++) r.step(accelerate);
      return { missBlocked, finish, collision, recovery: {
        recovered: Boolean(r.freeHazardNotice), paved: r.rider.paved, position: r.rider.position,
      } };
    })()`);
    assert.equal(tested.missBlocked, true, 'Alderwick may not finish without passing the second gate');
    assert.equal(tested.finish?.splits.length, handoff.courses[0].gates.length, 'Alderwick must finish through gameplay physics');
    assert.equal(tested.finish.splits.at(-1), tested.finish.timeMs);
    assert.ok(tested.collision.z > 23 && tested.collision.z < 25 && tested.collision.speed < 1, JSON.stringify(tested.collision));
    assert.equal(tested.recovery.recovered && tested.recovery.paved, true, JSON.stringify(tested.recovery));
    await checkFrameBudget(handoff.name);
    const handoffPage = await evaluate('performance.timeOrigin');
    await rpc('Page.reload', {}, sessionId);
    await wait('performance.timeOrigin !== ' + handoffPage + ' && globalThis.__FORZERO__?.ready', 'Receiving player could not relaunch');
    await travelTo(handoff.id);
    assert.equal(await evaluate('__FORZERO__.race.event.mapRevision'), handoff.mapRevision);
    await travelTo('whut');
    assert.deepEqual(await probeBuiltIn(), builtin, 'Returning from the authored map must restore built-in routes and collision');
    console.log('Independent author handoff passed: ' + handoff.name + ', ' + handoffTriangles + ' triangles, ' + handoffCells +
      ' mesh cells, barrier at ' + tested.collision.z.toFixed(2) + ' m, timed ' + tested.finish.timeMs.toFixed(2) +
      ' ms, recovered and reloaded.');
  }

  if (browserCase === undefined || browserCase === 'lock') {
    const lockText = deckFixture;
    const authoredLock = JSON.parse(lockText);
    await importPackage(lockText, true);
    await travelTo(authoredLock.id);
    assert.equal(await evaluate('__FORZERO__.ui.campusName.textContent'), authoredLock.name);
    for (const course of authoredLock.courses) {
      const run = await evaluate(`(() => {
        const f = __FORZERO__, { race, ui } = f;
        ui.exitActivity.click();
        ui.coursePicker.value = ${JSON.stringify(course.id)};
        ui.coursePicker.dispatchEvent(new Event('change'));
        ui.startTrial.click();
        for (let i = 0; i < 1000 && race.phase === 'count'; i++) race.step();
        (${followCourse})(f, 420);
        return { id: race.event.id, phase: race.phase, nextGate: race.nextGate, position: race.rider.position,
          timeMs: race.lastRun?.time, splits: race.lastRun?.splits };
      })()`);
      assert.equal(run.id, course.id);
      assert.equal(run.phase, 'done', JSON.stringify(run));
      assert.equal(run.splits.length, course.gates.length);
      assert.equal(run.splits.at(-1), run.timeMs);
      console.log('Deck fixture ' + run.id + ' finished with ' + run.splits.length + ' gates in ' + run.timeMs.toFixed(2) + ' ms.');
    }
    await evaluate('__FORZERO__.ui.exitActivity.click()');
    await checkFrameBudget(authoredLock.name);

    // Test two-step map package deletion from Settings while another map is active, plus reload persistence.
    await travelTo('whut');
    const deletedViaUi = await evaluate(`(() => {
      if (!__FORZERO__.ui.settingsDialog.open) __FORZERO__.openSettings();
      const manage = document.querySelector('#mapPackageManage');
      const select = document.querySelector('#mapPackageSelect');
      const del = document.querySelector('#mapPackageDelete');
      const status = document.querySelector('#mapPackageStatus');
      const key = ${JSON.stringify(authoredLock.id + '@' + authoredLock.mapRevision)};
      const beforeVisible = !manage.hidden && [...select.options].some(o => o.value === key);
      select.value = key;
      select.dispatchEvent(new Event('change'));
      del.click();
      const confirming = del.textContent === '确认删除' && /再次点击确认删除/.test(status.textContent);
      del.click();
      const afterOptions = [...select.options].map(o => o.value);
      const afterStatus = status.textContent;
      __FORZERO__.closeSettings();
      __FORZERO__.arriveAtStation();
      __FORZERO__.ui.travel.click();
      const inStation = Boolean(__FORZERO__.ui.travelChoices.querySelector('[data-destination=${authoredLock.id}]'));
      __FORZERO__.ui.travelClose.click();
      return { beforeVisible, confirming, stillListed: afterOptions.includes(key), afterStatus, inStation };
    })()`);
    assert.equal(deletedViaUi.beforeVisible, true);
    assert.equal(deletedViaUi.confirming, true);
    assert.equal(deletedViaUi.stillListed, false);
    assert.match(deletedViaUi.afterStatus, /已删除/);
    assert.equal(deletedViaUi.inStation, false, 'Deleted map must disappear from travel station');
    const beforeReloadOrigin = await evaluate('performance.timeOrigin');
    await rpc('Page.reload', {}, sessionId);
    await wait('performance.timeOrigin !== ' + beforeReloadOrigin + ' && globalThis.__FORZERO__?.ready', 'Reload after map deletion failed');
    const persistedGone = await evaluate(`(() => {
      __FORZERO__.openSettings();
      const key = ${JSON.stringify(authoredLock.id + '@' + authoredLock.mapRevision)};
      const listed = [...document.querySelector('#mapPackageSelect').options].some(o => o.value === key);
      __FORZERO__.closeSettings();
      __FORZERO__.arriveAtStation();
      __FORZERO__.ui.travel.click();
      const inStation = Boolean(__FORZERO__.ui.travelChoices.querySelector('[data-destination=${authoredLock.id}]'));
      __FORZERO__.ui.travelClose.click();
      return !listed && !inStation;
    })()`);
    assert.equal(persistedGone, true, 'Deleted map must stay uninstalled after browser reload');
  }

  async function verifyMapWorkshop(platform) {
    const map = { ...JSON.parse(deckFixture), id:'workshop-demo', mapRevision:'1' };
    await importPackage(map, true);
    await travelTo(map.id, map.name);
    const openFiles = `__FORZERO__.openSettings(); document.querySelector('[aria-controls="settingsFiles"]').click();`;
    const openEditor = async () => {
      await evaluate(`${openFiles}
        document.getElementById('mapPackageEdit').click()`);
      await wait("document.querySelector('#mapEditorDialog').open && !document.querySelector('#mapEditorSave').disabled",
        platform + ' map editor initialization');
    };
    await openEditor();
    const fields = `const doc = document.querySelector('#mapEditorHost iframe').contentDocument;
      const input = label => [...doc.querySelectorAll('#inspector label')].find(el => el.firstChild.textContent === label).querySelector('input');
      const change = (label, value) => { input(label).value = value; input(label).dispatchEvent(new Event('change')); };`;
    const ready = await evaluate(`(() => {
      ${fields}
      const result = [input('地图名').value, input('修订').value, doc.querySelector('#canvas').clientWidth > 0,
        doc.documentElement.scrollWidth <= doc.documentElement.clientWidth + 1];
      document.getElementById('mapEditorClose').click();
      return result;
    })()`);
    assert.deepEqual(ready, [map.name,'2',true,true], platform + ' editor layout and original map');
    assert.equal(await evaluate("document.querySelector('#mapEditorHost iframe') === null"), true);
    await openEditor();
    const edited = await evaluate(`(() => {
      ${fields}
      const save = document.querySelector('#mapEditorSave');
      change('地图名','Workshop test');
      change('修订','1');
      save.click();
      const conflict = document.querySelector('#mapEditorDialog').open && document.querySelector('#mapEditorStatus').hasAttribute('data-error');
      change('修订','2');
      save.click();
      const select = document.querySelector('#mapPackageSelect');
      const actions = ['Edit','Export','Delete'].map(id => document.getElementById('mapPackage'+id).getBoundingClientRect());
      return [conflict, document.querySelector('#mapEditorDialog').open, select.value, [...select.options].map(o => o.value),
        __FORZERO__.race.event.mapRevision, actions.every(r => r.width > 0 && r.left >= 0 && r.right <= innerWidth)];
    })()`);
    assert.deepEqual(edited, [true,false,'workshop-demo@2',['workshop-demo@1','workshop-demo@2'],'1',true], platform + ' edit in place');
    const directory = await mkdtemp(join(tmpdir(), 'forzero-workshop-'));
    let exported;
    try {
      await rpc('Browser.setDownloadBehavior', { behavior:'allow', downloadPath:directory });
      const cancelled = await evaluate(`(() => {
        const del = document.getElementById('mapPackageDelete');
        del.click();
        document.getElementById('mapPackageExport').click();
        return !del.hasAttribute('data-confirm') && document.getElementById('mapPackageStatus').textContent.includes('workshop-demo-2.json');
      })()`);
      assert.equal(cancelled, true, 'Export cancels pending deletion');
      const file = 'workshop-demo-2.json';
      const end = Date.now() + 15000;
      while (!(await readdir(directory)).includes(file)) {
        assert.ok(Date.now() < end, platform + ' map download');
        await delay(100);
      }
      exported = await readFile(join(directory,file),'utf8');
      assert.deepEqual(JSON.parse(exported), { ...parseMapPackage(JSON.stringify(map)), name:'Workshop test', mapRevision:'2' });
    } finally {
      await rpc('Browser.setDownloadBehavior', { behavior:'default' });
      await rm(directory, { recursive:true, force:true });
    }
    const remaining = await evaluate(`(() => {
      const del = document.getElementById('mapPackageDelete');
      const select = document.getElementById('mapPackageSelect');
      del.click();
      select.value = 'workshop-demo@1';
      select.dispatchEvent(new Event('change'));
      const cancelled = !del.hasAttribute('data-confirm');
      select.value = 'workshop-demo@2';
      select.dispatchEvent(new Event('change'));
      del.click(); del.click();
      __FORZERO__.closeSettings();
      return [cancelled, select.value, select.options.length];
    })()`);
    assert.deepEqual(remaining, [true,'workshop-demo@1',1]);
    await travelTo('whut');
    await importPackage(exported, true);
    await travelTo(map.id,'Workshop test');
    assert.equal(await evaluate('__FORZERO__.race.event.mapRevision'), '2');
    console.log(platform + ' workshop passed edit, conflict, export, delete, re-import and travel.');
  }

  if (browserCase === 'published') {
    const mobile = readBuildManifest(buildDir, pkg).mobile;
    checkBuildFile(buildDir, mobile);
    const library = `localStorage.getItem("forzero-install:"+document.querySelector('meta[name=forzero-platform]').content+":"+${JSON.stringify(installedMapPackagesKey)})`;
    for (const platform of ['desktop', 'offline mobile']) {
      if (platform === 'offline mobile') {
        const before = await evaluate('performance.timeOrigin');
        await rpc('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 }, sessionId);
        await rpc('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 }, sessionId);
        const url = pathToFileURL(join(buildDir, mobile.file)).href;
        const result = await rpc('Page.navigate', { url }, sessionId);
        assert.ok(!result.errorText, result.errorText);
        await wait(`performance.timeOrigin !== ${before} && location.protocol === 'file:' && globalThis.__FORZERO__?.ready && navigator.maxTouchPoints === 2`,
          'Offline touch build did not initialize');
        await travelTo('whut');
      }
      const originalLibrary = await evaluate(library);
      assert.deepEqual(JSON.parse(originalLibrary ?? '[]'), [], platform + ' must start with a clean library');
      for (const file of releaseMapPacks) {
        const text = files.get(file);
        const pack = JSON.parse(text);
        const expected = pack.courses.map(course => course.id);
        const caption = pack.id === 'tai-tam-tuk' ? '香港大潭笃水塘与柏架山道' : pack.name;
        if (pack.id === 'tai-tam-tuk') assert.equal(pack.name, '香港 · 大潭笃水塘 & 柏架山道');
        await travelTo(pack.id, caption);
        assert.deepEqual(await evaluate('[...__FORZERO__.ui.coursePicker.options].map(option => option.value)'),
          expected, platform + ' courses before importing any files');
        for (const courseId of expected) {
          const started = await evaluate(`(() => {
            const { ui, race } = __FORZERO__;
            ui.coursePicker.value = ${JSON.stringify(courseId)};
            ui.coursePicker.dispatchEvent(new Event('change', { bubbles: true }));
            ui.startTrial.click();
            return [race.event.id, race.event.mapRevision, ['count', 'race'].includes(race.phase)];
          })()`);
          assert.deepEqual(started, [courseId, pack.mapRevision, true], platform + ' default start ' + courseId);
          await evaluate('__FORZERO__.ui.exitActivity.click()');
        }
        await travelTo('whut');
        assert.equal(await evaluate(library), originalLibrary);
        // Existing 5.0.0 downloads must still import without duplicating the official destination.
        await importPackage(text, true);
        assert.equal(await evaluate(library), originalLibrary, 'An identical reimport must not create a library entry');
        await travelTo(pack.id, caption);
        assert.deepEqual(await evaluate('[...__FORZERO__.ui.coursePicker.options].map(option => option.value)'), expected);
        await evaluate('__FORZERO__.ui.startTrial.click()');
        await wait('["count","race"].includes(__FORZERO__.race.phase)', file + ' did not enter the race after reimport');
        await travelTo('whut');
        console.log(platform + ' · ' + file + ' visible before import, ' + expected.length + ' races started and reimport passed.');
      }
      await verifyMapWorkshop(platform);
    }
  }
} finally {
  await browser?.close();
  await new Promise(done => server.close(done));
}
