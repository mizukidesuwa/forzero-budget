// @ts-check
// Each row pairs the same conversation in both languages. Last two columns are
// tomorrow's replies to the two choices. IDs are permanent save keys.
/** @typedef {[string,string,string,string,string]} Lines */
/** @typedef {[string,string,Lines,Lines]} Scene */
/** @type {Scene[]} */
const campus=[
  ['lock','room',['在不在寝室 我没带钥匙','我留门','问下隔壁','昨晚谢谢啊。我把备用钥匙塞包里了','隔壁也没带。我们仨蹲门口开了把黑'],['Locked out. Home?','I’ll leave it open','Try next door','Thanks. Spare key in my bag now.','They were locked out too. We played a match in the hall.']],
  ['print','class',['报告封面要不要彩印啊','黑白就行','我一起印了吧','老师把封面撕了收的','印钱转你了。老师说下次交电子版'],['Colour cover?','B&W is fine','I’ll print both','They tore off the covers.','Paid you. Digital next time, apparently.']],
  ['bunk','room',['我上床了 能帮我关下灯吗','行','你就在开关旁边啊','以后你上去我关','我伸脚够到了 别问怎么下来的'],['In bed. Lights please?','Sure','You’re right there','My turn tonight.','Reached it with my foot. Don’t ask how I got down.']],
  ['slides','group',['答辩你挑一块吧','我讲前半段','我负责演示','我接你最后一句。别说谢谢大家','记得把消息弹窗关了 求你了'],['Which part do you want?','I’ll open','I’ll demo','I’m after you. Don’t end with “thanks everyone”.','Disable popups before the demo. Please.']],
  ['parcelpic','room',['取件码给你了 拿得下不','多大','你自己来','你那个袋子还在我这，昨天真救命','还好听你的了。是我妈寄的椅子'],['Can you carry my parcel?','How big?','Come get it','Still got your bag. Lifesaver.','Glad I came. Mum sent a chair.']],
  ['shoes','sport',['你有没有多的球鞋','柜子里自己拿','我穿着呢','鞋给你刷了 先别穿还湿的','我穿板鞋上的。老师让我记分了'],['Spare trainers?','In my locker','Wearing them','Washed them. Still damp.','Wore skate shoes. Got put on scoreboard duty.']],
  ['sky','photo',['昨天的照片发群里行吗','发原图','把我裁掉','有人问你车哪买的','裁完就剩个湖。还挺好看'],['Share yesterday’s shot?','Full size please','Crop me out','Someone wants to know where you got the bike.','Just the lake left. Looks good.']],
  ['alarm','room',['明早叫我一下 我自己听不见闹钟','我敲你床板','设五个试试','敲第一下我就醒了。第二下是隔壁敲的','五个都响了。隔壁寝来叫我了'],['Wake me tomorrow?','I’ll knock','Set five alarms','First knock woke me. Second was from next door.','All five went off. Our neighbours woke me.']],
  ['notescan','desk',['笔记能借我拍下不','拍吧','我也没记','你第二页夹了张饭卡，我在图书馆，来拿一下','找到课件了 发你一份'],['Can I photograph your notes?','Go ahead','I have none either','Found your card on page two. Meet me at the library.','Found the slides. Sending them.']],
  ['wash','room',['洗衣机里那一筒黑的是你的不','帮我拿出来','我衣服全在阳台','拿错了。同楼层有个人跟你同款睡裤','找到人了。他说他一直以为洗衣机坏了'],['Black load yours?','Take it out please','Mine’s outside','Wrong load. Same pyjamas.','Found the guy. He thought the machine was broken.']],
  ['deskfan','room',['风扇摇头还是对着吹','摇头','对着你吧','昨晚它转到墙那边就不动了','我现在说话有点鼻音'],['Fan on swing?','Swing','Point it at you','Got stuck facing the wall.','I sound a bit nasal today.']],
  ['lens','photo',['借一下你那块擦眼镜的布','包侧边','刚擦过车','镜头干净了。照片还是糊的，手抖','谢谢你及时说了'],['Lens cloth?','Side pocket','Just wiped my bike','Clean lens. Still blurry. Shaky hands.','Thanks for the warning.']],
  ['elective','class',['选修你报啥 我跟你','羽毛球','电影鉴赏','咱俩都没挤进去','片单发了。第一部三个半小时'],['Which elective?','Badminton','Film','Neither of us got in.','First film runs three and a half hours.']],
  ['pin','group',['文件放哪儿啊 群里翻不到了','我置顶','发我邮箱','置顶那份别下。我又改了','邮件收到了吗 我忘了加附件'],['Where’s our file?','I’ll pin it','Email me','Ignore the pin. New version.','Did you get it? Forgot the attachment.']],
  ['lineup','sport',['周末缺个人 来不来','我替补','我看台上给你喊','首发有事。你现在是首发了','你坐我包旁边行吗 帮我看下东西'],['Short a player this weekend. In?','As a sub','I’ll cheer','Starter cancelled. You’re starting.','Can you watch my bag in the stands?']],
  ['tea','desk',['第二杯半价 喝不喝','少冰三分糖','算了','你那杯店员写成了三分冰少糖','我点了两杯。第二杯现在还在冰箱'],['Half-price second tea?','Light ice','I’ll pass','They mixed up the ice and sugar.','Second one’s still in the fridge.']],
  ['file','group',['这个文件叫最终版还是终稿','写日期','就叫交这个','昨天改到零点。现在有两个日期','老师问群里三个交这个到底交哪个'],['Final or final-final?','Use the date','Name it Submit This','Worked past midnight. Two dates now.','Three files called Submit This. Which one?']],
  ['wifi','room',['你网卡不卡','切热点','拔了重插','流量提醒来了。你昨晚更新啥了','重插好了，隔壁过来问网怎么断了'],['Lagging too?','Use my hotspot','Reconnect','Data warning. What did you update?','Works. Next door lost their connection.']],
  ['groupseat','desk',['下次还坐老地方？','靠窗','往后挪一排','窗帘坏了。记得带帽子','后面就是墙了 哥'],['Same seats next time?','By the window','One row back','Blind’s broken. Bring a hat.','That would be the wall.']],
  ['battery','room',['你充电宝在寝室吗','桌上','没电了','还你了，充满的','借了共享的。忘还了'],['Power bank in the room?','On my desk','Empty','Returned. Fully charged.','Rented one. Forgot to return it.']],
  ['train','class',['回家车票抢到了吗','抢到了','候补中','你坐几车？咱俩好像同一趟','刚放票了 快看'],['Got a ticket home?','Yes','Waitlisted','Which coach? Same train I think.','More seats just dropped.']],
  ['photoid','photo',['社团合照你站哪边','最左边','中间','群头像裁成圆的以后你没了','你闭眼那张是唯一没人晃的'],['Where in the club photo?','Far left','Centre','Round avatar cropped you out.','Only sharp shot has your eyes closed.']],
  ['cup','room',['阳台这个杯子还有用吗','别扔','当花盆吧','我给你洗了。茶垢比杯子厚','种上了。你看着像葱吗'],['Need this old mug?','Keep it','Plant something','Scrubbed off a year of tea stains.','Planted. Does that look like an onion?']],
  ['court','sport',['晚上约哪个场','西院','东院','西院风大。咱换个重的球','东院场子订到了，拍子我带'],['Which court?','West','East','Windy in West. Bring heavier shuttles.','East booked. I’ll bring rackets.']],
  ['report','group',['咱这个表格谁做的','我','不知道','你教我一下怎么让它刚好一页','查了编辑记录。是我'],['Who made this table?','Me','No idea','Teach me to fit it on one page.','Checked history. It was me.']],
  ['light','photo',['湖边有个机位 想去试试','我给你当模特','你先踩点','照片发你了。你挑一张我再修','踩完了。得带个凳子'],['Found a lakeside angle.','I’ll model','Scout it first','Pick a shot for me to edit.','Scouted it. Need a stool.']],
  ['coffee','class',['你喝咖啡管用吗','管用','跟喝水一样','我昨晚三点还在背单词','你骗我 我现在还没睡'],['Does coffee work?','Yes','Like water','Still doing vocab at three.','You lied. Still awake.']],
  ['umbrella','desk',['昨天一起撑的伞在你那吗','在','你再找找','今天不用带，我多带了一把','找到了，在我另一只手上'],['Got our umbrella?','Yes','Look again','I brought a spare today.','Found it. In my other hand.']],
  ['bells','room',['你铃声能换一下吗','换成鸟叫','你起得比我还早啊','现在我听见树上有动静就想穿裤子','是啊 你的闹钟叫的'],['Change your alarm?','Birdsong?','Up before me?','Birds outside and I’m getting dressed on reflex.','Yes. Your alarm.']],
  ['snack','room',['我妈寄了吃的 选一个','最辣的','不辣的','冰箱有牛奶 自己拿','她说这个已经是最不辣的了'],['Mum sent snacks. Pick one.','Hottest','Mild','Milk in fridge.','She says that was the mildest.']],
  ['clock','group',['今晚稿子能发我吗','十二点前','明天早上','十一点五十九发的那份我看了','醒了吗 我问的是今天早上'],['Draft tonight?','By midnight','Tomorrow morning','Read the 11:59 draft.','Awake? I meant this morning.']],
  ['charge','class',['有没有多的插排','有个三孔的','只有延长线','三个人三个电脑刚好，谁也别充手机','接到了。线从后门绕了一圈'],['Spare power strip?','Three sockets','Extension only','Three laptops. No phones.','It reaches via the back door.']],
  ['rent','sport',['球拍线断了 你有备用的不','拿我的','去租吧','给你换了新手胶','押金拿回来了 证还在那'],['String snapped. Spare racket?','Take mine','Rent one','New grip for yours.','Got the deposit. Left my ID.']],
  ['picnic','photo',['周末拍日出约吗','行 你叫我','日落行吗','天亮了，赶不上日出了。下午飞马广场拍一组？','行 日落比较适合咱们的作息'],['Sunrise shoot?','Wake me','Sunset instead?','Missed sunrise. Pegasus Plaza this afternoon?','Much more our hours.']],
  ['meal','desk',['食堂新开的窗口试过没','一起去','等你测评','排到咱俩正好卖完 我记住了','别去。看我头像，是实物'],['Tried the new canteen stall?','Let’s go','Review it for me','Sold out right in front of us.','Don’t. My avatar is the meal.']],
  ['noise','room',['你昨晚听到响声没','听到了','没啊','破案了。晾衣架敲空调外机','也是 你打呼声比它大'],['Heard that noise?','Yes','No','Hanger tapping the AC.','Your snoring was louder.']],
  ['meetingdoc','group',['选一个人记会议纪要','我记','录音吧','你就写了个日期？','听完录音了，结论是下回再议'],['Minutes, anyone?','I’ll write','Record it','You just wrote the date?','Recording says we’ll decide next time.']],
  ['bike','sport',['打气筒借一下','楼下等我','问车店吧','气打足了 上坡还是累','车店说我刹车一直蹭着'],['Borrow a pump?','Meet downstairs','Try the shop','Full tyres. Hills still hard.','Brake was rubbing.']],
  ['rank','room',['上号吗 差一个','拉我','我学会儿','昨晚最后一局不该开的','你没来是对的。连跪'],['Queue up? Need one.','Invite me','Studying','Should’ve stopped one game earlier.','Good call. Lost every game.']],
  ['canteen','class',['明天早饭想吃啥','热干面','豆皮','热干面别放太久啊 快来','豆皮卖完了 给你带了糯米鸡'],['Breakfast tomorrow?','Noodles','Doupi','Hurry before the noodles stick.','Sold out. Got sticky rice.']],
];
/** @type {Scene[]} */
const rare=[
  ['rollpic','desk',['谁在教室 拍张照我看看人多不','翻出上周那张','我也没到','那张别再发了。我在第二排，人还在床上','我到的时候就老师一个人。他问我是不是走错了'],['Photo of the room? Busy?','Send last week’s','Not there','I’m in row two in that photo. I was in bed.','Only the lecturer there. He asked if I was lost.']],
  ['cat','photo',['昨天拍到一只猫 你看像不像咱楼下那只','是它','花纹不一样','确实是它。已经在三个群里吃过饭了','你说对了，今天拍到同框了'],['Our cat in this photo?','Yep','Different markings','Yep. Fed by three group chats.','Right. Both in one shot today.']],
  ['ring','room',['先别来 机厅八个人\n六个了\n现在出门刚好','排上了叫我','今天真不打','你今天还来不？排到咱俩了。','昨天排到我，商场放下班歌了'],['Eight in line. Wait.\nSix.\nLeave now.','Save me a turn','Skipping today','Coming today? It’s our turn.','Mall closed on my turn.']],
  ['foodcase','room',['谁把我外卖拿了','查一下订单','你昨天吃了吧','破案了。下单日期是前天','嗯 在垃圾桶找到小票了'],['Who took my food?','Check the order','You ate it?','Ordered two days ago.','Found the receipt in the bin.']],
  ['cover','group',['大家把自己做的部分发一下\n那我先发个封面','我做目录','先定个题吧','咱俩加起来两页了','昨晚题目定了，封面又得改'],['Send your sections.\nHere’s my cover.','I’ll do contents','Pick a topic first','Two pages between us.','Picked one. New cover needed.']],
  ['market','class',['有人出九成新课本 要不','问问有笔记没','多少钱','他说连名字都没写','他说拿两杯奶茶来换'],['Used textbook?','Any notes?','How much?','Even the name is blank.','Two teas.']],
  ['shuttlepic','desk',['车来了没','刚走','还有一班','原来你就在车上。好的','我上了。方向跟你相反'],['Bus here yet?','Just left','One more','So you were on it. Okay.','Got on. Opposite direction.']],
  ['double','sport',['比赛报名怎么有两个我','同名吧','你点了两次吧','见到了。连专业都一样','删掉一个了，另一个也没了'],['Why am I listed twice?','Same name?','Double tap?','Met him. Same major too.','Deleted one. Both gone.']],
  ['bird','photo',['拍了半天鸟 有人要看吗','发原片','挑张清楚的','网盘传好了 十二个G','挑完了。树枝很清楚'],['Want bird photos?','Send originals','Sharpest one','Uploaded. Twelve GB.','The branch is very sharp.']],
  ['chapter','class',['你复习到哪了','第三章','还没开始','昨天忘了问 是目录第三章吗','昨天听你说没开始我就放心睡了'],['How far into revision?','Chapter three','Not started','Chapter three in the contents?','I went to sleep reassured.']],
];

const evening=new Set(['bunk','light','rank','ring','clock','alarm','deskfan']);
const daytime=new Set(['print','rollpic','shuttlepic','lineup','tea','lens','meal','market','court','rent']);
export const lifeEvents=[...campus,...rare].map(([key,sender,zh,en],index)=>({
  id:'life-'+key,sender,zh,en,rare:index>=campus.length,
  weight:1,cooldown:14,from:evening.has(key)?1140:540,to:daytime.has(key)?1110:1350,
}));
const byId=new Map(lifeEvents.map(e=>[e.id,e]));
/** @param {string} id */
export function lifeEvent(id){return byId.get(id.replace(/^next-/,''));}
