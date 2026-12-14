// @ts-check
'use strict';

const { mapDefinition } = require('./maps.cjs');
const { districtRules } = require('./district-rules.cjs');

/** @typedef {'trigger' | 'exit'} DistrictZoneKind */
/** @typedef {{id: string, name: string, kind: DistrictZoneKind, x: number, z: number, radius: number}} DistrictZone */
/** @typedef {{sceneId: string, sceneRevision: string, mapId: string, mapRevision: string, courseId: string, rulesId: string, rulesRevision: string}} DistrictSceneRef */
/** @typedef {DistrictSceneRef & {start: Readonly<{x: number, z: number, heading: number}>, zones: readonly Readonly<DistrictZone>[]}} DistrictScene */

/** @type {Map<string, Readonly<DistrictScene>>} */
const scenes = new Map();
const UCL_DISTRICT_SCENE = Object.freeze({ sceneId: 'ucl-district-chase', sceneRevision: '1' });
const SZU_DISTRICT_SCENE = Object.freeze({ sceneId: 'szu-district-chase', sceneRevision: '1' });
const SHUNDE2_DISTRICT_SCENE = Object.freeze({ sceneId: 'shunde2-district-chase', sceneRevision: '1' });
const sceneToken = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

/** @param {DistrictScene} scene @returns {Readonly<DistrictScene>} */
function registerDistrictScene(scene) {
  const { sceneId, sceneRevision, mapId, mapRevision, courseId, rulesId, rulesRevision, start, zones } = scene;
  const key = sceneId + '@' + sceneRevision;
  const map = mapDefinition(mapId, mapRevision);
  if (!sceneToken.test(sceneId) || !sceneToken.test(sceneRevision) || scenes.has(key) ||
      !map?.fixedCourses.includes(courseId) || !map.online.includes('fixed') || !districtRules(rulesId, rulesRevision) ||
      ![start.x, start.z, start.heading].every(Number.isFinite)) {
    throw new Error('Invalid district scene: ' + key);
  }
  if (new Set(zones.map(zone => zone.id)).size !== zones.length ||
      !zones.some(zone => zone.kind === 'trigger') || !zones.some(zone => zone.kind === 'exit') ||
      zones.some(zone => !sceneToken.test(zone.id) || !zone.name || !['trigger', 'exit'].includes(zone.kind) ||
        ![zone.x, zone.z, zone.radius].every(Number.isFinite) || zone.radius <= 0)) {
    throw new Error('Invalid district zones: ' + key);
  }
  const registered = Object.freeze({ ...scene, start: Object.freeze({ ...start }),
    zones: Object.freeze(zones.map(zone => Object.freeze({ ...zone }))) });
  scenes.set(key, registered);
  return registered;
}

/** @param {{sceneId: string, sceneRevision: string}} [ref] @returns {Readonly<DistrictScene> | null} */
function districtScene(ref = UCL_DISTRICT_SCENE) {
  return scenes.get(ref.sceneId + '@' + ref.sceneRevision) ?? null;
}

/** @param {DistrictScene} scene @returns {DistrictSceneRef} */
function districtSceneReference({ sceneId, sceneRevision, mapId, mapRevision, courseId, rulesId, rulesRevision }) {
  return { sceneId, sceneRevision, mapId, mapRevision, courseId, rulesId, rulesRevision };
}

/** @param {Readonly<DistrictScene>} scene @param {number} x @param {number} z @param {DistrictZoneKind} kind */
function districtChaseZoneAt(scene, x, z, kind) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  return scene.zones.find(zone => zone.kind === kind && Math.hypot(zone.x - x, zone.z - z) <= zone.radius) ?? null;
}

/** @returns {Readonly<DistrictScene>[]} */
function districtScenes() {
  return [...scenes.values()];
}

/** @param {string} mapId @returns {Readonly<DistrictScene> | null} */
function districtSceneForMap(mapId) {
  return [...scenes.values()].find(scene => scene.mapId === mapId) ?? null;
}

registerDistrictScene({
  ...UCL_DISTRICT_SCENE,
  mapId: 'ucl', mapRevision: '2.6.6', courseId: 'square-circuit',
  rulesId: 'district-chase', rulesRevision: '1',
  start: { x: 120, z: 180, heading: -Math.PI / 2 },
  zones: [
    { id: '1', kind: 'trigger', name: 'Gordon Square 西北角', x: 120, z: 79, radius: 8 },
    { id: '2', kind: 'trigger', name: 'Gordon Square 东北角', x: 213, z: 79, radius: 8 },
    { id: 'A', kind: 'exit', name: 'Gower Place 西口', x: 1, z: -81, radius: 8 },
    { id: 'B', kind: 'exit', name: 'Upper Woburn Place 东口', x: 335, z: -51, radius: 8 },
  ],
});

registerDistrictScene({
  ...SZU_DISTRICT_SCENE,
  mapId: 'szu', mapRevision: '2.6.6', courseId: 'libraries',
  rulesId: 'district-chase', rulesRevision: '1',
  start: { x: -52, z: 15, heading: -0.23 },
  zones: [
    { id: '1', kind: 'trigger', name: '汇智楼南侧广场', x: -2, z: 91, radius: 9 },
    { id: '2', kind: 'trigger', name: '中部教学路', x: 78, z: -23, radius: 9 },
    { id: 'A', kind: 'exit', name: '东侧联络道口', x: 139, z: 53, radius: 9 },
    { id: 'B', kind: 'exit', name: '立德门内侧口', x: -92, z: 39, radius: 9 },
  ],
});

registerDistrictScene({
  ...SHUNDE2_DISTRICT_SCENE,
  mapId: 'shunde2', mapRevision: '2.6.6fork-b7', courseId: 'shunde2-lake',
  rulesId: 'district-chase', rulesRevision: '1',
  start: { x: 0, z: -14, heading: -Math.PI },
  zones: [
    { id: '1', kind: 'trigger', name: '栖霭西堤弯', x: -108, z: 106, radius: 10 },
    { id: '2', kind: 'trigger', name: '槿港引道', x: 210, z: 13, radius: 10 },
    { id: 'A', kind: 'exit', name: '苇汐桥口', x: 399, z: 90, radius: 10 },
    { id: 'B', kind: 'exit', name: '栖霭西堤北口', x: -78, z: 285, radius: 10 },
  ],
});

registerDistrictScene({
  sceneId:'gdut-district-chase', sceneRevision:'1',
  mapId:'gdut', mapRevision:'gdut-1', courseId:'tuanknot',
  rulesId:'district-chase', rulesRevision:'1',
  start:{x:381.6,z:6.36,heading:0},
  zones:[
    {id:'1',kind:'trigger',name:'教学中路',x:468.52,z:-114.48,radius:9},
    {id:'2',kind:'trigger',name:'勤奋广场南路',x:468.52,z:89.04,radius:9},
    {id:'A',kind:'exit',name:'教学西廊',x:235.32,z:-114.48,radius:9},
    {id:'B',kind:'exit',name:'工学三号馆',x:610.56,z:169.6,radius:9},
  ],
});

registerDistrictScene({
  sceneId:'zzu-district-chase', sceneRevision:'1',
  mapId:'zzu', mapRevision:'zzu-1', courseId:'heyuan',
  rulesId:'district-chase', rulesRevision:'1',
  start:{x:62.1,z:4.05,heading:-Math.PI/2},
  zones:[
    {id:'1',kind:'trigger',name:'毓秀路',x:66.15,z:-87.75,radius:9},
    {id:'2',kind:'trigger',name:'元和广场',x:178.2,z:12.15,radius:9},
    {id:'A',kind:'exit',name:'岁寒桥',x:-85.05,z:-183.6,radius:9},
    {id:'B',kind:'exit',name:'凌波桥东',x:-109.35,z:101.25,radius:9},
  ],
});

registerDistrictScene({
  sceneId:'whut-district-chase',sceneRevision:'1',mapId:'whut',mapRevision:'whut-1',courseId:'lake-ring',
  rulesId:'district-chase',rulesRevision:'1',
  start:{x:399.84,z:-10.88,heading:.16},
  zones:[
    {id:'1',kind:'trigger',name:'鉴湖东门',x:497.76,z:5.44,radius:9},
    {id:'2',kind:'trigger',name:'鉴湖站',x:242.08,z:-35.36,radius:9},
    {id:'A',kind:'exit',name:'北院球场',x:380.8,z:-227.12,radius:10},
    {id:'B',kind:'exit',name:'鉴湖大门',x:365.84,z:121.04,radius:9},
  ],
});

module.exports = {
  UCL_DISTRICT_SCENE, SZU_DISTRICT_SCENE, SHUNDE2_DISTRICT_SCENE,
  districtScene, districtScenes, districtSceneForMap, districtSceneReference, districtChaseZoneAt, registerDistrictScene,
};
