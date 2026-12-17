// @ts-check

/** Independent sessions. An unsplit local check still runs the entire scenario.
 * @type {Readonly<Record<string, readonly string[]>>} */
const parts = Object.freeze({
  browser: ['mobile', 'desktop', 'launcher', 'display-desktop', 'display-mobile'],
  'yuehai-browser': ['ride', 'views-1', 'views-2', 'views-3'],
  'bloomsbury-browser': ['ride', 'gallery'],
});

/** Expand each selected check exactly once, including every required session.
 * @param {string[]} ids @returns {{check:string, part:string}[]} */
export function browserJobs(ids) {
  return ids.flatMap(check => (parts[check] ?? ['']).map(part => ({check, part})));
}

/** Validate both the dispatcher and direct script entry points before opening Chrome.
 * @param {string} check @param {string[]} [args] @returns {string|undefined} */
export function browserPart(check, args = process.argv.slice(2)) {
  const flags = args.filter(arg => arg === '--part' || arg.startsWith('--part='));
  if (!flags.length) return undefined;
  const part = flags[0].slice('--part='.length);
  if (flags.length !== 1 || !parts[check]?.includes(part) || args.includes('--mobile-only') || args.includes('--measure')) {
    throw Error('Invalid browser part for ' + check + ': ' + flags.join(' '));
  }
  return part;
}

/** Keep adjacent viewpoints together and preserve all frames and assertions per view.
 * @template T @param {T[]} views @param {string} part */
export function yuehaiViews(views, part) {
  const groups = parts['yuehai-browser'].filter(name => name.startsWith('views-'));
  const index = groups.indexOf(part);
  if (index < 0 || views.length < groups.length) throw Error('Invalid Yuehai view group ' + part);
  const boundary = (/** @type {number} */ i) => Math.floor(i * views.length / groups.length);
  return views.slice(boundary(index), boundary(index + 1));
}
