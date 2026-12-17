// @ts-check
import { getGameplayProfileId } from '../core/gameplay-profiles.js';
import { getActiveCampus, worldState } from '../core/state.js';
import { VENUE_CATEGORY_META, venueAmount } from '../data/map-venues.js';
import { trialSunTime } from '../world/traffic.js';
import { climateAt } from '../data/weather.js';
import { mapContent } from '../runtime/content-catalog.js';
import { networkForCampus } from '../world/seed-courses.js';
import { getLanguage, translate } from './language.js';
import { turnPrompt } from './ride-status.js';
import { createVenueController } from './venue-controller.js';

/** @typedef {import('../data/map-venues.js').MapVenueSpec} MapVenueSpec */
/** @typedef {import('../data/map-venues.js').VenueItem} VenueItem */
/** @typedef {import('../data/map-venues.js').VenueLedger} VenueLedger */
/** @typedef {import('./venue-controller.js').VenueAdapter} VenueAdapter */
/** @typedef {import('./venue-controller.js').VenueSession} VenueSession */

/**
 * Standard map-wide roadside interactive venue & purchasing controller.
 * Owns `#venueDialog` and `#schoolBoard` DOM synchronization across all maps.
 * @param {{
 *   race: any,
 *   clearInput: () => void,
 *   focusStage: () => void,
 *   available: () => boolean,
 *   mapOpen: () => boolean,
 *   openFreeArcade: () => void,
 * }} options
 */
export function installMapVenues({
  race,
  clearInput,
  focusStage,
  available,
  mapOpen,
  openFreeArcade,
}) {
  /** @param {string} id */
  const el = id => document.getElementById(id);
  const dialog = /** @type {HTMLDialogElement} */ (el('venueDialog'));
  const kindEl = el('venueKind');
  const districtEl = el('venueDistrict');
  const closeBtn = /** @type {HTMLButtonElement | null} */ (el('venueClose'));
  const leaveBtn = /** @type {HTMLButtonElement | null} */ (el('venueLeave'));
  const titleEl = el('venueTitle');
  const textEl = el('venueText');
  const receiptEl = el('venueReceipt');
  const itemsEl = el('venueItems');
  const boardBtn = /** @type {HTMLButtonElement | null} */ (el('schoolBoard'));
  const schoolTrip = el('schoolTrip');
  const schoolSkip = el('schoolSkip');

  /** @type {{ label: string, venue?: MapVenueSpec, run: () => void } | null} */
  let activePrompt = null;

  /** @param {VenueSession | null} session */
  function renderDialog(session) {
    if (!session || !dialog) return;
    const { venue, note } = session;
    const { isEn, ordered, summary, extras } = controller.dialogView(venue);
    const meta = VENUE_CATEGORY_META[venue.kind];
    dialog.style.setProperty('--venue-accent', meta.color);
    if (kindEl) kindEl.textContent = isEn ? meta.en : meta.zh;
    if (districtEl) districtEl.textContent = isEn ? venue.enDistrict : venue.district;
    if (titleEl) titleEl.textContent = isEn ? venue.enName : venue.name;
    if (textEl) textEl.textContent = isEn ? venue.enSummary : venue.summary;
    if (closeBtn) closeBtn.textContent = isEn ? 'Back to Ride' : '返回骑行';
    if (leaveBtn) leaveBtn.textContent = isEn ? 'Keep riding' : '继续骑行';

    if (receiptEl) {
      const lines = [note, summary.text].filter(Boolean);
      receiptEl.hidden = !lines.length;
      receiptEl.textContent = lines.join('\n');
    }

    const buttons = ordered.map(item => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'action';
      button.dataset.venueItem = item.id;
      button.textContent = isEn ? item.enName : item.name;
      const priceTag = document.createElement('span');
      priceTag.textContent = item.price > 0 ? venueAmount(getActiveCampus(),item.price) : (isEn ? 'Free' : '免费');
      button.append(priceTag);
      button.onclick = () => {
        if (!controller.session || controller.session.venue.id !== venue.id) return;
        controller.purchase(item);
      };
      return button;
    });

    for (const extra of extras) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'action venue-extra';
      button.textContent = extra.label;
      button.onclick = () => {
        controller.closeSession();
        extra.run();
      };
      buttons.push(button);
    }

    itemsEl?.replaceChildren(...buttons);
  }

  function closeDialogDom() {
    if (dialog?.open) dialog.close();
    clearInput();
    focusStage();
  }

  const controller = createVenueController({
    getMapId: getActiveCampus,
    getProfileId: getGameplayProfileId,
    isOnline: () => Boolean(worldState.onlineRoom),
    getPhase: () => race.phase,
    isPaused: () => Boolean(race.paused),
    isGameplayActive: () => Boolean(race.gameplay.active),
    getRider: () => race.rider,
    getWorldQuery: () => race.worldQuery,
    isAvailable: available,
    requestVenueAttempt: (mapId, venueId) => Boolean(race.gameplay.request('map-venue', { mapId, venueId })),
    finishVenueAttempt: (attemptId, status, facts) => { race.gameplay.finish(attemptId, status, facts); },
    getMapRevision: mapId => mapContent(mapId)?.mapRevision,
    getNetwork: (mapId, revision) => networkForCampus(mapId, revision),
    getLanguage,
    translate,
    nowMinutes: () => {
      const phase=trialSunTime(race);
      if(phase!=null && race.storyMinute==null)return climateAt(phase).minute;
      const date = new Date();
      return date.getHours() * 60 + date.getMinutes();
    },
    openFreeArcade,
    onOpenDialog(session) {
      clearInput();
      renderDialog(session);
      dialog.showModal();
      titleEl?.focus({ preventScroll: true });
      dialog.scrollTop = 0;
    },
    onRenderDialog: renderDialog,
    onCloseDialog: closeDialogDom,
    turnPrompt,
  });

  race.gameplay.register('map-venue', (/** @type {any} */ request) => controller.createAttemptHandler(request));

  if (closeBtn) closeBtn.onclick = () => controller.closeSession();
  if (leaveBtn) leaveBtn.onclick = () => controller.closeSession();
  if (dialog) {
    dialog.oncancel = e => {
      e.preventDefault();
      controller.closeSession();
    };
  }

  function syncBoard() {
    if (!boardBtn) return;
    const docked = controller.dockedInStoryTrip();
    if (docked && schoolTrip && schoolSkip && boardBtn.parentElement !== schoolTrip) {
      schoolSkip.before(boardBtn);
    } else if (!docked && schoolTrip && boardBtn.parentElement === schoolTrip) {
      schoolTrip.parentElement?.before(boardBtn);
    }
    activePrompt = controller.resolvePrompt();
    const hidden = !activePrompt;
    if (boardBtn.hidden !== hidden) boardBtn.hidden = hidden;
    if (activePrompt) boardBtn.textContent = activePrompt.label;
  }

  function triggerBoardPrompt() {
    if (dialog?.open || !available() || mapOpen() || document.querySelector('dialog[open]')) return false;
    const prompt = activePrompt ?? controller.resolvePrompt();
    if (!prompt || boardBtn?.hidden || boardBtn?.disabled) return false;
    prompt.run();
    return true;
  }

  if (boardBtn) {
    boardBtn.onclick = () => {
      triggerBoardPrompt();
    };
  }

  function tick() {
    controller.tick();
    syncBoard();
  }

  return {
    tick,
    registerAdapter: (/** @type {VenueAdapter} */ adapter) => controller.registerAdapter(adapter),
    enterVenue: controller.enterVenue,
    promptVenue: controller.promptVenue,
    promptLabel: controller.promptLabel,
    navigateTo: controller.navigateTo,
    clearNavigation: controller.clearNavigation,
    location: controller.location,
    snapshot: controller.snapshot,
    recordArcadeCoin: controller.recordArcadeCoin,
    triggerBoardPrompt,
    get dialogue() { return Boolean(dialog?.open); },
    get status() { return controller.status; },
    get line() { return controller.line; },
    get target() { return controller.target; },
  };
}
