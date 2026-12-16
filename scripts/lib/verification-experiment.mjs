// @ts-check
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// The 5.x staging allowlist deliberately excludes developer packages.
// Only explicit experiment selections may resolve their local executables.
const root = resolve(import.meta.dirname, '../..');
const presets = new Map([
  ['art', ['lab/art/build.mjs']],
  ['physics', ['lab/physics/verify.mjs']],
  ['mobile', ['mobile/verify.mjs', '--all']],
]);
const args = presets.get(process.argv[2]);
if (!args) throw Error('Unknown experiment');
if (!existsSync(resolve(root, args[0]))) {
  console.error('[UNAVAILABLE] Missing developer package entry ' + args[0]);
  process.exitCode = 2;
} else {
  const result = spawnSync(process.execPath,args,{cwd:root,stdio:'inherit'});
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
