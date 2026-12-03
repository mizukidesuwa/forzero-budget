// @ts-check
import { legacyShunde2CourierNames, shunde2Names as names } from './shunde2-places.js';

/** @typedef {{ id: string, name: string, district: string, courseId: string, gateIndex: number }} CourierSite */

/** @type {Readonly<Record<string, readonly CourierSite[]>>} */
export const COURIER_SITE_SPECS = {
  szu: [
    { id: 'huiwen-square', name: '汇文楼广场', courseId: 'endurance', gateIndex: 0, district: '北区书院' },
    { id: 'huidian-north', name: '汇典楼 · 北馆', courseId: 'libraries', gateIndex: 1, district: '图书馆群' },
    { id: 'huizhi-south', name: '汇智楼 · 南馆', courseId: 'libraries', gateIndex: 2, district: '图书馆群' },
    { id: 'conference-center', name: '演会中心', courseId: 'libraries', gateIndex: 8, district: '中央广场' },
    { id: 'yuanping-gym', name: '元平体育馆', courseId: 'canghai-tech', gateIndex: 11, district: '体育中心' },
    { id: 'wenshan-lakeside', name: '文山湖畔', courseId: 'lakes', gateIndex: 1, district: '双湖绿道' },
    { id: 'dujuan-ridge', name: '杜鹃山脊', courseId: 'dujuan-climb', gateIndex: 7, district: '山地坡道' },
    { id: 'lide-gate', name: '立德门', courseId: 'lixiang-park', gateIndex: 1, district: '西门大道' },
    { id: 'lixiang-park', name: '荔香公园 · 南山明珠', courseId: 'lixiang-park', gateIndex: 3, district: '市政公园' },
    { id: 'southizzahut', name: 'Southizzahut 大厦 · 深南大道', courseId: 'lixiang-park', gateIndex: 5, district: '科技大道' },
  ],
  ucl: [
    { id: 'main-quad', name: 'UCL · Main Quad', courseId: 'quad-sprint', gateIndex: 0, district: 'Gower St' },
    { id: 'cruciform', name: 'Cruciform Building', courseId: 'quad-sprint', gateIndex: 1, district: 'Gower St' },
    { id: 'student-centre', name: 'Student Centre', courseId: 'alleyway-slalom', gateIndex: 9, district: 'Gordon St' },
    { id: 'gordon-square', name: 'Gordon Square', courseId: 'square-circuit', gateIndex: 1, district: 'Bloomsbury' },
    { id: 'tavistock-square', name: 'Tavistock Square', courseId: 'st-pancras-squares', gateIndex: 7, district: 'Bloomsbury' },
    { id: 'russell-square', name: 'Russell Square', courseId: 'square-circuit', gateIndex: 3, district: 'Bloomsbury' },
    { id: 'senate-house', name: 'Senate House', courseId: 'store-museum-gp', gateIndex: 5, district: 'Malet St' },
    { id: 'ioe', name: 'IOE · Bedford Way', courseId: 'square-circuit', gateIndex: 2, district: 'Bedford Way' },
    { id: 'british-museum', name: 'British Museum · Montague', courseId: 'store-museum-gp', gateIndex: 6, district: 'Montague St' },
    { id: 'st-pancras-church', name: 'St Pancras Church', courseId: 'st-pancras-squares', gateIndex: 1, district: 'Euston Rd' },
  ],
  shunde: [
    { id: 'gate-plaza', name: '顺峰山牌坊广场', courseId: 'qingyun-lake', gateIndex: 0, district: '北门广场' },
    { id: 'flower-walk', name: '桂海芳丛', courseId: 'qingyun-lake', gateIndex: 1, district: '花海步道' },
    { id: 'west-shade', name: '西岸林荫', courseId: 'qingyun-lake', gateIndex: 2, district: '青云湖西' },
    { id: 'south-shore', name: '南岸开阔段', courseId: 'qingyun-lake', gateIndex: 3, district: '青云湖南' },
    { id: 'fubo-bridge', name: '九孔伏波桥', courseId: 'qingyun-lake', gateIndex: 4, district: '双湖交汇' },
    { id: 'qingyun-pagoda', name: '青云塔山脚', courseId: 'qingyun-lake', gateIndex: 5, district: '塔影湖岸' },
    { id: 'forest-slope', name: '林荫缓坡', courseId: 'shenbu-climb', gateIndex: 1, district: '神步山上山' },
    { id: 'terrace', name: '山腰短平台', courseId: 'shenbu-climb', gateIndex: 3, district: '神步山腰' },
    { id: 'shenbu-lookout', name: '神步山观景台', courseId: 'shenbu-climb', gateIndex: 6, district: '山顶观景' },
    { id: 'descent-foot', name: '坡脚减速线', courseId: 'shenbu-descent', gateIndex: 5, district: '神步山下坡' },
  ],
  shunde2: [
    { id: 'wuying-plaza', name: names.station, courseId: 'shunde2-lake', gateIndex: 0, district: names.neighborhood },
    { id: 'west-bank', name: names.westShore, courseId: 'shunde2-lake', gateIndex: 2, district: names.westDistrict },
    { id: 'south-bay', name: names.southBay, courseId: 'shunde2-lake', gateIndex: 3, district: names.southDistrict },
    { id: 'greenway', name: names.greenway, courseId: 'shunde2-lake', gateIndex: 4, district: names.foothillDistrict },
    { id: 'east-shore', name: names.eastShore, courseId: 'shunde2-lake', gateIndex: 5, district: names.eastDistrict },
    { id: 'weixi-bridge', name: names.bridge, courseId: 'shunde2-lake', gateIndex: 7, district: names.bridgeDistrict },
    { id: 'mistperch-tower-foot', name: names.towerFoot, courseId: 'shunde2-lake', gateIndex: 9, district: names.towerDistrict },
    { id: 'layercrag-hairpin', name: names.hairpin, courseId: 'shunde2-climb', gateIndex: 2, district: names.slopeDistrict },
    { id: 'overlook', name: names.overlook, courseId: 'shunde2-climb', gateIndex: 5, district: names.midDistrict },
    { id: 'summit-plaza', name: names.summitPlaza, courseId: 'shunde2-climb', gateIndex: 8, district: names.summitDistrict },
  ],
};

/** @param {string} mapId @param {string} value @param {readonly CourierSite[]} [sites] */
export function courierProgressId(mapId, value, sites = COURIER_SITE_SPECS[mapId] ?? []) {
  const oldName = mapId === 'shunde2' && Object.hasOwn(legacyShunde2CourierNames, value)
    ? legacyShunde2CourierNames[/** @type {keyof typeof legacyShunde2CourierNames} */ (value)]
    : value;
  return sites.find(site => site.id === value || site.name === oldName)?.id ?? value;
}
export const courierRulesRevision = 'courier-delivery-v1';
export const courierMultiOrderRules = Object.freeze({
  maxActiveOrders: 3,
  collisionPenaltySec: 3,
  joltThreshold: .78,
  joltPenaltySec: 1.5,
  penaltyCooldownMs: 1800,
  streakBonusSec: 6,
});
