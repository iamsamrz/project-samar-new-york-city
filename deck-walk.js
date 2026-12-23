import { oneWorldOutline } from './one-world-observatory.js';

// Walkable surfaces traced from the rooftop meshes, with the tower cores excluded.
export const deckWalkAreas = {
  'nyc-one-wtc': [oneWorldOutline],
  'nyc-edge': [[
    [-2182.28, 2938.39], [-2153.03, 2938.36], [-2146.53, 2916.97], [-2147.05, 2889.54],
    [-2163.12, 2920.8], [-2199.32, 2902.19],
  ]],
  'LP-02000': [[
    [-909, 3484.6], [-912, 3486.6], [-921.9, 3505.4], [-920, 3508.3],
    [-887.4, 3525.7], [-885.6, 3525.4], [-875.3, 3507.2], [-874.5, 3505.3],
    [-875.1, 3503.4],
  ], [
    [-916.2, 3503.7], [-909.1, 3490.8], [-904.2, 3490.4], [-882.6, 3502.4],
    [-880, 3506.8], [-887.3, 3519.9], [-892.4, 3520.3], [-913.9, 3508.4],
  ]],
  'nyc-top-of-the-rock': [[
    [-333.2, 2351.2], [-331.8, 2348.7], [-336.5, 2346.1], [-335.6, 2344.5],
    [-330.9, 2347.1], [-329.4, 2344.4], [-381.4, 2315.2], [-382, 2316.2],
    [-381.2, 2316.6], [-383.6, 2320.9], [-384.4, 2320.5], [-385.2, 2322],
  ]],
};

function ringHit(x, z, ring) {
  let inside = false;
  let edgeDistance = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const dx = bx - ax;
    const dz = bz - az;
    if ((az > z) !== (bz > z) && x < ax + (z - az) * dx / dz) inside = !inside;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    edgeDistance = Math.min(edgeDistance, (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2);
  }
  return [inside, edgeDistance];
}

export function canStandOnDeck(area, x, z) {
  const [outline, ...obstacles] = area;
  const [inside, edgeDistance] = ringHit(x, z, outline);
  const clearance = .34 ** 2;
  return inside && edgeDistance >= clearance && obstacles.every(ring => {
    const [blocked, distance] = ringHit(x, z, ring);
    return !blocked && distance >= clearance;
  });
}

export function walkOnDeck(area, position, yaw, forward, right, dt) {
  const length = Math.hypot(forward, right);
  if (!length) return;
  const distance = 2.6 * dt / length;
  const x = position.x + (forward * Math.sin(yaw) - right * Math.cos(yaw)) * distance;
  const z = position.z + (forward * Math.cos(yaw) + right * Math.sin(yaw)) * distance;
  if (canStandOnDeck(area, x, z)) {
    position.x = x;
    position.z = z;
  } else if (canStandOnDeck(area, x, position.z)) {
    position.x = x;
  } else if (canStandOnDeck(area, position.x, z)) {
    position.z = z;
  }
}
