// @ts-check
import { Capacitor, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';

// Reuse the game's existing page lifecycle. Visibility and GL restoration
// are owned by the render loop, including when the events arrive out of order.
if (Capacitor.isNativePlatform()) {
  void App.addListener('pause', () => {
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
  });
  void App.addListener('resume', () =>
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
}

if (Capacitor.getPlatform() === 'android') {
  /** @type {{choose(options:{filename:string}):Promise<void>, write(options:{body:string}):Promise<void>}} */
  const saves = registerPlugin('ForzeroSave');
  let exporting = false;
  Object.defineProperty(window, 'forzeroExportSave', {
    /** @param {string} filename @param {string} body */
    async value(filename, body) {
      if (exporting) throw new Error('请先完成上一次存档导出。');
      exporting = true;
      try {
        await saves.choose({ filename });
        await saves.write({ body });
      } finally { exporting = false; }
    },
  });
}
