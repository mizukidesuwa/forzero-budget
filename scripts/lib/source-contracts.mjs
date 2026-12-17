// @ts-check
import { posix } from 'node:path';

/** Check the local inline links and heading fragments used by the development guides.
 * @param {string} file
 * @param {string} markdown
 * @param {(path:string)=>boolean} exists
 * @param {(path:string)=>string} read
 * @returns {string[]}
 */
export function brokenGuideLinks(file, markdown, exists, read) {
  const missing = new Set();
  const headings = new Map();
  for (const [, link] of markdown.matchAll(/\]\(([^\s()]+)\)/g)) {
    if (/^(?:[a-z]+:|\/\/)/i.test(link)) continue;
    const [name, fragment] = link.split('#');
    const target = name ? posix.join(posix.dirname(file), name) : file;
    if (target.startsWith('../') || !exists(target)) {
      missing.add(link);
    } else if (fragment && target.endsWith('.md')) {
      if (!headings.has(target)) {
        const titles = read(target).matchAll(/^#{1,6} +(.+)$/gm);
        headings.set(target, new Set(Array.from(titles, ([, title]) =>
          title.trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replaceAll(' ', '-'))));
      }
      if (!headings.get(target).has(fragment)) missing.add(link);
    }
  }
  return [...missing];
}

/** Preserve individual opt-ins in legacy UI, rendering and map files.
 * @param {string[]} files @param {(file:string)=>[string|null,string|null]} read */
export function checkTypeDirectives(files, read) {
  const enabled = /^\uFEFF?\/\/\s*@ts-check\b/;
  for (const file of files) {
    const [before, after] = read(file);
    if (enabled.test(before ?? '') && !enabled.test(after ?? '')) throw Error(file + ' lost its // @ts-check directive');
  }
}

// The PR scope job and the clean export run before npm ci. Keep this module dependency-free.
/** @param {string} source @returns {Set<string>} */
export function staticSpecifiers(source) {
  const specs = new Set();
  const imports = /^\s*import\s*(?:[^'";()]*?\bfrom\s*)?['"]([^'"]+)['"]/gm;
  const exportsFrom = /^\s*export\s*(?:\{[^}]*\}|\*(?:\s+as\s+\w+)?)\s*from\s*['"]([^'"]+)['"]/gm;
  const requires = /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const pattern of [imports, exportsFrom, requires]) {
    for (const [, spec] of source.matchAll(pattern)) specs.add(spec);
  }
  return specs;
}

/** @param {string} file */
export function independentRule(file) {
  return /^src\/(?:data\/|world\/assets\/|core\/clock\.js$|ride\/(?:vehicle-skills|control-state|drafting|dynamics|wheel-contact)\.js$|race\/(?:result-policy|gameplay-session|course-rules|route-code)\.js$)/.test(file);
}

/** @param {string} target */
export function liveDependency(target) {
  return /^src\/(?:core\/(?:state|ride-services|browser-storage|gameplay-profiles)\.js$|(?:online|ui|render)\/|(?:entry|test-exports|debug-bridge)\.js$)/.test(target);
}

/** Return a shortest import chain, even when two modules form a cycle.
 * @param {ReadonlyMap<string, readonly string[]>} graph @returns {string[]|null} */
export function liveDependencyPath(graph) {
  const queue = [...graph.keys()].filter(independentRule).map(file => [file]);
  const seen = new Set(queue.map(([file]) => file));
  for (const path of queue) {
    for (const target of graph.get(path[path.length - 1]) ?? []) {
      if (seen.has(target)) continue;
      if (liveDependency(target)) return [...path, target];
      seen.add(target);
      queue.push([...path, target]);
    }
  }
  return null;
}

/** Match language.js capture, including the unversioned title and accessible names.
 * @param {string} html @param {Readonly<Record<string, string>>} translations @returns {string[]} */
export function missingTranslations(html, translations) {
  const markup = html.replace(/<!--[^]*?-->|<(style|script)\b[^>]*>[^]*?<\/\1>/gi, '')
    .replace(/<(strong|text) class="brand-zh"[^>]*>[^]*?<\/\1>/g, '');
  const missing = new Set();
  for (const match of markup.matchAll(/>([^<>]+)<|\s(?:aria-label|title|placeholder|alt)=(["'])(.*?)\2/g)) {
    const label = (match[1] ?? match[3]).trim().replace(/ \{\{FORZERO_BUILD_VERSION\}\}$/, '');
    if (!/[\u4e00-\u9fff]/.test(label) || label === '简体中文') continue;
    if (!Object.hasOwn(translations, label) || !translations[label]?.trim()) missing.add(label);
  }
  return [...missing];
}

/** @param {string} text @returns {string[]} */
export function messageSlots(text) {
  return (text.match(/\{\d+\}/g) ?? []).sort();
}
