import { TAU } from '../core/math.js';
import sharedRules from '../data/shared-rules.cjs';
import { riderSkinRules } from '../data/rider-skins.js';
import { analyzeSkinLimbs } from '../ride/skin-animation.js';
import { fittedSkinChains } from '../ride/models.js';
import { createWorkshopPreview } from '../render/workshop-preview.js';
import { vehicleChoices } from '../ride/vehicles.js';
import { bindText, message, setLabel, translate } from './language.js';
import { inspectSkinImport } from './workshop-skin-import.js';

export function installWorkshopSkinPreview({ ui, race, driverProfile, apply, canApply }) {
  const group = document.getElementById('riderSkinGroup');
  const panel = document.getElementById('riderSkinPreview');
  const canvas = document.getElementById('riderSkinCanvas');
  const vehicle = document.getElementById('riderSkinPreviewVehicle');
  const action = document.getElementById('riderSkinPreviewAction');
  const issues = document.getElementById('riderSkinDiagnostics');
  const focus = document.getElementById('riderSkinPreviewFocus');
  const save = document.getElementById('riderSkinApply');
  const input = ui.riderSkinImport;
  const cost = document.createElement('p');
  cost.className = 'bike-note';
  cost.id = 'riderSkinCost';
  panel.append(cost);
  let pending, render, frame, previewDisabled = false, view = 'full', angle = 1.03, started = 0, lastDraw = 0;
  let drag = null;

  function modelSummary() {
    if (!pending) return '';
    const parts = pending.model.parts;
    const chains = fittedSkinChains(analyzeSkinLimbs(pending));
    return message`图元 ${parts.length}/${riderSkinRules.maxModelParts} · 三角面 ${sharedRules.skinTriangleCount(parts)}/${pending.triangleBudget} · 精确绑定 ${chains}/4`;
  }
  bindText(cost, modelSummary);

  function syncFocusLabel() {
    setLabel(focus, view === 'face' ? '全身视角' : '面部特写');
  }

  function reset() {
    if (drag) stopDrag(drag.pointerId);
    pending = null;
    view = 'full';
    syncFocusLabel();
    panel.hidden = true;
    issues.hidden = true;
    issues.replaceChildren();
    cancelAnimationFrame(frame);
    frame = 0;
  }

  function draw(now) {
    frame = 0;
    if (!pending || panel.hidden || !group.open || !ui.settingsDialog.open || document.hidden || previewDisabled) return;
    const moving = action.value !== 'idle';
    if (!moving || now-lastDraw >= 30) {
      try {
        render ??= createWorkshopPreview(canvas);
        render(pending,{ profile:driverProfile,bike:race.bike,vehicle:vehicle.value,
          action:action.value,angle,clock:(now-started)/1000,view });
        lastDraw = now;
      } catch (error) {
        console.warn('Rider motion preview failed',error);
        previewDisabled = true;
        canvas.hidden = true;
        setLabel(ui.riderSkinStatus,'此设备无法绘制动作预览。');
      }
    }
    if (moving && !previewDisabled) frame = requestAnimationFrame(draw);
  }

  function refresh() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  }

  function renderIssues(diagnostics) {
    const items = diagnostics.map(({path,reason,start,end}) => {
      const item = document.createElement('li');
      const content = (path ? path+' · ' : '')+translate(reason);
      if (start === undefined) {
        item.textContent = content;
      } else {
        const jump = document.createElement('button');
        jump.type = 'button';
        const before = input.value.slice(0,start);
        const line = before.split('\n').length, column = start-before.lastIndexOf('\n');
        const location = message`第 ${line} 行，第 ${column} 列`;
        jump.textContent = content + ' ('+location+')';
        jump.addEventListener('click',() => {
          input.focus();
          input.setSelectionRange(start,end ?? start);
        });
        item.append(jump);
      }
      return item;
    });
    issues.replaceChildren(...items);
    issues.hidden = !items.length;
  }

  function previewDraft() {
    reset();
    const inspection = inspectSkinImport(input.value);
    if (inspection.text !== input.value) input.value = inspection.text;
    if (!inspection.spec) {
      renderIssues(inspection.diagnostics);
      setLabel(ui.riderSkinStatus,message`模型校验有 ${inspection.diagnostics.length} 处问题。`);
      return;
    }
    pending = inspection.spec;
    vehicle.replaceChildren(...pending.allowedVehicles.map(id => new Option(translate(vehicleChoices[id].name),id)));
    if (pending.allowedVehicles.includes(race.rider.vehicle)) vehicle.value = race.rider.vehicle;
    action.value = 'idle';
    view = 'full';
    angle = 1.03;
    syncFocusLabel();
    started = performance.now();
    panel.hidden = false;
    setLabel(cost, modelSummary());
    save.disabled = !canApply();
    setLabel(ui.riderSkinStatus,message`已通过校验：${pending.label}。保存后应用。`);
    refresh();
  }

  function stopDrag(pointerId) {
    if (drag?.pointerId !== pointerId) return;
    drag = null;
    if (canvas.hasPointerCapture?.(pointerId)) canvas.releasePointerCapture(pointerId);
  }

  canvas.addEventListener('pointerdown', event => {
    if (drag || event.button !== 0 || !pending || previewDisabled) return;
    drag = { pointerId: event.pointerId, x: event.clientX, turnPerPixel: TAU / Math.max(canvas.clientWidth, 1) };
    try { canvas.setPointerCapture?.(event.pointerId); } catch {}
  });
  canvas.addEventListener('pointermove', event => {
    if (drag?.pointerId !== event.pointerId) return;
    angle = (angle + (event.clientX - drag.x) * drag.turnPerPixel) % TAU;
    drag.x = event.clientX;
    refresh();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, event => stopDrag(event.pointerId));
  }

  ui.riderSkinImportButton.addEventListener('click',previewDraft);
  bindText(focus, () => translate(view === 'face' ? '全身视角' : '面部特写'));
  input.addEventListener('input',reset);
  save.addEventListener('click',() => {
    if (!pending || !canApply()) return;
    try {
      const result = apply(pending);
      save.disabled = true;
      setLabel(ui.riderSkinStatus,message`已导入并应用 ${result.spec.label} · ${result.hash}`);
    } catch (error) { setLabel(ui.riderSkinStatus,error.message); }
  });
  vehicle.addEventListener('change',refresh);
  action.addEventListener('change',() => { started = performance.now(); refresh(); });
  document.getElementById('riderSkinPreviewRotate').addEventListener('click',() => { angle = (angle + TAU/8) % TAU; refresh(); });
  focus.addEventListener('click',() => {
    view = view === 'face' ? 'full' : 'face';
    angle = view === 'face' ? 0.38 : 1.03;
    syncFocusLabel();
    refresh();
  });
  group.addEventListener('toggle',refresh);
  ui.settingsDialog.addEventListener('close',() => { if (!ui.settingsDialog.open) reset(); });
  document.addEventListener('visibilitychange',refresh);
  new ResizeObserver(() => { if (pending) refresh(); }).observe(canvas);
  return { previewDraft, reset };
}
