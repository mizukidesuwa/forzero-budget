import { mapContentKey } from '../core/content-identity.js';
import { worldState } from '../core/state.js';
import { mapWorkshopTiming } from '../data/interface.js';
import { mapAuthoringLimits } from '../data/map-authoring.js';
import { exportMapPackage, installMapPackage, listInstalledMapPackages, uninstallMapPackage } from '../world/map-packages.js';
import { bindText, message, setLabel as setText, translate } from './language.js';
import { installMapWorkshopEditor } from './map-workshop-editor.js';

const entryKey = entry => mapContentKey(entry.id, entry.mapRevision);
let refreshControls = () => {};
let resetControlsDelete = () => {};

export function refreshMapPackageControls() {
  refreshControls();
}

export function resetMapPackageDelete() {
  resetControlsDelete();
}

export function installMapPackageControls() {
  const button = document.getElementById('mapPackageImport');
  const input = document.getElementById('mapPackageFile');
  const status = document.getElementById('mapPackageStatus');
  const manage = document.getElementById('mapPackageManage');
  const select = document.getElementById('mapPackageSelect');
  const identity = document.getElementById('mapPackageIdentity');
  const exportButton = document.getElementById('mapPackageExport');
  const deleteButton = document.getElementById('mapPackageDelete');
  let deleteTimer = null;
  let pendingKey = '';

  function resetDelete(clearStatus = false) {
    if (deleteTimer !== null) {
      clearTimeout(deleteTimer);
      deleteTimer = null;
    }
    pendingKey = '';
    deleteButton.removeAttribute('data-confirm');
    setText(deleteButton, '删除地图');
    if (clearStatus) setText(status, '');
  }

  function selectedEntry() {
    return listInstalledMapPackages().find(entry => entryKey(entry) === select.value);
  }

  const identityLabel = () => selectedEntry()?.active ? message`当前地图 · ${select.value}` : select.value;
  bindText(identity, identityLabel);
  function showIdentity() {
    setText(identity, identityLabel());
  }

  function refresh(preferred = select.value) {
    const entries = listInstalledMapPackages();
    select.replaceChildren();
    for (const entry of entries) {
      select.append(new Option(`${entry.name} · ${entry.id} @ ${entry.mapRevision}`, entryKey(entry)));
    }
    if (entries.some(entry => entryKey(entry) === preferred)) select.value = preferred;
    manage.hidden = !entries.length;
    showIdentity();
    if (pendingKey) resetDelete(true);
  }

  refreshControls = refresh;
  resetControlsDelete = () => resetDelete(Boolean(pendingKey));

  bindText(deleteButton, () => translate(deleteTimer === null ? '删除地图' : '确认删除'));
  document.querySelector('.setting-index')?.addEventListener('click', resetControlsDelete);

  select.addEventListener('change', () => {
    resetDelete(true);
    showIdentity();
  });

  function showInstalled(map) {
    refresh(entryKey(map));
    setText(status, map.deferred
      ? message`${map.name}（${map.mapRevision}）已安装。从其他地图再次旅行即可使用此修订。`
      : message`${map.name}（${map.mapRevision}）已安装。可从旅行站前往。`);
  }

  const openEditor = installMapWorkshopEditor(showInstalled);
  document.getElementById('mapPackageEdit').addEventListener('click', () => {
    resetDelete(true);
    const entry = selectedEntry();
    if (!entry) return refresh();
    try { openEditor(entry); }
    catch (error) { setText(status, message`无法编辑地图 · ${error.message}`); }
  });

  exportButton.addEventListener('click', () => {
    resetDelete(true);
    const entry = selectedEntry();
    if (!entry) return refresh();
    try {
      const { filename, text } = exportMapPackage(entry.id, entry.mapRevision);
      const link = document.createElement('a');
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      try {
        link.href = url;
        link.download = filename;
        document.body.append(link);
        link.click();
        setText(status, message`已请求下载 ${filename}。`);
      } finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), mapWorkshopTiming.downloadRevokeMs);
      }
    } catch (error) {
      setText(status, message`地图导出失败 · ${error.message}`);
    }
  });

  deleteButton.addEventListener('click', () => {
    const entry = selectedEntry();
    if (!entry) return refresh();
    const selectedValue = entryKey(entry);
    if (deleteTimer === null || pendingKey !== selectedValue) {
      resetDelete();
      pendingKey = selectedValue;
      deleteTimer = setTimeout(() => resetDelete(true), mapWorkshopTiming.deleteConfirmMs);
      deleteButton.setAttribute('data-confirm', '');
      setText(deleteButton, '确认删除');
      setText(status, message`再次点击确认删除「${entry.name}」（${selectedValue}）。保留已有成绩。`);
      return;
    }
    resetDelete();
    try {
      const removed = uninstallMapPackage(entry.id, entry.mapRevision);
      refresh();
      setText(status, removed.deferred
        ? message`${removed.name}（${removed.mapRevision}）已从地图库移除。离开此地图后生效。`
        : message`${removed.name}（${removed.mapRevision}）已删除。`);
    } catch (error) {
      setText(status, message`地图删除失败 · ${error.message}`);
    }
  });

  button.addEventListener('click', () => {
    resetControlsDelete();
    input.click();
  });
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file || button.disabled) return;
    button.disabled = true;
    resetDelete();
    try {
      if (file.size > mapAuthoringLimits.bytes) throw new Error(message`地图文件上限为 ${mapAuthoringLimits.bytes} 字节。`);
      showInstalled(installMapPackage(await file.text()));
    } catch (error) {
      setText(status, message`地图导入失败 · ${error.message}`);
    } finally {
      button.disabled = false;
    }
  });

  const previousSaveHook = worldState.hooks.onSaveRestored;
  worldState.hooks.onSaveRestored = info => {
    previousSaveHook?.(info);
    refresh();
  };
  refresh();
}
