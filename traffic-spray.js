import * as THREE from 'three';
import { pavementLayer } from './pavement-reflection.js';
import { roadHeight } from './road-surface.js';
import { weather } from './weather-state.js';

const carsInRange = 8;
const particlesPerWheel = 14;
const capacity = carsInRange * 2 * particlesPerWheel;

export function makeTrafficSpray(scene) {
  const geometry = new THREE.BufferGeometry();
  const origins = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const motion = new THREE.BufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const seeds = new Float32Array(capacity * 2);
  for (let i = 0; i < capacity; i++) {
    seeds[i * 2] = ((i * 127) % 257) / 257;
    seeds[i * 2 + 1] = ((i * 71 + 19) % 251) / 251;
  }
  geometry.setAttribute('position', origins);
  geometry.setAttribute('motion', motion);
  geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 2));
  const mist = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms: { time: weather.seconds, wet: weather.wet },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float time;
      uniform float wet;
      attribute vec4 motion;
      attribute vec2 seed;
      varying float opacity;
      void main() {
        float age = fract(time * mix(1.65, 2.55, seed.y) + seed.x);
        vec2 forward = motion.xy;
        vec2 outside = vec2(forward.y, -forward.x) * motion.w;
        vec3 point = position;
        point.xz -= forward * motion.z * age * .31;
        point.xz += outside * age * mix(.08, .66, seed.y);
        point.y += sin(age * 3.14159) * mix(.06, .34, seed.y) * (motion.z / 8.);
        vec4 eye = modelViewMatrix * vec4(point, 1.);
        gl_Position = projectionMatrix * eye;
        gl_PointSize = clamp((17. + 38. * age) * mix(.61, 1.35, seed.y) / max(.65, -eye.z), 1., 21.);
        opacity = wet * smoothstep(2.5, 8., motion.z) * smoothstep(0., .13, age)
          * (1. - smoothstep(.38, 1., age)) * smoothstep(0., 4., -eye.z) * .26;
      }
    `,
    fragmentShader: `
      varying float opacity;
      void main() {
        float edge = length(gl_PointCoord - .5);
        gl_FragColor = vec4(.76, .82, .87, opacity * (1. - smoothstep(.05, .5, edge)));
      }
    `,
  }));
  mist.name = 'Traffic tire spray';
  mist.frustumCulled = false;
  mist.layers.set(pavementLayer);
  mist.renderOrder = 5;
  mist.visible = false;
  scene.add(mist);

  return (cars, x, z, enabled) => {
    mist.visible = false;
    if (!enabled || weather.wet.value < .24) return;
    const nearby = cars.filter(car => car.size && car.speed > 2.5)
      .map(car => ({ car, distance: (car.x - x) ** 2 + (car.z - z) ** 2 }))
      .filter(item => item.distance < 49 ** 2)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, carsInRange);
    let count = 0;
    for (const { car } of nearby) {
      const { rearAxle, track } = car.size;
      const fx = Math.sin(car.yaw);
      const fz = Math.cos(car.yaw);
      for (const side of [-1, 1]) {
        const px = car.x - fx * rearAxle + fz * track * side;
        const pz = car.z - fz * rearAxle - fx * track * side;
        for (let i = 0; i < particlesPerWheel; i++) {
          origins.setXYZ(count, px, roadHeight + .035, pz);
          motion.setXYZW(count++, fx, fz, car.speed, side);
        }
      }
    }
    if (!count) return;
    geometry.setDrawRange(0, count);
    origins.needsUpdate = motion.needsUpdate = true;
    mist.visible = true;
  };
}
