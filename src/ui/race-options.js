import { knownLaunchMode } from '../data/modes.js';
import { aiWins } from '../race/ai-results.js';
import { ShadowChase } from '../race/chase.js';
import { courseIsLoop, courseSupportsReverse, getCourseVariant } from '../race/course-variants.js';
import { hasSeedCourses } from '../race/seed-code.js';
import { getLanguage, message } from './language.js';

let winsShown = null;

export function updateRaceOptions(ui, race, locked) {
  const { event, opponent, practice } = race;
  const randomNight = ui.raceMode.querySelector('option[value="blind-random"]');
  randomNight.hidden = randomNight.disabled = !hasSeedCourses(event.campus);
  if (randomNight.disabled && ui.raceMode.value === randomNight.value) ui.raceMode.value = 'blind';
  const readOnly = locked || Boolean(opponent || practice);
  const reverseAllowed = courseSupportsReverse(event);
  const loopAllowed = courseIsLoop(event.baseCourse ?? event);
  ui.courseVariants.hidden = readOnly || Boolean(event.seed) || (!reverseAllowed && !loopAllowed);
  if (!ui.courseVariants.hidden) {
    const reverseOption = ui.courseDirection.querySelector('option[value="reverse"]');
    if (reverseOption) reverseOption.hidden = reverseOption.disabled = !reverseAllowed;
    ui.courseDirection.disabled = !reverseAllowed;
    ui.courseDirection.value = reverseAllowed ? (event.variant?.direction ?? 'forward') : 'forward';
    ui.courseLaps.hidden = !loopAllowed;
    ui.courseLaps.value = String(event.variant?.laps ?? 1);
  }
  const mode = knownLaunchMode(ui.raceMode.value);
  ui.aiOptions.hidden = readOnly || mode === 'solo' || mode === 'blind' || mode === 'blind-random';
  if (!ui.aiOptions.hidden) {
    if (ui.aiCount) ui.aiCount.hidden = mode !== 'team';
    for (const option of ui.aiDifficulty.options) {
      option.hidden = option.disabled = mode === 'chase' && (option.value === 'elite' || option.value === 'personal');
    }
    if (ui.aiDifficulty.selectedOptions[0]?.disabled) ui.aiDifficulty.value = 'standard';
    const vehicle = race.entryVehicle, difficulty = ui.aiDifficulty.value;
    const wins = mode === 'chase' ? ShadowChase.progress.wins : aiWins(event, vehicle, mode, difficulty);
    if (winsShown?.event !== event || winsShown.vehicle !== vehicle || winsShown.wins !== wins ||
        winsShown.mode !== mode || winsShown.difficulty !== difficulty || winsShown.language !== getLanguage()) {
      ui.aiWins.textContent = mode === 'chase' ? message`${wins} 拦截` : message`${wins} 胜`;
      winsShown = { event, vehicle, mode, difficulty, wins, language: getLanguage() };
    }
  } else winsShown = null;
}

export function installRaceOptions(ui, race, selectCourse, refresh) {
  function selectVariant() {
    if (ui.courseVariants.hidden) return;
    const direction = courseSupportsReverse(race.event) ? ui.courseDirection.value : 'forward';
    selectCourse(getCourseVariant(race.event, { direction, laps: Number(ui.courseLaps.value) }));
  }
  ui.courseDirection.addEventListener('change', selectVariant);
  ui.courseLaps.addEventListener('change', selectVariant);
  ui.raceMode.addEventListener('change', refresh);
  ui.aiDifficulty.addEventListener('change', refresh);
  ui.aiCount?.addEventListener('change', refresh);
}
