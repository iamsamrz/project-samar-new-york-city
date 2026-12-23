import { passingPose, shiftedRoutePose } from './passing-traffic.js';
import { vehicleFootprint } from './vehicles.js';

const lookAheadDistance = 28;
const humpSpeed = 3.35;
const potholeSpeed = 4.25;
const avoidanceSpeed = 5.6;
const treadHalfWidth = .11;

function* upcomingHazards(car, rearAxle) {
  for (const section of car.route.sections) {
    if (section.start + section.length < car.distance - rearAxle - 1.5) continue;
    if (section.start > car.distance + lookAheadDistance) break;
    const feature = section.feature;
    if (!feature) continue;
    const dx = feature.x - section.x, dz = feature.z - section.z;
    const distance = section.start + dx * section.dx + dz * section.dz;
    const lateral = dz * section.dx - dx * section.dz;
    const entry = distance - feature.halfLength;
    const exit = distance + feature.halfLength;
    if (exit + rearAxle >= car.distance && entry < car.distance + lookAheadDistance) {
      yield { feature, section, lateral, entry, exit };
    }
  }
}

function tireCrosses(lateral, track, hazard) {
  return Math.abs(Math.abs(lateral - hazard.lateral) - track) < hazard.feature.halfWidth
    * (hazard.feature.kind === 'pothole' ? 1.09 : 1) + treadHalfWidth;
}

function approachSpeed(car, entry, crossingSpeed) {
  // Reach crossing speed before the front tire rolls onto the feature.
  const brakeDistance = Math.max(0, entry - car.distance - .55);
  return Math.sqrt(crossingSpeed ** 2 + 2 * 1.65 * brakeDistance);
}

function ease(distance, from, to) {
  const fraction = Math.max(0, Math.min(1, (distance - from) / (to - from)));
  return fraction ** 2 * (3 - 2 * fraction);
}

function shiftAt(distance, plan) {
  return (ease(distance, plan.start, plan.entry) - ease(distance, plan.exit, plan.end)) * plan.shift;
}

function avoidancePose(route, distance, plan) {
  const offset = shiftAt(distance, plan);
  const pose = shiftedRoutePose(route, distance, offset);
  const slope = (shiftAt(distance + .1, plan) - shiftAt(distance - .1, plan)) / .2;
  return { ...pose, yaw: pose.yaw - Math.atan(slope), laneShift: offset };
}

export function drivingPose(car, distance, driving) {
  return driving.avoidance ? avoidancePose(car.route, distance, driving.avoidance) : passingPose(car, distance, driving.shift);
}

function clearAvoidance(car, plan, canAvoid) {
  const { section, start, end } = plan;
  const [left, right] = section.travelLane;
  const steps = Math.ceil((end - start) / .67);
  for (let step = 0; step <= steps; step++) {
    const distance = start + step * (end - start) / steps;
    const pose = avoidancePose(car.route, distance, plan);
    const footprint = vehicleFootprint(pose, car.size);
    const across = Math.abs(footprint.dx * section.dz - footprint.dz * section.dx);
    const along = Math.abs(footprint.dx * section.dx + footprint.dz * section.dz);
    const edge = car.size.halfWidth * along + car.size.halfLength * across + .09;
    if (pose.laneShift - edge < left || pose.laneShift + edge > right || !canAvoid(footprint, car)) return false;
  }
  return true;
}

function planAvoidance(car, hazard, frontAxle, rearAxle, track, canAvoid) {
  const { feature, lateral, section } = hazard;
  if (!section.travelLane) return undefined;
  const nearestTire = lateral < 0 ? -track : track;
  const clearance = feature.halfWidth * 1.09 + treadHalfWidth + .07;
  const center = lateral - nearestTire;
  const shifts = [center - clearance, center + clearance].sort((a, b) => Math.abs(a) - Math.abs(b));
  const entry = hazard.entry - frontAxle - .25;
  const exit = hazard.exit + rearAxle + .25;
  for (const shift of shifts) {
    if (Math.abs(shift) > 1 || tireCrosses(shift, track, hazard)) continue;
    const ramp = Math.max(5.4, Math.abs(shift) / .105);
    const start = entry - ramp, end = exit + ramp;
    if (start < Math.max(car.distance, section.start + .4) || end > section.start + section.length - .4) continue;
    const plan = { feature, section, shift, entry, exit, start, end };
    if (clearAvoidance(car, plan, canAvoid)) return plan;
  }
  return undefined;
}

export function roadHazardDecision(car, passing, canAvoid) {
  const { halfLength, halfWidth, frontAxle = halfLength * .62, rearAxle = halfLength * .62,
    track = halfWidth * .71 } = car.size;
  if (car.potholePlan && car.distance >= car.potholePlan.end) car.potholePlan = undefined;
  if (car.potholePlan && car.distance <= car.potholePlan.start
      && !clearAvoidance(car, car.potholePlan, canAvoid)) car.potholePlan = undefined;

  let speed = Infinity;
  for (const hazard of upcomingHazards(car, rearAxle)) {
    const targetShift = car.potholePlan ? shiftAt((hazard.entry + hazard.exit) * .5, car.potholePlan) : passing.shift;
    if (hazard.feature.kind === 'hump') {
      if (tireCrosses(targetShift, track, hazard) || tireCrosses(car.laneShift ?? 0, track, hazard)) {
        speed = Math.min(speed, approachSpeed(car, hazard.entry - frontAxle, humpSpeed));
      }
      continue;
    }
    if (car.potholePlan?.feature === hazard.feature) {
      speed = Math.min(speed, approachSpeed(car, car.potholePlan.start, avoidanceSpeed));
      continue;
    }
    if (!tireCrosses(targetShift, track, hazard)
        && (!car.pass || !tireCrosses(car.laneShift ?? 0, track, hazard))) continue;
    const plan = !car.pass && !car.potholePlan && !car.laneShift
      && planAvoidance(car, hazard, frontAxle, rearAxle, track, canAvoid);
    if (plan) car.potholePlan = plan;
    speed = Math.min(speed, plan
      ? approachSpeed(car, plan.start, avoidanceSpeed)
      : approachSpeed(car, hazard.entry - frontAxle, potholeSpeed));
  }
  return { speed, shift: passing.shift, avoidance: car.potholePlan };
}
