// @ts-check
/** Every coordinate is in metres. +X is down-track, +Y up, +Z rider right. */
export const sections = Object.freeze({
  flat: '平直试车道', bump: '减速带', curb: '路缘台阶', gravel: '碎石路',
  hill: '连续坡道', jump: '飞坡落地', wall: '撞墙与恢复',
});

/** @typedef {keyof typeof sections} CourseId */
/** @typedef {{from: number, to: number, low: number, high: number, kind:'asphalt'|'gravel'|'paint'|'wall'}} Strip */
/** @param {CourseId} section */
export function buildCourse(section) {
  if (!Object.hasOwn(sections, section)) throw new Error('Unknown test road');
  /** @type {Strip[]} */
  const strips = [];
  /** @param {number} to @param {number} high @param {Strip['kind']} [kind] @param {number} [low] */
  function add(to, high=0, kind='asphalt', low=strips.at(-1)?.high ?? 0) {
    strips.push({from: strips.at(-1)?.to ?? -400, to, low, high, kind});
  }
  const bumps = [];
  switch (section) {
    case 'bump':
      for (const x of [30, 44, 58]) {
        bumps.push({x:x+.495,z:0,dx:1,dz:0,halfWidth:300,length:.99,profile:[0,.085,.085,0]});
        add(x);
        add(x+.33, .085, 'paint');
        add(x+.66, .085, 'paint');
        add(x+.99, 0, 'paint');
      }
      break;
    case 'curb':
      add(30);
      add(46, .135, 'paint', .135);
      add(58, 0, 'asphalt', 0);
      break;
    case 'hill':
      add(30);
      add(95, 7.8);
      add(120, 7.8);
      add(185);
      break;
    case 'jump':
      add(44);
      add(53, 1.8, 'paint');
      add(100, 0, 'asphalt', 0);
      break;
    case 'gravel':
      add(24);
      add(175, 0, 'gravel');
      break;
  }
  add(1200);
  const wall = section === 'wall' ? { from: 54, to: 54.55, high: 1.5, low: 1.5, kind: /** @type {const} */ ('wall') } : null;
  /** @param {number} x */
  const sample = x => strips.find(s => x < s.to) ?? strips[strips.length - 1];
  /** @param {number} x */
  function elevation(x) {
    const s = sample(x);
    return s.low + (s.high - s.low) * (x - s.from) / (s.to - s.from);
  }
  return { section, strips, wall, sample, elevation, bumps };
}

/** @param {Strip} strip */
export function collider({from, to, low, high, kind}) {
  const angle = Math.atan2(high-low, to-from);
  const thickness = kind === 'wall' ? high : .45;
  return {
    x: (from + to)/2 + thickness/2 * Math.sin(angle),
    y: (low + high)/2 - thickness/2 * Math.cos(angle),
    length: Math.hypot(to-from,high-low), thickness, width: kind === 'wall' ? 9 : 600, angle,
  };
}
