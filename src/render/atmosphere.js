import { normalize } from '../core/math.js';
import { rideWeather } from '../data/weather.js';
import { getActiveWeatherId } from '../world/weather.js';

export { knownWeather } from '../data/weather.js';
export { getActiveWeatherId, setActiveWeather } from '../world/weather.js';

export const SUN = normalize([-.55, .63, .54]);

export const weatherChoices = {
  day: {
    ...rideWeather.day,
    sun: normalize([-.72, .44, .54]),
    sunColor: [2.55, 1.88, 1.08],
    fillLow: [.11, .19, .29],
    fillHigh: [.22, .48, .84],
    fog: [.38, .62, .86],
    sunScatter: [.88, .76, .56],
    fogDensity: .00122,
    fogHeight: .048,
    skyLow: [.46, .72, .88],
    skyHigh: [.05, .28, .76],
    cloudColor: [1.28, 1.24, 1.15],
    cloudAlpha: .42,
    sunGlow: [.68, .50, .24],
    cloudShadow: .20,
    exposure: 1.00,
    aoStrength: 0.44,
    headlight: 0,
  },
  sunset: {
    ...rideWeather.sunset,
    sun: normalize([.82, .34, .46]),
    sunColor: [2.30, 1.12, .50],
    fillLow: [.14, .14, .24],
    fillHigh: [.32, .24, .38],
    fog: [.44, .29, .30],
    sunScatter: [1.45, .66, .26],
    fogDensity: .00210,
    fogHeight: .075,
    skyLow: [.96, .44, .22],
    skyHigh: [.11, .16, .34],
    cloudColor: [1.32, .72, .44],
    cloudAlpha: .62,
    sunGlow: [1.48, .68, .22],
    cloudShadow: .20,
    exposure: 0.98,
    aoStrength: 0.48,
    headlight: .15,
  },
  night: {
    ...rideWeather.night,
    sun: normalize([-.35, .72, .60]),
    sunColor: [.17, .24, .42],
    fillLow: [.035, .052, .092],
    fillHigh: [.072, .112, .195],
    fog: [.025, .040, .078],
    sunScatter: [.15, .21, .38],
    fogDensity: .0028,
    fogHeight: .055,
    skyLow: [.045, .070, .128],
    skyHigh: [.010, .020, .048],
    cloudColor: [.12, .16, .25],
    cloudAlpha: .36,
    sunGlow: [.14, .20, .35],
    cloudShadow: .08,
    exposure: 1.15,
    aoStrength: 0.42,
    headlight: 1.0,
  },
  rain: {
    ...rideWeather.rain,
    sun: normalize([.36, .74, .56]),
    sunColor: [.24, .29, .33],
    fillLow: [.15, .20, .24],
    fillHigh: [.25, .33, .40],
    fog: [.23, .29, .34],
    sunScatter: [.24, .30, .35],
    fogDensity: .0046,
    fogHeight: .092,
    skyLow: [.27, .34, .39],
    skyHigh: [.11, .17, .24],
    cloudColor: [.38, .43, .47],
    cloudAlpha: .88,
    sunGlow: [.06, .08, .10],
    cloudShadow: .04,
    exposure: 0.90,
    aoStrength: 0.42,
    headlight: 0,
  },
};

export function currentWeather() {
  return weatherChoices[getActiveWeatherId()];
}

export function drawRainOverlay(canvas, speed, now) {
  if (!canvas || canvas.hidden) return;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(218, 234, 244, 0.16)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  const t = now * 0.001, streak = 14 + Math.min(18, Math.abs(speed) * 1.1), slant = -4.5;
  for (let i = 0; i < 36; i++) {
    const seed = i * 137.53;
    const x = ((Math.sin(seed) * 43758.5453) % 1 + 1) % 1 * w;
    const y = ((((Math.cos(seed * 1.7) * 23421.631) % 1 + 1) % 1 + t * (1.25 + (i % 5) * 0.14)) % 1) * (h + streak) - streak;
    ctx.moveTo(x, y);
    ctx.lineTo(x + slant, y + streak);
  }
  ctx.stroke();
}
