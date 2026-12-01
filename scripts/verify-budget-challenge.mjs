import assert from 'node:assert/strict';
import {
  issueBudgetChallenge, readBudgetChallenge, readChallengeResult, resultFromBudgetAttempt, verifyBudgetAttempt,
  verifyChallengeParts,
} from '../src/race/budget-challenge.js';
import {
  mergeChallengeArchives, readChallengeArchive, reviewChallengeEntry,
} from '../src/race/budget-challenge-archive.js';
import { raceEnvironmentKey } from '../src/race/environment-key.js';
import tuning from '../src/ride/tuning-rules.js';
import { coursesByCampus } from '../src/test-exports.js';
import { resolveRouteRef } from '../src/world/route-resolver.js';

const mapRevision = '2.6.6', oldRules = '2.6.6';
const r1 = 'R1.szu.f.dujuan-climb.forward.1';
const course = coursesByCampus.szu.find(event => event.id === 'dujuan-climb');
assert.ok(course);
const environmentKey = raceEnvironmentKey(course, {
  weather: 'rain', trafficMode: 'standard', trafficSeed: '2034', collision: true,
  wind: { speed: 3.3, angle: 1.3 }, windMode: 'gust', windSeed: '952',
});

function testRules(burstPrice) {
  const prices = { ...tuning.prices, bike: { ...tuning.prices.bike, sprint: { ...tuning.prices.bike.sprint, burst: burstPrice } } };
  function summarize(vehicle, parts) {
    const build = tuning.summarize(vehicle, parts);
    return { ...build, total: build.items.reduce((sum, { slot, key }) => sum + prices[vehicle][slot][key], 0) };
  }
  return {
    prices, summarize,
    violation(vehicle, parts, _policy, limit) {
      const build = summarize(vehicle, parts);
      return build.illegal ? '装有违禁魔改件' : build.total > limit ? `超预算 ¥${build.total - limit}` : '';
    },
  };
}
const byRevision = { [oldRules]: tuning, 'test-burst-261': testRules(261), 'test-burst-280': testRules(280) };

function dependencies(szu = coursesByCampus.szu) {
  return {
    rulesFor: revision => byRevision[revision] ?? null,
    resolveRoute(route, options) {
      if (options.mapRevision !== mapRevision) return null;
      return resolveRouteRef(route, { ...options, coursesByCampus: { ...coursesByCampus, szu } });
    },
  };
}

const draft = {
  challengeId: 'dujuan-rain-400', routeRef: r1, mapRevision, environmentKey,
  vehicle: 'bike', budgetLimit: 400, rulesRevision: oldRules,
};
const verified = issueBudgetChallenge(draft, dependencies());
const { challenge, route } = verified;
assert.equal(challenge.layout, '10f1945d');
assert.equal(route.code, r1);
assert.deepEqual(readBudgetChallenge(JSON.parse(JSON.stringify(challenge)), dependencies()).challenge, challenge);
assert.equal(raceEnvironmentKey(route.event, verified.environment), environmentKey);
assert.deepEqual(
  [verified.environment.weather, verified.environment.trafficSeed, verified.environment.windSeed, verified.environment.collision],
  ['rain', '2034', '952', true],
);
const movedGates = [{ ...course.gates[0], p: course.gates[0].p.map((value, axis) => axis === 0 ? value + 2 : value) }, ...course.gates.slice(1)];
const moved = dependencies([{ ...course, gates: movedGates }]);
assert.equal(issueBudgetChallenge(draft, moved).challenge.layout, '53948305');
assert.throws(() => readBudgetChallenge(challenge, moved), { field: 'routeRef.layout' });
assert.throws(() => readBudgetChallenge({ ...challenge, layout: '8e6ac5db' }, dependencies()), { field: 'layout' });
assert.throws(() => readBudgetChallenge({ ...challenge, mapRevision: 'missing-revision' }, dependencies()), /szu.*missing-revision/);
assert.throws(() => readBudgetChallenge({ ...challenge, rulesRevision: 'unknown' }, dependencies()), { field: 'rulesRevision' });
assert.throws(() => issueBudgetChallenge({ ...draft, routeRef: 'R1.szu.f.dujuan-climb.reverse.1' }, dependencies()), { field: 'environmentKey' });

const parts = { tyres: 'stock', gears: 'short', brakes: 'stock', frame: 'stock', sprint: 'burst' };
const snapshot = {
  challengeId: challenge.challengeId, attemptId: 'alpha-1', participantId: 'alpha', gameVersion: '2.6.6fork-b8',
  mapId: 'szu', mapRevision, routeKey: route.key, layout: challenge.layout, environmentKey,
  vehicle: 'bike', parts, budgetLimit: 400, rulesRevision: oldRules,
};
assert.equal(verifyBudgetAttempt(verified, snapshot).cost, 400);
assert.throws(() => verifyChallengeParts(verified, { ...parts, gears: 'long', sprint: 'endurance' }), /超预算 ¥20/);
assert.throws(() => verifyChallengeParts(verified, { ...parts, frame: 'gravity' }), /违禁/);
assert.throws(() => verifyChallengeParts(verified, { ...parts, frame: undefined }), { field: 'parts.frame' });
assert.throws(() => verifyChallengeParts(verified, { ...parts, frame: 'unknown-frame' }), { field: 'parts.frame' });
assert.throws(() => verifyChallengeParts(verified, { ...parts, motor: 'stock' }), { field: 'parts.motor' });
const missingSlot = { ...parts };
delete missingSlot.frame;
assert.throws(() => verifyChallengeParts(verified, missingSlot), /缺少配件槽位/);
for (const [vehicle, catalog] of Object.entries(tuning.prices)) {
  const stock = Object.fromEntries(Object.keys(catalog).map(slot => [slot, 'stock']));
  const forVehicle = issueBudgetChallenge({ ...draft, vehicle }, dependencies());
  assert.deepEqual(verifyChallengeParts(forVehicle, stock), { parts: stock, cost: 0 });
}

const timeMs = 89000.375;
const splitsMs = route.event.gates.map((_, index) =>
  365.25 + (timeMs - 365.25) * index / (route.event.gates.length - 1));
splitsMs[splitsMs.length - 1] = timeMs;
const attempt = {
  attemptId: snapshot.attemptId, status: 'completed', snapshot,
  facts: { completion: 'full', challengeEligible: true, timeMs, splitsMs },
};
const file = resultFromBudgetAttempt(verified, attempt);
assert.deepEqual(readChallengeResult(verified, JSON.parse(JSON.stringify(file))).result, file);
assert.deepEqual(readChallengeResult(verified, file).cost, 400);
assert.throws(() => resultFromBudgetAttempt(verified, { ...attempt, status: 'cancelled' }), { field: 'attemptId' });
assert.throws(() => resultFromBudgetAttempt(verified, { ...attempt, attemptId: 'alpha-retry' }), { field: 'attemptId' });
assert.throws(() => resultFromBudgetAttempt(verified, { ...attempt, facts: { ...attempt.facts, completion: 'practice' } }), { field: 'attemptId' });
assert.throws(() => readChallengeResult(verified, { ...file, timeMs: timeMs + 1 }), { field: 'splitsMs' });
assert.throws(() => readChallengeResult(verified, { ...file, splitsMs: [...splitsMs].reverse() }), { field: 'splitsMs' });
assert.throws(() => readChallengeResult(verified, { ...file, schemaVersion: 2 }), { field: 'schemaVersion' });
for (const [field, value] of [
  ['challengeId', 'other'], ['routeKey', route.key.replace('forward', 'reverse')], ['layout', '53948305'],
  ['mapRevision', 'other-map'], ['environmentKey', environmentKey.replace('952', '953')],
  ['environmentKey', environmentKey.replace('true', 'false')], ['vehicle', 'chair'], ['rulesRevision', 'test-burst-280'],
]) {
  assert.throws(() => readChallengeResult(verified, { ...file, snapshot: { ...file.snapshot, [field]: value } }), { field });
}
const beta = readChallengeResult(verified, {
  ...file, snapshot: {
    ...file.snapshot, participantId: 'beta', attemptId: 'beta-7', gameVersion: 'later-display-only-build',
    parts: { ...parts, sprint: 'endurance' },
  },
});
assert.equal(beta.cost, 340);
assert.equal(beta.groupKey, verified.groupKey);

const archiveJson = results => JSON.stringify({ format: 'BudgetChallengeArchive', schemaVersion: 1, entries: [{ challenge, results }] });
const originalArchive = archiveJson([file, beta.result]);
const firstRestore = mergeChallengeArchives(null, originalArchive);
assert.equal(mergeChallengeArchives(firstRestore.raw, originalArchive).raw, firstRestore.raw, 'repeated backup restore is idempotent');
const forged = { ...file, timeMs: timeMs + 1, splitsMs: [...file.splitsMs.slice(0, -1), timeMs + 1] };
const conflict = mergeChallengeArchives(firstRestore.raw, archiveJson([forged]));
assert.deepEqual(conflict.conflicts, ['alpha-1']);
assert.equal(conflict.raw, firstRestore.raw);
const [restored] = readChallengeArchive(conflict.raw).entries;
assert.deepEqual(reviewChallengeEntry(restored, dependencies()).ranked.map(row => [row.place, row.cost]), [[1, 400], [1, 340]]);
const historical = reviewChallengeEntry(restored, { ...dependencies(), rulesFor: () => null });
assert.match(historical.reason, /缺少规则或价表/);
assert.deepEqual(historical.unverified.map(row => row.result.timeMs), [timeMs, timeMs]);
assert.equal(historical.ranked.length, 0);
const unavailableRevision = 'missing-revision';
const unavailableChallenge = {
  ...restored.challenge, mapRevision: unavailableRevision,
  routeRef: { ...restored.challenge.routeRef, mapRevision: unavailableRevision },
};
const unavailableResults = restored.results.map(result => ({
  ...result, snapshot: { ...result.snapshot, mapRevision: unavailableRevision },
}));
const unavailableArchive = JSON.stringify({ ...readChallengeArchive(conflict.raw),
  entries: [{ challenge: unavailableChallenge, results: unavailableResults }] });
const [unavailableEntry] = readChallengeArchive(unavailableArchive).entries;
const unavailable = reviewChallengeEntry(unavailableEntry, dependencies());
assert.match(unavailable.reason, /szu.*missing-revision/);
assert.deepEqual(unavailable.unverified.map(row => row.result), unavailableResults);
assert.deepEqual(unavailable.ranked, []);
assert.throws(() => readBudgetChallenge({ ...unavailableChallenge, schemaVersion: 99 }, dependencies()), { field: 'schemaVersion' });
assert.throws(() => readBudgetChallenge({ ...unavailableChallenge,
  routeRef: { ...unavailableChallenge.routeRef, schemaVersion: 99 } }, dependencies()), /路线码或路线类型无效/);
assert.throws(() => readBudgetChallenge({ ...challenge, routeRef: { ...challenge.routeRef, source: 'unknown' } }, dependencies()),
  /路线码或路线类型无效/);

for (const [rulesRevision, over] of [['test-burst-261', 1], ['test-burst-280', 20]]) {
  const reissued = issueBudgetChallenge({ ...draft, challengeId: `dujuan-${rulesRevision}`, rulesRevision }, dependencies());
  assert.throws(() => verifyChallengeParts(reissued, parts), new RegExp(`超预算 ¥${over}$`));
  assert.notEqual(reissued.groupKey, verified.groupKey);
  assert.equal(readChallengeResult(verified, file).cost, 400);
}
parts.sprint = 'endurance';
splitsMs[0] = 19;
assert.equal(file.snapshot.parts.sprint, 'burst');
assert.equal(file.splitsMs[0], 365.25);
console.log('Budget challenge contract: exact Dujuan layout, complete environment, five slots, versioned pricing, immutable attempts and raw splits passed.');
