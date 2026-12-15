// @ts-check
import { bindText, getLanguage } from './language.js';

/**
 * Arrow keys move within a visible group. Enter and Space retain native activation.
 * @param {Element} root
 * @param {string} selector
 * @param {'horizontal'|'vertical'|'both'} [orientation]
 */
export function bindGroupKeys(root, selector, orientation = 'horizontal') {
  root.addEventListener('keydown', event => {
    if (!(event instanceof KeyboardEvent) || !(event.target instanceof Element) ||
        event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const current = event.target.closest(selector);
    if (!current) return;
    const horizontal = orientation !== 'vertical', vertical = orientation !== 'horizontal';
    const next = (horizontal && event.key === 'ArrowRight') || (vertical && event.key === 'ArrowDown');
    const previous = (horizontal && event.key === 'ArrowLeft') || (vertical && event.key === 'ArrowUp');
    if (!next && !previous && event.key !== 'Home' && event.key !== 'End') return;
    const items = [...root.querySelectorAll(selector)].filter(node =>
      !node.matches(':disabled') && !node.closest('[hidden]'));
    const index = items.indexOf(current);
    if (index < 0) return;
    event.preventDefault();
    const target = items[next ? (index + 1) % items.length : previous ? (index + items.length - 1) % items.length :
      event.key === 'Home' ? 0 : items.length - 1];
    if (target instanceof HTMLElement) target.focus();
  });
}

/** Keep native inputs mounted so changing sections never discards edits or duplicate listeners. */
export function installSettingsIndex() {
  const index = document.querySelector('#displaySettings .setting-index');
  if (!index) return;
  const names = [
    ['常规与画面', 'General'],
    ['骑行环境', 'Conditions'],
    ['操作与声效', 'Controls'],
    ['存档与内容', 'Files'],
  ];
  const buttons = [...index.querySelectorAll('button')];
  function select(/** @type {HTMLButtonElement} */ current) {
    for (const button of buttons) {
      const section = document.getElementById(button.getAttribute('aria-controls') ?? '');
      if (!section) continue;
      button.setAttribute('aria-pressed', String(button === current));
      section.hidden = button !== current;
    }
    const dialog = index?.closest('dialog');
    if (dialog) dialog.scrollTop = 0;
  }
  buttons.forEach((button, i) => {
    bindText(button, () => names[i][getLanguage() === 'en' ? 1 : 0]);
    button.onclick = () => select(button);
  });
  bindGroupKeys(index, 'button');
  select(buttons[0]);
  return {
    /** @param {string} sectionId */
    selectBySection(sectionId) {
      const target = buttons.find(button => button.getAttribute('aria-controls') === sectionId);
      if (target) select(target);
    },
  };
}
