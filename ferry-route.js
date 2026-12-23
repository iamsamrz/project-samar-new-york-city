import nyc from './nyc-ferries.json' with { type: 'json' };

// Boarding approaches are mapped street points near the lower-level bike entrances.
// Harbor centerline is simplified from NYC Street Centerline's Staten Island Ferry Route.
const project = ([lon, lat]) => [
  (lon + 73.975) * 111320 * Math.cos(40.78 * Math.PI / 180),
  (40.78 - lat) * 111044,
];
const harbor = [
  [-74.012707, 40.699447], [-74.012601, 40.699061], [-74.012836, 40.698483],
  [-74.014483, 40.697809], [-74.019004, 40.697123], [-74.021886, 40.6965],
  [-74.025569, 40.694748], [-74.028574, 40.691771], [-74.033597, 40.682736],
  [-74.039754, 40.672644], [-74.046416, 40.661719], [-74.051263, 40.654498],
  [-74.055816, 40.649717], [-74.061439, 40.649147], [-74.064782, 40.648594],
  [-74.067001, 40.647603], [-74.072186, 40.644119],
].map(project);


export const terminals = {
  whitehall: { name: 'Whitehall Terminal', borough: 'Manhattan', street: [-3148.4, 8749.1], dock: harbor[0] },
  stgeorgeferry: { name: 'St. George Terminal', borough: 'Staten Island', street: [-8507.1, 15178.5], dock: harbor.at(-1) },
  ...nyc.stops,
};
const serviceNames = { ...nyc.routes, SIF: 'Staten Island Ferry' };
const services = new Map();
export const voyagesFrom = new Map();
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function addVoyage(line, from, to, points, stops = []) {
  points = points.filter((p, i) => i === 0 || gap(p, points[i - 1]) > 2);
  if (points.length < 2) return;
  const distance = points.slice(1).reduce((sum, point, i) => sum + gap(points[i], point), 0);
  const id = `${line}:${from}:${to}`;
  if (services.has(id) && services.get(id).distance <= distance) return;
  services.set(id, { id, line, name: serviceNames[line], from, to, points, stops, distance });
}

function projectToShape(shape, dock, start) {
  let closest = { index: start, t: 0, point: shape[start], distance: Infinity };
  for (let i = start; i < shape.length - 1; i++) {
    const a = shape[i];
    const b = shape[i + 1];
    const vx = b[0] - a[0];
    const vz = b[1] - a[1];
    const lengthSquared = vx * vx + vz * vz;
    if (!lengthSquared) continue;
    const t = Math.max(0, Math.min(1, ((dock[0] - a[0]) * vx + (dock[1] - a[1]) * vz) / lengthSquared));
    const point = [a[0] + vx * t, a[1] + vz * t];
    const distance = gap(point, dock);
    if (distance < closest.distance) closest = { index: i, t, point, distance };
  }
  return closest;
}

function buildVoyages([line, order, shape]) {
  const ids = order.map(String);
  const positions = [];
  for (const id of ids) {
    positions.push(projectToShape(shape, terminals[id].dock, positions.at(-1)?.index ?? 0));
  }
  for (let a = 0; a < ids.length - 1; a++) {
    for (let b = a + 1; b < ids.length; b++) {
      const from = positions[a];
      const to = positions[b];
      if (from.index === to.index && from.t > to.t) continue;
      const path = [terminals[ids[a]].dock, from.point, ...shape.slice(from.index + 1, to.index + 1),
        to.point, terminals[ids[b]].dock];
      addVoyage(line, ids[a], ids[b], path, ids.slice(a + 1, b));
    }
  }
}

nyc.patterns.forEach(buildVoyages);
addVoyage('SIF', 'whitehall', 'stgeorgeferry', harbor);
addVoyage('SIF', 'stgeorgeferry', 'whitehall', harbor.slice().reverse());
for (const voyage of services.values()) {
  if (!voyagesFrom.has(voyage.from)) voyagesFrom.set(voyage.from, []);
  voyagesFrom.get(voyage.from).push(voyage);
}
export const getVoyage = id => services.get(id);

export function nearTerminal(x, z, radius = 30) {
  let closest;
  for (const [id, { street }] of Object.entries(terminals)) {
    const distance = Math.hypot(x - street[0], z - street[1]);
    if (distance >= radius) continue;
    closest = id;
    radius = distance;
  }
  return closest;
}
