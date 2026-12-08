/**
 * Nighttime Masked Burglar Random Event!
 *
 * Occasionally under cover of darkness (`nightSleep` or `lighting === 'moonlit'`),
 * a sneaky visitor dressed in all-black stealth gear with a bandit eye mask tiptoes
 * down the road toward the Farm Stand to rob it:
 *   1. `'unnoticed'`   — Nobody wakes up or sees them -> burglar robs the stand,
 *                        hoists a burlap loot sack (`💰`), and sprints away!
 *   2. `'called_out'`  — A brave farmer hears them, walks out, and calls them out
 *                        (`"📣 Hey!"`) -> burglar panics (`"😱"`) and sprints away
 *                        empty-handed (0 stolen)!
 *   3. `'farmer_fled'` — A farmer spots the masked burglar, gets spooked (`"😱"`),
 *                        and sprints back inside the cottage -> burglar chuckles
 *                        (`"😈"`), robs the stand, grabs the loot sack (`💰`),
 *                        and sprints off down the road!
 *
 * Strictly zero-teleport & 100% dry-ground (reuses `buildVillagerStandRoute` and
 * `buildDrySubRoute` from `villagers.js`).
 */

import { createRng } from '../core/prng.js';
import { resolveConnection2D } from '../catalog/assets.js';
import { buildVillagerStandRoute, buildDrySubRoute, sampleRoute } from './villagers.js?v=18';

const burglarSimCache = new WeakMap(); // parcel -> sim
const yearlyBanditCache = new Map(); // `${seed}:${farmYear}` -> [{ daySlot, startOffsetHr }]

/**
 * Returns the 2–3 rare scheduled bandit nights for a farm in a given 365-day farm year!
 * Each entry has:
 *   - `daySlot`: 0..364 night index within the year (spaced >= 55 days apart so they feel genuinely rare!)
 *   - `startOffsetHr`: hours after 20:00 when the bandit window opens (2.2..7.8 => 22:12..03:48 local farm time)
 */
export function getYearlyBanditNights(seed, farmYear) {
  const key = `${seed}:${farmYear}`;
  if (yearlyBanditCache.has(key)) return yearlyBanditCache.get(key);
  const rng = createRng(`${seed}:yearly-bandits:${farmYear}`);
  const count = rng() < 0.45 ? 3 : 2; // 2–3 rare bandit nights per 365-day year
  const slots = [];
  const seg = Math.floor(365 / count);
  for (let i = 0; i < count; i++) {
    const minD = i * seg + 12;
    const maxD = Math.min(362, (i + 1) * seg - 14);
    const daySlot = minD + Math.floor(rng() * Math.max(1, maxD - minD));
    const startOffsetHr = 2.2 + rng() * 5.2; // 22:12 .. 03:24 local farm time (deep night!)
    slots.push({ daySlot, startOffsetHr });
  }
  if (yearlyBanditCache.size > 256) yearlyBanditCache.clear();
  yearlyBanditCache.set(key, slots);
  return slots;
}

function worldDirToScreen(dx, dy) {
  const sx = 0.866 * dx - 0.5 * dy;
  const sy = 0.5 * dx + 0.866 * dy;
  const len = Math.hypot(sx, sy);
  if (len < 1e-4) return { facing: 1, screenHeading: 0 };
  return {
    facing: sx >= -0.02 ? 1 : -1,
    screenHeading: Math.atan2(sy, sx),
  };
}

function getCottageDoor(parcel) {
  const cottageObj = parcel?.objects?.find((o) => o.id === 'cottage_main') || null;
  if (cottageObj) {
    return (
      resolveConnection2D(cottageObj, 'doorway') ||
      resolveConnection2D(cottageObj, 'approach') ||
      cottageObj.position
    );
  }
  return parcel?.farmers?.[0]?.home || [0, 0];
}

function pickResponderAndOutcome(parcel, rng, options = {}) {
  const farmers = parcel?.farmers || [];
  const forcedOutcome = options.forceBurglarOutcome || null;
  if (farmers.length === 0) {
    return { farmerIdx: -1, outcome: 'unnoticed' };
  }
  const fIdx = Math.floor(rng() * farmers.length);
  if (forcedOutcome === 'unnoticed') {
    return { farmerIdx: -1, outcome: 'unnoticed' };
  }
  if (forcedOutcome === 'called_out' || forcedOutcome === 'farmer_fled') {
    return { farmerIdx: fIdx, outcome: forcedOutcome };
  }

  // Personality-weighted reaction when a farmer hears the burglar outside:
  // Brave personalities (diligent, cheerful, balanced) are much more likely to call the burglar out!
  // Laid-back / dreamy / free-spirited farmers are more likely to get spooked and dash back inside!
  const profile = options.crewProfiles?.[fIdx] || null;
  const pid = profile?.personality?.id || farmers[fIdx]?.personalityId || 'balanced';
  const braveChance =
    pid === 'diligent'
      ? 0.72
      : pid === 'cheerful'
      ? 0.62
      : pid === 'balanced'
      ? 0.56
      : pid === 'free_spirited'
      ? 0.42
      : pid === 'dreamy'
      ? 0.34
      : 0.36; // laid_back

  const wakeRoll = rng();
  // ~38% nobody wakes up / notices -> uncontested robbery!
  if (wakeRoll < 0.38) {
    return { farmerIdx: -1, outcome: 'unnoticed' };
  }
  // ~62% a farmer comes out to investigate -> calls them out OR runs back inside!
  const outcome = rng() < braveChance ? 'called_out' : 'farmer_fled';
  return { farmerIdx: fIdx, outcome };
}

function spawnBurglarEvent(parcel, route, timeSec, seq, options = {}) {
  const rng = createRng(`${parcel.seed}:burglar-ev:${seq}:${Math.floor(timeSec / 10)}`);
  const entranceRoutes =
    route.entranceRoutes && route.entranceRoutes.length > 0 ? route.entranceRoutes : [route];
  const entryIdx = Math.floor(rng() * entranceRoutes.length);
  const exitIdx =
    entranceRoutes.length > 1 && rng() < 0.45 ? (entryIdx + 1) % entranceRoutes.length : entryIdx;
  const inRoute = entranceRoutes[entryIdx];
  const outRoute = entranceRoutes[exitIdx];

  const { farmerIdx, outcome } = pickResponderAndOutcome(parcel, rng, options);
  const cottageDoor = getCottageDoor(parcel);
  let farmerRoute = null;
  let confrontDist = 0;
  let farmerStartIsCottage = true;

  if (farmerIdx >= 0 && outcome !== 'unnoticed') {
    const startPt =
      !options.nightSleep && options.farmerStartPositions?.[farmerIdx]
        ? options.farmerStartPositions[farmerIdx]
        : cottageDoor;
    farmerStartIsCottage =
      Math.hypot(startPt[0] - cottageDoor[0], startPt[1] - cottageDoor[1]) < 0.8;
    const fRoute = buildDrySubRoute(parcel, startPt, route.browsePt);
    if (fRoute && fRoute.totalDist > 0.4) {
      farmerRoute = fRoute;
      confrontDist =
        fRoute.totalDist > 3.6
          ? Math.max(0.8, fRoute.totalDist - 3.1)
          : Math.max(0.5, fRoute.totalDist * 0.55);
    }
  }

  // Fair stolen cash estimate ($14–$22) used when robbery succeeds
  const robberyAmount = 14 + Math.floor(rng() * 9);

  return {
    eventKey: `${parcel.seed}:burglar:${seq}`,
    phase: 'sneaking_in',
    dist: 0,
    phaseTimer: 0,
    inRoute,
    outRoute,
    standPos: route.standPos,
    browsePt: route.browsePt,
    browseDir: route.browseDir,
    responderFarmerIdx: farmerRoute ? farmerIdx : -1,
    responderOutcome: farmerRoute ? outcome : 'unnoticed',
    farmerRoute,
    confrontDist,
    farmerStartIsCottage,
    cottageDoor,
    farmerPhase: 'asleep', // asleep -> fade_out -> walk_out -> calling_out / startled -> celebrate / fleeing_back -> fade_in -> done
    farmerDist: 0,
    farmerTimer: 0,
    carryingLoot: false,
    robberyTriggered: false,
    foiledTriggered: false,
    robberyAmount,
  };
}

/**
 * Evaluates & advances the Nighttime Masked Burglar event for `parcel` at `timeSec`.
 * Returns `null` when no burglar is currently on the parcel.
 */
export function evaluateNightBurglar(parcel, timeSec = 0, options = {}) {
  if (!parcel) return null;
  const {
    nightSleep = false,
    lighting = 'day',
    weather = 'clear',
    worldHours = null,
    forceBurglar = false,
    forceBurglarOutcome = null,
  } = options;

  const isDark = Boolean(nightSleep || lighting === 'moonlit' || forceBurglar);
  const severeWeather = weather === 'storm' || weather === 'blizzard';
  if (!isDark || severeWeather) {
    const existing = burglarSimCache.get(parcel);
    if (existing) existing.active = null;
    return null;
  }

  const route = buildVillagerStandRoute(parcel);
  if (!route || route.totalDist < 2) return null;

  let sim = burglarSimCache.get(parcel);
  if (!sim || timeSec < sim.lastTime - 0.05 || timeSec - sim.lastTime > 600) {
    const initRng = createRng(`${parcel.seed}:burglar-init`);
    sim = {
      lastTime: timeSec,
      seq: 0,
      nextCheckAt: forceBurglar ? timeSec : timeSec + 180 + initRng() * 240,
      visitedNights: new Set(),
      active: null,
    };
    burglarSimCache.set(parcel, sim);
  }

  const dt = Math.max(0, Math.min(0.25, timeSec - sim.lastTime));
  sim.lastTime = timeSec;

  // Spawn a burglar if forced, OR on one of the farm's 2–3 rare scheduled bandit nights per 365-day year!
  if (!sim.active) {
    if (forceBurglar) {
      sim.seq++;
      sim.active = spawnBurglarEvent(parcel, route, timeSec, sim.seq, options);
    } else if (Number.isFinite(worldHours)) {
      // Shift by +4h so 20:00..23:59 and 00:00..05:59 of the same night share ONE nightIndex!
      const shifted = worldHours + 4;
      const nightIndex = Math.floor(shifted / 24);
      const farmYear = Math.floor(nightIndex / 365);
      const daySlot = ((nightIndex % 365) + 365) % 365;
      const nightOffsetHr = ((shifted % 24) + 24) % 24;
      if (!sim.visitedNights.has(nightIndex)) {
        const sched = getYearlyBanditNights(parcel.seed, farmYear);
        const hit = sched.find(
          (s) => s.daySlot === daySlot && nightOffsetHr >= s.startOffsetHr && nightOffsetHr <= s.startOffsetHr + 1.5
        );
        if (hit) {
          sim.visitedNights.add(nightIndex);
          if (sim.visitedNights.size > 16) sim.visitedNights.clear();
          sim.seq++;
          sim.active = spawnBurglarEvent(parcel, route, timeSec, sim.seq, options);
        }
      }
    } else if (timeSec >= sim.nextCheckAt) {
      // Fallback when worldHours is omitted: ultra-rare chance (~couple times a year)
      const checkRng = createRng(`${parcel.seed}:burglar-roll:${sim.seq}:${Math.floor(timeSec)}`);
      if (checkRng() < 0.008) {
        sim.seq++;
        sim.active = spawnBurglarEvent(parcel, route, timeSec, sim.seq, options);
      } else {
        sim.nextCheckAt = timeSec + 420 + checkRng() * 300;
      }
    }
  } else if (forceBurglarOutcome && sim.active.phase === 'sneaking_in' && sim.active.dist < 1.0 && sim.active.responderOutcome !== forceBurglarOutcome) {
    // Allow live switching of forced outcome right at event start
    sim.seq++;
    sim.active = spawnBurglarEvent(parcel, route, timeSec, sim.seq, options);
  }

  const ev = sim.active;
  if (!ev) return null;

  const sneakSpeed = forceBurglar ? 1.55 : 1.18;
  const fleeSpeed = 2.65; // <= 0.265m/0.1s (snappy getaway sprint, strictly zero-teleport!)
  const farmerWalkSpeed = forceBurglar ? 1.72 : 1.42;
  const farmerFleeSpeed = 2.45;

  // --- Advance Burglar Phase ---
  if (ev.phase === 'sneaking_in') {
    ev.dist = Math.min(ev.inRoute.totalDist, ev.dist + sneakSpeed * dt);
    const prog = ev.inRoute.totalDist > 0.01 ? ev.dist / ev.inRoute.totalDist : 1;
    // Wake the responding farmer once the burglar sneaks close (~55% of the way to the stand!)
    if (ev.responderFarmerIdx >= 0 && ev.farmerPhase === 'asleep' && prog >= 0.55) {
      ev.farmerPhase = ev.farmerStartIsCottage ? 'fade_out' : 'walk_out';
      ev.farmerTimer = 0;
      ev.farmerDist = 0;
    }
    if (ev.dist >= ev.inRoute.totalDist - 0.02) {
      ev.dist = ev.inRoute.totalDist;
      ev.phaseTimer = 0;
      if (ev.responderOutcome === 'unnoticed') {
        ev.phase = 'robbing';
      } else {
        ev.phase = 'peeking';
      }
    }
  } else if (ev.phase === 'peeking') {
    ev.phaseTimer += dt;
    // Safety fallback if farmer somehow took too long (> 26s)
    if (ev.phaseTimer > 26.0) {
      ev.phase = 'robbing';
      ev.phaseTimer = 0;
    }
  } else if (ev.phase === 'spotted_panic') {
    ev.phaseTimer += dt;
    if (ev.phaseTimer >= 0.85) {
      ev.phase = 'fleeing_empty';
      ev.dist = 0;
      ev.phaseTimer = 0;
      ev.foiledTriggered = true;
    }
  } else if (ev.phase === 'smirk_before_rob') {
    ev.phaseTimer += dt;
    if (ev.phaseTimer >= 0.75) {
      ev.phase = 'robbing';
      ev.phaseTimer = 0;
    }
  } else if (ev.phase === 'robbing') {
    ev.phaseTimer += dt;
    if (ev.phaseTimer >= 2.6 && !ev.robberyTriggered) {
      ev.robberyTriggered = true;
    }
    if (ev.phaseTimer >= 3.4) {
      ev.carryingLoot = true;
      ev.phase = 'fleeing_loot';
      ev.dist = 0;
      ev.phaseTimer = 0;
    }
  } else if (ev.phase === 'fleeing_empty' || ev.phase === 'fleeing_loot') {
    ev.dist = Math.min(ev.outRoute.totalDist, ev.dist + fleeSpeed * dt);
    if (ev.dist >= ev.outRoute.totalDist - 0.02) {
      ev.dist = ev.outRoute.totalDist;
      ev.phase = 'gone';
      ev.phaseTimer = 0;
    }
  }

  // --- Advance Responding Farmer Phase (100% synchronized with burglar!) ---
  if (ev.responderFarmerIdx >= 0 && ev.farmerRoute) {
    if (ev.farmerPhase === 'fade_out') {
      ev.farmerTimer += dt;
      if (ev.farmerTimer >= 0.45) {
        ev.farmerPhase = 'walk_out';
        ev.farmerTimer = 0;
      }
    } else if (ev.farmerPhase === 'walk_out') {
      ev.farmerDist = Math.min(ev.confrontDist, ev.farmerDist + farmerWalkSpeed * dt);
      if (ev.farmerDist >= ev.confrontDist - 0.02) {
        ev.farmerDist = ev.confrontDist;
        ev.farmerTimer = 0;
        if (ev.responderOutcome === 'called_out') {
          ev.farmerPhase = 'calling_out';
          if (ev.phase === 'peeking' || ev.phase === 'sneaking_in' || ev.phase === 'robbing') {
            ev.phase = 'spotted_panic';
            ev.phaseTimer = 0;
          }
        } else {
          // Scared farmer sees the masked burglar and bolts back into the cottage!
          ev.farmerPhase = 'startled';
          if (ev.phase === 'peeking') {
            ev.phase = 'smirk_before_rob';
            ev.phaseTimer = 0;
          }
        }
      }
    } else if (ev.farmerPhase === 'calling_out') {
      ev.farmerTimer += dt;
      if (ev.farmerTimer >= 3.2) {
        ev.farmerPhase = 'celebrate';
        ev.farmerTimer = 0;
      }
    } else if (ev.farmerPhase === 'celebrate') {
      ev.farmerTimer += dt;
      if (ev.farmerTimer >= 1.6) {
        ev.farmerPhase = 'walk_back';
        ev.farmerTimer = 0;
      }
    } else if (ev.farmerPhase === 'startled') {
      ev.farmerTimer += dt;
      if (ev.farmerTimer >= 0.55) {
        ev.farmerPhase = 'fleeing_back';
        ev.farmerTimer = 0;
      }
    } else if (ev.farmerPhase === 'fleeing_back' || ev.farmerPhase === 'walk_back') {
      const spd = ev.farmerPhase === 'fleeing_back' ? farmerFleeSpeed : farmerWalkSpeed;
      ev.farmerDist = Math.max(0, ev.farmerDist - spd * dt);
      if (ev.farmerDist <= 0.02) {
        ev.farmerDist = 0;
        ev.farmerPhase = ev.farmerStartIsCottage ? 'fade_in' : 'done';
        ev.farmerTimer = 0;
      }
    } else if (ev.farmerPhase === 'fade_in') {
      ev.farmerTimer += dt;
      if (ev.farmerTimer >= 0.5) {
        ev.farmerPhase = 'done';
        ev.farmerTimer = 0;
      }
    }
  }

  // Cleanly conclude event once burglar is off-screen AND responder (if any) is back inside!
  const farmerDone =
    ev.responderFarmerIdx < 0 || ev.farmerPhase === 'asleep' || ev.farmerPhase === 'done';
  if (ev.phase === 'gone' && farmerDone) {
    const cdRng = createRng(`${parcel.seed}:burglar-cd:${sim.seq}`);
    sim.active = null;
    sim.nextCheckAt = timeSec + 95 + cdRng() * 75;
    return null;
  }

  // --- Sample Burglar Pose ---
  let burglarVisible = ev.phase !== 'gone';
  let bSampled;
  let bDir;
  let sneaking = false;
  let running = false;
  let walking = false;
  let reactionPopup = null;

  if (ev.phase === 'sneaking_in') {
    bSampled = sampleRoute(ev.inRoute, ev.dist, true);
    bDir = { facing: bSampled.facing, screenHeading: bSampled.screenHeading };
    walking = true;
    sneaking = true;
  } else if (ev.phase === 'peeking') {
    bSampled = sampleRoute(ev.inRoute, ev.inRoute.totalDist, true);
    bDir = ev.browseDir;
    sneaking = true;
  } else if (ev.phase === 'spotted_panic') {
    bSampled = sampleRoute(ev.inRoute, ev.dist, true);
    const fSamp = ev.farmerRoute ? sampleRoute(ev.farmerRoute, ev.farmerDist, true) : null;
    bDir = fSamp
      ? worldDirToScreen(fSamp.pos[0] - bSampled.pos[0], fSamp.pos[1] - bSampled.pos[1])
      : ev.browseDir;
    reactionPopup = '😱!';
  } else if (ev.phase === 'smirk_before_rob') {
    bSampled = sampleRoute(ev.inRoute, ev.inRoute.totalDist, true);
    const fSamp = ev.farmerRoute ? sampleRoute(ev.farmerRoute, ev.farmerDist, true) : null;
    bDir = fSamp
      ? worldDirToScreen(fSamp.pos[0] - bSampled.pos[0], fSamp.pos[1] - bSampled.pos[1])
      : ev.browseDir;
    reactionPopup = '😈';
  } else if (ev.phase === 'robbing') {
    bSampled = sampleRoute(ev.inRoute, ev.inRoute.totalDist, true);
    bDir = ev.browseDir;
    sneaking = true;
    reactionPopup = '💰';
  } else if (ev.phase === 'fleeing_empty' || ev.phase === 'fleeing_loot') {
    // Exit along `outRoute` from the stand (dist = totalDist) back out to road edge (dist = 0)!
    const revDist = Math.max(0, ev.outRoute.totalDist - ev.dist);
    bSampled = sampleRoute(ev.outRoute, revDist, false);
    bDir = { facing: bSampled.facing, screenHeading: bSampled.screenHeading };
    walking = true;
    running = true;
    if (ev.phase === 'fleeing_empty' && ev.dist < 5.5) reactionPopup = '💦';
  } else {
    bSampled = sampleRoute(ev.outRoute, 0, false);
    bDir = { facing: 1, screenHeading: 0 };
  }

  // --- Sample Responding Farmer Directive (used seamlessly by evaluateParcelFarmers!) ---
  let farmerDirective = null;
  if (ev.responderFarmerIdx >= 0 && ev.farmerRoute && ev.farmerPhase !== 'asleep' && ev.farmerPhase !== 'done') {
    const forward = ev.farmerPhase === 'walk_out' || ev.farmerPhase === 'fade_out';
    const fSamp = sampleRoute(ev.farmerRoute, ev.farmerDist, forward);
    let fDir = { facing: fSamp.facing, screenHeading: fSamp.screenHeading };
    let fState = 'walking';
    let fSpeed = farmerWalkSpeed;
    let fStride = 0.88;
    let fWalkCycle = timeSec * 6.8 + ev.responderFarmerIdx * 1.4;
    let fOpacity = 1;
    let fPopup = null;

    if (ev.farmerPhase === 'fade_out') {
      fOpacity = Math.min(1, ev.farmerTimer / 0.45);
      fSpeed = 0.5;
      fStride = 0.4;
    } else if (ev.farmerPhase === 'calling_out') {
      fState = 'calling_out_burglar';
      fDir = worldDirToScreen(bSampled.pos[0] - fSamp.pos[0], bSampled.pos[1] - fSamp.pos[1]);
      fSpeed = 0;
      fStride = 0;
      fWalkCycle = 0;
      fPopup = '📣 Hey!';
    } else if (ev.farmerPhase === 'celebrate') {
      fState = 'calling_out_burglar';
      fDir = worldDirToScreen(bSampled.pos[0] - fSamp.pos[0], bSampled.pos[1] - fSamp.pos[1]);
      fSpeed = 0;
      fStride = 0;
      fWalkCycle = 0;
      fPopup = '💪';
    } else if (ev.farmerPhase === 'startled') {
      fState = 'fleeing_burglar';
      fDir = worldDirToScreen(bSampled.pos[0] - fSamp.pos[0], bSampled.pos[1] - fSamp.pos[1]);
      fSpeed = 0;
      fStride = 0;
      fWalkCycle = 0;
      fPopup = '😱';
    } else if (ev.farmerPhase === 'fleeing_back') {
      fState = 'fleeing_burglar';
      fSpeed = farmerFleeSpeed;
      fStride = 1.0;
      fWalkCycle = timeSec * 11.5;
      fPopup = '😱';
    } else if (ev.farmerPhase === 'fade_in') {
      fOpacity = Math.max(0, 1 - ev.farmerTimer / 0.5);
      fSpeed = 0.4;
      fStride = 0.35;
    }

    const screenDx = Math.cos(fDir.screenHeading);
    const screenToward = Math.sin(fDir.screenHeading);
    farmerDirective = {
      farmerIdx: ev.responderFarmerIdx,
      pos: [...fSamp.pos],
      facing: fDir.facing,
      backView: screenToward < -0.58,
      profileAmt: Math.max(0, Math.min(1, (Math.abs(screenDx) - 0.35) / 0.55)),
      screenHeading: fDir.screenHeading,
      isBridge: Boolean(fSamp.isBridge),
      walkCycle: fWalkCycle,
      strideAmp: fStride,
      speed: fSpeed,
      state: fState,
      burglarPhase: ev.farmerPhase,
      burglarPopup: fPopup,
      happyGlow: ev.farmerPhase === 'celebrate' ? 1.0 : 0,
      visible: fOpacity > 0.02,
      opacity: fOpacity,
      dwellProgress: 0,
    };
  }

  return {
    active: true,
    isBurglar: true,
    eventKey: ev.eventKey,
    phase: ev.phase,
    pos: [...bSampled.pos],
    facing: bDir.facing,
    screenHeading: bDir.screenHeading,
    isBridge: Boolean(bSampled.isBridge),
    walkCycle: running ? timeSec * 12.2 : sneaking ? timeSec * 5.2 : 0,
    walking,
    sneaking,
    running,
    carryingLoot: ev.carryingLoot,
    carryingBag: false,
    reactionPopup,
    standPos: ev.standPos,
    responderFarmerIdx: ev.responderFarmerIdx,
    responderOutcome: ev.responderOutcome,
    farmerDirective,
    robberyReady: ev.robberyTriggered,
    foiledReady: ev.foiledTriggered,
    robberyAmount: ev.robberyAmount,
    visible: burglarVisible,
    opacity: 1,
    villager: {
      id: 'night_burglar',
      name: 'Masked Burglar',
      coat: [26, 28, 34],
      shirt: [16, 18, 22],
      pants: [20, 22, 26],
      hair: [18, 18, 22],
      hat: [16, 18, 22],
      hatStyle: 'beanie',
      skin: [232, 196, 168],
      bag: [166, 132, 86],
    },
  };
}
