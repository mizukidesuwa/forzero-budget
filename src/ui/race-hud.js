// @ts-check
import { trialMedal } from '../race/records.js';
import { aiRank } from '../race/rivals.js';
import { activeStage } from '../race/race-review.js';
import { vehicleChoices } from '../ride/vehicles.js';
import { plannedSpeed } from '../world/geometry.js';
import { checkpointLabel, message, translate } from './language.js';
import { budgetLabel, gapTone, signedSeconds } from './presentation-text.js';

/** @typedef {import('../race/time-trial.js').TimeTrial} TimeTrial */
/** @typedef {import('./scene-hud.js').HudCheckpoint} HudCheckpoint */
/** @typedef {import('./scene-hud.js').HudCallout} HudCallout */

/** @param {TimeTrial} race @param {{timed: boolean, freeRiding: boolean, now: number, touch: boolean, online: boolean}} context */
export function describeRaceNavigation(race, { timed, freeRiding, now, touch, online }) {
  let route = '', mapHint = '', warning = '';
  if (timed) {
    const event = race.event;
    const gate = event.gates[race.nextGate];
    if (gate) {
      const leg = activeStage(event, race.nextGate);
      const label = gate.index === 0 ? '起点' : gate.index === event.gates.length - 1 ? '终点' : '下一站';
      mapHint = checkpointLabel(leg?.name ?? label) + ' ' + checkpointLabel(gate.name);
      if (race.phase !== 'count') {
        const [x, , z] = race.rider.position;
        const distance = (leg || event.networkEdges) && race.onGuide ? Math.max(0, Math.round(gate.distance - race.progressEstimate)) :
          Math.round(Math.hypot(gate.p[0] - x, gate.p[2] - z));
        route = mapHint + ' ' + message`${distance} 米`;
      }
    }
    if (race.phase === 'race' && race.elapsed - race.lastRejoin < 1250) {
      warning = race.rejoinReason ? message`${translate(race.rejoinReason)}，已回赛道，罚时 2 秒` : translate('罚时 2 秒');
    } else if (race.phase === 'race' && gate && race.missedGate) {
      const number = translate(gate.number);
      warning = touch ? (online ? message`漏过检查点 ${number}，从设置回赛道` : message`漏过检查点 ${number}，从菜单回赛道`) :
        message`漏过检查点 ${number}（${checkpointLabel(gate.name)}） 按 F 回赛道`;
    } else if (race.phase==='race' && event.networkEdges && !online && !race.practice && race.recordRules &&
        race.recordRules.limit-race.elapsed<=60000) {
      warning=message`工坊比赛剩余 ${Math.ceil((race.recordRules.limit-race.elapsed)/1000)} 秒`;
    }
  } else if (freeRiding && race.freeHazardNotice && now < race.freeHazardNotice.until) {
    warning = translate(race.freeHazardNotice.text);
  }
  return { route, mapHint, warning };
}

/** @param {TimeTrial} race @param {boolean} enabled */
export function describeBrakeAdvice(race, enabled) {
  if (!enabled || race.phase !== 'race' || race.paused || !race.onGuide || race.nextGate <= 0) return '';
  const { event, rider, progressEstimate } = race;
  /** @type {{ approach: number, holdUntil: number, entry: { distance: number } }[]} */
  const corners = event.corners;
  const corner = corners.find(c => progressEstimate >= c.approach && progressEstimate < c.holdUntil);
  if (!corner) return '';
  const vehicle = /** @type {keyof typeof vehicleChoices} */ (rider.vehicle);
  const drive = vehicle === 'bike' ? race.bike : (rider.tuning ?? vehicleChoices[vehicle]);
  const advised = Math.min(drive.roadSpeed, plannedSpeed(event, progressEstimate + 4.7) * (drive.cornerPace ?? 1));
  if (rider.speed < advised + .45) return '';
  const action = progressEstimate < corner.entry.distance ? '收力' : '刹车';
  return message`${translate(action)} 建议 ${Math.round(advised * 3.6)} km/h`;
}

/** @param {TimeTrial} race @param {boolean} timed @returns {{checkpoint: HudCheckpoint | null, checkpointPulse: boolean}} */
export function describeCheckpoint(race, timed) {
  const gatePass = race.lastGatePass;
  if (!timed || race.phase !== 'race' || !gatePass || race.elapsed - gatePass.at >= 1450) {
    return { checkpoint: null, checkpointPulse: false };
  }
  const checkpointPulse = race.elapsed - gatePass.at < 520;
  if (gatePass.index === 0) return { checkpoint: null, checkpointPulse };
  const gap = gatePass.sectorDelta ?? gatePass.delta;
  const gapText = gap == null ? '' : ' ' + message`${signedSeconds(gap)} 秒`;
  return {
    checkpoint: { text: message`检查点 ${translate(gatePass.number)} ${checkpointLabel(gatePass.name)}${gapText}`, tone: gapTone(gap) },
    checkpointPulse,
  };
}

/**
 * @param {TimeTrial} race
 * @param {{clock: string, online: boolean, timeLabel: (ms: number) => string, friendResult: (opponent: NonNullable<TimeTrial['opponent']>, elapsed: number) => string}} context
 * @returns {HudCallout | null}
 */
export function describeRaceCallout(race, { clock, online, timeLabel, friendResult }) {
  if (race.paused) return { mode: 'paused', title: translate('已暂停'), value: '', action: translate('继续骑行') };
  if (race.phase === 'done') {
    const ai = aiRank(race);
    const rank = ai ? message`第 ${ai.rank} / ${ai.total} 名` : translate(trialMedal(race));
    const practiceBest = race.practice ? race.practiceBest.get(race.practice.key) : null;
    const record = race.rewoundPractice ? translate('已使用倒回，本段不计最佳') :
      race.practice ? (race.record ? translate('刷新本段最佳') : message`本段最佳 ${timeLabel(practiceBest)}`) :
      race.saveError === 'quota' ? translate('空间已满，成绩未保存。可导出备份。') :
      online ? translate('房间成绩') : race.record ? translate('刷新当前规则最佳') :
      race.best === null ? '' : message`当前规则最佳 ${timeLabel(race.best)}`;
    let duel = race.opponent ? friendResult(race.opponent, race.elapsed) : '';
    if (race.opponent && race.extraOpponents?.length) {
      const beats = [race.opponent, ...race.extraOpponents].filter(opponent => race.elapsed < opponent.time).length;
      duel = message`${duel}（击败 ${beats}/${1 + race.extraOpponents.length}）`;
    }
    const result = race.challengeRun ? translate('挑战完成') : race.unranked ? translate('娱乐改装不计榜') : ai ?
      (race.aiWinCount !== null ? message`战胜 AI 累计 ${race.aiWinCount} 胜` :
        ai.rank === 1 ? translate('战胜 AI') : translate('AI 赛独立成绩')) : record;
    return {
      mode: 'done', title: translate('完赛'), value: clock, detail: [
        duel, rank, !online && !race.unranked && !race.challengeRun && !ai && race.recordBudget && budgetLabel(race.recordBudget), result,
      ].filter(Boolean).join(' '),
      action: online ? '' : translate(race.practice ? '再练本段' : '再跑一次'), review: !race.practice,
    };
  }
  if (race.phase === 'count') {
    const count = Math.ceil(race.countdown ?? 0);
    if (count > 0) {
      return { mode: 'count', title: '', value: String(count), large: true,
        detail: race.unranked ? translate('娱乐改装不计榜') : '' };
    }
    return { mode: 'count', title: '', value: translate('出发'), large: true };
  }
  if (race.phase === 'race' && race.elapsed < 610) return { mode: 'race', title: '', value: translate('出发'), large: true };
  return null;
}
