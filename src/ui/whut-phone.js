import {readThread} from '../race/story-mail.js';
import {schoolDay as rules} from '../data/whut-day.js';
import {meetingPlace,rollSeconds,schoolClock as clock,updateAgenda,conclude} from '../data/whut-agenda.js';
import {answerMessage,letter,roadMessage,people} from '../data/whut-messages.js';
import {outing,availableEvent,ruleText} from '../data/whut-events.js';
import {resolvePlace} from './story-visit.js';
import {casualMessage} from '../data/whut-chats.js';
import {lifeEvent} from '../data/whut-life.js';
import {rememberChoice} from '../data/story-calendar.js';
import {lessonPhase,canStudy,library,courseFor} from '../data/whut-schedule.js';
import {mapVenueByStoryNode,venueLedgerSummary} from '../data/map-venues.js';
import {ROAD_Y} from '../core/math.js';

const statuses={
  accepted:['已接受','Accepted'],declined:['已拒绝','Declined'],expired:['已过期','Expired'],
  pending:['待回复','Pending'],completed:['已完成','Done'],failed:['未完成','Missed'],cancelled:['已取消','Cancelled'],
};

// The phone sees projections and guarded commands. Navigation and activity changes
// are committed by the owner of the current riding attempt.
export function schoolPhone({day,diary,story,state,checkpoint,depart,copy,en,t,point}){
  const {course}=day;
  const nodes=new Map(story.chapters[0].nodes.map(n=>[n.id,n]));
  const text=(zh,english)=>en()?english:zh;
  const chatName=id=>({room:text('室友阿哲','Zhe, roommate'),class:text('班群','Class chat'),project:text('项目群','Project team')})[id];
  const title=id=>t(nodes.get(id)?.speaker??'');
  let version=0;
  function update(){
    const {minute,elapsed,choices}=state();
    if(!updateAgenda(day,diary,minute,elapsed,choices))return false;
    version++;return true;
  }
  function save(){version++;checkpoint();}
  function warning(){
    const {aboard,task}=state();
    const lines=[];
    if(aboard)lines.push(text('先到站，扣除剩余乘车时间。','Arrive first. The remaining travel time still counts.'));
    if(task==='food')lines.push(text('改道将取消送餐。','Changing plans cancels lunch delivery.'));
    else if(diary.active||task!=='roam')lines.push(text('改道会中断当前行程。','This replaces the current route.'));
    return lines.join(' ');
  }
  const phase=minute=>lessonPhase(day,diary,minute);
  const canAttend=minute=>['upcoming','roll','late'].includes(phase(minute));
  function schedule(){
    const {minute}=state(),remaining=rollSeconds(minute);
    const nextClass=courseFor(day.day+1,day.seed);
    const project=meetingPlace(day,minute);
    const open=canAttend(minute),current=phase(minute);
    const line=current==='cancelled'?text('停课','Cancelled'):current==='absent'?text('缺勤','Absent'):
      current==='attended'?(state().variables.late?text('迟到签到','Arrived late'):text('已到课','Attended')):
      current==='late'?text('已迟到，09:00 下课','Late, ends 09:00'):
      text('08:05 点名截止，还剩 ','Roll call by 08:05, ')+clock(Math.max(0,remaining));
    const items=[{label:'08:00–09:00　'+text(course.subject,course.en)+'　'+t(course.name)+(open?'  ›':'')+'\n'+line,place:open?course.place:undefined}];
    if(day.meeting!=='none'){
      const online=day.meeting==='online';
      items.push({label:'14:35　'+(online?text('线上周会','Online meeting'):project==='east'?
        text('已改至东院教四楼','Moved to East Teaching 4'):t('飞马广场'))+(online?'':'  ›'),
        place:online?undefined:project,thread:online&&minute>=rules.changeAt?'project':undefined});
    }
    items.push({label:'19:10　'+t('南湖图书馆')+(diary.studied?text('　已自习','　Done'):minute>=library.closes?text('　已结束','　Closed'):'')+'  ›',place:'library'});
    items.push({label:t('佰港城入口')+'  ›',place:'mall'});
    items.push({label:'23:00　'+text('智园宿舍断电','Zhiyuan lights out')+'  ›',place:'dorm'});
    items.push({label:text('校车','Shuttle')+'\n'+Object.values(rules.stops).map(t).join(' → ')});
    items.push({label:text('明早 ','Tomorrow ')+text(nextClass.subject,nextClass.en)+'　'+t(nextClass.name)});
    const spent=venueLedgerSummary({purchases:diary.purchases??[]},en());
    if(spent.count)items.push({label:spent.text});
    for(const thread of ['room','class','project'])if(diary.mail.letters.some(m=>m.thread===thread)){
      items.push({thread,label:chatName(thread)+'  ›'});
    }
    const add=(id,label,cost='')=>items.push({action:{id,text:label,warning:[warning(),cost].filter(Boolean).join(' ')}});
    if(warning())add('free',text('结束行程，自由骑行','End trip and ride freely'));
    const next=outing.advance.find(at=>at>minute);
    if(next&&next<rules.lightsOut)add('rest',text('休息到 ','Rest until ')+clock(next),text('时间将推进到 ','Advance to ')+clock(next));
    if(minute>=rules.lightsOut)add('sleep',text('查看今日小结','View today’s recap'));
    else add('sleep',text('休息到 23:00','Rest until 23:00'),text('休息到 23:00，查看小结','Rest until 23:00 and view today’s recap'));
    return {title:text('掌上吾理','WHUT Pocket'),subtitle:(en()?'Day '+(day.day+1):day.label)+'　'+clock(minute),items,badge:Number(current==='upcoming'||current==='roll')};
  }
  function location(id){
    const {minute,task,valid,owner}=state();
    const place={mapId:'whut',mapRevision:'whut-1',landmarkId:id};
    const target=resolvePlace(place);
    if(!target||!valid)return;
    const lesson=id===course.place&&canAttend(minute);
    const route=lesson?'goLesson':{east:meetingPlace(day,minute)==='east'?'goMove':'',pegasus:'goMeet',mall:'goMall',library:minute<library.early?'goLibrary':'goStudy',dorm:'goHome'}[id];
    const changed=!lesson&&id==='pegasus'&&meetingPlace(day,minute)==='east';
    const allowed=route&&!changed&&
      !(id==='library'&&(diary.studied||minute>=library.closes));
    const node=id===course.place?course.node:({east:'teach4',pegasus:'horse',mall:'mall',library:'library',
      dorm:'dorm',jianhu:'jh',canteen:'canteen',stadium:'trackE'})[id];
    const roadside=id===course.place?null:mapVenueByStoryNode('whut',id);
    const arrival=roadside?[roadside.entry[0],ROAD_Y,roadside.entry[1]]:node?point(node):undefined;
    return {place,arrival,label:t(target.name),action:allowed?text('导航','Navigate'):'',warning:warning(),
      confirm(){
        const now=state();
        if(allowed&&now.valid&&now.owner===owner&&now.task===task&&resolvePlace(place)&&minute===now.minute)depart(route,minute);
      }};
  }
  function row(item){
    const {id,thread,read,at,status,reply,result}=item;
    const {minute,choices,variables}=state();
    const road=roadMessage(id);
    let name=chatName(thread),body='',buttons=[],follow='',place,tip='';
    const talk=casualMessage(id);
    if(talk){
      const [text,answer,follow]=en()?talk.en:talk.zh;
      return {id,thread,title:people[talk.sender][en()?1:0],time:clock(at),read,status:'',text,
        reply:reply?answer:undefined,follow:reply?follow:undefined,
        actions:status==='pending'?[{id:'reply',text:answer}]:[]};
    }
    const life=lifeEvent(id);
    if(life){
      const lines=en()?life.en:life.zh;
      const later=id.startsWith('next-');
      const decision=diary.decisions[life.id];
      return {id,thread,title:people[life.sender][en()?1:0],time:clock(at),read,status:'',
        text:later?lines[decision?.choice==='a'?3:4]:lines[0],
        reply:reply?lines[reply==='a'?1:2]:undefined,
        place:later&&decision?.choice==='a'?({ring:'mall',notescan:'library',lineup:'stadium'})[life.id.slice(5)]:undefined,
        actions:status==='pending'?[{id:'a',text:lines[1]},{id:'b',text:lines[2]}]:[]};
    }
    if(road){
      const msg=letter(road,en());
      if(thread.startsWith('road-'))name=msg.sender;
      body=msg.preview+'\n'+msg.body;
      if('mode' in road)tip=ruleText(road,en());
      buttons=[{id:'yes',text:msg.answer}];
      if(!msg.follow)buttons.push({id:'no',text:text('今天走不开','Can’t make it today')});
      if(reply==='yes')follow=msg.follow;
      if(id==='friend0')place='canteen';
    }else if(id==='absence'){
      body=text('课代表：没来的看下群文件，作业在最后一页。','Class rep: If you missed class, check the last page of the slides for the homework.');
    }else if(id==='cancelled'){
      body=text('课代表：刚接到通知，今天早八停课。已经到的直接回去吧。','Class rep: This morning’s class is cancelled. Everyone can head back.');
    }else if(id==='attendance'){
      body=text('早八上'+course.subject+'，在'+course.name+'，08:05 点完名，09:00 下课。',course.en+' at '+t(course.name)+' at 08:00. Roll call by 08:05. Class ends at 09:00.');
      if(day.moved)body=text('临时换地点，不去'+day.previousRoom+'了。\n','Room changed from '+t(day.previousRoom)+'.\n')+body;
      if(canAttend(minute)){
        place=course.place;
        tip=text('到门口停稳','Stop outside');
      }
    }else if(id==='seat'){
      body=text('你到哪了？我给你留了个靠过道的位置。\n老师也站过道上。','Where are you? Saved you an aisle seat. The teacher is in the aisle too.');
      buttons=[{id:'ok',text:text('在路上了','On my way')},{id:'no',text:text('不用留了','Don’t wait for me')}];
      if(['track','badminton'].includes(course.id))body=text('你到哪了？老师在整队了。','Where are you? We’re lining up.');
      if(day.early)body=text('你醒了敲下我床板啊，说好今天早起三分钟的','Knock on my bunk when you get up. Three minutes early, remember?');
      if(canAttend(minute))place=course.place;
    }else if(id==='arcade'||id==='encore'){
      body=t(nodes.get(id==='arcade'?'unread':'last').text);
    }else{
      const node=nodes.get(id);
      if(!node)return null;
      name=chatName(node.conversation)??title(id);
      body=copy(id,day,choices,variables)[1];
      if(id==='notice'){
        body='14:35　'+body;
        if(day.meeting!=='online'){
          place=meetingPlace(day,minute);
          if(place==='pegasus')tip=text('在鉴湖站点「上车」，西院站下车往西骑。','Board at Jianhu. Get off at West Campus and ride west.');
        }
      }else place=id==='lunch'?'jianhu':'library';
      buttons=node.options.filter(o=>o.optionId!=='open'&&(o.optionId!=='study'||canStudy(minute,diary.studied))).map(o=>({id:o.optionId,text:t(o.text)}));
    }
    const passive=id==='seat'||road&&'sender' in road;
    return {id,thread,title:name,time:clock(at),text:body,tip,place,read,status:statuses[result??status]?.[en()?1:0]??'',
      reply:buttons.find(o=>o.id===reply)?.text,follow,
      actions:status==='pending'?buttons.map(b=>({...b,warning:passive||road&&b.id==='no'?'':warning()})):[]};
  }
  function respond(id,option){
    const {minute,elapsed,valid}=state();
    if(!valid)return;
    update();
    const item=diary.mail.letters.find(m=>m.id===id);
    if(!item||!row(item)?.actions.some(b=>b.id===option))return;
    if(casualMessage(id)){
      Object.assign(item,{read:true,reply:option,status:'accepted'});
      save();return;
    }
    if(lifeEvent(id)){
      if(!rememberChoice(diary.decisions,day.day,id,option))return;
      Object.assign(item,{read:true,reply:option,status:'accepted'});
      save();
      return;
    }
    const road=roadMessage(id),no=['no','decline'].includes(option);
    if(road&&item.thread.startsWith('road-')){
      if(answerMessage(diary,id,option,day.day,elapsed)==='stale')return;
    }else if(road){
      if(!availableEvent(road,day,diary,minute))return;
      if(no)diary.skipped[id]=day.day;
      else Object.assign(diary,{active:id,started:elapsed,via:false,over:false,boarded:false});
    }
    Object.assign(item,{read:true,reply:option,status:no?'declined':'accepted'});
    save();
    if(road){
      if(!no&&'mode' in road)depart('free',minute,null,true);
    }else if(id!=='seat')depart(id,minute,option);
  }
  return {schedule,location,update,get version(){return version;},get minute(){return state().minute;},
    conclude(id,result){conclude(diary,id,result);version++;},
    act(id){
      const {valid,minute}=state();
      if(!valid)return;
      const next=outing.advance.find(at=>at>minute);
      if(id==='sleep')depart('sleep',rules.lightsOut);
      else if(id==='free'||id==='rest'&&next)depart('free',id==='free'?minute:next);
    },
    chat:{messages:()=>diary.mail.letters.map(row).filter(Boolean),
      read(thread){if(state().valid&&readThread(diary.mail,thread))save();},respond}};
}
