import {createSceneDialogue,storyPhone} from './story-presentation.js';
import {registerVisit} from './story-visit.js';
import { personalProfileId } from '../core/gameplay-profiles.js';
import { getStorage, worldState } from '../core/state.js';
import { storyPackageRules } from '../data/career-actions.js';
import { mapDefinition } from '../data/maps.js';
import { storyFileKey } from '../race/career-store.js';
import { parseStoryFile } from '../race/story-package.js';
import { bindText, message, setText, translate } from './language.js';

const activityNames = {visit:'到达地标', 'time-trial':'计时赛', courier:'定点投递', travel:'旅行' };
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

export function installStoryWorkshop({ career, race, openSettings, closeSettings,clearInput,focusStage,builtins=[] }) {
  const byId = id => document.getElementById(id);
  const panel = byId('storyWorkshop'), upload = byId('storyImport'), input = byId('storyFile');
  const formal = byId('storyFormal'), rehearsal = byId('storyRehearsal'), continueButton = byId('storyContinue');
  const status = byId('storyStatus'), dialogue = byId('storyDialogue'), actions = byId('storyActions');
  let story = null, runner = null, mode = personalProfileId, loadedRaw = null, pendingSaveReload = false;

  const scene=createSceneDialogue({clearInput,focusStage});
  const visit=registerVisit(race);
  let source,revision=0;
  function release(){
    if(scene.open)scene.close();
    source?.flush();
    source=null;
    revision++;
    const old=runner;
    runner=null;
    old?.close();
  }
  function start(view){
    if(!runner||runner.readView().viewId!==view.viewId||race.gameplay.active)return;
    if(story.schemaVersion===2){
      try{career.validate(story);}catch(error){render(error.message);return;}
    }
    closeSettings();
    const result=runner.start(view.viewId);
    if('reason' in result)showWorkshop();
    else if(view.node.action==='visit')visit.restore(runner);
    render('reason' in result?translate(startErrors[result.reason]??'当前无法开始剧情任务。'):'');
  }
  function present(){
    if(!runner)return;
    const owner=runner,view=runner.readView();
    render();
    if(view.task||view.finished)return;
    if(view.node?.presentation==='dialogue'){
      closeSettings();
      scene.present(view,owner,()=>runner===owner,present);
    }else if(view.node?.presentation==='phone'||source?.pending)closeSettings();
    else if(view.node?.type==='activity'&&view.node.action!=='visit')showWorkshop();
  }
  for(const item of builtins){
    for(const profile of [personalProfileId,'rehearsal']){
      const b=document.createElement('button');
      b.type='button';b.className='action';b.dataset.work=item.id;b.dataset.mode=profile;
      bindText(b,()=>item.title()+'　'+translate(profile===personalProfileId?'正式游玩':'试演'));
      b.onclick=()=>{
        if(!item.available(profile)){render(translate('请先从旅行站前往任务指定地图。'));return;}
        release();
        item.activate(profile);
        render();
      };
      byId('storyBuiltins').append(b);
    }
  }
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
    document.querySelector('[aria-controls="settingsFiles"]').click();
    panel.open = true;
    panel.scrollIntoView({ block:'nearest' });
  }

  function render(problem = '') {
    const owner=runner;
    source?.flush();
    source=runner&&story.schemaVersion===2?storyPhone({story,runner,race,start,valid:()=>runner===owner,refresh:present}):null;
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
    const listen = handler => () => { if(owner===runner&&handler())present(); };
    if(node?.presentation){
      dialogue.textContent=translate(node.presentation==='phone'?'消息':'现场对话');
      if(node.presentation==='dialogue')action(translate('继续剧情'),present);
    }else if (view.finished) dialogue.textContent = translate('剧情已完成。');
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
          if(runner===owner)start(view);
        });
        if (budget) action(translate('车库改装'), () => { closeSettings(); openSettings('bike'); });
      } else setText(status, translate('剧情任务进行中。'));
    }
    if (!view.task) action(translate('退出剧情'), () => { if(owner===runner){release();render();} });
    else if(node.action==='visit')action(translate('退出剧情'),()=>{if(runner===owner)race.gameplay.cancel(view.task.attemptId,'cancelled');});
  }

  function activate(profileId) {
    if (!story || runner?.readView().task||race.gameplay.active||builtins.some(item=>item.active())) return;
    try {
      release();
      const opened = career.open(story,{ profileId, external:true, runId:'ugc:' + JSON.stringify([story.id,story.version]) });
      mode = profileId;
      runner = opened;
      const view=runner.readView();
      if(view.node?.action==='visit'&&view.variables.visit?.node===view.nodeId)start(view);
      else if(story.schemaVersion===2)present();
      else render();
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
      release();
      render();
    } catch (error) {
      pendingSaveReload = false;
      release();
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
      const before=revision;
      const imported = career.validate(parseStoryFile(await file.text()));
      if(before!==revision||runner?.readView().task)return;
      const content = JSON.stringify(imported);
      if (story?.id === imported.id && story.version === imported.version && JSON.stringify(story) !== content) {
        throw new Error(translate('此剧情修订已有不同内容，请更新版本号。'));
      }
      getStorage()?.setItem(storyFileKey,content);
      worldState.hooks.scheduleSave?.();
      release();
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
  byId('rcStoryWorkshop').addEventListener('click',showWorkshop);
  formal.addEventListener('click', () => activate(personalProfileId));
  rehearsal.addEventListener('click', () => activate('rehearsal'));
  continueButton.addEventListener('click',()=>runner?.readView().node?.presentation==='dialogue'?present():showWorkshop());
  race.gameplay.subscribe(result => {
    const owner=runner;
    const owned=owner?.readView().task?.attemptId===result.attemptId;
    queueMicrotask(() => {
      if (pendingSaveReload && !runner?.readView().task) syncFromStorage({ force: true });
      else if (runner&&owner===runner){
        if(owned&&story.schemaVersion===2&&result.facts.reason!=='replaced'&&result.facts.reason!=='career-exit')present();
        else render();
      }
    });
  });
  function checkpoint(){source?.flush();if(runner&&visit.save(runner))source?.sync();}
  addEventListener('pagehide',checkpoint);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)checkpoint();});
  return {
    get phone(){return source;},
    get dialogue(){return scene.open;},
    get target(){return visit.target;},
    get line(){return visit.target?[race.rider.position,visit.target]:null;},
    tick(dt){
      if(!runner)return;
      if(builtins.some(item=>item.active())){release();render();return;}
      source?.tick(dt);
      if(visit.tick(dt,runner))source?.sync();
    },
  };
}
