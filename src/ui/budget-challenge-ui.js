import { bindGameplayProfile } from '../core/gameplay-profiles.js';
import { getActiveCampus, worldState } from '../core/state.js';
import { LEGACY_RIDE_RULES_REVISION, RIDE_RULES_REVISION } from '../data/ride-controls.js';
import { challengeIdForResult, issueBudgetChallenge, readBudgetChallenge, readChallengeResult, resultFromBudgetAttempt, verifyChallengeParts } from '../race/budget-challenge.js';
import { BUDGET_CHALLENGE_KEY, mergeChallengeArchives, readChallengeArchive, reviewChallengeEntry } from '../race/budget-challenge-archive.js';
import { raceEnvironmentKey } from '../race/environment-key.js';
import { GHOST_FORMAT } from '../replay/ghost.js';
import { selectedParts } from '../ride/budget.js';
import tuning190 from '../ride/tuning-rules.js';
import { vehicleChoices } from '../ride/vehicles.js';
import { coursesByCampus } from '../world/scene-builder.js';
import { resolveRouteRef, routeRefForCourse } from '../world/route-resolver.js';
import { makeNetworkCourse, makeSeedCourse, networkForCampus } from '../world/seed-courses.js';
import { courseTitle, message, translate } from './language.js';
import { scheduleLocalSave } from './save-sync.js';

const participantKey = 'szu-litchi-budget-participant-v1';
const lastResultKey = 'szu-litchi-budget-last-result-v1';
const dependencies = {
  resolveRoute: (route, options) => resolveRouteRef(route, {
    coursesByCampus, makeSeedCourse, networkFor: networkForCampus, makeNetworkCourse, ...options,
  }),
  rulesFor: revision => revision === LEGACY_RIDE_RULES_REVISION || revision === RIDE_RULES_REVISION ? tuning190 : null,
};

function newId() {
  return [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function download(file, name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function installBudgetChallenges({ ui, race, selectCourse, startChallenge, timeLabel }) {
  const panel = document.getElementById('budgetChallengePanel');
  const vehicle = document.getElementById('budgetChallengeVehicle');
  const weather = document.getElementById('budgetChallengeWeather');
  const limit = document.getElementById('budgetChallengeLimit');
  const select = document.getElementById('budgetChallengeSelect');
  const file = document.getElementById('budgetChallengeFile');
  const summary = document.getElementById('budgetChallengeStatus');
  const board = document.getElementById('budgetChallengeBoard');
  const begin = document.getElementById('budgetChallengeStart');
  const exportChallenge = document.getElementById('budgetChallengeExport');
  const exportResult = document.getElementById('budgetChallengeResult');
  const recordReplay = document.getElementById('budgetChallengeRecordReplay');
  const pausedExport = document.getElementById('budgetChallengePauseResult');

  function entries(storage = bindGameplayProfile().storage) {
    return readChallengeArchive(storage?.getItem(BUDGET_CHALLENGE_KEY) ?? null).entries;
  }

  function lastLocalResult() {
    const { storage } = bindGameplayProfile();
    const attemptId = storage?.getItem(lastResultKey);
    if (!attemptId) return null;
    return entries(storage).flatMap(entry => entry.results).find(row => row.snapshot.attemptId === attemptId) ?? null;
  }

  function refreshExport() {
    let available = false;
    try { available = Boolean(lastLocalResult()); } catch (error) { report(error); }
    exportResult.disabled = !available;
    pausedExport.hidden = !available;
  }

  function persist(challenge, results, storage) {
    const incoming = JSON.stringify({ format: 'BudgetChallengeArchive', schemaVersion: 1, entries: [{ challenge, results }] });
    const { raw, conflicts } = mergeChallengeArchives(storage.getItem(BUDGET_CHALLENGE_KEY), incoming);
    if (conflicts.length) throw Error(message`挑战档案有冲突，已保留原记录 ${conflicts.join(', ')}。`);
    storage.setItem(BUDGET_CHALLENGE_KEY, raw);
    scheduleLocalSave();
  }

  function refresh(preference = select.value) {
    const saved = entries();
    select.replaceChildren(...saved.map(({ challenge }) => {
      const option = document.createElement('option');
      option.value = challenge.challengeId;
      const { routeRef, vehicle, budgetLimit } = challenge;
      option.textContent = `${routeRef.id ?? routeRef.seed ?? routeRef.campus} · ${translate(vehicleChoices[vehicle]?.name ?? vehicle)} · ¥${budgetLimit}`;
      return option;
    }));
    if (saved.some(({ challenge }) => challenge.challengeId === preference)) select.value = preference;
    const entry = saved.find(({ challenge }) => challenge.challengeId === select.value);
    exportChallenge.disabled = !entry;
    begin.disabled = true;
    refreshExport();
    board.replaceChildren();
    if (!entry) return null;
    const review = reviewChallengeEntry(entry, dependencies);
    if (review.verified) {
      begin.disabled = review.verified.challenge.rulesRevision !== RIDE_RULES_REVISION;
      const { route, environment, challenge } = review.verified;
      const weatherLabel = [...weather.options].find(option => option.value === environment.weather)?.textContent ?? environment.weather;
      const heading = `${courseTitle(route.event)} · ${weatherLabel} · ¥${challenge.budgetLimit}`;
      summary.textContent = begin.disabled ? `${heading} · ${translate('所需规则与当前版本不同。')}`
        : `${heading} · ${translate('发车前请在车库选好配件。')}`;
    } else summary.textContent = review.reason;
    for (const row of [...review.ranked, ...review.unverified]) {
      const item = document.createElement('li');
      const { snapshot, timeMs } = row.result;
      const rider = snapshot.participantId.slice(0, 8);
      item.textContent = row.place
        ? `${row.place}. ${rider} · ${timeLabel(timeMs)} · ¥${row.cost}`
        : `${rider} · ${timeLabel(timeMs)} · ${row.reason}`;
      board.append(item);
    }
    return { entry, ...review };
  }

  function report(error) {
    summary.textContent = error instanceof Error ? error.message : String(error);
  }

  panel.addEventListener('toggle', () => { if (panel.open) { try { refresh(); } catch (error) { report(error); } } });
  select.addEventListener('change', () => { try { refresh(); } catch (error) { report(error); } });
  document.getElementById('budgetChallengeIssue').addEventListener('click', () => {
    try {
      const selected = routeRefForCourse(race.event);
      if (!selected) throw Error(translate('路线代码无效，或路线不属于当前地图。'));
      const environmentKey = raceEnvironmentKey(race.event, race.captureStartEnvironment({ weather: weather.value }));
      const { challenge } = issueBudgetChallenge({
        challengeId: newId(), routeRef: selected.route, mapRevision: selected.route.mapRevision,
        environmentKey, vehicle: vehicle.value, budgetLimit: Number(limit.value), rulesRevision: RIDE_RULES_REVISION,
      }, dependencies);
      persist(challenge, [], bindGameplayProfile().storage);
      refresh(challenge.challengeId);
    } catch (error) { report(error); }
  });
  document.getElementById('budgetChallengeImport').addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const { storage } = bindGameplayProfile();
    try {
      if (!file.files[0]) return;
      const input = JSON.parse(await file.files[0].text());
      if (input?.format === GHOST_FORMAT) throw Error(translate('预算未核实'));
      if (input?.format === 'ChallengeResult') {
        const challengeId = challengeIdForResult(input);
        const original = entries(storage).find(({ challenge }) => challenge.challengeId === challengeId);
        if (!original) throw Error(translate('请先导入原挑战单。'));
        const verified = readBudgetChallenge(original.challenge, dependencies);
        const { result } = readChallengeResult(verified, input);
        persist(verified.challenge, [result], storage);
        refresh(verified.challenge.challengeId);
      } else {
        const { challenge } = readBudgetChallenge(input, dependencies);
        persist(challenge, [], storage);
        refresh(challenge.challengeId);
      }
    } catch (error) { report(error); }
    finally { file.value = ''; }
  });
  exportChallenge.addEventListener('click', () => {
    try {
      const selected = refresh();
      if (selected) download(selected.entry.challenge, 'FORZERO-BudgetChallenge.json');
    } catch (error) { report(error); }
  });
  function exportLast() {
    const result = lastLocalResult();
    if (result) download(result, 'FORZERO-ChallengeResult.json');
  }
  exportResult.addEventListener('click', exportLast);
  pausedExport.addEventListener('click', exportLast);
  ui.bikeButton.addEventListener('click', refreshExport);
  ui.settingsButton.addEventListener('click', refreshExport);
  begin.addEventListener('click', () => {
    try {
      const selection = refresh();
      if (!selection?.verified) return;
      const { verified } = selection;
      const { challenge, route, environment } = verified;
      if (challenge.rulesRevision !== RIDE_RULES_REVISION) throw Error(translate('所需规则与当前版本不同。'));
      if (route.route.campus !== getActiveCampus()) throw Error(message`请先旅行至挑战地图 ${route.route.campus}。`);
      const selected = selectedParts(race, challenge.vehicle);
      // The bicycle build stores derived performance values alongside its part IDs.
      const partIds = challenge.vehicle === 'bike' && selected
        ? Object.fromEntries(Object.entries(selected).filter(([slot]) => Object.hasOwn(verified.rules.prices.bike, slot)))
        : selected;
      const { parts } = verifyChallengeParts(verified, partIds);
      const { id: profileId, storage } = bindGameplayProfile();
      const participantId = storage.getItem(participantKey) ?? newId();
      storage.setItem(participantKey, participantId);
      const snapshot = {
        challengeId: challenge.challengeId, participantId, budgetLimit: challenge.budgetLimit,
        gameVersion: document.title.split(' ').at(-1),
      };
      const context = {
        mode: 'challenge', profileId, snapshot, launch: { vehicle: challenge.vehicle, parts, environment }, recordReplay: recordReplay.checked,
        onTerminal(attempt) {
          if (!attempt.facts.challengeEligible) return;
          try {
            const result = resultFromBudgetAttempt(verified, attempt);
            persist(challenge, [result], storage);
            storage.setItem(lastResultKey, result.snapshot.attemptId);
            refreshExport();
          } catch (error) { report(error); }
        },
      };
      if (route.route.source === 'network') worldState.customCourses[route.route.campus] = route.event;
      else if (route.event.seed) worldState.seedCourses[route.route.campus] = route.event;
      selectCourse(route.event);
      if (!startChallenge(context)) throw Error(translate('当前无法发车。'));
      ui.seedDialog.close();
    } catch (error) { report(error); }
  });
  refreshExport();
}
