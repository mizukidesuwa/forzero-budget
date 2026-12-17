import { getActiveCampus, getPreferences, getStorage, worldState } from '../core/state.js';
import { platform } from '../core/platform.js';
import { mapDefinition, mapDefinitions } from '../data/maps.js';
import { districtChaseRules, districtScene, districtScenes, districtSceneReference } from '../data/modes.js';
import { districtReplayRules } from '../data/district-replay.js';
import { rideModeNames, selectedRideMode } from '../data/ride-controls.js';
import { isOnlineChaseRoom, onlineChaseNextHunterId } from '../race/online-chase.js';
import { clockText } from '../data/weather.js';
import { knownWeather, weatherChoices } from '../render/atmosphere.js';
import { workshopBudget } from '../ride/budget.js';
import { tuning190 } from '../ride/tuning-rules.js';
import {
  brakeChoices, frameChoices, gearChoices, knownVehicle, sprintChoices,
  tyreChoices, vehicleChoices, vehicleTuningChoices,
} from '../ride/vehicles.js';
import { WIND_LABELS, knownWindMode } from '../world/environment.js';
import { coursesByCampus } from '../world/scene-builder.js';
import { knownTraffic } from '../world/traffic.js';
import { courseTitle, message, translate } from '../ui/language.js';
import { onlineNoticeLabel } from '../ui/presentation-text.js';
import { createRoomInvite } from './room-invite.js';
import {
  ONLINE_FORMAT, ONLINE_VEHICLE_RULE, hasOnlineCourse, onlineCourseChoices, onlineCourseFromCode, onlineDataLinks, onlineRoutePayload,
  onlinePeerLatency, onlinePlayerSkin, onlineTuningRemainingSec, onlineVehicleForSession,
  tuningRidersMissing,
} from './room-session.js';

const ONLINE_HOST_KEY = 'szu-litchi-online-host-1';

export function onlineSite() {
  return platform.localServices && /^https?:$/.test(location.protocol);
}

export function loadOnlineHost() {
  try { return getStorage()?.getItem(ONLINE_HOST_KEY) ?? ''; }
  catch { return ''; }
}

export function saveOnlineHost(value) {
  try {
    const trimmed = value.trim();
    if (trimmed) getStorage()?.setItem(ONLINE_HOST_KEY, trimmed);
    else getStorage()?.removeItem(ONLINE_HOST_KEY);
  } catch {}
}

function roomBudgetLabel(state) {
  const limit = tuning190.currentRoomBudget(state);
  const rule = tuning190.roomBudgetSelection(state);
  if (limit !== null) {
    return state.tuning || state.phase === 'race'
      ? message`本轮预算上限 ¥${limit}`
      : message`预算 ¥${limit}`;
  }
  if (rule.mode === 'random') return message`每轮随机 ¥${rule.min}–¥${rule.max}`;
  return translate('不限预算');
}

function playerGearSummary(player, rule) {
  const vehicle = rule === 'any' ? knownVehicle(player.vehicle) : knownVehicle(rule);
  if (vehicle !== 'bike') {
    const slots = vehicleTuningChoices[vehicle];
    const parts = player.tuning;
    const vehicleLabel = translate(vehicleChoices[vehicle].name);
    if (!slots || !parts) return vehicleLabel;
    const labels = slots.map(s => s.options[parts[s.key]]?.name).filter(Boolean).map(translate);
    return labels.length ? vehicleLabel + ' ' + labels.join('/') : vehicleLabel;
  }
  const b = player.bike;
  if (!b) return translate('标准自行车');
  const tags = [tyreChoices[b.tyres]?.name ?? '均衡胎', gearChoices[b.gears]?.name ?? '标准齿比', brakeChoices[b.brakes]?.name ?? '均衡刹车'];
  if (b.frame && b.frame !== 'stock' && frameChoices[b.frame]) tags.push(frameChoices[b.frame].name);
  if (b.sprint && b.sprint !== 'stock' && sprintChoices[b.sprint]) tags.push(sprintChoices[b.sprint].name);
  return tags.map(translate).join('/');
}

/**
 * Thin browser DOM adapter for the online lobby dialog, tuning banner, and district replay archive.
 */
export function createOnlineRoomDialog({ ui, districtReplayUi, roomRulesForm, engine, getApp, isAppMode, onJoin }) {
  let lastRoom, lastRoute, routeChanged = false;
  const showInvite = createRoomInvite(ui);
  const canHost = () => isAppMode() || (onlineSite() && !location.hostname.endsWith('.github.io'));

  function selectTab(join) {
    ui.onlineCreatePanel.hidden = join;
    ui.onlineJoinForm.hidden = !join;
    ui.onlineCreateTab.setAttribute('aria-pressed', String(!join));
    ui.onlineJoinTab.setAttribute('aria-pressed', String(join));
  }

  function toggleRoute(open) {
    ui.onlineLobbyRoute.hidden = !open;
    ui.onlineChangeRoute.setAttribute('aria-expanded', String(open));
  }

  function showMessage(msg) {
    getApp().setText(ui.onlineStatus, onlineNoticeLabel(msg));
  }

  function updateLatency(session, now) {
    ui.onlineLatency.hidden = !session;
    if (!session) return;
    const measured = [];
    for (const label of ui.onlinePlayers.querySelectorAll('[data-latency-peer]')) {
      const id = label.dataset.latencyPeer;
      const ms = onlinePeerLatency(session.peers.get(id), now);
      if (ms !== null) measured.push(ms);
      getApp().setText(label, ms === null ? '延迟 —' : message`延迟 ${ms} ms`);
    }
    getApp().setText(ui.onlineLatency, measured.length ? message`延迟 ${Math.max(...measured)} ms` : '延迟 —');
    ui.onlineLatency.title = translate('已测骑手的最高往返延迟');
  }

  function addReplayButton(parent, label, open) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'action';
    button.textContent = translate(label);
    button.addEventListener('click', open);
    parent.append(' ', button);
  }

  function openChaseReplay(matchId, initialMs) {
    const record = engine.getDistrictReplayRecord(matchId);
    if (!record || !worldState.hooks.openReplayRecord) return;
    const { result } = record;
    const status = translate(result.status === 'unconfirmed' ? '赛果未确认' : result.endReason === 'retired' ? '提前退房' : '已结算');
    const points = result.standing.map(player => message`${player.name} ${player.points} 分`).join(' / ');
    const names = new Map(record.participants.map(({ participantId, name }) => [participantId, name]));
    const rounds = result.rounds.map(({ id, number, results }) => {
      const segment = record.segments.find(item => item.segmentId === id);
      const roles = Object.entries(segment?.roles ?? {}).map(([participantId, role]) =>
        `${names.get(participantId) ?? participantId} ${translate(role === 'hunter' ? '捉人者' : '逃跑者')}`);
      const winner = results.find(row => row.won && Number.isFinite(row.ms));
      if (winner) roles.push(`${names.get(winner.id) ?? translate('已退出骑手')} ${getApp().timeLabel(winner.ms)}`);
      return message`第 ${number} 轮 ${roles.join(' / ')}`;
    });
    worldState.hooks.openReplayRecord(record, { initialMs, description: [status, points, ...rounds].filter(Boolean).join(' ') });
  }

  function renderStandings(session) {
    const { state } = session;
    ui.onlineRounds.replaceChildren();
    ui.onlineStanding.replaceChildren();
    const rows = [...state.history];
    if (state.phase === 'race') rows.push(state.round);
    const names = new Map([...state.standing, ...state.players].map(({ id, name }) => [id, name]));
    for (const round of rows) {
      const line = document.createElement('li');
      let summary;
      if (state.format === districtChaseRules.format && round.chase) {
        const winner = round.results.find(result => result.won);
        if (winner) {
          const reason = { escaped: '撤离成功', caught: '拦截成功', timeout: '守到超时', retired: '对手已退场' }[round.chase.settledReason];
          const exitId = round.chase.exit?.id;
          const outcome = exitId ? message`从 ${exitId} 出口撤离` : translate(reason);
          summary = `${names.get(winner.id) ?? translate('已退出骑手')} ${outcome}`;
        }
      } else if (state.format === 'chase' && round.chase) {
        const caughtCount = Object.keys(round.chase.caught ?? {}).length;
        summary = round.results.map(item => {
          const who = names.get(item.id) ?? translate('已退出骑手');
          if (item.role === 'hunter' || item.id === round.chase.hunterId) {
            return `${who} (${translate('捉人')}) ${round.chase.settledReason === 'sweep' && caughtCount ? getApp().timeLabel(item.ms) : translate('未能全捉')}`;
          }
          if (item.retired) return `${who} ${translate('已退场')}`;
          if (item.survived) return `${who} ${translate('逃脱')}`;
          if (item.caughtAt !== undefined && item.caughtAt !== null) return `${who} ${translate('被捕')} ${getApp().timeLabel(item.caughtAt)}`;
          return `${who} ${translate('逃跑中')}`;
        }).join(' / ');
      } else {
        const results = [...round.results].sort((a, b) => (a.ms ?? Infinity) - (b.ms ?? Infinity));
        summary = results.map(({ id, ms }) =>
          (names.get(id) ?? translate('已退出骑手')) + ' ' + (ms === null ? translate('未完赛') : getApp().timeLabel(ms))).join(' / ');
      }
      line.textContent = message`第 ${round.number} 轮 ${summary || translate('骑行中')}`;
      if (state.phase !== 'race') {
        const local = session.roundReplays.get(round.id);
        const replay = engine.getDistrictReplayRecord(state.matchId);
        const segment = replay?.segments.find(item => item.segmentId === round.id);
        if (local || segment?.tracks.length) {
          addReplayButton(line, '回看本轮走线', () => local ? worldState.hooks.openReplayRecord?.(local)
            : openChaseReplay(state.matchId, segment.startMs));
        }
        const capture = segment?.markers.find(marker => marker.type === 'catch');
        if (capture) addReplayButton(line, '抓捕瞬间', () => openChaseReplay(state.matchId, capture.tMs));
      }
      ui.onlineRounds.append(line);
    }
    for (const player of state.standing) {
      const row = document.createElement('li');
      const name = state.winners.includes(player.id)
        ? (state.winners.length > 1 ? message`平局 ${player.name}` : message`冠军 ${player.name}`)
        : player.name;
      row.textContent = message`${name} ${player.wins} 胜 ${player.points} 分`;
      ui.onlineStanding.append(row);
    }
    ui.onlineRounds.hidden = !rows.length;
    ui.onlineStanding.hidden = !state.standing.length;
  }

  function renderDistrictReplay(session) {
    if (!districtReplayUi) return;
    const { recordingRow, recording, archive, list, current } = districtReplayUi;
    const phase = session?.state.phase;
    const inProgress = phase === 'race' || phase === 'between' || phase === 'tuning';
    const format = session?.state.format ?? ui.onlineFormat.value;
    recordingRow.hidden = (!session && !ui.onlineJoinForm.hidden) || !(format === 'chase' || format === districtChaseRules.format);
    recording.disabled = inProgress;
    const records = engine.listDistrictReplays();
    archive.hidden = !records.length || inProgress;
    current.hidden = phase !== 'done' || !engine.hasDistrictReplay(session?.state.matchId);
    if (archive.hidden) return;
    const selected = list.value;
    list.replaceChildren(...records.reverse().map(record => {
      const option = document.createElement('option');
      option.value = record.matchId;
      const names = record.participants.map(participant => participant.name).join(' / ');
      const status = translate(record.result.status === 'unconfirmed' ? '赛果未确认' : record.result.endReason === 'retired' ? '提前退房' : '已结算');
      option.textContent = names + ' ' + status + ' ' + record.matchId.slice(-6);
      return option;
    }));
    if (engine.hasDistrictReplay(selected)) list.value = selected;
  }

  function populateDistrictScenes() {
    const select = ui.onlineDistrictScene;
    if (!select) return;
    const scenes = districtScenes();
    const names = scenes.map(scene => translate(mapDefinition(scene.mapId, scene.mapRevision).display.name));
    if (select.options.length === scenes.length && scenes.every((scene, i) =>
      select.options[i].value === scene.sceneId && select.options[i].textContent === names[i])) return;
    const selected = select.value;
    select.replaceChildren(...scenes.map((scene, i) => new Option(names[i], scene.sceneId)));
    select.value = scenes.some(scene => scene.sceneId === selected) ? selected : districtScene().sceneId;
  }

  function populateLobbyMaps(campus) {
    const select = ui.onlineLobbyCampus;
    const choices = mapDefinitions().filter(map => map.online.length && coursesByCampus[map.id]);
    const labels = choices.map(map => translate(map.display.name));
    if (select.options.length !== choices.length || choices.some((map, i) =>
      select.options[i].value !== map.id || select.options[i].textContent !== labels[i])) {
      select.replaceChildren(...choices.map((map, i) => new Option(labels[i], map.id)));
    }
    if (select.value !== campus) select.value = campus;
  }

  let setupCourse = null;

  function populateLobbyCourses(campus, current) {
    ui.onlineLobbyCourse.replaceChildren();
    const choices = onlineCourseChoices(campus);
    if (current && !choices.some(event => event.id === current.id)) choices.push(current);
    for (const event of choices) {
      const opt = document.createElement('option');
      opt.value = event.id;
      opt.textContent = courseTitle(current?.id === event.id ? current : event);
      ui.onlineLobbyCourse.append(opt);
    }
    if (current) ui.onlineLobbyCourse.value = current.id;
  }

  function showRouteFields(session, editable, busy, random) {
    const fields = ui.onlineRouteFields;
    ui.onlineChangeRoute.hidden = !session || !editable;
    if (!editable) toggleRoute(false);
    if (fields.parentElement !== (session ? ui.onlineLobbyRoute : ui.onlineCreatePanel)) {
      if (session) ui.onlineLobbyRoute.append(fields);
      else ui.onlineSetupRules.before(fields);
      ui.onlineRouteCode.value = '';
      setupCourse = null;
    }
    fields.hidden = !editable;
    if (!editable) return;
    if (!session && !setupCourse) {
      const event = worldState.race.event;
      const choices = onlineCourseChoices(event.campus);
      setupCourse = choices.some(item => item.id === event.id) ? event : choices[0];
    }
    const current = session ? (hasOnlineCourse(session) ? session.course : null) : setupCourse;
    const campus = session?.state.route?.campus ?? current?.campus ?? getActiveCampus();
    populateLobbyMaps(campus);
    populateLobbyCourses(campus, current);
    ui.onlineLobbyCourse.parentElement.hidden = ui.onlineRouteCode.parentElement.hidden = random;
    ui.onlineLobbySeed.hidden = !session || !mapDefinition(campus)?.online.includes('seed');
    for (const control of fields.querySelectorAll('select,input,button')) control.disabled = busy || !current;
  }

  function importRoute() {
    try {
      const course = onlineCourseFromCode(ui.onlineRouteCode.value);
      ui.onlineRouteCode.value = '';
      if (engine.getRoom()) void engine.hostUpdateConfig({ route: onlineRoutePayload(course) });
      else {
        setupCourse = course;
        engine.setNotice('路线代码已选中。');
        render();
      }
      return true;
    } catch (error) {
      engine.setNotice(error.message);
      ui.onlineRouteCode.focus();
      return false;
    }
  }

  function updateTuningBanner(session, now = performance.now()) {
    const busy = engine.getBusy();
    const tuning = session?.state.phase === 'tuning';
    const ridersMissing = tuningRidersMissing(session?.state);
    const rem = onlineTuningRemainingSec(session, now);
    const readyCount = session ? session.state.players.filter(p => p.online && p.ready).length : 0;
    const onlineCount = session ? session.state.players.filter(p => p.online).length : 0;
    const self = session?.state.players.find(p => p.id === session.id);
    const isHost = Boolean(session && session.id === session.state.host);
    const problem = tuning ? session.state.budgetProblems?.find(item => item.id === session.id) : null;
    const clock = ridersMissing ? translate('等待骑手重连') : message`改车倒计时 ${rem ?? 0}s`;
    const warning = problem ? ' ' + onlineNoticeLabel(problem.reason) : '';
    const label = tuning ? message`${roomBudgetLabel(session.state)} ${clock} 已完成 ${readyCount}/${onlineCount}${warning}` : '';
    if (tuning && rem === 0) ui.onlineReady.disabled = true;
    if (ui.onlineTuningBanner) {
      ui.onlineTuningBanner.hidden = !tuning;
      if (tuning) getApp().setText(ui.onlineTuningBanner, label + ' ' + translate(self?.ready ? '已确认配装' : '超时未确认则用原厂配装'));
    }
    if (ui.settingsTuneBar) {
      ui.settingsTuneBar.hidden = !tuning;
      if (tuning) {
        getApp().setText(ui.settingsTuneText, self?.ready ? label : label + ' ' + translate('超时未确认则用原厂配装'));
        getApp().setText(ui.settingsTuneReady, self?.ready ? '继续改装' : '完成改装');
        ui.settingsTuneReady.disabled = busy || rem === 0;
        ui.settingsTuneSkip.hidden = !isHost;
        ui.settingsTuneSkip.disabled = busy || ridersMissing;
      }
    }
  }

  function render() {
    const session = engine.getRoom();
    const busy = engine.getBusy();
    const notice = engine.getNotice();
    const onlineAppMode = isAppMode();
    const state = session?.state;
    const format = state?.format ?? ui.onlineFormat.value;
    const district = format === districtChaseRules.format;
    const isHost = Boolean(state && session.id === state.host);
    const canConfig = isHost && state.phase !== 'race' && state.phase !== 'tuning' && (!district || state.phase==='lobby');
    roomRulesForm?.show(state, { busy, hostEdits: canConfig, district, allRound: format === 'triathlon' });
    renderDistrictReplay(session);
    if (notice) showMessage(notice);
    ui.onlineLobby.hidden = !session;
    ui.onlineSetup.hidden = Boolean(session);
    const hasHost = Boolean(ui.onlineHostInput.value.trim());
    const isStaticPages = !platform.localServices || location.hostname.endsWith('.github.io');
    const canCreate = canHost();
    if (lastRoom !== session || lastRoute?.code !== state?.route?.code) {
      routeChanged = Boolean(session && lastRoom === session && ['lobby','between'].includes(state.phase));
      if (lastRoom !== session) {
        ui.onlineHostControls.open = ui.onlineReadOnly.open = false;
        if (session) ui.onlineActions.before(ui.onlineStatus);
        else ui.onlineSetup.after(ui.onlineStatus);
        ui.onlineDialog.scrollTop = 0;
      }
      // A map change picks its first course. Keep the picker open for the next choice.
      if (lastRoom !== session || lastRoute?.campus === state?.route?.campus) toggleRoute(false);
      lastRoom = session;
      lastRoute = state?.route;
    }
    getApp().setText(ui.onlineHeading, session ? '联机大厅' : '联机骑行');
    ui.onlineCreateTab.disabled = busy || !canCreate;
    showInvite(session);
    ui.onlineJoinTab.disabled = busy;
    showRouteFields(session, !district && (session ? canConfig : canCreate), busy, !session && format === 'random');
    const canJoin = hasHost || (onlineSite() && !onlineAppMode && !isStaticPages);
    ui.onlineCreate.disabled = busy || !canCreate || !window.RTCPeerConnection;
    ui.onlineCreate.title = !canCreate
      ? translate(isStaticPages
        ? '网页版不能建房。用桌面版「启动游戏.bat」建房，或填 HTTPS 房主地址加入。'
        : '离线网页模式无法在本机建房。请下载内置 Node.js 的 Windows 完整版并通过「启动游戏.bat」打开（或安装 Node.js 22+）。')
      : '';
    ui.onlineJoin.disabled = busy || !canJoin || !window.RTCPeerConnection;
    ui.onlineHostInput.disabled = busy;
    ui.onlineLeave.disabled = busy;
    if (!session) {
      ui.onlinePlayers.replaceChildren();
      ui.onlineHostHint.hidden = true;
      ui.onlineHostControls.hidden = true;
      if (district) populateDistrictScenes();
      ui.onlineDistrictHelp.hidden = !district;
      if (ui.onlineDistrictRow) ui.onlineDistrictRow.hidden = !district;
      updateTuningBanner(null);
      updateLatency(null, performance.now());
      return;
    }
    const self = state.players.find(player => player.id === session.id);
    const waiting = state.phase === 'lobby' || state.phase === 'between';
    const tuning = state.phase === 'tuning';
    const ridersMissing = tuningRidersMissing(state);
    const linked = onlineDataLinks(session);
    const rule = state.vehicleRule ?? 'bike';
    const weather = knownWeather(state.weather);
    const venue = session.course ? courseTitle(session.course) : translate('载入赛道');
    const time=state.sky ? clockText(state.sky.minute)+' '+(state.sky.period==='fixed'?translate('固定时刻'):state.sky.period+' min')+' · ' : '';
    const mapName = mapDefinition(state.route?.campus)?.display.name;
    getApp().setText(ui.onlineTitle, [mapName && translate(mapName), venue].filter(Boolean).join(' · '));
    getApp().setText(ui.onlineFormatInfo, [translate(ONLINE_FORMAT[state.format]), translate(ONLINE_VEHICLE_RULE[rule]),
      time + translate(state.sky && weather==='day'?'晴天':weatherChoices[weather].name)].join(' · '));
    getApp().setText(ui.onlineCode, state.code);
    const activeVeh = onlineVehicleForSession(session);
    getApp().setText(ui.onlineMyVehicle, translate(vehicleChoices[activeVeh].name));
    const { tyres, gears, brakes } = worldState.race.bike;
    const wSpd = state.windSpeed ?? 0;
    const wLabel = wSpd > 0 ? `${translate(WIND_LABELS[state.windDir ?? 0] || '风')} ${Number(wSpd).toFixed(1)}m/s` : translate('无风');
    const traffic = translate({ off: '关闭', sparse: '稀疏', standard: '标准', rush: '高峰' }[knownTraffic(state.traffic)]);
    const collision = translate(state.collision ? '开' : '关');
    const vehicleRules = message`改车 ${state.tuningSeconds ?? 0}s ${roomBudgetLabel(state)} ${translate(tuning190.roomAllowsIllegal(state) ? '允许违禁配件' : '禁止违禁配件')}`;
    const mode = selectedRideMode(getPreferences(), state.rideModeRule);
    ui.onlinePersonalRideMode.value = mode;
    ui.onlinePersonalRideMode.disabled = busy || state.rideModeRule !== 'free' || state.phase === 'race';
    const handling = translate(rideModeNames[mode]);
    const modeLabel = translate(state.rideModeRule === 'free' ? '玩家自选' : '房主指定') + ' · ' + handling;
    const ruleTags = modeLabel + '  ' + message`${vehicleRules} 车流 ${traffic} 碰撞箱 ${collision} ${wLabel} ${translate(knownWindMode(state.windMode) === 'steady' ? '恒定' : '阵风')}`;
    if (district) {
      getApp().setText(ui.onlineBike, modeLabel + '  ' + translate('跑者过任一触发区后任选出口撤离。第二轮换边。'));
    } else if (state.format === 'triathlon') {
      const rotation = state.vehicleRotation ?? ['bike', 'chair', 'trail'];
      const total = state.roundsTotal ?? rotation.length;
      const step = Math.min(total, state.history.length + (state.phase === 'done' ? 0 : 1));
      const names = rotation.map(vehicle => translate(ONLINE_VEHICLE_RULE[vehicle])).join(' → ');
      getApp().setText(ui.onlineBike, message`${translate(ONLINE_FORMAT[state.format])} 第 ${Math.max(1, step)}/${total} 轮（${translate(vehicleChoices[activeVeh].name)}） ${names} ${ruleTags}`);
    } else {
      const build = activeVeh === 'bike'
        ? [tyreChoices[tyres].name, gearChoices[gears].name, brakeChoices[brakes].name].map(translate).join(' / ')
        : translate(vehicleChoices[activeVeh].name);
      getApp().setText(ui.onlineBike, message`${translate(ONLINE_VEHICLE_RULE[rule])} 我的配置：${build} ${ruleTags}`);
    }

    ui.onlineHostControls.hidden = !canConfig;
    ui.onlineReadOnly.hidden = canConfig;
    const info = canConfig ? ui.onlineHostControls : ui.onlineReadOnly;
    if (ui.onlineRuleSummary.parentElement !== info) info.append(ui.onlineRuleSummary);

    const nextHunterId = isOnlineChaseRoom(session) ? onlineChaseNextHunterId(state) : null;
    const capacity = district ? districtChaseRules.players : 4;
    getApp().setText(ui.onlineMemberCount, state.players.length + ' / ' + capacity);
    const expanded = new Set([...ui.onlinePlayers.querySelectorAll('details[open]')].map(item => item.dataset.rider));
    const roster = state.players.map(player => {
      const row = document.createElement('li');
      const peer = session.peers.get(player.id);
      const connected = player === self || (peer?.pc.connectionState === 'connected' && peer.channel?.readyState === 'open');
      const readyLabel = !player.online ? '重连中' : !connected ? '建连中' :
        tuning ? (player.ready ? '改装完成' : '改装中') :
        waiting ? (player.ready ? '已准备' : '未准备') : '已连接';
      const chaseRoleLabel = nextHunterId ? (player.id === nextHunterId ? '捉人者' : '逃跑者') : '';
      const skinLabel = player.skinId && player.skinId !== 'default'
        ? message`皮肤：${onlinePlayerSkin(session.remoteSkins, player)?.label || player.skinId}` : '';
      const locked = state.phase === 'race' ? state.round?.builds?.[player.id] : null;
      const display = locked ? { ...player, vehicle: locked.vehicle, bike: locked.parts, tuning: locked.parts } : player;
      const name = document.createElement('span');
      name.className = 'online-name';
      name.textContent = player.name + (player === self ? translate('（你）') : '');
      const roles = document.createElement('small');
      roles.textContent = [player.id === state.host && translate('房主'), chaseRoleLabel && translate(chaseRoleLabel)].filter(Boolean).join(' · ');
      name.append(roles);
      const gear = document.createElement('details');
      gear.className = 'online-gear';
      gear.dataset.rider = player.id;
      gear.open = expanded.has(player.id);
      const vehicle = document.createElement('summary');
      vehicle.textContent = translate(vehicleChoices[knownVehicle(rule === 'any' ? display.vehicle : rule)].name);
      gear.append(vehicle, [playerGearSummary(display, rule), skinLabel].filter(Boolean).join(' · '));
      row.append(name, gear);
      if (player !== self) {
        const label = document.createElement('span');
        label.className = 'online-peer-latency';
        label.dataset.latencyPeer = player.id;
        row.append(label);
      }
      const status = document.createElement('span');
      status.className = 'online-state';
      if (player.online && connected && (waiting || tuning)) {
        status.classList.toggle('ready', player.ready);
        status.classList.toggle('tuning', tuning && !player.ready);
      }
      status.textContent = translate(readyLabel);
      row.append(status);
      return row;
    });
    if (state.phase === 'lobby' && roster.length < capacity) {
      const vacancy = document.createElement('li');
      vacancy.className = 'online-vacancy';
      vacancy.textContent = translate('等待玩家加入');
      roster.push(vacancy);
    }
    ui.onlinePlayers.replaceChildren(...roster);
    updateLatency(session, performance.now());
    ui.onlineReady.hidden = !(waiting || tuning);
    ui.onlineReady.disabled = busy || !hasOnlineCourse(session) || !session.clockReady || (tuning && onlineTuningRemainingSec(session) === 0) ||
      (waiting && !self?.ready && (state.players.length < 2 || linked !== state.players.length - 1));
    getApp().setText(ui.onlineReady, tuning ? (self?.ready ? '继续改装' : '完成改装') : (self?.ready ? '取消准备' : '准备'));
    const rematch = district && state.phase === 'done';
    ui.onlineStart.hidden = !(waiting || tuning || rematch) || !isHost;
    getApp().setText(ui.onlineStart, rematch ? '再开一场' : tuning ? '立即发车' : '发车');
    ui.onlineStart.disabled = busy || !hasOnlineCourse(session) || ridersMissing ||
      (rematch && (state.players.length !== districtChaseRules.players || !state.players.every(player => player.online))) ||
      (waiting && (state.players.length < 2 || !state.players.every(player => player.online && player.ready) || linked !== state.players.length - 1));
    ui.onlineGarage.hidden = state.phase === 'race';
    ui.onlineGarage.disabled = busy || (waiting && Boolean(self?.ready));
    ui.onlineInvite.hidden = state.phase !== 'lobby';
    ui.onlineInvite.classList.toggle('primary', state.players.length === 1);
    ui.onlineReady.classList.toggle('primary', !self?.ready && !ui.onlineReady.disabled);
    ui.onlineStart.classList.toggle('primary', !ui.onlineStart.disabled);
    const pending = state.players.filter(p => !p.ready);
    if (!waiting || self?.ready) routeChanged = false;
    const count = message`已准备 ${state.players.length - pending.length}/${state.players.length}`;
    const reason = !pending.length ? translate(isHost ? '全员已准备，可以发车。' : '等待房主发车。') :
      self?.ready ? message`等待 ${pending.map(player => player.name).join(' / ')} 准备` : '';
    const readyToCheck = hasOnlineCourse(session) && session.clockReady && state.players.length > 1 &&
      linked === state.players.length - 1 && state.players.every(player => player.online);
    getApp().setText(ui.onlineProgress, waiting ? [count, routeChanged ? translate('赛道已更换，请重新准备。') :
      readyToCheck && reason].filter(Boolean).join(' · ') : '');
    renderStandings(session);
    updateTuningBanner(session, performance.now());
    if (notice) return;
    const guidance = !session.course ? '正在载入房间赛道…' : !session.clockReady ? '正在同步发车时钟…' : state.phase === 'done' ?
      (district ? '两轮已结束。' : state.winners.length ? '比赛结束。房主可切换赛道开始下一局。' : '比赛结束，暂无完赛骑手。') :
      tuning ? (ridersMissing ? '等待骑手重连后再发车。' : '去车库改装，全员完成后自动发车。') :
      state.phase === 'race' ? '本轮进行中。' : state.players.length < 2 ? '复制邀请链接或把房主地址发给好友。' :
      linked !== state.players.length - 1 ? '正在建立骑手间连接…' : district && state.phase === 'between' ? '双方交换角色，准备后开始下一轮。' :
      self?.ready || routeChanged ? '' : '准备前可改车。';
    getApp().setText(ui.onlineStatus, guidance);
  }

  function show() {
    const app = getApp();
    if (!app.isReady() || app.isSettingsOpen() || ui.seedDialog.open || ui.friendDialog.open || ui.onlineDialog.open) return;
    const { phase } = worldState.race;
    const session = engine.getRoom();
    if (!session && (worldState.hooks.getPendingCampus?.() || phase === 'race' || phase === 'count')) return;
    app.clearInput();
    if (!session) {
      setupCourse = null;
      selectTab(!canHost() || Boolean(ui.onlineCodeInput.value));
      ui.onlineRouteCode.value = '';
      app.setPriorTimestamp(undefined);
      roomRulesForm.showSky(getPreferences());
      ui.onlineWindMode.value = knownWindMode(getPreferences().windMode);
      if (ui.onlineWindSpeed) ui.onlineWindSpeed.value = String(getPreferences().windSpeed ?? 0);
      if (ui.onlineWindDir) ui.onlineWindDir.value = String(getPreferences().windDir ?? 0);
    }
    engine.setNotice('');
    showMessage('');
    if (!window.RTCPeerConnection) engine.setNotice('这个浏览器无法建立 WebRTC 连接。');
    else if (!session && !isAppMode() && (!platform.localServices || location.hostname.endsWith('.github.io'))) {
      engine.setNotice('网页版不能建房。用桌面版「启动游戏.bat」建房，或填 HTTPS 房主地址加入。');
    } else if (!session && !isAppMode() && !onlineSite()) {
      engine.setNotice('当前为离线网页模式，无法在本机建房。请通过「启动游戏.bat」打开游戏（Windows 完整版已内置 Node.js，或自备 Node.js 22+）；若要加入好友，请填入房主 IP 和房间码。');
    }
    render();
    ui.onlineDialog.showModal();
    if (!session && !ui.onlineJoinForm.hidden && ui.onlineCodeInput.value) ui.onlineJoin.focus({preventScroll:true});
  }

  function bindEvents() {
    const { recording, list, open, current } = districtReplayUi;
    try { recording.checked = getStorage()?.getItem(districtReplayRules.recordingKey) !== 'off'; } catch {}
    recording.addEventListener('change', () => {
      try { getStorage()?.setItem(districtReplayRules.recordingKey, recording.checked ? 'on' : 'off'); } catch {}
    });
    open.addEventListener('click', () => openChaseReplay(list.value));
    current.addEventListener('click', () => openChaseReplay(engine.getRoom()?.state.matchId));
    document.addEventListener('visibilitychange', () => { if (document.hidden) engine.interruptReplay(); });
    document.addEventListener('freeze', () => engine.interruptReplay());
    const params = new URLSearchParams(location.hash.slice(1));
    const invite = params.get('room');
    const hostParam = params.get('host');
    if (/^[A-Z2-9]{8}$/.test(invite ?? '')) ui.onlineCodeInput.value = invite;
    if (hostParam) ui.onlineHostInput.value = hostParam;
    else if (ui.onlineCodeInput.value && onlineSite()) ui.onlineHostInput.value = location.origin;
    else if (!onlineSite()) ui.onlineHostInput.value = loadOnlineHost();
    ui.onlineCreateTab.addEventListener('click', () => { selectTab(false); engine.setNotice(''); render(); });
    ui.onlineJoinTab.addEventListener('click', () => { selectTab(true); engine.setNotice(''); render(); });
    ui.onlineChangeRoute.addEventListener('click', () => toggleRoute(ui.onlineLobbyRoute.hidden));
    ui.onlineHostInput.addEventListener('input', render);
    ui.onlineFormat.addEventListener('change', render);
    ui.onlineButton.addEventListener('click', show);
    ui.onlineClose.addEventListener('click', () => ui.onlineDialog.close());
    ui.onlineDialog.addEventListener('close', () => {
      getApp().clearInput();
      if (!engine.getRoom()) getApp().setPriorTimestamp(undefined);
      getApp().focusStage();
    });
    ui.onlineRouteImport.addEventListener('click', importRoute);
    ui.onlineCreate.addEventListener('click', () => {
      const district = ui.onlineFormat.value === districtChaseRules.format;
      if (!district && ui.onlineFormat.value !== 'random' && ui.onlineRouteCode.value.trim() && !importRoute()) return;
      void onJoin(undefined, district ? null : setupCourse);
    });
    ui.onlinePersonalRideMode.addEventListener('change', () => {
      if (!ui.onlinePersonalRideMode.disabled) getApp().setPersonalRideMode(ui.onlinePersonalRideMode.value);
      render();
    });
    ui.onlineJoinForm.addEventListener('submit', event => {
      event.preventDefault();
      const code = ui.onlineCodeInput.value.trim().toUpperCase();
      if (!/^[A-Z2-9]{8}$/.test(code)) { engine.setNotice('请输入 8 位房间码。'); return; }
      void onJoin(code);
    });
    ui.onlineLobbyCampus.addEventListener('change', () => {
      const campus = ui.onlineLobbyCampus.value;
      ui.onlineRouteCode.value = '';
      if (!engine.getRoom()) {
        setupCourse = onlineCourseChoices(campus)[0];
        return render();
      }
      void engine.hostSelectCourse(campus, coursesByCampus[campus][0].id, false);
    });
    ui.onlineLobbyCourse.addEventListener('change', () => {
      ui.onlineRouteCode.value = '';
      if (!engine.getRoom()) {
        setupCourse = onlineCourseChoices(ui.onlineLobbyCampus.value).find(event => event.id === ui.onlineLobbyCourse.value);
        return render();
      }
      void engine.hostSelectCourse(ui.onlineLobbyCampus.value, ui.onlineLobbyCourse.value, false);
    });
    ui.onlineLobbySeed.addEventListener('click', () => {
      void engine.hostSelectCourse(ui.onlineLobbyCampus.value, null, true);
    });
    ui.onlineGarage.addEventListener('click', async () => {
      const session = engine.getRoom();
      if (!session || session.state.phase === 'race') return;
      const self = session.state.players.find(p => p.id === session.id);
      if (session.state.phase === 'tuning' && self?.ready) await engine.lobbyCommand({ action: 'ready', ready: false });
      ui.onlineDialog.close();
      getApp().openSettings('bike');
    });
    ui.onlineReady.addEventListener('click', () => {
      const session = engine.getRoom();
      void engine.lobbyCommand({ action: 'ready', ready: !session.state.players.find(player => player.id === session.id)?.ready });
    });
    ui.onlineStart.addEventListener('click', () => {
      const state = engine.getRoom()?.state;
      const rematch = state?.phase === 'done' && state.format === districtChaseRules.format;
      void engine.lobbyCommand({ action: rematch ? 'config' : state?.phase === 'tuning' ? 'skipTuning' : 'start' });
    });
    ui.settingsTuneReady?.addEventListener('click', async () => {
      const session = engine.getRoom();
      if (!session || session.state.phase !== 'tuning' || engine.getBusy()) return;
      const self = session.state.players.find(p => p.id === session.id);
      const nextReady = !self?.ready;
      if (nextReady) {
        await engine.command(session, { action: 'profile', ...engine.profilePayload() }).catch(() => {});
        const { over, illegal } = workshopBudget(worldState.race);
        if (over || (illegal && !tuning190.roomAllowsIllegal(session.state))) {
          if (over) getApp().highlightBudgetParts();
          return;
        }
        getApp().closeSettings();
      }
      await engine.lobbyCommand({ action: 'ready', ready: nextReady });
    });
    ui.settingsTuneSkip?.addEventListener('click', () => void engine.lobbyCommand({ action: 'skipTuning' }));
    ui.onlineLeave.addEventListener('click', () => engine.leave());
  }

  function selectedDistrictConfig() {
    const chosenSceneId = ui.onlineDistrictScene?.value;
    const selectedScene = districtScenes().find(scene => scene.sceneId === chosenSceneId) ?? districtScene();
    const selectedRef = selectedScene && districtSceneReference(selectedScene);
    return { selectedScene, selectedRef };
  }

  return {
    render,
    show,
    showMessage,
    updateLatency,
    updateTuningBanner,
    renderDistrictReplay,
    bindEvents,
    selectedDistrictConfig,
  };
}
