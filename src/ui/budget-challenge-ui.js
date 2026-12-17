import { bindGameplayProfile } from '../core/gameplay-profiles.js';
import { getActiveCampus, worldState } from '../core/state.js';
import { clockText, rideWeather } from '../data/weather.js';
import { RIDE_RULES_REVISION, isKnownRideRulesRevision } from '../data/ride-controls.js';
import { challengeIdForResult, issueBudgetChallenge, readBudgetChallenge, readChallengeResult, resultFromBudgetAttempt, verifyChallengeParts } from '../race/budget-challenge.js';
import { BUDGET_CHALLENGE_KEY, mergeChallengeArchives, readChallengeArchive, reviewChallengeEntry } from '../race/budget-challenge-archive.js';
import { raceEnvironmentKey } from '../race/environment-key.js';
import { GHOST_FORMAT } from '../replay/ghost.js';
import { selectedParts } from '../ride/budget.js';
import tuning190 from '../ride/tuning-rules.js';
import { bikePartOptions, vehicleChoices, vehicleTuningChoices, workshopPartLabels } from '../ride/vehicles.js';
import { routeRefForCourse } from '../world/route-resolver.js';
import { resolveContentRoute } from '../runtime/content-catalog.js';
import { courseTitle, message, translate } from './language.js';
import { scheduleLocalSave } from './save-sync.js';

const participantKey = 'szu-litchi-budget-participant-v1';
const lastResultKey = 'szu-litchi-budget-last-result-v1';
const dependencies = {
  resolveRoute: resolveContentRoute,
  rulesFor: revision => isKnownRideRulesRevision(revision) ? tuning190 : null,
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
  const comparison = document.createElement('details');
  comparison.id = 'budgetChallengeCompare';
  comparison.className = 'rcMore';
  comparison.hidden = true;
  board.after(comparison);

  function compareParts(review) {
    const { challenge } = review.verified;
    const vehicle = challenge.vehicle, rules = review.verified.rules;
    const mine = rules.sanitize(vehicle, selectedParts(race, vehicle));
    const slots = vehicle === 'bike' ? Object.entries(bikePartOptions).map(([key, options]) =>
      ({ key, options, label:workshopPartLabels[key] })) : vehicleTuningChoices[vehicle];
    const title = document.createElement('summary');
    title.textContent = translate('对比榜单配装');
    const choice = document.createElement('select');
    choice.setAttribute('aria-label', title.textContent);
    choice.replaceChildren(...review.ranked.map(({ result, place, cost }, index) =>
      new Option(`${place}. ${result.snapshot.participantId.slice(0,8)} · ${timeLabel(result.timeMs)} · ¥${cost}`, String(index))));
    const table = document.createElement('table');
    const render = () => {
      const target = review.ranked[choice.selectedIndex];
      if (!target) return;
      table.replaceChildren();
      const row = (values, header = false) => {
        const line = table.insertRow();
        for (const [index, label] of values.entries()) {
          const cell = document.createElement(header || !index ? 'th' : 'td');
          if (header || !index) cell.scope = header ? 'col' : 'row';
          cell.textContent = label;
          line.append(cell);
        }
        return line;
      };
      row([translate('配件'), translate('当前配装'), translate('榜单配装')], true);
      for (const { key, options, label } of slots) {
        const part = target.result.snapshot.parts[key];
        const name = id => translate(options[id].name) + ' · ¥' + rules.prices[vehicle][key][id];
        const line = row([translate(label), name(mine[key]), name(part)]);
        if (mine[key] !== part) line.className = 'changed';
      }
      row([translate('配装总价'), '¥' + rules.summarize(vehicle, mine).total, '¥' + target.cost]);
    };
    choice.addEventListener('change', render);
    comparison.replaceChildren(title, choice, table);
    comparison.hidden = false;
    render();
  }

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
      option.textContent = `${routeRef.id ?? routeRef.seed ?? routeRef.campus} ${translate(vehicleChoices[vehicle]?.name ?? vehicle)} ¥${budgetLimit}`;
      return option;
    }));
    if (saved.some(({ challenge }) => challenge.challengeId === preference)) select.value = preference;
    const entry = saved.find(({ challenge }) => challenge.challengeId === select.value);
    exportChallenge.disabled = !entry;
    begin.disabled = true;
    refreshExport();
    board.replaceChildren();
    comparison.hidden = true;
    comparison.replaceChildren();
    if (!entry) return null;
    const review = reviewChallengeEntry(entry, dependencies);
    if (review.verified) {
      begin.disabled = review.verified.challenge.rulesRevision !== RIDE_RULES_REVISION;
      const { route, environment, challenge } = review.verified;
      const weatherLabel = [...weather.options].find(option => option.value === environment.weather)?.textContent ?? translate(rideWeather[environment.weather].name);
      const heading = `${courseTitle(route.event)} ${environment.sky?clockText(environment.sky.minute)+' ':''}${weatherLabel} ¥${challenge.budgetLimit}`;
      const parts = selectedParts(race, challenge.vehicle);
      const cost = review.verified.rules.summarize(challenge.vehicle, parts).total;
      const available = challenge.budgetLimit - cost;
      const balance = available < 0 ? message`超预算 ¥${-available}` : message`剩余预算 ¥${available}`;
      summary.textContent = begin.disabled ? `${heading} ${translate('所需规则与当前版本不同。')}`
        : `${heading} · ${translate('当前配装')} ¥${cost} · ${balance}`;
      if (!begin.disabled && review.ranked.length) compareParts(review);
    } else summary.textContent = review.reason;
    for (const row of [...review.ranked, ...review.unverified]) {
      const item = document.createElement('li');
      const { snapshot, timeMs } = row.result;
      const rider = snapshot.participantId.slice(0, 8);
      item.textContent = row.place
        ? `${row.place}. ${rider} ${timeLabel(timeMs)} ¥${row.cost}`
        : `${rider} ${timeLabel(timeMs)} ${row.reason}`;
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
      if (!selected) throw Error(translate('路线码无效或地图不符。'));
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
      if (route.route.campus !== getActiveCampus()) throw Error(message`先前往 ${route.route.campus} 参加挑战。`);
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
