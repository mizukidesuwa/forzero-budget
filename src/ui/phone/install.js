import { storyPackageRules } from '../../data/career-actions.js';
import { getActiveCampus,worldState } from '../../core/state.js';
import { getGameplayProfileId } from '../../core/gameplay-profiles.js';
import { mapDefinition } from '../../data/maps.js';
import { createRideStatus } from '../ride-status.js';
import { getLanguage } from '../language.js';
import { createPhone } from './shell.js';
import { messagesApp,scheduleApp } from './story-apps.js';
import { instruments,mapApp } from './ride-apps.js';

export function installPhone({race,career,source,status,controls,available,resetInput,focusStage,setPaused,mapControls,mapOpen}) {
  const el=id=>document.getElementById(id);
  const dialog=el('phone'),trigger=el('phoneToggle'),map=el('mapScreen');
  const en=()=>getLanguage()==='en';
  const revision=()=>mapDefinition(getActiveCampus())?.mapRevision;
  const inert=[];
  function focusMap(){
    for(let node=map;node&&node!==document.body;node=node.parentElement){
      for(const sibling of node.parentElement.children){
        if(sibling!==node&&!sibling.inert){sibling.inert=true;inert.push(sibling);}
      }
    }
  }
  const alert=el('phoneAlert'),badge=trigger.querySelector('b'),place=el('phonePlace');
  let expires=0;
  let owner,showingMap=false,language,notice,priorSource,priorVersion;
  const eligible=()=>available()&&race.phase==='free'&&!worldState.onlineRoom;
  const same=()=>owner&&owner.rider===race.rider&&owner.attempt===race.gameplay.active&&
    owner.map===getActiveCampus()&&owner.revision===revision()&&owner.profile===getGameplayProfileId();
  const valid=()=>eligible()&&same()&&owner.source===source();
  const mayOpen=()=>eligible()&&!mapOpen()&&!document.querySelector('dialog[open]');
  function leaveMap(){
    if(!showingMap)return;
    showingMap=false;
    for(const node of inert.splice(0))node.inert=false;
    place.hidden=true;
    place.onclick=null;
    mapControls.openMap(false);
    map.classList.remove('phone-map');
  }
  const phone=createPhone({
    dialog,root:el('phoneBody'),title:el('phoneTitle'),home:()=>en()?'Phone':'手机',
    begin(){
      if(!mayOpen())return false;
      owner={source:source(),rider:race.rider,attempt:race.gameplay.active,profile:getGameplayProfileId(),
        map:getActiveCampus(),revision:revision(),resume:!race.paused};
      const date=new Date();
      const time=race.storyMinute??(date.getHours()*60+date.getMinutes());
      el('phoneTime').textContent=[Math.floor(time/60),Math.floor(time%60)].map(n=>String(n).padStart(2,'0')).join(':');
      resetInput();
      if(owner.resume)setPaused(true);
      return true;
    },
    valid,
    end(){
      leaveMap();
      resetInput();
      if(same()&&owner.resume&&race.paused)setPaused(false);
      owner=null;
      if(!document.querySelector('dialog[open]'))focusStage();
    },
  });
  function register(app){phone.register(app);career.registerApp(app.id);}
  register(instruments(()=>Object.freeze({speed:Math.abs(race.rider.speed)*3.6,meters:race.rider.travel}),en));
  register(messagesApp(()=>source()?.chat,en));
  register(scheduleApp(()=>source()?.schedule?.(),id=>source()?.act?.(id),en));
  register(mapApp(()=>!!revision(),key=>{
    const content=source();
    const location=key&&content?.location(key);
    if(key&&!location){phone.back();return;}
    phone.suspend();
    showingMap=true;
    map.classList.add('phone-map');
    mapControls.openMap(true);
    focusMap();
    el('mapReturn').textContent=en()?'Back to phone':'返回手机';
    el('mapReturn').focus();
    if(location){
      if(!mapControls.preview(location.place)){back();return;}
      place.hidden=false;
      place.disabled=!location.action;
      place.textContent=[location.label,location.action].filter(Boolean).join(' · ');
      place.onclick=()=>{
        if(!valid()||!showingMap||source()!==content||!content.location(key))return;
        if(location.warning&&place.dataset.confirm!=='yes'){
          place.textContent=location.warning+(en()?' · Confirm':' · 确认');
          place.dataset.confirm='yes';return;
        }
        phone.close();
        location.confirm();
      };
      place.dataset.confirm='';
    }
  },en));
  function back(){
    leaveMap();
    phone.back();
  }
  function returned(e){
    if(!showingMap)return;
    e.preventDefault();
    e.stopImmediatePropagation();
    back();
  }
  function keydown(e){
    if(e.defaultPrevented||e.isComposing||e.altKey||e.metaKey||e.ctrlKey||e.shiftKey||
      (e.target.isContentEditable||e.target.closest?.('input,select,textarea')))return;
    if(phone.active&&e.code==='Escape'||showingMap&&e.code==='KeyM'){
      e.preventDefault();
      e.stopImmediatePropagation();
      if(!e.repeat)back();
    }else if(e.code==='KeyT'&&(phone.active||mayOpen())){
      e.preventDefault();
      e.stopImmediatePropagation();
      if(!e.repeat){if(phone.active)phone.close();else phone.open();}
    }else if(showingMap)e.stopImmediatePropagation();
  }
  el('mapReturn').addEventListener('click',returned,true);
  window.addEventListener('keydown',keydown,true);
  el('phoneHome').onclick=phone.home;
  el('phoneClose').onclick=phone.close;
  el('phoneBack').onclick=back;
  trigger.onclick=()=>phone.open();
  alert.onclick=()=>{if(notice)phone.open({id:'messages',key:notice.thread});};
  const banner=createRideStatus(key=>phone.open({id:'map',key}));
  function sync(){
    const content=source();
    if(content!==priorSource||priorVersion!==content?.version||language!==getLanguage()){
      priorSource=content;priorVersion=content?.version;
      const unread=content?.chat.messages().filter(row=>!row.read)??[];
      badge.hidden=!unread.length;
      badge.textContent=String(unread.length);
      const next=unread.at(-1);
      if(notice?.id!==next?.id||notice?.text!==next?.text)expires=race.freeClock+storyPackageRules.previewSeconds;
      notice=next;
      alert.textContent=notice?notice.title+'　'+notice.text:'';
    }
    if(phone.active&&(!valid()||showingMap!==mapOpen()))phone.close();
    const hidden=phone.active||!eligible()||mapOpen();
    const hideAlert=hidden||!notice||race.freeClock>=expires;
    if(alert.hidden!==hideAlert)alert.hidden=hideAlert;
    banner(status(),controls(),!hidden);
    if(trigger.hidden!==hidden)trigger.hidden=hidden;
    if(language!==getLanguage()){
      language=getLanguage();
      trigger.setAttribute('aria-label',en()?'Phone (T)':'手机 (T)');
      el('phoneHome').setAttribute('aria-label',en()?'Home':'主屏幕');
      el('phoneBack').textContent=en()?'Back':'返回';
      el('phoneClose').textContent=en()?'Close':'收起';
    }
  }
  return {sync,dispose(){
    phone.dispose();
    window.removeEventListener('keydown',keydown,true);
    el('mapReturn').removeEventListener('click',returned,true);
    trigger.onclick=alert.onclick=el('phoneHome').onclick=el('phoneClose').onclick=el('phoneBack').onclick=null;
  }};
}
