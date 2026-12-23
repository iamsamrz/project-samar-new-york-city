import { MathUtils, Vector3 } from 'three';
import { deckWalkAreas, walkOnDeck } from './deck-walk.js';

const walkingKeys = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];

export function makeLandmarkVisit(camera, reducedMotion) {
  const panel = document.getElementById('landmark-visit');
  const name = document.getElementById('visit-name');
  const status = document.getElementById('visit-status');
  const stairs = document.getElementById('visit-stairs');
  const elevator = document.getElementById('visit-elevator');
  const climb = document.getElementById('visit-up');
  const descend = document.getElementById('visit-down');
  const lookHint = document.getElementById('visit-look');
  const walkControls = document.getElementById('visit-walk-controls');
  const canvas = document.getElementById('scene');
  const keys = new Set();
  const touchKeys = new Map();
  const from = new Vector3();
  const to = new Vector3();
  let trip;
  let points;
  let level = 0;
  let yaw = 0;
  let pitch = 0;
  let moving;
  let walkArea;

  function clearWalk() {
    keys.clear();
    touchKeys.clear();
  }

  function move(dt) {
    const touching = [...touchKeys.values()];
    const pressed = key => Number(keys.has(key) || touching.includes(key));
    walkOnDeck(walkArea, points[level], yaw, pressed('KeyW') - pressed('KeyS'),
      pressed('KeyD') - pressed('KeyA'), dt);
  }

  function showLevel() {
    status.textContent = trip.kind === 'elevator'
      ? `${trip.deck} · ${trip.floor}`
      : `Landing ${level + 1} of ${points.length}`;
    climb.disabled = level === points.length - 1;
    descend.disabled = level === 0;
  }

  function step(direction) {
    if (trip?.kind !== 'stairs' || moving) return;
    const next = level + direction;
    if (next < 0 || next >= points.length) return;
    from.copy(points[level]);
    to.copy(points[next]);
    const rotation = trip.points[next][3] - trip.points[level][3];
    level = next;
    climb.disabled = true;
    descend.disabled = true;
    status.textContent = direction > 0 ? 'Climbing to the next landing…' : 'Walking down to the previous landing…';
    moving = {
      time: 0, rotation, eased: 0,
      duration: reducedMotion.matches ? 0 : MathUtils.clamp(from.distanceTo(to) / 3.4, 1.25, 3.8),
    };
    canvas.focus();
    if (reducedMotion.matches) update(0);
  }

  function update(dt) {
    if (!trip) return;
    let progress = 1;
    if (moving) {
      moving.time += dt;
      progress = moving.duration ? Math.min(1, moving.time / moving.duration) : 1;
      if (trip.kind === 'stairs') {
        const eased = MathUtils.smoothstep(progress, 0, 1);
        yaw += moving.rotation * (eased - moving.eased);
        moving.eased = eased;
      }
      if (progress >= 1) {
        moving = undefined;
        elevator.hidden = true;
        showLevel();
      }
    }
    if (moving && trip.kind === 'elevator') return;
    if (moving) {
      camera.position.lerpVectors(from, to, MathUtils.smoothstep(progress, 0, 1));
    } else {
      if (walkArea) move(dt);
      camera.position.copy(points[level]);
    }
    const horizontal = Math.cos(pitch);
    camera.lookAt(
      camera.position.x + Math.sin(yaw) * horizontal,
      camera.position.y + Math.sin(pitch),
      camera.position.z + Math.cos(yaw) * horizontal,
    );
  }

  climb.addEventListener('click', () => step(1));
  descend.addEventListener('click', () => step(-1));
  addEventListener('keyup', event => keys.delete(event.code));
  addEventListener('blur', clearWalk);
  for (const button of walkControls.querySelectorAll('button')) {
    button.addEventListener('pointerdown', event => {
      if (!walkArea || moving) return;
      event.preventDefault();
      canvas.focus();
      button.setPointerCapture(event.pointerId);
      touchKeys.set(event.pointerId, button.dataset.walkKey);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      button.addEventListener(type, event => touchKeys.delete(event.pointerId));
    }
  }

  return {
    get active() { return Boolean(trip); },
    get heading() { return Math.PI - yaw; },
    start(landmark) {
      trip = landmark.visit;
      walkArea = deckWalkAreas[landmark.id];
      walkControls.hidden = !walkArea;
      clearWalk();
      points = trip.points.map(([x, y, z]) => new Vector3(x, y + 1.64, z));
      name.textContent = landmark.name;
      panel.hidden = false;
      stairs.hidden = trip.kind !== 'stairs';
      lookHint.textContent = trip.kind === 'stairs'
        ? 'W / S to climb or descend. Drag or use arrow keys to look around.'
        : 'W A S D to walk. Drag or use arrow keys to look around.';
      level = 0;
      yaw = trip.yaw ?? trip.points[0][3];
      pitch = -.08;
      moving = undefined;
      if (trip.kind === 'elevator' && !reducedMotion.matches) {
        moving = { time: 0, duration: 1.8 };
        status.textContent = `Taking the elevator to the ${trip.floor}…`;
        elevator.hidden = false;
      } else {
        showLevel();
      }
      canvas.focus();
      update(0);
    },
    end() {
      trip = undefined;
      moving = undefined;
      walkArea = undefined;
      clearWalk();
      panel.hidden = true;
      elevator.hidden = true;
      walkControls.hidden = true;
    },
    turn(horizontal, vertical) {
      yaw -= horizontal;
      pitch = MathUtils.clamp(pitch + vertical, -1.25, 1.25);
    },
    handleWalkKey(code) {
      if (!walkArea || !walkingKeys.includes(code)) return false;
      if (!moving) keys.add(code);
      return true;
    },
    clearWalk,
    step,
    update,
  };
}
