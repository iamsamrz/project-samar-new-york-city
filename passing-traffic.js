import { routePose, routeSectionAt } from './street-routes.js';
import { vehicleFootprint, vehiclesOverlap } from './vehicles.js';

const bikeHalfWidth = .37;
const bikeHalfLength = .95;
const sideClearance = 1.5;
const shiftSlope = .36;
const abortShiftSlope = .62;
const signalLead = .85;
const returnSignalLead = .6;
const oncomingBuffer = 2.5;
const retryClearTime = 2.25;
const retryGapBuffer = 1.5;
const normalDriving = { speed: Infinity, stop: Infinity, shift: 0, engaged: false };
const mergeGap = riderSpeed => Math.max(3.4, 1.4 + riderSpeed * .82);

export function driverVariation(identity, multiplier) {
  return (Math.imul(identity, multiplier) >>> 0) / 0x100000000;
}

export function followingSpeed(car, leadSpeed, space) {
  const room = Math.max(0, space);
  if (leadSpeed < .12 && room < .45) return 0;
  // Drivers look different amounts of time ahead as they close on traffic.
  const variation = driverVariation(car.identity, 3266489917);
  const headway = .88 + .22 * variation;
  const closingSpeed = Math.max(0, car.speed - leadSpeed);
  const preview = (.08 + .27 * variation) * closingSpeed;
  const pace = Math.max(0, (leadSpeed + 1.5 * (space - preview)) / (1 + 1.5 * headway));
  // Every driver uses the same braking limit and minimum stopping room.
  const brakingSpeed = Math.sqrt(2 * 2.8 * room + .7 * leadSpeed ** 2);
  return Math.min(pace, brakingSpeed);
}

export function riderFootprint(rider) {
  return vehicleFootprint({ ...rider, yaw: Math.PI - rider.heading },
    { halfWidth: bikeHalfWidth, halfLength: bikeHalfLength });
}

export function shiftedRoutePose(route, distance, shift) {
  const pose = routePose(route, distance);
  return { ...pose, x: pose.x - pose.dz * shift, z: pose.z + pose.dx * shift };
}

function riderLanePosition(car, rider) {
  const base = routePose(car.route, car.distance);
  const dx = rider.x - base.x;
  const dz = rider.z - base.z;
  const ahead = dx * base.dx + dz * base.dz;
  const lateral = dz * base.dx - dx * base.dz;
  const pace = rider.speed ?? 0;
  const alignment = Math.sin(rider.heading) * base.dx - Math.cos(rider.heading) * base.dz;
  const following = alignment * (pace < -.55 ? -1 : 1) >= .76;
  return { base, ahead, lateral, pace, alignment, following };
}

export function riderPassLeader(cars, rider) {
  const passing = cars.find(car => car.pass);
  if (passing) return passing;

  // Choose the front bumper nearest the rider, independent of spawn order.
  let leader;
  let nearest = Infinity;
  for (const car of cars) {
    const { ahead, lateral, following } = riderLanePosition(car, rider);
    const clearance = car.size.halfWidth + bikeHalfWidth + sideClearance;
    const gap = ahead - car.size.halfLength;
    if (following && ahead > 0 && ahead <= 25 && Math.abs(lateral) < clearance + .12 && gap < nearest) {
      leader = car;
      nearest = gap;
    }
  }
  return leader;
}

export function inRiderQueue(car, rider) {
  const { ahead, lateral, following } = riderLanePosition(car, rider);
  const clearance = car.size.halfWidth + bikeHalfWidth + sideClearance;
  return following && ahead > 0 && ahead <= 100 && Math.abs(lateral) < clearance + .12
    && (!car.pass || car.pass.phase === 'signaling');
}

export function passingPose(car, distance, targetShift) {
  const shift = car.laneShift ?? 0;
  const travel = Math.max(0, distance - car.distance);
  const slope = targetShift === 0 && car.pass?.aborting ? abortShiftSlope : shiftSlope;
  const change = Math.max(-travel * slope, Math.min(travel * slope, targetShift - shift));
  const nextShift = Math.abs(shift + change) < .001 ? 0 : shift + change;
  return { ...shiftedRoutePose(car.route, distance, nextShift), laneShift: nextShift };
}

export function oncomingConflict(other, opposing) {
  const { footprint: corridor, seconds } = opposing;
  const headsToward = pose => pose.dx * corridor.dx + pose.dz * corridor.dz < -.65;
  if (headsToward(other.footprint) && vehiclesOverlap(corridor, other.footprint)) return true;

  // Include cars that can reach the opposing lane from further down their route.
  const reach = other.distance + Math.max(other.speed, other.maxSpeed) * seconds;
  const { halfWidth, halfLength } = other.size;
  for (const section of other.route.sections) {
    if (section.start > reach) break;
    const start = Math.max(other.distance, section.start);
    const end = Math.min(reach, section.start + section.length);
    if (end < start || !headsToward(section)) continue;
    const middle = (start + end) / 2 - section.start;
    if (vehiclesOverlap(corridor, {
      x: section.x + middle * section.dx, z: section.z + middle * section.dz,
      dx: section.dx, dz: section.dz, halfWidth, halfLength: halfLength + (end - start) / 2,
    })) return true;
  }
  return false;
}

export function passingLaneConflict(other, car, plan) {
  const { shift, passSpeed } = plan;
  const remaining = plan.section.start + plan.section.length - car.distance;
  const mergeDistance = Math.min(plan.mergeDistance, Math.max(0, remaining));
  const approachSpeed = Math.min(car.speed, passSpeed);
  const otherSpeed = Math.max(other.speed, other.maxSpeed);
  const duration = mergeDistance / passSpeed + signalLead + 1;
  const size = {
    halfWidth: car.size.halfWidth + .22,
    halfLength: car.size.halfLength + Math.max(2.5, otherSpeed * .45),
  };
  const lane = shiftedRoutePose(car.route, car.distance, shift);
  const reach = otherSpeed * duration + mergeDistance + size.halfLength + other.size.halfLength;
  if ((other.x - lane.x) ** 2 + (other.z - lane.z) ** 2 > reach ** 2) return false;
  const check = (pose, footprint) => {
    const aligned = pose.dx * footprint.dx + pose.dz * footprint.dz > .65;
    return aligned && vehiclesOverlap(vehicleFootprint(pose, size), footprint);
  };
  if (check(lane, other.footprint)) return true;

  // Compare both cars at the same future time so a distant follower only
  // blocks the pass if it can close the gap while the lane is in use.
  for (let time = .4; time <= duration + .4; time += .4) {
    const distance = Math.min(other.distance + otherSpeed * time, other.queueStop ?? Infinity);
    if (distance > other.route.length) break;
    const travel = passSpeed * time - (passSpeed - approachSpeed) * Math.min(time, signalLead + .65);
    const pose = shiftedRoutePose(car.route, car.distance + Math.min(travel, mergeDistance), shift);
    const otherShift = other.pass?.phase === 'returning' ? 0
      : other.pass && !other.pass.aborting ? other.pass.shift : other.laneShift ?? 0;
    const next = passingPose(other, distance, otherShift);
    if (check(pose, vehicleFootprint(next, other.size))) return true;
  }
  return false;
}

function spaceForPass(car, section, lateral, ahead, riderSpeed, passSpeed, clearance, canOccupy, cars, plannedShift, mayPass = true) {
  const [left, right] = section?.laneBounds ?? [];
  if (left === undefined || passSpeed - riderSpeed < .8) return undefined;
  const margin = car.size.halfWidth + .24;
  const roadLeft = section.opposingLane?.[0] ?? left;
  const targets = (plannedShift === undefined ? [lateral - clearance - .25, lateral + clearance + .25] : [plannedShift])
    .filter(shift => shift >= roadLeft + margin && shift <= right - margin && Math.abs(lateral - shift) >= clearance + .12)
    .sort((a, b) => Number(a < left + margin) - Number(b < left + margin) || Math.abs(a) - Math.abs(b));
  const behind = car.size.halfLength + bikeHalfLength;
  let waiting;
  for (const shift of targets) {
    const shiftOut = Math.abs(shift - (car.laneShift ?? 0)) / shiftSlope;
    const shiftBack = Math.abs(shift) / shiftSlope;
    const end = section.start + section.length - 4;
    const pulloutGap = behind + shiftOut + (plannedShift === undefined ? 2.7 : 2);
    const passLength = (Math.max(ahead, pulloutGap) + behind + mergeGap(riderSpeed))
      * passSpeed / (passSpeed - riderSpeed);
    const retryReserve = car.passRetry ? passSpeed * retryGapBuffer : 0;
    const clearLength = passLength + retryReserve;
    const mergeDistance = clearLength + shiftBack + passSpeed * returnSignalLead;
    if (car.distance + mergeDistance > end) continue;
    // Keep enough following distance to steer around the rider once a gap opens.
    waiting ??= { pulloutGap };
    if (!mayPass) return waiting;
    if (ahead < pulloutGap) continue;
    const pose = shiftedRoutePose(car.route, car.distance + clearLength / 2, shift);
    const swept = vehicleFootprint(pose, {
      halfWidth: car.size.halfWidth + .18,
      halfLength: clearLength / 2 + car.size.halfLength,
    });
    if (!canOccupy(swept, car)) continue;
    let opposing;
    if (shift < left + margin) {
      const length = Math.min(end - car.distance, mergeDistance + passSpeed * signalLead);
      const lane = shiftedRoutePose(car.route, car.distance + length / 2, (roadLeft + left) / 2);
      opposing = {
        footprint: vehicleFootprint(lane, {
          halfWidth: (left - roadLeft) / 2,
          halfLength: length / 2 + car.size.halfLength,
        }),
        seconds: mergeDistance / passSpeed + signalLead + oncomingBuffer,
      };
      if (cars.some(other => other !== car && oncomingConflict(other, opposing))) continue;
    }
    const plan = { section, shift, opposing, pulloutGap, passSpeed, mergeDistance };
    if (cars.some(other => other !== car && passingLaneConflict(other, car, plan))) continue;
    return plan;
  }
  return waiting;
}

function readyToPass(car, plan, time) {
  const retry = car.passRetry;
  if (plan?.shift === undefined) {
    if (retry) retry.clearSince = undefined;
    return false;
  }
  if (!retry) return true;

  // A short opening or clear space on the other side doesn't carry over.
  if (retry.clearSince === undefined || retry.section !== plan.section
      || Math.sign(retry.shift) !== Math.sign(plan.shift) || Math.abs(retry.shift - plan.shift) > .35) {
    Object.assign(retry, { clearSince: time, section: plan.section, shift: plan.shift });
  }
  return time - retry.clearSince >= retryClearTime;
}

function mergeSpace(car, shift, distance, canOccupy) {
  for (let part = 1; part <= 4; part++) {
    const progress = part / 4;
    const pose = shiftedRoutePose(car.route, car.distance + distance * progress, shift * (1 - progress));
    if (!canOccupy(vehicleFootprint(pose, car.size), car)) return false;
  }
  return true;
}

function passGapClosed(car, rider, canOccupy, cars, endOfLane) {
  const { pass } = car;
  const { ahead, bodyGap, clearance, following, lateral, passSpeed, riderSpeed, shift } = rider;
  const gain = passSpeed - riderSpeed;
  if (!following || Math.abs(lateral - pass.shift) < clearance) return true;
  if (gain < .8 && ahead >= -bodyGap) return true;

  const passLength = Math.max(Math.abs(pass.shift - shift) / shiftSlope,
    Math.max(0, ahead + bodyGap + mergeGap(riderSpeed)) * passSpeed / Math.max(.8, gain));
  const mergeDistance = passLength + Math.abs(pass.shift) / shiftSlope + passSpeed * returnSignalLead;
  if (car.distance + mergeDistance > endOfLane) return true;

  const pose = shiftedRoutePose(car.route, car.distance + passLength / 2, pass.shift);
  const swept = vehicleFootprint(pose, {
    halfWidth: car.size.halfWidth + .18,
    halfLength: car.size.halfLength + passLength / 2,
  });
  if (!canOccupy(swept, car)) return true;
  const plan = { ...pass, passSpeed, mergeDistance };
  return cars.some(other => other !== car && (pass.opposing && oncomingConflict(other, pass.opposing)
    || passingLaneConflict(other, car, plan)));
}

function passMovement(car, rider, canOccupy, time, cars) {
  const pass = car.pass;
  const { shift, ahead, lateral, clearance, bodyGap, riderSpeed, passSpeed, section, following } = rider;
  const side = Math.sign(pass.shift);
  const endOfLane = pass.section.start + pass.section.length - 2.4;
  const roomToMerge = endOfLane - Math.abs(pass.shift) / shiftSlope;

  if (pass.phase === 'signaling' || pass.phase === 'passing' && Math.abs(shift) < .001) {
    const plan = following && section === pass.section && ahead > bodyGap
      && spaceForPass(car, section, lateral, ahead, riderSpeed, passSpeed, clearance, canOccupy, cars, pass.shift);
    if (plan?.shift === undefined) {
      car.pass = undefined;
      car.passRetry = {};
      return undefined;
    }
    Object.assign(pass, plan);
    if (time < pass.signalAt + signalLead) {
      return { shift: 0, signal: side, waitingToPullOut: true, stop: roomToMerge };
    }
    pass.phase = 'passing';
  }

  const mergeSeconds = Math.abs(shift) / shiftSlope / Math.max(1, car.speed);
  const closingDistance = Math.max(0, riderSpeed - car.speed) * mergeSeconds;
  const clearAhead = -ahead >= bodyGap + mergeGap(riderSpeed) + closingDistance;
  if (Math.abs(shift) > .001 && !pass.aborting && !clearAhead
      && passGapClosed(car, rider, canOccupy, cars, endOfLane)) {
    pass.aborting = true;
    pass.phase = 'passing';
  }
  const mergeDistance = Math.abs(shift) / (pass.aborting ? abortShiftSlope : shiftSlope);
  const behindGap = bodyGap + mergeGap(car.speed);
  const clearBehind = ahead >= behindGap
    + Math.max(0, car.speed - riderSpeed) * (mergeDistance / Math.max(1, car.speed) + returnSignalLead);
  const returnSpeed = Math.min(passSpeed, Math.max(1.5, riderSpeed - .55));
  const returnPlan = { section: pass.section, shift: 0, passSpeed: returnSpeed,
    mergeDistance: mergeDistance + returnSpeed * returnSignalLead };
  const canReturn = (pass.aborting ? clearBehind : clearAhead) && mergeSpace(car, shift, mergeDistance, canOccupy)
    && (!pass.aborting || !cars.some(other => other !== car && passingLaneConflict(other, car, returnPlan)));
  const backoffSpeed = canReturn ? returnSpeed : Math.max(0, Math.min(car.speed, riderSpeed - 2.5));
  const behindStop = car.distance + Math.max(0, ahead - behindGap);

  if (pass.phase === 'returning') {
    if (Math.abs(shift) < .001) {
      car.pass = undefined;
      car.passRetry = pass.aborting ? {} : undefined;
      return undefined;
    }
    if (canReturn) {
      const ready = time >= pass.signalAt + returnSignalLead;
      const stop = ready ? endOfLane : roomToMerge;
      return { shift: ready ? 0 : shift, signal: -side,
        speed: pass.aborting ? backoffSpeed : undefined,
        stop: pass.aborting ? Math.min(stop, behindStop) : stop };
    }
    pass.phase = 'passing';
  }

  if (Math.abs(shift) > .001 && canReturn) {
    pass.phase = 'returning';
    pass.signalAt = time;
    return { shift, signal: -side, speed: pass.aborting ? backoffSpeed : undefined,
      stop: pass.aborting ? Math.min(roomToMerge, behindStop) : roomToMerge };
  }

  if (pass.aborting) {
    return { shift, signal: 0, speed: backoffSpeed, stop: roomToMerge };
  }
  return { shift: pass.shift, signal: Math.abs(pass.shift - shift) > .065 ? side : 0, stop: roomToMerge };
}

export function riderPassingDecision(car, rider, canOccupy, time, cars, mayPass) {
  const { base, ahead, lateral, pace, alignment, following } = riderLanePosition(car, rider);
  const shift = car.laneShift ?? 0;
  const frontGap = car.size.halfLength + bikeHalfLength;
  const clearance = car.size.halfWidth + bikeHalfWidth + sideClearance;
  const sideGap = Math.abs(lateral - shift);
  const aligned = Math.min(1, Math.abs(car.footprint.dx * base.dx + car.footprint.dz * base.dz));
  const angle = Math.sqrt(1 - aligned ** 2);
  const needed = clearance + car.size.halfLength * angle;
  const bikeAligned = Math.min(1, Math.abs(alignment));
  const bodyGap = car.size.halfLength * aligned + car.size.halfWidth * angle
    + bikeHalfLength * bikeAligned + bikeHalfWidth * Math.sqrt(1 - bikeAligned ** 2);
  const nearby = ahead >= -frontGap - 2.2 && ahead <= 25 && sideGap <= clearance + 2.2 && following;
  const riderSpeed = Math.max(0, pace * alignment);
  const passSpeed = Math.min(6.1, Math.max(3, riderSpeed + 2.2), car.maxSpeed);
  const section = routeSectionAt(car.route, car.distance);
  let waitingGap = car.pass?.pulloutGap ?? 0;
  if (!car.pass) {
    const plan = nearby && ahead > frontGap && sideGap < clearance + .12
      ? spaceForPass(car, section, lateral, ahead, riderSpeed, passSpeed, clearance, canOccupy, cars, undefined, mayPass)
      : undefined;
    if (readyToPass(car, plan, time)) car.pass = { ...plan, phase: 'signaling', signalAt: time };
    waitingGap = plan?.pulloutGap ?? 0;
  }

  const movement = car.pass && passMovement(car, {
    shift, ahead, lateral, clearance, bodyGap, riderSpeed, passSpeed, section, following,
  }, canOccupy, time, cars);
  if (!movement && !nearby) return normalDriving;
  if (movement?.speed !== undefined) {
    return { engaged: true, ...movement };
  }

  if (movement?.waitingToPullOut || sideGap < needed + .12 && nearby) {
    const extraGap = movement?.waitingToPullOut ? 3.1 + Math.abs(car.pass.shift) / shiftSlope
      : movement ? 2 : 3.1 + Math.min(3.5, riderSpeed * .55);
    const gap = movement ? frontGap + extraGap : Math.max(frontGap + extraGap, waitingGap + .7);
    const followingRider = !movement || movement.waitingToPullOut;
    const speed = ahead <= 0 ? 0 : followingRider
      ? Math.min(car.maxSpeed, followingSpeed(car, riderSpeed, ahead - gap))
      : Math.min(passSpeed, Math.max(0, riderSpeed + (ahead - gap) * .88));
    const stopGap = Math.max(frontGap + 1.9, followingRider ? waitingGap + .4 : 0);
    return { engaged: true, speed, following: followingRider, shift: movement?.shift ?? 0, signal: movement?.signal ?? 0,
      stop: Math.min(movement?.stop ?? Infinity, car.distance + Math.max(0, ahead - stopGap)) };
  }

  return { engaged: true, speed: passSpeed, shift: movement?.shift ?? 0, signal: movement?.signal ?? 0,
    stop: Math.max(car.distance, movement?.stop ?? Infinity) };
}
