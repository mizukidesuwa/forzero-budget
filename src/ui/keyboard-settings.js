// @ts-check
import { assignable,bindingRows,keyName,keyOwner,knownBindings } from '../data/key-bindings.js';
import {getLanguage} from './language.js';
/** @typedef {import('../data/key-bindings.js').Bindings} Bindings */

/** @param {{bindings:Bindings}} preferences @param {()=>void} save @param {()=>void} clear */
export function installKeyboardSettings(preferences,save,clear) {
  const panel = /** @type {HTMLDetailsElement} */ (document.querySelector('#keyBindings'));
  const grid = /** @type {HTMLElement} */ (panel.querySelector('#bindingGrid'));
  const swap = /** @type {HTMLButtonElement} */ (panel.querySelector('#swapBinding'));
  const status = /** @type {HTMLElement} */ (panel.querySelector('#bindingStatus'));
  const reset = /** @type {HTMLButtonElement} */ (panel.querySelector('#resetBindings'));
  const slots=new Map();
  /** @type {string|null} */
  let listening=null;
  /** @type {Bindings|null} */
  let proposal=null;
  const en=()=>getLanguage()==='en';
  /** @param {string} slot */
  const physical=slot=>preferences.bindings[slot]??slot;
  /** @param {string} slot */
  const label=slot=>keyName(physical(slot));

  function refresh() {
    listening=null;
    proposal=null;
    swap.hidden=true;
    status.textContent='';
    for (const [slot,{button,name,zh,english}] of slots) {
      name.textContent=en()?english:zh;
      button.textContent=label(slot);
      button.setAttribute('aria-pressed','false');
      button.setAttribute('aria-label',name.textContent+' '+button.textContent);
    }
    document.querySelectorAll('[data-key-slot]').forEach(el=>{
      const slot=el.getAttribute('data-key-slot');
      if(slot)el.textContent=label(slot);
    });
    for (const [id,slot] of [['cameraToggle','KeyV'],['miniButton','KeyM'],['mapReturn','KeyM'],
      ['startTrial','KeyR'],['phoneToggle','KeyT'],['pause','KeyP'],['rewindRide','KeyX'],['recover','KeyF']]) {
      const key=physical(slot);
      document.getElementById(id)?.setAttribute('aria-keyshortcuts',key.replace(/^(Key|Digit)/,'').replace(/Shift(Left|Right)/,'Shift'));
    }
    document.getElementById('phoneToggle')?.setAttribute('aria-label',(en()?'Phone':'手机')+' ('+label('KeyT')+')');
    const rewind=document.getElementById('rewindRide');
    if (rewind) rewind.textContent=(en()?'Rewind 5 s':'倒回 5 秒')+' · '+label('KeyX');
    document.getElementById('stage')?.style.setProperty('--map-shortcut',JSON.stringify(label('KeyM')));
  }
  /** @param {Bindings} bindings */
  function apply(bindings) {
    clear();
    preferences.bindings=knownBindings(bindings);
    save();
    refresh();
  }
  for (const [zh,english,primary,secondary] of bindingRows) {
    const row=document.createElement('div'), name=document.createElement('span');
    row.append(name);
    for (const slot of secondary?[primary,secondary]:[primary]) {
      const button=document.createElement('button');
      button.type='button';
      button.dataset.binding=slot;
      slots.set(slot,{button,name,zh,english});
      button.addEventListener('click',()=>{
        if(listening===slot) {refresh();return;}
        refresh();
        listening=slot;
        button.setAttribute('aria-pressed','true');
        button.textContent=en()?'Press key':'请按键';
        button.focus();
      });
      row.append(button);
    }
    grid.append(row);
  }
  reset.addEventListener('click',()=>apply({}));
  swap.addEventListener('click',()=>{if (proposal)apply(proposal);});
  panel.addEventListener('toggle',()=>{if (!panel.open)refresh();});
  panel.closest('dialog')?.addEventListener('close',refresh);
  window.addEventListener('blur',()=>{if(listening||proposal)refresh();});
  document.addEventListener('pointerdown',e=>{
    if ((proposal||listening) && e.target instanceof Element && !panel.contains(e.target))refresh();
  },true);
  window.addEventListener('keydown',e=>{
    if (!listening&&!proposal) return;
    if (!panel.open||!panel.getClientRects().length||e.key==='Tab') {refresh();return;}
    if (!listening && e.code!=='Escape') return;
    e.preventDefault();e.stopImmediatePropagation();
    if (e.repeat||e.isComposing) return;
    if (!listening||e.code==='Escape') {refresh();return;}
    if (e.altKey||e.ctrlKey||e.metaKey||!assignable(e.code)) {
      status.textContent=en()?'Choose one letter, number, arrow, Shift, Space or punctuation key.':'请选择单个字母、数字、方向键、Shift、空格或标点键。';
      return;
    }
    const target=listening, other=keyOwner(preferences.bindings,e.code);
    const next={...preferences.bindings,[target]:e.code};
    if (other && other!==target) {
      next[other]=physical(target);
      const name=slots.get(other).name.textContent;
      refresh();
      proposal=next;
      status.textContent=en()?keyName(e.code)+' is bound to '+name+'.':keyName(e.code)+' 已用于「'+name+'」。';
      swap.hidden=false;
      return;
    }
    apply(next);
  },true);
  refresh();
  return refresh;
}
