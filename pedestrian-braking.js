import { bikeStoppingRoom } from './bike-handling.js';

const frontContact = .69;
const clearance = .73;
const frontBuffer = frontContact + clearance + .18;

function motionOf(person) {
  return {
    vx: person.vx ?? Math.sin(person.yaw ?? 0) * (person.speed ?? 0),
    vz: person.vz ?? Math.cos(person.yaw ?? 0) * (person.speed ?? 0),
  };
}

function inStoppingPath(rider, person, fx, fz) {
  const dx = person.x - rider.x;
  const dz = person.z - rider.z;
  const ahead = dx * fx + dz * fz;
  if (ahead < .05 || ahead > 31) return false;
  const across = dx * fz - dz * fx;
  const { vx, vz } = motionOf(person);
  const lateralSpeed = vx * fz - vz * fx;
  const speed = Math.max(rider.speed, .9);
  const closingSpeed = speed - (vx * fx + vz * fz);
  const gap = Math.max(0, ahead - frontBuffer);
  const stoppingRoom = bikeStoppingRoom(speed, rider.wetness);
  if (gap > stoppingRoom || closingSpeed <= .02) return false;

  // Only brake when the pedestrian occupies the corridor at our projected arrival.
  const arrival = gap / closingSpeed;
  const near = across + lateralSpeed * Math.max(0, arrival - .34);
  const far = across + lateralSpeed * (arrival + .25);
  return Math.min(near, far) <= clearance && Math.max(near, far) >= -clearance;
}

export function makePedestrianBrake() {
  let hold = 0;
  return {
    step(rider, people, dt) {
      if (rider.speed < -.035 || rider.backing || (!rider.pedal && rider.speed < .05)) {
        hold = 0;
        return false;
      }
      const fx = Math.sin(rider.heading);
      const fz = -Math.cos(rider.heading);
      const hazard = people.some(person => inStoppingPath(rider, person, fx, fz));
      hold = hazard ? .24 : Math.max(0, hold - dt);
      return hold > 0;
    },
    reset() { hold = 0; },
  };
}

// Sweep a small circle ahead of the frame over the whole step, including the
// pedestrian's movement. Preserve any part of the step that is still clear.
export function clearBikeTravel(x, z, nx, nz, people, dt) {
  const dx = nx - x;
  const dz = nz - z;
  const length = Math.hypot(dx, dz);
  if (length < .00001) return 1;
  const fx = dx / length;
  const fz = dz / length;
  let fraction = 1;
  for (const person of people) {
    const px = person.x - x;
    const pz = person.z - z;
    if (px * fx + pz * fz < .05 || px * px + pz * pz > (length + 2.1) ** 2) continue;
    const { vx, vz } = motionOf(person);
    const rx = px - fx * frontContact;
    const rz = pz - fz * frontContact;
    const sx = dx - vx * dt;
    const sz = dz - vz * dt;
    const approach = rx * sx + rz * sz;
    if (approach <= 0) continue;
    const stepSquared = sx * sx + sz * sz;
    const gapSquared = rx * rx + rz * rz - clearance ** 2;
    const threshold = approach * approach - stepSquared * gapSquared;
    if (threshold < 0) continue;
    const intercept = (approach - Math.sqrt(threshold)) / stepSquared;
    fraction = Math.min(fraction, Math.max(0, intercept - .018 / length));
  }
  return fraction;
}

