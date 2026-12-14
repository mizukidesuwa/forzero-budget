import {readThread} from '../race/story-mail.js';
import {schoolDay as rules} from '../data/whut-day.js';
import {meetingPlace,rollSeconds,schoolClock as clock,updateAgenda,conclude} from '../data/whut-agenda.js';
import {answerMessage,letter,roadMessage} from '../data/whut-messages.js';
import {outing,availableEvent} from '../data/whut-events.js';
import {resolvePlace} from './story-visit.js';
import {ruleText} from './whut-board.js';

const statuses={
  accepted:['已接受','Accepted'],declined:['已拒绝','Declined'],expired:['已过期','Expired'],
  pending:['待回复','Pending'],completed:['已完成','Done'],failed:['未完成','Missed'],cancelled:['已放下','Dropped'],
};

// The phone sees projections and guarded commands. Navigation and activity changes
// are committed by the owner of the current riding attempt.
export function schoolPhone({day,diary,story,state,checkpoint,depart,copy,en,t}){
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
    if(aboard)lines.push(text('将先到站，扣除剩余乘车时间。','Finish and count the remaining shuttle trip.'));
    if(task==='food')lines.push(text('改道将取消送餐。','Changing plans cancels lunch delivery.'));
    else if(diary.active||task!=='roam')lines.push(text('改道将放下当前行程。','This replaces the current route.'));
    return lines.join(' ');
  }
  function schedule(){
    const {minute,choices}=state(),remaining=rollSeconds(minute);
    const project=meetingPlace(day,minute);
    const attended=diary.done.class===day.day;
    const line=attended?text('已到课','Attended'):minute>=rules.classEnd?text('已错过','Missed'):
      remaining>0?text('还剩 ','Left ')+clock(remaining):text('已迟到','Late');
    const items=[{label:'08:00　'+t('鉴湖主楼')+'  ›\n'+text('08:05 点名截止','Roll call by 08:05')+' · '+line,place:'hall'}];
    if(day.meeting!=='none'){
      const online=day.meeting==='online';
      items.push({label:'14:35　'+(online?text('线上周会','Online meeting'):project==='east'?
        text('已改至东院教四楼','Moved to East Teaching 4'):t('飞马广场'))+(online?'':'  ›'),
        place:online?undefined:project,thread:online&&minute>=rules.changeAt?'project':undefined});
    }
    items.push({label:'19:10　'+t('南湖图书馆')+'  ›',place:'library'});
    if(!choices.game&&minute<rules.lightsOut)items.push({label:t('佰港城入口')+'  ›',place:'mall'});
    items.push({label:'23:00　'+text('智园宿舍断电','Zhiyuan lights out')+'  ›',place:'dorm'});
    items.push({label:text('校车 · 到站后点「上车」','Shuttle · Board at the stop')+'\n'+Object.values(rules.stops).map(t).join(' → ')});
    for(const thread of ['room','class','project'])if(diary.mail.letters.some(m=>m.thread===thread)){
      items.push({thread,label:chatName(thread)+'  ›'});
    }
    const add=(id,label,cost='')=>items.push({action:{id,text:label,warning:[warning(),cost].filter(Boolean).join(' ')}});
    if(warning())add('free',text('放下行程，自由骑行','Leave plans behind'));
    const next=outing.advance.find(at=>at>minute);
    if(next)add('rest',text('休息到 ','Rest until ')+clock(next),text('时间将推进到 ','Advance to ')+clock(next));
    add('sleep',text('结束今天 · 23:00','End the day · 23:00'),text('结束今天并查看小结','Finish today and read the summary'));
    return {title:text('掌上吾理','WHUT Pocket'),subtitle:clock(minute)+'  ·  '+(en()?'Day '+(day.day+1):day.label)+
      text('  ·  游戏模拟','  ·  Game simulation'),items,badge:Number(!attended&&minute<rules.classEnd)};
  }
  function location(id){
    const {minute,task,valid,owner}=state();
    const place={mapId:'whut',mapRevision:'whut-1',landmarkId:id};
    const target=resolvePlace(place);
    if(!target||!valid)return;
    const route={hall:'goLesson',east:'goMove',pegasus:'goMeet',mall:'goMall',library:'goStudy',dorm:'goHome'}[id];
    const changed=id==='pegasus'&&meetingPlace(day,minute)==='east';
    const allowed=route&&!changed&&!(id==='hall'&&(diary.done.class===day.day||minute>=rules.classEnd))&&
      !(id==='mall'&&minute>=rules.lightsOut)&&!(id==='library'&&diary.studied);
    return {place,label:t(target.name),action:allowed?text('导航','Navigate'):'',warning:warning(),
      confirm(){
        const now=state();
        if(allowed&&now.valid&&now.owner===owner&&now.task===task&&resolvePlace(place)&&minute===now.minute)depart(route,minute);
      }};
  }
  function row(item){
    const {id,thread,read,at,status,reply,result}=item;
    const {minute,choices,variables}=state();
    const road=roadMessage(id);
    let name=chatName(thread),body='',buttons=[],follow='',place;
    if(road){
      const msg=letter(road,en());
      if(thread.startsWith('road-'))name=msg.sender;
      body=msg.preview+'\n'+msg.body;
      if('mode' in road&&warning()&&status==='pending')body+='\n'+warning();
      if('mode' in road)body+='\n'+ruleText(road,en());
      buttons=[{id:'yes',text:msg.answer}];
      if(!msg.follow)buttons.push({id:'no',text:text('今天走不开','Can’t make it today')});
      if(reply==='yes')follow=msg.follow;
      if(id==='friend0')place='canteen';
    }else if(id==='attendance'){
      body=text('早八在鉴湖主楼。08:05 点名截止，到了门口先停车。','Class at Jianhu Main Hall at 08:00. Stop outside by 08:05 for roll call.');
      place='hall';
    }else if(id==='seat'){
      body=text('你到哪了？我给你留了个靠过道的位置。\n老师也站过道上。','Where are you? Saved you an aisle seat. The teacher is in the aisle too.');
      buttons=[{id:'ok',text:text('在路上了','On my way')},{id:'no',text:text('不用留了','Don’t wait for me')}];
      place='hall';
    }else if(id==='arcade'||id==='encore'){
      body=t(nodes.get(id==='arcade'?'unread':'last').text);
    }else{
      const node=nodes.get(id);
      if(!node)return null;
      name=chatName(node.conversation)??title(id);
      body=copy(id,day,choices,variables)[1];
      if(id==='notice'){
        body='14:35 · '+body;
        if(day.meeting!=='online')place=meetingPlace(day,minute);
      }else place=id==='lunch'?'jianhu':'library';
      buttons=node.options.filter(o=>o.optionId!=='open').map(o=>({id:o.optionId,text:t(o.text)}));
    }
    const passive=id==='seat'||road&&'sender' in road;
    return {id,thread,title:name,time:clock(at),text:body,place,read,status:statuses[result??status]?.[en()?1:0]??'',
      reply:buttons.find(o=>o.id===reply)?.text,follow,
      actions:status==='pending'?buttons.map(b=>({...b,warning:passive||road&&b.id==='no'?'':warning()})):[]};
  }
  function respond(id,option){
    const {minute,elapsed,valid}=state();
    if(!valid)return;
    update();
    const item=diary.mail.letters.find(m=>m.id===id);
    if(!item||!row(item)?.actions.some(b=>b.id===option))return;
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
  return {schedule,location,update,get version(){return version;},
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
