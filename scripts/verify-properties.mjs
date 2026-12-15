// @ts-check
import assert from 'node:assert/strict';
import { PHYSICS_STEP } from '../src/core/clock.js';
import { randomSource } from '../src/core/math.js';
import { supportsRouteSource } from '../src/data/maps.js';
import { nextTrialPhase } from '../src/data/race.js';
import shared from '../src/data/shared-rules.cjs';
import tuning from '../src/data/tuning-190.cjs';
import { resolveCourseVariant } from '../src/race/course-rules.js';
import { createGameplaySession } from '../src/race/gameplay-session.js';
import { resultPolicy } from '../src/race/result-policy.js';
import { encodeRouteCode, normalizeRouteSpec, parseRouteCode } from '../src/race/route-code.js';
import { advanceSimulation } from '../src/simulation/step.js';
import server from '../server/route-rules.cjs';

const seed = 0x5e5510;
const samples = 256;

function routes() {
  const random = randomSource(seed);
  const campuses = Object.keys(server.CAMPUS_NETWORKS);
  for (let i = 0; i < samples; i++) {
    const campus = campuses[i % campuses.length];
    const variant = { direction: random() < .5 ? 'reverse' : 'forward', laps: 1 + Math.floor(random() * 3) };
    const edges = Array.from({ length: 1 + Math.floor(random() * 12) }, (_, j) =>
      ({ id: 'e' + i + '.' + j + '_x', direction: random() < .5 ? 1 : -1 }));
    const input = i % 2 ? { campus, source:'network', edges, variant } :
      { campus, source:'fixed', id:'route.' + i + '-a', variant };
    const route = normalizeRouteSpec(input), code = encodeRouteCode(input);
    if (input.source === 'network' && !supportsRouteSource(campus, 'network')) {
      assert.equal(route, null, 'disabled client network');
      assert.equal(server.normalizeRoute(input), null, 'disabled server network');
      continue;
    }
    assert.ok(route && code, 'valid route');
    assert.deepEqual(route.variant, variant, 'route direction and laps');
    assert.ok(Object.isFrozen(route) && Object.isFrozen(route.variant) &&
      Object.isFrozen(route.edges) && route.edges.every(Object.isFrozen), 'immutable client route');
    assert.deepEqual(route, server.normalizeRoute(input), 'route normalization parity');
    assert.equal(server.encodeRoute(input), code, 'wire encoding parity');
    assert.deepEqual(parseRouteCode(code), route, 'route round trip');
    assert.deepEqual(server.parseRouteCode(code), route, 'server round trip');
    assert.equal(encodeRouteCode(parseRouteCode(code)), code, 'canonical encoding');
    for (const bad of [{ variant: [] }, { source:'' }, { schemaVersion:true }, { campus:[campus] },
      { variant:{laps:[1]} }, { variant:{laps:true} }, { variant:{ laps:i % 2 ? 0 : 1.5 } }, { edges:[{id:'bad~id'}] }]) {
      assert.equal(normalizeRouteSpec({...input, ...bad}), null, 'malformed client route');
      assert.equal(server.normalizeRoute({...input, ...bad}), null, 'malformed server route');
    }
    const base = { supportsReverse:i % 2 === 0, gates:[{p:[0,0,0]}, {p:[0,0,i % 3 === 0 ? 0 : 10]}] };
    const choice = resolveCourseVariant(base, {direction:'reverse', laps:variant.laps});
    assert.equal(choice.direction, base.supportsReverse ? 'reverse' : 'forward', 'unsupported reverse');
    assert.equal(choice.laps, i % 3 === 0 ? variant.laps : 1, 'only loops repeat');
  }
}

function budgets() {
  const random = randomSource(seed + 1);
  for (const [vehicle, catalog] of Object.entries(tuning.prices)) {
    for (let i = 0; i < samples; i++) {
      let total = 0, illegal = false;
      /** @type {Record<string,string>} */
      const parts = { extra:'ignored' };
      for (const [slot, choices] of Object.entries(catalog)) {
        const options = Object.entries(choices);
        const [key, price] = options[Math.floor(random() * (options.length + 1))] ?? ['invalid', 0];
        parts[slot] = key;
        total += price;
        illegal ||= tuning.illegalParts.has(key);
      }
      const clean = tuning.sanitize(vehicle, Object.freeze(parts));
      assert.deepEqual(tuning.sanitize(vehicle, clean), clean, 'idempotent loadout');
      assert.deepEqual(Object.keys(clean), Object.keys(catalog), 'only registered slots');
      assert.equal(tuning.summarize(vehicle, parts).total, total, 'catalog total');
      assert.equal(tuning.roomBuildViolation(vehicle, parts, total, true), '', 'exact budget allowed');
      if (total > 0) assert.ok(tuning.roomBuildViolation(vehicle, parts, total - 1, true), 'one over budget');
      assert.equal(!!tuning.roomBuildViolation(vehicle, parts, null, false), illegal, 'illegal parts');
    }
  }
}

function simulation() {
  const random = randomSource(seed + 2);
  const tick = PHYSICS_STEP;
  let eighths = 0, count = 0;
  const sim = { accumulator:0, paused:false, phase:'race', step:() => { count++; } };
  for (let i = 0; i < samples; i++) {
    const span = Math.floor(random() * 120), dt = span * tick / 8;
    sim.paused = i % 5 === 0;
    advanceSimulation(sim, dt, offset => {
      assert.ok(Math.abs(eighths * tick / 8 + offset - (count + 1) * tick) < 1e-8, 'continuous input timestamps');
      return {};
    });
    if (!sim.paused) eighths += span;
    assert.equal(count, Math.floor(eighths / 8), 'paused frames consume no ticks');
    assert.ok(Math.abs(sim.accumulator - (eighths % 8) * tick / 8) < 1e-8, 'fractional carry');
  }
  const before = count;
  sim.paused = false;
  sim.step = () => { count++; sim.phase = 'done'; };
  for (const dt of [0, -1, Infinity, NaN, tick * 9, tick * 3]) advanceSimulation(sim, dt, {});
  assert.equal(count, before + 1, 'stop in the finishing tick');
}

function phases() {
  const phases = /** @type {const} */ (['free','count','race','done']);
  const events = /** @type {const} */ (['reset','start','go','finish']);
  const expected = [
    ['free','count',null,null], ['free',null,'race','done'],
    ['free',null,null,'done'], ['free',null,null,null],
  ];
  assert.equal(nextTrialPhase(undefined, 'reset'), 'free');
  assert.deepEqual(phases.map(p => events.map(e => nextTrialPhase(p, e))), expected, 'trial transitions');
  for (let mask = 0; mask < 32; mask++) {
    const [online, illegal, hasAi, practice, challenge] = [1,2,4,8,16].map(bit => !!(bit & mask));
    const result = resultPolicy({ online, illegal, hasAi, practice, challenge });
    assert.equal(result.personalEligible, mask === 0, 'personal record isolation');
    assert.equal(result.challengeEligible, mask === 16, 'challenge isolation');
  }
  for (let i = 1; i <= samples; i++) {
    const round = { number:1 + i % 3, id:'match-' + i };
    const room = { phase:/** @type {const} */ ('race'), round };
    const fields = shared.roundCommandFields(round);
    for (const roundIdentity of [true,false]) {
      const player = { roundIdentity };
      assert.ok(shared.isCurrentRound(room, player, fields));
      assert.equal(shared.isCurrentRound(room, player, {round:round.number}), !roundIdentity, 'negotiated identity');
      assert.equal(shared.isCurrentRound(room, player, {...fields, roundId:'previous'}), false, 'stale round');
      assert.equal(shared.isCurrentRound(room, player, {...fields, round:round.number + 1}), false, 'round number');
      assert.equal(shared.isCurrentRound({...room,phase:'between'}, player, fields), false, 'closed round');
    }
  }
}

function lifecycle() {
  let next = 0, starts = 0, releases = 0;
  const session = createGameplaySession({ createId:() => String(++next) });
  const snapshot = { nested:{ n:0 } };
  session.register('ride', request => request === false ? null : {
    profileId:'test', snapshot, start:() => { starts++; }, release:() => { releases++; }, setPaused:() => {},
  });
  const statuses = /** @type {const} */ (['completed','failed','cancelled']);
  for (let i = 0; i < samples; i++) {
    const attempt = session.request('ride', {});
    assert.ok(attempt);
    assert.ok(Object.isFrozen(attempt.snapshot.nested), 'immutable start facts');
    assert.equal(session.request('ride', false), null);
    assert.equal(session.active, attempt, 'rejection preserves current attempt');
    assert.equal(session.setPaused('stale', true), false);
    assert.equal(session.cancel('stale', 'late'), null, 'stale cancellation');
    assert.equal(session.finish(attempt.attemptId, JSON.parse('"invalid"'), {}), null, 'invalid terminal state');
    assert.ok(session.setPaused(attempt.attemptId, true) && session.setPaused(attempt.attemptId, false));
    const status = statuses[i % statuses.length];
    const result = session.finish(attempt.attemptId, status, { i });
    assert.equal(result?.status, status);
    assert.equal(session.cancel(attempt.attemptId, 'late'), result, 'same result after duplicate callback');
    assert.equal(releases, i + 1, 'exactly one release');
  }
  const old = session.request('ride', {});
  assert.ok(old);
  session.register('invalid', () => JSON.parse('{"profileId":"test","snapshot":{},"start":true}'));
  assert.equal(session.request('invalid', {}), null, 'reject malformed handlers before replacement');
  session.register('unreadable', () => ({
    profileId:'test', snapshot:{ get value() { return assert.fail('unreadable snapshot'); } }, start:() => {},
  }));
  assert.throws(() => session.request('unreadable', {}), /unreadable snapshot/);
  assert.equal(session.active, old, 'failed preparation preserves the current attempt');
  const unsubscribe = session.subscribe(result => {
    if (result.attemptId === old.attemptId) session.request('ride', {});
  });
  assert.equal(session.request('ride', {}), null, 'nested launch owns the session');
  unsubscribe();
  assert.equal(starts, samples + 2);
  assert.ok(session.active);
  assert.equal(session.request('ride', {}, {
    beforeStart:attempt => session.cancel(attempt.attemptId, 'interrupted'),
  }), null, 'cancelled before start');
  assert.equal(starts, samples + 2);
  assert.equal(session.active, null);
  session.register('broken', () => ({
    profileId:'test', snapshot, start:() => { throw new Error('start failed'); }, release:() => { releases++; },
  }));
  assert.throws(() => session.request('broken', {}), /start failed/);
  assert.equal(session.active, null);
  assert.equal(releases, samples + 4, 'cleanup includes aborted and failed launches');

  session.register('instant', () => ({
    profileId:'test', snapshot, start:attempt => { session.finish(attempt.attemptId, 'completed', {}); },
  }));
  const last = session.request('ride', {});
  assert.ok(last);
  const stop = session.subscribe(result => {
    if (result.attemptId === last.attemptId) session.request('instant', {});
  });
  assert.equal(session.request('ride', {}), null, 'a nested synchronous completion still supersedes replacement');
  assert.equal(session.active, null);
  stop();
}

routes();
budgets();
simulation();
phases();
lifecycle();
console.log(`Properties passed (seed ${seed}, ${samples} samples per series, 16 trial transitions and 32 result contexts).`);
