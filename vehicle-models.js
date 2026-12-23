import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const sedan = { width: 1.84, length: 4.52, roof: 1.46, windshield: .94, roofFront: .18, roofBack: -.88, backGlass: -1.58, belt: .94 };
const utility = { width: 1.92, length: 4.61, roof: 1.65, windshield: .95, roofFront: .30, roofBack: -1.34, backGlass: -1.94, belt: 1.06 };

function solid(width, height, length, x, y, z) {
  return new THREE.BoxGeometry(width, height, length).translate(x, y, z).toNonIndexed();
}

function polygons(faces) {
  const vertices = [];
  for (const [a, b, c, d] of faces) {
    vertices.push(...a, ...b, ...c);
    if (d) vertices.push(...a, ...c, ...d);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function stripped(geometry) {
  const result = geometry.index ? geometry.toNonIndexed() : geometry;
  result.deleteAttribute('uv');
  if (result !== geometry) geometry.dispose();
  return result;
}

function combine(parts) {
  const sources = parts.map(stripped);
  const geometry = mergeGeometries(sources);
  for (const part of sources) part.dispose();
  return geometry;
}

function shoulders({ width, length, belt }) {
  const nose = length / 2;
  const stations = [
    [-nose, .87, belt - .17], [-nose + .15, .98, belt - .034], [-nose + .47, 1, belt],
    [-nose * .25, 1.01, belt - .035], [nose * .40, 1, belt - .045],
    [nose - .25, .98, belt - .11], [nose - .07, .91, belt - .22], [nose, .84, belt - .31],
  ];
  const contours = stations.map(([z, span, crown]) => {
    const x = width * span / 2;
    const lower = .53 - .12 * THREE.MathUtils.smoothstep(Math.abs(z), nose - .3, nose);
    return [[-x * .93, lower, z], [-x, crown - .12, z], [-x * .79, crown - .035, z],
      [0, crown + .015, z], [x * .79, crown - .035, z], [x, crown - .12, z], [x * .93, lower, z]];
  });
  const sectionsAlongBody = contours[0].length;
  const curves = Array.from({ length: sectionsAlongBody }, (_, column) =>
    new THREE.CatmullRomCurve3(contours.map(row => new THREE.Vector3(...row[column]))));
  const rows = Array.from({ length: 24 }, (_, row) =>
    curves.map(curve => curve.getPoint(row / 23).toArray()));
  const faces = [];
  for (let i = 1; i < rows.length; i++) {
    for (let j = 0; j < rows[i].length - 1; j++) faces.push([rows[i - 1][j], rows[i][j], rows[i][j + 1], rows[i - 1][j + 1]]);
  }
  for (const ring of [rows[0], rows.at(-1)]) {
    faces.push([ring[0], ring[1], ring[2], ring[3]], [ring[0], ring[3], ring[4], ring[6]],
      [ring[6], ring[4], ring[5]]);
  }
  const sections = polygons(faces);
  sections.deleteAttribute('normal');
  const shell = mergeVertices(sections);
  shell.computeVertexNormals();
  sections.dispose();
  return shell;
}

function fenders({ width, length }, side) {
  const half = length / 2;
  const outline = [[-half + .26, .78], [half - .26, .78], [half - .29, .35]];
  for (const axle of [1, -1]) {
    const center = axle * length * .31;
    for (let i = 0; i <= 16; i++) {
      const angle = Math.PI * i / 16;
      outline.push([center + Math.cos(angle) * .395, .33 + Math.sin(angle) * .392]);
    }
  }
  outline.push([-half + .29, .35]);
  const shape = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z, y)));
  const panel = new THREE.ShapeGeometry(shape).rotateY(-Math.PI / 2);
  const positions = panel.getAttribute('position');
  for (let i = 0; i < positions.count; i++) {
    const height = positions.getY(i);
    const along = Math.abs(positions.getZ(i));
    const flare = 1 - THREE.MathUtils.smoothstep(Math.abs(along - length * .31), .22, .54);
    const sill = 1 - THREE.MathUtils.smoothstep(height, .36, .66);
    const corner = THREE.MathUtils.smoothstep(along, half - .53, half - .19);
    positions.setX(i, side * (width * .492 + .031 * flare - .054 * sill - .038 * corner));
  }
  panel.computeVertexNormals();
  return panel;
}

function cabin(profile) {
  const { width, roof, belt, roofFront, roofBack, windshield, backGlass } = profile;
  const low = width * .448;
  const high = width * .358;
  const front = side => [low * side, belt-.031, windshield];
  const back = side => [low * side, belt-.025, backGlass];
  const topFront = side => [high * side, roof-.015, roofFront];
  const topBack = side => [high * side, roof-.015, roofBack];
  const roofPoint = (side, t) => {
    const arch = Math.sin(t * Math.PI);
    const crown = 1 - side * side;
    return [side * high * (1 + .046 * arch), roof - .015 + crown * .033 + arch * (.045 + crown*.018),
      THREE.MathUtils.lerp(roofFront + .09*crown, roofBack - .09*crown, t)];
  };
  // Bow the glass slightly at the center and roll its upper edges into the roof.
  const windows = [];
  for (const [bottom, top, bow] of [[front, topFront, 1], [back, topBack, -1]]) {
    const point = (edge, t) => {
      const sample = edge(t);
      const crown = 1 - t * t;
      return [sample[0], sample[1] + crown * .033, sample[2] + bow * crown * .09];
    };
    for (let i = 0; i < 8; i++) {
      const a = i / 4 - 1;
      const b = (i + 1) / 4 - 1;
      windows.push([point(bottom, a), point(bottom, b), point(top, b), point(top, a)]);
    }
  }
  const roofFaces = [];
  for (let i = 0; i < 10; i++) {
    const a = i / 10;
    const b = (i + 1) / 10;
    for (let j = 0; j < 8; j++) {
      const s = j / 4 - 1;
      const t = (j + 1) / 4 - 1;
      roofFaces.push([roofPoint(s, a), roofPoint(t, a), roofPoint(t, b), roofPoint(s, b)]);
    }
    for (const side of [-1, 1]) {
      const lower = t => front(side).map((value, j) => THREE.MathUtils.lerp(value, back(side)[j], t));
      windows.push([lower(a), roofPoint(side, a), roofPoint(side, b), lower(b)]);
    }
  }
  const pillars = [];
  for (const side of [-1, 1]) {
    for (const fraction of [.028, .50, .947]) {
      const section = t => {
        const base = front(side).map((value, i) => THREE.MathUtils.lerp(value, back(side)[i], t));
        const top = roofPoint(side, t);
        base[0] += side * .008;
        top[0] += side * .008;
        return [base, top];
      };
      const [a, b] = section(fraction - .018);
      const [c, d] = section(fraction + .018);
      pillars.push([a, b, d, c]);
    }
  }
  const roofSurface = polygons(roofFaces);
  roofSurface.deleteAttribute('normal');
  const cap = mergeVertices(roofSurface);
  cap.computeVertexNormals();
  roofSurface.dispose();
  return { windows: polygons(windows), pillars: polygons(pillars), cap };
}

function bevel(width, height, depth, radius, x, y, z) {
  const w = width / 2 - radius;
  const h = height / 2 - radius;
  const shape = new THREE.Shape().moveTo(-w, -h).lineTo(w, -h).lineTo(w, h).lineTo(-w, h).closePath();
  return new THREE.ExtrudeGeometry(shape, {
    depth: depth - 2 * radius, bevelEnabled: true, bevelSize: radius, bevelThickness: radius,
    bevelSegments: 3, steps: 1, curveSegments: 1,
  }).translate(x, y, z - depth / 2 + radius);
}

function tire(x, z) {
  const profile = [[.202,-.108],[.277,-.119],[.308,-.102],[.325,-.075],[.331,-.047],
    [.331,.047],[.325,.075],[.308,.102],[.277,.119],[.202,.108],[.202,-.108]];
  return new THREE.LatheGeometry(profile.map(([r, u]) => new THREE.Vector2(r, u)), 32)
    .rotateZ(Math.PI / 2).translate(x, .331, z);
}

function wheel(radius, width, x, z) {
  return new THREE.CylinderGeometry(radius, radius, width, 20)
    .rotateZ(Math.PI / 2).translate(x, .325, z).toNonIndexed();
}

export function vehicleModel(tall, taxi = false) {
  const profile = tall ? utility : sedan;
  const { width, length, belt, roof, roofBack, windshield } = profile;
  const nose = length / 2;
  const { windows, pillars, cap } = cabin(profile);
  const body = [shoulders(profile), cap, fenders(profile, -1), fenders(profile, 1)];
  body.push(bevel(width * .91, .21, .20, .042, 0, .46, nose - .053),
    bevel(width * .91, .195, .18, .038, 0, .49, -nose + .045));
  const grilleY = belt - (tall ? .31 : .27);
  const trim = [pillars, bevel(width * .54, .172, .065, .026, 0, grilleY, nose + .038),
    bevel(width * .61, .10, .045, .016, 0, .398, nose + .055),
    bevel(width * .80, .076, .090, .024, 0, .38, -nose + .008)];
  const wheels = [];
  const metal = [bevel(.28, .095, .028, .012, 0, .60, -nose - .048)];
  const front = [], rear = [];
  const indicators = {};
  const details = [bevel(.245, .071, .019, .008, 0, .445, nose + .092)];
  for (let i = 0; i < 4; i++) metal.push(bevel(width * (.445 + i * .014), .012, .015, .004,
    0, grilleY - .046 + i * .030, nose + .073));
  if (taxi) {
    details.push(solid(.54, .145, .25, 0, roof + .09, -.25));
    trim.push(solid(.63, .035, .29, 0, roof + .022, -.25));
  }
  for (const side of [-1, 1]) {
    body.push(bevel(.213, .11, .19, .038, side * width * .528, belt + .19, .66));
    metal.push(bevel(.14, .071, .017, .008, side * width * .546, belt + .19, .564));
    trim.push(solid(.125, .048, .12, side * width * .477, belt + .113, .69));
    for (const door of [.33, -.61]) metal.push(bevel(.026, .032, .134, .009,
      side * width * .487, belt - .188, door));
    trim.push(solid(.020, .027, Math.abs(roofBack - windshield), side * width * .449, belt - .029,
      (roofBack + windshield) / 2));
    body.push(bevel(.087, .093, length * .56, .025, side * width * .456, .347, .02));
    for (const z of [.66, -.59]) trim.push(solid(.012, .292, .012, side * width * .489, .56, z));
    for (const axle of [-1, 1]) {
      const lateral = side * width * .421;
      const along = axle * length * .31;
      const hub = lateral + side * .12;
      const rim = [new THREE.TorusGeometry(.189, .014, 8, 28)
        .rotateY(Math.PI / 2).translate(hub + side * .021, .331, along),
      wheel(.212, .024, hub, along), wheel(.070, .026, hub + side * .028, along)];
      for (let spoke = 0; spoke < 5; spoke++) {
        rim.push(new THREE.BoxGeometry(.019, .245, .043)
          .translate(0, .052, 0).rotateX(spoke * Math.PI * 2 / 5)
          .translate(hub + side * .031, .325, along).toNonIndexed());
      }
      wheels.push({ pivot: new THREE.Vector3(lateral, .331, along), radius: .331, front: axle > 0, parts: [
        { geometry: stripped(tire(lateral, along)), name: 'tires', roll: true },
        { geometry: combine(rim), name: 'metal', roll: true },
        { geometry: stripped(wheel(.178, .025, hub + side * .014, along)), name: 'trim', roll: true },
      ] });
    }
    const lampX = side * width * .329;
    const lampY = belt - .207;
    const lampZ = nose - .003;
    const lamp = (w, h, d, dx, dy, dz, radius) => bevel(w, h, d, radius, 0, 0, 0)
      .rotateY(side * .28).rotateZ(side * .10).translate(lampX + side * dx, lampY + dy, lampZ + dz);
    trim.push(lamp(.431, .136, .103, 0, 0, 0, .031));
    metal.push(lamp(.375, .088, .052, .002, .002, .041, .019));
    front.push(lamp(.316, .022, .028, .002, .030, .073, .010),
      lamp(.078, .063, .033, -.073, -.005, .074, .013),
      lamp(.073, .056, .032, .034, -.008, .074, .013));
    const tail = (w, h, d, y, z) => bevel(w, h, d, Math.min(.019, h*.4), 0, 0, 0)
      .rotateY(-side * .23).translate(side * width * .333, y, z);
    trim.push(tail(.414, .135, .080, belt - .158, -nose + .027));
    rear.push(tail(.361, .075, .066, belt - .143, -nose - .015),
      tail(.321, .024, .025, belt - .202, -nose - .022));
    details.push(tail(.10, .026, .021, belt - .171, -nose - .050));
    const markerX = side * width * .437;
    indicators[side < 0 ? 'indicatorRight' : 'indicatorLeft'] = combine([
      bevel(.13, .061, .035, .016, markerX, lampY - .036, nose + .035),
      bevel(.13, .056, .047, .015, markerX, belt - .235, -nose - .021),
    ]);
  }
  const geometry = {
    body: combine(body), windows: stripped(windows), trim: combine(trim),
    metal: combine(metal), front: combine(front), rear: combine(rear), details: combine(details), ...indicators,
  };
  const bounds = new THREE.Box3();
  for (const part of Object.values(geometry)) {
    part.computeBoundingBox();
    bounds.union(part.boundingBox);
  }
  for (const { parts } of wheels) {
    for (const part of parts) {
      part.geometry.computeBoundingBox();
      bounds.union(part.geometry.boundingBox);
    }
  }
  return {
    width: 2 * Math.max(-bounds.min.x, bounds.max.x),
    length: 2 * Math.max(-bounds.min.z, bounds.max.z),
    height: roof,
    lampHeight: belt - .207, lampDepth: geometry.front.boundingBox.max.z, geometry, wheels,
  };
}
