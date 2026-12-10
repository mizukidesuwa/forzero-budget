import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { bindGameplayProfile, gameplaySaveKeyOwner, personalProfileId, setGameplayProfileId } from '../src/core/gameplay-profiles.js';
import { createCareerRunner } from '../src/race/career-runner.js';
import { careerSaveKey, createCareerStore } from '../src/race/career-store.js';
import { createGameplaySession } from '../src/race/gameplay-session.js';
import { loadStoryPackage } from '../src/race/story-package.js';
import { buildRidingScene, chaseRules, checkpointRecordKey, coursesByCampus, createShadowChase, getActiveWeatherId, loadBest,
  setActiveCampus, setStorage, stockBike, TimeTrial, worldState } from '../src/test-exports.js';
import { archivedNightProgressKey } from '../src/race/night-results.js';
import { createRideSession } from '../src/ui/ride-session.js';
import { applySaveSnapshot } from '../src/ui/save-sync.js';

const rawStory = JSON.parse(await readFile(new URL('./fixtures/career-placeholder.json', import.meta.url), 'utf8'));
const content = {
  map: (id, revision) => ['szu', 'ucl'].includes(id) && revision === '2.6.6',
  landmark: ({ landmarkId }) => landmarkId === 'wenshan-lakeside',
  route: ({ routeCode }) => routeCode === 'R1.szu.f.dujuan-climb.forward.1',
};
const story = loadStoryPackage(rawStory, content);
const invalidLink = structuredClone(rawStory);
invalidLink.chapters[0].nodes[0].next = 'missing';
assert.throws(() => loadStoryPackage(invalidLink, content), /career-verification\/first-ride\/intro.*missing/);
const invalidActivity = structuredClone(rawStory);
invalidActivity.chapters[0].nodes.find(node => node.id === 'delivery').action = 'missing-action';
assert.throws(() => loadStoryPackage(invalidActivity, content), /career-verification\/first-ride\/delivery.*missing-action/);

const backing = new Map();
const storage = {
  keys: () => [...backing.keys()],
  get length() { return backing.size; },
  key: index => [...backing.keys()][index] ?? null,
  getItem: key => backing.get(key) ?? null,
  setItem: (key, value) => backing.set(key, value),
  removeItem: key => backing.delete(key),
};
setStorage(storage);
const personal = createCareerStore(bindGameplayProfile());
const rehearsal = createCareerStore(bindGameplayProfile('rehearsal'));
let id = 0;
const newId = () => `fixture-${++id}`;
const session = createGameplaySession({ createId: newId });
for (const action of ['courier', 'time-trial', 'travel']) {
  session.register(action, request => ({ profileId: request.profileId, snapshot: {}, start() {} }));
}
const startActivity = (node, { profileId }, beforeStart) => session.requestWithReason(node.action, { profileId }, { beforeStart });
const createRunner = (store, options = {}) => createCareerRunner({ story, store, startActivity, newId, ...options });
const nodeId = runner => runner.readView().nodeId;
const view = runner => runner.readView().viewId;
const openChoice = runner => {
  const initial = view(runner);
  assert.equal(runner.advance(initial), true);
  assert.equal(runner.advance(initial), false);
  assert.equal(runner.advance(view(runner)), true);
  assert.equal(nodeId(runner), 'choice');
};
const branch = (runner, option) => {
  assert.equal(runner.choose(view(runner), 'absent'), false);
  const choice = view(runner);
  assert.equal(runner.choose(choice, option), true);
  assert.equal(runner.choose(choice, option === 'a' ? 'b' : 'a'), false);
  assert.equal(nodeId(runner), option === 'a' ? 'left' : 'right');
  assert.equal(runner.advance(view(runner)), true);
  assert.equal(nodeId(runner), 'delivery');
};
const report = (runner, attempt, status, facts) => runner.report(session.finish(attempt.attemptId, status, facts));

let official = createRunner(personal);
openChoice(official);
official = createRunner(personal, { runId: official.id });
assert.equal(nodeId(official), 'choice');
branch(official, 'a');
assert.deepEqual(official.preview(view(official)), { reason: 'preview-requires-rehearsal' });
assert.deepEqual(session.requestWithReason('not-registered', {}), { reason: 'unknown-action' });
const sequenceBeforeReject = id;
const noAttempt = () => { throw Error('Rejected request allocated a gameplay attempt'); };
session.register('refused', () => ({ reason: 'budget-exceeded' }));
assert.deepEqual(session.requestWithReason('refused', {}, { beforeStart: noAttempt }), { reason: 'budget-exceeded' });
assert.equal(session.request('refused', {}, { beforeStart: noAttempt }), null);
assert.equal(id, sequenceBeforeReject);
assert.equal(session.active, null);
const delivery = official.start(view(official));
assert.equal(report(official, delivery, 'completed', { landmarkId: 'wenshan-lakeside', timeMs: 21000 }), true);
assert.equal(report(official, delivery, 'completed', {}), false);
assert.equal(nodeId(official), 'climb');

const abandoned = official.start(view(official));
assert.equal(official.report(session.cancel(abandoned.attemptId, 'player-exit')), true);
assert.equal(nodeId(official), 'retry');
official.advance(view(official));
const replacement = official.start(view(official));
assert.notEqual(replacement.attemptId, abandoned.attemptId);
assert.equal(report(official, abandoned, 'completed', { timeMs: 80000 }), false);
assert.equal(official.readView().task.attemptId, replacement.attemptId);
assert.equal(report(official, replacement, 'completed', { timeMs: 90010 }), true);
assert.equal(nodeId(official), 'retry');

official.advance(view(official));
const qualified = official.start(view(official));
const storedOnly = session.finish(qualified.attemptId, 'completed', { timeMs: 90000 });
assert.equal(official.stageResult(storedOnly), true);
assert.equal(nodeId(official), 'climb');
const resumedId = official.id;
official = createRunner(personal, { runId: resumedId });
assert.equal(nodeId(official), 'visit-ucl');
assert.equal(official.report(storedOnly), false);

const versioned = { ...story, version: '2.0.0' };
assert.throws(() => createRunner(personal, { story: versioned, runId: resumedId }), /1\.0\.0/);
official = createRunner(personal, { story: versioned, runId: resumedId, migration: { fromVersion: '1.0.0', nodes: { 'visit-ucl': 'visit-ucl' } } });
assert.equal(nodeId(official), 'visit-ucl');
const failed = official.start(view(official));
assert.equal(report(official, failed, 'failed', { reason: 'load' }), true);
assert.equal(nodeId(official), 'visit-ucl');
const arrived = official.start(view(official));
assert.equal(report(official, arrived, 'completed', { mapId: 'ucl' }), true);
assert.equal(report(official, arrived, 'completed', { mapId: 'ucl' }), false);
assert.equal(official.readView().finished, true);
assert.deepEqual(Object.values(personal.read().receipts).map(receipt => receipt.rewardId), ['chapter', 'visit']);

const migrationProfile = bindGameplayProfile('migration-rehearsal');
const migrationStore = createCareerStore(migrationProfile);
function stageOldQualification() {
  const runner = createRunner(migrationStore);
  openChoice(runner);
  branch(runner, 'a');
  assert.equal(report(runner, runner.start(view(runner)), 'completed', { landmarkId: 'wenshan-lakeside', timeMs: 21000 }), true);
  const attempt = runner.start(view(runner));
  const settled = session.finish(attempt.attemptId, 'completed', { timeMs: 90000 });
  const durable = { ...settled, snapshot: { ...settled.snapshot, rulesRevision: 'old-grip' } };
  assert.equal(runner.stageResult(durable), true);
  return { runId: runner.id, attemptId: attempt.attemptId };
}

const qualifiedBeforeUpgrade = stageOldQualification();
const changedThreshold = structuredClone(versioned);
changedThreshold.chapters[0].nodes.find(node => node.id === 'climb').branches[0].atMost = 89900;
const qualifiedTravel = createRunner(migrationStore, {story: changedThreshold, runId: qualifiedBeforeUpgrade.runId,
  migration: { fromVersion: story.version, nodes: { 'visit-ucl': 'visit-ucl' } }});
assert.equal(nodeId(qualifiedTravel), 'visit-ucl', 'An accepted qualification was rejudged using new rules');
assert.equal(qualifiedTravel.readView().task, null);
const retained = migrationStore.read().results[qualifiedBeforeUpgrade.attemptId];
assert.equal(retained.facts.timeMs, 90000);
assert.equal(retained.snapshot.rulesRevision, 'old-grip');
assert.equal(retained.outcome.packageVersion, story.version);

const completedArrival = qualifiedTravel.start(view(qualifiedTravel));
const stagedArrival = session.finish(completedArrival.attemptId, 'completed', { mapId: 'ucl' });
assert.equal(qualifiedTravel.stageResult(stagedArrival), true);
const newerWithNewRewards = structuredClone(changedThreshold);
newerWithNewRewards.version = '3.0.0';
newerWithNewRewards.chapters[0].nodes.find(node => node.id === 'end').rewards = [{ id: 'new-reward', scope: 'chapter' }];
const finishedAfterUpgrade = createRunner(migrationStore, { story: newerWithNewRewards, runId: qualifiedTravel.id,
  migration: { fromVersion: changedThreshold.version, nodes: { end: 'end' } } });
assert.equal(finishedAfterUpgrade.readView().finished, true);
assert.equal(finishedAfterUpgrade.report(stagedArrival), false);
assert.deepEqual(Object.values(migrationStore.read().receipts).map(receipt => receipt.rewardId), ['chapter', 'visit']);

const legacy = stageOldQualification();
const legacyState = migrationStore.read();
delete legacyState.results[legacy.attemptId].outcome;
migrationProfile.storage.setItem(careerSaveKey, JSON.stringify(legacyState));
assert.throws(() => createRunner(migrationStore, { story: changedThreshold, runId: legacy.runId,
  migration: { fromVersion: story.version, nodes: { climb: 'climb' } } }), /1\.0\.0.*恢复已提交/);
assert.deepEqual(migrationStore.read(), legacyState, 'A missing recovery version changed the durable run');
const legacyRecovered = createRunner(migrationStore, { runId: legacy.runId });
assert.equal(nodeId(legacyRecovered), 'visit-ucl');

for (const timeMs of [90010, 90000]) {
  let preview = createRunner(rehearsal);
  openChoice(preview);
  branch(preview, 'b');
  preview = createRunner(rehearsal, { runId: preview.id });
  assert.equal(nodeId(preview), 'delivery');
  const stagedDelivery = preview.preview(view(preview));
  assert.equal(preview.simulate(stagedDelivery.attemptId, 'completed', { landmarkId: 'wenshan-lakeside', timeMs: 20000 }), true);
  const timed = preview.preview(view(preview));
  assert.equal(preview.simulate(timed.attemptId, 'completed', { timeMs }), true);
  assert.equal(nodeId(preview), timeMs === 90000 ? 'visit-ucl' : 'retry');
  if (timeMs === 90000) {
    const travelled = preview.preview(view(preview));
    assert.equal(preview.simulate(travelled.attemptId, 'completed', { mapId: 'ucl' }), true);
  }
}
assert.equal(Object.keys(personal.read().runs).length, 1);
assert.equal(Object.keys(rehearsal.read().runs).length, 2);
assert.equal(Object.keys(rehearsal.read().receipts).length, 2);
assert.notDeepEqual(rehearsal.read().receipts, personal.read().receipts);

const priorFormal = storage.getItem(careerSaveKey);
const nextPlay = createRunner(personal);
openChoice(nextPlay);
branch(nextPlay, 'b');
assert.ok(report(nextPlay, nextPlay.start(view(nextPlay)), 'completed', { landmarkId: 'wenshan-lakeside', timeMs: 20000 }));
assert.ok(report(nextPlay, nextPlay.start(view(nextPlay)), 'completed', { timeMs: 90000 }));
assert.ok(report(nextPlay, nextPlay.start(view(nextPlay)), 'completed', { mapId: 'ucl' }));
assert.deepEqual(Object.values(personal.read().receipts).map(receipt => receipt.rewardId), ['chapter', 'visit', 'visit']);

const latestFormal = storage.getItem(careerSaveKey);
const previewSaveKey = storage.keys().find(key => gameplaySaveKeyOwner(key)?.profileId === 'rehearsal');
const previewSave = storage.getItem(previewSaveKey);
for (const [first, second] of [[priorFormal, latestFormal], [latestFormal, priorFormal]]) {
  storage.removeItem(careerSaveKey);
  await applySaveSnapshot({ format: 'litchi-save', version: 1, storage: { [careerSaveKey]: first } });
  await applySaveSnapshot({ format: 'litchi-save', version: 1, storage: { [careerSaveKey]: second } });
  await applySaveSnapshot({ format: 'litchi-save', version: 1, storage: { [careerSaveKey]: second } });
  assert.deepEqual(Object.keys(personal.read().runs).sort(), [nextPlay.id, official.id].sort());
  assert.equal(Object.keys(personal.read().receipts).length, 3);
  assert.equal(storage.getItem(previewSaveKey), previewSave);
}

setActiveCampus('szu');
buildRidingScene('szu');
const course = coursesByCampus.szu.find(event => event.id === 'dujuan-climb');
const race = new TimeTrial(course, stockBike);
worldState.race = race;
const ride = createRideSession({ race, clearInput() {} });
setGameplayProfileId('rehearsal');
race.start();
const key = checkpointRecordKey(course, 'bike', race.environmentKey);
setGameplayProfileId(personalProfileId);
race.splits = race.reference.splits.map(value => value * 0.7);
race.finishAt(race.splits.at(-1));
assert.equal(storage.getItem(key), null, 'A delayed preview best reached the personal profile');
assert.equal(loadBest(course, 'bike', race.environmentKey, bindGameplayProfile('rehearsal').storage)?.time, race.elapsed);
assert.equal(race.sessionRecords.size, 0, 'A preview best reached the personal in-memory records');
const previewStorageKey = backing.keys().find(key => gameplaySaveKeyOwner(key)?.key?.startsWith('checkpoints:'));
assert.equal(gameplaySaveKeyOwner(previewStorageKey).profileId, 'rehearsal');

setGameplayProfileId('rehearsal');
race.start({ weather: 'night' }, ride.timedContext('solo'));
assert.equal(getActiveWeatherId(), 'night');
setGameplayProfileId(personalProfileId);
race.splits = course.gates.map((_, index) => 89_000 * index / (course.gates.length - 1));
const night = race.finishAt(89_000);
const rehearsalStorage = bindGameplayProfile('rehearsal').storage;
assert.equal(storage.getItem(archivedNightProgressKey), null);
assert.equal(rehearsalStorage.getItem(archivedNightProgressKey), null);
assert.equal(loadBest(course, 'bike', race.environmentKey, storage), null);
const rehearsalNight = loadBest(course, 'bike', race.environmentKey, rehearsalStorage);
assert.equal(rehearsalNight?.time, 89_000);
assert.deepEqual(rehearsalNight?.splits, night.facts.splitsMs);

const chase = createShadowChase();
setGameplayProfileId('rehearsal');
assert.ok(chase.start({ event: course, reference: course.benchmark }));
chase.phase = 'active';
chase.elapsedMs = 43000;
setGameplayProfileId(personalProfileId);
chase.finishCaught();
assert.equal(chase.progress.wins, 0);
assert.equal(storage.getItem(chaseRules.storageKey), null);
assert.equal(JSON.parse(bindGameplayProfile('rehearsal').storage.getItem(chaseRules.storageKey)).wins, 1);

console.log('Career package validation, continuation, task identity, threshold, rewards and gameplay profile isolation passed.');
