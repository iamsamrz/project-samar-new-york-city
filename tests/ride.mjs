import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { makeBikeHandling } from '../bike-handling.js';
import { makeRenderBudget } from '../render-budget.js';
import { weather, weatherTargets, updateWeather } from '../weather-state.js';
import { openBikeMap } from '../bike-routing.js';
import { routeLegs } from '../navigation.js';
import { terminals } from '../ferry-route.js';
import { getTransit, transitStops } from '../transit-network.js';

assert.equal(weatherTargets('auto', 8).rain, 0);
assert(weatherTargets('auto', 69).rain > .5);
assert(weatherTargets('auto', 125).fog > .6);
assert.deepEqual(weatherTargets('auto', 236), weatherTargets('auto', 8));
for (let i = 0; i < 240; i++) updateWeather('rain', 1/60);
assert(weather.wet.value > .9);
updateWeather('clear', 1/60);
assert(weather.wet.value > .85 && weather.rain.value > .85);
for (let i = 0; i < 600; i++) updateWeather('clear', 1/60);
assert(weather.wet.value < .1);

const bike = makeBikeHandling(1.1);
const pedal = { pedal: true, braking: false, reverse: false, steering: 0, wetness: 0 };
function speedOn(pace) {
  bike.setPace(pace);
  bike.reset();
  for (let i = 0; i < 1000; i++) bike.step(pedal, 1/60);
  return bike.speed;
}
const slow = speedOn('cruise');
const normal = speedOn('city');
const fast = speedOn('sport');
assert(slow <= 7.8 && normal > slow + 3 && fast > normal + 1.5);
bike.setPace('cruise');
bike.step(pedal, 1/60);
assert(bike.speed > 12, 'selecting Cruise at speed must not snap the bike instantly to its cap');

const budget = makeRenderBudget();
for (let i = 0; i < 30; i++) budget.sample(1/22);
assert.equal(budget.scale, 1, 'a brief slowdown should not resize the canvas');
for (let i = 0; i < 250; i++) budget.sample(1/26);
assert.equal(budget.scale, .72);
for (let i = 0; i < 850; i++) budget.sample(1/60);
assert.equal(budget.scale, 1);

const load = name => gunzipSync(readFileSync(new URL('../public/' + name + '.bin', import.meta.url)));
const raw = load('ride-network');
const route = openBikeMap(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
const landmarks = [...JSON.parse(load('landmarks')), ...JSON.parse(load('regional-map')).landmarks];
const project = (lon, lat) => [(lon + 73.975) * 111320 * Math.cos(40.78 * Math.PI / 180), (40.78 - lat) * 111044];
for (const [origin, id, mode] of [
  [project(-73.98945, 40.741735), 'LP-00266', 'bike'],
  [project(-73.9611307, 40.7166647), 'LP-00147', 'bike'],
  [project(-73.9226428, 40.7674797), 'LP-01925', 'bike'],
  [project(-73.8890272, 40.8538626), 'LP-00110', 'bike'],
  [terminals.stgeorgeferry.street, 'LP-00024', 'bike'],
  [terminals.whitehall.street, 'LP-01207', 'ferry'],
]) {
  const landmark = landmarks.find(item => item.id === id);
  const result = route(origin, landmark.position, mode);
  assert(!result.error, landmark.name + ' ' + result.error);
  const legs = routeLegs(result);
  assert(legs.length > 0);
  if (mode === 'ferry') assert(legs.some(leg => /Whitehall.*St. George/.test(leg)));
  console.log(landmark.name, legs.join(' → '));
}

for (const [from, id, mode, expectedExit] of [
  ['rail-610', 'LP-01925', 'subway', '111 St'],
  ['lirr-237', 'long-beach', 'lirr', 'Long Beach'],
  ['mnr-1', 'dia-beacon', 'mnr', 'Beacon'],
]) {
  const landmark = landmarks.find(item => item.id === id);
  const result = route(transitStops[from].street, landmark.position, mode);
  assert(!result.error, landmark.name + ' ' + result.error);
  assert.equal(result.transit.from, from);
  assert.equal(getTransit(result.transit.id).mode, mode);
  assert.equal(transitStops[result.transit.to].name, expectedExit);
  const onward = result.transit.onward;
  assert(onward.parts.length > 0 && onward.distance > 300);
  assert.equal(onward.transit, undefined, 'the route continues by bike after this train');
  console.log(landmark.name, routeLegs(result).join(' → '));
}
