import { voiceClips } from './pedestrian-voice-data.js';

async function loadVoice(clip) {
  const root = import.meta.env?.BASE_URL;
  if (root === undefined) return undefined;
  const response = await fetch(root + 'audio/pedestrians/' + clip + '.wav');
  if (!response.ok) throw new Error('Voice clip unavailable');
  return response.arrayBuffer();
}

export function makePedestrianSpeech(context, destination, load = loadVoice) {
  const buffers = new Map();
  const pending = new Map();
  const active = new Map();
  function prepare(clip) {
    if (!voiceClips[clip]) return undefined;
    if (!pending.has(clip)) pending.set(clip, load(clip).then(async bytes => {
      if (bytes) buffers.set(clip, await context.decodeAudioData(bytes));
    }).catch(error => {
      console.warn('Could not load pedestrian voice', clip, error);
    }));
    return pending.get(clip);
  }
  const ready = Promise.all(['a0', 'b0', 'a1', 'b1'].map(prepare));

  function stop(person, time) {
    const voice = active.get(person);
    if (!voice) return;
    active.delete(person);
    voice.gain.gain.setTargetAtTime(0, time, .025);
    voice.source.stop(time + .085);
  }

  function start(person, speech, time) {
    const buffer = buffers.get(speech.clip);
    if (!buffer || speech.offset >= buffer.duration - .035) return undefined;
    const source = context.createBufferSource();
    const gain = context.createGain();
    const filter = context.createBiquadFilter();
    const panner = context.createStereoPanner();
    filter.type = 'lowpass';
    gain.gain.value = 0;
    source.buffer = buffer;
    source.connect(filter).connect(gain).connect(panner).connect(destination);
    const voice = { source, filter, gain, panner, clip: speech.clip, start: speech.start, anchor: time - speech.offset };
    active.set(person, voice);
    source.onended = () => {
      if (active.get(person) === voice) active.delete(person);
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
      panner.disconnect();
    };
    source.start(time, speech.offset);
    return voice;
  }

  return {
    ready,
    clear() {
      for (const person of active.keys()) stop(person, context.currentTime);
    },
    update(nearby, time) {
      const conversations = new Set();
      for (const { person } of nearby) {
        const dialogue = person.group?.dialogue;
        if (!dialogue || conversations.has(dialogue)) continue;
        conversations.add(dialogue);
        for (const turn of dialogue.turns) prepare(turn.clip);
        if (conversations.size === 2) break;
      }
      const speakers = nearby.filter(({ person, distance }) => person.speech && distance < 14).slice(0, 2);
      for (const person of active.keys()) {
        if (!speakers.some(item => item.person === person)) stop(person, time);
      }
      for (const { person, distance, dx, dz, pan } of speakers) {
        const speech = person.speech;
        prepare(speech.clip);
        let voice = active.get(person);
        if (voice && (voice.start !== speech.start || voice.clip !== speech.clip
            || Math.abs(time - voice.anchor - speech.offset) > .15)) {
          stop(person, time);
          voice = undefined;
        }
        voice ??= start(person, speech, time);
        if (!voice) continue;
        const towardBike = -(dx * Math.sin(person.yaw) + dz * Math.cos(person.yaw)) / Math.max(.5, distance);
        const range = Math.max(0, 1 - distance / 14);
        const facing = .84 + .16 * towardBike;
        voice.gain.gain.setTargetAtTime(.92 * range ** 1.35 * facing, time, .052);
        voice.panner.pan.setTargetAtTime(pan * .85, time, .075);
        voice.filter.frequency.setTargetAtTime(1200 + 6500 * range * facing, time, .09);
      }
    },
  };
}
