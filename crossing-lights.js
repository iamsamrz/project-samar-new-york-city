import * as THREE from 'three';
import { nightLight } from './day-cycle.js';
import { pedestrianSignal, vehicleSignal } from './signal-cycle.js';

const capacity = 85;
const box = new THREE.BoxGeometry();
const pole = new THREE.CylinderGeometry(.38, .61, 1, 7);
const glass = new THREE.SphereGeometry(.099, 9, 7);
const face = new THREE.PlaneGeometry(.315, .315);
const colors = {
  unlit: new THREE.Color('#211e1a'),
  red: new THREE.Color('#ff382c'),
  yellow: new THREE.Color('#ffbf37'),
  green: new THREE.Color('#52f480'),
};
const lenses = ['red', 'yellow', 'green'];

function pedestrianIcon(walk) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#11151a';
  ctx.fillRect(0, 0, 96, 96);
  ctx.fillStyle = ctx.strokeStyle = walk ? '#f3fbff' : '#ff572f';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (walk) {
    ctx.beginPath();
    ctx.arc(51, 21, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 8.5;
    ctx.beginPath();
    ctx.moveTo(48, 34);
    ctx.lineTo(42, 54);
    ctx.lineTo(29, 77);
    ctx.moveTo(43, 52);
    ctx.lineTo(55, 60);
    ctx.lineTo(67, 77);
    ctx.moveTo(48, 35);
    ctx.lineTo(37, 43);
    ctx.lineTo(28, 52);
    ctx.moveTo(49, 36);
    ctx.lineTo(57, 47);
    ctx.lineTo(68, 47);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.roundRect(33, 41, 37, 29, 9);
    ctx.fill();
    ctx.lineWidth = 6;
    for (const [x, y] of [[36, 30], [45, 24], [54, 20], [63, 26]]) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, 54);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(37, 62);
    ctx.lineTo(25, 48);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function makeCrossingLights(scene) {
  const pivot = new THREE.Object3D();
  const standard = color => new THREE.MeshLambertMaterial({ color });
  const indicator = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
  const walkMaterial = new THREE.MeshBasicMaterial({ map: pedestrianIcon(true), toneMapped: false });
  const waitMaterial = new THREE.MeshBasicMaterial({ map: pedestrianIcon(false), toneMapped: false });
  const darkMaterial = new THREE.MeshBasicMaterial({ color: '#11151a', toneMapped: false });

  function instanced(geometry, material, limit = capacity) {
    const mesh = new THREE.InstancedMesh(geometry, material, limit);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  }

  const posts = instanced(pole, standard('#45494b'), capacity * 2);
  const arms = instanced(box, standard('#5d605f'));
  const signalHeads = instanced(box, standard('#a9782a'));
  const signalFaces = instanced(box, standard('#242823'));
  const bulbs = instanced(glass, indicator, capacity * 3);
  const walkBoxes = instanced(box, standard('#444642'), capacity * 2);
  const walkFaces = instanced(face, walkMaterial, capacity * 2);
  const waitFaces = instanced(face, waitMaterial, capacity * 2);
  const darkFaces = instanced(face, darkMaterial, capacity * 2);
  let placed = [];
  let previousTick = -1;

  function position(target, i, x, y, z, sx, sy, sz, yaw = 0) {
    pivot.position.set(x, y, z);
    pivot.rotation.set(0, yaw, 0);
    pivot.scale.set(sx, sy, sz);
    pivot.updateMatrix();
    target.setMatrixAt(i, pivot.matrix);
  }

  function commit(target, count) {
    target.count = count;
    target.instanceMatrix.needsUpdate = true;
  }

  return {
    place(approaches) {
      placed = approaches;
      previousTick = -1;
      for (const [i, approach] of approaches.entries()) {
        const { x, z, dx, dz, width, offset } = approach;
        const px = -dz;
        const pz = dx;
        const curb = width / 2 + .88;
        const poleX = x + dx * (offset - .57) + px * curb;
        const poleZ = z + dz * (offset - .57) + pz * curb;
        const yaw = Math.atan2(dx, dz);
        const armLength = 1.8;
        const headX = poleX - px * armLength;
        const headZ = poleZ - pz * armLength;
        position(posts, i * 2, poleX, 2.61, poleZ, .24, 5.22, .24);
        position(posts, i * 2 + 1, x + dx * offset - px * curb, 1.44, z + dz * offset - pz * curb, .15, 2.88, .15);
        position(arms, i, poleX - px * armLength / 2, 5.08, poleZ - pz * armLength / 2, armLength, .10, .12, yaw);
        position(signalHeads, i, headX, 4.67, headZ, .31, .85, .25, yaw);
        const faceX = headX + dx * .129;
        const faceZ = headZ + dz * .129;
        position(signalFaces, i, faceX, 4.67, faceZ, .25, .74, .046, yaw);
        for (let lens = 0; lens < 3; lens++) {
          position(bulbs, i * 3 + lens, faceX + dx * .043, 4.92 - lens * .251,
            faceZ + dz * .043, 1, 1, .53, yaw);
        }

        for (const [k, side] of [1, -1].entries()) {
          const along = offset - (side > 0 ? .22 : 0);
          const wx = x + dx * along + px * curb * side;
          const wz = z + dz * along + pz * curb * side;
          const walkYaw = Math.atan2(-px * side, -pz * side);
          position(walkBoxes, i * 2 + k, wx, 2.62, wz, .37, .39, .20, walkYaw);
        }
      }
      for (const mesh of [arms, signalHeads, signalFaces]) commit(mesh, placed.length);
      commit(posts, placed.length * 2);
      commit(walkBoxes, placed.length * 2);
      commit(bulbs, placed.length * 3);
    },

    update(seconds) {
      const tick = Math.floor(seconds * 10);
      if (tick === previousTick) return;
      previousTick = tick;
      const quantities = { walk: 0, wait: 0, dark: 0 };

      for (const [i, approach] of placed.entries()) {
        const aspect = vehicleSignal(approach, seconds);
        lenses.forEach((color, index) => bulbs.setColorAt(i * 3 + index, colors[color === aspect ? color : 'unlit']));

        const stage = pedestrianSignal(approach, seconds);
        const mode = stage === 'walk' ? 'walk' : stage === 'clearance' && Math.floor(seconds * 2) % 2 ? 'dark' : 'wait';
        const output = mode === 'walk' ? walkFaces : mode === 'wait' ? waitFaces : darkFaces;
        const { x, z, dx, dz, width, offset } = approach;
        const px = -dz;
        const pz = dx;
        const curb = width / 2 + .88 - .104;
        for (const side of [1, -1]) {
          const along = offset - (side > 0 ? .22 : 0);
          const wx = x + dx * along + px * curb * side;
          const wz = z + dz * along + pz * curb * side;
          position(output, quantities[mode]++, wx, 2.62, wz, 1, 1, 1, Math.atan2(-px * side, -pz * side));
        }
      }

      if (bulbs.instanceColor) bulbs.instanceColor.needsUpdate = true;
      commit(walkFaces, quantities.walk);
      commit(waitFaces, quantities.wait);
      commit(darkFaces, quantities.dark);
      walkMaterial.color.setScalar(.88 + nightLight.value * .12);
      waitMaterial.color.setScalar(.90 + nightLight.value * .10);
    },
  };
}
