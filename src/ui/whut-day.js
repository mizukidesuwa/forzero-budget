import { getLanguage,translate,setText } from './language.js';
import { schoolEnglish,englishSchoolMessage } from '../data/whut-english.js';
import { getActiveCampus,worldState } from '../core/state.js';
import { bindGameplayProfile,personalProfileId,getGameplayProfileId } from '../core/gameplay-profiles.js';
import { ROAD_Y } from '../core/math.js';
import { whut } from '../data/whut.js';
import { daySummary,schoolActions,scheduleDay,schoolMigration,schoolDay as rules,schoolTask,whutStory } from '../data/whut-day.js';
import { campusEvents,newDiary,outing,recordEvent,sprintLimit } from '../data/whut-events.js';
import { schoolPhone } from './whut-phone.js';
import { schoolTime,rollSeconds,schoolClock as clock,meetingPlace } from '../data/whut-agenda.js';
import {lessonPhase,library,courseFor,studyOptions,canStudy,usefulStop} from '../data/whut-schedule.js';
import { checkMessages } from '../data/whut-messages.js';
import { reply,ruleText } from './whut-board.js';
import { openArcade } from './whut-arcade.js';
import { createCareerStore } from '../race/career-store.js';
import { CampusCourier } from '../race/courier.js';
import { boardShuttle,nearbyStop,shuttleStops,validShuttleTrip } from '../world/school-shuttle.js';
import { schoolDirections } from '../world/school-directions.js';
import { getCampusProvider } from '../world/registry.js';

const en=()=>getLanguage()==='en';
const t=text=>en()?schoolEnglish[text]??translate(text):text;
const runId='whut-day';
const {nodes}=whut;
const point=id=>[nodes[id][0],ROAD_Y,nodes[id][1]];
const toward=(a,b)=>Math.atan2(nodes[b][1]-nodes[a][1],nodes[b][0]-nodes[a][0]);
const gap=(id,[x,,z])=>Math.hypot(nodes[id][0]-x,nodes[id][1]-z);
const daySeed=()=>crypto.getRandomValues(new Uint32Array(1))[0];

function message(id,day,choices,variables) {
  if(en())return englishSchoolMessage(id,day,choices,variables);
  const {regular,meeting}=day;
  if(id==='lunch')return ['11:48　室友的语音','帮我带份热干面到鉴湖站行不\n酱另放 上次到手已经能拿筷子整个挑起来了'];
  if(id==='notice')return ['14:35　项目群　'+(regular?'本周例会':'临时补会'),
    meeting==='online'?'会议室已经满了，临时改线上。发起人把会议链接发到了上周的会议群里。':
    meeting==='move'?'临时换楼！下午在东院教四楼见。鉴湖站有去东院的校车。':
    '下午在飞马广场集合。议题是“怎样少开一点会”。\n靠近鉴湖站点「上车」，在西院站下车后向西骑。'];
  if(id==='library')return ['19:10　晚自习搭子',
    (variables.diary?.done?.favour===day.day?'给你留了个靠窗的位子。':'来图书馆吗？')+
    '\n今晚真得学了\n\n佰港城现在几个人你知道吗'];
  if(id==='game')return ['滴蜡DX','“你不是说今天不打吗？”\n“对啊，我在等你打。”'];
  if(id==='again')return ['20:28　群消息又响了','阿哲：回来吗\n阿哲：我准备锁门了\n阿哲：你回个字也行'];
  return ['今日小结',daySummary(day,choices,variables)+'\n23:00，宿舍的窗子一起暗了。'];
}

export function installSchoolDay({career,race,clearInput,focusStage,closeSettings,resetView,pauseTrial,available,getSkin}) {
  const ui=Object.fromEntries(['Entry','Start','Restart','Dialog','Close','Title','Text','Actions','Trip','Board','Skip','Pause','Exit'].map(key=>[key,document.getElementById('school'+key)]));
  const progress=profile=>createCareerStore(bindGameplayProfile(profile),()=>worldState.hooks.scheduleSave?.());
  const personal=progress(personalProfileId);
  let profileId=personalProfileId,store=personal;
  let runner,job,bus,day,opening=false,owned=false,previousCampus,previousSave=0,elapsed=0,minute,unlisten,notice=false;
  let diary,performanceScene,phone,view,replyOption,status;
  const refreshMail=()=>{if(phone?.update())checkpoint();};
  const lookup=id=>campusEvents.find(e=>e.id===id);
  const mission=()=>lookup(diary?.active);
  const distance=id=>gap(id,race.rider.position);
  const destination=task=>{
    if(task==='food')return 'jh';
    if(task==='lesson')return morning()?day.course.node:'';
    if(task!=='roam')return rules.tasks[task];
    const event=mission();
    if(!event)return beforeRollEnds()?day.course.node:'';
    return event.mode==='shuttle'&&!diary.boarded?event.origin:event.via&&!diary.via?event.via:event.target;
  };
  const enabled=()=>getActiveCampus()==='whut' && !worldState.onlineRoom && race.phase==='free' &&
    getGameplayProfileId()===profileId && available();
  const graph=()=>getCampusProvider('whut','whut-1').buildNetwork();
  const canStep=()=>job&&runner&&enabled()&&race.gameplay.active?.attemptId===job.id;
  const freeRide=()=>!runner&&!bus&&!race.paused&&!race.gameplay.active&&enabled();
  const phase=()=>lessonPhase(day,diary,minute);
  const beforeRollEnds=()=>phase()==='upcoming'||phase()==='roll';
  const morning=()=>beforeRollEnds()||phase()==='late';
  function locate(position,heading) {
    Object.assign(race.rider,{position,heading,speed:0,steering:0,throttle:0,brake:0,yawRate:0,lean:0,slip:0,
      sprinting:false,stationaryBrake:0,trafficKick:null,terrainContact:undefined,terrainPitch:undefined});
    race.previousRiderPose=null;
    race.accumulator=0;
    race.moved=true;
  }
  function entry() {
    ui.Entry.hidden=getActiveCampus()!=='whut'||Boolean(worldState.onlineRoom);
    if(ui.Entry.hidden)return;
    const saved=store.read().runs[runId];
    const busy=!runner&&(!enabled()||Boolean(race.gameplay.active));
    setText(ui.Start,t(runner?'退出剧情':busy?'请先结束活动':saved&&!saved.finished?'继续剧情':'开启剧情'));
    ui.Start.disabled=busy;
    ui.Restart.hidden=!saved||busy;
  }
  function snapshot() {
    const {position,heading}=race.rider;
    return {elapsed,minute,position,heading,notice,diary:structuredClone(diary),foodLeft:job?.task==='food'?CampusCourier.remaining:null,
      aboard:bus?{start:bus.start,end:bus.end,time:bus.time}:null};
  }
  function checkpoint() {
    if(!runner||!job)return;
    runner.checkpoint(job.id,snapshot());
    previousSave=elapsed;
  }
  function exit() {
    checkpoint();
    performanceScene?.dispose();
    performanceScene=null;
    const active=runner;
    runner=null;
    phone=null;
    unlisten?.();
    unlisten=null;
    active?.close();
    profileId=personalProfileId;store=personal;
    job=bus=null;
    delete race.storyMinute;
    ui.Dialog.close();
    ui.Trip.hidden=true;
    clearInput();
    entry();
    resetView();
  }
  function panel(title,text,buttons,scene=false,stations=false) {
    clearInput();
    ui.Close.hidden=!runner||view?.node.id==='summary';
    const meta=ui.Dialog.querySelector('.school-head');
    meta.hidden=!runner;
    if(runner)meta.querySelector('small').textContent=(en()?'Day '+(day.day+1):day.label)+'　'+clock(minute);
    ui.Dialog.classList.toggle('stations',stations);
    ui.Dialog.classList.toggle('scene',scene);
    ui.Title.textContent=t(title).replace(/^\d\d:\d\d　/,'');
    ui.Text.hidden=!text;
    ui.Text.textContent=t(text);
    ui.Actions.replaceChildren(...buttons.map(([label,click,highlight,detail])=>{
      const b=document.createElement('button');
      b.type='button'; b.textContent=t(label);
      b.className='action';
      if(highlight)b.classList.add('route-stop');
      if(detail){
        const info=document.createElement('span');
        info.textContent=detail;
        b.append(info);
      }
      b.onclick=()=>{if(ui.Dialog.open&&b.isConnected){ui.Dialog.close();click();}};
      return b;
    }));
    ui.Dialog.showModal();
    ui.Title.focus({preventScroll:true});
    ui.Dialog.scrollTop=0;
  }
  function route(task) {
    const target=destination(task);
    return target&&schoolDirections(graph(),target,race.worldQuery.trafficElevation);
  }
  function showScene(node,viewId) {
    const owner=runner;
    const replay=node.id==='encore';
    const finish=()=>{
      if(runner!==owner||!owner.advance(viewId))return;
      performanceScene?.dispose();
      performanceScene=null;
      const cost=outing.gameMinutes[replay?1:0];
      minute=Math.max(minute,Math.min(rules.lightsOut,minute+cost));
      diary.done.game=day.day;
      store.transact(draft=>{
        const run=draft.runs[runId];
        Object.assign(run.variables,snapshot());
        run.viewRevision++;
        return true;
      });
      resetView();
      present();
    };
    clearInput();
    performanceScene=openArcade({skin:getSkin(),replay,en:en(),finish,exit});
  }
  function present() {
    if(!runner||performanceScene)return;
    view=runner.readView();
    const {node,viewId,finished,choices,variables}=view;
    ui.Trip.hidden=true;
    status=undefined;
    if(finished)return exit();
    phone.update();
    race.storyMinute=minute;
    if(node.type==='choice') {
      if(node.presentation==='phone'){
        const option=replyOption??'open';
        replyOption=null;
        if(runner.choose(viewId,option))present();
        return;
      }
      let [title,text]=message(node.id,day,choices,variables);
      if(node.id==='again'){
        title=title.replace('20:28',clock(minute));
        if(minute<library.early)text=en()?'Zhe: Thought you were going to class?':'阿哲：你说的就一把是指从开门打到关门吗';
      }
      if(node.id==='game'&&diary.done.game===day.day-1)text=en()?'It’s you again! One more game?':'朋友一眼就认出那顶头盔。“昨天说的最后一把，今天还算数吗？”';
      const options=node.options.filter(o=>!['learn','study'].includes(o.optionId)||canStudy(minute,diary.studied));
      panel(title,text,options.map(o=>{
        const cost=o.optionId==='one'?outing.gameMinutes[0]:o.optionId==='last'?outing.gameMinutes[1]:0;
        return [t(o.text)+(cost?(en()?' (':'（')+cost+(en()?' min)':' 分钟）'):''),()=>{
        if(!runner?.choose(viewId,o.optionId))return;
        if(node.id==='summary'&&o.optionId==='next')open(false,profileId);
        else present();
      }];}),true);
    } else if(node.type==='dialogue') {
      if(node.id==='show'||node.id==='encore')return showScene(node,viewId);
      if(node.id==='unread'||node.id==='last'){
        if(runner.advance(viewId))present();
        return;
      }
      const event=node.id==='report'&&lookup(diary.last);
      const title=event?(en()?event.en:event.title):t(node.speaker);
      const body=node.id==='quiet'&&diary.studyMinutes?(en()?'Studied for '+diary.studyMinutes+' minutes.':'学了 '+diary.studyMinutes+' 分钟。')+'\n'+t(node.text):node.text;
      panel(title,event?reply(event,diary.miss,en()):body,[['知道了',()=>{if(runner.advance(viewId))present();}]],true);
    } else if(node.type==='activity') {
      opening=true;
      let result;
      try {result=runner.start(viewId);} finally {opening=false;}
      if('reason' in result)return panel('暂时无法出发','请先结束当前活动。',[['返回骑行',exit]]);
      if(node.action==='courier') {
        job={id:result.attemptId,task:'food',hold:0,directions:route('food')};
        if(variables.foodLeft!=null)CampusCourier.remaining=variables.foodLeft;
      }
      ui.Exit.hidden=false;
      job.travel=race.rider.travel;
      ui.Pause.textContent=t('暂停');
      ui.Skip.hidden=ui.Board.hidden=true;
      ui.Trip.hidden=false;
      checkpoint();
      focusStage();
    }
  }
  race.gameplay.register('campus-ride',request=>{
    if(!opening||!runner||!enabled()||race.gameplay.active||!schoolTask(request?.task)||
      request.mapRevision!=='whut-1'||request.profileId!==profileId)return null;
    return {
      profileId:request.profileId,snapshot:{task:request.task,mapId:'whut',mapRevision:request.mapRevision},
      start({attemptId}) {
        job={id:attemptId,task:request.task,directions:route(request.task),hold:0,
          visitedMall:Boolean(runner.readView().choices.game)};
      },
      setPaused:setRidePaused,
      release(result) {
        if(job?.id!==result.attemptId)return;
        race.paused=false;
        clearInput();
        if(bus)leaveBus(bus.start);
        ui.Trip.hidden=true;
      },
    };
  });
  function onResult(result) {
    if(job?.id!==result.attemptId)return;
    const food=job.task==='food';
    job=null;
    if(owned)return;
    if(food&&result.status!=='cancelled') {
      if(result.status==='completed')diary.done.favour=day.day;
      phone.conclude('lunch',result.status);
      store.transact(draft=>{
        const run=draft.runs[runId];
        if(run.lastAttemptId!==result.attemptId)return false;
        Object.assign(run.variables,snapshot());
        run.viewRevision++;
        return true;
      });
      present();
    } else {
      const old=runner;
      runner=phone=null;
      unlisten?.();
      delete race.storyMinute;
      ui.Trip.hidden=true;
      ui.Dialog.close();
      queueMicrotask(()=>{old?.close();entry();});
    }
  }
  function settle(status,arrived=job.task) {
    if(!canStep())return;
    owned=true;
    try {
      if(arrived==='lesson'){diary.done.class=day.day;phone.conclude('seat',status);}
      if(arrived==='meet'||arrived==='move')phone.conclude('notice',status);
      if(arrived==='study')phone.conclude('library',status);
      if(arrived==='outing')phone.conclude(diary.last,diary.miss?'failed':'completed');
      if(arrived==='study')diary.studied=true;
      const late=arrived==='lesson'?{late:status==='failed'}:{};
      // Only an explicit change of plan abandons a delivery. Save/exit still resumes it.
      const delivery=job.task==='food'?{landmarkId:'jianhu'}:{};
      race.gameplay.finish(job.id,status,{...snapshot(),...late,...delivery,timeMs:Math.round(elapsed*1000),arrived});
    } finally {owned=false;}
    present();
  }
  function setRidePaused(paused) {
    race.paused=paused;
    setText(ui.Pause,t(paused?'继续':'暂停'));
  }
  const atArcade=()=>distance('mall')<=rules.arrive&&Math.abs(race.rider.speed)<=rules.stop;
  let arcadeId='',secondTake=false;
  race.gameplay.register('campus-arcade',()=>{
    if(!freeRide()||!atArcade()||performanceScene||race.paused)return null;
    return {
      profileId:getGameplayProfileId(),snapshot:{mapId:'whut',mapRevision:'whut-1'},
      start({attemptId}){
        arcadeId=attemptId;
        clearInput();
        performanceScene=openArcade({skin:getSkin(),replay:secondTake,en:en(),
          finish:()=>race.gameplay.finish(attemptId,'completed',{}),
          exit:()=>race.gameplay.cancel(attemptId,'exit')});
      },
      release(result){
        if(result.attemptId!==arcadeId)return;
        if(result.status==='completed')secondTake=!secondTake;
        performanceScene?.dispose();performanceScene=null;arcadeId='';
        resetView();focusStage();
      },
    };
  });
  function updateBoardButton(station) {
    const hidden=!station;
    if(ui.Board.hidden!==hidden)ui.Board.hidden=hidden;
    if(!station)return;
    // A single button docks in the story HUD, or stands alone during free riding.
    if(!runner&&ui.Board.parentElement===ui.Trip)ui.Trip.parentElement.before(ui.Board);
    setText(ui.Board,station==='mall'?(en()?'Play Dila DX':'打滴蜡DX'):runner?t('上车'):t(rules.stops[station])+'　'+t('上车'));
  }
  function leaveBus(stop) {
    bus=null;
    ui.Skip.hidden=true;
    ui.Exit.hidden=false;
    clearInput();
    if(getActiveCampus()==='whut'){
      locate(point(stop),toward(stop,rules.faces[stop]));
      resetView();
    }
  }
  // Only free riding needs a new attempt. A story trip belongs to its current task.
  race.gameplay.register('campus-shuttle',request=>{
    const {start,end}=request??{};
    if(!freeRide()||!validShuttleTrip(start,end)||
      nearbyStop(race.rider.position)!==start)return null;
    return {
      profileId:getGameplayProfileId(),snapshot:{mapId:'whut',mapRevision:'whut-1',start,end},
      start({attemptId}){board(start,end,0,attemptId);},
      setPaused:setRidePaused,
      release(result){
        if(bus?.attemptId!==result.attemptId)return;
        race.paused=false;
        ui.Trip.hidden=true;
        leaveBus(result.status==='completed'?end:start);
      },
    };
  });
  function board(start,end,time=0,attemptId) {
    if(!attemptId&&(!canStep()||bus||race.paused||!validShuttleTrip(start,end)))return;
    const trip=boardShuttle(graph(),start,end);
    if(runner){
      const event=mission();
      if(event?.mode==='shuttle')diary.boarded=end===event.target;
      if(event?.mode==='sprint'||event?.mode==='slow')diary.over=true;
    }
    bus={...trip,time:Math.max(0,Math.min(time,trip.duration)),attemptId};
    ui.Exit.hidden=!runner;
    ui.Board.hidden=true;
    ui.Trip.hidden=ui.Skip.hidden=ui.Pause.hidden=false;
    setText(ui.Pause,t('暂停'));
    clearInput();
    checkpoint();
    resetView();
  }
  function advance(dt) {
    elapsed+=dt;
    // Aboard the shuttle the ordinary riding frame is suspended. Charge the
    // delivery clock once here, including any skipped part of the trip.
    if(bus&&job.task==='food'){
      CampusCourier.remaining=Math.max(0,CampusCourier.remaining-dt);
      CampusCourier.elapsedMs+=dt*1000;
    }
    minute=schoolTime(minute,dt,diary.done.class===day.day);
    refreshMail();
    race.storyMinute=minute;
  }
  function alight(skip,changingPlans=false) {
    if(bus?.attemptId&&!race.paused){
      race.gameplay.finish(bus.attemptId,'completed',{skipped:skip});
      return;
    }
    if(!bus||!canStep()||race.paused)return;
    if(skip)advance(bus.duration-bus.time);
    leaveBus(bus.end);
    job.station=null;
    job.travel=race.rider.travel;
    job.directions=route(job.task);
    if(job.task==='food'&&CampusCourier.remaining<=0){
      race.gameplay.finish(job.id,'failed',{reason:'courier-timeout'});
      return;
    }
    if(changingPlans)return;
    if(job.task==='walk')settle('completed');
    else checkpoint();
  }
  function open(restart,profile=personalProfileId) {
    if(runner)exit();
    if(!enabled()||race.gameplay.active)return;
    profileId=profile;
    store=profile===personalProfileId?personal:progress(profile);
    ui.Board.hidden=true;
    if(ui.Board.parentElement!==ui.Trip)ui.Skip.before(ui.Board);
    closeSettings();
    const saved=store.read().runs[runId];
    const old=saved?.variables??{};
    const next=saved?.finished&&!restart;
    const index=Number.isSafeInteger(old.day)&&old.day>=0?old.day:0;
    const legacyRoom=!!(saved&&!next&&(saved.packageVersion!=='4'||old.legacyRoom));
    const pinned=saved&&!next?(old.course??'math'):undefined;
    day=scheduleDay(index+(next?1:0),Number.isInteger(old.seed)?old.seed:daySeed(),pinned,old.diary?.decisions);
    if(legacyRoom){
      day.course={...courseFor(0,day.seed)};
      day.moved=false;
    }
    diary=newDiary(old.diary,!(restart||next));
    if(restart)for(const [id,decision] of Object.entries(diary.decisions))if(decision.day===day.day)delete diary.decisions[id];
    if(restart)for(const ledger of [diary.done,diary.skipped,diary.history])for(const key of Object.keys(ledger))
      if(ledger[key]===day.day)delete ledger[key];
    if(saved&&(restart||next))store.transact(draft=>{
      const run=draft.runs[runId];
      if(run.packageId!==runId)return false;
      run.nextTask=null;
      delete run.mail;
      Object.assign(run,{chapterId:'morning',nodeId:'roam',choices:{},completedChapters:[],lastAttemptId:null,
        finished:false,variables:{day:day.day,seed:day.seed},viewRevision:run.viewRevision+1});
      return true;
    });
    const story=whutStory(day);
    const migration=schoolMigration(story,['3','2'].includes(saved?.packageVersion)?saved.packageVersion:'1');
    runner=career.open(story,{runId,migration,profileId,localActions:schoolActions});
    unlisten=race.gameplay.subscribe(onResult);
    store.transact(draft=>{
      const run=draft.runs[runId];
      Object.assign(run.variables,{seed:day.seed,day:day.day,course:day.course.id,legacyRoom,meeting:day.meeting,cancelled:day.cancelled,diary:structuredClone(diary)});
      run.viewRevision++;
      return true;
    });
    const {variables:v}=runner.readView();
    previousSave=elapsed=Number(v.elapsed)||0;
    minute=Number(v.minute)||day.course.start;
    notice=v.notice===true;
    if(saved&&['1','2'].includes(saved.packageVersion)&&!next&&!restart){
      if(['walk','lesson'].includes(saved.nodeId))minute=rules.morning+elapsed*(rules.deadline-rules.morning)/rules.limit;
      const legacy={noon:rules.times.lunch,lunch:rules.times.lunch,notice:rules.times.meeting,evening:rules.times.evening,library:rules.times.evening};
      minute=Math.max(minute,legacy[saved.nodeId]??0);
    }
    const owner=runner;
    phone=schoolPhone({day,diary,story,en,t,copy:message,checkpoint,depart,point,
      state:()=>({valid:runner===owner&&canStep(),owner:job?.id,task:job?.task,minute,elapsed,
        choices:view.choices,variables:view.variables,aboard:!!bus})});
    if(Array.isArray(v.position)&&v.position.length===3&&v.position.every(Number.isFinite)&&Number.isFinite(v.heading)&&
      race.worldQuery.safeToRide(v.position[0],v.position[2],true))locate([...v.position],v.heading);
    else locate(point('dorm'),toward('dorm','nh'));
    resetView();
    entry();
    present();
    if(v.aboard&&Number.isFinite(v.aboard.time))board(v.aboard.start,v.aboard.end,v.aboard.time);
  }
  ui.Start.onclick=()=>runner?exit():open(false);
  ui.Restart.onclick=()=>open(true);
  ui.Exit.onclick=exit;
  ui.Close.onclick=()=>{if(!ui.Close.hidden&&ui.Dialog.open)exit();};
  ui.Dialog.oncancel=e=>{
    e.preventDefault();
    if(!runner||job){ui.Dialog.close();focusStage();return;}
    // A scene has an explicit continue/exit button. Escape never picks an answer.
  };
  ui.Skip.onclick=()=>alight(true);
  ui.Pause.onclick=()=>{pauseTrial();ui.Pause.textContent=t(race.paused?'继续':'暂停');};
  function depart(id,at,option,keepEvent=false){
    if(!canStep()||race.paused||ui.Dialog.open)return;
    const owner=job.id;
    if(bus)alight(true,true);
    if(!canStep()||job.id!==owner)return;
    if(id==='goLesson'&&!morning())return;
    if(!keepEvent&&diary.active){
      diary.skipped[diary.active]=day.day;
      phone.conclude(diary.active,'cancelled');
      diary.active='';
    }
    if(job.task==='food'){
      phone.conclude('lunch','cancelled');
      settle('cancelled','free');
      if(!canStep()||job.task!=='roam')return;
    }
    minute=Math.max(minute,at);
    replyOption=option;
    settle('completed',id);
  }
  function updateMessage(task,range){
    const moved=Math.max(0,race.rider.travel-job.travel);
    job.travel=race.rider.travel;
    if(!['roam','mall','study','browse'].includes(task)||diary.active)return;
    if(checkMessages(day,diary,minute,elapsed,range>rules.nearTurn?moved:0,distance)){
      phone.update();
      checkpoint();
    }
  }
  ui.Board.onclick=()=>{
    if(bus||race.paused||ui.Dialog.open||!(runner?canStep():freeRide()))return;
    if(atArcade()){
      if(!runner)race.gameplay.request('campus-arcade',{});
      else if(!mission()&&job.task!=='food')depart('mall',minute);
      return;
    }
    const station=nearbyStop(race.rider.position);
    if(!station)return;
    const owner=job?.id;
    const event=runner?mission():null;
    const required=event?.mode==='shuttle'&&!diary.boarded?event.target:'';
    const goal=required||(runner?destination(job.task):'');
    const chosen=runner&&(event||job.task!=='roam'&&job.task!=='walk'&&
      !(job.task==='home'&&view.choices.again==='last'));
    const blocked=event&&['slow','sprint'].includes(event.mode);
    const meters=(stop,target)=>gap(target,point(stop));
    const marked=chosen&&!blocked?usefulStop(station,goal,shuttleStops,meters,required):'';
    const options=shuttleStops.filter(s=>s!==station).map(s=>[t(rules.stops[s]),()=>{
      if(owner){if(job?.id===owner)board(station,s);}
      else race.gameplay.request('campus-shuttle',{start:station,end:s});
    },s===marked,goal?Math.round(meters(s,goal))+(en()?' m':' 米'):'']);
    const name=!goal?'':required?t(rules.stops[required]):job.task==='food'?t('鉴湖站'):event?(en()?event.en:event.title):
      goal===day?.course.node&&morning()?t(day.course.name):t(rules.names[job?.task]??'');
    const note=blocked?ruleText(event,en()):goal?(en()?'Distance to '+name:'下车后到'+name+'的直线距离'):'';
    panel(t(rules.stops[station]),note,[...options,['继续骑行',focusStage]],false,true);
  };
  // A station shortcut belongs to ordinary travel. Release the story before
  // travel moves the rider, so the next shuttle frame cannot undo the move.
  document.getElementById('travel').addEventListener('click',()=>{
    if(runner)exit();
    else if(bus?.attemptId)race.gameplay.cancel(bus.attemptId,'travel');
  },true);
  addEventListener('pagehide',checkpoint);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)checkpoint();});
  function libraryVisit(){
    const owner=job.id;
    const leave=()=>{if(canStep()&&job.id===owner)depart('free',minute);};
    const start=Math.max(library.opens,Math.ceil(minute));
    const options=diary.studied?[]:studyOptions(minute);
    const lines=options.map(end=>{
      const length=end-start;
      const label=en()?'Study '+length+' min':'学 '+length+' 分钟';
      return [label,()=>{
        if(!canStep()||job.id!==owner||diary.studied||!studyOptions(minute).includes(end))return;
        minute=end;
        diary.studyMinutes=length;
        settle('completed','study');
      },false,clock(end)+(en()?' end':' 结束')];
    });
    const text=diary.studied?(en()?'Already studied today.':'今天已经自习过了。'):
      minute<library.early?(en()?'Evening study starts at 19:10.':'晚自习 19:10 开始，18:30 可以进来找座。'):
      !lines.length?(en()?'Closing time.':'快闭馆了，明天再来吧。'):
      minute<library.opens?(en()?'Wait for a seat until 19:10, then study?':'先找个座位，等到 19:10 再学？'):
      (en()?'How long? Closing at 22:30.':'学多久？今晚 22:30 闭馆。');
    panel(t('南湖图书馆'),text,[...lines,['继续骑行',leave]],true);
  }
  function navigate(dt) {
    const {position,heading,speed}=race.rider;
    const {task}=job;
    const food=task==='food';
    const slow=Math.abs(speed)<=rules.stop;
    const event=mission();
    if(event?.mode==='slow'&&Math.abs(speed)>outing.speed)diary.over=true;
    if(event?.via&&!diary.via&&distance(event.via)<rules.arrive) {
      diary.via=true;job.directions=route(task);checkpoint();
    }
    const goal=destination(task),range=goal?distance(goal):Infinity;
    // The automatic route ends with roll call. Riding to class still works until dismissal.
    const lateArrival=task==='roam'&&!event&&!goal&&phase()==='late'&&distance(day.course.node)<=rules.arrive;
    updateMessage(task,range);
    if(task==='lesson'&&!morning())return settle('completed','free');
    if(task==='roam'&&!event&&job.goal!==goal){job.goal=goal;job.directions=route(task);job.hold=0;}
    const atMall=!food&&!event&&(task==='mall'||!job.visitedMall&&minute<rules.lightsOut)&&atArcade();
    const waiting=event?.mode==='shuttle'&&!diary.boarded||event?.via&&!diary.via;
    const reached=!waiting&&slow&&(range<=rules.arrive||lateArrival);
    const limit=event?sprintLimit(event,gap(event.target,point(event.origin))):0;
    const seconds=(limit||0)-elapsed+diary.started;
    job.hold=atMall||reached?job.hold+dt:0;
    if(atMall&&job.hold>=rules.hold) {
      if(event){diary.skipped[event.id]=day.day;diary.active='';}
      return settle('completed','mall');
    }
    if(event&&((limit&&seconds<0&&slow)||reached&&job.hold>=(event.mode==='stay'?outing.wait:rules.hold))){
      const ok=!diary.over&&(!limit||seconds>=0);
      if(recordEvent(diary,event,day.day,ok))return settle('completed','outing');
    }
    if(!food&&!event&&task!=='walk'&&reached&&job.hold>=rules.hold) {
      if(lateArrival||((task==='roam'||task==='lesson')&&goal===day.course.node&&morning())){
        return settle(phase()==='late'?'failed':'completed','lesson');
      }
      if(task==='meet'&&meetingPlace(day,minute)==='east'){
        settle('completed','free');
        return panel(en()?'Venue change':'地点变更',en()?'Meet at East Teaching 4.':'周会改到东院教四楼，请看项目群。',[['知道了',focusStage]],true);
      }
      if((task==='meet'||task==='move')&&minute<rules.times.meeting){
        if(status)status.hint=en()?'Meeting at 14:35':'14:35 开会，可以先逛逛';
        return;
      }
      if(task==='browse'&&canStudy(minute,diary.studied))return settle('completed','goStudy');
      if(task==='study'||task==='browse')return libraryVisit();
      if(task==='home'&&minute<rules.lightsOut){
        const owner=job.id;
        return panel(t('智园宿舍'),en()?'Rest until 23:00?':'要休息到 23:00 吗？',[
          [en()?'Rest until 23:00':'休息到 23:00',()=>{if(job?.id===owner)depart('sleep',rules.lightsOut);}],
          ['继续骑行',()=>{if(job?.id===owner)depart('free',minute);}],
        ],true);
      }
      if(task==='mall'&&!atMall)return settle('completed','free');
      return settle('completed',task);
    }
    job.station=nearbyStop(position);
    updateBoardButton(!food&&!event&&atArcade()?'mall':job.station);
    ui.Skip.hidden=true;
    const nav=job.directions?.update?.(position,speed);
    job.line=nav?.line;
    const remain=rollSeconds(minute);
    const lesson=(task==='roam'||task==='lesson')&&!event&&goal===day.course.node&&morning();
    const late=lesson&&phase()==='late';
    const time=lesson&&!late?clock(Math.max(0,remain)):clock(minute);
    const name=lesson?day.course.name:food?'送午饭到鉴湖站':event?(en()?event.en:event.title):rules.names[task];
    const label=lesson?(late?'':'08:00　')+(en()?day.course.en:day.course.subject)+'　':'';
    const title=label+t(name)+(goal?'　'+Math.ceil(range)+(en()?' m　':' 米　'):'　')+
      (late?(en()?'Late, ends 09:00　':'已迟到，09:00 下课　'):lesson?(en()?'Roll call 08:05　':'08:05 点名　'):'')+time;
    const cue=nav?.cue;
    let hint=nav?t('前行')+'　'+t(nav.street):'';
    if(event)hint=(diary.over?(en()?'Oops　':'翻车了　'):'')+ruleText(event,en())+(limit?' '+clock(Math.max(0,seconds)):'');
    if(lesson&&elapsed>=rules.reminderAt&&remain>rules.noticeCooldown&&!notice) {
      notice=true;
      job.until=elapsed+rules.noticeCooldown;
      checkpoint();
    }
    if(lesson&&!late&&elapsed<job.until)hint=day.moved?(en()?'Room change: ':'临时换地点，去')+t(day.course.name):day.notice;
    if(event?.mode==='stay'&&reached)hint=ruleText(event,en())+'　'+Math.ceil(outing.wait-job.hold);
    else if(job.station)hint=t(rules.stops[job.station])+(en()?'　Board here':'　可上车');
    else if(range<rules.nearTurn||atMall)hint=slow?'已到达，稍候…':'按 S 或刹车键停稳';
    else if(task==='home'&&minute>=rules.lightsOut)hint='宿舍已断电';
    if(cue&&range>rules.nearTurn&&!atMall){
      const turn=t(cue.turn>0?'右转':'左转');
      const meters=Math.ceil(cue.distance/5)*5;
      const prompt=cue.now?(en()?turn+' now':'现在'+turn):
        (en()?turn+' in '+meters+' m':'前方 '+meters+' 米'+turn);
      hint=prompt+(event?'　'+hint:'');
    }
    const place=lesson?day.course.place:({main:'hall',horse:'pegasus',teach4:'east',mall:'mall',dorm:'dorm',library:'library',jh:'jianhu'})[goal];
    status=goal&&view.node.status?{id:job.id+':'+goal,title,hint:t(hint),angle:nav?nav.heading-heading:undefined,place}:undefined;
  }
  function tick(dt) {
    if(!runner&&!bus&&getActiveCampus()!=='whut'&&ui.Entry.hidden&&ui.Board.hidden){previousCampus=null;return;}
    const state=[getActiveCampus(),!!worldState.onlineRoom,race.phase,!!race.gameplay.active,available(),getGameplayProfileId(),getLanguage()].join();
    if(previousCampus!==state){previousCampus=state;entry();}
    if(!runner&&!bus){
      if(arcadeId&&!enabled())race.gameplay.cancel(arcadeId,'unavailable');
      updateBoardButton(freeRide()&&(atArcade()?'mall':nearbyStop(race.rider.position)));
      return;
    }
    if(!enabled())return bus?.attemptId?race.gameplay.cancel(bus.attemptId,'unavailable'):exit();
    if(race.paused||!dt||ui.Dialog.open||performanceScene)return;
    if(!job&&!bus)return;
    ui.Pause.hidden=false;
    if(runner)advance(bus?Math.min(dt,bus.duration-bus.time):dt);
    if(bus) {
      bus.time+=dt;
      if(bus.time>=bus.duration)return alight(false);
      const {p,heading,remaining}=bus.sample(bus.time);
      locate([p[0],ROAD_Y+race.worldQuery.rideElevation(p[0],p[2]),p[2]],heading);
      const title=(en()?'Shuttle → ':'校车　→　')+t(rules.stops[bus.end]);
      const speed=(bus.sample(Math.max(0,bus.time-.1)).remaining-remaining)*36;
      status={id:bus.attemptId??job.id+':bus',title,hint:Math.round(speed)+' km/h　'+Math.ceil(remaining)+(en()?' m　ETA ':' 米　')+clock(Math.ceil(bus.duration-bus.time))+(en()?'':' 后到站')};
      ui.Board.hidden=true;
      ui.Skip.hidden=false;
    } else navigate(dt);
    if(runner&&elapsed-previousSave>=rules.saveEvery)checkpoint();
  }
  return {tick,
    work:{id:runId,title:()=>t('武理的一天'),active:()=>!!runner,
      available:()=>getActiveCampus()==='whut'&&!worldState.onlineRoom&&available()&&race.phase==='free'&&(!race.gameplay.active||canStep()),
      activate(profile){if(runner&&profile===profileId){closeSettings();return;}open(false,profile);}},
    get controls(){return !ui.Trip.hidden;},get status(){return status;},
    get phone(){return runner&&job?phone:null;},
    get weather(){return runner?(minute>=rules.nightStart?'night':day.rain?'rain':minute>=outing.sunset?'sunset':'day'):undefined;},
    get rainAfterDark(){return Boolean(runner&&day.rain&&minute>=rules.nightStart);},
    get ambience(){return runner&&!ui.Dialog.open&&!performanceScene?{rain:day.rain,
      bell:!!job?.station&&!bus&&minute<rules.nightStart}:null;},
    get dormBlackout(){return Boolean(runner)&&minute>=rules.lightsOut;},
    get riding(){return Boolean(bus);},get dialogue(){return ui.Dialog.open||Boolean(performanceScene);},
    get line(){return bus?null:job?.line;},
    get target(){return job&&!bus&&job.task!=='food'&&destination(job.task)?point(destination(job.task)):null;}};
}
