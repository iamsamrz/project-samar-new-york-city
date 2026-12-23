import { MathUtils, Vector3 } from 'three';
import { walkClips } from './pedestrian-walk-data.js';

const { clamp, lerp, smoothstep } = MathUtils;
const cycle = Math.PI * 2;
const twoBoneDirection = new Vector3();

function clipFor(person) {
  return walkClips[(person.identity >>> 0) % walkClips.length];
}

export function walkingPhase(person) {
  const stride = clipFor(person).distance * (person.scale ?? 1);
  return (person.identity % 37) * .17 + (person.distance + (person.sideStepTravel ?? 0)) * cycle / stride;
}

export function sampleWalk(person, phase, target) {
  const { frames } = clipFor(person);
  const cycleProgress = phase / cycle;
  const position = (cycleProgress - Math.floor(cycleProgress)) * frames.length;
  const index = Math.floor(position);
  const frame = frames[index];
  const next = frames[(index + 1) % frames.length];
  for (let i = 0; i < frame.length; i++) target[i] = lerp(frame[i], next[i], position - index);
  return target;
}

export function gaitMotion(current, speed, dt) {
  return MathUtils.damp(current, smoothstep(speed, .015, .64), 11, dt);
}

const temporaryFrame = new Float32Array(27);

export function placeAnkle(person, phase, motion, side, width, target, ankleHeight = .067, hurry = 0, frame) {
  frame ??= sampleWalk(person, phase, temporaryFrame);
  const offset = side < 0 ? 7 : 17;
  const pitch = clamp(frame[offset + 3], -.38, 1.03) * motion;
  const soleClearance = Math.sin(Math.abs(pitch)) * (pitch < 0 ? .062 : .146);
  const lift = Math.max(soleClearance, frame[offset + 1] * (1 + .23 * hurry) * motion);
  const restingStep = (person.identity % 2 ? -1 : 1) * side * .047;
  target.set(side * .091 * width + (frame[offset] + frame[0]) * motion,
    ankleHeight + lift, lerp(restingStep, frame[offset + 2], motion));
  return pitch;
}

export function solveKnee(hip, ankle, target, thigh = .442, shin = .444) {
  const difference = twoBoneDirection.subVectors(ankle, hip);
  const reach = difference.length();
  const distance = clamp(reach, .001, thigh + shin - .0005);
  if (reach > distance) ankle.copy(hip).addScaledVector(difference, distance / reach);
  difference.multiplyScalar(1 / Math.max(.001, reach));
  const along = (thigh * thigh + distance * distance - shin * shin) / (2 * distance);
  const forward = Math.sqrt(Math.max(0, thigh * thigh - along * along));
  // Knee flexion points forward, projected into the plane perpendicular to the hip–ankle line.
  target.set(0, 0, 1).addScaledVector(difference, -difference.z).normalize().multiplyScalar(forward);
  target.addScaledVector(difference, along).add(hip);
}
