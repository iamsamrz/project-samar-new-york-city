import { sidewalkWidth, streetLanes } from './street-lanes.js';

const snapDistance = 1.35;

export function streetGraph(segments) {
  const buckets = new Map();
  const roads = [];
  const seen = new Set();

  function nodeAt(x, z) {
    const col = Math.floor(x / snapDistance);
    const row = Math.floor(z / snapDistance);
    for (let a = col - 1; a <= col + 1; a++) {
      for (let b = row - 1; b <= row + 1; b++) {
        const existing = buckets.get(a + ':' + b)?.find(node => Math.hypot(x - node.x, z - node.z) <= snapDistance);
        if (existing) return existing;
      }
    }
    const node = { x, z, links: [], id: buckets.size + ':' + x + ':' + z };
    const key = col + ':' + row;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(node);
    return node;
  }

  for (const segment of segments) {
    if (segment.length < 1 || segment.width < 5.8 || ![1, 2, 3].includes(segment.kind)) continue;
    const a = nodeAt(segment.ax, segment.az);
    const b = nodeAt(segment.bx, segment.bz);
    if (a === b) continue;
    const id = [a.id, b.id].sort().join('/');
    if (seen.has(id)) continue;
    seen.add(id);
    const { name, width, kind, lanes = 0, bike, direction } = segment;
    const layout = segment.layout ?? streetLanes(width, lanes, bike, kind, direction);
    const road = { a, b, name, width, kind, layout, feature: segment.roadFeature };
    a.links.push(road);
    b.links.push(road);
    roads.push(road);
  }
  return roads;
}

export function motorLane(road, from) {
  return from === road.a ? road.layout.forward : road.layout.backward;
}

function motorLaneLimits(road, from) {
  const { left, right, divider } = road.layout;
  const track = motorLane(road, from);
  const forward = from === road.a;
  const roadLeft = forward ? left - track : track - right;
  const roadRight = forward ? right - track : track - left;
  if (divider == null) {
    const offsets = road.layout.tracks.map(value => forward ? value - track : track - value);
    const innerTrack = Math.max(-Infinity, ...offsets.filter(offset => offset < 0));
    return { laneBounds: [roadLeft, roadRight], travelLane: [Math.max(roadLeft, innerTrack / 2), roadRight] };
  }
  const center = forward ? divider - track : track - divider;
  return {
    laneBounds: [center, roadRight],
    travelLane: [center, roadRight],
    opposingLane: [roadLeft, center],
  };
}

const curbOffset = width => width / 2 + 1.15;

function segmentStep(road, from, walking, side) {
  const to = road.a === from ? road.b : road.a;
  const length = Math.hypot(to.x - from.x, to.z - from.z);
  const dx = (to.x - from.x) / length;
  const dz = (to.z - from.z) / length;
  const offset = walking ? curbOffset(road.width) * side : motorLane(road, from) * (from === road.a ? 1 : -1);
  const trim = Math.min(length * 0.27, walking ? 1.4 : 5.6);
  return {
    road, from, to, dx, dz,
    start: [from.x + dx * trim - dz * offset, from.z + dz * trim + dx * offset],
    end: [to.x - dx * trim - dz * offset, to.z - dz * trim + dx * offset],
  };
}

function addWalkingCorner(points, a, b) {
  const cross = a.dx * b.dz - a.dz * b.dx;
  if (Math.abs(cross) < 0.15) return;
  const x = b.start[0] - a.end[0];
  const z = b.start[1] - a.end[1];
  const distance = (x * b.dz - z * b.dx) / cross;
  if (distance < 0 || distance > 12) return;
  const mx = a.end[0] + a.dx * distance;
  const mz = a.end[1] + a.dz * distance;
  for (const t of [1 / 3, 2 / 3]) {
    const u = 1 - t;
    points.push([
      u * u * a.end[0] + 2 * u * t * mx + t * t * b.start[0],
      u * u * a.end[1] + 2 * u * t * mz + t * t * b.start[1],
    ]);
  }
}

function addMotorCorner(points, a, b) {
  const [x, z] = a.end;
  const [endX, endZ] = b.start;
  const reach = Math.hypot(endX - x, endZ - z) * .38;
  if (reach < .1) return;
  for (const t of [.2, .4, .6, .8]) {
    const u = 1 - t;
    const lead = 3 * u * u * t * reach;
    const follow = 3 * u * t * t * reach;
    const fraction = t * t * (3 - 2 * t);
    points.push([x + (endX - x) * fraction + a.dx * lead - b.dx * follow,
      z + (endZ - z) * fraction + a.dz * lead - b.dz * follow]);
  }
}

export function streetRoute(first, from, walking, side, random = Math.random) {
  if (!walking && motorLane(first, from) === null) return { sections: [], length: 0, turns: [] };
  const path = [];
  const turns = [];
  const laneLimits = new Map();
  const used = new Set();
  let step = segmentStep(first, from, walking, side);
  const limit = walking ? 16 : 34;
  for (let i = 0; i < limit; i++) {
    used.add(step.road);
    path.push(step.start, step.end);
    if (walking) laneLimits.set(path.length - 1, {
      sidewalk: true, sidewalkSide: side, sidewalkWidth: sidewalkWidth(step.road.width),
    });
    else laneLimits.set(path.length - 1, {
      ...motorLaneLimits(step.road, step.from), feature: step.road.feature,
    });
    if (i === limit - 1) break;
    const neighbors = [];
    for (const road of step.to.links) {
      if (used.has(road)) continue;
      if (walking && (road.kind !== 1 || road.name !== step.road.name)) continue;
      if (!walking && motorLane(road, step.to) === null) continue;
      const next = segmentStep(road, step.to, walking, side);
      const facing = step.dx * next.dx + step.dz * next.dz;
      if (facing < -0.28) continue;
      const weight = facing * 0.56 + (road.name === step.road.name ? 0.21 : 0) + random() * (walking ? 0.07 : 0.9);
      neighbors.push({ next, weight });
    }
    const best = neighbors.sort((a, b) => b.weight - a.weight)[0]?.next;
    if (!best) break;
    if (walking) addWalkingCorner(path, step, best);
    else {
      const start = path.length - 1;
      addMotorCorner(path, step, best);
      const cross = step.dx * best.dz - step.dz * best.dx;
      if (Math.abs(cross) > .43 && (best.road.name !== step.road.name || step.to.links.length > 2)) {
        turns.push({ start, end: path.length, side: Math.sign(cross) });
      }
    }
    step = best;
  }
  return measure(path, turns, laneLimits);
}

export function crossingRoute(record, side) {
  const [x, z, dx, dz, width, offset] = record;
  const centerX = x + dx * offset;
  const centerZ = z + dz * offset;
  const edge = curbOffset(width);
  const point = (lateral, longitudinal) => [
    centerX - dz * lateral + dx * longitudinal,
    centerZ + dx * lateral + dz * longitudinal,
  ];
  const route = measure([
    point(side * edge, 10), point(side * edge, 1), point(side * edge, 0),
    point(-side * edge, 0), point(-side * edge, 1), point(-side * edge, 13),
  ]);
  route.departureCurb = route.sections[2].start + 1.15;
  const approach = record[6];
  route.crossingStops = approach ? [{ distance: 9.9, approach }] : undefined;
  return route;
}

function measure(points, turns = [], laneLimits) {
  const sections = [];
  const distances = [0];
  let distance = 0;
  for (let i = 1; i < points.length; i++) {
    const [x, z] = points[i - 1];
    const dx = points[i][0] - x;
    const dz = points[i][1] - z;
    const length = Math.hypot(dx, dz);
    if (length >= .02) {
      sections.push({ x, z, dx: dx / length, dz: dz / length, length, start: distance, ...laneLimits?.get(i) });
      distance += length;
    }
    distances.push(distance);
  }
  return { sections, length: distance, turns: turns.map(({ start, end, side }) =>
    ({ start: distances[start], end: distances[end], side })) };
}

export function routeSectionAt(route, distance) {
  return route.sections.find(item => item.start + item.length >= distance) ?? route.sections.at(-1);
}

export function routePose(route, distance) {
  const d = Math.max(0, Math.min(route.length, distance));
  const section = routeSectionAt(route, d);
  return {
    x: section.x + (d - section.start) * section.dx,
    z: section.z + (d - section.start) * section.dz,
    dx: section.dx,
    dz: section.dz,
    yaw: Math.atan2(section.dx, section.dz),
  };
}
