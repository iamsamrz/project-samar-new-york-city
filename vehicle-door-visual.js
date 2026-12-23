import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial } from 'three';
import { makeParkedDriver } from './parked-driver.js';

export function frontDoorSpec(model) {
  return { hingeX: model.width * .456, hingeZ: model.length * .197, length: model.length * .245,
    minimumX: model.width * .314, minimumY: .397, maximumY: model.height * .925 };
}

function doorMaterial(source, spec, side, panel, windowSill, revealDriver) {
  const material = source.clone();
  material.onBeforeCompile = (shader, renderer) => {
    source.onBeforeCompile(shader, renderer);
    if (windowSill) shader.uniforms.revealDriver = revealDriver;
    shader.vertexShader = shader.vertexShader.replace('#include <common>',
      '#include <common>\nvarying vec3 doorPosition;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ndoorPosition = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>',
      '#include <common>\nvarying vec3 doorPosition;'
      + (windowSill ? '\nuniform bool revealDriver;' : ''))
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        bool panel = doorPosition.x * ${side.toFixed(1)} > ${spec.minimumX.toFixed(5)}
          && doorPosition.y > ${spec.minimumY.toFixed(5)} && doorPosition.y < ${spec.maximumY.toFixed(5)}
          && doorPosition.z > ${(spec.hingeZ - spec.length).toFixed(5)} && doorPosition.z < ${spec.hingeZ.toFixed(5)};
        if (${panel ? '!panel' : 'panel'}) discard;
        ${windowSill ? `if (revealDriver && doorPosition.y > ${windowSill.toFixed(5)}
          && doorPosition.y < ${(spec.maximumY - .07).toFixed(5)}
          && doorPosition.z > ${(spec.hingeZ - spec.length + .075).toFixed(5)}
          && doorPosition.z < ${(spec.hingeZ - .17).toFixed(5)}) discard;` : ''}
      `);
  };
  material.customProgramCacheKey = () =>
    `${source.customProgramCacheKey()}:door:${spec.hingeZ}:${spec.maximumY}:${spec.minimumX}:${side}:${panel}:${windowSill}`;
  return material;
}

export function makeDoorVehicle(model, side, color) {
  const spec = frontDoorSpec(model);
  const body = new Group();
  const pivot = new Group();
  pivot.position.set(side * spec.hingeX, 0, spec.hingeZ);
  body.add(pivot);
  const panel = new Group();
  panel.position.copy(pivot.position).negate();
  pivot.add(panel);
  const identity = new Matrix4();
  const paint = model.meshes[model.paintPart] ?? model.meshes.body;
  const cutMaterials = [];
  const driver = makeParkedDriver(model, side, spec);
  const windowSill = driver ? model.height * .628 : undefined;
  const revealDriver = { value: true };
  if (driver) body.add(driver.group);

  function addPart(parent, instance, material, castsShadow = instance.castShadow) {
    const mesh = new InstancedMesh(instance.geometry, material, 1);
    mesh.setMatrixAt(0, identity);
    if (instance === paint) mesh.setColorAt(0, color);
    mesh.castShadow = !!castsShadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
  }

  for (const instance of model.bodyParts) {
    const geometry = instance.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox;
    const canCut = (side > 0 ? max.x : -min.x) > spec.minimumX &&
      max.y > spec.minimumY && min.y < spec.maximumY && max.z > spec.hingeZ - spec.length && min.z < spec.hingeZ;
    if (canCut) {
      const shell = doorMaterial(instance.material, spec, side, false);
      const leaf = doorMaterial(instance.material, spec, side, true, windowSill, revealDriver);
      cutMaterials.push(shell, leaf);
      addPart(body, instance, shell);
      addPart(panel, instance, leaf, false);
    } else {
      addPart(body, instance, instance.material);
    }
  }
  for (const wheel of model.wheels) for (const { mesh } of wheel.parts) addPart(body, mesh, mesh.material);

  const trim = new MeshStandardMaterial({ color: '#242426', roughness: .89 });
  const lining = new Mesh(new BoxGeometry(.049, .38, spec.length * .90), trim);
  lining.position.set(-side * .028, spec.minimumY + .22, -spec.length * .50);
  pivot.add(lining);
  const seat = new Mesh(new BoxGeometry(.38, .49, .13), trim);
  seat.position.set(side * spec.minimumX * .67, .68, spec.hingeZ - spec.length * .78);
  body.add(seat);
  return {
    body,
    hasDriver: !!driver,
    turn(angle, shoulderLook = 0, motion, bellLook, time = 0) {
      pivot.rotation.y = -side * angle;
      lining.visible = angle > .08;
      revealDriver.value = !motion || motion.step < 1 || angle > .04;
      driver?.pose(shoulderLook, angle, motion, body.scale.x, bellLook, time);
    },
    dispose() {
      const skeletons = new Set();
      body.traverse(object => {
        if (object.isInstancedMesh) object.dispose();
        if (object.isSkinnedMesh) skeletons.add(object.skeleton);
      });
      for (const skeleton of skeletons) skeleton.dispose();
      for (const material of cutMaterials) material.dispose();
      trim.dispose();
      lining.geometry.dispose();
      seat.geometry.dispose();
    },
  };
}
