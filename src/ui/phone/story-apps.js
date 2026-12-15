// @ts-check
import {button} from './shell.js';

/** @typedef {import('./shell.js').PhoneApp} PhoneApp */
/** @typedef {{id:string,text:string,warning?:string}} Action */
/** @typedef {{id:string,thread:string,title:string,text:string,tip?:string,read:boolean,status:string,time?:string,reply?:string,follow?:string,place?:string,actions?:Action[]}} Message */
/** @typedef {{title:string,subtitle:string,items:{label:string,place?:string,thread?:string,action?:Action}[],badge?:number}} Schedule */
/** @typedef {{messages:()=>Message[],read:(id:string)=>void,respond:(id:string,option:string)=>void}} Chat */
/** @param {HTMLElement} root @param {string} text @param {string} [style] */
function line(root,text,style=''){
  const p=document.createElement('p');
  p.textContent=text;p.className=style;root.append(p);return p;
}
/** @param {HTMLElement} root @param {Action} action @param {()=>void} run @param {boolean} en */
function confirmAction(root,action,run,en){
  const b=button(action.text,()=>{
    if(!action.warning)return run();
    const note=line(root,action.warning);
    const yes=button(en?'Confirm':'确认',run,'phone-primary');
    const no=button(en?'Cancel':'取消',()=>{note.remove();yes.remove();no.remove();b.hidden=false;b.focus();});
    b.hidden=true;root.append(yes,no);no.focus();
  },'phone-reply');
  b.dataset.option=action.id;
  root.append(b);
}
/** @param {()=>Chat|undefined} source @param {()=>boolean} en @returns {PhoneApp} */
export function messagesApp(source,en){
  return {id:'messages',title:()=>en()?'Messages':'消息',
    icon:'M5 24l-1 5 8-4h10a7 7 0 0 0 7-7v-7a7 7 0 0 0-7-7H10a7 7 0 0 0-7 7v7q0 4 2 6M9 13h14M9 18h8',
    available:()=>Boolean(source()?.messages().length),badge:()=>source()?.messages().filter(m=>!m.read).length??0,
    mount({root,key,open,close,live}){
      const chat=source();
      if(!chat)return;
      const rows=chat.messages();
      if(!key){
        const threads=new Map();
        for(const row of rows)threads.set(row.thread,row);
        for(const row of [...threads.values()].reverse()){
          const unread=rows.filter(m=>!m.read&&m.thread===row.thread).length;
          const b=button(row.title+(unread?'　● '+unread:''),()=>open({id:'messages',key:row.thread}),'phone-thread');
          b.dataset.thread=row.thread;
          const summary=document.createElement('small');
          summary.textContent=row.follow||row.reply||row.text;
          b.append(summary);root.append(b);
        }
        return;
      }
      chat.read(key);
      for(const row of rows.filter(m=>m.thread===key)){
        const heading=document.createElement('small');
        heading.textContent=[row.title,row.time,row.status].filter(Boolean).join('　');
        root.append(heading);
        line(root,row.text,'bubble');
        if(row.tip)line(root,row.tip);
        if(row.place)root.append(button(en()?'View location':'查看地点',()=>open({id:'map',key:row.place}),'phone-location'));
        if(row.reply)line(root,row.reply,'bubble mine');
        if(row.follow)line(root,row.follow,'bubble');
        for(const action of row.actions??[])confirmAction(root,action,()=>{
          if(!live())return;
          close();
          chat.respond(row.id,action.id);
        },en());
      }
      root.scrollTop=root.scrollHeight;
    }};
}
/** @param {()=>Schedule|undefined} read @param {(id:string)=>void} act @param {()=>boolean} en @returns {PhoneApp} */
export function scheduleApp(read,act,en){
  return {id:'schedule',icon:'M6 6h20q2 0 2 2v17q0 2-2 2H6q-2 0-2-2V8q0-2 2-2M10 3v6M22 3v6M4 13h24M9 18h4M17 18h5M9 22h4',
    title:()=>read()?.title??(en()?'Schedule':'日程'),available:()=>Boolean(read()),badge:()=>read()?.badge??0,
    mount({root,open,close,live}){
      const schedule=read();
      if(!schedule)return;
      line(root,schedule.subtitle);
      for(const item of schedule.items){
        const action=item.action;
        if(action){confirmAction(root,action,()=>{if(live()){close();act(action.id);}},en());continue;}
        if(!item.place&&!item.thread){line(root,item.label);continue;}
        const b=button(item.label,()=>open(item.place?{id:'map',key:item.place}:{id:'messages',key:item.thread}),'phone-event');
        if(item.place)b.dataset.place=item.place;
        if(item.thread)b.dataset.thread=item.thread;
        root.append(b);
      }
    }};
}
