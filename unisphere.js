import * as THREE from 'three';

function circle(one, two, radius, height, steps = 96) {
  return Array.from({ length: steps }, (_, index) => {
    const angle = 2 * Math.PI * index / steps;
    const point = new THREE.Vector3();
    point.addScaledVector(one, radius * Math.cos(angle));
    point.addScaledVector(two, radius * Math.sin(angle));
    point.y += height;
    return point;
  });
}

export function addUnisphere(scene, [x, z], shorelines) {
  const landmark = new THREE.Group();
  landmark.position.set(x, 0, z);
  const steel = new THREE.MeshLambertMaterial({ color: '#d9e0d9' });
  const radius = 18.288;
  const center = 24.3;
  const vertical = new THREE.Vector3(0, 1, 0);
  const horizontal = new THREE.Vector3(1, 0, 0);
  const cross = new THREE.Vector3(0, 0, 1);
  function loop(points, thickness) {
    const path = new THREE.CatmullRomCurve3(points, true);
    landmark.add(new THREE.Mesh(new THREE.TubeGeometry(path, 96, thickness, 5, true), steel));
  }
  for (const latitude of [-60, -40, -20, 0, 20, 40, 60]) {
    const tilt = THREE.MathUtils.degToRad(latitude);
    loop(circle(horizontal, cross, radius * Math.cos(tilt), center + radius * Math.sin(tilt)), 0.13);
  }
  for (let i = 0; i < 12; i++) {
    const longitude = Math.PI * i / 12;
    loop(circle(new THREE.Vector3(Math.cos(longitude), 0, Math.sin(longitude)), vertical, radius, center), 0.13);
  }
  for (const [yaw, elevation] of [[0.25, 0.51], [1.35, 0.98], [2.38, 0.73]]) {
    const axis = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
    const tangent = new THREE.Vector3(-Math.sin(yaw) * Math.cos(elevation), Math.sin(elevation), Math.cos(yaw) * Math.cos(elevation));
    loop(circle(axis, tangent, radius * 1.15, center), 0.21);
  }
  const coastMaterial = new THREE.LineBasicMaterial({ color: '#edf1e9' });
  for (const ring of shorelines) {
    const points = ring.map(([lon, lat]) => {
      const theta = THREE.MathUtils.degToRad(lon) + 1.45;
      const phi = THREE.MathUtils.degToRad(lat);
      const r = radius + 0.14;
      return new THREE.Vector3(r * Math.cos(phi) * Math.cos(theta), center + r * Math.sin(phi), r * Math.cos(phi) * Math.sin(theta));
    });
    landmark.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), coastMaterial));
  }
  const poolRadius = 310 * 0.3048 / 2;
  const pool = new THREE.Mesh(new THREE.CircleGeometry(poolRadius, 96), new THREE.MeshLambertMaterial({ color: '#315f65' }));
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.27;
  landmark.add(pool);
  const curb = new THREE.Mesh(new THREE.RingGeometry(poolRadius, poolRadius + 1.15, 96), new THREE.MeshLambertMaterial({ color: '#ada99d' }));
  curb.rotation.x = -Math.PI / 2;
  curb.position.y = 0.32;
  landmark.add(curb);
  const foot = new THREE.Vector3(0, center - radius + 0.3, 0);
  for (let i = 0; i < 3; i++) {
    const theta = i * 2 * Math.PI / 3;
    const base = new THREE.Vector3(Math.cos(theta) * 4.4, 0.35, Math.sin(theta) * 4.4);
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.47, 0.74, base.distanceTo(foot), 8), steel);
    strut.position.copy(base).lerp(foot, 0.5);
    strut.quaternion.setFromUnitVectors(vertical, foot.clone().sub(base).normalize());
    landmark.add(strut);
  }
  scene.add(landmark);
}
