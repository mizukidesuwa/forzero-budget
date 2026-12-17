// @ts-check
import { COUNTDOWN_TICKS, STEP_MS } from '../core/clock.js';
import { add, clamp, mix } from '../core/math.js';
import { mapAuthoringLimits } from '../data/map-authoring.js';
import { mapDefinition } from '../data/maps.js';
import { districtChaseRules, districtChaseZoneAt, districtRules, districtScene } from '../data/modes.js';
import { districtReplayRules } from '../data/district-replay.js';
import { defaultRiderSkin } from '../data/rider-skins.js';
import sharedRules from '../data/shared-rules.cjs';
import { onlineContactRules } from '../data/traffic.js';
import { nearestCourierLandmark } from '../race/courier.js';
import { advanceOnlineChaseLock, evaluateOnlineChasePeers, isOnlineChaseRoom, onlineChaseSnapshot } from '../race/online-chase.js';
import { readSeedCode } from '../race/seed-code.js';
import { knownPaint, knownVehicle, buildBike, buildVehicleTuning, bicycleStyle } from '../ride/vehicles.js';
import { knownSkinId, normalizeSkinSpec, skinSpecHash } from '../ride/rider-skin.js';
import { tuning190 } from '../ride/tuning-rules.js';
import { pointDistance } from '../world/geometry.js';
import { createWorldQuery } from '../world/query.js';
import { getCampusProvider } from '../world/registry.js';
import { resolveRouteRef, routeRefForCourse } from '../world/route-resolver.js';
import { availableCourses, makeNetworkCourse, makeSeedCourse, networkForCampus } from '../world/seed-courses.js';
import { coursesByCampus } from '../world/scene-builder.js';
import { chaseReplayState } from './chase-replay-state.js';
import { createDistrictReplaySession } from './district-replay-session.js';
import { readRiderContact, riderContactChannel } from './rider-contact-channel.js';

export const peerSkinVisibility={hidden:false};
export const ONLINE_POSE_BYTES = 32;
export const ONLINE_PROGRESS_POSE_BYTES = ONLINE_POSE_BYTES + 4;
export const ONLINE_POSE_INTERVAL = 1000 / 15;
export const ONLINE_INTERPOLATION = 125;
export const ONLINE_PROBE_INTERVAL = 1000;
export const ONLINE_PROBE_TIMEOUT = 2500;
export const ONLINE_PROBE_BYTES = 5;
export const ONLINE_PING = 1;
export const ONLINE_PONG = 2;
export const ONLINE_CHANNEL = 'ride-v' + tuning190.protocol;
export const ONLINE_API = '/online/rooms';

const POSE_BOUNDS_MARGIN = 48;
const MAX_POSE_HEIGHT = mapAuthoringLimits.terrainHeight + 50;
const defaultSkinHash = skinSpecHash(defaultRiderSkin);

/** @type {Record<string, string>} */
export const ONLINE_FORMAT = {
  bo1: 'BO1',
  bo3: 'BO3',
  league: '积分联赛',
  random: '盲盒随机',
  triathlon: '四项全能',
  chase: '联机捉人',
  [districtChaseRules.format]: '街区捉人',
};

/** @type {Record<string, string>} */
export const ONLINE_VEHICLE_RULE = {
  bike: '统一自行车',
  trail: '统一越野小摩托',
  ebike: '统一新国标电动车',
  chair: '统一电动轮椅',
  any: '自由混选',
};

/** @param {any} round @returns {string | null} */
export const roundIdentity = round => round?.id ?? (round ? `${round.number}:${round.goAt}` : null);

/** @param {any} session */
export function contactRound(session) {
  if (!session || session.retired || session.state.phase !== 'race' || !session.state.collision || !session.startedRound) return null;
  const round = roundIdentity(session.state.round);
  return round === session.startedRound ? round : null;
}

/** @param {Map<string, any>} remoteSkins @param {any} player */
export function onlinePlayerSkin(remoteSkins, player) {
  const spec = remoteSkins.get(player?.skinSpecHash);
  return spec && spec.id === player.skinId ? spec : null;
}

/** @param {Map<string, any>} remoteSkins @param {any} state */
export function cacheOnlineSkins(remoteSkins, state) {
  const players = state.players.map((/** @type {any} */ { skinSpec, ...player }) => {
    if (skinSpec == null) return player;
    const spec = normalizeSkinSpec(skinSpec);
    if (spec?.class !== 'model' || spec.id === 'default' || spec.id !== player.skinId ||
        skinSpecHash(spec) !== player.skinSpecHash) return { ...player, skinSpecHash: null };
    remoteSkins.set(player.skinSpecHash, spec);
    return player;
  });
  const referenced = new Set(players.filter((/** @type {any} */ player) => onlinePlayerSkin(remoteSkins, player)).map((/** @type {any} */ player) => player.skinSpecHash));
  for (const hash of remoteSkins.keys()) if (!referenced.has(hash)) remoteSkins.delete(hash);
  return { ...state, players };
}

/** @param {any} route */
export function onlineRouteKey(route) {
  if (!route) return '';
  const identity = route.code ?? `${route.campus}:${route.id}:${route.seed ?? ''}:${route.variant?.direction ?? 'forward'}:${route.variant?.laps ?? 1}`;
  return [identity, route.mapRevision ?? '', route.layout ?? '', route.mapHash ?? ''].join(':');
}

/** @param {any} session */
export const hasOnlineCourse = session => Boolean(session.course && session.routeKey === onlineRouteKey(session.state.route));

/** @param {any} session */
export function onlineVehicleForSession(session) {
  const rule = session?.state.vehicleRule ?? 'bike';
  return rule === 'any' ? knownVehicle(session.roomVehicle) : knownVehicle(rule);
}

/** @param {any} event */
export function onlineRoutePayload(event) {
  const ref = routeRefForCourse(event, {
    direction: event.variant?.direction ?? 'forward',
    laps: event.variant?.laps ?? 1,
  });
  return ref ? {
    campus: event.campus,
    id: event.id,
    seed: event.seed ?? null,
    layout: ref.route.layout,
    code: ref.code,
    variant: ref.route.variant,
    mapRevision: ref.route.mapRevision,
    ...(ref.route.networkRevision ? { networkRevision: ref.route.networkRevision, edges: ref.route.edges, raceMetres: Math.round(event.length * 1000) / 1000 } : {}),
  } : null;
}

/** @param {any} state */
export function roomSnapshotProblem(state) {
  if (state?.protocol !== tuning190.protocol) return '联机版本不匹配，请更新到支持协议 v9 的版本。';
  return sharedRules.validRoomSnapshot(state, tuning190.protocol) ? null : '房间数据无效，请重新加入。';
}

/** @param {any} peer @param {number} now */
export function onlinePeerLatency(peer, now) {
  if (peer?.pc.connectionState !== 'connected' || peer.channel?.readyState !== 'open' || !peer.latency ||
      now - peer.latency.at > ONLINE_PROBE_TIMEOUT + ONLINE_PROBE_INTERVAL) return null;
  return Math.round(peer.latency.ms);
}

/** @param {any} session */
export function onlineDataLinks(session) {
  let linked = 0;
  for (const player of session.state.players) {
    const peer = session.peers.get(player.id);
    if (peer?.pc.connectionState === 'connected' && peer.channel?.readyState === 'open') linked++;
  }
  return linked;
}

/** @param {any} state */
export function tuningRidersMissing(state) {
  return state?.phase === 'tuning' && (state.players.length < 2 || state.players.some((/** @type {any} */ player) => !player.online));
}

/** @param {any} session @param {number} [now] */
export function onlineTuningRemainingSec(session, now = performance.now()) {
  if (session?.state.phase !== 'tuning' || !Number.isFinite(session.state.tuning?.endsAt)) return null;
  return Math.max(0, Math.ceil((session.state.tuning.endsAt - (now + (session.serverOffset ?? 0))) / 1000));
}

/** @param {string | undefined} format */
export const chaseReplayFormat = format => format === 'chase' || format === districtChaseRules.format;

/** @param {any} rider @param {number} progressEstimate @param {any} round @param {number} sequence @param {number} epoch */
export function encodeOnlinePose(rider, progressEstimate, round, sequence, epoch) {
  const packet = new ArrayBuffer(ONLINE_PROGRESS_POSE_BYTES);
  const view = new DataView(packet);
  view.setUint16(0, round.poseNumber ?? round.number);
  view.setUint16(2, sequence);
  view.setUint16(4, epoch);
  view.setInt16(6, Math.round(clamp(rider.steering, -1, 1) * 32767));
  const pose = [...rider.position, rider.heading, rider.speed, rider.travel];
  for (const [index, value] of pose.entries()) view.setFloat32(8 + index * 4, value);
  view.setFloat32(ONLINE_POSE_BYTES, progressEstimate);
  return packet;
}

/**
 * Validate and record an incoming 32B/36B binary rider pose packet.
 * @param {any} session
 * @param {any} peer
 * @param {unknown} packet
 * @param {number} [now]
 * @param {(campus: string, mapRevision?: string) => any} [getMapBounds]
 */
export function receiveOnlinePose(
  session,
  peer,
  packet,
  now = performance.now(),
  getMapBounds = (campus, mapRevision) => mapDefinition(campus, mapRevision)?.display?.bounds ?? null,
) {
  if (!session || session.state.phase !== 'race' || !(packet instanceof ArrayBuffer) ||
      (packet.byteLength !== ONLINE_POSE_BYTES && packet.byteLength !== ONLINE_PROGRESS_POSE_BYTES)) return;
  const view = new DataView(packet);
  const poseNumber = view.getUint16(0), sequence = view.getUint16(2), epoch = view.getUint16(4);
  const active = session.state.round;
  const round = roundIdentity(active);
  if (poseNumber !== (active.poseNumber ?? active.number)) return;
  const last = peer.samples.at(-1);
  // Compare modulo the 16-bit wire counter. A three-hour ride wraps twice.
  if (last?.round === round) {
    const advance = (sequence - last.sequence) & 0xffff;
    if (advance === 0 || advance >= 0x8000) return;
  }
  const pose = Array.from({ length: 6 }, (_, index) => view.getFloat32(8 + index * 4));
  const route = session.state?.route;
  const bounds = (route?.campus ? getMapBounds(route.campus, route.mapRevision) : null) ??
    session.bounds ?? session.course?.bounds ?? null;
  const [x, y, z, heading, speed, travel] = pose;
  const travelLimit = route?.networkRevision ? Math.max(50_000, (session.course?.length ?? 0) * 1.5) : 50_000;
  const inHorizontalBounds = bounds
    ? x >= bounds.minX - POSE_BOUNDS_MARGIN && x <= bounds.maxX + POSE_BOUNDS_MARGIN &&
      z >= bounds.minZ - POSE_BOUNDS_MARGIN && z <= bounds.maxZ + POSE_BOUNDS_MARGIN
    : Math.abs(x) <= mapAuthoringLimits.mapCoordinate + POSE_BOUNDS_MARGIN &&
      Math.abs(z) <= mapAuthoringLimits.mapCoordinate + POSE_BOUNDS_MARGIN;
  if (pose.some(value => !Number.isFinite(value)) || !inHorizontalBounds || Math.abs(y) > MAX_POSE_HEIGHT ||
      Math.abs(heading) > Math.PI + 0.01 || Math.abs(speed) > 30 || Math.abs(travel) > travelLimit) return;
  if (last?.round !== round || last.epoch !== epoch) peer.samples.length = 0;
  const distance = packet.byteLength === ONLINE_PROGRESS_POSE_BYTES ? view.getFloat32(ONLINE_POSE_BYTES) : NaN;
  const length = session.course?.length;
  const progress = distance >= 0 && distance <= Math.fround(length) ? Math.min(distance, length) : null;
  peer.samples.push({ round, sequence, epoch, at: now, position: [x, y, z], heading, speed, travel, progress, steering: view.getInt16(6) / 32767 });
  if (peer.samples.length > 12) peer.samples.shift();
  return true;
}

/** @param {any} session @param {number} now */
export function onlineRiderPoses(session, now) {
  if (!session?.startedRound || session.state.phase !== 'race' || session.startedRound !== roundIdentity(session.state.round)) return [];
  const target = now - ONLINE_INTERPOLATION;
  const riders = [];
  for (const [id, peer] of session.peers) {
    const { samples } = peer, last = samples.at(-1);
    if (last?.round !== session.startedRound || now - last.at > 2000) continue;
    let pose = samples[0];
    if (target >= last.at) {
      const dt = Math.min(0.16, (target - last.at) / 1000);
      pose = {
        ...last,
        position: add(last.position, [Math.cos(last.heading) * last.speed * dt, 0, Math.sin(last.heading) * last.speed * dt]),
        travel: last.travel + last.speed * dt,
      };
    } else if (target > pose.at) {
      const next = samples.findIndex((/** @type {any} */ sample) => sample.at >= target);
      const a = samples[next - 1], b = samples[next];
      const fraction = (target - a.at) / (b.at - a.at);
      const turn = Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading));
      pose = {
        position: a.position.map((/** @type {number} */ value, /** @type {number} */ i) => mix(value, b.position[i], fraction)),
        heading: a.heading + turn * fraction,
        speed: mix(a.speed, b.speed, fraction),
        travel: mix(a.travel, b.travel, fraction),
        steering: mix(a.steering, b.steering, fraction),
        progress: Number.isFinite(a.progress) && Number.isFinite(b.progress) ? mix(a.progress, b.progress, fraction) : a.progress,
      };
    }
    const info = session.state.players.find((/** @type {any} */ player) => player.id === id);
    const rule = session.state.vehicleRule ?? 'bike';
    const vehicle = session.state.round.builds?.[id]?.vehicle ?? (rule === 'any' ? knownVehicle(info?.vehicle) : knownVehicle(rule));
    const spec = peerSkinVisibility.hidden || session.hiddenSkinIds?.has(id) ? null : onlinePlayerSkin(session.remoteSkins, info);
    const skin = spec ?? defaultRiderSkin;
    riders.push({
      id, name: info?.name ?? '', paint: knownPaint(info?.paint), vehicle,
      skinId: skin.id, skinVersion: skin.schemaVersion, skinSpec: spec, skin,
      skinSpecHash: spec ? info.skinSpecHash : defaultSkinHash, ...pose, poseAt: last.at,
    });
  }
  return riders;
}

/** @param {any} session @param {any} localRace @param {string} localName @param {number} now */
export function onlineRaceRank(session, localRace, localName, now) {
  if (!session || session.state.phase !== 'race' || !session.course || isOnlineChaseRoom(session)) return null;
  const finished = new Map((session.state.round?.results ?? []).map((/** @type {any} */ r) => [r.id, r.ms]));
  const total = session.state.players.length;
  const multiLap = session.course.variant?.laps > 1;
  /** @param {string} id @param {any} [pose] */
  const progressOf = (id, pose) => {
    const ms = finished.get(id);
    if (ms !== undefined && ms !== null) return 1e9 - ms;
    if (ms === null) return -1e6;
    if (id === session.id) return localRace.progressEstimate;
    if (Number.isFinite(pose?.progress)) return pose.progress;
    if (multiLap) return null;
    const pos = pose?.position;
    return pos ? pointDistance(session.course.path, [pos[0], pos[2]]) : -1;
  };
  const selfProg = progressOf(session.id);
  const rows = [{ id: session.id, name: localName, prog: selfProg }];
  for (const remote of onlineRiderPoses(session, now)) {
    rows.push({ id: remote.id, name: remote.name, prog: progressOf(remote.id, remote) });
  }
  for (const player of session.state.players) {
    if (!rows.some(r => r.id === player.id)) rows.push({ id: player.id, name: player.name, prog: progressOf(player.id) });
  }
  if (rows.some(row => row.prog === null)) return null;
  rows.sort((a, b) => b.prog - a.prog);
  const rank = rows.findIndex(r => r.id === session.id) + 1;
  const leader = rows[0];
  const gapMeters = rank > 1 && leader.prog < 1e8 && selfProg >= 0 ? Math.max(1, Math.round(leader.prog - selfProg)) : 0;
  return { rank, total, gapMeters, leaderName: leader?.name ?? '' };
}

/** @param {any} session @param {any} fallbackBike */
export function onlineRoundBuild(session, fallbackBike) {
  const build = session?.state.round?.builds?.[session.id];
  if (session?.state.phase !== 'race' || !build) return null;
  const { vehicle, parts } = build;
  return {
    vehicle,
    illegal: tuning190.summarize(vehicle, parts).illegal,
    bike: vehicle === 'bike' ? buildBike(parts.tyres, parts.gears, parts.brakes, parts.frame, parts.sprint) : fallbackBike,
    tuning: vehicle === 'bike' ? null : buildVehicleTuning(vehicle, parts),
  };
}

/** @param {any} session @param {number} [now] */
export function getOnlineChaseSnapshot(session, now = performance.now()) {
  return session && isOnlineChaseRoom(session) && session.state.phase === 'race'
    ? onlineChaseSnapshot(session, now)
    : null;
}

/** @param {any} session @param {any} localRider @param {any} worldQuery @param {number} [now] */
export function getOnlineChaseView(session, localRider, worldQuery, now = performance.now()) {
  if (!session || !isOnlineChaseRoom(session) || session.state.phase !== 'race' || !localRider) return null;
  if (!session.chasePingCache) session.chasePingCache = { lastAt: -Infinity, byId: new Map() };
  const view = evaluateOnlineChasePeers(session, localRider.position, onlineRiderPoses(session, now), now, {
    landmarkAt: nearestCourierLandmark,
    pingCache: session.chasePingCache,
    district: session.district,
    query: worldQuery,
  });
  view.lockMs = view.catchCandidate && session.chaseLock?.id === view.catchCandidate.id ? session.chaseLock.heldMs : 0;
  return view;
}

/** @param {string} campus */
export function onlineCourseChoices(campus) {
  const supported = mapDefinition(campus)?.online ?? [];
  return availableCourses(campus).filter(event => supported.includes(event.networkRevision ? 'network' : event.seed ? 'seed' : 'fixed'));
}

/** @param {string} code */
export function onlineCourseFromCode(code) {
  const resolved = resolveRouteRef(code.trim(), {
    coursesByCampus, makeSeedCourse, networkFor: networkForCampus, makeNetworkCourse,
  });
  if (!resolved?.route || resolved.mapRevision !== mapDefinition(resolved.route.campus)?.mapRevision) {
    throw new Error('路线码无效或地图不符。');
  }
  if (!mapDefinition(resolved.route.campus)?.online.includes(resolved.route.source)) {
    throw new Error('当前地图不支持该联机路线类型。');
  }
  return resolved.event;
}

/** @param {any} route */
export function findOnlineCourse(route) {
  checkOnlineMap(route);
  const resolved = resolveRouteRef(route, {
    coursesByCampus, makeSeedCourse, networkFor: networkForCampus, makeNetworkCourse,
  });
  if (!resolved || (route.id && resolved.event.id !== route.id) ||
      (route.networkRevision && (route.raceMetres === undefined
        ? sharedRules.workshopDurationMs(resolved.event.length) > sharedRules.ROUTE_RULES.workshopTimeMs
        : route.raceMetres !== Math.round(resolved.event.length * 1000) / 1000))) {
    throw new Error('房间赛道与本机版本不一致。');
  }
  return resolved.event;
}

/** @param {any} route */
function checkOnlineMap(route) {
  const map = mapDefinition(route?.campus);
  if (!map || (route.mapRevision && route.mapRevision !== map.mapRevision)) {
    throw new Error('本机缺少所需地图或修订 ' + route?.campus + '@' + (route?.mapRevision ?? '?'));
  }
}

/** @param {any} state */
function resolveOnlineDistrict(state) {
  if (state.format !== districtChaseRules.format) return null;
  const ref = state.districtScene;
  const scene = ref ? districtScene(ref) : null;
  const rules = scene && districtRules(scene.rulesId, scene.rulesRevision);
  if (!scene || !rules || ref.rulesId !== scene.rulesId || ref.rulesRevision !== scene.rulesRevision ||
      ref.mapId !== scene.mapId || ref.mapRevision !== scene.mapRevision || ref.courseId !== scene.courseId ||
      state.route?.campus !== scene.mapId || state.route.mapRevision !== scene.mapRevision || state.route.id !== scene.courseId ||
      !getCampusProvider(scene.mapId, scene.mapRevision)?.buildingAt) {
    throw new Error('本机缺少所需街区捉人场景或修订 ' + (ref?.sceneId ?? '?') + '@' + (ref?.sceneRevision ?? '?'));
  }
  return { scene, rules, query: createWorldQuery(scene.mapId, scene.mapRevision) };
}

/**
 * Create a DOM-less online room session engine with injected transport, clock, and host adapters.
 * Preserves the exact plain session & peer shapes inspected by multiplayer tests.
 * @param {{
 *   transport: {
 *     request: (url: string, body?: any, token?: string | null, keepalive?: boolean) => Promise<any>,
 *     subscribe: (url: string, handlers: { onOpen: () => void, onError: () => void, onRoom: (data: string) => void, onSignal: (data: string) => void }) => { close: () => void, readyState?: number },
 *     createPeerConnection: (iceServers: any) => RTCPeerConnection,
 *     fetchMap: (origin: string, code: string, route: any) => Promise<any>,
 *     getHostedMapFields: (routePayload: any) => Promise<any>,
 *     selectRoomMapPackage?: (pack: any) => void,
 *     releaseRoomMapPackages?: (opts: { preserveCampus: string | null }) => void,
 *     needsReturnToLocalMap?: (campus: string) => boolean,
 *     releaseHostLease?: (lease: any, keepalive?: boolean) => Promise<void> | void,
 *   },
 *   clock?: { now: () => number, setTimeout?: (fn: () => void, delay?: number) => any },
 *   host: {
 *     getActiveCampus: () => string,
 *     getRace: () => any,
 *     getDriverProfile: () => any,
 *     getVehicleTunings: () => any,
 *     setActiveWeather: (weather: string) => void,
 *     refreshBicycleModels: () => void,
 *     applyContactImpulse: (rider: any, id: string, ix: number, iz: number, now: number) => void,
 *     populateCoursePicker: () => void,
 *     selectCourse: (event: any) => void,
 *     setSeedCourse: (campus: string, course: any) => void,
 *     getPendingCampus: () => any,
 *     setPendingCampus: (request: any) => void,
 *     enterOnlineRoom: () => number,
 *     exitOnlineRoom: (rideSessionId: number) => void,
 *     returnToLocalMap: (campus: string) => void,
 *     beginTrial: (opts: any) => void,
 *     beginOnlineChaseRound: (district: any, build: any) => void,
 *     isSettingsOpen: () => boolean,
 *     openSettings: (panel: string) => void,
 *     closeSettings: () => void,
 *     isOnlineDialogOpen: () => boolean,
 *     closeOnlineDialog: () => void,
 *     showOnlineDialog: () => void,
 *     getPriorTimestamp: () => number | undefined,
 *     setPriorTimestamp: (v: number | undefined) => void,
 *     playSound: (id: string) => void,
 *     getDistrictRecordingEnabled: () => boolean,
 *     translate: (text: string) => string,
 *     labelReplayEvent: (event: { type: string, zoneId?: string }) => string,
 *     setActiveRoom: (session: any) => void,
 *     onStateChange: () => void,
 *     onLatencyTick?: (session: any, now: number) => void,
 *     onTuningTick?: (session: any, now: number) => void,
 *     onMessage: (text: string) => void,
 *   },
 * }} options
 */
export function createOnlineSessionEngine({
  transport,
  clock = { now: () => performance.now(), setTimeout: (/** @type {() => void} */ fn, /** @type {number | undefined} */ delay) => globalThis.setTimeout(fn, delay) },
  host,
}) {
  /** @type {any} */
  let activeSession = null;
  let busy = false;
  let notice = '';
  /** @type {Map<string, any>} */
  const districtReplayArchive = new Map();

  const translate = (/** @type {string} */ text) => host.translate(text);

  /** @param {string} msg */
  function setNotice(msg) {
    notice = msg;
    host.onMessage(msg);
  }

  /** @param {any} session @param {any} body @param {boolean} [keepalive] */
  function command(session, body, keepalive = false) {
    return transport.request(session.url + '/command?id=' + session.id, body, session.token, keepalive);
  }

  /** @param {any} peer @param {ArrayBuffer} packet */
  function sendOnlineProbe(peer, packet) {
    if (peer.channel?.readyState !== 'open' || peer.channel.bufferedAmount > 4096) return false;
    try { peer.channel.send(packet); return true; }
    catch { return false; }
  }

  /** @param {any} peer @param {number} now */
  function probeOnlinePeer(peer, now) {
    if (peer.channel?.readyState !== 'open' || peer.pc.connectionState !== 'connected' || peer.channel.bufferedAmount > 4096) return;
    if (peer.probe && now - peer.probe.sentAt < ONLINE_PROBE_TIMEOUT) return;
    peer.probeSerial = ((peer.probeSerial ?? 0) + 1) >>> 0;
    const packet = new ArrayBuffer(ONLINE_PROBE_BYTES), view = new DataView(packet);
    view.setUint8(0, ONLINE_PING);
    view.setUint32(1, peer.probeSerial);
    if (sendOnlineProbe(peer, packet)) peer.probe = { serial: peer.probeSerial, sentAt: now };
  }

  /** @param {any} peer @param {unknown} packet */
  function receiveOnlineProbe(peer, packet) {
    if (!(packet instanceof ArrayBuffer) || packet.byteLength !== ONLINE_PROBE_BYTES) return false;
    const view = new DataView(packet), type = view.getUint8(0), serial = view.getUint32(1);
    if (type === ONLINE_PING) {
      view.setUint8(0, ONLINE_PONG);
      sendOnlineProbe(peer, packet);
    } else if (type === ONLINE_PONG && peer.probe?.serial === serial) {
      const at = clock.now(), ms = at - peer.probe.sentAt;
      peer.probe = null;
      if (ms <= ONLINE_PROBE_TIMEOUT) peer.latency = { ms, at };
    }
    return true;
  }

  function profilePayload() {
    const race = host.getRace();
    const profile = host.getDriverProfile();
    const tunings = host.getVehicleTunings();
    const { tyres, gears, brakes, frame, sprint } = race.bike;
    const activeVeh = activeSession ? onlineVehicleForSession(activeSession) : profile.vehicle;
    return {
      name: profile.name,
      paint: profile.paint,
      vehicle: activeSession?.roomVehicle ?? profile.vehicle,
      look: bicycleStyle(profile.look),
      skinId: knownSkinId(profile.skinId),
      skinVersion: Number(profile.skinVersion) || 1,
      skinSpec: profile.skinSpec ?? null,
      skinSpecHash: profile.skinSpecHash ?? skinSpecHash(profile.skinSpec),
      bike: { tyres, gears, brakes, frame, sprint },
      tuning: tunings[activeVeh] ?? tunings[profile.vehicle] ?? {},
      tunings,
    };
  }

  /** @param {any} session @param {string} id @param {any} data */
  async function sendOnlineSignal(session, id, data) {
    if (activeSession !== session) return;
    try { await command(session, { action: 'signal', to: id, data }); }
    catch {
      if (activeSession === session && session.peers.has(id)) setNotice('信令发送失败，可重新进房重试。');
    }
  }

  /** @param {any} session @param {any} peer @param {() => Promise<void>} action */
  function queuePeerSignal(session, peer, action) {
    peer.signals = peer.signals.then(() => {
      if (activeSession === session && peer.pc.signalingState !== 'closed') return action();
    }).catch(() => {
      if (activeSession === session && peer.pc.signalingState !== 'closed') {
        setNotice('与一名骑手连接异常。请重新进房或换网络。');
      }
    });
  }

  /** @param {any} session @param {string} id @param {any} peer @param {boolean} [restart] */
  async function offerOnlinePeer(session, id, peer, restart = false) {
    const { pc } = peer;
    const offer = await pc.createOffer({ iceRestart: restart });
    await pc.setLocalDescription(offer);
    await sendOnlineSignal(session, id, pc.localDescription.toJSON());
  }

  /** @param {any} session @param {string} id @param {any} peer @param {unknown} data */
  function receiveRiderContact(session, id, peer, data) {
    if (session !== activeSession) return;
    const round = contactRound(session);
    const race = host.getRace();
    if (!round || (race.phase !== 'race' && !(race.phase === 'free' && isOnlineChaseRoom(session)))) return;
    const now = clock.now();
    const impulse = readRiderContact(data, round, now + session.serverOffset);
    const pose = peer.samples.at(-1);
    if (!impulse || pose?.round !== round || now - pose.at > onlineContactRules.packetAgeMs) return;
    const [x, y, z] = race.rider.position, [px, py, pz] = pose.position;
    if (Math.abs(y - py) > onlineContactRules.maxHeightGap || Math.hypot(x - px, z - pz) > onlineContactRules.nearDistance) return;
    host.applyContactImpulse(race.rider, id, impulse[0], impulse[1], now);
  }

  /** @param {any} session @param {string} id @param {boolean} offer */
  function addOnlinePeer(session, id, offer) {
    const pc = transport.createPeerConnection(session.iceServers);
    /** @type {any} */
    const peer = { pc, channel: null, contactChannel: null, signals: Promise.resolve(), ice: [], samples: [] };
    session.peers.set(id, peer);

    /** @param {RTCDataChannel} channel */
    function useChannel(channel) {
      if (channel.label === riderContactChannel && session.state.players.some((/** @type {any} */ player) => player.id === id && player.vehicleContact)) {
        peer.contactChannel = channel;
        channel.onmessage = ({ data }) => receiveRiderContact(session, id, peer, data);
        return;
      }
      if (channel.label === districtReplayRules.channel && session.districtReplay) {
        peer.replayChannel = channel;
        channel.onopen = () => session.districtReplay.opened(id);
        channel.onmessage = ({ data }) => session.districtReplay.receive(id, data);
        return;
      }
      if (channel.label !== ONLINE_CHANNEL) {
        channel.close();
        setNotice('骑手版本不一致，请更新到支持协议 v9 的版本。');
        return;
      }
      peer.channel = channel;
      channel.binaryType = 'arraybuffer';
      channel.onopen = () => host.onStateChange();
      channel.onclose = () => host.onStateChange();
      channel.onmessage = ({ data }) => {
        if (!receiveOnlineProbe(peer, data) && activeSession === session) {
          receiveOnlinePose(session, peer, data, clock.now());
        }
      };
    }

    pc.ondatachannel = event => useChannel(event.channel);
    pc.onicecandidate = ({ candidate }) => {
      if (candidate) void sendOnlineSignal(session, id, { type: 'candidate', ice: candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      host.onStateChange();
      if (pc.connectionState === 'failed' && session.id < id && !peer.restarted) {
        peer.restarted = true;
        queuePeerSignal(session, peer, () => offerOnlinePeer(session, id, peer, true));
      }
    };
    if (offer) {
      useChannel(pc.createDataChannel(ONLINE_CHANNEL, { ordered: false, maxRetransmits: 0 }));
      if (session.state.players.some((/** @type {any} */ player) => player.id === id && player.vehicleContact)) useChannel(pc.createDataChannel(riderContactChannel));
      if (session.districtReplay) useChannel(pc.createDataChannel(districtReplayRules.channel));
      queuePeerSignal(session, peer, () => offerOnlinePeer(session, id, peer));
    }
    return peer;
  }

  /** @param {any} session @param {{ from: string, data: any }} payload */
  function handleSignal(session, { from, data }) {
    const peer = session.peers.get(from) ?? addOnlinePeer(session, from, false);
    queuePeerSignal(session, peer, async () => {
      const { pc } = peer;
      if (data.type === 'candidate') {
        if (pc.remoteDescription) {
          try { await pc.addIceCandidate(data.ice); }
          catch { if (peer.ice.length < 32) peer.ice.push(data.ice); }
        } else if (peer.ice.length < 32) peer.ice.push(data.ice);
        return;
      }
      await pc.setRemoteDescription({ type: data.type, sdp: data.sdp });
      for (const candidate of peer.ice.splice(0)) await pc.addIceCandidate(candidate).catch(() => {});
      if (data.type === 'offer') {
        await pc.setLocalDescription(await pc.createAnswer());
        await sendOnlineSignal(session, from, pc.localDescription.toJSON());
      }
    });
  }

  /** @param {any} session */
  async function probeClock(session) {
    let shortest = Infinity, best = null;
    for (let i = 0; i < 3; i++) {
      const before = clock.now();
      const { now } = await transport.request((session.origin ?? '') + '/online/time');
      const after = clock.now(), rtt = after - before;
      if (Number.isFinite(now) && rtt < shortest) {
        shortest = rtt;
        best = { before, after, serverNow: now };
      }
    }
    return best;
  }

  /** @param {any} session */
  async function syncClock(session) {
    const sample = await probeClock(session);
    if (!sample) throw new Error(translate('无法同步房间时钟'));
    session.serverOffset = sample.serverNow - (sample.before + sample.after) / 2;
    session.clockReady = true;
    host.onStateChange();
  }

  /** @param {any} session */
  function setupDistrictReplay(session) {
    session.districtReplay = createDistrictReplaySession({
      localId: session.id,
      enabled: () => host.getDistrictRecordingEnabled(),
      probeClock: () => probeClock(session),
      send: (peerId, packet) => {
        const channel = session.peers.get(peerId)?.replayChannel;
        if (channel?.readyState !== 'open') return false;
        try { channel.send(packet); return true; } catch { return false; }
      },
      publish: record => {
        if (!record) return;
        districtReplayArchive.set(record.matchId, record);
        if (districtReplayArchive.size > districtReplayRules.maxStoredMatches) {
          const oldest = districtReplayArchive.keys().next().value;
          if (oldest !== undefined) districtReplayArchive.delete(oldest);
        }
        host.onStateChange();
      },
      label: event => host.labelReplayEvent(event),
    });
  }

  /** @param {any} session */
  function setOnlineCourse(session) {
    if (session.routeLoad) return session.routeLoad;
    if (hasOnlineCourse(session)) return Promise.resolve();
    session.course = null;
    session.startedRound = null;
    session.routeLoad = loadOnlineCourse(session).finally(() => { session.routeLoad = null; });
    return session.routeLoad;
  }

  /** @param {any} session */
  async function loadOnlineCourse(session) {
    while (activeSession === session) {
      const route = session.state.route;
      const routeKey = onlineRouteKey(route);
      let event, district;
      try {
        if (route.mapHash && session.mapTransfer?.mapHash !== route.mapHash) {
          const pack = await transport.fetchMap(session.origin, session.state.code, route);
          if (activeSession !== session) return;
          if (routeKey !== onlineRouteKey(session.state.route)) continue;
          session.mapTransfer = { mapHash: route.mapHash, pack };
        }
        if (route.mapHash) transport.selectRoomMapPackage?.(session.mapTransfer.pack);
        checkOnlineMap(route);
        district = resolveOnlineDistrict(session.state);
        const race = host.getRace();
        event = route.campus === host.getActiveCampus() && (!route.mapHash || race.event.mapRevision === route.mapRevision)
          ? findOnlineCourse(route)
          : await new Promise((resolve, reject) => {
              host.setPendingCampus({ destination: route.campus, at: clock.now() + 30, online: { session, route, resolve, reject } });
            });
      } catch (error) {
        if (activeSession !== session) return;
        if (routeKey !== onlineRouteKey(session.state.route)) continue;
        throw error;
      }
      if (activeSession !== session) return;
      if (routeKey !== onlineRouteKey(session.state.route)) continue;
      session.course = event;
      session.bounds = mapDefinition(route.campus, route.mapRevision)?.display?.bounds ?? event.bounds ?? null;
      session.district = district;
      session.routeKey = routeKey;
      const race = host.getRace();
      race.online = true;
      race.practice = null;
      race.bike = session.roomBike;
      race.opponent = null;
      race.setVehicle(onlineVehicleForSession(session));
      host.setActiveWeather(session.state.weather ?? 'day');
      if (event.seed) host.setSeedCourse(event.campus, event);
      host.populateCoursePicker();
      host.selectCourse(event);
      host.onStateChange();
      return;
    }
  }

  /** @param {any} session @param {number} now */
  function sendPendingRetire(session, now) {
    const pending = session.pendingRetire;
    if (!pending || activeSession !== session || session.state.phase !== 'race') return;
    if (roundIdentity(session.state.round) !== pending.identity ||
        session.state.round?.results?.some((/** @type {any} */ item) => item.id === session.id)) {
      session.pendingRetire = null;
      return;
    }
    if (pending.acked || pending.inFlight || now < pending.nextAttemptAt) return;
    pending.inFlight = true;
    void command(session, { action: 'retire', ...pending.roundCommand }).then(() => {
      if (session.pendingRetire === pending) {
        pending.inFlight = false;
        pending.acked = true;
      }
    }, error => {
      if (session.pendingRetire === pending) {
        pending.inFlight = false;
        pending.nextAttemptAt = now + 1000;
        if (activeSession === session && roundIdentity(session.state.round) === pending.identity && session.state.phase === 'race') {
          setNotice(error instanceof Error ? error.message : String(error));
        }
      }
    });
  }

  /** @param {any} session @param {any} state */
  function receiveRoom(session, state) {
    if (activeSession !== session) return;
    const problem = roomSnapshotProblem(state);
    if (problem) {
      leave(true, session);
      setNotice(problem);
      return;
    }
    const previous = session.state;
    state = session.state = cacheOnlineSkins(session.remoteSkins, state);
    if (state.matchId !== previous.matchId) session.roundReplays.clear();
    if (session.pendingRetire) {
      const sameRace = state.phase === 'race' && roundIdentity(state.round) === session.pendingRetire.identity;
      const confirmed = sameRace && state.round?.results?.some((/** @type {any} */ item) => item.id === session.id);
      if (!sameRace || confirmed) session.pendingRetire = null;
    }
    session.districtReplay?.observe(state.format === 'chase' ? chaseReplayState(state) : state);
    const players = new Set(state.players.map((/** @type {any} */ player) => player.id));
    for (const [id, peer] of session.peers) {
      if (players.has(id)) continue;
      session.peers.delete(id);
      peer.pc.close();
    }
    for (const player of state.players) {
      if (player.id !== session.id && !session.peers.has(player.id)) addOnlinePeer(session, player.id, session.id < player.id);
    }
    host.setActiveWeather(state.weather ?? 'day');
    const race = host.getRace();
    if (state.phase !== 'race') {
      const targetVeh = onlineVehicleForSession(session);
      if (race.rider.vehicle !== targetVeh) race.setVehicle(targetVeh);
    }
    host.refreshBicycleModels();
    if (state.route && !hasOnlineCourse(session) && !session.routeLoad) {
      void setOnlineCourse(session).catch((/** @type {unknown} */ error) => {
        if (activeSession === session) setNotice(error instanceof Error ? error.message : String(error));
      });
    }
    if (state.phase === 'tuning' && previous.phase !== 'tuning') {
      setNotice('');
      if (session.course && !host.isSettingsOpen() && host.isOnlineDialogOpen() &&
          !state.players.find((/** @type {any} */ p) => p.id === session.id)?.ready) {
        host.closeOnlineDialog();
        host.openSettings('bike');
      }
    }
    if (state.phase === 'race' && (previous.phase !== 'race' || roundIdentity(previous.round) !== roundIdentity(state.round))) {
      setNotice('');
      if (host.isSettingsOpen()) host.closeSettings();
      host.closeOnlineDialog();
    }
    if ((state.phase === 'between' || state.phase === 'done') && previous.phase !== state.phase) {
      if (race.phase === 'race' || race.phase === 'count' || (race.phase === 'free' && race.rideEnvironment)) race.abandon();
      if (host.isSettingsOpen()) host.closeSettings();
      host.showOnlineDialog();
      if (state.phase === 'between' && previous.phase === 'race' && state.format === 'random' && session.id === state.host) {
        const campus = state.route?.campus ?? host.getActiveCampus();
        let nextCourse;
        if (!mapDefinition(campus)?.online.includes('seed')) {
          const list = coursesByCampus[campus];
          nextCourse = list[Math.floor(Math.random() * list.length)];
        } else {
          const randCode = readSeedCode(Math.random().toString(36).slice(2, 7).toUpperCase(), campus);
          nextCourse = makeSeedCourse(randCode, campus);
          host.setSeedCourse(campus, nextCourse);
        }
        void command(session, { action: 'config', route: onlineRoutePayload(nextCourse) })
          .catch(error => setNotice(error instanceof Error ? error.message : String(error)));
      }
    }
    host.onStateChange();
  }

  /** @param {any} session */
  function subscribeSession(session) {
    session.events = transport.subscribe(session.url + '/events?id=' + session.id + '&token=' + session.token, {
      onOpen() {
        if (activeSession !== session) return;
        setNotice('');
        if (session.pendingRetire && session.state.phase === 'race' &&
            roundIdentity(session.state.round) === session.pendingRetire.identity &&
            !session.state.round?.results?.some((/** @type {any} */ item) => item.id === session.id)) {
          session.pendingRetire.acked = false;
          session.pendingRetire.nextAttemptAt = 0;
          sendPendingRetire(session, clock.now());
        }
        host.onStateChange();
      },
      onError() {
        if (activeSession !== session) return;
        session.districtReplay?.interrupt();
        if (session.events?.readyState === 2) {
          leave(false, session);
          host.showOnlineDialog();
          setNotice('房间连接已关闭，请重新进房。');
        } else {
          setNotice('正在重新连接房间服务…');
        }
      },
      onRoom(data) {
        receiveRoom(session, JSON.parse(data));
      },
      onSignal(data) {
        if (activeSession === session) handleSignal(session, JSON.parse(data));
      },
    });
  }

  /**
   * @param {{
   *   code?: string,
   *   origin: string,
   *   ownedHost?: boolean,
   *   initialAddresses?: any[],
   *   hostLease?: any,
   *   format: string,
   *   rulesSettings?: Record<string, unknown>,
   *   selectedCourse?: any,
   *   selectedDistrictScene?: any,
   *   selectedDistrictRef?: any,
   * }} params
   */
  async function join({
    code,
    origin,
    ownedHost = false,
    initialAddresses = [],
    hostLease = null,
    format,
    rulesSettings = {},
    selectedCourse = null,
    selectedDistrictScene = null,
    selectedDistrictRef = null,
  }) {
    if (busy || activeSession) return;
    busy = true;
    setNotice(!code && ownedHost ? '正在开启房间…' : '正在连接房间…');
    host.onStateChange();
    let session;
    try {
      const race = host.getRace();
      const event = !code && selectedCourse ? selectedCourse : race.event;
      const district = format === districtChaseRules.format;
      const entry = {
        ...profilePayload(),
        protocol: tuning190.protocol,
        roundIdentity: true,
        raceProgress: true,
        districtChase: true,
        vehicleContact: true,
      };
      let routeEvent = selectedCourse || onlineCourseChoices(event.campus).some(item => item.id === event.id)
        ? event : coursesByCampus[event.campus][0];
      if (!code && district && selectedDistrictScene) {
        routeEvent = coursesByCampus[selectedDistrictScene.mapId].find((/** @type {any} */ course) => course.id === selectedDistrictScene.courseId);
      } else if (!code && format === 'random') {
        if (!mapDefinition(event.campus)?.online.includes('seed')) {
          const list = coursesByCampus[event.campus];
          routeEvent = list[Math.floor(Math.random() * list.length)];
        } else {
          const randCode = readSeedCode(Math.random().toString(36).slice(2, 7).toUpperCase(), event.campus);
          routeEvent = makeSeedCourse(randCode, event.campus);
          host.setSeedCourse(event.campus, routeEvent);
        }
      }
      let mapTransfer;
      let routeFields;
      if (code) {
        const preview = await transport.request(origin + '/online/room-route?' + new URLSearchParams({ code }))
          .catch(error => { if (error?.status !== 404) throw error; return null; });
        if (preview?.route?.mapHash) {
          const pack = await transport.fetchMap(origin, code, preview.route);
          mapTransfer = { mapHash: preview.route.mapHash, pack };
        }
      } else {
        routeFields = await transport.getHostedMapFields(onlineRoutePayload(routeEvent));
      }
      const details = code ? { code, mapHash: mapTransfer?.mapHash } : {
        format,
        ...rulesSettings,
        ...(district && { districtScene: selectedDistrictRef, ...districtChaseRules.roomSettings }),
        ...routeFields,
      };
      const { id, token, room, iceServers } = await transport.request(origin + ONLINE_API, { ...entry, ...details });
      const snapshotProblem = roomSnapshotProblem(room);
      if (snapshotProblem) throw new Error(translate(snapshotProblem));
      const returnCampus = host.getActiveCampus();
      const rideSessionId = host.enterOnlineRoom();
      const remoteSkins = new Map();
      const state = cacheOnlineSkins(remoteSkins, room);
      activeSession = session = {
        id, token, origin, ownedHost, hostLease, state, iceServers,
        url: origin + ONLINE_API + '/' + room.code,
        peers: new Map(),
        remoteSkins,
        hostAddresses: initialAddresses,
        rideSessionId,
        returnCampus,
        roomBike: race.bike,
        roomVehicle: race.vehicle,
        mapTransfer,
        roundReplays: new Map(),
      };
      host.setActiveRoom(session);
      if (chaseReplayFormat(room.format)) setupDistrictReplay(session);
      subscribeSession(session);
      if (!ownedHost) void loadHostInfo(session);
      await Promise.all([setOnlineCourse(session), syncClock(session)]);
      setNotice('');
    } catch (error) {
      if (session && activeSession === session) leave(true, session);
      else if (hostLease !== null) void transport.releaseHostLease?.(hostLease, false);
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      busy = false;
      host.onStateChange();
    }
  }

  /** @param {any} session */
  async function loadHostInfo(session) {
    if (!session.origin && !host.getActiveCampus()) return;
    try {
      const info = await transport.request((session.origin ?? '') + '/online/host-info');
      if (activeSession === session && Array.isArray(info?.addresses)) {
        session.hostAddresses = info.addresses;
        host.onStateChange();
      }
    } catch {}
  }

  /** @param {boolean} [notify] @param {any} [session] */
  function leave(notify = true, session = activeSession) {
    if (!session || activeSession !== session) return;
    session.districtReplay?.leave();
    activeSession = null;
    host.setActiveRoom(null);
    const cleanup = notify ? command(session, { action: 'leave' }, true).catch(() => {}) : Promise.resolve();
    if (session.hostLease !== null) void cleanup.finally(() => transport.releaseHostLease?.(session.hostLease, true));
    session.events?.close();
    session.remoteSkins.clear();
    for (const peer of session.peers.values()) peer.pc.close();
    const travel = host.getPendingCampus()?.online;
    if (travel?.session === session) {
      travel.reject(new Error('已退出房间。'));
      host.setPendingCampus(null);
    }
    host.exitOnlineRoom(session.rideSessionId);
    const activeCampus = host.getActiveCampus();
    const shouldReturn = transport.needsReturnToLocalMap?.(activeCampus) ?? false;
    transport.releaseRoomMapPackages?.({ preserveCampus: shouldReturn ? activeCampus : null });
    if (shouldReturn) host.returnToLocalMap(session.returnCampus);
    setNotice(session.ownedHost ? '已关闭房间。' : '已退出房间。');
    host.onStateChange();
  }

  /** @param {any} body */
  async function lobbyCommand(body) {
    if (!activeSession || busy) return;
    const session = activeSession;
    const checksRoute = (body.action === 'ready' && body.ready) || body.action === 'start' || body.action === 'skipTuning';
    if (checksRoute && !hasOnlineCourse(session)) return;
    const route = session.state.route;
    busy = true;
    setNotice('');
    host.onStateChange();
    try {
      if (body.ready) await syncClock(session);
      if (checksRoute) {
        if (activeSession !== session || !hasOnlineCourse(session) || onlineRouteKey(route) !== session.routeKey) return;
        body = { ...body, routeCode: route.code, routeLayout: route.layout, mapRevision: route.mapRevision, mapHash: route.mapHash };
      } else if (body.action === 'config' && body.route) {
        const routeFields = await transport.getHostedMapFields(body.route);
        if (activeSession !== session) return;
        body = { ...body, ...routeFields };
      }
      await command(session, body);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      busy = false;
      host.onStateChange();
    }
  }

  /** @param {Record<string, unknown>} changes */
  async function hostUpdateConfig(changes) {
    const session = activeSession;
    if (!session || session.id !== session.state.host || session.state.phase === 'race') return;
    await lobbyCommand({ action: 'config', ...changes });
  }

  /** @param {string} campus @param {string | null} courseId @param {boolean} [randomSeed] */
  async function hostSelectCourse(campus, courseId, randomSeed = false) {
    const session = activeSession;
    if (!session || session.id !== session.state.host || session.state.phase === 'race' || session.state.format === districtChaseRules.format) return;
    let event;
    if (randomSeed) {
      if (!mapDefinition(campus)?.online.includes('seed')) return;
      const code = readSeedCode(Math.random().toString(36).slice(2, 7).toUpperCase(), campus);
      event = makeSeedCourse(code, campus);
      host.setSeedCourse(campus, event);
    } else {
      event = onlineCourseChoices(campus).find(c => c.id === courseId) ?? coursesByCampus[campus][0];
    }
    await hostUpdateConfig({ route: onlineRoutePayload(event) });
  }

  function syncProfile() {
    const session = activeSession;
    if (!session || session.state.phase === 'race') return;
    const race = host.getRace();
    session.roomBike = race.bike;
    if (session.state.vehicleRule === 'any') session.roomVehicle = race.vehicle;
    const targetVehicle = onlineVehicleForSession(session);
    if (race.rider.vehicle !== targetVehicle) race.setVehicle(targetVehicle);
    void command(session, { action: 'profile', ...profilePayload() }).catch(() => {});
    host.onStateChange();
  }

  /** @param {any} session @param {number} now */
  function sendPose(session, now) {
    if (session.nextPose > now) return;
    session.nextPose = now + ONLINE_POSE_INTERVAL;
    const race = host.getRace();
    const rider = race.rider;
    if (race.lastRejoin !== session.lastRejoin) {
      session.lastRejoin = race.lastRejoin;
      session.epoch++;
    }
    const packet = encodeOnlinePose(rider, race.progressEstimate, session.state.round, ++session.sequence, session.epoch);
    /** @type {ArrayBuffer | undefined} */
    let legacyPacket;
    for (const [id, peer] of session.peers) {
      const channel = peer.channel;
      if (channel?.readyState !== 'open' || channel.bufferedAmount >= 4096) continue;
      const supportsProgress = session.state.players.find((/** @type {any} */ player) => player.id === id)?.raceProgress;
      channel.send(supportsProgress ? packet : (legacyPacket ??= packet.slice(0, ONLINE_POSE_BYTES)));
    }
  }

  /** @param {any} session @param {any} snap @param {Record<string, unknown>} roundCommand @param {number} now */
  function reachDistrictZone(session, snap, roundCommand, now) {
    if (!session.district || !snap?.active || snap.phase !== 'race' || snap.role !== 'runner' || snap.remainingMs <= 0) return;
    const kind = session.state.round.chase.trigger ? 'exit' : 'trigger';
    if (session.districtZone?.kind !== kind) session.districtZone = null;
    if (!session.districtZone) {
      const [x, , z] = host.getRace().rider.position;
      const zone = districtChaseZoneAt(session.district.scene, x, z, kind);
      if (!zone) return;
      session.districtZone = { kind, sample: { zoneId: zone.id, x, z }, retryAt: now, sending: false };
    }
    const pending = session.districtZone;
    if (pending.sending || now < pending.retryAt) return;
    pending.sending = true;
    void command(session, { action: 'district-zone', ...roundCommand, ...pending.sample })
      .then(() => { pending.retryAt = Infinity; }, () => { pending.retryAt = clock.now() + 500; })
      .finally(() => { pending.sending = false; });
  }

  /** @param {number} now */
  function tick(now) {
    const session = activeSession;
    if (session && now >= (session.nextProbeAt ?? 0)) {
      session.nextProbeAt = now + ONLINE_PROBE_INTERVAL;
      for (const peer of session.peers.values()) probeOnlinePeer(peer, now);
      host.onLatencyTick?.(session, now);
    }
    if (session?.state.phase === 'tuning') host.onTuningTick?.(session, now);
    const race = host.getRace();
    if (!session || !hasOnlineCourse(session) || !session.clockReady || session.state.phase !== 'race' ||
        race.event !== session.course) return;
    const { round } = session.state;
    const identity = roundIdentity(round);
    const roundCommand = sharedRules.roundCommandFields(round);
    const countdownAt = round.goAt - session.serverOffset - COUNTDOWN_TICKS * STEP_MS;
    if (now < countdownAt) return;
    if (session.startedRound !== identity) {
      if (host.isSettingsOpen()) host.closeSettings();
      host.closeOnlineDialog();
      session.startedRound = identity;
      session.sequence = session.epoch = 0;
      session.lastRejoin = -Infinity;
      session.nextPose = 0;
      session.reported = false;
      session.retired = false;
      session.pendingRetire = null;
      session.tagSent = new Set();
      session.chaseLock = null;
      session.districtZone = null;
      session.chasePingCache = { lastAt: -Infinity, byId: new Map() };
      if (isOnlineChaseRoom(session)) host.beginOnlineChaseRound(session.district, onlineRoundBuild(session, race.bike));
      else host.beginTrial({ online: true });
      if (race.rider) race.rider.usedStockForRound = round.builds?.[session.id]?.usedStock === true;
      host.setPriorTimestamp(countdownAt);
    }
    if (session.retired) {
      if (session.pendingRetire?.identity === identity) sendPendingRetire(session, now);
      return;
    }
    session.districtReplay?.sample(now, session.serverOffset, race.rider?.position);
    if (now - (host.getPriorTimestamp() ?? now) > 3500 && (race.phase === 'count' || race.phase === 'race' || isOnlineChaseRoom(session))) {
      session.retired = true;
      race.abandon();
      session.pendingRetire = { identity, roundCommand, inFlight: false, acked: false, nextAttemptAt: now };
      host.showOnlineDialog();
      setNotice('页面暂停太久，本轮计为未完赛。');
      sendPendingRetire(session, now);
      return;
    }
    if (race.phase === 'count' || race.phase === 'race' || isOnlineChaseRoom(session)) sendPose(session, now);
    if (isOnlineChaseRoom(session)) {
      const view = getOnlineChaseView(session, race.rider, race.worldQuery, now);
      const snap = view?.snap;
      if (view?.district) reachDistrictZone(session, snap, roundCommand, now);
      const cand = snap?.active && snap.role === 'hunter' && snap.phase === 'race' && !snap.hunterLocked && snap.remainingMs > 0
        ? view?.catchCandidate : null;
      session.chaseLock = advanceOnlineChaseLock(session.chaseLock, cand ?? null, now);
      if (cand && session.chaseLock?.ready) {
        if (!session.tagSent?.has(cand.id)) {
          session.tagSent ??= new Set();
          session.tagSent.add(cand.id);
          if (!view?.district) host.playSound('finish');
          void command(session, {
            action: 'tag', ...roundCommand, targetId: cand.id, ms: Math.max(1, Math.round(snap?.active ? snap.elapsedMs : 0)),
          }).then(() => { if (view?.district && activeSession === session) host.playSound('finish'); })
            .catch(() => { if (roundIdentity(session.state.round) === identity) session.tagSent?.delete(cand.id); });
        }
      }
      return;
    }
    if (race.phase === 'done' && !session.reported) {
      session.reported = true;
      const ms = Math.round(race.elapsed);
      const replay = race.lastRun?.replayRecord;
      if (replay) session.roundReplays.set(round.id, replay);
      void command(session, { action: 'finish', ...roundCommand, ms }).catch(error => {
        if (activeSession !== session || session.state.phase !== 'race' || roundIdentity(session.state.round) !== identity) return;
        setNotice(error instanceof Error ? error.message : String(error));
        const retryFinish = () => { if (roundIdentity(session.state.round) === identity) session.reported = false; };
        if (clock.setTimeout) clock.setTimeout(retryFinish, 2500);
        else globalThis.setTimeout(retryFinish, 2500);
      });
    }
  }

  /** @param {string} id @param {number} x @param {number} z @param {number} now */
  function sendRiderContact(id, x, z, now) {
    const session = activeSession, round = contactRound(session);
    if (!round) return;
    const channel = session.peers.get(id)?.contactChannel;
    if (channel?.readyState !== 'open' || channel.bufferedAmount > 4096) return;
    try { channel.send(JSON.stringify([round, now + session.serverOffset, x, z])); } catch {}
  }

  async function triggerChaseCloak() {
    const session = activeSession;
    if (!session || session.state.format !== 'chase' || session.state.phase !== 'race') return false;
    const snap = getOnlineChaseSnapshot(session, clock.now());
    const round = session.state.round;
    if (!round || !snap?.active || snap.phase !== 'race' || snap.role !== 'runner' || snap.isCaught || snap.cloakCooldownMs > 0) {
      return false;
    }
    try {
      await command(session, { action: 'chase-cloak', ...sharedRules.roundCommandFields(round) });
      return true;
    } catch {
      return false;
    }
  }

  /** @param {any} session */
  function attachRoom(session) {
    activeSession = session;
    host.setActiveRoom(session);
  }

  return {
    getRoom: () => activeSession,
    getBusy: () => busy,
    setBusy: (/** @type {boolean} */ value) => { busy = value; },
    getNotice: () => notice,
    setNotice,
    attachRoom,
    join,
    leave,
    command,
    lobbyCommand,
    hostUpdateConfig,
    hostSelectCourse,
    syncProfile,
    receiveRoom,
    tick,
    sendRiderContact,
    triggerChaseCloak,
    profilePayload,
    setOnlineCourse,
    syncClock,
    getDistrictReplayRecord: (/** @type {string} */ matchId) => structuredClone(districtReplayArchive.get(matchId) ?? null),
    listDistrictReplays: () => [...districtReplayArchive.values()],
    hasDistrictReplay: (/** @type {string} */ matchId) => districtReplayArchive.has(matchId),
    interruptReplay: () => { activeSession?.districtReplay?.interrupt(); },
  };
}
