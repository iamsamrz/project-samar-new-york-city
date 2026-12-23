import { BoxGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial, Shape, ShapeGeometry, Vector2 } from 'three';

// Cross-section of the surveyed tower at the modeled observation level.
export const oneWorldOutline = [
  [-3204.65, 7411.30], [-3243.47, 7422.52], [-3245.92, 7426.86], [-3234.88, 7465.87],
  [-3230.34, 7468.44], [-3189.03, 7458.49], [-3186.58, 7454.17], [-3198.21, 7414.97],
];
const floor = 392;
const ceiling = 396.4;

export function makeOneWorldObservatory(scene, exterior) {
  const interior = new Group();
  interior.visible = false;
  scene.add(interior);

  const outlineShape = new Shape(oneWorldOutline.map(point => new Vector2(...point)));
  const slab = new ShapeGeometry(outlineShape).rotateX(Math.PI / 2);
  for (const [height, color] of [[floor, '#777875'], [ceiling, '#bcc1c3']]) {
    const surface = new Mesh(slab, new MeshStandardMaterial({ color, side: DoubleSide }));
    surface.position.y = height;
    interior.add(surface);
  }

  const frame = new BoxGeometry(.11, ceiling - floor, .13);
  const metal = new MeshStandardMaterial({ color: '#41494d', roughness: .45 });
  for (let i = 0; i < oneWorldOutline.length; i++) {
    const [x, z] = oneWorldOutline[i];
    const [endX, endZ] = oneWorldOutline[(i + 1) % oneWorldOutline.length];
    const windows = Math.max(1, Math.round(Math.hypot(endX - x, endZ - z) / 3.7));
    for (let j = 0; j < windows; j++) {
      const fraction = j / windows;
      const mullion = new Mesh(frame, metal);
      mullion.position.set(x + (endX - x) * fraction, (floor + ceiling) / 2, z + (endZ - z) * fraction);
      interior.add(mullion);
    }
  }

  const visiting = { value: false };
  const material = exterior.material;
  const compile = material.onBeforeCompile;
  material.customProgramCacheKey = () => 'one-world-observatory-exterior';
  material.onBeforeCompile = shader => {
    compile(shader);
    shader.uniforms.insideObservatory = visiting;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform bool insideObservatory;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n'
        + 'if (insideObservatory && worldSample.y > ' + floor.toFixed(2)
        + ' && worldSample.y < ' + ceiling.toFixed(2) + ') discard;');
  };
  return active => { interior.visible = visiting.value = active; };
}
