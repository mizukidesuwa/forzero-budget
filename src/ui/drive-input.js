// @ts-check
import { neutralDrive } from '../core/clock.js';
import { clamp } from '../core/math.js';
import { gamepadControls, touchPedals, touchSteering } from '../data/ride-controls.js';
import { rampKeyboardSteering } from '../ride/control-state.js';

const driveCodes = new Map([
  ['KeyW', 'gas'], ['ArrowUp', 'gas'], ['KeyS', 'brake'], ['ArrowDown', 'brake'],
  ['KeyA', 'left'], ['ArrowLeft', 'left'], ['KeyD', 'right'], ['ArrowRight', 'right'],
  ['ShiftLeft', 'sprint'], ['ShiftRight', 'sprint'],
]);
/** @param {string | null | undefined} action */
const steerValue = action => Number(action === 'right') - Number(action === 'left');
const neutralPad = { steering: 0, brake: 0, gas: 0, sprint: false };

/** @typedef {number | string} ContactId */
/** @typedef {{start: number, startTime: number, fullMs: number, value: number, sliding: boolean}} SteeringContact */
/** @typedef {{collisionCount?: number, gripLoad: number, surfaceKind: string, speed: number}} FeedbackRider */

/**
 * @param {HTMLElement | null} touchPad
 * @param {{enabled: () => boolean, touchSize: () => number}} options
 */
export function createDriveInput(touchPad, { enabled, touchSize }) {
  const buttons = Array.from(touchPad?.querySelectorAll('[data-drive]') ?? []).filter(button => button instanceof HTMLButtonElement);
  const leftButton = buttons.find(button => button.dataset.drive === 'left');
  const rightButton = buttons.find(button => button.dataset.drive === 'right');
  /** @type {Map<ContactId, string | null>} */
  const touches = new Map();
  /** @type {Map<ContactId, SteeringContact>} */
  const steeringTouches = new Map();
  let lastDirection = 0, releasedAt = -Infinity;
  /** @type {{time: number, input: ReturnType<typeof snapshot>}[]} */
  const changes = [];
  const keys = new Set(), blockedKeys = new Set();
  let waitForNeutral=false;
  /** @type {typeof neutralDrive | ReturnType<typeof snapshot>} */
  let applied = neutralDrive;
  /** @type {FeedbackRider | null} */
  let priorRider = null;
  let brakePress = 0, braking = false;
  let keyboardAxis = 0, steerSince = 0, pad = neutralPad, nextVibration = 0, priorImpact = 0;

  // Map insertion order follows finger-down order, even when an older finger moves.
  // Releasing the newest direction hands control back to the previous held one.
  function activeTouches() {
    const held = new Set();
    let steering;
    for (const [id, action] of touches) {
      const contact = steeringTouches.get(id);
      if (contact) steering = contact;
      else if (action) held.add(action);
    }
    if (steering?.value) held.add(steering.value < 0 ? 'left' : 'right');
    return { held, steering };
  }

  /** @param {number} time */
  function snapshot(time) {
    const keyboard = new Set(Array.from(keys, code => driveCodes.get(code)));
    const { held, steering: touch } = activeTouches();
    const actions = new Set([...keyboard, ...held]);
    const axis = Number(keyboard.has('right')) - Number(keyboard.has('left'));
    if (axis !== keyboardAxis) { keyboardAxis = axis; steerSince = time; }
    const steering = pad.steering + (touch?.sliding ? touch.value : 0);
    const tap = touch && !touch.sliding ? { value: touch.value, startTime: touch.startTime, fullMs: touch.fullMs } : null;
    const sprint = actions.has('sprint') || pad.sprint;
    const gasPressure = actions.has('gas') || sprint ? 1 : pad.gas;
    const brakePressure = actions.has('brake') ? 1 : pad.brake;
    return {
      gas: gasPressure > 0, gasPressure,
      brake: brakePressure > 0, brakePressure,
      steering, keyboardAxis, steerSince, sprint, tap,
      brakePress,
    };
  }

  /** @param {typeof applied} input @param {number} time */
  function steeringAt(input, time) {
    if (!('tap' in input)) return { ...input, steering: 0 };
    const tap = input.tap;
    const touchSteer = tap ? tap.value * Math.min(1, .14 + .86 * Math.max(0, time - tap.startTime) / tap.fullMs) : 0;
    const steering = clamp(input.steering + touchSteer + rampKeyboardSteering(input.keyboardAxis, time - input.steerSince), -1, 1);
    return { ...input, steering, left: steering < 0, right: steering > 0 };
  }

  function current() {
    const now = performance.now();
    return steeringAt(snapshot(now), now);
  }

  // A busy frame can deliver several touches together. Keep their original spacing.
  /** @param {{timeStamp: number}} event */
  function inputTime(event) {
    const now = performance.now();
    const stamp = event.timeStamp > 0 && event.timeStamp <= now + 1 ? event.timeStamp : now;
    return Math.max(stamp, changes.at(-1)?.time ?? 0);
  }

  /** @param {{timeStamp: number}} event */
  function queue(event) {
    const time = inputTime(event);
    const input = snapshot(time);
    if (input.brake && !braking) brakePress++;
    braking = input.brake;
    input.brakePress = brakePress;
    changes.push({ time, input });
  }

  /** @param {number} now @param {FeedbackRider} rider @param {boolean} active */
  function pollGamepad(now, rider, active) {
    const device = active && enabled() && document.hasFocus()
      ? Array.from(navigator.getGamepads?.() ?? []).find(device => device?.mapping === 'standard') : null;
    const raw = device?.axes[0] ?? 0;
    const threshold = gamepadControls.triggerThreshold;
    const brake = device?.buttons[6]?.value ?? 0;
    const gas = device?.buttons[7]?.value ?? 0;
    const next = {
      steering: Math.sign(raw) * clamp((Math.abs(raw) - gamepadControls.deadZone) / (1 - gamepadControls.deadZone), 0, 1),
      brake: brake > threshold ? brake : 0,
      gas: gas > threshold ? gas : 0,
      sprint: Boolean(device?.buttons[0]?.pressed),
    };
    if(waitForNeutral&&device){
      if(next.steering||next.gas||next.brake||next.sprint)return;
      waitForNeutral=false;
    }
    if (next.steering !== pad.steering || next.gas !== pad.gas || next.brake !== pad.brake || next.sprint !== pad.sprint) {
      pad = next;
      queue({ timeStamp: now });
    }
    const impact = rider.collisionCount ?? 0;
    if (rider !== priorRider) { priorRider = rider; priorImpact = impact; }
    if (device?.vibrationActuator?.playEffect && now >= nextVibration) {
      const strength = impact > priorImpact ? gamepadControls.impactVibration :
        rider.gripLoad > .9 ? gamepadControls.limitVibration :
          rider.surfaceKind === 'gravel' && Math.abs(rider.speed) > 3 ? gamepadControls.gravelVibration : 0;
      priorImpact = impact;
      if (strength) {
        nextVibration = now + gamepadControls.vibrationIntervalMs;
        void device.vibrationActuator.playEffect('dual-rumble', {
          duration: gamepadControls.vibrationDurationMs, strongMagnitude: strength, weakMagnitude: strength,
        }).catch(() => {});
      }
    }
  }

  function syncTouchButtons() {
    const { held } = activeTouches();
    for (const button of buttons) button.classList.toggle('active', held.has(button.dataset.drive));
  }

  /** @param {number} x @param {number} y @param {string | null} [pedal] */
  function touchDriveAt(x, y, pedal) {
    const scale = touchSize() / 100;
    const pad = Math.max(1, scale) * touchPedals.releaseMargin;
    let best = null, bestScore = Infinity;
    for (const button of buttons) {
      const action = button.dataset.drive;
      if (!action || button.hidden || button.disabled || (pedal !== undefined && steerValue(action))) continue;
      const r = button.getBoundingClientRect();
      if (!r.width || !r.height || x < r.left - pad || x > r.right + pad || y < r.top - pad || y > r.bottom + pad) continue;
      const depth = Math.min(x - r.left, r.right - x, y - r.top, r.bottom - y);
      // Cross the next pedal's edge deliberately. Keep the previous one in the gap.
      if (pedal !== undefined && action !== pedal && depth < touchPedals.switchInset * scale) continue;
      const score = Math.hypot(x - clamp(x, r.left, r.right), y - clamp(y, r.top, r.bottom));
      if (score < bestScore) { best = action; bestScore = score; }
    }
    return best;
  }

  /** @param {SteeringContact} contact @param {number} x @param {number} y */
  function slideSteering(contact, x, y) {
    if (!leftButton || !rightButton) return contact.value;
    const left = leftButton.getBoundingClientRect(), right = rightButton.getBoundingClientRect();
    if (!left.width || !right.width || y < left.top || y > left.bottom || x < left.left || x > right.right) return contact.value;
    if (!contact.sliding && Math.abs(x - contact.start) <= touchSteering.driftPx) return contact.value;
    // Anchor the zero zone to the visible gap, never to the initial thumb position.
    const value = x < left.right ? -clamp((left.right - x) / (left.width * touchSteering.transitionRatio), 0, 1)
      : x > right.left ? clamp((x - right.left) / (right.width * touchSteering.transitionRatio), 0, 1) : 0;
    if (value !== contact.value) contact.sliding = true;
    return value;
  }

  if (touchPad) {
    /** @param {Event} event */
    const suppressSelection = event => event.preventDefault();
    touchPad.addEventListener('contextmenu', suppressSelection);
    touchPad.addEventListener('selectstart', suppressSelection);

    /** @param {ContactId} id @param {number} clientX @param {number} clientY @param {EventTarget | null} target @param {Event} event */
    function startContact(id, clientX, clientY, target, event) {
      if (!enabled()) return;
      const point = Number.isFinite(clientX) && Number.isFinite(clientY);
      const act = (point ? touchDriveAt(clientX, clientY) : null) ??
        (target instanceof Element ? target.closest('[data-drive]')?.getAttribute('data-drive') : null);
      if (!act) return;
      event.preventDefault();
      touches.set(id, act);
      const value = steerValue(act);
      if (value) {
        const startTime = inputTime(event);
        const prior = activeTouches().steering?.value ??
          (startTime - releasedAt <= touchSteering.reverseWindowMs ? lastDirection : 0);
        const fullMs = prior * value < 0 ? touchSteering.reverseMs : touchSteering.fullMs;
        steeringTouches.set(id, { start: clientX, startTime, fullMs, value, sliding: false });
      }
      syncTouchButtons();
      queue(event);
    }

    /** @param {ContactId} id @param {number} clientX @param {number} clientY @param {Event} event */
    function moveContact(id, clientX, clientY, event) {
      if (!touches.has(id) || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return;
      const steering = steeringTouches.get(id);
      let action;
      if (steering) {
        const value = slideSteering(steering, clientX, clientY);
        if (steering.value === value) return;
        steering.value = value;
        action = value < 0 ? 'left' : value > 0 ? 'right' : null;
      } else {
        action = touchDriveAt(clientX, clientY, touches.get(id) ?? null);
        if (touches.get(id) === action) return;
      }
      touches.set(id, action);
      syncTouchButtons();
      queue(event);
    }

    /** @param {ContactId} id @param {Event} event */
    function releaseContact(id, event) {
      const contact = steeringTouches.get(id);
      if (contact && contact === activeTouches().steering) {
        lastDirection = event.type.endsWith('cancel') ? 0 : contact.value;
        releasedAt = inputTime(event);
      }
      if (!touches.delete(id)) return;
      steeringTouches.delete(id);
      syncTouchButtons();
      queue(event);
    }

    // Track a finger by its Touch identifier throughout a drag across buttons.
    const usesTouchEvents = 'ontouchstart' in touchPad;
    /** @param {Touch} touch */
    const nativeTouchId = touch => `touch:${touch.identifier}`;
    /** @param {PointerEvent} event */
    const nativeTouchPointer = event => usesTouchEvents && event.pointerType === 'touch';
    touchPad.addEventListener('touchstart', event => {
      suppressSelection(event);
      if (!usesTouchEvents) return;
      for (const touch of Array.from(event.changedTouches ?? [])) {
        startContact(nativeTouchId(touch), touch.clientX, touch.clientY, touch.target, event);
      }
    }, { passive: false });
    if (usesTouchEvents) {
      window.addEventListener('touchmove', event => {
        for (const touch of Array.from(event.changedTouches)) {
          const id = nativeTouchId(touch);
          if (!touches.has(id)) continue;
          if (event.cancelable) event.preventDefault();
          moveContact(id, touch.clientX, touch.clientY, event);
        }
      }, { passive: false });
      /** @param {TouchEvent} event */
      const endNativeTouch = event => {
        for (const touch of Array.from(event.changedTouches)) releaseContact(nativeTouchId(touch), event);
      };
      window.addEventListener('touchend', endNativeTouch);
      window.addEventListener('touchcancel', endNativeTouch);
    }

    touchPad.addEventListener('pointerdown', event => {
      if (nativeTouchPointer(event)) return;
      startContact(event.pointerId, event.clientX, event.clientY, event.target, event);
    });
    window.addEventListener('pointermove', event => {
      if (!nativeTouchPointer(event)) moveContact(event.pointerId, event.clientX, event.clientY, event);
    });
    /** @param {PointerEvent} event */
    const endPointerContact = event => {
      if (!nativeTouchPointer(event)) releaseContact(event.pointerId, event);
    };
    window.addEventListener('pointerup', endPointerContact);
    window.addEventListener('pointercancel', endPointerContact);
    window.addEventListener('lostpointercapture', endPointerContact);
  }

  return {
    touches,
    current,
    pollGamepad,
    /** @param {string} code */
    hasKey: code => driveCodes.has(code),
    /** @param {KeyboardEvent} event */
    press(event) {
      if (keys.has(event.code) || event.repeat&&(blockedKeys.has(event.code)||driveCodes.get(event.code)==='sprint')) return;
      blockedKeys.delete(event.code);
      keys.add(event.code);
      queue(event);
    },
    /** @param {KeyboardEvent} event */
    release(event) {
      blockedKeys.delete(event.code);
      if (keys.delete(event.code)) queue(event);
    },
    /** @param {number} time */
    at(time) {
      while (changes[0]?.time <= time + .0001) {
        applied = changes[0].input;
        changes.shift();
      }
      return steeringAt(applied, time);
    },
    keepHeld() {
      changes.length = 0;
      applied = snapshot(performance.now());
    },
    releaseControls() {
      for(const code of keys)blockedKeys.add(code);
      this.clear();
      waitForNeutral=true;
    },
    clear() {
      keys.clear();
      touches.clear();
      steeringTouches.clear();
      lastDirection = 0;
      releasedAt = -Infinity;
      changes.length = 0;
      braking = false;
      keyboardAxis = 0;
      pad = neutralPad;
      priorImpact = 0;
      priorRider = null;
      applied = neutralDrive;
      syncTouchButtons();
    },
  };
}
