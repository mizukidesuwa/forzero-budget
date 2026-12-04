import { along, courseFrame } from '../world/geometry.js';
import { firstTurnGuide } from '../data/interface.js';

const text = (zh, en) => (document.documentElement.lang === 'en' ? en : zh);

export function createFirstTurnGuide({ race, stage, canvas, clearInput, resetCamera, available }) {
  const dialog = document.createElement('dialog');
  dialog.id = 'rcRideGuide';
  dialog.setAttribute('aria-labelledby', 'rcGuideStage');
  dialog.innerHTML = `<div class="rcGuideScene">
    <strong id="rcGuideClock"></strong><strong id="rcGuideNav"></strong><strong id="rcGuideSpeed"></strong>
    <canvas id="rcGuideMini" width="224" height="134" aria-hidden="true"></canvas></div>
    <footer><div><b id="rcGuideStage"></b><small id="rcGuideTire"></small></div>
    <button type="button" class="action" id="rcGuideExit"></button>
    <button type="button" class="action primary" id="rcGuideNext"></button></footer>`;
  stage.append(dialog);
  const viewport = dialog.querySelector('.rcGuideScene');
  const get = (id) => dialog.querySelector('#' + id);
  const next = get('rcGuideNext');
  const slot = document.createComment('riding canvas');
  canvas.before(slot);
  let trial = null,
    phase,
    distance,
    elapsed,
    paused,
    entry,
    end,
    points;

  function drawMap() {
    const ctx = get('rcGuideMini').getContext('2d');
    const at = along(trial.event.path, distance);
    const { project, rows } = points;
    ctx.clearRect(0, 0, 224, 134);
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    for (const [limit, color] of [
      [Infinity, '#b2c2bf'],
      [distance, '#ff8751'],
    ]) {
      ctx.strokeStyle = color;
      ctx.beginPath();
      rows.forEach((row, i) => {
        if (row.distance <= limit) ctx[i ? 'lineTo' : 'moveTo'](...project(row.p));
      });
      if (Number.isFinite(limit)) ctx.lineTo(...project(at));
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(...project(at), 5, 0, Math.PI * 2);
    ctx.fillStyle = '#ff8751';
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  function sync() {
    const frame = courseFrame(trial.event.path, distance);
    const speed = phase === 'approach' ? firstTurnGuide.approachSpeed : phase === 'turn' ? firstTurnGuide.turnSpeed : 0;
    const rider = trial.rider;
    rider.position = trial.worldQuery.courseGround(trial.event, frame.p);
    rider.heading = Math.atan2(frame.f[2], frame.f[0]);
    rider.travel = distance;
    rider.pedalPhase = distance * firstTurnGuide.pedalRadiansPerMetre;
    rider.speed = paused ? 0 : speed;
    rider.lean = phase === 'turn' ? firstTurnGuide.turnLean : 0;
    trial.progressEstimate = distance;
    trial.nextGate = distance > trial.event.gates[1].distance ? 2 : 1;
    trial.trafficElapsed = elapsed;
    get('rcGuideClock').textContent = new Date(elapsed * 1000).toISOString().slice(14, 22);
    get('rcGuideSpeed').textContent = Math.round(rider.speed * 3.6) + ' km/h';
    get('rcGuideNav').textContent =
      phase === 'approach'
        ? '↱　' + Math.ceil(entry - distance) + ' m'
        : phase === 'complete'
          ? text('✓　通过首弯', '✓　Corner cleared')
          : text('↱　右转', '↱　Turn right');
    get('rcGuideStage').textContent = paused
      ? text('已暂停', 'Paused')
      : {
          approach: text('首弯导览 · 自动前进', 'First turn · Auto approach'),
          entry: text('已到入弯点', 'Corner entry'),
          turn: text('正在过弯', 'Cornering'),
          complete: text('首弯导览完成', 'Guide complete'),
        }[phase];
    next.textContent =
      phase === 'entry'
        ? text('向右入弯 →', 'Turn right →')
        : phase === 'complete'
          ? text('再跑一次', 'Replay')
          : paused
            ? text('继续', 'Resume')
            : text('暂停', 'Pause');
    drawMap();
  }

  function restart() {
    phase = 'approach';
    paused = false;
    elapsed = distance = 0;
    resetCamera();
    sync();
  }

  next.onclick = () => {
    if (phase === 'complete') return restart();
    if (phase === 'entry') phase = 'turn';
    else paused = !paused;
    sync();
  };
  get('rcGuideExit').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    slot.after(canvas);
    trial = null;
    clearInput();
    resetCamera();
    document.getElementById('rcGuideBtn')?.focus({ preventScroll: true });
  });
  dialog.addEventListener('keydown', (event) => event.stopPropagation());

  return {
    available,
    viewport,
    get trial() {
      return trial;
    },
    open() {
      if (trial || !available()) return;
      const course = race.event;
      entry = course.corners[0].entry.distance;
      end = course.corners[0].exit.distance + firstTurnGuide.exitRunout;
      const rows = course.path.rows.filter((row) => row.distance <= end + firstTurnGuide.mapLookahead);
      const xs = rows.map((row) => row.p[0]),
        zs = rows.map((row) => row.p[2]);
      const x = Math.min(...xs),
        z = Math.min(...zs);
      const scale = Math.min(192 / (Math.max(...xs) - x), 100 / (Math.max(...zs) - z));
      points = { rows, project: (p) => [16 + (p[0] - x) * scale, 17 + (p[2] - z) * scale] };
      // The guide owns its pose and progress. No physics, timing or save state is advanced.
      trial = {
        event: course,
        worldQuery: race.worldQuery,
        rider: { ...race.rider },
        freeTraffic: race.freeTraffic,
        phase: 'race',
        moved: true,
        onGuide: true,
        extraGhosts: [],
        interpolatedRiderPose() {
          return this.rider;
        },
      };
      clearInput();
      viewport.prepend(canvas);
      get('rcGuideTire').textContent =
        document.getElementById('bikeTyres').selectedOptions[0]?.textContent ?? '';
      get('rcGuideExit').textContent = text('返回发车区', 'Return to start');
      dialog.showModal();
      restart();
    },
    advance(dt) {
      if (!trial || paused || !['approach', 'turn'].includes(phase)) return;
      const target = phase === 'approach' ? entry : end;
      distance = Math.min(target, distance + trial.rider.speed * dt);
      elapsed += dt;
      if (distance >= target) phase = phase === 'approach' ? 'entry' : 'complete';
      sync();
    },
  };
}
