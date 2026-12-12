import { createRng } from './prng.js';

const schedules = new Map();

// Live and away time use the same two or three nights per year. Each night
// starts at 20:00 so a visit spanning midnight only has one identity.
export function getYearlyBanditNights(seed, year) {
  const key = `${seed}:${year}`;
  if (schedules.has(key)) return schedules.get(key);
  const rng = createRng(`${seed}:yearly-bandits:${year}`);
  const count = rng() < 0.45 ? 3 : 2;
  const segment = Math.floor(365 / count);
  const slots = Array.from({ length: count }, (_, i) => {
    const first = i * segment + 12;
    const last = Math.min(362, (i + 1) * segment - 14);
    return { daySlot: rng.int(first, last - 1), startOffsetHr: 2.2 + rng() * 5.2 };
  });
  if (schedules.size >= 256) schedules.clear();
  schedules.set(key, slots);
  return slots;
}

export function banditKey(seed, night) {
  return `${seed}:bandit:${night}`;
}
