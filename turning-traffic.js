import { routePose } from './street-routes.js';
import { vehicleFootprint, vehiclesOverlap } from './vehicles.js';

export function upcomingTurn(car) {
  if (car.turn && car.distance <= car.turn.end + 1) return car.turn;
  const lead = Math.max(13, car.speed * 2.25);
  return car.route.turns.find(turn => car.distance >= turn.start - lead && car.distance <= turn.end + 1);
}

export function riderBikeApproach(rider, lanes) {
  const headingX = Math.sin(rider.heading);
  const headingZ = -Math.cos(rider.heading);
  const speed = rider.speed ?? 0;
  let nearest;
  let best = Infinity;
  for (const lane of lanes) {
    const dx = rider.x - lane.x;
    const dz = rider.z - lane.z;
    const along = dx * lane.dx + dz * lane.dz;
    const across = dx * lane.dz - dz * lane.dx;
    const alignment = headingX * lane.dx + headingZ * lane.dz;
    if (Math.abs(along) > lane.streetHalfLength + 7 || Math.abs(across) > lane.halfWidth + .75) continue;
    if (Math.abs(speed) > .55 && Math.abs(alignment) < .68) continue;
    const score = Math.abs(across) + Math.max(0, Math.abs(along) - lane.streetHalfLength) * .35;
    if (score >= best) continue;
    best = score;
    nearest = { lane, along, across, speed: Math.abs(speed) > .55 ? speed * alignment : 0 };
  }
  return nearest;
}

export function bikeYieldDistance(car, turn, approach) {
  if (!turn || !approach) return Infinity;
  const { lane, along, across, speed } = approach;
  // Reserve the part of the bike lane the rider could reach before the car clears it.
  const travel = speed * 3.1;
  const center = along + travel / 2;
  const riderPath = {
    x: lane.x + lane.dx * center + lane.dz * across,
    z: lane.z + lane.dz * center - lane.dx * across,
    dx: lane.dx, dz: lane.dz, halfWidth: .57, halfLength: Math.abs(travel) / 2 + 1.25,
  };
  const start = Math.max(car.distance, turn.start - 1.4);
  const end = Math.min(turn.end + 1, car.route.length);
  if (start > end) return Infinity;
  const steps = Math.max(1, Math.ceil((end - start) / .7));
  for (let i = 0; i <= steps; i++) {
    const distance = start + (end - start) * i / steps;
    const pose = routePose(car.route, distance);
    if (Math.abs(pose.dx * lane.dx + pose.dz * lane.dz) > .94) continue;
    if (vehiclesOverlap(vehicleFootprint(pose, car.size), riderPath)) {
      return Math.max(car.distance, Math.min(turn.start - .4, distance - .65));
    }
  }
  return Infinity;
}
