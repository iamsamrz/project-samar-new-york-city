import { streetPaintHeight } from './road-surface.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { makeVehicles, parkedDoorSpec, vehicleFootprint, vehicleSize, vehiclesOverlap, widestVehicleHalfWidth } from './vehicles.js';
import { fetchMapData } from './districts.js';
import { photoTexture } from './materials.js';
import { streetLamps } from './street-lighting.js';
import { makeCrossingLights } from './crossing-lights.js';
import { signalizedCrossings } from './signal-cycle.js';
import { bikeLaneFootprint, parkingFitsStreet } from './street-lanes.js';
import { doorBesideBikeLane, doorShoulderCheck, fitParkingBesideBikeLane, makeParkedDoorEvents,
  openDoorAngle, parkedDriverBellLook, parkedDriverMotion, parkedDriverPedestrian } from './parked-doors.js';

const maxTrees = 1300;
const maxProps = 85;
const dummy = new THREE.Object3D();
const green = new THREE.Color();
const matrix = new THREE.Matrix4();
const cover = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const upright = new THREE.PlaneGeometry(1, 1);
const box = new THREE.BoxGeometry(1, 1, 1);
const trunkShape = new THREE.CylinderGeometry(0.38, 0.61, 1, 6);

function instances(scene, geometry, material, limit) {
  const mesh = new THREE.InstancedMesh(geometry, material, limit);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

function position(mesh, i, x, y, z, sx, sy, sz, rotation = 0, lean = 0) {
  dummy.position.set(x, y, z);
  dummy.rotation.set(lean, rotation, 0, 'YXZ');
  dummy.scale.set(sx, sy, sz);
  dummy.updateMatrix();
  mesh.setMatrixAt(i, dummy.matrix);
}

function commit(mesh, count) {
  mesh.count = count;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

function pointsNear(records, x, z, radius, limit) {
  const max = radius * radius;
  const found = [];
  for (const point of records) {
    const distance = (point[0] - x) ** 2 + (point[1] - z) ** 2;
    if (distance <= max) found.push({ point, distance });
  }
  return found.sort((a, b) => a.distance - b.distance).slice(0, limit).map(row => row.point);
}

function modelMesh(scene, name, size) {
  const loader = new GLTFLoader();
  const source = import.meta.env.BASE_URL + 'materials/' + name + '.glb';
  return loader.loadAsync(source).then(({ scene: asset }) => {
    const bounds = new THREE.Box3().setFromObject(asset);
    const height = bounds.max.y - bounds.min.y;
    const center = bounds.getCenter(new THREE.Vector3());
    const factor = size / height;
    const parts = [];
    asset.updateMatrixWorld(true);
    asset.traverse(object => {
      if (!object.isMesh) return;
      const geometry = object.geometry.clone();
      matrix.copy(object.matrixWorld);
      geometry.applyMatrix4(matrix);
      geometry.translate(-center.x, -bounds.min.y, -center.z);
      geometry.scale(factor, factor, factor);
      parts.push(instances(scene, geometry, object.material, maxProps));
    });
    return parts;
  }).catch(error => {
    console.warn(error);
    return [];
  });
}

export function makeStreetscape(scene, treeIndex, featureIndex, tileSize, city) {
  const canopy = [1, 2].map(n => instances(scene, upright,
    new THREE.MeshLambertMaterial({
      map: photoTexture('canopy-' + n), side: THREE.DoubleSide, alphaTest: 0.38,
    }), maxTrees * 3));
  const trunks = instances(scene, trunkShape, new THREE.MeshLambertMaterial({ color: '#6d5c4c' }), maxTrees);
  for (const crowns of canopy) crowns.castShadow = true;
  const crosswalk = instances(scene, cover, new THREE.MeshLambertMaterial({ color: '#e8e3ce', side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), 1650);
  const trafficSignals = makeCrossingLights(scene);
  const drawParked = makeVehicles(scene, maxProps);
  const movingHalfWidth = widestVehicleHalfWidth();
  const streetLighting = streetLamps(scene, maxProps);
  let lamps = [];
  let hydrants = [];
  let version = 0;
  void modelMesh(scene, 'street_lamp_01', 7.2).then(parts => { lamps = parts; version++; });
  void modelMesh(scene, 'fire_hydrant', 0.69).then(parts => { hydrants = parts; version++; });
  const treeTiles = new Set(treeIndex.tiles);
  const featureTiles = new Set(featureIndex.tiles);
  const loaded = new Map();
  const pending = new Set();
  let stamp;
  let crossings = [];
  let approaches = [];
  let parkedCars = [];
  let parkedFootprints = [];
  let doorCandidates = [];
  let openDoor;
  let doorVisual;
  const updateDoorEvent = makeParkedDoorEvents();

  function request(layer, key) {
    const id = layer + '/' + key;
    if (loaded.has(id) || pending.has(id)) return;
    pending.add(id);
    fetchMapData(id + '.bin').then(data => {
      loaded.set(id, data);
      version++;
      if (loaded.size > 40) loaded.delete(loaded.keys().next().value);
    }).catch(error => console.warn(error)).finally(() => pending.delete(id));
  }

  function drawTrees(trees) {
    const quantities = [0, 0];
    for (const [i, [x, z, diameter]] of trees.entries()) {
      const seed = Math.abs(Math.imul(x, 19349663) ^ Math.imul(z, 73856093));
      const variant = seed % 2;
      const height = Math.min(15.5, 4.2 + Math.sqrt(diameter) * 1.14);
      const width = height * (0.65 + seed % 11 * 0.027);
      const trunk = Math.min(0.73, Math.max(0.14, diameter * 0.019));
      const canopyHeight = height * 0.78;
      position(trunks, i, x, height * 0.28, z, trunk, height * 0.57, trunk);
      const tint = 0.74 + (seed % 13) * 0.023;
      green.setRGB(tint, tint * 1.04, tint * 0.88);
      const rotation = (seed % 180) * Math.PI / 180;
      for (const yaw of [rotation, rotation + Math.PI / 2]) {
        const j = quantities[variant]++;
        position(canopy[variant], j, x, height * 0.68, z, width, canopyHeight, 1, yaw);
        canopy[variant].setColorAt(j, green);
      }
      const j = quantities[variant]++;
      position(canopy[variant], j, x, height * 0.79, z, width * 0.96, canopyHeight * 0.78, 1, rotation, 1.25);
      canopy[variant].setColorAt(j, green);
    }
    commit(trunks, trees.length);
    canopy.forEach((mesh, i) => commit(mesh, quantities[i]));
  }

  function drawPaint(crossings) {
    let i = 0;
    for (const [x, z, dx, dz, width, offset] of crossings) {
      if (i + width >= 1650) break;
      const yaw = Math.atan2(dx, dz);
      for (let shift = -width / 2 + 0.75; shift < width / 2 - 0.35; shift += 1.05) {
        position(crosswalk, i++, x + dx * offset - dz * shift, streetPaintHeight,
          z + dz * offset + dx * shift, 0.50, 1, 2.28, yaw);
      }
      const bar = offset + 2.15;
      position(crosswalk, i++, x + dx * bar + dz * width / 4, streetPaintHeight,
        z + dz * bar - dx * width / 4, width / 2 - 0.25, 1, 0.33, yaw);
    }
    commit(crosswalk, i);
  }

  function placeParkedCars(records, movingCars, bikeLanes) {
    parkedCars = [];
    parkedFootprints = [];
    doorCandidates = [];
    for (const position of records) {
      const [x, z, yaw] = position;
      const street = city.nearest(x, z, true);
      if (!street) continue;
      let car = vehicleFootprint({ x, z, yaw }, vehicleSize(x, z));
      const lane = bikeLaneFootprint(street.segment);
      if (lane && vehiclesOverlap(car, lane)) {
        const relocated = fitParkingBesideBikeLane(car, street.segment, lane, movingHalfWidth);
        if (!relocated) continue;
        car = vehicleFootprint({ x: relocated.x, z: relocated.z, yaw }, vehicleSize(relocated.x, relocated.z));
      }
      if (!parkingFitsStreet(car, street.segment, movingHalfWidth)) continue;
      if (bikeLanes.some(lane => vehiclesOverlap(car, lane))
          || parkedFootprints.some(other => vehiclesOverlap(car, other))
          || movingCars.some(other => vehiclesOverlap(car, other.footprint))) continue;
      parkedCars.push([car.x, car.z, yaw]);
      parkedFootprints.push(car);
      if (lane) {
        const door = doorBesideBikeLane(car, lane, parkedDoorSpec(car.x, car.z));
        if (door?.side === 1) doorCandidates.push({ ...door, yaw });
      }
      if (parkedCars.length === maxProps) break;
    }
  }

  function drawParking(time, rider, repositioned = false) {
    const before = openDoor?.key;
    openDoor = updateDoorEvent(doorCandidates, time, rider);
    if (before !== openDoor?.key) {
      if (doorVisual) {
        scene.remove(doorVisual.body);
        doorVisual.dispose();
      }
      doorVisual = openDoor
        ? drawParked.makeDoorCar(openDoor.car.x, openDoor.car.z, openDoor.yaw, openDoor.side) : undefined;
    }
    if (repositioned || before !== openDoor?.key) {
      drawParked(parkedCars.filter(([x, z]) => x !== openDoor?.car.x || z !== openDoor?.car.z));
    }
    if (openDoor) doorVisual.turn(openDoorAngle(openDoor, time), doorShoulderCheck(openDoor, time),
      parkedDriverMotion(openDoor, time), parkedDriverBellLook(openDoor, time), time);
  }

  return {
    crossings: () => crossings,
    approaches: () => approaches,
    parkedCars: () => parkedCars,
    parkedFootprints: () => parkedFootprints,
    openDoor: () => openDoor,
    ringBell(rider, time) { updateDoorEvent.ringBell(rider, time); },
    exitingDriver: () => doorVisual?.hasDriver ? parkedDriverPedestrian(openDoor) : undefined,
    update(x, z, aerialRadius, time, movingCars, rider) {
      const onBike = aerialRadius === 0;
      const treeRadius = onBike ? 410 : aerialRadius < 3600 ? 850 : 0;
      const propRadius = onBike ? 250 : aerialRadius < 1200 ? 420 : 0;
      const current = [Math.floor(x / 32), Math.floor(z / 32), treeRadius, propRadius, version].join(':');
      if (stamp === current) {
        drawParking(time, rider);
        streetLighting.update(x, z);
        trafficSignals.update(time);
        return;
      }
      stamp = current;
      const range = Math.max(treeRadius, propRadius);
      const trees = [];
      const features = { crossings: [], lamps: [], hydrants: [], parked: [] };
      if (range) {
        for (let u = Math.floor((x - range) / tileSize); u <= Math.floor((x + range) / tileSize); u++) {
          for (let v = Math.floor((z - range) / tileSize); v <= Math.floor((z + range) / tileSize); v++) {
            const key = u + '_' + v;
            if (treeTiles.has(key) && treeRadius) {
              const tile = loaded.get('trees/' + key);
              if (tile) trees.push(...tile);
              else request('trees', key);
            }
            if (featureTiles.has(key) && propRadius) {
              const tile = loaded.get('street-details/' + key);
              if (tile) for (const field of Object.keys(features)) features[field].push(...(tile[field] ?? []));
              else request('street-details', key);
            }
          }
        }
      }
      drawTrees(pointsNear(trees, x, z, treeRadius, maxTrees));
      const localCrossings = pointsNear(features.crossings, x, z, propRadius ? 380 : 0, 640);
      const controlled = signalizedCrossings(localCrossings);
      approaches = controlled.approaches;
      crossings = pointsNear(controlled.crossings, x, z, propRadius, 150);
      drawPaint(crossings);
      const visibleApproaches = approaches.filter(mark => Math.hypot(mark.x - x, mark.z - z) <= propRadius).slice(0, maxProps);
      trafficSignals.place(visibleApproaches);
      trafficSignals.update(time);
      const parkingRadius = propRadius * .61;
      const bikeLanes = parkingRadius
        ? city.streetsInRange(x, z, parkingRadius + 10).map(bikeLaneFootprint).filter(Boolean) : [];
      placeParkedCars(pointsNear(features.parked, x, z, parkingRadius, maxProps * 3), movingCars, bikeLanes);
      drawParking(time, rider, true);
      for (const [meshes, data] of [[lamps, features.lamps], [hydrants, features.hydrants]]) {
        const sorted = pointsNear(data, x, z, onBike ? 165 : propRadius, maxProps);
        if (data === features.lamps) streetLighting.place(sorted);
        for (const mesh of meshes) {
          for (const [i, [ax, az, yaw = 0]] of sorted.entries()) {
            position(mesh, i, ax, 0.17, az, 1, 1, 1, yaw);
          }
          commit(mesh, sorted.length);
        }
      }
      streetLighting.update(x, z);
    },
  };
}
