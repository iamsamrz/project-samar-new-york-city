import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { weather } from './weather-state.js';

export const pavementLayer = 1;

export function makePavementReflection(scene, camera, rain, bike) {
  // The reflector is invoked directly. It supplies the projected image without
  // drawing a rectangular mirror into the city.
  const mirror = new Reflector(new THREE.PlaneGeometry(1, 1), {
    clipBias: 0.0015,
    multisample: 0,
  });
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.y = 0.15;
  mirror.updateMatrixWorld(true);
  const localFromWorld = mirror.matrixWorld.clone().invert();
  const target = mirror.getRenderTarget();
  target.texture.minFilter = THREE.LinearFilter;
  target.texture.magFilter = THREE.LinearFilter;
  let lastFrame = -Infinity;
  let width = 0;
  let height = 0;

  return function reflect(renderer, now, nearPavement, quality = 1) {
    const enabled = nearPavement && weather.wet.value > 0.075 && camera.position.y > 0.30;
    if (!enabled) {
      weather.reflectionReady.value = 0;
      weather.pavementReflection.value = null;
      lastFrame = -Infinity;
      return;
    }
    if (now - lastFrame < 38 / quality) return;
    lastFrame = now;

    const nextWidth = Math.round(Math.min(680, Math.max(260, window.innerWidth * 0.57)) * quality);
    const nextHeight = Math.min(Math.round(510 * quality), Math.max(140, Math.round(nextWidth / camera.aspect)));
    if (nextWidth !== width || nextHeight !== height) {
      width = nextWidth;
      height = nextHeight;
      target.setSize(width, height);
    }

    const wasRaining = rain.visible;
    const bikeWasVisible = bike.visible;
    rain.visible = false;
    bike.visible = false;
    weather.pavementReflection.value = null;
    weather.reflectionReady.value = 0;
    try {
      camera.updateMatrixWorld();
      mirror.getReflectionCamera(camera).layers.disable(pavementLayer);
      mirror.onBeforeRender(renderer, scene, camera);
      weather.pavementProjection.value
        .multiplyMatrices(mirror.material.uniforms.textureMatrix.value, localFromWorld);
      weather.pavementReflection.value = target.texture;
      weather.reflectionReady.value = 1;
    } finally {
      bike.visible = bikeWasVisible;
      rain.visible = wasRaining;
    }
  };
}
