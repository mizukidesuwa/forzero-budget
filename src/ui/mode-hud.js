// @ts-check
import { chaseRules, onlineChaseRules } from '../data/modes.js';
import { relativeBearing } from '../race/blind-nav.js';
import { message, translate } from './language.js';
import { courierSummary } from './presentation-text.js';

/**
 * @typedef {import('./scene-hud.js').HudActivity} ActivityHud
 * @typedef {import('./scene-hud.js').HudCallout} CalloutHud
 * @typedef {{activity: ActivityHud, warning: string, callout: CalloutHud | null}} ChaseHud
 * @typedef {import('./scene-hud.js').HudNotice} BlindHud
 * @typedef {{
 *   active: boolean, phase: string, headStartRemainingMs: number, elapsedMs: number,
 *   lastPing: {atMs: number, landmark?: string | null} | null,
 *   lockMs: number, visible: boolean, rejoinAtMs: number,
 *   unranked: boolean, isBest: boolean, bestMs: number | null, progress: {wins: number},
 * }} ShadowChaseState
 * @typedef {{
 *   active: boolean, bellPulseUntilMs: number,
 *   bellTarget: {arrow: string, label: string, distance?: number | null, name?: string | null} | null,
 *   roadbookUntilMs?: number, roadbook?: {distance: number, turn: string, surface?: string} | null,
 *   hazardUntilMs: number, hazardLabel: string,
 * }} BlindState
 * @typedef {{
 *   active: boolean, target: {p: number[], name: string, district: string} | null,
 *   activeOrders?: () => readonly {id: string, p: readonly number[], name: string, district: string}[],
 *   remaining: number, streak: number, summaryText: string, summaryUntil: number,
 *   discoveredCount: (campus: string) => number,
 * }} CourierState
 * @typedef {import('../race/online-chase.js').OnlineChasePeerEvaluation} OnlineChaseView
 */

/**
 * @param {string} racePhase
 * @param {{active: boolean, isRunning: () => boolean}} chase
 */
export function localActivityExitLabel(racePhase, chase) {
  if (chase.active) return chase.isRunning() ? '退出追捕' : '关闭成绩';
  if (racePhase === 'done') return '关闭成绩';
  return racePhase === 'free' ? '' : '退出比赛';
}

/** @param {number} ms */
function secondsRemaining(ms) {
  return Math.max(1, Math.ceil(ms / 1000));
}

/** @param {number} distance */
function approximateDistance(distance) {
  return Math.max(10, Math.round(distance / 10) * 10);
}

/**
 * @param {ShadowChaseState | null | undefined} chase
 * @param {(ms: number) => string} timeLabel
 * @param {boolean} [paused]
 * @returns {ChaseHud | null}
 */
export function getChaseHud(chase, timeLabel, paused = false) {
  if (!chase?.active) return null;

  const elapsed = timeLabel(chase.elapsedMs);
  let title;
  let detail;
  /** @type {CalloutHud | null} */
  let callout = null;
  if (chase.phase === 'headstart') {
    const seconds = secondsRemaining(chase.headStartRemainingMs);
    title = '影子追捕 · 目标先发';
    detail = message`还有 ${seconds} 秒出发追捕`;
    callout = {mode: 'count', title: translate('逃跑者先行中'), value: String(seconds), detail: translate('延迟结束后自由拦截'), large: true};
  } else if (chase.phase === 'active') {
    const age = chase.lastPing ? chase.elapsedMs - chase.lastPing.atMs : Infinity;
    const lockPercent = Math.min(100, Math.floor(100 * chase.lockMs / chaseRules.lockDurationMs));
    let status = translate('寻找逃跑影子');
    if (chase.visible) {
      status = chase.lockMs > 0 ? message`锁定 ${lockPercent}%` : translate('目标已现形');
    } else if (age < chaseRules.pingFadeMs) {
      const spot = translate(chase.lastPing?.landmark || '未知路段');
      status = message`最后目击 · ${spot}（${Math.floor(age / 1000)}s 前）`;
    }
    title = '影子追捕';
    detail = `${elapsed} · ${status}`;
  } else if (chase.phase === 'caught') {
    const record = chase.unranked ? translate('娱乐改装 · 本场不计榜')
      : chase.isBest ? translate('刷新追捕最佳')
        : chase.bestMs !== null ? message`追捕最佳 ${timeLabel(chase.bestMs)}` : '';
    const wins = message`累计 ${chase.progress.wins} 次拦截`;
    title = '影子追捕 · 拦截成功';
    detail = elapsed;
    callout = {mode: 'done', title: translate('拦截成功'), value: elapsed, detail: [record, wins].filter(Boolean).join(' · '), action: translate('再追一次')};
  } else {
    title = '影子追捕 · 目标脱逃';
    detail = elapsed;
    if (chase.phase === 'escaped') {
      callout = {mode: 'done', title: translate('目标已脱逃'), value: elapsed, detail: translate('逃跑者已抵达终点'), action: translate('再追一次')};
    }
  }

  const showRejoin = chase.phase === 'active' && chase.elapsedMs - chase.rejoinAtMs < 1250;
  return {
    activity: {mode: 'shadow-chase', title: translate(title), detail},
    warning: showRejoin ? translate('已回到赛道 · 加 2 秒') : '',
    callout: paused ? {mode: 'paused', title: translate('已暂停'), value: translate('按 P 继续'), action: translate('继续骑行')} : callout,
  };
}

/**
 * @param {OnlineChaseView | null | undefined} view
 * @param {(ms: number) => string} timeLabel
 * @returns {ChaseHud | null}
 */
export function getOnlineChaseHud(view, timeLabel) {
  if (!view?.snap?.active) return null;
  const { snap } = view;

  const isHunter = snap.role === 'hunter';
  const remaining = timeLabel(snap.remainingMs);
  const district = view.district;
  const hunterTitle = district ? '街区捉人 · 猎手' : '联机捉人 · 本轮捉人者';
  const runnerTitle = district ? '街区捉人 · 跑者' : '联机捉人 · 本轮逃跑者';
  let title;
  let detail;
  /** @type {CalloutHud | null} */
  let callout = null;
  if (snap.phase === 'count') {
    const seconds = secondsRemaining(snap.countdownMs);
    title = isHunter ? hunterTitle : runnerTitle;
    detail = message`发车倒计时 ${seconds} 秒`;
    callout = {
      mode: 'count', title: translate(isHunter ? '准备出击（捉人者）' : '准备逃脱（逃跑者）'), value: String(seconds),
      detail: district
        ? translate(isHunter ? '留意触发提示，选路截击。' : '经过 1 或 2，再从 A 或 B 撤离。')
        : translate(isHunter ? '发车后需等待逃跑者先行 6 秒' : '开局即全速拉开距离！'), large: true,
    };
  } else if (snap.hunterLocked) {
    const seconds = secondsRemaining(snap.headStartRemainingMs);
    title = district ? hunterTitle : '联机捉人 · 逃跑者先行';
    detail = message`还有 ${seconds} 秒出发拦截`;
    callout = {mode: 'count', title: translate('逃跑者先行中'), value: String(seconds), detail: translate('倒计时结束后自由追捕'), large: true};
  } else if (district) {
    title = isHunter ? hunterTitle : runnerTitle;
    const zone = district.zones.find(zone=>zone.id===district.clueId);
    const status = isHunter
      ? zone ? message`${translate(zone.name)}刚被触发`
        : translate(district.triggered ? '出口已开放 · 选路截击' : '留意路口 · 等待触发')
      : translate(district.triggered ? '从 A 或 B 撤离' : '经过 1 或 2，再从 A 或 B 撤离。');
    detail = `${remaining} · ${status}`;
  } else if (snap.isCaught) {
    title = '联机捉人 · 已被抓获';
    detail = message`余 ${remaining} · 等待本轮结束`;
    callout = {mode: 'done', title: translate('已被抓获'), value: timeLabel(snap.selfCaughtAt ?? snap.elapsedMs), detail: translate('观战中，等待本轮结算')};
  } else if (isHunter) {
    const approx = Number.isFinite(view.nearestDistance) && view.nearestDistance < 9000
      ? message`最近目标约 ${approximateDistance(view.nearestDistance)}m` : translate('雷达扫描中');
    title = view.visibleRiders?.length ? '联机捉人 · 目标现形' : '联机捉人 · 捉人者';
    detail = `${remaining} · ${message`已抓 ${snap.caughtCount}/${snap.totalRunners}`} · ${approx}`;
  } else {
    const alert = view.proximity === 'locked' ? translate('危险逼近！')
      : view.proximity === 'near' ? message`捉人者接近 · 约 ${approximateDistance(view.nearestDistance)}m`
        : translate('保持隐蔽转移');
    const cloak = snap.cloakActiveMs > 0 ? message`静默滑行 ${Math.ceil(snap.cloakActiveMs / 1000)}s`
      : snap.cloakCooldownMs > 0 ? message`静默冷却 ${Math.ceil(snap.cloakCooldownMs / 1000)}s`
        : translate('B/H 静默滑行');
    title = '联机捉人 · 逃跑者';
    detail = `${remaining} · ${message`存活 ${snap.remainingRunners}/${snap.totalRunners}`} · ${alert} · ${cloak}`;
  }
  if ((view.lockMs ?? 0) > 0) {
    const percent = Math.min(100, Math.floor(100 * (view.lockMs ?? 0) / onlineChaseRules.lockDurationMs));
    detail += ' · ' + message`锁定 ${percent}%`;
  }
  return {activity: {mode: 'online-chase', title: translate(title), detail}, warning: '', callout};
}

/**
 * @param {BlindState | null | undefined} blind
 * @param {number} nowMs
 * @param {boolean} online
 * @param {boolean} touch
 * @returns {BlindHud | null}
 */
export function getBlindHud(blind, nowMs, online, touch) {
  if (!blind?.active || online) return null;
  if (nowMs < blind.bellPulseUntilMs && blind.bellTarget) {
    const { arrow, label, distance, name } = blind.bellTarget;
    const distPart = distance != null ? ` ${distance}m` : '';
    const namePart = name ? ` · ${translate(name)}` : '';
    return {text: message`回声 · ${arrow} ${translate(label)}${distPart}${namePart}`, tone: 'success'};
  }
  if (nowMs < blind.hazardUntilMs && blind.hazardLabel) {
    return {text: message`注意 · ${translate(blind.hazardLabel)}`, tone: 'warning'};
  }
  if (nowMs < (blind.roadbookUntilMs ?? -Infinity) && blind.roadbook) {
    const surface = blind.roadbook.surface ? ` · ${translate(blind.roadbook.surface)}` : '';
    return {text: message`路书 · 前 ${blind.roadbook.distance}m ${translate(blind.roadbook.turn)}${surface}`, tone: 'info'};
  }
  return {text: translate(touch ? '夜骑盲区 · 点按摇铃听方位' : '夜骑盲区 · 按 B/H 摇铃听方位'), tone: 'info'};
}

/**
 * @param {CourierState} courier
 * @param {{position: number[], heading: number}} rider
 * @param {string} campus
 * @param {number} nowMs
 * @returns {ActivityHud | null}
 */
export function getCourierHud(courier, rider, campus, nowMs) {
  const showSummary = nowMs < courier.summaryUntil;
  if (courier.active && courier.target) {
    const { p, name, district } = courier.target;
    const bearing = relativeBearing(rider, p);
    if (!bearing) return null;
    const { arrow, distance } = bearing;
    const orderCount = courier.activeOrders?.().length ?? 1;
    const ordersTag = orderCount > 1 ? ` · ${message`待送 ${orderCount} 单`}` : '';
    const flash = showSummary ? ' · ' + courierSummary(courier.summaryText) : '';
    return {
      mode: 'courier',
      title: message`闪送目标 · ${translate(name)}（${translate(district)}）`,
      detail: message`余 ${Math.ceil(courier.remaining)}s · ${arrow} ${distance}m · 连单 ${courier.streak} · 探索 ${courier.discoveredCount(campus)}/10${ordersTag}${flash}`,
    };
  }
  return showSummary ? {mode: 'courier', title: translate('校园闪送'), detail: courierSummary(courier.summaryText)} : null;
}
