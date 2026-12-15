import { outing } from '../data/whut-events.js';

const conditions={
  slow:['全程不超过 '+outing.speed*3.6+' km/h，不能坐校车','Limit '+outing.speed*3.6+' km/h. No shuttle.'],
  sprint:['倒计时结束前停稳，不能坐校车','Stop before time runs out. No shuttle.'],
  via:['经过中途标记，再到终点','Pass the waypoint first'],
  stay:['停稳 '+outing.wait+' 秒','Hold still for '+outing.wait+' seconds'],
  shuttle:['必须搭校车到站','Arrive by shuttle'],
};
export function ruleText(event,en) {
  return (conditions[event.mode]??['到标记处停稳','Stop at the marker'])[en?1:0];
}
export function reply(event,miss,en) {
  if(!miss)return en?event.finish:event.end;
  return (en?'Missed. ':'未完成。')+ruleText(event,en);
}
