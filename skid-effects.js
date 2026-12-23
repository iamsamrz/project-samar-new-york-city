import * as THREE from 'three';
import { roadHeight } from './road-surface.js';

const traceCapacity = 240;
const dropCapacity = 128;
const traceLife = 3.4;
const traceLift = .0005;

export function makeSkidEffects(scene) {
  const traceGeometry = new THREE.BufferGeometry();
  const tracePositions = new Float32Array(traceCapacity * 18);
  const traceData = new Float32Array(traceCapacity * 18);
  const positionAttribute = new THREE.BufferAttribute(tracePositions, 3).setUsage(THREE.DynamicDrawUsage);
  const dataAttribute = new THREE.BufferAttribute(traceData, 3).setUsage(THREE.DynamicDrawUsage);
  traceGeometry.setAttribute('position', positionAttribute);
  traceGeometry.setAttribute('trace', dataAttribute);
  const time = { value: 0 };
  const trace = new THREE.Mesh(traceGeometry, new THREE.ShaderMaterial({
    uniforms: { time },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `
      attribute vec3 trace;
      varying vec3 track;
      void main() {
        track = trace;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform float time;
      varying vec3 track;
      void main() {
        float age = time - track.x;
        float fade = 1. - smoothstep(.25, ${traceLife}, age);
        float edge = abs(track.z);
        float feather = 1. - smoothstep(.74, 1., edge);
        vec3 color = mix(vec3(.06,.075,.08), vec3(.56,.68,.72), smoothstep(.40,.69,edge));
        gl_FragColor = vec4(color, fade * feather * track.y * mix(.65,.36,edge));
      }`,
  }));
  trace.name = 'Rear tire skid trail';
  trace.frustumCulled = false;
  trace.renderOrder = 3;
  scene.add(trace);

  const sprayGeometry = new THREE.BufferGeometry();
  const sprayPositions = new Float32Array(dropCapacity * 3);
  const spraySizes = new Float32Array(dropCapacity * 2);
  const sprayPosition = new THREE.BufferAttribute(sprayPositions, 3).setUsage(THREE.DynamicDrawUsage);
  const spraySize = new THREE.BufferAttribute(spraySizes, 2).setUsage(THREE.DynamicDrawUsage);
  sprayGeometry.setAttribute('position', sprayPosition);
  sprayGeometry.setAttribute('drop', spraySize);
  const spray = new THREE.Points(sprayGeometry, new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute vec2 drop;
      varying float opacity;
      void main() {
        vec4 eye = modelViewMatrix * vec4(position, 1.);
        opacity = drop.y;
        gl_PointSize = clamp(86. * drop.x / max(.6, -eye.z), 1., 12.);
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: `
      varying float opacity;
      void main() {
        float edge = length(gl_PointCoord - .5);
        gl_FragColor = vec4(.72, .83, .88, opacity * (1. - smoothstep(.09, .5, edge)));
      }`,
  }));
  spray.name = 'Rear tire skid spray';
  spray.frustumCulled = false;
  spray.renderOrder = 5;
  scene.add(spray);

  const drops = [];
  const previous = new THREE.Vector3();
  let traced = false;
  let traceIndex = 0;
  let traceCount = 0;
  let lastTrace = -Infinity;
  let emission = 0;

  function addTrace(start, end, distance, strength) {
    const halfWidth = .027 + strength * .015;
    const sideX = (end.z - start.z) / distance * halfWidth;
    const sideZ = (start.x - end.x) / distance * halfWidth;
    const offset = traceIndex * 18;
    const startHeight = start.y + traceLift;
    const endHeight = end.y + traceLift;
    tracePositions.set([
      start.x + sideX, startHeight, start.z + sideZ, start.x - sideX, startHeight, start.z - sideZ,
      end.x + sideX, endHeight, end.z + sideZ, end.x + sideX, endHeight, end.z + sideZ,
      start.x - sideX, startHeight, start.z - sideZ, end.x - sideX, endHeight, end.z - sideZ,
    ], offset);
    const now = time.value;
    traceData.set([
      now, strength, 1, now, strength, -1, now, strength, 1,
      now, strength, 1, now, strength, -1, now, strength, -1,
    ], offset);
    traceIndex = (traceIndex + 1) % traceCapacity;
    traceCount = Math.min(traceCount + 1, traceCapacity);
    lastTrace = now;
    traceGeometry.setDrawRange(0, traceCount * 6);
    positionAttribute.needsUpdate = dataAttribute.needsUpdate = true;
  }

  function emit(contact, heading, drift, speed, strength, dt) {
    const forwardX = Math.sin(heading);
    const forwardZ = -Math.cos(heading);
    emission += strength * (55 + speed * 9) * dt;
    const count = Math.floor(emission);
    emission -= count;
    for (let i = 0; i < count && drops.length < dropCapacity; i++) {
      const side = (Math.random() - .5) * 2 + Math.sign(drift) * Math.min(.8, Math.abs(drift) * 4);
      const back = 1 + speed * (.13 + Math.random() * .34);
      drops.push({
        x: contact.x - forwardZ * side * .026,
        y: contact.y + .028 + Math.random() * .055,
        z: contact.z + forwardX * side * .026,
        vx: -forwardX * back - forwardZ * side * 1.2,
        vy: .9 + Math.random() * 1.7,
        vz: -forwardZ * back + forwardX * side * 1.2,
        life: .20 + Math.random() * .26,
        age: 0,
        size: .075 + Math.random() * .095,
      });
    }
  }

  function clear() {
    traced = false;
    traceIndex = traceCount = emission = 0;
    lastTrace = -Infinity;
    drops.length = 0;
    trace.visible = spray.visible = false;
    traceGeometry.setDrawRange(0, 0);
    sprayGeometry.setDrawRange(0, 0);
  }

  function update(contact, { heading, drift, speed, strength }, dt) {
    time.value += dt;
    if (speed > 1.5 && strength > .26) {
      const length = Math.hypot(contact.x - previous.x, contact.z - previous.z);
      if (!traced || length > 1.4) {
        previous.copy(contact);
        traced = true;
      } else if (length >= .10) {
        addTrace(previous, contact, length, strength);
        previous.copy(contact);
      }
      emit(contact, heading, drift, speed, strength, dt);
    } else {
      traced = false;
      emission = 0;
    }

    let count = 0;
    for (const drop of drops) {
      drop.age += dt;
      drop.vy -= dt * 7;
      drop.x += drop.vx * dt;
      drop.y += drop.vy * dt;
      drop.z += drop.vz * dt;
      if (drop.age >= drop.life || drop.y < roadHeight) continue;
      drops[count] = drop;
      sprayPositions.set([drop.x, drop.y, drop.z], count * 3);
      spraySizes.set([drop.size, .68 * (1 - drop.age / drop.life)], count * 2);
      count++;
    }
    drops.length = count;
    sprayGeometry.setDrawRange(0, count);
    sprayPosition.needsUpdate = spraySize.needsUpdate = count > 0;
    spray.visible = count > 0;
    trace.visible = time.value - lastTrace < traceLife;
  }

  clear();
  return { update, clear };
}
