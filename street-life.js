import { makePedestrians } from './pedestrians.js';
import { pickPedestrianModel } from './pedestrian-cast.js';
import { makeVehicles, vehicleFootprint, vehicleSize, vehiclesOverlap } from './vehicles.js';
import { crossingRoute, motorLane, routePose, streetGraph, streetRoute } from './street-routes.js';
import { pedestrianSignal, routeSignalStops, stoppedBySignal, vehicleSignal } from './signal-cycle.js';
import { bikeLaneFootprint } from './street-lanes.js';
import { bikeYieldDistance, riderBikeApproach, upcomingTurn } from './turning-traffic.js';
import { makeVehicleSuspension } from './vehicle-suspension.js';
import { roadSuspensionOffset } from './road-surface.js';
import { driverVariation, followingSpeed, inRiderQueue, oncomingConflict, passingLaneConflict,
  riderFootprint, riderPassLeader, riderPassingDecision } from './passing-traffic.js';
import { drivingPose, roadHazardDecision } from './road-hazard-driving.js';
import { groupPosition, groupStartDistance, sidewalkRoom, updatePhoneCheck, updateWalkingGroups,
  walkingGroup } from './pedestrian-activity.js';
import { makeDialoguePlaylist } from './pedestrian-dialogue.js';
import { hearBikeBell, updateBellReaction } from './pedestrian-bell.js';
import { bikeCrossingsAlong, checkBikeCrossing } from './pedestrian-crossing.js';

const carCount = 23;
const peopleCount = 46;
const localRadius = 245;
const queueMotionSpeed = .16;
const angleDifference = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

function distanceSquared(a, b) {
  return (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
}

function queueStop(car, leader, lane) {
  if (!lane || car === leader) return Infinity;
  const base = routePose(car.route, car.distance);
  const dx = lane.x - base.x;
  const dz = lane.z - base.z;
  const ahead = dx * base.dx + dz * base.dz;
  const aligned = base.dx * lane.dx + base.dz * lane.dz;
  if (aligned < .85 || ahead <= 0 || ahead > 32 || Math.abs(dx * base.dz - dz * base.dx) > 1.5) return Infinity;
  // Leave space in the original lane while its driver is out passing.
  const followGap = car.size.halfLength + leader.size.halfLength + 4.6;
  return car.distance + Math.max(0, ahead - followGap);
}

function waitingForQueueStart(car, leader, leadSpeed, time) {
  if (leader === undefined || car.speed > queueMotionSpeed) {
    car.queueStart = undefined;
    return false;
  }
  if (!car.queueStart && leadSpeed > queueMotionSpeed) return false;
  if (car.queueStart?.leader !== leader) car.queueStart = { leader };

  // A brief roll followed by another stop restarts the driver's reaction.
  const start = car.queueStart;
  if (leadSpeed <= queueMotionSpeed) {
    start.movingSince = undefined;
    return true;
  }
  start.movingSince ??= time;
  // Use the driver's identity so their reaction time stays fixed between stops.
  const variation = driverVariation(car.identity, 2654435761);
  const reactionTime = .38 + .26 * variation;
  return time - start.movingSince < reactionTime;
}

function roadDistance(road, x, z) {
  const dx = road.b.x - road.a.x;
  const dz = road.b.z - road.a.z;
  const t = Math.min(1, Math.max(0, ((x - road.a.x) * dx + (z - road.a.z) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - road.a.x - dx * t, z - road.a.z - dz * t);
}

export function makeStreetLife(scene, city, streetscape) {
  const sampleRoad = (x, z) => city.roadFeatureHeightAt?.(x, z) ?? roadSuspensionOffset(x, z);
  const drawCars = makeVehicles(scene, carCount, true, sampleRoad);
  const drawPeople = makePedestrians(scene, peopleCount);
  const cars = [];
  const people = [];
  const nextScene = makeDialoguePlaylist();
  let roads = [];
  let walkable = [];
  let closeRoads = [];
  let closeWalks = [];
  let refreshed = -Infinity;
  let clock = 0;
  let lastBell = -Infinity;
  let signalTime = 0;
  let approaches = [];
  let parked = [];
  let bikeLanes = [];
  let crossingCache = new WeakMap();
  let visible = false;
  let previousCenter = { x: Infinity, z: Infinity };

  function reset() {
    cars.length = 0;
    people.length = 0;
    roads = [];
    walkable = [];
    closeRoads = [];
    closeWalks = [];
    refreshed = -Infinity;
    lastBell = -Infinity;
    drawCars([]);
    drawPeople([]);
    visible = false;
  }

  function updateGraph(rider) {
    const segments = city.streetsInRange(rider.x, rider.z, 335);
    const graph = streetGraph(segments);
    bikeLanes = segments.map(bikeLaneFootprint).filter(Boolean);
    crossingCache = new WeakMap();
    const nearby = graph.filter(road => roadDistance(road, rider.x, rider.z) < localRadius);
    roads = nearby.filter(road => road.layout.forward !== null || road.layout.backward !== null);
    walkable = nearby.filter(road => road.kind === 1);
    closeRoads = roads.filter(road => roadDistance(road, rider.x, rider.z) < 126);
    closeWalks = walkable.filter(road => roadDistance(road, rider.x, rider.z) < 112);
    refreshed = clock;
    previousCenter = { x: rider.x, z: rider.z };
  }

  function stopsFor(route, walking) {
    return route.crossingStops ?? routeSignalStops(route, approaches, walking);
  }

  function canOccupy(footprint, except) {
    return !cars.some(other => other !== except && vehiclesOverlap(footprint, other.footprint))
      && !parked.some(other => vehiclesOverlap(footprint, other))
      // Cars can cross a bike lane at a junction but cannot follow it.
      && !bikeLanes.some(lane => Math.abs(lane.dx * footprint.dx + lane.dz * footprint.dz) > .87
        && vehiclesOverlap(footprint, lane));
  }

  function spawn(rider, walking) {
    const candidates = walking ? walkable : roads;
    const close = walking ? closeWalks : closeRoads;
    if (!candidates.length) return undefined;
    const crossings = walking ? streetscape.crossings() : [];
    const others = walking ? people : cars;

    for (let attempt = 0; attempt < 14; attempt++) {
      const pool = close.length && Math.random() < 0.78 ? close : candidates;
      const road = pool[Math.floor(Math.random() * pool.length)];
      const forward = walking || (motorLane(road, road.a) !== null && motorLane(road, road.b) !== null)
        ? Math.random() < .5 : motorLane(road, road.a) !== null;
      const crossing = crossings.length > 0 && Math.random() < 0.16;
      const route = crossing
        ? crossingRoute(crossings[Math.floor(Math.random() * crossings.length)], forward ? 1 : -1)
        : streetRoute(road, forward ? road.a : road.b, walking, Math.random() < 0.5 ? 1 : -1);
      if (route.length < (walking ? 12 : 35)) continue;
      const distance = Math.random() * (crossing ? 8 : Math.min(39, route.length * 0.45));
      const pose = routePose(route, distance);
      const away = distanceSquared(pose, rider);
      if (away < (walking ? 6 ** 2 : 17 ** 2) || away > localRadius ** 2) continue;
      if (visible && away < 55 ** 2) {
        const ahead = (pose.x - rider.x) * Math.sin(rider.heading) - (pose.z - rider.z) * Math.cos(rider.heading);
        if (ahead > Math.sqrt(away) * 0.72) continue;
      }
      if (others.some(agent => distanceSquared(pose, agent) < (walking ? 1.25 : 7) ** 2)) continue;
      if ((walking ? cars : people).some(agent => distanceSquared(pose, agent) < 2.3 ** 2)) continue;
      const stops = stopsFor(route, walking);
      const entersAgainstSignal = stops.some(stop => {
        const passed = distance - stop.distance;
        if (passed < 0 || passed > stop.approach.offset * 2 + 4) return false;
        return walking ? pedestrianSignal(stop.approach, signalTime) !== 'walk'
          : vehicleSignal(stop.approach, signalTime) === 'red';
      });
      if (entersAgainstSignal) continue;
      const identity = Math.floor(Math.random() * 900000);
      const size = walking ? undefined : vehicleSize(pose.x, pose.z, identity);
      const footprint = size && vehicleFootprint(pose, size);
      if (footprint && !canOccupy(footprint)) continue;
      const maxSpeed = walking ? 0.86 + Math.random() * 0.85 : 5.5 + Math.random() * 4.25;
      const agent = {
        ...pose, route, distance, crossing, maxSpeed, stops, size, footprint,
        speed: maxSpeed * (0.7 + Math.random() * 0.3),
        identity,
        scale: walking ? .96 + Math.random() * .10 : .85 + Math.random() * .25,
        braking: false,
      };
      if (!walking && cars.some(car => car.pass && car.pass.phase !== 'signaling'
          && (car.pass.opposing && oncomingConflict(agent, car.pass.opposing)
            || passingLaneConflict(agent, car, car.pass)))) continue;
      if (walking) agent.model = pickPedestrianModel(identity, pose, others);
      return agent;
    }
    return undefined;
  }

  function driverLimits(car, rider, passing, motion, clearPath) {
    let speed = car.maxSpeed;
    let stop = Infinity;
    let following = false;
    const queued = inRiderQueue(car, rider);
    const { dx: frontX, dz: frontZ } = car.footprint;
    let leader = queued && passing.following ? null : undefined;
    let nearestLead = leader === null ? (rider.x - car.x) * frontX + (rider.z - car.z) * frontZ : Infinity;
    function slowFor(other, width, buffer, horizon) {
      const dx = other.x - car.x;
      const dz = other.z - car.z;
      const ahead = dx * frontX + dz * frontZ;
      if (ahead <= 0 || ahead > horizon || Math.abs(dx * frontZ - dz * frontX) > width) return;
      speed = Math.min(speed, Math.max(0, (ahead - buffer) * 1.05));
    }
    for (const other of cars) {
      if (other === car) continue;
      const alignment = frontX * other.footprint.dx + frontZ * other.footprint.dz;
      if (alignment < .85) continue;
      const width = car.size.halfWidth + other.size.halfWidth;
      const length = car.size.halfLength + other.size.halfLength;
      if (!queued) {
        slowFor(other, width, length + .65, 16);
        continue;
      }
      const dx = other.x - car.x;
      const dz = other.z - car.z;
      const ahead = dx * frontX + dz * frontZ;
      const gap = ahead - length;
      if (ahead <= 0 || gap > 26 || Math.abs(dx * frontZ - dz * frontX) > width) continue;
      if (ahead < nearestLead) {
        leader = other;
        nearestLead = ahead;
      }
      speed = Math.min(speed, followingSpeed(car, other.speed * alignment, gap - 3.4));
      stop = Math.min(stop, car.distance + Math.max(0, gap - 1.65));
      following = true;
    }
    for (const person of people) slowFor(person, 1.5, 3.8, 13);
    if (!passing.engaged) slowFor(rider, 1.6, 4.0, 15);
    // Brake along the path, including where a turning car crosses another lane.
    const lookAhead = Math.min(car.route.length - car.distance, Math.max(2.6, car.speed * .96));
    for (let step = 1.25; step <= lookAhead; step += 1.25) {
      const pose = drivingPose(car, car.distance + step, motion);
      if (clearPath(vehicleFootprint(pose, car.size), car)) continue;
      speed = Math.min(speed, Math.sqrt(7.2 * Math.max(0, step - .9)));
      break;
    }
    return { speed, stop, following, leader };
  }

  function walkerSpeed(person, rider) {
    if (distanceSquared(person, rider) < (person.inBikeLane ? .75 : 1.15) ** 2) return 0;
    if (!person.inBikeLane && person.crossing && person.distance > 7.7 && person.distance < 10.8) {
      for (const car of cars) {
        if (car.speed > 3 && distanceSquared(car, person) < 9 ** 2) return 0;
      }
    }
    const hurry = person.crossingEscape?.mode === 'hurry';
    let speed = hurry ? Math.max(person.socialSpeed, Math.min(2.75, person.maxSpeed * 1.65 + .32))
      : person.socialSpeed;
    const dx = Math.sin(person.yaw);
    const dz = Math.cos(person.yaw);
    for (const other of people) {
      if (!other.talking || other.group === person.group || other.speed > .3) continue;
      const x = other.x - person.x;
      const z = other.z - person.z;
      const ahead = x * dx + z * dz;
      if (ahead > 0 && ahead < 1.7 && Math.abs(x * dz - z * dx) < .68) {
        speed = Math.min(speed, Math.max(0, (ahead - .72) * 1.7));
      }
    }
    return speed;
  }

  function advance(agent, speed, dt, walking, traffic) {
    const current = agent.distance;
    if (walking && traffic.retreatTo !== undefined) {
      const remaining = current - traffic.retreatTo;
      const reverseSpeed = Math.min(1.24, (agent.retreatSpeed ?? 0) + 5.6 * dt, Math.sqrt(Math.max(0, remaining) * 8));
      const distance = Math.max(traffic.retreatTo, current - reverseSpeed * dt);
      const pose = groupPosition(agent, distance);
      agent.distance = distance;
      agent.speed = agent.retreatSpeed = distance - traffic.retreatTo > .006 ? reverseSpeed : 0;
      agent.x = pose.x;
      agent.z = pose.z;
      return;
    }
    if (walking) agent.retreatSpeed = 0;
    const barrier = Math.min(traffic?.stop ?? Infinity, agent.groupStop ?? Infinity,
      stoppedBySignal(agent.stops, current, agent.speed, signalTime, walking));
    const gap = Math.max(0, barrier - current);
    const deceleration = walking ? 4 : 7.3;
    if (Number.isFinite(barrier)) speed = Math.min(speed, Math.sqrt(2 * deceleration * gap), gap * 1.8);
    // Brake gently in the queue, with stronger braking available near a hard stop.
    const brakingRate = traffic?.following ? Math.min(deceleration,
      Math.max(2.8, agent.speed ** 2 / (2 * Math.max(.05, gap)))) : deceleration;
    // A different seed keeps quick reactions independent of quick acceleration.
    const acceleration = walking ? traffic.hurry ? 5.8 : 3 : (traffic.following ? 1.8 : 2.8)
      + .8 * (driverVariation(agent.identity, 2246822519) - .5);
    const rate = speed < agent.speed ? brakingRate : acceleration;
    const step = Math.sign(speed - agent.speed) * Math.min(Math.abs(speed - agent.speed), rate * dt);
    agent.braking = traffic?.following ? step < -.45 * dt : speed < agent.speed - .75;
    const nextSpeed = agent.speed + step;
    const proposed = current + nextSpeed * dt;
    const atBarrier = Number.isFinite(barrier) && (gap <= .023 || proposed >= barrier);
    const distance = atBarrier ? Math.max(current, barrier) : Math.min(agent.route.length, proposed);
    const pose = walking ? groupPosition(agent, distance) : drivingPose(agent, distance, traffic);
    const shifted = !walking && (pose.laneShift !== 0 || agent.laneShift);
    const desiredYaw = shifted && distance > current + .002
      ? Math.atan2(pose.x - agent.x, pose.z - agent.z) : pose.yaw;
    const delta = angleDifference(desiredYaw, agent.yaw);
    const steer = (walking ? 9.5 : 5.7) * dt;
    const yaw = agent.yaw + Math.min(steer, Math.max(-steer, delta));
    if (!walking) {
      const footprint = vehicleFootprint({ ...pose, yaw }, agent.size);
      const midpoint = drivingPose(agent, (current + distance) / 2, traffic);
      const sweep = vehicleFootprint({ ...midpoint, yaw: (agent.yaw + yaw) / 2 }, agent.size);
      const rider = traffic.rider;
      const hitsRider = (vehiclesOverlap(footprint, rider) || vehiclesOverlap(sweep, rider))
        && distanceSquared(footprint, rider) <= distanceSquared(agent, rider);
      if (hitsRider || !traffic.clearPath(footprint, agent) || !traffic.clearPath(sweep, agent)) {
        agent.acceleration = dt > 0 ? -agent.speed / dt : 0;
        agent.speed = 0;
        agent.braking = true;
        return;
      }
      const travel = Math.hypot(pose.x - agent.x, pose.z - agent.z);
      if (travel > .0001) {
        const turn = angleDifference(yaw, agent.yaw);
        agent.wheelTravel = (agent.wheelTravel ?? 0) + travel;
        agent.wheelTurn = (agent.wheelTurn ?? 0) + turn;
        const curvature = Math.max(-.22, Math.min(.22, turn / travel));
        const previousCurvature = agent.wheelCurvature ?? 0;
        agent.wheelCurvature = previousCurvature + (curvature - previousCurvature) * (1 - Math.exp(-dt * 12));
      }
      agent.footprint = footprint;
      agent.laneShift = pose.laneShift;
    }
    agent.distance = distance;
    const actualSpeed = atBarrier ? 0 : nextSpeed;
    if (!walking && dt > 0) agent.acceleration = (actualSpeed - agent.speed) / dt;
    agent.speed = actualSpeed;
    agent.yaw = yaw;
    agent.x = pose.x;
    agent.z = pose.z;
  }

  function addCompanions(leader, rider, available) {
    if (available <= 0 || leader.crossing || Math.random() > .47 ||
      sidewalkRoom(leader.route, leader.distance, 2.2) < .99 ||
      leader.stops.some(stop => Math.abs(stop.distance - leader.distance) < 6)) return;
    const group = walkingGroup(clock);
    const slots = Math.min(available, Math.random() < .33 ? 2 : 1);
    for (let slot = 1; slot <= slots; slot++) {
      const distance = groupStartDistance(leader.distance, slot);
      const agent = { ...leader, group, groupSlot: slot, distance };
      const pose = groupPosition(agent, distance);
      if (distanceSquared(pose, rider) < 6 ** 2 || people.some(person => distanceSquared(pose, person) < .94 ** 2)
        || cars.some(car => distanceSquared(pose, car) < 2.3 ** 2)) break;
      const identity = Math.floor(Math.random() * 900000);
      Object.assign(agent, pose, {
        identity, model: pickPedestrianModel(identity, pose, people),
        scale: .96 + Math.random() * .10, maxSpeed: group.pace + .25,
      });
      people.push(agent);
      leader.group = group;
      leader.groupSlot = 0;
    }
    if (leader.group) {
      leader.maxSpeed = Math.max(leader.maxSpeed, group.pace);
      Object.assign(leader, groupPosition(leader, leader.distance));
    }
  }

  function replenish(list, count, rider, walking, budget) {
    for (let i = list.length - 1; i >= 0; i--) {
      const agent = list[i];
      if (agent.distance >= agent.route.length - 0.025 || distanceSquared(agent, rider) > (localRadius + 25) ** 2) {
        list.splice(i, 1);
      }
    }
    for (let i = 0; i < budget && list.length < count; i++) {
      const agent = spawn(rider, walking);
      if (agent) {
        list.push(agent);
        if (walking) addCompanions(agent, rider, count - list.length);
      }
    }
  }

  return {
    reset,
    actors: { cars, people },
    ringBell(rider) {
      if (clock - lastBell < .52) return false;
      lastBell = clock;
      for (const person of people) hearBikeBell(person, rider, clock);
      return true;
    },
    update(rider, dt, time = clock + dt) {
      if (!rider) {
        if (visible) reset();
        return;
      }
      clock += dt;
      signalTime = time;
      parked = streetscape.parkedFootprints();
      const controlled = streetscape.approaches();
      if (approaches !== controlled) {
        approaches = controlled;
        for (const car of cars) car.stops = stopsFor(car.route, false);
        for (const person of people) person.stops = stopsFor(person.route, true);
      }
      if (clock - refreshed > 1.6 || distanceSquared(previousCenter, rider) > 52 ** 2) updateGraph(rider);
      replenish(cars, carCount, rider, false, visible ? 2 : carCount);
      replenish(people, peopleCount, rider, true, visible ? 3 : peopleCount);
      const riderApproach = riderBikeApproach(rider, bikeLanes);
      const bicycle = riderFootprint(rider);
      const riderBuffer = { ...bicycle, halfWidth: bicycle.halfWidth + 1.15, halfLength: bicycle.halfLength + .6 };
      function canAvoid(footprint, car) {
        return canOccupy(footprint, car) && !vehiclesOverlap(footprint, riderBuffer)
          && !bikeLanes.some(lane => vehiclesOverlap(footprint, lane))
          && !people.some(person => vehiclesOverlap(footprint,
            { x: person.x, z: person.z, dx: 0, dz: 1, halfWidth: .45, halfLength: .45 }));
      }
      const passLeader = riderPassLeader(cars, rider);
      const originalLane = passLeader?.pass && routePose(passLeader.route, passLeader.distance);
      const speeds = new Map(cars.map(car => [car, car.speed]));
      for (const car of cars) car.queueStop = queueStop(car, passLeader, originalLane);
      for (const car of cars) {
        const turn = upcomingTurn(car);
        car.turn = turn;
        const passing = riderPassingDecision(car, rider, canOccupy, clock, cars, car === passLeader && !car.potholePlan);
        const signal = car.pass ? passing.signal : turn?.side;
        if (signal !== car.signal) {
          car.signal = signal;
          car.signalStarted = clock;
        }
        const motion = roadHazardDecision(car, passing, canAvoid);
        const clearPath = motion.avoidance ? canAvoid : canOccupy;
        const driving = driverLimits(car, rider, passing, motion, clearPath);
        let speed = Math.min(passing.speed, driving.speed, motion.speed);
        const leadSpeed = driving.leader === null ? Math.abs(rider.speed ?? 0) : speeds.get(driving.leader);
        if (waitingForQueueStart(car, driving.leader, leadSpeed, clock)) speed = 0;
        if (turn) speed = Math.min(speed, 4.5 + Math.max(0, turn.start - car.distance) * .34);
        advance(car, speed, dt, false, {
          stop: Math.min(passing.stop, driving.stop, car.queueStop, bikeYieldDistance(car, turn, riderApproach)),
          following: passing.following || driving.following || motion.speed < car.maxSpeed,
          shift: motion.shift, avoidance: motion.avoidance, clearPath, rider: bicycle,
        });
      }
      updateWalkingGroups(people, clock, signalTime, rider, nextScene);
      for (const person of people) {
        const route = person.route;
        if (!crossingCache.has(route)) crossingCache.set(route, bikeCrossingsAlong(route, bikeLanes));
        const signalStop = stoppedBySignal(person.stops, person.distance, person.speed, signalTime, true);
        const stop = checkBikeCrossing(person, crossingCache.get(route), rider, signalStop, clock, target => {
          const middle = groupPosition(person, (person.distance + target) / 2);
          const corridor = { ...middle, halfWidth: .36, halfLength: .36 + (person.distance - target) / 2 };
          if (vehiclesOverlap(corridor, bicycle) || cars.some(car => vehiclesOverlap(corridor, car.footprint))
            || parked.some(car => vehiclesOverlap(corridor, car))) return false;
          return !people.some(other => other !== person && vehiclesOverlap(corridor, {
            x: other.x, z: other.z, dx: 0, dz: 1, halfWidth: .27, halfLength: .27,
          }));
        });
        updateBellReaction(person, rider, clock, dt, position => {
          if (distanceSquared(position, rider) < .95 ** 2) return false;
          if (people.some(other => other !== person && distanceSquared(position, other) < .71 ** 2 &&
            distanceSquared(position, other) < distanceSquared(person, other))) return false;
          return canOccupy({ ...position, halfWidth: .31, halfLength: .31 });
        });
        const escape = person.crossingEscape;
        const { x, z } = person;
        advance(person, walkerSpeed(person, rider), dt, true, {
          stop, hurry: escape?.mode === 'hurry', retreatTo: escape?.stop,
        });
        if (dt > 0) {
          person.vx = (person.x - x) / dt;
          person.vz = (person.z - z) / dt;
        }
        updatePhoneCheck(person, clock, signalTime);
      }
      drawCars(cars.map(car => [
        car.x, car.z, car.yaw, car.identity, car.braking || car.speed < .45,
        car.signal && (clock - car.signalStarted) % .74 < .38 ? car.signal : 0,
        car.wheelTravel, car.wheelTurn, car.wheelCurvature,
        car.suspension ??= makeVehicleSuspension(), car.speed, car.acceleration,
      ]), dt);
      drawPeople(people, dt, clock, rider);
      visible = cars.length > 0 || people.length > 0;
    },
    blocksBike(x, z, currentX, currentZ) {
      for (const car of cars) {
        const dx = x - car.x;
        const dz = z - car.z;
        const sine = Math.sin(car.yaw);
        const cosine = Math.cos(car.yaw);
        if (Math.abs(dx * sine + dz * cosine) < 2.49 && Math.abs(dx * cosine - dz * sine) < 1.15
            && dx * dx + dz * dz <= distanceSquared(car, { x: currentX, z: currentZ })) return true;
      }
      return people.some(person => (x - person.x) ** 2 + (z - person.z) ** 2 < 0.76 ** 2
        && distanceSquared(person, { x, z }) <= distanceSquared(person, { x: currentX, z: currentZ }));
    },
  };
}
