import { openBikeMap } from './bike-routing.js';

let loaded;
async function network() {
  const response = await fetch(import.meta.env.BASE_URL + 'ride-network.bin');
  if (!response.ok) throw new Error('Cycling map unavailable.');
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  return openBikeMap(await new Response(stream).arrayBuffer());
}

self.addEventListener('message', async event => {
  const { id, origin, goal, mode } = event.data;
  try {
    if (!loaded) loaded = network().catch(error => { loaded = undefined; throw error; });
    const find = await loaded;
    if (id !== undefined) self.postMessage({ id, route: find(origin, goal, mode) });
  } catch {
    if (id !== undefined) self.postMessage({ id, route: { error: 'Could not load the cycling map. Try again.' } });
  }
});
