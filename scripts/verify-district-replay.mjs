import assert from 'node:assert/strict';
import { createDistrictReplaySession } from '../src/online/district-replay-session.js';
import { open } from '../src/replay/replay-player.js';
import { districtScene, districtSceneReference } from '../src/data/modes.js';
import { districtClockEvidence, makeDistrictReplayRecord, sampleDistrictTrack, startDistrictTrack } from '../src/replay/district-replay.js';

const scene = districtSceneReference(districtScene());
const participants = [{ id: 'ɑ', name: 'A' }, { id: 'β', name: 'B' }];
const [a, b] = participants.map(player => player.id);
const makeMatch = matchId => ({
  matchId, scene, participants, endReason: 'completed', standing: participants, winners: [b],
  rounds: [15_000, 115_000].map((goAt, index) => ({
    id: matchId + ':' + (index + 1), number: index + 1, goAt,
    chase: { hunterId: index ? b : a, durationMs: 85_000, events: [
      { type: index ? 'catch' : 'trigger', ms: 2000, actorId: b },
      { type: index ? 'timeout' : 'escape', ms: 9000, actorId: b },
    ] },
    results: participants.map(({ id }) => ({ id, ms: 9000, won: id === b })),
  })),
});
const fixture = makeMatch('match');
const tracks = (errors = [40, 60]) => fixture.rounds.flatMap(round => participants.map(({ id }, index) => {
  const offset = index ? 4400 : 1000;
  const localGoAt = round.goAt - offset;
  const clock = midpoint => ({ before: midpoint - errors[index], after: midpoint + errors[index], serverNow: midpoint + offset });
  const track = startDistrictTrack(round, fixture.matchId, id, true);
  track.open = clock(localGoAt - 300);
  track.close = clock(localGoAt + 9300);
  for (let ms = 0; ms <= 9000; ms += 125) {
    sampleDistrictTrack(track, localGoAt + ms, [ms / 100, index, 0]);
  }
  return track;
}));
const label = event => event.type;

const both = tracks();
assert.equal(districtClockEvidence(both[0]).errorMs, 40);
assert.equal(districtClockEvidence(both[1]).errorMs, 60);
const made = makeDistrictReplayRecord(fixture, a, both, label);
assert.equal(made.segments[0].overlayIssue, null, 'Exactly 100 ms combined uncertainty is aligned');
assert.deepEqual(made.segments[0].tracks.map(track => track.samples[16].tMs), [2000, 2000]);
assert.equal(made.segments[1].markers[0].tMs, 102_000);
assert.deepEqual(makeDistrictReplayRecord(fixture, a, both.slice().reverse(), label), made, 'Arrival order preserves the record');
const overTolerance = open(makeDistrictReplayRecord(fixture, a, tracks([40,61]), label), () => ({}));
assert.equal(overTolerance.segments[0].segment.overlayIssue, 'combined-clock-error');
assert.equal(overTolerance.segments[0].segment.combinedClockErrorMs, 101);
assert.equal(overTolerance.seek(2000).overlayAllowed, false);
assert.equal(overTolerance.seek(2000).positions.length, 2, 'Both tracks can still be selected separately');

for (const [roundIndex, omitted] of [[0, undefined], [1, null]]) {
  const missingClock = { ...fixture, rounds: fixture.rounds.map((round, index) =>
    index === roundIndex ? { ...round, goAt: omitted } : round) };
  const player = open(makeDistrictReplayRecord(missingClock, a, both, label), () => ({}));
  assert.deepEqual(player.record.result.winners, [b]);
  assert.equal(player.seek(player.segments[0].segment.endMs).markers.at(-1).label, 'escape',
    'A fallback segment does not hide the preceding round terminal event');
  for (const [index, { segment }] of player.segments.entries()) {
    const hasOrigin = index < roundIndex;
    assert.equal(segment.overlayIssue, hasOrigin ? null : 'clock-origin-missing');
    assert.ok(segment.tracks.every(track => track.timeBasis === (hasOrigin ? 'match' : 'local')));
    assert.equal(segment.markers[0].tMs - segment.startMs, 2000, 'Server events keep their raw round elapsed time');
    if (hasOrigin) continue;
    const local = player.seekLocal(segment.segmentId, b, 2000);
    assert.equal(local.timing.reason, 'clock-origin-missing');
    assert.deepEqual(local.sample, { tMs: 2000, x: 20, y: 1, z: 0 });
    assert.equal(player.seek(segment.startMs + 2000).overlayAllowed, false);
  }
}
assert.equal(makeDistrictReplayRecord(fixture, a, tracks([40,101]), label).segments[0].tracks[1].timeBasis, 'local');
const noEvidence = tracks();
noEvidence[1].close = null;
noEvidence[3].interrupted = true;
const unaligned = makeDistrictReplayRecord(fixture, a, noEvidence, label);
assert.equal(unaligned.segments[0].tracks[1].timing.reason, 'clock-evidence-missing');
assert.equal(unaligned.segments[1].tracks[1].timing.reason, 'clock-interrupted');
assert.ok(unaligned.segments.every(segment => segment.tracks[1].samples[0].tMs === 0));
assert.equal(unaligned.segments[1].tracks[1].samples[16].tMs, 2000);
const split = tracks();
split[3].samples = split[3].samples.filter(([local]) => local <= 115_000 - 4400 + 5000 || local >= 115_000 - 4400 + 8000);
assert.deepEqual(makeDistrictReplayRecord(fixture, a, split, label).segments[1].tracks[1].gaps, [{ startMs: 105_000, endMs: 108_000 }]);
const retired = makeDistrictReplayRecord({ ...fixture, endReason: 'retired' }, a, both, label);
assert.ok(retired.segments.every(segment => segment.tracks.length === 1 && segment.missingTracks[0].reason === 'early-finish'));

const delivered = [], published = new Map(), clients = new Map();
function makeClient(id, enabled) {
  return createDistrictReplaySession({
    localId:id,enabled:()=>enabled,probeClock:()=>Promise.resolve(null),label,
    publish:record=>{ published.set(id+record.matchId,record); },
    send:(to,raw)=>{ delivered.push({from:id,to,raw}); return true; },
  });
}
const room = (game, phase, round, history = [], districtResult = null) => ({
  format:'district-chase', matchId:game.matchId, phase, districtScene:scene,
  players:participants, round, history, districtResult,
});
const clientsObserve = state => { for (const client of clients.values()) client.observe(state); };
async function drain() {
  for (let turn=0;turn<8;turn++) {
    await Promise.resolve();
    for (const {from,to,raw} of delivered.splice(0)) clients.get(to).receive(from,raw);
  }
}
clients.set(a,makeClient(a,true));
clients.set(b,makeClient(b,false));
const [r1,r2] = fixture.rounds;
clientsObserve(room(fixture,'race',r1));
clients.get(a).sample(r1.goAt+1000,0,[2,4,6]);
clients.get(b).sample(r1.goAt+1000,0,[3,4,6]);
clientsObserve(room(fixture,'between',r1,[r1]));
await drain();
assert.equal(published.size,0,'Round result does not expose match tracks between rounds');
assert.equal(delivered.length,0);
clientsObserve(room(fixture,'race',r2,[r1]));
clients.get(a).sample(r2.goAt+2000,0,[3,4,6]);
clients.get(b).sample(r2.goAt+2000,0,[4,4,6]);
clientsObserve(room(fixture,'done',r2,[r1,r2],fixture));
await drain();
assert.deepEqual(published.get(a+fixture.matchId).result.winners,[b]);
assert.ok(published.get(a+fixture.matchId).segments.every(segment=>segment.missingTracks[0].reason==='recording-disabled'));
assert.ok(published.get(b+fixture.matchId).segments.every(segment=>segment.tracks.length===1 && segment.tracks[0].participantId===a));
const next = makeMatch('rematch');
clientsObserve(room(next,'race',next.rounds[0]));
clients.get(b).receive(a,JSON.stringify({type:'round',matchId:next.matchId,roundId:r1.id,track:both[0]}));
assert.equal(published.has(b+next.matchId),false,'Wrong match or round packet cannot expose an active session');
assert.deepEqual(published.get(b+fixture.matchId).result.winners,[b]);
clients.get(a).sample(next.rounds[0].goAt+1000,0,[1,2,3]);
clientsObserve(room(fixture,'done',r2,[r1,r2],fixture));
clients.get(a).sample(next.rounds[0].goAt+3000,0,[4,5,6]);
clients.get(a).leave();
const unconfirmed = published.get(a+next.matchId);
assert.equal(unconfirmed.result.status,'unconfirmed');
assert.deepEqual(unconfirmed.result.winners,[]);
assert.equal(unconfirmed.segments.length,1);
assert.equal(unconfirmed.segments[0].tracks[0].timeBasis,'local');
assert.deepEqual(unconfirmed.segments[0].tracks[0].samples.map(({ x }) => x), [1, 4],
  'A delayed terminal from the previous match cannot replace the active recording');
assert.equal(delivered.length,0,'Unconfirmed departure never sends tracks');
for (const boundary of ['between', 'second', 'finished-before-exchange']) {
  const match = makeMatch(boundary);
  const [first, second] = match.rounds;
  const received = [];
  const recording = createDistrictReplaySession({
    localId: a, enabled: () => true, probeClock: async () => null,
    send: () => false, publish: record => received.push(record), label,
  });
  recording.observe(room(match, 'race', first));
  recording.sample(first.goAt + 2500, 0, [2, 0, 0]);
  recording.observe(room(match, 'between', first, [first]));
  assert.equal(received.length, 0, 'Waiting to change roles cannot expose the first-round replay');
  const rounds = boundary === 'between' ? [first] : match.rounds;
  if (rounds.length === 2) {
    recording.observe(room(match, 'race', second, [first]));
    recording.sample(second.goAt + 2500, 0, [4, 0, 0]);
  }
  const endReason = boundary === 'finished-before-exchange' ? 'completed' : 'retired';
  const terminal = { ...match, endReason, rounds };
  recording.observe(room(match, 'done', null, rounds, terminal));
  recording.leave();
  const record = received.at(-1);
  assert.equal(record.result.endReason, endReason);
  assert.deepEqual(record.result.winners, match.winners);
  assert.deepEqual(record.segments.map(({ segmentId, tracks }) => [segmentId, tracks.map(({ participantId }) => participantId)]),
    rounds.map(({ id }) => [id, [a]]), 'The local record remains immediately usable without exchange');
}
console.log('District replay passed clock origins and bounds, translated time, packet gating, gaps, recording opt-out, rematch and retirement boundaries.');
