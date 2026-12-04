import { ioeConcourse } from '../../../data/map-assets.js';
import { facadeOf, lotBox, lotPart, lotPoint, masonry, pavement, scenery } from '../../geometry.js';
import { emitCantedBay, emitSashWindow, emitSteppedGable, emitStreetTreeBed } from '../../assets/index.js';

const sinks = { masonry };
const brick = '#9b5341',
  terra = '#c17d59',
  limestone = '#d8c8ae',
  bronze = '#665148';
function placed(face, u, y, v, width, height) {
  const [x, base, z] = face.point(u, y, v);
  return { x, y: base, z, yaw: face.yaw, width, height };
}
function sash(face, u, y, v, width, height, frame = limestone, glass = '#495760') {
  emitSashWindow({ ...placed(face, u, y, v, width, height), frame, glass, sill: frame }, sinks);
}
function bay(face, u, y, width, height, apron, frame, glass, projection) {
  emitCantedBay({ ...placed(face, u, y, 0.09, width, height), projection, frame, glass, apron }, sinks);
}
function gable(face, u, y, width, height, wall = terra, trim = limestone) {
  emitSteppedGable({ ...placed(face, u, y, 0.1, width, height), wall, trim }, sinks);
}
function beam(face, u, y, v, w, h, d, color) {
  masonry.box(face.point(u, y, v), [w, h, d], color, face.yaw);
}
function cornice(lot, y, thickness, overhang, color) {
  lotBox(lot, 0, y, 0, lot.w + overhang * 2, thickness, lot.depth + overhang * 2, color);
}

// Keep active street faces detailed around their corners. Courtyard windows
// use a pair of flat panes so the upper storeys stay inexpensive in a long view.
function rearWindows(lot, side, floors, base, pitch, spacing) {
  const f = facadeOf(lot, side),
    count = Math.max(1, Math.round(f.width / spacing)),
    step = f.width / count;
  for (let floor = 0; floor < floors; floor++)
    for (let i = 0; i < count; i++) {
      const u = (i + 0.5 - count / 2) * step,
        y = base + (floor + 0.52) * pitch;
      f.panel(u, y, step * 0.51, pitch * 0.56, '#56616a', 0.04);
    }
}
export function terraceBlock(lot, side, tone = brick) {
  const h = lot.height,
    f = facadeOf(lot, side),
    houses = Math.max(1, Math.round(f.width / 6.5));
  const width = f.width / houses,
    pitch = (h - 1.2) / 4;
  lotBox(lot, 0, h / 2, 0, lot.w, h, lot.depth, tone);
  cornice(lot, h - 0.34, 0.28, 0.28, limestone);
  for (const direction of [0, 1, 2, 3]) if (direction !== side) rearWindows(lot, direction, 4, 0, pitch, 3.35);
  for (let i = 0; i < houses; i++) {
    const u = (i + 0.5 - houses / 2) * width;
    const wall = [tone, '#8b6453', '#a07961', '#8b6958'][i % 4];
    f.panel(u, h * 0.5, width - 0.1, h - 0.9, wall, 0.04);
    f.panel(u, pitch * 0.49, width - 0.1, pitch, '#cabb9e', 0.12);
    for (let row = 0; row < 4; row++)
      for (let col = 0; col < 3; col++) {
        const pos = u + (col - 1) * width * 0.3;
        if (row === 0 && col === 0) {
          beam(f, pos, 1.36, 0.16, width * 0.24, 2.7, 0.3, limestone);
          f.panel(pos, 1.17, width * 0.18, 2.33, ['#283e39', '#472f30', '#273843'][i % 3], 0.37);
          f.panel(pos, 2.4, width * 0.18, 0.32, '#535e5c', 0.38);
          beam(f, pos, 0.1, 0.43, width * 0.32, 0.2, 0.86, '#aa9b84');
        } else sash(f, pos, pitch * row + 0.73, 0.15, width * 0.205, pitch * (row === 1 ? 0.68 : 0.57));
      }
    beam(f, u, h - 0.12, 0.17, width - 0.09, 0.24, 0.4, '#c6b8a1');
    // Party-wall chimney stacks break the roof silhouette at each house.
    beam(f, u - width * 0.4, h + 0.75, -2.5, 0.85, 1.55, 1.38, wall);
    for (const du of [-0.21, 0.21]) beam(f, u - width * 0.4 + du, h + 1.77, -2.5, 0.24, 0.49, 0.29, terra);
    f.panel(u + width * 0.17, 0.92, width * 0.54, 0.095, '#353c3a', 0.65);
    for (const du of [-0.23, 0, 0.23]) f.panel(u + width * (0.17 + du), 0.5, 0.065, 0.91, '#424341', 0.65);
  }
}

function historicHotel(lot) {
  const h = lot.height,
    f = facadeOf(lot, 3),
    w = f.width / 7,
    pitch = (h - 4) / 6;
  lotBox(lot, 0, h / 2, 0, lot.w, h, lot.depth, '#a15b45');
  // A steep green mansard sits behind the terracotta street gables.
  const corners = [
    [-1, -1],
    [-1, 1],
    [1, 1],
    [1, -1],
  ];
  const ring = (inset, y) =>
    corners.map(([sx, sz]) => lotPoint(lot, sx * (lot.w / 2 - inset), y, sz * (lot.depth / 2 - inset)));
  const eaves = ring(0.15, h),
    ridge = ring(2.65, h + 3.95);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4,
      angle = lot.yaw + ((i - 1) * Math.PI) / 2;
    masonry.quad(eaves[i], eaves[j], ridge[j], ridge[i], i % 2 ? '#5f6d60' : '#596b5e', [
      Math.sin(angle) * 0.82,
      0.57,
      Math.cos(angle) * 0.82,
    ]);
  }
  masonry.quad(...ridge, '#536054', [0, 1, 0]);
  for (const side of [0, 1, 2]) rearWindows(lot, side, 7, 0, h / 7, 2.45);
  for (let i = 0; i < 7; i++) {
    const u = (i - 3) * w;
    f.panel(u, h * 0.5, w - 0.24, h - 0.34, i % 2 ? '#a15a44' : '#ae6247', 0.04);
    beam(f, u, 2.05, 0.32, w - 0.26, 4.1, 0.64, '#ac6f53');
    const entries = i === 3 ? 3 : 2;
    for (let j = 0; j < entries; j++) {
      const col = u + ((j + 0.5 - entries / 2) * w) / (entries + 0.35);
      beam(f, col, 1.63, 0.72, w / (entries + 1.6), 3.1, 0.21, '#443c36');
      beam(f, col, 3.18, 0.77, w / (entries + 1.3), 0.26, 0.38, '#d49568');
    }
    for (let row = 0; row < 6; row++) {
      const y = 4 + row * pitch;
      if (i % 2 === 1 && row < 5) bay(f, u, y, w * 0.69, pitch, '#bd795a', '#da9e74', '#514e4c', 0.85);
      else
        for (const du of [-0.2, 0.2])
          sash(f, u + w * du, y + 0.34, 0.12, w * 0.26, pitch * 0.7, '#d09a75', '#55595a');
    }
    gable(f, u, h - 0.2, w * 0.88, i % 2 ? 3.6 : 4.7);
  }
  for (const y of [4.1, 7.25, h - 0.36]) beam(f, 0, y, 0.63, f.width + 0.3, 0.35, 1.14, '#cb8962');
  for (const side of [-1, 1]) {
    const u = side * (f.width * 0.5 - 1.25);
    const p = (y) => f.point(u, y, 0.35);
    masonry.tube(p(0.12), p(h + 1), 1.66, 1.66, terra, 8);
    for (const y of [4.2, 7.4, h - 0.3, h + 1]) masonry.tube(p(y), p(y + 0.23), 1.56, 1.56, '#d39a73', 8);
    masonry.tube(p(h + 1.23), p(h + 3.6), 1.91, 1.28, '#65786c', 8);
    masonry.tube(p(h + 3.6), p(h + 6.18), 1.28, 0.1, '#455d54', 8);
  }
  for (const u of [-w * 2.2, w * 2.2]) beam(f, u, h + 1.8, -6, 1.3, 4.5, 1.8, brick);
}
export function russellEastBlock(lot) {
  // The Bernard Street shops cut the model parcel into parallel strips.
  // The hotel and its later neighbour share the streetward strip.
  if (lot.w < 16) {
    lotBox(lot, 0, lot.height / 2, 0, lot.w, lot.height, lot.depth, '#8a6f60');
    rearWindows(lot, 1, 5, 0, 3.4, 3.5);
    return;
  }
  const north = lot.depth * 0.58;
  historicHotel(lotPart(lot, 0, (north - lot.depth) / 2, lot.w, north, 24.7));
  const modern = lotPart(lot, 0, north / 2, lot.w, lot.depth - north, 19.4);
  hotelWing(modern, 3, '#cfb99d', 6, true);
}

function hotelWing(lot, side, wall, floors, canted = false) {
  const h = lot.height,
    f = facadeOf(lot, side),
    n = Math.max(2, Math.round(f.width / 4.2)),
    w = f.width / n;
  const base = 3.4,
    pitch = (h - base - 0.5) / floors;
  lotBox(lot, 0, h / 2, 0, lot.w, h, lot.depth, wall);
  cornice(lot, h - 0.14, 0.32, 0.21, '#c7b79f');
  for (const other of [0, 1, 2, 3]) if (other !== side) rearWindows(lot, other, floors, base, pitch, 3.4);
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5 - n / 2) * w;
    f.panel(u, 1.71, w - 0.28, 3.23, '#776c5e');
    f.panel(u, 1.66, w * 0.8, 2.62, i % 5 ? '#536566' : '#3c4546', 0.09);
    for (let row = 0; row < floors; row++) {
      const y = base + row * pitch;
      if (canted && i % 3 === 1) bay(f, u, y, w * 0.92, pitch, wall, '#b2a597', '#536873', 0.66);
      else {
        f.panel(u, y + pitch * 0.52, w * 0.73, pitch * 0.71, '#d3c7b4', 0.06);
        f.panel(u, y + pitch * 0.53, w * 0.65, pitch * 0.6, '#515e60', 0.12);
        f.panel(u + w * 0.12, y + pitch * 0.53, 0.082, pitch * 0.58, '#b9b7a6', 0.18);
      }
    }
  }
  beam(f, 0, base, 0.43, f.width, 0.23, 0.97, '#c7b99f');
}
export function royalNationalHotel(lot) {
  const [street, rear, ...wings] = lot.parts;
  hotelWing(street, 3, '#a78560', 6, true);
  hotelWing(rear, 1, '#ae906b', 6);
  for (const wing of wings) hotelWing(wing, wing.z < lot.z ? 2 : 0, '#ab8b66', 5);
  const f = facadeOf(street, 3);
  for (const u of [-street.depth * 0.23, street.depth * 0.24]) {
    beam(f, u, 3.45, 1.05, 10.8, 0.28, 2.55, '#595c53');
    for (const dx of [-4.6, 4.6]) beam(f, u + dx, 1.7, 2.03, 0.19, 3.4, 0.19, '#655e51');
  }
}
export function tavistockHotel(lot) {
  hotelWing(lot, 2, '#aa755a', 6, true);
  const f = facadeOf(lot, 3);
  for (let row = 0; row < 6; row++)
    bay(f, 0, 3.4 + row * 2.35, f.width * 0.86, 2.34, '#a77a60', '#d4bf9e', '#576568', 0.62);
  const front = facadeOf(lot, 2);
  beam(front, -lot.w * 0.28, 3.36, 1.18, 11, 0.32, 2.65, '#526a64');
  for (let i = 0; i < 4; i++)
    beam(front, -lot.w * 0.28 + (i - 1.5) * 2.27, 1.59, 0.3, 2.12, 2.93, 0.44, '#485a56');
}

export function bookshopUpperFloors(lot) {
  for (const side of [0, 3]) {
    const f = facadeOf(lot, side),
      n = 5,
      span = f.width / n;
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5 - n / 2) * span;
      if (i % 2 === 0) {
        for (const y of [4.43, 8.55, 12.58]) bay(f, u, y, span * 0.84, 3.62, brick, '#d59a75', '#556063', 0.68);
        gable(f, u, lot.height - 0.26, span * 0.91, i === 2 ? 3.24 : 2.42, brick, '#ce9878');
      }
      beam(f, u - span * 0.48, 10.6, 0.13, 0.27, 12, 0.32, '#ad7058');
    }
  }
}

// East (street) and west (precinct) have distinct entrances and floor levels.
export function bedfordConcreteFront(lot, spine) {
  const f = facadeOf(lot, 1),
    n = Math.max(1, Math.round(f.width / 17)),
    span = f.width / n;
  for (let i = 0; i <= n; i++) {
    const u = (i - n / 2) * span;
    beam(f, u, lot.height * 0.51, 0.35, 0.76, lot.height * 0.98, 0.77, '#9d9484');
    beam(f, u, lot.height * 0.51, 0.79, 0.45, lot.height * 0.98, 0.16, '#b4aa97');
  }
  for (let row = 0; row < 5; row++) {
    const y = 3.87 + ((row + 0.05) * (lot.height - 3.87)) / 5;
    beam(f, 0, y, 0.42, f.width, 0.41, 0.95, '#b1a795');
    f.panel(0, y + 0.52, f.width - 0.22, 0.51, bronze, 0.2);
  }
  if (spine && f.width > 60) {
    for (const u of [-f.width * 0.32, f.width * 0.29]) {
      beam(f, u, 8.4, 0.88, span * 0.85, 5.9, 1.85, '#a89e8b');
      beam(f, u, 11.4, 1.03, span * 0.88, 0.24, 2.12, '#c4baa6');
      for (let rib = -4; rib <= 4; rib++) f.panel(u + rib * span * 0.091, 8.4, 0.084, 5.76, '#897f71', 1.89);
      f.panel(u, 6.13, span * 0.81, 0.49, '#89806e', 1.91);
    }
  }
}
export function concourseHeight(x, z) {
  const {
    foot: [left, right, near, far],
    landing: [a, b, c, d],
    rise,
  } = ioeConcourse;
  return (
    rise *
    Math.max(
      0,
      Math.min(
        1,
        (x - left) / (a - left),
        (right - x) / (right - b),
        (z - near) / (c - near),
        (far - z) / (far - d)
      )
    )
  );
}

export function emitConcourse(terrain) {
  const { foot, landing, rise } = ioeConcourse;
  const ring = ([a, b, c, d], y) => [
    [a, y, c],
    [a, y, d],
    [b, y, d],
    [b, y, c],
  ];
  const base = ring(foot, 0),
    top = ring(landing, rise);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const axis = i % 2 ? 2 : 0;
    const run = Math.abs(top[i][axis] - base[i][axis]);
    const slope = rise / run,
      length = Math.hypot(1, slope);
    const normal = [
      [-slope, 1, 0],
      [0, 1, slope],
      [slope, 1, 0],
      [0, 1, -slope],
    ][i].map((component) => component / length);
    terrain.quad(base[i], base[j], top[j], top[i], i % 2 ? '#b9ab96' : '#ab9d8a', normal);
  }
  terrain.quad(...top, '#c3b6a0');
}

export function bedfordEntrances(spine, wing, cores) {
  const f = facadeOf(spine, 1),
    u = -6.8;
  beam(f, u, 1.62, 1.51, 11.2, 3.24, 0.22, '#504941');
  for (let j = 0; j < 5; j++)
    beam(f, u + (j - 2) * 2.13, 1.67, 1.73, 1.97, 2.83, 0.14, j % 2 ? '#72817c' : '#425a59');
  beam(f, u, 3.55, 1.8, 12.6, 0.47, 3.25, '#807769');
  for (const edge of [-1, 1]) beam(f, u + edge * 5.84, 1.75, 2.35, 0.32, 3.5, 2.26, '#a69f91');
  for (let j = -2; j <= 2; j++) beam(f, u + j * 2.13 + 0.94, 1.68, 1.92, 0.095, 2.96, 0.14, '#c9c4b2');
  const west = facadeOf(wing, 3);
  const entryLevel = ioeConcourse.rise;
  beam(west, 0, entryLevel + 2.06, 0.19, 8.8, 3.95, 0.4, '#4f4b42');
  for (let j = 0; j < 4; j++) beam(west, (j - 1.5) * 1.87, entryLevel + 1.83, 0.45, 1.76, 2.91, 0.14, '#62716c');
  beam(west, 0, entryLevel + 3.59, 0.85, 9.8, 0.4, 1.8, '#b6ad98');
  for (let j = 0; j < 4; j++) {
    beam(west, (j - 1.5) * 1.87 + 0.85, entryLevel + 1.8, 0.63, 0.095, 3.1, 0.14, '#cec9b9');
    west.panel((j - 1.5) * 1.87, entryLevel + 1.4, 1.7, 0.09, '#d7cfc0', 0.68);
  }
  for (const core of cores) {
    const face = facadeOf(core, 3);
    for (const sign of [-1, 1]) {
      beam(face, sign * face.width * 0.35, core.height * 0.53, 0.47, 1.4, core.height * 1.06, 1.1, '#a69b89');
      beam(face, sign * face.width * 0.35, core.height + 1.2, -1.22, 1.42, 2.4, 4.65, '#b4aa95');
    }
    beam(face, 0, core.height + 1.04, -1.35, face.width * 0.53, 2.15, 4.1, '#887f70');
  }
}

export function engineeringFront(lot) {
  const f = facadeOf(lot, 0);
  beam(f, 0, 8.45, 0.25, f.width - 0.5, 15.6, 0.52, '#705a46');
  for (let row = 0; row < 4; row++) {
    const y = 4.35 + row * 3.25;
    f.panel(0, y + 1.1, f.width - 0.96, 2.57, '#556469', 0.64);
    for (let i = 0; i < 4; i++) beam(f, 0, y + i * 0.51, 0.76, f.width - 0.75, 0.16, 0.39, '#ad8970');
  }
  for (let i = -3; i <= 3; i++) beam(f, (i * f.width) / 7, 9.3, 0.65, 0.22, 13.3, 0.57, '#716959');
  beam(f, 2, 1.63, 0.72, 9.7, 3.12, 0.68, '#4c5c5c');
  beam(f, 2, 3.36, 1.39, 10.8, 0.28, 2.73, '#b1a795');
  // Taller brick shaft visible from Gower Street, behind the louvred street front.
  const tower = lotPart(lot, lot.w * 0.25, -lot.depth * 0.2, lot.w * 0.34, lot.depth * 0.49, lot.height + 4.8);
  lotBox(tower, 0, tower.height * 0.5, 0, tower.w, tower.height, tower.depth, '#8e5948');
  for (const side of [0, 1, 2, 3]) rearWindows(tower, side, 7, 0, 3.3, 2.9);
}

export function graftonForecourt() {
  // Hospital rear access and parking off Grafton Way. Markings stay inside
  // the court; the kerb-side access apron is open at both ends.
  pavement.box([-86, 0.063, -69], [65, 0.034, 24], '#7c7c75');
  pavement.box([-86, 0.094, -80], [65, 0.035, 2.12], '#c7c0af');
  // The surveyed rear car park has ten Blue Badge spaces. Leave a pedestrian
  // route between the two banks and the drop kerb opposite the rear doors.
  for (const start of [-114, -84]) {
    for (let i = 0; i <= 5; i++) pavement.box([start + i * 3.2, 0.096, -73.3], [0.092, 0.016, 5.7], '#cfcbc0');
    for (let i = 0; i < 5; i++) {
      const x = start + (i + 0.5) * 3.2,
        z = -73.6;
      const p = (u, v, y = 0.094) => [x + u, y, z + v];
      pavement.quad(p(-0.54, -0.54), p(-0.54, 0.54), p(0.54, 0.54), p(0.54, -0.54), '#47698b');
      const stripe = (a, b, width) => {
        const dx = b[0] - a[0],
          dz = b[1] - a[1],
          half = width / (2 * Math.hypot(dx, dz));
        const side = (point, s) => p(point[0] - s * dz * half, point[1] + s * dx * half, 0.105);
        pavement.quad(side(a, 1), side(b, 1), side(b, -1), side(a, -1), '#ece9db');
      };
      for (let k = 0; k < 7; k++) {
        const wheel = (j) => [
          -0.12 + 0.22 * Math.cos((j * Math.PI) / 4),
          0.13 + 0.22 * Math.sin((j * Math.PI) / 4),
        ];
        stripe(wheel(k), wheel(k + 1), 0.065);
      }
      stripe([-0.12, -0.28], [-0.08, 0.05], 0.085);
      stripe([-0.08, 0.05], [0.21, 0.05], 0.08);
      stripe([0.21, 0.05], [0.31, 0.27], 0.075);
      pavement.quad(
        p(-0.19, -0.43, 0.105),
        p(-0.19, -0.3, 0.105),
        p(-0.05, -0.3, 0.105),
        p(-0.05, -0.43, 0.105),
        '#ece9db'
      );
    }
  }
  for (const x of [-110, -78, -58]) {
    pavement.box([x, 0.042, -56.1], [6.2, 0.045, 2.85], '#b9b6a8');
    pavement.box([x, 0.071, -56.1], [5.74, 0.039, 2.47], '#728164');
    emitStreetTreeBed({ x, z: -56.1, yaw: 0 }, { scenery });
  }
  for (let i = 0; i < 7; i++) pavement.box([-68, 0.098, -78 + i * 0.98], [2.4, 0.018, 0.45], '#dedacb');
  for (const x of [-113.4, -103.9, -84.8, -75.2, -62.5])
    pavement.box([x, 0.1, -76.31], [1.52, 0.19, 0.27], '#b5afa1');
}
