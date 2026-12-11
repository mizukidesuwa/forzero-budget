import { supportsRouteSource } from '../data/maps.js';
import { bikePartOptions, vehicleChoices } from '../ride/vehicles.js';
import { workshopBudget } from '../ride/budget.js';
import { translate } from '../ui/language.js';
const $ = (id) => document.getElementById(id);
const navLabels = [
  ['run', '发车', 'Start'],
  ['garage', '车库', 'Garage'],
  ['explore', '地图与旅行', 'Maps & travel'],
  ['challenges', '挑战与联机', 'Challenges & online'],
];
const lang = (zh, en) => (document.documentElement.lang === 'en' ? en : zh);
export function installMenus(race, getActiveCampus) {
  const head = document.querySelector('.masthead'),
    nav = document.createElement('nav');
  nav.className = 'rcNav';
  head.insertBefore(nav, head.querySelector('.location'));
  const drawer = document.createElement('div');
  drawer.className = 'rcDrawer';
  drawer.hidden = true;
  head.after(drawer);
  const actions = document.querySelector('.bar > .actions');
  const group = (id) => {
    const panel = document.createElement('section');
    panel.id = id;
    panel.hidden = true;
    panel.className = 'rcPane';
    drawer.append(panel);
    return panel;
  };
  const explore = group('rcExplore'),
    challenges = group('rcChallenges');
  const wrappers = [];
  function original(id, panel, zh, en) {
    const b = $(id);
    const wrap = document.createElement('div');
    wrap.className = 'rcMenuItem';
    panel.append(wrap);
    wrap.append(b);
    const label = document.createElement('small');
    wrap.append(label);
    wrappers.push({ b, label, zh, en });
  }
  function proxy(id, panel, zh, en, hint, hintEn, action) {
    const wrap = document.createElement('div');
    wrap.className = 'rcMenuItem';
    const b = document.createElement('button');
    b.id = id;
    b.className = 'action';
    b.type = 'button';
    const label = document.createElement('small');
    wrap.append(b, label);
    panel.append(wrap);
    b.onclick = action;
    wrappers.push({ b, label, zh: hint, en: hintEn, caption: [zh, en] });
    return b;
  }
  function open(id) {
    const b = $(id);
    if (!b.disabled && !b.hidden) b.click();
  }
  proxy(
    'rcMap',
    explore,
    '俯视地图',
    'Course map',
    '看地标、赛线和海拔',
    'Landmarks, courses and elevation',
    () => open($('mapScreen').hidden ? 'miniButton' : 'mapReturn')
  );
  const workshop = proxy(
    'rcRoute',
    explore,
    '路线工坊',
    'Route workshop',
    '在地图上点选道路',
    'Build a route from roads',
    () => {
      if ($('mapScreen').hidden) open('miniButton');
      if (!$('mapRouteBuild').hidden && $('mapRouteBuild').getAttribute('aria-pressed') !== 'true')
        open('mapRouteBuild');
    }
  );
  original('travel', explore, '前往站点，切换地图', 'Travel between maps');
  proxy('rcCourier', explore, '校园闪送', 'Courier', '接单、投递或结束任务', 'Start or end a delivery', () =>
    open('courierButton')
  );
  proxy('rcMedals', explore, '勋章', 'Medals', '查看赛道成绩和解锁项', 'Results and unlocks', () =>
    open('medalButton')
  );
  $('courierLaunch') && explore.append($('courierLaunch'));
  original('seedButton', challenges, '每周赛、随机赛道和路线码', 'Weekly events, seeds and route codes');
  original('routeCodeButton', challenges, '导入或分享赛线', 'Import or share route codes');
  original('friendButton', challenges, '导入影子，与好友成绩对跑', 'Race against a friend’s ghost');
  original('onlineButton', challenges, '建房、加入房间和联机捉人', 'Host or join a room');
  const mode = $('raceMode').parentElement;
  const title = document.createElement('span');
  title.className = 'rcModeTitle';
  mode.prepend(title);
  const setup = document.createElement('button');
  setup.id = 'rcCurrentBuild';
  setup.className = 'rcSummary';
  setup.type = 'button';
  setup.onclick = () => open('bikeButton');
  actions.prepend(setup);
  const introTitle = document.createElement('strong');
  introTitle.id = 'rcCourseTitle';
  $('intro').prepend(introTitle);
  const buttons = {};
  let pane = 'run';
  function choose(id) {
    if (id === 'garage') {
      open('bikeButton');
      return;
    }
    pane = id;
    drawer.hidden = id === 'run';
    explore.hidden = id !== 'explore';
    challenges.hidden = id !== 'challenges';
    for (const [key, b] of Object.entries(buttons)) b.setAttribute('aria-pressed', String(key === id));
    refresh();
  }
  for (const [key] of navLabels) {
    const b = document.createElement('button');
    b.type = 'button';
    b.id = 'rcNav-' + key;
    b.onclick = () => choose(key);
    buttons[key] = b;
    nav.append(b);
  }
  buttons.garage.setAttribute('aria-haspopup', 'dialog');
  buttons.garage.setAttribute('aria-controls', 'settingsDialog');
  buttons.explore.setAttribute('aria-controls', 'rcExplore');
  buttons.challenges.setAttribute('aria-controls', 'rcChallenges');
  function refresh() {
    const zh = document.documentElement.lang !== 'en',
      phase = $('stage').dataset.phase || 'free';
    const workshopSupported = supportsRouteSource(getActiveCampus(), 'network');
    nav.setAttribute('aria-label', lang('主菜单', 'Main menu'));
    for (const [key, z, e] of navLabels) buttons[key].textContent = zh ? z : e;
    buttons.garage.disabled = $('bikeButton').disabled;
    buttons.explore.setAttribute('aria-expanded', String(pane === 'explore'));
    buttons.challenges.setAttribute('aria-expanded', String(pane === 'challenges'));
    $('rcMedals').disabled = $('medalButton').disabled;
    for (const { b, label, zh: z, en: e, caption } of wrappers) {
      if (b === workshop && !workshopSupported) {
        label.textContent = lang(
          '本地图提供固定赛线。到「挑战与联机」可导入或分享路线代码。',
          'This map offers fixed courses. Import or share route codes under Challenges & online.'
        );
      } else {
        label.textContent = zh ? z : e;
      }
      if (caption) b.textContent = caption[zh ? 0 : 1];
    }
    workshop.disabled = !workshopSupported || phase !== 'free';
    $('rcCourier').disabled = $('courierButton').disabled || $('courierButton').hidden;
    if ($('courierButton').getAttribute('aria-pressed') === 'true')
      $('rcCourier').textContent = lang('结束闪送', 'End delivery');
    title.textContent = lang('赛制', 'Mode');
    const vehicle = race.rider.vehicle,
      bike = race.bike;
    const { total, limit } = workshopBudget(race);
    const part =
      vehicle === 'bike'
        ? translate(bikePartOptions.tyres[bike.tyres].name)
        : translate(vehicleChoices[vehicle].name);
    setup.textContent =
      lang('配装 ', 'Setup ') +
      part +
      '　·　' +
      (limit === null
        ? lang('已用 ', 'Spent ') + '¥' + total
        : lang('剩余 ', 'Left ') + '¥' + (limit - total));
    introTitle.textContent = $('coursePicker').selectedOptions[0]?.textContent || race.event.name;
  }
  function leaveMenuWhenOpened(event) {
    if (event.target.closest('button') && (document.querySelector('dialog[open]') || !$('mapScreen').hidden))
      choose('run');
  }
  drawer.addEventListener('click', leaveMenuWhenOpened);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.repeat && !e.defaultPrevented && pane !== 'run' && !document.querySelector('dialog[open]')) {
      e.preventDefault();
      e.stopPropagation();
      choose('run');
    }
  });
  const refreshSoon = () => queueMicrotask(refresh);
  document.addEventListener('change', refreshSoon);
  $('settingsDialog').addEventListener('close', refreshSoon);
  new MutationObserver(refreshSoon).observe($('stage'), {
    attributes: true,
    attributeFilter: ['data-phase', 'data-campus'],
  });
  new MutationObserver(refreshSoon).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['lang'],
  });
  new MutationObserver(refreshSoon).observe($('coursePicker'), { childList: true });
  choose('run');
}
