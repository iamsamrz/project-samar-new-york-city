import { MathUtils } from 'three';
import { groupPosition, sidewalkRoom } from './pedestrian-activity.js';
import { routePose, routeSectionAt } from './street-routes.js';
import { bellStartleStrength } from './humanoid-face.js';

const { clamp, damp } = MathUtils;

export function hearBikeBell(person, rider, time) {
  const dx = person.x - rider.x;
  const dz = person.z - rider.z;
  if (dx * dx + dz * dz > 11 ** 2) return;
  const ahead = dx * Math.sin(rider.heading) - dz * Math.cos(rider.heading);
  const side = dx * Math.cos(rider.heading) + dz * Math.sin(rider.heading);
  const noticesAt = time + .14 + (person.identity % 8) * .026;
  person.bell = {
    noticesAt,
    until: noticesAt + 2.9,
    strength: bellStartleStrength(Math.hypot(dx, dz), time < person.bell?.until),
    mayYield: ahead > -1.2 && Math.abs(side) < 5 && !person.crossing,
  };
}

function stepTarget(person, rider) {
  const section = routeSectionAt(person.route, person.distance);
  if (sidewalkRoom(person.route, person.distance, 1.4) < .99 ||
      person.stops.some(stop => Math.abs(stop.distance - person.distance) < 4)) return 0;
  const base = routePose(person.route, person.distance);
  const formed = groupPosition(person, person.distance, 0);
  const { sidewalkSide: side, sidewalkWidth: width } = section;
  const outwardX = -base.dz * side;
  const outwardZ = base.dx * side;
  const current = (formed.x - base.x) * outwardX + (formed.z - base.z) * outwardZ;
  const fromRider = (formed.x - rider.x) * outwardX + (formed.z - rider.z) * outwardZ;
  const direction = Math.sign(fromRider || 1);
  // The route follows the sidewalk 1.15 m from the curb. Leave room for shoulders at both edges.
  const target = clamp(current + direction * .88, -.75, width - 1.55);
  return Math.abs(target - current) > .16 ? (target - current) * side : 0;
}

export function updateBellReaction(person, rider, time, dt, clearStep) {
  const reaction = person.bell;
  const active = reaction && time >= reaction.noticesAt && time < reaction.until;
  person.bellAttention = active ? Math.atan2(rider.x - person.x, rider.z - person.z) : undefined;
  if (active && reaction.mayYield) reaction.target ??= stepTarget(person, rider);
  if (reaction && time >= reaction.until) person.bell = undefined;

  const before = person.bellOffset ?? 0;
  const desired = active && sidewalkRoom(person.route, person.distance, 1.4) > .95 ? reaction.target ?? 0 : 0;
  const next = before + clamp(damp(before, desired, 5, dt) - before, -1.05 * dt, 1.05 * dt);
  if (Math.abs(next - before) > .0001 && clearStep(groupPosition(person, person.distance, next))) {
    person.bellOffset = Math.abs(next) < .002 ? 0 : next;
  }
  const move = (person.bellOffset ?? 0) - before;
  person.sideStepSpeed = dt ? move / dt : 0;
  if (move) person.sideStepTravel = (person.sideStepTravel ?? 0) + Math.abs(move);
}
