import { bikePartOptions, buildBike, stockBike } from '../ride/vehicles.js';
import { workshopBudget } from '../ride/budget.js';
import tuning from '../data/tuning-190.cjs';
import { translate } from '../ui/language.js';
import { setupBikeView } from './workshop-bike-view.js';
const defs = {
  tyres: ['轮胎', 'Tyres', 'bikeTyres'],
  gears: ['传动', 'Gearing', 'bikeGears'],
  brakes: ['刹车', 'Brakes', 'bikeBrakes'],
  frame: ['车架', 'Frame', 'bikeFrame'],
  sprint: ['冲刺', 'Sprint', 'bikeSprint'],
};
const order = Object.keys(defs);
const $ = (id) => document.getElementById(id);
const tr = (zh, en) => (document.documentElement.lang === 'en' ? en : zh);
function node(tag, cls, txt) {
  const el = document.createElement(tag);
  el.className = cls;
  if (txt) el.textContent = txt;
  return el;
}
export function installGarage(race, getOnlineRoom) {
  const root = $('bikeSettings'),
    base = $('bikeParts'),
    dialog = $('settingsDialog');
  const bar = node('div', 'rcGarageControls');
  root.insertBefore(bar, root.children[1]);
  bar.append($('vehiclePicker').closest('.setting-line'), root.querySelector('.workshop-budget'));
  const editor = node('section', 'rcEditor');
  editor.id = 'rcEditor';
  bar.after(editor);
  editor.innerHTML =
    '<div class="rcWorkLeft"><div class="rcWorkTitle"><strong id="rcBikeHeading"></strong><small id="rcBikeHint"></small></div><div id="rcDiagram"></div><div id="rcSlots"></div></div><div class="rcWorkRight"><div class="rcWorkTitle"><strong id="rcSlotName"></strong><small id="rcCurrent"></small></div><div id="rcChoices"></div><div id="rcCompare" aria-live="polite"></div><button class="action primary" id="rcInstall" type="button"></button></div>';
  const speeds = $('bikeTopSpeed').closest('dl');
  const speedTitle = node('div', 'rcSpeedCaption');
  editor.querySelector('.rcWorkLeft').append(speedTitle, speeds);
  const more = node('details', 'rcMore');
  more.id = 'rcMore';
  const summary = node('summary', '');
  more.append(summary);
  $('workshopLoadouts').before(more);
  more.append($('workshopLoadouts'));
  const performance = node('details', 'rcMore');
  performance.id = 'rcPerformance';
  const performanceTitle = node('summary', '');
  performance.append(performanceTitle, $('bikeGrip').closest('dl'), $('bikeAbility'));
  const currentCaption = node('h3', 'rcDataCaption'),
    baselineCaption = node('h3', 'rcDataCaption');
  performance.querySelector('dl').before(currentCaption);
  performance.querySelector('.workshop-ability').before(baselineCaption);
  const raw = $('bikeTyres').closest('details');
  raw.id = 'rcAdjustments';
  raw.open = false;
  raw.classList.add('rcMore');
  const appearance = $('bikePaint').closest('details');
  appearance.classList.add('rcMore');
  appearance.id = 'rcAppearance';
  $('riderSkinGroup').classList.add('rcMore');
  base.prepend(performance);
  const sections = node('div', 'rcGarageSections');
  editor.after(sections);
  sections.append(base, $('motorTuning'), more, $('riderSkinGroup'));
  bar.after($('vehicleNote'));
  const closeTop = node('button', 'action rcCloseGarage');
  closeTop.type = 'button';
  closeTop.textContent = '×';
  closeTop.hidden = true;
  dialog.querySelector('.settings-head').append(closeTop);
  closeTop.onclick = () => $('settingsContinue').click();
  let slot = 'tyres',
    candidate = null;
  const stage = setupBikeView($('rcDiagram'), chooseSlot);
  function chooseSlot(next) {
    slot = next;
    candidate = null;
    render();
  }
  const optionButtons = new Map();
  for (const id of order) {
    const b = node('button', 'rcSlot');
    b.type = 'button';
    b.dataset.slot = id;
    b.onclick = () => chooseSlot(id);
    $('rcSlots').append(b);
    optionButtons.set(id, b);
  }
  const name = (id, key) => translate(bikePartOptions[id][key].name);
  const price = (id, key) => tuning.prices.bike[id][key];
  const tag = (id) => tr(defs[id][0], defs[id][1]);
  const yen = (n) => '¥' + n;
  function render() {
    if (root.hidden || !dialog.open) return;
    const isBike = race.rider.vehicle === 'bike';
    editor.hidden = !isBike;
    dialog.dataset.rcGarage = isBike ? 'bike' : 'powered';
    closeTop.hidden = false;
    closeTop.setAttribute('aria-label', tr('关闭车库', 'Close garage'));
    if (race.phase === 'free' && !getOnlineRoom())
      $('settingsContinue').textContent = tr('返回发车区', 'Return to start');
    speedTitle.textContent = tr('已安装配装 · 整车速度', 'Installed build · Top speeds');
    summary.textContent = tr('我的配装槽', 'My loadout slots');
    performanceTitle.textContent = tr(
      '完整性能 · 抓地、推力与制动',
      'Full performance · Grip, power and braking'
    );
    currentCaption.textContent = tr('当前配装读数', 'Installed build readings');
    baselineCaption.textContent = tr('相对原厂能力', 'Compared with the stock build');
    raw.querySelector('summary').textContent = tr('五槽调校与配件说明', 'Five tuning slots and part notes');
    if (!isBike) return;
    const bike = race.bike;
    const active = bike[slot];
    if (!Object.hasOwn(bikePartOptions[slot], candidate)) candidate = active;
    const chosen = Object.fromEntries(order.map((id) => [id, id === slot ? candidate : bike[id]]));
    const assembled = buildBike(...order.map((id) => chosen[id]));
    const { total, limit } = workshopBudget(race);
    const totalAfter = total - price(slot, active) + price(slot, candidate);
    $('rcBikeHeading').textContent = tr('整车配装', 'Bike setup');
    $('rcBikeHint').textContent = tr('点车上部件或下方部件名', 'Select a part on the bike or below');
    $('rcSlotName').textContent = tag(slot);
    $('rcCurrent').textContent = tr('已装 · ', 'Fitted · ') + name(slot, active);
    for (const [id, b] of optionButtons) {
      b.replaceChildren(node('span', '', tag(id)), node('small', '', name(id, bike[id])));
      b.setAttribute('aria-pressed', String(id === slot));
    }
    const focusKey = document.activeElement?.dataset?.choice;
    $('rcChoices').replaceChildren();
    for (const [key] of Object.entries(bikePartOptions[slot])) {
      const b = node('button', 'rcChoice');
      b.type = 'button';
      b.dataset.choice = key;
      b.setAttribute('aria-pressed', String(key === candidate));
      b.append(node('i', 'rcRadio'), node('strong', '', name(slot, key)));
      if (key === active) b.append(node('small', '', tr('已装', 'Fitted')));
      if (tuning.illegalParts.has(key)) b.append(node('small', 'warn', tr('违禁', 'Unranked')));
      b.append(node('b', 'price', yen(price(slot, key))));
      b.onclick = () => {
        candidate = key;
        render();
      };
      $('rcChoices').append(b);
      if (key === focusKey) b.focus({ preventScroll: true });
    }
    const compare = $('rcCompare');
    compare.replaceChildren();
    const metricsBySlot = {
      tyres: [
        ['铺装极速', 'Road speed', 'roadSpeed', 3.6, 'km/h'],
        ['铺装抓地', 'Road grip', 'roadGrip', 100 / stockBike.roadGrip, '%'],
      ],
      gears: [
        ['铺装极速', 'Road speed', 'roadSpeed', 3.6, 'km/h'],
        ['低速推力', 'Low-speed force', 'force', 100, '%'],
      ],
      brakes: [
        ['直线制动', 'Braking', 'brakePower', 100, '%'],
        ['带刹转向损失', 'Turn loss under braking', 'brakeTurnLoss', 100, '%'],
      ],
      frame: [
        ['铺装极速', 'Road speed', 'roadSpeed', 3.6, 'km/h'],
        ['低速推力', 'Low-speed force', 'force', 100, '%'],
      ],
      sprint: [
        ['冲刺极速', 'Sprint speed', 'sprintSpeed', 3.6, 'km/h'],
        ['冲刺耗能', 'Sprint drain', 'sprintDrain', 100, '%'],
      ],
    };
    const head = node('div', 'rcCompareRow rcCompareHead');
    head.append(
      node('span', '', tr('配件对比', 'Compare parts')),
      node('b', '', tr('当前', 'Current')),
      node('b', '', tr('换装后', 'After fitting'))
    );
    compare.append(head);
    for (const [zh, en, prop, factor, unit] of metricsBySlot[slot]) {
      const fmt = (value) => Number((value * factor).toFixed(1)) + (unit === '%' ? '%' : ' ' + unit);
      const row = node('div', 'rcCompareRow');
      row.append(
        node('span', '', tr(zh, en)),
        node('b', '', fmt(bike[prop])),
        node('b', assembled[prop] !== bike[prop] ? 'changed' : '', fmt(assembled[prop]))
      );
      compare.append(row);
    }
    const budget = node('div', 'rcCompareRow');
    budget.append(
      node('span', '', limit === null ? tr('配装总价', 'Build total') : tr('剩余预算', 'Remaining budget')),
      node('b', '', yen(limit === null ? total : limit - total)),
      node('b', totalAfter === total ? '' : 'changed', yen(limit === null ? totalAfter : limit - totalAfter))
    );
    compare.append(budget);
    compare.append(node('p', 'rcPartNote', translate(bikePartOptions[slot][candidate].note)));
    if (limit !== null && totalAfter > limit)
      compare.append(node('small', 'warn', tr('超出预算 ', 'Over budget by ') + yen(totalAfter - limit)));
    const control = $(defs[slot][2]);
    $('rcInstall').disabled = control.disabled || candidate === active;
    $('rcInstall').textContent =
      candidate === active ? tr('已安装', 'Installed') : tr('装上', 'Fit ') + name(slot, candidate);
    const look = Object.fromEntries(
      [...$('bikeStyles').querySelectorAll('select')].map((s) => [s.name, s.value])
    );
    stage({
      parts: chosen,
      slot,
      look,
      paintId: $('bikePaint').value,
      en: document.documentElement.lang === 'en',
    });
  }
  $('rcInstall').onclick = () => {
    const select = $(defs[slot][2]);
    if (select.disabled) return;
    select.value = candidate;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    candidate = null;
    render();
  };
  root.addEventListener('change', () => {
    candidate = null;
    render();
  });
  $('workshopLoadouts').addEventListener('click', () => {
    candidate = null;
    queueMicrotask(render);
  });
  $('bikeButton').addEventListener('click', () => {
    slot = 'tyres';
    candidate = null;
    more.open = false;
    render();
  });
  const resetHeader = () => {
    closeTop.hidden = true;
    delete dialog.dataset.rcGarage;
  };
  new MutationObserver(() => {
    if (dialog.open && !root.hidden) {
      candidate = null;
      render();
    } else resetHeader();
  }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
  new MutationObserver(() => {
    if (!root.hidden) render();
    else resetHeader();
  }).observe(root, { attributes: true, attributeFilter: ['hidden'] });
  return render;
}
