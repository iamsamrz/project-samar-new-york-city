import { MathUtils } from 'three';

const { clamp, lerp, smoothstep } = MathUtils;
const maxChargeTime = .72;
const settle = .32;

export function makeBikeHop() {
  let chargeTime;
  let time;
  let launchHeight;
  let airtime;
  let launchTuck = 0;
  let landingStrength = 0;

  function reset() {
    chargeTime = time = launchHeight = undefined;
    landingStrength = 0;
  }

  function chargeLevel() {
    return smoothstep(chargeTime ?? 0, 0, maxChargeTime);
  }

  function chargeTuck() {
    return .76 * smoothstep(chargeTime ?? 0, 0, .16) + .51 * chargeLevel();
  }

  return {
    get active() { return time !== undefined || chargeTime !== undefined; },
    get airborne() { return launchHeight !== undefined; },
    prepare({ held, pressed, released, ready }, dt) {
      if (time !== undefined) return;
      if (ready && released && (pressed || chargeTime !== undefined)) {
        airtime = lerp(.31, .65, chargeLevel());
        launchTuck = chargeTuck();
        time = 0;
      }
      chargeTime = ready && held && !released
        ? Math.min(maxChargeTime, (chargeTime ?? 0) + dt)
        : undefined;
    },
    step(dt, supportHeight) {
      if (time === undefined) {
        return { stand: smoothstep(chargeTime ?? 0, 0, .14), tuck: chargeTuck(), pitch: 0 };
      }
      time += dt;
      if (landingStrength) {
        if (time >= settle) {
          reset();
          return { stand: 0, tuck: 0, pitch: 0 };
        }
        const stand = 1 - smoothstep(time, .13, settle);
        const compress = smoothstep(time, 0, .068) * (1 - smoothstep(time, .075, .26));
        return { stand, tuck: .26 * stand + compress * (.70 + .44 * landingStrength), pitch: 0 };
      }

      launchHeight ??= supportHeight;
      const progress = time / airtime;
      const lift = 4.905 * time * (airtime - time);
      const noseUp = lerp(.10, .23, (airtime - .31) / .34)
        * smoothstep(progress, 0, .25) * (1 - smoothstep(progress, .28, .65));
      const noseDown = .045 * smoothstep(progress, .65, .86) * (1 - smoothstep(progress, .90, 1));
      return {
        stand: 1,
        tuck: launchTuck * (1 - smoothstep(progress, 0, .22)) + .78 * smoothstep(progress, .23, .70)
          - .52 * smoothstep(progress, .71, 1),
        pitch: noseUp - noseDown,
        height: launchHeight + lift,
        descending: progress >= .5,
      };
    },
    land() {
      landingStrength = clamp((9.81 * time - 4.905 * airtime) / 3.1, .22, 1);
      launchHeight = undefined;
      time = 0;
      return landingStrength;
    },
    reset,
  };
}
