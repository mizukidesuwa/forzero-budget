import { bicycleGravelSpeed, bicyclePartKeys, bikePartOptions, buildBike, buildVehicleTuning, stockBike, vehicleTuningChoices, workshopPartLabels } from '../ride/vehicles.js';
import { surfacePhysics, uphillSpeedScale } from '../data/surfaces.js';
import { workshopBudget } from '../ride/budget.js';
import tuning from '../data/tuning-190.cjs';
import { translate } from '../ui/language.js';
import { setupVehicleView } from './workshop-vehicle-view.js';
import { bindGroupKeys } from './control-groups.js';
const bicycleSlots = bicyclePartKeys.map(key => ({ key, label: workshopPartLabels[key], options: bikePartOptions[key] }));
const roadSpeed = ['铺装极速', 'Road speed', 'roadSpeed'];
const grade = surfacePhysics.uphill.comparisonGrade;
const uphillSpeed = [`${grade * 100}% 坡极速`, `${grade * 100}% climb`, 'uphillSpeed'];
const gravelSpeed = ['碎石极速', 'Gravel speed', 'gravelSpeed'];
const roadGrip = ['铺装抓地', 'Road grip', 'roadGrip'];
const force = ['低速推力', 'Low-speed force', 'force'];
const brakes = [
  ['直线制动', 'Braking', 'brakePower'],
  ['带刹转向损失', 'Turn loss under braking', 'brakeTurnLoss'],
];
const bikeMetrics = {
  tyres: [roadSpeed, gravelSpeed, roadGrip], gears: [roadSpeed, uphillSpeed, force], brakes, frame: [roadSpeed, uphillSpeed, force],
  sprint: [['冲刺极速', 'Sprint speed', 'sprintSpeed'], ['冲刺耗能', 'Sprint drain', 'sprintDrain']],
};
const gravelGrip = ['碎石抓地', 'Gravel grip', 'gravelGrip'];
const steering = ['转向响应', 'Steering response', 'steerScale'];
const wheelMetrics = [gravelSpeed, gravelGrip, ['草地极速', 'Grass speed', 'grassSpeed'], ['铺装滚阻', 'Rolling resistance', 'rolling']];
const poweredMetrics = {
  tyres: wheelMetrics, wheels: wheelMetrics, brakes,
  motor: [roadSpeed, uphillSpeed, force, ['高速推力', 'High-speed force', 'highForce']],
  gears: [roadSpeed, uphillSpeed, force, ['高速推力', 'High-speed force', 'highForce']],
  geometry: [steering, ['高速抓地修正', 'High-speed grip factor', 'highRoadGripScale'], brakes[1]],
  suspension: [gravelGrip, steering, brakes[0]], caster: [steering, roadGrip],
  traction: [['中段增压推力', 'Mid-range boost', 'midForce'], ['增压消耗', 'Boost drain', 'drain'], ['回充速度', 'Recharge rate', 'recovery']],
  thermal: [['超频耗电', 'Overclock drain', 'drain'], ['过热冷却时间', 'Overheat cooldown', 'overheatTime'],
    ['回充速度', 'Regen rate', 'regenRecovery'], ['超频推力与限速', 'Overclock force and limit', 'forceAndLimit']],
  motorSplit: [['低速爆发推力', 'Low-speed boost', 'lowSpeedForce'], ['回充速度', 'Recharge rate', 'recovery']],
};
function comparisonValue(build, stock, key) {
  const value = key === 'uphillSpeed' ? build.roadSpeed * uphillSpeedScale(grade, build.uphillLossScale)
    : key === 'gravelSpeed' ? build.gravelSpeed ?? bicycleGravelSpeed(build)
    : build[key] ?? build.skillTuning?.[key] ?? 1;
  if (key.endsWith('Speed')) return (value * 3.6).toFixed(1) + ' km/h';
  if (key === 'brakeTurnLoss') return Number((value * 100).toFixed(1)) + '%';
  return Number((100 * value / (stock[key] ?? 1)).toFixed(1)) + '%';
}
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
  const speeds = $('bikeTopSpeed').closest('dl'), poweredSpeeds = $('vehTopSpeed').closest('dl');
  const speedTitle = node('div', 'rcSpeedCaption');
  editor.querySelector('.rcWorkLeft').append(speedTitle, speeds, poweredSpeeds);
  const more = node('details', 'rcMore');
  more.id = 'rcMore';
  const summary = node('summary', '');
  more.append(summary);
  $('workshopLoadouts').before(more);
  more.append($('workshopLoadouts'));
  const performance = node('details', 'rcMore');
  performance.id = 'rcPerformance';
  const performanceTitle = node('summary', '');
  const readings = $('bikeGrip').closest('dl');
  performance.append(performanceTitle, readings, $('bikeAbility'), $('vehAbility'));
  const currentCaption = node('h3', 'rcDataCaption'),
    baselineCaption = node('h3', 'rcDataCaption');
  performance.querySelector('dl').before(currentCaption);
  performance.querySelector('.workshop-ability').before(baselineCaption);
  const raw = $('bikeTyres').closest('details'), poweredRaw = $('vehSlots').closest('details');
  poweredRaw.open = false;
  poweredRaw.classList.add('rcMore');
  raw.id = 'rcAdjustments';
  raw.open = false;
  raw.classList.add('rcMore');
  const appearance = $('bikePaint').closest('details');
  appearance.classList.add('rcMore');
  appearance.id = 'rcAppearance';
  $('riderSkinGroup').classList.add('rcMore');
  const sections = node('div', 'rcGarageSections');
  editor.after(sections);
  sections.append(performance, base, $('motorTuning'), more, $('riderSkinGroup'));
  bar.after($('vehicleNote'));
  const closeTop = node('button', 'action rcCloseGarage');
  closeTop.type = 'button';
  closeTop.textContent = '×';
  closeTop.hidden = true;
  dialog.querySelector('.settings-head').append(closeTop);
  closeTop.onclick = () => $('settingsContinue').click();
  let shownVehicle, shownOptions, slot, candidate;
  const stage = setupVehicleView($('rcDiagram'), chooseSlot);
  bindGroupKeys($('rcSlots'), 'button');
  bindGroupKeys($('rcChoices'), 'button', 'vertical');
  bindGroupKeys($('rcDiagram'), 'button', 'both');
  const preview = $('riderSkinPreview');
  new MutationObserver(() => {
    if (!preview.hidden && dialog.open && !root.hidden)
      preview.scrollIntoView({ block:'nearest' });
  }).observe(preview, { attributes:true, attributeFilter:['hidden'] });
  for (const group of sections.querySelectorAll('.rcMore')) {
    group.addEventListener('toggle', () => {
      if (group.open && dialog.open && !root.hidden)
        group.scrollIntoView({ block:'nearest' });
    });
  }
  function chooseSlot(next) {
    slot = next;
    candidate = null;
    render();
    if (matchMedia('(max-width: 600px)').matches) editor.querySelector('.rcWorkRight').scrollIntoView({ block: 'start' });
  }
  const controlFor = (vehicle, key) => $(vehicle === 'bike' ? 'bike' + key[0].toUpperCase() + key.slice(1) : 'vehSlot-' + key);
  const yen = (n) => '¥' + n;
  function render() {
    if (root.hidden || !dialog.open) return;
    const vehicle = race.rider.vehicle, isBike = vehicle === 'bike';
    const slots = isBike ? bicycleSlots : vehicleTuningChoices[vehicle];
    if (shownVehicle !== vehicle) {
      slot = slots[0].key;
      candidate = null;
      shownVehicle = vehicle;
      $('rcSlots').replaceChildren(...slots.map(({ key }) => {
        const button = node('button', 'rcSlot');
        button.type = 'button';
        button.dataset.slot = key;
        button.onclick = () => chooseSlot(key);
        return button;
      }));
    }
    dialog.dataset.rcGarage = vehicle;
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
    (isBike ? raw : poweredRaw).querySelector('summary').textContent = tr('五槽调校与配件说明', 'Five tuning slots and part notes');
    speeds.hidden = readings.hidden = currentCaption.hidden = $('bikeAbility').hidden = !isBike;
    poweredSpeeds.hidden = $('vehAbility').hidden = isBike;
    const installed = isBike ? race.bike : race.rider.tuning;
    const parts = isBike ? installed : installed.parts;
    const stock = isBike ? stockBike : buildVehicleTuning(vehicle);
    const { options } = slots.find(({ key }) => key === slot);
    const active = parts[slot];
    if (!Object.hasOwn(options, candidate)) candidate = active;
    const chosen = Object.fromEntries(slots.map(({ key }) => [key, key === slot ? candidate : parts[key]]));
    const assembled = isBike ? buildBike(...bicyclePartKeys.map(key => chosen[key])) : buildVehicleTuning(vehicle, chosen);
    const prices = tuning.prices[vehicle][slot];
    const { total, limit } = workshopBudget(race);
    const totalAfter = total - prices[active] + prices[candidate];
    const labels = Object.fromEntries(slots.map(({ key, label }) => [key, translate(label)]));
    $('rcBikeHeading').textContent = tr('整车配装', 'Vehicle setup');
    $('rcBikeHint').textContent = tr('点车上部件或下方部件名', 'Select a part on the vehicle or below');
    $('rcSlotName').textContent = labels[slot];
    $('rcCurrent').textContent = tr('已装 · ', 'Fitted · ') + translate(options[active].name);
    for (const [i, { key, options: choices }] of slots.entries()) {
      const b = $('rcSlots').children[i];
      b.replaceChildren(node('span', '', labels[key]), node('small', '', translate(choices[parts[key]].name)));
      b.setAttribute('aria-pressed', String(key === slot));
    }
    const choices = $('rcChoices');
    if (shownOptions !== options) {
      shownOptions = options;
      choices.replaceChildren(...Object.keys(options).map(key => {
        const button = node('button', 'rcChoice');
        button.type = 'button';
        button.dataset.choice = key;
        button.onclick = () => {
          candidate = key;
          render();
        };
        return button;
      }));
    }
    for (const b of choices.children) {
      const key = b.dataset.choice;
      b.setAttribute('aria-pressed', String(key === candidate));
      b.replaceChildren(node('i', 'rcRadio'), node('strong', '', translate(options[key].name)));
      if (key === active) b.append(node('small', '', tr('已装', 'Fitted')));
      if (tuning.illegalParts.has(key)) b.append(node('small', 'warn', tr('违禁', 'Unranked')));
      if (key !== active && limit !== null && total - prices[active] + prices[key] > limit)
        b.append(node('small', 'warn', tr('超预算', 'Over')));
      b.append(node('b', 'price', yen(prices[key])));
    }
    const compare = document.createDocumentFragment();
    const head = node('div', 'rcCompareRow rcCompareHead');
    head.append(
      node('span', '', tr('配件对比', 'Compare parts')),
      node('b', '', tr('当前', 'Current')),
      node('b', '', tr('换装后', 'After')),
      node('b', '', tr('变化', 'Change'))
    );
    compare.append(head);
    for (const [zh, en, prop] of (isBike ? bikeMetrics : poweredMetrics)[slot]) {
      const before = comparisonValue(installed, stock, prop), after = comparisonValue(assembled, stock, prop);
      const row = node('div', 'rcCompareRow');
      // Subtract displayed readings. Percentages are compared in percentage points.
      const delta = Number((parseFloat(after) - parseFloat(before)).toFixed(1));
      const unit = prop.endsWith('Speed') ? '' : tr(' 点', ' pp');
      row.append(
        node('span', '', tr(zh, en)),
        node('b', '', before),
        node('b', after !== before ? 'changed' : '', after),
        node('b', delta ? 'rcDelta' : '', delta ? (delta > 0 ? '+' : '') + delta + unit : '—')
      );
      compare.append(row);
    }
    const budget = node('div', 'rcCompareRow rcBudget');
    const difference = limit === null ? totalAfter - total : total - totalAfter;
    budget.append(
      node('span', '', limit === null ? tr('配装总价', 'Build total') : tr('剩余预算', 'Remaining budget')),
      node('b', '', yen(limit === null ? total : limit - total)),
      node('b', totalAfter === total ? '' : 'changed', yen(limit === null ? totalAfter : limit - totalAfter)),
      node('b', difference ? 'rcDelta' : '', difference ? (difference > 0 ? '+' : '−') + yen(Math.abs(difference)) : '—')
    );
    compare.append(budget);
    compare.append(node('p', 'rcPartNote', translate(options[candidate].note)));
    if (limit !== null && totalAfter > limit)
      compare.append(node('small', 'warn', tr('超出预算 ', 'Over budget by ') + yen(totalAfter - limit)));
    $('rcCompare').replaceChildren(compare);
    const control = controlFor(vehicle, slot);
    $('rcInstall').disabled = control.disabled || candidate === active;
    $('rcInstall').textContent =
      candidate === active ? tr('已安装', 'Installed') : tr('装上', 'Fit ') + translate(options[candidate].name);
    const look = Object.fromEntries(
      [...$('bikeStyles').querySelectorAll('select')].map((s) => [s.name, s.value])
    );
    stage({
      parts: chosen,
      slot,
      look,
      paintId: $('bikePaint').value,
      vehicle, labels,
    });
  }
  $('rcInstall').onclick = () => {
    if (race.rider.vehicle !== shownVehicle) return;
    const select = controlFor(shownVehicle, slot);
    if (!select || select.disabled) return;
    select.value = candidate;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  };
  $('bikeButton').addEventListener('click', () => {
    shownVehicle = null;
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
  return () => {
    candidate = null;
    render();
  };
}
