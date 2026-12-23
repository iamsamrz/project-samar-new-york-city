export const bikeLaneWidth = 1.42;
export const sidewalkWidth = width => width >= 12 ? 3.4 : 2.25;

export function bikeLaneInset(length) {
  return Math.min(7, length * .13);
}

export function bikeLaneFootprint(segment) {
  const { ax, az, bx, bz, length, layout } = segment;
  if (!layout || layout.bikeLane === null || length <= 6) return undefined;
  const dx = (bx - ax) / length;
  const dz = (bz - az) / length;
  return {
    x: (ax + bx) / 2 - dz * layout.bikeLane,
    z: (az + bz) / 2 + dx * layout.bikeLane,
    dx, dz, halfWidth: bikeLaneWidth / 2 + .06,
    halfLength: length / 2 - bikeLaneInset(length), streetHalfLength: length / 2,
  };
}

export function parkingFitsStreet(car, segment, travelHalfWidth) {
  const { ax, az, bx, bz, length, kind, layout } = segment;
  if (kind !== 1 || !layout.tracks.length) return false;
  const dx = (bx - ax) / length;
  const dz = (bz - az) / length;
  const aligned = Math.min(1, Math.abs(car.dx * dx + car.dz * dz));
  if (aligned < .94) return false;
  const curbWidth = car.halfWidth * aligned + car.halfLength * Math.sqrt(1 - aligned ** 2);
  const lateral = (car.z - az) * dx - (car.x - ax) * dz;
  if (layout.bikeLane !== null && Math.abs(lateral - layout.bikeLane) < curbWidth + bikeLaneWidth / 2 + .15) return false;
  return layout.tracks.every(track => Math.abs(lateral - track) >= curbWidth + travelHalfWidth + .12);
}

export function streetLanes(width, laneCount, bike, kind, direction) {
  // The map puts the green stripe on the right of the digitized centerline.
  const bikeLane = kind === 1 && bike && width > 8.5 ? width / 2 - 1 : null;
  const left = -width / 2;
  const right = width / 2 - (bikeLane === null ? 0 : 1.82);
  const middle = (left + right) / 2;

  if (direction === 'NV' || ![1, 2, 3].includes(kind) || right - left < 2.5) {
    return { bikeLane, forward: null, backward: null, tracks: [], markings: [] };
  }

  if (direction === 'FT' || direction === 'TF') {
    const count = Math.min(Math.max(laneCount, 1), Math.floor((right - left) / 2.5));
    const spacing = Math.min(3.2, (right - left) / count);
    const tracks = Array.from({ length: count }, (_, i) => middle + (i - (count - 1) / 2) * spacing);
    const markings = tracks.slice(1).map(offset => ({ offset: offset - spacing / 2, dividesTraffic: false }));
    return { bikeLane, forward: direction === 'FT' ? tracks.at(-1) : null,
      backward: direction === 'TF' ? tracks[0] : null, tracks, markings, left, right };
  }

  if (right - left < 5) return { bikeLane, forward: null, backward: null, tracks: [], markings: [] };
  const spacing = Math.min(3, Math.max(1.25, width * .156), (right - left) / 4);
  const forward = middle + spacing;
  const backward = middle - spacing;
  const markings = laneCount >= 2 && width > 8 ? [{ offset: middle, dividesTraffic: true }] : [];
  return { bikeLane, forward, backward, tracks: [backward, forward], markings, left, right, divider: middle };
}
