const margin = .53;
const scanDuration = 1.04;
const clearDelay = .34;

export function bikeCrossingsAlong(route, lanes) {
  const crossings = [];
  for (const section of route.sections) {
    for (const lane of lanes) {
      const lateral = section.dx * lane.dz - section.dz * lane.dx;
      if (Math.abs(lateral) < .55) continue;
      const dx = section.x - lane.x;
      const dz = section.z - lane.z;
      const local = -(dx * lane.dz - dz * lane.dx) / lateral;
      // Check the unpainted bike-lane continuation through the intersection too.
      if (local < 0 || local > section.length) continue;
      const along = (dx + section.dx * local) * lane.dx + (dz + section.dz * local) * lane.dz;
      if (Math.abs(along) > lane.streetHalfLength + 2.1) continue;
      const center = section.start + local;
      const edge = lane.halfWidth / Math.abs(lateral);
      const entry = center - edge;
      const exit = center + edge;
      if (entry <= 0 || exit >= route.length) continue;
      crossings.push({
        lane, entry, exit, stop: entry - margin,
        nearCurb: Math.abs(entry - route.departureCurb) < 1.3,
        x: section.x + section.dx * local,
        z: section.z + section.dz * local,
        look: Math.atan2(lane.dx, lane.dz) + (lateral < 0 ? Math.PI : 0),
      });
    }
  }
  return crossings.sort((a, b) => a.entry - b.entry)
    .filter((item, index, all) => index === 0 || item.entry - all[index - 1].entry > .6);
}

export function bikeCrossingArrival(crossing, rider) {
  const dx = crossing.x - rider.x;
  const dz = crossing.z - rider.z;
  const speed = Math.abs(rider.speed ?? 0);
  if (speed < .45) return Infinity;
  const direction = Math.sign(rider.speed);
  const vx = Math.sin(rider.heading) * direction;
  const vz = -Math.cos(rider.heading) * direction;
  const ahead = dx * vx + dz * vz;
  const transverse = Math.abs(dx * vz - dz * vx);
  const lane = crossing.lane;
  const inLane = Math.abs((rider.x - lane.x) * lane.dz - (rider.z - lane.z) * lane.dx)
    < lane.halfWidth + 1.05;
  const aligned = Math.abs(vx * lane.dx + vz * lane.dz) > .68;
  return ahead >= 0 && transverse <= (inLane && aligned ? 2.05 : 1.35) ? ahead / speed : Infinity;
}

export function bikeCrossingHasConflict(crossing, rider, secondsToClear) {
  if ((crossing.x - rider.x) ** 2 + (crossing.z - rider.z) ** 2 < 2.2 ** 2) return true;
  return bikeCrossingArrival(crossing, rider) < Math.min(4.9, secondsToClear + 1.1);
}

export function checkBikeCrossing(person, crossings, rider, signalStop, time, retreatIsClear = () => true) {
  person.crossingAttention = undefined;
  person.inBikeLane = false;
  const crossing = crossings.find(item => person.distance <= item.exit + .34);
  if (!crossing || crossing.stop - person.distance > 1.45) {
    person.bikeCheck = undefined;
    person.crossingEscape = undefined;
    return Infinity;
  }
  let escape = person.crossingEscape;
  if (escape && Math.abs(escape.entry - crossing.entry) > .1) {
    escape = person.crossingEscape = undefined;
  }
  if (escape?.mode === 'retreat') {
    if (person.distance > crossing.stop + .015 && retreatIsClear(crossing.stop)) {
      person.crossingAttention = Math.atan2(rider.x - person.x, rider.z - person.z);
      return Infinity;
    }
    person.bikeCheck = undefined;
    escape = person.crossingEscape = person.distance >= crossing.entry
      ? { entry: crossing.entry, mode: 'hurry' } : undefined;
  }
  if (person.distance >= crossing.entry - .035) {
    person.inBikeLane = true;
    const remaining = crossing.exit + .34 - person.distance;
    const urgent = !escape && Math.abs(rider.speed) >= 5.3 && remaining > .15
      && bikeCrossingArrival(crossing, rider) < Math.min(2.35, remaining / Math.max(.75, person.speed) + .85);
    if (urgent) {
      const justEntered = crossing.nearCurb && person.distance < crossing.entry + .54
        && person.distance - crossing.stop < remaining;
      const retreat = justEntered && retreatIsClear(crossing.stop);
      escape = person.crossingEscape = {
        entry: crossing.entry, mode: retreat ? 'retreat' : 'hurry',
        stop: retreat ? crossing.stop : undefined,
      };
    }
    if (escape) person.crossingAttention = Math.atan2(rider.x - person.x, rider.z - person.z);
    return Infinity;
  }
  if (signalStop <= crossing.entry) {
    person.bikeCheck = undefined;
    return Infinity;
  }
  let check = person.bikeCheck;
  if (!check || Math.abs(check.entry - crossing.entry) > .1) {
    check = person.bikeCheck = { entry: crossing.entry, started: time };
  }
  const elapsed = time - check.started;
  const secondsToClear = (crossing.exit + .48 - crossing.stop) / Math.max(.75, person.maxSpeed);
  const conflict = bikeCrossingHasConflict(crossing, rider, secondsToClear);
  check.clearSince = conflict ? undefined : check.clearSince ?? time;
  if (elapsed < scanDuration) {
    person.crossingAttention = crossing.look + (elapsed < .41 ? 0 : Math.PI);
  } else if (conflict) {
    person.crossingAttention = Math.atan2(rider.x - person.x, rider.z - person.z);
  } else if (time - check.clearSince < clearDelay) {
    person.crossingAttention = crossing.look + Math.PI;
  }
  const waiting = elapsed < scanDuration || conflict || time - check.clearSince < clearDelay;
  return waiting ? Math.max(crossing.stop, person.distance) : Infinity;
}
