/**
 * Deterministic PRNG with independent domain streams.
 * Deriving separate streams for terrain, zones, paths, and props ensures
 * decorative additions never disturb terrain or placement replay.
 */

export function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seedStr) {
  let state = hashSeed(String(seedStr));
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let n = Math.imul(state ^ (state >>> 15), 1 | state);
    n ^= n + Math.imul(n ^ (n >>> 7), 61 | n);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (min, max) => min + (max - min) * next();
  next.int = (min, max) => Math.floor(min + (max - min + 1) * next());
  next.pick = (arr) => arr[Math.floor(next() * arr.length)];
  next.chance = (p) => next() < p;
  next.fork = (domain) => createRng(`${seedStr}::${domain}`);
  return next;
}

export function normalizeSeed(input) {
  const cleaned = String(input || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
  return cleaned || 'WILLOW-07';
}

const PREFIXES = ['WILLOW', 'ALDER', 'CEDAR', 'ROWAN', 'CLOVER', 'HAZEL', 'FERN', 'BRAMBLE', 'LINDEN', 'MEADOW'];

export function randomSeedString(entropy = Date.now() ^ (Math.random() * 0xffffffff)) {
  const rng = createRng(`new-seed::${entropy}`);
  const word = rng.pick(PREFIXES);
  const num = String(rng.int(10, 99));
  return `${word}-${num}`;
}
