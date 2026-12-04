import { makeRider, FRONT, REAR } from '../ride/models.js';
import { bicycleStyle, bicyclePaints } from '../ride/vehicles.js';

const project = ([x, y, z]) => [302 + 222 * (0.975 * x + 0.2 * z), 257 - 203 * y + 11 * x - 19 * z];
const targets = {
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
const names = {
  tyres: ['轮胎', 'Tyres'],
  gears: ['传动', 'Gearing'],
  brakes: ['刹车', 'Brakes'],
  frame: ['车架', 'Frame'],
  sprint: ['冲刺', 'Sprint'],
};
export function setupBikeView(container, onSelect) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  container.append(canvas);
  const buttons = {};
  let last = null;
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
  canvas.onclick = (event) => {
    const rect = canvas.getBoundingClientRect(),
      x = ((event.clientX - rect.x) * 600) / rect.width,
      y = ((event.clientY - rect.y) * 300) / rect.height;
    for (const hub of [REAR, FRONT]) {
      const [cx, cy] = project(hub);
      const d = Math.hypot((x - cx) / 75, (y - cy) / 70);
      if (d > 0.68 && d < 1.19) {
        onSelect('tyres');
        return;
      }
    }
    let best = 'frame',
      distance = Infinity;
    for (const [slot, [p]] of Object.entries(targets)) {
      const [cx, cy] = project(p),
        d = Math.hypot(cx - x, cy - y);
      if (d < distance) {
        best = slot;
        distance = d;
      }
    }
    if (distance < 72) onSelect(best);
  };
  function paint() {
    if (!last || !container.clientWidth) return;
    const { parts, slot, look, paintId, en } = last;
    const scale = (Math.min(2, devicePixelRatio || 1) * container.clientWidth) / 600;
    canvas.width = Math.round(600 * scale);
    canvas.height = Math.round(300 * scale);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const parts3d = makeRider(
      Object.hasOwn(bicyclePaints, paintId) ? paintId : 'classic',
      bicycleStyle(look),
      parts.tyres,
      parts.frame,
      false
    );
    const tris = [];
    for (const [mesh, offset] of [
      [parts3d.wheels, REAR],
      [parts3d.wheels, FRONT],
      [parts3d.frame, [0, 0, 0]],
      [parts3d.steering, parts3d.pivot],
    ]) {
      const vs = mesh.vertices,
        indices = mesh.indices;
      for (let i = 0; i < indices.length; i += 3) {
        const j = indices[i] * 11,
          points = [indices[i], indices[i + 1], indices[i + 2]].map((index) =>
            offset.map((v, k) => vs[index * 11 + k] + v)
          );
        const shade = 0.85 + 0.32 * Math.max(0, -0.35 * vs[j + 3] + 0.67 * vs[j + 4] + 0.47 * vs[j + 5]);
        const color = [6, 7, 8].map((k) => Math.min(255, Math.round(vs[j + k] * 255 * shade)));
        tris.push({
          xy: points.map(project),
          z: points.reduce((acc, p) => acc + p[2] - 0.2 * p[0] + 0.08 * p[1], 0),
          color: 'rgb(' + color.join(',') + ')',
        });
      }
    }
    ctx.fillStyle = '#101b1b22';
    ctx.beginPath();
    ctx.ellipse(307, 262, 205, 7, 0.025, 0, Math.PI * 2);
    ctx.fill();
    tris.sort((a, b) => a.z - b.z);
    for (const t of tris) {
      ctx.beginPath();
      t.xy.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fillStyle = ctx.strokeStyle = t.color;
      ctx.lineWidth = 0.34;
      ctx.fill();
      ctx.stroke();
    }
    if (slot === 'tyres') {
      ctx.strokeStyle = '#ff823e';
      ctx.lineWidth = 2;
      for (const hub of [REAR, FRONT]) {
        const [x, y] = project(hub);
        ctx.beginPath();
        ctx.ellipse(x, y, 74, 70, 0.065, 0, 2 * Math.PI);
        ctx.stroke();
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
      buttons[name].textContent = names[name][en ? 1 : 0];
      buttons[name].setAttribute('aria-pressed', String(selected));
    }
  }
  new ResizeObserver(paint).observe(container);
  return (spec) => {
    last = spec;
    paint();
  };
}
