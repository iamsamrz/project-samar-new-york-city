import { Euler, Group, Matrix4, Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { pedestrianModels } from './pedestrian-cast.js';
import { faceTargets, sampleFace } from './humanoid-face.js';

const sides = ['Right', 'Left'];
const boneNames = ['Hips', 'Spine', 'Head', ...sides.flatMap(side =>
  ['UpLeg', 'Leg', 'Foot', 'Arm', 'ForeArm', 'Hand'].map(name => side + name))];
const models = new Map();
const detailedModels = new Map();
const detailRequests = new Map();
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
let loading;

async function loadHumanoid(name, detailed = false) {
  const path = detailed ? 'characters/detail/' : 'characters/';
  try {
    const { scene } = await loader.loadAsync(import.meta.env.BASE_URL + path + name + '.glb');
    if (!boneNames.every(bone => scene.getObjectByName(bone)?.isBone)) {
      throw new Error('Incomplete humanoid skeleton');
    }
    scene.traverse(object => {
      if (!object.isSkinnedMesh) return;
      for (const material of [object.material].flat()) {
        if (material.name === 'Silk blouse') material.roughness = Math.max(.61, material.roughness);
        if (/leather/i.test(material.name)) material.roughness = Math.max(.49, material.roughness);
      }
    });
    (detailed ? detailedModels : models).set(name, scene);
  } catch (error) {
    console.warn('Human model unavailable:', name, error);
  }
}

export function preloadHumanoids() {
  loading ??= Promise.all(['cyclist', ...pedestrianModels.slice(0, 4)].map(name => loadHumanoid(name))).then(() => {
    void Promise.all(pedestrianModels.slice(4).map(name => loadHumanoid(name)));
    humanoidDetailReady('walker-sand');
  });
  return loading;
}

export function humanoidDetailReady(name) {
  if (detailedModels.has(name)) return true;
  if (!loading) return false;
  if (!detailRequests.has(name)) detailRequests.set(name, loadHumanoid(name, true));
  return false;
}

const vector = () => new Vector3();
const rotation = () => new Quaternion();
const vertical = new Vector3(0, 1, 0);
const ground = new Vector3(0, -1, 0);

function handGrip(group, side, hand, index) {
  const find = name => group.getObjectByName(side + 'Hand' + name);
  const middle = find('Middle1');
  if (!middle) return undefined;
  const palm = middle.getWorldPosition(vector()).sub(hand.position);
  const across = find('Pinky1').getWorldPosition(vector()).sub(find('Index1').getWorldPosition(vector()));
  const down = vector().crossVectors(palm, across).normalize().multiplyScalar(index === 0 ? 1 : -1);
  const fingers = [];
  for (const [digit, finger] of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'].entries()) {
    for (let i = 1; i <= 3; i++) {
      const bone = find(finger + i);
      const next = find(finger + (i + 1));
      if (!bone || !next) continue;
      const aim = next.getWorldPosition(vector()).sub(bone.getWorldPosition(vector())).normalize();
      const axis = vector().crossVectors(aim, down).normalize()
        .applyQuaternion(bone.getWorldQuaternion(rotation()).invert());
      const range = digit === 0 ? .43 : .78 + digit * .075;
      fingers.push({ bone, axis, rest: bone.quaternion.clone(), bend: range * (i === 1 ? .74 : 1.12) });
    }
  }
  return { down, contact: palm.multiplyScalar(.68), fingers };
}

export function makeHumanoid(name, facingBack = false, detailed = false) {
  const model = (detailed ? detailedModels : models).get(name);
  if (!model) return undefined;
  const group = new Group();
  group.name = 'Humanoid ' + name;
  group.add(clone(model));
  group.updateMatrixWorld(true);
  const bones = Object.fromEntries(boneNames.map(name => {
    const bone = group.getObjectByName(name);
    return [name, {
      bone,
      rest: bone.getWorldQuaternion(rotation()),
      position: bone.getWorldPosition(vector()),
      local: bone.position.clone(),
    }];
  }));
  const meshes = [];
  const faces = [];
  const facePose = new Float32Array(faceTargets.length);
  group.traverse(object => {
    if (!object.isSkinnedMesh) return;
    object.frustumCulled = false;
    object.castShadow = true;
    object.receiveShadow = true;
    meshes.push(object);
    const morphs = object.morphTargetDictionary;
    if (morphs && 'eyeBlinkLeft' in morphs) {
      const channels = faceTargets.flatMap((name, i) => name in morphs ? [[morphs[name], i]] : []);
      faces.push({ weights: object.morphTargetInfluences, channels });
    }
  });
  const baseTurn = rotation().setFromAxisAngle(vertical, facingBack ? Math.PI : 0);
  const poseTurn = rotation();
  const groupTurn = rotation();
  const parentInverse = rotation();
  const target = rotation();
  const swing = rotation();
  const from = vector();
  const to = vector();
  const parentMatrix = new Matrix4();
  const euler = new Euler(0, 0, 0, 'YXZ');
  const pelvisAngles = new Euler(0, 0, 0, 'YXZ');
  const chest = rotation();
  const footTurn = rotation();
  const hipToAnkle = vector();
  const ankleCorrection = vector();
  const handDelta = rotation();
  const twist = rotation();
  const gripWrist = vector();
  const palm = vector();
  const tangent = vector();
  const normal = vector();
  const lateral = vector();
  const arms = sides.map(side => [bones[side + 'Arm'], bones[side + 'ForeArm'], bones[side + 'Hand']]);
  const legs = sides.map(side => [bones[side + 'UpLeg'], bones[side + 'Leg'], bones[side + 'Foot']]);
  const grips = sides.map((side, index) => handGrip(group, side, arms[index][2], index));
  for (const [upper, lower, end] of [...arms, ...legs]) {
    upper.axis = vector().subVectors(lower.position, upper.position).normalize();
    lower.axis = vector().subVectors(end.position, lower.position).normalize();
  }
  const [thigh, shin, foot] = legs[0];
  const [upperArm, forearm, hand] = arms[0];
  const walking = {
    pelvisHeight: bones.Hips.position.y,
    hipHeight: thigh.position.y,
    thighLength: thigh.position.distanceTo(shin.position),
    shinLength: shin.position.distanceTo(foot.position),
    ankleHeight: foot.position.y,
    hipWidth: Math.abs(thigh.position.x),
    shoulderHeight: upperArm.position.y,
    shoulderWidth: Math.abs(upperArm.position.x),
    upperArmLength: upperArm.position.distanceTo(forearm.position),
    forearmLength: forearm.position.distanceTo(hand.position),
    hips: legs.map(([upper]) => upper.position.clone().sub(bones.Hips.position)),
  };

  function place(joint, position, orientation) {
    const { bone } = joint;
    bone.parent.updateWorldMatrix(true, false);
    bone.parent.getWorldQuaternion(parentInverse).invert();
    bone.quaternion.copy(orientation).premultiply(groupTurn).premultiply(parentInverse);
    if (position) {
      parentMatrix.copy(bone.parent.matrixWorld).invert().multiply(group.matrixWorld);
      bone.position.copy(position).applyMatrix4(parentMatrix);
    }
  }

  function orient(joint, position, orientation) {
    target.copy(joint.rest).premultiply(orientation);
    place(joint, position, target);
  }

  function aim(joint, start, end, orientation) {
    from.copy(joint.axis).applyQuaternion(orientation);
    to.subVectors(end, start).normalize();
    swing.setFromUnitVectors(from, to);
    target.copy(joint.rest).premultiply(orientation).premultiply(swing);
    place(joint, start, target);
  }

  return {
    group,
    walking,
    begin(pelvis, torsoRotation, headRotation, hipYaw = 0, hipRoll = 0) {
      group.updateWorldMatrix(true, false);
      group.getWorldQuaternion(groupTurn);
      poseTurn.setFromEuler(pelvisAngles.set(0, hipYaw, hipRoll)).multiply(baseTurn);
      chest.copy(torsoRotation).multiply(baseTurn);
      orient(bones.Hips, pelvis, poseTurn);
      orient(bones.Spine, null, chest);
      // Keep the neck attached and apply the same look direction as the procedural pose.
      orient(bones.Head, null, headRotation);
    },
    shoulder(index, out) {
      const [upper] = arms[index];
      upper.bone.parent.localToWorld(out.copy(upper.local));
      return group.worldToLocal(out);
    },
    face(time, identity, expression) {
      if (!faces.length) return;
      sampleFace(time, identity, facePose, expression);
      for (const { weights, channels } of faces) {
        for (const [targetIndex, channel] of channels) weights[targetIndex] = facePose[channel];
      }
    },
    leg(index, hip, knee, ankle, pitch, twist = 0, shoeRotation) {
      const [upper, lower, foot] = legs[facingBack ? 1 - index : index];
      // Match the original contact height even when the imported shoes have a different sole.
      if (shoeRotation) footTurn.copy(shoeRotation);
      else footTurn.setFromEuler(euler.set(pitch, twist, 0));
      footTurn.multiply(baseTurn);
      ankleCorrection.set(0, facingBack ? foot.position.y - .067 : 0, 0).applyQuaternion(footTurn);
      hipToAnkle.copy(ankle).add(ankleCorrection);
      aim(upper, hip, knee, poseTurn);
      aim(lower, knee, hipToAnkle, poseTurn);
      orient(foot, hipToAnkle, footTurn);
    },
    arm(index, shoulder, elbow, wrist, gripPoint, gripWeight = 0, relaxedCurl = 0) {
      const side = facingBack ? 1 - index : index;
      const [upper, lower, hand] = arms[side];
      const grip = grips[side];
      gripWrist.copy(wrist);
      if (grip && gripPoint && gripWeight > 0) {
        from.copy(lower.axis).applyQuaternion(chest);
        to.subVectors(wrist, elbow).normalize();
        handDelta.setFromUnitVectors(from, to).multiply(chest);
        tangent.copy(grip.contact).applyQuaternion(handDelta).normalize();
        normal.copy(grip.down).applyQuaternion(handDelta);
        lateral.copy(ground).addScaledVector(tangent, -ground.dot(tangent)).normalize();
        const angle = Math.atan2(tangent.dot(palm.crossVectors(normal, lateral)), normal.dot(lateral));
        handDelta.premultiply(twist.setFromAxisAngle(tangent, angle * gripWeight));
        palm.copy(grip.contact).applyQuaternion(handDelta);
        gripWrist.lerp(lateral.copy(gripPoint).sub(palm).addScaledVector(ground, -.009), gripWeight);
      }
      aim(upper, shoulder, elbow, chest);
      aim(lower, elbow, gripWrist, chest);
      if (!grip || !gripPoint || gripWeight <= 0) handDelta.copy(swing).multiply(chest);
      orient(hand, gripWrist, handDelta);
      const curl = Math.max(gripWeight, relaxedCurl);
      if (grip) for (const { bone, axis, rest, bend } of grip.fingers) {
        bone.quaternion.copy(rest).multiply(twist.setFromAxisAngle(axis, bend * curl));
      }
    },
    headgear(gear, orientation) {
      bones.Head.bone.getWorldPosition(gear.position);
      group.worldToLocal(gear.position);
      gear.position.add(ankleCorrection.set(0, .046, .012).applyQuaternion(orientation));
      gear.quaternion.copy(orientation);
    },
    shadows(enabled) {
      for (const mesh of meshes) mesh.castShadow = enabled;
    },
  };
}
