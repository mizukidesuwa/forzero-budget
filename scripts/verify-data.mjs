import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { displayNames } from '../src/data/interface.js';
import { translate } from '../src/ui/language.js';
import { englishText } from '../src/data/english-text.js';
import { knownCameraView, knownHudScale, knownSoundVolume, knownTouchSize } from '../src/data/interface.js';
import { knownLaunchMode } from '../src/data/modes.js';
import { vehicleSkills } from '../src/data/vehicle-skills.js';
import { vehicleChoices, vehicleSkinMounts } from '../src/data/vehicles.js';
import { onlineContactRules } from '../src/data/traffic.js';
import { corneringPhysics } from '../src/data/ride-controls.js';
import {
  LOADOUT_KEY, captureLoadoutSlot, defaultVehicleLoadouts, findMatchingLoadoutIndex,
  loadoutBudgetSummary, matchesLoadoutSlot, normalizeLoadoutLibrary, readLoadoutLibrary,
  sanitizeLoadoutName, storeLoadoutLibrary,
} from '../src/ride/loadouts.js';
import * as game from '../src/test-exports.js';
import { verifyRiderSkins } from './verify-rider-skins.mjs';

const require = createRequire(import.meta.url);
const shared = require('../server/tuning-190.cjs');
const { roomBuildProblem } = require('../server/room-rules.cjs');
for (const table of [shared.prices, vehicleSkills, vehicleSkinMounts, onlineContactRules.bodies, game.draftingRules.vehicles]) {
  assert.deepEqual(Object.keys(table).sort(), Object.keys(vehicleChoices).sort(), 'Missing or obsolete vehicle entry');
}
for (const value of [null, undefined, {}, NaN, Infinity, 'constructor', '__proto__']) {
  assert.equal(knownHudScale(value), 'auto');
  assert.equal(knownTouchSize(value), 100);
  assert.equal(knownSoundVolume(value), 100);
  assert.equal(knownCameraView(value), 'third');
  assert.equal(knownLaunchMode(value), 'solo');
}
assert.deepEqual(['compact', 'standard', 'large'].map(knownTouchSize), [80, 100, 110]);
assert.deepEqual(['0', '87', '88', '200', '80px'].map(knownHudScale), [50, 85, 90, 150, 'auto']);
assert.deepEqual([-1, 12.5, 125, '25'].map(knownSoundVolume), [0, 13, 100, 100]);
assert.deepEqual(['first', 'second', 'third', 'side'].map(knownCameraView), ['first', 'second', 'third', 'side']);
{
  const {knownBindings,keySlot,keyOwner,bindingRows}=await import('../src/data/key-bindings.js');
  assert.equal(bindingRows.length,14);
  for(const code of ['KeyI','KeyK']) assert.equal(keyOwner({},code),null);
  const shifted=knownBindings({KeyW:'KeyI',KeyA:'KeyW'});
  assert.equal(keySlot(shifted,'KeyI'),'KeyW');
  assert.equal(keySlot(shifted,'KeyW'),'KeyA');
  assert.equal(keyOwner(shifted,'KeyA'),null);
  for(const bad of [{KeyW:'Escape'},{KeyW:'KeyS'},{KeyW:'KeyQ',KeyD:'KeyQ'},{KeyA:42},null]) {
    assert.deepEqual(knownBindings(bad),{});
  }
}
assert.deepEqual(['solo', 'duel', 'team', 'chase'].map(knownLaunchMode), ['solo', 'team', 'team', 'chase']);
assert.equal(game.tuning190, shared);
assert.deepEqual([...shared.illegalParts].sort(), ['capacitor', 'glue', 'gravity', 'rocket']);
assert.equal(shared.prices.bike.tyres.usedSlick, 60);
assert.equal(shared.prices.bike.frame.usedFrame, 80);
assert.equal(shared.prices.trail.suspension.usedFrame, 80);
assert.equal(shared.prices.chair.caster.usedFrame, 80);
assert.equal(shared.prices.bike.sprint.rocket, 400);
assert.equal(shared.prices.bike.sprint.capacitor, 360);
assert.deepEqual(shared.prices.ebike.motor, {
  stock: 0, standard: 120, torque: 230, smooth: 190, rocket: 400, capacitor: 360,
});

for (const [vehicle, prices] of Object.entries(shared.prices)) {
  const options = vehicle === 'bike'
    ? game.bikePartOptions
    : Object.fromEntries(game.vehicleTuningChoices[vehicle].map(slot => [slot.key, slot.options]));
  assert.deepEqual(Object.keys(options), Object.keys(prices), vehicle);
  for (const [slot, parts] of Object.entries(prices)) {
    assert.deepEqual(Object.keys(options[slot]).sort(), Object.keys(parts).sort(), vehicle + '/' + slot);
    assert.equal(parts.stock, 0, vehicle + '/' + slot);
    for (const [part, price] of Object.entries(parts)) {
      const selection = { [slot]: part };
      const build = shared.summarize(vehicle, selection);
      const illegal = shared.illegalParts.has(part);
      assert.equal(build.total, price);
      assert.equal(build.illegal, illegal);
      assert.equal(shared.violation(vehicle, selection, 'open') !== '', illegal);
      assert.equal(shared.violation(vehicle, selection, 'party'), '');
    }
  }
  const legal = Object.entries(prices).reduce((builds, [slot, choices]) =>
    builds.flatMap(build => Object.keys(choices).filter(id => !shared.illegalParts.has(id))
      .map(id => ({ ...build, [slot]: id }))), [{}]);
  assert.equal(legal.length, 432, vehicle + ' ranked combinations');
  for (const parts of legal) {
    const build = vehicle === 'bike'
      ? game.buildBike(parts.tyres, parts.gears, parts.brakes, parts.frame, parts.sprint)
      : game.buildVehicleTuning(vehicle, parts);
    const gravel = vehicle === 'bike' ? game.bicycleGravelSpeed(build) : build.gravelSpeed;
    assert.ok(build.grassSpeed < gravel && gravel <= build.roadSpeed,
      vehicle + ' grass < gravel <= paved: ' + JSON.stringify(parts));
  }
}

const poweredBudgetCounts = { trail: [63, 272], ebike: [65, 270], chair: [80, 301] };
const extraSlots = { trail: ['brakes', 'traction'], ebike: ['geometry', 'thermal'], chair: ['brakes', 'motorSplit'] };
for (const [vehicle, slots] of Object.entries(extraSlots)) {
  const catalog = shared.prices[vehicle];
  assert.equal(Object.keys(catalog).length, 5, vehicle);
  const oldParts = Object.fromEntries(Object.entries(catalog).slice(0, 3).map(([slot, options]) => [slot, Object.keys(options).find(part => part !== 'stock' && !shared.illegalParts.has(part))]));
  const restored = game.normalizeVehicleParts(vehicle, oldParts);
  assert.deepEqual(restored, { ...oldParts, [slots[0]]: 'stock', [slots[1]]: 'stock' });
  assert.deepEqual(game.buildVehicleTuning(vehicle, oldParts), game.buildVehicleTuning(vehicle, restored));
  const legalTotals = Object.values(catalog).reduce((totals, options) =>
    totals.flatMap(total => Object.entries(options).filter(([part]) => !shared.illegalParts.has(part))
      .map(([, price]) => total + price)), [0]);
  assert.equal(legalTotals.length, 432, vehicle);
  assert.deepEqual([400, 700].map(budget => legalTotals.filter(total => total <= budget).length), poweredBudgetCounts[vehicle]);
}

for (const [vehicle, budget, parts, alternative, over] of [
  ['trail', '400', { tyres: 'road', traction: 'longDrive' }, { traction: 'quickEngage' }, 60],
  ['ebike', '700', { tyres: 'grip', motor: 'standard', brakes: 'combo', thermal: 'regenTuning' }, { thermal: 'quickCooling' }, 10],
  ['chair', '400', { brakes: 'progressive', motorSplit: 'sustained' }, { brakes: 'power' }, 40],
]) {
  const room = { vehicleRule: vehicle, budget };
  assert.equal(roomBuildProblem(room, { tuning: parts }), '超预算 ¥' + over);
  assert.equal(roomBuildProblem(room, { tuning: { ...parts, ...alternative } }), '');
}

for (const [motor, roadKph] of [['stock', 25], ['standard', 45], ['torque', 44], ['smooth', 44.5]]) {
  const tuning = game.buildVehicleTuning('ebike', { motor });
  assert.ok(Math.abs(tuning.roadSpeed * 3.6 - roadKph) < 1e-9, `e-bike ${motor} nominal limit`);
}
const smooth = game.buildVehicleTuning('ebike', { motor: 'smooth' });
const standard = game.buildVehicleTuning('ebike', { motor: 'standard' });
assert.ok(smooth.roadGrip > standard.roadGrip && smooth.brakeTurnLoss < standard.brakeTurnLoss);
assert.ok(game.wetGripScale(smooth, .78) > game.wetGripScale(standard, .78));
assert.ok(game.wetBrakeScale(smooth, .82) > game.wetBrakeScale(standard, .82));
for (const gears of ['stock', 'long', 'short']) {
  const [slick, race, stock, offroad] = ['usedSlick', 'race', 'stock', 'traction']
    .map(tyre => game.bicycleGravelSpeed(game.buildBike(tyre, gears)));
  assert.ok(slick < race && race < stock && stock < offroad, gears + ' gravel tyre order');
  assert.ok(stock >= offroad * .90 && stock < offroad * .95, gears + ' competitive but distinct stock gravel speed');
}

game.setActiveCampus('szu');
game.buildRidingScene('szu');
const query = game.createWorldQuery('szu');
const event = game.coursesByCampus.szu[0];
const prices = shared.prices.bike.tyres;
const originalPrice = prices.race;
const prefs = game.getPreferences();
const previousRoom = game.worldState.onlineRoom;
game.setPreferences({ ...prefs, soloBudget: '400' });
try {
  prices.race = 401;
  const trial = new game.TimeTrial(event, game.buildBike('race'));
  assert.equal(game.soloBudget(trial).over, 1);
  assert.equal(trial.start(), false);
  assert.equal(roomBuildProblem({ vehicleRule: 'bike', budget: '400' }, { bike: trial.bike }), '超预算 ¥1');
  prices.race = 400;
  assert.equal(game.soloBudget(trial).over, 0);
  assert.equal(roomBuildProblem({ vehicleRule: 'bike', budget: '400' }, { bike: trial.bike }), '');
  for (const [state, expectedLimit] of [
    [{budget:'open'}, null], [{budget:'700', tuning:{budget:300}}, 300],
    [{phase:'race', budget:'700', round:{budget:350}}, 350],
  ]) {
    game.worldState.onlineRoom = {state};
    const {limit, over} = game.workshopBudget(trial);
    assert.equal(limit, expectedLimit);
    assert.equal(over, expectedLimit === null ? 0 : 400 - expectedLimit);
    assert.equal(game.soloBudget(trial).limit, 400);
  }
} finally {
  game.worldState.onlineRoom = previousRoom;
  prices.race = originalPrice;
  game.setPreferences(prefs);
}

const part = game.tyreChoices.traction;
const originalGrip = part.grip;
const site = game.rainPuddleSites('szu')[0];
game.setActiveWeather('rain');
try {
  const checkWetGrip = () => {
    const bike = game.buildBike('traction', 'stock', 'control', 'agile');
    assert.equal(bike.roadGrip, game.bicycleBase.roadGrip * part.grip * game.frameChoices.agile.grip);
    const rider = game.makeCyclist(event, bike, 'bike', null, query);
    Object.assign(rider, { position: [site.x, query.rideElevation(site.x, site.z) + game.ROAD_Y, site.z], speed: 8 });
    game.moveCyclist(rider, { gas: false, brake: true, left: false, right: true, sprint: false },
      game.PHYSICS_STEP, false, null, null, [], query);
    assert.equal(rider.inPuddle, true);
    const wet = game.mix(game.weatherTraction.rain.gripScale, 1, part.wetMitigate);
    const trailSpan = rider.brake > corneringPhysics.trailBrakeMin && rider.brake <= corneringPhysics.trailBrakeMax
      ? (rider.brake <= corneringPhysics.trailBrakePeak
        ? (rider.brake - corneringPhysics.trailBrakeMin) / (corneringPhysics.trailBrakePeak - corneringPhysics.trailBrakeMin)
        : (corneringPhysics.trailBrakeMax - rider.brake) / (corneringPhysics.trailBrakeMax - corneringPhysics.trailBrakePeak))
      : 0;
    const trailGripBoost = 1 + Math.max(0, Math.min(1, trailSpan)) * corneringPhysics.trailTurnInBonus;
    const puddleScale = game.mix(1, game.mix(game.surfacePhysics.puddle.gripScale, 1, part.puddleMitigate), rider.puddleDepth);
    const baseGrip = bike.roadGrip * wet * trailGripBoost * (1 - bike.brakeTurnLoss * rider.brake) * puddleScale;
    const wetBrake = game.mix(game.weatherTraction.rain.brakeScale, 1, bike.wetBrakeMitigate ?? 0);
    const turnSpeed = Math.max(2.75, rider.speed);
    const longDemand = Math.max(0, Math.min(1, rider.brake * (.95 - .25 * (bike.wetBrakeMitigate ?? 0))));
    const combinedLoad = Math.hypot(longDemand * .78, Math.min(1.35, Math.abs(rider.steering * game.mix(.55, 1, Math.min(1, rider.speed / 2.1)) * game.mix(1.78, 1.36, Math.min(1, rider.speed / 14.5))) / (baseGrip / turnSpeed)));
    const combinedExcess = Math.max(0, combinedLoad - corneringPhysics.wetCombinedStart);
    const wetCircleGrip = 1 - Math.max(0, Math.min(.35, combinedExcess * corneringPhysics.wetCombinedGripLoss));
    const grip = baseGrip * wetCircleGrip;
    assert.ok(Math.abs(rider.gripLoad - Math.abs(rider.yawRate) * rider.speed / grip) < 1e-12);
    assert.ok(puddleScale > game.surfacePhysics.puddle.gripScale && wetBrake > 0);
    return grip;
  };
  const before = checkWetGrip();
  part.grip += .1;
  assert.ok(checkWetGrip() > before);
} finally {
  part.grip = originalGrip;
  game.setActiveWeather('day');
}

const rocketRoad = {
  campus: 'szu',
  courseGround: () => [100_000, game.ROAD_Y, 100_000],
  riderGrade: () => 0,
  rideElevation: () => 0,
  safeToRide: () => true,
  waterHazardAt: () => false,
  cliffHazardAt: () => false,
  surfaceKindAt: () => 'paved',
  courseSurfaceKind: () => 'paved',
};
const cruise = { gas: true, brake: false, left: false, right: true, sprint: false };
const skillPressed = { ...cruise, sprint: true };
const stepRocketRoad = (rider, input) =>
  game.moveCyclist(rider, input, game.PHYSICS_STEP, false, null, null, [], rocketRoad);
const framesFor = seconds => Math.round(seconds / game.PHYSICS_STEP);
function tunedRider(vehicle, parts, speed = 6) {
  const rider = game.makeCyclist(event, game.stockBike, vehicle, game.buildVehicleTuning(vehicle, parts), rocketRoad);
  rider.speed = speed;
  return rider;
}

function trailBoost(traction, speed = 12) {
  const rider = tunedRider('trail', { traction }, speed);
  rider.gripLoad = 0;
  game.updateVehicleSkill(rider, skillPressed, game.PHYSICS_STEP, true);
  assert.equal(rider.skill, '降档增压');
  return rider;
}

for (const traction of ['stock','quickEngage','longDrive']) {
  const rider = trailBoost(traction);
  for (let i=0; i<framesFor(5) && rider.skill; i++) game.updateVehicleSkill(rider,skillPressed,game.PHYSICS_STEP);
  assert.equal(rider.boostLocked,true);
  game.updateVehicleSkill(rider,cruise,game.PHYSICS_STEP);
  for (let i=0; i<framesFor(7); i++) {
    if(i===120) rider.tuning = game.buildVehicleTuning('trail', {traction:'stock'});
    game.updateVehicleSkill(rider,{...skillPressed,brake:i<40},game.PHYSICS_STEP,i>=80);
    assert.equal(rider.skill,'');
  }
  assert.equal(rider.boostBonus,0);
  game.updateVehicleSkill(rider,cruise,game.PHYSICS_STEP);
  game.updateVehicleSkill(rider,skillPressed,game.PHYSICS_STEP);
  assert.equal(rider.skill,'降档增压');
}

const stockTrail = trailBoost('stock');
const quickTrail = trailBoost('quickEngage');
const longTrail = trailBoost('longDrive');
assert.ok(quickTrail.skillForce > stockTrail.skillForce && stockTrail.skillForce > longTrail.skillForce);
assert.ok(quickTrail.energy < stockTrail.energy && stockTrail.energy < longTrail.energy);
const highLeanTrail = tunedRider('trail', { traction: 'stock' }, 12);
highLeanTrail.gripLoad = .82;
game.updateVehicleSkill(highLeanTrail, skillPressed, game.PHYSICS_STEP, true);
assert.ok(highLeanTrail.powerSlip > 0 && highLeanTrail.skillForce < stockTrail.skillForce,
  'High lateral load constrains downshift boost torque and adds recoverable power slip');
longTrail.tuning = quickTrail.tuning;
game.updateVehicleSkill(longTrail, cruise, game.PHYSICS_STEP, true);
assert.equal(longTrail.boostBonus, 0, 'swapping a free-ride part ends the previous boost bonus');
assert.equal(longTrail.skillForce, 1);

// Off-road tyres exchange dry road grip for gravel speed and wet/puddle stability.
for (const [vehicle, slot, offroadPart] of [
  ['bike', 'tyres', 'traction'],
  ['trail', 'tyres', 'mud'],
  ['ebike', 'tyres', 'grip'],
  ['chair', 'wheels', 'outdoor'],
]) {
  const stockTuned = vehicle === 'bike' ? game.stockBike : game.buildVehicleTuning(vehicle, {});
  const offroadTuned = vehicle === 'bike'
    ? game.buildBike(offroadPart)
    : game.buildVehicleTuning(vehicle, { [slot]: offroadPart });
  const nominalRoad = vehicle === 'bike'
    ? offroadTuned.roadSpeed / game.tyreChoices[offroadPart].road
    : offroadTuned.roadSpeed / .99;
  const gravelTop = vehicle === 'bike' ? game.bicycleGravelSpeed(offroadTuned) : offroadTuned.gravelSpeed;
  assert.ok(Math.abs(gravelTop / nominalRoad - .94) < 1e-6, `${vehicle}/${offroadPart} gravel top speed is 94% of nominal paved`);
  const stockGravel = vehicle === 'bike' ? game.bicycleGravelSpeed(stockTuned) : stockTuned.gravelSpeed;
  assert.ok(gravelTop > stockGravel, `${vehicle}/${offroadPart} outperforms stock on gravel`);
  const wetGrip = build => build.roadGrip * game.wetGripScale(build, game.weatherTraction.rain.gripScale);
  assert.ok(offroadTuned.roadGrip < stockTuned.roadGrip && wetGrip(offroadTuned) > wetGrip(stockTuned));
  assert.ok(offroadTuned.grassGrip > stockTuned.grassGrip && offroadTuned.offroadRecoveryScale > stockTuned.offroadRecoveryScale);
  assert.equal(offroadTuned.wetMitigate, .55);
  assert.equal(offroadTuned.puddleMitigate, .55);
  const glueBuilds = vehicle === 'bike'
    ? [game.buildBike('glue'), game.buildBike('glue', 'long', 'stock', 'aero')]
    : Object.keys(shared.prices[vehicle].motor ?? shared.prices[vehicle].gears).map(key =>
      game.buildVehicleTuning(vehicle, { [slot]: 'glue', [vehicle === 'trail' ? 'gears' : 'motor']: key }));
  for (const build of glueBuilds) {
    assert.ok(build.illegal && build.magicGrip && build.grassGrip > offroadTuned.grassGrip);
    assert.ok(Math.abs(build.grassSpeed / build.roadSpeed - .88) < 1e-9, vehicle + ' glue follows the tuned paved limit');
  }
}
assert.ok(game.buildBike('race').roadGrip > game.buildBike('usedSlick').roadGrip);
assert.ok(game.frameChoices.agile.force > game.frameChoices.usedFrame.force);
for (const [vehicle, slot] of [['trail', 'suspension'], ['chair', 'caster']]) {
  const stock = game.buildVehicleTuning(vehicle, {});
  const used = game.buildVehicleTuning(vehicle, { [slot]: 'usedFrame' });
  assert.ok(used.force > stock.force && used.roadGrip < stock.roadGrip);
}
const cruiseChair = game.buildVehicleTuning('chair', { motor: 'cruise' });
const stockChair = game.buildVehicleTuning('chair', {});
assert.ok(cruiseChair.force < stockChair.force && cruiseChair.highForce > stockChair.highForce && cruiseChair.rolling < stockChair.rolling);
const stackedOffroadTrail = game.buildVehicleTuning('trail', { tyres: 'mud', suspension: 'soft' });
assert.equal(stackedOffroadTrail.landingStability, .30, 'Combined mud + soft landing stability is capped at 0.30');
assert.equal(game.rainPuddleSites('shunde2').length, 5, 'shunde2 defines 5 puddle sites on wide paved road');

function overheatEbike(thermal) {
  const rider = tunedRider('ebike', { motor: 'standard', thermal });
  let frames = 0;
  while (frames < framesFor(5) && !(rider.overheat > 0)) {
    game.updateVehicleSkill(rider, skillPressed, game.PHYSICS_STEP);
    frames++;
  }
  assert.ok(rider.overheat > 0);
  return { frames, overheat: rider.overheat };
}

const stockHeat = overheatEbike('stock');
const quickHeat = overheatEbike('quickCooling');
assert.ok(quickHeat.frames < stockHeat.frames && quickHeat.overheat < stockHeat.overheat);
const stockEbike = tunedRider('ebike', { motor: 'standard' });
const regenEbike = tunedRider('ebike', { motor: 'standard', thermal: 'regenTuning' });
for (const rider of [stockEbike, regenEbike]) game.updateVehicleSkill(rider, skillPressed, game.PHYSICS_STEP);
assert.ok(regenEbike.skillForce < stockEbike.skillForce);
for (const rider of [stockEbike, regenEbike]) {
  rider.energy = .5;
  game.updateVehicleSkill(rider, { ...cruise, gas: false }, game.PHYSICS_STEP);
}
assert.ok(regenEbike.energy > stockEbike.energy);

const hillChair = tunedRider('chair', { motor: 'climb', motorSplit: 'hillPulse' }, 1);
const sustainedChair = tunedRider('chair', { motor: 'climb', motorSplit: 'sustained' }, 1);
for (const rider of [hillChair, sustainedChair]) stepRocketRoad(rider, skillPressed);
assert.ok(hillChair.speed > sustainedChair.speed);
for (const rider of [hillChair, sustainedChair]) {
  rider.energy = .5;
  stepRocketRoad(rider, cruise);
}
assert.ok(sustainedChair.energy > hillChair.energy);

const shortEbike = tunedRider('ebike', { motor: 'standard', geometry: 'shortWheelbase' }, 2);
const stableEbike = tunedRider('ebike', { motor: 'standard', geometry: 'stableWheelbase' }, 2);
for (const rider of [shortEbike, stableEbike]) stepRocketRoad(rider, cruise);
assert.ok(shortEbike.steering > stableEbike.steering, 'short wheelbase responds more quickly at low speed');
for (const rider of [shortEbike, stableEbike]) {
  rider.speed = 12;
  rider.steering = 1;
  rider.yawRate = 0;
  stepRocketRoad(rider, cruise);
}
assert.ok(stableEbike.yawRate > shortEbike.yawRate, 'stable geometry grips better at high speed');

for (const [vehicle, chassis, straightBrake, cornerBrake] of [
  ['trail', { suspension: 'stiff' }, 'frontDisc', 'linked'],
  ['chair', { caster: 'steady' }, 'power', 'progressive'],
]) {
  const straight = game.buildVehicleTuning(vehicle, { ...chassis, brakes: straightBrake });
  const corner = game.buildVehicleTuning(vehicle, { ...chassis, brakes: cornerBrake });
  assert.ok(straight.brakePower > corner.brakePower && corner.brakeTurnLoss < straight.brakeTurnLoss);
  assert.ok(straight.brakePower < 1.20, vehicle + ' stacked straight-line brake force');
}

const rocketNativeSkill = { trail: ['traction', 'quickEngage'], ebike: ['thermal', 'regenTuning'], chair: ['motorSplit', 'hillPulse'] };

assert.deepEqual(game.skillPhysics.rocket, { boostTime: 2, cooldownTime: 8, force: 1.45, limit: 1.25 });

for (const [vehicle, slot] of [['trail', 'gears'], ['ebike', 'motor'], ['chair', 'motor']]) {
  assert.equal(shared.prices[vehicle][slot].rocket, 400);
  assert.equal(shared.prices[vehicle][slot].capacitor, 360);
  const [skillSlot, skillOption] = rocketNativeSkill[vehicle];
  const tuning = game.buildVehicleTuning(vehicle, { [slot]: 'rocket', [skillSlot]: skillOption });
  assert.ok(tuning.skillTuning, vehicle + ' tests rocket with a native skill part installed');
  const baseTuning = game.buildVehicleTuning(vehicle, vehicle === 'ebike' ? { motor: 'capacitor' } : {});
  for (const property of ['roadSpeed', 'grassSpeed', 'force', 'highForce']) {
    assert.equal(tuning[property], baseTuning[property], `${vehicle} rocket cruise ${property}`);
  }

  const rocket = game.makeCyclist(event, game.stockBike, vehicle, tuning, rocketRoad);
  const baseline = game.makeCyclist(event, game.stockBike, vehicle, baseTuning, rocketRoad);
  rocket.speed = baseline.speed = 6;
  stepRocketRoad(baseline, cruise);
  stepRocketRoad(rocket, cruise);
  assert.equal(rocket.speed, baseline.speed, `${vehicle} acceleration without skill`);
  assert.equal(rocket.yawRate, baseline.yawRate, `${vehicle} native steering without skill`);

  if (vehicle === 'ebike') {
    stepRocketRoad(baseline, skillPressed);
    assert.equal(baseline.skill, '超频', 'capacitor keeps the native e-bike skill');
    assert.equal(baseline.skillLimit, 1.18);
  }

  stepRocketRoad(rocket, { ...skillPressed, gas: false });
  assert.equal(rocket.skillForce, 1, `${vehicle} requires throttle to launch`);
  stepRocketRoad(rocket, cruise);
  stepRocketRoad(rocket, skillPressed);
  assert.equal(rocket.skill, '火箭爆发', vehicle);
  assert.equal(rocket.skillForce, 1.45, vehicle);
  assert.equal(rocket.skillLimit, 1.25, vehicle);
  stepRocketRoad(rocket, cruise);
  assert.equal(rocket.skillForce, 1.45, `${vehicle} boost survives key release`);

  let boostFrames = 2;
  for (let frame = 2; frame < framesFor(10.125); frame++) {
    // Release and re-press during cooldown, then keep holding past the ready time.
    stepRocketRoad(rocket, frame === framesFor(9.875) ? cruise : skillPressed);
    if (rocket.skill === '火箭爆发') boostFrames++;
  }
  assert.ok(Math.abs(boostFrames - framesFor(2)) <= 1, `${vehicle} burst lasted ${boostFrames} frames`);
  assert.equal(rocket.skillForce, 1, `${vehicle} held key does not re-trigger`);
  assert.equal(rocket.skillLimit, 1, `${vehicle} returns to its cruise limit`);
  stepRocketRoad(rocket, cruise);
  stepRocketRoad(rocket, skillPressed);
  assert.equal(rocket.skillForce, 1.45, `${vehicle} can launch again after cooldown`);
}

{
  const trial = new game.TimeTrial(event,game.stockBike,'trail',query);
  assert.notEqual(trial.start(),false);
  while(trial.phase==='count') trial.step(cruise);
  trial.rider.speed=7;
  for(let i=0;i<framesFor(9);i++) game.updateVehicleSkill(trial.rider,skillPressed,game.PHYSICS_STEP);
  assert.ok(trial.rider.boostLocked && trial.rider.energy===1);
  assert.ok(trial.rejoin());
  trial.rider.speed=7;
  game.updateVehicleSkill(trial.rider,skillPressed,game.PHYSICS_STEP);
  assert.equal(trial.rider.skill,'','rescue cannot rearm an exhausted, still held boost');
}
const originalTunings = game.worldState.vehicleTunings;
game.worldState.vehicleTunings = { ...originalTunings, trail: { gears: 'rocket' } };
try {
  const trial = new game.TimeTrial(event, game.stockBike, 'trail', query);
  assert.notEqual(trial.start(), false);
  assert.equal(trial.phase, 'count');
  for (let frame = 0; frame < game.COUNTDOWN_TICKS; frame++) trial.step(skillPressed);
  assert.equal(trial.phase, 'race');
  trial.step(skillPressed);
  assert.equal(trial.rider.skillForce, 1, 'holding the rocket key through countdown does not start its boost');
  trial.step(cruise);
  trial.step(skillPressed);
  assert.equal(trial.rider.skillForce, 1.45);
  const remaining = trial.rider.rocketTime;
  assert.ok(trial.rejoin());
  assert.equal(trial.rider.rocketTime, remaining, 'rejoin preserves the rocket timer');
  assert.equal(trial.rider.skillHeld, true, 'rejoin preserves the pressed skill key');
} finally {
  game.worldState.vehicleTunings = originalTunings;
}

const stored = new Map();
game.setStorage({ getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value) });
let saves = 0;
game.worldState.hooks.scheduleSave = () => saves++;
const illegal = new game.TimeTrial(event, game.buildBike('glue', 'stock', 'stock', 'gravity', 'rocket'));
illegal.start();
assert.equal(illegal.phase, 'count');
illegal.finishAt(55_000);
assert.equal(illegal.lastRun.unranked, true);
assert.equal(illegal.record, false);
assert.equal(illegal.sessionRecords.size, 0);
assert.equal(stored.size, 0);
assert.equal(saves, 0);
assert.equal(game.trialMedal(illegal), '');
assert.throws(() => game.makeGhostFile(event, illegal.lastRun, { name: 'QA', paint: 'classic' }), /官方影子/);

assert.ok(LOADOUT_KEY.startsWith('szu-litchi-'), 'loadout storage key participates in local/desktop save sync');
for (const vehicle of ['bike', 'ebike', 'chair', 'trail']) {
  const defaults = defaultVehicleLoadouts(vehicle);
  assert.equal(defaults.length, 4, `${vehicle} provides 4 default loadout slots`);
  for (const slot of defaults) {
    assert.equal(slot.customName, false);
    assert.equal(loadoutBudgetSummary(vehicle, slot).illegal, false, `${vehicle} default loadout "${slot.name}" is legal`);
  }
}
assert.equal(sanitizeLoadoutName(' \u202e雨天碎石长距离爬坡测试超长名称123 ', '兜底'), '雨天碎石长距离爬坡测试超长名称1');
assert.equal(sanitizeLoadoutName('   ', '兜底'), '兜底');

const loadoutStore = new Map();
const previousStorage = game.getStorage();
const previousSaveHook = game.worldState.hooks.scheduleSave;
let loadoutSaveCount = 0;
game.setStorage({
  getItem: key => loadoutStore.get(key) ?? null,
  setItem: (key, value) => loadoutStore.set(key, value),
});
game.worldState.hooks.scheduleSave = () => loadoutSaveCount++;
try {
  loadoutStore.set(LOADOUT_KEY, '{corrupt');
  const recovered = readLoadoutLibrary();
  assert.equal(recovered.bike.length, 4);
  assert.equal(recovered.ebike.length, 4);

  const customBike = game.buildBike('traction', 'short', 'control', 'agile', 'endurance');
  const bikeProfile = { paint: 'red', look: { category: 'gravel', rim: 'spokes', sidewall: 'tan', accessory: 'bottle', trim: 'brown' } };
  const capturedBike = captureLoadoutSlot('bike', {
    name: '栖霭湖碎石方案',
    defaultName: recovered.bike[1].name,
    templateName: recovered.bike[1].name,
    bike: customBike,
    driverProfile: bikeProfile,
  });
  assert.equal(capturedBike.customName, true);
  assert.equal(matchesLoadoutSlot('bike', capturedBike, { bike: customBike, driverProfile: bikeProfile }), true);
  assert.equal(matchesLoadoutSlot('bike', capturedBike, { bike: customBike, driverProfile: { ...bikeProfile, paint: 'bay' } }), false);

  const customEbike = { tyres: 'grip', motor: 'torque', brakes: 'combo', geometry: 'stableWheelbase', thermal: 'regenTuning' };
  const capturedEbike = captureLoadoutSlot('ebike', {
    name: '暴雨电自爬坡',
    defaultName: recovered.ebike[0].name,
    templateName: recovered.ebike[0].name,
    tuning: customEbike,
  });
  const updated = {
    ...recovered,
    bike: recovered.bike.map((slot, index) => index === 1 ? capturedBike : slot),
    ebike: recovered.ebike.map((slot, index) => index === 0 ? capturedEbike : slot),
  };
  storeLoadoutLibrary(updated);
  assert.equal(loadoutSaveCount, 1);

  const reloaded = readLoadoutLibrary();
  assert.equal(findMatchingLoadoutIndex('bike', reloaded.bike, { bike: customBike, driverProfile: bikeProfile }), 1);
  assert.equal(findMatchingLoadoutIndex('bike', reloaded.bike, { bike: game.stockBike, driverProfile: { paint: 'shared', look: reloaded.bike[3].look } }), 3);
  assert.equal(findMatchingLoadoutIndex('ebike', reloaded.ebike, { tuning: customEbike }), 0);
  assert.equal(reloaded.ebike[0].name, '暴雨电自爬坡');
  assert.ok(loadoutBudgetSummary('ebike', reloaded.ebike[0]).total > 0);
  assert.equal(normalizeLoadoutLibrary({ trail: [{ name: 'bad', parts: { tyres: 'nope' } }] }).trail[0].parts.tyres, 'stock');
} finally {
  game.setStorage(previousStorage);
  game.worldState.hooks.scheduleSave = previousSaveHook;
}

if (!process.argv.includes('--rules-only')) verifyRiderSkins();
for (const [name, caption] of displayNames) {
  assert.equal(translate(name), caption);
  assert.doesNotMatch(caption, /·/);
}
assert.equal(translate('深圳大学 · 粤海校区'), '深圳大学粤海校区');
assert.equal(translate('华南 · 栖霭湖山道'), '栖霭湖山道');
assert.equal(translate('用户自定义地点'), '用户自定义地点');
for (const [key, value] of Object.entries(englishText)) {
  assert.deepEqual(value.match(/\{\d+\}/g)?.sort() ?? [], key.match(/\{\d+\}/g)?.sort() ?? [], key);
}

for (const key of [
  '此页不能连 HTTP 地址。请向房主索取 HTTPS 地址，或用桌面版「启动游戏.bat」。',
  '连接联机服务超时，请检查房主是否在线、防火墙放行或代理设置。',
  '无法连接本机联机服务。请通过「启动游戏.bat」重启游戏，并检查代理是否绕过 127.0.0.1 或防火墙是否放行。',
  '无法连接房主地址，请确认房主已开房、IP/端口正确，且未被防火墙或代理拦截。',
  '网页版不能建房。用桌面版「启动游戏.bat」建房，或填 HTTPS 房主地址加入。',
  '离线网页模式无法在本机建房。请下载内置 Node.js 的 Windows 完整版并通过「启动游戏.bat」打开（或安装 Node.js 22+）。',
  '当前为离线网页模式，无法在本机建房。请通过「启动游戏.bat」打开游戏（Windows 完整版已内置 Node.js，或自备 Node.js 22+）；若要加入好友，请填入房主 IP 和房间码。',
]) {
  assert.equal(typeof englishText[key], 'string', `Missing English translation: ${key}`);
  assert.ok(englishText[key].trim().length > 0, `Empty English translation: ${key}`);
}

console.log('Shared four-vehicle part catalogs, solo/room prices, wet/puddle grip, five-slot trade-offs, powered skill and rocket timing, unranked isolation and translation checks passed.');
