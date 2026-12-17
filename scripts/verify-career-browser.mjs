import { deckFixture as authoredMap, deliveryStory as authoredStory } from './fixtures/deck-contract.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createAppShell, loadStaticAssets } from '../server/server.mjs';
import { installStoragePrefix } from '../src/core/browser-storage.js';
import { gameplaySaveKeyOwner } from '../src/core/gameplay-profiles.js';
import { careerSaveKey } from '../src/race/career-store.js';
import { COURIER_KEY, courierLandmarkAt } from '../src/race/courier.js';
import '../src/world/bundled-maps.js';
import { parseMapPackage } from '../src/world/map-package-format.js';
import { createMapPackageScene } from '../src/world/map-package-scene.js';
import { openTestBrowser } from './browser-runner.mjs';
import { driveFixedCourse } from './lib/drive-fixed-course.mjs';

// Exercise the original chapter, both choices, retry branches and rewards on installed 6.0 maps.
// Other verification suites still use the historical fixture unchanged.
const chapterFixture = JSON.parse(await readFile(new URL('./fixtures/career-placeholder.json', import.meta.url), 'utf8'));
const home = { mapId:'tai-tam-tuk', mapRevision:'4' };
const destination = { mapId:'shunde', mapRevision:'2.6.6' };
const landmarkId = 'pump-hall';
const courseId = 'pumping-station-flyover';
const nodes = chapterFixture.chapters[0].nodes;
const node = id => nodes.find(item => item.id === id);
node('delivery').parameters = { ...home, landmarkId };
node('climb').parameters = { ...home, routeCode:`R1.${home.mapId}.f.${courseId}.forward.1` };
const visit = node('visit-ucl');
visit.parameters = destination;
visit.id = visit.fallback = node('climb').branches[0].next = 'visit-shunde';
const story = JSON.stringify(chapterFixture);
const target = courierLandmarkAt(home.mapId, landmarkId, home.mapRevision);
const localCareerKey = installStoragePrefix('desktop-6') + careerSaveKey;
assert.ok(target, 'Test story target is missing');
const desktop = resolve(process.env.FORZERO_RELEASE_DIR ?? resolve(process.env.FORZERO_BUILD_DIR ?? 'dist-v2', 'desktop'));
const browser = await openTestBrowser();
try {
  const { rpc } = browser;
  const { targetId } = await rpc('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await rpc('Target.attachToTarget', { targetId, flatten: true });
  await rpc('Page.enable', {}, sessionId);
  const navigate = await rpc('Page.navigate', { url: pathToFileURL(resolve(desktop, 'index.html')).href }, sessionId);
  assert.ok(!navigate.errorText, navigate.errorText);

  async function evaluate(expression) {
    const response = await rpc('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
    return response.result.value;
  }

  async function wait(expression, label) {
    const until = Date.now() + 30_000;
    while (!await evaluate(expression)) {
      if (Date.now() > until) throw new Error(label);
      await delay(100);
    }
  }

  await wait('globalThis.__FORZERO__?.ready === true', 'Browser did not load the game');
  assert.equal(await evaluate('__FORZERO__.activeCampus'),home.mapId);
  const standalone = await evaluate(`(() => {
    const f = __FORZERO__;
    const attempt = f.race.gameplay.request('courier', {landmarkId:${JSON.stringify(landmarkId)}});
    f.race.rider.position = ${JSON.stringify(target.p)};
    return attempt?.attemptId;
  })()`);
  assert.ok(standalone);
  await wait(`__FORZERO__.race.gameplay.getResult(${JSON.stringify(standalone)})?.status==='completed'`, 'Standalone courier did not complete');

  const refusal = await evaluate(`(() => {
    const f = __FORZERO__;
    const runner = f.openCareerPackage(${story}, { profileId: 'launch-refusal' });
    const current = () => runner.readView().viewId;
    runner.advance(current());
    runner.advance(current());
    runner.choose(current(), 'a');
    runner.advance(current());
    const riding = f.race.gameplay.request('time-trial', {});
    const rejected = runner.start(current());
    const stillActive = f.race.gameplay.active?.attemptId === riding.attemptId;
    const task = runner.readView().task;
    f.race.freeRide();
    runner.close();
    return { rejected, stillActive, task };
  })()`);
  assert.deepEqual(refusal, { rejected: { reason: 'activity-active' }, stillActive: true, task: null });

  async function playStory(profileId, option, { checkLoadFailure = false } = {}) {
    const opened = await evaluate(`(() => {
      const f = __FORZERO__;
      const run = globalThis.qaStory = f.openCareerPackage(${story}, { profileId: ${JSON.stringify(profileId)} });
      const current = () => run.readView().viewId;
      if (!run.advance(current()) || !run.advance(current()) || !run.choose(current(), ${JSON.stringify(option)}) || !run.advance(current())) return null;
      const attempt = run.start(current());
      f.race.rider.position = ${JSON.stringify(target.p)};
      return attempt?.attemptId;
    })()`);
    assert.ok(opened && opened !== standalone);
    await wait("qaStory.readView().nodeId==='climb'", 'Career courier did not advance a genuine delivery');
    const delivered = await evaluate(`__FORZERO__.race.gameplay.getResult(${JSON.stringify(opened)})`);
    assert.equal(delivered.profileId, profileId);
    assert.equal(delivered.facts.landmarkId, landmarkId);
    assert.equal(typeof delivered.facts.timeMs, 'number');

    const trial = await evaluate(`(() => {
      const f = __FORZERO__, { race } = f;
      const attempt = qaStory.start(qaStory.readView().viewId);
      if (!attempt.attemptId || race.phase !== 'count' || race.event.id !== ${JSON.stringify(courseId)}) return null;
      const run = (${driveFixedCourse.toString()})(race, f);
      return { result: race.gameplay.getResult(attempt.attemptId), medal: run?.medals?.[0] };
    })()`);
    assert.equal(trial?.result?.profileId, profileId, 'Timed story action used a different profile');
    assert.ok(trial.result.facts.timeMs > 0 && trial.result.facts.timeMs < 90000);
    assert.equal(trial.medal?.attemptId, trial.result.attemptId, 'The real finish must earn a medal in the same attempt');
    assert.equal(await evaluate('qaStory.readView().nodeId'), visit.id);

    let failed;
    if (checkLoadFailure) {
      failed = await evaluate(`(() => {
        const { race } = __FORZERO__;
        const attempt = qaStory.start(qaStory.readView().viewId);
        const original = WebGL2RenderingContext.prototype.createBuffer;
        // The source scene can still request a mesh while the trip is pending.
        // Inject the failure into the destination upload, never an unrelated draw.
        globalThis.qaFailedDestination=null;
        WebGL2RenderingContext.prototype.createBuffer = function() {
          if(__FORZERO__.activeCampus!==${JSON.stringify(destination.mapId)}) return original.call(this);
          globalThis.qaFailedDestination=__FORZERO__.activeCampus;
          WebGL2RenderingContext.prototype.createBuffer = original;
          throw Error('Career regression: simulated map upload failure');
        };
        return { attemptId: attempt.attemptId, vehicle: race.rider.vehicle };
      })()`);
      await wait(`__FORZERO__.race.gameplay.getResult(${JSON.stringify(failed.attemptId)})?.status==='failed'`,
        'Failed map upload did not settle story travel');
      assert.equal(await evaluate('qaFailedDestination'),destination.mapId);
      assert.equal(await evaluate(`__FORZERO__.race.gameplay.getResult(${JSON.stringify(failed.attemptId)}).facts.reason`),'map-load-failed');
      assert.deepEqual(await evaluate(`({node:qaStory.readView().nodeId, campus:__FORZERO__.activeCampus,
        phase:__FORZERO__.race.phase, vehicle:__FORZERO__.race.rider.vehicle})`),
        { node: visit.id, campus: home.mapId, phase: 'free', vehicle: failed.vehicle });
    }
    const travel = await evaluate('qaStory.start(qaStory.readView().viewId)');
    assert.equal(travel?.profileId, profileId);
    if (failed) {
      assert.notEqual(travel.attemptId, failed.attemptId);
      const late = await evaluate(`(() => {
        const old = __FORZERO__.race.gameplay.finish(${JSON.stringify(failed.attemptId)}, 'completed', {mapId:${JSON.stringify(destination.mapId)}});
        return {status:old.status, consumed:qaStory.report(old)};
      })()`);
      assert.deepEqual(late, { status: 'failed', consumed: false });
    }
    await wait(`__FORZERO__.activeCampus===${JSON.stringify(destination.mapId)}&&qaStory.readView().finished`, 'Career travel did not finish after arrival');
    assert.equal(await evaluate(`__FORZERO__.race.gameplay.getResult(${JSON.stringify(travel.attemptId)}).facts.mapId`), destination.mapId);
    const runId = await evaluate('qaStory.id');
    await evaluate('qaStory.close()');
    return { runId, trial: trial.result, delivery: delivered, travel, medal: trial.medal };
  }

  const { runId: formalId } = await playStory('personal', 'a', { checkLoadFailure: true });
  const formalBefore = await evaluate(`localStorage.getItem(${JSON.stringify(localCareerKey)})`);
  assert.equal(JSON.parse(formalBefore).runs[formalId].nodeId, 'end');
  await evaluate(`__FORZERO__.race.gameplay.request('travel', {destination:${JSON.stringify(home.mapId)}})`);
  await wait(`__FORZERO__.activeCampus===${JSON.stringify(home.mapId)} && !__FORZERO__.pendingCampus`, 'Return to Hong Kong did not complete');
  const { runId: previewId } = await playStory('rehearsal', 'b');
  assert.equal(await evaluate(`localStorage.getItem(${JSON.stringify(localCareerKey)})`), formalBefore);
  await rpc('Page.reload', {}, sessionId);
  await wait('globalThis.__FORZERO__?.ready === true', 'Reloaded career session did not start');
  for (const [profileId, runId] of [['personal', formalId], ['rehearsal', previewId]]) {
    const recovered = await evaluate(`(() => {
      const runner = __FORZERO__.openCareerPackage(${story}, {profileId:${JSON.stringify(profileId)}, runId:${JSON.stringify(runId)}});
      const view = runner.readView();
      runner.close();
      return view;
    })()`);
    assert.equal(recovered.nodeId, 'end');
    assert.deepEqual(recovered.completedChapters, ['first-ride']);
  }

  const authoredTarget = createMapPackageScene(parseMapPackage(authoredMap)).provider
    .getCourses().find(event=>event.id==='terrace-delivery').gates.at(-1).p;
  const existingFormal = await evaluate(`localStorage.getItem(${JSON.stringify(localCareerKey)})`);
  const click = id => evaluate(`document.getElementById(${JSON.stringify(id)}).click()`);
  const choose = label => evaluate(`[...document.querySelectorAll('#storyActions button')].find(btn=>btn.textContent===${JSON.stringify(label)}).click()`);
  async function upload(id,text) {
    await evaluate(`(() => {
      const input=document.getElementById(${JSON.stringify(id)}), transfer=new DataTransfer();
      transfer.items.add(new File([${JSON.stringify(text)}],'authored.json',{type:'application/json'}));
      input.files=transfer.files; input.dispatchEvent(new Event('change'));
    })()`);
  }
  await evaluate("__FORZERO__.openSettings(); document.getElementById('storyWorkshop').open=true");
  await upload('storyFile',authoredStory);
  await wait("document.getElementById('storyStatus').textContent.includes('缺少地图')",'Story requires the referenced map revision');
  await upload('mapPackageFile',authoredMap);
  await wait("document.getElementById('mapPackageStatus').textContent.includes('已安装')",'Install the authored story map');
  await upload('storyFile',authoredStory);
  await wait("!document.getElementById('storyRehearsal').disabled",'Load external story through the settings file picker');
  await click('storyRehearsal');
  await choose('下一句');
  await choose('用 ¥400 配装跑桥下计时');
  await choose('开始任务');
  await wait("__FORZERO__.activeCampus==='fixture-deck' && !document.getElementById('storyContinue').hidden",'Story travel to the authored map');
  async function tyres(value,frame) {
    await evaluate(`(() => {
      const f=__FORZERO__; f.closeSettings(); f.openSettings('bike');
      f.ui.bikeTyres.value=${JSON.stringify(value)};
      f.ui.bikeFrame.value=${JSON.stringify(frame)};
      f.ui.bikeTyres.dispatchEvent(new Event('change'));
      f.closeSettings();
    })()`);
    await click('storyContinue');
  }
  await tyres('race','aero');
  await choose('开始任务');
  await wait("document.getElementById('storyStatus').textContent.includes('超过剧情任务预算')",'Budget gate blocks an over-budget authored start');
  await tyres('glue','stock');
  await choose('开始任务');
  await wait("document.getElementById('storyStatus').textContent==='配装含任务禁用配件。'",'Budget gate blocks illegal parts under the cap');
  await tyres('stock','stock');
  await choose('开始任务');
  const finish = await evaluate(`(() => {
    const f=__FORZERO__, attempt=f.race.gameplay.active;
    const run=(${driveFixedCourse.toString()})(f.race,f);
    f.updateHud();
    return { profile:attempt.profileId,budget:attempt.snapshot.storyBudget,time:run.time,advice:run.advice };
  })()`);
  assert.equal(finish.profile,'rehearsal');
  assert.equal(finish.budget,400);
  assert.ok(finish.time<19000);
  assert.equal(finish.advice.name,'越野胎');
  assert.match(await evaluate("document.getElementById('reviewAdviceText').textContent"),/越野胎.*180.*400/);
  await click('reviewGarage');
  assert.equal(await evaluate("document.activeElement.id"),'bikeTyres');
  await evaluate('__FORZERO__.closeSettings()');
  await click('storyContinue');
  assert.match(await evaluate("document.getElementById('storyDialogue').textContent"),/十九秒以内/);
  await choose('下一句');
  await choose('开始任务');
  await evaluate(`__FORZERO__.race.rider.position=${JSON.stringify(authoredTarget)}`);
  await wait("!document.getElementById('storyContinue').hidden",'Authored landmark completes the delivery');
  await click('storyContinue');
  await choose('下一句');
  assert.match(await evaluate("document.getElementById('storyDialogue').textContent"),/剧情已完成/);
  assert.equal(await evaluate(`localStorage.getItem(${JSON.stringify(localCareerKey)})`),existingFormal);
  await rpc('Page.reload',{},sessionId);
  await wait('globalThis.__FORZERO__?.ready === true','Reload the imported story');
  await evaluate("__FORZERO__.openSettings(); document.getElementById('storyWorkshop').open=true");
  await wait("!document.getElementById('storyRehearsal').disabled",'Restore the story package from player storage');
  await click('storyRehearsal');
  assert.match(await evaluate("document.getElementById('storyDialogue').textContent"),/剧情已完成/);
  await click('storyFormal');
  assert.match(await evaluate("document.getElementById('storyDialogue').textContent"),/望水亭的灯还没点/);

  // B12: importing a save snapshot refreshes open Story Workshop immediately (and defers across active tasks).
  await evaluate(`(async () => {
    const storyB = JSON.parse(${JSON.stringify(story)});
    storyB.id = 'career-backup-refresh';
    storyB.version = '1.0.1';
    storyB.chapters[0].nodes[0].text = '备份导入后的新对白。';
    await __FORZERO__.applySaveSnapshot({
      format: 'forzero-6-save', version: 1,
      storage: { 'szu-litchi-story-package-v1': JSON.stringify(storyB) }, friends: [],
    }, { preferIncoming: true });
    if (document.getElementById('storyRehearsal').disabled) {
      await new Promise(r => setTimeout(r, 20));
    }
  })()`);
  assert.match(await evaluate("document.getElementById('storyStatus').textContent"), /career-backup-refresh 版本 1\.0\.1/);
  await click('storyRehearsal');
  assert.match(await evaluate("document.getElementById('storyDialogue').textContent"), /备份导入后的新对白/);
  await choose('下一句');
  await choose('下一句');
  await choose('A');
  await choose('下一句');
  await choose('开始任务');
  await wait('Boolean(__FORZERO__.race.gameplay.active)', 'Story task did not become active for deferral check');
  await evaluate(`(async () => {
    await __FORZERO__.applySaveSnapshot({
      format: 'forzero-6-save', version: 1,
      storage: { 'szu-litchi-story-package-v1': ${JSON.stringify(story)} }, friends: [],
    }, { preferIncoming: true });
  })()`);
  assert.match(await evaluate("document.getElementById('storyStatus').textContent"), /剧情任务进行中|career-backup-refresh/);
  await evaluate("__FORZERO__.ui.courierButton.click()");
  await wait("!__FORZERO__.race.gameplay.active && document.getElementById('storyStatus').textContent.includes('1.0.0')",
    'Story Workshop did not refresh after active task exited');

  console.log('Story Workshop UI passed map dependencies, trial budget and illegal parts, timed branching, garage advice, courier completion and separate restored profiles.');

  const assets = await loadStaticAssets(new URL('./', pathToFileURL(join(desktop, 'index.html'))));
  const formalKey = careerSaveKey;
  const previewKey = `szu-litchi-profile-1:rehearsal:${careerSaveKey}`;
  const marker = 'szu-litchi-qa-profile-baseline';
  for (const order of [['personal', 'rehearsal'], ['rehearsal', 'personal']]) {
    const saveDir = await mkdtemp(join(tmpdir(), 'forzero-career-save-'));
    const instanceId = createHash('sha256').update(saveDir).digest('hex');
    const saveFile = join(saveDir, 'player-data.json');
    const runIds = {};
    let preview, quick;
    let shell;
    async function openDesktop() {
      shell = createAppShell({ assets, saveDir, instanceId, bootTimeoutMs: 0, idleMs: 0 });
      shell.server.listen(0, '127.0.0.1');
      await once(shell.server, 'listening');
      const origin = `http://127.0.0.1:${shell.server.address().port}`;
      await rpc('Page.navigate', { url: origin }, sessionId);
      const markerKey = installStoragePrefix('desktop-6-' + instanceId) + marker;
      await wait(`globalThis.__FORZERO__?.ready && localStorage.getItem(${JSON.stringify(markerKey)})==='hydrated'`, 'Desktop profile did not hydrate');
      return origin;
    }
    try {
      await writeFile(saveFile, JSON.stringify({ format: 'forzero-6-save', version: 1, storage: { [marker]: 'hydrated' }, friends: [] }));
      const origin = await openDesktop();
      await evaluate(`(() => {
        globalThis.qaPending = [];
        const nativeFetch = fetch;
        const blocked = new Promise(resolve => { globalThis.qaReleasePending = resolve; });
        globalThis.fetch = async (input, options) => {
          if (input === '/app/save' && options?.method === 'POST') return new Response('{}', {status:500});
          if (input !== '/app/save/pending' || options?.method !== 'POST') return nativeFetch(input, options);
          const keys = Object.keys(JSON.parse(options.body).storage);
          qaPending.push(keys);
          const response = await nativeFetch(input, options);
          if (qaPending.length === 1) await blocked;
          return response;
        };
      })()`);
      for (const [index, profileId] of order.entries()) {
        if (profileId === 'personal') {
          runIds.personal = await evaluate(`(() => {
            const holder = __FORZERO__.openCareerPackage(${story});
            holder.advance(holder.readView().viewId);
            holder.close();
            return holder.id;
          })()`);
        } else {
          quick = await evaluate(`(() => {
            const quick = __FORZERO__.openCareerPackage(${story}, {profileId:'rehearsal'});
            const view = () => quick.readView().viewId;
            quick.advance(view()); quick.advance(view()); quick.choose(view(), 'a'); quick.advance(view());
            quick.simulate(quick.preview(view()).attemptId, 'completed', {landmarkId:${JSON.stringify(landmarkId)}, timeMs:21000});
            quick.simulate(quick.preview(view()).attemptId, 'completed', {timeMs:90000});
            const visit = quick.preview(view());
            quick.simulate(visit.attemptId, 'completed', {mapId:${JSON.stringify(destination.mapId)}});
            const { finished } = quick.readView();
            quick.close();
            return { runId: quick.id, attemptId: visit.attemptId, finished };
          })()`);
          assert.equal(quick.finished, true);
          preview = await playStory('rehearsal', 'b');
          runIds.rehearsal = preview.runId;
          await evaluate(`qaStory.report(__FORZERO__.race.gameplay.getResult(${JSON.stringify(preview.travel.attemptId)}))`);
        }
        if (index === 0) await wait('qaPending.length===1', 'First profile did not start a pending write');
      }
      await evaluate('qaReleasePending()');
      const until = Date.now() + 15_000;
      let held;
      for (;;) {
        held = await fetch(`${origin}/app/save`).then(response => response.json());
        if (held.pendingKeys?.includes(formalKey) && held.pendingKeys.includes(previewKey)) break;
        if (Date.now() > until) throw new Error('Both origin profiles did not reach the launcher journal');
        await delay(100);
      }
      const batches = await evaluate('qaPending');
      assert.equal(gameplaySaveKeyOwner(batches[0][0]).profileId, order[0]);
      for (const batch of batches) assert.equal(new Set(batch.map(key => gameplaySaveKeyOwner(key)?.profileId)).size, 1);
      function verifyIsolatedProfiles(storage) {
        const formal = JSON.parse(storage[formalKey]);
        const rehearsal = JSON.parse(storage[previewKey]);
        assert.equal(formal.runs[runIds.personal].nodeId, 'reply');
        assert.deepEqual(formal.receipts, {});
        assert.equal(storage[COURIER_KEY], undefined);
        assert.ok(!Object.keys(storage).some(key => key.startsWith('checkpoints:')));
        assert.equal(rehearsal.runs[runIds.rehearsal].nodeId, 'end');
        assert.equal(rehearsal.runs[quick.runId].nodeId, 'end');
        const receipts = Object.values(rehearsal.receipts);
        assert.equal(receipts.length, 3);
        assert.deepEqual(receipts.filter(receipt => receipt.rewardId === 'chapter').map(receipt => receipt.attemptId), [null]);
        assert.deepEqual(receipts.filter(receipt => receipt.rewardId === 'visit').map(receipt => receipt.attemptId).sort(),
          [quick.attemptId, preview.travel.attemptId].sort());
        const isolated = Object.entries(storage).map(([key, value]) => [gameplaySaveKeyOwner(key), value])
          .filter(([owner]) => owner?.profileId === 'rehearsal');
        const progress = JSON.parse(isolated.find(([owner]) => owner.key === COURIER_KEY)?.[1] ?? 'null');
        assert.ok(progress?.discovered[home.mapId].includes(preview.delivery.facts.landmarkId));
        const bestRecords = isolated.filter(([owner]) => owner.key.startsWith('checkpoints:'))
          .map(([, value]) => JSON.parse(value));
        assert.equal(bestRecords.length, 1);
        assert.equal(bestRecords[0].score.attemptId, preview.trial.attemptId);
        assert.equal(bestRecords[0].time, preview.trial.facts.timeMs);
        assert.deepEqual(bestRecords[0].medals, [preview.medal]);
      }
      verifyIsolatedProfiles(held.data.storage);
      const canonical = JSON.parse(await readFile(saveFile, 'utf8'));
      assert.equal(canonical.storage[formalKey], undefined);
      assert.equal(canonical.storage[previewKey], undefined);

      await rpc('Page.navigate', { url: 'about:blank' }, sessionId);
      await shell.shutdown();
      const reopened = await openDesktop();
      for (const profileId of order) {
        const view = await evaluate(`(() => {
          const runner = __FORZERO__.openCareerPackage(${story}, {profileId:${JSON.stringify(profileId)}, runId:${JSON.stringify(runIds[profileId])}});
          const view = runner.readView();
          runner.close();
          return view;
        })()`);
        assert.equal(view.nodeId, profileId === 'personal' ? 'reply' : 'end');
      }
      const recovered = await evaluate('__FORZERO__.buildSaveSnapshot()');
      verifyIsolatedProfiles(recovered.storage);
      // Let the reopened client finish committing its recovered journal before closing the launcher.
      const deadline = Date.now() + 15_000;
      for (;;) {
        const state = await fetch(`${reopened}/app/save`).then(response => response.json());
        if (state.pendingRevision === null) {
          const committed = JSON.parse(await readFile(saveFile, 'utf8'));
          verifyIsolatedProfiles(committed.storage);
          break;
        }
        assert.ok(Date.now() < deadline, 'Recovered profiles were not committed to the desktop save');
        await delay(100);
      }
      await rpc('Page.navigate', { url:'about:blank' }, sessionId);
      await wait("document.URL==='about:blank'", 'The recovered client did not close');
    } finally {
      await shell?.shutdown();
      await rm(saveDir, { recursive: true, force: true });
    }
  }
  console.log('Desktop launcher retained formal progress and rehearsal-only medal, best, discovery and rewards in both write orders across a restart.');
  console.log('Career browser accepted standalone and story delivery, timed finish, cross-map travel and two-profile continuation.');
} finally {
  await browser.close();
}
