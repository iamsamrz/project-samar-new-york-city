import * as THREE from 'three';
import { getTrain, lines, stations, trainsFrom } from './subway-network.js';
import { commuterDepartures, commuterLine, commuterStations, getCommuterTrip } from './commuter-network.js';
import { pathDistances } from './transit-path.js';

function makeCar(commuter) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#121820');
  const camera = new THREE.PerspectiveCamera(60, 1, .04, 80);
  camera.position.set(.48, 1.62, 5.6);
  camera.lookAt(-.34, 1.54, -3.7);
  const floor = new THREE.MeshStandardMaterial({ color: '#626e6d', roughness: .96 });
  const wall = new THREE.MeshStandardMaterial({ color: '#d4d9d4', roughness: .72 });
  const trim = new THREE.MeshStandardMaterial({ color: '#8d9c9e', roughness: .41, metalness: .36 });
  const seat = new THREE.MeshStandardMaterial({ color: commuter ? '#274965' : '#397999', roughness: .61 });
  const windowFrame = new THREE.MeshStandardMaterial({ color: '#202b33', roughness: .72 });
  const light = new THREE.MeshBasicMaterial({ color: '#fff2d9' });
  const outside = new THREE.MeshStandardMaterial({ color: '#293135', roughness: 1 });
  const brick = new THREE.MeshStandardMaterial({ color: '#6c7775', roughness: .9 });
  const sign = new THREE.MeshBasicMaterial({ color: '#8edbf4' });
  function box(w, h, l, x, y, z, material, parent = scene) {
    const object = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), material);
    object.position.set(x, y, z);
    parent.add(object);
    return object;
  }
  box(3.12, .2, 20, 0, -.10, 0, floor);
  box(3.16, .15, 20, 0, 2.62, 0, wall);
  box(3.14, 2.65, .2, 0, 1.32, -9.8, wall);
  box(.78, 2.15, .045, 0, 1.08, -9.68, trim);
  box(.42, .60, .05, 0, 1.70, -9.65, windowFrame);
  box(.87, .16, .06, 0, 2.35, -9.65, sign);
  for (const side of [-1, 1]) {
    box(.16, .99, 20, side * 1.52, .49, 0, wall);
    box(.16, .60, 20, side * 1.52, 2.27, 0, wall);
    box(.11, .04, 18.5, side * 1.02, 2.52, 0, light);
    for (let z = -8.5; z < 9; z += 3.4) {
      box(.16, 1.02, .36, side * 1.52, 1.49, z, trim);
      box(.05, .045, 3.35, side * 1.43, 1.01, z + 1.66, windowFrame);
      box(.05, .045, 3.35, side * 1.43, 1.97, z + 1.66, windowFrame);
      if (!commuter) {
        box(.52, .11, 1.94, side * 1.22, .48, z + 1.15, seat);
        box(.11, .45, 1.94, side * 1.45, .71, z + 1.15, seat);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(.022, .022, 2.47, 10), trim);
        pole.position.set(side * .79, 1.25, z - .25);
        scene.add(pole);
      }
    }
    if (commuter) {
      box(.49, .045, 17, side * 1.24, 2.13, -.4, trim);
      for (let z = -8.4; z < 1; z += 1.31) {
        box(.94, .12, .53, side * 1.01, .50, z, seat);
        box(.94, .87, .16, side * 1.01, .95, z + .25, seat);
        box(.80, .16, .18, side * 1.01, 1.26, z + .25, trim);
        box(.055, .19, .51, side * .53, .64, z, trim);
      }
      if (side < 0) box(.035, .08, 2.0, side * 1.40, .83, 1.70, trim);
    }
  }
  const streaks = new THREE.Group();
  for (const side of [-1, 1]) {
    box(.2, 4, 62, side * 3.3, .5, 0, outside);
    for (let z = -27; z <= 28; z += 4) {
      box(.17, 3.5, .34, side * 3.12, .8, z, brick, streaks);
      box(.2, .08, 1.2, side * 3.04, 1.92, z, light, streaks);
    }
  }
  scene.add(streaks);
  const bikeMaterial = new THREE.MeshStandardMaterial({ color: '#b6df74', roughness: .65 });
  const rubber = new THREE.MeshStandardMaterial({ color: '#192024', roughness: .93 });
  const rear = new THREE.Vector3(-.63, .35, 2.2);
  const front = new THREE.Vector3(-.63, .35, 1.16);
  const seatTube = new THREE.Vector3(-.63, .78, 1.99);
  const crank = new THREE.Vector3(-.63, .36, 1.77);
  const head = new THREE.Vector3(-.63, .80, 1.35);
  for (const center of [rear, front]) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(.327, .018, 8, 36), rubber);
    wheel.rotation.y = Math.PI / 2;
    wheel.position.copy(center);
    scene.add(wheel);
  }
  for (const [a,b] of [[rear,seatTube], [rear,crank], [seatTube,crank], [seatTube,head], [crank,head], [head,front]]) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(.019,.021,a.distanceTo(b),8), bikeMaterial);
    bar.position.copy(a).lerp(b,.5);
    bar.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0), new THREE.Vector3().subVectors(b,a).normalize());
    scene.add(bar);
  }
  box(.12,.045,.19,-.63,.82,1.99,rubber);
  box(.40,.028,.028,-.62,.89,1.34,rubber);
  scene.add(new THREE.HemisphereLight('#fff5e1', '#7a929a', 2.1));
  const cabin = new THREE.DirectionalLight('#ffffff', 1.25);
  cabin.position.set(.3,3,2);
  scene.add(cabin);
  return {
    scene, camera,
    update(time, moving, color) {
      streaks.position.z = moving ? (time * 11) % 4 : 0;
      camera.position.y = 1.62 + (moving ? Math.sin(time * 9) * .012 : 0);
      sign.color.set(color);
    },
  };
}

export function makeSubway(actions) {
  return makeTrainService(actions, {
    prefix: 'subway', places: stations, departures: trainsFrom, journey: getTrain,
    lineLabel: line => lines[line].slice(0, 2).join(' · '),
    enter: 'Board subway', exit: 'Exit subway with bike',
  });
}

export function makeCommuterRail(actions) {
  return makeTrainService(actions, {
    prefix: 'commuter', places: commuterStations, departures: commuterDepartures, journey: getCommuterTrip,
    lineLabel: commuterLine, enter: 'Board train with bike', exit: 'Exit train with bike',
  });
}

function makeTrainService({ board, leave }, { prefix, places, departures, journey, lineLabel, enter, exit }) {
  const car = makeCar(prefix === 'commuter');
  const element = id => document.getElementById(prefix + '-' + id);
  const card = element('card');
  const title = element('title');
  const status = element('status');
  const form = element('options');
  const lineSelect = element('line');
  const stopSelect = element('destination');
  const action = element('action');
  const stationEntries = Object.entries(places);
  let station, lastStation, plannedId, trip;

  function text(node, value) {
    if (node.textContent !== value) node.textContent = value;
  }

  function options(chosen) {
    const trains = departures(station);
    const wanted = journey(chosen);
    const available = [...new Set(trains.map(t => t.line))];
    lineSelect.replaceChildren(...available.sort().map(line =>
      new Option(lineLabel(line), line, false, wanted?.line === line)));
    if (wanted) lineSelect.value = wanted.line;
    destinations(wanted);
  }

  function destinations(wanted) {
    const trains = departures(station).filter(train => train.line === lineSelect.value);
    const byName = (a,b) => places[a.to].name.localeCompare(places[b.to].name, undefined, {numeric:true});
    stopSelect.replaceChildren(...trains.sort(byName).map(train => {
      const stop = places[train.to];
      return new Option(stop.name + (stop.borough ? ' · ' + stop.borough : ''), train.id, false, wanted?.id === train.id);
    }));
    if (wanted) {
      if (![...stopSelect.options].some(option => option.value === wanted.id)) {
        const target = places[wanted.to];
        stopSelect.add(new Option(target.name, wanted.id));
      }
      stopSelect.value = wanted.id;
    }
    action.disabled = !stopSelect.value;
  }

  lineSelect.addEventListener('change', () => destinations());

  function nearby(x, z, riding, planned) {
    if (trip) return;
    let match;
    let gap = 28;
    if (riding) {
      for (const [id, { street: [sx,sz] }] of stationEntries) {
        const distance = Math.hypot(x - sx, z - sz);
        if (distance >= gap && !(planned?.from === id && distance < 32)) continue;
        if (match === planned?.from && match !== undefined) continue;
        if (!departures(id).length) continue;
        match = id;
        gap = distance;
      }
    }
    if (match !== lastStation) lastStation = undefined;
    const target = match && planned?.from === match ? planned.id : undefined;
    if (match === lastStation && !target) match = undefined;
    card.hidden = !match;
    if (!match) {
      station = undefined;
      return;
    }
    const changed = station !== match || plannedId !== target;
    station = match;
    if (changed) {
      plannedId = target;
      options(target);
    }
    text(title, places[station].name);
    text(status, 'Walk your bike through the station.');
    text(action, enter);
    form.hidden = false;
    action.hidden = false;
  }

  action.addEventListener('click', async () => {
    if (!trip && station) {
      const train = journey(stopSelect.value);
      if (!train || train.from !== station || train.points.length < 2) return;
      const steps = pathDistances(train.points);
      if (!steps.at(-1)) return;
      trip = { train, steps, seconds: THREE.MathUtils.clamp(9 + train.duration / 85, 12, 43), elapsed: 0, arrived: false };
      form.hidden = true;
      action.hidden = true;
      board(train);
      document.getElementById('scene').focus();
      return;
    }
    if (!trip?.arrived || action.disabled) return;
    action.disabled = true;
    const { train } = trip;
    try {
      await leave(train.to);
      lastStation = train.to;
      trip = undefined;
      station = undefined;
      card.hidden = true;
    } catch {
      action.disabled = false;
      text(status, 'The streets are still loading. Try again.');
    }
  });

  function update(dt) {
    if (!trip) return;
    const { train, steps, seconds } = trip;
    trip.elapsed = Math.min(trip.elapsed + dt, seconds + 3);
    const progress = THREE.MathUtils.clamp((trip.elapsed - 1.5) / seconds, 0, 1);
    const along = progress * steps.at(-1);
    let index = steps.findIndex(step => step > along) - 1;
    if (index < 0) index = steps.length - 2;
    const [ax, az] = train.points[index];
    const [bx, bz] = train.points[index + 1];
    const t = THREE.MathUtils.clamp((along - steps[index]) / Math.max(.1, steps[index + 1] - steps[index]), 0, 1);
    const moving = progress > 0 && progress < 1;
    trip.arrived = trip.elapsed >= seconds + 2;
    car.update(trip.elapsed, moving, train.color);
    if (trip.elapsed <= 1.5) {
      text(title, train.name);
      text(status, 'Walking your bike onto the train…');
    } else if (!trip.arrived) {
      text(title, `${train.name} to ${places[train.to].name}`);
      const marks = train.marks ?? steps;
      const upcoming = marks.findIndex(mark => mark > progress * marks.at(-1));
      const next = places[train.stops[upcoming] ?? train.to].name;
      text(status, progress < 1 ? `Next stop · ${next} · ${Math.ceil((1 - progress) * seconds)} s to exit` : 'Arriving…');
    } else {
      text(title, `Arrived at ${places[train.to].name}`);
      if (!action.disabled) text(status, 'Take your bike back to street level.');
      text(action, exit);
      action.hidden = false;
    }
    return {
      scene: car.scene, camera: car.camera, x: ax + (bx - ax) * t, z: az + (bz - az) * t,
      yaw: Math.atan2(bx - ax, az - bz), points: train.points, distance: steps.at(-1), color: train.color,
    };
  }
  return { nearby, update, camera: car.camera, get active() { return Boolean(trip); }, get ready() { return !card.hidden; } };
}
