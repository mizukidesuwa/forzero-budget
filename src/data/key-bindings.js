// @ts-check
/** The original codes are stable action identifiers for the hotkey router.
 * @typedef {Record<string,string>} Bindings
 * @type {ReadonlyArray<readonly [string,string,string,string?]>} */
export const bindingRows = [
  ['加速','Accelerate','KeyW','ArrowUp'], ['刹车 / 倒车','Brake / reverse','KeyS','ArrowDown'],
  ['左转','Turn left','KeyA','ArrowLeft'], ['右转','Turn right','KeyD','ArrowRight'],
  ['前倾','Lean forward','KeyI'], ['重心后移','Shift back','KeyK'],
  ['冲刺 / 技能','Sprint / skill','ShiftLeft','ShiftRight'], ['切换视角','Camera','KeyV'],
  ['地图','Map','KeyM'], ['手机','Phone','KeyT'], ['地点互动','Interact','KeyE'],
  ['发车 / 重试','Start / retry','KeyR'], ['暂停','Pause','KeyP'], ['倒回','Rewind','KeyX'],
  ['回到赛道','Recover','KeyF'], ['车铃 / 静默滑行','Bell / cloak','KeyB','KeyH'],
];
const slots = new Set(bindingRows.flatMap(([, ,main,other])=>other?[main,other]:[main]));
/** @param {string} code */
export function assignable(code) {
  return /^(Key[A-Z]|Digit[0-9]|Numpad[0-9]|Arrow(Up|Down|Left|Right)|Shift(Left|Right)|Space|Minus|Equal|Bracket(Left|Right)|Backslash|Semicolon|Quote|Comma|Period|Slash|Backquote)$/.test(code);
}

/** Reject conflicting bindings and reserved keys in imported preferences.
 * @param {unknown} raw @returns {Bindings} */
export function knownBindings(raw) {
  if (!raw || typeof raw!=='object'||Array.isArray(raw)) return {};
  const values=/** @type {Record<string,unknown>} */(raw);
  const seen=new Set();
  /** @type {Bindings} */
  const result={};
  for(const slot of slots) {
    const code=Object.hasOwn(values,slot)?values[slot]:slot;
    if (typeof code!=='string'||!assignable(code)||seen.has(code)) return {};
    seen.add(code);
    if(code!==slot)result[slot]=code;
  }
  return result;
}

/** @param {Bindings} bindings @param {string} physical */
export function keySlot(bindings,physical) {
  if (!physical || !bindings) return physical;
  for(const slot of Object.keys(bindings)) if(bindings[slot]===physical)return slot;
  return Object.hasOwn(bindings,physical)?'':physical;
}

/** @param {Bindings} bindings @param {string} physical */
export function keyOwner(bindings,physical) {
  const slot=keySlot(bindings,physical);
  return slots.has(slot)?slot:null;
}

/** @param {string} code */
export function keyName(code) {
  /** @type {Record<string,string>} */
  const symbols={ArrowLeft:'←',ArrowRight:'→',ArrowUp:'↑',ArrowDown:'↓',ShiftLeft:'L Shift',ShiftRight:'R Shift',
    Minus:'-',Equal:'=',BracketLeft:'[',BracketRight:']',Backslash:'\\',Semicolon:';',Quote:"'",Comma:',',Period:'.',Slash:'/',Backquote:'`'};
  return symbols[code]??code.replace(/^(Key|Digit)/,'').replace('Numpad','Num ');
}
