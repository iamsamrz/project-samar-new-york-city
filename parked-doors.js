import { MathUtils } from 'three';
import { parkingFitsStreet } from './street-lanes.js';
import { vehiclesOverlap } from './vehicles.js';
import { bikeCrossingArrival, bikeCrossingHasConflict } from './pedestrian-crossing.js';
import { bellStartle, bellStartleStrength } from './humanoid-face.js';

const swing = 1.19;
const openingTime = .76;
const closingTime = .85;
const checkTime = .86;
const clearTime = .54;
const exitTime = 2.4;
const scanTime = 1.18;
const crossingClearTime = .45;
const bellRange = 11;
const { clamp, lerp, smoothstep } = MathUtils;

export function fitParkingBesideBikeLane(car, segment, lane, trafficWidth) {
  if (!lane || Math.abs(car.dx * lane.dx + car.dz * lane.dz) < .95) return undefined;
  const dx = car.x - lane.x;
  const dz = car.z - lane.z;
  const lateral = dx * lane.dz - dz * lane.dx;
  const along = dx * lane.dx + dz * lane.dz;
  if (lateral < -.4 || lateral > 2.65 || Math.abs(along) > lane.halfLength - car.halfLength) return undefined;
  const extent = car.halfWidth * Math.abs(car.dx * lane.dx + car.dz * lane.dz)
    + car.halfLength * Math.abs(car.dx * lane.dz - car.dz * lane.dx);
  const shift = lateral + lane.halfWidth + extent + .16;
  const aligned = { ...car, x: car.x - lane.dz * shift, z: car.z + lane.dx * shift };
  return parkingFitsStreet(aligned, segment, trafficWidth) ? aligned : undefined;
}

export function openDoorAngle(door, time) {
  if (door.starts === undefined) return 0;
  const t = time - door.starts;
  const open = MathUtils.smoothstep(t, 0, openingTime);
  return swing * open * (1 - MathUtils.smoothstep(t, door.closes, door.closes + closingTime));
}

export function doorShoulderCheck(door, time) {
  const firstLook = MathUtils.smoothstep(time - door.checkAt, .03, .40);
  if (door.starts !== undefined) return firstLook * (1 - MathUtils.smoothstep(time - door.starts, .05, .52));
  const glance = .82 + .18 * Math.cos((time - door.checkAt - .4) * 2.1);
  return firstLook * glance;
}

export function parkedDriverBellLook(door, time, outward = door.spec.hingeX * .49,
  along = door.spec.hingeZ - door.spec.length * .61, yaw = 0) {
  const bell = door.bell;
  if (!bell || time < bell.noticesAt || time >= bell.until) return undefined;
  const { car, side } = door;
  const dx = bell.x - car.x;
  const dz = bell.z - car.z;
  const bearing = Math.atan2(dx * car.dz - dz * car.dx - side * outward, dx * car.dx + dz * car.dz - along);
  const turn = bearing - yaw;
  return {
    yaw: clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -1.34, 1.34),
    surprise: bellStartle(time, bell),
    weight: smoothstep(time, bell.noticesAt, bell.noticesAt + .22)
      * (1 - smoothstep(time, bell.until - .30, bell.until)),
  };
}

function driverCrossing(door) {
  const { car, lane, side, spec } = door;
  const outwardX = side * car.dz;
  const outwardZ = -side * car.dx;
  const along = spec.hingeZ - spec.length * .91;
  const x = car.x + car.dx * along;
  const z = car.z + car.dz * along;
  const alignment = outwardX * lane.dz - outwardZ * lane.dx;
  const laneCenter = ((lane.x - x) * lane.dz - (lane.z - z) * lane.dx) / alignment;
  const laneRadius = lane.halfWidth / Math.abs(alignment);
  const entry = laneCenter - laneRadius;
  const exit = laneCenter + laneRadius;
  const standing = entry - .24 / Math.abs(alignment);
  const sidewalk = laneCenter + 1.55 / Math.abs(alignment);
  const crossingTime = (sidewalk - standing) / 1.05 + .36;
  return { lane, x: x + outwardX * laneCenter, z: z + outwardZ * laneCenter,
    along, entry, exit, standing, sidewalk, crossingTime };
}

function driverCrossingAge(door, time) {
  if (door.crossesAt === undefined) return 0;
  const age = time - door.crossesAt;
  const { escape } = door;
  if (!escape || time <= escape.at) return Math.max(0, age);
  const elapsed = time - escape.at;
  const response = .13;
  // Ease into the new pace without jumping to a different position or speed.
  const acceleration = elapsed + response * Math.expm1(-elapsed / response);
  return Math.max(0, age + (escape.mode === 'retreat' ? -2.85 : .90) * acceleration);
}

export function parkedDriverMotion(door, time) {
  if (door.starts === undefined) return undefined;
  const age = time - door.starts;
  const { car, lane, side, spec } = door;
  const { standing, sidewalk, crossingTime, along: doorway } = driverCrossing(door);
  const step = MathUtils.smoothstep(age, .72, exitTime);
  const crossingAge = driverCrossingAge(door, time);
  const scanAge = Math.max(0, time - (door.rescanAt ?? door.starts + exitTime));
  const scan = MathUtils.smoothstep(scanAge, 0, .27)
    * (1 - MathUtils.smoothstep(time - (door.crossesAt ?? time), 0, .27));
  const scanLook = side * scan * Math.cos((scanAge - .31) * Math.PI / .57);
  const crossing = MathUtils.smoothstep(crossingAge, 0, crossingTime);
  const turn = MathUtils.smoothstep(crossingAge, crossingTime - .40, crossingTime + .42);
  const reaction = door.escape ? MathUtils.smoothstep(time - door.escape.at, 0, .23)
    * (1 - turn) * MathUtils.smoothstep(crossingAge, 0, .32) : 0;
  const outward = lerp(spec.hingeX * .49, standing, step) + (sidewalk - standing) * crossing;
  const alongLane = (car.x - lane.x) * lane.dx + (car.z - lane.z) * lane.dz;
  const forward = alongLane * (car.dx * lane.dx + car.dz * lane.dz) > 0 ? -1 : 1;
  const walkTime = Math.max(0, crossingAge - crossingTime + .2) / (door.escape?.mode === 'hurry' ? 1.9 : 1);
  const along = forward * (walkTime < .65 ? walkTime ** 2 / 1.3 : walkTime - .325) * 1.18;
  const offset = lerp(spec.hingeZ - spec.length * .61, doorway, step) + along;
  const yaw = side * (Math.PI / 2 * smoothstep(step, 0, .83) * (1 - turn) + (forward < 0 ? Math.PI * turn : 0));
  const bellLook = parkedDriverBellLook(door, time, outward, offset, yaw);
  const crossingLook = lerp(scanLook, door.escape?.look ?? 0, reaction);
  return {
    age, step, yaw,
    crossingLook: bellLook ? lerp(crossingLook, bellLook.yaw, bellLook.weight) : crossingLook,
    retreat: door.escape?.mode === 'retreat' ? reaction : 0,
    hurry: door.escape?.mode === 'hurry' ? reaction : 0,
    outward, along: offset,
    distance: (sidewalk - standing) * crossing + Math.abs(along),
    sidewalk: MathUtils.smoothstep(crossing, .67, 1),
  };
}

export function parkedDriverPedestrian(door) {
  if (!door) return undefined;
  const motion = parkedDriverMotion(door, door.time);
  if (!motion || motion.step < .57) return undefined;
  const next = parkedDriverMotion(door, door.time + .07);
  const { car, side } = door;
  return {
    x: car.x + side * car.dz * motion.outward + car.dx * motion.along,
    z: car.z - side * car.dx * motion.outward + car.dz * motion.along,
    vx: (side * car.dz * (next.outward - motion.outward) + car.dx * (next.along - motion.along)) / .07,
    vz: (-side * car.dx * (next.outward - motion.outward) + car.dz * (next.along - motion.along)) / .07,
  };
}

function seesRider(door, rider) {
  const { x, z } = doorFootprint(door, swing);
  const dx = x - rider.x;
  const dz = z - rider.z;
  if (dx * dx + dz * dz < 3.1 ** 2) return true;
  const speed = Math.abs(rider.speed);
  const direction = rider.speed < 0 ? -1 : 1;
  const fx = Math.sin(rider.heading) * direction;
  const fz = -Math.cos(rider.heading) * direction;
  const ahead = dx * fx + dz * fz;
  const across = Math.abs(dx * fz - dz * fx);
  const { lane } = door;
  const laneOffset = Math.abs((rider.x - lane.x) * lane.dz - (rider.z - lane.z) * lane.dx);
  const inLane = laneOffset < lane.halfWidth + .79;
  if (speed < .25) return inLane && ahead > 0 && ahead < 5.5;
  return ahead > 0 && ahead < Math.min(39, Math.max(10, speed * 3.5 + 4))
    && across < (inLane ? 1.85 : 1.2);
}

export function doorFootprint(door, angle) {
  const { car, side, spec } = door;
  const rightX = side * car.dz;
  const rightZ = -side * car.dx;
  const x = car.x + rightX * spec.hingeX + car.dx * spec.hingeZ;
  const z = car.z + rightZ * spec.hingeX + car.dz * spec.hingeZ;
  const dx = Math.sin(angle) * rightX - Math.cos(angle) * car.dx;
  const dz = Math.sin(angle) * rightZ - Math.cos(angle) * car.dz;
  return { x: x + dx * spec.length / 2, z: z + dz * spec.length / 2,
    dx, dz, halfLength: spec.length / 2, halfWidth: .10 };
}

export function doorBesideBikeLane(car, lane, spec) {
  if (Math.abs(car.dx * lane.dx + car.dz * lane.dz) < .95) return undefined;
  const side = Math.sign((lane.x - car.x) * car.dz - (lane.z - car.z) * car.dx);
  const door = { car, side, spec, lane, key: `${car.x.toFixed(2)}:${car.z.toFixed(2)}` };
  return side && vehiclesOverlap(doorFootprint(door, swing), lane) ? door : undefined;
}

function updateDriverCrossing(door, rider, time) {
  const crossing = driverCrossing(door);
  if (door.escape?.mode === 'retreat' && driverCrossingAge(door, time) === 0) {
    door.escape = door.crossesAt = door.crossingClearSince = undefined;
    door.rescanAt = time;
  }
  const bellDistance = door.bell ? Math.hypot(rider.x - crossing.x, rider.z - crossing.z) : Infinity;
  const bellApproach = door.bell && time >= door.bell.noticesAt && bellDistance < bellRange
    && Number.isFinite(bikeCrossingArrival(crossing, rider));
  if (door.bell && time >= door.bell.until && !bellApproach) door.bell = undefined;
  const heardBell = door.bell && time >= door.bell.noticesAt && time < door.bell.until;
  const bellPause = heardBell && time < door.bell.waitUntil;
  if (door.crossesAt === undefined) {
    const scanAt = door.rescanAt ?? door.starts + exitTime;
    if (time < scanAt) return;
    const conflict = bellPause || bellApproach || bikeCrossingHasConflict(crossing, rider, crossing.crossingTime);
    door.crossingClearSince = conflict ? undefined : door.crossingClearSince ?? time;
    if (!conflict && time - scanAt >= scanTime && time - door.crossingClearSince >= crossingClearTime) {
      door.crossesAt = time;
    }
    return;
  }
  if (door.escape || (!heardBell && Math.abs(rider.speed) < 5.3)) return;
  const { outward } = parkedDriverMotion(door, time);
  const remaining = crossing.exit + .24 - outward;
  const retreat = outward < crossing.entry + .46 && outward - crossing.standing < remaining;
  const arrival = bikeCrossingArrival(crossing, rider);
  const bellRetreat = heardBell && retreat && driverCrossingAge(door, time) > 0
    && (bellApproach || bellDistance < 2.2);
  const rush = Math.abs(rider.speed) >= 5.3 && outward >= crossing.entry - .04 && remaining > .15
    && arrival < Math.min(2.35, remaining / 1.05 + .85);
  if (!bellRetreat && !rush) return;
  const { car, side } = door;
  const along = (rider.x - crossing.x) * car.dx + (rider.z - crossing.z) * car.dz;
  door.escape = { mode: retreat ? 'retreat' : 'hurry', at: time, look: -side * Math.sign(along) };
}

export function makeParkedDoorEvents(random = Math.random) {
  let active;
  let next = 0;
  let recent;
  function update(candidates, time, rider) {
    if (!rider) {
      active = recent = undefined;
      next = 0;
      return undefined;
    }
    if (active && ((active.crossesAt !== undefined && time > active.crossesAt + 19) ||
      !candidates.some(door => door.key === active.key))) {
      recent = active.key;
      active = undefined;
      next = time + 12 + random() * 13;
    }
    if (!active && time >= next && rider.speed > 1.15) {
      const fx = Math.sin(rider.heading), fz = -Math.cos(rider.heading);
      let best = Infinity;
      let candidate;
      for (const door of candidates) {
        if (door.key === recent) continue;
        const { x, z } = doorFootprint(door, swing);
        const dx = x - rider.x, dz = z - rider.z;
        const ahead = dx * fx + dz * fz;
        const across = Math.abs(dx * fz - dz * fx);
        if (ahead < 7 || ahead > 25 || across > 2.4 || ahead >= best) continue;
        candidate = door;
        best = ahead;
      }
      if (candidate) active = { ...candidate, checkAt: time, closes: 2.55 + random() * .19 };
    }
    if (active?.bell && time < active.bell.until) active.bell = { ...active.bell, x: rider.x, z: rider.z };
    if (active && active.starts === undefined) {
      const approaching = (active.bell && time < active.bell.waitUntil) || seesRider(active, rider);
      active.clearSince = approaching ? undefined : active.clearSince ?? time;
      if (!approaching && time - active.checkAt >= checkTime && time - active.clearSince >= clearTime) {
        active.starts = time;
      }
    }
    if (active?.starts !== undefined) updateDriverCrossing(active, rider, time);
    return active ? { ...active, time } : undefined;
  }

  update.ringBell = (rider, time) => {
    if (!active) return;
    const motion = parkedDriverMotion(active, time);
    const { car, side, spec } = active;
    const outward = motion?.outward ?? spec.hingeX * .49;
    const along = motion?.along ?? spec.hingeZ - spec.length * .61;
    const x = car.x + side * car.dz * outward + car.dx * along;
    const z = car.z - side * car.dx * outward + car.dz * along;
    const distance = Math.hypot(rider.x - x, rider.z - z);
    if (distance > bellRange) return;
    const repeated = time < active.bell?.until;
    const noticesAt = repeated ? active.bell.noticesAt : time + .14;
    active.bell = { x: rider.x, z: rider.z, noticesAt, waitUntil: time + .9, until: time + 1.9,
      startleAt: time + .14, strength: bellStartleStrength(distance, repeated) };
  };
  return update;
}
