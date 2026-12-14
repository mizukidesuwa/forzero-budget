import { outing } from '../data/whut-events.js';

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
