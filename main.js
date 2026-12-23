import { makeCommuterRail, makeSubway } from './subway.js';
import { commuterDepartures, commuterLabels, commuterStations } from './commuter-network.js';
import { makeBus } from './bus.js';
import { busStops, busesFrom, busLabels } from './bus-network.js';
import { wireTransitPicker } from './transit-picker.js';
import { stations, trainLabels } from './subway-network.js';
import { transitStops } from './transit-network.js';
import { makeFerry } from './ferry.js';
import { terminals, voyagesFrom } from './ferry-route.js';
import * as THREE from 'three';
import { addWater, makeBase, makeLandmarkModels } from './city.js';
import { streamBuildings } from './building-tiles.js';
import { makeNavigation } from './navigation.js';
import { wireLandmarks } from './landmarks.js';
import { makeLandmarkVisit } from './landmark-visit.js';
import { addUnisphere } from './unisphere.js';
import { setDaylight } from './materials.js';
import { makeStreetscape } from './streetscape.js';
import { preloadVehicles } from './vehicles.js';
import { preloadHumanoids } from './humanoids.js';
import { photographedLandmark } from './facade-photos.js';
import { makeStreetLife } from './street-life.js';
import { makeRideAudio } from './ride-audio.js';
import { makeRideBike } from './ride-bike.js';
import { makeBikeHandling } from './bike-handling.js';
import { clearBikeTravel, makePedestrianBrake } from './pedestrian-braking.js';
import { clearTurningCarTravel, makeTurningCarBrake } from './car-braking.js';
import { clearDoorTravel, makeDoorBrake } from './door-braking.js';
import { makeSkidEffects } from './skid-effects.js';
import { makeRiderRecovery } from './rider-recovery.js';
import { makeRiderStart } from './rider-start.js';
import { approachingIntersection, lateralManeuver, makeTurnSignal } from './rider-gestures.js';
import { roadHeight } from './road-surface.js';
import { makeDayCycle } from './day-cycle.js';
import { weather, updateWeather } from './weather-state.js';
import { makeRain } from './precipitation.js';
import { makeTrafficSpray } from './traffic-spray.js';
import { makeRenderBudget } from './render-budget.js';
import { makePavementReflection, pavementLayer } from './pavement-reflection.js';
import { fetchMapData, streamDistricts } from './districts.js';

const $ = id => document.getElementById(id);
const rideAudio = makeRideAudio($('sound-view'));
const weatherControl = $('weather-view');
const automaticWeather = weatherControl.querySelector('option[value="auto"]');
const paceControl = $('ride-pace');
const suggestionControl = $('suggested-ride');
let suggestedDestination;
let currentWeather = weatherControl.value;
weatherControl.addEventListener('change', () => { currentWeather = weatherControl.value; });
const controls = new Set();
const hopPress = Symbol('hop press');
const hopRelease = Symbol('hop release');
const target = new THREE.Vector3();
const aerial = new THREE.Vector3();
const eye = new THREE.Vector3();
const look = new THREE.Vector3();
const startLocations = {
  flatiron: [-73.98945, 40.741735, 3.69],
  goelet: [-73.9896193, 40.7391221, 2.084],
  park: [-73.97547, 40.76539, 0.52],
  battery: [-74.01526, 40.70439, 0.75],
  washington: [-73.99628, 40.73154, 0.54],
  bleecker: [-74.0043022, 40.7334599, -.34],
  doyers: [-73.998062, 40.714407, .28],
  harlem: [-73.94709, 40.80854, 0.57],
  brooklyn: [-73.988, 40.6917, 1.2],
  bridge: [-73.99676, 40.70577, 2.0],
  greenpoint: [-73.9510481, 40.7242203, -.41],
  greenpointbank: [-73.9530303, 40.7277119, -.408],
  columbia: [-74.0016092, 40.687316, .35],
  dumbo: [-73.9896238, 40.7024271, .05],
  berry: [-73.9611307, 40.7166647, .683],
  queens: [-73.94451, 40.74773, 1.8],
  astoria: [-73.9226428, 40.7674797, 2.13],
  steinwaytheatre: [-73.9149102, 40.764003, .553],
  woodbine: [-73.9070984, 40.7022353, .660],
  bronx: [-73.92539, 40.82843, 0.33],
  belmont: [-73.8890272, 40.8538626, .59],
  arthurpastry: [-73.8885822, 40.8543781, .589],
  fordham: [-73.8965508, 40.8623827, 1.797],
  staten: [-74.07828, 40.64269, 0.9],
  baystreet: [-74.0757734, 40.6412982, 2.98],
  stgeorgetheatre: [-74.0774892, 40.6417756, 1.043],
  nelson: [-74.1481308, 40.5442871, 2.643],
};
const suggestedRides = [
  ['flatiron', 'LP-00266', 'Flatiron → Grand Central'],
  ['berry', 'LP-00147', 'Williamsburg → Brooklyn Borough Hall'],
  ['astoria', 'LP-01925', 'Astoria → Unisphere'],
  ['belmont', 'LP-00110', 'Arthur Avenue → Edgar Allan Poe Cottage'],
  ['stgeorgeferry', 'LP-00024', 'St. George Ferry → Snug Harbor'],
  ['whitehall', 'LP-01207', 'Whitehall → Staten Island Borough Hall by ferry', 'ferry'],
  ['rail-610', 'LP-01925', 'Grand Central → Unisphere by subway', 'subway'],
  ['lirr-237', 'long-beach', 'Penn Station → Long Beach Boardwalk by LIRR', 'lirr'],
  ['mnr-1', 'dia-beacon', 'Grand Central → Dia Beacon by Metro-North', 'mnr'],
];
let suggestedMode = 'bike';
function project(lon, lat) {
  return [(lon + 73.975) * 111320 * Math.cos(40.78 * Math.PI / 180), (40.78 - lat) * 111044];
}

const scene = new THREE.Scene();
const navigation = makeNavigation(scene, () => $(ride ? 'scene' : 'landmarks-open').focus());
scene.background = new THREE.Color('#a9c9e4');
scene.fog = new THREE.FogExp2('#adc7db', 0.000054);
const hemisphere = new THREE.HemisphereLight('#e9f2ff', '#9c8d77', 1.75);
scene.add(hemisphere);
const sun = new THREE.DirectionalLight('#fff0db', 2.30);
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -75;
sun.shadow.camera.right = 75;
sun.shadow.camera.top = 75;
sun.shadow.camera.bottom = -75;
sun.shadow.camera.near = 15;
sun.shadow.camera.far = 260;
sun.shadow.bias = -0.00018;
sun.shadow.normalBias = 0.23;
scene.add(sun, sun.target);

const dayCycle = makeDayCycle(scene, hemisphere, sun, $('time-view'));

const camera = new THREE.PerspectiveCamera(49, 1, 0.4, 26000);
camera.layers.enable(pavementLayer);
scene.add(camera);
let renderer;
let city;
let buildings;
let streetscape;
let streetLife;
let activeLandmark;
let setObservatoryInterior;
let minimap;
let angle = -0.74;
let pitch = 0.73;
let radius = 9100;
let minOrbitRadius = 250;
let ride = false;
let flight;
let heading = 0;
let x = 0;
let z = 0;
let selectedStart;
let locationRequest = 0;
let streetName = '';
let elapsed = 0;

const rideBike = makeRideBike((x, z) => city?.roadFeatureHeightAt(x, z) ?? 0);
const bike = rideBike.root;
const handling = makeBikeHandling(rideBike.wheelbase);
handling.setPace(paceControl.value);
const pedestrianBrake = makePedestrianBrake();
const turningCarBrake = makeTurningCarBrake();
const doorBrake = makeDoorBrake();
const skidEffects = makeSkidEffects(scene);
const skidNotice = $('skid-notice');
const recovery = makeRiderRecovery();
const riderStart = makeRiderStart();
const turnSignal = makeTurnSignal();
const recoveryCard = $('bike-recovery');
const recoveryStatus = $('bike-recovery-status');
const remountButton = $('remount-bike');
let fallSpeed = 0;
let fallDirection = 0;
let skidSound = 0;
let brakeHazard;
scene.add(bike);
const cameraView = $('bike-camera');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const landmarkVisit = makeLandmarkVisit(camera, reducedMotion);
let chase = false;
const ridingEyeHeight = roadHeight + 1.39;
const ridingEyeDrop = .22;

function toggleRideCamera() {
  if (!ride || transitActive() || recovery.phase !== 'riding') return;
  chase = !chase;
  cameraView.setAttribute('aria-pressed', String(chase));
  $('scene').focus();
}

function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  for (const rail of [subway, commuter]) {
    rail.camera.aspect = camera.aspect;
    rail.camera.updateProjectionMatrix();
  }
  renderer.setSize(innerWidth, innerHeight, false);
}

async function selectLocation(landmark) {
  const id = $('start').value;
  const request = ++locationRequest;
  const [lon, lat, desired] = startLocations[id] ?? startLocations.flatiron;
  const terminal = transitStops[id];
  const [worldX, worldZ] = landmark ? landmark.position : terminal?.street ?? project(lon, lat);
  selectedStart = undefined;
  $('go').disabled = true;
  $('ride-view').disabled = true;
  $('loading').textContent = 'Loading nearby streets…';
  $('loading').hidden = false;

  const originalView = id === 'flatiron' && !landmark;
  const photoView = photographedLandmark(landmark?.id);
  minOrbitRadius = photoView ? Math.min(42, photoView.radius * .8) : 250;
  target.set(originalView ? worldX * 0.39 + 570 : worldX, 0, originalView ? worldZ * 0.30 - 570 : worldZ);
  if (camera.aspect < 0.9 && !landmark) target.z -= 300;
  radius = landmark ? 290 : originalView ? 9100 : 6600;
  if (landmark) {
    pitch = 0.52;
    target.y = Math.max(10, (landmark.height ?? 0) * 0.34);
    radius = Math.max(240, (landmark.height ?? 0) * 1.55);
  }
  if (landmark?.skyline) {
    angle = landmark.viewAngle ?? -0.74;
    pitch = landmark.viewPitch ?? .30;
    const height = landmark.height ?? 35;
    target.y = height * .49;
    radius = landmark.viewRadius ?? height * 1.48;
    minOrbitRadius = Math.min(minOrbitRadius, radius * .8);
  }
  if (photoView) {
    angle = photoView.angle;
    pitch = .32;
    radius = photoView.radius;
    const [px, pz, py] = photoView.position;
    target.set(px, py, pz);
  }

  try {
    await city.warm(worldX, worldZ);
    if (request !== locationRequest) return;
    const closest = city.nearest(worldX, worldZ);
    if (landmark && (!closest || closest.distance > 350)) {
      $('go').firstChild.textContent = 'No mapped ride nearby ';
      $('loading').hidden = true;
      return;
    }
    if (!closest) throw new Error('No mapped street near this starting point.');
    $('go').firstChild.textContent = landmark ? 'Ride nearby ' : 'Start riding ';
    const { segment } = closest;
    let yaw = Math.atan2(segment.bx - segment.ax, segment.az - segment.bz);
    if (Math.cos(yaw - desired) < 0) yaw += Math.PI;
    selectedStart = { x: closest.x, z: closest.z, yaw, name: segment.name };
    $('go').disabled = false;
    $('ride-view').disabled = false;
    $('loading').hidden = true;
  } catch (error) {
    if (request !== locationRequest) return;
    console.error(error);
    if (landmark) {
      $('go').firstChild.textContent = 'No mapped ride nearby ';
      $('loading').hidden = true;
      return;
    }
    $('loading').textContent = 'This starting point could not load. Choose another starting point.';
  }
}

function showRide(useSuggestion = false) {
  if (!selectedStart || ride) return;
  leaveVisit();
  const selected = selectedStart;
  x = selected.x;
  z = selected.z;
  heading = selected.yaw;
  streetName = selected.name || 'New York City';
  handling.reset();
  pedestrianBrake.reset();
  turningCarBrake.reset();
  doorBrake.reset();
  brakeHazard = undefined;
  recovery.reset();
  riderStart.reset();
  turnSignal.reset();
  recoveryCard.hidden = true;
  skidNotice.textContent = '';
  skidSound = 0;
  rideBike.reset();
  streetLife.reset();
  const to = new THREE.Object3D();
  to.position.set(x, ridingEyeHeight, z);
  to.lookAt(x + Math.sin(heading), ridingEyeHeight - ridingEyeDrop, z - Math.cos(heading));
  if (!reducedMotion.matches && !chase) {
    flight = { origin: camera.position.clone(), from: camera.quaternion.clone(), to: to.quaternion, time: 0 };
  }
  ride = true;
  rideAudio.start();
  document.body.classList.add('riding');
  $('launch').open = false;
  $('launch').hidden = true;
  $('selected-landmark').hidden = true;
  $('ride-status').hidden = false;
  cameraView.hidden = false;
  paceControl.hidden = false;
  $('touch').hidden = false;
  $('map-view').setAttribute('aria-pressed', 'false');
  $('ride-view').setAttribute('aria-pressed', 'true');
  $('street-name').textContent = streetName || 'New York City';
  $('speed').textContent = '0';
  if (useSuggestion && suggestedDestination) navigation.start(suggestedDestination, [x, z], suggestedMode);
  $('scene').focus();
}

function showMap() {
  if (landmarkVisit.active) {
    leaveVisit();
    $('place-visit').focus();
    return;
  }
  if (!city || !ride || transitActive()) return;
  ride = false;
  navigation.clear();
  rideAudio.stop();
  flight = undefined;
  bike.visible = false;
  skidEffects.clear();
  recovery.reset();
  riderStart.reset();
  turnSignal.reset();
  recoveryCard.hidden = true;
  controls.clear();
  document.body.classList.remove('riding');
  $('launch').hidden = false;
  $('selected-landmark').hidden = !activeLandmark;
  $('ride-status').hidden = true;
  cameraView.hidden = true;
  paceControl.hidden = true;
  $('touch').hidden = true;
  $('map-view').setAttribute('aria-pressed', 'true');
  $('ride-view').setAttribute('aria-pressed', 'false');
  $('map-view').focus();
}

function isDown(...keys) {
  return keys.some(key => controls.has(key));
}

function rideControlsReady() {
  return ride && !flight && !transitActive() && recovery.phase === 'riding'
    && !$('landmarks').open && !$('station-picker').open;
}

function ringBikeBell() {
  if (!rideControlsReady()) return;
  const rider = { x, z, heading };
  if (!streetLife.ringBell(rider)) return;
  streetscape.ringBell(rider, elapsed);
  rideAudio.bell();
}

function releaseHop() {
  if (controls.delete('KeyH') && rideControlsReady()) controls.add(hopRelease);
}

function moveBike(dt) {
  const hop = rideBike.hop;
  const airborne = hop.airborne;
  const hopPressed = controls.delete(hopPress);
  const hopReleased = controls.delete(hopRelease);
  const pedal = isDown('KeyW', 'ArrowUp');
  const spaceBrake = isDown('Space');
  const back = isDown('KeyS', 'ArrowDown');
  const reverse = back && !spaceBrake && !pedal;
  const manualBrake = spaceBrake || back;
  const { people: streetPeople, cars } = streetLife.actors;
  const exitingDriver = streetscape.exitingDriver();
  const people = exitingDriver ? [...streetPeople, exitingDriver] : streetPeople;
  const door = streetscape.openDoor();
  const riderMotion = {
    x, z, heading: heading + handling.driftAngle, speed: handling.speed,
    pedal, backing: reverse && handling.speed < .05, wetness: weather.wet.value,
  };
  const pedestrianAhead = pedestrianBrake.step(riderMotion, people, dt);
  const turningCarAhead = turningCarBrake.step(riderMotion, cars, dt);
  const doorAhead = doorBrake.step(riderMotion, door, dt);
  const autoBrake = pedestrianAhead || turningCarAhead || doorAhead;
  const braking = manualBrake || autoBrake;
  const intersection = approachingIntersection(streetscape.crossings(), x, z, heading);
  const launch = riderStart.prepare({ pedal, braking, speed: handling.speed, intersection }, dt);
  const steering = Number(isDown('KeyD', 'ArrowRight')) - Number(isDown('KeyA', 'ArrowLeft'));
  const steady = !braking && !reverse && !hop.active && handling.speed >= 0 && skidSound < .2;
  const maneuver = steady && steering && handling.speed >= 1
    ? lateralManeuver(city.nearest(x, z, true), streetscape.parkedCars(), { x, z, heading, speed: handling.speed, steering })
    : {};
  const gesture = turnSignal.step({ steering, intersection, steady, ...maneuver }, dt);
  const { turnRate, steer, driftAngle, rearLock, lateralSlip, skid, skiddingTurn } =
    handling.step({ pedal: launch.pedal && !hop.active, push: launch.push, braking: manualBrake,
      autoBrake, reverse: reverse && !autoBrake, airborne,
      steering: launch.scanning ? 0 : gesture.steering,
      wetness: weather.wet.value, footSupport: recovery.support }, dt);
  const turn = turnRate * dt;
  const forwardX = Math.sin(heading + turn);
  const forwardZ = -Math.cos(heading + turn);
  let distance = handling.speed * dt;
  const travelHeading = heading + turn / 2 + driftAngle;
  const nx = x + Math.sin(travelHeading) * distance;
  const nz = z - Math.cos(travelHeading) * distance;
  const pedestrianClear = distance > 0 ? clearBikeTravel(x, z, nx, nz, people, dt) : 1;
  const carClear = distance > 0 ? clearTurningCarTravel(x, z, nx, nz, cars, dt) : 1;
  const doorClear = distance > 0 ? clearDoorTravel(x, z, nx, nz, door, dt) : 1;
  const clear = Math.min(pedestrianClear, carClear, doorClear);
  if (doorClear < 1 && doorClear === clear) brakeHazard = 'open car door';
  else if (carClear < pedestrianClear) brakeHazard = 'turning car';
  else if (pedestrianClear < 1 || pedestrianAhead) brakeHazard = 'pedestrian';
  else brakeHazard = doorAhead ? 'open car door' : turningCarAhead ? 'turning car' : undefined;
  heading += turn;
  const result = moveOnStreet(x + (nx - x) * clear, z + (nz - z) * clear);
  if (recovery.balance({ speed: handling.speed, steer, rearLock, lateralSlip, driftAngle,
    blocked: !result }, dt)) {
    fallSpeed = Math.min(handling.speed, 4.8);
    fallDirection = travelHeading;
    handling.reset();
    pedestrianBrake.reset();
    turningCarBrake.reset();
    doorBrake.reset();
    brakeHazard = undefined;
    hop.reset();
    controls.clear();
    $('touch').hidden = true;
    $('ride-status').hidden = true;
    recoveryCard.hidden = false;
    remountButton.hidden = true;
    recoveryStatus.textContent = 'Bike down';
    moveRecovery(dt);
    return;
  }
  if (!result || clear < 1) {
    handling.halt();
    distance = result ? distance * clear : 0;
  }

  skidSound = distance > 0 ? skid : 0;
  const notice = skidSound < .24 ? '' : rearLock > .28
    ? 'Skid · Release the brake' : skiddingTurn ? 'Skid · Straighten the bars' : '';
  const caught = distance > 0 && recovery.support > .08;
  const message = brakeHazard ? `${handling.speed > .08 ? 'Braking for' : 'Waiting for'} ${brakeHazard}`
    : caught ? (rearLock > .28 ? 'Foot down · Release the brake' : 'Foot down · Straighten the bars') : notice;
  if (skidNotice.textContent !== message) skidNotice.textContent = message;
  const stance = riderStart.pose({ x, z, heading, speed: handling.speed, pedal: pedal && !braking, reverse }, dt);
  const motion = rideBike.step({ x, z, heading, speed: handling.speed, distance, turnRate, steer, rearLock,
    pedaling: launch.pedal && !braking && handling.speed >= 0, chase, recovery: recovery.pose, stance,
    glance: launch.look, shoulderCheck: gesture.shoulder, signal: gesture.signal,
    hopHeld: isDown('KeyH'), hopPressed, hopReleased,
    hopAllowed: !braking && skid < .18 && !!result && rideControlsReady() }, dt);
  for (const impact of motion.impacts) {
    handling.absorbImpact(impact.strength);
    rideAudio.bump(impact);
  }
  if (motion.landing) {
    handling.absorbImpact(motion.landing.strength);
    rideAudio.bump(motion.landing);
  }
  skidEffects.update(motion.rearContact, { heading: travelHeading, drift: driftAngle,
    speed: handling.speed, strength: skidSound }, dt);
  if (chase) {
    positionChaseCamera(forwardX, forwardZ, 0, 1, 0, reducedMotion.matches ? 0 : motion.terrainRise * .63);
  } else {
    const nod = reducedMotion.matches ? 0 : motion.rise;
    camera.position.set(x - forwardX * .14, ridingEyeHeight + nod, z - forwardZ * .14);
    camera.lookAt(x + forwardX, ridingEyeHeight - ridingEyeDrop + nod, z + forwardZ);
    if (!reducedMotion.matches) {
      camera.rotateY(-launch.look * .30 - gesture.shoulder * .48);
      camera.rotateZ(motion.lean * .20);
    }
  }
  bike.visible = true;
  const speed = String(Math.round(Math.abs(handling.speed) * 3.6));
  if ($('speed').textContent !== speed) $('speed').textContent = speed;
  if ($('street-name').textContent !== streetName) $('street-name').textContent = streetName;
}

function moveOnStreet(nx, nz) {
  const neighbor = city.nearest(nx, nz, true);
  if (!neighbor || neighbor.distance > neighbor.segment.width / 2 + .25
    || streetLife.blocksBike(nx, nz, x, z)) return false;
  x = nx;
  z = nz;
  streetName = neighbor.segment.name || streetName;
  return true;
}

function positionChaseCamera(forwardX, forwardZ, fall, side = 1, profile = 0, terrainRise = 0) {
  const lateral = THREE.MathUtils.lerp(.92, side * 2.42, profile);
  const behindBy = THREE.MathUtils.lerp(3.45, 2.45, profile);
  const behindX = -forwardZ * lateral - forwardX * behindBy;
  const behindZ = forwardX * lateral - forwardZ * behindBy;
  // Shorten the offset where a narrow street would put the camera inside a façade.
  const behind = city.nearest(x + behindX, z + behindZ);
  const reach = behind && behind.distance <= behind.segment.width / 2 + .9 ? 1 : .68;
  camera.position.set(x + behindX * reach, 2.12 + roadHeight - fall * .15 + terrainRise, z + behindZ * reach);
  const ahead = THREE.MathUtils.lerp(.9, .18, profile);
  camera.lookAt(x + forwardX * ahead, .96 + roadHeight - fall * .54 + terrainRise * .6, z + forwardZ * ahead);
}

function moveRecovery(dt) {
  const phase = recovery.phase;
  recovery.advance(dt);
  if (recovery.phase === 'riding') {
    recoveryCard.hidden = true;
    $('ride-status').hidden = false;
    $('touch').hidden = false;
    skidNotice.textContent = '';
    riderStart.reset(false);
    turnSignal.reset();
    $('speed').textContent = '0';
    $('scene').focus();
    moveBike(dt);
    return;
  }
  if (phase === 'falling' && recovery.phase === 'down') {
    fallSpeed = 0;
    remountButton.hidden = false;
    remountButton.focus();
  }
  let distance = 0;
  if (recovery.phase === 'falling') {
    const slide = fallSpeed * dt;
    if (moveOnStreet(x + Math.sin(fallDirection) * slide, z - Math.cos(fallDirection) * slide)) {
      distance = slide;
      fallSpeed = THREE.MathUtils.damp(fallSpeed, 0, 8, dt);
    } else {
      fallSpeed = 0;
    }
  }
  const pose = recovery.pose;
  const { rearContact } = rideBike.step({ x, z, heading, speed: fallSpeed, distance, turnRate: 0, steer: 0,
    rearLock: 1, pedaling: false, chase: true, recovery: pose }, dt);
  skidSound = distance > 0 ? Math.min(1, fallSpeed / 3) : 0;
  skidEffects.update(rearContact, { heading: fallDirection, drift: 0, speed: fallSpeed, strength: skidSound }, dt);
  const time = pose.remountTime;
  const { smoothstep } = THREE.MathUtils;
  const profile = reducedMotion.matches || time === undefined ? 0
    : smoothstep(time, .12, .80) * (1 - smoothstep(time, 2.62, 3.04));
  positionChaseCamera(Math.sin(heading), -Math.cos(heading), reducedMotion.matches ? 0 : pose.bikeFall,
    pose.side, profile);
  bike.visible = true;
}

function remountBike() {
  if (!ride || !recovery.remount()) return;
  controls.clear();
  remountButton.hidden = true;
  recoveryStatus.textContent = 'Getting back on…';
  $('scene').focus();
}

function moveCamera(dt) {
  if (landmarkVisit.active) {
    landmarkVisit.update(dt);
    return;
  }
  if (!ride) {
    const d = Math.cos(pitch) * radius;
    aerial.set(target.x + Math.sin(angle) * d, target.y + Math.sin(pitch) * radius, target.z + Math.cos(angle) * d);
    camera.position.copy(aerial);
    camera.lookAt(target);
    return;
  }
  if (!flight) {
    if (recovery.phase === 'riding') moveBike(dt);
    else moveRecovery(dt);
    return;
  }
  flight.time += dt;
  const t = Math.min(1, flight.time / 1.35);
  const smooth = t * t * (3 - 2 * t);
  eye.set(x, ridingEyeHeight, z);
  camera.position.lerpVectors(flight.origin, eye, smooth);
  look.set(x + Math.sin(heading) * 100, 0, z - Math.cos(heading) * 100);
  camera.lookAt(look);
  camera.quaternion.slerp(flight.to, Math.pow(t, 8));
  if (t >= 1) flight = undefined;
}

function createMinimap(cityData, region, landmarks) {
  const canvas = $('mini');
  const display = canvas.getContext('2d');
  const title = $('mini-title');

  function mapCanvas(width, height, scale, left, top) {
    const base = document.createElement('canvas');
    base.width = width;
    base.height = height;
    const context = base.getContext('2d');
    const px = x => (x - left) * scale;
    const pz = z => (z - top) * scale;
    context.fillStyle = '#183d43';
    context.fillRect(0, 0, width, height);
    function polygon(rings, color) {
      context.beginPath();
      for (const ring of rings) {
        context.moveTo(px(ring[0][0]), pz(ring[0][1]));
        for (const [x, z] of ring.slice(1)) context.lineTo(px(x), pz(z));
        context.closePath();
      }
      context.fillStyle = color;
      context.fill('evenodd');
    }
    for (const [, rings] of region.shore) polygon(rings, '#657d5e');
    for (const [, rings] of cityData.shore) polygon(rings, '#557967');
    for (const collection of [cityData, region]) {
      for (const [, rings] of collection.parks) polygon(rings, '#638c57');
      for (const rings of collection.inland_water) polygon(rings, '#183d43');
      context.strokeStyle = '#b7cca455';
      context.lineWidth = width === canvas.width ? .62 : 1.1;
      context.beginPath();
      for (const [[ax, az], [bx, bz]] of collection.overview) {
        context.moveTo(px(ax), pz(az));
        context.lineTo(px(bx), pz(bz));
      }
      context.stroke();
    }
    for (const landmark of landmarks) {
      if (!landmark.featured) continue;
      context.fillStyle = '#f2d39a';
      context.beginPath();
      context.arc(px(landmark.position[0]), pz(landmark.position[1]), 1.6, 0, Math.PI * 2);
      context.fill();
    }
    for (const [stops, color] of [[terminals, '#ffc37b'], [commuterStations, '#bcd5f7']]) {
      context.strokeStyle = color;
      context.lineWidth = .95;
      for (const { street: [x, z] } of Object.values(stops)) {
        context.beginPath();
        context.arc(px(x), pz(z), 1.45, 0, Math.PI * 2);
        context.stroke();
      }
    }
    return { base, px, pz, scale };
  }

  const cityMap = mapCanvas(440, 350, .0069, -31884, -17039);
  const regionalMap = mapCanvas(1760, 1400, .0080, -16000, -143000);
  const local = (x, z) => x < 21500 && x > -14500 && z > -15000 && z < 26000;

  return (x, z, yaw, route, trip) => {
    const farTrip = trip && (trip.distance > 22000 || !local(...trip.points[0]) || !local(...trip.points.at(-1)));
    const expanded = !local(x, z) || farTrip;
    const map = expanded ? regionalMap : cityMap;
    const { base, px, pz, scale } = map;
    const maxSpan = base.width / scale;
    const visibleMeters = trip
      ? THREE.MathUtils.clamp(trip.distance * 1.25, 6000, maxSpan)
      : route ? Math.max(6500, Math.min(15000, route.distance * 1.1))
      : expanded ? 15500 : maxSpan;
    const zoom = Math.max(1, maxSpan / visibleMeters);
    const w = base.width / zoom;
    const h = base.height / zoom;
    const left = THREE.MathUtils.clamp(px(x) - w / 2, 0, base.width - w);
    const top = THREE.MathUtils.clamp(pz(z) - h / 2, 0, base.height - h);
    const factor = canvas.width / w;
    const mx = pos => (px(pos) - left) * factor;
    const mz = pos => (pz(pos) - top) * factor;
    display.drawImage(base, left, top, w, h, 0, 0, canvas.width, canvas.height);
    const label = expanded ? 'New York Region' : 'New York City';
    if (title.textContent !== label) title.textContent = label;
    const path = trip?.points ?? route?.points;
    if (path?.length > 1) {
      display.beginPath();
      path.forEach(([rx, rz], i) => {
        if (i) display.lineTo(mx(rx), mz(rz));
        else display.moveTo(mx(rx), mz(rz));
      });
      display.lineJoin = 'round';
      display.lineCap = 'round';
      display.lineWidth = 8;
      display.strokeStyle = '#142428';
      display.stroke();
      display.lineWidth = 4;
      display.strokeStyle = trip?.color ?? (trip ? '#ffc37b' : '#85e9f2');
      if (trip) display.setLineDash([8, 7]);
      display.stroke();
      display.setLineDash([]);
    }
    display.save();
    display.translate(mx(x), mz(z));
    display.rotate(yaw);
    display.beginPath();
    display.moveTo(0, -12);
    display.lineTo(8, 8);
    display.lineTo(0, 4);
    display.lineTo(-8, 8);
    display.closePath();
    display.fillStyle = '#dcf8aa';
    display.strokeStyle = '#172e25';
    display.lineWidth = 2;
    display.stroke();
    display.fill();
    display.restore();
  };
}

$('go').addEventListener('click', () => showRide(true));
$('ride-view').addEventListener('click', () => showRide(true));
$('map-view').addEventListener('click', showMap);
cameraView.addEventListener('click', toggleRideCamera);
paceControl.addEventListener('change', () => {
  handling.setPace(paceControl.value);
  if (ride) $('scene').focus();
});
remountButton.addEventListener('click', remountBike);
function leaveVisit() {
  if (!landmarkVisit.active) return;
  landmarkVisit.end();
  setObservatoryInterior(false);
  $('launch').hidden = false;
  $('selected-landmark').hidden = !activeLandmark;
}

$('place-visit').addEventListener('click', () => {
  if (!activeLandmark?.visit || ride || transitActive()) return;
  $('launch').open = false;
  $('launch').hidden = true;
  $('selected-landmark').hidden = true;
  setObservatoryInterior(activeLandmark.id === 'nyc-one-wtc');
  landmarkVisit.start(activeLandmark);
});
$('visit-leave').addEventListener('click', showMap);

function setLandmark(landmark) {
  suggestedDestination = undefined;
  suggestionControl.value = '';
  leaveVisit();
  activeLandmark = landmark;
  if (ride) showMap();
  $('selected-landmark').hidden = !landmark;
  if (landmark) {
    $('place-name').textContent = landmark.name;
    $('place-borough').textContent = landmark.borough;
    $('place-report').hidden = !landmark.report;
    $('place-report').textContent = landmark.regional || landmark.website ? 'Official site ↗' : 'Designation report ↗';
    if (landmark.report) $('place-report').href = landmark.report;
    $('place-visit').hidden = !landmark.visit;
    if (landmark.visit) {
      $('place-visit').textContent = landmark.visit.kind === 'elevator' ? 'Take elevator to the deck' : 'Enter Vessel';
    }
  }
  void selectLocation(landmark);
}

$('start').addEventListener('change', () => { if (city) setLandmark(undefined); });
$('place-clear').addEventListener('click', () => setLandmark(undefined));

const movement = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];
addEventListener('keydown', event => {
  if (landmarkVisit.active && !$('landmarks').open && !$('station-picker').open) {
    if (event.code === 'Escape') showMap();
    if (event.target !== $('scene')) return;
    if (landmarkVisit.handleWalkKey(event.code)) {
      event.preventDefault();
    } else if (event.code.startsWith('Arrow')) {
      event.preventDefault();
      landmarkVisit.turn(
        .065 * (Number(event.code === 'ArrowRight') - Number(event.code === 'ArrowLeft')),
        .05 * (Number(event.code === 'ArrowUp') - Number(event.code === 'ArrowDown')),
      );
    } else if (!event.repeat && (event.code === 'KeyW' || event.code === 'KeyS')) {
      landmarkVisit.step(event.code === 'KeyW' ? 1 : -1);
    }
    return;
  }
  if (!ride || transitActive() || $('landmarks').open) return;
  if (event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement) return;
  if (event.code === 'Escape') showMap();
  if (recovery.phase !== 'riding') {
    if (event.code === 'KeyE' && !event.repeat) remountBike();
    return;
  }
  if (event.code === 'KeyV' && !event.repeat) toggleRideCamera();
  if (event.code === 'KeyB' && !event.altKey && !event.ctrlKey && !event.metaKey) {
    if (!rideControlsReady()) return;
    event.preventDefault();
    if (!event.repeat) ringBikeBell();
    return;
  }
  if (event.code === 'KeyH' && !event.altKey && !event.ctrlKey && !event.metaKey) {
    if (!rideControlsReady()) return;
    event.preventDefault();
    if (!event.repeat) {
      controls.add(hopPress);
      controls.add('KeyH');
      rideAudio.resume();
    }
    return;
  }
  if (!movement.includes(event.code) || (event.code === 'Space' && event.target instanceof HTMLButtonElement)) return;
  event.preventDefault();
  if (!event.repeat) rideAudio.resume();
  controls.add(event.code);
});
addEventListener('keyup', event => {
  if (event.code === 'KeyH') releaseHop();
  else controls.delete(event.code);
});
addEventListener('blur', () => controls.clear());
for (const button of $('touch').querySelectorAll('button')) {
  if (button.dataset.key === 'KeyB') {
    button.addEventListener('click', ringBikeBell);
    continue;
  }
  if (button.dataset.key === 'KeyH') {
    let hopPointer;
    button.addEventListener('pointerdown', event => {
      if (event.button !== 0 || hopPointer !== undefined || !rideControlsReady()) return;
      hopPointer = event.pointerId;
      button.setPointerCapture(hopPointer);
      controls.add(hopPress);
      controls.add('KeyH');
      rideAudio.resume();
    });
    button.addEventListener('pointerup', event => {
      if (hopPointer !== event.pointerId) return;
      hopPointer = undefined;
      releaseHop();
    });
    for (const type of ['pointercancel', 'lostpointercapture']) {
      button.addEventListener(type, event => {
        if (hopPointer !== event.pointerId) return;
        hopPointer = undefined;
        controls.delete('KeyH');
      });
    }
    button.addEventListener('click', event => {
      if (event.detail === 0 && rideControlsReady()) {
        controls.add(hopPress);
        controls.add(hopRelease);
        rideAudio.resume();
      }
    });
    continue;
  }
  button.addEventListener('pointerdown', event => {
    if (transitActive() || recovery.phase !== 'riding') return;
    button.setPointerCapture(event.pointerId);
    rideAudio.resume();
    controls.add(button.dataset.key);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    button.addEventListener(type, () => controls.delete(button.dataset.key));
  }
}

const canvas = $('scene');
const pointers = new Map();
canvas.addEventListener('pointerdown', event => {
  if (ride) return;
  canvas.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, [event.clientX, event.clientY]);
});
canvas.addEventListener('pointermove', event => {
  const previous = pointers.get(event.pointerId);
  if (ride || !previous) return;
  const current = [event.clientX, event.clientY];
  if (pointers.size === 1) {
    const dx = current[0] - previous[0];
    const dy = current[1] - previous[1];
    if (landmarkVisit.active) {
      landmarkVisit.turn(dx * .004, dy * .004);
    } else if (event.shiftKey) {
      const scale = radius / Math.max(innerHeight, 300);
      target.x = THREE.MathUtils.clamp(target.x + (-dx * Math.cos(angle) + dy * Math.sin(angle)) * scale, -25000, 24000);
      target.z = THREE.MathUtils.clamp(target.z + (dx * Math.sin(angle) + dy * Math.cos(angle)) * scale, -16000, 32000);
    } else {
      angle -= dx * 0.004;
      pitch = THREE.MathUtils.clamp(pitch + dy * 0.004, 0.15, 1.5);
    }
  } else if (pointers.size === 2 && !landmarkVisit.active) {
    const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)[1];
    const oldDistance = Math.hypot(previous[0] - other[0], previous[1] - other[1]);
    const newDistance = Math.hypot(current[0] - other[0], current[1] - other[1]);
    if (newDistance > 1) radius = THREE.MathUtils.clamp(radius * oldDistance / newDistance, minOrbitRadius, 14500);
  }
  pointers.set(event.pointerId, current);
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  canvas.addEventListener(type, event => pointers.delete(event.pointerId));
}
canvas.addEventListener('wheel', event => {
  if (ride || landmarkVisit.active) return;
  event.preventDefault();
  radius = THREE.MathUtils.clamp(radius * Math.exp(event.deltaY * 0.001), minOrbitRadius, 14500);
}, { passive: false });

const transitActions = {
  board(voyage) {
    navigation.board(voyage);
    recovery.reset();
    recoveryCard.hidden = true;
    controls.clear();
    handling.reset();
    pedestrianBrake.reset();
    turningCarBrake.reset();
    doorBrake.reset();
    brakeHazard = undefined;
    skidNotice.textContent = '';
    skidSound = 0;
    rideBike.reset();
    flight = undefined;
    bike.visible = false;
    skidEffects.clear();
    streetLife.reset();
    $('landmarks-open').disabled = true;
    $('map-view').disabled = true;
    $('ride-view').disabled = true;
    $('touch').hidden = true;
    $('ride-status').hidden = true;
    cameraView.hidden = true;
    paceControl.hidden = true;
    void city.warm(...transitStops[voyage.to].street).catch(console.warn);
  },
  async leave(to) {
    const arrival = transitStops[to];
    const onward = navigation.exit;
    const spawn = onward?.points[0] ?? arrival.street;
    await city.warm(...spawn);
    const ground = city.nearest(...spawn);
    if (!ground || ground.distance > 20) throw new Error('Missing transit street approach');
    x = ground.x;
    z = ground.z;
    const next = onward?.points[1];
    heading = next ? Math.atan2(next[0] - spawn[0], spawn[1] - next[1]) : 0;
    if (!next) {
      const { ax, az, bx, bz } = ground.segment;
      const road = Math.atan2(bx - ax, az - bz);
      heading = Math.cos(heading - road) >= 0 ? road : road + Math.PI;
    }
    handling.reset();
    riderStart.reset();
    turnSignal.reset();
    streetName = ground.segment.name;
    controls.clear();
    streetLife.reset();
    navigation.leave(x, z);
    $('landmarks-open').disabled = false;
    $('map-view').disabled = false;
    $('ride-view').disabled = false;
    $('touch').hidden = false;
    $('ride-status').hidden = false;
    cameraView.hidden = false;
    paceControl.hidden = false;
    $('scene').focus();
  },
};
const ferry = makeFerry(scene, camera, transitActions);
const subway = makeSubway(transitActions);
const commuter = makeCommuterRail(transitActions);
const bus = makeBus(scene, camera, transitActions);
const boardingViews = [ferry, bus, subway, commuter];
const transitActive = () => boardingViews.some(view => view.active);
function boardingView(id) {
  if (id?.startsWith('bus-')) return bus;
  if (id?.startsWith('rail-')) return subway;
  if (id?.startsWith('lirr-') || id?.startsWith('mnr-')) return commuter;
  if (id && terminals[id]) return ferry;
}


async function init() {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  const budget = makeRenderBudget();
  const pixelRatio = () => Math.min(devicePixelRatio, 1.7);
  renderer.setPixelRatio(pixelRatio());
  renderer.setClearColor('#a9c9e4');
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  void setDaylight(scene).then(texture => dayCycle.setPanorama(texture)).catch(error => console.warn(error));
  resize();
  addEventListener('resize', resize);
  addWater(scene);
  const rain = makeRain(scene);
  const trafficSpray = makeTrafficSpray(scene);
  const reflectPavement = makePavementReflection(scene, camera, rain, bike);
  const [data, index, catalog, models, shorelines, treeIndex, streetIndex, bikeTiles, region, surveyTiles] = await Promise.all([
    fetchMapData('metro.bin'),
    fetchMapData('buildings/index.bin'),
    fetchMapData('landmarks.bin'),
    fetchMapData('models.bin'),
    fetch(import.meta.env.BASE_URL + 'unisphere-coastlines.json').then(response => response.json()),
    fetchMapData('trees/index.bin'),
    fetchMapData('street-details/index.bin'),
    fetchMapData('bikeways/index.bin'),
    fetchMapData('regional-map.bin'),
    fetchMapData('survey-buildings/index.bin'),
    preloadVehicles(),
    preloadHumanoids(),
  ]);
  rideBike.useHumanoid();
  makeBase(scene, data);
  makeBase(scene, region, true);
  catalog.push(...region.landmarks);
  const landmarks = makeLandmarkModels(scene, models);
  setObservatoryInterior = landmarks.visitObservatory;
  const unisphere = catalog.find(item => item.id === 'LP-01925');
  if (unisphere) {
    addUnisphere(scene, unisphere.position, shorelines);
    unisphere.model = true;
  }
  buildings = streamBuildings(scene, index, data.tile_size, landmarks.exclude, surveyTiles);
  city = streamDistricts(scene, data, buildings, landmarks.exclude, bikeTiles, region);
  streetscape = makeStreetscape(scene, treeIndex, streetIndex, data.tile_size, city);
  streetLife = makeStreetLife(scene, city, streetscape);
  minimap = createMinimap(data, region, catalog);
  wireLandmarks(catalog, setLandmark, landmark => {
    if (!ride) showRide();
    navigation.start(landmark, ride ? [x, z] : undefined, $('landmark-route-mode').value);
    if (ride) $('scene').focus();
  }, () => {
    controls.clear();
    landmarkVisit.clearWalk();
    navigation.warm();
  });
  const startPicker = $('start');
  let transitStart;
  function selectStart(id, suffix) {
    if (transitStops[id] && !Array.from(startPicker.options).some(option => option.value === id)) {
      if (!transitStart) {
        transitStart = new Option();
        startPicker.add(transitStart);
      }
      transitStart.value = id;
      transitStart.textContent = transitStops[id].name + (suffix ? ' ' + suffix : '');
    }
    startPicker.value = id;
    setLandmark(undefined);
  }
  const suggestions = new Map();
  const railSuggestions = document.createElement('optgroup');
  railSuggestions.label = 'Train and bike';
  for (const [start, id, label, mode = 'bike'] of suggestedRides) {
    const landmark = catalog.find(item => item.id === id);
    if (!landmark) continue;
    const key = `${start}:${id}`;
    suggestions.set(key, { start, landmark, mode });
    const option = new Option(label, key);
    if (mode === 'subway' || mode === 'lirr' || mode === 'mnr') railSuggestions.append(option);
    else suggestionControl.add(option);
  }
  if (railSuggestions.children.length) suggestionControl.append(railSuggestions);
  suggestionControl.addEventListener('change', () => {
    const id = suggestionControl.value;
    const suggestion = suggestions.get(id);
    if (!suggestion) {
      suggestedDestination = undefined;
      return;
    }
    const suffix = { subway: 'subway station', lirr: 'LIRR station', mnr: 'Metro-North station' }[suggestion.mode];
    selectStart(suggestion.start, suffix);
    suggestionControl.value = id;
    suggestedDestination = suggestion.landmark;
    suggestedMode = suggestion.mode;
    navigation.warm();
  });
  wireTransitPicker([
    { opener: 'station-open', stops: stations, labels: trainLabels, title: 'Subway stations',
      label: 'Search stations', placeholder: 'Station, line, or borough', plural: 'stations', suffix: 'subway station' },
    { opener: 'commuter-open', stops: commuterStations, labels: commuterLabels, title: 'LIRR and Metro-North stations',
      label: 'Search commuter rail stations', placeholder: 'Station, railroad, or branch', plural: 'stations',
      suffix: 'commuter rail station', available: id => commuterDepartures(id).length > 0 },
    { opener: 'bus-open', stops: busStops, labels: busLabels, title: 'Bike-rack bus stops',
      label: 'Search bus stops', placeholder: 'Street, stop, or bus route', plural: 'stops', suffix: 'bus stop',
      available: id => busesFrom(id).length > 0 },
  ], selectStart);
  for (const group of startPicker.querySelectorAll('optgroup')) {
    const landings = Object.entries(terminals).filter(([id, stop]) =>
      voyagesFrom.has(id) && stop.borough === group.label && !startPicker.querySelector(`option[value="${id}"]`));
    landings.sort(([, a], [, b]) => a.name.localeCompare(b.name));
    for (const [id, stop] of landings) group.append(new Option(`${stop.name} ferry landing`, id));
  }
  void selectLocation();
  let previous = performance.now();
  let lastMap = 0;
  let shownWeather;
  renderer.setAnimationLoop(now => {
    const frameTime = Math.max(0, (now - previous) / 1000);
    const dt = Math.min(frameTime, 0.05);
    previous = now;
    if (document.hidden) return;
    if (budget.sample(frameTime)) renderer.setPixelRatio(pixelRatio() * budget.scale);
    elapsed += dt;
    const environmentTime = Math.min(frameTime, 0.25);
    updateWeather(currentWeather, environmentTime);
    if (currentWeather === 'auto') {
      const condition = weather.rain.value > .17 ? 'Rain' : weather.fog.value > .31 ? 'Fog' : 'Clear';
      if (condition !== shownWeather) {
        automaticWeather.textContent = 'Auto · ' + condition;
        shownWeather = condition;
      }
    }
    const train = subway.update(environmentTime) ?? commuter.update(environmentTime);
    const voyage = train ?? bus.update(environmentTime) ?? ferry.update(environmentTime);
    if (!voyage) {
      moveCamera(dt);
      if (ride && !flight && recovery.phase === 'riding') navigation.update(x, z, heading);
      const boarding = navigation.boarding;
      const preferred = boardingView(boarding?.from ?? $('start').value);
      const order = preferred ? [preferred, ...boardingViews.filter(view => view !== preferred)] : boardingViews;
      let available = ride && !flight && recovery.phase === 'riding';
      for (const view of order) {
        view.nearby(x, z, available, boarding);
        if (view.ready) available = false;
      }
    }
    const focusX = voyage?.x ?? (ride ? x : target.x);
    const focusZ = voyage?.z ?? (ride ? z : target.z);
    const viewRadius = train ? 0 : voyage?.bus ? 1000 : voyage ? 5200 : ride ? 0 : landmarkVisit.active ? 3800 : radius;
    dayCycle.update(environmentTime, ride && !flight, focusX, focusZ, camera.position.y);
    rain.visible = weather.rain.value > 0.008 && camera.position.y < 95;
    if (!train) {
      buildings.update(focusX, focusZ, viewRadius);
      const doorRider = ride && !voyage && !flight && recovery.phase === 'riding'
        ? { x, z, heading: heading + handling.driftAngle, speed: handling.speed } : undefined;
      streetscape.update(focusX, focusZ, viewRadius, elapsed, streetLife.actors.cars, doorRider);
    }
    streetLife.update(ride && !voyage ? {
      x, z, heading, speed: recovery.phase === 'riding' ? handling.speed : 0,
    } : undefined, dt, elapsed);
    trafficSpray(streetLife.actors.cars, focusX, focusZ, ride && !voyage && !flight);
    if (voyage) rideAudio.update({ x: voyage.x, z: voyage.z, heading: voyage.yaw, speed: 0, ferry: !train && !voyage.bus, subway: !!train, bus: !!voyage.bus, rain: train ? 0 : weather.rain.value }, { cars: [], people: [] });
    else if (ride) rideAudio.update({ x, z, heading, speed: recovery.phase === 'falling' ? fallSpeed : handling.speed, skid: skidSound,
      airborne: rideBike.hop.airborne, pedaling: !brakeHazard && !rideBike.hop.active
        && isDown('KeyW', 'ArrowUp') && !isDown('Space', 'KeyS', 'ArrowDown'),
      rain: weather.rain.value, wetness: weather.wet.value }, streetLife.actors);
    if (train) city.update(focusX, focusZ, 800);
    else if (voyage) city.update(focusX, focusZ, voyage.bus ? 3600 : 6700);
    else if (ride) city.update(x, z, 2600);
    else if (landmarkVisit.active) city.update(focusX, focusZ, viewRadius);
    else city.update(target.x, target.z, Math.min(radius * 0.94, 10500));
    const near = landmarkVisit.active ? .08 : Math.max(0.08, camera.position.y / 34);
    if (camera.near !== near) {
      camera.near = near;
      camera.updateProjectionMatrix();
    }
    if (train) renderer.render(train.scene, train.camera);
    else {
      reflectPavement(renderer, now, !flight && camera.position.y < 125, budget.scale);
      renderer.render(scene, camera);
    }
    if (now - lastMap > 65) {
      const position = ride ? { x, z, yaw: heading } : selectedStart;
      if (voyage) minimap(voyage.x, voyage.z, voyage.yaw, undefined, voyage);
      else if (landmarkVisit.active) minimap(camera.position.x, camera.position.z, landmarkVisit.heading);
      else if (!ride && activeLandmark) minimap(...activeLandmark.position, 0);
      else if (position) minimap(position.x, position.z, position.yaw, navigation.route);
      lastMap = now;
    }
  });
}
init().catch(error => {
  console.error(error);
  $('loading').textContent = 'New York City could not load. Reload in a browser with WebGL 2.';
});
