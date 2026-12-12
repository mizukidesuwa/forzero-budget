// @ts-check
import { frameTiming } from '../data/frame-timing.js';

/** Decide which views to refresh without advancing gameplay or touching the DOM.
 * @param {{now:number, lastHud:number, lastMapAt:number, progressChanged:boolean, graphicsChanged:boolean,
 * settingsOpen:boolean, mapOpen:boolean, targetChanged:boolean}} frame
 */
export function presentationUpdates({ now, lastHud, lastMapAt, progressChanged, graphicsChanged, settingsOpen, mapOpen, targetChanged }) {
  return {
    hud: progressChanged || now - lastHud >= frameTiming.hudMs,
    scene: (!mapOpen && !settingsOpen) || (graphicsChanged && (!mapOpen || settingsOpen)),
    map: targetChanged || progressChanged || (settingsOpen && graphicsChanged) ||
      (!settingsOpen && now - lastMapAt >= (mapOpen ? frameTiming.mapMs : frameTiming.minimapMs)),
  };
}
