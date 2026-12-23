import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three';
import { photoTexture } from './materials.js';
import { nightLight } from './day-cycle.js';
import blockPhotoData from './block-photos.json' with { type: 'json' };

// Surveyed wall endpoints run from the left edge of each rectified photograph to its right edge.
const frontages = new Map([
  [1015583, [
    { image: 'toy-center-23rd', start: [-1298.9, 4213.6], end: [-1235.3, 4248.8], bottom: 3.7, top: 65.0 },
    { image: 'toy-center-fifth', start: [-1235.3, 4248.8], end: [-1215.4, 4212.8], bottom: 4.2, top: 65.0 },
  ]],
  [1015624, [
    { image: '212-fifth-upper', start: [-1174.6, 4054.1], end: [-1139, 4073.2], bottom: 30.4, top: 82.7 },
  ]],
  [1016743, [
    { image: 'appellate-madison', start: [-985.7, 4173.5], end: [-1000.2, 4196.7], bottom: .35, top: 18.65 },
  ]],
  [1011153, [
    { image: 'street-bleecker-shop', start: [-2471.2, 5138.9], end: [-2469.7, 5142.9], bottom: .12, top: 5.55, depth: .45 },
  ]],
  [3066108, [
    { image: 'street-greenpoint-walkup', start: [2018.3, 6167.9], end: [2023.9, 6180.5], bottom: 4.75, top: 19.4, depth: .6 },
  ]],
  [3003583, [
    { image: 'street-columbia-bookshop', start: [-2224.4, 10273.8], end: [-2226.5, 10279.7], bottom: .15, top: 4.25, depth: .5 },
  ]],
  [4007649, [
    { image: 'street-astoria-market', start: [4479.1, 1444.2], end: [4459.1, 1431.8], bottom: .45, top: 5.6, depth: .55 },
  ]],
  [2012126, [
    { image: 'street-madonia-bakery', start: [7305.3, -8271.1], end: [7297.5, -8259], bottom: 1.18, top: 4.6, depth: .55 },
  ]],
  [5000002, [
    { image: 'street-bay-street-shop', start: [-8474.8, 15464], end: [-8470.9, 15485.7], bottom: 1.05, top: 4.8, depth: .5 },
  ]],
]);

const landmarkFrontages = new Map([
  [1035381, [
    { image: 'grand-central-frieze', start: [-216, 3063.95], end: [-202.2, 3071.6], bottom: 32.7, top: 37.4, depth: .62 },
  ]],
  [3000256, [
    { image: 'brooklyn-borough-hall', start: [-1264.1, 9675.3], end: [-1312.7, 9671.6], bottom: 2.3, top: 21.2, depth: 5.6 },
  ]],
  [2001204, [
    { image: 'bronx-borough-courthouse', start: [5502.7, -4756.3], end: [5454.2, -4776.0], bottom: 2.2, top: 30.1 },
  ]],
  [4112147, [
    { image: 'flushing-town-hall-front', start: [12212.2, 1806.9], end: [12227.1, 1800.6], bottom: .7, top: 18.92, depth: .7 },
    { image: 'flushing-town-hall-linden', start: [12201.8, 1782.5], end: [12212.2, 1806.9], bottom: .56, top: 18.92, depth: .8 },
  ]],
  [5000063, [
    { image: 'staten-borough-hall-tower', start: [-8531.4, 15282.7], end: [-8527.8, 15288.7], bottom: 24.1, top: 36.8, depth: .45 },
  ]],
  [5113029, [
    { image: 'snug-harbor-building-c', start: [-10698.5, 15044.3], end: [-10718.6, 15038.5], bottom: 2.5, top: 14.8, depth: .74 },
  ]],
]);

const landmarkViews = new Map([
  ['LP-00266', { angle: -.47, radius: 117, position: [-209, 3067, 27] }],
  ['LP-00147', { angle: 3.08, radius: 108, position: [-1289, 9673, 13] }],
  ['LP-01076', { angle: 2.74, radius: 18.5, position: [5478, -4766, 15] }],
  ['LP-00139', { angle: -.28, radius: 72, position: [12218, 1800, 9] }],
  ['LP-01207', { angle: -.91, radius: 117, position: [-8528, 15285, 18] }],
  ['LP-00024', { angle: 2.87, radius: 81, position: [-10709, 15043, 9] }],
]);

export function photographedLandmark(id) {
  return landmarkViews.get(id);
}

function* matchingFrontages(entries, ax, az, bx, bz, partial) {
  for (const frontage of entries ?? []) {
    const { start: [x, z], end, image, bottom, top, depth = 2.7 } = frontage;
    const dx = end[0] - x;
    const dz = end[1] - z;
    const length = Math.hypot(dx, dz);
    const ux = dx / length;
    const uz = dz / length;
    const cross = (px, pz) => (px - x) * uz - (pz - z) * ux;
    if (Math.max(Math.abs(cross(ax, az)), Math.abs(cross(bx, bz))) > depth) continue;
    const at = (px, pz) => ((px - x) * ux + (pz - z) * uz) / length;
    const from = at(ax, az);
    const to = at(bx, bz);
    const first = Math.min(from, to);
    const last = Math.max(from, to);
    if (partial ? first >= 1 || last <= 0 : first < -.04 || last > 1.04) continue;
    if (Math.abs(from - to) * length < Math.hypot(bx - ax, bz - az) * .86) continue;
    yield { image, bottom, top, from, to, at };
  }
}

function matchFrontage(entries, ax, az, bx, bz, partial) {
  if (entries) return matchingFrontages(entries, ax, az, bx, bz, partial).next().value;
}

export function blockFrontages(bin) {
  const entries = blockPhotoData[bin];
  if (entries) return (ax, az, bx, bz) => matchingFrontages(entries, ax, az, bx, bz, true);
}

export function hasPhotographedFrontage(bin) {
  return frontages.has(Number(bin)) || Boolean(blockPhotoData[bin]?.some(entry => !entry.survey));
}

export function photoFrontage(bin, ax, az, bx, bz) {
  return matchFrontage(frontages.get(Number(bin)), ax, az, bx, bz, false);
}

function wallSpan(ring) {
  let distance = 0;
  let start, end;
  for (let i = 0; i < ring.length; i++) {
    for (let j = i + 1; j < ring.length; j++) {
      const length = Math.hypot(ring[i][0] - ring[j][0], ring[i][1] - ring[j][1]);
      if (length <= distance) continue;
      distance = length;
      start = ring[i];
      end = ring[j];
    }
  }
  if (distance >= .3) return [...start.slice(0, 2), ...end.slice(0, 2)];
}

export function landmarkFrontage(bin, ring) {
  const entries = landmarkFrontages.get(Number(bin));
  const span = entries && wallSpan(ring);
  if (span) return matchFrontage(entries, ...span, true);
}

export function surveyedFrontages(bin, ring) {
  const entries = blockPhotoData[bin];
  const span = entries && wallSpan(ring);
  return span ? matchingFrontages(entries.filter(entry => entry.survey), ...span, true) : [];
}

export function addFacadePhotos(scene, photos, overlay = false) {
  for (const [name, { positions, uv }] of photos) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    geometry.computeVertexNormals();
    const material = new MeshStandardMaterial({ map: photoTexture(name), roughness: .91, side: DoubleSide });
    const featherEdges = overlay && name.startsWith('streets-');
    if (overlay) {
      material.polygonOffset = true;
      material.polygonOffsetFactor = -1;
      material.polygonOffsetUnits = -2;
      if (featherEdges) {
        material.transparent = true;
        material.depthWrite = false;
        material.forceSinglePass = true;
      } else {
        material.alphaTest = .5;
      }
    }
    material.customProgramCacheKey = () => featherEdges ? 'street-photo' : overlay ? 'landmark-photo' : 'building-photo';
    material.onBeforeCompile = shader => {
      shader.uniforms.cityNight = nightLight;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float cityNight;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          ${overlay ? 'if (any(lessThan(vMapUv, vec2(0.0))) || any(greaterThan(vMapUv, vec2(1.0)))) discard;' : ''}
          ${featherEdges ? 'diffuseColor.a *= smoothstep(0.0, 0.075, min(vMapUv.y, 1.0 - vMapUv.y));' : ''}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float photoBlue = diffuseColor.b - max(diffuseColor.r, diffuseColor.g * .94);
          float windowTint = smoothstep(.025,.135,photoBlue) * (1.0-smoothstep(.33,.68,diffuseColor.r));
          float room = fract(sin(dot(floor(vMapUv * vec2(20.0, 13.0)), vec2(21.127, 71.34))) * 31971.0);
          totalEmissiveRadiance += cityNight * diffuseColor.rgb * .10;
          totalEmissiveRadiance += cityNight * windowTint * smoothstep(.67,.83,room) * vec3(.14,.085,.043);`);
    };
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.castShadow = !overlay;
    scene.add(mesh);
  }
}
