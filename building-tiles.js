import { Group } from 'three';
import { makeBuildings, makeLandmarkModels } from './city.js';
import { fetchMapData } from './districts.js';
import { hasPhotographedFrontage } from './facade-photos.js';

export function streamBuildings(scene, index, size, excluded, surveyTiles = []) {
  const known = new Set(index.tiles);
  const surveyed = new Set(surveyTiles);
  const ready = new Map();
  const pending = new Map();
  const retry = new Map();
  let wanted = new Set();
  let signature;
  const coordinate = point => Math.floor(point / size);
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));

  async function load(key) {
    try {
      const [records, survey] = await Promise.all([
        fetchMapData('buildings/' + key + '.bin'),
        surveyed.has(key) ? fetchMapData('survey-buildings/' + key + '.bin') : [],
      ]);
      if (!wanted.has(key)) return;
      await frame();
      if (!wanted.has(key)) return;
      const group = new Group();
      const models = Object.fromEntries(survey.filter(([bin]) => !hasPhotographedFrontage(bin)));
      const mesh = makeBuildings(group, records, (polygon, bin) => bin in models || excluded(polygon, bin));
      if (mesh) mesh.castShadow = true;
      if (Object.keys(models).length) makeLandmarkModels(group, models, true);
      group.visible = true;
      scene.add(group);
      ready.set(key, group);
    } catch (error) {
      retry.set(key, performance.now() + 3000);
      console.warn(error);
    } finally {
      pending.delete(key);
    }
  }

  return {
    update(x, z, distance) {
      const range = distance === 0 ? 1300 : distance <= 4600 ? 1500 : 0;
      const next = range ? [Math.floor(x / 400), Math.floor(z / 400), range].join(':') : '';
      if (next !== signature) {
        signature = next;
        const cells = [];
        if (range) {
          for (let col = coordinate(x - range); col <= coordinate(x + range); col++) {
            for (let row = coordinate(z - range); row <= coordinate(z + range); row++) {
              const key = col + '_' + row;
              if (known.has(key)) {
                const center = Math.hypot((col + 0.5) * size - x, (row + 0.5) * size - z);
                cells.push({ key, center });
              }
            }
          }
        }
        cells.sort((a, b) => a.center - b.center);
        wanted = new Set(cells.map(cell => cell.key));
        for (const [key, group] of ready) group.visible = wanted.has(key);
        for (const [key, group] of ready) {
          if (ready.size <= 11) break;
          if (wanted.has(key)) continue;
          for (const mesh of group.children) {
            mesh.geometry.dispose();
            mesh.material.dispose();
          }
          scene.remove(group);
          ready.delete(key);
        }
      }
      for (const key of wanted) {
        if (pending.size >= 2) break;
        if (ready.has(key) || pending.has(key) || (retry.get(key) ?? 0) > performance.now()) continue;
        pending.set(key, load(key));
      }
    },
    visible(key) {
      return ready.get(key)?.visible === true;
    },
  };
}
