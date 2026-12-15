import { createRideClip } from '../src/replay/ride-clip.js';
import assert from 'node:assert/strict';
import { open } from '../src/replay/replay-player.js';
import { readReplayRecord } from '../src/replay/replay-record.js';
import { replayFromTimedAttempt } from '../src/replay/timed-replay.js';

const mapId = 'fixture-harbor';
const participants = ['alpha', 'beta', 'gamma'].map(participantId => ({ participantId, name: participantId.toUpperCase() }));
const sample = (tMs, x, y = 5.452) => ({ tMs, x, y, z: 25 });
const track = (participantId, samples, timeBasis = 'match', gaps = []) => ({ participantId, timeBasis, samples, gaps });
const marker = { tMs: 102000, type: 'catch', label: '抓捕成功', participantId: 'beta' };
const outcome = { scores: { alpha: 1, beta: 1 }, status: 'confirmed' };
const record = {
  schemaVersion: 1, matchId: 'match-12', rulesRevision: 'sample-rules', mode: 'fixture-mode', participants,
  segments: [
    {
      segmentId: 'round-1', mapId, mapRevision: 'old', startMs: 0, endMs: 85000,
      tracks: [
        track('alpha', [sample(0, 0), sample(5000, 5), sample(8000, 8), sample(85000, 85)], 'match', [{ startMs: 5000, endMs: 8000 }]),
        track('beta', [sample(0, 0), sample(85000, 85)]),
        track('gamma', [sample(0, 15), sample(85000, 100)]),
      ],
      roles: { alpha: 'hunter', beta: 'runner' },
    },
    {
      segmentId: 'round-2', mapId, mapRevision: 'old', startMs: 100000, endMs: 175000,
      tracks: [
        track('beta', [sample(0, 2), sample(4000, 6)], 'local'),
        track('alpha', [sample(100000, 100), sample(104000, 104)]),
        track('gamma', [sample(100000, 102), sample(100000, 104)]),
      ],
      roles: { alpha: 'runner', beta: 'hunter' },
      markers: [marker],
    },
  ],
  result: outcome,
};
const view = Object.freeze({
  mapId, mapRevision: 'old', project: position => [position.x, position.z], rideElevation: () => 4.952,
});
let requests = 0;
const resolveMap = (id, revision) => {
  requests++;
  return id === mapId && revision === 'old' ? view : null;
};
const player = open(record, resolveMap);
assert.equal(requests, 1, 'both segments keep the same opened revision');
assert.equal(player.durationMs, 175000);
assert.deepEqual(player.seek(2500).positions.map(({ sample }) => sample.x), [2.5, 2.5, 17.5]);
assert.deepEqual(player.seek(6500).positions.map(({ sample }) => sample ? Math.round(sample.x * 1000) : null),
  [null, 6500, 21500]);
assert.equal(player.seek(5000).positions[0].sample.x, 5);
assert.equal(player.seek(8000).positions[0].sample.x, 8);
assert.equal(player.seek(90000).view, null);
assert.equal(player.seek(101999).markers.length, 0);
assert.equal(player.seek(102000).markers[0].detail, '抓捕成功');
assert.equal(player.seek(102000).positions[0].participantId, 'alpha');
assert.deepEqual(player.seekLocal('round-2', 'beta', 2000).sample, sample(2000, 4));
assert.equal(player.seekLocal('round-1', 'beta', 2000), null);
assert.deepEqual(player.segments[1].segment.missingTracks, [{ participantId: 'gamma', reason: 'invalid-track' }]);
assert.deepEqual(readReplayRecord(player.record), player.record);
const detailPlayer = open(record, resolveMap, { catch: ({ label, participantId }) => `${label} · ${participantId}` });
assert.equal(detailPlayer.seek(102000).markers[0].detail, '抓捕成功 · beta');
assert.deepEqual(detailPlayer.seek(102000).positions, player.seek(102000).positions);
assert.deepEqual(detailPlayer.record.result, outcome);
assert.throws(() => open({ ...record, schemaVersion: 2 }, resolveMap), /版本不兼容/);
assert.throws(() => open({ ...record, participants: [...participants, participants[0]] }, resolveMap), /参与者/);

const noMap = open(record, () => null);
assert.deepEqual(noMap.seek(102000).view.requiredMap, { mapId, mapRevision: 'old' });
assert.equal(noMap.seek(102000).positions[0].sample, null);
assert.deepEqual(noMap.record.result, outcome);
assert.equal(noMap.seek(102000).markers[0].label, '抓捕成功');
const noOverlay = open({ ...record, segments: [{ ...record.segments[0], overlayIssue: 'combined-error' }] }, resolveMap);
assert.equal(noOverlay.seek(2000).overlayAllowed, false);
assert.equal(noOverlay.seek(2000).positions.length, 3);

const attempt = {
  attemptId: 'time-trial-1', actionId: 'time-trial', status: 'completed', profileId: 'personal',
  snapshot: { mapId, mapRevision: 'old', rulesRevision: 'sample-rules' },
  facts: { timeMs: 2000.23456, splitsMs: [350, 2000.23456], completion: 'full' },
};
const recording = { attemptId: attempt.attemptId, frames: [
  [0, 1, 0.5, 25, 0, 0, 0, 0], [2000.235, 6, 0.5, 25, 0, 0, 5, 0],
] };
const timed = replayFromTimedAttempt(attempt, recording, participants[0], resolveMap);
assert.equal(timed.matchId, attempt.attemptId);
assert.deepEqual(timed.result, attempt.facts);
assert.equal(timed.segments[0].tracks[0].samples[0].y, 5.452);
assert.equal(timed.segments[0].tracks[0].samples.at(-1).tMs, attempt.facts.timeMs);
for (const replay of [
  replayFromTimedAttempt(attempt, { ...recording, attemptId: 'other' }, participants[0], resolveMap),
  replayFromTimedAttempt(attempt, null, participants[0], resolveMap),
  replayFromTimedAttempt(attempt, recording, participants[0], () => null),
]) {
  assert.equal(replay.segments[0].tracks.length, 0);
  assert.deepEqual(replay.result, attempt.facts);
}
console.log('ReplayRecord playback passed three participants, disconnected tracks, round/local seeking, missing maps and exact legacy height.');

const clip = createRideClip();
const pose = { position:[0,0,0], heading:3.13, travel:0, speed:6, vehicle:'bike', lean:0, steering:0,
  brakePitch:0, vibration:0, compression:0, stand:.2, tuck:.3, pedalPhase:-3.13, sceneTime:0, trafficTime:0 };
for (let i = 0; i < 180; i++) {
  if (clip.due(.1, pose.speed)) clip.push({ ...pose, position:[i*.6,0,0], travel:i*.6, sceneTime:i*.1 });
}
assert.equal(clip.available,true);
assert.equal(clip.duration(),8);
assert.ok(Math.abs(clip.sample(0).position[0] - 59.4) < .00001);
assert.ok(Math.abs(clip.sample(7.95).travel - 107.1) < .00001);
clip.clear();
assert.equal(clip.sample(0),null);
assert.equal(clip.due(.25,0),false);
clip.due(.1,6); clip.push({ ...pose, terrainPitch:.20 });
clip.due(.1,6); clip.push({ ...pose, heading:-3.13, pedalPhase:3.13, terrainPitch:-.10 });
assert.ok(Math.abs(clip.sample(.05).heading) > 3.13 && Math.abs(clip.sample(.05).pedalPhase) > 3.13);
assert.ok(Math.abs(clip.sample(.05).terrainPitch - .05) < 1e-9, 'A roadside replay interpolates the recorded chassis pitch');
clip.due(.1,6); clip.push({ ...pose, position:[200,0,0] });
assert.equal(clip.duration(),0,'Recovery must start a new clip');
assert.deepEqual(clip.sample(0).position,[200,0,0]);
for (const axis of ['lean','chairRoll']) {
  clip.clear();
  clip.due(.1,6);
  clip.push({...pose,[axis]:.5});
  for(let i=1;i<=120;i++) {
    if (clip.due(1/120,0,i<=60)) clip.push({...pose,speed:0,[axis]:.5*Math.exp(-7*i/120)});
  }
  assert.ok(clip.duration()>.5 && clip.duration()<1);
  assert.ok(clip.sample(.12)[axis]>.15 && clip.sample(.12)[axis]<.36);
  assert.ok(clip.sample(clip.duration())[axis]<.005);
  assert.equal(clip.due(.25,0),false,'a settled pose stops recording');
}
console.log('Roadside clips bound memory and time, interpolate angle wraps, preserve idle stops and split at recovery.');
