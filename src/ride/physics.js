import {
  CITY_ASPHALT, TAU, clamp, headingVector, mix, scale,
} from '../core/math.js';
import { flyoverClearance, trafficRules } from '../data/traffic.js';
import { draftingRules } from '../data/race.js';
import { advanceDraft, findWake } from './drafting.js';
import { capturePhysicsStep, sampleOnlineRiders, selectedVehicleParts, vehicleCollisionEnabled } from './live-physics-context.js';
import { rainPuddleAt, shelteredWind } from '../world/environment.js';
import { cityVehicles } from '../world/geometry.js';
import { createWorldQuery } from '../world/query.js';
import { commuteDistance } from '../world/commute.js';
import { trafficImpact,advanceTrafficImpact } from './traffic-impact.js';
import { cachedTrafficPosition,trafficCandidates } from '../world/traffic.js';
import { TYRE_RADIUS, WHEEL_TEETH_RATIO } from './models.js';
import { applyBraking, steeringAxis, updateBrakePressure } from './control-state.js';
import { corneringPhysics, rideFeedback, vehicleHandling, wallSlidePhysics } from '../data/ride-controls.js';
import { crossesTerrainStep } from './terrain-transition.js';
import { currentTerrainContact, stepTerrainContact } from './terrain-contact.js';
import { advanceRiderContactDrift, resolveOnlineRiderContacts } from './rider-contact.js';
import { resolveRivalContacts } from './rival-contact.js';
import { bicycleGravelSpeed, buildVehicleTuning, stockBike, wetBrakeScale, wetGripScale } from './vehicles.js';

import { grassSlowdownScale, surfacePhysics, terrainContactRules, terrainStepRules, uphillSpeedScale, windPhysics } from '../data/surfaces.js';
import { rocketSkill, skillPhysics } from '../data/vehicle-skills.js';
import { poweredDefaults } from '../data/vehicles.js';

export { vehicleSkills } from '../data/vehicle-skills.js';
export { vehicleCollisionEnabled } from './live-physics-context.js';

export function updateBicyclePosture(rider, input, grade, dt) {
  const speed = rider.speed, turn = steeringAxis(input) !== 0;
  const braking = input.brake || rider.brake > .2;
  const stand = rider.sprinting && !braking && speed < 9.5 && (grade > .025 || speed < 6.2 || turn);
  const alreadyLow = rider.posture === 'tuck';
  const tuck = rider.paved && !stand && !braking && !turn && Math.abs(rider.steering) < .25 &&
    speed > (alreadyLow ? 8.1 : 9.1) && (grade < -.018 && !input.gas || grade < .022 && (input.gas || rider.sprinting));
  const blend = 1 - Math.exp(-9 * dt);
  rider.posture = stand ? 'stand' : tuck ? 'tuck' : 'seated';
  rider.tuck = mix(rider.tuck ?? 0, tuck ? 1 : 0, blend);
  rider.stand = mix(rider.stand ?? 0, stand ? 1 : 0, blend);
  const ratio = WHEEL_TEETH_RATIO * (rider.bike.gears === 'short' ? .88 : rider.bike.gears === 'long' ? 1.12 : 1);
  const cadence = input.gas && !braking ? 60 * Math.max(0, speed) / (TAU * TYRE_RADIUS * ratio) : 0;
  rider.cadence = mix(rider.cadence ?? 0, cadence, blend);
  rider.pedalPhase = ((rider.pedalPhase ?? 0) - rider.cadence * (TAU / 60) * dt) % TAU;
}

function updateRocketBoost(rider, input, held, dt) {
  const { boostTime, cooldownTime, force, limit } = skillPhysics.rocket;
  let remaining = rider.rocketTime ?? 0;
  if (remaining === 0 && held && !rider.skillHeld && input.gas && !input.brake) {
    remaining = boostTime + cooldownTime;
  }
  // Sample the middle of the physics step to keep floating point error from adding a tick.
  if (remaining - dt / 2 > cooldownTime) {
    rider.skill = rocketSkill.active;
    rider.skillForce = force;
    rider.skillLimit = limit;
  }
  remaining -= dt;
  rider.rocketTime = remaining > dt / 2 ? remaining : 0;
  rider.energy = Math.max(0, 1 - rider.rocketTime / cooldownTime);
}

export function updateVehicleSkill(rider, input, dt, grounded = true) {
  const held = Boolean(input.sprint), speed = Math.max(0, rider.speed);
  rider.skill = '';
  rider.skillForce = rider.skillLimit = rider.skillYaw = 1;
  rider.powerSlip = 0;
  const ebike = skillPhysics.ebike, chair = skillPhysics.chair;
  const tuning = rider.tuning, skillTuning = tuning?.skillTuning;
  const windingDown = rider.vehicle === 'ebike' && speed > ebike.regenSpeed && (!input.gas || input.brake);
  rider.regenDrag = windingDown ? ebike.regenDrag : 0;
  if (rider.vehicle === 'chair') {
    rider.skillYaw = mix(chair.lowSpeedYaw, 1, clamp((speed - chair.yawFadeStart) / chair.yawFadeRange, 0, 1));
  }
  if (rider.vehicle === 'trail') {
    const tractionPart = tuning?.rocketBoost ? 'rocket' : tuning?.parts?.traction ?? 'stock';
    if (rider.tractionPart !== tractionPart) {
      // Changing parts in free ride ends any charge or boost from the previous part.
      if (rider.tractionPart !== undefined) rider.boostBonus = 0;
      rider.tractionPart = tractionPart;
    }
  }
  if (tuning?.rocketBoost) {
    rider.boostBonus = 0;
    updateRocketBoost(rider, input, held, dt);
  } else if (rider.vehicle === 'trail') {
    const skill = skillPhysics.trail;
    if (rider.energy <= skill.minEnergy) rider.boostLocked = true;
    if (!held && rider.energy >= skill.rearmEnergy) rider.boostLocked = false;
    const active = !rider.boostLocked && held && input.gas && !input.brake && grounded && speed >= skill.minSpeed && rider.energy > skill.minEnergy;
    if (active) {
      rider.skill = '降档增压';
      const midFactor = 1 - clamp((speed - skill.midBandStart) / (skill.midBandEnd - skill.midBandStart), 0, 1);
      const rawForce = mix(skill.highForce, skill.midForce * (skillTuning?.midForce ?? 1), midFactor);
      const latLoad = clamp(rider.gripLoad ?? 0, 0, 1.2);
      const tractionAvail = 1 - clamp((latLoad - skill.lateralLoadStart) / (skill.lateralLoadFull - skill.lateralLoadStart), 0, 1);
      rider.skillForce = mix(1, rawForce, tractionAvail);
      rider.powerSlip = (1 - tractionAvail) * skill.powerSlipMax * (skillTuning?.slipScale ?? 1);
      rider.boostBonus = skill.boostLimitBonus;
      rider.energy -= skill.drain * (skillTuning?.drain ?? 1) * dt;
      if (rider.energy <= skill.minEnergy) rider.boostLocked = true;
    } else {
      rider.boostBonus = Math.max(0, (rider.boostBonus ?? 0) - skill.boostDecayRate * dt);
      rider.energy += skill.recovery * (skillTuning?.recovery ?? 1) * dt;
    }
  } else if (rider.vehicle === 'ebike') {
    const skill = ebike;
    rider.overheat = Math.max(0, (rider.overheat ?? 0) - dt);
    if (!held) rider.overclockLocked = false;
    if (held && input.gas && !input.brake && !rider.overclockLocked && rider.overheat === 0 && rider.energy > skill.minEnergy) {
      rider.skill = '超频'; rider.skillForce = rider.skillLimit = skill.forceAndLimit * (skillTuning?.forceAndLimit ?? 1);
      rider.energy -= skill.drain * dt * (skillTuning?.drain ?? 1);
      if (rider.energy <= skill.minEnergy) {
        rider.energy = 0; rider.overheat = skill.overheatTime * (skillTuning?.overheatTime ?? 1); rider.overclockLocked = true;
      }
    } else {
      const recovery = windingDown ? skill.regenRecovery * (skillTuning?.regenRecovery ?? 1) : held ? skill.heldRecovery : skill.recovery;
      rider.energy += recovery * dt;
      if (rider.overheat > 0) {
        rider.skill = '过热保护'; rider.skillForce = skill.overheatForce; rider.skillLimit = skill.overheatLimit;
      } else if (windingDown) rider.skill = '动能回收';
    }
  } else {
    const skill = chair;
    if (held && input.gas && !input.brake && rider.energy > skill.minEnergy) {
      rider.skill = '双电机爆发';
      const lowSpeedForce = skill.lowSpeedForce * (skillTuning?.lowSpeedForce ?? 1);
      rider.skillForce = mix(lowSpeedForce, skill.highSpeedForce, clamp(speed / skill.forceFadeSpeed, 0, 1));
      rider.skillLimit = skillTuning?.limit ?? skill.limit;
      rider.energy -= skill.drain * dt;
    } else rider.energy += skill.recovery * dt * (skillTuning?.recovery ?? 1);
  }
  rider.skillHeld = held;
  rider.energy = clamp(rider.energy, 0, 1);
}

/** @param {ReturnType<typeof createWorldQuery>|null} [worldQuery]
 * @param {ReturnType<typeof buildVehicleTuning>|null} [tuning] */
export function makeCyclist(event, bike = stockBike, vehicle = 'bike', tuning = null, worldQuery = null) {
  const activeTuning = vehicle === 'bike'
    ? null
    : (tuning ?? buildVehicleTuning(vehicle, selectedVehicleParts(vehicle)));
  const query = worldQuery ?? createWorldQuery(event.campus ?? 'szu', event.mapRevision);
  const position = query.courseGround(event, event.spawn);
  const surfaceKind = query.courseSurfaceKind(event, position);
  return {
    bike, tuning: activeTuning, vehicle, position, heading: event.heading, speed: 0, steering: 0, travel: 0, paved: surfaceKind === 'paved',
    energy: 1, sprinting: false, sprintLocked: false, throttle: 0, brake: 0, yawRate: 0, lean: 0, slip: 0,
    stationaryBrake: 0, surfaceKind, hazard: null, drafting: false,
    lastRoadSurface: surfaceKind, offroadTime: 0, offroadDist: 0, pavedStableTime: 0,
    puddleDepth: 0, landingRecovery: 0, powerSlip: 0, boostBonus: 0, boostLocked: false,
  };
}

export function riderCollisionRadius(vehicle) {
  return vehicle === 'chair' ? .54 : vehicle === 'trail' ? .52 : .46;
}

function collisionState(rider) {
  if (rider.collisionState) return rider.collisionState;
  const state = {
    vehicleUntil: new WeakMap(),
    bumper: null,
    blockedSince: null,
    globalUntil: -Infinity,
    wallUntil: -Infinity,
  };
  Object.defineProperty(rider, 'collisionState', { value: state, writable: true, configurable: true });
  return state;
}

function collisionTime(trafficClock, now) {
  return Number.isFinite(trafficClock) ? trafficClock * 1000 : now;
}

export function resolveVehicleCollisions(rider, x, z, y, trafficClock, mayRide, actors = cityVehicles, worldQuery = null,
  collision = vehicleCollisionEnabled(), onlinePoses = undefined, now = performance.now(), onRivalContact = rider.onRivalContact,
  sendOnlineRiderContact = undefined) {
  if (!collision) return [x, z, false];
  const query = worldQuery ?? createWorldQuery();
  const r = riderCollisionRadius(rider.vehicle);
  const rules = trafficRules.collision;
  const state = collisionState(rider);
  const timeline = collisionTime(trafficClock, now);
  const previousX = Number.isFinite(rider.position?.[0]) ? rider.position[0] : x;
  const previousZ = Number.isFinite(rider.position?.[2]) ? rider.position[2] : z;
  let hit = false, blocked = false, penalized = false;

  const resolvePoint = (candidateX, candidateZ, overlaps) => {
    if (mayRide(candidateX, candidateZ) && !overlaps(candidateX, candidateZ)) {
      return [candidateX, candidateZ, false];
    }
    if (mayRide(previousX, previousZ)) return [previousX, previousZ, true];
    return [x, z, true];
  };

  const trafficOverlap = (van, pose, px, pz) => {
    const { frame, point: vp } = pose;
    const fx = frame.f[0] * van.direction, fz = frame.f[2] * van.direction;
    const rx = -fz, rz = fx;
    const dx = px - vp[0], dz = pz - vp[2];
    const lf = dx * fx + dz * fz, lr = dx * rx + dz * rz;
    return Math.abs(lf) < (van.halfL ?? 2.15) + r && Math.abs(lr) < (van.halfW ?? .92) + r;
  };

  if (trafficClock !== null) {
    for (const van of trafficCandidates(actors,trafficClock,x,z,10)) {
      const pose = cachedTrafficPosition(van, trafficClock);
      if (!pose || pose.entering || pose.opacity < (van.collisionOpacity ?? 0)) continue;
      const { frame, point: vp } = pose;
      if (Math.abs(vp[0] - x) > 10 || Math.abs(vp[2] - z) > 10) continue;
      if (Math.abs((query.trafficElevation??query.rideElevation)(vp[0],vp[2],frame.f)-y)>2.2) continue;
      const fx = frame.f[0] * van.direction, fz = frame.f[2] * van.direction, rx = -fz, rz = fx;
      const dx = x - vp[0], dz = z - vp[2], lf = dx * fx + dz * fz, lr = dx * rx + dz * rz;
      const ex = (van.halfL ?? 2.15) + r, ez = (van.halfW ?? .92) + r;
      if (Math.abs(lf) < ex && Math.abs(lr) < ez) {
        const penF = ex - Math.abs(lf), penR = ez - Math.abs(lr);
        let nx = x, nz = z;
        let normalX, normalZ;
        if (penR <= penF) {
          const s = lr >= 0 ? 1 : -1;
          normalX = rx * s; normalZ = rz * s;
          nx += normalX * (penR + rules.pushOut); nz += normalZ * (penR + rules.pushOut);
        } else {
          const s = lf >= 0 ? 1 : -1;
          normalX = fx * s; normalZ = fz * s;
          nx += normalX * (penF + rules.pushOut); nz += normalZ * (penF + rules.pushOut);
        }
        const impact=trafficRules.impact;
        const bumper=state.bumper;
        if(lf>0 && penF<penR && van.speed>0) {
          if(bumper?.van!==van || timeline-bumper.last>impact.slideIntervalMs || timeline<bumper.last) {
            state.bumper={van,since:timeline,last:timeline,side:lr<0?-1:1};
          } else {
            // Slide off a sustained front contact. Do not let a shuttle
            // carry a stationary player all the way to its terminal.
            const slide=(side)=>[nx+rx*side*impact.slidePerStep,nz+rz*side*impact.slidePerStep];
            if(timeline-bumper.since>=impact.slideDelayMs) {
              let [sx,sz]=slide(bumper.side);
              if(!mayRide(sx,sz)) {
                bumper.side*=-1;
                [sx,sz]=slide(bumper.side);
              }
              if(mayRide(sx,sz)) {nx=sx;nz=sz;}
            }
            bumper.last=timeline;
          }
        }
        [x, z, blocked] = resolvePoint(nx, nz, (px, pz) => trafficOverlap(van, pose, px, pz));
        const until=state.vehicleUntil.get(van)??-Infinity;
        if(timeline<until) {
          // One sustained push stays one impact, even when a slow rider
          // remains in front of a bus for longer than its immunity window.
          state.vehicleUntil.set(van,timeline+rules.sameVehicleImmunityMs);
        } else if(timeline>=state.globalUntil) {
          const t=impact.probeSeconds;
          let speed=van.speed;
          if(van.timetable) {
            const a=commuteDistance(van,trafficClock-t),b=commuteDistance(van,trafficClock+t);
            if(a!==null && b!==null) speed=Math.abs(b-a)/(2*t);
          }
          const support=currentTerrainContact(rider);
          const deck=query.flyoverAt?.(x,z);
          const room=deck==null || support?.overDeck || deck-y>impact.clearance+impact.maxLift**2/(2*terrainContactRules.gravity);
          const launch=!blocked && room && (!support || support.groundedSupport);
          if(trafficImpact(rider,van,fx*speed,fz*speed,normalX,normalZ,launch)) {
            const airborne=rider.trafficKick.lift>0;
            state.globalUntil=timeline+(airborne?impact.recoveryMs:rules.globalRecoveryMs);
            state.vehicleUntil.set(van,timeline+rules.sameVehicleImmunityMs);
            penalized=true;
          }
        }
        hit = true;
        break;
      }
    }
  }
  const peers = onlinePoses === undefined ? sampleOnlineRiders(now) : onlinePoses;
  if (!hit && peers?.length) return resolveOnlineRiderContacts(rider,x,z,y,peers,mayRide,now,sendOnlineRiderContact);
  if (!hit && rider.rivalPoses?.length) {
    [x, z, hit] = resolveRivalContacts(rider, x, z, y, rider.rivalPoses, mayRide, timeline, onRivalContact);
  }

  if (hit && blocked && Math.hypot(x - previousX, z - previousZ) < rules.minDisplacement) {
    if (state.blockedSince === null) state.blockedSince = timeline;
    if (timeline - state.blockedSince >= rules.unstuckWindowMs) {
      const spot = query.nearestSafeRoad?.(x, z,y);
      const point = spot?.p;
      const clear = point && mayRide(point[0], point[2]) && actors.every(van => {
        const pose = trafficClock === null ? null : cachedTrafficPosition(van, trafficClock);
        return !pose || !trafficOverlap(van, pose, point[0], point[2]);
      });
      if (clear) {
        x = point[0]; z = point[2];
        if (Number.isFinite(spot.heading)) rider.heading = spot.heading;
        rider.speed = 0; rider.yawRate = 0; rider.slip = 0;
        rider.trafficKick=null;
        rider.collisionRecoveryCount = (rider.collisionRecoveryCount ?? 0) + 1;
        state.blockedSince = null;
        state.globalUntil = timeline + rules.globalRecoveryMs;
      }
    }
  } else if (!blocked) {
    state.blockedSince = null;
  }

  if (penalized) {
    rider.collidedAt = now;
    rider.collisionCount = (rider.collisionCount ?? 0) + 1;
  }
  return [x, z, hit];
}

/**
 * @param {import('../world/ride-environment.js').RideWind | null} [wind]
 * @param {number|null} [trafficClock]
 * @param {ReturnType<typeof createWorldQuery>|null} [worldQuery]
 * @param {import('../world/ride-environment.js').RideEnvironment | null} [environment]
 * @param {ReturnType<typeof capturePhysicsStep>} [stepContext]
 */
export function moveCyclist(rider, input, dt, exploring = false, wind = null, trafficClock = null, actors = cityVehicles,
  worldQuery = null, environment = null, stepContext = capturePhysicsStep(environment)) {
  const query = worldQuery ?? createWorldQuery();
  const { weather, onlinePoses, playSound, sendOnlineRiderContact } = stepContext;
  const campus = query.campus;
  const p = rider.position;
  const contact = currentTerrainContact(rider);
  const rearLoaded = contact?.rear ?? true, frontLoaded = contact?.front ?? true;
  const grounded = rearLoaded || frontLoaded;
  const wheelGrip = rearLoaded && frontLoaded ? 1 : terrainContactRules.oneWheelGrip;
  const { vehicle } = rider, cycling = vehicle === 'bike';
  const hadPuddle = rider.inPuddle;
  const bike = cycling ? rider.bike : (rider.tuning ?? buildVehicleTuning(vehicle));
  const deckAt = (px, pz) => query.flyoverAt?.(px, pz) ?? null;
  const onDeck = deckAt(p[0], p[2]), groundBefore = query.rideElevation(p[0], p[2]);
  const followsDeck = onDeck !== null && onDeck - CITY_ASPHALT >= groundBefore &&
    (contact?.overDeck || Math.abs(p[1] - onDeck) <= flyoverClearance.deckTolerance);
  const surfaceKind = contact?.centerSurface ?? query.surfaceKindAt(p[0], p[2], exploring, followsDeck);
  const driveSurface = contact?.rearSurface ?? contact?.frontSurface ?? surfaceKind;
  const turnSurface = contact?.frontSurface ?? driveSurface;
  const paved = driveSurface === 'paved';
  const gravel = driveSurface === 'gravel';
  const poweredOnGravel = gravel && !cycling;
  const { bicycleGravel, grass, paved: road, puddle: puddleRules } = surfacePhysics;
  const { bicycleSprint: sprint } = skillPhysics;
  const { traction: windRules } = windPhysics;
  rider.surfaceKind = surfaceKind;
  rider.paved = surfaceKind === 'paved';
  rider.throttle = mix(rider.throttle, input.gas && !input.brake ? clamp(input.gasPressure ?? 1, 0, 1) : 0, 1 - Math.exp(-12.6 * dt));
  updateBrakePressure(rider, input, dt);

  if (!input.sprint) rider.sprintLocked = false;
  rider.sprinting = rearLoaded && cycling && (paved || gravel || bike.magicGrip) && !input.brake && input.sprint && !rider.sprintLocked && rider.speed > sprint.minSpeed && rider.energy > sprint.minEnergy;
  const rawGrade = !grounded ? 0 : rearLoaded && frontLoaded ? query.riderGrade(p, rider.heading) : Math.tan(contact.pitch);
  const grade = bike.magicGravity && rawGrade > 0 ? rawGrade * skillPhysics.magicUphillGradeScale : rawGrade;
  if (cycling) updateBicyclePosture(rider, input, grade, dt);
  const tuck = cycling ? (rider.tuck ?? 0) : 0, stand = cycling ? (rider.stand ?? 0) : 0;
  if (rider.sprinting) {
    rider.energy = Math.max(0, rider.energy - dt * sprint.drain * (bike.sprintDrain ?? 1) * (1 + sprint.standDrain * stand) * (gravel ? bicycleGravel.sprintDrainScale : 1));
    if (rider.energy <= sprint.minEnergy) rider.sprintLocked = true;
  } else if (cycling) rider.energy = Math.min(1, rider.energy + dt * (rider.drafting ? sprint.draftingRecovery : paved ? sprint.pavedRecovery : gravel ? sprint.gravelRecovery : sprint.grassRecovery) * (bike.sprintRecover ?? 1));
  const handling = vehicleHandling[vehicle] ?? vehicleHandling.bike;
  if (!cycling) updateVehicleSkill(rider, input, dt, grounded);
  if (bike.magicEnergy) rider.energy = Math.min(1, rider.energy + skillPhysics.magicEnergyRecovery * dt);
  const wet = (paved || poweredOnGravel) && weather.wetness > 0;
  const puddle = grounded && !followsDeck && rainPuddleAt(campus, p[0], p[2], weather.rain);
  if (puddle && !rider.inPuddle && rider.speed > puddleRules.splashMinSpeed) playSound?.('splash');
  rider.inPuddle = puddle;
  rider.puddleDepth = clamp((rider.puddleDepth ?? 0) + (puddle ? dt / puddleRules.entryTime : -dt / puddleRules.exitTime), 0, 1);
  rider.landingRecovery = Math.max(0, (rider.landingRecovery ?? 0) - dt);
  wind = shelteredWind(wind, rider, dt, query);
  const wetSteering = (turnSurface === 'paved' || turnSurface === 'gravel' && !cycling) && weather.wetness > 0;
  const wetGrip = wetSteering ? wetGripScale(bike, weather.gripScale) : 1;
  const wetBrake = wet ? wetBrakeScale(bike, weather.brakeScale) : 1;
  const trackedWake = rider.draft?.wake?.id;
  const raceRiders = onlinePoses ?? rider.rivalPoses;
  const wake = raceRiders?.length ? findWake(rider, raceRiders, trackedWake) : null;
  const eligible = rearLoaded && paved && !input.brake && !rider.hazard;
  const wasBoosting = (rider.draft?.burst ?? 0) > 0;
  rider.draft = advanceDraft(rider.draft, wake, dt, eligible);
  rider.drafting = Boolean(rider.draft.wake);
  const slingshot = eligible && rider.draft.burst > 0;
  if (slingshot && !wasBoosting) playSound?.('slingshot');
  const wakeTuning = draftingRules.vehicles[vehicle] ?? draftingRules.vehicles.bike;
  const hillAcceleration = grade * 9.81;
  const grassShoulder = surfacePhysics.grassShoulder;
  if (paved || gravel) {
    rider.lastRoadSurface = driveSurface;
    rider.pavedStableTime = (rider.pavedStableTime ?? 0) + dt;
    if (rider.pavedStableTime >= grassShoulder.recoveryDelay) {
      const recovery = dt * grassShoulder.recoveryRate * (bike.offroadRecoveryScale ?? 1);
      const prevTime = rider.offroadTime ?? 0;
      const nextTime = Math.max(0, prevTime - recovery);
      const ratio = prevTime > 1e-6 ? nextTime / prevTime : 0;
      rider.offroadTime = nextTime;
      rider.offroadDist = Math.max(0, (rider.offroadDist ?? 0) * ratio);
    }
  } else {
    rider.pavedStableTime = 0;
    rider.offroadTime = Math.min(2, (rider.offroadTime ?? 0) + dt);
    rider.offroadDist = Math.min(20, (rider.offroadDist ?? 0) + Math.abs(rider.speed) * dt);
  }
  const shoulderUsage = Math.max((rider.offroadTime ?? 0) / grassShoulder.graceSeconds,
    (rider.offroadDist ?? 0) / grassShoulder.graceDistance);
  const grassFactor = mix(grassShoulder.minPenalty, 1, clamp(shoulderUsage, 0, 1));
  const gravelBase = cycling ? bicycleGravelSpeed(bike) : bike.gravelSpeed;
  // Use the last drive surface so entering grass from gravel never grants a paved-speed boost.
  const approachLimit = rider.lastRoadSurface === 'gravel' ? gravelBase : bike.roadSpeed;
  const grassLimit = mix(approachLimit, bike.grassSpeed, grassFactor);
  const gravelSprint = Math.min(bike.sprintSpeed, gravelBase * bicycleGravel.sprintSpeedScale);
  const flatLimit = paved ? (rider.sprinting ? bike.sprintSpeed : bike.roadSpeed) : gravel ? (rider.sprinting ? gravelSprint : gravelBase) : grassLimit;
  const topSpeedEffect = uphillSpeedScale(grade, paved || gravel ? bike.uphillLossScale : 1) +
    ((paved || gravel) && cycling ? clamp(-grade * (paved ? .92 : .55), 0, paved ? .12 : .07) : 0);
  const windAlong = wind ? Math.cos(rider.heading) * wind.vector[0] + Math.sin(rider.heading) * wind.vector[1] : 0;
  rider.downwindDescent = grade < -.025 && windAlong > .25;
  const effectiveWindSpeed = wind ? wind.speed * handling.windGustScale : 0;
  const windSpeedScale = wind ? clamp(1 + windAlong * effectiveWindSpeed * windRules.topSpeedEffect, windRules.topSpeedMin, windRules.topSpeedMax) : 1;
  const windDragScale = wind ? clamp(1 - windAlong * effectiveWindSpeed * windRules.dragEffect, windRules.dragMin, windRules.dragMax) : 1;
  const limit = (flatLimit + (vehicle === 'trail' ? (rider.boostBonus ?? 0) : 0)) *
    (topSpeedEffect + tuck * clamp(-grade * .27, 0, .032)) * (slingshot ? wakeTuning.burstLimit : rider.drafting ? wakeTuning.draftLimit : 1) * windSpeedScale * (rider.skillLimit ?? 1);
  const gravelDrag = cycling ? mix(bike.rolling, bike.grassRolling, bicycleGravel.rollingBlend) : bike.gravelRolling;
  const grassDrag = mix(bike.rolling, bike.grassRolling ?? poweredDefaults.grassRolling, grassFactor);
  const drag = (.48 + Math.abs(rider.speed) * .047) * (paved ? bike.rolling : gravel ? gravelDrag : grassDrag) *
    (rider.drafting ? wakeTuning.drag : 1) * (1 - tuck * .36) * windDragScale + (rider.regenDrag ?? 0);
  const grassSlowdown = !paved && !gravel && rider.speed > limit
    ? (bike.grassSlowdown ?? poweredDefaults.grassSlowdown) * grassFactor * grassSlowdownScale(rider.speed, rider.offroadDist) : 0;

  if (!grounded) {
    rider.speed *= Math.exp(-terrainContactRules.airDrag * dt);
  } else if (input.brake) {
    const deceleration = wheelGrip * rider.brake * handling.brakeBase * (bike.brakePower ?? 1) * wetBrake * (poweredOnGravel ? bike.gravelBrake : 1) + drag + hillAcceleration;
    // A light brake must not bypass grass resistance. Never stack both losses.
    const grassBrake = grassSlowdown > 0 ? Math.min(grassSlowdown, (rider.speed - limit) / dt) : 0;
    if (rearLoaded || rider.speed > 0) applyBraking(rider, Math.max(deceleration, grassBrake), dt);
  } else {
    const fast = clamp((rider.speed / Math.max(1, limit) - .42) / .56, 0, 1);
    const gearing = mix(bike.force, bike.highForce ?? bike.force, fast);
    const groundForce = paved ? road.force : gravel ? (cycling ? bicycleGravel.force : bike.gravelForce) : cycling ? grass.bicycleForce : grass.poweredForce;
    const pedalPulse = cycling && rider.sprinting && stand > .1 && (Math.abs(rider.speed) < 3.4 || Math.abs(rider.steering) > .05)
      ? 1 + stand * corneringPhysics.pedalPulseAmp * Math.sin(2 * (rider.pedalPhase ?? 0)) : 1;
    const force = (rearLoaded ? rider.throttle : 0) * (rider.sprinting ? sprint.force * (bike.sprintForce ?? 1) * (1 + stand * (bike.frame === 'agile' ? sprint.agileStandForce : sprint.standForce)) * (gravel ? bicycleGravel.sprintForceScale : 1) : groundForce) *
      gearing * (rider.skillForce ?? 1) * pedalPulse + (slingshot ? rider.throttle * wakeTuning.thrust : 0);
    const gravelSlowdown = cycling ? mix(bicycleGravel.slowdownMin, bicycleGravel.slowdownMax,
      clamp((bike.grassSlowdown - bicycleGravel.grassSlowdownMin) / bicycleGravel.grassSlowdownRange, 0, 1)) : bike.gravelSlowdown;
    if (rider.speed > limit) rider.speed = Math.max(limit, rider.speed - dt * (paved ? road.overspeedSlowdown : gravel ? gravelSlowdown : grassSlowdown));
    else if (rider.speed >= 0 && grade !== 0) rider.speed = clamp(rider.speed + dt * (force - drag - hillAcceleration), 0, limit);
    else if (force > drag) rider.speed = Math.min(limit, rider.speed + dt * (force - drag));
    else rider.speed = Math.sign(rider.speed) * Math.max(0, Math.abs(rider.speed) - (drag - force) * dt);
  }

  const forward = rider.speed < -.04 ? -1 : 1, velocity = Math.abs(rider.speed);
  const steer = steeringAxis(input);
  const speedFactor = clamp(velocity / handling.speedNorm, 0, 1);
  const steerScale = bike.steerScale ?? 1;
  const speedSteerScale = mix(steerScale, bike.highSteerScale ?? steerScale, speedFactor);
  const steeringRate = (steer === 0 ? mix(handling.centerRateLow, handling.centerRateHigh, speedFactor) :
    mix(handling.steerRateLow, handling.steerRateHigh, speedFactor)) * speedSteerScale * (1 - .14 * tuck);
  rider.steering = mix(rider.steering, steer, 1 - Math.exp(-steeringRate * dt));
  const low = mix(.55, 1, clamp(velocity / 2.1, 0, 1));
  const wanted = rider.steering * low * mix(handling.yawLow, handling.yawHigh, speedFactor) * (rider.skillYaw ?? 1);
  const gravelGrip = cycling ? mix(bike.grassGrip, bike.roadGrip, bicycleGravel.gripBlend) : bike.gravelGrip * wetGrip;
  const roadGrip = bike.roadGrip * wetGrip * mix(1, bike.highRoadGripScale ?? 1, speedFactor);
  const leanRatio = clamp(Math.abs(rider.lean) / corneringPhysics.trailLeanFade, 0, 1);
  const trailSpan = rider.brake > corneringPhysics.trailBrakeMin && rider.brake <= corneringPhysics.trailBrakeMax
    ? (rider.brake <= corneringPhysics.trailBrakePeak
      ? (rider.brake - corneringPhysics.trailBrakeMin) / (corneringPhysics.trailBrakePeak - corneringPhysics.trailBrakeMin)
      : (corneringPhysics.trailBrakeMax - rider.brake) / (corneringPhysics.trailBrakeMax - corneringPhysics.trailBrakePeak))
    : 0;
  const trailGripBoost = 1 + clamp(trailSpan, 0, 1) * (1 - leanRatio) * corneringPhysics.trailTurnInBonus;
  const heavyBrake = clamp((rider.brake - corneringPhysics.highLeanBrakeStart) / (1 - corneringPhysics.highLeanBrakeStart), 0, 1);
  const brakeTurnLoss = (bike.brakeTurnLoss ?? poweredDefaults.brakeTurnLoss) *
    (1 + corneringPhysics.highLeanBrakePenalty * leanRatio * heavyBrake);
  const puddleMitigate = bike.magicGrip ? 1 : (bike.puddleMitigate ?? 0);
  const effectivePuddleGrip = mix(1, mix(puddleRules.gripScale, 1, puddleMitigate), rider.puddleDepth ?? 0);
  const effectivePuddleSlip = puddleRules.slipAdded * (1 - puddleMitigate) * (rider.puddleDepth ?? 0);
  const stability = clamp(bike.landingStability ?? 0, 0, corneringPhysics.landingStabilityCap);
  const landingDip = (rider.landingRecovery ?? 0) > 0 ? (1 - .14 * (1 - stability) * ((rider.landingRecovery ?? 0) / terrainContactRules.landingRecoveryTime)) : 1;
  const baseGrip = (turnSurface === 'paved' ? roadGrip : turnSurface === 'gravel' ? gravelGrip : bike.grassGrip) * trailGripBoost * (1 - brakeTurnLoss * rider.brake) *
    effectivePuddleGrip * (weather.rain ? (bike.rainGrip ?? 1) : 1) * landingDip *
    (bike.sideWind && wind ? 1 - clamp(Math.abs(Math.sin(rider.heading - wind.angle)) * wind.speed * handling.windGustScale * windRules.sideGripLoss, 0, windRules.sideGripLossMax) : 1);
  const turnSpeed = Math.max(vehicle === 'chair' ? 1.45 : 2.75, velocity);
  const wetActive = (wetSteering || (rider.puddleDepth ?? 0) > .01) && grounded && !bike.magicGrip;
  const longDemand = !wetActive ? 0 : input.brake
    ? clamp(rider.brake * (.95 - .25 * (bike.wetBrakeMitigate ?? 0)), 0, 1)
    : input.gas ? clamp(rider.throttle * (rider.skill === '降档增压' ? .82 : .42), 0, 1) : 0;
  const latDemand = clamp(Math.abs(wanted) / Math.max(1e-4, (wheelGrip * baseGrip) / turnSpeed), 0, 1.35);
  const combinedLoad = wetActive ? Math.hypot(longDemand * .78, latDemand) : 0;
  const combinedExcess = Math.max(0, combinedLoad - corneringPhysics.wetCombinedStart);
  const wetCircleGrip = wetActive ? 1 - clamp(combinedExcess * corneringPhysics.wetCombinedGripLoss, 0, .35) : 1;
  const wetCircleSlip = wetActive ? clamp(combinedExcess * corneringPhysics.wetCombinedSlipGain * Math.max(weather.wetness, rider.puddleDepth ?? 0), 0, .35) : 0;
  const turnGrip = wheelGrip * baseGrip * wetCircleGrip;
  const maxTurn = turnGrip / turnSpeed;
  const load = grounded ? Math.abs(wanted) / maxTurn : 0;
  const flipLean = grounded && handling.maxLean > 0 && Math.abs(rider.lean) > corneringPhysics.flipLeanFloor && wanted * rider.lean < 0;
  const flipAmount = flipLean ? clamp(Math.abs(rider.lean) / corneringPhysics.flipLeanFull, 0, 1) : 0;
  const satStart = corneringPhysics.saturationStart;
  const turnRatio = load <= satStart ? load : Math.max(
    corneringPhysics.understeerFloor,
    satStart + corneringPhysics.saturationCapGain * (1 - Math.exp(-(load - satStart) / corneringPhysics.saturationSpan)) -
      Math.max(0, load - corneringPhysics.understeerStart) * corneringPhysics.understeerSlope,
  );
  const targetYaw = Math.sign(wanted) * maxTurn * turnRatio * forward;
  const yawRateGain = handling.yawGain * mix(1, handling.flipYawScale, flipAmount);
  const leanRateGain = handling.leanGain * mix(1, handling.flipLeanScale, flipAmount);
  const targetSlip = grounded ? clamp(
    (load - .88) * .92 +
    (rider.powerSlip ?? 0) +
    effectivePuddleSlip +
    wetCircleSlip +
    corneringPhysics.highLeanBrakeSlip * leanRatio * heavyBrake,
    0, 1) : 0;
  rider.slip = mix(rider.slip, targetSlip, 1 - Math.exp(-8.6 * dt));
  rider.yawRate = mix(rider.yawRate, targetYaw, 1 - Math.exp(-yawRateGain * dt));
  rider.gripLoad = grounded ? Math.abs(rider.yawRate) * turnSpeed / turnGrip : 0;
  rider.heading += rider.yawRate * dt;
  rider.heading = Math.atan2(Math.sin(rider.heading), Math.cos(rider.heading));
  const overScrub = Math.max(0, load - corneringPhysics.understeerStart) *
    (vehicle === 'chair' ? corneringPhysics.chairOverLimitScrub : corneringPhysics.overLimitScrub);
  if (grounded && velocity > 4.2 && (rider.slip > .04 || overScrub > 0)) {
    rider.speed -= forward * (rider.slip * (vehicle === 'chair' ? 1.05 : 2.30) + overScrub) * dt;
  }
  const bank = handling.maxLean <= 0 ? 0 : clamp(Math.atan2(Math.max(0, rider.speed) * rider.yawRate, handling.leanGravity), -handling.maxLean, handling.maxLean);
  rider.lean = mix(rider.lean, bank, 1 - Math.exp(-leanRateGain * dt));

  const step = scale(headingVector(rider.heading - rider.yawRate * dt * .5), rider.speed * dt);
  advanceRiderContactDrift(rider,step,dt);
  advanceTrafficImpact(rider,step,dt,grounded);
  const targetX = p[0] + step[0], targetZ = p[2] + step[2];
  let x = targetX, z = targetZ;
  const needsDeck = followsDeck && onDeck - groundBefore > flyoverClearance.accessHeight;
  const heightBefore = followsDeck ? onDeck - CITY_ASPHALT : groundBefore;
  const cliffFromY = contact ? heightBefore + contact.offset : p[1];
  const supportAt = (px, pz) => {
    const ground = query.rideElevation(px, pz), deck = deckAt(px, pz);
    const clearance = deck === null ? Infinity : deck - ground;
    const useDeck = deck !== null && deck - CITY_ASPHALT >= ground &&
      (followsDeck || clearance <= flyoverClearance.accessHeight);
    return { deck, clearance, useDeck, height: useDeck ? deck - CITY_ASPHALT : ground };
  };
  const { maxGrassUphillGrade, maxStepUp } = terrainStepRules;
  const terrainOverlap = (px, pz, height) => (query.terrainMeshHeight?.(px, pz) ?? height) - height;
  // A rider already overlapping the bank may still move away from it.
  const overlapLimit = Math.max(maxStepUp, terrainOverlap(p[0], p[2], heightBefore));
  const movementAt = (px, pz, support = supportAt(px, pz)) => {
    const dx = px - p[0], dz = pz - p[2];
    const distance = Math.hypot(dx, dz), rise = support.height - heightBefore;
    const heightAt = t => supportAt(p[0] + dx * t, p[2] + dz * t).height;
    if (crossesTerrainStep(distance, heightBefore, support.height, heightAt)) return 'blocked';
    const occupiedDeck = support.useDeck ? support.deck : null;
    if (query.waterHazardAt(px, pz, occupiedDeck)) return 'water';
    // Approaching a marked cliff uphill is a collision with its face.
    if (query.cliffHazardAt(px, pz, cliffFromY, occupiedDeck)) return rise > 0 ? 'blocked' : 'cliff';
    if (needsDeck && support.deck === null) return 'blocked';
    if (needsDeck && support.useDeck) return 'clear';
    if (!followsDeck && support.clearance > flyoverClearance.accessHeight &&
      support.clearance < flyoverClearance.obstructionHeight) return 'blocked';
    if (!support.useDeck && terrainOverlap(px, pz, support.height) > overlapLimit) return 'blocked';
    if (!support.useDeck && distance > 0 && rise > distance * maxGrassUphillGrade &&
      (surfaceKind === 'grass' || query.surfaceKindAt(px, pz, exploring) === 'grass')) {
      // Measure the slope past a small, otherwise passable step at low speed.
      const probe = maxStepUp / (distance * maxGrassUphillGrade);
      if (probe <= 1 || heightAt(probe) - heightBefore > maxStepUp) return 'blocked';
    }
    return query.safeToRide(px, pz, exploring, true) ? 'clear' : 'blocked';
  };
  const targetSupport = supportAt(x, z);
  let movement = movementAt(x, z, targetSupport);
  let wallImpulse = 0;
  if (movement === 'blocked') {
    const stepLen = Math.hypot(step[0], step[2]);
    let slid = false;
    let frontImpact = 1;
    if (stepLen > 1e-5) {
      const trySlide = (cx, cz) => {
        const candidateSupport = supportAt(cx, cz);
        const probe = movementAt(cx, cz, candidateSupport);
        if (probe === 'blocked') return false;
        x = cx;
        z = cz;
        movement = probe;
        slid = true;
        return true;
      };
      const axisRatio = Math.sqrt(1 - wallSlidePhysics.deadStopImpact ** 2);
      const axes = Math.abs(step[0]) >= Math.abs(step[2])
        ? [[x, p[2], Math.abs(step[0]), Math.abs(step[2])], [p[0], z, Math.abs(step[2]), Math.abs(step[0])]]
        : [[p[0], z, Math.abs(step[2]), Math.abs(step[0])], [x, p[2], Math.abs(step[0]), Math.abs(step[2])]];
      for (const [cx, cz, alongAxis, perpAxis] of axes) {
        if (alongAxis > stepLen * axisRatio && trySlide(cx, cz)) {
          frontImpact = perpAxis / stepLen;
          break;
        }
      }
      if (!slid) {
        const blockedAt = (px, pz) => movementAt(px, pz, supportAt(px, pz)) === 'blocked' ? 1 : 0;
        const eps = Math.max(stepLen * 1.25, .08);
        const gx = blockedAt(x + eps, z) - blockedAt(x - eps, z);
        const gz = blockedAt(x, z + eps) - blockedAt(x, z - eps);
        const gLen = Math.hypot(gx, gz);
        if (gLen > 0) {
          const nx = gx / gLen, nz = gz / gLen;
          const dot = step[0] * nx + step[2] * nz;
          const impact = dot / stepLen;
          if (impact > 0 && impact < wallSlidePhysics.deadStopImpact) {
            const tx = step[0] - dot * nx, tz = step[2] - dot * nz;
            if (Math.hypot(tx, tz) > 1e-6 &&
                (trySlide(p[0] + tx, p[2] + tz) || trySlide(p[0] + tx - nx * stepLen * .05, p[2] + tz - nz * stepLen * .05))) {
              frontImpact = impact;
            }
          }
        }
      }
    }
    if(rider.trafficKick) {
      rider.trafficKick.x=0;
      rider.trafficKick.z=0;
    }
    const wallState = collisionState(rider);
    const timeline = collisionTime(trafficClock, stepContext.now);
    if (slid) {
      wallImpulse = clamp(frontImpact, .12, 1);
      if (frontImpact < wallSlidePhysics.frontalThreshold) {
        rider.speed *= Math.exp(-wallSlidePhysics.scrapeDrag * frontImpact * dt);
      } else if (timeline >= wallState.wallUntil) {
        const hitScale = mix(wallSlidePhysics.frontalMaxScale, wallSlidePhysics.frontalMinScale,
          clamp((frontImpact - wallSlidePhysics.frontalThreshold) / (1 - wallSlidePhysics.frontalThreshold), 0, 1));
        rider.speed *= hitScale;
        wallState.wallUntil = timeline + wallSlidePhysics.impactCooldownMs;
      }
    } else {
      x = p[0];
      z = p[2];
      wallImpulse = 1;
      rider.speed *= wallSlidePhysics.deadStopScale;
    }
  }
  rider.hazard = movement === 'water' || movement === 'cliff' ? movement : null;
  if (!rider.hazard) {
    [x, z] = resolveVehicleCollisions(rider, x, z, p[1], trafficClock,
      (px, pz) => movementAt(px, pz) === 'clear', actors, query, stepContext.collision, onlinePoses, stepContext.now,
      rider.onRivalContact, sendOnlineRiderContact);
  }
  const nextSupport = x === targetX && z === targetZ ? targetSupport : supportAt(x, z);
  rider.surfaceKind = query.surfaceKindAt(x, z, exploring, nextSupport.useDeck);
  rider.paved = rider.surfaceKind === 'paved';
  const held = input.brake && rider.speed === 0 && x === p[0] && z === p[2];
  const heightAfter = nextSupport.height;
  const kick=rider.trafficKick;
  const nextContact = stepTerrainContact({ previous: contact, position: p, x, z, heading: rider.heading, speed: rider.speed,
    vehicle, center: heightAfter, initialOffset: p[1] - heightBefore, overDeck: nextSupport.useDeck,
    centerSurface: rider.surfaceKind, held, dt, lift:kick?.lift,
    bump:!nextSupport.useDeck&&!rider.hazard&&rider.paved?query.speedBumpAt?.(x,z):undefined,
    supportAt: (px, pz) => {
      const support = supportAt(px, pz);
      return needsDeck && !support.useDeck ? nextSupport : support;
    },
    materialAt: (px, pz, useDeck) => query.surfaceKindAt(px, pz, exploring, useDeck),
  });
  rider.terrainContact = nextContact;
  rider.position = nextContact.position;
  if(kick) {
    if(kick.lift) rider.impactLanding=true;
    kick.position=rider.position;
    kick.lift=0;
  }
  if(!contact && !kick) rider.impactLanding=false;
  if(rider.impactLanding && nextContact.groundedSupport) {
    rider.speed*=1-trafficRules.impact.landingLoss*nextContact.landing;
    rider.impactLanding=false;
  }
  if (!rider.hazard && nextContact.landing > .15) {
    const landingMitigation = 1 - stability;
    if (!input.brake && rider.speed > 0) {
      rider.speed *= Math.max(.75, 1 - terrainContactRules.landingSpeedLoss * nextContact.landing * landingMitigation);
    }
    rider.landingRecovery = terrainContactRules.landingRecoveryTime * (1 - stability * .6);
  }
  const impact = rideFeedback.terrainImpact;
  const rise = heightAfter - heightBefore;
  const edge = (nextContact.front || nextContact.rear) && (surfaceKind !== rider.surfaceKind || (puddle && !hadPuddle));
  const surfaceImpulse = velocity < impact.minimumSpeed ? 0 : Math.max(edge ? impact.edgeImpulse : 0, wallImpulse);
  const impulse = rider.hazard ? 0 : Math.max(nextContact.landing, surfaceImpulse);
  const impactDecay = Math.exp(-impact.decayRate * dt);
  rider.previousRise = rise;
  rider.contactImpulse = Math.max(impulse, (rider.contactImpulse ?? 0) * impactDecay);
  // Keep the landing audible even when multiple fixed steps fall between presentation frames.
  rider.landingImpulse = Math.max(rider.hazard ? 0 : nextContact.landing, (rider.landingImpulse ?? 0) * impactDecay);
  rider.travel += forward * Math.hypot(x - p[0], grounded ? rise : 0, z - p[2]);
  return p;
}
