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
    vec3 screen=vec3(.58,1.38,.0)-world;
    float glow=1./(1.+3.8*dot(screen,screen));
    float light=.56+.44*sin(clock*5.+world.z*5.);
    vec3 rgb=base*(key+vec3(.14,.29,.42)*max(0.,-n.x)+tint*1.09*max(0.,n.x)*glow);
    float bright=smoothstep(.991,1.,max(base.r,max(base.g,base.b)));
    rgb+=bright*base*.71+tint*(.04+.13*light)*glow;
    rgb+=vec3(.13,.024,.078)*max(0.,-n.z)*max(0.,1.-abs(world.z)*.45);
    if(world.y<.08){
      float stripe=exp(-12.*abs(abs(world.z)-.74));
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
function camera(t,aspect) {
  let eye,target,fov;
  if(t<arcade.cut||t>arcade.out){
    const a=t<arcade.cut?t/arcade.cut:(arcade.duration-t)/(arcade.duration-arcade.out);
    eye=[-2.52+a*.43,1.44+.29*a,1.96+a*.22];target=[.42,1.092,0];fov=.721;
  }else if(t<arcade.reverse){
    eye=[-1.02+(t-arcade.cut)*.094,2.93,.21-(t-arcade.cut)*.12];target=[.478,1.38,0];fov=.703;
  }else{
    eye=[-.625-(t-7.26)*.09,1.71,2.05];target=[.37,1.32,.035];fov=.708;
  }
  if(aspect<1.13)eye=add(target,scale(subtract(eye,target),1.13/aspect));
  return multiply(perspective(fov,aspect,.035,15),viewAt(eye,target).matrix);
}
export function createDilaRenderer(canvas,skin) {
  const gpu=createPreviewRenderer(canvas,lighting);
  const room=new Shape(),lights=new Shape(),actor=standingRider(skin);
  emitDilaCorner({sign:marquee()},{scenery:room});
  const meshes=[room,actor.torso,actor.head,actor.limbs,lights].map(s=>new gpu.Mesh(s));
  const [corner,body,helmet,limbs,pads]=meshes,I=identity(),floor=placement([0,.075,0]);
  return {
    draw(t,replay) {
      const pose=arcadePose(t,replay);
      lights.clearGeometry();
      emitDilaLights({t,pose},{scenery:lights});
      const {bodyPose,headPose}=actor.pose({...pose,hands:pose.hands.map(p=>subtract(p,[0,.075,0]))});
      limbs.update(actor.limbs);pads.update(lights);
      gpu.drawFrame([[corner,I],[body,multiply(floor,bodyPose)],[helmet,multiply(floor,headPose)],[limbs,floor],[pads,I]],
        camera(t,canvas.width/canvas.height),t);
      return pose;
    },
    dispose(){for(const mesh of meshes)mesh.dispose();gpu.dispose();}
  };
}
