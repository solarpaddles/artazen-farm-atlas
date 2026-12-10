/**
 * Pure-code storybook homestead farmers & beekeepers for the Artazen Farm Atlas.
 *
 * Farmers stroll smoothly along real parcel paths and arched bridges, pause at
 * scenic stops & work stations to water crops, tend hives, or carry harvests,
 * and hold warm glowing brass lanterns during Moonlit Dusk.
 */

import { lerp, localToWorld } from '../core/geometry.js';
import { resolveConnection2D } from '../catalog/assets.js?v=34';
import { creekAtX, creekAtY, isPointInPond, isPointInWater } from '../generator/validate.js?v=3';
import { evaluateLivestockState } from './fauna.js?v=59';

const SOLID_COW_AVOID_BUILDINGS = new Set([
  'cottage_stone',
  'cottage_timber',
  'barn_timber',
  'greenhouse_glass',
  'greenhouse_large',
  'watermill_stone',
  'farmstand_timber',
  'farmstand_wood',
]);
const SOLID_PROP_RADII = {
  crate_apples: 1.12,
  barrel_wine: 1.05,
  trough_water: 1.24,
  hay_bale: 1.40,
  well_stone: 1.38,
  cart_wooden: 1.42,
  // Solid tree trunks so farmers curve smoothly around every oak, pine, willow & apple tree!
  tree_oak: 1.05,
  tree_pine: 1.02,
  tree_willow: 1.12,
  tree_apple: 0.88,
  // Beehives & meadow shrubs — walkers curve around these.
  // Mossy creek stones are walkable (decorative footing, not solid blockers).
  hive_cedar: 1.15,
  shrub_meadow: 0.95,
};
const SOLID_BUILDING_RADII = {
  cottage_stone: 3.4,
  cottage_timber: 3.4,
  barn_timber: 3.8,
  greenhouse_glass: 2.85,
  greenhouse_large: 3.55,
  watermill_stone: 3.2,
  farmstand_timber: 2.1,
  farmstand_wood: 2.1,
};
const RAISED_BED_ASSET_IDS = new Set([
  'bed_vegetable',
  'bed_mushroom',
  'patch_pumpkin',
  'bed_flowers',
  'trellis_vine',
]);
const RAISED_BED_PAD = 0.34; // Keep boots cleanly on the grass aisle outside every wooden bed frame!
const COW_CLEAR_R = 1.84; // Generous clearance around dairy cows & extended grazing head in 3/4 view
const COW_STEER_R = 3.15; // Early smooth anticipation radius so farmers gracefully arc around grazing cows

/**
 * Returns true when farmers should be tucked inside the farmhouse cottage sleeping
 * (late evening 9:00 PM through pre-dawn 5:45 AM, or explicit Moonlit Dusk mode).
 */
export function isNightSleepHour(hour = null, lighting = 'day') {
  if (typeof hour === 'number' && Number.isFinite(hour)) {
    return hour >= 21.0 || hour < 5.75;
  }
  return lighting === 'moonlit';
}

function measurePolyline(pts) {
  const segLens = [];
  let totalDist = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    segLens.push(d);
    totalDist += d;
  }
  return { segLens, totalDist };
}

function resolveFarmerLegTiming(farmer, timeSec = 0, options = {}) {
  const walkSpeed = farmer.walkSpeed || 1.12; // leisurely storybook stroll (m/s)
  const houseBreakMult = farmer.entersHouse ? (options.houseBreakMult ?? 1.0) : 1.0;

  if (Array.isArray(farmer.itinerary) && farmer.itinerary.length >= 2) {
    const legs = farmer.itinerary;
    const metas = legs.map((leg) => {
      const fwdPts = leg.waypoints || [];
      const retPts = Array.isArray(leg.returnWaypoints) && leg.returnWaypoints.length >= 2
        ? leg.returnWaypoints
        : null;
      const fwdM = measurePolyline(fwdPts);
      const retM = retPts ? measurePolyline(retPts) : fwdM;
      const dh = Math.max(1.8, (leg.dwellHome ?? farmer.dwellHome ?? 3.4) * houseBreakMult);
      const dd = leg.dwellDest ?? farmer.dwellDest ?? 3.8;
      const fwdSec = Math.max(2.0, fwdM.totalDist / walkSpeed);
      const retSec = Math.max(2.0, retM.totalDist / walkSpeed);
      return {
        leg,
        fwdPts,
        retPts,
        fwdM,
        retM,
        dwellHome: dh,
        dwellDest: dd,
        fwdSec,
        retSec,
        legCycleSec: dh + fwdSec + dd + retSec,
      };
    });
    const superCycleSec = metas.reduce((acc, m) => acc + m.legCycleSec, 0);
    // Hero-building specialists (Barn / Watermill) spread across the full multi-station loop so they
    // arrive promptly at their signature Barn/Mill station without waiting a full extra loop!
    const phaseBase =
      !farmer.entersHouse && (metas[0].leg.millChore || metas[0].leg.barnChore)
        ? superCycleSec
        : metas[0].legCycleSec;
    const phaseSec = ((farmer.phase || 0) * phaseBase) % superCycleSec;
    const totalT = timeSec + phaseSec;
    const superIdx = Math.floor(totalT / superCycleSec);
    let rem = ((totalT % superCycleSec) + superCycleSec) % superCycleSec;
    let legIdx = 0;
    while (legIdx < metas.length - 1 && rem >= metas[legIdx].legCycleSec) {
      rem -= metas[legIdx].legCycleSec;
      legIdx++;
    }
    const m = metas[legIdx];
    return {
      ...m,
      walkSpeed,
      legIdx,
      cycleIdx: superIdx * metas.length + legIdx,
      t: rem,
    };
  }

  const fwdPts = farmer.waypoints || [];
  const fwdM = measurePolyline(fwdPts);
  const dh = Math.max(1.8, (farmer.dwellHome ?? 3.4) * houseBreakMult);
  const dd = farmer.dwellDest ?? 3.8;
  const fwdSec = Math.max(2.0, fwdM.totalDist / walkSpeed);
  const legCycleSec = dh + fwdSec + dd + fwdSec;
  const phaseSec = ((farmer.phase || 0) * legCycleSec) % legCycleSec;
  const totalT = timeSec + phaseSec;
  const cycleIdx = Math.floor(totalT / legCycleSec);
  const t = ((totalT % legCycleSec) + legCycleSec) % legCycleSec;
  return {
    leg: farmer,
    fwdPts,
    retPts: null,
    fwdM,
    retM: fwdM,
    dwellHome: dh,
    dwellDest: dd,
    fwdSec,
    retSec: fwdSec,
    legCycleSec,
    walkSpeed,
    legIdx: 0,
    cycleIdx,
    t,
  };
}

/**
 * Evaluates a farmer's live world position, facing direction, walking stride,
 * and cozy tending state along their deterministic route (including multi-station itineraries!).
 */
export function evaluateFarmerState(farmer, timeSec = 0, options = {}) {
  const basePts = farmer.waypoints || [];
  if (basePts.length === 0) {
    const p = farmer.home || [0, 0, 0];
    return {
      pos: [p[0], p[1], p[2] || 0],
      facing: farmer.facing || 1,
      backView: false,
      walkCycle: 0,
      speed: 0,
      state: 'tending',
      visible: true,
      opacity: 1,
      isBridge: false,
      dwellProgress: 0.5,
      standGoodRole: farmer.standGoodRole || 'primary',
      crateKind: farmer.crateKind || 'apples',
    };
  }
  if (basePts.length === 1) {
    const p = basePts[0];
    return {
      pos: [p[0], p[1], p[2] || 0],
      facing: farmer.facing || 1,
      backView: false,
      walkCycle: 0,
      speed: 0,
      state: 'tending',
      visible: true,
      opacity: 1,
      isBridge: false,
      dwellProgress: (Math.sin(timeSec * 1.1 + (farmer.phase || 0)) + 1) * 0.5,
      standGoodRole: farmer.standGoodRole || 'primary',
      crateKind: farmer.crateKind || 'apples',
    };
  }

  const timing = resolveFarmerLegTiming(farmer, timeSec, options);
  const {
    leg,
    fwdPts: pts,
    retPts,
    fwdM,
    retM,
    dwellHome,
    dwellDest,
    fwdSec,
    retSec,
    walkSpeed,
    legIdx,
    cycleIdx,
    t,
  } = timing;
  const segLens = fwdM.segLens;
  const totalDist = fwdM.totalDist;
  const worksStand = !!leg.worksStand;
  const standGoodRole = leg.standGoodRole || farmer.standGoodRole || 'primary';
  const activeCrateKind = leg.crateKind || farmer.crateKind || 'apples';
  const stationKind = leg.stationKind || null;
  const legMeta = { standGoodRole, crateKind: activeCrateKind, stationKind, legIdx };

  const samplePoly = (poly, lens, polyTotal, distTarget, forward) => {
    let rem = Math.max(0, Math.min(polyTotal, distTarget));
    let idx = 0;
    while (idx < lens.length - 1 && rem > lens[idx]) {
      rem -= lens[idx];
      idx++;
    }
    const len = lens[idx] || 1;
    const f = Math.max(0, Math.min(1, rem / len));
    const a = poly[idx];
    const b = poly[idx + 1];
    const x = lerp(a[0], b[0], f);
    const y = lerp(a[1], b[1], f);
    const z = lerp(a[2] || 0, b[2] || 0, f);
    const dx = forward ? b[0] - a[0] : a[0] - b[0];
    const dy = forward ? b[1] - a[1] : a[1] - b[1];
    const dLen = Math.hypot(dx, dy) || 1;
    const ux = dx / dLen;
    const uy = dy / dLen;
    // Project horizontal & toward-camera motion under our locked 30° camera turn:
    // +u (screen right) = 0.866*ux - 0.5*uy; +towardCamera = 0.5*ux + 0.866*uy
    const screenDx = 0.866 * ux - 0.5 * uy;
    const screenToward = 0.5 * ux + 0.866 * uy;
    const facing = screenDx >= -0.02 ? 1 : -1;
    const backView = screenToward < -0.58;
    const profileAmt = Math.max(0, Math.min(1, (Math.abs(screenDx) - 0.35) / 0.55));
    const screenHeading = Math.atan2(screenToward, screenDx);
    const isBridge = !!(a[3] || b[3] || z > 0.14);
    return { pos: [x, y, z], facing, backView, profileAmt, screenHeading, isBridge, ...legMeta };
  };
  const sampleAlong = (distTarget, forward) => samplePoly(pts, segLens, totalDist, distTarget, forward);

  const evalInteriorHarvestDwell = (spots, anchorSample, dwellT, dwellDur, workPhase, harvestKind) => {
    const p = Math.max(0, Math.min(1, dwellT / Math.max(0.01, dwellDur)));
    if (!Array.isArray(spots) || spots.length < 2) {
      return {
        ...anchorSample,
        walkCycle: 0,
        strideAmp: 0,
        speed: 0,
        state: 'harvesting',
        harvestProgress: p,
        harvestKind,
        visible: true,
        opacity: 1,
        dwellProgress: p,
        cycleIdx,
        workPhase,
        carryingGood: null,
      };
    }

    const s0 = spots[0];
    const s1 = spots[1];
    const s2 = spots[2] || spots[1];
    const makeMove = (fromPt, toPt, localP) => {
      const e = localP * localP * (3 - 2 * localP);
      const x = lerp(fromPt[0], toPt[0], e);
      const y = lerp(fromPt[1], toPt[1], e);
      const dx = toPt[0] - fromPt[0];
      const dy = toPt[1] - fromPt[1];
      const dLen = Math.hypot(dx, dy) || 1;
      const ux = dx / dLen;
      const uy = dy / dLen;
      const screenDx = 0.866 * ux - 0.5 * uy;
      const screenToward = 0.5 * ux + 0.866 * uy;
      return {
        pos: [x, y, 0],
        facing: screenDx >= -0.02 ? 1 : -1,
        backView: screenToward < -0.58,
        profileAmt: Math.max(0, Math.min(1, (Math.abs(screenDx) - 0.35) / 0.55)),
        screenHeading: Math.atan2(screenToward, screenDx),
        isBridge: false,
        walkCycle: timeSec * 5.8 + (farmer.phase || 0) * 11,
        strideAmp: 0.72,
        speed: walkSpeed * 0.75,
        state: 'walking',
        harvestProgress: p,
        harvestKind,
        visible: true,
        opacity: 1,
        dwellProgress: p,
        cycleIdx,
        workPhase,
        carryingGood: null,
        ...legMeta,
      };
    };
    const makeWork = (pt, faceDir) => ({
      pos: [pt[0], pt[1], 0],
      facing: faceDir,
      backView: false,
      profileAmt: 0.42,
      screenHeading: faceDir >= 0 ? 0.35 : Math.PI - 0.35,
      isBridge: false,
      walkCycle: 0,
      strideAmp: 0,
      speed: 0,
      state: 'harvesting',
      harvestProgress: p,
      harvestKind,
      visible: true,
      opacity: 1,
      dwellProgress: p,
      cycleIdx,
      workPhase,
      carryingGood: null,
      ...legMeta,
    });

    // Compute leisurely physical walk durations (~1.0 m/s) between interior crop spots so
    // farmers stroll unhurriedly along the farm aisle and spend real time harvesting each row!
    const d01 = Math.hypot(s1[0] - s0[0], s1[1] - s0[1]);
    const d12 = Math.hypot(s2[0] - s1[0], s2[1] - s1[1]);
    const d20 = Math.hypot(s0[0] - s2[0], s0[1] - s2[1]);
    const tendWalkSpeed = Math.max(0.85, walkSpeed * 0.92);
    const rawWalkTotal = (d01 + d12 + d20) / tendWalkSpeed;
    const walkBudget = Math.min(dwellDur * 0.52, rawWalkTotal);
    const scaleW = rawWalkTotal > 0.01 ? walkBudget / rawWalkTotal : 1;
    const w01 = (d01 / tendWalkSpeed) * scaleW;
    const w12 = (d12 / tendWalkSpeed) * scaleW;
    const w20 = (d20 / tendWalkSpeed) * scaleW;
    const workBudget = Math.max(1.5, dwellDur - (w01 + w12 + w20));
    const tWork0 = workBudget * 0.28;
    const tWork1 = workBudget * 0.34;
    const tWork2 = workBudget * 0.30;
    // Remaining 8% of workBudget packs the filled basket at s0 (= anchorSample.pos!)

    const t1 = tWork0;
    const t2 = t1 + w01;
    const t3 = t2 + tWork1;
    const t4 = t3 + w12;
    const t5 = t4 + tWork2;
    const t6 = t5 + w20;

    if (dwellT < t1) return makeWork(s0, anchorSample.facing);
    if (dwellT < t2) return makeMove(s0, s1, (dwellT - t1) / Math.max(0.01, w01));
    if (dwellT < t3) return makeWork(s1, -1);
    if (dwellT < t4) return makeMove(s1, s2, (dwellT - t3) / Math.max(0.01, w12));
    if (dwellT < t5) return makeWork(s2, 1);
    if (dwellT < t6) return makeMove(s2, s0, (dwellT - t5) / Math.max(0.01, w20));
    return makeWork(s0, anchorSample.facing);
  };

  // Continuous, zero-teleport Barn Chores & Smart Adaptive Animal Tending dwell:
  // - When barn animals are sheltered INSIDE the barn (rain/snow/cold/napping), the farmer
  //   gathers hay/feed at s0 and steps smoothly INSIDE the barn to tend them warmly!
  // - When chickens are outside, the farmer walks smoothly to s1 to scatter grain & collect eggs!
  // - When sheep/pigs/geese are outside, the farmer walks smoothly to s1 to pet/brush & feed hay!
  const evalBarnChoreDwell = (
    spots,
    anchorSample,
    dwellT,
    dwellDur,
    workPhase,
    feedsChickens,
    barnAnimalKind,
    tendInsideBarn
  ) => {
    const p = Math.max(0, Math.min(1, dwellT / Math.max(0.01, dwellDur)));
    const feedState = feedsChickens
      ? 'feeding_chickens'
      : barnAnimalKind === 'livestock'
      ? 'tending_animals'
      : 'barn_chores';
    const feedKind = feedsChickens ? 'eggs' : 'hay';

    // Smart adaptive mode: animals are sheltered inside the Timber Barn -> step inside to tend!
    if (tendInsideBarn) {
      const s0 = Array.isArray(spots) && spots.length >= 1 ? spots[0] : anchorSample.pos;
      const tPrep = dwellDur * 0.22;
      const fadeSec = 0.72;
      const tEnterEnd = tPrep + fadeSec;
      const tInsideEnd = dwellDur * 0.80;
      const tExitEnd = Math.min(dwellDur - 0.4, tInsideEnd + fadeSec);
      const baseAtDoor = {
        pos: [s0[0], s0[1], 0],
        facing: anchorSample.facing,
        backView: false,
        profileAmt: 0.42,
        screenHeading: anchorSample.facing >= 0 ? 0.35 : Math.PI - 0.35,
        isBridge: false,
        dwellProgress: p,
        cycleIdx,
        workPhase,
        carryingGood: null,
      };
      if (dwellT < tPrep) {
        return {
          ...baseAtDoor,
          walkCycle: 0,
          strideAmp: 0,
          speed: 0,
          state: 'barn_chores',
          harvestProgress: dwellT / Math.max(0.01, tPrep),
          harvestKind: 'hay',
          visible: true,
          opacity: 1,
        };
      }
      if (dwellT < tEnterEnd) {
        const f = (dwellT - tPrep) / fadeSec;
        return {
          ...baseAtDoor,
          walkCycle: timeSec * 5.0,
          strideAmp: 0.45 * (1 - f),
          speed: 0,
          state: 'entering_barn',
          visible: true,
          opacity: Math.max(0, 1 - f),
        };
      }
      if (dwellT < tInsideEnd) {
        return {
          ...baseAtDoor,
          walkCycle: 0,
          strideAmp: 0,
          speed: 0,
          state: 'inside_barn',
          inBarn: true,
          visible: false,
          opacity: 0,
        };
      }
      if (dwellT < tExitEnd) {
        const f = (dwellT - tInsideEnd) / Math.max(0.01, tExitEnd - tInsideEnd);
        return {
          ...baseAtDoor,
          walkCycle: timeSec * 5.0,
          strideAmp: 0.45 * f,
          speed: 0,
          state: 'exiting_barn',
          visible: true,
          opacity: Math.min(1, f),
        };
      }
      return {
        ...baseAtDoor,
        walkCycle: 0,
        strideAmp: 0,
        speed: 0,
        state: 'barn_chores',
        harvestProgress: 0.92,
        harvestKind: feedKind,
        visible: true,
        opacity: 1,
      };
    }

    if (!Array.isArray(spots) || spots.length < 2) {
      const inSecondHalf = p >= 0.45;
      return {
        ...anchorSample,
        walkCycle: 0,
        strideAmp: 0,
        speed: 0,
        state: inSecondHalf ? feedState : 'barn_chores',
        harvestProgress: inSecondHalf ? (p - 0.45) / 0.55 : p / 0.45,
        harvestKind: inSecondHalf ? feedKind : 'hay',
        visible: true,
        opacity: 1,
        dwellProgress: p,
        cycleIdx,
        workPhase,
        carryingGood: null,
      };
    }

    const s0 = spots[0];
    const s1 = spots[1];
    const dx01 = s1[0] - s0[0];
    const dy01 = s1[1] - s0[1];
    const d01 = Math.hypot(dx01, dy01);
    const faceToSpot = 0.866 * dx01 - 0.5 * dy01 >= -0.02 ? 1 : -1;
    const tendWalkSpeed = Math.max(0.82, walkSpeed * 0.88);
    const wLeg = Math.min(dwellDur * 0.24, d01 / tendWalkSpeed);
    const workBudget = Math.max(2.0, dwellDur - 2 * wLeg);
    const tBarn = workBudget * 0.34;
    const tFeed = workBudget * 0.56;
    // Remaining 10% packs the egg/hay crate at s0 (= route[0]) for seamless departure!

    const t1 = tBarn;
    const t2 = t1 + wLeg;
    const t3 = t2 + tFeed;
    const t4 = t3 + wLeg;

    const makeBarnMove = (fromPt, toPt, localP) => {
      const e = localP * localP * (3 - 2 * localP);
      const x = lerp(fromPt[0], toPt[0], e);
      const y = lerp(fromPt[1], toPt[1], e);
      const dx = toPt[0] - fromPt[0];
      const dy = toPt[1] - fromPt[1];
      const dLen = Math.hypot(dx, dy) || 1;
      const ux = dx / dLen;
      const uy = dy / dLen;
      const screenDx = 0.866 * ux - 0.5 * uy;
      const screenToward = 0.5 * ux + 0.866 * uy;
      return {
        pos: [x, y, 0],
        facing: screenDx >= -0.02 ? 1 : -1,
        backView: screenToward < -0.58,
        profileAmt: Math.max(0, Math.min(1, (Math.abs(screenDx) - 0.35) / 0.55)),
        screenHeading: Math.atan2(screenToward, screenDx),
        isBridge: false,
        walkCycle: timeSec * 5.8 + (farmer.phase || 0) * 11,
        strideAmp: 0.72,
        speed: walkSpeed * 0.78,
        state: 'walking',
        harvestProgress: p,
        harvestKind: feedKind,
        visible: true,
        opacity: 1,
        dwellProgress: p,
        cycleIdx,
        workPhase,
        carryingGood: null,
        ...legMeta,
      };
    };

    const makeBarnWork = (pt, faceDir, stateName, kindName, prog) => ({
      pos: [pt[0], pt[1], 0],
      facing: faceDir,
      backView: false,
      profileAmt: 0.42,
      screenHeading: faceDir >= 0 ? 0.35 : Math.PI - 0.35,
      isBridge: false,
      walkCycle: 0,
      strideAmp: 0,
      speed: 0,
      state: stateName,
      harvestProgress: Math.max(0, Math.min(1, prog)),
      harvestKind: kindName,
      visible: true,
      opacity: 1,
      dwellProgress: p,
      cycleIdx,
      workPhase,
      carryingGood: null,
      ...legMeta,
    });

    if (dwellT < t1) return makeBarnWork(s0, anchorSample.facing, 'barn_chores', 'hay', dwellT / Math.max(0.01, t1));
    if (dwellT < t2) return makeBarnMove(s0, s1, (dwellT - t1) / Math.max(0.01, wLeg));
    if (dwellT < t3) return makeBarnWork(s1, faceToSpot, feedState, feedKind, (dwellT - t2) / Math.max(0.01, tFeed));
    if (dwellT < t4) return makeBarnMove(s1, s0, (dwellT - t3) / Math.max(0.01, wLeg));
    return makeBarnWork(s0, anchorSample.facing, 'barn_chores', feedKind, 0.92);
  };

  // Continuous, zero-teleport Creekside Watermill Milling Cycle:
  // 1) Inspect spinning waterwheel & grain hopper outside the mill door (checking_wheel)
  // 2) Step smoothly inside the Stone Watermill (entering_mill -> milling: faster wheel + extra smoke + amber glow!)
  // 3) Step back out (exiting_mill) and pack tied cream Stoneground Flour sacks for the Roadside Farm Stand!
  const evalWatermillDwell = (anchorSample, dwellT, dwellDur, workPhase) => {
    const p = Math.max(0, Math.min(1, dwellT / Math.max(0.01, dwellDur)));
    const tCheck = dwellDur * 0.24;
    const fadeSec = 0.72;
    const tEnterEnd = tCheck + fadeSec;
    const tMillEnd = dwellDur * 0.80;
    const tExitEnd = Math.min(dwellDur - 0.45, tMillEnd + fadeSec);
    const baseAtMill = {
      ...anchorSample,
      dwellProgress: p,
      cycleIdx,
      workPhase,
      carryingGood: null,
    };
    if (dwellT < tCheck) {
      return {
        ...baseAtMill,
        walkCycle: 0,
        strideAmp: 0,
        speed: 0,
        state: 'checking_wheel',
        harvestProgress: dwellT / Math.max(0.01, tCheck),
        harvestKind: 'flour',
        visible: true,
        opacity: 1,
      };
    }
    if (dwellT < tEnterEnd) {
      const f = (dwellT - tCheck) / fadeSec;
      return {
        ...baseAtMill,
        walkCycle: timeSec * 5.0,
        strideAmp: 0.45 * (1 - f),
        speed: 0,
        state: 'entering_mill',
        visible: true,
        opacity: Math.max(0, 1 - f),
      };
    }
    if (dwellT < tMillEnd) {
      return {
        ...baseAtMill,
        walkCycle: 0,
        strideAmp: 0,
        speed: 0,
        state: 'milling',
        inMill: true,
        visible: false,
        opacity: 0,
      };
    }
    if (dwellT < tExitEnd) {
      const f = (dwellT - tMillEnd) / Math.max(0.01, tExitEnd - tMillEnd);
      return {
        ...baseAtMill,
        walkCycle: timeSec * 5.0,
        strideAmp: 0.45 * f,
        speed: 0,
        state: 'exiting_mill',
        visible: true,
        opacity: Math.min(1, f),
      };
    }
    return {
      ...baseAtMill,
      walkCycle: 0,
      strideAmp: 0,
      speed: 0,
      state: 'checking_wheel',
      harvestProgress: 0.94,
      harvestKind: 'flour',
      visible: true,
      opacity: 1,
    };
  };

  if (t < dwellHome) {
    if (farmer.entersHouse) {
      const fadeSec = Math.min(0.9, dwellHome * 0.22);
      if (t < fadeSec) {
        // Stepping gracefully inside through the cottage doorway (zero position snap!)
        const f = t / fadeSec;
        const s = sampleAlong(0, false);
        return {
          ...s,
          walkCycle: timeSec * 5.0,
          strideAmp: 0.5 * (1 - f),
          speed: 0,
          state: 'entering',
          visible: true,
          opacity: 1 - f,
          dwellProgress: t / dwellHome,
        };
      }
      if (t < dwellHome - fadeSec) {
        // Cozy indoors inside the cottage!
        const s = sampleAlong(0, true);
        return {
          ...s,
          walkCycle: 0,
          strideAmp: 0,
          speed: 0,
          state: 'indoors',
          indoors: true,
          indoorsReason: 'break',
          visible: false,
          opacity: 0,
          dwellProgress: t / dwellHome,
        };
      }
      // Stepping cheerfully back out onto the path at the exact doorway threshold!
      const f = (t - (dwellHome - fadeSec)) / fadeSec;
      const s = sampleAlong(0, true);
      return {
        ...s,
        walkCycle: timeSec * 5.0,
        strideAmp: 0.5 * f,
        speed: 0,
        state: 'exiting',
        visible: true,
        opacity: f,
        dwellProgress: t / dwellHome,
      };
    }
    const s = sampleAlong(0, true);
    if (leg.millChore) {
      return evalWatermillDwell(
        s,
        t,
        dwellHome,
        worksStand ? 'gathering' : 'harvesting'
      );
    }
    if (leg.barnChore) {
      return evalBarnChoreDwell(
        leg.harvestSpots,
        s,
        t,
        dwellHome,
        worksStand ? 'gathering' : 'harvesting',
        Boolean(leg.feedsChickens),
        leg.barnAnimalKind || 'hay',
        Boolean(options.tendInsideBarn)
      );
    }
    if (leg.wineChore) {
      return {
        ...s,
        walkCycle: 0,
        strideAmp: 0,
        speed: 0,
        state: 'making_wine',
        harvestKind: 'wine',
        visible: true,
        opacity: 1,
        dwellProgress: t / dwellHome,
        cycleIdx,
        workPhase: worksStand ? 'gathering' : 'harvesting',
        carryingGood: null,
      };
    }
    if (leg.harvestAt === 'home' || worksStand) {
      return evalInteriorHarvestDwell(
        leg.harvestSpots,
        s,
        t,
        dwellHome,
        worksStand ? 'gathering' : 'harvesting',
        standGoodRole
      );
    }
    return {
      ...s,
      walkCycle: 0,
      strideAmp: 0,
      speed: 0,
      state: 'tending',
      visible: true,
      opacity: 1,
      dwellProgress: t / dwellHome,
      cycleIdx,
      workPhase: null,
      carryingGood: null,
    };
  }
  if (t < dwellHome + fwdSec) {
    const p = (t - dwellHome) / fwdSec;
    // Gentle ease-in/out near endpoints so starts & stops feel natural
    const eased = p < 0.08 ? (p / 0.08) * (p / 0.08) * 0.08 : p > 0.92 ? 1 - ((1 - p) / 0.08) ** 2 * 0.08 : p;
    const ramp = p < 0.09 ? p / 0.09 : p > 0.91 ? (1 - p) / 0.09 : 1;
    const strideAmp = Math.sin(Math.max(0, Math.min(1, ramp)) * Math.PI * 0.5);
    const dist = eased * totalDist;
    const s = sampleAlong(dist, true);
    return {
      ...s,
      walkCycle: timeSec * 7.2 + (farmer.phase || 0) * 11,
      strideAmp,
      speed: walkSpeed,
      state: 'walking',
      visible: true,
      opacity: 1,
      dwellProgress: 0,
      cycleIdx,
      workPhase: worksStand ? 'carrying' : null,
      carryingGood: worksStand ? standGoodRole : null,
    };
  }
  if (t < dwellHome + fwdSec + dwellDest) {
    const s = sampleAlong(totalDist, false);
    const dwellT = t - dwellHome - fwdSec;
    if (leg.harvestAt === 'dest') {
      return evalInteriorHarvestDwell(
        leg.harvestSpots,
        s,
        dwellT,
        dwellDest,
        worksStand ? 'stocking' : 'harvesting',
        standGoodRole
      );
    }
    return {
      ...s,
      walkCycle: 0,
      strideAmp: 0,
      speed: 0,
      state: 'tending',
      visible: true,
      opacity: 1,
      dwellProgress: dwellT / dwellDest,
      cycleIdx,
      workPhase: worksStand ? 'stocking' : null,
      carryingGood: null,
    };
  }
  const p = (t - dwellHome - fwdSec - dwellDest) / retSec;
  const eased = p < 0.08 ? (p / 0.08) * (p / 0.08) * 0.08 : p > 0.92 ? 1 - ((1 - p) / 0.08) ** 2 * 0.08 : p;
  const ramp = p < 0.09 ? p / 0.09 : p > 0.91 ? (1 - p) / 0.09 : 1;
  const strideAmp = Math.sin(Math.max(0, Math.min(1, ramp)) * Math.PI * 0.5);
  const s = retPts
    ? samplePoly(retPts, retM.segLens, retM.totalDist, eased * retM.totalDist, true)
    : sampleAlong((1 - eased) * totalDist, false);
  return {
    ...s,
    walkCycle: timeSec * 7.2 + (farmer.phase || 0) * 11,
    strideAmp,
    speed: walkSpeed,
    state: 'walking',
    visible: true,
    opacity: 1,
    dwellProgress: 0,
    cycleIdx,
    workPhase: worksStand ? 'returning' : null,
    carryingGood: null,
  };
}

// Per-parcel live polite-yielding simulation cache (keeps farmers from clipping on bridges & narrow lanes!)
const farmerSimCache = new WeakMap();

/** In-world duration an ice fishing hole remains open on a frozen pond before refreezing (30 minutes = 0.50 farm hours!). */
export const ICE_HOLE_WORLD_HOURS = 0.50;
/** Real-time fallback duration matching 30 in-world minutes (at 6 real min = 1 farm hr -> 180s). */
const ICE_HOLE_FALLBACK_SEC = 180.0;

/**
 * Returns the active cut ice-fishing hole on a parcel's frozen winter pond (or `null` if refrozen / non-winter).
 * While a hole is open (for 30 in-world minutes), farmers will NOT ice skate on the pond; once it refreezes,
 * ice skating can resume smoothly!
 */
export function getActiveIceFishingHole(parcel, timeSec = null, options = {}) {
  if (!parcel || !parcel.pond) return null;
  const sim = farmerSimCache.get(parcel);
  if (!sim || !sim.iceHole) return null;
  if (options.season && options.season !== 'winter') {
    sim.iceHole = null;
    return null;
  }
  const hole = sim.iceHole;
  const wh = options.worldHours;
  let remainingFrac = 1;
  let remainingMinutes = 30;
  if (Number.isFinite(wh) && Number.isFinite(hole.expiresAtWorldHours)) {
    // Handle backwards time-scrubbing cleanly
    if (wh < hole.openedAtWorldHours - 0.02) {
      sim.iceHole = null;
      return null;
    }
    const remH = hole.expiresAtWorldHours - wh;
    if (remH <= 0) {
      sim.iceHole = null;
      return null;
    }
    remainingFrac = Math.max(0, Math.min(1, remH / ICE_HOLE_WORLD_HOURS));
    remainingMinutes = remH * 60;
  } else if (Number.isFinite(timeSec)) {
    if (timeSec < hole.openedAtTimeSec - 0.5) {
      sim.iceHole = null;
      return null;
    }
    const remS = hole.expiresAtTimeSec - timeSec;
    if (remS <= 0) {
      sim.iceHole = null;
      return null;
    }
    remainingFrac = Math.max(0, Math.min(1, remS / ICE_HOLE_FALLBACK_SEC));
    remainingMinutes = (remS / ICE_HOLE_FALLBACK_SEC) * 30;
  }
  // Smooth frost refreezing over the final ~5 in-world minutes (~18% of 30m)
  const refreezeProgress = remainingFrac < 0.18 ? 1 - remainingFrac / 0.18 : 0;
  return {
    pos: hole.pos,
    bucketPos: hole.bucketPos,
    farmerIdx: hole.farmerIdx,
    activeFisher: Boolean(hole.activeFisher),
    openedAtWorldHours: hole.openedAtWorldHours,
    expiresAtWorldHours: hole.expiresAtWorldHours,
    remainingFrac,
    remainingMinutes,
    refreezeProgress,
  };
}

/**
 * Returns the active Lovers Meadow Picnic blanket position (if a Lovers couple is currently
 * sitting on or folding up their checkered picnic blanket), or `null` otherwise.
 */
export function getActiveLoversPicnic(parcel) {
  const sim = farmerSimCache.get(parcel);
  const ld = sim?.loversDetour;
  if (!ld || ld.mode !== 'picnic' || !ld.picnicCenter) return null;
  const anySeated =
    ld.actorA?.phase === 'celebrating' || ld.actorB?.phase === 'celebrating';
  if (!anySeated) return null;
  return {
    pos: ld.picnicCenter,
    romantic: true,
    coupleNames: ld.coupleNames || null,
  };
}

/**
 * Returns the active nighttime Lovers stargazing blanket (dating/partners on a rare clear night),
 * or `null` otherwise.
 */
export function getActiveLoversStargaze(parcel) {
  const sim = farmerSimCache.get(parcel);
  const ld = sim?.loversDetour;
  if (!ld || ld.mode !== 'stargaze' || !ld.picnicCenter) return null;
  const anySeated =
    ld.actorA?.phase === 'celebrating' || ld.actorB?.phase === 'celebrating';
  if (!anySeated) return null;
  return {
    pos: ld.picnicCenter,
    romantic: true,
    stargaze: true,
    coupleNames: ld.coupleNames || null,
  };
}

/**
 * Side-by-side porch seats just outside the cottage doorway for a late-night mug nightcap.
 */
export function findCottagePorchSeats(parcel) {
  const cottage =
    (parcel?.objects || []).find((o) => o.id === 'cottage_main') ||
    (parcel?.objects || []).find((o) => o.assetId === 'cottage_timber' || o.assetId === 'cottage_farmhouse');
  if (!cottage?.position) return null;
  const door =
    resolveConnection2D(cottage, 'doorway') ||
    resolveConnection2D(cottage, 'approach') ||
    [cottage.position[0], cottage.position[1]];
  const approach =
    resolveConnection2D(cottage, 'approach') ||
    resolveConnection2D(cottage, 'doorway') ||
    door;
  const midX = (door[0] + approach[0]) * 0.5;
  const midY = (door[1] + approach[1]) * 0.5;
  const h = cottage.heading || 0;
  const sideX = Math.cos(h);
  const sideY = Math.sin(h);
  const seatA = [midX + sideX * 0.92, midY + sideY * 0.92];
  const seatB = [midX - sideX * 0.92, midY - sideY * 0.92];
  const enc = getPrimaryEnclosureInfo(parcel);
  const harden = (pt) => {
    let [x, y] = pt;
    if (enc?.pushPointOffWalls) {
      const p = enc.pushPointOffWalls([x, y, 0, 0], 0.45);
      x = p[0];
      y = p[1];
    }
    if (parcel?.creek && isPointInWater(parcel.creek, [x, y], 0.7)) {
      const dry = pushPointOffWater(parcel, [x, y, 0, 0], 0, 0.7);
      x = dry[0];
      y = dry[1];
    }
    return [x, y];
  };
  const a = harden(seatA);
  const b = harden(seatB);
  if (isPointInWater(parcel?.creek, a, 0.55) || isPointInPond(parcel, a[0], a[1], 0.55)) return null;
  if (isPointInWater(parcel?.creek, b, 0.55) || isPointInPond(parcel, b[0], b[1], 0.55)) return null;
  return { center: [midX, midY], seatA: a, seatB: b, cottage };
}

/**
 * Stand-ring spots outside the greenhouse door for a quiet late-night smoke circle.
 */
export function findGreenhouseSmokeSpots(parcel, count = 3) {
  const greenhouseObj =
    (parcel?.objects || []).find((o) => o.assetId === 'greenhouse_glass' || o.assetId === 'greenhouse_large') ||
    null;
  if (!greenhouseObj?.position) return null;
  const gh = greenhouseObj.heading || 0;
  const fwdX = -Math.sin(gh);
  const fwdY = Math.cos(gh);
  const sideX = Math.cos(gh);
  const sideY = Math.sin(gh);
  const distOut = greenhouseObj.assetId === 'greenhouse_large' ? 3.7 : 3.1;
  const cx = greenhouseObj.position[0] + fwdX * distOut;
  const cy = greenhouseObj.position[1] + fwdY * distOut;
  const enc = getPrimaryEnclosureInfo(parcel);
  const ring = [
    [cx + sideX * 1.15, cy + sideY * 1.15],
    [cx - sideX * 1.15, cy - sideY * 1.15],
    [cx + fwdX * 0.85, cy + fwdY * 0.85],
    [cx - sideX * 0.55 + fwdX * 0.35, cy - sideY * 0.55 + fwdY * 0.35],
  ];
  const spots = [];
  for (const raw of ring) {
    if (spots.length >= count) break;
    let [x, y] = raw;
    if (enc?.pushPointOffWalls) {
      const p = enc.pushPointOffWalls([x, y, 0, 0], 0.55);
      x = p[0];
      y = p[1];
    }
    if (isPointInWater(parcel?.creek, [x, y], 0.7) || isPointInPond(parcel, x, y, 0.7)) continue;
    if (enc?.hasBox && enc.pointHitsWall(x, y, 0.75)) continue;
    spots.push([x, y]);
  }
  if (spots.length < Math.min(2, count)) return null;
  return { center: [cx, cy], spots, greenhouse: greenhouseObj };
}

export function getActiveGreenhouseSmoke(parcel) {
  const sim = farmerSimCache.get(parcel);
  const sd = sim?.smokeDetour;
  if (!sd?.center) return null;
  const anyHere = (sd.actors || []).some((a) => a.phase === 'circling');
  if (!anyHere) return null;
  return { pos: sd.center, friends: true };
}

function isDryOpenMeadowSpot(parcel, x, y, extraClear = 1.65) {
  const hw = (parcel?.width || 64) * 0.5 - 3.6;
  const hh = (parcel?.height || 42) * 0.5 - 3.2;
  if (Math.abs(x) > hw || Math.abs(y) > hh) return false;
  if (parcel?.creek && isPointInWater(parcel.creek, [x, y], extraClear)) return false;
  if (parcel?.pond?.center && isPointInPond(parcel.pond, [x, y], extraClear)) return false;
  const enc = getPrimaryEnclosureInfo(parcel);
  if (enc && enc.pointHitsWall(x, y, 1.35)) return false;
  for (const o of parcel?.objects || []) {
    if (!o?.position) continue;
    const aid = o.assetId || '';
    const minD =
      aid === 'cottage_farmhouse' || aid === 'barn_timber' || aid === 'greenhouse_glass' || aid === 'watermill_stone'
        ? 4.6
        : aid === 'farmstand_roadside'
        ? 3.2
        : aid.startsWith('tree_')
        ? 2.25
        : aid.startsWith('bed_') || aid === 'patch_pumpkin' || aid === 'trellis_vine'
        ? 2.8
        : 1.9;
    if (Math.hypot(x - o.position[0], y - o.position[1]) < minD) return false;
  }
  return true;
}

export function findBirthdayGatheringSpot(parcel) {
  if (!parcel) return null;
  if (parcel.farmSquare?.center) {
    const [cx, cy] = parcel.farmSquare.center;
    const ring = [
      [cx, cy],
      [cx - 1.55, cy + 0.55],
      [cx + 1.55, cy + 0.55],
      [cx, cy - 1.55],
    ].filter(([x, y]) => !isPointInWater(parcel.creek, [x, y], 0.8) && !isPointInPond(parcel, x, y, 0.8));
    if (ring.length >= 2) {
      return { center: ring[0], guestSpots: ring.slice(1), isSquare: true };
    }
  }
  const cottage = (parcel.objects || []).find((o) => o.assetId === 'cottage_farmhouse');
  const door = cottage ? resolveConnection2D(cottage, 'approach') || resolveConnection2D(cottage, 'doorway') || cottage.position : [0, 0];
  const anchorX = door[0];
  const anchorY = door[1];
  const radii = [2.2, 3.8, 5.4, 7.2];
  const angles = [0.4, 1.1, 1.9, 2.7, -0.4, -1.2, -2.1, -2.9];
  for (const r of radii) {
    for (const a of angles) {
      const cx = anchorX + Math.cos(a) * r;
      const cy = anchorY + Math.sin(a) * r;
      if (!isDryOpenMeadowSpot(parcel, cx, cy, 1.25)) continue;
      const guests = [
        [cx - 1.55, cy + 0.45],
        [cx + 1.55, cy + 0.45],
        [cx, cy - 1.45],
      ].filter(([gx, gy]) => !isPointInWater(parcel.creek, [gx, gy], 0.85) && !isPointInPond(parcel, gx, gy, 0.85));
      if (guests.length >= 2) {
        return { center: [cx, cy], guestSpots: guests, isSquare: false };
      }
    }
  }
  return { center: [anchorX, anchorY], guestSpots: [[anchorX + 1.4, anchorY + 0.4], [anchorX - 1.4, anchorY + 0.4]], isSquare: false };
}

/**
 * Builds alternate dance venues farmers (and visitors) can use:
 * Farm Square ring, open meadow clearing, dockside yard, and barn-yard ring.
 * Prefer square when present; other kinds unlock dancing on parcels without a square.
 */
export function buildFarmDanceVenues(parcel) {
  if (!parcel) return [];
  const venues = [];
  const pushRing = (kind, center, radius, baseSpotIdx, count = 4, phase = 0.35, clear = 1.15) => {
    if (!center || !Number.isFinite(center[0]) || !Number.isFinite(center[1])) return;
    const spots = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + phase;
      const sx = center[0] + Math.cos(a) * radius;
      const sy = center[1] + Math.sin(a) * radius;
      if (!isDryOpenMeadowSpot(parcel, sx, sy, clear)) continue;
      spots.push([sx, sy]);
    }
    if (spots.length >= 2) {
      venues.push({
        kind,
        center: [center[0], center[1]],
        danceSpots: spots,
        baseSpotIdx,
      });
    }
  };

  if (parcel.farmSquare?.danceSpots?.length >= 2 && parcel.farmSquare.center) {
    venues.push({
      kind: 'square',
      center: [parcel.farmSquare.center[0], parcel.farmSquare.center[1]],
      danceSpots: parcel.farmSquare.danceSpots.map((p) => [p[0], p[1]]),
      baseSpotIdx: 0,
    });
  }

  // Open meadow clearing — away from the square hub when one exists.
  let meadowBest = null;
  let meadowScore = Infinity;
  const sq = parcel.farmSquare?.center;
  for (let gx = -18; gx <= 18; gx += 5) {
    for (let gy = -12; gy <= 12; gy += 4.5) {
      if (!isDryOpenMeadowSpot(parcel, gx, gy, 1.85)) continue;
      const nearSq = sq ? Math.hypot(gx - sq[0], gy - sq[1]) : 99;
      if (nearSq < 7.5) continue;
      const sc = Math.hypot(gx, gy) * 0.35 - nearSq * 0.08;
      if (sc < meadowScore) {
        meadowScore = sc;
        meadowBest = [gx, gy];
      }
    }
  }
  if (meadowBest) pushRing('meadow', meadowBest, 2.55, 100, 4, 0.42, 1.05);

  // Dockside yard — ring behind the creek bench so dancers stay off the seat & water.
  const dock = (parcel.objects || []).find((o) => o.assetId === 'dock_creek' && o.position);
  if (dock) {
    const h = dock.heading ?? 0;
    const back = localToWorld(dock.position, h, [0, -3.4, 0]);
    pushRing('dock', [back[0], back[1]], 2.35, 300, 4, 0.55, 1.0);
  }

  // Barn-yard ring just outside the timber barn footprint.
  const barn = (parcel.objects || []).find((o) => o.assetId === 'barn_timber' && o.position);
  if (barn) {
    const h = barn.heading ?? 0;
    const yard = localToWorld(barn.position, h, [4.8, 1.2, 0]);
    pushRing('barn_yard', [yard[0], yard[1]], 2.7, 400, 4, 0.2, 1.1);
  }

  return venues;
}

function pickFarmDanceVenue(venues, timeSec, options = {}, occupiedSquareSpots = new Set()) {
  if (!venues?.length) return null;
  const byKind = (kind) => venues.find((v) => v.kind === kind) || null;
  const occ = occupiedSquareSpots instanceof Set ? occupiedSquareSpots : new Set(occupiedSquareSpots || []);
  const occList = [...occ];
  if (occList.some((i) => i >= 100 && i < 200)) return byKind('meadow') || byKind('square') || venues[0];
  if (occList.some((i) => i >= 300 && i < 400)) return byKind('dock') || byKind('meadow') || venues[0];
  if (occList.some((i) => i >= 400 && i < 500)) return byKind('barn_yard') || byKind('meadow') || venues[0];
  if (occList.some((i) => i < 100) && byKind('square')) return byKind('square');
  if (options.forceSquareDance || options.forceSquareRomance) return byKind('square') || venues[0];
  if (options.preferSquare && byKind('square')) return byKind('square');
  // Natural rotation across available venues so dances don't always claim the square.
  const bucket = Math.floor(Math.abs(timeSec) / 96);
  return venues[bucket % venues.length];
}

export function findLoversPicnicSpot(parcel, anchorPos = null) {
  if (!parcel) return null;
  const candidates = [];
  // Prefer scenic dry spots overlooking the pond, creek, or sunny meadow!
  if (parcel.pond?.center) {
    const [px, py] = parcel.pond.center;
    const rad = Math.max(parcel.pond.rx || 3.6, parcel.pond.ry || 3.0) * 1.22 + 2.4;
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2 + 0.35;
      candidates.push({ pt: [px + Math.cos(a) * rad, py + Math.sin(a) * rad], bonus: -4.0 });
    }
  }
  if (parcel.farmSquare?.center) {
    const [sx, sy] = parcel.farmSquare.center;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      candidates.push({ pt: [sx + Math.cos(a) * 5.2, sy + Math.sin(a) * 5.2], bonus: -1.5 });
    }
  }
  for (let gx = -22; gx <= 22; gx += 4.5) {
    for (let gy = -14; gy <= 14; gy += 4.0) {
      candidates.push({ pt: [gx, gy], bonus: 0 });
    }
  }
  let best = null;
  let bestScore = Infinity;
  for (const cand of candidates) {
    const [cx, cy] = cand.pt;
    if (!isDryOpenMeadowSpot(parcel, cx, cy, 1.95)) continue;
    // Wide side-by-side seats for picnic chat OR stargaze lawn chairs (never stacked on the blanket!).
    const seatA = [cx - 0.95, cy - 0.06];
    const seatB = [cx + 0.95, cy + 0.06];
    if (
      !isPointInWater(parcel.creek, seatA, 1.25) &&
      !isPointInWater(parcel.creek, seatB, 1.25) &&
      !isPointInPond(parcel, seatA[0], seatA[1], 1.25) &&
      !isPointInPond(parcel, seatB[0], seatB[1], 1.25)
    ) {
      const dist = anchorPos ? Math.hypot(cx - anchorPos[0], cy - anchorPos[1]) : Math.hypot(cx, cy) * 0.5;
      const sc = dist + cand.bonus;
      if (sc < bestScore) {
        bestScore = sc;
        best = { center: [cx, cy], seatA, seatB };
      }
    }
  }
  return best;
}

/**
 * Deterministic check for whether farmers lace up ice skates on a farm's frozen winter pond.
 * Occurs naturally on ~58% of crisp winter days (or anytime `forceSkating` preview is ON!).
 * Automatically yields (returns `false`) while a 30-minute ice-fishing hole is open on the pond!
 */
export function isIceSkatingActive(parcel, season, phenology = null, forceSkating = false, options = {}) {
  if (!parcel || !parcel.pond || season !== 'winter') return false;
  if (forceSkating) return true;
  if (options.weather === 'blizzard') return false;
  if (getActiveIceFishingHole(parcel, options.timeSec ?? null, { season, worldHours: options.worldHours })) {
    return false;
  }
  const day = phenology?.dayOfYear ?? 15;
  const key = `${parcel.seed}:${day}:ice-skate`;
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100) < 58;
}

/**
 * Finds a dry pond-rim entry point for ice skating (and the matching on-ice entry).
 * Skaters walk here first — never teleport onto the ice.
 */
function findPondSkateShore(parcel, fromPos, skaterSlot = 0) {
  const pond = parcel?.pond;
  if (!pond?.center) return null;
  const [pcx, pcy] = pond.center;
  const prx = pond.rx || 3.8;
  const pry = pond.ry || 3.0;
  const cosA = Math.cos(pond.angle || 0);
  const sinA = Math.sin(pond.angle || 0);
  const pondToWorld = (lx, ly) => [pcx + lx * cosA - ly * sinA, pcy + lx * sinA + ly * cosA];
  const bankSign = skaterSlot === 0 ? 1 : -1;
  // Prefer a slot-staggered rim so two skaters don't share the same shoreline approach.
  const preferAng = skaterSlot === 0 ? 0.35 : Math.PI + 0.55;
  let shorePt = null;
  let bestScore = Infinity;
  const rimRx = prx + 0.82;
  const rimRy = pry + 0.82;
  for (let a = 0; a < 18; a++) {
    const ang = preferAng + (a / 18) * Math.PI * 2;
    const cand = pondToWorld(Math.cos(ang) * rimRx, Math.sin(ang) * rimRy);
    if (parcel.creek && isPointInWater(parcel.creek, cand, 0.35)) continue;
    const angPenalty = Math.min(Math.abs(((ang - preferAng + Math.PI) % (Math.PI * 2)) - Math.PI), 1.2) * 2.4;
    const dist = fromPos ? Math.hypot(cand[0] - fromPos[0], cand[1] - fromPos[1]) : 0;
    const sc = dist + angPenalty;
    if (sc < bestScore) {
      bestScore = sc;
      shorePt = cand;
    }
  }
  if (!shorePt) shorePt = pondToWorld(bankSign * rimRx * 0.9, pry * 0.15);
  // First on-ice waypoint — a short step from shore toward the pond center (no teleport).
  const toCx = pcx - shorePt[0];
  const toCy = pcy - shorePt[1];
  const toLen = Math.hypot(toCx, toCy) || 1;
  const iceEntry = [shorePt[0] + (toCx / toLen) * 1.4, shorePt[1] + (toCy / toLen) * 1.4];
  return { shorePt, iceEntry, pondToWorld };
}

/** True when this parcel has a swim-flagged lake (Lily Pond test basin and future swim lakes). */
export function parcelHasSwimLake(parcel) {
  return Boolean(parcel?.pond?.swim && parcel?.pond?.center);
}

/**
 * Dry towel-shore spots + matching in-water swim points around a swim lake.
 * Farmers walk dry to the towel rim, then ease into the water (same pattern as skating entry).
 */
export function findSwimLakeSpots(parcel, count = 3) {
  const pond = parcel?.pond;
  if (!pond?.swim || !pond.center) return null;
  const [pcx, pcy] = pond.center;
  const prx = pond.rx || 6;
  const pry = pond.ry || 5;
  const cosA = Math.cos(pond.angle || 0);
  const sinA = Math.sin(pond.angle || 0);
  const toWorld = (lx, ly) => [pcx + lx * cosA - ly * sinA, pcy + lx * sinA + ly * cosA];
  const dock = (parcel.objects || []).find((o) => o.assetId === 'dock_creek' && o.position);
  let preferAng = Math.PI * 0.55;
  if (dock?.position) {
    preferAng = Math.atan2(dock.position[1] - pcy, dock.position[0] - pcx);
  }
  const towelSpots = [];
  const swimSpots = [];
  for (let a = 0; a < 18 && towelSpots.length < count; a++) {
    const sign = a % 2 === 0 ? 1 : -1;
    const ang = preferAng + sign * (Math.floor(a / 2) + 0.15) * 0.48;
    let sx = toWorld(Math.cos(ang) * (prx + 1.15), Math.sin(ang) * (pry + 1.05));
    for (let push = 0; push < 5; push++) {
      if (
        !(parcel.creek && isPointInWater(parcel.creek, sx, 0.22)) &&
        !isPointInPond(parcel, sx[0], sx[1], 0.2)
      ) {
        break;
      }
      sx = [sx[0] + Math.cos(ang) * 0.42, sx[1] + Math.sin(ang) * 0.42];
    }
    if (parcel.creek && isPointInWater(parcel.creek, sx, 0.18)) continue;
    if (isPointInPond(parcel, sx[0], sx[1], 0.12)) continue;
    const swim = toWorld(Math.cos(ang) * prx * 0.52, Math.sin(ang) * pry * 0.52);
    towelSpots.push(sx);
    swimSpots.push(swim);
  }
  if (towelSpots.length < 1) return null;
  return { center: [pcx, pcy], towelSpots, swimSpots, pond };
}

/**
 * Soft swim-loop pose inside a warm swim lake (mirrors skating oval, lower in the water).
 */
function sampleSwimPose(pond, slot, swimTimeSec, farmer) {
  const [cx, cy] = pond.center;
  const pondRx = pond.rx || 6;
  const pondRy = pond.ry || 5;
  const rx = pondRx * (slot === 0 ? 0.48 : slot === 1 ? 0.4 : 0.34);
  const ry = pondRy * (slot === 0 ? 0.48 : slot === 1 ? 0.4 : 0.34);
  const cosA = Math.cos(pond.angle || 0);
  const sinA = Math.sin(pond.angle || 0);
  const t = swimTimeSec * (0.55 + (slot || 0) * 0.08) + (farmer?.phase || 0) * 4.2 + slot * 2.1;
  const lx = Math.cos(t) * rx;
  const ly = Math.sin(t * 0.92) * ry;
  const x = cx + lx * cosA - ly * sinA;
  const y = cy + lx * sinA + ly * cosA;
  const tx = -Math.sin(t) * rx;
  const ty = Math.cos(t * 0.92) * ry * 0.92;
  const wx = tx * cosA - ty * sinA;
  const wy = tx * sinA + ty * cosA;
  const screenDx = 0.866 * wx - 0.5 * wy;
  const screenToward = 0.5 * wx + 0.866 * wy;
  return {
    pos: [x, y, -0.42],
    facing: screenDx >= -0.02 ? 1 : -1,
    backView: screenToward < -0.55,
    profileAmt: Math.max(0.2, Math.min(1, 0.45 + Math.abs(screenDx) * 0.35)),
    screenHeading: Math.atan2(screenToward, screenDx),
    isBridge: false,
    walkCycle: swimTimeSec * 5.2 + slot,
    strideAmp: 0.35,
    speed: 0.55,
    state: 'swimming',
    swimming: true,
    visible: true,
    opacity: 1,
  };
}

/**
 * Pure on-ice figure-8 / oval pose for an active skating session (after walking to the pond).
 */
function sampleOnIceSkatePose(pond, skaterSlot, iceTimeSec, farmer) {
  const [cx, cy] = pond.center;
  const pondRx = pond.rx || 3.8;
  const pondRy = pond.ry || 3.0;
  const rx = pondRx * (skaterSlot === 0 ? 0.62 : 0.54);
  const ry = pondRy * (skaterSlot === 0 ? 0.62 : 0.54);
  const cosA = Math.cos(pond.angle || 0);
  const sinA = Math.sin(pond.angle || 0);
  const toWorld = (lx, ly) => [cx + lx * cosA - ly * sinA, cy + lx * sinA + ly * cosA];

  const omega = skaterSlot === 0 ? 0.56 : 0.52;
  const phase = skaterSlot === 0 ? (farmer.phase || 0) * 2.0 : Math.PI + (farmer.phase || 0) * 2.0;

  const sampleLocal = (ang) => {
    if (skaterSlot === 0) {
      return [Math.sin(ang) * rx, Math.sin(ang) * Math.cos(ang) * ry * 1.46];
    }
    return [Math.cos(ang) * rx * 0.92, Math.sin(ang) * ry * 0.88];
  };

  const iceZ = pond.kind === 'meadow-pond' ? -0.30 : -0.34;
  const makeHeadingMetrics = (ux, uy) => {
    const screenDx = 0.866 * ux - 0.5 * uy;
    const screenToward = 0.5 * ux + 0.866 * uy;
    return {
      facing: screenDx >= 0 ? 1 : -1,
      backView: screenToward < -0.52,
      profileAmt: Math.max(0, Math.min(1, (Math.abs(screenDx) - 0.25) / 0.58)),
      screenHeading: Math.atan2(screenToward, screenDx),
      headingRad: Math.atan2(uy, ux),
    };
  };

  const th = iceTimeSec * omega + phase;
  const step = 0.04;
  const [lx0, ly0] = sampleLocal(th);
  const [lx1, ly1] = sampleLocal(th + step);
  const [lx2, ly2] = sampleLocal(th + step * 2);
  const [wx, wy] = toWorld(lx0, ly0);
  const [nx, ny] = toWorld(lx1, ly1);
  const [nx2, ny2] = toWorld(lx2, ly2);

  const vx = (nx - wx) / step;
  const vy = (ny - wy) / step;
  const speed = Math.hypot(vx, vy) || 1;
  const ux = vx / speed;
  const uy = vy / speed;
  const hm = makeHeadingMetrics(ux, uy);

  const vx2 = (nx2 - nx) / step;
  const vy2 = (ny2 - ny) / step;
  const cross = (vx * vy2 - vy * vx2) / (speed * speed + 0.5);
  const skateLean = Math.max(-0.14, Math.min(0.14, cross * 0.16 * hm.facing));

  return {
    pos: [wx, wy, iceZ],
    ...hm,
    isBridge: false,
    walkCycle: iceTimeSec * 3.1 + skaterSlot * 1.8,
    strideAmp: 0.72,
    speed,
    state: 'skating',
    skatePhase: 'on_ice',
    isSkating: true,
    skateLean,
    visible: true,
    opacity: 1,
  };
}

/**
 * Deterministic check for whether a farmer takes a warm-weather pond/creek fishing break.
 * Active on ~62% of calm Spring/Summer/Autumn days (never in Winter when ponds freeze!),
 * or anytime `forceFishing` preview is ON.
 */
export function isFishingBreakActive(parcel, season, weather = 'clear', phenology = null, forceFishing = false) {
  if (!parcel || season === 'winter') return false;
  if (forceFishing) return true;
  if (weather === 'rain' || weather === 'storm' || weather === 'snow' || weather === 'blizzard') return false;
  const day = phenology?.dayOfYear ?? 180;
  const key = `${parcel.seed}:${day}:pond-fish`;
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100) < 62;
}

const fishingSpotsCache = new WeakMap();

/**
 * Checks whether a candidate fishing bank coordinate is dry, inside parcel bounds,
 * clear of solid buildings/trees/benches, and well-spaced from already chosen spots.
 */
function isValidFishingBank(parcel, bx, by, existingSpots, minSep = 2.8) {
  const b = parcel?.bounds;
  if (b && (bx < b.minX + 2.0 || bx > b.maxX - 2.0 || by < b.minY + 2.0 || by > b.maxY - 2.0)) {
    return false;
  }
  if (parcel.creek && isPointInWater(parcel.creek, [bx, by], 0.65)) return false;
  // Keep feet clear of the raised pond rim (not just meadow ponds).
  if (parcel.pond && isPointInPond(parcel.pond, [bx, by], 0.72)) return false;
  // Keep clear of bridge approaches
  if (parcel.bridge?.position && Math.hypot(bx - parcel.bridge.position[0], by - parcel.bridge.position[1]) < 4.0) {
    return false;
  }
  // Keep clear of buildings, benches & solid tree trunks
  for (const obj of parcel.objects || []) {
    if (!obj?.position) continue;
    const aid = obj.assetId || '';
    const d = Math.hypot(bx - obj.position[0], by - obj.position[1]);
    if (aid.startsWith('tree_') && d < 1.35) return false;
    if (
      (aid === 'cottage_timber' ||
        aid === 'barn_timber' ||
        aid === 'watermill_stone' ||
        aid === 'greenhouse_large' ||
        aid === 'greenhouse_glass') &&
      d < 4.2
    ) {
      return false;
    }
    if ((aid === 'farmstand_wood' || aid === 'bench_wood' || aid === 'hive_cedar') && d < 1.8) {
      return false;
    }
  }
  for (const s of existingSpots) {
    if (Math.hypot(bx - s.bankPt[0], by - s.bankPt[1]) < minSep) return false;
  }
  return true;
}

/**
 * Resolves MULTIPLE dry, picturesque pondside and creekside fishing spots & matching water bobber
 * targets (typically 3–5 distinct spots separated by >= 2.8m) so multiple farmers and/or villagers
 * can fish at the same time without ever occupying the same spot!
 */
const FISH_SPOT_CACHE_V = 5;

export function findFishingSpots(parcel) {
  if (!parcel) return [];
  const cached = fishingSpotsCache.get(parcel);
  if (cached && cached.__v === FISH_SPOT_CACHE_V) return cached;

  const spots = [];
  spots.__v = FISH_SPOT_CACHE_V;
  const pushSpot = (bankPt, bobberPt, kind, minSep = 2.8) => {
    // Nudge onto truly dry ground so feet never clip the pond/creek rim.
    const dry = pushPointOffWater(parcel, [bankPt[0], bankPt[1], 0, 0], 0, 0.95);
    const bx = dry[0];
    const by = dry[1];
    if (!isValidFishingBank(parcel, bx, by, spots, minSep)) return;
    spots.push({
      id: `fish_spot_${spots.length}`,
      spotIndex: spots.length,
      bankPt: [bx, by, 0],
      bobberPt: [bobberPt[0], bobberPt[1], bobberPt[2] ?? -0.34],
      kind,
    });
  };

  // 1) Pond-rim scenic fishing spots spread around the shoreline (east, south, north, west)
  if (parcel.pond && parcel.pond.center) {
    const [cx, cy] = parcel.pond.center;
    const rx = parcel.pond.rx || 3.8;
    const ry = parcel.pond.ry || 3.0;
    const cosA = Math.cos(parcel.pond.angle || 0);
    const sinA = Math.sin(parcel.pond.angle || 0);
    const bobZ = parcel.pond.kind === 'meadow-pond' ? -0.32 : -0.36;
    const toWorld = (lx, ly) => [cx + lx * cosA - ly * sinA, cy + lx * sinA + ly * cosA];

    // Stand a little further out from the raised rim so walk-up never wedges into the bank.
    const pondSpecs = [
      [rx * 1.34 + 0.55, ry * 0.25, rx * 0.18, ry * 0.05],
      [-rx * 0.35, ry * 1.34 + 0.58, -rx * 0.10, ry * 0.24],
      [rx * 0.42, -(ry * 1.34 + 0.58), rx * 0.12, -ry * 0.22],
      [-(rx * 1.34 + 0.58), -ry * 0.18, -rx * 0.20, -ry * 0.05],
      [rx * 1.05 + 0.5, ry * 1.0 + 0.42, rx * 0.22, ry * 0.22],
      [-rx * 1.05 - 0.5, ry * 0.95 + 0.42, -rx * 0.22, ry * 0.20],
    ];
    for (const [blx, bly, wlx, wly] of pondSpecs) {
      if (spots.length >= 3) break;
      const bankPt = toWorld(blx, bly);
      const bobberPt = toWorld(wlx, wly);
      pushSpot(bankPt, [bobberPt[0], bobberPt[1], bobZ], 'pond', 3.0);
    }
    // Ultimate single-spot guarantee on tight ponds if all strict checks rejected
    if (spots.length === 0) {
      const rawBank = toWorld(rx * 1.34 + 0.55, ry * 0.25);
      const dryBank = pushPointOffWater(parcel, [rawBank[0], rawBank[1], 0, 0], 0, 1.05);
      const bobberPt = toWorld(rx * 0.18, ry * 0.05);
      spots.push({
        id: 'fish_spot_0',
        spotIndex: 0,
        bankPt: [dryBank[0], dryBank[1], 0],
        bobberPt: [bobberPt[0], bobberPt[1], bobZ],
        kind: 'pond',
      });
    }
  }

  // 2) Creekside bank spots (upstream & downstream of the bridge, both banks as candidates!)
  const creek = parcel.creek;
  if (creek?.centerline?.length) {
    const bridgeX = parcel.bridge?.position?.[0] ?? 0;
    const bridgeY = parcel.bridge?.position?.[1] ?? 0;
    const rows = creek.centerline;
    const fracCandidates = [0.22, 0.78, 0.36, 0.64, 0.14, 0.86, 0.48];
    const maxTotal = parcel.pond ? 5 : 4;
    for (const frac of fracCandidates) {
      if (spots.length >= maxTotal) break;
      const r = rows[Math.min(rows.length - 1, Math.max(0, Math.floor(rows.length * frac)))];
      if (!r) continue;
      if (creek.orientation === 'ew') {
        const rx = r.x ?? 0;
        const ry = r.y ?? 0;
        if (Math.abs(rx - bridgeX) < 5.0) continue;
        // Try south bank first, then north bank
        const southY = (r.bottomY ?? ry + 3) + 1.18;
        const northY = (r.topY ?? ry - 3) - 1.18;
        pushSpot([rx, southY], [rx, ry, -0.36], 'creek', 3.6);
        if (spots.length < maxTotal) {
          pushSpot([rx, northY], [rx, ry, -0.36], 'creek', 3.6);
        }
      } else {
        const rx = r.x ?? 0;
        const ry = r.y ?? 0;
        if (Math.abs(ry - bridgeY) < 5.0) continue;
        // Try east bank first, then west bank
        const eastX = (r.rightX ?? rx + 3) + 1.18;
        const westX = (r.leftX ?? rx - 3) - 1.18;
        pushSpot([eastX, ry], [rx, ry, -0.36], 'creek', 3.6);
        if (spots.length < maxTotal) {
          pushSpot([westX, ry], [rx, ry, -0.36], 'creek', 3.6);
        }
      }
    }
    // Creek-only fallback if strict checks found 0
    if (spots.length === 0) {
      const bestRow =
        creek.centerline.find((r) => Math.abs((r.y ?? 0) - bridgeY) > 6.5 && Math.abs(r.y ?? 0) < 12) ||
        creek.centerline[Math.floor(creek.centerline.length * 0.35)];
      if (bestRow) {
        if (creek.orientation === 'ew') {
          const bx = bestRow.x ?? 0;
          const by = (bestRow.bottomY ?? bestRow.y + 3) + 1.15;
          spots.push({
            id: 'fish_spot_0',
            spotIndex: 0,
            bankPt: [bx, by, 0],
            bobberPt: [bx, bestRow.y ?? 0, -0.36],
            kind: 'creek',
          });
        } else {
          const bx = (bestRow.rightX ?? bestRow.x + 3) + 1.15;
          const by = bestRow.y ?? 0;
          spots.push({
            id: 'fish_spot_0',
            spotIndex: 0,
            bankPt: [bx, by, 0],
            bobberPt: [bestRow.x ?? 0, by, -0.36],
            kind: 'creek',
          });
        }
      }
    }
  }

  fishingSpotsCache.set(parcel, spots);
  return spots;
}

/**
 * Resolves the primary dry, picturesque pondside or creekside bank spot & matching water bobber target
 * so fishing farmers always stand on dry ground and cast straight out into open water!
 */
export function findFishingSpot(parcel) {
  return findFishingSpots(parcel)[0] || null;
}

/**
 * Builds a dry ground walking route between the Roadside Farm Stand and the pond/creek fishing bank,
 * automatically crossing the farm's arched bridge whenever they sit on opposite sides of the creek!
 */
function buildFishingTripWaypoints(parcel, spot) {
  const standPt =
    parcel.farmstand?.frontPoint ||
    parcel.farmstand?.position ||
    parcel.farmers?.[0]?.home ||
    [0, 0];
  const a = [standPt[0], standPt[1], 0, 0];
  // Always route to a dried bank so the last steps never bury feet in the pond rim.
  const dryBank = pushPointOffWater(parcel, [spot.bankPt[0], spot.bankPt[1], 0, 0], 0, 0.95);
  const b = [dryBank[0], dryBank[1], 0, 0];

  return buildDryRouteBetween(parcel, a, b);
}

function sampleFishingWaypoints(pts, distTarget, forward) {
  const segLens = [];
  let totalDist = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    segLens.push(d);
    totalDist += d;
  }
  let rem = Math.max(0, Math.min(totalDist, distTarget));
  let idx = 0;
  while (idx < segLens.length - 1 && rem > segLens[idx]) {
    rem -= segLens[idx];
    idx++;
  }
  const len = segLens[idx] || 1;
  const f = Math.max(0, Math.min(1, rem / len));
  const p0 = pts[idx];
  const p1 = pts[idx + 1];
  const x = lerp(p0[0], p1[0], f);
  const y = lerp(p0[1], p1[1], f);
  const z = lerp(p0[2] || 0, p1[2] || 0, f);
  const dx = forward ? p1[0] - p0[0] : p0[0] - p1[0];
  const dy = forward ? p1[1] - p0[1] : p0[1] - p1[1];
  const dLen = Math.hypot(dx, dy) || 1;
  const ux = dx / dLen;
  const uy = dy / dLen;
  const screenDx = 0.866 * ux - 0.5 * uy;
  const screenToward = 0.5 * ux + 0.866 * uy;
  return {
    pos: [x, y, z],
    facing: screenDx >= -0.02 ? 1 : -1,
    backView: screenToward < -0.58,
    profileAmt: Math.max(0, Math.min(1, (Math.abs(screenDx) - 0.35) / 0.55)),
    screenHeading: Math.atan2(screenToward, screenDx),
    isBridge: !!(p0[3] || p1[3] || z > 0.14),
    totalDist,
  };
}

/**
 * Evaluates a full physical warm-weather fishing trip:
 *   1. Walk along dry paths (and bridge if needed) from the Farm Stand -> Pond/Creek bank!
 *   2. Cast line & fish by the water until a fish nibbles & leaps onto the line (`catchingFish`)!
 *   3. Walk all the way back carrying the fresh fish basket (`carryingGood: 'fish'`) -> Roadside Farm Stand!
 *   4. Drop off the caught fish at the Farm Stand (`workPhase: 'stocking_fish'`) so customers can buy it!
 */
function evaluateFishingState(parcel, timeSec, farmer, { forceFishing = false, breakShare = 0.55, spotIndex = 0 } = {}) {
  const spots = findFishingSpots(parcel);
  const spot = spots.length > 0 ? spots[spotIndex % spots.length] : null;
  if (!spot) return null;
  const bobberPt = spot.bobberPt;
  // Re-dry every frame so cached / older spots still stand clear of the raised pond rim.
  const dryBank = pushPointOffWater(parcel, [spot.bankPt[0], spot.bankPt[1], 0, 0], 0, 0.95);
  const bankPt = [dryBank[0], dryBank[1], 0];
  const tripPts = buildFishingTripWaypoints(parcel, { ...spot, bankPt });
  let totalDist = 0;
  for (let i = 0; i < tripPts.length - 1; i++) {
    totalDist += Math.hypot(tripPts[i + 1][0] - tripPts[i][0], tripPts[i + 1][1] - tripPts[i][1]);
  }

  const walkSpeed = 1.48;
  const walkDur = Math.max(3.2, totalDist / walkSpeed);
  const fishDur = forceFishing ? 9.5 : Math.max(10.0, 14.5 - (1 - breakShare) * 3.5);
  // Outside forced preview, diligent farmers tend longer at the Farm Stand between fishing trips
  // while laid-back anglers head back to the pond sooner — all within ONE continuous physical loop!
  const dropDur = forceFishing ? 2.6 : Math.max(4.5, 16.0 - breakShare * 10.5);
  const tripSec = walkDur + fishDur + walkDur + dropDur;

  // During forced preview, phase cleanly near the pond arrival so you immediately see the walk-up -> cast -> catch -> walk to Stand!
  const phaseOffset = forceFishing
    ? Math.max(0, walkDur - 1.6)
    : ((farmer.phase || 0) * tripSec) % tripSec;
  const totalT = timeSec + phaseOffset;
  const tripIdx = Math.floor(totalT / tripSec);
  const t = ((totalT % tripSec) + tripSec) % tripSec;

  // Phase 1: Walking from Roadside Farm Stand -> Pond/Creek fishing bank!
  if (t < walkDur) {
    const f = t / walkDur;
    const s = sampleFishingWaypoints(tripPts, f * totalDist, true);
    return {
      ...s,
      walkCycle: timeSec * 6.8,
      strideAmp: 0.92,
      speed: walkSpeed,
      state: 'walking',
      fishingPhase: 'walk_to_pond',
      fishingSpotId: spot.id,
      fishingSpotIndex: spot.spotIndex,
      carryingGood: null,
      visible: true,
      opacity: 1,
      dwellProgress: 0,
    };
  }

  // Phase 2: Fishing at the pond/creek bank until catching a leaping fish!
  if (t < walkDur + fishDur) {
    const inFishT = t - walkDur;
    const dx = bobberPt[0] - bankPt[0];
    const dy = bobberPt[1] - bankPt[1];
    const dLen = Math.hypot(dx, dy) || 1;
    const ux = dx / dLen;
    const uy = dy / dLen;
    const screenDx = 0.866 * ux - 0.5 * uy;
    const screenToward = 0.5 * ux + 0.866 * uy;
    const facing = screenDx >= 0 ? 1 : -1;
    const backView = screenToward < -0.52;
    const profileAmt = Math.max(0, Math.min(1, (Math.abs(screenDx) - 0.25) / 0.58));
    const screenHeading = Math.atan2(screenToward, screenDx);

    const nibbleStart = fishDur - 3.1;
    const catchStart = fishDur - 1.6;
    const nibbling = inFishT >= nibbleStart && inFishT < catchStart;
    const catchingFish = inFishT >= catchStart;
    const fishPhase = catchingFish ? Math.min(1, (inFishT - catchStart) / 1.6) : 0;

    return {
      pos: bankPt,
      facing,
      backView,
      profileAmt,
      screenHeading,
      headingRad: Math.atan2(uy, ux),
      isBridge: false,
      walkCycle: 0,
      strideAmp: 0,
      speed: 0,
      state: 'fishing',
      fishingPhase: 'fishing',
      fishingSpotId: spot.id,
      fishingSpotIndex: spot.spotIndex,
      fishPhase,
      nibbling,
      catchingFish,
      fishCatchCycle: tripIdx,
      bobberPos: bobberPt,
      carryingGood: null,
      visible: true,
      opacity: 1,
      dwellProgress: inFishT / fishDur,
    };
  }

  // Phase 3: Walking back carrying the caught fish basket -> Roadside Farm Stand!
  if (t < walkDur + fishDur + walkDur) {
    const f = (t - walkDur - fishDur) / walkDur;
    const s = sampleFishingWaypoints(tripPts, (1 - f) * totalDist, false);
    return {
      ...s,
      walkCycle: timeSec * 6.5,
      strideAmp: 0.9,
      speed: walkSpeed,
      state: 'walking',
      fishingPhase: 'walk_to_stand',
      carryingGood: 'fish',
      visible: true,
      opacity: 1,
      dwellProgress: 0,
    };
  }

  // Phase 4: Dropping off fresh caught fish onto the Roadside Farm Stand shelf!
  const standSample = sampleFishingWaypoints(tripPts, 0, true);
  return {
    ...standSample,
    walkCycle: 0,
    strideAmp: 0,
    speed: 0,
    state: 'tending',
    fishingPhase: 'stocking_fish',
    workPhase: 'stocking_fish',
    fishDeliveryCycle: tripIdx,
    carryingGood: 'fish',
    visible: true,
    opacity: 1,
    dwellProgress: (t - (walkDur + fishDur + walkDur)) / dropDur,
  };
}

/**
 * Finds the parcel's riverside cedar bench (`dock_creek`) and computes exact deck approach,
 * step-up waypoints, seated position, and water-facing heading so farmers can stroll over
 * and sit comfortably facing the creek!
 */
/** Cross-system bench seat claims from villagers (and similar) for the latest evaluated frame. */
const notedBenchSeatClaims = new WeakMap(); // parcel -> Set<'left'|'right'>

export function noteBenchSeatClaims(parcel, seats) {
  if (!parcel) return;
  notedBenchSeatClaims.set(parcel, new Set(seats || []));
}

export function getNotedBenchSeatClaims(parcel) {
  return notedBenchSeatClaims.get(parcel) || new Set();
}

export function findRiversideBench(parcel) {
  const dock = parcel?.objects?.find((o) => o.assetId === 'dock_creek');
  if (!dock || !dock.position) return null;
  const origin = dock.position;
  const h = dock.heading ?? 0;
  // Standalone 2-seater cedar park bench sitting directly on the ground (local +Y faces creek; -Y is behind backrest!)
  // Farmers & villagers ALWAYS walk cleanly behind & wide around the side/front of the bench, stopping right IN FRONT
  // of the seat edge (ly = 0.36 vs seat front lip 0.32) so nobody ever walks ONTO the wooden bench before sitting!
  const approachPt = localToWorld(origin, h, [0, -1.55, 0]);
  const approachLeftPt = localToWorld(origin, h, [-1.18, -1.58, 0]);
  const approachRightPt = localToWorld(origin, h, [1.18, -1.58, 0]);
  const sideStepPt = localToWorld(origin, h, [1.62, -0.78, 0]);
  const frontCornerPt = localToWorld(origin, h, [1.62, 0.78, 0]);
  const frontSeatPt = localToWorld(origin, h, [0.0, 0.74, 0]);
  const seatPt = localToWorld(origin, h, [0.0, 0.12, 0.02]);
  // Roomy side-by-side seats on the 2.12m cedar bench (never share center — left enters via -X, right via +X!)
  const sideStepLeftPt = localToWorld(origin, h, [-1.62, -0.78, 0]);
  const frontCornerLeftPt = localToWorld(origin, h, [-1.62, 0.78, 0]);
  const frontSeatLeftPt = localToWorld(origin, h, [-0.52, 0.74, 0]);
  const seatLeftPt = localToWorld(origin, h, [-0.52, 0.12, 0.02]);
  const frontSeatRightPt = localToWorld(origin, h, [0.52, 0.74, 0]);
  const seatRightPt = localToWorld(origin, h, [0.52, 0.12, 0.02]);
  const fwdX = -Math.sin(h);
  const fwdY = Math.cos(h);
  const screenDx = 0.866 * fwdX - 0.5 * fwdY;
  const screenToward = 0.5 * fwdX + 0.866 * fwdY;
  return {
    dock,
    origin,
    heading: h,
    approachPt: [approachPt[0], approachPt[1], 0, 0],
    approachLeftPt: [approachLeftPt[0], approachLeftPt[1], 0, 0],
    approachRightPt: [approachRightPt[0], approachRightPt[1], 0, 0],
    sideStepPt: [sideStepPt[0], sideStepPt[1], 0, 0],
    frontCornerPt: [frontCornerPt[0], frontCornerPt[1], 0, 0],
    frontSeatPt: [frontSeatPt[0], frontSeatPt[1], 0, 0],
    deckEntryPts: [
      [sideStepPt[0], sideStepPt[1], 0, 0],
      [frontCornerPt[0], frontCornerPt[1], 0, 0],
      [frontSeatPt[0], frontSeatPt[1], 0, 0],
      [seatPt[0], seatPt[1], 0.02, 0],
    ],
    deckEntryLeftPts: [
      [sideStepLeftPt[0], sideStepLeftPt[1], 0, 0],
      [frontCornerLeftPt[0], frontCornerLeftPt[1], 0, 0],
      [frontSeatLeftPt[0], frontSeatLeftPt[1], 0, 0],
      [seatLeftPt[0], seatLeftPt[1], 0.02, 0],
    ],
    deckEntryRightPts: [
      [sideStepPt[0], sideStepPt[1], 0, 0],
      [frontCornerPt[0], frontCornerPt[1], 0, 0],
      [frontSeatRightPt[0], frontSeatRightPt[1], 0, 0],
      [seatRightPt[0], seatRightPt[1], 0.02, 0],
    ],
    seatPt: [seatPt[0], seatPt[1], 0.02],
    seatLeftPt: [seatLeftPt[0], seatLeftPt[1], 0.02],
    seatRightPt: [seatRightPt[0], seatRightPt[1], 0.02],
    facing: screenDx >= -0.02 ? 1 : -1,
    backView: screenToward < -0.58,
    profileAmt: Math.max(0, Math.min(1, (Math.abs(screenDx) - 0.35) / 0.55)),
    screenHeading: Math.atan2(screenToward, screenDx),
    fwd: [fwdX, fwdY],
  };
}

/**
 * Builds a dry ground walking route between any two land points, crossing the parcel's
 * arched bridge whenever they sit on opposite sides of the creek and curving around the pond & bench!
 */
const enclosureInfoCache = new WeakMap();

/**
 * Computes exact stone-wall / timber-fence OBB geometry and blue-gate passage points
 * for a parcel's primary enclosed farm so dynamic farmer routes (bench breaks, fishing,
 * pet cuddles, social encounters, and obstacle slides) NEVER walk through stone walls or fences!
 */
function getPrimaryEnclosureInfo(parcel) {
  if (!parcel) return null;
  if (enclosureInfoCache.has(parcel)) return enclosureInfoCache.get(parcel);

  const wallObjs = (parcel.objects || []).filter(
    (o) => (o.assetId === 'wall_stone' || o.assetId === 'fence_timber') && o.position
  );
  if (wallObjs.length === 0) {
    enclosureInfoCache.set(parcel, null);
    return null;
  }

  const wallSegments = wallObjs.map((w) => {
    const h = w.heading || 0;
    const bw = w.width ?? (w.assetId === 'wall_stone' ? 3.4 : 3.2);
    const bd = w.depth ?? (w.assetId === 'wall_stone' ? 0.72 : 0.45);
    return {
      id: w.id || `${w.assetId}_${w.position[0].toFixed(1)}`,
      cx: w.position[0],
      cy: w.position[1],
      cosH: Math.cos(-h),
      sinH: Math.sin(-h),
      cosP: Math.cos(h),
      sinP: Math.sin(h),
      hw: bw * 0.5 + 0.42,
      hd: bd * 0.5 + 0.42,
    };
  });

  const fa = (parcel.farmAreas || []).find(
    (a) => a && a.role === 'primary' && a.center && a.w && a.d
  );
  const gateObj = (parcel.objects || []).find(
    (o) => (o.assetId === 'gate_orchard' || o.assetId === 'gate_timber') && o.position
  );

  // Gate throat: wall OBBs intentionally overlap the opening visually; carve a walkable corridor
  // so steering / dry routes thread the blue gate instead of clipping the corner posts.
  let inGateCorridor = () => false;
  if (fa && gateObj?.position) {
    const h0 = fa.heading || 0;
    const cosH0 = Math.cos(-h0);
    const sinH0 = Math.sin(-h0);
    const hw0 = fa.w * 0.5;
    const hd0 = fa.d * 0.5;
    const cx0 = fa.center[0];
    const cy0 = fa.center[1];
    const gdx = gateObj.position[0] - cx0;
    const gdy = gateObj.position[1] - cy0;
    const gu0 = gdx * cosH0 - gdy * sinH0;
    const gv0 = gdx * sinH0 + gdy * cosH0;
    const dN0 = Math.abs(gv0 + hd0);
    const dS0 = Math.abs(gv0 - hd0);
    const dE0 = Math.abs(gu0 - hw0);
    const dW0 = Math.abs(gu0 + hw0);
    const min0 = Math.min(dN0, dS0, dE0, dW0);
    let outU0 = 0;
    let outV0 = 1;
    if (min0 === dN0) {
      outU0 = 0;
      outV0 = -1;
    } else if (min0 === dS0) {
      outU0 = 0;
      outV0 = 1;
    } else if (min0 === dE0) {
      outU0 = 1;
      outV0 = 0;
    } else {
      outU0 = -1;
      outV0 = 0;
    }
    const halfOpen = Math.max(1.45, (gateObj.width ?? 2.8) * 0.55);
    inGateCorridor = (px, py) => {
      const dx = px - cx0;
      const dy = py - cy0;
      const u = dx * cosH0 - dy * sinH0;
      const v = dx * sinH0 + dy * cosH0;
      const depth = (u - gu0) * outU0 + (v - gv0) * outV0;
      const along = Math.abs((u - gu0) * -outV0 + (v - gv0) * outU0);
      return along <= halfOpen && depth >= -2.75 && depth <= 3.45;
    };
  }

  const pointHitsWall = (px, py, extraPad = 0) => {
    if (inGateCorridor(px, py)) return false;
    for (const w of wallSegments) {
      const dx = px - w.cx;
      const dy = py - w.cy;
      const u = dx * w.cosH - dy * w.sinH;
      const v = dx * w.sinH + dy * w.cosH;
      if (Math.abs(u) < w.hw + extraPad && Math.abs(v) < w.hd + extraPad) return true;
    }
    return false;
  };

  const segmentHitsWall = (a, b, extraPad = 0) => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(2, Math.ceil(d / 0.28));
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      if (pointHitsWall(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, extraPad)) {
        return true;
      }
    }
    return false;
  };

  // Open-segment wall test (skips endpoints) so a farmer already brushing a wall can still
  // discover a clean exterior detour instead of every candidate failing at the start sample.
  const openSegmentHitsWall = (a, b, extraPad = 0) => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(3, Math.ceil(d / 0.28));
    for (let i = 1; i < steps; i++) {
      const f = i / steps;
      if (pointHitsWall(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, extraPad)) {
        return true;
      }
    }
    return false;
  };

  const pushPointOffWalls = (pt, extraPad = 0.1) => {
    if (!pt) return pt;
    if (inGateCorridor(pt[0], pt[1])) return [pt[0], pt[1], pt[2] || 0, pt[3] || 0];
    let x = pt[0];
    let y = pt[1];
    for (let iter = 0; iter < 5; iter++) {
      let moved = false;
      for (const w of wallSegments) {
        const dx = x - w.cx;
        const dy = y - w.cy;
        const u = dx * w.cosH - dy * w.sinH;
        const v = dx * w.sinH + dy * w.cosH;
        const limU = w.hw + extraPad;
        const limV = w.hd + extraPad;
        if (Math.abs(u) < limU && Math.abs(v) < limV) {
          moved = true;
          const penU = limU + 0.05 - Math.abs(u);
          const penV = limV + 0.05 - Math.abs(v);
          let outU = u;
          let outV = v;
          if (penV <= penU) outV = (v >= 0 ? 1 : -1) * (limV + 0.05);
          else outU = (u >= 0 ? 1 : -1) * (limU + 0.05);
          x = w.cx + outU * w.cosP - outV * w.sinP;
          y = w.cy + outU * w.sinP + outV * w.cosP;
        }
      }
      if (!moved) break;
    }
    return [x, y, pt[2] || 0, pt[3] || 0];
  };

  let info = {
    wallSegments,
    pointHitsWall,
    segmentHitsWall,
    openSegmentHitsWall,
    pushPointOffWalls,
    inGateCorridor,
    hasBox: false,
  };

  if (fa) {
    const h = fa.heading || 0;
    const cosH = Math.cos(-h);
    const sinH = Math.sin(-h);
    const cosP = Math.cos(h);
    const sinP = Math.sin(h);
    const hw = fa.w * 0.5;
    const hd = fa.d * 0.5;
    const cx = fa.center[0];
    const cy = fa.center[1];

    const toLocal = (pt) => {
      const dx = pt[0] - cx;
      const dy = pt[1] - cy;
      return [dx * cosH - dy * sinH, dx * sinH + dy * cosH];
    };
    const toWorld = (u, v) => [cx + u * cosP - v * sinP, cy + u * sinP + v * cosP, 0, 0];
    const isInside = (pt, margin = 0) => {
      const [u, v] = toLocal(pt);
      return Math.abs(u) < hw + margin && Math.abs(v) < hd + margin;
    };

    const gPos = gateObj?.position || fa.accessPoint || toWorld(0, hd);
    const [gu, gv] = toLocal(gPos);
    // Determine which side of the enclosure holds the gate to compute exact gateInside / gateOutside
    const dN = Math.abs(gv + hd);
    const dS = Math.abs(gv - hd);
    const dE = Math.abs(gu - hw);
    const dW = Math.abs(gu + hw);
    const minSide = Math.min(dN, dS, dE, dW);
    let outU = 0;
    let outV = 1;
    if (minSide === dN) {
      outU = 0;
      outV = -1;
    } else if (minSide === dS) {
      outU = 0;
      outV = 1;
    } else if (minSide === dE) {
      outU = 1;
      outV = 0;
    } else {
      outU = -1;
      outV = 0;
    }
    const gatePt = [gPos[0], gPos[1], 0, 0];
    // Long approach on the gate axis so walkers square up before the posts (not the corner + crate pinch)
    const gateApproachOutside = toWorld(gu + outU * 3.15, gv + outV * 3.15);
    const gateOutside = toWorld(gu + outU * 2.05, gv + outV * 2.05);
    const gateInside = toWorld(gu - outU * 1.85, gv - outV * 1.85);

    // Generous exterior clearance so corner/mid waypoints sit past overlapping wall OBBs + tree trunks
    const pad = 2.45;
    const midPad = 2.55;
    const extCorners = [
      toWorld(-(hw + pad), -(hd + pad)), // 0: NW
      toWorld(hw + pad, -(hd + pad)), // 1: NE
      toWorld(hw + pad, hd + pad), // 2: SE
      toWorld(-(hw + pad), hd + pad), // 3: SW
    ];
    const extMids = [
      toWorld(0, -(hd + midPad)), // N
      toWorld(hw + midPad, 0), // E
      toWorld(0, hd + midPad), // S
      toWorld(-(hw + midPad), 0), // W
    ];
    const ringPts = [...extCorners, ...extMids, gateOutside, gateApproachOutside];

    const routeAroundOutside = (fromPt, toPt) => {
      const a0 = pushPointOffWalls(fromPt, 0.12);
      const b0 = pushPointOffWalls(toPt, 0.12);
      if (!openSegmentHitsWall(a0, b0, 0.08) && !segmentHitsWall(a0, b0, 0.02)) return [];
      const candidates = [];
      const scorePath = (wps) => {
        let len = 0;
        let pen = 0;
        let prev = a0;
        for (const wp of [...wps, b0]) {
          len += Math.hypot(wp[0] - prev[0], wp[1] - prev[1]);
          if (parcel.creek && isPointInWater(parcel.creek, wp, 0.5)) pen += 60;
          if (isPointInPond(parcel, wp[0], wp[1], 0.6)) pen += 35;
          prev = wp;
        }
        return len + pen;
      };
      const pathClear = (wps) => {
        let prev = a0;
        for (const wp of [...wps, b0]) {
          if (openSegmentHitsWall(prev, wp, 0.08)) return false;
          prev = wp;
        }
        return true;
      };

      // 1-waypoint detours (corners, mid-sides, and the blue-gate exterior)
      for (const c of ringPts) {
        if (pathClear([c])) candidates.push({ pts: [c], score: scorePath([c]) });
      }
      // 2-waypoint perimeter detours (adjacent ring corners + mid combos)
      for (let i = 0; i < 4; i++) {
        for (const step of [1, 3]) {
          const j = (i + step) % 4;
          const c1 = extCorners[i];
          const c2 = extCorners[j];
          if (pathClear([c1, c2])) candidates.push({ pts: [c1, c2], score: scorePath([c1, c2]) });
          const m1 = extMids[i];
          const m2 = extMids[j];
          if (pathClear([m1, m2])) candidates.push({ pts: [m1, m2], score: scorePath([m1, m2]) });
          if (pathClear([c1, m2])) candidates.push({ pts: [c1, m2], score: scorePath([c1, m2]) });
          if (pathClear([m1, c2])) candidates.push({ pts: [m1, c2], score: scorePath([m1, c2]) });
        }
      }
      // 3-corner long-way around when the short side is blocked (tree / pond / rock pinch)
      for (let i = 0; i < 4; i++) {
        const c1 = extCorners[i];
        const c2 = extCorners[(i + 1) % 4];
        const c3 = extCorners[(i + 2) % 4];
        if (pathClear([c1, c2, c3])) {
          candidates.push({ pts: [c1, c2, c3], score: scorePath([c1, c2, c3]) + 4 });
        }
      }
      // Always consider blue-gate exterior as a hub (known clear passage around the enclosure)
      if (pathClear([gateOutside])) {
        candidates.push({ pts: [gateOutside], score: scorePath([gateOutside]) + 1.5 });
      }
      for (const c of extCorners) {
        if (pathClear([gateOutside, c])) {
          candidates.push({ pts: [gateOutside, c], score: scorePath([gateOutside, c]) + 2 });
        }
        if (pathClear([c, gateOutside])) {
          candidates.push({ pts: [c, gateOutside], score: scorePath([c, gateOutside]) + 2 });
        }
      }

      if (candidates.length === 0) {
        // Hard fallback: force the long perimeter via gate so routes NEVER cut through stone/timber
        return [gateOutside, ...extCorners.filter((_, i) => i % 2 === 0)].slice(0, 3);
      }
      candidates.sort((x, y) => x.score - y.score);
      return candidates[0].pts;
    };

    info = {
      ...info,
      hasBox: true,
      center: [cx, cy],
      hw,
      hd,
      toLocal,
      toWorld,
      isInside,
      gatePt,
      gateOutside,
      gateInside,
      gateApproachOutside,
      inGateCorridor,
      extCorners,
      extMids,
      routeAroundOutside,
    };
  }

  enclosureInfoCache.set(parcel, info);
  return info;
}

/**
 * Builds a clean dry-ground waypoint polyline between two world positions,
 * routing strictly through the blue gate when entering/exiting a stone-walled or
 * timber-fenced enclosure, curving around exterior walls, ponds & benches, and
 * crossing the bridge when the points lie on opposite banks of the creek.
 */
function creekSideOf(creek, pt) {
  if (!creek?.centerline?.length || !pt) return 0;
  if (creek.orientation === 'ew') {
    return pt[1] - creekAtX(creek, pt[0]).y;
  }
  return pt[0] - creekAtY(creek, pt[1]).x;
}

function pushPointOffWater(parcel, pt, preferSide = 0, pad = 0.65) {
  if (!parcel || !pt) return pt;
  let x = pt[0];
  let y = pt[1];
  const creek = parcel.creek;
  const pond = parcel.pond;
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    if (creek && isPointInWater(creek, [x, y], pad)) {
      if (creek.orientation === 'ew') {
        const row = creekAtX(creek, x);
        const sgn = preferSide !== 0 ? (preferSide >= 0 ? 1 : -1) : y >= row.y ? 1 : -1;
        y = sgn >= 0 ? row.bottomY + pad + 0.14 : row.topY - pad - 0.14;
      } else {
        const row = creekAtY(creek, y);
        const sgn = preferSide !== 0 ? (preferSide >= 0 ? 1 : -1) : x >= row.x ? 1 : -1;
        x = sgn >= 0 ? row.rightX + pad + 0.14 : row.leftX - pad - 0.14;
      }
      moved = true;
    }
    if (pond && pond.center && isPointInPond(pond, [x, y], pad)) {
      const cx = pond.center[0];
      const cy = pond.center[1];
      const ang = -(pond.angle || 0);
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      let dx = x - cx;
      let dy = y - cy;
      if (Math.hypot(dx, dy) < 0.05) {
        if (creek?.orientation === 'ew') dy = preferSide >= 0 ? 1 : -1;
        else dx = preferSide >= 0 ? 1 : -1;
      }
      const lx = dx * c - dy * s;
      const ly = dx * s + dy * c;
      const rx = (pond.rx || 3.8) * 1.14 + pad + 0.14;
      const ry = (pond.ry || 3.0) * 1.14 + pad + 0.14;
      const q = (lx * lx) / (rx * rx) + (ly * ly) / (ry * ry);
      if (q < 1.0) {
        const sc = q > 1e-6 ? 1.03 / Math.sqrt(q) : 1.03;
        const nlx = q > 1e-6 ? lx * sc : rx;
        const nly = q > 1e-6 ? ly * sc : 0;
        const cp = Math.cos(pond.angle || 0);
        const sp = Math.sin(pond.angle || 0);
        x = cx + nlx * cp - nly * sp;
        y = cy + nlx * sp + nly * cp;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return [x, y, pt[2] || 0, pt[3] || 0];
}

function buildFarmerPondArc(parcel, fromPt, toPt, pad = 1.05, enc = null) {
  const pond = parcel?.pond;
  if (!pond?.center) return null;
  const creek = parcel?.creek;
  const cx = pond.center[0];
  const cy = pond.center[1];
  const ang = pond.angle || 0;
  const cNeg = Math.cos(-ang);
  const sNeg = Math.sin(-ang);
  const cPos = Math.cos(ang);
  const sPos = Math.sin(ang);
  const Rx = (pond.rx || 3.8) * 1.15 + pad;
  const Ry = (pond.ry || 3.0) * 1.15 + pad;
  const fx = (fromPt[0] - cx) * cNeg - (fromPt[1] - cy) * sNeg;
  const fy = (fromPt[0] - cx) * sNeg + (fromPt[1] - cy) * cNeg;
  const tx = (toPt[0] - cx) * cNeg - (toPt[1] - cy) * sNeg;
  const ty = (toPt[0] - cx) * sNeg + (toPt[1] - cy) * cNeg;
  const a1 = Math.atan2(fy / Ry, fx / Rx);
  const a2 = Math.atan2(ty / Ry, tx / Rx);
  const TWO_PI = Math.PI * 2;
  const dCCW = (((a2 - a1) % TWO_PI) + TWO_PI) % TWO_PI;
  const dCW = dCCW - TWO_PI;

  let bestArc = null;
  let bestScore = Infinity;
  for (const delta of [dCCW, dCW]) {
    const steps = Math.max(2, Math.min(7, Math.ceil(Math.abs(delta) / 0.6)));
    const arcPts = [];
    let penalty = 0;
    for (let k = 0; k <= steps; k++) {
      const th = a1 + (delta * k) / steps;
      const lx = Math.cos(th) * Rx;
      const ly = Math.sin(th) * Ry;
      const wx = cx + lx * cPos - ly * sPos;
      const wy = cy + lx * sPos + ly * cPos;
      if (Math.hypot(wx - fromPt[0], wy - fromPt[1]) < 0.65) continue;
      if (Math.hypot(wx - toPt[0], wy - toPt[1]) < 0.65) continue;
      if (creek && isPointInWater(creek, [wx, wy], 0.45)) penalty += 200;
      arcPts.push([wx, wy, 0, 0]);
    }
    if (!arcPts.length) continue;
    let prev = fromPt;
    let dist = 0;
    for (const ap of arcPts) {
      dist += Math.hypot(ap[0] - prev[0], ap[1] - prev[1]);
      if (enc && enc.segmentHitsWall(prev, ap)) penalty += 150;
      prev = ap;
    }
    dist += Math.hypot(toPt[0] - prev[0], toPt[1] - prev[1]);
    if (enc && enc.segmentHitsWall(prev, toPt)) penalty += 150;
    const score = dist + penalty;
    if (score < bestScore) {
      bestScore = score;
      bestArc = arcPts;
    }
  }
  return bestArc;
}

function buildDryRouteBetween(parcel, startPt, targetPt) {
  const bridge = parcel?.bridge;
  const creek = parcel?.creek;
  const enc = getPrimaryEnclosureInfo(parcel);
  const rawSideA = creek ? creekSideOf(creek, startPt) : 0;
  const rawSideB = creek ? creekSideOf(creek, targetPt) : 0;
  let a = [startPt[0], startPt[1], startPt[2] || 0, startPt[3] || 0];
  let bRaw = [targetPt[0], targetPt[1], targetPt[2] || 0, 0];
  // Nudge endpoints clear of stone/timber OBBs so exterior detours can start cleanly
  if (enc?.pushPointOffWalls) {
    a = enc.pushPointOffWalls(a, 0.12);
    bRaw = enc.pushPointOffWalls(bRaw, 0.12);
  }
  const b =
    (creek && isPointInWater(creek, bRaw, 0.35)) || (parcel?.pond?.center && isPointInPond(parcel.pond, bRaw, 0.35))
      ? pushPointOffWater(parcel, bRaw, rawSideB || rawSideA || 1, 0.55)
      : bRaw;
  const pts = [a];
  const benchObj = parcel?.objects?.find((o) => o.assetId === 'dock_creek');

  const pushDirectSafe = (fromPt, toPt) => {
    const pond = parcel?.pond;
    const segLen = Math.hypot(toPt[0] - fromPt[0], toPt[1] - fromPt[1]);
    const sideFrom = creek ? creekSideOf(creek, fromPt) : 0;
    const sideTo = creek ? creekSideOf(creek, toPt) : 0;
    const bankSign =
      Math.abs(sideFrom) >= Math.abs(sideTo)
        ? sideFrom >= 0
          ? 1
          : -1
        : sideTo >= 0
          ? 1
          : -1;

    // 1. Check ENTIRE segment against meandering creek bends AND meadow/basin ponds so routes hug dry banks!
    if (segLen > 0.65 && (creek || pond?.center)) {
      const steps = Math.max(4, Math.min(20, Math.ceil(segLen / 1.0)));
      const wetSamples = [];
      for (let s = 1; s < steps; s++) {
        const f = s / steps;
        const sp = [fromPt[0] + (toPt[0] - fromPt[0]) * f, fromPt[1] + (toPt[1] - fromPt[1]) * f, 0, 0];
        const hitC = Boolean(creek && isPointInWater(creek, sp, 0.48));
        const hitP = Boolean(pond?.center && isPointInPond(pond, sp, 0.52));
        if (hitC || hitP) wetSamples.push({ sp, hitC, hitP });
      }
      if (wetSamples.length > 0) {
        const hitsPond = wetSamples.some((w) => w.hitP);
        let lastAdded = fromPt;
        let shoreAdded = 0;
        if (hitsPond && pond?.center) {
          // Smooth perimeter arc around the pond ellipse (works for both meadow-pond and creek-basin!)
          const arcPts = buildFarmerPondArc(parcel, fromPt, toPt, 1.05, enc);
          if (arcPts && arcPts.length) {
            for (const ap of arcPts) {
              const safeAp =
                creek && isPointInWater(creek, ap, 0.48) ? pushPointOffWater(parcel, ap, bankSign, 0.72) : ap;
              if (!enc || (!enc.segmentHitsWall(lastAdded, safeAp) && !enc.segmentHitsWall(safeAp, toPt))) {
                pts.push(safeAp);
                lastAdded = safeAp;
                shoreAdded++;
              }
            }
          }
          // Arc empty / blocked: force dry bank samples — NEVER leave a wet chord through the pond
          if (shoreAdded === 0) {
            for (const w of wetSamples) {
              if (!w.hitP) continue;
              const dryWp = pushPointOffWater(parcel, w.sp, bankSign, 0.88);
              if (
                Math.hypot(dryWp[0] - lastAdded[0], dryWp[1] - lastAdded[1]) >= 0.7 &&
                Math.hypot(dryWp[0] - toPt[0], dryWp[1] - toPt[1]) >= 0.65 &&
                (!enc || !enc.segmentHitsWall(lastAdded, dryWp, 0.02))
              ) {
                pts.push(dryWp);
                lastAdded = dryWp;
                shoreAdded++;
              }
            }
          }
        } else {
          // Creek bend shoreline hug: project wet samples smoothly onto the dry bank!
          for (const w of wetSamples) {
            const dryWp = pushPointOffWater(parcel, w.sp, bankSign, 0.72);
            if (
              Math.hypot(dryWp[0] - lastAdded[0], dryWp[1] - lastAdded[1]) >= 0.85 &&
              Math.hypot(dryWp[0] - toPt[0], dryWp[1] - toPt[1]) >= 0.75 &&
              (!enc || (!enc.segmentHitsWall(lastAdded, dryWp) && !enc.segmentHitsWall(dryWp, toPt)))
            ) {
              pts.push(dryWp);
              lastAdded = dryWp;
              shoreAdded++;
            }
          }
        }
      }
    }
    // Curve cleanly behind/around the standalone bench so farmers NEVER walk through the backrest!
    if (benchObj && benchObj.position) {
      const bx = benchObj.position[0];
      const by = benchObj.position[1];
      const dx = toPt[0] - fromPt[0];
      const dy = toPt[1] - fromPt[1];
      const len2 = dx * dx + dy * dy;
      if (len2 > 0.25) {
        const tProj = Math.max(0.05, Math.min(0.95, ((bx - fromPt[0]) * dx + (by - fromPt[1]) * dy) / len2));
        const cx = fromPt[0] + dx * tProj;
        const cy = fromPt[1] + dy * tProj;
        if (Math.hypot(cx - bx, cy - by) < 1.48) {
          const bh = benchObj.heading ?? 0;
          const behindPt = localToWorld(benchObj.position, bh, [0, -1.68, 0]);
          const sideL = localToWorld(benchObj.position, bh, [-1.72, -1.25, 0]);
          const sideR = localToWorld(benchObj.position, bh, [1.72, -1.25, 0]);
          const cands = [behindPt, sideL, sideR];
          let best = behindPt;
          let bestD = Infinity;
          for (const cp of cands) {
            const dd = Math.hypot(cp[0] - cx, cp[1] - cy);
            if (dd < bestD) {
              bestD = dd;
              best = cp;
            }
          }
          pts.push([best[0], best[1], 0, 0]);
        }
      }
    }
    // Curve cleanly around the Farm Stand counter so fishing/chore routes NEVER cut through the back wall!
    const standObj = parcel?.farmstand || parcel?.objects?.find((o) => o.assetId === 'farmstand_timber');
    if (standObj && standObj.position) {
      const sh = standObj.heading ?? 0;
      const cosH = Math.cos(-sh);
      const sinH = Math.sin(-sh);
      const cosP = Math.cos(sh);
      const sinP = Math.sin(sh);
      const scx = standObj.position[0] - 0.04 * sinP;
      const scy = standObj.position[1] + 0.04 * cosP;
      const toLocal = (pt) => {
        const dx = pt[0] - scx;
        const dy = pt[1] - scy;
        return [dx * cosH - dy * sinH, dx * sinH + dy * cosH];
      };
      const toWorld = (u, v) => [scx + u * cosP - v * sinP, scy + u * sinP + v * cosP, 0, 0];
      const aL = toLocal(fromPt);
      const bL = toLocal(toPt);
      const hw = 1.88;
      const hd = 1.02;
      let hitsStand = false;
      const segSteps = Math.max(6, Math.ceil(Math.hypot(bL[0] - aL[0], bL[1] - aL[1]) * 3));
      for (let s = 1; s < segSteps; s++) {
        const f = s / segSteps;
        const lu = aL[0] + (bL[0] - aL[0]) * f;
        const lv = aL[1] + (bL[1] - aL[1]) * f;
        if (Math.abs(lu) < hw && Math.abs(lv) < hd) {
          hitsStand = true;
          break;
        }
      }
      if (hitsStand) {
        const cornerU = 2.18;
        const cornerV = 1.24;
        const buildSide = (sgn) => {
          const wps = [];
          const cA = toWorld(sgn * cornerU, aL[1] >= 0 ? cornerV : -cornerV);
          const cB = toWorld(sgn * cornerU, bL[1] >= 0 ? cornerV : -cornerV);
          if (Math.hypot(cA[0] - fromPt[0], cA[1] - fromPt[1]) > 0.35) wps.push(cA);
          if (
            (aL[1] >= 0) !== (bL[1] >= 0) &&
            Math.hypot(cB[0] - toPt[0], cB[1] - toPt[1]) > 0.35
          ) {
            wps.push(cB);
          }
          let total = 0;
          let wet = false;
          let prev = fromPt;
          for (const wp of [...wps, toPt]) {
            total += Math.hypot(wp[0] - prev[0], wp[1] - prev[1]);
            if (isPointInWater(creek, wp, 0.55) || isPointInPond(parcel, wp[0], wp[1], 0.5)) wet = true;
            prev = wp;
          }
          return { wps, total, wet };
        };
        const rightOpt = buildSide(1);
        const leftOpt = buildSide(-1);
        const chosen =
          rightOpt.wet !== leftOpt.wet
            ? rightOpt.wet
              ? leftOpt
              : rightOpt
            : rightOpt.total <= leftOpt.total
              ? rightOpt
              : leftOpt;
        for (const wp of chosen.wps) pts.push(wp);
      }
    }
    // Never finish a dry route on a wet sample — nudge endpoints onto the bank first
    const endPt =
      (creek && isPointInWater(creek, toPt, 0.4)) || (pond?.center && isPointInPond(pond, toPt, 0.42))
        ? pushPointOffWater(parcel, toPt, bankSign, 0.7)
        : toPt;
    pts.push(endPt);
  };

  const pushExteriorSafe = (fromPt, toPt) => {
    const fromClear = enc?.pushPointOffWalls ? enc.pushPointOffWalls(fromPt, 0.1) : fromPt;
    const toClear = enc?.pushPointOffWalls ? enc.pushPointOffWalls(toPt, 0.1) : toPt;
    const hitsWall =
      enc?.hasBox &&
      (enc.segmentHitsWall(fromClear, toClear, 0.05) ||
        (enc.openSegmentHitsWall && enc.openSegmentHitsWall(fromClear, toClear, 0.08)));
    if (hitsWall) {
      const around = enc.routeAroundOutside(fromClear, toClear);
      if (around.length > 0) {
        let curPt = fromClear;
        for (const wp of around) {
          pushDirectSafe(curPt, wp);
          curPt = wp;
        }
        pushDirectSafe(curPt, toClear);
        return;
      }
      // Absolute last resort: walk via blue-gate exterior — never cut a straight line through walls
      if (enc.gateOutside) {
        pushDirectSafe(fromClear, enc.gateOutside);
        pushDirectSafe(enc.gateOutside, toClear);
        return;
      }
    }
    pushDirectSafe(fromClear, toClear);
  };

  const pushPondSafeSeg = (fromPt, toPt) => {
    if (enc?.hasBox) {
      const fromIn = enc.isInside(fromPt, -0.05);
      const toIn = enc.isInside(toPt, -0.05);
      if (fromIn && !toIn) {
        // Exiting the stone-walled / fenced farm: walk cleanly out through the blue gate first!
        pushDirectSafe(fromPt, enc.gateInside);
        pts.push(enc.gatePt);
        pts.push(enc.gateOutside);
        if (enc.gateApproachOutside) pts.push(enc.gateApproachOutside);
        pushExteriorSafe(enc.gateApproachOutside || enc.gateOutside, toPt);
        return;
      }
      if (!fromIn && toIn) {
        // Entering: square up on the long approach, then thread the gate corridor (never the corner post)
        pushExteriorSafe(fromPt, enc.gateApproachOutside || enc.gateOutside);
        if (enc.gateApproachOutside) pts.push(enc.gateOutside);
        pts.push(enc.gatePt);
        pts.push(enc.gateInside);
        pushDirectSafe(enc.gateInside, toPt);
        return;
      }
      if (!fromIn && !toIn) {
        pushExteriorSafe(fromPt, toPt);
        return;
      }
    }
    pushDirectSafe(fromPt, toPt);
  };

  if (bridge && creek && bridge.landingWest && bridge.landingEast) {
    const wL = bridge.landingWest;
    const eL = bridge.landingEast;
    const sideA = creekSideOf(creek, a);
    const sideB = creekSideOf(creek, b);
    const sideW = creekSideOf(creek, wL);
    const startOnBridge =
      a[3] === 1 ||
      (a[2] || 0) > 0.14 ||
      (isPointInWater(creek, a, 0.35) &&
        bridge.position &&
        Math.hypot(a[0] - bridge.position[0], a[1] - bridge.position[1]) < 5.5);
    if (startOnBridge) {
      // Already standing on the bridge deck: smoothly finish walking off onto the landing on `b`'s bank!
      const exitL = sideW * sideB >= 0 ? wL : eL;
      pts[0] = [a[0], a[1], a[2] || 0.42, 1];
      pts.push([exitL[0], exitL[1], 0, 0]);
      pushPondSafeSeg([exitL[0], exitL[1], 0, 0], b);
      return pts;
    }
    if (sideA * sideB < -0.25) {
      const firstL = sideW * sideA >= 0 ? wL : eL;
      const secondL = firstL === wL ? eL : wL;
      const midDeck = [
        (firstL[0] + secondL[0]) * 0.5,
        (firstL[1] + secondL[1]) * 0.5,
        0.52,
        1,
      ];
      pushPondSafeSeg(a, [firstL[0], firstL[1], 0, 0]);
      pts.push(midDeck);
      pts.push([secondL[0], secondL[1], 0, 0]);
      pushPondSafeSeg([secondL[0], secondL[1], 0, 0], b);
      return pts;
    }
  }
  pushPondSafeSeg(a, b);
  return pts;
}

/**
 * Returns whether farmers on this parcel recently shared Vineyard Estate Wine or Greenhouse Sunleaf,
 * boosting Town Square dance-party enthusiasm for both farmers and visiting villagers!
 */
export function getActivePartyDanceBoost(parcel, timeSec = 0) {
  const sim = farmerSimCache.get(parcel);
  if (!sim || !sim.partyBoostUntil) return { active: false, kind: null };
  const active = timeSec < sim.partyBoostUntil && timeSec >= sim.partyBoostUntil - 120;
  return { active, kind: active ? sim.partyKind || 'wine' : null };
}

/**
 * Returns active farmer-to-pet cuddle states on a parcel so `evaluateParcelPets`
 * can smoothly pause the pet and let it turn joyfully toward the farmer!
 */
export function getActivePetCuddles(parcel) {
  const sim = farmerSimCache.get(parcel);
  if (!sim || !sim.petCuddles) return null;
  const out = new Map();
  for (const c of sim.petCuddles) {
    if (!c || !c.petId) continue;
    out.set(c.petId, {
      petId: c.petId,
      farmerIdx: c.farmerIdx,
      farmerName: c.farmerName,
      farmerPos: c.currentFarmerPos || c.originPos,
      progress: c.phase === 'petting' ? Math.max(0, Math.min(1, c.petTimer / Math.max(0.1, c.petDur))) : 0,
    });
  }
  return out.size ? out : null;
}

/**
 * Exports a compact short-term memory snapshot of every farmer's active simulation state
 * (local progress, active bench relaxation break, barn indoor mode) so reloading the page
 * resumes right where the crew left off!
 */
export function exportFarmerSimSnapshot(parcel) {
  const sim = farmerSimCache.get(parcel);
  if (!sim) return null;
  const cloneSquareActor = (a) =>
    a
      ? {
          farmerIdx: a.farmerIdx,
          pts: a.pts,
          totalDist: a.totalDist,
          spotIdx: a.spotIdx,
          spotPos: a.spotPos,
          phase: a.phase,
          dist: a.dist,
          dwellTimer: a.dwellTimer,
          dwellDur: a.dwellDur,
        }
      : null;
  return {
    v: 1,
    savedAtMs: Date.now(),
    lastTime: sim.lastTime,
    localTimes: [...sim.localTimes],
    actualPos: Array.isArray(sim.actualPos)
      ? sim.actualPos.map((p) => (p ? [Number(p[0].toFixed(3)), Number(p[1].toFixed(3))] : null))
      : null,
    barnInsideMode: [...sim.barnInsideMode],
    barnModeCycle: [...sim.barnModeCycle],
    nextBenchAt: sim.nextBenchAt,
    benchRelaxCount: [...sim.benchRelaxCount],
    cuddleSeq: sim.cuddleSeq || 0,
    benchDetour: sim.benchDetour
      ? {
          farmerIdx: sim.benchDetour.farmerIdx,
          pts: sim.benchDetour.pts,
          approachDist: sim.benchDetour.approachDist,
          totalDist: sim.benchDetour.totalDist,
          phase: sim.benchDetour.phase,
          dist: sim.benchDetour.dist,
          sitTimer: sim.benchDetour.sitTimer,
          sitDur: sim.benchDetour.sitDur,
          seatPt: sim.benchDetour.seatPt || null,
          countedRelax: Boolean(sim.benchDetour.countedRelax),
          partner: sim.benchDetour.partner
            ? {
                farmerIdx: sim.benchDetour.partner.farmerIdx,
                pts: sim.benchDetour.partner.pts,
                approachDist: sim.benchDetour.partner.approachDist,
                totalDist: sim.benchDetour.partner.totalDist,
                phase: sim.benchDetour.partner.phase,
                dist: sim.benchDetour.partner.dist,
                sitTimer: sim.benchDetour.partner.sitTimer,
                sitDur: sim.benchDetour.partner.sitDur,
                seatPt: sim.benchDetour.partner.seatPt,
              }
            : null,
        }
      : null,
    squareDetour: sim.squareDetour
      ? {
          ...cloneSquareActor(sim.squareDetour),
          mode: sim.squareDetour.mode || 'dance',
          venueKind: sim.squareDetour.venueKind || 'square',
          danceCenter: Array.isArray(sim.squareDetour.danceCenter)
            ? [...sim.squareDetour.danceCenter]
            : null,
          danceSpots: Array.isArray(sim.squareDetour.danceSpots)
            ? sim.squareDetour.danceSpots.map((p) => [p[0], p[1]])
            : null,
          baseSpotIdx: sim.squareDetour.baseSpotIdx || 0,
          partyBoost: Boolean(sim.squareDetour.partyBoost),
          bigPartyActive: Boolean(sim.squareDetour.bigPartyActive),
          partner: cloneSquareActor(sim.squareDetour.partner),
          extras: Array.isArray(sim.squareDetour.extras)
            ? sim.squareDetour.extras.map(cloneSquareActor).filter(Boolean)
            : [],
        }
      : null,
    craftShareDetour: sim.craftShareDetour
      ? {
          kind: sim.craftShareDetour.kind,
          boosted: Boolean(sim.craftShareDetour.boosted),
          shareDur: sim.craftShareDetour.shareDur,
          host: { ...sim.craftShareDetour.host },
          guest: sim.craftShareDetour.guest ? { ...sim.craftShareDetour.guest } : null,
        }
      : null,
    campfireDetour: sim.campfireDetour
      ? {
          firePos: sim.campfireDetour.firePos || sim.campfireDetour.pos || null,
          actors: (sim.campfireDetour.actors || []).map((a) => ({ ...a })),
        }
      : null,
    birthdayDetour: sim.birthdayDetour
      ? {
          birthdayFarmerIdx: sim.birthdayDetour.birthdayFarmerIdx,
          center: sim.birthdayDetour.center,
          recordedCheer: Boolean(sim.birthdayDetour.recordedCheer),
          actors: (sim.birthdayDetour.actors || []).map((a) => ({ ...a })),
        }
      : null,
    loversDetour: sim.loversDetour
      ? {
          mode: sim.loversDetour.mode,
          picnicCenter: sim.loversDetour.picnicCenter || null,
          coupleNames: sim.loversDetour.coupleNames || null,
          recorded: Boolean(sim.loversDetour.recorded),
          bouquetPassed: Boolean(sim.loversDetour.bouquetPassed),
          actorA: sim.loversDetour.actorA ? { ...sim.loversDetour.actorA } : null,
          actorB: sim.loversDetour.actorB ? { ...sim.loversDetour.actorB } : null,
        }
      : null,
    nightcapDetour: sim.nightcapDetour
      ? {
          porchCenter: sim.nightcapDetour.porchCenter || null,
          recorded: Boolean(sim.nightcapDetour.recorded),
          actorA: sim.nightcapDetour.actorA ? { ...sim.nightcapDetour.actorA } : null,
          actorB: sim.nightcapDetour.actorB ? { ...sim.nightcapDetour.actorB } : null,
        }
      : null,
    smokeDetour: sim.smokeDetour
      ? {
          center: sim.smokeDetour.center || null,
          recorded: Boolean(sim.smokeDetour.recorded),
          actors: (sim.smokeDetour.actors || []).map((a) => ({ ...a })),
        }
      : null,
    socialPair: sim.socialPair
      ? {
          seq: sim.socialPair.seq || 0,
          idxA: sim.socialPair.idxA,
          idxB: sim.socialPair.idxB,
          kind: sim.socialPair.kind,
          posA: Array.isArray(sim.socialPair.posA) ? [...sim.socialPair.posA] : null,
          posB: Array.isArray(sim.socialPair.posB) ? [...sim.socialPair.posB] : null,
          timer: sim.socialPair.timer,
          dur: sim.socialPair.dur,
          midpoint: sim.socialPair.midpoint,
          witnessIdxs: [...(sim.socialPair.witnessIdxs || [])],
        }
      : null,
    petCuddles: Array.isArray(sim.petCuddles)
      ? sim.petCuddles.map((c) =>
          c
            ? {
                petId: c.petId,
                petPos: Array.isArray(c.petPos) ? [...c.petPos] : null,
                pts: Array.isArray(c.pts) ? c.pts.map((p) => [...p]) : null,
                totalDist: c.totalDist,
                dist: c.dist,
                phase: c.phase,
                cuddleTimer: c.cuddleTimer,
                cuddleDur: c.cuddleDur,
                counted: Boolean(c.counted),
              }
            : null
        )
      : null,
    partyBoostUntil: sim.partyBoostUntil || 0,
    partyKind: sim.partyKind || null,
    nextSquareAt: sim.nextSquareAt,
    nextSquareJoinAt: sim.nextSquareJoinAt,
    nextCraftShareAt: sim.nextCraftShareAt,
    nextCampfireAt: sim.nextCampfireAt,
    iceHole: sim.iceHole ? { ...sim.iceHole } : null,
    iceFishDetour: sim.iceFishDetour ? { ...sim.iceFishDetour } : null,
  };
}

/**
 * Restores a saved short-term farmer memory snapshot and advances every farmer & active
 * bench break smoothly by the real elapsed wall-clock seconds since the page was closed/reloaded!
 */
export function restoreFarmerSimSnapshot(parcel, snap, currentTimeSec) {
  const farmers = parcel?.farmers || [];
  if (!snap || snap.v !== 1 || !Array.isArray(snap.localTimes) || snap.localTimes.length !== farmers.length) {
    return false;
  }
  const elapsedWall = Math.max(0, Math.min(3600, (Date.now() - (snap.savedAtMs || Date.now())) * 0.001));
  const localTimes = snap.localTimes.map((lt) => Number(lt || 0) + elapsedWall);
  const bench = findRiversideBench(parcel);
  let benchDetour = null;

  if (snap.benchDetour && bench && snap.benchDetour.farmerIdx < farmers.length) {
    const advanceBenchActor = (actor, wallSec) => {
      const a = { ...actor };
      let rem = wallSec;
      const walkSpeed = 1.28;
      if (rem <= 0.001) return { actor: a, leftover: 0 };
      while (rem > 0) {
        if (a.phase === 'to_bench') {
          const need = Math.max(0, (a.totalDist - a.dist) / walkSpeed);
          if (rem < need) {
            a.dist += rem * walkSpeed;
            rem = 0;
          } else {
            rem -= need;
            a.dist = a.totalDist;
            a.phase = 'sitting';
            a.sitTimer = 0;
          }
        } else if (a.phase === 'sitting') {
          const need = Math.max(0, a.sitDur - a.sitTimer);
          if (rem < need) {
            a.sitTimer += rem;
            rem = 0;
          } else {
            rem -= need;
            a.sitTimer = a.sitDur;
            a.phase = 'from_bench';
          }
        } else if (a.phase === 'from_bench') {
          const need = Math.max(0, a.dist / walkSpeed);
          if (rem < need) {
            a.dist -= rem * walkSpeed;
            rem = 0;
          } else {
            rem -= need;
            a.dist = 0;
            return { actor: null, leftover: rem };
          }
        } else {
          break;
        }
      }
      return { actor: a, leftover: 0 };
    };

    const mainAdv = advanceBenchActor(
      {
        ...snap.benchDetour,
        bench,
        seatPt: snap.benchDetour.seatPt || bench.seatPt || null,
      },
      elapsedWall
    );
    if (mainAdv.actor) {
      benchDetour = mainAdv.actor;
      localTimes[benchDetour.farmerIdx] = Number(snap.localTimes[benchDetour.farmerIdx] || 0);
      if (snap.benchDetour.partner && snap.benchDetour.partner.farmerIdx < farmers.length) {
        const partAdv = advanceBenchActor(snap.benchDetour.partner, elapsedWall);
        if (partAdv.actor) {
          benchDetour.partner = partAdv.actor;
          localTimes[partAdv.actor.farmerIdx] = Number(snap.localTimes[partAdv.actor.farmerIdx] || 0);
        } else {
          benchDetour.partner = null;
          localTimes[snap.benchDetour.partner.farmerIdx] =
            Number(snap.localTimes[snap.benchDetour.partner.farmerIdx] || 0) + partAdv.leftover;
        }
      } else {
        benchDetour.partner = null;
      }
    } else {
      localTimes[snap.benchDetour.farmerIdx] =
        Number(snap.localTimes[snap.benchDetour.farmerIdx] || 0) + mainAdv.leftover;
    }
  }

  // Preserve active short-term detours (Square, Craft Share, Campfire, Birthday, Lovers, Social Chat, Ice Fish)
  // and keep each participating farmer's route clock frozen so refreshing never shifts them ahead!
  const squareDetour =
    snap.squareDetour && elapsedWall < 12.0 && snap.squareDetour.farmerIdx < farmers.length
      ? {
          ...snap.squareDetour,
          partner: snap.squareDetour.partner ? { ...snap.squareDetour.partner } : null,
          extras: Array.isArray(snap.squareDetour.extras)
            ? snap.squareDetour.extras.map((ex) => ({ ...ex }))
            : [],
        }
      : null;

  const craftShareDetour =
    snap.craftShareDetour && elapsedWall < 8.0 && snap.craftShareDetour.host?.farmerIdx < farmers.length
      ? {
          ...snap.craftShareDetour,
          host: { ...snap.craftShareDetour.host },
          guest: snap.craftShareDetour.guest ? { ...snap.craftShareDetour.guest } : null,
        }
      : null;

  const campfireDetour =
    snap.campfireDetour && elapsedWall < 10.0 && (snap.campfireDetour.firePos || snap.campfireDetour.pos)
      ? {
          firePos: snap.campfireDetour.firePos || snap.campfireDetour.pos,
          actors: (snap.campfireDetour.actors || []).map((a) => ({ ...a })),
        }
      : null;

  const birthdayDetour =
    snap.birthdayDetour && elapsedWall < 12.0 && snap.birthdayDetour.birthdayFarmerIdx < farmers.length
      ? {
          birthdayFarmerIdx: snap.birthdayDetour.birthdayFarmerIdx,
          center: snap.birthdayDetour.center,
          recordedCheer: Boolean(snap.birthdayDetour.recordedCheer),
          actors: (snap.birthdayDetour.actors || []).map((a) => ({ ...a })),
        }
      : null;

  const loversDetour =
    snap.loversDetour && elapsedWall < 12.0 && snap.loversDetour.actorA && snap.loversDetour.actorB
      ? {
          mode: snap.loversDetour.mode,
          picnicCenter: snap.loversDetour.picnicCenter || null,
          coupleNames: snap.loversDetour.coupleNames || null,
          recorded: Boolean(snap.loversDetour.recorded),
          actorA: { ...snap.loversDetour.actorA },
          actorB: { ...snap.loversDetour.actorB },
        }
      : null;

  const nightcapDetour =
    snap.nightcapDetour && elapsedWall < 12.0 && snap.nightcapDetour.actorA && snap.nightcapDetour.actorB
      ? {
          porchCenter: snap.nightcapDetour.porchCenter || null,
          recorded: Boolean(snap.nightcapDetour.recorded),
          actorA: { ...snap.nightcapDetour.actorA },
          actorB: { ...snap.nightcapDetour.actorB },
        }
      : null;

  const smokeDetour =
    snap.smokeDetour && elapsedWall < 12.0 && Array.isArray(snap.smokeDetour.actors) && snap.smokeDetour.actors.length >= 2
      ? {
          center: snap.smokeDetour.center || null,
          recorded: Boolean(snap.smokeDetour.recorded),
          actors: snap.smokeDetour.actors.map((a) => ({ ...a })),
        }
      : null;

  let socialPair = null;
  if (
    snap.socialPair &&
    elapsedWall < 12.0 &&
    snap.socialPair.idxA < farmers.length &&
    snap.socialPair.idxB < farmers.length &&
    Array.isArray(snap.socialPair.posA) &&
    Array.isArray(snap.socialPair.posB)
  ) {
    const nextTimer = Number(snap.socialPair.timer || 0) + elapsedWall;
    const dur = Number(snap.socialPair.dur || 3.5);
    if (nextTimer < dur - 0.1) {
      socialPair = {
        ...snap.socialPair,
        posA: [...snap.socialPair.posA],
        posB: [...snap.socialPair.posB],
        timer: nextTimer,
        witnessIdxs: [...(snap.socialPair.witnessIdxs || [])],
      };
    }
  }

  const iceFishDetour =
    snap.iceFishDetour && elapsedWall < 12.0 && snap.iceFishDetour.farmerIdx < farmers.length
      ? { ...snap.iceFishDetour }
      : null;

  const petCuddles =
    Array.isArray(snap.petCuddles) && snap.petCuddles.length === farmers.length && elapsedWall < 10.0
      ? snap.petCuddles.map((c) =>
          c && Array.isArray(c.pts) && c.pts.length >= 2
            ? {
                ...c,
                petPos: Array.isArray(c.petPos) ? [...c.petPos] : null,
                pts: c.pts.map((p) => [...p]),
              }
            : null
        )
      : farmers.map(() => null);

  const freezeLocal = (idx) => {
    if (Number.isInteger(idx) && idx >= 0 && idx < farmers.length) {
      localTimes[idx] = Number(snap.localTimes[idx] || 0);
    }
  };
  for (let i = 0; i < petCuddles.length; i++) {
    if (petCuddles[i]) freezeLocal(i);
  }
  if (squareDetour) {
    freezeLocal(squareDetour.farmerIdx);
    if (squareDetour.partner) freezeLocal(squareDetour.partner.farmerIdx);
    for (const ex of squareDetour.extras || []) freezeLocal(ex.farmerIdx);
  }
  if (craftShareDetour) {
    freezeLocal(craftShareDetour.host?.farmerIdx);
    freezeLocal(craftShareDetour.guest?.farmerIdx);
  }
  if (campfireDetour) {
    for (const a of campfireDetour.actors || []) freezeLocal(a.farmerIdx);
  }
  if (birthdayDetour) {
    for (const a of birthdayDetour.actors || []) freezeLocal(a.farmerIdx);
  }
  if (loversDetour) {
    freezeLocal(loversDetour.actorA?.farmerIdx);
    freezeLocal(loversDetour.actorB?.farmerIdx);
  }
  if (nightcapDetour) {
    freezeLocal(nightcapDetour.actorA?.farmerIdx);
    freezeLocal(nightcapDetour.actorB?.farmerIdx);
  }
  if (smokeDetour) {
    for (const a of smokeDetour.actors || []) freezeLocal(a.farmerIdx);
  }
  if (socialPair) {
    freezeLocal(socialPair.idxA);
    freezeLocal(socialPair.idxB);
  }
  if (iceFishDetour) {
    freezeLocal(iceFishDetour.farmerIdx);
  }

  const sim = {
    lastTime: currentTimeSec,
    localTimes,
    yielding: farmers.map(() => false),
    barnInsideMode: Array.isArray(snap.barnInsideMode) ? [...snap.barnInsideMode] : farmers.map(() => false),
    barnModeCycle: Array.isArray(snap.barnModeCycle) ? [...snap.barnModeCycle] : farmers.map(() => -999),
    benchDetour,
    nextBenchAt: Number.isFinite(snap.nextBenchAt)
      ? Math.max(currentTimeSec + 2.0, currentTimeSec + (snap.nextBenchAt - (snap.lastTime || 0)) - elapsedWall)
      : currentTimeSec + 8.0,
    benchRelaxCount: Array.isArray(snap.benchRelaxCount) ? [...snap.benchRelaxCount] : farmers.map(() => 0),
    petCuddles,
    petCooldownUntil: farmers.map(() => currentTimeSec + 2.5),
    petTargetCooldown: new Map(),
    cuddleSeq: Number(snap.cuddleSeq || 0),
    socialPair,
    socialCooldownUntil: farmers.map(() => currentTimeSec + 4.0),
    heartbreakShock: farmers.map(() => null),
    poopMad: farmers.map(() => null),
    poopDodgeToast: farmers.map(() => null),
    steppedPoopIds: farmers.map(() => new Set()),
    dodgedPoopIds: farmers.map(() => new Set()),
    socialSeq: 0,
    cowSideChoice: farmers.map(() => new Map()),
    // Always start restored/loaded farmers directly at their exact route/detour position (zero initial glide!)
    actualPos: farmers.map(() => null),
    cowLag: farmers.map(() => 0),
    lagStuckTimer: farmers.map(() => 0),
    stuckWatch: farmers.map(() => null),
    unstuckRoute: farmers.map(() => null),
    bedStates: farmers.map(() => null),
    squareDetour,
    nextSquareAt: Number.isFinite(snap.nextSquareAt)
      ? Math.max(currentTimeSec + 2.0, currentTimeSec + (snap.nextSquareAt - (snap.lastTime || 0)) - elapsedWall)
      : currentTimeSec + 125.0,
    nextSquareJoinAt: Number.isFinite(snap.nextSquareJoinAt)
      ? Math.max(currentTimeSec + 1.0, currentTimeSec + (snap.nextSquareJoinAt - (snap.lastTime || 0)) - elapsedWall)
      : currentTimeSec + 12.0,
    craftShareDetour,
    nextCraftShareAt: Number.isFinite(snap.nextCraftShareAt)
      ? Math.max(currentTimeSec + 4.0, currentTimeSec + (snap.nextCraftShareAt - (snap.lastTime || 0)) - elapsedWall)
      : currentTimeSec + 22.0,
    partyBoostUntil:
      snap.partyBoostUntil && Number.isFinite(snap.lastTime)
        ? Math.max(0, currentTimeSec + (snap.partyBoostUntil - snap.lastTime) - elapsedWall)
        : 0,
    partyKind: snap.partyKind || null,
    campfireDetour,
    nextCampfireAt: Number.isFinite(snap.nextCampfireAt)
      ? Math.max(currentTimeSec + 2.0, currentTimeSec + (snap.nextCampfireAt - (snap.lastTime || 0)) - elapsedWall)
      : currentTimeSec + 5.0,
    birthdayDetour,
    loversDetour,
    nightcapDetour,
    smokeDetour,
    iceHole: snap.iceHole ? { ...snap.iceHole } : null,
    iceFishDetour,
    nextIceFishAt: currentTimeSec + 9.0,
  };
  farmerSimCache.set(parcel, sim);
  return true;
}

/**
 * Smoothly reconciles a follower client's live farmer simulation with a fresh global checkpoint
 * from the authoritative Durable Object leader — keeping both screens locked to the exact same
 * farmers, detours (Square dances, Sunleaf/Wine shares, Bench dates, Campfires, Social chats)
 * with zero visual jitter or clock-skew drift!
 */
export function applyLiveFarmerSync(parcel, snap, currentTimeSec, serverNowMs = Date.now(), isWelcome = false) {
  const farmers = parcel?.farmers || [];
  if (!snap || snap.v !== 1 || !Array.isArray(snap.localTimes) || snap.localTimes.length !== farmers.length) {
    return false;
  }
  const rawAgeSec = Math.max(0, (serverNowMs - (snap.savedAtMs || serverNowMs)) * 0.001);
  let sim = farmerSimCache.get(parcel);
  // On initial page-load welcome OR a stale snapshot (>12s old), cleanly restore/place farmers directly
  // at their exact true route positions with ZERO cross-yard gliding or stale detours!
  if (!sim || isWelcome || rawAgeSec > 12.0) {
    const adjustedSnap = { ...snap, savedAtMs: snap.savedAtMs || serverNowMs };
    // Use serverNowMs-relative age so clock skew never corrupts elapsed advancement
    const restored = restoreFarmerSimSnapshot(parcel, { ...adjustedSnap, savedAtMs: Date.now() - rawAgeSec * 1000 }, currentTimeSec);
    const freshSim = farmerSimCache.get(parcel);
    if (freshSim) {
      // Prefer snapshot feet when present (reconnect after tab flick). Only null-spawn when snap has none.
      const snapFeet = Array.isArray(snap.actualPos) ? snap.actualPos : null;
      freshSim.actualPos = farmers.map((_, fi) => {
        const p = snapFeet?.[fi];
        return p && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? [p[0], p[1]] : null;
      });
      freshSim.cowLag = farmers.map(() => 0);
      freshSim.lagStuckTimer = farmers.map(() => 0);
      freshSim.stuckWatch = farmers.map(() => null);
      freshSim.unstuckRoute = farmers.map(() => null);
      if (rawAgeSec > 12.0) {
        freshSim.petCuddles = farmers.map(() => null);
        freshSim.benchDetour = null;
        freshSim.squareDetour = null;
        freshSim.craftShareDetour = null;
        freshSim.campfireDetour = null;
        freshSim.birthdayDetour = null;
        freshSim.loversDetour = null;
        freshSim.nightcapDetour = null;
        freshSim.smokeDetour = null;
        freshSim.socialPair = null;
        freshSim.iceFishDetour = null;
      }
    }
    return restored;
  }

  const netDelaySec = Math.max(0, Math.min(4.0, rawAgeSec));
  const bench = findRiversideBench(parcel);

  // Sync active detours directly from leader
  sim.benchDetour =
    snap.benchDetour && bench && snap.benchDetour.farmerIdx < farmers.length
      ? {
          ...snap.benchDetour,
          bench,
          seatPt: snap.benchDetour.seatPt || bench.seatPt || null,
          partner: snap.benchDetour.partner ? { ...snap.benchDetour.partner } : null,
        }
      : null;

  sim.squareDetour =
    snap.squareDetour && snap.squareDetour.farmerIdx < farmers.length
      ? {
          ...snap.squareDetour,
          partner: snap.squareDetour.partner ? { ...snap.squareDetour.partner } : null,
          extras: Array.isArray(snap.squareDetour.extras)
            ? snap.squareDetour.extras.map((ex) => ({ ...ex }))
            : [],
        }
      : null;

  sim.craftShareDetour =
    snap.craftShareDetour && snap.craftShareDetour.host?.farmerIdx < farmers.length
      ? {
          ...snap.craftShareDetour,
          host: { ...snap.craftShareDetour.host },
          guest: snap.craftShareDetour.guest ? { ...snap.craftShareDetour.guest } : null,
        }
      : null;

  sim.campfireDetour =
    snap.campfireDetour && (snap.campfireDetour.firePos || snap.campfireDetour.pos)
      ? {
          firePos: snap.campfireDetour.firePos || snap.campfireDetour.pos,
          actors: (snap.campfireDetour.actors || []).map((a) => ({ ...a })),
        }
      : null;

  sim.birthdayDetour = snap.birthdayDetour
    ? {
        birthdayFarmerIdx: snap.birthdayDetour.birthdayFarmerIdx,
        center: snap.birthdayDetour.center,
        recordedCheer: Boolean(snap.birthdayDetour.recordedCheer),
        actors: (snap.birthdayDetour.actors || []).map((a) => ({ ...a })),
      }
    : null;

  sim.loversDetour =
    snap.loversDetour &&
    snap.loversDetour.actorA?.farmerIdx < farmers.length &&
    snap.loversDetour.actorB?.farmerIdx < farmers.length
      ? {
          ...snap.loversDetour,
          actorA: { ...snap.loversDetour.actorA },
          actorB: { ...snap.loversDetour.actorB },
        }
      : null;

  sim.nightcapDetour =
    snap.nightcapDetour &&
    snap.nightcapDetour.actorA?.farmerIdx < farmers.length &&
    snap.nightcapDetour.actorB?.farmerIdx < farmers.length
      ? {
          ...snap.nightcapDetour,
          actorA: { ...snap.nightcapDetour.actorA },
          actorB: { ...snap.nightcapDetour.actorB },
        }
      : null;

  sim.smokeDetour =
    snap.smokeDetour && Array.isArray(snap.smokeDetour.actors) && snap.smokeDetour.actors.length >= 2
      ? {
          center: snap.smokeDetour.center || null,
          recorded: Boolean(snap.smokeDetour.recorded),
          actors: snap.smokeDetour.actors.map((a) => ({ ...a })),
        }
      : null;

  sim.socialPair =
    snap.socialPair &&
    Array.isArray(snap.socialPair.posA) &&
    Array.isArray(snap.socialPair.posB) &&
    snap.socialPair.idxA < farmers.length &&
    snap.socialPair.idxB < farmers.length
      ? {
          ...snap.socialPair,
          posA: [...snap.socialPair.posA],
          posB: [...snap.socialPair.posB],
          witnessIdxs: [...(snap.socialPair.witnessIdxs || [])],
        }
      : null;

  sim.iceHole = snap.iceHole ? { ...snap.iceHole } : null;
  sim.iceFishDetour =
    snap.iceFishDetour && snap.iceFishDetour.farmerIdx < farmers.length
      ? { ...snap.iceFishDetour }
      : null;

  // Identify farmers currently paused on a detour so we don't advance their localTimes during netDelaySec
  const onDetourSet = new Set();
  if (sim.benchDetour) {
    onDetourSet.add(sim.benchDetour.farmerIdx);
    if (sim.benchDetour.partner) onDetourSet.add(sim.benchDetour.partner.farmerIdx);
  }
  if (sim.squareDetour) {
    onDetourSet.add(sim.squareDetour.farmerIdx);
    if (sim.squareDetour.partner) onDetourSet.add(sim.squareDetour.partner.farmerIdx);
    for (const ex of sim.squareDetour.extras || []) onDetourSet.add(ex.farmerIdx);
  }
  if (sim.craftShareDetour) {
    onDetourSet.add(sim.craftShareDetour.host.farmerIdx);
    if (sim.craftShareDetour.guest) onDetourSet.add(sim.craftShareDetour.guest.farmerIdx);
  }
  if (sim.campfireDetour) {
    for (const a of sim.campfireDetour.actors || []) onDetourSet.add(a.farmerIdx);
  }
  if (sim.birthdayDetour) {
    for (const a of sim.birthdayDetour.actors || []) onDetourSet.add(a.farmerIdx);
  }
  if (sim.loversDetour) {
    if (sim.loversDetour.actorA) onDetourSet.add(sim.loversDetour.actorA.farmerIdx);
    if (sim.loversDetour.actorB) onDetourSet.add(sim.loversDetour.actorB.farmerIdx);
  }
  if (sim.nightcapDetour) {
    if (sim.nightcapDetour.actorA) onDetourSet.add(sim.nightcapDetour.actorA.farmerIdx);
    if (sim.nightcapDetour.actorB) onDetourSet.add(sim.nightcapDetour.actorB.farmerIdx);
  }
  if (sim.smokeDetour) {
    for (const a of sim.smokeDetour.actors || []) onDetourSet.add(a.farmerIdx);
  }
  if (sim.socialPair) {
    onDetourSet.add(sim.socialPair.idxA);
    onDetourSet.add(sim.socialPair.idxB);
  }
  if (Array.isArray(snap.petCuddles) && snap.petCuddles.length === farmers.length) {
    sim.petCuddles = snap.petCuddles.map((c, idx) => {
      if (c && Array.isArray(c.pts) && c.pts.length >= 2) {
        onDetourSet.add(idx);
        return {
          ...c,
          petPos: Array.isArray(c.petPos) ? [...c.petPos] : null,
          pts: c.pts.map((p) => [...p]),
        };
      }
      return null;
    });
  } else {
    sim.petCuddles = farmers.map(() => null);
  }

  for (let i = 0; i < farmers.length; i++) {
    const targetLt = Number(snap.localTimes[i] || 0) + (onDetourSet.has(i) ? 0 : netDelaySec);
    const curLt = Number(sim.localTimes[i] || 0);
    const diffLt = targetLt - curLt;
    // Smoothly blend localTimes into lockstep with the leader (zero hard tick snaps or backward tug!)
    if (onDetourSet.has(i) || Math.abs(diffLt) > 2.2) {
      sim.localTimes[i] = targetLt;
    } else if (Math.abs(diffLt) > 0.03) {
      sim.localTimes[i] = curLt + diffLt * 0.45;
    }

    if (Array.isArray(snap.actualPos) && snap.actualPos[i]) {
      const [tx, ty] = snap.actualPos[i];
      const curP = sim.actualPos?.[i];
      const oppositeBank =
        curP && parcel.creek && creekSideOf(parcel.creek, curP) * creekSideOf(parcel.creek, [tx, ty]) < -0.5;
      // Only hard-correct actualPos if missing, across the river, or catastrophically (>4.0m) diverged —
      // let both screens walk deterministically from the exact same synced `localTimes` with ZERO jumps!
      if (!curP || oppositeBank || Math.hypot(curP[0] - tx, curP[1] - ty) > 4.0) {
        sim.actualPos[i] = [tx, ty];
        // Keep an in-progress unstuck escape unless the snap is catastrophic / cross-creek.
        const escaping = Boolean(sim.unstuckRoute?.[i]);
        const catastrophic = !curP || oppositeBank || Math.hypot(curP[0] - tx, curP[1] - ty) > 7.5;
        if (sim.unstuckRoute && (!escaping || catastrophic)) sim.unstuckRoute[i] = null;
      }
    } else if (sim.actualPos) {
      sim.actualPos[i] = null;
    }
  }

  if (Array.isArray(snap.barnInsideMode)) sim.barnInsideMode = [...snap.barnInsideMode];
  if (Array.isArray(snap.barnModeCycle)) sim.barnModeCycle = [...snap.barnModeCycle];
  if (Array.isArray(snap.benchRelaxCount)) sim.benchRelaxCount = [...snap.benchRelaxCount];
  if (Number.isFinite(snap.partyBoostUntil) && Number.isFinite(snap.lastTime)) {
    sim.partyBoostUntil = Math.max(0, currentTimeSec + (snap.partyBoostUntil - snap.lastTime) - netDelaySec);
  }
  sim.partyKind = snap.partyKind || null;
  if (Number.isFinite(snap.nextBenchAt) && Number.isFinite(snap.lastTime)) {
    sim.nextBenchAt = currentTimeSec + (snap.nextBenchAt - snap.lastTime) - netDelaySec;
  }
  if (Number.isFinite(snap.nextSquareAt) && Number.isFinite(snap.lastTime)) {
    sim.nextSquareAt = currentTimeSec + (snap.nextSquareAt - snap.lastTime) - netDelaySec;
  }
  if (Number.isFinite(snap.nextSquareJoinAt) && Number.isFinite(snap.lastTime)) {
    sim.nextSquareJoinAt = currentTimeSec + (snap.nextSquareJoinAt - snap.lastTime) - netDelaySec;
  }
  if (Number.isFinite(snap.nextCraftShareAt) && Number.isFinite(snap.lastTime)) {
    sim.nextCraftShareAt = currentTimeSec + (snap.nextCraftShareAt - snap.lastTime) - netDelaySec;
  }
  if (Number.isFinite(snap.nextCampfireAt) && Number.isFinite(snap.lastTime)) {
    sim.nextCampfireAt = currentTimeSec + (snap.nextCampfireAt - snap.lastTime) - netDelaySec;
  }
  // Do NOT overwrite sim.lastTime on live follower sync ticks — wiping elapsed dt freezes farmers for a frame
  // on every checkpoint and causes drift/teleports! Only re-anchor if clock jumped >1.5s (e.g. background tab).
  if (!Number.isFinite(sim.lastTime) || Math.abs(currentTimeSec - sim.lastTime) > 1.5) {
    sim.lastTime = currentTimeSec;
  }
  return true;
}

/**
 * Re-anchors `sim.lastTime` and time-relative cooldowns when the WebSocket server clock offset
 * arrives on initial connect, preventing any brief freeze or forward jump in `dt`.
 */
/** Peek the live farmer-sim clock without advancing it (used for background catch-up). */
export function peekFarmerSimLastTime(parcel) {
  const sim = farmerSimCache.get(parcel);
  return sim && Number.isFinite(sim.lastTime) ? sim.lastTime : null;
}

export function resyncFarmerSimClock(parcel, newTimeSec) {
  const sim = farmerSimCache.get(parcel);
  if (!sim || !Number.isFinite(newTimeSec)) return false;
  const delta = newTimeSec - (sim.lastTime || newTimeSec);
  if (Math.abs(delta) < 0.001) return true;
  sim.lastTime = newTimeSec;
  if (Number.isFinite(sim.nextBenchAt)) sim.nextBenchAt += delta;
  if (Number.isFinite(sim.nextSquareAt)) sim.nextSquareAt += delta;
  if (Number.isFinite(sim.nextSquareJoinAt)) sim.nextSquareJoinAt += delta;
  if (Number.isFinite(sim.nextCraftShareAt)) sim.nextCraftShareAt += delta;
  if (Number.isFinite(sim.nextCampfireAt)) sim.nextCampfireAt += delta;
  if (Number.isFinite(sim.nextBirthdayAt)) sim.nextBirthdayAt += delta;
  if (Number.isFinite(sim.nextLoversAt)) sim.nextLoversAt += delta;
  if (Number.isFinite(sim.nextStargazeAt)) sim.nextStargazeAt += delta;
  if (Number.isFinite(sim.nextIceFishAt)) sim.nextIceFishAt += delta;
  if (sim.partyBoostUntil > 0) sim.partyBoostUntil += delta;
  if (Array.isArray(sim.petCooldownUntil)) sim.petCooldownUntil = sim.petCooldownUntil.map((t) => t + delta);
  if (Array.isArray(sim.socialCooldownUntil)) sim.socialCooldownUntil = sim.socialCooldownUntil.map((t) => t + delta);
  return true;
}

/**
 * Evaluates all farmers on a parcel together with polite passing & single-file
 * arched-bridge etiquette: if one farmer is crossing the bridge or approaching
 * head-on on a narrow lane, the yielding farmer pauses calmly, turns to greet
 * them, and resumes strolling once the way is clear!
 * When `options.skatingActive` is true on a frozen pond, 1–2 farmers lace up skates!
 * When `options.fishingActive` is true in warm seasons, a farmer taking a break fishes by the water!
 */
/** Deterministic chance a farmer spots & sidesteps a fresh pet poop pile instead of stepping in it! */
export function doesFarmerSpotPoop(farmer, profile, poopId) {
  const key = `${farmer?.id || 'f'}:${poopId || 'p'}`;
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const u = ((h >>> 0) % 10000) / 10000;
  const pid = profile?.personality?.id || '';
  const chance =
    pid === 'diligent' || pid === 'tinkerer'
      ? 0.58
      : pid === 'laid_back' || pid === 'angler'
      ? 0.16
      : 0.36;
  return u < chance;
}

function measureBedRoute(pts) {
  let tot = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    tot += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
  }
  return tot;
}

function sampleBedRoute(pts, distTarget) {
  let rem = Math.max(0, distTarget);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (rem <= d || i === pts.length - 2) {
      const f = d > 1e-4 ? Math.max(0, Math.min(1, rem / d)) : 1;
      const x = lerp(a[0], b[0], f);
      const y = lerp(a[1], b[1], f);
      const z = lerp(a[2] || 0, b[2] || 0, f);
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const screenDx = 0.866 * ux - 0.5 * uy;
      const screenToward = 0.5 * ux + 0.866 * uy;
      return {
        pos: [x, y, z],
        facing: screenDx >= -0.02 ? 1 : -1,
        backView: screenToward < -0.58,
        profileAmt: Math.max(0, Math.min(1, (Math.abs(screenDx) - 0.35) / 0.55)),
        screenHeading: Math.atan2(screenToward, screenDx),
        isBridge: Boolean(a[3] || b[3] || z > 0.14),
      };
    }
    rem -= d;
  }
  const last = pts[pts.length - 1];
  return {
    pos: [last[0], last[1], last[2] || 0],
    facing: 1,
    backView: false,
    profileAmt: 0.5,
    screenHeading: 0,
    isBridge: false,
  };
}

/** Walk / idle mood body language from crew happiness — sing, sad, angry, or cry. */
export function resolveFarmerMoodExpress(crew, state, farmer, timeSec = 0) {
  if (!state || state === 'sleeping' || state === 'indoors' || state === 'inside_barn') return null;
  if (state === 'kissing' || state === 'flirting' || state === 'dancing' || state === 'square_romance') {
    return null;
  }
  if (state === 'heartbroken_shock') return 'cry';
  if (state === 'stepped_in_poop' || state === 'soft_spat') return 'angry';
  if (!crew) return null;
  const hap = Number.isFinite(crew.happiness) ? crew.happiness : 55;
  const moodId = crew.mood?.id || 'content';
  const phase = farmer?.phase || 0;
  const pulse = (Math.sin((timeSec || 0) * 0.65 + phase * 8.2) + 1) * 0.5;
  if (hap <= 24 || (moodId === 'glum' && hap <= 36)) return pulse > 0.28 ? 'cry' : 'sad';
  if (hap <= 42 || moodId === 'glum') return pulse > 0.52 ? 'angry' : 'sad';
  if (moodId === 'sluggish' && hap <= 50) return 'sad';
  const walking =
    state === 'walking' ||
    state === 'entering' ||
    state === 'exiting' ||
    state === 'entering_barn' ||
    state === 'exiting_barn' ||
    state === 'entering_mill' ||
    state === 'exiting_mill';
  if (walking && (hap >= 72 || moodId === 'joyful' || moodId === 'happy')) return 'sing';
  return null;
}

export function evaluateParcelFarmers(parcel, timeSec = 0, options = {}) {
  const farmers = parcel.farmers || [];
  if (farmers.length === 0) return [];

  const crewProfiles = options.crewProfiles || null;
  const nightSleep = Boolean(options.nightSleep);
  const stampMood = (st, i) => {
    if (!st) return st;
    if (st.moodExpress) return st;
    const express = resolveFarmerMoodExpress(crewProfiles?.[i], st.state, farmers[i], timeSec);
    return express ? { ...st, moodExpress: express } : st;
  };
  const cottageObj = parcel.objects?.find((o) => o.id === 'cottage_main') || null;
  const cottagePos = cottageObj?.position || farmers[0]?.home || [0, 0];
  const cottageDoor =
    (cottageObj && (resolveConnection2D(cottageObj, 'doorway') || resolveConnection2D(cottageObj, 'approach'))) ||
    cottagePos;

  let sim = farmerSimCache.get(parcel);
  // Tolerate tab switches / background pauses up to 1 hour (3600s) WITHOUT resetting sim or teleporting farmers!
  const isFreshOrJump =
    !sim ||
    sim.localTimes.length !== farmers.length ||
    timeSec < sim.lastTime - 0.05 ||
    timeSec - sim.lastTime > 3600.0;

  // Fresh load / direct jump into night: immediately tuck every farmer cozily asleep inside the Farmhouse Cottage!
  if (isFreshOrJump && nightSleep) {
    sim = {
      lastTime: timeSec,
      localTimes: farmers.map(() => timeSec),
      yielding: farmers.map(() => false),
      barnInsideMode: farmers.map(() => false),
      barnModeCycle: farmers.map(() => -999),
      benchDetour: null,
      nextBenchAt: timeSec + 6.5,
      benchRelaxCount: farmers.map(() => 0),
      petCuddles: farmers.map(() => null),
      petCooldownUntil: farmers.map(() => timeSec + 2.5),
      petTargetCooldown: new Map(),
      cuddleSeq: 0,
      socialPair: null,
      socialCooldownUntil: farmers.map(() => timeSec + 5.0),
      heartbreakShock: farmers.map(() => null),
      poopMad: farmers.map(() => null),
      poopDodgeToast: farmers.map(() => null),
      steppedPoopIds: farmers.map(() => new Set()),
      dodgedPoopIds: farmers.map(() => new Set()),
      socialSeq: 0,
      cowSideChoice: farmers.map(() => new Map()),
      actualPos: farmers.map(() => null),
      cowLag: farmers.map(() => 0),
      bedStates: farmers.map(() => ({ phase: 'sleeping' })),
      squareDetour: null,
      nextSquareAt: timeSec + 125.0,
      craftShareDetour: null,
      nextCraftShareAt: timeSec + 22.0,
      partyBoostUntil: 0,
      partyKind: null,
      campfireDetour: null,
      nextCampfireAt: timeSec + 5.0,
      birthdayDetour: null,
      nextBirthdayAt: timeSec + 4.0,
      loversDetour: null,
      nextLoversAt: timeSec + 24.0,
      nextStargazeAt: timeSec + 40.0,
      nightcapDetour: null,
      smokeDetour: null,
      iceHole: null,
      iceFishDetour: null,
      nextIceFishAt: timeSec + 9.0,
      skateDetours: [],
      nextSkateAt: timeSec + 2.0,
    };
    farmerSimCache.set(parcel, sim);
    const bDirFresh = options.burglarState?.farmerDirective || null;
    return farmers.map((f, i) => {
      if (bDirFresh && bDirFresh.farmerIdx === i) {
        sim.actualPos[i] = [bDirFresh.pos[0], bDirFresh.pos[1]];
        return { ...bDirFresh };
      }
      return {
        pos: [cottagePos[0], cottagePos[1], 0],
        facing: f.facing || 1,
        backView: false,
        profileAmt: 0.5,
        screenHeading: 0,
        isBridge: false,
        walkCycle: 0,
        strideAmp: 0,
        speed: 0,
        state: 'sleeping',
        indoors: true,
        indoorsReason: 'sleep',
        visible: false,
        opacity: 0,
        dwellProgress: 0.5,
      };
    });
  }

  // Smooth continuous dusk bedtime walk-home (farmers stroll back through the gate & over the bridge to the Cottage door!)
  // Rare stay-ups: lovers may stargaze; friends may share a porch nightcap or greenhouse smoke circle.
  if (nightSleep && sim) {
    const dtBed = Math.max(0, Math.min(0.12, timeSec - sim.lastTime));
    sim.lastTime = timeSec;
    if (!sim.bedStates) sim.bedStates = farmers.map(() => null);
    if (!sim.actualPos) sim.actualPos = farmers.map(() => null);
    if (!sim.petCuddles) sim.petCuddles = farmers.map(() => null);
    const weather = options.weather || 'clear';
    const stayUpWeatherOk =
      weather !== 'rain' && weather !== 'snow' && weather !== 'storm' && weather !== 'blizzard';
    const forceNightcap = Boolean(options.forceNightcap);
    const forceSmoke = Boolean(options.forceSmokeCircle);
    const forceNightDock = Boolean(options.forceNightDock);
    const keepStargaze = sim.loversDetour?.mode === 'stargaze';
    const keepNightcap = Boolean(sim.nightcapDetour);
    const keepSmoke = Boolean(sim.smokeDetour);
    const keepNightDock = Boolean(sim.nightDockDetour);
    // Cancel active daytime detours cleanly as dusk arrives (preserve in-progress night stay-ups!)
    sim.benchDetour = null;
    sim.squareDetour = null;
    sim.campfireDetour = null;
    sim.birthdayDetour = null;
    sim.swimDetour = null;
    if (!keepStargaze) sim.loversDetour = null;
    if (!keepNightcap) sim.nightcapDetour = null;
    if (!keepSmoke) sim.smokeDetour = null;
    if (!keepNightDock) sim.nightDockDetour = null;
    sim.iceFishDetour = null;
    sim.skateDetours = [];
    if (sim.iceHole) sim.iceHole.activeFisher = false;
    sim.socialPair = null;
    for (let i = 0; i < farmers.length; i++) {
      sim.petCuddles[i] = null;
      if (sim.poopMad) sim.poopMad[i] = null;
      if (sim.unstuckRoute) sim.unstuckRoute[i] = null;
      if (sim.stuckWatch) sim.stuckWatch[i] = null;
    }

    const relGraphNight = options.relationshipGraph || null;
    const nightDayKey = Number.isFinite(options.worldHours) ? Math.floor(options.worldHours / 24) : Math.floor(timeSec / 120);
    const isFollowerNight = Boolean(options.isFollower);
    const nightBusy = new Set();
    const markNightBusy = (...idxs) => {
      for (const idx of idxs) {
        if (Number.isInteger(idx)) nightBusy.add(idx);
      }
    };
    if (sim.loversDetour?.mode === 'stargaze') {
      if (sim.loversDetour.actorA) markNightBusy(sim.loversDetour.actorA.farmerIdx);
      if (sim.loversDetour.actorB) markNightBusy(sim.loversDetour.actorB.farmerIdx);
    }
    if (sim.nightcapDetour) {
      if (sim.nightcapDetour.actorA) markNightBusy(sim.nightcapDetour.actorA.farmerIdx);
      if (sim.nightcapDetour.actorB) markNightBusy(sim.nightcapDetour.actorB.farmerIdx);
    }
    if (sim.smokeDetour) {
      for (const a of sim.smokeDetour.actors || []) markNightBusy(a.farmerIdx);
    }
    if (sim.nightDockDetour) {
      if (sim.nightDockDetour.actorA) markNightBusy(sim.nightDockDetour.actorA.farmerIdx);
      if (sim.nightDockDetour.actorB) markNightBusy(sim.nightDockDetour.actorB.farmerIdx);
    }

    const nightDayKeyStr = Number.isFinite(options.worldHours)
      ? `wh:${Math.floor(options.worldHours / 24)}`
      : '';

    // Rare stay-up stargaze: once per night, loving couples may spread a blanket under the stars!
    if (!sim.loversDetour && stayUpWeatherOk && !isFollowerNight && farmers.length >= 2) {
      if (sim.stargazeNightKey !== nightDayKey) {
        sim.stargazeNightKey = nightDayKey;
        let pair = null;
        let bestScore = -Infinity;
        if (relGraphNight && typeof relGraphNight.getPair === 'function') {
          for (let i = 0; i < farmers.length; i++) {
            for (let j = i + 1; j < farmers.length; j++) {
              const rel = relGraphNight.getPair(farmers[i].id, farmers[j].id);
              if (!rel || (rel.stage !== 'partners' && rel.stage !== 'dating')) continue;
              const sc = (rel.stage === 'partners' ? 1000 : 400) + (rel.romance || 0);
              if (sc > bestScore) {
                bestScore = sc;
                pair = { idxA: i, idxB: j, rel };
              }
            }
          }
        }
        if (pair) {
          const shyA = crewProfiles?.[pair.idxA]?.temperament?.shy ?? 50;
          const shyB = crewProfiles?.[pair.idxB]?.temperament?.shy ?? 50;
          const shyAvg = (shyA + shyB) * 0.5;
          const moodA = crewProfiles?.[pair.idxA]?.mood?.id || '';
          const moodB = crewProfiles?.[pair.idxB]?.mood?.id || '';
          const joyful = moodA === 'joyful' || moodB === 'joyful' || moodA === 'content' || moodB === 'content';
          const chance = Math.max(0.04, 0.13 - (shyAvg / 100) * 0.08 + (joyful ? 0.05 : 0) + (pair.rel.stage === 'partners' ? 0.03 : 0));
          const roll =
            Math.abs(Math.sin((nightDayKey + 1) * 12.9898 + (parcel.seed || '').length * 0.17)) % 1;
          if (roll < chance) {
            const startA = sim.actualPos?.[pair.idxA] || cottageDoor;
            const startB = sim.actualPos?.[pair.idxB] || cottageDoor;
            const midAnchor = [(startA[0] + startB[0]) * 0.5, (startA[1] + startB[1]) * 0.5];
            const picnicSpot = findLoversPicnicSpot(parcel, midAnchor);
            if (picnicSpot) {
              const ptsA = buildDryRouteBetween(parcel, startA, picnicSpot.seatA);
              const ptsB = buildDryRouteBetween(parcel, startB, picnicSpot.seatB);
              let distA = 0;
              let distB = 0;
              for (let m = 0; m < ptsA.length - 1; m++) distA += Math.hypot(ptsA[m + 1][0] - ptsA[m][0], ptsA[m + 1][1] - ptsA[m][1]);
              for (let m = 0; m < ptsB.length - 1; m++) distB += Math.hypot(ptsB[m + 1][0] - ptsB[m][0], ptsB[m + 1][1] - ptsB[m][1]);
              const coupleNames = `${farmers[pair.idxA].shortName || farmers[pair.idxA].name} & ${farmers[pair.idxB].shortName || farmers[pair.idxB].name}`;
              sim.loversDetour = {
                mode: 'stargaze',
                picnicCenter: picnicSpot.center,
                coupleNames,
                recorded: false,
                actorA: {
                  farmerIdx: pair.idxA,
                  role: 'stargaze',
                  pts: ptsA,
                  totalDist: distA,
                  spotPos: picnicSpot.seatA,
                  phase: 'to_lovers',
                  dist: 0,
                  dwellTimer: 0,
                  dwellDur: 18.0,
                },
                actorB: {
                  farmerIdx: pair.idxB,
                  role: 'stargaze',
                  pts: ptsB,
                  totalDist: distB,
                  spotPos: picnicSpot.seatB,
                  phase: 'to_lovers',
                  dist: 0,
                  dwellTimer: 0,
                  dwellDur: 18.0,
                },
              };
              sim.bedStates[pair.idxA] = null;
              sim.bedStates[pair.idxB] = null;
              markNightBusy(pair.idxA, pair.idxB);
            }
          }
        }
      }
    }

    // Porch nightcap: platonic friends sit with mugs on the cottage stoop before bed.
    if (
      !sim.nightcapDetour &&
      stayUpWeatherOk &&
      !isFollowerNight &&
      farmers.length >= 2 &&
      (forceNightcap || sim.nightcapNightKey !== nightDayKey)
    ) {
      if (!forceNightcap) sim.nightcapNightKey = nightDayKey;
      let pair = null;
      let bestScore = -Infinity;
      if (relGraphNight && typeof relGraphNight.getPair === 'function') {
        for (let i = 0; i < farmers.length; i++) {
          if (nightBusy.has(i)) continue;
          for (let j = i + 1; j < farmers.length; j++) {
            if (nightBusy.has(j)) continue;
            const rel = relGraphNight.getPair(farmers[i].id, farmers[j].id);
            if (!rel) continue;
            const stage = rel.stage || '';
            const romance = rel.romance || 0;
            const aff = rel.affinity || 0;
            const platonic =
              stage === 'close_friends' ||
              stage === 'friends' ||
              (aff >= 36 && romance < 28 && stage !== 'dating' && stage !== 'partners');
            if (!platonic && !forceNightcap) continue;
            const sc =
              (stage === 'close_friends' ? 900 : stage === 'friends' ? 600 : 200) +
              aff -
              romance * 0.35;
            if (sc > bestScore) {
              bestScore = sc;
              pair = { idxA: i, idxB: j, rel };
            }
          }
        }
      } else if (forceNightcap) {
        const free = [];
        for (let i = 0; i < farmers.length; i++) if (!nightBusy.has(i)) free.push(i);
        if (free.length >= 2) pair = { idxA: free[0], idxB: free[1], rel: null };
      }
      if (pair) {
        const shyA = crewProfiles?.[pair.idxA]?.temperament?.shy ?? 50;
        const shyB = crewProfiles?.[pair.idxB]?.temperament?.shy ?? 50;
        const shyAvg = (shyA + shyB) * 0.5;
        const chance = Math.max(0.05, 0.16 - (shyAvg / 100) * 0.07);
        const roll =
          Math.abs(Math.sin((nightDayKey + 3) * 9.713 + (parcel.seed || '').length * 0.23)) % 1;
        if (forceNightcap || roll < chance) {
          const porch = findCottagePorchSeats(parcel);
          if (porch) {
            const startA = sim.actualPos?.[pair.idxA] || cottageDoor;
            const startB = sim.actualPos?.[pair.idxB] || cottageDoor;
            const ptsA = buildDryRouteBetween(parcel, startA, porch.seatA);
            const ptsB = buildDryRouteBetween(parcel, startB, porch.seatB);
            let distA = 0;
            let distB = 0;
            for (let m = 0; m < ptsA.length - 1; m++) distA += Math.hypot(ptsA[m + 1][0] - ptsA[m][0], ptsA[m + 1][1] - ptsA[m][1]);
            for (let m = 0; m < ptsB.length - 1; m++) distB += Math.hypot(ptsB[m + 1][0] - ptsB[m][0], ptsB[m + 1][1] - ptsB[m][1]);
            sim.nightcapDetour = {
              porchCenter: porch.center,
              recorded: false,
              actorA: {
                farmerIdx: pair.idxA,
                pts: ptsA,
                totalDist: distA,
                spotPos: porch.seatA,
                phase: 'to_porch',
                dist: 0,
                dwellTimer: 0,
                dwellDur: 14.0,
              },
              actorB: {
                farmerIdx: pair.idxB,
                pts: ptsB,
                totalDist: distB,
                spotPos: porch.seatB,
                phase: 'to_porch',
                dist: 0,
                dwellTimer: 0,
                dwellDur: 14.0,
              },
            };
            sim.bedStates[pair.idxA] = null;
            sim.bedStates[pair.idxB] = null;
            markNightBusy(pair.idxA, pair.idxB);
          }
        }
      }
    }

    // Greenhouse smoke circle: 2–3 friends linger by the glasshouse for a quiet wind-down.
    if (
      !sim.smokeDetour &&
      stayUpWeatherOk &&
      !isFollowerNight &&
      farmers.length >= 2 &&
      (forceSmoke || sim.smokeNightKey !== nightDayKey)
    ) {
      if (!forceSmoke) sim.smokeNightKey = nightDayKey;
      const smokeSpots = findGreenhouseSmokeSpots(parcel, Math.min(3, farmers.length));
      if (smokeSpots) {
        const candidates = [];
        for (let i = 0; i < farmers.length; i++) {
          if (nightBusy.has(i)) continue;
          let score = 10;
          if (relGraphNight && typeof relGraphNight.getPair === 'function') {
            let bestAff = 0;
            for (let j = 0; j < farmers.length; j++) {
              if (i === j || nightBusy.has(j)) continue;
              const rel = relGraphNight.getPair(farmers[i].id, farmers[j].id);
              if (!rel) continue;
              const romance = rel.romance || 0;
              const aff = rel.affinity || 0;
              if (romance >= 42) continue;
              bestAff = Math.max(bestAff, aff + (rel.stage === 'close_friends' ? 40 : rel.stage === 'friends' ? 20 : 0));
            }
            score += bestAff;
          }
          candidates.push({ idx: i, score });
        }
        candidates.sort((a, b) => b.score - a.score);
        const need = Math.min(smokeSpots.spots.length, forceSmoke ? Math.min(3, candidates.length) : candidates.length >= 3 ? 3 : 2);
        const chosen = candidates.slice(0, need);
        const chance = 0.14;
        const roll =
          Math.abs(Math.sin((nightDayKey + 7) * 7.331 + (parcel.seed || '').length * 0.31)) % 1;
        if (chosen.length >= 2 && (forceSmoke || roll < chance)) {
          const actors = chosen.map((c, k) => {
            const spotPos = smokeSpots.spots[k];
            const start = sim.actualPos?.[c.idx] || cottageDoor;
            const pts = buildDryRouteBetween(parcel, start, spotPos);
            let totalDist = 0;
            for (let m = 0; m < pts.length - 1; m++) {
              totalDist += Math.hypot(pts[m + 1][0] - pts[m][0], pts[m + 1][1] - pts[m][1]);
            }
            return {
              farmerIdx: c.idx,
              pts,
              totalDist,
              spotPos,
              phase: 'to_smoke',
              dist: 0,
              dwellTimer: 0,
              dwellDur: 13.0 + k * 1.5,
            };
          });
          sim.smokeDetour = { center: smokeSpots.center, actors, recorded: false };
          for (const a of actors) {
            sim.bedStates[a.farmerIdx] = null;
            markNightBusy(a.farmerIdx);
          }
        }
      }
    }

    // Advance an active nighttime stargaze before bedtime routing!
    if (sim.loversDetour?.mode === 'stargaze') {
      const ld = sim.loversDetour;
      const lSpeed = 1.34;
      const bothActors = [ld.actorA, ld.actorB].filter(Boolean);
      let allDone = true;
      for (const actor of bothActors) {
        if (actor.phase === 'to_lovers') {
          if (!stayUpWeatherOk) {
            actor.phase = 'from_lovers';
          } else {
            actor.dist += lSpeed * dtBed;
            if (actor.dist >= actor.totalDist) {
              actor.dist = actor.totalDist;
              actor.phase = 'celebrating';
              actor.dwellTimer = 0;
            }
          }
        } else if (actor.phase === 'celebrating') {
          actor.dwellTimer += dtBed;
          if (!stayUpWeatherOk || actor.dwellTimer >= actor.dwellDur) {
            actor.phase = 'from_lovers';
          }
        } else if (actor.phase === 'from_lovers') {
          actor.dist = Math.max(0, actor.dist - lSpeed * dtBed);
        }
        if (!(actor.phase === 'from_lovers' && actor.dist <= 0)) allDone = false;
      }
      if (
        !ld.recorded &&
        ld.actorA?.phase === 'celebrating' &&
        ld.actorB?.phase === 'celebrating' &&
        relGraphNight &&
        typeof relGraphNight.recordMilestone === 'function'
      ) {
        ld.recorded = true;
        const fA = farmers[ld.actorA.farmerIdx];
        const fB = farmers[ld.actorB.farmerIdx];
        if (fA && fB) {
          relGraphNight.recordMilestone(fA.id, fB.id, 'stargaze', {
            giverName: fA.shortName || fA.name,
            season: options.season || '',
            dayKey: nightDayKeyStr,
          });
        }
      }
      if (allDone) {
        if (ld.actorA) sim.bedStates[ld.actorA.farmerIdx] = null;
        if (ld.actorB) sim.bedStates[ld.actorB.farmerIdx] = null;
        sim.loversDetour = null;
        sim.nextStargazeAt = timeSec + 110.0;
      }
    }

    // Advance porch nightcap
    if (sim.nightcapDetour) {
      const nd = sim.nightcapDetour;
      const nSpeed = forceNightcap ? 1.9 : 1.32;
      const bothActors = [nd.actorA, nd.actorB].filter(Boolean);
      let allDone = true;
      for (const actor of bothActors) {
        if (actor.phase === 'to_porch') {
          if (!stayUpWeatherOk && !forceNightcap) {
            actor.phase = 'from_porch';
          } else {
            actor.dist += nSpeed * dtBed;
            if (actor.dist >= actor.totalDist) {
              actor.dist = actor.totalDist;
              actor.phase = 'sipping';
              actor.dwellTimer = 0;
            }
          }
        } else if (actor.phase === 'sipping') {
          actor.dwellTimer += dtBed;
          if ((!stayUpWeatherOk && !forceNightcap) || (!forceNightcap && actor.dwellTimer >= actor.dwellDur)) {
            actor.phase = 'from_porch';
          }
        } else if (actor.phase === 'from_porch') {
          actor.dist = Math.max(0, actor.dist - nSpeed * dtBed);
        }
        if (!(actor.phase === 'from_porch' && actor.dist <= 0)) allDone = false;
      }
      if (
        !nd.recorded &&
        nd.actorA?.phase === 'sipping' &&
        nd.actorB?.phase === 'sipping' &&
        relGraphNight &&
        typeof relGraphNight.recordMilestone === 'function'
      ) {
        nd.recorded = true;
        const fA = farmers[nd.actorA.farmerIdx];
        const fB = farmers[nd.actorB.farmerIdx];
        if (fA && fB) {
          relGraphNight.recordMilestone(fA.id, fB.id, 'porch_nightcap', {
            season: options.season || '',
            dayKey: nightDayKeyStr,
          });
        }
      }
      if (allDone) {
        if (nd.actorA) sim.bedStates[nd.actorA.farmerIdx] = null;
        if (nd.actorB) sim.bedStates[nd.actorB.farmerIdx] = null;
        sim.nightcapDetour = null;
      }
    }

    // Advance greenhouse smoke circle
    if (sim.smokeDetour) {
      const sd = sim.smokeDetour;
      const sSpeed = forceSmoke ? 1.9 : 1.3;
      let allDone = true;
      for (const actor of sd.actors || []) {
        if (actor.phase === 'to_smoke') {
          if (!stayUpWeatherOk && !forceSmoke) {
            actor.phase = 'from_smoke';
          } else {
            actor.dist += sSpeed * dtBed;
            if (actor.dist >= actor.totalDist) {
              actor.dist = actor.totalDist;
              actor.phase = 'circling';
              actor.dwellTimer = 0;
            }
          }
        } else if (actor.phase === 'circling') {
          actor.dwellTimer += dtBed;
          if ((!stayUpWeatherOk && !forceSmoke) || (!forceSmoke && actor.dwellTimer >= actor.dwellDur)) {
            actor.phase = 'from_smoke';
          }
        } else if (actor.phase === 'from_smoke') {
          actor.dist = Math.max(0, actor.dist - sSpeed * dtBed);
        }
        if (!(actor.phase === 'from_smoke' && actor.dist <= 0)) allDone = false;
      }
      if (
        !sd.recorded &&
        (sd.actors || []).filter((a) => a.phase === 'circling').length >= 2 &&
        relGraphNight &&
        typeof relGraphNight.recordMilestone === 'function'
      ) {
        sd.recorded = true;
        const a0 = sd.actors[0];
        const a1 = sd.actors[1];
        const fA = farmers[a0.farmerIdx];
        const fB = farmers[a1.farmerIdx];
        if (fA && fB) {
          relGraphNight.recordMilestone(fA.id, fB.id, 'greenhouse_smoke', {
            season: options.season || '',
            dayKey: nightDayKeyStr,
          });
        }
      }
      if (allDone) {
        for (const a of sd.actors || []) sim.bedStates[a.farmerIdx] = null;
        sim.smokeDetour = null;
      }
    }

    const stargazeIdx = new Set();
    if (sim.loversDetour?.mode === 'stargaze') {
      if (sim.loversDetour.actorA) stargazeIdx.add(sim.loversDetour.actorA.farmerIdx);
      if (sim.loversDetour.actorB) stargazeIdx.add(sim.loversDetour.actorB.farmerIdx);
    }
    const nightcapIdx = new Set();
    if (sim.nightcapDetour) {
      if (sim.nightcapDetour.actorA) nightcapIdx.add(sim.nightcapDetour.actorA.farmerIdx);
      if (sim.nightcapDetour.actorB) nightcapIdx.add(sim.nightcapDetour.actorB.farmerIdx);
    }
    const smokeIdx = new Set();
    if (sim.smokeDetour) {
      for (const a of sim.smokeDetour.actors || []) smokeIdx.add(a.farmerIdx);
    }

    const bDirNight = options.burglarState?.farmerDirective || null;
    return farmers.map((f, i) => {
      if (bDirNight && bDirNight.farmerIdx === i) {
        sim.actualPos[i] = [bDirNight.pos[0], bDirNight.pos[1]];
        return { ...bDirNight };
      }

      // Loving couple lingering under the stars instead of turning in just yet!
      if (stargazeIdx.has(i) && sim.loversDetour?.mode === 'stargaze') {
        const ld = sim.loversDetour;
        const isA = ld.actorA && ld.actorA.farmerIdx === i;
        const actor = isA ? ld.actorA : ld.actorB;
        const partner = isA ? ld.actorB : ld.actorA;
        if (actor.phase === 'celebrating') {
          sim.actualPos[i] = [actor.spotPos[0], actor.spotPos[1]];
          return {
            pos: [actor.spotPos[0], actor.spotPos[1], 0],
            // Side-by-side lawn chairs under the stars — shared skyward gaze, inner hands linked.
            facing: 1,
            backView: false,
            profileAmt: 0.62,
            screenHeading: -Math.PI * 0.5,
            isBridge: false,
            walkCycle: 0,
            strideAmp: 0,
            speed: 0,
            state: 'lovers_stargaze',
            stargazeRecline: false,
            holdingHands: true,
            meadowSit: true,
            romanticMoment: true,
            loversLead: isA,
            socialPartnerPos: partner ? [partner.spotPos[0], partner.spotPos[1], 0] : null,
            happyGlow: 1.0,
            visible: true,
            opacity: 1,
          };
        }
        const fwd = actor.phase === 'to_lovers';
        const s = sampleFishingWaypoints(actor.pts, actor.dist, fwd);
        sim.actualPos[i] = [s.pos[0], s.pos[1]];
        return {
          ...s,
          walkCycle: timeSec * 6.4 + i * 2.1,
          strideAmp: 0.88,
          speed: 1.34,
          state: 'walking',
          visible: true,
          opacity: 1,
        };
      }

      // Friends sharing a late porch nightcap with warm mugs!
      if (nightcapIdx.has(i) && sim.nightcapDetour) {
        const nd = sim.nightcapDetour;
        const isA = nd.actorA && nd.actorA.farmerIdx === i;
        const actor = isA ? nd.actorA : nd.actorB;
        const partner = isA ? nd.actorB : nd.actorA;
        if (actor.phase === 'sipping') {
          const dx = (partner?.spotPos?.[0] ?? actor.spotPos[0] + 1) - actor.spotPos[0];
          const dy = (partner?.spotPos?.[1] ?? actor.spotPos[1]) - actor.spotPos[1];
          const dLen = Math.hypot(dx, dy) || 1;
          const ux = dx / dLen;
          const uy = dy / dLen;
          const screenDx = 0.866 * ux - 0.5 * uy;
          const screenToward = 0.5 * ux + 0.866 * uy;
          sim.actualPos[i] = [actor.spotPos[0], actor.spotPos[1]];
          return {
            pos: [actor.spotPos[0], actor.spotPos[1], 0],
            facing: screenDx >= -0.02 ? 1 : -1,
            backView: screenToward < -0.42,
            profileAmt: Math.max(0.28, Math.min(1, 0.55 + Math.abs(screenDx) * 0.2)),
            screenHeading: Math.atan2(screenToward, screenDx),
            isBridge: false,
            walkCycle: 0,
            strideAmp: 0,
            speed: 0,
            state: 'porch_nightcap',
            meadowSit: true,
            holdingMug: true,
            socialPartnerPos: partner ? [partner.spotPos[0], partner.spotPos[1], 0] : null,
            happyGlow: 0.92,
            visible: true,
            opacity: 1,
          };
        }
        const fwd = actor.phase === 'to_porch';
        const s = sampleFishingWaypoints(actor.pts, actor.dist, fwd);
        sim.actualPos[i] = [s.pos[0], s.pos[1]];
        return {
          ...s,
          walkCycle: timeSec * 6.3 + i * 2.0,
          strideAmp: 0.86,
          speed: 1.32,
          state: 'walking',
          visible: true,
          opacity: 1,
        };
      }

      // Quiet greenhouse smoke circle under lantern light!
      if (smokeIdx.has(i) && sim.smokeDetour) {
        const sd = sim.smokeDetour;
        const actor = (sd.actors || []).find((a) => a.farmerIdx === i);
        if (actor?.phase === 'circling') {
          const dx = sd.center[0] - actor.spotPos[0];
          const dy = sd.center[1] - actor.spotPos[1];
          const dLen = Math.hypot(dx, dy) || 1;
          const ux = dx / dLen;
          const uy = dy / dLen;
          const screenDx = 0.866 * ux - 0.5 * uy;
          const screenToward = 0.5 * ux + 0.866 * uy;
          sim.actualPos[i] = [actor.spotPos[0], actor.spotPos[1]];
          return {
            pos: [actor.spotPos[0], actor.spotPos[1], 0],
            facing: screenDx >= -0.02 ? 1 : -1,
            backView: screenToward < -0.58,
            profileAmt: Math.max(0, Math.min(1, (Math.abs(screenDx) - 0.35) / 0.55)),
            screenHeading: Math.atan2(screenToward, screenDx),
            isBridge: false,
            walkCycle: 0,
            strideAmp: 0,
            speed: 0,
            state: 'greenhouse_smoke',
            happyGlow: 0.88,
            visible: true,
            opacity: 1,
          };
        }
        if (actor) {
          const fwd = actor.phase === 'to_smoke';
          const s = sampleFishingWaypoints(actor.pts, actor.dist, fwd);
          sim.actualPos[i] = [s.pos[0], s.pos[1]];
          return {
            ...s,
            walkCycle: timeSec * 6.2 + i * 1.9,
            strideAmp: 0.86,
            speed: 1.3,
            state: 'walking',
            visible: true,
            opacity: 1,
          };
        }
      }

      let bs = sim.bedStates[i];
      if (!bs) {
        const startPt = sim.actualPos?.[i] || null;
        if (!startPt) {
          bs = { phase: 'sleeping' };
        } else {
          const route = buildDryRouteBetween(parcel, startPt, cottageDoor);
          const totalDist = measureBedRoute(route);
          bs =
            totalDist < 0.45
              ? { phase: 'entering', fadeT: 0, route, totalDist, dist: totalDist }
              : { phase: 'to_bed', fadeT: 0, route, totalDist, dist: 0 };
        }
        sim.bedStates[i] = bs;
      } else if (bs.phase === 'exiting' || bs.phase === 'from_bed') {
        const curPt = bs.phase === 'from_bed' && bs.route ? sampleBedRoute(bs.route, bs.dist).pos : cottageDoor;
        const route = buildDryRouteBetween(parcel, curPt, cottageDoor);
        bs = { phase: 'to_bed', fadeT: 0, route, totalDist: measureBedRoute(route), dist: 0 };
        sim.bedStates[i] = bs;
      }

      if (bs.phase === 'to_bed') {
        bs.dist = Math.min(bs.totalDist, bs.dist + 1.65 * dtBed);
        const samp = sampleBedRoute(bs.route, bs.dist);
        sim.actualPos[i] = [samp.pos[0], samp.pos[1]];
        if (bs.dist >= bs.totalDist - 0.03) {
          bs.phase = 'entering';
          bs.fadeT = 0;
        }
        return {
          ...samp,
          walkCycle: timeSec * 6.8 + i * 1.4,
          strideAmp: 0.92,
          speed: 1.65,
          state: 'walking',
          goingToBed: true,
          visible: true,
          opacity: 1,
          dwellProgress: 0,
        };
      }
      if (bs.phase === 'entering') {
        bs.fadeT += dtBed;
        const op = Math.max(0, 1 - bs.fadeT / 0.65);
        sim.actualPos[i] = [cottageDoor[0], cottageDoor[1]];
        if (bs.fadeT >= 0.65) {
          bs.phase = 'sleeping';
          sim.actualPos[i] = null;
        }
        return {
          pos: [cottageDoor[0], cottageDoor[1], 0],
          facing: f.facing || 1,
          backView: true,
          profileAmt: 0.2,
          screenHeading: -Math.PI * 0.5,
          isBridge: false,
          walkCycle: timeSec * 4.0,
          strideAmp: 0.35,
          speed: 0.4,
          state: 'walking',
          goingToBed: true,
          visible: op > 0.02,
          opacity: op,
          dwellProgress: 0,
        };
      }
      sim.actualPos[i] = null;
      return {
        pos: [cottagePos[0], cottagePos[1], 0],
        facing: f.facing || 1,
        backView: false,
        profileAmt: 0.5,
        screenHeading: 0,
        isBridge: false,
        walkCycle: 0,
        strideAmp: 0,
        speed: 0,
        state: 'sleeping',
        indoors: true,
        indoorsReason: 'sleep',
        visible: false,
        opacity: 0,
        dwellProgress: 0.5,
      };
    });
  }

  // If Test Mode explicitly forces Winter Ice Skating, clear any active ice-fishing hole so skaters glide right out!
  if (options.forceSkating && sim) {
    sim.iceHole = null;
    sim.iceFishDetour = null;
  }
  const activeIceHoleBefore = getActiveIceFishingHole(parcel, timeSec, {
    season: options.season,
    worldHours: options.worldHours,
  });
  const skatingBlockedByIceHole = Boolean(
    !options.forceSkating && (activeIceHoleBefore || sim?.iceFishDetour)
  );
  const skatingActive = Boolean(options.skatingActive && parcel.pond && !skatingBlockedByIceHole);
  const fishingActive = Boolean(!skatingActive && options.fishingActive && findFishingSpot(parcel));
  const forceFishing = Boolean(options.forceFishing);

  const getHouseBreakMult = (idx) => {
    const p = crewProfiles?.[idx];
    if (!p) return 1.0;
    const share = p.effectiveBreakShare ?? p.breakShare ?? 0.5;
    // Diligent (~0.25) -> 0.72× shorter indoor break; Laid-Back/Daydreamer (~0.85) -> 1.92× longer indoor tea break!
    return Math.max(0.55, Math.min(2.2, 0.38 + share * 1.8));
  };

  // Pick 1–2 farmers most inclined toward a leisurely fishing break (each assigned a distinct unoccupied spot!)
  const fishingSpots = fishingActive ? findFishingSpots(parcel) : [];
  const fisherMap = new Map();
  if (fishingActive && fishingSpots.length > 0) {
    const ranked = farmers
      .map((_, i) => {
        const profile = crewProfiles?.[i];
        const baseBreak = profile?.breakShare ?? 0.52;
        const anglerBoost = profile?.personality?.id === 'angler' ? 0.25 : 0;
        const roleBias = farmers.length > 1 && i === 0 ? -0.15 : 0;
        return { i, score: baseBreak + anglerBoost + roleBias, isAngler: profile?.personality?.id === 'angler' };
      })
      .sort((a, b) => b.score - a.score);
    if (ranked.length > 0) {
      fisherMap.set(ranked[0].i, 0);
      // Allow a second farmer to fish at a SEPARATE unoccupied spot when fishing is previewed
      // or when a larger crew has a second avid angler!
      if (
        ranked.length >= 2 &&
        fishingSpots.length >= 2 &&
        (forceFishing || (farmers.length >= 3 && ranked[1].isAngler))
      ) {
        fisherMap.set(ranked[1].i, 1);
      }
    }
  }
  const isFisher = (idx) => fisherMap.has(idx);

  // Reset cleanly on first frame, rewind, or one-shot static export jump
  if (isFreshOrJump) {
    sim = {
      lastTime: timeSec,
      localTimes: farmers.map(() => timeSec),
      yielding: farmers.map(() => false),
      barnInsideMode: farmers.map(() => false),
      barnModeCycle: farmers.map(() => -999),
      benchDetour: null,
      nextBenchAt: timeSec + 14.0,
      benchRelaxCount: farmers.map(() => 0),
      petCuddles: farmers.map(() => null),
      petCooldownUntil: farmers.map(() => timeSec + 2.5),
      petTargetCooldown: new Map(),
      cuddleSeq: 0,
      socialPair: null,
      socialCooldownUntil: farmers.map(() => timeSec + 8.0),
      lastLeisureAt: farmers.map(() => -999),
      heartbreakShock: farmers.map(() => null),
      poopMad: farmers.map(() => null),
      poopDodgeToast: farmers.map(() => null),
      steppedPoopIds: farmers.map(() => new Set()),
      dodgedPoopIds: farmers.map(() => new Set()),
      bedStates: farmers.map(() => null),
      socialSeq: 0,
      cowSideChoice: farmers.map(() => new Map()),
      actualPos: farmers.map(() => null),
      cowLag: farmers.map(() => 0),
      squareDetour: null,
      nextSquareAt: timeSec + 125.0,
      craftShareDetour: null,
      nextCraftShareAt: timeSec + 38.0,
      partyBoostUntil: 0,
      partyKind: null,
      campfireDetour: null,
      nextCampfireAt: timeSec + 28.0,
      birthdayDetour: null,
      nextBirthdayAt: timeSec + 4.0,
      loversDetour: null,
      nextLoversAt: timeSec + 24.0,
      nextStargazeAt: timeSec + 40.0,
      nightcapDetour: null,
      smokeDetour: null,
      iceHole: sim?.iceHole ? { ...sim.iceHole, activeFisher: false } : null,
      iceFishDetour: null,
      nextIceFishAt: timeSec + 9.0,
      skateDetours: [],
      nextSkateAt: timeSec + 2.0,
    };
    farmerSimCache.set(parcel, sim);
  }
  if (!sim.bedStates) sim.bedStates = farmers.map(() => null);
  if (!Array.isArray(sim.lastLeisureAt) || sim.lastLeisureAt.length !== farmers.length) {
    sim.lastLeisureAt = farmers.map(() => -999);
  }
  const markLeisure = (...idxs) => {
    for (const idx of idxs) {
      if (Number.isInteger(idx) && idx >= 0 && idx < farmers.length) sim.lastLeisureAt[idx] = timeSec;
    }
  };
  const leisureRecencyPenalty = (idx) => {
    const gap = timeSec - (sim.lastLeisureAt[idx] ?? -999);
    if (gap < 28) return 16;
    if (gap < 55) return 8;
    if (gap < 95) return 3.5;
    return 0;
  };
  const jitterCooldown = (base, spread, salt = 0) => {
    const t = Math.abs(Math.sin((timeSec + salt * 1.7) * 0.41));
    return base + (t - 0.5) * 2 * spread;
  };
  // Serialize brand-new leisure so watching doesn't stack bench+dance+campfire in one beat.
  if (!Number.isFinite(sim.nextAnyLeisureAt)) sim.nextAnyLeisureAt = timeSec;
  const LEISURE_START_GAP = 9.5;
  const canStartNewLeisure = (force = false) => Boolean(force) || timeSec >= (sim.nextAnyLeisureAt || 0);
  const noteLeisureStart = () => {
    sim.nextAnyLeisureAt = timeSec + LEISURE_START_GAP;
  };
  const seededUnit = (...salts) => {
    let acc = timeSec * 1.913;
    for (let s = 0; s < salts.length; s++) acc += (Number(salts[s]) || 0) * (3.7 + s * 2.1);
    return Math.abs(Math.sin(acc)) % 1;
  };
  if (sim.nextSquareAt === undefined) sim.nextSquareAt = timeSec + 125.0;
  if (sim.nextCampfireAt === undefined) sim.nextCampfireAt = timeSec + 28.0;
  if (sim.nextBirthdayAt === undefined) sim.nextBirthdayAt = timeSec + 4.0;
  if (sim.nextLoversAt === undefined) sim.nextLoversAt = timeSec + 24.0;
  if (sim.nextStargazeAt === undefined) sim.nextStargazeAt = timeSec + 40.0;
  if (sim.nextIceFishAt === undefined) sim.nextIceFishAt = timeSec + 9.0;
  if (!Array.isArray(sim.skateDetours)) sim.skateDetours = [];
  if (sim.nextSkateAt === undefined) sim.nextSkateAt = timeSec + 2.0;
  if (!sim.poopDodgeToast) sim.poopDodgeToast = farmers.map(() => null);
  if (!sim.dodgedPoopIds) sim.dodgedPoopIds = farmers.map(() => new Set());
  if (!sim.actualPos) {
    sim.cowSideChoice = farmers.map(() => new Map());
    sim.actualPos = farmers.map(() => null);
    sim.cowLag = farmers.map(() => 0);
  }
  if (!sim.unstuckRoute) sim.unstuckRoute = farmers.map(() => null);
  if (!sim.stuckWatch) sim.stuckWatch = farmers.map(() => null);

  const dt = Math.max(0, Math.min(0.12, timeSec - sim.lastTime));
  sim.lastTime = timeSec;
  // Follower screens (and pre-welcome initial hydration) never start unforced local detours —
  // only the authoritative room leader initiates new detours so two screens never diverge or teleport!
  const isFollower = Boolean(options.isFollower);

  const weather = options.weather || 'clear';
  const benchAllowed =
    !skatingActive &&
    !nightSleep &&
    (options.forceBench || options.forceCoupleBench || (weather !== 'rain' && weather !== 'snow'));
  const bench = benchAllowed ? findRiversideBench(parcel) : null;
  const petStates = Array.isArray(options.petStates) ? options.petStates : null;
  const petDefs = parcel.fauna?.pets || [];

  const barnContext = options.barnContext || null;
  const getTendInsideBarn = (f, i, sampleT) => {
    if (!barnContext) return false;
    const timing = resolveFarmerLegTiming(f, sampleT, { houseBreakMult: getHouseBreakMult(i) });
    const activeLeg = timing.leg;
    if (!activeLeg || !activeLeg.barnChore) return false;
    const cIdx = timing.cycleIdx;
    const tInCyc = timing.t;
    const dh = timing.dwellHome;
    // Latch inside-barn vs outdoor mode ONLY on a fresh cycle OR while walking outside the home dwell
    // so mid-dwell weather or animal transitions can NEVER cause a farmer teleport!
    if (sim.barnModeCycle[i] !== cIdx || tInCyc >= dh) {
      const wantsInside = Boolean(
        barnContext.barnShelter ||
          (barnContext.shelteredCount > 0 &&
            (activeLeg.feedsChickens
              ? barnContext.outdoorHens === 0
              : barnContext.outdoorHens === 0 && barnContext.outdoorBarnLivestock === 0))
      );
      sim.barnInsideMode[i] = wantsInside;
      sim.barnModeCycle[i] = cIdx;
    }
    return Boolean(sim.barnInsideMode[i]);
  };

  // Evaluate current positions & short lookahead (~1.0s) along each farmer's route
  const cur = farmers.map((f, i) =>
    evaluateFarmerState(f, sim.localTimes[i], {
      houseBreakMult: getHouseBreakMult(i),
      tendInsideBarn: getTendInsideBarn(f, i, sim.localTimes[i]),
    })
  );
  const ahead = farmers.map((f, i) =>
    evaluateFarmerState(f, sim.localTimes[i] + 1.05, {
      houseBreakMult: getHouseBreakMult(i),
      tendInsideBarn: sim.barnInsideMode[i],
    })
  );

  // ==================== 1. RIVERSIDE BENCH RELAXATION & COUPLE BENCH DATE (ZERO-TELEPORT) ====================
  const relGraph = options.relationshipGraph || null;
  let completedBenchDate = null;
  // Never hijack a farmer for a meadow bench/square/campfire detour while they're inside the walled/fenced farm enclosure!
  const primaryArea = (parcel.farmAreas || []).find((fa) => fa.role === 'primary') || null;
  const isInsideEnclosedFarm = (pt) => {
    if (!primaryArea || !pt) return false;
    const h = primaryArea.heading || 0;
    const dx = pt[0] - primaryArea.center[0];
    const dy = pt[1] - primaryArea.center[1];
    const lx = dx * Math.cos(-h) - dy * Math.sin(-h);
    const ly = dx * Math.sin(-h) + dy * Math.cos(-h);
    return Math.abs(lx) < primaryArea.w * 0.5 + 0.35 && Math.abs(ly) < primaryArea.d * 0.5 + 0.35;
  };
  const isOnBenchDetour = (idx) => {
    const bd = sim.benchDetour;
    if (!bd) return false;
    if (bd.farmerIdx === idx) return !(bd.phase === 'from_bench' && bd.dist <= 0);
    if (bd.partner && bd.partner.farmerIdx === idx) {
      return !(bd.partner.phase === 'from_bench' && bd.partner.dist <= 0);
    }
    return false;
  };
  const isOnSquareDetour = (idx) => {
    const sd = sim.squareDetour;
    if (!sd) return false;
    if (sd.farmerIdx === idx) return !(sd.phase === 'from_square' && sd.dist <= 0);
    if (sd.partner && sd.partner.farmerIdx === idx) {
      return !(sd.partner.phase === 'from_square' && sd.partner.dist <= 0);
    }
    if (Array.isArray(sd.extras)) {
      return sd.extras.some((ex) => ex.farmerIdx === idx && !(ex.phase === 'from_square' && ex.dist <= 0));
    }
    return false;
  };
  const isOnCraftShareDetour = (idx) => {
    const cs = sim.craftShareDetour;
    if (!cs) return false;
    if (cs.host.farmerIdx === idx) return !(cs.host.phase === 'from_share' && cs.host.dist <= 0);
    if (cs.guest && cs.guest.farmerIdx === idx) {
      return !(cs.guest.phase === 'from_share' && cs.guest.dist <= 0);
    }
    return false;
  };
  const isOnCampfireDetour = (idx) => {
    const cf = sim.campfireDetour;
    if (!cf) return false;
    return cf.actors.some((a) => a.farmerIdx === idx && !(a.phase === 'from_fire' && a.dist <= 0));
  };
  const isOnIceFishDetour = (idx) => {
    const ic = sim.iceFishDetour;
    if (!ic) return false;
    return ic.farmerIdx === idx && !(ic.phase === 'from_ice' && ic.dist <= 0);
  };
  const isOnSkateDetour = (idx) => {
    if (!Array.isArray(sim.skateDetours)) return false;
    return sim.skateDetours.some((a) => {
      if (!a || a.farmerIdx !== idx) return false;
      if (a.phase !== 'from_pond') return true;
      if (a.leaveForward) return a.dist < a.totalDist - 0.02;
      return a.dist > 0;
    });
  };
  const isOnBirthdayDetour = (idx) => {
    const bd = sim.birthdayDetour;
    if (!bd) return false;
    return (bd.actors || []).some((a) => a.farmerIdx === idx && !(a.phase === 'from_party' && a.dist <= 0));
  };
  const isOnLoversDetour = (idx) => {
    const ld = sim.loversDetour;
    if (!ld) return false;
    if (ld.actorA && ld.actorA.farmerIdx === idx && !(ld.actorA.phase === 'from_lovers' && ld.actorA.dist <= 0)) {
      return true;
    }
    if (ld.actorB && ld.actorB.farmerIdx === idx && !(ld.actorB.phase === 'from_lovers' && ld.actorB.dist <= 0)) {
      return true;
    }
    return false;
  };
  const isOnUnstuckRoute = (idx) => Boolean(sim.unstuckRoute && sim.unstuckRoute[idx]);

  // Advance any active dry Unstuck Reroute so trapped farmers walk cleanly over the bridge / around obstacles back onto their route!
  for (let i = 0; i < farmers.length; i++) {
    const ur = sim.unstuckRoute[i];
    if (!ur) continue;
    ur.dist += 1.72 * dt;
    ur.age = (ur.age || 0) + dt;
    if (ur.dist >= ur.totalDist - 0.04 || ur.age > 38.0) {
      sim.unstuckRoute[i] = null;
      sim.stuckWatch[i] = null;
      sim.cowLag[i] = 0;
      if (sim.lagStuckTimer) sim.lagStuckTimer[i] = 0;
      if (sim.cowSideChoice?.[i]) sim.cowSideChoice[i].clear();
    }
  }

  if (sim.benchDetour) {
    const bd = sim.benchDetour;
    const benchSpeed = 1.28;
    const forceSit = Boolean(options.forceBench || options.forceCoupleBench);
    // Advance primary farmer (pausing gently while curving around a grazing cow!)
    const bdLag = sim.cowLag?.[bd.farmerIdx] || 0;
    if (bd.phase === 'to_bench') {
      if (!benchAllowed) {
        bd.phase = 'from_bench';
      } else if (bdLag <= 0.65) {
        bd.dist += benchSpeed * dt;
        if (bd.dist >= bd.totalDist) {
          bd.dist = bd.totalDist;
          const ap = sim.actualPos?.[bd.farmerIdx];
          const seatDist = ap && bd.seatPt ? Math.hypot(ap[0] - bd.seatPt[0], ap[1] - bd.seatPt[1]) : 0;
          if (seatDist <= 1.05) {
            bd.phase = 'sitting';
            bd.sitTimer = 0;
          } else {
            bd.stuckTimer = (bd.stuckTimer || 0) + dt;
            if (bd.stuckTimer > 2.0) {
              bd.phase = 'from_bench';
            }
          }
        }
      }
    } else if (bd.phase === 'sitting') {
      bd.sitTimer += dt;
      if (bd.sitTimer >= 3.2 && !bd.countedRelax) {
        bd.countedRelax = true;
        sim.benchRelaxCount[bd.farmerIdx] = (sim.benchRelaxCount[bd.farmerIdx] || 0) + 1;
      }
      const partnerStillArriving = bd.partner && bd.partner.phase === 'to_bench';
      if (!benchAllowed || (!forceSit && !partnerStillArriving && bd.sitTimer >= bd.sitDur)) {
        bd.phase = 'from_bench';
      }
    } else if (bd.phase === 'from_bench') {
      if (bdLag <= 0.65) {
        bd.dist = Math.max(0, bd.dist - benchSpeed * dt);
      }
    }

    // Advance optional romantic couple partner sitting right beside them on the cedar bench!
    if (bd.partner) {
      const bp = bd.partner;
      const bpLag = sim.cowLag?.[bp.farmerIdx] || 0;
      if (bp.phase === 'to_bench') {
        if (!benchAllowed || bd.phase === 'from_bench') {
          bp.phase = 'from_bench';
        } else if (bpLag <= 0.65) {
          bp.dist += benchSpeed * dt;
          if (bp.dist >= bp.totalDist) {
            bp.dist = bp.totalDist;
            bp.phase = 'sitting';
            bp.sitTimer = 0;
          }
        }
      } else if (bp.phase === 'sitting') {
        bp.sitTimer += dt;
        if (bp.sitTimer >= 3.2 && !bp.countedRelax) {
          bp.countedRelax = true;
          sim.benchRelaxCount[bp.farmerIdx] = (sim.benchRelaxCount[bp.farmerIdx] || 0) + 1;
        }
        if (bd.phase === 'sitting' && !bd.countedDate && Math.min(bd.sitTimer, bp.sitTimer) >= 2.8) {
          bd.countedDate = true;
          sim.socialSeq = (sim.socialSeq || 0) + 1;
          completedBenchDate = {
            seq: sim.socialSeq,
            idxA: bd.farmerIdx,
            idxB: bp.farmerIdx,
          };
        }
        // Stagger partner's departure by ~3.0s after primary stands up so they NEVER walk on top of each other even through narrow gates!
        if (bd.phase === 'from_bench') {
          bp.leaveWait = (bp.leaveWait || 0) + dt;
        }
        const staggeredLeave = bd.phase === 'from_bench' && (bp.leaveWait || 0) >= 3.0;
        if (!benchAllowed || staggeredLeave || (!forceSit && bp.sitTimer >= bd.sitDur + 3.0)) {
          bp.phase = 'from_bench';
        }
      } else if (bp.phase === 'from_bench') {
        if (bpLag <= 0.65) {
          const nextDist = Math.max(0, bp.dist - benchSpeed * 0.90 * dt);
          let tooClose = false;
          if (bd.phase === 'from_bench' && bd.dist > 0) {
            const pA = sampleFishingWaypoints(bd.pts, bd.dist, false).pos;
            const pB = sampleFishingWaypoints(bp.pts, nextDist, false).pos;
            if (Math.hypot(pA[0] - pB[0], pA[1] - pB[1]) < 1.35) tooClose = true;
          }
          if (!tooClose) bp.dist = nextDist;
        }
      }
    }

    const primaryDone = bd.phase === 'from_bench' && bd.dist <= 0;
    const partnerDone = !bd.partner || (bd.partner.phase === 'from_bench' && bd.partner.dist <= 0);

    // Dynamic partner join: if a solo farmer is heading to/sitting on the bench and their partner (or any eligible mate under forceCoupleBench) becomes free, join them!
    if (!bd.partner && bd.phase !== 'from_bench' && benchAllowed && farmers.length >= 2) {
      const avail = [];
      for (let i = 0; i < farmers.length; i++) {
        if (i === bd.farmerIdx) continue;
        const inSocial = Boolean(sim.socialPair && (sim.socialPair.idxA === i || sim.socialPair.idxB === i));
        if (isOnSkateDetour(i) || isFisher(i) || sim.petCuddles[i] || inSocial || sim.heartbreakShock?.[i]) continue;
        const st = cur[i];
        if (!st || !st.visible || st.isBridge) continue;
        if (!options.forceCoupleBench && st.carryingGood) continue;
        if (st.state !== 'walking' && st.state !== 'tending') continue;
        avail.push(i);
      }
      if (avail.length > 0) {
        const matchId = relGraph?.findBenchDatePartner(farmers[bd.farmerIdx].id, avail.map((idx) => farmers[idx].id)) || null;
        const joinIdx = matchId ? farmers.findIndex((f) => f.id === matchId) : options.forceCoupleBench ? avail[0] : -1;
        if (joinIdx >= 0) {
          // Always free the left seat for the primary so the joiner can take right (no stacked sits!)
          bd.seatPt = bench.seatLeftPt;
          const landB = buildDryRouteBetween(parcel, cur[joinIdx].pos, bench.approachRightPt || bench.approachPt);
          let approachDistB = 0;
          for (let k = 0; k < landB.length - 1; k++) {
            approachDistB += Math.hypot(landB[k + 1][0] - landB[k][0], landB[k + 1][1] - landB[k][1]);
          }
          const fullPtsB = [...landB, ...bench.deckEntryRightPts];
          let totalDistB = 0;
          for (let k = 0; k < fullPtsB.length - 1; k++) {
            totalDistB += Math.hypot(fullPtsB[k + 1][0] - fullPtsB[k][0], fullPtsB[k + 1][1] - fullPtsB[k][1]);
          }
          bd.partner = {
            farmerIdx: joinIdx,
            pts: fullPtsB,
            approachDist: approachDistB,
            totalDist: totalDistB,
            phase: 'to_bench',
            dist: 0,
            sitTimer: 0,
            leaveWait: 0,
            countedRelax: false,
            seatPt: bench.seatRightPt,
          };
        }
      }
    }

    if (primaryDone && partnerDone) {
      sim.benchDetour = null;
      sim.nextBenchAt = timeSec + jitterCooldown(52, 12, 1.1);
    }
  } else if (
    bench &&
    (options.forceBench ||
      options.forceCoupleBench ||
      (!isFollower && timeSec >= sim.nextBenchAt && canStartNewLeisure(false)))
  ) {
    // Pick the nearest eligible outdoor farmer (preferring same side of creek, not skating/fishing/carrying!)
    const eligible = [];
    for (let i = 0; i < farmers.length; i++) {
      const inSocial = Boolean(sim.socialPair && (sim.socialPair.idxA === i || sim.socialPair.idxB === i));
      if (isOnSkateDetour(i) || isFisher(i) || isOnSquareDetour(i) || isOnCraftShareDetour(i) || isOnCampfireDetour(i) || isOnIceFishDetour(i) || isOnBirthdayDetour(i) || isOnLoversDetour(i) || isOnUnstuckRoute(i) || sim.petCuddles[i] || inSocial || sim.heartbreakShock?.[i]) continue;
      const st = cur[i];
      if (!st || !st.visible || st.isBridge) continue;
      const curRealPos = sim.actualPos?.[i] || st.pos;
      if (!options.forceBench && !options.forceCoupleBench && (st.carryingGood || isInsideEnclosedFarm(curRealPos))) continue;
      if (st.state !== 'walking' && st.state !== 'tending') continue;
      const d = Math.hypot(st.pos[0] - bench.approachPt[0], st.pos[1] - bench.approachPt[1]);
      const breakShare = crewProfiles?.[i]?.breakShare ?? 0.55;
      // Prefer farmers who haven't just finished another leisure beat — spreads the cast
      eligible.push({
        idx: i,
        score: d - breakShare * 6.5 + leisureRecencyPenalty(i),
        dist: d,
        breakShare,
      });
    }
    eligible.sort((a, b) => a.score - b.score);

    const best = eligible[0];
    if (best) {
      // Check if an available romantic partner / crush can join for a cozy side-by-side bench date!
      let partnerIdx = -1;
      if (eligible.length >= 2) {
        const candidateIds = eligible.slice(1).map((e) => farmers[e.idx].id);
        const matchId = relGraph?.findBenchDatePartner(farmers[best.idx].id, candidateIds) || null;
        if (matchId) {
          partnerIdx = farmers.findIndex((f) => f.id === matchId);
        } else if (options.forceCoupleBench) {
          partnerIdx = eligible[1].idx;
        }
      }

      const buildBenchRoute = (fIdx, entryPts, approachTarget) => {
        const startPos = sim.actualPos?.[fIdx] || cur[fIdx].pos;
        const landRoute = buildDryRouteBetween(parcel, startPos, approachTarget || bench.approachPt);
        let approachDist = 0;
        for (let k = 0; k < landRoute.length - 1; k++) {
          approachDist += Math.hypot(landRoute[k + 1][0] - landRoute[k][0], landRoute[k + 1][1] - landRoute[k][1]);
        }
        const fullPts = [...landRoute, ...entryPts];
        let totalDist = 0;
        for (let k = 0; k < fullPts.length - 1; k++) {
          totalDist += Math.hypot(fullPts[k + 1][0] - fullPts[k][0], fullPts[k + 1][1] - fullPts[k][1]);
        }
        return { fullPts, approachDist, totalDist };
      };

      const isCouple = partnerIdx >= 0;
      if (options.forceCoupleBench && !isCouple) {
        // Wait for at least 2 eligible farmers before starting a forced Couple Bench Date!
      } else {
      // Honor seats already taken by visitors from the previous villager frame.
      const taken = getNotedBenchSeatClaims(parcel);
      const leftFree = !taken.has('left');
      const rightFree = !taken.has('right');
      if (isCouple && (!leftFree || !rightFree)) {
        // Wait — both seats needed for a couple date.
      } else if (!isCouple && !leftFree && !rightFree) {
        // Bench full — try again next leisure window.
      } else {
        const primarySide = leftFree ? 'left' : 'right';
        const primaryEntry =
          primarySide === 'left' ? bench.deckEntryLeftPts : bench.deckEntryRightPts;
        const primaryApproach =
          primarySide === 'left'
            ? bench.approachLeftPt || bench.approachPt
            : bench.approachRightPt || bench.approachPt;
        const primarySeat = primarySide === 'left' ? bench.seatLeftPt : bench.seatRightPt;
        const rA = buildBenchRoute(best.idx, primaryEntry, primaryApproach);
        const partnerObj =
          isCouple && rightFree && primarySide === 'left'
            ? (() => {
                const rB = buildBenchRoute(partnerIdx, bench.deckEntryRightPts, bench.approachRightPt);
                return {
                  farmerIdx: partnerIdx,
                  pts: rB.fullPts,
                  approachDist: rB.approachDist,
                  totalDist: rB.totalDist,
                  phase: 'to_bench',
                  dist: 0,
                  sitTimer: 0,
                  leaveWait: 0,
                  countedRelax: false,
                  seatPt: bench.seatRightPt,
                };
              })()
            : null;

        sim.benchDetour = {
          farmerIdx: best.idx,
          pts: rA.fullPts,
          approachDist: rA.approachDist,
          totalDist: rA.totalDist,
          phase: 'to_bench',
          dist: 0,
          sitTimer: 0,
          sitDur: 11.0 + best.breakShare * 4.5,
          bench,
          seatPt: primarySeat,
          countedRelax: false,
          countedDate: false,
          partner: partnerObj,
        };
        markLeisure(best.idx, partnerObj ? partnerIdx : -1);
        noteLeisureStart();
      }
      }
    }
  }

  // ==================== 1b. FARM DANCING & ROMANTIC MOMENTS (ZERO-TELEPORT!) ====================
  // Venues: Farm Square (preferred), open meadow, dockside yard, barn yard.
  //   - Villagers dancing (`options.squareDanceActive`) pull nearby farmers onto the same ring!
  //   - Wine / Sunleaf (`partyBoostActive`) prefers a festive Farm Square party when one exists.
  //   - Romantic pairs can also slow-dance at whichever venue the session picked.
  const danceWeatherOk =
    !skatingActive && weather !== 'rain' && weather !== 'snow' && weather !== 'storm' && weather !== 'blizzard';
  const danceVenues = danceWeatherOk ? buildFarmDanceVenues(parcel) : [];
  const danceAllowed = danceVenues.length > 0;
  const partyBoostActive = Boolean(
    (sim.partyBoostUntil && timeSec < sim.partyBoostUntil && timeSec >= sim.partyBoostUntil - 120) ||
      options.forcePartyDance
  );
  const squareDanceActive = Boolean(options.squareDanceActive);
  const occupiedSquareSpots = new Set(Array.isArray(options.occupiedSquareSpots) ? options.occupiedSquareSpots : []);

  if (sim.squareDetour) {
    const sd = sim.squareDetour;
    // Recover venue geometry for older snapshots that only stored Farm Square indices.
    if (!sd.danceSpots || !sd.danceCenter) {
      const fallback = danceVenues.find((v) => v.kind === (sd.venueKind || 'square')) || danceVenues[0];
      if (fallback) {
        sd.venueKind = fallback.kind;
        sd.danceCenter = fallback.center;
        sd.danceSpots = fallback.danceSpots;
        sd.baseSpotIdx = fallback.baseSpotIdx;
      } else if (parcel.farmSquare?.danceSpots) {
        sd.venueKind = 'square';
        sd.danceCenter = parcel.farmSquare.center;
        sd.danceSpots = parcel.farmSquare.danceSpots;
        sd.baseSpotIdx = 0;
      }
    }
    const venueSpots = Array.isArray(sd.danceSpots) ? sd.danceSpots : [];
    const forceSq = Boolean(options.forceSquareDance || options.forceSquareRomance);
    const sqSpeed = forceSq ? 1.95 : 1.32;
    // Allow smooth live switching between Town Square Dance and Town Square Romance in Test Mode!
    if (options.forceSquareRomance && sd.mode === 'dance' && sd.partner) {
      sd.mode = 'romance';
    } else if (options.forceSquareDance && sd.mode === 'romance') {
      sd.mode = 'dance';
    }
    // Allow other available outdoor crewmates to join an active dance party mid-dance!
    if (
      danceAllowed &&
      sd.mode === 'dance' &&
      (partyBoostActive || squareDanceActive || forceSq) &&
      sd.phase !== 'from_square' &&
      venueSpots.length >= 2
    ) {
      if (!Array.isArray(sd.extras)) sd.extras = [];
      const inSqIdxs = new Set([
        sd.farmerIdx,
        ...(sd.partner ? [sd.partner.farmerIdx] : []),
        ...sd.extras.map((e) => e.farmerIdx),
      ]);
      const usedSpots = new Set([
        sd.spotIdx,
        ...(sd.partner ? [sd.partner.spotIdx] : []),
        ...sd.extras.map((e) => e.spotIdx),
        ...occupiedSquareSpots,
      ]);
      if (inSqIdxs.size < Math.min(4, farmers.length)) {
        for (let fi = 0; fi < farmers.length; fi++) {
          if (inSqIdxs.has(fi)) continue;
          const inSocial = Boolean(sim.socialPair && (sim.socialPair.idxA === fi || sim.socialPair.idxB === fi));
          if (
            isOnSkateDetour(fi) ||
            isFisher(fi) ||
            isOnBenchDetour(fi) ||
            isOnCraftShareDetour(fi) ||
            isOnCampfireDetour(fi) ||
            isOnIceFishDetour(fi) ||
            sim.petCuddles[fi] ||
            inSocial ||
            sim.heartbreakShock?.[fi] ||
            sim.poopMad?.[fi]
          ) {
            continue;
          }
          const fst = cur[fi];
          if (!fst || !fst.visible || fst.isBridge) continue;
          if (!forceSq && (fst.carryingGood || isInsideEnclosedFarm(fst.pos) || (sim.cowLag?.[fi] || 0) > 0.35)) continue;
          const localFree = venueSpots.findIndex((_, idx) => !usedSpots.has((sd.baseSpotIdx || 0) + idx));
          const localIdx = localFree >= 0 ? localFree : inSqIdxs.size % venueSpots.length;
          const spotIdx = (sd.baseSpotIdx || 0) + localIdx;
          const targetPos = venueSpots[localIdx];
          const startPos = sim.actualPos[fi] || fst.pos;
          const pts = buildDryRouteBetween(parcel, startPos, targetPos);
          let totalDist = 0;
          for (let k = 0; k < pts.length - 1; k++) {
            totalDist += Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
          }
          sd.extras.push({
            farmerIdx: fi,
            pts,
            totalDist,
            spotIdx,
            spotPos: targetPos,
            phase: 'to_square',
            dist: 0,
            dwellTimer: 0,
            dwellDur: sd.dwellDur || 12.0,
          });
          inSqIdxs.add(fi);
          usedSpots.add(spotIdx);
          if (inSqIdxs.size >= Math.min(4, farmers.length)) break;
        }
      }
    }

    // Count live people dancing (farmers + villagers):
    // When >= 3 people are dancing together, extend the dance and (on Farm Square only) party-lantern mode!
    const allSqActors = [sd, ...(sd.partner ? [sd.partner] : []), ...(Array.isArray(sd.extras) ? sd.extras : [])];
    const liveFarmerDancers = allSqActors.filter((a) => a && a.phase === 'in_square').length;
    const totalSquareDancers = liveFarmerDancers + (options.villagerSquareDancerCount || 0);
    const bigDanceParty = totalSquareDancers >= 3;
    if (bigDanceParty && (sd.venueKind || 'square') === 'square') sd.bigPartyActive = true;
    // Party mode slows the dance clock a bit, but never enough to look "stuck waving" forever.
    const dwellRate = bigDanceParty ? 0.42 : 1.0;
    const maxWallDwell = bigDanceParty ? 18.5 : Math.max(10, Number(sd.dwellDur) || 12);

    const stepActor = (actor) => {
      if (actor.phase === 'to_square') {
        if (!danceAllowed) {
          actor.phase = 'from_square';
        } else {
          actor.dist += sqSpeed * dt;
          if (actor.dist >= actor.totalDist) {
            actor.dist = actor.totalDist;
            actor.phase = 'in_square';
            actor.dwellTimer = 0;
            actor.wallDwell = 0;
          }
        }
      } else if (actor.phase === 'in_square') {
        actor.dwellTimer += dt * dwellRate;
        actor.wallDwell = (actor.wallDwell || 0) + dt;
        if (
          !danceAllowed ||
          (!forceSq && (actor.dwellTimer >= actor.dwellDur || actor.wallDwell >= maxWallDwell))
        ) {
          actor.phase = 'from_square';
        }
      } else if (actor.phase === 'from_square') {
        actor.dist = Math.max(0, actor.dist - sqSpeed * dt);
      }
      return actor.phase === 'from_square' && actor.dist <= 0;
    };
    const pDone = stepActor(sd);
    const bDone = sd.partner ? stepActor(sd.partner) : true;
    const exDone = Array.isArray(sd.extras) ? sd.extras.every((ex) => stepActor(ex)) : true;
    if (pDone && bDone && exDone) {
      sim.squareDetour = null;
      // Keep party energy without starving bench/campfire/social — floor stays leisure-scale.
      sim.nextSquareAt = timeSec + (partyBoostActive ? 42.0 : jitterCooldown(68, 14, 2.4));
      sim.nextSquareJoinAt = timeSec + (partyBoostActive ? 18.0 : jitterCooldown(22, 6, 2.6));
    }
  } else if (
    danceAllowed &&
    (options.forceSquareDance ||
      options.forceSquareRomance ||
      (!isFollower &&
        canStartNewLeisure(Boolean(squareDanceActive || partyBoostActive)) &&
        // When a lovers picnic/stargaze is due, leave the dance floor free this beat so romance isn't starved.
        !(
          !sim.loversDetour &&
          farmers.length >= 2 &&
          weather !== 'rain' &&
          weather !== 'snow' &&
          weather !== 'storm' &&
          weather !== 'blizzard' &&
          ((timeSec >= sim.nextLoversAt && !nightSleep) ||
            (timeSec >= sim.nextStargazeAt &&
              (options.lighting === 'moonlit' ||
                (Number.isFinite(options.hour) && options.hour >= 19.25 && options.hour < 21))))
        ) &&
        ((partyBoostActive && timeSec >= (sim.nextSquareJoinAt ?? 0)) ||
          (squareDanceActive && timeSec >= (sim.nextSquareJoinAt ?? 0)) ||
          timeSec >= sim.nextSquareAt)))
  ) {
    const venue = pickFarmDanceVenue(danceVenues, timeSec, {
      forceSquareDance: options.forceSquareDance,
      forceSquareRomance: options.forceSquareRomance,
      preferSquare: partyBoostActive || squareDanceActive,
    }, occupiedSquareSpots);
    if (venue?.danceSpots?.length >= 2) {
    const [sqCx, sqCy] = venue.center;
    const eligible = [];
    for (let i = 0; i < farmers.length; i++) {
      const inSocial = Boolean(sim.socialPair && (sim.socialPair.idxA === i || sim.socialPair.idxB === i));
      if (
        isOnSkateDetour(i) ||
        isFisher(i) ||
        isOnBenchDetour(i) ||
        isOnCraftShareDetour(i) ||
        isOnCampfireDetour(i) ||
        isOnIceFishDetour(i) ||
        sim.petCuddles[i] ||
        inSocial ||
        sim.heartbreakShock?.[i] ||
        sim.poopMad?.[i]
      ) {
        continue;
      }
      const st = cur[i];
      if (!st || !st.visible || st.isBridge) continue;
      const curRealPos = sim.actualPos[i] || st.pos;
      if (
        !options.forceSquareDance &&
        !options.forceSquareRomance &&
        (st.carryingGood ||
          isInsideEnclosedFarm(st.pos) ||
          isInsideEnclosedFarm(curRealPos) ||
          (sim.cowLag?.[i] || 0) > 0.35 ||
          farmers[i].role === 'barn_chore' ||
          farmers[i].role === 'watermill_chore' ||
          farmers[i].barnChore)
      ) {
        continue;
      }
      if (
        !options.forceSquareDance &&
        !options.forceSquareRomance &&
        st.state !== 'walking' &&
        st.state !== 'tending'
      ) {
        continue;
      }
      const d = Math.hypot(st.pos[0] - sqCx, st.pos[1] - sqCy);
      eligible.push({ idx: i, dist: d + leisureRecencyPenalty(i) });
    }
    eligible.sort((a, b) => a.dist - b.dist);

    if (eligible.length > 0) {
      // Pick unoccupied spots on this venue's dance ring
      const freeLocalIdxs = venue.danceSpots
        .map((_, idx) => idx)
        .filter((idx) => !occupiedSquareSpots.has((venue.baseSpotIdx || 0) + idx));
      const localPool = freeLocalIdxs.length > 0 ? freeLocalIdxs : [0, 1];
      const spotPool = localPool.map((idx) => (venue.baseSpotIdx || 0) + idx);

      // Decide between romantic couple slow-dance OR joining/starting a cheerful dance party!
      let partnerIdx = -1;
      let mode = 'dance';
      if (options.forceSquareRomance && eligible.length >= 2) {
        partnerIdx = eligible[1].idx;
        mode = 'romance';
      } else if ((partyBoostActive || squareDanceActive || options.forceSquareDance) && eligible.length >= 2 && spotPool.length >= 2) {
        // Festive Wine/Sunleaf dance party or villager dance -> whole crew jumps onto the floor!
        partnerIdx = eligible[1].idx;
        mode = 'dance';
      } else if (!squareDanceActive && !options.forceSquareDance && eligible.length >= 2) {
        const candidateIds = eligible.slice(1).map((e) => farmers[e.idx].id);
        const matchId = relGraph?.findBenchDatePartner(farmers[eligible[0].idx].id, candidateIds) || null;
        if (matchId) {
          partnerIdx = farmers.findIndex((f) => f.id === matchId);
          mode = 'romance';
        }
      }

      const buildSqRoute = (fIdx, targetSpotIdx) => {
        const localIdx = Math.max(0, targetSpotIdx - (venue.baseSpotIdx || 0));
        const targetPos = venue.danceSpots[localIdx % venue.danceSpots.length];
        const startPos = sim.actualPos[fIdx] || cur[fIdx].pos;
        const pts = buildDryRouteBetween(parcel, startPos, targetPos);
        let totalDist = 0;
        for (let k = 0; k < pts.length - 1; k++) {
          totalDist += Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
        }
        return { pts, totalDist, spotIdx: targetSpotIdx, spotPos: targetPos };
      };

      const dwellBase = mode === 'romance' ? 10.5 : partyBoostActive ? 16.5 : 12.0;
      const rA = buildSqRoute(eligible[0].idx, spotPool[0]);
      const partnerObj =
        partnerIdx >= 0 && spotPool.length >= 2
          ? (() => {
              const rB = buildSqRoute(partnerIdx, spotPool[1]);
              return {
                farmerIdx: partnerIdx,
                pts: rB.pts,
                totalDist: rB.totalDist,
                spotIdx: rB.spotIdx,
                spotPos: rB.spotPos,
                phase: 'to_square',
                dist: 0,
                dwellTimer: 0,
                dwellDur: dwellBase,
              };
            })()
          : null;

      // Invite extra outdoor crewmates onto the dance floor during Wine/Sunleaf parties, contagious villager dances, or forced dance!
      const extras = [];
      if (
        mode === 'dance' &&
        (partyBoostActive || squareDanceActive || options.forceSquareDance) &&
        eligible.length >= 3
      ) {
        const usedIdxs = new Set([eligible[0].idx, partnerIdx]);
        let nextSlot = 2;
        for (const cand of eligible) {
          if (usedIdxs.has(cand.idx)) continue;
          const spotIdx = spotPool[nextSlot % spotPool.length];
          const rEx = buildSqRoute(cand.idx, spotIdx);
          extras.push({
            farmerIdx: cand.idx,
            pts: rEx.pts,
            totalDist: rEx.totalDist,
            spotIdx: rEx.spotIdx,
            spotPos: rEx.spotPos,
            phase: 'to_square',
            dist: 0,
            dwellTimer: 0,
            dwellDur: dwellBase,
          });
          usedIdxs.add(cand.idx);
          nextSlot++;
          if (extras.length >= 2) break;
        }
      }

      sim.squareDetour = {
        mode,
        venueKind: venue.kind,
        danceCenter: venue.center,
        danceSpots: venue.danceSpots,
        baseSpotIdx: venue.baseSpotIdx || 0,
        partyBoost: partyBoostActive,
        farmerIdx: eligible[0].idx,
        pts: rA.pts,
        totalDist: rA.totalDist,
        spotIdx: rA.spotIdx,
        spotPos: rA.spotPos,
        phase: 'to_square',
        dist: 0,
        dwellTimer: 0,
        dwellDur: dwellBase,
        partner: partnerObj,
        extras,
      };
      markLeisure(
        eligible[0].idx,
        partnerIdx,
        ...extras.map((ex) => ex.farmerIdx)
      );
      noteLeisureStart();
    }
    }
  }

  // ==================== 1b-2. VINEYARD WINE & GREENHOUSE SUNLEAF CRAFTING & SHARING (ZERO-TELEPORT!) ====================
  // On vineyards with Oak Wine Barrels, farmers sometimes pour & share Estate Wine together!
  // On farms with a Greenhouse / Conservatory, farmers sometimes craft & share Sunleaf Herb together!
  // Sharing wine or Sunleaf lifts moods AND boosts Town Square dance-party enthusiasm!
  const hasBarrelsHere = Boolean(parcel.hasWineBarrels && parcel.wineBarrelWorkPt);
  const greenhouseObj = (parcel.objects || []).find(
    (o) => o.assetId === 'greenhouse_glass' || o.assetId === 'greenhouse_large'
  );
  const hasGreenhouseHere = Boolean(greenhouseObj?.position);
  const craftShareAllowed = Boolean(
    (hasBarrelsHere || hasGreenhouseHere) &&
      !skatingActive &&
      weather !== 'rain' &&
      weather !== 'snow' &&
      weather !== 'storm' &&
      weather !== 'blizzard'
  );

  if (sim.craftShareDetour) {
    const cs = sim.craftShareDetour;
    const csSpeed = options.forceCraftShare ? 1.85 : 1.28;
    const h = cs.host;
    const g = cs.guest;

    if (h.phase === 'to_craft') {
      if (!craftShareAllowed) {
        h.phase = 'from_share';
      } else if ((sim.cowLag?.[h.farmerIdx] || 0) <= 0.7 || (h.stuckTimer || 0) > 1.8) {
        h.stuckTimer = 0;
        h.dist += csSpeed * dt;
        if (h.dist >= h.craftTotalDist) {
          h.dist = h.craftTotalDist;
          h.phase = 'crafting';
          h.timer = 0;
        }
      } else {
        h.stuckTimer = (h.stuckTimer || 0) + dt;
      }
    } else if (h.phase === 'crafting') {
      h.timer += dt;
      if (!craftShareAllowed) {
        h.phase = 'from_share';
      } else if (h.timer >= h.craftDur) {
        h.phase = 'sharing';
        h.timer = 0;
      }
    } else if (h.phase === 'sharing') {
      h.timer += dt;
      if (h.timer >= 2.2 && !cs.boosted) {
        cs.boosted = true;
        sim.partyBoostUntil = Math.max(sim.partyBoostUntil || 0, timeSec + 72.0);
        sim.partyKind = cs.kind;
        // Nudge toward a party soon — but leave room for bench/campfire/social first.
        sim.nextSquareAt = Math.min(sim.nextSquareAt || timeSec + 28, timeSec + 22.0);
        sim.nextSquareJoinAt = Math.min(sim.nextSquareJoinAt || timeSec + 16, timeSec + 12.0);
        // Found-family milestone when platonic friends share craft/chores together!
        if (g && relGraph && typeof relGraph.recordMilestone === 'function' && !cs.recordedFamily) {
          const hostF = farmers[h.farmerIdx];
          const guestF = farmers[g.farmerIdx];
          const pair = hostF && guestF ? relGraph.getPair(hostF.id, guestF.id) : null;
          const platonic =
            pair &&
            !pair.betrayed &&
            (pair.romance || 0) < 28 &&
            Math.min(pair.aToB || 0, pair.bToA || 0) >= 22;
          if (platonic) {
            cs.recordedFamily = true;
            relGraph.recordMilestone(hostF.id, guestF.id, 'chore_cover', {
              timeLabel: '',
              dayKey: Number.isFinite(options.worldHours)
                ? `wh:${Math.floor(options.worldHours / 24)}`
                : '',
            });
          }
        }
      }
      if (!craftShareAllowed || h.timer >= cs.shareDur) {
        h.phase = 'from_share';
        h.stuckTimer = 0;
      }
    } else if (h.phase === 'from_share') {
      if ((sim.cowLag?.[h.farmerIdx] || 0) <= 0.7 || (h.stuckTimer || 0) > 1.8) {
        h.stuckTimer = 0;
        h.dist = Math.max(0, h.dist - csSpeed * dt);
      } else {
        h.stuckTimer = (h.stuckTimer || 0) + dt;
      }
    }

    if (g) {
      if (g.phase === 'to_share') {
        if (!craftShareAllowed || h.phase === 'from_share') {
          g.phase = 'from_share';
          g.stuckTimer = 0;
        } else if ((sim.cowLag?.[g.farmerIdx] || 0) <= 0.7 || (g.stuckTimer || 0) > 1.8) {
          g.stuckTimer = 0;
          g.dist += csSpeed * dt;
          if (g.dist >= g.totalDist) {
            g.dist = g.totalDist;
            g.phase = 'sharing';
          }
        } else {
          g.stuckTimer = (g.stuckTimer || 0) + dt;
        }
      } else if (g.phase === 'sharing') {
        if (!craftShareAllowed || h.phase === 'from_share') {
          g.phase = 'from_share';
          g.stuckTimer = 0;
        }
      } else if (g.phase === 'from_share') {
        if ((sim.cowLag?.[g.farmerIdx] || 0) <= 0.7 || (g.stuckTimer || 0) > 1.8) {
          g.stuckTimer = 0;
          g.dist = Math.max(0, g.dist - csSpeed * dt);
        } else {
          g.stuckTimer = (g.stuckTimer || 0) + dt;
        }
      }
    }

    const hostDone = h.phase === 'from_share' && h.dist <= 0;
    const guestDone = !g || (g.phase === 'from_share' && g.dist <= 0);
    if (hostDone && guestDone) {
      sim.craftShareDetour = null;
      sim.nextCraftShareAt = timeSec + jitterCooldown(72, 16, 3.2);
    }
  } else if (
    craftShareAllowed &&
    !sim.squareDetour &&
    (options.forceCraftShare ||
      (!isFollower && timeSec >= (sim.nextCraftShareAt ?? 22.0) && canStartNewLeisure(false)))
  ) {
    const wantKind =
      options.forceCraftShare === 'wine'
        ? hasBarrelsHere
          ? 'wine'
          : null
        : options.forceCraftShare === 'sunleaf'
        ? hasGreenhouseHere
          ? 'sunleaf'
          : null
        : hasBarrelsHere && hasGreenhouseHere
        ? Math.floor(timeSec / 60) % 2 === 0
          ? 'wine'
          : 'sunleaf'
        : hasBarrelsHere
        ? 'wine'
        : 'sunleaf';

    if (wantKind) {
      let craftPt = null;
      let guestPt = null;
      if (wantKind === 'wine' && parcel.wineBarrelWorkPt) {
        craftPt = [parcel.wineBarrelWorkPt[0], parcel.wineBarrelWorkPt[1]];
        const bPos = parcel.wineBarrelPos || craftPt;
        const dx = craftPt[0] - bPos[0];
        const dy = craftPt[1] - bPos[1];
        const len = Math.hypot(dx, dy) || 1;
        // Guest stands politely beside host near the barrels to toast!
        const sideX = -dy / len;
        const sideY = dx / len;
        guestPt = [craftPt[0] + sideX * 1.22, craftPt[1] + sideY * 1.22];
        if (isPointInWater(parcel.creek, guestPt, 0.8)) {
          guestPt = [craftPt[0] - sideX * 1.22, craftPt[1] - sideY * 1.22];
        }
      } else if (wantKind === 'sunleaf' && greenhouseObj?.position) {
        const gh = greenhouseObj.heading || 0;
        const fwdX = -Math.sin(gh);
        const fwdY = Math.cos(gh);
        const sideX = Math.cos(gh);
        const sideY = Math.sin(gh);
        const distOut = greenhouseObj.assetId === 'greenhouse_large' ? 3.55 : 2.95;
        craftPt = [greenhouseObj.position[0] + fwdX * distOut, greenhouseObj.position[1] + fwdY * distOut];
        guestPt = [craftPt[0] + sideX * 1.25, craftPt[1] + sideY * 1.25];
        if (isPointInWater(parcel.creek, guestPt, 0.8)) {
          guestPt = [craftPt[0] - sideX * 1.25, craftPt[1] - sideY * 1.25];
        }
        // Keep craft/share spots clear of the farm enclosure wall so sunleaf walks never aim into stone
        const encCraft = getPrimaryEnclosureInfo(parcel);
        if (encCraft?.pushPointOffWalls) {
          const clearCraft = encCraft.pushPointOffWalls([craftPt[0], craftPt[1], 0, 0], 0.55);
          craftPt = [clearCraft[0], clearCraft[1]];
          const clearGuest = encCraft.pushPointOffWalls([guestPt[0], guestPt[1], 0, 0], 0.55);
          guestPt = [clearGuest[0], clearGuest[1]];
          // If still hugging the enclosure, nudge further away from its center along the greenhouse door axis
          if (encCraft.hasBox && encCraft.pointHitsWall(craftPt[0], craftPt[1], 0.85)) {
            craftPt = [
              greenhouseObj.position[0] + fwdX * (distOut + 1.35),
              greenhouseObj.position[1] + fwdY * (distOut + 1.35),
            ];
            const nudged = encCraft.pushPointOffWalls([craftPt[0], craftPt[1], 0, 0], 0.55);
            craftPt = [nudged[0], nudged[1]];
            guestPt = [craftPt[0] + sideX * 1.25, craftPt[1] + sideY * 1.25];
          }
        }
      }

      if (craftPt && !isPointInWater(parcel.creek, craftPt, 0.65) && !isInsideEnclosedFarm(craftPt)) {
        const elig = [];
        for (let i = 0; i < farmers.length; i++) {
          const inSocial = Boolean(sim.socialPair && (sim.socialPair.idxA === i || sim.socialPair.idxB === i));
          if (
            isOnSkateDetour(i) ||
            isFisher(i) ||
            isOnBenchDetour(i) ||
            isOnSquareDetour(i) ||
            isOnCampfireDetour(i) ||
            isOnIceFishDetour(i) ||
            sim.petCuddles[i] ||
            inSocial ||
            sim.heartbreakShock?.[i] ||
            sim.poopMad?.[i]
          ) {
            continue;
          }
          const st = cur[i];
          if (!st || !st.visible || st.isBridge) continue;
          const curRealPos = sim.actualPos[i] || st.pos;
          if (
            !options.forceCraftShare &&
            (st.carryingGood ||
              isInsideEnclosedFarm(st.pos) ||
              isInsideEnclosedFarm(curRealPos) ||
              (sim.cowLag?.[i] || 0) > 0.35 ||
              farmers[i].role === 'barn_chore' ||
              farmers[i].role === 'watermill_chore' ||
              farmers[i].barnChore)
          ) {
            continue;
          }
          if (!options.forceCraftShare && st.state !== 'walking' && st.state !== 'tending') continue;
          const dToCraft = Math.hypot(curRealPos[0] - craftPt[0], curRealPos[1] - craftPt[1]);
          if (!options.forceCraftShare && dToCraft > 18.0) continue;
          elig.push({ idx: i, dist: dToCraft + leisureRecencyPenalty(i) });
        }
        elig.sort((a, b) => a.dist - b.dist);

        if (elig.length > 0) {
          const buildRoute = (fIdx, target) => {
            const startPos = sim.actualPos[fIdx] || cur[fIdx].pos;
            const pts = buildDryRouteBetween(parcel, startPos, target);
            let totalDist = 0;
            for (let k = 0; k < pts.length - 1; k++) {
              totalDist += Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
            }
            return { pts, totalDist };
          };
          const hostIdx = elig[0].idx;
          const rH = buildRoute(hostIdx, craftPt);
          let guestObj = null;
          if (
            elig.length >= 2 &&
            guestPt &&
            !isPointInWater(parcel.creek, guestPt, 0.65) &&
            !isInsideEnclosedFarm(guestPt)
          ) {
            const gIdx = elig[1].idx;
            const rG = buildRoute(gIdx, guestPt);
            guestObj = {
              farmerIdx: gIdx,
              pts: rG.pts,
              totalDist: rG.totalDist,
              spotPos: guestPt,
              phase: 'to_share',
              dist: 0,
            };
          }
          sim.craftShareDetour = {
            kind: wantKind,
            boosted: false,
            shareDur: 6.4,
            host: {
              farmerIdx: hostIdx,
              pts: rH.pts,
              craftTotalDist: rH.totalDist,
              spotPos: craftPt,
              phase: 'to_craft',
              dist: 0,
              timer: 0,
              craftDur: 3.0,
            },
            guest: guestObj,
          };
          markLeisure(hostIdx, guestObj?.farmerIdx);
          noteLeisureStart();
        }
      }
    }
  }

  // ==================== 1c. COZY CAMPFIRE GATHERING (S'MORES, WARMING HANDS, CHATTING & ROMANCE!) ====================
  const campfirePos = options.campfirePos || null;
  const campfireAllowed = Boolean(
    campfirePos && !skatingActive && weather !== 'rain' && weather !== 'snow' && weather !== 'storm' && weather !== 'blizzard'
  );
  if (sim.campfireDetour) {
    const cf = sim.campfireDetour;
    const forceCf = Boolean(options.forceCampfire);
    const cfSpeed = forceCf ? 1.95 : 1.3;
    let allDone = true;
    for (const actor of cf.actors) {
      if (actor.phase === 'to_fire') {
        if (!campfireAllowed) {
          actor.phase = 'from_fire';
        } else {
          actor.dist += cfSpeed * dt;
          if (actor.dist >= actor.totalDist) {
            actor.dist = actor.totalDist;
            actor.phase = 'by_fire';
            actor.dwellTimer = 0;
          }
        }
      } else if (actor.phase === 'by_fire') {
        actor.dwellTimer += dt;
        if (!campfireAllowed || (!forceCf && actor.dwellTimer >= actor.dwellDur)) {
          actor.phase = 'from_fire';
        }
      } else if (actor.phase === 'from_fire') {
        actor.dist = Math.max(0, actor.dist - cfSpeed * dt);
      }
      if (!(actor.phase === 'from_fire' && actor.dist <= 0)) allDone = false;
    }
    // Autumn love language: cocoa by the harvest fire becomes a keepsake milestone.
    if (
      !cf.recordedAutumn &&
      (options.season === 'autumn' || options.season === 'fall') &&
      relGraph &&
      typeof relGraph.recordMilestone === 'function'
    ) {
      const romActors = (cf.actors || []).filter(
        (a) => a.actState === 'campfire_romance' && a.phase === 'by_fire' && a.dwellTimer >= 2.5
      );
      if (romActors.length >= 2) {
        const fA = farmers[romActors[0].farmerIdx];
        const fB = farmers[romActors[1].farmerIdx];
        if (fA && fB) {
          cf.recordedAutumn = true;
          relGraph.recordMilestone(fA.id, fB.id, 'autumn_fire', {
            season: 'autumn',
            dayKey: Number.isFinite(options.worldHours)
              ? `wh:${Math.floor(options.worldHours / 24)}`
              : '',
          });
        }
      }
    }
    if (allDone) {
      sim.campfireDetour = null;
      sim.nextCampfireAt = timeSec + jitterCooldown(44, 12, 4.1);
    }
  } else if (
    campfireAllowed &&
    (options.forceCampfire || (!isFollower && timeSec >= sim.nextCampfireAt && canStartNewLeisure(false)))
  ) {
    const [fx, fy] = campfirePos;
    const eligible = [];
    for (let i = 0; i < farmers.length; i++) {
      const inSocial = Boolean(sim.socialPair && (sim.socialPair.idxA === i || sim.socialPair.idxB === i));
      if (
        isOnSkateDetour(i) ||
        isFisher(i) ||
        isOnBenchDetour(i) ||
        isOnSquareDetour(i) ||
        isOnCraftShareDetour(i) ||
        sim.petCuddles[i] ||
        inSocial ||
        sim.heartbreakShock?.[i] ||
        sim.poopMad?.[i]
      ) {
        continue;
      }
      const st = cur[i];
      if (!st || !st.visible || st.isBridge) continue;
      if (!options.forceCampfire && (st.carryingGood || isInsideEnclosedFarm(st.pos))) continue;
      if (st.state !== 'walking' && st.state !== 'tending') continue;
      eligible.push({
        idx: i,
        dist: Math.hypot(st.pos[0] - fx, st.pos[1] - fy) + leisureRecencyPenalty(i),
      });
    }
    eligible.sort((a, b) => a.dist - b.dist);
    const chosen = eligible.slice(0, Math.min(3, eligible.length));
    if (chosen.length > 0) {
      // Pick up to 3 dry cozy ring spots around the crackling fire (facing directly into the warm flames!)
      const ringAngles = [Math.PI * 0.65, Math.PI * 0.25, -Math.PI * 0.25, -Math.PI * 0.72, Math.PI * 0.92];
      const fireSpots = [];
      for (const ang of ringAngles) {
        if (fireSpots.length >= chosen.length) break;
        const sx = fx + Math.cos(ang) * 2.45;
        const sy = fy + Math.sin(ang) * 2.45;
        if (!isPointInWater(parcel.creek, [sx, sy], 0.75) && !isPointInPond(parcel, sx, sy, 0.75)) {
          fireSpots.push([sx, sy]);
        }
      }
      if (fireSpots.length >= chosen.length) {
        const hasRomancePair =
          chosen.length >= 2 &&
          (options.forceCampfireActivity === 'romance' ||
            Boolean(relGraph?.findBenchDatePartner(farmers[chosen[0].idx].id, [farmers[chosen[1].idx].id])));
        const cycleActivities = ['campfire_smores', 'campfire_warm', 'campfire_chat'];
        const actors = chosen.map((c, k) => {
          const spotPos = fireSpots[k];
          const pts = buildDryRouteBetween(parcel, cur[c.idx].pos, spotPos);
          let totalDist = 0;
          for (let m = 0; m < pts.length - 1; m++) {
            totalDist += Math.hypot(pts[m + 1][0] - pts[m][0], pts[m + 1][1] - pts[m][1]);
          }
          const autumnBias = (options.season === 'autumn' || options.season === 'fall') && hasRomancePair;
          let actState =
            options.forceCampfireActivity === 'smores'
              ? 'campfire_smores'
              : options.forceCampfireActivity === 'warm'
              ? 'campfire_warm'
              : options.forceCampfireActivity === 'chat'
              ? 'campfire_chat'
              : options.forceCampfireActivity === 'romance' || (hasRomancePair && k < 2) || (autumnBias && k < 2)
              ? 'campfire_romance'
              : cycleActivities[(k + Math.floor(timeSec / 25)) % cycleActivities.length];
          return {
            farmerIdx: c.idx,
            pts,
            totalDist,
            spotPos,
            actState,
            phase: 'to_fire',
            dist: 0,
            dwellTimer: 0,
            dwellDur: 15.0 + k * 2.0,
          };
        });
        sim.campfireDetour = { firePos: [fx, fy], actors, recordedAutumn: false };
        markLeisure(...actors.map((a) => a.farmerIdx));
        noteLeisureStart();
      }
    }
  }

  // ==================== 1d. WINTER FROZEN POND ICE FISHING (30-MIN ICE HOLE, SKATING-MUTEX!) ====================
  // ==================== WINTER ICE SKATING (WALK TO POND → SKATE → WALK BACK) ====================
  // Farmers never teleport onto the ice: they take a dry route to the shore, step on, skate a session,
  // then walk back to farm work along the same path.
  if (!Array.isArray(sim.skateDetours)) sim.skateDetours = [];
  const forceSkate = Boolean(options.forceSkating);
  const skateWalkSpeed = forceSkate ? 1.95 : 1.42;
  if (sim.skateDetours.length > 0) {
    const stillGoing = [];
    for (const actor of sim.skateDetours) {
      if (!actor || actor.farmerIdx < 0 || actor.farmerIdx >= farmers.length) continue;
      if (actor.phase === 'to_pond') {
        if (!skatingActive) {
          actor.phase = 'from_pond';
        } else {
          actor.dist += skateWalkSpeed * dt;
          if (actor.dist >= actor.totalDist) {
            actor.dist = actor.totalDist;
            actor.phase = 'skating';
            actor.skateTimer = 0;
          }
        }
      } else if (actor.phase === 'skating') {
        actor.skateTimer = (actor.skateTimer || 0) + dt;
        if (!skatingActive || (!forceSkate && actor.skateTimer >= (actor.skateDur || 28))) {
          // Leave from the current ice pose → shore → original start (no snap back to entry).
          const farmer = farmers[actor.farmerIdx];
          const pose = sampleOnIceSkatePose(parcel.pond, actor.slot || 0, actor.skateTimer || 0, farmer);
          const home = actor.pts?.[0] || sim.actualPos?.[actor.farmerIdx] || pose.pos;
          const iceZ = parcel.pond.kind === 'meadow-pond' ? -0.30 : -0.34;
          const homeDry = buildDryRouteBetween(parcel, actor.shorePt || pose.pos, home);
          actor.pts = [
            [pose.pos[0], pose.pos[1], iceZ, 0],
            [actor.shorePt[0], actor.shorePt[1], 0, 0],
            ...homeDry.map((p) => [p[0], p[1], p[2] || 0, p[3] || 0]),
          ];
          let leaveDist = 0;
          for (let m = 0; m < actor.pts.length - 1; m++) {
            leaveDist += Math.hypot(actor.pts[m + 1][0] - actor.pts[m][0], actor.pts[m + 1][1] - actor.pts[m][1]);
          }
          actor.totalDist = leaveDist;
          actor.shoreDist = Math.hypot(pose.pos[0] - actor.shorePt[0], pose.pos[1] - actor.shorePt[1]);
          actor.phase = 'from_pond';
          actor.dist = 0;
          actor.leaveForward = true;
        }
      } else if (actor.phase === 'from_pond') {
        if (actor.leaveForward) {
          actor.dist = Math.min(actor.totalDist, actor.dist + skateWalkSpeed * dt);
        } else {
          actor.dist = Math.max(0, actor.dist - skateWalkSpeed * dt);
        }
      }
      const doneLeaving = actor.leaveForward
        ? actor.phase === 'from_pond' && actor.dist >= actor.totalDist - 0.02
        : actor.phase === 'from_pond' && actor.dist <= 0;
      if (!doneLeaving) stillGoing.push(actor);
    }
    sim.skateDetours = stillGoing;
    if (stillGoing.length === 0) {
      sim.nextSkateAt = timeSec + (forceSkate ? 4.0 : 18.0);
    }
  }
  if (
    skatingActive &&
    !nightSleep &&
    (forceSkate || (!isFollower && timeSec >= (sim.nextSkateAt ?? 0)))
  ) {
    const wantedSlots = [];
    if (farmers.length >= 1) wantedSlots.push({ farmerIdx: 0, slot: 0 });
    if (farmers.length >= 2) wantedSlots.push({ farmerIdx: farmers.length - 1, slot: 1 });
    const busyIdx = new Set(sim.skateDetours.map((a) => a.farmerIdx));
    const usedSlots = new Set(sim.skateDetours.map((a) => a.slot));
    for (const want of wantedSlots) {
      if (busyIdx.has(want.farmerIdx) || usedSlots.has(want.slot)) continue;
      if (
        isFisher(want.farmerIdx) ||
        isOnBenchDetour(want.farmerIdx) ||
        isOnSquareDetour(want.farmerIdx) ||
        isOnCraftShareDetour(want.farmerIdx) ||
        isOnCampfireDetour(want.farmerIdx) ||
        isOnIceFishDetour(want.farmerIdx) ||
        isOnBirthdayDetour(want.farmerIdx) ||
        isOnLoversDetour(want.farmerIdx) ||
        sim.petCuddles?.[want.farmerIdx] ||
        sim.heartbreakShock?.[want.farmerIdx] ||
        sim.poopMad?.[want.farmerIdx]
      ) {
        continue;
      }
      if (sim.socialPair && (sim.socialPair.idxA === want.farmerIdx || sim.socialPair.idxB === want.farmerIdx)) {
        continue;
      }
      const st = cur[want.farmerIdx];
      if (!st || !st.visible) continue;
      const startPos = sim.actualPos?.[want.farmerIdx] || st.pos;
      // Only skip farmers trapped inside a fenced enclosure — carrying crates / bridges are fine;
      // they set goods down conceptually and walk the dry route over to the frozen pond.
      if (!forceSkate && isInsideEnclosedFarm(startPos)) continue;
      const shore = findPondSkateShore(parcel, startPos, want.slot);
      if (!shore) continue;
      const dry = buildDryRouteBetween(parcel, startPos, shore.shorePt);
      const iceZ = parcel.pond.kind === 'meadow-pond' ? -0.30 : -0.34;
      const pts = [
        ...dry.map((p) => [p[0], p[1], p[2] || 0, p[3] || 0]),
        [shore.iceEntry[0], shore.iceEntry[1], iceZ, 0],
      ];
      let totalDist = 0;
      for (let m = 0; m < pts.length - 1; m++) {
        totalDist += Math.hypot(pts[m + 1][0] - pts[m][0], pts[m + 1][1] - pts[m][1]);
      }
      if (totalDist < 0.4) continue;
      // Shore crossing distance — used so boots stay dry until the last meters.
      let shoreDist = 0;
      for (let m = 0; m < dry.length - 1; m++) {
        shoreDist += Math.hypot(dry[m + 1][0] - dry[m][0], dry[m + 1][1] - dry[m][1]);
      }
      sim.skateDetours.push({
        farmerIdx: want.farmerIdx,
        slot: want.slot,
        pts,
        totalDist,
        shoreDist,
        shorePt: shore.shorePt,
        iceEntry: shore.iceEntry,
        phase: 'to_pond',
        dist: forceSkate ? Math.max(0, totalDist - 3.2) : 0,
        skateTimer: 0,
        skateDur: forceSkate ? 36.0 : 28.0 + want.slot * 4.0,
      });
      busyIdx.add(want.farmerIdx);
      usedSlots.add(want.slot);
    }
  }

  // If no one is currently ice skating on the frozen winter pond, a farmer can stroll onto the ice,
  // drill an ice-fishing hole, fish peacefully, and walk off — leaving the cut ice hole visibly open
  // for 30 in-world minutes before it refreezes and allows ice skating again!
  const iceFishAllowed = Boolean(
    parcel.pond &&
      !skatingActive &&
      !nightSleep &&
      (options.season === 'winter' || options.forceIceFishing)
  );
  // Keep sim.iceHole synchronized with expiration (refreezes cleanly after 30 in-world minutes!)
  const liveHoleNow = getActiveIceFishingHole(parcel, timeSec, {
    season: options.season,
    worldHours: options.worldHours,
  });
  if (sim.iceFishDetour) {
    const ic = sim.iceFishDetour;
    const iceWalkSpeed = 1.44;
    const forceIce = Boolean(options.forceIceFishing);
    if (ic.phase === 'to_ice') {
      if (!iceFishAllowed) {
        ic.phase = 'from_ice';
      } else {
        ic.dist += iceWalkSpeed * dt;
        if (ic.dist >= ic.totalDist) {
          ic.dist = ic.totalDist;
          // If an open ice hole is already cut here, skip straight to fishing; otherwise drill a fresh hole!
          if (sim.iceHole) {
            ic.phase = 'fishing';
            ic.fishTimer = 0;
            sim.iceHole.activeFisher = true;
          } else {
            ic.phase = 'drilling';
            ic.drillTimer = 0;
          }
        }
      }
    } else if (ic.phase === 'drilling') {
      ic.drillTimer += dt;
      if (!iceFishAllowed) {
        ic.phase = 'from_ice';
      } else if (ic.drillTimer >= 2.2) {
        // Cut the ice hole! It stays visibly open on the frozen pond for 30 in-world minutes (0.50h / 180s)!
        const wh = options.worldHours;
        sim.iceHole = {
          pos: [ic.holePos[0], ic.holePos[1]],
          bucketPos: [ic.bucketPos[0], ic.bucketPos[1]],
          farmerIdx: ic.farmerIdx,
          activeFisher: true,
          openedAtWorldHours: Number.isFinite(wh) ? wh : null,
          expiresAtWorldHours: Number.isFinite(wh) ? wh + ICE_HOLE_WORLD_HOURS : null,
          openedAtTimeSec: timeSec,
          expiresAtTimeSec: timeSec + ICE_HOLE_FALLBACK_SEC,
        };
        ic.phase = 'fishing';
        ic.fishTimer = 0;
      }
    } else if (ic.phase === 'fishing') {
      ic.fishTimer += dt;
      if (sim.iceHole) sim.iceHole.activeFisher = true;
      if (!iceFishAllowed || (!forceIce && ic.fishTimer >= ic.fishDur)) {
        ic.phase = 'from_ice';
        if (sim.iceHole) sim.iceHole.activeFisher = false;
      }
    } else if (ic.phase === 'from_ice') {
      ic.dist = Math.max(0, ic.dist - iceWalkSpeed * dt);
      if (ic.dist <= 0) {
        if (sim.iceHole) sim.iceHole.activeFisher = false;
        sim.iceFishDetour = null;
        sim.nextIceFishAt = timeSec + 48.0;
      }
    }
  } else if (
    iceFishAllowed &&
    (options.forceIceFishing || (!isFollower && !liveHoleNow && timeSec >= sim.nextIceFishAt))
  ) {
    const pond = parcel.pond;
    const [pcx, pcy] = pond.center;
    const prx = pond.rx || 3.8;
    const pry = pond.ry || 3.0;
    const cosA = Math.cos(pond.angle || 0);
    const sinA = Math.sin(pond.angle || 0);
    const pondToWorld = (lx, ly) => [pcx + lx * cosA - ly * sinA, pcy + lx * sinA + ly * cosA];

    // Pick the nearest eligible outdoor farmer (not skating, not inside fenced enclosure, not in another detour!)
    let bestIdx = -1;
    let bestD = Infinity;
    for (let i = 0; i < farmers.length; i++) {
      if (
        isOnSkateDetour(i) ||
        isFisher(i) ||
        isOnBenchDetour(i) ||
        isOnSquareDetour(i) ||
        isOnCraftShareDetour(i) ||
        isOnCampfireDetour(i) ||
        isOnIceFishDetour(i) ||
        sim.petCuddles[i] ||
        sim.heartbreakShock?.[i]
      ) {
        continue;
      }
      if (sim.socialPair && (sim.socialPair.idxA === i || sim.socialPair.idxB === i)) continue;
      const st = cur[i];
      if (!st || !st.visible || st.isBridge) continue;
      const realPos = sim.actualPos?.[i] || st.pos;
      if (!options.forceIceFishing && (st.carryingGood || isInsideEnclosedFarm(realPos))) continue;
      const d = Math.hypot(realPos[0] - pcx, realPos[1] - pcy);
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      const startPos = sim.actualPos?.[bestIdx] || cur[bestIdx].pos;
      // Cut hole cleanly in the frozen pond interior (or reuse an already-open hole when forced!)
      const holePos = liveHoleNow
        ? [liveHoleNow.pos[0], liveHoleNow.pos[1]]
        : pondToWorld(prx * 0.14, pry * 0.10);
      // Pick the closest dry shore rim point around the frozen pond (avoiding creek/enclosures)
      let shorePt = null;
      let bestShoreScore = Infinity;
      const rimRx = prx + 0.78;
      const rimRy = pry + 0.78;
      for (let a = 0; a < 16; a++) {
        const ang = (a / 16) * Math.PI * 2;
        const cand = pondToWorld(Math.cos(ang) * rimRx, Math.sin(ang) * rimRy);
        if (parcel.creek && isPointInWater(parcel.creek, cand, 0.35)) continue;
        if (isInsideEnclosedFarm(cand)) continue;
        const sc = Math.hypot(cand[0] - startPos[0], cand[1] - startPos[1]);
        if (sc < bestShoreScore) {
          bestShoreScore = sc;
          shorePt = cand;
        }
      }
      if (!shorePt) {
        shorePt = pondToWorld(0, pry + 0.78);
      }
      // Stand 0.78m toward the shore entry point from the cut ice hole so the rod dips cleanly into the hole
      const toShoreX = shorePt[0] - holePos[0];
      const toShoreY = shorePt[1] - holePos[1];
      const toShoreLen = Math.hypot(toShoreX, toShoreY) || 1;
      const uxSh = toShoreX / toShoreLen;
      const uySh = toShoreY / toShoreLen;
      const standPos = [holePos[0] + uxSh * 0.78, holePos[1] + uySh * 0.78];
      const bucketPos = [standPos[0] - uySh * 0.62, standPos[1] + uxSh * 0.62];
      const dryRoute = buildDryRouteBetween(parcel, startPos, shorePt);
      const pts = [...dryRoute, [standPos[0], standPos[1], 0, 0]];
      let totalDist = 0;
      for (let m = 0; m < pts.length - 1; m++) {
        totalDist += Math.hypot(pts[m + 1][0] - pts[m][0], pts[m + 1][1] - pts[m][1]);
      }
      sim.iceFishDetour = {
        farmerIdx: bestIdx,
        pts,
        totalDist,
        holePos,
        standPos,
        bucketPos,
        shoreDist: Math.max(0, totalDist - Math.hypot(standPos[0] - shorePt[0], standPos[1] - shorePt[1])),
        phase: 'to_ice',
        dist: 0,
        drillTimer: 0,
        fishTimer: 0,
        fishDur: 18.0 + ((bestIdx * 5) % 8),
      };
    }
  }

  // ==================== 1e. FARMER BIRTHDAY CELEBRATION (PARTY HAT, CREW CHEERING & CONFETTI!) ====================
  const birthdayFarmerIds = options.birthdayFarmerIds instanceof Set
    ? options.birthdayFarmerIds
    : Array.isArray(options.birthdayFarmerIds)
    ? new Set(options.birthdayFarmerIds)
    : null;
  const forceBirthday = Boolean(options.forceBirthday);
  const birthdayWeatherOk = weather !== 'storm' && weather !== 'blizzard';
  const birthdayStarIdxToday = (() => {
    if (birthdayFarmerIds && birthdayFarmerIds.size > 0) {
      const idx = farmers.findIndex((f) => birthdayFarmerIds.has(f.id));
      if (idx >= 0) return idx;
    }
    if (forceBirthday && farmers.length > 0) return 0;
    return -1;
  })();

  if (sim.birthdayDetour) {
    const bp = sim.birthdayDetour;
    const bpSpeed = forceBirthday ? 1.95 : 1.38;
    let allDone = true;
    let starArrived = false;
    let anyGuestArrived = false;
    for (const actor of bp.actors) {
      if (actor.phase === 'to_party') {
        if (!birthdayWeatherOk || nightSleep || (!forceBirthday && birthdayStarIdxToday < 0)) {
          actor.phase = 'from_party';
        } else {
          actor.dist += bpSpeed * dt;
          if (actor.dist >= actor.totalDist) {
            actor.dist = actor.totalDist;
            actor.phase = 'partying';
            actor.dwellTimer = 0;
          }
        }
      } else if (actor.phase === 'partying') {
        actor.dwellTimer += dt;
        if (actor.isStar) starArrived = true;
        else anyGuestArrived = true;
        if (!birthdayWeatherOk || nightSleep || (!forceBirthday && actor.dwellTimer >= actor.dwellDur)) {
          actor.phase = 'from_party';
        }
      } else if (actor.phase === 'from_party') {
        actor.dist = Math.max(0, actor.dist - bpSpeed * dt);
      }
      if (!(actor.phase === 'from_party' && actor.dist <= 0)) allDone = false;
    }
    if (starArrived && anyGuestArrived && !bp.recordedCheer && relGraph && typeof relGraph.recordMilestone === 'function') {
      bp.recordedCheer = true;
      const starF = farmers[bp.birthdayFarmerIdx];
      for (const actor of bp.actors) {
        if (actor.isStar) continue;
        const gf = farmers[actor.farmerIdx];
        if (starF && gf) {
          relGraph.recordMilestone(starF.id, gf.id, 'birthday_cheer', {});
        }
      }
    }
    if (allDone) {
      sim.birthdayDetour = null;
      sim.nextBirthdayAt = timeSec + 42.0;
    }
  } else if (
    birthdayStarIdxToday >= 0 &&
    birthdayWeatherOk &&
    !nightSleep &&
    !skatingActive &&
    (forceBirthday || (!isFollower && timeSec >= sim.nextBirthdayAt && canStartNewLeisure(false)))
  ) {
    const spot = findBirthdayGatheringSpot(parcel);
    if (spot) {
      const starSt = cur[birthdayStarIdxToday];
      const starBusy =
        isOnSkateDetour(birthdayStarIdxToday) ||
        isFisher(birthdayStarIdxToday) ||
        isOnBenchDetour(birthdayStarIdxToday) ||
        isOnSquareDetour(birthdayStarIdxToday) ||
        isOnCraftShareDetour(birthdayStarIdxToday) ||
        isOnCampfireDetour(birthdayStarIdxToday) ||
        isOnIceFishDetour(birthdayStarIdxToday) ||
        isOnLoversDetour(birthdayStarIdxToday) ||
        sim.petCuddles[birthdayStarIdxToday] ||
        sim.heartbreakShock?.[birthdayStarIdxToday];
      if (starSt && starSt.visible && !starSt.isBridge && (forceBirthday || !starBusy)) {
        const starStart = sim.actualPos?.[birthdayStarIdxToday] || starSt.pos;
        const starPts = buildDryRouteBetween(parcel, starStart, spot.center);
        let starDist = 0;
        for (let m = 0; m < starPts.length - 1; m++) {
          starDist += Math.hypot(starPts[m + 1][0] - starPts[m][0], starPts[m + 1][1] - starPts[m][1]);
        }
        const actors = [
          {
            farmerIdx: birthdayStarIdxToday,
            isStar: true,
            pts: starPts,
            totalDist: starDist,
            spotPos: spot.center,
            phase: 'to_party',
            dist: 0,
            dwellTimer: 0,
            dwellDur: 14.5,
          },
        ];
        let gSlot = 0;
        for (let i = 0; i < farmers.length && gSlot < spot.guestSpots.length; i++) {
          if (i === birthdayStarIdxToday) continue;
          const inSoc = Boolean(sim.socialPair && (sim.socialPair.idxA === i || sim.socialPair.idxB === i));
          if (
            !forceBirthday &&
            (isOnSkateDetour(i) ||
              isFisher(i) ||
              isOnBenchDetour(i) ||
              isOnSquareDetour(i) ||
              isOnCraftShareDetour(i) ||
              isOnCampfireDetour(i) ||
              isOnIceFishDetour(i) ||
              isOnLoversDetour(i) ||
              sim.petCuddles[i] ||
              inSoc)
          ) {
            continue;
          }
          const gst = cur[i];
          if (!gst || !gst.visible || gst.isBridge) continue;
          const gStart = sim.actualPos?.[i] || gst.pos;
          const gPos = spot.guestSpots[gSlot++];
          const gPts = buildDryRouteBetween(parcel, gStart, gPos);
          let gDist = 0;
          for (let m = 0; m < gPts.length - 1; m++) {
            gDist += Math.hypot(gPts[m + 1][0] - gPts[m][0], gPts[m + 1][1] - gPts[m][1]);
          }
          actors.push({
            farmerIdx: i,
            isStar: false,
            pts: gPts,
            totalDist: gDist,
            spotPos: gPos,
            phase: 'to_party',
            dist: 0,
            dwellTimer: 0,
            dwellDur: 13.5,
          });
        }
        sim.birthdayDetour = {
          birthdayFarmerIdx: birthdayStarIdxToday,
          center: spot.center,
          recordedCheer: false,
          actors,
        };
        noteLeisureStart();
      }
    }
  }

  // ==================== 1f. LOVERS MILESTONES: WILDFLOWER BOUQUET / MEADOW PICNIC / STARGAZE ====================
  const forceLoversBouquet = Boolean(options.forceLoversBouquet);
  const forceLoversPicnic = Boolean(options.forceLoversPicnic);
  const forceStargaze = Boolean(options.forceStargaze);
  const forceLoversDay = forceLoversBouquet || forceLoversPicnic;
  const forceLoversAny = forceLoversDay || forceStargaze;
  const loversWeatherOk =
    forceLoversAny || (weather !== 'rain' && weather !== 'snow' && weather !== 'storm' && weather !== 'blizzard');
  const hourNow = Number.isFinite(options.hour) ? options.hour : null;
  const lightingNow = options.lighting || 'day';
  const stargazeSkyOk =
    forceStargaze ||
    lightingNow === 'moonlit' ||
    (typeof hourNow === 'number' && hourNow >= 19.25 && hourNow < 21.0);
  if (sim.loversDetour) {
    const ld = sim.loversDetour;
    const isStargaze = ld.mode === 'stargaze';
    const lSpeed = forceLoversAny ? 1.95 : 1.34;
    const bothActors = [ld.actorA, ld.actorB].filter(Boolean);
    let allDone = true;
    for (const actor of bothActors) {
      if (actor.phase === 'to_lovers') {
        if (!loversWeatherOk || (!isStargaze && nightSleep)) {
          actor.phase = 'from_lovers';
        } else {
          actor.dist += lSpeed * dt;
          if (actor.dist >= actor.totalDist) {
            actor.dist = actor.totalDist;
            actor.phase = 'celebrating';
            actor.dwellTimer = 0;
          }
        }
      } else if (actor.phase === 'celebrating') {
        actor.dwellTimer += dt;
        const holdForPreview =
          (ld.mode === 'bouquet' && forceLoversBouquet) ||
          (ld.mode === 'picnic' && forceLoversPicnic) ||
          (isStargaze && forceStargaze);
        if (
          !loversWeatherOk ||
          (!isStargaze && nightSleep) ||
          (!holdForPreview && actor.dwellTimer >= actor.dwellDur)
        ) {
          actor.phase = 'from_lovers';
        }
      } else if (actor.phase === 'from_lovers') {
        actor.dist = Math.max(0, actor.dist - lSpeed * dt);
      }
      if (!(actor.phase === 'from_lovers' && actor.dist <= 0)) allDone = false;
    }
    if (
      !ld.recorded &&
      ld.actorA?.phase === 'celebrating' &&
      ld.actorB?.phase === 'celebrating' &&
      relGraph &&
      typeof relGraph.recordMilestone === 'function'
    ) {
      ld.recorded = true;
      const fA = farmers[ld.actorA.farmerIdx];
      const fB = farmers[ld.actorB.farmerIdx];
      if (fA && fB) {
        const mileKind =
          ld.mode === 'picnic' ? 'picnic' : ld.mode === 'stargaze' ? 'stargaze' : 'bouquet';
        relGraph.recordMilestone(fA.id, fB.id, mileKind, {
          giverName: fA.shortName || fA.name,
          season: options.season || '',
          dayKey:
            Number.isFinite(options.worldHours) ? `wh:${Math.floor(options.worldHours / 24)}` : '',
        });
      }
    }
    if (allDone) {
      sim.loversDetour = null;
      if (isStargaze) sim.nextStargazeAt = timeSec + 110.0;
      else sim.nextLoversAt = timeSec + 46.0;
    }
  } else if (
    farmers.length >= 2 &&
    loversWeatherOk &&
    !nightSleep &&
    !skatingActive &&
    !sim.birthdayDetour &&
    forceStargaze === false &&
    (forceLoversDay || (!isFollower && timeSec >= sim.nextLoversAt && canStartNewLeisure(forceLoversDay)))
  ) {
    // Find an active Lovers pair (stage === 'partners'), or top-chemistry pair in Test Mode preview!
    let pair = null;
    if (relGraph && typeof relGraph.getPair === 'function') {
      let bestScore = -Infinity;
      for (let i = 0; i < farmers.length; i++) {
        for (let j = i + 1; j < farmers.length; j++) {
          const rel = relGraph.getPair(farmers[i].id, farmers[j].id);
          const isLovers = rel && rel.stage === 'partners';
          if (!isLovers && !forceLoversDay) continue;
          const sc = isLovers ? 1000 + (rel.romance || 0) : (rel?.romance || 0) + (rel?.affinity || 0);
          if (sc > bestScore) {
            bestScore = sc;
            pair = { idxA: i, idxB: j, rel };
          }
        }
      }
    } else if (forceLoversDay) {
      pair = { idxA: 0, idxB: 1, rel: null };
    }

    if (pair) {
      const { idxA, idxB, rel } = pair;
      const busyA =
        !forceLoversDay &&
        (isOnSkateDetour(idxA) ||
          isFisher(idxA) ||
          isOnBenchDetour(idxA) ||
          isOnSquareDetour(idxA) ||
          isOnCraftShareDetour(idxA) ||
          isOnCampfireDetour(idxA) ||
          isOnIceFishDetour(idxA) ||
          sim.petCuddles[idxA] ||
          sim.heartbreakShock?.[idxA]);
      const busyB =
        !forceLoversDay &&
        (isOnSkateDetour(idxB) ||
          isFisher(idxB) ||
          isOnBenchDetour(idxB) ||
          isOnSquareDetour(idxB) ||
          isOnCraftShareDetour(idxB) ||
          isOnCampfireDetour(idxB) ||
          isOnIceFishDetour(idxB) ||
          sim.petCuddles[idxB] ||
          sim.heartbreakShock?.[idxB]);
      const stA = cur[idxA];
      const stB = cur[idxB];
      const bridgeOk = forceLoversDay || (!stA?.isBridge && !stB?.isBridge);
      if (!busyA && !busyB && stA?.visible && stB?.visible && bridgeOk) {
        // Seasonal love languages bias the daytime ritual (spring flowers, summer picnic).
        const seasonNow = options.season || 'summer';
        let wantMode = forceLoversPicnic
          ? 'picnic'
          : forceLoversBouquet
          ? 'bouquet'
          : null;
        if (!wantMode) {
          if (seasonNow === 'spring') wantMode = 'bouquet';
          else if (seasonNow === 'summer') wantMode = 'picnic';
          else
            wantMode =
              (rel?.bouquetCount || 0) <= (rel?.picnicCount || 0) ? 'bouquet' : 'picnic';
        }
        const startA = [
          (sim.actualPos?.[idxA]?.[0] ?? stA.pos[0]),
          (sim.actualPos?.[idxA]?.[1] ?? stA.pos[1]),
          stA.pos[2] || 0,
          stA.isBridge ? 1 : 0,
        ];
        const startB = [
          (sim.actualPos?.[idxB]?.[0] ?? stB.pos[0]),
          (sim.actualPos?.[idxB]?.[1] ?? stB.pos[1]),
          stB.pos[2] || 0,
          stB.isBridge ? 1 : 0,
        ];
        const coupleNames = `${farmers[idxA].shortName || farmers[idxA].name} & ${farmers[idxB].shortName || farmers[idxB].name}`;

        if (wantMode === 'picnic') {
          const midAnchor = [(startA[0] + startB[0]) * 0.5, (startA[1] + startB[1]) * 0.5];
          const picnicSpot = findLoversPicnicSpot(parcel, midAnchor);
          if (picnicSpot) {
            const ptsA = buildDryRouteBetween(parcel, startA, picnicSpot.seatA);
            const ptsB = buildDryRouteBetween(parcel, startB, picnicSpot.seatB);
            let distA = 0;
            let distB = 0;
            for (let m = 0; m < ptsA.length - 1; m++) distA += Math.hypot(ptsA[m + 1][0] - ptsA[m][0], ptsA[m + 1][1] - ptsA[m][1]);
            for (let m = 0; m < ptsB.length - 1; m++) distB += Math.hypot(ptsB[m + 1][0] - ptsB[m][0], ptsB[m + 1][1] - ptsB[m][1]);
            sim.loversDetour = {
              mode: 'picnic',
              picnicCenter: picnicSpot.center,
              coupleNames,
              recorded: false,
              actorA: { farmerIdx: idxA, role: 'picnic', pts: ptsA, totalDist: distA, spotPos: picnicSpot.seatA, phase: 'to_lovers', dist: 0, dwellTimer: 0, dwellDur: 14.0 },
              actorB: { farmerIdx: idxB, role: 'picnic', pts: ptsB, totalDist: distB, spotPos: picnicSpot.seatB, phase: 'to_lovers', dist: 0, dwellTimer: 0, dwellDur: 14.0 },
            };
            markLeisure(idxA, idxB);
            noteLeisureStart();
          }
        } else {
          // Wildflower Bouquet Gift: partner A walks to a dry meeting spot right beside partner B carrying a bouquet!
          const meetCenter = [
            (startA[0] + startB[0]) * 0.5,
            (startA[1] + startB[1]) * 0.5,
          ];
          const dryMid = pushPointOffWater(parcel, meetCenter, 1, 1.0);
          const spotA = pushPointOffWater(parcel, [dryMid[0] - 0.58, dryMid[1]], 1, 0.9);
          const spotB = pushPointOffWater(parcel, [dryMid[0] + 0.58, dryMid[1]], 1, 0.9);
          const ptsA = buildDryRouteBetween(parcel, startA, spotA);
          const ptsB = buildDryRouteBetween(parcel, startB, spotB);
          let distA = 0;
          let distB = 0;
          for (let m = 0; m < ptsA.length - 1; m++) distA += Math.hypot(ptsA[m + 1][0] - ptsA[m][0], ptsA[m + 1][1] - ptsA[m][1]);
          for (let m = 0; m < ptsB.length - 1; m++) distB += Math.hypot(ptsB[m + 1][0] - ptsB[m][0], ptsB[m + 1][1] - ptsB[m][1]);
          sim.loversDetour = {
            mode: 'bouquet',
            picnicCenter: null,
            coupleNames,
            recorded: false,
            bouquetPassed: false,
            actorA: { farmerIdx: idxA, role: 'giver', pts: ptsA, totalDist: distA, spotPos: [spotA[0], spotA[1]], phase: 'to_lovers', dist: 0, dwellTimer: 0, dwellDur: 8.0 },
            actorB: { farmerIdx: idxB, role: 'receiver', pts: ptsB, totalDist: distB, spotPos: [spotB[0], spotB[1]], phase: 'to_lovers', dist: 0, dwellTimer: 0, dwellDur: 8.0 },
          };
          markLeisure(idxA, idxB);
          noteLeisureStart();
        }
      }
    }
  } else if (
    farmers.length >= 2 &&
    loversWeatherOk &&
    stargazeSkyOk &&
    !skatingActive &&
    !sim.birthdayDetour &&
    (forceStargaze ||
      (!isFollower && !nightSleep && timeSec >= sim.nextStargazeAt && canStartNewLeisure(forceStargaze)))
  ) {
    // Rare moonlit meadow stargaze for dating or partnered couples!
    let pair = null;
    if (relGraph && typeof relGraph.getPair === 'function') {
      let bestScore = -Infinity;
      for (let i = 0; i < farmers.length; i++) {
        for (let j = i + 1; j < farmers.length; j++) {
          const rel = relGraph.getPair(farmers[i].id, farmers[j].id);
          const inLove = rel && (rel.stage === 'partners' || rel.stage === 'dating');
          if (!inLove && !forceStargaze) continue;
          const sc =
            rel?.stage === 'partners'
              ? 1000 + (rel.romance || 0)
              : rel?.stage === 'dating'
              ? 500 + (rel.romance || 0)
              : (rel?.romance || 0) + (rel?.affinity || 0);
          if (sc > bestScore) {
            bestScore = sc;
            pair = { idxA: i, idxB: j, rel };
          }
        }
      }
    } else if (forceStargaze) {
      pair = { idxA: 0, idxB: 1, rel: null };
    }

    if (pair) {
      const { idxA, idxB, rel } = pair;
      if (!forceStargaze) {
        const duskDayKey = Number.isFinite(options.worldHours)
          ? Math.floor(options.worldHours / 24)
          : Math.floor(timeSec / 120);
        if (sim.stargazeDuskKey === duskDayKey) {
          sim.nextStargazeAt = timeSec + 80.0;
          pair = null;
        } else {
          const shyA = crewProfiles?.[idxA]?.temperament?.shy ?? 50;
          const shyB = crewProfiles?.[idxB]?.temperament?.shy ?? 50;
          const shyAvg = (shyA + shyB) * 0.5;
          const moodA = crewProfiles?.[idxA]?.mood?.id || '';
          const moodB = crewProfiles?.[idxB]?.mood?.id || '';
          const joyful = moodA === 'joyful' || moodB === 'joyful' || moodA === 'content' || moodB === 'content';
          const chance =
            Math.max(0.05, 0.16 - (shyAvg / 100) * 0.09 + (joyful ? 0.05 : 0) + (rel?.stage === 'partners' ? 0.04 : 0));
          const roll = Math.abs(Math.sin((duskDayKey + 3) * 9.173 + idxA * 1.7 + idxB * 2.3)) % 1;
          sim.stargazeDuskKey = duskDayKey;
          if (roll >= chance) {
            sim.nextStargazeAt = timeSec + 80.0;
            pair = null;
          }
        }
      }
    }

    if (pair) {
      const { idxA, idxB } = pair;
      const busyA =
        !forceStargaze &&
        (isOnSkateDetour(idxA) ||
          isFisher(idxA) ||
          isOnBenchDetour(idxA) ||
          isOnSquareDetour(idxA) ||
          isOnCraftShareDetour(idxA) ||
          isOnCampfireDetour(idxA) ||
          isOnIceFishDetour(idxA) ||
          sim.petCuddles[idxA] ||
          sim.heartbreakShock?.[idxA]);
      const busyB =
        !forceStargaze &&
        (isOnSkateDetour(idxB) ||
          isFisher(idxB) ||
          isOnBenchDetour(idxB) ||
          isOnSquareDetour(idxB) ||
          isOnCraftShareDetour(idxB) ||
          isOnCampfireDetour(idxB) ||
          isOnIceFishDetour(idxB) ||
          sim.petCuddles[idxB] ||
          sim.heartbreakShock?.[idxB]);
      const stA = cur[idxA];
      const stB = cur[idxB];
      const bridgeOk = forceStargaze || (!stA?.isBridge && !stB?.isBridge);
      if (!busyA && !busyB && stA?.visible && stB?.visible && bridgeOk) {
        const startA = [
          (sim.actualPos?.[idxA]?.[0] ?? stA.pos[0]),
          (sim.actualPos?.[idxA]?.[1] ?? stA.pos[1]),
          stA.pos[2] || 0,
          stA.isBridge ? 1 : 0,
        ];
        const startB = [
          (sim.actualPos?.[idxB]?.[0] ?? stB.pos[0]),
          (sim.actualPos?.[idxB]?.[1] ?? stB.pos[1]),
          stB.pos[2] || 0,
          stB.isBridge ? 1 : 0,
        ];
        const coupleNames = `${farmers[idxA].shortName || farmers[idxA].name} & ${farmers[idxB].shortName || farmers[idxB].name}`;
        const midAnchor = [(startA[0] + startB[0]) * 0.5, (startA[1] + startB[1]) * 0.5];
        const picnicSpot = findLoversPicnicSpot(parcel, midAnchor);
        if (picnicSpot) {
          const ptsA = buildDryRouteBetween(parcel, startA, picnicSpot.seatA);
          const ptsB = buildDryRouteBetween(parcel, startB, picnicSpot.seatB);
          let distA = 0;
          let distB = 0;
          for (let m = 0; m < ptsA.length - 1; m++) distA += Math.hypot(ptsA[m + 1][0] - ptsA[m][0], ptsA[m + 1][1] - ptsA[m][1]);
          for (let m = 0; m < ptsB.length - 1; m++) distB += Math.hypot(ptsB[m + 1][0] - ptsB[m][0], ptsB[m + 1][1] - ptsB[m][1]);
          sim.loversDetour = {
            mode: 'stargaze',
            picnicCenter: picnicSpot.center,
            coupleNames,
            recorded: false,
            actorA: {
              farmerIdx: idxA,
              role: 'stargaze',
              pts: ptsA,
              totalDist: distA,
              spotPos: picnicSpot.seatA,
              phase: 'to_lovers',
              dist: 0,
              dwellTimer: 0,
              dwellDur: 18.0,
            },
            actorB: {
              farmerIdx: idxB,
              role: 'stargaze',
              pts: ptsB,
              totalDist: distB,
              spotPos: picnicSpot.seatB,
              phase: 'to_lovers',
              dist: 0,
              dwellTimer: 0,
              dwellDur: 18.0,
            },
          };
          markLeisure(idxA, idxB);
          noteLeisureStart();
        }
      }
    }
  }

  // ==================== 2. PETTING FARM CATS & DOGS (ZERO-TELEPORT, HAPPINESS BOOST) ====================
  const claimedPetIds = new Set();
  for (let i = 0; i < farmers.length; i++) {
    const c = sim.petCuddles[i];
    if (!c) continue;
    claimedPetIds.add(c.petId);
    // Ghost-petting guard: if the target pet synced/moved far away or went indoors, smoothly finish instead of petting empty air!
    if (petStates && petDefs.length > 0 && c.phase !== 'from_pet') {
      const pIdx = petDefs.findIndex((pd) => pd.id === c.petId);
      const livePet = pIdx >= 0 ? petStates[pIdx] : null;
      const petGone =
        !livePet ||
        livePet.visible === false ||
        livePet.indoors ||
        (c.petPos && livePet.pos && Math.hypot(livePet.pos[0] - c.petPos[0], livePet.pos[1] - c.petPos[1]) > 3.2);
      if (petGone) {
        c.phase = 'from_pet';
      }
    }
    const stepSpeed = 1.22;
    if (c.phase === 'to_pet') {
      c.dist += stepSpeed * dt;
      if (c.dist >= c.approachDist) {
        c.dist = c.approachDist;
        c.phase = 'petting';
        c.petTimer = 0;
      }
    } else if (c.phase === 'petting') {
      c.petTimer += dt;
      if (c.petTimer >= c.petDur) {
        c.phase = 'from_pet';
      }
    } else if (c.phase === 'from_pet') {
      c.dist -= stepSpeed * dt;
      if (c.dist <= 0) {
        sim.petCooldownUntil[i] = timeSec + 18;
        sim.petTargetCooldown.set(c.petId, timeSec + 14);
        claimedPetIds.delete(c.petId);
        sim.petCuddles[i] = null;
      }
    }
  }

  // Detect new farmer <-> pet cuddle opportunities when walking near a cat or dog on dry land!
  if (petStates && petStates.length > 0 && !nightSleep) {
    const creek = parcel.creek;
    const sameCreekSide = (pA, pB) => {
      if (!creek) return true;
      return creekSideOf(creek, pA) * creekSideOf(creek, pB) >= -0.25;
    };

    for (let i = 0; i < farmers.length; i++) {
      const inSocial = Boolean(sim.socialPair && (sim.socialPair.idxA === i || sim.socialPair.idxB === i));
      if (
        isOnSkateDetour(i) ||
        isFisher(i) ||
        sim.petCuddles[i] ||
        inSocial ||
        sim.heartbreakShock?.[i] ||
        isOnBenchDetour(i) ||
        isOnSquareDetour(i) ||
        isOnCraftShareDetour(i) ||
        isOnCampfireDetour(i) ||
        isOnIceFishDetour(i)
      ) {
        continue;
      }
      if (!options.forcePetCuddle && (isFollower || timeSec < sim.petCooldownUntil[i])) continue;
      const st = cur[i];
      if (!st || !st.visible || st.isBridge) continue;
      if (st.state !== 'walking' && st.state !== 'tending') continue;

      let bestPetIdx = -1;
      let bestD = options.forcePetCuddle ? 5.2 : 3.15;
      for (let pi = 0; pi < petStates.length; pi++) {
        const pst = petStates[pi];
        const pDef = petDefs[pi];
        if (!pst || !pDef || pst.isBridge || pst.visible === false || pst.indoors) continue;
        const pid = pst.petId || pDef.id;
        if (claimedPetIds.has(pid)) continue;
        if (!options.forcePetCuddle && timeSec < (sim.petTargetCooldown.get(pid) || 0)) continue;
        if (!sameCreekSide(st.pos, pst.pos)) continue;
        const d = Math.hypot(st.pos[0] - pst.pos[0], st.pos[1] - pst.pos[1]);
        if (d < bestD) {
          const midX = (st.pos[0] + pst.pos[0]) * 0.5;
          const midY = (st.pos[1] + pst.pos[1]) * 0.5;
          if (isPointInPond(parcel, midX, midY, 0.45)) continue;
          const encInfo = getPrimaryEnclosureInfo(parcel);
          if (encInfo && encInfo.segmentHitsWall(st.pos, pst.pos, 0.05)) continue;
          bestD = d;
          bestPetIdx = pi;
        }
      }

      if (bestPetIdx >= 0) {
        const pst = petStates[bestPetIdx];
        const pDef = petDefs[bestPetIdx];
        const pid = pst.petId || pDef.id;
        const originPos = [st.pos[0], st.pos[1], st.pos[2] || 0];
        const petPos = [pst.pos[0], pst.pos[1], pst.pos[2] || 0];
        const dx = originPos[0] - petPos[0];
        const dy = originPos[1] - petPos[1];
        const dLen = Math.hypot(dx, dy) || 1;
        const desiredStandDist = 0.92;
        const standByPetPos =
          dLen > desiredStandDist + 0.12
            ? [
                petPos[0] + (dx / dLen) * desiredStandDist,
                petPos[1] + (dy / dLen) * desiredStandDist,
                0,
              ]
            : [...originPos];
        const approachDist = Math.hypot(
          standByPetPos[0] - originPos[0],
          standByPetPos[1] - originPos[1]
        );
        sim.cuddleSeq = (sim.cuddleSeq || 0) + 1;
        sim.petCuddles[i] = {
          farmerIdx: i,
          farmerName: farmers[i].shortName || farmers[i].name || 'Farmer',
          petId: pid,
          petKind: pDef.assetId,
          originPos,
          standByPetPos,
          currentFarmerPos: [...originPos],
          petPos,
          approachDist,
          dist: 0,
          phase: approachDist > 0.08 ? 'to_pet' : 'petting',
          petTimer: 0,
          petDur: 4.6,
          cycleId: sim.cuddleSeq,
        };
        claimedPetIds.add(pid);
      }
    }
  }

  const nextYielding = farmers.map(() => false);
  const greetTarget = farmers.map(() => null);
  const visitorGreetByFarmer = farmers.map(() => null);
  if (!sim.visitorGreetCooldown) sim.visitorGreetCooldown = farmers.map(() => timeSec + 2.5);
  if (sim.visitorGreetCooldown.length !== farmers.length) {
    sim.visitorGreetCooldown = farmers.map((_, i) => sim.visitorGreetCooldown[i] ?? timeSec + 2.5);
  }
  if (!Number.isFinite(sim.visitorGreetSeq)) sim.visitorGreetSeq = 0;

  // Only tip a visible hello-wave when the greeter is truly nearby (far bridge waits stay still).
  const WAVE_GREET_R = 2.65;
  const waveHello = farmers.map(() => false);

  for (let i = 0; i < farmers.length; i++) {
    const inSocialI = Boolean(sim.socialPair && (sim.socialPair.idxA === i || sim.socialPair.idxB === i));
    if (
      isOnSkateDetour(i) ||
      isFisher(i) ||
      sim.petCuddles[i] ||
      inSocialI ||
      sim.heartbreakShock?.[i] ||
      isOnBenchDetour(i) ||
      isOnSquareDetour(i) ||
      isOnCraftShareDetour(i) ||
      isOnCampfireDetour(i) ||
      isOnIceFishDetour(i) ||
      isOnBirthdayDetour(i) ||
      isOnLoversDetour(i) ||
      isOnUnstuckRoute(i) ||
      !cur[i].visible ||
      cur[i].state !== 'walking'
    ) {
      continue;
    }

    for (let j = 0; j < farmers.length; j++) {
      if (
        i === j ||
        isOnSkateDetour(j) ||
        isFisher(j) ||
        sim.petCuddles[j] ||
        isOnBenchDetour(j) ||
        isOnSquareDetour(j) ||
        isOnCraftShareDetour(j) ||
        isOnCampfireDetour(j) ||
        isOnIceFishDetour(j) ||
        isOnBirthdayDetour(j) ||
        isOnLoversDetour(j) ||
        isOnUnstuckRoute(j) ||
        !cur[j].visible
      ) {
        continue;
      }

      const dNow = Math.hypot(cur[i].pos[0] - cur[j].pos[0], cur[i].pos[1] - cur[j].pos[1]);
      const dAhead = Math.hypot(ahead[i].pos[0] - cur[j].pos[0], ahead[i].pos[1] - cur[j].pos[1]);

      // Rule 1: Single-file arched bridge etiquette — wait politely at the bridge landing if someone is crossing!
      if (cur[j].isBridge && !cur[i].isBridge && ahead[i].isBridge && dNow < 5.2) {
        nextYielding[i] = true;
        greetTarget[i] = cur[j].pos;
        if (dNow <= WAVE_GREET_R) waveHello[i] = true;
        break;
      }

      // Rule 2: Narrow lane passing — strict antisymmetric priority guarantees zero deadlocks!
      // Only a farmer NOT on the bridge yields to one on the bridge; otherwise strictly lower index (j < i) has priority.
      const yieldDist = sim.yielding[i] ? 2.45 : 2.05;
      const jHasPriority =
        (cur[j].isBridge && !cur[i].isBridge) ||
        (cur[j].isBridge === cur[i].isBridge && j < i);
      if (jHasPriority && dNow < yieldDist && dAhead < dNow - 0.02) {
        nextYielding[i] = true;
        greetTarget[i] = cur[j].pos;
        if (dNow <= WAVE_GREET_R) waveHello[i] = true;
        break;
      }
    }
  }

  // Rule 3: Reciprocal townsfolk hello — pause, face the waving visitor, and tip a friendly wave back!
  const wavingVillagers = Array.isArray(options.wavingVillagers) ? options.wavingVillagers : [];
  if (wavingVillagers.length > 0) {
    for (let i = 0; i < farmers.length; i++) {
      if (nextYielding[i]) continue;
      const inSocialI = Boolean(sim.socialPair && (sim.socialPair.idxA === i || sim.socialPair.idxB === i));
      if (
        isOnSkateDetour(i) ||
        isFisher(i) ||
        sim.petCuddles[i] ||
        inSocialI ||
        sim.heartbreakShock?.[i] ||
        (sim.benchDetour && sim.benchDetour.farmerIdx === i) ||
        isOnSquareDetour(i) ||
        isOnCraftShareDetour(i) ||
        isOnCampfireDetour(i) ||
        isOnIceFishDetour(i) ||
        !cur[i].visible ||
        cur[i].state !== 'walking'
      ) {
        continue;
      }

      const farmerId = farmers[i].id;
      let best = null;
      let bestD = WAVE_GREET_R;
      for (const wv of wavingVillagers) {
        if (!wv?.pos || !wv.waving || !wv.villagerId) continue;
        if (wv.wavingAtFarmerId && wv.wavingAtFarmerId !== farmerId) continue;
        if (
          Number.isFinite(wv.wavingAtFarmerIdx) &&
          wv.wavingAtFarmerIdx >= 0 &&
          wv.wavingAtFarmerIdx !== i &&
          !wv.wavingAtFarmerId
        ) {
          continue;
        }
        const d = Math.hypot(cur[i].pos[0] - wv.pos[0], cur[i].pos[1] - wv.pos[1]);
        if (d <= bestD) {
          bestD = d;
          best = wv;
        }
      }
      if (!best) continue;
      nextYielding[i] = true;
      greetTarget[i] = best.pos;
      waveHello[i] = true;
      if (timeSec >= (sim.visitorGreetCooldown[i] || 0)) {
        sim.visitorGreetCooldown[i] = timeSec + 52;
        sim.visitorGreetSeq = (sim.visitorGreetSeq || 0) + 1;
        visitorGreetByFarmer[i] = {
          seq: sim.visitorGreetSeq,
          farmerIdx: i,
          visitorId: best.villagerId,
          visitorName: best.villagerName || 'Visitor',
          midpoint: [
            (cur[i].pos[0] + best.pos[0]) * 0.5,
            (cur[i].pos[1] + best.pos[1]) * 0.5,
          ],
        };
      }
    }
  }

  // Drop the wave if the greeter has already wandered out of arm's reach.
  for (let i = 0; i < farmers.length; i++) {
    if (!nextYielding[i] || !greetTarget[i]) {
      waveHello[i] = false;
      continue;
    }
    const gd = Math.hypot(cur[i].pos[0] - greetTarget[i][0], cur[i].pos[1] - greetTarget[i][1]);
    if (gd > WAVE_GREET_R) waveHello[i] = false;
  }

  // ==================== 3. FARMER RELATIONSHIPS: CHAT, FLIRT, KISS, APOLOGY & WITNESSED HEARTBREAK ====================
  if (!sim.socialCooldownUntil) sim.socialCooldownUntil = farmers.map(() => timeSec + 4.0);
  if (!sim.heartbreakShock) sim.heartbreakShock = farmers.map(() => null);
  if (!sim.poopMad) sim.poopMad = farmers.map(() => null);
  if (!sim.steppedPoopIds) sim.steppedPoopIds = farmers.map(() => new Set());

  // Advance active heartbreak shocks, stepped-in-poop tantrums, poop-dodge toasts & dawn wake-up walks!
  const farmerPoopAvoids = farmers.map(() => []);
  for (let k = 0; k < farmers.length; k++) {
    const hb = sim.heartbreakShock[k];
    if (hb) {
      hb.timer += dt;
      if (hb.timer >= hb.dur) sim.heartbreakShock[k] = null;
    }
    const pm = sim.poopMad[k];
    if (pm) {
      pm.timer += dt;
      if (pm.timer >= pm.dur) sim.poopMad[k] = null;
    }
    const dtToast = sim.poopDodgeToast[k];
    if (dtToast) {
      dtToast.timer += dt;
      if (dtToast.timer >= dtToast.dur) sim.poopDodgeToast[k] = null;
    }
    // Smooth dawn wake-up walk-out from Farmhouse Cottage door back to daytime routine!
    const bs = sim.bedStates[k];
    if (bs) {
      const targetPt = cur[k]?.pos || cottageDoor;
      if (bs.phase === 'sleeping' || bs.phase === 'entering') {
        const route = buildDryRouteBetween(parcel, cottageDoor, targetPt);
        sim.bedStates[k] = { phase: 'exiting', fadeT: 0, route, totalDist: measureBedRoute(route), dist: 0 };
      } else if (bs.phase === 'to_bed') {
        const curPt = bs.route ? sampleBedRoute(bs.route, bs.dist).pos : cottageDoor;
        const route = buildDryRouteBetween(parcel, curPt, targetPt);
        sim.bedStates[k] = { phase: 'from_bed', fadeT: 0, route, totalDist: measureBedRoute(route), dist: 0 };
      } else if (bs.phase === 'exiting') {
        bs.fadeT += dt;
        if (bs.fadeT >= 0.65) {
          bs.phase = 'from_bed';
          bs.dist = 0;
        }
      } else if (bs.phase === 'from_bed') {
        bs.dist = Math.min(bs.totalDist, bs.dist + 1.65 * dt);
        if (bs.dist >= bs.totalDist - 0.05) {
          sim.bedStates[k] = null;
        }
      }
    }
  }

  // Funny Poop Avoidance vs. Stepping: observant farmers spot & sidestep fresh piles ("👀 Phew!"),
  // daydreamers march straight into them ("💢 Eww! 💩"), and anyone who ALREADY stepped in a pile remembers & avoids it!
  const activePoops = Array.isArray(options.petPoops) ? options.petPoops : [];
  if (activePoops.length > 0 && !nightSleep) {
    for (let k = 0; k < farmers.length; k++) {
      if (
        isOnSkateDetour(k) ||
        isFisher(k) ||
        sim.bedStates[k] ||
        sim.poopMad[k] ||
        sim.heartbreakShock[k] ||
        sim.petCuddles[k] ||
        isOnBenchDetour(k) ||
        isOnSquareDetour(k) ||
        isOnCraftShareDetour(k) ||
        isOnCampfireDetour(k) ||
        isOnIceFishDetour(k)
      ) {
        continue;
      }
      const fk = cur[k];
      if (!fk || !fk.visible || fk.isBridge || fk.state !== 'walking') continue;
      const fx = sim.actualPos?.[k]?.[0] ?? fk.pos[0];
      const fy = sim.actualPos?.[k]?.[1] ?? fk.pos[1];
      for (const pp of activePoops) {
        if (!pp || !pp.pos) continue;
        const alreadyStepped = sim.steppedPoopIds[k].has(pp.id);
        const spottedFresh =
          !alreadyStepped &&
          (options.forcePoopDodge
            ? true
            : options.forcePoopStep
            ? false
            : doesFarmerSpotPoop(farmers[k], crewProfiles?.[k], pp.id));
        const dp = Math.hypot(fx - pp.pos[0], fy - pp.pos[1]);

        if (alreadyStepped || spottedFresh) {
          // Sidestep cleanly around spotted or remembered poop piles!
          if (dp < 3.4) {
            farmerPoopAvoids[k].push({
              id: `poop_avoid_${pp.id}`,
              x: pp.pos[0],
              y: pp.pos[1],
              r: 1.02,
              steerR: 2.15,
              isCow: false,
            });
          }
          if (spottedFresh && dp <= 1.85 && !sim.dodgedPoopIds[k].has(pp.id)) {
            sim.dodgedPoopIds[k].add(pp.id);
            sim.poopDodgeToast[k] = { timer: 0, dur: 1.65, poopId: pp.id };
          }
          continue;
        }

        // Oblivious / daydreaming farmer didn't spot it -> steps right in it & gets MAD!
        if (dp <= 0.92) {
          sim.steppedPoopIds[k].add(pp.id);
          if (sim.steppedPoopIds[k].size > 16) {
            const first = sim.steppedPoopIds[k].values().next().value;
            sim.steppedPoopIds[k].delete(first);
          }
          sim.poopMad[k] = {
            timer: 0,
            dur: 3.4,
            pos: [fx, fy, fk.pos[2] || 0],
            facing: fk.facing || 1,
            backView: Boolean(fk.backView),
            profileAmt: fk.profileAmt ?? 0.5,
            screenHeading: fk.screenHeading ?? 0,
            poopId: pp.id,
            petKind: pp.petKind || 'dog_farm',
          };
          break;
        }
      }
    }
  }

  let completedSocial = null;
  if (sim.socialPair) {
    const sp = sim.socialPair;
    sp.timer += dt;
    // During a kiss (or soft flirt), check if a romantic partner of A or B witnesses it!
    if ((sp.kind === 'kiss' || sp.kind === 'flirt') && relGraph) {
      const fA = farmers[sp.idxA];
      const fB = farmers[sp.idxB];
      const midX = (sp.posA[0] + sp.posB[0]) * 0.5;
      const midY = (sp.posA[1] + sp.posB[1]) * 0.5;
      const witnessR = sp.kind === 'flirt' ? 9.5 : 11.5;
      for (let k = 0; k < farmers.length; k++) {
        if (k === sp.idxA || k === sp.idxB) continue;
        if (sp.witnessIdxs.includes(k)) continue;
        if (
          isOnSkateDetour(k) ||
          isFisher(k) ||
          sim.petCuddles[k] ||
          isOnBenchDetour(k) ||
          isOnSquareDetour(k) ||
          isOnCraftShareDetour(k) ||
          isOnCampfireDetour(k) ||
          isOnIceFishDetour(k)
        ) {
          continue;
        }
        const wk = cur[k];
        if (!wk || !wk.visible) continue;
        const dW = Math.hypot(wk.pos[0] - midX, wk.pos[1] - midY);
        if (dW > witnessR) continue;
        const pA = relGraph.findRomanticPartnerOf(fA.id, fB.id);
        const pB = relGraph.findRomanticPartnerOf(fB.id, fA.id);
        const isPartner =
          pA.some((p) => p.partnerId === farmers[k].id) || pB.some((p) => p.partnerId === farmers[k].id);
        if (isPartner) {
          sp.witnessIdxs.push(k);
          if (sp.kind === 'kiss') {
            // Turn the heartbroken witness sharply away in visible shock!
            const awayDx = wk.pos[0] - midX;
            const awayDy = wk.pos[1] - midY;
            const aLen = Math.hypot(awayDx, awayDy) || 1;
            const sDx = 0.866 * (awayDx / aLen) - 0.5 * (awayDy / aLen);
            const sTow = 0.5 * (awayDx / aLen) + 0.866 * (awayDy / aLen);
            sim.heartbreakShock[k] = {
              timer: 0,
              dur: 4.8,
              pos: [...wk.pos],
              facing: sDx >= -0.02 ? 1 : -1,
              backView: sTow < -0.58,
              profileAmt: Math.max(0, Math.min(1, (Math.abs(sDx) - 0.35) / 0.55)),
              screenHeading: Math.atan2(sTow, sDx),
              cheaterIdx: pA.some((p) => p.partnerId === farmers[k].id) ? sp.idxA : sp.idxB,
            };
          }
        }
      }
    }
    if (sp.timer >= sp.dur) {
      completedSocial = {
        seq: sp.seq,
        idxA: sp.idxA,
        idxB: sp.idxB,
        kind: sp.kind,
        witnessIdxs: [...sp.witnessIdxs],
        midpoint: [(sp.posA[0] + sp.posB[0]) * 0.5, (sp.posA[1] + sp.posB[1]) * 0.5, 0],
        tellerHumor: sp.tellerHumor,
        listenerHumor: sp.listenerHumor,
        tellerShy: sp.tellerShy,
        listenerShy: sp.listenerShy,
        tellerJokeNudge: sp.tellerJokeNudge,
        listenerJokeNudge: sp.listenerJokeNudge,
        tellerRomanceNudge: sp.tellerRomanceNudge,
        listenerRomanceNudge: sp.listenerRomanceNudge,
      };
      sim.socialCooldownUntil[sp.idxA] = timeSec + jitterCooldown(28, 8, sp.idxA + 0.3);
      sim.socialCooldownUntil[sp.idxB] = timeSec + jitterCooldown(28, 8, sp.idxB + 0.7);
      markLeisure(sp.idxA, sp.idxB);
      sim.socialPair = null;
    }
  } else if (!nightSleep && farmers.length >= 2) {
    // Detect friendly, flirty, or romantic encounters when two farmers meet on dry ground!
    for (let i = 0; i < farmers.length && !sim.socialPair; i++) {
      if (
        isOnSkateDetour(i) ||
        isFisher(i) ||
        sim.petCuddles[i] ||
        sim.heartbreakShock[i] ||
        isOnBenchDetour(i) ||
        isOnSquareDetour(i) ||
        isOnCraftShareDetour(i) ||
        isOnCampfireDetour(i) ||
        isOnIceFishDetour(i) ||
        isOnBirthdayDetour(i) ||
        isOnLoversDetour(i) ||
        isOnUnstuckRoute(i)
      ) {
        continue;
      }
      if (!options.forceSocial && (isFollower || timeSec < sim.socialCooldownUntil[i])) continue;
      const stA = cur[i];
      if (!stA || !stA.visible || stA.isBridge) continue;
      if (stA.state !== 'walking' && stA.state !== 'tending') continue;

      for (let j = i + 1; j < farmers.length; j++) {
        if (
          isOnSkateDetour(j) ||
          isFisher(j) ||
          sim.petCuddles[j] ||
          sim.heartbreakShock[j] ||
          isOnBenchDetour(j) ||
          isOnSquareDetour(j) ||
          isOnCraftShareDetour(j) ||
          isOnCampfireDetour(j) ||
          isOnIceFishDetour(j) ||
          isOnBirthdayDetour(j) ||
          isOnLoversDetour(j) ||
          isOnUnstuckRoute(j)
        ) {
          continue;
        }
        if (!options.forceSocial && timeSec < sim.socialCooldownUntil[j]) continue;
        const stB = cur[j];
        if (!stB || !stB.visible || stB.isBridge) continue;
        if (stB.state !== 'walking' && stB.state !== 'tending') continue;

        const d = Math.hypot(stA.pos[0] - stB.pos[0], stA.pos[1] - stB.pos[1]);
        const maxSocialD = options.forceDrama ? 14.0 : options.forceSocial ? 4.8 : 2.95;
        if (d > maxSocialD || d < 0.45) continue;
        if (!options.forceDrama) {
          const encInfo = getPrimaryEnclosureInfo(parcel);
          if (encInfo && encInfo.segmentHitsWall(stA.pos, stB.pos, 0.05)) continue;
        }

        const crewA = crewProfiles?.[i];
        const crewB = crewProfiles?.[j];
        const tellerHumor = (crewA?.temperament?.funny ?? 50) / 100;
        const listenerHumor = (crewB?.temperament?.funny ?? 50) / 100;
        const tellerShy = (crewA?.temperament?.shy ?? 50) / 100;
        const listenerShy = (crewB?.temperament?.shy ?? 50) / 100;
        const behA = crewA?.behavior || {};
        const behB = crewB?.behavior || {};
        // Glum / shy farmers sometimes skip chatting even when nearby.
        const hourNow = Number.isFinite(options.hour) ? options.hour : 12;
        // Midday + late-afternoon linger windows make human moments more common to watch.
        const socialHourBoost =
          (hourNow >= 11 && hourNow < 14) || (hourNow >= 16 && hourNow < 20)
            ? 0.16
            : hourNow >= 7 && hourNow < 9
            ? -0.06
            : hourNow >= 20 || hourNow < 6
            ? -0.12
            : 0;
        const meetChance = Math.max(
          0.18,
          Math.min(
            0.96,
            0.55 +
              (behA.talk || 0) +
              (behB.talk || 0) * 0.5 -
              tellerShy * 0.28 -
              listenerShy * 0.16 +
              socialHourBoost
          )
        );
        const meetRoll = seededUnit(i, j, sim.socialSeq || 0, 0.31);
        if (!options.forceSocial && !options.forceDrama && meetRoll > meetChance) continue;
        const hapA = crewA?.happiness ?? 55;
        const hapB = crewB?.happiness ?? 55;
        const kindRoll = seededUnit(i, j, sim.socialSeq || 0, meetRoll, 0.77);
        let kind = relGraph
          ? relGraph.pickInteractionKind(farmers[i].id, farmers[j].id, kindRoll, {
              tellerHumor,
              listenerHumor,
              tellerShy,
              listenerShy,
              tellerMoodNudge: behA.talk || 0,
              listenerMoodNudge: behB.talk || 0,
              tellerJokeNudge: behA.joke || 0,
              listenerRomanceNudge: behB.romance || 0,
              tellerHappiness: hapA,
              listenerHappiness: hapB,
              careNeeded: hapA <= 34 || hapB <= 34,
            })
          : 'chat';
        if (options.forceDrama === 'kiss' || options.forceDrama === 'heartbreak') {
          kind = 'kiss';
        } else if (options.forceDrama === 'apologize') {
          kind = 'apologize';
        } else if (options.forceDrama === 'joke') {
          kind = 'joke';
        } else if (options.forceDrama === 'comfort') {
          kind = 'comfort';
        }
        if (kind === 'avoid') continue;

        sim.socialSeq = (sim.socialSeq || 0) + 1;
        sim.socialPair = {
          seq: sim.socialSeq,
          idxA: i,
          idxB: j,
          kind,
          posA: [...stA.pos],
          posB: [...stB.pos],
          timer: 0,
          dur:
            kind === 'kiss'
              ? 3.8
              : kind === 'apologize'
              ? 4.2
              : kind === 'comfort'
              ? 4.4
              : kind === 'soft_spat'
              ? 3.5
              : kind === 'chore_help'
              ? 4.6
              : kind === 'snack_share'
              ? 3.9
              : kind === 'flirt'
              ? 3.8
              : kind === 'joke'
              ? 3.6
              : 4.0,
          witnessIdxs: [],
          tellerHumor,
          listenerHumor,
          tellerShy,
          listenerShy,
          tellerJokeNudge: behA.joke || 0,
          listenerJokeNudge: behB.joke || 0,
          tellerRomanceNudge: behA.romance || 0,
          listenerRomanceNudge: behB.romance || 0,
        };
        break;
      }
    }
  }

  // Cap polite yield / reciprocal wave so a sticky villager hello can't freeze a farmer mid-wave.
  if (!sim.yieldHoldSec || sim.yieldHoldSec.length !== farmers.length) {
    sim.yieldHoldSec = farmers.map(() => 0);
  }
  const MAX_YIELD_SEC = 2.6;
  for (let i = 0; i < farmers.length; i++) {
    if (nextYielding[i]) {
      sim.yieldHoldSec[i] = (sim.yieldHoldSec[i] || 0) + dt;
      if (sim.yieldHoldSec[i] > MAX_YIELD_SEC) nextYielding[i] = false;
    } else {
      sim.yieldHoldSec[i] = 0;
    }
  }

  // Advance local clocks (pausing smoothly for any yielding, bench-relaxing, pet-cuddling, social, or shocked farmer!)
  for (let i = 0; i < farmers.length; i++) {
    const inSocial = Boolean(sim.socialPair && (sim.socialPair.idxA === i || sim.socialPair.idxB === i));
    const onDetour = Boolean(
      sim.bedStates?.[i] ||
        sim.petCuddles[i] ||
        isOnBenchDetour(i) ||
        isOnSquareDetour(i) ||
        isOnCraftShareDetour(i) ||
        isOnCampfireDetour(i) ||
        isOnIceFishDetour(i) ||
        isOnBirthdayDetour(i) ||
        isOnLoversDetour(i) ||
        isOnUnstuckRoute(i) ||
        inSocial ||
        sim.heartbreakShock[i] ||
        sim.poopMad?.[i]
    );
    sim.yielding[i] = !onDetour && nextYielding[i];
    if (!onDetour && !nextYielding[i] && (sim.cowLag?.[i] || 0) <= 0.7) {
      sim.localTimes[i] += dt;
    }
  }

  const rawStates = farmers.map((f, i) => {
    const isBirthdayHero = Boolean(birthdayFarmerIds && birthdayFarmerIds.has(f.id));
    const stampBday = (st) => (isBirthdayHero && st ? { ...st, wearingPartyHat: true } : st);
    return stampBday((() => {
    if (sim.bedStates?.[i]) {
      const bs = sim.bedStates[i];
      if (bs.phase === 'exiting') {
        const op = Math.min(1, bs.fadeT / 0.65);
        return {
          pos: [cottageDoor[0], cottageDoor[1], 0],
          facing: f.facing || 1,
          backView: false,
          profileAmt: 0.4,
          screenHeading: 0,
          isBridge: false,
          walkCycle: timeSec * 4.5,
          strideAmp: 0.4,
          speed: 0.5,
          state: 'walking',
          visible: true,
          opacity: Math.max(0.05, op),
          dwellProgress: 0,
        };
      }
      if (bs.phase === 'from_bed' && bs.route) {
        const samp = sampleBedRoute(bs.route, bs.dist);
        return {
          ...samp,
          walkCycle: timeSec * 6.8 + i * 1.4,
          strideAmp: 0.92,
          speed: 1.65,
          state: 'walking',
          visible: true,
          opacity: 1,
          dwellProgress: 0,
        };
      }
    }
    const bDirAwake = options.burglarState?.farmerDirective || null;
    if (bDirAwake && bDirAwake.farmerIdx === i) {
      return { ...bDirAwake };
    }
    if (isOnSkateDetour(i)) {
      const actor = (sim.skateDetours || []).find((a) => a && a.farmerIdx === i);
      if (actor) {
        if (actor.phase === 'skating') {
          const pose = sampleOnIceSkatePose(parcel.pond, actor.slot || 0, actor.skateTimer || 0, f);
          // Ease from the shore entry onto the figure-8 for the first second so boots never jump.
          const blend = Math.min(1, (actor.skateTimer || 0) / 1.0);
          if (blend < 0.999 && actor.iceEntry) {
            const iceZ = pose.pos[2];
            pose.pos = [
              lerp(actor.iceEntry[0], pose.pos[0], blend),
              lerp(actor.iceEntry[1], pose.pos[1], blend),
              iceZ,
            ];
          }
          return {
            ...pose,
            dwellProgress: Math.min(1, (actor.skateTimer || 0) / (actor.skateDur || 28)),
          };
        }
        const fwd = actor.phase === 'to_pond' || Boolean(actor.leaveForward);
        const s = sampleFishingWaypoints(actor.pts, actor.dist, fwd);
        const onIceApproach =
          actor.phase === 'to_pond'
            ? actor.dist >= (actor.shoreDist || actor.totalDist) - 0.35
            : actor.dist <= (actor.shoreDist || 1.2) + 0.2;
        return {
          ...s,
          pos: [
            s.pos[0],
            s.pos[1],
            onIceApproach ? (parcel.pond.kind === 'meadow-pond' ? -0.30 : -0.34) : s.pos[2] || 0,
          ],
          walkCycle: timeSec * 6.4 + i * 1.7,
          strideAmp: 0.9,
          speed: skateWalkSpeed,
          state: 'walking',
          skatePhase:
            actor.phase === 'to_pond'
              ? onIceApproach
                ? 'entering_ice'
                : 'walk_to_pond'
              : 'walk_from_pond',
          isSkating: false,
          onFrozenIce: onIceApproach,
          visible: true,
          opacity: 1,
          dwellProgress: 0,
        };
      }
    }
    if (isFisher(i)) {
      const fState = evaluateFishingState(parcel, timeSec, f, {
        forceFishing,
        breakShare: crewProfiles?.[i]?.breakShare ?? 0.55,
        spotIndex: fisherMap.get(i) ?? 0,
      });
      if (fState) return fState;
    }
    if (sim.poopMad?.[i]) {
      const pm = sim.poopMad[i];
      return {
        pos: [...pm.pos],
        facing: pm.facing,
        backView: pm.backView,
        profileAmt: pm.profileAmt,
        screenHeading: pm.screenHeading,
        isBridge: false,
        walkCycle: 0,
        strideAmp: 0,
        speed: 0,
        state: 'stepped_in_poop',
        steppedPoopId: pm.poopId,
        visible: true,
        opacity: 1,
        socialCompleted: i === 0 ? completedSocial : null,
      };
    }

    // Active Heartbreak Shock state (witnessed a romantic partner kissing someone else!)
    if (sim.heartbreakShock?.[i]) {
      const hb = sim.heartbreakShock[i];
      return {
        pos: [...hb.pos],
        facing: hb.facing,
        backView: hb.backView,
        profileAmt: hb.profileAmt,
        screenHeading: hb.screenHeading,
        isBridge: false,
        walkCycle: 0,
        strideAmp: 0,
        speed: 0,
        state: 'heartbroken_shock',
        visible: true,
        opacity: 1,
        socialCompleted: i === 0 ? completedSocial : null,
      };
    }

    // Active Farmer-to-Farmer Social Interaction (chatting, flirting, or kissing!)
    if (sim.socialPair && (sim.socialPair.idxA === i || sim.socialPair.idxB === i)) {
      const sp = sim.socialPair;
      const isA = sp.idxA === i;
      const myPos = isA ? sp.posA : sp.posB;
      const otherPos = isA ? sp.posB : sp.posA;
      const dx = otherPos[0] - myPos[0];
      const dy = otherPos[1] - myPos[1];
      const dLen = Math.hypot(dx, dy) || 1;
      const ux = dx / dLen;
      const uy = dy / dLen;
      const screenDx = 0.866 * ux - 0.5 * uy;
      const screenToward = 0.5 * ux + 0.866 * uy;
      const stateName =
        sp.kind === 'kiss'
          ? 'kissing'
          : sp.kind === 'flirt'
          ? 'flirting'
          : sp.kind === 'apologize'
          ? 'apologizing'
          : sp.kind === 'comfort'
          ? 'comforting'
          : sp.kind === 'soft_spat'
          ? 'soft_spat'
          : sp.kind === 'joke'
          ? 'joking'
          : sp.kind === 'chore_help' || sp.kind === 'snack_share'
          ? 'chatting'
          : 'chatting';
      return {
        pos: [...myPos],
        facing: screenDx >= -0.02 ? 1 : -1,
        backView: screenToward < -0.58,
        profileAmt: Math.max(0, Math.min(1, (Math.abs(screenDx) - 0.35) / 0.55)),
        screenHeading: Math.atan2(screenToward, screenDx),
        isBridge: false,
        walkCycle: 0,
        strideAmp: 0,
        speed: 0,
        state: stateName,
        socialPartnerPos: [...otherPos],
        socialSeq: sp.seq,
        socialKind: sp.kind,
        moodExpress: sp.kind === 'soft_spat' ? 'angry' : null,
        visible: true,
        opacity: 1,
        socialCompleted: isA ? completedSocial : null,
      };
    }

    // Active Winter Frozen-Pond Ice Fishing state (drilling hole + peaceful ice fishing + smooth walk off ice!)
    if (isOnIceFishDetour(i)) {
      const ic = sim.iceFishDetour;
      if (ic.phase === 'drilling' || ic.phase === 'fishing') {
        const dx = ic.holePos[0] - ic.standPos[0];
        const dy = ic.holePos[1] - ic.standPos[1];
        const dLen = Math.hypot(dx, dy) || 1;
        const ux = dx / dLen;
        const uy = dy / dLen;
        const screenDx = 0.866 * ux - 0.5 * uy;
        const screenToward = 0.5 * ux + 0.866 * uy;
        const fishPhase = (ic.fishTimer || 0) % 9.5;
        const nibbling = ic.phase === 'fishing' && fishPhase >= 5.2 && fishPhase < 6.8;
        const catchingFish = ic.phase === 'fishing' && fishPhase >= 6.8 && fishPhase < 8.4;
        return {
          pos: [ic.standPos[0], ic.standPos[1], -0.18],
          facing: screenDx >= -0.02 ? 1 : -1,
          backView: screenToward < -0.58,
          profileAmt: Math.max(0, Math.min(1, (Math.abs(screenDx) - 0.35) / 0.55)),
          screenHeading: Math.atan2(screenToward, screenDx),
          isBridge: false,
          walkCycle: 0,
          strideAmp: 0,
          speed: 0,
          state: ic.phase === 'drilling' ? 'ice_drilling' : 'ice_fishing',
          bobberPos: [ic.holePos[0], ic.holePos[1], -0.34],
          nibbling,
          catchingFish,
          fishPhase: catchingFish ? (fishPhase - 6.8) / 1.6 : 0,
          onFrozenIce: true,
          happyGlow: catchingFish ? 1.0 : 0.65,
          visible: true,
          opacity: 1,
        };
      }
      const fwd = ic.phase === 'to_ice';
      const s = sampleFishingWaypoints(ic.pts, ic.dist, fwd);
      const onIce = ic.dist >= ic.shoreDist - 0.4;
      return {
        ...s,
        pos: [s.pos[0], s.pos[1], onIce ? -0.16 : s.pos[2] || 0],
        walkCycle: timeSec * 6.0 + i * 2.1,
        strideAmp: 0.85,
        speed: 1.44,
        state: 'walking',
        onFrozenIce: onIce,
        visible: true,
        opacity: 1,
      };
    }

    // Active Smart Dry Unstuck Reroute: walks a previously blocked farmer cleanly over the bridge / around obstacles!
    if (isOnUnstuckRoute(i)) {
      const ur = sim.unstuckRoute[i];
      const s = sampleFishingWaypoints(ur.pts, ur.dist, true);
      return {
        ...s,
        walkCycle: timeSec * 6.8 + i * 2.1,
        strideAmp: 0.9,
        speed: 1.55,
        state: 'walking',
        unstucking: true,
        visible: true,
        opacity: 1,
      };
    }

    // Active Farmer Birthday Celebration state (Birthday Star in party hat + cheering crewmates with confetti!)
    if (isOnBirthdayDetour(i)) {
      const bp = sim.birthdayDetour;
      const actor = bp.actors.find((a) => a.farmerIdx === i);
      if (actor.phase === 'partying') {
        const targetPt = actor.isStar
          ? bp.actors.find((a) => !a.isStar)?.spotPos || [bp.center[0], bp.center[1] + 1.5]
          : bp.center;
        const dx = targetPt[0] - actor.spotPos[0];
        const dy = targetPt[1] - actor.spotPos[1];
        const dLen = Math.hypot(dx, dy) || 1;
        const ux = dx / dLen;
        const uy = dy / dLen;
        const screenDx = 0.866 * ux - 0.5 * uy;
        const screenToward = 0.5 * ux + 0.866 * uy;
        return {
          pos: [actor.spotPos[0], actor.spotPos[1], 0],
          facing: screenDx >= -0.02 ? 1 : -1,
          backView: screenToward < -0.58,
          profileAmt: Math.max(0, Math.min(1, (Math.abs(screenDx) - 0.35) / 0.55)),
          screenHeading: Math.atan2(screenToward, screenDx),
          isBridge: false,
          walkCycle: 0,
          strideAmp: 0,
          speed: 0,
          state: actor.isStar ? 'birthday_star' : 'birthday_cheer',
          wearingPartyHat: actor.isStar,
          happyGlow: 1.0,
          visible: true,
          opacity: 1,
        };
      }
      const fwd = actor.phase === 'to_party';
      const s = sampleFishingWaypoints(actor.pts, actor.dist, fwd);
      return {
        ...s,
        walkCycle: timeSec * 6.4 + i * 2.1,
        strideAmp: 0.88,
        speed: 1.38,
        state: 'walking',
        wearingPartyHat: actor.isStar,
        visible: true,
        opacity: 1,
      };
    }

    // Active Lovers Milestone state (Wildflower Bouquet, Meadow Picnic, or Night Stargaze!)
    if (isOnLoversDetour(i)) {
      const ld = sim.loversDetour;
      const isA = ld.actorA && ld.actorA.farmerIdx === i;
      const actor = isA ? ld.actorA : ld.actorB;
      const partner = isA ? ld.actorB : ld.actorA;
      if (actor.phase === 'celebrating') {
        const dx = (partner?.spotPos?.[0] ?? actor.spotPos[0] + 1) - actor.spotPos[0];
        const dy = (partner?.spotPos?.[1] ?? actor.spotPos[1]) - actor.spotPos[1];
        const dLen = Math.hypot(dx, dy) || 1;
        const ux = dx / dLen;
        const uy = dy / dLen;
        const screenDx = 0.866 * ux - 0.5 * uy;
        const screenToward = 0.5 * ux + 0.866 * uy;
        const isPicnic = ld.mode === 'picnic';
        const isStargaze = ld.mode === 'stargaze';
        const isBouquet = ld.mode === 'bouquet';
        const isGiver = isBouquet && actor.role === 'giver';
        // Bouquet handoff: giver holds, then passes once both have settled into the moment.
        if (
          isBouquet &&
          !ld.bouquetPassed &&
          ld.actorA?.phase === 'celebrating' &&
          ld.actorB?.phase === 'celebrating' &&
          Math.min(ld.actorA.dwellTimer || 0, ld.actorB.dwellTimer || 0) >= 3.1
        ) {
          ld.bouquetPassed = true;
        }
        const dwell = actor.dwellTimer || 0;
        const passing = isBouquet && !ld.bouquetPassed && dwell >= 2.35;
        const holdingBouquet = isBouquet
          ? ld.bouquetPassed
            ? !isGiver
            : isGiver
          : false;
        // Picnic: face each other on the blanket. Stargaze: sit side-by-side in lawn chairs, hands linked, eyes on the sky.
        const facePartnerHeading = Math.atan2(screenToward, screenDx);
        return {
          pos: [actor.spotPos[0], actor.spotPos[1], 0],
          facing: isStargaze ? 1 : screenDx >= -0.02 ? 1 : -1,
          backView: isStargaze ? false : isPicnic ? screenToward < -0.42 : screenToward < -0.58,
          profileAmt: isStargaze
            ? 0.62
            : Math.max(
                0.18,
                Math.min(1, isPicnic ? 0.55 + Math.abs(screenDx) * 0.2 : (Math.abs(screenDx) - 0.35) / 0.55)
              ),
          screenHeading: isStargaze ? -Math.PI * 0.5 : facePartnerHeading,
          isBridge: false,
          walkCycle: 0,
          strideAmp: 0,
          speed: 0,
          state: isStargaze
            ? 'lovers_stargaze'
            : isPicnic
            ? 'lovers_picnic'
            : isGiver
            ? 'bouquet_give'
            : 'bouquet_receive',
          carryingBouquet: holdingBouquet,
          bouquetOffering: Boolean(passing && isGiver),
          bouquetReceiving: Boolean(passing && !isGiver),
          meadowSit: Boolean(isPicnic || isStargaze),
          stargazeRecline: false,
          holdingHands: Boolean(isStargaze),
          romanticTalk: Boolean(isPicnic),
          romanticMoment: true,
          loversLead: isA,
          socialPartnerPos: partner ? [partner.spotPos[0], partner.spotPos[1], 0] : null,
          happyGlow: 1.0,
          visible: true,
          opacity: 1,
        };
      }
      const fwd = actor.phase === 'to_lovers';
      const s = sampleFishingWaypoints(actor.pts, actor.dist, fwd);
      return {
        ...s,
        walkCycle: timeSec * 6.4 + i * 2.1,
        strideAmp: 0.88,
        speed: 1.34,
        state: 'walking',
        carryingBouquet: ld.mode === 'bouquet' && actor.role === 'giver' && fwd,
        visible: true,
        opacity: 1,
      };
    }

    // Active Cozy Campfire Gathering state (roasting s'mores, warming hands, chatting, or firelight romance!)
    if (isOnCampfireDetour(i)) {
      const cf = sim.campfireDetour;
      const actor = cf.actors.find((a) => a.farmerIdx === i);
      if (actor.phase === 'by_fire') {
        const dx = cf.firePos[0] - actor.spotPos[0];
        const dy = cf.firePos[1] - actor.spotPos[1];
        const dLen = Math.hypot(dx, dy) || 1;
        const ux = dx / dLen;
        const uy = dy / dLen;
        const screenDx = 0.866 * ux - 0.5 * uy;
        const screenToward = 0.5 * ux + 0.866 * uy;
        const isRom = actor.actState === 'campfire_romance';
        return {
          pos: [actor.spotPos[0], actor.spotPos[1], 0],
          facing: screenDx >= -0.02 ? 1 : -1,
          backView: screenToward < -0.58,
          profileAmt: Math.max(0, Math.min(1, (Math.abs(screenDx) - 0.35) / 0.55)),
          screenHeading: Math.atan2(screenToward, screenDx),
          isBridge: false,
          walkCycle: 0,
          strideAmp: 0,
          speed: 0,
          state: actor.actState,
          romanticMoment: isRom,
          happyGlow: 1.0,
          visible: true,
          opacity: 1,
        };
      }
      const fwd = actor.phase === 'to_fire';
      const s = sampleFishingWaypoints(actor.pts, actor.dist, fwd);
      return {
        ...s,
        walkCycle: timeSec * 6.2 + i * 2.1,
        strideAmp: 0.88,
        speed: 1.3,
        state: 'walking',
        visible: true,
        opacity: 1,
      };
    }

    // Active Farm Square Dance & Romantic Slow-Dance Moment state!
    if (isOnSquareDetour(i)) {
      const sd = sim.squareDetour;
      const isPartner = Boolean(sd.partner && sd.partner.farmerIdx === i);
      const extraActor = Array.isArray(sd.extras) ? sd.extras.find((ex) => ex.farmerIdx === i) : null;
      const actor = extraActor || (isPartner ? sd.partner : sd);
      if (actor.phase === 'in_square') {
        const venueCenter = sd.danceCenter || parcel.farmSquare?.center || actor.spotPos;
        const lookTarget =
          sd.partner && sd.mode === 'romance' && !extraActor
            ? (isPartner ? sd.spotPos : sd.partner.spotPos)
            : venueCenter;
        const dx = lookTarget[0] - actor.spotPos[0];
        const dy = lookTarget[1] - actor.spotPos[1];
        const dLen = Math.hypot(dx, dy) || 1;
        const ux = dx / dLen;
        const uy = dy / dLen;
        const screenDx = 0.866 * ux - 0.5 * uy;
        const screenToward = 0.5 * ux + 0.866 * uy;
        const isRomance = sd.mode === 'romance' && !extraActor;
        const venueKind = sd.venueKind || 'square';
        return {
          pos: [actor.spotPos[0], actor.spotPos[1], 0],
          facing: screenDx >= -0.02 ? 1 : -1,
          backView: screenToward < -0.58,
          profileAmt: Math.max(0, Math.min(1, (Math.abs(screenDx) - 0.35) / 0.55)),
          screenHeading: Math.atan2(screenToward, screenDx),
          isBridge: false,
          walkCycle: 0,
          strideAmp: 0,
          speed: 0,
          state: isRomance ? 'square_romance' : 'dancing',
          dancing: true,
          partyDance: Boolean(sd.partyBoost || sd.bigPartyActive),
          squarePartyMode: Boolean(sd.bigPartyActive && venueKind === 'square'),
          danceVenue: venueKind,
          meadowDance: venueKind === 'meadow' || venueKind === 'dock' || venueKind === 'barn_yard',
          romanticMoment: isRomance,
          squareSpotIdx: actor.spotIdx,
          happyGlow: 1.0,
          visible: true,
          opacity: 1,
        };
      }
      const fwd = actor.phase === 'to_square';
      const s = sampleFishingWaypoints(actor.pts, actor.dist, fwd);
      return {
        ...s,
        walkCycle: timeSec * 6.4 + i * 2.1,
        strideAmp: 0.88,
        speed: 1.32,
        state: 'walking',
        squareSpotIdx: actor.spotIdx,
        visible: true,
        opacity: 1,
      };
    }

    // Active Vineyard Wine / Greenhouse Sunleaf Crafting & Sharing state!
    if (isOnCraftShareDetour(i)) {
      const cs = sim.craftShareDetour;
      const isHost = cs.host.farmerIdx === i;
      const actor = isHost ? cs.host : cs.guest;
      if (actor.phase === 'crafting') {
        const target = cs.kind === 'wine' ? parcel.wineBarrelPos || actor.spotPos : actor.spotPos;
        const dx = target[0] - actor.spotPos[0];
        const dy = target[1] - actor.spotPos[1];
        const dLen = Math.hypot(dx, dy) || 1;
        const ux = dx / dLen;
        const uy = dy / dLen;
        const screenDx = 0.866 * ux - 0.5 * uy;
        const screenToward = 0.5 * ux + 0.866 * uy;
        return {
          pos: [actor.spotPos[0], actor.spotPos[1], 0],
          facing: screenDx >= -0.02 ? 1 : -1,
          backView: screenToward < -0.58,
          profileAmt: Math.max(0, Math.min(1, (Math.abs(screenDx) - 0.35) / 0.55)),
          screenHeading: Math.atan2(screenToward, screenDx),
          isBridge: false,
          walkCycle: 0,
          strideAmp: 0,
          speed: 0,
          state: cs.kind === 'wine' ? 'making_wine' : 'harvesting',
          harvestKind: cs.kind,
          craftKind: cs.kind,
          happyGlow: 0.85,
          visible: true,
          opacity: 1,
        };
      }
      if (actor.phase === 'sharing') {
        const otherPos = isHost ? cs.guest?.spotPos : cs.host.spotPos;
        const dx = otherPos ? otherPos[0] - actor.spotPos[0] : 0.6;
        const dy = otherPos ? otherPos[1] - actor.spotPos[1] : 0.8;
        const dLen = Math.hypot(dx, dy) || 1;
        const ux = dx / dLen;
        const uy = dy / dLen;
        const screenDx = 0.866 * ux - 0.5 * uy;
        const screenToward = 0.5 * ux + 0.866 * uy;
        return {
          pos: [actor.spotPos[0], actor.spotPos[1], 0],
          facing: screenDx >= -0.02 ? 1 : -1,
          backView: screenToward < -0.58,
          profileAmt: Math.max(0, Math.min(1, (Math.abs(screenDx) - 0.35) / 0.55)),
          screenHeading: Math.atan2(screenToward, screenDx),
          isBridge: false,
          walkCycle: 0,
          strideAmp: 0,
          speed: 0,
          state: cs.kind === 'wine' ? 'sharing_wine' : 'sharing_sunleaf',
          craftKind: cs.kind,
          happyGlow: 1.0,
          visible: true,
          opacity: 1,
        };
      }
      const fwd = actor.phase === 'to_craft' || actor.phase === 'to_share';
      const s = sampleFishingWaypoints(actor.pts, actor.dist, fwd);
      return {
        ...s,
        walkCycle: timeSec * 6.4 + i * 1.7,
        strideAmp: 0.86,
        speed: 1.28,
        state: 'walking',
        visible: true,
        opacity: 1,
      };
    }

    // Active Riverside Bench relaxation & Couple Bench Date state!
    if (isOnBenchDetour(i)) {
      const bd = sim.benchDetour;
      const isPartner = Boolean(bd.partner && bd.partner.farmerIdx === i);
      const actor = isPartner ? bd.partner : bd;
      const bothSitting = Boolean(bd.partner && bd.phase === 'sitting' && bd.partner.phase === 'sitting');
      if (actor.phase === 'sitting') {
        const mySeat = actor.seatPt || bd.bench.seatPt;
        const otherSeat = isPartner ? bd.seatPt : bd.partner?.seatPt || null;
        return {
          pos: [...mySeat],
          facing: bd.bench.facing,
          backView: bd.bench.backView,
          profileAmt: bd.bench.profileAmt,
          screenHeading: bd.bench.screenHeading,
          isBridge: false,
          onBenchDeck: true,
          benchDockPos: bd.bench.origin,
          walkCycle: 0,
          strideAmp: 0,
          speed: 0,
          state: bothSitting ? 'bench_date' : 'bench_relaxing',
          benchPhase: 'sitting',
          benchDateLead: !isPartner,
          benchPartnerPos: bothSitting && otherSeat ? [...otherSeat] : null,
          benchRelaxCycle: sim.benchRelaxCount[i] || 0,
          benchDateCompleted: !isPartner ? completedBenchDate : null,
          visible: true,
          opacity: 1,
          dwellProgress: Math.min(1, actor.sitTimer / Math.max(1, bd.sitDur)),
        };
      }
      const forward = actor.phase === 'to_bench';
      const s = sampleFishingWaypoints(actor.pts, actor.dist, forward);
      return {
        ...s,
        onBenchDeck: false,
        benchDockPos: bd.bench.origin,
        walkCycle: timeSec * 6.2 + (f.phase || 0) * 12,
        strideAmp: 0.88,
        speed: 1.28,
        state: 'walking',
        benchPhase: forward ? 'walk_to_bench' : 'walk_from_bench',
        benchRelaxCycle: sim.benchRelaxCount[i] || 0,
        benchDateCompleted: !isPartner ? completedBenchDate : null,
        visible: true,
        opacity: 1,
        dwellProgress: 0,
      };
    }

    // Active Cat / Dog petting cuddle state!
    if (sim.petCuddles[i]) {
      const c = sim.petCuddles[i];
      const frac = c.approachDist > 0.01 ? Math.max(0, Math.min(1, c.dist / c.approachDist)) : 1;
      const fx = lerp(c.originPos[0], c.standByPetPos[0], frac);
      const fy = lerp(c.originPos[1], c.standByPetPos[1], frac);
      c.currentFarmerPos = [fx, fy, 0];

      const lookTarget = c.phase === 'from_pet' ? c.originPos : c.petPos;
      const dx = lookTarget[0] - fx;
      const dy = lookTarget[1] - fy;
      const dLen = Math.hypot(dx, dy) || 1;
      const ux = dx / dLen;
      const uy = dy / dLen;
      const screenDx = 0.866 * ux - 0.5 * uy;
      const screenToward = 0.5 * ux + 0.866 * uy;
      const facing = screenDx >= -0.02 ? 1 : -1;
      const backView = screenToward < -0.58;
      const profileAmt = Math.max(0, Math.min(1, (Math.abs(screenDx) - 0.35) / 0.55));
      const screenHeading = Math.atan2(screenToward, screenDx);

      if (c.phase === 'petting') {
        return {
          pos: [fx, fy, 0],
          facing,
          backView,
          profileAmt,
          screenHeading,
          isBridge: false,
          walkCycle: 0,
          strideAmp: 0,
          speed: 0,
          state: 'petting_pet',
          pettingPetId: c.petId,
          pettingKind: c.petKind,
          pettingPos: c.petPos,
          petCuddleCycle: c.cycleId,
          visible: true,
          opacity: 1,
          dwellProgress: Math.max(0, Math.min(1, c.petTimer / Math.max(0.1, c.petDur))),
        };
      }
      return {
        pos: [fx, fy, 0],
        facing,
        backView,
        profileAmt,
        screenHeading,
        isBridge: false,
        walkCycle: timeSec * 6.0 + (f.phase || 0) * 10,
        strideAmp: 0.78,
        speed: 1.22,
        state: 'walking',
        pettingPhase: c.phase,
        pettingPetId: c.petId,
        pettingKind: c.petKind,
        petCuddleCycle: c.cycleId,
        visible: true,
        opacity: 1,
        dwellProgress: 0,
      };
    }

    const st = evaluateFarmerState(f, sim.localTimes[i], {
      houseBreakMult: getHouseBreakMult(i),
      tendInsideBarn: getTendInsideBarn(f, i, sim.localTimes[i]),
    });

    if (nextYielding[i]) {
      // Face politely toward the passing farmer or waving townsfolk!
      let facing = st.facing;
      let backView = st.backView;
      let profileAmt = st.profileAmt ?? 0.45;
      if (greetTarget[i]) {
        const dx = greetTarget[i][0] - st.pos[0];
        const dy = greetTarget[i][1] - st.pos[1];
        const dLen = Math.hypot(dx, dy) || 1;
        const ux = dx / dLen;
        const uy = dy / dLen;
        const screenDx = 0.866 * ux - 0.5 * uy;
        const screenToward = 0.5 * ux + 0.866 * uy;
        facing = screenDx >= 0 ? 1 : -1;
        backView = screenToward < -0.58;
        profileAmt = Math.max(0, Math.min(1, (Math.abs(screenDx) - 0.35) / 0.55));
      }
      return {
        ...st,
        facing,
        backView,
        profileAmt,
        strideAmp: 0,
        walkCycle: 0,
        speed: 0,
        state: 'yielding',
        waving: Boolean(waveHello[i]),
        greetingVisitor: Boolean(visitorGreetByFarmer[i]),
        ...(visitorGreetByFarmer[i] ? { visitorGreetCompleted: visitorGreetByFarmer[i] } : {}),
      };
    }
    if (completedSocial && i === completedSocial.idxA) {
      return { ...st, socialCompleted: completedSocial };
    }
    return st;
    })());
  });

  // ==================== 4. LIVE COW, CRATE & FENCE AVOIDANCE (GLITCH-FREE, WATER-SAFE, ZERO-TELEPORT) ====================
  const livestockList = parcel.fauna?.livestock || [];
  const activeObstacles = [];
  if (livestockList.length > 0) {
    const cowBarnShelter = Boolean(
      barnContext
        ? barnContext.barnShelter
        : weather === 'rain' || weather === 'storm' || weather === 'snow' || weather === 'blizzard' || nightSleep
    );
    for (let li = 0; li < livestockList.length; li++) {
      const aObj = livestockList[li];
      if (aObj.assetId !== 'cow_dairy') continue;
      const lst =
        barnContext?.states?.[li] ||
        evaluateLivestockState(aObj, parcel, timeSec, li, { barnShelter: cowBarnShelter });
      if (!lst || lst.visible === false || (lst.opacity ?? 1) <= 0.01 || lst.inBarn) continue;
      activeObstacles.push({
        id: aObj.id || `cow_${li}`,
        x: lst.pos[0],
        y: lst.pos[1],
        r: COW_CLEAR_R,
        steerR: COW_STEER_R,
        isCow: true,
      });
    }
  }
  // Solid farmyard props (slatted harvest crate beside the gate, water trough, hay bales, well, cart)
  // and raised wooden crop beds / vineyard trellises so farmers walk neatly along the grass aisles!
  const raisedBeds = [];
  for (const obj of parcel.objects || []) {
    if (!obj.position) continue;
    if (RAISED_BED_ASSET_IDS.has(obj.assetId)) {
      const h = obj.heading || 0;
      const bw = obj.width ?? (obj.assetId === 'trellis_vine' ? 4.8 : 3.5);
      const bd = obj.depth ?? (obj.assetId === 'trellis_vine' ? 0.95 : 2.2);
      raisedBeds.push({
        id: obj.id || `${obj.assetId}_${obj.position[0].toFixed(1)}`,
        cx: obj.position[0],
        cy: obj.position[1],
        cosH: Math.cos(-h),
        sinH: Math.sin(-h),
        cosP: Math.cos(h),
        sinP: Math.sin(h),
        hw: bw * 0.5 + RAISED_BED_PAD,
        hd: bd * 0.5 + RAISED_BED_PAD,
      });
      continue;
    }
    if (obj.assetId === 'dock_creek') {
      // Solid 2.12m × 0.66m riverside cedar bench OBB so passing farmers smoothly walk around it (never through!)
      const h = obj.heading || 0;
      raisedBeds.push({
        id: obj.id || 'dock_creek_bench',
        cx: obj.position[0],
        cy: obj.position[1],
        cosH: Math.cos(-h),
        sinH: Math.sin(-h),
        cosP: Math.cos(h),
        sinP: Math.sin(h),
        hw: 1.06 + 0.34,
        hd: 0.34 + 0.28,
        isBench: true,
      });
      continue;
    }
    if (obj.assetId === 'farmstand_timber' || obj.assetId === 'farmstand_wood') {
      // Solid 2.96m × 1.32m Farm Stand timber counter OBB so farmers ALWAYS walk around the stand
      // (never through the counter or canopy posts!), while leaving `frontPoint` (+1.35m) completely clear!
      const h = obj.heading || 0;
      const cosP = Math.cos(h);
      const sinP = Math.sin(h);
      // Counter + overhang spans local x ∈ [-1.48, +1.48], y ∈ [-0.62, +0.70] (center y = +0.04)
      const shiftY = 0.04;
      raisedBeds.push({
        id: obj.id || 'farmstand_counter',
        cx: obj.position[0] - shiftY * sinP,
        cy: obj.position[1] + shiftY * cosP,
        cosH: Math.cos(-h),
        sinH: Math.sin(-h),
        cosP,
        sinP,
        hw: 1.48 + 0.34,
        hd: 0.66 + 0.30,
        isStand: true,
      });
      continue;
    }
    const pr = SOLID_PROP_RADII[obj.assetId];
    if (pr) {
      const isTree = obj.assetId?.startsWith('tree_');
      let effR = isTree ? pr * Math.max(0.85, Math.min(1.25, obj.scale ?? 1)) : pr;
      // Harvest crate by the gate: shrink so the gate throat stays walkable
      if (obj.assetId === 'crate_apples') {
        const gate = (parcel.objects || []).find(
          (o) => (o.assetId === 'gate_orchard' || o.assetId === 'gate_timber') && o.position
        );
        if (gate?.position) {
          const dGate = Math.hypot(obj.position[0] - gate.position[0], obj.position[1] - gate.position[1]);
          if (dGate < 5.2) effR *= 0.48;
        }
      }
      activeObstacles.push({
        id: obj.id || `${obj.assetId}_${obj.position[0].toFixed(1)}`,
        x: obj.position[0],
        y: obj.position[1],
        r: effR,
        steerR: effR + (isTree ? 0.92 : 0.85),
        isCow: false,
        isTree,
      });
      continue;
    }
    const br = SOLID_BUILDING_RADII[obj.assetId];
    if (br && obj.position) {
      // Soft circular hull so walkers anticipate cottages / greenhouse / barn instead of wedging in
      activeObstacles.push({
        id: obj.id || `bld_${obj.assetId}_${obj.position[0].toFixed(1)}`,
        x: obj.position[0],
        y: obj.position[1],
        r: br * 0.72,
        steerR: br * 0.72 + 1.35,
        isCow: false,
        isBuilding: true,
      });
    }
  }
  // Active visitor picnics on open grass: farmers steer cleanly around them (never walk through!)
  if (Array.isArray(options.activePicnics) && options.activePicnics.length > 0) {
    for (const pic of options.activePicnics) {
      if (!pic || !pic.pos) continue;
      activeObstacles.push({
        id: pic.id || `picnic_${pic.pos[0].toFixed(1)}_${pic.pos[1].toFixed(1)}`,
        x: pic.pos[0],
        y: pic.pos[1],
        r: pic.r ?? 1.8,
        steerR: pic.steerR ?? 2.8,
        isCow: false,
      });
    }
  }
  // Pond water body (BOTH meadow-pond AND creek-basin!): solid obstacle using exact pond ellipse
  // so walking farmers ALWAYS curve around the shoreline (never walk across open water!)
  const meadowPond = parcel.pond && parcel.pond.center ? parcel.pond : null;
  const pushOutOfMeadowPond = (px, py, pad = 0.42) => {
    if (!meadowPond) return { x: px, y: py, moved: false };
    const cx = meadowPond.center[0];
    const cy = meadowPond.center[1];
    const ang = -(meadowPond.angle || 0);
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const dx = px - cx;
    const dy = py - cy;
    const lx = dx * c - dy * s;
    const ly = dx * s + dy * c;
    const rx = (meadowPond.rx || 3.8) * 1.14 + pad;
    const ry = (meadowPond.ry || 3.0) * 1.14 + pad;
    const q = (lx * lx) / (rx * rx) + (ly * ly) / (ry * ry);
    if (q >= 1.0) return { x: px, y: py, moved: false };
    const scaleOut = q > 1e-6 ? 1.015 / Math.sqrt(q) : 1.015;
    const nlx = q > 1e-6 ? lx * scaleOut : rx;
    const nly = q > 1e-6 ? ly * scaleOut : 0;
    const cp = Math.cos(meadowPond.angle || 0);
    const sp = Math.sin(meadowPond.angle || 0);
    return {
      x: cx + nlx * cp - nly * sp,
      y: cy + nlx * sp + nly * cp,
      moved: true,
    };
  };
  const pushOutOfCreek = (px, py, pad = 0.36, refX = px, refY = py) => {
    if (!parcel.creek || !isPointInWater(parcel.creek, [px, py], pad)) return { x: px, y: py, moved: false };
    const sgn = creekSideOf(parcel.creek, [refX, refY]) >= 0 ? 1 : -1;
    const out = pushPointOffWater(parcel, [px, py, 0, 0], sgn, pad);
    return { x: out[0], y: out[1], moved: true };
  };
  // Steer around EVERY pond (meadow + creek-basin) — partial meadow-only handling let farmers clip then jump
  if (meadowPond?.center) {
    const minAxisR = Math.min(meadowPond.rx || 3.8, meadowPond.ry || 3.0) * 1.12 + 0.35;
    activeObstacles.push({
      id: 'meadow_pond_water',
      x: meadowPond.center[0],
      y: meadowPond.center[1],
      r: minAxisR,
      steerR: Math.max(meadowPond.rx || 3.8, meadowPond.ry || 3.0) * 1.15 + 1.25,
      isCow: false,
      isPond: true,
    });
  }

  const inAnyRaisedBed = (px, py, extraPad = 0, skipBench = false) => {
    for (const b of raisedBeds) {
      if (skipBench && b.isBench) continue;
      const dx = px - b.cx;
      const dy = py - b.cy;
      const u = dx * b.cosH - dy * b.sinH;
      const v = dx * b.sinH + dy * b.cosH;
      if (Math.abs(u) < b.hw + extraPad && Math.abs(v) < b.hd + extraPad) return true;
    }
    return false;
  };

  // Solid dry-stone walls & split-rail fences so farmers NEVER clip through enclosure walls or corners!
  const encInfo = getPrimaryEnclosureInfo(parcel);
  const solidWalls = encInfo?.wallSegments || [];
  const inAnySolidWall = (px, py, extraPad = 0) =>
    encInfo ? encInfo.pointHitsWall(px, py, extraPad) : false;

  const anyPoopAvoid = farmerPoopAvoids.some((list) => list.length > 0);
  const anyCowLag = sim.cowLag.some((l) => l > 0.002);
  if (
    activeObstacles.length === 0 &&
    raisedBeds.length === 0 &&
    solidWalls.length === 0 &&
    !anyPoopAvoid &&
    !anyCowLag &&
    !meadowPond?.center &&
    !parcel.creek
  ) {
    for (let i = 0; i < rawStates.length; i++) {
      const s = rawStates[i];
      sim.actualPos[i] = s && s.visible && (s.opacity ?? 1) > 0.05 && s.pos ? [s.pos[0], s.pos[1]] : null;
      sim.cowLag[i] = 0;
    }
    return rawStates.map((s, i) => {
      const stamped = stampMood(s, i);
      return stamped && sim.poopDodgeToast?.[i] ? { ...stamped, poopDodged: true } : stamped;
    });
  }

  const halfW = (parcel.width || 64) * 0.5 - 1.2;
  const halfH = (parcel.height || 42) * 0.5 - 1.2;
  const solidBuildings = (parcel.objects || []).filter((o) => SOLID_COW_AVOID_BUILDINGS.has(o.assetId));
  const fencedAreas = (parcel.farmAreas || []).filter(
    (fa) => fa && fa.role === 'primary' && fa.center && fa.w && fa.d && fa.accessPoint
  );
  const inAreaLocal = (fa, px, py, inset = 0) => {
    const dx = px - fa.center[0];
    const dy = py - fa.center[1];
    const ch = Math.cos(-(fa.heading || 0));
    const sh = Math.sin(-(fa.heading || 0));
    const u = dx * ch - dy * sh;
    const v = dx * sh + dy * ch;
    return Math.abs(u) <= fa.w * 0.5 - inset && Math.abs(v) <= fa.d * 0.5 - inset;
  };

  return rawStates.map((st, i) => {
    const skipAvoid =
      !st ||
      !st.visible ||
      (st.opacity ?? 1) <= 0.05 ||
      st.isBridge ||
      st.state === 'indoors' ||
      st.state === 'sleeping' ||
      st.state === 'inside_barn' ||
      st.state === 'skating' ||
      st.state === 'bench_relaxing' ||
      st.state === 'bench_date' ||
      st.state === 'fishing' ||
      st.state === 'ice_drilling' ||
      st.state === 'ice_fishing' ||
      st.state === 'calling_out_burglar' ||
      st.state === 'fleeing_burglar' ||
      Boolean(st.burglarPhase) ||
      Boolean(st.onFrozenIce) ||
      Boolean(st.unstucking);

    if (skipAvoid) {
      if (!st || !st.visible || (st.opacity ?? 1) <= 0.05) {
        sim.actualPos[i] = null;
        sim.cowLag[i] = 0;
        return stampMood(st, i);
      }
      // Soft-catch for fishing/bench/unstuck so recovery never snaps meters across the map
      if (
        st.pos &&
        sim.actualPos[i] &&
        (st.state === 'fishing' || st.state === 'bench_relaxing' || st.state === 'bench_date' || st.unstucking)
      ) {
        const dx = st.pos[0] - sim.actualPos[i][0];
        const dy = st.pos[1] - sim.actualPos[i][1];
        const dist = Math.hypot(dx, dy);
        const maxStep = st.unstucking ? Math.max(0.22, dt * 1.85) : Math.max(0.28, dt * 2.2);
        // Unstuck always eases in; fishing/bench soft-catch only for nearby gaps (far snaps are rare)
        if (dist > maxStep && (st.unstucking || dist < 6.5)) {
          const nx = sim.actualPos[i][0] + (dx / dist) * maxStep;
          const ny = sim.actualPos[i][1] + (dy / dist) * maxStep;
          sim.actualPos[i] = [nx, ny];
          sim.cowLag[i] = 0;
          return stampMood({ ...st, pos: [nx, ny, st.pos[2] || 0] }, i);
        }
      }
      if (st.pos) {
        sim.actualPos[i] = [st.pos[0], st.pos[1]];
        sim.cowLag[i] = 0;
      }
      return stampMood(st, i);
    }

    const nomX = st.pos[0];
    const nomY = st.pos[1];
    const skipBenchOBB = Boolean(st.benchDockPos);
    const nomAreaFlags = fencedAreas.map((fa) => ({
      fa,
      nomIn: inAreaLocal(fa, nomX, nomY, 0),
      nearGate: Math.hypot(nomX - fa.accessPoint[0], nomY - fa.accessPoint[1]) < 2.45,
    }));

    const isSafePt = (px, py) => {
      if (Math.abs(px) > halfW || Math.abs(py) > halfH) return false;
      if (parcel.creek && isPointInWater(parcel.creek, [px, py], 0.34)) return false;
      if (parcel.pond?.center && isPointInPond(parcel.pond, [px, py], 0.38)) {
        return false;
      }
      if (raisedBeds.length > 0 && inAnyRaisedBed(px, py, -0.02, skipBenchOBB)) {
        return false;
      }
      if (solidWalls.length > 0 && inAnySolidWall(px, py, -0.04)) {
        return false;
      }
      for (const bld of solidBuildings) {
        const baseR = (SOLID_BUILDING_RADII[bld.assetId] || 2.6) * 0.55;
        const dNom = Math.hypot(nomX - bld.position[0], nomY - bld.position[1]);
        // Keep a firm hull even when the chore target sits near the building
        const minR = Math.max(baseR, Math.min(baseR + 0.85, Math.max(0.85, dNom - 0.05)));
        if (Math.hypot(px - bld.position[0], py - bld.position[1]) < minR) return false;
      }
      // Respect fenced paddock & stone wall boundaries so cow avoidance NEVER pushes a farmer through a fence!
      for (const { fa, nomIn, nearGate } of nomAreaFlags) {
        const ptNearGate =
          Math.hypot(px - fa.accessPoint[0], py - fa.accessPoint[1]) < 1.85 ||
          (encInfo?.inGateCorridor && encInfo.inGateCorridor(px, py));
        if (ptNearGate) continue;
        if (!nearGate) {
          const ptIn = inAreaLocal(fa, px, py, nomIn ? 0.38 : -0.25);
          if (nomIn && !ptIn) return false;
          if (!nomIn && ptIn) return false;
        }
      }
      return true;
    };

    const farmerObs =
      farmerPoopAvoids[i].length > 0 ? [...activeObstacles, ...farmerPoopAvoids[i]] : activeObstacles;

    const minOtherObsMargin = (px, py, skipId) => {
      let best = Infinity;
      for (const oc of farmerObs) {
        if (oc.id === skipId) continue;
        const margin = Math.hypot(px - oc.x, py - oc.y) - oc.r;
        if (margin < best) best = margin;
      }
      return best;
    };

    const sideMap = sim.cowSideChoice[i];
    for (const c of farmerObs) {
      if (Math.hypot(nomX - c.x, nomY - c.y) > c.steerR + 1.2) {
        sideMap.delete(c.id);
      }
    }

    const getCommittedSide = (c, refX, refY, dirX, dirY) => {
      if (sideMap.has(c.id)) return sideMap.get(c.id);
      const lx = -dirY;
      const ly = dirX;
      const relX = refX - c.x;
      const relY = refY - c.y;
      const curLat = relX * lx + relY * ly;
      const probeR = c.r + 0.25;
      const pL = [c.x + lx * probeR, c.y + ly * probeR];
      const pR = [c.x - lx * probeR, c.y - ly * probeR];
      const safeL = isSafePt(pL[0], pL[1]);
      const safeR = isSafePt(pR[0], pR[1]);
      let side = curLat >= 0 ? 1 : -1;
      if (safeL && !safeR) {
        side = 1;
      } else if (safeR && !safeL) {
        side = -1;
      } else {
        const clrL = minOtherObsMargin(pL[0], pL[1], c.id);
        const clrR = minOtherObsMargin(pR[0], pR[1], c.id);
        if (clrL < 0 && clrR >= 0) side = -1;
        else if (clrR < 0 && clrL >= 0) side = 1;
      }
      sideMap.set(c.id, side);
      return side;
    };

    // Helper: push a point cleanly out of any raised farm bed onto the grass aisle right beside its wooden frame,
    // with smooth tangential aisle-sliding when walking so farmers gracefully round bed corners instead of stalling!
    const pushOutOfRaisedBeds = (px, py, allowBedUnsafe = false, slideGoal = null) => {
      let x = px;
      let y = py;
      let moved = false;
      for (let iter = 0; iter < 4; iter++) {
        let hit = false;
        for (const b of raisedBeds) {
          if (skipBenchOBB && b.isBench) continue;
          const dx = x - b.cx;
          const dy = y - b.cy;
          const u = dx * b.cosH - dy * b.sinH;
          const v = dx * b.sinH + dy * b.cosH;
          if (Math.abs(u) < b.hw && Math.abs(v) < b.hd) {
            hit = true;
            moved = true;
            const penU = b.hw + 0.02 - Math.abs(u);
            const penV = b.hd + 0.02 - Math.abs(v);
            const signU = u >= 0 ? 1 : -1;
            const signV = v >= 0 ? 1 : -1;
            // When walking into a bed face, slide smoothly along the grass aisle toward the closer end!
            let slideU = u;
            let slideV = v;
            if (slideGoal) {
              const gdx = slideGoal.x - b.cx;
              const gdy = slideGoal.y - b.cy;
              const gu = gdx * b.cosH - gdy * b.sinH;
              const gv = gdx * b.sinH + gdy * b.cosH;
              const sStep = slideGoal.step;
              const obbKeyU = `obb_u_${b.id}`;
              const obbKeyV = `obb_v_${b.id}`;
              if (penV <= penU) {
                // Hit long edge: commit to ONE open corner direction until cleared so farmers NEVER oscillate
                // in the middle of the back wall of the Farm Stand or a raised bed!
                let uDir = sideMap.get(obbKeyU);
                if (!uDir) {
                  const distPosEnd = (b.hw - u) + Math.abs(gu - b.hw);
                  const distNegEnd = (b.hw + u) + Math.abs(gu + b.hw);
                  uDir = distPosEnd <= distNegEnd ? 1 : -1;
                  sideMap.set(obbKeyU, uDir);
                }
                slideU = u + uDir * sStep;
              } else {
                // Hit short end: commit to ONE side direction until cleared
                let vDir = sideMap.get(obbKeyV);
                if (!vDir) {
                  const distPosSide = (b.hd - v) + Math.abs(gv - b.hd);
                  const distNegSide = (b.hd + v) + Math.abs(gv + b.hd);
                  vDir = distPosSide <= distNegSide ? 1 : -1;
                  sideMap.set(obbKeyV, vDir);
                }
                slideV = v + vDir * sStep;
              }
            }
            // Candidate exits on all 4 aisle edges sorted by shortest push distance
            const cands =
              penU <= penV
                ? [
                    [signU * (b.hw + 0.02), slideV],
                    [signU * (b.hw + 0.02), v],
                    [slideU, signV * (b.hd + 0.02)],
                    [u, signV * (b.hd + 0.02)],
                    [-signU * (b.hw + 0.02), v],
                    [u, -signV * (b.hd + 0.02)],
                  ]
                : [
                    [slideU, signV * (b.hd + 0.02)],
                    [u, signV * (b.hd + 0.02)],
                    [signU * (b.hw + 0.02), slideV],
                    [signU * (b.hw + 0.02), v],
                    [u, -signV * (b.hd + 0.02)],
                    [-signU * (b.hw + 0.02), v],
                  ];
            let chosen = null;
            for (const [cu, cv] of cands) {
              const wx = b.cx + cu * b.cosP - cv * b.sinP;
              const wy = b.cy + cu * b.sinP + cv * b.cosP;
              if (isSafePt(wx, wy) && !inAnyRaisedBed(wx, wy, -0.01, skipBenchOBB)) {
                chosen = [wx, wy];
                break;
              }
            }
            if (!chosen && allowBedUnsafe) {
              const [cu, cv] = cands[0];
              chosen = [b.cx + cu * b.cosP - cv * b.sinP, b.cy + cu * b.sinP + cv * b.cosP];
            }
            if (chosen) {
              x = chosen[0];
              y = chosen[1];
            }
          }
        }
        if (!hit) break;
      }
      return { x, y, moved };
    };

    // Helper: project a point strictly outside every active cow, solid prop & raised bed onto safe dry ground
    const projectPointClear = (px, py) => {
      let x = px;
      let y = py;
      for (let iter = 0; iter < 5; iter++) {
        let hit = false;
        if (raisedBeds.length > 0) {
          const rb = pushOutOfRaisedBeds(x, y, true);
          if (rb.moved) {
            x = rb.x;
            y = rb.y;
            hit = true;
          }
        }
        if (meadowPond) {
          const mp = pushOutOfMeadowPond(x, y, 0.38);
          if (mp.moved) {
            x = mp.x;
            y = mp.y;
            hit = true;
          }
        }
        for (const c of farmerObs) {
          const dx = x - c.x;
          const dy = y - c.y;
          const d = Math.hypot(dx, dy);
          if (d < c.r) {
            hit = true;
            const ang0 = d > 0.05 ? Math.atan2(dy, dx) : 0;
            const rOut = c.r + 0.02;
            const cx = c.x + Math.cos(ang0) * rOut;
            const cy = c.y + Math.sin(ang0) * rOut;
            if (isSafePt(cx, cy) && minOtherObsMargin(cx, cy, c.id) >= -0.04) {
              x = cx;
              y = cy;
            } else {
              let bestPt = null;
              let bestScore = -Infinity;
              for (let k = 0; k < 20; k++) {
                const ang = ang0 + (k * Math.PI * 2) / 20;
                const qx = c.x + Math.cos(ang) * rOut;
                const qy = c.y + Math.sin(ang) * rOut;
                if (!isSafePt(qx, qy)) continue;
                const otherM = Math.min(2.0, minOtherObsMargin(qx, qy, c.id));
                const shiftD = Math.hypot(qx - x, qy - y);
                const score = (otherM >= 0 ? 12 : otherM * 6) - shiftD;
                if (score > bestScore) {
                  bestScore = score;
                  bestPt = [qx, qy];
                }
              }
              if (bestPt) {
                x = bestPt[0];
                y = bestPt[1];
              } else {
                x = cx;
                y = cy;
              }
            }
          }
        }
        if (!hit) break;
      }
      return [x, y];
    };

    // Frame 0 / fresh spawn: start immediately on the nearest cow- & crate-clear dry point
    if (!sim.actualPos[i]) {
      const initPt = projectPointClear(nomX, nomY);
      sim.actualPos[i] = initPt;
      sim.cowLag[i] = Math.hypot(initPt[0] - nomX, initPt[1] - nomY);
      if (sim.cowLag[i] < 1e-4) return st;
      return { ...st, pos: [initPt[0], initPt[1], st.pos[2] || 0] };
    }

    // Zero-dt idempotency when evaluated multiple times on the same animation frame
    // (preserves catch-up walking legs, strideAmp & facing computed by the live dt pass!)
    if (dt <= 1e-6) {
      const ap = sim.actualPos[i];
      const vp = sim.lastVisualPatch?.[i] || null;
      if (Math.hypot(ap[0] - nomX, ap[1] - nomY) < 1e-4 && !vp) return st;
      return vp
        ? { ...st, ...vp, pos: [ap[0], ap[1], st.pos[2] || 0] }
        : { ...st, pos: [ap[0], ap[1], st.pos[2] || 0] };
    }

    const prevX = sim.actualPos[i][0];
    const prevY = sim.actualPos[i][1];
    const isStationaryWork = st.state !== 'walking' && (st.speed || 0) <= 0.05;

    // Glitch-free harvesting/tending: if a cow wanders over a stationary farmer's nominal work spot
    // while the farmer is ALREADY standing clear of every cow & prop, stand calmly still and keep working
    // instead of pulling into the cow and bouncing back out!
    let nomBlockedByCow = false;
    let nomBlockedByAny = false;
    let prevClearOfAll = true;
    for (const c of farmerObs) {
      if (Math.hypot(nomX - c.x, nomY - c.y) < c.r + 0.25) {
        nomBlockedByAny = true;
        if (c.isCow) nomBlockedByCow = true;
      }
      if (Math.hypot(prevX - c.x, prevY - c.y) < c.r) {
        prevClearOfAll = false;
      }
    }
    if (raisedBeds.length > 0) {
      if (inAnyRaisedBed(nomX, nomY, 0.08, skipBenchOBB)) nomBlockedByAny = true;
      if (inAnyRaisedBed(prevX, prevY, -0.02, skipBenchOBB)) prevClearOfAll = false;
    }
    if (meadowPond) {
      if (isPointInPond(meadowPond, [nomX, nomY], 0.38)) nomBlockedByAny = true;
      if (isPointInPond(meadowPond, [prevX, prevY], 0.05)) prevClearOfAll = false;
    }
    if (isStationaryWork && nomBlockedByAny && prevClearOfAll && Math.hypot(prevX - nomX, prevY - nomY) < 3.4) {
      sim.cowLag[i] = 0; // Don't freeze the harvest dwell timer — let them calmly finish harvesting!
      return { ...st, pos: [prevX, prevY, st.pos[2] || 0] };
    }

    // Compute clean effective goal (if nominal lies inside an obstacle, aim for its safe rim instead of fighting Step 3)
    let goalX = nomX;
    let goalY = nomY;
    if (nomBlockedByAny) {
      const safeG = projectPointClear(nomX, nomY);
      goalX = safeG[0];
      goalY = safeG[1];
    }

    // Step 1: Advance smoothly from actual previous position toward goal
    const toX = goalX - prevX;
    const toY = goalY - prevY;
    const toLen = Math.hypot(toX, toY);
    let dirX = toLen > 0.02 ? toX / toLen : 1;
    let dirY = toLen > 0.02 ? toY / toLen : 0;
    if (toLen <= 0.02 && ahead[i] && cur[i]) {
      const adx = ahead[i].pos[0] - cur[i].pos[0];
      const ady = ahead[i].pos[1] - cur[i].pos[1];
      const al = Math.hypot(adx, ady);
      if (al > 0.04) {
        dirX = adx / al;
        dirY = ady / al;
      }
    }

    const baseSpd = Math.max(1.95, (st.speed || 1.15) * 1.75);
    const stepBudget = Math.min(0.32, baseSpd * dt);
    let candX = toLen <= stepBudget ? goalX : prevX + dirX * stepBudget;
    let candY = toLen <= stepBudget ? goalY : prevY + dirY * stepBudget;

    // Step 2: Early tangential anticipation when walking toward a cow, crate, or spotted poop ahead along our lane
    if (!isStationaryWork && toLen > 0.04) {
      for (const c of farmerObs) {
        const rx = prevX - c.x;
        const ry = prevY - c.y;
        const dPrev = Math.hypot(rx, ry);
        if (dPrev >= c.r && dPrev < c.steerR) {
          const toObsX = c.x - prevX;
          const toObsY = c.y - prevY;
          const fwd = toObsX * dirX + toObsY * dirY;
          const lat = Math.abs(toObsX * -dirY + toObsY * dirX);
          if (fwd > 0.1 && lat < c.r + 0.3) {
            const side = getCommittedSide(c, prevX, prevY, dirX, dirY);
            const w = (c.steerR - dPrev) / Math.max(0.1, c.steerR - c.r);
            const nudge = w * stepBudget * 0.78;
            const nx = candX + side * -dirY * nudge;
            const ny = candY + side * dirX * nudge;
            if (isSafePt(nx, ny)) {
              candX = nx;
              candY = ny;
            }
          }
        }
      }
    }

    // Soften tree trunks that sit flush against enclosure walls so farmers can slip out of
    // wall–tree pinches (e.g. HAZEL-70 pine on the east wall) instead of deadlocking forever.
    const treeRadiusScaleAt = (px, py, c) => {
      if (!c.isTree || solidWalls.length === 0) return 1;
      if (!inAnySolidWall(px, py, 1.15) && !inAnySolidWall(c.x, c.y, 1.35)) return 1;
      return 0.62;
    };

    // Step 3: Perimeter Circle-Slide & Multi-Obstacle Pinch Escape — slides cleanly AROUND every cow, crate & spotted poop!
    let obsPushed = false;
    for (let iter = 0; iter < 5; iter++) {
      const overlapping = [];
      for (const c of farmerObs) {
        const dx = candX - c.x;
        const dy = candY - c.y;
        const d = Math.hypot(dx, dy);
        const effR = c.r * treeRadiusScaleAt(candX, candY, c);
        if (d < effR) overlapping.push({ c, dx, dy, d, effR });
      }
      if (overlapping.length === 0) break;
      obsPushed = true;

      if (overlapping.length >= 2) {
        let sumX = 0;
        let sumY = 0;
        let maxPen = 0;
        for (const ov of overlapping) {
          const pen = ov.effR + 0.03 - ov.d;
          if (pen > maxPen) maxPen = pen;
          if (ov.d > 0.04) {
            sumX += (ov.dx / ov.d) * pen;
            sumY += (ov.dy / ov.d) * pen;
          }
        }
        let sLen = Math.hypot(sumX, sumY);
        if (sLen < 0.02) {
          const ax = overlapping[1].c.x - overlapping[0].c.x;
          const ay = overlapping[1].c.y - overlapping[0].c.y;
          const al = Math.hypot(ax, ay) || 1;
          const p1x = -ay / al;
          const p1y = ax / al;
          const sign = p1x * dirX + p1y * dirY >= 0 ? 1 : -1;
          sumX = p1x * sign;
          sumY = p1y * sign;
          sLen = 1;
        }
        const pushStep = Math.min(0.42, Math.max(maxPen, 0.22));
        const exX = candX + (sumX / sLen) * pushStep;
        const exY = candY + (sumY / sLen) * pushStep;
        if (isSafePt(exX, exY)) {
          candX = exX;
          candY = exY;
          continue;
        }
      }

      for (const ov of overlapping) {
        const { c, effR } = ov;
        const dx = candX - c.x;
        const dy = candY - c.y;
        const d = Math.hypot(dx, dy);
        if (d < effR) {
          const rOut = effR + 0.02;
          let radX = dx;
          let radY = dy;
          let radLen = d;
          if (radLen < 0.08) {
            radX = prevX - c.x;
            radY = prevY - c.y;
            radLen = Math.hypot(radX, radY);
          }
          if (radLen < 0.08) {
            radX = -dirY;
            radY = dirX;
            radLen = 1;
          }
          radX /= radLen;
          radY /= radLen;

          const goalIntoObs = !isStationaryWork && toLen > 0.08 && dirX * radX + dirY * radY < 0.35;
          let outX = c.x + radX * rOut;
          let outY = c.y + radY * rOut;

          if (goalIntoObs) {
            let side = getCommittedSide(c, prevX, prevY, dirX, dirY);
            const t1x = -radY;
            const t1y = radX;
            const t2x = radY;
            const t2y = -radX;
            const sideVecX = side * -dirY;
            const sideVecY = side * dirX;
            const dot1 = t1x * (dirX + sideVecX * 0.45) + t1y * (dirY + sideVecY * 0.45);
            const dot2 = t2x * (dirX + sideVecX * 0.45) + t2y * (dirY + sideVecY * 0.45);
            const tanX = dot1 >= dot2 ? t1x : t2x;
            const tanY = dot1 >= dot2 ? t1y : t2y;

            const slideArc = Math.min(stepBudget * 0.95, 0.24);
            let sx = outX + tanX * slideArc;
            let sy = outY + tanY * slideArc;
            const sdx = sx - c.x;
            const sdy = sy - c.y;
            const sd = Math.hypot(sdx, sdy) || 1;
            sx = c.x + (sdx / sd) * rOut;
            sy = c.y + (sdy / sd) * rOut;

            if (isSafePt(sx, sy) && minOtherObsMargin(sx, sy, c.id) >= -0.08) {
              outX = sx;
              outY = sy;
            } else {
              side = -side;
              sideMap.set(c.id, side);
              const fx2 = outX - tanX * slideArc;
              const fy2 = outY - tanY * slideArc;
              const fdx = fx2 - c.x;
              const fdy = fy2 - c.y;
              const fd = Math.hypot(fdx, fdy) || 1;
              const altX = c.x + (fdx / fd) * rOut;
              const altY = c.y + (fdy / fd) * rOut;
              if (isSafePt(altX, altY)) {
                outX = altX;
                outY = altY;
              }
            }
          }

          if (!isSafePt(outX, outY)) {
            const ang0 = Math.atan2(outY - c.y, outX - c.x);
            let bestPt = null;
            let bestScore = -Infinity;
            for (let k = 0; k < 20; k++) {
              const ang = ang0 + (k * Math.PI * 2) / 20;
              const qx = c.x + Math.cos(ang) * rOut;
              const qy = c.y + Math.sin(ang) * rOut;
              if (!isSafePt(qx, qy)) continue;
              const otherM = Math.min(2.0, minOtherObsMargin(qx, qy, c.id));
              const shiftD = Math.hypot(qx - prevX, qy - prevY);
              const score = (otherM >= 0 ? 12 : otherM * 6) - shiftD;
              if (score > bestScore) {
                bestScore = score;
                bestPt = [qx, qy];
              }
            }
            if (bestPt) {
              outX = bestPt[0];
              outY = bestPt[1];
            }
          }

          candX = outX;
          candY = outY;
        }
      }
    }

    // Step 3b: Raised Farm Bed & Farm Stand OBB Slide — keeps farmers strictly on the grass aisles
    // and smoothly slides around corners even when catching up to a stationary work spot (e.g. Stand drop-off)!
    let bedPushed = false;
    if (raisedBeds.length > 0) {
      // Clear committed OBB corner direction once the farmer has cleanly rounded & passed the obstacle!
      for (const b of raisedBeds) {
        const bdx = prevX - b.cx;
        const bdy = prevY - b.cy;
        const bu = Math.abs(bdx * b.cosH - bdy * b.sinH);
        const bv = Math.abs(bdx * b.sinH + bdy * b.cosH);
        if (bu > b.hw + 0.45 || bv > b.hd + 0.45) {
          sideMap.delete(`obb_u_${b.id}`);
          sideMap.delete(`obb_v_${b.id}`);
        }
      }
      const slideGoal =
        !isStationaryWork || toLen > 0.22
          ? { x: goalX, y: goalY, step: Math.min(stepBudget * 1.15, 0.28) }
          : null;
      const rb = pushOutOfRaisedBeds(candX, candY, true, slideGoal);
      if (rb.moved) {
        candX = rb.x;
        candY = rb.y;
        obsPushed = true;
        bedPushed = true;
      }
    }

    // Step 3b-pond: Pond & Creek Shoreline Slide — non-bridge walking farmers NEVER step into ponds or rivers!
    if (meadowPond && !st.isBridge && !st.onFrozenIce && st.state !== 'skating' && st.state !== 'ice_fishing') {
      const mp = pushOutOfMeadowPond(candX, candY, 0.34);
      if (mp.moved) {
        candX = mp.x;
        candY = mp.y;
        obsPushed = true;
        bedPushed = true;
      }
    }
    if (parcel.creek && !st.isBridge && !st.onFrozenIce) {
      const cp = pushOutOfCreek(candX, candY, 0.34, prevX, prevY);
      if (cp.moved) {
        candX = cp.x;
        candY = cp.y;
        obsPushed = true;
        bedPushed = true;
      }
    }

    // Step 3c: Hard Stone-Wall & Timber-Fence OBB Slide — farmers NEVER walk or clip through walls!
    // When walking into a face, also slide along the perimeter toward the nearer open end / goal
    // so they round corners instead of vibrating / glitching along the same wall hitbox.
    // Skip while inside the carved gate corridor so walkers aren't shoved into the corner posts.
    if (solidWalls.length > 0 && !(encInfo?.inGateCorridor && encInfo.inGateCorridor(candX, candY))) {
      for (const w of solidWalls) {
        const pdx0 = prevX - w.cx;
        const pdy0 = prevY - w.cy;
        const pu0 = Math.abs(pdx0 * w.cosH - pdy0 * w.sinH);
        const pv0 = Math.abs(pdx0 * w.sinH + pdy0 * w.cosH);
        if (pu0 > w.hw + 0.55 || pv0 > w.hd + 0.55) {
          sideMap.delete(`wall_u_${w.id}`);
          sideMap.delete(`wall_v_${w.id}`);
        }
      }
      for (let iter = 0; iter < 4; iter++) {
        let hitWall = false;
        for (const w of solidWalls) {
          const dx = candX - w.cx;
          const dy = candY - w.cy;
          const u = dx * w.cosH - dy * w.sinH;
          const v = dx * w.sinH + dy * w.cosH;
          if (Math.abs(u) < w.hw && Math.abs(v) < w.hd) {
            hitWall = true;
            obsPushed = true;
            bedPushed = true;
            // Always push out onto the SAME side as prevPos so a farmer can NEVER cross through a wall!
            const pdx = prevX - w.cx;
            const pdy = prevY - w.cy;
            const pu = pdx * w.cosH - pdy * w.sinH;
            const pv = pdx * w.sinH + pdy * w.cosH;
            const penU = w.hw + 0.04 - Math.abs(u);
            const penV = w.hd + 0.04 - Math.abs(v);
            const gdx = goalX - w.cx;
            const gdy = goalY - w.cy;
            const gu = gdx * w.cosH - gdy * w.sinH;
            const gv = gdx * w.sinH + gdy * w.cosH;
            const sStep = Math.min(stepBudget * 1.2, 0.3);
            let slideU = u;
            let slideV = v;
            if (!isStationaryWork && toLen > 0.12) {
              if (penV <= penU) {
                // Hit long face: commit to one end-direction until cleared
                let uDir = sideMap.get(`wall_u_${w.id}`);
                if (!uDir) {
                  const distPosEnd = w.hw - u + Math.abs(gu - w.hw);
                  const distNegEnd = w.hw + u + Math.abs(gu + w.hw);
                  uDir = distPosEnd <= distNegEnd ? 1 : -1;
                  sideMap.set(`wall_u_${w.id}`, uDir);
                }
                slideU = u + uDir * sStep;
              } else {
                let vDir = sideMap.get(`wall_v_${w.id}`);
                if (!vDir) {
                  const distPosSide = w.hd - v + Math.abs(gv - w.hd);
                  const distNegSide = w.hd + v + Math.abs(gv + w.hd);
                  vDir = distPosSide <= distNegSide ? 1 : -1;
                  sideMap.set(`wall_v_${w.id}`, vDir);
                }
                slideV = v + vDir * sStep;
              }
            }
            let outU = u;
            let outV = v;
            if (penV <= penU) {
              const sV = Math.abs(pv) > 0.05 ? (pv >= 0 ? 1 : -1) : v >= 0 ? 1 : -1;
              outV = sV * (w.hd + 0.04);
              outU = slideU;
            } else {
              const sU = Math.abs(pu) > 0.05 ? (pu >= 0 ? 1 : -1) : u >= 0 ? 1 : -1;
              outU = sU * (w.hw + 0.04);
              outV = slideV;
            }
            // Prefer the slid exit if it stays clear of other walls; else fall back to pure push-out
            const slidX = w.cx + outU * w.cosP - outV * w.sinP;
            const slidY = w.cy + outU * w.sinP + outV * w.cosP;
            if (!inAnySolidWall(slidX, slidY, -0.01)) {
              candX = slidX;
              candY = slidY;
            } else {
              const pureU =
                penV <= penU
                  ? u
                  : (Math.abs(pu) > 0.05 ? (pu >= 0 ? 1 : -1) : u >= 0 ? 1 : -1) * (w.hw + 0.04);
              const pureV =
                penV <= penU
                  ? (Math.abs(pv) > 0.05 ? (pv >= 0 ? 1 : -1) : v >= 0 ? 1 : -1) * (w.hd + 0.04)
                  : v;
              candX = w.cx + pureU * w.cosP - pureV * w.sinP;
              candY = w.cy + pureU * w.sinP + pureV * w.cosP;
            }
          }
        }
        if (!hitWall) break;
      }
    }

    // Step 3d: Wall–tree pinch escape — break out of deadlocks between enclosure walls & trunks
    if (solidWalls.length > 0) {
      const pinchTrees = farmerObs.filter(
        (c) =>
          c.isTree &&
          Math.hypot(candX - c.x, candY - c.y) < c.r * 0.72 + 0.7
      );
      const inWallPinch =
        inAnySolidWall(candX, candY, 0.55) || inAnySolidWall(prevX, prevY, 0.45);
      if (inWallPinch && pinchTrees.length > 0) {
        const encCx = encInfo?.center?.[0] ?? candX;
        const encCy = encInfo?.center?.[1] ?? candY;
        let bestEsc = null;
        let bestScore = -Infinity;
        const escapeBudget = Math.min(0.38, Math.max(stepBudget * 1.6, 0.22));
        for (let k = 0; k < 16; k++) {
          const ang = (k * Math.PI * 2) / 16;
          const qx = candX + Math.cos(ang) * escapeBudget;
          const qy = candY + Math.sin(ang) * escapeBudget;
          if (inAnySolidWall(qx, qy, 0.02)) continue;
          if (parcel.creek && isPointInWater(parcel.creek, [qx, qy], 0.34)) continue;
          let treeClear = Infinity;
          for (const t of pinchTrees) {
            treeClear = Math.min(treeClear, Math.hypot(qx - t.x, qy - t.y) - t.r * 0.55);
          }
          if (treeClear < -0.05) continue;
          const awayEnc = Math.hypot(qx - encCx, qy - encCy) - Math.hypot(candX - encCx, candY - encCy);
          const towardGoal =
            toLen > 0.08
              ? ((qx - candX) * (goalX - candX) + (qy - candY) * (goalY - candY)) / Math.max(toLen, 0.01)
              : 0;
          const score = awayEnc * 3.2 + treeClear * 2.4 + towardGoal * 0.35;
          if (score > bestScore) {
            bestScore = score;
            bestEsc = [qx, qy];
          }
        }
        if (bestEsc) {
          candX = bestEsc[0];
          candY = bestEsc[1];
          obsPushed = true;
          bedPushed = true;
        } else if (encInfo?.gateOutside) {
          // Instantly queue a short unstuck walk to the blue gate when no local escape exists
          const g = encInfo.gateOutside;
          if (!sim.unstuckRoute?.[i] && Math.hypot(candX - g[0], candY - g[1]) > 1.2) {
            const start = encInfo.pushPointOffWalls
              ? encInfo.pushPointOffWalls([candX, candY, 0, 0], 0.2)
              : [candX, candY, 0, 0];
            const pts = buildDryRouteBetween(parcel, start, g);
            let totalDist = 0;
            for (let m = 0; m < pts.length - 1; m++) {
              totalDist += Math.hypot(pts[m + 1][0] - pts[m][0], pts[m + 1][1] - pts[m][1]);
            }
            if (totalDist > 0.5) {
              if (!sim.unstuckRoute) sim.unstuckRoute = farmers.map(() => null);
              sim.unstuckRoute[i] = { pts, dist: 0, totalDist, age: 0 };
              sideMap.clear();
            }
          }
        }
      }
    }

    // Step 4: Water/fence safety & zero-teleport guard
    if (obsPushed && !isSafePt(candX, candY) && isSafePt(prevX, prevY)) {
      candX = prevX;
      candY = prevY;
    }
    const moveDx = candX - prevX;
    const moveDy = candY - prevY;
    const moveDist = Math.hypot(moveDx, moveDy);
    const maxWorldStep = 4.4 * dt; // <= 0.44m per 0.1s tick (strictly zero-teleport!)
    if (moveDist > maxWorldStep && moveDist > 1e-5) {
      candX = prevX + (moveDx / moveDist) * maxWorldStep;
      candY = prevY + (moveDy / moveDist) * maxWorldStep;
      // Never let step-clamping pull a farmer back inside a raised bed or solid wall/fence!
      if (raisedBeds.length > 0 && inAnyRaisedBed(candX, candY, -0.02, skipBenchOBB)) {
        const rb2 = pushOutOfRaisedBeds(candX, candY, true);
        if (rb2.moved && Math.hypot(rb2.x - prevX, rb2.y - prevY) <= maxWorldStep + 0.08) {
          candX = rb2.x;
          candY = rb2.y;
        } else if (!inAnyRaisedBed(prevX, prevY, -0.02, skipBenchOBB)) {
          candX = prevX;
          candY = prevY;
        }
      }
      if (solidWalls.length > 0 && inAnySolidWall(candX, candY, -0.02) && !inAnySolidWall(prevX, prevY, -0.02)) {
        candX = prevX;
        candY = prevY;
      }
    }

    // Track remaining lag behind nominal route & automatically recover ANY farmer pinned by a river bank,
    // pond rim, stone wall, rock, cow, or Farm Stand using a clean dry bridge/arc reroute (zero teleports!)
    const lagDist = Math.hypot(candX - nomX, candY - nomY);
    if (!sim.lagStuckTimer) sim.lagStuckTimer = farmers.map(() => 0);
    if (!sim.stuckWatch) sim.stuckWatch = farmers.map(() => null);
    if (!sim.unstuckRoute) sim.unstuckRoute = farmers.map(() => null);

    if (!st.unstucking && !st.isBridge && !st.onFrozenIce) {
      const oppBankSeparated =
        Boolean(parcel.creek) &&
        lagDist > 1.65 &&
        creekSideOf(parcel.creek, [candX, candY]) * creekSideOf(parcel.creek, [nomX, nomY]) < -0.5;
      let pinnedTooLong = false;
      const moveSpd = Math.hypot(candX - prevX, candY - prevY) / Math.max(dt, 1e-4);
      const nearPinchTree = farmerObs.some(
        (c) => c.isTree && Math.hypot(candX - c.x, candY - c.y) < c.r + 0.85
      );
      const jammedOnProp = farmerObs.some(
        (c) => !c.isCow && Math.hypot(candX - c.x, candY - c.y) < c.r + 0.12
      );
      const jammedOnBed =
        raisedBeds.length > 0 && inAnyRaisedBed(candX, candY, 0.06, skipBenchOBB);
      const jammedOnPond = Boolean(meadowPond?.center) && isPointInPond(meadowPond, [candX, candY], 0.2);
      const pinnedOnWall =
        solidWalls.length > 0 &&
        (inAnySolidWall(candX, candY, 0.12) ||
          inAnySolidWall(prevX, prevY, 0.12) ||
          (encInfo &&
            encInfo.openSegmentHitsWall &&
            encInfo.openSegmentHitsWall([candX, candY], [nomX, nomY], 0.05)));
      const wallTreePinch = pinnedOnWall && nearPinchTree;
      const jammedAnywhere =
        pinnedOnWall || wallTreePinch || jammedOnProp || jammedOnBed || jammedOnPond;
      // Near-zero crawl while overlapping ANY solid thing counts as stuck (even if lag is tiny)
      const crawlPinned = jammedAnywhere && moveSpd < 0.34;
      const pinLimit = wallTreePinch
        ? 0.32
        : crawlPinned
          ? 0.5
          : pinnedOnWall || jammedOnProp || jammedOnBed
            ? 0.75
            : lagDist > 1.35
              ? 0.95
              : 1.25;
      if (lagDist > 0.4 || crawlPinned || (jammedAnywhere && lagDist > 0.18)) {
        let sw = sim.stuckWatch[i];
        if (!sw || Math.hypot(candX - sw.anchorX, candY - sw.anchorY) > 0.4) {
          sw = { timer: 0, anchorX: candX, anchorY: candY };
          sim.stuckWatch[i] = sw;
        } else {
          sw.timer += dt;
          if (sw.timer >= pinLimit) pinnedTooLong = true;
        }
      } else {
        sim.stuckWatch[i] = null;
      }

      if (oppBankSeparated || pinnedTooLong) {
        // Seed from the farmer's real feet so the first unstuck sample isn't a teleport
        let dryStart = pushPointOffWater(parcel, [prevX, prevY, 0, 0], 0, 0.6);
        dryStart = pushPointOffWater(parcel, dryStart, 0, 0.55);
        if (encInfo?.pushPointOffWalls) dryStart = encInfo.pushPointOffWalls(dryStart, 0.25);
        const clearedStart = projectPointClear(dryStart[0], dryStart[1]);
        dryStart = [clearedStart[0], clearedStart[1], 0, 0];

        // Pick a genuinely open escape goal — nominal chore spot is often still blocked
        const findOpenEscapeGoal = () => {
          const cands = [];
          const pushCand = (pt, bonus = 0) => {
            if (!pt) return;
            let [x, y] = projectPointClear(pt[0], pt[1]);
            let p = pushPointOffWater(parcel, [x, y, 0, 0], 0, 0.55);
            if (encInfo?.pushPointOffWalls) p = encInfo.pushPointOffWalls(p, 0.2);
            if (!isSafePt(p[0], p[1])) return;
            if (farmerObs.some((c) => Math.hypot(p[0] - c.x, p[1] - c.y) < c.r + 0.2)) return;
            if (raisedBeds.length && inAnyRaisedBed(p[0], p[1], 0.02, skipBenchOBB)) return;
            const away = Math.hypot(p[0] - candX, p[1] - candY);
            const towardNom = Math.hypot(p[0] - nomX, p[1] - nomY);
            cands.push({ pt: p, score: away * 0.55 + towardNom * 0.35 - bonus });
          };
          pushCand([nomX, nomY], 1.2);
          if (encInfo?.gateOutside) pushCand(encInfo.gateOutside, 2.4);
          if (encInfo?.extCorners) {
            for (const c of encInfo.extCorners) pushCand(c, 1.0);
          }
          // Radial open rings around the jam — breaks rock/tree/bed pinches fast
          for (const rad of [1.6, 2.6, 3.8, 5.2]) {
            for (let k = 0; k < 10; k++) {
              const ang = (k * Math.PI * 2) / 10 + i * 0.37;
              pushCand([candX + Math.cos(ang) * rad, candY + Math.sin(ang) * rad], rad * 0.15);
            }
          }
          if (!cands.length) return pushPointOffWater(parcel, [nomX, nomY, 0, 0], 0, 0.55);
          cands.sort((a, b) => a.score - b.score);
          return cands[0].pt;
        };

        let dryGoal = findOpenEscapeGoal();
        // Pond-rim jams (esp. LILY creek-basin): escape along the shore — never yank to the bridge.
        // Bridge preference is only for true cross-creek chore mismatches after tab catch-up.
        if (jammedOnPond) {
          const pond = meadowPond;
          if (pond?.center) {
            const [pcx, pcy] = pond.center;
            const ang = Math.atan2(candY - pcy, candX - pcx);
            const shoreR = Math.max(pond.rx || 3.5, pond.ry || 3.0) + 1.15;
            const shoreGoal = pushPointOffWater(
              parcel,
              [pcx + Math.cos(ang) * shoreR, pcy + Math.sin(ang) * shoreR, 0, 0],
              0,
              0.7
            );
            if (isSafePt(shoreGoal[0], shoreGoal[1])) dryGoal = shoreGoal;
          }
        } else if (
          oppBankSeparated &&
          lagDist > 2.5 &&
          parcel.bridge?.landingWest &&
          parcel.bridge?.landingEast
        ) {
          const sideA = creekSideOf(parcel.creek, [candX, candY]);
          const sideB = creekSideOf(parcel.creek, [nomX, nomY]);
          // Ignore near-centerline false flips (pond tip sits on the creek).
          if (Math.abs(sideA) > 0.35 && Math.abs(sideB) > 0.35 && sideA * sideB < -0.5) {
            const wL = parcel.bridge.landingWest;
            const eL = parcel.bridge.landingEast;
            const dW = Math.hypot(candX - wL[0], candY - wL[1]);
            const dE = Math.hypot(candX - eL[0], candY - eL[1]);
            const nearLanding = dW <= dE ? wL : eL;
            const farLanding = dW <= dE ? eL : wL;
            const bridgeGoal = farLanding || nearLanding;
            if (bridgeGoal && (isSafePt(bridgeGoal[0], bridgeGoal[1]) || lagDist > 3.2)) {
              dryGoal = bridgeGoal;
            }
          }
        } else if (
          (pinnedOnWall || wallTreePinch || jammedOnProp) &&
          encInfo?.gateOutside &&
          Math.hypot(candX - encInfo.gateOutside[0], candY - encInfo.gateOutside[1]) > 1.4
        ) {
          // Prefer the blue gate when enclosure geometry is involved
          const g = encInfo.gateOutside;
          if (isSafePt(g[0], g[1]) || !jammedOnProp) dryGoal = g;
        }
        if (encInfo?.pushPointOffWalls) dryGoal = encInfo.pushPointOffWalls(dryGoal, 0.2);
        let pts = buildDryRouteBetween(parcel, dryStart, dryGoal);
        // Keep the walk continuous from the live position when the dry start drifted away
        if (pts.length && Math.hypot(pts[0][0] - prevX, pts[0][1] - prevY) > 0.55) {
          pts = [[prevX, prevY, 0, 0], ...pts];
        }
        let totalDist = 0;
        for (let m = 0; m < pts.length - 1; m++) {
          totalDist += Math.hypot(pts[m + 1][0] - pts[m][0], pts[m + 1][1] - pts[m][1]);
        }
        if (totalDist > 0.4) {
          sim.unstuckRoute[i] = { pts, dist: 0, totalDist, age: 0 };
        }
        sim.stuckWatch[i] = null;
        sim.lagStuckTimer[i] = 0;
        sim.cowLag[i] = 0;
        sideMap.clear();
      }
    }

    const rawLag = nomBlockedByAny || bedPushed ? 0 : lagDist;
    if (rawLag > 0.7 && Math.hypot(candX - prevX, candY - prevY) / dt < 0.25) {
      sim.lagStuckTimer[i] = (sim.lagStuckTimer[i] || 0) + dt;
    } else {
      sim.lagStuckTimer[i] = 0;
    }
    sim.cowLag[i] = sim.lagStuckTimer[i] > 1.6 ? 0 : rawLag;

    // Natural visual facing & stepping animation only on meaningful movement (frame-rate independent — no 60/120Hz gliding!)
    let facing = st.facing;
    let backView = st.backView;
    let profileAmt = st.profileAmt;
    let screenHeading = st.screenHeading;
    let strideAmp = st.strideAmp;
    let walkCycle = st.walkCycle;
    // Never show a stationary harvest crate/work prop if the farmer is still far away catching up to their station!
    const effectiveState =
      lagDist > 1.2 &&
      (st.state === 'harvesting' ||
        st.state === 'barn_chores' ||
        st.state === 'feeding_chickens' ||
        st.state === 'tending_animals' ||
        st.state === 'checking_wheel')
        ? 'walking'
        : st.state;

    const finalDx = candX - prevX;
    const finalDy = candY - prevY;
    const finalMove = Math.hypot(finalDx, finalDy);
    const finalSpd = finalMove / dt;
    let movedVisually = false;
    if (finalSpd > 0.25 && finalMove > 1e-4 && (lagDist > 0.08 || !strideAmp || strideAmp < 0.18)) {
      movedVisually = true;
      if (lagDist > 0.08) {
        const mux = finalDx / finalMove;
        const muy = finalDy / finalMove;
        const sDx = 0.866 * mux - 0.5 * muy;
        const sTow = 0.5 * mux + 0.866 * muy;
        facing = sDx >= -0.02 ? 1 : -1;
        backView = sTow < -0.58;
        profileAmt = Math.max(0, Math.min(1, (Math.abs(sDx) - 0.35) / 0.55));
        screenHeading = Math.atan2(sTow, sDx);
      }
      if (!strideAmp || strideAmp < 0.22) {
        strideAmp = Math.min(0.84, Math.max(0.32, finalSpd * 0.48));
        walkCycle = timeSec * 6.8 + (farmers[i].phase || 0) * 11;
      }
    }

    sim.actualPos[i] = [candX, candY];
    const poopDodged = Boolean(sim.poopDodgeToast?.[i]);
    if (!sim.lastVisualPatch) sim.lastVisualPatch = farmers.map(() => null);
    sim.lastVisualPatch[i] =
      lagDist >= 1e-4 || movedVisually || poopDodged
        ? { facing, backView, profileAmt, screenHeading, strideAmp, walkCycle, poopDodged }
        : null;

    if (lagDist < 1e-4 && !movedVisually) {
      const base = poopDodged ? { ...st, state: effectiveState, poopDodged: true } : { ...st, state: effectiveState };
      return stampMood(base, i);
    }
    return stampMood(
      {
        ...st,
        state: effectiveState,
        pos: [candX, candY, st.pos[2] || 0],
        facing,
        backView,
        profileAmt,
        screenHeading,
        strideAmp,
        walkCycle,
        poopDodged,
      },
      i
    );
  });
}

const STEWARD_OUTFITS = [
  // 0: Classic Indigo Overalls + Warm Cream Shirt + Terracotta Ribbon
  { shirt: '#f4ead2', overalls: '#486a8a', overallsDark: '#314961', ribbon: '#c7593d', scarf: '#d46848', skin: '#f0c49b' },
  // 1: Forest Sage Overalls + Buttercup Shirt + Burgundy Ribbon
  { shirt: '#f5df9c', overalls: '#527352', overallsDark: '#385238', ribbon: '#9e4444', scarf: '#c95c4b', skin: '#dca276' },
  // 2: Warm Russet Apron + Soft Linen Shirt + Slate Ribbon
  { shirt: '#f2efe6', overalls: '#9e5a3b', overallsDark: '#733e26', ribbon: '#4f6d82', scarf: '#5d8068', skin: '#b57b52' },
  // 3: Slate Denim Overalls + Coral Check Shirt + Sunflower Ribbon
  { shirt: '#ecc1a1', overalls: '#56697a', overallsDark: '#3b4a57', ribbon: '#d99e32', scarf: '#d48d36', skin: '#f5cfa8' },
  // 4: Plum Berry Overalls + Ivory Linen Shirt + Pine Ribbon
  { shirt: '#faf2e1', overalls: '#78445c', overallsDark: '#522b3d', ribbon: '#4b7a5a', scarf: '#d99b38', skin: '#8f5d3e' },
  // 5: Ochre Corduroy Overalls + Chambray Shirt + Crimson Ribbon
  { shirt: '#bcd2e3', overalls: '#a87638', overallsDark: '#7a5222', ribbon: '#ba3f38', scarf: '#486a8a', skin: '#e6b187' },
];

const BEEKEEPER_OUTFITS = [
  // 0: Classic Cream Apiary Smock + Slate Ribbon
  {
    smock: '#f4eedd',
    smockShade: '#dcd3bd',
    gloves: '#9e7045',
    boots: '#473325',
    hat: '#e6c57a',
    hatShade: '#c29b4e',
    ribbon: '#4d6f8a',
    veil: 'rgba(232, 240, 244, 0.72)',
  },
  // 1: Warm Honey-Sage Linen Smock + Terracotta Ribbon
  {
    smock: '#e6ebd9',
    smockShade: '#c7d1b6',
    gloves: '#8c5e3a',
    boots: '#3d2c20',
    hat: '#deb566',
    hatShade: '#b58a3d',
    ribbon: '#c45b41',
    veil: 'rgba(236, 242, 236, 0.72)',
  },
];

const GARDENER_OUTFITS = [
  // 0: Classic Moss Overalls + Botanical Teal Bandana + Flowing Chestnut Curls + Burgundy Boots
  {
    skin: '#e09a63',
    skinShade: '#c77d48',
    hairDark: '#3f1c10',
    hair: '#612f1c',
    hairHi: '#8a482d',
    bandana: '#1c7c73',
    bandanaDark: '#125952',
    bandanaLeaf: '#e5e9c3',
    shirt: '#faefd4',
    shirtShade: '#e3d1ab',
    overalls: '#87a34b',
    overallsDark: '#6b8537',
    cuff: '#ebdab4',
    patch: '#e3b366',
    boot: '#963432',
    bootDark: '#6e2321',
    can: '#5ea4dc',
    canHi: '#8ac5f2',
  },
  // 1: Indigo Denim Overalls + Berry Botanical Bandana + Honey-Auburn Long Curls + Chestnut Boots
  {
    skin: '#edc09a',
    skinShade: '#d4a077',
    hairDark: '#542c16',
    hair: '#874b24',
    hairHi: '#b36b37',
    bandana: '#a83c54',
    bandanaDark: '#7a2538',
    bandanaLeaf: '#f7e5c8',
    shirt: '#fff7e8',
    shirtShade: '#e8d8bd',
    overalls: '#527394',
    overallsDark: '#3a5570',
    cuff: '#e8dec8',
    patch: '#d9a45b',
    boot: '#7a4a2b',
    bootDark: '#57331c',
    can: '#d97e54',
    canHi: '#f0a681',
  },
  // 2: Forest Sage Overalls + Sunflower-Gold Bandana + Espresso Long Curls + Plum Boots
  {
    skin: '#b8784d',
    skinShade: '#965c37',
    hairDark: '#1f120d',
    hair: '#382017',
    hairHi: '#5c3728',
    bandana: '#d49a2a',
    bandanaDark: '#a17016',
    bandanaLeaf: '#fff3cf',
    shirt: '#f7ead0',
    shirtShade: '#dec9a4',
    overalls: '#5d8259',
    overallsDark: '#42613f',
    cuff: '#ede0c2',
    patch: '#d9a862',
    boot: '#6e3447',
    bootDark: '#4d202f',
    can: '#66a89a',
    canHi: '#93cfc2',
  },
  // 3: Terracotta Overalls + Lavender Bandana + Golden-Blonde Curls + Walnut Boots
  {
    skin: '#f5cfa8',
    skinShade: '#dead82',
    hairDark: '#8c6224',
    hair: '#c79642',
    hairHi: '#e6ba65',
    bandana: '#7c5fa3',
    bandanaDark: '#593e7d',
    bandanaLeaf: '#f5e8ff',
    shirt: '#fff9eb',
    shirtShade: '#e8ddca',
    overalls: '#b86246',
    overallsDark: '#8a432c',
    cuff: '#f2e4cc',
    patch: '#e8c468',
    boot: '#5c3c26',
    bootDark: '#3d2616',
    can: '#7098c9',
    canHi: '#9bbde6',
  },
  // 4: Slate Teal Overalls + Rosehip Bandana + Jet-Black Curls + Ochre Boots
  {
    skin: '#94603e',
    skinShade: '#73472b',
    hairDark: '#121014',
    hair: '#242029',
    hairHi: '#423c4a',
    bandana: '#d1566a',
    bandanaDark: '#9e3547',
    bandanaLeaf: '#ffe6ea',
    shirt: '#faeed4',
    shirtShade: '#e0cfa9',
    overalls: '#43737a',
    overallsDark: '#2c5257',
    cuff: '#ebdec0',
    patch: '#d99e4c',
    boot: '#9c672b',
    bootDark: '#6e4518',
    can: '#e3a642',
    canHi: '#f5c573',
  },
];

/**
 * Shared held gardening prop renderer matching our cohesive Artazen chibi farmer weight!
 */
function drawGardenerProp(ctx, u, lw, ink, outfit, palette, opts) {
  const { carryLantern, tool, crateKind, walking, timeSec, phase } = opts;
  if (carryLantern) {
    // Warm glowing brass dusk lantern
    ctx.strokeStyle = '#5c4324';
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.arc(0, u * 0.4, u * 1.2, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = '#ffe58f';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.roundRect(-u * 1.4, u * 0.8, u * 2.8, u * 3.3, u * 0.6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#8c6230';
    ctx.fillRect(-u * 1.7, u * 0.4, u * 3.4, u * 0.75);
    ctx.fillRect(-u * 1.6, u * 3.8, u * 3.2, u * 0.7);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, u * 2.3, u * 0.65, 0, Math.PI * 2);
    ctx.fill();
  } else if (tool === 'flower_bouquet') {
    // Fresh garden bouquet wrapped in kraft paper
    ctx.rotate(-0.2);
    ctx.fillStyle = '#d9b580';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.moveTo(-u * 1.0, u * 2.6);
    ctx.lineTo(u * 1.0, u * 2.6);
    ctx.lineTo(u * 2.1, -u * 0.5);
    ctx.lineTo(-u * 2.1, -u * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#5d8f44';
    ctx.beginPath();
    ctx.ellipse(0, -u * 0.8, u * 2.3, u * 1.05, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    for (const [fx, fy, fc] of [
      [-u * 1.2, -u * 1.4, '#f26d6b'],
      [u * 0.0, -u * 2.0, '#f5c542'],
      [u * 1.3, -u * 1.3, '#a27fd9'],
    ]) {
      ctx.fillStyle = fc;
      ctx.beginPath();
      ctx.arc(fx, fy, u * 1.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  } else if (tool === 'harvest_basket') {
    // Woven wicker harvest basket brimming with farm-matched produce
    ctx.fillStyle = '#c99754';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.moveTo(-u * 2.2, u * 0.5);
    ctx.lineTo(u * 2.2, u * 0.5);
    ctx.lineTo(u * 1.6, u * 3.5);
    ctx.lineTo(-u * 1.6, u * 3.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    const cargoColor =
      crateKind === 'pumpkins'
        ? '#e87e2e'
        : crateKind === 'mushrooms'
        ? '#d14334'
        : crateKind === 'grapes'
        ? '#6a4182'
        : crateKind === 'flowers'
        ? '#e85d7a'
        : '#d64538';
    ctx.fillStyle = cargoColor;
    for (const [cx, cy] of [[-u * 1.0, u * 0.2], [u * 0.1, -u * 0.2], [u * 1.1, u * 0.2]]) {
      ctx.beginPath();
      ctx.arc(cx, cy, u * 0.95, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  } else if (tool === 'milk_pail') {
    ctx.fillStyle = '#cfd9de';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.moveTo(-u * 1.7, u * 0.4);
    ctx.lineTo(u * 1.7, u * 0.4);
    ctx.lineTo(u * 1.35, u * 3.8);
    ctx.lineTo(-u * 1.35, u * 3.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff9eb';
    ctx.beginPath();
    ctx.ellipse(0, u * 0.5, u * 1.5, u * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Cheerful sky-blue watering can tipping gently with droplets when pausing!
    const tilt = !walking ? 0.34 + Math.sin(timeSec * 3.2 + phase) * 0.08 : 0;
    ctx.rotate(tilt);
    ctx.fillStyle = outfit.can;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.roundRect(-u * 1.8, u * 0.4, u * 3.4, u * 3.0, u * 0.65);
    ctx.fill();
    ctx.stroke();
    // Subtle sunlit highlight band
    ctx.fillStyle = outfit.canHi;
    ctx.beginPath();
    ctx.roundRect(-u * 1.25, u * 0.85, u * 0.85, u * 2.0, u * 0.35);
    ctx.fill();
    // Spout
    ctx.fillStyle = outfit.can;
    ctx.lineWidth = Math.min(lw * 0.68, u * 0.58);
    ctx.beginPath();
    ctx.moveTo(u * 1.4, u * 2.5);
    ctx.lineTo(u * 4.0, u * 0.6);
    ctx.lineTo(u * 3.45, -u * 0.1);
    ctx.lineTo(u * 1.15, u * 1.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (!walking) {
      ctx.save();
      const baseAlpha = ctx.globalAlpha;
      ctx.fillStyle = palette.rippleBright || '#a8e4ff';
      for (let d = 0; d < 3; d++) {
        const cyc = (timeSec * 2.6 + d * 0.33) % 1;
        ctx.globalAlpha = baseAlpha * Math.sin(cyc * Math.PI) * 0.88;
        ctx.beginPath();
        ctx.arc(u * (4.2 + cyc * 2.4), u * (0.9 + cyc * 3.6), u * 0.48, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
}

/**
 * Draws the Meadow Gardener (`farmer_gardener`) in our exact unified Artazen
 * chibi storybook style (matching Homestead Farmer & Apiary Beekeeper proportions,
 * bold graphic ink weight & charming simplicity) while preserving all of her
 * signature personality: flowing scalloped curls, botanical teal bandana & bow,
 * moss-green overalls with daisy pin & tan patch, burgundy boots, and 4 angles!
 */
function drawGardenerGirl(ctx, sx, sy, scale, palette, opts) {
  const {
    facing = 1,
    backView = false,
    variant = 0,
    tool = 'watering_can',
    crateKind = 'flowers',
    walkCycle = 0,
    state = 'walking',
    timeSec = 0,
    phase = 0,
    night = false,
    forceLantern = false,
    opacity = 1,
  } = opts;

  const ink = palette.ink;
  const u = scale * 0.056 * (0.90 + 0.10 * opacity); // exact same 1.48m scale as Homestead Farmer & Beekeeper!
  const walking = state === 'walking' || state === 'entering' || state === 'exiting';
  const yielding = state === 'yielding';
  const wavingHello = yielding && opts.waving === true;
  const stride = walking ? Math.sin(walkCycle) : 0;
  const bob = walking
    ? Math.abs(Math.cos(walkCycle)) * u * 1.15
    : Math.sin(timeSec * 2.2 + phase * 7) * u * 0.35;
  const tendLean = !walking && !yielding ? Math.sin(timeSec * 2.4 + phase * 5) * 0.07 + 0.06 : 0;
  const hairSway = walking
    ? Math.sin(walkCycle - 0.5) * 0.085
    : Math.sin(timeSec * 1.9 + phase * 5) * 0.032;
  const carryLantern = night || forceLantern;
  const blinkCycle = ((timeSec + phase * 11.7) % 4.1 + 4.1) % 4.1;
  const blinking = blinkCycle < 0.14;

  const lw = Math.max(1.05, u * 0.95); // exact same cohesive ink weight as Homestead Farmer & Beekeeper!
  const outfit = GARDENER_OUTFITS[Math.abs(variant) % GARDENER_OUTFITS.length];

  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.translate(sx, sy);

  // Soft warm dusk lantern pool on the path ground beneath her
  if (carryLantern) {
    const glowR = u * 18;
    const grd = ctx.createRadialGradient(facing * u * 3.5, -u * 1, 1, facing * u * 3.5, -u * 1, glowR);
    grd.addColorStop(0, 'rgba(255, 224, 138, 0.34)');
    grd.addColorStop(0.55, 'rgba(255, 198, 96, 0.14)');
    grd.addColorStop(1, 'rgba(255, 190, 80, 0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.ellipse(facing * u * 3.5, -u * 0.5, glowR, glowR * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ground contact shadow (matches other farmers!)
  ctx.fillStyle = palette.shadow;
  ctx.beginPath();
  ctx.ellipse(u * 0.8, u * 0.7, u * 5.8, u * 2.7, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(facing, 1);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // ---- 1. Chunky Burgundy Stepping Boots ----
  const bootBackX = -u * 1.9 - stride * u * 2.3;
  const bootBackY = -u * 1.1 - Math.max(0, -stride) * u * 1.1;
  const bootFrontX = u * 1.7 + stride * u * 2.3;
  const bootFrontY = -u * 0.9 - Math.max(0, stride) * u * 1.1;

  for (const [bx, by, shade] of [
    [bootBackX, bootBackY, outfit.bootDark],
    [bootFrontX, bootFrontY, outfit.boot],
  ]) {
    ctx.fillStyle = shade;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.ellipse(bx + u * 0.4, by, u * 2.1, u * 1.35, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // ---- 2. Torso, Cream Shirt & Moss-Green Overalls ----
  ctx.save();
  ctx.translate(0, -u * 3.2 - bob);
  ctx.rotate(tendLean);

  const headY = -u * 13.6;

  // Flowing scalloped curly chestnut hair BEHIND torso in Front-3/4 view!
  if (!backView) {
    ctx.save();
    ctx.translate(-u * 1.6, headY + u * 1.0);
    ctx.rotate(hairSway);
    ctx.fillStyle = outfit.hair;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(-u * 1.2, -u * 3.8);
    ctx.bezierCurveTo(-u * 5.2, -u * 2.6, -u * 6.0, u * 0.6, -u * 4.6, u * 2.6);
    ctx.bezierCurveTo(-u * 6.0, u * 4.4, -u * 5.2, u * 7.6, -u * 2.6, u * 8.4);
    ctx.bezierCurveTo(-u * 0.8, u * 9.5, u * 1.8, u * 8.6, u * 2.4, u * 6.4);
    ctx.bezierCurveTo(u * 3.6, u * 4.6, u * 3.4, u * 0.8, u * 1.8, -u * 3.0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Single clean auburn curl highlight arc
    ctx.strokeStyle = outfit.hairHi;
    ctx.lineWidth = Math.max(0.85, lw * 0.72);
    ctx.beginPath();
    ctx.moveTo(-u * 3.4, u * 0.8);
    ctx.quadraticCurveTo(-u * 4.4, u * 3.4, -u * 2.6, u * 5.4);
    ctx.stroke();
    ctx.restore();
  }

  // Far/Back arms: in backView draw BOTH arms cleanly tucked beside her shoulders BEFORE the back hair curtain!
  const farArmSwing = backView
    ? walking
      ? stride * 0.30
      : Math.sin(timeSec * 2.8 + phase * 4) * 0.14
    : wavingHello
    ? -2.1 + Math.sin(timeSec * 6.5) * 0.25
    : walking
    ? -stride * 0.35
    : -0.15;

  if (backView) {
    // Left (non-tool) arm tucked naturally beside her left shoulder/hip, peeking cleanly from behind her curls
    const leftSwing = wavingHello
      ? -2.1 + Math.sin(timeSec * 6.5) * 0.25
      : walking
      ? -stride * 0.30
      : 0.12;
    ctx.save();
    ctx.translate(-u * 3.8, -u * 6.6);
    ctx.rotate(leftSwing);
    ctx.strokeStyle = ink;
    ctx.lineWidth = u * 2.4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-u * 1.5, u * 3.4);
    ctx.stroke();
    ctx.strokeStyle = outfit.shirt;
    ctx.lineWidth = u * 1.3;
    ctx.stroke();
    ctx.fillStyle = outfit.skin;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.arc(-u * 1.65, u * 3.6, u * 1.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Right (tool) arm reaching cleanly out beside her right hip so her watering can/bouquet clears her hair!
    ctx.save();
    ctx.translate(u * 3.9, -u * 6.6);
    ctx.rotate(farArmSwing);
    ctx.strokeStyle = ink;
    ctx.lineWidth = u * 2.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(u * 2.1, u * 3.4);
    ctx.stroke();
    ctx.strokeStyle = outfit.shirtShade;
    ctx.lineWidth = u * 1.35;
    ctx.stroke();
    ctx.fillStyle = outfit.skinShade;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.arc(u * 2.3, u * 3.6, u * 1.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.translate(u * 2.6, u * 4.2);
    drawGardenerProp(ctx, u, lw, ink, outfit, palette, {
      carryLantern,
      tool,
      crateKind,
      walking,
      timeSec,
      phase,
    });
    ctx.restore();
  } else {
    ctx.save();
    ctx.translate(-u * 3.2, -u * 6.5);
    ctx.rotate(farArmSwing);
    ctx.strokeStyle = ink;
    ctx.lineWidth = u * 2.4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-u * 1.6, u * 4.0);
    ctx.stroke();
    ctx.strokeStyle = outfit.shirt;
    ctx.lineWidth = u * 1.3;
    ctx.stroke();
    ctx.restore();
  }

  // Main rounded chibi body silhouette (matches Homestead Farmer & Beekeeper!)
  ctx.fillStyle = outfit.shirt;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.roundRect(-u * 4.5, -u * 9.8, u * 9.0, u * 9.2, u * 3.4);
  ctx.fill();
  ctx.stroke();

  // Moss-green gardening overalls (clipped cleanly into rounded body!)
  ctx.fillStyle = outfit.overalls;
  ctx.beginPath();
  ctx.roundRect(-u * 4.3, -u * 6.4, u * 8.6, u * 5.7, [u * 1.0, u * 1.0, u * 2.8, u * 2.8]);
  ctx.fill();

  if (backView) {
    // Classic crisscrossed X-back overall straps!
    ctx.strokeStyle = outfit.overallsDark;
    ctx.lineWidth = u * 1.2;
    ctx.beginPath();
    ctx.moveTo(-u * 2.4, -u * 9.3);
    ctx.lineTo(u * 2.0, -u * 6.1);
    ctx.moveTo(u * 2.4, -u * 9.3);
    ctx.lineTo(-u * 2.0, -u * 6.1);
    ctx.stroke();
  } else {
    // Front bib panel + sturdy shoulder straps
    ctx.fillRect(-u * 2.6, -u * 8.4, u * 5.2, u * 2.6);
    ctx.fillStyle = outfit.overallsDark;
    ctx.fillRect(-u * 2.8, -u * 9.5, u * 1.15, u * 2.2);
    ctx.fillRect(u * 1.65, -u * 9.5, u * 1.15, u * 2.2);
    // Warm tan overall knee/hem patch
    ctx.fillStyle = outfit.patch;
    ctx.beginPath();
    ctx.roundRect(u * 1.1, -u * 3.5, u * 2.2, u * 1.8, u * 0.4);
    ctx.fill();
    // Gleaming brass overall buttons
    ctx.fillStyle = '#f0cc68';
    ctx.beginPath();
    ctx.arc(-u * 2.1, -u * 7.5, u * 0.55, 0, Math.PI * 2);
    ctx.arc(u * 2.1, -u * 7.5, u * 0.55, 0, Math.PI * 2);
    ctx.fill();
    // Signature tiny white-and-gold daisy pin on the bib!
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, -u * 6.6, u * 0.88, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f2c84b';
    ctx.beginPath();
    ctx.arc(0, -u * 6.6, u * 0.42, 0, Math.PI * 2);
    ctx.fill();
  }

  // Rolled cream cuff band along lower overall hem + crisp unified outer body outline!
  ctx.fillStyle = outfit.cuff;
  ctx.beginPath();
  ctx.roundRect(-u * 3.5, -u * 1.65, u * 7.0, u * 1.0, u * 0.45);
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw * 0.85;
  ctx.beginPath();
  ctx.roundRect(-u * 4.4, -u * 9.8, u * 8.8, u * 9.2, u * 3.4);
  ctx.stroke();

  // ---- 3. Round Storybook Head, Botanical Bandana & Cascading Curly Hair ----
  ctx.fillStyle = outfit.skin;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.arc(0, headY, u * 4.0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (backView) {
    // Full cascading curly chestnut hair covering back of head & shoulders!
    ctx.save();
    ctx.translate(0, headY + u * 0.6);
    ctx.rotate(hairSway);
    ctx.fillStyle = outfit.hair;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(-u * 3.8, -u * 2.4);
    ctx.bezierCurveTo(-u * 5.6, -u * 0.2, -u * 5.6, u * 3.2, -u * 4.2, u * 5.2);
    ctx.bezierCurveTo(-u * 5.0, u * 7.4, -u * 2.6, u * 9.4, 0, u * 8.8);
    ctx.bezierCurveTo(u * 2.6, u * 9.4, u * 5.0, u * 7.4, u * 4.2, u * 5.2);
    ctx.bezierCurveTo(u * 5.6, u * 3.2, u * 5.6, -u * 0.2, u * 3.8, -u * 2.4);
    ctx.bezierCurveTo(u * 2.4, -u * 4.8, -u * 2.4, -u * 4.8, -u * 3.8, -u * 2.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Two gentle glossy auburn curl waves
    ctx.strokeStyle = outfit.hairHi;
    ctx.lineWidth = Math.max(0.85, lw * 0.72);
    ctx.beginPath();
    ctx.moveTo(-u * 2.4, u * 0.8);
    ctx.quadraticCurveTo(-u * 3.2, u * 3.6, -u * 1.4, u * 5.6);
    ctx.moveTo(u * 1.8, u * 1.0);
    ctx.quadraticCurveTo(u * 2.6, u * 3.8, u * 1.0, u * 5.8);
    ctx.stroke();
    ctx.restore();

    // Signature botanical teal bandana crown + prominent tied back bow!
    ctx.fillStyle = outfit.bandana;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(0, headY - u * 0.6, u * 4.15, Math.PI * 1.04, -Math.PI * 0.04);
    ctx.quadraticCurveTo(0, headY - u * 0.2, -u * 4.1, headY - u * 1.0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Cream botanical accent curve across bandana crown
    ctx.strokeStyle = outfit.bandanaLeaf;
    ctx.lineWidth = Math.max(0.9, u * 0.65);
    ctx.beginPath();
    ctx.arc(0, headY - u * 0.8, u * 2.95, Math.PI * 1.18, Math.PI * 1.82);
    ctx.stroke();
    // Perky tied bandana bow & tails at back of crown
    ctx.save();
    ctx.translate(-u * 0.6, headY - u * 1.0);
    ctx.rotate(hairSway * 1.1);
    ctx.fillStyle = outfit.bandana;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    // Fluttering ribbon tails
    ctx.beginPath();
    ctx.moveTo(-u * 0.4, u * 0.3);
    ctx.lineTo(-u * 2.6, u * 3.4);
    ctx.lineTo(-u * 0.8, u * 3.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(u * 0.4, u * 0.3);
    ctx.lineTo(u * 2.2, u * 3.4);
    ctx.lineTo(u * 0.6, u * 3.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Twin bow loops + knot
    ctx.beginPath();
    ctx.ellipse(-u * 1.5, 0, u * 1.45, u * 0.85, -0.25, 0, Math.PI * 2);
    ctx.ellipse(u * 1.5, 0, u * 1.45, u * 0.85, 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = outfit.bandanaDark;
    ctx.beginPath();
    ctx.arc(0, 0, u * 0.72, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  } else {
    // Expressive simple storybook face (matches Homestead Farmer dot-eyes + blush + gentle blink!)
    if (blinking) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw * 0.85;
      ctx.beginPath();
      ctx.arc(u * 1.2, headY + u * 0.1, u * 0.65, 0.15, Math.PI - 0.15);
      ctx.moveTo(u * 2.4, headY + u * 0.1);
      ctx.arc(u * 3.0, headY + u * 0.1, u * 0.6, 0.15, Math.PI - 0.15);
      ctx.stroke();
    } else {
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.arc(u * 1.2, headY + u * 0.1, u * 0.62, 0, Math.PI * 2);
      ctx.arc(u * 3.0, headY + u * 0.1, u * 0.58, 0, Math.PI * 2);
      ctx.fill();
      // Tiny white sparkle dot inside each eye
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(u * 1.38, headY - u * 0.1, u * 0.22, 0, Math.PI * 2);
      ctx.arc(u * 3.16, headY - u * 0.1, u * 0.20, 0, Math.PI * 2);
      ctx.fill();
    }
    // Rosy coral cheek blush & sweet little smile
    ctx.fillStyle = 'rgba(224, 118, 108, 0.52)';
    ctx.beginPath();
    ctx.ellipse(u * 0.5, headY + u * 1.25, u * 0.9, u * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#6e321e';
    ctx.lineWidth = lw * 0.42;
    ctx.beginPath();
    ctx.arc(u * 2.05, headY + u * 1.18, u * 0.78, 0.22, Math.PI * 0.78);
    ctx.stroke();

    // Soft curved chestnut front bangs framing her forehead
    ctx.fillStyle = outfit.hair;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(0, headY - u * 0.35, u * 4.1, Math.PI * 0.92, Math.PI * 1.92);
    ctx.quadraticCurveTo(u * 1.4, headY - u * 1.35, -u * 2.2, headY - u * 0.85);
    ctx.quadraticCurveTo(-u * 3.8, headY + u * 0.4, -u * 3.9, headY + u * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Perky tied bandana knot & fluttering ribbon tails at back-left of her head!
    ctx.save();
    ctx.translate(-u * 3.5, headY - u * 2.1);
    ctx.rotate(hairSway * 1.15);
    ctx.fillStyle = outfit.bandanaDark;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.ellipse(-u * 1.4, -u * 0.5, u * 1.5, u * 0.8, 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = outfit.bandana;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-u * 2.2, u * 0.6, -u * 3.1, u * 2.2);
    ctx.quadraticCurveTo(-u * 1.4, u * 2.2, -u * 0.2, u * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Signature botanical teal bandana cap across crown with crisp cream vine stripe!
    ctx.fillStyle = outfit.bandana;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(0, headY - u * 0.8, u * 4.15, Math.PI * 1.08, Math.PI * 1.94);
    ctx.quadraticCurveTo(u * 0.4, headY - u * 2.8, -u * 3.95, headY - u * 1.65);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = outfit.bandanaLeaf;
    ctx.lineWidth = Math.max(0.9, u * 0.65);
    ctx.beginPath();
    ctx.arc(0, headY - u * 1.0, u * 3.05, Math.PI * 1.2, Math.PI * 1.82);
    ctx.stroke();
  }

  // ---- 4. Near/Front Arm + Held Gardening Tool (backView arms already tucked naturally behind her hair!) ----
  if (!backView) {
    const armSwing = walking ? stride * 0.34 : Math.sin(timeSec * 2.8 + phase * 4) * 0.18;
    ctx.save();
    ctx.translate(u * 3.0, -u * 6.6);
    ctx.rotate(armSwing);

    // Rounded cream sleeve (matches Homestead Farmer & Beekeeper!)
    ctx.strokeStyle = ink;
    ctx.lineWidth = u * 2.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(u * 2.4, u * 3.6);
    ctx.stroke();
    ctx.strokeStyle = outfit.shirt;
    ctx.lineWidth = u * 1.35;
    ctx.stroke();
    // Warm round hand
    ctx.fillStyle = outfit.skin;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.arc(u * 2.6, u * 3.8, u * 1.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Held gardening prop right in hand!
    ctx.translate(u * 2.8, u * 4.4);
    drawGardenerProp(ctx, u, lw, ink, outfit, palette, {
      carryLantern,
      tool,
      crateKind,
      walking,
      timeSec,
      phase,
    });
    ctx.restore();
  }

  ctx.restore(); // end torso
  ctx.restore(); // end gardener girl
}

const HAND_OUTFITS = [
  // 0: Barn Crimson Plaid Flannel + Indigo Denim + Walnut Wool Cap
  {
    shirt: '#c44638',
    shirtCheck: '#8c2820',
    overalls: '#3d5a78',
    overallsDark: '#293e54',
    cap: '#6b4d35',
    capDark: '#4a3322',
    hair: '#4a2e1d',
    skin: '#ebb88d',
    boot: '#47301e',
    bootDark: '#301f13',
  },
  // 1: Orchard Ochre Flannel + Olive Canvas + Slate Cap
  {
    shirt: '#d99834',
    shirtCheck: '#9e6519',
    overalls: '#5a6e47',
    overallsDark: '#3f4f31',
    cap: '#48596b',
    capDark: '#313d4a',
    hair: '#2b1b12',
    skin: '#c4865a',
    boot: '#523422',
    bootDark: '#382216',
  },
  // 2: Timber Slate Flannel + Russet Overalls + Pine Wool Cap
  {
    shirt: '#4d708c',
    shirtCheck: '#314c63',
    overalls: '#8c5438',
    overallsDark: '#633822',
    cap: '#3d634a',
    capDark: '#284532',
    hair: '#784624',
    skin: '#f2c8a2',
    boot: '#3d281c',
    bootDark: '#291a12',
  },
  // 3: Forest Green Plaid + Walnut Canvas + Crimson Cap
  {
    shirt: '#467854',
    shirtCheck: '#2c5237',
    overalls: '#75563b',
    overallsDark: '#523a25',
    cap: '#8f3b38',
    capDark: '#632422',
    hair: '#1e1612',
    skin: '#966240',
    boot: '#3b271a',
    bootDark: '#26180f',
  },
  // 4: Cream & Berry Check + Charcoal Denim + Mustard Cap
  {
    shirt: '#e8d8bd',
    shirtCheck: '#a8475a',
    overalls: '#434c57',
    overallsDark: '#2c333b',
    cap: '#c48d33',
    capDark: '#8f621b',
    hair: '#9c6830',
    skin: '#f0c49b',
    boot: '#4f3524',
    bootDark: '#362216',
  },
];

const SHEPHERD_OUTFITS = [
  // 0: Heather Oatmeal Poncho + Sage Scarf + Chestnut Ranger Hat
  {
    tunic: '#f2ead8',
    poncho: '#c9bba0',
    ponchoTrim: '#78694e',
    scarf: '#5d8a68',
    hat: '#6b4d38',
    hatBand: '#d49a35',
    flower: '#f2c94c',
    hair: '#5c3822',
    skin: '#e8b68c',
    boot: '#543825',
    bootDark: '#382417',
  },
  // 1: Berry Forager Poncho + Cream Scarf + Slate Ranger Hat
  {
    tunic: '#f7efd9',
    poncho: '#8c435a',
    ponchoTrim: '#5c2638',
    scarf: '#ebdbb7',
    hat: '#46525e',
    hatBand: '#c95c4b',
    flower: '#f7a1b8',
    hair: '#2b1b14',
    skin: '#bd8057',
    boot: '#472c21',
    bootDark: '#301d15',
  },
  // 2: Autumn Rust Poncho + Pine Scarf + Moss Ranger Hat
  {
    tunic: '#f5ead0',
    poncho: '#ba6338',
    ponchoTrim: '#803d1d',
    scarf: '#3b6b56',
    hat: '#4d5c3b',
    hatBand: '#e6b84c',
    flower: '#fff5d6',
    hair: '#874f26',
    skin: '#f2caa4',
    boot: '#4f3520',
    bootDark: '#362314',
  },
  // 3: Midnight Indigo Cloak + Gold Scarf + Walnut Ranger Hat
  {
    tunic: '#ebe4d3',
    poncho: '#3d5575',
    ponchoTrim: '#263852',
    scarf: '#deaa3c',
    hat: '#5c422c',
    hatBand: '#d96b4e',
    flower: '#a8d5f5',
    hair: '#1f1614',
    skin: '#8c593c',
    boot: '#3d281c',
    bootDark: '#261810',
  },
  // 4: Meadow Sage Poncho + Coral Scarf + Straw Ranger Hat
  {
    tunic: '#faf2de',
    poncho: '#6f9468',
    ponchoTrim: '#486942',
    scarf: '#d96c59',
    hat: '#c9a66b',
    hatBand: '#4b6e56',
    flower: '#f78fa7',
    hair: '#b37a3b',
    skin: '#f5cfa8',
    boot: '#61422a',
    bootDark: '#422c1b',
  },
];

/**
 * Draws the Barn & Orchard Hand (`farmer_hand`) in rugged flannel, denim overalls,
 * flat wool work cap, and carrying a wooden pitchfork, harvest crate, or dusk lantern!
 */
function drawFarmHand(ctx, sx, sy, scale, palette, opts) {
  const {
    facing = 1,
    backView = false,
    variant = 0,
    tool = 'pitchfork',
    crateKind = 'apples',
    walkCycle = 0,
    state = 'walking',
    timeSec = 0,
    phase = 0,
    night = false,
    forceLantern = false,
    opacity = 1,
  } = opts;

  const ink = palette.ink;
  const u = scale * 0.056 * (0.90 + 0.10 * opacity);
  const walking = state === 'walking' || state === 'entering' || state === 'exiting';
  const yielding = state === 'yielding';
  const wavingHello = yielding && opts.waving === true;
  const stride = walking ? Math.sin(walkCycle) : 0;
  const bob = walking ? Math.abs(Math.cos(walkCycle)) * u * 1.15 : Math.sin(timeSec * 2.1 + phase * 7) * u * 0.32;
  const tendLean = !walking && !yielding ? Math.sin(timeSec * 2.2 + phase * 5) * 0.06 + 0.05 : 0;
  const carryLantern = night || forceLantern;
  const lw = Math.max(1.05, u * 0.95);
  const outfit = HAND_OUTFITS[Math.abs(variant) % HAND_OUTFITS.length];

  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.translate(sx, sy);

  if (carryLantern) {
    const glowR = u * 18;
    const grd = ctx.createRadialGradient(facing * u * 3.5, -u * 1, 1, facing * u * 3.5, -u * 1, glowR);
    grd.addColorStop(0, 'rgba(255, 224, 138, 0.34)');
    grd.addColorStop(0.55, 'rgba(255, 198, 96, 0.14)');
    grd.addColorStop(1, 'rgba(255, 190, 80, 0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.ellipse(facing * u * 3.5, -u * 0.5, glowR, glowR * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ground contact shadow
  ctx.fillStyle = palette.shadow;
  ctx.beginPath();
  ctx.ellipse(u * 0.8, u * 0.7, u * 5.9, u * 2.7, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(facing, 1);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // ---- 1. Rugged Work Boots ----
  const bootBackX = -u * 2.0 - stride * u * 2.3;
  const bootBackY = -u * 1.1 - Math.max(0, -stride) * u * 1.1;
  const bootFrontX = u * 1.8 + stride * u * 2.3;
  const bootFrontY = -u * 0.9 - Math.max(0, stride) * u * 1.1;
  for (const [bx, by, shade] of [[bootBackX, bootBackY, outfit.bootDark], [bootFrontX, bootFrontY, outfit.boot]]) {
    ctx.fillStyle = shade;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.ellipse(bx + u * 0.4, by, u * 2.2, u * 1.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // ---- 2. Torso, Plaid Flannel & Work Overalls ----
  ctx.save();
  ctx.translate(0, -u * 3.2 - bob);
  ctx.rotate(tendLean);

  // Back arm
  const backArmSwing = wavingHello ? -2.1 + Math.sin(timeSec * 6.5) * 0.25 : walking ? -stride * 0.35 : -0.12;
  ctx.save();
  ctx.translate(-u * 3.3, -u * 6.5);
  ctx.rotate(backArmSwing);
  ctx.strokeStyle = ink;
  ctx.lineWidth = u * 2.5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-u * 1.6, u * 3.8);
  ctx.stroke();
  ctx.strokeStyle = outfit.shirt;
  ctx.lineWidth = u * 1.4;
  ctx.stroke();
  ctx.restore();

  // Flannel shirt base + subtle plaid check lines
  ctx.fillStyle = outfit.shirt;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.roundRect(-u * 3.9, -u * 8.6, u * 7.8, u * 6.8, u * 2.1);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = outfit.shirtCheck;
  ctx.lineWidth = Math.max(0.7, u * 0.55);
  ctx.beginPath();
  ctx.moveTo(-u * 3.4, -u * 6.4);
  ctx.lineTo(u * 3.4, -u * 6.4);
  ctx.moveTo(-u * 1.4, -u * 8.1);
  ctx.lineTo(-u * 1.4, -u * 4.5);
  ctx.moveTo(u * 1.6, -u * 8.1);
  ctx.lineTo(u * 1.6, -u * 4.5);
  ctx.stroke();

  // Denim / canvas overalls bib & trouser cuff
  ctx.fillStyle = outfit.overalls;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.roundRect(-u * 3.7, -u * 5.0, u * 7.4, u * 5.8, u * 1.4);
  ctx.fill();
  ctx.stroke();

  // Overall straps & brass buttons
  ctx.strokeStyle = outfit.overallsDark;
  ctx.lineWidth = u * 1.15;
  ctx.beginPath();
  ctx.moveTo(-u * 2.2, -u * 4.9);
  ctx.lineTo(-u * 2.2, -u * 8.1);
  ctx.moveTo(u * 2.2, -u * 4.9);
  ctx.lineTo(u * 2.2, -u * 8.1);
  ctx.stroke();
  if (!backView) {
    ctx.fillStyle = '#e6bd53';
    for (const bx of [-u * 2.1, u * 2.1]) {
      ctx.beginPath();
      ctx.arc(bx, -u * 4.8, u * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ---- 3. Head, Hair & Flat Wool Cap ----
  const headY = -u * 13.6;
  ctx.fillStyle = outfit.skin;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.arc(0, headY, u * 3.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (backView) {
    // Full back hair cap
    ctx.fillStyle = outfit.hair;
    ctx.beginPath();
    ctx.arc(0, headY - u * 0.2, u * 3.95, Math.PI * 0.85, Math.PI * 2.15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    // Sideburn & warm friendly face
    ctx.fillStyle = outfit.hair;
    ctx.beginPath();
    ctx.arc(-u * 2.4, headY - u * 0.8, u * 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(u * 0.9, headY - u * 0.1, u * 0.52, 0, Math.PI * 2);
    ctx.arc(u * 2.5, headY - u * 0.1, u * 0.52, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(222, 114, 102, 0.42)';
    ctx.beginPath();
    ctx.ellipse(u * 0.4, headY + u * 1.1, u * 0.78, u * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.75, lw * 0.7);
    ctx.beginPath();
    ctx.arc(u * 1.7, headY + u * 0.95, u * 0.85, 0.15, Math.PI - 0.15);
    ctx.stroke();
  }

  // Cozy flat wool farmer cap with front visor brim!
  ctx.fillStyle = outfit.capDark;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.ellipse(backView ? 0 : u * 1.4, headY - u * 2.4, u * 4.8, u * 1.5, backView ? 0 : -0.06, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = outfit.cap;
  ctx.beginPath();
  ctx.ellipse(-u * 0.2, headY - u * 3.1, u * 4.3, u * 2.1, -0.05, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // ---- 4. Front Arm & Barn Hand Tool (Pitchfork, Harvest Crate, or Dusk Lantern!) ----
  const frontArmSwing = walking ? stride * 0.34 : Math.sin(timeSec * 2.8 + phase * 3) * 0.14;
  ctx.save();
  ctx.translate(u * 2.9, -u * 6.4);
  ctx.rotate(frontArmSwing);
  ctx.strokeStyle = ink;
  ctx.lineWidth = u * 2.5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(u * 2.4, u * 3.6);
  ctx.stroke();
  ctx.strokeStyle = outfit.shirt;
  ctx.lineWidth = u * 1.4;
  ctx.stroke();
  ctx.fillStyle = outfit.skin;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw * 0.85;
  ctx.beginPath();
  ctx.arc(u * 2.6, u * 3.8, u * 1.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.translate(u * 2.8, u * 4.2);
  if (carryLantern) {
    ctx.strokeStyle = '#5c4324';
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.arc(0, u * 0.4, u * 1.2, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = '#ffe58f';
    ctx.strokeStyle = ink;
    ctx.beginPath();
    ctx.roundRect(-u * 1.4, u * 0.8, u * 2.8, u * 3.3, u * 0.6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#8c6230';
    ctx.fillRect(-u * 1.7, u * 0.4, u * 3.4, u * 0.75);
    ctx.fillRect(-u * 1.6, u * 3.8, u * 3.2, u * 0.7);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, u * 2.3, u * 0.65, 0, Math.PI * 2);
    ctx.fill();
  } else if (tool === 'pitchfork') {
    // Classic wooden barn pitchfork with 3 steel tines held slightly outward clear of his face!
    ctx.rotate(0.18);
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(1.8, u * 1.5);
    ctx.beginPath();
    ctx.moveTo(0, u * 4.6);
    ctx.lineTo(0, -u * 8.5);
    ctx.stroke();
    ctx.strokeStyle = '#a87643';
    ctx.lineWidth = Math.max(0.95, u * 0.85);
    ctx.stroke();
    // 3 forged iron fork tines
    ctx.strokeStyle = '#6f7c85';
    ctx.lineWidth = Math.max(1.1, u * 0.78);
    ctx.beginPath();
    ctx.moveTo(-u * 1.8, -u * 11.8);
    ctx.lineTo(-u * 1.6, -u * 8.5);
    ctx.lineTo(u * 1.6, -u * 8.5);
    ctx.lineTo(u * 1.8, -u * 11.8);
    ctx.moveTo(0, -u * 8.5);
    ctx.lineTo(0, -u * 12.2);
    ctx.stroke();
  } else {
    // Slatted cedar harvest crate brimming with farm produce!
    ctx.fillStyle = '#b57b42';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.roundRect(-u * 2.4, -u * 0.4, u * 4.8, u * 3.6, u * 0.5);
    ctx.fill();
    ctx.stroke();
    const cargoColor =
      crateKind === 'pumpkins' ? '#e87e2e' : crateKind === 'grapes' ? '#6a4182' : crateKind === 'flowers' ? '#e85d7a' : '#d64538';
    ctx.fillStyle = cargoColor;
    for (const [cx, cy] of [[-u * 1.1, -u * 0.7], [u * 0.1, -u * 1.0], [u * 1.2, -u * 0.6]]) {
      ctx.beginPath();
      ctx.arc(cx, cy, u * 0.92, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
  ctx.restore();
  ctx.restore();
}

/**
 * Draws the Meadow Shepherd & Forager (`farmer_shepherd`) in a cozy woven wool poncho,
 * knotted fluttering scarf, wide-brimmed felt ranger hat with wildflower sprig, and
 * carved wooden shepherd's crook or foraging basket!
 */
function drawMeadowShepherd(ctx, sx, sy, scale, palette, opts) {
  const {
    facing = 1,
    backView = false,
    variant = 0,
    tool = 'shepherd_crook',
    walkCycle = 0,
    state = 'walking',
    timeSec = 0,
    phase = 0,
    night = false,
    forceLantern = false,
    opacity = 1,
  } = opts;

  const ink = palette.ink;
  const u = scale * 0.056 * (0.90 + 0.10 * opacity);
  const walking = state === 'walking' || state === 'entering' || state === 'exiting';
  const yielding = state === 'yielding';
  const wavingHello = yielding && opts.waving === true;
  const stride = walking ? Math.sin(walkCycle) : 0;
  const bob = walking ? Math.abs(Math.cos(walkCycle)) * u * 1.1 : Math.sin(timeSec * 2.0 + phase * 7) * u * 0.3;
  const tendLean = !walking && !yielding ? Math.sin(timeSec * 2.0 + phase * 5) * 0.05 + 0.04 : 0;
  const scarfFlutter = Math.sin(timeSec * (walking ? 5.2 : 2.3) + phase * 7) * u * 0.85;
  const carryLantern = night || forceLantern;
  const lw = Math.max(1.05, u * 0.95);
  const outfit = SHEPHERD_OUTFITS[Math.abs(variant) % SHEPHERD_OUTFITS.length];

  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.translate(sx, sy);

  if (carryLantern) {
    const glowR = u * 18;
    const grd = ctx.createRadialGradient(facing * u * 3.5, -u * 1, 1, facing * u * 3.5, -u * 1, glowR);
    grd.addColorStop(0, 'rgba(255, 224, 138, 0.34)');
    grd.addColorStop(0.55, 'rgba(255, 198, 96, 0.14)');
    grd.addColorStop(1, 'rgba(255, 190, 80, 0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.ellipse(facing * u * 3.5, -u * 0.5, glowR, glowR * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ground contact shadow
  ctx.fillStyle = palette.shadow;
  ctx.beginPath();
  ctx.ellipse(u * 0.8, u * 0.7, u * 5.9, u * 2.7, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(facing, 1);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // ---- 1. Field Boots ----
  const bootBackX = -u * 1.9 - stride * u * 2.2;
  const bootBackY = -u * 1.1 - Math.max(0, -stride) * u * 1.05;
  const bootFrontX = u * 1.7 + stride * u * 2.2;
  const bootFrontY = -u * 0.9 - Math.max(0, stride) * u * 1.05;
  for (const [bx, by, shade] of [[bootBackX, bootBackY, outfit.bootDark], [bootFrontX, bootFrontY, outfit.boot]]) {
    ctx.fillStyle = shade;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.ellipse(bx + u * 0.4, by, u * 2.1, u * 1.35, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // ---- 2. Tunic, Woven Wool Poncho & Fluttering Scarf ----
  ctx.save();
  ctx.translate(0, -u * 3.2 - bob);
  ctx.rotate(tendLean);

  // Fluttering scarf tail behind shoulder
  ctx.fillStyle = outfit.scarf;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw * 0.85;
  ctx.beginPath();
  ctx.moveTo(-u * 1.6, -u * 8.4);
  ctx.quadraticCurveTo(-u * 4.8, -u * 6.8 + scarfFlutter * 0.5, -u * 5.8, -u * 4.0 + scarfFlutter);
  ctx.lineTo(-u * 4.0, -u * 3.4 + scarfFlutter);
  ctx.quadraticCurveTo(-u * 3.0, -u * 5.6, -u * 0.8, -u * 7.4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Back arm
  const backArmSwing = wavingHello ? -2.1 + Math.sin(timeSec * 6.5) * 0.25 : walking ? -stride * 0.30 : -0.10;
  ctx.save();
  ctx.translate(-u * 3.2, -u * 6.5);
  ctx.rotate(backArmSwing);
  ctx.strokeStyle = ink;
  ctx.lineWidth = u * 2.3;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-u * 1.5, u * 3.6);
  ctx.stroke();
  ctx.strokeStyle = outfit.tunic;
  ctx.lineWidth = u * 1.25;
  ctx.stroke();
  ctx.restore();

  // Linen lower tunic skirt
  ctx.fillStyle = outfit.tunic;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.roundRect(-u * 3.5, -u * 4.4, u * 7.0, u * 5.0, u * 1.3);
  ctx.fill();
  ctx.stroke();

  // Draped woven wool poncho / capelet
  ctx.fillStyle = outfit.poncho;
  ctx.beginPath();
  ctx.moveTo(-u * 3.0, -u * 8.8);
  ctx.lineTo(u * 3.0, -u * 8.8);
  ctx.lineTo(u * 4.8, -u * 2.2);
  ctx.quadraticCurveTo(0, -u * 0.8, -u * 4.8, -u * 2.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Woven accent stripe near poncho hem
  ctx.strokeStyle = outfit.ponchoTrim;
  ctx.lineWidth = Math.max(0.9, u * 0.85);
  ctx.beginPath();
  ctx.moveTo(-u * 4.2, -u * 3.2);
  ctx.quadraticCurveTo(0, -u * 2.0, u * 4.2, -u * 3.2);
  ctx.stroke();

  // Cozy knotted scarf collar
  ctx.fillStyle = outfit.scarf;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw * 0.85;
  ctx.beginPath();
  ctx.roundRect(-u * 3.2, -u * 9.5, u * 6.4, u * 1.8, u * 0.8);
  ctx.fill();
  ctx.stroke();

  // ---- 3. Head & Wide-Brimmed Ranger Hat with Wildflower Sprig ----
  const headY = -u * 13.6;
  ctx.fillStyle = outfit.skin;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.arc(0, headY, u * 3.85, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (backView) {
    ctx.fillStyle = outfit.hair;
    ctx.beginPath();
    ctx.arc(0, headY - u * 0.2, u * 3.9, Math.PI * 0.82, Math.PI * 2.18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillStyle = outfit.hair;
    ctx.beginPath();
    ctx.arc(-u * 2.5, headY - u * 0.5, u * 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(u * 0.9, headY - u * 0.1, u * 0.5, 0, Math.PI * 2);
    ctx.arc(u * 2.5, headY - u * 0.1, u * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(222, 114, 102, 0.40)';
    ctx.beginPath();
    ctx.ellipse(u * 0.4, headY + u * 1.1, u * 0.78, u * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.75, lw * 0.7);
    ctx.beginPath();
    ctx.arc(u * 1.7, headY + u * 0.95, u * 0.85, 0.15, Math.PI - 0.15);
    ctx.stroke();
  }

  // Wide-brimmed felt meadow hat
  ctx.fillStyle = outfit.hat;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.ellipse(0, headY - u * 2.3, u * 6.5, u * 2.0, -0.04, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, headY - u * 2.6, u * 3.5, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Hat band + cheerful wildflower tucked in brim!
  ctx.strokeStyle = outfit.hatBand;
  ctx.lineWidth = Math.max(1.0, u * 0.9);
  ctx.beginPath();
  ctx.moveTo(-u * 3.2, headY - u * 2.8);
  ctx.lineTo(u * 3.2, headY - u * 2.8);
  ctx.stroke();
  ctx.fillStyle = outfit.flower;
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(0.65, lw * 0.65);
  ctx.beginPath();
  ctx.arc(u * 2.6, headY - u * 3.4, u * 1.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // ---- 4. Front Arm & Carved Shepherd's Crook / Foraging Basket / Dusk Lantern ----
  const frontArmSwing = walking ? stride * 0.30 : Math.sin(timeSec * 2.5 + phase * 3) * 0.12;
  ctx.save();
  ctx.translate(u * 2.9, -u * 6.2);
  ctx.rotate(frontArmSwing);
  ctx.strokeStyle = ink;
  ctx.lineWidth = u * 2.4;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(u * 2.3, u * 3.5);
  ctx.stroke();
  ctx.strokeStyle = outfit.tunic;
  ctx.lineWidth = u * 1.3;
  ctx.stroke();
  ctx.fillStyle = outfit.skin;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw * 0.85;
  ctx.beginPath();
  ctx.arc(u * 2.5, u * 3.7, u * 1.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.translate(u * 2.7, u * 4.0);
  if (carryLantern) {
    ctx.strokeStyle = '#5c4324';
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.arc(0, u * 0.4, u * 1.2, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = '#ffe58f';
    ctx.strokeStyle = ink;
    ctx.beginPath();
    ctx.roundRect(-u * 1.4, u * 0.8, u * 2.8, u * 3.3, u * 0.6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#8c6230';
    ctx.fillRect(-u * 1.7, u * 0.4, u * 3.4, u * 0.75);
    ctx.fillRect(-u * 1.6, u * 3.8, u * 3.2, u * 0.7);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, u * 2.3, u * 0.65, 0, Math.PI * 2);
    ctx.fill();
  } else if (tool === 'forage_basket') {
    // Cozy wicker herb & berry foraging basket!
    ctx.fillStyle = '#c99754';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.moveTo(-u * 2.1, u * 0.4);
    ctx.lineTo(u * 2.1, u * 0.4);
    ctx.lineTo(u * 1.5, u * 3.4);
    ctx.lineTo(-u * 1.5, u * 3.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Fresh herbs & wild berries peeking over rim
    ctx.fillStyle = '#4e8a4a';
    ctx.beginPath();
    ctx.arc(-u * 0.8, u * 0.1, u * 0.9, 0, Math.PI * 2);
    ctx.arc(u * 0.9, u * 0.1, u * 0.85, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c94162';
    ctx.beginPath();
    ctx.arc(0, -u * 0.25, u * 0.85, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    // Classic tall carved wooden shepherd's crook with curved hook!
    ctx.rotate(-0.14);
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(1.9, u * 1.55);
    ctx.beginPath();
    ctx.moveTo(0, u * 5.2);
    ctx.lineTo(0, -u * 9.8);
    ctx.arc(u * 1.9, -u * 9.8, u * 1.9, Math.PI, 0.2, false);
    ctx.stroke();
    ctx.strokeStyle = '#9e6b3b';
    ctx.lineWidth = Math.max(1.0, u * 0.88);
    ctx.stroke();
  }
  ctx.restore();
  ctx.restore();
  ctx.restore();
}

/**
 * Official 12-farmer roster faithfully adapted from Artazen (`artazen-site`).
 * Every farmer carries their exact name, hair & headgear silhouette, color palette,
 * outfit structure, farm specialty affinities, and signature held prop.
 */
export const ARTAZEN_FARMERS = [
  {
    id: 'farmer_flora_green',
    name: 'Flora Green',
    shortName: 'Flora',
    specialty: 'Herb & Orchard',
    farms: ['orchard', 'mushroom', 'flower', 'vineyard'],
    defaultTool: 'herb_basket',
    toolLabel: 'Herb & Flower Basket',
    skin: '#c8844c',
    skinShade: '#ab6935',
    cheek: 'rgba(222, 112, 92, 0.34)',
    hair: '#5c2614',
    hairLight: '#823b20',
    hairStyle: 'curly_bandana',
    hatColor: '#2f7a7a',
    hatAccent: '#63b4ac',
    outfitStyle: 'overalls',
    shirt: '#efe4cc',
    shirtShade: '#d9cbb0',
    main: '#465d43',
    mainDark: '#334631',
    pants: '#465d43',
    boot: '#7a4d2a',
    bootDark: '#57351b',
    daisyClasp: true,
  },
  {
    id: 'farmer_milo_meadows',
    name: 'Milo Meadows',
    shortName: 'Milo',
    specialty: 'Goat & Chicken',
    farms: ['dairy', 'pumpkin', 'orchard'],
    defaultTool: 'baby_lamb',
    toolLabel: 'Fluffy Baby Lamb',
    skin: '#d99b66',
    skinShade: '#bc7d4a',
    cheek: 'rgba(226, 118, 96, 0.32)',
    hair: '#703d1f',
    hairLight: '#96562e',
    hairStyle: 'newsboy_curls',
    hatColor: '#dfd2ae',
    hatAccent: '#bfa97e',
    outfitStyle: 'overalls',
    shirt: '#cb8e30',
    shirtShade: '#a6701d',
    main: '#523726',
    mainDark: '#3c271a',
    pants: '#523726',
    boot: '#764b2b',
    bootDark: '#54341c',
    strapClip: '#496a42',
  },
  {
    id: 'farmer_corro_creamer',
    name: 'Corro Creamer',
    shortName: 'Corro',
    specialty: 'Goat & Dairy',
    farms: ['dairy', 'vegetable', 'orchard'],
    defaultTool: 'milk_pail',
    toolLabel: 'Steel Milk Churn',
    skin: '#ba743e',
    skinShade: '#9b5c2b',
    cheek: 'rgba(206, 102, 78, 0.28)',
    hair: '#261913',
    hairLight: '#452e22',
    hairStyle: 'flatcap_curls',
    hatColor: '#daa13e',
    hatAccent: '#b47d22',
    glasses: '#c89b44',
    outfitStyle: 'apron_vest',
    shirt: '#4b667c',
    shirtShade: '#384f62',
    vest: '#994722',
    main: '#495a39',
    mainDark: '#364429',
    pants: '#34495a',
    boot: '#7a4d2a',
    bootDark: '#56351c',
  },
  {
    id: 'farmer_sunny_vale',
    name: 'Sunny Vale',
    shortName: 'Sunny',
    specialty: 'Flower & Honey',
    farms: ['flower', 'honey', 'orchard'],
    defaultTool: 'sunflower_bouquet',
    toolLabel: 'Sunflower Bouquet',
    skin: '#ca823e',
    skinShade: '#ac6829',
    cheek: 'rgba(224, 116, 86, 0.3)',
    hair: '#221c18',
    hairLight: '#e8e4da',
    hairStyle: 'sunhat_veil_curls',
    hatColor: '#e0be68',
    hatAccent: '#efe1c2',
    outfitStyle: 'apron_clean',
    shirt: '#5480a2',
    shirtShade: '#3f6786',
    main: '#bc7f2d',
    mainDark: '#99641d',
    pants: '#4e5b41',
    boot: '#6f4628',
    bootDark: '#4f301a',
  },
  {
    id: 'farmer_rowan_appleby',
    name: 'Rowan Appleby',
    shortName: 'Rowan',
    specialty: 'Orchard & Vegetable',
    farms: ['orchard', 'vegetable', 'vineyard', 'pumpkin'],
    defaultTool: 'apple_crate',
    toolLabel: 'Apple & Pear Crate',
    skin: '#ce8b4f',
    skinShade: '#b07038',
    cheek: 'rgba(218, 112, 86, 0.25)',
    hair: '#2c1b12',
    hairLight: '#4e3222',
    hairStyle: 'curly_undercut',
    outfitStyle: 'chore_jacket',
    shirt: '#ede3cc',
    shirtShade: '#d5c7ab',
    main: '#3c533a',
    mainDark: '#2b3e2a',
    accent: '#c9a04e',
    pants: '#2f4865',
    boot: '#6c4427',
    bootDark: '#4c2e19',
  },
  {
    id: 'farmer_sage_bell',
    name: 'Sage Bell',
    shortName: 'Sage',
    specialty: 'Herb & Flower',
    farms: ['flower', 'mushroom', 'vineyard', 'vegetable'],
    defaultTool: 'lavender_bundle',
    toolLabel: 'Lavender & Sage Sheaf',
    skin: '#9d5e31',
    skinShade: '#7e4923',
    cheek: 'rgba(196, 102, 84, 0.28)',
    hair: '#3e3c38',
    hairLight: '#c4c2bc',
    hairStyle: 'salt_pepper_locs',
    hatAccent: '#8d66b8',
    glasses: '#d4ab54',
    outfitStyle: 'apron_vest',
    shirt: '#ecdcb8',
    shirtShade: '#d5c29a',
    vest: '#2f5652',
    main: '#9d7c97',
    mainDark: '#7c5f77',
    pants: '#3d4b3b',
    boot: '#6a4226',
    bootDark: '#4a2d18',
  },
  {
    id: 'farmer_tess_maker',
    name: 'Tess Maker',
    shortName: 'Tess',
    specialty: 'Craft & Market',
    farms: ['orchard', 'vineyard', 'pumpkin', 'dairy'],
    defaultTool: 'birdhouse_mallet',
    toolLabel: 'Birdhouse & Mallet',
    skin: '#e0a36c',
    skinShade: '#c38651',
    cheek: 'rgba(226, 120, 96, 0.26)',
    hair: '#1e1c1c',
    hairLight: '#f2f0ea',
    hairStyle: 'pixie_white_streak',
    outfitStyle: 'carpenter_jacket_apron',
    shirt: '#9e3524',
    shirtShade: '#7d2618',
    jacket: '#2d5c62',
    main: '#c6a074',
    mainDark: '#a58056',
    pants: '#533d2b',
    boot: '#754929',
    bootDark: '#52321a',
  },
  {
    id: 'farmer_clover_reed',
    name: 'Clover Reed',
    shortName: 'Clover',
    specialty: 'Flower & Orchard',
    farms: ['flower', 'orchard', 'vegetable'],
    defaultTool: 'watering_can',
    toolLabel: 'Galvanized Watering Can',
    skin: '#e4ab77',
    skinShade: '#c98e5a',
    cheek: 'rgba(232, 122, 102, 0.34)',
    hair: '#7d401e',
    hairLight: '#a65c2e',
    hairStyle: 'high_bun_ribbon',
    hatColor: '#8eb4b2',
    hatAccent: '#fff6da',
    outfitStyle: 'buttoned_vest',
    shirt: '#c4d5df',
    shirtShade: '#a4b8c6',
    main: '#576d39',
    mainDark: '#425529',
    pants: '#45503b',
    boot: '#764927',
    bootDark: '#543219',
  },
  {
    id: 'farmer_bea_honeywell',
    name: 'Bea Honeywell',
    shortName: 'Bea',
    specialty: 'Honey & Craft',
    farms: ['honey', 'flower', 'orchard', 'vineyard'],
    defaultTool: 'honey_jar',
    toolLabel: 'Golden Honey Jar',
    skin: '#d5914e',
    skinShade: '#b87636',
    cheek: 'rgba(224, 118, 88, 0.28)',
    hair: '#dedcd6',
    hairLight: '#f4f3ef',
    hairStyle: 'silver_bob_sunhat',
    hatColor: '#e2b23d',
    hatAccent: '#eee2c2',
    outfitStyle: 'apron_clean',
    shirt: '#265160',
    shirtShade: '#1c3e4a',
    main: '#c78825',
    mainDark: '#a26b17',
    pants: '#244b59',
    boot: '#754a29',
    bootDark: '#53331b',
  },
  {
    id: 'farmer_june_berry',
    name: 'June Berry',
    shortName: 'June',
    specialty: 'Orchard & Market',
    farms: ['orchard', 'pumpkin', 'flower', 'vineyard'],
    defaultTool: 'berry_basket',
    toolLabel: 'Strawberry & Blueberry Basket',
    skin: '#e09e68',
    skinShade: '#c4824d',
    cheek: 'rgba(234, 118, 110, 0.36)',
    hair: '#e68989',
    hairLight: '#f5b2b2',
    hairStyle: 'long_pink_cap',
    hatColor: '#48647c',
    hatAccent: '#344c61',
    outfitStyle: 'apron_clean',
    shirt: '#405e3f',
    shirtShade: '#304930',
    main: '#c58f49',
    mainDark: '#a47232',
    pants: '#354d56',
    boot: '#754a29',
    bootDark: '#53331b',
    satchel: '#6f4224',
  },
  {
    id: 'farmer_poppy_lane',
    name: 'Poppy Lane',
    shortName: 'Poppy',
    specialty: 'Vegetable & Chicken',
    farms: ['vegetable', 'pumpkin', 'dairy', 'flower'],
    defaultTool: 'egg_veg_basket',
    toolLabel: 'Eggs & Garden Harvest Basket',
    skin: '#e19d64',
    skinShade: '#c4804a',
    cheek: 'rgba(234, 116, 94, 0.38)',
    hair: '#b8481c',
    hairLight: '#dc6832',
    hairStyle: 'twin_braids',
    outfitStyle: 'overalls',
    shirt: '#f0e5ce',
    shirtShade: '#d8cab0',
    neckerchief: '#ae3422',
    main: '#5d7e8e',
    mainDark: '#476372',
    pants: '#5d7e8e',
    boot: '#794d2a',
    bootDark: '#56351b',
  },
  {
    id: 'farmer_wren_fields',
    name: 'Wren Fields',
    shortName: 'Wren',
    specialty: 'Any Farm · All-Rounder',
    farms: ['orchard', 'vegetable', 'flower', 'vineyard', 'mushroom', 'dairy', 'pumpkin', 'honey'],
    defaultTool: 'shoulder_shovel',
    toolLabel: 'Garden Shovel',
    skin: '#c57f46',
    skinShade: '#a76531',
    cheek: 'rgba(218, 110, 86, 0.3)',
    hair: '#372116',
    hairLight: '#5a3826',
    hairStyle: 'long_curls_cap',
    hatColor: '#407574',
    hatAccent: '#2e5958',
    outfitStyle: 'patchwork_jacket',
    shirt: '#eae0c8',
    shirtShade: '#d2c4a8',
    main: '#2e578c',
    mainDark: '#3f5c45',
    accent: '#916e49',
    pants: '#495841',
    boot: '#724727',
    bootDark: '#503018',
    satchel: '#7c5130',
  },
];

export const ARTAZEN_FARMER_BY_ID = Object.fromEntries(
  ARTAZEN_FARMERS.map((f) => [f.id, f])
);

/**
 * Draws a shaped, directional storybook farm boot (Front rounded toe + laces,
 * Side profile L-boot with heel & instep, Back heel counter + sole peek when stepping).
 */
function drawArtazenBoot(ctx, bx, by, u, lw, ink, fill, darkFill, opts = {}) {
  const {
    backView = false,
    sideBlend = 0,
    sideSign = 1,
    liftFrac = 0,
    stepDir = 0, // >0 front foot stepping forward, <0 back foot pushing off
    shinAngle = 0, // leg angle from vertical so ankle connects smoothly to trouser
    tallBoots = false,
    depthShade = 0,
  } = opts;

  const topY = tallBoots ? -u * 2.48 : -u * 1.42;
  const soleY = u * 1.12;

  ctx.save();
  ctx.translate(bx, by);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const traceAndFinish = (buildPath, drawDetails) => {
    buildPath();
    ctx.fillStyle = fill;
    ctx.fill();

    ctx.save();
    ctx.clip();
    if (depthShade > 0) {
      ctx.fillStyle = `rgba(30, 18, 10, ${depthShade.toFixed(2)})`;
      ctx.fillRect(-u * 4, topY - u, u * 8, u * 6);
    }
    drawDetails();
    if (tallBoots) {
      ctx.fillStyle = 'rgba(255, 245, 224, 0.16)';
      ctx.fillRect(-u * 3.5, topY, u * 7, u * 0.64);
      ctx.strokeStyle = 'rgba(34, 19, 11, 0.40)';
      ctx.lineWidth = Math.max(0.75, lw * 0.65);
      ctx.beginPath();
      ctx.moveTo(-u * 3, topY + u * 0.64);
      ctx.lineTo(u * 3, topY + u * 0.64);
      ctx.stroke();
    }
    ctx.restore();

    buildPath();
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.stroke();
  };

  if (sideBlend >= 0.45) {
    // ---- SIDE PROFILE BOOT (storybook rounded-toe work boot with heel, curved instep & grounded sole) ----
    const toeX = u * (1.88 + 0.64 * sideBlend);
    const heelX = -u * 1.32;
    // Subtle natural walk pitch: front foot lifts toe slightly, trailing foot pushes off
    const pitch = stepDir > 0.1 ? -0.10 * liftFrac : stepDir < -0.1 ? 0.08 * liftFrac : 0;
    const totalRot = pitch + Math.max(-0.22, Math.min(0.22, shinAngle * 0.32));
    if (Math.abs(totalRot) > 0.005) ctx.rotate(totalRot);

    const buildSidePath = () => {
      ctx.beginPath();
      ctx.moveTo(-u * 1.06, topY);
      ctx.quadraticCurveTo(-u * 1.26, -u * 0.15, heelX, u * 0.62);
      ctx.quadraticCurveTo(heelX, soleY, -u * 0.90, soleY);
      // Grounded heel -> subtle arch curve -> gently curved forefoot sole
      ctx.lineTo(-u * 0.24, soleY);
      ctx.quadraticCurveTo(0, soleY - u * 0.12, u * 0.34, soleY);
      ctx.lineTo(toeX - u * 0.64, soleY);
      // Friendly plump rounded storybook leather toe dome
      ctx.bezierCurveTo(
        toeX + u * 0.04, soleY,
        toeX + u * 0.12, u * 0.14,
        toeX - u * 0.46, -u * 0.22
      );
      // Smooth curved instep rising cleanly into ankle
      ctx.quadraticCurveTo(u * 0.92, -u * 0.44, u * 0.88, topY);
      ctx.quadraticCurveTo(0, topY - u * 0.18, -u * 1.06, topY);
      ctx.closePath();
    };

    traceAndFinish(buildSidePath, () => {
      // Grounded dark outsole + distinct sturdy heel block
      ctx.fillStyle = darkFill;
      ctx.fillRect(-u * 2, soleY - u * 0.38, u * 5.6, u * 0.80);
      ctx.fillStyle = 'rgba(22, 12, 7, 0.46)';
      ctx.fillRect(-u * 2, soleY - u * 0.36, u * 5.6, u * 0.78);
      ctx.fillRect(-u * 2, soleY - u * 0.54, u * 1.86, u * 0.94);

      // Subtle toe-cap stitch arc + warm leather highlight
      ctx.strokeStyle = 'rgba(34, 19, 11, 0.26)';
      ctx.lineWidth = Math.max(0.7, lw * 0.56);
      ctx.beginPath();
      ctx.moveTo(toeX - u * 1.06, soleY - u * 0.34);
      ctx.quadraticCurveTo(toeX - u * 0.86, u * 0.12, toeX - u * 0.46, -u * 0.22);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 245, 224, 0.30)';
      ctx.lineWidth = Math.max(0.8, lw * 0.65);
      ctx.beginPath();
      ctx.arc(toeX - u * 0.74, u * 0.34, u * 0.46, -Math.PI * 0.74, -Math.PI * 0.16);
      ctx.stroke();
    });
  } else if (backView) {
    // ---- BACK VIEW BOOT (plump rounded heel counter, back seam & dark oval sole peek when stepping) ----
    ctx.rotate(sideSign * (0.04 + 0.04 * liftFrac));
    const topHalf = u * 1.02;
    const heelHalf = u * 1.38;

    const buildBackPath = () => {
      ctx.beginPath();
      ctx.moveTo(-topHalf, topY);
      ctx.bezierCurveTo(-u * 1.24, -u * 0.16, -heelHalf, u * 0.36, -u * 1.18, u * 0.86);
      ctx.quadraticCurveTo(-u * 0.96, soleY + u * 0.06, 0, soleY + u * 0.06);
      ctx.quadraticCurveTo(u * 0.96, soleY + u * 0.06, u * 1.18, u * 0.86);
      ctx.bezierCurveTo(heelHalf, u * 0.36, u * 1.24, -u * 0.16, topHalf, topY);
      ctx.quadraticCurveTo(0, topY - u * 0.16, -topHalf, topY);
      ctx.closePath();
    };

    traceAndFinish(buildBackPath, () => {
      // Visible dark heel base; lifts smoothly to reveal rounded oval boot sole mid-stride!
      const soleTop = soleY - u * (0.44 + liftFrac * 0.68);
      ctx.fillStyle = darkFill;
      ctx.beginPath();
      ctx.ellipse(0, soleTop + u * 0.54, heelHalf * 1.04, u * (0.56 + liftFrac * 0.46), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(22, 12, 7, 0.48)';
      ctx.beginPath();
      ctx.ellipse(0, soleTop + u * 0.56, heelHalf * 1.02, u * (0.54 + liftFrac * 0.44), 0, 0, Math.PI * 2);
      ctx.fill();

      // Subtle vertical back heel seam + soft curved heel counter highlight
      ctx.strokeStyle = 'rgba(34, 19, 11, 0.34)';
      ctx.lineWidth = Math.max(0.7, lw * 0.56);
      ctx.beginPath();
      ctx.moveTo(0, topY + u * 0.18);
      ctx.lineTo(0, soleTop + u * 0.02);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 245, 224, 0.18)';
      ctx.lineWidth = Math.max(0.65, lw * 0.5);
      ctx.beginPath();
      ctx.arc(0, u * 0.20, u * 0.82, -Math.PI * 0.78, -Math.PI * 0.22);
      ctx.stroke();
    });
  } else {
    // ---- FRONT VIEW BOOT (soft natural outward stance, plump rounded toe box, curved sole & laces) ----
    ctx.rotate(sideSign * (0.10 + 0.04 * liftFrac));
    const leftW = sideSign < 0 ? u * 1.68 : u * 1.44;
    const rightW = sideSign > 0 ? u * 1.68 : u * 1.44;
    const topHalf = u * 1.02;

    const buildFrontPath = () => {
      ctx.beginPath();
      ctx.moveTo(-topHalf, topY);
      ctx.bezierCurveTo(-u * 1.20, -u * 0.22, -leftW, u * 0.16, -leftW * 0.90, u * 0.80);
      ctx.quadraticCurveTo(-leftW * 0.72, soleY + u * 0.08, 0, soleY + u * 0.08);
      ctx.quadraticCurveTo(rightW * 0.72, soleY + u * 0.08, rightW * 0.90, u * 0.80);
      ctx.bezierCurveTo(rightW, u * 0.16, u * 1.20, -u * 0.22, topHalf, topY);
      ctx.quadraticCurveTo(0, topY - u * 0.18, -topHalf, topY);
      ctx.closePath();
    };

    traceAndFinish(buildFrontPath, () => {
      // Grounded dark outsole curving gently beneath the toe box
      ctx.fillStyle = darkFill;
      ctx.beginPath();
      ctx.ellipse(0, soleY + u * 0.16, u * 1.95, u * 0.54, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(22, 12, 7, 0.44)';
      ctx.beginPath();
      ctx.ellipse(0, soleY + u * 0.18, u * 1.92, u * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();

      // Plump rounded toe-box highlight across the front dome
      ctx.strokeStyle = 'rgba(255, 245, 224, 0.30)';
      ctx.lineWidth = Math.max(0.8, lw * 0.65);
      ctx.beginPath();
      ctx.arc(sideSign * u * 0.08, u * 0.48, u * 0.76, -Math.PI * 0.76, -Math.PI * 0.24);
      ctx.stroke();

      // Two tidy tiny boot-lace bars across the front instep
      ctx.strokeStyle = 'rgba(34, 19, 11, 0.34)';
      ctx.lineWidth = Math.max(0.7, lw * 0.56);
      for (const ly of [-u * 0.62, -u * 0.24]) {
        ctx.beginPath();
        ctx.moveTo(-u * 0.42, ly);
        ctx.lineTo(u * 0.42, ly);
        ctx.stroke();
      }
    });
  }

  ctx.restore();
}

/**
 * Draws any of the 12 official Artazen Farmers (`ARTAZEN_FARMERS`) in our unified
 * storybook 40°/30° orthographic style, preserving every character's iconic hair,
 * headgear, outfit silhouette, and signature held prop (plus glowing Dusk Lantern at night).
 */
function drawArtazenFarmer(ctx, sx, sy, scale, palette, spec, opts) {
  const {
    facing = 1,
    backView = false,
    profileAmt = 0.5,
    strideAmp = 1,
    tool = spec.defaultTool,
    walkCycle = 0,
    state = 'walking',
    timeSec = 0,
    phase = 0,
    night = false,
    forceLantern = false,
    opacity = 1,
  } = opts;

  const ink = palette.ink;
  const u = scale * 0.056 * (0.9 + 0.1 * opacity);
  const walking = state === 'walking' || state === 'entering' || state === 'exiting';
  const yielding = state === 'yielding';
  const wavingHello = yielding && opts.waving === true;
  const amp = walking ? Math.max(0, Math.min(1, strideAmp)) : 0;
  const prof = Math.max(0, Math.min(1, profileAmt));
  const stride = walking ? Math.sin(walkCycle) * amp : 0;
  const bob = walking
    ? Math.abs(Math.cos(walkCycle)) * u * 1.0 * amp
    : Math.sin(timeSec * 2.1 + phase * 7) * u * 0.32;
  const tendLean = !walking && !yielding ? Math.sin(timeSec * 2.1 + phase * 5) * 0.055 + 0.04 : 0;
  const carryLantern = night || forceLantern;
  const lw = Math.max(1.0, Math.min(3.2, u * 0.56));

  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.translate(sx, sy);

  // Soft warm dusk lantern pool on the path ground beneath the farmer
  if (carryLantern) {
    const glowR = u * 18;
    const grd = ctx.createRadialGradient(facing * u * 3.5, -u * 1, 1, facing * u * 3.5, -u * 1, glowR);
    grd.addColorStop(0, 'rgba(255, 224, 138, 0.34)');
    grd.addColorStop(0.55, 'rgba(255, 198, 96, 0.14)');
    grd.addColorStop(1, 'rgba(255, 190, 80, 0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.ellipse(facing * u * 3.5, -u * 0.5, glowR, glowR * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ground contact shadow
  ctx.fillStyle = palette.shadow;
  ctx.beginPath();
  ctx.ellipse(u * 0.5 * prof, u * 0.7, u * (5.2 + 0.6 * prof), u * 2.55, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(facing, 1);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // ---- 1. Boots & Lower Legs (directional shaped boots + angle-accurate stride!) ----
  const sideBlend = Math.max(0, Math.min(1, (prof - 0.38) / 0.44));
  const hipHalf = u * (1.78 - 0.52 * prof);
  const stepX = stride * u * (0.32 + 1.72 * prof);
  const stepY = stride * u * (1 - prof) * 0.58;
  const liftFracA = Math.max(0, -stride);
  const liftFracB = Math.max(0, stride);
  const liftA = liftFracA * u * (0.92 + 0.22 * prof);
  const liftB = liftFracB * u * (0.92 + 0.22 * prof);

  const bootA = {
    hipX: -hipHalf,
    bx: -hipHalf - stepX,
    by: -u * 1.0 - stepY - liftA,
    depth: -stepY - (backView ? 0.1 : 0.2),
    sideSign: -1,
    liftFrac: liftFracA,
    bFill: sideBlend >= 0.45 ? spec.bootDark : spec.boot,
    depthShade: sideBlend >= 0.45 ? 0 : Math.max(0, -stepY / (u * 0.9)) * 0.18,
  };
  const bootB = {
    hipX: hipHalf,
    bx: hipHalf + stepX,
    by: -u * 0.92 + stepY - liftB,
    depth: stepY + (backView ? -0.1 : 0.2),
    sideSign: 1,
    liftFrac: liftFracB,
    bFill: spec.boot,
    depthShade: sideBlend >= 0.45 ? 0 : Math.max(0, stepY / (u * 0.9)) * 0.18,
  };
  const orderedBoots = bootA.depth <= bootB.depth ? [bootA, bootB] : [bootB, bootA];
  const tallBoots = spec.id === 'farmer_clover_reed';

  for (const { hipX, bx, by, bFill, sideSign, liftFrac, depthShade } of orderedBoots) {
    const legTopX = hipX * 0.78;
    const legTopY = -u * 4.4 - bob;
    const legBotY = by - (tallBoots ? u * 2.15 : u * 1.50);
    const shinAngle = Math.atan2(legTopX - bx, legBotY - legTopY);
    const stepDir = bx - hipX;

    if (tallBoots) {
      // Tall boots sit cleanly OVER slim trouser legs
      ctx.strokeStyle = ink;
      ctx.lineWidth = u * 2.72;
      ctx.beginPath();
      ctx.moveTo(legTopX, legTopY);
      ctx.lineTo(bx, legBotY);
      ctx.stroke();
      ctx.strokeStyle = spec.pants;
      ctx.lineWidth = u * 1.72;
      ctx.stroke();

      drawArtazenBoot(ctx, bx, by, u, lw, ink, bFill, spec.bootDark, {
        backView,
        sideBlend,
        sideSign,
        liftFrac,
        stepDir,
        shinAngle,
        tallBoots: true,
        depthShade,
      });
    } else {
      // Standard farm boots tuck neatly UNDER a crisp trouser cuff!
      drawArtazenBoot(ctx, bx, by, u, lw, ink, bFill, spec.bootDark, {
        backView,
        sideBlend,
        sideSign,
        liftFrac,
        stepDir,
        shinAngle,
        tallBoots: false,
        depthShade,
      });

      ctx.strokeStyle = ink;
      ctx.lineWidth = u * 2.72;
      ctx.beginPath();
      ctx.moveTo(legTopX, legTopY);
      ctx.lineTo(bx, legBotY);
      ctx.stroke();
      ctx.strokeStyle = spec.pants;
      ctx.lineWidth = u * 1.72;
      ctx.stroke();
    }
  }

  // ---- 2. Torso & Outfit ----
  ctx.save();
  ctx.translate(0, -u * 3.2 - bob);
  ctx.rotate(tendLean);

  // Back hair layer (long hair flowing behind the shoulders in front/side views;
  // in backView the full back hair renders cleanly on top of the head & upper back!)
  if (
    !backView &&
    (spec.hairStyle === 'salt_pepper_locs' ||
      spec.hairStyle === 'long_pink_cap' ||
      spec.hairStyle === 'long_curls_cap' ||
      spec.hairStyle === 'curly_bandana' ||
      spec.hairStyle === 'twin_braids')
  ) {
    ctx.fillStyle = spec.hair;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.95;
    if (spec.hairStyle === 'curly_bandana') {
      // Flora's cohesive scalloped curly auburn hair (balanced framing in front, bouncy ponytail puff in side!)
      const buildFloraBackHair = () => {
        ctx.beginPath();
        if (sideBlend >= 0.45) {
          // Sculpted bouncy curly ponytail cloud cascading behind bandana knot (zero internal crossing seams!)
          ctx.moveTo(-u * 1.8, -u * 12.9);
          ctx.bezierCurveTo(-u * 4.4, -u * 14.0, -u * 6.9, -u * 12.6, -u * 6.8, -u * 10.6);
          ctx.bezierCurveTo(-u * 7.5, -u * 9.3, -u * 6.8, -u * 7.5, -u * 5.2, -u * 7.2);
          ctx.bezierCurveTo(-u * 4.2, -u * 6.3, -u * 2.4, -u * 6.8, -u * 1.8, -u * 8.2);
          ctx.closePath();
        } else {
          // Balanced soft curly shoulder-framing cloud behind neck in front view
          ctx.moveTo(-u * 3.4, -u * 12.6);
          ctx.bezierCurveTo(-u * 4.8, -u * 11.4, -u * 4.8, -u * 9.0, -u * 3.6, -u * 7.8);
          ctx.quadraticCurveTo(-u * 2.2, -u * 7.2, 0, -u * 7.6);
          ctx.quadraticCurveTo(u * 2.2, -u * 7.2, u * 3.6, -u * 7.8);
          ctx.bezierCurveTo(u * 4.8, -u * 9.0, u * 4.8, -u * 11.4, u * 3.4, -u * 12.6);
          ctx.closePath();
        }
      };
      buildFloraBackHair();
      ctx.fillStyle = spec.hair;
      ctx.fill();

      ctx.save();
      ctx.clip();
      // Subtle lower curl shadow + warm auburn curl-shine arcs inside silhouette
      ctx.fillStyle = 'rgba(36, 12, 5, 0.20)';
      ctx.fillRect(-u * 8, -u * 8.8, u * 16, u * 3);
      ctx.strokeStyle = spec.hairLight;
      ctx.lineWidth = lw * 0.72;
      if (sideBlend >= 0.45) {
        ctx.beginPath();
        ctx.arc(-u * 4.8, -u * 11.1, u * 1.35, Math.PI * 0.9, Math.PI * 1.65);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(-u * 5.3, -u * 8.9, u * 1.10, Math.PI * 0.75, Math.PI * 1.45);
        ctx.stroke();
      } else {
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(side * u * 3.4, -u * 9.5, u * 0.95, side > 0 ? -0.4 : Math.PI - 0.5, side > 0 ? 0.8 : Math.PI + 0.6);
          ctx.stroke();
        }
      }
      ctx.restore();

      buildFloraBackHair();
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw * 0.95;
      ctx.stroke();
    } else if (spec.hairStyle === 'long_pink_cap') {
      // June's lush wavy strawberry-pink hair cascading down back
      ctx.beginPath();
      ctx.moveTo(-u * 3.2, -u * 13.4);
      ctx.quadraticCurveTo(-u * 6.4, -u * 9.8, -u * 5.2, -u * 5.2);
      ctx.quadraticCurveTo(-u * 2.6, -u * 4.2, u * 1.2, -u * 6.0);
      ctx.quadraticCurveTo(u * 4.4, -u * 9.2, u * 3.2, -u * 13.0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = spec.hairLight;
      ctx.lineWidth = lw * 0.7;
      ctx.beginPath();
      ctx.moveTo(-u * 4.2, -u * 10.6);
      ctx.quadraticCurveTo(-u * 4.9, -u * 8.2, -u * 3.8, -u * 6.2);
      ctx.stroke();
    } else if (spec.hairStyle === 'salt_pepper_locs') {
      // Sage's cascading salt-and-pepper locs
      ctx.beginPath();
      ctx.roundRect(-u * 5.0, -u * 13.6, u * 9.4, u * 8.4, u * 3.2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = spec.hairLight;
      ctx.lineWidth = lw * 0.75;
      for (const lx of [-3.6, -1.8, 0.4, 2.2]) {
        ctx.beginPath();
        ctx.moveTo(u * lx, -u * 12.6);
        ctx.lineTo(u * (lx - 0.5), -u * 6.0);
        ctx.stroke();
      }
    } else if (spec.hairStyle === 'long_curls_cap') {
      // Wren's dark wavy curls flowing below her cap
      ctx.beginPath();
      ctx.moveTo(-u * 3.8, -u * 13.0);
      ctx.quadraticCurveTo(-u * 5.8, -u * 9.8, -u * 4.6, -u * 6.2);
      ctx.quadraticCurveTo(-u * 1.5, -u * 5.4, u * 2.6, -u * 6.6);
      ctx.quadraticCurveTo(u * 4.4, -u * 9.6, u * 3.2, -u * 12.6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (spec.hairStyle === 'twin_braids') {
      // Poppy's twin copper braids trailing neatly behind her head & shoulders in front/side views!
      for (const [bx, tilt] of [[-3.15, 0.14], [3.05, -0.14]]) {
        ctx.save();
        ctx.translate(u * bx, -u * 11.4);
        ctx.rotate(tilt);
        ctx.fillStyle = spec.hair;
        ctx.strokeStyle = ink;
        ctx.lineWidth = lw * 0.9;
        ctx.beginPath();
        ctx.roundRect(-u * 0.82, -u * 0.45, u * 1.64, u * 5.3, u * 0.76);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = spec.hairLight;
        ctx.lineWidth = lw * 0.65;
        ctx.beginPath();
        ctx.moveTo(-u * 0.48, u * 0.85);
        ctx.lineTo(u * 0.48, u * 1.35);
        ctx.moveTo(-u * 0.48, u * 2.15);
        ctx.lineTo(u * 0.48, u * 2.65);
        ctx.moveTo(-u * 0.48, u * 3.45);
        ctx.lineTo(u * 0.48, u * 3.95);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // Wren's iconic garden shovel slung behind her shoulder!
  if (tool === 'shoulder_shovel' && !carryLantern) {
    ctx.save();
    ctx.strokeStyle = ink;
    ctx.lineWidth = u * 1.7;
    ctx.beginPath();
    ctx.moveTo(-u * 7.2, -u * 11.4);
    ctx.lineTo(u * 6.8, -u * 6.2);
    ctx.stroke();
    ctx.strokeStyle = '#8b5e36';
    ctx.lineWidth = u * 0.95;
    ctx.stroke();
    // Steel spade blade over back shoulder
    ctx.fillStyle = '#7c8286';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.9;
    ctx.beginPath();
    ctx.moveTo(-u * 6.0, -u * 10.9);
    ctx.lineTo(-u * 9.2, -u * 13.2);
    ctx.quadraticCurveTo(-u * 10.4, -u * 11.6, -u * 8.4, -u * 9.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Back arm (smoothly foreshortened in front/back views)
  const armSwingScale = 0.48 + 0.52 * prof;
  const backArmSwing = wavingHello
    ? -2.1 + Math.sin(timeSec * 6.5) * 0.25
    : walking
    ? -stride * 0.38 * armSwingScale
    : -0.14;
  ctx.save();
  ctx.translate(-u * 3.2, -u * 6.6);
  ctx.rotate(backArmSwing);
  const backSleeve =
    spec.outfitStyle === 'chore_jacket' || spec.outfitStyle === 'patchwork_jacket'
      ? spec.main
      : spec.outfitStyle === 'carpenter_jacket_apron'
      ? spec.jacket
      : spec.shirt;
  ctx.strokeStyle = ink;
  ctx.lineWidth = u * 2.35;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-u * 1.45, u * 3.35);
  ctx.stroke();
  ctx.strokeStyle = backSleeve;
  ctx.lineWidth = u * 1.38;
  ctx.stroke();
  // Warm skin hand at back sleeve cuff
  ctx.fillStyle = spec.skin;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw * 0.76;
  ctx.beginPath();
  ctx.arc(-u * 1.55, u * 3.65, u * 0.84, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Base shirt torso
  ctx.fillStyle = spec.shirt;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.roundRect(-u * 3.7, -u * 8.5, u * 7.4, u * 6.8, u * 2.0);
  ctx.fill();
  ctx.stroke();

  // Outfit-specific outer garments
  if (spec.outfitStyle === 'overalls') {
    // Unified one-piece overalls silhouette (Flora Green, Milo Meadows, Poppy Lane)
    if (!backView) {
      // Inked shoulder straps rising cleanly from bib to collar
      for (const sxOff of [-1, 1]) {
        const xTop = sxOff * u * 1.92;
        const xBot = sxOff * u * 1.76;
        ctx.strokeStyle = ink;
        ctx.lineWidth = u * 1.62;
        ctx.beginPath();
        ctx.moveTo(xTop, -u * 8.38);
        ctx.lineTo(xBot, -u * 7.25);
        ctx.stroke();
        ctx.strokeStyle = spec.main;
        ctx.lineWidth = u * 0.88;
        ctx.stroke();
      }

      // Single continuous bib + lower overalls path (zero dark waist box seam!)
      const buildOverallsPath = () => {
        ctx.beginPath();
        ctx.moveTo(-u * 2.42, -u * 7.75);
        ctx.lineTo(u * 2.42, -u * 7.75);
        ctx.quadraticCurveTo(u * 2.52, -u * 6.25, u * 2.60, -u * 5.55);
        ctx.quadraticCurveTo(u * 3.68, -u * 5.45, u * 3.68, -u * 4.55);
        ctx.lineTo(u * 3.68, -u * 2.05);
        ctx.quadraticCurveTo(u * 3.68, -u * 1.05, u * 2.60, -u * 1.05);
        ctx.lineTo(-u * 2.60, -u * 1.05);
        ctx.quadraticCurveTo(-u * 3.68, -u * 1.05, -u * 3.68, -u * 2.05);
        ctx.lineTo(-u * 3.68, -u * 4.55);
        ctx.quadraticCurveTo(-u * 3.68, -u * 5.45, -u * 2.60, -u * 5.55);
        ctx.quadraticCurveTo(-u * 2.52, -u * 6.25, -u * 2.42, -u * 7.75);
        ctx.closePath();
      };
      buildOverallsPath();
      ctx.fillStyle = spec.main;
      ctx.fill();

      ctx.save();
      ctx.clip();
      // Subtle bottom/side depth shading
      ctx.fillStyle = 'rgba(18, 26, 18, 0.14)';
      ctx.fillRect(-u * 4, -u * 2.2, u * 8, u * 1.6);
      // Clean bib chest pocket + subtle waist seam stitch
      ctx.fillStyle = spec.mainDark;
      ctx.strokeStyle = 'rgba(255, 248, 226, 0.18)';
      ctx.lineWidth = Math.max(0.6, lw * 0.45);
      ctx.beginPath();
      ctx.roundRect(-u * 1.28, -u * 6.62, u * 2.56, u * 1.62, u * 0.42);
      ctx.fill();
      ctx.stroke();
      // Subtle curved hip-pocket accents
      ctx.strokeStyle = spec.mainDark;
      ctx.lineWidth = Math.max(0.75, lw * 0.55);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(side * u * 3.45, -u * 4.75, u * 1.25, side > 0 ? Math.PI * 0.55 : -0.15, side > 0 ? Math.PI * 1.05 : Math.PI * 0.45);
        ctx.stroke();
      }
      ctx.restore();

      buildOverallsPath();
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw;
      ctx.stroke();

      // Strap hardware / Flora's signature miniature daisy clasp
      if (spec.daisyClasp) {
        // Right strap brass button
        ctx.fillStyle = '#e8c468';
        ctx.strokeStyle = ink;
        ctx.lineWidth = lw * 0.52;
        ctx.beginPath();
        ctx.arc(u * 1.76, -u * 7.22, u * 0.44, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Left strap cute 5-petal cream daisy clasp with golden center!
        const dx = -u * 1.76;
        const dy = -u * 7.22;
        ctx.fillStyle = '#fff8de';
        for (let p = 0; p < 5; p++) {
          const ang = (p / 5) * Math.PI * 2 - Math.PI * 0.5;
          ctx.beginPath();
          ctx.arc(dx + Math.cos(ang) * u * 0.34, dy + Math.sin(ang) * u * 0.34, u * 0.25, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#e8ae32';
        ctx.beginPath();
        ctx.arc(dx, dy, u * 0.24, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = spec.strapClip || '#d8b256';
        ctx.strokeStyle = ink;
        ctx.lineWidth = lw * 0.52;
        for (const bxOff of [-1.76, 1.76]) {
          ctx.beginPath();
          ctx.arc(u * bxOff, -u * 7.22, u * 0.44, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
    } else {
      // Back view: crisp criss-cross X-straps over cream shirt + lower overalls with back pockets!
      for (const [x1, x2] of [[-1.85, 1.65], [1.85, -1.65]]) {
        ctx.strokeStyle = ink;
        ctx.lineWidth = u * 1.55;
        ctx.beginPath();
        ctx.moveTo(u * x1, -u * 8.32);
        ctx.lineTo(u * x2, -u * 5.25);
        ctx.stroke();
        ctx.strokeStyle = spec.main;
        ctx.lineWidth = u * 0.84;
        ctx.stroke();
      }
      ctx.fillStyle = spec.main;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.roundRect(-u * 3.65, -u * 5.55, u * 7.3, u * 4.5, u * 1.1);
      ctx.fill();
      ctx.stroke();
      // Tidy twin back pockets
      ctx.fillStyle = spec.mainDark;
      for (const px of [-2.35, 0.75]) {
        ctx.beginPath();
        ctx.roundRect(u * px, -u * 4.55, u * 1.6, u * 1.55, u * 0.35);
        ctx.fill();
      }
    }
    // Poppy Lane's signature crimson neckerchief!
    if (spec.neckerchief) {
      ctx.fillStyle = spec.neckerchief;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw * 0.78;
      ctx.beginPath();
      ctx.moveTo(-u * 1.7, -u * 8.5);
      ctx.lineTo(u * 1.7, -u * 8.5);
      ctx.lineTo(u * 0.2, -u * 6.9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  } else if (spec.outfitStyle === 'apron_vest') {
    // Vest over shirt + full front bib apron (Corro Creamer & Sage Bell)
    ctx.fillStyle = spec.vest;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.9;
    ctx.beginPath();
    ctx.roundRect(-u * 3.7, -u * 8.5, u * 7.4, u * 5.2, u * 1.6);
    ctx.fill();
    ctx.stroke();
    // Full front apron
    if (!backView) {
      ctx.fillStyle = spec.main;
      ctx.beginPath();
      ctx.roundRect(-u * 2.8, -u * 7.6, u * 5.6, u * 7.1, u * 1.0);
      ctx.fill();
      ctx.stroke();
      // Apron pocket & waist tie
      ctx.strokeStyle = spec.mainDark;
      ctx.lineWidth = lw * 0.75;
      ctx.beginPath();
      ctx.moveTo(-u * 2.8, -u * 4.5);
      ctx.lineTo(u * 2.8, -u * 4.5);
      ctx.stroke();
      ctx.strokeRect(-u * 1.5, -u * 3.6, u * 3.0, u * 1.8);
    }
  } else if (spec.outfitStyle === 'apron_clean') {
    // Clean bib apron over colored shirt (Sunny Vale, Bea Honeywell, June Berry)
    if (!backView) {
      ctx.fillStyle = spec.main;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw * 0.9;
      ctx.beginPath();
      ctx.roundRect(-u * 2.85, -u * 7.8, u * 5.7, u * 7.2, u * 1.0);
      ctx.fill();
      ctx.stroke();
      // Bib straps
      ctx.strokeStyle = spec.mainDark;
      ctx.lineWidth = u * 0.85;
      ctx.beginPath();
      ctx.moveTo(-u * 1.8, -u * 8.4);
      ctx.lineTo(-u * 1.8, -u * 7.2);
      ctx.moveTo(u * 1.8, -u * 8.4);
      ctx.lineTo(u * 1.8, -u * 7.2);
      ctx.stroke();
      // Apron pocket
      ctx.strokeStyle = spec.mainDark;
      ctx.lineWidth = lw * 0.7;
      ctx.strokeRect(-u * 1.8, -u * 3.6, u * 3.6, u * 1.9);
    }
    if (spec.satchel) {
      ctx.fillStyle = spec.satchel;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw * 0.75;
      ctx.beginPath();
      ctx.roundRect(-u * 4.2, -u * 4.2, u * 2.1, u * 2.4, u * 0.55);
      ctx.fill();
      ctx.stroke();
    }
  } else if (spec.outfitStyle === 'chore_jacket') {
    // Rowan Appleby's olive chore jacket w/ cream open shirt V & golden wheat trim!
    ctx.fillStyle = spec.main;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.roundRect(-u * 3.9, -u * 8.6, u * 7.8, u * 6.7, u * 1.8);
    ctx.fill();
    ctx.stroke();
    if (!backView) {
      ctx.fillStyle = spec.shirt;
      ctx.beginPath();
      ctx.moveTo(-u * 1.4, -u * 8.5);
      ctx.lineTo(u * 1.4, -u * 8.5);
      ctx.lineTo(u * 0.8, -u * 2.2);
      ctx.lineTo(-u * 0.8, -u * 2.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Gold wheat embroidery strokes on lapels
      ctx.strokeStyle = spec.accent;
      ctx.lineWidth = lw * 0.75;
      ctx.beginPath();
      ctx.moveTo(-u * 2.1, -u * 7.4);
      ctx.lineTo(-u * 1.7, -u * 5.2);
      ctx.moveTo(u * 2.1, -u * 7.4);
      ctx.lineTo(u * 1.7, -u * 5.2);
      ctx.stroke();
    }
  } else if (spec.outfitStyle === 'carpenter_jacket_apron') {
    // Tess Maker's teal work jacket + crimson collar + tan carpenter apron!
    ctx.fillStyle = spec.jacket;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.roundRect(-u * 3.85, -u * 8.5, u * 7.7, u * 6.0, u * 1.7);
    ctx.fill();
    ctx.stroke();
    if (!backView) {
      // Crimson shirt collar V
      ctx.fillStyle = spec.shirt;
      ctx.beginPath();
      ctx.moveTo(-u * 1.5, -u * 8.5);
      ctx.lineTo(u * 1.5, -u * 8.5);
      ctx.lineTo(0, -u * 6.6);
      ctx.closePath();
      ctx.fill();
      // Tan carpenter apron
      ctx.fillStyle = spec.main;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw * 0.88;
      ctx.beginPath();
      ctx.roundRect(-u * 2.5, -u * 7.0, u * 5.0, u * 6.7, u * 0.8);
      ctx.fill();
      ctx.stroke();
      // Waist tie & paint smudges
      ctx.fillStyle = 'rgba(72, 118, 108, 0.45)';
      ctx.beginPath();
      ctx.arc(-u * 0.8, -u * 2.2, u * 0.65, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (spec.outfitStyle === 'buttoned_vest') {
    // Clover Reed's fitted moss-olive buttoned vest + leather belt
    ctx.fillStyle = spec.main;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.92;
    ctx.beginPath();
    ctx.roundRect(-u * 3.1, -u * 8.3, u * 6.2, u * 5.3, u * 1.3);
    ctx.fill();
    ctx.stroke();
    if (!backView) {
      // Ice-blue collar V
      ctx.fillStyle = spec.shirt;
      ctx.beginPath();
      ctx.moveTo(-u * 1.4, -u * 8.4);
      ctx.lineTo(u * 1.4, -u * 8.4);
      ctx.lineTo(0, -u * 6.6);
      ctx.closePath();
      ctx.fill();
      // Leather belt & brass buckle
      ctx.fillStyle = '#6c4223';
      ctx.fillRect(-u * 3.1, -u * 3.5, u * 6.2, u * 1.0);
      ctx.fillStyle = '#dfb85c';
      ctx.fillRect(-u * 0.55, -u * 3.55, u * 1.1, u * 1.1);
    }
  } else if (spec.outfitStyle === 'patchwork_jacket') {
    // Wren Fields' iconic cobalt + forest + tan patchwork chore jacket!
    ctx.fillStyle = spec.main;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.roundRect(-u * 3.9, -u * 8.5, u * 7.8, u * 6.5, u * 1.7);
    ctx.fill();
    ctx.stroke();
    // Forest-green shoulder yoke & tan patch pocket
    ctx.fillStyle = spec.mainDark;
    ctx.fillRect(-u * 3.7, -u * 8.3, u * 3.0, u * 2.6);
    ctx.fillStyle = spec.accent;
    ctx.fillRect(-u * 3.5, -u * 5.2, u * 2.1, u * 2.3);
    ctx.fillRect(u * 1.4, -u * 7.8, u * 2.1, u * 2.2);
    if (!backView) {
      ctx.fillStyle = spec.shirt;
      ctx.fillRect(-u * 0.95, -u * 8.4, u * 1.9, u * 6.0);
    }
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.roundRect(-u * 3.9, -u * 8.5, u * 7.8, u * 6.5, u * 1.7);
    ctx.stroke();
    if (spec.satchel) {
      ctx.fillStyle = spec.satchel;
      ctx.beginPath();
      ctx.roundRect(-u * 4.3, -u * 3.8, u * 1.9, u * 2.2, u * 0.45);
      ctx.fill();
      ctx.stroke();
    }
  }

  // ---- 3. Head, Face, Iconic Hair & Headgear ----
  ctx.save();
  ctx.translate(0, -u * 11.4);

  // Subtle angle-aware facial shift: centered & charming in front 3/4, turned forward in side profile
  const faceTurn = 0.25 + 0.75 * prof;
  const fx = u * 0.72 * faceTurn;

  // Clean unified sunhat helper: ONE continuous crown + sweeping brim contour with subtle hatband (zero stacked ovals!)
  const drawUnifiedSunhat = (isBack) => {
    const brimLift = isBack ? -u * 1.55 : -u * 1.45;
    const crownTop = -u * 5.05;
    const brimW = u * 5.65;
    const traceSunhat = () => {
      ctx.beginPath();
      ctx.moveTo(-brimW, brimLift);
      // Left brim sweeping seamlessly up into rounded crown dome
      ctx.bezierCurveTo(-u * 4.5, brimLift - u * 0.95, -u * 3.45, -u * 2.45, -u * 3.05, -u * 3.35);
      ctx.bezierCurveTo(-u * 2.55, crownTop, u * 2.55, crownTop, u * 3.05, -u * 3.35);
      // Right crown sweeping seamlessly out to right brim tip
      ctx.bezierCurveTo(u * 3.45, -u * 2.45, u * 4.5, brimLift - u * 0.95, brimW, brimLift);
      // Sweeping curved lower brim sitting flush across top of forehead (zero bald gap!)
      ctx.quadraticCurveTo(0, isBack ? -u * 0.72 : -u * 0.85, -brimW, brimLift);
      ctx.closePath();
    };
    ctx.save();
    ctx.fillStyle = spec.hatColor;
    traceSunhat();
    ctx.fill();
    // Soft brim underside shade + subtle woven hatband tucked inside the single silhouette
    ctx.save();
    ctx.clip();
    ctx.fillStyle = 'rgba(72, 46, 20, 0.14)';
    ctx.beginPath();
    ctx.ellipse(0, brimLift + u * 0.65, brimW * 0.92, u * 1.15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = spec.hatAccent;
    ctx.lineWidth = Math.max(1.0, u * 0.78);
    ctx.beginPath();
    ctx.moveTo(-u * 3.25, -u * 2.62);
    ctx.quadraticCurveTo(0, -u * 2.15, u * 3.25, -u * 2.62);
    ctx.stroke();
    ctx.restore();
    // Crisp single outer outline matching the exact storybook ink weight
    traceSunhat();
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.96;
    ctx.stroke();
    ctx.restore();
  };

  // Clean unified cap helper: ONE continuous crown + forward visor silhouette (zero colliding double-ovals!)
  const drawUnifiedCap = ({ slouch = true, isBack = false }) => {
    ctx.save();
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.96;
    if (isBack) {
      // Snug rounded cap back sitting flush over back hair
      const capH = slouch ? -u * 4.7 : -u * 4.55;
      ctx.fillStyle = spec.hatColor;
      ctx.beginPath();
      ctx.moveTo(-u * 3.55, -u * 1.45);
      ctx.bezierCurveTo(-u * 3.85, capH, u * 3.85, capH, u * 3.55, -u * 1.45);
      ctx.quadraticCurveTo(0, -u * 1.05, -u * 3.55, -u * 1.45);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      if (!slouch) {
        // Subtle cap adjustment strap on field cap back
        ctx.fillStyle = spec.hatAccent;
        ctx.beginPath();
        ctx.roundRect(-u * 1.25, -u * 1.75, u * 2.5, u * 0.62, u * 0.28);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    // Unified front/3-4 cap silhouette: rounded dome flowing smoothly into curved visor bill
    const visorOut = u * (3.85 + 1.15 * prof);
    const crownTop = slouch ? -u * 4.75 : -u * 4.65;
    const crownLeft = slouch ? -u * 3.75 : -u * 3.45;
    const traceCap = () => {
      ctx.beginPath();
      ctx.moveTo(-u * 3.35, -u * 1.35);
      ctx.bezierCurveTo(crownLeft, -u * 3.2, -u * 2.2, crownTop, u * 0.35, crownTop);
      ctx.bezierCurveTo(u * 2.55, crownTop, u * 3.35, -u * 3.25, u * 3.35, -u * 2.25);
      // Smooth curve into visor bill tip
      ctx.quadraticCurveTo(visorOut + u * 0.45, -u * 2.0, visorOut, -u * 1.22);
      // Clean curved brow edge sitting flush over hairline (zero forehead gap!)
      ctx.quadraticCurveTo(u * 0.35, -u * 1.0, -u * 3.35, -u * 1.35);
      ctx.closePath();
    };
    ctx.fillStyle = spec.hatColor;
    traceCap();
    ctx.fill();

    // Clip to single outer cap silhouette for visor shade & crisp single seam curve
    ctx.save();
    ctx.clip();
    ctx.fillStyle = spec.hatAccent;
    ctx.beginPath();
    ctx.moveTo(-u * 0.2, -u * 1.55);
    ctx.quadraticCurveTo(u * 2.45, -u * 2.45, visorOut + u * 0.6, -u * 1.4);
    ctx.lineTo(visorOut + u * 0.4, -u * 0.5);
    ctx.lineTo(-u * 0.6, -u * 0.8);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.62;
    ctx.beginPath();
    ctx.moveTo(-u * 0.15, -u * 1.55);
    ctx.quadraticCurveTo(u * 2.15, -u * 2.25, u * 3.45, -u * 1.95);
    ctx.stroke();
    ctx.restore();

    // Crisp single outer outline matching the exact storybook ink weight
    traceCap();
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.96;
    ctx.stroke();
    ctx.restore();
  };

  // Back sun-veil behind head for wide sun hats (Sunny Vale & Bea Honeywell)
  if (spec.hairStyle === 'sunhat_veil_curls' || spec.hairStyle === 'silver_bob_sunhat') {
    if (!backView) {
      // Cream neck sun-veil draping naturally behind head in front/side views
      ctx.fillStyle = spec.hatAccent;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw * 0.85;
      ctx.beginPath();
      ctx.moveTo(-u * 3.35, -u * 1.35);
      ctx.quadraticCurveTo(-u * 4.5, u * 0.9, -u * 4.25, u * 2.55);
      ctx.quadraticCurveTo(-u * 1.2, u * 3.15, u * 1.65, u * 2.35);
      ctx.lineTo(u * 3.25, -u * 1.15);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  // Head oval
  ctx.fillStyle = spec.skin;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.arc(0, 0, u * 3.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Warm facial expression when facing forward/side (smoothly centered by viewing angle!)
  if (!backView) {
    ctx.fillStyle = spec.cheek;
    ctx.beginPath();
    ctx.ellipse(fx + u * 1.12, u * 0.82, u * 0.74, u * 0.46, 0, 0, Math.PI * 2);
    ctx.ellipse(fx - u * 1.22, u * 0.82, u * 0.66, u * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    // Bright eyes
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(fx + u * 0.82, -u * 0.05, u * 0.43, 0, Math.PI * 2);
    ctx.arc(fx - u * 0.82, -u * 0.05, u * 0.41, 0, Math.PI * 2);
    ctx.fill();
    // Tiny eye glint
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(fx + u * 0.94, -u * 0.18, u * 0.15, 0, Math.PI * 2);
    ctx.arc(fx - u * 0.70, -u * 0.18, u * 0.15, 0, Math.PI * 2);
    ctx.fill();
    // Round brass spectacles (Corro Creamer & Sage Bell)
    if (spec.glasses) {
      ctx.strokeStyle = spec.glasses;
      ctx.lineWidth = Math.max(0.75, u * 0.45);
      ctx.beginPath();
      ctx.arc(fx + u * 0.82, -u * 0.05, u * 0.90, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(fx - u * 0.82, -u * 0.05, u * 0.86, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Gentle warm smile
    ctx.strokeStyle = '#6c3826';
    ctx.lineWidth = Math.max(0.7, u * 0.45);
    ctx.beginPath();
    ctx.arc(fx + u * 0.08, u * 0.95, u * 0.70, 0.18, Math.PI - 0.25);
    ctx.stroke();
  }

  // Hair & Headgear Foreground (all 12 iconic styles — unified clean silhouettes, zero gaps!)
  ctx.fillStyle = spec.hair;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw * 0.92;

  if (backView) {
    // Tidy full-coverage back-of-head hair & headgear for all 12 official Artazen Farmers!
    if (spec.hairStyle === 'curly_bandana') {
      // Flora Green (Back): ONE unified longer scalloped curly auburn cloud + smooth teal bandana & draped cloth ties!
      const buildBackCurls = () => {
        ctx.beginPath();
        ctx.moveTo(-u * 3.45, -u * 0.55);
        ctx.bezierCurveTo(-u * 4.45, u * 0.85, -u * 4.65, u * 2.85, -u * 3.75, u * 4.10);
        ctx.quadraticCurveTo(-u * 3.25, u * 5.05, -u * 1.95, u * 4.85);
        ctx.quadraticCurveTo(-u * 0.95, u * 5.55, 0, u * 5.25);
        ctx.quadraticCurveTo(u * 0.95, u * 5.55, u * 1.95, u * 4.85);
        ctx.quadraticCurveTo(u * 3.25, u * 5.05, u * 3.75, u * 4.10);
        ctx.bezierCurveTo(u * 4.65, u * 2.85, u * 4.45, u * 0.85, u * 3.45, -u * 0.55);
        ctx.arc(0, -u * 0.55, u * 3.45, 0, Math.PI, true);
        ctx.closePath();
      };
      buildBackCurls();
      ctx.fillStyle = spec.hair;
      ctx.fill();

      ctx.save();
      ctx.clip();
      // Subtle lower curl depth + two tiers of warm auburn curl-shine arcs inside silhouette
      ctx.fillStyle = 'rgba(36, 12, 5, 0.20)';
      ctx.fillRect(-u * 5.5, u * 3.35, u * 11, u * 2.6);
      ctx.strokeStyle = spec.hairLight;
      ctx.lineWidth = lw * 0.72;
      for (const [cx, cy, r] of [
        [-2.2, 1.55, 1.05],
        [0, 1.95, 1.15],
        [2.2, 1.55, 1.05],
        [-1.8, 3.45, 1.08],
        [0, 3.85, 1.15],
        [1.8, 3.45, 1.08],
      ]) {
        ctx.beginPath();
        ctx.arc(u * cx, u * cy, u * r, Math.PI * 0.15, Math.PI * 0.85);
        ctx.stroke();
      }
      ctx.restore();

      buildBackCurls();
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw * 0.92;
      ctx.stroke();

      // Smooth teal headscarf wrap hugging crown
      const buildBackBandana = () => {
        ctx.beginPath();
        ctx.arc(0, -u * 0.45, u * 3.52, Math.PI * 1.03, -Math.PI * 0.03);
        ctx.quadraticCurveTo(0, u * 0.35, -u * 3.50, -u * 0.75);
        ctx.closePath();
      };
      buildBackBandana();
      ctx.fillStyle = spec.hatColor;
      ctx.fill();

      ctx.save();
      ctx.clip();
      ctx.fillStyle = 'rgba(15, 50, 52, 0.24)';
      ctx.fillRect(-u * 4, -u * 0.95, u * 8, u * 1.6);
      ctx.fillStyle = spec.hatAccent;
      for (const [px, py, pr] of [[-1.4, -2.35, 0.36], [0.2, -2.85, 0.32], [1.55, -2.15, 0.34]]) {
        ctx.beginPath();
        ctx.arc(u * px, u * py, u * pr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      buildBackBandana();
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw * 0.9;
      ctx.stroke();

      // Soft curved cloth ribbon tails draping gracefully from centered knot (zero sharp triangles!)
      ctx.fillStyle = spec.hatColor;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw * 0.82;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * u * 0.22, -u * 0.30);
        ctx.quadraticCurveTo(side * u * 1.65, u * 0.55, side * u * 2.05, u * 1.85);
        ctx.quadraticCurveTo(side * u * 1.45, u * 2.25, side * u * 0.82, u * 1.72);
        ctx.quadraticCurveTo(side * u * 0.55, u * 0.72, side * u * 0.05, -u * 0.05);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      // Centered cloth tie knot
      ctx.fillStyle = spec.hatColor;
      ctx.beginPath();
      ctx.ellipse(0, -u * 0.30, u * 0.78, u * 0.58, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = spec.hatAccent;
      ctx.beginPath();
      ctx.arc(0, -u * 0.32, u * 0.28, 0, Math.PI * 2);
      ctx.fill();
    } else if (spec.hairStyle === 'newsboy_curls' || spec.hairStyle === 'flatcap_curls') {
      // Milo Meadows & Corro Creamer: full curly nape & back-of-head + unified cap back
      ctx.beginPath();
      ctx.arc(0, -u * 0.15, u * 3.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = spec.hairLight;
      ctx.lineWidth = lw * 0.7;
      ctx.beginPath();
      ctx.arc(-u * 1.0, u * 0.8, u * 1.1, 0.2, Math.PI * 0.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(u * 1.1, u * 0.6, u * 1.0, 0.2, Math.PI * 0.9);
      ctx.stroke();
      drawUnifiedCap({ slouch: true, isBack: true });
    } else if (spec.hairStyle === 'sunhat_veil_curls') {
      // Sunny Vale: full dark curls w/ silver sparkles + cream neck veil + unified straw sunhat
      ctx.beginPath();
      ctx.arc(0, -u * 0.25, u * 3.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = spec.hairLight;
      for (const [hx, hy] of [[-1.5, -0.6], [0.2, -1.1], [1.6, -0.4], [-0.6, 0.9], [1.0, 1.1]]) {
        ctx.beginPath();
        ctx.arc(u * hx, u * hy, u * 0.36, 0, Math.PI * 2);
        ctx.fill();
      }
      // Cream sun-veil draping neatly over back of neck
      ctx.fillStyle = spec.hatAccent;
      ctx.beginPath();
      ctx.moveTo(-u * 3.15, -u * 1.35);
      ctx.lineTo(-u * 3.7, u * 2.55);
      ctx.quadraticCurveTo(0, u * 3.4, u * 3.7, u * 2.55);
      ctx.lineTo(u * 3.15, -u * 1.35);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      drawUnifiedSunhat(true);
    } else if (spec.hairStyle === 'curly_undercut') {
      // Rowan Appleby: clean tapered back undercut + full dark curly top
      ctx.fillStyle = '#4a3020';
      ctx.beginPath();
      ctx.arc(0, -u * 0.1, u * 3.2, Math.PI * 0.15, Math.PI * 0.85);
      ctx.fill();
      ctx.fillStyle = spec.hair;
      ctx.beginPath();
      ctx.arc(0, -u * 0.5, u * 3.35, Math.PI * 0.85, Math.PI * 2.15);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      for (const [cx, cy, r] of [[-1.9, -2.1, 1.3], [0, -2.75, 1.5], [1.9, -2.1, 1.3]]) {
        ctx.beginPath();
        ctx.arc(u * cx, u * cy, u * r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else if (spec.hairStyle === 'salt_pepper_locs') {
      // Sage Bell: full cascading salt-and-pepper locs covering back of head & shoulders
      ctx.beginPath();
      ctx.moveTo(-u * 3.4, -u * 1.4);
      ctx.quadraticCurveTo(-u * 4.4, u * 2.2, -u * 3.6, u * 6.0);
      ctx.quadraticCurveTo(0, u * 7.0, u * 3.6, u * 6.0);
      ctx.quadraticCurveTo(u * 4.4, u * 2.2, u * 3.4, -u * 1.4);
      ctx.arc(0, -u * 1.0, u * 3.4, 0, Math.PI, true);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = spec.hairLight;
      ctx.lineWidth = lw * 0.85;
      for (const lx of [-2.2, -0.7, 0.8, 2.2]) {
        ctx.beginPath();
        ctx.moveTo(u * lx, -u * 2.8);
        ctx.lineTo(u * lx, u * 5.2);
        ctx.stroke();
      }
      ctx.fillStyle = spec.hatAccent;
      ctx.beginPath();
      ctx.arc(u * 2.7, -u * 0.2, u * 0.68, 0, Math.PI * 2);
      ctx.fill();
    } else if (spec.hairStyle === 'pixie_white_streak') {
      // Tess Maker: full dark wavy pixie-crop back + crisp silver-white side streak
      ctx.beginPath();
      ctx.arc(0, -u * 0.2, u * 3.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = spec.hairLight;
      ctx.lineWidth = u * 0.9;
      ctx.beginPath();
      ctx.moveTo(u * 0.4, -u * 3.1);
      ctx.quadraticCurveTo(u * 2.3, -u * 1.6, u * 2.1, u * 1.6);
      ctx.stroke();
    } else if (spec.hairStyle === 'high_bun_ribbon') {
      // Clover Reed: neat chestnut updo covering full back of head + high bun, bow & daisy
      ctx.beginPath();
      ctx.arc(0, -u * 0.1, u * 3.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // High messy top bun
      ctx.beginPath();
      ctx.arc(0, -u * 4.1, u * 2.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Pale blue ribbon wrap + fluttering bow tails at back
      ctx.strokeStyle = spec.hatColor;
      ctx.lineWidth = u * 0.9;
      ctx.beginPath();
      ctx.arc(0, -u * 3.1, u * 1.9, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();
      ctx.fillStyle = spec.hatColor;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw * 0.72;
      ctx.beginPath();
      ctx.moveTo(-u * 0.3, -u * 2.6);
      ctx.lineTo(-u * 2.1, -u * 0.8);
      ctx.lineTo(-u * 0.8, -u * 0.6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(u * 0.3, -u * 2.6);
      ctx.lineTo(u * 2.1, -u * 0.8);
      ctx.lineTo(u * 0.8, -u * 0.6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = spec.hatAccent;
      ctx.beginPath();
      ctx.arc(0, -u * 2.7, u * 0.65, 0, Math.PI * 2);
      ctx.fill();
    } else if (spec.hairStyle === 'silver_bob_sunhat') {
      // Bea Honeywell: sleek full silver-white bob + cream sun-veil + unified golden sunhat!
      ctx.fillStyle = spec.hair;
      ctx.beginPath();
      ctx.moveTo(-u * 3.4, -u * 1.5);
      ctx.quadraticCurveTo(-u * 3.9, u * 1.8, -u * 2.5, u * 3.1);
      ctx.quadraticCurveTo(0, u * 3.7, u * 2.5, u * 3.1);
      ctx.quadraticCurveTo(u * 3.9, u * 1.8, u * 3.4, -u * 1.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Soft hair sheen curve
      ctx.strokeStyle = spec.hairLight;
      ctx.lineWidth = lw * 0.8;
      ctx.beginPath();
      ctx.moveTo(-u * 2.1, u * 0.4);
      ctx.quadraticCurveTo(0, u * 1.1, u * 2.1, u * 0.4);
      ctx.stroke();
      // Cream beekeeper neck veil flap neatly behind hat brim
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw * 0.85;
      ctx.fillStyle = spec.hatAccent;
      ctx.beginPath();
      ctx.moveTo(-u * 2.7, -u * 1.35);
      ctx.lineTo(-u * 3.15, u * 1.75);
      ctx.quadraticCurveTo(0, u * 2.35, u * 3.15, u * 1.75);
      ctx.lineTo(u * 2.7, -u * 1.35);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      drawUnifiedSunhat(true);
    } else if (spec.hairStyle === 'long_pink_cap') {
      // June Berry: lush full wavy strawberry-pink hair flowing cleanly from under her unified denim cap!
      ctx.fillStyle = spec.hair;
      ctx.beginPath();
      ctx.moveTo(-u * 3.5, -u * 1.6);
      ctx.quadraticCurveTo(-u * 4.8, u * 2.4, -u * 3.6, u * 6.4);
      ctx.quadraticCurveTo(0, u * 7.6, u * 3.6, u * 6.4);
      ctx.quadraticCurveTo(u * 4.8, u * 2.4, u * 3.5, -u * 1.6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Soft pink wave highlights
      ctx.strokeStyle = spec.hairLight;
      ctx.lineWidth = lw * 0.85;
      ctx.beginPath();
      ctx.moveTo(-u * 1.8, u * 0.4);
      ctx.quadraticCurveTo(-u * 2.4, u * 3.0, -u * 1.3, u * 5.2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(u * 1.6, u * 0.6);
      ctx.quadraticCurveTo(u * 2.2, u * 3.2, u * 1.1, u * 5.3);
      ctx.stroke();
      drawUnifiedCap({ slouch: true, isBack: true });
    } else if (spec.hairStyle === 'twin_braids') {
      // Poppy Lane: full copper-ginger back-of-head hair + twin braids starting high at ear level!
      ctx.fillStyle = spec.hair;
      ctx.beginPath();
      ctx.arc(0, -u * 0.15, u * 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Center part line
      ctx.strokeStyle = spec.hairLight;
      ctx.lineWidth = lw * 0.72;
      ctx.beginPath();
      ctx.moveTo(0, -u * 3.1);
      ctx.lineTo(0, u * 2.4);
      ctx.stroke();
      // Twin copper braids starting high up at temple/ear level and draping down neatly!
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw * 0.9;
      for (const bx of [-2.45, 2.45]) {
        ctx.fillStyle = spec.hair;
        ctx.beginPath();
        ctx.roundRect(u * (bx - 0.78), -u * 0.45, u * 1.56, u * 5.0, u * 0.72);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = spec.hairLight;
        ctx.lineWidth = lw * 0.65;
        ctx.beginPath();
        ctx.moveTo(u * (bx - 0.48), u * 0.7);
        ctx.lineTo(u * (bx + 0.48), u * 1.2);
        ctx.moveTo(u * (bx - 0.48), u * 2.0);
        ctx.lineTo(u * (bx + 0.48), u * 2.5);
        ctx.moveTo(u * (bx - 0.48), u * 3.3);
        ctx.lineTo(u * (bx + 0.48), u * 3.8);
        ctx.stroke();
        ctx.strokeStyle = ink;
        ctx.lineWidth = lw * 0.9;
      }
    } else if (spec.hairStyle === 'long_curls_cap') {
      // Wren Fields: full dark wavy curls covering back of head & shoulders + unified teal field cap!
      ctx.fillStyle = spec.hair;
      ctx.beginPath();
      ctx.moveTo(-u * 3.4, -u * 1.5);
      ctx.quadraticCurveTo(-u * 4.6, u * 2.2, -u * 3.5, u * 5.8);
      ctx.quadraticCurveTo(0, u * 6.8, u * 3.5, u * 5.8);
      ctx.quadraticCurveTo(u * 4.6, u * 2.2, u * 3.4, -u * 1.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = spec.hairLight;
      ctx.lineWidth = lw * 0.78;
      ctx.beginPath();
      ctx.moveTo(-u * 1.7, u * 0.5);
      ctx.quadraticCurveTo(-u * 2.2, u * 2.8, -u * 1.2, u * 4.8);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(u * 1.6, u * 0.6);
      ctx.quadraticCurveTo(u * 2.1, u * 2.9, u * 1.1, u * 4.8);
      ctx.stroke();
      drawUnifiedCap({ slouch: false, isBack: true });
    }
  } else if (spec.hairStyle === 'curly_bandana') {
    // Flora Green (Front & Side): cohesive soft framing curls + smooth teal patterned headscarf & draped cloth tie!
    ctx.fillStyle = spec.hair;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.9;
    ctx.beginPath();
    if (sideBlend >= 0.45) {
      // Side profile: lush framing curl down back cheek + gentle forehead wave
      ctx.moveTo(-u * 3.35, u * 1.35);
      ctx.quadraticCurveTo(-u * 4.15, -u * 0.55, -u * 3.25, -u * 2.35);
      ctx.quadraticCurveTo(-u * 1.45, -u * 3.95, u * 0.95, -u * 3.55);
      ctx.quadraticCurveTo(u * 3.35, -u * 2.95, u * 3.25, -u * 1.05);
      ctx.quadraticCurveTo(u * 1.45, -u * 1.78, -u * 1.15, -u * 1.25);
      ctx.quadraticCurveTo(-u * 2.45, -u * 0.25, -u * 2.40, u * 1.55);
      ctx.closePath();
    } else {
      // Front view: balanced center-parted wavy auburn hair framing both temples gently!
      ctx.moveTo(-u * 3.25, u * 1.10);
      ctx.quadraticCurveTo(-u * 3.85, -u * 0.65, -u * 3.20, -u * 2.35);
      ctx.quadraticCurveTo(0, -u * 4.15, u * 3.20, -u * 2.35);
      ctx.quadraticCurveTo(u * 3.85, -u * 0.65, u * 3.25, u * 1.10);
      ctx.quadraticCurveTo(u * 2.55, u * 0.45, u * 2.55, -u * 1.05);
      ctx.quadraticCurveTo(u * 1.15, -u * 1.55, 0, -u * 1.92);
      ctx.quadraticCurveTo(-u * 1.15, -u * 1.55, -u * 2.55, -u * 1.05);
      ctx.quadraticCurveTo(-u * 2.55, u * 0.45, -u * 3.25, u * 1.10);
      ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();

    // Soft draped cloth tie behind head in side profile (no sharp pointy fin!)
    if (sideBlend >= 0.45) {
      ctx.fillStyle = spec.hatColor;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw * 0.84;
      ctx.beginPath();
      ctx.moveTo(-u * 3.05, -u * 1.30);
      ctx.quadraticCurveTo(-u * 4.45, -u * 1.55, -u * 4.95, -u * 0.35);
      ctx.quadraticCurveTo(-u * 4.35, u * 0.05, -u * 3.55, -u * 0.48);
      ctx.quadraticCurveTo(-u * 3.25, -u * 0.85, -u * 2.95, -u * 1.05);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Unified rounded teal headscarf dome matching the back view's lush silhouette!
    const buildFrontBandana = () => {
      ctx.beginPath();
      ctx.arc(0, -u * 0.48, u * 3.50, Math.PI * 1.06, -Math.PI * 0.06);
      ctx.quadraticCurveTo(0, -u * 2.24, -u * 3.44, -u * 1.14);
      ctx.closePath();
    };
    buildFrontBandana();
    ctx.fillStyle = spec.hatColor;
    ctx.fill();

    ctx.save();
    ctx.clip();
    // Subtle lower headband fold shadow + soft top crown highlight
    ctx.fillStyle = 'rgba(15, 50, 52, 0.24)';
    ctx.beginPath();
    ctx.ellipse(0, -u * 1.32, u * 3.85, u * 0.92, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.beginPath();
    ctx.ellipse(0, -u * 3.45, u * 2.15, u * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
    // Crisp botanical dot accents neatly clipped inside headscarf
    ctx.fillStyle = spec.hatAccent;
    for (const [dx, dy, dr] of [[-1.50, -2.38, 0.35], [0, -2.92, 0.37], [1.50, -2.38, 0.35]]) {
      ctx.beginPath();
      ctx.arc(u * dx, u * dy, u * dr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    buildFrontBandana();
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.92;
    ctx.stroke();

    // Small rounded bandana knot on back edge in side profile
    if (sideBlend >= 0.45) {
      ctx.fillStyle = spec.hatColor;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw * 0.8;
      ctx.beginPath();
      ctx.arc(-u * 3.20, -u * 1.18, u * 0.58, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  } else if (spec.hairStyle === 'newsboy_curls' || spec.hairStyle === 'flatcap_curls') {
    // Milo Meadows & Corro Creamer: soft curls peeking cleanly from under ONE unified flat/newsboy cap!
    ctx.beginPath();
    ctx.moveTo(-u * 3.35, -u * 1.4);
    ctx.quadraticCurveTo(-u * 3.95, u * 0.15, -u * 2.85, u * 1.15);
    ctx.quadraticCurveTo(-u * 2.1, u * 0.35, -u * 2.25, -u * 1.05);
    ctx.quadraticCurveTo(0, -u * 1.6, u * 2.75, -u * 1.15);
    ctx.lineTo(u * 3.05, -u * 1.65);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    drawUnifiedCap({ slouch: true, isBack: false });
  } else if (spec.hairStyle === 'sunhat_veil_curls') {
    // Sunny Vale: cozy tight dark curls with silver sparkles tucked flush beneath ONE unified straw sunhat!
    ctx.beginPath();
    ctx.moveTo(-u * 3.3, -u * 1.35);
    ctx.quadraticCurveTo(-u * 3.6, u * 0.15, -u * 2.7, u * 0.95);
    ctx.quadraticCurveTo(-u * 2.1, -u * 0.35, -u * 1.9, -u * 1.15);
    ctx.quadraticCurveTo(0, -u * 1.55, u * 2.25, -u * 1.05);
    ctx.quadraticCurveTo(u * 2.65, -u * 0.25, u * 2.95, u * 0.55);
    ctx.quadraticCurveTo(u * 3.45, -u * 0.35, u * 3.25, -u * 1.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Silver curl highlights
    ctx.fillStyle = spec.hairLight;
    for (const [hx, hy] of [[-2.75, -0.45], [-0.95, -1.35], [1.25, -1.28], [2.75, -0.55]]) {
      ctx.beginPath();
      ctx.arc(u * hx, u * hy, u * 0.30, 0, Math.PI * 2);
      ctx.fill();
    }
    drawUnifiedSunhat(false);
  } else if (spec.hairStyle === 'curly_undercut') {
    // Rowan Appleby: cohesive styled dark curly crown (bareheaded!)
    ctx.beginPath();
    ctx.moveTo(-u * 3.2, -u * 0.6);
    ctx.quadraticCurveTo(-u * 3.9, -u * 2.6, -u * 2.1, -u * 3.6);
    ctx.quadraticCurveTo(-u * 0.2, -u * 4.5, u * 1.6, -u * 3.8);
    ctx.quadraticCurveTo(u * 3.7, -u * 3.1, u * 3.3, -u * 1.0);
    ctx.quadraticCurveTo(u * 1.6, -u * 1.9, -u * 0.4, -u * 1.5);
    ctx.quadraticCurveTo(-u * 2.1, -u * 1.2, -u * 2.8, -u * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Gentle curl texture highlights inside single silhouette
    ctx.strokeStyle = spec.hairLight;
    ctx.lineWidth = lw * 0.65;
    ctx.beginPath();
    ctx.arc(-u * 0.9, -u * 2.6, u * 0.85, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(u * 1.2, -u * 2.4, u * 0.8, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
  } else if (spec.hairStyle === 'salt_pepper_locs') {
    // Sage Bell: layered salt-and-pepper locs crown + lavender flower behind ear
    ctx.beginPath();
    ctx.arc(-u * 0.2, -u * 1.1, u * 3.3, Math.PI * 0.92, Math.PI * 2.08);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = spec.hairLight;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.moveTo(-u * 2.0, -u * 3.3);
    ctx.quadraticCurveTo(0, -u * 4.0, u * 2.0, -u * 2.6);
    ctx.moveTo(-u * 2.8, -u * 1.6);
    ctx.lineTo(-u * 3.3, u * 1.6);
    ctx.stroke();
    // Lavender tuck behind ear
    ctx.fillStyle = spec.hatAccent;
    ctx.beginPath();
    ctx.arc(-u * 2.9, -u * 0.3, u * 0.72, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(-u * 3.3, -u * 1.0, u * 0.55, 0, Math.PI * 2);
    ctx.fill();
  } else if (spec.hairStyle === 'pixie_white_streak') {
    // Tess Maker: asymmetrical dark wavy pixie crop with bright white front streak!
    ctx.beginPath();
    ctx.arc(-u * 0.2, -u * 1.2, u * 3.35, Math.PI * 0.88, Math.PI * 2.14);
    ctx.quadraticCurveTo(u * 3.6, u * 0.2, u * 2.5, u * 1.6);
    ctx.quadraticCurveTo(u * 1.8, -u * 0.8, -u * 2.6, -u * 0.9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Iconic silver-white streak sweeping down the side
    ctx.strokeStyle = spec.hairLight;
    ctx.lineWidth = u * 0.95;
    ctx.beginPath();
    ctx.moveTo(-u * 0.8, -u * 3.3);
    ctx.quadraticCurveTo(u * 1.8, -u * 3.0, u * 2.6, u * 0.4);
    ctx.stroke();
  } else if (spec.hairStyle === 'high_bun_ribbon') {
    // Clover Reed: warm chestnut hair + high messy top bun + pale blue ribbon & daisy!
    ctx.beginPath();
    ctx.arc(0, -u * 0.8, u * 3.25, Math.PI * 0.92, Math.PI * 2.1);
    ctx.fill();
    ctx.stroke();
    // High bun
    ctx.beginPath();
    ctx.arc(-u * 0.8, -u * 4.2, u * 2.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Pale sage-blue ribbon & tiny daisy
    ctx.strokeStyle = spec.hatColor;
    ctx.lineWidth = u * 0.85;
    ctx.beginPath();
    ctx.arc(-u * 0.8, -u * 3.3, u * 1.9, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();
    ctx.fillStyle = spec.hatColor;
    ctx.beginPath();
    ctx.moveTo(-u * 2.4, -u * 3.2);
    ctx.lineTo(-u * 4.2, -u * 2.4);
    ctx.lineTo(-u * 3.5, -u * 1.4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = spec.hatAccent;
    ctx.beginPath();
    ctx.arc(-u * 2.3, -u * 3.1, u * 0.62, 0, Math.PI * 2);
    ctx.fill();
  } else if (spec.hairStyle === 'silver_bob_sunhat') {
    // Bea Honeywell: sleek chin-length silver-white bob tucking right under ONE unified golden sunhat (zero bald forehead gap!)
    ctx.fillStyle = spec.hair;
    // Left silver bob sweep (curves cleanly along cheek, clear of eye!)
    ctx.beginPath();
    ctx.moveTo(-u * 3.25, -u * 1.55);
    ctx.quadraticCurveTo(-u * 3.85, u * 1.45, -u * 2.15, u * 2.65);
    ctx.quadraticCurveTo(-u * 1.65, u * 1.55, -u * 2.05, -u * 0.35);
    ctx.quadraticCurveTo(-u * 1.4, -u * 1.25, u * 0.5, -u * 1.45);
    ctx.lineTo(-u * 3.25, -u * 1.55);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Right silver bob lock framing far cheek
    ctx.beginPath();
    ctx.moveTo(u * 2.35, -u * 1.45);
    ctx.quadraticCurveTo(u * 3.55, u * 0.55, u * 2.45, u * 2.35);
    ctx.quadraticCurveTo(u * 2.25, u * 0.95, u * 1.95, -u * 0.55);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Unified single-silhouette golden beekeeper sunhat!
    drawUnifiedSunhat(false);
  } else if (spec.hairStyle === 'long_pink_cap') {
    // June Berry: smooth tapered strawberry-pink framing locks (ZERO earmuff circles!) + ONE unified denim baker-boy cap!
    ctx.fillStyle = spec.hair;
    // Left wavy framing lock tucking neatly from under cap down outer cheek
    ctx.beginPath();
    ctx.moveTo(-u * 3.15, -u * 1.55);
    ctx.quadraticCurveTo(-u * 3.95, u * 0.85, -u * 2.75, u * 2.85);
    ctx.quadraticCurveTo(-u * 1.95, u * 1.35, -u * 2.25, -u * 0.45);
    ctx.quadraticCurveTo(-u * 1.65, -u * 1.15, -u * 0.85, -u * 1.35);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Right subtle framing lock on far cheek (completely clear of both eyes!)
    ctx.beginPath();
    ctx.moveTo(u * 2.35, -u * 1.45);
    ctx.quadraticCurveTo(u * 3.45, u * 0.35, u * 2.65, u * 2.15);
    ctx.quadraticCurveTo(u * 2.35, u * 0.85, u * 2.05, -u * 0.65);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Unified single-silhouette denim baker-boy cap!
    drawUnifiedCap({ slouch: true, isBack: false });
  } else if (spec.hairStyle === 'twin_braids') {
    // Poppy Lane: raised copper-ginger hairline with soft center-parted swoop (eyes bright & clear, braids behind shoulders!)
    ctx.fillStyle = spec.hair;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.92;
    ctx.beginPath();
    ctx.moveTo(-u * 3.25, -u * 0.75);
    ctx.bezierCurveTo(-u * 3.55, -u * 4.15, u * 3.55, -u * 4.15, u * 3.25, -u * 0.75);
    // Gentle center-parted curtain hairline lifted neatly above both eyes!
    ctx.quadraticCurveTo(u * 1.75, -u * 1.15, fx * 0.35, -u * 1.95);
    ctx.quadraticCurveTo(-u * 1.75, -u * 1.15, -u * 3.25, -u * 0.75);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Subtle warm copper sheen on hair crown
    ctx.strokeStyle = spec.hairLight;
    ctx.lineWidth = lw * 0.65;
    ctx.beginPath();
    ctx.moveTo(-u * 1.6, -u * 2.55);
    ctx.quadraticCurveTo(0, -u * 3.05, u * 1.6, -u * 2.55);
    ctx.stroke();
  } else if (spec.hairStyle === 'long_curls_cap') {
    // Wren Fields: smooth dark wavy side locks framing outer cheeks + ONE unified teal field cap!
    ctx.fillStyle = spec.hair;
    ctx.beginPath();
    ctx.moveTo(-u * 3.15, -u * 1.55);
    ctx.quadraticCurveTo(-u * 3.9, u * 0.8, -u * 2.7, u * 2.75);
    ctx.quadraticCurveTo(-u * 2.0, u * 1.25, -u * 2.25, -u * 0.55);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(u * 2.35, -u * 1.45);
    ctx.quadraticCurveTo(u * 3.35, u * 0.4, u * 2.55, u * 2.1);
    ctx.quadraticCurveTo(u * 2.25, u * 0.8, u * 2.0, -u * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Unified single-silhouette teal field cap!
    drawUnifiedCap({ slouch: false, isBack: false });
  }

  ctx.restore(); // end head

  // ---- 4. Front Arm & Signature Held Prop (or Warm Dusk Lantern at Night!) ----
  const frontArmSwing = walking ? stride * 0.3 * armSwingScale : -0.06;
  ctx.save();
  ctx.translate(u * 2.7, -u * 6.4);
  ctx.rotate(frontArmSwing);

  const frontSleeve =
    spec.outfitStyle === 'chore_jacket' || spec.outfitStyle === 'patchwork_jacket'
      ? spec.main
      : spec.outfitStyle === 'carpenter_jacket_apron'
      ? spec.jacket
      : spec.shirt;

  ctx.strokeStyle = ink;
  ctx.lineWidth = u * 2.35;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(u * 1.3, u * 3.1);
  ctx.stroke();
  ctx.strokeStyle = frontSleeve;
  ctx.lineWidth = u * 1.38;
  ctx.stroke();
  // Hand
  ctx.fillStyle = spec.skin;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw * 0.78;
  ctx.beginPath();
  ctx.arc(u * 1.35, u * 3.3, u * 0.88, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Held prop / Dusk lantern
  ctx.translate(u * 1.4, u * 3.2);
  if (carryLantern) {
    // Glowing brass storm lantern
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.82;
    ctx.beginPath();
    ctx.arc(0, u * 0.4, u * 1.05, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = '#ffe58c';
    ctx.beginPath();
    ctx.roundRect(-u * 1.15, u * 0.45, u * 2.3, u * 3.0, u * 0.55);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#6c4d2e';
    ctx.fillRect(-u * 1.35, u * 0.25, u * 2.7, u * 0.65);
    ctx.fillRect(-u * 1.35, u * 3.2, u * 2.7, u * 0.65);
  } else if (tool === 'baby_lamb') {
    // Milo Meadows cradling an adorable fluffy white baby lamb!
    ctx.save();
    ctx.translate(-u * 1.8, -u * 0.9);
    ctx.fillStyle = '#f8f4e8';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    // Fluffy lamb body
    ctx.beginPath();
    ctx.ellipse(0, u * 0.4, u * 2.6, u * 1.75, -0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Cute lamb head & floppy ears
    ctx.beginPath();
    ctx.arc(u * 1.9, -u * 1.15, u * 1.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f1d6cb';
    ctx.beginPath();
    ctx.ellipse(u * 0.7, -u * 1.4, u * 0.95, u * 0.42, -0.45, 0, Math.PI * 2);
    ctx.ellipse(u * 3.0, -u * 1.4, u * 0.88, u * 0.4, 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Tiny dark eye & nose
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(u * 2.25, -u * 1.25, u * 0.26, 0, Math.PI * 2);
    ctx.arc(u * 2.85, -u * 0.75, u * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (tool === 'sunflower_bouquet') {
    // Sunny Vale's radiant bouquet of 3 golden sunflowers!
    ctx.save();
    ctx.translate(-u * 0.3, -u * 0.8);
    ctx.strokeStyle = '#3f6e33';
    ctx.lineWidth = lw * 0.95;
    ctx.beginPath();
    ctx.moveTo(0, u * 1.8);
    ctx.lineTo(-u * 0.8, -u * 1.4);
    ctx.moveTo(0, u * 1.8);
    ctx.lineTo(u * 0.9, -u * 1.8);
    ctx.moveTo(0, u * 1.8);
    ctx.lineTo(u * 1.8, -u * 0.3);
    ctx.stroke();
    for (const [fx, fy, fr] of [
      [-0.8, -1.5, 1.35],
      [0.95, -2.0, 1.45],
      [1.85, -0.4, 1.25],
    ]) {
      ctx.fillStyle = '#f5be2c';
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw * 0.7;
      ctx.beginPath();
      ctx.arc(u * fx, u * fy, u * fr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#5c3318';
      ctx.beginPath();
      ctx.arc(u * fx, u * fy, u * fr * 0.46, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (tool === 'honey_jar') {
    // Bea Honeywell's glowing glass jar of golden honey + wooden dipper!
    ctx.save();
    ctx.translate(-u * 0.6, -u * 0.3);
    // Dipper handle sticking out top
    ctx.strokeStyle = '#7c4c26';
    ctx.lineWidth = lw * 0.9;
    ctx.beginPath();
    ctx.moveTo(u * 0.4, -u * 0.2);
    ctx.lineTo(u * 1.5, -u * 2.1);
    ctx.stroke();
    // Amber honey jar
    ctx.fillStyle = '#e89d22';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.roundRect(-u * 1.35, -u * 0.6, u * 2.7, u * 2.8, u * 0.8);
    ctx.fill();
    ctx.stroke();
    // Glass shine & rim
    ctx.fillStyle = '#ffe58c';
    ctx.beginPath();
    ctx.roundRect(-u * 0.9, -u * 0.1, u * 0.65, u * 1.7, u * 0.3);
    ctx.fill();
    ctx.fillStyle = '#d9dfe2';
    ctx.fillRect(-u * 1.15, -u * 0.95, u * 2.3, u * 0.5);
    ctx.strokeRect(-u * 1.15, -u * 0.95, u * 2.3, u * 0.5);
    ctx.restore();
  } else if (tool === 'milk_pail') {
    // Corro Creamer's galvanized steel milk churn
    ctx.fillStyle = '#bfc8cc';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.roundRect(-u * 1.5, u * 0.5, u * 3.0, u * 3.3, u * 0.55);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#6f7c82';
    ctx.beginPath();
    ctx.arc(0, u * 0.5, u * 1.25, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = '#e7edf0';
    ctx.fillRect(-u * 0.9, u * 1.0, u * 0.6, u * 2.3);
  } else if (tool === 'lavender_bundle') {
    // Sage Bell's purple lavender & sage herb sheaf
    ctx.save();
    ctx.translate(-u * 0.4, -u * 0.6);
    ctx.rotate(0.45);
    ctx.fillStyle = '#537b4b';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.78;
    ctx.beginPath();
    ctx.ellipse(0, u * 0.5, u * 1.1, u * 2.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    for (const [lx, ly] of [[-0.6, -1.8], [0.1, -2.3], [0.75, -1.6], [-0.2, -1.1]]) {
      ctx.fillStyle = '#8b5ec4';
      ctx.beginPath();
      ctx.ellipse(u * lx, u * ly, u * 0.55, u * 0.95, 0.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (tool === 'birdhouse_mallet') {
    // Tess Maker's handmade wooden birdhouse!
    ctx.save();
    ctx.translate(-u * 0.2, -u * 0.6);
    ctx.fillStyle = '#9c6c3e';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.roundRect(-u * 1.5, -u * 0.3, u * 3.0, u * 2.6, u * 0.35);
    ctx.fill();
    ctx.stroke();
    // Pitched cedar roof
    ctx.fillStyle = '#734a26';
    ctx.beginPath();
    ctx.moveTo(-u * 2.0, -u * 0.1);
    ctx.lineTo(0, -u * 1.75);
    ctx.lineTo(u * 2.0, -u * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Round bird entrance hole
    ctx.fillStyle = '#2d1c12';
    ctx.beginPath();
    ctx.arc(0, u * 0.75, u * 0.52, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (tool === 'apple_crate') {
    // Rowan Appleby's wooden crate overflowing with red apples & golden pears!
    ctx.save();
    ctx.translate(-u * 1.1, -u * 0.4);
    ctx.fillStyle = '#9a6b3d';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.roundRect(-u * 2.2, -u * 0.2, u * 4.4, u * 2.6, u * 0.4);
    ctx.fill();
    ctx.stroke();
    for (const [fx, fy, fc] of [
      [-1.3, -0.5, '#d63e2e'],
      [-0.2, -0.8, '#e3b53c'],
      [0.9, -0.5, '#d63e2e'],
      [1.5, -0.2, '#e3b53c'],
    ]) {
      ctx.fillStyle = fc;
      ctx.beginPath();
      ctx.arc(u * fx, u * fy, u * 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  } else if (tool === 'herb_basket' || tool === 'berry_basket' || tool === 'egg_veg_basket') {
    // Sculpted wicker harvest baskets with arched handle, outlined herbs/produce & woven rim!
    ctx.save();
    ctx.translate(-u * 0.85, -u * 0.05);

    // Arched wicker handle rising behind contents
    ctx.strokeStyle = ink;
    ctx.lineWidth = u * 0.72;
    ctx.beginPath();
    ctx.arc(0, u * 0.05, u * 1.92, Math.PI * 1.04, -Math.PI * 0.04);
    ctx.stroke();
    ctx.strokeStyle = '#c28c50';
    ctx.lineWidth = u * 0.34;
    ctx.stroke();

    // Outlined harvest contents tucked neatly INSIDE the basket top!
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.65;
    if (tool === 'herb_basket') {
      // Fresh sage/rosemary herb sprigs, lavender & cheerful chamomile daisies
      for (const [lx, ly, rx, ry, rot, col] of [
        [-1.35, -0.45, 0.88, 0.56, -0.45, '#4b7a42'],
        [0.05, -0.82, 0.92, 0.58, -0.1, '#5e914b'],
        [1.25, -0.52, 0.85, 0.55, 0.42, '#4f8044'],
        [1.45, -0.22, 0.62, 0.72, 0.3, '#8b62bc'],
      ]) {
        ctx.save();
        ctx.translate(u * lx, u * ly);
        ctx.rotate(rot);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.ellipse(0, 0, u * rx, u * ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      // Crisp chamomile daisies & warm marigold blossom
      for (const [fx, fy, fr, petalCol, centerCol] of [
        [-0.78, -0.46, 0.66, '#fffdf2', '#eab334'],
        [0.48, -0.42, 0.62, '#fffdf2', '#eab334'],
        [1.22, -0.12, 0.52, '#ef8b68', '#f7d368'],
      ]) {
        ctx.fillStyle = petalCol;
        ctx.beginPath();
        ctx.arc(u * fx, u * fy, u * fr, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = centerCol;
        ctx.beginPath();
        ctx.arc(u * fx, u * fy, u * fr * 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (tool === 'berry_basket') {
      // Ruby strawberries & plump blueberries with crisp outlines
      for (const [bx, by, bc] of [
        [-1.2, -0.38, '#d63232'],
        [-0.3, -0.62, '#e2463a'],
        [0.55, -0.48, '#3b589c'],
        [1.3, -0.28, '#4666b0'],
      ]) {
        ctx.fillStyle = bc;
        ctx.beginPath();
        ctx.arc(u * bx, u * by, u * 0.66, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else {
      // Poppy's brown eggs, leafy greens & bright orange carrot
      for (const [bx, by, bc] of [
        [-1.1, -0.35, '#c88c52'],
        [-0.28, -0.48, '#d69d64'],
        [0.52, -0.65, '#487f3c'],
        [1.28, -0.36, '#ee7824'],
      ]) {
        ctx.fillStyle = bc;
        ctx.beginPath();
        ctx.arc(u * bx, u * by, u * 0.68, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Sculpted curved wicker basket body with clipped weave texture & bottom shadow
    const buildBasketBody = () => {
      ctx.beginPath();
      ctx.moveTo(-u * 2.32, 0);
      ctx.lineTo(u * 2.32, 0);
      ctx.quadraticCurveTo(u * 2.16, u * 1.45, u * 1.55, u * 2.12);
      ctx.quadraticCurveTo(0, u * 2.35, -u * 1.55, u * 2.12);
      ctx.quadraticCurveTo(-u * 2.16, u * 1.45, -u * 2.32, 0);
      ctx.closePath();
    };
    buildBasketBody();
    ctx.fillStyle = '#bd8448';
    ctx.fill();

    ctx.save();
    ctx.clip();
    ctx.fillStyle = 'rgba(72, 42, 16, 0.24)';
    ctx.fillRect(-u * 3, u * 1.45, u * 6, u * 1.2);
    // Subtle woven wicker bands
    ctx.strokeStyle = 'rgba(92, 54, 22, 0.34)';
    ctx.lineWidth = Math.max(0.6, lw * 0.45);
    for (const wy of [0.72, 1.38]) {
      ctx.beginPath();
      ctx.moveTo(-u * 2.5, u * wy);
      ctx.quadraticCurveTo(0, u * (wy + 0.22), u * 2.5, u * wy);
      ctx.stroke();
    }
    ctx.restore();

    buildBasketBody();
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.82;
    ctx.stroke();

    // Plump woven wicker rim lip across top edge
    ctx.fillStyle = '#cf995c';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.78;
    ctx.beginPath();
    ctx.roundRect(-u * 2.48, -u * 0.24, u * 4.96, u * 0.60, u * 0.30);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  } else if (tool === 'watering_can') {
    // Clover Reed's galvanized steel watering can
    const tilt = !walking ? 0.3 + Math.sin(timeSec * 3.1 + phase) * 0.08 : 0;
    ctx.rotate(tilt);
    ctx.fillStyle = '#8ca0a8';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.roundRect(-u * 1.7, u * 0.3, u * 3.3, u * 2.9, u * 0.55);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(u * 1.4, u * 2.3);
    ctx.lineTo(u * 3.7, u * 0.5);
    ctx.lineTo(u * 3.3, u * 0.05);
    ctx.lineTo(u * 1.2, u * 1.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore(); // end front arm + prop

  ctx.restore(); // end torso
  ctx.restore(); // end farmer
}

/**
 * Draws a charming curved bamboo fishing rod, taut line, rippling red-and-white water bobber,
 * and an animated leaping silver/gold fish catch when a farmer is on a warm-weather fishing break!
 * Shared cleanly by both Classic Illustrated & Low-Poly 3D modes.
 */
export function drawFishingRodAndBobber(ctx, sx, sy, scale, palette, opts = {}) {
  const u = scale * 0.056;
  const facing = opts.facing ?? 1;
  const timeSec = opts.timeSec ?? 0;
  const nibbling = !!opts.nibbling;
  const catching = !!opts.catchingFish;
  const fishPhase = opts.fishPhase ?? 0;
  const lowPoly3D = !!opts.lowPoly3D;

  const handX = sx + facing * u * 3.0;
  const handY = sy - u * 8.2;

  const bobX = opts.bobberScreenPos ? opts.bobberScreenPos[0] : sx + facing * u * 26;
  const bobY = opts.bobberScreenPos ? opts.bobberScreenPos[1] : sy + u * 6.5;

  // Rod bends excitedly during nibble & fish catch!
  const rodDirX = bobX >= handX ? 1 : -1;
  const rodLen = u * 19.5;
  const flex = catching ? u * 4.8 * Math.sin(fishPhase * Math.PI) : nibbling ? u * 2.2 * Math.abs(Math.sin(timeSec * 14)) : u * 0.5 * Math.sin(timeSec * 1.8);
  const tipX = handX + rodDirX * rodLen * 0.86;
  const tipY = handY - rodLen * 0.52 + flex;
  const bobDip = nibbling ? Math.sin(timeSec * 18) * u * 1.6 + u * 1.0 : Math.sin(timeSec * 2.6) * u * 0.45;
  const fishArcY = catching ? -Math.sin(fishPhase * Math.PI) * u * 16.5 : 0;
  const fishX = catching ? lerp(bobX, handX + rodDirX * u * 8, fishPhase * 0.65) : bobX;
  const lineEndX = catching ? fishX : bobX;
  const lineEndY = catching ? bobY + fishArcY : bobY + bobDip;

  if (lowPoly3D) {
    // True Faceted Low-Poly 3D Fishing Kit (Artazen Edged polygons, hexagonal ripples, diamond bobber & faceted leaping fish!)
    const ink = palette?.ink || '#1d2b20';
    ctx.save();
    ctx.lineJoin = 'miter';

    // 1. Geometric hexagonal water ripples expanding across the faceted pond triangles!
    const rippleRate = catching ? 2.8 : nibbling ? 2.2 : 0.75;
    for (let r = 0; r < 3; r++) {
      const rp = (timeSec * rippleRate + r * 0.333) % 1;
      const rad = u * 1.8 + rp * u * (catching ? 12.5 : nibbling ? 9.2 : 7.0);
      ctx.strokeStyle = `rgba(235, 250, 255, ${(1 - rp) * (catching ? 0.88 : nibbling ? 0.72 : 0.60)})`;
      ctx.lineWidth = Math.max(0.95, u * 0.48);
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.25;
        const rx = bobX + Math.cos(a) * rad;
        const ry = bobY + Math.sin(a) * rad * 0.54;
        if (k === 0) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      }
      ctx.closePath();
      ctx.stroke();
    }

    // 2. Angular 3-segment faceted bamboo fishing rod (tapered flat-shaded polygon segments!)
    const p0 = [handX - rodDirX * u * 1.3, handY + u * 0.8];
    const p1 = [handX + rodDirX * rodLen * 0.36, handY - rodLen * 0.36 - flex * 0.1];
    const p2 = [handX + rodDirX * rodLen * 0.68, handY - rodLen * 0.50 + flex * 0.35];
    const p3 = [tipX, tipY];
    const segPts = [p0, p1, p2, p3];
    const widths = [u * 0.92, u * 0.70, u * 0.46, u * 0.26];
    for (let i = 0; i < 3; i++) {
      const a = segPts[i];
      const b = segPts[i + 1];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const wa = widths[i];
      const wb = widths[i + 1];
      ctx.fillStyle = i % 2 === 0 ? '#c89b52' : '#b2823c';
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.85, u * 0.36);
      ctx.beginPath();
      ctx.moveTo(a[0] + nx * wa, a[1] + ny * wa);
      ctx.lineTo(b[0] + nx * wb, b[1] + ny * wb);
      ctx.lineTo(b[0] - nx * wb, b[1] - ny * wb);
      ctx.lineTo(a[0] - nx * wa, a[1] - ny * wa);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // 3. Crisp two-segment polygonal fishing line
    const midX = (tipX + lineEndX) * 0.5;
    const midY = (tipY + lineEndY) * 0.5 + (catching ? 0 : u * 1.9);
    ctx.strokeStyle = 'rgba(248, 252, 255, 0.88)';
    ctx.lineWidth = Math.max(0.85, u * 0.38);
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(midX, midY);
    ctx.lineTo(lineEndX, lineEndY);
    ctx.stroke();

    if (!catching) {
      // 4a. Faceted 3D diamond / octahedral red-and-white Low-Poly bobber!
      const br = Math.max(2.2, u * 1.65);
      const by = bobY + bobDip;
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.8, u * 0.38);
      // Upper crimson sunlit & shaded facets
      ctx.fillStyle = '#f25c52';
      ctx.beginPath();
      ctx.moveTo(bobX, by - br * 1.15);
      ctx.lineTo(bobX - br, by);
      ctx.lineTo(bobX, by + br * 0.18);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#c4372d';
      ctx.beginPath();
      ctx.moveTo(bobX, by - br * 1.15);
      ctx.lineTo(bobX + br, by);
      ctx.lineTo(bobX, by + br * 0.18);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Lower white facets
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(bobX - br, by);
      ctx.lineTo(bobX, by + br * 0.18);
      ctx.lineTo(bobX, by + br * 1.05);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#d4e2eb';
      ctx.beginPath();
      ctx.moveTo(bobX + br, by);
      ctx.lineTo(bobX, by + br * 0.18);
      ctx.lineTo(bobX, by + br * 1.05);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      // 4b. Faceted geometric Low-Poly leaping fish + angular diamond water splash shards!
      const fy = bobY + fishArcY;
      for (let s = 0; s < 5; s++) {
        const ang = -Math.PI * (0.18 + s * 0.16);
        const sd = fishPhase * u * 11.5;
        const sx2 = bobX + Math.cos(ang) * sd;
        const sy2 = bobY + Math.sin(ang) * sd * 0.72 + fishPhase * fishPhase * u * 6.5;
        const dr = Math.max(1.3, u * 0.95);
        ctx.fillStyle = `rgba(232, 250, 255, ${Math.max(0, 1 - fishPhase) * 0.92})`;
        ctx.beginPath();
        ctx.moveTo(sx2, sy2 - dr);
        ctx.lineTo(sx2 + dr * 0.85, sy2);
        ctx.lineTo(sx2, sy2 + dr);
        ctx.lineTo(sx2 - dr * 0.85, sy2);
        ctx.closePath();
        ctx.fill();
      }
      ctx.save();
      ctx.translate(fishX, fy);
      ctx.rotate((0.5 - fishPhase) * 1.35 * -rodDirX);
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.85, u * 0.44);
      const fl = u * 3.4;
      const fh = u * 1.8;
      // Sunlit upper dorsal facet
      ctx.fillStyle = '#9be0f5';
      ctx.beginPath();
      ctx.moveTo(-rodDirX * fl, 0);
      ctx.lineTo(-rodDirX * fl * 0.15, -fh);
      ctx.lineTo(rodDirX * fl * 0.85, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Shaded lower belly facet
      ctx.fillStyle = '#4e96b3';
      ctx.beginPath();
      ctx.moveTo(-rodDirX * fl, 0);
      ctx.lineTo(rodDirX * fl * 0.85, 0);
      ctx.lineTo(-rodDirX * fl * 0.15, fh * 0.95);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Crisp triangular tail fin
      ctx.fillStyle = '#6dbad6';
      ctx.beginPath();
      ctx.moveTo(rodDirX * fl * 0.75, 0);
      ctx.lineTo(rodDirX * fl * 1.48, -fh * 0.95);
      ctx.lineTo(rodDirX * fl * 1.48, fh * 0.95);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Crisp geometric eye dot
      ctx.fillStyle = '#18242b';
      ctx.fillRect(-rodDirX * fl * 0.56 - u * 0.35, -u * 0.55, u * 0.72, u * 0.72);
      ctx.restore();
    }
    ctx.restore();
    return;
  }

  ctx.save();
  // 1. Concentric rippling water rings around the bobber
  const rippleRate = catching ? 2.8 : nibbling ? 2.2 : 0.75;
  for (let r = 0; r < 3; r++) {
    const rp = (timeSec * rippleRate + r * 0.333) % 1;
    const rad = (u * 1.4 + rp * u * (catching ? 12.2 : nibbling ? 9.0 : 6.8));
    ctx.strokeStyle = `rgba(235, 250, 255, ${(1 - rp) * (catching ? 0.85 : nibbling ? 0.70 : 0.58)})`;
    ctx.lineWidth = Math.max(0.85, u * 0.45);
    ctx.beginPath();
    ctx.ellipse(bobX, bobY, rad, rad * 0.55, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 2. Curved bamboo fishing rod (dark ink + warm bamboo highlight)
  const ctrlX = handX + rodDirX * rodLen * 0.48;
  const ctrlY = handY - rodLen * 0.56 - flex * 0.25;
  ctx.lineCap = 'round';
  ctx.strokeStyle = palette?.ink || '#1d2b20';
  ctx.lineWidth = Math.max(2.0, u * 1.25);
  ctx.beginPath();
  ctx.moveTo(handX - rodDirX * u * 1.4, handY + u * 0.9);
  ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
  ctx.stroke();

  ctx.strokeStyle = '#c89b52';
  ctx.lineWidth = Math.max(1.1, u * 0.7);
  ctx.stroke();

  // 3. Glistening fishing line from rod tip down to bobber (or leaping fish!)
  ctx.strokeStyle = 'rgba(248, 252, 255, 0.82)';
  ctx.lineWidth = Math.max(0.75, u * 0.36);
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  const sagX = (tipX + lineEndX) * 0.5;
  const sagY = (tipY + lineEndY) * 0.5 + (catching ? 0 : u * 2.2);
  ctx.quadraticCurveTo(sagX, sagY, lineEndX, lineEndY);
  ctx.stroke();

  if (!catching) {
    // 4a. Cozy red-and-white floating bobber!
    const br = Math.max(1.8, u * 1.35);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = palette?.ink || '#1d2b20';
    ctx.lineWidth = Math.max(0.75, u * 0.42);
    ctx.beginPath();
    ctx.arc(bobX, bobY + bobDip, br, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e0483e';
    ctx.beginPath();
    ctx.arc(bobX, bobY + bobDip, br, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(bobX, bobY + bobDip, br, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    // 4b. Shimmering leaping fish + splash droplets arcing out of the pond!
    const fy = bobY + fishArcY;
    for (let s = 0; s < 5; s++) {
      const ang = -Math.PI * (0.18 + s * 0.16);
      const sd = fishPhase * u * 11;
      const sx2 = bobX + Math.cos(ang) * sd;
      const sy2 = bobY + Math.sin(ang) * sd * 0.7 + fishPhase * fishPhase * u * 6;
      ctx.fillStyle = `rgba(232, 248, 255, ${Math.max(0, 1 - fishPhase) * 0.9})`;
      ctx.beginPath();
      ctx.arc(sx2, sy2, u * 0.75, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.save();
    ctx.translate(fishX, fy);
    ctx.rotate((0.5 - fishPhase) * 1.4 * -rodDirX);
    ctx.fillStyle = '#79bdd6';
    ctx.strokeStyle = palette?.ink || '#1d2b20';
    ctx.lineWidth = Math.max(0.85, u * 0.48);
    // Plump fish body + tail fin
    ctx.beginPath();
    ctx.ellipse(0, 0, u * 3.1, u * 1.55, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(rodDirX * u * 2.6, 0);
    ctx.lineTo(rodDirX * u * 4.7, -u * 1.6);
    ctx.lineTo(rodDirX * u * 4.7, u * 1.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Bright silvery belly glint + eye
    ctx.fillStyle = '#e8f6ff';
    ctx.beginPath();
    ctx.ellipse(-rodDirX * u * 0.3, u * 0.45, u * 1.7, u * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#18242b';
    ctx.beginPath();
    ctx.arc(-rodDirX * u * 1.5, -u * 0.35, u * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

/**
 * Draws a charming miniature wooden harvest crate or golden honey-jar tray cradled
 * in front of a farmer walking harvested goods to the Roadside Farm Stand!
 */
function drawCarriedFarmGoods(ctx, sx, sy, scale, palette, opts = {}) {
  const u = scale * 0.056;
  const facing = opts.facing ?? 1;
  const bob = Math.abs(Math.sin((opts.walkCycle || 0) * 0.5)) * u * 0.9;
  const cx = sx + facing * u * 3.1;
  const cy = sy - u * 7.8 - bob;
  const ink = palette?.ink || '#1d2d22';

  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineWidth = Math.max(0.75, u * 0.48);
  ctx.strokeStyle = ink;

  // Small cedar delivery crate
  ctx.fillStyle = '#b97e48';
  ctx.beginPath();
  ctx.roundRect(-u * 2.5, -u * 0.4, u * 5.0, u * 2.9, u * 0.45);
  ctx.fill();
  ctx.stroke();

  // Horizontal slat line
  ctx.strokeStyle = '#7e4e24';
  ctx.lineWidth = Math.max(0.55, u * 0.34);
  ctx.beginPath();
  ctx.moveTo(-u * 2.3, u * 1.1);
  ctx.lineTo(u * 2.3, u * 1.1);
  ctx.stroke();

  // Goods peeking happily above the crate rim!
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(0.6, u * 0.36);
  if (opts.carryingGood === 'honey') {
    // Two glowing golden honey jars with cream lids
    for (const dx of [-u * 1.15, u * 1.05]) {
      ctx.fillStyle = '#f2b129';
      ctx.beginPath();
      ctx.roundRect(dx - u * 0.85, -u * 2.1, u * 1.7, u * 2.0, u * 0.45);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff5dc';
      ctx.fillRect(dx - u * 0.72, -u * 2.35, u * 1.44, u * 0.48);
    }
  } else if (opts.carryingGood === 'fish') {
    // Two shimmering fresh pond fish peeking out of the woven creel basket!
    for (const [dx, ang, col] of [[-u * 0.95, -0.45, '#76bdd6'], [u * 0.95, 0.42, '#5ba0bf']]) {
      ctx.save();
      ctx.translate(dx, -u * 1.35);
      ctx.rotate(ang);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(0, 0, u * 1.55, u * 0.82, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(u * 1.3, 0);
      ctx.lineTo(u * 2.2, -u * 0.85);
      ctx.lineTo(u * 2.2, u * 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  } else if (opts.crateKind === 'eggs') {
    // Cozy golden straw cushion + 3 fresh speckled farm eggs peeking above the crate!
    ctx.fillStyle = '#e5be58';
    ctx.beginPath();
    ctx.roundRect(-u * 2.15, -u * 0.95, u * 4.3, u * 0.95, u * 0.35);
    ctx.fill();
    ctx.stroke();
    const eggColors = ['#fbf5e6', '#ebd2ab', '#f5e7cb'];
    const eggs = [
      [-u * 1.25, -u * 1.35],
      [0, -u * 1.65],
      [u * 1.25, -u * 1.3],
    ];
    eggs.forEach(([dx, dy], i) => {
      ctx.fillStyle = eggColors[i % eggColors.length];
      ctx.beginPath();
      ctx.ellipse(dx, dy, u * 0.78, u * 1.02, i === 0 ? -0.18 : i === 2 ? 0.18 : 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
  } else if (opts.crateKind === 'hay') {
    // Golden bundled hay sheaves tied neatly with barn twine!
    ctx.fillStyle = '#e6be56';
    ctx.beginPath();
    ctx.roundRect(-u * 2.15, -u * 2.05, u * 4.3, u * 1.9, u * 0.45);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#9c6828';
    ctx.lineWidth = Math.max(0.6, u * 0.36);
    ctx.beginPath();
    ctx.moveTo(-u * 0.65, -u * 2.05);
    ctx.lineTo(-u * 0.65, -u * 0.15);
    ctx.moveTo(u * 0.65, -u * 2.05);
    ctx.lineTo(u * 0.65, -u * 0.15);
    ctx.stroke();
  } else if (opts.crateKind === 'flour') {
    // Two plump cream Stoneground Flour sacks tied neatly with wheat twine!
    for (const dx of [-u * 1.1, u * 1.05]) {
      ctx.fillStyle = '#f5eedc';
      ctx.beginPath();
      ctx.roundRect(dx - u * 0.95, -u * 2.15, u * 1.9, u * 2.05, u * 0.55);
      ctx.fill();
      ctx.stroke();
      // Cinched sack neck + twine tie
      ctx.fillStyle = '#e8dcc0';
      ctx.beginPath();
      ctx.moveTo(dx - u * 0.55, -u * 2.15);
      ctx.lineTo(dx - u * 0.8, -u * 2.65);
      ctx.lineTo(dx + u * 0.8, -u * 2.65);
      ctx.lineTo(dx + u * 0.55, -u * 2.15);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#9c6828';
      ctx.lineWidth = Math.max(0.55, u * 0.32);
      ctx.beginPath();
      ctx.moveTo(dx - u * 0.62, -u * 2.18);
      ctx.lineTo(dx + u * 0.62, -u * 2.18);
      ctx.stroke();
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.6, u * 0.36);
    }
  } else {
    const ck = opts.crateKind || 'apples';
    const colors =
      ck === 'flowers'
        ? ['#f26a9b', '#ffd54f', '#9c6ae6']
        : ck === 'pumpkins'
        ? ['#e86f24', '#d9581a', '#f08b32']
        : ck === 'grapes'
        ? ['#6e3c96', '#8751b5', '#5a2d7e']
        : ck === 'milk'
        ? ['#f7f1e3', '#e8dec8', '#f7f1e3']
        : ck === 'mushrooms'
        ? ['#c7683e', '#e39a54', '#a84f2d']
        : ck === 'produce'
        ? ['#eb7d2d', '#4ea854', '#d9483b']
        : ['#d93f32', '#f0b636', '#c42f29'];
    const dots = [
      [-u * 1.25, -u * 1.1],
      [0, -u * 1.45],
      [u * 1.25, -u * 1.05],
    ];
    dots.forEach(([dx, dy], i) => {
      ctx.fillStyle = colors[i % colors.length];
      ctx.beginPath();
      ctx.arc(dx, dy, u * 0.95, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
  }
  ctx.restore();
}

/**
 * Draws an active harvesting scene right beside a farmer working inside the stone mini walls,
 * at the beehives, or by the greenhouse: a grounded wicker harvest basket that steadily fills up
 * with fresh crops/honey/flowers + rhythmic floating harvest sparkles & leaf flecks!
 */
export function drawHarvestWorkProp(ctx, sx, sy, scale, palette, opts = {}) {
  const opacity = opts.opacity ?? 1;
  if (opacity <= 0.02) return;
  const u = scale * 0.056;
  const facing = opts.facing ?? 1;
  const timeSec = opts.timeSec ?? 0;
  const phase = opts.phase ?? 0;
  const progress = Math.max(0, Math.min(1, opts.harvestProgress ?? 0.5));
  const kind = opts.harvestKind || 'primary';
  const crateKind = opts.crateKind || 'apples';
  const lowPoly3D = !!opts.lowPoly3D;
  const ink = palette?.ink || '#1d2b20';

  const bx = sx + facing * u * (lowPoly3D ? 8.2 : 7.4);
  const by = sy + u * 0.6;

  ctx.save();
  ctx.globalAlpha = opacity;

  // Fill basket visibly as harvestProgress climbs from 0 -> 1!
  const isFeedingChickens = opts.state === 'feeding_chickens';
  const isTendingAnimals = opts.state === 'tending_animals';
  const isCheckingWheel = opts.state === 'checking_wheel';
  const isBarnChores = opts.state === 'barn_chores';
  const itemCount = Math.max(1, Math.min(5, Math.ceil(progress * 5)));
  const itemColors =
    kind === 'flour' || isCheckingWheel || crateKind === 'flour'
      ? ['#f6efe0', '#e8dcc2', '#f2e8d2']
      : kind === 'eggs' || isFeedingChickens
      ? ['#fbf5e6', '#ebd2ab', '#f4e3c1', '#e4c290']
      : kind === 'hay' || (isBarnChores && crateKind === 'hay') || isTendingAnimals
      ? ['#ebc45c', '#d8a93e', '#f4d67c']
      : kind === 'honey'
      ? ['#f4b632', '#e89d1c', '#f8cf5c']
      : kind === 'bonus' || crateKind === 'flowers'
      ? ['#f078a8', '#b782eb', '#ffd85e', '#f28b5a']
      : crateKind === 'pumpkins'
      ? ['#e67a22', '#d46218', '#f29538']
      : crateKind === 'mushrooms'
      ? ['#d4483a', '#e8b04a', '#b67d54']
      : ['#d8483c', '#e6b83e', '#589c4c'];

  const shadeHex = (hex, f) => {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.max(0, Math.min(255, Math.round(((n >> 16) & 255) * f)));
    const g = Math.max(0, Math.min(255, Math.round(((n >> 8) & 255) * f)));
    const b = Math.max(0, Math.min(255, Math.round((n & 255) * f)));
    return `rgb(${r},${g},${b})`;
  };

  if (lowPoly3D) {
    // Low-Poly 3D faceted isometric wooden harvest crate + crisp 3D square crop/flower cubes!
    ctx.fillStyle = 'rgba(20, 32, 22, 0.24)';
    ctx.beginPath();
    ctx.moveTo(bx, by - u * 1.1);
    ctx.lineTo(bx + u * 4.2, by + u * 0.5);
    ctx.lineTo(bx, by + u * 2.1);
    ctx.lineTo(bx - u * 4.2, by + u * 0.5);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.75, u * 0.42);
    ctx.lineJoin = 'round';

    const drawIsoCube = (cx, cy, hw, hh, d, baseHex) => {
      // Top diamond face (brightest)
      ctx.fillStyle = shadeHex(baseHex, 1.08);
      ctx.beginPath();
      ctx.moveTo(cx, cy - d - hh);
      ctx.lineTo(cx + hw, cy - d);
      ctx.lineTo(cx, cy - d + hh);
      ctx.lineTo(cx - hw, cy - d);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Left face (medium)
      ctx.fillStyle = shadeHex(baseHex, 0.90);
      ctx.beginPath();
      ctx.moveTo(cx - hw, cy - d);
      ctx.lineTo(cx, cy - d + hh);
      ctx.lineTo(cx, cy + hh);
      ctx.lineTo(cx - hw, cy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Right face (shaded)
      ctx.fillStyle = shadeHex(baseHex, 0.72);
      ctx.beginPath();
      ctx.moveTo(cx + hw, cy - d);
      ctx.lineTo(cx, cy - d + hh);
      ctx.lineTo(cx, cy + hh);
      ctx.lineTo(cx + hw, cy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };

    // Faceted 3D isometric harvest crate base
    drawIsoCube(bx, by + u * 0.15, u * 3.55, u * 1.65, u * 2.55, '#c48f4f');
    // Inner dark crate hollow on top face
    ctx.fillStyle = '#754e24';
    ctx.beginPath();
    ctx.moveTo(bx, by - u * 2.4 - u * 1.15);
    ctx.lineTo(bx + u * 2.65, by - u * 2.4);
    ctx.lineTo(bx, by - u * 2.4 + u * 1.15);
    ctx.lineTo(bx - u * 2.65, by - u * 2.4);
    ctx.closePath();
    ctx.fill();

    // Crisp 3D square flower/crop cubes stacked inside the harvest crate!
    const cubeSlots = [
      [-1.25, -2.55],
      [1.20, -2.50],
      [0.0, -3.15],
      [-0.75, -3.75],
      [0.85, -3.65],
    ];
    for (let i = 0; i < itemCount; i++) {
      const [ox, oy] = cubeSlots[i];
      const sz = kind === 'honey' ? 1.05 : 1.18;
      drawIsoCube(bx + ox * u, by + oy * u, u * sz, u * sz * 0.56, u * sz * 1.15, itemColors[i % itemColors.length]);
    }

    // Crisp tiny rotated low-poly square/diamond harvest flecks (or golden grain + hearts when feeding hens!)
    const workRate = timeSec * 1.45 + phase * 7;
    if (isFeedingChickens || isTendingAnimals) {
      // Arcing golden feed seeds scattered onto the grass in front of the farmer!
      for (let g = 0; g < 5; g++) {
        const gp = ((timeSec * 1.9 + phase * 5 + g * 0.21) % 1);
        const gx = sx + facing * u * (3.2 + gp * (7.2 + g * 1.4));
        const gy = sy - u * 6.8 + gp * u * 7.6 - Math.sin(gp * Math.PI) * u * 3.4;
        const a = Math.sin(gp * Math.PI) * 0.95;
        if (a <= 0.04) continue;
        ctx.save();
        ctx.globalAlpha = opacity * a;
        ctx.fillStyle = g % 2 === 0 ? '#f4cd56' : '#e0a932';
        ctx.strokeStyle = ink;
        ctx.lineWidth = Math.max(0.45, u * 0.24);
        const s = u * 0.95;
        ctx.fillRect(gx - s * 0.5, gy - s * 0.5, s, s);
        ctx.strokeRect(gx - s * 0.5, gy - s * 0.5, s, s);
        ctx.restore();
      }
      // Cute faceted pink hearts rising warmly above the fed chickens!
      for (let h = 0; h < 2; h++) {
        const hp = ((timeSec * 0.95 + phase * 4 + h * 0.5) % 1);
        const hx = sx + facing * u * (7.4 + h * 3.0) + Math.sin(hp * Math.PI * 2 + h) * u * 1.1;
        const hy = sy - u * (4.6 + hp * 8.2);
        const a = Math.sin(hp * Math.PI) * 0.9;
        if (a <= 0.04) continue;
        ctx.save();
        ctx.translate(hx, hy);
        ctx.globalAlpha = opacity * a;
        ctx.fillStyle = '#f07898';
        ctx.strokeStyle = ink;
        ctx.lineWidth = Math.max(0.5, u * 0.26);
        const r = u * 1.05;
        ctx.beginPath();
        ctx.moveTo(0, r * 1.15);
        ctx.lineTo(-r * 1.2, -r * 0.15);
        ctx.lineTo(-r * 0.6, -r * 1.0);
        ctx.lineTo(0, -r * 0.45);
        ctx.lineTo(r * 0.6, -r * 1.0);
        ctx.lineTo(r * 1.2, -r * 0.15);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    } else {
      for (let k = 0; k < 3; k++) {
        const fp = ((workRate + k * 0.33) % 1);
        const fx = sx + facing * u * (3.6 + k * 1.8) + Math.sin(fp * Math.PI * 2 + k) * u * 1.4;
        const fy = sy - u * (4.2 + fp * 7.4);
        const alpha = Math.sin(fp * Math.PI) * 0.88;
        if (alpha <= 0.04) continue;
        ctx.save();
        ctx.translate(fx, fy);
        ctx.rotate(fp * 2.2 + k * 0.8);
        ctx.fillStyle = k === 1 ? '#f8e080' : itemColors[k % itemColors.length];
        ctx.strokeStyle = ink;
        ctx.lineWidth = Math.max(0.55, u * 0.28);
        ctx.globalAlpha = opacity * alpha;
        const s = u * 1.25;
        ctx.fillRect(-s * 0.5, -s * 0.5, s, s);
        ctx.strokeRect(-s * 0.5, -s * 0.5, s, s);
        ctx.restore();
      }
    }

    ctx.restore();
    return;
  }

  // Classic Illustrated: Ground contact shadow under wicker basket
  ctx.fillStyle = 'rgba(20, 32, 22, 0.24)';
  ctx.beginPath();
  ctx.ellipse(bx, by + u * 0.6, u * 3.8, u * 1.45, 0, 0, Math.PI * 2);
  ctx.fill();

  // Woven wicker harvest basket sitting on the farm soil
  ctx.fillStyle = '#cc9957';
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(0.75, u * 0.42);
  ctx.beginPath();
  ctx.moveTo(bx - u * 3.3, by - u * 2.4);
  ctx.lineTo(bx + u * 3.3, by - u * 2.4);
  ctx.lineTo(bx + u * 2.5, by + u * 0.6);
  ctx.lineTo(bx - u * 2.5, by + u * 0.6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Basket rim & weave band
  ctx.fillStyle = '#a67438';
  ctx.fillRect(bx - u * 3.45, by - u * 2.75, u * 6.9, u * 0.72);
  ctx.strokeRect(bx - u * 3.45, by - u * 2.75, u * 6.9, u * 0.72);

  const slots = [
    [-1.6, -3.1],
    [0.1, -3.3],
    [1.6, -3.0],
    [-0.8, -4.1],
    [0.9, -4.0],
  ];
  for (let i = 0; i < itemCount; i++) {
    const [ox, oy] = slots[i];
    ctx.fillStyle = itemColors[i % itemColors.length];
    ctx.beginPath();
    ctx.arc(bx + ox * u, by + oy * u, u * (kind === 'honey' ? 0.95 : 1.12), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Subtle rhythmic floating harvest flecks (or golden grain + hearts when feeding chickens!)
  const workRate = timeSec * 1.45 + phase * 7;
  if (isFeedingChickens || isTendingAnimals) {
    for (let g = 0; g < 5; g++) {
      const gp = ((timeSec * 1.9 + phase * 5 + g * 0.21) % 1);
      const gx = sx + facing * u * (3.2 + gp * (7.2 + g * 1.4));
      const gy = sy - u * 6.8 + gp * u * 7.6 - Math.sin(gp * Math.PI) * u * 3.4;
      const a = Math.sin(gp * Math.PI) * 0.92;
      if (a <= 0.04) continue;
      ctx.fillStyle = g % 2 === 0 ? '#f4cd56' : '#dfa62c';
      ctx.globalAlpha = opacity * a;
      ctx.beginPath();
      ctx.ellipse(gx, gy, u * 0.72, u * 0.45, gp * 3.1, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let h = 0; h < 2; h++) {
      const hp = ((timeSec * 0.95 + phase * 4 + h * 0.5) % 1);
      const hx = sx + facing * u * (7.2 + h * 3.0) + Math.sin(hp * Math.PI * 2 + h) * u * 1.1;
      const hy = sy - u * (4.6 + hp * 8.2);
      const a = Math.sin(hp * Math.PI) * 0.88;
      if (a <= 0.04) continue;
      ctx.save();
      ctx.translate(hx, hy);
      ctx.globalAlpha = opacity * a;
      ctx.fillStyle = '#f07898';
      const r = u * 0.95;
      ctx.beginPath();
      ctx.moveTo(0, r);
      ctx.bezierCurveTo(-r * 1.5, 0, -r * 1.2, -r * 1.3, 0, -r * 0.45);
      ctx.bezierCurveTo(r * 1.2, -r * 1.3, r * 1.5, 0, 0, r);
      ctx.fill();
      ctx.restore();
    }
  } else {
    for (let k = 0; k < 3; k++) {
      const fp = ((workRate + k * 0.33) % 1);
      const fx = sx + facing * u * (3.6 + k * 1.8) + Math.sin(fp * Math.PI * 2 + k) * u * 1.4;
      const fy = sy - u * (4.2 + fp * 7.4);
      const alpha = Math.sin(fp * Math.PI) * 0.85;
      if (alpha <= 0.04) continue;
      ctx.fillStyle = k === 1 ? '#f8e080' : itemColors[k % itemColors.length];
      ctx.globalAlpha = opacity * alpha;
      ctx.beginPath();
      ctx.ellipse(fx, fy, u * 0.9, u * 0.55, fp * 2.4 + k, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

/**
 * Draws charming floating cozy emotes over farmers relaxing on the riverside bench
 * (gentle floating music notes & tranquil sparkles) or petting farm cats & dogs
 * (rising warm pink & golden hearts right between the farmer and their furry friend!).
 */
/**
 * Mood body-language overlays while walking: singing notes, sad sighs, angry puffs, or falling tears.
 */
export function drawFarmerMoodExpress(ctx, sx, sy, scale, palette, opts = {}) {
  const express = opts.express || opts.moodExpress;
  if (!express) return;
  const opacity = opts.opacity ?? 1;
  if (opacity <= 0.02) return;
  const u = scale * 0.056;
  const facing = opts.facing ?? 1;
  const timeSec = opts.timeSec ?? 0;
  const phase = opts.phase ?? 0;
  const ink = palette?.ink || '#1d2b20';

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (express === 'sing') {
    for (let k = 0; k < 3; k++) {
      const p = (timeSec * 0.55 + phase * 2.1 + k * 0.34) % 1;
      const nx = sx + facing * u * (1.8 + p * 4.5) + Math.sin(p * Math.PI * 2 + k) * u * 2.4;
      const ny = sy - u * (22 + p * 14);
      const alpha = Math.sin(p * Math.PI) * 0.9;
      if (alpha <= 0.05) continue;
      ctx.save();
      ctx.translate(nx, ny);
      ctx.globalAlpha = opacity * alpha;
      const s = u * (1.15 + k * 0.12);
      ctx.fillStyle = k === 1 ? '#ffe588' : '#ffd9a0';
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.55, u * 0.28);
      ctx.beginPath();
      ctx.ellipse(-s * 0.3, s * 0.55, s * 0.55, s * 0.38, -0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(s * 0.16, s * 0.4);
      ctx.lineTo(s * 0.16, -s * 1.05);
      ctx.lineTo(s * 0.95, -s * 0.65);
      ctx.stroke();
      ctx.restore();
    }
  } else if (express === 'cry' || express === 'sad') {
    const tears = express === 'cry' ? 4 : 2;
    for (let t = 0; t < tears; t++) {
      const side = t % 2 === 0 ? -1 : 1;
      const p = (timeSec * (express === 'cry' ? 1.15 : 0.7) + phase * 3 + t * 0.27) % 1;
      const tx = sx + facing * u * 0.4 + side * u * (2.4 + (express === 'cry' ? 0.4 : 0));
      const ty = sy - u * (18.5 - p * 10);
      const alpha = Math.sin(p * Math.PI) * (express === 'cry' ? 0.95 : 0.7);
      if (alpha <= 0.05) continue;
      ctx.save();
      ctx.globalAlpha = opacity * alpha;
      ctx.fillStyle = '#7ec8ef';
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.45, u * 0.22);
      ctx.beginPath();
      ctx.ellipse(tx, ty, u * (0.55 + p * 0.25), u * (0.85 + p * 0.45), 0.15 * side, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  } else if (express === 'angry') {
    for (let k = 0; k < 2; k++) {
      const p = (timeSec * 1.4 + phase * 2.4 + k * 0.45) % 1;
      const ax = sx + facing * u * (3.2 + p * 2.2) * (k === 0 ? 1 : -0.2);
      const ay = sy - u * (20.5 + p * 5);
      const alpha = Math.sin(p * Math.PI) * 0.85;
      if (alpha <= 0.05) continue;
      ctx.save();
      ctx.translate(ax, ay);
      ctx.globalAlpha = opacity * alpha;
      ctx.fillStyle = '#f2a06a';
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.5, u * 0.25);
      const s = u * 1.1;
      ctx.beginPath();
      ctx.moveTo(-s * 0.9, s * 0.2);
      ctx.quadraticCurveTo(0, -s * 1.1, s * 0.9, s * 0.2);
      ctx.quadraticCurveTo(0, s * 0.55, -s * 0.9, s * 0.2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.restore();
}

export function drawFarmerCozyEmote(ctx, sx, sy, scale, palette, opts = {}) {
  const opacity = opts.opacity ?? 1;
  if (opacity <= 0.02) return;
  const u = scale * 0.056;
  const facing = opts.facing ?? 1;
  const timeSec = opts.timeSec ?? 0;
  const phase = opts.phase ?? 0;
  const ink = palette?.ink || '#1d2b20';
  const kind = opts.kind || 'petting_pet';

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (kind === 'petting_pet') {
    const midX = opts.petScreenPos ? (sx + opts.petScreenPos[0]) * 0.5 : sx + facing * u * 6.5;
    const midY = opts.petScreenPos ? Math.min(sy, opts.petScreenPos[1]) : sy;
    const rate = timeSec * 1.15 + phase * 3.2;
    for (let h = 0; h < 3; h++) {
      const hp = (rate + h * 0.33) % 1;
      const hx = midX + Math.sin(hp * Math.PI * 2 + h * 2.1) * u * 3.4 + (h - 1) * u * 2.2;
      const hy = midY - u * (10.5 + hp * 13.5);
      const alpha = Math.sin(hp * Math.PI) * 0.96;
      if (alpha <= 0.05) continue;
      ctx.save();
      ctx.translate(hx, hy);
      const s = u * (1.25 + (h === 1 ? 0.35 : 0)) * (0.75 + 0.35 * Math.sin(hp * Math.PI));
      ctx.globalAlpha = opacity * alpha;
      ctx.fillStyle = h === 1 ? '#ff7ea2' : h === 2 ? '#ffd05c' : '#f25e84';
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.55, u * 0.3);
      ctx.beginPath();
      ctx.moveTo(0, s * 1.1);
      ctx.lineTo(-s * 1.15, -s * 0.15);
      ctx.lineTo(-s * 0.62, -s * 0.95);
      ctx.lineTo(0, -s * 0.32);
      ctx.lineTo(s * 0.62, -s * 0.95);
      ctx.lineTo(s * 1.15, -s * 0.15);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  } else if (kind === 'bench_relaxing') {
    const rate = timeSec * 0.42 + phase * 2.7;
    for (let k = 0; k < 2; k++) {
      const p = (rate + k * 0.5) % 1;
      const nx = sx + facing * u * (2.4 + p * 3.5) + Math.sin(p * Math.PI * 2 + k * 1.9) * u * 2.2;
      const ny = sy - u * (24.5 + p * 11.5);
      const alpha = Math.sin(p * Math.PI) * 0.88;
      if (alpha <= 0.05) continue;
      ctx.save();
      ctx.translate(nx, ny);
      ctx.globalAlpha = opacity * alpha;
      const s = u * 1.35;
      if (k === 0) {
        // Cozy floating musical note ♪
        ctx.fillStyle = '#ffe588';
        ctx.strokeStyle = ink;
        ctx.lineWidth = Math.max(0.6, u * 0.32);
        ctx.beginPath();
        ctx.ellipse(-s * 0.35, s * 0.65, s * 0.62, s * 0.44, -0.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(s * 0.18, s * 0.45);
        ctx.lineTo(s * 0.18, -s * 1.15);
        ctx.lineTo(s * 1.05, -s * 0.72);
        ctx.stroke();
      } else {
        // Gentle riverside sparkle diamond ✦
        ctx.fillStyle = '#a8e6ff';
        ctx.strokeStyle = ink;
        ctx.lineWidth = Math.max(0.55, u * 0.28);
        ctx.beginPath();
        ctx.moveTo(0, -s * 1.05);
        ctx.lineTo(s * 0.72, 0);
        ctx.lineTo(0, s * 1.05);
        ctx.lineTo(-s * 0.72, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  } else if (kind === 'chatting' || kind === 'comforting') {
    // Cozy rounded speech bubble (soup heart for comfort check-ins!)
    const bob = Math.sin(timeSec * 4.2 + phase * 3) * u * 1.1;
    const bx = sx + facing * u * 3.0;
    const by = sy - u * 26.5 + bob;
    ctx.globalAlpha = opacity * 0.96;
    ctx.fillStyle = kind === 'comforting' ? '#fff6ee' : '#fffdf6';
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.75, u * 0.38);
    ctx.beginPath();
    ctx.roundRect(bx - u * 4.4, by - u * 3.0, u * 8.8, u * 5.2, u * 2.2);
    ctx.fill();
    ctx.stroke();
    if (kind === 'comforting') {
      ctx.fillStyle = '#c45a28';
      ctx.beginPath();
      ctx.ellipse(bx, by - u * 0.15, u * 1.7, u * 1.15, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f0c48a';
      ctx.beginPath();
      ctx.ellipse(bx, by - u * 0.55, u * 1.15, u * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const activeDot = Math.floor(timeSec * 3.2) % 3;
      for (let d = 0; d < 3; d++) {
        ctx.fillStyle = d === activeDot ? '#3a7a4c' : '#96a89c';
        ctx.beginPath();
        ctx.arc(bx + (d - 1) * u * 2.1, by - u * 0.4, u * 0.65, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (kind === 'flirting') {
    // Twinkling blush sparkles & tiny warm heart!
    const rate = timeSec * 1.1 + phase * 2.1;
    for (let k = 0; k < 2; k++) {
      const p = (rate + k * 0.5) % 1;
      const fx = sx + Math.sin(p * Math.PI * 2 + k * 2.0) * u * 4.2;
      const fy = sy - u * (23.5 + p * 10.5);
      const a = Math.sin(p * Math.PI) * 0.95;
      if (a <= 0.05) continue;
      ctx.save();
      ctx.translate(fx, fy);
      ctx.globalAlpha = opacity * a;
      ctx.fillStyle = k === 0 ? '#ff94b4' : '#ffe27a';
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.55, u * 0.3);
      const r = u * 1.45;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.72, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.72, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  } else if (kind === 'kissing') {
    // Rising twin crimson & rose hearts right between the couple!
    const midX = opts.partnerScreenPos ? (sx + opts.partnerScreenPos[0]) * 0.5 : sx + facing * u * 3.5;
    const midY = opts.partnerScreenPos ? (sy + opts.partnerScreenPos[1]) * 0.5 : sy;
    const rate = timeSec * 1.35 + phase * 1.7;
    for (let h = 0; h < 3; h++) {
      const hp = (rate + h * 0.33) % 1;
      const hx = midX + Math.sin(hp * Math.PI * 2 + h * 1.8) * u * 3.2 + (h - 1) * u * 1.8;
      const hy = midY - u * (19.5 + hp * 13.0);
      const a = Math.sin(hp * Math.PI) * 0.98;
      if (a <= 0.05) continue;
      ctx.save();
      ctx.translate(hx, hy);
      const s = u * (1.45 + (h === 1 ? 0.3 : 0));
      ctx.globalAlpha = opacity * a;
      ctx.fillStyle = h === 0 ? '#e83a68' : h === 1 ? '#ff7aa2' : '#ff4c7c';
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.55, u * 0.3);
      ctx.beginPath();
      ctx.moveTo(0, s * 1.1);
      ctx.lineTo(-s * 1.15, -s * 0.15);
      ctx.lineTo(-s * 0.62, -s * 0.95);
      ctx.lineTo(0, -s * 0.32);
      ctx.lineTo(s * 0.62, -s * 0.95);
      ctx.lineTo(s * 1.15, -s * 0.15);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  } else if (kind === 'stepped_in_poop') {
    // Hilarious mad reaction when stepping in dog or cat poop: shaking angry pill + rising red steam puffs!
    const shakeX = Math.sin(timeSec * 30) * u * 1.15;
    const bounceY = Math.abs(Math.sin(timeSec * 12)) * u * 1.6;
    const bx = sx + shakeX;
    const by = sy - u * 28.0 - bounceY;
    ctx.save();
    ctx.globalAlpha = opacity * 0.98;
    // Two little angry steam puffs popping off both sides of the farmer's head
    for (let s = -1; s <= 1; s += 2) {
      const p = (timeSec * 1.8 + (s > 0 ? 0.5 : 0)) % 1;
      const px = sx + s * u * (5.2 + p * 3.8);
      const py = sy - u * (21.0 + p * 6.5);
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.85 * opacity;
      ctx.fillStyle = '#ff6b6b';
      ctx.beginPath();
      ctx.arc(px, py, u * (1.2 + p * 0.7), 0, Math.PI * 2);
      ctx.fill();
    }
    // Crisp shaking crimson-bordered speech pill: "💢 Eww!"
    ctx.globalAlpha = opacity * 0.98;
    const fontSize = Math.max(9.5, Math.min(12.5, scale * 0.34));
    ctx.font = `800 ${fontSize.toFixed(1)}px ui-sans-serif, system-ui, sans-serif`;
    const label = '💢 Eww! 💩';
    const tw = ctx.measureText(label).width;
    const bw = tw + 12;
    const bh = fontSize + 7;
    ctx.fillStyle = '#fff1f0';
    ctx.strokeStyle = '#d62839';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(bx - bw * 0.5, by - bh * 0.5, bw, bh, bh * 0.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#9e1b29';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx, by + 0.5);
    ctx.restore();
  } else if (kind === 'heartbroken_shock') {
    // Dramatic cracked crimson broken heart shaking above the heartbroken witness!
    const shake = Math.sin(timeSec * 24) * u * 1.0;
    const hx = sx + shake;
    const hy = sy - u * 27.5 - Math.abs(Math.sin(timeSec * 5.2)) * u * 2.4;
    const s = u * 2.15;
    ctx.save();
    ctx.translate(hx, hy);
    ctx.globalAlpha = opacity * 0.98;
    ctx.fillStyle = '#c8263c';
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.75, u * 0.36);
    // Left fractured half
    ctx.beginPath();
    ctx.moveTo(-s * 0.12, s * 1.1);
    ctx.lineTo(-s * 1.25, -s * 0.15);
    ctx.lineTo(-s * 0.72, -s * 0.98);
    ctx.lineTo(-s * 0.08, -s * 0.32);
    ctx.lineTo(-s * 0.28, s * 0.18);
    ctx.lineTo(-s * 0.04, s * 0.56);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Right fractured half split slightly apart
    ctx.beginPath();
    ctx.moveTo(s * 0.22, s * 1.1);
    ctx.lineTo(s * 1.32, -s * 0.12);
    ctx.lineTo(s * 0.78, -s * 0.95);
    ctx.lineTo(s * 0.18, -s * 0.30);
    ctx.lineTo(s * 0.0, s * 0.18);
    ctx.lineTo(s * 0.24, s * 0.56);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  } else if (kind === 'apologizing') {
    // Gentle sage-cream peace bubble with a tiny olive-branch heart (mending trust!)
    const bob = Math.sin(timeSec * 3.6 + phase * 2.5) * u * 1.1;
    const bx = sx + facing * u * 3.0;
    const by = sy - u * 26.8 + bob;
    ctx.globalAlpha = opacity * 0.96;
    ctx.fillStyle = '#f4fbf3';
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.75, u * 0.36);
    ctx.beginPath();
    ctx.roundRect(bx - u * 4.6, by - u * 3.2, u * 9.2, u * 5.6, u * 2.3);
    ctx.fill();
    ctx.stroke();
    // Little olive leaf + soft rose mended heart inside bubble
    ctx.fillStyle = '#4f9c64';
    ctx.beginPath();
    ctx.ellipse(bx - u * 1.3, by - u * 0.4, u * 1.5, u * 0.75, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f2789a';
    const hs = u * 0.95;
    ctx.beginPath();
    ctx.moveTo(bx + u * 1.5, by + hs * 0.8);
    ctx.lineTo(bx + u * 1.5 - hs, by - hs * 0.15);
    ctx.lineTo(bx + u * 1.5 - hs * 0.5, by - hs * 0.85);
    ctx.lineTo(bx + u * 1.5, by - hs * 0.3);
    ctx.lineTo(bx + u * 1.5 + hs * 0.5, by - hs * 0.85);
    ctx.lineTo(bx + u * 1.5 + hs, by - hs * 0.15);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'bench_date') {
    // Cozy rose-gold floating hearts drifting up between a dating couple on the cedar bench!
    const midX = opts.partnerScreenPos ? (sx + opts.partnerScreenPos[0]) * 0.5 : sx;
    const midY = opts.partnerScreenPos ? Math.min(sy, opts.partnerScreenPos[1]) : sy;
    const rate = timeSec * 0.85 + phase * 1.9;
    for (let h = 0; h < 2; h++) {
      const hp = (rate + h * 0.5) % 1;
      const hx = midX + Math.sin(hp * Math.PI * 2 + h * 2.4) * u * 3.2;
      const hy = midY - u * (24.0 + hp * 13.5);
      const a = Math.sin(hp * Math.PI) * 0.95;
      if (a <= 0.05) continue;
      ctx.save();
      ctx.translate(hx, hy);
      const s = u * (1.28 + h * 0.24);
      ctx.globalAlpha = opacity * a;
      ctx.fillStyle = h === 0 ? '#f0628c' : '#ff9cb8';
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.55, u * 0.28);
      ctx.beginPath();
      ctx.moveTo(0, s * 1.1);
      ctx.lineTo(-s * 1.15, -s * 0.15);
      ctx.lineTo(-s * 0.62, -s * 0.95);
      ctx.lineTo(0, -s * 0.32);
      ctx.lineTo(s * 0.62, -s * 0.95);
      ctx.lineTo(s * 1.15, -s * 0.15);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  } else if (kind === 'birthday_star' || kind === 'birthday_cheer') {
    // Festive fluttering confetti ribbons + warm birthday cake sparkle above celebrating crew!
    const confettiColors = ['#ff5f87', '#ffd147', '#4cc9f0', '#70e07d', '#c77dff', '#ff9642'];
    const count = kind === 'birthday_star' ? 6 : 4;
    for (let c = 0; c < count; c++) {
      const p = (timeSec * 0.85 + phase * 1.7 + c / count) % 1;
      const spread = (c - (count - 1) * 0.5) * u * 2.5;
      const cx = sx + spread + Math.sin(p * Math.PI * 3 + c * 2.1) * u * 2.1;
      const cy = sy - u * (24.5 + p * 15.0);
      const a = Math.sin(p * Math.PI) * 0.96;
      if (a <= 0.05) continue;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(timeSec * 4.5 + c * 1.3);
      ctx.globalAlpha = opacity * a;
      ctx.fillStyle = confettiColors[c % confettiColors.length];
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.45, u * 0.22);
      const w = u * 1.35;
      const h = u * 0.85;
      ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
      ctx.strokeRect(-w * 0.5, -h * 0.5, w, h);
      ctx.restore();
    }
    if (kind === 'birthday_star') {
      // Crisp floating birthday cake medallion above the Birthday Star!
      const bob = Math.sin(timeSec * 4.0) * u * 1.2;
      const mx = sx;
      const my = sy - u * 30.5 + bob;
      ctx.save();
      ctx.globalAlpha = opacity * 0.96;
      ctx.fillStyle = '#fff6e0';
      ctx.strokeStyle = '#d94872';
      ctx.lineWidth = Math.max(0.9, u * 0.42);
      ctx.beginPath();
      ctx.arc(mx, my, u * 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Tiny cake tier + pink frosting + candle flame
      ctx.fillStyle = '#f2c17d';
      ctx.fillRect(mx - u * 1.8, my - u * 0.2, u * 3.6, u * 1.8);
      ctx.fillStyle = '#ff7aa2';
      ctx.fillRect(mx - u * 1.8, my - u * 0.7, u * 3.6, u * 0.7);
      ctx.fillStyle = '#ffcf48';
      ctx.beginPath();
      ctx.arc(mx, my - u * 1.55, u * 0.62, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (
    kind === 'bouquet_give' ||
    kind === 'bouquet_receive' ||
    kind === 'lovers_picnic' ||
    kind === 'lovers_stargaze'
  ) {
    // Romantic rose-gold floating hearts (+ soft star sparkles while stargazing!)
    const midX = opts.partnerScreenPos ? (sx + opts.partnerScreenPos[0]) * 0.5 : sx;
    const midY = opts.partnerScreenPos ? Math.min(sy, opts.partnerScreenPos[1]) : sy;
    const rate = timeSec * 0.92 + phase * 1.9;
    const count = kind === 'lovers_picnic' || kind === 'lovers_stargaze' ? 3 : 2;
    for (let h = 0; h < count; h++) {
      const hp = (rate + h / count) % 1;
      const hx = midX + Math.sin(hp * Math.PI * 2 + h * 2.3) * u * 3.6;
      const hy = midY - u * (22.0 + hp * 14.5);
      const a = Math.sin(hp * Math.PI) * 0.96;
      if (a <= 0.05) continue;
      ctx.save();
      ctx.translate(hx, hy);
      const s = u * (1.28 + (h % 2) * 0.28);
      ctx.globalAlpha = opacity * a;
      ctx.fillStyle = h === 0 ? '#e64272' : h === 1 ? '#ff8fb3' : '#ffd262';
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.55, u * 0.28);
      ctx.beginPath();
      ctx.moveTo(0, s * 1.1);
      ctx.lineTo(-s * 1.15, -s * 0.15);
      ctx.lineTo(-s * 0.62, -s * 0.95);
      ctx.lineTo(0, -s * 0.32);
      ctx.lineTo(s * 0.62, -s * 0.95);
      ctx.lineTo(s * 1.15, -s * 0.15);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    if (kind === 'lovers_stargaze') {
      for (let s = 0; s < 5; s++) {
        const sp = (rate * 1.15 + s / 5) % 1;
        const sxStar = midX + Math.cos(sp * Math.PI * 2 + s * 1.4) * u * (4.2 + s);
        const syStar = midY - u * (26.0 + sp * 10.0 + (s % 2) * 3.0);
        const a = Math.sin(sp * Math.PI) * 0.9;
        if (a <= 0.05) continue;
        const r = u * (0.55 + (s % 2) * 0.25);
        ctx.save();
        ctx.globalAlpha = opacity * a;
        ctx.fillStyle = s % 2 === 0 ? '#fff6d0' : '#dce9ff';
        ctx.beginPath();
        ctx.moveTo(sxStar, syStar - r);
        ctx.lineTo(sxStar + r * 0.3, syStar - r * 0.3);
        ctx.lineTo(sxStar + r, syStar);
        ctx.lineTo(sxStar + r * 0.3, syStar + r * 0.3);
        ctx.lineTo(sxStar, syStar + r);
        ctx.lineTo(sxStar - r * 0.3, syStar + r * 0.3);
        ctx.lineTo(sxStar - r, syStar);
        ctx.lineTo(sxStar - r * 0.3, syStar - r * 0.3);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  }

  ctx.restore();
}

const UMBRELLA_SWATCHES = [
  { main: '#c94b3b', hi: '#e36f5d', shade: '#993428' }, // berry red
  { main: '#d89c36', hi: '#eec060', shade: '#a67420' }, // honey mustard
  { main: '#3e7d58', hi: '#5ea178', shade: '#2a5a3e' }, // sage forest
  { main: '#4872a3', hi: '#6a96c7', shade: '#31527a' }, // cornflower slate
  { main: '#965588', hi: '#b876a9', shade: '#6f3a63' }, // heather plum
];

/**
 * Draws a charming rain umbrella held above a farmer during showers.
 * Supports both Classic Illustrated (smooth scalloped canopy) and Low-Poly 3D (faceted dome panels).
 */
export function drawFarmerUmbrella(ctx, sx, sy, scale, palette, opts = {}) {
  const opacity = opts.opacity ?? 1;
  if (opacity <= 0.02) return;
  const u = scale * 0.056;
  const facing = opts.facing ?? 1;
  const timeSec = opts.timeSec ?? 0;
  const phase = opts.phase ?? 0;
  const lowPoly3D = !!opts.lowPoly3D;
  const ink = palette?.ink || '#1d2b20';
  const swIdx = Math.abs(Math.round(phase * 17)) % UMBRELLA_SWATCHES.length;
  const sw = UMBRELLA_SWATCHES[swIdx];

  const sway = Math.sin(timeSec * 3.1 + phase * 6) * u * 0.45;
  const handX = sx + facing * u * 2.8;
  const handY = sy - u * (lowPoly3D ? 11.0 : 8.6);
  const topX = sx + facing * u * 1.1 + sway;
  const topY = sy - u * (lowPoly3D ? 28.0 : 24.4);
  const rX = u * (lowPoly3D ? 10.6 : 9.8);
  const rY = u * (lowPoly3D ? 5.6 : 5.2);

  ctx.save();
  ctx.globalAlpha = opacity;

  // Wooden shaft & curved J-handle
  ctx.strokeStyle = '#6b4322';
  ctx.lineWidth = Math.max(1.2, u * 0.72);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(handX, handY + u * 1.0);
  ctx.lineTo(topX, topY - u * 1.1);
  ctx.stroke();

  if (lowPoly3D) {
    // True Faceted Low-Poly 3D 4-panel polygonal umbrella dome (Artazen Edged!)
    const rimY = topY + rY;
    const pts = [
      [topX - rX, rimY + u * 0.6],
      [topX - rX * 0.46, rimY + u * 1.4],
      [topX + rX * 0.14, rimY + u * 1.5],
      [topX + rX * 0.68, rimY + u * 1.1],
      [topX + rX, rimY + u * 0.4],
    ];
    const panelColors = [sw.hi, sw.main, sw.shade, sw.main];
    ctx.lineJoin = 'miter';
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.95, u * 0.46);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = panelColors[i];
      ctx.beginPath();
      ctx.moveTo(topX, topY);
      ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.lineTo(pts[i + 1][0], pts[i + 1][1]);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    // Finial tip
    ctx.fillStyle = '#e6c373';
    ctx.beginPath();
    ctx.moveTo(topX, topY - u * 1.5);
    ctx.lineTo(topX + u * 0.75, topY);
    ctx.lineTo(topX - u * 0.75, topY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    // Classic Illustrated scalloped storybook dome
    const rimY = topY + rY;
    ctx.fillStyle = sw.main;
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(1.0, u * 0.52);
    ctx.beginPath();
    ctx.moveTo(topX - rX, rimY);
    ctx.quadraticCurveTo(topX - rX * 0.75, topY - u * 0.6, topX, topY - u * 0.4);
    ctx.quadraticCurveTo(topX + rX * 0.75, topY - u * 0.6, topX + rX, rimY);
    // 3 cozy scalloped arches along bottom rim
    ctx.quadraticCurveTo(topX + rX * 0.66, rimY - u * 1.2, topX + rX * 0.33, rimY + u * 0.35);
    ctx.quadraticCurveTo(topX, rimY - u * 1.15, topX - rX * 0.33, rimY + u * 0.35);
    ctx.quadraticCurveTo(topX - rX * 0.66, rimY - u * 1.2, topX - rX, rimY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Sunlit left canopy highlight + rib lines
    ctx.fillStyle = sw.hi;
    ctx.globalAlpha = opacity * 0.5;
    ctx.beginPath();
    ctx.moveTo(topX - rX * 0.85, rimY - u * 0.4);
    ctx.quadraticCurveTo(topX - rX * 0.55, topY + u * 0.2, topX, topY - u * 0.1);
    ctx.quadraticCurveTo(topX - rX * 0.25, rimY - u * 1.5, topX - rX * 0.33, rimY + u * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = opacity;

    ctx.strokeStyle = 'rgba(28, 36, 30, 0.32)';
    ctx.lineWidth = Math.max(0.7, u * 0.34);
    for (const frac of [-0.33, 0.33]) {
      ctx.beginPath();
      ctx.moveTo(topX, topY - u * 0.2);
      ctx.quadraticCurveTo(topX + rX * frac * 0.9, topY + rY * 0.45, topX + rX * frac, rimY + u * 0.2);
      ctx.stroke();
    }
    // Brass finial knob
    ctx.fillStyle = '#e6c373';
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.7, u * 0.38);
    ctx.beginPath();
    ctx.arc(topX, topY - u * 0.85, Math.max(1.1, u * 0.65), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Tiny shimmering rain droplets bouncing off the umbrella canopy!
  for (let d = 0; d < 2; d++) {
    const dp = (timeSec * 2.4 + phase * 3 + d * 0.5) % 1;
    const dx = topX + (d === 0 ? -rX * 0.55 : rX * 0.48) + (d === 0 ? -dp : dp) * u * 2.4;
    const dy = topY + rY * 0.35 - Math.sin(dp * Math.PI) * u * 2.5;
    ctx.fillStyle = `rgba(220, 240, 255, ${(1 - dp) * 0.85})`;
    ctx.beginPath();
    ctx.arc(dx, dy, Math.max(0.85, u * 0.48), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawWinterScarfClassic(ctx, sx, sy, scale, palette, opts = {}) {
  const u = scale * 0.056;
  const facing = opts.facing ?? 1;
  const timeSec = opts.timeSec ?? 0;
  const phase = opts.phase ?? 0;
  const colors = ['#cc433b', '#2e7048', '#c88d2c', '#6e4c86'];
  const scarfCol = colors[Math.abs(Math.round(phase * 13)) % colors.length];
  const flutter = Math.sin(timeSec * 5.2 + phase * 5) * u * 0.95;

  ctx.save();
  ctx.globalAlpha = opts.opacity ?? 1;
  ctx.fillStyle = scarfCol;
  ctx.strokeStyle = palette?.ink || '#1d2b20';
  ctx.lineWidth = Math.max(0.65, u * 0.42);

  // Cozy neck wrap
  ctx.beginPath();
  ctx.roundRect(sx - u * 2.5, sy - u * 11.4, u * 5.0, u * 1.85, u * 0.8);
  ctx.fill();
  ctx.stroke();

  // Fluttering trailing knit tail
  ctx.beginPath();
  ctx.moveTo(sx - facing * u * 1.4, sy - u * 10.6);
  ctx.quadraticCurveTo(
    sx - facing * u * 4.4,
    sy - u * 10.8 + flutter * 0.5,
    sx - facing * u * 6.4,
    sy - u * 8.6 + flutter
  );
  ctx.lineTo(sx - facing * u * 5.2, sy - u * 7.5 + flutter);
  ctx.quadraticCurveTo(
    sx - facing * u * 3.4,
    sy - u * 9.3 + flutter * 0.5,
    sx - facing * u * 1.1,
    sy - u * 9.5
  );
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cream knit stripe near tip
  ctx.strokeStyle = '#f8eedc';
  ctx.lineWidth = Math.max(0.75, u * 0.52);
  ctx.beginPath();
  ctx.moveTo(sx - facing * u * 5.3, sy - u * 8.6 + flutter * 0.85);
  ctx.lineTo(sx - facing * u * 4.6, sy - u * 7.8 + flutter * 0.85);
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws any official Artazen Farmer (`ARTAZEN_FARMERS`) or legacy farmer role
 * scaled cleanly in world meters.
 */
export function drawFarmer(ctx, sx, sy, scale, palette, opts = {}) {
  if ((opts.opacity ?? 1) <= 0.01) return;

  const isSkating = opts.state === 'skating';
  if (isSkating) {
    const facing = opts.facing ?? 1;
    const skateLean = opts.skateLean ?? 0;
    const timeSec = opts.timeSec ?? 0;
    const u = scale * 0.056;

    // 1. Crisp white ice-spray flecks kicking off behind the back skating blade!
    ctx.save();
    for (let k = 0; k < 4; k++) {
      const p = ((timeSec * 2.2 + k * 0.25) % 1);
      const spX = sx - facing * (u * (4.2 + p * 8.5));
      const spY = sy - u * (0.4 + Math.sin(p * Math.PI) * 3.2) + (k - 1.5) * u * 0.6;
      ctx.fillStyle = `rgba(242, 251, 255, ${(1 - p) * 0.82})`;
      ctx.beginPath();
      ctx.arc(spX, spY, (1.1 + (1 - p) * 1.1) * (u / 1.05), 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Glinting curved steel ice-skate blades under boots!
    ctx.translate(sx, sy);
    ctx.rotate(skateLean);
    const bladeGrad = ctx.createLinearGradient(-u * 5, 0, u * 5, 0);
    bladeGrad.addColorStop(0, '#c8dce8');
    bladeGrad.addColorStop(0.5, '#ffffff');
    bladeGrad.addColorStop(1, '#9ab8cc');
    ctx.strokeStyle = '#3a5060';
    ctx.lineWidth = Math.max(1.2, u * 0.95);
    ctx.lineCap = 'round';
    for (const bx of [-u * 2.2, u * 2.1]) {
      ctx.beginPath();
      ctx.moveTo(bx - facing * u * 2.4, u * 0.45);
      ctx.lineTo(bx + facing * u * 2.9, u * 0.45);
      ctx.quadraticCurveTo(bx + facing * u * 3.8, u * 0.1, bx + facing * u * 3.6, -u * 0.45);
      ctx.stroke();
      ctx.strokeStyle = bladeGrad;
      ctx.lineWidth = Math.max(0.8, u * 0.55);
      ctx.stroke();
      ctx.strokeStyle = '#3a5060';
      ctx.lineWidth = Math.max(1.2, u * 0.95);
    }

    // 3. Draw the farmer with smooth gliding stride (lifted slightly onto blades)
    const innerOpts = { ...opts, state: 'walking', strideAmp: 0.72 };
    const artazenSpec = ARTAZEN_FARMER_BY_ID[opts.assetId];
    if (artazenSpec) {
      drawArtazenFarmer(ctx, 0, -u * 0.9, scale, palette, artazenSpec, innerOpts);
    } else if (opts.assetId === 'farmer_gardener') {
      drawGardenerGirl(ctx, 0, -u * 0.9, scale, palette, innerOpts);
    } else if (opts.assetId === 'farmer_hand') {
      drawFarmHand(ctx, 0, -u * 0.9, scale, palette, innerOpts);
    } else if (opts.assetId === 'farmer_shepherd') {
      drawMeadowShepherd(ctx, 0, -u * 0.9, scale, palette, innerOpts);
    }

    // 4. Cozy fluttering winter scarf streaming behind the skater's collar!
    const flutter = Math.sin(timeSec * 6.5 + (opts.phase || 0) * 5) * u * 1.2;
    ctx.fillStyle = '#cc433b';
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = Math.max(0.7, u * 0.45);
    ctx.beginPath();
    ctx.moveTo(-facing * u * 1.2, -u * 10.5);
    ctx.quadraticCurveTo(
      -facing * u * 5.2,
      -u * 11.1 + flutter * 0.5,
      -facing * u * 7.8,
      -u * 8.9 + flutter
    );
    ctx.lineTo(-facing * u * 6.4, -u * 7.5 + flutter);
    ctx.quadraticCurveTo(
      -facing * u * 4.0,
      -u * 9.3 + flutter * 0.5,
      -facing * u * 1.0,
      -u * 9.2
    );
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Cream knit stripe on scarf tip
    ctx.strokeStyle = '#f8eedc';
    ctx.lineWidth = Math.max(0.85, u * 0.6);
    ctx.beginPath();
    ctx.moveTo(-facing * u * 6.5, -u * 8.9 + flutter * 0.85);
    ctx.lineTo(-facing * u * 5.7, -u * 7.9 + flutter * 0.85);
    ctx.stroke();

    ctx.restore();
    return;
  }

  const artazenSpec = ARTAZEN_FARMER_BY_ID[opts.assetId];
  if (artazenSpec) {
    const isHarvesting =
      opts.state === 'harvesting' ||
      opts.state === 'barn_chores' ||
      opts.state === 'feeding_chickens' ||
      opts.state === 'tending_animals' ||
      opts.state === 'checking_wheel';
    if (isHarvesting) {
      const timeSec = opts.timeSec ?? 0;
      const facing = opts.facing ?? 1;
      const u = scale * 0.056;
      const workWave = Math.sin(timeSec * 4.4 + (opts.phase || 0) * 6);
      const bendAngle = facing * (0.09 + 0.065 * workWave);
      const bobY = Math.max(0, workWave) * u * 1.15;
      ctx.save();
      ctx.translate(sx, sy + bobY);
      ctx.rotate(bendAngle);
      drawArtazenFarmer(ctx, 0, 0, scale, palette, artazenSpec, {
        ...opts,
        walkCycle: timeSec * 4.6 + (opts.phase || 0) * 5,
        strideAmp: 0.28,
      });
      if (opts.season === 'winter') {
        drawWinterScarfClassic(ctx, 0, 0, scale, palette, opts);
      }
      ctx.restore();
      drawHarvestWorkProp(ctx, sx, sy, scale, palette, opts);
      if (opts.weather === 'rain') {
        drawFarmerUmbrella(ctx, sx, sy, scale, palette, opts);
      }
      return;
    }
    drawArtazenFarmer(ctx, sx, sy, scale, palette, artazenSpec, opts);
    if (opts.season === 'winter') {
      drawWinterScarfClassic(ctx, sx, sy, scale, palette, opts);
    }
    if (opts.state === 'fishing' || opts.state === 'ice_fishing') {
      drawFishingRodAndBobber(ctx, sx, sy, scale, palette, opts);
    } else if (opts.carryingGood) {
      drawCarriedFarmGoods(ctx, sx, sy, scale, palette, opts);
    }
    if (opts.weather === 'rain' || opts.weather === 'storm') {
      drawFarmerUmbrella(ctx, sx, sy, scale, palette, opts);
    }
    return;
  }
  if (opts.assetId === 'farmer_gardener') {
    drawGardenerGirl(ctx, sx, sy, scale, palette, opts);
    if (opts.state === 'fishing' || opts.state === 'ice_fishing') {
      drawFishingRodAndBobber(ctx, sx, sy, scale, palette, opts);
    } else if (opts.carryingGood) {
      drawCarriedFarmGoods(ctx, sx, sy, scale, palette, opts);
    }
    return;
  }
  if (opts.assetId === 'farmer_hand') {
    drawFarmHand(ctx, sx, sy, scale, palette, opts);
    return;
  }
  if (opts.assetId === 'farmer_shepherd') {
    drawMeadowShepherd(ctx, sx, sy, scale, palette, opts);
    return;
  }
  const {
    assetId = 'farmer_steward',
    facing = 1,
    variant = 0,
    tool = 'watering_can',
    crateKind = 'apples',
    walkCycle = 0,
    state = 'walking',
    timeSec = 0,
    phase = 0,
    night = false,
    forceLantern = false,
    opacity = 1,
  } = opts;

  if (opacity <= 0.01) return;

  const isBeekeeper = assetId === 'farmer_beekeeper';
  const ink = palette.ink;
  const u = scale * 0.056 * (0.90 + 0.10 * opacity); // ~1.48m tall figure; eases gently as they step through doorway
  const walking = state === 'walking' || state === 'entering' || state === 'exiting';
  const yielding = state === 'yielding';
  const wavingHello = yielding && opts.waving === true;
  const stride = walking ? Math.sin(walkCycle) : 0;
  const bob = walking ? Math.abs(Math.cos(walkCycle)) * u * 1.15 : Math.sin(timeSec * 2.2 + phase * 7) * u * 0.35;
  const tendLean = !walking && !yielding ? Math.sin(timeSec * 2.4 + phase * 5) * 0.07 + 0.06 : 0;
  const carryLantern = night || forceLantern;

  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.translate(sx, sy);

  // Soft warm dusk lantern pool on the path ground beneath the farmer!
  if (carryLantern) {
    const glowR = u * 18;
    const grd = ctx.createRadialGradient(facing * u * 3.5, -u * 1, 1, facing * u * 3.5, -u * 1, glowR);
    grd.addColorStop(0, 'rgba(255, 224, 138, 0.34)');
    grd.addColorStop(0.55, 'rgba(255, 198, 96, 0.14)');
    grd.addColorStop(1, 'rgba(255, 190, 80, 0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.ellipse(facing * u * 3.5, -u * 0.5, glowR, glowR * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ground contact shadow
  ctx.fillStyle = palette.shadow;
  ctx.beginPath();
  ctx.ellipse(u * 0.8, u * 0.7, u * 5.8, u * 2.7, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(facing, 1);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const lw = Math.max(1.05, u * 0.95);
  const outfit = STEWARD_OUTFITS[Math.abs(variant) % STEWARD_OUTFITS.length];
  const beeOutfit = BEEKEEPER_OUTFITS[Math.abs(variant) % BEEKEEPER_OUTFITS.length];

  // ---- 1. Stepping Boots ----
  const bootBackX = -u * 1.9 - stride * u * 2.3;
  const bootBackY = -u * 1.1 - Math.max(0, -stride) * u * 1.1;
  const bootFrontX = u * 1.7 + stride * u * 2.3;
  const bootFrontY = -u * 0.9 - Math.max(0, stride) * u * 1.1;

  for (const [bx, by, shade] of [
    [bootBackX, bootBackY, '#3a291d'],
    [bootFrontX, bootFrontY, '#4f3827'],
  ]) {
    ctx.fillStyle = shade;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.ellipse(bx + u * 0.4, by, u * 2.1, u * 1.35, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // ---- 2. Torso & Overalls / Beekeeper Smock (gentle bounce & tending lean) ----
  ctx.save();
  ctx.translate(0, -u * 3.2 - bob);
  ctx.rotate(tendLean);

  // Back arm (cheerful wave only when someone is actually nearby to greet!)
  const backArmSwing = wavingHello
    ? -2.1 + Math.sin(timeSec * 6.5) * 0.25
    : walking
    ? -stride * 0.35
    : -0.15;
  ctx.save();
  ctx.translate(-u * 3.2, -u * 6.5);
  ctx.rotate(backArmSwing);
  ctx.strokeStyle = ink;
  ctx.lineWidth = u * 2.4;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-u * 1.6, u * 4.0);
  ctx.stroke();
  ctx.strokeStyle = isBeekeeper ? beeOutfit.smockShade : outfit.shirt;
  ctx.lineWidth = u * 1.3;
  ctx.stroke();
  ctx.restore();

  // Main rounded body silhouette
  ctx.fillStyle = isBeekeeper ? beeOutfit.smock : outfit.shirt;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.roundRect(-u * 4.5, -u * 9.8, u * 9.0, u * 9.2, u * 3.4);
  ctx.fill();
  ctx.stroke();

  if (isBeekeeper) {
    // Cozy beekeeping smock sash, chest pocket & shaded hem
    ctx.fillStyle = beeOutfit.smockShade;
    ctx.beginPath();
    ctx.roundRect(-u * 4.2, -u * 3.4, u * 8.4, u * 2.6, u * 1.2);
    ctx.fill();
    ctx.strokeStyle = '#9c8e73';
    ctx.lineWidth = lw * 0.75;
    ctx.beginPath();
    ctx.moveTo(-u * 4.1, -u * 3.4);
    ctx.lineTo(u * 4.1, -u * 3.4);
    ctx.stroke();
    // Little brass buckle
    ctx.fillStyle = '#d9a94c';
    ctx.fillRect(-u * 0.8, -u * 4.0, u * 1.6, u * 1.2);
  } else {
    // Bib overalls + sturdy shoulder straps + brass buttons!
    ctx.fillStyle = outfit.overalls;
    ctx.beginPath();
    ctx.roundRect(-u * 4.3, -u * 6.4, u * 8.6, u * 5.7, [u * 1.0, u * 1.0, u * 2.8, u * 2.8]);
    ctx.fill();
    // Bib chest panel
    ctx.fillRect(-u * 2.6, -u * 8.4, u * 5.2, u * 2.6);
    // Straps
    ctx.fillStyle = outfit.overallsDark;
    ctx.fillRect(-u * 2.8, -u * 9.5, u * 1.15, u * 2.2);
    ctx.fillRect(u * 1.65, -u * 9.5, u * 1.15, u * 2.2);
    // Tiny gleaming brass overall buttons
    ctx.fillStyle = '#f0cc68';
    ctx.beginPath();
    ctx.arc(-u * 2.1, -u * 7.5, u * 0.55, 0, Math.PI * 2);
    ctx.arc(u * 2.1, -u * 7.5, u * 0.55, 0, Math.PI * 2);
    ctx.fill();
    // Crisp overalls outline
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.roundRect(-u * 4.4, -u * 9.8, u * 8.8, u * 9.2, u * 3.4);
    ctx.stroke();
    // Cozy neckerchief triangle at collar
    ctx.fillStyle = outfit.scarf;
    ctx.beginPath();
    ctx.moveTo(-u * 2.1, -u * 9.7);
    ctx.lineTo(u * 2.1, -u * 9.7);
    ctx.lineTo(u * 0.3, -u * 7.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // ---- 3. Head & Storybook Hat / Beekeeper Veil ----
  const headY = -u * 13.6;
  ctx.fillStyle = isBeekeeper ? '#f0c49b' : outfit.skin;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.arc(0, headY, u * 4.0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (isBeekeeper) {
    // Translucent mesh beekeeping veil draped from wide hat brim to collar
    ctx.fillStyle = beeOutfit.veil;
    ctx.strokeStyle = '#6b7e8a';
    ctx.lineWidth = lw * 0.8;
    ctx.beginPath();
    ctx.roundRect(-u * 4.4, headY - u * 2.4, u * 8.8, u * 6.8, u * 1.4);
    ctx.fill();
    ctx.stroke();
    // Subtle netted mesh cross-lines
    ctx.strokeStyle = 'rgba(72, 96, 108, 0.36)';
    ctx.lineWidth = Math.max(0.55, u * 0.35);
    ctx.beginPath();
    for (let mx = -3; mx <= 3; mx += 2) {
      ctx.moveTo(u * mx, headY - u * 2.2);
      ctx.lineTo(u * mx, headY + u * 4.1);
    }
    ctx.moveTo(-u * 4.1, headY + u * 0.2);
    ctx.lineTo(u * 4.1, headY + u * 0.2);
    ctx.moveTo(-u * 4.1, headY + u * 2.2);
    ctx.lineTo(u * 4.1, headY + u * 2.2);
    ctx.stroke();

    // Beekeeper sunhat brim & crown
    ctx.fillStyle = beeOutfit.hat;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.ellipse(0, headY - u * 2.4, u * 6.8, u * 2.1, -0.04, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = beeOutfit.hatShade;
    ctx.beginPath();
    ctx.arc(0, headY - u * 2.8, u * 3.7, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Slate hatband
    ctx.strokeStyle = beeOutfit.ribbon;
    ctx.lineWidth = u * 1.05;
    ctx.beginPath();
    ctx.moveTo(-u * 3.4, headY - u * 3.0);
    ctx.lineTo(u * 3.4, headY - u * 3.0);
    ctx.stroke();
  } else {
    // Expressive little storybook eyes & rosy cheek!
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(u * 1.2, headY + u * 0.1, u * 0.58, 0, Math.PI * 2);
    ctx.arc(u * 3.0, headY + u * 0.1, u * 0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(224, 118, 108, 0.52)';
    ctx.beginPath();
    ctx.ellipse(u * 0.6, headY + u * 1.2, u * 0.85, u * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Iconic wide-brimmed woven golden straw sunhat!
    ctx.fillStyle = '#e7c268';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.ellipse(u * 0.2, headY - u * 2.1, u * 7.2, u * 2.3, -0.06, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Rounded straw hat crown
    ctx.fillStyle = '#f0d07e';
    ctx.beginPath();
    ctx.arc(0, headY - u * 2.5, u * 3.9, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Colorful ribbon band + tiny fluttering tail
    ctx.strokeStyle = outfit.ribbon;
    ctx.lineWidth = u * 1.15;
    ctx.beginPath();
    ctx.moveTo(-u * 3.6, headY - u * 2.8);
    ctx.lineTo(u * 3.6, headY - u * 2.8);
    ctx.stroke();
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.7;
    ctx.beginPath();
    ctx.moveTo(-u * 3.7, headY - u * 3.3);
    ctx.lineTo(u * 3.7, headY - u * 3.3);
    ctx.stroke();
  }

  // ---- 4. Front Arm + Farm-Matched Tool (Watering Can / Basket / Milk Pail / Hive Smoker / Dusk Lantern!) ----
  const armSwing = walking ? stride * 0.34 : Math.sin(timeSec * 2.8 + phase * 4) * 0.18;
  ctx.save();
  ctx.translate(u * 3.0, -u * 6.6);
  ctx.rotate(armSwing);

  // Arm sleeve
  ctx.strokeStyle = ink;
  ctx.lineWidth = u * 2.5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(u * 2.4, u * 3.6);
  ctx.stroke();
  ctx.strokeStyle = isBeekeeper ? beeOutfit.smock : outfit.shirt;
  ctx.lineWidth = u * 1.35;
  ctx.stroke();
  // Hand / leather glove
  ctx.fillStyle = isBeekeeper ? beeOutfit.gloves : outfit.skin;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw * 0.85;
  ctx.beginPath();
  ctx.arc(u * 2.6, u * 3.8, u * 1.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Held prop right in hand!
  ctx.translate(u * 2.8, u * 4.4);
  if (carryLantern) {
    // Warm glowing brass dusk lantern!
    ctx.strokeStyle = '#5c4324';
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.arc(0, u * 0.4, u * 1.2, Math.PI, 0);
    ctx.stroke();
    // Glowing amber glass chamber
    ctx.fillStyle = '#ffe58f';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.roundRect(-u * 1.4, u * 0.8, u * 2.8, u * 3.3, u * 0.6);
    ctx.fill();
    ctx.stroke();
    // Brass cap & base
    ctx.fillStyle = '#8c6230';
    ctx.fillRect(-u * 1.7, u * 0.4, u * 3.4, u * 0.75);
    ctx.fillRect(-u * 1.6, u * 3.8, u * 3.2, u * 0.7);
    // Inner bright flame core
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, u * 2.3, u * 0.65, 0, Math.PI * 2);
    ctx.fill();
  } else if (isBeekeeper || tool === 'hive_smoker') {
    // Brass apiary hive smoker with rising cream smoke puffs!
    ctx.fillStyle = '#c99442';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.roundRect(-u * 1.5, u * 0.4, u * 3.0, u * 3.4, u * 0.6);
    ctx.fill();
    ctx.stroke();
    // Conical nozzle
    ctx.beginPath();
    ctx.moveTo(-u * 1.2, u * 0.5);
    ctx.lineTo(u * 1.4, u * 0.5);
    ctx.lineTo(u * 1.9, -u * 1.3);
    ctx.lineTo(u * 0.6, -u * 1.3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Gentle animated smoke curls when tending hives!
    if (!walking) {
      ctx.save();
      const baseAlpha = ctx.globalAlpha;
      for (let s = 0; s < 3; s++) {
        const cyc = (timeSec * 0.75 + s * 0.33 + phase) % 1;
        ctx.fillStyle = 'rgba(248, 245, 232, 0.72)';
        ctx.globalAlpha = baseAlpha * (1 - cyc) * 0.7;
        ctx.beginPath();
        ctx.arc(u * (1.8 + cyc * 3.5), -u * (2.0 + cyc * 5.8), u * (0.9 + cyc * 1.4), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  } else if (tool === 'milk_pail') {
    // Gleaming tin dairy milk pail with frothy cream rim
    ctx.fillStyle = '#cfd9de';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.moveTo(-u * 1.7, u * 0.4);
    ctx.lineTo(u * 1.7, u * 0.4);
    ctx.lineTo(u * 1.35, u * 3.8);
    ctx.lineTo(-u * 1.35, u * 3.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff9eb';
    ctx.beginPath();
    ctx.ellipse(0, u * 0.5, u * 1.5, u * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (tool === 'harvest_basket') {
    // Woven wicker harvest basket brimming with farm-matched produce!
    ctx.fillStyle = '#c99754';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.moveTo(-u * 2.2, u * 0.5);
    ctx.lineTo(u * 2.2, u * 0.5);
    ctx.lineTo(u * 1.6, u * 3.5);
    ctx.lineTo(-u * 1.6, u * 3.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    const cargoColor =
      crateKind === 'pumpkins'
        ? '#e87e2e'
        : crateKind === 'mushrooms'
        ? '#d14334'
        : crateKind === 'grapes'
        ? '#6a4182'
        : crateKind === 'flowers'
        ? '#e85d7a'
        : '#d64538';
    ctx.fillStyle = cargoColor;
    for (const [cx, cy] of [[-u * 1.0, u * 0.2], [u * 0.1, -u * 0.2], [u * 1.1, u * 0.2]]) {
      ctx.beginPath();
      ctx.arc(cx, cy, u * 0.95, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  } else {
    // Tin/copper garden watering can — tips gently with tiny water droplets when pausing!
    const tilt = !walking ? 0.34 + Math.sin(timeSec * 3.2 + phase) * 0.08 : 0;
    ctx.rotate(tilt);
    ctx.fillStyle = '#5c93a8';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.roundRect(-u * 1.8, u * 0.4, u * 3.4, u * 3.0, u * 0.6);
    ctx.fill();
    ctx.stroke();
    // Spout
    ctx.beginPath();
    ctx.moveTo(u * 1.4, u * 2.4);
    ctx.lineTo(u * 3.8, u * 0.6);
    ctx.lineTo(u * 3.4, u * 0.1);
    ctx.lineTo(u * 1.2, u * 1.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (!walking) {
      ctx.save();
      const baseAlpha = ctx.globalAlpha;
      ctx.fillStyle = palette.rippleBright;
      for (let d = 0; d < 3; d++) {
        const cyc = (timeSec * 2.6 + d * 0.33) % 1;
        ctx.globalAlpha = baseAlpha * Math.sin(cyc * Math.PI) * 0.85;
        ctx.beginPath();
        ctx.arc(u * (4.1 + cyc * 2.4), u * (0.9 + cyc * 3.6), u * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
  ctx.restore();

  ctx.restore(); // end torso
  ctx.restore(); // end farmer
}
