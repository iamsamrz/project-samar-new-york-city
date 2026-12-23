import data from './nyc-commuter-rail.json' with { type: 'json' };
import { scheduleDepartures } from './scheduled-departures.js';
import { clipShape } from './transit-path.js';

export const railroads = { lirr: 'LIRR', mnr: 'Metro-North' };
export const commuterStations = Object.fromEntries(Object.entries(data.stations)
  .map(([id, [name, borough, street, position, operator]]) => [
    id, { name, borough, street, position, operator },
  ]));
export const commuterDepartures = scheduleDepartures(data.patterns, 'commuter');

export function commuterLine(line) {
  const [operator, name] = data.lines[line];
  return railroads[operator] + ' ' + name;
}

export function commuterLabels(station) {
  return [railroads[commuterStations[station].operator], ...new Set(commuterDepartures(station)
    .map(({ line }) => data.lines[line][1]))].join(' · ');
}

export function getCommuterTrip(id) {
  if (!id?.startsWith('commuter:')) return;
  const [, pattern, start, end] = id.split(':').map(Number);
  const record = data.patterns[pattern];
  if (!record) return;
  const [line, stops, times, headsign, shape, marks] = record;
  const [mode, , color] = data.lines[line];
  return {
    id, line, mode, headsign, name: commuterLine(line),
    from: stops[start], to: stops[end], stops: stops.slice(start, end + 1),
    duration: times[end] - times[start], distance: marks[end] - marks[start],
    points: clipShape(data.shapes[shape], marks[start], marks[end]),
    marks: marks.slice(start, end + 1).map(mark => mark - marks[start]),
    color: '#' + color,
  };
}
