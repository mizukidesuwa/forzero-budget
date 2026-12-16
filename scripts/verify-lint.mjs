import assert from 'node:assert/strict';
import { ESLint } from 'eslint';
import { resolve } from 'node:path';
import { brokenGuideLinks, liveDependencyPath, messageSlots, missingTranslations, staticSpecifiers } from './lib/source-contracts.mjs';

const guides = new Map([['src/PLAN.md', '# 6.0 开发台\r\n'], ['AGENTS.md', '## 入口\n']]);
assert.deepEqual(brokenGuideLinks('src/PLAN.md',
  '[本页](#60-开发台) [规则](../AGENTS.md#入口) [外链](https://example.org/) [旧版](../SIX.md) [旧节](#已移除)',
  file => guides.has(file), file => guides.get(file)), ['../SIX.md', '#已移除']);

assert.deepEqual(staticSpecifiers([
  "import './boot.js';", "import {", "  clock,", "} from './clock.js';",
  "export * from './all.js';", "export * as rules from './rules.js';",
  "export {", "  pose as rider", "} from './pose.js';", "const shared = require('./shared.cjs');",
  "import('./lazy.js');", "/** @typedef {import('./types.js').Options} Options */",
].join('\n')), new Set(['./boot.js','./clock.js','./all.js','./rules.js','./pose.js','./shared.cjs']));
const start = 'src/race/result-policy.js', helper = 'src/race/adapter.js', state = 'src/core/state.js';
const graph = new Map([[start, [helper]], [helper, [start]], ['src/ui/app.js', [state]]]);
assert.equal(liveDependencyPath(graph), null);
graph.get(helper).push(state);
assert.deepEqual(liveDependencyPath(graph), [start, helper, state]);
const html = '<button aria-label="手机">黄昏</button><span>开始</span><input placeholder="姓名">';
assert.deepEqual(missingTranslations(html, {手机:'Phone', 黄昏日落:'Sunset', 开始:'Start', 姓名:' '}), ['黄昏','姓名']);
assert.deepEqual(missingTranslations(html, {手机:'Phone', 黄昏:'Sunset', 开始:'Start', 姓名:'Name'}), []);
assert.deepEqual(messageSlots('{1} {0} {1}'), ['{0}', '{1}', '{1}']);

// Exercise the actual flat config, including file globs, overrides and the client/server distinction.
const eslint = new ESLint({ cwd: resolve(import.meta.dirname, '..') });
const checked = '// @ts-check\n';
const asset = 'src/world/assets/probe.js';
const simulation = 'src/simulation/probe.js';
const phone = 'src/ui/phone/probe.js';
const rules = 'src/data/probe.cjs';
const server = 'server/probe.cjs';
const imports = 'forzero/runtime-imports';
const phases = 'forzero/phase-writes';
const cases = [
  ['server/server.mjs', "export function start(room) { room.phase = 'race' }", phases],
  ['server/room-rules.cjs', "function changeRoomPhase(room, value) { room.phase = value } module.exports = changeRoomPhase"],
  ['server/room-rules.cjs', "module.exports = room => room['phase'] = 'done'", phases],
  ['src/race/time-trial.js', "export class Trial { start() { this.phase = 'race' } }", phases],
  ['src/race/time-trial.js', "export class Trial { transition(next) { this.phase = next } }"],
  ['src/race/probe.js', "export * from '../core/state.js?alias'", imports],
  ['src/core/clock.js', "export * from '../ride/physics.js'", imports],
  ['src/core/clock.js', "export * from '../core/state.js'", imports],
  ['src/race/course-rules.js', "export { getStorage } from '../core/state.js'", imports],
  ['src/ride/vehicle-skills.js', "import('../core/ride-services.js')", imports],
  ['src/race/result-policy.js', "export const start = Date.now()", 'no-restricted-globals'],
  [simulation, 'export const step = () => performance.now()', 'no-restricted-globals'],
  [simulation, 'export const time = globalThis.Date.now()', 'no-restricted-globals'],
  [simulation, "export { getStorage } from '../core/state.js'", imports],
  [simulation, "import('../online/client.js')", imports],
  [simulation, "import('../core/ride-services.js')", imports],
  ['src/race/probe.js', "import { worldState as game } from '../core/state.js'; export {game}", imports],
  ['src/ride/probe.js', "import * as game from '../core/state.js'; export {game}", imports],
  ['src/replay/probe.js', "export * from '../core/state.js'", imports],
  ['src/race/probe.js', "import('../core/state.js')", imports],
  ['src/ride/probe.js', "import {setActiveCampus} from '../core/state.js'; export {setActiveCampus}", imports],
  ['src/ride/probe.js', "import {getPreferences} from '../core/state.js'; export const read = getPreferences"],
  ['src/replay/probe.js', "import '../online/client.js'", imports],
  ['src/race/probe.js', "export * from '../test-exports.js'", imports],
  [simulation, "export { PHYSICS_STEP } from '../core/clock.js'"],
  ['src/ride/physics.js', "export {TYRE_RADIUS} from './models.js'", imports],
  ['src/ride/physics.js', "export {TYRE_RADIUS} from '../data/vehicles.js'"],
  [asset, "import { range as pick } from '../../core/math.js'; export { pick }", imports],
  [asset, 'export const emit = () => Math["random"]()', 'no-restricted-properties'],
  [asset, 'export const node = document.body', 'no-restricted-globals'],
  [asset, "export { randomSource } from '../../core/math.js'"],
  [asset, 'export const emit = ({range}) => range(0, 1)'],
  [rules, "module.exports = require('../core/state.js')", imports],
  [rules, "module.exports = require('node:fs')", imports],
  [rules, "module.exports = require('./shared-rules.cjs')"],
  [server, "module.exports = require('third-party')", imports],
  [server, "module.exports = require('node:http')"],
  [server, "module.exports = require('../src/data/shared-rules.cjs')"],
  ['src/race/probe.js', "export * from '../render/atmosphere.js'", imports],
  ['src/ride/probe.js', "import('external-package')", imports],
  ['src/data/probe.js', "export * from 'third-party'", imports],
  [phone, "import {worldState as live} from '../../core/state.js'; export {live}", imports],
  [phone, 'export const save = () => localStorage.clear()', 'no-restricted-globals'],
  [phone, 'export const show = (el, text) => { el.innerHTML = text }', 'no-restricted-properties'],
  ['src/ui/story-presentation.js', 'export const show = (el, text) => el.insertAdjacentHTML("afterend", text)', 'no-restricted-properties'],
  [phone, 'export const show = (el, text) => { el.textContent = text }'],
  ['src/ui/phone/install.js', "export { worldState } from '../../core/state.js'"],
  ['src/runtime/probe.js', '// @ts-ignore\nexport const x = 1', 'no-warning-comments'],
  ['src/data/probe.js', '// @ts-expect-error\nexport const value = 1', 'no-warning-comments'],
  ['src/ui/app.js', '// @ts-nocheck\nexport const x = 1', 'no-warning-comments'],
  ['src/ui/app.js', 'export const x = missingValue', 'no-undef'],
  ['src/data/probe.js', "export const note = 'do not use @ts-ignore'"],
];

async function verify(filePath, source, rule) {
  const [result] = await eslint.lintText(source, { filePath });
  assert.deepEqual(result.messages.map(message => message.ruleId), rule ? [rule] : [],
    filePath + '\n' + source + '\n' + JSON.stringify(result.messages));
  assert.equal(result.errorCount, rule ? 1 : 0, filePath);
}
for (const [file, source, rule] of cases) await verify(file, checked + source, rule);
const contracts = [server, 'server/map-packages.mjs', 'src/core/ride-services.js', simulation, phone, asset, rules, 'src/race/route-validation.js', 'src/ride/drafting.js', 'src/runtime/probe.js'];
for (const file of contracts) await verify(file, '/* no opt-in */', 'forzero/checked-module');
for (const file of ['src/ui/app.js', 'src/render/webgl-renderer.js', 'src/world/maps/szu.js']) await verify(file, '');
console.log('Lint contracts passed for runtime imports, simulation, assets, phone apps and progressive type checking.');
