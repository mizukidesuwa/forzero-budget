import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { installStoragePrefix } from '../../src/core/browser-storage.js';

function traceQualityEffects() {
  const gl = globalThis.WebGL2RenderingContext.prototype;
  const shaders = new WeakMap(), programs = new WeakMap(), attachments = new WeakMap(), targets = new Set();
  const drawBuffers = new WeakMap();
  const counts = { ssao: 0, bloom: 0 };
  let current, framebuffer, shadowSize, farSize;
  let upscale = null;
  const hook = (method, inspect) => {
    const original = gl[method];
    gl[method] = function (...args) {
      if (this.canvas.id === 'world') inspect(this, ...args);
      return original.apply(this, args);
    };
  };
  hook('shaderSource', (_, shader, source) => {
    // One fullscreen invocation may output both filters, each to its own attachment.
    const outputs = [];
    // Both occlusion passes define this filter. Native tone mapping also reads depth for distant softness.
    if (source.includes('sampler2D uDepth;') && source.includes('vec2 uClip;') && source.includes('vec4 occlusion()')) outputs.push('ssao');
    if (source.includes('sampler2D uSource;') && (source.includes('vec3 uParams;') || source.includes('sampler2D uDetail;'))) {
      outputs.push('bloom');
    }
    if (outputs.length) shaders.set(shader, outputs);
  });
  hook('attachShader', (_, program, shader) => {
    if (shaders.has(shader)) programs.set(program, shaders.get(shader));
  });
  hook('useProgram', (_, program) => { current = programs.get(program); });
  hook('bindFramebuffer', (context, target, value) => {
    if (target !== context.READ_FRAMEBUFFER) framebuffer = value;
  });
  // Automatic touch relief can present a smaller scene into the same canvas allocation.
  hook('blitFramebuffer', (context, x, y, right, bottom, dx, dy, endX, endY, mask, filter) => {
    if (!framebuffer && filter === context.LINEAR && (mask & context.COLOR_BUFFER_BIT)) {
      upscale = [x, y, right, bottom, dx, dy, endX, endY];
    }
  });
  hook('framebufferTexture2D', (context, _, attachment, _textureTarget, texture) => {
    if (!framebuffer || (attachment !== context.COLOR_ATTACHMENT0 && attachment !== context.COLOR_ATTACHMENT1)) return;
    if (!attachments.has(framebuffer)) attachments.set(framebuffer, []);
    attachments.get(framebuffer)[attachment - context.COLOR_ATTACHMENT0] = texture;
  });
  hook('drawBuffers', (_, buffers) => {
    if (framebuffer) drawBuffers.set(framebuffer, Array.from(buffers));
  });
  hook('drawArrays', context => {
    if (!framebuffer) upscale = null;
    if (!current) return;
    const enabled = drawBuffers.get(framebuffer) ?? [context.COLOR_ATTACHMENT0];
    const textures = attachments.get(framebuffer);
    for (let i = 0; i < current.length; i++) {
      if (enabled[i] !== context.COLOR_ATTACHMENT0 + i || !textures?.[i]) continue;
      counts[current[i]]++;
      targets.add(textures[i]);
    }
  });
  hook('deleteTexture', (_, texture) => { targets.delete(texture); });
  hook('texImage2D', (context, _target, _level, format, width, height) => {
    if (width === height && format === context.DEPTH_COMPONENT24 && [384, 640, 1024, 1792].includes(width)) shadowSize = width;
    if (width === height && format === context.DEPTH_COMPONENT24 && [896, 1536, 2048].includes(width)) farSize = width;
  });
  globalThis.qualityTrace = {
    upscale: () => upscale,
    reset() { counts.ssao = counts.bloom = 0; },
    read() { return { ...counts, targets: targets.size, shadowSize, farSize }; },
  };
}

// Exercise the actual GPU path without turning machine performance into a CI gate.
async function simulateTouchOverload() {
  const f = globalThis.__FORZERO__;
  const gl = f.canvas.getContext('webgl2');
  const raf = globalThis.requestAnimationFrame;
  const blit = gl.blitFramebuffer;
  const draws = [];
  let offset = 0;
  const size = () => [gl.drawingBufferWidth, gl.drawingBufferHeight];
  const pixel = new Uint8Array(4);
  try {
    f.closeSettings();
    f.race.freeRide();
    f.preferences.weather = 'rain';
    f.setActiveWeather('rain');
    for (let i = 0; i < 4; i++) await new Promise(raf);
    const initial = size();
    gl.blitFramebuffer = function (...args) {
      const result = blit.apply(this, args);
      if (args[9] === gl.LINEAR && args[2] < args[6]) {
        draws.push([args[2], args[3], args[6], args[7]]);
        if (draws.length === 1) {
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
          gl.readPixels(args[6] >> 1, args[7] >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        }
      }
      return result;
    };
    globalThis.requestAnimationFrame = callback => raf(now => callback(now + offset));
    for (let i = 0; i < 9; i++) {
      offset += 125;
      await new Promise(raf);
    }
    const status = f.ui.settingsStatus.textContent;
    const reduced = f.ui.weatherOverlay.style.visibility === 'hidden';
    const count = draws.length;
    f.preferences.aa = 'off';
    for (let i = 0; i < 3; i++) await new Promise(raf);
    const restored = draws.length === count && f.ui.weatherOverlay.style.visibility !== 'hidden' &&
      f.ui.settingsStatus.textContent.startsWith(initial.join(' × '));
    return { initial, final: size(), draws, pixel: [...pixel], status, reduced, restored, error: gl.getError() };
  } finally {
    globalThis.requestAnimationFrame = raf;
    delete gl.blitFramebuffer;
  }
}

export async function verifyDisplaySettings(rpc, desktopFile, mobileFile, part) {
  const results = [];
  for (const mobile of part ? [part === 'display-mobile'] : [false, true]) {
    const { browserContextId } = await rpc('Target.createBrowserContext', {});
    try {
      const { targetId } = await rpc('Target.createTarget', { url: 'about:blank', browserContextId });
      const { sessionId } = await rpc('Target.attachToTarget', { targetId, flatten: true });
      const send = (method, params = {}) => rpc(method, params, sessionId);
      const evaluate = async expression => {
        const response = await send('Runtime.evaluate', { expression, userGesture: true, returnByValue: true, awaitPromise: true });
        if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
        return response.result.value;
      };
      const waitForGame = async previous => {
        const limit = Date.now() + 45000;
        while (!await evaluate(`!!globalThis.__FORZERO__?.ready && performance.timeOrigin !== ${previous}`)) {
          if (Date.now() > limit) throw Error('Display test page did not initialize');
          await delay(100);
        }
      };
      const metrics = (width, height) => send('Emulation.setDeviceMetricsOverride', {
        width, height, screenWidth: width, screenHeight: height, deviceScaleFactor: mobile ? 2.75 : 1, mobile,
      });
      const change = (control, value) => evaluate(`(() => {
        const el = __FORZERO__.ui[${JSON.stringify(control)}];
        el.value = ${JSON.stringify(value)};
        el.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      const sample = async (mode, edge, deviceLimit = Infinity) => {
        const result = await evaluate(`(async () => {
          const { canvas, stage, ui, preferences } = __FORZERO__;
          for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
          const gl = canvas.getContext('webgl2'), w = stage.clientWidth, h = stage.clientHeight;
          const option = ui.fixedResolution.selectedOptions[0];
          return { stage: [w,h], upscale: qualityTrace.upscale(), actual: [gl.drawingBufferWidth,gl.drawingBufferHeight], dpr: devicePixelRatio,
            mode: preferences.resolution, edge: preferences.fixedShortEdge, status: ui.settingsStatus.textContent,
            label: option?.textContent, showSizes: !ui.fixedResolutionRow.hidden, limited: !ui.resolutionLimit.hidden,
            modes: [...ui.settingsResolution.options].filter(o => !o.disabled && !o.hidden).map(o => o.value),
            visible: ui.settingsDialog.open && !ui.displaySettings.hidden, aa: preferences.aa, error: gl.getError() };
        })()`);
        const [w,h] = result.stage;
        assert.equal(result.mode, mode);
        assert.equal(result.visible, true);
        assert.equal(result.showSizes, mode === 'fixed');
        assert.equal(result.error, 0);
        let presented = result.actual;
        if (result.upscale) {
          assert.ok(mobile && mode === 'auto' && result.aa === 'auto', 'Only touch auto mode may upscale');
          presented = result.actual.map(side => Math.round(side / 2));
          assert.deepEqual(result.upscale, [0, 0, ...presented, 0, 0, ...result.actual]);
        }
        assert.ok(result.status.startsWith(presented.join(' × ') + ' '), result.status);
        const legacy = mode === 'sharp' || mode === 'fast';
        assert.deepEqual(result.modes, ['auto', 'native', 'fixed', ...(legacy ? [mode] : [])]);
        if (mode !== 'auto') {
          const ratio = mode === 'native' ? result.dpr : mode === 'fixed' ? edge / Math.min(w,h) :
            Math.min(Math.min(result.dpr, 1.6) * (mode === 'sharp' ? 1.25 : .75),
              Math.sqrt((mode === 'sharp' ? 2580000 : 930000) / (w*h)));
          const effective = Math.min(ratio, deviceLimit / w, deviceLimit / h);
          assert.equal(result.limited, ratio > effective);
          assert.deepEqual(result.actual, [Math.round(w*effective), Math.round(h*effective)]);
          if (mode === 'fixed') {
            assert.equal(result.edge, edge);
            assert.equal(result.label, result.actual.join(' × '));
          }
        }
        results.push({ device: mobile ? 'phone' : 'desktop', mode, edge, stage: result.stage, actual: result.actual });
        return result;
      };
      const reload = async () => {
        const previous = await evaluate('performance.timeOrigin');
        await send('Page.reload');
        await waitForGame(previous);
        await evaluate('__FORZERO__.openSettings()');
      };
      await send('Page.enable');
      await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${traceQualityEffects.toString()})()` });
      await metrics(mobile ? 412 : 1920, mobile ? 820 : 1080);
      await send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
      await send('Page.navigate', { url: pathToFileURL(mobile ? mobileFile : desktopFile).href });
      await waitForGame(0);
      await evaluate('__FORZERO__.openSettings()');
      await sample('auto');
      assert.equal(await evaluate("document.getElementById('frameLimitRow').hidden"), !mobile);
      if (mobile) {
        assert.equal(await evaluate('__FORZERO__.preferences.frameLimit'),'auto');
        for (const limit of ['60','unlimited','30']) {
          await change('settingsFrameLimit',limit);
          assert.equal(await evaluate('__FORZERO__.preferences.frameLimit'),limit);
        }
        await reload();
        assert.equal(await evaluate('__FORZERO__.ui.settingsFrameLimit.value'),'30');
        await change('settingsFrameLimit','auto');
      }
      const old = mobile ? 'fast' : 'sharp';
      const prefKey = installStoragePrefix(mobile ? 'mobile-6' : 'desktop-6') + await evaluate('__FORZERO__.PREF_KEY');
      await evaluate(`localStorage.setItem(${JSON.stringify(prefKey)}, JSON.stringify({resolution:'${old}',aa:'fxaa',soundVolume:37}))`);
      await reload();
      assert.equal((await sample(old)).aa, 'fxaa');
      assert.equal(await evaluate('__FORZERO__.ui.settingsGraphicsQuality.value'), 'standard');
      const sampleQuality = async quality => {
        await evaluate('qualityTrace.reset()');
        await change('settingsGraphicsQuality', quality);
        await sample(old);
        assert.equal(await evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(prefKey)})).graphicsQuality`), quality);
        return evaluate('qualityTrace.read()');
      };
      const clear = await sampleQuality('clear');
      assert.ok(clear.ssao >= 2 && clear.bloom >= 3 && clear.targets >= 5 && clear.shadowSize === 1792 && clear.farSize === 2048, JSON.stringify(clear));
      const economy = await sampleQuality('economy');
      assert.deepEqual(economy, { ssao: 0, bloom: 0, targets: 0, shadowSize: 384, farSize: 896 });
      await reload();
      assert.equal(await evaluate('__FORZERO__.ui.settingsGraphicsQuality.value'), 'economy');
      assert.deepEqual(await evaluate('qualityTrace.read()'), economy);
      const restored = await sampleQuality('clear');
      assert.ok(restored.ssao >= 2 && restored.bloom >= 3 && restored.targets === clear.targets && restored.shadowSize === clear.shadowSize && restored.farSize === clear.farSize,
        JSON.stringify(restored));
      const standard = await sampleQuality('standard');
      assert.ok([640,1024].includes(standard.shadowSize) && standard.farSize === 1536, JSON.stringify(standard));
      await change('settingsLanguage', 'en');
      assert.equal(await evaluate('__FORZERO__.ui.settingsResolution.selectedOptions[0].textContent.includes("Previous")'), true);
      await change('settingsAA', 'off');
      await reload();
      assert.equal((await sample(old)).aa, 'off');
      assert.equal(await evaluate('__FORZERO__.preferences.soundVolume'), 37);
      await evaluate('__FORZERO__.closeSettings(); __FORZERO__.ui.expand.click()');
      await evaluate('__FORZERO__.openSettings()');
      await change('settingsResolution', 'native');
      await sample('native');
      await change('settingsResolution', 'fixed');
      for (const edge of [540,720,900,1080,1440]) {
        await change('fixedResolution', String(edge));
        await sample('fixed', edge);
      }
      await reload();
      await sample('fixed', 1440);
      await metrics(mobile ? 820 : 1280, mobile ? 412 : 720);
      await sample('fixed', 1440);
      await evaluate('__FORZERO__.closeSettings(); __FORZERO__.ui.expand.click()');
      await evaluate('__FORZERO__.openSettings()');
      await change('settingsResolution', 'native');
      const resized = await sample('native');
      assert.deepEqual(resized.stage, mobile ? [820,412] : [1280,720]);
      await change('settingsResolution', 'auto');
      await reload();
      await sample('auto');
      if (mobile) {
        await change('settingsAA', 'auto');
        const relief = await evaluate(`(${simulateTouchOverload.toString()})()`);
        assert.equal(relief.error, 0);
        assert.ok(relief.reduced && relief.restored, JSON.stringify(relief));
        assert.deepEqual(relief.final, relief.initial, 'Relief must keep the entire canvas allocation');
        assert.ok(relief.draws.length >= 3 && relief.pixel.slice(0, 3).some(Boolean), JSON.stringify(relief));
        const inner = relief.initial.map(side => Math.round(side / 2));
        for (const draw of relief.draws) assert.deepEqual(draw, [...inner, ...relief.initial]);
        assert.ok(relief.status.startsWith(inner.join(' × ')), relief.status);
        // Exercise the device-limit notice with a smaller reported GPU viewport.
        await send('Page.addScriptToEvaluateOnNewDocument', { source: `{
          const query = WebGL2RenderingContext.prototype.getParameter;
          WebGL2RenderingContext.prototype.getParameter = function (name) {
            if (name === this.MAX_VIEWPORT_DIMS) return new Int32Array([800,800]);
            return query.call(this, name);
          };
        }` });
        await reload();
        await change('settingsResolution', 'native');
        await sample('native', undefined, 800);
      }
    } finally {
      await rpc('Target.disposeBrowserContext', { browserContextId });
    }
  }
  console.log(part ?? 'Desktop and offline mobile', 'graphics presets, post-process draws and texture release, five sizes, resize, legacy settings and persistence passed.');
  return results;
}
