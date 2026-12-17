import { installKeyboardSettings } from './keyboard-settings.js';
import { clamp } from '../core/math.js';
import { getStorage } from '../core/state.js';
import { cameraViews, knownHudDetail, knownSoundVolume, soundVolumeRange } from '../data/interface.js';
import { frameLimit, frameTiming } from '../data/frame-timing.js';
import { rideModeNames, selectedRideMode } from '../data/ride-controls.js';
import { fixedShortEdges, knownGraphicsQuality, knownShortEdge } from '../data/display-resolution.js';
import { peerSkinVisibility } from '../online/room-session.js';
import sharedSkinRules from '../data/shared-rules.cjs';
import { skinDocument, studioEditPrompt } from '../ride/skin-studio.js';
import { inspectSkinImport } from './workshop-skin-import.js';
import { skinStudioPrompt, riderSkinPrompt, riderSkinRefinePrompt } from '../data/rider-skin-prompt.js';
import { riderSkinRules, skinDeleteConfirmMs } from '../data/rider-skins.js';
import { getOnlineRoom, showOnlineDialog, syncOnlineProfile } from '../online/client.js';
import { ShadowChase } from '../race/chase.js';
import { isPaintUnlocked } from '../race/records.js';
import { climateAt, clockText, londonPeriod, parseClock, presetSky, skySetting, weatherType } from '../data/weather.js';
import { installSettingsIndex } from './control-groups.js';
import { extractSkinJsonText, knownSkinId, riderSkinRegistry, skinForProfile, skinSpecHash } from '../ride/rider-skin.js';
import { bicyclePaints, knownPaint, riderName, storeDriverProfile, vehicleChoices } from '../ride/vehicles.js';
import { knownWindMode } from '../world/environment.js';
import { knownTrafficPreference, trialSkyTime, trialSunTime } from '../world/traffic.js';
import { applySoundVolume } from './audio.js';
import { applyHudLayout, applyTouchLayout, installHudControls, showCameraMode } from './hud-controls.js';
import { localActivityExitLabel } from './mode-hud.js';
import {
  bindText, getLanguage, message, setLanguageAttribute, setLabel as setText, translate,
} from './language.js';
import { exportSaveFile, importSaveFile, scheduleLocalSave } from './save-sync.js';
import { refreshMapPackageControls, resetMapPackageDelete } from './map-package-controls.js';
import { installWorkshopSkinPreview } from './workshop-skin-preview.js';

export function createSettingsController({
  frameDiagnostics,
  touchDevice,
  previousRide,
  ui,
  race,
  stage,
  preferences,
  prefKey,
  driverProfile,
  getReady,
  getPendingCampus,
  getSettingsOpen,
  setSettingsOpen,
  dismissMenu,
  setPriorTimestamp,
  bumpCameraRevision,
  bumpGraphicsRevision,
  clearInput,
  focusStage,
  openMap,
  rebuildCourseHud,
  updateHud,
  syncWeather,
  refreshBicycleModels,
  workshop,
}) {
  const cameraOrder = Object.keys(cameraViews);
  const period=document.getElementById('londonDay');
  const flow=document.getElementById('timeFlow');
  const time=document.getElementById('rideTime');
  const minutes=document.getElementById('rideMinutes');
  const presets=[...document.querySelectorAll('#skyControls [data-minute]')];
  const london=()=>race.event.campus==='bloomsbury' && !race.rideEnvironment;
  let lastPeriod='6';

  function showMinute(minute) {
    time.value=clockText(minute);
    minutes.value=String(minute);
    for(const button of presets)button.setAttribute('aria-pressed',String(Number(button.dataset.minute)===minute));
  }

  function showSky(){
    const room=getOnlineRoom()?.state;
    const source=room ?? preferences;
    const legacyPeriod=london()&&!room ? londonPeriod(source.londonDay) : '6';
    const weather=room || source.sky ? source.weather : race.event.environment?.weather ?? source.weather;
    const sky=source.sky ?? presetSky(weather,legacyPeriod);
    const real=legacyPeriod==='real' && (source.sky || weather==='cycle');
    period.querySelector('[value="real"]').hidden=!london()||Boolean(room);
    period.value=real?'real':sky.period;
    flow.checked=period.value!=='fixed';
    document.getElementById('londonDayRow').hidden=!flow.checked;
    if(flow.checked && !real)lastPeriod=period.value;
    const phase=room || race.rideEnvironment ? null : trialSunTime(race) ?? (weather==='cycle'?trialSkyTime(race):null);
    showMinute(phase==null?sky.minute:climateAt(phase).minute);
    ui.settingsWeather.value=weatherType(weather);
    document.getElementById('skyControls').disabled=Boolean(room);
    document.getElementById('weatherControls').disabled=Boolean(room);
    document.getElementById('roomSkyHint').hidden=!room;
  }

  function editSky(changeTime) {
    if(getOnlineRoom())return;
    const minute=parseClock(time.value);
    if(minute==null){showSky();return;}
    const speed=period.value;
    if(speed!=='fixed' && speed!=='real')lastPeriod=speed;
    if(changeTime || !preferences.sky){
      const start=changeTime ? minute : presetSky(race.event.environment?.weather ?? preferences.weather).minute;
      preferences.sky=skySetting({minute:start,period:speed==='real'?'fixed':speed});
      preferences.londonDay=speed;
      race.sunOrigin=changeTime ? race.freeClock : 0;
    }
    preferences.weather=weatherType(ui.settingsWeather.value);
    flow.checked=speed!=='fixed';
    document.getElementById('londonDayRow').hidden=!flow.checked;
    showMinute(minute);
    saveEnvironmentPreferences();
  }

  function setMinute(minute) {
    if(minute==null){showSky();return;}
    if(period.value==='real')period.value='fixed';
    showMinute(minute);
    editSky(true);
  }
  const skinGroup = document.getElementById('riderSkinGroup');
  const skinManage = document.getElementById('riderSkinManage');
  const skinName = document.getElementById('riderSkinName');
  const skinDelete = document.getElementById('riderSkinDelete');
  const skinControlsLocked = () => race.phase === 'race' || race.phase === 'count' || getOnlineRoom()?.state.phase === 'race';
  let refreshBindings;
  let skinPreview;
  let managedSkin = null, skinDeleteTimer = null;
  let selectDisplaySection = null;
  let guideReturnScroll = null;
  const escapeHint = document.getElementById('settingsEscapeHint');

  function resetSkinDelete() {
    if (skinDeleteTimer === null) return;
    clearTimeout(skinDeleteTimer);
    skinDeleteTimer = null;
    setText(skinDelete, '删除皮肤');
    setText(ui.riderSkinStatus, '');
  }

  function refreshSkinManagement() {
    const id = knownSkinId(ui.riderSkin.value);
    const spec = id === 'default' ? null : riderSkinRegistry[id];
    skinManage.hidden = !spec || skinControlsLocked();
    if (skinManage.hidden || managedSkin?.id !== spec?.id) resetSkinDelete();
    if (managedSkin?.id !== spec?.id || managedSkin?.label !== spec?.label) skinName.value = spec?.label ?? '';
    managedSkin = spec;
  }

  function installSkinManagement() {
    bindText(skinDelete, () => translate(skinDeleteTimer === null ? '删除皮肤' : '确认删除'));
    function selectedSkin() {
      refreshSkinManagement();
      return ui.settingsDialog.open && skinGroup.open && !skinManage.hidden ? managedSkin : null;
    }

    document.getElementById('riderSkinRename').addEventListener('click', () => {
      const spec = selectedSkin();
      if (!spec) return;
      resetSkinDelete();
      const label = skinName.value.trim();
      if (!label || label.length > riderSkinRules.maxLabelLength) {
        setText(ui.riderSkinStatus, message`请输入 1–${riderSkinRules.maxLabelLength} 个字符的皮肤名称。`);
        return;
      }
      const renamed = workshop.renameRiderSkin(spec.id, label);
      if (renamed) skinName.value = renamed.spec.label;
      setText(ui.riderSkinStatus, renamed ? message`皮肤已改名为 ${renamed.spec.label}。` : '无法保存皮肤名称。');
    });

    skinDelete.addEventListener('click', () => {
      const spec = selectedSkin();
      if (!spec) return;
      if (skinDeleteTimer === null) {
        skinDeleteTimer = setTimeout(resetSkinDelete, skinDeleteConfirmMs);
        setText(skinDelete, '确认删除');
        setText(ui.riderSkinStatus, '再次点击确认删除此皮肤。');
        return;
      }
      resetSkinDelete();
      const deleted = workshop.deleteRiderSkin(spec.id);
      if (deleted) ui.riderSkin.focus({ preventScroll: true });
      setText(ui.riderSkinStatus, deleted ? '皮肤已删除。' : '无法删除皮肤。');
    });

    document.getElementById('riderSkinLoadDraft').addEventListener('click', () => {
      const spec = selectedSkin();
      if (!spec) return;
      resetSkinDelete();
      skinPreview.release();
      ui.riderSkinImport.value = skinDocument(spec);
      ui.riderSkinImport.select();
      skinPreview.previewDraft();
    });

    document.getElementById('riderSkinExport').addEventListener('click', () => {
      const spec = selectedSkin();
      if (!spec) return;
      resetSkinDelete();
      const url = URL.createObjectURL(new Blob([skinDocument(spec)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${spec.id}.json`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    skinGroup.addEventListener('toggle', () => { if (!skinGroup.open) resetSkinDelete(); });
  }

  function showResolutionControls() {
    for (const value of ['sharp', 'fast']) {
      const option = ui.settingsResolution.querySelector(`option[value="${value}"]`);
      option.disabled = option.hidden = preferences.resolution !== value;
    }
    ui.settingsResolution.value = preferences.resolution;
    ui.fixedResolutionRow.hidden = preferences.resolution !== 'fixed';
    ui.fixedResolution.value = String(preferences.fixedShortEdge);
  }

  function updateResolutionOptions(width, height) {
    for (const option of ui.fixedResolution.options) {
      const scale = Number(option.value) / Math.min(width, height);
      option.textContent = Math.round(width * scale) + ' × ' + Math.round(height * scale);
    }
  }

  let shownWidth, shownHeight, shownSamples, shownFxaa, shownLanguage, shownLimit;
  function updateGraphicsStatus(frame, limited) {
    const language = getLanguage();
    if (shownWidth === frame.viewWidth && shownHeight === frame.viewHeight && shownSamples === frame.samples &&
        shownFxaa === frame.fxaa && shownLanguage === language && shownLimit === limited) return;
    shownWidth = frame.viewWidth;
    shownHeight = frame.viewHeight;
    shownSamples = frame.samples;
    shownFxaa = frame.fxaa;
    shownLanguage = language;
    shownLimit = limited;
    const aa = frame.samples ? frame.samples + '× MSAA + FXAA' : frame.fxaa ? 'FXAA' : translate('抗锯齿已关闭');
    setText(ui.settingsStatus, shownWidth + ' × ' + shownHeight + ' ' + aa);
    if (ui.resolutionLimit.hidden === limited) ui.resolutionLimit.hidden = !limited;
  }

  function applyHudScale() {
    const detail=knownHudDetail(preferences.hudDetail);
    ui.settingsHudDetail.value=detail;
    stage.dataset.hudDetail=detail;
    applyHudLayout(stage, ui, preferences.hudScale);
  }

  function applyTouchSize() {
    const stick=preferences.touchStick!==false;
    ui.settingsTouchStick.checked=stick;
    stage.toggleAttribute('data-touch-buttons',!stick);
    ui.settingsSwapHands.checked=preferences.swapHands===true;
    stage.toggleAttribute('data-swap-hands',ui.settingsSwapHands.checked);
    applyTouchLayout(stage, ui, preferences.touchSize, preferences.stickSize);
  }

  function updateVolumeControl() {
    const value = preferences.soundVolume;
    ui.soundVolume.value = String(value);
    ui.soundVolumeValue.value = `${value}%`;
    applySoundVolume();
  }

  function showRideMode() {
    const rule = getOnlineRoom()?.state?.rideModeRule;
    const locked = Object.hasOwn(rideModeNames, rule);
    const mode = selectedRideMode(preferences, rule);
    ui.settingsRideMode.value = mode;
    ui.settingsRideMode.disabled = locked;
    const active = race.rideEnvironment?.rideMode;
    const hint = locked ? '房主指定，离房后恢复个人选择' :
      active && active !== mode ? '本次发车已锁定，下次发车生效' :
      mode === 'pro' ? '稳刹过弯、回正补油收益更高。重刹可锁轮，侧滑需手动救车' :
      mode === 'advanced' ? '轻带刹入弯，回正再加速。防滑和空中辅助减少' : '自动防滑，空中辅助回正';
    setText(ui.rideModeHint, hint);
  }

  function setPersonalRideMode(value) {
    const room = getOnlineRoom()?.state;
    if (Object.hasOwn(rideModeNames, value) && (!room || room.rideModeRule === 'free' && room.phase !== 'race')) {
      preferences.rideMode = value;
      storePreferences();
    }
    showRideMode();
  }

  function fillPreferences() {
    refreshBindings?.();
    showResolutionControls();
    ui.settingsGraphicsQuality.value = preferences.graphicsQuality;
    ui.settingsFrameLimit.value = preferences.frameLimit;
    ui.settingsAA.value = preferences.aa;
    ui.settingsGhost.checked = preferences.ghost;
    ui.settingsResume.checked = preferences.resumeRide === true;
    ui.settingsBrakeLine.checked = preferences.brakeLine;
    showRideMode();
    if (ui.settingsCameraMotion) ui.settingsCameraMotion.checked = preferences.cameraMotion === true;
    if (ui.settingsFps) ui.settingsFps.checked = preferences.fps !== false;
    showSky();
    if (ui.settingsSound) ui.settingsSound.checked = preferences.sound !== false;
    updateVolumeControl();
    applyTouchSize();
    applyHudScale();
    if (stage.dataset.cameraView !== preferences.cameraView) bumpCameraRevision();
    showCameraMode(stage, ui, preferences.cameraView);
    ui.settingsTrafficHints.checked = preferences.trafficHints !== false;
    ui.settingsTraffic.value = preferences.traffic;
    ui.settingsTraffic.disabled = Boolean(getOnlineRoom());
    ui.settingsCollision.disabled = Boolean(getOnlineRoom()) || preferences.traffic === 'off';
    ui.settingsCollision.checked = preferences.collision === true;
    if (ui.settingsWindSpeed) ui.settingsWindSpeed.value = String(preferences.windSpeed ?? 0);
    ui.settingsWindMode.value = knownWindMode(preferences.windMode);
    if (ui.settingsWindDir) ui.settingsWindDir.value = String(preferences.windDir ?? 0);
  }

  function storePreferences() {
    try { getStorage()?.setItem(prefKey, JSON.stringify(preferences)); } catch {}
    scheduleLocalSave();
  }

  function savePreferences() {
    storePreferences();
    bumpGraphicsRevision();
  }

  function saveEnvironmentPreferences() {
    savePreferences();
    race.refreshPreviewRecords();
    syncWeather();
    updateHud();
  }

  function cycleCamera() {
    if (!getReady() || getPendingCampus()) return;
    preferences.cameraView = cameraOrder[(cameraOrder.indexOf(preferences.cameraView) + 1) % cameraOrder.length];
    bumpCameraRevision();
    showCameraMode(stage, ui, preferences.cameraView);
    savePreferences();
  }

  function isFullscreen() {
    return document.fullscreenElement === stage || stage.classList.contains('expanded');
  }

  function updateBackAction() {
    const inMenu = ui.gameMenu.open, inGarage = !ui.bikeSettings.hidden;
    const active = (race.phase === 'race' || race.phase === 'count') && !race.paused;
    const previous = !inGarage && ui.gameMenu.dataset.page === 'menuHome' ? '返回主菜单' : '返回';
    setText(ui.settingsContinue, guideReturnScroll !== null ? '返回设置' :
      inMenu ? previous : active ? '继续比赛' : '返回骑行');
    escapeHint.hidden = inGarage || (!inMenu && guideReturnScroll === null) || active;
  }

  function updateSettingsActions() {
    showRideMode();
    const active = race.phase === 'race' || race.phase === 'count';
    const environmentLocked = Boolean(race.rideEnvironment) && (active || ShadowChase.isRunning());
    updateBackAction();
    ui.recover.hidden = race.phase !== 'race';
    const exitLabel = getOnlineRoom() ? '' : localActivityExitLabel(race.phase, ShadowChase);
    ui.settingsExit.hidden = !exitLabel;
    if (exitLabel) setText(ui.settingsExit, exitLabel);
    ui.settingsUnfullscreen.hidden = !isFullscreen();
    setText(ui.settingsState, environmentLocked ? '环境设置下场生效' : active && race.paused ? '已暂停' : '');
    ui.settingsState.hidden = !environmentLocked && !(active && race.paused);
    refreshSkinManagement();
  }

  function showFrameReport() {
    const report = frameDiagnostics.snapshot();
    const output = document.getElementById('frameReport');
    if (!report.frames) {
      setText(output, '返回骑行后开始统计。');
      return;
    }
    const { slowMs, severeMs } = frameTiming;
    const ms = value => value.toFixed(1);
    const dimensions = report.width + ' × ' + report.height;
    setText(output, [
      message`骑行 ${(report.durationMs / 1000).toFixed(1)} 秒 平均 ${(report.frames * 1000 / report.durationMs).toFixed(1)} FPS`,
      message`≥ ${slowMs} ms 共 ${report.slow} 帧，其中 ≥ ${severeMs} ms 共 ${report.severe} 帧`,
      message`最长连续慢帧 ${report.longestRun} 帧 最长间隔 ${ms(report.worstMs)} ms`,
      message`最长间隔前的回调 ${ms(report.callbackMs)} ms`,
      message`模拟 ${ms(report.simulationMs)} ms 场景绘制 ${ms(report.sceneMs)} ms`,
      report.resized ? message`当帧渲染尺寸变为 ${dimensions}` : message`当帧渲染尺寸 ${dimensions}（未变）`,
      message`自动降低场景分辨率共 ${report.reducedFrames} 帧`,
    ].join('\n'));
  }

  function updateSettingsLabels() {
    refreshBindings?.();
    showFrameReport();
    const garage = !ui.bikeSettings.hidden, guide = ui.guideSettings && !ui.guideSettings.hidden;
    setText(ui.settingsTitle, garage ? '车库' : guide ? '玩法说明' : '设置');
    if (ui.settingsGuideBtn) ui.settingsGuideBtn.hidden = garage || guide;
    updateBackAction();
  }

  function commitDriverName() {
    const name = riderName(ui.driverName.value);
    ui.driverName.value = name;
    if (driverProfile.name === name) return;
    driverProfile.name = name;
    storeDriverProfile(driverProfile);
    updateHud();
  }

  function setSettingsPanel(panel = 'display', section = '') {
    if (panel !== 'display') resetMapPackageDelete();
    if (panel !== 'display' && !ui.displaySettings.hidden) commitDriverName();
    const garage = panel === 'bike', guide = panel === 'guide';
    ui.displaySettings.hidden = garage || guide;
    ui.bikeSettings.hidden = !garage;
    if (ui.guideSettings) ui.guideSettings.hidden = !guide;
    if (!garage && !guide && section) selectDisplaySection?.(section);
    ui.settingsDialog.scrollTop = 0;
    updateSettingsLabels();
    if (garage) workshop.showBikeSetup();
    else if (!guide) ui.driverName.value = driverProfile.name;
  }

  function openSettings(panel = 'display', section = '') {
    if (getSettingsOpen() || getPendingCampus() || (getOnlineRoom() && (panel !== 'bike' || getOnlineRoom().state.phase === 'race'))) return;
    guideReturnScroll = null;
    clearInput(); setPriorTimestamp(undefined); setSettingsOpen(true);
    showSky();
    setSettingsPanel(panel, section);
    refreshMapPackageControls();
    updateSettingsActions();
    ui.settingsDialog.showModal();
    ui.settingsContinue.focus({ preventScroll: true });
  }

  function backFromSettings() {
    if (guideReturnScroll === null) return closeSettings();
    const scroll = guideReturnScroll;
    guideReturnScroll = null;
    setSettingsPanel('display');
    ui.settingsDialog.scrollTop = scroll;
    ui.settingsGuideBtn.focus({ preventScroll: true });
  }

  function closeSettings() {
    if (!getSettingsOpen()) return;
    guideReturnScroll = null;
    if (!ui.displaySettings.hidden) commitDriverName();
    setSettingsOpen(false); setPriorTimestamp(undefined); clearInput();
    resetSkinDelete();
    resetMapPackageDelete();
    managedSkin = null;
    skinPreview?.reset();
    ui.settingsDialog.close();
    // Restore actions such as station travel before the next input, even on a slow frame.
    updateHud();
    if (getOnlineRoom()) {
      if (getOnlineRoom().state.phase !== 'race') { syncOnlineProfile(); showOnlineDialog(); }
      else focusStage();
      return;
    }
    focusStage();
  }

  function updateFullscreenLabels(expanded) {
    const label = translate(expanded ? '退出全屏' : '全屏');
    setLanguageAttribute(ui.expand, 'aria-label', label);
    setLanguageAttribute(ui.expand, 'title', label);
  }

  async function leaveFullscreen() {
    if (stage.classList.contains('expanded')) stage.classList.remove('expanded');
    if (document.fullscreenElement === stage) {
      try { await document.exitFullscreen(); } catch {}
    }
    const expanded = isFullscreen();
    updateFullscreenLabels(expanded);
    if (getSettingsOpen()) updateSettingsActions();
  }

  function quitTrial() {
    if (race.phase === 'free' && !ShadowChase.active) return;
    ShadowChase.stop();
    clearInput();
    race.opponent = null;
    race.extraOpponents = [];
    race.abandon(); bumpCameraRevision(); setPriorTimestamp(undefined);
    refreshBicycleModels();
    openMap(false); rebuildCourseHud(); updateHud();
    closeSettings(); focusStage();
    if (isFullscreen()) void leaveFullscreen();
  }

  function initSettings(initMapReplay) {
    refreshBindings=installKeyboardSettings(preferences,storePreferences,clearInput);
    selectDisplaySection = installSettingsIndex()?.selectBySection ?? null;
    document.getElementById('resetFrameReport').addEventListener('click', () => {
      frameDiagnostics.reset();
      showFrameReport();
    });
    workshop.initWorkshop(refreshSkinManagement);
    initMapReplay();
    for (const edge of fixedShortEdges) ui.fixedResolution.add(new Option(String(edge), String(edge)));
    fillPreferences();
    ui.driverName.value = driverProfile.name;
    for (const [choices, select] of [[vehicleChoices, ui.vehiclePicker], [bicyclePaints, ui.bikePaint]]) {
      for (const [value, choice] of Object.entries(choices)) {
        const option = document.createElement('option');
        option.value = value;
        bindText(option, () => translate(choice.name));
        select.appendChild(option);
      }
    }
    ui.driverName.addEventListener('change', commitDriverName);
    ui.vehiclePicker.addEventListener('change', () => {
      const choice = ui.vehiclePicker.value;
      if (!race.setVehicle(choice)) { workshop.showBikeSetup(); return; }
      if (getOnlineRoom()) syncOnlineProfile();
      else {
        driverProfile.vehicle = choice;
        storeDriverProfile(driverProfile);
      }
      workshop.showBikeSetup();
      rebuildCourseHud();
      updateHud();
      updateSettingsActions();
    });
    ui.bikePaint.addEventListener('change', () => {
      if (race.rider.vehicle !== 'bike' || race.phase === 'race' || race.phase === 'count' || !isPaintUnlocked(ui.bikePaint.value)) { workshop.showBikeSetup(); return; }
      driverProfile.paint = knownPaint(ui.bikePaint.value);
      storeDriverProfile(driverProfile);
      workshop.showBikeSetup();
      if (typeof getOnlineRoom() !== 'undefined' && getOnlineRoom()?.state.phase === 'tuning') syncOnlineProfile();
    });
    ui.riderSkin.addEventListener('change', () => {
      resetSkinDelete();
      if (skinControlsLocked()) { workshop.showBikeSetup(); return; }
      const skinId = knownSkinId(ui.riderSkin.value);
      const selectedSkin = skinForProfile({ skinId });
      driverProfile.skinId = skinId;
      driverProfile.skinVersion = selectedSkin.schemaVersion;
      if (skinId === 'default') {
        delete driverProfile.skinSpec;
        delete driverProfile.skinSpecHash;
      } else if (selectedSkin.class === 'model') {
        driverProfile.skinSpec = selectedSkin;
        driverProfile.skinSpecHash = skinSpecHash(selectedSkin);
      } else {
        delete driverProfile.skinSpec;
        delete driverProfile.skinSpecHash;
      }
      storeDriverProfile(driverProfile);
      workshop.showBikeSetup();
      if (typeof getOnlineRoom() !== 'undefined' && getOnlineRoom()?.state.phase === 'tuning') syncOnlineProfile();
    });
    skinPreview = installWorkshopSkinPreview({ ui,race,driverProfile,
      apply:workshop.applyImportedRiderSkin,
      canApply:() => !skinControlsLocked(),
    });
    installSkinManagement();
    let manualPrompt;
    const removeManualPrompt = () => { manualPrompt?.remove(); manualPrompt = null; };
    ui.riderSkinImport.addEventListener('input',removeManualPrompt);
    ui.settingsDialog.addEventListener('close',removeManualPrompt);
    async function copySkinPrompt(promptText, successStatus) {
      removeManualPrompt();
      try {
        await navigator.clipboard.writeText(promptText);
        setText(ui.riderSkinStatus, successStatus);
      } catch {
        const input = ui.riderSkinImport;
        if (input.value.trim()) {
          // Clipboard access can be unavailable in a local file. Leave the draft and preview intact.
          removeManualPrompt();
          manualPrompt = document.createElement('textarea');
          manualPrompt.id = 'riderSkinManualPrompt';
          manualPrompt.readOnly = true;
          manualPrompt.rows = 3;
          manualPrompt.setAttribute('aria-labelledby',ui.riderSkinPrompt.id);
          input.after(manualPrompt);
        }
        const target = manualPrompt ?? input;
        target.value = promptText;
        target.focus();
        target.select();
        setText(ui.riderSkinStatus, '请手动复制框内提示词。');
      }
    }
    const skinFormat=document.getElementById('skinFormat');
    const freedomSelect=document.getElementById('riderSkinPromptFreedom');
    skinFormat.addEventListener('change',()=>{
      freedomSelect.options[0].disabled=skinFormat.value==='1';
      if(freedomSelect.options[0].disabled&&freedomSelect.value==='auto')freedomSelect.value='low';
    });
    const hidePeers=document.getElementById('skinHidePeers');
    const peerList=document.getElementById('skinPeer');
    hidePeers.addEventListener('change',()=>{
      peerSkinVisibility.hidden=hidePeers.checked;
      peerList.disabled=hidePeers.checked;
    });
    document.getElementById('riderSkinGroup').addEventListener('toggle',()=>{
      const room=getOnlineRoom();
      const peers=(room?.state?.players??[]).filter(p=>p.id!==room.id);
      peerList.parentElement.hidden=!peers.length;
      peerList.replaceChildren(...peers.map(p=>new Option(p.name,p.id,false,room.hiddenSkinIds?.has(p.id))));
    });
    peerList.addEventListener('change',()=>{
      const room=getOnlineRoom();
      if(room)room.hiddenSkinIds=new Set(Array.from(peerList.selectedOptions,o=>o.value));
    });
    document.getElementById('skinCopyEdit').addEventListener('click',()=>{
      const prompt=skinPreview.copyEdit();
      if(prompt)void copySkinPrompt(prompt,'已复制局部精修提示词。');
    });
    const refine=mode=>{
      const source=ui.riderSkinImport.value;
      const {spec}=inspectSkinImport(source);
      if(spec?.schemaVersion!==2)return riderSkinRefinePrompt(getLanguage(),mode,extractSkinJsonText(source));
      const keep=spec.model.parts.filter(p=>(p.anchor==='head'||p.id==='head')===(mode==='complete-body'));
      return studioEditPrompt(spec,keep.map(p=>p.id),getLanguage());
    };
    ui.riderSkinPrompt.addEventListener('click', () => {
      const freedom = document.getElementById('riderSkinPromptFreedom').value;
      void copySkinPrompt(
        skinFormat.value==='1'?riderSkinPrompt(getLanguage(),freedom):skinStudioPrompt(getLanguage(),freedom),
        '已复制。把提示词和参考图一起发给 AI。',
      );
    });
    document.getElementById('riderSkinRefineFace')?.addEventListener('click', () => {
      void copySkinPrompt(
        refine('refine-face'),
        '已复制头部精修提示词。有效草稿会附在末尾。',
      );
    });
    document.getElementById('riderSkinCompleteBody')?.addEventListener('click', () => {
      void copySkinPrompt(
        refine('complete-body'),
        '已复制全身补全提示词。有效草稿会附在末尾。',
      );
    });
    ui.riderSkinFile.addEventListener('click', () => ui.riderSkinFileInput.click());
    ui.riderSkinClear.addEventListener('click', () => { removeManualPrompt(); skinPreview.release(); skinPreview.reset(); ui.riderSkinImport.value = ''; });
    ui.riderSkinFileInput.addEventListener('change', async () => {
      const file = ui.riderSkinFileInput.files?.[0];
      if (!file) return;
      if(file.size>sharedSkinRules.skinV2.limits.maxBytes){setText(ui.riderSkinStatus,'文件过大，请使用较小的皮肤文件。');return;}
      try {
        const source = await file.text();
        removeManualPrompt();
        skinPreview.reset();
        ui.riderSkinImport.value = source;
        setText(ui.riderSkinStatus, message`已读取 ${file.name}，点「导入并预览」校验。`);
      } catch { setText(ui.riderSkinStatus, '无法读取模型文件。'); }
    });
    ui.settingsButton.addEventListener('click', () => {
      ui.settingsButton.focus({ preventScroll: true });
      openSettings();
    });
    ui.settingsGuideBtn?.addEventListener('click', () => {
      guideReturnScroll = ui.settingsDialog.scrollTop;
      setSettingsPanel('guide');
      ui.settingsContinue.focus({ preventScroll: true });
    });
    ui.bikeButton.addEventListener('click', () => openSettings('bike'));
    ui.bikeTyres.addEventListener('change', workshop.installBikeParts);
    ui.bikeGears.addEventListener('change', workshop.installBikeParts);
    ui.bikeBrakes.addEventListener('change', workshop.installBikeParts);
    ui.bikeFrame.addEventListener('change', workshop.installBikeParts);
    ui.bikeSprint.addEventListener('change', workshop.installBikeParts);
    ui.saveExport.addEventListener('click', () => void exportSaveFile());
    ui.saveImport.addEventListener('click', () => ui.saveFile.click());
    ui.saveFile.addEventListener('change', () => {
      const f = ui.saveFile.files[0];
      ui.saveFile.value = '';
      void importSaveFile(f);
    });
    ui.settingsContinue.addEventListener('click', backFromSettings);
    ui.settingsExit.addEventListener('click', quitTrial);
    ui.settingsUnfullscreen.addEventListener('click', leaveFullscreen);
    ui.settingsDialog.addEventListener('cancel', event => { event.preventDefault(); backFromSettings(); });
    // Keyboard capture consumes its own Escape first. Native Back still goes up a level.
    ui.settingsDialog.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || !ui.bikeSettings.hidden ||
          event.target.closest('dialog') !== ui.settingsDialog) return;
      event.preventDefault();
      if (event.repeat) return;
      closeSettings();
      dismissMenu();
    });
    ui.settingsDialog.addEventListener('close', () => {
      // A queued close event can arrive after the player has opened the dialog again.
      if (!ui.settingsDialog.open && getSettingsOpen()) {
        resetSkinDelete();
        resetMapPackageDelete();
        managedSkin = null;
        setSettingsOpen(false); setPriorTimestamp(undefined); clearInput(); focusStage();
        updateHud();
      }
    });
    document.getElementById('frameLimitRow').hidden = !touchDevice;
    if (previousRide) {
      document.getElementById('previousRide').hidden = false;
      document.getElementById('previousRideReport').textContent = previousRide;
    }
    ui.settingsFrameLimit.addEventListener('change', () => {
      preferences.frameLimit = frameLimit(ui.settingsFrameLimit.value);
      savePreferences();
    });
    ui.settingsGraphicsQuality.addEventListener('change', () => {
      preferences.graphicsQuality = knownGraphicsQuality(ui.settingsGraphicsQuality.value);
      savePreferences();
    });
    ui.settingsResolution.addEventListener('change', () => {
      preferences.resolution = ui.settingsResolution.value;
      showResolutionControls();
      savePreferences();
    });
    ui.fixedResolution.addEventListener('change', () => {
      preferences.fixedShortEdge = knownShortEdge(Number(ui.fixedResolution.value));
      savePreferences();
    });
    flow.addEventListener('change',()=>{
      period.value=flow.checked?lastPeriod:'fixed';
      editSky(true);
    });
    time.addEventListener('change',()=>setMinute(parseClock(time.value)));
    minutes.addEventListener('input',()=>showMinute(minutes.valueAsNumber));
    minutes.addEventListener('change',()=>setMinute(minutes.valueAsNumber));
    for(const button of presets)button.addEventListener('click',()=>setMinute(Number(button.dataset.minute)));
    period.addEventListener('change',()=>{editSky(true);showSky();});
    ui.settingsWeather.addEventListener('change',()=>editSky(false));
    document.getElementById('resetSky').addEventListener('click',()=>{
      preferences.sky=null;
      preferences.londonDay='48';
      preferences.weather='cycle';
      race.sunOrigin=0;
      showSky();
      saveEnvironmentPreferences();
    });
    ui.settingsAA.addEventListener('change',()=>{
      preferences.aa=ui.settingsAA.value;
      savePreferences();
    });
    ui.settingsRideMode.addEventListener('change', () => setPersonalRideMode(ui.settingsRideMode.value));
    for (const [key, control] of [['resumeRide',ui.settingsResume], ['ghost', ui.settingsGhost], ['brakeLine', ui.settingsBrakeLine], ['cameraMotion', ui.settingsCameraMotion], ['sound', ui.settingsSound], ['trafficHints', ui.settingsTrafficHints], ['collision', ui.settingsCollision], ['fps', ui.settingsFps]]) {
      if (!control) continue;
      control.addEventListener('change', () => {
        preferences[key] = control.checked;
        if (key === 'sound') applySoundVolume();
        if (key === 'collision') saveEnvironmentPreferences();
        else savePreferences();
      });
    }
    const { min, max, step } = soundVolumeRange;
    Object.assign(ui.soundVolume, { min, max, step });
    const saveVolume = () => {
      const volume = knownSoundVolume(ui.soundVolume.valueAsNumber);
      if (preferences.soundVolume === volume) return;
      preferences.soundVolume = volume;
      updateVolumeControl();
      storePreferences();
    };
    ui.soundVolume.addEventListener('input', saveVolume);
    ui.soundVolume.addEventListener('change', saveVolume);
    ui.settingsHudDetail.addEventListener('change', () => {
      preferences.hudDetail=knownHudDetail(ui.settingsHudDetail.value);
      applyHudScale();
      storePreferences();
    });
    for (const [control,key] of [[ui.settingsTouchStick,'touchStick'],[ui.settingsSwapHands,'swapHands']]) control.addEventListener('change', () => {
      clearInput();
      preferences[key]=control.checked;
      applyTouchSize();
      storePreferences();
    });
    installHudControls(ui, preferences, applyHudScale, applyTouchSize, savePreferences);
    ui.settingsTraffic.addEventListener('change', () => {
      preferences.traffic = knownTrafficPreference(ui.settingsTraffic.value);
      ui.settingsCollision.disabled = preferences.traffic === 'off';
      saveEnvironmentPreferences();
    });
    ui.settingsWindSpeed?.addEventListener('change', () => {
      const w = Math.round(clamp(Number(ui.settingsWindSpeed.value) || 0, 0, 15) * 10) / 10;
      ui.settingsWindSpeed.value = String(w);
      preferences.windSpeed = w;
      saveEnvironmentPreferences();
    });
    ui.settingsWindMode.addEventListener('change', () => {
      preferences.windMode = knownWindMode(ui.settingsWindMode.value);
      saveEnvironmentPreferences();
    });
    ui.settingsWindDir?.addEventListener('change', () => {
      const d = Math.round(clamp(Number(ui.settingsWindDir.value) || 0, 0, 7));
      ui.settingsWindDir.value = String(d);
      preferences.windDir = d;
      saveEnvironmentPreferences();
    });
    document.addEventListener('fullscreenchange', () => { if (getSettingsOpen()) updateSettingsActions(); });
  }

  return {
    updateResolutionOptions,
    updateGraphicsStatus,
    fillPreferences,
    setPersonalRideMode,
    applyHudScale,
    applyTouchSize,
    cycleCamera,
    savePreferences,
    isFullscreen,
    updateSettingsActions,
    updateSettingsLabels,
    setSettingsPanel,
    openSettings,
    closeSettings,
    updateFullscreenLabels,
    leaveFullscreen,
    quitTrial,
    initSettings,
  };
}
