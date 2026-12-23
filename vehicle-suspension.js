import { roadSuspensionOffset } from './road-surface.js';

const clamp = (value, magnitude) => Math.min(magnitude, Math.max(-magnitude, value));

// Spring settings are [angular frequency, damping ratio].
export const suspensionProfiles = {
  sedan: {
    dive: .010, lift: .007, lean: .0135, bumpTravel: 1, roadTilt: .8,
    bounce: [15, .57], pitch: [12.5, .72], roll: [11, .70],
  },
  suv: {
    dive: .012, lift: .008, lean: .019, bumpTravel: 1.28, roadTilt: .9,
    bounce: [12.7, .49], pitch: [10.7, .68], roll: [9.3, .67],
  },
  taxi: {
    dive: .011, lift: .0075, lean: .015, bumpTravel: 1.1, roadTilt: .83,
    bounce: [14, .63], pitch: [12, .76], roll: [10.3, .75],
  },
  bmw: {
    dive: .0068, lift: .005, lean: .0073, bumpTravel: .75, roadTilt: .65,
    bounce: [19, .78], pitch: [16, .79], roll: [15, .80],
  },
};

export function makeVehicleSuspension() {
  const spring = () => ({ displacement: 0, velocity: 0 });
  return { bounce: spring(), pitch: spring(), roll: spring(), wheelOffsets: [] };
}

function springToward(spring, target, dt, frequency, damping) {
  const decayRate = frequency * damping;
  const oscillation = frequency * Math.sqrt(1 - damping * damping);
  const decay = Math.exp(-decayRate * dt);
  const cosine = Math.cos(oscillation * dt);
  const sine = Math.sin(oscillation * dt);
  const offset = spring.displacement - target;
  const velocity = spring.velocity;
  // Solve the damped spring over this step so its settling is frame-rate independent.
  spring.displacement = target + decay * (offset * cosine + (velocity + decayRate * offset) / oscillation * sine);
  spring.velocity = decay * (velocity * cosine - (frequency * frequency * offset + decayRate * velocity) / oscillation * sine);
}

export function updateVehicleSuspension(state, model, motion, scale, dt, sample = roadSuspensionOffset) {
  const profile = model.suspensionProfile ?? suspensionProfiles.sedan;
  const { x, z, yaw, speed, acceleration, curvature } = motion;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  let front = 0, rear = 0, left = 0, right = 0;
  for (const [index, wheel] of model.wheels.entries()) {
    const lateral = wheel.pivot.x * scale;
    const forward = wheel.pivot.z * scale;
    const height = sample(x + cos * lateral + sin * forward, z - sin * lateral + cos * forward);
    state.wheelOffsets[index] = height;
    if (wheel.front) front += height * .5;
    else rear += height * .5;
    if (lateral < 0) left += height * .5;
    else right += height * .5;
  }

  const brakeDive = -clamp(acceleration, 6) * (acceleration < 0 ? profile.dive : profile.lift);
  const cornerLean = clamp(speed * speed * curvature, 5) * profile.lean;
  const roadPitch = (rear - front) / (model.wheelbase * scale);
  const roadRoll = (right - left) / (model.trackWidth * scale);
  springToward(state.bounce, (front + rear) * .5 * profile.bumpTravel, dt, ...profile.bounce);
  springToward(state.pitch, clamp(brakeDive + roadPitch * profile.roadTilt, .069), dt, ...profile.pitch);
  springToward(state.roll, clamp(cornerLean + roadRoll * profile.roadTilt, .078), dt, ...profile.roll);
}
