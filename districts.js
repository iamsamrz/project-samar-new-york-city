import { Group } from 'three';
import { makeBuildings, makeDistrict } from './city.js';
import { makeRoadFeatureIndex } from './road-features.js';

export async function fetchMapData(path) {
  const response = await fetch(import.meta.env.BASE_URL + path);
  if (!response.ok) throw new Error('Map data could not load: ' + path);
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
}

export function streamDistricts(scene, data, detail, excluded, bikeTiles = [], region = {}) {
  const streets = new Set(data.tiles);
  const bike = new Set(bikeTiles);
  const regional = new Set(region.tiles);
  const regionalBuildings = new Set(region.buildings);
  const known = new Set([...streets, ...bike, ...regional, ...regionalBuildings]);
  const loaded = new Map();
  const loading = new Map();
  const retryAfter = new Map();
  const roadFeatures = makeRoadFeatureIndex();
  const size = data.tile_size;
  let current = [];
  let visible = new Set();
  let viewKey = '';
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));

  function cells(x, z, radius) {
    const results = [];
    for (let col = Math.floor((x - radius) / size); col <= Math.floor((x + radius) / size); col++) {
      for (let row = Math.floor((z - radius) / size); row <= Math.floor((z + radius) / size); row++) {
        const key = col + '_' + row;
        if (known.has(key)) {
          const distance = Math.hypot((col + 0.5) * size - x, (row + 0.5) * size - z);
          results.push({ key, distance });
        }
      }
    }
    return results.sort((a, b) => a.distance - b.distance).map(item => item.key);
  }

  function load(key) {
    if (loaded.has(key)) return Promise.resolve();
    if (loading.has(key)) return loading.get(key);
    const progress = (async () => {
      const [tile, paths, outside, footprints] = await Promise.all([
        streets.has(key) ? fetchMapData('districts/' + key + '.bin') : { streets: [], buildings: [] },
        bike.has(key) ? fetchMapData('bikeways/' + key + '.bin') : [],
        regional.has(key) ? fetchMapData('regional/' + key + '.bin') : [],
        regionalBuildings.has(key) ? fetchMapData('regional-buildings/' + key + '.bin') : [],
      ]);
      tile.streets.push(...paths, ...outside);
      // Give the previous district a frame to render before uploading more geometry.
      await frame();
      const group = new Group();
      const district = makeDistrict(group, tile);
      const coarse = new Group();
      makeBuildings(coarse, tile.buildings, excluded);
      group.add(coarse);
      if (footprints.length) makeBuildings(group, footprints, excluded, true);
      group.visible = visible.has(key);
      for (const feature of district.roadFeatures) roadFeatures.add(feature);
      loaded.set(key, { district, group, coarse, used: performance.now() });
      scene.add(group);
    })().finally(() => loading.delete(key));
    loading.set(key, progress);
    return progress;
  }

  async function warm(x, z) {
    const nearby = cells(x, z, 900);
    if (!nearby.length) throw new Error('Map has no road data near this starting point.');
    await Promise.all(nearby.map(load));
  }

  function update(x, z, radius) {
    const signature = [Math.floor(x / 500), Math.floor(z / 500), Math.round(radius / 900)].join(':');
    if (signature !== viewKey) {
      viewKey = signature;
      current = cells(x, z, radius + 700);
      visible = new Set(current);
      const now = performance.now();
      for (const [key, value] of loaded) {
        value.group.visible = visible.has(key);
        if (value.group.visible) value.used = now;
      }
      if (loaded.size > 45) {
        const old = [...loaded].filter(([key]) => !visible.has(key)).sort((a, b) => a[1].used - b[1].used);
        for (const [key, value] of old.slice(0, loaded.size - 45)) {
          for (const feature of value.district.roadFeatures) roadFeatures.remove(feature);
          scene.remove(value.group);
          value.group.traverse(object => {
            if (object.isMesh) {
              object.geometry.dispose();
              object.material.dispose();
            }
          });
          loaded.delete(key);
        }
      }
    }

    for (const key of visible) {
      const tile = loaded.get(key);
      if (tile) tile.coarse.visible = !detail.visible(key);
    }

    for (const key of current) {
      if (loading.size >= 3) break;
      if (loaded.has(key) || loading.has(key) || (retryAfter.get(key) ?? 0) > performance.now()) continue;
      load(key).catch(error => {
        retryAfter.set(key, performance.now() + 4000);
        console.warn(error);
      });
    }
  }

  function nearest(x, z, local = false) {
    let score = Infinity;
    let closest;
    for (const key of cells(x, z, 900)) {
      const match = loaded.get(key)?.district.nearest(x, z, local);
      if (!match) continue;
      const distance = match.distance - (local ? match.segment.width / 2 : 0);
      if (distance < score) {
        score = distance;
        closest = match;
      }
    }
    return closest;
  }
  function streetsInRange(x, z, radius) {
    const segments = [];
    for (const key of cells(x, z, radius + 800)) {
      const district = loaded.get(key)?.district;
      if (district) segments.push(...district.streetsInRange(x, z, radius));
    }
    return segments;
  }
  return { nearest, update, warm, streetsInRange, roadFeatureHeightAt: roadFeatures.heightAt };
}
