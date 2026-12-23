import { MathUtils } from 'three';

const { clamp, damp, lerp, smoothstep } = MathUtils;
const reverseSpeed = 2.4;
export const ridePaces = Object.freeze({
  cruise: { limit: 7.8, acceleration: 3.5 },
  city: { limit: 12, acceleration: 4.4 },
  sport: { limit: 15, acceleration: 5.5 },
});

export function bikeGrip(wetness) {
  return lerp(7.1, 3.9, wetness);
}

export function bikeStoppingRoom(speed, wetness) {
  return speed * .20 + speed ** 2 / (2 * bikeGrip(wetness) * .78) + .55;
}

function approachZero(speed, amount) {
  if (Math.abs(speed) <= amount) return 0;
  return speed - Math.sign(speed) * amount;
}

export function makeBikeHandling(wheelbase) {
  let speed = 0;
  let drive = 0;
  let brake = 0;
  let steer = 0;
  let turnRate = 0;
  let stoppedWithBrake = 0;
  let rearLock = 0;
  let lateralSlip = 0;
  let driftAngle = 0;
  let pace = ridePaces.city;
  let topSpeed = pace.limit;

  function motion() {
    return {
      turnRate, steer, driftAngle, rearLock, lateralSlip,
      skid: Math.max(rearLock, lateralSlip),
      skiddingTurn: lateralSlip > .28 || Math.abs(driftAngle) > .055,
    };
  }

  return {
    get speed() { return speed; },
    get driftAngle() { return driftAngle; },
    setPace(name) { pace = Object.hasOwn(ridePaces, name) ? ridePaces[name] : ridePaces.city; },
    step({ pedal, braking, autoBrake = false, reverse, steering, wetness, footSupport = 0, push = 0, airborne = false }, dt) {
      if (dt === 0) return motion();
      const grip = bikeGrip(wetness);
      const speedBefore = speed;
      topSpeed = damp(topSpeed, pace.limit, 1.5, dt);
      const stopping = braking || autoBrake;
      drive = damp(drive, pedal && !stopping ? 1 : 0, 7, dt);
      brake = damp(brake, stopping ? 1 : 0, autoBrake ? 23 : braking ? 9 : 14, dt);

      // The reverse control brakes first. A short pause at zero separates braking from backing up.
      stoppedWithBrake = reverse && speed >= 0 && speed < .035 ? stoppedWithBrake + dt : 0;
      const backing = reverse && (speed < 0 || stoppedWithBrake >= .24);

      const wheelAngle = lerp(.52, .105, smoothstep(Math.abs(speed), 1.5, topSpeed));
      steer = damp(steer, steering * wheelAngle, steering ? 9 : 11, dt);
      if (airborne) {
        speed = approachZero(speed, .18 * dt);
        turnRate = rearLock = lateralSlip = 0;
        return motion();
      }
      const brakeDemand = backing ? 0 : Math.min(Math.abs(speed) / dt, brake * .86 * grip);
      const lateralDemand = speed ** 2 * Math.abs(Math.tan(steer)) / wheelbase;
      const wetSkid = smoothstep(wetness, .16, .75) * smoothstep(speed, 2.3, 6.2);
      const brakeThreshold = lerp(.76, .58, clamp(lateralDemand / grip, 0, 1));
      const locked = wetSkid * smoothstep(brake, brakeThreshold, brakeThreshold + .17) * (autoBrake ? .10 : 1);
      const cornerGrip = Math.sqrt(grip ** 2 - brakeDemand ** 2);
      const sliding = wetSkid * smoothstep(lateralDemand / cornerGrip, .92, 1.64);
      rearLock = damp(rearLock, locked, locked > rearLock ? 16 : 7, dt);
      lateralSlip = damp(lateralSlip, sliding, sliding > lateralSlip ? 9 : 5.5, dt);

      const brakeForce = brakeDemand * lerp(1, .54, rearLock);
      const rollingLoss = .22 + .014 * speed ** 2 + footSupport * .8;
      speed = approachZero(speed, (rollingLoss + brakeForce) * dt);
      if (backing) {
        speed -= 2.05 * dt;
      } else if (!stopping) {
        const acceleration = pace.acceleration * (1 - .45 * Math.max(0, speed) / topSpeed);
        speed += (drive * acceleration + push) * dt;
      }
      speed = clamp(speed, -reverseSpeed, topSpeed);

      // Sliding tires scrub off less speed and cannot generate as much cornering force.
      // Keep the travel direction independent of the frame yaw while they slip.
      const moving = Math.abs((speedBefore + speed) / 2);
      const forwardTurn = moving * Math.tan(steer) / wheelbase;
      const lateralGrip = cornerGrip * lerp(1, .66, Math.max(lateralSlip, rearLock * .65));
      const turnLimit = lateralGrip / Math.max(moving, 1.5);
      const direction = speedBefore < -.035 || speed < -.035 ? -1 : 1;
      const walkingTurn = lerp(steer * 2.2, forwardTurn, smoothstep(moving, .4, 2.2));
      const desiredTurn = clamp(walkingTurn, -turnLimit, turnLimit) * direction;
      turnRate = clamp(damp(turnRate, desiredTurn, lerp(17, 10, wetness), dt), -turnLimit, turnLimit);
      const sideways = Math.max(lateralSlip, rearLock * .55);
      const recoveryRate = lerp(10, 1.18, sideways) + footSupport * 1.05;
      driftAngle = clamp(damp(driftAngle, 0, recoveryRate, dt)
        - turnRate * dt * sideways, -.32, .32);
      if (speed <= .06) rearLock = lateralSlip = driftAngle = 0;
      return motion();
    },
    halt() {
      speed = drive = 0;
      rearLock = lateralSlip = driftAngle = 0;
    },
    absorbImpact(strength) {
      speed *= 1 - .038 * clamp(strength, 0, 1);
    },
    reset() {
      speed = drive = brake = steer = turnRate = stoppedWithBrake = 0;
      rearLock = lateralSlip = driftAngle = 0;
      topSpeed = pace.limit;
    },
  };
}
