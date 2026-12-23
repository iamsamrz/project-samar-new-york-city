export function clipShape(points, start, end) {
  const clipped = [];
  let at = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1];
    const [bx, bz] = points[i];
    const dx = bx - ax;
    const dz = bz - az;
    const length = Math.hypot(dx, dz);
    if (!length) continue;
    const next = at + length;
    if (next >= start && at < end) {
      if (!clipped.length) {
        const fraction = Math.max(0, (start - at) / length);
        clipped.push([ax + dx * fraction, az + dz * fraction]);
      }
      const fraction = Math.min(1, (end - at) / length);
      clipped.push([ax + dx * fraction, az + dz * fraction]);
    }
    if (next >= end) break;
    at = next;
  }
  return clipped.filter((point, i) => !i || Math.hypot(point[0] - clipped[i - 1][0], point[1] - clipped[i - 1][1]) > 0.03);
}

export function pathDistances(points) {
  const marks = [0];
  for (let i = 1; i < points.length; i++) {
    marks.push(marks.at(-1) + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  }
  return marks;
}

