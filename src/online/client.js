import { desktopInstallId } from '../core/browser-storage.js';
import { platform } from '../core/platform.js';
import { getActiveCampus, worldState } from '../core/state.js';
import { districtChaseRules } from '../data/modes.js';
import { mapDefinition } from '../data/maps.js';
import { setActiveWeather } from '../render/atmosphere.js';
import { applyRiderContactImpulse } from '../ride/rider-contact.js';
import { flushLocalSave, hydrateLocalSave } from '../ui/save-sync.js';
import { translate } from '../ui/language.js';
import { createDesktopHostLeases } from './desktop-host.js';
import { hostedMapFields, readMapTransferBody, verifyTransferredMap } from './map-package-transfer.js';
import { createOnlineRoomDialog, loadOnlineHost, onlineSite, saveOnlineHost } from './room-dialog.js';
import { normalizeOnlineHost } from './room-invite.js';
import { createOnlineRoomRulesForm } from './room-rules-ui.js';
import {
  createOnlineSessionEngine,
  findOnlineCourse,
  getOnlineChaseSnapshot as getOnlineChaseSnapshotSession,
  getOnlineChaseView as getOnlineChaseViewSession,
  onlinePlayerSkin,
  onlineRaceRank as onlineRaceRankSession,
  onlineRiderPoses as onlineRiderPosesSession,
  onlineRoundBuild as onlineRoundBuildSession,
} from './room-session.js';
import { releaseRoomMapPackages, roomMapNeedsRestore, selectRoomMapPackage } from '../world/map-packages.js';

let roomRulesForm;
let dialog;
let onlineRoom = worldState.onlineRoom = null;
let onlineAppMode = false;
let onlineKeepalive = null;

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
  returnToLocalMap: () => {},
  rebuildCourseHud: () => {},
  updateHud: () => {},
  highlightBudgetParts: () => {},
  timeLabel: ms => String(ms),
};

export function bindOnlineApp(callbacks) {
  app = { ...app, ...callbacks };
}

function onlineRequest(url, body, token, keepalive = false, read = response => response.json().catch(() => null)) {
  let resolved;
  try { resolved = new URL(url, location.href); }
  catch { return Promise.reject(new Error('无法连接联机服务。')); }
  if (location.protocol === 'https:' && resolved.protocol === 'http:') {
    return Promise.reject(new Error('此页不能连 HTTP 地址。请向房主索取 HTTPS 地址，或用桌面版「启动游戏.bat」。'));
  }
  const options = { cache: 'no-store', signal: AbortSignal.timeout(8000) };
  if (body) {
    Object.assign(options, {
      method: 'POST',
      keepalive,
      body: JSON.stringify(body),
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
    });
  }
  return fetch(resolved.href, options).catch(error => {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new Error('连接联机服务超时，请检查房主是否在线、防火墙放行或代理设置。');
    }
    const isLocal = ['127.0.0.1', 'localhost', '[::1]'].includes(resolved.hostname);
    throw new Error(isLocal
      ? '无法连接本机联机服务。请通过「启动游戏.bat」重启游戏，并检查代理是否绕过 127.0.0.1 或防火墙是否放行。'
      : '无法连接房主地址，请确认房主已开房、IP/端口正确，且未被防火墙或代理拦截。');
  }).then(async response => {
    const result = await read(response);
    if (!response.ok || !result) {
      if (result?.error) throw Object.assign(new Error(translate(result.error)), { status: response.status });
      if (resolved.origin === location.origin && !onlineAppMode && onlineSite() &&
          (response.status === 404 || response.status === 405 || !result)) {
        throw new Error('网页版不能建房。用桌面版「启动游戏.bat」建房，或填 HTTPS 房主地址加入。');
      }
      throw new Error('无法连接联机服务。');
    }
    return result;
  });
}

function stopAppHost(keepalive = false) {
  if (!onlineAppMode) return Promise.resolve();
  return fetch('/app/host/stop', { method: 'POST', keepalive, cache: 'no-store' }).catch(() => {});
}

const desktopHost = createDesktopHostLeases({
  start: () => onlineRequest('/app/host/start', {}),
  stop: stopAppHost,
});

const engine = createOnlineSessionEngine({
  transport: {
    request: onlineRequest,
    subscribe(url, { onOpen, onError, onRoom, onSignal }) {
      const events = new EventSource(url);
      events.onopen = onOpen;
      events.onerror = onError;
      events.addEventListener('room', event => onRoom(event.data));
      events.addEventListener('signal', event => onSignal(event.data));
      return events;
    },
    createPeerConnection: iceServers => new RTCPeerConnection({ iceServers }),
    async fetchMap(origin, code, route) {
      const query = new URLSearchParams({ code, map: route.campus, revision: route.mapRevision });
      const remote = await onlineRequest(origin + '/online/map-package?' + query, null, null, false, readMapTransferBody);
      return verifyTransferredMap(route, remote);
    },
    getHostedMapFields: hostedMapFields,
    selectRoomMapPackage,
    releaseRoomMapPackages,
    needsReturnToLocalMap: activeCampus => roomMapNeedsRestore(activeCampus) || !mapDefinition(activeCampus),
    releaseHostLease: (lease, keepalive = false) => desktopHost.release(lease, keepalive),
  },
  clock: {
    now: () => performance.now(),
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  },
  host: {
    getActiveCampus,
    getRace: () => worldState.race,
    getDriverProfile: () => worldState.driverProfile,
    getVehicleTunings: () => worldState.vehicleTunings,
    setActiveWeather,
    refreshBicycleModels: () => worldState.hooks.refreshBicycleModels?.(),
    applyContactImpulse: applyRiderContactImpulse,
    populateCoursePicker: () => app.populateCoursePicker(),
    selectCourse: event => app.selectCourse(event),
    setSeedCourse: (campus, course) => { worldState.seedCourses[campus] = course; },
    getPendingCampus: () => worldState.hooks.getPendingCampus?.(),
    setPendingCampus: request => worldState.hooks.setPendingCampus?.(request),
    enterOnlineRoom: () => app.enterOnlineRoom(),
    exitOnlineRoom: rideSessionId => app.exitOnlineRoom(rideSessionId),
    returnToLocalMap: campus => app.returnToLocalMap(campus),
    beginTrial: opts => app.beginTrial(opts),
    beginOnlineChaseRound: (district, build) => app.beginOnlineChaseRound(district, build),
    isSettingsOpen: () => app.isSettingsOpen(),
    openSettings: panel => app.openSettings(panel),
    closeSettings: () => app.closeSettings(),
    isOnlineDialogOpen: () => Boolean(worldState.ui?.onlineDialog?.open),
    closeOnlineDialog: () => worldState.ui?.onlineDialog?.close(),
    showOnlineDialog: () => showOnlineDialog(),
    getPriorTimestamp: () => app.getPriorTimestamp(),
    setPriorTimestamp: value => app.setPriorTimestamp(value),
    playSound: id => worldState.hooks.playSound?.(id),
    getDistrictRecordingEnabled: () => document.getElementById('districtReplayRecording')?.checked ?? true,
    translate,
    labelReplayEvent: event => translate({
      trigger: '区域已触发',
      escape: '撤离成功',
      catch: '拦截成功',
      timeout: '守到超时',
      retire: '骑手已退场',
    }[event.type] ?? event.type) + (event.zoneId ? ' ' + event.zoneId : ''),
    setActiveRoom(session) {
      onlineRoom = worldState.onlineRoom = session;
    },
    onStateChange: () => renderOnline(),
    onLatencyTick: (session, now) => dialog?.updateLatency(session, now),
    onTuningTick: (session, now) => dialog?.updateTuningBanner(session, now),
    onMessage: msg => dialog?.showMessage(msg),
  },
});

async function joinOnline(code, selectedCourse) {
  if (engine.getBusy() || engine.getRoom() || !window.RTCPeerConnection) return;
  if (!code && !platform.localServices) return;
  const creatingLocal = !code && onlineAppMode;
  let origin = '', ownedHost = false, initialAddresses = [], hostLease = null;
  if (!creatingLocal) {
    try {
      origin = code ? normalizeOnlineHost(worldState.ui.onlineHostInput.value) : '';
      if (!onlineAppMode && origin === location.origin) origin = '';
      if (!origin && (onlineAppMode || !onlineSite())) {
        throw new Error(code ? '请输入房主 IP 地址。' : '请通过「启动游戏.bat」打开游戏后再创建房间，或输入房主 IP 加入。');
      }
    } catch (error) {
      engine.setNotice(error.message);
      return;
    }
    if (origin) saveOnlineHost(worldState.ui.onlineHostInput.value);
  }
  try {
    const format = worldState.ui.onlineFormat.value;
    const district = format === districtChaseRules.format;
    const settings = code ? {} : district ? { ...roomRulesForm.readSky(), rideModeRule: worldState.ui.onlineRideModeRule.value } : roomRulesForm.read();
    if (creatingLocal) {
      const request = desktopHost.acquire();
      hostLease = request.lease;
      const started = await request.started;
      origin = started.localOrigin;
      ownedHost = true;
      initialAddresses = Array.isArray(started.addresses) ? started.addresses : [];
    }
    const { selectedScene, selectedRef } = dialog.selectedDistrictConfig();
    await engine.join({
      code,
      origin,
      ownedHost,
      initialAddresses,
      hostLease,
      format,
      rulesSettings: settings,
      selectedCourse,
      selectedDistrictScene: district ? selectedScene : null,
      selectedDistrictRef: district ? selectedRef : null,
    });
  } catch (error) {
    if (hostLease !== null && !engine.getRoom()) void desktopHost.release(hostLease);
    engine.setNotice(error.message);
  }
}

async function initOnlineApp() {
  if (!desktopInstallId || !onlineSite() || !['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) return;
  try {
    const response = await fetch('/app/status', { cache: 'no-store', signal: AbortSignal.timeout(6000) });
    if (!response.ok) return;
    const data = await response.json().catch(() => null);
    if (data?.app !== 'szu-litchi-loop' || data.instanceId !== desktopInstallId) return;
    onlineAppMode = true;
    onlineKeepalive = new EventSource('/app/keepalive');
    renderOnline();
    await hydrateLocalSave();
    if (!worldState.ui.onlineHostInput.value.trim()) worldState.ui.onlineHostInput.value = loadOnlineHost();
  } catch {}
}

function initOnline() {
  roomRulesForm = createOnlineRoomRulesForm(worldState.ui, changes => engine.hostUpdateConfig(changes));
  const districtReplayUi = {
    recordingRow: document.getElementById('districtReplayRecordingRow'),
    recording: document.getElementById('districtReplayRecording'),
    archive: document.getElementById('districtReplayArchive'),
    list: document.getElementById('districtReplayList'),
    open: document.getElementById('districtReplayOpen'),
    current: document.getElementById('onlineCurrentReplay'),
  };
  dialog = createOnlineRoomDialog({
    ui: worldState.ui,
    districtReplayUi,
    roomRulesForm,
    engine,
    getApp: () => app,
    isAppMode: () => onlineAppMode,
    onJoin: joinOnline,
  });
  dialog.bindEvents();
  window.addEventListener('pagehide', () => {
    const session = engine.getRoom();
    if (session) {
      session.remoteSkins.clear();
      void engine.command(session, { action: 'leave' }, true).catch(() => {});
      if (session.ownedHost) void stopAppHost(true);
    }
    void flushLocalSave(true);
    onlineKeepalive?.close();
  });
  return initOnlineApp();
}

export function getOnlineRoom() {
  return onlineRoom;
}

export function getOnlineAppMode() {
  return onlineAppMode;
}

function getDistrictReplayRecord(matchId) {
  return engine.getDistrictReplayRecord(matchId);
}

function onlineRiderPoses(now) {
  return onlineRiderPosesSession(engine.getRoom(), now);
}

function onlineRaceRank(now) {
  return onlineRaceRankSession(engine.getRoom(), worldState.race, worldState.driverProfile?.name ?? '', now);
}

function onlineRoundBuild() {
  return onlineRoundBuildSession(engine.getRoom(), worldState.race?.bike);
}

function syncOnlineProfile() {
  engine.syncProfile();
}

function showOnlineDialog() {
  dialog?.show();
}

function setOnlineCourse(session) {
  return engine.setOnlineCourse(session);
}

function leaveOnline(notify = true, session = engine.getRoom()) {
  engine.leave(notify, session);
}

function tickOnline(now) {
  engine.tick(now);
}

function renderOnline() {
  dialog?.render();
}

function updateOnlineTuningBanner(session, now = performance.now()) {
  dialog?.updateTuningBanner(session, now);
}

function getOnlineChaseSnapshot(now = performance.now()) {
  return getOnlineChaseSnapshotSession(engine.getRoom(), now);
}

function getOnlineChaseView(now = performance.now()) {
  return getOnlineChaseViewSession(engine.getRoom(), worldState.race?.rider, worldState.race?.worldQuery, now);
}

function triggerOnlineChaseCloak() {
  return engine.triggerChaseCloak();
}

worldState.hooks.onlineRiderPoses = onlineRiderPoses;
worldState.hooks.sendOnlineRiderContact = (id, x, z, now) => engine.sendRiderContact(id, x, z, now);
worldState.hooks.onlineRoundBuild = onlineRoundBuild;

export {
  onlinePlayerSkin,
  getDistrictReplayRecord,
  onlineRiderPoses, onlineRaceRank, onlineRoundBuild, syncOnlineProfile,
  showOnlineDialog, findOnlineCourse, setOnlineCourse, leaveOnline, tickOnline, initOnline,
  renderOnline, updateOnlineTuningBanner, getOnlineChaseSnapshot, getOnlineChaseView, triggerOnlineChaseCloak,
};
