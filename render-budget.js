const levels = [1, .86, .72];

export function makeRenderBudget() {
  let level = 0;
  let mean = 1 / 60;
  let seconds = 0;
  let slow = 0;
  let fast = 0;
  return {
    get scale() { return levels[level]; },
    sample(dt) {
      if (!(dt > 0 && dt < .18)) return false;
      mean += (dt - mean) * (1 - Math.exp(-dt * 1.7));
      seconds += dt;
      if (seconds < 1.5) return false;
      slow = mean > 1 / 42 ? slow + dt : 0;
      fast = mean < 1 / 54 ? fast + dt : 0;
      const next = slow > 1.4 && level < levels.length - 1 ? level + 1 : fast > 5 && level > 0 ? level - 1 : level;
      if (next === level) return false;
      level = next;
      slow = fast = seconds = 0;
      return true;
    },
  };
}
