import { getActiveCampus } from '../core/state.js';
import { ShadowChase } from '../race/chase.js';
import { raceReviewRows } from '../race/race-review.js';
import { checkpointLabel, message, setLabel as setText, setText as setRawText, translate } from './language.js';
import { budgetLabel, feedbackLabel, gapTone, ghostLabel, signedSeconds } from './presentation-text.js';
import tuning from '../ride/tuning-rules.js';
import { describeBrakeAdvice } from './race-hud.js';
import { applyPendingSaveVehicle } from './save-sync.js';

export function createRaceReviewController({
  ui,
  race,
  preferences,
  mapRows,
  getOnlineRoom,
  getReady,
  getPendingCampus,
  setZoomMap,
  bumpCameraRevision,
  setPriorTimestamp,
  clearInput,
  openMap,
  focusStage,
  updateHud,
  rebuildCourseHud,
  openSettings,
  highlightBudgetParts,
  showFriendStartMismatch,
  syncWeather,
}) {
  ui.reviewGarage.addEventListener('click', () => {
    const run = race.lastRun;
    if (!run?.advice || getOnlineRoom() || getPendingCampus() || race.phase !== 'done') return;
    openSettings('bike');
    if (run.vehicle !== race.rider.vehicle) return;
    const { slot } = run.advice;
    const control = run.vehicle === 'bike' ? ui[slot === 'tyres' ? 'bikeTyres' : 'bikeGears']
      : document.getElementById('vehSlot-' + slot);
    if (control) {
      const group = control.closest('details');
      if (group) group.open = true;
      control.focus();
    }
  });

  function updateCoach() {
    const running = race.phase === 'race' && !race.paused && race.onGuide;
    const track = race.event;
    const advice = describeBrakeAdvice(race, preferences.brakeLine);
    ui.brakeHint.hidden = !advice;
    if (advice) setRawText(ui.brakeHint, advice);

    const stageIndex = track.stages?.findIndex(stage => race.nextGate <= stage.finishGate);
    const completed = track.stages?.[stageIndex < 0 ? track.stages.length - 1 : stageIndex - 1];
    const sector = track.stages ? (completed ? race.stageSector(completed) : null) : race.sector(race.splits.length - 1);
    ui.sectorFeedback.hidden = !sector || race.splits.length < 2;
    if (!ui.sectorFeedback.hidden) {
      setRawText(ui.sectorLabel, checkpointLabel(sector.name));
      setRawText(ui.sectorGap, message`${signedSeconds(sector.delta)} 秒`);
      ui.sectorGap.dataset.gap = gapTone(sector.delta);
    }

    const exit = race.lastCorner;
    ui.exitFeedback.hidden = !running || !exit || race.elapsed - exit.at > 2550;
    if (!ui.exitFeedback.hidden) {
      const target = race.reference.corners[exit.index];
      const delta = target ? Math.round((exit.speed - target.speed) * 3.6) : 0;
      const compare = delta === 0 ? '' : ' ' + (delta > 0 ? '+' : '−') + Math.abs(delta);
      setRawText(ui.exitFeedback, message`出弯 ${Math.round(exit.speed * 3.6)} km/h${compare}`);
    }
  }

  function populateRaceReview() {
    const score = race.lastRun?.score;
    const budget = score?.budgetClass ? budgetLabel(score.budgetClass) + ' · ¥' + tuning.summarize(score.vehicle, score.parts).total + ' · ' : '';
    setRawText(ui.reviewReference, budget + message`对比${ghostLabel(race.reference)}`);
    const rows = raceReviewRows(race).map(({ sector, fromGate, toGate }) => {
      const row = document.createElement('tr');
      const name = document.createElement('th');
      const time = document.createElement('td');
      const gap = document.createElement('td');
      const act = document.createElement('td');
      name.setAttribute('scope', 'row');
      name.textContent = checkpointLabel(sector.name);
      time.textContent = (sector.duration / 1000).toFixed(2);
      gap.textContent = signedSeconds(sector.delta);
      gap.dataset.gap = gapTone(sector.delta);
      if (!getOnlineRoom() && Number.isInteger(fromGate) && Number.isInteger(toGate) &&
          fromGate >= 0 && toGate > fromGate && toGate < race.event.gates.length) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'practice-btn';
        btn.textContent = translate('单练');
        btn.addEventListener('click', () => startSectorPractice(fromGate, toGate));
        act.append(btn);
      }
      row.append(name, time, gap, act);
      return row;
    });
    ui.sectorRows.replaceChildren(...rows);
    ui.raceReview.scrollTop = 0;

    let slowest, biggestLoss;
    race.cornerScores.forEach((score, index) => {
      if (!score) return;
      const target = race.reference.corners[index];
      const delta = score.duration !== null && target?.duration != null ? score.duration - target.duration : null;
      const detail = { corner: race.event.corners[index], speed: score.speed, target, delta };
      if (!slowest || detail.speed < slowest.speed) slowest = detail;
      if (delta > 23 && (!biggestLoss || delta > biggestLoss.delta)) biggestLoss = detail;
    });
    const focus = biggestLoss ?? slowest;
    ui.cornerReview.hidden = !focus;
    if (focus) {
      const title = message`${translate(biggestLoss ? '失时最多' : '最慢出弯')} 第 ${focus.corner.index + 1} 弯`;
      const comparison = focus.target ? message` 影子 ${Math.round(focus.target.speed * 3.6)} km/h` : '';
      const speeds = message`出弯 ${Math.round(focus.speed * 3.6)} km/h${comparison}`;
      setText(ui.reviewCornerName, title);
      const loss = biggestLoss ? message` 慢 ${(focus.delta / 1000).toFixed(2)} 秒` : '';
      setRawText(ui.reviewCornerDetail, message`通往${checkpointLabel(focus.corner.station)}${loss}`);
      setText(ui.reviewCornerSpeed, speeds);
    }
    const highlights = race.lastRun?.feedback?.highlights ?? [];
    ui.reviewFeedback.hidden = !highlights.length;
    setRawText(ui.reviewFeedbackText, highlights.map(feedbackLabel).join(' '));
    const advice = race.lastRun?.advice;
    ui.reviewAdvice.hidden = !advice || Boolean(getOnlineRoom());
    if (advice && !ui.reviewAdvice.hidden) {
      const { reason, name, share, total, cap, excess } = advice;
      const terrain = reason === 'gravel' ? message`碎石路用时占 ${share}%` : message`上坡用时占 ${share}%`;
      setRawText(ui.reviewAdviceText, cap === null ? message`${terrain}，可换「${translate(name)}」，换后配装 ¥${total}。` : excess
        ? message`${terrain}，可换「${translate(name)}」。预算 ¥${cap}，超出 ¥${excess}。`
        : message`${terrain}，可换「${translate(name)}」，换后配装 ¥${total} / ¥${cap}。`);
    }
  }

  function startSectorPractice(fromGate, toGate) {
    if (!getReady() || getOnlineRoom() || getPendingCampus() || race.event.campus !== getActiveCampus()) return;
    const gates = race.event.gates;
    if (fromGate < 0 || toGate <= fromGate || toGate >= gates.length) return;
    if (!race.checkStartEnvironment()) {
      showFriendStartMismatch();
      return;
    }
    applyPendingSaveVehicle({ restarting: true });
    clearInput();
    if (race.startPractice(fromGate, toGate) === false) {
      if (race.startFailure === 'environment') showFriendStartMismatch();
      else {
        openSettings('bike');
        highlightBudgetParts();
      }
      return;
    }
    ShadowChase.stop();
    syncWeather();
    setZoomMap(true);
    bumpCameraRevision();
    setPriorTimestamp(performance.now());
    openMap(false);
    focusStage();
    updateHud();
  }

  function renderMapStationExtras() {
    const canPractice = !getOnlineRoom() && race.phase !== 'race' && race.phase !== 'count';
    const showSplits = Boolean(race.lastRun?.splits?.length && race.splits.length);
    for (let i = 0; i < mapRows.length; i++) {
      const row = mapRows[i];
      row.querySelector('.map-sector-meta')?.remove();
      if (i === 0) continue;
      const meta = document.createElement('span');
      meta.className = 'map-sector-meta';
      if (showSplits && race.splits[i] !== undefined) {
        const sec = race.sector(i);
        if (sec) {
          const badge = document.createElement('span');
          badge.className = 'map-sector-delta';
          badge.dataset.gap = gapTone(sec.delta);
          badge.textContent = `${(sec.duration / 1000).toFixed(2)}s ${signedSeconds(sec.delta)}`;
          meta.append(badge);
        }
      }
      if (canPractice) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'practice-btn';
        btn.textContent = translate('单练');
        btn.addEventListener('click', () => startSectorPractice(i - 1, i));
        meta.append(btn);
      }
      if (meta.childNodes.length) row.append(meta);
    }
  }

  function exitSectorPractice() {
    if (!race.practice) return;
    clearInput();
    race.practice = null;
    race.freeRide();
    rebuildCourseHud();
    updateHud();
    focusStage();
  }

  return {
    updateCoach,
    populateRaceReview,
    startSectorPractice,
    renderMapStationExtras,
    exitSectorPractice,
  };
}
