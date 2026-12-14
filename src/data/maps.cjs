// @ts-check
'use strict';

/**
 * @typedef {'fixed' | 'seed' | 'network'} RouteSource
 * @typedef {{ minX: number, maxX: number, minZ: number, maxZ: number }} MapBounds
 * @typedef {{ name: string, station: string, arrival: readonly number[], heading: number, bounds: Readonly<MapBounds> }} MapDisplay
 * @typedef {{ title: string, button: string, free: string, zoom: string, freeZoom?: string, stationHint: string, rotation?: number }} MapLabels
 * @typedef {object} MapDefinition
 * @property {string} id
 * @property {string} mapRevision
 * @property {MapDisplay} display
 * @property {MapLabels} labels
 * @property {readonly string[]} fixedCourses
 * @property {{ revision: string }} [workshop]
 * @property {{ prefix: string, version: number, generator: string }} [seed]
 * @property {string} [legacyNetworkRevision]
 * @property {readonly RouteSource[]} online
 * @property {number} [sceneSeed]
 * @property {string} [recordPrefix]
 */

/** @type {Map<string, Map<string, Readonly<MapDefinition>>>} */
const revisions = new Map();
/** @type {Map<string, Readonly<MapDefinition>>} */
const current = new Map();

/** @param {MapDefinition} definition @param {{makeCurrent?: boolean}} [options] @returns {Readonly<MapDefinition>} */
function registerMapDefinition(definition, { makeCurrent = true } = {}) {
  const { id, mapRevision, display, labels, fixedCourses, workshop, seed, online } = definition;
  if (!/^[a-z][a-z0-9-]{0,47}$/.test(id) || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(mapRevision)) {
    throw new Error('Invalid map identity: ' + id + '@' + mapRevision);
  }
  let versions = revisions.get(id);
  if (!versions) revisions.set(id, versions = new Map());
  if (versions.has(mapRevision)) throw new Error('Map revision already registered: ' + id + '@' + mapRevision);
  const copy = Object.freeze({
    ...definition,
    display: Object.freeze({ ...display, arrival: Object.freeze([...display.arrival]), bounds: Object.freeze({ ...display.bounds }) }),
    labels: Object.freeze({ ...labels }),
    fixedCourses: Object.freeze([...fixedCourses]),
    workshop: workshop && Object.freeze({ ...workshop }),
    seed: seed && Object.freeze({ ...seed }),
    online: Object.freeze([...online]),
  });
  versions.set(mapRevision, copy);
  if (makeCurrent) current.set(id, copy);
  return copy;
}

/** @param {string} id @param {string | null} [mapRevision] @returns {Readonly<MapDefinition> | null} */
function mapDefinition(id, mapRevision) {
  return (mapRevision == null ? current.get(id) : revisions.get(id)?.get(mapRevision)) ?? null;
}

/** @param {string} id @param {string} mapRevision */
function selectMapRevision(id, mapRevision) {
  const definition = mapDefinition(id, mapRevision);
  if (!definition) return false;
  current.set(id, definition);
  return true;
}

/** @param {string} id @param {string} mapRevision */
function unregisterMapDefinition(id, mapRevision) {
  const versions = revisions.get(id);
  if (!versions?.delete(mapRevision)) return;
  if (current.get(id)?.mapRevision === mapRevision) current.delete(id);
  if (!versions.size) revisions.delete(id);
}

function mapDefinitions() {
  return [...current.values()];
}

/** @param {string} id @param {RouteSource} source @param {string | null} [mapRevision] */
function supportsRouteSource(id, source, mapRevision) {
  const map = mapDefinition(id, mapRevision);
  if (!map) return false;
  if (source === 'fixed') return map.fixedCourses.length > 0;
  if (source === 'network') return Boolean(map.workshop);
  return Boolean(map.seed);
}

registerMapDefinition({
  id: 'szu', mapRevision: '2.6.6',
  display: { name: '深圳大学 · 粤海校区', station: '深大站', arrival: [309.29844249539167, .041, -221.60334527996855], heading: 0,
    bounds: { minX: -448, maxX: 437, minZ: -448, maxZ: 485 } },
  labels: { title: '校园俯视地图', button: '校园小地图', free: '校内外道路', zoom: '看全校', freeZoom: '看校外', stationHint: '沿校门可接入校外公路' },
  fixedCourses: ['libraries', 'lakes', 'teaching', 'ring', 'endurance', 'dujuan-climb', 'dujuan-descent', 'lixiang-park', 'canghai-tech'],
  workshop: { revision: 'szu-network-v1' }, seed: { prefix: 'S', version: 2, generator: 'shenzhen' },
  online: ['fixed', 'seed', 'network'],
});
registerMapDefinition({
  id: 'ucl', mapRevision: '2.6.6',
  display: { name: '伦敦 · Bloomsbury', station: 'UCL 旅行站', arrival: [11, .041, 0], heading: 0,
    bounds: { minX: -273, maxX: 453, minZ: -194, maxZ: 566 } },
  labels: { title: 'Bloomsbury 地图', button: '街区小地图', free: 'Bloomsbury 街道', zoom: '看街区', stationHint: '旅行站位于 Gower Street 校门旁', rotation: .56 },
  fixedCourses: ['quad-sprint', 'square-circuit', 'bloomsbury-endurance', 'medical-chicane', 'st-pancras-squares', 'store-museum-gp', 'alleyway-slalom'],
  workshop: { revision: 'ucl-network-v1' }, seed: { prefix: 'U', version: 2, generator: 'london' },
  online: ['fixed', 'seed', 'network'], sceneSeed: 248091, recordPrefix: 'london-bloomsbury-2:',
});
registerMapDefinition({
  id: 'shunde', mapRevision: '2.6.6',
  display: { name: '佛山顺德 · 顺峰山公园', station: '牌坊广场', arrival: [10, .041, 0], heading: Math.PI,
    bounds: { minX: -162, maxX: 460, minZ: -56, maxZ: 306 } },
  labels: { title: '顺峰山公园导览图', button: '顺峰山导览', free: '顺峰山园路', zoom: '看全园', stationHint: '旅行站位于牌坊广场' },
  fixedCourses: ['qingyun-lake', 'shenbu-climb', 'shenbu-descent', 'shunde-endurance'],
  legacyNetworkRevision: 'shunde-network-v1', online: ['fixed'], recordPrefix: 'shunde-qingyun-1:',
});
registerMapDefinition({
  id: 'shunde2', mapRevision: '2.6.6fork-b7',
  display: { name: '华南 · 栖霭湖山道', station: '雾楹门广场', arrival: [0, .9 + .041, -14.3], heading: Math.PI,
    bounds: { minX: -175, maxX: 420, minZ: -75, maxZ: 725 } },
  labels: { title: '栖霭湖山道导览图', button: '栖霭湖山道导览', free: '栖霭湖山道周边道路', zoom: '看全园', stationHint: '旅行站位于雾楹门广场' },
  fixedCourses: ['shunde2-lake', 'shunde2-climb', 'shunde2-descent', 'shunde2-grand'],
  workshop: { revision: 'shunde2-network-v1' }, seed: { prefix:'Q',version:1,generator:'workshop' },
  online: ['fixed'], recordPrefix: 'shunde2-loop-3:',
});

registerMapDefinition({
  id: 'gdut', mapRevision: 'gdut-1',
  display: { name: '广东工业大学 · 大学城校区', station: '广工南门站', arrival: [381.6, .041, 570.28], heading: -Math.PI / 2,
    bounds: { minX: -1080, maxX: 1110, minZ: -1080, maxZ: 684 } },
  labels: { title: '广工大学城校区', button: '广工小地图', free: '大学城校道', zoom: '看全校', stationHint: '沿知行大道向北，东侧是工学一号馆' },
  fixedCourses: ['gongyi','tuanknot','dorm-express','cricket','outer-ring','grove-crossing'],
  workshop: { revision:'gdut-network-v1' }, seed:{prefix:'G',version:1,generator:'campus'},
  online: ['fixed','seed','network'], sceneSeed: 23517,
});
registerMapDefinition({
  id: 'zzu', mapRevision: 'zzu-1',
  display: { name: '郑州大学 · 主校区', station: '郑大南门站', arrival: [-35.1, .041, 1026], heading: -Math.PI / 2,
    bounds: { minX: -598, maxX: 664, minZ: -1170, maxZ: 1140 } },
  labels: { title: '郑大主校区', button: '郑大小地图', free: '河园校道', zoom: '看全校', stationHint: '由五星广场东侧沿天健大道前往钟楼' },
  fixedCourses: ['yuanhe','meihu','four-gardens','heyuan','houshan','houshan-trail'],
  workshop: { revision:'zzu-network-v1' }, seed:{prefix:'Z',version:1,generator:'campus'},
  online: ['fixed','seed','network'], sceneSeed: 45001,
});

registerMapDefinition({
  id:'whut', mapRevision:'whut-1',
  display:{name:'武汉理工大学', station:'南湖智园站', arrival:[-867.68,.041,76.16], heading:Math.atan2(9,44),
    bounds:{minX:-1470,maxX:1510,minZ:-1160,maxZ:1400}},
  labels:{title:'武汉理工大学',button:'武理小地图',free:'武理校道',zoom:'看全校',stationHint:'从智园出发，经博学楼前路去鉴湖'},
  fixedCourses:['morning','lake-ring','campus-link','night-return','avenue','bole'],
  workshop:{revision:'whut-network-v1'},seed:{prefix:'W',version:1,generator:'campus'},
  online:['fixed','seed','network'],sceneSeed:42070,
});

const CAMPUS_NETWORKS = Object.freeze(Object.fromEntries(mapDefinitions().map(map => [
  map.id, map.workshop?.revision ?? map.legacyNetworkRevision ?? null,
])));

module.exports = { CAMPUS_NETWORKS, mapDefinition, mapDefinitions, registerMapDefinition, selectMapRevision, unregisterMapDefinition, supportsRouteSource };
