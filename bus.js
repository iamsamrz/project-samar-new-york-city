import * as THREE from 'three';
import { pathDistances } from './transit-path.js';
import { busRoutes, busesFrom, busStops, getBus } from './bus-network.js';

const stopEntries = Object.entries(busStops);

function makeCoach() {
  const group = new THREE.Group();
  const shell = new THREE.MeshStandardMaterial({ color: '#e9eee9', roughness: 0.59 });
  const blue = new THREE.MeshStandardMaterial({ color: '#175e89', roughness: 0.54 });
  const glass = new THREE.MeshStandardMaterial({ color: '#223a49', roughness: 0.29, metalness: 0.23 });
  const rubber = new THREE.MeshStandardMaterial({ color: '#22262a', roughness: 0.98 });
  const metal = new THREE.MeshStandardMaterial({ color: '#8a9192', metalness: 0.59, roughness: 0.38 });
  const green = new THREE.MeshStandardMaterial({ color: '#c2ee7b', roughness: 0.64 });
  const signal = new THREE.MeshBasicMaterial({ color: '#fff4b6' });

  function box(w, h, l, x, y, z, material, parent = group) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  box(2.48, 2.73, 11.75, 0, 1.93, 0, shell);
  box(2.56, .35, 11.8, 0, .68, 0, blue);
  box(2.24, .28, 6.4, 0, 3.42, -1.35, shell);
  box(2.22, 1.10, .06, 0, 2.19, 5.89, glass);
  box(2.26, .38, .07, 0, 2.99, 5.91, glass);
  box(2.58, .18, .20, 0, .52, 5.95, rubber);
  box(.038, 1.05, .07, 0, 2.16, 5.93, metal);
  for (const side of [-1, 1]) {
    box(.22, .15, .06, side * .90, .86, 5.92, signal);
    box(.045, .27, 11.68, side * 1.24, 1.37, 0, blue);
    for (let i = 0; i < 6; i++) box(.050, .91, 1.41, side * 1.24, 2.19, -4.69 + 1.84 * i, glass);
    box(.05, 1.77, 1.38, 1.247, 1.76, 4.65, glass);
    box(.07, 1.80, .041, 1.28, 1.75, 4.65, metal);
    box(.28, .40, .14, side * 1.36, 2.31, 5.67, rubber);
    for (const z of [-3.52, 3.58]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(.52, .52, .27, 20), rubber);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(side * 1.2, .53, z);
      group.add(wheel);
    }
  }

  const display = document.createElement('canvas');
  display.width = 256;
  display.height = 48;
  const ctx = display.getContext('2d');
  const texture = new THREE.CanvasTexture(display);
  texture.colorSpace = THREE.SRGBColorSpace;
  const headsign = new THREE.Mesh(new THREE.PlaneGeometry(2.14, .36), new THREE.MeshBasicMaterial({ map: texture }));
  headsign.position.set(0, 2.99, 5.96);
  group.add(headsign);

  // Platform, slots, support arm and the bicycle carried across the bus nose.
  box(2.14, .056, .74, 0, .68, 6.33, metal);
  for (const z of [6.14, 6.52]) box(1.95, .061, .052, 0, .73, z, rubber);
  box(.06, .45, .06, .58, .92, 6.53, metal);
  const bicycle = new THREE.Group();
  group.add(bicycle);
  const rear = new THREE.Vector3(-.63, .31, 0);
  const front = new THREE.Vector3(.47, .31, 0);
  const seat = new THREE.Vector3(-.39, .73, 0);
  const pedal = new THREE.Vector3(-.17, .33, 0);
  const fork = new THREE.Vector3(.32, .75, 0);
  for (const center of [rear, front]) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(.303, .019, 8, 32), rubber);
    wheel.position.copy(center);
    bicycle.add(wheel);
  }
  for (const [a, b] of [[rear, seat], [rear, pedal], [seat, pedal], [seat, fork], [pedal, fork], [fork, front]]) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(.017, .020, a.distanceTo(b), 8), green);
    bar.position.copy(a).lerp(b, .5);
    bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3().subVectors(b, a).normalize());
    bicycle.add(bar);
  }
  box(.18, .035, .1, -.39, .77, 0, rubber, bicycle);
  box(.035, .035, .44, .32, .86, 0, rubber, bicycle);

  return {
    group, bicycle,
    setRoute(name) {
      ctx.fillStyle = '#171c22';
      ctx.fillRect(0, 0, display.width, display.height);
      ctx.fillStyle = '#ffcb75';
      ctx.font = 'bold 32px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(name, 128, 27, 235);
      texture.needsUpdate = true;
    },
  };
}

export function makeBus(scene, camera, { board, leave }) {
  const card = document.getElementById('bus-card');
  const title = document.getElementById('bus-title');
  const status = document.getElementById('bus-status');
  const options = document.getElementById('bus-options');
  const lineSelect = document.getElementById('bus-line');
  const exitSelect = document.getElementById('bus-destination');
  const action = document.getElementById('bus-action');
  const bus = makeCoach();
  const smooth = new THREE.Vector3();
  let stop, lastStop, plannedId, trip;
  bus.group.visible = false;
  scene.add(bus.group);

  function text(node, value) {
    if (node.textContent !== value) node.textContent = value;
  }

  function exits(wanted) {
    const departures = busesFrom(stop).filter(option => option.line === lineSelect.value);
    exitSelect.replaceChildren(...departures.map(ride =>
      new Option(busStops[ride.to].name + ' · toward ' + ride.headsign, ride.id, false, wanted?.id === ride.id)));
    if (wanted) {
      if (![...exitSelect.options].some(option => option.value === wanted.id)) {
        exitSelect.add(new Option(busStops[wanted.to].name, wanted.id));
      }
      exitSelect.value = wanted.id;
    }
    action.disabled = !exitSelect.value;
  }

  lineSelect.addEventListener('change', () => exits());

  function nearby(x, z, riding, planned) {
    if (trip) return;
    let match;
    let gap = 25;
    if (riding) {
      for (const [id, { street: [sx, sz] }] of stopEntries) {
        const distance = Math.hypot(x - sx, z - sz);
        if (distance >= gap && !(planned?.from === id && distance < 32)) continue;
        if (match && match === planned?.from) continue;
        if (!busesFrom(id).length) continue;
        match = id;
        gap = distance;
      }
    }
    if (match !== lastStop) lastStop = undefined;
    const plannedHere = match && planned?.from === match ? planned.id : undefined;
    if (match === lastStop && !plannedHere) match = undefined;
    card.hidden = !match;
    if (!match) {
      stop = undefined;
      return;
    }
    const changed = stop !== match || plannedHere !== plannedId;
    stop = match;
    plannedId = plannedHere;
    if (changed) {
      const wanted = getBus(plannedHere);
      const lines = [...new Set(busesFrom(stop).map(ride => ride.line))].sort();
      lineSelect.replaceChildren(...lines.map(line => {
        const [label, description] = busRoutes[line];
        return new Option(label + ' · ' + description, line, false, wanted?.line === line);
      }));
      if (wanted) lineSelect.value = wanted.line;
      exits(wanted);
    }
    text(title, busStops[stop].name);
    text(status, 'Bike rack on the front of the bus.');
    text(action, 'Load bike and board');
    options.hidden = false;
    action.hidden = false;
  }

  action.addEventListener('click', async () => {
    if (!trip && stop) {
      const ride = getBus(exitSelect.value);
      if (!ride || ride.from !== stop || ride.points.length < 2) return;
      const lengths = pathDistances(ride.points);
      if (!lengths.at(-1)) return;
      const seconds = THREE.MathUtils.clamp(9 + ride.distance / 360, 12, 43);
      trip = { ride, lengths, seconds, elapsed: 0, arrived: false };
      bus.setRoute(busRoutes[ride.line][0]);
      bus.group.visible = true;
      options.hidden = true;
      action.hidden = true;
      board(ride);
      document.getElementById('scene').focus();
      return;
    }
    if (!trip?.arrived || action.disabled) return;
    action.disabled = true;
    const { ride } = trip;
    try {
      await leave(ride.to);
      lastStop = ride.to;
      trip = undefined;
      stop = undefined;
      card.hidden = true;
      bus.group.visible = false;
    } catch {
      action.disabled = false;
      text(status, 'The streets are still loading. Try again.');
    }
  });

  function update(dt) {
    if (!trip) return;
    const { ride, lengths, seconds } = trip;
    trip.elapsed = Math.min(trip.elapsed + dt, seconds + 4);
    const linear = THREE.MathUtils.clamp((trip.elapsed - 2) / seconds, 0, 1);
    const progress = linear * linear * (3 - 2 * linear);
    const along = progress * lengths.at(-1);
    let index = lengths.findIndex(pos => pos > along) - 1;
    if (index < 0) index = lengths.length - 2;
    const [ax, az] = ride.points[index];
    const [bx, bz] = ride.points[index + 1];
    const t = THREE.MathUtils.clamp((along - lengths[index]) / Math.max(.01, lengths[index + 1] - lengths[index]), 0, 1);
    const x = ax + (bx - ax) * t;
    const z = az + (bz - az) * t;

    // Look a few meters ahead so changes in curve shape do not snap the chase camera.
    const lookIndex = lengths.findIndex(pos => pos > along + 12);
    const sample = ride.points[lookIndex < 0 ? ride.points.length - 1 : lookIndex];
    smooth.set(sample[0] - x, 0, sample[1] - z);
    if (smooth.lengthSq() < 1) smooth.set(bx - ax, 0, bz - az);
    smooth.normalize();
    const yaw = Math.atan2(smooth.x, smooth.z);
    const difference = Math.atan2(Math.sin(yaw - bus.group.rotation.y), Math.cos(yaw - bus.group.rotation.y));
    bus.group.rotation.y += difference * (trip.elapsed <= dt ? 1 : Math.min(1, dt * 6));
    bus.group.position.set(x, 0.19, z);
    const loading = THREE.MathUtils.clamp(trip.elapsed / 1.8, 0, 1);
    bus.bicycle.position.set((1 - loading) * 1.65, .73 + Math.sin(loading * Math.PI) * .49, 6.55 + (1 - loading) * .48);
    const rotation = bus.group.rotation.y;
    const hx = Math.sin(rotation), hz = Math.cos(rotation);
    camera.position.set(x + hx * 13 + hz * 7, 5.0, z + hz * 13 - hx * 7);
    camera.lookAt(x + hx * 2, 1.65, z + hz * 2);

    trip.arrived = trip.elapsed >= seconds + 3;
    if (trip.elapsed < 2) {
      text(title, ride.name);
      text(status, 'Securing your bike on the front rack…');
    } else if (!trip.arrived) {
      const index = ride.marks.findIndex(mark => mark > progress * ride.distance);
      const next = busStops[index > 0 ? ride.stops[index] : ride.to].name;
      text(title, ride.name + ' toward ' + busStops[ride.to].name);
      text(status, linear < 1 ? `Next stop · ${next} · ${Math.ceil((1 - linear) * seconds)} s to exit` : 'Pulling into the stop…');
    } else {
      text(title, 'Arrived at ' + busStops[ride.to].name);
      if (!action.disabled) text(status, 'Retrieve your bike from the rack to continue.');
      text(action, 'Unload bike and continue');
      action.hidden = false;
    }
    return { x, z, yaw: Math.atan2(smooth.x, -smooth.z), points: ride.points, distance: ride.distance, color: ride.color, bus: true };
  }

  return { nearby, update, get active() { return Boolean(trip); }, get ready() { return !card.hidden; } };
}
