import { COUNTDOWN_TICKS, STEP_MS } from '../core/clock.js';
import { add, clamp, mix } from '../core/math.js';
import { desktopInstallId } from '../core/browser-storage.js';
import { getActiveCampus, getPreferences, getStorage, worldState } from '../core/state.js';
import { districtChaseRules, districtChaseZoneAt, districtRules, districtScene, districtScenes, districtSceneReference, UCL_DISTRICT_SCENE } from '../data/modes.js';
import { districtReplayRules } from '../data/district-replay.js';
import { defaultRiderSkin } from '../data/rider-skins.js';
import { chaseReplayState } from './chase-replay-state.js';
import { createDistrictReplaySession } from './district-replay-session.js';
import { readSeedCode } from '../race/seed-code.js';
import { mapAuthoringLimits } from '../data/map-authoring.js';
import { mapDefinition, mapDefinitions } from '../data/maps.js';
import { releaseRoomMapPackages, roomMapNeedsRestore, selectRoomMapPackage } from '../world/map-packages.js';
import { hostedMapFields, readMapTransferBody, verifyTransferredMap } from './map-package-transfer.js';
import { knownWeather, setActiveWeather, weatherChoices } from '../render/atmosphere.js';
import { workshopBudget } from '../ride/budget.js';
import { tuning190 } from '../ride/tuning-rules.js';
import {
  bicycleStyle, brakeChoices, buildBike, buildVehicleTuning, frameChoices, gearChoices, knownPaint, knownVehicle, sprintChoices,
  tyreChoices, vehicleChoices, vehicleTuningChoices,
} from '../ride/vehicles.js';
import { knownSkinId, normalizeSkinSpec, skinSpecHash } from '../ride/rider-skin.js';
import { WIND_LABELS, knownWindMode } from '../world/environment.js';
import { pointDistance } from '../world/geometry.js';
import { coursesByCampus } from '../world/scene-builder.js';
import { availableCourses, makeNetworkCourse, makeSeedCourse, networkForCampus } from '../world/seed-courses.js';
import { resolveRouteRef, routeRefForCourse } from '../world/route-resolver.js';
import { createWorldQuery } from '../world/query.js';
import { getCampusProvider } from '../world/registry.js';
import { knownTraffic } from '../world/traffic.js';
import { flushLocalSave, hydrateLocalSave } from '../ui/save-sync.js';
import { courseTitle, message, translate } from '../ui/language.js';
import { onlineNoticeLabel } from '../ui/presentation-text.js';
import { nearestCourierLandmark } from '../race/courier.js';
import {
  advanceOnlineChaseLock, evaluateOnlineChasePeers, isOnlineChaseRoom, onlineChaseNextHunterId, onlineChaseSnapshot,
} from '../race/online-chase.js';
import { createDesktopHostLeases } from './desktop-host.js';

let app = {
  setText: (el, text) => { if (el && el.textContent !== text) el.textContent = text; },
  clearInput: () => {},
  focusStage: () => {},
  openSettings: () => {},
  closeSettings: () => {},
  isSettingsOpen: () => false,
  getPriorTimestamp: () => undefined,
  setPriorTimestamp: () => {},
  isReady: () => false,
  populateCoursePicker: () => {},
  selectCourse: () => {},
  beginTrial: () => {},
  beginOnlineChaseRound: () => {},
  enterOnlineRoom: () => {},
  exitOnlineRoom: () => {},
  rebuildCourseHud: () => {},
  updateHud: () => {},
  highlightBudgetParts: () => {},
  timeLabel: (ms) => String(ms),
};

export function bindOnlineApp(callbacks) {
  app = { ...app, ...callbacks };
}

const ONLINE_POSE_BYTES = 32;
const ONLINE_PROGRESS_POSE_BYTES = ONLINE_POSE_BYTES + 4;
const ONLINE_POSE_INTERVAL = 1000/15;
const ONLINE_INTERPOLATION = 125;
const ONLINE_PROBE_INTERVAL = 1000;
const ONLINE_PROBE_TIMEOUT = 2500;
const ONLINE_PROBE_BYTES = 5;
const ONLINE_PING = 1;
const ONLINE_PONG = 2;
const ONLINE_CHANNEL = 'ride-v'+tuning190.protocol;

function probeOnlinePeer(peer,now) {
  if (peer.channel?.readyState!=='open'||peer.pc.connectionState!=='connected'||peer.channel.bufferedAmount>4096) return;
  if (peer.probe && now-peer.probe.sentAt<ONLINE_PROBE_TIMEOUT) return;
  peer.probeSerial = ((peer.probeSerial??0)+1)>>>0;
  const packet = new ArrayBuffer(ONLINE_PROBE_BYTES), view = new DataView(packet);
  view.setUint8(0,ONLINE_PING);
  view.setUint32(1,peer.probeSerial);
  if (sendOnlineProbe(peer,packet)) peer.probe = {serial:peer.probeSerial,sentAt:now};
}

function sendOnlineProbe(peer,packet) {
  if (peer.channel?.readyState!=='open'||peer.channel.bufferedAmount>4096) return false;
  try { peer.channel.send(packet);return true; }
  catch { return false; }
}

function receiveOnlineProbe(peer,packet) {
  if (!(packet instanceof ArrayBuffer)||packet.byteLength!==ONLINE_PROBE_BYTES) return false;
  const view = new DataView(packet), type = view.getUint8(0), serial = view.getUint32(1);
  if (type===ONLINE_PING) {
    view.setUint8(0,ONLINE_PONG);
    sendOnlineProbe(peer,packet);
  } else if (type===ONLINE_PONG&&peer.probe?.serial===serial) {
    const at = performance.now(), ms = at-peer.probe.sentAt;
    peer.probe = null;
    if (ms<=ONLINE_PROBE_TIMEOUT) peer.latency = {ms,at};
  }
  return true;
}

function onlinePeerLatency(peer,now) {
  if (peer?.pc.connectionState!=='connected'||peer.channel?.readyState!=='open'||!peer.latency||
      now-peer.latency.at>ONLINE_PROBE_TIMEOUT+ONLINE_PROBE_INTERVAL) return null;
  return Math.round(peer.latency.ms);
}

function addOnlinePeer(session,id,offer) {
  const pc = new RTCPeerConnection({iceServers:session.iceServers});
  const peer = {pc,channel:null,signals:Promise.resolve(),ice:[],samples:[]};
  session.peers.set(id,peer);

  function useChannel(channel) {
    if (channel.label===districtReplayRules.channel && session.districtReplay) {
      peer.replayChannel=channel;
      channel.onopen=()=>session.districtReplay.opened(id);
      channel.onmessage=({data})=>session.districtReplay.receive(id,data);
      return;
    }
    if(channel.label!==ONLINE_CHANNEL) {
      channel.close();
      showOnlineMessage('骑手版本不一致，请更新到支持协议 v4 的版本。');
      return;
    }
    peer.channel = channel;
    channel.binaryType = 'arraybuffer';
    channel.onopen = renderOnline;
    channel.onclose = renderOnline;
    channel.onmessage = ({data})=>{
      if (!receiveOnlineProbe(peer,data)) receiveOnlinePose(session,peer,data);
    };
  }

  pc.ondatachannel = event=>useChannel(event.channel);
  pc.onicecandidate = ({candidate})=>{
    if (candidate) void sendOnlineSignal(session,id,{type:'candidate',ice:candidate.toJSON()});
  };
  pc.onconnectionstatechange = ()=>{
    renderOnline();
    if (pc.connectionState==='failed' && session.id<id && !peer.restarted) {
      peer.restarted = true;
      queuePeerSignal(session,peer,()=>offerOnlinePeer(session,id,peer,true));
    }
  };
  if (offer) {
    useChannel(pc.createDataChannel(ONLINE_CHANNEL,{ordered:false,maxRetransmits:0}));
    if (session.districtReplay) useChannel(pc.createDataChannel(districtReplayRules.channel));
    queuePeerSignal(session,peer,()=>offerOnlinePeer(session,id,peer));
  }
  return peer;
}

function queuePeerSignal(session,peer,action) {
  peer.signals = peer.signals.then(()=>{
    if (onlineRoom===session && peer.pc.signalingState!=='closed') return action();
  }).catch(()=>{
    if (onlineRoom===session && peer.pc.signalingState!=='closed') {
      showOnlineMessage('与一位骑手的连接遇到问题。可重新进房，或切换网络后重试。');
    }
  });
}

async function offerOnlinePeer(session,id,peer,restart=false) {
  const {pc} = peer;
  const offer = await pc.createOffer({iceRestart:restart});
  await pc.setLocalDescription(offer);
  await sendOnlineSignal(session,id,pc.localDescription.toJSON());
}

async function sendOnlineSignal(session,id,data) {
  if (onlineRoom!==session) return;
  try { await onlineCommand(session,{action:'signal',to:id,data}); }
  catch {
    if (onlineRoom===session && session.peers.has(id)) showOnlineMessage('信令发送失败，可重新进房重试。');
  }
}

function handleOnlineSignal(session,{from,data}) {
  const peer = session.peers.get(from)??addOnlinePeer(session,from,false);
  queuePeerSignal(session,peer,async()=>{
    const {pc} = peer;
    if (data.type==='candidate') {
      if (pc.remoteDescription) {
        try { await pc.addIceCandidate(data.ice); }
        catch { if (peer.ice.length<32) peer.ice.push(data.ice); }
      } else if (peer.ice.length<32) peer.ice.push(data.ice);
      return;
    }
    await pc.setRemoteDescription({type:data.type,sdp:data.sdp});
    for (const candidate of peer.ice.splice(0)) await pc.addIceCandidate(candidate).catch(()=>{});
    if (data.type==='offer') {
      await pc.setLocalDescription(await pc.createAnswer());
      await sendOnlineSignal(session,from,pc.localDescription.toJSON());
    }
  });
}

const roundIdentity = round => round?.id ?? (round ? `${round.number}:${round.goAt}` : null);

function sendOnlinePose(session,now) {
  if (session.nextPose>now) return;
  session.nextPose = now+ONLINE_POSE_INTERVAL;
  const rider = worldState.race.rider;
  if (worldState.race.lastRejoin!==session.lastRejoin) {
    session.lastRejoin = worldState.race.lastRejoin;
    session.epoch++;
  }
  const { round } = session.state;
  const packet = new ArrayBuffer(ONLINE_PROGRESS_POSE_BYTES);
  const view = new DataView(packet);
  view.setUint16(0, round.poseNumber ?? round.number);
  view.setUint16(2,++session.sequence);
  view.setUint16(4,session.epoch);
  view.setInt16(6,Math.round(clamp(rider.steering,-1,1)*32767));
  const pose = [...rider.position,rider.heading,rider.speed,rider.travel];
  for (const [index,value] of pose.entries()) view.setFloat32(8+index*4,value);
  view.setFloat32(ONLINE_POSE_BYTES,worldState.race.progressEstimate);
  let legacyPacket;
  for (const [id,peer] of session.peers) {
    const channel = peer.channel;
    if (channel?.readyState!=='open' || channel.bufferedAmount>=4096) continue;
    const supportsProgress = session.state.players.find(player=>player.id===id)?.raceProgress;
    channel.send(supportsProgress ? packet : (legacyPacket ??= packet.slice(0,ONLINE_POSE_BYTES)));
  }
}

const POSE_BOUNDS_MARGIN = 48;
const MAX_POSE_HEIGHT = mapAuthoringLimits.terrainHeight + 50;

function receiveOnlinePose(session,peer,packet) {
  if (onlineRoom!==session || session.state.phase!=='race' || !(packet instanceof ArrayBuffer) ||
      (packet.byteLength!==ONLINE_POSE_BYTES && packet.byteLength!==ONLINE_PROGRESS_POSE_BYTES)) return;
  const view = new DataView(packet);
  const poseNumber = view.getUint16(0), sequence = view.getUint16(2), epoch = view.getUint16(4);
  const active = session.state.round;
  const round = roundIdentity(active);
  if (poseNumber!==(active.poseNumber ?? active.number)) return;
  const last = peer.samples.at(-1);
  if (last?.round===round && sequence<=last.sequence) return;
  const pose = Array.from({length:6},(_,index)=>view.getFloat32(8+index*4));
  const route = session.state?.route;
  const bounds = (route?.campus ? mapDefinition(route.campus, route.mapRevision)?.display?.bounds : null) ??
    session.bounds ?? session.course?.bounds ?? null;
  const [x,y,z,heading,speed,travel] = pose;
  const inHorizontalBounds = bounds
    ? x >= bounds.minX - POSE_BOUNDS_MARGIN && x <= bounds.maxX + POSE_BOUNDS_MARGIN &&
      z >= bounds.minZ - POSE_BOUNDS_MARGIN && z <= bounds.maxZ + POSE_BOUNDS_MARGIN
    : Math.abs(x) <= mapAuthoringLimits.mapCoordinate + POSE_BOUNDS_MARGIN &&
      Math.abs(z) <= mapAuthoringLimits.mapCoordinate + POSE_BOUNDS_MARGIN;
  if (pose.some(value=>!Number.isFinite(value)) || !inHorizontalBounds || Math.abs(y) > MAX_POSE_HEIGHT ||
      Math.abs(heading)>Math.PI+.01 || Math.abs(speed)>30 || Math.abs(travel)>50_000) return;
  if (last?.round!==round || last.epoch!==epoch) peer.samples.length = 0;
  const distance = packet.byteLength===ONLINE_PROGRESS_POSE_BYTES ? view.getFloat32(ONLINE_POSE_BYTES) : NaN;
  const length = session.course?.length;
  const progress = distance>=0 && distance<=Math.fround(length) ? Math.min(distance,length) : null;
  peer.samples.push({round,sequence,epoch,at:performance.now(),position:[x,y,z],heading,speed,travel,progress,steering:view.getInt16(6)/32767});
  if (peer.samples.length>12) peer.samples.shift();
  return true;
}

const defaultSkinHash = skinSpecHash(defaultRiderSkin);

export function onlinePlayerSkin(remoteSkins, player) {
  const spec = remoteSkins.get(player?.skinSpecHash);
  return spec && spec.id===player.skinId ? spec : null;
}

function cacheOnlineSkins(remoteSkins, state) {
  const players = state.players.map(({skinSpec,...player})=>{
    if (skinSpec == null) return player;
    const spec = normalizeSkinSpec(skinSpec);
    if (spec?.class!=='model' || spec.id==='default' || spec.id!==player.skinId ||
        skinSpecHash(spec)!==player.skinSpecHash) return {...player,skinSpecHash:null};
    remoteSkins.set(player.skinSpecHash,spec);
    return player;
  });
  const referenced = new Set(players.filter(player=>onlinePlayerSkin(remoteSkins,player)).map(player=>player.skinSpecHash));
  for (const hash of remoteSkins.keys()) if (!referenced.has(hash)) remoteSkins.delete(hash);
  return {...state,players};
}

function onlineRiderPoses(now) {
  const session = onlineRoom;
  if (!session?.startedRound || session.state.phase!=='race' || session.startedRound!==roundIdentity(session.state.round)) return [];
  const target = now-ONLINE_INTERPOLATION;
  const riders = [];
  for (const [id,peer] of session.peers) {
    const {samples} = peer, last = samples.at(-1);
    if (last?.round!==session.startedRound || now-last.at>2000) continue;
    let pose = samples[0];
    if (target>=last.at) {
      const dt = Math.min(.16,(target-last.at)/1000);
      pose = {...last,position:add(last.position,[Math.cos(last.heading)*last.speed*dt,0,Math.sin(last.heading)*last.speed*dt]),
        travel:last.travel+last.speed*dt};
    } else if (target>pose.at) {
      const next = samples.findIndex(sample=>sample.at>=target);
      const a = samples[next-1], b = samples[next];
      const fraction = (target-a.at)/(b.at-a.at);
      const turn = Math.atan2(Math.sin(b.heading-a.heading),Math.cos(b.heading-a.heading));
      pose = {position:a.position.map((value,i)=>mix(value,b.position[i],fraction)),heading:a.heading+turn*fraction,
        speed:mix(a.speed,b.speed,fraction),travel:mix(a.travel,b.travel,fraction),steering:mix(a.steering,b.steering,fraction),
        progress:Number.isFinite(a.progress) && Number.isFinite(b.progress) ? mix(a.progress,b.progress,fraction) : a.progress};
    }
    const info = session.state.players.find(player=>player.id===id);
    const rule = session.state.vehicleRule ?? 'bike';
    const vehicle = rule==='any' ? knownVehicle(info?.vehicle) : knownVehicle(rule);
    const spec = onlinePlayerSkin(session.remoteSkins,info);
    const skin = spec ?? defaultRiderSkin;
    riders.push({id,name:info?.name??'',paint:knownPaint(info?.paint),vehicle,
      skinId:skin.id, skinVersion:skin.schemaVersion, skinSpec:spec, skin,
      skinSpecHash:spec ? info.skinSpecHash : defaultSkinHash, ...pose, poseAt:last.at});
  }
  return riders;
}

function onlineRaceRank(now) {
  const session = onlineRoom;
  if (!session || session.state.phase!=='race' || !session.course || isOnlineChaseRoom(session)) return null;
  const finished = new Map((session.state.round?.results ?? []).map(r=>[r.id,r.ms]));
  const total = session.state.players.length;
  const multiLap = session.course.variant?.laps > 1;
  const progressOf = (id,pose) => {
    const ms = finished.get(id);
    if (ms !== undefined && ms !== null) return 1e9 - ms;
    if (ms === null) return -1e6;
    if (id===session.id) return worldState.race.progressEstimate;
    if (Number.isFinite(pose?.progress)) return pose.progress;
    if (multiLap) return null;
    const pos = pose?.position;
    return pos ? pointDistance(session.course.path, [pos[0],pos[2]]) : -1;
  };
  const selfProg = progressOf(session.id);
  const rows = [{id:session.id, name:worldState.driverProfile.name, prog:selfProg}];
  for (const remote of onlineRiderPoses(now)) {
    rows.push({id:remote.id, name:remote.name, prog:progressOf(remote.id, remote)});
  }
  for (const player of session.state.players) {
    if (!rows.some(r=>r.id===player.id)) rows.push({id:player.id, name:player.name, prog:progressOf(player.id)});
  }
  if (rows.some(row=>row.prog===null)) return null;
  rows.sort((a,b)=>b.prog-a.prog);
  const rank = rows.findIndex(r=>r.id===session.id) + 1;
  const leader = rows[0];
  const gapMeters = rank > 1 && leader.prog < 1e8 && selfProg >= 0 ? Math.max(1, Math.round(leader.prog - selfProg)) : 0;
  return {rank, total, gapMeters, leaderName: leader?.name ?? ''};
}

const ONLINE_FORMAT = {bo1:'BO1',bo3:'BO3',league:'积分联赛',random:'盲盒随机',triathlon:'四项全能',chase:'联机捉人',
  [districtChaseRules.format]:'街区捉人'};
const ONLINE_VEHICLE_RULE = {bike:'统一自行车',trail:'统一越野小摩托',ebike:'统一电动自行车',chair:'统一电动轮椅',any:'自由混选'};
const ONLINE_API = '/online/rooms';
const ONLINE_HOST_KEY = 'szu-litchi-online-host-1';
let onlineRoom = worldState.onlineRoom = null;
let onlineBusy = false;
let onlineNotice = '';
let onlineAppMode = false;
let onlineKeepalive = null;
const desktopHost = createDesktopHostLeases({ start: () => onlineRequest('/app/host/start', {}), stop: stopAppHost });

function stopAppHost(keepalive=false) {
  if (!onlineAppMode) return Promise.resolve();
  return fetch('/app/host/stop',{method:'POST',keepalive,cache:'no-store'}).catch(()=>{});
}

async function initOnlineApp() {
  if (!onlineSite() || !['127.0.0.1','localhost','[::1]'].includes(location.hostname)) return;
  try {
    const response = await fetch('/app/status',{cache:'no-store',signal:AbortSignal.timeout(6000)});
    if (!response.ok) return;
    const data = await response.json().catch(()=>null);
    if (data?.app!=='szu-litchi-loop' || data.instanceId!==desktopInstallId) return;
    onlineAppMode = true;
    onlineKeepalive = new EventSource('/app/keepalive');
    renderOnline();
    await hydrateLocalSave();
    if (!worldState.ui.onlineHostInput.value.trim()) worldState.ui.onlineHostInput.value = loadOnlineHost();
  } catch {}
}

function loadOnlineHost() {
  try { return getStorage()?.getItem(ONLINE_HOST_KEY) ?? ''; }
  catch { return ''; }
}

function saveOnlineHost(value) {
  try {
    const trimmed = value.trim();
    if (trimmed) getStorage()?.setItem(ONLINE_HOST_KEY,trimmed);
    else getStorage()?.removeItem(ONLINE_HOST_KEY);
  } catch {}
}

function normalizeOnlineHost(raw) {
  const text = (raw ?? '').trim();
  if (!text) return '';
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  const stripped = hasScheme ? text : text.replace(/\/.*$/, '');
  const needsPort = !hasScheme && !/:\d+$/.test(stripped) &&
    (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(stripped) || /^\[[^\]]+\]$/.test(stripped) || stripped.toLowerCase()==='localhost');
  const candidate = hasScheme ? text : 'http://' + stripped + (needsPort ? ':8787' : '');
  let parsed;
  try { parsed = new URL(candidate); }
  catch { throw new Error('房主地址格式无效，例如 26.1.2.3 或 192.168.1.5:8787。'); }
  if (!/^https?:$/.test(parsed.protocol)) throw new Error('房主地址仅支持 http 或 https。');
  return parsed.origin;
}

async function copyOnlineText(text) {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch {}
  try {
    const box = document.createElement('textarea');
    box.value = text;
    box.setAttribute('readonly','');
    box.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    document.body.append(box);
    box.select();
    const ok = document.execCommand('copy');
    box.remove();
    return ok;
  } catch { return false; }
}

function onlineInviteLink(session) {
  const hash = '#room='+session.state.code;
  if (session.ownedHost && session.hostAddresses?.length) return session.hostAddresses[0].url+'/'+hash;
  if (session.origin) return session.origin+'/'+hash;
  if (onlineSite()) {
    const url = new URL(location.href);
    const localHost = url.hostname==='127.0.0.1'||url.hostname==='localhost'||url.hostname==='[::1]';
    if (localHost && session.hostAddresses?.length) return session.hostAddresses[0].url+'/'+hash;
    url.hash = 'room='+session.state.code;
    return url.href;
  }
  return session.state.code;
}

async function loadOnlineHostInfo(session) {
  if (!session.origin && !location.hostname) return;
  try {
    const info = await onlineRequest((session.origin ?? '')+'/online/host-info');
    if (onlineRoom===session && Array.isArray(info?.addresses)) {
      session.hostAddresses = info.addresses;
      renderOnline();
    }
  } catch {}
}

function onlineProfilePayload() {
  const {tyres,gears,brakes,frame,sprint} = worldState.race.bike;
  const activeVeh = onlineRoom ? onlineVehicleForSession(onlineRoom) : worldState.driverProfile.vehicle;
  return {
    name:worldState.driverProfile.name,paint:worldState.driverProfile.paint,vehicle:onlineRoom?.roomVehicle ?? worldState.driverProfile.vehicle,look:bicycleStyle(worldState.driverProfile.look),
    skinId:knownSkinId(worldState.driverProfile.skinId),skinVersion:Number(worldState.driverProfile.skinVersion)||1,
    skinSpec:worldState.driverProfile.skinSpec ?? null,
    skinSpecHash:worldState.driverProfile.skinSpecHash ?? skinSpecHash(worldState.driverProfile.skinSpec),
    bike:{tyres,gears,brakes,frame,sprint},
    tuning:worldState.vehicleTunings[activeVeh] ?? worldState.vehicleTunings[worldState.driverProfile.vehicle] ?? {},
    tunings:worldState.vehicleTunings,
  };
}

function onlineRoundBuild() {
  const build=onlineRoom?.state.round?.builds?.[onlineRoom.id];
  if(onlineRoom?.state.phase!=='race'||!build) return null;
  const {vehicle,parts}=build;
  return {vehicle,illegal:tuning190.summarize(vehicle,parts).illegal,
    bike:vehicle==='bike'?buildBike(parts.tyres,parts.gears,parts.brakes,parts.frame,parts.sprint):worldState.race.bike,
    tuning:vehicle==='bike'?null:buildVehicleTuning(vehicle,parts)};
}

function roomBudgetLabel(state) {
  const limit=state.tuning?.budget??state.round?.budget??tuning190.budgetLimit(state.budget);
  if(limit!==null) return state.blind?message`盲盒 预算 ¥${limit}`:message`预算 ¥${limit}`;
  return translate(state.blind?'每轮抽取预算':state.budget==='party'?'娱乐房 · 允许违禁件':'不限预算');
}

function onlineRouteKey(route) {
  if (!route) return '';
  const identity = route.code ?? `${route.campus}:${route.id}:${route.seed??''}:${route.variant?.direction??'forward'}:${route.variant?.laps??1}`;
  return [identity, route.mapRevision ?? '', route.layout ?? '', route.mapHash ?? ''].join(':');
}

const hasOnlineCourse = session => Boolean(session.course && session.routeKey===onlineRouteKey(session.state.route));

function onlineRoutePayload(event) {
  const ref = routeRefForCourse(event, {
    direction: event.variant?.direction ?? 'forward',
    laps: event.variant?.laps ?? 1,
  });
  return ref ? {
    campus: event.campus, id: event.id, seed: event.seed ?? null, layout: ref.route.layout,
    code: ref.code, variant: ref.route.variant, mapRevision: ref.route.mapRevision,
    ...(ref.route.networkRevision ? { networkRevision: ref.route.networkRevision, edges: ref.route.edges } : {}),
  } : null;
}

async function downloadOnlineMap(origin, code, route) {
  const query = new URLSearchParams({ code, map:route.campus, revision:route.mapRevision });
  const remote = await onlineRequest(origin+'/online/map-package?'+query, null, null, false, readMapTransferBody);
  return verifyTransferredMap(route, remote);
}

function onlineVehicleForSession(session) {
  const rule = session?.state.vehicleRule ?? 'bike';
  return rule==='any' ? knownVehicle(session.roomVehicle) : knownVehicle(rule);
}

function syncOnlineProfile() {
  const session = onlineRoom;
  if (!session || session.state.phase==='race') return;
  session.roomBike = worldState.race.bike;
  if (session.state.vehicleRule==='any') session.roomVehicle = worldState.race.vehicle;
  const targetVehicle = onlineVehicleForSession(session);
  if (worldState.race.rider.vehicle!==targetVehicle) worldState.race.setVehicle(targetVehicle);
  void onlineCommand(session,{action:'profile',...onlineProfilePayload()}).catch(()=>{});
  renderOnline();
}

function showOnlineMessage(message) {
  onlineNotice = message;
  app.setText(worldState.ui.onlineStatus,onlineNoticeLabel(message));
}

function onlineRequest(url,body,token,keepalive=false,read=response=>response.json().catch(()=>null)) {
  let resolved;
  try { resolved = new URL(url, location.href); }
  catch { return Promise.reject(new Error('无法连接联机服务。')); }
  if (location.protocol==='https:' && resolved.protocol==='http:') {
    return Promise.reject(new Error('当前为 HTTPS 网页，浏览器会拦截明文 HTTP 房主地址。请改用桌面版「启动游戏.bat」或由房主提供 HTTPS 联机地址。'));
  }
  const options = {cache:'no-store',signal:AbortSignal.timeout(8000)};
  if (body) Object.assign(options,{method:'POST',keepalive,body:JSON.stringify(body),headers:{
    'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})
  }});
  return fetch(resolved.href,options).catch(error=>{
    if (error?.name==='TimeoutError'||error?.name==='AbortError') {
      throw new Error('连接联机服务超时，请检查房主是否在线、防火墙放行或代理设置。');
    }
    const isLocal = ['127.0.0.1','localhost','[::1]'].includes(resolved.hostname);
    throw new Error(isLocal
      ? '无法连接本机联机服务。请通过「启动游戏.bat」重启游戏，并检查代理是否绕过 127.0.0.1 或防火墙是否放行。'
      : '无法连接房主地址，请确认房主已开房、IP/端口正确，且未被防火墙或代理拦截。');
  }).then(async response=>{
    const result = await read(response);
    if (!response.ok || !result) {
      if (result?.error) throw Object.assign(new Error(translate(result.error)), { status: response.status });
      if (resolved.origin===location.origin && !onlineAppMode && onlineSite() &&
          (response.status===404||response.status===405||!result)) {
        throw new Error('当前在线网页为静态站点，无法直接开房。请下载桌面版并通过「启动游戏.bat」建房，或填入 HTTPS 房主地址加入。');
      }
      throw new Error('无法连接联机服务。');
    }
    return result;
  });
}

function onlineCommand(session,body,keepalive=false) {
  return onlineRequest(session.url+'/command?id='+session.id,body,session.token,keepalive);
}

function onlineSite() { return /^https?:$/.test(location.protocol); }

function onlineDataLinks(session) {
  let linked = 0;
  for (const player of session.state.players) {
    const peer = session.peers.get(player.id);
    if (peer?.pc.connectionState==='connected' && peer.channel?.readyState==='open') linked++;
  }
  return linked;
}

function updateOnlineLatency(session,now) {
  worldState.ui.onlineLatency.hidden = !session;
  if (!session) return;
  const measured = [];
  for (const label of worldState.ui.onlinePlayers.querySelectorAll('[data-latency-peer]')) {
    const id = label.dataset.latencyPeer;
    const ms = onlinePeerLatency(session.peers.get(id),now);
    if (ms!==null) measured.push(ms);
    app.setText(label,ms===null?'延迟 —':message`延迟 ${ms} ms`);
  }
  app.setText(worldState.ui.onlineLatency,measured.length?message`延迟 ${Math.max(...measured)} ms`:'延迟 —');
  worldState.ui.onlineLatency.title = translate('本机与已测量骑手之间的最高往返延迟');
}

function onlineStandings(session) {
  const { state } = session;
  worldState.ui.onlineRounds.replaceChildren();
  worldState.ui.onlineStanding.replaceChildren();
  const rows = [...state.history];
  if (state.phase==='race') rows.push(state.round);
  const names = new Map([...state.standing,...state.players].map(({id,name})=>[id,name]));
  for (const round of rows) {
    const line = document.createElement('li');
    let summary;
    if (state.format===districtChaseRules.format && round.chase) {
      const winner = round.results.find(result=>result.won);
      if (winner) {
        const reason = {escaped:'撤离成功',caught:'拦截成功',timeout:'守到超时',retired:'对手已退场'}[round.chase.settledReason];
        const exitId = round.chase.exit?.id;
        const outcome = exitId ? message`从 ${exitId} 出口撤离` : translate(reason);
        summary = `${names.get(winner.id)??translate('已退出骑手')} · ${outcome}`;
      }
    } else if (state.format==='chase' && round.chase) {
      const caughtCount = Object.keys(round.chase.caught ?? {}).length;
      summary = round.results.map(item => {
        const who = names.get(item.id) ?? translate('已退出骑手');
        if (item.role==='hunter' || item.id===round.chase.hunterId) {
          return `${who} (${translate('捉人')}) ${round.chase.settledReason==='sweep'&&caughtCount?app.timeLabel(item.ms):translate('未能全捉')}`;
        }
        if (item.retired) return `${who} ${translate('已退场')}`;
        if (item.survived) return `${who} ${translate('逃脱')}`;
        if (item.caughtAt!==undefined && item.caughtAt!==null) return `${who} ${translate('被捕')} ${app.timeLabel(item.caughtAt)}`;
        return `${who} ${translate('逃跑中')}`;
      }).join(' / ');
    } else {
      const results = [...round.results].sort((a,b)=>(a.ms??Infinity)-(b.ms??Infinity));
      summary = results.map(({id,ms})=>
        (names.get(id)??translate('已退出骑手'))+' '+(ms===null?translate('未完赛'):app.timeLabel(ms))).join(' / ');
    }
    line.textContent = message`第 ${round.number} 轮 · ${summary || translate('骑行中')}`;
    if (state.phase!=='race') {
      const local = session.roundReplays.get(round.id);
      const replay = districtReplayArchive.get(state.matchId);
      const segment = replay?.segments.find(item=>item.segmentId===round.id);
      if (local || segment?.tracks.length) {
        addReplayButton(line,'回看本轮走线',()=>local ? worldState.hooks.openReplayRecord?.(local)
          : openChaseReplay(state.matchId,segment.startMs));
      }
      const capture = segment?.markers.find(marker=>marker.type==='catch');
      if (capture) addReplayButton(line,'抓捕瞬间',()=>openChaseReplay(state.matchId,capture.tMs));
    }
    worldState.ui.onlineRounds.append(line);
  }
  for (const player of state.standing) {
    const row = document.createElement('li');
    const name = state.winners.includes(player.id)
      ? (state.winners.length>1 ? message`平局 · ${player.name}` : message`冠军 · ${player.name}`)
      : player.name;
    row.textContent = message`${name} · ${player.wins} 胜 · ${player.points} 分`;
    worldState.ui.onlineStanding.append(row);
  }
  worldState.ui.onlineRounds.hidden = !rows.length;
  worldState.ui.onlineStanding.hidden = !state.standing.length;
}

const districtReplayArchive = new Map();
let districtReplayUi;
const getDistrictReplayRecord = matchId => structuredClone(districtReplayArchive.get(matchId) ?? null);
const chaseReplayFormat = format => format==='chase' || format===districtChaseRules.format;

function addReplayButton(parent,label,open) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'action';
  button.textContent = translate(label);
  button.addEventListener('click',open);
  parent.append(' ',button);
}

function openChaseReplay(matchId, initialMs) {
  const record = getDistrictReplayRecord(matchId);
  if (!record || !worldState.hooks.openReplayRecord) return;
  const { result } = record;
  const status = translate(result.status === 'unconfirmed' ? '赛果未确认' : result.endReason === 'retired' ? '提前退房' : '已结算');
  const points = result.standing.map(player => message`${player.name} · ${player.points} 分`).join(' / ');
  const names = new Map(record.participants.map(({ participantId, name }) => [participantId, name]));
  const rounds = result.rounds.map(({ id, number, results }) => {
    const segment = record.segments.find(item => item.segmentId === id);
    const roles = Object.entries(segment?.roles ?? {}).map(([participantId, role]) =>
      `${names.get(participantId) ?? participantId} ${translate(role === 'hunter' ? '捉人者' : '逃跑者')}`);
    const winner = results.find(row => row.won && Number.isFinite(row.ms));
    if (winner) roles.push(`${names.get(winner.id) ?? translate('已退出骑手')} · ${app.timeLabel(winner.ms)}`);
    return message`第 ${number} 轮 · ${roles.join(' / ')}`;
  });
  worldState.hooks.openReplayRecord(record, { initialMs, description: [status, points, ...rounds].filter(Boolean).join(' · ') });
}

function renderDistrictReplay(session) {
  if (!districtReplayUi) return;
  const { recordingRow, recording, archive, list, current } = districtReplayUi;
  const phase = session?.state.phase;
  const inProgress = phase==='race' || phase==='between' || phase==='tuning';
  recordingRow.hidden = !chaseReplayFormat(session?.state.format ?? worldState.ui.onlineFormat.value);
  recording.disabled = inProgress;
  archive.hidden = !districtReplayArchive.size || inProgress;
  current.hidden = phase!=='done' || !districtReplayArchive.has(session.state.matchId);
  if (archive.hidden) return;
  const selected = list.value;
  list.replaceChildren(...[...districtReplayArchive.values()].reverse().map(record=>{
    const option = document.createElement('option');
    option.value = record.matchId;
    const names = record.participants.map(participant=>participant.name).join(' / ');
    const status = translate(record.result.status==='unconfirmed'?'赛果未确认':record.result.endReason==='retired'?'提前退房':'已结算');
    option.textContent = names + ' · ' + status + ' · ' + record.matchId.slice(-6);
    return option;
  }));
  if (districtReplayArchive.has(selected)) list.value=selected;
}

function setupDistrictReplay(session) {
  session.districtReplay = createDistrictReplaySession({
    localId:session.id,
    enabled:()=>districtReplayUi?.recording.checked ?? true,
    probeClock:()=>probeOnlineClock(session),
    send:(peerId,packet)=>{
      const channel = session.peers.get(peerId)?.replayChannel;
      if (channel?.readyState!=='open') return false;
      try {channel.send(packet);return true;} catch {return false;}
    },
    publish:record=>{
      if (!record) return;
      districtReplayArchive.set(record.matchId,record);
      if (districtReplayArchive.size>districtReplayRules.maxStoredMatches) districtReplayArchive.delete(districtReplayArchive.keys().next().value);
      renderOnline();
    },
    label:event=>translate({
      trigger:'区域已触发',escape:'撤离成功',catch:'拦截成功',timeout:'守到超时',retire:'骑手已退场',
    }[event.type] ?? event.type) + (event.zoneId ? ' · ' + event.zoneId : ''),
  });
}

function playerGearSummary(player,rule) {
  const vehicle = rule==='any' ? knownVehicle(player.vehicle) : knownVehicle(rule);
  if (vehicle!=='bike') {
    const slots = vehicleTuningChoices[vehicle];
    const parts = player.tuning;
    const vehicleLabel = translate(vehicleChoices[vehicle].name);
    if (!slots || !parts) return vehicleLabel;
    const labels = slots.map(s=>s.options[parts[s.key]]?.name).filter(Boolean).map(translate);
    return labels.length ? vehicleLabel+' · '+labels.join('/') : vehicleLabel;
  }
  const b = player.bike;
  if (!b) return translate('标准自行车');
  const tags = [tyreChoices[b.tyres]?.name??'均衡胎',gearChoices[b.gears]?.name??'标准齿比',brakeChoices[b.brakes]?.name??'均衡刹车'];
  if (b.frame && b.frame!=='stock' && frameChoices[b.frame]) tags.push(frameChoices[b.frame].name);
  if (b.sprint && b.sprint!=='stock' && sprintChoices[b.sprint]) tags.push(sprintChoices[b.sprint].name);
  return tags.map(translate).join('/');
}

function populateOnlineLobbyCourses(campus,currentId) {
  worldState.ui.onlineLobbyCourse.replaceChildren();
  for (const event of onlineCourseChoices(campus)) {
    const opt = document.createElement('option');
    opt.value = event.id;
    opt.textContent = courseTitle(event);
    worldState.ui.onlineLobbyCourse.append(opt);
  }
  if (currentId && Array.from(worldState.ui.onlineLobbyCourse.options).some(o=>o.value===currentId)) {
    worldState.ui.onlineLobbyCourse.value = currentId;
  }
}

function onlineCourseChoices(campus) {
  const supported = mapDefinition(campus)?.online ?? [];
  return availableCourses(campus).filter(event=>supported.includes(event.networkRevision?'network':event.seed?'seed':'fixed'));
}

function onlineTuningRemainingSec(session,now=performance.now()) {
  if (session?.state.phase!=='tuning'||!Number.isFinite(session.state.tuning?.endsAt)) return null;
  return Math.max(0,Math.ceil((session.state.tuning.endsAt-(now+(session.serverOffset??0)))/1000));
}

function tuningRidersMissing(state) {
  return state?.phase==='tuning' && (state.players.length<2 || state.players.some(player=>!player.online));
}

function updateOnlineTuningBanner(session,now=performance.now()) {
  const tuning = session?.state.phase==='tuning';
  const ridersMissing = tuningRidersMissing(session?.state);
  const rem = onlineTuningRemainingSec(session,now);
  const readyCount = session ? session.state.players.filter(p=>p.online&&p.ready).length : 0;
  const onlineCount = session ? session.state.players.filter(p=>p.online).length : 0;
  const self = session?.state.players.find(p=>p.id===session.id);
  const isHost = Boolean(session && session.id===session.state.host);
  const problem=tuning?session.state.budgetProblems?.find(item=>item.id===session.id):null;
  const clock = ridersMissing ? translate('等待骑手重连') : rem===null ? translate('等待合规配车') : message`改车倒计时 ${rem}s`;
  const warning = problem?' · '+onlineNoticeLabel(problem.reason):'';
  const label = tuning ? message`${roomBudgetLabel(session.state)} · ${clock} · 已完成 ${readyCount}/${onlineCount}${warning}` : '';
  if (worldState.ui.onlineTuningBanner) {
    worldState.ui.onlineTuningBanner.hidden = !tuning;
    if (tuning) app.setText(worldState.ui.onlineTuningBanner,label+translate(self?.ready?'（你已确认改装，等待他人或发车）':' · 可点「车库改装」调整配装'));
  }
  if (worldState.ui.settingsTuneBar) {
    worldState.ui.settingsTuneBar.hidden = !tuning;
    if (tuning) {
      app.setText(worldState.ui.settingsTuneText,label);
      app.setText(worldState.ui.settingsTuneReady,self?.ready?'继续改装':'完成改装');
      worldState.ui.settingsTuneReady.disabled = onlineBusy;
      worldState.ui.settingsTuneSkip.hidden = !isHost;
      worldState.ui.settingsTuneSkip.disabled = onlineBusy || ridersMissing;
    }
  }
}

function renderOnline() {
  const session = onlineRoom;
  renderDistrictReplay(session);
  if (onlineNotice) app.setText(worldState.ui.onlineStatus,onlineNoticeLabel(onlineNotice));
  worldState.ui.onlineLobby.hidden = !session;
  worldState.ui.onlineSetup.hidden = Boolean(session);
  const hasHost = Boolean(worldState.ui.onlineHostInput.value.trim());
  const isStaticPages = location.hostname.endsWith('.github.io');
  const canCreate = onlineAppMode || (onlineSite() && !isStaticPages);
  const canJoin = hasHost || (onlineSite() && !onlineAppMode && !isStaticPages);
  worldState.ui.onlineCreate.disabled = onlineBusy||!canCreate||!window.RTCPeerConnection;
  worldState.ui.onlineCreate.title = !canCreate
    ? translate(isStaticPages
      ? '当前在线网页为静态站点，无法直接开房。请下载桌面版并通过「启动游戏.bat」建房，或填入 HTTPS 房主地址加入。'
      : '离线网页模式无法在本机建房。请下载内置 Node.js 的 Windows 完整版并通过「启动游戏.bat」打开（或安装 Node.js 22+）。')
    : '';
  worldState.ui.onlineJoin.disabled = onlineBusy||!canJoin||!window.RTCPeerConnection;
  worldState.ui.onlineHostInput.disabled = onlineBusy;
  worldState.ui.onlineLeave.disabled = onlineBusy;
  if (!session) {
    worldState.ui.onlinePlayers.replaceChildren();
    worldState.ui.onlineHostHint.hidden = true;
    worldState.ui.onlineHostControls.hidden = true;
    const district = worldState.ui.onlineFormat.value===districtChaseRules.format;
    worldState.ui.onlineDistrictHelp.hidden = !district;
    if (worldState.ui.onlineDistrictRow) worldState.ui.onlineDistrictRow.hidden = !district;
    for (const row of worldState.ui.onlineSetup.querySelectorAll('.online-rules-row')) row.hidden = district;
    if (worldState.ui.onlineFormat.value === 'triathlon') {
      worldState.ui.onlineVehicleRule.value = 'bike';
      worldState.ui.onlineVehicleRule.disabled = true;
    } else {
      worldState.ui.onlineVehicleRule.disabled = onlineBusy;
    }
    updateOnlineTuningBanner(null);
    updateOnlineLatency(null,performance.now());
    return;
  }
  const {state} = session;
  const district = state.format===districtChaseRules.format;
  const self = state.players.find(player=>player.id===session.id);
  const waiting = state.phase==='lobby'||state.phase==='between';
  const tuning = state.phase==='tuning';
  const ridersMissing = tuningRidersMissing(state);
  const isHost = session.id===state.host;
  const linked = onlineDataLinks(session);
  const rule = state.vehicleRule ?? 'bike';
  const weather = knownWeather(state.weather);
  const venue = session.course ? courseTitle(session.course) : translate('载入赛道');
  app.setText(worldState.ui.onlineTitle,translate(ONLINE_FORMAT[state.format])+' · '+venue+' · '+translate(weatherChoices[weather].name));
  app.setText(worldState.ui.onlineCode,state.code);
  const activeVeh = onlineVehicleForSession(session);
  const {tyres,gears,brakes} = worldState.race.bike;
  const wSpd = state.windSpeed ?? 0;
  const wLabel = wSpd > 0 ? `${translate(WIND_LABELS[state.windDir??0]||'风')} ${Number(wSpd).toFixed(1)}m/s` : translate('无风');
  const traffic = translate({off:'关闭',sparse:'稀疏',standard:'标准'}[knownTraffic(state.traffic)]);
  const collision = translate(state.collision?'开':'关');
  const ruleTags = message`车流 ${traffic} · 碰撞箱：${collision} · 改车 ${state.tuningSeconds??0}s · ${wLabel} · ${roomBudgetLabel(state)}`;
  if (district) {
    app.setText(worldState.ui.onlineBike,'跑者选一个触发区，再从任一出口撤离。两轮交换角色。');
  } else if (state.format==='triathlon') {
    const rotation = state.vehicleRotation ?? ['bike', 'chair', 'trail'];
    const total = state.roundsTotal ?? rotation.length;
    const step = Math.min(total, state.history.length + (state.phase === 'done' ? 0 : 1));
    const names = rotation.map(vehicle => translate(ONLINE_VEHICLE_RULE[vehicle])).join(' → ');
    app.setText(worldState.ui.onlineBike,message`${translate(ONLINE_FORMAT[state.format])} 第 ${Math.max(1, step)}/${total} 轮（${translate(vehicleChoices[activeVeh].name)}）· ${names} · ${ruleTags}`);
  } else {
    const build = activeVeh==='bike'?[tyreChoices[tyres].name,gearChoices[gears].name,brakeChoices[brakes].name].map(translate).join(' / '):
      translate(vehicleChoices[activeVeh].name);
    app.setText(worldState.ui.onlineBike,message`${translate(ONLINE_VEHICLE_RULE[rule])} · 我的配置：${build} · ${ruleTags}`);
  }
  let hostHint = '';
  if ((session.ownedHost || !session.origin) && session.hostAddresses?.length) {
    const addresses = session.hostAddresses.slice(0,3).map(item=>message`${item.address}:${item.port}（${translate(item.label)}）`).join(' / ');
    hostHint = message`房主地址 · ${addresses}`;
  } else if (session.origin) {
    hostHint = message`已连主机 · ${session.origin.replace(/^https?:\/\//,'')}`;
  }
  worldState.ui.onlineHostHint.hidden = !hostHint;
  app.setText(worldState.ui.onlineHostHint,hostHint);

  const canConfig = isHost && state.phase!=='race' && !tuning && !district;
  worldState.ui.onlineHostControls.hidden = !canConfig;
  if (canConfig) {
    const routeCampus = state.route?.campus ?? getActiveCampus();
    populateOnlineLobbyMaps(routeCampus);
    populateOnlineLobbyCourses(routeCampus, state.route?.id);
    worldState.ui.onlineLobbyVehicle.value = rule;
    worldState.ui.onlineLobbyWeather.value = weather;
    worldState.ui.onlineLobbyBudget.value = tuning190.normalizeBudget(state.budget);
    worldState.ui.onlineLobbyWindMode.value = knownWindMode(state.windMode);
    worldState.ui.onlineLobbyBlind.value = state.blind?'on':'off';
    worldState.ui.onlineLobbyBudget.disabled=worldState.ui.onlineLobbyWindMode.disabled=worldState.ui.onlineLobbyBlind.disabled=onlineBusy;
    if (worldState.ui.onlineLobbyTuning) worldState.ui.onlineLobbyTuning.value = String(state.tuningSeconds ?? 0);
    worldState.ui.onlineLobbyTraffic.value=knownTraffic(state.traffic);
  worldState.ui.onlineLobbyTraffic.disabled=onlineBusy;
  if (worldState.ui.onlineLobbyCollision) worldState.ui.onlineLobbyCollision.value = state.collision ? 'on' : 'off';
    if (worldState.ui.onlineLobbyWindSpeed) worldState.ui.onlineLobbyWindSpeed.value = String(state.windSpeed ?? 0);
    if (worldState.ui.onlineLobbyWindDir) worldState.ui.onlineLobbyWindDir.value = String(state.windDir ?? 0);
    worldState.ui.onlineLobbyCampus.disabled = worldState.ui.onlineLobbyCourse.disabled = worldState.ui.onlineLobbyWeather.disabled = onlineBusy;
    if (worldState.ui.onlineLobbySeed) {
      const seeded = mapDefinition(routeCampus)?.online.includes('seed');
      worldState.ui.onlineLobbySeed.hidden = !seeded;
      worldState.ui.onlineLobbySeed.disabled = onlineBusy || !seeded;
    }
    if (worldState.ui.onlineLobbyTuning) worldState.ui.onlineLobbyTuning.disabled = onlineBusy;
    if (worldState.ui.onlineLobbyCollision) worldState.ui.onlineLobbyCollision.disabled = onlineBusy;
    if (worldState.ui.onlineLobbyWindSpeed) worldState.ui.onlineLobbyWindSpeed.disabled = onlineBusy;
    if (worldState.ui.onlineLobbyWindDir) worldState.ui.onlineLobbyWindDir.disabled = onlineBusy;
    worldState.ui.onlineLobbyVehicle.disabled = onlineBusy || state.format==='triathlon';
  }

  const nextHunterId = isOnlineChaseRoom(session) ? onlineChaseNextHunterId(state) : null;
  const roster = state.players.map(player=>{
    const row = document.createElement('li');
    const peer = session.peers.get(player.id);
    const connected = player===self||(peer?.pc.connectionState==='connected'&&peer.channel?.readyState==='open');
    const readyLabel = !player.online?'重连中':!connected?'建连中':
      tuning?(player.ready?'改装完成':'改装中'):
      (player.ready&&waiting?'已准备':'已连接');
    const chaseRoleLabel = nextHunterId ? (player.id===nextHunterId?'捉人者':'逃跑者') : '';
    const skinLabel = player.skinId && player.skinId!=='default'
      ? message`皮肤：${onlinePlayerSkin(session.remoteSkins,player)?.label || player.skinId}` : '';
    row.textContent = [player.name+(player===self?translate('（你）'):''),player.id===state.host?translate('房主'):'',
      chaseRoleLabel?translate(chaseRoleLabel):'',
      translate(readyLabel),playerGearSummary(player,rule),skinLabel].filter(Boolean).join(' · ');
    if (player!==self) {
      const label = document.createElement('span');
      label.className = 'online-peer-latency';
      label.dataset.latencyPeer = player.id;
      row.append(label);
    }
    return row;
  });
  worldState.ui.onlinePlayers.replaceChildren(...roster);
  updateOnlineLatency(session,performance.now());
  worldState.ui.onlineReady.hidden = !(waiting||tuning);
  worldState.ui.onlineReady.disabled = onlineBusy||!hasOnlineCourse(session)||!session.clockReady||
    (waiting && !self?.ready && (state.players.length<2||linked!==state.players.length-1));
  app.setText(worldState.ui.onlineReady,tuning?(self?.ready?'继续改装':'完成改装'):(self?.ready?'取消准备':'准备'));
  const rematch = district && state.phase==='done';
  worldState.ui.onlineStart.hidden = !(waiting||tuning||rematch)||!isHost;
  app.setText(worldState.ui.onlineStart,rematch?'再开一场':tuning?'立即发车':'发车');
  worldState.ui.onlineStart.disabled = onlineBusy||!hasOnlineCourse(session)||ridersMissing||
    (rematch&&(state.players.length!==districtChaseRules.players||!state.players.every(player=>player.online)))||
    (waiting&&(state.players.length<2||!state.players.every(player=>player.online&&player.ready)||linked!==state.players.length-1));
  worldState.ui.onlineGarage.hidden = state.phase==='race';
  worldState.ui.onlineGarage.disabled = onlineBusy || (waiting && Boolean(self?.ready));
  worldState.ui.onlineInvite.hidden = state.phase!=='lobby';
  onlineStandings(session);
  updateOnlineTuningBanner(session,performance.now());
  if (onlineNotice) return;
  const guidance = !session.course?'正在载入房间赛道…':!session.clockReady?'正在同步发车时钟…':state.phase==='done'?
    (district?'两轮已结束。':state.winners.length?'比赛结束。房主可切换赛道开始下一局。':'比赛结束，暂无完赛骑手。'):
    tuning?(ridersMissing?'等待骑手重连后再发车。':'改装倒计时中：可进入车库调校配装，全员完成后自动发车。'):
    state.phase==='race'?'本轮进行中。':state.players.length<2?'复制邀请链接或把房主地址发给好友。':
    linked!==state.players.length-1?'正在建立骑手间连接…':district&&state.phase==='between'?'双方交换角色，准备后开始下一轮。':
      '准备前可点「车库改装」调整配装。';
  app.setText(worldState.ui.onlineStatus,guidance);
}

function showOnlineDialog() {
  if (!app.isReady() || app.isSettingsOpen() || worldState.ui.seedDialog.open || worldState.ui.friendDialog.open || worldState.ui.onlineDialog.open) return;
  const { phase, blindRun } = worldState.race;
  if (!onlineRoom && (worldState.hooks.getPendingCampus?.() || (!blindRun && (phase==='race'||phase==='count')))) return;
  app.clearInput();
  if (!onlineRoom) {
    app.setPriorTimestamp(undefined);
    worldState.ui.onlineWeather.value = knownWeather(getPreferences().weather);
    worldState.ui.onlineWindMode.value = knownWindMode(getPreferences().windMode);
    if (worldState.ui.onlineWindSpeed) worldState.ui.onlineWindSpeed.value = String(getPreferences().windSpeed ?? 0);
    if (worldState.ui.onlineWindDir) worldState.ui.onlineWindDir.value = String(getPreferences().windDir ?? 0);
  }
  showOnlineMessage('');
  if (!window.RTCPeerConnection) showOnlineMessage('这个浏览器无法建立 WebRTC 连接。');
  else if (!onlineRoom&&!onlineAppMode&&!onlineSite()) {
    showOnlineMessage('当前为离线网页模式，无法在本机建房。请通过「启动游戏.bat」打开游戏（Windows 完整版已内置 Node.js，或自备 Node.js 22+）；若要加入好友，请填入房主 IP 和房间码。');
  } else if (!onlineRoom&&!onlineAppMode&&location.hostname.endsWith('.github.io')) {
    showOnlineMessage('当前在线网页为静态站点，无法直接开房。请下载桌面版并通过「启动游戏.bat」建房，或填入 HTTPS 房主地址加入。');
  }
  renderOnline();
  worldState.ui.onlineDialog.showModal();
}

function populateOnlineLobbyMaps(campus) {
  const select = worldState.ui.onlineLobbyCampus;
  const choices = mapDefinitions().filter(map => map.online.length && coursesByCampus[map.id]);
  const labels = choices.map(map => translate(map.display.name));
  if (select.options.length !== choices.length || choices.some((map, i) =>
    select.options[i].value !== map.id || select.options[i].textContent !== labels[i])) {
    select.replaceChildren(...choices.map((map, i) => new Option(labels[i], map.id)));
  }
  if (select.value !== campus) select.value = campus;
}

function checkOnlineMap(route) {
  const map = mapDefinition(route?.campus);
  if (!map || (route.mapRevision && route.mapRevision !== map.mapRevision)) {
    throw new Error(translate('本机缺少所需地图或修订') + ' ' + route?.campus + '@' + (route?.mapRevision ?? '?'));
  }
}
const hasOnlineSeed = campus => mapDefinition(campus)?.online.includes('seed');

function resolveOnlineDistrict(state) {
  if (state.format!==districtChaseRules.format) return null;
  const ref = state.districtScene;
  const scene = ref ? districtScene(ref) : null;
  const rules = scene && districtRules(scene.rulesId,scene.rulesRevision);
  if (!scene || !rules || ref.rulesId!==scene.rulesId || ref.rulesRevision!==scene.rulesRevision ||
      ref.mapId!==scene.mapId || ref.mapRevision!==scene.mapRevision || ref.courseId!==scene.courseId ||
      state.route?.campus!==scene.mapId || state.route.mapRevision!==scene.mapRevision || state.route.id!==scene.courseId ||
      !getCampusProvider(scene.mapId,scene.mapRevision)?.buildingAt) {
    throw new Error(translate('本机缺少所需街区捉人场景或修订') + ' ' + (ref?.sceneId ?? '?') + '@' + (ref?.sceneRevision ?? '?'));
  }
  return { scene, rules, query:createWorldQuery(scene.mapId,scene.mapRevision) };
}

function findOnlineCourse(route) {
  checkOnlineMap(route);
  const resolved = resolveRouteRef(route, {
    coursesByCampus, makeSeedCourse, networkFor: networkForCampus, makeNetworkCourse,
  });
  if (!resolved || (route.id && resolved.event.id !== route.id)) {
    throw new Error('房间赛道与本机版本不一致。');
  }
  return resolved.event;
}

function setOnlineCourse(session) {
  if (session.routeLoad) return session.routeLoad;
  if (hasOnlineCourse(session)) return Promise.resolve();
  session.course = null;
  session.startedRound = null;
  session.routeLoad = loadOnlineCourse(session).finally(()=>{ session.routeLoad = null; });
  return session.routeLoad;
}

async function loadOnlineCourse(session) {
  while (onlineRoom===session) {
    const route = session.state.route;
    const routeKey = onlineRouteKey(route);
    let event, district;
    try {
      if (route.mapHash && session.mapTransfer?.mapHash!==route.mapHash) {
        const pack = await downloadOnlineMap(session.origin,session.state.code,route);
        if (onlineRoom!==session) return;
        if (routeKey!==onlineRouteKey(session.state.route)) continue;
        session.mapTransfer = { mapHash:route.mapHash, pack };
      }
      if (route.mapHash) selectRoomMapPackage(session.mapTransfer.pack);
      checkOnlineMap(route);
      district = resolveOnlineDistrict(session.state);
      event = route.campus===getActiveCampus() && (!route.mapHash || worldState.race.event.mapRevision===route.mapRevision)
        ? findOnlineCourse(route) : await new Promise((resolve,reject)=>{
        worldState.hooks.setPendingCampus({destination:route.campus,at:performance.now()+30,online:{session,route,resolve,reject}});
      });
    } catch (error) {
      if (onlineRoom!==session) return;
      if (routeKey!==onlineRouteKey(session.state.route)) continue;
      throw error;
    }
    if (onlineRoom!==session) return;
    if (routeKey!==onlineRouteKey(session.state.route)) continue;
    session.course = event;
    session.bounds = mapDefinition(route.campus, route.mapRevision)?.display?.bounds ?? event.bounds ?? null;
    session.district = district;
    session.routeKey = routeKey;
    worldState.race.online = true;
    worldState.race.practice = null;
    worldState.race.bike = session.roomBike;
    worldState.race.opponent = null;
    worldState.race.setVehicle(onlineVehicleForSession(session));
    setActiveWeather(session.state.weather ?? 'day');
    if (event.seed) worldState.seedCourses[event.campus] = event;
    app.populateCoursePicker();
    app.selectCourse(event);
    renderOnline();
    return;
  }
}

async function probeOnlineClock(session) {
  let shortest = Infinity, best = null;
  for (let i=0;i<3;i++) {
    const before = performance.now();
    const {now} = await onlineRequest((session.origin ?? '')+'/online/time');
    const after = performance.now(), rtt = after-before;
    if (Number.isFinite(now) && rtt<shortest) {
      shortest = rtt;
      best = {before,after,serverNow:now};
    }
  }
  return best;
}

async function syncOnlineClock(session) {
  const sample = await probeOnlineClock(session);
  if (!sample) throw new Error(translate('无法同步房间时钟'));
  session.serverOffset = sample.serverNow-(sample.before+sample.after)/2;
  session.clockReady = true;
  renderOnline();
}

function receiveOnlineRoom(session,state) {
  if (onlineRoom!==session) return;
  if(state.protocol!==tuning190.protocol) {
    leaveOnline(true, session);
    showOnlineMessage('联机版本不匹配，请更新到支持协议 v4 的版本。');
    return;
  }
  const previous = session.state;
  state = session.state = cacheOnlineSkins(session.remoteSkins,state);
  if (state.matchId !== previous.matchId) session.roundReplays.clear();
  if (session.pendingRetire) {
    const sameRace = state.phase === 'race' && roundIdentity(state.round) === session.pendingRetire.identity;
    const confirmed = sameRace && state.round?.results?.some(item => item.id === session.id);
    if (!sameRace || confirmed) session.pendingRetire = null;
  }
  session.districtReplay?.observe(state.format==='chase' ? chaseReplayState(state) : state);
  const players = new Set(state.players.map(player=>player.id));
  for (const [id,peer] of session.peers) {
    if (players.has(id)) continue;
    session.peers.delete(id);
    peer.pc.close();
  }
  for (const player of state.players) {
    if (player.id!==session.id && !session.peers.has(player.id)) addOnlinePeer(session,player.id,session.id<player.id);
  }
  setActiveWeather(state.weather ?? 'day');
  if (state.phase!=='race') {
    const targetVeh = onlineVehicleForSession(session);
    if (worldState.race.rider.vehicle!==targetVeh) worldState.race.setVehicle(targetVeh);
  }
  worldState.hooks.refreshBicycleModels?.();
  if (state.route && !hasOnlineCourse(session) && !session.routeLoad) {
    void setOnlineCourse(session).catch(error=>{ if (onlineRoom===session) showOnlineMessage(error.message); });
  }
  if (state.phase==='tuning' && previous.phase!=='tuning') {
    showOnlineMessage('');
    if (session.course && !app.isSettingsOpen() && worldState.ui.onlineDialog.open && !state.players.find(p=>p.id===session.id)?.ready) {
      worldState.ui.onlineDialog.close();
      app.openSettings('bike');
    }
  }
  if (state.phase==='race' && (previous.phase!=='race'||roundIdentity(previous.round)!==roundIdentity(state.round))) {
    showOnlineMessage('');
    if (app.isSettingsOpen()) app.closeSettings();
    worldState.ui.onlineDialog.close();
  }
  if ((state.phase==='between'||state.phase==='done') && previous.phase!==state.phase) {
    if (worldState.race.phase==='race'||worldState.race.phase==='count') worldState.race.abandon();
    if (app.isSettingsOpen()) app.closeSettings();
    showOnlineDialog();
    if (state.phase==='between' && previous.phase==='race' && state.format==='random' && session.id===state.host) {
      const campus = state.route?.campus ?? getActiveCampus();
      let nextCourse;
      if (!hasOnlineSeed(campus)) {
        const list = coursesByCampus[campus];
        nextCourse = list[Math.floor(Math.random()*list.length)];
      } else {
        const randCode = readSeedCode(Math.random().toString(36).slice(2,7).toUpperCase(), campus);
        nextCourse = makeSeedCourse(randCode,campus);
        worldState.seedCourses[campus] = nextCourse;
      }
      void onlineCommand(session,{action:'config',route:onlineRoutePayload(nextCourse)}).catch(error=>showOnlineMessage(error.message));
    }
  }
  renderOnline();
}

function subscribeOnline(session) {
  const events = new EventSource(session.url+'/events?id='+session.id+'&token='+session.token);
  session.events = events;
  events.onopen = ()=>{
    if(onlineRoom!==session) return;
    showOnlineMessage('');
    if (session.pendingRetire && session.state.phase === 'race' &&
        roundIdentity(session.state.round) === session.pendingRetire.identity &&
        !session.state.round?.results?.some(item => item.id === session.id)) {
      session.pendingRetire.acked = false;
      session.pendingRetire.nextAttemptAt = 0;
      sendPendingRetire(session, performance.now());
    }
    renderOnline();
  };
  events.onerror = ()=>{
    if (onlineRoom!==session) return;
    session.districtReplay?.interrupt();
    if (events.readyState===EventSource.CLOSED) {
      leaveOnline(false, session);
      showOnlineDialog();
      showOnlineMessage('房间连接已关闭，请重新进房。');
    } else showOnlineMessage('正在重新连接房间服务…');
  };
  events.addEventListener('room',event=>receiveOnlineRoom(session,JSON.parse(event.data)));
  events.addEventListener('signal',event=>{
    if (onlineRoom===session) handleOnlineSignal(session,JSON.parse(event.data));
  });
}

async function joinOnline(code) {
  if (onlineBusy || onlineRoom || !window.RTCPeerConnection) return;
  const creatingLocal = !code && onlineAppMode;
  let origin = '', ownedHost = false, initialAddresses = [], hostLease = null;
  if (!creatingLocal) {
    try {
      origin = normalizeOnlineHost(worldState.ui.onlineHostInput.value);
      if (!origin && (onlineAppMode || !onlineSite())) {
        throw new Error(code?'请输入房主 IP 地址。':'请通过「启动游戏.bat」打开游戏后再创建房间，或输入房主 IP 加入。');
      }
    } catch (error) {
      showOnlineMessage(error.message);
      return;
    }
    if (origin) saveOnlineHost(worldState.ui.onlineHostInput.value);
  }
  onlineBusy = true;
  showOnlineMessage(creatingLocal?'正在开启房间…':'正在连接房间…');
  renderOnline();
  let session;
  try {
    if (creatingLocal) {
      const request = desktopHost.acquire();
      hostLease = request.lease;
      const started = await request.started;
      origin = started.localOrigin;
      ownedHost = true;
      initialAddresses = Array.isArray(started.addresses) ? started.addresses : [];
    }
    const event = worldState.race.event;
    const entry = {...onlineProfilePayload(),protocol:tuning190.protocol,roundIdentity:true,raceProgress:true,districtChase:true};
    const format = worldState.ui.onlineFormat.value;
    const district = format===districtChaseRules.format;
    let routeEvent = onlineCourseChoices(event.campus).some(item=>item.id===event.id) ? event : coursesByCampus[event.campus][0];
    const chosenSceneId = worldState.ui.onlineDistrictScene?.value;
    const selectedDistrictScene = district
      ? (districtScenes().find(scene => scene.sceneId === chosenSceneId) ?? districtScene(UCL_DISTRICT_SCENE))
      : null;
    const selectedDistrictRef = selectedDistrictScene ? districtSceneReference(selectedDistrictScene) : UCL_DISTRICT_SCENE;
    if (!code && district && selectedDistrictScene) {
      routeEvent = coursesByCampus[selectedDistrictScene.mapId].find(course=>course.id===selectedDistrictScene.courseId);
    } else if (!code && format==='random') {
      if (!hasOnlineSeed(event.campus)) {
        const list = coursesByCampus[event.campus];
        routeEvent = list[Math.floor(Math.random()*list.length)];
      } else {
        const randCode = readSeedCode(Math.random().toString(36).slice(2,7).toUpperCase(), event.campus);
        routeEvent = makeSeedCourse(randCode,event.campus);
        worldState.seedCourses[event.campus] = routeEvent;
      }
    }
    let mapTransfer;
    let routeFields;
    if (code) {
      const preview = await onlineRequest(origin+'/online/room-route?'+new URLSearchParams({ code }))
        .catch(error => { if (error.status !== 404) throw error; return null; });
      if (preview?.route?.mapHash) {
        const pack = await downloadOnlineMap(origin, code, preview.route);
        mapTransfer = { mapHash:preview.route.mapHash, pack };
      }
    } else {
      routeFields = await hostedMapFields(onlineRoutePayload(routeEvent));
    }
    const details = code ? {code,mapHash:mapTransfer?.mapHash} : {
      format,
      vehicleRule:format==='triathlon'?'bike':worldState.ui.onlineVehicleRule.value,
      weather:worldState.ui.onlineWeather.value,
      budget:worldState.ui.onlineBudget.value,blind:worldState.ui.onlineBlind.value==='on',windMode:worldState.ui.onlineWindMode.value,
      windSpeed:Math.round(Math.max(0,Math.min(15,Number(worldState.ui.onlineWindSpeed?.value??0)||0))*10)/10,
      windDir:Math.max(0,Math.min(7,Math.round(Number(worldState.ui.onlineWindDir?.value??0)||0))),
      tuningSeconds:Math.max(0,Math.min(180,Math.round(Number(worldState.ui.onlineTuningTime?.value??30)||0))),
      collision:worldState.ui.onlineCollision?.value==='on',traffic:worldState.ui.onlineTraffic.value,
      ...(district && {districtScene:selectedDistrictRef,...districtChaseRules.roomSettings}),
      ...routeFields,
    };
    const {id,token,room,iceServers} = await onlineRequest(origin+ONLINE_API,{...entry,...details});
    const returnCampus = getActiveCampus();
    const rideSessionId = app.enterOnlineRoom();
    const remoteSkins = new Map();
    const state = cacheOnlineSkins(remoteSkins,room);
    onlineRoom = worldState.onlineRoom = session = {id,token,origin,ownedHost,hostLease,state,iceServers,url:origin+ONLINE_API+'/'+room.code,peers:new Map(),remoteSkins,
      hostAddresses:initialAddresses,rideSessionId,returnCampus,roomBike:worldState.race.bike,roomVehicle:worldState.race.vehicle,mapTransfer,
      roundReplays:new Map()};
    if (chaseReplayFormat(room.format)) setupDistrictReplay(session);
    subscribeOnline(session);
    if (!ownedHost) void loadOnlineHostInfo(session);
    await Promise.all([setOnlineCourse(session),syncOnlineClock(session)]);
    showOnlineMessage('');
  } catch (error) {
    if (session && onlineRoom===session) leaveOnline(true, session);
    else if (hostLease !== null) void desktopHost.release(hostLease);
    showOnlineMessage(error.message);
  } finally {
    onlineBusy = false;
    renderOnline();
  }
}

function leaveOnline(notify=true, session=onlineRoom) {
  if (!session || onlineRoom !== session) return;
  session.districtReplay?.leave();
  onlineRoom = worldState.onlineRoom = null;
  const cleanup = notify ? onlineCommand(session,{action:'leave'},true).catch(()=>{}) : Promise.resolve();
  if (session.hostLease !== null) void cleanup.finally(()=>desktopHost.release(session.hostLease, true));
  session.events?.close();
  session.remoteSkins.clear();
  for (const peer of session.peers.values()) peer.pc.close();
  const travel = worldState.hooks.getPendingCampus?.()?.online;
  if (travel?.session === session) {
    travel.reject(new Error('已退出房间。'));
    worldState.hooks.setPendingCampus?.(null);
  }
  app.exitOnlineRoom(session.rideSessionId);
  const activeCampus = getActiveCampus();
  const returnToLocalMap = roomMapNeedsRestore(activeCampus) || !mapDefinition(activeCampus);
  releaseRoomMapPackages({ preserveCampus: returnToLocalMap ? activeCampus : null });
  if (returnToLocalMap) app.returnToLocalMap(session.returnCampus);
  showOnlineMessage(session.ownedHost?'已关闭房间。':'已退出房间。');
  renderOnline();
}

async function onlineLobbyCommand(body) {
  if (!onlineRoom||onlineBusy) return;
  const session = onlineRoom;
  const checksRoute = (body.action==='ready' && body.ready) || body.action==='start' || body.action==='skipTuning';
  if (checksRoute && !hasOnlineCourse(session)) return;
  const route = session.state.route;
  onlineBusy = true;
  showOnlineMessage('');
  renderOnline();
  try {
    if (body.ready) await syncOnlineClock(session);
    if (checksRoute) {
      if (onlineRoom!==session || !hasOnlineCourse(session) || onlineRouteKey(route)!==session.routeKey) return;
      body = { ...body, routeCode:route.code, routeLayout:route.layout, mapRevision:route.mapRevision, mapHash:route.mapHash };
    } else if (body.action==='config' && body.route) {
      const routeFields = await hostedMapFields(body.route);
      if (onlineRoom!==session) return;
      body = { ...body, ...routeFields };
    }
    await onlineCommand(session,body);
  } catch (error) { showOnlineMessage(error.message); }
  finally { onlineBusy = false; renderOnline(); }
}

async function hostUpdateOnlineConfig(changes) {
  const session = onlineRoom;
  if (!session || session.id!==session.state.host || session.state.phase==='race') return;
  await onlineLobbyCommand({action:'config',...changes});
}

async function hostSelectOnlineCourse(campus,courseId,randomSeed=false) {
  const session = onlineRoom;
  if (!session || session.id!==session.state.host || session.state.phase==='race' || session.state.format===districtChaseRules.format) return;
  let event;
  if (randomSeed) {
    if (!hasOnlineSeed(campus)) return;
    const code = readSeedCode(Math.random().toString(36).slice(2,7).toUpperCase(), campus);
    event = makeSeedCourse(code,campus);
    worldState.seedCourses[campus] = event;
  } else {
    event = onlineCourseChoices(campus).find(c=>c.id===courseId) ?? coursesByCampus[campus][0];
  }
  await hostUpdateOnlineConfig({
    route:onlineRoutePayload(event),
  });
}

function getOnlineChaseSnapshot(now = performance.now()) {
  const session = onlineRoom;
  return session && isOnlineChaseRoom(session) && session.state.phase==='race'
    ? onlineChaseSnapshot(session, now)
    : null;
}

function getOnlineChaseView(now = performance.now()) {
  const session = onlineRoom;
  if (!session || !isOnlineChaseRoom(session) || session.state.phase!=='race' || !worldState.race?.rider) return null;
  if (!session.chasePingCache) session.chasePingCache = { lastAt: -Infinity, byId: new Map() };
  const view = evaluateOnlineChasePeers(session, worldState.race.rider.position, onlineRiderPoses(now), now, {
    landmarkAt: nearestCourierLandmark,
    pingCache: session.chasePingCache,
    district: session.district,
    query: worldState.race.worldQuery,
  });
  view.lockMs = view.catchCandidate && session.chaseLock?.id === view.catchCandidate.id ? session.chaseLock.heldMs : 0;
  return view;
}

function reachDistrictZone(session,snap,roundCommand,now) {
  if (!session.district || !snap?.active || snap.phase!=='race' || snap.role!=='runner' || snap.remainingMs<=0) return;
  const kind = session.state.round.chase.trigger ? 'exit' : 'trigger';
  if (session.districtZone?.kind!==kind) session.districtZone = null;
  if (!session.districtZone) {
    const [x,,z] = worldState.race.rider.position;
    const zone = districtChaseZoneAt(session.district.scene,x,z,kind);
    if (!zone) return;
    session.districtZone = {kind, sample:{zoneId:zone.id,x,z}, retryAt:now, sending:false};
  }
  const pending = session.districtZone;
  if (pending.sending || now<pending.retryAt) return;
  pending.sending = true;
  void onlineCommand(session,{action:'district-zone',...roundCommand,...pending.sample})
    .then(()=>{ pending.retryAt = Infinity; },()=>{ pending.retryAt = performance.now()+500; })
    .finally(()=>{ pending.sending = false; });
}

function sendPendingRetire(session, now) {
  const pending = session.pendingRetire;
  if (!pending || onlineRoom !== session || session.state.phase !== 'race') return;
  if (roundIdentity(session.state.round) !== pending.identity ||
      session.state.round?.results?.some(item => item.id === session.id)) {
    session.pendingRetire = null;
    return;
  }
  if (pending.acked || pending.inFlight || now < pending.nextAttemptAt) return;
  pending.inFlight = true;
  void onlineCommand(session, { action: 'retire', ...pending.roundCommand }).then(() => {
    if (session.pendingRetire === pending) {
      pending.inFlight = false;
      pending.acked = true;
    }
  }, error => {
    if (session.pendingRetire === pending) {
      pending.inFlight = false;
      pending.nextAttemptAt = now + 1000;
      if (onlineRoom === session && roundIdentity(session.state.round) === pending.identity && session.state.phase === 'race') {
        showOnlineMessage(error.message);
      }
    }
  });
}

function tickOnline(now) {
  const session = onlineRoom;
  if (session&&now>=(session.nextProbeAt??0)) {
    session.nextProbeAt = now+ONLINE_PROBE_INTERVAL;
    for (const peer of session.peers.values()) probeOnlinePeer(peer,now);
    updateOnlineLatency(session,now);
  }
  if (session?.state.phase==='tuning') updateOnlineTuningBanner(session,now);
  if (!session||!hasOnlineCourse(session)||!session.clockReady||session.state.phase!=='race' ||
      worldState.race.event!==session.course) return;
  const {round} = session.state;
  const identity = roundIdentity(round);
  const roundCommand = { round:round.number, roundId:round.id };
  const countdownAt = round.goAt-session.serverOffset-COUNTDOWN_TICKS*STEP_MS;
  if (now<countdownAt) return;
  if (session.startedRound!==identity) {
    if (app.isSettingsOpen()) app.closeSettings();
    worldState.ui.onlineDialog.close();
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
    if (isOnlineChaseRoom(session)) app.beginOnlineChaseRound(session.district);
    else app.beginTrial({ online:true });
    app.setPriorTimestamp(countdownAt);
  }
  if (session.retired) {
    if (session.pendingRetire?.identity === identity) sendPendingRetire(session, now);
    return;
  }
  session.districtReplay?.sample(now,session.serverOffset,worldState.race.rider.position);
  if (now-(app.getPriorTimestamp()??now)>3500 && (worldState.race.phase==='count'||worldState.race.phase==='race'||isOnlineChaseRoom(session))) {
    session.retired = true;
    worldState.race.abandon();
    session.pendingRetire = { identity, roundCommand, inFlight: false, acked: false, nextAttemptAt: now };
    showOnlineDialog();
    showOnlineMessage('页面暂停太久，本轮计为未完赛。');
    sendPendingRetire(session, now);
    return;
  }
  if (worldState.race.phase==='count'||worldState.race.phase==='race'||isOnlineChaseRoom(session)) sendOnlinePose(session,now);
  if (isOnlineChaseRoom(session)) {
    const view = getOnlineChaseView(now);
    const snap = view?.snap;
    if (view?.district) reachDistrictZone(session,snap,roundCommand,now);
    const cand = snap?.role==='hunter' && snap.phase==='race' && !snap.hunterLocked && snap.remainingMs>0 ? view?.catchCandidate : null;
    session.chaseLock = advanceOnlineChaseLock(session.chaseLock, cand ?? null, now);
    if (cand && session.chaseLock?.ready) {
      if (!session.tagSent?.has(cand.id)) {
        session.tagSent ??= new Set();
        session.tagSent.add(cand.id);
        if (!view.district) worldState.hooks.playSound?.('finish');
        void onlineCommand(session,{
          action:'tag', ...roundCommand, targetId:cand.id, ms:Math.max(1,Math.round(snap.elapsedMs)),
        }).then(()=>{ if (view.district && onlineRoom===session) worldState.hooks.playSound?.('finish'); })
          .catch(() => { if (roundIdentity(session.state.round)===identity) session.tagSent?.delete(cand.id); });
      }
    }
    return;
  }
  if (worldState.race.phase==='done'&&!session.reported) {
    session.reported = true;
    const ms = Math.round(worldState.race.elapsed);
    const replay = worldState.race.lastRun?.replayRecord;
    if (replay) session.roundReplays.set(round.id,replay);
    void onlineCommand(session,{action:'finish',...roundCommand,ms}).catch(error=>{
      if (onlineRoom!==session || session.state.phase!=='race'||roundIdentity(session.state.round)!==identity) return;
      showOnlineMessage(error.message);
      setTimeout(()=>{if(roundIdentity(session.state.round)===identity) session.reported=false;},2500);
    });
  }
}

function initOnline() {
  districtReplayUi = {
    recordingRow:document.getElementById('districtReplayRecordingRow'),
    recording:document.getElementById('districtReplayRecording'),
    archive:document.getElementById('districtReplayArchive'),
    list:document.getElementById('districtReplayList'),
    open:document.getElementById('districtReplayOpen'),
    current:document.getElementById('onlineCurrentReplay'),
  };
  const {recording,list,open,current} = districtReplayUi;
  try { recording.checked=getStorage()?.getItem(districtReplayRules.recordingKey)!=='off'; } catch {}
  recording.addEventListener('change',()=>{
    try { getStorage()?.setItem(districtReplayRules.recordingKey,recording.checked?'on':'off'); } catch {}
  });
  open.addEventListener('click',()=>openChaseReplay(list.value));
  current.addEventListener('click',()=>openChaseReplay(onlineRoom?.state.matchId));
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) onlineRoom?.districtReplay?.interrupt(); });
  document.addEventListener('freeze',()=>onlineRoom?.districtReplay?.interrupt());
  const params = new URLSearchParams(location.hash.slice(1));
  const invite = params.get('room');
  const host = params.get('host');
  if (/^[A-Z2-9]{8}$/.test(invite??'')) worldState.ui.onlineCodeInput.value = invite;
  if (host) worldState.ui.onlineHostInput.value = host;
  else if (!onlineSite()) worldState.ui.onlineHostInput.value = loadOnlineHost();
  worldState.ui.onlineHostInput.addEventListener('input',renderOnline);
  worldState.ui.onlineFormat.addEventListener('change',renderOnline);
  worldState.ui.onlineButton.addEventListener('click',showOnlineDialog);
  worldState.ui.onlineClose.addEventListener('click',()=>worldState.ui.onlineDialog.close());
  worldState.ui.onlineDialog.addEventListener('close',()=>{app.clearInput();if(!onlineRoom) app.setPriorTimestamp(undefined);app.focusStage();});
  worldState.ui.onlineCreate.addEventListener('click',()=>void joinOnline());
  worldState.ui.onlineJoinForm.addEventListener('submit',event=>{
    event.preventDefault();
    const code = worldState.ui.onlineCodeInput.value.trim().toUpperCase();
    if (!/^[A-Z2-9]{8}$/.test(code)) { showOnlineMessage('请输入 8 位房间码。'); return; }
    void joinOnline(code);
  });
  worldState.ui.onlineLobbyCampus.addEventListener('change',()=>{
    const campus = worldState.ui.onlineLobbyCampus.value;
    void hostSelectOnlineCourse(campus,coursesByCampus[campus][0].id,false);
  });
  worldState.ui.onlineLobbyCourse.addEventListener('change',()=>{
    void hostSelectOnlineCourse(worldState.ui.onlineLobbyCampus.value,worldState.ui.onlineLobbyCourse.value,false);
  });
  worldState.ui.onlineLobbySeed.addEventListener('click',()=>{
    void hostSelectOnlineCourse(worldState.ui.onlineLobbyCampus.value,null,true);
  });
  worldState.ui.onlineLobbyVehicle.addEventListener('change',()=>{
    void hostUpdateOnlineConfig({vehicleRule:worldState.ui.onlineLobbyVehicle.value});
  });
  worldState.ui.onlineLobbyWeather.addEventListener('change',()=>{
    void hostUpdateOnlineConfig({weather:worldState.ui.onlineLobbyWeather.value});
  });
  worldState.ui.onlineLobbyBudget.addEventListener('change',()=>void hostUpdateOnlineConfig({budget:worldState.ui.onlineLobbyBudget.value}));
  worldState.ui.onlineLobbyBlind.addEventListener('change',()=>void hostUpdateOnlineConfig({blind:worldState.ui.onlineLobbyBlind.value==='on'}));
  worldState.ui.onlineLobbyWindMode.addEventListener('change',()=>void hostUpdateOnlineConfig({windMode:worldState.ui.onlineLobbyWindMode.value}));
  worldState.ui.onlineLobbyTuning?.addEventListener('change',()=>{
    const clamped = Math.max(0,Math.min(180,Math.round(Number(worldState.ui.onlineLobbyTuning.value)||0)));
    worldState.ui.onlineLobbyTuning.value = String(clamped);
    void hostUpdateOnlineConfig({tuningSeconds:clamped});
  });
  worldState.ui.onlineLobbyTraffic.addEventListener('change',()=>{
    void hostUpdateOnlineConfig({traffic:knownTraffic(worldState.ui.onlineLobbyTraffic.value)});
  });
  worldState.ui.onlineLobbyCollision?.addEventListener('change',()=>{
    void hostUpdateOnlineConfig({collision:worldState.ui.onlineLobbyCollision.value==='on'});
  });
  worldState.ui.onlineLobbyWindSpeed?.addEventListener('change',()=>{
    const w = Math.round(Math.max(0,Math.min(15,Number(worldState.ui.onlineLobbyWindSpeed.value)||0))*10)/10;
    worldState.ui.onlineLobbyWindSpeed.value = String(w);
    void hostUpdateOnlineConfig({windSpeed:w});
  });
  worldState.ui.onlineLobbyWindDir?.addEventListener('change',()=>{
    const d = Math.max(0,Math.min(7,Math.round(Number(worldState.ui.onlineLobbyWindDir.value)||0)));
    worldState.ui.onlineLobbyWindDir.value = String(d);
    void hostUpdateOnlineConfig({windDir:d});
  });
  worldState.ui.onlineGarage.addEventListener('click',async()=>{
    if (!onlineRoom || onlineRoom.state.phase==='race') return;
    const self = onlineRoom.state.players.find(p=>p.id===onlineRoom.id);
    if (onlineRoom.state.phase==='tuning' && self?.ready) await onlineLobbyCommand({action:'ready',ready:false});
    worldState.ui.onlineDialog.close();
    app.openSettings('bike');
  });
  worldState.ui.onlineInvite.addEventListener('click',async()=>{
    const href = onlineInviteLink(onlineRoom);
    const copied = await copyOnlineText(href);
    showOnlineMessage(copied?'邀请链接已复制：'+href:'邀请链接 '+href);
  });
  worldState.ui.onlineReady.addEventListener('click',()=>void onlineLobbyCommand({action:'ready',
    ready:!onlineRoom.state.players.find(player=>player.id===onlineRoom.id)?.ready}));
  worldState.ui.onlineStart.addEventListener('click',()=>{
    const state = onlineRoom?.state;
    const rematch = state?.phase==='done' && state.format===districtChaseRules.format;
    void onlineLobbyCommand({action:rematch?'config':state?.phase==='tuning'?'skipTuning':'start'});
  });
  worldState.ui.settingsTuneReady?.addEventListener('click',async()=>{
    const session = onlineRoom;
    if (!session || session.state.phase!=='tuning' || onlineBusy) return;
    const self = session.state.players.find(p=>p.id===session.id);
    const nextReady = !self?.ready;
    if (nextReady) {
      await onlineCommand(session,{action:'profile',...onlineProfilePayload()}).catch(()=>{});
      const {over,illegal}=workshopBudget(worldState.race);
      if(over||(illegal&&session.state.budget!=='party')) {
        if(over) app.highlightBudgetParts();
        return;
      }
      app.closeSettings();
    }
    await onlineLobbyCommand({action:'ready',ready:nextReady});
  });
  worldState.ui.settingsTuneSkip?.addEventListener('click',()=>void onlineLobbyCommand({action:'skipTuning'}));
  worldState.ui.onlineLeave.addEventListener('click',()=>leaveOnline());
  window.addEventListener('pagehide',()=>{
    if (onlineRoom) {
      onlineRoom.remoteSkins.clear();
      void onlineCommand(onlineRoom,{action:'leave'},true).catch(()=>{});
      if (onlineRoom.ownedHost) void stopAppHost(true);
    }
    void flushLocalSave(true);
    onlineKeepalive?.close();
  });
  setTimeout(()=>void initOnlineApp(),0);
}

export function getOnlineRoom() {
  return onlineRoom;
}

export function getOnlineAppMode() {
  return onlineAppMode;
}

worldState.hooks.onlineRiderPoses = onlineRiderPoses;
worldState.hooks.onlineRoundBuild = onlineRoundBuild;

async function triggerOnlineChaseCloak() {
  const session = onlineRoom;
  if (!session || session.state.format !== 'chase' || session.state.phase !== 'race') return false;
  const snap = getOnlineChaseSnapshot();
  const round = session.state.round;
  if (!round || !snap?.active || snap.phase !== 'race' || snap.role !== 'runner' || snap.isCaught || snap.cloakCooldownMs > 0) {
    return false;
  }
  try {
    await onlineCommand(session, { action: 'chase-cloak', round: round.number, roundId: round.id });
    return true;
  } catch {
    return false;
  }
}

export {
  getDistrictReplayRecord,
  onlineRiderPoses, onlineRaceRank, onlineRoundBuild, syncOnlineProfile,
  showOnlineDialog, findOnlineCourse, setOnlineCourse, leaveOnline, tickOnline, initOnline,
  renderOnline, updateOnlineTuningBanner, getOnlineChaseSnapshot, getOnlineChaseView, triggerOnlineChaseCloak,
};
