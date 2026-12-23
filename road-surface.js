// Shared elevations for the flat street mesh and its painted overlays.
export const roadHeight = .15;
export const bikeLanePaintHeight = roadHeight + .002;
export const streetPaintHeight = roadHeight + .004;

function pavementSeam(distance, spacing, halfWidth) {
  const center = spacing * Math.round(distance / spacing);
  const profile = Math.max(0, 1 - Math.abs(distance - center) / halfWidth);
  return profile * profile * (3 - 2 * profile);
}

// Shallow pavement irregularities sampled at the tire contact points.
export function roadSuspensionOffset(x, z) {
  const roughness = .0025 * (Math.sin(x * .71 + z * .23) + Math.sin(x * .38 - z * .66));
  const crossSeam = .034 * pavementSeam(z + .26 * x + .65 * Math.sin(x * .08), 18.4, .52);
  const patchEdge = .021 * pavementSeam(x - .21 * z + .46 * Math.sin(z * .14) + 7.2, 23.7, .44);
  return roughness + crossSeam + patchEdge;
}
