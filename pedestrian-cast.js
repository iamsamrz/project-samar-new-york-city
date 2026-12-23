export const pedestrianModels = [
  'walker-indigo', 'walker-sage', 'walker-plum', 'walker-sand',
  'walker-coral', 'walker-cobalt', 'walker-marigold', 'walker-rust',
  'walker-slate', 'walker-olive', 'walker-teal', 'walker-charcoal',
];

export function pickPedestrianModel(identity, position, people) {
  const seed = Math.imul(identity ^ (identity >>> 10), 2654435761) >>> 0;
  const first = (seed >>> 18) % pedestrianModels.length;
  const use = new Map();
  for (const person of people) {
    const nearby = (person.x - position.x) ** 2 + (person.z - position.z) ** 2 < 24 ** 2;
    use.set(person.model, (use.get(person.model) ?? 0) + (nearby ? 100 : 1));
  }
  let chosen = pedestrianModels[first];
  for (let i = 1; i < pedestrianModels.length; i++) {
    const candidate = pedestrianModels[(first + i) % pedestrianModels.length];
    if ((use.get(candidate) ?? 0) < (use.get(chosen) ?? 0)) chosen = candidate;
  }
  return chosen;
}
