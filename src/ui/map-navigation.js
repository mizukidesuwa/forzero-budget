import { mapNavigation as rules } from '../data/map-navigation.js';
import { mapView,moveMap,positionMap,frameMap } from './map-viewport.js';

// A second pointer owns the whole gesture through the final release.
// In particular neither finger may append a junction after a pinch.
export function bindMapNavigation(canvas,{redraw,select,locate,fit,overview,clearHover}) {
  const plate=canvas.parentElement;
  const pointers=new Map();
  const get=id=>plate.querySelector('#'+id);
  let start,dragged=false,queued=0,lastTap=null,fitRoute=false;
  const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  function update() {
    const {zoom}=mapView(canvas);
    get('mapScale').textContent=Number(zoom.toFixed(1))+'×';
    get('mapOut').disabled=zoom===1;
    get('mapIn').disabled=zoom===rules.maxZoom;
  }
  function draw() {
    queued=0;update();redraw();
  }
  function invalidate() {
    fitRoute=false;
    clearHover();
    if(!queued) queued=requestAnimationFrame(draw);
  }
  function reset() {
    pointers.clear();lastTap=null;dragged=false;fitRoute=false;
    if(queued) cancelAnimationFrame(queued);
    queued=0;
    positionMap(canvas,1,0,0);update();
  }
  function position(e) {
    const box=canvas.getBoundingClientRect();
    return [e.clientX-box.left,e.clientY-box.top];
  }
  function gesture() {
    const [a,b]=pointers.values();
    return {view:mapView(canvas),point:b?[(a[0]+b[0])/2,(a[1]+b[1])/2]:a,
      span:b?Math.max(1,distance(a,b)):1};
  }
  function scaleAt(ratio,point=[canvas.clientWidth/2,canvas.clientHeight/2]) {
    moveMap(canvas,mapView(canvas),point,point,ratio);
    invalidate();
  }
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();
    const dy=e.deltaMode===1?e.deltaY*16:e.deltaMode===2?e.deltaY*canvas.clientHeight:e.deltaY;
    scaleAt(Math.exp(-dy*rules.wheelSensitivity),position(e));
  },{passive:false});
  canvas.addEventListener('pointerdown',e=>{
    if(e.button!==0) return;
    if(!pointers.size) dragged=false;
    pointers.set(e.pointerId,position(e));
    if(canvas.hasPointerCapture(e.pointerId) || e.isTrusted) canvas.setPointerCapture(e.pointerId);
    if(pointers.size>1) dragged=true;
    start=gesture();
  });
  canvas.addEventListener('pointermove',e=>{
    if(!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId,position(e));
    const g=gesture();
    if(!dragged && distance(g.point,start.point)<rules.slop) return;
    dragged=true;lastTap=null;
    moveMap(canvas,start.view,start.point,g.point,g.span/start.span);
    invalidate();
  });
  function end(e) {
    if(!pointers.delete(e.pointerId)) return;
    if(e.type!=='pointerup') dragged=true;
    if(pointers.size) start=gesture();
    else if(e.pointerType==='touch' && !dragged) tap(e);
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(type,end);
  // Mobile browsers can omit the synthetic click immediately after a pinch.
  canvas.addEventListener('click',e=>{
    if(e.pointerType==='touch'||e.sourceCapabilities?.firesTouchEvents) return;
    tap(e);
  });
  function tap(e) {
    if(dragged||pointers.size) {lastTap=null;return;}
    if(queued) {cancelAnimationFrame(queued);draw();}
    if(select(e)) {lastTap=null;return;}
    const p=position(e);
    if(lastTap && e.timeStamp-lastTap.time<rules.doubleTapMs && distance(p,lastTap.p)<rules.doubleTapRadius) {
      lastTap=null;scaleAt(2,p);
    } else lastTap={time:e.timeStamp,p};
  }
  get('mapIn').onclick=()=>scaleAt(rules.step);
  get('mapOut').onclick=()=>scaleAt(1/rules.step);
  get('mapHome').onclick=()=>{reset();overview();redraw();};
  get('mapLocate').onclick=()=>{const points=locate();if(points.length){frameMap(canvas,points);invalidate();}};
  get('mapFit').onclick=()=>{frameMap(canvas,fit());invalidate();fitRoute=true;};
  // Keep a fitted route in view across orientation and sidebar changes.
  new ResizeObserver(()=>{
    if(!fitRoute||!canvas.clientWidth||!canvas.clientHeight||get('mapFit').hidden) return;
    redraw();
    frameMap(canvas,fit());
    draw();
  }).observe(canvas);
  update();
  return {reset,focus(point){frameMap(canvas,[point]);draw();},dragging:()=>dragged&&pointers.size>0};
}
