import { neutralDrive } from '../core/clock.js';
import { clamp } from '../core/math.js';
import { gamepadControls, touchSteering } from '../data/ride-controls.js';
import { rampKeyboardSteering } from '../ride/control-state.js';

const driveCodes = new Map([
  ['KeyW', 'gas'], ['ArrowUp', 'gas'], ['KeyS', 'brake'], ['ArrowDown', 'brake'],
  ['KeyA', 'left'], ['ArrowLeft', 'left'], ['KeyD', 'right'], ['ArrowRight', 'right'],
  ['ShiftLeft', 'sprint'], ['ShiftRight', 'sprint'],
]);
const steerValue = action => Number(action === 'right') - Number(action === 'left');
const neutralPad = { steering: 0, brake: 0, gas: 0, sprint: false };

export function createDriveInput(touchPad, { enabled, touchSize }) {
  const buttons = Array.from(touchPad?.querySelectorAll('[data-drive]') ?? []);
  const steerPad = touchPad?.querySelector('.touch-steer');
  const keys = new Set(), touches = new Map(), steeringTouches = new Map(), changes = [];
  const blockedKeys=new Set();
  let waitForNeutral=false;
  let applied = neutralDrive, brakePress = 0, braking = false;
  let keyboardAxis = 0, steerSince = 0, pad = neutralPad, nextVibration = 0, priorImpact = 0, priorRider = null;

  function snapshot(time) {
    const keyboard = new Set(Array.from(keys, code => driveCodes.get(code)));
    const actions = new Set([...keyboard, ...touches.values()]);
    const axis = Number(keyboard.has('right')) - Number(keyboard.has('left'));
    if (axis !== keyboardAxis) { keyboardAxis = axis; steerSince = time; }
    let steering = pad.steering;
    for (const [id, action] of touches) {
      const touch = steeringTouches.get(id);
      if (touch && !touch.dragged) continue;
      steering += touch?.value ?? steerValue(action);
    }
    const taps = [...steeringTouches.values()].filter(touch => !touch.dragged);
    const sprint = actions.has('sprint') || pad.sprint;
    const gasPressure = actions.has('gas') || sprint ? 1 : pad.gas;
    const brakePressure = actions.has('brake') ? 1 : pad.brake;
    return {
      gas: gasPressure > 0, gasPressure,
      brake: brakePressure > 0, brakePressure,
      steering, keyboardAxis, steerSince, sprint, taps: taps.map(({ value, startTime }) => ({ value, startTime })),
      brakePress,
    };
  }

  function steeringAt(input, time) {
    let touchSteer = 0;
    for (const tap of input.taps ?? []) {
      touchSteer += tap.value * Math.min(1, .14 + .86 * Math.max(0, time - tap.startTime) / touchSteering.fullMs);
    }
    const steering = clamp((input.steering ?? 0) + touchSteer + rampKeyboardSteering(input.keyboardAxis ?? 0, time - (input.steerSince ?? time)), -1, 1);
    return { ...input, steering, left: steering < 0, right: steering > 0 };
  }

  function current() {
    const now = performance.now();
    return steeringAt(snapshot(now), now);
  }

  function queue(event) {
    const now = performance.now();
    const stamp = event.timeStamp > 0 && event.timeStamp <= now + 1 ? event.timeStamp : now;
    const time = Math.max(stamp, changes.at(-1)?.time ?? 0);
    const input = snapshot(time);
    if (input.brake && !braking) brakePress++;
    braking = input.brake;
    input.brakePress = brakePress;
    changes.push({ time, input });
  }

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
        steeringTouches.set(id, { start: clientX, startTime: performance.now(), width, value: steerValue(act), dragged: false });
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
    pollGamepad,
    hasKey: code => driveCodes.has(code),
    press(event) {
      if (keys.has(event.code) || event.repeat&&(blockedKeys.has(event.code)||driveCodes.get(event.code)==='sprint')) return;
      blockedKeys.delete(event.code);
      keys.add(event.code);
      queue(event);
    },
    release(event) {
      blockedKeys.delete(event.code);
      if (keys.delete(event.code)) queue(event);
    },
    at(time) {
      while (changes[0]?.time <= time + .0001) applied = changes.shift().input;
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
