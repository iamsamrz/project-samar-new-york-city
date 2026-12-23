import { walkingPhase } from './pedestrian-gait.js';
import { makePedestrianSpeech } from './pedestrian-speech-audio.js';

const muteKey = 'new-york-ride-muted';
const volume = 0.63;
const audioRate = 1 / 24;

function storedMute() {
  try { return localStorage.getItem(muteKey) === '1'; }
  catch { return false; }
}

function noiseBuffer(context) {
  const count = context.sampleRate * 3;
  const buffer = context.createBuffer(1, count, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < count; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

function hubBuffer(context) {
  const length = Math.round(context.sampleRate * 0.42);
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    const t = i / context.sampleRate;
    const click = t % (length / context.sampleRate / 10);
    data[i] = Math.sin(click * 6200) * Math.exp(-click * 1750) * (i % 5 ? 0.42 : 0.66);
  }
  return buffer;
}

function ambienceGraph(context) {
  const noise = noiseBuffer(context);
  const master = context.createGain();
  master.gain.value = 0;
  const dynamics = context.createDynamicsCompressor();
  dynamics.threshold.value = -20;
  dynamics.knee.value = 16;
  dynamics.ratio.value = 3;
  dynamics.attack.value = 0.009;
  dynamics.release.value = 0.19;
  master.connect(dynamics).connect(context.destination);
  const speech = makePedestrianSpeech(context, master);

  function filter(type, hz, q = 0.7) {
    const band = context.createBiquadFilter();
    band.type = type;
    band.frequency.value = hz;
    band.Q.value = q;
    return band;
  }

  function level(initial = 0) {
    const gain = context.createGain();
    gain.gain.value = initial;
    return gain;
  }

  function oscillate(type, frequency, target) {
    const oscillator = context.createOscillator();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    oscillator.connect(target);
    oscillator.start();
    return oscillator;
  }

  function loop(buffer, target) {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(target);
    source.start(0, Math.random() * buffer.duration);
    return source;
  }

  function filteredNoise(type, hz, q) {
    const gain = level();
    const band = filter(type, hz, q);
    loop(noise, band);
    band.connect(gain).connect(master);
    return { gain, band };
  }

  function engine() {
    const position = context.createStereoPanner();
    const body = level();
    const tire = level();
    const low = filter('lowpass', 350);
    const road = filter('bandpass', 620, 0.7);
    const bass = oscillate('triangle', 45, low);
    const overtones = level(0.27);
    const harmonics = oscillate('sawtooth', 90, overtones);
    overtones.connect(low);
    low.connect(body).connect(position);
    loop(noise, road);
    road.connect(tire).connect(position);
    position.connect(master);
    return { id: null, body, tire, bass, harmonics, road, position, low };
  }

  const distanceBed = filteredNoise('bandpass', 170, 0.58);
  const tires = filteredNoise('bandpass', 710, 0.75);
  const slidingTire = filteredNoise('bandpass', 1250, 1.15);
  const wind = filteredNoise('lowpass', 490, 0.62);
  const rainfall = filteredNoise('bandpass', 1550, 0.63);
  const harborWind = filteredNoise('lowpass', 390, 0.63);
  const trainWheels = filteredNoise('bandpass', 250, 0.7);
  const ferryMotor = level();
  const ferryBass = oscillate('triangle', 42, ferryMotor);
  ferryMotor.connect(master);
  const hub = level();
  const ratchet = loop(hubBuffer(context), hub);
  hub.connect(master);
  const engines = Array.from({ length: 6 }, engine);

  // Use listener-relative coordinates so the stereo image rotates with the bike.
  function relative(rider, actor) {
    const dx = actor.x - rider.x;
    const dz = actor.z - rider.z;
    const distance = Math.hypot(dx, dz);
    const side = dx * Math.cos(rider.heading) + dz * Math.sin(rider.heading);
    return { distance, dx, dz, pan: side / Math.max(distance, 1.8) };
  }

  function ramp(param, value, tau = 0.075) {
    param.setTargetAtTime(value, context.currentTime, tau);
  }

  function moveEngines(rider, cars) {
    const ranked = cars.map(car => ({ car, ...relative(rider, car) }))
      .filter(car => car.distance < 88)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, engines.length);
    const selected = new Map(ranked.map(item => [item.car.identity, item]));
    for (const voice of engines) {
      const item = selected.get(voice.id);
      if (item) selected.delete(voice.id);
      else voice.id = null;
      voice.item = item;
    }
    const incoming = selected.values();

    for (const voice of engines) {
      const item = voice.item ?? incoming.next().value;
      if (!item) {
        ramp(voice.body.gain, 0, 0.14);
        ramp(voice.tire.gain, 0, 0.14);
        continue;
      }
      const { car, distance, dx, dz, pan } = item;
      voice.id = car.identity;
      const strength = 1 / (1 + (distance / 9.5) ** 1.75);
      const unit = 1 / Math.max(1, distance);
      const toward = ((Math.sin(rider.heading) * rider.speed - Math.sin(car.yaw) * car.speed) * dx
        + (-Math.cos(rider.heading) * rider.speed - Math.cos(car.yaw) * car.speed) * dz) * unit;
      const pitch = Math.min(1.11, Math.max(0.89, 343 / (343 - toward)));
      const f = (32 + car.identity % 14 + car.speed * 4.4) * pitch;
      ramp(voice.position.pan, pan, 0.055);
      ramp(voice.bass.frequency, f);
      ramp(voice.harmonics.frequency, f * 2.032);
      ramp(voice.low.frequency, 243 + car.speed * 19);
      const wet = rider.wetness ?? 0;
      ramp(voice.road.frequency, (525 + car.speed * 32 + wet * 225) * pitch);
      ramp(voice.body.gain, strength * (0.092 + car.speed * 0.010));
      ramp(voice.tire.gain, strength * car.speed * (.035 + wet * .009));
    }
    ramp(distanceBed.gain.gain, 0.025 + Math.min(0.065, ranked.length * 0.007));
    return ranked;
  }

  function footfall(person, space) {
    const time = context.currentTime;
    const strength = (person.speed * 0.07 + 0.075) / (1 + (space.distance / 4.5) ** 1.65);
    const pan = context.createStereoPanner();
    pan.pan.value = space.pan;
    pan.connect(master);
    const grit = context.createBufferSource();
    grit.buffer = noise;
    grit.playbackRate.value = 0.93 + Math.random() * 0.30;
    const scuff = filter('bandpass', 450 + Math.random() * 360, 0.62);
    const strike = level();
    strike.gain.setValueAtTime(0.0001, time);
    strike.gain.exponentialRampToValueAtTime(strength, time + 0.012);
    strike.gain.exponentialRampToValueAtTime(0.0001, time + 0.116);
    grit.connect(scuff).connect(strike).connect(pan);
    grit.start(time, Math.random() * 2.5);
    grit.stop(time + 0.12);

    const heel = context.createOscillator();
    const impact = level();
    heel.frequency.setValueAtTime(111 + Math.random() * 17, time);
    heel.frequency.exponentialRampToValueAtTime(56, time + 0.067);
    impact.gain.setValueAtTime(0.0001, time);
    impact.gain.exponentialRampToValueAtTime(strength * 0.44, time + 0.012);
    impact.gain.exponentialRampToValueAtTime(0.0001, time + 0.079);
    heel.connect(impact).connect(pan);
    heel.start(time);
    heel.stop(time + 0.088);
    grit.onended = () => {
      grit.disconnect();
      scuff.disconnect();
      strike.disconnect();
      heel.disconnect();
      impact.disconnect();
      pan.disconnect();
    };
  }

  function honk(item) {
    const now = context.currentTime;
    const pan = context.createStereoPanner();
    pan.pan.value = item.pan;
    const band = filter('lowpass', 1350, 0.7);
    const envelope = level();
    const strength = Math.min(0.12, 0.23 / (1 + (item.distance / 14) ** 1.35));
    const short = 0.18 + Math.random() * 0.22;
    const accents = Math.random() < 0.24 ? [0, short + 0.16] : [0];
    for (const delay of accents) {
      const onset = now + delay;
      envelope.gain.setValueAtTime(0.0001, onset);
      envelope.gain.exponentialRampToValueAtTime(strength, onset + 0.032);
      envelope.gain.setValueAtTime(strength * 0.88, onset + short * 0.77);
      envelope.gain.exponentialRampToValueAtTime(0.0001, onset + short + 0.1);
    }
    band.connect(envelope).connect(pan).connect(master);
    const base = 384 + item.car.identity % 30;
    const stop = now + accents.at(-1) + short + 0.12;
    const voices = [base, base * 1.244].map((frequency, index) => {
      const oscillator = context.createOscillator();
      oscillator.type = index ? 'triangle' : 'sawtooth';
      oscillator.frequency.value = frequency;
      oscillator.connect(band);
      oscillator.start(now);
      oscillator.stop(stop);
      return oscillator;
    });
    voices[0].onended = () => {
      for (const voice of voices) voice.disconnect();
      band.disconnect();
      envelope.disconnect();
      pan.disconnect();
    };
  }

  function bump({ axle, pothole, strength }) {
    if (!active || strength <= 0) return;
    const now = context.currentTime;
    const thud = context.createOscillator();
    const low = level();
    const frequency = axle === 'front' ? 106 : 82;
    thud.frequency.setValueAtTime(frequency, now);
    thud.frequency.exponentialRampToValueAtTime(frequency * .56, now + .08);
    low.gain.setValueAtTime(.0001, now);
    low.gain.exponentialRampToValueAtTime(.16 * strength, now + .012);
    low.gain.exponentialRampToValueAtTime(.0001, now + .115);
    thud.connect(low).connect(master);
    thud.start(now);
    thud.stop(now + .12);
    thud.onended = () => {
      thud.disconnect();
      low.disconnect();
    };
    const strike = context.createBufferSource();
    strike.buffer = noise;
    const band = filter('bandpass', pothole ? 740 : 390, .68);
    const attack = level();
    attack.gain.setValueAtTime(.0001, now);
    attack.gain.exponentialRampToValueAtTime(.27 * strength, now + .005);
    attack.gain.exponentialRampToValueAtTime(.0001, now + .095);
    strike.connect(band).connect(attack).connect(master);
    strike.start(now, Math.random() * 2.5);
    strike.stop(now + .10);
    strike.onended = () => {
      strike.disconnect();
      band.disconnect();
      attack.disconnect();
    };
  }

  function bell() {
    const now = context.currentTime;
    for (const [frequency, strength, decay] of [[1660, .16, .43], [2320, .061, .31], [3780, .033, .17]]) {
      for (const delay of [0, .098]) {
        const onset = now + delay;
        const envelope = level(.0001);
        const tone = context.createOscillator();
        tone.frequency.value = frequency;
        envelope.gain.setValueAtTime(.0001, onset);
        envelope.gain.exponentialRampToValueAtTime(strength * (delay ? .58 : 1), onset + .004);
        envelope.gain.exponentialRampToValueAtTime(.0001, onset + decay);
        tone.connect(envelope).connect(master);
        tone.start(onset);
        tone.stop(onset + decay);
        tone.onended = () => {
          tone.disconnect();
          envelope.disconnect();
        };
      }
    }
  }

  const steps = new Map();
  let nextUpdate = 0;
  let nextHorn = Infinity;
  let active = false;
  let lastStep = 0;

  function setActive(value) {
    if (active === value) return;
    active = value;
    ramp(master.gain, active ? volume : 0, active ? 0.12 : 0.052);
    steps.clear();
    nextHorn = active ? context.currentTime + 9 + Math.random() * 9 : Infinity;
    if (active) return;
    speech.clear();
    for (const engine of engines) {
      engine.id = null;
      ramp(engine.body.gain, 0);
      ramp(engine.tire.gain, 0);
    }
    for (const layer of [tires.gain, slidingTire.gain, wind.gain, rainfall.gain, distanceBed.gain, harborWind.gain, trainWheels.gain, ferryMotor, hub]) ramp(layer.gain, 0);
  }

  function update(rider, { cars, people }) {
    const now = context.currentTime;
    if (!active || now < nextUpdate) return;
    nextUpdate = now + audioRate;

    const rolling = Math.min(1, Math.abs(rider.speed) / 12);
    ramp(harborWind.gain.gain, rider.ferry ? 0.18 : 0, 0.3);
    ramp(trainWheels.gain.gain, rider.subway ? 0.25 : 0, 0.25);
    ramp(trainWheels.band.frequency, 235 + 38 * Math.sin(now * 7), 0.13);
    ramp(ferryMotor.gain, rider.ferry ? 0.09 : rider.bus ? 0.075 : 0, 0.32);
    ramp(ferryBass.frequency, (rider.bus ? 61 : 42) + Math.sin(now * 2.5) * 1.8, 0.2);
    const skid = rider.skid ?? 0;
    ramp(tires.gain.gain, rider.airborne ? 0 : rolling ** 1.22 * 0.26 * (1 - skid * .38));
    ramp(tires.band.frequency, 520 + rolling * 940);
    ramp(slidingTire.gain.gain, Math.sqrt(rolling) * skid ** 1.3 * .39, .042);
    ramp(slidingTire.band.frequency, 830 + rolling * 1040 + Math.sin(now * 31) * skid * 145, .045);
    ramp(wind.gain.gain, rolling ** 1.8 * 0.071);
    ramp(wind.band.frequency, 335 + rolling * 640);
    ramp(rainfall.gain.gain, (rider.rain ?? 0) * 0.135, 0.24);
    ramp(hub.gain, !rider.pedaling && rolling > 0.1 ? 0.14 * rolling ** 0.72 : 0);
    ramp(ratchet.playbackRate, 0.24 + rolling * 1.45);

    const ranked = moveEngines(rider, cars);
    if (now >= nextHorn) {
      const nearby = ranked.filter(item => item.distance > 5 && item.distance < 44);
      if (nearby.length) {
        honk(nearby[Math.floor(Math.random() * nearby.length)]);
        nextHorn = now + 15 + Math.random() * 23;
      } else nextHorn = now + 2.6;
    }

    const closePeople = people.map(person => ({ person, ...relative(rider, person) }))
      .filter(person => person.distance < 15)
      .sort((a, b) => a.distance - b.distance);
    speech.update(closePeople, now);
    const seen = new Set();
    for (const item of closePeople) {
      const { person } = item;
      const step = Math.floor(walkingPhase(person) / Math.PI);
      const previous = steps.get(person.identity);
      steps.set(person.identity, step);
      seen.add(person.identity);
      if (previous === undefined || previous === step || person.speed < 0.35 || now - lastStep < 0.042) continue;
      footfall(person, item);
      lastStep = now;
    }
    for (const id of steps.keys()) if (!seen.has(id)) steps.delete(id);
  }

  return { setActive, update, bump, bell };
}

export function makeRideAudio(button) {
  let muted = storedMute();
  let inRide = false;
  let context;
  let mix;
  const AudioEngine = window.AudioContext || window.webkitAudioContext;
  button.hidden = !AudioEngine;

  function renderButton() {
    button.setAttribute('aria-pressed', String(!muted));
    button.title = muted ? 'Turn city sound on' : 'Mute city sound';
  }

  function sync() {
    mix?.setActive(inRide && !muted && !document.hidden && context.state === 'running');
  }

  function resume() {
    if (!inRide || muted || !AudioEngine || document.hidden) return;
    try {
      if (!context) {
        context = new AudioEngine({ latencyHint: 'interactive' });
        mix = ambienceGraph(context);
        context.addEventListener('statechange', sync);
      }
      if (context.state === 'running') sync();
      else void context.resume().then(sync).catch(sync);
    } catch (error) {
      button.hidden = true;
      console.warn('City sound is unavailable', error);
    }
  }

  button.addEventListener('click', () => {
    muted = !muted;
    try { localStorage.setItem(muteKey, muted ? '1' : '0'); } catch {}
    renderButton();
    if (muted) sync();
    else resume();
  });
  document.addEventListener('visibilitychange', sync);
  renderButton();

  return {
    start() {
      inRide = true;
      resume();
    },
    stop() {
      inRide = false;
      sync();
    },
    resume,
    bell() {
      if (!inRide || muted || document.hidden) return;
      resume();
      mix?.bell();
    },
    bump(impact) {
      if (inRide && !muted && !document.hidden) mix?.bump(impact);
    },
    update(rider, actors) {
      if (inRide && !muted && !document.hidden) mix?.update(rider, actors);
    },
  };
}
