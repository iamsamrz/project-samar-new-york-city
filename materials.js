import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { nightLight, waterSky } from './day-cycle.js';
import { applyWetPavement } from './wet-material.js';
import { weather } from './weather-state.js';

const path = name => import.meta.env.BASE_URL + 'materials/' + name;
const textureLoader = new THREE.TextureLoader();
const surfaceTextures = new Map();

export function photoTexture(name, repeat = false) {
  const key = name + ':' + repeat;
  if (surfaceTextures.has(key)) return surfaceTextures.get(key);
  const map = textureLoader.load(path(name + '.webp'));
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 6;
  if (repeat) map.wrapS = map.wrapT = THREE.RepeatWrapping;
  surfaceTextures.set(key, map);
  return map;
}

export async function setDaylight(scene) {
  const environment = await new HDRLoader().loadAsync(path('daylight.hdr'));
  environment.mapping = THREE.EquirectangularReflectionMapping;
  scene.environment = environment;
  scene.environmentRotation.y = 1.9;
  return environment;
}

const photoBlend = {
  asphalt: ['asphalt', 9, 0.72],
  'road-damage': ['asphalt', 2.1, 0.23],
  sidewalk: ['sidewalk', 8, 0.73],
  grass: ['grass', 10, 0.58],
  paint: ['asphalt', 7, 0.22],
};

const facade = `
  vec3 faceNormal = normalize(photoNormal);
  float up = abs(faceNormal.y);
  vec3 along = normalize(vec3(faceNormal.z, 0.00002, -faceNormal.x));
  vec2 uv = vec2(dot(along, worldSample), worldSample.y);
  float style = layoutInfo.x;
  float width = layoutInfo.y;
  float height = layoutInfo.z;
  float localX = layoutInfo.w;
  float fitted = step(0.1, width);
  float isBrick = 1.0 - step(0.35, abs(style - 1.0));
  float horizontalCladding = 1.0 - step(.35, abs(style - 7.0));
  float verticalCladding = 1.0 - step(.35, abs(style - 8.0));
  float isGlass = 1.0 - step(.35, abs(style - 2.0)) + horizontalCladding + verticalCladding;
  float isLoft = 1.0 - step(0.35, abs(style - 3.0));
  float isIron = 1.0 - step(0.35, abs(style - 4.0));
  float isCopper = 1.0 - step(0.35, abs(style - 5.0));
  float isSiding = 1.0 - step(.35, abs(style - 6.0));
  float y = worldSample.y;
  vec3 stonePhoto = texture2D(stone, uv / 4.1).rgb;
  vec3 brickPhoto = texture2D(brick, uv / 3.2).rgb;
  vec3 cladPhoto = texture2D(cladding, uv / 10.4).rgb;
  vec3 roofPhoto = texture2D(roofing, worldSample.xz / 8.2).rgb;
  vec3 paint = diffuseColor.rgb;
  vec3 masonry = mix(stonePhoto, brickPhoto, isBrick * .92);
  masonry = mix(masonry, brickPhoto * vec3(1.16, 1.10, 1.04), isLoft * .32);
  masonry = mix(masonry, cladPhoto, isGlass * .75);
  vec3 wall = mix(paint, masonry, mix(.44, .26, isSiding));
  float weathering = sin(uv.x * .74 + sin(y * .43)) * sin(y * .81 - uv.x * .21);
  float runoff = sin(uv.x * 2.9 + sin(uv.x * .79)) * sin(y * .21 + uv.x * .15);
  wall *= 1.0 + (1.0 - isGlass * .87) * (.055 * weathering + .029 * runoff);
  float board = sin(6.28318 * y / .21);
  wall *= 1.0 - isSiding * max(0.0, board - .60) * 0.21 * (1.0 - smoothstep(.026, .085, fwidth(y)));

  float ground = mix(3.55, 4.4, isGlass);
  ground = mix(ground, 2.78, isSiding);
  float floorTarget = 3.18 + isGlass * .69 + isLoft * .21 - isSiding * .25 + horizontalCladding * .3;
  float floors = max(1.0, floor(max(.1, height - ground - .42) / floorTarget + .5));
  float floorHeight = mix(floorTarget, clamp((height - ground - .42) / floors, 2.65, 4.65), fitted);
  float bayTarget = 2.55 - isGlass * .61 + isLoft * .58 + isSiding * .56
    + horizontalCladding * 1.08 - verticalCladding * .43;
  float bays = max(1.0, floor(width / bayTarget + .44));
  float span = mix(bayTarget, max(1.1, width) / bays, fitted);
  vec2 grid = vec2(mix(uv.x, localX, fitted) / span, (y - ground) / floorHeight);
  vec2 station = floor(grid);
  vec2 uvBay = fract(grid);
  vec2 edge = abs(uvBay - .5);
  vec2 pixel = max(fwidth(grid), vec2(.0018));
  vec3 faceOrigin = worldSample + along * localX;
  float facadeKey = dot(floor(vec2(faceOrigin.x, faceOrigin.z) * .07 + .5), vec2(7.67, 35.17));
  float seed = fract(sin(dot(station, vec2(38.57, 17.29)) + facadeKey) * 18719.17);
  float variety = fract(sin(facadeKey + 59.37) * 13521.27);
  vec2 size = vec2(.222 + .071 * variety + .177 * isGlass + .041 * isLoft
    + horizontalCladding * .033, .323 + .045 * variety + .06 * isGlass
    - horizontalCladding * .045 + verticalCladding * .046);
  vec2 clearSize = size - vec2(.036, .026);
  vec2 frameInset = vec2(1.0) - smoothstep(size - pixel, size + pixel, edge);
  vec2 glassInset = vec2(1.0) - smoothstep(clearSize - pixel, clearSize + pixel, edge);
  float detail = 1.0 - smoothstep(.17, .54, max(pixel.x, pixel.y));
  float windowRoom = smoothstep(ground - .22, ground + .25, y) *
    mix(1.0, 1.0-smoothstep(height-.47,height-.06,y), fitted) * mix(1.0,smoothstep(1.4,2.0,width),fitted);
  float opening = frameInset.x * frameInset.y * detail * windowRoom;
  float glazing = glassInset.x * glassInset.y * detail * windowRoom;
  float sash = (1.0-smoothstep(.014,.018+pixel.x,edge.x)) * glazing * (1.0-isGlass*.76);
  float rail = (1.0-smoothstep(.011,.015+pixel.y,abs(uvBay.y-.49))) * glazing * (.68 + .18*isLoft);
  float sill = (1.0-smoothstep(.013,.018+pixel.y,abs(uvBay.y-(.48-size.y)))) * frameInset.x * windowRoom * detail;
  float lintel = (1.0-smoothstep(.045,.065+pixel.y,abs(uvBay.y-(.55+size.y)))) * frameInset.x * windowRoom * detail;
  vec3 glassDay = mix(vec3(.020,.028,.035), vec3(.093,.127,.148), smoothstep(.16,.95,uvBay.y));
  glassDay *= .73 + .48 * seed + .3 * isGlass;
  float blind = (1.0-smoothstep(.34+seed*.38,.42+seed*.38,uvBay.y)) * smoothstep(.82,.87,seed) * (1.0-isGlass*.59);
  glassDay = mix(glassDay, vec3(.30,.29,.23), blind * .59);
  vec3 glassNight = mix(vec3(.015,.020,.028), vec3(.031,.045,.062), uvBay.y);
  vec3 towardCamera = normalize(cameraPosition - worldSample);
  vec3 viewNormal = faceNormal * mix(-1.0, 1.0, step(0.0, dot(towardCamera, faceNormal)));
  vec3 reflectedRay = reflect(-towardCamera, viewNormal);
  float grazing = pow(1.0 - max(0.0, dot(towardCamera, viewNormal)), 3.5);
  float panelAngle = dot(reflectedRay.xz, vec2(.77, -.64));
  float skyAmount = smoothstep(-.14, .39, reflectedRay.y + .09 + .06 * panelAngle);
  float cloudBand = .52 + .27 * sin(reflectedRay.x * 5.4 + reflectedRay.y * 8.1)
    + .21 * sin(reflectedRay.z * 8.9 - reflectedRay.x * 1.8);
  vec3 skyReflection = mix(facadeSky * vec3(.39,.49,.62), facadeSky * vec3(.84,.99,1.10),
    clamp(skyAmount * .66 + cloudBand * .34, 0.0, 1.0));
  float glassReflection = isGlass * (.51 + .39 * grazing) + (1.0-isGlass) * (.12 + .36 * grazing);
  vec3 reflection = mix(mix(glassDay, glassNight, cityNight), skyReflection, glassReflection);
  vec3 spandrel = mix(paint * vec3(.43,.50,.56), skyReflection * .79, .57);
  wall = mix(wall, spandrel, isGlass * windowRoom * (.74 + .15 * horizontalCladding));
  vec3 frame = mix(wall * .38, stonePhoto * .67, .26 * isBrick + .34 * isLoft + .13 * isSiding);
  wall = mix(wall, frame, opening);
  wall = mix(wall, reflection, glazing);
  wall = mix(wall, frame * .68, max(rail, sash) * .84);
  float mullion = (1.0 - smoothstep(.007, .024 + pixel.x, abs(edge.x - size.x))) * detail;
  wall = mix(wall, mix(paint * .46, skyReflection * .88, .27),
    mullion * isGlass * windowRoom * (.47 + .35 * verticalCladding));
  wall = mix(wall, stonePhoto * 1.12, max(sill * .71, lintel * .37) * (1.0-isGlass));

  float baseBand = smoothstep(.14,.27,y) * (1.0-smoothstep(.62,.79,y));
  float belt = 1.0-smoothstep(.055,.19,abs(y - ground));
  float cornice = (1.0-smoothstep(.08,.26,abs(y-height+.37))) * fitted;
  float pier = (1.0-smoothstep(.11,.35,min(localX,width-localX))) * fitted;
  wall = mix(wall, mix(paint, stonePhoto, .55) * .75, max(baseBand*.53,belt*.56));
  wall = mix(wall, stonePhoto * .96, cornice * (.68 - isGlass*.37));
  wall *= 1.0 - pier * .12;
  float commercial = smoothstep(.36,.59,variety + isGlass*.38 + isLoft*.23) * (1.0-isSiding) *
    mix(1.0, smoothstep(6.0,10.0,width), fitted);
  float groundEdge = abs(uvBay.x-.5);
  float showcase = (1.0 - smoothstep(.362,.39+pixel.x,groundEdge)) * smoothstep(.46,.58,y) *
    (1.0-smoothstep(ground-.58,ground-.41,y)) * commercial * detail;
  vec3 displayGlass = mix(vec3(.055,.077,.085), vec3(.108,.145,.137), smoothstep(.65,ground,y));
  wall = mix(wall, displayGlass, showcase * .91);
  float frameGround = max(1.0-smoothstep(.013,.03+pixel.x,groundEdge), 1.0-smoothstep(.035,.086,abs(y-ground+.84)));
  wall = mix(wall, frame, frameGround * showcase);

  // Sample photographic windows and shop bays within the surveyed wall dimensions.
  float storeCount = max(1.0, floor(width / 6.2 + .5));
  float storeGrid = localX * storeCount / max(width, 1.0);
  vec2 storeUV = vec2(fract(storeGrid), (y - .16) / max(ground - .18, 1.0));
  vec2 windowUV = (uvBay - .5) / (size * 2.0 + vec2(.12, .08)) + .5;
  float isStore = 1.0 - step(ground, y);
  float windowChoice = floor(fract(variety * .73 + seed * .39 + isSiding * .53) * 4.0);
  float shopChoice = floor(fract(variety + floor(storeGrid) * .618) * 4.0);
  vec2 cellUV = clamp(mix(windowUV, storeUV, isStore), 0.0, 1.0);
  vec2 atlasUV = (vec2(mix(windowChoice, shopChoice, isStore), 1.0 - isStore) +
    mix(vec2(.023), vec2(.977), cellUV)) / vec2(4.0, 2.0);
  vec3 actualFacade = texture2D(streetDetails, atlasUV).rgb;
  float windowPhoto = opening * fitted * (1.0 - isGlass) * (.74 + .15 * isBrick);
  float storePhoto = smoothstep(.03,.085,storeUV.x) * smoothstep(.03,.085,1.0-storeUV.x) *
    smoothstep(.005,.065,storeUV.y) * smoothstep(.006,.095,1.0-storeUV.y) *
    step(.56, commercial) * fitted * smoothstep(5.0,6.5,width) * (1.0-isGlass*.85);
  float photoDetail = 1.0 - smoothstep(.12,.40,max(pixel.x,pixel.y));
  wall = mix(wall, actualFacade * mix(.93,.74,cityNight),
    mix(windowPhoto, storePhoto, isStore) * photoDetail);
  wall *= .91 + .09 * smoothstep(.1,6.0,y);

  float facadeGlass = max(glazing * (1.0 - max(sash, rail)), showcase * (1.0 - frameGround));
  float facadeRelief = .027 * max(max(sill, lintel), cornice) - .026 * opening - .023 * facadeGlass;
  float ironGlass = 0.0;
  float ironStore = 0.0;
  float ironRoom = 0.0;
  vec3 ironInterior = vec3(0.0);
  if (isIron > .5) {
    // Set bay directions from the two long walls of the surveyed landmark mesh.
    vec2 relative = worldSample.xz - vec2(-1226.45, 4300.35);
    vec2 avenue = normalize(vec2(-.10, 1.0));
    vec2 broadway = normalize(vec2(-.51, .86));
    vec2 axis = abs(dot(faceNormal.xz, avenue)) < abs(dot(faceNormal.xz, broadway)) ? avenue : broadway;
    float ironX = dot(relative, axis);
    float tipBlend = 1.0 - smoothstep(1.4, 3.8, length(relative));
    ironX = mix(ironX, atan(relative.x + .001, relative.y + 2.3) * 2.65, tipBlend);
    float level = y < 13.8 ? (y - 4.8) / 4.5 : (y - 13.8) / 3.85 + 2.0;
    vec2 bayGrid = vec2(ironX / 2.77 + .43, level);
    vec2 cell = fract(bayGrid);
    vec3 bay = texture2D(flatiron, bayGrid).rgb;
    ironRoom = fract(sin(dot(floor(bayGrid), vec2(27.73,11.83))) * 17727.32);
    float windowX = 1.0 - smoothstep(.215,.237,abs(cell.x-.532));
    float frameY = smoothstep(.31,.43,cell.y) * (1.0 - smoothstep(.926,.966,cell.y));
    ironGlass = windowX * frameY * detail * smoothstep(4.77,4.87,y);
    float band = 1.0 - smoothstep(.038,.080,abs(cell.y-.19));
    vec3 limestone = mix(vec3(.38,.34,.276), stonePhoto * vec3(.89,.84,.75), .46);
    float ornament = (1.0 - smoothstep(.40,.49,abs(cell.x-.52))) * mix(.58,.84,1.0-smoothstep(13.8,20.0,y));
    vec3 upperStone = mix(limestone * (1.0 + .05*weathering), bay * vec3(.91,.80,.66), ornament);
    upperStone = mix(upperStone, limestone * 1.08, band * .66);
    upperStone = mix(upperStone, mix(bay * vec3(.53,.59,.60), glassNight, cityNight*.72), ironGlass);

    // Keep the taller display windows and stone piers separate from the upper-floor photo.
    float storefrontX = 1.0 - smoothstep(.275,.31,abs(cell.x-.5));
    float archTop = 3.58 - pow(abs(cell.x-.5), 2.0) * 6.5;
    ironStore = storefrontX * smoothstep(.24,.31,y) * (1.0-smoothstep(archTop-.04,archTop+.03,y)) * detail;
    float mullions = max(1.0-smoothstep(.017,.032,abs(cell.x-.5)),
      1.0-smoothstep(.029,.057,abs(y-2.67)));
    float reveal = smoothstep(.06,.13,.30-abs(cell.x-.5)) * smoothstep(.035,.30,archTop-y);
    float shopSeed = fract(sin((floor(bayGrid.x) + sign(dot(relative, vec2(.90,.44))) * 23.0)*73.17)*29734.17);
    float shade = smoothstep(2.12 + .67 * shopSeed, 2.21 + .67 * shopSeed, y);
    float backWall = smoothstep(.10,.29,abs(cell.x-.52)) * .34;
    float furnishings = (1.0-smoothstep(.9,1.39,y)) * (.5 + .5*sin(cell.x*45.0 + shopSeed*6.3));
    float roomLight = mix(.13,1.0,smoothstep(.14,.40,shopSeed)) * mix(.51,1.0,shopSeed);
    ironInterior = mix(vec3(.19,.105,.052), vec3(.15,.145,.122), smoothstep(.6,.8,shopSeed))
      * roomLight * (.35 + .65 * reveal) * (1.0 - .55 * shade - .28 * furnishings - backWall);
    float baseCourse = 1.0 - smoothstep(.026,.043,abs(fract(y/.57)-.5)*.57);
    float ledge = 1.0 - smoothstep(.05,.13,abs(y-4.48));
    vec3 baseStone = limestone * (1.04 - baseCourse * .17 + ledge * .17);
    vec3 shopGlass = mix(vec3(.052,.051,.048), vec3(.106,.088,.064), smoothstep(.36,3.5,y));
    baseStone = mix(baseStone, mix(shopGlass * (.43 + reveal * .57), limestone*.23, mullions), ironStore);
    wall = mix(baseStone, upperStone, smoothstep(4.75,4.82,y));
    facadeGlass = max(ironGlass, ironStore * (1.0 - mullions));
    facadeRelief = .033 * band * smoothstep(4.8,5.0,y) + .047 * ledge - .028 * ironStore - .04 * ironGlass;
  }
  float isWall = 1.0-smoothstep(.25,.72,up);
  facadeGlass *= isWall * (1.0-isCopper);
  facadeRelief *= isWall * (1.0-isCopper);
  float roofTone = .92 + .08 * sin(worldSample.x * .032 + worldSample.z * .017)
    * sin(worldSample.z * .036 - worldSample.x * .014);
  vec3 roofSurface = mix(paint * .78, roofPhoto * .79, .59) * roofTone;
  vec3 result = mix(wall, roofSurface, smoothstep(.32,.88,up));
  float splashHeight = .27 + .38 * (.5 + .5 * sin(localX * 1.39 + facadeKey));
  float splash = 1.0 - smoothstep(.11,splashHeight,y);
  float facadeDamp = facadeWet * max(smoothstep(.32,.88,up) * .42, isWall * (.12 + splash * .44));
  result *= 1.0 - facadeDamp * (1.0 - facadeGlass) * .33;
  diffuseColor.rgb = mix(result, paint, isCopper);

  float occupancy = fract(sin(dot(station, vec2(7.73, 71.63)) + facadeKey * 1.312) * 16427.32);
  float litFloor = fract(sin(station.y * 17.17 + facadeKey * 2.11) * 25131.17);
  float lamp = smoothstep(.75,.85,occupancy + (litFloor - .42) * .31 + .07 * isGlass);
  float litGlass = glazing * (1.0-max(sash,rail)*.89);
  float warm = smoothstep(.62,.93,1.0-seed);
  vec3 interior = mix(vec3(.49,.64,.83), vec3(1.0,.61,.32), .49 + .51 * warm);
  float shadowInside = 1.0-.42*smoothstep(.64,.91,uvBay.y);
  vec3 facadeEmissive = (1.0-smoothstep(.25,.72,up)) * (1.0-isCopper) * cityNight *
    (mix(litGlass * lamp, ironGlass * smoothstep(.7,.79,ironRoom), isIron) * interior * (.068 + .16*seed) * shadowInside
    + showcase * smoothstep(.56,.79,variety) * (1.0-isIron) *
      mix(vec3(.14,.085,.045), actualFacade * vec3(.37,.24,.13), storePhoto)
    + ironStore * facadeGlass * ironInterior);
`;

export function cityMaterial(unlit, surface) {
  const isFacade = surface === 'building';
  const Material = isFacade ? THREE.MeshStandardMaterial : unlit ? THREE.MeshBasicMaterial : THREE.MeshLambertMaterial;
  const material = new Material({ vertexColors: true, side: THREE.DoubleSide });
  if (!surface) return material;
  material.customProgramCacheKey = () => 'city-' + surface;
  material.onBeforeCompile = shader => {
    let code;
    let uniforms;
    if (isFacade) {
      uniforms = { brick: 'brick', stone: 'stone', cladding: 'glass', roofing: 'roof', flatiron: 'flatiron', streetDetails: 'street-detail-atlas' };
      code = facade;
      shader.uniforms.cityNight = nightLight;
      shader.uniforms.facadeSky = waterSky;
      shader.uniforms.facadeWet = weather.wet;
    } else {
      const [texture, scale, amount] = photoBlend[surface];
      uniforms = { sampleMap: texture };
      code = `
        vec3 actual = texture2D(sampleMap, worldSample.xz / ${scale.toFixed(2)}).rgb;
        float variation = 0.89 + 0.11 * sin(dot(worldSample.xz, vec2(0.35, 0.51)));
        ${surface === 'paint' ? 'diffuseColor.rgb *= 0.75 + 0.28 * (actual.r * 2.0 + variation);' :
          `diffuseColor.rgb = mix(diffuseColor.rgb, actual * variation, ${amount.toFixed(2)});`}
      `;
    }
    let definitions = isFacade ? 'uniform float cityNight;\nuniform vec3 facadeSky;\nuniform float facadeWet;\n' : '';
    for (const [name, texture] of Object.entries(uniforms)) {
      shader.uniforms[name] = { value: photoTexture(texture, name !== 'streetDetails') };
      definitions += 'uniform sampler2D ' + name + ';\n';
    }
    const varyings = 'varying vec3 worldSample;\n' + (isFacade ? 'varying vec4 layoutInfo;\nvarying vec3 photoNormal;\n' : '');
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + varyings + (isFacade ? 'attribute vec4 facadeLayout;\n' : ''))
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nworldSample = position;\n' + (isFacade ? 'layoutInfo = facadeLayout;\nphotoNormal = normal;\n' : ''));
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + varyings + definitions)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + code);
    if (isFacade) shader.fragmentShader = shader.fragmentShader
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(.86 - .24 * facadeDamp, .25, facadeGlass);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = facadeGlass * .30;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 wallDx = dFdx(-vViewPosition);
        vec3 wallDy = dFdy(-vViewPosition);
        vec3 wallRx = cross(wallDy, normal);
        vec3 wallRy = cross(normal, wallDx);
        float wallDet = dot(wallDx, wallRx);
        vec3 wallSlope = sign(wallDet) * (dFdx(facadeRelief) * wallRx + dFdy(facadeRelief) * wallRy);
        normal = normalize(max(abs(wallDet), .0000001) * normal - wallSlope);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += facadeEmissive;');
    if (surface === 'asphalt' || surface === 'sidewalk' || surface === 'road-damage') {
      applyWetPavement(shader, surface === 'sidewalk' ? .58 : 1);
    }
  };
  return material;
}
