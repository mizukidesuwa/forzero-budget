import { makeRider, makeEbike, makeTrailBike, makeWheelchair, FRONT, REAR, TYRE_RADIUS } from '../ride/models.js';
import { bicycleStyle, bicyclePaints } from '../ride/vehicles.js';

const bikeTargets = {
  tyres: [
    [0.92, 0.45, 0],
    [531, 210],
  ],
  gears: [
    [-0.57, 0.36, 0.08],
    [86, 230],
  ],
  brakes: [
    [0.58, 0.68, 0.07],
    [487, 53],
  ],
  frame: [
    [0.08, 0.66, 0],
    [292, 27],
  ],
  sprint: [
    [-0.07, 0.35, 0.08],
    [312, 276],
  ],
};
const targetsByVehicle = {
  bike: bikeTargets,
  ebike: {
    tyres: [[.94, .28, 0], [525, 211]],
    motor: [[-.63, .286, .035], [84, 199]],
    brakes: [[.69, .32, .066], [508, 66]],
    geometry: [[.17, .36, .04], [347, 270]],
    thermal: [[-.39, .51, .09], [125, 44]],
  },
  trail: {
    tyres: [[1.03, .32, 0], [533, 211]],
    gears: [[-.08, .44, .12], [163, 271]],
    suspension: [[.58, .56, .09], [374, 27]],
    brakes: [[.75, .32, .09], [506, 68]],
    traction: [[-.62, .34, .07], [84, 122]],
  },
  chair: {
    wheels: [[-.38, .27, .35], [88, 161]],
    motor: [[-.11, .31, .21], [148, 271]],
    caster: [[.449, .099, .232], [487, 253]],
    brakes: [[-.15, .263, .35], [133, 48]],
    motorSplit: [[.21, .8, .27], [440, 51]],
  },
};
const poweredModels = { ebike: makeEbike, trail: makeTrailBike, chair: makeWheelchair };
const sideView = ([x, y, z]) => [302 + 222 * (.975 * x + .2 * z), 257 - 203 * y - 5 * x + 24 * z];
const chairView = ([x, y, z]) => [287 + 253 * x + 131 * z, 249 - 222 * y - 28 * x + 54 * z];

function projectVehicle(spec, project) {
  const { vehicle, parts, look, paintId } = spec;
  const paint = Object.hasOwn(bicyclePaints, paintId) ? paintId : 'classic';
  const model = vehicle === 'bike'
    ? makeRider(paint, bicycleStyle(look), parts.tyres, parts.frame, false)
    : poweredModels[vehicle]();
  const mounts = model.mounts ?? [REAR, FRONT].map(center => ({ center, radius: TYRE_RADIUS }));
  const meshes = mounts.map(mount => [mount.caster ? model.casters : model.wheels, mount.center]);
  meshes.push([model.frame, [0, 0, 0]]);
  if (model.base) meshes.push([model.base, [0, 0, 0]]);
  if (model.swing) meshes.push([model.swing, [0, 0, 0]]);
  if (model.steering) meshes.push([model.steering, model.pivot]);
  if (model.forkLower) meshes.push([model.forkLower, model.pivot]);

  const depth = vehicle === 'chair'
    ? ([x, y, z]) => z - .52 * x + .31 * y
    : ([x, y, z]) => z - .205 * x + .123 * y;
  const tris = [];
  for (const [mesh, offset] of meshes) {
    const vs = mesh.vertices, indices = mesh.indices;
    for (let i = 0; i < indices.length; i += 3) {
      const j = indices[i] * 11;
      const points = [indices[i], indices[i + 1], indices[i + 2]].map(index =>
        offset.map((v, k) => vs[index * 11 + k] + v));
      const shade = .85 + .32 * Math.max(0, -.35 * vs[j + 3] + .67 * vs[j + 4] + .47 * vs[j + 5]);
      const color = [6, 7, 8].map(k => Math.min(255, Math.round(vs[j + k] * 255 * shade)));
      tris.push({
        xy: points.map(project),
        z: depth(points[0]) + depth(points[1]) + depth(points[2]),
        color: 'rgb(' + color.join(',') + ')',
      });
    }
  }
  const wheels = mounts.map(({ center, radius, caster }) => {
    const [x, y] = project(center);
    const [edgeX, edgeY] = project([center[0] + radius, center[1], center[2]]);
    const [, topY] = project([center[0], center[1] + radius, center[2]]);
    const slot = caster ? 'caster' : vehicle === 'chair' ? 'wheels' : 'tyres';
    return { x, y, rx: edgeX - x, ry: y - topY, shear: (edgeY - y) / (edgeX - x), slot };
  });
  return { wheels, tris: tris.sort((a, b) => a.z - b.z) };
}

export function setupVehicleView(container, onSelect) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  container.append(canvas);
  const buttons = {};
  let last, geometry, modelKey, project, targets;
  function setPins() {
    container.replaceChildren(canvas);
    for (const [slot, [, label]] of Object.entries(targets)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'rcPin';
      button.dataset.part = slot;
      button.style.left = label[0] / 6 + '%';
      button.style.top = label[1] / 3 + '%';
      button.onclick = () => onSelect(slot);
      container.append(button);
      buttons[slot] = button;
    }
  }
  canvas.onclick = (event) => {
    const rect = canvas.getBoundingClientRect(),
      x = ((event.clientX - rect.x) * 600) / rect.width,
      y = ((event.clientY - rect.y) * 300) / rect.height;
    if (!geometry) return;
    let nearestSlot, distance = Infinity;
    for (const [slot, [anchor]] of Object.entries(targets)) {
      const [cx, cy] = project(anchor);
      const gap = Math.hypot(cx - x, cy - y);
      if (gap < distance) {
        nearestSlot = slot;
        distance = gap;
      }
    }
    // Brake and motor markers can sit directly on a wheel.
    if (distance <= 14) return onSelect(nearestSlot);
    for (const wheel of geometry.wheels) {
      const dx = x - wheel.x;
      const d = Math.hypot(dx / wheel.rx, (y - wheel.y - wheel.shear * dx) / wheel.ry);
      if (d > 0.68 && d < 1.19) {
        onSelect(wheel.slot);
        return;
      }
    }
    if (distance < 72) onSelect(nearestSlot);
  };
  function paint() {
    if (!last || !container.clientWidth) return;
    const { slot, labels } = last;
    const scale = (Math.min(2, devicePixelRatio || 1) * container.clientWidth) / 600;
    canvas.width = Math.round(600 * scale);
    canvas.height = Math.round(300 * scale);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.fillStyle = '#101b1b22';
    ctx.beginPath();
    ctx.ellipse(307, 262, 205, 7, 0.025, 0, Math.PI * 2);
    ctx.fill();
    for (const t of geometry.tris) {
      ctx.beginPath();
      t.xy.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fillStyle = ctx.strokeStyle = t.color;
      ctx.lineWidth = 0.34;
      ctx.fill();
      ctx.stroke();
    }
    if (['tyres', 'wheels', 'caster'].includes(slot)) {
      ctx.strokeStyle = '#ff823e';
      ctx.lineWidth = 2;
      for (const wheel of geometry.wheels) {
        if (wheel.slot !== slot) continue;
        ctx.save();
        ctx.transform(1, wheel.shear, 0, 1, wheel.x, wheel.y);
        ctx.beginPath();
        ctx.ellipse(0, 0, wheel.rx, wheel.ry, 0, 0, 2 * Math.PI);
        ctx.stroke();
        ctx.restore();
      }
    }
    for (const [name, [point, label]] of Object.entries(targets)) {
      const [x, y] = project(point),
        selected = name === slot;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(label[0], label[1]);
      ctx.lineWidth = selected ? 2 : 1.2;
      ctx.strokeStyle = selected ? '#fe7b35' : '#435354';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, selected ? 4 : 2.8, 0, 2 * Math.PI);
      ctx.fillStyle = selected ? '#ff7b32' : '#425252';
      ctx.fill();
      buttons[name].textContent = labels[name];
      buttons[name].setAttribute('aria-pressed', String(selected));
    }
  }
  new ResizeObserver(paint).observe(container);
  return (spec) => {
    if (spec.vehicle !== last?.vehicle) {
      targets = targetsByVehicle[spec.vehicle];
      project = spec.vehicle === 'chair' ? chairView : sideView;
      setPins();
    }
    const key = spec.vehicle === 'bike'
      ? JSON.stringify([spec.vehicle, spec.paintId, spec.look, spec.parts.tyres, spec.parts.frame])
      : spec.vehicle;
    if (key === modelKey && last?.slot === spec.slot && last.labels[spec.slot] === spec.labels[spec.slot]) return;
    if (key !== modelKey) {
      geometry = projectVehicle(spec, project);
      modelKey = key;
    }
    last = spec;
    paint();
  };
}
