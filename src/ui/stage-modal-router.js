// @ts-check

/**
 * Pure stage lock evaluation, modal stack tracking, and global hotkey routing.
 * Keeps keyboard priority and riding/menu lock rules deterministic with zero DOM dependency.
 */

/**
 * @typedef {object} StageLockState
 * @property {boolean} ready
 * @property {boolean} online
 * @property {boolean} pendingCampus
 * @property {boolean} settingsOpen
 * @property {boolean} menuOpen
 * @property {boolean} mapOpen
 * @property {boolean} clipPlaying
 * @property {boolean} schoolDialogue
 * @property {boolean} storyDialogue
 * @property {boolean} venueDialogue
 * @property {boolean} chaseActive
 * @property {boolean} chaseLocked
 * @property {boolean} courierActive
 * @property {boolean} dialogOpen
 * @property {boolean} paused
 * @property {boolean} documentHidden
 * @property {string} phase
 * @property {boolean} roomRacing
 */

/**
 * Derive every subsystem enable/lock flag from one stage state snapshot.
 * @param {StageLockState} state
 */
export function evaluateStageLocks(state) {
  const travelling = Boolean(state.pendingCampus);
  const storyOrVenueDialogue = Boolean(state.storyDialogue || state.venueDialogue);
  const anyDialogue = Boolean(state.schoolDialogue || storyOrVenueDialogue);

  const freeRunning = Boolean(
    !state.menuOpen &&
    !storyOrVenueDialogue &&
    !state.clipPlaying &&
    !state.online &&
    !state.settingsOpen &&
    !travelling &&
    !state.dialogOpen,
  );

  const riding = Boolean(
    (state.roomRacing || freeRunning) &&
    !travelling &&
    !state.mapOpen &&
    !state.settingsOpen &&
    !state.paused &&
    !state.clipPlaying &&
    !state.documentHidden &&
    state.phase !== 'done',
  );

  return {
    travelling,
    anyDialogue,
    freeRunning,
    riding,
    driveEnabled: Boolean(
      state.ready &&
      !state.menuOpen &&
      !state.settingsOpen &&
      !travelling &&
      !state.clipPlaying,
    ),
    gamepadEnabled: Boolean(
      !state.menuOpen &&
      (state.roomRacing || freeRunning) &&
      !state.paused &&
      !state.chaseLocked &&
      !state.mapOpen,
    ),
    audioEnabled: Boolean(
      !state.menuOpen &&
      !state.clipPlaying &&
      !state.settingsOpen &&
      !state.paused &&
      !state.mapOpen &&
      !travelling &&
      !state.schoolDialogue &&
      !state.venueDialogue,
    ),
    waterRunning: Boolean(
      !state.paused &&
      !state.settingsOpen &&
      !state.menuOpen &&
      !state.clipPlaying,
    ),
    clipAllowed: Boolean(
      state.ready &&
      !state.mapOpen &&
      !travelling &&
      !state.online &&
      !state.chaseActive &&
      !state.courierActive &&
      (state.phase === 'free' || state.phase === 'done'),
    ),
    schoolAvailable: Boolean(state.ready && !travelling && !state.clipPlaying),
    venueAvailable: Boolean(
      state.ready &&
      !travelling &&
      !state.clipPlaying &&
      !state.settingsOpen &&
      !state.menuOpen,
    ),
    phoneAvailable: Boolean(
      state.ready &&
      !travelling &&
      !state.settingsOpen &&
      !state.clipPlaying &&
      !anyDialogue &&
      !state.chaseActive,
    ),
    menuReady: Boolean(
      state.ready &&
      !travelling &&
      !state.clipPlaying &&
      !anyDialogue,
    ),
    seedAvailable: Boolean(
      state.ready &&
      !state.online &&
      !travelling &&
      !state.settingsOpen &&
      state.phase !== 'race' &&
      state.phase !== 'count',
    ),
  };
}

/**
 * @typedef {object} HotkeyInput
 * @property {string} code
 * @property {boolean} defaultPrevented
 * @property {boolean} repeat
 * @property {boolean} isComposing
 * @property {boolean} altKey
 * @property {boolean} ctrlKey
 * @property {boolean} metaKey
 * @property {boolean} shiftKey
 * @property {boolean} isFormControl
 * @property {boolean} isInteractiveButton
 * @property {boolean} isDriveKey
 */

/**
 * @typedef {object} HotkeyState
 * @property {boolean} ready
 * @property {boolean} clipPlaying
 * @property {boolean} anyDialogOpen
 * @property {boolean} settingsOpen
 * @property {boolean} pendingCampus
 * @property {boolean} mapOpen
 * @property {boolean} phoneOpen
 * @property {boolean} phoneShowingMap
 * @property {boolean} phoneMayOpen
 * @property {boolean} venuePromptAvailable
 */

/**
 * @typedef {'none'|'consume'|'phone-back'|'phone-toggle'|'clip-stop'|'close-map'|'open-map'|'open-menu'|'venue-prompt'|'drive-press'|'cycle-camera'|'start-trial'|'pause-trial'|'recover-trial'|'rewind-ride'|'ring-bell'} HotkeyAction
 */

/**
 * Route global stage keyboard shortcuts without competing window listeners.
 * @param {HotkeyInput} input
 * @param {HotkeyState} state
 * @returns {{ action: HotkeyAction, preventDefault: boolean, stopPropagation: boolean }}
 */
export function routeHotkey(input, state) {
  const noModifiers = !input.altKey && !input.ctrlKey && !input.metaKey && !input.shiftKey;
  if (!input.defaultPrevented && !input.isComposing && noModifiers && !input.isFormControl) {
    if ((state.phoneOpen && input.code === 'Escape') || (state.phoneShowingMap && input.code === 'KeyM')) {
      return {
        action: input.repeat ? 'consume' : 'phone-back',
        preventDefault: true,
        stopPropagation: true,
      };
    }
    if (input.code === 'KeyT' && (state.phoneOpen || state.phoneMayOpen)) {
      return {
        action: input.repeat ? 'consume' : 'phone-toggle',
        preventDefault: true,
        stopPropagation: true,
      };
    }
  }

  // The phone suspends its native dialog while showing the map. Modified keys
  // must not reach ride actions, even though no dialog is open.
  if (state.phoneShowingMap) {
    if (input.defaultPrevented || input.isComposing || input.isFormControl || input.altKey || input.ctrlKey || input.metaKey) {
      return { action: 'none', preventDefault: false, stopPropagation: false };
    }
    return { action: 'consume', preventDefault: false, stopPropagation: true };
  }

  if (state.clipPlaying) {
    if (input.code === 'Escape') {
      return { action: 'clip-stop', preventDefault: true, stopPropagation: false };
    }
    return { action: 'none', preventDefault: false, stopPropagation: false };
  }

  if (state.anyDialogOpen) {
    return { action: 'none', preventDefault: false, stopPropagation: false };
  }

  if (input.code === 'Escape' && !input.repeat) {
    if (input.defaultPrevented) {
      return { action: 'none', preventDefault: false, stopPropagation: false };
    }
    return {
      action: state.mapOpen ? 'close-map' : 'open-menu',
      preventDefault: true,
      stopPropagation: false,
    };
  }

  if (state.settingsOpen || state.pendingCampus || input.defaultPrevented || input.isFormControl) {
    return { action: 'none', preventDefault: false, stopPropagation: false };
  }

  if (!input.repeat && !input.isComposing && noModifiers && input.code === 'KeyE' && state.venuePromptAvailable) {
    return { action: 'venue-prompt', preventDefault: true, stopPropagation: false };
  }

  if (input.code === 'Space' && input.isInteractiveButton) {
    return { action: 'none', preventDefault: false, stopPropagation: false };
  }

  if (input.isDriveKey) {
    if (input.altKey || input.ctrlKey || input.metaKey) {
      return { action: 'none', preventDefault: false, stopPropagation: false };
    }
    return {
      action: state.ready ? 'drive-press' : 'consume',
      preventDefault: true,
      stopPropagation: false,
    };
  }

  if (input.repeat || input.altKey || input.ctrlKey || input.metaKey) {
    return { action: 'none', preventDefault: false, stopPropagation: false };
  }

  switch (input.code) {
    case 'KeyV':
      return { action: 'cycle-camera', preventDefault: true, stopPropagation: false };
    case 'KeyM':
      return { action: state.mapOpen ? 'close-map' : 'open-map', preventDefault: false, stopPropagation: false };
    case 'KeyR':
      return { action: 'start-trial', preventDefault: false, stopPropagation: false };
    case 'KeyP':
      return { action: 'pause-trial', preventDefault: false, stopPropagation: false };
    case 'KeyF':
      return { action: 'recover-trial', preventDefault: false, stopPropagation: false };
    case 'KeyX':
      if (input.isComposing || state.mapOpen || state.phoneOpen || !state.ready) {
        return { action:'none', preventDefault:false, stopPropagation:false };
      }
      return { action: 'rewind-ride', preventDefault: true, stopPropagation: false };
    case 'KeyB':
    case 'KeyH':
      return { action: 'ring-bell', preventDefault: false, stopPropagation: false };
    default:
      return { action: 'none', preventDefault: false, stopPropagation: false };
  }
}

/**
 * Simple LIFO stack for tracking stage modal origins without DOM queries.
 * @template T
 */
export function createModalStack() {
  /** @type {Array<{ id: string, origin?: T }>} */
  const stack = [];

  return {
    /** @param {string} id @param {T} [origin] */
    push(id, origin) {
      const index = stack.findIndex(entry => entry.id === id);
      if (index >= 0) stack.splice(index, 1);
      stack.push({ id, origin });
    },
    /** @param {string} [id] */
    pop(id) {
      if (!stack.length) return null;
      if (!id) return stack.pop() ?? null;
      const index = stack.findIndex(entry => entry.id === id);
      if (index < 0) return null;
      return stack.splice(index, 1)[0];
    },
    top() {
      return stack.at(-1) ?? null;
    },
    /** @param {string} id */
    has(id) {
      return stack.some(entry => entry.id === id);
    },
    clear() {
      stack.length = 0;
    },
    get depth() {
      return stack.length;
    },
  };
}
