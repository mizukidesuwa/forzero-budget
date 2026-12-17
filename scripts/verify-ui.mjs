import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { openTestBrowser } from './browser-runner.mjs';
import { readBuildManifest } from './build-manifest.mjs';
import { skinReferences } from './fixtures/rider-skin-reference.mjs';

const root = resolve(process.env.FORZERO_BUILD_DIR || 'dist-v2');
const desktop = resolve(process.env.FORZERO_RELEASE_DIR || join(root, 'desktop'), 'index.html');
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const mobile = resolve(process.env.FORZERO_MOBILE_HTML || join(root, readBuildManifest(root, pkg).mobile.file));
const output = process.argv.includes('--screenshots') && join(root, 'ui-screenshots');
if (output) await mkdir(output, { recursive:true });

const { rpc, close } = await openTestBrowser();
try {
  const { browserContextId } = await rpc('Target.createBrowserContext', { disposeOnDetach:true });
  const { targetId } = await rpc('Target.createTarget', { url:'about:blank', browserContextId });
  const { sessionId } = await rpc('Target.attachToTarget', { targetId, flatten:true });
  const send = (method, args = {}) => rpc(method, args, sessionId);
  async function evaluate(expression) {
    const result = await send('Runtime.evaluate', { expression, awaitPromise:true, returnByValue:true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  }
  async function wait(expression, label) {
    const deadline = Date.now() + 45000;
    while (!await evaluate(expression)) {
      if (Date.now() > deadline) throw Error(label);
      await delay(80);
    }
  }
  async function size(width, height, touch = false) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor:1, mobile:touch });
    await send('Emulation.setTouchEmulationEnabled', { enabled:touch, maxTouchPoints:2 });
    await evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
  }
  async function capture(file) {
    if (!output) return;
    const { data } = await send('Page.captureScreenshot', { format:'png' });
    await writeFile(join(output, file + '.png'), Buffer.from(data, 'base64'));
  }
  async function interfaceSetting(expression) {
    await evaluate(`(() => {
      f.openSettings();
      document.querySelector('[aria-controls=settingsInterface]').click();
      if (!u.settingsDialog.open || q('settingsInterface').hidden || !fits()) throw Error('Interface settings unavailable');
      ${expression};
      click('settingsContinue');
    })()`);
    await wait('!u.settingsDialog.open','Settings did not close');
  }
  async function hudDetail(label, racing=false) {
    assert.deepEqual(await evaluate(`[q('settingsHudDetail').tagName,q('settingsHudDetail').value,f.stage.dataset.hudDetail]`),
      ['SELECT','auto','auto'],label+' initial HUD detail');
    const scale = await evaluate("getComputedStyle(document.querySelector('.speedometer')).scale");
    for (const level of ['detailed','compact','auto']) {
      await interfaceSetting("change('settingsHudDetail','"+level+"')");
      assert.deepEqual(await evaluate(`[f.stage.dataset.hudDetail,q('settingsHudDetail').value,visible('#velocity'),
        getComputedStyle(document.querySelector('.speedometer')).scale]`),[level,level,true,scale],label+' detail independent of HUD scale');
      assert.equal(await evaluate("visible('.axle-load')"),level==='detailed',label+' wheel loads only in detailed mode');
      if (level!=='auto') {
        const details = await evaluate("['.axle-load','.road-climate','#gripValue','#sprintValue'].map(visible)");
        assert.deepEqual(details,Array(4).fill(level==='detailed'),label+' '+level+' ride information');
        if (racing) assert.ok(await evaluate("visible('#clock') && visible('#checkpointCount')"), 'Race progress remains available');
        await capture('hud-'+label+'-'+level);
      }
    }
  }
  async function swapHands(stick) {
    assert.deepEqual(await evaluate("[q('settingsTouchStick').checked,q('settingsSwapHands').checked]"),[stick,false]);
    for (const swapped of [false,true]) {
      if (swapped) await interfaceSetting("click('settingsSwapHands')");
      const geometry = await evaluate(`(() => {
        const zones=${JSON.stringify(stick ? ['.touch-stick','[data-drive=sprint]'] : ['[data-drive=left]','[data-drive=gas]'])};
        const centerY = selector => box(selector).top+box(selector).height/2;
        if (${stick} && Math.abs(centerY(zones[0])-centerY(zones[1]))>1) throw Error('Skill height differs from stick');
        return [q('settingsSwapHands').checked, box('.touch-steer').left>box('.touch-pedals').left,
          separate('.touch-steer','.touch-pedals'), zones.every(selector=>{
            const r=box(selector), hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
            return visible(selector) && document.querySelector(selector).contains(hit);
          })];
      })()`);
      assert.deepEqual(geometry,[swapped,swapped,true,true],'Handedness and touch targets with '+(stick?'stick':'buttons'));
      if (swapped) await capture(stick?'stick-swapped':'buttons-swapped');
    }
    await interfaceSetting("click('settingsSwapHands')");
  }
  async function open(entry) {
    const result = await send('Page.navigate', { url:pathToFileURL(entry).href });
    assert.ok(!result.errorText, result.errorText);
    await wait('globalThis.__FORZERO__?.ready === true && !document.getElementById("bootLoader")?.offsetWidth',
      'Game did not reach the launch screen');
    await evaluate(`
      const f=__FORZERO__, u=f.ui, q=id=>document.getElementById(id);
      const click=(...ids)=>ids.forEach(id=>q(id).click());
      const change=(id,value)=>{const field=q(id);field.value=value;field.dispatchEvent(new Event('change',{bubbles:true}))};
      const box=selector=>document.querySelector(selector).getBoundingClientRect();
      const visible=selector=>{const b=box(selector);return b.width>0&&b.height>0&&b.left>=-1&&b.top>=-1&&b.right<=innerWidth+1&&b.bottom<=innerHeight+1};
      const separate=(first,second)=>{const a=box(first),b=box(second);return a.left>=b.right || b.left>=a.right || a.top>=b.bottom || b.top>=a.bottom};
      const fits=()=>document.documentElement.scrollWidth<=innerWidth+1 &&
        [...document.querySelectorAll('dialog[open]')].every(d=>d.scrollWidth<=d.clientWidth+1);
      const trace=()=>q('courseTrace').firstElementChild.getAttribute('d');
      const title=()=>q('rcCourseTitle').textContent;
    `);
  }
  async function checkDestinations(label) {
    const captions = await evaluate("q('travelChoices').innerText");
    const current = await evaluate('f.activeCampus');
    const choices = ['tai-tam-tuk','gdut','zzu','whut','shunde','shunde2','yuehai','bloomsbury'].filter(id => id !== current);
    assert.equal(await evaluate('u.travelChoices.childElementCount'), choices.length, label + ' has one card per destination');
    assert.deepEqual(await evaluate('[...u.travelChoices.querySelectorAll("button")].map(node=>node.dataset.destination).sort()'), choices.sort(),
      label + ' lists every other active map and no retired campuses');
    if (current !== 'bloomsbury') {
      const selector = '#travelChoices select[data-arrival="bloomsbury"]';
      assert.equal(await evaluate(`document.querySelector('${selector}').options.length`),14,label+' has the Main Quad and all 13 stations');
      assert.ok(await evaluate(`visible('${selector}') && box('${selector}').bottom <= box('#travelDialog').bottom`),label+' shows London arrival choices without scrolling');
    }
    assert.doesNotMatch(captions, /·/, label);
    if (await evaluate("document.documentElement.lang === 'en'")) {
      if (current !== 'tai-tam-tuk') assert.match(captions, /Tai Tam Tuk/, label);
      assert.doesNotMatch(captions, /[\p{Script=Han}]/u, label);
    }
    for(const id of choices)await checkButton(label,id);
  }
  async function checkButton(label,id) {
    const entry = '#travelChoices [data-destination="'+id+'"]';
    assert.ok(await evaluate(`(() => {
      const button = document.querySelector('${entry}');
      if (!button || button.disabled || !visible('${entry}')) return false;
      const { left, top, width, height } = box('${entry}');
      return button.contains(document.elementFromPoint(left + width / 2, top + height / 2)) &&
        top + height <= box('#travelDialog').bottom;
    })()`), label + ' must show a clickable '+id+' destination without scrolling');
  }
  async function key(key) {
    await send('Input.dispatchKeyEvent', { type:'keyDown', key, code:key, text:key==='Enter'?'\r':undefined, windowsVirtualKeyCode:({Escape:27,Enter:13,ArrowRight:39})[key] });
    await send('Input.dispatchKeyEvent', { type:'keyUp', key, code:key, windowsVirtualKeyCode:({Escape:27,Enter:13,ArrowRight:39})[key] });
  }
  async function settingsNavigation(touch) {
    const platform=touch?'touch':'desktop';
    const press=async selector=>{
      const point=await evaluate(`(() => {
        const el=document.querySelector(${JSON.stringify(selector)});
        el.scrollIntoView({block:'center'});
        const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
        if (!r.width || !r.height || !el.contains(document.elementFromPoint(x,y))) throw Error('Unreachable '+el.id);
        return {x,y};
      })()`);
      if (touch) {
        await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...point,id:1}]});
        await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      } else {
        for (const type of ['mousePressed','mouseReleased']) {
          await send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
        }
      }
      await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
    };
    const controls='[aria-controls=settingsInterface]';
    const atMenu="u.gameMenu.open && !q('menuHome').hidden && !u.settingsDialog.open";
    const onStage="!u.gameMenu.open && !u.settingsDialog.open && document.activeElement===f.stage";
    await press('#menuButton');
    await press('#settingsButton');
    await press('[aria-controls=settingsGeneral]');
    const original=await evaluate("u.driverName.value");
    await evaluate("u.driverName.value='QA Course';u.driverName.dispatchEvent(new Event('input',{bubbles:true}))");
    await press(controls);
    await press('#settingsGuideBtn');
    assert.ok(await evaluate("u.settingsDialog.open && !q('guideSettings').hidden && u.displaySettings.hidden"), platform+' nested guide');
    await press('#settingsContinue');
    assert.deepEqual(await evaluate(`[u.settingsDialog.open,u.displaySettings.hidden,q('settingsInterface').hidden,
      q('guideSettings').hidden,document.querySelector('[aria-controls=settingsInterface]').getAttribute('aria-pressed'),u.driverName.value]`),
      [true,false,false,true,'true','QA Course'],platform+' guide returns to the selected controls section with edits');
    await evaluate('u.driverName.value='+JSON.stringify(original));
    await press('#settingsContinue');
    assert.ok(await evaluate(atMenu+" && document.activeElement===u.settingsButton"),platform+' settings return to the menu launcher');
    await press('#menuGuide');
    assert.ok(await evaluate("u.settingsDialog.open && !q('guideSettings').hidden"),platform+' direct menu guide');
    await press('#settingsContinue');
    assert.ok(await evaluate(atMenu),platform+' direct guide returns straight to the menu');
    for (const nested of [false,true]) {
      if (nested) await press('#menuButton');
      await press('#settingsButton');
      await press(controls);
      if (nested) await press('#settingsGuideBtn');
      assert.ok(await evaluate("u.gameMenu.open && u.settingsDialog.open && !q('"+(nested?'guideSettings':'settingsInterface')+"').hidden"),
        platform+' settings stack before Escape');
      await key('Escape');
      await wait(onStage,platform+' one Escape from '+(nested?'nested guide':'settings')+' must resume the stage');
    }
  }
  async function checkPhoneMapKeys() {
    await evaluate("click('phoneToggle');document.querySelector('[data-app=map]').click()");
    await wait("q('mapScreen').classList.contains('phone-map') && !q('phone').open", 'Phone map did not open');
    const state = "[f.race.phase,f.race.paused,f.race.freeClock,q('mapScreen').hidden,document.activeElement.id]";
    const frozen = await evaluate(state);
    assert.deepEqual(frozen, ['free',true,frozen[2],false,'mapReturn']);
    const shift = {key:'Shift',code:'ShiftLeft',windowsVirtualKeyCode:16};
    await send('Input.dispatchKeyEvent', {...shift,type:'rawKeyDown',modifiers:8});
    try {
      for (const letter of ['R','P','M']) {
        for (const type of ['rawKeyDown','keyUp']) {
          await send('Input.dispatchKeyEvent', {type,key:letter,code:'Key'+letter,modifiers:8,windowsVirtualKeyCode:letter.charCodeAt(0)});
        }
        assert.deepEqual(await evaluate(state), frozen, 'Phone map must keep focus and pause on Shift+' + letter);
      }
    } finally {
      await send('Input.dispatchKeyEvent', {...shift,type:'keyUp'});
    }
    for (const type of ['rawKeyDown','keyUp']) {
      await send('Input.dispatchKeyEvent', {type,key:'m',code:'KeyM',windowsVirtualKeyCode:77});
    }
    assert.ok(await evaluate("q('phone').open && q('phone').contains(document.activeElement) && f.race.paused"));
    await evaluate("click('phoneClose')");
    await wait("!q('phone').open && !f.race.paused", 'Closing phone did not resume riding');
  }
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source:`
    globalThis.uiErrors=[];
    addEventListener('error', e=>uiErrors.push(e.message));
    addEventListener('unhandledrejection', e=>uiErrors.push(String(e.reason)));
  ` });
  await size(1280, 720);
  await open(desktop);
  assert.equal(await evaluate('f.activeCampus'), 'tai-tam-tuk');
  assert.ok(await evaluate("fits() && visible('#menuButton') && !visible('#startTrial') && box('#stage').height===innerHeight"));
  await capture('ride-zh');
  await hudDetail('desktop');
  await settingsNavigation(false);
  await checkPhoneMapKeys();
  await key('Escape');
  assert.ok(await evaluate("u.gameMenu.open && ['raceCenter','bikeButton','medalButton','settingsButton','rcNav-story','onlineButton'].every(id=>visible('#'+id))"));
  await capture('menu-zh');
  await evaluate("click('raceCenter')");
  assert.ok(await evaluate("fits() && visible('#startTrial') && visible('#rcCourseTitle') && title()===f.race.event.name"));
  assert.ok(await evaluate("trace().startsWith('M') && !u.courseFacts.textContent.includes(title())"));
  const redundantWrites = await evaluate(`(async () => {
    const writes=[];
    const observer = new MutationObserver(records => {
      for (const row of records) {
        if (row.target.getAttribute('hidden')===row.oldValue) writes.push(row.target.id);
      }
    });
    for (const node of document.querySelectorAll('#resolutionLimit,.rider-tag,.gate-tag')) {
      observer.observe(node,{attributes:true,attributeFilter:['hidden'],attributeOldValue:true});
    }
    for (let i=0;i<8;i++) await new Promise(requestAnimationFrame);
    observer.disconnect();
    return writes;
  })()`);
  assert.deepEqual(redundantWrites, [], 'Idle labels and display status should not rewrite unchanged visibility');
  await capture('launch-zh');
  const initial = await evaluate('trace()');
  const before = await evaluate("[f.race.freeClock,f.race.rider.position,f.race.event.id,u.coursePicker.value]");
  await evaluate("change('coursePicker',u.coursePicker.options[1].value)");
  assert.deepEqual(await evaluate("[f.race.freeClock,f.race.rider.position,f.race.event.id]"), before.slice(0,3));
  assert.notEqual(await evaluate('trace()'), initial);
  await evaluate("change('coursePicker',u.coursePicker.options[0].value)");
  await evaluate("change('courseDirection','reverse')");
  assert.notEqual(await evaluate('trace()'), initial, 'Reverse course must start at the other end');
  await evaluate("q('rcCurrentBuild').focus();click('rcCurrentBuild')");
  assert.ok(await evaluate("u.settingsDialog.open && !u.bikeSettings.hidden"));
  await evaluate("click('settingsContinue');q('rcCurrentBuild').focus();click('rcCurrentBuild')");
  await evaluate("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))");
  assert.ok(await evaluate("u.settingsDialog.open && !u.bikeSettings.hidden && u.travel.disabled"),
    'A delayed close must not unlock a reopened garage');
  await key('Escape');
  assert.deepEqual(await evaluate("[u.settingsDialog.open,u.gameMenu.open,visible('#startTrial'),document.activeElement.id,uiErrors]"),[false,true,true,'rcCurrentBuild',[]],'Garage must return to event preview');
  assert.ok(await evaluate("u.courseDirection.value==='reverse'"));
  await key('Escape');
  assert.deepEqual(await evaluate("[f.race.freeClock,f.race.rider.position,f.race.event.id,u.coursePicker.value]"), before);
  await evaluate("click('settingsButton');change('settingsLanguage','en');click('settingsContinue','raceCenter');change('courseDirection','reverse')");
  assert.match(await evaluate('title()'), /Reverse/);
  await capture('race-en');
  await evaluate("click('menuBack','settingsButton')");
  await capture('settings-en');
  await evaluate("u.driverName.value='UI check';document.querySelector('[aria-controls=settingsFiles]').click()");
  assert.ok(await evaluate("visible('#saveExport') && visible('#saveImport') && fits()"));
  await evaluate("document.querySelector('[aria-controls=settingsGeneral]').click()");
  assert.equal(await evaluate('u.driverName.value'), 'UI check', 'Switching groups must preserve edits');
  await evaluate("click('settingsGuideBtn')");
  assert.ok(await evaluate("fits() && visible('#guideSettings h3')"));
  await evaluate("click('settingsContinue')");
  assert.deepEqual(await evaluate("[u.settingsDialog.open,q('settingsGeneral').hidden,q('guideSettings').hidden,u.driverName.value]"),
    [true,false,true,'UI check'],'Guide returns to general settings without discarding edits');
  await evaluate("click('settingsContinue')");
  assert.deepEqual(await evaluate("[u.settingsDialog.open,u.gameMenu.open,document.activeElement.id]"),
    [false,true,'settingsButton'],'Second return restores the settings launcher');
  await evaluate("q('bikeButton').focus()");
  await key('ArrowRight');
  assert.equal(await evaluate('document.activeElement.id'), 'rcNav-explore');
  await key('Enter');
  assert.deepEqual(await evaluate("[document.activeElement.id,visible('#rcRoute'),uiErrors]"),['rcMap',true,[]]);
  await key('Escape');
  assert.deepEqual(await evaluate("[document.activeElement.id,q('rcExplore').hidden,u.settingsDialog.open]"),
    ['rcNav-explore',true,false]);
  await evaluate("click('rcNav-explore')");
  assert.ok(await evaluate("q('rcRoute').disabled && visible('#routeAvailability')"), 'Hong Kong has fixed routes only');
  await evaluate("click('travel');if(!u.travelDialog.open)click('travel');u.travelChoices.querySelector('[data-destination=gdut]').click()");
  await wait("f.activeCampus==='gdut' && !f.pendingCampus", 'Travel to a workshop-enabled map');
  await evaluate("if (u.gameMenu.open) click('menuClose');click('menuButton','rcNav-explore','rcRoute')");
  assert.ok(await evaluate("visible('#routeBuilderStatus') && visible('#routeBuildApply') && fits()"));
  await capture('route-workshop');
  await evaluate("click('mapReturn')");
  assert.ok(await evaluate("u.gameMenu.open && visible('#rcRoute') && document.activeElement.id==='rcRoute'"),
    'Map return restores the launcher in the exploration menu');
  await evaluate("click('menuBack','bikeButton')");
  await wait("q('rcChoices').children.length>1", 'Garage did not populate');
  await evaluate("q('rcChoices').children[1].click()");
  assert.ok(await evaluate("fits() && !q('rcInstall').disabled && document.querySelector('#rcCompare .changed') && document.querySelector('.rcBudget .rcDelta')?.textContent.includes('¥')"));
  await capture('garage-compare');
  const example = Object.values(skinReferences)[0];
  await evaluate("q('riderSkinGroup').open=true;u.riderSkinImport.value=" + JSON.stringify(JSON.stringify(example)) +
    ";click('riderSkinImportButton')");
  await wait("visible('#riderSkinCanvas') && !q('riderSkinPreview').hidden && q('riderSkinCanvas').width!==300", 'Preview hidden');
  assert.ok(await evaluate("fits() && separate('#riderSkinCanvas','#riderSkinImport')"));
  await capture('skin-preview');
  assert.deepEqual(await evaluate(`(() => {
    f.updateHud();
    const during = u.travel.disabled;
    click('settingsContinue');
    return [during, u.travel.disabled];
  })()`), [true, false], 'Closing the garage must restore travel before the next animation frame');
  await evaluate("click('onlineButton')");
  assert.ok(await evaluate(`visible('#onlineCreateTab') && visible('#onlineJoinTab') && u.onlineCreateTab.disabled &&
    visible('#onlineJoin') && visible('#onlineHostInput') && visible('#onlineCodeInput') && !visible('#onlineCreate') && fits()`),
  'Offline clients open the join tab with both multiplayer entries visible');
  await capture('online');
  await evaluate("click('onlineClose','medalButton')");
  assert.ok(await evaluate("visible('#medalSections') && fits()"));
  await capture('medals');
  await evaluate("click('medalClose','rcNav-explore','travel');if(!u.travelDialog.open)click('travel')");
  assert.ok(await evaluate("visible('#travelChoices') && [...u.travelChoices.children].every(b=>b.querySelector('svg path')?.getAttribute('d')?.startsWith('M'))"));
  await checkDestinations('Desktop');
  await capture('travel');
  const previousSize = await evaluate('[innerWidth,innerHeight]');
  await size(568,320,true);
  await checkDestinations('568×320 from GDUT');
  await capture('travel-gdut-landscape');
  await size(...previousSize);
  assert.deepEqual(await evaluate('uiErrors'), []);
  await evaluate("click('travelClose','menuBack','menuClose')");
  assert.deepEqual(await evaluate(`(() => {
    const target = [...u.coursePicker.options].find(o => o.value !== f.race.event.id).value;
    const attempt = f.race.gameplay.request('travel', {destination:f.activeCampus,targetCourseId:target});
    const result = f.race.gameplay.getResult(attempt.attemptId);
    return [result.status, result.facts.courseId === target, f.race.event.id === target, u.coursePicker.value === target];
  })()`), ['completed',true,true,true], 'Same-map travel updates the rider, receipt and picker together');

  await size(390, 844, true);
  await open(mobile);
  await settingsNavigation(true);
  await hudDetail('portrait');
  await swapHands(true);
  await size(844,390,true);
  await hudDetail('landscape');
  await size(390,844,true);
  await checkPhoneMapKeys();
  await evaluate("click('menuButton','settingsButton');change('settingsLanguage','zh-CN');q('frameDiagnostics').open=true;click('resetFrameReport')");
  assert.equal(await evaluate("q('frameReport').textContent"), '返回骑行后开始统计。');
  await evaluate("click('settingsContinue','menuClose')");
  await evaluate("new Promise(resolve => { let frames=5; function tick() { if (--frames) requestAnimationFrame(tick); else resolve(true); } requestAnimationFrame(tick); })");
  await evaluate("click('menuButton','settingsButton')");
  assert.ok(await evaluate("q('frameReport').textContent.includes('最长间隔') && fits()"));
  await evaluate("change('settingsLanguage','en')");
  assert.ok(await evaluate("q('frameReport').textContent.includes('Worst gap') && fits()"));
  await evaluate("click('resetFrameReport');q('frameDiagnostics').open=false;click('settingsContinue')");
  const screens = [[390,844],[320,568],[844,390],[568,320]];
  for (const [width, height] of screens) {
    await size(width, height, true);
    await evaluate("if(!u.gameMenu.open)click('menuButton')");
    assert.ok(await evaluate("['raceCenter','bikeButton','rcNav-explore','rcNav-story','onlineButton','medalButton','deliveryMenu','workshopMenu','settingsButton'].every(id=>visible('#'+id))"), width+' home tiles');
    await capture('menu-' + width);
    await evaluate("click('raceCenter')");
    for (const mode of ['solo','team']) {
      await evaluate("change('raceMode','" + mode + "')");
      assert.ok(await evaluate("fits() && visible('#startTrial') && visible('#coursePicker') && visible('#menuBack') && visible('#menuClose') && !visible('#raceCenter')"),
        width + '×' + height + ' ' + mode + ' launch alignment');
      if (mode === 'team') assert.ok(await evaluate("visible('#aiDifficulty') && visible('#aiCount')"));
      if (mode === 'solo') await capture('touch-' + width);
    }
    await evaluate("click('menuBack')");
  }
  await evaluate("change('raceMode','solo');click('rcNav-explore','travel');if(!u.travelDialog.open)click('travel')");
  for (const [width, height] of screens) {
    await size(width, height, true);
    await capture('travel-' + width);
    await checkDestinations(width + '×' + height);
  }
  await evaluate("click('travelClose','menuBack')");
  await size(390, 844, true);
  await evaluate("change('raceMode','solo');click('settingsButton');document.querySelector('[aria-controls=settingsInterface]').click()");
  await evaluate("change('settingsHudScale',150);change('settingsTouchSize',150);click('settingsContinue','menuClose')");
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.speedometer')).scale"), '1.5');
  for (const [width,height] of screens) {
    await size(width,height,true);
    assert.deepEqual(await evaluate(`(() => {
      const panels=['#menuButton','.speedometer','#miniButton','.stage-controls','.touch-stick','[data-drive=sprint]'];
      return panels.flatMap((a,i)=> !visible(a) ? [[a,'outside']] : panels.slice(i+1).filter(b=> !separate(a,b)).map(b=>[a,b]));
    })()`),[], width+'×'+height+' joystick and skill controls at 150%');
  }
  await interfaceSetting("click('settingsTouchStick')");
  await swapHands(false);
  await size(844,390,true);
  await evaluate("click('menuButton','deliveryMenu','courierButton')");
  await wait("u.activityHud.hidden && !q('rideBanner').hidden && q('rideLocation').textContent.includes('m to go') && q('rideHint').textContent.includes('s left') && !q('rideArrow').hidden", 'Courier navigation missing');
  for (const [left,right] of [[48,48],[48,0],[0,48]]) {
    await evaluate(`document.documentElement.style.cssText='--safe-left:${left}px;--safe-right:${right}px;--safe-bottom:21px'`);
    await size(844,390,true);
    assert.ok(await evaluate("!q('rideBanner').textContent.includes('·') && !document.querySelector('#courierTag') && u.activityHud.hidden"));
    const cards=['#rideBanner','#miniButton','.speedometer','.stage-controls','#menuButton','.touch-steer','[data-drive=gas]','[data-drive=sprint]'];
    if(left && right) await capture('courier-safe');
    assert.deepEqual(await evaluate(`(()=>{const panels=${JSON.stringify(cards)};
      return panels.flatMap((a,i)=>!visible(a)||box(a).left<${left}||box(a).right>844-${right}||box(a).bottom>390-21?
        [[a,'unsafe',box(a).toJSON()]]:panels.slice(i+1).filter(b=>!separate(a,b)).map(b=>[a,b]));})()`),[], 'Delivery controls must avoid the cutout and home indicator');
  }
  await evaluate("click('menuButton','deliveryMenu','courierButton');document.documentElement.style.cssText=''");
  await wait("q('rideBanner').hidden", 'Ending delivery clears the active route');
  await size(390,844,true);
  const gas = await evaluate("(()=>{const b=box('[data-drive=gas]');return {x:b.x+b.width/2,y:b.y+b.height/2,id:1}})()");
  await send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[gas] });
  await wait("document.querySelector('[data-drive=gas]').classList.contains('active')", 'Touch did not engage the throttle');
  await send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
  await wait("!document.querySelector('[data-drive=gas]').classList.contains('active')", 'Throttle did not release');
  await evaluate("click('menuButton','raceCenter','startTrial');for(let ticks=f.race.countdownTicks+130;ticks>0;ticks--)f.race.step(f.updateDrive());f.updateHud()");
  await wait("f.race.phase==='race' && !u.next.hidden", 'Race HUD did not open');
  await evaluate("click('menuButton')");
  assert.ok(await evaluate("u.gameMenu.open && visible('#menuRestart') && visible('#exitActivity')"));
  const stopped=await evaluate('f.race.elapsed');
  await delay(220);
  assert.equal(await evaluate('f.race.elapsed'),stopped,'Menu must pause the local clock');
  await evaluate("click('menuClose')");
  await wait('f.race.elapsed>'+stopped,'Return resumes the same race');
  await evaluate("click('pause','menuButton','menuClose')");
  assert.ok(await evaluate('f.race.paused'), 'Menu must preserve an earlier manual pause');
  await evaluate("click('pause')");
  await hudDetail('race',true);
  for (const [width,height] of [[320,568],[568,320],[844,390],[390,844]]) {
    await size(width, height, true);
    const regions = ['#menuButton','.speedometer','#timing','#miniButton','.touch-steer','[data-drive=gas]','[data-drive=sprint]','.stage-controls'];
    const overlap = await evaluate(`(() => {
      if (f.race.paused) u.pause.click();
      if (f.race.paused || f.race.phase !== 'race') throw Error('Expected an active mobile race');
      const panels=${JSON.stringify(regions)};
      return panels.flatMap((a,i)=>!visible(a) ? [[a,'outside']] :
        panels.slice(i+1).filter(b=>!separate(a,b)).map(b=>[a,b]));
    })()`);
    assert.deepEqual(overlap, [], width + '×' + height + ' HUD and touch controls at 150%');
    assert.ok(await evaluate("visible('.touch-pedals') && separate('.touch-steer','.touch-pedals')"),
      width + '×' + height + ' touch group bounds');
    await capture('hud-150-' + width);
    if (width === 568) {
      // Exercise wide fallback fonts even on hosts with narrower English labels.
      await evaluate(`window.wideButtons=document.createElement('style');
        wideButtons.textContent='.stage-controls .float-button:not(.icon) { min-width:78px; }';
        document.head.append(wideButtons)`);
      await size(width, height, true);
      assert.ok(await evaluate("visible('#miniButton') && visible('.stage-controls') && separate('#miniButton','.stage-controls') && separate('#miniButton','#timing')"),
        'Wide landscape controls must leave room for the scaled mini map and timer');
      assert.ok(await evaluate(`visible('#next') && ['#miniButton','.stage-controls','.speedometer','[data-drive=sprint]'].every(s=>separate(s,'#next'))`),
        'Route guidance clears the scaled panels and Sprint when buttons wrap');
      await capture('hud-wide-buttons');
      await evaluate('wideButtons.remove()');
    }
  }
  await evaluate("f.race.splits=f.race.event.gates.map((_,i)=>55000*i/(f.race.event.gates.length-1));f.race.finishAt(55000);f.updateHud()");
  for (const [w,h] of [[390,844],[844,390]]) {
    await size(w,h,true);
    assert.ok(await evaluate("visible('#raceReview') && separate('#callout','.stage-controls') && visible('#reviewMapButton') && fits()"),
      w + '×' + h + ' finish alignment');
    await capture('results-' + w);
  }
  await evaluate("click('reviewMapButton')");
  assert.ok(await evaluate("visible('#mapReturn') && visible('#bigMap') && fits()"));
  await capture('review-map');
  // Exercise real projected nameplates with three AI riders close enough to share screen space.
  await evaluate(`
    click('mapReturn','exitActivity','settingsButton','settingsHudAuto');
    change('settingsTouchSize',100);
    click('settingsTouchStick');
    click('settingsContinue');
    change('raceMode','team');change('aiCount','3');click('startTrial');
    const rivals=[...f.race.rivals];
    f.race.freeRide();
    const pose=(distance,offset)=>{
      const frame=f.courseFrame(f.race.event.path,distance);
      const p=frame.p.map((v,k)=>v+frame.side[k]*offset);
      return { position:f.courseGround(f.race.event,p), heading:Math.atan2(frame.f[2],frame.f[0]) };
    };
    f.race.rivals=rivals;
    Object.assign(f.race.rider,pose(15,0),{speed:0});
    f.race.moved=true;
    f.cameraRevision++;
    rivals.forEach((rider,i)=>Object.assign(rider,{
      pose:{ ...pose(i===1 ? 18 : 16.6,(i-1)*1.32), id:rider.id, vehicle:'bike',
        name:'Team rider 0'+(i+1), speed:0, travel:16, steering:0 }
    }));
    f.updateHud();
  `);
  await wait("['#onlineTag0','#onlineTag1','#onlineTag2'].every(visible)", 'AI rider tags missing');
  await evaluate('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
  assert.ok(await evaluate(`separate('#onlineTag0','#onlineTag1') && separate('#onlineTag0','#onlineTag2') &&
    separate('#onlineTag1','#onlineTag2')`), 'Nearby riders must have separate nameplates');
  await capture('rider-tags');
  assert.deepEqual(await evaluate('uiErrors'), []);
  console.log('verify-ui passed · desktop and offline touch · zh/en · 4 touch viewports · 150% controls');
} finally {
  await close();
}
