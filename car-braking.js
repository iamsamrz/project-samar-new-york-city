import { bikeStoppingRoom } from './bike-handling.js';
import { drivingPose } from './road-hazard-driving.js';
import { vehicleFootprint } from './vehicles.js';

const frontReach = .94;
const rearReach = .56;
const halfBikeWidth = .48;

function nearbyTurn(car) {
  const { distance, speed, size } = car;
  const near = turn => distance >= turn.start - speed * .55 - .48 && distance <= turn.end + size.halfLength;
  return (car.turn && near(car.turn)) || car.route?.turns?.some(near);
}

// Intersect the rider's travel ray with the car's footprint padded for the bike's width.
export function crossingSpan(x, z, fx, fz, car) {
  const dx = x - car.x;
  const dz = z - car.z;
  let enter = -Infinity;
  let leave = Infinity;
  for (const [origin, direction, edge] of [
    [dx * car.dx + dz * car.dz, fx * car.dx + fz * car.dz, car.halfLength],
    [dx * car.dz - dz * car.dx, fx * car.dz - fz * car.dx, car.halfWidth],
  ]) {
    const radius = edge + halfBikeWidth;
    if (Math.abs(direction) < .0001) {
      if (Math.abs(origin) >= radius) return undefined;
      continue;
    }
    const a = (-radius - origin) / direction;
    const b = (radius - origin) / direction;
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
    if (enter >= leave) return undefined;
  }
  return { enter: enter - frontReach, leave: leave + rearReach };
}

function projectedCar(car, time) {
  if (time === 0 || car.speed < .3) return car.footprint;
  const deceleration = Math.min(0, Math.max(-6, car.acceleration ?? 0));
  const movingTime = deceleration < 0 ? Math.min(time, -car.speed / deceleration) : time;
  const distance = car.distance + car.speed * movingTime + .5 * deceleration * movingTime ** 2;
  const pose = drivingPose(car, distance, { shift: car.laneShift ?? 0, avoidance: car.potholePlan });
  return vehicleFootprint(pose, car.size);
}

function willCross(rider, car, fx, fz, speed, stoppingRoom) {
  if (!car.footprint || !nearbyTurn(car) || (car.x - rider.x) ** 2 + (car.z - rider.z) ** 2 > 42 ** 2) return false;
  const horizon = (stoppingRoom + .65) / speed + .25;
  for (let time = 0; time <= horizon; time += .12) {
    const span = crossingSpan(rider.x, rider.z, fx, fz, projectedCar(car, time));
    if (!span || span.leave <= 0 || span.enter > stoppingRoom) continue;
    const progress = speed * time;
    if (span.enter <= progress + speed * .28 + .34 && span.leave >= progress - speed * .25) return true;
    if (car.speed < .3) return true;
  }
  return false;
}

export function makeTurningCarBrake() {
  let hold = 0;
  let watched;
  return {
    step(rider, cars, dt) {
      if (rider.speed < -.035 || rider.backing || (!rider.pedal && rider.speed < .05)) {
        hold = 0;
        watched = undefined;
        return false;
      }
      const speed = Math.max(rider.speed, .9);
      const stoppingRoom = bikeStoppingRoom(speed, rider.wetness);
      const fx = Math.sin(rider.heading);
      const fz = -Math.cos(rider.heading);
      const stoppedAcrossPath = watched && cars.includes(watched) && watched.speed < .3 && nearbyTurn(watched)
        ? crossingSpan(rider.x, rider.z, fx, fz, watched.footprint) : undefined;
      // Once we've started braking for a stopped car, stay stopped while it blocks the path.
      if (!stoppedAcrossPath || stoppedAcrossPath.leave <= 0 || stoppedAcrossPath.enter > 30) {
        watched = cars.find(car => willCross(rider, car, fx, fz, speed, stoppingRoom));
      }
      hold = watched ? .24 : Math.max(0, hold - dt);
      return hold > 0;
    },
    reset() {
      hold = 0;
      watched = undefined;
    },
  };
}

export function clearTurningCarTravel(x, z, nx, nz, cars, dt) {
  const dx = nx - x;
  const dz = nz - z;
  const length = Math.hypot(dx, dz);
  if (length < .00001) return 1;
  const fx = dx / length;
  const fz = dz / length;
  let fraction = 1;
  for (const car of cars) {
    if (!car.footprint || !nearbyTurn(car) ||
      (car.x - x) ** 2 + (car.z - z) ** 2 > (length + car.size.halfLength + car.size.halfWidth + 1.7) ** 2) continue;
    for (const time of [0, dt / 2, dt]) {
      const footprint = projectedCar(car, time);
      const span = crossingSpan(x, z, fx, fz, footprint);
      if (!span || span.leave <= 0) continue;
      if (span.enter <= 0 && (footprint.x - x) * fx + (footprint.z - z) * fz < 0) continue;
      fraction = Math.min(fraction, Math.max(0, (span.enter - .025) / length));
    }
  }
  return fraction;
}
