// @ts-check
import { initializeJolt } from './jolt.js';
import { sections } from './course.js';
import { ride } from './simulation.js';
import { createView } from './view.js';
import { PHYSICS_STEP } from '../../src/core/clock.js';

/** @param {string} id */
function $(id) {
  const node=document.getElementById(id);
  if (!node) throw new Error('Missing control '+id);
  return node;
}
const canvas = document.querySelector('canvas');
const meter = document.querySelector('meter');
if(!canvas || !meter) throw new Error('Missing instrument');
const motor=$('motor'), track=$('track');
if (!(motor instanceof HTMLSelectElement) || !(track instanceof HTMLSelectElement)) throw new Error('Missing selector');
/** @type {Set<string>} */
const keys = new Set();
/** @type {Map<number,string | undefined>} */
const touches = new Map();
for (const [id, name] of Object.entries(sections)) track.add(new Option(name,id));
track.value='bump';
/** @type {Record<string,string>} */
const aliases = {ArrowUp:'KeyW',ArrowLeft:'KeyA',ArrowRight:'KeyD',ArrowDown:'KeyS'};
function release() {
  keys.clear();
  touches.clear();
  for(const button of document.querySelectorAll('[data-key]')) button.classList.remove('active');
}
/** @param {HTMLButtonElement} button */
function bindTouch(button) {
  button.onpointerdown = event=>{
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    touches.set(event.pointerId,button.dataset.key);
    button.classList.add('active');
  };
  button.onlostpointercapture = button.onpointercancel = button.onpointerup = event=>{
    touches.delete(event.pointerId);
    if(!Array.from(touches.values()).includes(button.dataset.key)) button.classList.remove('active');
  };
}
for(const button of document.querySelectorAll('[data-key]')) if(button instanceof HTMLButtonElement) bindTouch(button);
const cameras = ['追尾视角','右后视角','侧面视角'];
/** @param {string} code */
const read = code=>keys.has(code) || Array.from(touches.values()).includes(code);

/** @param {HTMLCanvasElement} canvas @param {HTMLMeterElement} meter
 * @param {HTMLSelectElement} motor @param {HTMLSelectElement} track */
async function start(canvas,meter,motor,track) {
  const J=await initializeJolt();
  const view=createView(canvas);
  /** @type {ReturnType<typeof ride>} */
  let sim;
  /** @type {{x:number,z:number}|null} */
  let brakeStart=null;
  /** @type {number|null} */
  let brakeDistance=null;
  /** @type {number|null} */
  let previous=null;
  let rain=false, auto=false, mode=0;
  let lost=false, notice='', end=false;
  function load(run=false) {
    if(lost) return;
    const course = /** @type {import('./course.js').CourseId} */ (track.value);
    const solve = motor.value;
    if (solve!=='stock'&&solve!=='jolt') throw new Error('Unknown solver');
    const rebuild=!sim || course!==sim.course.section || sim.rain!==rain;
    sim?.dispose();
    sim=ride(solve,course,rain,J);
    if(rebuild) view.load(sim.course,rain);
    release();
    brakeStart=brakeDistance=previous=null;
    auto=run;
    end=false;
    notice=auto?'相同输入试跑　加速 7 秒后持续制动':'按住 W 或加速键发车';
    $('mode').textContent=sim.solver==='jolt'?'JOLT  /  120 Hz':'原版 v7  /  120 Hz';
    $('pause').textContent='P　暂停';
    $('rain').textContent=rain?'雨天':'晴天';
    $('rain').setAttribute('aria-pressed',String(rain));
    $('auto').textContent=auto?'接管驾驶':'自动试跑';
    $('auto').classList.toggle('active',auto);
  }
  /** @param {boolean} want */
  function pause(want) {
    sim.paused=want;
    previous=null;
    release();
    $('pause').textContent=want?'P　继续':'P　暂停';
  }
  function takeOver() {
    auto=false;
    notice='';
    $('auto').textContent='自动试跑';
    $('auto').classList.remove('active');
  }
  track.onchange=motor.onchange=e=>{ if(e.target instanceof HTMLElement) e.target.blur(); load(auto); };
  $('rain').onclick=()=>{ rain=!rain; load(auto); };
  $('reset').onclick=()=>load();
  $('pause').onclick=()=>end?load():pause(!sim.paused);
  $('auto').onclick=()=>auto?takeOver():load(true);
  $('camera').onclick=()=>{
    mode=(mode+1)%cameras.length;
    $('camera').textContent=cameras[mode];
  };
  $('fullscreen').onclick=async()=>{
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  };
  document.onfullscreenchange=()=>{ $('fullscreen').textContent=document.fullscreenElement?'退出全屏':'全屏'; };
  document.onkeydown=e=>{
    if(e.altKey||e.ctrlKey||e.metaKey||e.repeat) return;
    const key=aliases[e.code]??e.code;
    if(e.target instanceof HTMLSelectElement && aliases[e.code]) return;
    if(['KeyW','KeyS','KeyA','KeyD'].includes(key)) { e.preventDefault(); keys.add(key); }
    if(key==='KeyV') $('camera').click();
    if(key==='KeyP') $('pause').click();
    if(key==='KeyR') load();
  };
  document.onkeyup=e=>keys.delete(aliases[e.code]??e.code);
  window.addEventListener('blur',()=>pause(true));
  document.onvisibilitychange=()=>{ if(document.hidden)pause(true); };
  canvas.addEventListener('webglcontextlost',e=>{ e.preventDefault(); lost=true; pause(true); });
  canvas.addEventListener('webglcontextrestored',()=>{ lost=false; previous=null; });
  window.addEventListener('pagehide',e=>{ if(!e.persisted)sim.dispose(); });
  /** @param {number} now */
  function frame(now) {
    const delta=previous?Math.min(.1,(now-previous)/1000):0;
    previous=now;
    const manual={gas:read('KeyW'),brake:read('KeyS'),left:read('KeyA'),right:read('KeyD')};
    if(!sim.paused && (auto || notice) && Object.values(manual).some(Boolean)) takeOver();
    sim.advance(delta,tick=>{
      const input=auto?{gas:tick<840,brake:tick>=840}:manual;
      if(!input.brake && brakeStart===null) return input;
      const state=sim.snapshot();
      if(input.brake && brakeStart===null && state.speed>.15) {
        brakeStart={x:state.x,z:state.z};
        brakeDistance=0;
      }
      if(brakeStart!==null) {
        brakeDistance=(brakeDistance??0)+Math.hypot(state.x-brakeStart.x,state.z-brakeStart.z);
        brakeStart=input.brake && state.speed>.15?{x:state.x,z:state.z}:null;
      }
      return input;
    });
    const s=sim.snapshot();
    if(!sim.paused) {
      if (auto && sim.ticks>=1680) {
        takeOver();
        pause(true);
        notice='试跑完成　切换物理方案后可再试跑';
      }
      if(Math.abs(s.z)>210||s.x>1100||s.x< -290||s.y< -3) {
        end=true; pause(true); notice='已到试验场边缘　按 R 重新发车';
      }
    }
    let msg=sim.paused?'已暂停　按 P 继续':notice;
    if (end||notice.startsWith('试跑完成')) msg=notice;
    if (sim.course.wall && s.x>52&&Math.abs(s.z)<5&&Math.abs(s.speed)<2) msg='已接触挡墙　按 R 恢复车辆';
    if (lost) msg='图形上下文丢失，等待恢复';
    $('notice').textContent=msg;
    $('speed').textContent=String(Math.round(Math.abs(s.speed)*3.6));
    meter.value=Math.abs(s.speed)*3.6;
    $('front').classList.toggle('grounded',s.front);
    $('rear').classList.toggle('grounded',s.rear);
    $('lean').textContent=(Math.abs(s.lean)<.00088?0:s.lean*180/Math.PI).toFixed(1)+'°';
    $('position').textContent=s.x.toFixed(1)+' m';
    $('time').textContent=(sim.ticks*PHYSICS_STEP).toFixed(2)+' s';
    $('stop').textContent=brakeDistance===null?'—':brakeDistance.toFixed(1)+' m';
    $('lateral').textContent=(Math.abs(s.lateral)<.05?0:s.lateral).toFixed(1)+' m/s';
    if(!lost) view.draw(s,sim.chassisY,mode);
    requestAnimationFrame(frame);
  }
  load();
  Object.assign(window,{physicsLab:()=>({ ...sim.snapshot(),mode,solver:sim.solver,course:sim.course.section,ticks:sim.ticks,paused:sim.paused,rain,auto,brakeDistance })});
  requestAnimationFrame(frame);
}

start(canvas,meter,motor,track).catch(error=>{
  $('notice').textContent='试验场启动失败　'+error.message;
  console.error(error);
});
