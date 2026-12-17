import { getStorage } from '../core/state.js';
import { workshopBudget } from '../ride/budget.js';
import {
  LOADOUT_KEY, captureLoadoutSlot, defaultVehicleLoadouts, findMatchingLoadoutIndex,
  loadoutBudgetSummary, readLoadoutLibrary, storeLoadoutLibrary,
} from '../ride/loadouts.js';
import { getLanguage, message, setText as setRawText, translate } from './language.js';
import { scheduleLocalSave } from './save-sync.js';

export function createWorkshopLoadouts({
  ui,
  race,
  driverProfile,
  vehicleTunings,
  applyBikeSlot,
  applyPoweredSlot,
}) {
  let library = readLoadoutLibrary();
  let lastRaw = null;
  try { lastRaw = getStorage()?.getItem(LOADOUT_KEY) ?? null; } catch {}
  const selectedIndex = { bike: 0, ebike: 0, chair: 0, trail: 0 };
  let activeVehicle = null;
  let namedVehicle = null;
  let namedSlot = -1;
  let lastLanguage = getLanguage();
  let statusNotice = null;
  let clearNoticeOnRender = false;

  const displaySlotName = slot => slot.customName ? slot.name : translate(slot.name);

  function syncLibraryFromStorage() {
    let raw = null;
    try { raw = getStorage()?.getItem(LOADOUT_KEY) ?? null; } catch {}
    if (raw === lastRaw) return;
    lastRaw = raw;
    library = readLoadoutLibrary();
    namedSlot = -1;
  }

  function currentSetupFor(vehicle) {
    return vehicle === 'bike'
      ? { bike: race.bike, driverProfile }
      : { tuning: vehicleTunings[vehicle] ?? race.rider.tuning?.parts };
  }

  function formatSlotCost(vehicle, slot, limit) {
    const { total, illegal } = loadoutBudgetSummary(vehicle, slot);
    const base = total === 0 && !illegal ? `${translate('原厂')} ¥0` : `¥${total}`;
    const detail = limit !== null && total > limit ? message`超预算 ¥${total - limit}` : '';
    return [base, illegal && translate('违禁'), detail].filter(Boolean).join(' · ');
  }

  function render(vehicle, locked) {
    if (!ui.loadoutSlots) return;
    syncLibraryFromStorage();
    const language = getLanguage();
    const languageChanged = language !== lastLanguage;
    lastLanguage = language;

    if (clearNoticeOnRender) statusNotice = null;
    if (activeVehicle && activeVehicle !== vehicle) statusNotice = null;
    activeVehicle = vehicle;

    const slots = library[vehicle] ?? library.bike;
    const matched = findMatchingLoadoutIndex(vehicle, slots, currentSetupFor(vehicle));
    if (namedVehicle !== vehicle && matched >= 0) selectedIndex[vehicle] = matched;
    const selected = Math.max(0, Math.min(slots.length - 1, selectedIndex[vehicle] ?? 0));
    selectedIndex[vehicle] = selected;

    const { limit } = workshopBudget(race);
    const buttons = slots.map((slot, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'action';
      button.dataset.slot = String(index);
      button.dataset.selected = String(index === selected);
      button.disabled = locked;
      button.setAttribute('aria-pressed', String(index === matched));
      const title = document.createElement('strong');
      title.textContent = `${index + 1} ${displaySlotName(slot)}`;
      const cost = document.createElement('small');
      cost.textContent = formatSlotCost(vehicle, slot, limit);
      button.append(title, cost);
      return button;
    });
    ui.loadoutSlots.replaceChildren(...buttons);

    if (ui.loadoutName) {
      ui.loadoutName.disabled = locked;
      if ((namedVehicle !== vehicle || namedSlot !== selected || languageChanged) && document.activeElement !== ui.loadoutName) {
        ui.loadoutName.value = displaySlotName(slots[selected]);
      }
      namedVehicle = vehicle;
      namedSlot = selected;
    }
    if (ui.loadoutSave) ui.loadoutSave.disabled = locked;
    if (ui.loadoutReset) ui.loadoutReset.disabled = locked;

    if (ui.loadoutStatus) {
      if (statusNotice) {
        setRawText(ui.loadoutStatus, statusNotice);
      } else if (matched >= 0) {
        setRawText(ui.loadoutStatus, message`当前配装 槽位 ${matched + 1}`);
      } else {
        setRawText(ui.loadoutStatus, message`可存入槽位 ${selected + 1}`);
      }
    }
    clearNoticeOnRender = true;
  }

  function applySlot(index) {
    const vehicle = race.rider.vehicle;
    const locked = race.phase === 'count' || race.phase === 'race';
    if (locked) return;
    const slots = library[vehicle] ?? library.bike;
    const slot = slots[index];
    if (!slot) return;
    selectedIndex[vehicle] = index;
    namedVehicle = vehicle;
    namedSlot = index;
    statusNotice = null;
    clearNoticeOnRender = false;
    if (ui.loadoutName) ui.loadoutName.value = displaySlotName(slot);
    if (vehicle === 'bike') applyBikeSlot(slot);
    else applyPoweredSlot(vehicle, slot);
  }

  function saveSelectedSlot() {
    const vehicle = race.rider.vehicle;
    const locked = race.phase === 'count' || race.phase === 'race';
    if (locked) return;
    const slots = library[vehicle] ?? library.bike;
    const selected = Math.max(0, Math.min(slots.length - 1, selectedIndex[vehicle] ?? 0));
    const defaults = defaultVehicleLoadouts(vehicle);
    const saved = captureLoadoutSlot(vehicle, {
      name: ui.loadoutName?.value,
      defaultName: slots[selected]?.name ?? defaults[selected].name,
      templateName: defaults[selected].name,
      bike: race.bike,
      tuning: vehicleTunings[vehicle] ?? race.rider.tuning?.parts,
      driverProfile,
    });
    const nextVehicleSlots = slots.map((slot, index) => index === selected ? saved : slot);
    library = storeLoadoutLibrary({ ...library, [vehicle]: nextVehicleSlots });
    try { lastRaw = getStorage()?.getItem(LOADOUT_KEY) ?? null; } catch {}
    scheduleLocalSave();
    namedVehicle = vehicle;
    namedSlot = selected;
    if (ui.loadoutName) ui.loadoutName.value = displaySlotName(saved);
    statusNotice = message`已存入槽位 ${selected + 1}`;
    clearNoticeOnRender = false;
    render(vehicle, locked);
  }

  function resetSelectedSlot() {
    const vehicle = race.rider.vehicle;
    const locked = race.phase === 'count' || race.phase === 'race';
    if (locked) return;
    const slots = library[vehicle] ?? library.bike;
    const selected = Math.max(0, Math.min(slots.length - 1, selectedIndex[vehicle] ?? 0));
    const defaults = defaultVehicleLoadouts(vehicle);
    const fallback = defaults[selected];
    const nextVehicleSlots = slots.map((slot, index) => index === selected ? fallback : slot);
    library = storeLoadoutLibrary({ ...library, [vehicle]: nextVehicleSlots });
    try { lastRaw = getStorage()?.getItem(LOADOUT_KEY) ?? null; } catch {}
    scheduleLocalSave();
    namedVehicle = vehicle;
    namedSlot = selected;
    if (ui.loadoutName) ui.loadoutName.value = displaySlotName(fallback);
    statusNotice = message`已恢复槽位 ${selected + 1} 默认配装`;
    clearNoticeOnRender = false;
    if (vehicle === 'bike') applyBikeSlot(fallback);
    else applyPoweredSlot(vehicle, fallback);
  }

  function init() {
    ui.loadoutSlots?.addEventListener('click', event => {
      const button = event.target instanceof Element ? event.target.closest('button[data-slot]') : null;
      if (!button) return;
      applySlot(Number(button.dataset.slot));
    });
    ui.loadoutSave?.addEventListener('click', saveSelectedSlot);
    ui.loadoutReset?.addEventListener('click', resetSelectedSlot);
    ui.loadoutName?.addEventListener('keydown', event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      saveSelectedSlot();
    });
  }

  return { init, render };
}
