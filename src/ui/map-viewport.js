// @ts-check
import { clamp } from '../core/math.js';
import { mapNavigation as rules } from '../data/map-navigation.js';

/** @typedef {{zoom:number,x:number,y:number}} MapView */
/** @typedef {{project:(p:number[])=>number[],unproject:(x:number,y:number)=>number[]}} Projection */
/** @type {WeakMap<HTMLCanvasElement,MapView>} */
const views=new WeakMap();
export const fullView=Object.freeze({zoom:1,x:0,y:0});

/** @param {HTMLCanvasElement} canvas @returns {MapView} */
export function mapView(canvas) { return views.get(canvas)??fullView; }

/** Offset is a fraction of the visible canvas, so rotation does not reset the view.
 * @param {HTMLCanvasElement} canvas @param {number} scale @param {number} x @param {number} y */
export function positionMap(canvas,scale,x,y) {
  const zoom=clamp(scale,1,rules.maxZoom);
  views.set(canvas,zoom===1 ? fullView : {zoom,x:clamp(x,1-zoom,0),y:clamp(y,1-zoom,0)});
}

/** Reproject a drag or a pinch around its moving centroid, measured in CSS pixels.
 * @param {HTMLCanvasElement} canvas @param {MapView} start @param {number[]} from
 * @param {number[]} to @param {number} ratio */
export function moveMap(canvas,start,from,to,ratio) {
  const zoom=clamp(start.zoom*ratio,1,rules.maxZoom),factor=zoom/start.zoom;
  positionMap(canvas,zoom,start.x*factor+(to[0]-from[0]*factor)/canvas.clientWidth,
    start.y*factor+(to[1]-from[1]*factor)/canvas.clientHeight);
}

/** @param {Projection} base @param {MapView} view @param {number} w @param {number} h @returns {Projection} */
export function mapProjection(base,view,w,h) {
  if(view.zoom===1) return base;
  return {
    project(p) {
      const [x,y]=base.project(p);
      return [x*view.zoom+view.x*w,y*view.zoom+view.y*h];
    },
    unproject(x,y) { return base.unproject((x-view.x*w)/view.zoom,(y-view.y*h)/view.zoom); },
  };
}

/** Fit points projected in the current view without allocating a larger bitmap.
 * @param {HTMLCanvasElement} canvas @param {number[][]} points */
export function frameMap(canvas,points) {
  if(!points.length) return;
  const {zoom,x,y}=mapView(canvas);
  let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
  for(const [u,v] of points) {
    const a=(u/canvas.clientWidth-x)/zoom,c=(v/canvas.clientHeight-y)/zoom;
    l=Math.min(l,a);r=Math.max(r,a);t=Math.min(t,c);b=Math.max(b,c);
  }
  const k=points.length===1?Math.max(zoom,rules.locateZoom):
    clamp((1-2*rules.routePadding)/Math.max(r-l,b-t),1,rules.maxZoom);
  positionMap(canvas,k,.5-k*(l+r)/2,.5-k*(t+b)/2);
}
