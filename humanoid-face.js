import { MathUtils } from 'three';

const { clamp, lerp, smoothstep } = MathUtils;

export const faceTargets = [
  'eyeBlinkLeft', 'eyeBlinkRight', 'eyeWideLeft', 'eyeWideRight',
  'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight',
  'jawOpen', 'mouthSmile', 'mouthPucker', 'mouthPress', 'mouthStretch',
];

// Jaw, round vowels, pressed lips, and wide vowels. Each sequence is a short silent utterance.
const lipShapes = [
  [0, 0, .50, 0],
  [.52, .08, 0, .14],
  [.24, .56, 0, 0],
  [.14, 0, 0, .54],
  [.34, 0, 0, .28],
  [.07, .13, .03, .08],
];
const utterances = [
  [0, 1, 4, 5, 2, 3, 0, 4, 1, 3, 5],
  [4, 3, 2, 0, 1, 5, 3, 2, 4, 0, 5],
  [2, 1, 0, 3, 4, 2, 5, 0, 3, 1, 5],
  [1, 3, 0, 2, 5, 4, 1, 0, 2, 3, 5],
];

export function bellStartle(time, bell) {
  if (!bell) return 0;
  const age = time - (bell.startleAt ?? bell.noticesAt);
  return (bell.strength ?? 0) * smoothstep(age, .035, .23) * (1 - smoothstep(age, .31, 1.12));
}

export function bellStartleStrength(distance, repeated) {
  return lerp(.98, .38, smoothstep(distance, 2, 11)) * (repeated ? .53 : 1);
}

export function sampleFace(time, identity, target, {
  smile = 0, focus = 0, speaking = 0, speechPhase = 0, utterance = 0, surprise = 0, lips,
} = {}) {
  const id = identity >>> 0;
  const blinkInterval = 3.15 + (id % 13) * .16;
  const blinkPhase = (time + (id % 97) * .173) % blinkInterval;
  const blink = smoothstep(blinkPhase, 0, .065) * (1 - smoothstep(blinkPhase, .067, .19)) * (1 - surprise * .72);
  const sequence = utterances[(id + utterance) % utterances.length];
  const cursor = clamp(speechPhase, 0, 1) * (sequence.length - 1);
  const index = Math.floor(cursor);
  const current = lipShapes[sequence[index]];
  const next = lipShapes[sequence[Math.min(index + 1, sequence.length - 1)]];
  const transition = smoothstep(cursor - index, .10, .86);
  const voice = speaking * (1 - surprise) * smoothstep(speechPhase, 0, .075)
    * (1 - smoothstep(speechPhase, .91, 1));
  const facialBias = .86 + (id % 7) * .038;

  target[0] = target[1] = blink;
  target[2] = surprise * .72;
  target[3] = surprise * .68;
  target[4] = focus * .12 + surprise * .46;
  target[5] = surprise * .58;
  target[6] = surprise * .52;
  target[7] = lips?.[0] ?? lerp(current[0], next[0], transition) * voice * facialBias + surprise * .31;
  target[8] = smile * .64 * (1 - surprise) * (1 - (lips ? .55 : voice * .30));
  target[9] = lips?.[1] ?? lerp(current[1], next[1], transition) * voice + surprise * .09;
  target[10] = lips?.[2] ?? lerp(current[2], next[2], transition) * voice;
  target[11] = lips?.[3] ?? lerp(current[3], next[3], transition) * voice;
  return target;
}
