import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Readable, Writable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { resolve } from 'node:path';
import { skinSpecHash, validateSkinSpec } from '../src/ride/rider-skin.js';
import { encodeRouteCode, parseRouteCode } from '../src/race/route-code.js';
import { lanRiderSkin } from '../scripts/fixtures/lan-rider-skin.mjs';
import { skinReferences } from '../scripts/fixtures/rider-skin-reference.mjs';
import { createRideServer } from './server.mjs';
import { prepareHostedMap } from './map-packages.mjs';
import { createMapPackageScene } from '../src/world/map-package-scene.js';
import { courseLayoutFingerprint } from '../src/race/route-layout.js';
import { createOnlineSessionEngine, onlineRouteKey, receiveOnlinePose, roomSnapshotProblem } from '../src/online/room-session.js';
import routeRules from './route-rules.cjs';
import roomRules from './room-rules.cjs';
import sharedRules from './shared-rules.cjs';
import tuning190 from './tuning-190.cjs';

const { protocol } = tuning190;

const legalChanges = {
  lobby:['race','tuning'], tuning:['race','done'], race:['between','done'], between:['tuning','race','done'], done:['lobby'],
};
for (const from of Object.keys(legalChanges)) for (const to of Object.keys(legalChanges)) {
  const room = {phase:from};
  if (legalChanges[from].includes(to)) {
    roomRules.changeRoomPhase(room, to);
    assert.equal(room.phase, to);
  } else {
    assert.throws(() => roomRules.changeRoomPhase(room, to), /Invalid room transition/);
    assert.equal(room.phase, from);
  }
}
for (const phase of ['race','done']) {
  const room = {phase};
  assert.equal(roomRules.beginRoomRound(room, 0).kind, 'phase');
  assert.equal(roomRules.beginTuning(room, 0), false);
  assert.deepEqual(room, {phase});
}

class Response extends Writable {
  chunks = [];
  writeHead(status,headers) { this.status=status; this.headers=headers; return this; }
  flushHeaders() {}
  _write(chunk,_encoding,callback) { this.chunks.push(chunk.toString()); callback(); }
  state() {
    const event = this.chunks.findLast(chunk=>chunk.startsWith('event: room\n'));
    if (!event) return null;
    const snapshot = JSON.parse(event.split('\n')[1].slice(6));
    assert.ok(sharedRules.validRoomSnapshot(snapshot,protocol), 'Invalid room event in phase ' + snapshot.phase);
    return snapshot;
  }
}

const server = createRideServer({page:Buffer.from('test html'),iceServers:[],
  turn:{urls:['turn:example.test:3478'],secret:'test-only'}});
let time = Date.now();
const realNow = Date.now;
Date.now = ()=>time;

function emit(method,url,body,token) {
  const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
  Object.assign(req,{method,url,complete:true,headers:{'content-type':'application/json',authorization:'Bearer '+token}});
  const res = new Response();
  server.emit('request',req,res);
  return res;
}

async function request(method,url,body,token,status=200) {
  const response = emit(method,url,body,token);
  await new Promise(resolve=>response.once('finish',resolve));
  const data = JSON.parse(response.chunks.join(''));
  assert.equal(response.status,status,JSON.stringify(data));
  if (data.room) assert.ok(sharedRules.validRoomSnapshot(data.room,protocol), 'Invalid room envelope on join');
  return data;
}

const route = {campus:'gdut',id:'seed-G1-326',seed:'G1-326',layout:'0123abcd'};
async function enter(name,format,code,details={}) {
  const payload = code ? {code} : {format,route};
  const result = await request('POST','/online/rooms',{name,protocol,...payload,...details});
  const url = '/online/rooms/'+result.room.code;
  const eventURL = url+'/events?id='+result.id+'&token='+result.token;
  const stream = emit('GET',eventURL);
  assert.equal(stream.status,200);
  return {...result,stream,eventURL,url,command:{url:url+'/command?id='+result.id,token:result.token}};
}

function command(player,action,details={},status=200) {
  return request('POST',player.command.url,{action,...details},player.token,status);
}

async function race(players,times,{checkEarly=false}={}) {
  const host = players[0];
  await Promise.all(players.map(player=>command(player,'ready',{ready:true})));
  await command(host,'start');
  const state = host.stream.state();
  const {round} = state;
  const commandFields = sharedRules.roundCommandFields(round);
  assert.ok(sharedRules.isCurrentRound(state,{roundIdentity:true},commandFields));
  assert.ok(!sharedRules.isCurrentRound(state,{roundIdentity:true},{round:round.number}));
  assert.ok(!sharedRules.isCurrentRound(state,{roundIdentity:false},{...commandFields,roundId:'stale'}));
  for (const change of [
    {protocol:protocol-1}, {phase:'invalid'}, {format:'constructor'}, {players:[state.players[0],state.players[0]]},
    {rideModeRule:undefined}, {rideModeRule:'none'}, {rideModeRule:'constructor'},
    {round:null}, {round:{...round,id:'previous:1'}}, {round:{...round,goAt:NaN}}, {tuning:{endsAt:1}},
  ]) assert.equal(sharedRules.validRoomSnapshot({...state,...change},protocol),false);
  if (checkEarly) await command(host,'finish',{round:round.number,ms:times[0]},409);
  time = round.goAt+Math.max(...times)+150;
  await Promise.all(players.map((player,index)=>times[index]===null ? command(player,'retire',{round:round.number}) :
    command(player,'finish',{round:round.number,ms:times[index]})));
  return host.stream.state();
}

async function beginChaseTuning(host, players, seconds, hunter = host) {
  await command(host,'config',{tuningSeconds:seconds});
  await Promise.all(players.map(player=>command(player,'ready',{ready:true})));
  await command(host,'start');
  const state = host.stream.state();
  assert.equal(state.phase,'tuning');
  assert.equal(state.nextHunterId,hunter.id);
  return state.tuning.endsAt;
}

async function disconnect(player) {
  player.stream.destroy();
  await new Promise(resolve=>player.stream.once('close',resolve));
}

function assertUnstartedChase(state) {
  assert.equal(state.round,null,'A disconnected contestant must not start an official round');
  assert.deepEqual(state.history,[]);
  assert.deepEqual(state.winners,[]);
  assert.ok(state.standing.every(row=>row.finishes===0 && row.points===0 && row.wins===0 && row.time===0));
}

try {
  await request('POST','/online/rooms',{name:'Old',protocol:3,format:'bo1',route},undefined,400);
  await request('POST','/online/rooms',{name:'Old',protocol:5,format:'bo1',route},undefined,400);
  const legacyBuild = await request('POST','/online/rooms',{name:'Old',protocol:6,format:'bo1',route},undefined,400);
  assert.match(JSON.stringify(legacyBuild), new RegExp('协议 v' + protocol));
  await request('POST','/online/rooms',{name:'Old',protocol:7,format:'bo1',route},undefined,400);
  await request('POST','/online/rooms',{name:'Old',protocol:8,format:'bo1',route},undefined,400);
  await request('POST','/online/rooms',{name:'BadMode',protocol,format:'bo1',route,rideModeRule:'constructor'},undefined,400);
  for (const campus of ['szu','ucl']) {
    await request('POST','/online/rooms',{name:'Retired',protocol,format:'bo1',
      route:{campus, id:'ring',seed:null,layout:'0123abcd'}},undefined,400);
  }
  await request('POST','/online/rooms',{name:'A',protocol,format:'bo1',route:{...route,seed:'S2-326'}},undefined,400);
  const a = await enter('甲','bo1');
  assert.equal(a.room.rideModeRule,'free');
  const b = await enter('乙',null,a.room.code);
  const c = await enter('丙',null,a.room.code);
  const d = await enter('丁',null,a.room.code);
  const { schemaVersion, rig, proportionDefaults, vehicles, maxTriangleBudget, maxModelParts, maxPaletteEntries } = sharedRules.SKIN_CONSTANTS;
  const body = { id: 'body', primitive: 'ellipsoid', material: 'green', center: [-0.10, 1.06, 0], size: [0.24, 0.34, 0.24] };
  const tiltedHead = { id: 'head', primitive: 'ellipsoid', material: 'green', center: [0.02, 1.62, 0], size: [0.20, 0.20, 0.20], yaw: 0, roll: 0.05 };
  const tiltedSkin = {
    schemaVersion, id: 'round-head-qa', label: 'Round head QA', class: 'model', rig,
    palette: { green: '#66bb88' }, proportions: proportionDefaults,
    headMode: 'integrated', limbMode: 'hidden', animationProfile: 'seated-soft', accessories: [],
    allowedVehicles: vehicles, bounds: { width: 1.04, height: 1.80, depth: 0.96 },
    triangleBudget: maxTriangleBudget, model: { version: 1, parts: [body, tiltedHead] }, unlock: null,
  };
  assert.equal(validateSkinSpec(tiltedSkin).valid, true);
  await command(b, 'profile', { skinId: tiltedSkin.id, skinSpec: tiltedSkin });
  const publishedSkin = a.stream.state().players.find(player => player.id === b.id);
  assert.equal(publishedSkin.skinId, tiltedSkin.id);
  assert.deepEqual(publishedSkin.skinSpec?.model.parts.find(part => part.id === 'head'), tiltedHead);

  const richPalette = Object.fromEntries(
    Array.from({ length: Math.min(14, maxPaletteEntries) }, (_, i) => [`c${i}`, `#${((0x204060 + i * 0x07090b) & 0xffffff).toString(16).padStart(6, '0')}`]),
  );
  const richParts = [
    { ...body, material: 'c0' },
    { ...tiltedHead, material: 'c1' },
    ...Array.from({ length: 54 }, (_, i) => ({
      id: `detail_${i}`, primitive: i % 5 === 0 ? 'bevel-box' : 'box', material: `c${i % 14}`,
      anchor: i % 2 === 0 ? 'head' : 'body', center: [0.16, 1.58, ((i % 5) - 2) * 0.02], size: [0.015, 0.015, 0.015],
    })),
  ];
  const richSkin = {
    ...tiltedSkin, id: 'rich-face-outfit-qa', palette: richPalette,
    triangleBudget: Math.min(2800, maxTriangleBudget),
    model: { version: 1, parts: richParts },
  };
  assert.equal(validateSkinSpec(richSkin).valid, true);
  await command(b, 'profile', { skinId: richSkin.id, skinSpec: richSkin });
  const publishedRich = a.stream.state().players.find(player => player.id === b.id);
  assert.equal(publishedRich.skinId, richSkin.id);
  assert.equal(publishedRich.skinSpec?.model.parts.length, richParts.length);

  const tooManyPartsSkin = {
    ...richSkin,
    id: 'too-many-parts-qa',
    model: {
      version: 1,
      parts: [
        { ...body, material: 'c0' },
        { ...tiltedHead, material: 'c1' },
        ...Array.from({ length: maxModelParts - 1 }, (_, i) => ({
          id: `extra_${i}`, primitive: 'box', material: 'c0', center: [0.16, 1.58, 0], size: [0.015, 0.015, 0.015],
        })),
      ],
    },
  };
  await command(b, 'profile', { skinId: tooManyPartsSkin.id, skinSpec: tooManyPartsSkin });
  assert.equal(a.stream.state().players.find(player => player.id === b.id).skinSpec, null);

  const tooManyColorsSkin = {
    ...richSkin,
    id: 'too-many-colors-qa',
    palette: Object.fromEntries(Array.from({ length: maxPaletteEntries + 1 }, (_, i) => [`k${i}`, '#112233'])),
  };
  await command(b, 'profile', { skinId: tooManyColorsSkin.id, skinSpec: tooManyColorsSkin });
  assert.equal(a.stream.state().players.find(player => player.id === b.id).skinSpec, null);
  const retiredSkin = { ...tiltedSkin, id: 'forzero-club-rider' };
  await command(b, 'profile', { skinId: retiredSkin.id, skinSpec: retiredSkin });
  const migrated = a.stream.state().players.find(player => player.id === b.id);
  assert.equal(migrated.skinId, 'default');
  assert.equal(migrated.skinSpec, null);
  const bevelHead = { ...tiltedHead, primitive: 'bevel-box', size: [0.40, 0.38, 0.38] };
  const bevelSkin = { ...tiltedSkin, id: 'bevel-head-qa', model: { version: 1, parts: [body, bevelHead] } };
  assert.equal(validateSkinSpec(bevelSkin).valid, true);
  await command(b, 'profile', { skinId: bevelSkin.id, skinSpec: bevelSkin });
  const publishedBevel = a.stream.state().players.find(player => player.id === b.id);
  assert.equal(publishedBevel.skinId, bevelSkin.id);
  assert.deepEqual(publishedBevel.skinSpec?.model.parts.find(part => part.id === 'head'), bevelHead);
  const overBudgetSkin = { ...tiltedSkin, triangleBudget: maxTriangleBudget + 1 };
  assert.equal(validateSkinSpec(overBudgetSkin).valid, false);
  await command(b, 'profile', { skinId: overBudgetSkin.id, skinSpec: overBudgetSkin });
  assert.equal(a.stream.state().players.find(player => player.id === b.id).skinId, 'default');
  assert.equal(a.stream.state().players.find(player => player.id === b.id).skinSpec, null);

  const oversizedSkin = {
    ...tiltedSkin,
    model: { version: 1, parts: [body, { ...tiltedHead, primitive: 'box', size: [0.44, 0.42, 0.40], roll: Math.PI / 4 }] },
  };
  await command(b, 'profile', { skinId: oversizedSkin.id, skinSpec: oversizedSkin });
  const rejectedSkin = a.stream.state().players.find(player => player.id === b.id);
  assert.equal(rejectedSkin.skinId, 'default');
  assert.equal(rejectedSkin.skinSpec, null);

  for (const {spec} of Object.values(skinReferences)) {
    await command(b,'profile',{skinId:spec.id,skinSpec:spec});
    const delivered = a.stream.state().players.find(player=>player.id===b.id);
    assert.equal(delivered.skinSpecHash, skinSpecHash(spec));
    assert.deepEqual(delivered.skinSpec, validateSkinSpec(spec).spec);
  }
  const malformed = structuredClone(skinReferences.low.spec);
  malformed.model.parts[0].primitive = ['ellipsoid'];
  await command(b,'profile',{skinId:malformed.id,skinSpec:malformed});
  assert.equal(a.stream.state().players.find(player=>player.id===b.id).skinId,'default');

  const second=validateSkinSpec({schemaVersion:2,id:'v2-lan',base:{kind:'animal',species:'red-panda',outfit:'raincoat'}}).spec;
  assert.ok(second);
  await command(b,'profile',{skinId:second.id,skinSpec:second,skinSpecHash:'ignored'});
  const received=a.stream.state().players.find(p=>p.id===b.id);
  assert.equal(received.skinVersion,2);
  assert.deepEqual(received.skinSpec,second);
  assert.equal(received.skinSpecHash,skinSpecHash(second));
  const invalidV2=structuredClone(second);
  invalidV2.model.parts[0].sections[1][0]=10;
  await command(b,'profile',{skinId:second.id,skinSpec:invalidV2});
  assert.equal(a.stream.state().players.find(p=>p.id===b.id).skinId,'default');
  const { maxSpecBytes } = sharedRules.SKIN_CONSTANTS;
  // Optional authoring metadata contributes to the upload size and is stripped from the room model.
  const fullSkin = { ...lanRiderSkin('lan-large-qa', 'Large QA rider'), authorNotes: '测'.repeat(6000) };
  const profileSize = skinSpec => Buffer.byteLength(JSON.stringify({ action: 'profile', skinId: skinSpec.id, skinSpec }));
  assert.ok(profileSize(fullSkin)>33_000 && profileSize(fullSkin)<maxSpecBytes);
  assert.equal(fullSkin.model.parts.length,72);
  assert.equal(validateSkinSpec(fullSkin).valid,true);
  const guestIn = room => room.players.find(player=>player.id===b.id);
  await command(b,'profile',{skinId:fullSkin.id,skinSpec:fullSkin,skinSpecHash:'untrusted'});
  const firstDelivery = guestIn(a.stream.state());
  assert.equal(firstDelivery.skinId,fullSkin.id);
  assert.equal(firstDelivery.skinSpecHash,skinSpecHash(fullSkin));
  assert.deepEqual(firstDelivery.skinSpec,validateSkinSpec(fullSkin).spec);
  await command(b,'ready',{ready:true});
  const readyProfile = guestIn(a.stream.state());
  assert.equal(readyProfile.ready,true);
  assert.equal(readyProfile.skinSpecHash,firstDelivery.skinSpecHash);
  assert.equal(Object.hasOwn(readyProfile,'skinSpec'),false);

  const replacement = lanRiderSkin('lan-replacement-qa', 'Second QA rider');
  await command(b,'profile',{skinId:replacement.id,skinSpec:replacement});
  const secondDelivery = guestIn(a.stream.state());
  assert.equal(secondDelivery.skinId,replacement.id);
  assert.notEqual(secondDelivery.skinSpecHash,firstDelivery.skinSpecHash);
  assert.equal(secondDelivery.skinSpecHash,skinSpecHash(replacement));
  assert.deepEqual(secondDelivery.skinSpec,validateSkinSpec(replacement).spec);
  const snapshotHost = await enter('Skin snapshot','bo1',null,{skinId:replacement.id,skinSpec:replacement});
  assert.deepEqual(snapshotHost.room.players[0].skinSpec,secondDelivery.skinSpec);
  await command(snapshotHost,'leave');
  await command(c,'profile',{skinId:replacement.id,skinSpec:replacement});
  assert.ok(a.stream.state().players.filter(player=>player.skinSpecHash===secondDelivery.skinSpecHash)
    .every(player=>!Object.hasOwn(player,'skinSpec')));
  const watchAgain = emit('GET',d.eventURL);
  assert.equal(watchAgain.status,200);
  d.stream = watchAgain;
  assert.equal(d.stream.state().players.filter(player=>player.skinSpec?.id===replacement.id).length,1);
  await command(c,'profile');
  await command(b,'profile',{skinId:fullSkin.id,skinSpec:fullSkin});
  assert.deepEqual(guestIn(a.stream.state()).skinSpec,firstDelivery.skinSpec);

  const overSpecLimit = {...fullSkin,authorNotes:'测'.repeat(11_000)};
  const overCommandLimit = {...fullSkin,authorNotes:'测'.repeat(20_000)};
  assert.ok(Buffer.byteLength(JSON.stringify(overSpecLimit))>maxSpecBytes && JSON.stringify(overSpecLimit).length<maxSpecBytes);
  assert.ok(profileSize(overCommandLimit)>maxSpecBytes+16_384);
  await command(b,'profile',{skinId:overCommandLimit.id,skinSpec:overCommandLimit},413);
  assert.equal(guestIn(a.stream.state()).skinSpecHash,firstDelivery.skinSpecHash);
  await command(b,'profile',{skinId:overSpecLimit.id,skinSpec:overSpecLimit});
  assert.equal(guestIn(a.stream.state()).skinId,'default');
  assert.equal(guestIn(a.stream.state()).skinSpec,null);
  assert.equal(guestIn(a.stream.state()).skinSpecHash,null);
  await command(b,'ready',{ready:false});
  const triangles = fullSkin.model.parts.reduce((sum,part)=>sum+sharedRules.SKIN_CONSTANTS.modelTriangleCosts[part.primitive],0);
  assert.equal(triangles, maxTriangleBudget);
  assert.equal(Object.keys(fullSkin.palette).length,16);
  console.log(`LAN skin: ${profileSize(fullSkin)}-byte guest profile, 72 parts, 16 colors, ${triangles} triangles; skin dedup, reconnect, pruning and oversize fallback passed.`);

  assert.match(a.iceServers[0].username,new RegExp(':'+a.id+'$'));
  assert.ok(a.iceServers[0].credential);
  await request('POST','/online/rooms',{name:'E',protocol,code:a.room.code},undefined,409);
  await request('POST',a.command.url,{action:'start'},'invalid',403);
  await command(b,'start',{},409);
  await command(a,'start',{},409);
  await command(a,'signal',{to:b.id,data:{type:'offer',sdp:'test offer'}});
  assert.ok(b.stream.chunks.some(chunk=>chunk.startsWith('event: signal\n')&&chunk.includes(a.id)));
  const first = await race([a,b,c,d],[35_000,35_000,40_000,null],{checkEarly:true});
  assert.deepEqual(first.standing.map(row=>[row.wins,row.points,row.finishes]),[[1,4,1],[1,4,1],[0,2,1],[0,0,0]]);
  assert.deepEqual(first.winners,[a.id,b.id]);
  assert.equal(first.phase,'done');

  const x = await enter('甲','bo3');
  const y = await enter('乙',null,x.room.code);
  const firstHeat = await race([x,y],[10_000,11_000]);
  assert.equal(firstHeat.phase,'between');
  await request('POST','/online/rooms',{name:'新',protocol,code:x.room.code},undefined,409);
  assert.equal((await race([x,y],[12_000,13_000])).phase,'done');
  assert.deepEqual(x.stream.state().winners,[x.id]);
  assert.equal(x.stream.state().history.length,2);

  const u = await enter('甲','bo3');
  const v = await enter('乙',null,u.room.code);
  await race([u,v],[10_000,11_000]);
  assert.equal((await race([u,v],[12_000,11_000])).phase,'between');
  assert.deepEqual((await race([u,v],[13_000,11_000])).winners,[v.id]);

  const i = await enter('冠军','league');
  const j = await enter('亚军',null,i.room.code);
  const k = await enter('第三',null,i.room.code);
  for (let round=0;round<5;round++) {
    const league = await race([i,j,k],round===2?[11_000,10_000,null]:[10_000,11_000,12_000]);
    assert.equal(league.history.length,round+1);
    assert.equal(league.phase,round===4?'done':'between');
  }
  assert.deepEqual(i.stream.state().standing.map(row=>row.points),[14,11,4]);
  assert.deepEqual(i.stream.state().winners,[i.id]);

  const oldHost = await enter('原房主','bo1');
  const newHost = await enter('新房主',null,oldHost.room.code);
  oldHost.stream.destroy();
  await new Promise(resolve=>oldHost.stream.once('close',resolve));
  assert.equal(newHost.stream.state().players.find(player=>player.id===oldHost.id).online,false);
  const reconnected = emit('GET',oldHost.eventURL);
  assert.equal(reconnected.state().players.find(player=>player.id===oldHost.id).online,true);
  await command(oldHost,'leave');
  assert.equal(newHost.stream.state().host,newHost.id);
  const expired = emit('GET',oldHost.eventURL);
  assert.equal(expired.status,204);

  const lateHunter = await enter('Late hunter','chase');
  const loneRunner = await enter('Lone runner',null,lateHunter.room.code);
  const lateDeadline = await beginChaseTuning(lateHunter,[lateHunter,loneRunner],1);
  await disconnect(lateHunter);
  assert.equal(loneRunner.stream.state().players.find(player=>player.id===lateHunter.id).online,false);
  time = lateDeadline + 1;
  await sleep(650);
  assertUnstartedChase(loneRunner.stream.state());
  assert.equal(loneRunner.stream.state().phase,'tuning','The tuning phase gives disconnected riders time to return');
  time += 20_000;
  await sleep(650);
  assert.equal(loneRunner.stream.state().phase,'done');
  assertUnstartedChase(loneRunner.stream.state());

  const waitingHunter = await enter('Wait hunter','chase');
  const returningRunner = await enter('Return racer',null,waitingHunter.room.code);
  await beginChaseTuning(waitingHunter,[waitingHunter,returningRunner],45);
  await disconnect(returningRunner);
  await command(waitingHunter,'ready',{ready:true});
  assertUnstartedChase(waitingHunter.stream.state());
  await command(waitingHunter,'skipTuning',{},409);
  assertUnstartedChase(waitingHunter.stream.state());
  await command(waitingHunter,'config',{tuningSeconds:0});
  assertUnstartedChase(waitingHunter.stream.state());
  returningRunner.stream = emit('GET',returningRunner.eventURL);
  assert.equal(returningRunner.stream.status,200);
  await sleep(650);
  const validChase = waitingHunter.stream.state();
  assert.equal(validChase.phase,'race');
  assert.equal(validChase.round.chase.hunterId,waitingHunter.id);
  assert.deepEqual(Object.keys(validChase.round.builds).sort(),[waitingHunter.id,returningRunner.id].sort());
  assert.deepEqual(validChase.round.results,[]);
  time = validChase.round.goAt + 1000;
  await disconnect(waitingHunter);
  time += 20_000;
  await sleep(650);
  const retiredInRace = returningRunner.stream.state();
  assert.equal(retiredInRace.phase,'done');
  assert.equal(retiredInRace.history.length,1,'A valid round still settles after an in-race withdrawal');
  assert.equal(retiredInRace.history[0].results.find(row=>row.id===returningRunner.id).ms,validChase.round.chase.durationMs);
  assert.equal(retiredInRace.standing.find(row=>row.id===returningRunner.id).points,3);
  assert.deepEqual(retiredInRace.winners,[returningRunner.id]);

  const earlyHunter = await enter('Early hunter','chase');
  const earlyRunner = await enter('Early runner',null,earlyHunter.room.code);
  await beginChaseTuning(earlyHunter,[earlyHunter,earlyRunner],45);
  await command(earlyHunter,'leave');
  assert.equal(earlyRunner.stream.state().phase,'done');
  assertUnstartedChase(earlyRunner.stream.state());

  const rotatingHunter = await enter('Rotate hunt','chase');
  const stableRunner = await enter('Stable run',null,rotatingHunter.room.code);
  const leavingRunner = await enter('Depart run',null,rotatingHunter.room.code);
  const rotateDeadline = await beginChaseTuning(rotatingHunter,[rotatingHunter,stableRunner,leavingRunner],1);
  await disconnect(leavingRunner);
  time = rotateDeadline + 1;
  await sleep(650);
  assertUnstartedChase(rotatingHunter.stream.state());
  time += 20_000;
  await sleep(650);
  const twoRiderChase = rotatingHunter.stream.state();
  assert.equal(twoRiderChase.phase,'race','Tuning resumes once the disconnected player has left and two riders remain');
  assert.equal(twoRiderChase.round.chase.hunterId,rotatingHunter.id);
  assert.deepEqual(Object.keys(twoRiderChase.round.builds).sort(),[rotatingHunter.id,stableRunner.id].sort());
  assert.deepEqual(twoRiderChase.round.results,[]);

  const caughtAt = twoRiderChase.round.chase.headStartMs + 1000;
  time = twoRiderChase.round.goAt + 500;
  await command(rotatingHunter,'chase-cloak',{round:twoRiderChase.round.number},403);
  await command(stableRunner,'chase-cloak',{round:twoRiderChase.round.number});
  const cloakedState = rotatingHunter.stream.state();
  assert.ok(cloakedState.round.chase.cloaks[stableRunner.id]?.until > time);
  await command(stableRunner,'chase-cloak',{round:twoRiderChase.round.number},409);
  time = twoRiderChase.round.goAt + caughtAt;
  await command(rotatingHunter,'tag',{round:twoRiderChase.round.number,targetId:stableRunner.id,ms:caughtAt - 1000});
  const firstChase = rotatingHunter.stream.state();
  assert.equal(firstChase.history[0].chase.caught[stableRunner.id], caughtAt);
  assert.equal(firstChase.phase,'between');
  assert.ok(firstChase.standing.find(row=>row.id===rotatingHunter.id).points>0);
  const nextChaseDeadline = await beginChaseTuning(rotatingHunter,[rotatingHunter,stableRunner],1,stableRunner);
  await disconnect(stableRunner);
  time = nextChaseDeadline + 1;
  await sleep(650);
  assert.equal(rotatingHunter.stream.state().round,null);
  assert.deepEqual(rotatingHunter.stream.state().history,firstChase.history);
  time += 20_000;
  await sleep(650);
  const cancelledNextChase = rotatingHunter.stream.state();
  assert.equal(cancelledNextChase.phase,'done');
  assert.equal(cancelledNextChase.round,null);
  assert.deepEqual(cancelledNextChase.history,firstChase.history);
  assert.deepEqual(cancelledNextChase.standing,firstChase.standing);
  assert.deepEqual(cancelledNextChase.winners,[rotatingHunter.id]);

  const budgetChaseHunter = await enter('Budget hunt','chase');
  const budgetChaseRunner = await enter('Budget run',null,budgetChaseHunter.room.code);
  await command(budgetChaseHunter,'config',{budget:'400'});
  const budgetChaseDeadline = await beginChaseTuning(budgetChaseHunter,[budgetChaseHunter,budgetChaseRunner],1);
  await command(budgetChaseRunner,'profile',{bike:{tyres:'race',gears:'long',frame:'aero'}});
  await command(budgetChaseHunter,'profile',{bike:{gears:'short'}});
  await command(budgetChaseHunter,'ready',{ready:true});
  assert.ok(budgetChaseHunter.stream.state().budgetProblems.some(row=>row.id===budgetChaseRunner.id));
  await disconnect(budgetChaseRunner);
  time = budgetChaseDeadline + 1;
  await sleep(650);
  assertUnstartedChase(budgetChaseHunter.stream.state());
  await command(budgetChaseRunner,'profile',{bike:{gears:'short'}},409);
  await command(budgetChaseRunner,'ready',{ready:true},409);
  budgetChaseRunner.stream = emit('GET',budgetChaseRunner.eventURL);
  assert.equal(budgetChaseRunner.stream.status,200);
  await sleep(650);
  const resumedChase = budgetChaseHunter.stream.state();
  assert.equal(resumedChase.phase,'race','Reconnect starts the round with the expired tuning selections');
  assert.equal(resumedChase.round.chase.hunterId,budgetChaseHunter.id);
  assert.equal(resumedChase.round.builds[budgetChaseHunter.id].parts.gears,'short');
  assert.equal(resumedChase.round.builds[budgetChaseRunner.id].usedStock,true);
  assert.deepEqual(resumedChase.round.builds[budgetChaseRunner.id].parts,tuning190.sanitize('bike',null));
  assert.deepEqual(resumedChase.round.results,[]);
  console.log('Chase round commit rechecks all online riders on timeout, ready, skip and tuning changes.');

  const endA = await enter('A','bo1');
  const endB = await enter('B',null,endA.room.code);
  await Promise.all([endA,endB].map(player=>command(player,'ready',{ready:true})));
  await command(endA,'start');
  const {round} = endA.stream.state();
  time = round.goAt+40_000;
  await command(endA,'finish',{round:round.number,ms:25_000});
  await command(endA,'finish',{round:round.number,ms:10_000});
  time = round.deadline + 1;
  await command(endB,'finish',{round:round.number,ms:27_000},409);
  await sleep(1650);
  assert.equal(endA.stream.state().phase,'done');
  assert.deepEqual(endA.stream.state().history[0].results,[{id:endA.id,ms:25_000},{id:endB.id,ms:null}]);

  const preflight = emit('OPTIONS','/online/rooms');
  await new Promise(resolve=>preflight.once('finish',resolve));
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers['Access-Control-Allow-Origin'],'*');
  assert.equal(preflight.headers['Access-Control-Allow-Private-Network'],'true');
  const hostInfo = await request('GET','/online/host-info');
  assert.ok(Number.isInteger(hostInfo.port) && Array.isArray(hostInfo.addresses));

  const assetServer = createRideServer({assets:{
    '/index.html':{contentType:'text/html; charset=utf-8',body:Buffer.from('<!doctype html><script src="game.js"></script>')},
    '/style.css':{contentType:'text/css; charset=utf-8',body:Buffer.from('body{margin:0}')},
    '/game.js':{contentType:'application/javascript; charset=utf-8',body:Buffer.from('window.ok=1;')},
  }});
  try {
    for (const [route,type,snippet] of [['/','text/html','game.js'],['/style.css','text/css','margin:0'],['/game.js','application/javascript','window.ok=1']]) {
      const req = Readable.from([]);
      Object.assign(req,{method:'GET',url:route,complete:true,headers:{}});
      const res = new Response();
      assetServer.emit('request',req,res);
      await new Promise(resolve=>res.once('finish',resolve));
      assert.equal(res.status,200);
      assert.ok(res.headers['Content-Type'].startsWith(type));
      assert.ok(res.chunks.join('').includes(snippet));
    }
  } finally {
    assetServer.emit('close');
  }

  await request('POST','/online/rooms',{name:'BadShunde',protocol,format:'bo1',route:{campus:'shunde',id:'seed-S2-123',seed:'S2-123',layout:'0123abcd'}},undefined,400);
  const shundeRoute = {campus:'shunde',id:'shunde-endurance',seed:null,layout:'deadbeef'};
  const tHostRes = await request('POST','/online/rooms',{name:'TuneH',protocol,vehicleRule:'any',rideModeRule:'advanced',weather:'cycle',traffic:'standard',format:'bo1',route:shundeRoute,tuningSeconds:2,collision:true,windSpeed:6.5,windDir:3});
  assert.equal(tHostRes.room.rideModeRule,'advanced');
  assert.equal(tHostRes.room.weather,'cycle');
  assert.equal(tHostRes.room.tuningSeconds,2);
  assert.equal(tHostRes.room.collision,true);
  assert.equal(tHostRes.room.windSpeed,6.5);
  assert.equal(tHostRes.room.windDir,3);
  assert.equal(tHostRes.room.route.campus,'shunde');
  const tUrl = '/online/rooms/'+tHostRes.room.code;
  const tHost = {...tHostRes,stream:emit('GET',tUrl+'/events?id='+tHostRes.id+'&token='+tHostRes.token),command:{url:tUrl+'/command?id='+tHostRes.id,token:tHostRes.token}};
  await command(tHost,'config',{rideModeRule:null,weather:'night'},400);
  assert.equal(tHost.stream.state().weather,'cycle');
  await command(tHost,'config',{windSpeed:8,windDir:5,rideModeRule:'pro'});
  assert.equal(tHost.stream.state().windSpeed,8);
  assert.equal(tHost.stream.state().windDir,5);
  assert.equal(tHostRes.room.traffic,'standard');
  await request('POST','/online/rooms',{name:'Old',protocol:2,code:tHostRes.room.code},undefined,400);
  for(const sky of [{minute:1440,period:'6'},{minute:-1,period:'6'},{minute:42.5,period:'fixed'},{minute:0,period:'fast'}])
    await request('POST','/online/rooms',{name:'BadSky',protocol,format:'bo1',route,sky},undefined,400);
  const tGuestRes = await request('POST','/online/rooms',{name:'TuneG',protocol,code:tHostRes.room.code});
  assert.equal(tGuestRes.room.rideModeRule,'pro');
  const tGuest = {...tGuestRes,stream:emit('GET',tUrl+'/events?id='+tGuestRes.id+'&token='+tGuestRes.token),command:{url:tUrl+'/command?id='+tGuestRes.id,token:tGuestRes.token}};
  await command(tGuest,'config',{rideModeRule:'free'},409);
  await Promise.all([tHost,tGuest].map(p=>command(p,'ready',{ready:true})));
  await command(tHost,'start');
  assert.equal(tHost.stream.state().phase,'tuning');
  assert.ok(tHost.stream.state().tuning.endsAt>time);
  await command(tGuest,'profile',{paint:'bay',vehicle:'ebike',bike:{tyres:'race',gears:'long',brakes:'power'},tuning:{motor:'standard'}});
  assert.equal(tHost.stream.state().players.find(p=>p.id===tGuest.id).tuning.motor,'standard');
  await command(tHost,'ready',{ready:true});
  assert.equal(tHost.stream.state().phase,'tuning');
  await command(tGuest,'ready',{ready:true});
  assert.equal(tHost.stream.state().phase,'race');
  await command(tHost,'config',{rideModeRule:'free'},409);
  assert.equal(tGuest.stream.state().rideModeRule,'pro');
  assert.equal(tHost.stream.state().round.number,1);
  assert.equal(tGuest.stream.state().traffic,'standard');
  assert.ok(Number.isInteger(tHost.stream.state().round.trafficSeed));
  assert.equal(tHost.stream.state().round.trafficMinute,tGuest.stream.state().round.trafficMinute);
  assert.ok(tHost.stream.state().round.trafficMinute>=0 && tHost.stream.state().round.trafficMinute<1440);
  assert.equal(tGuest.stream.state().round.trafficSeed,tHost.stream.state().round.trafficSeed);
  assert.equal(tHost.stream.state().players.length,2);

  const aHostRes = await request('POST','/online/rooms',{name:'AutoH',protocol,format:'bo1',route:shundeRoute,tuningSeconds:1,collision:false});
  const aUrl = '/online/rooms/'+aHostRes.room.code;
  const aHost = {...aHostRes,stream:emit('GET',aUrl+'/events?id='+aHostRes.id+'&token='+aHostRes.token),command:{url:aUrl+'/command?id='+aHostRes.id,token:aHostRes.token}};
  const aGuestRes = await request('POST','/online/rooms',{name:'AutoG',protocol,code:aHostRes.room.code});
  const aGuest = {...aGuestRes,stream:emit('GET',aUrl+'/events?id='+aGuestRes.id+'&token='+aGuestRes.token),command:{url:aUrl+'/command?id='+aGuestRes.id,token:aGuestRes.token}};
  await Promise.all([aHost,aGuest].map(p=>command(p,'ready',{ready:true})));
  await command(aHost,'start');
  assert.equal(aHost.stream.state().phase,'tuning');
  time = aHost.stream.state().tuning.endsAt + 20;
  await sleep(650);
  assert.equal(aHost.stream.state().phase,'race');

  const sHostRes = await request('POST','/online/rooms',{name:'SkipH',protocol,format:'bo1',route:shundeRoute,tuningSeconds:45});
  const sUrl = '/online/rooms/'+sHostRes.room.code;
  const sHost = {...sHostRes,stream:emit('GET',sUrl+'/events?id='+sHostRes.id+'&token='+sHostRes.token),command:{url:sUrl+'/command?id='+sHostRes.id,token:sHostRes.token}};
  const sGuestRes = await request('POST','/online/rooms',{name:'SkipG',protocol,code:sHostRes.room.code});
  const sGuest = {...sGuestRes,stream:emit('GET',sUrl+'/events?id='+sGuestRes.id+'&token='+sGuestRes.token),command:{url:sUrl+'/command?id='+sGuestRes.id,token:sGuestRes.token}};
  await Promise.all([sHost,sGuest].map(p=>command(p,'ready',{ready:true})));
  await command(sHost,'start');
  assert.equal(sHost.stream.state().phase,'tuning');
  await command(sHost,'skipTuning');
  assert.equal(sHost.stream.state().phase,'race');

  const budgetHost=await enter('BudgetH','bo1');
  const budgetGuest=await enter('BudgetG',null,budgetHost.room.code);
  const editingGuest=await enter('Still editing',null,budgetHost.room.code);
  assert.equal(budgetHost.room.protocol,protocol);
  await command(budgetHost,'config',{budget:'400',blind:true,windMode:'steady'});
  await command(budgetGuest,'profile',{bike:{tyres:'race',gears:'long',frame:'aero'}});
  await command(budgetHost,'profile',{bike:{tyres:'usedSlick'}});
  await Promise.all([budgetHost,budgetGuest,editingGuest].map(p=>command(p,'ready',{ready:true})));
  await command(budgetHost,'start');
  const tuning=budgetHost.stream.state().tuning;
  assert.ok([300,400].includes(tuning.budget));
  assert.equal(budgetGuest.stream.state().tuning.budget,tuning.budget);
  await command(budgetHost,'skipTuning',{},409);
  await command(budgetGuest,'ready',{ready:true},409);
  assert.equal(budgetHost.stream.state().tuning.endsAt,tuning.endsAt);
  assert.match(budgetGuest.stream.state().budgetProblems.find(entry=>entry.id===budgetGuest.id).reason,/超预算/);
  await command(editingGuest,'profile',{bike:{gears:'short'}});
  await command(editingGuest,'ready',{ready:true});
  await command(editingGuest,'profile',{bike:{gears:'long'}});
  assert.equal(editingGuest.stream.state().players.find(player=>player.id===editingGuest.id).ready,false);
  await command(budgetHost,'ready',{ready:true});
  time=tuning.endsAt;
  await command(budgetGuest,'profile',{bike:{tyres:'usedSlick',frame:'usedFrame'}},409);
  assert.equal(budgetHost.stream.state().phase,'race');
  const budgetRound=budgetHost.stream.state().round;
  assert.equal(budgetRound.budget,tuning.budget);
  assert.equal(budgetRound.blindSeed,tuning.seed);
  assert.equal(budgetRound.windMode,'steady');
  assert.equal(budgetRound.windSeed,budgetGuest.stream.state().round.windSeed);
  assert.equal(budgetRound.builds[budgetHost.id].parts.tyres,'usedSlick');
  for (const guest of [budgetGuest,editingGuest]) {
    assert.equal(budgetRound.builds[guest.id].usedStock,true);
    assert.deepEqual(budgetRound.builds[guest.id].parts,tuning190.sanitize('bike',null));
  }
  assert.equal(budgetHost.stream.state().players.find(player=>player.id===budgetGuest.id).bike.tyres,'race','Default parts apply to the round build only');

  const allHost = await enter('AllH', 'triathlon');
  const allGuest = await enter('AllG', null, allHost.room.code);
  const entrants = [allHost, allGuest];
  const rotation = ['bike', 'ebike', 'chair', 'trail'];
  assert.equal(allHost.room.roundsTotal, 4);
  assert.deepEqual(allHost.room.vehicleRotation, rotation);
  await command(allHost, 'config', { budget: '400', tuningSeconds: 20, vehicleRule: 'any' });
  for (const [index, vehicle] of rotation.entries()) {
    assert.equal(allHost.stream.state().vehicleRule, vehicle);
    await Promise.all(entrants.map(player => command(player, 'ready', { ready: true })));
    await command(allHost, 'start');
    assert.equal(allGuest.stream.state().phase, 'tuning');
    assert.equal(allGuest.stream.state().vehicleRule, vehicle);
    if (vehicle === 'ebike') {
      await command(allGuest, 'profile', { tuning: { tyres: 'grip', motor: 'standard', brakes: 'disc' } });
      await command(allGuest, 'ready', { ready: true }, 409);
      assert.match(allHost.stream.state().budgetProblems[0].reason, /超预算/);
      await command(allGuest, 'profile', { tuning: { motor: 'standard' } });
    }
    await Promise.all(entrants.map(player => command(player, 'ready', { ready: true })));
    const { round } = allHost.stream.state();
    assert.equal(round.number, index + 1);
    assert.equal(round.budget, 400);
    assert.equal(allGuest.stream.state().round.trafficSeed, round.trafficSeed);
    for (const player of entrants) assert.equal(round.builds[player.id].vehicle, vehicle);
    if (vehicle === 'ebike') {
      assert.equal(round.builds[allHost.id].parts.motor, 'stock');
      assert.equal(round.builds[allGuest.id].parts.motor, 'standard');
    }
    time = round.goAt + 12_000;
    await command(allHost, 'finish', { round: round.number, ms: 10_000 });
    await command(allGuest, 'finish', { round: round.number, ms: 11_000 });
    assert.equal(allHost.stream.state().phase, index === 3 ? 'done' : 'between');
  }
  assert.deepEqual(allHost.stream.state().winners, [allHost.id]);
  assert.deepEqual(allHost.stream.state().standing.map(row => row.points), [8, 4]);
  console.log('Four all-round heats, vehicle locks, stock ebike, legal controller upgrade and budget rejection passed.');

  const fiveSlotHost = await enter('FiveSlotH','bo1');
  const fiveSlotGuest = await enter('FiveSlotG',null,fiveSlotHost.room.code);
  await request('POST','/online/rooms',{name:'Old',protocol:3,code:fiveSlotHost.room.code},undefined,400);
  await command(fiveSlotHost,'config',{vehicleRule:'ebike',budget:'700',tuningSeconds:0});
  const ebikeBuild = {tyres:'grip',motor:'standard',brakes:'combo',thermal:'regenTuning'};
  await command(fiveSlotGuest,'profile',{tuning:ebikeBuild});
  const tooExpensive = await command(fiveSlotGuest,'ready',{ready:true},409);
  assert.match(JSON.stringify(tooExpensive), /超预算 ¥10/);
  const legalEbikeBuild = {...ebikeBuild,geometry:'stock',thermal:'quickCooling'};
  await command(fiveSlotGuest,'profile',{tuning:legalEbikeBuild});
  await Promise.all([fiveSlotHost,fiveSlotGuest].map(player=>command(player,'ready',{ready:true})));
  await command(fiveSlotHost,'start');
  assert.deepEqual(fiveSlotHost.stream.state().round.builds[fiveSlotGuest.id].parts,legalEbikeBuild);
  assert.equal(fiveSlotHost.stream.state().round.builds[fiveSlotHost.id].parts.thermal,'stock');
  await command(fiveSlotGuest,'profile',{tuning:ebikeBuild},409);
  console.log('Five-slot ebike budget, frozen profile and legacy client exclusion passed.');

  const partyHost=await enter('PartyH','bo1');
  const partyGuest=await enter('PartyG',null,partyHost.room.code);
  await command(partyGuest,'profile',{bike:{sprint:'rocket'}});
  await command(partyGuest,'ready',{ready:true},409);
  await command(partyHost,'config',{budget:'party'});
  await Promise.all([partyHost,partyGuest].map(p=>command(p,'ready',{ready:true})));
  await command(partyHost,'start');
  assert.equal(partyHost.stream.state().round.builds[partyGuest.id].parts.sprint,'rocket');

  const rangeHost=await enter('RangeH','bo1',null,{budgetRule:{mode:'fixed',limit:300},allowIllegalParts:true});
  const rangeGuest=await enter('RangeG',null,rangeHost.room.code);
  await command(rangeGuest,'profile',{bike:{sprint:'rocket'}});
  await command(rangeGuest,'ready',{ready:true},409);
  assert.match(rangeHost.stream.state().budgetProblems[0].reason,/超预算/);
  await command(rangeHost,'config',{budgetRule:{mode:'random',min:600,max:500}},400);
  await command(rangeHost,'config',{budgetRule:{mode:'random',min:0,max:300},allowIllegalParts:'yes'},400);
  assert.deepEqual(rangeHost.stream.state().budgetRule,{mode:'fixed',limit:300});
  await command(rangeHost,'config',{budgetRule:{mode:'random',min:525,max:525},tuningSeconds:10});
  assert.equal(rangeHost.stream.state().allowIllegalParts,true);
  await Promise.all([rangeHost,rangeGuest].map(player=>command(player,'ready',{ready:true})));
  await command(rangeHost,'start');
  assert.equal(rangeGuest.stream.state().tuning.budget,525);
  await command(rangeHost,'config',{budgetRule:{mode:'open'}},409);
  await Promise.all([rangeHost,rangeGuest].map(player=>command(player,'ready',{ready:true})));
  assert.equal(rangeHost.stream.state().round.budget,525);
  assert.equal(rangeHost.stream.state().round.builds[rangeGuest.id].parts.sprint,'rocket');
  console.log('Fixed and shared random budget, independent banned parts, strict deadline and stock fallback passed.');

  const district = sharedRules.DISTRICT_CHASE_RULES;
  const districtScene = sharedRules.districtScene();
  const districtRoute = {campus:districtScene.mapId,id:districtScene.courseId,seed:null,layout:'0123abcd'};
  const districtClient = {districtChase:true,roundIdentity:true};
  await request('POST','/online/rooms',{name:'Wrong map',protocol,format:district.format,route,...districtClient},undefined,400);
  const districtHost = await enter('District H',district.format,null,{...districtClient,route:districtRoute,weather:'rain',tuningSeconds:30,rideModeRule:'pro'});
  assert.equal(districtHost.room.rideModeRule,'pro');
  assert.equal(districtHost.room.weather,'rain');
  assert.equal(districtHost.room.tuningSeconds,0);
  await request('POST','/online/rooms',{name:'Old client',protocol,code:districtHost.room.code},undefined,400);
  const districtGuest = await enter('District G',null,districtHost.room.code,districtClient);
  await request('POST','/online/rooms',{name:'Third rider',protocol,code:districtHost.room.code,...districtClient},undefined,409);
  await command(districtHost,'config',{route},409);
  const fixedSky={minute:1354,period:'fixed'};
  await command(districtGuest,'config',{sky:fixedSky},409);
  await command(districtHost,'config',{sky:fixedSky,weather:'heavy'});
  assert.deepEqual(districtGuest.stream.state().sky,fixedSky);
  assert.equal(districtGuest.stream.state().weather,'heavy');
  assert.equal(districtGuest.stream.state().traffic,'off');

  async function startDistrict() {
    await Promise.all([districtHost,districtGuest].map(player=>command(player,'ready',{ready:true})));
    await command(districtHost,'start');
    return districtHost.stream.state().round;
  }
  function visit(player,round,zone,status=200,x=zone.x) {
    return command(player,'district-zone',{round:round.number,roundId:round.id,zoneId:zone.id,x,z:zone.z},status);
  }
  const [westTrigger,eastTrigger,westExit,eastExit] = districtScene.zones;
  const districtFirst = await startDistrict();
  assert.equal(districtFirst.chase.hunterId,districtHost.id);
  assert.equal(districtFirst.chase.headStartMs,4000);
  assert.equal(districtFirst.deadline-districtFirst.goAt,85_000);
  await visit(districtGuest,districtFirst,westTrigger,409);
  time = districtFirst.goAt+1000;
  await command(districtHost,'tag',{round:1,roundId:districtFirst.id,targetId:districtGuest.id},409);
  await visit(districtHost,districtFirst,westTrigger,403);
  await visit(districtGuest,districtFirst,westExit,409);
  await visit(districtGuest,districtFirst,westTrigger,400,westTrigger.x+100);
  await visit(districtGuest,districtFirst,westTrigger);
  await visit(districtGuest,districtFirst,eastTrigger);
  assert.deepEqual(districtHost.stream.state().round.chase.trigger,{id:westTrigger.id,ms:1000});
  time = districtFirst.goAt+30_000;
  await visit(districtGuest,districtFirst,eastExit);
  let districtState = districtHost.stream.state();
  assert.equal(districtState.phase,'between');
  assert.equal(districtState.history[0].chase.settledReason,'escaped');
  assert.equal(districtState.history[0].chase.exit.id,eastExit.id);
  assert.equal(districtState.nextHunterId,districtGuest.id);

  const districtSecond = await startDistrict();
  assert.equal(districtSecond.chase.hunterId,districtGuest.id);
  time = districtSecond.goAt+40_000;
  await visit(districtGuest,districtFirst,westTrigger,409);
  await visit(districtHost,districtSecond,eastTrigger);
  await visit(districtHost,districtSecond,westExit);
  districtState = districtHost.stream.state();
  assert.equal(districtState.phase,'done');
  assert.deepEqual(new Set(districtState.winners),new Set([districtHost.id,districtGuest.id]));

  await command(districtHost,'config');
  assert.equal(districtHost.stream.state().phase,'lobby');
  const districtRematch = await startDistrict();
  assert.notEqual(districtFirst.id,districtRematch.id);
  time = districtRematch.deadline;
  await visit(districtGuest,districtRematch,westTrigger,409);
  await command(districtHost,'tag',{round:1,roundId:districtRematch.id,targetId:districtGuest.id},409);
  await sleep(550);
  districtState = districtHost.stream.state();
  assert.equal(districtState.phase,'between');
  assert.equal(districtState.history[0].chase.settledReason,'timeout');
  assert.equal(districtState.history[0].results.find(result=>result.won).id,districtHost.id);
  console.log('District Chase API passed fixed room rules, location and role checks, both exits, role rotation, tie, rematch and timeout.');

  const [{ coursesByCampus }, { routeRefForCourse }] = await Promise.all([
    import('../src/world/scene-builder.js'), import('../src/world/route-resolver.js'),
  ]);
  for(const campus of ['gdut','zzu','whut']){
    const scene=sharedRules.districtSceneForMap(campus);
    const districtScene=sharedRules.districtSceneReference(scene);
    const event=coursesByCampus[campus].find(item=>item.id===scene.courseId);
    const ref=routeRefForCourse(event);
    const route={...ref.route,code:ref.code};
    assert.equal(route.mapRevision,scene.mapRevision);
    for(const size of [2,3,4]){
      const host=await enter('Campus H','chase',null,{route});
      const roster=[host];
      for(let i=1;i<size;i++)roster.push(await enter('Runner '+i,null,host.room.code));
      const hunters=[];
      for(let lap=0;lap<3;lap++){
        for(const patch of [{mapRevision:campus+'-0'},{routeLayout:'ffffffff'}])
          await command(host,'ready',{ready:true,...patch},409);
        for(const player of roster)await command(player,'ready',{ready:true,routeCode:ref.code,
          routeLayout:route.layout,mapRevision:route.mapRevision});
        await command(host,'start');
        const round=host.stream.state().round,hunter=roster[lap%size];
        assert.equal(round.chase.hunterId,hunter.id);
        hunters.push(lap%size);
        time=round.goAt+round.chase.headStartMs+2000;
        for(const target of roster)if(target!==hunter) {
          time+=1250;
          await command(hunter,'tag',{round:round.number,roundId:round.id,targetId:target.id,ms:time-round.goAt});
        }
        const result=host.stream.state().history[lap];
        assert.equal(result.chase.settledReason,'sweep');
        assert.equal(Object.keys(result.chase.caught).length,size-1);
        for(const player of roster){
          assert.deepEqual(player.stream.state().history[lap],result);
          assert.equal(player.stream.state().phase,lap===2?'done':'between');
        }
      }
      console.log(campus,'chase',size,'hunter slots',hunters.join(','),route.layout);
      for(const player of roster.reverse()) await command(player,'leave');
    }
    const host=await enter('Campus District',district.format,null,{...districtClient,districtScene,route});
    const guest=await enter('Guest',null,host.room.code,{...districtClient,districtScene});
    for(const player of [host,guest])await command(player,'ready',{ready:true});
    await command(host,'start');
    const {round}=host.stream.state();
    time=round.deadline+1;
    await sleep(550);
    assert.equal(host.stream.state().history[0].chase.settledReason,'timeout');
    assert.deepEqual(guest.stream.state().history[0],host.stream.state().history[0]);
    assert.equal(host.stream.state().nextHunterId,guest.id);
    console.log(campus,scene.sceneId,'district timeout and rotation passed');
  }

  // B10: 3-way exact chase tie returns all tied winners and uses deterministic tie-break ordering.
  const ugcPack = JSON.parse(readFileSync(resolve('scripts/fixtures/harbor-ugc.json'), 'utf8'));
  for (const k of ['minX', 'maxX']) ugcPack.bounds[k] += 3000;
  for (const point of [ugcPack.spawn.point, ...ugcPack.resetPoints.map(p => p.point), ...ugcPack.roads.flatMap(r => r.points)]) point[0] += 3000;
  for (const asset of ugcPack.assets) asset.x += 3000;
  const hostedPack = prepareHostedMap(JSON.stringify(ugcPack));
  const shiftedCourse = createMapPackageScene(JSON.parse(hostedPack.content)).provider.getCourses()[0];
  const shiftedRoute = {
    campus: hostedPack.id,
    mapRevision: hostedPack.mapRevision,
    id: shiftedCourse.id,
    seed: null,
    layout: courseLayoutFingerprint(shiftedCourse),
    mapHash: hostedPack.mapHash,
  };
  const tieA = await enter('TieA', 'chase', null, { route: shiftedRoute, mapPackage: ugcPack });
  const tieB = await enter('TieB', null, tieA.room.code, { mapHash: hostedPack.mapHash });
  const tieC = await enter('TieC', null, tieA.room.code, { mapHash: hostedPack.mapHash });
  let lastRound;
  for (let i = 0; i < 3; i++) {
    for (const p of [tieA, tieB, tieC]) await command(p, 'ready', { ready: true, mapHash: hostedPack.mapHash });
    await command(tieA, 'start', { mapHash: hostedPack.mapHash });
    lastRound = tieA.stream.state().round;
    time = lastRound.deadline + 1;
    await sleep(550);
  }
  const tieResult = tieA.stream.state();
  assert.equal(tieResult.phase, 'done');
  assert.equal(tieResult.winners.length, 3, 'Three-way chase tie must include all three tied winners');
  assert.deepEqual(new Set(tieResult.winners), new Set([tieA.id, tieB.id, tieC.id]));

  // B03 & B04: client pose bounds validate against course/map bounds rather than hardcoded +-2500,
  // and failed retire requests retry across transient network failure until acknowledged.
  assert.equal(roomSnapshotProblem(tieResult), null);
  assert.match(roomSnapshotProblem({...tieResult, protocol:protocol-1}), /版本/);
  assert.match(roomSnapshotProblem({...tieResult, players:null}), /房间数据无效/);
  const poseSession = {
    id: tieB.id,
    token: tieB.token,
    url: '/online/rooms/' + tieA.room.code,
    state: { format: 'bo1', phase: 'race', round: lastRound, route: shiftedRoute },
    course: shiftedCourse,
    clockReady: true,
    serverOffset: 0,
    nextProbeAt: Infinity,
    startedRound: lastRound.id,
    peers: new Map(),
  };
  for (const frameSize of [32, 36]) {
    const peer = { samples: [] };
    const accepted = [2500, shiftedCourse.gates[0].p[0], 3100].map((x, idx) => {
      const buf = new ArrayBuffer(frameSize);
      const view = new DataView(buf);
      view.setUint16(0, lastRound.poseNumber);
      view.setUint16(2, idx + 1);
      view.setFloat32(8, x);
      return Boolean(receiveOnlinePose(poseSession, peer, buf, 1000));
    });
    assert.deepEqual(accepted, [false, true, true], `Pose bounds mismatch for ${frameSize}-byte frames`);
  }
  let networkUp = false;
  const actions = [];
  let priorTimestamp = lastRound.goAt;
  const fakeRace = { event: shiftedCourse, phase: 'race', abandon() { this.phase = 'free'; } };
  const engine = createOnlineSessionEngine({
    transport: {
      async request(_url, body) {
        actions.push(body.action);
        if (!networkUp) throw new Error('temporary network loss');
        return { ok: true };
      },
      subscribe() { return { close() {} }; },
      createPeerConnection() { throw new Error('unexpected peer creation'); },
      async fetchMap() { return null; },
      async getHostedMapFields() { return {}; },
    },
    clock: { now: () => lastRound.goAt + 4000 },
    host: {
      getActiveCampus: () => hostedPack.id,
      getRace: () => fakeRace,
      getDriverProfile: () => ({ name: 'TieB', vehicle: 'bike', paint: 'red', look: 'classic', skinId: 'default' }),
      getVehicleTunings: () => ({}),
      setActiveWeather: () => {},
      refreshBicycleModels: () => {},
      applyContactImpulse: () => {},
      populateCoursePicker: () => {},
      selectCourse: () => {},
      setSeedCourse: () => {},
      getPendingCampus: () => null,
      setPendingCampus: () => {},
      enterOnlineRoom: () => 1,
      exitOnlineRoom: () => {},
      returnToLocalMap: () => {},
      beginTrial: () => {},
      beginOnlineChaseRound: () => {},
      isSettingsOpen: () => false,
      openSettings: () => {},
      closeSettings: () => {},
      isOnlineDialogOpen: () => false,
      closeOnlineDialog: () => {},
      showOnlineDialog: () => {},
      getPriorTimestamp: () => priorTimestamp,
      setPriorTimestamp: v => { priorTimestamp = v; },
      playSound: () => {},
      getDistrictRecordingEnabled: () => false,
      translate: s => s,
      labelReplayEvent: e => e.type,
      setActiveRoom: () => {},
      onStateChange: () => {},
      onMessage: () => {},
    },
  });
  poseSession.routeKey = onlineRouteKey(poseSession.state.route);
  engine.attachRoom(poseSession);
  engine.tick(lastRound.goAt + 4000);
  await sleep(0);
  networkUp = true;
  engine.tick(lastRound.goAt + 5000);
  await sleep(0);
  assert.ok(actions.filter(a => a === 'retire').length >= 2, 'Expected retire retry after initial network loss');
  assert.equal(poseSession.retired, true);

  {
    const canonicalSamples = [
      { campus: 'whut', source: 'fixed', id: 'lake-ring', variant: { direction: 'reverse', laps: 2 } },
      { campus: 'gdut', source: 'seed', seed: 'G1-326', variant: { direction: 'forward', laps: 1 } },
      { campus: 'zzu', source: 'network', edges: [{ id: 'south-main', direction: 1 }, { id: 'lake-loop', direction: -1 }], variant: { direction: 'forward', laps: 1 } },
    ];
    for (const sample of canonicalSamples) {
      const clientCode = encodeRouteCode(sample);
      const serverCode = routeRules.encodeRoute(sample);
      assert.ok(clientCode && clientCode === serverCode, `Route code parity mismatch for ${JSON.stringify(sample)}`);
      assert.deepEqual(routeRules.parseRouteCode(clientCode), {
        schemaVersion: 1,
        campus: parseRouteCode(clientCode).campus,
        source: parseRouteCode(clientCode).source,
        id: parseRouteCode(clientCode).id,
        seed: parseRouteCode(clientCode).seed,
        networkRevision: parseRouteCode(clientCode).networkRevision,
        edges: parseRouteCode(clientCode).edges,
        variant: parseRouteCode(clientCode).variant,
      });
    }
    const baseSpec = validateSkinSpec(lanRiderSkin('qa_parity_skin', 'Parity Skin')).spec;
    assert.ok(baseSpec, 'Parity fixture must validate cleanly');
    const omittedUnlock = { ...baseSpec };
    delete omittedUnlock.unlock;
    assert.equal(sharedRules.computeSkinSpecHash(omittedUnlock), skinSpecHash(baseSpec),
      'Shared canonical skin hash must normalize omitted unlock to null');
  }

  console.log('Room API: capacity and auth, signal routing, BO1 tie, BO3 2–0 and 2–1, five league rounds, reconnect, host transfer, timeout, tuning phase, shunde route, collision rule, CORS, host-info, 3-way chase tie, pose bounds, retire retry and static assets passed.');
} finally {
  Date.now = realNow;
  server.emit('close');
}
