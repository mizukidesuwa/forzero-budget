import { identity, multiply, perspective, transform, viewAt } from '../core/math.js';
import { trailRiderArt } from '../data/rider-skin-trail.js';
import { seatedTorso } from '../ride/everyday-rider-mesh.js';
import { bicycleRigCache, isEverydayRider, poweredRiderPose, riderSkinBodyCache, uploadPoweredRig } from '../ride/models.js';
import { bicycleMotion } from '../data/ride-presentation.js';
import { bicycleRenderPose } from './bicycle-presentation.js';
import sharedRules from '../data/shared-rules.cjs';
import { bicycleAppearance } from '../ride/vehicles.js';
import { createRiderPoseMesh } from './pose-stream.js';
import { createPreviewRenderer } from './preview-mesh.js';

function previewHead(skin) {
  if (isEverydayRider(skin)) return { center:trailRiderArt.headCenter, radius:0 };
  const parts = skin.model.parts.filter(part => part.id === 'head' || part.anchor === 'head');
  if(skin.schemaVersion===2) {
    const region=parts.length?parts:skin.model.parts;
    const boxes=region.map(p=>sharedRules.skinV2.boundsFor(p,{envelope:sharedRules.skinModelEnvelope,defaults:skin.proportions}));
    const low=[0,1,2].map(k=>Math.min(...boxes.map(b=>b.low[k])));
    const high=[0,1,2].map(k=>Math.max(...boxes.map(b=>b.high[k])));
    const center=low.map((v,i)=>(v+high[i])*.5);
    return {center,radius:Math.hypot(...high.map((v,i)=>v-center[i]))};
  }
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
      items = poweredRiderPose(rig,root,{steering,travel,brakePitch,
        frontTravel:brakePitch*(vehicle==='trail' ? 1 : .4), rearTravel:-brakePitch*.22},entry,limbs);
      bodyMatrix = items[1][1];
    }
    const torso = view==='face' && isEverydayRider(entry.skin) ? seatedTorso(vehicle) : null;
    const focus = view==='face' ? transform(bodyMatrix, torso ? transform(torso,head.center) : head.center) : (vehicle==='chair'?.65:.86);
    const radius=head.radius;
    const faceView = view === 'face' && Array.isArray(focus);
    const target = faceView ? focus : [0,focus,0];
    const distance = faceView ? Math.max(.76, .92 * h / w, radius * 3.55 * Math.max(1,h/w)) : Math.max(3.6, 4.45 * h / w);
    const eye = faceView
      ? [target[0] + Math.cos(angle)*distance, target[1] + .06, target[2] + Math.sin(angle)*distance]
      : [Math.cos(angle)*distance, focus + 1.2, Math.sin(angle)*distance];
    gpu.drawFrame(items,multiply(perspective(.63,w/h,faceView ? .05 : .1,20),viewAt(eye,target).matrix));
  };
}
