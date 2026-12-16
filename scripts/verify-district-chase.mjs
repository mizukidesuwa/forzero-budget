import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

import tuning190 from '../src/data/tuning-190.cjs';
// The reference timeline exercises the archived London coordinates. Player
// clients register only the active districts, covered by four-player QA.
import '../src/data/retired-maps.js';

const releaseRevision = '031cf5e67e7337861dc9cef132e5f97cec796c70';
const captureFrom = process.argv.find(argument => argument.startsWith('--capture-from='))?.slice(15);
if (captureFrom) {
  const git = (...args) => execFileSync('git', args, { cwd: captureFrom, encoding: 'utf8' }).trim();
  assert.equal(git('rev-parse', 'HEAD'), releaseRevision);
  assert.equal(git('status', '--porcelain'), '');
}
const { createRideServer } = await import(captureFrom
  ? pathToFileURL(resolve(captureFrom, 'server/server.mjs'))
  : new URL('../server/server.mjs', import.meta.url));

class Response extends Writable {
  chunks = [];
  writeHead(status) { this.status = status; }
  flushHeaders() {}
  _write(chunk, _encoding, done) { this.chunks.push(chunk.toString()); done(); }
  state() {
    const event = this.chunks.findLast(chunk => chunk.startsWith('event: room\n'));
    return event && JSON.parse(event.split('\n')[1].slice(6));
  }
}

async function runTimeline({ scene, shift = 0, leaveOnRound = 0, maps } = {}) {
  const server = createRideServer({ page: 'test', iceServers: [], maps });
  const now = Date.now;
  let clock = 10_000;
  Date.now = () => clock;
  function emit(method, url, body, token) {
    const request = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    Object.assign(request, { method, url, complete: true, headers: {
      'content-type': 'application/json', authorization: 'Bearer ' + token,
    } });
    const response = new Response();
    server.emit('request', request, response);
    return response;
  }
  async function request(url, body, token, status = 200) {
    const response = emit('POST', url, body, token);
    await new Promise(done => response.once('finish', done));
    const result = JSON.parse(response.chunks.join(''));
    assert.equal(response.status, status, JSON.stringify(result));
    return result;
  }
  async function enter(name, details) {
    const member = await request('/online/rooms', { name, protocol: captureFrom?4:tuning190.protocol, districtChase: true, roundIdentity: true, ...details });
    const base = '/online/rooms/' + member.room.code;
    member.command = (action, payload, status) => request(base + '/command?id=' + member.id, { action, ...payload }, member.token, status);
    member.stream = emit('GET', base + '/events?id=' + member.id + '&token=' + member.token);
    assert.equal(member.stream.status, 200);
    return member;
  }
  try {
    const host = await enter('Host', {
      format: 'district-chase', ...(scene && { districtScene: scene }),
      route: { campus: scene?.mapId ?? 'ucl', mapRevision: scene?.mapRevision, id: scene?.courseId ?? 'square-circuit', seed: null, layout: '0123abcd' },
    });
    const guest = await enter('Guest', { code: host.room.code });
    const ready = async () => {
      await host.command('ready', { ready: true });
      await guest.command('ready', { ready: true });
      await host.command('start');
      return host.stream.state().round;
    };
    const names = { [host.id]: 'host', [guest.id]: 'guest' };
    const visit = (member, round, zoneId, x, z, status) => member.command('district-zone',
      { round: round.number, roundId: round.id, zoneId, x, z }, status);
    const tag = (member, round, target, status) => member.command('tag', { round: round.number, roundId: round.id, targetId: target.id }, status);
    const describe = ({ phase, nextHunterId, history, standing, winners }) => ({
      phase, nextHunter: names[nextHunterId] ?? null,
      rounds: history.map(round => ({
        number: round.number, hunter: names[round.chase.hunterId],
        duration: round.deadline - round.goAt, headStart: round.chase.headStartMs,
        trigger: round.chase.trigger, exit: round.chase.exit, result: round.chase.settledReason,
        caught: Object.fromEntries(Object.entries(round.chase.caught).map(([id, ms]) => [names[id], ms])),
        results: round.results.map(({ id, ...result }) => ({ player: names[id], ...result })),
      })),
      standing: standing.map(({ id, name, ...result }) => ({ player: names[id], ...result })),
      winners: winners.map(id => names[id]),
    });
    const leave = async () => {
      await guest.command('leave');
      return { remaining: host.stream.state(), departed: guest.stream.state(), hostId: host.id, guestId: guest.id };
    };
    const { districtScene: resolveScene } = await import('../src/data/modes.js');
    const activeScene = resolveScene(scene ?? undefined);
    const [z1, z2, zA, zB] = activeScene.zones;
    const first = await ready();
    await visit(guest, first, z1.id, z1.x, z1.z, 409);
    clock = first.goAt + 1000;
    await tag(host, first, guest, 409);
    await visit(host, first, z1.id, z1.x, z1.z, 403);
    await visit(guest, first, zA.id, zA.x, zA.z, 409);
    await visit(guest, first, z1.id, z1.x - 100, z1.z, 400);
    await visit(guest, first, z1.id, z1.x, z1.z);
    if (leaveOnRound === 1) return await leave();
    clock = first.goAt + 3000;
    await visit(guest, first, z2.id, z2.x, z2.z);
    clock = first.goAt + 30_000;
    await visit(guest, first, zB.id, zB.x, zB.z);
    const between = describe(host.stream.state());
    const second = await ready();
    clock = second.goAt + 12_340;
    await tag(guest, first, host, 409);
    if (leaveOnRound === 2) return await leave();
    await tag(guest, second, host);
    const ended = host.stream.state();
    const done = describe(ended);
    await host.command('config');
    if (!captureFrom) assert.equal(host.stream.state().districtResult, null, 'Rematch clears the previous live terminal result');
    const rematch = await ready();
    assert.notEqual(first.id, rematch.id);
    clock = rematch.deadline;
    await tag(host, rematch, guest, 409);
    await sleep(550);
    const timeout = describe(host.stream.state());
    const leftBetween = captureFrom ? null : await leave();
    return { between, done, timeout, ended, hostId: host.id, guestId: guest.id, leftBetween };
  } finally {
    Date.now = now;
    server.emit('close');
  }
}

const { between, done, timeout, ended, hostId, guestId, leftBetween } = await runTimeline();
const comparison = { releaseRevision, between, done, timeout };
if (captureFrom) {
  console.log(JSON.stringify(comparison, null, 2));
} else {
  const baseline = JSON.parse(readFileSync(new URL('./fixtures/district-chase-v2.6.6.json', import.meta.url), 'utf8'));
  assert.deepEqual(comparison, baseline);
  assert.equal(ended.districtResult.matchId, ended.matchId);
  assert.equal(ended.districtResult.endReason, 'completed');
  assert.deepEqual(ended.districtResult.scene, ended.districtScene);
  assert.deepEqual(ended.districtResult.participants.map(player => player.id), [hostId, guestId]);
  assert.deepEqual(ended.districtResult.rounds.map(round => [round.id, round.goAt]), ended.history.map(round => [round.id, round.goAt]));
  assert.deepEqual(ended.history[0].chase.events, [
    { type: 'trigger', ms: 1000, actorId: guestId, zoneId: '1' },
    { type: 'escape', ms: 30_000, actorId: guestId, zoneId: 'B' },
  ]);
  assert.deepEqual(ended.history[1].chase.events, [{ type: 'catch', ms: 12_340, actorId: guestId, targetId: hostId }]);
  assert.equal(leftBetween.remaining.districtResult.endReason, 'retired', 'Between rounds departure is not a complete match');
  assert.equal(leftBetween.remaining.districtResult.rounds.length, 1);
  assert.equal(leftBetween.remaining.districtResult.rounds[0].chase.events.at(-1)?.type, 'timeout');
  assert.equal(leftBetween.departed.districtResult, null);
  for (const leaveOnRound of [1, 2]) {
    const { remaining, departed } = await runTimeline({ leaveOnRound });
    assert.equal(remaining.districtResult.endReason, 'retired');
    assert.equal(remaining.districtResult.rounds.length, leaveOnRound);
    assert.equal(remaining.districtResult.rounds.at(-1).chase.events.at(-1).type, 'retire');
    assert.equal(departed.districtResult, null, 'The disconnected client received no terminal confirmation');
  }

  const { mapDefinition, registerMapDefinition } = await import('../src/data/maps.js');
  const { SZU_DISTRICT_SCENE, SHUNDE2_DISTRICT_SCENE, districtScene, districtScenes, districtSceneForMap, districtSceneReference, districtChaseZoneAt, districtChaseRules, registerDistrictScene } = await import('../src/data/modes.js');
  const { registerCampus } = await import('../src/world/registry.js');
  const { createWorldQuery } = await import('../src/world/query.js');
  const { districtChaseSpawn, evaluateDistrictChase } = await import('../src/race/district-chase.js');
  const { ROAD_Y } = await import('../src/core/math.js');
  const { buildRidingScene, setActiveCampus } = await import('../src/test-exports.js');

  // Verify SZU and Shunde2 district scenes are registered and have rideable, unobstructed spawns/zones
  assert.ok(districtScenes().length >= 3);
  for (const [mapId, ref] of [['szu', SZU_DISTRICT_SCENE], ['shunde2', SHUNDE2_DISTRICT_SCENE]]) {
    const mapScene = districtSceneForMap(mapId);
    assert.equal(mapScene?.sceneId, ref.sceneId);
    setActiveCampus(mapId);
    buildRidingScene(mapId);
    const mapQuery = createWorldQuery(mapId, mapScene.mapRevision);
    for (const pt of [mapScene.start, ...mapScene.zones]) {
      assert.equal(mapQuery.safeToRide(pt.x, pt.z, mapId === 'szu', false), true, `${mapId} zone safeToRide`);
      assert.equal(Boolean(mapQuery.buildingAt(pt.x, pt.z, 0, mapQuery.rideElevation(pt.x, pt.z) + 1.1)), false, `${mapId} zone clear of buildings`);
    }
    const szuOrShunde2Run = await runTimeline({ scene: districtSceneReference(mapScene) });
    assert.equal(szuOrShunde2Run.done.phase, 'done', `${mapId} district chase completes two rounds`);
  }
  const original = districtScene(), mapId = 'district-qa', shift = 1000;
  const move = ({ x, z, ...point }) => ({ ...point, x: x + shift, z: z + shift });
  registerMapDefinition({ ...mapDefinition('ucl'), id: mapId, mapRevision: 'translated-1',
    fixedCourses: [original.courseId], seed: null, workshop: null, online: ['fixed'] });
  let obstruction = false;
  registerCampus(mapId, { rideElevation: () => 4, buildingAt: () => obstruction });
  const scene = registerDistrictScene({
    ...original, sceneId: 'translated-district', sceneRevision: '1', mapId, mapRevision: 'translated-1',
    start: move(original.start), zones: original.zones.map(zone => ({ ...move(zone), name: 'Translated ' + zone.id })),
  });
  const query = createWorldQuery(scene.mapId, scene.mapRevision);
  registerMapDefinition({ ...mapDefinition(mapId), mapRevision: 'translated-2' });
  registerCampus(mapId, { rideElevation: () => 9, buildingAt: () => true });
  const context = { scene, rules: districtChaseRules, query };
  const spawn = districtChaseSpawn(context);
  assert.deepEqual(spawn, { position: [1120, 4 + ROAD_Y, 1180], heading: original.start.heading });
  assert.equal(districtChaseZoneAt(scene, 120, 79, 'trigger'), null);
  assert.equal(districtChaseZoneAt(scene, 1120, 1079, 'trigger')?.id, '1');
  const snap = {
    active: true, phase: 'race', role: 'hunter', hunterId: 'h', caughtMap: {}, isCaught: false,
    selfCaughtAt: null, totalRunners: 1, caughtCount: 0, remainingRunners: 1, retiredIds: new Set(),
    countdownMs: 0, elapsedMs: 4500, remainingMs: 80_500, headStartRemainingMs: 0, hunterLocked: false, settledReason: null,
  };
  const rider = { id: 'r', name: 'Runner', position: [1123, 4 + ROAD_Y, 1180], heading: 0 };
  assert.equal(evaluateDistrictChase(context, snap, null, spawn.position, [rider]).catchCandidate?.id, 'r', 'Three meters is in range');
  const distant = { ...rider, position: [1126, 4 + ROAD_Y, 1180] };
  assert.equal(evaluateDistrictChase(context, snap, null, spawn.position, [distant]).catchCandidate, null);
  const high = { ...rider, position: [1123, 7 + ROAD_Y, 1180] };
  assert.equal(evaluateDistrictChase(context, snap, null, spawn.position, [high]).catchCandidate, null);
  obstruction = true;
  const hidden = evaluateDistrictChase(context, snap, null, spawn.position, [rider]);
  assert.deepEqual(hidden.visibleRiders, []);
  assert.equal(hidden.catchCandidate, null);
  const translated = await runTimeline({
    scene: districtSceneReference(scene), shift, maps: [mapDefinition(mapId, scene.mapRevision), mapDefinition(mapId)],
  });
  assert.deepEqual(translated.done, baseline.done, 'Translated scenario uses the same triggers, exits, roles and scoring');
  assert.equal(translated.ended.districtResult.scene.mapRevision, 'translated-1');
  console.log('District chase role rotation, trigger/escape/catch, timeout, scores and rematch match the published v2.6.6 room timeline.');
  console.log('Translated revised scene and cover, canonical match events, and early exits in both rounds and between rounds passed.');
}
