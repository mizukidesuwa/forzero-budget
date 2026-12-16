// @ts-check
import { clamp, ROAD_Y } from '../core/math.js';
import { navigationRules as rules } from '../data/navigation.js';
import { along } from './geometry.js';
import { shortestNetworkLeg } from './route-builder.js';

/** @typedef {ReturnType<typeof import('./maps/campuses/layout.js').campusLayout>['graph']} CampusNetwork */
/** @typedef {ReturnType<typeof import('./road-network.js').seedRoadNetwork> & {navigationEdgeIds?:readonly string[],navigationGraph?:RoadGraph}} RoadGraph */
/** @typedef {NonNullable<ReturnType<RoadGraph['edgeById']>>} RoadEdge */
/** @typedef {{ edge: RoadEdge, at: number }} RoadSnap */
/** @typedef {(x: number, z: number, forward: number[]) => number} HeightSampler */
/** @typedef {{ edge: RoadEdge, start: number, end: number }} RoadLeg */
/** @typedef {{ id: string, title: string, hint?: string, angle?: number, place?: string, dismissible?: boolean, tone?: 'default' | 'courier' }} GuidanceStatus */
/** @typedef {{ controls?: boolean, status?: GuidanceStatus, line?: number[][] | null, target?: number[] | null }} GuidanceInput */

/**
 * Inspect upcoming route segments within the speed-scaled lookahead window and return the first turn cue.
 * @param {Record<string, readonly number[]>} points
 * @param {readonly string[]} path
 * @param {readonly number[]} position
 * @param {number} speed
 */
export function upcomingTurn(points, path, [x, , z], speed) {
  const limit = clamp(Math.abs(speed) * rules.turnLead, rules.turnMin, rules.turnMax);
  let distance = 0;
  for (let i = 0; i + 1 < path.length; i++) {
    const [a, b] = points[path[i]], [c, d] = points[path[i + 1]];
    distance += Math.hypot(a - x, b - z);
    if (distance > limit) break;
    const angle = Math.atan2(d - b, c - a) - Math.atan2(b - z, a - x);
    const turn = Math.atan2(Math.sin(angle), Math.cos(angle));
    if (Math.abs(turn) >= rules.turnAngle) return { turn, distance, now: distance <= rules.turnNow };
    x = a;
    z = b;
  }
  return null;
}

/**
 * Node-targeted road planner. Reuses the workshop graph and never switches decks merely because two
 * road centre lines touch on the 2D map.
 * @param {CampusNetwork} graph
 * @param {string} goal
 * @param {HeightSampler} height
 */
export function createNodeRoadPlanner(graph, goal, height) {
  /** @type {string[]} */
  let path = [];
  /** @type {number[]} */
  let last = [];
  const { points } = graph;
  /** @param {string} id @returns {number[]} */
  function mark(id) {
    const [x, z] = points[id];
    return [x, ROAD_Y, z];
  }
  /** @param {readonly number[]} position @param {number} [speed] */
  function update([x, y, z], speed = 0) {
    /** @param {string} key */
    const dist = key => Math.hypot(points[key][0] - x, points[key][1] - z);
    if (!path.length || Math.hypot(x - last[0], z - last[1]) > rules.reroute) {
      last = [x, z];
      let best = Infinity;
      /** @type {string[]} */
      let starts = [];
      for (const id of graph.edgeIds) {
        const edge = graph.edgeById(id);
        if (!edge || id.endsWith('r')) continue;
        const [a, b] = points[edge.from], [c, d] = points[edge.to], dx = c - a, dz = d - b;
        const f = clamp(((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz), 0, 1);
        const px = a + f * dx, pz = b + f * dz;
        const distance = Math.hypot(px - x, pz - z, 2 * (height(px, pz, [dx, 0, dz]) - y));
        if (distance < best) { best = distance; starts = [edge.from, edge.to]; }
      }
      const routes = starts.map(key => {
        const edges = key === goal ? [] : shortestNetworkLeg(graph, key, goal);
        if (!edges) return { cost: Infinity, path: [goal] };
        return { cost: dist(key) + edges.reduce((sum, e) => sum + e.span, 0), path: [key, ...edges.map(e => e.to)] };
      });
      path = routes.sort((a, b) => a.cost - b.cost)[0].path;
    }
    while (path.length > 1) {
      const [ux, uz] = points[path[0]], [vx, vz] = points[path[1]];
      const dx = vx - ux, dz = vz - uz, span = Math.hypot(dx, dz);
      const reached = dist(path[0]) <= rules.advance;
      // A rider cutting a corner can join the outgoing leg without crossing the node.
      const passed = span > 0 && ((x - ux) * dx + (z - uz) * dz) > rules.advance * span &&
        Math.abs((x - ux) * dz - (z - uz) * dx) < rules.advance * span;
      if (!reached && !passed) break;
      path.shift();
    }
    const [a, b] = points[path[0]], distance = dist(path[0]);
    const next = path.length > 1 ? points[path[1]] : null;
    const cue = upcomingTurn(points, path, [x, y, z], speed);
    const where = distance < rules.turnNow && next ? next : [a, b];
    return {
      line: [[x, y, z], ...path.map(mark)],
      distance,
      cue,
      turn: cue?.turn ?? 0,
      heading: Math.atan2(where[1] - z, where[0] - x),
      street: graph.roadNames[path[0]],
    };
  }
  return { update };
}

/**
 * Mid-edge targets can lie between intersections. Match the correct deck first.
 * @param {RoadGraph} graph
 * @param {readonly number[]} position
 * @param {HeightSampler} height
 * @returns {RoadSnap | undefined}
 */
function snapToEdge(graph, [x, y, z], height) {
  let best = Infinity, result;
  // A parallel but disconnected survey path may be closer than the curb.
  for (const id of graph.navigationEdgeIds ?? graph.edgeIds) {
    if (id.endsWith('r')) continue;
    const edge = graph.edgeById(id);
    if (!edge || !edge.span) continue;
    const steps = Math.ceil(edge.span / rules.turnNow);
    let a = along(edge.path, edge.start);
    for (let i = 1; i <= steps; i++) {
      const b = along(edge.path, edge.start + (edge.end - edge.start) * i / steps);
      const dx = b[0] - a[0], dz = b[2] - a[2], length = dx * dx + dz * dz;
      const t = length ? clamp(((x - a[0]) * dx + (z - a[2]) * dz) / length, 0, 1) : 0;
      const px = a[0] + t * dx, pz = a[2] + t * dz;
      const flat = (px - x) ** 2 + (pz - z) ** 2;
      if (flat < best) {
        const d = flat + 4 * (height(px, pz, [dx, 0, dz]) - y) ** 2;
        if (d < best) {
          best = d;
          result = { edge, at: edge.start + (edge.end - edge.start) * (i - 1 + t) / steps };
        }
      }
      a = b;
    }
  }
  return result;
}

/**
 * Connect two snapped mid-edge positions via the shortest network path across their endpoints.
 * @param {RoadGraph} graph @param {RoadSnap} start @param {RoadSnap} end @returns {RoadLeg[]}
 */
function connectSnappedLegs(graph, start, end) {
  if (start.edge.id === end.edge.id) return [{ edge: start.edge, start: start.at, end: end.at }];
  /** @type {RoadLeg[]} */
  let best = [];
  let cost = Infinity;
  for (const a of ['from', 'to']) for (const b of ['from', 'to']) {
    const from = a === 'from' ? start.edge.from : start.edge.to;
    const to = b === 'from' ? end.edge.from : end.edge.to;
    const first = a === 'from' ? start.edge.start : start.edge.end;
    const last = b === 'from' ? end.edge.start : end.edge.end;
    /** @type {RoadEdge[] | null} */
    const middle = from === to ? [] : shortestNetworkLeg(graph, from, to);
    if (!middle) continue;
    const distance = Math.abs(first - start.at) + middle.reduce((sum, e) => sum + e.span, 0) + Math.abs(last - end.at);
    if (distance >= cost) continue;
    cost = distance;
    best = [
      { edge: start.edge, start: start.at, end: first },
      ...middle.map(edge => ({ edge, start: edge.start, end: edge.end })),
      { edge: end.edge, start: last, end: end.at },
    ];
  }
  return best;
}

/**
 * Arbitrary-point road planner for courier orders and roadside venue navigation.
 * Tracks per-waypoint street names from `graph.roadNames` when available.
 * @param {RoadGraph | null} graph
 * @param {number[]} target
 * @param {HeightSampler} height
 */
export function createPointRoadPlanner(graph, target, height) {
  // Use the same road restrictions for snapping and for every intermediate leg.
  graph=graph?.navigationGraph??graph;
  const goal = graph && snapToEdge(graph, target, height);
  const roadNames = /** @type {Record<string, string> | undefined} */ (/** @type {any} */ (graph)?.roadNames);
  /** @type {number[] | undefined} */
  let last;
  /** @type {number[][]} */
  let route = [];
  /** @type {(string | undefined)[]} */
  let streets = [];
  /** @param {number[]} position @param {number} speed */
  function update(position, speed) {
    const [x, y, z] = position;
    const direct = Math.hypot(x - target[0], z - target[2]);
    const bearing = Math.atan2(target[2] - z, target[0] - x);
    if (!graph || !goal) return { distance: direct, heading: bearing, cue: null, line: null, street: undefined };
    if (!last || Math.hypot(x - last[0], z - last[2]) > rules.reroute) {
      last = [x, y, z];
      const start = snapToEdge(graph, position, height);
      const legs = start ? connectSnappedLegs(graph, start, goal) : [];
      route = [];
      streets = [];
      for (const leg of legs) {
        const legStreet = roadNames?.[leg.edge.from] || roadNames?.[leg.edge.to];
        const count = Math.ceil(Math.abs(leg.end - leg.start) / rules.turnNow);
        for (let i = 1; i <= count; i++) {
          const p = along(leg.edge.path, leg.start + (leg.end - leg.start) * i / count);
          const previous = route.at(-1) ?? position;
          if (Math.hypot(p[0] - previous[0], p[2] - previous[2]) > rules.advance) {
            route.push(p);
            streets.push(legStreet);
          }
        }
      }
      if (legs.length) {
        const tail = legs.at(-1);
        route.push(target);
        streets.push(tail ? (roadNames?.[tail.edge.to] || roadNames?.[tail.edge.from]) : undefined);
      }
    }
    if (!route.length) return { distance: direct, heading: bearing, cue: null, line: null, street: undefined };
    while (route.length > 1) {
      const [a, , b] = route[0], [c, , d] = route[1], dx = c - a, dz = d - b;
      const passed = (x - a) * dx + (z - b) * dz > 0 && Math.abs((x - a) * dz - (z - b) * dx) < rules.advance * Math.hypot(dx, dz);
      if (!passed && Math.hypot(x - a, z - b) > rules.advance) break;
      route.shift();
      streets.shift();
    }
    const line = [position, ...route];
    let distance = 0;
    /** @type {Record<string, number[]>} */
    const points = {};
    /** @type {string[]} */
    const path = [];
    for (let i = 1; i < line.length; i++) {
      const p = line[i], prev = line[i - 1];
      if (distance <= rules.turnMax) { points[i] = [p[0], p[2]]; path.push(String(i)); }
      distance += Math.hypot(p[0] - prev[0], p[2] - prev[2]);
    }
    const cue = direct > rules.nearTurn ? upcomingTurn(points, path, position, speed) : null;
    const next = cue?.now && route.length > 1 ? route[1] : route[0];
    return {
      line,
      distance,
      cue,
      heading: Math.atan2(next[2] - z, next[0] - x),
      street: streets[0],
    };
  }
  return { update };
}

/**
 * Arbitrate banner status, 3D beacon target, and minimap line across the 4 guidance sources
 * in canonical priority: school -> courier -> story -> venue.
 * @param {{
 *   school?: GuidanceInput | null,
 *   courier?: GuidanceInput | null,
 *   story?: GuidanceInput | null,
 *   venue?: GuidanceInput | null,
 * }} sources
 */
export function resolveGuidance({ school, courier, story, venue }) {
  /** @type {'school' | 'courier' | 'story' | 'venue' | null} */
  let source = null;
  /** @type {GuidanceStatus | undefined} */
  let status;
  if (school?.controls) {
    source = 'school';
    status = school.status;
  } else if (courier?.status) {
    source = 'courier';
    status = courier.status;
  } else if (story?.status) {
    source = 'story';
    status = story.status;
  } else if (venue?.status) {
    source = 'venue';
    status = venue.status;
  }
  const tone = status?.tone ?? (source === 'courier' || status?.id?.startsWith('courier:') ? 'courier' : 'default');
  const dismissible = status?.dismissible ?? (tone !== 'courier');
  const resolvedStatus = status ? { ...status, tone, dismissible } : undefined;
  return {
    source,
    status: resolvedStatus,
    controls: Boolean(school?.controls),
    line: school?.line ?? courier?.line ?? story?.line ?? venue?.line ?? null,
    target: school?.target ?? courier?.target ?? story?.target ?? venue?.target ?? null,
    tone,
    dismissible,
  };
}
