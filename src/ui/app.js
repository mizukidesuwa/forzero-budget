import { trafficRules } from '../data/traffic.js';
import { selectedRideMode } from '../data/ride-controls.js';
import { createAdaptiveQuality, displayPreferences, ridingPreset, allowAutoSamples, requestedRenderScale } from '../data/display-resolution.js';
import { frameLimit, frameTiming } from '../data/frame-timing.js';
import { createFramePacing } from '../runtime/frame-pacing.js';
import { createRideJournal } from '../runtime/ride-journal.js';
import { createTravelFrames, startRenderLoop } from './render-loop.js';
import { sizeCanvas } from '../core/canvas-size.js';
import { createViewport } from '../render/viewport.js';
import { createRidingScenes } from './riding-scenes.js';
import { rebuildRidingGeometry } from '../runtime/world-lifecycle.js';
import { advanceRideFrame, frameTime } from '../runtime/ride-frame.js';
import { createFrameDiagnostics } from '../runtime/frame-diagnostics.js';
import { presentationUpdates } from './presentation-updates.js';
import { desktopInstallId } from '../core/browser-storage.js';
import { add, clamp, length, normalize, placement, subtract, transform } from '../core/math.js';
import { getActiveCampus, getStorage, setPreferences, worldState } from '../core/state.js';
import { registerTravelActivity } from '../runtime/travel-activity.js';
import { readStop, rememberStop, resumeStop } from '../runtime/resume-ride.js';
import { CampusCourier, makeCourierBeaconShape, nearestCourierLandmark } from '../race/courier.js';
import { ShadowChase } from '../race/chase.js';
import { knownLaunchMode } from '../data/modes.js';
import { localLampLight } from '../data/ride-presentation.js';
import { districtChaseSpawn } from '../race/district-chase.js';
import { raceLaunchOptions } from '../race/launch-options.js';
import { activeStage } from '../race/race-review.js';
import { registerChaseActivity } from '../race/chase-activity.js';
import { liveDeltaMs } from '../race/records.js';
import { aiRank } from '../race/rivals.js';
import { hasSeedCourses } from '../race/seed-code.js';
import { TimeTrial } from '../race/time-trial.js';
import { createRideRewind } from '../race/ride-rewind.js';
import { rideTransform } from '../render/rider-view.js';
import { createRideModels } from '../render/ride-models.js';
import { getActiveWeatherId, currentWeather, drawRainOverlay, sampleAtmosphere } from '../render/atmosphere.js';
import { knownWeather, londonPeriod, rideWeather, skySetting } from '../data/weather.js';
import { setActiveWeather, subscribeWeather } from '../world/weather.js';
import { createRideClipControls } from './ride-clip-controls.js';
import { createRoadsideCamera, rideCamera } from '../render/ride-camera.js';
import { courseDecor } from '../render/scene-upload.js';
import { bicyclePresentation, bicycleRenderPose, bicycleRiderOptions } from '../render/bicycle-presentation.js';
import { renderer } from '../render/webgl-renderer.js';
import { GhostFileError, loadFriendGhost } from '../replay/ghost.js';
import { soloBudget } from '../ride/budget.js';
import { createRideFeedback } from '../ride/ride-feedback.js';
import { currentTerrainContact } from '../ride/terrain-contact.js';
import { poweredRiderPose } from '../ride/models.js';
import { skinForProfile } from '../ride/rider-skin.js';
import { tuning190 } from '../ride/tuning-rules.js';
import {
  DEFAULT_RIDER_NAME, bicycleAppearance, chairCheerClock, knownVehicle,
  readDriverProfile, savedBike, savedVehicleTunings, stockBike,
} from '../ride/vehicles.js';
import { knownWindMode, rainPuddleShape, windEffectLabel } from '../world/environment.js';
import { mapDefinition } from '../data/maps.js';
import { releaseRoomMapPackages } from '../world/map-packages.js';
import { getCampusProvider } from '../world/registry.js';
import { courseGround, riderGrade } from '../world/query.js';
import { getRideLocation } from './ride-location.js';
import { buildRidingScene, courseByCampus } from '../world/scene-builder.js';
import { availableCourses, networkForCampus } from '../world/seed-courses.js';
import { resolveGuidance } from '../world/road-guidance.js';
import { knownTrafficPreference, raceTrafficTime, trialSkyTime, trialSunTime, trialTraffic } from '../world/traffic.js';
import { prepareTraffic } from '../render/traffic.js';
import {
  bindOnlineApp, findOnlineCourse, getOnlineAppMode, getOnlineChaseSnapshot, getOnlineChaseView, getOnlineRoom, initOnline,
  onlinePlayerSkin, onlineRaceRank, onlineRiderPoses, renderOnline, showOnlineDialog, tickOnline, triggerOnlineChaseCloak,
} from '../online/client.js';
import { onlineRoomRuleIds } from '../online/room-rules-ui.js';
import { draftRenderSpan } from '../ride/drafting.js';
import { interfaceScale, knownCameraView, knownHudDetail, knownHudScale, knownSoundVolume, knownStickSize, knownTouchSize, soundVolumeRange } from '../data/interface.js';
import { installRaceOptions, updateRaceOptions } from './race-options.js';
import { getChaseHud, getOnlineChaseHud, localActivityExitLabel } from './mode-hud.js';
import { describeCheckpoint, describeRaceCallout, describeRaceNavigation } from './race-hud.js';
import { createRaceReviewController } from './race-review-ui.js';
import { createProjectedLabels } from './projected-labels.js';
import { createSceneHud } from './scene-hud.js';
import { createSeedDialogController } from './seed-dialog.js';
import { installBudgetChallenges } from './budget-challenge-ui.js';
import { createMapReview } from './map-review.js';
import { createMapControls } from './map-controls.js';
import { createFriendDuelController } from './friend-duel.js';
import { createMedalTravelController } from './medal-travel.js';
import { createWorkshopController } from './workshop-ui.js';
import { createCoursePreview } from './course-preview.js';
import { installMenus } from './launch-menus.js';
import { evaluateStageLocks, routeHotkey } from './stage-modal-router.js';
import { keySlot, knownBindings } from '../data/key-bindings.js';
import { createSettingsController } from './settings-dialog.js';
import { createRideSession } from './ride-session.js';
import { installSchoolDay } from './whut-day.js';
import { installMapVenues } from './map-venues.js';
import { MAP_VENUE_RULES, mapVenuesFor, VENUE_CATEGORY_META } from '../data/map-venues.js';
import { makeVenueMarkerShape } from '../render/venue-markers.js';
import { shuttleShape } from '../world/school-shuttle.js';
import { createCareerRuntime } from './career-runtime.js';
import { installPhone } from './phone/install.js';
import { installStoryWorkshop } from './story-workshop.js';
import { createCourierControls, registerCourierActivity } from './courier-activity.js';
import { initCustomSounds, playCustomSound, updateRideAudio } from './audio.js';
import { releaseMap, renderCampusMap, setShowMapComparison } from './minimap.js';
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
const touchDevice = touchDriving.matches || navigator.maxTouchPoints > 0;

export const PREF_KEY='szu-litchi-display-1';
const defaultPreferences={...displayPreferences(),ghost:true,brakeLine:true,cameraMotion:false,rideMode:'standard',weather:import.meta.forzeroSix?'cycle':'day',sound:true,soundVolume:soundVolumeRange.defaultValue,collision:trafficRules.collision.enabledByDefault,trafficHints:true,traffic:'sparse',touchStick:true,swapHands:false,bindings:{},hudDetail:'auto',stickSize:interfaceScale.normal,touchSize:interfaceScale.normal,hudScale:'auto',cameraView:'third',windSpeed:0,windDir:0,fps:true};

function readPreferences() {
  try {
    const saved=JSON.parse(getStorage()?.getItem(PREF_KEY));
    if(!saved||typeof saved!=='object') return {...defaultPreferences};
    return {
      ...displayPreferences(saved),
      frameLimit:frameLimit(saved.frameLimit),
      ghost:typeof saved.ghost==='boolean'?saved.ghost:true,
      brakeLine:typeof saved.brakeLine==='boolean'?saved.brakeLine:true,
      cameraMotion:saved.cameraMotion===true,
      rideMode:selectedRideMode(saved),
      weather:knownWeather(saved.weather),
      londonDay:londonPeriod(saved.londonDay),
      sky:skySetting(saved.sky),
      resumeRide:saved.resumeRide===true,
      sound:typeof saved.sound==='boolean'?saved.sound:true,
      soundVolume:knownSoundVolume(saved.soundVolume),
      collision:typeof saved.collision==='boolean'?saved.collision:defaultPreferences.collision,
      trafficHints:saved.trafficHints!==false,
      traffic:knownTrafficPreference(saved.traffic),
      soloBudget:tuning190.normalizeBudget(saved.soloBudget),
      windMode:knownWindMode(saved.windMode),
      touchStick:saved.touchStick!==false,
      swapHands:saved.swapHands===true,
      hudDetail:knownHudDetail(saved.hudDetail),
      bindings:knownBindings(saved.bindings),
      touchSize:knownTouchSize(saved.touchSize),
      stickSize:knownStickSize(saved.stickSize ?? knownTouchSize(saved.touchSize)),
      hudScale:knownHudScale(saved.hudScale),
      cameraView:knownCameraView(saved.cameraView),
      windSpeed:Number.isFinite(Number(saved.windSpeed))?Math.round(clamp(Number(saved.windSpeed),0,15)*10)/10:0,
      windDir:Number.isInteger(Number(saved.windDir))?clamp(Number(saved.windDir),0,7):0,
      fps:typeof saved.fps==='boolean'?saved.fps:true
    };
  } catch { return {...defaultPreferences}; }
}

const preferences={frameLimit:'auto', ...readPreferences()};
let settingsOpen=false, graphicsRevision=0;
setPreferences(preferences);


const driverProfile=readDriverProfile();
const vehicleTunings=savedVehicleTunings();
worldState.vehicleTunings = vehicleTunings;
const race=new TimeTrial(courseByCampus[getActiveCampus()],savedBike(),driverProfile.vehicle);
const ui = Object.fromEntries([
  'sceneHud','gameMenu','menuButton','stationShortcut','timing','timedTitle','progressLabel','checkpointCount','dots','clock','velocity','surfaceType','roadName','courseFacts',
  'mapScreen','mapReturn','miniButton','bigMap','miniMap','stationList','mapClock','mapNext','mapLegend',
  'mapRouteBuild','routeBuilderPanel','routeBuilderStatus','routeBuildUndo','routeBuildLoop','routeBuildClear','routeBuildApply','routeBuildCopy','routeBuilderCode',
  'riderTag','chairCheer','sprintKeys','gateTag','next','routeWarning','callout','callTitle','callValue','callDetail','callAction',
  'ghostName','splitGap','goldGoal','sprintFill','sprintMeter','sprintHint','sprintValue','gripMeter','gripFill','gripValue',
  'sectorFeedback','sectorLabel','sectorGap','exitFeedback','raceReview','reviewReference',
  'slopeGrade','elevationPanel','elevationStats','elevationChart',
  'sectorRows','cornerReview','reviewCornerName','reviewCornerDetail','reviewCornerSpeed',
  'reviewFeedback','reviewFeedbackText','reviewAdvice','reviewAdviceText','reviewGarage',
  'friendButton','friendDialog','friendFile','friendDrop','friendStatus','friendClose','friendReady','friendExport','friendTag',
  'onlineButton','onlineDialog','onlineSetup','onlineLobby','onlineFormat','onlineCreate','onlineHostInput','onlineJoinForm','onlineCodeInput',
  'onlineJoin','onlineClose','onlineLeave','onlineTitle','onlineCode','onlinePlayers','onlineStanding','onlineRounds',
  'onlineHostControls','onlineLobbyCampus','onlineLobbyCourse','onlineLobbySeed','onlineTuningBanner','onlineGarage',
  'onlineRouteFields','onlineRouteCode','onlineRouteImport',
  'onlineHeading','onlineCreateTab','onlineJoinTab','onlineCreatePanel','onlineRaceRules','onlineLobbyRoute','onlineChangeRoute',
  'onlineFormatInfo','onlineReadOnly','onlineRuleSummary','onlineMyVehicle','onlineMemberCount','onlineActions','onlineProgress','onlineInviteFallback',
  'onlineAddress','onlineCustomAddress','onlineCopyIP','onlineCopyAddress',
  ...onlineRoomRuleIds,'settingsTuneBar','settingsTuneText','settingsTuneReady','settingsTuneSkip',
  'onlineInvite','onlineReady','onlineStart','onlineStatus','onlineLatency','onlineRank','onlineBike','onlineHostHint','onlineDistrictHelp','onlineDistrictRow','onlineDistrictScene',
  'onlineTag0','onlineTag1','onlineTag2','draftPill','weatherOverlay','settingsWeather','settingsWindSpeed','settingsWindDir','mapCompare','reviewMapButton','practiceExit',
  'budgetPicker','budgetReadout','budgetHighlight','budgetNotice','soloRulesStatus','raceMode','aiOptions','aiDifficulty','aiCount','aiWins','courseVariants','courseDirection','courseLaps','mapReplay','replayPlay','replaySpeed','replaySeek','replayDetail','settingsWindMode','puddleStatus','workshopLoadouts','loadoutSlots','loadoutStatus','loadoutName','loadoutSave','loadoutReset','bikeSprintSpeed','bikeGravel','bikeStyles','bikeAbility','bikePosture',
  'bikeFrame','frameNote','bikeSprint','sprintNote','motorTuning','vehSlots',
  'vehTopSpeed','vehGravel','vehGrass','vehAbility','saveExport','saveImport','saveFile','saveStatus',
  'liveDelta','windPill','activityHud','activityTitle','activityDetail','courierButton',
  'touchBell',
  'medalButton','medalDialog','medalClose','medalSummary','medalUnlocks','medalSections',
  'settingsSound','soundVolume','soundVolumeValue','settingsCollision','settingsTrafficHints','settingsTraffic','settingsTouchStick','settingsSwapHands','settingsHudDetail','settingsTouchSize','settingsTouchSizeValue','settingsStickSize','settingsStickSizeValue','settingsHudScale','settingsHudScaleValue','settingsHudAuto','settingsGuideBtn','guideSettings','friendMultiBar','friendMultiCount','friendMultiPlay',
  'friendFilters','friendCampus','gateFlash','friendCourse','friendVehicle','friendBoardNote','friendScores','friendScoreTemplate',
  'seedButton','routeCodeButton','seedDialog','seedForm','seedInput','seedCampus','seedStatus','seedRandom','seedClose',
  'seedTitle','weeklySection','weeklyActions','seedInputLabel','currentRouteSection','currentRouteCode','currentRouteCopy',
  'weeklyCode','weeklyPlay','weeklyCopy','weeklyBoard','coursePicker','courseBrief','mapZoom','mapPlace','mapCourse','recover','rewindRide','brakeHint',
  'settingsButton','settingsDialog','settingsTitle','settingsContinue','settingsState','settingsExit','settingsUnfullscreen',
  'bikeButton','bikeSettings','displaySettings','driverName','bikeLock','vehiclePicker','vehicleNote',
  'bikeParts','bikePaint','riderSkin','riderSkinFile','riderSkinFileInput','riderSkinImport','riderSkinPrompt','riderSkinClear','riderSkinImportButton','riderSkinStatus','bikeTyres','bikeGears','tyreNote','gearNote','bikeBrakes','brakeNote',
  'bikeTopSpeed','bikeGrip','bikeAcceleration','bikeGrass','bikeBrakePower','bikeBrakeGrip',
  'settingsGraphicsQuality','settingsResolution','fixedResolutionRow','fixedResolution','resolutionLimit','settingsAA','settingsFrameLimit','settingsGhost','settingsResume','settingsBrakeLine','settingsCameraMotion','settingsRideMode','rideModeHint','settingsFps','settingsStatus','settingsLanguage',
  'startTrial','exitActivity','pause','best','expand','cameraToggle','cameraModeTag','notice','travel','travelDialog','travelStation','travelChoices','travelClose','campusName','mapTitle','fpsCounter'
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
let menus, previousLaunchEvent, school, venues, stories, phone;
function currentGuidance() {
  const dropoff = !getOnlineRoom() && race.phase === 'free' && CampusCourier.active &&
    CampusCourier.campus === getActiveCampus() ? CampusCourier.target?.p : null;
  return resolveGuidance({
    school: school ? { controls: school.controls, status: school.status, line: school.line, target: school.target } : null,
    courier: { status: courierControls.status(), line: courierControls.line, target: dropoff },
    story: stories ? { status: stories.phone?.status(), line: stories.line, target: stories.target } : null,
    venue: venues ? { status: venues.status, line: venues.line, target: venues.target } : null,
  });
}
const preview = createCoursePreview(race,timeLabel,updateHud);
const driveInput = createDriveInput(document.querySelector('.touch'), {
  enabled: () => currentLocks().driveEnabled,
  touchSize: () => preferences.touchSize,
  stickSize: () => preferences.stickSize,
});
export const updateDrive = driveInput.current;
const clearInput = driveInput.clear;
const rideClips = createRideClipControls({
  stage, clearInput, closeMenus: () => { menus?.dismiss(); if (settingsOpen) closeSettings(); },
  allowed: () => currentLocks().clipAllowed,
});
const rideSession = createRideSession({ race, clearInput });
const rewind = createRideRewind(race, () => ready && !pendingCampus && !getOnlineRoom() &&
  !ShadowChase.active && !CampusCourier.active && !school?.storyActive && !school?.riding && !stories?.phone &&
  !stories?.target && !rideClips.playing && !venues?.dialogue);
registerChaseActivity(race, ShadowChase, networkForCampus);
const courierActivity=registerCourierActivity(race,()=>driverProfile.name);
const courierControls=createCourierControls({
  race,activity:courierActivity,update:updateHud,focusStage,openReplay:record=>worldState.hooks.openReplayRecord?.(record),
});
const mapRows = [], dotLights = [];
let mapOpen=false, zoomMap=false, ready=false, priorTimestamp, cameraRevision=0;
let pendingCampus=null;
let previousPhase = null, previousPaused = null, previousGate = -1, previousLaunchMode = null, previousChasePhase = null;
let previousOnlineChasing = false, previousOnlineMenu = false, previousCampusMenu = '';
let fpsTime = 0, fpsFrames = 0;

function stageLockSnapshot(now = performance.now()) {
  const onlineRoom = getOnlineRoom();
  const chaseSnap = onlineRoom ? getOnlineChaseSnapshot(now) : null;
  const roomRacing = Boolean(
    onlineRoom?.state.phase === 'race' &&
    !onlineRoom.retired &&
    (race.phase !== 'free' || Boolean(chaseSnap?.active)),
  );
  const chaseLocked = Boolean(
    (!onlineRoom && ShadowChase.phase === 'headstart') ||
    (chaseSnap && (chaseSnap.phase === 'count' || chaseSnap.hunterLocked || chaseSnap.isCaught)),
  );
  return {
    ready,
    online: Boolean(onlineRoom),
    pendingCampus: Boolean(pendingCampus),
    settingsOpen,
    menuOpen: Boolean(ui.gameMenu.open),
    mapOpen,
    clipPlaying: Boolean(rideClips.playing),
    schoolDialogue: Boolean(school?.dialogue),
    storyDialogue: Boolean(stories?.dialogue),
    venueDialogue: Boolean(venues?.dialogue),
    chaseActive: Boolean(ShadowChase.active),
    chaseLocked,
    courierActive: Boolean(CampusCourier.active),
    dialogOpen: Boolean(
      ui.seedDialog.open || ui.friendDialog.open || ui.onlineDialog.open ||
      ui.medalDialog?.open || ui.travelDialog.open,
    ),
    paused: Boolean(race.paused),
    documentHidden: Boolean(document.hidden),
    phase: race.phase,
    roomRacing,
    chaseSnap,
  };
}

function currentLocks(now = performance.now()) {
  return evaluateStageLocks(stageLockSnapshot(now));
}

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
    setText(ui.fpsCounter, 'FPS ' + fps + (pacing.limited || reducedView ? ' ↓' : ''));
    fpsTime = now;
    fpsFrames = 0;
  }
}

function populateCoursePicker() {
  ui.coursePicker.replaceChildren();
  const title=getCampusProvider(getActiveCampus())?.courseGroup;
  const group=title?document.createElement('optgroup'):ui.coursePicker;
  if(group!==ui.coursePicker) {
    group.label=translate(title);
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
  setRawText(ui.courseFacts,distance);
  updateElevationMap();
  const goldTime=timeLabel(race.medalTimes.gold);
  setRawText(ui.goldGoal,event.stages?message`${count} 个赛段，金牌 ${goldTime}`:message`${count} 个检查点，金牌 ${goldTime}`);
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
  menus?.sync();
}

export function updateHud() {
  applyPendingSaveVehicle();
  updateTravelButton();
  ui.stationShortcut.hidden = ui.travel.hidden || ui.travel.disabled || !atTravelPoint() || mapOpen;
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
  courierControls.navigate();
  const event=race.event,gates=event.gates,checkpointCount=gates.length-2;
  const leg=trial?activeStage(event,race.nextGate):null;
  setRawText(ui.riderTag,driverProfile.name);
  const opponent=race.opponent;
  const cyan = trial ? message`，青色是${opponent ? ghostLabel(opponent) : translate('影子')}` : '';
  setRawText(ui.mapLegend,district ? translate('触发区 1、2 出口 A、B') : message`橙色是${driverProfile.name}${cyan}`);
  ui.friendReady.hidden=trial||!opponent;
  if (!ui.friendReady.hidden) {
    const totalGhosts = 1 + (race.extraOpponents?.length ?? 0);
    const label = ghostLabel(opponent);
    setRawText(ui.friendReady,(totalGhosts>1?message`${label} 等 ${totalGhosts} 条影子`:label)+'  '+timeLabel(opponent.time));
  }
  ui.friendExport.hidden=!timed||race.phase!=='done'||!race.lastRun||race.lastRun.unranked||Boolean(race.practice);
  ui.reviewMapButton.hidden=!timed||race.phase!=='done'||!race.lastRun||Boolean(race.practice);
  ui.practiceExit.hidden=chasing||onlineChasing||!race.practice;
  const launchMode = knownLaunchMode(ui.raceMode?.value);
  ui.seedButton.hidden=!hasSeedCourses(campus);
  ui.routeCodeButton.hidden=!ui.seedButton.hidden;
  ui.onlineButton.disabled=!online&&Boolean(pendingCampus||race.phase==='race'||race.phase==='count');
  setText(ui.onlineButton.querySelector('span'),online?'房间':'联机');
  ui.friendButton.disabled=ui.seedButton.disabled=ui.routeCodeButton.disabled=ui.coursePicker.disabled=ui.medalButton.disabled=online||race.phase==='race'||race.phase==='count'||ShadowChase.isRunning();
  if(ui.courierButton) {
    ui.courierButton.hidden=online||trial;
    ui.courierButton.setAttribute('aria-pressed',String(CampusCourier.active));
  }
  courierControls.render();
  ui.raceMode.disabled=online||trial||Boolean(race.opponent);
  updateRaceOptions(ui, race, online||trial||Boolean(pendingCampus), preview.event);
  if(!online&&!trial) {
    const {over,illegal}=soloBudget(race);
    ui.soloRulesStatus.hidden=!over&&!illegal;
    setText(ui.soloRulesStatus,over?message`超预算 ¥${over}，去车库调整`:illegal?'娱乐改装不计榜':'');
  } else ui.soloRulesStatus.hidden=true;
  const exitLabel = online ? '' : localActivityExitLabel(race.phase, ShadowChase);
  ui.startTrial.disabled = !ready || online;
  ui.exitActivity.disabled = online;
  ui.exitActivity.hidden = !exitLabel;
  if (exitLabel) setText(ui.exitActivity, exitLabel);
  ui.pause.disabled=online||race.phase==='done'||(chasing&&!ShadowChase.isRunning());
  ui.pause.hidden = online || !trial || ui.pause.disabled;
  const liveRank=timed&&race.phase==='race'?(online?onlineRaceRank(now):aiRank(race)):null;
  ui.onlineRank.hidden=!liveRank;
  if (liveRank) {
    const gap = liveRank.gapMeters ? message` 落后 ${liveRank.gapMeters} 米` : liveRank.rank===1 ? translate(' 领跑') : '';
    setRawText(ui.onlineRank,message`第 ${liveRank.rank} / ${liveRank.total} 名`+gap);
  }
  const phaseChanged = previousPhase !== race.phase || previousPaused !== race.paused || previousChasePhase !== ShadowChase.phase || previousLaunchMode !== launchMode || previousLaunchEvent !== preview.event || onlineChasing !== previousOnlineChasing;
  if (phaseChanged) {
    stage.dataset.phase = chasing ? (ShadowChase.isRunning() ? 'race' : 'done') : onlineChasing ? 'race' : race.phase;
    ui.stationList.hidden = !timed && !mapOpen;
    if (mapOpen && !district) raceReview.renderMapStationExtras();
    setText(ui.mapCourse,trial ? courseTitle(event) : '校内外道路');

    updateMapZoom();
    setText(ui.startTrial,chasing?(ShadowChase.isRunning()?'重新追捕':'再追一次'):race.phase==='done'?'再跑一次':trial?'重新开始':launchMode==='chase'?'开始追捕':opponent && preview.event===event?'开始对战':preview.event.stages?'开始耐力赛':'开始计时赛');
    setText(ui.pause,race.paused ? '继续' : '暂停');
    ui.pause.setAttribute('aria-pressed',String(race.paused));
    previousPhase = race.phase;
    previousPaused = race.paused;
    previousChasePhase = ShadowChase.phase;
    previousLaunchMode = launchMode;
    previousLaunchEvent = preview.event;
    previousOnlineChasing = onlineChasing;
  }
  if (phaseChanged || online !== previousOnlineMenu || campus !== previousCampusMenu) {
    previousOnlineMenu = online;
    previousCampusMenu = campus;
    menus?.sync();
  }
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
  const gradeAt = race.worldQuery.riderGrade;
  const { roadName, surface, streetName } = getRideLocation(race.worldQuery, rider);
  updateDrivingHud(rider, {
    sky: currentWeather(),
    roadName, surface,
    grade: gradeAt(rider.position, rider.heading),
    wind: windEffectLabel(race, translate),
  });
  raceReview.updateCoach();
  const clock = timeLabel(race.elapsed);
  setText(ui.clock,clock);
  setText(ui.mapClock,district ? timeLabel(onlineChaseView.snap.remainingMs) : trial ? clock : '');
  if (!preview.active) setText(ui.best,race.best === null ? '—' : timeLabel(race.best));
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
  const timedName=race.practice?message`区间单练 ${checkpointLabel(race.practice.name)}`:
    translate(online?'联机竞速':opponent?'友人对战':getCampusProvider(campus)?.trialLabels?.[leg?1:0] ?? (leg?'耐力赛':'计时赛'));
  setRawText(ui.timedTitle,leg&&race.onGuide?message`${timedName} 余 ${remainingLabel}`:timedName);
  const touch = touchDriving.matches;
  const navigation = describeRaceNavigation(race, { timed, freeRiding, now, touch, online: Boolean(online) });
  if (district) setRawText(ui.mapNext, chaseHud?.activity.detail ?? '');
  else if (navigation.mapHint) setRawText(ui.mapNext, navigation.mapHint);
  else setText(ui.mapNext, race.phase === 'done' ? '完赛' : streetName ??
    mapDefinition(campus).labels.stationHint);
  const callout = chaseHud ? chaseHud.callout : describeRaceCallout(race, { clock, online, timeLabel, friendResult });
  if (online && callout?.mode==='count' && race.rider.usedStockForRound) {
    callout.detail=[translate('本轮已使用原厂配装'),callout.detail].filter(Boolean).join(' ');
  }
  if (callout?.review && (enteringFinish || ui.raceReview.hidden)) raceReview.populateRaceReview();
  const onlineCloakReady = Boolean(onlineChaseView?.snap?.active && onlineChaseView.snap.phase === 'race' &&
    onlineChaseView.snap.role === 'runner' && !onlineChaseView.snap.isCaught && getOnlineRoom()?.state?.format === 'chase');
  sceneHud.render({
    panel: timed ? { mode: 'timed' } : chaseHud?.activity ?? null,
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
  canNavigateVenue: () => !school?.storyActive && !worldState.onlineRoom && race.phase === 'free' && !race.gameplay.active,
  onNavigateVenue: id => venues?.navigateTo(id),
});

const { updateMapZoom, openMap, initMapControls } = mapControls;
const mapReview = createMapReview({
  ui, race, getMapOpen: () => mapOpen, openMap,
  redraw: () => renderCampusMap(ui.bigMap, race, false, zoomMap), timeLabel, signedSeconds,
});
worldState.hooks.openReplayRecord = mapReview.openReplayRecord;
const { init: initMapReplay, update: updateMapReplay } = mapReview;

function focusStage() { stage.focus({preventScroll:true}); }

function beginOnlineChaseRound(district,build) {
  rideSession.exitLocalActivity('online-round');
  race.abandon();
  // Anchor the shared schedule before assigning any local district spawn.
  race.freezeEnvironment(race.captureStartEnvironment());
  if (build) {
    race.rider.vehicle=build.vehicle;
    race.rider.bike=build.bike;
    race.rider.tuning=build.tuning;
  }
  if (district) {
    Object.assign(race.rider,districtChaseSpawn(district));
  } else {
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
  if (preview.active) {
    if (preview.event.campus !== getActiveCampus() || (preview.event !== race.event && ui.coursePicker.disabled)) return;
    preview.commit(selectCourse);
  }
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
  if (ShadowChase.active && !ShadowChase.isRunning()) {
    ShadowChase.stop();
    race.freeRide();
  }
  applyPendingSaveVehicle({ restarting: true });
  clearInput();
  race.raceMode = raceMode;
  race.aiDifficulty = aiDifficulty;
  race.aiCount = aiCount;
  const attempt = race.gameplay.requestWithReason(launchMode === 'chase' ? 'shadow-chase' : 'time-trial', {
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
  menus?.dismiss();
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

function setTrialPaused(paused, source = 'controls') {
  const attempt = race.gameplay.active;
  if (!attempt || !race.gameplay.setPaused(attempt.attemptId, paused)) race.paused = paused;
  journal?.record(performance.now(), (paused ? 'pause/' : 'resume/') + source);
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

function rewindRide() {
  if (!rewind.restore()) return;
  if (settingsOpen) closeSettings();
  menus?.dismiss();
  rideClips.reset();
  driveInput.releaseControls();
  cameraRevision++;
  priorTimestamp = undefined;
  focusStage();
  updateHud();
}

const seedAvailable = () => currentLocks().seedAvailable;
const { initSeedDialog } = createSeedDialogController({
  previewCourse: () => preview.event,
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
  timeLabel,
  previewCourse: () => preview.event,
  preferences,
  driverProfile,
  vehicleTunings,
  refreshBicycleModels: () => refreshBicycleModels?.(),
  updateHud,
  savePreferences: () => settings.savePreferences(),
});

const frameDiagnostics = createFrameDiagnostics();
const pacing = createFramePacing(touchDevice);
let reducedView = false;
const journal = touchDevice ? createRideJournal(getStorage(), frameDiagnostics, () => ({
  map:getActiveCampus(), phase:race.phase, resolution:preferences.resolution,
  display:ui.settingsStatus.textContent, limited:pacing.limited || reducedView, target:pacing.target,
})) : null;
const settings = createSettingsController({
  frameDiagnostics,
  touchDevice, previousRide: journal?.previous,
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
  dismissMenu: () => menus?.dismiss(),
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
  allowPreload: !touchDevice,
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
  onBeforeTravel: () => school?.cancelForTravel(),
});

export function openSettings(panel = 'display', section = '') { return settings.openSettings(panel, section); }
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

function arriveFromTravel(course) {
  if (course) {
    courseByCampus[getActiveCampus()] = course;
    zoomMap = false;
    initHud();
  }
  arriveAtStation();
  if (course) rideSession.syncWeather();
}

const prepareTravelArrival = registerTravelActivity(race, {
  ready: () => ready, inRoom: () => Boolean(getOnlineRoom()), prepare: rideSession.prepareTravel,
  arrive: arriveFromTravel, getPending: () => pendingCampus, setPending: travel => { pendingCampus = travel; },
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
  const choose = event => preview.active ? preview.browse(event) : selectCourse(event);
  installRaceOptions(ui, () => preview.event, choose, updateHud);
  ui.travel.addEventListener('click',medalTravel.requestTravel);
  ui.travelClose.addEventListener('click',()=>ui.travelDialog.close());
  ui.travelDialog.addEventListener('close',()=>{clearInput();priorTimestamp=undefined;ui.travel.focus();});
  ui.recover.addEventListener('click',recoverTrial);
  ui.rewindRide.addEventListener('click',rewindRide);
  ui.coursePicker.addEventListener('change',()=>{
    const next=availableCourses(getActiveCampus()).find(event=>event.id===ui.coursePicker.value);
    if(!next||getOnlineRoom()||pendingCampus||race.phase==='race'||race.phase==='count') {ui.coursePicker.value=race.event.id;return;}
    choose(next);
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
  const closeMapView = () => { openMap(false); focusStage(); menus?.returnFromMap(); };
  ui.touchBell?.addEventListener('click', () => { ringBell(); focusStage(); });
  ui.mapReturn.addEventListener('click', closeMapView);
  ui.cameraToggle.addEventListener('click',() => { settings.cycleCamera(); focusStage(); });
  ui.miniButton.addEventListener('click',() => { openMap(true); focusStage(); });
  const isNativeFormControl = target => target instanceof Element &&
    Boolean(target.closest('input, select, textarea, [contenteditable]:not([contenteditable="false"])'));
  const buildHotkeyInput = event => {
    const target = event.target;
    const code=keySlot(preferences.bindings,event.code);
    return {
      code,
      defaultPrevented: event.defaultPrevented,
      repeat: event.repeat,
      isComposing: event.isComposing,
      altKey: event.altKey,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      shiftKey: event.shiftKey,
      isFormControl: isNativeFormControl(target),
      isInteractiveButton: target instanceof Element && Boolean(target.closest('button, summary, a[href]')),
      isDriveKey: driveInput.hasKey(code),
    };
  };
  const buildHotkeyState = () => ({
    ready,
    clipPlaying: Boolean(rideClips.playing),
    anyDialogOpen: Boolean(
      ui.travelDialog.open || ui.seedDialog.open || ui.friendDialog.open ||
      ui.onlineDialog.open || ui.medalDialog?.open || document.querySelector('dialog[open]'),
    ),
    settingsOpen,
    pendingCampus: Boolean(pendingCampus),
    mapOpen,
    phoneOpen: Boolean(phone?.open),
    phoneShowingMap: Boolean(phone?.showingMap),
    phoneMayOpen: Boolean(phone?.mayOpen()),
    venuePromptAvailable: Boolean(venues && currentLocks().venueAvailable && !mapOpen),
  });
  window.addEventListener('keydown', event => {
    const decision = routeHotkey(buildHotkeyInput(event), buildHotkeyState());
    if (!decision.stopPropagation) return;
    if (decision.preventDefault) event.preventDefault();
    event.stopImmediatePropagation();
    if (decision.action === 'phone-back') phone?.back();
    else if (decision.action === 'phone-toggle') phone?.toggle();
  }, true);
  window.addEventListener('keydown', event => {
    const input=buildHotkeyInput(event);
    const decision = routeHotkey(input, buildHotkeyState());
    if (decision.stopPropagation || decision.action === 'none') return;
    if (decision.preventDefault && decision.action !== 'venue-prompt') event.preventDefault();
    switch (decision.action) {
      case 'clip-stop': rideClips.stop(); break;
      case 'close-map': closeMapView(); break;
      case 'open-menu': menus.open(); break;
      case 'venue-prompt': if (venues?.triggerBoardPrompt()) event.preventDefault(); break;
      case 'drive-press': if (ready) driveInput.press({code:input.code,repeat:event.repeat,timeStamp:event.timeStamp}); break;
      case 'cycle-camera': settings.cycleCamera(); break;
      case 'open-map': openMap(true); break;
      case 'start-trial': startTrial(); break;
      case 'pause-trial': pauseTrial(); break;
      case 'recover-trial': recoverTrial(); break;
      case 'rewind-ride': rewindRide(); break;
      case 'ring-bell': ringBell(); break;
    }
  });
  window.addEventListener('keyup', event=>driveInput.release({code:keySlot(preferences.bindings,event.code),timeStamp:event.timeStamp}));
  window.addEventListener('blur',clearInput);
  document.addEventListener('visibilitychange',() => {
    frameDiagnostics.suspend();
    if (getOnlineRoom()) { clearInput(); return; }
    priorTimestamp = undefined;
    if (document.hidden) {
      clearInput();
      if (!settingsOpen && !ui.gameMenu.open && (race.phase === 'race' || race.phase === 'count')) setTrialPaused(true, 'hidden');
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
    menus?.sync();
  });
  observeStageControls(stage, stage.querySelector('.stage-controls'));
  buildRidingScene(getActiveCampus(), { upload: true });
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
  venues=installMapVenues({race,clearInput,focusStage,
    available:()=>currentLocks().venueAvailable,
    mapOpen:()=>mapOpen,
    openFreeArcade:()=>{race.gameplay.request('campus-arcade',{});}});
  school=installSchoolDay({career,race,clearInput,focusStage,closeSettings,pauseTrial,
    getSkin:()=>models ? vehicleSkin(ownSkin,race.rider.vehicle).skin : skinForProfile(null),
    available:()=>currentLocks().schoolAvailable,
    onArcadeCoin:replay=>venues.recordArcadeCoin(replay),
    resetView:()=>{cameraRevision++;priorTimestamp=undefined;openMap(false);focusStage();}});
  venues.registerAdapter(school.venueAdapter);
  venues.registerAdapter(school.shuttleAdapter);
  stories=installStoryWorkshop({career,race,openSettings,closeSettings,clearInput,focusStage,builtins:[school.work]});
  phone=installPhone({race,career,source:()=>school.phone??stories.phone,venues,
    status:()=>currentGuidance().status,
    controls:()=>currentGuidance().controls,
    onDismiss:dismissed=>{if(dismissed?.id?.startsWith('venue-nav:'))venues.clearNavigation();},
    mapControls,mapOpen:()=>mapOpen,focusStage,setPaused:value=>setTrialPaused(value,'phone'),
    available:()=>currentLocks().phoneAvailable,
    resetInput:()=>{driveInput.releaseControls();priorTimestamp=undefined;}});
  menus = installMenus(race, {
    campus:getActiveCampus, online:()=>Boolean(getOnlineRoom()), timeLabel,
    ready:()=>currentLocks().menuReady,
    resetInput:()=>{ clearInput(); if (!getOnlineRoom()) priorTimestamp=undefined; },
    preview:preview.render, discard:preview.discard,
    openGarage: () => openSettings('bike'),
    openGuide: () => openSettings('guide'),
    openContentFiles: () => openSettings('display', 'settingsFiles'),
    restartTrial: startTrial,
    recoverTrial,
    openTravel: medalTravel.requestTravel,
    openStoryTravel: () => medalTravel.openTravelDialog({ focusDestination: 'whut' }),
    openStoryWorkshop: () => stories.openWorkshop(),
    openMapView: () => { openMap(true); focusStage(); },
    openRouteBuilder: () => mapControls.openRouteBuilder(),
  });
  setActiveWeather(preferences.weather);
  void initCustomSounds();
  if (desktopInstallId) await desktopStartup;
  const viewport = createViewport(canvas, touchDevice);
  const routeMeshes = new Map(), noRoute = [];
  let gpu, scenes, world, cars, models, courierBeacon, shuttleMesh, venueMeshes;
  let ownBicycle,friendBicycle,remoteBicycles=new Map();
  let ownSkin=null,friendSkin=null,remoteSkins=new Map();
  const vehicleSkin = (entry, vehicle) => models.vehicleSkin(entry, vehicle);
  refreshBicycleModels=()=>{
    if (!models) return;
    const { bicycleRigs, riderSkins, resolveSkinEntry, standardSkinEntry, prepareMotor, roomLimbs } = models;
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
    while(roomLimbs.length<Math.min(3,extraNeeded)) roomLimbs.push(models.addLimbs());
  };
  const cheer=chairCheerClock();
  const onlineTags = [ui.onlineTag0, ui.onlineTag1, ui.onlineTag2];
  const labels = createProjectedLabels([
    ui.riderTag, ui.friendTag, ...onlineTags, ui.chairCheer, ui.gateTag,
  ]);
  function ghostMeshes(ghost,limbMesh=models.ghostLimbs) {
    const distance=ghost ? length(subtract(ghost.position,race.rider.position)) : Infinity;
    if (distance>65) return [];
    const kind=ghost.vehicle??race.opponent?.vehicle??race.rider.vehicle;
    const pitch=Math.atan(riderGrade(ghost.position,ghost.heading));
    const selectedSkin = ghost.id ? remoteSkins.get(ghost.id) ??
      (ghost.skin ? models.resolveSkinEntry({skinId: ghost.skin.id, skinSpec: ghost.skin}) : null) : friendSkin;
    const skinEntry = models.remoteSkin(selectedSkin,kind,distance,preferences.graphicsQuality==='economy',ghost);
    if(kind!=='bike') {
      const shake=(ghost.contactShake??0)*Math.sin(waterTime*42)*.14;
      const lean=(kind==='chair'?0:ghost.steering*clamp(Math.abs(ghost.speed)*.026,0,.216))+shake, rig=models.motorRigs.get(kind);
      return poweredRiderPose(rig,placement(add(ghost.position,[0,.006,0]),lean,-ghost.heading,pitch),ghost,skinEntry,limbMesh);
    }
    const customSkin=skinEntry.bikeBodyMesh;
    const rig=ghost.id?remoteBicycles.get(ghost.id)??ownBicycle:friendBicycle;
    const shake=(ghost.contactShake??0)*Math.sin(waterTime*42)*.16;
    const lean=ghost.steering*clamp(Math.abs(ghost.speed)*.026,0,.216)+shake;
    const root=placement(add(ghost.position,[0,.006,0]),lean,-ghost.heading,pitch);
    return bicycleRenderPose(rig, limbMesh, root, {
      turn: -.253 * ghost.steering, travel: ghost.travel, skin: customSkin ? skinEntry.skin : null, body: customSkin,
    }).items;
  }
  let adaptiveQuality = createAdaptiveQuality({ touch: touchDevice, pixelRatio: devicePixelRatio });
  function resetDisplayClock() {
    pacing.reset();
    fpsTime = fpsFrames = 0;
    reducedView = false;
    if (touchDevice) adaptiveQuality = createAdaptiveQuality({touch:true, pixelRatio:devicePixelRatio});
  }
  let renderedSettings=-1,lastStageWidth=0,lastStageHeight=0;
  const axleFeedback = !!import.meta.forzeroSix;
  const rideFeedback = createRideFeedback(axleFeedback);
  const roadsideCamera = createRoadsideCamera();
  let previousCamera, waterTime=0, lastCameraRevision=-1;

  let recordedRider, recordedSkin, recordedRig, recordedWeather;
  let lastHud = -Infinity, lastMapAt = -Infinity, lastMap;

  function drawScene(now, dt, width, height, dpr, requestedScale, controlsLocked) {
    if (!width || !height) return;
    const graphics = ridingPreset(preferences.graphicsQuality, touchDevice, width * height * dpr * dpr, pacing.limited);
    scenes.updateLight(graphics.effects);
    const playback = rideClips.next(dt);
    const rider = playback?.sample ?? race.rider;
    const poseVisual = playback?.sample ?? race.interpolatedRiderPose();
    const p = poseVisual.position;
    if (width !== lastStageWidth || height !== lastStageHeight) settings.updateResolutionOptions(width, height);
    lastStageWidth=width;lastStageHeight=height;renderedSettings=graphicsRevision;
    viewport.fit(width, height, dpr, now, gpu.releaseTargets);
    const { limbs, roomLimbs } = models;
    const pitch = poseVisual.terrainPitch ?? currentTerrainContact(poseVisual)?.pitch ?? Math.atan(riderGrade(p, poseVisual.heading));
    const cameraView = school.riding ? 'third' : preferences.cameraView;
    const firstPerson = !playback && cameraView === 'first';
    const liveSteering = controlsLocked ? 0 : updateDrive().steering;
    const visual = playback?.sample ?? rideFeedback(rider, liveSteering, race.paused ? 0 : dt, motion.matches);
    const bicycle = rider.vehicle === 'bike'
      ? bicyclePresentation(visual, poseVisual.lean, motion.matches) : null;
    const root = rideTransform(rider, p, poseVisual.heading, poseVisual.lean, pitch, visual, motion.matches, axleFeedback);
    let riderMeshes,tagHeight=1.88;
    const skinEntry = vehicleSkin(ownSkin, rider.vehicle);
    const approaching=school.approaching;
    if(school.riding&&!approaching) {
      shuttleMesh??=new gpu.Mesh(shuttleShape());
      riderMeshes=[[shuttleMesh,placement(p,0,-rider.heading,pitch)]];
    } else if (firstPerson) riderMeshes = noRoute;
    else if (bicycle) {
      const angle = -.253 * (visual.steering + visual.vibration);
      const options = bicycleRiderOptions(rider, visual, bicycle.bodyRoll);
      riderMeshes = bicycleRenderPose(ownBicycle, limbs, root, {
        turn: angle, travel: poseVisual.travel, skin: skinEntry.skin, body: skinEntry.bikeBodyMesh, forkTravel: bicycle.forkTravel,
        options,
      }).items;
      tagHeight+=options.stand*.11-options.tuck*.16;
    } else {
      const steer=visual.steering+visual.vibration;
      const rig=models.motorRigs.get(rider.vehicle);
      riderMeshes=poweredRiderPose(rig,root,{ steering:steer, brakePitch:visual.brakePitch,
        frontTravel:visual.frontTravel, rearTravel:visual.rearTravel,
        travel:poseVisual.travel, footStep:rider.footStep, wheelTurn:rider.wheelTurn },skinEntry,limbs);
      tagHeight=rig.tagHeight;
    }
    if (playback) {
      const camera = roadsideCamera(playback.anchor, rider, playback.side, width / height);
      const { models: playbackModels, batches } = prepareTraffic(camera, rider.trafficTime, trialTraffic(race).vehicles, cars,
        race.worldQuery.trafficElevation, getCampusProvider(getActiveCampus())?.pitchRemoteRiders ? race.worldQuery.riderGrade : null);
      const headlight = { pos: add(p, [0,.92,0]), dir: normalize([Math.cos(rider.heading),-.10,Math.sin(rider.heading)]) };
      gpu.draw(camera, world, noRoute, riderMeshes, p, rider.sceneTime, noRoute, playbackModels,
        preferences.aa === 'auto' ? adaptiveQuality.aa : preferences.aa, headlight, 1, null, batches, undefined, graphics);
      return;
    }
    if (!school.riding && !controlsLocked && !race.paused && !getOnlineRoom() && (race.phase === 'free' || race.phase === 'race') &&
        rideClips.clip.due(dt, rider.speed, rider.crashTime > 0)) {
      rideClips.clip.push({ position:p, heading:poseVisual.heading, travel:poseVisual.travel, lean:poseVisual.lean, terrainPitch:pitch,
        speed:rider.speed, vehicle:rider.vehicle, chairRoll:rider.chairRoll, pedalPhase:rider.pedalPhase ?? 0, stand:rider.stand ?? 0, tuck:rider.tuck ?? 0,
        ...visual, sceneTime:waterTime, trafficTime:raceTrafficTime(race) });
    }
    if(lastCameraRevision!==cameraRevision){previousCamera=undefined;lastCameraRevision=cameraRevision;}
    previousCamera=rideCamera(race,width/height,previousCamera,dt,cameraView,motion.matches,preferences.cameraMotion===true,visual);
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
    if(chasePose) ghosts.push(...ghostMeshes(chasePose,models.ghostLimbs));
    const aiRiders=race.rivals?.map(actor=>actor.pose).filter(Boolean)??[];
    const onlineChaseView = getOnlineRoom() ? getOnlineChaseView(performance.now()) : null;
    const extraRiders=getOnlineRoom()?(onlineChaseView?.snap?.active?onlineChaseView.visibleRiders:onlineRiderPoses(performance.now())):(aiRiders.length?aiRiders:preferences.ghost?race.extraGhosts:[]);
    for (const [index,remote] of extraRiders.entries()) {
      if(!roomLimbs[index]) continue;
      if(!aiRiders.length) ghosts.push(...ghostMeshes(remote,roomLimbs[index]));
    }
    const { models: trafficModels, batches: trafficBatches } = prepareTraffic(
      previousCamera, raceTrafficTime(race), trialTraffic(race).vehicles, cars,
      race.worldQuery.trafficElevation, getCampusProvider(race.worldQuery.campus, race.worldQuery.mapRevision)?.pitchRemoteRiders
        ? race.worldQuery.riderGrade : null,
      preferences.trafficHints ? rider : null,
    );
    for(const [index,rival] of aiRiders.entries()) {
      if(roomLimbs[index]) trafficModels.push(...ghostMeshes(rival,roomLimbs[index]));
    }
    if(approaching) {
      shuttleMesh??=new gpu.Mesh(shuttleShape());
      const {p:stop,heading}=approaching;
      trafficModels.push([shuttleMesh,placement(stop,0,-heading,Math.atan(riderGrade(stop,heading)))]);
    }
    const destination=currentGuidance().target;
    if(destination) trafficModels.push([courierBeacon,placement(destination,0,waterTime*1.5,0)]);
    if(!getOnlineRoom()&&race.phase==='free'&&!ShadowChase.active&&!CampusCourier.active&&venueMeshes) {
      for(const venue of mapVenuesFor(getActiveCampus())) {
        const [vx,vz]=venue.entry;
        if(Math.hypot(vx-p[0],vz-p[2])>MAP_VENUE_RULES.visibleRange) continue;
        if(destination&&Math.hypot(vx-destination[0],vz-destination[2])<4) continue;
        const mesh=venueMeshes.get(venue.kind);
        if(mesh) trafficModels.push([mesh,placement([vx,race.worldQuery.rideElevation(vx,vz),vz],0,waterTime*1.15,0)]);
      }
    }
    if(currentWeather().wetness >= .32 && !world.rainPuddles) {
      world.rainPuddles=[[new gpu.Mesh(rainPuddleShape(getActiveCampus())),placement([0,0,0],0,0,0)]];
    }
    const rideFrame = {
      controls: firstPerson ? models.riderView(previousCamera, rider, visual, ownBicycle, skinEntry.skin, motion.matches) : null,
      dormBlackout:school.dormBlackout, rider, pose: poseVisual, root, query: race.worldQuery, event: race.event,
      firstPerson, reducedMotion: motion.matches, dt: race.paused ? 0 : dt, sceneScale: adaptiveQuality.sceneScale,
    };
    const renderedFrame=gpu.draw(previousCamera,world,route,riderMeshes,p,waterTime,ghosts,trafficModels,
      preferences.aa === 'auto' ? adaptiveQuality.aa : preferences.aa,head,getOnlineRoom()?2:1,
      motion.matches?null:draftRenderSpan(rider),trafficBatches,rideFrame,graphics);
    const showRain=currentWeather().rain||(!preferences.sky && school.rainAfterDark);
    if (ui.weatherOverlay.hidden === showRain) {
      ui.weatherOverlay.hidden = !showRain;
      if (!showRain && touchDevice) sizeCanvas(ui.weatherOverlay, 1, 1);
    }
    reducedView = renderedFrame.reduced;
    if (showRain) drawRainOverlay(ui.weatherOverlay, rider.speed, performance.now(), reducedView);
    settings.updateGraphicsStatus(renderedFrame, renderedFrame.width < Math.round(width * requestedScale) ||
      renderedFrame.height < Math.round(height * requestedScale));
    labels.begin(previousCamera.vp, width, height);
    if (!firstPerson&&!school.riding) labels.place(ui.riderTag,transform(root,[-.08,tagHeight,0]));
    if (chasePose) {
      setText(ui.friendTag, '逃跑影子');
      const tagY = chasePose.vehicle === 'chair' ? 1.57 : 1.93;
      labels.place(ui.friendTag, add(chasePose.position, [0, tagY, 0]));
    } else if (race.opponent&&ghost&&ghosts.length) {
      setRawText(ui.friendTag, race.opponent.kind === race.opponent.name ? translate(race.opponent.name) : race.opponent.name);
      const tagY=race.opponent.vehicle==='chair'?1.57:1.93;
      labels.place(ui.friendTag, add(ghost.position,[0,tagY,0]));
    }
    const maxTagDist = onlineChaseView?.snap?.active ? 95 : 65;
    for (let i=0;i<onlineTags.length;i++) {
      const remote=extraRiders[i], tag=onlineTags[i];
      if (!tag) continue;
      if (!onlineChaseView?.district && remote && length(subtract(remote.position,p))<maxTagDist) {
        const baseLabel = remote.tagLabel ?? (remote.skill ? `${remote.name} ${translate(remote.skill)}` : remote.name||DEFAULT_RIDER_NAME);
        setRawText(tag, remote.tagLabel ? message`${remote.name} ${Math.round(remote.chaseDistance)}m` : baseLabel);
        const tagY=remote.vehicle==='chair'?1.57:1.96;
        labels.place(tag, add(remote.position,[0,tagY,0]));
      }
    }
    const remark=cheer(dt,rider.vehicle==='chair'&&rider.speed>1.1&&!settingsOpen&&!race.paused);
    if(remark && !firstPerson) {
      setText(ui.chairCheer,remark);
      labels.place(ui.chairCheer, transform(root,[-.08,tagHeight+.31,0]));
    }
    const gates=race.event.gates,gate=gates[race.nextGate];
    if (race.phase === 'race' && gate && length(subtract(p,gate.p)) < 96) {
      setText(ui.gateTag,gate.index > 0 && gate.index < gates.length-1 ? message`检查点 ${gate.number}` : gate.number);
      const markerHeight = getCampusProvider(race.worldQuery.campus, race.worldQuery.mapRevision)?.gateTagHeight ?? 6.04;
      labels.place(ui.gateTag, race.worldQuery.courseGround(race.event, [gate.p[0], markerHeight, gate.p[2]], gate.rise));
    }
    labels.end();
    return renderedFrame;
  }

  const travelFrames = createTravelFrames(journal, () => {
    gpu.releaseTargets(true);
    releaseSurfaces();
    lastMap = undefined;
  });
  let stopJourney;
  function cancelTransfer() {
    scenes.cancelLocal();
    ({ world, cars } = scenes.current);
    resetDisplayClock();
  }
  function completeTravel() {
    const request=pendingCampus;
    const {destination,ghost,archive,online,extraGhosts,attemptId}=request;
    const stop=stopJourney?.attemptId===attemptId ? stopJourney?.stop : null;
    if ((online && online.session !== getOnlineRoom()) ||
        (attemptId && race.gameplay.active?.attemptId !== attemptId)) {
      if (scenes.pending) cancelTransfer();
      pendingCampus=stopJourney=null;
      return;
    }
    const arrive = attemptId && prepareTravelArrival(attemptId, destination);
    if (attemptId && (!arrive || getOnlineRoom())) {
      if (scenes.pending) cancelTransfer();
      if (arrive) race.gameplay.cancel(attemptId,'online-room-active');
      stopJourney=null;
      setText(ui.notice, '目的地暂时无法加载，请重试。');
      return;
    }
    let challenge, challengeExtra=[], onlineCourse;
    try {
      const next = scenes.travel(request, Boolean(arrive && !ghost && !online), () => {
        if (ghost) {
          challenge = loadFriendGhost(ghost);
          if (extraGhosts?.length) challengeExtra = extraGhosts.map(item => loadFriendGhost(item).opponent);
          const error = friendEnvironmentError(challenge.event, [challenge.opponent, ...challengeExtra]);
          if (error) throw new GhostFileError(error);
        }
        if (online) onlineCourse = findOnlineCourse(online.route);
      });
      if (!next) return;
      ({world,cars} = next);
    } catch (error) {
      if (pendingCampus===request) pendingCampus=null;
      stopJourney=null;
      journal?.travel(performance.now(), destination, 'failed');
      if (!scenes.drawable) throw error;
      ({world,cars} = scenes.current);
      if (!ghost) console.error(error);
      rideSession.syncWeather();
      if (attemptId) race.gameplay.finish(attemptId, 'failed', { reason: 'map-load-failed', mapId: destination });
      if (ghost) friendImportFailed(error);
      else if (online) online.reject(error);
      else setText(ui.notice, '目的地暂时无法加载，请重试。');
      return;
    }
    if (pendingCampus===request) pendingCampus=null;
    stopJourney=null;
    frameDiagnostics.reset();
    if (touchDevice) {
      resetDisplayClock();
      travelFrames.uploaded(getActiveCampus());
    }
    if (!getOnlineRoom()) releaseRoomMapPackages();
    updateCampusLabels();
    if (challenge) activateFriendChallenge(challenge,archive ? ghost : null,challengeExtra);
    else if (arrive) arrive(courseByCampus[getActiveCampus()]);
    else {
      race.select(courseByCampus[getActiveCampus()]);
      arriveFromTravel(race.event);
      if (online) online.resolve(onlineCourse);
    }
    if(stop && !getOnlineRoom() && resumeStop(race,stop)) cameraRevision++;
    lastMap=undefined;
    ui.notice.hidden=true;
  }

  function update(now) {
    // The first queued rAF can predate the synchronous initial draw. Rewinding
    // the clock would charge the next riding frame for the entire loading time.
    if (priorTimestamp !== undefined && now < priorTimestamp) {
      return;
    }
    const started = performance.now();
    if (recordedRider !== race.rider || recordedSkin !== ownSkin || recordedRig !== ownBicycle ||
        recordedWeather !== getActiveWeatherId() || (rideClips.clip.available && (pendingCampus || getOnlineRoom()))) {
      rideClips.reset();
      rewind.clear();
      recordedRider = race.rider; recordedSkin = ownSkin; recordedRig = ownBicycle; recordedWeather = getActiveWeatherId();
    }
    if (rideClips.playing && (settingsOpen || document.querySelector('dialog[open]'))) rideClips.stop();
    rideClips.sync();
    if (scenes.pending && scenes.pending!==pendingCampus) cancelTransfer();
    const travelling = Boolean(pendingCampus);
    if (!travelFrames.defer(pendingCampus,now) && pendingCampus &&
        (scenes.pending || !getCampusProvider(pendingCampus.destination)?.prepareScene?.()) && now >= pendingCampus.at) {
      completeTravel();
    }
    tickOnline(now);
    phone.sync();
    rideSession.syncWeather(school.weather);
    const { wallTime, dt } = frameTime(now, priorTimestamp);
    if(mapOpen) updateMapReplay(dt);
    priorTimestamp = now;
    const lockSnapshot = stageLockSnapshot(now);
    const locks = evaluateStageLocks(lockSnapshot);
    if (locks.waterRunning) waterTime += dt;
    if (lockSnapshot.chaseSnap?.active) rideSession.syncChaseClock(now, dt);
    const { roomRacing, chaseLocked } = lockSnapshot;
    const { freeRunning } = locks;
    const riding = locks.riding && !travelling;
    if (!riding || !wallTime) frameDiagnostics.suspend();
    const width = stage.clientWidth, height = stage.clientHeight;
    const present = pacing.next(now, preferences.frameLimit, riding,
      renderedSettings !== graphicsRevision || width !== lastStageWidth || height !== lastStageHeight);
    const scaleForStage = () => requestedRenderScale(preferences.resolution, preferences.fixedShortEdge, width, height,
      devicePixelRatio || 1, adaptiveQuality.scale, touchDevice);
    if (present >= 0) {
      const pixels = width * height * scaleForStage() ** 2;
      adaptiveQuality.sample(touchDevice ? present : wallTime, !riding, preferences.aa, preferences.resolution,
        allowAutoSamples(touchDevice, preferences.resolution, pixels), pacing.target === 30, !touchDevice || pacing.limited);
    }
    const requestedScale = scaleForStage();
    const dpr = Math.min(requestedScale, gpu.maxWidth / (width || 1), gpu.maxHeight / (height || 1));
    driveInput.pollGamepad(now, race.rider, locks.gamepadEnabled);
    const simulationStart = performance.now();
    const schoolStep=riding?dt:0;
    if(school.riding&&!school.dialogue&&!venues.dialogue) race.freeClock+=schoolStep;
    else if(!school.dialogue&&!venues.dialogue) advanceRideFrame({
      race, chase: ShadowChase, courier: CampusCourier, driveInput, setTrialPaused: value=>setTrialPaused(value,'stall'), clearInput,
      playSound: playCustomSound, landmarkAt: nearestCourierLandmark, campus: getActiveCampus(),
      now, dt, wallTime, roomRacing, freeRunning, chaseLocked,
    });
    school.tick(schoolStep);
    venues.tick();
    stories.tick(schoolStep);
    rewind.record();
    if (ui.rewindRide.hidden === rewind.available) ui.rewindRide.hidden = !ui.rewindRide.hidden;
    const simulationMs = performance.now() - simulationStart;
    if (typeof updateRideAudio === 'function') updateRideAudio(race.rider, dt, locks.audioEnabled, school.ambience);
    const progressChanged = previousPhase !== race.phase || previousPaused !== race.paused || previousGate !== race.nextGate || previousChasePhase !== ShadowChase.phase;
    const graphicsChanged = renderedSettings !== graphicsRevision || width !== lastStageWidth ||
      height !== lastStageHeight || Math.round(width * dpr) !== canvas.width ||
      Math.round(height * dpr) !== canvas.height;
    const map = mapOpen ? ui.bigMap : ui.miniMap;
    const updates = presentationUpdates({
      now, progressChanged, graphicsChanged, settingsOpen, mapOpen, lastHud, lastMapAt, targetChanged: map !== lastMap,
    });
    // Let temporary upload buffers go out of scope before re-creating screen
    // attachments. No old or half-uploaded scene may be drawn in between.
    const presenting = updates.scene && present >= 0 && !(touchDevice && travelling);
    if (presenting || updates.hud) sampleAtmosphere(trialSkyTime(race),trialSunTime(race));
    if (updates.hud) {
      updateHud();
      lastHud = now;
    }
    const sceneStart = performance.now();
    let frame;
    if (presenting) {
      travelFrames.beforeDraw();
      updateFps(now);
      const visualDt = touchDevice ? Math.min(present, frameTiming.maxFreeStep) : dt;
      frame = drawScene(now, settingsOpen ? 0 : visualDt, width, height, dpr, requestedScale, chaseLocked || (!roomRacing && !freeRunning));
    }
    const sceneMs = performance.now() - sceneStart;
    if (updates.map && !(touchDevice && travelling)) {
      renderCampusMap(map, race, !mapOpen, mapOpen && zoomMap, mapControls.currentOverlay(), currentGuidance().line);
      lastMap = map;
      lastMapAt = now;
    }
    if (frame) travelFrames.submitted();
    if (riding && presenting) {
      frameDiagnostics.record(now, performance.now() - started, simulationMs, sceneMs,
        frame?.viewWidth ?? canvas.width, frame?.viewHeight ?? canvas.height, frame?.reduced);
      if (journal?.sample(now)) saveFreeRide();
    }
  }

  function releaseSurfaces() {
    if (!touchDevice) return;
    viewport.suspend();
    releaseMap(ui.bigMap);
    releaseMap(ui.miniMap);
    sizeCanvas(ui.weatherOverlay, 1, 1);
  }
  function saveFreeRide() {
    if(ready && preferences.resumeRide && !pendingCampus && !getOnlineRoom() && !school.riding &&
        !ShadowChase.active && !CampusCourier.active) rememberStop(race,getStorage());
  }
  window.addEventListener('pagehide',saveFreeRide);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)saveFreeRide();});
  startRenderLoop(canvas, {
    touch: touchDevice,
    frame: update,
    initialize(restoring) {
      if (restoring) rebuildRidingGeometry();
      gpu = renderer(canvas, [], { touch: touchDevice });
      routeMeshes.clear();
      scenes = createRidingScenes(gpu,routeMeshes,touchDevice,()=>preferences.graphicsQuality,journal);
      ({ world, cars } = scenes.current);
      models = createRideModels(gpu);
      courierBeacon = new gpu.Mesh(makeCourierBeaconShape());
      venueMeshes = new Map(Object.entries(VENUE_CATEGORY_META).map(([kind, meta]) => [kind, new gpu.Mesh(makeVenueMarkerShape(meta.color))]));
      shuttleMesh = undefined;
      refreshBicycleModels();
      gpu.checkUpload();
      ready = true;
      if (!restoring && ui.onlineCodeInput.value && !getOnlineRoom()) showOnlineDialog();
      else if(!restoring && preferences.resumeRide && !getOnlineRoom() && !pendingCampus) {
        const stop=readStop(getStorage());
        if(stop && stop.map===getActiveCampus()) {
          if(resumeStop(race,stop))cameraRevision++;
        } else if(stop) {
          queueCampusTravel({destination:stop.map,mapRevision:stop.revision});
          if(pendingCampus?.attemptId)stopJourney={stop,attemptId:pendingCampus.attemptId};
        }
      }
      document.getElementById('bootLoader')?.setAttribute('hidden','');
      if (restoring) {
        ui.notice.hidden = !pendingCampus;
        updateHud();
      }
    },
    suspend() {
      journal?.record(performance.now(), 'hidden');
      if (touchDevice) gpu.releaseTargets(true);
      releaseSurfaces();
    },
    resume() {
      resetDisplayClock();
      travelFrames.reset();
      journal?.record(performance.now(), 'visible');
      frameDiagnostics.suspend();
      if (!getOnlineRoom()) priorTimestamp = undefined;
      renderedSettings = -1;
      lastMap = undefined;
      lastHud = -Infinity;
    },
    lost() {
      scenes?.cancelLocal(true);
      journal?.record(performance.now(), 'webgl-lost');
      clearInput();
      if (!getOnlineRoom() && !race.paused && (race.phase === 'race' || race.phase === 'count')) setTrialPaused(true,'webgl');
      routeMeshes.clear();
      gpu = scenes = world = cars = models = courierBeacon = shuttleMesh = venueMeshes = null;
      releaseSurfaces();
      unavailable('3D 渲染已暂停，等待浏览器恢复。');
    },
    failed(error) {
      journal?.record(performance.now(), 'error');
      console.error(error);
      unavailable('无法启动 3D。请换支持 WebGL 2 的浏览器，或查看俯视地图。');
    },
  });
  if (!touchDevice) window.requestIdleCallback?.(medalTravel.preloadDestinations);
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
  setPersonalRideMode: settings.setPersonalRideMode,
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
  highlightBudgetParts: workshop.highlightBudgetParts,
  timeLabel,
});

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
  dismissMenu: () => menus?.dismiss(),
    getMapOpen: () => mapOpen,
    setMapOpen: v => { mapOpen = Boolean(v); sceneHud.setMapOpen(mapOpen); },
  };
}

export { run };
