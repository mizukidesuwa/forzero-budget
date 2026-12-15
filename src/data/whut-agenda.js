// @ts-check
import {schoolDay as rules} from './whut-day.js';
import {availableEvent,outing} from './whut-events.js';
import {incoming,roadMessage,messageRules} from './whut-messages.js';
import {advanceClock,dailyRandom,planEvents} from './story-calendar.js';
import {lifeEvents,lifeEvent} from './whut-life.js';
import {smallTalk,casualMessage} from './whut-chats.js';
import {lessonPhase,library} from './whut-schedule.js';
import {deliver} from '../race/story-mail.js';

/** @typedef {import('./whut-events.js').Diary} Diary */
/** @typedef {import('./whut-day.js').SchoolSchedule} Day */

/** @param {number} minute */
export const schoolClock=minute=>[Math.floor(minute/60),Math.floor(minute%60)].map(n=>String(n).padStart(2,'0')).join(':');

/** @param {number} minute */
export function rollSeconds(minute){
  return Math.ceil((rules.deadline-minute)*rules.limit/(rules.deadline-rules.morning)-1e-8);
}

/** Integrate each segment separately, including a skipped bus trip across a boundary.
 * @param {number} minute @param {number} dt @param {boolean} attended */
export function schoolTime(minute,dt,attended){
  return advanceClock(minute,dt,[
    [attended?minute:rules.deadline,(rules.deadline-rules.morning)/rules.limit],
    [rules.nightStart,outing.clockRate],[rules.lightsOut+30,outing.lateRate],
  ]);
}

/** @param {Day} day @param {number} minute */
export function meetingPlace(day,minute){
  return day.meeting==='move'&&minute>=rules.changeAt?'east':'pegasus';
}

/** @param {Diary} diary @param {string} id @param {string} result */
export function conclude(diary,id,result){
  const row=diary.mail.letters.find(m=>m.id===id);
  if(!row)return;
  if(row.status==='pending')row.status='accepted';
  row.result=result;
}

/** @param {Day} day @param {Diary} diary @param {number} minute @param {number} elapsed
 * @param {Record<string,string>} choices */
export function updateAgenda(day,diary,minute,elapsed,choices){
  const book=diary.mail;
  let changed=false;
  /** @param {string} id @param {string} thread @param {number} at @param {number} [expires] @param {boolean} [answered] */
  function post(id,thread,at,expires,answered=false){
    if(minute<at||book.seen.includes(id))return;
    const old=choices[id];
    const declined=old==='decline'||old==='no';
    const replied=answered||Boolean(old&&old!=='open');
    const read=replied||Boolean(old);
    if(deliver(book,{id,thread,at,read,reply:answered?'yes':old==='open'?undefined:old,
      status:declined?'declined':replied?'accepted':expires?'pending':'info',expires}))changed=true;
  }
  post('attendance','class',day.course.start);
  post('seat','room',day.course.start,rules.classEnd);
  if(day.day>0&&diary.done.favour===day.day-1&&diary.inbox.id!=='friend0'){
    post('friend0','room',day.course.start,690);
    if(!diary.inbox.seen.includes('friend0'))diary.inbox.seen.push('friend0');
  }
  const phase=lessonPhase(day,diary,minute);
  const closed=phase==='absent'||phase==='cancelled'||phase==='attended';
  if(phase==='cancelled')post('cancelled','class',rules.classStart);
  if(phase==='absent'&&diary.skipped.class!==day.day){
    diary.skipped.class=day.day;
    changed=true;
  }
  if(closed&&diary.active==='roll0'){
    diary.skipped.roll0=day.day;
    diary.active='';
    conclude(diary,'roll0','failed');
    changed=true;
  }
  if(phase==='absent'&&!book.seen.includes('absence')&&!book.seen.includes('missed0')&&diary.inbox.id!=='missed0'){
    const notes=roadMessage('missed0');
    if(notes&&'mode' in notes&&availableEvent(notes,day,diary,minute))post('missed0','class',rules.classEnd,rules.dormTime);
    else if(!diary.active)post('absence','class',rules.classEnd);
    if(!diary.inbox.seen.includes('missed0'))diary.inbox.seen.push('missed0');
  }
  post('lunch','room',rules.times.lunch,rules.lunchEnd);
  if(day.meeting!=='none')post('notice','project',rules.changeAt,rules.meetingEnd);
  if(!diary.studied&&minute<library.closes)post('library','room',rules.times.evening,library.closes);
  if(diary.done.game===day.day)post('arcade','room',minute);
  if(choices.again==='last')post('encore','room',minute);
  if(!diary.plan)prepareDay(day,diary);
  if(minute>=rules.classEnd){
    for(const [id,decision] of Object.entries(diary.decisions)){
      if(decision.day!==day.day-1||book.seen.includes('next-'+id))continue;
      const e=lifeEvent(id);
      if(e)post('next-'+id,e.sender==='room'?'room':'chat-'+e.sender,rules.classEnd);
    }
    for(const {id,at,until} of diary.plan??[]){
      if(at>minute||minute>=until||book.seen.includes(id)||diary.active||diary.inbox.id)continue;
      const e=lifeEvent(id)??casualMessage(id);
      if(!e)continue;
      post(id,e.sender==='room'?'room':'chat-'+e.sender,at,until);
      diary.history[id]=day.day;
    }
  }
  const box=diary.inbox;
  const local=incoming(diary);
  if(local)post(local.id,'road-'+local.id,box.minute,box.minute+messageRules.window,box.answered);
  for(const row of book.letters){
    if(row.status!=='pending')continue;
    const roadside=row.thread.startsWith('road-');
    if(minute>=(row.expires??rules.lightsOut)||minute>=rules.lightsOut||
        row.id==='library'&&diary.studied||
        row.id==='seat'&&closed||row.id==='roll0'&&(closed||phase==='late')||
        row.id==='missed0'&&phase!=='absent'||
        roadside&&(row.id!==box.id||elapsed-box.at>=messageRules.lifetime)){
      row.status='expired';changed=true;
    }
    if(roadMessage(row.id)&&(diary.done[row.id]===day.day||diary.skipped[row.id]===day.day||diary.active===row.id)){
      row.status=diary.skipped[row.id]===day.day?'declined':'accepted';changed=true;
    }
  }
  return changed;
}

/** @param {Day} day @param {Diary} diary */
export function prepareDay(day,diary){
  const rng=dailyRandom(day.seed,day.day,1701),roll=rng();
  const special=roll>=.95;
  const total=day.day===0?3:roll<.2?Math.floor(rng()*2):roll<.75?2+Math.floor(rng()*2):special?2:4+Math.floor(rng()*2);
  diary.roadLimit=Math.ceil(total/2);
  const slots=total-diary.roadLimit;
  const hours=slots===1?[[600],[930],[1200]][Math.floor(rng()*3)]:[600,rng()<.5?930:1200].slice(0,slots);
  const times=hours.map(t=>t+Math.floor(rng()*45));
  diary.plan=planEvents(lifeEvents.filter(e=>e.rare===special),times,diary.history,day.day,rng)
    .map(e=>({...e,until:Math.min(e.at+130,e.until)}));
  const quiet=hours.includes(930)?1180:905;
  const talk=planEvents(smallTalk,[quiet+Math.floor(rng()*40)],diary.history,day.day,rng);
  diary.plan.push(...talk.map(e=>({...e,until:e.at+80})));
}
