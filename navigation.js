import * as THREE from 'three';
import { getTransit, transitStops } from './transit-network.js';
import { pavementLayer } from './pavement-reflection.js';
import { streetPaintHeight } from './road-surface.js';

const laneColor = new THREE.Color('#b8f977');
const streetColor = new THREE.Color('#6de4fd');

function roadName(name) {
  if (!name || name.toUpperCase() === 'BIKE PATH CONNECTION') return 'the bike path';
  return name.replace(/\s+/g, ' ').trim().replace(/\b[A-Z]{2,}\b/g, word => word[0] + word.slice(1).toLowerCase());
}

export function buildDirections({ points, parts }) {
  const offsets = [0];
  const steps = [];
  for (const part of parts) offsets.push(offsets.at(-1) + part.distance);
  for (let i = 1; i < parts.length; i++) {
    const at = offsets[i];
    if (at < (steps.at(-1)?.at ?? -25) + 25 || offsets.at(-1) - at < 10) continue;
    let before = i - 1;
    let after = i + 1;
    while (before > 0 && at - offsets[before] < 10) before--;
    while (after < parts.length && offsets[after] - at < 10) after++;
    const [x, z] = points[i];
    const ax = x - points[before][0];
    const az = z - points[before][1];
    const bx = points[after][0] - x;
    const bz = points[after][1] - z;
    const angle = Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
    const from = parts[i - 1].name;
    const to = parts[i].name;
    if (Math.abs(angle) >= 0.68) {
      const right = angle > 0;
      steps.push({ at, text: `Turn ${right ? 'right' : 'left'} onto ${roadName(to)}`, icon: right ? '↱' : '↰' });
    } else if (from !== to && parts[i].distance > 8 && to?.toUpperCase() !== 'BIKE PATH CONNECTION') {
      steps.push({ at, text: `Continue onto ${roadName(to)}`, icon: '↑' });
    }
  }
  return { offsets, steps };
}

function makeRibbon({ points, parts }) {
  const positions = [];
  const colors = [];
  const height = streetPaintHeight + .002;
  for (let i = 0; i < parts.length; i++) {
    const [x, z] = points[i];
    const [xx, zz] = points[i + 1];
    const { distance, kind } = parts[i];
    const dx = (zz - z) * 0.64 / distance;
    const dz = (x - xx) * 0.64 / distance;
    positions.push(x + dx, height, z + dz, x - dx, height, z - dz, xx + dx, height, zz + dz,
      xx + dx, height, zz + dz, x - dx, height, z - dz, xx - dx, height, zz - dz);
    const color = kind === 1 || kind === 2 ? laneColor : streetColor;
    for (let vertex = 0; vertex < 6; vertex++) colors.push(color.r, color.g, color.b);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.layers.set(pavementLayer);
  return mesh;
}

function formatDistance(meters) {
  return meters < 1000 ? `${Math.round(meters / 5) * 5} m` : `${(meters / 1000).toFixed(1)} km`;
}

export function routeLegs(route, remaining = route.distance) {
  const legs = [];
  for (let leg = route; leg; leg = leg.transit?.onward) {
    const distance = leg === route ? remaining : leg.distance;
    if (distance > 10) legs.push(`Bike ${formatDistance(distance)}`);
    if (!leg.transit) continue;
    const { id, from, to } = leg.transit;
    const service = getTransit(id);
    if (service && transitStops[from] && transitStops[to]) {
      legs.push(`${service.name} from ${transitStops[from].name} to ${transitStops[to].name}`);
    }
  }
  return legs;
}

export function makeNavigation(scene, onDismiss) {
  const card = document.getElementById('route-guidance');
  const name = document.getElementById('route-destination');
  const icon = document.getElementById('route-icon');
  const instruction = document.getElementById('route-instruction');
  const distance = document.getElementById('route-next-distance');
  const summary = document.getElementById('route-summary');
  const overview = document.getElementById('route-overview');
  const itinerary = document.getElementById('route-itinerary');
  let worker, destination, route, ribbon, directions, transitLeg;
  const dismiss = document.getElementById('route-dismiss');
  let requestId = 0;
  let routeMode = 'auto';
  let index = 0;
  let stepIndex = 0;
  let awaySince;
  let retryAfter = 0;
  let nextUpdate = 0;
  let routeRemaining = 0;
  let routePosition = 0;
  let itineraryStamp;

  function updateOverview() {
    const planned = route ?? transitLeg?.onward;
    overview.hidden = !planned;
    if (!planned || !overview.open) return;
    const stamp = `${stepIndex}:${Math.round(routePosition / 10)}:${Math.round(routeRemaining / 10)}`;
    if (stamp === itineraryStamp) return;
    itineraryStamp = stamp;
    const rows = route ? directions?.steps.slice(stepIndex, stepIndex + 4).map(step =>
      `${step.text} · ${formatDistance(Math.max(0, step.at - routePosition))}`) ?? [] : [];
    const entries = [...rows, ...routeLegs(planned, route ? routeRemaining : planned.distance)];
    itinerary.replaceChildren(...entries.map(entry => {
      const row = document.createElement('li');
      row.textContent = entry;
      return row;
    }));
  }
  overview.addEventListener('toggle', updateOverview);

  function say(text, arrow = '', meters = '') {
    if (icon.textContent !== arrow) icon.textContent = arrow;
    if (instruction.textContent !== text) instruction.textContent = text;
    if (distance.textContent !== meters) distance.textContent = meters;
  }

  function removeRoute() {
    route = undefined;
    itineraryStamp = undefined;
    updateOverview();
    if (!ribbon) return;
    scene.remove(ribbon);
    ribbon.geometry.dispose();
    ribbon.material.dispose();
    ribbon = undefined;
  }

  function clear() {
    requestId++;
    destination = undefined;
    transitLeg = undefined;
    removeRoute();
    card.hidden = true;
  }

  function arrive() {
    removeRoute();
    summary.textContent = '';
    say('You’ve arrived', '✓');
  }

  function transitIcon(mode) {
    return mode ? '▣' : '⚓';
  }

  function showBoarding(transit) {
    const voyage = getTransit(transit.id);
    const action = voyage.mode === 'bus' ? 'Load your bike at' : 'Walk your bike aboard at';
    say(`${action} ${transitStops[transit.from].name}`, transitIcon(voyage.mode));
    summary.textContent = `${voyage.name} to ${transitStops[transit.to].name}`;
  }

  function follow(result) {
    awaySince = undefined;
    summary.textContent = '';
    routeRemaining = result.distance;
    routePosition = stepIndex = 0;
    directions = undefined;
    itineraryStamp = undefined;
    if (!result.parts.length) {
      if (result.transit) {
        route = result;
        showBoarding(result.transit);
        updateOverview();
      } else arrive();
      return;
    }
    route = result;
    directions = buildDirections(route);
    index = 0;
    stepIndex = 0;
    ribbon = makeRibbon(route);
    scene.add(ribbon);
    say(`Follow ${roadName(route.parts[0].name)}`, '↑');
    updateOverview();
  }

  function board(voyage) {
    transitLeg = route?.transit?.id === voyage.id ? route.transit : undefined;
    if (routeMode === (voyage.mode ?? 'ferry')) routeMode = 'auto';
    requestId++;
    removeRoute();
    if (!destination) return;
    dismiss.disabled = true;
    summary.textContent = '';
    say(`Take ${voyage.name} to ${transitStops[voyage.to].name}`, transitIcon(voyage.mode));
  }

  function leave(x, z) {
    dismiss.disabled = false;
    if (transitLeg) {
      const onward = transitLeg.onward;
      transitLeg = undefined;
      follow(onward);
    } else if (destination) plan(x, z);
  }

  function getWorker() {
    if (worker) return worker;
    worker = new Worker(new URL('./bike-routing-worker.js', import.meta.url), { type: 'module' });
    worker.addEventListener('error', () => {
      worker?.terminate();
      worker = undefined;
      if (destination) say('Could not load directions. Choose a landmark to try again.');
    });
    worker.addEventListener('message', ({ data }) => {
      if (data.id !== requestId || !destination) return;
      const result = data.route;
      if (result.error) {
        say(result.error);
        return;
      }
      follow(result);
    });
    return worker;
  }

  function plan(x, z, rerouting = false) {
    removeRoute();
    awaySince = undefined;
    summary.textContent = '';
    say(rerouting ? 'Finding a new route…' : 'Finding a bike route…');
    getWorker().postMessage({ id: ++requestId, origin: [x, z], goal: destination.position, mode: routeMode });
  }

  function start(landmark, position, mode = 'auto') {
    routeMode = mode;
    destination = landmark;
    name.textContent = landmark.name;
    card.hidden = false;
    retryAfter = 0;
    if (position) plan(...position);
    else {
      removeRoute();
      requestId++;
      summary.textContent = '';
      say('Choose a mapped starting point to get directions.');
    }
  }

  function update(x, z, heading) {
    const now = performance.now();
    if (!route?.parts.length || now < nextUpdate) return;
    nextUpdate = now + 100;
    const { points, parts } = route;
    let best;
    for (let i = Math.max(0, index - 5); i < Math.min(parts.length, index + 32); i++) {
      const [ax, az] = points[i];
      const dx = points[i + 1][0] - ax;
      const dz = points[i + 1][1] - az;
      const { distance: length } = parts[i];
      const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (length * length), 0, 1);
      const gap = Math.hypot(x - ax - dx * t, z - az - dz * t);
      const score = gap + Math.abs(i - index) * 0.23;
      if (!best || score < best.score) best = { i, dx, dz, gap, score, at: directions.offsets[i] + length * t };
    }

    if (best.gap > 25) {
      awaySince ??= now;
      if (now > retryAfter && now - awaySince > 2000) {
        retryAfter = now + 5500;
        plan(x, z, true);
      }
      return;
    }
    awaySince = undefined;
    index = best.i;
    const remaining = route.distance - best.at;
    routeRemaining = remaining;
    routePosition = best.at;
    const [endX, endZ] = points.at(-1);
    if (remaining < 14 && Math.hypot(x - endX, z - endZ) < 16) {
      if (route.transit) {
        showBoarding(route.transit);
        updateOverview();
      } else arrive();
      return;
    }

    const { steps } = directions;
    while (steps[stepIndex] && best.at > steps[stepIndex].at + 8) stepIndex++;
    while (stepIndex > 0 && best.at + 13 < steps[stepIndex - 1].at) stepIndex--;
    const step = steps[stepIndex];
    const goingBackward = (Math.sin(heading) * best.dx - Math.cos(heading) * best.dz) / parts[index].distance < -0.65;
    if (goingBackward && (!step || Math.abs(step.at - best.at) > 18)) {
      say('Turn around to follow the route', '↶');
    } else if (step) {
      const until = Math.max(0, step.at - best.at);
      say(step.text, step.icon, until < 12 ? 'Now' : formatDistance(until));
    } else {
      const nextStop = route.transit ? transitStops[route.transit.from].name : 'the destination';
      say(`Follow ${roadName(parts[index].name)} to ${nextStop}`, '↑', formatDistance(remaining));
    }
    const lanePercent = Math.round(100 * route.bikeDistance / route.distance);
    const line = route.transit
      ? `${formatDistance(remaining)} to ${transitStops[route.transit.from].name} · ${getTransit(route.transit.id).name}`
      : `${formatDistance(remaining)} left · ${lanePercent}% mapped bike lanes or paths`;
    if (summary.textContent !== line) summary.textContent = line;
    updateOverview();
  }

  dismiss.addEventListener('click', () => {
    clear();
    onDismiss();
  });
  return { start, clear, update, board, leave, get exit() { return transitLeg?.onward; }, get boarding() { return route?.transit; }, warm: () => getWorker().postMessage({}), get route() { return route; } };
}
