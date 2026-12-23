import { weather } from './weather-state.js';
import { nightLight } from './day-cycle.js';

const declaration = `
  uniform float pavementWetness;
  uniform float wetTime;
  uniform float rainfall;
  uniform float reflectionReady;
  uniform float pavementGloss;
  uniform float reflectionNight;
  uniform sampler2D pavementReflection;
  uniform mat4 pavementProjection;

  float wetHash(vec2 v) {
    return fract(sin(dot(v, vec2(103.19, 73.17))) * 35285.28);
  }

  float wetNoise(vec2 v) {
    vec2 p = floor(v), f = fract(v);
    f = f*f*(3.-2.*f);
    return mix(mix(wetHash(p), wetHash(p+vec2(1.,0.)), f.x),
      mix(wetHash(p+vec2(0.,1.)), wetHash(p+1.), f.x), f.y);
  }
`;

const surface = `
  float saturation = pavementWetness;
  float waterPattern = wetNoise(worldSample.xz * .22) * .70 + wetNoise(worldSample.xz * 1.19) * .30;
  float puddle = smoothstep(.43, .78, waterPattern);
  diffuseColor.rgb *= 1.0 - saturation * (.19 + .28 * puddle) * pavementGloss;

  vec3 fromGround = cameraPosition - worldSample;
  float depth = length(fromGround);
  float grazing = pow(1. - clamp(normalize(fromGround).y, 0., 1.), 2.4);
  vec3 wetGlow = vec3(0.);
  if (reflectionReady > .5 && saturation > .04) {
    vec4 imagePoint = pavementProjection * vec4(worldSample.x, .15, worldSample.z, 1.);
    vec2 uv = imagePoint.xy / max(.001, imagePoint.w);
    vec2 broken = vec2(wetNoise(worldSample.xz * 2.3 + vec2(wetTime*.75,0.)),
      wetNoise(worldSample.zx * 2.6 - vec2(0.,wetTime*.8))) - .5;
    uv += broken * vec2(.76, 1.25) * (.0026 + rainfall*.0052) * (.50 + grazing);
    vec2 edge = min(uv, 1.-uv);
    float inView = smoothstep(0.,.065,edge.x)*smoothstep(0.,.055,edge.y)*step(.001,imagePoint.w);
    vec2 smear = vec2(.0035,.0128) * (1.-puddle);
    vec3 bounced = (texture2D(pavementReflection, uv).rgb*2.
      + texture2D(pavementReflection, uv+smear).rgb
      + texture2D(pavementReflection, uv-smear).rgb) * .25;
    float sheen = inView * saturation * (.19 + .81*grazing) * (.27 + .73*puddle);
    wetGlow += bounced * sheen * (1.-smoothstep(125., 265., depth)) * mix(.63, 1.29, reflectionNight) * pavementGloss;
  }

  vec2 dropCell = floor(worldSample.xz * 3.1);
  float seed = wetHash(dropCell);
  float dropAge = fract(wetTime * (.82 + seed*.74) + seed*7.);
  float ringDistance = length(fract(worldSample.xz * 3.1) - vec2(.22 + seed*.56, .52));
  float ripple = 1. - smoothstep(.013, .031, abs(ringDistance - dropAge*.34));
  wetGlow += vec3(.027,.039,.052) * ripple * (1.-dropAge) * rainfall * saturation
    * (1.-smoothstep(12.,30.,depth)) * step(.69,seed) * (.22 + grazing*.78);
`;

export function applyWetPavement(shader, gloss) {
  Object.assign(shader.uniforms, {
    pavementWetness: weather.wet,
    pavementGloss: { value: gloss },
    reflectionNight: nightLight,
    wetTime: weather.seconds,
    rainfall: weather.rain,
    reflectionReady: weather.reflectionReady,
    pavementReflection: weather.pavementReflection,
    pavementProjection: weather.pavementProjection,
  });
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\n' + declaration)
    .replace('#include <emissivemap_fragment>', surface + '\n#include <emissivemap_fragment>\ntotalEmissiveRadiance += wetGlow;');
}
