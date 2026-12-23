import { commuterDepartures } from './commuter-network.js';
import { busesFrom } from './bus-network.js';
import { voyagesFrom } from './ferry-route.js';
import { trainsFrom } from './subway-network.js';
import { transitStops } from './transit-network.js';

const costs = [1, 0.57, 0.71, 0.88, 0.91];
const leastCost = costs[1];
const cellWidth = 40;

class Queue {
  items = [];

  push(node, priority) {
    const items = this.items;
    let index = items.length;
    const entry = { node, priority };
    items.push(entry);
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (items[parent].priority <= priority) break;
      items[index] = items[parent];
      index = parent;
    }
    items[index] = entry;
  }

  pop() {
    const items = this.items;
    const first = items[0];
    const tail = items.pop();
    if (!items.length) return first;

    let index = 0;
    while (index * 2 + 1 < items.length) {
      const left = index * 2 + 1;
      const child = left + 1 < items.length && items[left + 1].priority < items[left].priority ? left + 1 : left;
      if (items[child].priority >= tail.priority) break;
      items[index] = items[child];
      index = child;
    }
    items[index] = tail;
    return first;
  }
}

export function openBikeMap(buffer) {
  const header = new DataView(buffer);
  if (header.getUint32(0, false) !== 0x4e594231) throw new Error('Invalid cycling map format.');
  const nodes = header.getUint32(4, true);
  const links = header.getUint32(8, true);
  const labelBytes = header.getUint32(12, true);
  let offset = 16;
  function view(format, count) {
    const data = new format(buffer, offset, count);
    offset += data.byteLength;
    return data;
  }
  const xs = view(Float32Array, nodes);
  const zs = view(Float32Array, nodes);
  const first = view(Uint32Array, nodes + 1);
  const head = view(Uint32Array, links);
  const roadName = view(Uint32Array, links);
  const length = view(Float32Array, links);
  const kind = view(Uint8Array, links);
  const incoming = view(Uint8Array, nodes);
  const names = JSON.parse(new TextDecoder().decode(view(Uint8Array, labelBytes)));
  return makeBikeRouter({ xs, zs, first, head, roadName, length, kind, incoming, names });
}

function makeBikeRouter({ xs, zs, first, head, roadName, length, kind, incoming, names }) {
  const buckets = new Map();
  const point = node => [xs[node], zs[node]];
  function cell(x, z) {
    return Math.floor(x / cellWidth) * 20000 + Math.floor(z / cellWidth);
  }
  for (let node = 0; node < xs.length; node++) {
    if (!incoming[node] && first[node] === first[node + 1]) continue;
    const key = cell(xs[node], zs[node]);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(node);
  }

  function candidates([x, z], start, limit, spread = 17) {
    const hits = [];
    for (let u = Math.floor((x - limit) / cellWidth); u <= Math.floor((x + limit) / cellWidth); u++) {
      for (let v = Math.floor((z - limit) / cellWidth); v <= Math.floor((z + limit) / cellWidth); v++) {
        for (const node of buckets.get(u * 20000 + v) ?? []) {
          if (start ? first[node] === first[node + 1] : !incoming[node]) continue;
          const distance = Math.hypot(xs[node] - x, zs[node] - z);
          if (distance <= limit) hits.push({ node, distance });
        }
      }
    }
    hits.sort((a, b) => a.distance - b.distance);
    return hits.filter(hit => hit.distance <= hits[0].distance + spread).slice(0, 18);
  }

  const terminalNodes = new Map();
  for (const [id, terminal] of Object.entries(transitStops)) {
    const nearby = candidates(terminal.street, true, 14);
    const match = nearby.find(hit => incoming[hit.node]);
    if (match) terminalNodes.set(id, match.node);
  }
  const ferryLinks = new Map();
  for (const [from, voyages] of voyagesFrom) {
    const start = terminalNodes.get(from);
    if (start === undefined) continue;
    for (const voyage of voyages) {
      const to = terminalNodes.get(voyage.to);
      if (to === undefined) continue;
      const price = 440 + voyage.distance * 0.38;
      if (!ferryLinks.has(start)) ferryLinks.set(start, []);
      ferryLinks.get(start).push({ to, transit: voyage, price });
    }
  }

  function makeLandConnections(prefix, departures, transferCost, timeCost) {
    const rideStops = new Map();
    for (const [id, node] of terminalNodes) {
      if (!id.startsWith(prefix)) continue;
      if (!rideStops.has(node)) rideStops.set(node, []);
      rideStops.get(node).push(id);
    }
    const cached = new Map();
    return street => {
      if (!rideStops.has(street)) return [];
      if (!cached.has(street)) {
        const links = [];
        const x = xs[street], z = zs[street];
        for (const id of rideStops.get(street)) {
          for (const trip of departures(id)) {
            const to = terminalNodes.get(trip.to);
            if (to === undefined || to === street) continue;
            const tx = xs[to], tz = zs[to];
            const price = transferCost + Math.max(timeCost * trip.duration, 0.30 * Math.hypot(x - tx, z - tz));
            links.push({ to, transit: trip, price });
          }
        }
        cached.set(street, links);
      }
      return cached.get(street);
    };
  }

  const trainLinks = makeLandConnections('rail-', trainsFrom, 720, 1.65);
  const busLinks = makeLandConnections('bus-', busesFrom, 475, 1.52);
  const lirrLinks = makeLandConnections('lirr-', commuterDepartures, 890, 1.48);
  const mnrLinks = makeLandConnections('mnr-', commuterDepartures, 890, 1.48);
  const transitLinks = [
    ['ferry', street => ferryLinks.get(street) ?? []],
    ['subway', trainLinks],
    ['bus', busLinks],
    ['lirr', lirrLinks],
    ['mnr', mnrLinks],
  ];
  const modeNames = { lirr: 'LIRR', mnr: 'Metro-North' };

  function search(origin, goal, mode, widen) {
    const starts = candidates(origin, true, 55, widen ? 28 : 12);
    const ends = candidates(goal, false, 145, widen ? 42 : 20);
    if (!starts.length) return { error: 'Start from a mapped street to get directions.' };
    if (!ends.length) return { error: 'There’s no mapped bike connection near this landmark.' };
    const targets = new Map(ends.map(hit => [hit.node, hit.distance * 1.65]));
    const allowTransit = mode !== 'bike';
    const requireTransit = transitLinks.some(([kind]) => kind === mode);
    const count = xs.length;
    const size = requireTransit ? count * 2 : count;
    const distances = new Float64Array(size).fill(Infinity);
    const previous = new Int32Array(size).fill(-1);
    const traveled = new Int32Array(size);
    const onTransit = new Map();
    const closed = new Uint8Array(size);
    const queue = new Queue();
    const heuristic = node => {
      const street = node % count;
      const x = xs[street], z = zs[street];
      return (allowTransit ? 0.30 : leastCost) * Math.hypot(x - goal[0], z - goal[1]);
    };
    for (const hit of starts) {
      const cost = hit.distance * 1.65;
      distances[hit.node] = cost;
      queue.push(hit.node, cost + heuristic(hit.node));
    }

    function relax(state, nextState, edge, price) {
      if (closed[nextState]) return;
      const cost = distances[state] + price;
      if (cost >= distances[nextState]) return;
      distances[nextState] = cost;
      previous[nextState] = state;
      if (typeof edge === 'number') {
        traveled[nextState] = edge;
        onTransit.delete(nextState);
      } else {
        onTransit.set(nextState, edge.transit);
      }
      queue.push(nextState, cost + heuristic(nextState));
    }

    let best = Infinity;
    let winner = -1;
    while (queue.items.length) {
      const { node, priority } = queue.pop();
      if (priority >= best) break;
      if (closed[node]) continue;
      closed[node] = 1;
      const street = node % count;
      const offset = node - street;
      if ((!requireTransit || offset) && targets.has(street)) {
        const cost = distances[node] + targets.get(street);
        if (cost < best) {
          best = cost;
          winner = node;
        }
      }

      for (let index = first[street]; index < first[street + 1]; index++) {
        relax(node, head[index] + offset, index, length[index] * costs[kind[index]]);
      }
      if (allowTransit) {
        for (const [kind, departures] of transitLinks) {
          const nextOffset = kind === mode ? count : offset;
          for (const edge of departures(street)) relax(node, edge.to + nextOffset, edge, edge.price);
        }
      }
    }

    if (winner < 0) return {
      error: requireTransit ? `No connected ${modeNames[mode] ?? mode} itinerary reaches this landmark.` : 'No continuous bike route connects this start to the landmark.',
    };

    function makeLeg(path, parts) {
      const distance = parts.reduce((sum, part) => sum + part.distance, 0);
      const bikeDistance = parts.reduce((sum, part) => sum + (part.kind === 1 || part.kind === 2 ? part.distance : 0), 0);
      return { points: path.reverse(), parts: parts.reverse(), distance, bikeDistance };
    }

    let path = [point(winner % count)];
    let parts = [];
    let onward;
    for (let node = winner; previous[node] >= 0; node = previous[node]) {
      const trip = onTransit.get(node);
      const start = point(previous[node] % count);
      if (trip) {
        const leg = makeLeg(path, parts);
        leg.transit = onward;
        onward = { id: trip.id, from: trip.from, to: trip.to, onward: leg };
        path = [start];
        parts = [];
      } else {
        const edge = traveled[node];
        if (length[edge] > 0.05) {
          const end = point(node % count);
          const distance = Math.hypot(end[0] - start[0], end[1] - start[1]);
          parts.push({ name: names[roadName[edge]], kind: kind[edge], distance });
          path.push(start);
        }
      }
    }
    const result = makeLeg(path, parts);
    result.transit = onward;
    return result;
  }

  return (origin, goal, mode = 'auto') => {
    const route = search(origin, goal, mode, false);
    return route.error?.startsWith('No ') ? search(origin, goal, mode, true) : route;
  };
}
