import * as THREE from 'three';
import { gaitMotion, placeAnkle, sampleWalk, solveKnee, walkingPhase } from './pedestrian-gait.js';
import { pedestrianModels } from './pedestrian-models.js';
import { characterMaterial } from './character-materials.js';
import { humanoidDetailReady, makeHumanoid } from './humanoids.js';
import { pickPedestrianModel } from './pedestrian-cast.js';
import { conversationTurnSeconds } from './pedestrian-activity.js';
import { bellStartle } from './humanoid-face.js';
import { spokenLipPose } from './pedestrian-dialogue.js';

const colors = values => values.map(value => new THREE.Color(value));
const tops = colors(['#4b5968', '#a67c56', '#535165', '#774344', '#456b61', '#ccc5b6', '#406b88', '#72806a', '#ad7764']);
const trousers = colors(['#252a32', '#574e42', '#40526a', '#555e64', '#817265']);
const skinTones = colors(['#e4b197', '#bd8868', '#a1684c', '#774c36', '#54372a', '#cc987d', '#895b44']);
const hairTones = colors(['#261f1c', '#322824', '#524039', '#7b563a', '#45362e', '#876c52', '#908577']);
const shoeTones = colors(['#333537', '#4e4035', '#565d64', '#958d79']);
const bagTones = colors(['#434954', '#695043', '#53614f', '#76505b']);
const collarTone = new THREE.Color('#f1efea');
const { clamp, damp, lerp, smoothstep } = THREE.MathUtils;
const angleDelta = (target, current) => Math.atan2(Math.sin(target - current), Math.cos(target - current));

export function makePedestrians(scene, limit) {
  const models = pedestrianModels();
  const dyed = characterMaterial();
  const fabric = characterMaterial(0xffffff, { fabric: true });
  const root = new THREE.Object3D();
  const part = new THREE.Object3D();
  part.rotation.order = 'YXZ';
  const matrix = new THREE.Matrix4();
  const shoulder = new THREE.Vector3();
  const elbow = new THREE.Vector3();
  const wrist = new THREE.Vector3();
  const hip = new THREE.Vector3();
  const knee = new THREE.Vector3();
  const ankle = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const animation = new WeakMap();
  const batches = [];
  const visibleModels = new Map();
  const modelPools = new Map();
  const maximumRigs = 24;
  const maximumDetailedRigs = 8;
  const torsoPose = new THREE.Quaternion();
  const headPose = new THREE.Quaternion();
  const pelvisPoint = new THREE.Vector3();
  const poseAngles = new THREE.Euler(0, 0, 0, 'YXZ');
  const actionElbow = new THREE.Vector3();
  const actionWrist = new THREE.Vector3();
  const hipsInPose = [new THREE.Vector3(), new THREE.Vector3()];
  const feetInPose = [new THREE.Vector3(), new THREE.Vector3()];
  const footPitch = [0, 0];
  const walk = new Float32Array(27);
  const pelvisRotation = new THREE.Quaternion();
  const contact = new THREE.Vector3();
  const localContact = new THREE.Vector3();
  const inverseRoot = new THREE.Matrix4();

  function instance(geometry, dims = 1, paint = dyed, castsShadow = true) {
    const mesh = new THREE.InstancedMesh(geometry, paint, limit * dims);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = castsShadow;
    mesh.receiveShadow = true;
    scene.add(mesh);
    const batch = { mesh, used: 0 };
    batches.push(batch);
    return batch;
  }

  const topsByStyle = [instance(models.torso, 1, fabric), instance(models.jacket, 1, fabric)];
  const hoods = instance(models.hood, 1, fabric, false);
  const hips = instance(models.hips, 1, fabric);
  const heads = instance(models.head);
  const features = instance(models.accents, 1, dyed, false);
  const hair = models.hair.map(geometry => instance(geometry));
  const sleeves = instance(models.sleeve, 2, fabric);
  const forearms = instance(models.forearm, 2);
  const cuffs = instance(models.longSleeve, 2, fabric);
  const hands = instance(models.hand, 2);
  const thighs = instance(models.upperLeg, 2, fabric);
  const shins = instance(models.lowerLeg, 2, fabric);
  const footwear = instance(models.shoe, 2);
  const soles = instance(models.sole, 2);
  const collars = instance(models.collar, 1, dyed, false);
  const bags = instance(models.backpack, 1, fabric);
  const phoneCase = instance(new THREE.BoxGeometry(.069, .132, .011), 1,
    new THREE.MeshStandardMaterial({ color: '#22282a', roughness: .5 }), false);
  const phoneScreen = instance(new THREE.BoxGeometry(.057, .114, .001).translate(0, .002, -.006), 1,
    new THREE.MeshStandardMaterial({ color: '#738b9c', emissive: '#607d98', emissiveIntensity: .44 }), false);

  function draw(batch, color) {
    part.updateMatrix();
    matrix.multiplyMatrices(root.matrix, part.matrix);
    const i = batch.used++;
    batch.mesh.setMatrixAt(i, matrix);
    if (color) batch.mesh.setColorAt(i, color);
  }

  function pose(batch, color, x, y, z, width = 1, height = 1, depth = 1, bend = 0, twist = 0, lean = 0) {
    part.position.set(x, y, z);
    part.rotation.set(bend, twist, lean);
    part.scale.set(width, height, depth);
    draw(batch, color);
  }

  function limb(batch, color, from, to, scale) {
    part.position.copy(from);
    direction.subVectors(to, from);
    const length = direction.length();
    part.quaternion.setFromUnitVectors(up, direction.multiplyScalar(1 / Math.max(.001, length)));
    part.scale.set(scale, length, scale);
    draw(batch, color);
  }

  function updateModelPool(people, viewer) {
    const candidates = [];
    if (viewer) {
      for (const person of people) {
        const distance = (person.x - viewer.x) ** 2 + (person.z - viewer.z) ** 2;
        const rank = distance - (visibleModels.has(person) ? 170 : 0);
        if (rank < 48 ** 2) candidates.push({ person, rank, distance });
      }
      candidates.sort((a, b) => a.rank - b.rank);
      candidates.length = Math.min(candidates.length, maximumRigs);
    }
    const wanted = new Set(candidates.map(({ person }) => person));
    for (const [person, entry] of visibleModels) {
      if (wanted.has(person)) continue;
      entry.rig.group.visible = false;
      modelPools.get(entry.key).push(entry.rig);
      visibleModels.delete(person);
    }
    let detailSlots = maximumDetailedRigs;
    for (const { person, distance } of candidates) {
      let entry = visibleModels.get(person);
      const name = person.model ?? entry?.name ?? pickPedestrianModel(person.identity, person, []);
      const withinDetailRange = distance < (entry?.detailed ? 25 : 20) ** 2;
      const wantsDetail = detailSlots > 0 && withinDetailRange;
      const detailed = wantsDetail && humanoidDetailReady(name);
      if (wantsDetail) detailSlots--;
      if (!entry || entry.detailed !== detailed) {
        const key = detailed ? name + '/detail' : name;
        if (!modelPools.has(key)) modelPools.set(key, []);
        const rig = modelPools.get(key).pop() ?? makeHumanoid(name, false, detailed);
        if (rig) {
          if (entry) {
            entry.rig.group.visible = false;
            modelPools.get(entry.key).push(entry.rig);
          }
          if (!rig.group.parent) scene.add(rig.group);
          rig.group.visible = true;
          entry = { key, name, rig, detailed };
          visibleModels.set(person, entry);
        }
      }
      entry?.rig.shadows(distance < 26 ** 2);
    }
  }

  return (people, dt = 0, time = 0, viewer) => {
    updateModelPool(people, viewer);
    for (const batch of batches) batch.used = 0;
    for (const person of people) {
      const id = person.identity;
      const variation = Math.imul(id ^ (id >>> 10), 2654435761) >>> 0;
      const build = .84 + ((variation >>> 10) % 17) * .020;
      const depth = .86 + ((variation >>> 15) % 12) * .027;
      const outfit = (variation >>> 7) % 4;
      const shortSleeves = outfit === 0;
      const hoodie = outfit === 2;
      const shirt = topsByStyle[Number(outfit === 3)];
      const top = tops[variation % tops.length];
      const pants = trousers[(variation >>> 3) % trousers.length];
      const skin = skinTones[(variation >>> 16) % skinTones.length];
      const shoes = shoeTones[(variation >>> 8) % shoeTones.length];
      const hairColor = hairTones[(variation >>> 18) % hairTones.length];
      const selection = (variation >>> 22) % hair.length;
      const hasBag = (variation >>> 24) % 6 === 1;
      const headWidth = .91 + ((variation >>> 12) % 8) * .026;
      const headDepth = .94 + ((variation >>> 17) % 7) * .022;
      const phase = walkingPhase(person);
      sampleWalk(person, phase, walk);
      const sideSpeed = person.sideStepSpeed ?? 0;
      const pace = Math.hypot(person.speed, sideSpeed);
      const initialMotion = smoothstep(pace, .015, .64);
      let state = animation.get(person);
      if (!state) {
        state = { motion: initialMotion, phone: 0, chat: 0, voice: 0, gesture: 0, yaw: 0, look: 0, alert: 0, hurry: 0, retreat: 0,
          feet: [new THREE.Vector3(), new THREE.Vector3()], planted: [false, false] };
        animation.set(person, state);
      }
      const motion = state.motion = gaitMotion(state.motion, pace, dt);
      state.hurry = damp(state.hurry, Number(person.crossingEscape?.mode === 'hurry'), 7, dt);
      state.retreat = damp(state.retreat, Number(person.crossingEscape?.mode === 'retreat'), 8, dt);
      state.phone = damp(state.phone, Number(!!person.checkingPhone), person.checkingPhone ? 5.6 : 11, dt);
      const attention = person.crossingAttention ?? person.bellAttention;
      const alert = attention !== undefined;
      const surprise = bellStartle(time, person.bell);
      state.alert = damp(state.alert, Number(alert), alert ? 10 : 4, dt);
      const targetChat = Number(person.talking);
      const onFoot = smoothstep(motion, .15, .86);
      state.chat = damp(state.chat, targetChat, 5, dt);
      state.gesture = damp(state.gesture, person.speaking && !alert ? state.chat * (1 - .78 * onFoot) : 0, 5, dt);
      state.voice = damp(state.voice, person.speaking && !alert ? 1 : 0, 16, dt);
      const companionYaw = alert ? attention : person.companion
        ? Math.atan2(person.companion.x - person.x, person.companion.z - person.z) : person.yaw;
      const facing = angleDelta(companionYaw, person.yaw);
      const bodyTurn = alert ? clamp(facing, -.92, .92) * state.alert * (.72 - .50 * motion)
        : clamp(facing, -2.3, 2.3) * state.chat * (.89 - .83 * onFoot);
      state.yaw += angleDelta(bodyTurn, state.yaw) * (1 - Math.exp(-5 * dt));
      const glance = person.companion ? smoothstep(Math.sin(time * .83 + id), .35, .88) : 0;
      const chatLook = state.chat * lerp(1, .20 + .55 * glance, onFoot);
      const eyeTarget = clamp(angleDelta(companionYaw, person.yaw + state.yaw), -.98, .98)
        * Math.max(chatLook, glance * .7, state.alert);
      state.look = damp(state.look, eyeTarget, alert ? 11 : 5, dt);

      const standingShift = (id % 2 ? -1 : 1) * (1 - motion);
      const breathe = Math.sin(time * 2.32 + id) * .0035 * (1 - motion);
      let offset = walk[1] * motion + breathe;
      const sway = walk[0] * motion + standingShift * .022;
      const hipYaw = walk[2] * motion + standingShift * .035;
      const hipRoll = walk[3] * motion + standingShift * .041;
      const twist = walk[5] * motion - standingShift * .028;
      const lean = (.038 + walk[4]) * motion + state.phone * .105 + state.hurry * .13 - state.retreat * .10;
      const crossingEnd = person.route.length - 14;
      const streetProgress = person.crossing
        ? THREE.MathUtils.smoothstep(person.distance, 9.7, 10.5) *
          (1 - THREE.MathUtils.smoothstep(person.distance, crossingEnd - .6, crossingEnd + .2))
        : 0;
      root.position.set(person.x, .123 + .034 * streetProgress, person.z);
      root.rotation.set(0, person.yaw + state.yaw, 0);
      root.scale.setScalar(person.scale);
      root.updateMatrix();
      inverseRoot.copy(root.matrix).invert();

      const look = twist * -.48 + Math.sin(time * .77 + id * .74) * (.042 + .075 * (1 - motion)) + state.look;
      const nod = Math.sin(time * 4.1 + id) * .092 * state.chat * (1 - state.gesture) * (1 - .64 * onFoot);
      const turn = lean * .36 - walk[1] * .57 * motion + .30 * state.phone + nod - state.alert * .06 - surprise * .10;
      const rig = visibleModels.get(person)?.rig;
      const proportions = rig?.walking;
      const stanceWidth = proportions ? proportions.hipWidth / .091 : build;
      const sideStep = clamp(sideSpeed / Math.max(.3, pace), -1, 1);
      const legLength = proportions ? proportions.thighLength + proportions.shinLength : .886;
      pelvisRotation.setFromEuler(poseAngles.set(0, hipYaw, hipRoll));
      for (const side of [-1, 1]) {
        const index = (side + 1) / 2;
        const foot = feetInPose[index];
        const joint = hipsInPose[index];
        footPitch[index] = placeAnkle(person, phase, motion, side, stanceWidth, foot,
          proportions?.ankleHeight, state.hurry, walk);
        foot.x += foot.z * sideStep * .55;
        foot.z *= 1 - Math.abs(sideStep) * .56;
        const ankleHeight = proportions?.ankleHeight ?? .067;
        const support = (1 - smoothstep(foot.y - ankleHeight, .021, .066))
          * (1 - smoothstep(Math.abs(footPitch[index]), .10, .38)) * motion;
        const anchor = state.feet[index];
        if (support > .08) {
          contact.copy(foot).applyMatrix4(root.matrix);
          if (!state.planted[index]) anchor.copy(contact);
          const pull = support * (1 - smoothstep(contact.distanceTo(anchor), .09, .28));
          localContact.copy(anchor).applyMatrix4(inverseRoot);
          foot.x = lerp(foot.x, localContact.x, pull);
          foot.z = lerp(foot.z, localContact.z, pull);
        }
        state.planted[index] = support > .08;
        if (proportions) joint.copy(proportions.hips[index]).applyQuaternion(pelvisRotation);
        else joint.set(side * .089 * build, 0, 0).applyQuaternion(pelvisRotation);
        joint.x += sway;
        // Lower the pelvis before solving the knee so a planted shoe stays reachable.
        const horizontal = (foot.x - joint.x) ** 2 + (foot.z - joint.z) ** 2;
        const height = foot.y + Math.sqrt(Math.max(0, (legLength - .006) ** 2 - horizontal));
        offset = Math.min(offset, height - joint.y - (proportions?.pelvisHeight ?? .885));
      }
      const pelvis = (proportions?.pelvisHeight ?? .885) + offset;
      if (rig) {
        rig.group.position.copy(root.position);
        rig.group.quaternion.copy(root.quaternion);
        rig.group.scale.copy(root.scale);
        pelvisPoint.set(sway, pelvis, 0);
        torsoPose.setFromEuler(poseAngles.set(lean, twist, walk[6] * motion - standingShift * .023));
        headPose.setFromEuler(poseAngles.set(turn, look, -walk[6] * .35 * motion));
        rig.begin(pelvisPoint, torsoPose, headPose, hipYaw, hipRoll);
        const speechTurn = Math.max(0, time - (person.group?.startedTalking ?? 0)) / conversationTurnSeconds;
        const utterance = Math.floor(speechTurn);
        const speechPhase = speechTurn - utterance;
        const listenerSmile = smoothstep(speechPhase, .24, .58) * (1 - smoothstep(speechPhase, .79, 1));
        const smile = state.chat * (person.speaking ? .52 : .16 + .49 * listenerSmile) * (1 - state.alert);
        const lips = person.speech ? spokenLipPose(person.speech) : undefined;
        rig.face(time, id, { smile, focus: state.alert, surprise, lips,
          speaking: person.voicedConversation ? 0 : state.voice * targetChat, speechPhase, utterance });
      } else {
        pose(hips, pants, sway, pelvis, 0, build, 1, depth, 0, hipYaw, hipRoll);
        pose(shirt, top, sway * .48, 1.24 + offset, .009, build, 1, depth, lean, twist, -sway * 1.8);
        pose(hoodie ? hoods : collars, hoodie ? top : collarTone, sway * .48, 1.24 + offset, .009,
          build, 1, depth, lean, twist, -sway * 1.8);
        if (hasBag) pose(bags, bagTones[(variation >>> 6) % bagTones.length], sway * .48, 1.24 + offset, .009,
          build, 1, depth, lean, twist, -sway * 1.8);
        const headHeight = 1.55 + offset;
        pose(heads, skin, sway * .33, headHeight, .014, headWidth, 1, headDepth, turn, look);
        pose(features, undefined, sway * .33, headHeight, .014, headWidth, 1, headDepth, turn, look);
        pose(hair[selection], hairColor, sway * .33, headHeight, .014, headWidth, 1, headDepth, turn, look);
      }
      for (const side of [-1, 1]) {
        const index = (side + 1) / 2;
        const pitch = footPitch[index];
        ankle.copy(feetInPose[index]);
        hip.copy(hipsInPose[index]);
        hip.y += pelvis;
        solveKnee(hip, ankle, knee, proportions?.thighLength, proportions?.shinLength);
        const toeOut = side * (.078 + (1 - motion) * .09);
        if (rig) rig.leg(index, hip, knee, ankle, pitch, toeOut);
        else {
          limb(thighs, pants, hip, knee, build);
          limb(shins, pants, knee, ankle, build * .97);
          pose(footwear, shoes, ankle.x, ankle.y, ankle.z, build, 1, 1, pitch, toeOut);
          pose(soles, collarTone, ankle.x, ankle.y, ankle.z, build, 1, 1, pitch, toeOut);
        }

        if (rig) rig.shoulder(index, shoulder);
        else shoulder.set(side * .150 * build + sway * .48, 1.329 + offset, -side * twist * .16 + .01);
        const armX = shoulder.x;
        const arm = side < 0 ? 11 : 21;
        const swing = walk[arm + 2] * motion * (1 + .45 * state.hurry);
        direction.set(lerp(side * .075, walk[arm] + side * .085, motion),
          lerp(-1, walk[arm + 1], motion), swing).normalize();
        elbow.copy(shoulder).addScaledVector(direction, proportions?.upperArmLength ?? .275);
        direction.set(lerp(-side * .053, walk[arm + 3], motion),
          lerp(-.98, walk[arm + 4], motion),
          lerp(.15, walk[arm + 5] + .17 * state.hurry, motion)).normalize();
        wrist.copy(elbow).addScaledVector(direction, proportions?.forearmLength ?? .230);
        const phoneSide = id % 3 === 0 ? 1 : -1;
        const phone = side === phoneSide ? state.phone : 0;
        const speech = side === -phoneSide ? state.gesture : 0;
        if (phone > .001) {
          const thumb = Math.sin(time * 6.1 + id) * .009;
          actionElbow.set(armX + side * .045, shoulder.y - (proportions?.upperArmLength ?? .275) * .94, .10);
          actionWrist.set(side * .087, shoulder.y - .22 + thumb, .285 + thumb);
          elbow.lerp(actionElbow, phone);
          wrist.lerp(actionWrist, phone);
          if (phone > .35) {
            const size = smoothstep(phone, .35, .82);
            for (const prop of [phoneCase, phoneScreen]) {
              pose(prop, undefined, wrist.x - side * .009, wrist.y + .041, wrist.z + .035,
                size, size, size, .52, -.12 * side);
            }
          }
        } else if (speech > .001) {
          const beat = Math.sin(time * 5.2 + id) * .5 + .5;
          actionElbow.set(armX + side * .085, shoulder.y - .23, .077);
          actionWrist.set(armX + side * (.10 + beat * .055), shoulder.y - .17 + beat * .08, .28 - beat * .057);
          elbow.lerp(actionElbow, speech);
          wrist.lerp(actionWrist, speech);
        }
        if (rig) {
          rig.arm(index, shoulder, elbow, wrist, phone > .35 ? actionWrist : undefined, phone * .72, .30);
          continue;
        }
        if (shortSleeves) {
          elbow.lerp(shoulder, .36);
          limb(sleeves, top, shoulder, elbow, build);
          limb(forearms, skin, elbow, wrist, build);
        } else {
          limb(sleeves, top, shoulder, elbow, build);
          limb(cuffs, top, elbow, wrist, build);
        }
        pose(hands, skin, wrist.x, wrist.y - .025, wrist.z + .006, build, build, build, -swing * .35, .18 * side);
      }
    }

    for (const { mesh, used } of batches) {
      mesh.count = used;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  };
}
