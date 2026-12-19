/**
 * Soft farm ambience from real looped nature samples + rare animal peeps.
 * Crossfades forest / river / rain / wind / night by lighting + weather.
 */

const STORAGE_KEY = 'artazen.farmAudio.muted';
const VOLUME_KEY = 'artazen.farmAudio.volume';
import { createDialogue } from './farmerDialogue.js';

const AUDIO_BASE = new URL('../../assets/audio/', import.meta.url).href;

const LOOP_FILES = {
  rain: 'rain.ogg',
  forest: 'forest.ogg',
  night: 'night.ogg',
  river: 'river.ogg',
  wind: 'wind.ogg',
  campfire: 'campfire.ogg',
};

const ANIMAL_FILES = {
  chicken: 'chicken.mp3',
  cow: 'cow.mp3',
  goat: 'goat.mp3',
  sheep: 'sheep.mp3',
  duck: 'duck.mp3',
};

let ctx = null;
let master = null;
let natureGain = null;
let eventGain = null;
let animalGain = null;
let voiceGain = null;
let layers = null;
let animalBuffers = null;
let eventNodes = null;
let loadPromise = null;
let loaded = false;
let started = false;
let muted = readMuted();
let nextAnimalAt = { chicken: 0, cow: 0, goat: 0, sheep: 0, duck: 0 };
let nextVoiceAt = 0;
let nextSkateAt = 0;
let danceParty = null;
const footfalls = { ground: [], snow: [], bridge: [] };
const strides = new Map();
let nextFootfallAt = 0;
let lastPetKey = '';
let dogBuffer = null;
let gateBuffer = null;
let squishBuffer = null;
let scrapeBuffer = null;
const dialogue = createDialogue();
let activeVoice = null;
let voiceCast = {};
const banks = new Map();
let userVolume = readVolume();
let smooth = {
  bed: 0.12,
  barn: 0,
  cards: 0,
  cocoa: 0,
  fire: 0,
};

function readMuted() {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeMuted(v) {
  try {
    localStorage.setItem(STORAGE_KEY, v ? '1' : '0');
  } catch {
    /* ignore */
  }
}

function readVolume() {
  try {
    const n = Number(localStorage.getItem(VOLUME_KEY));
    if (Number.isFinite(n)) return Math.max(0, Math.min(1, n));
  } catch {
    /* ignore */
  }
  return 0.62;
}

function writeVolume(v) {
  try {
    localStorage.setItem(VOLUME_KEY, String(v));
  } catch {
    /* ignore */
  }
}

function masterLevel(active) {
  if (muted || !started || !active || userVolume <= 0.001) return 0.0001;
  // Dial owns loudness — max should feel present, mid stays mellow.
  return 0.78 * userVolume;
}

/** Soft brown rumble — kept for non-skate one-shots if needed. */
function makeSoftRumble(ac, seconds = 0.4) {
  const len = Math.floor(ac.sampleRate * seconds);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const data = buf.getChannelData(0);
  let a = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    a = a * 0.96 + white * 0.04;
    data[i] = a * 2.2;
  }
  return buf;
}

/** Blade-on-ice grain — thin metallic scrape, not a soft whoosh. */
function makeIceGlide(ac, seconds = 0.42) {
  const len = Math.floor(ac.sampleRate * seconds);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const data = buf.getChannelData(0);
  let blade = 0;
  let grit = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    // Fast grain = steel edge; light grit = ice texture. Almost no air rumble.
    blade = blade * 0.55 + white * 0.45;
    grit = grit * 0.82 + white * 0.18;
    const env = Math.sin((i / len) * Math.PI);
    data[i] = (blade * 0.85 + grit * 0.35) * env * 1.5;
  }
  return buf;
}

function ramp(param, value, when, sec = 0.7) {
  const v = Math.max(0.0001, value);
  param.cancelScheduledValues(when);
  param.setValueAtTime(Math.max(0.0001, param.value), when);
  param.linearRampToValueAtTime(v, when + Math.max(0.08, sec));
}

function easeToward(cur, target, dt, rate = 1.4) {
  const t = 1 - Math.exp(-rate * Math.max(0.001, dt));
  return cur + (target - cur) * t;
}

async function decodeUrl(ac, url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Audio fetch failed: ${url}`);
  const raw = await res.arrayBuffer();
  return ac.decodeAudioData(raw.slice(0));
}

/** Start a seamless loop; optional lowpass for mellow chilly wind. */
function makeLoopLayer(ac, buffer, dest, { dual = false, lowpassHz = 0 } = {}) {
  const gain = ac.createGain();
  gain.gain.value = 0.0001;
  let out = gain;
  let filter = null;
  if (lowpassHz > 0) {
    filter = ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = lowpassHz;
    filter.Q.value = 0.45;
    gain.connect(filter);
    out = filter;
  }
  out.connect(dest);

  const startOne = (offset = 0) => {
    const src = ac.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(gain);
    try {
      src.start(0, offset % Math.max(0.05, buffer.duration));
    } catch {
      src.start(0);
    }
    return src;
  };

  const sources = [startOne(0)];
  if (dual && buffer.duration > 2) {
    sources.push(startOne(buffer.duration * 0.5));
  }

  return { gain, filter, sources, buffer };
}

async function ensureLoaded(ac) {
  if (loaded && layers) return true;
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    const buffers = {};
    await Promise.all(
      Object.entries(LOOP_FILES).map(async ([key, file]) => {
        buffers[key] = await decodeUrl(ac, new URL(file, AUDIO_BASE).href);
      })
    );

    natureGain = ac.createGain();
    natureGain.gain.value = 0.0001;
    natureGain.connect(master);

    eventGain = ac.createGain();
    eventGain.gain.value = 0.85;
    eventGain.connect(master);

    animalGain = ac.createGain();
    animalGain.gain.value = 0.9;
    animalGain.connect(master);

    voiceGain = ac.createGain();
    voiceGain.gain.value = 1.12;
    voiceGain.connect(master);

    // Single seamless loops (SpritePilot CC0). Wind is lowpassed so chilly nights stay soft.
    layers = {
      rain: makeLoopLayer(ac, buffers.rain, natureGain),
      forest: makeLoopLayer(ac, buffers.forest, natureGain, { lowpassHz: 4200 }),
      night: makeLoopLayer(ac, buffers.night, natureGain, { lowpassHz: 3800 }),
      river: makeLoopLayer(ac, buffers.river, natureGain, { lowpassHz: 3600 }),
      wind: makeLoopLayer(ac, buffers.wind, natureGain, { lowpassHz: 900 }),
      campfire: makeLoopLayer(ac, buffers.campfire, eventGain, { lowpassHz: 2800 }),
    };

    try {
      dogBuffer = await decodeUrl(ac, new URL('dog.mp3', AUDIO_BASE).href);
    } catch (err) {
      console.warn('[farmAudio] dog sample missing', err);
      dogBuffer = null;
    }
    scrapeBuffer = makeIceGlide(ac, 0.42);
    decodeUrl(ac, new URL('squish.wav', AUDIO_BASE).href)
      .then(buffer => { squishBuffer = buffer; })
      .catch(err => console.warn('[farmAudio] Missing squish', err));
    decodeUrl(ac, new URL('gate.wav', AUDIO_BASE).href)
      .then(buffer => { gateBuffer = buffer; })
      .catch(err => console.warn('[farmAudio] Missing gate sound', err));
    // Optional one-shots load without holding up the ambient mix.
    for (const [surface, takes] of Object.entries(footfalls)) {
      for (let i = 0; i < 4; i++) {
        decodeUrl(ac, new URL(`steps/${surface}-${i + 1}.wav`, AUDIO_BASE).href)
          .then(buffer => { takes[i] = buffer; })
          .catch(err => console.warn(`[farmAudio] Missing ${surface} step`, err));
      }
    }

    animalBuffers = {};
    await Promise.all(
      Object.entries(ANIMAL_FILES).map(async ([key, file]) => {
        try {
          animalBuffers[key] = await decodeUrl(ac, new URL(file, AUDIO_BASE).href);
        } catch (err) {
          console.warn(`[farmAudio] animal sample missing: ${key}`, err);
        }
      })
    );

    try {
      const res = await fetch(new URL('voices/cast.json?v=4', AUDIO_BASE));
      if (res.ok) voiceCast = await res.json();
    } catch (err) {
      console.warn('[farmAudio] Voice cast unavailable', err);
    }

    eventNodes = buildSoftEventBed(ac, eventGain);
    const t0 = ac.currentTime + 8 + Math.random() * 12;
    nextAnimalAt = {
      chicken: t0 + Math.random() * 20,
      cow: t0 + 10 + Math.random() * 30,
      goat: t0 + 6 + Math.random() * 25,
      sheep: t0 + 5 + Math.random() * 18,
      duck: t0 + 4 + Math.random() * 18,
    };
    loaded = true;
    return true;
  })().catch((err) => {
    console.warn('[farmAudio] sample load failed', err);
    loadPromise = null;
    loaded = false;
    return false;
  });
  return loadPromise;
}

function buildSoftEventBed(ac, dest) {
  // Tiny soft overlays for farm activities.
  const makeSoftOsc = (freq) => {
    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const g = ac.createGain();
    g.gain.value = 0.0001;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 500;
    osc.connect(lp);
    lp.connect(g);
    g.connect(dest);
    osc.start();
    return g;
  };

  return {
    barnGain: makeSoftOsc(90),
    cardsGain: makeSoftOsc(660),
    cardsLfoDepth: (() => {
      const g = ac.createGain();
      g.gain.value = 0.0001;
      return g;
    })(),
    cocoaGain: makeSoftOsc(120),
  };
}

function ensureCtx() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.0001;
  master.connect(ctx.destination);
  return ctx;
}

/**
 * Mix recipe — very mellow sample levels.
 * Winter night = soft chilly wind only (no cricket loop).
 */
function sampleTargets(lighting, weather, season) {
  const night = lighting === 'moonlit';
  const golden = lighting === 'golden';
  const winter = season === 'winter';

  let rain = 0;
  let forest = night ? 0.015 : golden ? 0.1 : 0.14;
  // Crickets only on mild nights — never winter.
  let nightL = night && !winter ? 0.1 : golden && !winter ? 0.02 : 0;
  let river = night ? 0.035 : golden ? 0.06 : 0.07;
  let wind = night ? 0.04 : 0.015;

  if (winter) {
    forest *= 0.25;
    nightL = 0; // no summer insects in the cold
    river *= 0.28;
    // Soft chilly wind is the winter night bed.
    wind = night ? 0.12 : golden ? 0.06 : 0.04;
  } else if (season === 'spring') {
    forest *= 1.05;
    river *= 1.02;
  } else if (season === 'autumn' || season === 'fall') {
    forest *= 0.8;
    wind += night ? 0.035 : 0.02;
    if (night) nightL *= 0.45; // quieter insects in autumn
  }

  switch (weather) {
    case 'rain':
      rain = 0.22;
      forest *= 0.1;
      nightL *= 0.15;
      river = 0.045;
      wind = winter ? 0.05 : 0.03;
      break;
    case 'storm':
      rain = 0.28;
      forest = 0.01;
      nightL = 0;
      river = 0.03;
      wind = 0.1;
      break;
    case 'snow':
      rain = 0;
      forest *= 0.12;
      nightL = 0;
      river *= 0.2;
      wind = night ? 0.11 : 0.07;
      break;
    case 'blizzard':
      rain = 0.02;
      forest = 0;
      nightL = 0;
      river = 0.01;
      wind = 0.14;
      break;
    case 'blossoms':
      forest *= 1.08;
      river *= 1.02;
      break;
    default:
      break;
  }

  return { rain, forest, night: nightL, river, wind };
}

export async function unlockFarmAudio() {
  const ac = ensureCtx();
  if (!ac) return false;
  if (ac.state === 'suspended') {
    try {
      await ac.resume();
    } catch {
      return false;
    }
  }
  const ok = await ensureLoaded(ac);
  started = Boolean(ok);
  if (started && master) {
    ramp(master.gain, masterLevel(true), ac.currentTime, 0.45);
  }
  return started;
}

export function isFarmAudioMuted() {
  return muted;
}

export function setFarmAudioMuted(next) {
  muted = Boolean(next);
  writeMuted(muted);
  if (master && ctx) {
    ramp(master.gain, masterLevel(true), ctx.currentTime, 0.35);
  }
  return muted;
}

export function getFarmAudioVolume() {
  return userVolume;
}

export function setFarmAudioVolume(next) {
  const v = Number(next);
  userVolume = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.62;
  writeVolume(userVolume);
  if (master && ctx && started) {
    ramp(master.gain, masterLevel(true), ctx.currentTime, 0.12);
  }
  return userVolume;
}

export function toggleFarmAudioMuted() {
  return setFarmAudioMuted(!muted);
}

/**
 * Simlish-ish phoneme recipes aimed at Sims 4 chat energy:
 * breathy vowels, aspirated pops, nasal hums, short CV / CVC “words”.
 * (Real Simlish is acted — this is the closest WebAudio can get.)
 */
const SIM_VOWELS = {
  a: { f1: 750, f2: 1200, f3: 2500 },
  e: { f1: 500, f2: 1900, f3: 2600 },
  i: { f1: 300, f2: 2300, f3: 3000 },
  o: { f1: 480, f2: 900, f3: 2400 },
  u: { f1: 320, f2: 700, f3: 2300 },
  uh: { f1: 550, f2: 1100, f3: 2500 },
  oo: { f1: 350, f2: 750, f3: 2300 },
  ay: { f1: 550, f2: 1800, f3: 2700 },
};

// Mini “lexicon” chunks — sul / noo / dag / wabba energy without real IP.
const SIM_WORDS = [
  ['s', 'ul'],
  ['s', 'ul'],
  ['n', 'oo'],
  ['b', 'oo'],
  ['d', 'ag'],
  ['w', 'a', 'ba'],
  ['ch', 'um'],
  ['v', 'o'],
  ['m', 'ir'],
  ['l', 'ur', 'v'],
  ['n', 'ee', 'b'],
  ['sh', 'oo'],
  ['t', 'ay'],
  ['k', 'eh'],
  ['b', 'uh'],
  ['d', 'oo'],
  ['h', 'ah'],
  ['y', 'ah'],
];

const SIM_PHONEME = {
  s: { kind: 'fric', f: 5200, q: 0.7, dur: 0.045, amp: 0.35 },
  sh: { kind: 'fric', f: 3400, q: 0.9, dur: 0.055, amp: 0.32 },
  ch: { kind: 'affric', f: 2800, q: 1.1, dur: 0.05, amp: 0.38 },
  t: { kind: 'asp', f: 4200, q: 1.0, dur: 0.032, amp: 0.4 },
  k: { kind: 'asp', f: 1800, q: 1.2, dur: 0.034, amp: 0.38 },
  p: { kind: 'asp', f: 900, q: 1.0, dur: 0.03, amp: 0.36 },
  d: { kind: 'voiceStop', f: 400, q: 1.4, dur: 0.028, amp: 0.3 },
  b: { kind: 'voiceStop', f: 280, q: 1.5, dur: 0.03, amp: 0.32 },
  g: { kind: 'voiceStop', f: 220, q: 1.3, dur: 0.03, amp: 0.3 },
  m: { kind: 'nasal', f: 280, q: 2.2, dur: 0.055, amp: 0.42 },
  n: { kind: 'nasal', f: 320, q: 2.0, dur: 0.05, amp: 0.4 },
  l: { kind: 'liq', f: 650, q: 1.6, dur: 0.045, amp: 0.34 },
  r: { kind: 'liq', f: 900, q: 1.4, dur: 0.045, amp: 0.32 },
  w: { kind: 'glide', f: 500, q: 1.2, dur: 0.04, amp: 0.3 },
  y: { kind: 'glide', f: 1800, q: 1.2, dur: 0.038, amp: 0.3 },
  h: { kind: 'fric', f: 1600, q: 0.6, dur: 0.04, amp: 0.22 },
  ul: { kind: 'vowel', v: 'uh', glide: 'oo' },
  oo: { kind: 'vowel', v: 'oo' },
  a: { kind: 'vowel', v: 'a' },
  ba: { kind: 'vowel', v: 'a' },
  ag: { kind: 'vowel', v: 'a' },
  um: { kind: 'vowel', v: 'uh' },
  o: { kind: 'vowel', v: 'o' },
  ir: { kind: 'vowel', v: 'e' },
  ur: { kind: 'vowel', v: 'uh' },
  v: { kind: 'fric', f: 1400, q: 1.0, dur: 0.04, amp: 0.28 },
  ee: { kind: 'vowel', v: 'i' },
  eh: { kind: 'vowel', v: 'e' },
  ay: { kind: 'vowel', v: 'ay' },
  uh: { kind: 'vowel', v: 'uh' },
  ah: { kind: 'vowel', v: 'a' },
  yah: { kind: 'vowel', v: 'a' },
  mir: { kind: 'vowel', v: 'e' },
  lur: { kind: 'vowel', v: 'uh' },
  neeb: { kind: 'vowel', v: 'i' },
  boo: { kind: 'vowel', v: 'oo' },
  dag: { kind: 'vowel', v: 'a' },
  chum: { kind: 'vowel', v: 'uh' },
  vo: { kind: 'vowel', v: 'o' },
  tay: { kind: 'vowel', v: 'ay' },
  keh: { kind: 'vowel', v: 'e' },
  buh: { kind: 'vowel', v: 'uh' },
  doo: { kind: 'vowel', v: 'oo' },
  hah: { kind: 'vowel', v: 'a' },
};

let breathNoiseBuf = null;
function ensureBreathNoise(ac) {
  if (breathNoiseBuf) return breathNoiseBuf;
  const len = Math.floor(ac.sampleRate * 0.25);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const data = buf.getChannelData(0);
  let a = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    a = a * 0.88 + w * 0.12;
    data[i] = a;
  }
  breathNoiseBuf = buf;
  return buf;
}

function playSimConsonant(ac, dest, noise, spec, when, amp, breathAmt) {
  const dur = spec.dur * (0.9 + Math.random() * 0.25);
  const peak = Math.max(0.0002, amp * spec.amp * (0.7 + breathAmt * 0.5));
  const src = ac.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = 0.9 + Math.random() * 0.8;
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = spec.f * (0.92 + Math.random() * 0.16);
  bp.Q.value = spec.q;
  const g = ac.createGain();
  src.connect(bp);
  bp.connect(g);
  g.connect(dest);
  g.gain.setValueAtTime(0.0001, when);
  if (spec.kind === 'asp' || spec.kind === 'affric') {
    // Burst then breathy aspiration — classic Sims plosive feel.
    g.gain.linearRampToValueAtTime(peak, when + 0.004);
    g.gain.linearRampToValueAtTime(peak * 0.35, when + dur * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  } else {
    g.gain.linearRampToValueAtTime(peak, when + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  }
  src.start(when);
  src.stop(when + dur + 0.02);
  return dur;
}

function playSimVowel(ac, dest, noise, vKey, when, f0, endF0, dur, amp, formantBias, breathAmt, nasal) {
  const vow = SIM_VOWELS[vKey] || SIM_VOWELS.uh;
  const peak = Math.max(0.0002, amp);

  // Breathy human source: soft sine fundamental + quiet filtered noise (not buzzy saw).
  const fund = ac.createOscillator();
  fund.type = 'sine';
  fund.frequency.setValueAtTime(f0, when);
  fund.frequency.exponentialRampToValueAtTime(Math.max(90, endF0), when + dur);

  const body = ac.createOscillator();
  body.type = 'triangle';
  body.frequency.setValueAtTime(f0, when);
  body.frequency.exponentialRampToValueAtTime(Math.max(90, endF0), when + dur);

  const breath = ac.createBufferSource();
  breath.buffer = noise;
  breath.playbackRate.value = 0.85 + Math.random() * 0.3;

  const f1 = ac.createBiquadFilter();
  f1.type = 'bandpass';
  f1.frequency.value = vow.f1 * formantBias;
  f1.Q.value = 5.5 + nasal * 1.5;
  const f2 = ac.createBiquadFilter();
  f2.type = 'bandpass';
  f2.frequency.value = vow.f2 * formantBias;
  f2.Q.value = 6.2 + nasal;
  const f3 = ac.createBiquadFilter();
  f3.type = 'bandpass';
  f3.frequency.value = vow.f3 * (0.95 + formantBias * 0.05);
  f3.Q.value = 4.5;

  const gFund = ac.createGain();
  gFund.gain.value = 0.55;
  const gBody = ac.createGain();
  gBody.gain.value = 0.28;
  const gBreath = ac.createGain();
  gBreath.gain.value = 0.12 + breathAmt * 0.28;

  const breathBp = ac.createBiquadFilter();
  breathBp.type = 'bandpass';
  breathBp.frequency.value = 1800 + nasal * 600;
  breathBp.Q.value = 0.8;

  const mix = ac.createGain();
  mix.gain.value = 1;
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2400 + formantBias * 500;
  lp.Q.value = 0.55;
  const env = ac.createGain();
  env.gain.value = 0.0001;

  fund.connect(gFund);
  body.connect(f1);
  body.connect(f2);
  body.connect(f3);
  f1.connect(mix);
  f2.connect(mix);
  f3.connect(mix);
  gFund.connect(mix);
  breath.connect(breathBp);
  breathBp.connect(gBreath);
  gBreath.connect(mix);
  mix.connect(lp);
  lp.connect(env);
  env.connect(dest);

  // Soft attack / longer release — more “acted” than digital beeps.
  env.gain.setValueAtTime(0.0001, when);
  env.gain.linearRampToValueAtTime(peak, when + Math.min(0.045, dur * 0.22));
  env.gain.linearRampToValueAtTime(peak * 0.78, when + dur * 0.55);
  env.gain.exponentialRampToValueAtTime(0.0001, when + dur);

  fund.start(when);
  body.start(when);
  breath.start(when);
  fund.stop(when + dur + 0.03);
  body.stop(when + dur + 0.03);
  breath.stop(when + dur + 0.03);
  return dur;
}

// Fetch only farmers present on this parcel. Never substitute another speaker.
function prepareVoice(ac, cast) {
  if (!voiceCast[cast] || banks.has(cast)) return;
  banks.set(cast, null);
  decodeUrl(ac, new URL(`voices/${cast}.wav?v=4`, AUDIO_BASE).href)
    .then(buffer => banks.set(cast, buffer))
    .catch(err => {
      banks.set(cast, false);
      console.warn(`[farmAudio] Missing voice: ${cast}`, err);
    });
}

function positionVoice(line, who, now, initial = false) {
  const presence = who?.presence ?? 0;
  const set = (param, value) => initial
    ? param.setValueAtTime(value, now)
    : param.setTargetAtTime(value, now, 0.09);
  // Keep a little distance even when the camera is following the speaker.
  set(line.distance.gain, presence * (1 - 0.16 * presence));
  const brightness = VOICE_TUNING[who?.cast || line.cast]?.brightness || 1;
  set(line.lp.frequency, (1250 + 1850 * presence) * brightness);
  if (line.pan) set(line.pan.pan, who?.pan ?? 0);
}

/**
 * Per-cast playback tuning. Milo's bank uses Kokoro's am_fenrir preset, which
 * reads noticeably older and deeper than the other men; lift his pitch (and
 * tempo/formants a touch) so he sounds like a younger farmer.
 */
const VOICE_TUNING = {
  milo: { cents: 270, rate: 1.05, brightness: 1.22 },
};

/** Pitch the phrase without speeding it up: questions rise, hellos lilt, petting sings. */
function applyPhraseInflection(src, when, dur, index, mood, opts = {}) {
  const r = src.playbackRate;
  const d = src.detune;
  const end = when + Math.max(0.08, dur);
  const lift = opts.pitchCents || 0;
  r.setValueAtTime(opts.rate || 1, when);
  d.setValueAtTime(lift, when);
  if (opts.joyful) {
    d.setValueAtTime(lift + 140, when);
    d.linearRampToValueAtTime(lift + 280, when + dur * 0.26);
    d.linearRampToValueAtTime(lift + 190, when + dur * 0.55);
    d.linearRampToValueAtTime(lift + 340, end);
    return;
  }
  if (index === 14) {
    d.setValueAtTime(lift + 30, when);
    d.linearRampToValueAtTime(lift - 70, when + dur * 0.42);
    d.linearRampToValueAtTime(lift - 20, end);
  } else if (index >= 6 && index <= 7) {
    // Hold the line, then lift the last syllable so the question actually asks.
    d.setValueAtTime(lift - 24, when);
    d.linearRampToValueAtTime(lift - 8, when + dur * 0.36);
    d.linearRampToValueAtTime(lift + 1040, when + dur * 0.70);
    d.linearRampToValueAtTime(lift + 1100, end);
  } else if (index <= 3) {
    const bounce = mood === 'bright' ? 180 : 150;
    d.setValueAtTime(lift + 20, when);
    d.linearRampToValueAtTime(lift + bounce, when + dur * 0.32);
    d.linearRampToValueAtTime(lift + (mood === 'bright' ? 280 : 240), end);
  } else if (index <= 5) {
    d.setValueAtTime(lift, when);
    d.linearRampToValueAtTime(lift + 90, when + dur * 0.36);
    d.linearRampToValueAtTime(lift + 160, end);
  } else if (index >= 10 && index <= 11) {
    d.setValueAtTime(lift + 10, when);
    d.linearRampToValueAtTime(lift + 80, when + dur * 0.36);
    d.linearRampToValueAtTime(lift + 36, end);
  } else if (mood === 'soft') {
    d.setValueAtTime(lift, when);
    d.linearRampToValueAtTime(lift - 36, end);
  } else {
    const liftAmt = mood === 'bright' ? 48 : 28;
    d.setValueAtTime(lift - 8, when);
    d.linearRampToValueAtTime(lift + liftAmt, when + dur * 0.4);
    d.linearRampToValueAtTime(lift - 12, end);
  }
}

function playGibberishFromSamples(ac, voice, amp, index, opts = {}) {
  const buffer = banks.get(voice.cast);
  const take = voiceCast[voice.cast]?.takes[index];
  if (!buffer || !take) return null;
  // Manifest offsets are in original PCM frames, even after browser resampling.
  const [offset, frames] = take;
  const when = ac.currentTime + 0.015;
  const dur = frames / 24000;
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const tuning = VOICE_TUNING[voice.cast] || {};
  applyPhraseInflection(src, when, dur, index, voice.mood, {
    ...opts, pitchCents: tuning.cents || 0, rate: tuning.rate || 1,
  });
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 0.55;
  const hp = ac.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 90;
  const g = ac.createGain();
  src.connect(hp);
  hp.connect(lp);
  lp.connect(g);
  const distance = ac.createGain();
  const pan = ac.createStereoPanner?.();
  g.connect(distance);
  if (pan) {
    distance.connect(pan);
    pan.connect(voiceGain);
  } else distance.connect(voiceGain);
  const line = { key: voice.key, cast: voice.cast, distance, lp, pan };
  positionVoice(line, voice, ac.currentTime, true);
  if (opts.joyful) lp.frequency.value = Math.min(3600, lp.frequency.value * 1.16);
  activeVoice = line;
  src.onended = () => { if (activeVoice === line) activeVoice = null; };
  const peak = Math.max(0.0002, amp);
  // A touch more dynamic so soft starts and stressed peaks read as acted speech.
  const attack = Math.min(0.05, dur * 0.18);
  const swell = opts.joyful ? 1.16 : index <= 3 || (index >= 10 && index <= 11) || index === 14 ? 1.08 : 1.0;
  g.gain.setValueAtTime(0.0001, when);
  g.gain.linearRampToValueAtTime(peak * swell, when + attack);
  g.gain.linearRampToValueAtTime(peak, when + Math.min(dur * 0.55, attack + 0.12));
  g.gain.setValueAtTime(peak * (voice.mood === 'soft' ? 0.92 : 1), when + dur - Math.min(0.05, dur / 2));
  g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  src.start(when, offset / 24000, dur);
  return when + dur;
}

/** Procedural fallback when no voice samples are installed. */
function playSynthGibberish(ac, pitchOrVoice = 220, amp = 0.05, syllableCount = 0) {
  if (!voiceGain) return;
  const voice = typeof pitchOrVoice === 'object' && pitchOrVoice ? pitchOrVoice : { pitch: pitchOrVoice };
  const pitch = Number.isFinite(voice.pitch) ? voice.pitch : 220;
  const formantBias = Number.isFinite(voice.formant) ? voice.formant : 1;
  const rate = Number.isFinite(voice.rate) ? voice.rate : 1;
  const breathAmt = Number.isFinite(voice.breath) ? voice.breath : 0.35;
  const nasal = Number.isFinite(voice.nasal) ? voice.nasal : 0.35;

  const targetSyl = syllableCount > 0 ? syllableCount : 4 + Math.floor(Math.random() * 4);
  const words = [];
  let syl = 0;
  while (syl < targetSyl) {
    const w = SIM_WORDS[Math.floor(Math.random() * SIM_WORDS.length)];
    words.push(w);
    syl += w.length;
  }

  // Phrase contour: statement (fall) or curious (rise) — big Sims emotion cue.
  const rising = Math.random() < 0.4;
  const startMul = rising ? 0.9 : 1.08;
  const endMul = rising ? 1.42 : 0.82;

  let t = ac.currentTime + 0.02;
  const noise = ensureBreathNoise(ac);
  let unit = 0;
  const totalUnits = Math.max(1, words.reduce((n, w) => n + w.length, 0));

  for (let wi = 0; wi < words.length; wi++) {
    const word = words[wi];
    for (let si = 0; si < word.length; si++) {
      const token = word[si];
      const progress = unit / totalUnits;
      const contour = startMul + (endMul - startMul) * progress;
      const stressed = si === word.length - 1;
      const f0 = Math.max(110, pitch * contour * (stressed ? 1.1 : 0.93) * (0.96 + Math.random() * 0.08));
      const endF0 = f0 * (rising && wi === words.length - 1 && stressed ? 1.2 : stressed ? 0.9 : 0.97);
      const baseDur = (stressed ? 0.14 : 0.085) / rate;
      const peak = Math.max(0.0002, amp * (stressed ? 1.14 : 0.78) * (0.82 + Math.random() * 0.3));

      let phon = SIM_PHONEME[token];
      if (!phon) {
        // Fallback: treat unknown token as vowel-ish uh.
        phon = token.length <= 2 && SIM_VOWELS[token]
          ? { kind: 'vowel', v: token }
          : { kind: 'vowel', v: 'uh' };
      }

      if (phon.kind === 'vowel') {
        const vKey = phon.glide && Math.random() < 0.55 ? phon.glide : phon.v;
        const dur = baseDur * (0.95 + Math.random() * 0.25);
        playSimVowel(ac, voiceGain, noise, vKey, t, f0, endF0, dur, peak, formantBias, breathAmt, nasal);
        // Optional diphthong second half.
        if (phon.glide && vKey !== phon.glide && Math.random() < 0.5) {
          const d2 = dur * 0.45;
          playSimVowel(
            ac,
            voiceGain,
            noise,
            phon.glide,
            t + dur * 0.4,
            endF0,
            endF0 * (rising ? 1.05 : 0.95),
            d2,
            peak * 0.85,
            formantBias,
            breathAmt,
            nasal
          );
        }
        t += dur * 0.82;
      } else {
        const cDur = playSimConsonant(ac, voiceGain, noise, phon, t, peak, breathAmt);
        t += cDur * 0.9;
        // Most consonants lead a quick vowel nucleus so it stays speechy.
        if (si === word.length - 1 || SIM_PHONEME[word[si + 1]]?.kind !== 'vowel') {
          const vDur = baseDur * 0.7;
          playSimVowel(ac, voiceGain, noise, 'uh', t, f0, endF0, vDur, peak * 0.9, formantBias, breathAmt, nasal);
          t += vDur * 0.8;
        }
      }
      unit += 1;
    }
    // Tiny word gap — Sims chat is choppy, not a continuous drone.
    t += (0.04 + Math.random() * 0.05) / rate;
  }
  return t;
}

function playGibberish(ac, voice, amp, index, opts = {}) {
  const tuning = VOICE_TUNING[voice.cast];
  const lifted = tuning
    ? { ...voice, pitch: (voice.pitch || 135) * Math.pow(2, tuning.cents / 1200) * tuning.rate }
    : voice;
  return playGibberishFromSamples(ac, voice, amp, index, opts)
    ?? playSynthGibberish(ac, lifted, amp * voice.presence, 4);
}

function playSkateScrape(ac, amp) {
  if (!scrapeBuffer || !eventGain) return;
  const now = ac.currentTime;
  const peak = Math.max(0.0002, amp);

  // Main blade scrape — mid metallic edge on ice (not a wind whoosh).
  const blade = ac.createBufferSource();
  blade.buffer = scrapeBuffer;
  blade.playbackRate.value = 0.92 + Math.random() * 0.12;
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 2100 + Math.random() * 700;
  bp.Q.value = 1.35;
  const hp = ac.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 900;
  const gBlade = ac.createGain();
  blade.connect(hp);
  hp.connect(bp);
  bp.connect(gBlade);
  gBlade.connect(eventGain);
  gBlade.gain.setValueAtTime(0.0001, now);
  gBlade.gain.linearRampToValueAtTime(peak, now + 0.04);
  gBlade.gain.linearRampToValueAtTime(peak * 0.45, now + 0.2);
  gBlade.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
  blade.start(now);
  blade.stop(now + 0.4);

  // Thin ice sparkle on the trailing edge only.
  const sparkle = ac.createBufferSource();
  sparkle.buffer = scrapeBuffer;
  sparkle.playbackRate.value = 1.35 + Math.random() * 0.15;
  const bp2 = ac.createBiquadFilter();
  bp2.type = 'bandpass';
  bp2.frequency.value = 4800 + Math.random() * 900;
  bp2.Q.value = 1.1;
  const gSpark = ac.createGain();
  sparkle.connect(bp2);
  bp2.connect(gSpark);
  gSpark.connect(eventGain);
  gSpark.gain.setValueAtTime(0.0001, now + 0.05);
  gSpark.gain.linearRampToValueAtTime(peak * 0.28, now + 0.1);
  gSpark.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
  sparkle.start(now + 0.05);
  sparkle.stop(now + 0.34);
}

function tickFootsteps(ac, walkers, winter) {
  for (const key of strides.keys()) {
    if (!walkers.some(w => w.key === key)) strides.delete(key);
  }
  // The walking pose settles onto a foot at each zero crossing of sin(walkCycle).
  let hit = null;
  const crossing = walkers.some(w => w.watched && w.bridge);
  for (const walker of walkers) {
    const previous = strides.get(walker.key);
    const step = Math.floor(walker.phase / Math.PI);
    if (previous && previous.step === step) continue;
    strides.set(walker.key, { step, x: walker.x, y: walker.y });
    // A nearby grass step must not take the shared cooldown during a crossing.
    if (crossing && !walker.watched) continue;
    if (!previous || previous.step + 1 !== step) continue;
    const travel = Math.hypot(walker.x - previous.x, walker.y - previous.y);
    if (travel < 0.04 || travel > 2) continue;
    if (!hit || walker.amount > hit.amount) hit = walker;
  }
  const now = ac.currentTime;
  if (!hit || now < nextFootfallAt) return;
  const surface = hit.bridge ? 'bridge' : winter ? 'snow' : 'ground';
  const takes = footfalls[surface];
  const side = strides.get(hit.key).step & 1;
  const buffer = takes[side + (Math.random() < 0.5 ? 0 : 2)] || takes[side];
  if (!buffer) return;
  nextFootfallAt = now + 0.19;
  const src = ac.createBufferSource();
  src.buffer = buffer;
  // A lower, rounder tap on timber; a brighter clink on stone.
  const rate = hit.bridge === 'bridge_timber' ? 0.88 : hit.bridge ? 1.04 : 1;
  src.playbackRate.value = rate - 0.04 + Math.random() * 0.08;
  const gain = ac.createGain();
  gain.gain.value = 0.029 * (surface === 'snow' ? 0.81 : 1) * hit.amount * (0.85 + Math.random() * 0.15);
  if (hit.bridge === 'bridge_stone') {
    // Emphasize the heel impact and trim the softer scuff at the end.
    const tap = ac.createBiquadFilter();
    tap.type = 'peaking';
    tap.frequency.value = 2600;
    tap.Q.value = 1.2;
    tap.gain.value = 5;
    src.connect(tap);
    tap.connect(gain);
    gain.gain.setValueAtTime(gain.gain.value, now + 0.1);
    gain.gain.linearRampToValueAtTime(0, now + 0.22);
  } else src.connect(gain);
  const pan = ac.createStereoPanner?.();
  if (pan) {
    pan.pan.value = hit.pan;
    gain.connect(pan);
    pan.connect(eventGain);
  } else gain.connect(eventGain);
  src.start(now);
}

function createDanceParty(ac) {
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 0.5;
  const gain = ac.createGain();
  gain.gain.value = 0;
  filter.connect(gain);
  gain.connect(master);
  const tracks = [];
  let source = null;
  let next = 0;
  let lastDance = -Infinity;

  // Loading the playlist must not delay the ambient bed or start a party after it ends.
  for (const [i, file] of ['corncob.mp3', 'bama-country.mp3'].entries()) {
    decodeUrl(ac, new URL(file, AUDIO_BASE).href)
      .then(buffer => { tracks[i] = buffer; })
      .catch(err => console.warn(`[farmAudio] Cannot play ${file}`, err));
  }

  return (dancing, proximity, farmerListener) => {
    const now = ac.currentTime;
    if (dancing) lastDance = now;
    if (!dancing && !source) return;
    if (!source) {
      const index = tracks[next] ? next : 1 - next;
      if (!tracks[index]) return;
      const song = ac.createBufferSource();
      song.buffer = tracks[index];
      song.connect(filter);
      song.onended = () => { if (source === song) source = null; };
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(0, now);
      song.start(now);
      source = song;
      next = 1 - index;
    }
    // Keep the same song through short gaps between dance moves.
    const distant = farmerListener ? 0.009 : 0.045;
    const level = 0.75 * (distant + (0.265 - distant) * proximity);
    gain.gain.setTargetAtTime(dancing ? level : 0, now, 0.35);
    filter.frequency.setTargetAtTime(1350 + 10500 * proximity, now, 0.25);
    if (now - lastDance > 1.8) {
      source.stop();
      source = null;
    }
  };
}

function playDogBark(ac, when, amp) {
  if (!dogBuffer || !animalGain) return;
  const src = ac.createBufferSource();
  src.buffer = dogBuffer;
  src.playbackRate.value = 1.04;
  const g = ac.createGain();
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2800;
  src.connect(lp);
  lp.connect(g);
  g.connect(animalGain);
  g.gain.setValueAtTime(Math.max(0.0002, amp), when);
  src.start(when);
  src.stop(when + Math.min(1.35, dogBuffer.duration));
}

function playAnimalPeep(ac, kind, amp = 0.08) {
  const buf = animalBuffers?.[kind];
  if (!buf || !animalGain) return;
  const src = ac.createBufferSource();
  src.buffer = buf;
  // Tiny pitch variety so rare peeps don't feel identical.
  src.playbackRate.value = 0.94 + Math.random() * 0.12;
  const g = ac.createGain();
  g.gain.value = 0.0001;
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = kind === 'cow' ? 1800 : kind === 'duck' ? 3200 : 2600;
  src.connect(lp);
  lp.connect(g);
  g.connect(animalGain);
  const now = ac.currentTime;
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, amp), now + 0.04);
  g.gain.exponentialRampToValueAtTime(0.0001, now + Math.min(3.2, buf.duration * 0.92));
  src.start(now);
  src.stop(now + buf.duration + 0.05);
}

/**
 * @param {{ weather?: string, lighting?: string, season?: string, zoom?: number, dt?: number, active?: boolean, dance?: number, barnCheck?: number, cards?: number, cocoa?: number, campfire?: number, animals?: { chicken?: number, cow?: number, goat?: number, sheep?: number, duck?: number } }} opts
 */
export function tickFarmAudio(opts = {}) {
  const ac = ensureCtx();
  if (!ac) return;

  // Kick off sample load once unlocked / first tick after gesture
  if (!loaded && ac.state === 'running') {
    ensureLoaded(ac);
  }
  if (!loaded || !layers) return;

  const active = opts.active !== false;
  const weather = opts.weather || 'clear';
  const lighting = opts.lighting || 'day';
  const season = opts.season || 'summer';
  const zoom = Number.isFinite(opts.zoom) ? opts.zoom : 1;
  const dt = Number.isFinite(opts.dt) ? opts.dt : 1 / 60;

  const zoomLift = Math.max(0, Math.min(1.25, (zoom - 1) * 0.72));
  const eventZoom = 0.55 + zoomLift * 0.35;
  const natureZoom = 0.94 + zoomLift * 0.08;

  smooth.barn = easeToward(smooth.barn, Math.min(1, Math.max(0, opts.barnCheck || 0) / 2), dt, 1.6);
  smooth.cards = easeToward(smooth.cards, Math.min(1, Math.max(0, opts.cards || 0) / 2), dt, 1.6);
  smooth.cocoa = easeToward(smooth.cocoa, Math.min(1, Math.max(0, opts.cocoa || 0) / 2.5), dt, 1.6);
  smooth.fire = easeToward(
    smooth.fire,
    Math.min(1, Math.max(0, opts.campfire || 0) / 2 + Math.max(0, opts.cocoa || 0) * 0.12),
    dt,
    1.5
  );
  // Fade out quickly when leaving the farm view.
  smooth.bed = easeToward(smooth.bed, active && !muted ? 1 : 0, dt, active ? 1.1 : 2.4);

  if (ac.state === 'running') started = true;

  const now = ac.currentTime;
  ramp(master.gain, masterLevel(active), now, active ? 0.55 : 0.35);
  ramp(natureGain.gain, 0.92 * smooth.bed * natureZoom, now, 0.7);

  const t = sampleTargets(lighting, weather, season);
  const bed = smooth.bed;
  ramp(layers.rain.gain.gain, t.rain * bed, now, 1.2);
  ramp(layers.forest.gain.gain, t.forest * bed, now, 1.2);
  ramp(layers.night.gain.gain, t.night * bed, now, 1.2);
  ramp(layers.river.gain.gain, t.river * bed, now, 1.2);
  ramp(layers.wind.gain.gain, t.wind * bed, now, 1.2);
  ramp(layers.campfire.gain.gain, Math.max(0.0001, smooth.fire * 0.14 * eventZoom), now, 0.85);

  const near = opts.near || {};
  tickFootsteps(ac, started && !muted && active && bed > 0.3 ? near.walkers || [] : [], season === 'winter');
  const voices = opts.voices || [];
  for (const voice of voices) prepareVoice(ac, voice.cast);
  if (activeVoice) positionVoice(activeVoice, voices.find(v => v.key === activeVoice.key), now);
  const ready = voices.filter(v => banks.get(v.cast) !== null);
  const skateAmt = Math.max(0, Math.min(1, near.skate || 0));
  const dancing = started && !muted && active && (opts.dance > 0 || near.dance > 0);
  if (dancing && !danceParty) danceParty = createDanceParty(ac);
  const danceFocus = near.farmerListener ? 1 : 0.65 + zoomLift * 0.35;
  danceParty?.(dancing, Math.min(1, (near.dance || 0) * danceFocus), near.farmerListener);
  if (started && !muted && active && bed > 0.3) {
    for (const who of voices) {
      if (who.presence <= 0.05 || !dialogue.noteMisstep(who, now) || !squishBuffer) continue;
      const squish = ac.createBufferSource();
      squish.buffer = squishBuffer;
      squish.playbackRate.value = 0.94 + Math.random() * 0.12;
      const gain = ac.createGain();
      gain.gain.value = 0.105 * who.presence;
      squish.connect(gain);
      const pan = ac.createStereoPanner?.();
      if (pan) {
        pan.pan.value = who.pan;
        gain.connect(pan);
        pan.connect(eventGain);
      } else gain.connect(eventGain);
      squish.start(now);
    }
    if (near.gate > 0 && gateBuffer) {
      const swing = ac.createBufferSource();
      swing.buffer = gateBuffer;
      swing.playbackRate.value = 0.97 + Math.random() * 0.06;
      const gain = ac.createGain();
      gain.gain.value = 0.045 * near.gate;
      swing.connect(gain);
      gain.connect(eventGain);
      swing.start(now);
    }
    if (skateAmt > 0.08 && now >= nextSkateAt) {
      playSkateScrape(ac, 0.068 * skateAmt);
      // Slower carve cadence — one blade stroke at a time.
      nextSkateAt = now + 0.62 + Math.random() * 0.28;
    }
    const pet = near.pet;
    const owner = pet && ready.find(v => v.key === pet.speaker);
    if (owner && pet.dog && pet.amount > 0.35 && pet.key && pet.key !== lastPetKey && now >= nextVoiceAt) {
      lastPetKey = pet.key;
      const phraseEnd = playGibberish(ac, { ...owner, mood: 'bright' }, 0.18 * pet.amount, dialogue.petTake(owner), { joyful: true });
      nextVoiceAt = phraseEnd + 0.65;
      playDogBark(ac, phraseEnd + 0.08, 0.22 * pet.amount);
    } else if (!pet?.key) {
      lastPetKey = '';
    }
  }

  if (started && !muted && active && bed > 0.2 && voiceGain) {
    const turn = dialogue.next(ready, now, nextVoiceAt);
    if (turn) {
      const { who, index, pause } = turn;
      const volume = turn.reply ? 0.18 : who.greeting ? 0.24 : who.hangout ? 0.20 : 0.18;
      const speaker = turn.reply ? { ...who, mood: 'soft' } : who;
      const end = playGibberish(ac, speaker, volume * (!turn.reply && who.mood === 'soft' ? 0.8 : 1), index);
      nextVoiceAt = end + 0.22;
      dialogue.pauseUntil(end + pause);
    }
  }

  // Rare soft animal peeps — only for animals actually on this farm.
  if (started && !muted && active && bed > 0.45 && animalBuffers) {
    const animals = opts.animals || {};
    const night = lighting === 'moonlit';
    const winter = season === 'winter';
    const stormy = weather === 'storm' || weather === 'blizzard';
    const kinds = [
      {
        id: 'chicken',
        count: animals.chicken || 0,
        // Hens settle at night / in hard weather.
        gap: (night ? 70 : 48) + Math.random() * 55,
        amp: night ? 0.08 : 0.12,
        ok: !stormy,
      },
      {
        id: 'cow',
        count: animals.cow || 0,
        gap: (night ? 85 : 60) + Math.random() * 70,
        amp: night ? 0.075 : 0.12,
        ok: !stormy,
      },
      {
        id: 'goat',
        count: animals.goat || 0,
        gap: (night ? 75 : 52) + Math.random() * 60,
        amp: night ? 0.07 : 0.11,
        ok: !stormy,
      },
      {
        id: 'sheep',
        count: animals.sheep || 0,
        gap: (night ? 85 : 55) + Math.random() * 55,
        amp: night ? 0.055 : 0.09,
        ok: !stormy,
      },
      {
        id: 'duck',
        count: animals.duck || 0,
        // Soft river ducks — quieter in winter, still rare.
        gap: (winter ? 70 : 40) + Math.random() * (winter ? 70 : 50),
        amp: winter ? 0.06 : 0.1,
        ok: weather !== 'blizzard',
      },
    ];
    for (const k of kinds) {
      if (!k.ok || k.count <= 0) continue;
      if (now < (nextAnimalAt[k.id] || 0)) continue;
      const denser = Math.min(1.35, 0.85 + k.count * 0.12);
      playAnimalPeep(ac, k.id, k.amp * denser * (0.75 + bed * 0.25));
      nextAnimalAt[k.id] = now + k.gap / denser;
    }
  }

  if (eventNodes) {
    ramp(eventNodes.barnGain.gain, Math.max(0.0001, smooth.barn * 0.03 * eventZoom), now, 0.6);
    ramp(eventNodes.cardsGain.gain, Math.max(0.0001, smooth.cards * 0.016 * eventZoom), now, 0.55);
    ramp(eventNodes.cocoaGain.gain, Math.max(0.0001, smooth.cocoa * 0.024 * eventZoom), now, 0.6);
  }
}
