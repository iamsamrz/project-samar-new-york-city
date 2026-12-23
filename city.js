import * as THREE from 'three';
import { cityMaterial } from './materials.js';
import { addFacadePhotos, blockFrontages, landmarkFrontage, photoFrontage, surveyedFrontages } from './facade-photos.js';
import { waterDay, waterSky } from './day-cycle.js';
import { pavementLayer } from './pavement-reflection.js';
import { bikeLanePaintHeight, roadHeight, streetPaintHeight } from './road-surface.js';
import { placeRoadFeature, potholeRing, roadFeatureHeight, roadFeaturePoint } from './road-features.js';
import { bikeLaneInset, bikeLaneWidth, sidewalkWidth, streetLanes } from './street-lanes.js';
import { makeOneWorldObservatory } from './one-world-observatory.js';

const roofShades = ['#91979a', '#626b70', '#767975', '#a49c87', '#6e625a', '#87969c'];
const wallShades = ['#b5aa98', '#955c46', '#8ea2b1', '#baad96', '#adb0a6', '#826e60'];
const curtainWalls = [2, 7, 8];
const stoneLandmarks = new Set([
  '1016278', '1015862', '1036156', '1035381', '1076262', '1087167',
  '3000256', '3029667', '3059183', '2001204', '4112147', '5000063',
]);

function batch(building = false) {
  const vertices = [];
  const colors = [];
  const styles = [];
  return {
    triangle(a, b, c, color, style = 0, width = 0, height = 0, u) {
      vertices.push(...a, ...b, ...c);
      for (let i = 0; i < 3; i++) colors.push(color.r, color.g, color.b);
      if (building) {
        styles.push(style, width, height, u?.[0] ?? 0, style, width, height, u?.[1] ?? 0,
          style, width, height, u?.[2] ?? 0);
      }
    },
    add(scene, unlit = false, surface = '', material) {
      if (vertices.length === 0) return;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      if (surface === 'building') geometry.setAttribute('facadeLayout', new THREE.Float32BufferAttribute(styles, 4));
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, material ?? cityMaterial(unlit, surface));
      mesh.receiveShadow = true;
      if (surface === 'asphalt' || surface === 'sidewalk' || surface === 'road-damage') mesh.layers.set(pavementLayer);
      scene.add(mesh);
      return mesh;
    },
  };
}

function surface(mesh, polygon, height, color, style = 0) {
  const rings = polygon.map(ring => ring.map(([x, z]) => new THREE.Vector2(x, z)));
  const faces = THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1));
  const points = rings.flat().map(({ x, y }) => [x, height, y]);
  for (const [a, b, c] of faces) mesh.triangle(points[c], points[b], points[a], color, style);
}

function ribbon(mesh, ax, az, bx, bz, width, height, color, lateral = 0, hole) {
  const length = Math.hypot(bx - ax, bz - az);
  if (!length) return;
  const dx = (bx - ax) / length;
  const dz = (bz - az) / length;
  const half = width / 2;
  const a = [ax - dz * (half + lateral), height, az + dx * (half + lateral)];
  const b = [bx - dz * (half + lateral), height, bz + dx * (half + lateral)];
  const c = [bx + dz * (half - lateral), height, bz - dx * (half - lateral)];
  const d = [ax + dz * (half - lateral), height, az - dx * (half - lateral)];
  if (hole) {
    surface(mesh, [[a, b, c, d].map(([x, , z]) => [x, z]), hole], height, color);
    return;
  }
  mesh.triangle(a, b, c, color);
  mesh.triangle(a, c, d, color);
}

function potholeMesh(mesh, feature, outline) {
  const rimShade = new THREE.Color('#46433f');
  const bottomShade = new THREE.Color('#211e1c');
  const edge = outline.map(([x, z]) => [x, roadHeight + .001, z]);
  const shade = new THREE.Color();
  let previous = edge;
  for (const factor of [.86, .7, .5, .24]) {
    const ring = potholeRing(feature, factor).map(([x, z]) => {
      const depth = feature.height * (1 - factor ** 4) ** 1.45;
      return [x, roadHeight + depth, z];
    });
    for (let i = 0; i < ring.length; i++) {
      const next = (i + 1) % ring.length;
      shade.copy(bottomShade).lerp(rimShade, factor).multiplyScalar(.86 + (i * 13 % 9) * .037);
      mesh.triangle(previous[i], previous[next], ring[next], shade);
      mesh.triangle(previous[i], ring[next], ring[i], shade);
    }
    previous = ring;
  }
  const center = [feature.x, roadHeight + feature.height, feature.z];
  for (let i = 0; i < previous.length; i++) {
    mesh.triangle(previous[i], previous[(i + 1) % previous.length], center, bottomShade);
  }
}

function speedHumpMesh(mesh, markings, feature, asphalt, paint) {
  const { halfWidth, halfLength } = feature;
  const point = (across, along, lift = .002) => {
    const [x, z] = roadFeaturePoint(feature, across, along);
    return [x, roadHeight + (roadFeatureHeight(feature, across, along) ?? 0) + lift, z];
  };
  const bands = [-halfWidth, -.5 * halfWidth, 0, .5 * halfWidth, halfWidth,
    -halfWidth + .15, -halfWidth + .31, halfWidth - .31, halfWidth - .15].sort((a, b) => a - b);
  const slices = 14;
  for (let i = 0; i < slices; i++) {
    const from = (2 * i / slices - 1) * halfLength;
    const to = (2 * (i + 1) / slices - 1) * halfLength;
    for (let j = 1; j < bands.length; j++) {
      const left = bands[j - 1], right = bands[j];
      mesh.triangle(point(left, from), point(right, from), point(right, to), asphalt);
      mesh.triangle(point(left, from), point(right, to), point(left, to), asphalt);
    }
  }
  for (const side of [-1, 1]) {
    const copies = Math.max(1, Math.floor(halfWidth / .52));
    const spacing = (halfWidth - .26) * 2 / copies;
    for (let i = 0; i < copies; i++) {
      const center = -halfWidth + .26 + spacing * (i + .5);
      const span = Math.min(.27, spacing * .32);
      const apex = side * .13, base = side * .51;
      const stripe = side * .13;
      for (const arm of [-1, 1]) {
        for (let step = 0; step < 4; step++) {
          const t = step / 4, next = (step + 1) / 4;
          const x0 = center + arm * span * t, x1 = center + arm * span * next;
          const z0 = apex + (base - apex) * t, z1 = apex + (base - apex) * next;
          const a = point(x0, z0, .009), b = point(x1, z1, .009);
          const c = point(x1, z1 + stripe, .009), d = point(x0, z0 + stripe, .009);
          markings.triangle(a, b, c, paint);
          markings.triangle(a, c, d, paint);
        }
      }
    }
  }
}

export function makeBase(scene, data, regional = false) {
  const shore = batch();
  const green = batch();
  const pools = batch();
  const landColor = new THREE.Color(regional ? '#859277' : '#8e8f81');
  const parkColor = new THREE.Color('#507342');
  const poolColor = new THREE.Color('#28525a');

  for (const [, polygon] of data.shore) surface(shore, polygon, 0, landColor);
  for (const [, polygon] of data.parks) surface(green, polygon, 0.08, parkColor);
  for (const polygon of data.inland_water) surface(pools, polygon, 0.24, poolColor);
  shore.add(scene);
  green.add(scene, false, 'grass');
  pools.add(scene, true);
}

export function makeBuildings(scene, records, excluded = () => false, regional = false) {
  const buildings = batch(true);
  const photos = new Map();
  const blockPhotos = new Map();
  const palette = roofShades.map((roof, i) => ({
    roof: new THREE.Color(roof),
    wall: new THREE.Color(wallShades[i]),
  }));

  const shade = new THREE.Color();
  const photographedStone = new THREE.Color('#a7a191');
  for (const [roofHeight, polygon, bin] of records) {
    if (excluded(polygon, bin)) continue;
    const height = roofHeight > 0 ? Math.max(2.8, roofHeight) : 7;
    const [x, z] = polygon[0][0];
    const seed = Math.abs(Math.floor(x * 31 + z * 17)) % 12;
    let style = 0;
    if (height > 47 && seed % 3 !== 0) style = curtainWalls[(seed + Math.floor(height / 17)) % curtainWalls.length];
    else if (regional && height < 11 && seed % 4 < 2) style = 6;
    else if (height < 44 && seed < 7) style = 1;
    else if (seed % 3 === 0) style = 3;
    const { roof, wall } = palette[(seed + style) % palette.length];
    const blockFrontage = regional ? undefined : blockFrontages(bin);
    surface(buildings, polygon, height, roof, style);
    for (const ring of polygon) {
      for (let i = 1; i < ring.length; i++) {
        const [ax, az] = ring[i - 1];
        const [bx, bz] = ring[i];
        const wallLength = Math.hypot(bx - ax, bz - az);
        if (wallLength === 0) continue;
        if (blockFrontage) {
          for (const { image, bottom, top, from, to } of blockFrontage(ax, az, bx, bz)) {
            const high = Math.min(top, height);
            if (high <= bottom) continue;
            if (!blockPhotos.has(image)) blockPhotos.set(image, { positions: [], uv: [] });
            const strip = blockPhotos.get(image);
            const v = (high - bottom) / (top - bottom);
            strip.positions.push(ax, bottom, az, bx, high, bz, bx, bottom, bz,
              ax, bottom, az, ax, high, az, bx, high, bz);
            strip.uv.push(from, 0, to, v, to, 0, from, 0, from, v, to, v);
          }
        }
        const photo = photoFrontage(bin, ax, az, bx, bz);
        shade.copy(photo ? photographedStone : wall).multiplyScalar(0.84 + 0.16 * Math.abs(bx - ax) / wallLength);
        const addWall = (low, high) => {
          if (high <= low) return;
          const a = [ax, low, az], b = [bx, low, bz], c = [bx, high, bz], d = [ax, high, az];
          buildings.triangle(a, c, b, shade, style, wallLength, height, [0, wallLength, wallLength]);
          buildings.triangle(a, d, c, shade, style, wallLength, height, [0, 0, wallLength]);
        };
        if (!photo || height <= photo.bottom) {
          addWall(0, height);
          continue;
        }
        const { image, bottom, top, from, to } = photo;
        const high = Math.min(top, height);
        addWall(0, bottom);
        addWall(high, height);
        if (!photos.has(image)) photos.set(image, { positions: [], uv: [] });
        const strip = photos.get(image);
        strip.positions.push(ax, bottom, az, bx, high, bz, bx, bottom, bz,
          ax, bottom, az, ax, high, az, bx, high, bz);
        const v = (high - bottom) / (top - bottom);
        strip.uv.push(from, 0, to, v, to, 0, from, 0, from, v, to, v);
      }
    }
  }
  addFacadePhotos(scene, photos);
  addFacadePhotos(scene, blockPhotos, true);
  return buildings.add(scene, false, 'building');
}

export function makeLandmarkModels(scene, models, surveyed = false) {
  const geometry = batch(true);
  const observatoryTower = batch(true);
  const observationGlass = batch();
  const photos = new Map();
  const bounds = [];
  for (const [bin, faces] of Object.entries(models)) {
    const statue = bin === '1000002';
    const landmarkBin = Number(bin);
    const modernSurvey = landmarkBin >= 1080000 && landmarkBin < 1100000 && !stoneLandmarks.has(bin);
    const glassTower = modernSurvey || bin === '1088469' || bin === '1088961';
    const style = statue ? 5 : bin === '1016278' ? 4 : glassTower ? curtainWalls[landmarkBin % curtainWalls.length] : 3;
    const pedestalHeight = statue ? 46.93 : 0;
    const roof = new THREE.Color(statue ? '#73ad92' : glassTower ? '#8b9eaa' : roofShades[landmarkBin % roofShades.length]);
    const wall = new THREE.Color(statue ? '#538673' : glassTower ? '#829fb4'
      : stoneLandmarks.has(bin) ? '#b1a594' : wallShades[landmarkBin % wallShades.length]);
    const podium = new THREE.Color('#8d9295');
    const steel = new THREE.Color('#cbd4d8');
    const windscreen = new THREE.Color('#aac4d3');
    const copper = new THREE.Color('#b47a4d');
    const stairTread = new THREE.Color('#373a3c');
    const surfaceColors = [wall, roof, wall, podium, steel, windscreen, copper, stairTread];
    const box = new THREE.Box3();
    for (const [kind, rings] of faces) {
      const outer = rings[0];
      const normal = [0, 0, 0];
      for (let i = 0; i < outer.length; i++) {
        const a = outer[i];
        const b = outer[(i + 1) % outer.length];
        normal[0] += (a[1] - b[1]) * (a[2] + b[2]);
        normal[1] += (a[2] - b[2]) * (a[0] + b[0]);
        normal[2] += (a[0] - b[0]) * (a[1] + b[1]);
      }
      const drop = normal.reduce((best, value, i) => Math.abs(value) > Math.abs(normal[best]) ? i : best, 0);
      const axes = [0, 1, 2].filter(axis => axis !== drop);
      const projected = rings.map(ring => ring.map(pt => new THREE.Vector2(pt[axes[0]], pt[axes[1]])));
      const points = rings.flat().map(([x, z, y]) => {
        box.expandByPoint(new THREE.Vector3(x, y, z));
        return [x, y + pedestalHeight, z];
      });
      const photo = !surveyed && drop !== 2 && kind !== 1 ? landmarkFrontage(bin, outer) : undefined;
      const overlays = surveyed && kind === 0 && drop !== 2 ? [...surveyedFrontages(bin, outer)] : photo ? [photo] : [];
      const faces = THREE.ShapeUtils.triangulateShape(projected[0], projected.slice(1));
      const color = surfaceColors[kind];
      const faceStyle = kind === 4 || kind >= 6 ? 5 : kind === 3 ? 3 : style;
      for (const [a, b, c] of faces) {
        const mesh = kind === 5 ? observationGlass : bin === '1088469' ? observatoryTower : geometry;
        mesh.triangle(points[a], points[b], points[c], color, faceStyle);
        if (!overlays.length) continue;
        const triangle = [points[a], points[b], points[c]];
        for (const { image, at, bottom, top } of overlays) {
          if (triangle.every(([, y]) => y < bottom) || triangle.every(([, y]) => y > top)) continue;
          if (!photos.has(image)) photos.set(image, { positions: [], uv: [] });
          const strip = photos.get(image);
          for (const [x, y, z] of triangle) {
            strip.positions.push(x, y, z);
            strip.uv.push(at(x, z), (y - bottom) / (top - bottom));
          }
        }
      }
    }
    if (!box.isEmpty()) {
      if (statue) {
        const center = box.getCenter(new THREE.Vector3());
        const stone = new THREE.MeshLambertMaterial({ color: '#9b8d7c' });
        const steps = [
          [34, 34, 7], [29, 29, 10], [23, 23, 6], [18, 18, 20], [20, 20, 3.93],
        ];
        let level = 0;
        for (const [width, depth, height] of steps) {
          const slab = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), stone);
          slab.position.set(center.x, level + height / 2, center.z);
          slab.rotation.y = -0.31;
          scene.add(slab);
          level += height;
        }
        box.min.x = center.x - 18;
        box.max.x = center.x + 18;
        box.min.z = center.z - 18;
        box.max.z = center.z + 18;
      }
      bounds.push(box);
    }
  }
  const landmarks = geometry.add(scene, false, 'building');
  if (landmarks) landmarks.castShadow = true;
  const tower = observatoryTower.add(scene, false, 'building');
  if (tower) tower.castShadow = true;
  const visitObservatory = tower ? makeOneWorldObservatory(scene, tower) : () => {};
  observationGlass.add(scene, false, '', new THREE.MeshStandardMaterial({
    color: '#c2dce6', opacity: .27, transparent: true, depthWrite: false,
    roughness: .15, side: THREE.DoubleSide,
  }));
  addFacadePhotos(scene, photos, true);
  return {
    visitObservatory,
    exclude(polygon, bin) {
      if (bin !== undefined) return bin in models;
      let west = Infinity, east = -Infinity, north = Infinity, south = -Infinity;
      for (const [x, z] of polygon[0]) {
        west = Math.min(west, x);
        east = Math.max(east, x);
        north = Math.min(north, z);
        south = Math.max(south, z);
      }
      const area = (east - west) * (south - north);
      return area > 0 && bounds.some(box => {
        const width = Math.max(0, Math.min(east, box.max.x) - Math.max(west, box.min.x));
        const depth = Math.max(0, Math.min(south, box.max.z) - Math.max(north, box.min.z));
        const boxArea = (box.max.x - box.min.x) * (box.max.z - box.min.z);
        return width * depth >= 0.7 * Math.max(boxArea, area);
      });
    },
  };
}

export function makeDistrict(scene, data) {
  const roads = batch();
  const walks = batch();
  const lines = batch();
  const damage = batch();
  const segments = [];
  const roadFeatures = [];
  const asphalt = new THREE.Color('#515258');
  const sidewalk = new THREE.Color('#aaa39a');
  const paint = new THREE.Color('#e0dbcc');
  const yellow = new THREE.Color('#e1b544');
  const curb = new THREE.Color('#b0a89c');
  const bikeColor = new THREE.Color('#426f54');
  const trail = new THREE.Color('#818776');
  for (const [name, width, kind, lanes, bike, points, direction] of data.streets) {
    const layout = streetLanes(width, lanes, bike, kind, direction);
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1];
      const [bx, bz] = points[i];
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 0.1) continue;
      const segment = { name, width, kind, lanes, bike, direction, layout, ax, az, bx, bz, length };
      const feature = placeRoadFeature(segment);
      const hole = feature?.kind === 'pothole' ? potholeRing(feature) : undefined;
      if (feature) {
        segment.roadFeature = feature;
        roadFeatures.push(feature);
        if (hole) potholeMesh(damage, feature, hole);
        else speedHumpMesh(roads, lines, feature, asphalt, yellow);
      }
      if (kind === 1) {
        ribbon(walks, ax, az, bx, bz, width + sidewalkWidth(width) * 2, 0.12, sidewalk, 0, hole);
        for (const side of [-1, 1]) {
          ribbon(walks, ax, az, bx, bz, 0.24, 0.13, curb, side * (width / 2 + 0.08));
        }
      }
      ribbon(roads, ax, az, bx, bz, width, roadHeight, kind === 1 || lanes > 0 ? asphalt : trail, 0, hole);
      const ux = (bx - ax) / length;
      const uz = (bz - az) / length;
      for (const { offset, dividesTraffic } of layout.markings) {
        for (let start = 4; start < length - 4; start += 9) {
          const end = Math.min(start + 3.4, length - 4);
          ribbon(lines, ax + ux * start, az + uz * start, ax + ux * end, az + uz * end, 0.14, streetPaintHeight,
            kind === 1 && dividesTraffic && width > 10 ? yellow : paint, offset);
        }
      }
      if (layout.bikeLane !== null && length > 6) {
        const inset = bikeLaneInset(length);
        const fromX = ax + inset * ux;
        const fromZ = az + inset * uz;
        const toX = bx - inset * ux;
        const toZ = bz - inset * uz;
        ribbon(lines, fromX, fromZ, toX, toZ, bikeLaneWidth, bikeLanePaintHeight, bikeColor, layout.bikeLane);
        ribbon(lines, fromX, fromZ, toX, toZ, 0.11, streetPaintHeight, paint, layout.bikeLane - .75);
      }
      segments.push(segment);
    }
  }
  walks.add(scene, false, 'sidewalk');
  roads.add(scene, false, 'asphalt');
  damage.add(scene, false, 'road-damage');
  lines.add(scene, false, 'paint');

  const grid = new Map();
  const cell = 60;
  for (const segment of segments) {
    const margin = segment.width / 2 + 4;
    for (let col = Math.floor((Math.min(segment.ax, segment.bx) - margin) / cell);
      col <= Math.floor((Math.max(segment.ax, segment.bx) + margin) / cell); col++) {
      for (let row = Math.floor((Math.min(segment.az, segment.bz) - margin) / cell);
        row <= Math.floor((Math.max(segment.az, segment.bz) + margin) / cell); row++) {
        const key = col + ':' + row;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(segment);
      }
    }
  }

  function nearest(x, z, local = false) {
    const candidates = local ? grid.get(Math.floor(x / cell) + ':' + Math.floor(z / cell)) ?? [] : segments;
    let best = Infinity;
    let match;
    for (const segment of candidates) {
      const dx = segment.bx - segment.ax;
      const dz = segment.bz - segment.az;
      const t = THREE.MathUtils.clamp(((x - segment.ax) * dx + (z - segment.az) * dz) / segment.length ** 2, 0, 1);
      const px = segment.ax + t * dx;
      const pz = segment.az + t * dz;
      const distance = Math.hypot(x - px, z - pz);
      const score = distance - (local ? segment.width / 2 : 0);
      if (score < best) {
        best = score;
        match = { segment, x: px, z: pz, distance };
      }
    }
    return match;
  }
  function streetsInRange(x, z, radius) {
    const nearby = new Set();
    for (let col = Math.floor((x - radius) / cell); col <= Math.floor((x + radius) / cell); col++) {
      for (let row = Math.floor((z - radius) / cell); row <= Math.floor((z + radius) / cell); row++) {
        for (const segment of grid.get(col + ':' + row) ?? []) nearby.add(segment);
      }
    }
    return nearby;
  }
  return { nearest, streetsInRange, roadFeatures };
}

export function addWater(scene) {
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(530000, 350000),
    new THREE.ShaderMaterial({
      uniforms: { waterDay, waterSky },
      vertexShader: `
        varying vec3 world;
        void main() {
          world = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }`,
      fragmentShader: `
        uniform float waterDay;
        uniform vec3 waterSky;
        varying vec3 world;
        void main() {
          float waves = sin(world.x * 0.026 + world.z * 0.14)
            * sin(world.x * 0.013 - world.z * 0.07);
          float haze = smoothstep(500.0, 14000.0, distance(cameraPosition, world));
          vec3 base = mix(vec3(.012,.022,.043), vec3(.17,.28,.37), waterDay);
          base += waves * mix(.003,.012,waterDay);
          gl_FragColor = vec4(mix(base, waterSky, haze * .83), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = -0.6;
  scene.add(water);
}
