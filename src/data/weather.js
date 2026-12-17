// @ts-check
import { weatherTraction } from './surfaces.js';

export const rideWeather = Object.freeze({
  day: Object.freeze({ name: '正午晴天', note: '标准抓地与清晰视野。', ...weatherTraction.dry }),
  sunset: Object.freeze({ name: '黄昏日落', note: '低角度暖色夕阳，标准路面抓地。', ...weatherTraction.dry }),
  night: Object.freeze({ name: '夜间灯光', note: '夜间低照度，开启随车前照灯。', ...weatherTraction.dry }),
  rain: Object.freeze({ name: '小雨湿地', note: '湿滑铺装降低抓地与制动，越野胎与渐进刹车更稳。', ...weatherTraction.rain }),
  cycle: Object.freeze({ name: '动态晴雨', note: '正午出发，阵雨后逐渐放晴，暮色与夜骑接续。每次发车从正午开始。', ...weatherTraction.dry }),
});

/** @typedef {keyof typeof rideWeather} WeatherId */

/** @param {unknown} id @returns {WeatherId} */
export function knownWeather(id) {
  return typeof id === 'string' && Object.hasOwn(rideWeather, id) ? /** @type {WeatherId} */ (id) : 'day';
}

// A lap of the sun takes six minutes. Precipitation and standing water have
// separate envelopes so a clearing sky doesn't instantly restore dry grip.
export const cycleSeconds = 360;
const londonPeriods = ['6','24','48','96','real','fixed'];
/** @param {unknown} value */
export function londonPeriod(value){
  return typeof value==='string' && londonPeriods.includes(value)?value:'48';
}

/** Convert an outdoor free-ride timeline to the shared weather curve.
 * @param {number} elapsed @param {unknown} setting @param {number} [localMinute] */
export function londonSkySeconds(elapsed,setting,localMinute=720){
  const period=londonPeriod(setting);
  if(period==='fixed')return 0;
  if(period!=='real')return elapsed*cycleSeconds/(Number(period)*60);
  const h=localMinute/60+(localMinute<720?24:0);
  for(let i=1;i<fronts.length;i++){
    const a=fronts[i-1],b=fronts[i];
    if(h<=b[4])return a[0]+(h-a[4])*(b[0]-a[0])/(b[4]-a[4]);
  }
  return 0;
}

/** Save enough of the timeline for every selectable cycle.
 * @param {string} campus */
export function resumePeriod(campus){
  return campus==='bloomsbury'?96*60:cycleSeconds;
}
/** @typedef {Exclude<WeatherId,'cycle'>} SkyId */
/** @type {ReadonlyArray<readonly [number,SkyId,number,number,number]>} */
const fronts = [
  // seconds, light palette, rainfall, surface saturation, local hour
  [0, 'day', 0, 0, 12], [12, 'day', 0, 0, 12.5],
  [30, 'rain', .18, .035, 13], [47, 'rain', 1, .84, 14],
  [62, 'rain', .8, 1, 14.7], [77, 'rain', 0, .96, 15.25],
  [99, 'day', 0, .65, 16], [135, 'day', 0, 0, 17],
  [180, 'sunset', 0, 0, 18.5], [225, 'night', 0, 0, 21],
  [275, 'night', 0, 0, 29], [306, 'sunset', 0, 0, 30.4],
  [cycleSeconds, 'day', 0, 0, 36],
];

/** Absolute simulation seconds. No frame deltas or mutable weather state.
 * @param {number} clock */
export function climateAt(clock) {
  const time = Number.isFinite(clock) ? Math.max(0, clock) % cycleSeconds : 0;
  let i = 1;
  while (fronts[i][0] < time) i++;
  const a = fronts[i - 1], b = fronts[i];
  const t = (time - a[0]) / (b[0] - a[0]);
  const blend = t * t * (3 - 2 * t);
  const wetness = a[3] + (b[3] - a[3]) * blend;
  const precipitation = a[2] + (b[2] - a[2]) * blend;
  const minute = Math.floor((a[4] + (b[4] - a[4]) * t) * 60) % 1440;
  return { from: a[1], to: b[1], blend, precipitation, minute, wetness,
    rain: wetness >= .32,
    gripScale: 1 - (1 - weatherTraction.rain.gripScale) * wetness,
    brakeScale: 1 - (1 - weatherTraction.rain.brakeScale) * wetness };
}
