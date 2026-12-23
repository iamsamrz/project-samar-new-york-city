import * as THREE from 'three';
import { nightLight } from './day-cycle.js';
import { pavementLayer } from './pavement-reflection.js';

const plane = new THREE.PlaneGeometry(1, 1);
const pavement = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const marker = new THREE.Object3D();

function lightMesh(scene, limit, geometry, color, ground, strength = 1) {
  const shader = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: ground ? THREE.NormalBlending : THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { night: nightLight, lightColor: { value: new THREE.Color(color) }, strength: { value: strength } },
    vertexShader: `
      varying vec2 glowUv;
      void main() {
        glowUv = uv;
        ${ground
          ? 'gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);'
          : 'vec4 eye = modelViewMatrix * instanceMatrix[3]; eye.xy += position.xy * vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz)); gl_Position = projectionMatrix * eye;'}
      }
    `,
    fragmentShader: `
      varying vec2 glowUv;
      uniform float night;
      uniform float strength;
      uniform vec3 lightColor;
      void main() {
        ${ground
          ? `float travel = 1. - glowUv.y;
             float width = .087 + travel * .28;
             float x = (glowUv.x - .5) / width;
             float pencil = exp(-x*x * 2.6);
             float spill = exp(-x*x * .66) * .31;
             float falloff = smoothstep(0.,.09,travel) * pow(1.-travel,1.7);
             float amount = (pencil * .69 + spill) * falloff * .69;`
          : `float r = length((glowUv - .5)*2.);
             float amount = (exp(-r*r*13.)*.44 + exp(-r*r*4.6)*.11) * (1.-smoothstep(.47,1.,r));`}
        gl_FragColor = vec4(lightColor, night * amount * strength);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.InstancedMesh(geometry, shader, limit);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.renderOrder = ground ? 3 : 5;
  if (ground) mesh.layers.set(pavementLayer);
  mesh.visible = false;
  scene.add(mesh);
  return mesh;
}

function move(mesh, i, x, y, z, width, height, length, yaw = 0) {
  marker.position.set(x, y, z);
  marker.rotation.set(0, yaw, 0);
  marker.scale.set(width, height, length);
  marker.updateMatrix();
  mesh.setMatrixAt(i, marker.matrix);
}

function commit(mesh, count) {
  mesh.count = count;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.visible = count > 0 && nightLight.value > 0.012;
}

export function streetLamps(scene, limit) {
  const halos = lightMesh(scene, limit, plane, '#ffd29c', false);
  const bulbGeometry = new THREE.CylinderGeometry(0.278, 0.163, 0.37, 8);
  const bulbMaterial = new THREE.MeshBasicMaterial({ color: '#fff1ce', transparent: true, depthWrite: false });
  const bulbs = new THREE.InstancedMesh(bulbGeometry, bulbMaterial, limit);
  bulbs.frustumCulled = false;
  bulbs.visible = false;
  bulbs.renderOrder = 4;
  scene.add(bulbs);
  const spots = Array.from({ length: 5 }, () => {
    const point = new THREE.PointLight('#ffc081', 0, 24, 2);
    scene.add(point);
    return point;
  });
  let active = [];

  return {
    place(lamps) {
      active = lamps;
      for (const [i, [x, z]] of lamps.entries()) {
        move(halos, i, x, 6.49, z, 2.7, 2.7, 1);
        move(bulbs, i, x, 6.49, z, 1, 1, 1);
      }
      commit(halos, lamps.length);
      commit(bulbs, lamps.length);
    },
    update(x, z) {
      const intensity = nightLight.value;
      halos.visible = bulbs.visible = active.length > 0 && intensity > 0.012;
      bulbMaterial.opacity = intensity;
      if (!halos.visible) {
        for (const light of spots) light.intensity = 0;
        return;
      }
      for (const [i, light] of spots.entries()) {
        const point = active[i];
        if (!point) {
          light.intensity = 0;
          continue;
        }
        const fade = 1 - THREE.MathUtils.smoothstep(Math.hypot(point[0] - x, point[1] - z), 30, 65);
        light.position.set(point[0], 6.5, point[1]);
        light.intensity = 117 * intensity * fade;
      }
    },
  };
}

export function vehicleBeams(scene, limit) {
  // Blend towards a muted road color so overlapping cones cannot add up to white.
  const beams = lightMesh(scene, limit * 2, pavement, '#a99a84', true, .32);
  const halos = lightMesh(scene, limit * 2, plane, '#fff3dd', false, .43);
  const lamp = new THREE.Vector3();
  return {
    place(index, x, z, yaw, lampSpacing, hood, height, bodyMatrix) {
      const dx = Math.sin(yaw);
      const dz = Math.cos(yaw);
      for (const [offset, side] of [-1, 1].entries()) {
        const lateral = side * lampSpacing;
        if (bodyMatrix) lamp.set(lateral, height, hood).applyMatrix4(bodyMatrix);
        else lamp.set(x + dx * hood + dz * lateral, height, z + dz * hood - dx * lateral);
        const slot = index * 2 + offset;
        move(beams, slot, lamp.x + dx * 7.4, .167, lamp.z + dz * 7.4, 5.8, 1, 15, yaw - side * .045);
        move(halos, slot, lamp.x + dx * .093, lamp.y, lamp.z + dz * .093, .37, .26, 1);
      }
    },
    update(count) {
      commit(beams, count * 2);
      commit(halos, count * 2);
    },
  };
}
