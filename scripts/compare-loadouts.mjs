// Reproducible, isolated handling comparison. It never opens a player save or posts a time.
// Usage: node scripts/compare-loadouts.mjs shenbu-climb ebike 400 day [--keyboard] [--json]
import { readFileSync } from 'node:fs';
import { captureSimulationWorld } from '../src/world/simulation-world.js';
import { createRideSimulation } from '../src/simulation/ride.js';
import { createRideEnvironment } from '../src/world/ride-environment.js';
import * as game from '../src/test-exports.js';
import { installMapPackage } from '../src/world/map-packages.js';
import { vehicleHandling } from '../src/data/ride-controls.js';
import { rideWeather } from '../src/data/weather.js';
import { rampKeyboardSteering } from '../src/ride/control-state.js';

const { along, clamp, courseFrame, mix, PHYSICS_STEP: dt, skillPhysics, tuning190 } = game;
const args = process.argv.slice(2);
const keyboard = args.includes('--keyboard');
const [course = 'shenbu-climb', vehicle = 'ebike', limit = '400', weather = 'day', ...extra] =
  args.filter(arg => !['--json', '--keyboard'].includes(arg));
const budget = Number(limit);
const prices = tuning190.prices[vehicle];
if (extra.length || !Object.hasOwn(tuning190.prices, vehicle) || !Object.hasOwn(rideWeather, weather) ||
    !Number.isSafeInteger(budget) || budget < 0) {
  throw Error('Usage: node scripts/compare-loadouts.mjs <course> <bike|ebike|chair|trail> <budget> <weather> [--keyboard] [--json]');
}

const store = new Map();
game.setStorage({ getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) });
game.setPreferences({ ...game.getPreferences(), soloBudget: 'open', weather, windSpeed: 0, collision: true, traffic: 'off' });
const findRace = () => Object.values(game.coursesByCampus).flat().find(e => e.id === course);
if (!findRace()) installMapPackage(readFileSync(new URL('../src/world/maps/packs/tai-tam-tuk.json', import.meta.url), 'utf8'));
const event = findRace();
if (!event) throw Error('Unknown course: ' + course);
const { campus, path, length, gates } = event;
game.setActiveCampus(campus);
game.buildRidingScene(campus);
const world = captureSimulationWorld(campus, event.mapRevision);
const { query } = world;
const handling = vehicleHandling[vehicle], cycling = vehicle === 'bike', wet = rideWeather[weather].rain;
const environment = createRideEnvironment({ campus, id: course }, { collision: true, traffic: 'off' }, null, null, { weather });

// Sample every metre. Progress and gate order always refer to the actual course.
const reference = Array.from({ length: Math.ceil(length) + 3 }, (_, i) => {
  const p = along(path, i), d = clamp(i, 2.4, length - 2.4);
  const a = courseFrame(path, d - 2.4).f, b = courseFrame(path, d + 2.4).f;
  const curvature = Math.acos(clamp(a[0] * b[0] + a[2] * b[2], -1, 1)) / 4.8;
  return { x: p[0], z: p[2], material: query.courseSurfaceKind(event, p), curvature };
});

function planLine(cut) {
  const sample = i => reference[clamp(i, 0, reference.length - 1)];
  const planned = reference.map((p, i) => {
    const a = sample(i - 3), b = sample(i + 3), dx = b.x - a.x, dz = b.z - a.z;
    const span = Math.hypot(dx, dz) || 1, nx = -dz / span, nz = dx / span;
    // Project the midpoint of the chord onto the local normal. Change sign
    // on entry and exit to open up the turn. Small repeatable steering errors
    // and the same line are shared by all builds within one driver style.
    const bend = (j, k) => {
      const u = sample(j - k), v = sample(j), w = sample(j + k);
      return (nx * (u.x + w.x - 2 * v.x) + nz * (u.z + w.z - 2 * v.z)) / 2;
    };
    const gateSpace = Math.min(i, length - i, ...gates.map(g => Math.abs(i - g.distance)));
    const offset = cut ? 1.10 * bend(i, 12) - .16 * bend(i + 17, 10)
      : .84 * bend(i, 9) - .39 * bend(i + 12, 9) - .22 * bend(i - 11, 9);
    const error = .23 * Math.sin(.11 * i) + .16 * Math.sin(.34 * i);
    const width = cut ? (p.material === 'gravel' ? 2.95 : 4.05) : 1.85;
    const shift = clamp(offset + error, -width, width) * clamp(gateSpace / 10, .26, 1) * clamp((length - i) / 28, .05, 1);
    for (let k = 1; k > .06; k *= .8) {
      const x = p.x + nx * shift * k, z = p.z + nz * shift * k;
      if (!query.safeToRide(x, z, campus === 'szu') || query.waterHazardAt(x, z, null)) continue;
      if (!cut && query.surfaceKindAt(x, z, campus === 'szu') === 'grass') continue;
      return { x, z };
    }
    return p;
  });
  const at = i => planned[clamp(i, 0, planned.length - 1)];
  const line = planned.map((p, i) => {
    const smooth = key => (at(i-4)[key] + 2*at(i-2)[key] + 3*p[key] + 2*at(i+2)[key] + at(i+4)[key]) / 9;
    return { x: smooth('x'), z: smooth('z'), curvature: reference[i].curvature };
  });
  for (let i = 4; i < line.length - 4; i++) {
    const a = line[i - 4], p = line[i], b = line[i + 4];
    const angle = Math.atan2(b.z - p.z, b.x - p.x) - Math.atan2(p.z - a.z, p.x - a.x);
    const turn = Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)));
    const distance = Math.hypot(a.x - p.x, a.z - p.z) + Math.hypot(b.x - p.x, b.z - p.z);
    p.curvature = Math.max(.70 * p.curvature, 2 * turn / Math.max(5, distance));
  }
  return line;
}

// The driver estimates grip from the visible road. Actual wheel contacts,
// friction, energy, slope, hazards and checkpoints come from live gameplay.
function speedPlan(build, line, cut) {
  const rain = game.wetGripScale(build, rideWeather[weather].gripScale);
  const peak = cycling ? build.sprintSpeed : vehicle === 'trail' ? build.roadSpeed + skillPhysics.trail.boostLimitBonus
    : build.roadSpeed * (vehicle === 'ebike' ? skillPhysics.ebike.forceAndLimit : skillPhysics.chair.limit);
  const brake = (handling.brakeBase * build.brakePower * game.wetBrakeScale(build, rideWeather[weather].brakeScale) + .35) *
    (.74 + .055 * Number(cut));
  const cap = new Float64Array(reference.length);
  for (let i = line.length - 1; i >= 0; i--) {
    const { material } = reference[i], gravel = material === 'gravel', c = line[i].curvature;
    const gravelGrip = cycling ? mix(build.grassGrip, build.roadGrip, game.surfacePhysics.bicycleGravel.gripBlend) : build.gravelGrip * rain;
    const grip = (material === 'paved' ? build.roadGrip * rain : gravel ? gravelGrip : build.grassGrip) * (wet ? build.rainGrip : 1);
    const entry = Math.sqrt(grip * (wet && !(gravel && cycling) ? .69 : .84) * (1 + Number(cut) * .09) / Math.max(.0001, c));
    cap[i] = Math.max(4.35, Math.min(peak * 1.07, entry, 1.18 / Math.max(.001, c)));
    if (i + 1 < cap.length) cap[i] = Math.min(cap[i], Math.sqrt(cap[i + 1] ** 2 + 2 * brake));
  }
  return cap;
}

function drive(parts, line, cut) {
  const simulation = createRideSimulation({ world, event, vehicle, parts, environment });
  const { rider } = simulation;
  const build = cycling ? rider.bike : rider.tuning;
  const cap = speedPlan(build, line, cut);
  const input = { gas: true, brake: false, steering: 0, sprint: false, brakePressure: cut ? .96 : .90 };
  let index = 0, gate = 0, highWater = 0, lastProgress = 0, ready = true, grass = 0, peakOffset = 0;
  let key = 0, keyDown = 0;
  const inputTicks = keyboard ? 10 : cut ? 9 : 12;
  const maxTicks = Math.ceil((length / 3 + 20) / dt);
  for (let tick = 0; tick < maxTicks; tick++) {
    const [x, , z] = rider.position, speed = rider.speed;
    // Hold the same key or stick position for 75–100 ms between corrections.
    if (tick % inputTicks === 0) {
      let best = Infinity;
      const end = Math.min(reference.length - 1, index + 12);
      for (let j = Math.max(0, index - 2); j < end; j++) {
        const error = (x - reference[j].x) ** 2 + (z - reference[j].z) ** 2;
        if (error < best) { index = j; best = error; }
      }
      if (index > highWater) { lastProgress = tick; highWater = index; }
      if (tick - lastProgress > 480 || index > gates[gate].distance + 8) break;
      if (tick > 240) peakOffset = Math.max(peakOffset, best);
      const a = reference[index], b = reference[index + 1];
      const along = (x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z);
      const d = clamp(index + clamp(along, -.55, .6), 0, length);
      const aim = Math.min(d + clamp(2.05 + speed * (.279 + .035 * Number(cut)), 2, 7.7), line.length - 1);
      const i = Math.min(Math.floor(aim), line.length - 2);
      const dx = mix(line[i].x, line[i + 1].x, aim - i) - x, dz = mix(line[i].z, line[i + 1].z, aim - i) - z;
      const angle = Math.atan2(dz, dx) - rider.heading - (keyboard ? rider.yawRate * .13 : 0);
      const delta = Math.atan2(Math.sin(angle), Math.cos(angle));
      if (keyboard) {
        const next = Math.abs(delta) > .036 ? Math.sign(delta) : 0;
        if (key !== next) keyDown = tick;
        key = next;
      } else {
        const yaw = mix(handling.yawLow, handling.yawHigh, clamp(speed / handling.speedNorm, 0, 1));
        const axis = 2.25 * Math.sin(delta) * Math.max(3, speed) / Math.max(1.25, Math.hypot(dx, dz)) / yaw;
        input.steering = Math.round(clamp(axis, -1, 1) * 16) / 16;
      }
      const at = clamp(d + .45, 0, length - 1), lo = Math.floor(at);
      let goal = mix(cap[lo], cap[lo + 1], at - lo);
      if (Math.abs(delta) > .48) goal = Math.min(goal, 7.6);
      if (Math.abs(delta) > .75) goal = Math.min(goal, 5.1);
      input.brake = speed > goal + .38;
      input.gas = !input.brake && speed < goal + .04;
      const ahead = cap[Math.min(index + Math.round(speed * .55 + 2), cap.length - 1)];
      if (rider.energy < (vehicle === 'ebike' ? .055 : .06)) ready = false;
      if (rider.energy > (vehicle === 'ebike' ? .75 : .62) || (length - d < 18 && rider.energy > .085)) ready = true;
      const open = ahead > Math.min(speed + .55, build.roadSpeed * .96) && Math.abs(delta) < .32;
      let boost = open;
      if (vehicle === 'chair') boost = (keyboard && open) || speed < 7.9 || length - d < 24;
      if (cycling) boost = cut ? speed > 2.8 && ahead > speed + .3 : open && goal > Math.min(speed + 1.5, build.roadSpeed + .3);
      input.sprint = input.gas && boost && (ready || (cut && vehicle === 'ebike'));
    }
    if (keyboard) input.steering = rampKeyboardSteering(key, (tick - keyDown) * dt * 1000);
    const before = simulation.step(input);
    if (rider.hazard) break;
    if (rider.terrainContact?.rearSurface === 'grass') grass += speed * dt;
    const fraction = game.crossesRaceLine(gates[gate], before, rider.position, event, query);
    if (fraction !== null && ++gate === gates.length) {
      return { seconds: +((tick + fraction) * dt).toFixed(4), grassMeters: +grass.toFixed(2), maxOffset: +Math.sqrt(peakOffset).toFixed(2) };
    }
  }
  return { seconds: null, passedGates: gate };
}

const builds = Object.entries(prices).reduce((list, [slot, options]) =>
  list.flatMap(parts => Object.keys(options).filter(id => !tuning190.illegalParts.has(id))
    .map(id => ({ ...parts, [slot]: id }))), [{}])
  .map(parts => ({ parts, cost: tuning190.summarize(vehicle, parts).total }))
  .filter(build => build.cost <= budget);

const reports = [false, true].map(cut => {
  const line = planLine(cut);
  const runs = builds.map(build => ({ ...build, ...drive(build.parts, line, cut) }));
  const ranked = runs.filter(r => r.seconds !== null).sort((a, b) => a.seconds - b.seconds || a.cost - b.cost);
  const best = ranked[0];
  const alternatives = best ? Object.entries(best.parts).map(([slot, part]) => {
    const alternative = ranked.find(r => r.parts[slot] !== part);
    const gap = alternative ? +((alternative.seconds / best.seconds - 1) * 100).toFixed(2) : null;
    return { slot, part, next: alternative?.parts[slot] ?? null, gapPercent: gap };
  }) : [];
  return { style: cut ? '晚刹切弯' : '外侧入弯', finished: ranked.length, best, alternatives, runs };
});
if (args.includes('--json')) {
  console.log(JSON.stringify({ course, vehicle, weather, budget, keyboard, reports }));
} else {
  console.log(event.name, vehicle, weather, '¥' + budget, keyboard ? '键盘转向' : '摇杆转向');
  for (const { style, finished, best, alternatives } of reports) {
    console.log(style, finished + '/' + builds.length, '完赛');
    if (best) {
      console.log(best);
      console.table(alternatives);
    }
  }
}
