import { personalProfileId } from '../core/gameplay-profiles.js';
import { getStorage, worldState } from '../core/state.js';
import { storyPackageRules } from '../data/career-actions.js';
import { mapDefinition } from '../data/maps.js';
import { storyFileKey } from '../race/career-store.js';
import { parseStoryFile } from '../race/story-package.js';
import { message, setText, translate } from './language.js';

const activityNames = { 'time-trial':'计时赛', courier:'定点投递', travel:'旅行' };
const startErrors = {
  'game-not-ready':'游戏仍在加载。',
  'online-room-active':'请先退出联机房间。',
  'activity-active':'请先结束当前活动。',
  'map-revision-unavailable':'指定地图修订尚未启用。',
  'wrong-map':'请先从旅行站前往任务指定地图。',
  'route-unavailable':'任务赛线不可用。',
  'landmark-unavailable':'投递目标不可用。',
  'budget-exceeded':'配装超过剧情任务预算。',
  'story-illegal-parts':'配装使用了剧情任务禁止的配件。',
};

export function installStoryWorkshop({ career, race, openSettings, closeSettings }) {
  const byId = id => document.getElementById(id);
  const panel = byId('storyWorkshop'), upload = byId('storyImport'), input = byId('storyFile');
  const formal = byId('storyFormal'), rehearsal = byId('storyRehearsal'), continueButton = byId('storyContinue');
  const status = byId('storyStatus'), dialogue = byId('storyDialogue'), actions = byId('storyActions');
  let story = null, runner = null, mode = personalProfileId, loadedRaw = null, pendingSaveReload = false;

  function action(label, handler) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'action';
    button.textContent = label;
    button.addEventListener('click',handler);
    actions.append(button);
  }

  function showWorkshop() {
    openSettings();
    panel.open = true;
    panel.scrollIntoView({ block:'nearest' });
  }

  function render(problem = '') {
    const view = runner?.readView();
    const node = view?.node;
    upload.disabled = Boolean(view?.task);
    formal.disabled = rehearsal.disabled = !story || Boolean(view?.task);
    formal.setAttribute('aria-pressed', String(Boolean(runner && mode === personalProfileId)));
    rehearsal.setAttribute('aria-pressed', String(Boolean(runner && mode !== personalProfileId)));
    continueButton.hidden = !runner || Boolean(view?.task);
    dialogue.hidden = !view;
    dialogue.textContent = '';
    actions.replaceChildren();
    setText(status, problem || (story ? message`已载入 ${story.id} · 修订 ${story.version}` : ''));
    if (!view) return;
    const listen = handler => () => { handler(); render(); };
    if (view.finished) dialogue.textContent = translate('剧情已完成。');
    else if (node?.type === 'dialogue') {
      dialogue.textContent = node.speaker ? node.speaker + ' · ' + node.text : node.text;
      action(translate('下一句'), listen(() => runner.advance(view.viewId)));
    } else if (node?.type === 'choice') {
      dialogue.hidden = true;
      for (const option of node.options) action(option.text, listen(() => runner.choose(view.viewId,option.optionId)));
    } else if (node?.type === 'activity') {
      const { mapId, mapRevision, budget } = node.parameters;
      const map = mapDefinition(mapId,mapRevision)?.display.name ?? mapId;
      const title = message`${translate(activityNames[node.action])} · ${translate(map)}`;
      dialogue.textContent = budget ? message`${title} · 预算 ¥${budget}` : title;
      if (!view.task) {
        action(translate('开始剧情任务'), () => {
          closeSettings();
          const start = runner.start(view.viewId);
          if ('reason' in start) showWorkshop();
          render('reason' in start ? translate(startErrors[start.reason] ?? '当前无法开始剧情任务。') : '');
        });
        if (budget) action(translate('车库改装'), () => { closeSettings(); openSettings('bike'); });
      } else setText(status, translate('剧情任务进行中。'));
    }
    if (!view.task) action(translate('退出剧情'), () => { runner.close(); runner = null; render(); });
  }

  function activate(profileId) {
    if (!story || runner?.readView().task) return;
    try {
      const opened = career.open(story,{ profileId, external:true, runId:'ugc:' + JSON.stringify([story.id,story.version]) });
      runner?.close();
      mode = profileId;
      runner = opened;
      render();
    } catch (error) { render(error.message); }
  }

  function syncFromStorage({ force = false } = {}) {
    try {
      const raw = getStorage()?.getItem(storyFileKey) ?? null;
      if (!force && raw === loadedRaw && (story !== null || raw === null)) return;
      if (runner?.readView().task) {
        pendingSaveReload = true;
        return;
      }
      pendingSaveReload = false;
      loadedRaw = raw;
      story = raw ? career.validate(parseStoryFile(raw)) : null;
      runner?.close();
      runner = null;
      render();
    } catch (error) {
      pendingSaveReload = false;
      runner?.close();
      runner = null;
      story = null;
      loadedRaw = null;
      render(error.message);
    }
  }

  function restore() {
    syncFromStorage();
  }

  panel.addEventListener('toggle', () => { if (panel.open) restore(); });
  upload.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file || upload.disabled) return;
    upload.disabled = true;
    try {
      if (file.size > storyPackageRules.maxBytes) throw new Error(translate('剧情包文件过大。'));
      const imported = career.validate(parseStoryFile(await file.text()));
      const content = JSON.stringify(imported);
      if (story?.id === imported.id && story.version === imported.version && JSON.stringify(story) !== content) {
        throw new Error(translate('此剧情修订已有不同内容，请更新版本号。'));
      }
      getStorage()?.setItem(storyFileKey,content);
      worldState.hooks.scheduleSave?.();
      runner?.close();
      runner = null;
      loadedRaw = content;
      pendingSaveReload = false;
      story = imported;
      render();
    } catch (error) { render(message`剧情导入失败 · ${error.message}`); }
  });
  const previousSaveHook = worldState.hooks.onSaveRestored;
  worldState.hooks.onSaveRestored = info => {
    previousSaveHook?.(info);
    if (info?.storyChanged) syncFromStorage({ force: true });
  };
  formal.addEventListener('click', () => activate(personalProfileId));
  rehearsal.addEventListener('click', () => activate('rehearsal'));
  continueButton.addEventListener('click',showWorkshop);
  race.gameplay.subscribe(() => {
    queueMicrotask(() => {
      if (pendingSaveReload && !runner?.readView().task) syncFromStorage({ force: true });
      else if (runner) render();
    });
  });
}
