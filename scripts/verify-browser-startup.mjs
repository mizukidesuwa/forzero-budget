import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { openTestBrowser } from './browser-runner.mjs';
import { installStoragePrefix } from '../src/core/browser-storage.js';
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
    assert.deepEqual(await evaluate('[__FORZERO__.activeCampus,__FORZERO__.preferences.weather,document.querySelector("meta[name=forzero-platform]").content]'),
      ['tai-tam-tuk', 'cycle', entry.layout + '-6'], '6.0 starts in Hong Kong under the dynamic climate');
    assert.ok(await evaluate('document.querySelector("canvas").width > 0'));
    // Check the packaged HUD and the hidden full map before the first trip.
    // Inspect markup as well as visible text to catch hidden links.
    const panels = await evaluate(`['.route-hud', '.map-side'].map(selector => {
      const panel = document.querySelector(selector);
      return [panel.textContent, ...Array.from(panel.querySelectorAll('[href], [aria-label], [title]'),
        el => [el.getAttribute('href'),el.getAttribute('aria-label'),el.title].join(' '))].join(' ');
    })`);
    for (const panel of panels) assert.doesNotMatch(panel, /openstreetmap|odbl|mapzen terrain tiles|地形参考/i);
    assert.equal(await evaluate('document.querySelector(".yuehai-credit") === null'), true);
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
        text('#budgetChallengeVehicle [value=chair]'),
        ...['day','cloudy','overcast','rain','heavy','cycle'].map(id=>text('#budgetChallengeWeather [value='+id+']')),
        ...[360,720,1110,1320].map(minute=>text('#skyControls [data-minute="'+minute+'"]'))];
    })()`);
    assert.deepEqual(await language('zh-CN'), ['手机 (T)', '收起', '退出剧情', '剧情', '开启剧情', '剧情工坊', '轮椅',
      '晴天', '多云', '阴天', '小雨', '大雨', '动态晴雨', '清晨', '正午', '黄昏', '深夜']);
    assert.deepEqual(await language('en'), ['Phone (T)', 'Close', 'Exit Story', 'Story', 'Start story', 'Story Workshop', 'Wheelchair',
      'Clear', 'Partly cloudy', 'Overcast', 'Light rain', 'Heavy rain', 'Dynamic weather', 'Dawn', 'Noon', 'Sunset', 'Night']);
    assert.equal(await evaluate('document.documentElement.lang'), 'en');
    await evaluate('__FORZERO__.closeSettings()');
    if (entry.layout === 'mobile') {
      assert.equal(await evaluate('navigator.maxTouchPoints'), 2);
      const stick = await evaluate(`(() => {
        const area = document.querySelector('.touch-stick');
        const {x,y,width,height} = area.getBoundingClientRect();
        return {x:x+width/2, y:y+height/2, width, height};
      })()`);
      assert.ok(stick.width > 0 && stick.height > 0, 'A fresh touch profile must show the stick');
      const move = (type, dy) => rpc('Input.dispatchTouchEvent', {
        type, touchPoints: [{ x:stick.x, y:stick.y+dy, id:1 }],
      }, sessionId);
      await move('touchStart',0);
      assert.deepEqual(await evaluate('(() => { const d=__FORZERO__.updateDrive(); return [d.gas,d.brake,d.steering,d.sprint]; })()'),
        [false,false,0,false], 'Placing a thumb must not change direction or speed');
      await move('touchMove',-40);
      assert.deepEqual(await evaluate('(() => { const d=__FORZERO__.updateDrive(); return [d.gasPressure,d.brake,d.steering,d.sprint]; })()'),
        [1,false,0,false], 'Pushing up must accelerate straight ahead');
      await rpc('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] }, sessionId);
      assert.equal(await evaluate('__FORZERO__.updateDrive().gas'),false,'Touch stick must release');
      const toggleStick = () => evaluate(`(() => {
        const f=__FORZERO__;
        f.openSettings('display');
        f.ui.settingsTouchStick.click();
        f.closeSettings();
        return f.preferences.touchStick;
      })()`);
      assert.equal(await toggleStick(),false);
      const pad = await evaluate('(() => { const button = document.querySelector("[data-drive=gas]"); const edge = button.getBoundingClientRect(); return {x: edge.x + edge.width/2, y: edge.y + edge.height/2, label: button.textContent}; })()');
      assert.equal(pad.label, 'Accelerate');
      await rpc('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pad.x, y: pad.y }] }, sessionId);
      assert.equal(await evaluate('__FORZERO__.updateDrive().gas'), true, 'Touch throttle must respond');
      await rpc('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }, sessionId);
      assert.equal(await evaluate('__FORZERO__.updateDrive().gas'),false,'Classic throttle must release before switching back');
      assert.equal(await toggleStick(),true);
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
        const key=${JSON.stringify(installStoragePrefix(entry.layout + '-6'))}+__FORZERO__.PREF_KEY;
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
