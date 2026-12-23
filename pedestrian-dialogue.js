import { voiceClips } from './pedestrian-voice-data.js';

const masculineModels = new Set(['walker-indigo', 'walker-sand', 'walker-cobalt',
  'walker-rust', 'walker-olive', 'walker-charcoal']);
const feminineModels = new Set(['walker-sage', 'walker-plum', 'walker-coral',
  'walker-marigold', 'walker-slate', 'walker-teal']);
const pause = .26;
const scenes = Object.keys(voiceClips).filter(clip => /^a\d+$/.test(clip))
  .map(clip => Number(clip.slice(1)))
  .filter(index => index % 2 === 0)
  .map(index => [`a${index}`, `b${index}`, `a${index + 1}`, `b${index + 1}`])
  .filter(clips => clips.every(clip => voiceClips[clip]));

export function makeDialoguePlaylist(random = Math.random) {
  let remaining = [];
  let last;
  return () => {
    if (!remaining.length) {
      remaining = scenes.slice();
      for (let i = remaining.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [remaining[i], remaining[j]] = [remaining[j], remaining[i]];
      }
      if (remaining.length > 1 && remaining.at(-1) === last) {
        [remaining[0], remaining[remaining.length - 1]] = [remaining.at(-1), remaining[0]];
      }
    }
    last = remaining.pop();
    return last;
  };
}

export function makePedestrianDialogue(members, leader, time, nextScene) {
  const first = members.find(person => masculineModels.has(person.model));
  const second = members.find(person => feminineModels.has(person.model));
  if (!first || !second) return undefined;
  const clips = nextScene ? nextScene() : scenes[((leader.identity >>> 0) + Math.floor(time / 12)) % scenes.length];
  if (!clips) return undefined;
  let start = time + .15;
  const turns = clips.map((clip, index) => {
    const end = start + voiceClips[clip].duration;
    const turn = { person: index % 2 ? second : first, clip, start, end };
    start = end + pause;
    return turn;
  });
  return { first, second, turns, endsAt: start + .21 };
}

export function currentPedestrianLine(dialogue, time) {
  return dialogue.turns.find(turn => time >= turn.start && time < turn.end);
}

export function spokenLipPose(speech) {
  const { cues } = voiceClips[speech.clip];
  const time = speech.offset;
  let i = 0;
  while (i + 1 < cues.length && cues[i + 1][0] <= time) i++;
  const a = cues[i];
  const b = cues[Math.min(i + 1, cues.length - 1)];
  const weight = b[0] === a[0] ? 0 : (time - a[0]) / (b[0] - a[0]);
  return [
    a[1] + (b[1] - a[1]) * weight,
    a[2] + (b[2] - a[2]) * weight,
    a[3] + (b[3] - a[3]) * weight,
    a[4] + (b[4] - a[4]) * weight,
  ];
}
