// @ts-check
import { menuMapNames } from '../data/interface.js';
import { supportsRouteSource } from '../data/maps.js';
import { courseMedalSummary } from '../race/records.js';
import { vehicleChoices } from '../ride/vehicles.js';
import { workshopBudget } from '../ride/budget.js';
import { drawTrace } from './course-trace.js';
import { bindGroupKeys } from './control-groups.js';
import { courseTitle, getLanguage, setLabel, setText, translate } from './language.js';

const el = (/** @type {string} */ id) => {
    const node = document.getElementById(id);
    if (!node) throw new Error('Missing menu element #' + id);
    return node;
  };
const button = (/** @type {string} */ id) => /** @type {HTMLButtonElement} */ (el(id));
const lang = (/** @type {string} */ zh, /** @type {string} */ en) => getLanguage() === 'en' ? en : zh;

/**
 * One menu for the stage. Native child dialogs keep their own focus and cancel behavior.
 * @param {import('../race/time-trial.js').TimeTrial} race
 * @param {{campus:()=>string, online:()=>boolean, ready:()=>boolean, resetInput:()=>void,
 * preview:()=>void, discard:()=>void, timeLabel:(ms:number)=>string}} actions
 */
export function installMenus(race, actions) {
  const menu = /** @type {HTMLDialogElement} */ (el('gameMenu'));
  const stage = el('stage'), home = el('menuHome'), close = button('menuClose');
  const panes = [...menu.querySelectorAll('.menu-body > section')];
  const launchers = [...home.querySelectorAll('button[aria-controls]')].filter(
    node => panes.includes(el(node.getAttribute('aria-controls') ?? '')));
  let pane = home, origin = button('raceCenter'), mapOrigin = '', wasOnline = false;
  const busy = () => ['race', 'count'].includes(stage.dataset.phase ?? '');

  function refresh() {
    if (!menu.open) return;
    const online = actions.online(), active = busy(), campus = actions.campus();
    const locked = online || active;
    menu.dataset.session = locked ? 'active' : 'free';
    const hasRoutes = supportsRouteSource(campus, 'network');
    const vehicle = translate(vehicleChoices[/** @type {keyof typeof vehicleChoices} */ (race.rider.vehicle)].name);
    const { total, limit } = workshopBudget(race);
    const budget = limit === null ? lang('已用 ', 'Spent ') + '¥' + total :
      lang('剩余 ', 'Left ') + '¥' + (limit - total);
    el('roomWarning').hidden = !online;
    button('raceCenter').disabled = locked;
    button('bikeButton').disabled = active;
    button('settingsButton').disabled = button('menuGuide').disabled = online;
    button('rcNav-story').disabled = button('workshopMenu').disabled = locked;
    button('deliveryMenu').disabled = Boolean(button('courierButton').hidden) || !el('courierDestination').childElementCount;
    button('rcNav-explore').disabled = locked;
    button('rcCurrentBuild').disabled = button('bikeButton').disabled;
    button('rcStoryTravel').hidden = campus === 'whut';
    button('rcStoryTravel').disabled = button('travel').disabled;
    button('rcRoute').disabled = button('createRoute').disabled = !hasRoutes || stage.dataset.phase !== 'free';
    el('routeAvailability').hidden = hasRoutes;
    setText(el('routeAvailability'), lang('本图有固定赛道，可在赛事中心导入路线码。',
      'Fixed courses available. Import route codes in Race center.'));
    const courier = button('courierButton');
    setLabel(courier, courier.getAttribute('aria-pressed') === 'true' ? '结束闪送' : '开始闪送');
    const exit = button('exitActivity');
    button('menuRestart').hidden = online || exit.hidden;
    button('menuRecover').hidden = online || race.phase !== 'race';
    setText(el('menuRestart'), el('startTrial').textContent);
    setLabel(close.querySelector('span'), active && !online && !race.paused ? '继续比赛' : '返回骑行');
    setLabel(el('menuTitle'), pane === home ? active && !online ? '比赛已暂停' : '主菜单' :
      origin.querySelector('span')?.textContent ?? '');
    setText(el('homeVehicle'), vehicle);
    const shortName = menuMapNames.get(campus);
    setText(el('homePlace'), shortName ? lang(...shortName) : el('campusName').textContent);
    setText(el('homeRoom'), online ? lang('房间内', 'In room') : '');
    setText(el('homeStory'), campus === 'whut' ? el('schoolStart').textContent : translate('武理的一天'));
    setText(el('homeCourse'), courseTitle(race.event));
    setText(el('homeBest'), translate('个人最佳') + '  ' + (race.best == null ? '—' : actions.timeLabel(race.best)));
    setText(el('rcCurrentBuild').querySelector('b'), vehicle);
    setText(el('rcCurrentBuild').querySelector('small'), budget);
    if (pane === home) {
      const stats = courseMedalSummary();
      setText(el('homeMedals'), lang('金牌及以上 ', 'Gold+ ') + stats.goldPlus + ' / ' + stats.total);
      drawTrace(el('homeTrace'), race.event);
    }
    if (pane === el('raceSetup')) actions.preview();
  }

  /** @param {HTMLElement} next @param {HTMLElement} [returnTo] */
  function show(next, returnTo) {
    if (pane === el('raceSetup') && next !== pane) actions.discard();
    pane = next;
    for (const node of panes) if (node instanceof HTMLElement) node.hidden = node !== pane;
    el('menuBack').hidden = pane === home;
    menu.dataset.page = pane.id;
    refresh();
    menu.querySelector('.menu-body')?.scrollTo(0,0);
    const first = /** @type {HTMLElement} */ (pane.querySelector('button:not(:disabled,[hidden]),select:not(:disabled,[hidden])'));
    (returnTo && !returnTo.matches(':disabled') ? returnTo : first ?? close).focus({preventScroll:true});
  }
  function dismiss() {
    if (!menu.open) return;
    if (pane === el('raceSetup')) actions.discard();
    pane = home;
    menu.close();
    actions.resetInput();
    stage.focus({preventScroll:true});
  }
  function back() {
    if (pane === home) dismiss();
    else show(home, origin);
  }
  function open() {
    if (menu.open || !actions.ready() || document.querySelector('dialog[open]') || !el('mapScreen').hidden) return;
    actions.resetInput();
    wasOnline = actions.online();
    menu.showModal();
    show(home, busy() ? close : undefined);
  }
  button('menuButton').onclick = open;
  button('menuBack').onclick = back;
  close.onclick = dismiss;
  menu.addEventListener('cancel', event => { event.preventDefault(); back(); });
  // A keyboard-opened pair of native dialogs may share a browser close request.
  // Handle just the topmost dialog, leaving its own cancellation rules intact.
  stage.addEventListener('keydown', event => {
    if (!menu.open || event.key !== 'Escape' || event.defaultPrevented || !(event.target instanceof Element)) return;
    const child = event.target.closest('dialog');
    if (!child || child === menu) return;
    event.preventDefault();
    if (event.repeat) return;
    if (typeof child.requestClose === 'function') child.requestClose();
    else if (child.dispatchEvent(new Event('cancel', {cancelable:true}))) child.close();
  });
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      event.preventDefault();
      if (!event.repeat) back();
    }
  });
  for (const node of launchers) {
    node.addEventListener('click', () => {
      origin = button(node.id);
      show(el(node.getAttribute('aria-controls') ?? ''));
    });
  }
  for (const group of [home, ...menu.querySelectorAll('.menu-list')]) bindGroupKeys(group, 'button', 'both');
  button('rcCurrentBuild').onclick = () => button('bikeButton').click();
  button('menuGuide').onclick = () => { button('settingsButton').click(); button('settingsGuideBtn').click(); };
  button('manageContent').onclick = () => {
    button('settingsButton').click();
    const tab = document.querySelector('[aria-controls="settingsFiles"]');
    if (tab instanceof HTMLButtonElement) tab.click();
  };
  button('menuRestart').onclick = () => button('startTrial').click();
  button('menuRecover').onclick = () => { dismiss(); button('recover').click(); };
  button('stationShortcut').onclick = () => button('travel').click();
  button('createStory').onclick = () => button('rcStoryWorkshop').click();
  button('rcStoryTravel').onclick = () => {
    button('travel').click();
    if (!el('travelDialog').matches('[open]')) button('travel').click();
    const whut = el('travelChoices').querySelector('[data-destination="whut"]');
    if (whut instanceof HTMLElement) whut.focus();
  };
  for (const id of ['rcMap','rcRoute','createRoute']) button(id).onclick = () => {
    mapOrigin = menu.open ? id : '';
    dismiss();
    button('miniButton').click();
    const build = button('mapRouteBuild');
    if (id !== 'rcMap' && !build.hidden && build.getAttribute('aria-pressed') !== 'true') build.click();
    if (mapOrigin) setLabel(el('mapReturn'), '返回');
  };
  function returnFromMap() {
    if (!mapOrigin) return;
    const from = button(mapOrigin);
    mapOrigin = '';
    open();
    if (menu.open) show(from.closest('section') ?? home, from);
  }
  for (const id of ['exitActivity','courierButton','courierLaunchTarget','courierReview',
    'schoolStart','schoolRestart','storyContinue','settingsExit','routeBuildApply']) {
    el(id).addEventListener('click', () => { mapOrigin = ''; dismiss(); });
  }
  // Launching a story or replay leaves the navigation stack. Browsing its files does not.
  el('settingsDialog').addEventListener('click', event => {
    const target = event.target;
    if (menu.open && target instanceof Element &&
        target.closest('#storyWorkshop, #budgetChallenge') && !el('settingsDialog').matches('[open]')) dismiss();
  });
  document.addEventListener('close', event => {
    if (!menu.open || event.target === menu || document.querySelector('dialog[open]:not(#gameMenu)')) return;
    if (!actions.ready() || !el('mapScreen').hidden || wasOnline !== actions.online()) dismiss();
    else refresh();
  }, true);
  const observe = new MutationObserver(() => {
    if (!menu.open) return;
    if (wasOnline !== actions.online() || (actions.online() && busy())) dismiss();
    else refresh();
  });
  observe.observe(stage, { attributes:true, attributeFilter:['data-phase','data-campus'] });
  observe.observe(document.documentElement, { attributes:true, attributeFilter:['lang'] });
  observe.observe(el('stationList'), { childList:true });
  return { open, dismiss, returnFromMap };
}
