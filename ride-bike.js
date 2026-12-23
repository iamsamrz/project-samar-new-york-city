import * as THREE from 'three';
import { pedestrianModels } from './pedestrian-models.js';
import { characterMaterial } from './character-materials.js';
import { makeHumanoid } from './humanoids.js';
import { roadHeight, streetPaintHeight } from './road-surface.js';
import { remountFoot, remountHips } from './rider-remount.js';
import { startFoot } from './rider-start.js';
import { bikeTireHeight, makeBikeTerrainResponse } from './bike-terrain.js';
import { makeBikeHop } from './bike-hop.js';

const { clamp, damp } = THREE.MathUtils;
const vector = (x, y, z) => new THREE.Vector3(x, y, z);
const up = vector(0, 1, 0);
const tireRingRadius = .326;
const tireThickness = .023;
const wheelRadius = tireRingRadius + tireThickness;
const frontAxleZ = -.561;
const rearAxleZ = .568;
const crankLength = .17;
const crankCenter = vector(0, .295, .075);

function paint(color, roughness = .63, metalness = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function part(parent, geometry, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

function tube(parent, start, end, radius, material, endRadius = radius) {
  const span = end.clone().sub(start);
  const mesh = part(parent, new THREE.CylinderGeometry(endRadius, radius, span.length(), 12), material);
  mesh.position.copy(start).addScaledVector(span, .5);
  mesh.quaternion.setFromUnitVectors(up, span.normalize());
  return mesh;
}

function cable(parent, points, thickness, material) {
  return part(parent, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 24, thickness, 8), material);
}

function makeWheel(parent, axle, rubber, alloy, darkMetal) {
  const wheel = new THREE.Group();
  wheel.position.copy(axle);
  parent.add(wheel);
  const ring = (radius, width, material, x = 0) =>
    part(wheel, new THREE.TorusGeometry(radius, width, 8, 56).rotateY(Math.PI / 2), material, x);
  ring(tireRingRadius, tireThickness, rubber);
  ring(.303, .009, alloy);
  for (const side of [-1, 1]) ring(.314, .0016, darkMetal, side * .019);
  tube(wheel, vector(-.052, 0, 0), vector(.052, 0, 0), .021, darkMetal);
  const spokes = [];
  for (let i = 0; i < 28; i++) {
    const angle = i * Math.PI * 2 / 28;
    const hubAngle = angle + (i % 4 < 2 ? .64 : -.64);
    spokes.push(i % 2 ? .042 : -.042, Math.cos(hubAngle) * .018, Math.sin(hubAngle) * .018,
      0, Math.cos(angle) * .300, Math.sin(angle) * .300);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(spokes, 3));
  wheel.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: '#7d8889' })));
  return wheel;
}

function makeBicycle(bike) {
  const frame = paint('#297b6e', .34, .36);
  const rubber = paint('#1e2324', .88);
  const alloy = paint('#b6c3c6', .32, .65);
  const black = paint('#373f42', .55, .44);
  const seat = vector(0, .918, .239);
  const seatCollar = vector(0, .737, .183);
  const head = vector(0, .811, -.395);
  const headBase = vector(0, .670, -.437);
  const rear = vector(0, wheelRadius, rearAxleZ);

  tube(bike, crankCenter, seatCollar, .026, frame, .021);
  tube(bike, crankCenter, headBase, .032, frame, .027);
  tube(bike, seatCollar, head, .025, frame, .026);
  tube(bike, headBase, head, .03, frame);
  tube(bike, seatCollar, seat, .016, alloy);
  const saddle = part(bike, new THREE.SphereGeometry(1, 20, 10).scale(.083, .023, .115), rubber,
    0, .926, .232);
  saddle.rotation.x = -.045;
  part(bike, new THREE.SphereGeometry(1, 16, 8).scale(.055, .018, .091), rubber, 0, .927, .143);
  part(bike, new THREE.BoxGeometry(.047, .017, .018),
    new THREE.MeshStandardMaterial({ color: '#e32c37', emissive: '#9e1720', emissiveIntensity: .7 }),
    0, .883, .324);

  for (const side of [-1, 1]) {
    const dropout = vector(side * .061, rear.y, rear.z);
    tube(bike, dropout, vector(side * .059, crankCenter.y, crankCenter.z), .013, frame);
    tube(bike, dropout, vector(side * .019, seatCollar.y, seatCollar.z), .011, frame);
  }
  const backWheel = makeWheel(bike, rear, rubber, alloy, black);
  const fork = new THREE.Group();
  fork.position.copy(headBase);
  bike.add(fork);
  const front = vector(0, wheelRadius - headBase.y, frontAxleZ - headBase.z);
  for (const side of [-1, 1]) {
    tube(fork, vector(side * .048, .007, 0), vector(side * .059, front.y, front.z), .018, black, .011);
    tube(fork, vector(side * .05, -.006, -.002), vector(side * .05, -.086, -.033), .0185, frame);
  }
  const frontWheel = makeWheel(fork, front, rubber, alloy, black);
  const rotorMaterial = paint('#9ca8ad', .36, .58);
  for (const wheel of [frontWheel, backWheel]) {
    part(wheel, new THREE.RingGeometry(.045, .069, 24).rotateY(-Math.PI / 2), rotorMaterial, -.048);
  }

  const handleHeight = .357;
  tube(fork, vector(0, 0, 0), vector(0, .305, .092), .019, black);
  tube(fork, vector(0, .289, .091), vector(0, handleHeight - .017, -.045), .022, black);
  const bar = new THREE.CatmullRomCurve3([
    vector(-.317, handleHeight, -.069), vector(-.212, handleHeight, -.106),
    vector(-.093, handleHeight - .022, -.083), vector(.093, handleHeight - .022, -.083),
    vector(.212, handleHeight, -.106), vector(.317, handleHeight, -.069),
  ]);
  part(fork, new THREE.TubeGeometry(bar, 38, .012, 10), black);
  const gripCenters = [];
  const reflector = paint('#d98538');
  for (const side of [-1, 1]) {
    const inner = vector(side * .216, handleHeight, -.105);
    const outer = vector(side * .317, handleHeight, -.069);
    tube(fork, inner, outer, .018, rubber);
    tube(fork, outer, outer.clone().add(vector(side * .008, 0, 0)), .019, alloy);
    tube(fork, vector(side * .194, handleHeight - .003, -.105),
      vector(side * .279, handleHeight - .016, -.147), .008, alloy);
    cable(fork, [vector(side * .192, handleHeight, -.106), vector(side * .136, .328, -.179),
      vector(side * .06, .232, -.178), vector(side * .026, .081, -.034)], .003, rubber);
    gripCenters.push(inner.clone().lerp(outer, .52).add(vector(0, .014, 0)));
  }
  part(fork, new THREE.BoxGeometry(.079, .042, .052), black, 0, .33, -.129);
  part(fork, new THREE.BoxGeometry(.065, .031, .004),
    new THREE.MeshStandardMaterial({ color: '#f4eed2', emissive: '#ffeacc', emissiveIntensity: .6 }),
    0, .33, -.157);

  const crank = new THREE.Group();
  crank.position.copy(crankCenter);
  bike.add(crank);
  part(crank, new THREE.RingGeometry(.062, .09, 32).rotateY(Math.PI / 2), alloy, .057);
  tube(crank, vector(-.052, 0, 0), vector(.062, 0, 0), .028, black);
  for (let i = 0; i < 4; i++) {
    const angle = i * Math.PI / 2;
    tube(crank, vector(.058, 0, 0), vector(.058, Math.cos(angle) * .083, Math.sin(angle) * .083), .009, alloy);
  }
  const pedals = [];
  for (const side of [-1, 1]) {
    tube(crank, vector(side * .07, 0, 0), vector(side * .088, side * crankLength, 0), .013, black, .009);
    tube(crank, vector(side * .088, side * crankLength, 0),
      vector(side * .16, side * crankLength, 0), .007, alloy);
    const pedal = new THREE.Group();
    pedal.position.set(side * .133, side * crankLength, 0);
    crank.add(pedal);
    part(pedal, new THREE.BoxGeometry(.09, .017, .074), rubber);
    for (const z of [-.034, .034]) {
      part(pedal, new THREE.BoxGeometry(.061, .008, .005), reflector, 0, 0, z);
    }
    pedals.push(pedal);
  }
  const chain = vector(.058, 0, 0);
  for (const sign of [-1, 1]) {
    tube(bike, chain.clone().add(crankCenter).add(vector(0, sign * .086, 0)),
      chain.clone().add(rear).add(vector(0, sign * .039, 0)), .0045, black);
  }
  part(backWheel, new THREE.RingGeometry(.021, .045, 24).rotateY(Math.PI / 2), alloy, .058);
  return { frontWheel, backWheel, fork, crank, pedals, gripCenters };
}

function solveJoint(start, end, first, second, bend, joint) {
  const axis = end.clone().sub(start);
  const distance = clamp(axis.length(), Math.abs(first - second) + .0001, first + second - .0001);
  axis.normalize();
  const along = (first ** 2 - second ** 2 + distance ** 2) / (2 * distance);
  const outward = bend.clone().addScaledVector(axis, -bend.dot(axis)).normalize();
  joint.copy(start).addScaledVector(axis, along).addScaledVector(outward, Math.sqrt(first ** 2 - along ** 2));
}

function fitLimb(mesh, start, end) {
  const span = end.clone().sub(start);
  mesh.position.copy(start);
  mesh.scale.y = span.length();
  mesh.quaternion.setFromUnitVectors(up, span.normalize());
}

function tireBottom(center, axle) {
  // The tire is a torus. Only the part of its ring radius perpendicular to
  // the axle contributes to the vertical reach when the wheel banks.
  return center.y - tireRingRadius * Math.sqrt(Math.max(0, 1 - axle.y ** 2)) - tireThickness;
}

function tireContact(target, center, axle) {
  const axleOffset = tireRingRadius * axle.y / Math.sqrt(Math.max(.0001, 1 - axle.y ** 2));
  return target.set(center.x + axle.x * axleOffset, tireBottom(center, axle),
    center.z + axle.z * axleOffset);
}

function helmetShell() {
  const shell = new THREE.SphereGeometry(1, 64, 27, 0, 2 * Math.PI, 0, 1.88);
  const { position } = shell.attributes;
  const vents = [
    [-.44, -.44, .14, .26], [0, -.49, .135, .25], [.44, -.44, .14, .26],
    [-.56, .17, .145, .29], [0, .31, .12, .29], [.56, .17, .145, .29],
  ];
  const triangles = [];
  for (let i = 0; i < shell.index.count; i += 3) {
    const a = shell.index.getX(i), b = shell.index.getX(i + 1), c = shell.index.getX(i + 2);
    const x = (position.getX(a) + position.getX(b) + position.getX(c)) / 3;
    const y = (position.getY(a) + position.getY(b) + position.getY(c)) / 3;
    const z = (position.getZ(a) + position.getZ(b) + position.getZ(c)) / 3;
    if (y > .41 && vents.some(([vx, vz, width, length]) =>
      ((x - vx) / width) ** 2 + ((z - vz) / length) ** 2 < 1)) continue;
    triangles.push(a, b, c);
  }
  shell.setIndex(triangles);
  return shell.scale(.105, .081, .135);
}

function makeRider(bike) {
  const models = pedestrianModels();
  const jersey = characterMaterial('#bc653f', { fabric: true });
  const pants = characterMaterial('#33404b', { fabric: true });
  const skin = characterMaterial('#a56c4c', { roughness: .68 });
  const face = characterMaterial();
  const footwear = characterMaterial('#535b61', { fabric: true });
  const trim = paint('#26363b');
  const helmetMaterial = paint('#d9dfd8', .42);
  const upperBody = new THREE.Group();
  bike.add(upperBody);
  const torso = part(upperBody, models.jacket, jersey, 0, .195, 0);
  torso.scale.set(.98, 1.23, .94);
  torso.rotation.y = Math.PI;
  const collar = part(upperBody, models.collar, trim, 0, .23, -.013);
  collar.rotation.y = Math.PI;
  const backpack = part(upperBody, models.backpack, characterMaterial('#415352', { fabric: true }), 0, .224, .041);
  backpack.rotation.y = Math.PI;
  backpack.scale.set(.9, 1.03, .77);
  // Lift the face relative to the tilted chest so the rider looks down the road.
  const head = new THREE.Group();
  head.position.set(0, .415, -.017);
  head.rotation.set(-.61, Math.PI, 0, 'YXZ');
  upperBody.add(head);
  const headMeshes = [part(head, models.head, skin), part(head, models.accents, face)];
  const helmet = new THREE.Group();
  head.add(helmet);
  part(helmet, new THREE.SphereGeometry(1, 32, 12, 0, 2 * Math.PI, 0, 1.91)
    .scale(.099, .073, .129), trim, 0, .065, -.017);
  part(helmet, helmetShell(), helmetMaterial, 0, .071, -.017);
  part(helmet, new THREE.SphereGeometry(1, 24, 10).scale(.077, .009, .048),
    trim, 0, .045, .074);
  part(helmet, new THREE.SphereGeometry(1, 10, 8).scale(.034, .005, .004),
    paint('#b75337', .48), 0, .078, -.150);
  for (const side of [-1, 1]) {
    cable(helmet, [vector(side * .088, .056, -.045), vector(side * .077, -.031, -.006),
      vector(side * .058, -.071, .025), vector(side * .077, .054, .035)], .0045, trim);
  }

  const hips = part(bike, models.hips, pants);
  hips.rotation.y = Math.PI;
  const legs = [];
  const arms = [];
  for (const side of [-1, 1]) {
    const shoe = new THREE.Group();
    bike.add(shoe);
    const uppers = part(shoe, models.shoe, footwear);
    const sole = part(shoe, models.sole, helmetMaterial);
    uppers.rotation.y = sole.rotation.y = Math.PI;
    legs.push({ thigh: part(bike, models.upperLeg, pants), shin: part(bike, models.lowerLeg, pants), shoe });
    const hand = part(bike, new THREE.SphereGeometry(1, 14, 9).scale(.039, .023, .026), trim);
    const thumb = part(hand, new THREE.SphereGeometry(1, 10, 8).scale(.012, .014, .022),
      trim, -side * .023, -.008, -.013);
    thumb.rotation.y = side * .54;
    arms.push({ sleeve: part(bike, models.sleeve, jersey), forearm: part(bike, models.forearm, skin), hand });
  }
  for (const geometry of models.hair) geometry.dispose();
  for (const geometry of [models.torso, models.hood, models.hand, models.longSleeve]) geometry.dispose();
  return { upperBody, hips, head, headMeshes, helmet, torso, collar, backpack, legs, arms };
}

export function makeRideBike(sampleRoad = () => 0) {
  const root = new THREE.Group();
  const bike = new THREE.Group();
  const rider = new THREE.Group();
  root.add(bike, rider);
  bike.rotation.order = 'XZY';
  rider.rotation.order = 'XZY';
  root.visible = false;
  const shadowGeometry = new THREE.PlaneGeometry(.19, .31).rotateX(-Math.PI / 2);
  const shadowMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec2 shadowUv;
      void main() {
        shadowUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec2 shadowUv;
      void main() {
        float falloff = 1.0 - smoothstep(.04, .5, length(shadowUv - .5));
        gl_FragColor = vec4(.01, .013, .018, falloff * .44);
      }`,
  });
  const frontShadow = new THREE.Mesh(shadowGeometry, shadowMaterial);
  const backShadow = new THREE.Mesh(shadowGeometry, shadowMaterial);
  root.add(frontShadow, backShadow);
  const { frontWheel, backWheel, fork, crank, pedals, gripCenters } = makeBicycle(bike);
  const { upperBody, hips, head, headMeshes, helmet, torso, collar, backpack, legs, arms } = makeRider(rider);
  let human;
  const headPose = new THREE.Quaternion();
  function useHumanoid() {
    if (human) return;
    human = makeHumanoid('cyclist', true);
    if (!human) return;
    rider.add(human.group);
    human.group.add(helmet);
    torso.visible = collar.visible = backpack.visible = false;
    for (const mesh of headMeshes) mesh.visible = false;
  }
  const joint = new THREE.Vector3();
  const hip = new THREE.Vector3();
  const shoulder = new THREE.Vector3();
  const ankle = new THREE.Vector3();
  const wrist = new THREE.Vector3();
  const signalHand = new THREE.Vector3();
  const kneeBend = vector(0, 0, -1);
  const elbowBend = vector(0, -1, .14);
  const footOffset = vector(0, .073, .041);
  const rotatedFootOffset = new THREE.Vector3();
  const crankAxis = vector(1, 0, 0);
  const rollAxis = vector(0, 0, 1);
  const frontCenter = new THREE.Vector3();
  const backCenter = new THREE.Vector3();
  const frontPatch = new THREE.Vector3();
  const backPatch = new THREE.Vector3();
  const rearContact = new THREE.Vector3();
  const terrain = makeBikeTerrainResponse();
  const hop = makeBikeHop();
  const footOnRoad = new THREE.Vector3();
  const restingGrip = new THREE.Vector3();
  const mountHip = new THREE.Vector3();
  const legBend = new THREE.Vector3();
  const handOrientation = new THREE.Quaternion();
  const riderInverse = new THREE.Quaternion();
  const shoeOnRoad = new THREE.Quaternion();
  const frontAxle = new THREE.Vector3();
  const backAxle = new THREE.Vector3();
  const footRotation = new THREE.Euler();
  let phase = Math.PI / 2;
  let cadence = 0;
  let faceTime = 0;
  let lean = 0;
  let mountCrankStart;
  let hopCrank;

  const upright = { side: -1, foot: 0, bikeFall: 0, bodyFall: 0 };

  function step({ x, z, heading, speed, distance, turnRate, steer, rearLock = 0, pedaling, chase,
    recovery = upright, stance, glance = 0, shoulderCheck = 0, signal = 0,
    hopHeld = false, hopPressed = false, hopReleased = false, hopAllowed = true }, dt) {
    const { side: fallSide, foot, bikeFall, bodyFall, remountTime } = recovery;
    const mounting = remountTime !== undefined;
    const { lerp, smoothstep } = THREE.MathUtils;
    const mountWeight = mounting
      ? smoothstep(remountTime, .07, .67) * (1 - smoothstep(remountTime, 2.73, 3.02)) : 0;
    const grasp = mounting ? smoothstep(remountTime, .34, .74) : 1 - bodyFall;
    const moving = Math.abs(speed);
    const restingFoot = stance?.plant ?? 0;
    const pushShift = stance?.shift ?? 0;
    const legSupport = Math.max(foot, restingFoot);
    const restingOnRoad = bikeFall > .08 || bodyFall > .08 || mounting;
    if (restingOnRoad) hop.reset();
    hop.prepare({ held: hopHeld, pressed: hopPressed, released: hopReleased,
      ready: hopAllowed && !restingOnRoad && speed > 1.8 && legSupport < .08 }, dt);
    if (hop.active) {
      hopCrank ??= Math.round((phase - Math.PI / 2) / Math.PI) * Math.PI + Math.PI / 2;
      phase = damp(phase, hopCrank, 32, dt);
      shoulderCheck = signal = 0;
    } else {
      hopCrank = undefined;
    }
    lean = damp(lean, -clamp(Math.atan(speed * turnRate / 9.81) * .65, -.43, .43) - startFoot * restingFoot * .083, 8, dt);
    cadence = damp(cadence, pedaling && !hop.active ? clamp(.37 + moving * .107, .37, 1.62) * (1 - legSupport) : 0, 6.6, dt);
    if (!hop.active) phase = (phase + cadence * dt * 2 * Math.PI) % (Math.PI * 2);
    if (restingFoot > .01 && !hop.active) {
      const ready = 1.02 + (startFoot > 0 ? Math.PI : 0) - phase;
      phase += Math.atan2(Math.sin(ready), Math.cos(ready)) * (1 - Math.exp(-9 * restingFoot * dt));
    }
    if (mounting) {
      mountCrankStart ??= phase;
      const target = Math.PI / 2 - mountCrankStart;
      const angle = Math.atan2(Math.sin(target), Math.cos(target));
      phase = mountCrankStart + angle * smoothstep(remountTime, 1.50, 2.42);
    } else {
      mountCrankStart = undefined;
    }
    root.rotation.y = -heading;
    fork.rotation.y = -steer;
    fork.updateMatrix();
    const bikeRoll = THREE.MathUtils.lerp(lean, -fallSide * 1.39, bikeFall);
    frontCenter.copy(frontWheel.position).applyMatrix4(fork.matrix).applyAxisAngle(rollAxis, bikeRoll);
    backCenter.copy(backWheel.position).applyAxisAngle(rollAxis, bikeRoll);
    frontAxle.set(Math.cos(steer), 0, Math.sin(steer)).applyAxisAngle(rollAxis, bikeRoll);
    backAxle.copy(crankAxis).applyAxisAngle(rollAxis, bikeRoll);
    const cos = Math.cos(heading), sin = Math.sin(heading);
    const roadAt = point => sampleRoad(x + point.x * cos - point.z * sin, z + point.x * sin + point.z * cos);
    function wheelGround(patch, axle) {
      const horizontal = Math.hypot(axle.x, axle.z) || 1;
      const dx = (-axle.z * cos - axle.x * sin) / horizontal;
      const dz = (-axle.z * sin + axle.x * cos) / horizontal;
      return bikeTireHeight(sampleRoad, x + patch.x * cos - patch.z * sin,
        z + patch.x * sin + patch.z * cos, dx, dz, wheelRadius);
    }
    tireContact(frontPatch, frontCenter, frontAxle);
    tireContact(backPatch, backCenter, backAxle);
    const roadUnderRider = roadHeight + sampleRoad(x, z);
    const frontGround = restingOnRoad ? roadUnderRider - roadHeight : wheelGround(frontPatch, frontAxle);
    const backGround = restingOnRoad ? roadUnderRider - roadHeight : wheelGround(backPatch, backAxle);
    const roadPitch = Math.atan((frontPatch.y - backPatch.y - frontGround + backGround) /
      (frontPatch.z - backPatch.z));
    const supportHeight = roadHeight + .001 + (frontGround - frontPatch.y + backGround - backPatch.y) * .5;
    const hopPose = hop.step(dt, supportHeight);
    const pitch = roadPitch * (hopPose.height === undefined ? 1 : 0) + hopPose.pitch;
    for (const vector of [frontCenter, backCenter, frontAxle, backAxle]) vector.applyAxisAngle(crankAxis, pitch);
    bike.rotation.set(pitch, 0, bikeRoll);
    tireContact(frontPatch, frontCenter, frontAxle);
    tireContact(backPatch, backCenter, backAxle);
    const frontSupport = restingOnRoad ? frontGround : wheelGround(frontPatch, frontAxle);
    const backSupport = restingOnRoad ? backGround : wheelGround(backPatch, backAxle);
    const frontBase = roadHeight + .001 + frontSupport - frontPatch.y;
    const backBase = roadHeight + .001 + backSupport - backPatch.y;
    const groundedHeight = Math.max(frontBase, backBase);
    const inFlight = hopPose.height !== undefined;
    const landing = hopPose.descending && hopPose.height <= groundedHeight
      ? { axle: frontBase >= backBase ? 'front' : 'rear', strength: hop.land() } : undefined;
    let baseHeight = inFlight ? Math.max(hopPose.height, groundedHeight) : groundedHeight;
    if (bikeFall > 0) {
      for (const grip of gripCenters) {
        restingGrip.copy(grip).applyMatrix4(fork.matrix).applyQuaternion(bike.quaternion);
        baseHeight = Math.max(baseHeight, roadHeight + roadAt(restingGrip) + .027 - restingGrip.y);
      }
    }
    root.position.set(x, baseHeight, z);
    frontShadow.position.set(frontPatch.x, streetPaintHeight + .003 + roadAt(frontPatch) - baseHeight, frontPatch.z);
    backShadow.position.set(backPatch.x, streetPaintHeight + .003 + roadAt(backPatch) - baseHeight, backPatch.z);
    rearContact.copy(backShadow.position).applyAxisAngle(up, -heading).add(root.position);
    frontShadow.visible = backShadow.visible = bikeFall < .22;
    rider.position.set(fallSide * .35 * bodyFall,
      (roadUnderRider - baseHeight + .19) * bodyFall, .10 * bodyFall);
    rider.rotation.set(pitch * (1 - bodyFall), 0,
      THREE.MathUtils.lerp(lean, -fallSide * 1.53, bodyFall));
    riderInverse.copy(rider.quaternion).invert();
    const wheelRoll = distance / wheelRadius;
    frontWheel.rotation.x = (frontWheel.rotation.x - wheelRoll) % (2 * Math.PI);
    const rearRoll = wheelRoll * (1 - THREE.MathUtils.smoothstep(rearLock, .08, .77));
    backWheel.rotation.x = (backWheel.rotation.x - rearRoll) % (2 * Math.PI);
    crank.rotation.x = -phase;

    const response = terrain.step(frontSupport, backSupport, restingOnRoad || inFlight ? 0 : distance, speed, dt);
    const absorb = restingOnRoad ? 0 : response.absorption * (1 - legSupport);
    const effort = Math.min(1, cadence / .9);
    hips.position.set(Math.sin(phase) * .018 * effort + fallSide * foot * .075 + startFoot * restingFoot * .055,
      1.012 + Math.cos(phase * 2) * .009 * effort - .13 * legSupport + pushShift * .04 - .10 * absorb
        + .09 * hopPose.stand - .13 * hopPose.tuck,
      .216 - restingFoot * .13 - pushShift * .045 - .035 * absorb - .082 * hopPose.stand + .031 * hopPose.tuck);
    if (mounting) {
      remountHips(remountTime, fallSide, mountHip);
      mountHip.y += roadHeight + roadAt(mountHip) - baseHeight;
      hips.position.lerp(mountHip.sub(rider.position).applyQuaternion(riderInverse), mountWeight);
    }
    upperBody.position.copy(hips.position).add(vector(0, -.016, -.062));
    const crouch = mounting ? 1 - smoothstep(remountTime, .92, 1.56) : 0;
    const turnIn = mounting ? mountWeight * (1 - smoothstep(remountTime, 1.88, 2.54)) : 0;
    const reachAcross = mounting ? lerp(-.38, .30, smoothstep(remountTime, .90, 1.55)) : 0;
    upperBody.rotation.set(-.67 - effort * .06 + legSupport * .19 - pushShift * .22 - .13 * absorb - (.22 * turnIn + .39 * crouch * mountWeight)
        + .08 * hopPose.stand - .17 * hopPose.tuck,
      -fallSide * .28 * turnIn - glance * .14 - shoulderCheck * .24 - signal * .07, -lean * .21 + Math.cos(phase) * .033 * effort + fallSide * reachAcross * turnIn);
    head.rotation.y = Math.PI - glance * 1.15 - shoulderCheck * 1.65;
    upperBody.visible = chase;
    hips.visible = chase && !human;
    upperBody.updateMatrix();
    if (human) {
      human.group.visible = chase;
      if (chase) {
        headPose.copy(upperBody.quaternion).multiply(head.quaternion);
        human.begin(hips.position, upperBody.quaternion, headPose);
        human.face(faceTime += dt, 22);
        human.headgear(helmet, headPose);
      }
    }
    for (let i = 0; i < 2; i++) {
      const side = 2 * i - 1;
      const pedal = pedals[i];
      const leg = legs[i];
      const arm = arms[i];
      const pitch = side * Math.sin(phase - .45) * .20;
      pedal.rotation.x = phase + pitch;
      footRotation.x = pitch;
      ankle.copy(pedal.position).applyAxisAngle(crankAxis, -phase).add(crankCenter);
      ankle.add(rotatedFootOffset.copy(footOffset).applyEuler(footRotation));
      let plant = side === fallSide ? foot : 0;
      const swing = mounting && side !== fallSide
        ? smoothstep(remountTime, 1.63, 1.96) * (1 - smoothstep(remountTime, 2.3, 2.60)) : 0;
      let toe = 0;
      if (mounting) plant = remountFoot(remountTime, fallSide, side, footOnRoad);
      else if (!hop.active && side === startFoot && restingFoot > plant) {
        plant = restingFoot;
        toe = stance.toe;
        const dx = stance.contact.x - x;
        const dz = stance.contact.z - z;
        footOnRoad.set(dx * Math.cos(heading) + dz * Math.sin(heading), .064 + toe * .043,
          dz * Math.cos(heading) - dx * Math.sin(heading));
      } else footOnRoad.set(side * .31, .064, .24);
      if (hop.active) plant = 0;
      footOnRoad.y += roadHeight + roadAt(footOnRoad) - baseHeight;
      footOnRoad.sub(rider.position).applyQuaternion(riderInverse);
      ankle.lerp(footOnRoad, plant);
      ankle.x += side * .09 * bodyFall;
      ankle.z += .17 * bodyFall;
      leg.shoe.rotation.set(pitch, 0, 0);
      shoeOnRoad.setFromAxisAngle(crankAxis, -.45 * swing - .34 * toe).premultiply(riderInverse);
      leg.shoe.quaternion.slerp(shoeOnRoad, plant);
      leg.shoe.position.copy(ankle);
      hip.copy(hips.position).add(vector(side * .094, -.039, 0));
      legBend.copy(kneeBend).lerp(vector(fallSide * .9, .35, .72), swing);
      solveJoint(hip, ankle, .428, .432, legBend, joint);
      fitLimb(leg.thigh, hip, joint);
      fitLimb(leg.shin, joint, ankle);
      leg.thigh.visible = leg.shin.visible = leg.shoe.visible = chase && !human;
      if (human && chase) human.leg(i, hip, joint, ankle, pitch, 0, leg.shoe.quaternion);

      const grip = gripCenters[i];
      arm.hand.position.copy(grip).applyMatrix4(fork.matrix);
      arm.hand.rotation.set(0, -steer + side * .34, 0);
      if (bikeFall || bodyFall || mounting) {
        arm.hand.position.applyQuaternion(bike.quaternion).sub(rider.position).applyQuaternion(riderInverse);
        const reach = side === fallSide ? .18 : .35;
        arm.hand.position.lerp(vector(side * reach, .91, -.31), 1 - grasp);
        handOrientation.copy(arm.hand.quaternion).premultiply(bike.quaternion).premultiply(riderInverse);
        arm.hand.quaternion.slerp(handOrientation, grasp);
      }
      shoulder.set(side * .152, .285, -.015).applyMatrix4(upperBody.matrix);
      const signaling = Math.max(0, side * signal);
      if (signaling > .001) {
        signalHand.copy(shoulder).add(vector(side * .611, -.033, -.071));
        arm.hand.position.lerp(signalHand, signaling);
        arm.hand.rotateY(-side * .42 * signaling);
      }
      wrist.copy(arm.hand.position).add(vector(-side * .02 * signaling, .005, .024));
      elbowBend.x = side * .34;
      solveJoint(shoulder, wrist, .318, .286, elbowBend, joint);
      fitLimb(arm.sleeve, shoulder, joint);
      fitLimb(arm.forearm, joint, wrist);
      arm.sleeve.visible = arm.forearm.visible = arm.hand.visible = !human;
      if (human && chase) human.arm(i, shoulder, joint, wrist, arm.hand.position, grasp * (1 - signaling));
    }
    const terrainRise = response.cameraLift + (inFlight ? baseHeight - groundedHeight : 0)
      + .035 * hopPose.stand - .045 * hopPose.tuck;
    const rise = groundedHeight - roadHeight - (frontSupport + backSupport) * .5 + terrainRise
      + Math.cos(phase * 2) * .014 * effort - restingFoot * .06;
    return { lean, rearContact, rise, terrainRise, impacts: response.impacts, landing };
  }

  function reset() {
    phase = Math.PI / 2;
    cadence = lean = 0;
    mountCrankStart = undefined;
    hopCrank = undefined;
    hop.reset();
    terrain.reset();
    frontWheel.rotation.x = backWheel.rotation.x = 0;
  }
  return { root, step, reset, useHumanoid, hop, wheelbase: rearAxleZ - frontAxleZ };
}
