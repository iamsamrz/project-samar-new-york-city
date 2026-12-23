const greenDuration = 10;
const yellowDuration = 2.4;
const redBuffer = 1.6;
const approachDuration = greenDuration + yellowDuration + redBuffer;
const walkStart = approachDuration * 2;
const walkDuration = 7;
const crosswalkInset = 1.15;
const carNose = 2.48;

function coordinateKey(x, z) {
  return Math.round(x) + ':' + Math.round(z);
}

export function signalizedCrossings(crossings) {
  const junctions = new Map();
  for (const record of crossings) {
    const [x, z] = record;
    const key = coordinateKey(x, z);
    if (!junctions.has(key)) junctions.set(key, []);
    junctions.get(key).push(record);
  }

  const approachFor = new Map();
  const approaches = [];
  for (const [key, records] of junctions) {
    const legs = [];
    for (const record of [...records].sort((a, b) => b[4] - a[4] || a[2] - b[2] || a[3] - b[3])) {
      const [, , dx, dz] = record;
      if (!legs.some(leg => leg[2] * dx + leg[3] * dz > 0.966)) legs.push(record);
    }
    if (legs.length < 3 || legs[0][4] < 9.2) continue;
    const [, , mainX, mainZ] = legs[0];
    if (!legs.some(([, , dx, dz, width]) => width >= 7 && Math.abs(dx * mainX + dz * mainZ) < .72)) continue;

    const [x, z] = key.split(':').map(Number);
    const maxWidth = Math.max(...records.map(record => record[4]));
    // Give a pedestrian who starts on the last WALK frame time to reach the opposite curb.
    const clearDuration = Math.ceil((maxWidth + crosswalkInset * 2) / .84) + 1;
    const period = walkStart + walkDuration + clearDuration + redBuffer;
    const seed = Math.abs(Math.imul(x, 73856093) ^ Math.imul(z, 19349663));
    const controller = { key, period, clearDuration, offset: seed % 1009 / 1009 * period };
    for (const record of records) {
      const [cx, cz, dx, dz, width, offset] = record;
      const phase = Math.abs(dx * mainX + dz * mainZ) >= .72 ? 0 : 1;
      const approach = { x: cx, z: cz, dx, dz, width, offset, phase, controller };
      approachFor.set(record, approach);
      if (legs.includes(record)) approaches.push(approach);
    }
  }

  return {
    approaches,
    crossings: crossings.map(record => [...record, approachFor.get(record)]),
  };
}

export function intersectionStage(controller, seconds) {
  const time = (seconds + controller.offset) % controller.period;
  if (time >= walkStart) {
    const walkTime = time - walkStart;
    const walking = walkTime < walkDuration ? 'walk'
      : walkTime < walkDuration + controller.clearDuration ? 'clearance' : 'wait';
    return { phase: -1, vehicle: 'red', walking };
  }

  const phase = Math.floor(time / approachDuration);
  const stageTime = time - phase * approachDuration;
  const vehicle = stageTime < greenDuration ? 'green'
    : stageTime < greenDuration + yellowDuration ? 'yellow' : 'red';
  return { phase, vehicle, walking: 'wait' };
}

export function vehicleSignal(approach, seconds) {
  const stage = intersectionStage(approach.controller, seconds);
  return stage.phase === approach.phase ? stage.vehicle : 'red';
}

export function pedestrianSignal(approach, seconds) {
  return intersectionStage(approach.controller, seconds).walking;
}

function marker(routeSection, t, approach) {
  return { distance: routeSection.start + t, approach };
}

export function routeSignalStops(route, approaches, walking) {
  const stops = [];
  for (const approach of approaches) {
    const { x, z, dx, dz, width, offset } = approach;
    const nx = -dz;
    const nz = dx;
    for (const section of route.sections) {
      const into = section.dx * dx + section.dz * dz;
      const lateral = section.dx * nx + section.dz * nz;
      const startX = section.x - x;
      const startZ = section.z - z;
      const onApproach = startX * dx + startZ * dz;
      const acrossApproach = startX * nx + startZ * nz;

      if (walking) {
        if (Math.abs(lateral) < .61) continue;
        const curb = -Math.sign(lateral) * (width / 2 + crosswalkInset + .12);
        const t = (curb - acrossApproach) / lateral;
        if (t < 0 || t > section.length) continue;
        if (Math.abs(onApproach + t * into - offset) <= 3.8) stops.push(marker(section, t, approach));
        continue;
      }

      if (into > -.66) continue;
      const stopBar = offset + 2.15 + carNose;
      const t = (stopBar - onApproach) / into;
      if (t < 0 || t > section.length) continue;
      const lane = acrossApproach + t * lateral;
      if (lane < .25 && lane >= -width / 2 - .35) stops.push(marker(section, t, approach));
    }
  }

  return stops.sort((a, b) => a.distance - b.distance)
    .filter((stop, index, all) => index === 0 || stop.distance - all[index - 1].distance > 1.25);
}

export function stoppedBySignal(stops, distance, speed, seconds, walking) {
  for (const stop of stops) {
    if (stop.distance < distance - .005) continue;
    if (walking) return pedestrianSignal(stop.approach, seconds) === 'walk' ? Infinity : stop.distance;

    const aspect = vehicleSignal(stop.approach, seconds);
    const gap = stop.distance - distance;
    if (aspect === 'green') return Infinity;
    const committed = aspect === 'yellow' && speed > 3 && gap < speed ** 2 / (2 * 4.8);
    return committed ? Infinity : stop.distance;
  }
  return Infinity;
}
