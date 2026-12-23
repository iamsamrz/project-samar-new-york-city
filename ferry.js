import * as THREE from 'three';
import { getVoyage, terminals, nearTerminal, voyagesFrom } from './ferry-route.js';


function makeBoat(statenIsland) {
  const ferry = new THREE.Group();
  const orange = new THREE.MeshStandardMaterial({ color: statenIsland ? '#fb700d' : '#f0f4f1', roughness: 0.8 });
  const charcoal = new THREE.MeshStandardMaterial({ color: statenIsland ? '#353d41' : '#125764', roughness: 0.82 });
  const windows = new THREE.MeshStandardMaterial({ color: '#173943', metalness: 0.38, roughness: 0.24, emissive: '#8d6224', emissiveIntensity: 0.33 });
  const rail = new THREE.MeshStandardMaterial({ color: statenIsland ? '#e8dbbc' : '#237c89', roughness: 0.52 });
  function box(w, h, l, x, y, z, material) {
    const part = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), material);
    part.position.set(x, y, z);
    ferry.add(part);
  }
  const outline = new THREE.Shape();
  outline.moveTo(-10, -37);
  outline.lineTo(-6, -47);
  outline.lineTo(6, -47);
  outline.lineTo(10, -37);
  outline.lineTo(10, 37);
  outline.lineTo(6, 47);
  outline.lineTo(-6, 47);
  outline.lineTo(-10, 37);
  outline.closePath();
  function hull(y, depth, material) {
    const deck = new THREE.Mesh(new THREE.ExtrudeGeometry(outline, { depth, bevelEnabled: false }), material);
    deck.rotation.x = -Math.PI / 2;
    deck.position.y = y;
    ferry.add(deck);
  }
  hull(-1.4, 2.1, charcoal);
  hull(0.7, 1.5, orange);
  box(12.7, 3.5, 58, 0, 3.8, 0, orange);
  box(15, 0.28, 65, 0, 5.7, 0, rail);
  box(10, 2.9, 46, 0, 7.2, 0, orange);
  box(11.2, .34, 50, 0, 8.8, 0, rail);
  for (const side of [-1, 1]) {
    for (let i = -25; i <= 25; i += 5) {
      box(.16, 1.38, 3.4, side * 6.39, 4.08, i, windows);
      if (Math.abs(i) <= 20) box(.16, 1.2, 3.4, side * 5.04, 7.34, i, windows);
    }
    box(.12, .1, 76, side * 9.7, 3.23, 0, rail);
    box(.10, .08, 76, side * 9.7, 2.72, 0, rail);
    for (let i = -36; i <= 36; i += 4) box(.09, 1.03, .09, side * 9.7, 2.72, i, rail);
    box(1.28, 4.1, 2.2, side * 3.5, 10, 1.5, orange);
    box(1.36, .6, 2.32, side * 3.5, 12, 1.5, charcoal);
  }
  for (const end of [-1, 1]) {
    box(9, 2.3, 4.4, 0, 7.1, end * 27, orange);
    box(7.9, 1.23, .15, 0, 7.4, end * 29.24, windows);
  }
  if (!statenIsland) ferry.scale.set(.67, .84, .67);
  return ferry;
}

export function makeFerry(scene, camera, { board, leave }) {
  const card = document.getElementById('ferry-card');
  const title = document.getElementById('ferry-title');
  const detail = document.getElementById('ferry-status');
  const action = document.getElementById('ferry-action');
  const picker = document.getElementById('ferry-picker');
  const select = document.getElementById('ferry-destination');
  const boats = { SIF: makeBoat(true), NYC: makeBoat(false) };
  const bow = new THREE.Vector3();
  const position = new THREE.Vector3();
  const eye = new THREE.Vector3();
  let terminal;
  let lastLanding;
  let listedPlan;
  let trip;
  for (const boat of Object.values(boats)) {
    scene.add(boat);
    boat.visible = false;
  }

  function prompt(text, extra, label, disabled = false) {
    card.hidden = false;
    if (title.textContent !== text) title.textContent = text;
    if (detail.textContent !== extra) detail.textContent = extra;
    const actionLabel = label || '';
    if (action.textContent !== actionLabel) action.textContent = actionLabel;
    action.hidden = !label;
    action.disabled = disabled;
  }

  function showOptions(id, planned) {
    const groups = new Map();
    for (const voyage of voyagesFrom.get(id) ?? []) {
      if (!groups.has(voyage.name)) groups.set(voyage.name, []);
      groups.get(voyage.name).push(voyage);
    }
    const options = [];
    for (const [name, voyages] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
      const group = document.createElement('optgroup');
      group.label = name;
      const sorted = voyages.sort((a,b) => terminals[a.to].name.localeCompare(terminals[b.to].name));
      for (const voyage of sorted) {
        const label = terminals[voyage.to].name;
        group.append(new Option(label, voyage.id, false, planned === voyage.id));
      }
      options.push(group);
    }
    select.replaceChildren(...options);
    if (planned) select.value = planned;
    picker.hidden = select.options.length <= 1;
  }

  function nearby(x, z, riding, planned) {
    if (trip) return;
    const near = riding ? nearTerminal(x, z) : undefined;
    if (near !== lastLanding) lastLanding = undefined;
    const plannedHere = near && planned?.from === near ? planned.id : undefined;
    const dock = near === lastLanding && !plannedHere ? undefined : near;
    card.hidden = !dock;
    if (dock !== terminal || plannedHere !== listedPlan) {
      terminal = dock;
      listedPlan = plannedHere;
      if (dock) showOptions(dock, plannedHere);
    }
    if (!dock) return;
    const hasNyc = voyagesFrom.get(dock)?.some(v => v.line !== 'SIF');
    const extra = hasNyc ? 'Choose a landing and walk your bike aboard.' : `${terminals[dock === 'whitehall' ? 'stgeorgeferry' : 'whitehall'].name} · lower-level boarding`;
    prompt(terminals[dock].name, extra, 'Walk bike aboard');
  }

  action.addEventListener('click', async () => {
    if (!trip && terminal) {
      const voyage = getVoyage(select.value);
      if (!voyage || voyage.from !== terminal) return;
      const curve = new THREE.CatmullRomCurve3(voyage.points.map(([x, z]) => new THREE.Vector3(x, 0, z)));
      curve.arcLengthDivisions = 320;
      const boat = voyage.line === 'SIF' ? boats.SIF : boats.NYC;
      const seconds = voyage.line === 'SIF' ? 28 : THREE.MathUtils.clamp(9 + voyage.distance / 380, 12, 48);
      trip = { voyage, boat, curve, seconds, elapsed: 0, docked: false };
      boat.visible = true;
      document.body.classList.add('on-ferry');
      board(voyage);
      action.hidden = true;
      picker.hidden = true;
      document.getElementById('scene').focus();
      return;
    }
    if (!trip?.docked || action.disabled) return;
    action.disabled = true;
    const { voyage, boat } = trip;
    try {
      await leave(voyage.to);
      lastLanding = voyage.to;
      trip = undefined;
      terminal = undefined;
      card.hidden = true;
      boat.visible = false;
      document.body.classList.remove('on-ferry');
    } catch {
      prompt(`Docked at ${terminals[voyage.to].name}`, 'The streets are still loading. Try again.', 'Walk bike ashore');
    }
  });

  function update(dt) {
    if (!trip) return;
    const { voyage, curve, boat, seconds } = trip;
    trip.elapsed = Math.min(trip.elapsed + dt, seconds + 4);
    const elapsed = trip.elapsed;
    const linear = THREE.MathUtils.clamp((elapsed - 2) / seconds, 0, 1);
    const progress = linear * linear * (3 - 2 * linear);
    curve.getPointAt(progress, position);
    curve.getTangentAt(progress, bow);
    boat.position.copy(position);
    boat.rotation.y = Math.atan2(-bow.x, -bow.z);
    trip.docked = elapsed >= seconds + 3;

    const destination = terminals[voyage.to].name;
    if (elapsed < 2) {
      prompt(voyage.name, 'Walking your bike aboard…');
    } else if (!trip.docked) {
      const left = Math.max(0, Math.ceil(2 + seconds - elapsed));
      prompt(`Sailing to ${destination}`, left ? `${left} s to dock · ${voyage.name} · Bike secured` : 'Docking…');
    } else if (!action.disabled) {
      prompt(`Docked at ${destination}`, 'Take your bike ashore to continue.', 'Walk bike ashore');
    }

    eye.set(8.1, 4.35 + Math.sin(elapsed * 1.45) * 0.055, -31);
    boat.localToWorld(eye);
    camera.position.copy(eye);
    camera.lookAt(eye.x + bow.x * 80 - bow.z * 44, eye.y - 1.4, eye.z + bow.z * 80 + bow.x * 44);
    return { x: position.x, z: position.z, yaw: Math.atan2(bow.x, -bow.z), points: voyage.points, distance: voyage.distance };
  }

  return { nearby, update, get active() { return Boolean(trip); }, get ready() { return !card.hidden; } };
}
