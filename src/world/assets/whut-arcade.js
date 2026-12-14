// @ts-check
import { arcade as c } from '../../data/whut-arcade.js';
/** @typedef {import('../../core/shape.js').Shape} Mesh */
const pearl='#d3e9e5',frame='#393b5b',black='#10152b';
/** @param {Mesh} mesh @param {number} x @param {number} y @param {number} z
 * @param {number} r @param {number} first @param {number} span @param {number} width @param {string} tint */
function arc(mesh,x,y,z,r,first,span,width,tint) {
  /** @param {number} a @param {number} radius */
  const p=(a,radius)=>[x,y+radius*Math.sin(a),z+radius*Math.cos(a)];
  const count=Math.ceil(span*9);
  for(let i=0;i<count;i++){
    const a=first+span*i/count,b=first+span*(i+1)/count;
    mesh.quad(p(a,r),p(b,r),p(b,r-width),p(a,r-width),tint,[-1,0,0]);
  }
}
/** @param {{sign:number[][]}} spec @param {{scenery:Mesh}} sinks */
export function emitDilaCorner({sign},{scenery:m}){
  // Set the play area into a tiled shop floor. All units in metres.
  for(let i=-6;i<8;i++)for(let j=-8;j<=8;j++)
    m.box([i*.66,-.038,j*.66],[.657,.076,.657],(i+j)%2?'#263351':'#212d48');
  m.box([3.18,1.85,0],[.16,3.7,11],black);
  for(const z of [-3.4,3.4])m.box([0,1.85,z],[8,3.76,.14],frame);
  m.box([0,3.59,0],[10,.18,11],black);
  for(let i=-4;i<6;i++){
    m.box([i*.8,3.458,0],[.058,.071,10],i%3?frame:c.mint);
    m.box([i*.8,1.66,-3.29],[.06,3.54,.09],i%3===0?c.pink:'#161b32');
    m.box([3.06,1.7,i*.8],[.08,3.49,.04],i%2===0?c.blue:frame);
  }
  for(const y of [.19,2.67,2.79]) {
    m.box([3.04,y,0],[.04,.042,10],y<2?c.pink:c.mint);
    m.box([0,y,-3.19],[8,.042,.04],y<2?c.pink:c.gold);
  }
  for(const z of [-2.41,-1.36,1.84,2.87]){
    const tint=z<0?c.pink:c.blue;
    m.beveledBox([1.87,.98,z],[.79,1.96,.85],frame,.08);
    m.box([1.451,1.33,z],[.062,.738,.71],black);
    m.box([1.392,1.92,z],[.24,.23,.963],tint);
    m.box([1.354,.88,z],[.37,.113,.91],black);
    for(const s of [-1,1]){
      m.box([1.448,1.32,z+s*.38],[.078,.85,.035],tint);
      m.box([1.23,.96,z+s*.19],[.078,.078,.09],c.gold);
      m.box([1.45,.42,z+s*.33],[.14,.8,.025],pearl);
    }
    arc(m,1.404,1.335,z,.253,.4,5.6,.037,tint);
    arc(m,1.403,1.335,z,.141,2.3,4.6,.039,c.blue);
    m.tube([.99,.03,z],[.99,.585,z],.094,.06,frame,10);
    m.tube([.99,.48,z],[.99,.598,z],.212,.212,tint,14);
    m.tube([.99,.018,z],[.99,.064,z],.23,.19,black,14);
  }
  // Suspended split fairings and a low faceted plinth. No circular cabinet.
  m.beveledBox([.32,.035,0],[1.48,.07,1.61],black,.12);
  m.box([-.335,.071,0],[.028,.012,1.5],c.gold);
  m.beveledBox([.959,.197,0],[.68,.391,1.26],frame,.12);
  m.beveledBox([.974,.744,0],[.432,1.1,.84],black,.13,0,.16);
  m.beveledBox([.89,1.395,0],[.33,1.153,1.27],frame,.072);
  m.beveledBox([.717,1.34,0],[.102,1.075,1.185],black,.045);
  for(const s of [-1,1]){
    const tint=s===1?c.gold:c.mint,y=1.35+s*.067;
    m.beveledBox([.938,1.287,s*.62],[.45,1.35,.132],pearl,.19,0,-.18);
    m.box([.763,1.511,s*.694],[.026,.79,.016],tint,0,-.18);
    m.beveledBox([.76,.555,s*.454],[.26,.76,.15],frame,.15,0,.27);
    m.box([.637,.55,s*.464],[.047,.68,.079],tint,0,.27);
    m.box([.181,.074,s*.74],[.98,.016,.025],tint);
    m.box([.59,.22,s*.39],[.048,.13,.326],black);
    for(let j=-3;j<=3;j++)m.box([.561,.22,s*.39+j*.039],[.023,.086,.012],'#56617c');
    for(let j=0;j<9;j++){
      const a=(s>0?-1.31:1.83)+j*.298;
      arc(m,.661,y,s*.073,.461,a,.233,.032,tint);
      arc(m,.657,y,s*.073,.409,a,.28,.008,pearl);
    }
  }
  m.beveledBox([.829,2.016,0],[.29,.276,1.3],black,.091);
  m.box([.676,2.15,0],[.041,.018,1.18],c.gold);
  for(const [y,z,w] of sign)m.box([.673,y,z],[.016,.0076,w],z<.111?pearl:c.gold);
  m.box([.687,.715,0],[.32,.115,.87],frame,0,.11);
  m.box([.517,.722,-.234],[.027,.04,.155],c.mint);
  for(const [i,[y,z]] of c.pads.entries()){
    const tint=i<4?c.mint:c.gold;
    m.beveledBox([.643,y,z],[.057,.162,.184],frame,.21);
    m.beveledBox([c.face+.01,y,z],[.02,.126,.15],tint,.17);
    m.box([c.face-.003,y,z],[.008,.089,.116],i<4?'#17646c':'#ab5637');
    for(let j=0;j<1+i%4;j++)m.box([c.face-.01,y,z-.041+j*.023],[.01,.038,.008],pearl);
  }
  for(let i=-1;i<2;i++)m.box([.66,1.33+i*.018,0],[.031,.007,.21],frame);
  // Soft-edged footprint under the standing rider.
  for(const s of [-1,1])m.ellipsoid([.065+s*.075,.071,.195*s],[.219,.005,.114],'#080d1d',16,4);
}
/** @param {{t:number,pose:ReturnType<typeof import('../../data/whut-arcade.js').arcadePose>}} spec @param {{scenery:Mesh}} sinks */
export function emitDilaLights({t,pose},{scenery:m}){
  for(const s of [-1,1]){
    const color=s<0?c.mint:c.gold;
    for(let i=0;i<4;i++){
      const a=t*2.6*s+i*1.57;
      arc(m,.652,1.344,0,.116+i*.024,a,.77,.011,color);
      const y=1.348+.312*Math.sin(a+.34),z=.47*Math.cos(a);
      m.box([.651,y,z],[.018,.046,.014],color,0,.22);
    }
  }
  for(const {pad,age} of pose.hits){
    const [y,z]=c.pads[pad],k=age/.26;
    arc(m,.579,y,z,.104+k*.1,.07,6.14,.019*(1-k),pad<4?c.mint:c.gold);
    if(k<.59)m.box([.602,y,z],[.009,.109,.123],'#fffced');
    for(let j=0;j<6;j++){
      const a=j*1.047,b=.122+.106*k;
      m.box([.543,y+b*Math.cos(a),z+b*Math.sin(a)],[.012,.032*(1-k),.01],c.gold);
    }
  }
  if(t>7.99&&t<8.96)for(const angle of [-.785,.785]){
    m.tube([.588,1.292,.086*Math.sin(angle)],[.588,1.424,-.086*Math.sin(angle)],.014,.014,c.pink,5);
  }
  if(pose.phone>.22) {
    const [x,y,z]=pose.hands[1];
    m.beveledBox([x+.019,y+.065,z],[.026,.169,.087],black,.14,.45,-.38);
    m.box([x+.002,y+.065,z+.008],[.006,.143,.077],c.mint,.45,-.38);
    for(let j=0;j<3;j++)m.box([x-.015+j*.012,y+.041+j*.029,z+.014],[.009,.013,.054],black,.45,-.38);
  }
}
