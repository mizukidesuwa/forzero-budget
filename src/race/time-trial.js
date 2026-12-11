import { COUNTDOWN_TICKS, PHYSICS_STEP, REJOIN_MS, STEP_MS } from '../core/clock.js';
import { clamp, mix } from '../core/math.js';
import { worldState } from '../core/state.js';
import { bindGameplayProfile, getGameplayProfileId } from '../core/gameplay-profiles.js';
import { RIDE_RULES_REVISION } from '../data/ride-controls.js';
import { MAX_REPLAY_SAMPLES, crossesGate, packPose, recordingRules, replayAt } from '../replay/ghost.js';
import { replayFromTimedAttempt } from '../replay/timed-replay.js';
import { soloBudget } from '../ride/budget.js';
import { capturePhysicsStep } from '../ride/live-physics-context.js';
import { makeCyclist, moveCyclist } from '../ride/physics.js';
import { currentTerrainContact } from '../ride/terrain-contact.js';
import { tuning190 } from '../ride/tuning-rules.js';
import { bicycleAppearance, buildBike, buildVehicleTuning, knownVehicle, stockBike, vehicleChoices } from '../ride/vehicles.js';
import { activeWind, captureRideEnvironment } from '../world/environment.js';
import { courseFrame, plannedSpeed } from '../world/geometry.js';
import { createWorldQuery } from '../world/query.js';
import { resolveMap } from '../world/registry.js';
import { routeRefForCourse } from '../world/route-resolver.js';
import { raceTrafficTime, stageRaceTraffic, trialTraffic } from '../world/traffic.js';
import {
  checkpointRecordKey, courseMedalThresholds, crossesRaceLine, guideProgressAt, loadBest, personalResultHistory, vehicleBenchmark,
} from './records.js';
import { recordAiWin } from './ai-results.js';
import { prepareRivals, rivalComparison, stepRivals } from './rivals.js';
import { createRaceFeedbackStats, summarizeRaceFeedback } from './feedback.js';
import { workshopAdviceRules } from '../data/race.js';
import { workshopAdvice } from './workshop-advice.js';
import { matchRecordedEnvironment, raceEnvironmentKey } from './environment-key.js';
import { createGameplaySession } from './gameplay-session.js';
import { courseLayoutFingerprint } from './route-layout.js';
import { commitGroupedPersonalResult, earnedMedal, validResultTiming } from './personal-results.js';

/** @param {ReturnType<typeof captureRideEnvironment>} environment */
function freezeLaunchEnvironment(environment) {
  const wind = environment.wind;
  return Object.freeze({ ...environment, wind: wind ? Object.freeze({ ...wind, vector: Object.freeze([...wind.vector]) }) : null });
}

export class TimeTrial {
  constructor(event, bike = stockBike, vehicle = 'bike', worldQuery = null) {
    this.bike = bike;
    this.vehicle = knownVehicle(vehicle);
    this.worldQueryOverride = worldQuery;
    this.online = false;
    this.recordsByProfile = new Map();
    this.practiceBest = new Map();
    this.practice = null;
    this.nextGate = 0;
    this.startFailure = null;
    this.freeClock = 0;
    this.rejoinReason = null;
    this.freeHazardNotice = null;
    this.extraOpponents = [];
    this.raceMode = 'solo';
    this.aiDifficulty = 'standard';
    this.aiCount = 3;
    /** @type {ReturnType<typeof prepareRivals>} */
    this.rivals = [];
    this.previousRiderPose = null;
    this.gameplay = createGameplaySession();
    this.attemptId = null;
    this.gameplay.register('time-trial', request => this.prepareTimedAttempt(request));
    this.select(event);
  }

  select(event, opponent = null, extraOpponents = []) {
    this.practice = null;
    this.event = event;
    this.worldQuery = this.worldQueryOverride ?? createWorldQuery(event.campus, event.mapRevision);
    this.opponent = opponent;
    this.extraOpponents = Array.isArray(extraOpponents) ? extraOpponents.slice(0, 2) : [];
    this.abandon();
  }

  get entryVehicle() {
    return this.opponent?.vehicle ?? (vehicleChoices[this.vehicle].race ? this.vehicle : 'bike');
  }

  setVehicle(vehicle) {
    if (this.opponent || this.phase === 'race' || this.phase === 'count' || !Object.hasOwn(vehicleChoices, vehicle)) return false;
    if (this.vehicle !== vehicle) {
      this.vehicle = vehicle;
      this.freeRide();
      if (worldState.race && this === worldState.race) worldState.hooks.refreshBicycleModels?.();
    }
    return true;
  }

  practiceOriginMs(run = this.reference) {
    const fromGate = this.practice?.fromGate;
    return fromGate > 0 ? (run?.splits?.[fromGate] ?? 0) : 0;
  }

  get ghost() {
    if (this.phase !== 'race') return null;
    return replayAt(this.reference, this.practiceOriginMs(this.reference) + this.elapsed);
  }

  get extraGhosts() {
    if (this.phase !== 'race' || !this.extraOpponents.length) return [];
    const list = [];
    for (let i = 0; i < this.extraOpponents.length; i++) {
      const op = this.extraOpponents[i];
      const pose = replayAt(op, this.practiceOriginMs(op) + this.elapsed);
      if (pose) list.push({ ...pose, id: 'extra-' + i, name: op.name, vehicle: op.vehicle });
    }
    return list;
  }

  get lastGap() {
    const i = this.splits.length - 1;
    if (i < 0 || this.splits[i] == null || this.reference?.splits?.[i] == null) return null;
    return this.splits[i] - (this.reference.splits[i] - this.practiceOriginMs(this.reference));
  }

  get progressEstimate() { return this.routeAnchor; }
  get sessionRecords() { return this.recordsForProfile(getGameplayProfileId()); }

  recordsForProfile(profileId) {
    let records = this.recordsByProfile.get(profileId);
    if (!records) {
      records = new Map();
      this.recordsByProfile.set(profileId, records);
    }
    return records;
  }

  get previewEnvironmentKey() {
    return raceEnvironmentKey(this.event, this.captureStartEnvironment());
  }

  /** @param {Parameters<typeof captureRideEnvironment>[2]} [options] */
  captureStartEnvironment(options) {
    const environment = captureRideEnvironment(this.event, null, options);
    if (!this.opponent || worldState.onlineRoom) return environment;
    return matchRecordedEnvironment(this.event, environment, this.opponent.environment) ?? environment;
  }

  /** @param {string} environment */
  hasCompatibleOpponents(environment) {
    return (!this.opponent || this.opponent.environment === environment) &&
      this.extraOpponents.every(opponent => opponent.environment === environment);
  }

  /** @param {Parameters<typeof captureRideEnvironment>[2]} options */
  checkStartEnvironment(options) {
    this.startFailure = null;
    if (!this.opponent && !this.extraOpponents.length) return true;
    const environment = raceEnvironmentKey(this.event, this.captureStartEnvironment(options));
    if (this.hasCompatibleOpponents(environment)) return true;
    this.startFailure = 'environment';
    return false;
  }

  /** @param {string} vehicle @param {string} environment */
  setRecordContext(vehicle, environment, profile = this.attemptProfile ?? bindGameplayProfile()) {
    const key = checkpointRecordKey(this.event, vehicle, environment);
    const { run, medals } = vehicleBenchmark(this.event, vehicle);
    this.recordEnvironment = environment;
    this.recordVehicle = vehicle;
    this.recordProfileId = profile.id;
    this.recordRules = recordingRules(vehicle);
    this.bestRun = this.recordsForProfile(profile.id).get(key) ?? loadBest(this.event, vehicle, environment, profile.storage);
    this.best = this.bestRun?.time ?? null;
    this.historicalBest = personalResultHistory(this.event, vehicle, environment, profile.storage)[0] ?? null;
    this.medalTimes = medals;
    this.reference = (this.opponent?.environment === environment ? this.opponent : null) ??
      (this.bestRun?.samples?.length ? this.bestRun : run);
  }

  refreshPreviewRecords() {
    if (this.phase !== 'free' || this.rideEnvironment) return;
    const vehicle = this.entryVehicle;
    const environment = this.previewEnvironmentKey;
    if (this.recordProfileId !== getGameplayProfileId() || this.recordEnvironment !== environment || this.recordVehicle !== vehicle) {
      this.setRecordContext(vehicle, environment);
    }
  }

  /** @param {ReturnType<typeof captureRideEnvironment>} environment */
  freezeEnvironment(environment) {
    this.rideEnvironment = environment;
    stageRaceTraffic(this, this.rideEnvironment);
    this.environmentKey = raceEnvironmentKey(this.event, this.rideEnvironment);
    this.setRecordContext(this.rider.vehicle, this.environmentKey);
  }

  /** @param {ReadonlySet<string>} keys @param {string} [profileId] */
  refreshRestoredRecords(keys, profileId = getGameplayProfileId()) {
    const records = this.recordsByProfile.get(profileId);
    for (const key of keys) records?.delete(key);
    if (this.recordProfileId !== profileId) return;
    const entry = this.phase === 'free' ? this.entryVehicle : this.rider.vehicle;
    const environment = this.environmentKey ?? this.previewEnvironmentKey;
    const profile = bindGameplayProfile(profileId);
    this.historicalBest = personalResultHistory(this.event, entry, environment, profile.storage)[0] ?? null;
    if (!keys.has(checkpointRecordKey(this.event, entry, environment))) return;
    this.bestRun = loadBest(this.event, entry, environment, profile.storage);
    this.best = this.bestRun?.time ?? null;
    if (this.phase === 'free') this.setRecordContext(entry, environment, profile);
  }

  setBike(bike) {
    if (this.phase === 'race' || this.phase === 'count') return false;
    this.bike = this.rider.bike = bike;
    return true;
  }

  sector(index, from = index - 1, name = index === 0 ? '起步' : this.event.gates[index]?.name) {
    const end = this.splits[index];
    if (end === undefined) return null;
    const practiceStart = Boolean(this.practice && this.practice.fromGate > 0 && from <= this.practice.fromGate);
    const startSplit = practiceStart ? 0 : (this.splits[from] ?? 0);
    const refFrom = practiceStart ? this.practice.fromGate : from;
    const duration = end - startSplit;
    const target = this.reference.splits[index] - (this.reference.splits[refFrom] ?? 0);
    return { duration, delta: duration - target, name };
  }

  stageSector(stage) {
    return this.sector(stage.finishGate, stage.index ? stage.startGate : -1, stage.name);
  }

  prepareTimedAttempt({ options, practice = null, mode = 'time-trial', snapshot = {}, profileId = getGameplayProfileId(),
    launch = null, storyBudget, recordReplay = true, onStart, onTerminal, onRelease } = {}) {
    this.startFailure = null;
    const event = this.event;
    if (this.worldQuery.available === false) return { reason: /** @type {const} */ ('map-revision-unavailable') };
    const challenge = mode === 'challenge';
    if (challenge && (!launch?.environment || !launch.parts || !Object.hasOwn(vehicleChoices, launch.vehicle) || practice || this.online)) return { reason: /** @type {const} */ ('invalid-challenge') };
    const environment = challenge ? freezeLaunchEnvironment(launch.environment) : this.captureStartEnvironment(options);
    const environmentKey = raceEnvironmentKey(event, environment);
    if (!this.hasCompatibleOpponents(environmentKey)) {
      this.startFailure = 'environment';
      return { reason: /** @type {const} */ ('environment-mismatch') };
    }
    const build = challenge || practice ? null : worldState.hooks.onlineRoundBuild?.() ?? null;
    const vehicle = challenge ? launch.vehicle : build?.vehicle ?? this.entryVehicle;
    const challengeParts = challenge ? tuning190.sanitize(vehicle, launch.parts) : null;
    if (challengeParts && (Object.keys(challengeParts).length !== Object.keys(launch.parts).length ||
        Object.entries(challengeParts).some(([slot, part]) => launch.parts[slot] !== part) ||
        tuning190.summarize(vehicle, challengeParts).illegal)) return { reason: /** @type {const} */ ('invalid-challenge') };
    const bike = challengeParts && vehicle === 'bike'
      ? buildBike(challengeParts.tyres, challengeParts.gears, challengeParts.brakes, challengeParts.frame, challengeParts.sprint)
      : { ...(build?.bike ?? this.bike) };
    const tuning = challengeParts && vehicle !== 'bike' ? buildVehicleTuning(vehicle, challengeParts) : build?.tuning;
    const rider = makeCyclist(event, bike, vehicle, tuning, this.worldQuery);
    const parts = tuning190.sanitize(vehicle, vehicle === 'bike' ? rider.bike : rider.tuning.parts);
    const budget = challenge ? null : build ?? soloBudget(this, storyBudget, parts);
    if (budget?.over) return { reason: /** @type {const} */ ('budget-exceeded') };
    if (storyBudget !== undefined && budget?.illegal) return { reason: /** @type {const} */ ('story-illegal-parts') };
    const route = routeRefForCourse(event);
    const layout = route?.route.layout ?? courseLayoutFingerprint(event);
    const profile = bindGameplayProfile(profileId);
    return {
      profileId,
      snapshot: {
        ...snapshot, mapId: event.campus, mapRevision: route?.route.mapRevision ?? null, routeKey: route?.key ?? null,
        layout, environmentKey, vehicle, parts, rulesRevision: RIDE_RULES_REVISION, routeRef: route?.route ?? null,
        ...(storyBudget !== undefined && { storyBudget }),
      },
      start: attempt => {
        this.resetRide();
        this.attemptId = attempt.attemptId;
        this.attemptProfile = profile;
        this.practice = null;
        this.challengeRun = challenge;
        this.recordReplay = recordReplay;
        this.unranked = Boolean(budget?.illegal);
        this.rider = rider;
        this.countdownTicks = practice ? Math.round(COUNTDOWN_TICKS * .5) : COUNTDOWN_TICKS;
        this.countdown = this.countdownTicks * PHYSICS_STEP;
        this.phase = 'count';
        if (practice) this.setupPractice(practice.fromGate, practice.toGate, environmentKey);
        this.freezeEnvironment(environment);
        if (!practice && !challenge) {
          this.rivals = prepareRivals(this);
          stepRivals(this, 0);
        }
        this.frames = recordReplay ? [packPose(0, rider)] : [];
        this.replayInterval = this.recordRules.interval;
        this.nextRecording = this.replayInterval;
        onStart?.(attempt);
      },
      setPaused: this.online ? undefined : paused => { this.paused = paused; },
      settle: onTerminal ? result => onTerminal(result, event, profile) : undefined,
      release: onRelease,
    };
  }

  setupPractice(fromGate, toGate, environmentKey) {
    const startGate = this.event.gates[fromGate], endGate = this.event.gates[toGate];
    const { rider } = this;
    const drive = rider.tuning ?? rider.bike;
    const query = this.worldQuery;
    if (fromGate > 0) {
      const frame = courseFrame(this.event.path, startGate.distance);
      rider.position = query.courseGround(this.event, frame.p, startGate.rise);
      rider.heading = Math.atan2(frame.f[2], frame.f[0]);
      rider.surfaceKind = query.courseSurfaceKind(this.event, rider.position);
      rider.paved = rider.surfaceKind === 'paved';
    }
    this.nextGate = fromGate > 0 ? fromGate + 1 : 0;
    this.routeAnchor = fromGate > 0 ? startGate.distance : 0;
    this.practice = {
      fromGate, toGate,
      entrySpeed: fromGate > 0 ? Math.min(drive.roadSpeed * .86, plannedSpeed(this.event, startGate.distance) * .80) : 0,
      key: `${this.attemptProfile.id}:${checkpointRecordKey(this.event, rider.vehicle, environmentKey)}:sector:${fromGate}-${toGate}`,
      name: `${startGate.name} → ${endGate.name}`,
    };
  }

  /** @param {number} fromGate @param {number} toGate @param {Parameters<typeof captureRideEnvironment>[2]} [options] */
  startPractice(fromGate, toGate, options = {}) {
    if (!Number.isInteger(fromGate) || !Number.isInteger(toGate) || fromGate < 0 || toGate <= fromGate || toGate >= this.event.gates.length) return false;
    if (!this.gameplay.request('time-trial', { options, practice: { fromGate, toGate } })) return false;
  }

  /** @param {Parameters<typeof captureRideEnvironment>[2]} [options] */
  start(options = {}, context = {}) {
    if (!this.gameplay.request('time-trial', { ...context, options })) return false;
  }

  freeRide(reason = 'free-ride') {
    if (this.attemptId) this.gameplay.cancel(this.attemptId, reason);
    this.resetRide();
  }

  resetRide() {
    this.attemptId = null;
    this.attemptProfile = null;
    this.unranked = false;
    this.rivals = [];
    this.rider.rivalPoses = [];
    this.rider.onRivalContact = null;
    this.rider.draft = null;
    this.rider.drafting = false;
    this.aiWinCount = null;
    this.rideEnvironment = null;
    this.environmentKey = null;
    const vehicle = this.opponent?.vehicle ?? this.vehicle;
    if (this.rider.vehicle !== vehicle) {
      const { position, heading, paved, surfaceKind } = this.rider;
      this.rider = { ...makeCyclist(this.event, this.bike, vehicle, null, this.worldQuery), position, heading, paved, surfaceKind };
    }
    this.phase = 'free';
    this.setRecordContext(this.entryVehicle, this.previewEnvironmentKey);
    this.elapsed = 0;
    this.nextGate = 0;
    this.routeAnchor = 0;
    this.countdown = this.countdownTicks = this.accumulator = 0;
    this.previousRiderPose = null;
    this.paused = this.record = this.onGuide = this.saveCompacted = false;
    this.saveError = null;
    this.splits = [];
    this.frames = [];
    this.lastRejoin = -Infinity;
    this.rejoinReason = null;
    this.freeHazardNotice = null;
    this.lastRun = null;
    this.challengeRun = false;
    this.recordReplay = true;
    this.lastGatePass = null;
    this.missedGate = false;
    this.cornerIndex = 0;
    this.cornerEntryAt = null;
    this.lastCorner = null;
    this.cornerScores = new Array(this.event.corners.length).fill(null);
    this.feedbackStats = createRaceFeedbackStats();
  }

  abandon() {
    this.rider = makeCyclist(this.event, this.bike, this.vehicle, null, this.worldQuery);
    this.rejoinReason = null;
    this.freeHazardNotice = null;
    this.moved = false;
    this.freeRide();
  }

  markCourse() {
    const distance = guideProgressAt(this.event, this.rider.position, this.rider.heading, this.routeAnchor, this.nextGate, this.worldQuery);
    this.onGuide = distance !== null;
    if (this.onGuide) this.routeAnchor = distance;
  }

  recordCheckpoint(previous) {
    const { gates } = this.event;
    const gate = gates[this.nextGate];
    const fraction = crossesRaceLine(gate, previous, this.rider.position, this.event, this.worldQuery);
    if (fraction === null) {
      if (this.nextGate + 1 < gates.length &&
          crossesRaceLine(gates[this.nextGate + 1], previous, this.rider.position, this.event, this.worldQuery) !== null) {
        this.missedGate = true;
      }
      return false;
    }
    this.missedGate = false;
    const split = this.elapsed + fraction * STEP_MS;
    const passedIndex = this.nextGate;
    this.splits[passedIndex] = split;
    this.routeAnchor = gate.distance;
    this.nextGate++;
    const stageDone = passedIndex >= 1 ? this.event.stages?.find(s => s.finishGate === passedIndex) : null;
    const sector = passedIndex >= 1 ? (stageDone ? this.stageSector(stageDone) : this.sector(passedIndex)) : null;
    this.lastGatePass = {
      index: passedIndex, number: gate.number, name: gate.name, split,
      delta: this.lastGap, sectorDelta: sector?.delta ?? null, at: split,
    };
    const doneGate = this.practice ? this.practice.toGate + 1 : gates.length;
    if (this.nextGate < doneGate) {
      worldState.hooks.playSound?.('checkpoint');
      return false;
    }
    this.finishAt(split, this.attemptId);
    return true;
  }

  rejoin() {
    if (this.phase !== 'race') return false;
    const { gates } = this.event;
    const last = gates[Math.max(this.practice?.fromGate ?? 0, this.nextGate - 1)];
    const ride = makeCyclist(this.event, this.rider.bike, this.rider.vehicle, this.rider.tuning, this.worldQuery);
    const from = last?.distance ?? 0;
    const at = Math.max(from, Math.min(this.routeAnchor - 3.1, gates[this.nextGate].distance - 6.1));
    const query = this.worldQuery;
    if (last && this.nextGate > 0) {
      const frame = courseFrame(this.event.path, at);
      ride.position = query.courseGround(this.event, frame.p);
      ride.heading = Math.atan2(frame.f[2], frame.f[0]);
      ride.surfaceKind = query.courseSurfaceKind(this.event, ride.position);
      ride.paved = ride.surfaceKind === 'paved';
    }
    ride.energy = this.rider.energy;
    if (ride.tuning?.rocketBoost) {
      ride.rocketTime = this.rider.rocketTime;
      ride.skillHeld = this.rider.skillHeld;
    }
    ride.travel = this.rider.travel;
    this.saveReplayFrame(this.elapsed);
    this.rider = ride;
    this.previousRiderPose = null;
    this.elapsed += REJOIN_MS;
    this.lastRejoin = this.elapsed;
    this.rejoinReason = null;
    this.saveReplayFrame(this.elapsed);
    this.nextRecording = this.elapsed + this.replayInterval;
    this.routeAnchor = at;
    this.cornerEntryAt = null;
    this.lastCorner = null;
    this.missedGate = false;
    this.onGuide = true;
    worldState.hooks.playSound?.('rejoin');
    return true;
  }

  measureCorner(previous, approachingSpeed, covered) {
    if (!this.onGuide || this.nextGate === 0) {
      this.cornerEntryAt = null;
      return;
    }
    const { corners, markerStep } = this.event;
    let corner = corners[this.cornerIndex];
    while (corner && covered > corner.exit.distance + markerStep) {
      this.cornerEntryAt = null;
      corner = corners[++this.cornerIndex];
    }
    if (!corner || covered < corner.entry.distance - markerStep) return;
    const next = this.rider.position;
    const entered = crossesGate(corner.entry, previous, next);
    if (entered !== null) this.cornerEntryAt = this.elapsed + entered * STEP_MS;
    if (covered < corner.exit.distance - markerStep) return;
    const exited = crossesGate(corner.exit, previous, next);
    if (exited === null) return;
    const at = this.elapsed + exited * STEP_MS;
    const score = {
      speed: Math.max(0, mix(approachingSpeed, this.rider.speed, exited)),
      duration: this.cornerEntryAt === null ? null : at - this.cornerEntryAt,
    };
    this.cornerScores[corner.index] = score;
    this.lastCorner = { ...score, at, index: corner.index };
    this.cornerIndex++;
    this.cornerEntryAt = null;
  }

  saveReplayFrame(time) {
    if (!this.recordReplay) return;
    const frame = packPose(time, this.rider);
    if (this.frames.at(-1)?.[0] === frame[0]) {
      this.frames[this.frames.length - 1] = frame;
      return;
    }
    if (this.frames.length >= MAX_REPLAY_SAMPLES) {
      this.frames = this.frames.filter((_sample, i) => i % 2 === 0 || i === this.frames.length - 1);
      this.replayInterval *= 2;
    }
    this.frames.push(frame);
  }

  finishAt(time, attemptId = this.attemptId) {
    if (!attemptId) return null;
    if (attemptId !== this.gameplay.active?.attemptId || attemptId !== this.attemptId) return this.gameplay.getResult(attemptId);
    if ((this.phase !== 'count' && this.phase !== 'race') || !Number.isFinite(time) || time <= 0) return null;
    this.elapsed = time;
    this.phase = 'done';
    this.onGuide = false;
    this.rider.speed = 0;
    this.saveReplayFrame(time);
    const feedback = summarizeRaceFeedback(this.feedbackStats, this.cornerScores, this.reference?.corners ?? []);
    const vehicle = this.rider.vehicle;
    const advice = this.online || this.practice || this.challengeRun || this.unranked ? null : workshopAdvice({
      vehicle, parts:vehicle === 'bike' ? this.rider.bike : this.rider.tuning.parts,
      time, feedback, limit:this.gameplay.active.snapshot.storyBudget ?? soloBudget(this).limit,
    });
    this.lastRun = {
      time, vehicle: this.rider.vehicle, splits: this.splits.slice(), samples: this.frames, corners: this.cornerScores.slice(),
      trafficSeed: this.raceTraffic?.seed ?? null, environment: this.environmentKey ?? null,
      unranked: Boolean(this.unranked || this.rivals?.length || this.challengeRun),
      feedback, advice,
      ...(this.rider.vehicle === 'bike' && worldState.driverProfile ? { appearance: bicycleAppearance(worldState.driverProfile, this.rider.bike) } : {}),
    };
    worldState.hooks.playSound?.('finish');
    const splitsMs = this.splits.slice();
    const completion = this.practice ? 'practice' : 'full';
    const illegal = Boolean(this.unranked);
    const hasAi = Boolean(this.rivals?.length);
    const ranked = !this.online && !illegal && !hasAi && completion === 'full';
    const personalEligible = ranked && !this.challengeRun;
    this.settleFinish(time, this.gameplay.active.snapshot, personalEligible);
    const run = this.lastRun;
    const result = this.gameplay.finish(attemptId, 'completed', {
      completion, timeMs: time, splitsMs, illegal, hasAi,
      personalEligible,
      challengeEligible: ranked && this.challengeRun,
    });
    if (run && result?.status === 'completed') {
      const participant = { participantId: result.profileId, name: worldState.driverProfile?.name || 'Rider' };
      const recording = { attemptId, frames: run.samples };
      run.replayRecord = replayFromTimedAttempt(result, recording, participant, resolveMap);
    }
    return result;
  }

  settleFinish(time, launch, personalEligible) {
    if (this.rivals?.length) {
      this.lastRun.comparison = rivalComparison(this);
      this.aiWinCount = recordAiWin(this);
      return;
    }
    if (this.practice) {
      this.lastRun = null;
      if (this.unranked) return;
      const prev = this.practiceBest.get(this.practice.key);
      this.record = prev === undefined || time < prev;
      if (this.record) this.practiceBest.set(this.practice.key, time);
      return;
    }
    if (!personalEligible || !launch.routeRef || time > this.recordRules.limit ||
        !validResultTiming(time, this.lastRun.splits, this.event.gates.length)) return;
    const { attemptId, mapId, mapRevision, routeKey, routeRef, layout, environmentKey, vehicle, parts, rulesRevision, gameVersion } = launch;
    const medalEnvironmentKey = environmentKey;
    const standardCourse = !this.event.variant || (this.event.variant.direction !== 'reverse' && (this.event.variant.laps ?? 1) === 1);
    this.lastRun.score = Object.freeze({
      schemaVersion: 1, personalEligible: true, attemptId, mapId, mapRevision, routeKey, routeRef, layout, environmentKey, vehicle, parts, rulesRevision,
      medalEnvironmentKey, ...(typeof gameVersion === 'string' ? { gameVersion } : {}),
    });
    const medal = standardCourse ? earnedMedal(attemptId, time, courseMedalThresholds(this.event, vehicle)) : null;
    this.lastRun.medals = medal ? [medal] : [];
    const key = checkpointRecordKey(this.event, vehicle, environmentKey, rulesRevision);
    const outcome = commitGroupedPersonalResult({
      storage: this.attemptProfile.storage,
      key,
      incomingRun: this.lastRun,
      inMemoryBest: this.bestRun,
      currentEvent: this.event,
    });
    this.record = outcome.isNewRecord;
    this.saveError = outcome.saved ? null : (outcome.error ?? 'write-failed');
    this.saveCompacted = Boolean(outcome.quotaCompacted);
    const profileRecords = this.recordsForProfile(this.attemptProfile.id);
    if (outcome.bestRun) {
      this.bestRun = outcome.bestRun;
      this.best = outcome.bestRun.time;
      profileRecords.set(key, outcome.bestRun);
    } else {
      this.bestRun = null;
      this.best = null;
      profileRecords.delete(key);
    }
    if (!outcome.saved && outcome.unsavedBestRun) {
      worldState.hooks.onSaveWriteFailed?.({
        profileId: this.attemptProfile.id,
        key,
        run: outcome.unsavedBestRun,
        error: this.saveError,
      });
      return;
    }
    worldState.hooks.onRecordCommitted?.({
      profileId: this.attemptProfile.id,
      key,
      compacted: outcome.quotaCompacted,
    });
    worldState.hooks.scheduleSave?.();
  }

  step(input) {
    if (this.phase === 'count') {
      if (this.rider.tuning?.rocketBoost) this.rider.skillHeld = Boolean(input?.sprint);
      const beforeSec = Math.ceil(this.countdownTicks * PHYSICS_STEP);
      this.countdown = --this.countdownTicks * PHYSICS_STEP;
      const afterSec = Math.ceil(this.countdown);
      if (this.countdownTicks === 0) {
        this.phase = 'race';
        if (this.practice?.entrySpeed) this.rider.speed = this.practice.entrySpeed;
        worldState.hooks.playSound?.('go');
      } else if (afterSec < beforeSec) {
        worldState.hooks.playSound?.('countdown');
      }
      return;
    }
    if (this.phase === 'free') this.freeClock += PHYSICS_STEP;
    if (this.phase === 'race') {
      this.trafficElapsed = (this.trafficElapsed ?? 0) + PHYSICS_STEP;
      stepRivals(this, PHYSICS_STEP);
    }
    const speedBefore = this.rider.speed;
    const query = this.worldQuery;
    const exploring = query.campus === 'szu';
    const stepClock = raceTrafficTime(this);
    const stepWind = activeWind(this);
    this.previousRiderPose = {
      position: this.rider.position.slice(),
      heading: this.rider.heading,
      lean: this.rider.lean ?? 0,
      terrainPitch: currentTerrainContact(this.rider)?.pitch,
      travel: this.rider.travel ?? 0,
    };
    const physicsStep = capturePhysicsStep(this.rideEnvironment, this);
    const previous = moveCyclist(this.rider, input, PHYSICS_STEP, exploring, stepWind, stepClock,
      trialTraffic(this).vehicles, query, this.rideEnvironment, physicsStep);
    const dx = this.rider.position[0] - previous[0], dz = this.rider.position[2] - previous[2];
    const distanceSquared = dx * dx + dz * dz;
    if (this.phase === 'race') {
      const feedback = this.feedbackStats;
      if (this.rider.drafting) feedback.draftingMs += STEP_MS;
      if (this.rider.surfaceKind !== 'paved') feedback.looseSurfaceMs += STEP_MS;
      if (this.rider.surfaceKind === 'gravel') feedback.gravelMs += STEP_MS;
      const rise = this.rider.previousRise;
      if (!this.rider.hazard && rise > 0 && distanceSquared > workshopAdviceRules.minimumDistance ** 2 &&
          rise * rise >= workshopAdviceRules.grade ** 2 * distanceSquared) feedback.climbMs += STEP_MS;
      if (stepWind) {
        const along = Math.cos(this.rider.heading) * stepWind.vector[0] + Math.sin(this.rider.heading) * stepWind.vector[1];
        feedback.headwindLoad += Math.max(0, -along) * stepWind.speed * STEP_MS;
      }
      const collisions = this.rider.collisionCount ?? 0;
      feedback.collisionCount += Math.max(0, collisions - (feedback.lastCollisionCount ?? 0));
      feedback.lastCollisionCount = collisions;
    }
    this.moved ||= distanceSquared > .0001 ** 2;
    if (this.rider.hazard) {
      const reason = this.rider.hazard;
      this.rider.hazard = null;
      const label = reason === 'water' ? '落水' : '冲出山路';
      if (this.phase === 'race') {
        this.rejoin();
        this.rejoinReason = label;
      } else {
        const spot = query.nearestSafeRoad(this.rider.position[0], this.rider.position[2]);
        if (spot) {
          this.rider.position = [...spot.p];
          this.previousRiderPose = null;
          this.rider.heading = spot.heading;
          this.rider.speed = 0;
          this.rider.yawRate = 0;
          this.rider.lean = 0;
          this.rider.slip = 0;
          this.rider.surfaceKind = query.surfaceKindAt(spot.p[0], spot.p[2], exploring);
          this.rider.paved = this.rider.surfaceKind === 'paved';
          const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
          this.freeHazardNotice = { text: label + '，已强制遣返最近赛道', until: now + 2200 };
          worldState.hooks.playSound?.('rejoin');
        }
      }
      return;
    }
    if (this.phase !== 'race') return;
    this.markCourse();
    this.measureCorner(previous, speedBefore, this.routeAnchor);
    if (this.recordCheckpoint(previous)) return;
    this.elapsed += STEP_MS;
    if (this.elapsed >= this.nextRecording) {
      this.saveReplayFrame(this.elapsed);
      this.nextRecording = this.elapsed + this.replayInterval;
    }
  }

  interpolatedRiderPose() {
    const prev = this.previousRiderPose;
    const cur = this.rider;
    if (!prev || this.paused) return cur;
    const dx = cur.position[0] - prev.position[0];
    const dz = cur.position[2] - prev.position[2];
    if (dx * dx + dz * dz >= 36) return cur;
    const alpha = clamp(this.accumulator / PHYSICS_STEP, 0, 1);
    if (alpha >= 0.999) return cur;
    const turn = Math.atan2(Math.sin(cur.heading - prev.heading), Math.cos(cur.heading - prev.heading));
    const contact = currentTerrainContact(cur);
    return {
      position: [
        mix(prev.position[0], cur.position[0], alpha),
        mix(prev.position[1], cur.position[1], alpha),
        mix(prev.position[2], cur.position[2], alpha),
      ],
      heading: prev.heading + turn * alpha,
      lean: mix(prev.lean, cur.lean ?? 0, alpha),
      terrainPitch: contact && mix(prev.terrainPitch ?? contact.pitch, contact.pitch, alpha),
      travel: mix(prev.travel, cur.travel ?? 0, alpha),
    };
  }

  advance(dt, input) {
    if (this.paused || this.phase === 'done' || !(dt > 0)) return;
    const carried = this.accumulator;
    const available = carried + dt;
    const ticks = Math.floor((available + 1e-9) / PHYSICS_STEP);
    this.accumulator = Math.max(0, available - ticks * PHYSICS_STEP);
    const sample = typeof input === 'function' ? input : () => input;
    for (let tick = 1; tick <= ticks && this.phase !== 'done'; tick++) {
      this.step(sample(tick * PHYSICS_STEP - carried));
    }
  }
}
