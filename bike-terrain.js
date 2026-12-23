import { MathUtils } from 'three';

const { clamp, damp } = MathUtils;
const tireSamples = [-.23, -.12, 0, .12, .23];

// A round tire rides on a lip before its lowest point reaches the edge.
export function bikeTireHeight(sample, x, z, dx, dz, radius) {
  let height = -Infinity;
  for (const offset of tireSamples) {
    const sag = radius - Math.sqrt(radius ** 2 - offset ** 2);
    height = Math.max(height, sample(x + dx * offset, z + dz * offset) - sag);
  }
  return height;
}

export function makeBikeTerrainResponse() {
  const wheels = [{ loaded: false }, { loaded: false }];
  let absorption = 0;
  let cameraLift = 0;
  let pulse = 0;

  return {
    step(front, rear, distance, speed, dt) {
      const impacts = [];
      const pace = Math.abs(speed);
      let load = 0;
      for (const [index, height] of [front, rear].entries()) {
        const wheel = wheels[index];
        const change = Math.abs(height - (wheel.previous ?? height));
        if (Math.abs(height) < .009) wheel.loaded = false;
        const moving = Math.abs(distance) > .0005 && pace > .55;
        if (moving) load += clamp(change * 16, 0, .85);
        if (!wheel.loaded && moving && change > .001 && Math.abs(height) > .017) {
          const strength = clamp((.20 + Math.abs(height) * 6) * (.28 + pace * .13), .14, 1);
          impacts.push({ axle: index === 0 ? 'front' : 'rear', pothole: height < 0, strength });
          absorption = Math.max(absorption, strength * .74);
          pulse += (height < 0 ? -1 : 1) * strength * .028;
          wheel.loaded = true;
        } else if (!moving && Math.abs(height) > .017) {
          wheel.loaded = true;
        }
        wheel.previous = height;
      }
      const target = clamp(load, 0, 1);
      absorption = damp(absorption, target, target > absorption ? 24 : 10, dt);
      pulse = damp(pulse, 0, 12, dt);
      cameraLift = damp(cameraLift, (front + rear) * .42 + pulse, 17, dt);
      return { absorption, cameraLift, impacts };
    },
    reset() {
      for (const wheel of wheels) {
        wheel.previous = undefined;
        wheel.loaded = false;
      }
      absorption = cameraLift = pulse = 0;
    },
  };
}
