import { advanceBench } from './farmerBench.js';
import { finishSocialPair } from './farmerSocial.js';

// Absolute simulation times need rebasing; route clocks, elapsed beats and farm-day keys don't.
const DELAYS = {
  nextBenchAt: 14, nextSquareAt: 125, nextSquareJoinAt: 0, nextCraftShareAt: 38,
  nextCampfireAt: 28, nextBirthdayAt: 4, nextLoversAt: 24, nextStargazeAt: 40,
  nextIceFishAt: 9, nextSkateAt: 2, nextFishingAt: 0,
  nextBarnCheckAt: 95, nextCardGameAt: 78, nextSquareCocoaAt: 88,
  nextAnyLeisureAt: 0, nextGreetingAt: 0, nextSocialAt: 0, nextPassingHelloAt: 3,
};
const PERSONAL_CLOCKS = [
  'lastLeisureAt', 'petCooldownUntil', 'socialCooldownUntil', 'visitorGreetCooldown', 'passingHelloCooldownUntil',
];
const DETOURS = [
  'benchDetour', 'squareDetour', 'craftShareDetour', 'campfireDetour', 'birthdayDetour',
  'loversDetour', 'nightcapDetour', 'smokeDetour', 'iceFishDetour',
  'barnCheckDetour', 'cardGameDetour', 'squareCocoaDetour',
];

export function newFarmerSim(farmers, time, asleep = false) {
  const each = (value) => farmers.map(() => value);
  const sim = {
    lastTime: time, localTimes: each(time), houseBreakMult: each(null),
    barnInsideMode: each(false), barnModeCycle: each(-999),
    bedStates: farmers.map(() => asleep ? { phase: 'sleeping' } : null),
    benchRelaxCount: each(0), friendBreakDays: {}, lastLeisureAt: each(time - 999),
    socialPair: null, socialSeq: 0, socialAttempt: 0, socialCooldownUntil: each(time + (asleep ? 5 : 8)),
    visitorGreeting: null, visitorGreetSeq: 0, visitorGreetCooldown: each(time),
    passingHello: null, passingHelloSeq: 0, passingHelloAttempt: 0,
    passingHelloCooldownUntil: each(time), passingNearPairs: {},
    yielding: each(false), yieldHoldSec: each(0), heartbreakShock: each(null),
    petCuddles: each(null), petCooldownUntil: each(time + 2.5), petTargetCooldown: new Map(), cuddleSeq: 0,
    poopMad: each(null), poopDodgeToast: each(null),
    steppedPoopIds: farmers.map(() => new Set()), dodgedPoopIds: farmers.map(() => new Set()),
    cowSideChoice: farmers.map(() => new Map()), actualPos: each(null), cowLag: each(0),
    lagStuckTimer: each(0), stuckWatch: each(null), unstuckRoute: each(null),
    partyBoostUntil: 0, partyKind: null, iceHole: null, skateDetours: [], fishingTrips: [], fishingSeq: 0,
    lastVisualPatch: each(null),
    stargazeDuskKey: null, stargazeNightKey: null, nightcapNightKey: null, smokeNightKey: null,
    barnCheckNightKey: null, cardGameNightKey: null, squareCocoaNightKey: null,
  };
  for (const key of DETOURS) sim[key] = null;
  for (const [key, delay] of Object.entries(DELAYS)) sim[key] = time + delay;
  if (asleep) {
    sim.nextBenchAt = time + 6.5;
    sim.nextCraftShareAt = time + 22;
    sim.nextCampfireAt = time + 5;
  }
  return sim;
}

export function rebaseFarmerClocks(sim, delta) {
  sim.lastTime += delta;
  for (const key of Object.keys(DELAYS)) sim[key] += delta;
  for (const key of PERSONAL_CLOCKS) sim[key] = sim[key].map((t) => t + delta);
  if (sim.partyBoostUntil) sim.partyBoostUntil = Math.max(0, sim.partyBoostUntil + delta);
  for (const [id, t] of sim.petTargetCooldown) sim.petTargetCooldown.set(id, t + delta);
  if (sim.iceHole) {
    sim.iceHole.openedAtTimeSec += delta;
    sim.iceHole.expiresAtTimeSec += delta;
  }
}

// Keep each actor intact (including picks, routes, roles, timers and already-counted flags).
// Only the static bench geometry is rebuilt locally. Never share mutable arrays with a viewer.
const copy = (data) => typeof structuredClone === 'function'
  ? structuredClone(data) : JSON.parse(JSON.stringify(data));

export function farmerSnapshot(sim) {
  const { bench, ...visit } = sim.benchDetour || {};
  return copy({
    v: 1, savedAtMs: Date.now(), ...sim,
    benchDetour: bench ? visit : null,
    actualPos: sim.actualPos.map((p) => p && [Number(p[0].toFixed(3)), Number(p[1].toFixed(3))]),
    petTargetCooldown: [...sim.petTargetCooldown],
    cowSideChoice: sim.cowSideChoice.map((m) => [...m]),
    steppedPoopIds: sim.steppedPoopIds.map((s) => [...s]),
    dodgedPoopIds: sim.dodgedPoopIds.map((s) => [...s]),
  });
}

function pausedRoutes(sim) {
  const paused = new Set();
  for (const key of DETOURS) {
    const d = sim[key];
    if (!d) continue;
    for (const a of [d, d.partner, d.host, d.guest, d.actorA, d.actorB, ...(d.actors || []), ...(d.extras || [])]) {
      if (a?.farmerIdx != null && !(a.phase?.startsWith('from_') && a.dist <= 0)) paused.add(a.farmerIdx);
    }
  }
  for (const a of [...sim.skateDetours, ...sim.fishingTrips]) paused.add(a.farmerIdx);
  if (sim.socialPair && !sim.socialPair.ambulatory) {
    paused.add(sim.socialPair.idxA);
    paused.add(sim.socialPair.idxB);
  }
  if (sim.visitorGreeting) paused.add(sim.visitorGreeting.farmerIdx);
  for (let i = 0; i < sim.localTimes.length; i++) {
    if (sim.bedStates[i] || sim.petCuddles[i] || sim.heartbreakShock[i] || sim.poopMad[i] ||
        sim.unstuckRoute[i] || sim.yielding[i] || sim.cowLag[i] > 0.7) paused.add(i);
  }
  return paused;
}

/** Both reloads and live checkpoints read the same v1 state, including older partial snapshots. */
export function resumeFarmerSim(farmers, snap, bench, now, age, live = false) {
  const sourceTime = Number.isFinite(snap.lastTime) ? snap.lastTime : now - age;
  const sim = newFarmerSim(farmers, sourceTime);
  const data = copy(snap);
  const fresh = age <= 12;
  const valid = (i) => Number.isInteger(i) && i >= 0 && i < farmers.length;
  for (const key of Object.keys(sim)) {
    const value = data[key];
    if (value == null) continue;
    if (Array.isArray(sim[key]) && (!Array.isArray(value) || (sim[key].length && value.length !== farmers.length))) continue;
    sim[key] = value;
  }
  sim.petTargetCooldown = new Map(data.petTargetCooldown || []);
  sim.cowSideChoice = farmers.map((_, i) => new Map(fresh ? data.cowSideChoice?.[i] : []));
  sim.steppedPoopIds = farmers.map((_, i) => new Set(data.steppedPoopIds?.[i]));
  sim.dodgedPoopIds = farmers.map((_, i) => new Set(data.dodgedPoopIds?.[i]));
  sim.socialSeq = Math.max(sim.socialSeq, sim.socialPair?.seq || 0);
  sim.visitorGreetSeq = Math.max(sim.visitorGreetSeq, sim.visitorGreeting?.seq || 0);
  rebaseFarmerClocks(sim, now - sourceTime - age);
  sim.lastTime = now;

  if (!fresh) {
    for (const key of DETOURS) sim[key] = null;
    for (const key of ['bedStates', 'unstuckRoute', 'stuckWatch', 'heartbreakShock', 'poopMad', 'poopDodgeToast']) {
      sim[key].fill(null);
    }
    sim.skateDetours = [];
    sim.fishingTrips = [];
    sim.yielding.fill(false);
    sim.yieldHoldSec.fill(0);
    sim.socialPair = sim.visitorGreeting = sim.passingHello = null;
    sim.passingNearPairs = {};
    if (sim.iceHole) sim.iceHole.activeFisher = false;
  }
  if (age > 0.5) {
    // Old feet would pull a walker across the yard to a route already advanced by the wall clock.
    sim.actualPos.fill(null);
    sim.cowLag.fill(0);
    sim.lagStuckTimer.fill(0);
    sim.yielding.fill(false);
  }
  sim.petCuddles = sim.petCuddles.map((c) =>
    age < 10 && c?.originPos && c.standByPetPos && c.currentFarmerPos && c.petPos ? c : null
  );
  if (!valid(sim.squareDetour?.farmerIdx)) sim.squareDetour = null;
  if (age >= 8 || !valid(sim.craftShareDetour?.host?.farmerIdx)) sim.craftShareDetour = null;
  if (age >= 10 || !sim.campfireDetour?.actors) sim.campfireDetour = null;
  if (!valid(sim.birthdayDetour?.birthdayFarmerIdx)) sim.birthdayDetour = null;
  if (!valid(sim.iceFishDetour?.farmerIdx)) sim.iceFishDetour = null;
  for (const key of ['nightcapDetour', 'loversDetour']) {
    if (!valid(sim[key]?.actorA?.farmerIdx) || !valid(sim[key]?.actorB?.farmerIdx)) sim[key] = null;
  }
  if (!(sim.smokeDetour?.actors?.length >= 2)) sim.smokeDetour = null;
  if (!(sim.barnCheckDetour?.actors?.length >= 1)) sim.barnCheckDetour = null;
  if (!(sim.cardGameDetour?.actors?.length >= 2)) sim.cardGameDetour = null;
  if (!(sim.squareCocoaDetour?.actors?.length >= 2)) sim.squareCocoaDetour = null;
  const visit = sim.benchDetour;
  if (bench && valid(visit?.farmerIdx)) {
    visit.bench = bench;
    if (!valid(visit.partner?.farmerIdx)) visit.partner = null;
    visit.side ??= 'left';
    visit.seatPt ??= bench.seatLeftPt;
    if (visit.partner) {
      visit.partner.side ??= 'right';
      visit.partner.seatPt ??= bench.seatRightPt;
      visit.partner.sitDur ??= visit.sitDur;
    }
  } else sim.benchDetour = null;

  const pair = sim.socialPair;
  if (valid(pair?.idxA) && valid(pair.idxB) && pair.posA && pair.posB) pair.witnessIdxs ??= [];
  else sim.socialPair = null;
  if (!valid(sim.visitorGreeting?.farmerIdx) || !sim.visitorGreeting.pos) sim.visitorGreeting = null;
  const hello = sim.passingHello;
  if (!valid(hello?.idxA) || !valid(hello.idxB) || hello.idxA === hello.idxB) sim.passingHello = null;
  if (!sim.passingNearPairs || typeof sim.passingNearPairs !== 'object' || Array.isArray(sim.passingNearPairs)) {
    sim.passingNearPairs = {};
  }
  const paused = pausedRoutes(sim);
  for (let i = 0; i < farmers.length; i++) {
    if (!paused.has(i)) sim.localTimes[i] += age;
  }
  // Live actors will tick on this frame. A short reload instead spends the missing time
  // on the *same* beat; it doesn't re-pick a partner or run their work clock underneath.
  if (!live) {
    if (sim.socialPair) {
      sim.socialPair.timer += age;
      finishSocialPair(sim, now, pair.festive);
    }
    if (sim.visitorGreeting) {
      const hello = sim.visitorGreeting;
      hello.timer += age;
      if (hello.timer >= hello.dur) sim.visitorGreeting = null;
    }
    if (sim.passingHello) {
      sim.passingHello.timer += age;
      if (sim.passingHello.timer >= sim.passingHello.dur) sim.passingHello = null;
    }
    for (let left = age; sim.benchDetour && left > 0; left -= 0.12) {
      if (advanceBench(visit, Math.min(left, 0.12), { counts: sim.benchRelaxCount }).done) {
        sim.benchDetour = null;
        sim.nextBenchAt = now + 45;
      }
    }
  }
  return { sim, paused };
}
