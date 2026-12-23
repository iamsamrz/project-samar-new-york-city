export function scheduleDepartures(patterns, prefix) {
  const boarding = new Map();
  const cached = new Map();
  for (const [pattern, [, stops, , , , , flags]] of patterns.entries()) {
    stops.slice(0, -1).forEach((stop, index) => {
      if (!(flags[index] & 1)) return;
      if (!boarding.has(stop)) boarding.set(stop, []);
      boarding.get(stop).push([pattern, index]);
    });
  }

  function departures(stop) {
    if (cached.has(stop)) return cached.get(stop);
    const choices = new Map();
    for (const [pattern, start] of boarding.get(stop) ?? []) {
      const [line, stops, times, headsign, , marks, flags] = patterns[pattern];
      for (let end = start + 1; end < stops.length; end++) {
        const to = stops[end];
        if (to === stop || !(flags[end] & 2) || marks[end] - marks[start] < 20) continue;
        const duration = times[end] - times[start];
        const key = line + ':' + to;
        if (choices.has(key) && choices.get(key).duration <= duration) continue;
        choices.set(key, { id: `${prefix}:${pattern}:${start}:${end}`, from: stop, to, line, headsign, duration });
      }
    }
    const result = [...choices.values()];
    cached.set(stop, result);
    return result;
  }

  return departures;
}
