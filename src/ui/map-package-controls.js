import { worldState } from '../core/state.js';
import { mapAuthoringLimits } from '../data/map-authoring.js';
import { installMapPackage, listInstalledMapPackages, uninstallMapPackage } from '../world/map-packages.js';
import { bindText, message, setLabel as setText, translate } from './language.js';

const deleteConfirmMs = 5000;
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
  const deleteButton = document.getElementById('mapPackageDelete');
  let deleteTimer = null;
  let pendingKey = '';

  function resetDelete(clearStatus = false) {
    if (deleteTimer !== null) {
      clearTimeout(deleteTimer);
      deleteTimer = null;
    }
    pendingKey = '';
    if (deleteButton) setText(deleteButton, '删除地图');
    if (clearStatus) setText(status, '');
  }

  function refresh() {
    if (!manage || !select || !deleteButton) return;
    const entries = listInstalledMapPackages();
    const previous = select.value;
    select.replaceChildren();
    if (!entries.length) {
      manage.hidden = true;
      resetDelete();
      return;
    }
    for (const entry of entries) {
      const value = entry.id + '@' + entry.mapRevision;
      select.append(new Option(`${entry.name}（${entry.mapRevision}）`, value));
    }
    const matching = entries.find(entry => entry.id + '@' + entry.mapRevision === previous);
    select.value = matching ? previous : entries[0].id + '@' + entries[0].mapRevision;
    manage.hidden = false;
    if (pendingKey && select.value !== pendingKey) resetDelete();
  }

  refreshControls = refresh;
  resetControlsDelete = () => resetDelete(false);

  if (deleteButton) {
    bindText(deleteButton, () => translate(deleteTimer === null ? '删除地图' : '确认删除'));
  }

  select?.addEventListener('change', () => resetDelete(true));

  deleteButton?.addEventListener('click', () => {
    const selectedValue = select?.value;
    if (!selectedValue) return;
    const split = selectedValue.lastIndexOf('@');
    if (split <= 0) return;
    const id = selectedValue.slice(0, split);
    const revision = selectedValue.slice(split + 1);
    const entry = listInstalledMapPackages().find(item => item.id === id && item.mapRevision === revision);
    if (!entry) {
      refresh();
      return;
    }
    if (deleteTimer === null || pendingKey !== selectedValue) {
      resetDelete();
      pendingKey = selectedValue;
      deleteTimer = setTimeout(() => resetDelete(true), deleteConfirmMs);
      setText(deleteButton, '确认删除');
      setText(status, message`再次点击确认删除「${entry.name}」。`);
      return;
    }
    resetDelete();
    try {
      const removed = uninstallMapPackage(id, revision);
      refresh();
      setText(status, removed.deferred
        ? message`${removed.name}（${removed.mapRevision}）已从地图库移除。离开此地图后生效。`
        : message`${removed.name}（${removed.mapRevision}）已删除。`);
    } catch (error) {
      setText(status, message`地图删除失败 · ${error.message}`);
    }
  });

  button.addEventListener('click', () => {
    resetDelete();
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
      const map = installMapPackage(await file.text());
      refresh();
      setText(status, map.deferred
        ? message`${map.name}（${map.mapRevision}）已安装。从其他地图再次旅行即可使用此修订。`
        : message`${map.name}（${map.mapRevision}）已安装。可从旅行站前往。`);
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
