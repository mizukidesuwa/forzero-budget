import { getActiveCampus, worldState } from '../core/state.js';
import { mapDefinition } from '../data/maps.js';
import { validSoloBuild } from '../data/solo-budget.js';
import { knownRaceEnvironmentKey, matchRecordedEnvironment, readRaceEnvironmentKey } from '../race/environment-key.js';
import { hasSeedCourses, isWeeklySeed, weeklySeed } from '../race/seed-code.js';
import {
  GhostFileError, MAX_GHOST_BYTES, friendGhostRulesIssue, ghostCourseKey, loadFriendGhost, makeGhostFile,
  readFriendScores, readGhostFile, readSavedFriendGhost, removeSavedFriendGhost,
  resolveFriendGhostCourse, saveFriendGhost,
} from '../replay/ghost.js';
import { replayFromArchivedGhost } from '../replay/ghost-replay.js';
import { vehicleChoices } from '../ride/vehicles.js';
import { selectedBudgetClass } from '../ride/budget.js';
import { clockText } from '../data/weather.js';
import { weatherChoices } from '../render/atmosphere.js';
import { captureRideEnvironment, WIND_LABELS } from '../world/environment.js';
import { campuses, coursesByCampus } from '../world/scene-builder.js';
import { courseTitle, message, setLabel as setText, setText as setRawText, translate } from './language.js';
import { budgetLabel, ghostLabel } from './presentation-text.js';

function friendEnvironmentLabel(key) {
  const { weather, sky, wind, trafficMode, collision } = readRaceEnvironmentKey(key);
  const traffic = { off: '无车流', sparse: '稀疏车流', standard: '标准车流', rush:'高峰车流' };
  const windLabel = wind ?
    message`${translate(WIND_LABELS[Math.round(wind.angle / (Math.PI / 4)) % 8])} ${wind.speed} m/s（${translate(wind.mode === 'gust' ? '阵风' : '恒定')}）` :
    translate('无风');
  return [sky ? clockText(sky.minute)+' '+(sky.period==='fixed'?translate('固定时刻'):sky.period+' min') : '',
    translate(sky && weather==='day'?'晴天':weatherChoices[weather].name), windLabel, translate(traffic[trafficMode]),
    translate(collision ? '碰撞开启' : '碰撞关闭')].join(' ');
}

const playableEnvironment = status => status === 'matched' || status === 'recorded-seeds';

export function createFriendDuelController({
  ui,
  race,
  driverProfile,
  timeLabel,
  clearInput,
  focusStage,
  populateCoursePicker,
  selectCourse,
  openMap,
  isSeedAvailable,
  getSettingsOpen,
  setPriorTimestamp,
  setPendingCampus,
  setZoomMap,
}) {
  let friendScores = [];
  let friendBoardMessage = '正在读取友人对战…';
  let friendBoardRead = 0;
  let friendBoardRender = 0;
  let selectedFriendIds = [];
  let friendImporting = false;
  let launchNoticeTimer;

  function updateFriendMultiBar() {
    if (!ui.friendMultiBar) return;
    const count = selectedFriendIds.length;
    ui.friendMultiBar.hidden = count < 2;
    if (count >= 2) setText(ui.friendMultiCount, message`已选影子 ${count}/3`);
  }

  function setFriendOptions(select, labels, scores, field, preferred) {
    const counts = new Map();
    for (const score of scores) counts.set(score[field], (counts.get(score[field]) ?? 0) + 1);
    select.replaceChildren(...Array.from(labels, ([key, label]) => {
      const count = counts.get(key);
      const caption = translate(label);
      return new Option(count ? message`${caption}（${count}）` : caption, key);
    }));
    select.value = labels.has(preferred) ? preferred : scores[0]?.[field] ?? labels.keys().next().value;
  }

  function updateFriendFilters({ campus, course, vehicle } = {}) {
    const campusLabels = new Map(Object.entries(campuses).map(([key, data]) => [key, data.name]));
    for (const score of friendScores) if (!campusLabels.has(score.campus)) campusLabels.set(score.campus,score.campus);
    setFriendOptions(ui.friendCampus, campusLabels, friendScores, 'campus', campus ?? ui.friendCampus.value);
    const region = ui.friendCampus.value;
    const campusScores = friendScores.filter(score => score.campus === region);
    const seedCodes = new Set([hasSeedCourses(region) ? weeklySeed(region) : null, worldState.seedCourses[region]?.seed, ...campusScores.map(score => score.seed)]);
    const courseLabels = new Map((coursesByCampus[region]??[]).map(event => [event.id, courseTitle(event)]));
    const custom = worldState.customCourses[region];
    if (custom) courseLabels.set(custom.id, courseTitle(custom));
    for (const code of seedCodes) {
      if (!code) continue;
      const name = isWeeklySeed(code) ? message`每周挑战 ${code}` : message`种子赛 ${code}`;
      courseLabels.set('seed-' + code, name);
    }
    for (const { courseId } of campusScores) {
      if (courseLabels.has(courseId)) continue;
      courseLabels.set(courseId,/^network-[0-9a-f]{8}$/.test(courseId)?message`道路路线 ${courseId.slice(8)}`:courseId);
    }
    setFriendOptions(ui.friendCourse, courseLabels, campusScores, 'courseId', course ?? ui.friendCourse.value);
    const courseScores = campusScores.filter(score => score.courseId === ui.friendCourse.value);
    const vehicles = new Map(Object.entries(vehicleChoices).filter(([, data]) => data.race).map(([key, data]) => [key, data.name]));
    setFriendOptions(ui.friendVehicle, vehicles, courseScores, 'vehicle', vehicle ?? ui.friendVehicle.value);
    void renderFriendScores(courseScores);
  }

  function friendScoreRow(score, compatible, groupIds) {
    const row = ui.friendScoreTemplate.content.firstElementChild.cloneNode(true);
    row.querySelector('.friend-score-name').textContent = score.name;
    const time = timeLabel(score.time);
    row.querySelector('.friend-score-time').textContent = time;
    const description = score.name + ' ' + time;
    const pick = row.querySelector('.friend-pick');
    const play = row.querySelector('.friend-play'), remove = row.querySelector('.friend-remove');
    const replay = row.querySelector('.friend-replay');
    if (pick) {
      pick.disabled = !compatible;
      pick.checked = compatible && selectedFriendIds.includes(score.id);
      pick.addEventListener('change', () => {
        if (pick.checked) {
          if (selectedFriendIds.length >= 3) {
            pick.checked = false;
            setText(ui.friendStatus, '最多选 3 条影子。');
            return;
          }
          if (selectedFriendIds.some(id => !groupIds.has(id))) {
            pick.checked = false;
            setText(ui.friendStatus, '群跑需赛道布局、规则和环境一致。');
            return;
          }
          if (!selectedFriendIds.includes(score.id)) selectedFriendIds.push(score.id);
        } else {
          selectedFriendIds = selectedFriendIds.filter(id => id !== score.id);
        }
        updateFriendMultiBar();
      });
    }
    play.disabled = !compatible;
    play.setAttribute('aria-label', message`对战 ${description}`);
    replay.setAttribute('aria-label',message`复盘 ${description}`);
    remove.setAttribute('aria-label', message`移除 ${description}`);
    play.addEventListener('click', () => void playSavedFriend(score.id));
    replay.addEventListener('click',()=>void reviewSavedFriend(score.id));
    remove.addEventListener('click', () => void deleteFriendScore(score, remove));
    return row;
  }

  async function friendScoreConditions(score) {
    const environment = knownRaceEnvironmentKey(score.environment);
    const fallback = {
      environment, mapRevision: null, rulesRevision: null, rulesIssue: '', budgetClass: 'open',
      compatibility: environment ? 'older-layout' : 'unverified',
    };
    try {
      const replay = JSON.parse(await readSavedFriendGhost(score.id));
      const course = replay?.course;
      if (course?.campus !== score.campus || course.id !== score.courseId || course.layout !== score.layout ||
          knownRaceEnvironmentKey(course.environment) !== environment) return fallback;
      const activeRevision = mapDefinition(course.campus)?.mapRevision;
      if (course.budgetClass !== undefined && !validSoloBuild(score.vehicle, replay.rider?.parts, course.budgetClass)) {
        return { ...fallback, compatibility: 'incompatible-rules', rulesIssue: '预算未核实' };
      }
      const conditions = {
        ...fallback,
        budgetClass: course.budgetClass ?? 'open',
        mapRevision: typeof course.mapRevision === 'string' ? course.mapRevision : activeRevision,
        rulesRevision: typeof course.rulesRevision === 'string' ? course.rulesRevision : null,
        rulesIssue: friendGhostRulesIssue(course.rulesRevision),
      };
      if (typeof course.mapRevision === 'string' && course.mapRevision !== activeRevision) {
        return { ...conditions, compatibility: 'older-map' };
      }
      if (conditions.rulesIssue) return { ...conditions, compatibility: 'incompatible-rules' };
      if (conditions.budgetClass !== selectedBudgetClass()) return { ...conditions, compatibility: 'different-budget' };
      if (!environment) return conditions;
      const event = resolveFriendGhostCourse(course, replay.run?.splits?.length);
      if (event) {
        const current = captureRideEnvironment(event);
        const matched = matchRecordedEnvironment(event, current, environment);
        return { ...conditions, compatibility: matched === current ? 'matched' : matched ? 'recorded-seeds' : 'different' };
      }
      return conditions;
    } catch {}
    return fallback;
  }

  async function renderFriendScores(courseScores) {
    const render = ++friendBoardRender;
    const { value: campus } = ui.friendCampus, { value: course } = ui.friendCourse;
    const scores = courseScores.filter(score => score.vehicle === ui.friendVehicle.value);
    const visibleIds = new Set(scores.map(s => s.id));
    selectedFriendIds = selectedFriendIds.filter(id => visibleIds.has(id));
    updateFriendMultiBar();
    const msg = friendBoardMessage || (scores.length ? '' : '此赛道和车型暂无影子成绩。');
    setText(ui.friendBoardNote, msg);
    ui.friendBoardNote.hidden = !msg;
    ui.friendScores.replaceChildren();
    if (!scores.length || friendBoardMessage) return;

    const event = coursesByCampus[campus]?.find(item => item.id === course) ??
      (worldState.seedCourses[campus]?.id === course ? worldState.seedCourses[campus] : null);
    const currentLayout = event ? ghostCourseKey(event) : null;
    const conditions = await Promise.all(scores.map(friendScoreConditions));
    if (render !== friendBoardRender) return;
    const groups = new Map();
    for (const [index, score] of scores.entries()) {
      const { layout } = score;
      const group = conditions[index];
      const key = JSON.stringify([layout, group.environment, group.mapRevision, group.rulesRevision, group.budgetClass, group.compatibility]);
      if (!groups.has(key)) groups.set(key, { ...group, layout, scores: [] });
      groups.get(key).scores.push(score);
    }
    const rankedGroups = [...groups.values()];
    rankedGroups.sort((a, b) => Number(playableEnvironment(b.compatibility)) - Number(playableEnvironment(a.compatibility)) ||
      Number(b.layout === currentLayout) - Number(a.layout === currentLayout));
    const playableIds = new Set(rankedGroups.filter(group => playableEnvironment(group.compatibility)).flatMap(group => group.scores.map(score => score.id)));
    selectedFriendIds = selectedFriendIds.filter(id => playableIds.has(id));
    updateFriendMultiBar();
    for (const { layout, environment, mapRevision, rulesRevision, rulesIssue, budgetClass, scores: groupScores, compatibility } of rankedGroups) {
      const title = document.createElement('h3');
      title.textContent = compatibility === 'unverified' ? message`环境未核实 布局 ${layout}` :
        compatibility === 'older-map' ? message`旧版地图修订 ${mapRevision} 布局 ${layout}` :
          compatibility === 'incompatible-rules' ? [translate(rulesIssue), rulesRevision, message`布局 ${layout}`].filter(Boolean).join(' ') :
            compatibility === 'different-budget' ? translate('请在车库切换预算档') :
            compatibility === 'older-layout' ? message`旧版布局 ${layout}` :
              compatibility === 'matched' ? message`当前环境 布局 ${layout}` :
                compatibility === 'recorded-seeds' ? message`沿用影子的联机种子 布局 ${layout}` : message`不同环境 布局 ${layout}`;
      if (compatibility !== 'incompatible-rules' && (rulesIssue || rulesRevision === null)) {
        title.textContent += ' ' + translate(rulesIssue || '规则未核实');
      }
      title.textContent = budgetLabel(budgetClass) + ' · ' + title.textContent;
      if (environment) title.textContent += ' ' + friendEnvironmentLabel(environment);
      ui.friendScores.append(title);
      const list = document.createElement(environment ? 'ol' : 'ul');
      list.className = 'friend-ranking';
      if (environment) groupScores.sort((a, b) => a.time - b.time || a.id - b.id);
      const groupIds = new Set(groupScores.map(score => score.id));
      for (const score of groupScores) list.append(friendScoreRow(score, playableEnvironment(compatibility), groupIds));
      ui.friendScores.append(list);
    }
  }

  async function refreshFriendBoard() {
    const read = ++friendBoardRead;
    ui.friendScores.setAttribute('aria-busy', 'true');
    try {
      const scores = await readFriendScores();
      if (read !== friendBoardRead || !ui.friendDialog.open) return;
      friendScores = scores.reverse();
      friendBoardMessage = '';
    } catch (error) {
      if (read !== friendBoardRead || !ui.friendDialog.open) return;
      console.error(error);
      friendScores = [];
      friendBoardMessage = '暂时无法读取本机友人对战。';
    } finally {
      if (read === friendBoardRead) ui.friendScores.setAttribute('aria-busy', 'false');
    }
    updateFriendFilters();
  }

  async function deleteFriendScore(score, button) {
    if (friendImporting) return;
    button.disabled = true;
    try {
      await removeSavedFriendGhost(score.id);
      if (!ui.friendDialog.open) return;
      await refreshFriendBoard();
      if (!ui.friendDialog.open || friendImporting) return;
      setRawText(ui.friendStatus, message`已移除 ${score.name} 的影子。`);
      if (document.activeElement === document.body) ui.friendCourse.focus();
    } catch (error) {
      console.error(error);
      button.disabled = false;
      if (ui.friendDialog.open && !friendImporting) setText(ui.friendStatus, '暂时无法移除这条影子。');
    }
  }

  function initFriendBoard() {
    ui.friendCampus.addEventListener('change', () => { selectedFriendIds = []; updateFriendFilters({ course: '', vehicle: '' }); });
    ui.friendCourse.addEventListener('change', () => { selectedFriendIds = []; updateFriendFilters({ vehicle: '' }); });
    ui.friendVehicle.addEventListener('change', () => { selectedFriendIds = []; updateFriendFilters(); });
    ui.friendMultiPlay?.addEventListener('click', () => {
      if (selectedFriendIds.length >= 2) void playSavedMultiFriends(selectedFriendIds.slice(0, 3));
    });
  }

  function canImportFriend() {
    return isSeedAvailable() && !ui.seedDialog.open;
  }

  function openFriendDialog(week = null) {
    if (!canImportFriend() || ui.friendDialog.open) return;
    clearInput();
    setPriorTimestamp(undefined);
    const opponent = race.opponent;
    setText(ui.friendStatus, opponent ? message`已载入 ${ghostLabel(opponent)} ${timeLabel(opponent.time)}` :
      '影子只存本浏览器，完赛后可导出自己的影子。');
    updateFriendFilters({ campus: getActiveCampus(), course: week ? 'seed-' + week : race.event.id, vehicle: race.entryVehicle });
    ui.friendDialog.showModal();
    void refreshFriendBoard();
  }

  function setFriendImporting(active) {
    friendImporting = active;
    ui.friendDrop.disabled = ui.friendClose.disabled = ui.friendFilters.disabled = active;
    ui.friendScores.inert = active;
  }

  function friendEnvironmentError(event, opponents) {
    if (opponents.some(opponent => opponent.budgetClass !== selectedBudgetClass())) return '请在车库切换预算档';
    const environment = opponents[0]?.environment;
    if (!environment || opponents.some(opponent => !opponent.environment)) return '影子的环境未核实，无法用于对战。';
    if (opponents.some(opponent => opponent.environment !== environment)) return '群跑需赛道布局、规则和环境一致。';
    if (!matchRecordedEnvironment(event, captureRideEnvironment(event), environment)) return '环境不同，无法对战。';
    return '';
  }

  async function archiveUnmatchedGhost(ghost, reason) {
    try {
      await saveFriendGhost(ghost);
      await refreshFriendBoard();
      updateFriendFilters({ campus: ghost.course.campus, course: ghost.course.id, vehicle: ghost.rider.vehicle });
      setText(ui.friendStatus, reason);
    } catch (error) { friendImportFailed(error); }
    finally {
      setFriendImporting(false);
      ui.friendClose.focus();
    }
  }

  function activateFriendChallenge({ event, opponent }, ghostToArchive, extraOpponents = []) {
    if (event.seed) worldState.seedCourses[getActiveCampus()] = event;
    else if (event.networkEdges?.length) worldState.customCourses[getActiveCampus()] = event;
    populateCoursePicker();
    selectCourse(event, opponent, extraOpponents);
    setZoomMap(false);
    openMap(false);

    const close = () => {
      setFriendImporting(false);
      ui.friendDialog.close();
    };
    if (!ghostToArchive) { close(); return; }
    setText(ui.friendStatus, '正在保存影子…');
    void saveFriendGhost(ghostToArchive).then(close, error => {
      console.error(error);
      setFriendImporting(false);
      setText(ui.friendStatus, '已载入影子，但未能存入友人对战。');
      ui.friendClose.focus();
    });
  }

  function friendImportFailed(error) {
    setFriendImporting(false);
    if (!(error instanceof GhostFileError)) console.error(error);
    setText(ui.friendStatus, error instanceof GhostFileError ? error.message : '读取影子文件失败，请重新选择。');
  }

  function showFriendStartMismatch() {
    openFriendDialog();
    const label = race.opponent && (race.opponent.budgetClass ?? 'open') !== selectedBudgetClass()
      ? '请在车库切换预算档' : '环境不同，无法对战。';
    if (ui.friendDialog.open) {
      setText(ui.friendStatus, label);
      return;
    }
    const text = translate(label);
    setRawText(ui.notice, text);
    ui.notice.hidden = false;
    clearTimeout(launchNoticeTimer);
    launchNoticeTimer = setTimeout(() => {
      if (ui.notice.textContent === text) ui.notice.hidden = true;
    }, 4000);
  }

  function prepareFriendChallenge(ghost, archive, extraGhosts = []) {
    const primary = loadFriendGhost(ghost, ghost.course.campus);
    const extras = extraGhosts.map(item => loadFriendGhost(item, ghost.course.campus).opponent);
    const error = friendEnvironmentError(primary.event, [primary.opponent, ...extras]);
    if (error) {
      if (!archive) throw new GhostFileError(error);
      if (primary.opponent.budgetClass !== selectedBudgetClass()) {
        void archiveUnmatchedGhost(ghost, '影子的预算档不同，已存入档案。请在车库切换预算档。');
        return;
      }
      void archiveUnmatchedGhost(ghost, primary.opponent.environment ? '影子的环境与当前设置不同，已存入档案。' : '影子的环境未核实，已存入档案。');
      return;
    }
    if (ghost.course.campus === getActiveCampus()) {
      activateFriendChallenge(primary, archive ? ghost : null, extras);
      return;
    }
    setRawText(ui.friendStatus, message`正在载入 ${translate(campuses[ghost.course.campus].name)}…`);
    setPendingCampus({ destination: ghost.course.campus, at: performance.now() + 30, ghost, archive, extraGhosts });
  }

  async function importFriendFiles(files) {
    if (!canImportFriend() || friendImporting) return;
    openFriendDialog();
    if (files.length !== 1) {
      setText(ui.friendStatus, '一次请选择一个影子文件。');
      return;
    }
    const file = files[0];
    if (file.size > MAX_GHOST_BYTES) {
      setText(ui.friendStatus, '文件过大，请选择游戏导出的影子文件。');
      return;
    }
    clearInput();
    setFriendImporting(true);
    setText(ui.friendStatus, '正在读取影子文件…');
    try {
      const ghost = readGhostFile(await file.text());
      if (!canImportFriend()) {
        setFriendImporting(false);
        return;
      }
      const { campus, mapRevision, rulesRevision } = ghost.course;
      if (mapRevision && mapRevision !== mapDefinition(campus)?.mapRevision && mapDefinition(campus, mapRevision)) {
        void archiveUnmatchedGhost(ghost, '地图版本不同，影子已归档。');
        return;
      }
      const rulesIssue = friendGhostRulesIssue(rulesRevision);
      if (rulesIssue) {
        const label = rulesIssue === '玩法规则已变更' ? '影子的玩法规则已变更，已存入档案。' : '影子的玩法规则未核实，已存入档案。';
        void archiveUnmatchedGhost(ghost, label);
        return;
      }
      prepareFriendChallenge(ghost, true);
    } catch (error) { friendImportFailed(error); }
  }

  async function playSavedFriend(id) {
    if (!canImportFriend() || friendImporting) return;
    setFriendImporting(true);
    setText(ui.friendStatus, '正在读取已保存的影子…');
    try {
      const replay = await readSavedFriendGhost(id);
      if (!replay) {
        void refreshFriendBoard();
        throw new GhostFileError('这条影子已被移除。');
      }
      prepareFriendChallenge(readGhostFile(replay), false);
    } catch (error) { friendImportFailed(error); }
  }

  async function reviewSavedFriend(id) {
    if (!ui.friendDialog.open || friendImporting) return;
    setFriendImporting(true);
    setText(ui.friendStatus,'正在读取已保存的影子…');
    try {
      const replay = await readSavedFriendGhost(id);
      if (!replay) throw new GhostFileError('这条影子已被移除。');
      const record = replayFromArchivedGhost(replay,String(id));
      if (!ui.friendDialog.open) return;
      ui.friendDialog.close();
      worldState.hooks.openReplayRecord?.(record);
    } catch (error) {
      friendImportFailed(error);
    } finally {
      setFriendImporting(false);
    }
  }

  async function playSavedMultiFriends(ids) {
    if (!canImportFriend() || friendImporting || !Array.isArray(ids) || ids.length < 2) return;
    setFriendImporting(true);
    setText(ui.friendStatus, '正在载入同场群跑影子…');
    try {
      const ghosts = [];
      for (const id of ids.slice(0, 3)) {
        const replay = await readSavedFriendGhost(id);
        if (!replay) {
          void refreshFriendBoard();
          throw new GhostFileError('部分已选影子已被移除，请重新选择。');
        }
        ghosts.push(readGhostFile(replay));
      }
      if (ghosts.some(({course}) => course.layout !== ghosts[0].course.layout || course.rulesRevision !== ghosts[0].course.rulesRevision)) {
        throw new GhostFileError('群跑需赛道布局、规则和环境一致。');
      }
      ghosts.sort((a, b) => a.run.time - b.run.time);
      prepareFriendChallenge(ghosts[0], false, ghosts.slice(1));
    } catch (error) { friendImportFailed(error); }
  }

  function exportFriendGhost() {
    if (race.phase !== 'done' || !race.lastRun || race.lastRun.unranked) return;
    const ghost = makeGhostFile(race.event, race.lastRun, driverProfile);
    const filename = ghost.rider.name.replace(/[<>:"/\\|?*]/g, '_') + '-' +
      (ghost.course.seed ?? ghost.course.id) + '-' + (ghost.course.budgetClass ?? 'open') + '-' +
      timeLabel(ghost.run.time).replaceAll(':', '-') + '.ghost.json';
    const url = URL.createObjectURL(new Blob([JSON.stringify(ghost)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function friendResult(opponent, time) {
    const gap = time - opponent.time;
    if (Math.abs(gap) < 5) return message`与 ${opponent.name} 持平`;
    const seconds = (Math.abs(gap) / 1000).toFixed(2);
    return gap < 0 ? message`领先 ${opponent.name} ${seconds} 秒` : message`落后 ${opponent.name} ${seconds} 秒`;
  }

  function initFriendDuel() {
    initFriendBoard();
    ui.friendButton.addEventListener('click', () => openFriendDialog());
    ui.friendDrop.addEventListener('click', () => ui.friendFile.click());
    ui.friendFile.addEventListener('change', () => {
      const files = Array.from(ui.friendFile.files);
      ui.friendFile.value = '';
      if (files.length) void importFriendFiles(files);
    });
    ui.friendClose.addEventListener('click', () => ui.friendDialog.close());
    ui.friendDialog.addEventListener('cancel', event => { if (friendImporting) event.preventDefault(); });
    ui.friendDialog.addEventListener('close', () => {
      clearInput();
      setPriorTimestamp(undefined);
      if (!getSettingsOpen() && !ui.seedDialog.open) focusStage();
    });
    window.addEventListener('dragover', event => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      const allowed = canImportFriend() && !friendImporting;
      event.dataTransfer.dropEffect = allowed ? 'copy' : 'none';
      ui.friendDrop.classList.toggle('dragging', allowed && ui.friendDrop.contains(event.target));
    });
    ui.friendDrop.addEventListener('dragleave', () => ui.friendDrop.classList.remove('dragging'));
    window.addEventListener('drop', event => {
      if (!event.dataTransfer?.files.length) return;
      event.preventDefault();
      ui.friendDrop.classList.remove('dragging');
      void importFriendFiles(Array.from(event.dataTransfer.files));
    });
    ui.friendExport.addEventListener('click', exportFriendGhost);
  }

  return {
    openFriendDialog,
    activateFriendChallenge,
    friendEnvironmentError,
    showFriendStartMismatch,
    friendImportFailed,
    friendResult,
    updateFriendFilters,
    exportFriendGhost,
    initFriendDuel,
  };
}
