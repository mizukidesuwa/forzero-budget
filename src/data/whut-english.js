// @ts-check
/** @type {Readonly<Record<string,string>>} */
export const schoolEnglish=Object.freeze({
  '今天自由安排':'Make my own plans','翘掉早八，睡到午饭':'Sleep until lunch','先去别处逛逛':'Go exploring',
  '先不回群消息':'Reply later','今天没有安排':'No plans','自由骑行':'Free ride','今日':'Today',
  '退出剧情':'Leave story','请先结束活动':'Finish the current activity first','继续剧情':'Resume story',
  '智园宿舍':'Zhiyuan halls','佰港城入口':'Mall doors','送午饭到鉴湖站':'Lunch　Jianhu',
  '选择目的地。下车后继续骑自己的车。':'Pick a stop. Your own ride will be waiting there.',
  '继续骑行':'Keep riding','暂时无法出发':'Cannot leave yet','请先结束当前活动。':'Finish your current activity first.',
  '返回骑行':'Back to ride','去智园站坐校车':'Take the shuttle','我自己骑':'Ride there','知道了':'Got it',
  '同桌':'Classmate','课代表':'Class rep',
  '你到得正好！老师刚念到你前面那个名字。':'Right on time! They just called the name before yours.',
  '今天停课。消息发早了怕你没醒，特地等你到教室再发。':'Class cancelled. I waited until you got to the classroom in case you slept through my text.',
  '点名结束了，靠窗那把椅子还给你留着。下次咱俩都把闹钟放在床下吧。':'You missed roll call. I saved you the window seat anyway. Next time let’s keep our alarms under the bed.',
  '帮带一份热干面':'Bring hot dry noodles','先顾好自己的午饭':'Just get my own lunch','室友':'Roommate',
  '拿到了！你连筷子都带了，今天我帮你收衣服。':'Thanks, you even brought chopsticks! I’ll bring in your laundry.',
  '面已经坨成饼了。没事，我本来也在纠结吃面还是吃饼。':'The noodles turned into a pancake. Good thing I wanted both.',
  '行，我自己下楼。顺便帮你给洗衣机里的衣服排个号。':'I’ll go downstairs and put you in the queue for the washer.',
  '点开会议链接':'Join online','改去东院教四楼':'Ride to East Teaching 4','赶去飞马广场':'Ride to Pegasus Plaza','发请假消息':'Send my apologies',
  '会议纪要':'Minutes','第一项，减少周会。第二项，下次开会聊聊怎么减少周会。':'First, hold fewer meetings. Second, set up a meeting to discuss how.',
  '周会取消！可以在飞马广场原地拍一张合照，证明我们本来打算开会。':'Cancelled! Take a group photo by Pegasus to prove we meant to meet.',
  '“听得到吗？”\n“听得到。”\n“好，那今天就到这里。”':'“Can you hear me?”\n“Yes.”\n“Great. That’s it for today.”',
  '项目群':'Project chat','收到。纪要只有一行，发给你比念给你慢。':'Understood. The minutes are one line. Reading them out would be faster.',
  '去图书馆自习':'Study at the library','绕去维佳佰港城':'Visit Baigang City','自习室':'Reading room',
  '合上电脑，拔掉充电器。旁边趴着睡觉的同学抬头看了一眼，又趴下了。':'You pack up. Your neighbour wakes up, looks over, then goes back to sleep.',
  '就打一把':'Just one game','今天要学习':'I need to study','宿舍群　7 条未读':'Dorm chat　7 unread',
  '室友问你在哪儿。你把“刚到”改成“快到了”，又把手机放回了口袋。':'Your roommate asks where you are. You change “Just got here” to “Almost there” and pocket your phone.',
  '真是最后一把':'Last game, I promise','现在就回去':'Head home','去补晚自习':'Catch up on studying',
  '宿舍群　23 条未读':'Dorm chat　23 unread',
  '一把变成了三把。手机还剩 6%，室友发来一张充电宝的照片，配文“我留着呢”。':'One game turned into three. Battery at 6%. Your roommate sends a photo of a power bank. “Saved this for you.”',
  '进入明天':'Next day','已迟到':'Late','前行':'Ahead','左转':'Left','右转':'Right',
  '临时点名改成了按座位点。别坐到隔壁班！':'Roll call by seat. Make sure it’s our class!',
  '同桌发来定位，教室在台阶上面，车停楼下。':'Class upstairs. Park at the steps.',
  '已到达，稍候…':'Arrived, hold still…','按 S 或刹车键停稳':'Brake to a stop','宿舍已断电':'Dorm lights out',
});

/** @param {string} id @param {import('./whut-day.js').SchoolSchedule} day
 * @param {Record<string,string>} choices @param {Record<string,unknown>} facts */
export function englishSchoolMessage(id,day,choices,facts) {
  const {regular,meeting}=day;
  if(id==='lunch')return ['11:48　Roommate','Waiting at Jianhu stop. Could you bring hot dry noodles from downstairs? Sauce on the side, please!'];
  if(id==='notice')return ['14:35　'+(regular?'Weekly meeting':'Extra meeting'),
    meeting==='online'?'Room full. We’re meeting online. Look for the link in last week’s chat.':
    meeting==='move'?'Venue change! Take the shuttle to East Campus and meet at Teaching 4.':
    'Meet at Pegasus Plaza to discuss having fewer meetings. Take the shuttle from Jianhu to West Campus and ride west.'];
  if(id==='library')return ['19:10　Study buddy',(choices.lunch==='yes'?'Saved you a window seat. ':'Already at the library. ')+
    'Take the shuttle to Nanhu and ride to Boxue Square.\nAnother message just came in. “Meet at Baigang? Take Wenzhi Street west.”'];
  if(id==='game')return ['Dila DX','Your friend appears with two lemon teas. “Just one game. I said that last time? Last time doesn’t count.”'];
  if(id==='again')return ['20:28　Roommate','Your last “last game” lasted from dinner until midnight snacks.'];
  const log=/** @type {import('./whut-events.js').Diary|undefined} */(facts.diary);
  const morning=day.cancelled?'Class was cancelled. ':log&&log.done.class!==day.day?
    (log.done.missed0===day.day?'Missed class. Lin sent the notes. ':'Missed class. '):facts.late?'Arrived late for class. ':'Present at roll call. ';
  const afternoon=meeting==='none'||!choices.notice?'Quiet group chat.':choices.notice==='decline'?'Excused from the meeting.':meeting==='cancel'?'A trip to Pegasus for nothing.':
    meeting==='online'?'One very short call.':'One meeting about having fewer meetings.';
  const night=choices.again==='last'?'Three last games.':choices.game==='one'?'Just one game, for real.':log?.studied?'':'A day of my own.';
  return ['Today’s recap',morning+afternoon+'\n'+night+(log?.studied?' Studied '+(log.studyMinutes?log.studyMinutes+' minutes.':'at the library.'):'')+' Dorm lights out at 23:00.'];
}
