import { spawn } from 'node:child_process';
import '../src/test-retired-maps.js';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { collectFriendArchiveSave, encodeSaveSnapshot } from '../src/ui/save-sync.js';
import { createPrefixedStorage } from '../src/core/browser-storage.js';
import { SAVE_FORMAT, SAVE_VERSION, createSaveSyncEngine, pendingDesktopSaveKey } from '../src/ui/save-sync-engine.js';
import { readGhostFile } from '../src/replay/ghost.js';
import saveRules from '../src/data/shared-rules.cjs';
import { campuses, coursesByCampus } from '../src/world/scene-builder.js';

const desktop = resolve(process.env.FORZERO_RELEASE_DIR ??
  (existsSync('dist-v2/desktop/index.html') ? 'dist-v2/desktop' : '.'));
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const fixture = (name, updatedAt) => ({
  format: 'litchi-save', version: 1, updatedAt,
  storage: { 'szu-litchi-driver': JSON.stringify({ name }) }, friends: [],
});
const regressed = JSON.parse(await readFile(new URL('./fixtures/map-regression.json',import.meta.url),'utf8')).szu.ghost;
const longGhost = {
  ...regressed,
  run:{...regressed.run,samples:Array.from({length:8100},(_,i)=>[
    i===8099 ? regressed.run.time : i*regressed.run.time/8099,
    ...regressed.run.samples[0].slice(1),
  ])},
};
const replay = JSON.stringify(longGhost);
const { course, rider, run } = readGhostFile(replay,coursesByCampus,campuses);
const score = {campus:course.campus,courseId:course.id,seed:course.seed,layout:course.layout,name:rider.name,vehicle:rider.vehicle,time:run.time};
const saved = fixture('档案验收','2026-11-27T16:00:00.000Z');
const complete = encodeSaveSnapshot({...saved,friends:[{score,replay}]});
assert.equal(complete.archiveTooLarge,false);
assert.equal(JSON.parse(complete.body).friends[0].replay,replay);
const oversized = {...saved,friends:Array.from({length:40},()=>({score,replay}))};
assert.ok(Buffer.byteLength(JSON.stringify(oversized))>saveRules.MAX_SAVE_BYTES);
const personal = encodeSaveSnapshot(oversized);
assert.equal(personal.archiveTooLarge,true);
assert.ok(Buffer.byteLength(personal.body)<=saveRules.MAX_SAVE_BYTES);
assert.deepEqual(JSON.parse(personal.body),{...saved,friends:null});
{
  let ghostReads = 0;
  const marker = Symbol('overflow');
  const stopped = await collectFriendArchiveSave({
    maxBytes: saveRules.MAX_SAVE_BYTES,
    overflowValue: marker,
    readScores: async () => Array.from({ length: 40 }, (_, i) => ({ id: i + 1 })),
    readGhost: async () => {
      ghostReads++;
      return replay;
    },
  });
  assert.equal(stopped, marker, 'Oversized friend archive must stop reading upon crossing remaining budget');
  assert.ok(ghostReads > 0 && ghostReads < 40, `Expected early-stop ghost reads (<40), got ${ghostReads}`);
}
assert.throws(()=>encodeSaveSnapshot({...saved,storage:{'szu-litchi-test':'骑'.repeat(3_500_000)}}),/个人存档过大/);
const temp = await mkdtemp(join(tmpdir(), 'forzero-save-check-'));
class Response extends Writable {
  chunks = [];
  writeHead(status, headers) { this.status = status; this.headers = headers; return this; }
  _write(chunk, _encoding, callback) { this.chunks.push(chunk); callback(); }
}
async function requestSave(createAppShell, saveDir, previousSaveFile, method = 'GET', body, headers = {}, path = '/app/save') {
  const shell = createAppShell({ page: Buffer.from('test'), saveDir, previousSaveFile, bootTimeoutMs: 0 });
  const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
  Object.assign(req, { method, url: path, headers });
  const res = new Response();
  try {
    const done = new Promise(resolve => res.once('finish', resolve));
    shell.server.emit('request', req, res);
    await done;
    return { status: res.status, tag: res.headers.ETag, ...JSON.parse(Buffer.concat(res.chunks).toString()) };
  } finally {
    await shell.shutdown();
  }
}
try {
  const oldDir = join(temp, 'forzero-budget-2.1.0', 'save');
  const v200Dir = join(temp, 'forzero-budget-2.0.0', 'save');
  const legacyDir = join(temp, 'forzero-budget-1.9.1.1', 'save');
  const previousDir = join(temp, 'forzero-budget-2.3.1', 'save');
  const v232Dir = join(temp, 'forzero-budget-2.3.2', 'save');
  const v233Dir = join(temp, 'forzero-budget-2.3.3', 'save');
  const v2331Dir = join(temp, 'forzero-budget-2.3.3.1', 'save');
  const v234Dir = join(temp, 'forzero-budget-2.3.4', 'save');
  const latestDir = join(temp, 'forzero-budget-2.4.0', 'save');
  const v250Dir = join(temp, 'forzero-budget-2.5.0', 'save');
  const v251Dir = join(temp, 'forzero-budget-2.5.1', 'save');
  const v2511Dir = join(temp, 'forzero-budget-2.5.1.1', 'save');
  const v252Dir = join(temp, 'forzero-budget-2.5.2', 'save');
  const v253Dir = join(temp, 'forzero-budget-2.5.3', 'save');
  const v254Dir = join(temp, 'forzero-budget-2.5.4', 'save');
  const v256Dir = join(temp, 'forzero-budget-2.5.6', 'save');
  const v257Dir = join(temp, 'forzero-budget-2.5.7', 'save');
  const v260Dir = join(temp, 'forzero-budget-2.6.0', 'save');
  const v261Dir = join(temp, 'forzero-budget-2.6.1', 'save');
  const v262Dir = join(temp, 'forzero-budget-2.6.2', 'save');
  const v262PortableDir = join(temp, 'forzero-budget-windows-x64-2.6.2', 'save');
  const v263Dir = join(temp, 'forzero-budget-2.6.3', 'save');
  const v263PortableDir = join(temp, 'forzero-budget-windows-x64-2.6.3', 'save');
  const v264Dir = join(temp, 'forzero-budget-2.6.4', 'save');
  const v264PortableDir = join(temp, 'forzero-budget-windows-x64-2.6.4', 'save');
  const v265Dir = join(temp, 'forzero-budget-2.6.5', 'save');
  const v265PortableDir = join(temp, 'forzero-budget-windows-x64-2.6.5', 'save');
  const newDir = join(temp, `forzero-budget-${version}`);
  await mkdir(previousDir, { recursive: true });
  await mkdir(v232Dir, { recursive: true });
  await mkdir(v233Dir, { recursive: true });
  await mkdir(v2331Dir, { recursive: true });
  await mkdir(v234Dir, { recursive: true });
  await mkdir(latestDir, { recursive: true });
  await mkdir(v250Dir, { recursive: true });
  await mkdir(v251Dir, { recursive: true });
  await mkdir(v2511Dir, { recursive: true });
  await mkdir(v252Dir, { recursive: true });
  await mkdir(v253Dir, { recursive: true });
  await mkdir(v254Dir, { recursive: true });
  await mkdir(v256Dir, { recursive: true });
  await mkdir(v257Dir, { recursive: true });
  await mkdir(v260Dir, { recursive: true });
  await mkdir(v261Dir, { recursive: true });
  await mkdir(v262Dir, { recursive: true });
  await mkdir(v262PortableDir, { recursive: true });
  await mkdir(v263Dir, { recursive: true });
  await mkdir(v263PortableDir, { recursive: true });
  await mkdir(v264Dir, { recursive: true });
  await mkdir(v264PortableDir, { recursive: true });
  await mkdir(v265Dir, { recursive: true });
  await mkdir(v265PortableDir, { recursive: true });
  await mkdir(oldDir, { recursive: true });
  await mkdir(v200Dir, { recursive: true });
  await mkdir(legacyDir, { recursive: true });
  const backup = join(oldDir, 'player-data.json');
  const expected = fixture('Current QA', '2026-02-01T00:00:00.000Z');
  const v200 = fixture('Previous QA', '2026-01-15T00:00:00.000Z');
  const legacy = fixture('Legacy QA', '2026-01-01T00:00:00.000Z');
  await writeFile(backup, JSON.stringify(expected));
  const v200File = join(v200Dir, 'player-data.json');
  await writeFile(v200File, JSON.stringify(v200));
  const legacyFile = join(legacyDir, 'player-data.json');
  await writeFile(legacyFile, JSON.stringify(legacy));
  await cp(desktop, newDir, { recursive: true, filter: source => source !== join(desktop, 'save') });
  const serverPath = join(newDir, 'server.mjs');
  const serverUrl = pathToFileURL(serverPath).href;
  const { createAppShell, previousDesktopSaveFiles } = await import(serverUrl);
  const revisionDir = join(temp, 'revision-tests');
  if (process.platform === 'win32') {
    const lockedDir=join(temp,'short-reader');
    const first=await requestSave(createAppShell,lockedDir,[],'POST',expected);
    assert.equal(first.status,200);
    const reader=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',`
      $ErrorActionPreference='Stop'
      $stream=[IO.File]::OpenRead($env:FORZERO_TEST_SAVE)
      try {
        [Console]::WriteLine('ready')
        $watch=[Diagnostics.Stopwatch]::StartNew()
        while(![IO.File]::Exists($env:FORZERO_TEST_SAVE+'.tmp')){
          if($watch.ElapsedMilliseconds -gt 5000){throw 'Did not observe pending replacement'}
          Start-Sleep -Milliseconds 5
        }
        Start-Sleep -Milliseconds 90
      }finally{$stream.Dispose()}
    `],{windowsHide:true,env:{...process.env,FORZERO_TEST_SAVE:join(lockedDir,'player-data.json')}});
    const ended=once(reader,'exit');
    const started=await Promise.race([once(reader.stdout,'data'),ended]);
    assert.equal(String(started[0]).trim(),'ready');
    const write=await requestSave(createAppShell,lockedDir,[],'POST',v200,{'if-match':first.tag});
    assert.equal((await ended)[0],0);
    assert.equal(write.status,200);
    assert.deepEqual((await requestSave(createAppShell,lockedDir,[])).data.storage,v200.storage);
    assert.equal((await requestSave(createAppShell,lockedDir,[],'POST',expected,{'if-match':first.tag})).status,412);
    console.log('Windows brief reader lock retained the queued save and rejected a stale write.');
  }
  const emptyRevision = await requestSave(createAppShell, revisionDir, []);
  assert.ok(emptyRevision.tag, 'A directory without a save has a revision');
  const firstWrite = await requestSave(createAppShell, revisionDir, [], 'POST', expected, { 'if-match': emptyRevision.tag });
  assert.equal(firstWrite.status, 200);
  assert.notEqual(firstWrite.tag, emptyRevision.tag);
  const restoredRevision = await requestSave(createAppShell, revisionDir, []);
  assert.deepEqual(restoredRevision.data, expected, 'Desktop revisions stay out of portable save data');
  assert.equal(restoredRevision.tag, firstWrite.tag, 'Revision remains stable after reopening the server');
  const latestWrite = await requestSave(createAppShell, revisionDir, [], 'POST', v200, { 'if-match': restoredRevision.tag });
  assert.equal(latestWrite.status, 200);
  assert.notEqual(latestWrite.tag, firstWrite.tag);
  const supersededWrite = await requestSave(createAppShell, revisionDir, [], 'POST', expected, { 'if-match': firstWrite.tag });
  assert.equal(supersededWrite.status, 412, 'An older upload cannot overwrite an acknowledged newer revision');
  assert.deepEqual((await requestSave(createAppShell, revisionDir, [])).data, v200);
  const pendingDir = join(newDir, 'launcher-pending-save');
  const pendingPath = join(pendingDir, 'player-data.pending.json');
  const pendingCanonicalPath = join(pendingDir, 'player-data.json');
  const requestPending = (method, body, tag, path) => requestSave(createAppShell, pendingDir, [], method, body,
    tag === undefined ? {} : { 'if-match': tag }, path);
  const stagePending = (storage, tag) => requestPending('POST', {version:1, storage}, tag, '/app/save/pending');
  const base = {...saved, storage:{...saved.storage, 'szu-litchi-deprecated':'remove me', 'szu-litchi-courier':'2'},
    friends:[{score,replay}]};
  const staged = await stagePending({'szu-litchi-courier':'2'}, '"empty"');
  assert.equal(staged.status, 200);
  assert.equal(existsSync(pendingCanonicalPath), false);
  const pendingOnly = await requestPending('GET');
  assert.equal(pendingOnly.tag, staged.tag);
  assert.equal(pendingOnly.exists, true);
  assert.equal(pendingOnly.data.storage['szu-litchi-courier'], '2');
  const committed = await requestPending('POST', base, staged.tag);
  assert.equal(committed.status, 200);
  const stored = JSON.parse(await readFile(pendingCanonicalPath,'utf8'));
  assert.equal(stored.storage['szu-litchi-courier'], '2');
  const pendingFirst = await stagePending({'szu-litchi-courier':'134', 'szu-litchi-deprecated':null}, committed.tag);
  assert.equal(pendingFirst.status, 200);
  assert.equal((await stagePending({'szu-litchi-courier':'3'}, committed.tag)).status, 412);
  assert.equal((await requestPending('POST', base, committed.tag)).status, 412);
  assert.equal((await requestPending('POST', base)).status, 412);
  assert.deepEqual(JSON.parse(await readFile(pendingCanonicalPath,'utf8')), stored);
  assert.equal((await stagePending({'szu-litchi-extra':{}}, pendingFirst.tag)).status, 400);
  const pendingSecond = await stagePending({'szu-litchi-prefs':'updated'}, pendingFirst.tag);
  assert.equal(pendingSecond.status, 200);
  assert.notEqual(pendingSecond.tag, pendingFirst.tag);
  const recovered = await requestPending('GET');
  assert.equal(recovered.tag, pendingSecond.tag);
  assert.ok(recovered.pendingRevision);
  assert.deepEqual(new Set(recovered.pendingKeys), new Set(['szu-litchi-courier','szu-litchi-deprecated','szu-litchi-prefs']));
  assert.deepEqual(recovered.data.storage, {...saved.storage, 'szu-litchi-courier':'134', 'szu-litchi-prefs':'updated'});
  assert.deepEqual(recovered.data.friends, base.friends);
  const residue = await readFile(pendingPath,'utf8');
  const finalized = await requestPending('POST', {...base, friends:null}, recovered.tag);
  assert.equal(finalized.status, 200);
  assert.equal(existsSync(pendingPath), false);
  const afterCommit = await requestPending('GET');
  assert.equal(afterCommit.pendingRevision, null);
  assert.deepEqual(afterCommit.pendingKeys, []);
  assert.deepEqual(afterCommit.data.storage, recovered.data.storage);
  assert.deepEqual(afterCommit.data.friends, base.friends);
  assert.equal(Object.hasOwn(afterCommit.data,'desktopAppliedPendingRevision'), false);
  // Restore the file as if shutdown interrupted cleanup after the canonical rename.
  await writeFile(pendingPath,residue);
  assert.equal((await requestPending('GET')).pendingRevision, null);
  const later = {...afterCommit.data, storage:{...afterCommit.data.storage,'szu-litchi-courier':'135'}};
  const laterWrite = await requestPending('POST', later, finalized.tag);
  assert.equal(laterWrite.status, 200);
  const afterRestart = await requestPending('GET');
  assert.equal(afterRestart.pendingRevision, null);
  assert.equal(afterRestart.data.storage['szu-litchi-courier'], '135');
  await writeFile(pendingPath,'{damaged pending');
  assert.equal((await requestPending('GET')).status, 409);
  assert.equal((await stagePending({'szu-litchi-courier':'136'},laterWrite.tag)).status, 409);
  assert.equal(await readFile(pendingPath,'utf8'), '{damaged pending');
  assert.equal(JSON.parse(await readFile(pendingCanonicalPath,'utf8')).storage['szu-litchi-courier'], '135');
  console.log('Launcher pending saves recover across relaunch and reject stale writes and consumed residues.');
  const currentFiles = previousDesktopSaveFiles(new URL(serverUrl),version);
  assert.ok(currentFiles.every(file=>/6\.\d+\.\d+\/save\/6\/player-data\.json$/.test(file.pathname)));
  const previous = previousDesktopSaveFiles(new URL(serverUrl),'5.10.4');
  const saveDir = join(newDir, 'save');
  const control = await requestSave(createAppShell, saveDir, [pathToFileURL(backup)]);
  assert.deepEqual(control.data, expected, 'The 2.1.0 fixture save must be readable');
  const older = { ...expected, updatedAt: '2020-01-01T00:00:00.000Z', storage: {} };
  const olderDir = join(temp, 'forzero-budget-1.9.1', 'save');
  await mkdir(olderDir, { recursive: true });
  await writeFile(join(olderDir, 'player-data.json'), JSON.stringify(older));
  const actual = await requestSave(createAppShell, saveDir, previous);
  assert.equal(actual.exists, true, 'The installation must find the 2.1.0 save when newer saves are absent');
  assert.deepEqual(actual.data, expected, 'The migrated save must match the backup');
  const prior = fixture('2.3.1 QA', '2026-11-20T00:00:00.000Z');
  const priorFile = join(previousDir, 'player-data.json');
  await writeFile(priorFile, JSON.stringify(prior));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, prior);
  const v232 = fixture('2.3.2 QA', '2026-11-26T00:00:00.000Z');
  const v232File = join(v232Dir, 'player-data.json');
  await writeFile(v232File, JSON.stringify(v232));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v232);
  const v233 = fixture('2.3.3 QA', '2026-11-26T12:00:00.000Z');
  const v233File = join(v233Dir, 'player-data.json');
  await writeFile(v233File, JSON.stringify(v233));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v233);
  const v2331 = fixture('2.3.3.1 QA', '2026-11-26T13:00:00.000Z');
  const v2331File = join(v2331Dir, 'player-data.json');
  await writeFile(v2331File, JSON.stringify(v2331));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v2331);
  const v234 = fixture('2.3.4 QA', '2026-11-26T14:00:00.000Z');
  const v234File = join(v234Dir, 'player-data.json');
  await writeFile(v234File, JSON.stringify(v234));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v234);
  const latest = fixture('2.4.0 QA', '2026-11-26T18:00:00.000Z');
  const latestFile = join(latestDir, 'player-data.json');
  await writeFile(latestFile, JSON.stringify(latest));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, latest);
  const v250 = fixture('2.5.0 QA', '2026-11-26T22:00:00.000Z');
  const v250File = join(v250Dir, 'player-data.json');
  await writeFile(v250File, JSON.stringify(v250));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v250);
  const v251 = fixture('2.5.1 QA', '2026-11-27T08:00:00.000Z');
  const v251File = join(v251Dir, 'player-data.json');
  await writeFile(v251File, JSON.stringify(v251));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v251);
  const v2511 = fixture('2.5.1.1 QA', '2026-11-27T15:00:00.000Z');
  const v2511File = join(v2511Dir, 'player-data.json');
  await writeFile(v2511File, JSON.stringify(v2511));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v2511);
  const v252 = fixture('2.5.2 QA', '2026-11-27T16:00:00.000Z');
  const v252File = join(v252Dir, 'player-data.json');
  await writeFile(v252File, JSON.stringify(v252));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v252);
  const v253 = fixture('2.5.3 QA', '2026-11-27T18:10:40.000Z');
  const v253File = join(v253Dir, 'player-data.json');
  await writeFile(v253File, JSON.stringify(v253));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v253);
  const v254 = fixture('2.5.4 QA', '2026-11-27T19:00:00.000Z');
  const v254File = join(v254Dir, 'player-data.json');
  await writeFile(v254File, JSON.stringify(v254));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v254);
  const v256 = fixture('2.5.6 QA', '2026-11-27T20:45:00.000Z');
  const v256File = join(v256Dir, 'player-data.json');
  await writeFile(v256File, JSON.stringify(v256));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v256);
  const v257 = fixture('2.5.7 QA', '2026-11-27T21:15:00.000Z');
  const v257File = join(v257Dir, 'player-data.json');
  await writeFile(v257File, JSON.stringify(v257));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v257);
  const v260 = fixture('2.6.0 QA', '2026-11-27T22:42:34.000Z');
  const v260File = join(v260Dir, 'player-data.json');
  await writeFile(v260File, JSON.stringify(v260));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v260);
  const v261 = fixture('2.6.1 QA', '2026-11-28T00:00:00.000Z');
  const v261File = join(v261Dir, 'player-data.json');
  await writeFile(v261File, '{damaged');
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v260);
  await writeFile(v261File, JSON.stringify(v261));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v261);
  const v262 = fixture('2.6.2 QA', '2026-11-28T02:20:00.000Z');
  const v262Portable = fixture('2.6.2 Windows QA', '2026-11-28T02:21:00.000Z');
  const v262File = join(v262Dir, 'player-data.json');
  const v262PortableFile = join(v262PortableDir, 'player-data.json');
  await writeFile(v262File, '{damaged');
  await writeFile(v262PortableFile, '{damaged');
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v261, 'A damaged pair must fall back to 2.6.1');
  await writeFile(v262PortableFile, JSON.stringify(v262Portable));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v262Portable, 'The other package form of 2.6.2 takes priority over 2.6.1');
  await writeFile(v262File, JSON.stringify(v262));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v262, 'Matching package form takes priority within 2.6.2');
  const v263 = fixture('2.6.3 QA', '2026-11-28T03:40:00.000Z');
  const v263Portable = fixture('2.6.3 Windows QA', '2026-11-28T03:41:00.000Z');
  const v263File = join(v263Dir, 'player-data.json');
  const v263PortableFile = join(v263PortableDir, 'player-data.json');
  await writeFile(v263File, '{damaged');
  await writeFile(v263PortableFile, '{damaged');
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v262, 'A damaged 2.6.3 pair must fall back to 2.6.2');
  await writeFile(v263PortableFile, JSON.stringify(v263Portable));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v263Portable, 'The other package form of 2.6.3 takes priority over 2.6.2');
  await writeFile(v263File, JSON.stringify(v263));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v263, 'Matching package form takes priority within 2.6.3');
  const v264 = fixture('2.6.4 QA', '2026-11-28T04:20:00.000Z');
  const v264Portable = fixture('2.6.4 Windows QA', '2026-11-28T04:21:00.000Z');
  const v264File = join(v264Dir, 'player-data.json');
  const v264PortableFile = join(v264PortableDir, 'player-data.json');
  await writeFile(v264File, '{damaged');
  await writeFile(v264PortableFile, '{damaged');
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v263, 'A damaged 2.6.4 pair must fall back to 2.6.3');
  await writeFile(v264PortableFile, JSON.stringify(v264Portable));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v264Portable, 'The other package form of 2.6.4 takes priority over 2.6.3');
  await writeFile(v264File, JSON.stringify(v264));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v264, 'Matching package form takes priority within 2.6.4');
  const v265 = fixture('2.6.5 QA', '2026-11-28T11:20:00.000Z');
  const v265Portable = fixture('2.6.5 Windows QA', '2026-11-28T11:21:00.000Z');
  const v265File = join(v265Dir, 'player-data.json');
  const v265PortableFile = join(v265PortableDir, 'player-data.json');
  await writeFile(v265File, '{damaged');
  await writeFile(v265PortableFile, '{damaged');
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v264, 'A damaged 2.6.5 pair must fall back to 2.6.4');
  await writeFile(v265PortableFile, JSON.stringify(v265Portable));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v265Portable, 'The other package form of 2.6.5 takes priority over 2.6.4');
  await writeFile(v265File, JSON.stringify(v265));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, v265, 'Matching package form takes priority within 2.6.5');
  // Resolve the last installation before the 5.0 upgrade entirely inside the fixture tree.
  const lastInstall = join(temp, 'forzero-budget-4.1.0', 'save');
  await mkdir(lastInstall, { recursive: true });
  const lastFile = join(lastInstall, 'player-data.json');
  const lastSave = fixture('4.1.0 QA', '2026-12-10T12:00:00.000Z');
  await writeFile(lastFile, JSON.stringify(lastSave));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, lastSave);
  assert.equal(await readFile(lastFile, 'utf8'), JSON.stringify(lastSave));
  const nextInstall = join(temp, 'forzero-budget-5.0.0', 'save');
  await mkdir(nextInstall, { recursive: true });
  const nextFile = join(nextInstall, 'player-data.json');
  const nextSave = fixture('5.0.0 QA', '2026-12-12T01:00:00.000Z');
  await writeFile(nextFile, JSON.stringify(nextSave));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, nextSave);
  const hkInstall = join(temp, 'forzero-budget-5.0.1', 'save');
  await mkdir(hkInstall, { recursive: true });
  const hkFile = join(hkInstall, 'player-data.json');
  const hkSave = fixture('5.0.1 QA', '2026-12-12T02:00:00.000Z');
  await writeFile(hkFile, JSON.stringify(hkSave));
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, hkSave);
  assert.equal((await requestSave(createAppShell, saveDir, previous, 'POST', v265)).status, 200);
  assert.equal(await readFile(hkFile, 'utf8'), JSON.stringify(hkSave));
  assert.equal(await readFile(nextFile, 'utf8'), JSON.stringify(nextSave));
  const migrated = (await requestSave(createAppShell, saveDir, [])).data;
  assert.deepEqual(migrated.storage, v265.storage);
  assert.deepEqual(migrated.friends, v265.friends ?? []);
  assert.deepEqual(JSON.parse(await readFile(v265File, 'utf8')), v265);
  assert.deepEqual(JSON.parse(await readFile(v265PortableFile, 'utf8')), v265Portable);
  assert.deepEqual(JSON.parse(await readFile(v264File, 'utf8')), v264);
  assert.deepEqual(JSON.parse(await readFile(v264PortableFile, 'utf8')), v264Portable);
  assert.deepEqual(JSON.parse(await readFile(v263File, 'utf8')), v263);
  assert.deepEqual(JSON.parse(await readFile(v263PortableFile, 'utf8')), v263Portable);
  assert.deepEqual(JSON.parse(await readFile(v262File, 'utf8')), v262);
  assert.deepEqual(JSON.parse(await readFile(v262PortableFile, 'utf8')), v262Portable);
  assert.deepEqual(JSON.parse(await readFile(v261File, 'utf8')), v261);
  assert.deepEqual(JSON.parse(await readFile(v260File, 'utf8')), v260);
  assert.deepEqual(JSON.parse(await readFile(v257File, 'utf8')), v257);
  assert.deepEqual(JSON.parse(await readFile(v256File, 'utf8')), v256);
  assert.deepEqual(JSON.parse(await readFile(v254File, 'utf8')), v254);
  assert.deepEqual(JSON.parse(await readFile(v253File, 'utf8')), v253);
  assert.deepEqual(JSON.parse(await readFile(v252File, 'utf8')), v252);
  assert.deepEqual(JSON.parse(await readFile(v2511File, 'utf8')), v2511);
  assert.deepEqual(JSON.parse(await readFile(v251File, 'utf8')), v251);
  assert.deepEqual(JSON.parse(await readFile(v250File, 'utf8')), v250);
  assert.deepEqual(JSON.parse(await readFile(latestFile, 'utf8')), latest);
  assert.deepEqual(JSON.parse(await readFile(v234File, 'utf8')), v234);
  assert.deepEqual(JSON.parse(await readFile(v2331File, 'utf8')), v2331);
  assert.deepEqual(JSON.parse(await readFile(v233File, 'utf8')), v233);
  assert.deepEqual(JSON.parse(await readFile(v232File, 'utf8')), v232);
  assert.deepEqual(JSON.parse(await readFile(priorFile, 'utf8')), prior);
  assert.equal(await readFile(lastFile, 'utf8'), JSON.stringify(lastSave));
  await rm(hkFile);
  assert.deepEqual((await requestSave(createAppShell, join(newDir, 'empty-save'), previous)).data, nextSave);
  await rm(nextFile);
  assert.deepEqual((await requestSave(createAppShell, join(newDir, 'empty-save'), previous)).data, lastSave);
  await rm(lastFile);
  await rm(v265File);
  await rm(v265PortableFile);
  await rm(v264File);
  await rm(v264PortableFile);
  await rm(v263File);
  await rm(v263PortableFile);
  await rm(v262File);
  await rm(v262PortableFile);
  await rm(v261File);
  await rm(v260File);
  await rm(v257File);
  await rm(v256File);
  await rm(v254File);
  await rm(v253File);
  await rm(v252File);
  await rm(v2511File);
  await rm(v251File);
  await rm(v250File);
  await rm(latestFile);
  await rm(v234File);
  await rm(v2331File);
  await rm(v233File);
  await rm(v232File);
  await rm(priorFile);
  await writeFile(backup, '{damaged');
  assert.deepEqual((await requestSave(createAppShell, saveDir, previous)).data, migrated);
  assert.deepEqual((await requestSave(createAppShell, join(newDir, 'empty-save'), previous)).data, v200);
  await writeFile(v200File, '{damaged');
  assert.deepEqual((await requestSave(createAppShell, join(newDir, 'empty-save'), previous)).data, legacy);
  await writeFile(legacyFile, '{damaged');
  assert.deepEqual((await requestSave(createAppShell, join(newDir, 'empty-save'), previous)).data, older);
  const current = join(saveDir, 'player-data.json');
  await writeFile(current, '{damaged current');
  assert.equal((await requestSave(createAppShell, saveDir, previous, 'POST', expected)).status, 409);
  assert.equal(await readFile(current, 'utf8'), '{damaged current');
  {
    // Node tests for save-sync-engine: 412 conflict retry, 413 archive overflow fallback, rollback latch, subscribers.
    const rawMap = new Map();
    const rawStorage = {
      get length() { return rawMap.size; },
      key: i => [...rawMap.keys()][i] ?? null,
      getItem: k => (rawMap.has(k) ? rawMap.get(k) : null),
      setItem: (k, v) => rawMap.set(k, String(v)),
      removeItem: k => rawMap.delete(k),
    };
    const installId = 'a'.repeat(64);
    const storage = createPrefixedStorage(rawStorage, installId);
    let diskTag = 'etag-1';
    let diskData = { format: SAVE_FORMAT, version: SAVE_VERSION, updatedAt: '2026-12-15T00:00:00.000Z', storage: { 'szu-litchi-driver': JSON.stringify({ name: 'Disk' }) }, friends: [] };
    let pendingCalls = 0, saveCalls = 0, force412Pending = true, force412Save = true, force413Save = true;
    const statuses = [];
    const engine = createSaveSyncEngine({
      getStorage: () => storage,
      getInstallId: () => installId,
      isOnlineAppMode: () => true,
      getActiveProfileId: () => 'personal',
      friendArchive: {
        getRevision: () => 1,
        bumpRevision: () => {},
        readScores: async () => [{ id: 1, campus: 'szu', courseId: 'lakes', seed: null, layout: 'fixed', name: 'A', vehicle: 'bike', time: 10000 }],
        readGhost: async () => replay,
        writeEntries: async (_items, write) => write(),
      },
      desktopHost: {
        async readSave() {
          return { ok: true, status: 200, etag: diskTag, data: { instanceId: installId, exists: true, data: diskData, pendingKeys: [] } };
        },
        async postPending({ baseTag }) {
          pendingCalls++;
          if (force412Pending || baseTag !== diskTag) {
            force412Pending = false;
            diskTag = 'etag-2';
            return { ok: false, status: 412, etag: null };
          }
          diskTag = 'etag-3';
          return { ok: true, status: 200, etag: diskTag };
        },
        async postSave({ baseTag, body }) {
          saveCalls++;
          const parsed = JSON.parse(body);
          if (force413Save && Array.isArray(parsed.friends)) {
            force413Save = false;
            return { ok: false, status: 413, etag: null };
          }
          if (force412Save || (baseTag && baseTag !== diskTag)) {
            force412Save = false;
            diskTag = 'etag-4';
            return { ok: false, status: 412, etag: null };
          }
          diskTag = 'etag-5';
          diskData = parsed;
          return { ok: true, status: 200, etag: diskTag };
        },
      },
      timers: { setTimeout: fn => { return 1; }, clearTimeout: () => {} },
      onStatus: text => statuses.push(text),
      getStatusText: () => statuses.at(-1) ?? '',
    });
    const listenerOrder = [];
    const unsub1 = engine.subscribeSaveRestored(() => listenerOrder.push('first'));
    engine.subscribeSaveRestored(() => listenerOrder.push('second'));
    await engine.hydrateLocalSave();
    assert.equal(engine.hydrated, true);
    assert.deepEqual(listenerOrder, ['first', 'second']);
    unsub1();
    listenerOrder.length = 0;
    storage.setItem('szu-litchi-driver', JSON.stringify({ name: 'Local' }));
    await engine.flushLocalSave(false);
    assert.equal(engine.viewTag, 'etag-4');
    await engine.flushLocalSave(false);
    assert.ok(pendingCalls >= 2, '412 on /app/save/pending must re-read disk save and retry');
    assert.ok(saveCalls >= 3, '413 overflow and 412 on /app/save must retry cleanly');
    assert.equal(engine.viewTag, 'etag-5');
    assert.equal(storage.getItem(pendingDesktopSaveKey), null);
    assert.deepEqual(listenerOrder, ['second', 'second']);
    // Rollback failure latches saveRollbackFailed and halts desktop sync.
    let failWrites = false;
    const flakyStorage = {
      get length() { return storage.length; },
      key: i => storage.key(i),
      getItem: k => storage.getItem(k),
      setItem(k, v) { if (failWrites) throw new Error('quota'); storage.setItem(k, v); },
      removeItem(k) { if (failWrites) throw new Error('quota'); storage.removeItem(k); },
    };
    const failingWriteStorage = {
      ...flakyStorage,
      setItem(k, v) {
        if (k === 'szu-litchi-second') { failWrites = true; throw new Error('disk full'); }
        flakyStorage.setItem(k, v);
      },
      removeItem(k) {
        if (failWrites) throw new Error('disk full');
        flakyStorage.removeItem(k);
      },
    };
    const eng = createSaveSyncEngine({
      getStorage: () => failingWriteStorage,
      getInstallId: () => installId,
      isOnlineAppMode: () => true,
      getActiveProfileId: () => 'personal',
      friendArchive: { getRevision: () => 1, bumpRevision: () => {}, readScores: async () => [], readGhost: async () => null, writeEntries: async (_i, w) => w() },
    });
    await assert.rejects(() => eng.applySaveSnapshot({
      format: SAVE_FORMAT, version: SAVE_VERSION, updatedAt: '2026-12-15T00:00:00.000Z',
      storage: { 'szu-litchi-first': '1', 'szu-litchi-second': '2' }, friends: [],
    }, { preferIncoming: true }), /拒绝还原旧存档/);
    assert.equal(eng.rollbackFailed, true);
  }
  console.log('Save migration through 5.0.1, package form preference, earlier fallbacks and damaged save protection passed.');
} finally {
  await rm(temp, { recursive: true, force: true });
}
