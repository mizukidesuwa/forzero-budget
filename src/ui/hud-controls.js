import { clamp } from '../core/math.js';
import { cameraViews, interfaceScale, knownHudScale, knownStickSize, knownTouchSize, stickSizeRange } from '../data/interface.js';
import { factoryController, factoryMotor, rocketSkill, vehicleSkills } from '../data/vehicle-skills.js';
import { updateDraftHud } from './draft-hud.js';
import { getLanguage, message, setLabel, setLanguageAttribute, setText, translate } from './language.js';

const drivingSurfaceLabels = { paved: '柏油路面', gravel: '碎石路面', grass: '草地', plank: '栈道' };

function updateDriveMeter(meter, fill, output, value) {
  const percent = String(value);
  if (meter.getAttribute('aria-valuenow') === percent) return;
  fill.style.transform = 'scaleX(' + (value / 100) + ')';
  meter.setAttribute('aria-valuenow', percent);
  setText(output, percent + '%');
}

export function createDrivingHud(stage, ui) {
  const touchSkill = stage.querySelector('.touch [data-drive="sprint"]');
  const climate = stage.querySelector('#roadClimate'), loadBar = stage.querySelector('#axleLoad');
  const clock = climate.querySelector('time'), state = climate.querySelector('span');
  const rear = loadBar.firstElementChild, front = loadBar.lastElementChild;
  let shownSkill, shownLanguage;
  return function updateDrivingHud(rider, { grade, surface, roadName, wind, sky }) {
    const en=getLanguage()==='en';
    climate.hidden = sky?.minute == null;
    if(!climate.hidden) {
      const minutes=sky.minute;
      setText(clock,String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0'));
      const tone=sky.rain?'rain':sky.wetness>.01?'drying':minutes<330||minutes>1200?'night':
        minutes<480||minutes>=1030?'twilight':'clear';
      const name={rain:['阵雨','Showers'],drying:['雨后湿地','Wet road'],night:['夜骑','Night'],
        twilight:minutes<720?['晨光','Dawn']:['日落','Dusk'],clear:['晴天','Clear']}[tone];
      const label=['多云','阴天','大雨'].includes(sky.name)?sky.name:sky.name==='小雨湿地'?'小雨':null;
      setText(state,label?translate(label):name[en?1:0]);
      if(climate.dataset.tone!==tone)climate.dataset.tone=tone;
      const wet=Math.round(100*sky.wetness)+'%';
      if(climate.style.getPropertyValue('--saturation')!==wet)climate.style.setProperty('--saturation',wet);
    }
    loadBar.hidden=!Number.isFinite(rider.frontLoad);
    if(!loadBar.hidden) {
      const ratio=Math.round(100*clamp(rider.frontLoad,0,1));
      setText(front,(en?'F ':'前 ')+ratio+'%');
      setText(rear,(en?'R ':'后 ')+(100-ratio)+'%');
      if(loadBar.style.getPropertyValue('--load')!==ratio+'%')loadBar.style.setProperty('--load',ratio+'%');
      loadBar.toggleAttribute('data-slide',Math.abs(rider.frontSlip??0)>.25||Math.abs(rider.rearSlip??0)>.25);
    }
    setText(ui.velocity, String(Math.round(Math.abs(rider.speed) * 3.6)));
    const tenths = Math.round(grade * 1000);
    const sign = tenths === 0 ? '' : tenths > 0 ? '+' : '−';
    setText(ui.slopeGrade, sign + (Math.abs(tenths) / 10).toFixed(1) + '%');
    if (ui.surfaceType.dataset.surface !== surface) ui.surfaceType.dataset.surface = surface;
    setLabel(ui.surfaceType, drivingSurfaceLabels[surface]);
    const location = roadName ? translate(roadName) : '';
    ui.roadName.hidden = !location;
    setText(ui.roadName, location);
    if (ui.roadName.title !== location) setLanguageAttribute(ui.roadName, 'title', location);
    ui.puddleStatus.hidden = !rider.inPuddle;
    updateDraftHud(ui.draftPill, rider.draft);
    ui.windPill.hidden = !wind;
    setText(ui.windPill, wind);

    const rocket = rider.tuning?.rocketBoost;
    const skill = rocket ? rocketSkill : factoryMotor(rider) ? factoryController : vehicleSkills[rider.vehicle];
    const language = getLanguage();
    if (stage.dataset.vehicle !== rider.vehicle) stage.dataset.vehicle = rider.vehicle;
    if (shownSkill !== skill || shownLanguage !== language) {
      shownSkill = skill;
      shownLanguage = language;
      setLabel(touchSkill, skill.action);
      ui.sprintKeys.lastChild.nodeValue = ' ' + translate(skill.action) + ' ';
      setLanguageAttribute(ui.sprintMeter, 'aria-label', translate(skill.meter));
    }

    const load = clamp(Math.max(rider.dynamicLoad ?? 0, rider.gripLoad ?? 0), 0, 1);
    const loadStatus = load > .90 ? 'limit' : load > .72 ? 'high' : 'normal';
    if (ui.gripMeter.dataset.load !== loadStatus) ui.gripMeter.dataset.load = loadStatus;
    updateDriveMeter(ui.gripMeter, ui.gripFill, ui.gripValue, Math.round(100 * (1 - load)));
    updateDriveMeter(ui.sprintMeter, ui.sprintFill, ui.sprintValue, Math.round(rider.energy * 100));
    ui.sprintMeter.parentElement.toggleAttribute('data-skill-active', Boolean(rider.sprinting || rider.skill));
    const idle = rocket ? (rider.rocketTime > 0 ? rocketSkill.cooldown : rocketSkill.ready) : skill.meter;
    setLabel(ui.sprintHint, rider.sprinting ? '冲刺中' : rider.skill || idle);

    const posture = rider.vehicle === 'bike' ? rider.posture : null;
    const showPosture = posture === 'tuck' || posture === 'stand';
    ui.bikePosture.hidden = !showPosture;
    if (showPosture) {
      ui.bikePosture.dataset.posture = posture;
      setLabel(ui.bikePosture, posture === 'tuck' ? '伏身破风' : '站姿踩踏');
    } else delete ui.bikePosture.dataset.posture;
  };
}

export function showCameraMode(stage, ui, view) {
  const { tag, label } = cameraViews[view];
  stage.dataset.cameraView = view;
  setText(ui.cameraModeTag, tag);
  const description = message`切换视角，当前${translate(label)}`;
  setLanguageAttribute(ui.cameraToggle, 'aria-label', description);
  setLanguageAttribute(ui.cameraToggle, 'title', description);
}

export function observeStageControls(stage, controls) {
  new ResizeObserver(([entry]) => {
    stage.style.setProperty('--stage-controls-height', `${entry.target.offsetHeight}px`);
  }).observe(controls);
}

export function applyHudLayout(stage, ui, value) {
  const hudScale = knownHudScale(value);
  stage.dataset.hudScale = hudScale;
  if (hudScale === 'auto') stage.style.removeProperty('--hud-scale');
  else stage.style.setProperty('--hud-scale', hudScale / 100);
  ui.settingsHudAuto.setAttribute('aria-pressed', String(hudScale === 'auto'));
  ui.settingsHudScale.value = hudScale === 'auto' ? interfaceScale.normal : hudScale;
  setLabel(ui.settingsHudScaleValue, hudScale === 'auto' ? '自动' : `${hudScale}%`);
}

export function applyTouchLayout(stage, ui, value, stickValue) {
  const stick = knownStickSize(stickValue);
  stage.style.setProperty('--stick-scale', stick / 100);
  ui.settingsStickSize.value = stick;
  ui.settingsStickSizeValue.value = `${stick}%`;
  ui.settingsStickSize.closest('.setting-line').hidden = !ui.settingsTouchStick.checked;
  const size = knownTouchSize(value);
  stage.style.setProperty('--touch-scale', size / 100);
  ui.settingsTouchSize.value = size;
  ui.settingsTouchSizeValue.value = `${size}%`;
}

export function installHudControls(ui, preferences, applyHud, applyTouch, save) {
  for (const [key, input, apply, { min, max, step } = interfaceScale] of [
    ['hudScale', ui.settingsHudScale, applyHud], ['touchSize', ui.settingsTouchSize, applyTouch],
    ['stickSize', ui.settingsStickSize, applyTouch, stickSizeRange],
  ]) {
    Object.assign(input, { min, max, step });
    const preview = () => {
      preferences[key] = Number(input.value);
      apply();
    };
    input.addEventListener('input', preview);
    input.addEventListener('change', () => { preview(); save(); });
  }
  ui.settingsHudAuto.addEventListener('click', () => {
    preferences.hudScale = 'auto';
    applyHud();
    save();
  });
}
