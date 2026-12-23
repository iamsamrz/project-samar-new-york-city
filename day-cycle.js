import * as THREE from 'three';
import { weather } from './weather-state.js';

const hoursPerSecond = 24 / 360;
const smooth = THREE.MathUtils.smoothstep;
const mix = THREE.MathUtils.lerp;
const wrap = value => THREE.MathUtils.euclideanModulo(value, 24);

export const nightLight = { value: 0 };
export const waterSky = { value: new THREE.Color('#8fa9c7') };
export const waterDay = { value: 1 };

export function skyState(hour) {
  const h = wrap(hour);
  const angle = (h - 6) * Math.PI / 12;
  const altitude = Math.sin(angle);
  return {
    daylight: smooth(altitude, -0.14, 0.33),
    twilight: (1 - smooth(Math.abs(altitude), 0.035, 0.43)) * smooth(altitude, -0.34, -0.03),
    night: 1 - smooth(altitude, -0.24, 0.14),
    altitude,
    east: Math.cos(angle),
  };
}

function skyDome(scene) {
  const uniforms = {
    skyPhoto: { value: null },
    hasPhoto: { value: 0 },
    daylight: { value: 1 },
    twilight: { value: 0 },
    solarAngle: { value: new THREE.Vector3(1, 0.4, 0).normalize() },
    rainfall: weather.rain,
    haze: weather.fog,
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec3 skyRay;
      void main() {
        skyRay = position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = p.xyww;
      }
    `,
    fragmentShader: `
      uniform sampler2D skyPhoto;
      uniform float hasPhoto;
      uniform float daylight;
      uniform float twilight;
      uniform float rainfall;
      uniform float haze;
      uniform vec3 solarAngle;
      varying vec3 skyRay;

      float hash(vec2 c) {
        return fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453);
      }
      void main() {
        vec3 ray = normalize(skyRay);
        float height = max(0.0, ray.y);
        float longitude = atan(ray.z, ray.x);
        float latitude = asin(clamp(ray.y, -1.0, 1.0));
        vec2 photoUv = vec2(fract((longitude - 1.9) * 0.15915494 + 0.5), latitude * 0.31830989 + 0.5);
        vec3 photographed = texture2D(skyPhoto, photoUv).rgb * 0.61;
        vec3 fallback = mix(vec3(.50,.71,.91), vec3(.12,.33,.66), pow(height,.62));
        vec3 day = mix(fallback, photographed, hasPhoto);
        vec3 night = mix(vec3(.051,.061,.105), vec3(.006,.011,.031), pow(height,.40));
        float direction = max(0.0, dot(normalize(ray.xz + vec2(.0001)), normalize(solarAngle.xz)));
        float horizon = exp(-height * 5.6);
        vec3 sunset = mix(vec3(.10,.07,.19), vec3(.86,.31,.116), horizon * (.43 + direction * .57));
        vec3 color = mix(night, day, daylight);
        color = mix(color, sunset, twilight * .77);
        float cloudCover = clamp(rainfall*.88 + haze*.59, 0., 1.);
        float cloudLayers = .77 + .13 * sin(ray.z*4.1 + ray.x*3.2 + height*5.3)
          + .10 * sin(ray.x*12.4 - ray.z*7.7 + height*2.);
        vec3 overcastHorizon = mix(vec3(.045,.053,.075), vec3(.37,.43,.50), daylight);
        vec3 overcastHigh = mix(vec3(.015,.023,.041), vec3(.19,.25,.34), daylight);
        vec3 cloud = mix(overcastHorizon,overcastHigh,smoothstep(0.,.73,height)) * cloudLayers;
        color = mix(color, cloud, cloudCover);

        vec2 stars = vec2(longitude * 116., latitude * 120.);
        float pattern = hash(floor(stars));
        vec2 jitter = vec2(hash(floor(stars)+19.1), hash(floor(stars)+41.3));
        float dotSize = length(fract(stars) - (.2 + .6 * jitter));
        float star = (1.0 - smoothstep(.022, .096, dotSize)) * step(.986, pattern);
        color += vec3(.28,.33,.44) * star * smoothstep(.24,.58,height) * (1. - daylight) * (1. - twilight) * (1.-cloudCover) * .70;
        gl_FragColor = vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 56, 28), material);
  dome.frustumCulled = false;
  dome.renderOrder = -1000;
  scene.add(dome);
  return uniforms;
}

export function makeDayCycle(scene, hemisphere, sun, button) {
  const sky = skyDome(scene);
  const daytime = new THREE.Color('#adc7db');
  const nighttime = new THREE.Color('#26354f');
  const warmFog = new THREE.Color('#bd806e');
  const fogDay = new THREE.Color('#a6b4c2');
  const fogNight = new THREE.Color('#303d54');
  const lowClouds = new THREE.Color();
  const whiteSun = new THREE.Color('#fff2e2');
  const duskSun = new THREE.Color('#ffc088');
  const coolMoon = new THREE.Color('#728dc4');
  const direction = new THREE.Vector3();
  let hour = 15.9;
  let state = skyState(hour);
  let blend;
  let shownMinute = -1;
  let shownDestination;

  button.disabled = false;
  button.addEventListener('click', () => {
    const targetHour = skyState(hour).night >= 0.5 ? 13 : 21;
    blend = { from: { ...state }, time: 0 };
    hour = targetHour;
    button.setAttribute('aria-label', targetHour === 21 ? 'Jump to daylight' : 'Jump to night');
  });

  function updateClock() {
    const minute = Math.floor(hour * 60);
    const toDay = skyState(hour).night >= 0.5;
    if (minute !== shownMinute) {
      const h = Math.floor(minute / 60);
      button.textContent = (h % 12 || 12) + ':' + String(minute % 60).padStart(2, '0') + (h < 12 ? ' AM' : ' PM');
      shownMinute = minute;
    }
    if (shownDestination !== toDay) {
      const action = toDay ? 'Jump to daylight' : 'Jump to night';
      button.title = action;
      button.setAttribute('aria-label', action);
      shownDestination = toDay;
    }
  }

  return {
    setPanorama(texture) {
      sky.skyPhoto.value = texture;
      sky.hasPhoto.value = 1;
    },
    update(dt, focus, x, z, cameraHeight = 2) {
      hour = wrap(hour + dt * hoursPerSecond);
      state = skyState(hour);
      if (blend) {
        blend.time += dt;
        const amount = smooth(blend.time, 0, 1.25);
        if (amount >= 1) blend = undefined;
        else for (const key of Object.keys(state)) state[key] = mix(blend.from[key], state[key], amount);
      }
      const { daylight, twilight, altitude, east, night } = state;
      const lowVisibility = Math.max(weather.rain.value * .43, weather.fog.value * .36);
      nightLight.value = Math.max(night, lowVisibility);
      waterDay.value = daylight;
      sky.daylight.value = daylight;
      sky.twilight.value = twilight;
      const clouds = Math.max(weather.rain.value * 0.81, weather.fog.value * 0.71);
      lowClouds.copy(fogNight).lerp(fogDay, daylight);
      waterSky.value.copy(nighttime).lerp(daytime, daylight).lerp(warmFog, twilight * 0.42)
        .lerp(lowClouds, clouds);
      scene.fog.color.copy(waterSky.value);
      const altitudeFade = 1 / (1 + Math.max(0, cameraHeight - 2) / 84);
      const weatherFog = (weather.rain.value * 0.00185 + weather.fog.value * 0.0067) * altitudeFade;
      scene.fog.density = mix(0.000071, 0.000054, daylight) + weatherFog;
      scene.environmentIntensity = mix(0.065, 0.42, daylight) * (1 - clouds * 0.45);

      direction.set(east * 1.2, Math.max(0.12, altitude), -0.60).normalize();
      sky.solarAngle.value.copy(direction);
      hemisphere.intensity = mix(0.47, 1.75, daylight) * (1 - clouds * 0.32);
      sun.color.copy(coolMoon).lerp(whiteSun, daylight).lerp(duskSun, twilight * daylight * 0.86);
      sun.intensity = mix(0.135, 2.30, daylight) * (1 - twilight * 0.44) * (1 - clouds * 0.87);
      sun.castShadow = focus && daylight > 0.42 && clouds < 0.66;
      sun.target.position.set(Math.round(x), 0, Math.round(z));
      if (daylight < 0.07) direction.set(-0.65, 0.85, 0.48).normalize();
      sun.position.copy(direction).multiplyScalar(145).add(sun.target.position);
      updateClock();
    },
  };
}
