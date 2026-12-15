import { getPreferences } from '../core/state.js';
import { supportsRouteSource } from '../data/maps.js';
import { knownWeather, rideWeather } from '../data/weather.js';
import { bikePartOptions, vehicleChoices } from '../ride/vehicles.js';
import { workshopBudget } from '../ride/budget.js';
import { drawTrace } from './course-trace.js';
import { bindGroupKeys } from './control-groups.js';
import { bindText, courseTitle, getLanguage, setText, translate } from './language.js';

const $ = id => document.getElementById(id);
const lang = (zh, en) => getLanguage() === 'en' ? en : zh;
const navLabels = [
  ['run', '发车', 'Start'],
  ['garage', '车库', 'Garage'],
  ['explore', '地图与旅行', 'Maps & travel'],
  ['challenges', '挑战与联机', 'Challenges & online'],
  ['story', '剧情', 'Story'],
];
const drawerItems = [
  ['rcMap', '看地标、赛线和海拔', 'Landmarks, courses and elevation'],
  ['travel', '前往站点，切换地图', 'Travel between maps'],
  ['rcCourier', '接单、投递或结束任务', 'Start or end a delivery'],
  ['rcMedals', '查看赛道成绩和解锁项', 'Results and unlocks'],
  ['seedButton', '每周赛、随机赛道和路线码', 'Weekly events, seeds and route codes'],
  ['routeCodeButton', '导入或分享赛线', 'Import or share route codes'],
  ['friendButton', '导入影子，与好友成绩对跑', 'Race against a friend’s ghost'],
  ['onlineButton', '建房、加入房间和联机捉人', 'Host or join a room'],
];

export function installMenus(race, getActiveCampus) {
  const nav = document.querySelector('.rcNav');
  const drawer = document.querySelector('.rcDrawer');
  const buttons = Object.fromEntries(navLabels.map(([key]) => [key, $('rcNav-' + key)]));
  const picker = $('coursePicker'), stage = $('stage'), setup = $('rcCurrentBuild');
  let pane = 'run', plottedEvent;

  for (const [key, zh, en] of navLabels) {
    bindText(buttons[key].querySelector('span'), () => lang(zh, en));
    buttons[key].onclick = () => {
      if (key === 'garage') {
        choose('run');
        $('bikeButton').click();
      } else choose(pane === key ? 'run' : key);
    };
  }
  for (const [id, zh, en] of drawerItems) bindText($(id).nextElementSibling, () => lang(zh, en));
  bindText(document.querySelector('.rcModeTitle'), () => lang('赛制', 'Mode'));
  bindText($('rcMap'), () => lang('俯视地图', 'Course map'));
  bindText($('rcRoute'), () => lang('路线工坊', 'Route workshop'));
  bindText($('rcMedals'), () => lang('勋章', 'Medals'));
  setup.onclick = () => $('bikeButton').click();
  $('rcMap').onclick = () => $($('mapScreen').hidden ? 'miniButton' : 'mapReturn').click();
  $('rcRoute').onclick = () => {
    if ($('mapScreen').hidden) $('miniButton').click();
    const build = $('mapRouteBuild');
    if (!build.hidden && build.getAttribute('aria-pressed') !== 'true') build.click();
  };
  $('rcCourier').onclick = () => $('courierButton').click();
  $('rcStoryTravel').onclick = () => {
    // Away from a station, the first travel action only brings the rider to it.
    $('travel').click();
    if (!$('travelDialog').open) $('travel').click();
    if ($('travelDialog').open) $('travelChoices').querySelector('[data-destination="whut"]')?.focus();
  };
  $('rcMedals').onclick = () => $('medalButton').click();

  function choose(key) {
    pane = key;
    drawer.hidden = pane === 'run';
    for (const id of ['explore', 'challenges', 'story']) {
      const active = pane === id;
      $(buttons[id].getAttribute('aria-controls')).hidden = !active;
      buttons[id].setAttribute('aria-expanded', String(active));
    }
    buttons.run.setAttribute('aria-pressed', String(pane === 'run'));
    if (!drawer.hidden) refresh();
  }
  function refresh() {
    nav.setAttribute('aria-label', lang('主菜单', 'Main menu'));
    for (const b of [buttons.garage, setup]) b.disabled = $('bikeButton').disabled;
    $('rcStoryTravel').hidden = getActiveCampus() === 'whut';
    $('rcStoryTravel').disabled = $('travel').disabled;
    const workshop = $('rcRoute'), supported = supportsRouteSource(getActiveCampus(), 'network');
    workshop.disabled = !supported || stage.dataset.phase !== 'free';
    setText(workshop.nextElementSibling, supported ? lang('在地图上点选道路', 'Build a route from roads') :
      lang('本地图提供固定赛线。到「挑战与联机」可导入或分享路线代码。',
        'This map offers fixed courses. Import or share route codes under Challenges & online.'));
    $('rcMedals').disabled = $('medalButton').disabled;
    const courier = $('courierButton');
    $('rcCourier').disabled = courier.disabled || courier.hidden;
    setText($('rcCourier'), courier.getAttribute('aria-pressed') === 'true'
      ? lang('结束闪送', 'End delivery') : lang('校园闪送', 'Courier'));

    const vehicle = race.rider.vehicle;
    const { total, limit } = workshopBudget(race);
    setText(setup.querySelector('b'), translate(vehicleChoices[vehicle].name) +
      (vehicle === 'bike' ? ' · ' + translate(bikePartOptions.tyres[race.bike.tyres].name) : ''));
    setText(setup.querySelector('small'), limit === null
      ? lang('已用 ', 'Spent ') + '¥' + total
      : lang('剩余 ', 'Left ') + '¥' + (limit - total));
    const event = race.event;
    const name = courseTitle(event.baseCourse ?? event);
    const title = $('rcCourseTitle');
    setText(title.firstElementChild, name);
    setText(title.lastElementChild, courseTitle(event).slice(name.length));
    const index = Math.max(0, picker.selectedIndex + 1);
    setText($('rcCourseIndex'), index ? lang('赛道 ', 'Course ') + String(index).padStart(2, '0') :
      lang('自选赛道', 'Custom course'));
    const weather = knownWeather(event.environment?.weather ?? getPreferences().weather);
    const gain = event.elevation?.gain;
    setText($('rcConditions'), translate(rideWeather[weather].name) +
      (gain ? lang('　爬升 ', '　Ascent ') + gain.toFixed(1) + ' m' : ''));
    if (plottedEvent !== event) {
      drawTrace($('courseTrace'), event);
      plottedEvent = event;
    }
  }
  bindGroupKeys(nav, 'button');
  bindGroupKeys(drawer, '.rcMenuItem > button', 'both');
  nav.addEventListener('keydown', event => {
    const button = event.target.closest('button[aria-expanded]');
    if (event.key !== 'ArrowDown' || !button) return;
    event.preventDefault();
    if (button.getAttribute('aria-expanded') !== 'true') button.click();
    [...drawer.querySelectorAll('.rcPane button:enabled')].find(item => !item.closest('[hidden]'))?.focus();
  });
  document.addEventListener('keydown', event => {
    if (pane === 'run' || event.defaultPrevented || event.repeat || document.querySelector('dialog[open]')) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      buttons[pane].focus();
      choose('run');
    }
  });
  document.addEventListener('pointerdown', event => {
    if (pane !== 'run' && !event.target.closest('.rcNav, .rcDrawer')) choose('run');
  });
  drawer.addEventListener('click', event => {
    if (!event.target.closest('button')) return;
    if (document.querySelector('dialog[open]') || !$('mapScreen').hidden ||
        event.target.closest('#rcCourier, #courierLaunchTarget, #schoolStart, #schoolRestart')) choose('run');
    else refresh();
  });

  // Course changes may also come from travel, a seed, or an online round.
  const observer = new MutationObserver(refresh);
  observer.observe(stage, { attributes:true, attributeFilter:['data-phase', 'data-campus'] });
  observer.observe(document.documentElement, { attributes:true, attributeFilter:['lang'] });
  observer.observe(picker, { childList:true });
  observer.observe($('stationList'), { childList:true });
  document.querySelector('.bar').addEventListener('change', refresh);
  $('settingsDialog').addEventListener('close', refresh);
  choose('run');
  refresh();
}
