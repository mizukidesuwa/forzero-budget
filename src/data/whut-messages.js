// @ts-check
import { randomSource } from '../core/math.js';
import { availableEvent,nearbyEvents,campusEvents,outing } from './whut-events.js';
import { schoolDay } from './whut-day.js';

/** @typedef {import('./whut-events.js').Diary} Diary */
/** @typedef {import('./whut-day.js').SchoolSchedule} Day */
/** @typedef {import('./whut-events.js').CampusEvent} Event */
/** @typedef {[string,string]} Copy */
/** @typedef {{id:string,origin:string,from:number,to:number,sender:string,preview:Copy,body:Copy,answer:Copy,follow:Copy}} Chat */

// Durations use the ride clock. The time of day is in accelerated game minutes.
// The odometer only advances for an eligible ride, never for a menu or a bus.
export const messageRules=Object.freeze({
  first:48, firstSpread:40, retry:122, retrySpread:90, distance:310,
  quietSeconds:70,previewSeconds:7,lifetime:48,window:25,replySeconds:6,
  leaveRadius:380,chance:.61,chainChance:.89,chatShare:.34,
});
/** @type {Record<string,Copy>} */
export const people={
  room:['室友阿哲','Zhe, roommate'],desk:['同桌小林','Lin, classmate'],
  class:['同学小满','Man, classmate'],photo:['摄影社阿禾','He, photo club'],
  group:['组长小周','Zhou, project team'],sport:['球友大齐','Qi, teammate'],
};
/** @type {Record<string,string>} */
const contacts={keys:'room',roll:'desk',bus:'room',parcel:'room',lunch:'desk',paper:'class',
  peak:'sport',lake:'photo',meeting:'group',horse:'photo',east:'class',study:'room',
  sport:'sport',friend:'room',drizzle:'room',missed:'desk',night:'class',secret:'photo'};

/** @type {Chat[]} */
export const chats=[
  {id:'breakfast',origin:'nh',from:450,to:610,sender:'room',
    preview:['你出门没？','Already outside?'],body:['刚听见你闹钟又响了。','Your alarm just went off again.'],
    answer:['帮我按一下！','Hit snooze for me!'],follow:['按了。它问我是不是机器人。','Done. It asked me to prove I was human.']},
  {id:'queue',origin:'canteen',from:680,to:790,sender:'desk',
    preview:['今天食堂真快','Lunch was quick today'],body:['从进门到端上饭，一共才两分钟。','Two minutes from the door to a full tray.'],
    answer:['你排的哪个窗口？','Which counter?'],follow:['我走错门了，进的是餐盘回收处。','Wrong door. I was at the tray return.']},
  {id:'notes',origin:'main',from:500,to:1020,sender:'desk',
    preview:['你笔记记到哪儿了？','How far did you get?'],body:['我走了个神，黑板怎么擦干净了？','I blinked and the board was clean.'],
    answer:['我写了日期','I wrote the date.'],follow:['发我一下，我还写的昨天。','Send it over. Mine still says yesterday.']},
  {id:'slope',origin:'ridge',from:540,to:1150,sender:'sport',
    preview:['你也在伯乐山？','On Bole Hill too?'],body:['刚看见一个背影，骑得特别轻松。','Someone just made that climb look easy.'],
    answer:['那肯定是我','That was me!'],follow:['那你怎么从我后面过来了？','Then why are you behind me?']},
  {id:'westSky',origin:'horse',from:1010,to:1190,sender:'photo',
    preview:['快看西边！','Look west!'],body:['晚霞刚好落在飞马背上。','The sunset is right on the horse’s back.'],
    answer:['拍到了吗？','Did you get it?'],follow:['拍到了，等会儿发你原图。','Got it. I’ll send you the full picture later.']},
  {id:'quietSeat',origin:'eastLib',from:1050,to:1310,sender:'class',
    preview:['东院这边好安静','So quiet over here'],body:['图书馆里只有我一个人敲键盘。','I’m the only one typing in this library.'],
    answer:['你写多少了？','How much have you written?'],follow:['刚把密码输对。','Finally got my password right.']},
  {id:'upperBunk',origin:'dormS',from:1230,to:1380,sender:'room',
    preview:['你今天睡上铺吗？','Taking the top bunk?'],body:['回来的时候轻点，咱屋有人睡着了。','Come in quietly. Someone is asleep.'],
    answer:['谁啊？','Who?'],follow:['我。消息定时发的。','Me. I scheduled this text.']},
];
const all=new Map(/** @type {[string,Event|Chat][]} */([...campusEvents,...chats].map(e=>[e.id,e])));
/** @type {Record<string,Copy>} */
const responses={
  keys0:['好，我去车站','See you at the stop'],keys1:['行，我带过去','I’ll bring it'],
  parcel0:['行，我去拿','I’ll pick it up'],parcel1:['放心，慢慢骑','I’ll take it easy'],
  roll0:['比就比！','You’re on!'],lunch0:['输的请客！','Loser buys lunch!'],
  meeting1:['我跑快点','I’ll hurry'],sport1:['交给我！','I’ve got this!'],
  drizzle2:['我这就回去！','On my way back!'],secret0:['等等我','Wait for me'],
  lake0:['好，我找个角度','I’ll find a good angle'],friend0:['那我不客气了','Count me in!'],
  bus2:['要冰的对吧','Iced, right?'],paper0:['啊？我去看看','Let me check'],
  night0:['顺路，我去拿','I’m on my way'],east1:['书给我吧','Pass me the book'],
};
/** @param {string} id */
export function roadMessage(id){return all.get(id);}
/** @param {Diary} diary */
export function incoming(diary) {
  return all.get(diary.inbox.id);
}
/** @param {Event|Chat} e @param {boolean} en */
export function letter(e,en) {
  const i=en?1:0;
  if('sender' in e)return {sender:people[e.sender][i],preview:e.preview[i],body:e.body[i],answer:e.answer[i],follow:e.follow[i]};
  const sender=people[contacts[e.id.slice(0,-1)]][i];
  const answer=responses[e.id]??(e.mode==='shuttle'?['行，车上见','See you on the shuttle']:
    e.mode==='stay'?['好，等我一下','Give me a minute']:['好，这就来','On my way']);
  return {sender,preview:en?e.en:e.title,body:en?e.enText:e.text,answer:answer[i],follow:''};
}

/** @param {Day} day @param {number} draw @param {number} minute */
function drawSource(day,draw,minute){
  let key=day.seed^Math.imul(day.day+1,0x9e3779b9)^Math.imul(draw+1,0x85ebca6b)^Math.floor(minute/60);
  key=Math.imul(key^(key>>>16),0x7feb352d);
  return randomSource((key^(key>>>15))>>>0);
}

/** One outstanding message. Ignoring a message only records that it was seen today.
 * @param {Day} day @param {Diary} diary @param {number} minute @param {number} elapsed
 * @param {number} moved @param {(node:string)=>number} distance
 * @returns {boolean} Whether to checkpoint a draw or delivery change. */
export function checkMessages(day,diary,minute,elapsed,moved,distance) {
  const box=diary.inbox,r=messageRules;
  if(box.id){
    const message=incoming(diary);
    if(!message||diary.active||minute>=schoolDay.lightsOut||
       elapsed-box.at>=(box.answered?r.replySeconds:r.lifetime)||minute-box.minute>=r.window||
       distance(message.origin)>r.leaveRadius||
       ('from' in message?minute>=message.to:!availableEvent(message,day,diary,minute))){
      box.id='';
      return true;
    }
    return false;
  }
  if(diary.active||minute>=schoolDay.lightsOut||!(moved>0))return false;
  box.meters+=moved;
  const due=box.next||r.first+day.seed%r.firstSpread;
  if(box.meters<due||elapsed<box.ready)return false;
  const rng=drawSource(day,box.draw++,minute);
  box.meters=0;
  box.next=r.retry+rng()*r.retrySpread;
  const count=box.seen.filter(id=>{const item=all.get(id);return item&&"mode" in item;}).length;
  const events=count>=(diary.roadLimit??Infinity)?[]:nearbyEvents(day,diary,minute,distance).filter(e=>!box.seen.includes(e.id)&&
    (e.mode==='stay'||distance(e.target)>schoolDay.arrive));
  const casual=chats.filter(c=>!box.seen.includes(c.id)&&minute>=c.from&&minute<c.to&&distance(c.origin)<=outing.radius);
  const special=events.filter(e=>e.mode==='rare'||e.prev||e.mode==='friend');
  if(rng()>=(special.length?r.chainChance:r.chance))return true;
  const pool=special.length?special:casual.length&&(!events.length||rng()<r.chatShare)?casual:events;
  if(!pool.length)return true;
  const message=pool[Math.floor(rng()*pool.length)];
  box.seen.push(message.id);
  Object.assign(box,{id:message.id,at:elapsed,minute,answered:false,ready:elapsed+r.quietSeconds,
    next:r.distance});
  return true;
}

/** @param {Diary} diary @param {string} id @param {'yes'|'no'|'ignore'} action
 * @param {number} day @param {number} elapsed @returns {'ride'|'stay'|'stale'} */
export function answerMessage(diary,id,action,day,elapsed) {
  const box=diary.inbox,e=incoming(diary);
  if(!e||diary.active||box.answered||id!==box.id)return 'stale';
  if(action==='yes'&&'sender' in e){
    box.answered=true;box.at=elapsed;
    return 'stay';
  }
  box.id='';
  if(action==='yes'){
    Object.assign(diary,{active:id,started:elapsed,via:false,over:false,boarded:false});
    return 'ride';
  }
  if(action==='no'&&'target' in e)diary.skipped[id]=day;
  return 'stay';
}
