import { MathUtils } from 'three';

const { damp, smoothstep } = MathUtils;
const pushOffTime = .54;
const scanTime = .84;
export const startFoot = 1;
const plantX = startFoot * .32;
const plantZ = .12;

export function makeRiderStart() {
  let plant = 1;
  let time;
  let anchor;
  let takeoffPlant = 1;
  let look = 0;

  function footPosition(x, z, heading) {
    return {
      x: x + Math.cos(heading) * plantX - Math.sin(heading) * plantZ,
      z: z + Math.sin(heading) * plantX + Math.cos(heading) * plantZ,
    };
  }

  return {
    prepare({ pedal, braking, speed, intersection = false }, dt) {
      // A new takeoff request at an intersection starts with a left-right check.
      if (time < 0 && (!pedal || braking)) time = undefined;
      if (time === undefined && pedal && !braking && plant > .46 && Math.abs(speed) < .32) {
        time = intersection ? -scanTime : 0;
        takeoffPlant = plant;
      }
      if (time !== undefined) {
        time += dt;
        if (time >= pushOffTime) time = undefined;
      }
      const pushing = time !== undefined;
      const scanning = time < 0;
      const glance = time + scanTime;
      const left = smoothstep(glance, 0, .19) * (1 - smoothstep(glance, .25, .43));
      const right = smoothstep(glance, .30, .51) * (1 - smoothstep(glance, .61, scanTime));
      look = damp(look, scanning ? right - left : 0, 25, dt);
      const push = pushing && pedal && !braking
        ? 3.55 * smoothstep(time, .05, .13) * (1 - smoothstep(time, .21, .34)) : 0;
      return { push, pedal: pedal && !pushing, scanning, look };
    },
    pose({ x, z, heading, speed, pedal, reverse }, dt) {
      const pushing = time !== undefined;
      const desired = !pedal && (!reverse || speed > .04) ? 1 - smoothstep(Math.abs(speed), .14, .8) : 0;
      if (time < 0) {
        plant = damp(plant, 1, 13, dt);
      } else if (pushing) {
        // Keep the foot on its contact point through the drive, then lift it to the pedal.
        const contact = MathUtils.lerp(takeoffPlant, 1, smoothstep(time, 0, .09));
        plant = contact * (1 - smoothstep(time, .30, pushOffTime));
      } else {
        plant = damp(plant, desired, desired > plant ? 13 : 9, dt);
      }
      const beside = footPosition(x, z, heading);
      if (pushing) {
        anchor ??= beside;
      } else if (Math.abs(speed) < .16 && plant > .62) {
        if (!anchor || Math.hypot(anchor.x - beside.x, anchor.z - beside.z) > .16) anchor = beside;
      } else {
        anchor = undefined;
      }
      return {
        plant,
        contact: anchor ?? beside,
        toe: pushing ? smoothstep(time, .16, .31) : 0,
        shift: pushing ? smoothstep(time, .04, .22) * (1 - smoothstep(time, .29, pushOffTime)) : 0,
      };
    },
    reset(stopped = true) {
      plant = stopped ? 1 : 0;
      look = 0;
      time = anchor = undefined;
    },
  };
}
