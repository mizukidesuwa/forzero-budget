import { createServer } from 'node:http';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { createGzip, createGunzip, gzipSync } from 'node:zlib';
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import rules from './room-rules.cjs';
import tuning190 from './tuning-190.cjs';
import routeRules from './route-rules.cjs';
import sharedRules from './shared-rules.cjs';
import district from './district-chase.cjs';
import { hostedMapRequestBytes, loadHostedMaps, prepareHostedMap } from './map-packages.mjs';

const {changeRoomPhase,ROOM_ROUNDS,ALL_ROUND_VEHICLES,lockRoomVehicle,tally,settle,settleChaseRound,settleDistrictRound,tagChaseRunner,retire,beginTuning,beginRoomRound,nextChaseHunterId,
  roomVehicle,roomParts,roomBuildProblem,roomBudgetProblems,tuningDeadlineReached,roomPlayerOnline,roomRosterOnline} = rules;
const {isCurrentRound,DISTRICT_CHASE_RULES,computeSkinSpecHash:skinSpecHash,districtRules,districtScene,districtSceneReference,isChaseFormat} = sharedRules;
const {districtZoneEvent,districtMatchResult} = district;

const LIMIT = 4;
const ROOM_LIMIT = 500;
const RECONNECT = 15_000;
const VEHICLE_RULES = new Set(['bike','trail','ebike','chair','any']);
const VEHICLES = new Set(['bike','trail','ebike','chair']);
const WEATHERS = new Set(sharedRules.roomWeatherIds);

/** @param {unknown} value @returns {import('../src/data/shared-rules.cjs').SkySetting | null} */
function roomSky(value) {
  if (value == null) return null;
  if (!sharedRules.isSkySetting(value)) throw new RoomError('时间设置无效。',400);
  return {minute:value.minute,period:value.period};
}
const PAINTS = new Set(['classic','shared','bay','red','white','amethyst','obsidian']);
const SKIN_CONSTANTS = sharedRules.SKIN_CONSTANTS;
const SKIN_VERSION = SKIN_CONSTANTS.schemaVersion;
const SKIN_IDS = new Set(['default']);
const REMOVED_SKIN_IDS = new Set(SKIN_CONSTANTS.retiredIds);
const SKIN_ID_PATTERN = new RegExp(SKIN_CONSTANTS.skinIdPattern);
const SKIN_TRIANGLE_COSTS = SKIN_CONSTANTS.modelTriangleCosts;
const SKIN_ACCESSORIES = new Set(SKIN_CONSTANTS.accessories);
const SKIN_VEHICLES = new Set(SKIN_CONSTANTS.vehicles);
const SKIN_HEAD_MODES = new Set(SKIN_CONSTANTS.headModes);
const SKIN_LIMB_MODES = new Set(SKIN_CONSTANTS.limbModes);
const SKIN_ANIMATION_PROFILES = new Set(SKIN_CONSTANTS.animationProfiles);
const SKIN_ANCHORS = new Set(SKIN_CONSTANTS.modelAnchors);
const SKIN_ACCESSORY_ANCHORS = new Set(['body','head','back','leftHand','rightHand']);
const SKIN_PART_ID = new RegExp(SKIN_CONSTANTS.partIdPattern);
const SKIN_MATERIAL = new RegExp(SKIN_CONSTANTS.materialPattern);
const FORBIDDEN_SKIN_PART = new RegExp(SKIN_CONSTANTS.forbiddenPartPattern,'i');
const SKIN_GEOMETRY_RULES = SKIN_CONSTANTS.geometryRules;
const RIDER_HIP = SKIN_CONSTANTS.riderHip;
const MAX_SKIN_SPEC_BYTES = SKIN_CONSTANTS.maxSpecBytes;
const guestCommandRequestBytes = sharedRules.skinV2.limits.maxBytes + 16_384;
// A fresh stream can receive a full room of models plus room and signaling data.
const streamBacklogBytes = LIMIT * sharedRules.skinV2.limits.maxBytes + 65_536;
const BICYCLE_LOOK = {
  category:['campus','road','climb','gravel'], rim:['auto','spokes','deep'], sidewall:['black','tan'],
  accessory:['none','bottle','basket','computer'], trim:['coal','brown','orange'],
};
const SOUND_KEYS = new Set(['countdown','go','checkpoint','finish','bell','rejoin']);
const SOUND_TYPES = {'.mp3':'audio/mpeg','.wav':'audio/wav','.ogg':'audio/ogg','.m4a':'audio/mp4','.webm':'audio/webm'};
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const identifier = () => randomBytes(8).toString('hex');
const normalizeTraffic = value => value==='off'||value==='standard'||value==='rush'?value:'sparse';

const normalizeWindMode=value=>value==='steady'?'steady':'gust';

function sanitizeSkinSpec(value, requestedId) {
  if (!value || typeof value!=='object' || Array.isArray(value)) return null;
  let json;
  try { json=JSON.stringify(value); } catch { return null; }
  if (value.schemaVersion===2) {
    if (value.id!==requestedId || value.model?.version!==2 || value.base!==undefined) return null;
    return sharedRules.parseSkinV2(value).spec;
  }
  if (Buffer.byteLength(json)>MAX_SKIN_SPEC_BYTES || value.schemaVersion!==SKIN_VERSION || value.rig!==SKIN_CONSTANTS.rig || value.class!=='model') return null;
  if (typeof value.id!=='string' || !SKIN_ID_PATTERN.test(value.id) || value.id!==requestedId) return null;
  const label=typeof value.label==='string'&&value.label.trim().length<=SKIN_CONSTANTS.maxLabelLength?value.label.trim():value.id;
  const palette=value.palette;
  if (!palette||typeof palette!=='object'||Array.isArray(palette)||Object.keys(palette).length>SKIN_CONSTANTS.maxPaletteEntries) return null;
  const cleanPalette={};
  for (const [key,color] of Object.entries(palette)) {
    if (!SKIN_MATERIAL.test(key)||typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color)) return null;
    cleanPalette[key]=color.toLowerCase();
  }
  const proportionRanges=SKIN_CONSTANTS.proportionRules;
  const proportionDefaults=SKIN_CONSTANTS.proportionDefaults;
  if (!value.proportions||typeof value.proportions!=='object'||Array.isArray(value.proportions)) return null;
  const proportions={};
  for (const [key,[min,max]] of Object.entries(proportionRanges)) {
    const number=value.proportions[key]??proportionDefaults[key];
    if (!Number.isFinite(number)||number<min||number>max) return null;
    proportions[key]=number;
  }
  const boundRanges=SKIN_CONSTANTS.boundsRules;
  if (!value.bounds||typeof value.bounds!=='object'||Array.isArray(value.bounds)) return null;
  const bounds={};
  for (const [key,[min,max]] of Object.entries(boundRanges)) {
    const number=value.bounds[key];
    if (!Number.isFinite(number)||number<min||number>max) return null;
    bounds[key]=number;
  }
  if (!SKIN_HEAD_MODES.has(value.headMode)||!SKIN_LIMB_MODES.has(value.limbMode)||!SKIN_ANIMATION_PROFILES.has(value.animationProfile)) return null;
  const accessoriesInput=value.accessories??[];
  if (!Array.isArray(accessoriesInput)||accessoriesInput.length>SKIN_CONSTANTS.maxAccessories) return null;
  const accessories=[];
  for (const item of accessoriesInput) {
    const source=typeof item==='string'?{type:item}:item;
    if (!source||typeof source!=='object'||Array.isArray(source)||!SKIN_ACCESSORIES.has(source.type)) return null;
    const anchor=source.anchor??(['eye','antenna'].includes(source.type)?'head':'body');
    const scale=source.scale??1, color=source.color??null;
    if (!SKIN_ACCESSORY_ANCHORS.has(anchor)||!Number.isFinite(scale)||scale<.5||scale>1.5||
        (color!==null&&(typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color)))) return null;
    accessories.push({type:source.type,anchor,scale,...(color?{color:color.toLowerCase()}: {})});
  }
  const vehiclesInput=value.allowedVehicles??SKIN_CONSTANTS.vehicles;
  if (!Array.isArray(vehiclesInput)||!vehiclesInput.length) return null;
  const allowedVehicles=[...new Set(vehiclesInput)];
  if (allowedVehicles.some(vehicle=>!SKIN_VEHICLES.has(vehicle))) return null;
  const triangleBudget=value.triangleBudget;
  if (!Number.isInteger(triangleBudget)||triangleBudget<1||triangleBudget>SKIN_CONSTANTS.maxTriangleBudget) return null;
  const unlock=value.unlock==null?null:value.unlock;
  if (unlock!==null&&(typeof unlock!=='string'||unlock.length>80)) return null;
  const model=value.model;
  if (!model||model.version!==1||!Array.isArray(model.parts)||model.parts.length<2||model.parts.length>SKIN_CONSTANTS.maxModelParts) return null;
  const vector=(input,limits=SKIN_CONSTANTS.coordinateRange)=>Array.isArray(input)&&input.length===3&&input.every(number=>typeof number==='number'&&Number.isFinite(number)&&number>=limits[0]&&number<=limits[1]);
  const partIds=new Set(), parts=[];
  for (const part of model.parts) {
    if (!part||typeof part!=='object'||Array.isArray(part)||typeof part.id!=='string'||!SKIN_PART_ID.test(part.id)||FORBIDDEN_SKIN_PART.test(part.id)||partIds.has(part.id)||
        typeof part.primitive!=='string'||!Object.hasOwn(SKIN_TRIANGLE_COSTS,part.primitive)||typeof part.material!=='string'||!SKIN_MATERIAL.test(part.material)||!Object.hasOwn(cleanPalette,part.material)||
        (part.anchor!=null&&!SKIN_ANCHORS.has(part.anchor))) return null;
    partIds.add(part.id);
    const id=part.id, primitive=part.primitive, material=part.material;
    const anchor=part.anchor==null?null:part.anchor;
    const yaw=part.yaw??0, roll=part.roll??0;
    if (!Number.isFinite(yaw)||!Number.isFinite(roll)||Math.abs(yaw)>Math.PI*4||Math.abs(roll)>Math.PI*4) return null;
    // Keep the part key order used by the browser's canonical skin hash.
    const common={id,primitive,material,yaw,roll,...(anchor?{anchor}: {})};
    if (primitive==='tube') {
      const radius=part.radius, radius2=part.radius2??part.radius;
      const [min,max]=SKIN_CONSTANTS.radiusRange;
      if (!vector(part.from)||!vector(part.to)||!Number.isFinite(radius)||!Number.isFinite(radius2)||radius<min||radius>max||radius2<min||radius2>max) return null;
      parts.push({...common,from:part.from.slice(),to:part.to.slice(),radius,radius2});
    } else {
      if (!vector(part.center)||!vector(part.size,SKIN_CONSTANTS.sizeRange)) return null;
      parts.push({...common,center:part.center.slice(),size:part.size.slice()});
    }
  }
  if (!partIds.has('body')||!partIds.has('head')) return null;
  const modelEnvelope = sharedRules.skinModelEnvelope(parts, proportions);
  const [minX,minY,minZ]=modelEnvelope.low, [maxX,maxY,maxZ]=modelEnvelope.high;
  const actual={depth:maxX-minX,height:maxY-minY,width:maxZ-minZ};
  for (const key of ['depth','height','width']) {
    const [min,max]=SKIN_GEOMETRY_RULES[key];
    if (actual[key]<min||actual[key]>max||actual[key]>bounds[key]) return null;
  }
  for (const [id,part] of [['body',parts.find(item=>item.id==='body')],['head',parts.find(item=>item.id==='head')]]) {
    if (!part) return null;
    if (part.primitive==='tube') return null;
    const rule=SKIN_GEOMETRY_RULES[`${id}${part.primitive==='ellipsoid'?'Ellipsoid':'Box'}`];
    if (rule && part.size.some((number,axis)=>number<rule[axis][0]||number>rule[axis][1])) return null;
    const centerRule=SKIN_GEOMETRY_RULES[`${id}Center`];
    if (centerRule && part.center.some((number,axis)=>number<centerRule[axis][0]||number>centerRule[axis][1])) return null;
  }
  for (const [id,range] of [['body',SKIN_GEOMETRY_RULES.bodySpan],['head',SKIN_GEOMETRY_RULES.headSpan]]) {
    const part=modelEnvelope.partBounds.get(id);
    if (!part) return null;
    const span=Math.max(...part.high.map((value,axis)=>value-part.low[axis]));
    if (span<range[0]||span>range[1]) return null;
  }
  const offset=SKIN_GEOMETRY_RULES.hipOffset;
  const depthLimit=Math.max(bounds.depth*offset.xFactor,offset.xMinimum);
  const widthLimit=bounds.width*offset.zFactor, heightLimit=bounds.height*offset.yFactor;
  if (Math.max(Math.abs(minX-RIDER_HIP[0]),Math.abs(maxX-RIDER_HIP[0]))>depthLimit ||
      Math.max(Math.abs(minY-RIDER_HIP[1]),Math.abs(maxY-RIDER_HIP[1]))>heightLimit ||
      Math.max(Math.abs(minZ),Math.abs(maxZ))>widthLimit) return null;
  const modelTriangles=sharedRules.skinTriangleCount(parts);
  if (modelTriangles>triangleBudget) return null;
  return {
    schemaVersion:SKIN_VERSION,id:value.id,label,class:'model',rig:SKIN_CONSTANTS.rig,palette:cleanPalette,
    proportions,headMode:value.headMode,limbMode:value.limbMode,animationProfile:value.animationProfile,
    accessories,allowedVehicles,bounds,triangleBudget,model:{version:1,parts},unlock,
  };
}

function sanitizeProfile(body,rule) {
  const vehicle=VEHICLES.has(body?.vehicle)?body.vehicle:'bike';
  const current=VEHICLES.has(rule)?rule:vehicle;
  const requestedSkin=typeof body?.skinId==='string'?body.skinId:'';
  const customSkin=!SKIN_IDS.has(requestedSkin)&&!REMOVED_SKIN_IDS.has(requestedSkin)&&SKIN_ID_PATTERN.test(requestedSkin)?sanitizeSkinSpec(body?.skinSpec,requestedSkin):null;
  const customHash=customSkin?skinSpecHash(customSkin):null;
  return {
    paint: PAINTS.has(body?.paint) ? body.paint : 'classic',
    skinId: customSkin ? requestedSkin : SKIN_IDS.has(body?.skinId) ? body.skinId : 'default',
    skinVersion: customSkin?.schemaVersion ?? SKIN_VERSION,
    skinSpec: customSkin,
    // The server always publishes the hash of its canonicalized spec. A client
    // supplied hash is advisory and is never allowed to desynchronize cache keys.
    skinSpecHash: customHash,
    vehicle,
    look: Object.fromEntries(Object.entries(BICYCLE_LOOK).map(([key,choices])=>[
      key,choices.includes(body?.look?.[key])?body.look[key]:choices[0],
    ])),
    bike:tuning190.sanitize('bike',body?.bike),
    tunings:Object.fromEntries(['trail','ebike','chair'].map(id=>[
      id,tuning190.sanitize(id,body?.tunings?.[id]??(current===id?body?.tuning:null))
    ])),
  };
}

async function serveSound(req,res,soundDir,pathname) {
  if (req.method!=='GET' || !pathname.startsWith('/sound/')) return false;
  if (pathname==='/sound/manifest.json') {
    const files = {};
    if (soundDir) {
      try {
        for (const entry of await readdir(soundDir)) {
          const match = /^([a-z]+)(\.[a-z0-9]+)$/i.exec(entry);
          if (!match) continue;
          const key = match[1].toLowerCase(), ext = match[2].toLowerCase();
          if (SOUND_KEYS.has(key) && Object.hasOwn(SOUND_TYPES,ext) && !files[key]) files[key] = '/sound/'+entry;
        }
      } catch {}
    }
    res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...CORS_HEADERS});
    res.end(JSON.stringify({files}));
    return true;
  }
  const name = pathname.slice(7);
  const ext = name.slice(name.lastIndexOf('.')).toLowerCase();
  if (!soundDir || !/^[a-zA-Z0-9._-]+$/.test(name) || !Object.hasOwn(SOUND_TYPES,ext)) {
    res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8',...CORS_HEADERS}).end('Not Found');
    return true;
  }
  try {
    const data = await readFile(new URL(name,pathToFileURL(soundDir + '/')));
    res.writeHead(200,{'Content-Type':SOUND_TYPES[ext],'Cache-Control':'no-cache',...CORS_HEADERS});
    res.end(data);
  } catch {
    res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8',...CORS_HEADERS}).end('Not Found');
  }
  return true;
}
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Private-Network': 'true',
  'Access-Control-Max-Age': '600',
};

export function listHostAddresses(port) {
  const entries = [];
  const seen = new Set();
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const info of list ?? []) {
      if (info.family!=='IPv4' || info.internal || info.address.startsWith('169.254.') || seen.has(info.address)) continue;
      seen.add(info.address);
      const virtual = /vethernet|wsl|hyper-v|docker|vmware|virtualbox|vbox/i.test(name);
      const radmin = info.address.startsWith('26.') || /radmin/i.test(name);
      const vpn = !radmin && (/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(info.address) || /tailscale|zerotier|hamachi|wireguard|tun|tap|vpn/i.test(name));
      const lan = !radmin && !vpn && /^(?:192\.168\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(info.address);
      const kind = radmin?'radmin':vpn?'vpn':lan?'lan':'other';
      const label = radmin?'Radmin VPN':vpn?'虚拟局域网':lan?'局域网':'网络';
      const priority = (radmin?0:vpn?1:lan?2:3)+(virtual?10:0);
      entries.push({name,address:info.address,port,url:`http://${info.address}:${port}`,kind,label,priority});
    }
  }
  entries.sort((a,b)=>a.priority-b.priority||a.address.localeCompare(b.address));
  return entries.map(({priority,...item})=>item);
}

class RoomError extends Error {
  constructor(message,status=409) { super(message); this.status = status; }
}

function json(res,status,data) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...CORS_HEADERS});
  res.end(JSON.stringify(data));
}

async function readRequest(req, limit=32_768) {
  if (req.headers['content-type']?.split(';')[0]!=='application/json') throw new RoomError('请求格式错误。',415);
  if (Number(req.headers['content-length'])>limit) {
    req.resume();
    throw new RoomError('请求过大。',413);
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    bytes += chunk.length;
    if (bytes>limit) {
      req.resume();
      throw new RoomError('请求过大。',413);
    }
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new RoomError('请求格式错误。',400); }
}

function resolveRoomRoute({route, mapPackage}, installedMaps, previousMap) {
  let hostedMap = previousMap;
  if (mapPackage !== undefined) {
    if (!route || !mapPackage || mapPackage.id!==route.campus || mapPackage.mapRevision!==route.mapRevision) {
      throw new RoomError('地图包与房间路线的修订不一致。',400);
    }
    const registered = installedMaps.get(route.campus);
    if (registered?.some(map=>!map.mapHash)) throw new RoomError('地图包 ID 与内置地图冲突。',400);
    try { hostedMap = prepareHostedMap(JSON.stringify(mapPackage)); }
    catch (error) { throw new RoomError('地图包验证失败，'+error.message,400); }
    const known = [...(registered ?? []), previousMap].find(map=>map?.id===hostedMap.id && map.mapRevision===hostedMap.mapRevision);
    if (known && known.mapHash!==hostedMap.mapHash) throw new RoomError('地图包内容哈希不一致。',409);
  }
  const matchingMap = hostedMap && hostedMap.id===route?.campus && hostedMap.mapRevision===route?.mapRevision ? hostedMap : null;
  return { route:assertRoute(route,installedMaps,matchingMap), hostedMap:matchingMap };
}

function assertRoute(route, installedMaps, hostedMap) {
  if (!route || typeof route.campus !== 'string' || typeof route.id !== 'string' || !/^[a-zA-Z0-9._-]{1,64}$/.test(route.id) ||
      typeof route.layout !== 'string' || !/^[0-9a-f]{8}$/.test(route.layout) ||
      (route.seed !== null && (typeof route.seed !== 'string' || route.id !== 'seed-' + route.seed))) {
    throw new RoomError('赛道信息无效。', 400);
  }
  const changes = installedMaps.get(route.campus);
  const map = hostedMap ?? (route.mapRevision == null ? changes?.[0] : changes?.find(entry => entry.mapRevision === route.mapRevision));
  if (!map) throw new RoomError('房主缺少所需地图或修订：' + route.campus + '@' + (route.mapRevision ?? '当前版本'), 400);
  if (hostedMap && !route.mapHash) route = { ...route, mapHash:hostedMap.mapHash };
  const source = route.networkRevision || route.edges?.length ? 'network' : route.seed ? 'seed' : 'fixed';
  if (!map.online.includes(source)) throw new RoomError('当前地图不支持该联机路线类型。', 400);
  if (map.mapHash && (route.mapRevision !== map.mapRevision || route.mapHash !== map.mapHash)) {
    throw new RoomError('地图包内容不同，请安装房主那一份。', 409);
  }
  const lookup = (id, revision) => id === map.id && revision === map.mapRevision ? map : null;
  const candidate = routeRules.normalizeRoute({ ...route, source, mapRevision: map.mapRevision }, lookup);
  if (!candidate || (source === 'network' && candidate.networkRevision !== map.workshop?.revision) ||
      (source === 'fixed' && !map.fixedCourses.includes(candidate.id))) {
    throw new RoomError('赛道身份无效。', 400);
  }
  const canonical = routeRules.encodeRoute(candidate, lookup);
  if (!canonical || (route.code !== undefined && route.code !== canonical)) {
    throw new RoomError('路线代码与赛道字段不一致。', 400);
  }
  const { campus, id, layout, seed, raceMetres } = route;
  const rules = sharedRules.ROUTE_RULES;
  if (candidate.networkRevision && (candidate.variant.laps > rules.workshopLaps ||
      (raceMetres !== undefined && (!Number.isFinite(raceMetres) || raceMetres <= 0 ||
        raceMetres > rules.maxWorkshopLength * candidate.variant.laps)))) {
    throw new RoomError('工坊比赛里程无效。', 400);
  }
  return {
    campus, id, layout, seed, mapRevision: map.mapRevision,
    ...(map.mapHash && { mapHash: map.mapHash }),
    variant: candidate.variant,
    ...(candidate.networkRevision ? { networkRevision: candidate.networkRevision, edges: candidate.edges, raceMetres } : {}),
    code: canonical,
  };
}

function clampTuningSeconds(value,fallback=0) {
  if (value===undefined||value===null||value==='') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new RoomError('改车时间无效。',400);
  return Math.max(0,Math.min(180,Math.round(n)));
}

function roomBudgetSettings(body,previous={}) {
  const legacyUpdate=body.budget!==undefined||body.blind!==undefined;
  const budgetRule=body.budgetRule===undefined ? (legacyUpdate?null:previous.budgetRule??null) : tuning190.roomBudgetRule(body.budgetRule);
  if (body.budgetRule!==undefined&&!budgetRule) throw new RoomError('预算金额或随机范围无效。',400);
  if (body.allowIllegalParts!==undefined&&typeof body.allowIllegalParts!=='boolean') throw new RoomError('违禁配件设置无效。',400);
  const budget=tuning190.normalizeBudget(body.budget??previous.budget);
  const blind=body.blind===undefined?Boolean(previous.blind):body.blind===true;
  const allowIllegalParts=body.allowIllegalParts??(body.budget===undefined?tuning190.roomAllowsIllegal(previous):budget==='party');
  return {budget,blind,budgetRule,allowIllegalParts};
}

function clampWindSpeed(value,fallback=0) {
  if (value===undefined||value===null||value==='') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new RoomError('风速设置无效。',400);
  return Math.round(Math.max(0,Math.min(15,n))*10)/10;
}

function clampWindDir(value,fallback=0) {
  if (value===undefined||value===null||value==='') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n)||n<0||n>7) throw new RoomError('风向设置无效。',400);
  return n;
}

function addPlayer(room,name,profile={}) {
  const district = room.format===DISTRICT_CHASE_RULES.format;
  if (district && profile.districtChase!==true) throw new RoomError('请使用支持街区捉人的版本。',400);
  if (room.players.size>=(district?room.districtRules.players:LIMIT)) throw new RoomError('房间已满。');
  if (typeof name!=='string' || name.length>48) throw new RoomError('骑手名无效。',400);
  const nickname = Array.from(name.normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu,'').trim())
    .slice(0,12).join('') || 'player';
  const clean = sanitizeProfile(profile,room.vehicleRule);
  const player = {id:identifier(),name:nickname,token:randomBytes(24).toString('base64url'),ready:false,roundIdentity:profile.roundIdentity===true,
    raceProgress:profile.raceProgress===true,vehicleContact:profile.vehicleContact===true,
    paint:clean.paint,skinId:clean.skinId,skinVersion:clean.skinVersion,skinSpec:clean.skinSpec,skinSpecHash:clean.skinSpecHash,vehicle:clean.vehicle,look:clean.look,bike:clean.bike,tunings:clean.tunings,
    stream:null,expires:Date.now()+RECONNECT,signals:[],signalWindow:0,signalCount:0};
  room.players.set(player.id,player);
  return player;
}

function event(player,type,value) {
  const stream = player.stream;
  if (!stream || stream.destroyed) return false;
  if (stream.writableLength>streamBacklogBytes) { stream.destroy(); return false; }
  stream.write(`event: ${type}\ndata: ${JSON.stringify(value)}\n\n`);
  return true;
}

function roomState(room) {
  const budgetRule=tuning190.roomBudgetSelection(room);
  const allowIllegalParts=tuning190.roomAllowsIllegal(room);
  const legacyBudget=allowIllegalParts?'party':room.budgetRule
    ? tuning190.normalizeBudget(budgetRule.mode==='fixed'?budgetRule.limit:'open')
    : (room.budget==='party'?'open':room.budget);
  return {protocol:tuning190.protocol,code:room.code,matchId:room.matchId,host:room.host,route:room.route,format:room.format,
    vehicleRule:room.vehicleRule,rideModeRule:room.rideModeRule,weather:room.weather,sky:room.sky,phase:room.phase,
    windSpeed:room.windSpeed??0,windDir:room.windDir??0,windMode:room.windMode,windSeed:room.windSeed,
    budget:legacyBudget,blind:budgetRule.mode==='random',budgetRule,allowIllegalParts,
    budgetProblems:room.phase==='race'?[]:roomBudgetProblems(room),
    tuningSeconds:room.tuningSeconds||(budgetRule.mode==='random'?tuning190.defaultRandomTuningSeconds:0),
    collision:Boolean(room.collision),traffic:room.traffic??'sparse',tuning:room.tuning??null,
    players:Array.from(room.players.values(),player=>{
      const {id,name,ready,raceProgress,vehicleContact,paint,skinId,skinVersion,skinSpec,skinSpecHash,vehicle,look,bike}=player;
      return {id,name,ready,online:roomPlayerOnline(player),raceProgress,vehicleContact,paint,skinId,skinVersion,skinSpec,skinSpecHash,vehicle,look,bike,
        tuning:roomVehicle(room,player)==='bike'?{}:roomParts(room,player)};
    }),
    roundsTotal:room.districtRules?.rounds ?? ROOM_ROUNDS[room.format],
    ...(room.format === 'triathlon' && { vehicleRotation: ALL_ROUND_VEHICLES }),
    ...(isChaseFormat(room.format) && { nextHunterId: nextChaseHunterId(room) }),
    ...(room.districtScene && {
      districtScene:districtSceneReference(room.districtScene), districtResult:districtMatchResult(room),
    }),
    round:room.round,history:room.history,standing:room.standing,winners:room.winners};
}

function publish(room) {
  const state = roomState(room);
  for (const player of room.players.values()) {
    if (!player.stream) continue;
    const currentHashes = new Set();
    const players = state.players.map(({skinSpec,...profile})=>{
      if (!skinSpec) return {...profile,skinSpec:null};
      const hash = profile.skinSpecHash;
      const sent = player.sentSkinHashes.has(hash) || currentHashes.has(hash);
      currentHashes.add(hash);
      return sent ? profile : {...profile,skinSpec};
    });
    // Clients prune hashes when the last rider using them leaves or switches.
    if (event(player,'room',{...state,players})) player.sentSkinHashes = currentHashes;
  }
}

function removePlayer(room,player) {
  room.players.delete(player.id);
  player.stream?.end();
  if (room.host===player.id) room.host=room.players.keys().next().value;
  retire(room,player.id);
  if ((room.phase==='between'||room.phase==='tuning') && room.players.size<2) {
    changeRoomPhase(room, 'done');
    room.tuning = null;
    room.winners = tally(room);
  }
  publish(room);
}

function allRoomPlayersReady(room) {
  return [...room.players.values()].every(player=>player.ready);
}

function applyCommand(room,player,body) {
  const receivedAt=Date.now();
  if (tuningDeadlineReached(room,receivedAt)) {
    if (!beginRoomRound(room,receivedAt)) publish(room);
    if (['ready','profile','config','skipTuning'].includes(body?.action)) throw new RoomError('改车时间已结束。');
  }
  if (((body?.action==='ready' && body.ready===true) || body?.action==='start' || body?.action==='skipTuning') &&
      ((body.routeCode!==undefined && body.routeCode!==room.route.code) ||
       (body.routeLayout!==undefined && body.routeLayout!==room.route.layout) ||
       (body.mapRevision!==undefined && body.mapRevision!==room.route.mapRevision) ||
       (room.route.mapHash && body.mapHash!==room.route.mapHash))) {
    throw new RoomError('房间赛道已更换，请载入新赛道后重试。');
  }
  switch (body?.action) {
    case 'ready':
      if (room.phase!=='lobby' && room.phase!=='between' && room.phase!=='tuning') throw new RoomError('当前无法准备。');
      if(body.ready===true&&(room.phase==='tuning'||(tuning190.roomBudgetSelection(room).mode!=='random'&&!room.tuningSeconds))) {
        const why=roomBuildProblem(room,player);
        if(why) throw new RoomError(why+'，请先在车库调整。');
      }
      player.ready = body.ready===true;
      if (room.phase==='tuning' && allRoomPlayersReady(room)) beginRoomRound(room,receivedAt);
      break;
    case 'profile': {
      if (room.phase==='race') throw new RoomError('比赛中无法更换配置。');
      const previousVehicle=roomVehicle(room,player), previousParts=roomParts(room,player);
      const clean = sanitizeProfile(body,room.vehicleRule);
      player.paint = clean.paint;
      player.skinId = clean.skinId;
      player.skinVersion = clean.skinVersion;
      player.skinSpec = clean.skinSpec;
      player.skinSpecHash = clean.skinSpecHash;
      player.vehicle = clean.vehicle;
      player.look = clean.look;
      player.bike = clean.bike;
      player.tunings = clean.tunings;
      if (room.phase==='tuning'&&player.ready) {
        const parts=roomParts(room,player);
        if (previousVehicle!==roomVehicle(room,player) || Object.keys(parts).some(slot=>parts[slot]!==previousParts[slot])) player.ready=false;
      }
      if (typeof body.name==='string' && body.name.length<=48) {
        const nickname = Array.from(body.name.normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu,'').trim())
          .slice(0,12).join('');
        if (nickname) player.name = nickname;
      }
      break;
    }
    case 'config': {
      if (room.host!==player.id || room.phase==='race') throw new RoomError('当前无法修改房间设置。');
      if (body.format===DISTRICT_CHASE_RULES.format && room.format!==DISTRICT_CHASE_RULES.format) {
        throw new RoomError('请选择街区捉人并新建房间。');
      }
      if (room.format===DISTRICT_CHASE_RULES.format &&
          !((room.phase==='done' && Object.keys(body).every(key=>key==='action')) ||
            (room.phase==='lobby' && Object.keys(body).every(key=>['action','sky','weather'].includes(key))))) {
        throw new RoomError('街区捉人使用固定房规。');
      }
      if (room.phase==='tuning' && Object.keys(body).some(key=>key!=='action'&&key!=='tuningSeconds')) {
        throw new RoomError('本轮改车已开始，房规可在下一轮调整。');
      }
      const budgets=roomBudgetSettings(body,room);
      const updatedRoute = body.route===undefined ? null : resolveRoomRoute(body,room.installedMaps,room.hostedMap);
      const {format,vehicleRule,rideModeRule,weather} = body;
      const sky=body.sky===undefined ? room.sky : roomSky(body.sky);
      if (format!==undefined && (typeof format !== 'string' || !Object.hasOwn(ROOM_ROUNDS,format))) throw new RoomError('赛制无效。',400);
      if (vehicleRule!==undefined && !VEHICLE_RULES.has(vehicleRule)) throw new RoomError('车型规则无效。',400);
      if (rideModeRule!==undefined && !sharedRules.isRideModeRule(rideModeRule)) throw new RoomError('驾驶模式无效。',400);
      if (weather!==undefined && !WEATHERS.has(weather)) throw new RoomError('天气无效。',400);
      if (format!==undefined) room.format = format;
      if (vehicleRule!==undefined) room.vehicleRule = vehicleRule;
      if (rideModeRule!==undefined) room.rideModeRule = rideModeRule;
      if (weather!==undefined) room.weather = weather;
      room.sky=sky;
      if (updatedRoute) Object.assign(room,updatedRoute);
      if (body.windSpeed!==undefined) room.windSpeed = clampWindSpeed(body.windSpeed,room.windSpeed??0);
      if (body.windDir!==undefined) room.windDir = clampWindDir(body.windDir,room.windDir??0);
      if(body.windMode!==undefined) room.windMode=normalizeWindMode(body.windMode);
      Object.assign(room,budgets);
      if (body.tuningSeconds!==undefined) room.tuningSeconds = clampTuningSeconds(body.tuningSeconds,room.tuningSeconds??0);
    if (body.collision!==undefined) room.collision = Boolean(body.collision);
    if (body.traffic!==undefined) room.traffic = normalizeTraffic(body.traffic);
      if (room.phase==='done') {
        changeRoomPhase(room, 'lobby');
        room.matchId = identifier();
        room.round = null;
        room.tuning = null;
        room.history = [];
        room.standing = [];
        room.winners = [];
        room.roster = [];
      }
      lockRoomVehicle(room);
      if (room.phase==='tuning') {
        if (body.tuningSeconds!==undefined) {
          const seconds=room.tuningSeconds||(tuning190.roomBudgetSelection(room).mode==='random'?tuning190.defaultRandomTuningSeconds:0);
          Object.assign(room.tuning,{seconds,endsAt:receivedAt+seconds*1000});
          if (seconds===0) beginRoomRound(room,receivedAt);
        }
      } else {
        for (const member of room.players.values()) member.ready = false;
      }
      break;
    }
    case 'start': {
      if (room.host!==player.id || (room.phase!=='lobby' && room.phase!=='between')) throw new RoomError('当前无法发车。');
      if (!roomRosterOnline(room) || !allRoomPlayersReady(room)) throw new RoomError('至少 2 人，须全员准备。');
      if ((room.tuningSeconds??0)>0||tuning190.roomBudgetSelection(room).mode==='random') beginTuning(room,receivedAt);
      else {
        const block=beginRoomRound(room,receivedAt);
        if(block) throw new RoomError(block.message);
      }
      break;
    }
    case 'skipTuning': {
      if (room.host!==player.id || room.phase!=='tuning') throw new RoomError('当前不在改装倒计时阶段。');
      const block=beginRoomRound(room,receivedAt);
      if(block) throw new RoomError(block.message);
      break;
    }
    case 'finish':
      if (isChaseFormat(room.format)) throw new RoomError('捉人模式无需冲线。',409);
      if (!isCurrentRound(room,player,body) || !room.roster.some(item=>item.id===player.id)) throw new RoomError('这一轮已结算。');
      const now = Date.now();
      if (!Number.isInteger(body.ms) || body.ms < 1 || body.ms > room.round.deadline - room.round.goAt + 120_000 ||
          now < room.round.goAt || now >= room.round.deadline) {
        throw new RoomError('完赛时间与本轮时间不符。');
      }
      if (!room.round.results.some(item=>item.id===player.id)) room.round.results.push({id:player.id,ms:body.ms});
      settle(room);
      break;
    case 'tag': {
      if (!isChaseFormat(room.format) || !isCurrentRound(room,player,body) || !room.round?.chase) {
        throw new RoomError('这一轮已结算。');
      }
      const chase = room.round.chase;
      if (player.id!==chase.hunterId) throw new RoomError('只有捉人者可以提交拦截。',403);
      const district = room.format===DISTRICT_CHASE_RULES.format;
      const now = Date.now();
      if (now >= room.round.deadline) throw new RoomError('这一轮已结算。');
      if (now<room.round.goAt+chase.headStartMs-(district?0:500)) throw new RoomError('逃跑者先行时间尚未结束。');
      if (typeof body.targetId!=='string') throw new RoomError('拦截目标无效。',400);
      const elapsed = now-room.round.goAt;
      const ms = Math.max(1, Math.min(chase.durationMs, elapsed));
      if (!tagChaseRunner(room,player.id,body.targetId,ms)) throw new RoomError('无法拦截该目标或目标已被抓获。');
      break;
    }
    case 'chase-cloak': {
      if (room.format!=='chase' || !isCurrentRound(room,player,body) || !room.round?.chase) {
        throw new RoomError('这一轮已结算。');
      }
      const chase = room.round.chase;
      const now = Date.now();
      if (now >= room.round.deadline) throw new RoomError('这一轮已结算。');
      if (now < room.round.goAt) throw new RoomError('倒计时结束后可使用静默滑行。',409);
      if (player.id===chase.hunterId) throw new RoomError('只有逃跑者可以使用静默滑行。',403);
      if (chase.caught?.[player.id] !== undefined) throw new RoomError('已被抓获，无法使用静默滑行。',409);
      const retiredSet = new Set(room.round.results.filter(r => r.retired || r.ms === null).map(r => r.id));
      if (retiredSet.has(player.id)) throw new RoomError('当前已退出本轮。',409);
      const existing = chase.cloaks?.[player.id];
      if (existing && now < existing.readyAt) throw new RoomError('静默滑行冷却中。',409);
      chase.cloaks ??= {};
      chase.cloaks[player.id] = {
        until: now + sharedRules.ONLINE_CHASE_RULES.cloakDurationMs,
        readyAt: now + sharedRules.ONLINE_CHASE_RULES.cloakCooldownMs,
      };
      break;
    }
    case 'district-zone': {
      if (room.format!==DISTRICT_CHASE_RULES.format || !isCurrentRound(room,player,body) || !room.round.chase) {
        throw new RoomError('这一轮已结算。');
      }
      const {chase} = room.round;
      const outcome = districtZoneEvent(room.districtScene,room.round,room.roster,player.id,body,Date.now());
      if (outcome.error) throw new RoomError(outcome.error,outcome.status);
      if (!outcome.event) break;
      const {event,marker} = outcome;
      chase.events.push(event);
      if (event.type==='trigger') chase.trigger = marker;
      else {
        chase.exit = marker;
        settleDistrictRound(room,'escaped',player.id,marker.ms);
      }
      break;
    }
    case 'retire':
      if (isCurrentRound(room,player,body)) retire(room,player.id);
      break;
    case 'leave':
      removePlayer(room,player);
      return;
    case 'signal': {
      const now = Date.now();
      if (now>=player.signalWindow) { player.signalWindow=now+10_000; player.signalCount=0; }
      if (++player.signalCount>120) throw new RoomError('建连请求过于频繁。',429);
      const other = room.players.get(body.to), signal = body.data;
      if (!other || other===player || !signal || typeof signal!=='object') throw new RoomError('连接目标已离开。');
      const description = (signal.type==='offer'||signal.type==='answer') && typeof signal.sdp==='string' && signal.sdp.length<=24_000;
      const candidate = signal.type==='candidate' && signal.ice && typeof signal.ice.candidate==='string' && signal.ice.candidate.length<=2000;
      if (!description && !candidate) throw new RoomError('连接信息无效。',400);
      const payload = {from:player.id,data:signal};
      if (!event(other,'signal',payload) && other.signals.length<32) other.signals.push(payload);
      return;
    }
    default: throw new RoomError('未知的房间操作。',400);
  }
  publish(room);
}

// Only the installed server owns these immutable bytes. Editor and test
// callers of loadStaticAssets still receive independent, editable buffers.
const compressedScript = Symbol('compressedScript');

async function readScript(url) {
  const chunks = [];
  await pipeline(createReadStream(url), createGzip(), async stream => {
    for await (const chunk of stream) chunks.push(chunk);
  });
  return Buffer.concat(chunks);
}

export async function loadStaticAssets(dirUrl, { compressScript = false } = {}) {
  const specs = [
    ['/index.html','index.html','text/html; charset=utf-8',true],
    ['/game.js','game.js','application/javascript; charset=utf-8',false],
    ['/style.css','style.css','text/css; charset=utf-8',false],
  ];
  const assets = {};
  for (const [route,file,contentType,required] of specs) {
    try {
      const url = new URL(file,dirUrl);
      assets[route] = compressScript && route==='/game.js'
        ? {contentType,[compressedScript]:await readScript(url)}
        : {contentType,body:await readFile(url)};
    } catch (error) {
      if (error.code!=='ENOENT' || required) throw error;
    }
  }
  return assets;
}

function buildStaticFiles({page,assets,instanceId}) {
  const staticFiles = new Map();
  const addStatic = (route,contentType,body)=>{
    let raw = Buffer.isBuffer(body)?body:Buffer.from(body);
    if (route==='/index.html' && instanceId && /^[a-f0-9]{64}$/.test(instanceId)) {
      const meta = `<meta name="forzero-installation" content="${instanceId}">`;
      raw = Buffer.from(raw.toString('utf8').replace(/<head\b[^>]*>/i, head => head + meta));
    }
    staticFiles.set(route,{contentType,raw,gzip:gzipSync(raw)});
  };
  if (assets) {
    for (const [route,entry] of Object.entries(assets)) {
      if (entry[compressedScript]) staticFiles.set(route,{contentType:entry.contentType,gzip:entry[compressedScript]});
      else addStatic(route,entry.contentType,entry.body);
    }
  }
  if (page && !staticFiles.has('/index.html')) addStatic('/index.html','text/html; charset=utf-8',page);
  if (staticFiles.has('/index.html')) staticFiles.set('/',staticFiles.get('/index.html'));
  return staticFiles;
}

function serveStatic(req,res,staticFiles,pathname) {
  const asset = req.method==='GET' ? staticFiles.get(pathname) : null;
  if (!asset) return false;
  const useGzip = /(?:^|,\s*)gzip(?:,|$)/i.test(req.headers['accept-encoding']??'');
  res.writeHead(200,{'Content-Type':asset.contentType,'Vary':'Accept-Encoding','Cache-Control':'no-cache',
    'Referrer-Policy':'no-referrer',...(useGzip?{'Content-Encoding':'gzip'}:{})});
  if (useGzip || asset.raw) res.end(useGzip?asset.gzip:asset.raw);
  else {
    // Backpressure limits the transient output even with a slow LAN client.
    void pipeline([asset.gzip],createGunzip(),res).catch(error=>res.destroy(error));
  }
  return true;
}

export function createRideServer({page,assets,soundDir,iceServers=[{urls:'stun:stun.l.google.com:19302'}],turn,maps=sharedRules.mapDefinitions()}={}) {
  const installedMaps = new Map();
  for (const map of maps) {
    if (!installedMaps.has(map.id)) installedMaps.set(map.id, []);
    installedMaps.get(map.id).push(map);
  }
  const rooms = new Map();
  const staticFiles = buildStaticFiles({page,assets});
  const sweep = setInterval(()=>{
    const now = Date.now();
    for (const [code,room] of rooms) {
      for (const player of room.players.values()) {
        if (!player.stream && player.expires<=now) removePlayer(room,player);
      }
      if (!room.players.size) { rooms.delete(code); continue; }
      if (room.phase==='tuning' && roomRosterOnline(room) && (tuningDeadlineReached(room,now) || allRoomPlayersReady(room))) {
        if (!beginRoomRound(room,now)) publish(room);
      }
      if (room.phase==='race' && now>=room.round.deadline) {
        if (isChaseFormat(room.format)) settleChaseRound(room,true);
        else for (const player of room.roster) retire(room,player.id);
        publish(room);
      }
    }
  },500).unref();
  const heartbeat = setInterval(()=>{
    for (const room of rooms.values()) for (const player of room.players.values()) {
      if (player.stream?.writableLength>streamBacklogBytes) player.stream.destroy();
      else player.stream?.write(': ping\n\n');
    }
  },10_000).unref();

  const server = createServer(async (req,res)=>{
    try {
      const url = new URL(req.url,'http://localhost');
      const {pathname} = url;
      if (req.method==='OPTIONS' && (pathname.startsWith('/online/') || pathname.startsWith('/sound/'))) {
        res.writeHead(204,CORS_HEADERS).end();
        return;
      }
      if (serveStatic(req,res,staticFiles,pathname)) return;
      if (pathname.startsWith('/sound/') && await serveSound(req,res,soundDir,pathname)) return;
      if (req.method==='GET' && pathname==='/online/time') { json(res,200,{now:Date.now()}); return; }
      if (req.method==='GET' && pathname==='/online/host-info') {
        const bound = server.address();
        const port = typeof bound==='object'&&bound ? bound.port : Number(process.env.PORT ?? 8787);
        json(res,200,{port,addresses:listHostAddresses(port)});
        return;
      }
      if (req.method==='GET' && pathname==='/online/map-package') {
        const revision = url.searchParams.get('revision');
        const id = url.searchParams.get('map');
        const code = url.searchParams.get('code');
        const room = code && rooms.get(code);
        const map = code
          ? (room?.route.campus===id && room.route.mapRevision===revision && room.route.mapHash
            ? room.hostedMap ?? installedMaps.get(id)?.find(entry => entry.mapHash===room.route.mapHash)
            : null)
          : installedMaps.get(id)?.find(entry => entry.mapHash && entry.mapRevision===revision);
        if (!map) throw new RoomError('房主缺少所需地图包或修订。',404);
        json(res,200,{ mapHash:map.mapHash, content:map.content });
        return;
      }
      if (req.method==='GET' && pathname==='/online/room-route') {
        const room = rooms.get(url.searchParams.get('code'));
        if (!room) throw new RoomError('找不到房间。',404);
        json(res,200,{ route:room.route });
        return;
      }
      if (req.method==='POST' && pathname==='/online/rooms') {
        const body = await readRequest(req,hostedMapRequestBytes);
        if (body?.protocol!==tuning190.protocol) throw new RoomError('联机版本不匹配，请更新到支持协议 v9 的版本。',400);
        const joining = typeof body.code==='string';
        let room = joining?rooms.get(body.code):null;
        if (joining && !room) throw new RoomError('找不到房间。',404);
        if (room && room.phase!=='lobby') throw new RoomError('这场比赛已经开始。');
        if (!room) {
          if (rooms.size>=ROOM_LIMIT) throw new RoomError('房间已达上限，请稍后再试。',503);
          if (typeof body.format !== 'string' || !Object.hasOwn(ROOM_ROUNDS,body.format)) throw new RoomError('赛制无效。',400);
          const district = body.format===DISTRICT_CHASE_RULES.format;
          const scene = district ? districtScene(body.districtScene ?? undefined) : null;
          if (district && !scene) throw new RoomError('房主缺少所需街区捉人场景或修订。',400);
          const {route,hostedMap} = resolveRoomRoute(body,installedMaps);
          if (scene && (route.campus!==scene.mapId || route.mapRevision!==scene.mapRevision || route.id!==scene.courseId ||
              route.seed!==null || route.networkRevision || route.variant.direction!=='forward' || route.variant.laps!==1)) {
            throw new RoomError('街区捉人场景需要固定赛道及指定地图修订。',400);
          }
          const params = scene ? districtRules(scene.rulesId,scene.rulesRevision) : null;
          const vehicleRule = body.format==='triathlon' ? 'bike' : (body.vehicleRule===undefined ? 'bike' : body.vehicleRule);
          const rideModeRule = body.rideModeRule===undefined ? 'free' : body.rideModeRule;
          if (!sharedRules.isRideModeRule(rideModeRule)) throw new RoomError('驾驶模式无效。',400);
          const weather = body.weather===undefined ? 'day' : body.weather;
          const windSpeed = clampWindSpeed(body.windSpeed,0);
          const windDir = clampWindDir(body.windDir,0);
          const tuningSeconds = clampTuningSeconds(body.tuningSeconds,0);
          const collision = Boolean(body.collision);
          const traffic = normalizeTraffic(body.traffic);
          if (!VEHICLE_RULES.has(vehicleRule)) throw new RoomError('车型规则无效。',400);
          if (!WEATHERS.has(weather)) throw new RoomError('天气无效。',400);
          let code;
          do { code = Array.from(randomBytes(8),byte=>alphabet[byte%alphabet.length]).join(''); } while (rooms.has(code));
          room = {code,matchId:identifier(),roundSerial:0,players:new Map(),format:body.format,route,installedMaps,hostedMap,
            ...roomBudgetSettings(params?.roomSettings??body),
            windMode:normalizeWindMode(body.windMode),windSeed:randomBytes(4).readUInt32LE(),
            vehicleRule,rideModeRule,weather,windSpeed,windDir,tuningSeconds,collision,traffic,tuning:null,phase:'lobby',round:null,roster:[],history:[],standing:[],winners:[],
            ...(scene && {districtScene:scene,districtRules:params,...params.roomSettings}),sky:roomSky(body.sky)};
        }
        if (req.destroyed && !req.complete) return;
        if (joining && room.route.mapHash && body.mapHash!==room.route.mapHash) {
          throw new RoomError('地图包内容不同，请安装房主那一份。',409);
        }
        const player = addPlayer(room,body.name,body);
        if (!joining) { room.host = player.id; rooms.set(room.code,room); }
        publish(room);
        const ice = iceServers.slice();
        if (turn) {
          const username = Math.floor(Date.now()/1000+7200)+':'+player.id;
          ice.push({urls:turn.urls,username,credential:createHmac('sha1',turn.secret).update(username).digest('base64')});
        }
        json(res,200,{id:player.id,token:player.token,room:roomState(room),iceServers:ice});
        return;
      }
      const match = /^\/online\/rooms\/([A-Z2-9]{8})\/(events|command)$/.exec(pathname);
      if (!match) throw new RoomError('找不到此页面。',404);
      const room = rooms.get(match[1]);
      const id = url.searchParams.get('id');
      const player = room?.players.get(id);
      if (match[2]==='events' && req.method==='GET') {
        if (!player || player.token!==url.searchParams.get('token')) {
          res.writeHead(204,CORS_HEADERS).end();
          return;
        }
        player.stream?.end();
        player.stream = res;
        player.sentSkinHashes = new Set();
        res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform',
          'X-Accel-Buffering':'no',...CORS_HEADERS});
        res.flushHeaders();
        res.write('retry: 1200\n\n');
        const connectedAt=Date.now();
        if (tuningDeadlineReached(room,connectedAt)) beginRoomRound(room,connectedAt);
        publish(room);
        for (const signal of player.signals.splice(0)) event(player,'signal',signal);
        res.on('close',()=>{
          if (player.stream!==res) return;
          player.stream = null;
          player.sentSkinHashes.clear();
          player.expires=Date.now()+RECONNECT;
          publish(room);
        });
        return;
      }
      if (match[2]==='command' && req.method==='POST') {
        if (!player || req.headers.authorization!=='Bearer '+player.token) throw new RoomError('房间连接已失效。',403);
        const body = await readRequest(req,room.host===player.id ? hostedMapRequestBytes : guestCommandRequestBytes);
        if(room.host!==player.id && body?.skinSpec?.schemaVersion!==2 && Buffer.byteLength(JSON.stringify(body))>MAX_SKIN_SPEC_BYTES+16_384)
          throw new RoomError('请求过大。',413);
        if (rooms.get(room.code)!==room || room.players.get(id)!==player) throw new RoomError('房间连接已失效。',403);
        applyCommand(room,player,body);
        json(res,200,{ok:true});
        return;
      }
      throw new RoomError('请求方式不支持。',405);
    } catch (error) {
      if (error instanceof RoomError) { if (!res.destroyed) json(res,error.status,{error:error.message}); }
      else { console.error(error); if (!res.destroyed) json(res,500,{error:'联机服务暂时不可用。'}); }
    }
  });
  server.on('close',()=>{clearInterval(sweep);clearInterval(heartbeat);});
  return server;
}

// Only the opt-in game window has its own Chrome profile. A user's normal
// browser can already be running and must never inherit these launch options.
async function openGameWindow(target) {
  const local = process.env.LOCALAPPDATA;
  if (process.platform !== 'win32' || !local) return openBrowser(target);
  const profile = join(local,'FORZERO','GameWindow');
  const roots = [process.env.ProgramW6432,process.env.ProgramFiles,process.env['ProgramFiles(x86)'],local];
  for (const root of new Set(roots)) {
    if (!root) continue;
    const chrome = join(root,'Google','Chrome','Application','chrome.exe');
    try {
      if (!(await stat(chrome)).isFile()) continue;
      await mkdir(profile,{recursive:true});
      const child = spawn(chrome,[
        '--user-data-dir='+profile, '--app='+target, '--no-first-run', '--no-default-browser-check',
        '--disable-extensions', '--disable-component-extensions-with-background-pages',
        '--disable-features=SpareRendererForSitePerProcess', '--js-flags=--optimize-for-size',
      ],{detached:true,stdio:'ignore',windowsHide:true});
      await new Promise((resolve,reject) => {
        child.once('error',reject);
        child.once('spawn',resolve);
      });
      child.unref();
      return;
    } catch (error) {
      if (error.code!=='ENOENT') console.warn('Game window unavailable:',error.message);
    }
  }
  openBrowser(target);
}

function openBrowser(target) {
  const command = process.platform==='win32' ? ['cmd',['/c','start','',target]] :
    process.platform==='darwin' ? ['open',[target]] : ['xdg-open',[target]];
  try { spawn(command[0],command[1],{detached:true,stdio:'ignore',windowsHide:true}).unref(); } catch {}
}

async function listenWithFallback(server,host,requestedPort,allowFallback) {
  const maxPort = allowFallback ? requestedPort+12 : requestedPort;
  for (let port=requestedPort; port<=maxPort; port++) {
    try {
      await new Promise((resolve,reject)=>{
        server.once('error',reject);
        server.listen(port,host,()=>{server.off('error',reject);resolve();});
      });
      return server.address().port;
    } catch (error) {
      if (error.code!=='EADDRINUSE' || port===maxPort) throw error;
    }
  }
}

const gameVersion = (page, assets) => /(?:FORZERO:\s*BUDGET[^<]*?|荔园环骑)\s+([0-9.]+)<\/title>/
  .exec(String(assets?.['/index.html']?.body ?? page))?.[1] ?? null;

const desktopSaveVersions = ['6.0.4','6.0.3','6.0.2','6.0.1','6.0.0','5.10.3','5.10.2','5.10.1','5.10.0','5.9.0','5.8.2','5.8.1','5.8.0','5.7.2','5.7.1','5.7.0','5.6.2','5.6.1','5.6.0','5.5.0','5.4.1','5.4.0','5.3.0','5.2.2','5.2.1','5.2.0','5.1.1','5.1.0','5.0.3','5.0.2','5.0.1','5.0.0','4.1.0','4.0.5','4.0.4','4.0.3','4.0.2','4.0.1','4.0.0','3.1.19','3.1.18','3.1.17','3.1.16','3.1.15','3.1.14','3.1.13','3.1.12','3.1.11','3.1.10','3.1.9','3.1.8','3.1.7','3.1.6','3.1.5','3.1.4','3.1.3','3.1.2','3.1.1','3.1.0','3.0.2','3.0.1','3.0.0','2.6.6fork-b7','2.6.6fork-b6','2.6.6fork-b5','2.6.6','2.6.5','2.6.4','2.6.3','2.6.2','2.6.1','2.6.0','2.5.7','2.5.6','2.5.5','2.5.4','2.5.3','2.5.2','2.5.1.1','2.5.1','2.5.0','2.4.0','2.3.4','2.3.3.1','2.3.3','2.3.2','2.3.1',
  '2.1.0','2.0.0','1.9.1.1','1.9.1','1.9.0','1.8.8','1.8.7','1.8.6','1.8.5','1.8.1'];
const legacySaveVersions = ['1.8.0','1.7.0','1.6.6','1.6.5','1.6.4','1.6.3','1.6.2','1.6.1','1.6.0','1.5.0'];

export function previousDesktopSaveFiles(entryUrl, version) {
  const portable = /^forzero-budget-windows-x64-/i.test(basename(dirname(fileURLToPath(entryUrl))));
  const prefixes = portable ? ['forzero-budget-windows-x64-','forzero-budget-'] : ['forzero-budget-','forzero-budget-windows-x64-'];
  const previous = desktopSaveVersions.slice(desktopSaveVersions.indexOf(version)+1);
  if (version?.startsWith('6.')) {
    return previous.filter(value=>value.startsWith('6.')).flatMap(value=>prefixes.map(
      prefix=>new URL('../'+prefix+value+'/save/6/player-data.json',entryUrl)));
  }
  const directories = [...previous.flatMap(value=>prefixes.map(prefix=>prefix+value)),
    ...legacySaveVersions.map(value=>'szu-litchi-loop-'+value)];
  return directories.map(directory=>new URL('../'+directory+'/save/player-data.json',entryUrl));
}

async function appInstanceId(saveDir, htmlFile) {
  const location = resolve(saveDir ?? htmlFile);
  let canonical;
  try { canonical = await realpath(location); }
  catch (error) {
    if (error.code!=='ENOENT') throw error;
    canonical = join(await realpath(dirname(location)),basename(location));
  }
  if (process.platform==='win32') canonical=canonical.toLowerCase();
  return createHash('sha256').update(canonical).digest('hex');
}

export function createAppShell({page,assets,soundDir,saveDir,instanceId=null,previousSaveFile,iceServers,turn,mapPackageDir,roomPort=8787,roomHost='0.0.0.0',allowPortFallback=true,idleMs=8000,bootTimeoutMs=60_000,onShutdown}={}) {
  const staticFiles = buildStaticFiles({page,assets,instanceId});
  const version = gameVersion(page, assets);
  const saveFormat = version?.startsWith('6.') ? 'forzero-6-save' : 'litchi-save';
  const clients = new Set();
  let hostServer = null, hostPort = null, hostOp = Promise.resolve(), saveOp = Promise.resolve(), closing = false;
  let shutdownTimer = null, bootTimer = null;

  const saveFilePath = saveDir ? fileURLToPath(new URL('player-data.json', pathToFileURL(saveDir + '/'))) : null;
  const pendingFilePath = saveDir ? join(saveDir, 'player-data.pending.json') : null;
  const saveRevisionPattern = /^[a-f0-9-]{36}$/;
  function saveTag(data) {
    if (!data) return '"empty"';
    const { desktopSaveRevision } = data;
    const revision = typeof desktopSaveRevision === 'string' && saveRevisionPattern.test(desktopSaveRevision)
      ? desktopSaveRevision : createHash('sha256').update(JSON.stringify(data)).digest('hex');
    return `"${revision}"`;
  }
  function validSave(data) {
    return data?.format===saveFormat && data.version===1 &&
      data.storage && typeof data.storage==='object' && !Array.isArray(data.storage);
  }
  async function readSaveFile() {
    if (!saveFilePath) return null;
    try {
      const data=JSON.parse(await readFile(saveFilePath,'utf8'));
      if (!validSave(data)) throw new SyntaxError('Invalid current save');
      return data;
    } catch (error) {
      if (error instanceof SyntaxError) throw new RoomError('本地 player-data.json 已损坏，原文件已保留。',409);
      if (error.code!=='ENOENT') throw error;
    }
    for(const file of [previousSaveFile??[]].flat()) {
      try {
        const data=JSON.parse(await readFile(file,'utf8'));
        if(validSave(data)) return data;
      } catch(error) {
        if(error.code!=='ENOENT' && !(error instanceof SyntaxError)) throw error;
      }
    }
    return null;
  }
  function validStoragePatch(storage) {
    return storage && typeof storage==='object' && !Array.isArray(storage) &&
      Object.values(storage).every(value=>value===null || typeof value==='string');
  }
  async function readPendingSave(saved) {
    if (!pendingFilePath) return null;
    try {
      const pending = JSON.parse(await readFile(pendingFilePath,'utf8'));
      if (pending?.version!==1 || typeof pending.revision!=='string' || !saveRevisionPattern.test(pending.revision) ||
          typeof pending.updatedAt!=='string' || !validStoragePatch(pending.storage)) throw new SyntaxError('Invalid pending save');
      return pending.revision===saved?.desktopAppliedPendingRevision ? null : pending;
    } catch (error) {
      if (error.code==='ENOENT') return null;
      if (error instanceof SyntaxError) throw new RoomError('本地待写存档已损坏，原文件已保留。',409);
      throw error;
    }
  }
  async function readSaveState() {
    const saved = await readSaveFile();
    const pending = await readPendingSave(saved);
    return {saved,pending,tag:pending?'"'+pending.revision+'"':saveTag(saved)};
  }
  function mergePendingStorage(storage, patch) {
    const merged = Object.assign(Object.create(null),storage);
    for (const [key,value] of Object.entries(patch)) {
      if (value===null) delete merged[key];
      else merged[key] = value;
    }
    return merged;
  }
  function visibleSave({saved,pending}) {
    const data = pending ? {
      format:saveFormat,version:1,updatedAt:pending.updatedAt,
      storage:mergePendingStorage(saved?.storage,pending.storage),friends:saved?.friends ?? [],
    } : saved && {...saved};
    if (data) {
      delete data.desktopSaveRevision;
      delete data.desktopAppliedPendingRevision;
    }
    return data;
  }
  function queueSave(operation) {
    const op = saveOp.then(operation);
    saveOp = op.catch(()=>{});
    return op;
  }
  function checkSaveTag(expectedTag, actualTag, required) {
    if ((required || expectedTag!==undefined) && expectedTag!==actualTag) {
      throw new RoomError('桌面存档已经更新，正在重新同步。',412);
    }
  }
  // Windows readers may briefly deny replacement. Keep the same flushed file
  // inside the save queue. Never delete the previous save to make room.
  const renameWaitMs = [32, 64, 128, 256];
  async function replaceSaveFile(target, text) {
    const temporary = target + '.tmp';
    await writeFile(temporary,text,{encoding:'utf8',flush:true});
    for (let retry = 0; ; retry++) {
      try {
        await rename(temporary,target);
        return;
      } catch (error) {
        if (process.platform !== 'win32' || retry >= renameWaitMs.length ||
            !['EPERM','EBUSY','EACCES'].includes(error.code)) throw error;
        await delay(renameWaitMs[retry]);
      }
    }
  }
  function writePendingSave(patch, expectedTag) {
    if (!pendingFilePath) throw new RoomError('当前桌面实例无法写入待存档。',409);
    if (closing) throw new RoomError('游戏正在退出。',503);
    return queueSave(async()=>{
      const {saved,pending,tag} = await readSaveState();
      checkSaveTag(expectedTag,tag,true);
      const next = {version:1,revision:randomUUID(),updatedAt:new Date().toISOString(),
        storage:{...pending?.storage,...patch.storage}};
      const text = JSON.stringify(next);
      const personal = {...visibleSave({saved,pending:next}),friends:null};
      if (Buffer.byteLength(text)>sharedRules.MAX_SAVE_BYTES || Buffer.byteLength(JSON.stringify(personal))>sharedRules.MAX_SAVE_BYTES) {
        throw new RoomError('存档过大。',413);
      }
      await mkdir(saveDir, { recursive: true });
      await replaceSaveFile(pendingFilePath,text);
      return '"'+next.revision+'"';
    });
  }
  function writeSaveFile(incoming, expectedTag) {
    if (!saveFilePath) return saveTag(null);
    if (closing) throw new RoomError('游戏正在退出。',503);
    return queueSave(async()=>{
      const {saved:prev,pending,tag} = await readSaveState();
      checkSaveTag(expectedTag,tag,Boolean(pending));
      const storage = incoming.storage ?? prev?.storage ?? {};
      const desktopAppliedPendingRevision = pending?.revision ?? prev?.desktopAppliedPendingRevision;
      const merged = {
        format: saveFormat,
        version: 1,
        desktopSaveRevision: randomUUID(),
        ...(desktopAppliedPendingRevision && {desktopAppliedPendingRevision}),
        updatedAt: typeof incoming.updatedAt==='string' ? incoming.updatedAt : new Date().toISOString(),
        storage: pending ? mergePendingStorage(storage,pending.storage) : storage,
        friends: Array.isArray(incoming.friends) ? incoming.friends : (Array.isArray(prev?.friends) ? prev.friends : []),
      };
      await mkdir(saveDir, { recursive: true });
      await replaceSaveFile(saveFilePath,JSON.stringify(merged,null,2));
      // The committed receipt makes this cleanup safe to retry after a restart.
      if (pending) await unlink(pendingFilePath).catch(()=>{});
      return saveTag(merged);
    });
  }

  const sameLocalOrigin = req=>{
    const origin = req.headers.origin;
    if (!origin) return true;
    const bound = server.address();
    const port = typeof bound==='object'&&bound ? bound.port : '';
    return origin===`http://127.0.0.1:${port}` || origin===`http://localhost:${port}`;
  };
  const localJson = (res,status,data,headers)=>{
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers});
    res.end(JSON.stringify(data));
  };
  const hostInfo = ()=>({
    app:'szu-litchi-loop',version,buildVersion:version,instanceId,
    hosting:Boolean(hostServer),
    port:hostPort,
    localOrigin:hostPort?`http://127.0.0.1:${hostPort}`:null,
    addresses:hostPort?listHostAddresses(hostPort):[],
  });

  function startHost() {
    hostOp = hostOp.then(async ()=>{
      if (closing) throw new RoomError('游戏正在退出。',503);
      if (hostServer) return {ok:true,...hostInfo()};
      const maps = sharedRules.mapDefinitions();
      const hostedMaps = await loadHostedMaps(mapPackageDir, maps).catch(error => {
        throw new RoomError('无法加载联机地图包：' + error.message, 400);
      });
      const srv = createRideServer({page,assets,soundDir,iceServers,turn,maps:[...maps,...hostedMaps]});
      const port = await listenWithFallback(srv,roomHost,roomPort,allowPortFallback);
      hostServer = srv;
      hostPort = port;
      return {ok:true,...hostInfo()};
    });
    const current = hostOp;
    hostOp = hostOp.catch(()=>{});
    return current;
  }

  function stopHost() {
    hostOp = hostOp.then(async ()=>{
      const srv = hostServer;
      hostServer = null;
      hostPort = null;
      if (srv) {
        srv.closeAllConnections?.();
        await new Promise(resolve=>srv.close(()=>resolve()));
      }
      return {ok:true,...hostInfo()};
    });
    const current = hostOp;
    hostOp = hostOp.catch(()=>{});
    return current;
  }

  async function shutdown() {
    if (closing) return;
    closing = true;
    clearTimeout(bootTimer);
    clearTimeout(shutdownTimer);
    clearInterval(heartbeat);
    for (const stream of clients) stream.end();
    clients.clear();
    await stopHost();
    await saveOp;
    server.closeAllConnections?.();
    await new Promise(resolve=>server.close(()=>resolve()));
    onShutdown?.();
  }

  const heartbeat = setInterval(()=>{
    for (const stream of clients) {
      if (stream.writableLength>65_536) stream.destroy();
      else stream.write(': ping\n\n');
    }
  },10_000).unref();

  if (bootTimeoutMs>0) bootTimer = setTimeout(()=>{ if (!clients.size) void shutdown(); },bootTimeoutMs).unref();

  const server = createServer(async (req,res)=>{
    try {
      const {pathname} = new URL(req.url,'http://127.0.0.1');
      if (serveStatic(req,res,staticFiles,pathname)) return;
      if (pathname.startsWith('/sound/') && await serveSound(req,res,soundDir,pathname)) return;
      if (req.method==='GET' && pathname==='/app/status') {
        localJson(res,200,hostInfo());
        return;
      }
      if (req.method==='GET' && pathname==='/app/keepalive') {
        clearTimeout(bootTimer);
        clearTimeout(shutdownTimer);
        res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','X-Accel-Buffering':'no'});
        res.flushHeaders();
        res.write('retry: 1000\n\n');
        clients.add(res);
        res.on('close',()=>{
          clients.delete(res);
          if (!closing && clients.size===0 && idleMs>0) {
            clearTimeout(shutdownTimer);
            shutdownTimer = setTimeout(()=>{ if (clients.size===0) void shutdown(); },idleMs).unref();
          }
        });
        return;
      }
      if (req.method==='POST' && (pathname==='/app/host/start' || pathname==='/app/host/stop')) {
        if (!sameLocalOrigin(req)) throw new RoomError('仅允许本机游戏页面操作。',403);
        const result = pathname==='/app/host/start' ? await startHost() : await stopHost();
        localJson(res,200,result);
        return;
      }
      if (req.method==='GET' && pathname==='/app/save') {
        const state = await queueSave(readSaveState);
        const data = visibleSave(state);
        localJson(res,200,{instanceId,exists:Boolean(data),data,
          pendingRevision:state.pending?.revision ?? null,pendingKeys:Object.keys(state.pending?.storage ?? {})},{ETag:state.tag});
        return;
      }
      if (req.method==='POST' && (pathname==='/app/save' || pathname==='/app/save/pending')) {
        if (!sameLocalOrigin(req)) throw new RoomError('仅允许本机游戏页面操作。',403);
        if (instanceId && req.headers['x-forzero-installation']!==instanceId) {
          req.resume();
          throw new RoomError('桌面安装已切换，请重新打开游戏。',409);
        }
        if (Number(req.headers['content-length'])>sharedRules.MAX_SAVE_BYTES) {
          req.resume();
          throw new RoomError('存档过大。',413);
        }
        const chunks = [];
        let bytes = 0;
        for await (const chunk of req) {
          bytes += chunk.length;
          if (bytes<=sharedRules.MAX_SAVE_BYTES) chunks.push(chunk);
        }
        if (bytes>sharedRules.MAX_SAVE_BYTES) throw new RoomError('存档过大。',413);
        let body;
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
        catch { throw new RoomError('存档格式错误。',400); }
        const pending = pathname==='/app/save/pending';
        if (pending ? body?.version!==1 || !validStoragePatch(body.storage) : !validSave(body)) {
          throw new RoomError('存档格式或版本不兼容。',400);
        }
        const tag = pending ? await writePendingSave(body,req.headers['if-match'])
          : await writeSaveFile(body,req.headers['if-match']);
        localJson(res,200,{ok:true},{ETag:tag});
        return;
      }
      throw new RoomError('找不到此页面。',404);
    } catch (error) {
      if (error instanceof RoomError) { if (!res.destroyed) localJson(res,error.status,{error:error.message}); }
      else { console.error(error); if (!res.destroyed) localJson(res,500,{error:'本地联机控制失败。'}); }
    }
  });
  server.on('close',()=>{clearTimeout(bootTimer);clearTimeout(shutdownTimer);clearInterval(heartbeat);});
  return {server,startHost,stopHost,shutdown,hostInfo};
}

async function findRunningApp(startPort,instanceId) {
  for (let port=startPort; port<=startPort+12; port++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/app/status`,{signal:AbortSignal.timeout(400)});
      if (response.ok) {
        const data = await response.json().catch(()=>null);
        if (data?.app==='szu-litchi-loop' && data.instanceId===instanceId) return `http://127.0.0.1:${port}/`;
      }
    } catch {}
  }
  return null;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  let page, assets, soundDir, saveDir, previousSaveFile;
  if (process.env.RIDE_HTML) {
    page = await readFile(process.env.RIDE_HTML);
  } else {
    assets = await loadStaticAssets(new URL('./',import.meta.url),{compressScript:true}).catch(error=>{
      if (error.code!=='ENOENT') throw error;
      return null;
    });
    if (assets) {
      soundDir = fileURLToPath(new URL('./sound',import.meta.url));
      saveDir = fileURLToPath(new URL('./save',import.meta.url));
      previousSaveFile = previousDesktopSaveFiles(import.meta.url, gameVersion(page, assets));
    } else {
      assets = await loadStaticAssets(new URL('../dist-v2/desktop/',import.meta.url),{compressScript:true}).catch(error=>{
        if (error.code==='ENOENT') {
          throw new Error('未找到构建产物 dist-v2/desktop/index.html，请先运行 npm run build。 / Build output dist-v2/desktop/index.html not found; run "npm run build" first.');
        }
        throw error;
      });
      soundDir = fileURLToPath(new URL('../dist-v2/desktop/sound',import.meta.url));
      saveDir = fileURLToPath(new URL('../save',import.meta.url));
    }
  }
  const iceServers = process.env.RIDE_ICE_SERVERS ? JSON.parse(process.env.RIDE_ICE_SERVERS) : undefined;
  const turn = process.env.RIDE_TURN_URLS && process.env.RIDE_TURN_SECRET ?
    {urls:process.env.RIDE_TURN_URLS.split(',').map(url=>url.trim()).filter(Boolean),secret:process.env.RIDE_TURN_SECRET} : undefined;
  const host = process.env.HOST ?? '0.0.0.0';
  const mapPackageDir = process.env.FORZERO_LAN_MAPS ?? fileURLToPath(new URL('./map-packs', import.meta.url));
  const requestedPort = Number(process.env.PORT ?? 8787);
  const version = gameVersion(page, assets);

  if (process.argv.includes('--app')) {
    if (saveDir && version?.startsWith('6.')) {
      saveDir=join(saveDir,'6');
      await mkdir(dirname(saveDir), {recursive:true});
    }
    const launch = process.argv.includes('--window') ? openGameWindow :
      process.argv.includes('--open') || process.env.RIDE_OPEN==='1' ? openBrowser : null;
    const appStartPort = Number(process.env.APP_PORT ?? 18787);
    const instanceId = await appInstanceId(saveDir,process.env.RIDE_HTML);
    const existing = await findRunningApp(appStartPort,instanceId);
    if (existing) {
      await launch?.(existing);
      process.exit(0);
    }
    const idleMs = Number(process.env.RIDE_IDLE_MS ?? 8000);
    const shell = createAppShell({
      page,assets,soundDir,saveDir,instanceId,previousSaveFile,iceServers,turn,mapPackageDir,roomPort:requestedPort,roomHost:host,allowPortFallback:!process.env.PORT,
      idleMs,onShutdown:()=>process.exit(0),
    });
    const appPort = await listenWithFallback(shell.server,'127.0.0.1',appStartPort,!process.env.APP_PORT);
    const localUrl = `http://127.0.0.1:${appPort}/`;
    await launch?.(localUrl);
  } else {
    const maps = sharedRules.mapDefinitions();
    const hostedMaps = await loadHostedMaps(mapPackageDir, maps);
    const server = createRideServer({page,assets,soundDir,iceServers,turn,maps:[...maps,...hostedMaps]});
    const port = await listenWithFallback(server,host,requestedPort,!process.env.PORT);
    const localUrl = `http://127.0.0.1:${port}/`;
    console.log(`\nFORZERO: BUDGET（有限竞速：地贫线）${version?' '+version:''} 房主联机服务已启动（端口 ${port}）`);
    console.log(`本机游戏入口：${localUrl}`);
    const addresses = listHostAddresses(port);
    if (addresses.length) {
      console.log('\n好友可在本地游戏「联机 → 房主地址」填入以下 IP，或直接用浏览器访问：');
      for (const item of addresses) console.log(`  [${item.label} · ${item.name}] ${item.address}:${item.port}  (${item.url}/)`);
    } else {
      console.log('\n未检测到局域网/虚拟局域网 IPv4，请检查网络连接或 Radmin VPN。');
    }
    console.log('\n提示：首次运行若弹出 Windows 防火墙提示，请勾选允许访问。关闭本窗口即停止房主服务。\n');
    if (process.argv.includes('--open') || process.env.RIDE_OPEN==='1') openBrowser(localUrl);
  }
}
