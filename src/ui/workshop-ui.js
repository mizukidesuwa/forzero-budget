import { clamp } from '../core/math.js';
import { getStorage } from '../core/state.js';
import { defaultRiderSkin } from '../data/rider-skins.js';
import { weatherTraction } from '../data/surfaces.js';
import { budgetClassFor, validSoloBuild } from '../data/solo-budget.js';
import { getOnlineRoom, syncOnlineProfile } from '../online/client.js';
import { coursePaintStats, isPaintUnlocked } from '../race/records.js';
import { workshopBudget } from '../ride/budget.js';
import {
  knownSkinId, registerSkinSpec, removeSkinSpec, renameSkinSpec, riderSkinChoices, skinSpecHash,
} from '../ride/rider-skin.js';
import { tuning190 } from '../ride/tuning-rules.js';
import {
  bicycleAbility, bicycleGravelSpeed, bicyclePaints, bicyclePartKeys,
  bicycleStyle, bicycleStyles, bikeKey, bikePartOptions, brakeChoices, buildBike,
  buildVehicleTuning, frameChoices, gearChoices, normalizeVehicleParts,
  sprintChoices, stockBike, storeDriverProfile, storeVehicleTunings, tyreChoices,
  vehicleTuningChoices, wetBrakeScale, wetGripScale, workshopPartTitle, workshopSpeed,
} from '../ride/vehicles.js';
import { bindText, getLanguage, message, setLabel as setText, setText as setRawText, translate } from './language.js';
import { scheduleLocalSave } from './save-sync.js';
import { createWorkshopLoadouts } from './workshop-loadouts.js';
import { installGarage } from './workshop-layout.js';

const sharedAbilityLabels = [
  '铺装抓地', '低速推力', '直线制动',
  '雨地抓地', '雨地带刹抓地', '雨地直线制动',
];

function sharedWorkshopAbility(tuning, stock) {
  const { gripScale, brakeScale } = weatherTraction.rain;
  const grip = tuning.roadGrip * wetGripScale(tuning, gripScale) * (tuning.rainGrip ?? 1);
  const stockGrip = stock.roadGrip * wetGripScale(stock, gripScale) * (stock.rainGrip ?? 1);
  const gripRatio = grip / stockGrip;
  return [
    tuning.roadGrip / stock.roadGrip,
    tuning.force / stock.force,
    tuning.brakePower / stock.brakePower,
    gripRatio,
    gripRatio * (1 - tuning.brakeTurnLoss) / (1 - stock.brakeTurnLoss),
    tuning.brakePower * wetBrakeScale(tuning, brakeScale) / (stock.brakePower * wetBrakeScale(stock, brakeScale)),
  ];
}

export function createWorkshopController({
  ui,
  race,
  timeLabel,
  previewCourse,
  preferences,
  driverProfile,
  vehicleTunings,
  refreshBicycleModels,
  updateHud,
  savePreferences,
}) {
  const bicycleSelects = [ui.bikeTyres, ui.bikeGears, ui.bikeBrakes, ui.bikeFrame, ui.bikeSprint];
  const bicycleSlots = new Map(bicyclePartKeys.map((slot, index) => [slot, bicycleSelects[index]]));
  const poweredSlots = new Map();
  let renderedPoweredVehicle, renderedPoweredLanguage;
  let refreshGarage, refreshSkinManagement;

  function applyBikeSlot(slot) {
    if (race.rider.vehicle !== 'bike' || race.phase === 'race' || race.phase === 'count') return;
    [ui.bikeTyres.value, ui.bikeGears.value, ui.bikeBrakes.value, ui.bikeFrame.value, ui.bikeSprint.value] =
      bicyclePartKeys.map(key => slot.parts[key] ?? 'stock');
    driverProfile.look = bicycleStyle(slot.look);
    if (isPaintUnlocked(slot.paint)) driverProfile.paint = slot.paint;
    storeDriverProfile(driverProfile);
    installBikeParts();
  }

  function applyPoweredParts(vehicle, parts) {
    const room = getOnlineRoom();
    if (race.phase === 'race' || race.phase === 'count' || room?.state.phase === 'race') return;
    vehicleTunings[vehicle] = normalizeVehicleParts(vehicle, parts);
    race.rider.tuning = buildVehicleTuning(vehicle, vehicleTunings[vehicle]);
    if (!room) {
      storeVehicleTunings(vehicleTunings);
      scheduleLocalSave();
    }
    showBikeSetup();
    if (room) syncOnlineProfile();
  }

  function applySoloParts(vehicle, parts) {
    if (vehicle !== race.rider.vehicle || getOnlineRoom() || race.phase === 'race' || race.phase === 'count' ||
        !validSoloBuild(vehicle, parts, budgetClassFor(preferences.soloBudget))) return;
    if (vehicle !== 'bike') { applyPoweredParts(vehicle, parts); return; }
    for (const [key, control] of bicycleSlots) control.value = parts[key];
    installBikeParts();
  }

  const loadouts = createWorkshopLoadouts({
    ui,
    race,
    driverProfile,
    vehicleTunings,
    applyBikeSlot,
    applyPoweredSlot: (vehicle, slot) => applyPoweredParts(vehicle, slot.parts),
  });

  function renderWorkshopBudget() {
    const { total, limit, over, illegal } = workshopBudget(race);
    const budget = limit === null ? translate('不限预算') : message`预算 ¥${limit}`;
    const detail = over ? message` 超额 ¥${over}` : '';
    setRawText(ui.budgetReadout, message`已用 ¥${total} / ${budget}${detail}`);
    ui.budgetReadout.dataset.over = String(over > 0);
    ui.budgetHighlight.hidden = over === 0;
    ui.budgetNotice.hidden = !illegal;
    const room = getOnlineRoom()?.state;
    setText(ui.budgetNotice, room && !tuning190.roomAllowsIllegal(room) ? '此房间禁止违禁魔改件' : '违禁改装不计榜');
    ui.budgetPicker.disabled = Boolean(getOnlineRoom()) || race.phase === 'count' || race.phase === 'race';
    ui.budgetPicker.value = budgetClassFor(preferences.soloBudget);
    for (const select of ui.bikeSettings.querySelectorAll('[data-over-budget]')) delete select.dataset.overBudget;
  }

  function highlightBudgetParts() {
    const { items, over } = workshopBudget(race);
    const vehicle = race.rider.vehicle;
    const controlFor = slot => vehicle === 'bike' ? bicycleSlots.get(slot) : poweredSlots.get(slot)?.select;
    let first;
    let excess = over;
    for (const item of items.sort((a, b) => b.price - a.price)) {
      if (excess <= 0) break;
      const select = controlFor(item.slot);
      if (!select) continue;
      select.dataset.overBudget = 'true';
      const group = select.closest('details');
      if (group) group.open = true;
      first ??= select;
      excess -= item.price;
    }
    first?.focus();
  }

  function renderWorkshopAbility(panel, ratios) {
    ratios.forEach((ratio, index) => {
      const row = panel.children[index];
      const delta = Math.round((ratio - 1) * 100);
      row.dataset.change = delta > 0 ? 'up' : delta < 0 ? 'down' : 'even';
      row.querySelector('meter').value = clamp(ratio, 0, 1.5);
      setText(row.querySelector('output'), delta === 0 ? '持平' : `${delta > 0 ? '+' : ''}${delta}%`);
    });
  }

  function renderPoweredWorkshop(vehicle, tuned) {
    const stock = buildVehicleTuning(vehicle);
    setText(ui.vehTopSpeed, workshopSpeed(tuned.roadSpeed));
    setText(ui.vehGravel, workshopSpeed(tuned.gravelSpeed));
    setText(ui.vehGrass, workshopSpeed(tuned.grassSpeed));
    renderWorkshopAbility(ui.vehAbility, [
      ...sharedWorkshopAbility(tuned, stock),
      tuned.gravelGrip / stock.gravelGrip, tuned.steerScale / stock.steerScale,
    ]);
  }

  function renderPoweredSlots(vehicle, parts, locked) {
    const slots = vehicleTuningChoices[vehicle];
    const language = getLanguage();
    if (vehicle !== renderedPoweredVehicle || language !== renderedPoweredLanguage) {
      poweredSlots.clear();
      const controls = document.createDocumentFragment();
      for (const { key, label: text, options } of slots) {
        const row = document.createElement('div');
        row.className = 'setting-line';
        const label = document.createElement('label');
        const select = document.createElement('select');
        const note = document.createElement('p');
        note.className = 'bike-note';
        note.id = 'vehNote-' + key;
        select.id = 'vehSlot-' + key;
        select.name = key;
        select.setAttribute('aria-describedby', note.id);
        label.htmlFor = select.id;
        setText(label, text);
        for (const [value, option] of Object.entries(options)) {
          select.append(new Option(workshopPartTitle(vehicle, key, value, translate(option.name), translate('违禁')), value));
        }
        row.append(label, select);
        controls.append(row, note);
        poweredSlots.set(key, { select, note });
      }
      ui.vehSlots.replaceChildren(controls);
      renderedPoweredVehicle = vehicle;
      renderedPoweredLanguage = language;
    }
    for (const { key, options } of slots) {
      const { select, note } = poweredSlots.get(key);
      select.value = parts[key] ?? 'stock';
      select.disabled = locked;
      setText(note, options[select.value]?.note ?? '');
    }
  }

  function renderWorkshop(bike, locked) {
    const look = bicycleStyle(driverProfile.look);
    for (const select of ui.bikeStyles.querySelectorAll('select')) {
      select.value = look[select.name];
      select.disabled = locked;
    }
    setText(ui.bikeGravel, workshopSpeed(bicycleGravelSpeed(bike)));
    renderWorkshopAbility(ui.bikeAbility, [...sharedWorkshopAbility(bike, stockBike), ...bicycleAbility(bike)]);
  }

  function showBikeSetup() {
    const bike = race.bike, vehicle = race.rider.vehicle;
    const locked = race.phase === 'count' || race.phase === 'race', bicycle = vehicle === 'bike';
    ui.vehiclePicker.value = vehicle;
    const roomFixedVeh = Boolean(getOnlineRoom() && (getOnlineRoom().state.vehicleRule ?? 'bike') !== 'any');
    ui.vehiclePicker.disabled = locked || Boolean(race.opponent) || roomFixedVeh;
    ui.bikeParts.hidden = !bicycle;
    ui.motorTuning.hidden = bicycle;
    ui.vehicleNote.hidden = bicycle;
    if (bicycle) {
      const paintStats = coursePaintStats();
      for (const opt of ui.bikePaint.options) {
        const info = bicyclePaints[opt.value];
        if (!info) continue;
        const unlocked = isPaintUnlocked(opt.value, paintStats);
        opt.disabled = !unlocked;
        const name = translate(info.name);
        opt.textContent = unlocked ? name : message`${name}（需${translate(info.unlock)}）`;
      }
      if (!isPaintUnlocked(driverProfile.paint, paintStats)) {
        driverProfile.paint = 'classic';
        storeDriverProfile(driverProfile);
      }
      ui.bikePaint.value = driverProfile.paint;
    }
    ui.bikePaint.disabled = locked || !bicycle;
    const selectedSkin = knownSkinId(driverProfile.skinId);
    ui.riderSkin.replaceChildren();
    for (const [value, label] of Object.entries(riderSkinChoices())) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = value === 'default' ? translate('默认 山地骑手') : label;
      ui.riderSkin.append(option);
    }
    ui.riderSkin.value = selectedSkin;
    ui.riderSkin.disabled = locked || getOnlineRoom()?.state.phase === 'race';
    refreshSkinManagement?.();
    if (!bicycle) {
      const tuned = locked ? race.rider.tuning : buildVehicleTuning(vehicle, vehicleTunings[vehicle]);
      if (!locked) race.rider.tuning = tuned;
      setText(ui.vehicleNote, vehicle === 'trail' ? '长行程越野避震提升碎石抓地。' :
        vehicle === 'ebike' ? '宽齿防滑胎提升碎石抓地。' : '户外越野轮提升碎石抓地。');
      renderPoweredSlots(vehicle, tuned.parts, locked);
      renderPoweredWorkshop(vehicle, tuned);
    }

    ui.bikeTyres.value = bike.tyres;
    ui.bikeGears.value = bike.gears;
    ui.bikeBrakes.value = bike.brakes;
    ui.bikeFrame.value = bike.frame ?? 'stock';
    ui.bikeSprint.value = bike.sprint ?? 'stock';
    ui.bikeTyres.disabled = ui.bikeGears.disabled = ui.bikeBrakes.disabled = ui.bikeFrame.disabled = ui.bikeSprint.disabled = locked || !bicycle;
    ui.bikeLock.hidden = !locked;
    setText(ui.tyreNote, tyreChoices[bike.tyres].note);
    setText(ui.gearNote, gearChoices[bike.gears].note);
    setText(ui.brakeNote, brakeChoices[bike.brakes].note);
    setText(ui.frameNote, frameChoices[bike.frame ?? 'stock'].note);
    setText(ui.sprintNote, sprintChoices[bike.sprint ?? 'stock'].note);
    setText(ui.bikeGrass, (bike.grassSpeed * 3.6).toFixed(1) + ' km/h');
    setText(ui.bikeBrakePower, Math.round(bike.brakePower * 100) + '%');
    setText(ui.bikeBrakeGrip, Math.round(bike.roadGrip * (1 - bike.brakeTurnLoss) / stockBike.roadGrip * 100) + '%');
    setText(ui.bikeTopSpeed, (bike.roadSpeed * 3.6).toFixed(1) + ' km/h');
    setText(ui.bikeGrip, Math.round(bike.roadGrip / stockBike.roadGrip * 100) + '%');
    setText(ui.bikeSprintSpeed, (bike.sprintSpeed * 3.6).toFixed(1) + ' km/h');
    setText(ui.bikeAcceleration, Math.round(bike.force * 100) + '%');
    if (bicycle) renderWorkshop(bike, locked);
    loadouts.render(vehicle, locked);
    renderWorkshopBudget();
    refreshBicycleModels();
    refreshGarage?.();
  }

  function installBikeParts() {
    if (race.rider.vehicle !== 'bike' || !race.setBike(buildBike(ui.bikeTyres.value, ui.bikeGears.value, ui.bikeBrakes.value, ui.bikeFrame.value, ui.bikeSprint.value))) return;
    const room = getOnlineRoom();
    if (!room) {
      const { tyres, gears, brakes, frame, sprint } = race.bike;
      try { getStorage()?.setItem(bikeKey, JSON.stringify({ tyres, gears, brakes, frame, sprint })); } catch {}
      scheduleLocalSave();
    }
    showBikeSetup();
    if (room) syncOnlineProfile();
  }

  function installVehicleTuning(event) {
    const vehicle = race.rider.vehicle;
    const select = event.target;
    const room = getOnlineRoom();
    if (vehicle !== renderedPoweredVehicle || poweredSlots.get(select.name)?.select !== select) return;
    if (select.disabled || race.phase === 'race' || race.phase === 'count' || room?.state.phase === 'race') return;
    const next = Object.fromEntries(Array.from(poweredSlots, ([key, { select }]) => [key, select.value]));
    applyPoweredParts(vehicle, next);
  }

  function applyImportedRiderSkin(spec) {
    const registered = registerSkinSpec(spec);
    if (!registered) throw new Error(translate('模型校验或保存失败。'));
    driverProfile.skinId = registered.spec.id;
    driverProfile.skinVersion = registered.spec.schemaVersion;
    driverProfile.skinSpec = registered.spec;
    driverProfile.skinSpecHash = registered.hash ?? skinSpecHash(registered.spec);
    storeDriverProfile(driverProfile);
    showBikeSetup();
    return registered;
  }

  function renameRiderSkin(id, label) {
    const renamed = renameSkinSpec(id, label);
    if (!renamed) return null;
    const equipped = driverProfile.skinId === id;
    if (equipped) {
      driverProfile.skinSpec = renamed.spec;
      driverProfile.skinSpecHash = renamed.hash;
      storeDriverProfile(driverProfile);
    } else scheduleLocalSave();
    showBikeSetup();
    const room = getOnlineRoom();
    if (equipped && room && room.state.phase !== 'race') syncOnlineProfile();
    return renamed;
  }

  function deleteRiderSkin(id) {
    if (!removeSkinSpec(id)) return false;
    const equipped = driverProfile.skinId === id;
    if (equipped) {
      Object.assign(driverProfile, {
        skinId: 'default', skinVersion: defaultRiderSkin.schemaVersion, skinSpec: null, skinSpecHash: null,
      });
      storeDriverProfile(driverProfile);
    } else scheduleLocalSave();
    showBikeSetup();
    const room = getOnlineRoom();
    if (equipped && room && room.state.phase !== 'race') syncOnlineProfile();
    return true;
  }

  function initWorkshopAbility(panel, names) {
    for (const name of names) {
      const row = document.createElement('div');
      const label = document.createElement('span'); label.id = panel.id + '-' + panel.children.length; bindText(label, () => translate(name));
      const meter = document.createElement('meter'); meter.max = 1.5; meter.value = 1; meter.setAttribute('aria-labelledby', label.id);
      const delta = document.createElement('output');
      row.append(label, meter, delta); panel.append(row);
    }
  }

  function initWorkshop(onSkinRefresh) {
    refreshSkinManagement = onSkinRefresh;
    refreshGarage = installGarage(race, getOnlineRoom, { timeLabel, previewCourse, applySoloParts });
    for (const [slot, select] of bicycleSlots) {
      select.replaceChildren(...Object.entries(bikePartOptions[slot]).map(([key, { name }]) => {
        const option = new Option('', key);
        bindText(option, () => workshopPartTitle('bike', slot, key, translate(name), translate('违禁')));
        return option;
      }));
    }
    ui.vehSlots.addEventListener('change', installVehicleTuning);
    ui.budgetPicker.addEventListener('change', () => {
      if (getOnlineRoom() || race.phase === 'count' || race.phase === 'race') return;
      preferences.soloBudget = budgetClassFor(ui.budgetPicker.value);
      savePreferences();
      race.refreshPreviewRecords();
      renderWorkshopBudget();
      loadouts.render(race.rider.vehicle, false);
      refreshGarage();
      updateHud();
    });
    ui.budgetHighlight.addEventListener('click', highlightBudgetParts);
    loadouts.init();
    for (const [name, { label, choices }] of Object.entries(bicycleStyles)) {
      const row = document.createElement('div'); row.className = 'setting-line';
      const title = document.createElement('label'); title.htmlFor = 'bikeStyle-' + name; bindText(title, () => translate(label));
      const select = document.createElement('select'); select.id = title.htmlFor; select.name = name;
      for (const [key, caption] of Object.entries(choices)) {
        const option = new Option('', key);
        bindText(option, () => translate(caption));
        select.append(option);
      }
      select.addEventListener('change', () => {
        if (race.rider.vehicle !== 'bike' || race.phase === 'race' || race.phase === 'count') return;
        driverProfile.look = bicycleStyle({ ...driverProfile.look, [name]: select.value });
        storeDriverProfile(driverProfile);
        showBikeSetup();
        if (typeof getOnlineRoom() !== 'undefined' && getOnlineRoom()?.state.phase === 'tuning') syncOnlineProfile();
      });
      row.append(title, select); ui.bikeStyles.append(row);
    }
    initWorkshopAbility(ui.bikeAbility, [...sharedAbilityLabels, '冲刺爆发', '草地表现']);
    initWorkshopAbility(ui.vehAbility, [...sharedAbilityLabels, '碎石抓地', '转向响应']);
  }

  return {
    renderWorkshopBudget,
    highlightBudgetParts,
    showBikeSetup,
    installBikeParts,
    applyImportedRiderSkin,
    renameRiderSkin,
    deleteRiderSkin,
    initWorkshop,
  };
}
