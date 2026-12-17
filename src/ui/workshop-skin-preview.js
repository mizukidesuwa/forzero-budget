import { editableSkin, skinDocument, unchangedParts, studioEditPrompt } from '../ride/skin-studio.js';
import { getLanguage } from './language.js';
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
  const byId=id=>document.getElementById(id);
  const angleSelect=byId('skinAngle'),freeze=byId('skinFreeze'),lockList=byId('skinLocked');
  const compare=byId('skinCompare');
  let pinned=null, original=false;
  const locked=()=>Array.from(lockList.selectedOptions,o=>o.value);
  function release(){
    pinned=null;original=false;compare.disabled=true;
    byId('skinLocks').hidden=true;
    lockList.replaceChildren();
    save.disabled=!canApply();
    setLabel(cost,modelSummary());
    refresh();
  }

  function modelSummary() {
    if (!pending) return '';
    const spec=original?pinned:pending;
    const parts = spec.model.parts;
    const chains = fittedSkinChains(analyzeSkinLimbs(spec));
    const maxParts=spec.schemaVersion===2?sharedRules.skinV2.limits.maxParts:riderSkinRules.maxModelParts;
    return message`图元 ${parts.length}/${maxParts} 三角面 ${sharedRules.skinTriangleCount(parts)}/${spec.triangleBudget} 精确绑定 ${chains}/4`;
  }
  bindText(cost, modelSummary);

  function syncFocusLabel() {
    setLabel(focus, view === 'face' ? '全身视角' : '面部特写');
  }

  function reset() {
    if (drag) stopDrag(drag.pointerId);
    pending = null;original=false;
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
    const moving = !freeze.checked && action.value !== 'idle';
    if (!moving || now-lastDraw >= 30) {
      try {
        render ??= createWorkshopPreview(canvas);
        render(original?pinned:pending,{ profile:driverProfile,bike:race.bike,vehicle:vehicle.value,
          action:action.value,angle,clock:freeze.checked?.7:(now-started)/1000,view });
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
      const content = (path ? path+' ' : '')+translate(reason);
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
    if(pinned&&!unchangedParts(pinned,inspection.spec,locked())){
      setLabel(ui.riderSkinStatus,'已锁定的零件或配色有改动。');
      return;
    }
    pending = inspection.spec;
    vehicle.replaceChildren(...pending.allowedVehicles.map(id => new Option(translate(vehicleChoices[id].name),id)));
    if (pending.allowedVehicles.includes(race.rider.vehicle)) vehicle.value = race.rider.vehicle;
    action.value = 'idle';
    view = 'full';
    angle = Number(angleSelect.value);
    syncFocusLabel();
    started = performance.now();
    panel.hidden = false;
    setLabel(cost, modelSummary());
    save.disabled = !canApply();
    setLabel(ui.riderSkinStatus,message`${pending.label} 校验通过，保存后生效。`);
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
    if (!pending || original || !canApply()) return;
    try {
      const result = apply(pending);
      save.disabled = true;
      setLabel(ui.riderSkinStatus,message`已导入并应用 ${result.spec.label} ${result.hash}`);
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
  angleSelect.addEventListener('change',()=>{angle=Number(angleSelect.value); refresh();});
  freeze.addEventListener('change',refresh);
  byId('skinPin').addEventListener('click',()=>{
    if(!pending||original)return;
    pinned=pending;original=false;compare.disabled=false;save.disabled=!canApply();
    byId('skinLocks').hidden=false;
    lockList.replaceChildren(...pinned.model.parts.map(p=>new Option(p.id,p.id)));
    setLabel(ui.riderSkinStatus,'原稿已保留，按住 Ctrl 或逐项点选要锁定的零件。');
    refresh();
  });
  byId('skinRelease').addEventListener('click',release);
  compare.addEventListener('click',()=>{
    if(!pinned||!pending)return;
    original=!original;save.disabled=original||!canApply();
    freeze.checked=true;
    setLabel(ui.riderSkinStatus,original?'当前显示原稿':'当前显示新版');
    setLabel(cost,modelSummary());refresh();
  });
  byId('skinExpand').addEventListener('click',()=>{
    if(!pending||original)return;
    const expanded=editableSkin(pending);
    if(!expanded){setLabel(ui.riderSkinStatus,'升级副本失败，原稿已保留。');return;}
    if(pending.schemaVersion===1)release();
    input.value=skinDocument(expanded);previewDraft();
  });
  byId('skinGenerate').addEventListener('click',()=>{
    if(input.value.trim()){setLabel(ui.riderSkinStatus,'先保存或清空已有草稿。');return;}
    release();
    const kind=byId('skinBaseKind').value;
    input.value=JSON.stringify({schemaVersion:2,id:'new-'+Date.now().toString(36),base:{kind}},null,2);
    previewDraft();
  });
  byId('skinSheet').addEventListener('click',()=>{
    if(!pending||!render)return;
    const sheet=document.createElement('canvas'),ctx=sheet.getContext('2d');
    const w=canvas.width,h=canvas.height;
    sheet.width=w*3;sheet.height=h*2;
    const spec=original?pinned:pending;
    [0,-Math.PI/2,Math.PI/2,Math.PI,2.4,.38].forEach((a,i)=>{
      render(spec,{profile:driverProfile,bike:race.bike,vehicle:vehicle.value,action:action.value,angle:a,clock:.7,view:i===5?'face':'full'});
      ctx.drawImage(canvas,(i%3)*w,Math.floor(i/3)*h,w,h);
    });
    const link=document.createElement('a');
    link.href=sheet.toDataURL();link.download=spec.id+'-views.png';link.click();
    refresh();
  });
  return { previewDraft, reset, release, copyEdit:()=>pinned&&studioEditPrompt(pinned,locked(),getLanguage()) };
}
