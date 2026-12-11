import { createAdaptiveQuality, defaultShortEdge, knownResolution, knownShortEdge, requestedRenderScale } from '../data/display-resolution.js';
import { neutralDrive } from '../core/clock.js';
import { desktopInstallId } from '../core/browser-storage.js';
import { add, clamp, length, normalize, placement, subtract, transform } from '../core/math.js';
import { getActiveCampus, getStorage, setPreferences, worldState } from '../core/state.js';
import { getGameplayProfileId } from '../core/gameplay-profiles.js';
import { CampusCourier, makeCourierBeaconShape, nearestCourierLandmark } from '../race/courier.js';
import { ShadowChase } from '../race/chase.js';
import { knownLaunchMode } from '../data/modes.js';
import { localLampLight } from '../data/ride-presentation.js';
import { districtChaseSpawn } from '../race/district-chase.js';
import { raceLaunchOptions } from '../race/launch-options.js';
import { activeStage } from '../race/race-review.js';
import { authorMedalTime, liveDeltaMs, vehicleBenchmark } from '../race/records.js';
import { aiRank } from '../race/rivals.js';
import { hasSeedCourses } from '../race/seed-code.js';
import { TimeTrial } from '../race/time-trial.js';
import { createRiderPoseMesh } from '../render/pose-stream.js';
import { getActiveWeatherId, currentWeather, drawRainOverlay } from '../render/atmosphere.js';
import { knownWeather, rideWeather } from '../data/weather.js';
import { setActiveWeather, subscribeWeather } from '../world/weather.js';
import { createRideClipControls } from './ride-clip-controls.js';
import { createRoadsideCamera, rideCamera } from '../render/ride-camera.js';
import { courseDecor, disposeRidingScene, uploadRidingScene } from '../render/scene-upload.js';
import { bicyclePresentation, bicycleRenderPose } from '../render/bicycle-presentation.js';
import { renderer } from '../render/webgl-renderer.js';
import { GhostFileError, loadFriendGhost } from '../replay/ghost.js';
import { soloBudget } from '../ride/budget.js';
import { createRideFeedback } from '../ride/ride-feedback.js';
import { currentTerrainContact } from '../ride/terrain-contact.js';
import {
  bicycleRigCache,
  poweredPose, riderSkinBodyCache, uploadPoweredRig,
} from '../ride/models.js';
import { tuning190 } from '../ride/tuning-rules.js';
import {
  DEFAULT_RIDER_NAME, bicycleAppearance, chairCheerClock, knownVehicle,
  readDriverProfile, savedBike, savedVehicleTunings, stockBike, vehicleChoices,
} from '../ride/vehicles.js';
import { knownWindMode, rainPuddleShape, windEffectLabel } from '../world/environment.js';
import { mapDefinition } from '../data/maps.js';
import { prepareRoomMapReturn, releaseRoomMapPackages } from '../world/map-packages.js';
import { getCampusProvider } from '../world/registry.js';
import { courseGround, riderGrade } from '../world/query.js';
import { getRideLocation } from './ride-location.js';
import { buildRidingScene, courseByCampus, courses, coursesByCampus } from '../world/scene-builder.js';
import { availableCourses, networkForCampus } from '../world/seed-courses.js';
import { knownTraffic, raceTrafficTime, trialTraffic } from '../world/traffic.js';
import { prepareTraffic } from '../render/traffic.js';
import {
  bindOnlineApp, findOnlineCourse, getOnlineAppMode, getOnlineChaseSnapshot, getOnlineChaseView, getOnlineRoom, initOnline,
  onlinePlayerSkin, onlineRaceRank, onlineRiderPoses, renderOnline, tickOnline, triggerOnlineChaseCloak,
} from '../online/client.js';
import { draftRenderSpan } from '../ride/drafting.js';
import { interfaceScale, knownCameraView, knownHudScale, knownSoundVolume, knownTouchSize, soundVolumeRange } from '../data/interface.js';
import { skinForProfile, skinAllowedOnVehicle } from '../ride/rider-skin.js';
import { installRaceOptions, updateRaceOptions } from './race-options.js';
import { getChaseHud, getCourierHud, getOnlineChaseHud, localActivityExitLabel } from './mode-hud.js';
import { describeCheckpoint, describeRaceCallout, describeRaceNavigation } from './race-hud.js';
import { createRaceReviewController } from './race-review-ui.js';
import { createSceneHud } from './scene-hud.js';
import { createSeedDialogController } from './seed-dialog.js';
import { installBudgetChallenges } from './budget-challenge-ui.js';
import { createMapReview } from './map-review.js';
import { createMapControls } from './map-controls.js';
import { createFriendDuelController } from './friend-duel.js';
import { createMedalTravelController } from './medal-travel.js';
import { createWorkshopController } from './workshop-ui.js';
import { installMenus } from './launch-menus.js';
import { createSettingsController } from './settings-dialog.js';
import { createRideSession, loadTravelDestination } from './ride-session.js';
import { createCareerRuntime } from './career-runtime.js';
import { installStoryWorkshop } from './story-workshop.js';
import { createCourierControls, registerCourierActivity } from './courier-activity.js';
import { initCustomSounds, playCustomSound, updateRideAudio } from './audio.js';
import { renderCampusMap, setShowMapComparison } from './minimap.js';
import { applyPendingSaveVehicle, bindSaveUi } from './save-sync.js';
import { createDrivingHud, observeStageControls, showCameraMode } from './hud-controls.js';
import { createDriveInput } from './drive-input.js';
import {
  checkpointLabel, courseDescription, courseTitle, initLanguage, message,
  setLabel as setText, setText as setRawText, translate,
} from './language.js';
import { deltaLabel, gapTone, ghostLabel, signedSeconds } from './presentation-text.js';

export function timeLabel(ms) {
  const centiseconds = Math.max(0,Math.floor(ms/10 + 1e-8));
  const part = (n) => String(n).padStart(2,'0');
  return part(Math.floor(centiseconds/6000)) + ':' + part(Math.floor(centiseconds/100) % 60) + '.' + part(centiseconds % 100);
}

const byId = id => document.getElementById(id);
const stage = byId('stage');
const canvas = byId('world');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const touchDriving = matchMedia('(pointer: coarse)');

export const PREF_KEY='szu-litchi-display-1';
const defaultPreferences={resolution:'auto',fixedShortEdge:defaultShortEdge,aa:'auto',ghost:true,brakeLine:true,cameraMotion:false,weather:'day',sound:true,soundVolume:soundVolumeRange.defaultValue,collision:false,traffic:'sparse',touchSize:interfaceScale.normal,hudScale:'auto',cameraView:'third',windSpeed:0,windDir:0,fps:true};

function readPreferences() {
  try {
    const saved=JSON.parse(getStorage()?.getItem(PREF_KEY));
    if(!saved||typeof saved!=='object') return {...defaultPreferences};
    return {
      resolution:knownResolution(saved.resolution),
      fixedShortEdge:knownShortEdge(saved.fixedShortEdge),
      aa:['auto','off','fxaa','msaa'].includes(saved.aa)?saved.aa:defaultPreferences.aa,
      ghost:typeof saved.ghost==='boolean'?saved.ghost:true,
      brakeLine:typeof saved.brakeLine==='boolean'?saved.brakeLine:true,
      cameraMotion:saved.cameraMotion===true,
      weather:knownWeather(saved.weather),
      sound:typeof saved.sound==='boolean'?saved.sound:true,
      soundVolume:knownSoundVolume(saved.soundVolume),
      collision:saved.collision===true,
      traffic:knownTraffic(saved.traffic),
      soloBudget:tuning190.normalizeBudget(saved.soloBudget),
      windMode:knownWindMode(saved.windMode),
      touchSize:knownTouchSize(saved.touchSize),
      hudScale:knownHudScale(saved.hudScale),
      cameraView:knownCameraView(saved.cameraView),
      windSpeed:Number.isFinite(Number(saved.windSpeed))?Math.round(clamp(Number(saved.windSpeed),0,15)*10)/10:0,
      windDir:Number.isInteger(Number(saved.windDir))?clamp(Number(saved.windDir),0,7):0,
      fps:typeof saved.fps==='boolean'?saved.fps:true
    };
  } catch { return {...defaultPreferences}; }
}

const preferences=readPreferences();
let settingsOpen=false, graphicsRevision=0;
setPreferences(preferences);


const driverProfile=readDriverProfile();
const vehicleTunings=savedVehicleTunings();
worldState.vehicleTunings = vehicleTunings;
const race=new TimeTrial(courses[0],savedBike(),driverProfile.vehicle);
const ui = Object.fromEntries([
  'sceneHud','intro','timing','timedTitle','progressLabel','checkpointCount','dots','clock','velocity','surfaceType','roadName','courseFacts',
  'mapScreen','mapReturn','miniButton','bigMap','miniMap','stationList','mapClock','mapNext','mapLegend',
  'mapRouteBuild','routeBuilderPanel','routeBuilderStatus','routeBuildUndo','routeBuildLoop','routeBuildClear','routeBuildApply','routeBuildCopy','routeBuilderCode',
  'riderTag','chairCheer','sprintKeys','gateTag','next','routeWarning','callout','callTitle','callValue','callDetail','callAction',
  'ghostName','splitGap','goldGoal','sprintFill','sprintMeter','sprintHint','sprintValue','gripMeter','gripFill','gripValue',
  'sectorFeedback','sectorLabel','sectorGap','exitFeedback','raceReview','reviewReference',
  'slopeGrade','elevationPanel','elevationStats','elevationChart',
  'sectorRows','cornerReview','reviewCornerName','reviewCornerDetail','reviewCornerSpeed',
  'reviewFeedback','reviewFeedbackText','reviewAdvice','reviewAdviceText','reviewGarage',
  'friendButton','friendDialog','friendFile','friendDrop','friendStatus','friendClose','friendReady','friendExport','friendTag',
  'onlineButton','onlineDialog','onlineSetup','onlineLobby','onlineFormat','onlineVehicleRule','onlineWeather','onlineCreate','onlineHostInput','onlineJoinForm','onlineCodeInput',
  'onlineJoin','onlineClose','onlineLeave','onlineTitle','onlineCode','onlinePlayers','onlineStanding','onlineRounds',
  'onlineHostControls','onlineLobbyCampus','onlineLobbyCourse','onlineLobbySeed','onlineLobbyVehicle','onlineLobbyWeather','onlineLobbyTuning','onlineLobbyCollision','onlineTuningBanner','onlineGarage',
  'onlineTuningTime','onlineCollision','settingsTuneBar','settingsTuneText','settingsTuneReady','settingsTuneSkip',
  'onlineInvite','onlineReady','onlineStart','onlineStatus','onlineLatency','onlineRank','onlineBike','onlineHostHint','onlineDistrictHelp','onlineDistrictRow','onlineDistrictScene',
  'onlineTag0','onlineTag1','onlineTag2','draftPill','weatherOverlay','settingsWeather','settingsWindSpeed','settingsWindDir','onlineWindSpeed','onlineWindDir','onlineLobbyWindSpeed','onlineLobbyWindDir','mapCompare','reviewMapButton','practiceExit',
  'onlineBudget','onlineBlind','onlineWindMode','onlineLobbyBudget','onlineLobbyBlind','onlineLobbyWindMode','budgetPicker','budgetReadout','budgetHighlight','budgetNotice','soloRulesStatus','raceMode','aiOptions','aiDifficulty','aiCount','aiWins','courseVariants','courseDirection','courseLaps','mapReplay','replayPlay','replaySpeed','replaySeek','replayDetail','settingsWindMode','puddleStatus','workshopLoadouts','loadoutSlots','loadoutStatus','loadoutName','loadoutSave','loadoutReset','bikeSprintSpeed','bikeGravel','bikeStyles','bikeAbility','bikePosture',
  'bikeFrame','frameNote','bikeSprint','sprintNote','motorTuning','vehSlots',
  'vehTopSpeed','vehGravel','vehGrass','vehAbility','saveExport','saveImport','saveFile','saveStatus',
  'liveDelta','windPill','activityHud','activityTitle','activityDetail','courierTag','courierButton',
  'touchBell',
  'medalButton','medalDialog','medalClose','medalSummary','medalUnlocks','medalSections',
  'settingsSound','soundVolume','soundVolumeValue','settingsCollision','settingsTraffic','settingsTouchSize','settingsTouchSizeValue','settingsHudScale','settingsHudScaleValue','settingsHudAuto','settingsGuideBtn','guideSettings','onlineTraffic','onlineLobbyTraffic','friendMultiBar','friendMultiCount','friendMultiPlay',
  'friendFilters','friendCampus','gateFlash','friendCourse','friendVehicle','friendBoardNote','friendScores','friendScoreTemplate',
  'seedButton','routeCodeButton','seedDialog','seedForm','seedInput','seedCampus','seedStatus','seedRandom','seedClose',
  'seedTitle','weeklySection','weeklyActions','seedInputLabel','currentRouteSection','currentRouteCode','currentRouteCopy',
  'weeklyCode','weeklyPlay','weeklyCopy','weeklyBoard','coursePicker','courseBrief','mapZoom','mapPlace','mapCourse','recover','brakeHint',
  'settingsButton','settingsDialog','settingsTitle','settingsContinue','settingsState','settingsExit','settingsUnfullscreen',
  'bikeButton','bikeSettings','displaySettings','driverName','bikeLock','vehiclePicker','vehicleNote',
  'bikeParts','bikePaint','riderSkin','riderSkinFile','riderSkinFileInput','riderSkinImport','riderSkinPrompt','riderSkinClear','riderSkinImportButton','riderSkinStatus','bikeTyres','bikeGears','tyreNote','gearNote','bikeBrakes','brakeNote',
  'bikeTopSpeed','bikeGrip','bikeAcceleration','bikeGrass','bikeBrakePower','bikeBrakeGrip',
  'settingsResolution','fixedResolutionRow','fixedResolution','resolutionLimit','settingsAA','settingsGhost','settingsBrakeLine','settingsCameraMotion','settingsFps','settingsStatus','settingsLanguage',
  'startTrial','exitActivity','pause','best','expand','cameraToggle','cameraModeTag','notice','travel','travelDialog','travelStation','travelChoices','travelClose','campusName','mapTitle','szuReferences','uclReference','fpsCounter'
].map(name => [name,byId(name)]));
const updateDrivingHud = createDrivingHud(stage, ui);
const sceneHud = createSceneHud(ui);
worldState.driverProfile = driverProfile;
worldState.race = race;
worldState.ui = ui;
subscribeWeather(weather => {
  if (ui.weatherOverlay) ui.weatherOverlay.hidden = !rideWeather[weather].rain;
});
let refreshBicycleModels = () => {};
const driveInput = createDriveInput(document.querySelector('.touch'), {
  enabled: () => ready && !settingsOpen && !pendingCampus && !rideClips.playing,
  touchSize: () => preferences.touchSize,
});
export const updateDrive = driveInput.current;
const clearInput = driveInput.clear;
const rideClips = createRideClipControls({
  stage, clearInput, closeMenus: () => { if (settingsOpen) closeSettings(); },
  allowed: () => ready && !mapOpen && !pendingCampus && !getOnlineRoom() && !ShadowChase.active && !CampusCourier.active &&
    (race.phase === 'free' || race.phase === 'done'),
});
const rideSession = createRideSession({ race, clearInput });
const courierActivity=registerCourierActivity(race,()=>driverProfile.name);
const courierControls=createCourierControls({
  race,activity:courierActivity,update:updateHud,focusStage,openReplay:record=>worldState.hooks.openReplayRecord?.(record),
});
const mapRows = [], dotLights = [];
let mapOpen=false, zoomMap=false, ready=false, priorTimestamp, cameraRevision=0;
let pendingCampus=null;
let previousPhase = null, previousPaused = null, previousGate = -1, previousLaunchMode = null, previousChasePhase = null;
let previousOnlineChasing = false;
let fpsTime = 0, fpsFrames = 0;

function updateFps(now) {
  if (!ui.fpsCounter) return;
  if (!preferences.fps) {
    ui.fpsCounter.hidden = true;
    fpsTime = now;
    fpsFrames = 0;
    return;
  }
  ui.fpsCounter.hidden = false;
  if (!fpsTime) fpsTime = now;
  fpsFrames++;
  if (now - fpsTime >= 500) {
    const fps = Math.round(fpsFrames * 1000 / (now - fpsTime));
    setText(ui.fpsCounter, 'FPS ' + fps);
    fpsTime = now;
    fpsFrames = 0;
  }
}

function populateCoursePicker() {
  ui.coursePicker.replaceChildren();
  const group=getActiveCampus()==='ucl'?document.createElement('optgroup'):ui.coursePicker;
  if(group!==ui.coursePicker) {
    group.label=translate('伦敦特别赛事');
    ui.coursePicker.appendChild(group);
  }
  for(const event of availableCourses(getActiveCampus())) {
    const option=document.createElement('option');
    option.value=event.id;option.textContent=courseTitle(event);
    (event.seed?ui.coursePicker:group).appendChild(option);
  }
}

function initHud() {
  populateCoursePicker();
  rebuildCourseHud();
}

function rebuildCourseHud() {
  const event=race.event, gates=event.gates, count=event.stages?.length??gates.length-2;
  ui.coursePicker.value=event.id;
  setRawText(ui.courseBrief,courseDescription(event));
  const distance=event.stages?message`${(event.length/1000).toFixed(2)} 公里`:message`${Math.round(event.length)} 游戏米`;
  setRawText(ui.courseFacts,courseTitle(event)+' · '+distance);
  updateElevationMap();
  const goldTime=timeLabel(race.medalTimes.gold);
  setRawText(ui.goldGoal,event.stages?message`${count} 个赛段 · 金牌 ${goldTime}`:message`${count} 个检查点 · 金牌 ${goldTime}`);
  setText(ui.progressLabel,event.stages?'赛段':'检查点');
  setText(ui.mapCourse,race.phase==='free'?'校内外道路':courseTitle(event));
  ui.stationList.replaceChildren();ui.dots.replaceChildren();
  mapRows.length=0;dotLights.length=0;
  for(let i=0;i<count;i++) {
    const tick=document.createElement('i');
    dotLights.push(tick);ui.dots.appendChild(tick);
  }
  for(const gate of gates) {
    const row=document.createElement('li'),badge=document.createElement('i'),label=document.createElement('span');
    badge.textContent=translate(gate.number);label.textContent=checkpointLabel(gate.name);
    row.append(badge,label);mapRows.push(row);ui.stationList.appendChild(row);
  }
  previousPhase=null;previousGate=-1;
  raceReview?.renderMapStationExtras();
}

export function updateHud() {
  applyPendingSaveVehicle();
  updateTravelButton();
  const now = performance.now();
  const campus = getActiveCampus();
  const online = Boolean(getOnlineRoom());
  const chasing = !online && ShadowChase.active;
  const onlineChaseView = online ? getOnlineChaseView(now) : null;
  const onlineChasing = Boolean(onlineChaseView?.snap?.active);
  const district = Boolean(onlineChaseView?.district);
  const trial = race.phase !== 'free' || chasing;
  const timed = trial && !chasing && !onlineChasing;
  const freeRiding = !trial && !onlineChasing;
  const enteringFinish = previousPhase !== 'done';
  const chaseHud = chasing ? getChaseHud(ShadowChase, timeLabel, race.paused) : getOnlineChaseHud(onlineChaseView, timeLabel);
  const activity = chaseHud?.activity ?? (!online && freeRiding ? getCourierHud(CampusCourier, race.rider, campus, now) : null);
  const event=race.event,gates=event.gates,checkpointCount=gates.length-2;
  const leg=trial?activeStage(event,race.nextGate):null;
  setRawText(ui.riderTag,driverProfile.name);
  const opponent=race.opponent;
  const cyan = trial ? message`，青色是${opponent ? ghostLabel(opponent) : translate('影子')}` : '';
  setRawText(ui.mapLegend,district ? translate('1 / 2 触发区 · A / B 出口') : message`橙色是${driverProfile.name}${cyan}`);
  ui.friendReady.hidden=trial||!opponent;
  if (!ui.friendReady.hidden) {
    const totalGhosts = 1 + (race.extraOpponents?.length ?? 0);
    const label = ghostLabel(opponent);
    setRawText(ui.friendReady,(totalGhosts>1?message`${label} 等 ${totalGhosts} 条影子`:label)+' · '+timeLabel(opponent.time)+' · '+
      translate(vehicleChoices[opponent.vehicle].name)+' · '+courseTitle(event));
  }
  ui.friendExport.hidden=!timed||race.phase!=='done'||!race.lastRun||race.lastRun.unranked||Boolean(race.practice);
  ui.reviewMapButton.hidden=!timed||race.phase!=='done'||!race.lastRun||Boolean(race.practice);
  ui.practiceExit.hidden=chasing||onlineChasing||!race.practice;
  const launchMode = knownLaunchMode(ui.raceMode?.value);
  ui.seedButton.hidden=!hasSeedCourses(campus);
  ui.routeCodeButton.hidden=!ui.seedButton.hidden;
  ui.onlineButton.disabled=!online&&Boolean(pendingCampus||race.phase==='race'||race.phase==='count');
  setText(ui.onlineButton,online?'房间':'联机');
  ui.friendButton.disabled=ui.seedButton.disabled=ui.routeCodeButton.disabled=ui.coursePicker.disabled=ui.medalButton.disabled=online||race.phase==='race'||race.phase==='count'||ShadowChase.isRunning();
  if(ui.courierButton) {
    ui.courierButton.hidden=online||trial;
    ui.courierButton.setAttribute('aria-pressed',String(CampusCourier.active));
  }
  courierControls.render();
  ui.raceMode.disabled=online||trial||Boolean(race.opponent);
  updateRaceOptions(ui, race, online||trial||Boolean(pendingCampus));
  if(!online&&!trial) {
    const {over,illegal}=soloBudget(race);
    ui.soloRulesStatus.hidden=!over&&!illegal;
    setText(ui.soloRulesStatus,over?message`超预算 ¥${over} · 到车库调整`:illegal?'娱乐改装 · 本场不计榜':'');
  } else ui.soloRulesStatus.hidden=true;
  const exitLabel = online ? '' : localActivityExitLabel(race.phase, ShadowChase);
  ui.startTrial.disabled = !ready || online;
  ui.exitActivity.disabled = online;
  ui.exitActivity.hidden = !exitLabel;
  if (exitLabel) setText(ui.exitActivity, exitLabel);
  ui.pause.disabled=online||race.phase==='done'||(chasing&&!ShadowChase.isRunning());
  const liveRank=timed&&race.phase==='race'?(online?onlineRaceRank(now):aiRank(race)):null;
  ui.onlineRank.hidden=!liveRank;
  if (liveRank) {
    const gap = liveRank.gapMeters ? message` · 落后 ${liveRank.gapMeters} 米` : liveRank.rank===1 ? translate(' · 领跑') : '';
    setRawText(ui.onlineRank,message`第 ${liveRank.rank} / ${liveRank.total} 名`+gap);
  }
  if (previousPhase !== race.phase || previousPaused !== race.paused || previousChasePhase !== ShadowChase.phase || previousLaunchMode !== launchMode || onlineChasing !== previousOnlineChasing) {
    stage.dataset.phase = chasing ? (ShadowChase.isRunning() ? 'race' : 'done') : onlineChasing ? 'race' : race.phase;
    ui.intro.hidden = !freeRiding || race.moved || Boolean(activity);
    ui.stationList.hidden = !timed && !mapOpen;
    if (mapOpen && !district) raceReview.renderMapStationExtras();
    setText(ui.mapCourse,trial ? courseTitle(event) : '校内外道路');

    updateMapZoom();
    setText(ui.startTrial,chasing?(ShadowChase.isRunning()?'重新追捕':'再追一次'):race.phase==='done'?'再跑一次':trial?'重新开始':launchMode==='chase'?'开始追捕':opponent?'开始对战':event.stages?'开始耐力赛':'开始计时赛');
    setText(ui.pause,race.paused ? '继续' : '暂停');
    ui.pause.setAttribute('aria-pressed',String(race.paused));
    previousPhase = race.phase;
    previousPaused = race.paused;
    previousChasePhase = ShadowChase.phase;
    previousLaunchMode = launchMode;
    previousOnlineChasing = onlineChasing;
  }
  if (freeRiding && (race.moved || activity)) ui.intro.hidden = true;
  if (previousGate !== race.nextGate) {
    const passed = clamp(race.nextGate - 1,0,checkpointCount);
    const stages=event.stages, completed=stages?stages.filter(s=>s.finishGate<race.nextGate).length:passed;
    setText(ui.checkpointCount,completed+' / '+(stages?.length??checkpointCount));
    dotLights.forEach((dot,i) => { dot.classList.toggle('passed',i < completed); });
    mapRows.forEach((row,i) => {
      row.classList.toggle('passed',i < race.nextGate);
      if (i === race.nextGate) row.setAttribute('aria-current','step');
      else row.removeAttribute('aria-current');
    });
    previousGate = race.nextGate;
  }
  const { rider } = race;
  const gradeAt = worldState.hooks.riderGrade ?? race.worldQuery.riderGrade;
  const { roadName, surface, streetName } = getRideLocation(race.worldQuery, rider);
  updateDrivingHud(rider, {
    roadName, surface,
    grade: gradeAt(rider.position, rider.heading),
    wind: windEffectLabel(race, translate),
  });
  raceReview.updateCoach();
  const clock = timeLabel(race.elapsed);
  setText(ui.clock,clock);
  setText(ui.mapClock,district ? timeLabel(onlineChaseView.snap.remainingMs) : trial ? clock : '');
  setText(ui.best,race.best === null ? '—' : timeLabel(race.best));
  const lastGap=race.lastGap;
  setRawText(ui.ghostName,ghostLabel(race.reference));
  setText(ui.splitGap,lastGap===null?'等待分段':message`总差 ${deltaLabel(lastGap)}`);
  ui.splitGap.dataset.gap = gapTone(lastGap);
  if(ui.liveDelta) {
    const ld=trial&&race.phase==='race'?liveDeltaMs(race):null;
    ui.liveDelta.hidden=ld===null;
    if(ld!==null) {
      setRawText(ui.liveDelta,message`实时 ${deltaLabel(ld)}`);
      ui.liveDelta.dataset.gap=gapTone(ld);
    }
  }
  const routeProgress=leg&&race.phase==='race'?race.progressEstimate:0;
  const remaining=race.phase==='done'?0:Math.max(0,event.length-routeProgress);
  const remainingLabel=remaining>=1000?message`${(remaining/1000).toFixed(2)} 公里`:message`${Math.ceil(remaining)} 米`;
  const timedName=race.practice?message`区间单练 · ${checkpointLabel(race.practice.name)}`:
    translate(online?'联机竞速':opponent?'友人对战':campus==='ucl'?(leg?'伦敦耐力赛':'伦敦特别赛'):(leg?'耐力赛':'计时赛'));
  setRawText(ui.timedTitle,leg&&race.onGuide?message`${timedName} · 余 ${remainingLabel}`:timedName);
  const touch = touchDriving.matches;
  const navigation = describeRaceNavigation(race, { timed, freeRiding, now, touch });
  if (district) setRawText(ui.mapNext, chaseHud?.activity.detail ?? '');
  else if (navigation.mapHint) setRawText(ui.mapNext, navigation.mapHint);
  else setText(ui.mapNext, race.phase === 'done' ? '完赛' : streetName ??
    mapDefinition(campus).labels.stationHint);
  const callout = chaseHud ? chaseHud.callout : describeRaceCallout(race, { clock, online, timeLabel, friendResult });
  if (callout?.review && (enteringFinish || ui.raceReview.hidden)) raceReview.populateRaceReview();
  const onlineCloakReady = Boolean(onlineChaseView?.snap?.active && onlineChaseView.snap.phase === 'race' &&
    onlineChaseView.snap.role === 'runner' && !onlineChaseView.snap.isCaught && getOnlineRoom()?.state?.format === 'chase');
  sceneHud.render({
    panel: timed ? { mode: 'timed' } : activity,
    route: navigation.route, warning: chaseHud?.warning || navigation.warning,
    ...describeCheckpoint(race, timed && !mapOpen),
    touchBell: onlineCloakReady, callout,
  });
}

const mapControls = createMapControls({
  ui,
  race,
  focusStage: () => stage.focus({ preventScroll: true }),
  populateCoursePicker,
  selectCourse,
  updateElevationMap,
  renderMapStationExtras: () => raceReview.renderMapStationExtras(),
  getMapOpen: () => mapOpen,
  setMapOpen: v => { mapOpen = Boolean(v); sceneHud.setMapOpen(mapOpen); },
  getZoomMap: () => zoomMap,
  setZoomMap: v => { zoomMap = Boolean(v); },
  getReady: () => ready,
});

const { updateMapZoom, openMap, initMapControls } = mapControls;
const mapReview = createMapReview({
  ui, race, getMapOpen: () => mapOpen, openMap,
  redraw: () => renderCampusMap(ui.bigMap, race, false, zoomMap), timeLabel, signedSeconds,
});
worldState.hooks.openReplayRecord = mapReview.openReplayRecord;
const { init: initMapReplay, update: updateMapReplay } = mapReview;

function focusStage() { stage.focus({preventScroll:true}); }

function beginOnlineChaseRound(district) {
  rideSession.exitLocalActivity('online-round');
  if (district) {
    race.abandon();
    Object.assign(race.rider,districtChaseSpawn(district));
  } else {
    race.freeRide();
    const startGate = race.event.gates[0];
    if (startGate) {
      race.rider.position = courseGround(race.event, startGate.p, startGate.rise ?? 0);
      race.rider.heading = Math.atan2(startGate.f[2], startGate.f[0]);
      race.rider.speed = 0;
    }
  }
  race.moved = true;
  refreshBicycleModels();
  zoomMap = false;
  cameraRevision++;
  priorTimestamp = performance.now();
  openMap(false);
  focusStage();
  updateHud();
}

function startTrial() {
  if (!ready||getOnlineRoom()||pendingCampus||race.event.campus!==getActiveCampus()) return;
  if (race.practice) { raceReview.startSectorPractice(race.practice.fromGate, race.practice.toGate); return; }
  beginTrial({ mode: ui.raceMode?.value, difficulty: ui.aiDifficulty?.value, aiCount: ui.aiCount?.value });
}

function startBudgetChallenge(context) {
  if (!ready || getOnlineRoom() || pendingCampus || race.event.campus !== getActiveCampus()) return false;
  rideSession.exitLocalActivity('budget-challenge');
  const hooks = rideSession.timedContext('challenge');
  if (race.start(undefined, { ...hooks, ...context }) === false) return false;
  cameraRevision++;
  priorTimestamp = undefined;
  refreshBicycleModels();
  rebuildCourseHud();
  updateHud();
  return true;
}

export function beginTrial(selection = { mode: ui.raceMode?.value, difficulty: ui.aiDifficulty?.value }) {
  const result = beginTrialWithReason(selection);
  return 'reason' in result ? undefined : result;
}

function beginTrialWithReason(selection) {
  if (!ready) return { reason: 'game-not-ready' };
  const { launchMode, raceMode, aiDifficulty, aiCount } = raceLaunchOptions(selection);
  if (!race.checkStartEnvironment()) {
    showFriendStartMismatch();
    return { reason: 'environment-mismatch' };
  }
  if (typeof CampusCourier !== 'undefined') CampusCourier.stop(false);
  if (ShadowChase.active) {
    ShadowChase.stop();
    race.freeRide();
  }
  applyPendingSaveVehicle({ restarting: true });
  clearInput();
  race.raceMode = raceMode;
  race.aiDifficulty = aiDifficulty;
  race.aiCount = aiCount;
  const attempt = race.gameplay.requestWithReason('time-trial', {
    ...rideSession.timedContext(launchMode), profileId: selection.profileId,
    storyBudget: selection.storyBudget,
  }, { beforeStart: selection.beforeStart });
  if ('reason' in attempt) {
    if (race.startFailure === 'environment') showFriendStartMismatch();
    else if (selection.storyBudget === undefined) {
      openSettings('bike');
      workshop.highlightBudgetParts();
    }
    return attempt;
  }
  if (launchMode === 'chase') {
    const { rideEnvironment, environmentKey, raceTraffic } = race;
    const illegal = Boolean(race.unranked);
    const targetVehicle = race.opponent?.vehicle ?? race.entryVehicle;
    const { run, medals } = vehicleBenchmark(race.event, targetVehicle);
    const strong = aiDifficulty === 'strong';
    const reference = race.opponent ?? (strong && race.bestRun?.samples?.length ? race.bestRun : run);
    const targetMs = race.opponent?.time ?? (strong ? Math.min(reference === run ? Infinity : reference.time,
      authorMedalTime(race.event, targetVehicle)) : medals.gold);
    const runnerProfile = race.opponent
      ? { ...race.opponent, vehicle: targetVehicle }
      : { name: '逃跑影子', vehicle: targetVehicle };
    race.freeRide();
    race.moved = true;
    if (ShadowChase.start({
      event: race.event,
      vehicle: targetVehicle,
      difficulty: aiDifficulty,
      reference,
      targetMs,
      runnerProfile,
      unranked: illegal,
      environmentKey,
      campus: getActiveCampus(),
      network: race.opponent ? null : networkForCampus(getActiveCampus()),
      seed: Math.floor((race.freeClock ?? 0) * 1000) + 1,
    })) Object.assign(race, { rideEnvironment, environmentKey, raceTraffic, freeClock: 0 });
  }
  rideSession.syncWeather();
  refreshBicycleModels();
  zoomMap = false; cameraRevision++;
  priorTimestamp = performance.now();
  openMap(false);
  focusStage();
  updateHud();
  return attempt;
}

function exitRideActivity() {
  if (!ready||getOnlineRoom()) return;
  rideSession.exitLocalActivity('free-ride');
  race.practice=null;
  race.opponent=null;
  race.extraOpponents=[];
  race.freeRide();
  rideSession.syncWeather();
  refreshBicycleModels();
  rebuildCourseHud();
  zoomMap = false;
  race.moved = true;
  priorTimestamp = performance.now();
  openMap(false);
  updateHud();
  focusStage();
}

function setTrialPaused(paused) {
  if (!race.attemptId || !race.gameplay.setPaused(race.attemptId, paused)) race.paused = paused;
}

function pauseTrial() {
  if (!ready||getOnlineRoom()||pendingCampus||race.phase==='done'||(ShadowChase.active&&!ShadowChase.isRunning())) return;
  setTrialPaused(!race.paused);
  driveInput.keepHeld();
  priorTimestamp = performance.now();
  if (!race.paused) focusStage();
  updateHud();
}

function recoverTrial() {
  if (!ready) return;
  if (ShadowChase.active && !getOnlineRoom()) {
    if (!ShadowChase.rejoin(race.rider, null, playCustomSound)) return;
  } else if (!race.rejoin()) {
    return;
  }
  if(settingsOpen) closeSettings();
  clearInput();cameraRevision++;priorTimestamp=performance.now();focusStage();updateHud();
}

const seedAvailable=()=>ready&&!getOnlineRoom()&&!pendingCampus&&!settingsOpen&&!['race','count'].includes(race.phase);
const { initSeedDialog } = createSeedDialogController({
  ui,
  race,
  clearInput,
  focusStage,
  populateCoursePicker,
  selectCourse,
  isSeedAvailable: seedAvailable,
  setPriorTimestamp: v => { priorTimestamp = v; },
});

const friendDuel = createFriendDuelController({
  ui,
  race,
  driverProfile,
  timeLabel,
  clearInput,
  focusStage,
  populateCoursePicker,
  selectCourse,
  openMap,
  isSeedAvailable: seedAvailable,
  getSettingsOpen: () => settingsOpen,
  setPriorTimestamp: v => { priorTimestamp = v; },
  setPendingCampus: queueCampusTravel,
  setZoomMap: v => { zoomMap = Boolean(v); },
});
const {
  openFriendDialog, activateFriendChallenge, friendEnvironmentError, friendImportFailed, friendResult,
  showFriendStartMismatch, updateFriendFilters, initFriendDuel,
} = friendDuel;

const workshop = createWorkshopController({
  ui,
  race,
  preferences,
  driverProfile,
  vehicleTunings,
  refreshBicycleModels: () => refreshBicycleModels?.(),
  updateHud,
  savePreferences: () => settings.savePreferences(),
});

const settings = createSettingsController({
  ui,
  race,
  stage,
  preferences,
  prefKey: PREF_KEY,
  driverProfile,
  getReady: () => ready,
  getPendingCampus: () => pendingCampus,
  getSettingsOpen: () => settingsOpen,
  setSettingsOpen: v => { settingsOpen = Boolean(v); },
  setPriorTimestamp: v => { priorTimestamp = v; },
  bumpCameraRevision: () => { cameraRevision++; },
  bumpGraphicsRevision: () => { graphicsRevision++; },
  clearInput,
  focusStage,
  openMap,
  rebuildCourseHud,
  updateHud,
  syncWeather: rideSession.syncWeather,
  refreshBicycleModels: () => refreshBicycleModels?.(),
  workshop,
});

const medalTravel = createMedalTravelController({
  ui,
  race,
  stage,
  canvas,
  timeLabel,
  clearInput,
  focusStage,
  selectCourse,
  openMap,
  updateHud,
  getReady: () => ready,
  getSettingsOpen: () => settingsOpen,
  getPendingCampus: () => pendingCampus,
  setPendingCampus: queueCampusTravel,
  setPriorTimestamp: v => { priorTimestamp = v; },
  setCameraRevision: () => { cameraRevision++; },
  getZoomMap: () => zoomMap,
});

export function openSettings(panel = 'display') { return settings.openSettings(panel); }
export function closeSettings() { return settings.closeSettings(); }
export function applyTouchSize() { return settings.applyTouchSize(); }
export function atTravelPoint() { return medalTravel.atTravelPoint(); }
export function arriveAtStation() { return medalTravel.arriveAtStation(); }
function updateElevationMap() { return medalTravel.updateElevationMap(); }
function updateTravelButton() { return medalTravel.updateTravelButton(); }
function updateCampusLabels() { return medalTravel.updateCampusLabels(); }

const raceReview = createRaceReviewController({
  ui,
  race,
  preferences,
  mapRows,
  getOnlineRoom,
  getReady: () => ready,
  getPendingCampus: () => pendingCampus,
  setZoomMap: v => { zoomMap = Boolean(v); },
  bumpCameraRevision: () => { cameraRevision++; },
  setPriorTimestamp: v => { priorTimestamp = v; },
  clearInput,
  openMap,
  focusStage,
  updateHud,
  rebuildCourseHud,
  openSettings,
  highlightBudgetParts: workshop.highlightBudgetParts,
  showFriendStartMismatch,
  syncWeather: rideSession.syncWeather,
});

race.gameplay.register('travel', request => {
  const { destination, mapRevision = null, targetCourseId, at, profileId = getGameplayProfileId() } = request ?? {};
  if (!ready) return { reason: 'game-not-ready' };
  if (getOnlineRoom()) return { reason: 'online-room-active' };
  if (!Object.hasOwn(coursesByCampus, destination)) return { reason: 'map-revision-unavailable' };
  if (targetCourseId && !coursesByCampus[destination].some(event => event.id === targetCourseId)) return { reason: 'route-unavailable' };
  return {
    profileId,
    snapshot: { mapId: destination, mapRevision, targetCourseId: targetCourseId ?? null },
    start: ({ attemptId }) => {
      rideSession.prepareTravel();
      race.freeRide('travel-started');
      if (destination === getActiveCampus()) {
        arriveAtStation();
        race.gameplay.finish(attemptId, 'completed', { mapId: destination, courseId: race.event.id });
        return;
      }
      pendingCampus = { destination, targetCourseId, at: at ?? performance.now(), attemptId };
    },
    release: ({ attemptId }) => {
      if (pendingCampus?.attemptId === attemptId) pendingCampus = null;
    },
  };
});

const career = createCareerRuntime({
  race,
  ready: () => ready && !pendingCampus,
  scheduleSave: () => worldState.hooks.scheduleSave?.(),
  resetProfile: () => {
    rideSession.exitLocalActivity('profile-switched');
    race.freeRide();
    race.refreshPreviewRecords();
    rebuildCourseHud();
    updateHud();
  },
  selectRoute: ({ event }) => selectCourse(event),
  launchTrial: (profileId, beforeStart, storyBudget) => beginTrialWithReason({ mode: 'solo', profileId, beforeStart, storyBudget }),
});

export const openCareerPackage = career.open;

function queueCampusTravel(request) {
  if (!request || request.online || request.ghost) {
    const existingId = pendingCampus?.attemptId;
    if (existingId) race.gameplay.cancel(existingId, 'travel-replaced');
    if (request && !request.online) {
      rideSession.exitLocalActivity('travel-started');
      race.freeRide();
    }
    pendingCampus = request;
    return;
  }
  return race.gameplay.request('travel', request);
}

function selectCourse(event,opponent=null,extraOpponents=[]) {
  rideSession.exitLocalActivity('course-selected');
  courseByCampus[getActiveCampus()]=event;
  race.select(event,opponent,extraOpponents);
  rideSession.syncWeather();
  refreshBicycleModels();
  cameraRevision++;
  ui.mapPlace.hidden=true;
  rebuildCourseHud();
  updateHud();
  focusStage();
}

function initInput() {
  installRaceOptions(ui, race, selectCourse, updateHud);
  ui.travel.addEventListener('click',medalTravel.requestTravel);
  ui.travelClose.addEventListener('click',()=>ui.travelDialog.close());
  ui.travelDialog.addEventListener('close',()=>{clearInput();priorTimestamp=undefined;ui.travel.focus();});
  ui.recover.addEventListener('click',recoverTrial);
  ui.coursePicker.addEventListener('change',()=>{
    const next=availableCourses(getActiveCampus()).find(event=>event.id===ui.coursePicker.value);
    if(!next||getOnlineRoom()||pendingCampus||race.phase==='race'||race.phase==='count') {ui.coursePicker.value=race.event.id;return;}
    selectCourse(next);
  });
  ui.reviewMapButton.addEventListener('click',()=>{
    setShowMapComparison(true);
    zoomMap=true;
    openMap(true);
  });
  ui.practiceExit.addEventListener('click',raceReview.exitSectorPractice);
  initMapControls();
  ui.startTrial.addEventListener('click',startTrial);
  ui.exitActivity.addEventListener('click',exitRideActivity);
  ui.pause.addEventListener('click',pauseTrial);
  ui.callAction.addEventListener('click',() => race.paused ? pauseTrial() : startTrial());
  ui.cycleCamera = settings.cycleCamera;
  const ringBell = () => {
    playCustomSound('bell');
    if (getOnlineRoom()) void triggerOnlineChaseCloak();
  };
  ui.touchBell?.addEventListener('click', () => { ringBell(); focusStage(); });
  ui.mapReturn.addEventListener('click',() => { openMap(false); focusStage(); });
  ui.cameraToggle.addEventListener('click',() => { settings.cycleCamera(); focusStage(); });
  ui.miniButton.addEventListener('click',() => { openMap(true); focusStage(); });
  const isNativeFormControl = target => target instanceof Element &&
    Boolean(target.closest('input, select, textarea, [contenteditable]:not([contenteditable="false"])'));
  window.addEventListener('keydown',event => {
    if (rideClips.playing) {
      if (event.code === 'Escape') { event.preventDefault(); rideClips.stop(); }
      return;
    }
    if(ui.travelDialog.open||ui.seedDialog.open||ui.friendDialog.open||ui.onlineDialog.open||ui.medalDialog?.open||document.querySelector('dialog[open]')) return;
    if(event.code==='Escape'&&!event.repeat) {
      if (event.defaultPrevented) return;
      event.preventDefault();
      if(settingsOpen) closeSettings(); else openSettings();
      return;
    }
    if(settingsOpen||pendingCampus||event.defaultPrevented||isNativeFormControl(event.target)) return;
    if(event.code==='Space'&&event.target instanceof Element&&event.target.closest('button, summary, a[href]')) return;
    if(driveInput.hasKey(event.code)) {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      if (ready) driveInput.press(event);
      return;
    }
    if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.code === 'KeyV') { event.preventDefault(); settings.cycleCamera(); }
    else if (event.code === 'KeyM') openMap(!mapOpen);
    else if (event.code === 'KeyR') startTrial();
    else if (event.code === 'KeyP') pauseTrial();
    else if (event.code === 'KeyF') recoverTrial();
    else if (event.code === 'KeyB' || event.code === 'KeyH') ringBell();

  });
  window.addEventListener('keyup', driveInput.release);
  window.addEventListener('blur',clearInput);
  document.addEventListener('visibilitychange',() => {
    if (getOnlineRoom()) { clearInput(); return; }
    priorTimestamp = undefined;
    if (document.hidden) {
      clearInput();
      if (!settingsOpen && (race.phase === 'race' || race.phase === 'count')) setTrialPaused(true);
      updateHud();
    }
  });
  function fullscreenLabel() {
    settings.updateFullscreenLabels(settings.isFullscreen());
  }
  ui.expand.addEventListener('click',async () => {
    if (document.fullscreenElement === stage) await document.exitFullscreen();
    else if (stage.classList.contains('expanded')) { stage.classList.remove('expanded'); fullscreenLabel(); }
    else {
      try { await stage.requestFullscreen(); }
      catch { stage.classList.add('expanded'); fullscreenLabel(); }
    }
    focusStage();
  });
  document.addEventListener('fullscreenchange',fullscreenLabel);
}

function projectTag(element, camera, point, width, height) {
  const clip = transform(camera.vp,point);
  const x = (.5 + .5 * clip[0]/clip[3]) * width;
  const y = (.5 - .5 * clip[1]/clip[3]) * height;
  element.hidden = !(clip[3] > .1 && x > 32 && x < width-32 && y > 42 && y < height-22);
  if (!element.hidden) {
    element.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) +
      'px,0) translate(-50%,-100%)';
  }
}

function unavailable(message) {
  document.getElementById('bootLoader')?.setAttribute('hidden','');
  ready = false;
  ui.startTrial.disabled = ui.exitActivity.disabled = ui.pause.disabled = ui.travel.disabled = ui.friendButton.disabled = true;
  setText(ui.notice, message);
  ui.notice.hidden = false;
}

async function run() {
  ui.startTrial.disabled = true;
  initLanguage(ui.settingsLanguage, () => {
    graphicsRevision++;
    medalTravel.updateCampusLabels();
    initHud();
    settings.updateSettingsLabels();
    settings.updateSettingsActions();
    settings.updateFullscreenLabels(settings.isFullscreen());
    settings.applyHudScale();
    showCameraMode(stage, ui, preferences.cameraView);
    if (ui.friendCampus.value) updateFriendFilters();
    renderOnline();
    updateHud();
  });
  observeStageControls(stage, stage.querySelector('.stage-controls'));
  buildRidingScene(getActiveCampus());
  medalTravel.updateCampusLabels();
  initHud();
  initInput();
  initSeedDialog();
  installBudgetChallenges({ ui, race, selectCourse, startChallenge: startBudgetChallenge, timeLabel });
  initFriendDuel();
  const desktopStartup = initOnline();
  medalTravel.initMedalDialog();
  ui.courierButton?.addEventListener('click',()=>{
    if(CampusCourier.active) CampusCourier.stop(true);
    else race.gameplay.request('courier', {});
    updateHud();
    focusStage();
  });
  settings.initSettings(initMapReplay);
  installStoryWorkshop({ career, race, openSettings, closeSettings });
  installMenus(race, getActiveCampus);
  document.body.classList.add('rcReady');
  setActiveWeather(preferences.weather);
  void initCustomSounds();
  if (desktopInstallId) await desktopStartup;
  let gpu;
  try { gpu = renderer(canvas); }
  catch (error) {
    console.error(error);
    unavailable('当前浏览器无法启动 3D。请用支持 WebGL 2 的浏览器打开，或查看俯视地图。');
    return;
  }

  let {world,cars}=uploadRidingScene(gpu,getActiveCampus());
  const limbs=createRiderPoseMesh(gpu);
  const ghostLimbs=createRiderPoseMesh(gpu), roomLimbs=[];
  const motorRigs=new Map(), bicycleRigs=bicycleRigCache(gpu), riderSkins=riderSkinBodyCache(gpu);
  let ownBicycle,friendBicycle,remoteBicycles=new Map();
  let ownSkin=null,friendSkin=null,remoteSkins=new Map();
  const getRig=kind=>motorRigs.get(kind);
  // Keep the standard mesh available even after the library evicts an unused custom skin.
  const standardSkinEntry = riderSkinBodyCache(gpu, 1).prepare(skinForProfile(null));
  const resolveSkinEntry = profile => {
    const skin = skinForProfile(profile);
    return skin.id === 'default' ? standardSkinEntry : riderSkins.prepare(skin);
  };
  const vehicleSkin = (entry, vehicle) =>
    entry && skinAllowedOnVehicle(entry.skin, vehicle) ? entry : standardSkinEntry;
  const activeSkinMesh = (entry, vehicle) =>
    vehicle === 'bike' ? entry.bikeBodyMesh : vehicle === 'chair' ? entry.mesh : entry.poweredBodyMesh;
  function prepareMotor(vehicle) {
    if(vehicle!=='bike'&&!motorRigs.has(vehicle)) motorRigs.set(vehicle,uploadPoweredRig(gpu,vehicle));
  }
  refreshBicycleModels=()=>{
    const selected=bicycleRigs.prepare(bicycleAppearance(driverProfile,race.bike));
    if(ownBicycle!==selected) {ownBicycle=selected;graphicsRevision++;}
    const nextOwnSkin=resolveSkinEntry(driverProfile);
    if(ownSkin!==nextOwnSkin) {ownSkin=nextOwnSkin;graphicsRevision++;}
    const opponent=race.opponent;
    friendBicycle=opponent?.vehicle==='bike'?bicycleRigs.prepare(bicycleAppearance(opponent,opponent.bike)):ownBicycle;
    friendSkin=opponent?resolveSkinEntry(opponent):null;
    prepareMotor(race.rider.vehicle);
    if(opponent) prepareMotor(opponent.vehicle);
    const room=getOnlineRoom(), state=room?.state;
    const peers=state?.players.filter(player=>player.id!==room.id)??[];
    remoteBicycles=new Map();
    remoteSkins=new Map();
    for(const player of peers) {
      const vehicle=state.vehicleRule==='any'?knownVehicle(player.vehicle):knownVehicle(state.vehicleRule);
      if(vehicle==='bike') remoteBicycles.set(player.id,bicycleRigs.prepare(bicycleAppearance(player,player.bike)));
      else prepareMotor(vehicle);
      const skin=onlinePlayerSkin(room.remoteSkins,player);
      remoteSkins.set(player.id,skin?riderSkins.prepare(skin):standardSkinEntry);
    }
    if (!getOnlineRoom()) {
      for (const [idx, extra] of (race.extraOpponents ?? []).entries()) {
        if (extra.vehicle==='bike') remoteBicycles.set('extra-'+idx,bicycleRigs.prepare(bicycleAppearance(extra,extra.bike)));
        else prepareMotor(extra.vehicle);
        const entry=resolveSkinEntry(extra);
        if(entry) remoteSkins.set('extra-'+idx,entry);
      }
    }
    for(const rival of race.rivals??[]) {
      if(rival.vehicle==='bike') remoteBicycles.set(rival.id,bicycleRigs.prepare(bicycleAppearance(rival,stockBike)));
      else prepareMotor(rival.vehicle);
      const entry=resolveSkinEntry(rival);
      if(entry) remoteSkins.set(rival.id,entry);
    }
    if (!getOnlineRoom() && ShadowChase.active) {
      if (ShadowChase.vehicle === 'bike') {
        remoteBicycles.set('chase-runner', bicycleRigs.prepare(bicycleAppearance(ShadowChase.runnerProfile ?? {}, ShadowChase.runnerProfile?.bike)));
      } else {
        prepareMotor(ShadowChase.vehicle);
      }
      const chaseSkin = ShadowChase.runnerProfile ? resolveSkinEntry(ShadowChase.runnerProfile) : null;
      if (chaseSkin) remoteSkins.set('chase-runner', chaseSkin);
    }
    const extraNeeded = getOnlineRoom() ? peers.length : Math.max(race.rivals?.length??0,race.extraOpponents?.length??0);
    while(roomLimbs.length<Math.min(3,extraNeeded)) roomLimbs.push(createRiderPoseMesh(gpu));
  };
  refreshBicycleModels();
  const cheer=chairCheerClock();
  const courierBeacon=new gpu.Mesh(makeCourierBeaconShape());
  function ghostMeshes(ghost,limbMesh=ghostLimbs) {
    if (!ghost || length(subtract(ghost.position,race.rider.position))>65) return [];
    const kind=ghost.vehicle??race.opponent?.vehicle??race.rider.vehicle;
    const pitch=Math.atan(riderGrade(ghost.position,ghost.heading));
    const selectedSkin = ghost.id ? remoteSkins.get(ghost.id) ??
      (ghost.skin ? resolveSkinEntry({skinId: ghost.skin.id, skinSpec: ghost.skin}) : null) : friendSkin;
    const skinEntry = vehicleSkin(selectedSkin, kind);
    const customSkin=activeSkinMesh(skinEntry,kind);
    if(kind!=='bike') {
      const shake=(ghost.contactShake??0)*Math.sin(waterTime*42)*.14;
      const lean=(kind==='chair'?0:ghost.steering*clamp(Math.abs(ghost.speed)*.026,0,.216))+shake, rig=getRig(kind);
      const armed=(kind==='ebike'||kind==='trail')&&customSkin&&skinEntry?.hasArms;
      if (armed) limbMesh.arms(rig,skinEntry.skin,ghost.steering??0);
      return poweredPose(rig,placement(add(ghost.position,[0,.006,0]),lean,-ghost.heading,pitch),ghost,customSkin,armed?limbMesh.mesh:null);
    }
    const rig=ghost.id?remoteBicycles.get(ghost.id)??ownBicycle:friendBicycle;
    const shake=(ghost.contactShake??0)*Math.sin(waterTime*42)*.16;
    const lean=ghost.steering*clamp(Math.abs(ghost.speed)*.026,0,.216)+shake;
    const root=placement(add(ghost.position,[0,.006,0]),lean,-ghost.heading,pitch);
    return bicycleRenderPose(rig, limbMesh, root, {
      turn: -.253 * ghost.steering, travel: ghost.travel, skin: customSkin ? skinEntry.skin : null, body: customSkin,
    }).items;
  }
  const routeMeshes = new Map(), noRoute = [];
  const adaptiveQuality = createAdaptiveQuality();
  let renderedSettings=-1,lastStageWidth=0,lastStageHeight=0;
  const rideFeedback = createRideFeedback();
  const roadsideCamera = createRoadsideCamera();
  let previousCamera, steering=Infinity, waterTime=0, animationId, lastCameraRevision=-1, poseRig, poseSkin;

  let recordedRider, recordedSkin, recordedRig, recordedWeather;
  let lastHud = -Infinity, lastMapAt = -Infinity, lastMap;

  function drawScene(dt, width, height, dpr, requestedScale, controlsLocked) {
    if (!width || !height) return;
    const playback = rideClips.next(dt);
    const rider = playback?.sample ?? race.rider;
    const poseVisual = playback?.sample ?? race.interpolatedRiderPose();
    const p = poseVisual.position;
    if (width !== lastStageWidth || height !== lastStageHeight) settings.updateResolutionOptions(width, height);
    lastStageWidth=width;lastStageHeight=height;renderedSettings=graphicsRevision;
    const rw = Math.max(1,Math.round(width*dpr)), rh = Math.max(1,Math.round(height*dpr));
    if (canvas.width !== rw || canvas.height !== rh) { canvas.width = rw; canvas.height = rh; }
    const pitch = poseVisual.terrainPitch ?? currentTerrainContact(poseVisual)?.pitch ?? Math.atan(riderGrade(p, poseVisual.heading));
    const cameraView = preferences.cameraView;
    const firstPerson = !playback && cameraView === 'first';
    const liveSteering = controlsLocked ? 0 : updateDrive().steering;
    const visual = playback?.sample ?? rideFeedback(rider, liveSteering, race.paused ? 0 : dt, motion.matches);
    const bicycle = rider.vehicle === 'bike'
      ? bicyclePresentation(visual, poseVisual.lean, motion.matches) : null;
    const root = placement(add(p, [0, .004 - (bicycle ? 0 : visual.compression), 0]),
      poseVisual.lean + visual.vibration, -poseVisual.heading, pitch);
    let riderMeshes,tagHeight=1.88;
    const skinEntry = vehicleSkin(ownSkin, rider.vehicle);
    const customSkin=activeSkinMesh(skinEntry,rider.vehicle);
    if (firstPerson) riderMeshes = noRoute;
    else if (bicycle) {
      const angle = -.253 * (visual.steering + visual.vibration);
      const phase=rider.pedalPhase??0, tuck=Math.round((rider.tuck??0)*256)/256, stand=Math.round((rider.stand??0)*256)/256;
      const brakePitch=Math.round(visual.brakePitch*1024)/1024;
      riderMeshes = bicycleRenderPose(ownBicycle, limbs, root, {
        turn: angle, travel: poseVisual.travel, skin: skinEntry.skin, body: customSkin, forkTravel: bicycle.forkTravel,
        options: { pedalPhase: phase, tuck, stand, brakePitch, bodyRoll: bicycle.bodyRoll },
      }).items;
      poseRig = ownBicycle;
      tagHeight+=stand*.11-tuck*.16;
    } else {
      const steer=visual.steering+visual.vibration;
      const rig=getRig(rider.vehicle), angle=-.25*steer, armed=(rider.vehicle==='ebike'||rider.vehicle==='trail')&&skinEntry.hasArms;
      if (armed&&(poseRig!==rig||poseSkin!==skinEntry.skin||steering!==angle)) {
        limbs.arms(rig,skinEntry.skin,steer);
        poseRig=rig; poseSkin=skinEntry.skin; steering=angle;
      }
      riderMeshes=poweredPose(rig,root,{ steering:steer, brakePitch:visual.brakePitch, travel:poseVisual.travel },customSkin,armed?limbs.mesh:null);
      tagHeight=rig.tagHeight;
    }
    if (playback) {
      const camera = roadsideCamera(playback.anchor, rider, playback.side, width / height);
      const { models, batches } = prepareTraffic(camera, rider.trafficTime, trialTraffic(race).vehicles, cars,
        race.worldQuery.rideElevation, getCampusProvider(getActiveCampus())?.pitchRemoteRiders ? race.worldQuery.riderGrade : null);
      const headlight = { pos: add(p, [0,.92,0]), dir: normalize([Math.cos(rider.heading),-.10,Math.sin(rider.heading)]) };
      gpu.draw(camera, world, noRoute, riderMeshes, p, rider.sceneTime, noRoute, models,
        preferences.aa === 'auto' ? adaptiveQuality.aa : preferences.aa, headlight, 1, null, batches);
      return;
    }
    if (!controlsLocked && !race.paused && !getOnlineRoom() && (race.phase === 'free' || race.phase === 'race') &&
        rideClips.clip.due(dt, rider.speed)) {
      rideClips.clip.push({ position:p, heading:poseVisual.heading, travel:poseVisual.travel, lean:poseVisual.lean, terrainPitch:pitch,
        speed:rider.speed, vehicle:rider.vehicle, pedalPhase:rider.pedalPhase ?? 0, stand:rider.stand ?? 0, tuck:rider.tuck ?? 0,
        ...visual, sceneTime:waterTime, trafficTime:raceTrafficTime(race) });
    }
    if(lastCameraRevision!==cameraRevision){previousCamera=undefined;lastCameraRevision=cameraRevision;}
    previousCamera=rideCamera(race,width/height,previousCamera,dt,cameraView,motion.matches,preferences.cameraMotion===true);
    const headPitch = -.11 + Math.min(.04, Math.max(0, rider.speed) * localLampLight.headlightSpeedScale) +
      (rider.sprinting ? localLampLight.headlightSprintPitch : 0);
    const head = { pos: [p[0], p[1] + .92, p[2]], dir: normalize([Math.cos(rider.heading), headPitch, Math.sin(rider.heading)]) };
    let route = noRoute;
    if (race.phase !== 'free') {
      const leg=activeStage(race.event,race.nextGate), key=leg??race.event;
      if(!routeMeshes.has(key)) {
        for(const [old,{arrows,braking}] of routeMeshes) {
          const staleSeed = old.seed && old !== worldState.seedCourses[getActiveCampus()];
          const staleCustom = old.networkEdges && old !== worldState.customCourses[getActiveCampus()];
          if (!staleSeed && !staleCustom) continue;
          const meshes=new Set([...arrows,...braking].map(([mesh])=>mesh.owner??mesh));
          for(const mesh of meshes) mesh.dispose();
          routeMeshes.delete(old);
        }
        routeMeshes.set(key,courseDecor(gpu,race.event,leg));
      }
      const decorations=routeMeshes.get(key);
      route = preferences.brakeLine ? decorations.braking : decorations.arrows;
    }
    const ghost=preferences.ghost&&!getOnlineRoom()&&!race.rivals?.length&&!ShadowChase.active?race.ghost:null;
    const ghosts=ghostMeshes(ghost);
    const chasePose=!getOnlineRoom()&&ShadowChase.phase==='active'?ShadowChase.visibleGhostPose():null;
    if(chasePose) ghosts.push(...ghostMeshes(chasePose,ghostLimbs));
    const aiRiders=race.rivals?.map(actor=>actor.pose).filter(Boolean)??[];
    const onlineChaseView = getOnlineRoom() ? getOnlineChaseView(performance.now()) : null;
    const extraRiders=getOnlineRoom()?(onlineChaseView?.snap?.active?onlineChaseView.visibleRiders:onlineRiderPoses(performance.now())):(aiRiders.length?aiRiders:preferences.ghost?race.extraGhosts:[]);
    for (const [index,remote] of extraRiders.entries()) {
      if(!roomLimbs[index]) continue;
      if(!aiRiders.length) ghosts.push(...ghostMeshes(remote,roomLimbs[index]));
    }
    const { models: trafficModels, batches: trafficBatches } = prepareTraffic(
      previousCamera, raceTrafficTime(race), trialTraffic(race).vehicles, cars,
      race.worldQuery.rideElevation, getCampusProvider(race.worldQuery.campus, race.worldQuery.mapRevision)?.pitchRemoteRiders
        ? race.worldQuery.riderGrade : null,
    );
    for(const [index,rival] of aiRiders.entries()) {
      if(roomLimbs[index]) trafficModels.push(...ghostMeshes(rival,roomLimbs[index]));
    }
    if(!getOnlineRoom()&&race.phase==='free'&&CampusCourier.active&&CampusCourier.target&&CampusCourier.campus===getActiveCampus()) {
      for (const order of CampusCourier.activeOrders()) {
        const tp = order.p;
        trafficModels.push([courierBeacon,placement([tp[0],tp[1],tp[2]],0,waterTime*1.5,0)]);
      }
    }
    if(currentWeather().rain&&!world.rainPuddles) {
      world.rainPuddles=[[new gpu.Mesh(rainPuddleShape(getActiveCampus())),placement([0,0,0],0,0,0)]];
    }
    const rideFrame = {
      rider, pose: poseVisual, root, query: race.worldQuery, event: race.event,
      firstPerson, reducedMotion: motion.matches, dt: race.paused ? 0 : dt,
    };
    const renderedFrame=gpu.draw(previousCamera,world,route,riderMeshes,p,waterTime,ghosts,trafficModels,
      preferences.aa === 'auto' ? adaptiveQuality.aa : preferences.aa,head,getOnlineRoom()?2:1,
      motion.matches?null:draftRenderSpan(rider),trafficBatches,rideFrame);
    if (currentWeather().rain) drawRainOverlay(ui.weatherOverlay, rider.speed, performance.now());
    settings.updateGraphicsStatus(renderedFrame, renderedFrame.width < Math.round(width * requestedScale) ||
      renderedFrame.height < Math.round(height * requestedScale));
    if (firstPerson) ui.riderTag.hidden = true;
    else projectTag(ui.riderTag,previousCamera,transform(root,[-.08,tagHeight,0]),width,height);
    if (chasePose) {
      setText(ui.friendTag, '逃跑影子');
      const tagY = chasePose.vehicle === 'chair' ? 1.57 : 1.93;
      projectTag(ui.friendTag, previousCamera, add(chasePose.position, [0, tagY, 0]), width, height);
    } else if (race.opponent&&ghost&&ghosts.length) {
      setRawText(ui.friendTag, race.opponent.kind === race.opponent.name ? translate(race.opponent.name) : race.opponent.name);
      const tagY=race.opponent.vehicle==='chair'?1.57:1.93;
      projectTag(ui.friendTag,previousCamera,add(ghost.position,[0,tagY,0]),width,height);
    } else ui.friendTag.hidden=true;
    const onlineTags=[ui.onlineTag0,ui.onlineTag1,ui.onlineTag2];
    const maxTagDist = onlineChaseView?.snap?.active ? 95 : 65;
    for (let i=0;i<onlineTags.length;i++) {
      const remote=extraRiders[i], tag=onlineTags[i];
      if (!tag) continue;
      if (!onlineChaseView?.district && remote && length(subtract(remote.position,p))<maxTagDist) {
        const baseLabel = remote.tagLabel ?? (remote.skill ? `${remote.name} · ${translate(remote.skill)}` : remote.name||DEFAULT_RIDER_NAME);
        setRawText(tag, remote.tagLabel ? message`${remote.name} · ${Math.round(remote.chaseDistance)}m` : baseLabel);
        const tagY=remote.vehicle==='chair'?1.57:1.96;
        projectTag(tag,previousCamera,add(remote.position,[0,tagY,0]),width,height);
      } else tag.hidden=true;
    }
    const remark=cheer(dt,rider.vehicle==='chair'&&rider.speed>1.1&&!settingsOpen&&!race.paused);
    if(remark && !firstPerson) {
      setText(ui.chairCheer,remark);
      projectTag(ui.chairCheer,previousCamera,transform(root,[-.08,tagHeight+.31,0]),width,height);
    } else ui.chairCheer.hidden=true;
    if(!getOnlineRoom()&&race.phase==='free'&&CampusCourier.active&&CampusCourier.target&&CampusCourier.campus===getActiveCampus()&&ui.courierTag) {
      setRawText(ui.courierTag,message`闪送 · ${translate(CampusCourier.target.name)}`);
      projectTag(ui.courierTag,previousCamera,add(CampusCourier.target.p,[0,7.5,0]),width,height);
    } else if(ui.courierTag) ui.courierTag.hidden=true;
    const gates=race.event.gates,gate=gates[race.nextGate];
    if (race.phase === 'race' && gate && length(subtract(p,gate.p)) < 96) {
      setText(ui.gateTag,gate.index > 0 && gate.index < gates.length-1 ? message`检查点 ${gate.number}` : gate.number);
      const markerHeight = getCampusProvider(race.worldQuery.campus, race.worldQuery.mapRevision)?.gateTagHeight ?? 6.04;
      projectTag(ui.gateTag, previousCamera,
        race.worldQuery.courseGround(race.event, [gate.p[0], markerHeight, gate.p[2]], gate.rise), width, height);
    } else ui.gateTag.hidden = true;
  }

  function completeTravel() {
    const {destination,ghost,archive,online,extraGhosts,targetCourseId,attemptId,returnFromRoom}=pendingCampus;
    pendingCampus=null;
    if (online && online.session !== getOnlineRoom()) return;
    if (attemptId && race.gameplay.active?.attemptId !== attemptId) return;
    let challenge, challengeExtra=[], onlineCourse;
    let destinationScene;
    const loadDestination = target => {
      const rollbackReturn = returnFromRoom ? prepareRoomMapReturn(target) : () => {};
      try {
        return loadTravelDestination(target, () => {
          if (ghost) {
            challenge=loadFriendGhost(ghost);
            if (extraGhosts?.length) challengeExtra=extraGhosts.map(item=>loadFriendGhost(item).opponent);
            const error = friendEnvironmentError(challenge.event, [challenge.opponent, ...challengeExtra]);
            if (error) throw new GhostFileError(error);
          }
          if (online) onlineCourse=findOnlineCourse(online.route);
          return uploadRidingScene(gpu,target);
        });
      } catch (error) {
        rollbackReturn();
        throw error;
      }
    };
    try {
      destinationScene = loadDestination(destination);
    } catch(error) {
      if (returnFromRoom && destination !== 'szu') {
        try {
          destinationScene = loadDestination('szu');
        } catch (fallbackError) {
          console.error(fallbackError);
          rideSession.syncWeather();
          setText(ui.notice,'目的地暂时无法加载，请重试。');
          return;
        }
      } else {
        if (!ghost) console.error(error);
        rideSession.syncWeather();
        if (attemptId) race.gameplay.finish(attemptId, 'failed', { reason: 'map-load-failed', mapId: destination });
        if (ghost) friendImportFailed(error);
        else if (online) online.reject(error);
        else setText(ui.notice,'目的地暂时无法加载，请重试。');
        return;
      }
    }
    disposeRidingScene(world,cars,routeMeshes);
    ({world,cars}=destinationScene);
    if (!getOnlineRoom()) releaseRoomMapPackages();
    updateCampusLabels();
    if (challenge) activateFriendChallenge(challenge,archive ? ghost : null,challengeExtra);
    else {
      if (targetCourseId) {
        const picked=coursesByCampus[getActiveCampus()].find(c=>c.id===targetCourseId);
        if (picked) courseByCampus[getActiveCampus()]=picked;
      }
      race.select(courseByCampus[getActiveCampus()]);
      zoomMap=false;
      initHud();
      arriveAtStation();
      rideSession.syncWeather();
      if (online) online.resolve(onlineCourse);
      if (attemptId) race.gameplay.finish(attemptId, 'completed', { mapId: destination, courseId: race.event.id });
    }
    lastMap=undefined;
    ui.notice.hidden=true;
  }

  function update(now) {
    updateFps(now);
    if (recordedRider !== race.rider || recordedSkin !== ownSkin || recordedRig !== ownBicycle ||
        recordedWeather !== getActiveWeatherId() || (rideClips.clip.available && (pendingCampus || getOnlineRoom()))) {
      rideClips.reset();
      recordedRider = race.rider; recordedSkin = ownSkin; recordedRig = ownBicycle; recordedWeather = getActiveWeatherId();
    }
    if (rideClips.playing && (settingsOpen || document.querySelector('dialog[open]'))) rideClips.stop();
    rideClips.sync();
    const travelling = Boolean(pendingCampus);
    if (pendingCampus && !getCampusProvider(pendingCampus.destination)?.prepareScene?.() && now >= pendingCampus.at) completeTravel();
    tickOnline(now);
    rideSession.syncWeather();
    const frameStart = priorTimestamp ?? now;
    const wallTime = Math.max(0, (now - frameStart) / 1000);
    const dt = Math.min(wallTime, .16);
    if(mapOpen) updateMapReplay(dt);
    priorTimestamp = now;
    if(!race.paused&&!settingsOpen&&!rideClips.playing) waterTime+=dt;
    adaptiveQuality.sample(dt, travelling || mapOpen || settingsOpen || race.paused, preferences.aa, preferences.resolution);
    const width = stage.clientWidth, height = stage.clientHeight;
    const requestedScale = requestedRenderScale(preferences.resolution, preferences.fixedShortEdge, width, height, devicePixelRatio || 1, adaptiveQuality.scale);
    const dpr = Math.min(requestedScale, gpu.maxWidth / (width || 1), gpu.maxHeight / (height || 1));
    const chaseSnap = getOnlineRoom() ? getOnlineChaseSnapshot(now) : null;
    const roomRacing = getOnlineRoom()?.state.phase==='race' && !getOnlineRoom().retired && (race.phase!=='free' || Boolean(chaseSnap?.active));
    const freeRunning = !rideClips.playing&&!getOnlineRoom()&&!settingsOpen&&!pendingCampus&&!ui.seedDialog.open&&!ui.friendDialog.open&&!ui.onlineDialog.open&&!ui.medalDialog?.open&&!ui.travelDialog.open;
    const chaseLocked = (!getOnlineRoom() && ShadowChase.phase === 'headstart') ||
      Boolean(chaseSnap && (chaseSnap.phase === 'count' || chaseSnap.hunterLocked || chaseSnap.isCaught));
    driveInput.pollGamepad(now, race.rider, (roomRacing || freeRunning) && !race.paused && !chaseLocked && !mapOpen);
    if (roomRacing || freeRunning) {
      if (!roomRacing && wallTime > 1 && (race.phase === 'race' || race.phase === 'count' || ShadowChase.isRunning())) {
        setTrialPaused(true);
        clearInput();
      }
      const simulationTime = race.phase === 'free' ? dt : wallTime;
      const simulationStart = now - simulationTime * 1000;
      if (!(ShadowChase.active && !ShadowChase.isRunning())) {
        race.advance(simulationTime, chaseLocked ? neutralDrive : offset => driveInput.at(simulationStart + offset * 1000));
      }
      if (freeRunning && !race.paused) {
        if (ShadowChase.isRunning()) {
          ShadowChase.tick(dt, race.rider, { playSound: playCustomSound, landmarkAt: nearestCourierLandmark });
        } else if (race.phase === 'free' && !ShadowChase.active) {
          CampusCourier.tick(dt, race.rider, getActiveCampus(), now);
        }
      }
    }
    if (typeof updateRideAudio === 'function') updateRideAudio(race.rider, dt, !rideClips.playing && !settingsOpen && !race.paused && !mapOpen && !pendingCampus);
    const progressChanged = previousPhase !== race.phase || previousPaused !== race.paused || previousGate !== race.nextGate || previousChasePhase !== ShadowChase.phase;
    if (progressChanged || now - lastHud >= 30) {
      updateHud();
      lastHud = now;
    }
    const graphicsChanged = renderedSettings !== graphicsRevision || width !== lastStageWidth ||
      height !== lastStageHeight || Math.round(width * dpr) !== canvas.width ||
      Math.round(height * dpr) !== canvas.height;
    if ((!mapOpen && !settingsOpen) || (graphicsChanged && (!mapOpen || settingsOpen))) {
      drawScene(settingsOpen ? 0 : dt, width, height, dpr, requestedScale, chaseLocked || (!roomRacing && !freeRunning));
    }
    const map = mapOpen ? ui.bigMap : ui.miniMap;
    if (map !== lastMap || progressChanged || (settingsOpen && graphicsChanged) ||
        (!settingsOpen && now - lastMapAt >= (mapOpen ? 30 : 48))) {
      renderCampusMap(map, race, !mapOpen, mapOpen && zoomMap, mapControls.currentOverlay());
      lastMap = map;
      lastMapAt = now;
    }
    animationId = requestAnimationFrame(update);
  }

  canvas.addEventListener('webglcontextlost',event => {
    event.preventDefault();
    cancelAnimationFrame(animationId);
    unavailable('3D 渲染已暂停，等待浏览器恢复。');
  });
  canvas.addEventListener('webglcontextrestored',()=>location.reload(),{once:true});
  ready = true;
  document.getElementById('bootLoader')?.setAttribute('hidden','');
  update(performance.now());
  // Prepare the built-in mountain's static surfaces after the first playable frame.
  if (window.requestIdleCallback) window.requestIdleCallback(() => getCampusProvider('shunde2')?.prepareScene?.());
}

bindSaveUi({
  getOnlineRoom,
  isOnlineAppMode: getOnlineAppMode,
  isVehicleRestoreLocked: () => ShadowChase.active,
  readPreferences,
  fillPreferences: settings.fillPreferences,
  applyTouchSize,
  showBikeSetup: workshop.showBikeSetup,
  rebuildCourseHud,
  updateHud,
  setText,
});

bindOnlineApp({
  setText,
  clearInput,
  focusStage,
  openSettings,
  closeSettings,
  isSettingsOpen: () => settingsOpen,
  getPriorTimestamp: () => priorTimestamp,
  setPriorTimestamp: v => { priorTimestamp = v; },
  isReady: () => ready,
  populateCoursePicker,
  selectCourse,
  beginTrial,
  beginOnlineChaseRound,
  enterOnlineRoom: rideSession.enterRoom,
  returnToLocalMap: destination => { pendingCampus = { destination, at:performance.now(), returnFromRoom: true }; },
  exitOnlineRoom: roomId => {
    if (!rideSession.leaveRoom(roomId)) return;
    refreshBicycleModels?.();
    priorTimestamp = undefined;
    rebuildCourseHud();
    updateHud();
  },
  rebuildCourseHud,
  updateHud,
  highlightBudgetParts: workshop.highlightBudgetParts,
  timeLabel,
});

worldState.hooks.selectCourse = (event, opponent = null, extraOpponents = []) => selectCourse(event, opponent, extraOpponents);
worldState.hooks.pauseTrial = pauseTrial;
worldState.hooks.updateHud = updateHud;
worldState.hooks.focusStage = focusStage;
worldState.hooks.refreshBicycleModels = () => refreshBicycleModels?.();
worldState.hooks.setPendingCampus = queueCampusTravel;
worldState.hooks.getPendingCampus = () => pendingCampus;
worldState.hooks.openFriendDialog = openFriendDialog;

export function getAppBridge() {
  return {
    PREF_KEY,
    race,
    ui,
    preferences,
    driverProfile,
    vehicleTunings,
    touches: driveInput.touches,
    canvas,
    stage,
    beginTrial,
    openCareerPackage,
    updateHud,
    openSettings,
    closeSettings,
    openMap,
    updateMapReplay,
    updateDrive,
    atTravelPoint,
    arriveAtStation,
    applyTouchSize,
    applyHudScale: settings.applyHudScale,
    rebuildCourseHud,
    showBikeSetup: workshop.showBikeSetup,
    refreshBicycleModels: () => refreshBicycleModels?.(),
    selectCourse,
    pauseTrial,
    startTrial,
    exitRideActivity,
    recoverTrial,
    initHud,
    setReady: v => { ready = Boolean(v); },
    isReady: () => ready,
    getPendingCampus: () => pendingCampus,
    setPendingCampus: queueCampusTravel,
    getCameraRevision: () => cameraRevision,
    setCameraRevision: v => { cameraRevision = v; },
    getZoomMap: () => zoomMap,
    setZoomMap: v => { zoomMap = Boolean(v); },
    getSettingsOpen: () => settingsOpen,
    setSettingsOpen: v => { settingsOpen = Boolean(v); },
    getMapOpen: () => mapOpen,
    setMapOpen: v => { mapOpen = Boolean(v); sceneHud.setMapOpen(mapOpen); },
  };
}

export { run };
