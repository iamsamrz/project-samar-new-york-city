import { MathUtils } from 'three';

const { damp, smoothstep } = MathUtils;

export function approachingIntersection(crossings, x, z, heading) {
  const forwardX = Math.sin(heading);
  const forwardZ = -Math.cos(heading);
  return crossings.some(([cx, cz, dx, dz, width, offset]) => {
    if (dx * forwardX + dz * forwardZ > -.58) return false;
    const along = (x - cx) * dx + (z - cz) * dz;
    const across = (x - cx) * -dz + (z - cz) * dx;
    return along >= -3 && along <= offset + 13 && Math.abs(across) <= width / 2 + 1;
  });
}

export function lateralManeuver(road, parkedCars, { x, z, heading, speed, steering }) {
  if (!road || road.segment.kind !== 1 || speed < 1 || !steering) return {};
  const { segment } = road;
  const forwardX = Math.sin(heading);
  const forwardZ = -Math.cos(heading);
  const alignment = (forwardX * (segment.bx - segment.ax) + forwardZ * (segment.bz - segment.az)) / segment.length;
  if (Math.abs(alignment) < .87) return {};
  const lateral = (x - road.x) * -forwardZ + (z - road.z) * forwardX;
  const room = segment.width / 2 - lateral * steering;
  const lookAhead = Math.max(11, speed * 1.5 + 4);
  let gap = Infinity;
  for (const [carX, carZ, yaw] of parkedCars) {
    const dx = carX - x;
    const dz = carZ - z;
    const ahead = dx * forwardX + dz * forwardZ;
    if (ahead <= 0 || ahead > lookAhead || ahead >= gap) continue;
    const across = dx * -forwardZ + dz * forwardX;
    if (Math.abs(across) > 2.55 || across * steering > .55) continue;
    if (Math.abs(Math.sin(yaw) * forwardX + Math.cos(yaw) * forwardZ) < .85) continue;
    gap = ahead;
  }
  if (gap < 2.8 + speed * .48) return { urgent: true };
  return { passing: gap < Infinity && room > 1.3, laneChange: segment.lanes >= 2 && room > 2.35 };
}

export function makeTurnSignal() {
  let direction = 0;
  let pending = false;
  let time = 0;
  let signal = 0;
  let shoulder = 0;
  let lateral = false;
  let settleTime = 0;

  return {
    step({ steering, intersection, steady, laneChange, passing, urgent }, dt) {
      settleTime = Math.max(0, settleTime - dt);
      if (steering !== direction) {
        direction = steering;
        time = 0;
        lateral = passing || (!intersection && laneChange);
        pending = steering !== 0 && steady && (lateral ? settleTime === 0 : intersection);
      }
      if (!steady || urgent) pending = false;
      time += dt;
      const check = smoothstep(time, .11, .26) * (1 - smoothstep(time, .33, .51));
      shoulder = damp(shoulder, pending && lateral ? direction * check : 0, steady ? 22 : 32, dt);
      const signalTime = lateral ? time - .29 : time;
      const extend = smoothstep(signalTime, .09, .24) * (1 - smoothstep(signalTime, .47, .65));
      signal = damp(signal, pending ? direction * extend : 0, steady ? 23 : 30, dt);
      const turn = pending && signalTime < .74 ? (time < .09 ? steering * .25 : 0) : steering;
      // Let the rider straighten the bike after moving sideways without starting another signal.
      if (pending && lateral && signalTime >= .74 && signalTime - dt < .74) settleTime = 1.45;
      return { steering: turn, signal, shoulder };
    },
    reset() {
      direction = time = signal = shoulder = settleTime = 0;
      pending = lateral = false;
    },
  };
}
