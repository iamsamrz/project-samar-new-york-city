import { MathUtils } from 'three';
import { remountDuration, remountTiming } from './rider-remount.js';

const { damp, smoothstep } = MathUtils;
const fallTime = .68;

export function makeRiderRecovery() {
  let phase = 'riding';
  let time = 0;
  let side = -1;
  let foot = 0;
  let loss = 0;

  function reset() {
    phase = 'riding';
    time = foot = loss = 0;
    side = -1;
  }

  return {
    get phase() { return phase; },
    get support() { return phase === 'riding' ? smoothstep(foot, .63, .96) : 0; },
    balance({ speed, steer, rearLock, lateralSlip, driftAngle, blocked }, dt) {
      const skid = Math.max(rearLock, lateralSlip);
      if (foot < .1) side = Math.sign(steer) || -Math.sign(driftAngle) || -1;
      const dab = smoothstep(skid, .26, .63) * smoothstep(speed, .7, 2.4);
      foot = damp(foot, dab, dab > foot ? 10 : 5.7, dt);

      // A straight wheel lock alone is recoverable. A sustained sideways
      // slide at speed, or running out of pavement while sliding, can tip the bike.
      const severity = smoothstep(lateralSlip, .7, .96) * smoothstep(Math.abs(driftAngle), .055, .14)
        * smoothstep(speed, 4.1, 7.4);
      loss = severity > .04 ? loss + dt * severity : Math.max(0, loss - dt * 2.4);
      const caughtEdge = blocked && lateralSlip > .72 && speed > 5.5 && Math.abs(driftAngle) > .055;
      if (loss < .22 && !caughtEdge) return false;
      phase = 'falling';
      time = 0;
      return true;
    },
    get pose() {
      const falling = phase === 'falling' ? smoothstep(time, 0, fallTime) : 1;
      if (phase === 'riding') return { side, foot, bikeFall: 0, bodyFall: 0 };
      if (phase === 'remounting') {
        return {
          side, foot: 0, remountTime: time, ...remountTiming(time),
        };
      }
      return { side, foot: foot * (1 - falling), bikeFall: falling, bodyFall: falling };
    },
    advance(dt) {
      if (phase === 'falling') {
        time += dt;
        if (time >= fallTime) phase = 'down';
      } else if (phase === 'remounting') {
        time += dt;
        if (time >= remountDuration) reset();
      }
    },
    remount() {
      if (phase !== 'down') return false;
      phase = 'remounting';
      time = 0;
      return true;
    },
    reset,
  };
}
