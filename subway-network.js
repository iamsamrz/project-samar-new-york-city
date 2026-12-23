import data from './nyc-subway.json' with { type: 'json' };

export const stations = Object.fromEntries(Object.entries(data.stations).map(([id, values]) => {
  const [name, borough, street, position] = values;
  return [id, { name, borough, street, position }];
}));
export const lines = data.lines;
const boarding = new Map();
const choices = new Map();
for (const [pattern, [, stops]] of data.patterns.entries()) {
  for (let index = 0; index < stops.length - 1; index++) {
    const stop = stops[index];
    if (!boarding.has(stop)) boarding.set(stop, []);
    boarding.get(stop).push([pattern, index]);
  }
}

function lineName(line) {
  const [label, description] = lines[line];
  return label === 'S' || label === 'SIR' ? description : `${label.replace(/^(.)X$/, '$1 express')} train`;
}

export function trainsFrom(station) {
  if (choices.has(station)) return choices.get(station);
  const best = new Map();
  for (const [pattern, start] of boarding.get(station) ?? []) {
    const [line, stops, times, headsign] = data.patterns[pattern];
    for (let end = start + 1; end < stops.length; end++) {
      const to = stops[end];
      if (to === station) continue;
      const duration = times[end] - times[start];
      const key = line + ':' + to;
      if (best.has(key) && best.get(key).duration <= duration) continue;
      best.set(key, { id: `train:${pattern}:${start}:${end}`, from: station, to, line, headsign, duration });
    }
  }
  const options = [...best.values()];
  choices.set(station, options);
  return options;
}

export function getTrain(id) {
  if (!id?.startsWith('train:')) return;
  const [, pattern, start, end] = id.split(':').map(Number);
  const record = data.patterns[pattern];
  if (!record) return;
  const [line, stops, times, headsign] = record;
  const calling = stops.slice(start, end + 1);
  return {
    id, line, headsign, duration: times[end] - times[start], name: lineName(line),
    from: calling[0], to: calling.at(-1), stops: calling, mode: 'subway',
    points: calling.map(stop => stations[stop].position), color: '#' + lines[line][2],
  };
}

export function trainLabels(id) {
  return [...new Set(trainsFrom(id).map(({ line }) => lines[line][0]))].sort().join(' ');
}
