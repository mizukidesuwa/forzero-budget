import everyday from '../data/everyday-rider.cjs';
import { arcade,arcadePose } from '../data/whut-arcade.js';
import { identity,placement,multiply,perspective,viewAt,add,scale,subtract } from '../core/math.js';
import { Shape } from '../core/shape.js';
import { standingRider } from '../ride/models.js';
import { emitDilaCorner,emitDilaLights } from '../world/assets/index.js';
import { createPreviewRenderer } from './preview-mesh.js';

const lighting={
  vertex:`#version 300 es
  layout(location=0) in vec3 p;
  layout(location=1) in vec3 n;
  layout(location=2) in vec3 c;
  uniform mat4 vp,model;
  out vec3 normal,base,world;
  void main(){
    world=(model*vec4(p,1.)).xyz;
    normal=normalize(mat3(model)*n);
    base=c;
    gl_Position=vp*vec4(world,1.);
  }`,
  fragment:`#version 300 es
  precision highp float;
  uniform float clock;
  in vec3 normal,base,world;
  out vec4 pixel;
  void main(){
    vec3 n=normalize(normal);
    vec3 key=vec3(.91,.88,1.)*(.43+.48*max(0.,dot(n,normalize(vec3(-.65,1.,.43)))));
    vec3 tint=mix(vec3(.16,1.,.97),vec3(1.,.52,.19),smoothstep(-.28,.28,world.z));
    vec3 screen=vec3(.58,1.38,sign(world.z)*.635)-world;
    float glow=1./(1.+3.8*dot(screen,screen));
    float light=.56+.44*sin(clock*5.+world.z*5.);
    vec3 rgb=base*(key+vec3(.14,.29,.42)*max(0.,-n.x)+tint*1.09*max(0.,n.x)*glow);
    float bright=smoothstep(.991,1.,max(base.r,max(base.g,base.b)));
    rgb+=bright*base*.71+tint*(.04+.13*light)*glow;
    rgb+=vec3(.13,.024,.078)*max(0.,-n.z)*max(0.,1.-abs(world.z)*.45);
    if(world.y<.08){
      float stripe=exp(-12.*abs(abs(world.z)-1.24));
      rgb+=tint*(stripe*.41+.19*glow)*max(0.,1.-abs(world.x-.21)*.5);
      rgb+=vec3(.12,.047,.12)*exp(-2.*abs(world.z+1.75));
    }
    rgb=mix(rgb,vec3(.061,.056,.146),smoothstep(1.55,4.3,length(world-vec3(.3,1.,0.)))*.52);
    pixel=vec4(rgb,1.);
  }`,
};

// Convert our own title to shallow in-world lettering so it shares perspective
// and occlusion with the fascia, even when the game is opened from file://.
function marquee(){
  const canvas=document.createElement('canvas');
  canvas.width=144;canvas.height=32;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.font='900 26px system-ui,sans-serif';
  ctx.fillText('滴蜡 DX',22,25);
  const {data}=ctx.getImageData(0,0,144,32),sign=[];
  for(let i=0;i<32;i++){
    let a=-1;
    for(let j=0;j<=144;j++){
      const ink=j<144&&data[(i*144+j)*4+3]>86;
      if(ink&&a<0)a=j;
      if(!ink&&a>=0){
        sign.push([2.015+(16-i)*.0075,((j+a)/2-72)*.0083,(j-a)*.0083]);a=-1;
      }
    }
  }
  return sign;
}
function camera(t,aspect,replay) {
  let eye,target,fov;
  const end=t>=arcade.out;
  if(t<arcade.cut||end){
    const u=end?(arcade.duration-t)/(arcade.duration-arcade.out):t/arcade.cut;
    const dir=(end!==replay)?-1:1;
    eye=[-3.07+.49*u,1.39+.52*u,dir*(1.93-u*.84)];target=[.47,1.126,0];fov=.754;
  }else if(t<arcade.reverse){
    const u=(t-arcade.cut)/(arcade.reverse-arcade.cut);
    eye=[-.864+.2*u,2.64+.26*u,1.3-.57*u];target=[.56,1.36,.624];fov=.826;
  }else if(t<arcade.phone){
    const u=(t-arcade.reverse)/(arcade.phone-arcade.reverse);
    eye=[-1.88+.43*u,1.68+.33*u,2.34-.34*u];target=[.54,1.34,.33];fov=.665;
  }else{
    eye=[-.14,1.59,2.04];target=[.19,1.38,.71];fov=.72;
  }
  const fit=(t<arcade.cut||end)?1.4:1.16;
  if(aspect<fit)eye=add(target,scale(subtract(eye,target),fit/aspect));
  return multiply(perspective(fov,aspect,.035,15),viewAt(eye,target).matrix);
}
export function createDilaRenderer(canvas,skin) {
  const gpu=createPreviewRenderer(canvas,lighting);
  const room=new Shape();
  emitDilaCorner({sign:marquee()},{scenery:room});
  const meshes=[];
  function mesh(shape){
    const result=new gpu.Mesh(shape);
    meshes.push(result);
    return result;
  }
  const corner=mesh(room);
  // The blue kit is local to this standing rig. Recolour its jersey and cap
  // without touching a player's saved palette or the shared rider mesh.
  function tintKit(shape,waiting=false){
    const v=shape.vertices;
    for(let i=6;i<v.length;i+=11){
      if(v[i+2]<=v[i+1]||v[i+2]<.38)continue;
      const blue=v[i+2];
      v[i]=blue*1.13;v[i+1]=blue*(waiting?.78:.44);v[i+2]=blue*(waiting?.22:.64);
    }
  }
  function player(kit,z){
    const actor=standingRider(kit),lights=new Shape();
    if(z<0){tintKit(actor.torso);tintKit(actor.head);}
    const body=mesh(actor.torso),head=mesh(actor.head),limbs=mesh(actor.limbs),pads=mesh(lights);
    const floor=placement([0,.075,z]),cabinet=placement([0,0,z]);
    return (t,pose)=>{
      lights.clearGeometry();
      emitDilaLights({t,pose},{scenery:lights});
      const {bodyPose,headPose}=actor.pose({...pose,hands:pose.hands.map(p=>subtract(p,[0,.075,0]))});
      if(z<0)tintKit(actor.limbs);
      limbs.update(actor.limbs);pads.update(lights);
      return [[body,multiply(floor,bodyPose)],[head,multiply(floor,headPose)],[limbs,floor],[pads,cabinet]];
    };
  }
  const main=player(skin,arcade.offset),other=player(everyday,-arcade.offset);
  const guest=standingRider(everyday);
  const waiting=guest.pose({hands:[[.08,.79,-.22],[.12,.79,.22]],weight:.03,dip:.015,turn:-.32,look:-.04});
  const queue=placement([-.61,.012,-1.99],0,-.68);
  const crowd=[guest.torso,guest.head,guest.limbs].map((shape,i)=>{
    tintKit(shape,true);
    return [mesh(shape),multiply(queue,[waiting.bodyPose,waiting.headPose,identity()][i])];
  });
  return {
    draw(t,replay) {
      const pose=arcadePose(t,replay),second=arcadePose(t,!replay,true);
      gpu.drawFrame([[corner,identity()],...crowd,...main(t,pose),...other(t,second)],camera(t,canvas.width/canvas.height,replay),t);
      return pose;
    },
    dispose(){for(const item of meshes)item.dispose();gpu.dispose();}
  };
}
