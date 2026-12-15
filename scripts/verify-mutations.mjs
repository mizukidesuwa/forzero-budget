// @ts-check
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

// Each edit must break its own assertion. A syntax error, missed target or unrelated failure fails this check.
const mutations = [
  ['race/result-policy.js', 'personalEligible: solo && !challenge', 'personalEligible: solo', 'personal record isolation'],
  ['data/shared-rules.cjs', 'networkRevision:null, edges, variant: { direction, laps }', "networkRevision:null, edges, variant: { direction: 'forward', laps }", 'route direction and laps'],
  ['race/course-rules.js', '&& courseSupportsReverse(base)', '', 'unsupported reverse'],
  ['data/race.js', "race: { finish: 'done' }", "race: { finish: 'free' }", 'trial transitions'],
  ['simulation/step.js', 'simulation.paused || ', '', 'paused frames consume no ticks'],
  ['simulation/step.js', 'PHYSICS_STEP - carried', 'PHYSICS_STEP', 'continuous input timestamps'],
  ['race/gameplay-session.js', 'active.attempt.attemptId !== attemptId || !terminalStatuses', '!terminalStatuses', 'stale cancellation'],
  ['race/gameplay-session.js', 'if (active?.attempt !== attempt)', 'if (false)', 'cancelled before start'],
  ['data/tuning-190.cjs', 'build.total>limit', 'build.total>=limit', 'exact budget allowed'],
  ['data/shared-rules.cjs', ' && !player.roundIdentity', '', 'negotiated identity'],
  ['data/shared-rules.cjs', 'body.roundId === room.round.id', 'typeof body.roundId === "string"', 'stale round'],
];

const index = process.argv[2];
if (index === undefined) {
  await import('./verify-properties.mjs');
  for (const [i, [file, , , label]] of mutations.entries()) {
    const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), String(i)],
      { encoding:'utf8', timeout:30_000 });
    if (child.error) throw child.error;
    assert.equal(child.status, 0, file + ' / ' + label + '\n' + child.stderr);
    assert.equal(child.stdout.trim(), 'caught ' + label, file);
  }
  console.log(`Mutation checks passed: ${mutations.length}/${mutations.length} rejected by their target assertions.`);
} else {
  const [file, before, after, label] = mutations[Number(index)];
  const url = new URL('../src/' + file, import.meta.url);
  const source = readFileSync(url, 'utf8');
  assert.equal(source.split(before).length, 2, 'Mutation target must be unique: ' + file + ' / ' + before);
  let applied = 0;
  const hooks = registerHooks({
    load(id, context, nextLoad) {
      if (id !== url.href) return nextLoad(id, context);
      applied++;
      return { format:file.endsWith('.cjs') ? 'commonjs' : 'module', shortCircuit:true,
        source:source.replace(before, after) };
    },
  });
  try {
    await assert.rejects(import('./verify-properties.mjs'), (/** @type {unknown} */ error) =>
      error instanceof assert.AssertionError && error.message.split('\n')[0] === label);
    assert.equal(applied, 1, 'Mutation did not run exactly once');
    console.log('caught ' + label);
  } finally {
    hooks.deregister();
  }
}
