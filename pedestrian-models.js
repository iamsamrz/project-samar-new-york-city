import {
  BufferGeometry, BoxGeometry, CatmullRomCurve3, Color, Float32BufferAttribute, SphereGeometry,
  TubeGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function ellipsoid(x, y, z, sx, sy, sz, segments = 10) {
  return new SphereGeometry(1, segments, 8).scale(sx, sy, sz).translate(x, y, z);
}

function tint(geometry, value) {
  const { r, g, b } = new Color(value);
  const colors = new Float32Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) {
    colors[i] = r;
    colors[i + 1] = g;
    colors[i + 2] = b;
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return geometry;
}

function join(parts) {
  for (const part of parts) if (!part.hasAttribute('color')) tint(part, 0xffffff);
  const result = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return result;
}

function piping(points, radius, color, segments = 10) {
  const path = new CatmullRomCurve3(points.map(point => new Vector3(...point)));
  return tint(new TubeGeometry(path, segments, radius, 5), color);
}

function contours(rows, divisions = 18, drape = 0) {
  const vertices = [];
  const uvs = [];
  const colors = [];
  const faces = [];
  const stride = divisions + 1;
  // Rings describe height, half width, half depth, depth offset, and tilt.
  for (const [row, [y, width, depth, center = 0, slope = 0]] of rows.entries()) {
    for (let i = 0; i <= divisions; i++) {
      const angle = i * Math.PI * 2 / divisions;
      const fold = Math.sin(angle * 5 + row * .85) * .54 + Math.cos(angle * 3 - row * .68) * .46;
      const fullness = 1 + drape * fold;
      vertices.push(Math.cos(angle) * width * fullness, y + Math.sin(angle) * slope,
        Math.sin(angle) * depth * fullness + center);
      uvs.push(i / divisions, (y - rows[0][0]) / (rows.at(-1)[0] - rows[0][0]));
      const shade = 1 - drape * (.65 - fold * .45);
      colors.push(shade, shade, shade);
    }
  }
  for (let row = 1; row < rows.length; row++) {
    for (let i = 0; i < divisions; i++) {
      const a = (row - 1) * stride + i;
      const b = a + 1;
      const c = a + stride;
      const d = b + stride;
      faces.push(a, c, b, c, d, b);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  const normals = geometry.attributes.normal;
  const smooth = new Vector3();
  for (let row = 0; row < rows.length; row++) {
    const a = row * stride;
    const b = a + divisions;
    smooth.set(normals.getX(a) + normals.getX(b), normals.getY(a) + normals.getY(b),
      normals.getZ(a) + normals.getZ(b)).normalize();
    normals.setXYZ(a, smooth.x, smooth.y, smooth.z);
    normals.setXYZ(b, smooth.x, smooth.y, smooth.z);
  }
  return geometry;
}

function limb(rows, drape = 0) {
  return contours(rows, 14, drape);
}

const shirtProfile = [
  [-.274,.125,.088,-.005], [-.257,.136,.093,-.008], [-.18,.134,.094,-.008],
  [-.108,.132,.089,-.002], [-.042,.148,.097,.002], [.035,.168,.106,.005],
  [.076,.176,.097,.004], [.106,.158,.083,-.004], [.137,.102,.067,-.009],
  [.151,.052,.044,-.002], [.159,.014,.015],
];

function hem(y, width, depth, z, shade) {
  return contours([[y - .010, width * .99, depth * .99, z], [y, width, depth, z],
    [y + .007, width, depth, z]], 18, shade);
}

function makeJacket() {
  return join([
    contours(shirtProfile, 22, .105),
    tint(hem(-.251, .141, .095, -.007, .04), 0xc4b9b2),
    piping([[0,-.258,.088], [0,-.112,.093], [0,-.034,.105], [0,.041,.114], [0,.098,.093], [0,.14,.067]],
      .0029, 0x575047),
    tint(new BoxGeometry(.008,.021,.006).translate(0,.101,.095), 0xb6ac97),
    ...[-1, 1].flatMap(side => [
      piping([[side * .051,-.153,.085], [side * .078,-.120,.075], [side * .104,-.085,.062]], .0028, 0x77736f, 6),
      piping([[side * .056,.131,-.033], [side * .096,.124,-.031], [side * .147,.097,-.023]], .0023, 0xc4b9b2, 6),
    ]),
  ]);
}

export function pedestrianModels() {
  const torso = join([
    contours(shirtProfile, 22, .083),
    tint(hem(-.251, .139, .095, -.007, .025), 0xd4cdc3),
  ]);
  const jacket = makeJacket();
  const hood = join([
    tint(contours([[.066,.062,.030,-.077], [.098,.094,.055,-.070],
      [.133,.090,.046,-.047], [.153,.067,.043,-.039]], 18, .07), 0xd4ccc4),
    piping([[-.053,.151,-.037], [-.064,.152,.013], [-.033,.145,.055], [0,.131,.064],
      [.033,.145,.055], [.064,.152,.013], [.053,.151,-.037]], .008, 0xa39a93, 16),
    piping([[-.032,.145,.057], [-.039,.090,.098], [-.036,.026,.115]], .0022, 0xdddbce),
    piping([[.032,.145,.058], [.023,.083,.104], [.026,.043,.117]], .0022, 0xdddbce),
  ]);
  const hips = contours([
    [-.1,.005,.005], [-.082,.10,.081,-.013], [-.041,.137,.095,-.012],
    [.021,.141,.097,-.015], [.073,.125,.084,-.008], [.081,.012,.011],
  ], 18, .063);
  const head = join([
    contours([
      [-.106,.012,.022,.012], [-.094,.035,.045,.028], [-.079,.053,.055,.024],
      [-.055,.065,.066,.014], [-.031,.071,.077,.007], [-.007,.076,.080,.002],
      [.014,.075,.078,.002], [.034,.074,.085,.002], [.055,.071,.083,-.001],
      [.074,.064,.073,-.003], [.090,.046,.056,-.007], [.104,.007,.014,-.013],
    ], 26),
    ellipsoid(0,.005,.083,.010,.029,.014),
    ellipsoid(0,-.017,.095,.015,.014,.016),
    ...[-1, 1].flatMap(side => [
      ellipsoid(side * .012,-.023,.089,.009,.008,.010),
      ellipsoid(side * .073,-.009,-.004,.014,.027,.016,12),
      tint(ellipsoid(side * .081,-.010,.005,.006,.015,.008), 0xcbafa5),
      ellipsoid(side * .044,-.012,.061,.025,.021,.012,12),
    ]),
    ellipsoid(0,-.123,-.005,.041,.045,.038),
  ]);
  const accents = join([
    ...[-1, 1].flatMap(side => [
      tint(ellipsoid(side * .029,.014,.075,.013,.0045,.0066,10), 0xc5b9aa),
      tint(ellipsoid(side * .029,.014,.081,.0059,.005,.0028,10), 0x5a4639),
      tint(ellipsoid(side * .029,.014,.083,.0027,.003,.0013,8), 0x242021),
      piping([[side * .015,.014,.079], [side * .025,.019,.081],
        [side * .034,.019,.080], [side * .043,.014,.074]], .0015, 0x624440, 8),
      piping([[side * .013,.031,.084], [side * .022,.034,.084],
        [side * .033,.035,.081], [side * .046,.031,.074]], .0025, 0x49362d),
      tint(ellipsoid(side * .010,-.027,.096,.004,.002,.003,8), 0x68423b),
    ]),
    piping([[-.021,-.049,.075], [-.009,-.049,.081], [0,-.050,.082],
      [.009,-.049,.081], [.021,-.049,.075]], .0018, 0x83514b),
    tint(ellipsoid(0,-.053,.078,.014,.003,.0045,12), 0xb67f73),
  ]);
  const hair = [
    contours([[-.039,.073,.074,-.019,.072], [.013,.082,.083,-.012,.045],
      [.063,.074,.078,-.009,.018], [.098,.054,.062,-.015], [.119,.005,.01,-.026]]),
    join([
      contours([[-.048,.074,.076,-.019,.077], [.018,.086,.089,-.014,.043],
        [.082,.077,.076,-.01], [.116,.049,.057,-.013], [.124,.005,.006,-.013]]),
      ...Array.from({ length: 15 }, (_, i) => {
        const angle = i * 2.39996;
        const radius = Math.sqrt(i / 15) * .066;
        return ellipsoid(Math.cos(angle) * radius, .103 - radius * .46,
          Math.sin(angle) * radius, .024, .025 + (i % 3) * .005, .025, 10);
      }),
    ]),
    join([
      contours([[-.10,.061,.066,-.044,.059], [-.054,.076,.075,-.027,.074],
        [.018,.083,.083,-.013,.049], [.077,.075,.079,-.007], [.107,.053,.065,-.012], [.125,.005,.01,-.016]]),
      ellipsoid(0,.041,-.096,.047,.054,.037),
    ]),
    join([
      contours([[-.040,.073,.075,-.017,.070], [.020,.082,.087,-.010,.049],
        [.064,.078,.083,-.003,.024], [.101,.058,.063,-.008,.009], [.122,.006,.012,-.021]]),
      ellipsoid(-.035,.092,.036,.045,.018,.062,14).rotateZ(.12),
      ellipsoid(.021,.093,.018,.048,.023,.057,14).rotateZ(-.15),
    ]),
  ];
  hair.push(join([
    contours([[-.141,.052,.046,-.058,.070], [-.094,.068,.054,-.043,.071],
      [-.020,.077,.070,-.027,.074], [.034,.087,.084,-.015,.047],
      [.075,.075,.076,-.012,.022], [.109,.049,.052,-.015], [.124,.008,.009,-.020]], 22),
    ellipsoid(-.055,.076,.029,.031,.033,.066,14).rotateZ(-.27),
  ]));
  const upperLeg = limb([[-.05,.048,.060], [.08,.076,.079,-.012], [.27,.076,.082,-.009], [.48,.070,.078],
    [.68,.063,.068], [.82,.058,.060], [.98,.052,.054], [1.085,.046,.048], [1.133,.012,.012]], .087);
  const lowerLeg = limb([[-.10,.043,.044], [.06,.056,.053], [.18,.057,.055], [.33,.058,.062,-.007],
    [.50,.052,.053,-.008], [.68,.044,.044], [.85,.040,.041], [.94,.042,.042],
    [1.025,.037,.039], [1.065,.020,.025]], .095);
  const sleeve = limb([[-.18,.018,.022], [-.05,.041,.045], [.11,.054,.055], [.28,.052,.053],
    [.47,.047,.048], [.66,.044,.043], [.85,.039,.040], [1.045,.038,.039], [1.13,.016,.017]], .097);
  const forearm = limb([[-.10,.027,.029], [.08,.035,.035], [.29,.041,.041], [.52,.036,.035],
    [.76,.030,.030],[.98,.025,.028], [1.09,.017,.017]]);
  const longSleeve = limb([[-.17,.027,.028], [.04,.039,.041], [.22,.043,.045],
    [.39,.043,.044], [.57,.038,.039], [.78,.033,.034], [.91,.035,.034], [1.04,.030,.031]], .105);
  const hand = join([
    ellipsoid(0,.017,.006,.024,.031,.014,12),
    ellipsoid(.018,.014,.017,.010,.023,.011),
    ...[-.015, -.005, .006, .015].map((x, i) =>
      ellipsoid(x,-.011,.008,.0065,.019 + (i % 3) * .003,.010,8)),
  ]);
  const shoe = join([
    contours([
      [-.060,.032,.102,.038], [-.048,.046,.113,.042], [-.026,.049,.114,.039],
      [-.009,.044,.108,.036], [.012,.035,.071,.011], [.029,.032,.045,-.009], [.036,.017,.026,-.020],
    ], 18),
    ...Array.from({ length: 4 }, (_, i) => {
      const z = .020 + i * .015;
      const y = .028 - i * .004;
      return piping([[-.020,y,z], [0,y + .005,z + .004], [.020,y,z + .002]], .0024, 0xe0dbca, 5);
    }),
    ...[-1, 1].map(side =>
      piping([[side * .036,-.008,-.051], [side * .044,-.020,-.006], [side * .047,-.014,.039]],
        .0038, 0xa4a3a0, 6)),
  ]);
  const sole = contours([
    [-.064,.042,.112,.041], [-.059,.049,.116,.041], [-.046,.050,.117,.041], [-.042,.044,.115,.041],
  ], 16);
  const collar = contours([[.104,.061,.046,.011], [.133,.058,.049,.01], [.156,.051,.046,.008], [.163,.041,.039,.008]]);
  const backpack = join([
    contours([[-.171,.059,.035,-.127], [-.156,.097,.058,-.131], [-.114,.107,.073,-.130],
      [-.033,.108,.072,-.127], [.032,.104,.062,-.121], [.083,.082,.049,-.117],
      [.108,.035,.028,-.109]], 20, .07),
    tint(ellipsoid(0,-.081,-.176,.083,.064,.033,14), 0xa7a49e),
    piping([[-.085,.019,-.158], [-.059,.061,-.153], [0,.078,-.160], [.060,.062,-.151],
      [.083,.020,-.159]], .0034, 0x625e58),
    piping([[-.072,-.056,-.189], [0,-.049,-.205], [.070,-.052,-.192]], .0033, 0x8b8780),
    tint(new BoxGeometry(.014,.026,.007).translate(.059,-.064,-.200), 0x9f9893),
    ...[-1, 1].map(side => piping([[side * .087,-.153,.007], [side * .110,-.082,.060],
      [side * .098,.032,.093], [side * .084,.089,.073], [side * .081,.106,-.028],
      [side * .072,.074,-.090]], .011, 0xa19d96)),
  ]);
  return { torso, jacket, hood, hips, head, accents, hair, upperLeg, lowerLeg, sleeve, forearm, longSleeve, hand, shoe, sole, collar, backpack };
}
