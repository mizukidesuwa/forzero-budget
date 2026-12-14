import { arcade } from '../data/whut-arcade.js';
import { createDilaRenderer } from '../render/whut-arcade.js';
import { campusClick } from './audio.js';

export function openArcade({skin,replay,en,finish,exit}) {
  const modal=document.createElement('dialog');
  modal.id='schoolArcade';
  modal.dataset.kit=skin.id;
  modal.setAttribute('aria-label',en?'Dila DX':'滴蜡DX');
  const make=(tag,text='')=>{
    const el=document.createElement(tag);
    el.textContent=text;modal.append(el);return el;
  };
  const canvas=make('canvas');
  const title=make('h2',en?'DILA DX':'滴蜡DX');
  title.append(Object.assign(document.createElement('small'),{textContent:replay?'02   /   ENCORE':'01   /   BAIGANG CITY'}));
  const note=make('p'),progress=make('progress');
  progress.max=arcade.duration;
  const pause=make('button',en?'Pause':'暂停'),skip=make('button',en?'Skip':'跳过');
  pause.id='arcadePause';skip.id='arcadeSkip';
  document.body.append(modal);
  modal.showModal();
  const renderer=createDilaRenderer(canvas,skin);
  let t=0,last=0,frame,paused=false,closed=false;
  const played=new Set();
  function tick(now) {
    if(closed)return;
    const dt=last?(now-last)/1000:0;
    last=now;
    frame=requestAnimationFrame(tick);
    if(paused||document.hidden)return;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h)return;
    const pixel=Math.min(devicePixelRatio||1,1600/w,960/h);
    if(canvas.width!==Math.round(w*pixel)||canvas.height!==Math.round(h*pixel)){
      canvas.width=Math.round(w*pixel);canvas.height=Math.round(h*pixel);
    }
    t+=Math.min(.09,dt);
    if(t>=arcade.duration)return finish();
    const pose=renderer.draw(t,replay);
    progress.value=t;
    for(const {key} of pose.hits)if(!played.has(key)){played.add(key);campusClick();}
    if(t>=arcade.phone&&!played.has('msg')){played.add('msg');campusClick(true);}
    const sub=t>=arcade.phone?(en?'Dorm chat · New messages':replay?'宿舍群　23 条未读　　电量 6%':'宿舍群　7 条未读　　你到哪儿了？'):
      t>8&&t<9.42?(en?'Missed by one spoke':'差了半根辐条'):
      t<2?(en?replay?'One last game. Really.':'Just one game.':replay?'真是最后一把。':'就打一把。'):'';
    note.hidden=!sub;
    if(note.textContent!==sub)note.textContent=sub;
  }
  pause.onclick=()=>{paused=!paused;pause.textContent=paused?(en?'Resume':'继续'):(en?'Pause':'暂停');};
  skip.onclick=finish;
  modal.oncancel=e=>{e.preventDefault();exit();};
  frame=requestAnimationFrame(tick);
  return {dispose(){
    if(closed)return;
    closed=true;cancelAnimationFrame(frame);
    renderer.dispose();
    modal.close();modal.remove();
    canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  }};
}
