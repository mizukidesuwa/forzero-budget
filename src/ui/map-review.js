import { replayAt } from '../replay/ghost.js';
import { sizeCanvas } from '../core/canvas-size.js';
import { advanceMapReplay, mapReplay, replayGapAt } from '../replay/map-replay.js';
import { open } from '../replay/replay-player.js';
import { mapView,mapProjection } from './map-viewport.js';
import { resolveMap } from '../world/registry.js';
import { message, setLabel, translate } from './language.js';

const timingLabels = {
  'clock-interrupted': '采样时钟中断',
  'clock-evidence-missing': '校时证据不足',
  'clock-origin-missing': '发令时刻缺失，无法对齐对局时间',
  'unconfirmed-result': '赛果未确认',
  'clock-error-exceeded': '单轨校时误差超出容差',
  'combined-clock-error': '合计校时误差超出容差',
  'clock-not-aligned': '时间未对齐',
};

export function createMapReview({ ui, race, getMapOpen, openMap, redraw, timeLabel, signedSeconds }) {
  const selector = document.getElementById('replayTrack');
  const splitPicker = document.getElementById('replaySplit');
  let choices = [];
  let durationMs = 0;

  function reset(player, run = null) {
    Object.assign(mapReplay, { player, run, frame: null, time: 0, playing: false, lastDraw: null });
    choices = [{ label: translate('对局时间'), mode: 'match', duration: player?.durationMs ?? 0 }];
    if (player) {
      for (const { segment } of player.segments) {
        for (const track of segment.tracks) {
          if (track.timeBasis === 'match' && !segment.overlayIssue) continue;
          const name = player.record.participants.find(person => person.participantId === track.participantId)?.name;
          choices.push({
            label: `${segment.segmentId} · ${name}`, mode: track.timeBasis, participantId: track.participantId,
            segmentId: segment.segmentId, start: segment.startMs,
            end: segment.endMs,
            duration: track.timeBasis === 'local' ? track.samples.at(-1).tMs : segment.endMs - segment.startMs,
          });
        }
      }
    }
    selector.hidden = choices.length <= 1;
    selector.replaceChildren(...choices.map(({ label }, index) => new Option(label, String(index))));
    const splits = player?.record.result?.splitsMs ?? run?.splits;
    const positions = Array.isArray(splits) ? splits.map((split, index) => new Option(`${index + 1} · ${timeLabel(split)}`, String(split))) : [];
    const events = player?.record.segments.flatMap(segment => segment.markers.map(marker =>
      new Option(`${translate(marker.label)} · ${timeLabel(marker.tMs)}`, String(marker.tMs)))) ?? [];
    splitPicker.hidden = !positions.length && !events.length;
    splitPicker.replaceChildren(new Option(translate(events.length ? '定位分段或事件' : '定位分段'), ''), ...positions, ...events);
  }

  function openReplayRecord(record, options = {}) {
    const player = open(record, record.result?.mapRevisionKnown===false ? () => null : resolveMap, options.markerPresenters);
    const { timeMs, splitsMs } = player.record.result ?? {};
    const times = Number.isFinite(timeMs) && Array.isArray(splitsMs)
      ? [timeLabel(timeMs),splitsMs.map(timeLabel).join(' / ')].filter(Boolean).join(' · ') : '';
    mapReplay.external = { player, description: [options.description,times].filter(Boolean).join(' · ') };
    reset(player);
    if (Number.isFinite(options.initialMs)) mapReplay.time = options.initialMs;
    if (ui.onlineDialog.open) ui.onlineDialog.close();
    openMap(true);
    update(0);
    return player;
  }

  function externalFrame(choice) {
    const player = mapReplay.player;
    if (choice.mode === 'local') {
      const local = player.seekLocal(choice.segmentId, choice.participantId, mapReplay.time);
      return local && {
        ...local, positions: [{ participantId: choice.participantId, sample: local.sample }],
        markers: [], selectedParticipant: choice.participantId,
      };
    }
    const time = mapReplay.time >= choice.duration ? choice.end ?? player.durationMs : mapReplay.time + (choice.start ?? 0);
    const frame = player.seek(time);
    if (!frame) return null;
    if (choice.participantId) {
      frame.selectedParticipant = choice.participantId;
      frame.positions = frame.positions.filter(position => position.participantId === choice.participantId);
    } else if (!frame.overlayAllowed) frame.positions = frame.positions.slice(0, 1);
    return frame;
  }

  function describeFrame(frame, extra = '') {
    const view = frame?.view;
    const displayTime = view?.segment.overlayIssue === 'clock-origin-missing' && frame.localMs === undefined
      ? frame.tMs - view.segment.startMs : mapReplay.time;
    const time = timeLabel(displayTime);
    ui.replaySeek.setAttribute('aria-valuetext', time);
    const notes = [time];
    if (view?.requiredMap) {
      notes.push(mapReplay.player.record.result?.mapRevisionKnown===false?translate('地图修订未核实'):
        message`缺少地图 ${view.requiredMap.mapId} 修订 ${view.requiredMap.mapRevision}`);
    }
    if (frame?.localMs !== undefined) {
      notes.push(translate('时间未对齐'));
      if (frame.timing?.reason) notes.push(translate(timingLabels[frame.timing.reason] ?? frame.timing.reason));
    } else if (view?.segment.overlayIssue) {
      notes.push(translate(timingLabels[view.segment.overlayIssue] ?? view.segment.overlayIssue));
      if (Number.isFinite(view.segment.combinedClockErrorMs)) {
        notes.push(message`合计校时误差 ${view.segment.combinedClockErrorMs.toFixed(2)} 毫秒`);
      }
    }
    if (view?.segment.missingTracks.length) {
      const ids = new Set(view.segment.missingTracks.map(track => track.participantId));
      const names = mapReplay.player.record.participants.filter(person => ids.has(person.participantId)).map(person => person.name);
      notes.push(message`轨迹缺失 ${names.join(', ')}`);
    }
    for (const { participantId } of frame?.positions ?? []) {
      const track = view.segment.tracks.find(track => track.participantId === participantId);
      const current = frame.localMs ?? frame.tMs;
      const gap = track?.gaps.find(({ startMs, endMs }) => current > startMs && current < endMs);
      if (!gap) continue;
      const person = mapReplay.player.record.participants.find(person => person.participantId === participantId);
      notes.push(message`${person?.name ?? participantId} 缺段 ${timeLabel(gap.startMs)}–${timeLabel(gap.endMs)}`);
    }
    const marker = frame?.markers.at(-1);
    if (marker) notes.push(translate(marker.detail));
    if (extra) notes.push(extra);
    ui.replayDetail.dataset.timeMs = String(mapReplay.time);
    setLabel(ui.replayDetail, notes.join(' · '));
  }

  function update(dt) {
    const external = mapReplay.external;
    const run = external ? null : race.lastRun;
    const ref = run?.comparison ?? race.reference;
    ui.mapReplay.hidden = !getMapOpen() || !external && (race.phase !== 'done' || !run || !run.replayRecord && !run.samples?.length);
    if (ui.mapReplay.hidden) {
      mapReplay.playing = false;
      mapReplay.lastDraw = null;
      return;
    }
    if (!external && mapReplay.run !== run) reset(run.replayRecord ? open(run.replayRecord, resolveMap) : null, run);
    const choice = choices[Number(selector.value)] ?? choices[0];
    durationMs = external ? choice.duration : Math.max(run.time, ref?.time ?? 0);
    advanceMapReplay(mapReplay, dt, durationMs);
    // The range control can shorten fractional milliseconds, so give it exact 0 and 1 endpoints.
    ui.replaySeek.disabled = durationMs === 0;
    ui.replaySeek.value = String(durationMs ? mapReplay.time / durationMs : 0);
    setLabel(ui.replayPlay, mapReplay.playing ? '暂停' : '播放');
    if (mapReplay.lastDraw === mapReplay.time) return;
    mapReplay.lastDraw = mapReplay.time;
    if (external) {
      mapReplay.frame = externalFrame(choice);
      const map = mapReplay.frame?.view?.map;
      setLabel(ui.mapTitle,map?message`${translate(map.name)} · 修订 ${map.mapRevision}`:'复盘');
      describeFrame(mapReplay.frame, external.description);
    } else {
      mapReplay.frame = mapReplay.player?.seek(Math.min(mapReplay.time, run.time)) ?? null;
      const seconds = timeLabel(run.time);
      let comparison = '';
      if (run.samples?.length && ref?.samples?.length) {
        const a = replayAt(run, Math.min(mapReplay.time, run.time));
        const b = replayAt(ref, Math.min(mapReplay.time, ref.time));
        const gap = replayGapAt(run, ref, mapReplay.time);
        comparison = message`速度差 ${((a.speed - b.speed) * 3.6).toFixed(1)} km/h` +
          (gap === null ? '' : message` · 秒差 ${signedSeconds(gap)}`);
      }
      describeFrame(mapReplay.frame, [seconds, comparison].filter(Boolean).join(' · '));
    }
    redraw();
  }

  function init() {
    ui.replayPlay.addEventListener('click', () => {
      if (mapReplay.time >= durationMs) mapReplay.time = 0;
      mapReplay.playing = !mapReplay.playing;
    });
    ui.replaySpeed.addEventListener('change', () => { mapReplay.speed = Number(ui.replaySpeed.value); });
    ui.replaySeek.addEventListener('input', () => {
      mapReplay.time = ui.replaySeek.valueAsNumber * durationMs;
      mapReplay.playing = false;
    });
    selector.addEventListener('change', () => {
      Object.assign(mapReplay, { time: 0, playing: false, lastDraw: null });
    });
    splitPicker.addEventListener('change', () => {
      if (splitPicker.value === '') return;
      if (!selector.hidden) selector.value = '0';
      Object.assign(mapReplay, { time: Number(splitPicker.value), playing: false, lastDraw: null });
    });
  }

  return { init, update, openReplayRecord };
}

const replayColors = ['#ff8a50', '#80dadd', '#ead172', '#cdafff'];

export function drawArchivedReplay(canvas, width, height, dpr, { player }, frame) {
  const pixels = [Math.round(width * dpr), Math.round(height * dpr)];
  sizeCanvas(canvas, pixels[0], pixels[1]);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#203f37';
  ctx.fillRect(0, 0, width, height);
  const { view } = frame ?? {};
  if (!view?.map) return;
  const {project}=mapProjection(view.map.projection(width,height,18),mapView(canvas),width,height);
  const colorFor = id => replayColors[player.record.participants.findIndex(person => person.participantId === id) % replayColors.length];
  function path(points) {
    ctx.beginPath();
    points.forEach((point, i) => {
      const [x, y] = project(point);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }
  ctx.strokeStyle = '#719786';
  ctx.lineWidth = 1.5;
  for (const road of view.map.polylines) path(road);
  ctx.lineWidth = 2.5;
  for (const { participantId } of frame.positions) {
    const track = view.segment.tracks.find(track => track.participantId === participantId);
    if (!track) continue;
    ctx.strokeStyle = colorFor(track.participantId);
    let line = [];
    let previous = null;
    for (const sample of track.samples) {
      const inGap = track.gaps.some(gap => sample.tMs > gap.startMs && sample.tMs < gap.endMs);
      if (previous && track.gaps.some(gap => gap.startMs < sample.tMs && gap.endMs > previous.tMs)) {
        if (line.length > 1) path(line);
        line = [];
      }
      if (!inGap) line.push([sample.x, sample.y, sample.z]);
      previous = sample;
    }
    if (line.length > 1) path(line);
  }
  for (const { participantId, sample } of frame.positions) {
    if (!sample) continue;
    const [x, y] = project([sample.x, sample.y, sample.z]);
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, 2 * Math.PI);
    ctx.fillStyle = colorFor(participantId);
    ctx.fill();
  }
}
