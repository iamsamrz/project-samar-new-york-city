import * as THREE from 'three';
import { nightLight } from './day-cycle.js';
import { pavementLayer } from './pavement-reflection.js';
import { vehicleBeams } from './street-lighting.js';
import { vehicleModel } from './vehicle-models.js';
import { loadVehicleFiles } from './vehicle-assets.js';
import { roadHeight } from './road-surface.js';
import { suspensionProfiles, updateVehicleSuspension } from './vehicle-suspension.js';
import { frontDoorSpec, makeDoorVehicle } from './vehicle-door-visual.js';

const dummy = new THREE.Object3D();
const wheelSteering = new THREE.Matrix4();
const wheelRolling = new THREE.Matrix4();
const wheelMatrix = new THREE.Matrix4();
const bodyMatrix = new THREE.Matrix4();
const bodyLift = new THREE.Matrix4();
const bodyTilt = new THREE.Matrix4();
const bodyAngles = new THREE.Euler(0, 0, 0, 'ZXY');
const bodyPivotHeight = .58;
const fromBodyPivot = new THREE.Matrix4().makeTranslation(0, -bodyPivotHeight, 0);
const palette = ['#d2d5d5', '#2e465a', '#323438', '#777f8a', '#546254', '#853e37', '#a8a09a'].map(value => new THREE.Color(value));
const taxiPaint = new THREE.Color('#ecb026');
const tail = new THREE.Color('#a53228');
const brake = new THREE.Color('#ff5341');
const indicatorOff = new THREE.Color(.55, .58, .63);
const indicatorOn = new THREE.Color(1, 1, 1);
const fleetSuspension = [suspensionProfiles.sedan, suspensionProfiles.suv, suspensionProfiles.taxi, suspensionProfiles.bmw];
let models;

function vehicleModels() {
  return models ??= [vehicleModel(false), vehicleModel(true), vehicleModel(false, true)];
}

export async function preloadVehicles() {
  const imported = await loadVehicleFiles();
  models = imported.slice(0, 3).map((model, index) => model ?? vehicleModel(index === 1, index === 2));
  if (imported[3]) models.push(imported[3]);
}

function vehicleChoice(seed) {
  const choice = Math.imul(seed ^ (seed >>> 13), 2654435761) >>> 0;
  const variant = choice % 13 === 5 ? 2 : models?.length === 4 && choice % 17 === 6 ? 3 : choice % 5 <= 1 ? 1 : 0;
  return { choice, variant, scale: .975 + seed % 5 * .012 };
}

function parkingSeed(x, z) {
  return Math.abs(Math.round(x * 23 + z * 71));
}

export function vehicleSize(x, z, identity = parkingSeed(x, z)) {
  const { variant, scale } = vehicleChoice(identity);
  const { width, length, wheels } = vehicleModels()[variant];
  const front = wheels.find(wheel => wheel.front)?.pivot;
  const rear = wheels.find(wheel => !wheel.front)?.pivot;
  return { halfWidth: width * scale / 2 + .07, halfLength: length * scale / 2 + .09,
    frontAxle: (front?.z ?? length * .31) * scale, rearAxle: -(rear?.z ?? -length * .31) * scale,
    track: Math.abs(front?.x ?? width * .39) * scale };
}

export function widestVehicleHalfWidth() {
  return Math.max(...vehicleModels().map(model => model.width)) * 1.023 / 2 + .07;
}

export function parkedDoorSpec(x, z) {
  const { variant, scale } = vehicleChoice(parkingSeed(x, z));
  const spec = frontDoorSpec(vehicleModels()[variant]);
  return { hingeX: spec.hingeX * scale, hingeZ: spec.hingeZ * scale, length: spec.length * scale };
}

export function vehicleFootprint({ x, z, yaw }, { halfWidth, halfLength }) {
  return { x, z, dx: Math.sin(yaw), dz: Math.cos(yaw), halfWidth, halfLength };
}

export function vehiclesOverlap(a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  if (dx * dx + dz * dz > (a.halfLength + b.halfLength + a.halfWidth + b.halfWidth) ** 2) return false;

  // Test the forward and lateral axes of both vehicles, including at corners.
  const parallel = Math.abs(a.dx * b.dx + a.dz * b.dz);
  const across = Math.abs(a.dx * b.dz - a.dz * b.dx);
  return Math.abs(dx * a.dx + dz * a.dz) < a.halfLength + b.halfLength * parallel + b.halfWidth * across
    && Math.abs(dx * a.dz - dz * a.dx) < a.halfWidth + b.halfWidth * parallel + b.halfLength * across
    && Math.abs(dx * b.dx + dz * b.dz) < b.halfLength + a.halfLength * parallel + a.halfWidth * across
    && Math.abs(dx * b.dz - dz * b.dx) < b.halfWidth + a.halfWidth * parallel + a.halfLength * across;
}

function instances(scene, geometry, material, limit) {
  const mesh = new THREE.InstancedMesh(geometry, material, limit);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

function finish(mesh, count) {
  mesh.count = count;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

export function makeVehicles(scene, limit, moving = false, sampleRoad) {
  const doubleSide = THREE.DoubleSide;
  const coat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', metalness: .28, roughness: .265,
    clearcoat: .85, clearcoatRoughness: .19, side: doubleSide });
  const front = new THREE.MeshStandardMaterial({ color: '#e7e4db', roughness: .28, emissive: '#fff0c9', emissiveIntensity: 0 });
  const rear = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .34, emissive: '#ff2713', emissiveIntensity: 0 });
  rear.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
      #include <emissivemap_fragment>
      #ifdef USE_INSTANCING_COLOR
        totalEmissiveRadiance += smoothstep(.52, .95, vColor.r) * vec3(.90, .057, .027);
      #endif
    `);
  };
  const indicator = new THREE.MeshStandardMaterial({ color: '#ab541b', roughness: .41 });
  indicator.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
      #include <emissivemap_fragment>
      #ifdef USE_INSTANCING_COLOR
        totalEmissiveRadiance += smoothstep(.66, .95, vColor.r) * vec3(1.35, .32, .018);
      #endif
    `);
  };
  const materials = {
    body: coat,
    windows: new THREE.MeshStandardMaterial({ color: '#3e535e', metalness: .50, roughness: .20, side: doubleSide }),
    trim: new THREE.MeshStandardMaterial({ color: '#232629', roughness: .69, side: doubleSide }),
    tires: new THREE.MeshLambertMaterial({ color: '#222222' }),
    metal: new THREE.MeshStandardMaterial({ color: '#969da1', metalness: .40, roughness: .39 }),
    front, rear,
    interior: new THREE.MeshStandardMaterial({ color: '#353839', roughness: .85, side: doubleSide }),
    amber: new THREE.MeshStandardMaterial({ color: '#ab541b', roughness: .41 }),
    indicatorLeft: indicator, indicatorRight: indicator,

    details: new THREE.MeshLambertMaterial({ color: '#e9dfbf' }),
  };
  const glass = materials.windows.clone();
  glass.color.set('#4a5c67');
  glass.transparent = true;
  glass.opacity = .71;
  glass.depthWrite = false;
  const fleet = vehicleModels().map((model, variant) => {
    const meshes = Object.fromEntries(Object.entries(model.geometry).map(([part, geometry]) => {
      const material = model.materials?.[part] ?? (part === 'windows' && model.source ? glass : materials[part]);
      return [part, instances(scene, geometry, material, limit)];
    }));
    const shadow = meshes.body ?? meshes.surface0;
    if (shadow) shadow.castShadow = true;
    if (meshes.windows) meshes.windows.castShadow = !model.source;
    const wheels = model.wheels.map(wheel => ({
      ...wheel,
      toPivot: new THREE.Matrix4().makeTranslation(wheel.pivot),
      fromPivot: new THREE.Matrix4().makeTranslation(wheel.pivot.clone().negate()),
      parts: wheel.parts.map(part => ({ ...part,
        mesh: instances(scene, part.geometry, part.material ?? materials[part.name], limit),
      })),
    }));
    const wheelbase = Math.abs(wheels.find(wheel => wheel.front)?.pivot.z
      - wheels.find(wheel => !wheel.front)?.pivot.z) || 2.7;
    const trackWidth = Math.abs(wheels.find(wheel => wheel.pivot.x > 0)?.pivot.x
      - wheels.find(wheel => wheel.pivot.x < 0)?.pivot.x) || 1.5;
    return { ...model, meshes, wheels, wheelbase, trackWidth, suspensionProfile: fleetSuspension[variant],
      bodyParts: Object.values(meshes),
      parts: [...Object.values(meshes), ...wheels.flatMap(wheel => wheel.parts.map(part => part.mesh))], count: 0 };
  });

  const shade = instances(scene, new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {},
    vertexShader: `
      varying vec2 contact;
      void main() {
        contact = uv;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 contact;
      void main() {
        float rim = length((contact - 0.5) * 2.0);
        float body = .42 * (1.0 - smoothstep(0.40, 1.0, rim));
        float tire = exp(-abs(abs(contact.x - .5) - .32) * 40.0)
          * exp(-abs(abs(contact.y - .5) - .27) * 25.0);
        gl_FragColor = vec4(0.018, 0.021, 0.029, body + tire * .29);
      }
    `,
  }), limit);
  shade.layers.set(pavementLayer);
  const beams = moving ? vehicleBeams(scene, limit) : undefined;

  function draw(vehicles, dt = 0) {
    const lighting = moving ? nightLight.value : 0;
    front.emissiveIntensity = lighting * .54;
    rear.emissiveIntensity = lighting * .62;
    for (const model of fleet) model.count = 0;
    for (const [i, car] of vehicles.entries()) {
      const [x, z, yaw, identity, braking, signal, travel = 0, turn = 0, curvature = 0,
        suspension, speed = 0, acceleration = 0] = car;
      const { choice, variant, scale } = vehicleChoice(identity ?? parkingSeed(x, z));
      const model = fleet[variant];
      const slot = model.count++;
      dummy.position.set(x, roadHeight + .001, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      bodyMatrix.copy(dummy.matrix);
      if (moving && suspension) {
        updateVehicleSuspension(suspension, model, { x, z, yaw, speed, acceleration, curvature }, scale, dt, sampleRoad);
        bodyAngles.set(suspension.pitch.displacement, 0, suspension.roll.displacement);
        bodyMatrix.multiply(bodyLift.makeTranslation(0, bodyPivotHeight + suspension.bounce.displacement / scale, 0))
          .multiply(bodyTilt.makeRotationFromEuler(bodyAngles)).multiply(fromBodyPivot);
      }
      for (const mesh of model.bodyParts) mesh.setMatrixAt(slot, bodyMatrix);
      for (const [wheelIndex, wheel] of model.wheels.entries()) {
        const lateral = wheel.pivot.x * scale;
        // The inside front wheel steers more sharply and rolls a shorter distance.
        const steer = wheel.front ? THREE.MathUtils.clamp(
          Math.atan2(model.wheelbase * scale * curvature, 1 - lateral * curvature), -.48, .48) : 0;
        const spin = (travel - lateral * turn) / (wheel.radius * scale);
        wheelSteering.makeRotationY(steer);
        wheelRolling.makeRotationX(spin);
        for (const { mesh, roll } of wheel.parts) {
          if (!moving) {
            mesh.setMatrixAt(slot, dummy.matrix);
            continue;
          }
          wheelMatrix.copy(dummy.matrix).multiply(wheel.toPivot).multiply(wheelSteering);
          if (roll) wheelMatrix.multiply(wheelRolling);
          wheelMatrix.multiply(wheel.fromPivot);
          wheelMatrix.elements[13] += suspension?.wheelOffsets[wheelIndex] ?? 0;
          mesh.setMatrixAt(slot, wheelMatrix);
        }
      }
      const paint = model.meshes[model.paintPart] ?? model.meshes.body;
      paint?.setColorAt(slot, variant === 2 ? taxiPaint : palette[(choice >>> 8) % palette.length]);
      model.meshes.rear.setColorAt(slot, moving && braking ? brake : tail);
      model.meshes.indicatorLeft?.setColorAt(slot, moving && signal < 0 ? indicatorOn : indicatorOff);
      model.meshes.indicatorRight?.setColorAt(slot, moving && signal > 0 ? indicatorOn : indicatorOff);

      dummy.position.y = .178;
      dummy.scale.set(model.width * 1.24, 1, model.length * 1.12);
      dummy.updateMatrix();
      shade.setMatrixAt(i, dummy.matrix);
      if (lighting > .012) beams.place(i, x, z, yaw, model.lampSpacing ?? model.width * .329,
        model.lampDepth ?? model.length / 2 - .01, model.lampHeight, bodyMatrix);
    }
    for (const model of fleet) for (const mesh of model.parts) finish(mesh, model.count);
    finish(shade, vehicles.length);
    beams?.update(lighting > .012 ? vehicles.length : 0);
  }
  draw.makeDoorCar = (x, z, yaw, side) => {
    const { choice, variant, scale } = vehicleChoice(parkingSeed(x, z));
    const car = makeDoorVehicle(fleet[variant], side, variant === 2 ? taxiPaint : palette[(choice >>> 8) % palette.length]);
    car.body.position.set(x, roadHeight + .001, z);
    car.body.rotation.y = yaw;
    car.body.scale.setScalar(scale);
    scene.add(car.body);
    return car;
  };
  return draw;
}
