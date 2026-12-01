// @ts-check
import { weatherTraction } from './surfaces.js';

export const rideWeather = Object.freeze({
  day: Object.freeze({ name: '正午晴天', note: '标准抓地与清晰视野。', ...weatherTraction.dry }),
  sunset: Object.freeze({ name: '黄昏日落', note: '低角度暖色夕阳，标准路面抓地。', ...weatherTraction.dry }),
  night: Object.freeze({ name: '夜骑灯光', note: '夜间低照度，开启随车前照灯。', ...weatherTraction.dry }),
  rain: Object.freeze({ name: '小雨湿地', note: '湿滑铺装降低抓地与制动，越野胎与渐进刹车更稳。', ...weatherTraction.rain }),
});

/** @typedef {keyof typeof rideWeather} WeatherId */

/** @param {unknown} id @returns {WeatherId} */
export function knownWeather(id) {
  return typeof id === 'string' && Object.hasOwn(rideWeather, id) ? /** @type {WeatherId} */ (id) : 'day';
}
