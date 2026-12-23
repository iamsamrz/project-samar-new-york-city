import { Euler, MathUtils, Quaternion, Vector3 } from 'three';
import { makeHumanoid } from './humanoids.js';
import { placeAnkle, sampleWalk, solveKnee, walkingPhase } from './pedestrian-gait.js';

const { lerp, smoothstep } = MathUtils;

export function makeParkedDriver(model, side, spec) {
  const rig = makeHumanoid('walker-sand', false, true) ?? makeHumanoid('walker-sand') ?? makeHumanoid('walker-sage');
  if (!rig) return undefined;
  const { group, walking } = rig;
  const scale = Math.min(.87, model.height * .54);
  const seatHeight = model.height * .369;
  group.position.set(side * model.width * .224, seatHeight, spec.hingeZ - spec.length * .61);
  group.scale.setScalar(scale);
  rig.shadows(false);
  const pelvis = new Vector3();
  const shoulder = new Vector3();
  const elbow = new Vector3();
  const wrist = new Vector3();
  const hip = new Vector3();
  const knee = new Vector3();
  const ankle = new Vector3();
  const planted = new Vector3();
  const armDirection = new Vector3();
  const torso = new Quaternion();
  const head = new Quaternion();
  const angle = new Euler(0, 0, 0, 'YXZ');
  const walk = new Float32Array(27);

  return {
    group,
    pose(look, doorAngle, motion, carScale, bellLook, time) {
      rig.face(time, 47, { focus: Math.max(look, Math.abs(motion?.crossingLook ?? 0)), surprise: bellLook?.surprise });
      if (motion?.step > 0) {
        const { age, step, yaw, distance, sidewalk, crossingLook, retreat, hurry } = motion;
        const rise = smoothstep(age, 1.17, 2.4);
        const firstFoot = smoothstep(age, .80, 1.57);
        const secondFoot = smoothstep(age, 1.27, 2.22);
        const gait = smoothstep(distance, 0, .29);
        const person = { identity: 0, distance };
        const phase = walkingPhase(person);
        sampleWalk(person, phase, walk);
        const driverScale = lerp(scale, .97 / carScale, rise);
        group.position.set(side * motion.outward / carScale, -.031 * sidewalk / carScale, motion.along / carScale);
        group.rotation.y = yaw;
        group.scale.setScalar(driverScale);
        rig.shadows(step > .68);
        const squat = Math.sin(Math.PI * rise) * .13;
        const sway = walk[0] * gait;
        const height = lerp(seatHeight / driverScale, walking.pelvisHeight - .022, rise)
          - squat - .036 * retreat + walk[1] * (1 + .27 * hurry) * gait;
        pelvis.set(sway, height, 0);
        torso.setFromEuler(angle.set(-.09 + squat * 2.7 + .21 * hurry - .12 * retreat,
          walk[5] * gait + crossingLook * .28, walk[6] * gait - side * squat * .6));
        head.setFromEuler(angle.set(.08 * (1 - rise), side * .35 * (1 - rise) + crossingLook * 1.3, 0));
        rig.begin(pelvis, torso, head, walk[2] * gait, walk[3] * gait);
        for (const limbSide of [-1, 1]) {
          const index = (limbSide + 1) / 2;
          const foot = limbSide === side ? firstFoot : secondFoot;
          const pitch = placeAnkle(person, phase, gait, limbSide, walking.hipWidth / .091, planted,
            walking.ankleHeight, Math.max(hurry, retreat), walk);
          hip.set(limbSide * walking.hipWidth + sway, height + walking.hipHeight - walking.pelvisHeight, 0);
          ankle.set(limbSide * .12, height - .37, .43).lerp(planted, foot);
          ankle.y += Math.sin(Math.PI * foot) * .13;
          solveKnee(hip, ankle, knee, walking.thighLength, walking.shinLength);
          rig.leg(index, hip, knee, ankle, pitch);
          const arm = limbSide < 0 ? 11 : 21;
          rig.shoulder(index, shoulder);
          armDirection.set(lerp(limbSide * .07, walk[arm] + limbSide * .085, gait),
            lerp(-1, walk[arm + 1], gait), walk[arm + 2] * gait * (1 + .55 * hurry)).normalize();
          elbow.copy(shoulder).addScaledVector(armDirection, walking.upperArmLength);
          armDirection.set(lerp(limbSide * .09 * retreat, walk[arm + 3], gait),
            lerp(-1, walk[arm + 4], gait) + .18 * hurry,
            lerp(.15, walk[arm + 5], gait) + .17 * hurry).normalize();
          wrist.copy(elbow).addScaledVector(armDirection, walking.forearmLength);
          elbow.lerp(planted.set(limbSide * .183, height + .19, .16), 1 - rise);
          wrist.lerp(planted.set(limbSide * .113 + (limbSide === side ? side * doorAngle * .11 : 0),
            height + .255 - (limbSide === side ? doorAngle * .087 : 0), .36), 1 - rise);
          rig.arm(index, shoulder, elbow, wrist, undefined, 0, .30);
        }
        return;
      }
      const lookYaw = bellLook ? lerp(side * 1.86 * look, bellLook.yaw, bellLook.weight) : side * 1.86 * look;
      pelvis.set(side * .047 * look, 0, -.025 * look);
      torso.setFromEuler(angle.set(-.09, side * .31 * look, -side * .11 * look));
      head.setFromEuler(angle.set(-.03, lookYaw, -side * .055 * look));
      rig.begin(pelvis, torso, head);
      const shoulderHeight = walking.shoulderHeight - walking.pelvisHeight;
      const hipHeight = walking.hipHeight - walking.pelvisHeight;
      for (const limbSide of [-1, 1]) {
        const index = (limbSide + 1) / 2;
        hip.set(limbSide * walking.hipWidth, hipHeight, .01);
        knee.set(limbSide * .123, -.08, .35);
        ankle.set(limbSide * .12, -.37, .43);
        rig.leg(index, hip, knee, ankle, 0);
        shoulder.set(limbSide * walking.shoulderWidth, shoulderHeight, 0).applyQuaternion(torso).add(pelvis);
        elbow.set(limbSide * .183, .19, .16);
        wrist.set(limbSide * .113, .255, .36);
        if (limbSide === side) {
          wrist.x += side * doorAngle * .11;
          wrist.y -= doorAngle * .087;
          wrist.z -= doorAngle * .072;
        }
        rig.arm(index, shoulder, elbow, wrist);
      }
    },
  };
}
