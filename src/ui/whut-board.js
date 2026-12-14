import { letter } from '../data/whut-messages.js';
import { outing } from '../data/whut-events.js';
import { schoolDay } from '../data/whut-day.js';

const conditions={
  slow:['全程不超过 '+outing.speed*3.6+' km/h，不能坐车','Stay below '+outing.speed*3.6+' km/h. No shuttle.'],
  sprint:['赶在倒计时前停稳，不能坐车','Stop before time runs out. No shuttle.'],
  via:['经过中途标记，再到终点','Pass the waypoint first'],
  stay:['停稳 '+outing.wait+' 秒','Hold still for '+outing.wait+' seconds'],
  shuttle:['必须搭校车到站','Arrive by shuttle'],
};
export function ruleText(event,en) {
  return (conditions[event.mode]??['到标记处停稳','Stop at the marker'])[en?1:0];
}
export function reply(event,miss,en) {
  if(!miss)return en?event.finish:event.end;
  if(en)return 'That did not go as planned. Your friend took over for today.';
  if(event.mode==='slow')return '你到了。刚才要轻拿轻放的东西，已经提前在包里做完了翻滚训练。';
  if(event.mode==='shuttle')return '站台到了。朋友问，校车呢？你看看身后，还真没跟上来。';
  return '对方已经到了，还替你订了一份“下次一定”。';
}

// Opening a message is an explicit action. Only an affirmative answer to
// an invitation can replace the current route.
export function openLetter({message,minute,time,panel,en,answer,task}) {
  const {sender,preview,body,answer:yes,follow}=letter(message,en);
  const lines=[preview,body];
  if(!follow&&task!=='roam')lines.push(en?'Going will change your route.':'答应后会改道。');
  const buttons=[[yes,()=>answer('yes')]];
  if(!follow)buttons.push([en?'Can’t make it today':'今天走不开',()=>answer('no')]);
  buttons.push([en?'Leave it':'不回了',()=>answer('ignore')]);
  panel(sender+'　'+time(minute),lines.join('\n'),buttons,true);
}

// All departures return to the same career runner via the current attempt.
export function openBoard({day,diary,event,minute,panel,depart,focus,choices,en,time,task,aboard=false}) {
  const l=(zh,english)=>en?english:zh;
  const back=[aboard?l('继续乘车','Stay aboard'):l('继续骑行','Keep riding'),focus];
  const school=schoolDay.times;
  const release=()=>{
    if(event)diary.skipped[event.id]=day.day;
    diary.active='';
  };
  const go=(id,at=minute)=>{release();depart(id,at);};
  const buttons=[];
  const calendar=()=>{
    const options=[];
    if(minute<480&&diary.done.class!==day.day)options.push([l('去上早八','Roll call'),()=>go('roll')]);
    if(minute<810&&(!choices.lunch||choices.lunch==='open'))options.push([l('午饭邀约','Lunch'),()=>go('lunch',school.lunch)]);
    if(day.meeting!=='none'&&minute<1020&&(!choices.notice||choices.notice==='open'))
      options.push([l('项目群周会','Meeting'),()=>go('notice',school.meeting)]);
    if(minute<schoolDay.dormTime&&!diary.studied)options.push([l('晚自习邀约','Study plans'),()=>go('library',school.evening)]);
    const next=outing.advance.find(m=>m>minute);
    if(next)options.push([l('休息到 ','Rest until ')+time(next),()=>go('free',next)]);
    options.push([l('就地结束今天','Call it a day'),()=>go('sleep',schoolDay.lightsOut)],back);
    panel(l('日程随你','Your schedule'),l('选一项等到约定时段。留空的时间可以随便逛。','Wait for an appointment or leave the time open.'),options);
  };
  if(event)buttons.push([l('放下这件事','Drop this errand'),()=>go('free')]);
  if(task!=='roam')buttons.push([l('放下日程，自由骑','Leave plans behind'),()=>go('free')]);
  if(!choices.game&&minute<schoolDay.lightsOut&&task!=='mall')buttons.push([l('去佰港城','Visit Baigang'),()=>go('goMall')]);
  if(!diary.studied&&task!=='study'&&minute<schoolDay.dormTime)buttons.push([l('去图书馆','Library'),()=>go('goStudy')]);
  buttons.push([l('日程与休息','Plans and rest'),calendar]);
  if(task!=='home')buttons.push([l('夜归智园','Ride home at night'),()=>go('goHome')]);
  const lines=event?[ruleText(event,en)]:[];
  if(aboard)lines.push(l('改行程会先坐到目的站，乘车时间照算。','Changing plans finishes this ride and counts the travel time.'));
  if(event||task!=='roam')lines.push(l('改换目的地会放下手头的事。','Switching plans ends the current errand.'));
  panel(time(minute)+'　'+l(day.label,'Day '+(day.day+1)),lines.filter(Boolean).join('\n'),[...buttons,back]);
}
