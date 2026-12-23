const tau = Math.PI * 2;
const rim = [1.00, .95, 1.08, .93, 1.04, 1.08, .94, 1.03, .89, 1.05, 1.09, .97, 1.05, .94, 1.02, .94];
const rimStep = tau / rim.length;

const flatironFeatures = [
  { name: '5 AVE', x: -1218, z: 4250, kind: 'pothole', distance: 15.4, range: 7 },
  { name: '5 AVE', x: -1250, z: 4306, kind: 'pothole', distance: 47, range: 9 },
  { name: 'W 22 ST', x: -1406, z: 4268, kind: 'hump', distance: 25, range: 12 },
  { name: 'E 22 ST', x: -1242, z: 4359, kind: 'hump', distance: 33, range: 6 },
];

export function placeRoadFeature(segment) {
  const { ax, az, bx, bz, length, kind, layout, lanes, width } = segment;
  if (kind !== 1 || length < 37 || !layout.tracks.length) return undefined;
  const dx = (bx - ax) / length, dz = (bz - az) / length;
  const name = segment.name?.replace(/\s+/g, ' ');
  const selected = flatironFeatures.find(feature => feature.name === name
    && Math.hypot(feature.x - (ax + bx) / 2, feature.z - (az + bz) / 2) < feature.range);
  const seed = (Math.imul(Math.round((ax + bx) * 5), 73856093)
    ^ Math.imul(Math.round((az + bz) * 5), 19349663)) >>> 0;
  const hump = selected?.kind === 'hump' || (!selected && width < 12.9 && lanes <= 2 && length >= 48 && seed % 18 === 4);
  if (!hump && !selected && seed % 7 !== 3) return undefined;
  const midblock = length * (.34 + ((seed >>> 8) % 28) / 100);
  const distance = selected?.distance ?? Math.min(length - 16, Math.max(16, midblock));
  const forward = layout.forward, backward = layout.backward;
  const tracks = [forward, backward].filter(value => value !== null);
  const lane = tracks[(seed >>> 5) % tracks.length];
  const left = Math.max(layout.left + .25, Math.min(...tracks) - 1.26);
  const right = Math.min(layout.right - .25, Math.max(...tracks) + 1.26);
  const lateral = hump ? (left + right) / 2
    : Math.max(layout.left + .60, Math.min(layout.right - .60, lane + (((seed >>> 3) & 1) ? .79 : -.79)));
  return {
    kind: hump ? 'hump' : 'pothole',
    x: ax + dx * distance - dz * lateral, z: az + dz * distance + dx * lateral, dx, dz,
    halfWidth: hump ? (right - left) / 2 : .39 + (seed % 17) * .006,
    halfLength: hump ? 1.06 : .56 + ((seed >>> 7) % 23) * .009,
    height: hump ? .092 : -.075 - ((seed >>> 13) % 22) * .001,
  };
}

export function roadFeaturePoint(feature, across, along) {
  return [feature.x - feature.dz * across + feature.dx * along,
    feature.z + feature.dx * across + feature.dz * along];
}

export function potholeRing(feature, radius = 1) {
  return rim.map((edge, i) => {
    const angle = i * rimStep;
    return roadFeaturePoint(feature, radius * edge * feature.halfWidth * Math.cos(angle),
      radius * edge * feature.halfLength * Math.sin(angle));
  });
}

function potholeRadius(across, along) {
  const direction = (Math.atan2(along, across) + tau) % tau;
  const index = Math.floor(direction / rimStep);
  const offset = direction - index * rimStep;
  const first = rim[index], next = rim[(index + 1) % rim.length];
  // Intersect the ray with the same straight rim edge used by the mesh.
  const edge = first * next * Math.sin(rimStep) / (next * Math.sin(rimStep - offset) + first * Math.sin(offset));
  return Math.hypot(across, along) / edge;
}

export function roadFeatureHeight(feature, across, along) {
  const u = across / feature.halfWidth;
  const v = along / feature.halfLength;
  if (feature.kind === 'hump') {
    if (Math.abs(u) >= 1 || Math.abs(v) >= 1) return undefined;
    const taper = Math.min(1, (1 - Math.abs(u)) * feature.halfWidth / .31);
    const crest = (1 + Math.cos(v * Math.PI)) * .5;
    return feature.height * crest * taper * taper * (3 - 2 * taper);
  }
  if (Math.abs(u) > 1.1 || Math.abs(v) > 1.1) return undefined;
  const radial = potholeRadius(u, v);
  if (radial > 1.000001) return undefined;
  return feature.height * Math.max(0, 1 - radial ** 4) ** 1.45;
}

export function makeRoadFeatureIndex() {
  const cells = new Map();
  const size = 12;
  const key = (col, row) => col + ':' + row;

  function change(feature, adding) {
    const margin = Math.hypot(feature.halfWidth, feature.halfLength) * 1.1;
    for (let col = Math.floor((feature.x - margin) / size); col <= Math.floor((feature.x + margin) / size); col++) {
      for (let row = Math.floor((feature.z - margin) / size); row <= Math.floor((feature.z + margin) / size); row++) {
        const id = key(col, row);
        if (adding) {
          if (!cells.has(id)) cells.set(id, new Set());
          cells.get(id).add(feature);
        } else {
          const group = cells.get(id);
          group?.delete(feature);
          if (group && !group.size) cells.delete(id);
        }
      }
    }
  }

  return {
    add: feature => change(feature, true),
    remove: feature => change(feature, false),
    heightAt(x, z) {
      const group = cells.get(key(Math.floor(x / size), Math.floor(z / size)));
      let height;
      for (const feature of group ?? []) {
        const dx = x - feature.x, dz = z - feature.z;
        const offset = roadFeatureHeight(feature, dz * feature.dx - dx * feature.dz, dx * feature.dx + dz * feature.dz);
        if (offset !== undefined && (height === undefined || Math.abs(offset) > Math.abs(height))) height = offset;
      }
      return height;
    },
  };
}
