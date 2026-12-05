import { ROAD_Y, add, clamp, cross, dot, lerpPoint, mix, scale } from '../core/math.js';
import { courseVariantSuffix } from './course-variants.js';
import { knownRaceEnvironmentKey, raceEnvironmentKey } from './environment-key.js';
import { Shape } from '../core/shape.js';
import { worldState } from '../core/state.js';
import { bindGameplayProfile } from '../core/gameplay-profiles.js';
import {
  crossesGate, packPose, recordingRules, referenceCornerScores, validCornerScores, validReplay,
} from '../replay/ghost.js';
import {
  MAX_ROAD_SPEED, bicycleGravelSpeed, bicyclePaints, stockBike, vehicleChoices,
} from '../ride/vehicles.js';
import {
  along, courseFrame, indexStreets, plannedSpeed, ribbon, streetCell, timingSpan, travelTable,
} from '../world/geometry.js';
import { createWorldQuery, safeToRide, surfaceAt } from '../world/query.js';

import {
  CORNER_SPEED_LIMIT, MEDAL_LABELS, MEDAL_RANKS, benchmarkRules, recordRules,
} from '../data/race.js';
import { mapDefinition } from '../data/maps.js';
import { RIDE_RULES_REVISION } from '../data/ride-controls.js';
import { awardTier, earnedMedal, personalConditions, personalGroupConditions, personalGroupStorageKey, readGroupedPersonalResult,
  scoreDifference, validResultTiming } from './personal-results.js';

export { CORNER_SPEED_LIMIT, MEDAL_LABELS, MEDAL_RANKS } from '../data/race.js';

export function recordKey(event, vehicle = 'bike') {
  const prefix = mapDefinition(event.campus, event.mapRevision)?.recordPrefix;
  const key = event.seed ? 'seed-race:' + event.seed :
    prefix ? prefix + event.id :
    event.campus === 'szu' ? (event.id === 'ring' ? 'szu-yuehai-courses-4:ring' :
      'szu-yuehai-long-courses-' + (event.revision ?? 5) + ':' + event.id) :
      event.campus + ':' + event.id;
  return key + (vehicle === 'bike' ? '' : ':' + vehicle) + courseVariantSuffix(event.variant);
}

const environmentRecordMarker = ':environment:';

/** @param {string | null} [environment] */
export function legacyCheckpointRecordKey(event, vehicle, environment = null) {
  const courseKey = 'checkpoints:' + recordKey(event, vehicle);
  return environment === null ? courseKey : courseKey + environmentRecordMarker + encodeURIComponent(environment);
}

/** An omitted environment addresses the historical, unscoped archive. */
export function checkpointRecordKey(event, vehicle, environment = null, rulesRevision) {
  const base = legacyCheckpointRecordKey(event, vehicle);
  const group = environment && personalConditions(event, vehicle, environment, rulesRevision);
  return group ? personalGroupStorageKey(base, group) : legacyCheckpointRecordKey(event, vehicle, environment);
}

/** @param {string} key @returns {string | null} */
export function checkpointRecordEnvironment(key) {
  if (!key.startsWith('checkpoints:')) return null;
  const group = personalGroupConditions(key);
  if (group) return knownRaceEnvironmentKey(group.environmentKey);
  const marker = key.lastIndexOf(environmentRecordMarker);
  if (marker < 0) return null;
  const encoded = key.slice(marker + environmentRecordMarker.length);
  try {
    const environment = knownRaceEnvironmentKey(decodeURIComponent(encoded));
    return environment && encodeURIComponent(environment) === encoded ? environment : null;
  } catch { return null; }
}

export function brakingCorners(event) {
  const { raw, spacing } = event.plan;
  const zones = [];
  for (let i = 0; i < raw.length; i++) {
    const distance = i * spacing;
    const speed = raw[i];
    if (speed > CORNER_SPEED_LIMIT || distance < 4 || distance > event.length - 3) continue;
    const last = zones.at(-1);
    if (last && distance - last.end <= 10.6) {
      last.end = distance;
      last.speed = Math.min(last.speed, speed);
    } else zones.push({ start: distance, end: distance, speed });
  }
  const waypoint = distance => {
    const frame = courseFrame(event.path, distance);
    return { ...frame, distance, ...timingSpan(frame, event.cityAccess, event.path.width, 0, event.campus) };
  };
  let previousExit = 0;
  return zones.map((zone, index) => {
    const brakeDistance = clamp((MAX_ROAD_SPEED ** 2 - zone.speed ** 2) / (2 * 4.65), 4, 14);
    const entry = Math.max(previousExit + .45, zone.start - brakeDistance);
    const exit = Math.min(event.length - .8, zone.end + 5.4);
    const approach = Math.max(previousExit, entry - 6.1);
    previousExit = exit;
    return {
      index, approach, entry: waypoint(entry), exit: waypoint(exit), speed: zone.speed,
      holdUntil: zone.end + 2.1,
      station: event.gates.find(gate => gate.distance >= exit).name,
    };
  });
}

export function brakingPaint(event, from = 0, to = event.length) {
  const line = new Shape();
  const styles = {
    open: { width: .09, length: 1.25, color: '#a6e184' },
    lift: { width: .15, length: .92, color: '#ffd172' },
    brake: { width: .21, length: 1.65, color: '#ff8172' },
  };
  for (let d = Math.max(1.6, from); d < Math.min(event.length - 1.8, to); d += 2.28) {
    const corner = event.corners.find(c => d >= c.approach && d < c.holdUntil);
    const style = !corner ? styles.open : d < corner.entry.distance ? styles.lift : styles.brake;
    const end = Math.min(event.length - .6, d + style.length);
    const edge = style.width + .035;
    ribbon(line, event.path, -edge, edge, ROAD_Y + .018, '#324736', d, end);
    ribbon(line, event.path, -style.width, style.width, ROAD_Y + .020, style.color, d, end);
  }
  return line;
}

export function makeBenchmark(event, vehicle = 'bike', drive = null, useBuildPace = false) {
  const samples = [], splits = [], dt = benchmarkRules.step, path = event.path;
  const cycling = vehicle === 'bike', tuning = drive ?? (cycling ? stockBike : vehicleChoices[vehicle]);
  const top = cycling ? (drive ? drive.roadSpeed * benchmarkRules.tunedBikeSpeedScale : benchmarkRules.stockBikeSpeed) : tuning.roadSpeed * benchmarkRules.poweredSpeedScale;
  const acceleration = cycling ? benchmarkRules.bikeAcceleration * (drive?.force ?? 1) : benchmarkRules.poweredAcceleration * tuning.force;
  const query = createWorldQuery(event.campus, event.mapRevision);
  const variedSurface = query.hasSurfaceKinds;
  const gravelTop = cycling ? bicycleGravelSpeed(tuning) : tuning.gravelSpeed ?? Math.min(tuning.roadSpeed, tuning.grassSpeed * 1.18);
  const interval = recordingRules(vehicle).interval;
  const cornerPace = useBuildPace ? tuning.cornerPace : vehicle === 'trail' ? Math.sqrt(tuning.roadGrip / stockBike.roadGrip) : 1;
  const braking = benchmarkRules.braking * (useBuildPace ? tuning.brakePower : 1);
  let distance = -benchmarkRules.startOffset, speed = 0, time = 0, last = 0, gateIndex = 0;
  const pose = (at, velocity, t) => {
    const f = courseFrame(path, Math.max(0, at));
    const p = at < 0 ? add(event.gates[0].p, scale(event.gates[0].f, at)) : f.p;
    const next = courseFrame(path, Math.max(0, at) + 5).f;
    const turn = Math.atan2(cross(f.f, next)[1], dot(f.f, next));
    return packPose(t, {
      position: query.courseGround(event, add(p, scale(f.side, .92))), heading: Math.atan2(f.f[2], f.f[0]), speed: velocity,
      travel: at + benchmarkRules.startOffset, steering: clamp(-turn * 2.2, -.86, .86),
    }, query.rideElevation);
  };
  samples.push(pose(distance, speed, 0));
  while (distance < event.length) {
    const sample = courseFrame(path, distance + 1.2);
    const grade = variedSurface && !event.flyover
      ? (query.rideElevation(sample.p[0] + sample.f[0] * .5, sample.p[2] + sample.f[2] * .5) -
        query.rideElevation(sample.p[0] - sample.f[0] * .5, sample.p[2] - sample.f[2] * .5))
      : event.elevation || event.flyover ? query.riderGrade(query.courseGround(event, sample.p), Math.atan2(sample.f[2], sample.f[0])) : 0;
    const material = query.courseSurfaceKind(event, sample.p);
    const surfaceTop = material === 'paved' ? top : material === 'gravel' ? gravelTop : tuning.grassSpeed;
    const pace = Math.min(surfaceTop * (1 - clamp(grade * 1.45, 0, .23)), plannedSpeed(event, distance + 1.2) * .96 * cornerPace + .22);
    speed += clamp(pace - speed, -braking * dt, (acceleration - 9.81 * grade) * dt);
    const next = distance + speed * dt;
    while (event.gates[gateIndex] && event.gates[gateIndex].distance <= next) {
      const f = clamp((event.gates[gateIndex].distance - distance) / Math.max(.00001, next - distance), 0, 1);
      splits.push(time + f * dt * 1000); gateIndex++;
    }
    distance = next; time += dt * 1000;
    if (time - last >= interval && distance < event.length) {
      samples.push(pose(distance, speed, time)); last = time;
    }
  }
  time = splits.at(-1);
  samples.push(pose(event.length, 0, time));
  return { time, splits, samples, kind: '基准影子' };
}

/** @param {string | null} [environment] */
export function readRecord(event, key, vehicle = 'bike', environment = null, storage = bindGameplayProfile().storage, includeReplayDetails = true) {
  try {
    const raw = storage?.getItem(key);
    if (!raw || raw.length > recordRules.maxBytes) return null;
    const group = personalGroupConditions(key);
    const score = group && readGroupedPersonalResult(raw, key, event);
    const r = group ? score?.run : JSON.parse(raw);
    if (!r || r.unranked || r.blind || score?.reason || !validResultTiming(r.time, r.splits, event.gates.length, group ? 0 : null) ||
        r.time > recordingRules(vehicle).limit) return null;
    if (environment !== null && (r.environment !== environment || r.vehicle !== vehicle)) return null;
    if (!group && !validReplay(r, event.gates.length)) return null;
    const result = { ...r, ...(score && { medals: score.medals }) };
    if (includeReplayDetails) {
      result.corners = validCornerScores(r.corners, event.corners.length, r.time)
        ? r.corners : r.samples?.length ? referenceCornerScores(event, r, vehicle) : [];
      result.kind = '个人最佳影子';
    }
    return result;
  } catch { return null; }
}

/** @param {string | null} [environment] */
export function loadBest(event, vehicle = 'bike', environment = null, storage = bindGameplayProfile().storage, includeReplayDetails = true) {
  if (environment !== null) {
    if (!knownRaceEnvironmentKey(environment)) return null;
    const key = checkpointRecordKey(event, vehicle, environment);
    return personalGroupConditions(key) ? readRecord(event, key, vehicle, environment, storage, includeReplayDetails) : null;
  }
  return readRecord(event, checkpointRecordKey(event, vehicle), vehicle, null, storage, includeReplayDetails) ??
    readRecord(event, recordKey(event, vehicle), vehicle, null, storage, includeReplayDetails) ??
    (vehicle === 'bike' && event.oldKey ? readRecord(event, event.oldKey, vehicle, null, storage, includeReplayDetails) : null);
}

/** Read historical result metadata without promoting archived times into the active leaderboard. */
export function personalResultHistory(event, vehicle, environment, storage = bindGameplayProfile().storage) {
  if (!storage) return [];
  const current = personalConditions(event, vehicle, environment);
  const activeKey = checkpointRecordKey(event, vehicle, environment);
  const base = legacyCheckpointRecordKey(event, vehicle);
  const keys = storage.keys?.() ?? Array.from({ length: storage.length }, (_, index) => storage.key(index));
  const rows = [];
  for (const key of keys) {
    if (!key || key === activeKey) continue;
    const group = personalGroupConditions(key);
    if (!group || group.mapId !== current?.mapId || group.routeKey !== current?.routeKey ||
        group.environmentKey !== environment || group.vehicle !== vehicle) continue;
    const result = readGroupedPersonalResult(storage.getItem(key), key, event);
    if (result) rows.push({
      ...result, reason: result.reason || (current && scoreDifference(group, current)) || '规则未核实',
    });
  }
  for (const key of new Set([legacyCheckpointRecordKey(event, vehicle, environment), base, recordKey(event, vehicle),
    ...(vehicle === 'bike' && event.oldKey ? [event.oldKey] : [])])) {
    try {
      const run = JSON.parse(storage.getItem(key));
      if (run && !run.unranked && !run.blind && (!run.vehicle || run.vehicle === vehicle) &&
          validResultTiming(run.time, run.splits, undefined, null) && run.time <= recordingRules(vehicle).limit) {
        rows.push({ run, conditions: null, medals: [], reason: '规则未核实' });
      }
    } catch {}
  }
  return rows.sort((a, b) => a.run.time - b.run.time);
}

export function splitLabel(delta) {
  return Math.abs(delta) < 23 ? '与影子持平' : (delta < 0 ? '领先 ' : '落后 ') + (Math.abs(delta) / 1000).toFixed(2) + ' 秒';
}

const motorBenchmarks = new WeakMap();

export function vehicleBenchmark(event, vehicle) {
  if (vehicle === 'bike') return { run: event.benchmark, medals: event.medalTimes };
  let cache = motorBenchmarks.get(event);
  if (!cache) { cache = new Map(); motorBenchmarks.set(event, cache); }
  if (!cache.has(vehicle)) {
    const run = makeBenchmark(event, vehicle);
    run.corners = referenceCornerScores(event, run, vehicle);
    const medals = Object.fromEntries(recordRules.medalOrder.map((name, i) =>
      [name, Math.round(run.time * recordRules.poweredMedalScales[i] / 10) * 10]));
    cache.set(vehicle, { run, medals });
  }
  return cache.get(vehicle);
}

export function hasVehicleBenchmark(event, vehicle = 'bike') {
  return vehicle === 'bike' ? Boolean(event && Object.getOwnPropertyDescriptor(event, 'benchmark')?.value) : Boolean(motorBenchmarks.get(event)?.has(vehicle));
}

// Keep fixed-course properties compatible with existing replay, map and medal consumers.
export function deferCourseBenchmarks(event) {
  for (const name of ['corners', 'benchmark', 'medalTimes']) {
    Object.defineProperty(event, name, {
      configurable: true, enumerable: true,
      get() {
        initCourseBenchmarks([event]);
        return event[name];
      },
      set(value) {
        Object.defineProperty(event, name, { configurable: true, enumerable: true, writable: true, value });
      },
    });
  }
}

export function initCourseBenchmarks(courseList) {
  for (const event of courseList) {
    event.corners = brakingCorners(event);
    event.benchmark = makeBenchmark(event);
    event.benchmark.corners = referenceCornerScores(event, event.benchmark);
    event.medalTimes = Object.fromEntries(recordRules.medalOrder.map((m, i) =>
      [m, Math.round(event.benchmark.time * event.thresholds[i] / 10) * 10]));
  }
}

export function authorMedalTime(event, vehicle = 'bike') {
  const { medals } = vehicleBenchmark(event, vehicle);
  return Math.round(medals.gold * recordRules.authorScale / 10) * 10;
}

export function medalTier(event, ms, vehicle = 'bike') {
  if (!Number.isFinite(ms)) return '';
  return awardTier(ms, courseMedalThresholds(event, vehicle));
}

export function courseMedalThresholds(event, vehicle = 'bike') {
  const { medals } = vehicleBenchmark(event, vehicle);
  return { author: authorMedalTime(event, vehicle), gold: medals.gold, silver: medals.silver, bronze: medals.bronze };
}

export function medalName(event, ms, vehicle = 'bike') {
  return MEDAL_LABELS[medalTier(event, ms, vehicle)] ?? '';
}

export function trialMedal(trial) {
  return MEDAL_LABELS[trial.lastRun?.medals?.[0]?.tier] ?? '';
}

function currentCourseRuns(event, vehicle, storage, sessionRecords, includeDetails) {
  const current = personalConditions(event, vehicle, raceEnvironmentKey(event), RIDE_RULES_REVISION);
  const runs = new Map();
  const consider = (key, run, group) => {
    if (!run || !group || group.mapId !== current?.mapId || group.routeKey !== current?.routeKey ||
        group.vehicle !== vehicle || group.rulesRevision !== RIDE_RULES_REVISION) return;
    runs.set(key, run);
  };
  if (storage) {
    const keys = storage.keys?.() ?? Array.from({ length: storage.length }, (_, index) => storage.key(index));
    for (const key of keys) {
      if (!key) continue;
      const group = personalGroupConditions(key);
      if (!group || group.mapId !== current?.mapId || group.routeKey !== current?.routeKey ||
          group.vehicle !== vehicle || group.rulesRevision !== RIDE_RULES_REVISION) continue;
      const loaded = loadBest(event, vehicle, group.environmentKey, storage, includeDetails);
      if (loaded) consider(key, loaded, group);
    }
  }
  if (sessionRecords) {
    for (const [key, run] of sessionRecords) consider(key, run, personalGroupConditions(key));
  }
  return [...runs.values()];
}

function collectCourseAchievement(event, includeDetails) {
  let bestTier = '';
  let bestBike = null;
  let primaryRun = null;
  let primaryMedal = null;
  let currentTime = null;
  const history = [];
  const race = worldState.race;
  const storage = bindGameplayProfile().storage;
  const environment = raceEnvironmentKey(event);
  const displayEnvironment = includeDetails && race?.event.campus === event.campus && race.event.id === event.id &&
    courseVariantSuffix(race.event.variant) === courseVariantSuffix(event.variant) ? race.recordEnvironment ?? environment : environment;
  for (const veh of ['bike', 'ebike', 'chair', 'trail']) {
    const allCurrent = currentCourseRuns(event, veh, storage, race?.sessionRecords, includeDetails);
    const related = personalResultHistory(event, veh, displayEnvironment, storage);
    const allCurrentAwards = allCurrent.flatMap(run => (run.medals ?? []).map(award => ({ run, award })));
    const bestCurrentAward = allCurrentAwards.sort((a, b) =>
      MEDAL_RANKS[b.award.tier] - MEDAL_RANKS[a.award.tier] || a.award.time - b.award.time)[0];
    const verifiedMedal = bestCurrentAward?.award ?? null;
    const verifiedTier = verifiedMedal?.tier ?? '';
    const earnedHistory = displayEnvironment === environment ? related : personalResultHistory(event, veh, environment, storage);
    const recordedAwards = earnedHistory.flatMap(item => item.medals.map(award => ({ run: item.run, award })));
    let thresholds = null;
    const getThresholds = () => (thresholds ??= courseMedalThresholds(event, veh));
    const legacyAwards = earnedHistory.flatMap(item => {
      if (item.conditions || !item.run || item.run.unranked || item.medals.length) return [];
      const award = earnedMedal('legacy', item.run.time, getThresholds());
      return award ? [{ run: item.run, award }] : [];
    });
    const bestRecorded = recordedAwards.sort((a, b) =>
      MEDAL_RANKS[b.award.tier] - MEDAL_RANKS[a.award.tier] || a.award.time - b.award.time)[0];
    const bestLegacy = legacyAwards.sort((a, b) =>
      MEDAL_RANKS[b.award.tier] - MEDAL_RANKS[a.award.tier] || a.award.time - b.award.time)[0];
    const historicalMedal = bestLegacy && (!bestRecorded || MEDAL_RANKS[bestLegacy.award.tier] > MEDAL_RANKS[bestRecorded.award.tier])
      ? bestLegacy : bestRecorded;
    const historical = historicalMedal?.run ?? related[0]?.run;
    const historicalTier = historicalMedal?.award.tier ?? '';
    const keepHistorical = MEDAL_RANKS[historicalTier] > MEDAL_RANKS[verifiedTier];
    const tier = keepHistorical ? historicalTier : verifiedTier;
    if (!includeDetails) {
      if (MEDAL_RANKS[tier] > MEDAL_RANKS[bestTier]) bestTier = tier;
      continue;
    }
    const key = checkpointRecordKey(event, veh, environment);
    const bestCurrent = allCurrent.reduce((best, run) => !best || run.time < best.time ? run : best, null) ??
      race?.sessionRecords?.get(key) ?? loadBest(event, veh, environment, storage);
    const displayed = displayEnvironment === environment ? bestCurrent : loadBest(event, veh, displayEnvironment, storage) ?? bestCurrent;
    history.push(...related.map(item => ({ ...item, vehicle: veh })));
    if (displayed && (currentTime === null || displayed.time < currentTime)) currentTime = displayed.time;
    const run = keepHistorical ? historical : bestCurrentAward?.run ?? bestCurrent ?? historical;
    if (!run) continue;
    if (veh === 'bike') bestBike = run;
    const receipt = keepHistorical ? historicalMedal?.award : verifiedMedal;
    const previousThresholds = receipt && JSON.stringify(receipt.thresholds) !== JSON.stringify(getThresholds());
    if (MEDAL_RANKS[tier] > MEDAL_RANKS[bestTier] || (!primaryRun && !bestTier)) {
      bestTier = tier;
      primaryRun = run;
      primaryMedal = receipt ? { ...receipt, historical: keepHistorical || previousThresholds } : null;
    } else if (MEDAL_RANKS[tier] === MEDAL_RANKS[bestTier] && tier && primaryRun && run.time < primaryRun.time) {
      primaryRun = run;
      primaryMedal = receipt ? { ...receipt, historical: keepHistorical || previousThresholds } : null;
    }
  }
  if (!includeDetails) return { tier: bestTier };
  const displayRun = bestBike ?? primaryRun;
  return {
    tier: bestTier,
    label: MEDAL_LABELS[bestTier] ?? '',
    time: displayRun?.time ?? null,
    currentTime,
    medal: primaryMedal,
    history: history.sort((a, b) => a.run.time - b.run.time),
    authorMs: authorMedalTime(event, 'bike'),
    goldMs: event.medalTimes.gold,
  };
}

export function bestCourseAchievement(event) {
  return collectCourseAchievement(event, true);
}

export function courseMedalSummary(coursesMap = worldState.coursesByCampus) {
  const rows = Object.fromEntries(Object.keys(coursesMap ?? {}).map(id => [id, []]));
  let total = 0, cleared = 0, bronzePlus = 0, silverPlus = 0, goldPlus = 0, authorCount = 0;
  for (const campus of Object.keys(rows)) {
    for (const event of coursesMap?.[campus] ?? []) {
      total++;
      const res = bestCourseAchievement(event);
      if (res.time !== null) cleared++;
      const rank = MEDAL_RANKS[res.tier];
      if (rank >= 1) bronzePlus++;
      if (rank >= 2) silverPlus++;
      if (rank >= 3) goldPlus++;
      if (rank >= 4) authorCount++;
      rows[campus].push({ event, ...res });
    }
  }
  return { total, cleared, bronzePlus, silverPlus, goldPlus, authorCount, rows };
}

/**
 * Count eligible medals without opening replay details or comparing saved awards against today's thresholds.
 * @param {typeof worldState.coursesByCampus} [coursesMap]
 * @returns {{ goldPlus: number, authorCount: number }}
 */
export function coursePaintStats(coursesMap = worldState.coursesByCampus) {
  let goldPlus = 0, authorCount = 0;
  for (const courses of Object.values(coursesMap ?? {})) {
    for (const event of courses ?? []) {
      const { tier } = collectCourseAchievement(event, false);
      if (MEDAL_RANKS[tier] >= MEDAL_RANKS.gold) goldPlus++;
      if (tier === 'author') authorCount++;
    }
  }
  return { goldPlus, authorCount };
}

/** @param {string} paintId @param {{ goldPlus: number, authorCount: number } | null} [summary] */
export function isPaintUnlocked(paintId, summary = null) {
  const paint = bicyclePaints?.[paintId];
  if (!paint?.unlock) return true;
  const stats = summary ?? coursePaintStats();
  if (paintId === 'amethyst') return stats.goldPlus >= 6 || stats.authorCount >= 1;
  if (paintId === 'obsidian') return stats.authorCount >= 1;
  return true;
}

const courseGuideIndexes = new WeakMap();

export function guideProgressAt(event, position, heading, previousDistance, nextGate, worldQuery = null) {
  const radius = event.cityAccess ? 15 : 8.5;
  let guide = courseGuideIndexes.get(event);
  if (!guide) {
    const finish = event.gates.at(-1);
    const rows = event.markers.at(-1).distance < finish.distance
      ? [...event.markers, finish] : event.markers;
    guide = indexStreets([{ rows, width: radius }]);
    courseGuideIndexes.set(event, guide);
  }

  const [x, y, z] = position, hx = Math.cos(heading), hz = Math.sin(heading);
  const rise = event.flyover ? y - (worldQuery ?? createWorldQuery(event.campus, event.mapRevision)).rideElevation(x, z) - ROAD_Y : 0;
  const from = event.gates[nextGate - 1]?.distance ?? 0;
  const to = event.gates[nextGate].distance;
  let best = Infinity, progress = null;
  for (const segment of guide.get(streetCell(x, z)) ?? []) {
    const { dx, dz, ratio, path, row } = segment;
    const a = path.rows[row - 1], b = path.rows[row];
    if (b.distance < from || a.distance > to) continue;
    const span = b.distance - a.distance;
    const first = Math.max(0, (from - a.distance) / span);
    const last = Math.min(1, (to - a.distance) / span);
    const ox = x - segment.x, oz = z - segment.z;
    const t = clamp((ox * dx + oz * dz) * ratio, first, last);
    const gap = (ox - dx * t) ** 2 + (oz - dz * t) ** 2;
    if (gap > radius ** 2) continue;
    if (event.flyover && Math.abs(rise - mix(a.rise, b.rise, t)) > 1.25) continue;
    const distance = mix(a.distance, b.distance, t);
    const alignment = (hx * dx + hz * dz) * Math.sqrt(ratio);
    const score = gap + 17 * (1 - alignment) + Math.min(28, ((distance - previousDistance) / 12) ** 2);
    if (score < best) {
      best = score;
      progress = distance;
    }
  }
  return progress;
}

export function crossesRaceLine(gate, previous, position, event, query) {
  const margin = gate.rise > .4 ? .6 : 1.6;
  const dx = position[0] - gate.p[0], dz = position[2] - gate.p[2];
  if (dx * dx + dz * dz > (gate.half + margin + .35) ** 2) return null;
  const crossed = crossesGate(gate, previous, position, margin);
  if (crossed === null) return null;
  const [x, y, z] = lerpPoint(previous, position, crossed);
  const deck = query.flyoverAt(x, z);
  if (!event.flyover && deck === null) return crossed;
  if (gate.rise > .4 && deck === null) return null;
  return Math.abs(y - query.courseGround(event, [x, ROAD_Y, z], gate.rise)[1]) <= .95 ? crossed : null;
}

function sampleTravelAtTime(samples, time) {
  let lo = 0, hi = samples.length - 1;
  if (time <= samples[0][0]) return { idx: 0, travel: samples[0][6] };
  if (time >= samples[hi][0]) return { idx: hi, travel: samples[hi][6] };
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid][0] <= time) lo = mid;
    else hi = mid;
  }
  const a = samples[lo], b = samples[hi];
  const f = clamp((time - a[0]) / Math.max(1e-5, b[0] - a[0]), 0, 1);
  return { idx: lo, travel: mix(a[6], b[6], f) };
}

function sampleTimeAtTravel(samples, targetTravel, loIdx, hiIdx) {
  let lo = loIdx, hi = hiIdx;
  if (targetTravel <= samples[lo][6]) return samples[lo][0];
  if (targetTravel >= samples[hi][6]) return samples[hi][0];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid][6] <= targetTravel) lo = mid;
    else hi = mid;
  }
  const a = samples[lo], b = samples[hi];
  const f = clamp((targetTravel - a[6]) / Math.max(1e-5, b[6] - a[6]), 0, 1);
  return mix(a[0], b[0], f);
}

export function liveDeltaMs(raceObj) {
  if (!raceObj || raceObj.phase !== 'race') return null;
  const gates = raceObj.event?.gates;
  const refSplits = raceObj.reference?.splits;
  const next = raceObj.nextGate;
  if (!gates || !refSplits || next <= 0 || next >= gates.length) return null;
  const prevGate = gates[next - 1], nextGate = gates[next];
  const refPrev = refSplits[prevGate.index], refNext = refSplits[nextGate.index];
  if (!Number.isFinite(refPrev) || !Number.isFinite(refNext) || refNext <= refPrev) return null;
  const span = Math.max(1, nextGate.distance - prevGate.distance);
  const frac = clamp((raceObj.progressEstimate - prevGate.distance) / span, 0, 1);
  let refTime = mix(refPrev, refNext, frac);
  const samples = raceObj.reference?.samples;
  if (Array.isArray(samples) && samples.length >= 2) {
    const start = sampleTravelAtTime(samples, refPrev);
    const end = sampleTravelAtTime(samples, refNext);
    const hiIdx = Math.min(samples.length - 1, end.idx + 1);
    if (end.travel > start.travel + 0.5 && hiIdx > start.idx) {
      const targetTravel = mix(start.travel, end.travel, frac);
      refTime = clamp(sampleTimeAtTravel(samples, targetTravel, start.idx, hiIdx), refPrev, refNext);
    }
  }
  const practiceOffset = (raceObj.practice?.fromGate > 0) ? (refSplits[raceObj.practice.fromGate] ?? 0) : 0;
  return raceObj.elapsed - (refTime - practiceOffset);
}

export function rideableCut(start, end, distance, cityAccess = false, campus = 'szu') {
  const steps = Math.ceil(distance / .82);
  let totalVerge = 0, consecutiveVerge = 0;
  for (let i = 0; i <= steps; i++) {
    const [x, , z] = lerpPoint(start, end, i / steps);
    if (!safeToRide(x, z, cityAccess, false, campus)) return false;
    if (surfaceAt(x, z, cityAccess, campus)) consecutiveVerge = 0;
    else {
      totalVerge += distance / steps;
      consecutiveVerge += distance / steps;
      if (consecutiveVerge > 3.4 || totalVerge > Math.min(5, distance * .32)) return false;
    }
  }
  return true;
}

export function buildCornerCuts(event) {
  const cuts = [];
  const spacing = event.markerStep * .5;
  for (const bend of event.corners) {
    const first = Math.max(.5, bend.approach - spacing);
    const last = Math.min(event.length - 1, bend.exit.distance + 11);
    for (let from = first; from <= bend.holdUntil - 2; from += spacing) {
      const start = along(event.path, from);
      const gateIndex = event.gates.findIndex(gate => gate.distance > from);
      for (let to = from + 4 * spacing; to <= Math.min(last, from + (event.campus === 'ucl' ? 48 : 40)); to += spacing) {
        const end = along(event.path, to);
        const direct = Math.hypot(end[0] - start[0], end[2] - start[2]);
        const saved = to - from - direct;
        if (direct < 4 || saved < Math.min(2.65, (to - from) * .075)) continue;
        const gate = event.gates[gateIndex];
        const crossesCheckpoint = to >= gate.distance;
        if (crossesCheckpoint &&
            (to >= event.gates[gateIndex + 1].distance || crossesGate(gate, start, end) === null)) continue;
        if (!rideableCut(start, end, direct, event.cityAccess, event.campus)) continue;
        cuts.push({ from, to, path: travelTable([start, end], 2.4) });
      }
    }
  }
  return cuts;
}
