// @ts-check
import { ROAD_Y } from '../core/math.js';
import {
  MAP_VENUE_RULES,
  createVenueLedger,
  mapVenueById,
  mapVenuesFor,
  nearbyVenue,
  recordVenuePurchase,
  venueAmount,
  venueLedgerSummary,
  venuePeriod,
} from '../data/map-venues.js';
import { createPointRoadPlanner } from '../world/road-guidance.js';

/** @typedef {import('../data/map-venues.js').MapVenueSpec} MapVenueSpec */
/** @typedef {import('../data/map-venues.js').VenueItem} VenueItem */
/** @typedef {import('../data/map-venues.js').VenueLedger} VenueLedger */
/** @typedef {import('../world/road-guidance.js').RoadGraph} RoadGraph */
/** @typedef {import('../world/road-guidance.js').HeightSampler} HeightSampler */

/**
 * @typedef {{
 *   active: boolean,
 *   minute: number,
 *   ledger: VenueLedger,
 *   canEnterVenue: () => boolean,
 *   recordPurchase: (venue: MapVenueSpec, item: VenueItem) => void,
 *   extraActions: (venue: MapVenueSpec, close: () => void) => readonly { label: string, run: () => void }[],
 *   openArcade: () => void,
 * }} StoryVenueContext
 */

/**
 * @typedef {{
 *   mapId?: string,
 *   isStoryActive: () => boolean,
 *   dockedInStoryTrip: () => boolean,
 *   getStoryContext: () => StoryVenueContext | null,
 *   getSpecialPrompt: () => ({ label: string, run: () => void } | null),
 * }} VenueAdapter
 */

/**
 * @typedef {{
 *   mapId: string,
 *   attemptId: string,
 *   venue: MapVenueSpec,
 *   mode: 'free' | 'story',
 *   note: string,
 * }} VenueSession
 */

/**
 * DOM-less roadside venue interaction, navigation, and ledger controller for all maps.
 * Story adapters register one-way via `registerAdapter` to supply special prompts or story ledgers.
 * @param {{
 *   getMapId: () => string,
 *   getProfileId: () => string,
 *   isOnline: () => boolean,
 *   getPhase: () => string,
 *   isPaused: () => boolean,
 *   isGameplayActive: () => boolean,
 *   getRider: () => { position: number[], speed: number, heading: number },
 *   getWorldQuery: () => { trafficElevation: HeightSampler, rideElevation?:(x:number,z:number)=>number },
 *   isAvailable: () => boolean,
 *   requestVenueAttempt: (mapId: string, venueId: string) => boolean,
 *   finishVenueAttempt: (attemptId: string, status: string, facts: Record<string, unknown>) => void,
 *   getMapRevision: (mapId: string) => string | undefined,
 *   getNetwork: (mapId: string, revision: string) => RoadGraph | null,
 *   getLanguage: () => string,
 *   translate: (text: string) => string,
 *   nowMinutes: () => number,
 *   openFreeArcade: () => void,
 *   onOpenDialog?: (session: VenueSession) => void,
 *   onRenderDialog?: (session: VenueSession) => void,
 *   onCloseDialog?: () => void,
 *   turnPrompt: (cue: { turn: number, now: boolean, distance: number }, en: boolean) => string,
 * }} options
 */
export function createVenueController({
  getMapId,
  getProfileId,
  isOnline,
  getPhase,
  isPaused,
  isGameplayActive,
  getRider,
  getWorldQuery,
  isAvailable,
  requestVenueAttempt,
  finishVenueAttempt,
  getMapRevision,
  getNetwork,
  getLanguage,
  translate,
  nowMinutes,
  openFreeArcade,
  onOpenDialog,
  onRenderDialog,
  onCloseDialog,
  turnPrompt,
}) {
  const en = () => getLanguage() === 'en';
  /** @type {Set<VenueAdapter>} */
  const adapters = new Set();
  /** @type {Map<string, VenueLedger>} */
  const freeLedgers = new Map();
  /** @type {VenueSession | null} */
  let session = null;
  /** @type {{ mapId: string, venue: MapVenueSpec, planner: ReturnType<typeof createPointRoadPlanner>, nav: ReturnType<ReturnType<typeof createPointRoadPlanner>['update']> } | null} */
  let navState = null;

  /** @param {VenueAdapter} adapter */
  function registerAdapter(adapter) {
    adapters.add(adapter);
    return () => { adapters.delete(adapter); };
  }

  function* matchingAdapters() {
    const mapId = getMapId();
    for (const adapter of adapters) {
      if (!adapter.mapId || adapter.mapId === mapId) yield adapter;
    }
  }

  /** @returns {StoryVenueContext | null} */
  function getStoryContext() {
    for (const adapter of matchingAdapters()) {
      const ctx = adapter.getStoryContext();
      if (ctx?.active) return ctx;
    }
    return null;
  }

  function dockedInStoryTrip() {
    for (const adapter of matchingAdapters()) {
      if (adapter.dockedInStoryTrip()) return true;
    }
    return false;
  }

  /** @param {string} [mapId] */
  function freeLedger(mapId = getMapId()) {
    const key = mapId + '@' + getProfileId();
    let ledger = freeLedgers.get(key);
    if (!ledger) {
      ledger = createVenueLedger();
      freeLedgers.set(key, ledger);
    }
    return ledger;
  }

  /** @returns {VenueLedger} */
  function activeLedger() {
    const story = getStoryContext();
    return story?.active ? story.ledger : freeLedger();
  }

  function canFreeRoam() {
    const story = getStoryContext();
    return !story?.active && !isOnline() && getPhase() === 'free' &&
      !isPaused() && !isGameplayActive() && isAvailable();
  }

  function canInteractHere() {
    const story = getStoryContext();
    if (story?.active) return story.canEnterVenue() && !isPaused() && isAvailable();
    return canFreeRoam();
  }

  /** @returns {MapVenueSpec | undefined} */
  function promptVenue() {
    if (!canInteractHere()) return undefined;
    const rider = getRider();
    return nearbyVenue(getMapId(), rider.position, rider.speed, MAP_VENUE_RULES.stopSpeed);
  }

  /** @param {MapVenueSpec} venue */
  function promptLabel(venue) {
    if (venue.mode === 'arcade') return en() ? 'Play Dila DX [E]' : '打滴蜡DX [E]';
    const name = en() ? venue.enName : venue.name;
    if(getMapId()==='bloomsbury')return en() ? `Stop at ${name} [E]` : `${name} · 停靠 [E]`;
    return en() ? `Enter ${name} [E]` : `进入 ${name} [E]`;
  }

  /** @param {MapVenueSpec} venue @param {VenueItem} item */
  function recordFreePurchase(venue, item) {
    recordVenuePurchase(freeLedger(), {
      venueId: venue.id,
      venueName: venue.name,
      enVenueName: venue.enName,
      itemId: item.id,
      itemName: item.name,
      enItemName: item.enName,
      price: item.price,
      minute: nowMinutes(),
    });
  }

  /** @param {VenueItem} item */
  function purchase(item) {
    if (!session) return;
    const { venue, mode } = session;
    const story = getStoryContext();
    if (mode === 'story' && story?.active) story.recordPurchase(venue, item);
    else recordFreePurchase(venue, item);
    const isEn = en();
    const itemLabel = isEn ? item.enName : item.name;
    const costTag = item.price > 0 ? venueAmount(getMapId(),item.price) : (isEn ? 'Free' : '免费');
    const reply = isEn ? item.enReply : item.reply;
    session.note = `${itemLabel}（${costTag}）：${reply}`;
    onRenderDialog?.(session);
  }

  /** @param {VenueSession} nextSession */
  function openSession(nextSession) {
    session = nextSession;
    onOpenDialog?.(nextSession);
  }

  function closeSession() {
    if (!session) {
      onCloseDialog?.();
      return;
    }
    const active = session;
    if (active.mode === 'free' && active.attemptId) {
      finishVenueAttempt(active.attemptId, 'completed', { venueId: active.venue.id });
      return;
    }
    session = null;
    onCloseDialog?.();
  }

  /** @param {{ mapId?: string, venueId?: string, profileId?: string }} [request] */
  function createAttemptHandler(request) {
    const { mapId = getMapId(), venueId, profileId = getProfileId() } = request ?? {};
    const venue = venueId ? mapVenueById(mapId, venueId) : undefined;
    if (!venue || venue.mode !== 'card' || mapId !== getMapId() || !canFreeRoam()) return null;
    const rider = getRider();
    if (nearbyVenue(mapId, rider.position, rider.speed, MAP_VENUE_RULES.stopSpeed)?.id !== venue.id) return null;
    return {
      profileId,
      snapshot: { mapId, venueId: venue.id },
      /** @param {{ attemptId: string }} attempt */
      start({ attemptId }) {
        openSession({ mapId, attemptId, venue, mode: 'free', note: '' });
      },
      /** @param {{ attemptId: string }} result */
      release(result) {
        if (session?.attemptId !== result.attemptId) return;
        session = null;
        onCloseDialog?.();
      },
    };
  }

  /** @param {MapVenueSpec} venue */
  function enterVenue(venue) {
    if (!canInteractHere()) return false;
    if (navState?.venue.id === venue.id) navState = null;
    const story = getStoryContext();
    if (venue.mode === 'arcade') {
      if (story?.active) story.openArcade();
      else openFreeArcade();
      return true;
    }
    const mapId = getMapId();
    if (story?.active) {
      openSession({ mapId, attemptId: '', venue, mode: 'story', note: '' });
      return true;
    }
    return Boolean(requestVenueAttempt(mapId, venue.id));
  }

  function clearNavigation() {
    navState = null;
  }

  /** @param {MapVenueSpec} venue */
  function entrance(venue) {
    const [x,z]=venue.entry;
    return [x,ROAD_Y+(getWorldQuery().rideElevation?.(x,z)??0),z];
  }

  /** @param {string} venueId */
  function navigateTo(venueId) {
    const mapId = getMapId();
    const venue = mapVenueById(mapId, venueId);
    const revision = getMapRevision(mapId);
    if (!venue || !revision || !canFreeRoam()) return false;
    const network = getNetwork(mapId, revision);
    const dest = entrance(venue);
    const planner = createPointRoadPlanner(network, dest, getWorldQuery().trafficElevation);
    const rider = getRider();
    navState = {
      mapId,
      venue,
      planner,
      nav: planner.update(rider.position, rider.speed),
    };
    return true;
  }

  /** @returns {{ label: string, venue?: MapVenueSpec, run: () => void } | null} */
  function resolvePrompt() {
    for (const adapter of matchingAdapters()) {
      const special = adapter.getSpecialPrompt();
      if (special) return special;
    }
    const venue = promptVenue();
    if (!venue) return null;
    return {
      label: promptLabel(venue),
      venue,
      run: () => { enterVenue(venue); },
    };
  }

  function tick() {
    const mapId = getMapId();
    if (session && (session.mapId !== mapId || isOnline() || getPhase() !== 'free')) {
      closeSession();
    }
    if (!navState) return;
    if (navState.mapId !== mapId || !canFreeRoam()) {
      navState = null;
      return;
    }
    const { venue } = navState;
    const [vx, vz] = venue.entry;
    const rider = getRider();
    const dist = Math.hypot(vx - rider.position[0], vz - rider.position[2]);
    if (dist <= venue.radius && Math.abs(rider.speed) <= MAP_VENUE_RULES.stopSpeed) {
      navState = null;
      return;
    }
    navState.nav = navState.planner.update(rider.position, rider.speed);
  }

  /** @param {string} venueId */
  function location(venueId) {
    const mapId = getMapId();
    const revision = getMapRevision(mapId);
    const venue = mapVenueById(mapId, venueId);
    if (!venue || !revision) return null;
    const story = getStoryContext();
    const canNav = !story?.active && !isOnline() && getPhase() === 'free' && !isGameplayActive();
    return {
      place: { mapId, mapRevision: revision, venueId: venue.id, p: entrance(venue) },
      arrival: entrance(venue),
      label: en() ? venue.enName : venue.name,
      action: canNav ? (en() ? 'Navigate' : '导航') : '',
      warning: '',
      confirm() {
        navigateTo(venue.id);
      },
    };
  }

  function snapshot() {
    const mapId = getMapId();
    return {
      mapId,
      venues: mapVenuesFor(mapId),
      ledger: activeLedger(),
      riderPosition: getRider().position,
      canNavigate: !getStoryContext()?.active && !isOnline() && getPhase() === 'free' && !isGameplayActive(),
    };
  }

  function status() {
    if (!navState || !canFreeRoam()) return undefined;
    const isEn = en();
    const { venue, nav } = navState;
    const rider = getRider();
    const [vx, vz] = venue.entry;
    const dist = Math.hypot(vx - rider.position[0], vz - rider.position[2]);
    const name = isEn ? venue.enName : venue.name;
    const title = `${name}　${Math.ceil(dist)}${isEn ? ' m' : ' 米'}`;
    let hint = nav?.cue
      ? turnPrompt(nav.cue, isEn)
      : nav?.street
        ? `${isEn ? 'Ahead' : '前行'}　${isEn ? translate(nav.street) : nav.street}`
        : (isEn ? 'Head to the roadside marker' : '前往路边标识');
    if (dist <= venue.radius + 8) {
      hint = isEn ? 'Pull over and stop to enter [E]' : '路边停稳后按 E 进入';
    }
    return {
      id: 'venue-nav:' + venue.id,
      title,
      hint: hint.trim(),
      angle: nav ? nav.heading - rider.heading : undefined,
      place: 'venue:' + venue.id,
    };
  }

  /** @param {boolean} [replay] */
  function recordArcadeCoin(replay = false) {
    const venue = mapVenueById(getMapId(), 'dila-dx');
    if (!venue) return;
    const item = venue.items[0];
    recordFreePurchase(venue, {
      ...item,
      name: replay ? '滴蜡DX 再来一把' : item.name,
      enName: replay ? 'Dila DX one more' : item.enName,
    });
  }

  /** @param {MapVenueSpec} venue */
  function dialogView(venue) {
    const isEn = en();
    const story = getStoryContext();
    const minute = story?.active ? story.minute : nowMinutes();
    const period = venuePeriod(minute);
    const ordered = [...venue.items].sort((a, b) => {
      const aMatch = !a.periods || a.periods.includes(period) ? 0 : 1;
      const bMatch = !b.periods || b.periods.includes(period) ? 0 : 1;
      return aMatch - bMatch;
    });
    const summary = venueLedgerSummary(activeLedger(), isEn,getMapId());
    const extras = session?.mode === 'story' && story?.active
      ? story.extraActions(venue, closeSession)
      : [];
    return { isEn, ordered, summary, extras };
  }

  return {
    registerAdapter,
    dockedInStoryTrip,
    getStoryContext,
    activeLedger,
    canFreeRoam,
    canInteractHere,
    resolvePrompt,
    tick,
    enterVenue,
    purchase,
    closeSession,
    createAttemptHandler,
    promptVenue,
    promptLabel,
    navigateTo,
    clearNavigation,
    location,
    snapshot,
    recordArcadeCoin,
    dialogView,
    get session() { return session; },
    get status() { return status(); },
    get line() { return navState && canFreeRoam() ? navState.nav?.line : null; },
    get target() {
      if (!navState || !canFreeRoam()) return null;
      return entrance(navState.venue);
    },
  };
}
