import {getLanguage} from './language.js';
import {button} from './phone/shell.js';
import {resolvePlace} from './story-visit.js';
import {getGameplayProfileId} from '../core/gameplay-profiles.js';
import {worldState} from '../core/state.js';

const en=()=>getLanguage()==='en';
const label=(zh,english)=>en()?english:zh;
const states={pending:['待回复','Pending'],accepted:['已接受','Accepted'],declined:['已拒绝','Declined'],
  expired:['已过期','Expired'],completed:['已到达','Arrived'],failed:['未完成','Failed'],cancelled:['已取消','Cancelled']};
const status=id=>states[id]?.[en()?1:0]??'';

export function storyPhone({story,runner,valid,refresh,start,race}){
  const definitions=new Map(),places=new Map();
  const threads=new Map(story.conversations?.map(c=>[c.id,c.title]));
  for(const {nodes} of story.chapters)for(const node of nodes){
    if(node.presentation==='phone')definitions.set('node:'+node.id,node);
    for(const offer of node.notifications??[])definitions.set(offer.id,offer);
  }
  for(const [id,node] of definitions)if(node.place)places.set(id,node.place);
  for(const entry of story.schedule??[])places.set('schedule:'+entry.id,entry.place);
  const allowed=()=>valid()&&!worldState.onlineRoom&&race.phase==='free'&&
    (!race.gameplay.active||view.task?.attemptId===race.gameplay.active.attemptId);
  const profile=getGameplayProfileId();
  let view=runner.readView(),seconds=0;
  const current=()=>allowed()&&profile===getGameplayProfileId()&&runner.readView().viewId===view.viewId;
  const rows=()=>view.mail?.letters.flatMap(item=>{
    const spec=definitions.get(item.id);
    if(!spec)return [];
    const options=spec.options??(spec.type==='dialogue'?[{optionId:'next',text:label('下一句','Next')}]:[]);
    const place=places.has(item.id)?item.id:undefined;
    const ready=(!place||resolvePlace(spec.place))&&!view.task&&!race.gameplay.active;
    return [{id:item.id,thread:item.thread,title:threads.get(item.thread),text:spec.text,place,
      read:item.read,status:status(item.result??item.status),
      reply:options.find(opt=>opt.optionId===item.reply)?.text,
      actions:item.status==='pending'&&ready?options.map(opt=>({id:opt.optionId,text:opt.text})):[]}];
  })??[];
  function read(thread){
    if(current()&&runner.readThread(view.viewId,thread))view=runner.readView();
  }
  function respond(id,option){
    if(!current()||!rows().find(m=>m.id===id)?.actions.some(a=>a.id===option))return;
    const token=view.viewId;
    if(id.startsWith('node:')){
      if(view.node?.type==='choice')runner.choose(token,option);else runner.advance(token);
    }else runner.reply(token,id,option);
    refresh();
  }
  function location(id){
    const place=places.get(id);
    if(!place||!current())return;
    const target=resolvePlace(place);
    if(!target)return;
    const node=view.node;
    const go=node?.type==='activity'&&node.action==='visit'&&resolvePlace(node.parameters)?.id===target.id&&!view.task;
    return {place,label:target.name,action:go?label('开始骑行','Start ride'):'',
      confirm:()=>{if(current()&&go&&!race.gameplay.active&&resolvePlace(place)?.id===target.id)start(view);}};
  }
  function flush(){
    if(seconds>0&&runner.elapse(seconds))view=runner.readView();
    seconds=0;
  }
  return {
    status(){
      if(!view.node?.status||!allowed())return;
      const event=story.schedule.find(row=>row.id===view.node.status);
      const place=event&&resolvePlace(event.place);
      if(!place)return;
      const [x,,z]=race.rider.position;
      const distance=Math.ceil(Math.hypot(place.p[0]-x,place.p[2]-z));
      return {id:runner.id+':'+view.node.id,title:event.time+'　'+event.title+' · '+place.name,
        hint:distance+' m',place:'schedule:'+event.id};
    },
    sync(){view=runner.readView();},
    get version(){return view.viewId;},
    chat:{messages:rows,read,respond},location,flush,
    schedule:()=>story.schedule?.length?{title:label('日程','Schedule'),subtitle:story.id,
      items:story.schedule.map(row=>({label:row.time+'　'+row.title,place:'schedule:'+row.id}))}:undefined,
    tick(dt){
      if(dt&&allowed()&&view.mail?.letters.some(row=>row.status==='pending'&&row.expires!==undefined)){
        seconds+=dt;
        if(seconds>=1||view.mail.letters.some(row=>row.expires<=view.mail.elapsed+seconds))flush();
      }
    },
    get pending(){return view.mail?.letters.some(row=>!row.read);},
  };
}

export function createSceneDialogue({clearInput,focusStage}){
  const dialog=document.getElementById('storyScene');
  function close(){dialog.close();clearInput();focusStage();}
  dialog.oncancel=e=>{e.preventDefault();close();};
  return {
    get open(){return dialog.open;},
    close,
    present(view,runner,live,refresh){
      const {node,viewId}=view;
      if(node?.presentation!=='dialogue')return false;
      clearInput();
      const title=document.createElement('strong'),body=document.createElement('p');
      title.textContent=node.speaker??label('现场','In person');
      body.textContent=node.text??'';
      const choices=node.options??[{text:label('下一句','Next')}];
      dialog.replaceChildren(title,body,...choices.map(option=>button(option.text,()=>{
        if(!dialog.open||!live()||runner.readView().viewId!==viewId)return;
        close();
        if(option.optionId)runner.choose(viewId,option.optionId);else runner.advance(viewId);
        refresh();
      })),button(label('稍后继续','Later'),close));
      title.tabIndex=-1;
      for(const action of dialog.querySelectorAll('button'))action.classList.add('action');
      dialog.showModal();
      title.focus({preventScroll:true});
      dialog.scrollTop=0;
      return true;
    },
  };
}
