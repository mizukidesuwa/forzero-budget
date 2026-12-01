import { mapAuthoringLimits } from '../data/map-authoring.js';
import { installMapPackage } from '../world/map-packages.js';
import { message, setText } from './language.js';

export function installMapPackageControls() {
  const button = document.getElementById('mapPackageImport');
  const input = document.getElementById('mapPackageFile');
  const status = document.getElementById('mapPackageStatus');
  button.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file || button.disabled) return;
    button.disabled = true;
    try {
      if (file.size > mapAuthoringLimits.bytes) throw new Error(message`地图文件上限为 ${mapAuthoringLimits.bytes} 字节。`);
      const map = installMapPackage(await file.text());
      setText(status, map.deferred
        ? message`${map.name}（${map.mapRevision}）已安装。从其他地图再次旅行即可使用此修订。`
        : message`${map.name}（${map.mapRevision}）已安装。可从旅行站前往。`);
    } catch (error) {
      setText(status, message`地图导入失败 · ${error.message}`);
    } finally {
      button.disabled = false;
    }
  });
}
