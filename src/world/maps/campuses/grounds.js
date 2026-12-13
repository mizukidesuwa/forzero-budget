import { ROAD_Y, UP, WATER_Y, mix, normalize, range } from '../../../core/math.js';
import { Shape } from '../../../core/shape.js';
import { campusGeometry as style, campusTraffic } from '../../../data/campus-survey.js';
import {
  emitCityTrafficVehicle, emitMountainTree, emitParkPavilion, emitRailFence, emitReedClump,
} from '../../assets/index.js';
import {
  campusFootprint, cityVehicles, courseFrame, emitTerrain, foliage, offsetVertex, pavement, scenery, treeSites,
} from '../../geometry.js';

function hills({survey,elevation},put) {
  if(!survey.hills.length) return;
  const step=style.hillStep;
  const lowX=Math.min(...survey.hills.map(h=>h.x-h.rx))-step;
  const lowZ=Math.min(...survey.hills.map(h=>h.z-h.rz))-step;
  const highX=Math.max(...survey.hills.map(h=>h.x+h.rx))+step;
  const highZ=Math.max(...survey.hills.map(h=>h.z+h.rz))+step;
  const at=(x,z)=>[x,elevation(x,z),z];
  emitTerrain(mesh=>{
    for(let x=lowX;x<highX;x+=step) for(let z=lowZ;z<highZ;z+=step) {
      const a=at(x,z), b=at(x,z+step), c=at(x+step,z+step), d=at(x+step,z);
      if(!(a[1]||b[1]||c[1]||d[1])) continue;
      const normal=normalize([a[1]+b[1]-c[1]-d[1],2*step,a[1]+d[1]-b[1]-c[1]]);
      mesh.quad(a,b,c,d,'#859e58',normal);
    }
  });
  const summit=survey.hills[0];
  emitParkPavilion({x:summit.x,z:summit.z,y:summit.h},{scenery,footprint:put});
  // Anchor the rows to the summit so adjusting the foot of a slope keeps the
  // gaps through the grove open. Allow half a terrain cell of scatter.
  const anchor=summit.x+step/2;
  const first=anchor-Math.ceil((anchor-lowX)/style.hillTrees)*style.hillTrees;
  for(let i=first;i<highX;i+=style.hillTrees) for(let j=lowZ;j<highZ;j+=style.hillTrees) {
    const x=i+range(-step/2,step/2),z=j+range(-step/2,step/2),y=elevation(x,z);
    if(y<.15 || Math.hypot(x-summit.x,z-summit.z)<10) continue;
    emitMountainTree({x,y,z,height:range(7,11),habitat:'ridge'},{scenery,foliage});
    treeSites.push({x,z,r:4,color:0});
  }
}

function crossings(layout,put) {
  for(const {kind,path} of layout.lines) {
    if(kind==='bridge') {
      // Use the actual bank intersections. Keep both ramp mouths unobstructed.
      let first=Infinity,last=0;
      for(let d=0;d<=path.length;d+=.5) {
        const {p:[x,,z]}=courseFrame(path,d);
        if(layout.wet(x,z)) { first=Math.min(first,d); last=d; }
      }
      if(first>=last) throw Error('Bridge without water');
      const a=courseFrame(path,Math.max(9,first-1)),b=courseFrame(path,Math.min(path.length-9,last+1));
      for(const side of [-1,1]) {
        const at=frame=>{const [x,,z]=offsetVertex(frame,side*(path.width+style.bridgeAllowance),0);return [x,z];};
        const from=at(a),to=at(b);
        const span=Math.hypot(from[0]-to[0],from[1]-to[1]),yaw=-Math.atan2(a.f[2],a.f[0]);
        scenery.box([(from[0]+to[0])/2,.083,(from[1]+to[1])/2],[span,.16,.52],'#c7bfb2',yaw);
        emitRailFence({from,to},{scenery,footprint:put});
      }
    }
    if(kind==='deck') {
      const [a,b]=path.rows.map(row=>row.p);
      const middle=(a[0]+b[0])/2,z=a[2];
      for(const s of [-1,1]) {
        const x=middle+s*8.4;
        scenery.box([x,2.58,z],[3.1,5.16,path.width*2],'#bcb6a4');
        put(x,z,3.1,path.width*2,0,5.16);
        for(let i=0;i<28;i++) {
          const at=(k,h)=>{
            const u=mix(a[0],b[0],k/28);
            return [u,layout.deckAt(u,z)+h,z+s*path.width];
          };
          scenery.quad(at(i,0),at(i+1,0),at(i+1,.75),at(i,.75),'#b6baaf',[0,0,-s]);
          scenery.tube(at(i,.81),at(i+1,.81),.084,.084,'#69726e',4,false);
        }
      }
      scenery.box([middle,4.9,z],[19,.4,path.width*2],'#8a8c80');
    }
  }
}

export function landscape(layout,solids) {
  const put=(x,z,w,d,yaw,top)=>solids.push(campusFootprint(x,z,w,d,yaw,top));
  hills(layout,put);
  crossings(layout,put);
  for (const bank of layout.survey.lakes) {
    if(bank.length<=5) continue;
    for(let i=1;i<bank.length;i++) {
      const [x,z]=bank[i-1],[u,v]=bank[i];
      const len=Math.hypot(u-x,v-z), nx=(v-z)/len,nz=(x-u)/len;
      const sign=layout.wet((x+u)/2+nx,(z+v)/2+nz)?-1:1;
      const tone=i%3?'#b9b8a0':'#b4b594';
      const edge=(f,h,d)=>[mix(x,u,f)+nx*d*sign,h,mix(z,v,f)+nz*d*sign];
      scenery.quad(edge(0,.023,0),edge(1,.023,0),edge(1,.026,1.45),edge(0,.026,1.45),tone);
      for(let j=style.banks/2;j<len;j+=style.banks) {
        const t=j/len,[px,,pz]=edge(t,0,range(4.3,7));
        if(layout.paved(px,pz,4)||layout.wet(px,pz)||layout.plaza(px,pz)) continue;
        if(i%3!==1) {
          emitMountainTree({x:px,y:0,z:pz,height:range(5,9),habitat:'bank',roadside:j<6},{scenery,foliage});
          treeSites.push({x:px,z:pz,r:3,color:2});
        }
        const [rx,,rz]=edge(t,0,-.5);
        if(layout.wet(rx,rz)&&!layout.paved(rx,rz,2))
          emitReedClump({x:rx,y:WATER_Y-.09,z:rz,yaw:i+t},{foliage});
      }
    }
  }
}

export function markings({lines}) {
  for(const {path,kind} of lines) {
    if(kind!=='city' && !(kind==='street' && path.width>=5)) continue;
    for(let i=1;i<path.rows.length;i++) {
      const a=path.rows[i-1],b=path.rows[i], length=b.distance-a.distance;
      const strip=(d,e,w1,w2,paint)=>{
        const point=(distance,offset)=>offsetVertex(courseFrame(path,distance),offset,ROAD_Y+.012);
        pavement.quad(point(d,w1),point(e,w1),point(e,w2),point(d,w2),paint,UP);
      };
      if(length<30) continue;
      for(let d=a.distance+11;d+14<b.distance;d+=9)
        strip(d,d+3,-.09,.09,kind==='city'?'#f1ca78':style.roadPaint);
      for(const side of [-1,1]) {
        const v=(path.width-.45)*side;
        strip(a.distance+10,b.distance-10,v-.07,v+.07,style.roadPaint);
      }
      if(length>100) for(let v=-path.width+1;v<path.width-1;v+=1.3)
        strip(a.distance+7,a.distance+10,v,v+.56,style.roadPaint);
    }
  }
}

export function buildCampusTraffic({lines}) {
  const {cars,roadSpeed,roadLength,lane,formation,terminalFade,reentryDistance,collisionOpacity}=campusTraffic;
  const models=cars.map((paint,i)=>{
    const shape=new Shape();
    emitCityTrafficVehicle({paint,bus:i===cars.length-1},{shape});
    return shape;
  });
  for(const {path,kind} of lines) {
    if(kind!=='city'||path.length<roadLength) continue;
    for(let i=0;i<models.length;i++) {
      const bus=i===models.length-1,direction=i%2?-1:1;
      cityVehicles.push({path,direction,offset:direction*path.width*lane,model:models[i],kind:bus?'bus':'car',
        halfL:bus?4.4:2.25,halfW:bus?1.22:.96,speed:roadSpeed,start:(i+.5)*path.length/models.length,
        formation,terminalFade,reentryDistance,collisionOpacity});
    }
  }
}
