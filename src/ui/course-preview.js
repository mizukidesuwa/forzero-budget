// @ts-check
import { workshopDurationMs } from '../data/routes.js';
import { getPreferences } from '../core/state.js';
import { clockText, knownWeather, rideWeather } from '../data/weather.js';
import { vehicleBenchmark } from '../race/records.js';
import { drawTrace } from './course-trace.js';
import { courseDescription, courseTitle, getLanguage, message, setText, translate } from './language.js';

/** @typedef {import('../race/time-trial.js').TimeTrial} Trial */
/** @typedef {Trial['event']} Course */

/**
 * The course, its variant and race options remain provisional until Start.
 * @param {Trial} race
 * @param {(ms:number)=>string} timeLabel
 * @param {()=>void} refresh
 */
export function createCoursePreview(race, timeLabel, refresh) {
  const el = (/** @type {string} */ id) => {
    const node = document.getElementById(id);
    if (!node) throw new Error('Missing menu element #' + id);
    return node;
  };
  const field = (/** @type {string} */ id) => /** @type {HTMLSelectElement} */ (el(id));
  const picker = field('coursePicker');
  const options = ['raceMode','aiCount','aiDifficulty'].map(field);
  /** @type {{source:Course, event:Course, values:string[]} | undefined} */
  let draft;
  function render() {
    if (!draft || draft.source !== race.event) {
      draft = {source:race.event, event:race.event, values:options.map(node => node.value)};
    }
    const event = draft.event;
    const en = getLanguage() === 'en', base = event.baseCourse ?? event;
    const vehicle = race.entryVehicle;
    const original = event === race.event;
    const best = race.previewBest(event)?.time;
    const gold = timeLabel(original ? race.medalTimes.gold : vehicleBenchmark(event, vehicle).medals.gold);
    const count = event.stages?.length ?? event.gates.length - 2;
    picker.value = event.id;
    const index = picker.selectedIndex + 1;
    setText(el('rcCourseIndex'), index ? (en ? 'Course ' : '赛道 ') + String(index).padStart(2, '0') :
      (en ? 'Custom course' : '自选赛道'));
    const prefs=getPreferences();
    const weather = knownWeather(prefs.sky ? prefs.weather : event.environment?.weather ?? prefs.weather);
    const gain = event.elevation?.gain;
    setText(el('rcConditions'), (prefs.sky ? clockText(prefs.sky.minute)+' · ' : '') + (weather === 'cycle' ? (en ? 'Shower at 0:15 · Clears at 1:17' : '约 15 秒起雨 · 1 分 17 秒雨停') : translate(prefs.sky && weather==='day'?'晴天':rideWeather[weather].name)) +
      (gain ? (en ? '  Ascent ' : '　爬升 ') + gain.toFixed(1) + ' m' : ''));
    setText(el('rcCourseTitle').firstElementChild, courseTitle(base));
    setText(el('rcCourseTitle').lastElementChild, courseTitle(event).slice(courseTitle(base).length));
    setText(el('courseBrief'), courseDescription(event));
    setText(el('courseFacts'), event.networkEdges ?
      message`${(event.length/1000).toFixed(2)} 公里 · 限时 ${workshopDurationMs(event.length)/60000} 分钟` : event.stages ? message`${(event.length/1000).toFixed(2)} 公里` : message`${Math.round(event.length)} 游戏米`);
    setText(el('goldGoal'), event.stages ? message`${count} 个赛段，金牌 ${gold}` : message`${count} 个检查点，金牌 ${gold}`);
    setText(el('best'), best == null ? '—' : timeLabel(best));
    drawTrace(el('courseTrace'), event);
  }
  return {
    get event() { return draft && draft.source === race.event ? draft.event : race.event; },
    get active() { return Boolean(draft); },
    render,
    /** @param {Course} event */
    browse(event) {
      if (!draft) return;
      draft.event = event;
      refresh();
      render();
    },
    discard() {
      if (!draft) return;
      const { values } = draft;
      options.forEach((node, index) => { node.value = values[index]; });
      draft = undefined;
      picker.value = race.event.id;
      refresh();
    },
    /** @param {(course:Course)=>void} select */
    commit(select) {
      const next = draft && draft.source === race.event ? draft.event : race.event;
      draft = undefined;
      if (next !== race.event) select(next);
    },
  };
}
