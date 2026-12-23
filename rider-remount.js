import { MathUtils } from 'three';

const { lerp, smoothstep } = MathUtils;

export const remountDuration = 3.05;

const hips = [
  [0, .84, .59, .25],
  [.68, .68, .43, -.02],
  [.92, .64, .47, -.015],
  [1.55, .36, .86, .085],
  [1.76, .33, .89, .095],
  [2.12, .23, .92, .13],
  [2.56, .035, .90, .17],
  [2.90, 0, 1.012, .216],
];

// The free foot starts on the near side and arcs behind and above the saddle
// before coming down outside the frame on the other side.
const swingFoot = [
  [0, .52, .064, -.03],
  [1.61, .52, .064, -.03],
  [1.86, .60, .63, .46],
  [2.10, .22, 1.14, .47],
  [2.29, -.23, 1.13, .43],
  [2.49, -.33, .57, .27],
  [2.70, -.23, .43, .10],
];

function sample(keys, time, side, target) {
  const next = keys.findIndex(key => key[0] > time);
  if (next <= 0) {
    const [, x, y, z] = next === 0 ? keys[0] : keys.at(-1);
    return target.set(side * x, y, z);
  }
  const [start, x, y, z] = keys[next - 1];
  const [end, xx, yy, zz] = keys[next];
  const t = (time - start) / (end - start);
  const move = smoothstep(t, 0, 1);
  return target.set(side * lerp(x, xx, move), lerp(y, yy, move), lerp(z, zz, move));
}

export function remountTiming(time) {
  return {
    bikeFall: 1 - smoothstep(time, .76, 1.55),
    bodyFall: 1 - smoothstep(time, .02, .68),
  };
}

export function remountHips(time, side, target) {
  return sample(hips, time, side, target);
}

export function remountFoot(time, mountSide, legSide, target) {
  if (legSide === mountSide) {
    target.set(mountSide * .37, .064, .26);
    return smoothstep(time, .15, .67) * (1 - smoothstep(time, 2.59, 2.96));
  }
  sample(swingFoot, time, mountSide, target);
  return smoothstep(time, .20, .72) * (1 - smoothstep(time, 2.54, 2.90));
}
