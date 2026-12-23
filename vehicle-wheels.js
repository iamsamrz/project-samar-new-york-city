import { Box3, BufferGeometry, Vector3 } from 'three';

export function wheelLayout(front, rear) {
  return [front, rear].flatMap(([x, y, z], axle) => [-1, 1].map(side => ({
    pivot: new Vector3(side * x, y, z), radius: y, front: axle === 0,
  })));
}

// Find independently modeled wheels despite duplicated positions at UV seams.
function wheelComponents(geometry, wheels) {
  const positions = geometry.getAttribute('position');
  const indices = geometry.getIndex();
  const parents = new Int32Array(positions.count).map((_, i) => i);
  function root(i) {
    while (parents[i] !== i) {
      parents[i] = parents[parents[i]];
      i = parents[i];
    }
    return i;
  }
  const point = new Vector3();
  const seen = new Map();
  for (let i = 0; i < positions.count; i++) {
    point.fromBufferAttribute(positions, i);
    const key = point.toArray().map(value => Math.round(value * 5000)).join(',');
    if (seen.has(key)) parents[root(i)] = root(seen.get(key));
    else seen.set(key, i);
  }
  for (let i = 0; i < indices.count; i += 3) {
    const first = root(indices.getX(i));
    parents[root(indices.getX(i + 1))] = first;
    parents[root(indices.getX(i + 2))] = first;
  }

  const bounds = new Map();
  for (let i = 0; i < positions.count; i++) {
    const part = root(i);
    if (!bounds.has(part)) bounds.set(part, new Box3());
    bounds.get(part).expandByPoint(point.fromBufferAttribute(positions, i));
  }
  const slots = new Map();
  for (const [part, box] of bounds) {
    box.getCenter(point);
    const wheel = wheels.findIndex(({ pivot, radius }) =>
      point.distanceToSquared(pivot) < .1 ** 2 && box.max.y - box.min.y > radius * 1.55
      && box.max.x - box.min.x < .36 && box.max.z - box.min.z < radius * 2.25);
    if (wheel >= 0) slots.set(part, wheel);
  }
  return index => slots.get(root(index)) ?? -1;
}

function indexedPart(geometry, indices) {
  if (!indices.length) return undefined;
  const part = new BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) part.setAttribute(name, attribute);
  part.setIndex(indices);
  return part;
}

// Each wheel and body retain their original UVs and share the source vertex buffers.
export function splitWheels(geometry, wheels, mode) {
  const positions = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const components = mode === 'components' ? wheelComponents(geometry, wheels) : undefined;
  const point = new Vector3(), vertex = new Vector3();
  const body = [];
  const groups = wheels.map(() => []);
  for (let i = 0; i < (index?.count ?? positions.count); i += 3) {
    const vertices = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
    let slot;
    if (components) {
      slot = components(vertices[0]);
    } else {
      point.set(0, 0, 0);
      for (const id of vertices) point.add(vertex.fromBufferAttribute(positions, id));
      point.multiplyScalar(1 / 3);
      slot = wheels.findIndex(({ pivot, radius }) => {
        const dy = point.y - pivot.y, dz = point.z - pivot.z;
        const depth = dy * dy + dz * dz;
        const limit = radius + (mode === 'cutout' ? .027 : .09);
        return Math.sign(point.x) === Math.sign(pivot.x) && Math.abs(point.x) > .53 && depth < limit ** 2;
      });
    }
    (slot < 0 ? body : groups[slot]).push(...vertices);
  }
  return { body: indexedPart(geometry, body), wheels: groups.map(indices => indexedPart(geometry, indices)) };
}
