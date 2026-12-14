// @ts-check
import { outing } from './whut-events.js';
import { randomSource } from '../core/math.js';

/** Times are game minutes. Motion, waiting and arrival use simulated seconds. */
export const schoolDay=Object.freeze({
  lightsOut:23*60, morning:7*60+56, limit:210, arrive:10, stop:1.15, stationRadius:22, cruise:16, accel:2.5, layover:1.6, saveEvery:4,
  nightStart:19*60,dayLength:7,reroute:28,nearTurn:17,advance:10,hold:.65,reminderAt:27,noticeCooldown:18,
  homePace:.25,dormTime:22*60+57,regular:0,extraChance:.42,closedChance:.18,
  times:{lunch:11*60+48,meeting:14*60+35,evening:19*60+10,one:20*60+28,again:22*60+46,library:21*60+15},
  stops:{nh:'南湖智园站',jh:'鉴湖站',westBus:'西院站',eastBus:'东院站'},
  faces:{nh:'west',jh:'main',westBus:'horse',eastBus:'teach4'},
  links:['nh west boW bo boE ridge east circle portal mouth exit turn plaza bend jh jhWest jhN ballN inc parkN parking gate1 trackE rose dining pegW horse wut westBus luo eastDoor eastPlaza eastClass teach4 eastBus'],
  tasks:{roam:'',walk:'nh',lesson:'main',meet:'horse',move:'teach4',study:'library',mall:'mall',home:'dorm'},
  names:{roam:'自由骑行',walk:'智园站',lesson:'鉴湖主楼',meet:'飞马广场',move:'东院教四楼',study:'南湖图书馆',mall:'佰港城入口',home:'智园宿舍'},
});
/** @typedef {keyof typeof schoolDay.tasks} TaskId */
/** @typedef {ReturnType<typeof scheduleDay>} SchoolSchedule */
/** @typedef {import('../race/story-package.js').StoryNode} Node */
/** @param {unknown} id @returns {id is TaskId} */
export function schoolTask(id) {
  return typeof id==='string'&&Object.hasOwn(schoolDay.tasks,id);
}
/** The first day teaches the route. Each following week draws its own extra meetings.
 * @param {number} day @param {number} seed */
export function scheduleDay(day,seed) {
  // Avalanche adjacent days before the shared linear generator's first draw.
  let key=(seed+Math.imul(day,0x9e3779b9))>>>0;
  key=Math.imul(key^(key>>>16),0x85ebca6b);
  key=Math.imul(key^(key>>>13),0xc2b2ae35);
  const rng=randomSource((key^(key>>>16))>>>0);
  const weekday=day%schoolDay.dayLength;
  const regular=weekday===schoolDay.regular;
  const extra=!regular&&rng()<schoolDay.extraChance;
  const meeting=day===0?'meet':regular||extra?['meet','online','move','cancel'][Math.floor(rng()*4)]:'none';
  const cancelled=day>0&&rng()<schoolDay.closedChance;
  const notice=rng()<.5?'临时点名改成了按座位点。别坐到隔壁班！':'同桌发来定位，教室在台阶上面，车停楼下。';
  return {day,seed,weekday,regular,extra,meeting,cancelled,notice,rain:day>0&&rng()<outing.rainChance,hidden:rng()<outing.rare,
    label:'第 '+(Math.floor(day/7)+1)+' 周　周'+'一二三四五六日'[weekday]};
}

/** @param {TaskId} id @param {string} next @returns {import('../race/story-package.js').ActivityNode} */
function ride(id,next) {
  const branches=/** @type {import('../race/story-package.js').StoryBranch[]} */([]);
  for(const [equals,to] of Object.entries({mall:'game',free:'roam',outing:'report',roll:'roll',lunch:'lunch',
    notice:'notice',library:'library',goMall:'mall',goHome:'home',goStudy:'study',sleep:'summary'}))
    branches.push({status:'completed',fact:'arrived',equals,next:to});
  branches.push({status:'completed',next});
  if(id==='lesson')branches.push({status:'failed',next:'late'});
  return {type:'activity',id,action:'campus-ride',parameters:{mapId:'whut',mapRevision:'whut-1',task:id},
    branches,fallback:id};
}
/** @param {string} id @param {string} speaker @param {string} text @param {string} next @returns {Node} */
const say=(id,speaker,text,next)=>({type:'dialogue',id,speaker,text,next});
/** @param {string} id @param {[string,string,string][]} choices @returns {Node} */
const choose=(id,choices)=>({type:'choice',id,options:choices.map(([optionId,text,next])=>({optionId,text,next}))});
/** @param {SchoolSchedule} schedule @returns {import('../race/story-package.js').StoryPackage} */
export function whutStory({meeting,cancelled}) {
  const afternoon=meeting==='none'?'library':'notice';
  const join=meeting==='online'?'online':meeting==='move'?'move':'meet';
  return {schemaVersion:1,id:'whut-day',version:'2',chapters:[{
    id:'morning',entry:'roll',nodes:[
      choose('roll',[['bus','去智园站坐校车','walk'],['ride','我自己骑','lesson'],['open','今天自由安排','roam'],['skip','翘掉早八，睡到午饭','roam']]),
      ride('walk','lesson'),ride('lesson',cancelled?'closed':'here'),
      say('here','同桌','你到得正好！老师刚念到你前面那个名字。','lunch'),
      say('closed','课代表 · 1 条未读','今天停课。消息发早了怕你没醒，特地等你到教室再发。','lunch'),
      say('late','同桌','点名结束了，靠窗那把椅子还给你留着。下次咱俩都把闹钟放在床下吧。','lunch'),
      ride('roam','roam'),say('report','校园消息','收到新回复。','roam'),
      choose('lunch',[['yes','帮带一份热干面','food'],['no','先顾好自己的午饭','pass'],['open','先去别处逛逛','roam']]),
      {type:'activity',id:'food',action:'courier',parameters:{mapId:'whut',mapRevision:'whut-1',landmarkId:'jianhu'},
        branches:[{status:'completed',next:'thanks'},{status:'failed',next:'cold'},
          {status:'cancelled',fact:'landmarkId',equals:'jianhu',next:'roam'}],fallback:'food'},
      say('thanks','室友','拿到了！你连筷子都带了，今天我帮你收衣服。',afternoon),
      say('cold','室友','面已经坨成饼了。没事，我本来也在纠结吃面还是吃饼。',afternoon),
      say('pass','室友','行，我自己下楼。顺便帮你给洗衣机里的衣服排个号。',afternoon),
      choose('notice',[['join',meeting==='online'?'点开会议链接':meeting==='move'?'改去东院教四楼':'赶去飞马广场',join],['decline','发请假消息','leave'],['open','先不回群消息','roam']]),
      ride('meet',meeting==='cancel'?'cancel':'minutes'),ride('move','minutes'),
      say('minutes','会议纪要','第一项，减少周会。第二项，下次开会聊聊怎么减少周会。','library'),
      say('cancel','项目群 · 刚刚','周会取消！可以在飞马广场原地拍一张合照，证明我们本来打算开会。','library'),
      say('online','项目群 · 语音转文字','“听得到吗？”\n“听得到。”\n“好，那今天就到这里。”','library'),
      say('leave','项目群','收到。纪要只有一行，发给你比念给你慢。','library'),
      choose('library',[['study','去图书馆自习','study'],['mall','绕去维佳佰港城','mall'],['open','今天没有安排','roam'],['back','现在就回去','home']]),
      ride('study','quiet'),ride('mall','quiet'),
      say('quiet','21:15　自习室','本来只想去图书馆给手机充电，结果顺手写完了作业。窗外的校车已经往回开了。','home'),
      choose('game',[['one','就打一把','show'],['learn','今天要学习','study'],['open','先去别处逛逛','roam']]),
      say('show','滴蜡DX','就打一把','unread'),
      say('encore','滴蜡DX','真是最后一把','last'),
      say('unread','20:28　宿舍群 · 7 条未读','室友问你在哪儿。你把“刚到”改成“快到了”，又把手机放回了口袋。','again'),
      choose('again',[['last','真是最后一把','encore'],['back','现在就回去','home'],['study','去补晚自习','study'],['open','先去别处逛逛','roam']]),
      say('last','22:46　宿舍群 · 23 条未读','一把变成了三把。手机还剩 6%，室友发来一张充电宝的照片，配文“我留着呢”。','home'),
      ride('home','summary'),
      choose('summary',[['next','再过一天','finish'],['stop','结束今天，继续骑行','finish']]),
      {type:'end',id:'finish'},
    ],
  }]};
}

/** Old saves referred to three chapters. Stable node IDs now live together so
 * that branch jumps can happen in either direction without a second engine.
 * @param {ReturnType<typeof whutStory>} story */
export function schoolMigration(story) {
  const nodes=Object.fromEntries(story.chapters[0].nodes.map(n=>[n.id,n.id]));
  return {fromVersion:'1',nodes:{...nodes,noon:'lunch',evening:'library'}};
}

/** @param {SchoolSchedule} schedule @param {Record<string,string>} choices @param {Record<string,unknown>} facts */
export function daySummary(schedule,choices,facts) {
  const log=/** @type {import('./whut-events.js').Diary|undefined} */(facts.diary);
  const count=Object.entries(log?.done??{}).filter(([id,d])=>/\d$/.test(id)&&d===schedule.day).length;
  const morning=log&&log.done.class!==schedule.day?'闹钟替你上了早八。':facts.late?'点名比你早到了一步。':schedule.cancelled?'准时赶到了一节停掉的课。':'早八点名，答了声“到”。';
  const meeting=schedule.meeting==='none'||!choices.notice?'群里难得安静。':choices.notice==='decline'?'周会请了假。':
    schedule.meeting==='online'?'线上周会只说了三个字。':schedule.meeting==='cancel'?'白跑了一趟飞马广场。':'开了一次关于减少周会的周会。';
  const fun=choices.again==='last'?'打了三次“最后一把”。':choices.game==='one'?'这次真的只打了一把。':log?.studied?'晚自习写完了作业。':'今天把时间留给了自己。';
  return morning+meeting+'\n'+fun+(log?.done.favour===schedule.day?'室友把你的衣服收好了。':choices.lunch==='no'?'下楼的室友给你留了杯豆浆。':'')+
    (count?'\n今日路上多了 '+count+' 件谈资。':'');
}
