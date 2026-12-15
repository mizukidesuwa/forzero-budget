// @ts-check
// Non-task messages use the same language-independent ID on every platform.
// A name, message, reply and response share a single row.
/** @type {[string,string,string,string,string,string,string,string][]} */
const lines=[
  ['dryer','room','阳台还有位置没','还有半个衣架','那我先晾只袜子','Space on the line?','Half a hanger','One sock it is.'],
  ['clock','room','我手机显示周二 今天周几','周二','我睡了个午觉怎么周二了','Is it Tuesday?','Yes','How long was my nap?'],
  ['stair','room','我到四楼了','咱住三楼','别笑 帮我开个门','On floor four.','We live on three','Stop laughing and get the door.'],
  ['keys','room','能下来接下我吗','又忘带钥匙？','买的西瓜有点大','Meet me downstairs?','Keys again?','Big watermelon.'],
  ['bag','room','你垃圾袋在哪买的','食堂打包的','我说怎么有股卤味','Where are these bags from?','Takeaway','That explains the smell.'],
  ['wake','room','你醒了吗','没','行 那我小点声','Awake?','No','I’ll be quiet.'],
  ['sock','room','你有只袜子在我这','黑的？','那不确定了 有六只','Got your sock.','Black?','That leaves six options.'],
  ['sheet','room','晒被子去不','要下雨了吧','我已经铺开了 你再查查','Air bedding?','Rain soon','It’s outside. Check again.'],
  ['exam','desk','复习资料你看完没','下载完了','我也到这步了','Done with the revision notes?','Finished downloading them','Same.'],
  ['chalk','desk','刚才最后那行写的啥','下课','这个我听懂了','Last line?','Class dismissed','Got that one.'],
  ['seat','desk','帮我拿一下最后一排的书','哪本','垫桌脚那本','Grab my book in back?','Which one?','Under the table leg.'],
  ['date','desk','上周那张卷子你还有吗','有','翻过来 后面也要写','Still have the quiz?','Yep','There’s a back page.'],
  ['door','desk','我到后门了','进啊','老师在后门讲','At the back.','Come in','So is the lecturer.'],
  ['quiz','desk','今天小测开卷','稳了','你带书了吗','Open book quiz.','Easy','Brought a book?'],
  ['pen','desk','笔借一下','桌上','这支是我的吧','Spare pen?','On the desk','Isn’t this mine?'],
  ['mall','class','来佰港城吗','几个人','算上你的话 两个','Mall?','How many?','Including you, two.'],
  ['hair','class','新理发店怎么样','很快','快到我没来得及说留长点','New barber?','Fast','Too fast to say keep it long.'],
  ['menu','class','食堂二楼那家还开吗','搬一楼了','难怪我排着排着变成了面','Stall upstairs open?','Downstairs now','I ended up with noodles.'],
  ['seatbus','class','你坐校车晕不','还好','我看了两页课件就不行了','Bus sickness?','Fine','Two slides and I was done.'],
  ['gate','class','我到门口了','哪个门','等我看看校牌','At the gate.','Which one?','Let me check the sign.'],
  ['lost','class','校园卡丢了怎么办','先挂失','刚挂就找到了','Lost my card.','Freeze it','Found it as soon as I did.'],
  ['size','class','你量过这桌子多宽吗','没有尺','大概四本高数','Desk width?','No ruler','Four calculus books.'],
  ['plain','class','你那有空白纸吗','单面行吗','行 我写背面','Blank paper?','One side?','That’ll do.'],
  ['screen','photo','昨天那张原图发你了','怎么这么暗','我显示器亮度拉满修的','Sent the original.','So dark','Edited at full brightness.'],
  ['rain','photo','下雨天能拍啥','倒影？','刚蹲好 一辆车过去了','Rainy shots?','Reflections?','A bike just went through.'],
  ['bird','photo','龙韵湖那边有鸟','多大','等一下 我把镜头盖摘了','Bird at the lake.','How big?','Lens cap’s still on.'],
  ['wind','photo','今天风好大','拍到了吗','拍到了 我帽子飞出去的全过程','Windy today.','Got it?','My hat taking off, yes.'],
  ['frame','photo','你骑慢点我拍个追焦','多慢','你先回来 已经过了','Slow down for a panning shot.','How slow?','Come back first.'],
  ['card','photo','有没有多的内存卡','没带','那我先删昨天的饭','Spare memory card?','No','Deleting food photos.'],
  ['tripod','photo','你看到我三脚架了吗','你背上呢','哦','Seen my tripod?','On your back','Oh.'],
  ['mic','group','听得见吗','听得见','那我刚说的都听见了？','Can you hear me?','Yes','All of that?'],
  ['format','group','谁有上届的模板','我发群里了','谢谢 上届也是我做的','Last year’s template?','Sent','Thanks. I made that too.'],
  ['video','group','开会不用开摄像头','你开了','等下','No cameras needed.','Yours is on','Wait.'],
  ['cover','group','咱们组叫啥来着','第三组','好朴素 我喜欢','Team name?','Team three','Simple. I like it.'],
  ['font','group','标题用几号字','小二','收到 刚用的二号 难怪少一行','Title size?','18 pt','That explains the extra line.'],
  ['upload','group','文件怎么发不出去','压缩一下','从三百兆变成二百九十九了','Upload failed.','Compress it','300 MB down to 299.'],
  ['last','group','这个版本还有人改吗','没有','那我关电脑了啊 真关了啊','More edits?','No','Shutting down. For real.'],
  ['court','sport','馆里还有场吗','都满了','那今天练发球 捡球也算','Courts free?','Full','Serve practice then.'],
  ['run','sport','今天跑了五公里','这么强','分了五天','Ran 5 km.','Nice','Over five days.'],
  ['towel','sport','你看台上帮我看下包','哪个','那个看起来快开线的','Watch my bag?','Which?','The one coming apart.'],
  ['net','sport','你带球了吗','带了拍','巧了 我也带了拍','Got a ball?','Got a racket','Same.'],
  ['laps','sport','刚才第几圈了','我数到三','好 那就三','Which lap?','Three?','Three it is.'],
  ['racket','sport','球在树上','拿拍子打下来','现在拍子也在树上','Shuttle in the tree.','Use your racket','Now they’re both up there.'],
];
export const smallTalk=lines.map(([id,sender,zh,reply,follow,en,answer,next])=>({
  id:'small-'+id,sender,zh:[zh,reply,follow],en:[en,answer,next],from:540,to:1350,weight:1,cooldown:14,
}));
const lookup=new Map(smallTalk.map(item=>[item.id,item]));
/** @param {string} id */
export function casualMessage(id){return lookup.get(id);}
