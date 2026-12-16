import { hasSeedCourses, readSeedCode, weeklySeed } from '../race/seed-code.js';
import { mapDefinition, supportsRouteSource } from '../data/maps.js';
import { getActiveCampus, getStorage, worldState } from '../core/state.js';
import { routeRules } from '../data/routes.js';
import { coursesByCampus } from '../world/scene-builder.js';
import { resolveRouteRef, routeRefForCourse } from '../world/route-resolver.js';
import { makeNetworkCourse, makeSeedCourse, networkForCampus } from '../world/seed-courses.js';
import { message, setLabel as setText, setText as setRawText } from './language.js';

export function createSeedDialogController({
  ui,
  race,
  previewCourse = () => race.event,
  clearInput,
  focusStage,
  populateCoursePicker,
  selectCourse,
  isSeedAvailable,
  setPriorTimestamp,
}) {
  const seedStorageKey = campus => 'szu-litchi-last-seed-' + campus;

  function openSeedDialog() {
    if (!isSeedAvailable() || ui.seedDialog.open || ui.friendDialog.open) return;
    const campus = getActiveCampus(), map = mapDefinition(campus), seed = map.seed;
    let remembered = '';
    if (seed) {
      try { remembered = getStorage()?.getItem(seedStorageKey(campus)) ?? ''; } catch {}
      if (!readSeedCode(remembered, campus)) remembered = '';
    }
    setText(ui.seedCampus, map.display.name);
    setText(ui.seedTitle, seed ? '种子赛道' : '路线代码');
    setText(ui.seedInputLabel, seed ? '种子码 / 路线代码' : '路线代码');
    ui.weeklySection.hidden = ui.weeklyActions.hidden = ui.seedRandom.hidden = !seed;
    ui.seedInput.placeholder = seed ? seed.prefix + seed.version + '-326' : 'R1…';
    ui.seedInput.value = seed ? worldState.seedCourses[campus]?.seed ?? remembered : '';
    ui.weeklyCode.value = seed ? weeklySeed(campus) : '';
    const selected = previewCourse();
    ui.currentRouteCode.value = routeRefForCourse(selected.networkEdges ? selected : race.event)?.code ?? '';
    ui.currentRouteSection.hidden = !ui.currentRouteCode.value;
    setText(ui.seedStatus, seed ? '在同一地图输入种子码或 R1 路线码，重建赛道。' :
      '输入当前地图的 R1 路线代码，或复制当前赛道。');
    clearInput();
    setPriorTimestamp(undefined);
    ui.seedDialog.showModal();
    ui.seedInput.select();
  }

  function chooseSeedCourse(raw) {
    if (!isSeedAvailable()) return;
    const routeInput = String(raw ?? '').trim();
    const campus = getActiveCampus(), seed = mapDefinition(campus).seed;
    if (routeInput.startsWith('R1.')) {
      const [, mapId, type] = routeInput.split('.', 3);
      const source = { f: 'fixed', n: 'network', s: 'seed' }[type];
      if (mapId === campus && source && !supportsRouteSource(campus, source)) {
        setText(ui.seedStatus, '当前地图不支持该路线类型。');
        ui.seedInput.focus();
        return;
      }
      const resolved = resolveRouteRef(routeInput, {
        coursesByCampus, makeSeedCourse, networkFor: networkForCampus, makeNetworkCourse,
      });
      if (!resolved || resolved.route.campus !== getActiveCampus()) {
        setText(ui.seedStatus, '路线码无效或地图不符。');
        ui.seedInput.focus();
        return;
      }
      if (resolved.event.seed) worldState.seedCourses[resolved.event.campus] = resolved.event;
      else if (resolved.route.source === 'network') worldState.customCourses[resolved.event.campus] = resolved.event;
      populateCoursePicker();
      selectCourse(resolved.event);
      ui.seedDialog.close();
      return;
    }
    const code = seed && readSeedCode(routeInput, campus);
    if (!code) {
      if (seed) setRawText(ui.seedStatus, message`请输入种子码（${seed.prefix}${seed.version}- 开头）或 R1 路线代码。`);
      else setText(ui.seedStatus, '请输入 R1 路线代码。');
      ui.seedInput.focus();
      return;
    }
    const previous = worldState.seedCourses[getActiveCampus()];
    const event = previous?.seed === code ? previous : makeSeedCourse(code, getActiveCampus());
    if (!event) {
      setText(ui.seedStatus, '没有可用路线，换个种子。');
      return;
    }
    worldState.seedCourses[getActiveCampus()] = event;
    try { getStorage()?.setItem(seedStorageKey(getActiveCampus()), code); } catch {}
    populateCoursePicker();
    selectCourse(event);
    ui.seedDialog.close();
  }

  function initSeedDialog() {
    let rollover;
    function refreshWeek() {
      clearTimeout(rollover);
      if (!ui.seedDialog.open || !hasSeedCourses(getActiveCampus())) return;
      const now = new Date(), next = new Date(now);
      next.setDate(now.getDate() + 7 - (now.getDay() + 6) % 7);
      next.setHours(0, 0, 0, 0);
      ui.weeklyCode.value = weeklySeed(getActiveCampus(), now);
      rollover = setTimeout(refreshWeek, Math.max(100, next - now + 30));
    }
    ui.seedInput.maxLength = routeRules.maxCodeLength;
    ui.seedButton.addEventListener('click', openSeedDialog);
    ui.seedButton.addEventListener('click', refreshWeek);
    ui.routeCodeButton.addEventListener('click', openSeedDialog);
    window.addEventListener('focus', refreshWeek);
    document.addEventListener('visibilitychange', refreshWeek);
    ui.weeklyPlay.addEventListener('click', () => { refreshWeek(); chooseSeedCourse(ui.weeklyCode.value); });
    ui.weeklyBoard.addEventListener('click', () => {
      refreshWeek();
      const code = ui.weeklyCode.value;
      ui.seedDialog.close();
      worldState.hooks.openFriendDialog?.(code);
    });
    ui.weeklyCopy.addEventListener('click', async () => {
      refreshWeek();
      try {
        await navigator.clipboard.writeText(ui.weeklyCode.value);
      } catch {
        ui.weeklyCode.focus();
        ui.weeklyCode.select();
        if (!document.execCommand?.('copy')) {
          setText(ui.seedStatus, '已选中种子码，请手动复制。');
          return;
        }
      }
      setRawText(ui.seedStatus, message`已复制 ${ui.weeklyCode.value}`);
    });
    ui.currentRouteCopy.addEventListener('click', async () => {
      const code = ui.currentRouteCode.value;
      try { await navigator.clipboard.writeText(code); }
      catch {
        ui.currentRouteCode.focus();
        ui.currentRouteCode.select();
        if (!document.execCommand?.('copy')) {
          setText(ui.seedStatus, '路线代码已选中。');
          return;
        }
      }
      setRawText(ui.seedStatus, message`已复制 ${code}`);
    });
    ui.seedForm.addEventListener('submit', event => {
      event.preventDefault();
      chooseSeedCourse(ui.seedInput.value);
    });
    ui.seedRandom.addEventListener('click', () => {
      const value = Math.floor(Math.random() * 2 ** 32).toString(36).toUpperCase().padStart(7, '0');
      ui.seedInput.value = value;
      chooseSeedCourse(value);
    });
    ui.seedClose.addEventListener('click', () => ui.seedDialog.close());
    ui.seedDialog.addEventListener('close', () => {
      clearTimeout(rollover);
      setPriorTimestamp(undefined);
      clearInput();
      if (!ui.friendDialog.open) focusStage();
    });
  }

  return { openSeedDialog, chooseSeedCourse, initSeedDialog };
}
