import { clamp } from '../core/math.js';
import { getActiveCampus, worldState } from '../core/state.js';
import { bindGameplayProfile, getGameplayProfileId } from '../core/gameplay-profiles.js';
import { blindNavRules } from '../data/modes.js';
import { cliffHazardAt, safeToRide, waterHazardAt } from '../world/query.js';
import { appendNightAttempt, defaultBlindProgress, nightAttemptFromResult, parseNightProgress } from './night-results.js';

const ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
const DIRECTIONS = ['正前', '右前', '右侧', '右后', '正后', '左后', '左侧', '左前'];

function readBlindProgress(storage) {
  try {
    return parseNightProgress(storage?.getItem(blindNavRules.storageKey)) ?? defaultBlindProgress();
  } catch {
    return defaultBlindProgress();
  }
}

function saveBlindProgress(progress, storage) {
  try { storage?.setItem(blindNavRules.storageKey, JSON.stringify(progress)); } catch {}
  worldState.hooks.scheduleSave?.();
}

export function relativeBearing(rider, targetPosition) {
  if (!rider?.position || !targetPosition) return null;
  const dx = targetPosition[0] - rider.position[0];
  const dz = targetPosition[2] - rider.position[2];
  const distance = Math.round(Math.hypot(dx, dz));
  const rawAngle = Math.atan2(dz, dx) - (rider.heading ?? 0);
  const relAngle = Math.atan2(Math.sin(rawAngle), Math.cos(rawAngle));
  const step = ((Math.round(relAngle / (Math.PI / 4)) % 8) + 8) % 8;
  const pan = clamp(Math.sin(relAngle), -1, 1);
  return { arrow: ARROWS[step], label: DIRECTIONS[step], distance, relAngle, pan };
}

export function nightBellTarget(race) {
  if (race.phase !== 'race' && race.phase !== 'count') return null;
  const gate = race.event.gates[race.nextGate];
  if (!gate) return null;
  if (race.phase === 'race' && race.onGuide && race.nextGate > 0) {
    const progress = race.progressEstimate;
    for (const bend of race.event.corners) {
      if (bend.entry.distance <= progress) continue;
      if (bend.entry.distance > Math.min(gate.distance, progress + blindNavRules.roadbookLookAhead)) break;
      const [ax, , az] = bend.entry.f, [bx, , bz] = bend.exit.f;
      const angle = Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
      if (Math.abs(angle) < blindNavRules.roadbookTurnFloor) continue;
      const tight = Math.abs(angle) >= blindNavRules.roadbookTightTurn;
      const label = angle > 0 ? (tight ? '右急弯' : '右弯') : (tight ? '左急弯' : '左弯');
      return { position: bend.entry.p, label };
    }
  }
  return { position: gate.p, label: gate.name ?? '' };
}

/** Pure state machine for Night Blind Run navigation modifier. */
export function createBlindNav() {
  const profiles = new Map();
  function progressFor(profile) {
    if (!profiles.has(profile.id)) profiles.set(profile.id, readBlindProgress(profile.storage));
    return profiles.get(profile.id);
  }
  return {
    enabled: false,
    active: false,
    savedWeather: null,
    bellPulseUntilMs: -Infinity,
    bellCooldownUntilMs: -Infinity,
    bellTarget: null,
    sonarAtMs: -Infinity,
    sonarOrigin: null,
    sonarTarget: null,
    roadbook: null,
    roadbookUntilMs: -Infinity,
    announcedCorners: new Set(),
    hazardLabel: '',
    hazardUntilMs: -Infinity,
    hazardCooldownUntilMs: -Infinity,
    get progress() { return progressFor(bindGameplayProfile()); },

    refreshProgress(profileId = getGameplayProfileId()) {
      profiles.delete(profileId);
      return progressFor(bindGameplayProfile(profileId));
    },

    setEnabled(flag) {
      this.enabled = Boolean(flag);
      return this.enabled;
    },

    enter(currentWeatherId, setWeather) {
      if (!this.enabled) return false;
      if (!this.active) this.savedWeather = currentWeatherId || 'day';
      this.active = true;
      this.bellPulseUntilMs = -Infinity;
      this.bellCooldownUntilMs = -Infinity;
      this.bellTarget = null;
      this.sonarAtMs = -Infinity;
      this.sonarOrigin = null;
      this.sonarTarget = null;
      this.roadbook = null;
      this.roadbookUntilMs = -Infinity;
      this.announcedCorners.clear();
      this.hazardLabel = '';
      this.hazardUntilMs = -Infinity;
      this.hazardCooldownUntilMs = -Infinity;
      setWeather?.(blindNavRules.weather);
      return true;
    },

    leave(setWeather) {
      const prior = this.savedWeather;
      const wasActive = this.active;
      this.active = false;
      this.savedWeather = null;
      this.bellPulseUntilMs = -Infinity;
      this.bellCooldownUntilMs = -Infinity;
      this.bellTarget = null;
      this.sonarAtMs = -Infinity;
      this.sonarOrigin = null;
      this.sonarTarget = null;
      this.roadbook = null;
      this.roadbookUntilMs = -Infinity;
      this.announcedCorners.clear();
      this.hazardLabel = '';
      this.hazardUntilMs = -Infinity;
      this.hazardCooldownUntilMs = -Infinity;
      if (wasActive && prior) setWeather?.(prior);
      return wasActive;
    },

    visibility() {
      return {
        hideMinimap: this.active,
        hideBigMap: this.active,
        hideRoute: this.active,
        hideBrakeLine: this.active,
        showTouchBell: this.active,
      };
    },

    clearBellPulse() {
      this.bellPulseUntilMs = -Infinity;
      this.bellCooldownUntilMs = -Infinity;
      this.bellTarget = null;
      this.sonarAtMs = -Infinity;
      this.sonarOrigin = null;
      this.sonarTarget = null;
    },

    sonarState(nowMs) {
      if (!this.active || !this.sonarOrigin) return null;
      const age = nowMs - this.sonarAtMs;
      if (age < 0 || age >= Math.max(blindNavRules.sonarDurationMs, blindNavRules.sonarBeaconMs)) return null;
      return {
        progress: clamp(age / blindNavRules.sonarDurationMs, 0, 1),
        ringActive: age < blindNavRules.sonarDurationMs,
        beaconActive: Boolean(this.sonarTarget) && age < blindNavRules.sonarBeaconMs,
        origin: this.sonarOrigin,
        target: this.sonarTarget,
      };
    },

    updateRoadbook(nowMs, race, query = race?.worldQuery ?? null) {
      if (!this.active || !race || race.phase !== 'race' || !race.onGuide || race.nextGate <= 0) return null;
      const progress = race.progressEstimate;
      for (const bend of race.event?.corners ?? []) {
        if (this.announcedCorners.has(bend.index)) continue;
        const ahead = bend.entry.distance - progress;
        if (ahead <= 0) {
          this.announcedCorners.add(bend.index);
          continue;
        }
        if (ahead > blindNavRules.roadbookAheadMeters) break;
        this.announcedCorners.add(bend.index);
        const [ax, , az] = bend.entry.f, [bx, , bz] = bend.exit.f;
        const angle = Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
        if (Math.abs(angle) < blindNavRules.roadbookTurnFloor) continue;
        const tight = Math.abs(angle) >= blindNavRules.roadbookTightTurn;
        const turn = angle > 0 ? (tight ? '右急弯' : '右弯') : (tight ? '左急弯' : '左弯');
        const exploring = (race.event?.campus ?? getActiveCampus()) === 'szu';
        const surfaceKind = query?.surfaceKindAt?.(bend.entry.p[0], bend.entry.p[2], exploring);
        const grade = query?.riderGrade?.(bend.entry.p, Math.atan2(az, ax)) ?? 0;
        const surface = surfaceKind === 'gravel' ? '碎石' : grade < -.045 ? '下坡' : '';
        const distance = Math.max(5, Math.round(ahead / 5) * 5);
        this.roadbook = { distance, turn, surface };
        this.roadbookUntilMs = nowMs + blindNavRules.roadbookPulseMs;
        return this.roadbook;
      }
      return null;
    },

    triggerBell(nowMs, rider, target = null) {
      if (!this.active || !rider) return { triggered: false, cooldownMs: 0, bearing: null, pan: 0, distance: null };
      this.hazardLabel = '';
      this.hazardUntilMs = -Infinity;
      if (nowMs < this.bellCooldownUntilMs) {
        if (this.bellTarget) this.bellPulseUntilMs = Math.max(this.bellPulseUntilMs, nowMs + 1500);
        return {
          triggered: false,
          cooldownMs: Math.ceil(this.bellCooldownUntilMs - nowMs),
          bearing: this.bellTarget,
          pan: this.bellTarget?.pan ?? 0,
          distance: this.bellTarget?.distance ?? null,
        };
      }
      const bearing = target?.position ? relativeBearing(rider, target.position) : null;
      this.bellTarget = bearing ? { ...bearing, name: target.label ?? '' } : { arrow: '↑', label: '正前', distance: null, relAngle: 0, pan: 0, name: target?.label ?? '' };
      this.sonarAtMs = nowMs;
      this.sonarOrigin = rider.position ? rider.position.slice() : null;
      this.sonarTarget = target?.position ? target.position.slice() : null;
      this.bellPulseUntilMs = nowMs + blindNavRules.bellPulseMs;
      this.bellCooldownUntilMs = nowMs + blindNavRules.bellCooldownMs;
      return {
        triggered: true,
        cooldownMs: 0,
        bearing: this.bellTarget,
        pan: this.bellTarget.pan ?? 0,
        distance: this.bellTarget.distance ?? null,
      };
    },

    tick(nowMs, rider, query = null, campus = getActiveCampus(), playSound = null) {
      if (!this.active || !rider) return null;
      if (nowMs < this.bellPulseUntilMs) return null;
      const speed = Math.abs(rider.speed ?? 0);
      if (speed < 2.2 || nowMs < this.hazardCooldownUntilMs) return null;
      const heading = rider.heading ?? 0;
      const fx = Math.cos(heading), fz = Math.sin(heading);
      const exploring = campus === 'szu';
      const checkSafe = query?.safeToRide
        ? (x, z) => query.safeToRide(x, z, exploring, false)
        : (x, z) => safeToRide(x, z, exploring, false, campus);
      const checkWater = query?.waterHazardAt
        ? (x, z) => query.waterHazardAt(x, z)
        : (x, z) => waterHazardAt(x, z, campus);
      const checkCliff = query?.cliffHazardAt
        ? (x, z, y) => query.cliffHazardAt(x, z, y)
        : (x, z, y) => cliffHazardAt(x, z, y, campus);

      let label = '';
      const closeDist = blindNavRules.hazardProbeDistances[0];
      for (const dist of blindNavRules.hazardProbeDistances) {
        const px = rider.position[0] + fx * dist;
        const pz = rider.position[2] + fz * dist;
        if (checkWater(px, pz) || checkCliff(px, pz, rider.position[1])) {
          label = '前方水域或崖边';
          break;
        }
        if (dist === closeDist && !checkSafe(px, pz)) {
          label = '前方护栏或急界';
          break;
        }
      }
      if (!label && speed >= blindNavRules.hazardTurnSpeedThreshold && Math.abs(rider.steering ?? 0) >= .85) {
        label = '急弯减速注意';
      }
      if (!label) return null;
      this.hazardLabel = label;
      this.hazardUntilMs = nowMs + blindNavRules.hazardPulseMs;
      this.hazardCooldownUntilMs = nowMs + blindNavRules.hazardCooldownMs;
      playSound?.('hazard');
      return label;
    },

    /** @param {Parameters<typeof nightAttemptFromResult>[0]} result @param {Parameters<typeof nightAttemptFromResult>[1]} event */
    recordClear(result, event, profile = bindGameplayProfile()) {
      const progress = progressFor(profile);
      const attempt = result.profileId === profile.id ? nightAttemptFromResult(result, event) : null;
      if (!attempt) return { clears: progress.clears, bestMs: null, isBest: false };
      const alreadyRecorded = Object.hasOwn(progress.attempts, result.attemptId);
      const isBest = appendNightAttempt(progress, result.attemptId, attempt);
      if (!alreadyRecorded) saveBlindProgress(progress, profile.storage);
      return { clears: progress.clears, bestMs: progress.bestByKey[attempt.group] ?? null, isBest };
    },
  };
}

export const BlindNav = createBlindNav();
