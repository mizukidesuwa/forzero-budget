import { getActiveCampus } from '../core/state.js';
import { getOnlineRoom } from '../online/client.js';
import { MEDAL_LABELS, courseMedalSummary, coursePaintStats, isPaintUnlocked } from '../race/records.js';
import { selectedBudgetClass } from '../ride/budget.js';
import { budgetLabel } from './presentation-text.js';
import { vehicleChoices } from '../ride/vehicles.js';
import { mapDefinition } from '../data/maps.js';
import { getCampusProvider } from '../world/registry.js';
import { campuses, courseByCampus } from '../world/scene-builder.js';
import { drawTrace } from './course-trace.js';
import { bindGroupKeys } from './control-groups.js';
import { rememberStation, selectedStation, stationChoice, stationHere } from './travel-stops.js';
import { refreshInstalledMapRevisions } from '../world/map-packages.js';
import {
  courseTitle, message, setLanguageAttribute, setLabel as setText, setText as setRawText, translate,
} from './language.js';

const HISTORY_REASON_LABELS = Object.freeze({
  规则未核实: '旧版记录',
  玩法规则已变更: '旧版物理',
  地图修订已变更: '旧版地图',
  赛道布局已变更: '旧版赛道',
});

function historyReasonLabel(reason) {
  return HISTORY_REASON_LABELS[reason] ?? reason;
}

export function createMedalTravelController({
  allowPreload,
  ui,
  race,
  stage,
  canvas,
  timeLabel,
  clearInput,
  focusStage,
  selectCourse,
  openMap,
  updateHud,
  getReady,
  getSettingsOpen,
  getPendingCampus,
  setPendingCampus,
  setPriorTimestamp,
  setCameraRevision,
  getZoomMap,
  onBeforeTravel,
}) {
  function renderMedalSection(listEl, items, canJump) {
    if (!listEl) return;
    const nodes = items.map(({ event, tier, label, currentTime, medal, history, authorMs, goldMs }) => {
      const li = document.createElement('li');
      li.className = 'medal-item';
      const badge = document.createElement('span');
      badge.className = 'medal-pill';
      badge.dataset.tier = tier || 'none';
      badge.textContent = translate(label || '未获');
      const info = document.createElement('div');
      info.className = 'medal-info';
      const title = document.createElement('strong');
      title.textContent = courseTitle(event);
      const sub = document.createElement('small');
      sub.textContent = message`当前规则最佳 ${currentTime === null ? '—' : timeLabel(currentTime)} 紫牌 ${timeLabel(authorMs)} 金牌 ${timeLabel(goldMs)}`;
      info.append(title, sub);
      if (medal?.historical) {
        const prior = document.createElement('small');
        prior.textContent = message`历史${translate(MEDAL_LABELS[medal.tier])} 原门槛 ${timeLabel(medal.thresholds[medal.tier])}`;
        info.append(prior);
      }
      if (history.length) {
        const details = document.createElement('details');
        const summary = document.createElement('summary');
        summary.textContent = history[0].reason === '规则未核实'
          ? message`旧版最佳 ${timeLabel(history[0].run.time)}`
          : message`旧版最佳 ${timeLabel(history[0].run.time)} ${translate(historyReasonLabel(history[0].reason))}`;
        const list = document.createElement('ul');
        for (const result of history) {
          const { vehicle, run, reason, medals } = result;
          const item = document.createElement('li');
          const heading = document.createElement('strong');
          heading.textContent = `${translate(vehicleChoices[vehicle].name)} ${timeLabel(run.time)} ${translate(historyReasonLabel(reason))}`;
          const splits = document.createElement('small');
          splits.textContent = message`分段 ${run.splits.map(timeLabel).join(' / ')}`;
          item.append(heading, splits);
          for (const award of medals) {
            const receipt = document.createElement('small');
            receipt.textContent = message`历史${translate(MEDAL_LABELS[award.tier])} 原门槛 ${timeLabel(award.thresholds[award.tier])}`;
            item.append(receipt);
          }
          list.append(item);
        }
        details.append(summary, list);
        info.append(details);
      }
      const go = document.createElement('button');
      go.type = 'button';
      go.className = 'action medal-go';
      go.textContent = translate('前往');
      go.disabled = !canJump;
      go.addEventListener('click', () => {
        if (ui.medalDialog?.open) ui.medalDialog.close();
        if (event.campus === getActiveCampus()) {
          selectCourse(event);
        } else {
          if (race.phase === 'race' || race.phase === 'count') race.abandon();
          depart(event.campus, event.id);
          updateHud();
        }
        focusStage();
      });
      li.append(badge, info, go);
      return li;
    });
    listEl.replaceChildren(...nodes);
  }

  function renderMedalDialog() {
    if (!ui.medalDialog) return;
    const stats = courseMedalSummary();
    setRawText(ui.medalSummary, budgetLabel(selectedBudgetClass()) + ' · ' +
      message`完成 ${stats.cleared}/${stats.total} 紫 ${stats.authorCount} 金 ${stats.goldPlus - stats.authorCount} 银 ${stats.silverPlus - stats.goldPlus} 铜 ${stats.bronzePlus - stats.silverPlus}`);
    const paint = coursePaintStats();
    const ameOk = isPaintUnlocked('amethyst', paint);
    const obsOk = isPaintUnlocked('obsidian', paint);
    const amethyst = ameOk ? translate('（已解锁）') : message`（需 6 金+ 或 1 紫 当前 ${paint.goldPlus}/6）`;
    const obsidian = translate(obsOk ? '（已解锁）' : '（需 1 枚紫牌）');
    setRawText(ui.medalUnlocks, message`限定车漆：紫水晶${amethyst} 暗曜金${obsidian}`);
    const canJump = !getOnlineRoom() && !getPendingCampus() && race.phase !== 'race' && race.phase !== 'count';
    if (!ui.medalSections) return;
    const sections = [];
    for (const [campusId, rows] of Object.entries(stats.rows)) {
      if (!rows?.length) continue;
      const def = mapDefinition(campusId);
      const baseName = translate(def?.display.name ?? campusId);
      const customRevision = def?.packageMap ? ` ${def.mapRevision}` : '';
      const heading = document.createElement('h3');
      heading.className = 'medal-group-title';
      heading.textContent = message`${baseName}${customRevision}（${rows.length} 条）`;
      const list = document.createElement('ul');
      list.className = 'medal-list';
      renderMedalSection(list, rows, canJump);
      sections.push(heading, list);
    }
    ui.medalSections.replaceChildren(...sections);
  }

  function openMedalDialog() {
    if (!ui.medalDialog || getSettingsOpen() || getOnlineRoom()) return;
    clearInput();
    renderMedalDialog();
    ui.medalDialog.showModal();
    ui.medalClose?.focus({ preventScroll: true });
  }

  function initMedalDialog() {
    bindGroupKeys(ui.travelChoices, 'button', 'vertical');
    bindGroupKeys(ui.medalSections, '.medal-go', 'vertical');
    ui.medalButton?.addEventListener('click', openMedalDialog);
    ui.medalClose?.addEventListener('click', () => { ui.medalDialog.close(); focusStage(); });
    ui.medalDialog?.addEventListener('close', () => { setPriorTimestamp(undefined); clearInput(); });
  }

  function updateElevationMap() {
    const stats = race.event.elevation;
    ui.elevationPanel.hidden = !stats || (race.phase === 'free' && !getZoomMap());
    if (ui.elevationPanel.hidden) return;
    setRawText(ui.elevationStats, message`爬升 ${stats.gain.toFixed(1)} m 下降 ${stats.loss.toFixed(1)} m`);
    const chart = ui.elevationChart, ctx = chart.getContext('2d'), w = chart.width, h = chart.height;
    const maxHeight = Math.max(...stats.profile.map(item => item[1]), .1);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0e1115'; ctx.fillRect(0, 0, w, h);
    ctx.beginPath(); ctx.moveTo(0, h - 8);
    for (const [distance, elevation] of stats.profile) {
      ctx.lineTo(distance / race.event.length * w, h - 8 - elevation / maxHeight * (h - 17));
    }
    ctx.lineTo(w, h - 8); ctx.closePath();
    ctx.fillStyle = '#24554f'; ctx.fill();
    ctx.strokeStyle = '#8ae4ce'; ctx.lineWidth = 2; ctx.stroke();
    chart.setAttribute('aria-label', message`从起点到终点的路线剖面。累计爬升 ${stats.gain.toFixed(1)} 米，下降 ${stats.loss.toFixed(1)} 米`);
  }

  function canTravel() {
    return getReady() && race.phase === 'free' && !race.paused && !getSettingsOpen() && !getPendingCampus() && !getOnlineRoom();
  }

  function currentStation() {
    const campus=getActiveCampus();
    return stationHere(campus,campuses[campus],race.rider.position);
  }

  const atTravelPoint=()=>currentStation()!==null;
  let requestedArrival;
  function arriveAtStation() {
    const campus=getActiveCampus();
    const {arrival,heading}=selectedStation(campus,campuses[campus],
      requestedArrival?.campus===campus?requestedArrival.id:undefined);
    requestedArrival=undefined;
    clearInput();
    Object.assign(race.rider, {
      position: arrival.slice(), heading, paved: true, speed: 0, steering: 0, throttle: 0, brake: 0,
      yawRate: 0, lean: 0, slip: 0, stationaryBrake: 0, sprinting: false, sprintLocked: false,
    });
    race.previousRiderPose = null;
    race.moved = true;
    race.accumulator = 0;
    setCameraRevision();
    setPriorTimestamp(undefined);
    openMap(false);
    focusStage();
  }

  // Paint the notice once before synchronous upload. A late frame from a
  // cancelled trip must not change the deadline of its replacement.
  function depart(destination, targetCourseId) {
    setPendingCampus({ destination, targetCourseId, at: Infinity });
    const trip = getPendingCampus();
    if (!trip || trip.destination !== destination || trip.at !== Infinity) return;
    requestAnimationFrame(now => {
      if (getPendingCampus() === trip) trip.at = now + .001;
    });
  }

  function showTravelModal(focusDestination) {
    refreshInstalledMapRevisions();
    setText(ui.travelStation, currentStation()?.name ?? campuses[getActiveCampus()].station);
    const choices = Object.entries(campuses).filter(([id]) => id !== getActiveCampus()).map(([id, site]) => {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'action'; button.dataset.destination = id;
      const trace = document.getElementById('courseTrace').cloneNode(true);
      trace.removeAttribute('id');
      drawTrace(trace, courseByCampus[id]);
      const label = document.createElement('span'), title = document.createElement('strong');
      const station = document.createElement('small');
      title.textContent = translate(site.name);
      station.textContent = translate(site.station) + ' ' + courseTitle(courseByCampus[id]);
      label.append(title, station);
      button.append(trace, label);
      const {element,choice}=stationChoice(id,site,button,station);
      button.addEventListener('click', () => {
        if (!canTravel() || !atTravelPoint() || !ui.travelDialog.open) return;
        rememberStation(getActiveCampus(),currentStation().id);
        if(choice){
          requestedArrival={campus:id,id:choice.value};
          rememberStation(id,choice.value);
        }
        ui.travelDialog.close();
        onBeforeTravel?.();
        depart(id);
        ui.notice.hidden = false;
        setRawText(ui.notice, message`正在前往${translate(site.name)}…`);
        updateHud();
      });
      return element;
    });
    // On narrow landscape screens the last row pairs a destination with its station picker.
    // Keep keyboard focus order and the grid aligned regardless of the departure campus.
    choices.sort((a,b)=>Number(a.classList.contains('travel-multiple'))-Number(b.classList.contains('travel-multiple')));
    ui.travelChoices.replaceChildren(...choices);
    ui.travelDialog.showModal();
    preloadDestinations();
    if (focusDestination) {
      const target = ui.travelChoices.querySelector(`[data-destination="${focusDestination}"]`);
      if (target instanceof HTMLElement) target.focus();
    }
  }

  function requestTravel() {
    if (!canTravel() || ui.travelDialog.open) return;
    clearInput();
    onBeforeTravel?.();
    if (!atTravelPoint()) { arriveAtStation(); updateHud(); return; }
    showTravelModal();
  }

  function openTravelDialog({ focusDestination } = {}) {
    if (!canTravel() || ui.travelDialog.open) return;
    clearInput();
    onBeforeTravel?.();
    if (!atTravelPoint()) { arriveAtStation(); updateHud(); }
    showTravelModal(focusDestination);
  }

  // Travel still prepares the chosen destination before uploading its scene.
  function preloadDestinations() {
    if (!allowPreload || getPendingCampus()) return;
    for (const id of Object.keys(campuses)) {
      if (id !== getActiveCampus()) getCampusProvider(id)?.prepareScene?.();
    }
  }

  function updateTravelButton() {
    ui.travel.hidden = race.phase !== 'free';
    ui.travel.disabled = !canTravel();
    const campus=getActiveCampus();
    setText(ui.travel, atTravelPoint() ? '选择目的地' : message`到${translate(selectedStation(campus,campuses[campus]).station)}`);
  }

  function updateCampusLabels() {
    const campus = getActiveCampus();
    const info = campuses[campus];
    stage.dataset.campus = campus; setText(ui.campusName, info.name);
    const { labels } = mapDefinition(campus);
    setText(ui.miniButton.querySelector('span'), labels.button);
    setText(ui.mapTitle, labels.title);
    setLanguageAttribute(canvas, 'aria-label', message`${translate(info.name)}三维骑行地图`);
  }

  return {
    openMedalDialog,
    initMedalDialog,
    updateElevationMap,
    canTravel,
    atTravelPoint,
    arriveAtStation,
    requestTravel,
    openTravelDialog,
    preloadDestinations,
    updateTravelButton,
    updateCampusLabels,
  };
}
