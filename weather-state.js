import { MathUtils, Matrix4 } from 'three';

export const weather = {
  rain: { value: 0 },
  fog: { value: 0 },
  wet: { value: 0 },
  seconds: { value: 0 },
  pavementReflection: { value: null },
  pavementProjection: { value: new Matrix4() },
  reflectionReady: { value: 0 },
};

export function weatherTargets(condition, seconds) {
  if (condition !== 'auto') return { rain: Number(condition === 'rain'), fog: condition === 'fog' ? 1 : condition === 'rain' ? .22 : 0 };
  const phase = MathUtils.euclideanModulo(seconds, 228);
  const band = (start, peak, taper, end) =>
    MathUtils.smoothstep(phase, start, peak) * (1 - MathUtils.smoothstep(phase, taper, end));
  const rain = band(32, 55, 91, 116) * (.77 + .15 * Math.sin(phase * .32))
    + band(173, 185, 194, 210) * .39;
  const fog = band(99, 120, 143, 164) * .74 + rain * .22;
  return { rain, fog };
}

export function updateWeather(condition, dt) {
  const { rain, fog } = weatherTargets(condition, weather.seconds.value);
  weather.rain.value = MathUtils.damp(weather.rain.value, rain, 2.8, dt);
  weather.fog.value = MathUtils.damp(weather.fog.value, fog, 2, dt);
  const wet = Math.min(1, rain * 1.4);
  weather.wet.value = MathUtils.damp(weather.wet.value, wet, wet > weather.wet.value ? 1.45 : 0.26, dt);
  weather.seconds.value += dt;
}
