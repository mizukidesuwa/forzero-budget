import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { openTestBrowser } from './browser-runner.mjs';
import { checkBuildFile, readBuildManifest } from './build-manifest.mjs';

const buildDir = resolve(process.env.FORZERO_BUILD_DIR ?? 'dist-v2');
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const { mobile } = readBuildManifest(buildDir, pkg);
checkBuildFile(buildDir, mobile);
const { rpc, close } = await openTestBrowser();

try {
  for (const entry of [
    { layout: 'desktop', file: resolve(process.env.FORZERO_RELEASE_DIR ?? resolve(buildDir, 'desktop'), 'index.html') },
    { layout: 'mobile', file: resolve(buildDir, mobile.file) },
  ]) {
    const { targetId } = await rpc('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await rpc('Target.attachToTarget', { targetId, flatten: true });
    await rpc('Page.enable', {}, sessionId);
    await rpc('Page.addScriptToEvaluateOnNewDocument', { source: [
      'globalThis.qaStartupErrors = [];',
      'addEventListener("error", e => qaStartupErrors.push(e.message));',
      'addEventListener("unhandledrejection", e => qaStartupErrors.push(String(e.reason)));',
    ].join('\n') }, sessionId);
    if (entry.layout === 'mobile') {
      await rpc('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
      await rpc('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 }, sessionId);
    }
    const nav = await rpc('Page.navigate', { url: pathToFileURL(entry.file).href }, sessionId);
    assert.ok(!nav.errorText, nav.errorText);
    const evaluate = async expression => {
      const result = await rpc('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    };
    const until = Date.now() + 25_000;
    while (await evaluate('globalThis.__FORZERO__?.ready') !== true) {
      assert.ok(Date.now() < until, entry.layout + ' did not start');
      await delay(100);
    }
    assert.equal(await evaluate('Boolean(__FORZERO__.race?.event && __FORZERO__.ui.startTrial)'), true);
    assert.ok(await evaluate('document.querySelector("canvas").width > 0'));
    await evaluate('__FORZERO__.openSettings()');
    assert.deepEqual(await evaluate('[__FORZERO__.preferences.collision,__FORZERO__.ui.settingsCollision.checked,document.getElementById("onlineCollision").checked]'),
      [true,true,true], 'Fresh solo and room controls start with vehicle collisions enabled');
    const language = code => evaluate(`(() => {
      const input = __FORZERO__.ui.settingsLanguage;
      input.value = ${JSON.stringify(code)};
      input.dispatchEvent(new Event("change"));
      const text = selector => document.querySelector(selector).textContent;
      return [document.querySelector('#phoneToggle').getAttribute('aria-label'), text('#phoneClose'), text('#schoolExit'),
        text('#rcNav-story span'), text('#schoolStart'), text('#rcStoryWorkshop'),
        text('#budgetChallengeVehicle [value=chair]'), text('#budgetChallengeWeather [value=day]'),
        text('#budgetChallengeWeather [value=sunset]')];
    })()`);
    assert.deepEqual(await language('zh-CN'), ['手机 (T)', '收起', '退出剧情', '剧情', '开启剧情', '剧情工坊', '轮椅', '晴天', '黄昏']);
    assert.deepEqual(await language('en'), ['Phone (T)', 'Close', 'Exit Story', 'Story', 'Start story', 'Story Workshop', 'Wheelchair', 'Clear', 'Sunset']);
    assert.equal(await evaluate('document.documentElement.lang'), 'en');
    await evaluate('__FORZERO__.closeSettings()');
    if (entry.layout === 'mobile') {
      assert.equal(await evaluate('navigator.maxTouchPoints'), 2);
      const pad = await evaluate('(() => { const button = document.querySelector("[data-drive=gas]"); const edge = button.getBoundingClientRect(); return {x: edge.x + edge.width/2, y: edge.y + edge.height/2, label: button.textContent}; })()');
      assert.equal(pad.label, 'Accelerate');
      await rpc('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pad.x, y: pad.y }] }, sessionId);
      assert.equal(await evaluate('__FORZERO__.updateDrive().gas'), true, 'Touch throttle must respond');
      await rpc('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }, sessionId);
    } else {
      const key = { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 };
      await rpc('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key }, sessionId);
      assert.equal(await evaluate('__FORZERO__.updateDrive().gas'), true, 'Keyboard throttle must respond');
      await rpc('Input.dispatchKeyEvent', { type: 'keyUp', ...key }, sessionId);
    }
    assert.equal(await evaluate('__FORZERO__.updateDrive().gas'), false, 'Throttle must release');
    await evaluate('__FORZERO__.ui.startTrial.click()');
    assert.equal(await evaluate('["count", "race"].includes(__FORZERO__.race.phase)'), true);
    assert.deepEqual(await evaluate('qaStartupErrors'), [], entry.layout + ' startup errors');
    await evaluate(`(() => {
      const f = __FORZERO__, u=f.ui;
      u.exitActivity.click();
      f.openSettings();
      u.settingsCollision.checked=false;
      u.settingsCollision.dispatchEvent(new Event('change'));
      f.closeSettings();
    })()`);
    for (const expected of [false,true]) {
      await evaluate(`(() => {
        const key=__FORZERO__.PREF_KEY;
        if (${expected}) {
          const prefs=JSON.parse(localStorage.getItem(key));
          delete prefs.collision;
          localStorage.setItem(key,JSON.stringify(prefs));
        }
        globalThis.awaitingReload=true;
      })()`);
      await rpc('Page.reload', {}, sessionId);
      const deadline=Date.now()+25000;
      while(!await evaluate('!globalThis.awaitingReload && !!globalThis.__FORZERO__?.ready')) {
        assert.ok(Date.now()<deadline,'Collision preference reload timed out');
        await delay(100);
      }
      await evaluate('__FORZERO__.openSettings()');
      assert.deepEqual(await evaluate('[__FORZERO__.preferences.collision,__FORZERO__.ui.settingsCollision.checked,qaStartupErrors]'),
        [expected,expected,[]],'Explicit off must survive and missing collision preference must default on');
    }
    await rpc('Target.closeTarget', { targetId });
    console.log(entry.layout + ' startup rendered a scene, opened settings and entered the race countdown.');
  }
} finally {
  await close();
}
