import { getLanguage, translate, setText } from './language.js';
import { schoolEnglish } from '../data/whut-english.js';
import { getActiveCampus, worldState } from '../core/state.js';
import { getGameplayProfileId } from '../core/gameplay-profiles.js';
import { openArcade } from './whut-arcade.js';
import { CampusCourier } from '../race/courier.js';
import { getCampusProvider } from '../world/registry.js';
import { createWhutSession } from './whut-session.js';
import { createRoadsideShuttle } from './roadside-shuttle.js';

const en = () => getLanguage() === 'en';
const t = text => en() ? schoolEnglish[text] ?? translate(text) : text;
const daySeed = () => crypto.getRandomValues(new Uint32Array(1))[0];

export function installSchoolDay({ career, race, clearInput, focusStage, closeSettings, resetView, pauseTrial, available, getSkin, onArcadeCoin }) {
  const ui = Object.fromEntries(
    ['Entry', 'Start', 'Restart', 'Dialog', 'Close', 'Title', 'Text', 'Actions', 'Trip', 'Skip', 'Pause', 'Exit']
      .map(key => [key, document.getElementById('school' + key)]),
  );

  function panel(title, text, buttons, scene = false, stations = false, meta = { closeHidden: true, headHidden: true, headText: '' }) {
    clearInput();
    ui.Close.hidden = meta.closeHidden;
    const head = ui.Dialog.querySelector('.school-head');
    head.hidden = meta.headHidden;
    if (!meta.headHidden) head.querySelector('small').textContent = meta.headText;
    ui.Dialog.classList.toggle('stations', stations);
    ui.Dialog.classList.toggle('scene', scene);
    ui.Title.textContent = t(title).replace(/^\d\d:\d\d　/, '');
    ui.Text.hidden = !text;
    ui.Text.textContent = t(text);
    ui.Actions.replaceChildren(...buttons.map(([label, click, highlight, detail]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = t(label);
      b.className = 'action';
      if (highlight) b.classList.add('route-stop');
      if (detail) {
        const info = document.createElement('span');
        info.textContent = detail;
        b.append(info);
      }
      b.onclick = () => { if (ui.Dialog.open && b.isConnected) { ui.Dialog.close(); click(); } };
      return b;
    }));
    ui.Dialog.showModal();
    ui.Title.focus({ preventScroll: true });
    ui.Dialog.scrollTop = 0;
  }

  const ports = {
    career,
    getMapId: getActiveCampus,
    getProfileId: getGameplayProfileId,
    isOnline: () => Boolean(worldState.onlineRoom),
    getPhase: () => race.phase,
    isPaused: () => Boolean(race.paused),
    setPaused: paused => { race.paused = paused; },
    getGameplayActive: () => race.gameplay.active,
    requestAttempt: (actionId, params) => Boolean(race.gameplay.request(actionId, params)),
    finishAttempt: (attemptId, status, facts) => { race.gameplay.finish(attemptId, status, facts); },
    cancelAttempt: (attemptId, reason) => { race.gameplay.cancel(attemptId, reason); },
    subscribeResults: handler => race.gameplay.subscribe(handler),
    getRider: () => race.rider,
    locateRider(position, heading) {
      Object.assign(race.rider, {
        position, heading, speed: 0, steering: 0, throttle: 0, brake: 0, yawRate: 0, lean: 0, slip: 0,
        sprinting: false, stationaryBrake: 0, trafficKick: null, terrainContact: undefined, terrainPitch: undefined,
      });
      race.previousRiderPose = null;
      race.accumulator = 0;
      race.moved = true;
    },
    getCourierRemaining: () => CampusCourier.remaining,
    setCourierRemaining: value => { CampusCourier.remaining = value; },
    advanceCourierElapsed: ms => { CampusCourier.elapsedMs += ms; },
    getGraph: () => getCampusProvider('whut', 'whut-1').buildNetwork(),
    getRideElevation: (x, z) => race.worldQuery.rideElevation(x, z),
    getTrafficElevation: () => race.worldQuery.trafficElevation,
    safeToRide: (x, z) => race.worldQuery.safeToRide(x, z, true),
    isAvailable: available,
    getLanguage,
    en,
    t,
    daySeed,
    getSkin,
    openArcade,
    panel,
    closeDialog: () => ui.Dialog.close(),
    isDialogOpen: () => Boolean(ui.Dialog.open),
    setTripHidden: hidden => { ui.Trip.hidden = hidden; },
    setSkipHidden: hidden => { ui.Skip.hidden = hidden; },
    setPauseHidden: hidden => { ui.Pause.hidden = hidden; },
    setPauseLabel: label => { ui.Pause.textContent = label; },
    setExitHidden: hidden => { ui.Exit.hidden = hidden; },
    updateEntry({ hidden, startLabel, startDisabled, restartHidden }) {
      ui.Entry.hidden = hidden;
      if (hidden) return;
      setText(ui.Start, startLabel);
      ui.Start.disabled = startDisabled;
      ui.Restart.hidden = restartHidden;
    },
    onMinuteChange(minute) {
      if (minute == null) delete race.storyMinute;
      else race.storyMinute = minute;
    },
    onArcadeCoin,
    clearInput,
    focusStage,
    closeSettings,
    resetView,
    pauseTrial,
  };
  const session = createWhutSession(ports);
  const getService = () => getCampusProvider(getActiveCampus(),race.worldQuery?.mapRevision)?.shuttle;
  const shuttle = createRoadsideShuttle({
    ...ports, getService, getRevision: () => race.worldQuery.mapRevision,
    controls(visible, primary, cancel, paused) {
      if (ui.Trip.hidden === visible) ui.Trip.hidden = !visible;
      const hideSkip = !visible || !primary;
      if (ui.Skip.hidden !== hideSkip) ui.Skip.hidden = hideSkip;
      if (ui.Exit.hidden !== (visible && !cancel)) ui.Exit.hidden = visible && !cancel;
      if (ui.Pause.hidden) ui.Pause.hidden = false;
      setText(ui.Skip,primary || t('跳过行程'));
      setText(ui.Exit,cancel ? (en()?'Cancel':'取消候车') : t('退出剧情'));
      setText(ui.Pause,t(paused?'继续':'暂停'));
    },
  });

  race.gameplay.register('campus-ride', session.handleRideAttempt);
  race.gameplay.register('campus-arcade', session.handleArcadeAttempt);
  race.gameplay.register('campus-shuttle', request => getService() ? shuttle.prepare(request) : session.handleShuttleAttempt(request));

  ui.Start.onclick = () => session.storyActive ? session.exit() : session.open(false);
  ui.Restart.onclick = () => session.open(true);
  ui.Exit.onclick = () => shuttle.active ? shuttle.cancel() : session.exit();
  ui.Close.onclick = () => { if (!ui.Close.hidden && ui.Dialog.open) session.closeFromDialog(); };
  ui.Dialog.oncancel = e => {
    e.preventDefault();
    session.cancelDialog();
  };
  ui.Skip.onclick = () => shuttle.active ? shuttle.action() : session.alight(true);
  ui.Pause.onclick = () => { ui.Pause.textContent = session.togglePause(); };

  addEventListener('pagehide', session.checkpoint);
  document.addEventListener('visibilitychange', () => { if (document.hidden) session.checkpoint(); });

  return {
    tick(dt) { session.tick(dt); shuttle.tick(dt); },
    venueAdapter: session.venueAdapter,
    shuttleAdapter: {
      isStoryActive: () => false, dockedInStoryTrip: () => false,
      getStoryContext: () => null, getSpecialPrompt: shuttle.prompt,
    },
    storyVenueContext: session.storyVenueContext,
    work: session.work,
    cancelForTravel() { shuttle.cancel(); session.cancelForTravel(); },
    get storyActive() { return session.storyActive; },
    get controls() { return session.controls || shuttle.active; },
    get status() { return shuttle.status ?? session.status; },
    get phone() { return session.phone; },
    get weather() { return session.weather; },
    get rainAfterDark() { return session.rainAfterDark; },
    get ambience() { return session.ambience; },
    get dormBlackout() { return session.dormBlackout; },
    get riding() { return session.riding || shuttle.active; },
    get approaching() { return shuttle.approaching; },
    get dialogue() { return session.dialogue; },
    get line() { return session.line; },
    get target() { return session.target; },
  };
}
