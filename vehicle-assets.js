import {
  Box3, BufferGeometry, CircleGeometry, Float32BufferAttribute, Group,
  Matrix4, Mesh, Raycaster, Vector3,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { splitWheels, wheelLayout } from './vehicle-wheels.js';

export const vehicleFiles = ['saloon', 'suv', 'taxi'];
const detailedVehicles = [
  { file: 'sedan', size: [1.98, 1.51, 4.80], head: [.69, .67], tail: [.73, .90], paint: true,
    axles: [[.746, .348, 1.529], [.746, .347, -1.365]] },
  { file: 'crossover', size: [1.96, 1.68, 4.44], head: [.65, .84], tail: [.73, 1.02], paint: true,
    axles: [[.752, .368, 1.334], [.753, .369, -1.329]] },
  { file: 'cab', size: [1.99, 1.67, 4.80], head: [.68, .73], tail: [.72, .94], paint: true,
    axles: [[.748, .354, 1.444], [.748, .354, -1.386]] },
  { file: 'bmw', size: [1.98, 1.42, 4.79], head: [.67, .66], tail: [.72, .87],
    axles: [[.75, .376, 1.535], [.78, .363, -1.325]] },
];

const materialParts = {
  glass: 'windows', trim: 'trim', interior: 'interior', alloy: 'metal',
  lightRed: 'rear', lightAmber: 'amber',
};

// Expand quantized accessors to floats before baking the GLB's node transforms.
function appendTriangles(mesh, parts, classify) {
  const positions = mesh.geometry.getAttribute('position');
  const normals = mesh.geometry.getAttribute('normal');
  const index = mesh.geometry.getIndex();
  const normalMatrix = mesh.normalMatrix.getNormalMatrix(mesh.matrixWorld);
  const points = Array.from({ length: 3 }, () => new Vector3());
  const directions = Array.from({ length: 3 }, () => new Vector3());
  for (let offset = 0; offset < (index?.count ?? positions.count); offset += 3) {
    for (let corner = 0; corner < 3; corner++) {
      const vertex = index ? index.getX(offset + corner) : offset + corner;
      points[corner].fromBufferAttribute(positions, vertex).applyMatrix4(mesh.matrixWorld);
      directions[corner].fromBufferAttribute(normals, vertex).applyNormalMatrix(normalMatrix);
    }
    const group = classify(points);
    const part = parts[group] ??= { positions: [], normals: [] };
    for (const point of points) part.positions.push(point.x, point.y, point.z);
    for (const direction of directions) part.normals.push(direction.x, direction.y, direction.z);
  }
}

export function prepareVehicle(root) {
  root.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(root, true);
  const size = bounds.getSize(new Vector3());
  const center = bounds.getCenter(new Vector3());
  const parts = {};
  const wheelParts = new Map();
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    const name = mesh.material.name;
    const part = name.startsWith('paint') ? 'body' : materialParts[name] ?? 'details';
    const wheel = mesh.name.match(/^wheel-(front|rear)-(left|right)/);
    if (wheel) {
      const key = wheel[0];
      const group = wheelParts.get(key) ?? { parts: {}, front: wheel[1] === 'front' };
      appendTriangles(mesh, group.parts, () => part);
      wheelParts.set(key, group);
      return;
    }
    appendTriangles(mesh, parts, points => {
      if (name !== 'lightWhite' && name !== 'lightAmber') return part;
      const x = (points[0].x + points[1].x + points[2].x) / 3;
      const z = (points[0].z + points[1].z + points[2].z) / 3;
      if (name === 'lightAmber') {
        if (Math.abs(z - center.z) < size.z * .35) return 'amber';
        return x < center.x ? 'indicatorRight' : 'indicatorLeft';
      }
      return Math.abs(x - center.x) > size.x * .16 && z > center.z + size.z * .32 ? 'front' : 'details';
    });
  });
  const makePart = part => {
    const mesh = new BufferGeometry();
    mesh.setAttribute('position', new Float32BufferAttribute(part.positions, 3));
    mesh.setAttribute('normal', new Float32BufferAttribute(part.normals, 3));
    mesh.translate(-center.x, -bounds.min.y, -center.z);
    return mesh;
  };
  const geometry = Object.fromEntries(Object.entries(parts).map(([name, part]) => [name, makePart(part)]));
  const wheels = [...wheelParts.values()].map(({ parts: sections, front }) => {
    const meshes = Object.fromEntries(Object.entries(sections).map(([name, part]) => [name, makePart(part)]));
    const box = new Box3();
    for (const mesh of Object.values(meshes)) {
      mesh.computeBoundingBox();
      box.union(mesh.boundingBox);
    }
    const pivot = box.getCenter(new Vector3());
    return { pivot, radius: (box.max.y - box.min.y) * .5, front,
      parts: Object.entries(meshes).map(([name, mesh]) => ({ geometry: mesh, name, roll: true })) };
  });
  if (!geometry.body || !geometry.front || !geometry.rear) throw new Error('Vehicle paint or lamp geometry is missing');
  geometry.front.computeBoundingBox();
  const front = geometry.front.boundingBox;
  return { source: true, geometry, wheels, width: size.x, length: size.z, height: size.y,
    lampHeight: (front.min.y + front.max.y) / 2, lampDepth: front.max.z };
}

function texturedPaint(material) {
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      #if defined(USE_INSTANCING_COLOR)
        vec3 baked = diffuseColor.rgb;
        float lightness = dot(baked, vec3(.2126, .7152, .0722));
        float paintMask = smoothstep(.23, .56, lightness);
        diffuseColor.rgb = mix(baked, baked * vColor, .91 * paintMask);
      #else
        #include <color_fragment>
      #endif
    `);
  };
  material.customProgramCacheKey = () => 'vehicle-textured-paint';
}

function fitLamps(root, size, head, tail) {
  const ray = new Raycaster();
  const origin = new Vector3(), direction = new Vector3();
  const lamp = (side, facing, x, y, width, height) => {
    const geometry = new CircleGeometry(1, 10);
    const vertices = geometry.getAttribute('position');
    for (let i = 0; i < vertices.count; i++) {
      origin.set(side * x + vertices.getX(i) * width, y + vertices.getY(i) * height, facing * size[2]);
      ray.set(origin, direction.set(0, 0, -facing));
      const surface = ray.intersectObject(root, true)[0];
      vertices.setXYZ(i, origin.x, origin.y, (surface?.point.z ?? facing * size[2] * .48) + facing * .012);
    }
    if (facing < 0) geometry.setIndex(Array.from(geometry.index.array).reverse());
    geometry.computeVertexNormals();
    return geometry;
  };
  const pair = (facing, xy, width, height) =>
    mergeGeometries([-1, 1].map(side => lamp(side, facing, ...xy, width, height)));
  const indicators = side => mergeGeometries([
    lamp(side, 1, head[0] + .124, head[1] + .008, .045, .018),
    lamp(side, -1, tail[0] + .107, tail[1] - .013, .042, .017),
  ]);
  return {
    front: pair(1, head, .103, .023),
    rear: pair(-1, tail, .111, .027),
    indicatorLeft: indicators(1),
    indicatorRight: indicators(-1),
  };
}

function prepareTexturedVehicle(root, spec) {
  root.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(root, true);
  const sourceSize = bounds.getSize(new Vector3());
  const center = bounds.getCenter(new Vector3());
  const [width, height, length] = spec.size;
  const fit = new Matrix4().makeScale(width / sourceSize.x, height / sourceSize.y, length / sourceSize.z)
    .multiply(new Matrix4().makeTranslation(-center.x, -bounds.min.y, -center.z));
  const geometry = {};
  const materials = {};
  const surface = new Group();
  const wheels = wheelLayout(...spec.axles).map(wheel => ({ ...wheel, parts: [] }));
  let part = 0;
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    const name = 'surface' + part++;
    const detail = mesh.geometry.clone();
    // Quantized positions need floating-point storage before applying node transforms.
    for (const key of ['position', 'normal', 'tangent']) {
      const attribute = detail.getAttribute(key);
      if (!attribute || attribute.array instanceof Float32Array) continue;
      const values = [];
      for (let i = 0; i < attribute.count; i++) {
        for (let j = 0; j < attribute.itemSize; j++) values.push(attribute.getComponent(i, j));
      }
      detail.setAttribute(key, new Float32BufferAttribute(values, attribute.itemSize));
    }
    detail.applyMatrix4(fit.clone().multiply(mesh.matrixWorld));
    detail.computeBoundingSphere();
    const material = mesh.material;
    material.roughness = material.roughnessMap ? .88 : Math.max(.2, material.roughness);
    material.metalness = material.metalnessMap ? .67 : material.metalness;
    material.envMapIntensity = .72;
    if (spec.paint) texturedPaint(material);
    if (/rim/i.test(material.name)) {
      material.color.set('#697076');
      material.metalness = .68;
      material.roughness = .32;
    }
    const caliper = /caliper/i.test(material.name);
    const mode = spec.file === 'cab' ? 'cutout' : spec.paint ? 'components'
      : /rim/i.test(material.name) || caliper ? 'material' : undefined;
    const split = mode ? splitWheels(detail, wheels, mode) : { body: detail };
    if (split.body) {
      geometry[name] = split.body;
      materials[name] = material;
      surface.add(new Mesh(split.body, material));
    }
    split.wheels?.forEach((geometry, slot) => {
      if (geometry) wheels[slot].parts.push({ geometry, material, roll: !caliper });
    });
  });
  if (wheels.some(wheel => !wheel.parts.some(part => part.roll))) throw new Error('Wheel geometry is missing');
  surface.updateMatrixWorld(true);
  const lamps = fitLamps(surface, spec.size, spec.head, spec.tail);
  lamps.front.computeBoundingBox();
  return { source: true, geometry: { ...geometry, ...lamps }, materials, wheels,
    paintPart: spec.paint ? 'surface0' : undefined, width, length, height,
    lampHeight: spec.head[1], lampSpacing: spec.head[0], lampDepth: lamps.front.boundingBox.max.z };
}

export async function loadVehicleFiles() {
  const loader = new GLTFLoader();
  const fleet = await Promise.all(detailedVehicles.map(async (spec, index) => {
    try {
      const model = await loader.loadAsync(import.meta.env.BASE_URL + 'vehicles/real/' + spec.file + '.glb');
      const prepared = prepareTexturedVehicle(model.scene, spec);
      model.scene.traverse(object => { if (object.isMesh) object.geometry.dispose(); });
      return prepared;
    } catch (error) {
      console.warn('Could not load the ' + spec.file + ' traffic model', error);
    }
    const name = vehicleFiles[index];
    if (!name) return undefined;
    try {
      const model = await loader.loadAsync(import.meta.env.BASE_URL + 'vehicles/' + name + '.glb');
      const prepared = prepareVehicle(model.scene);
      model.scene.traverse(object => {
        if (!object.isMesh) return;
        object.geometry.dispose();
        object.material.dispose();
      });
      return prepared;
    } catch (error) {
      console.warn('Could not load the ' + name + ' fallback traffic model', error);
    }
  }));
  const [sedan, , cab] = fleet;
  if (sedan?.paintPart && cab?.paintPart) {
    // The cab mesh joins its tire sidewalls to the body. Fit detached sedan wheels to its axles.
    const wheelMaterial = sedan.wheels[0].parts[0].material.clone();
    wheelMaterial.color.set('#6d737b');
    cab.wheels.forEach((wheel, index) => {
      const source = sedan.wheels[index];
      const scale = wheel.radius / source.radius;
      const mount = new Matrix4().makeScale(scale, scale, scale);
      mount.setPosition(wheel.pivot.clone().addScaledVector(source.pivot, -scale));
      wheel.parts = source.parts.map(part => ({
        ...part, geometry: part.geometry.clone().applyMatrix4(mount), material: wheelMaterial,
      }));
    });
  }
  return fleet;
}
