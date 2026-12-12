// @ts-check
import { mapContentKey } from '../core/content-identity.js';
import { beginMapPackageEdit, MapRevisionConflict } from '../world/map-packages.js';
import { message, setLabel, translate } from './language.js';

/** @typedef {{changed: () => boolean, read: () => string}} EditorControls */
/** @typedef {ReturnType<typeof beginMapPackageEdit>} EditSession */

/** @param {(installed: ReturnType<EditSession['save']>) => void} onSaved
 * @returns {(entry: {id:string, mapRevision:string}) => void}
 */
export function installMapWorkshopEditor(onSaved) {
  const dialog = /** @type {HTMLDialogElement} */ (document.getElementById('mapEditorDialog'));
  const host = /** @type {HTMLDivElement} */ (document.getElementById('mapEditorHost'));
  const status = /** @type {HTMLParagraphElement} */ (document.getElementById('mapEditorStatus'));
  const save = /** @type {HTMLButtonElement} */ (document.getElementById('mapEditorSave'));
  /** @type {EditSession | null} */
  let session = null;
  /** @type {EditorControls | null} */
  let editor = null;

  /** @param {string} text */
  function report(text, error = false) {
    status.toggleAttribute('data-error', error);
    setLabel(status, text);
  }

  function finish() {
    session = editor = null;
    save.disabled = true;
    host.replaceChildren();
    dialog.close();
  }

  function cancel() {
    if (editor?.changed() && !window.confirm(translate('放弃未保存的地图修改？'))) return;
    finish();
  }

  document.getElementById('mapEditorClose')?.addEventListener('click', cancel);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    cancel();
  });
  save.addEventListener('click', () => {
    if (!editor || !session) return;
    try {
      const installed = session.save(editor.read());
      finish();
      onSaved(installed);
    } catch (error) {
      report(error instanceof MapRevisionConflict
        ? '该修订已存在，请更改修订号后再保存。'
        : message`无法保存地图 · ${error instanceof Error ? error.message : String(error)}`, true);
    }
  });

  return function openEditor({ id, mapRevision }) {
    session = beginMapPackageEdit(id, mapRevision);
    const frame = document.createElement('iframe');
    frame.title = translate('编辑地图');
    frame.addEventListener('load', () => {
      if (!frame.isConnected || !session) return;
      const detail = { text: session.text, connect(/** @type {EditorControls} */ api) { editor = api; } };
      frame.contentDocument?.dispatchEvent(new CustomEvent('forzero-edit-map', { detail }));
      if (!editor) report('地图编辑器加载失败。', true);
      else save.disabled = false;
    }, { once:true });
    // Only build-time code goes into srcdoc. Destroying the frame releases its canvas and undo history.
    frame.srcdoc = /** @type {ImportMeta & {mapEditorPage:string}} */ (import.meta).mapEditorPage;
    report(message`原图 ${mapContentKey(id, mapRevision)} 将保留。修改后保存为新修订。`);
    dialog.showModal();
    host.replaceChildren(frame);
  };
}
