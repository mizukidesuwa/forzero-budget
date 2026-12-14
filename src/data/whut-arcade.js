// @ts-check
import { clamp,lerpPoint } from '../core/math.js';

export const arcade=Object.freeze({duration:13.6,phone:10.55,cut:3.28,reverse:7.26,out:11.2,face:.618,
  pads:[[1.03,-.22],[1.19,-.405],[1.45,-.362],[1.606,-.132],
    [1.12,.146],[1.277,.385],[1.536,.366],[1.665,.148]],
  mint:'#56ffdc',gold:'#ffbf57',pink:'#ff688d',blue:'#70b9ff',dark:'#14192e'});
/** Motion keyframes only. -1 is the resting pose, -2 the deliberate miss.
 * @type {number[][][]} */
const takes=[
  [[0,-1,-1],[1,1,5],[1.63,2,4],[2.19,0,6],[2.91,3,7],[3.76,1,4],[4.48,2,5],
   [5.02,3,4],[5.64,7,0],[6.33,6,1],[7.05,3,4],[7.72,2,7],[8.41,1,-2],[9.34,0,5],[10.08,3,7]],
  [[0,-1,-1],[.94,0,7],[1.74,3,4],[2.32,1,5],[2.98,2,6],[3.61,7,0],[4.42,6,1],
   [5.16,3,4],[5.65,2,7],[6.48,1,6],[7.21,0,5],[7.94,-2,4],[8.57,3,7],[9.03,2,5],[10.08,0,4]],
];
/** @param {number} n */
function ease(n) { const x=clamp(n,0,1);return x*x*(3-2*x); }
/** @param {number} id @param {number} s */
function grip(id,s) {
  if(id===-1)return [.163,.807,.223*s];
  if(id===-2)return [.39,1.38,.516*s];
  const [y,z]=arcade.pads[id];
  return [arcade.face-.045,y,z];
}
/** @param {number} t @param {boolean} replay */
export function arcadePose(t,replay) {
  const frames=takes[replay?1:0];
  const phone=ease((t-arcade.phone)/1.04);
  /** @type {{pad:number,age:number,key:number}[]} */
  const hits=[];
  const hands=[-1,1].map(s=>{
    const col=s===-1?1:2,when=t-((s===1)!==replay?.18:0);
    let i=0;
    while(i+1<frames.length&&frames[i+1][0]<=when)i++;
    const a=frames[i],b=frames[Math.min(i+1,frames.length-1)];
    const p=a===b?0:clamp((when-a[0]-.045)/(b[0]-a[0]-.075),0,1);
    const u=grip(a[col],s),v=grip(b[col],s);
    const point=lerpPoint(u,v,ease(p));
    const sweep=a[col]>=0&&b[col]>=0&&Math.sign(u[2])!==Math.sign(v[2]);
    point[0]-=Math.sin(p*Math.PI)*(sweep?.028:.135);
    if(sweep)point[1]+=s<0?.11*Math.sin(p*Math.PI):-.1*Math.sin(p*Math.PI);
    if(a[col]>=0&&when-a[0]<.26)hits.push({pad:a[col],age:when-a[0],key:col*100+i});
    return lerpPoint(point,s===1?[.29,1.228,.329]:[.10,.8,-.20],phone);
  });
  const weight=(hands[0][2]+hands[1][2])*.24+.025*Math.sin(t*3.8);
  const dip=.018+.018*Math.cos(t*5.6)+.063*ease((t-7.8)/.6)*(1-ease((t-8.5)/.73));
  return {hands,hits,weight,dip,turn:-weight*1.6-.63*phone,look:-.17*Math.cos(t*3)-.63*phone,phone};
}
