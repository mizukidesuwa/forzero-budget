import { clamp, placement } from '../core/math.js';
import { commuteRules } from '../data/commute.js';
import { londonTraffic,trafficRules } from '../data/traffic.js';
import { trafficPosition,cachedTrafficPosition,trafficCandidates } from '../world/traffic.js';
import { frustumPlanes, seesBounds } from './bounds.js';

const queryDistance = Math.max(londonTraffic.render.drawDistance,
  commuteRules.cycleRender.drawDistance, commuteRules.motorRender.drawDistance);

// A projected near miss is presentation only. The mark is depth tested by
// the scene (walls and crests still occlude it) and fades on both approaches.
function cue(camera,rider,actor,pose,p,time,distance,opacity,meshes,batches) {
  const rules=trafficRules.sight;
  if(distance<rules.near || rider.speed<1 || distance>(rider.speed+actor.speed)*rules.horizon+actor.halfL) return;
  const fx=Math.cos(rider.heading),fz=Math.sin(rider.heading);
  const dx=p[0]-rider.position[0],dz=p[2]-rider.position[2];
  if(dx*fx+dz*fz<0 || Math.abs(p[1]-rider.position[1])>2.2) return;
  const across=(pose.frame.f[2]*fx-pose.frame.f[0]*fz)*actor.direction;
  const side=Math.abs(across)>.55;
  if(Math.abs(dz*fx-dx*fz)>rules.lateral+actor.halfW+Math.abs(across)*actor.speed*rules.horizon+4) return;
  let best=Infinity,at=0;
  for(let t=rules.step;t<=rules.horizon;t+=rules.step) {
    const next=trafficPosition(actor,time+t);
    if(!next || next.entering || next.opacity<actor.collisionOpacity) continue;
    const x=next.point[0]-rider.position[0],z=next.point[2]-rider.position[2];
    const along=Math.max(0,Math.abs(x*fx+z*fz-rider.speed*t)-actor.halfL-(rider.speed+actor.speed)*rules.step*.5);
    const miss=Math.hypot(along,z*fx-x*fz);
    if(miss<best) { best=miss;at=t; }
  }
  const alpha=opacity*clamp((rules.horizon-at)/rules.fade,0,1)*
    clamp((distance-rules.near)/(rules.full-rules.near),0,1)*clamp(rules.lateral+actor.halfW-best,0,1);
  if(alpha<=0) return;
  const mesh=meshes.get(side?'crossing':'closing');
  const scale=Math.max(rules.minScale,distance*rules.scale);
  const yaw=Math.atan2(camera.back[0],camera.back[2])+(side && across<0?Math.PI:0);
  const m=placement([p[0],p[1]+(actor.height??2)+rules.lift*scale,p[2]],0,yaw);
  for(let i=0;i<12;i++) m[i]*=scale;
  if(!batches.has(mesh)) batches.set(mesh,[]);
  batches.get(mesh).push([m,alpha]);
}

export function prepareTraffic(camera, time, actors, meshes, elevation, grade = null, rider = null) {
  const [ex, , ez] = camera.eye;
  const models = [], batches = new Map();
  const planes=camera.vp?frustumPlanes(camera.vp):null;
  for (const actor of trafficCandidates(actors,time,ex,ez,queryDistance)) {
    const {detailDistance,fadeDistance,drawDistance}=actor.pedalModel?commuteRules.cycleRender:
      actor.timetable?commuteRules.motorRender:londonTraffic.render;
    const pose = cachedTrafficPosition(actor, time);
    if (!pose || pose.opacity <= 0) continue;
    const { frame, point } = pose;
    const dx = point[0] - ex, dz = point[2] - ez, distanceSq = dx * dx + dz * dz;
    if (distanceSq >= drawDistance * drawDistance) continue;
    const renderPoint = [point[0], point[1] + elevation(point[0],point[2],frame.f), point[2]];
    if (planes) {
      const [x, y, z] = renderPoint;
      const radius = Math.hypot(actor.halfL, actor.halfW);
      if (!seesBounds(planes, {
        low: [x - radius, y - .1, z - radius], high: [x + radius, y + (actor.height??3.8), z + radius],
      })) continue;
    }
    const heading = Math.atan2(frame.f[2] * actor.direction, frame.f[0] * actor.direction);
    const transform = placement(renderPoint, 0, -heading, grade ? Math.atan(grade(renderPoint, heading)) : 0);
    const close=pose.pedal?actor.pedalModel:actor.model;
    const mesh = meshes.get(pose.signal ? actor.signal : distanceSq < detailDistance * detailDistance ? close : actor.lodModel ?? close);
    const rangeOpacity = clamp((drawDistance - Math.sqrt(distanceSq)) / (drawDistance - fadeDistance), 0, 1);
    if (!batches.has(mesh)) batches.set(mesh, []);
    const opacity=Math.min(pose.opacity,rangeOpacity);
    batches.get(mesh).push([transform,opacity]);
    if(rider) cue(camera,rider,actor,pose,renderPoint,time,Math.sqrt(distanceSq),opacity,meshes,batches);
  }
  return { models, batches };
}

export function createTrafficBatchDrawer(gl) {
  const buffer = gl.createBuffer();
  const configured = new WeakSet();
  const stride = 17;
  let data = new Float32Array(0);
  return (batches, setUniforms) => {
    for (const [mesh, instances] of batches) {
      gl.bindVertexArray(mesh.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      if (!configured.has(mesh)) {
        for (let column = 0; column < 5; column++) {
          const location = 4 + column;
          gl.enableVertexAttribArray(location);
          gl.vertexAttribPointer(location, column === 4 ? 1 : 4, gl.FLOAT, false, stride * 4, column * 16);
          gl.vertexAttribDivisor(location, 1);
        }
        configured.add(mesh);
      }
      const count = instances.length, size = count * stride;
      if (data.length < size) data = new Float32Array(size);
      for (let index = 0; index < count; index++) {
        const [matrix, opacity] = instances[index], offset = index * stride;
        data.set(matrix, offset);
        data[offset + 16] = opacity;
      }
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW, 0, size);
      setUniforms(mesh, null, null, null);
      gl.drawElementsInstanced(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, mesh.offset, count);
    }
  };
}
