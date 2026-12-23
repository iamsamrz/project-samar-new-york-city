import { bikeStoppingRoom } from './bike-handling.js';
import { crossingSpan } from './car-braking.js';
import { doorFootprint, openDoorAngle } from './parked-doors.js';

function doorSpan(x, z, fx, fz, door, delay) {
  const angle = openDoorAngle(door, door.time + delay);
  if (angle < .024) return undefined;
  return crossingSpan(x, z, fx, fz, doorFootprint(door, angle));
}

export function makeDoorBrake() {
  let watched;
  let hold = 0;
  function reset() {
    watched = undefined;
    hold = 0;
  }
  return {
    step(rider, door, dt) {
      if (rider.speed < -.035 || rider.backing || (!rider.pedal && rider.speed < .05)) {
        reset();
        return false;
      }
      const speed = Math.max(.9, rider.speed);
      const range = door && watched === door.key ? 29 : bikeStoppingRoom(speed, rider.wetness);
      const fx = Math.sin(rider.heading), fz = -Math.cos(rider.heading);
      const hazard = door && [0, .24, .52, .77].some(delay => {
        const span = doorSpan(rider.x, rider.z, fx, fz, door, delay);
        return span && span.leave > 0 && span.enter <= range;
      });
      if (hazard) watched = door.key;
      hold = hazard ? .23 : Math.max(0, hold - dt);
      if (hold === 0) watched = undefined;
      return hold > 0;
    },
    reset,
  };
}

export function clearDoorTravel(x, z, nx, nz, door, dt) {
  const dx = nx - x, dz = nz - z;
  const length = Math.hypot(dx, dz);
  if (!door || length < .00001) return 1;
  let fraction = 1;
  for (const delay of [0, dt / 2, dt]) {
    const span = doorSpan(x, z, dx / length, dz / length, door, delay);
    if (span && span.leave > 0) fraction = Math.min(fraction, Math.max(0, (span.enter - .026) / length));
  }
  return fraction;
}
