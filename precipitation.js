import * as THREE from 'three';
import { weather } from './weather-state.js';
import { nightLight } from './day-cycle.js';

export function makeRain(scene) {
  const dropCount = 2800;
  const seeds = new Float32Array(dropCount * 6);
  const ends = new Float32Array(dropCount * 2);
  for (let i = 0; i < dropCount; i++) {
    const x = Math.random();
    const y = Math.random();
    const z = Math.random();
    seeds.set([x, y, z, x, y, z], i * 6);
    ends[i * 2 + 1] = 1;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  geometry.setAttribute('tip', new THREE.BufferAttribute(ends, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { time: weather.seconds, rain: weather.rain, night: nightLight },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute float tip;
      uniform float time;
      varying float lineFade;
      varying float lineTip;
      void main() {
        vec3 volume = vec3(55., 37., 55.);
        vec3 wind = vec3(-3.6, -15.8 - position.z * 4.1, -1.7);
        vec3 base = position * volume + wind * time;
        vec3 centered = mod(base - cameraPosition + volume * .5, volume) - volume * .5;
        vec3 at = centered + cameraPosition;
        float size = .36 + position.z * .57;
        at += normalize(wind) * size * tip;
        float distanceToCamera = length(centered);
        lineFade = smoothstep(.65, 2.25, distanceToCamera)
          * (1. - smoothstep(18., 33., distanceToCamera)) * smoothstep(.19, .88, at.y);
        lineFade *= .42 + position.y * .58;
        lineTip = tip;
        gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.);
      }
    `,
    fragmentShader: `
      uniform float rain;
      uniform float night;
      varying float lineFade;
      varying float lineTip;
      void main() {
        float alpha = lineFade * rain * mix(.09, .41, lineTip) * mix(1., .81, night);
        vec3 tint = mix(vec3(.70,.79,.84), vec3(.37,.49,.65), night);
        gl_FragColor = vec4(tint, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const drops = new THREE.LineSegments(geometry, material);
  drops.frustumCulled = false;
  drops.renderOrder = 7;
  drops.visible = false;
  scene.add(drops);
  return drops;
}
