// @ts-check
import {schoolDay as rules} from './whut-day.js';
import {outing} from './whut-events.js';
import {incoming,roadMessage,messageRules} from './whut-messages.js';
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
  for(const [end,rate] of [[rules.deadline,(rules.deadline-rules.morning)/rules.limit],
    [rules.nightStart,outing.clockRate],[rules.lightsOut+30,outing.lateRate]]){
    if(minute>=end||end===rules.deadline&&attended)continue;
    const step=Math.min(dt,(end-minute)/rate);
    minute+=step*rate;
    dt-=step;
    if(dt<=0)break;
  }
  return minute;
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
  post('attendance','class',rules.morning);
  post('seat','room',rules.morning,rules.classEnd);
  if(day.day>0&&diary.done.favour===day.day-1&&diary.inbox.id!=='friend0'){
    post('friend0','room',rules.morning,690);
    if(!diary.inbox.seen.includes('friend0'))diary.inbox.seen.push('friend0');
  }
  if(diary.done.class!==day.day&&minute>=rules.classEnd&&diary.inbox.id!=='missed0'){
    post('missed0','class',rules.classEnd,rules.dormTime);
    if(!diary.inbox.seen.includes('missed0'))diary.inbox.seen.push('missed0');
  }
  post('lunch','room',rules.times.lunch,rules.lunchEnd);
  if(day.meeting!=='none')post('notice','project',rules.changeAt,rules.meetingEnd);
  post('library','room',rules.times.evening,rules.dormTime);
  if(diary.done.game===day.day)post('arcade','room',minute);
  if(choices.again==='last')post('encore','room',minute);
  const box=diary.inbox;
  const local=incoming(diary);
  if(local)post(local.id,'road-'+local.id,box.minute,box.minute+messageRules.window,box.answered);
  for(const row of book.letters){
    if(row.status!=='pending')continue;
    const roadside=row.thread.startsWith('road-');
    if(minute>=(row.expires??rules.lightsOut)||minute>=rules.lightsOut||
        row.id==='seat'&&diary.done.class===day.day||
        roadside&&(row.id!==box.id||elapsed-box.at>=messageRules.lifetime)){
      row.status='expired';changed=true;
    }
    if(roadMessage(row.id)&&(diary.done[row.id]===day.day||diary.skipped[row.id]===day.day||diary.active===row.id)){
      row.status=diary.skipped[row.id]===day.day?'declined':'accepted';changed=true;
    }
  }
  return changed;
}
