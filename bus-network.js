import { scheduleDepartures } from './scheduled-departures.js';
import { clipShape } from './transit-path.js';
import data from './nyc-buses.json' with { type: 'json' };

export const busStops = Object.fromEntries(Object.entries(data.stops).map(([id, [name, street, position]]) =>
  [id, { name, street, position }]));
export const busRoutes = data.routes;
export const busesFrom = scheduleDepartures(data.patterns, 'bus');

export function getBus(id) {
  if (!id?.startsWith('bus:')) return;
  const [, pattern, start, end] = id.split(':').map(Number);
  const dataRow = data.patterns[pattern];
  if (!dataRow) return;
  const [line, stops, times, headsign, shape, marks] = dataRow;
  return {
    id, line, headsign, name: busRoutes[line][0] + ' bus', mode: 'bus',
    from: stops[start], to: stops[end], stops: stops.slice(start, end + 1),
    duration: times[end] - times[start], distance: marks[end] - marks[start],
    points: clipShape(shape, marks[start], marks[end]),
    marks: marks.slice(start, end + 1).map(mark => mark - marks[start]),
    color: '#72ddeb',
  };
}

export function busLabels(stop) {
  return [...new Set(busesFrom(stop).map(({ line }) => busRoutes[line][0]))].sort().join(' · ');
}
