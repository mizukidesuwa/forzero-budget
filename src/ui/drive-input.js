import { neutralDrive } from '../core/clock.js';
import { clamp } from '../core/math.js';
import { touchSteering } from '../data/ride-controls.js';

const driveCodes = new Map([
  ['KeyW', 'gas'], ['ArrowUp', 'gas'], ['KeyS', 'brake'], ['ArrowDown', 'brake'],
  ['KeyA', 'left'], ['ArrowLeft', 'left'], ['KeyD', 'right'], ['ArrowRight', 'right'],
  ['ShiftLeft', 'sprint'], ['ShiftRight', 'sprint'],
]);
const steerValue = action => Number(action === 'right') - Number(action === 'left');

export function createDriveInput(touchPad, { enabled, touchSize }) {
  const buttons = Array.from(touchPad?.querySelectorAll('[data-drive]') ?? []);
  const steerPad = touchPad?.querySelector('.touch-steer');
  const keys = new Set(), touches = new Map(), steeringTouches = new Map(), changes = [];
  let applied = neutralDrive, brakePress = 0, braking = false;

  function current() {
    const keyboard = new Set(Array.from(keys, code => driveCodes.get(code)));
    const actions = new Set([...keyboard, ...touches.values()]);
    let steering = Number(keyboard.has('right')) - Number(keyboard.has('left'));
    for (const [id, action] of touches) steering += steeringTouches.get(id)?.value ?? steerValue(action);
    steering = clamp(steering, -1, 1);
    return {
      gas: actions.has('gas') || actions.has('sprint'),
      brake: actions.has('brake'),
      steering,
      left: steering < 0,
      right: steering > 0,
      sprint: actions.has('sprint'),
      brakePress,
    };
  }

  function queue(event) {
    const now = performance.now();
    const stamp = event.timeStamp > 0 && event.timeStamp <= now + 1 ? event.timeStamp : now;
    const time = Math.max(stamp, changes.at(-1)?.time ?? 0);
    const input = current();
    if (input.brake && !braking) brakePress++;
    braking = input.brake;
    input.brakePress = brakePress;
    changes.push({ time, input });
  }

  function syncTouchButtons() {
    const held = new Set(touches.values());
    for (const button of buttons) button.classList.toggle('active', held.has(button.dataset.drive));
  }

  function touchDriveAt(x, y, margin) {
    const pad = margin * touchSize() / 100;
    let best = null, bestScore = Infinity;
    for (const button of buttons) {
      if (button.hidden || button.disabled) continue;
      const r = button.getBoundingClientRect();
      if (!r.width || !r.height || x < r.left - pad || x > r.right + pad || y < r.top - pad || y > r.bottom + pad) continue;
      const inside = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
      const score = Math.hypot(x - r.left - r.width * .5, y - r.top - r.height * .5) + (inside ? 0 : 1000);
      if (score < bestScore) { best = button.dataset.drive; bestScore = score; }
    }
    return best;
  }

  if (touchPad) {
    const suppressSelection = event => event.preventDefault();
    touchPad.addEventListener('contextmenu', suppressSelection);
    touchPad.addEventListener('selectstart', suppressSelection);

    function startContact(id, clientX, clientY, target, event) {
      if (!enabled()) return;
      const point = Number.isFinite(clientX) && Number.isFinite(clientY);
      const act = (point ? touchDriveAt(clientX, clientY, 10) : null) ?? target?.closest?.('[data-drive]')?.dataset.drive;
      if (!act) return;
      event.preventDefault();
      touches.set(id, act);
      if (steerValue(act) && point && steerPad) {
        const width = steerPad.getBoundingClientRect().width;
        steeringTouches.set(id, { start: clientX, width, value: steerValue(act), dragged: false });
      }
      syncTouchButtons();
      queue(event);
    }

    function moveContact(id, clientX, clientY, event) {
      if (!touches.has(id) || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return;
      const steering = steeringTouches.get(id);
      let action;
      if (steering) {
        const delta = clientX - steering.start;
        const deadZone = Math.max(steering.width * touchSteering.deadZoneRatio, touchSteering.minimumDeadZone);
        if (!steering.dragged && Math.abs(delta) <= deadZone) return;
        steering.dragged = true;
        const travel = Math.max(deadZone, steering.width * touchSteering.fullTravelRatio);
        const value = clamp(delta / travel, -1, 1);
        if (steering.value === value) return;
        steering.value = value;
        action = value < 0 ? 'left' : value > 0 ? 'right' : null;
      } else {
        action = touchDriveAt(clientX, clientY, 12);
        if (steerValue(action)) action = null;
        if (touches.get(id) === action) return;
      }
      touches.set(id, action);
      syncTouchButtons();
      queue(event);
    }

    function releaseContact(id, event) {
      if (!touches.delete(id)) return;
      steeringTouches.delete(id);
      syncTouchButtons();
      queue(event);
    }

    // Track a finger by its Touch identifier throughout a drag across buttons.
    const usesTouchEvents = 'ontouchstart' in touchPad;
    const nativeTouchId = touch => `touch:${touch.identifier}`;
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
    hasKey: code => driveCodes.has(code),
    press(event) {
      if (keys.has(event.code)) return;
      keys.add(event.code);
      queue(event);
    },
    release(event) {
      if (keys.delete(event.code)) queue(event);
    },
    at(time) {
      while (changes[0]?.time <= time + .0001) applied = changes.shift().input;
      return applied;
    },
    keepHeld() {
      changes.length = 0;
      applied = current();
    },
    clear() {
      keys.clear();
      touches.clear();
      steeringTouches.clear();
      changes.length = 0;
      braking = false;
      applied = neutralDrive;
      syncTouchButtons();
    },
  };
}
