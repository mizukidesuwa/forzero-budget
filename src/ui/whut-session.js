// @ts-check
import { personalProfileId } from '../core/gameplay-profiles.js';
import { ROAD_Y } from '../core/math.js';
import { whut } from '../data/whut.js';
import { daySummary, schoolActions, scheduleDay, schoolMigration, schoolDay as rules, schoolTask, whutStory } from '../data/whut-day.js';
import { campusEvents, newDiary, outing, recordEvent, reply, ruleText, sprintLimit } from '../data/whut-events.js';
import { schoolPhone } from './whut-phone.js';
import { schoolTime, rollSeconds, schoolClock as clock, meetingPlace } from '../data/whut-agenda.js';
import { lessonPhase, library, courseFor, studyOptions, canStudy, usefulStop } from '../data/whut-schedule.js';
import { checkMessages } from '../data/whut-messages.js';
import { englishSchoolMessage } from '../data/whut-english.js';
import { boardShuttle, nearbyStop, shuttleStops, validShuttleTrip } from '../world/school-shuttle.js';
import { schoolDirections } from '../world/school-directions.js';
import { MAP_VENUE_RULES, mapVenueByStoryNode } from '../data/map-venues.js';
import { turnPrompt } from './ride-status.js';

const runId = 'whut-day';
const nodes = /** @type {Record<string, readonly number[]>} */ (whut.nodes);
/** @param {string} id */
const point = id => [nodes[id][0], ROAD_Y, nodes[id][1]];
/** @param {string} id */
const storyVenue = id => mapVenueByStoryNode('whut', id);
/** @param {string} id */
const routeNode = id => storyVenue(id)?.approachNode ?? id;
/** @param {string} id */
const targetPoint = id => {
  const v = storyVenue(id);
  return v ? [v.entry[0], ROAD_Y, v.entry[1]] : point(id);
};
/** @param {string} id @param {readonly number[]} pos */
const targetGap = (id, [x, , z]) => {
  const v = storyVenue(id);
  return v ? Math.hypot(v.entry[0] - x, v.entry[1] - z) : Math.hypot(nodes[id][0] - x, nodes[id][1] - z);
};
/** @param {string} a @param {string} b */
const toward = (a, b) => Math.atan2(nodes[b][1] - nodes[a][1], nodes[b][0] - nodes[a][0]);
/** @param {string} id @param {readonly number[]} pos */
const gap = (id, [x, , z]) => Math.hypot(nodes[id][0] - x, nodes[id][1] - z);

/**
 * DOM-less state machine for the WHUT Day story, shuttle trips, and arcade sessions.
 * All UI, storage/career runtime, and gameplay transport are supplied via ports.
 * @param {{
 *   career: {
 *     open: (story: any, opts: any) => any,
 *     peekRun: (runId: string, profileId?: string) => any,
 *     resetRun: (runId: string, profileId?: string, resetState?: any) => boolean,
 *   },
 *   getMapId: () => string,
 *   getProfileId: () => string,
 *   isOnline: () => boolean,
 *   getPhase: () => string,
 *   isPaused: () => boolean,
 *   setPaused: (paused: boolean) => void,
 *   getGameplayActive: () => { attemptId: string } | null,
 *   requestAttempt: (actionId: string, params: Record<string, unknown>) => boolean,
 *   finishAttempt: (attemptId: string, status: string, facts: Record<string, unknown>) => void,
 *   cancelAttempt: (attemptId: string, reason: string) => void,
 *   subscribeResults: (handler: (result: any) => void) => () => void,
 *   getRider: () => { position: number[], heading: number, speed: number, travel: number },
 *   locateRider: (position: number[], heading: number) => void,
 *   getCourierRemaining: () => number,
 *   setCourierRemaining: (value: number) => void,
 *   advanceCourierElapsed: (ms: number) => void,
 *   getGraph: () => any,
 *   getRideElevation: (x: number, z: number) => number,
 *   getTrafficElevation: () => ((x: number, z: number, dir: number[]) => number),
 *   safeToRide: (x: number, z: number) => boolean,
 *   isAvailable: () => boolean,
 *   getLanguage: () => string,
 *   en: () => boolean,
 *   t: (text: string) => string,
 *   daySeed: () => number,
 *   getSkin: () => any,
 *   openArcade: (opts: { skin: any, replay: boolean, en: boolean, finish: () => void, exit: () => void }) => { dispose: () => void },
 *   panel: (title: string, text: string, buttons: any[], scene?: boolean, stations?: boolean, meta?: { closeHidden: boolean, headHidden: boolean, headText: string }) => void,
 *   closeDialog: () => void,
 *   isDialogOpen: () => boolean,
 *   setTripHidden: (hidden: boolean) => void,
 *   setSkipHidden: (hidden: boolean) => void,
 *   setPauseHidden: (hidden: boolean) => void,
 *   setPauseLabel: (label: string) => void,
 *   setExitHidden: (hidden: boolean) => void,
 *   updateEntry: (info: { hidden: boolean, startLabel: string, startDisabled: boolean, restartHidden: boolean }) => void,
 *   onMinuteChange: (minute: number | null) => void,
 *   onArcadeCoin?: (replay: boolean) => void,
 *   clearInput: () => void,
 *   focusStage: () => void,
 *   closeSettings: () => void,
 *   resetView: () => void,
 *   pauseTrial: () => void,
 * }} ports
 */
export function createWhutSession(ports) {
  const {
    career, getMapId, getProfileId, isOnline, getPhase, isPaused, setPaused, getGameplayActive,
    requestAttempt, finishAttempt, cancelAttempt, subscribeResults, getRider, locateRider,
    getCourierRemaining, setCourierRemaining, advanceCourierElapsed, getGraph, getRideElevation,
    getTrafficElevation, safeToRide, isAvailable, getLanguage, en, t, daySeed, getSkin,
    openArcade, panel, closeDialog, isDialogOpen, setTripHidden, setSkipHidden, setPauseHidden,
    setPauseLabel, setExitHidden, updateEntry, onMinuteChange, onArcadeCoin,
    clearInput, focusStage, closeSettings, resetView, pauseTrial,
  } = ports;

  let profileId = personalProfileId;
  /** @type {any} */
  let runner = null;
  /** @type {any} */
  let job = null;
  /** @type {any} */
  let bus = null;
  /** @type {any} */
  let day = null;
  let opening = false;
  let owned = false;
  /** @type {string | null} */
  let previousCampus = null;
  let previousSave = 0;
  let elapsed = 0;
  /** @type {number} */
  let minute = 0;
  /** @type {(() => void) | null} */
  let unlisten = null;
  let notice = false;
  /** @type {any} */
  let diary = null;
  /** @type {{ dispose: () => void } | null} */
  let performanceScene = null;
  /** @type {any} */
  let phone = null;
  /** @type {any} */
  let view = null;
  /** @type {string | null} */
  let replyOption = null;
  /** @type {any} */
  let status = undefined;
  let tripVisible = false;
  let arcadeId = '';
  let secondTake = false;

  /** @param {string} id @param {any} currentDay @param {any} choices @param {any} variables */
  function message(id, currentDay, choices, variables) {
    if (en()) return englishSchoolMessage(id, currentDay, choices, variables);
    const { regular, meeting } = currentDay;
    if (id === 'lunch') return ['11:48　室友的语音', '帮我带份热干面到鉴湖站行不\n酱另放 上次到手已经能拿筷子整个挑起来了'];
    if (id === 'notice') return ['14:35　项目群　' + (regular ? '本周例会' : '临时补会'),
      meeting === 'online' ? '会议室满了，今天线上开。链接在上周那个群里。' :
      meeting === 'move' ? '下午改到东院教四楼了，鉴湖站能坐校车过去。' :
      '下午飞马广场见，聊聊以后怎么少开点会。'];
    if (id === 'library') return ['19:10　晚自习搭子',
      (variables.diary?.done?.favour === currentDay.day ? '给你留了个靠窗的位子。' : '来图书馆吗？') +
      '\n今晚真得学了\n\n佰港城现在几个人你知道吗'];
    if (id === 'game') return ['滴蜡DX', '“你不是说今天不打吗？”\n“对啊，我在等你打。”'];
    if (id === 'again') return ['20:28　群消息又响了', '阿哲：回来吗\n阿哲：我准备锁门了\n阿哲：你回个字也行'];
    return ['今日小结', daySummary(currentDay, choices, variables) + '\n23:00 宿舍断电'];
  }

  const refreshMail = () => { if (phone?.update()) checkpoint(); };
  /** @param {string} id */
  const lookup = id => campusEvents.find(e => e.id === id);
  const mission = () => lookup(diary?.active);
  /** @param {string} id */
  const distance = id => targetGap(id, getRider().position);
  /** @param {string} task */
  const destination = task => {
    if (task === 'food') return 'jh';
    if (task === 'lesson') return morning() ? day.course.node : '';
    if (task !== 'roam') return rules.tasks[/** @type {keyof typeof rules.tasks} */ (task)];
    const event = mission();
    if (!event) return beforeRollEnds() ? day.course.node : '';
    return event.mode === 'shuttle' && !diary.boarded ? event.origin : event.via && !diary.via ? event.via : event.target;
  };
  const enabled = () => getMapId() === 'whut' && !isOnline() && getPhase() === 'free' &&
    getProfileId() === profileId && isAvailable();
  const canStep = () => Boolean(job && runner && enabled() && getGameplayActive()?.attemptId === job.id);
  const freeRide = () => !runner && !bus && !isPaused() && !getGameplayActive() && enabled();
  const phase = () => lessonPhase(day, diary, minute);
  const beforeRollEnds = () => phase() === 'upcoming' || phase() === 'roll';
  const morning = () => beforeRollEnds() || phase() === 'late';

  function refreshEntry() {
    if (getMapId() !== 'whut' || isOnline()) {
      updateEntry({ hidden: true, startLabel: '', startDisabled: true, restartHidden: true });
      return;
    }
    const saved = career.peekRun(runId, profileId);
    const busy = !runner && (!enabled() || Boolean(getGameplayActive()));
    updateEntry({
      hidden: false,
      startLabel: t(runner ? '退出剧情' : busy ? '请先结束活动' : saved && !saved.finished ? '继续剧情' : '开启剧情'),
      startDisabled: busy,
      restartHidden: !saved || busy,
    });
  }

  function snapshot() {
    const { position, heading } = getRider();
    return {
      elapsed,
      minute,
      position,
      heading,
      notice,
      diary: structuredClone(diary),
      foodLeft: job?.task === 'food' ? getCourierRemaining() : null,
      aboard: bus ? { start: bus.start, end: bus.end, time: bus.time } : null,
    };
  }

  function checkpoint() {
    if (!runner || !job) return;
    runner.checkpoint(job.id, snapshot());
    previousSave = elapsed;
  }

  /** @param {boolean} visible */
  function setTripVisible(visible) {
    tripVisible = visible;
    setTripHidden(!visible);
  }

  function exit() {
    checkpoint();
    performanceScene?.dispose();
    performanceScene = null;
    const active = runner;
    runner = null;
    phone = null;
    unlisten?.();
    unlisten = null;
    active?.close();
    profileId = personalProfileId;
    job = bus = null;
    onMinuteChange(null);
    closeDialog();
    setTripVisible(false);
    clearInput();
    refreshEntry();
    resetView();
  }

  /** @param {string} title @param {string} text @param {any[]} buttons @param {boolean} [scene] @param {boolean} [stations] */
  function showPanel(title, text, buttons, scene = false, stations = false) {
    clearInput();
    panel(title, text, buttons, scene, stations, {
      closeHidden: !runner || view?.node.id === 'summary',
      headHidden: !runner,
      headText: runner ? (en() ? 'Day ' + (day.day + 1) : day.label) + '　' + clock(minute) : '',
    });
  }

  /** @param {string} task */
  function route(task) {
    const target = destination(task);
    return target && schoolDirections(getGraph(), routeNode(target), getTrafficElevation());
  }

  /** @param {any} node @param {string} viewId */
  function showScene(node, viewId) {
    const owner = runner;
    const replay = node.id === 'encore';
    const finish = () => {
      if (runner !== owner || !owner.advance(viewId)) return;
      performanceScene?.dispose();
      performanceScene = null;
      const cost = outing.gameMinutes[replay ? 1 : 0];
      minute = Math.max(minute, Math.min(rules.lightsOut, minute + cost));
      diary.done.game = day.day;
      diary.purchases = [
        ...(diary.purchases ?? []),
        {
          venueId: 'dila-dx', venueName: '滴蜡DX', enVenueName: 'Dila DX', itemId: 'coin',
          itemName: replay ? '滴蜡DX 再来一把' : '滴蜡DX 投币',
          enItemName: replay ? 'Dila DX one more' : 'Dila DX coin',
          price: 4, minute,
        },
      ];
      owner.commitVariables(snapshot());
      resetView();
      present();
    };
    const cancel = () => {
      if (runner !== owner) return;
      performanceScene?.dispose();
      performanceScene = null;
      owner.rewind(replay ? 'again' : 'roam', snapshot());
      resetView();
      present();
    };
    clearInput();
    performanceScene = openArcade({ skin: getSkin(), replay, en: en(), finish, exit: cancel });
  }

  function present() {
    if (!runner || performanceScene) return;
    view = runner.readView();
    const { node, viewId, finished, choices, variables } = view;
    setTripVisible(false);
    status = undefined;
    if (finished) return exit();
    phone.update();
    onMinuteChange(minute);
    if (node.type === 'choice') {
      if (node.presentation === 'phone') {
        const option = replyOption ?? 'open';
        replyOption = null;
        if (runner.choose(viewId, option)) present();
        return;
      }
      let [title, text] = message(node.id, day, choices, variables);
      if (node.id === 'again') {
        title = title.replace('20:28', clock(minute));
        if (minute < library.early) text = en() ? 'Zhe: By “one game” did you mean all day, from open to close?' : '阿哲：你说的就一把是指从开门打到关门吗';
      }
      if (node.id === 'game' && diary.done.game === day.day - 1) text = en() ? 'It’s you again! One more game?' : '朋友一眼就认出那顶头盔。“昨天说的最后一把，今天还算数吗？”';
      const options = node.options.filter((/** @type {any} */ o) => !['learn', 'study'].includes(o.optionId) || canStudy(minute, diary.studied));
      showPanel(title, text, options.map((/** @type {any} */ o) => {
        const cost = o.optionId === 'one' ? outing.gameMinutes[0] : o.optionId === 'last' ? outing.gameMinutes[1] : 0;
        return [t(o.text) + (cost ? (en() ? ' (' : '（') + cost + (en() ? ' min)' : ' 分钟）') : ''), () => {
          if (!runner?.choose(viewId, o.optionId)) return;
          if (node.id === 'summary' && o.optionId === 'next') open(false, profileId);
          else present();
        }];
      }), true);
    } else if (node.type === 'dialogue') {
      if (node.id === 'show' || node.id === 'encore') return showScene(node, viewId);
      if (node.id === 'unread' || node.id === 'last') {
        if (runner.advance(viewId)) present();
        return;
      }
      const event = node.id === 'report' && lookup(diary.last);
      const title = event ? (en() ? event.en : event.title) : t(node.speaker);
      const body = node.id === 'quiet' && diary.studyMinutes
        ? (en() ? 'Studied for ' + diary.studyMinutes + ' minutes.' : '学了 ' + diary.studyMinutes + ' 分钟。') + '\n' + t(node.text)
        : node.text;
      showPanel(title, event ? reply(event, diary.miss, en()) : body, [['知道了', () => { if (runner.advance(viewId)) present(); }]], true);
    } else if (node.type === 'activity') {
      opening = true;
      let result;
      try { result = runner.start(viewId); } finally { opening = false; }
      if ('reason' in result) return showPanel('暂时无法出发', '请先结束当前活动。', [['返回骑行', exit]]);
      if (node.action === 'courier') {
        job = { id: result.attemptId, task: 'food', hold: 0, directions: route('food') };
        if (variables.foodLeft != null) setCourierRemaining(variables.foodLeft);
      }
      setExitHidden(false);
      job.travel = getRider().travel;
      setPauseLabel(t('暂停'));
      setSkipHidden(true);
      setTripVisible(true);
      checkpoint();
      focusStage();
    }
  }

  /** @param {any} request */
  function handleRideAttempt(request) {
    if (!opening || !runner || !enabled() || getGameplayActive() || !schoolTask(request?.task) ||
      request.mapRevision !== 'whut-1' || request.profileId !== profileId) return null;
    return {
      profileId: request.profileId,
      snapshot: { task: request.task, mapId: 'whut', mapRevision: request.mapRevision },
      /** @param {{ attemptId: string }} attempt */
      start({ attemptId }) {
        job = {
          id: attemptId,
          task: request.task,
          directions: route(request.task),
          hold: 0,
          visitedMall: Boolean(runner.readView().choices.game),
        };
      },
      setPaused: setRidePaused,
      /** @param {{ attemptId: string }} result */
      release(result) {
        if (job?.id !== result.attemptId) return;
        setPaused(false);
        clearInput();
        if (bus) leaveBus(bus.start);
        setTripVisible(false);
      },
    };
  }

  /** @param {any} result */
  function onResult(result) {
    if (job?.id !== result.attemptId) return;
    const food = job.task === 'food';
    job = null;
    if (owned) return;
    if (food && result.status !== 'cancelled') {
      if (result.status === 'completed') diary.done.favour = day.day;
      phone.conclude('lunch', result.status);
      runner.commitVariables(snapshot(), { lastAttemptId: result.attemptId });
      present();
    } else {
      const old = runner;
      runner = phone = null;
      unlisten?.();
      unlisten = null;
      onMinuteChange(null);
      setTripVisible(false);
      closeDialog();
      queueMicrotask(() => { old?.close(); refreshEntry(); });
    }
  }

  /** @param {string} resultStatus @param {string} [arrived] */
  function settle(resultStatus, arrived = job.task) {
    if (!canStep()) return;
    owned = true;
    try {
      if (arrived === 'lesson') { diary.done.class = day.day; phone.conclude('seat', resultStatus); }
      if (arrived === 'meet' || arrived === 'move') phone.conclude('notice', resultStatus);
      if (arrived === 'study') phone.conclude('library', resultStatus);
      if (arrived === 'outing') phone.conclude(diary.last, diary.miss ? 'failed' : 'completed');
      if (arrived === 'study') diary.studied = true;
      const late = arrived === 'lesson' ? { late: resultStatus === 'failed' } : {};
      // Only an explicit change of plan abandons a delivery. Save/exit still resumes it.
      const delivery = job.task === 'food' ? { landmarkId: 'jianhu' } : {};
      finishAttempt(job.id, resultStatus, { ...snapshot(), ...late, ...delivery, timeMs: Math.round(elapsed * 1000), arrived });
    } finally { owned = false; }
    present();
  }

  /** @param {boolean} paused */
  function setRidePaused(paused) {
    setPaused(paused);
    setPauseLabel(t(paused ? '继续' : '暂停'));
  }

  const atArcade = () => distance('mall') <= MAP_VENUE_RULES.arcadeRadius && Math.abs(getRider().speed) <= rules.stop;

  function handleArcadeAttempt() {
    if (!freeRide() || !atArcade() || performanceScene || isPaused()) return null;
    return {
      profileId: getProfileId(),
      snapshot: { mapId: 'whut', mapRevision: 'whut-1' },
      /** @param {{ attemptId: string }} attempt */
      start({ attemptId }) {
        arcadeId = attemptId;
        clearInput();
        performanceScene = openArcade({
          skin: getSkin(),
          replay: secondTake,
          en: en(),
          finish: () => finishAttempt(attemptId, 'completed', {}),
          exit: () => cancelAttempt(attemptId, 'exit'),
        });
      },
      /** @param {{ attemptId: string, status: string }} result */
      release(result) {
        if (result.attemptId !== arcadeId) return;
        if (result.status === 'completed') {
          onArcadeCoin?.(secondTake);
          secondTake = !secondTake;
        }
        performanceScene?.dispose();
        performanceScene = null;
        arcadeId = '';
        resetView();
        focusStage();
      },
    };
  }

  /** @param {string} station */
  function openShuttlePicker(station) {
    if (bus || isPaused() || isDialogOpen() || !(runner ? canStep() : freeRide())) return;
    const owner = job?.id;
    const event = runner ? mission() : null;
    const required = event?.mode === 'shuttle' && !diary.boarded ? event.target : '';
    const goal = required || (runner ? destination(job.task) : '');
    const chosen = runner && (event || job.task !== 'roam' && job.task !== 'walk' &&
      !(job.task === 'home' && view.choices.again === 'last'));
    const blocked = event && ['slow', 'sprint'].includes(event.mode);
    /** @param {string} stop @param {string} target */
    const meters = (stop, target) => targetGap(target, point(stop));
    const marked = chosen && !blocked ? usefulStop(station, goal, shuttleStops, meters, required) : '';
    const options = shuttleStops.filter(s => s !== station).map(s => [t(rules.stops[/** @type {keyof typeof rules.stops} */ (s)]), () => {
      if (owner) { if (job?.id === owner) board(station, s); }
      else requestAttempt('campus-shuttle', { start: station, end: s });
    }, s === marked, goal ? Math.round(meters(s, goal)) + (en() ? ' m' : ' 米') : '']);
    const name = !goal ? '' : required ? t(rules.stops[/** @type {keyof typeof rules.stops} */ (required)]) : job.task === 'food' ? t('鉴湖站') : event ? (en() ? event.en : event.title) :
      goal === day?.course.node && morning() ? t(day.course.name) : t(rules.names[/** @type {keyof typeof rules.names} */ (job?.task)] ?? '');
    const note = blocked ? ruleText(event, en()) : goal ? (en() ? 'Distance to ' + name : '下车后到' + name + '的直线距离') : '';
    showPanel(t(rules.stops[/** @type {keyof typeof rules.stops} */ (station)]), note, [...options, ['继续骑行', focusStage]], false, true);
  }

  /** @param {string} stop */
  function leaveBus(stop) {
    bus = null;
    setSkipHidden(true);
    setExitHidden(false);
    clearInput();
    if (getMapId() === 'whut') {
      locateRider(point(stop), toward(stop, rules.faces[/** @type {keyof typeof rules.faces} */ (stop)]));
      resetView();
    }
  }

  /** @param {any} request */
  function handleShuttleAttempt(request) {
    const { start, end } = request ?? {};
    if (!freeRide() || !validShuttleTrip(start, end) || nearbyStop(getRider().position) !== start) return null;
    return {
      profileId: getProfileId(),
      snapshot: { mapId: 'whut', mapRevision: 'whut-1', start, end },
      /** @param {{ attemptId: string }} attempt */
      start({ attemptId }) { board(start, end, 0, attemptId); },
      setPaused: setRidePaused,
      /** @param {{ attemptId: string, status: string }} result */
      release(result) {
        if (bus?.attemptId !== result.attemptId) return;
        setPaused(false);
        setTripVisible(false);
        leaveBus(result.status === 'completed' ? end : start);
      },
    };
  }

  /** @param {string} start @param {string} end @param {number} [time] @param {string} [attemptId] */
  function board(start, end, time = 0, attemptId) {
    if (!attemptId && (!canStep() || bus || isPaused() || !validShuttleTrip(start, end))) return;
    const trip = boardShuttle(getGraph(), start, end);
    if (runner) {
      const event = mission();
      if (event?.mode === 'shuttle') diary.boarded = end === event.target;
      if (event?.mode === 'sprint' || event?.mode === 'slow') diary.over = true;
    }
    bus = { ...trip, time: Math.max(0, Math.min(time, trip.duration)), attemptId };
    setExitHidden(!runner);
    setTripVisible(true);
    setSkipHidden(false);
    setPauseHidden(false);
    setPauseLabel(t('暂停'));
    clearInput();
    checkpoint();
    resetView();
  }

  /** @param {number} dt */
  function advance(dt) {
    elapsed += dt;
    // Aboard the shuttle the ordinary riding frame is suspended. Charge the
    // delivery clock once here, including any skipped part of the trip.
    if (bus && job.task === 'food') {
      setCourierRemaining(Math.max(0, getCourierRemaining() - dt));
      advanceCourierElapsed(dt * 1000);
    }
    minute = schoolTime(minute, dt, diary.done.class === day.day);
    refreshMail();
    onMinuteChange(minute);
  }

  /** @param {boolean} skip @param {boolean} [changingPlans] */
  function alight(skip, changingPlans = false) {
    if (bus?.attemptId && !isPaused()) {
      finishAttempt(bus.attemptId, 'completed', { skipped: skip });
      return;
    }
    if (!bus || !canStep() || isPaused()) return;
    if (skip) advance(bus.duration - bus.time);
    leaveBus(bus.end);
    job.station = null;
    job.travel = getRider().travel;
    job.directions = route(job.task);
    if (job.task === 'food' && getCourierRemaining() <= 0) {
      finishAttempt(job.id, 'failed', { reason: 'courier-timeout' });
      return;
    }
    if (changingPlans) return;
    if (job.task === 'walk') settle('completed');
    else checkpoint();
  }

  /** @param {boolean} restart @param {string} [profile] */
  function open(restart, profile = personalProfileId) {
    if (runner) exit();
    if (!enabled() || getGameplayActive()) return;
    profileId = profile;
    closeSettings();
    const saved = career.peekRun(runId, profileId);
    const old = saved?.variables ?? {};
    const next = saved?.finished && !restart;
    const index = Number.isSafeInteger(old.day) && old.day >= 0 ? old.day : 0;
    const legacyRoom = Boolean(saved && !next && (saved.packageVersion !== '4' || old.legacyRoom));
    const pinned = saved && !next ? (old.course ?? 'math') : undefined;
    day = scheduleDay(index + (next ? 1 : 0), Number.isInteger(old.seed) ? old.seed : daySeed(), pinned, old.diary?.decisions);
    if (legacyRoom) {
      day.course = { ...courseFor(0, day.seed) };
      day.moved = false;
    }
    diary = newDiary(old.diary, !(restart || next));
    if (restart) for (const [id, decision] of Object.entries(diary.decisions)) if (decision.day === day.day) delete diary.decisions[id];
    if (restart) for (const ledger of [diary.done, diary.skipped, diary.history]) for (const key of Object.keys(ledger))
      if (ledger[key] === day.day) delete ledger[key];
    if (saved && (restart || next)) {
      career.resetRun(runId, profileId, { variables: { day: day.day, seed: day.seed } });
    }
    const story = whutStory(day);
    const migration = schoolMigration(story, ['3', '2'].includes(saved?.packageVersion) ? saved.packageVersion : '1');
    runner = career.open(story, { runId, migration, profileId, localActions: schoolActions });
    unlisten = subscribeResults(onResult);
    runner.commitVariables({
      seed: day.seed,
      day: day.day,
      course: day.course.id,
      legacyRoom,
      meeting: day.meeting,
      cancelled: day.cancelled,
      diary: structuredClone(diary),
    });
    const { variables: v } = runner.readView();
    previousSave = elapsed = Number(v.elapsed) || 0;
    minute = Number(v.minute) || day.course.start;
    notice = v.notice === true;
    if (saved && ['1', '2'].includes(saved.packageVersion) && !next && !restart) {
      if (['walk', 'lesson'].includes(saved.nodeId)) minute = rules.morning + elapsed * (rules.deadline - rules.morning) / rules.limit;
      /** @type {Record<string, number>} */
      const legacy = { noon: rules.times.lunch, lunch: rules.times.lunch, notice: rules.times.meeting, evening: rules.times.evening, library: rules.times.evening };
      minute = Math.max(minute, legacy[saved.nodeId] ?? 0);
    }
    const owner = runner;
    phone = schoolPhone({
      day, diary, story, en, t, copy: message, checkpoint, depart, point,
      state: () => ({
        valid: runner === owner && canStep(),
        owner: job?.id,
        task: job?.task,
        minute,
        elapsed,
        choices: view.choices,
        variables: view.variables,
        aboard: Boolean(bus),
      }),
    });
    if (Array.isArray(v.position) && v.position.length === 3 && v.position.every(Number.isFinite) && Number.isFinite(v.heading) &&
      safeToRide(v.position[0], v.position[2])) locateRider([...v.position], v.heading);
    else locateRider(point('dorm'), toward('dorm', 'nh'));
    resetView();
    refreshEntry();
    present();
    if (v.aboard && Number.isFinite(v.aboard.time)) board(v.aboard.start, v.aboard.end, v.aboard.time);
  }

  /** @param {string} id @param {number} at @param {string | null} [option] @param {boolean} [keepEvent] */
  function depart(id, at, option = null, keepEvent = false) {
    if (!canStep() || isPaused() || isDialogOpen()) return;
    const owner = job.id;
    if (bus) alight(true, true);
    if (!canStep() || job.id !== owner) return;
    if (id === 'goLesson' && !morning()) return;
    if (!keepEvent && diary.active) {
      diary.skipped[diary.active] = day.day;
      phone.conclude(diary.active, 'cancelled');
      diary.active = '';
    }
    if (job.task === 'food') {
      phone.conclude('lunch', 'cancelled');
      settle('cancelled', 'free');
      if (!canStep() || job.task !== 'roam') return;
    }
    minute = Math.max(minute, at);
    replyOption = option;
    settle('completed', id);
  }

  /** @param {string} task @param {number} range */
  function updateMessage(task, range) {
    const rider = getRider();
    const moved = Math.max(0, rider.travel - job.travel);
    job.travel = rider.travel;
    if (!['roam', 'mall', 'study', 'browse'].includes(task) || diary.active) return;
    /** @param {string} id */
    const msgDist = id => Math.min(gap(id, rider.position), targetGap(id, rider.position));
    if (checkMessages(day, diary, minute, elapsed, range > rules.nearTurn ? moved : 0, msgDist)) {
      phone.update();
      checkpoint();
    }
  }

  function libraryVisit() {
    const owner = job.id;
    const leave = () => { if (canStep() && job.id === owner) depart('free', minute); };
    const start = Math.max(library.opens, Math.ceil(minute));
    const options = diary.studied ? [] : studyOptions(minute);
    const lines = options.map(end => {
      const length = end - start;
      const label = en() ? 'Study ' + length + ' min' : '学 ' + length + ' 分钟';
      return [label, () => {
        if (!canStep() || job.id !== owner || diary.studied || !studyOptions(minute).includes(end)) return;
        minute = end;
        diary.studyMinutes = length;
        settle('completed', 'study');
      }, false, clock(end) + (en() ? ' end' : ' 结束')];
    });
    const text = diary.studied ? (en() ? 'Already studied today.' : '今天已经自习过了。') :
      minute < library.early ? (en() ? 'Seats open at 18:30. Study starts at 19:10.' : '18:30 可入座，19:10 开始自习。') :
      !lines.length ? (en() ? 'Closing time.' : '快闭馆了，明天再来吧。') :
      minute < library.opens ? (en() ? 'Wait for a seat until 19:10, then study?' : '先找个座位，等到 19:10 再学？') :
      (en() ? 'How long? Closing at 22:30.' : '学多久？今晚 22:30 闭馆。');
    showPanel(t('南湖图书馆'), text, [...lines, ['继续骑行', leave]], true);
  }

  /** @param {number} dt */
  function navigate(dt) {
    const { position, heading, speed } = getRider();
    const { task } = job;
    const food = task === 'food';
    const slow = Math.abs(speed) <= rules.stop;
    const event = mission();
    if (event?.mode === 'slow' && Math.abs(speed) > outing.speed) diary.over = true;
    if (event?.via && !diary.via && distance(event.via) < rules.arrive) {
      diary.via = true;
      job.directions = route(task);
      checkpoint();
    }
    const goal = destination(task), range = goal ? distance(goal) : Infinity;
    // The automatic route ends with roll call. Riding to class still works until dismissal.
    const lateArrival = task === 'roam' && !event && !goal && phase() === 'late' && distance(day.course.node) <= rules.arrive;
    updateMessage(task, range);
    if (task === 'lesson' && !morning()) return settle('completed', 'free');
    if (task === 'roam' && !event && job.goal !== goal) { job.goal = goal; job.directions = route(task); job.hold = 0; }
    const atMall = !food && !event && (task === 'mall' || !job.visitedMall && minute < rules.lightsOut) && atArcade();
    const waiting = event?.mode === 'shuttle' && !diary.boarded || event?.via && !diary.via;
    const reached = !waiting && slow && (range <= rules.arrive || lateArrival);
    const limit = event ? sprintLimit(event, gap(event.target, point(event.origin))) : 0;
    const seconds = (limit || 0) - elapsed + diary.started;
    const atRoadCanteen = event?.target === 'canteen' && slow && Math.min(distance('canteen'), gap('canteen', position)) <= rules.arrive;
    job.hold = atMall || reached || atRoadCanteen ? job.hold + dt : 0;
    if (atMall && job.hold >= rules.hold) {
      return settle('completed', 'mall');
    }
    if (event && ((limit && seconds < 0 && slow) || (reached || atRoadCanteen) && job.hold >= (event.mode === 'stay' ? outing.wait : rules.hold))) {
      const ok = !diary.over && (!limit || seconds >= 0);
      if (recordEvent(diary, event, day.day, ok)) return settle('completed', 'outing');
    }
    if (!food && !event && task !== 'walk' && reached && job.hold >= rules.hold) {
      if (lateArrival || ((task === 'roam' || task === 'lesson') && goal === day.course.node && morning())) {
        return settle(phase() === 'late' ? 'failed' : 'completed', 'lesson');
      }
      if (task === 'meet' && meetingPlace(day, minute) === 'east') {
        settle('completed', 'free');
        return showPanel(en() ? 'Venue change' : '地点变更', en() ? 'Meet at East Teaching 4.' : '周会改到东院教四楼。', [['知道了', focusStage]], true);
      }
      if ((task === 'meet' || task === 'move') && minute < rules.times.meeting) {
        if (status) status.hint = en() ? 'Meeting at 14:35' : '14:35 开会';
        return;
      }
      if (task === 'browse' && canStudy(minute, diary.studied)) return settle('completed', 'goStudy');
      if (task === 'study' || task === 'browse') return libraryVisit();
      if (task === 'home' && minute < rules.lightsOut) {
        const owner = job.id;
        return showPanel(t('智园宿舍'), en() ? 'Rest until 23:00?' : '要休息到 23:00 吗？', [
          [en() ? 'Rest until 23:00' : '休息到 23:00', () => { if (job?.id === owner) depart('sleep', rules.lightsOut); }],
          ['继续骑行', () => { if (job?.id === owner) depart('free', minute); }],
        ], true);
      }
      if (task === 'mall' && !atMall) return settle('completed', 'free');
      return settle('completed', task);
    }
    job.station = nearbyStop(position);
    setSkipHidden(true);
    const nav = job.directions?.update?.(position, speed);
    job.line = nav?.line;
    const remain = rollSeconds(minute);
    const lesson = (task === 'roam' || task === 'lesson') && !event && goal === day.course.node && morning();
    const late = lesson && phase() === 'late';
    const time = lesson && !late ? clock(Math.max(0, remain)) : clock(minute);
    const name = lesson ? day.course.name : food ? '送午饭到鉴湖站' : event ? (en() ? event.en : event.title) : rules.names[/** @type {keyof typeof rules.names} */ (task)];
    const label = lesson ? (late ? '' : '08:00　') + (en() ? day.course.en : day.course.subject) + '　' : '';
    const title = label + t(name) + (goal ? '　' + Math.ceil(range) + (en() ? ' m　' : ' 米　') : '　') +
      (late ? (en() ? 'Late, ends 09:00　' : '已迟到，09:00 下课　') : lesson ? (en() ? 'Roll call 08:05　' : '08:05 点名　') : '') + time;
    const cue = nav?.cue;
    let hint = nav ? t('前行') + '　' + t(nav.street) : '';
    if (event) hint = (diary.over ? (en() ? 'Missed　' : '未达标　') : '') + ruleText(event, en()) + (limit ? ' ' + clock(Math.max(0, seconds)) : '');
    if (lesson && elapsed >= rules.reminderAt && remain > rules.noticeCooldown && !notice) {
      notice = true;
      job.until = elapsed + rules.noticeCooldown;
      checkpoint();
    }
    if (lesson && !late && elapsed < job.until) hint = day.moved ? (en() ? 'Room change: ' : '临时换地点，去') + t(day.course.name) : day.notice;
    if (event?.mode === 'stay' && reached) hint = ruleText(event, en()) + '　' + Math.ceil(outing.wait - job.hold);
    else if (job.station) hint = t(rules.stops[/** @type {keyof typeof rules.stops} */ (job.station)]) + (en() ? '　Board here' : '　可上车');
    else if (range < rules.nearTurn || atMall) hint = slow ? '停稳稍等' : '按 S 或刹车键停稳';
    else if (task === 'home' && minute >= rules.lightsOut) hint = '宿舍已断电';
    if (cue && range > rules.nearTurn && !atMall) {
      hint = turnPrompt(cue, en()) + (event ? '　' + hint : '');
    }
    /** @type {Record<string, string>} */
    const goalPlaces = { main: 'hall', horse: 'pegasus', teach4: 'east', mall: 'mall', dorm: 'dorm', library: 'library', jh: 'jianhu' };
    const place = lesson ? day.course.place : goalPlaces[goal];
    status = goal && view.node.status ? { id: job.id + ':' + goal, title, hint: t(hint), angle: nav ? nav.heading - heading : undefined, place } : undefined;
  }

  /** @param {number} dt */
  function tick(dt) {
    if (!runner && !bus && getMapId() !== 'whut' && previousCampus === null) { return; }
    const state = [getMapId(), isOnline(), getPhase(), Boolean(getGameplayActive()), isAvailable(), getProfileId(), getLanguage()].join();
    if (previousCampus !== state) {
      previousCampus = getMapId() === 'whut' || runner || bus ? state : null;
      refreshEntry();
    }
    if (!runner && !bus) {
      if (arcadeId && !enabled()) cancelAttempt(arcadeId, 'unavailable');
      return;
    }
    if (!enabled()) return bus?.attemptId ? cancelAttempt(bus.attemptId, 'unavailable') : exit();
    if (isPaused() || !dt || isDialogOpen() || performanceScene) return;
    if (!job && !bus) return;
    setPauseHidden(false);
    if (runner) advance(bus ? Math.min(dt, bus.duration - bus.time) : dt);
    if (bus) {
      bus.time += dt;
      if (bus.time >= bus.duration) return alight(false);
      const { p, heading, remaining } = bus.sample(bus.time);
      locateRider([p[0], ROAD_Y + getRideElevation(p[0], p[2]), p[2]], heading);
      const title = (en() ? 'Shuttle → ' : '校车　→　') + t(rules.stops[/** @type {keyof typeof rules.stops} */ (bus.end)]);
      const speed = (bus.sample(Math.max(0, bus.time - 0.1)).remaining - remaining) * 36;
      status = { id: bus.attemptId ?? job.id + ':bus', title, hint: Math.round(speed) + ' km/h　' + Math.ceil(remaining) + (en() ? ' m　ETA ' : ' 米　') + clock(Math.ceil(bus.duration - bus.time)) + (en() ? '' : ' 后到站') };
      setSkipHidden(false);
    } else navigate(dt);
    if (runner && elapsed - previousSave >= rules.saveEvery) checkpoint();
  }

  function storyVenueContext() {
    if (!runner || !job) return null;
    return {
      active: true,
      minute,
      ledger: { purchases: diary.purchases ?? [] },
      canEnterVenue: () => canStep() && !bus && !isDialogOpen() && !performanceScene && job.task !== 'food' && !mission(),
      /** @param {any} venue @param {any} item */
      recordPurchase(venue, item) {
        if (!canStep()) return;
        diary.purchases = [...(diary.purchases ?? []), {
          venueId: venue.id, venueName: venue.name, enVenueName: venue.enName,
          itemId: item.id, itemName: item.name, enItemName: item.enName, price: item.price, minute,
        }];
        if (item.timeCost > 0 && minute < rules.lightsOut) {
          minute = Math.min(rules.lightsOut, minute + item.timeCost);
          refreshMail();
          onMinuteChange(minute);
        }
        checkpoint();
      },
      /** @param {any} venue */
      extraActions(venue) {
        if (venue.id === 'nanhu-library' && canStep() && job.task !== 'food') {
          return [{ label: en() ? 'Evening study / seat check' : '晚自习选时 / 入座', run: () => libraryVisit() }];
        }
        if (venue.id === 'zhiyuan-dorm' && canStep() && job.task !== 'food') {
          const owner = job.id;
          if (minute < rules.lightsOut) return [{ label: en() ? 'Rest until 23:00' : '休息到 23:00', run: () => { if (job?.id === owner) depart('sleep', rules.lightsOut); } }];
          return [{ label: en() ? 'View today’s recap' : '查看今日小结', run: () => { if (job?.id === owner) depart('sleep', minute); } }];
        }
        return [];
      },
      openArcade() { if (canStep() && !mission() && job.task !== 'food') depart('mall', minute); },
    };
  }

  const venueAdapter = {
    mapId: 'whut',
    isStoryActive: () => Boolean(runner),
    dockedInStoryTrip: () => Boolean(runner),
    getStoryContext: storyVenueContext,
    getSpecialPrompt() {
      if (bus || isPaused() || isDialogOpen() || performanceScene) return null;
      if (runner) {
        if (!canStep()) return null;
        const food = job.task === 'food', event = mission();
        if (!food && !event && atArcade()) {
          return {
            label: en() ? 'Play Dila DX [E]' : '打滴蜡DX [E]',
            run: () => { if (!bus && !isPaused() && !isDialogOpen() && !performanceScene && canStep() && !mission() && job.task !== 'food') depart('mall', minute); },
          };
        }
        const station = nearbyStop(getRider().position);
        if (station) {
          return { label: t('上车'), run: () => openShuttlePicker(station) };
        }
        return null;
      }
      if (!freeRide()) return null;
      if (atArcade()) {
        return {
          label: en() ? 'Play Dila DX [E]' : '打滴蜡DX [E]',
          run: () => { if (!bus && !isPaused() && !isDialogOpen() && !performanceScene && freeRide()) requestAttempt('campus-arcade', {}); },
        };
      }
      const station = nearbyStop(getRider().position);
      if (station) {
        return { label: t(rules.stops[/** @type {keyof typeof rules.stops} */ (station)]) + '　' + t('上车'), run: () => openShuttlePicker(station) };
      }
      return null;
    },
  };

  function togglePause() {
    if (!runner || !job) {
      pauseTrial();
      return t(isPaused() ? '继续' : '暂停');
    }
    pauseTrial();
    return t(isPaused() ? '继续' : '暂停');
  }

  function closeFromDialog() {
    if (runner && view?.node.id !== 'summary') exit();
  }

  function cancelDialog() {
    if (!runner || job) {
      closeDialog();
      focusStage();
    }
  }

  function cancelForTravel() {
    if (runner) exit();
    else if (bus?.attemptId) cancelAttempt(bus.attemptId, 'travel');
  }

  return {
    open,
    exit,
    tick,
    checkpoint,
    alight,
    togglePause,
    closeFromDialog,
    cancelDialog,
    cancelForTravel,
    handleRideAttempt,
    handleArcadeAttempt,
    handleShuttleAttempt,
    venueAdapter,
    storyVenueContext,
    work: {
      id: runId,
      title: () => t('武理的一天'),
      active: () => Boolean(runner),
      available: () => getMapId() === 'whut' && !isOnline() && isAvailable() && getPhase() === 'free' && (!getGameplayActive() || canStep()),
      /** @param {string} profile */
      activate(profile) { if (runner && profile === profileId) { closeSettings(); return; } open(false, profile); },
    },
    get storyActive() { return Boolean(runner); },
    get controls() { return tripVisible; },
    get status() { return status; },
    get phone() { return runner && job ? phone : null; },
    get weather() { return runner ? (minute >= rules.nightStart ? 'night' : day.rain ? 'rain' : minute >= outing.sunset ? 'sunset' : 'day') : undefined; },
    get rainAfterDark() { return Boolean(runner && day.rain && minute >= rules.nightStart); },
    get ambience() {
      return runner && !isDialogOpen() && !performanceScene
        ? { rain: day.rain, bell: Boolean(job?.station) && !bus && minute < rules.nightStart }
        : null;
    },
    get dormBlackout() { return Boolean(runner) && minute >= rules.lightsOut; },
    get riding() { return Boolean(bus); },
    get dialogue() { return isDialogOpen() || Boolean(performanceScene); },
    get line() { return bus ? null : job?.line; },
    get target() { return job && !bus && job.task !== 'food' && destination(job.task) ? targetPoint(destination(job.task)) : null; },
    get minute() { return runner ? minute : null; },
  };
}
