import { DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, RepeatWrapping } from 'three';

let weave;

function fabricTexture() {
  if (weave) return weave;
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const thread = Math.sin(x * Math.PI / 2) * 5 + Math.cos((x + y) * Math.PI / 2) * 5;
      const fleck = ((Math.imul(x + 1, 109) ^ Math.imul(y + 2, 67)) & 15) - 7;
      const grain = Math.sin(2 * Math.PI * (x - 2 * y) / size) * 4;
      const value = 224 + thread + fleck + grain;
      const offset = 4 * (y * size + x);
      pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = value;
      pixels[offset + 3] = 255;
    }
  }
  weave = new DataTexture(pixels, size, size);
  weave.wrapS = weave.wrapT = RepeatWrapping;
  weave.repeat.set(4, 3);
  weave.magFilter = LinearFilter;
  weave.minFilter = LinearMipmapLinearFilter;
  weave.generateMipmaps = true;
  weave.needsUpdate = true;
  return weave;
}

export function characterMaterial(color = 0xffffff, { fabric = false, roughness = .82 } = {}) {
  const material = new MeshStandardMaterial({ color, roughness, vertexColors: true });
  if (fabric) {
    material.map = material.bumpMap = fabricTexture();
    material.bumpScale = .0012;
  }
  return material;
}
