import { identity, multiply, perspective, transform, viewAt } from '../core/math.js';
import { trailRiderArt } from '../data/rider-skin-trail.js';
import { bicycleRigCache, isEverydayRider, poweredRiderPose, riderSkinBodyCache, uploadPoweredRig } from '../ride/models.js';
import { bicycleMotion } from '../data/ride-presentation.js';
import { bicycleRenderPose } from './bicycle-presentation.js';
import sharedRules from '../data/shared-rules.cjs';
import { bicycleAppearance } from '../ride/vehicles.js';
import { createRiderPoseMesh } from './pose-stream.js';

const vertex = `#version 300 es
layout(location = 0) in vec3 p;
layout(location = 1) in vec3 n;
layout(location = 2) in vec3 c;
uniform mat4 vp;
uniform mat4 model;
out vec3 color;
void main() {
  vec3 normal = normalize(mat3(model) * n);
  float light = .61 + .39 * max(0., dot(normal, normalize(vec3(.5, 1., .62))));
  color = c * light;
  gl_Position = vp * model * vec4(p, 1.);
}`;
const fragment = `#version 300 es
precision mediump float;
in vec3 color;
out vec4 pixel;
void main() { pixel = vec4(color, 1.); }`;

function createPreviewRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { alpha:false, antialias:true, powerPreference:'low-power' });
  if (!gl) throw new Error('WebGL 2 unavailable');
  const program = gl.createProgram();
  for (const [kind,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
    const shader = gl.createShader(kind);
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  const vp = gl.getUniformLocation(program,'vp'), model = gl.getUniformLocation(program,'model');

  class Mesh {
    constructor(shape) {
      this.vao = gl.createVertexArray();
      this.vertex = gl.createBuffer();
      this.index = gl.createBuffer();
      this.pose = gl.createBuffer();
      this.update(shape);
    }
    update(shape) {
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER,this.vertex);
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(shape.vertices),gl.STATIC_DRAW);
      for (let i=0;i<3;i++) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i,3,gl.FLOAT,false,44,i*12);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.index);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint32Array(shape.indices),gl.STATIC_DRAW);
      this.count = shape.indices.length;
    }
    updatePositions(data) {
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER,this.pose);
      gl.bufferData(gl.ARRAY_BUFFER,data,gl.DYNAMIC_DRAW);
      gl.vertexAttribPointer(0,3,gl.FLOAT,false,24,0);
      gl.vertexAttribPointer(1,3,gl.FLOAT,false,24,12);
    }
    dispose() {
      gl.deleteVertexArray(this.vao);
      for (const buffer of [this.vertex,this.index,this.pose]) gl.deleteBuffer(buffer);
    }
  }

  return {
    Mesh,
    draw(items, angle, focus, view = 'full', radius = 0) {
      const width = canvas.width, resY = canvas.height;
      gl.viewport(0,0,width,resY);
      gl.enable(gl.DEPTH_TEST);
      gl.clearColor(.082,.128,.112,1);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      gl.useProgram(program);
      const faceView = view === 'face' && Array.isArray(focus);
      const target = faceView ? focus : [0,focus,0];
      const distance = faceView ? Math.max(.76, .92 * resY / width, radius * 3.55 * Math.max(1,resY/width)) : Math.max(3.6, 4.45 * resY / width);
      const eye = faceView
        ? [target[0] + Math.cos(angle)*distance, target[1] + .06, target[2] + Math.sin(angle)*distance]
        : [Math.cos(angle)*distance, focus + 1.2, Math.sin(angle)*distance];
      gl.uniformMatrix4fv(vp,false,multiply(perspective(.63,width/resY,faceView ? .05 : .1,20),viewAt(eye,target).matrix));
      for (const [mesh,matrix] of items) {
        if (!mesh?.count) continue;
        gl.bindVertexArray(mesh.vao);
        gl.uniformMatrix4fv(model,false,matrix);
      gl.drawElements(gl.TRIANGLES,mesh.count,gl.UNSIGNED_INT,mesh.offset ?? 0);
      }
      gl.bindVertexArray(null);
    },
  };
}

function previewHead(skin) {
  if (isEverydayRider(skin)) return { center:trailRiderArt.headCenter, radius:0 };
  const parts = skin.model.parts.filter(part => part.id === 'head' || part.anchor === 'head');
  const {low,high} = sharedRules.skinModelEnvelope(parts,skin.proportions);
  const center = low.map((v,i) => (v+high[i])*.5);
  return { center, radius: Math.hypot(...high.map((v,i) => v-center[i])) };
}

export function createWorkshopPreview(canvas) {
  const gpu = createPreviewRenderer(canvas);
  const bicycles = bicycleRigCache(gpu,2), skins = riderSkinBodyCache(gpu,2), powered = new Map();
  const limbs = createRiderPoseMesh(gpu);
  const root = identity();
  let previous, entry, head;

  return (spec, { profile,bike,vehicle,action,angle,clock,view='full' }) => {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return;
    const scaleDpr = Math.min(2,window.devicePixelRatio || 1);
    const w = Math.round(width*scaleDpr), h = Math.round(height*scaleDpr);
    if (canvas.width!==w || canvas.height!==h) { canvas.width=w; canvas.height=h; }
    const steering = action==='steer' ? Math.sin(clock*2.25)*.95 : 0;
    const travel = action==='ride' ? clock*1.35 : 0;
    const brakePitch = action==='brake' ? (1-Math.cos(clock*2.4))*.5*bicycleMotion.fullBrakePitch : 0;
    if (spec !== previous) {
      entry = skins.prepare(spec);
      head = previewHead(entry.skin);
      previous = spec;
    }
    let items, bodyMatrix;
    if (vehicle==='bike') {
      const rig = bicycles.prepare(bicycleAppearance(profile,bike));
      const pose = bicycleRenderPose(rig, limbs, root, {
        turn: -.253 * steering, travel, skin: entry.skin, body: entry.bikeBodyMesh, options: { brakePitch },
        forkTravel: Math.min(bicycleMotion.maxForkTravel, brakePitch * bicycleMotion.brakeDive),
      });
      items = pose.items;
      bodyMatrix = pose.bodyPose;
    } else {
      if (!powered.has(vehicle)) powered.set(vehicle,uploadPoweredRig(gpu,vehicle));
      const rig = powered.get(vehicle);
      items = poweredRiderPose(rig,root,{steering,travel,brakePitch},entry,limbs);
      bodyMatrix = items[1][1];
    }
    const focus = view==='face' ? transform(bodyMatrix, head.center) : (vehicle==='chair'?.65:.86);
    gpu.draw(items,angle,focus,view,head.radius);
  };
}
