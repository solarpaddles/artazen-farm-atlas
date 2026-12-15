import { cameraDepth, TOWARD_CAMERA } from '../core/camera.js';
import { lerp, localToWorld2D } from '../core/geometry.js';
import { createRng } from '../core/prng.js';
import { isPointInPond, isPointInWater } from '../generator/validate.js';
import { evaluateDuckState } from './fauna.js';
import {
  drawLowPolyBellRinger,
  drawLowPolyBonfire,
  drawLowPolyCiderStand,
  drawLowPolyFestivalLantern,
  drawLowPolySkyLantern,
  drawLowPolyGhost,
  drawLowPolyHalloweenVisitor,
  drawLowPolyHarvestFeastTable,
  drawLowPolyHolidayTree,
  drawLowPolyHotAirBalloon,
  drawLowPolyJackOLantern,
  drawLowPolyKite,
  drawLowPolyKiteMaker,
  drawLowPolyKiteStake,
  drawLowPolyLuteBard,
  drawLowPolyMaypole,
  drawLowPolyMeadowPainter,
  drawLowPolyPackPony,
  drawLowPolyPicnicBlanket,
  drawLowPolyPieBaker,
  drawLowPolyRedFox,
  drawLowPolySanta,
  drawLowPolyScarecrow,
  drawLowPolySkyWitch,
  drawLowPolySleighAndReindeer,
  drawLowPolySnowman,
  drawLowPolySnowySwan,
  drawLowPolyStargazer,
  drawLowPolyTravelingPeddler,
  drawLowPolyTreeHolidayLights,
  drawLowPolyVillagePostman,
  drawLowPolyWhiteStag,
  drawLowPolyWoodlandHerbalist,
} from './lowPolyWorld.js';

/**
 * Pure-Code Rare Events, Special Guests & Seasonal Holidays Renderer.
 *
 * All 7 Almanac Rare Events render cleanly in both Illustrated & Pixel Art modes,
 * depth-sort naturally with structures/trees/bridges, and reuse real parcel paths,
 * creek geometry, and cottage landmarks so nothing ever collides or walks on water.
 */

function sampleRoute(pts, distTarget, forward) {
  if (!pts || pts.length === 0) return { pos: [0, 0, 0], facing: 1, isBridge: false };
  if (pts.length === 1) {
    const p = pts[0];
    return { pos: [p[0], p[1], p[2] || 0], facing: 1, isBridge: !!(p[3] || (p[2] || 0) > 0.14) };
  }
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
  const a = pts[idx];
  const b = pts[idx + 1];
  const x = lerp(a[0], b[0], f);
  const y = lerp(a[1], b[1], f);
  const z = lerp(a[2] || 0, b[2] || 0, f);
  const dx = forward ? b[0] - a[0] : a[0] - b[0];
  const dy = forward ? b[1] - a[1] : a[1] - b[1];
  const { facing, screenHeading } = worldDirToScreen(dx, dy);
  const isBridge = !!(a[3] || b[3] || z > 0.14);
  return { pos: [x, y, z], facing, screenHeading, isBridge, totalDist };
}

function evaluateVisitorAlongRoad(parcel, timeSec, { speed = 1.05, phase = 0.25, trailBehind = 0 } = {}) {
  const mainFarmer = parcel.farmers?.[0];
  // Reverse steward's road so the visitor arrives from the outer gate across the bridge toward the cottage!
  const rawPts = mainFarmer?.waypoints?.length >= 2 ? [...mainFarmer.waypoints].reverse() : [[0, 0, 0]];
  // Trim the last doorway step so visitors politely pause in the front yard instead of walking inside
  const pts = rawPts.length > 2 ? rawPts.slice(0, rawPts.length - 1) : rawPts;

  let totalDist = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    totalDist += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
  }
  const legSec = Math.max(4.0, totalDist / speed);
  const dwell = 3.2;
  const cycle = legSec + dwell + legSec + dwell;
  const t = (((timeSec + phase * cycle) % cycle) + cycle) % cycle;

  let dist = 0;
  let forward = true;
  let walking = true;

  if (t < legSec) {
    dist = (t / legSec) * totalDist;
    forward = true;
  } else if (t < legSec + dwell) {
    dist = totalDist;
    forward = true;
    walking = false;
  } else if (t < legSec * 2 + dwell) {
    dist = (1 - (t - legSec - dwell) / legSec) * totalDist;
    forward = false;
  } else {
    dist = 0;
    forward = false;
    walking = false;
  }

  // Optional trailing companion (e.g. Pack Pony trotting politely 1.55m behind the Peddler!)
  if (trailBehind > 0) {
    dist = forward ? Math.max(0, dist - trailBehind) : Math.min(totalDist, dist + trailBehind);
  }
  const sampled = sampleRoute(pts, dist, forward);
  return {
    ...sampled,
    walking,
    walkCycle: walking ? timeSec * 5.6 : 0,
  };
}

/**
 * Computes screenHeading (matching `drawLowPolyFarmer`) from a world direction vector `(dx, dy)`.
 */
function worldDirToScreen(dx, dy) {
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const screenDx = 0.866 * ux - 0.5 * uy;
  const screenToward = 0.5 * ux + 0.866 * uy;
  return {
    facing: screenDx >= -0.02 ? 1 : -1,
    screenHeading: Math.atan2(screenToward, screenDx),
  };
}

const santaVisitPlanCache = new WeakMap();

function smoothstep01(x) {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
}

function evalCubicBezier3D(p0, p1, p2, p3, t) {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return [
    uuu * p0[0] + 3 * uu * t * p1[0] + 3 * u * tt * p2[0] + ttt * p3[0],
    uuu * p0[1] + 3 * uu * t * p1[1] + 3 * u * tt * p2[1] + ttt * p3[1],
    uuu * p0[2] + 3 * uu * t * p1[2] + 3 * u * tt * p2[2] + ttt * p3[2],
  ];
}

function evalCubicBezierDeriv2D(p0, p1, p2, p3, t) {
  const u = 1 - t;
  return [
    3 * u * u * (p1[0] - p0[0]) + 6 * u * t * (p2[0] - p1[0]) + 3 * t * t * (p3[0] - p2[0]),
    3 * u * u * (p1[1] - p0[1]) + 6 * u * t * (p2[1] - p1[1]) + 3 * t * t * (p3[1] - p2[1]),
  ];
}

/**
 * Computes Santa's dry snowy landing runway & connected bridge-safe walking route on any parcel!
 * Picks the most open spot along the parcel's entrance road comfortably inside the viewport,
 * then splices cleanly onto the farm's real road/bridge path straight to the Cottage & Christmas Tree.
 */
function buildSantaVisitPlan(parcel) {
  const b = parcel?.bounds || { minX: -32, maxX: 32, minY: -21, maxY: 21, halfX: 32, halfY: 21 };
  const isOut = (pt) => pt[0] < b.minX - 2 || pt[0] > b.maxX + 2 || pt[1] < b.minY - 2 || pt[1] > b.maxY + 2;

  let entryPts = null;
  for (const p of parcel?.paths || []) {
    const s = p.samples || [];
    if (s.length < 2) continue;
    if (isOut(s[0])) {
      entryPts = s;
      break;
    }
    if (isOut(s[s.length - 1])) {
      entryPts = [...s].reverse();
      break;
    }
  }

  const mainFarmer = parcel?.farmers?.[0];
  const rawFarmer = mainFarmer?.waypoints?.length >= 2 ? [...mainFarmer.waypoints].reverse() : [[0, 0, 0, 0]];
  const farmPts = rawFarmer.length > 2 ? rawFarmer.slice(0, rawFarmer.length - 1) : rawFarmer;

  let walkPts = farmPts;
  if (entryPts && entryPts.length >= 2) {
    // Pick the openest dry snowy landing spot along the entrance lane well inside the viewport!
    let bestLandIdx = -1;
    let bestClear = -1;
    for (let i = 0; i < entryPts.length; i++) {
      const pt = entryPts[i];
      if (pt[0] < b.minX + 8.5 || pt[0] > b.maxX - 8.5 || pt[1] < b.minY + 4.5 || pt[1] > b.maxY - 4.5) continue;
      if (isPointInWater(parcel.creek, pt, 0.7)) continue;
      let minObjD = 99;
      for (const o of parcel.objects || []) {
        if (o.assetId === 'wildflowers' || o.assetId === 'stepping_stone') continue;
        const d = Math.hypot(o.position[0] - pt[0], o.position[1] - pt[1]);
        if (d < minObjD) minObjD = d;
      }
      if (minObjD > bestClear) {
        bestClear = minObjD;
        bestLandIdx = i;
      }
    }

    if (bestLandIdx >= 0) {
      const subEntry = entryPts.slice(bestLandIdx).map((pt) => [pt[0], pt[1], 0, 0]);
      // Splice cleanly onto farmPts at the closest junction point (zero water cut!)
      let bestEntryI = subEntry.length - 1;
      let bestFarmK = 0;
      let bestD = Infinity;
      for (let i = 0; i < subEntry.length; i++) {
        for (let k = 0; k < farmPts.length; k++) {
          const d = Math.hypot(subEntry[i][0] - farmPts[k][0], subEntry[i][1] - farmPts[k][1]);
          if (d < bestD - 0.1) {
            bestD = d;
            bestEntryI = i;
            bestFarmK = k;
          }
        }
      }
      const combined = [...subEntry.slice(0, bestEntryI + 1)];
      for (let k = bestFarmK; k < farmPts.length; k++) {
        const prev = combined[combined.length - 1];
        const nxt = farmPts[k];
        if (Math.hypot(nxt[0] - prev[0], nxt[1] - prev[1]) > 0.25) {
          combined.push(nxt);
        }
      }
      if (combined.length >= 2) walkPts = combined;
    }
  }

  const segLens = [];
  let totalDist = 0;
  for (let i = 0; i < walkPts.length - 1; i++) {
    const d = Math.hypot(walkPts[i + 1][0] - walkPts[i][0], walkPts[i + 1][1] - walkPts[i][1]);
    segLens.push(d);
    totalDist += d;
  }
  const landingPt = [walkPts[0][0], walkPts[0][1]];
  const legSec = Math.max(8.0, totalDist / 1.38);
  const dwellYard = 6.0;
  const walkDur = legSec + dwellYard + legSec;
  return { landingPt, walkPts, segLens, totalDist, legSec, dwellYard, walkDur };
}

/**
 * Evaluates our unified ONE-SANTA Christmas Visit!
 * Happens a few times a day during Christmas:
 *   1. `fly_in`    — Flies in from off-screen, circles gracefully around the snowy sky
 *   2. `landing`   — Glides smoothly down onto an open snowy landing spot on the farm
 *   3. `wandering` — Parks the sleigh & reindeer, hops out & strolls across the bridge to the Cottage/Tree & back!
 *   4. `boarding`  — Climbs back into his sleigh & waves as reindeer perk up
 *   5. `takeoff`   — Lifts off & flies ALL the way off the screen
 *   6. `away`      — Quiet starry snowy sky for ~105s before his next visit!
 */
export function evaluateChristmasSantaVisit(parcel, timeSec = 0) {
  let plan = santaVisitPlanCache.get(parcel);
  if (!plan) {
    plan = buildSantaVisitPlan(parcel);
    santaVisitPlanCache.set(parcel, plan);
  }
  const halfX = parcel?.bounds ? (parcel.bounds.maxX - parcel.bounds.minX) * 0.5 : 32;
  const halfY = parcel?.bounds ? (parcel.bounds.maxY - parcel.bounds.minY) * 0.5 : 21;
  const [lx, ly] = plan.landingPt;

  const tFlyIn = 20.0;
  const tLand = 6.0;
  const tWander = plan.walkDur;
  const tBoard = 3.5;
  const tTakeoff = 17.0;
  const visitDur = tFlyIn + tLand + tWander + tBoard + tTakeoff;
  const awayDur = 105.0;
  const cycleSec = visitDur + awayDur;

  // Starts cleanly off-screen left at t=0 and sweeps into the sky within ~2 seconds!
  const t = ((timeSec % cycleSec) + cycleSec) % cycleSec;

  // Approach anchor lined up smoothly behind the landing runway
  const appPt = [lx - 9.0, ly - 1.0, 4.6];

  // ---- PHASE 1: FLY IN FROM OFF-SCREEN & CIRCLE THE SKY ----
  if (t < tFlyIn) {
    const f = t / tFlyIn;
    let pos;
    let vel;
    if (f < 0.52) {
      // Sweeping entrance from far off-screen left across the northern sky
      const u = f / 0.52;
      const p0 = [-halfX * 1.95, -halfY * 0.44, 7.6];
      const p1 = [-halfX * 0.55, -halfY * 0.68, 7.4];
      const p2 = [halfX * 0.35, -halfY * 0.58, 7.2];
      const p3 = [halfX * 0.52, -halfY * 0.05, 6.6];
      pos = evalCubicBezier3D(p0, p1, p2, p3, u);
      vel = evalCubicBezierDeriv2D(p0, p1, p2, p3, u);
    } else {
      // Graceful sky turn banking around the meadow to line up with the landing approach!
      const u = (f - 0.52) / 0.48;
      const p0 = [halfX * 0.52, -halfY * 0.05, 6.6];
      const p1 = [halfX * 0.62, halfY * 0.48, 6.0];
      const p2 = [lx - 17.0, ly + 4.5, 5.2];
      const p3 = appPt;
      pos = evalCubicBezier3D(p0, p1, p2, p3, u);
      vel = evalCubicBezierDeriv2D(p0, p1, p2, p3, u);
    }
    const dir = worldDirToScreen(vel[0], vel[1]).facing;
    return {
      phase: 'fly_in',
      cycleSec,
      visitDur,
      sleighActive: true,
      sleigh: { wx: pos[0], wy: pos[1], wz: pos[2], dir, santaSeated: true, parked: false, boarding: false, pitch: 0 },
      santaOnFoot: false,
      santa: null,
    };
  }

  // ---- PHASE 2: SMOOTH TOUCHDOWN ON THE SNOW ----
  if (t < tFlyIn + tLand) {
    const f = (t - tFlyIn) / tLand;
    const u = smoothstep01(f);
    const wx = lerp(appPt[0], lx, u);
    const wy = lerp(appPt[1], ly, u);
    const wz = appPt[2] * (1 - u);
    const pitch = -0.10 * Math.sin(f * Math.PI);
    return {
      phase: 'landing',
      cycleSec,
      visitDur,
      sleighActive: true,
      sleigh: { wx, wy, wz, dir: 1, santaSeated: true, parked: wz < 0.08, boarding: false, pitch },
      santaOnFoot: false,
      santa: null,
    };
  }

  // ---- PHASE 3: SLEIGH PARKED EMPTY & SANTA WANDERING THE FARM! ----
  if (t < tFlyIn + tLand + tWander) {
    const wt = t - (tFlyIn + tLand);
    let dist = 0;
    let forward = true;
    let walking = true;
    if (wt < plan.legSec) {
      dist = (wt / plan.legSec) * plan.totalDist;
      forward = true;
    } else if (wt < plan.legSec + plan.dwellYard) {
      dist = plan.totalDist;
      forward = true;
      walking = false;
    } else {
      dist = (1 - (wt - plan.legSec - plan.dwellYard) / plan.legSec) * plan.totalDist;
      forward = false;
    }

    let rem = Math.max(0, Math.min(plan.totalDist, dist));
    let idx = 0;
    while (idx < plan.segLens.length - 1 && rem > plan.segLens[idx]) {
      rem -= plan.segLens[idx];
      idx++;
    }
    const len = plan.segLens[idx] || 1;
    const f = Math.max(0, Math.min(1, rem / len));
    const a = plan.walkPts[idx];
    const b = plan.walkPts[idx + 1] || a;
    const sx = lerp(a[0], b[0], f);
    const sy = lerp(a[1], b[1], f);
    const sz = lerp(a[2] || 0, b[2] || 0, f);
    const dx = forward ? b[0] - a[0] : a[0] - b[0];
    const dy = forward ? b[1] - a[1] : a[1] - b[1];
    const dirInfo = walking ? worldDirToScreen(dx, dy) : { facing: 1, screenHeading: Math.PI * 0.32 };

    return {
      phase: 'wandering',
      cycleSec,
      visitDur,
      sleighActive: true,
      sleigh: { wx: lx, wy: ly, wz: 0, dir: 1, santaSeated: false, parked: true, boarding: false, pitch: 0 },
      santaOnFoot: true,
      santa: {
        pos: [sx, sy, sz],
        facing: dirInfo.facing,
        screenHeading: dirInfo.screenHeading,
        isBridge: !!(a[3] || b[3] || sz > 0.14),
        walking,
        walkCycle: walking ? timeSec * 5.6 : 0,
      },
    };
  }

  // ---- PHASE 4: SANTA CLIMBS BACK INTO HIS SLEIGH ----
  if (t < tFlyIn + tLand + tWander + tBoard) {
    return {
      phase: 'boarding',
      cycleSec,
      visitDur,
      sleighActive: true,
      sleigh: { wx: lx, wy: ly, wz: 0, dir: 1, santaSeated: true, parked: true, boarding: true, pitch: 0 },
      santaOnFoot: false,
      santa: null,
    };
  }

  // ---- PHASE 5: LIFTOFF & FLY ALL THE WAY OFF-SCREEN ----
  if (t < visitDur) {
    const f = (t - (tFlyIn + tLand + tWander + tBoard)) / tTakeoff;
    const p0 = [lx, ly, 0.0];
    const p1 = [lx + 12.0, ly - 1.5, 2.8];
    const p2 = [halfX * 0.85, -halfY * 0.36, 7.0];
    const p3 = [halfX * 1.95, -halfY * 0.44, 7.8];
    const u = Math.pow(f, 1.18);
    const pos = evalCubicBezier3D(p0, p1, p2, p3, u);
    const pitch = 0.13 * Math.sin(Math.min(1, f * 2.1) * Math.PI);
    return {
      phase: 'takeoff',
      cycleSec,
      visitDur,
      sleighActive: true,
      sleigh: { wx: pos[0], wy: pos[1], wz: pos[2], dir: 1, santaSeated: true, parked: pos[2] < 0.08, boarding: false, pitch },
      santaOnFoot: false,
      santa: null,
    };
  }

  // ---- PHASE 6: AWAY (PEACEFUL QUIET SNOWY SKY BETWEEN VISITS) ----
  return {
    phase: 'away',
    cycleSec,
    visitDur,
    sleighActive: false,
    sleigh: null,
    santaOnFoot: false,
    santa: null,
  };
}

/** Backwards-compatible wrapper returning Santa's on-foot state when wandering. */
export function evaluateSantaRoamer(parcel, timeSec = 0) {
  const visit = evaluateChristmasSantaVisit(parcel, timeSec);
  return visit.santa;
}

/** Backwards-compatible wrapper returning Santa's sleigh state when present. */
export function evaluateSantaSleighSky(parcel, timeSec = 0) {
  const visit = evaluateChristmasSantaVisit(parcel, timeSec);
  if (!visit.sleighActive) return { active: false, phase: visit.phase };
  return { active: true, phase: visit.phase, ...visit.sleigh };
}

/**
 * Unified ONE-WITCH Halloween Visit Cycle (mirrors Santa's 6-phase visit!):
 *   1. `fly_in`    — Swoops in on her broomstick across the starry sky & banks toward the clearing
 *   2. `landing`   — Glides smoothly down onto the dry meadow clearing
 *   3. `wandering` — Parks her broomstick on the grass, hops off & wanders/helps on foot (with side hair!)
 *   4. `boarding`  — Mounts back onto her parked broomstick
 *   5. `takeoff`   — Lifts off smoothly with purple & gold sparkles and flies off-screen
 *   6. `away`      — Quiet starry Halloween sky between visits (zero duplicate witches!)
 */
const witchVisitPlanCache = new WeakMap();

export function evaluateHalloweenWitchVisit(parcel, timeSec = 0) {
  let plan = witchVisitPlanCache.get(parcel);
  if (!plan) {
    plan = buildSantaVisitPlan(parcel);
    witchVisitPlanCache.set(parcel, plan);
  }
  const halfX = parcel?.bounds ? (parcel.bounds.maxX - parcel.bounds.minX) * 0.5 : 32;
  const halfY = parcel?.bounds ? (parcel.bounds.maxY - parcel.bounds.minY) * 0.5 : 21;
  const [lx, ly] = plan.landingPt;

  const tFlyIn = 18.0;
  const tLand = 5.5;
  const tWander = plan.walkDur;
  const tBoard = 3.2;
  const tTakeoff = 15.0;
  const visitDur = tFlyIn + tLand + tWander + tBoard + tTakeoff;
  const awayDur = 90.0;
  const cycleSec = visitDur + awayDur;

  const t = ((timeSec % cycleSec) + cycleSec) % cycleSec;
  const appPt = [lx + 9.0, ly - 1.2, 4.8];

  // ---- PHASE 1: FLY IN FROM OFF-SCREEN RIGHT & BANK OVER THE FARM ----
  if (t < tFlyIn) {
    const f = t / tFlyIn;
    let pos;
    let vel;
    if (f < 0.52) {
      const u = f / 0.52;
      const p0 = [halfX * 1.9, -halfY * 0.44, 7.6];
      const p1 = [halfX * 0.55, -halfY * 0.68, 7.3];
      const p2 = [-halfX * 0.35, -halfY * 0.55, 7.0];
      const p3 = [-halfX * 0.48, -halfY * 0.04, 6.4];
      pos = evalCubicBezier3D(p0, p1, p2, p3, u);
      vel = evalCubicBezierDeriv2D(p0, p1, p2, p3, u);
    } else {
      const u = (f - 0.52) / 0.48;
      const p0 = [-halfX * 0.48, -halfY * 0.04, 6.4];
      const p1 = [-halfX * 0.56, halfY * 0.46, 5.8];
      const p2 = [lx + 16.5, ly + 4.2, 5.2];
      const p3 = appPt;
      pos = evalCubicBezier3D(p0, p1, p2, p3, u);
      vel = evalCubicBezierDeriv2D(p0, p1, p2, p3, u);
    }
    const dir = worldDirToScreen(vel[0], vel[1]).facing;
    return {
      phase: 'fly_in',
      cycleSec,
      visitDur,
      broomActive: true,
      broom: { wx: pos[0], wy: pos[1], wz: pos[2], dir, witchSeated: true, parked: false, pitch: 0 },
      witchOnFoot: false,
      witch: null,
    };
  }

  // ---- PHASE 2: SMOOTH TOUCHDOWN ON THE MEADOW ----
  if (t < tFlyIn + tLand) {
    const f = (t - tFlyIn) / tLand;
    const u = smoothstep01(f);
    const wx = lerp(appPt[0], lx, u);
    const wy = lerp(appPt[1], ly, u);
    const wz = appPt[2] * (1 - u);
    const pitch = 0.10 * Math.sin(f * Math.PI);
    return {
      phase: 'landing',
      cycleSec,
      visitDur,
      broomActive: true,
      broom: { wx, wy, wz, dir: -1, witchSeated: true, parked: wz < 0.08, pitch },
      witchOnFoot: false,
      witch: null,
    };
  }

  // ---- PHASE 3: WITCH WALKS ON FOOT CARRYING HER BROOMSTICK! ----
  if (t < tFlyIn + tLand + tWander) {
    const wt = t - (tFlyIn + tLand);
    let dist = 0;
    let forward = true;
    let walking = true;
    if (wt < plan.legSec) {
      dist = (wt / plan.legSec) * plan.totalDist;
      forward = true;
    } else if (wt < plan.legSec + plan.dwellYard) {
      dist = plan.totalDist;
      forward = true;
      walking = false;
    } else {
      dist = (1 - (wt - plan.legSec - plan.dwellYard) / plan.legSec) * plan.totalDist;
      forward = false;
    }

    let rem = Math.max(0, Math.min(plan.totalDist, dist));
    let idx = 0;
    while (idx < plan.segLens.length - 1 && rem > plan.segLens[idx]) {
      rem -= plan.segLens[idx];
      idx++;
    }
    const len = plan.segLens[idx] || 1;
    const f = Math.max(0, Math.min(1, rem / len));
    const a = plan.walkPts[idx];
    const b = plan.walkPts[idx + 1] || a;
    const wx = lerp(a[0], b[0], f);
    const wy = lerp(a[1], b[1], f);
    const wz = lerp(a[2] || 0, b[2] || 0, f);
    const dx = forward ? b[0] - a[0] : a[0] - b[0];
    const dy = forward ? b[1] - a[1] : a[1] - b[1];
    const dirInfo = walking ? worldDirToScreen(dx, dy) : { facing: 1, screenHeading: Math.PI * 0.36 };

    return {
      phase: 'wandering',
      cycleSec,
      visitDur,
      broomActive: false,
      broom: null,
      witchOnFoot: true,
      witch: {
        kind: 'witch',
        pos: [wx, wy, wz],
        facing: dirInfo.facing,
        screenHeading: dirInfo.screenHeading,
        isBridge: !!(a[3] || b[3] || wz > 0.14),
        walking,
        walkCycle: walking ? timeSec * 5.8 : 0,
        action: walking ? 'wandering' : 'spooky_random',
        phase: 0.35,
      },
    };
  }

  // ---- PHASE 4: WITCH MOUNTS BACK ONTO HER BROOMSTICK ----
  if (t < tFlyIn + tLand + tWander + tBoard) {
    return {
      phase: 'boarding',
      cycleSec,
      visitDur,
      broomActive: true,
      broom: { wx: lx, wy: ly, wz: 0, dir: -1, witchSeated: true, parked: true, pitch: 0 },
      witchOnFoot: false,
      witch: null,
    };
  }

  // ---- PHASE 5: LIFTOFF & FLY ALL THE WAY OFF-SCREEN LEFT ----
  if (t < visitDur) {
    const f = (t - (tFlyIn + tLand + tWander + tBoard)) / tTakeoff;
    const p0 = [lx, ly, 0.0];
    const p1 = [lx - 12.0, ly - 1.5, 2.9];
    const p2 = [-halfX * 0.85, -halfY * 0.36, 7.0];
    const p3 = [-halfX * 1.95, -halfY * 0.44, 7.8];
    const u = Math.pow(f, 1.18);
    const pos = evalCubicBezier3D(p0, p1, p2, p3, u);
    const pitch = -0.13 * Math.sin(Math.min(1, f * 2.1) * Math.PI);
    return {
      phase: 'takeoff',
      cycleSec,
      visitDur,
      broomActive: true,
      broom: { wx: pos[0], wy: pos[1], wz: pos[2], dir: -1, witchSeated: true, parked: pos[2] < 0.08, pitch },
      witchOnFoot: false,
      witch: null,
    };
  }

  // ---- PHASE 6: AWAY (QUIET STARRY SKY BETWEEN VISITS) ----
  return {
    phase: 'away',
    cycleSec,
    visitDur,
    broomActive: false,
    broom: null,
    witchOnFoot: false,
    witch: null,
  };
}

/**
 * Evaluates a lively roaming Halloween troupe of Zombies & Skeletons!
 * (The Witch has her own unified 6-phase flying/landing/wandering visit via `evaluateHalloweenWitchVisit`
 * so there is NEVER a duplicate flying witch + ground witch!)
 * They wander along real parcel paths, bridges, and farm spots doing silly spooky antics (~72%)
 * and occasionally lending a hand on the farm (~28%, noticeably less likely than wandering!).
 */
const HALLOWEEN_ROAMER_CACHE = new WeakMap();

const ROAMER_BUILDING_EXTENTS = {
  cottage_timber: [4.85, 4.45],
  barn_timber: [5.0, 4.55],
  watermill_stone: [4.4, 4.1],
  greenhouse_large: [4.75, 3.85],
  greenhouse_glass: [3.65, 3.2],
  farmstand_timber: [2.05, 1.75],
};

function getRoamerObstacles(parcel) {
  const boxes = [];
  const trees = [];
  for (const obj of parcel?.objects || []) {
    if (!obj?.position) continue;
    const ext = ROAMER_BUILDING_EXTENTS[obj.assetId];
    if (ext) {
      const h = obj.heading || 0;
      const sc = obj.scale ?? 1;
      boxes.push({
        cx: obj.position[0],
        cy: obj.position[1],
        cosH: Math.cos(-h),
        sinH: Math.sin(-h),
        cosP: Math.cos(h),
        sinP: Math.sin(h),
        hw: ext[0] * sc,
        hd: ext[1] * sc,
      });
    } else if (obj.assetId?.startsWith('tree_')) {
      const baseR = obj.assetId === 'tree_apple' ? 0.85 : 1.05;
      trees.push({
        x: obj.position[0],
        y: obj.position[1],
        r: baseR * Math.max(0.85, Math.min(1.25, obj.scale ?? 1)),
      });
    }
  }
  return { boxes, trees };
}

function pointHitsRoamerObstacle(pt, obs, pad = 0) {
  const x = pt[0];
  const y = pt[1];
  for (const b of obs.boxes) {
    const dx = x - b.cx;
    const dy = y - b.cy;
    const u = dx * b.cosH - dy * b.sinH;
    const v = dx * b.sinH + dy * b.cosH;
    if (Math.abs(u) < b.hw + pad && Math.abs(v) < b.hd + pad) return true;
  }
  for (const tr of obs.trees) {
    if (Math.hypot(x - tr.x, y - tr.y) < tr.r + pad) return true;
  }
  return false;
}

function segmentHitsRoamerObstacle(a, b, obs, parcel) {
  if (a[3] || b[3]) return false; // Bridge deck crossing is always clear
  const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const steps = Math.max(2, Math.ceil(dist / 0.7));
  for (let i = 1; i < steps; i++) {
    const f = i / steps;
    const px = a[0] + (b[0] - a[0]) * f;
    const py = a[1] + (b[1] - a[1]) * f;
    if (pointHitsRoamerObstacle([px, py], obs, 0.05)) return true;
    if (isPointInWater(parcel.creek, [px, py], 0.45) || isPointInPond(parcel, px, py, 0.45)) return true;
  }
  return false;
}

function pushPointOutOfRoamerObstacles(pt, obs) {
  let x = pt[0];
  let y = pt[1];
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    for (const b of obs.boxes) {
      const dx = x - b.cx;
      const dy = y - b.cy;
      const u = dx * b.cosH - dy * b.sinH;
      const v = dx * b.sinH + dy * b.cosH;
      if (Math.abs(u) < b.hw && Math.abs(v) < b.hd) {
        const penU = b.hw + 0.12 - Math.abs(u);
        const penV = b.hd + 0.12 - Math.abs(v);
        const nu = penU < penV ? (u >= 0 ? b.hw + 0.12 : -(b.hw + 0.12)) : u;
        const nv = penU < penV ? v : (v >= 0 ? b.hd + 0.12 : -(b.hd + 0.12));
        x = b.cx + nu * b.cosP - nv * b.sinP;
        y = b.cy + nu * b.sinP + nv * b.cosP;
        moved = true;
      }
    }
    for (const tr of obs.trees) {
      const dx = x - tr.x;
      const dy = y - tr.y;
      const d = Math.hypot(dx, dy);
      if (d < tr.r) {
        const nx = d > 0.001 ? dx / d : 1;
        const ny = d > 0.001 ? dy / d : 0;
        x = tr.x + nx * (tr.r + 0.08);
        y = tr.y + ny * (tr.r + 0.08);
        moved = true;
      }
    }
    if (!moved) break;
  }
  return [x, y, pt[2] || 0, pt[3] || 0];
}

function sanitizeRoamerRoute(rawPts, obs, parcel) {
  if (!rawPts || rawPts.length < 2) return null;
  const b = parcel.bounds || { minX: -32, maxX: 32, minY: -21, maxY: 21 };
  // Keep only in-bounds outdoor points outside all buildings/porches & trees
  const kept = [];
  for (const p of rawPts) {
    if (!p) continue;
    if (p[0] < b.minX + 1.5 || p[0] > b.maxX - 1.5 || p[1] < b.minY + 1.5 || p[1] > b.maxY - 1.5) continue;
    const isBridge = Boolean(p[3] || (p[2] || 0) > 0.14);
    if (!isBridge && pointHitsRoamerObstacle(p, obs, 0.08)) continue;
    if (kept.length > 0) {
      const prev = kept[kept.length - 1];
      if (Math.hypot(p[0] - prev[0], p[1] - prev[1]) < 0.35) continue;
    }
    kept.push([p[0], p[1], p[2] || 0, p[3] || 0]);
  }
  if (kept.length < 2) return null;

  // Build obstacle-free polyline: detour cleanly around any clipped building or tree, or split and pick longest clean chain!
  const chains = [];
  let cur = [kept[0]];
  for (let i = 1; i < kept.length; i++) {
    const prev = cur[cur.length - 1];
    const next = kept[i];
    if (!segmentHitsRoamerObstacle(prev, next, obs, parcel)) {
      cur.push(next);
      continue;
    }
    // Try smooth perpendicular bow detour around the obstacle
    const dx = next[0] - prev[0];
    const dy = next[1] - prev[1];
    const d = Math.hypot(dx, dy) || 1;
    const px = -dy / d;
    const py = dx / d;
    let bridged = false;
    for (const off of [3.2, -3.2, 5.2, -5.2]) {
      const mid = [(prev[0] + next[0]) * 0.5 + px * off, (prev[1] + next[1]) * 0.5 + py * off, 0, 0];
      if (
        mid[0] > b.minX + 2 &&
        mid[0] < b.maxX - 2 &&
        mid[1] > b.minY + 2 &&
        mid[1] < b.maxY - 2 &&
        !pointHitsRoamerObstacle(mid, obs, 0.15) &&
        !isPointInWater(parcel.creek, mid, 0.55) &&
        !isPointInPond(parcel, mid[0], mid[1], 0.55) &&
        !segmentHitsRoamerObstacle(prev, mid, obs, parcel) &&
        !segmentHitsRoamerObstacle(mid, next, obs, parcel)
      ) {
        cur.push(mid, next);
        bridged = true;
        break;
      }
    }
    if (!bridged) {
      if (cur.length >= 2) chains.push(cur);
      cur = [next];
    }
  }
  if (cur.length >= 2) chains.push(cur);
  if (!chains.length) return null;
  // Pick the longest obstacle-free chain
  let best = chains[0];
  let bestLen = 0;
  for (const ch of chains) {
    let l = 0;
    for (let i = 0; i < ch.length - 1; i++) {
      l += Math.hypot(ch[i + 1][0] - ch[i][0], ch[i + 1][1] - ch[i][1]);
    }
    if (l > bestLen) {
      bestLen = l;
      best = ch;
    }
  }
  return bestLen >= 3.0 ? best : null;
}

function getHalloweenRoamerPlan(parcel) {
  if (HALLOWEEN_ROAMER_CACHE.has(parcel)) return HALLOWEEN_ROAMER_CACHE.get(parcel);
  const obs = getRoamerObstacles(parcel);
  const safeRoutes = [];

  // 1. Clean outdoor farmer routes (excluding cottage/hero building doorways & porch interiors!)
  for (const f of parcel.farmers || []) {
    const raw = f.waypoints || [];
    const cleaned = sanitizeRoamerRoute(raw.length > 2 ? raw.slice(0, raw.length - 1) : raw, obs, parcel);
    if (cleaned) safeRoutes.push(cleaned);
  }
  // 2. Clean gravel lane paths (great outdoor wandering routes across the farm!)
  for (const p of parcel.paths || []) {
    if (p.id === 'cottage_spur' || p.id === 'hero_door_spur') continue;
    const raw = (p.samples || []).map((pt) => [pt[0], pt[1], 0, 0]);
    const cleaned = sanitizeRoamerRoute(raw, obs, parcel);
    if (cleaned) safeRoutes.push(cleaned);
  }

  const fallback = safeRoutes[0] || [
    pushPointOutOfRoamerObstacles([0, 0, 0, 0], obs),
    pushPointOutOfRoamerObstacles([3, 0, 0, 0], obs),
  ];
  const plan = { obs, safeRoutes: safeRoutes.length ? safeRoutes : [fallback] };
  HALLOWEEN_ROAMER_CACHE.set(parcel, plan);
  return plan;
}

export function evaluateHalloweenRoamers(parcel, timeSec = 0) {
  if (!parcel) return [];
  const rng = createRng(`${parcel.seed}:halloween-troupe`);
  // Always include Zombies & Skeletons (Witch visits uniquely via evaluateHalloweenWitchVisit!)
  const roster = ['zombie', 'skeleton'];
  const extraCount = rng.int(1, 2);
  const pool = ['zombie', 'skeleton'];
  for (let e = 0; e < extraCount; e++) {
    roster.push(pool[rng.int(0, pool.length - 1)]);
  }

  // Gather building-, porch-, water-, and tree-safe outdoor routes!
  const { obs, safeRoutes } = getHalloweenRoamerPlan(parcel);
  const fallbackRoute = safeRoutes[0];

  // Collect safe farm-help anchor points near beds/patches/hives/trees for occasional helping!
  const helpTargets = (parcel.objects || [])
    .filter(
      (o) =>
        o.assetId === 'bed_vegetable' ||
        o.assetId === 'bed_flowers' ||
        o.assetId === 'patch_pumpkin' ||
        o.assetId === 'bed_mushroom' ||
        o.assetId === 'hive_cedar' ||
        o.assetId === 'trellis_vine'
    )
    .map((o) => [o.position[0], o.position[1] + 1.25, 0, 0])
    .filter((pt) => !isPointInWater(parcel.creek, pt, 0.8) && !isPointInPond(parcel, pt[0], pt[1], 0.8));

  return roster.map((kind, rIdx) => {
    const basePts = safeRoutes[rIdx % Math.max(1, safeRoutes.length)] || fallbackRoute;
    const pts = rIdx % 2 === 1 ? [...basePts].reverse() : [...basePts];

    const segLens = [];
    let totalDist = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const d = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      segLens.push(d);
      totalDist += d;
    }
    const speed = kind === 'zombie' ? 0.72 : kind === 'witch' ? 1.12 : 0.96;
    const legSec = Math.max(4.5, totalDist / speed);
    const dwell = kind === 'zombie' ? 4.4 : 4.0;
    const cycle = legSec + dwell + legSec + dwell;
    const phase = (rIdx * 0.23 + rng.range(0, 0.14)) % 1;
    const totalT = timeSec + phase * cycle;
    const cycleIdx = Math.floor(totalT / cycle);
    const t = ((totalT % cycle) + cycle) % cycle;

    let dist = 0;
    let forward = true;
    let walking = true;
    let stopSlot = 0;
    if (t < legSec) {
      dist = (t / legSec) * totalDist;
      forward = true;
    } else if (t < legSec + dwell) {
      dist = totalDist;
      forward = true;
      walking = false;
      stopSlot = 1;
    } else if (t < legSec * 2 + dwell) {
      dist = (1 - (t - legSec - dwell) / legSec) * totalDist;
      forward = false;
    } else {
      dist = 0;
      forward = false;
      walking = false;
      stopSlot = 2;
    }

    // At each pause, ~27% chance to help on the farm (not as likely!) vs ~73% random spooky antics!
    let action = 'wandering';
    if (!walking) {
      const actRng = createRng(`${parcel.seed}:hlw-act:${rIdx}:${cycleIdx}:${stopSlot}`);
      const nearFarmHelp =
        helpTargets.length > 0 &&
        helpTargets.some((hp) => {
          const endPt = stopSlot === 1 ? pts[pts.length - 1] : pts[0];
          return Math.hypot(endPt[0] - hp[0], endPt[1] - hp[1]) < 9.5;
        });
      // Roughly ~27% chance to pitch in and help on the farm when near a farm area, else spooky antics!
      const helpProb = nearFarmHelp ? 0.30 : 0.22;
      action = actRng() < helpProb ? 'helping_farm' : 'spooky_random';
    }

    let rem = Math.max(0, Math.min(totalDist, dist));
    let idx = 0;
    while (idx < segLens.length - 1 && rem > segLens[idx]) {
      rem -= segLens[idx];
      idx++;
    }
    const len = segLens[idx] || 1;
    const f = Math.max(0, Math.min(1, rem / len));
    const a = pts[idx];
    const b = pts[idx + 1];
    let x = lerp(a[0], b[0], f);
    let y = lerp(a[1], b[1], f);
    const z = lerp(a[2] || 0, b[2] || 0, f);
    const isBridge = !!(a[3] || b[3] || z > 0.14);
    if (!isBridge && pointHitsRoamerObstacle([x, y], obs, 0)) {
      const safe = pushPointOutOfRoamerObstacles([x, y, z, 0], obs);
      x = safe[0];
      y = safe[1];
    }
    const dx = forward ? b[0] - a[0] : a[0] - b[0];
    const dy = forward ? b[1] - a[1] : a[1] - b[1];
    const dir = worldDirToScreen(dx, dy);

    return {
      id: `hlw_${kind}_${rIdx}`,
      kind,
      pos: [x, y, z],
      facing: dir.facing,
      screenHeading: dir.screenHeading,
      isBridge,
      walking,
      action,
      phase,
      walkCycle: walking ? timeSec * (kind === 'zombie' ? 3.8 : 5.6) + rIdx * 2.1 : 0,
    };
  });
}

function findDryMeadowClearing(parcel, seedTag, preferredSide = 1) {
  const rng = createRng(`${parcel.seed}:event-spot:${seedTag}`);
  const b = parcel.bounds;
  const blockers = [];
  for (const obj of parcel.objects) {
    if (obj.assetId === 'wildflowers') continue;
    const r =
      obj.assetId.startsWith('cottage') || obj.assetId.startsWith('barn') || obj.assetId.startsWith('watermill')
        ? 5.6
        : obj.assetId.startsWith('greenhouse')
        ? 4.6
        : obj.assetId.startsWith('tree_')
        ? 2.8
        : obj.assetId.startsWith('bed_') || obj.assetId.startsWith('patch_') || obj.assetId.startsWith('trellis_')
        ? 3.2
        : 2.0;
    blockers.push([obj.position[0], obj.position[1], r]);
  }
  for (const area of parcel.farmAreas || []) {
    blockers.push([area.center[0], area.center[1], Math.max(area.w, area.d) * 0.56]);
  }

  for (let attempt = 0; attempt < 90; attempt++) {
    const x =
      attempt < 50
        ? rng.range(preferredSide > 0 ? 4 : b.minX + 6, preferredSide > 0 ? b.maxX - 6 : -4)
        : rng.range(b.minX + 6, b.maxX - 6);
    const y = rng.range(b.minY + 5, b.maxY - 5);
    if (isPointInWater(parcel.creek, [x, y], 2.4)) continue;
    let clear = true;
    for (const [bx, by, br] of blockers) {
      if (Math.hypot(x - bx, y - by) < br) {
        clear = false;
        break;
      }
    }
    if (clear) return [x, y];
  }
  return [preferredSide * 10, 6];
}

// ==================== PURE-CODE SPECIAL GUEST & RARE WILDLIFE SPRITES ====================

/**
 * Traveling Storybook Peddler in emerald feathered beret, burgundy patchwork cloak & ribboned pack!
 */
export function drawTravelingPeddler(ctx, sx, sy, unit, pal, opts = {}) {
  const { facing = 1, walkCycle = 0, walking = true, night = false } = opts;
  const s = unit * 0.78;
  const bob = walking ? Math.abs(Math.sin(walkCycle)) * s * 0.14 : Math.sin(walkCycle * 0.5) * s * 0.03;
  const stride = walking ? Math.sin(walkCycle) * s * 0.22 : 0;
  const ink = pal.ink;
  const lw = Math.max(1.0, s * 0.085);

  ctx.save();
  ctx.translate(sx, sy);

  // Ground shadow
  ctx.fillStyle = pal.ao;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.06, s * 0.44, s * 0.19, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(facing, 1);
  ctx.translate(0, -bob);
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Sturdy traveling boots
  ctx.fillStyle = '#4a3022';
  ctx.beginPath();
  ctx.ellipse(-s * 0.12 - stride * 0.5, -s * 0.05, s * 0.13, s * 0.08, 0, 0, Math.PI * 2);
  ctx.ellipse(s * 0.14 + stride * 0.5, -s * 0.05, s * 0.13, s * 0.08, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Overstuffed colorful merchant pack behind shoulders (rolled blanket + hanging brass trinket!)
  ctx.fillStyle = '#8b5732';
  ctx.beginPath();
  ctx.roundRect(-s * 0.54, -s * 1.15, s * 0.36, s * 0.62, s * 0.1);
  ctx.fill();
  ctx.stroke();
  // Rolled turquoise blanket strapped atop pack
  ctx.fillStyle = '#3ca3a0';
  ctx.beginPath();
  ctx.roundRect(-s * 0.58, -s * 1.28, s * 0.42, s * 0.19, s * 0.09);
  ctx.fill();
  ctx.stroke();
  // Tiny gleaming brass bell / trinket on pack
  ctx.fillStyle = '#f5c742';
  ctx.beginPath();
  ctx.arc(-s * 0.44, -s * 0.62, s * 0.075, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Burgundy patchwork merchant cloak
  ctx.fillStyle = night ? '#6e283b' : '#9c324a';
  ctx.beginPath();
  ctx.moveTo(-s * 0.30, -s * 0.18);
  ctx.lineTo(-s * 0.24, -s * 1.02);
  ctx.lineTo(s * 0.25, -s * 1.02);
  ctx.lineTo(s * 0.32, -s * 0.18);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Golden sash & waistcoat trim
  ctx.fillStyle = '#e8b648';
  ctx.fillRect(-s * 0.09, -s * 0.96, s * 0.18, s * 0.72);
  ctx.strokeRect(-s * 0.09, -s * 0.96, s * 0.18, s * 0.72);

  // Walking staff in front hand
  ctx.strokeStyle = '#6b4528';
  ctx.lineWidth = lw * 1.35;
  ctx.beginPath();
  ctx.moveTo(s * 0.34, -s * 1.28);
  ctx.lineTo(s * 0.42 + stride * 0.35, -s * 0.02);
  ctx.stroke();
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;

  // Cheerful rosy face
  ctx.fillStyle = '#f5cfa8';
  ctx.beginPath();
  ctx.arc(s * 0.04, -s * 1.24, s * 0.23, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Crisp eye + rosy cheek
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(s * 0.14, -s * 1.25, s * 0.04, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(232, 110, 110, 0.55)';
  ctx.beginPath();
  ctx.arc(s * 0.11, -s * 1.18, s * 0.05, 0, Math.PI * 2);
  ctx.fill();

  // Emerald velvet peddler beret + jaunty golden plume feather!
  ctx.fillStyle = '#247552';
  ctx.beginPath();
  ctx.ellipse(-s * 0.02, -s * 1.44, s * 0.33, s * 0.15, -0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Plume feather curving boldly upward
  ctx.fillStyle = '#ffd55a';
  ctx.beginPath();
  ctx.moveTo(-s * 0.10, -s * 1.52);
  ctx.quadraticCurveTo(-s * 0.36, -s * 1.94, -s * 0.06, -s * 1.96);
  ctx.quadraticCurveTo(-s * 0.12, -s * 1.72, -s * 0.02, -s * 1.54);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

/**
 * Cute Dappled Pack Pony with scarlet woven saddle-blanket & pannier baskets!
 */
export function drawPackPony(ctx, sx, sy, unit, pal, opts = {}) {
  const { facing = 1, walkCycle = 0, walking = true, night = false } = opts;
  const s = unit * 0.72;
  const trot = walking ? Math.sin(walkCycle) * s * 0.16 : 0;
  const bob = walking ? Math.abs(Math.sin(walkCycle)) * s * 0.09 : 0;
  const ink = pal.ink;
  const lw = Math.max(0.95, s * 0.085);

  ctx.save();
  ctx.translate(sx, sy);

  ctx.fillStyle = pal.ao;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.06, s * 0.62, s * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(facing, 1);
  ctx.translate(0, -bob);
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Animated trotting legs
  ctx.fillStyle = night ? '#8a7a6a' : '#ccbba4';
  const legs = [
    [-s * 0.34 - trot * 0.5, -s * 0.38],
    [-s * 0.18 + trot * 0.5, -s * 0.38],
    [s * 0.22 - trot * 0.5, -s * 0.38],
    [s * 0.38 + trot * 0.5, -s * 0.38],
  ];
  for (const [lx, ly] of legs) {
    ctx.beginPath();
    ctx.roundRect(lx - s * 0.06, ly, s * 0.12, s * 0.38, s * 0.04);
    ctx.fill();
    ctx.stroke();
  }

  // Flowing chestnut tail
  ctx.fillStyle = '#734224';
  ctx.beginPath();
  ctx.moveTo(-s * 0.48, -s * 0.72);
  ctx.quadraticCurveTo(-s * 0.76, -s * 0.62, -s * 0.68, -s * 0.28);
  ctx.quadraticCurveTo(-s * 0.54, -s * 0.40, -s * 0.44, -s * 0.60);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Warm cream-dappled body
  ctx.fillStyle = night ? '#b0a292' : '#efe3ce';
  ctx.beginPath();
  ctx.ellipse(0, -s * 0.62, s * 0.52, s * 0.30, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Scarlet woven blanket & cedar pannier saddlebag
  ctx.fillStyle = '#c83b36';
  ctx.beginPath();
  ctx.roundRect(-s * 0.24, -s * 0.90, s * 0.44, s * 0.36, s * 0.07);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#d99e48';
  ctx.beginPath();
  ctx.roundRect(-s * 0.14, -s * 0.78, s * 0.26, s * 0.24, s * 0.05);
  ctx.fill();
  ctx.stroke();

  // Graceful neck + chestnut mane + cute head
  ctx.fillStyle = night ? '#b0a292' : '#efe3ce';
  ctx.beginPath();
  ctx.moveTo(s * 0.28, -s * 0.72);
  ctx.lineTo(s * 0.44, -s * 1.12);
  ctx.lineTo(s * 0.64, -s * 1.04);
  ctx.lineTo(s * 0.48, -s * 0.58);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(s * 0.64, -s * 1.06, s * 0.22, s * 0.15, 0.28, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Pointed pony ears & chestnut forelock
  ctx.fillStyle = '#734224';
  ctx.beginPath();
  ctx.moveTo(s * 0.40, -s * 1.14);
  ctx.lineTo(s * 0.48, -s * 1.32);
  ctx.lineTo(s * 0.56, -s * 1.14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(s * 0.68, -s * 1.08, s * 0.038, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Festival Lute Bard (Blossom Lantern Festival) with feathered cap, emerald tunic & floating music notes!
 */
export function drawLuteBard(ctx, sx, sy, unit, pal, opts = {}) {
  const { facing = 1, walkCycle = 0, walking = true, timeSec = 0 } = opts;
  const s = unit * 0.76;
  const bob = walking ? Math.abs(Math.sin(walkCycle)) * s * 0.13 : Math.sin(timeSec * 3) * s * 0.04;
  const ink = pal.ink;
  const lw = Math.max(0.95, s * 0.085);

  ctx.save();
  ctx.translate(sx, sy);

  ctx.fillStyle = pal.ao;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.06, s * 0.40, s * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.scale(facing, 1);
  ctx.translate(0, -bob);
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';

  // Forest-green minstrel tunic
  ctx.fillStyle = '#2d8a5e';
  ctx.beginPath();
  ctx.roundRect(-s * 0.25, -s * 0.98, s * 0.50, s * 0.80, s * 0.12);
  ctx.fill();
  ctx.stroke();

  // Cream collar & crimson sash
  ctx.fillStyle = '#f59bb5';
  ctx.beginPath();
  ctx.moveTo(-s * 0.24, -s * 0.96);
  ctx.lineTo(s * 0.24, -s * 0.44);
  ctx.lineTo(s * 0.24, -s * 0.30);
  ctx.lineTo(-s * 0.24, -s * 0.82);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Wooden lute held across chest
  ctx.fillStyle = '#d99345';
  ctx.beginPath();
  ctx.ellipse(s * 0.08, -s * 0.56, s * 0.22, s * 0.17, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#6e401d';
  ctx.lineWidth = lw * 1.3;
  ctx.beginPath();
  ctx.moveTo(s * 0.22, -s * 0.66);
  ctx.lineTo(s * 0.48, -s * 0.86);
  ctx.stroke();
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;

  // Head & feathered robin cap
  ctx.fillStyle = '#f6d2ae';
  ctx.beginPath();
  ctx.arc(s * 0.02, -s * 1.20, s * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#206b47';
  ctx.beginPath();
  ctx.moveTo(-s * 0.26, -s * 1.32);
  ctx.lineTo(s * 0.28, -s * 1.32);
  ctx.lineTo(-s * 0.06, -s * 1.60);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Pink blossom feather
  ctx.fillStyle = '#ff9ec0';
  ctx.beginPath();
  ctx.ellipse(-s * 0.22, -s * 1.54, s * 0.16, s * 0.07, -0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Cheerful floating golden music notes drifting gently up!
  for (let i = 0; i < 2; i++) {
    const cyc = (timeSec * 0.55 + i * 0.5) % 1;
    const nx = facing * (s * 0.35 + Math.sin(timeSec * 3 + i * 2) * s * 0.16);
    const ny = -s * 1.15 - cyc * s * 0.95;
    ctx.globalAlpha = Math.sin(cyc * Math.PI);
    ctx.fillStyle = '#ffe375';
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.7, lw * 0.65);
    ctx.beginPath();
    ctx.arc(nx, ny, s * 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(nx + s * 0.07, ny);
    ctx.lineTo(nx + s * 0.07, ny - s * 0.24);
    ctx.lineTo(nx + s * 0.20, ny - s * 0.18);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Village Pie Baker (Harvest Moon Feast) carrying a steaming golden lattice pie!
 */
export function drawPieBaker(ctx, sx, sy, unit, pal, opts = {}) {
  const { facing = 1, walkCycle = 0, walking = true, timeSec = 0 } = opts;
  const s = unit * 0.76;
  const bob = walking ? Math.abs(Math.sin(walkCycle)) * s * 0.12 : 0;
  const ink = pal.ink;
  const lw = Math.max(0.95, s * 0.085);

  ctx.save();
  ctx.translate(sx, sy);

  ctx.fillStyle = pal.ao;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.06, s * 0.42, s * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(facing, 1);
  ctx.translate(0, -bob);
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';

  // Cozy cinnamon apron dress + cream baker blouse
  ctx.fillStyle = '#b54c2a';
  ctx.beginPath();
  ctx.roundRect(-s * 0.26, -s * 0.96, s * 0.52, s * 0.80, s * 0.14);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff5e4';
  ctx.beginPath();
  ctx.roundRect(-s * 0.16, -s * 0.88, s * 0.34, s * 0.66, s * 0.08);
  ctx.fill();
  ctx.stroke();

  // Golden lattice pie held proudly in front!
  ctx.fillStyle = '#e8a23c';
  ctx.beginPath();
  ctx.ellipse(s * 0.36, -s * 0.62, s * 0.24, s * 0.12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Little wisps of cozy pie steam
  ctx.strokeStyle = 'rgba(255, 250, 235, 0.8)';
  ctx.lineWidth = lw * 0.75;
  for (let i = 0; i < 2; i++) {
    const wy = -s * 0.78 - ((timeSec * 0.7 + i * 0.5) % 1) * s * 0.35;
    ctx.beginPath();
    ctx.moveTo(s * (0.30 + i * 0.12), wy);
    ctx.quadraticCurveTo(s * (0.35 + i * 0.12), wy - s * 0.09, s * (0.29 + i * 0.12), wy - s * 0.18);
    ctx.stroke();
  }
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;

  // Head + puffy white baker toque!
  ctx.fillStyle = '#f6cfa9';
  ctx.beginPath();
  ctx.arc(s * 0.02, -s * 1.18, s * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fcf8f0';
  ctx.beginPath();
  ctx.arc(-s * 0.08, -s * 1.44, s * 0.15, 0, Math.PI * 2);
  ctx.arc(s * 0.10, -s * 1.46, s * 0.16, 0, Math.PI * 2);
  ctx.arc(s * 0.02, -s * 1.54, s * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

/**
 * Wandering Stargazer in star-speckled midnight-indigo cloak, scholar cap & glowing brass astrolabe!
 */
export function drawStargazer(ctx, sx, sy, unit, pal, opts = {}) {
  const { facing = 1, walkCycle = 0, walking = true } = opts;
  const s = unit * 0.78;
  const bob = walking ? Math.abs(Math.sin(walkCycle)) * s * 0.12 : 0;
  const ink = pal.ink;
  const lw = Math.max(0.95, s * 0.085);

  ctx.save();
  ctx.translate(sx, sy);

  ctx.fillStyle = pal.ao;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.06, s * 0.44, s * 0.19, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(facing, 1);
  ctx.translate(0, -bob);
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';

  // Flowing star-speckled indigo scholar cloak
  ctx.fillStyle = '#2b346e';
  ctx.beginPath();
  ctx.moveTo(-s * 0.34, -s * 0.08);
  ctx.lineTo(-s * 0.22, -s * 1.04);
  ctx.lineTo(s * 0.24, -s * 1.04);
  ctx.lineTo(s * 0.36, -s * 0.08);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Golden star embroidery specks along cloak hem
  ctx.fillStyle = '#ffe078';
  for (const [gx, gy] of [[-0.14, -0.34], [0.08, -0.26], [-0.04, -0.58], [0.16, -0.48]]) {
    ctx.beginPath();
    ctx.arc(gx * s, gy * s, s * 0.042, 0, Math.PI * 2);
    ctx.fill();
  }

  // Glowing brass astrolabe / star-lantern held ahead
  ctx.fillStyle = '#ffdf70';
  ctx.beginPath();
  ctx.arc(s * 0.40, -s * 0.72, s * 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#d99e26';
  ctx.beginPath();
  ctx.ellipse(s * 0.40, -s * 0.72, s * 0.20, s * 0.08, 0.4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = ink;

  // Face & tall pointed starry astronomer hat!
  ctx.fillStyle = '#f2cca6';
  ctx.beginPath();
  ctx.arc(s * 0.02, -s * 1.22, s * 0.21, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#252d63';
  ctx.beginPath();
  ctx.ellipse(s * 0.02, -s * 1.38, s * 0.38, s * 0.11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-s * 0.22, -s * 1.38);
  ctx.lineTo(s * 0.24, -s * 1.38);
  ctx.lineTo(-s * 0.06, -s * 1.94);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Gold crescent trim on hat
  ctx.fillStyle = '#ffe078';
  ctx.beginPath();
  ctx.arc(s * 0.02, -s * 1.56, s * 0.065, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Majestic Woodland White Stag with gilded branching antlers!
 */
export function drawWhiteStag(ctx, sx, sy, unit, pal, opts = {}) {
  const { facing = 1, timeSec = 0, snowy = false, night = false } = opts;
  const s = unit * 0.92;
  const headLift = Math.sin(timeSec * 0.85) * s * 0.08;
  const ink = pal.ink;
  const lw = Math.max(1.0, s * 0.075);

  ctx.save();
  ctx.translate(sx, sy);

  // Soft noble shadow
  ctx.fillStyle = pal.ao;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.08, s * 0.70, s * 0.26, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(facing, 1);
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const coat = night ? '#d4e2f0' : '#f8fafc';
  const coatShade = night ? '#a6bdd4' : '#dce6f0';

  // Slender noble legs
  ctx.fillStyle = coatShade;
  for (const lx of [-s * 0.38, -s * 0.22, s * 0.22, s * 0.38]) {
    ctx.beginPath();
    ctx.roundRect(lx - s * 0.045, -s * 0.56, s * 0.09, s * 0.58, s * 0.03);
    ctx.fill();
    ctx.stroke();
  }

  // Luminous ivory-white stag body
  ctx.fillStyle = coat;
  ctx.beginPath();
  ctx.ellipse(0, -s * 0.74, s * 0.54, s * 0.28, -0.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Fluffy white tail
  ctx.beginPath();
  ctx.ellipse(-s * 0.54, -s * 0.80, s * 0.11, s * 0.08, -0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Tall proud neck & noble head
  ctx.beginPath();
  ctx.moveTo(s * 0.28, -s * 0.80);
  ctx.lineTo(s * 0.44, -s * 1.38 + headLift);
  ctx.lineTo(s * 0.62, -s * 1.30 + headLift);
  ctx.lineTo(s * 0.48, -s * 0.68);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(s * 0.62, -s * 1.36 + headLift, s * 0.22, s * 0.13, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Crisp dark eye & muzzle
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(s * 0.66, -s * 1.38 + headLift, s * 0.036, 0, Math.PI * 2);
  ctx.arc(s * 0.82, -s * 1.32 + headLift, s * 0.038, 0, Math.PI * 2);
  ctx.fill();

  // Gilded branching stag antlers!
  ctx.strokeStyle = '#e5b84b';
  ctx.lineWidth = Math.max(1.6, lw * 1.35);
  const ax = s * 0.50;
  const ay = -s * 1.46 + headLift;
  for (const dir of [-1, 1]) {
    const ox = dir * s * 0.08;
    ctx.beginPath();
    ctx.moveTo(ax + ox, ay);
    ctx.quadraticCurveTo(ax + ox - s * 0.14, ay - s * 0.28, ax + ox - s * 0.02, ay - s * 0.54);
    ctx.moveTo(ax + ox - s * 0.08, ay - s * 0.24);
    ctx.lineTo(ax + ox + s * 0.16, ay - s * 0.36);
    ctx.moveTo(ax + ox - s * 0.06, ay - s * 0.40);
    ctx.lineTo(ax + ox - s * 0.24, ay - s * 0.50);
    ctx.stroke();
  }

  // Soft misty breath puff in crisp winter air
  if (snowy) {
    const cyc = (timeSec * 0.45) % 1;
    if (cyc < 0.55) {
      const f = cyc / 0.55;
      ctx.fillStyle = `rgba(240, 250, 255, ${(1 - f) * 0.58})`;
      ctx.beginPath();
      ctx.arc(s * 0.88 + f * s * 0.26, -s * 1.30 + headLift - f * s * 0.12, s * (0.06 + f * 0.09), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

/**
 * Playful Woodland Red Fox with pointed ears & fluffy white-tipped tail!
 */
export function drawRedFox(ctx, sx, sy, unit, pal, opts = {}) {
  const { facing = 1, timeSec = 0, phase = 0, night = false } = opts;
  const s = unit * 0.52;
  const wag = Math.sin(timeSec * 4.2 + phase) * 0.18;
  const hop = Math.abs(Math.sin(timeSec * 2.4 + phase)) * s * 0.06;
  const ink = pal.ink;
  const lw = Math.max(0.85, s * 0.11);

  ctx.save();
  ctx.translate(sx, sy);

  ctx.fillStyle = pal.ao;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.06, s * 0.55, s * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(facing, 1);
  ctx.translate(0, -hop);
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';

  // Fluffy russet tail with bright cream tip
  ctx.save();
  ctx.translate(-s * 0.36, -s * 0.36);
  ctx.rotate(wag);
  ctx.fillStyle = night ? '#b54c24' : '#e05d28';
  ctx.beginPath();
  ctx.ellipse(-s * 0.28, -s * 0.04, s * 0.36, s * 0.16, -0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff6eb';
  ctx.beginPath();
  ctx.ellipse(-s * 0.52, -s * 0.10, s * 0.14, s * 0.11, -0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Dark fox socks/paws
  ctx.fillStyle = '#2c2220';
  for (const lx of [-s * 0.22, s * 0.22]) {
    ctx.beginPath();
    ctx.roundRect(lx - s * 0.06, -s * 0.26, s * 0.12, s * 0.28, s * 0.04);
    ctx.fill();
    ctx.stroke();
  }

  // Vivid russet body + cream chest
  ctx.fillStyle = night ? '#b54c24' : '#e05d28';
  ctx.beginPath();
  ctx.ellipse(0, -s * 0.38, s * 0.42, s * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fff3e2';
  ctx.beginPath();
  ctx.ellipse(s * 0.22, -s * 0.36, s * 0.16, s * 0.14, 0.2, 0, Math.PI * 2);
  ctx.fill();

  // Sharp triangular fox head & pointed ears
  ctx.fillStyle = night ? '#b54c24' : '#e05d28';
  ctx.beginPath();
  ctx.ellipse(s * 0.42, -s * 0.62, s * 0.22, s * 0.16, 0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  for (const ex of [s * 0.28, s * 0.44]) {
    ctx.beginPath();
    ctx.moveTo(ex - s * 0.07, -s * 0.72);
    ctx.lineTo(ex, -s * 0.96);
    ctx.lineTo(ex + s * 0.08, -s * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(s * 0.50, -s * 0.64, s * 0.04, 0, Math.PI * 2);
  ctx.arc(s * 0.64, -s * 0.58, s * 0.045, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Graceful Snowy Creek Swan (Midsummer Firefly Gala) gliding on the water!
 */
export function drawSnowySwan(ctx, sx, sy, unit, pal, opts = {}) {
  const { facing = 1, timeSec = 0, phase = 0, night = false } = opts;
  const s = unit * 0.56;
  const bob = Math.sin(timeSec * 2.6 + phase) * s * 0.07;
  const ink = pal.ink;
  const lw = Math.max(0.9, s * 0.10);

  ctx.save();
  ctx.translate(sx, sy);

  // Soft water ripple wake
  ctx.strokeStyle = night ? 'rgba(180, 224, 244, 0.45)' : 'rgba(255, 255, 255, 0.65)';
  ctx.lineWidth = Math.max(1.0, s * 0.09);
  ctx.beginPath();
  ctx.ellipse(0, s * 0.05, s * 0.66, s * 0.24, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.scale(facing, 1);
  ctx.translate(0, -bob);
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';

  // Plump feathered snowy body + raised folded wing
  ctx.fillStyle = night ? '#ddeaf5' : '#ffffff';
  ctx.beginPath();
  ctx.ellipse(-s * 0.04, -s * 0.14, s * 0.44, s * 0.22, -0.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(-s * 0.12, -s * 0.24, s * 0.30, s * 0.14, -0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Elegant S-curved swan neck & head
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw * 2.5;
  ctx.beginPath();
  ctx.moveTo(s * 0.26, -s * 0.18);
  ctx.bezierCurveTo(s * 0.42, -s * 0.36, s * 0.16, -s * 0.64, s * 0.36, -s * 0.72);
  ctx.stroke();
  ctx.strokeStyle = night ? '#ddeaf5' : '#ffffff';
  ctx.lineWidth = lw * 1.45;
  ctx.stroke();

  // Head + warm orange bill
  ctx.fillStyle = night ? '#ddeaf5' : '#ffffff';
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.arc(s * 0.38, -s * 0.72, s * 0.11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#f28c28';
  ctx.beginPath();
  ctx.moveTo(s * 0.46, -s * 0.74);
  ctx.lineTo(s * 0.62, -s * 0.68);
  ctx.lineTo(s * 0.46, -s * 0.64);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

/**
 * Cheerful Winter Starlight Snowman with carrot nose, red wool scarf & jaunty top hat!
 */
export function drawSnowman(ctx, sx, sy, unit, pal, night = false) {
  const s = unit * 0.85;
  const ink = pal.ink;
  const lw = Math.max(1.0, s * 0.08);

  ctx.save();
  ctx.translate(sx, sy);

  ctx.fillStyle = pal.ao;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.08, s * 0.48, s * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  const snowCol = night ? '#d0e4f5' : '#f7fbff';

  // Twig arms
  ctx.strokeStyle = '#5c3c24';
  ctx.lineWidth = lw * 1.1;
  ctx.beginPath();
  ctx.moveTo(-s * 0.26, -s * 0.76);
  ctx.lineTo(-s * 0.58, -s * 0.96);
  ctx.moveTo(s * 0.26, -s * 0.76);
  ctx.lineTo(s * 0.58, -s * 0.94);
  ctx.stroke();

  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.fillStyle = snowCol;
  // Bottom, middle, and head snowballs
  ctx.beginPath();
  ctx.arc(0, -s * 0.30, s * 0.38, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, -s * 0.76, s * 0.28, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cozy crimson wool scarf wrapped around neck + fluttering tail
  ctx.fillStyle = '#d43535';
  ctx.beginPath();
  ctx.roundRect(-s * 0.24, -s * 1.02, s * 0.48, s * 0.13, s * 0.06);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(s * 0.08, -s * 0.96, s * 0.13, s * 0.34, s * 0.05);
  ctx.fill();
  ctx.stroke();

  // Head
  ctx.fillStyle = snowCol;
  ctx.beginPath();
  ctx.arc(0, -s * 1.18, s * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Coal buttons & eyes
  ctx.fillStyle = '#1b2228';
  for (const [cx, cy, cr] of [
    [-0.08, -1.22, 0.035],
    [0.08, -1.22, 0.035],
    [0, -0.78, 0.04],
    [0, -0.62, 0.04],
  ]) {
    ctx.beginPath();
    ctx.arc(cx * s, cy * s, cr * s, 0, Math.PI * 2);
    ctx.fill();
  }

  // Bright carrot nose!
  ctx.fillStyle = '#f27c24';
  ctx.beginPath();
  ctx.moveTo(0, -s * 1.18);
  ctx.lineTo(s * 0.24, -s * 1.13);
  ctx.lineTo(0, -s * 1.10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Jaunty black top hat with festive red ribbon
  ctx.fillStyle = '#222833';
  ctx.beginPath();
  ctx.ellipse(0, -s * 1.38, s * 0.30, s * 0.08, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(-s * 0.18, -s * 1.70, s * 0.36, s * 0.32, s * 0.04);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#d43535';
  ctx.fillRect(-s * 0.18, -s * 1.46, s * 0.36, s * 0.07);

  ctx.restore();
}

/**
 * Glowing Carved Harvest Moon Jack-o'-Lantern Pumpkin!
 */
export function drawJackOLantern(ctx, sx, sy, unit, pal, timeSec = 0, phase = 0) {
  const s = unit * 0.48;
  const flicker = 0.85 + 0.15 * Math.sin(timeSec * 9.5 + phase * 3);
  const ink = pal.ink;
  const lw = Math.max(0.85, s * 0.12);

  ctx.save();
  ctx.translate(sx, sy);

  ctx.fillStyle = pal.ao;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.06, s * 0.44, s * 0.19, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  // Plump carved orange pumpkin
  ctx.fillStyle = '#e86f1c';
  ctx.beginPath();
  ctx.ellipse(0, -s * 0.26, s * 0.42, s * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Twisted green stem
  ctx.fillStyle = '#3b6e2e';
  ctx.beginPath();
  ctx.roundRect(-s * 0.07, -s * 0.68, s * 0.14, s * 0.18, s * 0.04);
  ctx.fill();
  ctx.stroke();

  // Warm glowing carved eyes & smile!
  ctx.fillStyle = `rgba(255, 232, 118, ${flicker})`;
  ctx.beginPath();
  ctx.moveTo(-s * 0.18, -s * 0.34);
  ctx.lineTo(-s * 0.06, -s * 0.34);
  ctx.lineTo(-s * 0.12, -s * 0.46);
  ctx.closePath();
  ctx.moveTo(s * 0.06, -s * 0.34);
  ctx.lineTo(s * 0.18, -s * 0.34);
  ctx.lineTo(s * 0.12, -s * 0.46);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, -s * 0.22, s * 0.18, 0.15, Math.PI - 0.15);
  ctx.fill();

  ctx.restore();
}

/**
 * Village Bell-Ringer (New Year's Dawn) in midnight-navy coat & ringing brass bell!
 */
export function drawBellRinger(ctx, sx, sy, unit, pal, opts = {}) {
  const { facing = 1, walkCycle = 0, walking = true, timeSec = 0 } = opts;
  const s = unit * 0.78;
  const bob = walking ? Math.abs(Math.sin(walkCycle)) * s * 0.12 : 0;
  const ring = Math.sin(timeSec * 8.5) * 0.35;
  const ink = pal.ink;
  const lw = Math.max(0.95, s * 0.085);

  ctx.save();
  ctx.translate(sx, sy);
  ctx.fillStyle = pal.ao;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.06, s * 0.42, s * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(facing, 1);
  ctx.translate(0, -bob);
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';

  // Navy wool coat + gold scarf
  ctx.fillStyle = '#25395c';
  ctx.beginPath();
  ctx.roundRect(-s * 0.27, -s * 0.98, s * 0.54, s * 0.84, s * 0.12);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#f2c44e';
  ctx.beginPath();
  ctx.roundRect(-s * 0.22, -s * 1.02, s * 0.44, s * 0.14, s * 0.06);
  ctx.fill();
  ctx.stroke();

  // Swinging gleaming brass handbell!
  ctx.save();
  ctx.translate(s * 0.36, -s * 0.78);
  ctx.rotate(ring);
  ctx.fillStyle = '#ffd55a';
  ctx.beginPath();
  ctx.moveTo(-s * 0.08, 0);
  ctx.lineTo(s * 0.08, 0);
  ctx.lineTo(s * 0.16, s * 0.24);
  ctx.lineTo(-s * 0.16, s * 0.24);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Head + festive tricorne cap
  ctx.fillStyle = '#f5cfa8';
  ctx.beginPath();
  ctx.arc(s * 0.02, -s * 1.20, s * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#1b2b47';
  ctx.beginPath();
  ctx.ellipse(s * 0.02, -s * 1.39, s * 0.34, s * 0.11, -0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffd55a';
  ctx.beginPath();
  ctx.arc(s * 0.02, -s * 1.44, s * 0.07, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Tall Painted Storybook Maypole with crown wreath & fluttering pastel ribbons!
 */
export function drawMaypole(ctx, sx, sy, unit, pal, timeSec = 0) {
  const s = unit * 0.95;
  const ink = pal.ink;
  const lw = Math.max(1.0, s * 0.075);

  ctx.save();
  ctx.translate(sx, sy);

  ctx.fillStyle = pal.ao;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.08, s * 0.65, s * 0.26, 0, 0, Math.PI * 2);
  ctx.fill();

  // Tall birch pole with spiral pastel stripes
  ctx.fillStyle = '#f8f0df';
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.roundRect(-s * 0.09, -s * 2.55, s * 0.18, s * 2.60, s * 0.05);
  ctx.fill();
  ctx.stroke();

  // 6 Fluttering pastel satin ribbons streaming from the crown wreath!
  const ribbonColors = ['#ff85a2', '#ffd166', '#67c8a6', '#8ecae6', '#c89bff', '#ff9e7d'];
  for (let i = 0; i < 6; i++) {
    const dir = i % 2 === 0 ? -1 : 1;
    const spread = (0.45 + (i % 3) * 0.34) * dir;
    const wave = Math.sin(timeSec * 3.0 + i * 1.15) * s * 0.22;
    ctx.strokeStyle = ribbonColors[i];
    ctx.lineWidth = Math.max(2.0, s * 0.11);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -s * 2.38);
    ctx.quadraticCurveTo(
      spread * s * 0.72 + wave,
      -s * 1.55,
      spread * s * 1.18 - wave * 0.45,
      -s * 0.42 - (i % 3) * s * 0.16
    );
    ctx.stroke();
  }

  // Crown floral ring + blossoms atop the pole
  ctx.strokeStyle = '#3c8c4c';
  ctx.lineWidth = Math.max(2.4, s * 0.13);
  ctx.beginPath();
  ctx.ellipse(0, -s * 2.38, s * 0.42, s * 0.16, 0, 0, Math.PI * 2);
  ctx.stroke();

  const crownFlowers = [
    [-0.36, -2.38, '#ff7ca8'],
    [0.36, -2.38, '#ffe066'],
    [0, -2.52, '#ffffff'],
    [-0.18, -2.26, '#8ecae6'],
    [0.20, -2.26, '#ff9e7d'],
  ];
  for (const [fx, fy, col] of crownFlowers) {
    ctx.fillStyle = col;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.65;
    ctx.beginPath();
    ctx.arc(fx * s, fy * s, s * 0.09, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Shy Bobbing Halloween Bedsheet Ghost with rosy cheeks & translucent hem!
 */
export function drawBedsheetGhost(ctx, sx, sy, unit, pal, timeSec = 0, phase = 0) {
  const s = unit * 0.74;
  const floatY = Math.sin(timeSec * 2.6 + phase) * s * 0.16;
  const swayX = Math.cos(timeSec * 1.4 + phase) * s * 0.10;
  const ink = pal.ink;
  const lw = Math.max(0.95, s * 0.085);

  ctx.save();
  ctx.translate(sx + swayX, sy);

  // Soft ghostly hover shadow
  ctx.fillStyle = 'rgba(20, 16, 36, 0.22)';
  ctx.beginPath();
  ctx.ellipse(0, s * 0.06, s * 0.34, s * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(0, -s * 0.24 + floatY);
  // Subtle eerie moonlight aura
  const aura = ctx.createRadialGradient(0, -s * 0.56, 1, 0, -s * 0.56, s * 0.95);
  aura.addColorStop(0, 'rgba(220, 232, 255, 0.32)');
  aura.addColorStop(1, 'rgba(220, 232, 255, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, -s * 0.56, s * 0.95, 0, Math.PI * 2);
  ctx.fill();

  // Classic storybook draped bedsheet silhouette with scalloped hem
  ctx.fillStyle = 'rgba(246, 248, 255, 0.93)';
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-s * 0.34, -s * 0.08);
  ctx.lineTo(-s * 0.30, -s * 0.78);
  ctx.arc(0, -s * 0.78, s * 0.30, Math.PI, 0, false);
  ctx.lineTo(s * 0.34, -s * 0.08);
  ctx.quadraticCurveTo(s * 0.22, s * 0.04, s * 0.12, -s * 0.08);
  ctx.quadraticCurveTo(0, s * 0.06, -s * 0.12, -s * 0.08);
  ctx.quadraticCurveTo(-s * 0.22, s * 0.04, -s * 0.34, -s * 0.08);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Expressive oval eye cutouts + cute tiny "o" mouth
  ctx.fillStyle = '#201930';
  ctx.beginPath();
  ctx.ellipse(-s * 0.10, -s * 0.76, s * 0.055, s * 0.075, 0, 0, Math.PI * 2);
  ctx.ellipse(s * 0.10, -s * 0.76, s * 0.055, s * 0.075, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, -s * 0.60, s * 0.042, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Patchwork Straw-Hat Scarecrow (Scarecrow & Cider Fair) with perched blackbird!
 */
export function drawScarecrow(ctx, sx, sy, unit, pal, timeSec = 0) {
  const s = unit * 0.84;
  const sway = Math.sin(timeSec * 1.8) * 0.05;
  const ink = pal.ink;
  const lw = Math.max(0.95, s * 0.08);

  ctx.save();
  ctx.translate(sx, sy);
  ctx.fillStyle = pal.ao;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.06, s * 0.44, s * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.rotate(sway);
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';

  // Wooden post & crossbar
  ctx.fillStyle = '#734b2b';
  ctx.fillRect(-s * 0.06, -s * 1.25, s * 0.12, s * 1.30);
  ctx.strokeRect(-s * 0.06, -s * 1.25, s * 0.12, s * 1.30);
  ctx.fillRect(-s * 0.62, -s * 1.02, s * 1.24, s * 0.11);
  ctx.strokeRect(-s * 0.62, -s * 1.02, s * 1.24, s * 0.11);

  // Tufted golden straw cuffs
  ctx.fillStyle = '#f2c852';
  for (const ex of [-s * 0.62, s * 0.62]) {
    ctx.beginPath();
    ctx.arc(ex, -s * 0.96, s * 0.11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Plaid patchwork autumn flannel coat
  ctx.fillStyle = '#c4492b';
  ctx.beginPath();
  ctx.roundRect(-s * 0.30, -s * 1.08, s * 0.60, s * 0.68, s * 0.08);
  ctx.fill();
  ctx.stroke();
  // Cute patched square
  ctx.fillStyle = '#4e7d63';
  ctx.fillRect(s * 0.05, -s * 0.72, s * 0.16, s * 0.18);
  ctx.strokeRect(s * 0.05, -s * 0.72, s * 0.16, s * 0.18);

  // Burlap stitched head
  ctx.fillStyle = '#e4c287';
  ctx.beginPath();
  ctx.arc(0, -s * 1.28, s * 0.23, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(-s * 0.08, -s * 1.30, s * 0.035, 0, Math.PI * 2);
  ctx.arc(s * 0.08, -s * 1.30, s * 0.035, 0, Math.PI * 2);
  ctx.fill();

  // Wide floppy woven straw hat!
  ctx.fillStyle = '#e5b84b';
  ctx.beginPath();
  ctx.ellipse(0, -s * 1.46, s * 0.44, s * 0.12, -0.06, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-s * 0.22, -s * 1.46);
  ctx.lineTo(s * 0.22, -s * 1.46);
  ctx.lineTo(s * 0.04, -s * 1.84);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

/**
 * Cozy Harvest Supper Doorstep Cider & Pie Feast Table!
 */
export function drawHarvestFeastTable(ctx, sx, sy, unit, pal, timeSec = 0) {
  const s = unit * 0.86;
  const ink = pal.ink;
  const lw = Math.max(0.95, s * 0.08);
  const flicker = 0.8 + 0.2 * Math.sin(timeSec * 8.2);

  ctx.save();
  ctx.translate(sx, sy);

  ctx.fillStyle = pal.ao;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.08, s * 0.76, s * 0.30, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';

  // Sturdy cedar legs
  ctx.fillStyle = '#704526';
  ctx.fillRect(-s * 0.50, -s * 0.36, s * 0.11, s * 0.40);
  ctx.strokeRect(-s * 0.50, -s * 0.36, s * 0.11, s * 0.40);
  ctx.fillRect(s * 0.39, -s * 0.36, s * 0.11, s * 0.40);
  ctx.strokeRect(s * 0.39, -s * 0.36, s * 0.11, s * 0.40);

  // Cream & autumn-crimson draped tablecloth
  ctx.fillStyle = '#fff5e4';
  ctx.beginPath();
  ctx.roundRect(-s * 0.62, -s * 0.56, s * 1.24, s * 0.32, s * 0.07);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#c84b31';
  ctx.fillRect(-s * 0.60, -s * 0.56, s * 1.20, s * 0.11);

  // Golden pie, cider jug & glowing table candle!
  ctx.fillStyle = '#e89d38';
  ctx.beginPath();
  ctx.ellipse(-s * 0.24, -s * 0.60, s * 0.22, s * 0.10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#b55233';
  ctx.beginPath();
  ctx.roundRect(s * 0.16, -s * 0.80, s * 0.18, s * 0.24, s * 0.06);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fff8dc';
  ctx.fillRect(-s * 0.03, -s * 0.78, s * 0.07, s * 0.20);
  ctx.fillStyle = `rgba(255, 224, 96, ${flicker})`;
  ctx.beginPath();
  ctx.arc(s * 0.005, -s * 0.84, s * 0.075, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Snow-Dusted Decorated Yuletide Holiday Pine Tree with twinkling ornaments & gold star!
 */
export function drawHolidayPineTree(ctx, sx, sy, unit, pal, timeSec = 0) {
  const s = unit * 1.05;
  const ink = pal.ink;
  const lw = Math.max(1.0, s * 0.07);

  ctx.save();
  ctx.translate(sx, sy);

  ctx.fillStyle = pal.ao;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.08, s * 0.74, s * 0.30, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';

  // Trunk & wrapped presents at the base!
  ctx.fillStyle = '#633f24';
  ctx.fillRect(-s * 0.11, -s * 0.32, s * 0.22, s * 0.36);
  ctx.strokeRect(-s * 0.11, -s * 0.32, s * 0.22, s * 0.36);

  // Cute wrapped gift boxes under the tree
  ctx.fillStyle = '#d93d4a';
  ctx.fillRect(-s * 0.42, -s * 0.22, s * 0.24, s * 0.22);
  ctx.strokeRect(-s * 0.42, -s * 0.22, s * 0.24, s * 0.22);
  ctx.fillStyle = '#ffd55a';
  ctx.fillRect(-s * 0.32, -s * 0.22, s * 0.05, s * 0.22);

  ctx.fillStyle = '#3c8c68';
  ctx.fillRect(s * 0.18, -s * 0.18, s * 0.22, s * 0.18);
  ctx.strokeRect(s * 0.18, -s * 0.18, s * 0.22, s * 0.18);
  ctx.fillStyle = '#ff7280';
  ctx.fillRect(s * 0.27, -s * 0.18, s * 0.045, s * 0.18);

  // 3 lush evergreen bough tiers with frost tips
  const tiers = [
    { y0: -0.24, y1: -1.16, w: 0.72 },
    { y0: -0.78, y1: -1.68, w: 0.56 },
    { y0: -1.32, y1: -2.14, w: 0.38 },
  ];
  for (const t of tiers) {
    ctx.fillStyle = '#1f633e';
    ctx.beginPath();
    ctx.moveTo(0, t.y1 * s);
    ctx.lineTo(-t.w * s, t.y0 * s);
    ctx.quadraticCurveTo(0, (t.y0 + 0.12) * s, t.w * s, t.y0 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Soft winter snow dusting along tier peak
    ctx.fillStyle = 'rgba(242, 249, 255, 0.85)';
    ctx.beginPath();
    ctx.moveTo(0, t.y1 * s);
    ctx.lineTo(-t.w * 0.42 * s, (t.y1 + 0.34) * s);
    ctx.lineTo(t.w * 0.42 * s, (t.y1 + 0.34) * s);
    ctx.closePath();
    ctx.fill();
  }

  // Twinkling jewel ornaments!
  const ornaments = [
    [-0.32, -0.52, '#ff595e'],
    [0.28, -0.58, '#ffd452'],
    [0.02, -0.76, '#62d9f5'],
    [-0.22, -1.08, '#ffd452'],
    [0.24, -1.14, '#ff595e'],
    [-0.12, -1.52, '#7bf1a8'],
    [0.14, -1.62, '#ffd452'],
  ];
  ornaments.forEach(([ox, oy, col], idx) => {
    const twinkle = 0.72 + 0.28 * Math.sin(timeSec * 4.5 + idx * 1.4);
    ctx.globalAlpha = twinkle;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(ox * s, oy * s, s * 0.085, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });

  // Glowing 5-point gold topper star!
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#ffe566';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? s * 0.21 : s * 0.09;
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    const px = Math.cos(ang) * rad;
    const py = -s * 2.24 + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

/**
 * Village Kite-Maker (First Thaw Kite Day) in breezy sky-blue vest holding wooden kite spool!
 */
export function drawKiteMaker(ctx, sx, sy, unit, pal, opts = {}) {
  const { facing = 1, walkCycle = 0, walking = false, timeSec = 0 } = opts;
  const s = unit * 0.76;
  const bob = walking ? Math.abs(Math.sin(walkCycle)) * s * 0.13 : Math.sin(timeSec * 2.2) * s * 0.03;
  const tug = Math.sin(timeSec * 2.4) * s * 0.04;
  const ink = pal.ink;
  const lw = Math.max(0.95, s * 0.085);

  ctx.save();
  ctx.translate(sx, sy);
  ctx.fillStyle = pal.ao;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.06, s * 0.40, s * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(facing, 1);
  ctx.translate(0, -bob);
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';

  // Sky-blue spring tunic + cream scarf
  ctx.fillStyle = '#3f88b8';
  ctx.beginPath();
  ctx.roundRect(-s * 0.24, -s * 0.96, s * 0.48, s * 0.80, s * 0.12);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffd166';
  ctx.beginPath();
  ctx.roundRect(-s * 0.20, -s * 1.00, s * 0.40, s * 0.13, s * 0.06);
  ctx.fill();
  ctx.stroke();

  // Wooden kite spool held proudly in raised hand (world-space twine anchors right here!)
  ctx.fillStyle = '#c48141';
  ctx.fillRect(s * 0.26, -s * 0.98 + tug, s * 0.16, s * 0.16);
  ctx.strokeRect(s * 0.26, -s * 0.98 + tug, s * 0.16, s * 0.16);

  // Head + bright coral flat cap
  ctx.fillStyle = '#f5cfa8';
  ctx.beginPath();
  ctx.arc(s * 0.02, -s * 1.20, s * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#e8685a';
  ctx.beginPath();
  ctx.ellipse(s * 0.06, -s * 1.38, s * 0.30, s * 0.11, -0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

/**
 * Miniature cedar meadow kite-stake with wrapped cream twine!
 */
function drawKiteStake(ctx, sx, sy, unit, pal) {
  const s = unit * 0.48;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.fillStyle = pal.ao;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.06, s * 0.28, s * 0.12, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#8c5a32';
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = Math.max(0.8, s * 0.10);
  ctx.beginPath();
  ctx.roundRect(-s * 0.09, -s * 0.88, s * 0.18, s * 0.92, s * 0.04);
  ctx.fill();
  ctx.stroke();

  // Cream string coil wrapped near stake top
  ctx.fillStyle = '#fff5dc';
  ctx.fillRect(-s * 0.12, -s * 0.72, s * 0.24, s * 0.18);
  ctx.strokeRect(-s * 0.12, -s * 0.72, s * 0.24, s * 0.18);
  ctx.restore();
}

/**
 * Village Postman in royal-blue peaked cap & overflowing leather mail satchel!
 */
export function drawVillagePostman(ctx, sx, sy, unit, pal, opts = {}) {
  const { facing = 1, walkCycle = 0, walking = true } = opts;
  const s = unit * 0.78;
  const bob = walking ? Math.abs(Math.sin(walkCycle)) * s * 0.14 : 0;
  const stride = walking ? Math.sin(walkCycle) * s * 0.22 : 0;
  const ink = pal.ink;
  const lw = Math.max(0.95, s * 0.085);

  ctx.save();
  ctx.translate(sx, sy);
  ctx.fillStyle = pal.ao;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.06, s * 0.42, s * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(facing, 1);
  ctx.translate(0, -bob);
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';

  // Striding boots
  ctx.fillStyle = '#382a22';
  ctx.beginPath();
  ctx.ellipse(-s * 0.12 - stride * 0.5, -s * 0.05, s * 0.12, s * 0.075, 0, 0, Math.PI * 2);
  ctx.ellipse(s * 0.14 + stride * 0.5, -s * 0.05, s * 0.12, s * 0.075, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Royal-blue postal coat with brass buttons
  ctx.fillStyle = '#2d5ea6';
  ctx.beginPath();
  ctx.roundRect(-s * 0.26, -s * 0.98, s * 0.52, s * 0.82, s * 0.12);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#f2cc52';
  for (const by of [-0.80, -0.60, -0.40]) {
    ctx.beginPath();
    ctx.arc(s * 0.06, by * s, s * 0.04, 0, Math.PI * 2);
    ctx.fill();
  }

  // Leather mailbag overflowing with crisp wax-sealed parchment letters!
  ctx.fillStyle = '#9c5a2c';
  ctx.beginPath();
  ctx.roundRect(-s * 0.46, -s * 0.72, s * 0.34, s * 0.38, s * 0.07);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff9ec';
  ctx.fillRect(-s * 0.42, -s * 0.86, s * 0.24, s * 0.16);
  ctx.strokeRect(-s * 0.42, -s * 0.86, s * 0.24, s * 0.16);
  ctx.fillStyle = '#d93d42';
  ctx.beginPath();
  ctx.arc(-s * 0.30, -s * 0.78, s * 0.04, 0, Math.PI * 2);
  ctx.fill();

  // Head & royal-blue peaked postal cap
  ctx.fillStyle = '#f5cfa8';
  ctx.beginPath();
  ctx.arc(s * 0.03, -s * 1.22, s * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#234a85';
  ctx.beginPath();
  ctx.ellipse(s * 0.05, -s * 1.40, s * 0.32, s * 0.12, -0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#1b2840';
  ctx.beginPath();
  ctx.ellipse(s * 0.24, -s * 1.35, s * 0.16, s * 0.05, 0.1, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Plein-Air Landscape Painter in crimson beret standing beside a miniature Tripod Easel!
 */
export function drawMeadowPainterAndEasel(ctx, sx, sy, unit, pal, timeSec = 0) {
  const s = unit * 0.80;
  const brush = Math.sin(timeSec * 3.2) * s * 0.08;
  const ink = pal.ink;
  const lw = Math.max(0.95, s * 0.085);

  ctx.save();
  ctx.translate(sx, sy);
  ctx.fillStyle = pal.ao;
  ctx.beginPath();
  ctx.ellipse(s * 0.22, s * 0.08, s * 0.88, s * 0.28, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';

  // ---- Painter standing on the left ----
  ctx.save();
  ctx.translate(-s * 0.34, 0);
  // Cream artist smock with colorful paint dabs
  ctx.fillStyle = '#f7efe0';
  ctx.beginPath();
  ctx.roundRect(-s * 0.24, -s * 0.96, s * 0.48, s * 0.82, s * 0.12);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#4c99d4';
  ctx.beginPath();
  ctx.arc(-s * 0.08, -s * 0.50, s * 0.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e8685a';
  ctx.beginPath();
  ctx.arc(s * 0.08, -s * 0.36, s * 0.045, 0, Math.PI * 2);
  ctx.fill();

  // Painting arm + brush dabbing toward easel
  ctx.strokeStyle = '#6e4526';
  ctx.lineWidth = lw * 1.1;
  ctx.beginPath();
  ctx.moveTo(s * 0.18, -s * 0.72);
  ctx.lineTo(s * 0.56, -s * 0.86 + brush);
  ctx.stroke();
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;

  // Head + jaunty crimson artist beret!
  ctx.fillStyle = '#f5cfa8';
  ctx.beginPath();
  ctx.arc(s * 0.02, -s * 1.18, s * 0.21, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#c9384a';
  ctx.beginPath();
  ctx.ellipse(-s * 0.02, -s * 1.38, s * 0.31, s * 0.12, -0.20, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // ---- Miniature Wooden Tripod Easel & Painted Canvas on the right ----
  ctx.save();
  ctx.translate(s * 0.56, 0);
  ctx.strokeStyle = '#734824';
  ctx.lineWidth = Math.max(1.6, lw * 1.35);
  ctx.beginPath();
  ctx.moveTo(0, -s * 1.36);
  ctx.lineTo(-s * 0.34, s * 0.02);
  ctx.moveTo(0, -s * 1.36);
  ctx.lineTo(s * 0.32, s * 0.02);
  ctx.moveTo(0, -s * 1.36);
  ctx.lineTo(s * 0.06, -s * 0.08);
  ctx.stroke();

  // Mini framed painting of sky & green hills!
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.fillStyle = '#bce6ff';
  ctx.fillRect(-s * 0.34, -s * 1.18, s * 0.66, s * 0.50);
  ctx.fillStyle = '#6db86a';
  ctx.fillRect(-s * 0.34, -s * 0.90, s * 0.66, s * 0.22);
  ctx.fillStyle = '#ffd55a';
  ctx.beginPath();
  ctx.arc(s * 0.14, -s * 1.04, s * 0.075, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeRect(-s * 0.34, -s * 1.18, s * 0.66, s * 0.50);
  ctx.restore();

  ctx.restore();
}

/**
 * Woodland Herbalist in moss-green hooded cloak with walking staff & mushroom basket!
 */
export function drawWoodlandHerbalist(ctx, sx, sy, unit, pal, opts = {}) {
  const { facing = 1, walkCycle = 0, walking = true } = opts;
  const s = unit * 0.78;
  const bob = walking ? Math.abs(Math.sin(walkCycle)) * s * 0.12 : 0;
  const ink = pal.ink;
  const lw = Math.max(0.95, s * 0.085);

  ctx.save();
  ctx.translate(sx, sy);
  ctx.fillStyle = pal.ao;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.06, s * 0.42, s * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(facing, 1);
  ctx.translate(0, -bob);
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';

  // Moss-green hooded woodland cloak
  ctx.fillStyle = '#3b6b45';
  ctx.beginPath();
  ctx.moveTo(-s * 0.32, -s * 0.10);
  ctx.lineTo(-s * 0.24, -s * 1.04);
  ctx.lineTo(s * 0.24, -s * 1.04);
  ctx.lineTo(s * 0.32, -s * 0.10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Woven herb & chanterelle mushroom basket!
  ctx.fillStyle = '#c48d49';
  ctx.beginPath();
  ctx.roundRect(s * 0.20, -s * 0.62, s * 0.30, s * 0.26, s * 0.07);
  ctx.fill();
  ctx.stroke();
  // Little lavender & golden chanterelle caps peeking out!
  ctx.fillStyle = '#b478e6';
  ctx.beginPath();
  ctx.arc(s * 0.28, -s * 0.66, s * 0.07, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f2a438';
  ctx.beginPath();
  ctx.arc(s * 0.42, -s * 0.66, s * 0.075, 0, Math.PI * 2);
  ctx.fill();

  // Gnarled wooden staff in back hand
  ctx.strokeStyle = '#633d20';
  ctx.lineWidth = lw * 1.3;
  ctx.beginPath();
  ctx.moveTo(-s * 0.34, -s * 1.34);
  ctx.lineTo(-s * 0.38, -s * 0.02);
  ctx.stroke();
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;

  // Pointed forest hood & warm face
  ctx.fillStyle = '#f2cca6';
  ctx.beginPath();
  ctx.arc(s * 0.04, -s * 1.20, s * 0.20, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#2f5938';
  ctx.beginPath();
  ctx.moveTo(-s * 0.34, -s * 1.10);
  ctx.quadraticCurveTo(-s * 0.28, -s * 1.62, s * 0.16, -s * 1.44);
  ctx.quadraticCurveTo(-s * 0.04, -s * 1.36, -s * 0.10, -s * 1.06);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

/**
 * Playful Swimming River Otter with bright cream muzzle & water splash ripples!
 */
export function drawRiverOtter(ctx, sx, sy, unit, pal, opts = {}) {
  const { facing = 1, timeSec = 0, phase = 0, night = false } = opts;
  const s = unit * 0.56;
  const bob = Math.sin(timeSec * 3.8 + phase) * s * 0.09;
  const ripple = 0.6 + 0.4 * Math.sin(timeSec * 3.8 + phase);
  const ink = pal.ink;
  const lw = Math.max(0.9, s * 0.10);

  ctx.save();
  ctx.translate(sx, sy);

  // Expanding creek splash ring
  ctx.strokeStyle = night ? 'rgba(180, 224, 244, 0.5)' : 'rgba(255, 255, 255, 0.72)';
  ctx.lineWidth = Math.max(1.0, s * 0.09);
  ctx.beginPath();
  ctx.ellipse(0, s * 0.06, s * (0.62 + ripple * 0.18), s * (0.22 + ripple * 0.06), 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.scale(facing, 1);
  ctx.translate(0, -bob);
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';

  // Sleek chestnut swimming body & curving otter tail
  ctx.fillStyle = night ? '#593b29' : '#7a4f35';
  ctx.beginPath();
  ctx.ellipse(-s * 0.06, -s * 0.12, s * 0.46, s * 0.18, -0.06, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Sleek tail flicking behind
  ctx.beginPath();
  ctx.ellipse(-s * 0.54, -s * 0.08, s * 0.22, s * 0.08, -0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Round playful head raised above water + cream muzzle & tiny ears!
  ctx.beginPath();
  ctx.arc(s * 0.34, -s * 0.34, s * 0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#e8d5bd';
  ctx.beginPath();
  ctx.ellipse(s * 0.42, -s * 0.30, s * 0.10, s * 0.08, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(s * 0.38, -s * 0.38, s * 0.036, 0, Math.PI * 2);
  ctx.arc(s * 0.50, -s * 0.32, s * 0.036, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Festive glowing cottage holiday wreath & warm string fairy lights —
 * aligned in true 3D perspective flush with the cottage's front wall, door & roof eave!
 */
function drawCottageHolidayLights(ctx, cottage, vp, pal, timeSec, mode = 'winter', lowPoly3D = false) {
  const h = cottage.heading || 0;
  // Front wall (+Y in cottage local coords) outward normal in world XY
  const frontNx = -Math.sin(h);
  const frontNy = Math.cos(h);
  const frontVisible = frontNx * TOWARD_CAMERA[0] + frontNy * TOWARD_CAMERA[1] > -0.02;
  if (!frontVisible) return;

  const projWall = (lx, ly, lz) => {
    const [wx, wy] = localToWorld2D(cottage.position, h, [lx, ly]);
    return vp.project([wx, wy, lz]);
  };

  // Drape fairy lights cleanly along the cottage's front eave/gable trim (eave z = 2.65, wall y = 2.10),
  // staying crisply above the windows, front door, and firewood porch awning!
  const eaveY = 2.15;
  const eaveZ = 2.70;
  const cordXs = [-2.55, -1.92, -1.28, -0.64, 0, 0.64, 1.28, 1.92, 2.55];
  const cordPts = cordXs.map((lx, idx) => {
    const sag = idx % 2 === 1 ? 0.09 : 0.0;
    return projWall(lx, eaveY, eaveZ - sag);
  });
  const bulbPts = [-2.15, -1.1, 0, 1.1, 2.15].map((lx, idx) => {
    const sag = idx % 2 === 1 ? 0.075 : 0.02;
    return projWall(lx, eaveY + 0.02, eaveZ - sag);
  });

  ctx.save();
  // Dark cord draping neatly along the front roof eave
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = lowPoly3D ? 1.45 : 1.35;
  ctx.beginPath();
  cordPts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
  ctx.stroke();

  const bulbColors =
    mode === 'winter'
      ? ['#ffe478', '#ff645e', '#76e8a4', '#ffe478', '#ff645e']
      : mode === 'halloween'
      ? ['#ff9838', '#b77aff', '#ff9838', '#b77aff', '#ff9838']
      : mode === 'sweetheart'
      ? ['#ff7ea5', '#ffd6e0', '#ff5478', '#ffd6e0', '#ff7ea5']
      : ['#ffe57a', '#ffb866', '#fff2a6', '#ffb866', '#ffe57a'];

  bulbPts.forEach(([px, py], i) => {
    const pulse = 0.78 + 0.22 * Math.sin(timeSec * 4.5 + i * 1.4);
    const br = Math.max(2.2, vp.scale * 0.125);
    ctx.fillStyle = bulbColors[i % bulbColors.length];
    ctx.globalAlpha = pulse;
    if (lowPoly3D) {
      // Faceted crystal diamond bulb hanging cleanly from the eave cord
      const by = py + Math.max(2.2, br * 0.85);
      ctx.strokeStyle = 'rgba(34, 24, 28, 0.42)';
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.moveTo(px, by - br * 1.2);
      ctx.lineTo(px + br * 0.9, by);
      ctx.lineTo(px, by + br * 1.2);
      ctx.lineTo(px - br * 0.9, by);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.beginPath();
      ctx.moveTo(px, by - br * 1.05);
      ctx.lineTo(px, by);
      ctx.lineTo(px - br * 0.75, by);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(px, py + 2.2, br, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  const drawWallPoly = (localPts, fill, strokeColor = 'rgba(22, 32, 24, 0.48)', lineW = 0.7) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    localPts.forEach(([lx, ly, lz], idx) => {
      const [px, py] = projWall(lx, ly, lz);
      idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fill();
    if (strokeColor) {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = lineW;
      ctx.stroke();
    }
  };

  // True 3D wall-aligned evergreen holiday wreath mounted flush on the cottage front door!
  if (mode === 'winter') {
    const wallY = 2.13; // Front wall is at y = 2.10; mount wreath flush on door face
    const cz = 1.38; // Centered on upper cottage front door panel
    const rOut = 0.36;
    const rIn = 0.17;
    const segs = 10;

    ctx.globalAlpha = 1;

    // Subtle grounding drop shadow directly on the wooden door behind the wreath
    ctx.fillStyle = 'rgba(20, 18, 16, 0.24)';
    ctx.beginPath();
    for (let k = 0; k < segs; k++) {
      const a = (k / segs) * Math.PI * 2;
      const [px, py] = projWall(Math.cos(a) * (rOut * 1.04) + 0.03, wallY - 0.01, cz + Math.sin(a) * (rOut * 1.04) - 0.04);
      k === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.closePath();
    for (let k = segs - 1; k >= 0; k--) {
      const a = (k / segs) * Math.PI * 2;
      const [px, py] = projWall(Math.cos(a) * (rIn * 0.94) + 0.03, wallY - 0.01, cz + Math.sin(a) * (rIn * 0.94) - 0.04);
      k === segs - 1 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill('evenodd');

    // 10 faceted evergreen pine segments lying cleanly in the cottage door's 3D plane!
    const pineShades = ['#2e8a4a', '#359854', '#298044', '#226d39', '#1c5c30', '#19542c', '#1e6334', '#25743e', '#2d8648', '#339250'];
    for (let k = 0; k < segs; k++) {
      const a0 = (k / segs) * Math.PI * 2;
      const a1 = ((k + 1) / segs) * Math.PI * 2;
      const aMid = (a0 + a1) * 0.5;
      // Slight faceted pine-bough undulation along outer edge & relief off the door
      const bump = k % 2 === 0 ? 1.05 : 0.96;
      const rO = rOut * bump;
      const rI = rIn * (k % 2 === 0 ? 0.96 : 1.04);
      const yRelief = wallY + (k % 2 === 0 ? 0.055 : 0.035);
      // Light upper-left / top segments brighter to match afternoon sun!
      const shadeIdx = Math.floor((((Math.sin(aMid) * 0.65 - Math.cos(aMid) * 0.35) + 1) * 0.5) * 4);
      const baseColor =
        shadeIdx >= 3 ? '#359652' : shadeIdx === 2 ? '#298043' : shadeIdx === 1 ? '#216b38' : '#19562c';
      drawWallPoly(
        [
          [Math.cos(a0) * rIn, wallY + 0.01, cz + Math.sin(a0) * rIn],
          [Math.cos(a0) * rO, yRelief, cz + Math.sin(a0) * rO],
          [Math.cos(a1) * rO, yRelief, cz + Math.sin(a1) * rO],
          [Math.cos(a1) * rI, wallY + 0.01, cz + Math.sin(a1) * rI],
        ],
        lowPoly3D ? baseColor : pineShades[k % pineShades.length],
        'rgba(18, 36, 22, 0.45)',
        0.65
      );
    }

    // 5 tiny festive berry / golden ornament gems tucked into the evergreen ring
    const gemAngles = [Math.PI * 0.22, Math.PI * 0.5, Math.PI * 0.78, Math.PI * 1.15, Math.PI * 1.85];
    const rMid = (rOut + rIn) * 0.52;
    gemAngles.forEach((ang, idx) => {
      const gx = Math.cos(ang) * rMid;
      const gz = cz + Math.sin(ang) * rMid;
      const gR = 0.042;
      drawWallPoly(
        [
          [gx, wallY + 0.075, gz + gR],
          [gx + gR, wallY + 0.07, gz],
          [gx, wallY + 0.075, gz - gR],
          [gx - gR, wallY + 0.07, gz],
        ],
        idx % 2 === 0 ? '#f4d35e' : '#e63b3b',
        'rgba(32, 16, 16, 0.42)',
        0.5
      );
    });

    // Wall-aligned faceted crimson ribbon bow + hanging swallowtail tails at bottom of wreath
    const bz = cz - rOut * 0.76;
    const by = wallY + 0.075;
    // Left & right hanging ribbon tails along door plane
    drawWallPoly(
      [
        [-0.03, by - 0.01, bz - 0.02],
        [-0.14, by - 0.015, bz - 0.24],
        [-0.06, by - 0.015, bz - 0.20],
        [0.0, by - 0.01, bz - 0.04],
      ],
      '#b8222a',
      'rgba(48, 12, 16, 0.48)',
      0.6
    );
    drawWallPoly(
      [
        [0.03, by - 0.01, bz - 0.02],
        [0.14, by - 0.015, bz - 0.24],
        [0.06, by - 0.015, bz - 0.20],
        [0.0, by - 0.01, bz - 0.04],
      ],
      '#a41d24',
      'rgba(48, 12, 16, 0.48)',
      0.6
    );
    // Left & right bow loops
    drawWallPoly(
      [
        [0, by, bz],
        [-0.18, by + 0.01, bz + 0.09],
        [-0.21, by + 0.005, bz - 0.05],
        [-0.03, by, bz - 0.04],
      ],
      '#eb3f45',
      'rgba(48, 12, 16, 0.48)',
      0.6
    );
    drawWallPoly(
      [
        [0, by, bz],
        [0.18, by + 0.01, bz + 0.09],
        [0.21, by + 0.005, bz - 0.05],
        [0.03, by, bz - 0.04],
      ],
      '#d42b33',
      'rgba(48, 12, 16, 0.48)',
      0.6
    );
    // Center bow knot diamond
    drawWallPoly(
      [
        [0, by + 0.02, bz + 0.065],
        [0.065, by + 0.015, bz],
        [0, by + 0.02, bz - 0.065],
        [-0.065, by + 0.015, bz],
      ],
      '#ff666b',
      'rgba(48, 12, 16, 0.5)',
      0.6
    );
  } else if (mode === 'sweetheart') {
    // Wall-aligned crimson rose heart-wreath flush on the cottage front door on Sweetheart Rose Day!
    const wallY = 2.14;
    const cz = 1.40;
    const s = 0.34;
    ctx.globalAlpha = 1;
    // Emerald diamond leaf sprigs tucked behind heart along the door plane
    drawWallPoly(
      [
        [-s * 0.35, wallY + 0.02, cz - s * 0.2],
        [-s * 1.35, wallY + 0.025, cz + s * 0.05],
        [-s * 1.0, wallY + 0.02, cz - s * 0.5],
      ],
      '#246b3b'
    );
    drawWallPoly(
      [
        [s * 0.35, wallY + 0.02, cz - s * 0.2],
        [s * 1.35, wallY + 0.025, cz + s * 0.05],
        [s * 1.0, wallY + 0.02, cz - s * 0.5],
      ],
      '#1d5630'
    );
    const topC = [0, wallY + 0.05, cz + s * 0.30];
    const botTip = [0, wallY + 0.05, cz - s * 0.90];
    const lTop = [-s * 0.56, wallY + 0.055, cz + s * 0.86];
    const lOut = [-s * 1.02, wallY + 0.05, cz + s * 0.16];
    const rTop = [s * 0.56, wallY + 0.055, cz + s * 0.86];
    const rOut = [s * 1.02, wallY + 0.05, cz + s * 0.16];
    const midC = [0, wallY + 0.08, cz - s * 0.14];
    drawWallPoly([lTop, topC, midC, lOut], '#ff688c', 'rgba(36, 18, 24, 0.48)', 0.65);
    drawWallPoly([topC, rTop, rOut, midC], '#e0355d', 'rgba(36, 18, 24, 0.48)', 0.65);
    drawWallPoly([lOut, midC, botTip], '#cf2750', 'rgba(36, 18, 24, 0.48)', 0.65);
    drawWallPoly([midC, rOut, botTip], '#a8183b', 'rgba(36, 18, 24, 0.48)', 0.65);
    drawWallPoly(
      [
        [-s * 0.42, wallY + 0.075, cz + s * 0.56],
        [-s * 0.16, wallY + 0.08, cz + s * 0.24],
        [-s * 0.56, wallY + 0.075, cz + s * 0.18],
      ],
      '#ffbfd0',
      null
    );
  }
  ctx.restore();
}

/**
 * Low-Poly 3D Blooming Rose Topiary Planter flanking the cottage stoop on Sweetheart Rose Day!
 */
function drawLowPolyRosePlanter(ctx, sx, sy, unit, pal, timeSec = 0, phase = 0) {
  const k = Math.max(0.7, unit / 19);
  const sway = Math.sin(timeSec * 2.1 + phase) * 1.1 * k;

  const poly = (pts, fill, lw = 0.65) => {
    ctx.fillStyle = fill;
    ctx.strokeStyle = 'rgba(34, 26, 24, 0.44)';
    ctx.lineWidth = lw;
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };

  ctx.save();
  // Ground shadow diamond
  ctx.fillStyle = 'rgba(34, 42, 34, 0.24)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + 2 * k, 8.5 * k, 4.2 * k, 0, 0, Math.PI * 2);
  ctx.fill();

  // Faceted terracotta planter pot (lit left facet, shaded right facet, rim)
  poly([[sx - 6.2 * k, sy - 7.8 * k], [sx, sy - 5.4 * k], [sx, sy + 1.8 * k], [sx - 4.5 * k, sy - 0.6 * k]], '#d17852');
  poly([[sx, sy - 5.4 * k], [sx + 6.2 * k, sy - 7.8 * k], [sx + 4.5 * k, sy - 0.6 * k], [sx, sy + 1.8 * k]], '#a65738');
  poly([[sx, sy - 10.2 * k], [sx + 6.8 * k, sy - 7.8 * k], [sx, sy - 5.4 * k], [sx - 6.8 * k, sy - 7.8 * k]], '#5e3c28');

  // Sculpted faceted emerald rosebush crown (pyramid diamond facets!)
  const topY = sy - 23.5 * k;
  const midY = sy - 14.5 * k;
  const botY = sy - 7.6 * k;
  poly([[sx + sway, topY], [sx - 8.4 * k + sway * 0.4, midY], [sx + sway * 0.2, botY]], '#2f8248');
  poly([[sx + sway, topY], [sx + sway * 0.2, botY], [sx + 8.4 * k + sway * 0.4, midY]], '#1e5c33');
  poly([[sx + sway, topY], [sx - 4.4 * k + sway * 0.7, sy - 18.2 * k], [sx + sway * 0.5, sy - 13.8 * k]], '#47a35e');

  // 4 faceted origami crystal roses blooming right on the topiary!
  const blooms = [
    [-4.2, -14.8, 3.3, '#ff4d79', '#ffbdd0', '#a8183b'],
    [ 3.8, -14.0, 3.1, '#e0284d', '#ff94ad', '#8f112d'],
    [ 0.2, -20.5, 3.6, '#ff6b93', '#ffe0eb', '#b81d46'],
    [-0.4, -11.4, 2.9, '#fff0f4', '#ffffff', '#b8687d'],
  ];
  for (const [bx, by, br, mid, hi, dark] of blooms) {
    const rx = sx + bx * k + sway * (Math.abs(by) / 22);
    const ry = sy + by * k;
    const r = br * k;
    poly([[rx, ry - r], [rx + r * 0.9, ry - r * 0.25], [rx + r * 0.55, ry + r * 0.85], [rx - r * 0.55, ry + r * 0.85], [rx - r * 0.9, ry - r * 0.25]], mid, 0.55);
    ctx.fillStyle = hi;
    ctx.beginPath();
    ctx.moveTo(rx, ry - r);
    ctx.lineTo(rx, ry);
    ctx.lineTo(rx - r * 0.85, ry - r * 0.22);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.moveTo(rx, ry - r * 0.28);
    ctx.lineTo(rx + r * 0.34, ry + r * 0.08);
    ctx.lineTo(rx, ry + r * 0.38);
    ctx.lineTo(rx - r * 0.34, ry + r * 0.08);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

const scatterCache = new WeakMap();

function getKiteFieldAnchors(parcel) {
  let cache = scatterCache.get(parcel);
  if (!cache) {
    cache = {};
    scatterCache.set(parcel, cache);
  }
  if (cache.kiteAnchors) return cache.kiteAnchors;

  // Prefer a bright, unobstructed central-upper meadow clearing well away from the bottom-right Almanac drawer!
  const rng = createRng(`${parcel.seed}:kite-meadow-spot`);
  const blockers = [];
  for (const obj of parcel.objects) {
    if (obj.assetId === 'wildflowers') continue;
    const r =
      obj.assetId.startsWith('cottage') || obj.assetId.startsWith('barn') || obj.assetId.startsWith('watermill')
        ? 5.8
        : obj.assetId.startsWith('greenhouse')
        ? 4.8
        : obj.assetId.startsWith('tree_')
        ? 2.8
        : obj.assetId.startsWith('bed_') || obj.assetId.startsWith('patch_') || obj.assetId.startsWith('trellis_')
        ? 3.2
        : 2.0;
    blockers.push([obj.position[0], obj.position[1], r]);
  }
  for (const area of parcel.farmAreas || []) {
    blockers.push([area.center[0], area.center[1], Math.max(area.w, area.d) * 0.56]);
  }

  let makerPos = null;
  for (let attempt = 0; attempt < 120; attempt++) {
    const x = rng.range(-18, 12);
    const y = attempt < 80 ? rng.range(-10, 4) : rng.range(-12, 8);
    if (isPointInWater(parcel.creek, [x, y], 2.5)) continue;
    let clear = true;
    for (const [bx, by, br] of blockers) {
      if (Math.hypot(x - bx, y - by) < br) {
        clear = false;
        break;
      }
    }
    if (clear) {
      makerPos = [x, y];
      break;
    }
  }
  if (!makerPos) {
    makerPos = findDryMeadowClearing(parcel, 'kite_field', parcel.mirrored ? 1 : -1);
  }

  const tryOffset = (dx, dy) => {
    const pt = [makerPos[0] + dx, makerPos[1] + dy];
    if (!isPointInWater(parcel.creek, pt, 1.3)) return pt;
    const alt = [makerPos[0] - dx, makerPos[1] - dy];
    return !isPointInWater(parcel.creek, alt, 1.3) ? alt : [makerPos[0] + 0.8, makerPos[1] + 0.6];
  };
  const stakeA = tryOffset(-2.2, 1.15);
  const stakeB = tryOffset(2.15, 1.05);
  cache.kiteAnchors = { makerPos, stakes: [stakeA, stakeB] };
  return cache.kiteAnchors;
}

function getMeadowScatterSpots(parcel, tag, count, minSpacing = 1.35) {
  let cache = scatterCache.get(parcel);
  if (!cache) {
    cache = {};
    scatterCache.set(parcel, cache);
  }
  if (cache[tag]) return cache[tag];

  const rng = createRng(`${parcel.seed}:scatter:${tag}`);
  const b = parcel.bounds;
  const blockers = [];
  for (const obj of parcel.objects) {
    if (obj.assetId === 'wildflowers' || obj.assetId === 'reeds_cluster') continue;
    const r =
      obj.assetId.startsWith('cottage') || obj.assetId.startsWith('barn') || obj.assetId.startsWith('watermill')
        ? 4.2
        : obj.assetId.startsWith('greenhouse')
        ? 3.6
        : obj.assetId.startsWith('bed_') || obj.assetId.startsWith('patch_') || obj.assetId.startsWith('trellis_')
        ? 2.0
        : obj.assetId.startsWith('tree_')
        ? 0.95
        : 0.9;
    blockers.push([obj.position[0], obj.position[1], r]);
  }

  const spots = [];
  let attempts = 0;
  while (spots.length < count && attempts < count * 16) {
    attempts++;
    const x = rng.range(b.minX + 1.2, b.maxX - 1.2);
    const y = rng.range(b.minY + 1.1, b.maxY - 1.1);
    if (isPointInWater(parcel.creek, [x, y], 1.05)) continue;
    let blocked = false;
    for (const [bx, by, br] of blockers) {
      if (Math.hypot(x - bx, y - by) < br) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    let crowded = false;
    for (const sp of spots) {
      if (Math.hypot(x - sp.x, y - sp.y) < minSpacing) {
        crowded = true;
        break;
      }
    }
    if (crowded) continue;
    spots.push({
      x,
      y,
      variant: rng.int(0, 3),
      scale: rng.range(0.86, 1.32),
      rot: rng.range(-0.6, 0.6),
    });
  }
  cache[tag] = spots;
  return spots;
}

/**
 * Ground-level Event Botanical Carpet (rendered cleanly on the grass before shadows & depth-sorted actors!):
 *  - Sweetheart Rose Day: Lush crimson, rose-pink & ivory storybook roses blooming all over the meadow grass!
 *  - Blossom Lantern Festival: Delicate sakura & apple blossoms + fallen pink-white petals blanketing the grass!
 */
export function renderEventGroundScatter(ctx, parcel, activeEvent, vp, pal, lowPoly3D = false) {
  if (!activeEvent || !parcel) return;
  const id = activeEvent.id;
  if (id !== 'sweetheart_day' && id !== 'blossom_festival') return;

  const { canvasW: cssW, canvasH: cssH } = vp;
  const margin = Math.max(48, vp.scale * 2.5);
  const k = Math.max(0.75, vp.scale / 19);

  ctx.save();
  if (id === 'sweetheart_day') {
    const spots = getMeadowScatterSpots(parcel, 'roses', 175, 1.35);
    const roseCols = [
      ['#8f112d', '#e0284d', '#ff94ad'], // deep crimson
      ['#ab1d42', '#ff4778', '#ffbdd0'], // velvet rose
      ['#c43c64', '#ff7aa2', '#ffe0eb'], // blush pink
      ['#a3596d', '#fff0f4', '#ffffff'], // cream rose
    ];
    for (const sp of spots) {
      const [sx, sy] = vp.projectGround([sp.x, sp.y]);
      if (sx < -margin || sx > cssW + margin || sy < -margin || sy > cssH + margin) continue;
      const r = 3.7 * k * sp.scale;
      const [dark, mid, hi] = roseCols[sp.variant % roseCols.length];

      if (lowPoly3D) {
        // Faceted Low-Poly 3D Origami Meadow Roses — delicate Artazen Edged hairlines matching the low-poly world!
        const leafLit = pal.snowy ? '#42805d' : '#2f7f45';
        const leafDk = pal.snowy ? '#2a573e' : '#1b542d';
        const edgeHairline = Math.min(0.75, 0.5 + k * 0.08);
        ctx.strokeStyle = 'rgba(28, 34, 28, 0.38)';
        ctx.lineWidth = edgeHairline;
        // Angular emerald diamond leaves splayed beneath the blooms
        ctx.fillStyle = leafLit;
        ctx.beginPath();
        ctx.moveTo(sx - r * 0.25, sy + r * 0.35);
        ctx.lineTo(sx - r * 1.45, sy + r * 0.05);
        ctx.lineTo(sx - r * 2.05, sy + r * 0.55);
        ctx.lineTo(sx - r * 0.95, sy + r * 0.85);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = leafDk;
        ctx.beginPath();
        ctx.moveTo(sx + r * 0.25, sy + r * 0.35);
        ctx.lineTo(sx + r * 1.45, sy + r * 0.05);
        ctx.lineTo(sx + r * 2.05, sy + r * 0.55);
        ctx.lineTo(sx + r * 0.95, sy + r * 0.85);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        const drawLowPolyRoseGem = (rx, ry, rad) => {
          // Delicate upright emerald stem stub giving crisp 3D lift off the meadow!
          ctx.strokeStyle = leafDk;
          ctx.lineWidth = Math.min(1.1, 0.72 + k * 0.1);
          ctx.beginPath();
          ctx.moveTo(rx, ry + rad * 0.72);
          ctx.lineTo(rx, ry + rad * 1.25);
          ctx.stroke();

          // Outer faceted hexagonal origami rose bloom
          const pts = [];
          for (let a = 0; a < 6; a++) {
            const ang = -Math.PI * 0.5 + (a * Math.PI) / 3;
            pts.push([rx + Math.cos(ang) * rad, ry + Math.sin(ang) * rad * 0.92]);
          }
          ctx.fillStyle = mid;
          ctx.beginPath();
          pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
          ctx.closePath();
          ctx.fill();

          // Sunlit upper-left facet triangle
          ctx.fillStyle = hi;
          ctx.beginPath();
          ctx.moveTo(rx, ry);
          ctx.lineTo(pts[4][0], pts[4][1]);
          ctx.lineTo(pts[5][0], pts[5][1]);
          ctx.lineTo(pts[0][0], pts[0][1]);
          ctx.closePath();
          ctx.fill();

          // Shaded lower-right facet triangle
          ctx.fillStyle = dark;
          ctx.globalAlpha = 0.26;
          ctx.beginPath();
          ctx.moveTo(rx, ry);
          ctx.lineTo(pts[1][0], pts[1][1]);
          ctx.lineTo(pts[2][0], pts[2][1]);
          ctx.lineTo(pts[3][0], pts[3][1]);
          ctx.closePath();
          ctx.fill();
          ctx.globalAlpha = 1;

          // Delicate Artazen Edged outer hairline + crisp inner diamond bud
          ctx.strokeStyle = 'rgba(42, 18, 26, 0.42)';
          ctx.lineWidth = edgeHairline;
          ctx.beginPath();
          pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
          ctx.closePath();
          ctx.stroke();

          ctx.fillStyle = dark;
          ctx.beginPath();
          ctx.moveTo(rx, ry - rad * 0.30);
          ctx.lineTo(rx + rad * 0.30, ry);
          ctx.lineTo(rx, ry + rad * 0.30);
          ctx.lineTo(rx - rad * 0.30, ry);
          ctx.closePath();
          ctx.fill();
        };

        drawLowPolyRoseGem(sx, sy - r * 0.52, r * 1.05);
        drawLowPolyRoseGem(sx + r * 1.12, sy + r * 0.08, r * 0.74);
        if (sp.variant === 0 || sp.variant === 1) {
          drawLowPolyRoseGem(sx - r * 0.98, sy + r * 0.14, r * 0.66);
        }
        continue;
      }

      // Lush emerald rose leaf cluster tucked beneath blooms
      ctx.fillStyle = pal.snowy ? '#356b4c' : '#226336';
      ctx.beginPath();
      ctx.ellipse(sx - r * 1.05, sy + r * 0.36, r * 0.92, r * 0.45, -0.35, 0, Math.PI * 2);
      ctx.ellipse(sx + r * 1.05, sy + r * 0.36, r * 0.92, r * 0.45, 0.35, 0, Math.PI * 2);
      ctx.fill();

      const drawRoseHead = (rx, ry, rad) => {
        ctx.fillStyle = mid;
        ctx.strokeStyle = dark;
        ctx.lineWidth = Math.max(0.75, 0.85 * k);
        ctx.beginPath();
        ctx.arc(rx, ry, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = hi;
        ctx.lineWidth = Math.max(0.7, 0.8 * k);
        ctx.beginPath();
        ctx.arc(rx - rad * 0.14, ry - rad * 0.14, rad * 0.56, 0.4, Math.PI * 1.65);
        ctx.stroke();
        ctx.fillStyle = dark;
        ctx.beginPath();
        ctx.arc(rx, ry, rad * 0.24, 0, Math.PI * 2);
        ctx.fill();
      };

      drawRoseHead(sx, sy - r * 0.12, r);
      drawRoseHead(sx + r * 1.08, sy + r * 0.42, r * 0.72);
      if (sp.variant === 0 || sp.variant === 1) {
        drawRoseHead(sx - r * 0.96, sy + r * 0.48, r * 0.62);
      }
    }
  } else if (id === 'blossom_festival') {
    const spots = getMeadowScatterSpots(parcel, 'blossoms', 220, 1.2);
    const petalCols = ['#ffbfd4', '#ff9ec0', '#fff2f7', '#ff85b3'];
    for (const sp of spots) {
      const [sx, sy] = vp.projectGround([sp.x, sp.y]);
      if (sx < -margin || sx > cssW + margin || sy < -margin || sy > cssH + margin) continue;
      const r = 3.2 * k * sp.scale;
      const col = petalCols[sp.variant % petalCols.length];

      if (lowPoly3D) {
        // Faceted 5-point origami sakura blossom + diamond drifted petals!
        ctx.fillStyle = col;
        ctx.strokeStyle = 'rgba(110, 40, 66, 0.38)';
        ctx.lineWidth = Math.min(0.7, 0.48 + k * 0.06);
        ctx.beginPath();
        for (let p = 0; p < 10; p++) {
          const ang = sp.rot + (p * Math.PI) / 5;
          const rr = p % 2 === 0 ? r * 1.35 : r * 0.48;
          const px = sx + Math.cos(ang) * rr;
          const py = sy + Math.sin(ang) * rr * 0.72;
          p === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffd95e';
        ctx.beginPath();
        ctx.moveTo(sx, sy - r * 0.38);
        ctx.lineTo(sx + r * 0.38, sy);
        ctx.lineTo(sx, sy + r * 0.38);
        ctx.lineTo(sx - r * 0.38, sy);
        ctx.closePath();
        ctx.fill();

        for (let d = 0; d < 3; d++) {
          const da = sp.rot + d * 2.1 + 0.7;
          const dist = (5.2 + d * 2.5) * k * sp.scale;
          const px = sx + Math.cos(da) * dist;
          const py = sy + Math.sin(da) * dist * 0.62;
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(da);
          ctx.fillStyle = petalCols[(sp.variant + d + 1) % petalCols.length];
          ctx.beginPath();
          ctx.moveTo(-r * 0.75, 0);
          ctx.lineTo(0, -r * 0.42);
          ctx.lineTo(r * 0.75, 0);
          ctx.lineTo(0, r * 0.42);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        continue;
      }

      // Full delicate 5-petal cherry blossom resting on the meadow grass!
      ctx.fillStyle = col;
      ctx.strokeStyle = 'rgba(130, 50, 78, 0.56)';
      ctx.lineWidth = Math.max(0.6, 0.72 * k);
      for (let p = 0; p < 5; p++) {
        const ang = sp.rot + (p * Math.PI * 2) / 5;
        ctx.beginPath();
        ctx.ellipse(
          sx + Math.cos(ang) * r * 0.74,
          sy + Math.sin(ang) * r * 0.50,
          r * 0.66,
          r * 0.45,
          ang,
          0,
          Math.PI * 2
        );
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = '#ffd95e';
      ctx.beginPath();
      ctx.arc(sx, sy, r * 0.36, 0, Math.PI * 2);
      ctx.fill();

      // 3 companion fallen loose cherry petals drifted nearby in the grass!
      for (let d = 0; d < 3; d++) {
        const da = sp.rot + d * 2.1 + 0.7;
        const dist = (5.2 + d * 2.5) * k * sp.scale;
        const px = sx + Math.cos(da) * dist;
        const py = sy + Math.sin(da) * dist * 0.62;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(da);
        ctx.fillStyle = petalCols[(sp.variant + d + 1) % petalCols.length];
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 0.68, r * 0.38, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }
  ctx.restore();
}

// ==================== MAIN EVENT DRAWABLES & ATMOSPHERE ENTRYPOINTS ====================

/**
 * Collects depth-sorted 3D event guests, rare animals, holiday props & warm light points
 * to merge seamlessly into the farm's camera-depth-sorted render pass.
 */
export function collectEventDrawables(parcel, activeEvent, vp, pal, timeSec, night, lowPoly3D = false) {
  if (!activeEvent || !parcel) return { drawables: [], lights: [] };
  const id = activeEvent.id;
  const drawables = [];
  const lights = [];

  const cottage = parcel.objects.find((o) => o.id === 'cottage_main');
  const bridgeMidPt = [
    lerp(parcel.bridge.landingWest[0], parcel.bridge.landingEast[0], 0.5),
    lerp(parcel.bridge.landingWest[1], parcel.bridge.landingEast[1], 0.5),
  ];
  const bridgeMidDepth = cameraDepth([bridgeMidPt[0], bridgeMidPt[1], 0]);

  const pushVisitor = (st, drawFn, addLight = false) => {
    const [sx, sy] = vp.project(st.pos);
    const depth = st.isBridge
      ? bridgeMidDepth + 0.50 + Math.max(-0.34, Math.min(0.34, (cameraDepth([st.pos[0], st.pos[1], (st.pos[2] || 0) + 0.4]) - bridgeMidDepth) * 0.12))
      : cameraDepth([st.pos[0], st.pos[1], st.pos[2]]);
    drawables.push({
      kind: 'event',
      depth,
      draw: (ctx) => drawFn(ctx, sx, sy, st),
    });
    if (addLight) lights.push([sx + st.facing * vp.scale * 0.32, sy - vp.scale * 0.55]);
  };

  if (id === 'new_years_dawn') {
    const ringer = evaluateVisitorAlongRoad(parcel, timeSec, { speed: 0.94, phase: 0.24 });
    const nLight = night ? 'moonlit' : 'day';
    pushVisitor(
      ringer,
      (ctx, sx, sy, st) =>
        lowPoly3D
          ? drawLowPolyBellRinger(ctx, sx, sy, vp.scale, pal, st, { lighting: nLight, timeSec })
          : drawBellRinger(ctx, sx, sy, vp.scale, pal, { ...st, timeSec }),
      true
    );
    if (cottage) {
      drawables.push({
        kind: 'event',
        depth: cameraDepth([cottage.position[0], cottage.position[1], 0]) + 1.8,
        draw: (ctx) => drawCottageHolidayLights(ctx, cottage, vp, pal, timeSec, 'summer', lowPoly3D),
      });
      const [lx, ly] = vp.project([cottage.position[0], cottage.position[1], 2.2]);
      lights.push([lx, ly]);
    }
  } else if (id === 'sweetheart_day') {
    if (cottage) {
      drawables.push({
        kind: 'event',
        depth: cameraDepth([cottage.position[0], cottage.position[1], 0]) + 1.8,
        draw: (ctx) => drawCottageHolidayLights(ctx, cottage, vp, pal, timeSec, 'sweetheart', lowPoly3D),
      });
      const [lx, ly] = vp.project([cottage.position[0], cottage.position[1], 2.2]);
      lights.push([lx, ly]);
      if (lowPoly3D) {
        // Twin sculpted Low-Poly 3D blooming rose topiary planters flanking the cottage front stoop!
        const h = cottage.heading || 0;
        [
          localToWorld2D(cottage.position, h, [-2.18, 3.42]),
          localToWorld2D(cottage.position, h, [2.18, 3.42]),
        ].forEach((pt, idx) => {
          const [px, py] = vp.projectGround(pt);
          drawables.push({
            kind: 'event',
            depth: cameraDepth([pt[0], pt[1], 0]),
            draw: (ctx) => drawLowPolyRosePlanter(ctx, px, py, vp.scale, pal, timeSec, idx * 1.9),
          });
        });
      }
    }
  } else if (id === 'kite_day') {
    const { makerPos, stakes } = getKiteFieldAnchors(parcel);
    const [mx, my] = vp.projectGround(makerPos);
    const kLight = night ? 'moonlit' : 'day';
    drawables.push({
      kind: 'event',
      depth: cameraDepth([makerPos[0], makerPos[1], 0]),
      draw: (ctx) =>
        lowPoly3D
          ? drawLowPolyKiteMaker(ctx, mx, my, vp.scale, pal, { facing: 1, walking: false, screenHeading: 0 }, { lighting: kLight, timeSec })
          : drawKiteMaker(ctx, mx, my, vp.scale, pal, { facing: 1, walking: false, timeSec }),
    });
    for (const stPos of stakes) {
      const [sx, sy] = vp.projectGround(stPos);
      drawables.push({
        kind: 'event',
        depth: cameraDepth([stPos[0], stPos[1], 0]),
        draw: (ctx) =>
          lowPoly3D ? drawLowPolyKiteStake(ctx, sx, sy, vp.scale, pal, kLight) : drawKiteStake(ctx, sx, sy, vp.scale, pal),
      });
    }
  } else if (id === 'maypole_day') {
    const polePos = findDryMeadowClearing(parcel, 'maypole', parcel.mirrored ? -1 : 1);
    const [mx, my] = vp.projectGround(polePos);
    drawables.push({
      kind: 'event',
      depth: cameraDepth([polePos[0], polePos[1], 0]),
      draw: (ctx) =>
        lowPoly3D
          ? drawLowPolyMaypole(ctx, mx, my, vp.scale, pal, timeSec, night ? 'moonlit' : 'day')
          : drawMaypole(ctx, mx, my, vp.scale, pal, timeSec),
    });
    const bard = evaluateVisitorAlongRoad(parcel, timeSec, { speed: 0.94, phase: 0.31 });
    pushVisitor(bard, (ctx, sx, sy, st) =>
      drawLowPolyLuteBard(ctx, sx, sy, vp.scale, pal, st, { lighting: night ? 'moonlit' : 'day', timeSec })
    );
  } else if (id === 'traveling_merchant') {
    const peddler = evaluateVisitorAlongRoad(parcel, timeSec, { speed: 1.0, phase: 0.16 });
    const pony = evaluateVisitorAlongRoad(parcel, timeSec, { speed: 1.0, phase: 0.16, trailBehind: 1.65 });
    const mLight = night ? 'moonlit' : 'day';
    pushVisitor(
      peddler,
      (ctx, sx, sy, st) =>
        lowPoly3D
          ? drawLowPolyTravelingPeddler(ctx, sx, sy, vp.scale, pal, { ...st, night }, { lighting: mLight, timeSec })
          : drawTravelingPeddler(ctx, sx, sy, vp.scale, pal, { ...st, night }),
      night
    );
    pushVisitor(pony, (ctx, sx, sy, st) =>
      lowPoly3D
        ? drawLowPolyPackPony(ctx, sx, sy, vp.scale, pal, { ...st, night }, { lighting: mLight, timeSec })
        : drawPackPony(ctx, sx, sy, vp.scale, pal, { ...st, night })
    );
  } else if (id === 'village_postman') {
    const post = evaluateVisitorAlongRoad(parcel, timeSec, { speed: 1.18, phase: 0.18 });
    pushVisitor(post, (ctx, sx, sy, st) =>
      lowPoly3D
        ? drawLowPolyVillagePostman(ctx, sx, sy, vp.scale, pal, st, { lighting: night ? 'moonlit' : 'day', timeSec })
        : drawVillagePostman(ctx, sx, sy, vp.scale, pal, st)
    );
  } else if (id === 'meadow_painter') {
    const paintPos = findDryMeadowClearing(parcel, 'painter', parcel.mirrored ? 1 : -1);
    const [px, py] = vp.projectGround(paintPos);
    drawables.push({
      kind: 'event',
      depth: cameraDepth([paintPos[0], paintPos[1], 0]),
      draw: (ctx) =>
        lowPoly3D
          ? drawLowPolyMeadowPainter(ctx, px, py, vp.scale, pal, timeSec, night ? 'moonlit' : 'day')
          : drawMeadowPainterAndEasel(ctx, px, py, vp.scale, pal, timeSec),
    });
  } else if (id === 'woodland_herbalist') {
    const herb = evaluateVisitorAlongRoad(parcel, timeSec, { speed: 0.90, phase: 0.27 });
    pushVisitor(herb, (ctx, sx, sy, st) =>
      lowPoly3D
        ? drawLowPolyWoodlandHerbalist(ctx, sx, sy, vp.scale, pal, {
            ...st,
            lighting: night ? 'moonlit' : 'day',
            timeSec,
          })
        : drawWoodlandHerbalist(ctx, sx, sy, vp.scale, pal, st)
    );
  } else if (id === 'blossom_festival') {
    const bLight = night ? 'moonlit' : 'day';
    const bard = evaluateVisitorAlongRoad(parcel, timeSec, { speed: 0.92, phase: 0.28 });
    pushVisitor(
      bard,
      (ctx, sx, sy, st) => drawLowPolyLuteBard(ctx, sx, sy, vp.scale, pal, st, { lighting: bLight, timeSec }),
      night
    );
    // Glowing Low-Poly 3D Blossom Festival garden lanterns flanking cottage stoop!
    if (cottage) {
      const h = cottage.heading || 0;
      [localToWorld2D(cottage.position, h, [-2.25, 3.0]), localToWorld2D(cottage.position, h, [2.25, 3.0])].forEach(
        (pt, idx) => {
          if (isPointInWater(parcel.creek, pt, 0.8)) return;
          const [lx, ly] = vp.projectGround(pt);
          drawables.push({
            kind: 'event',
            depth: cameraDepth([pt[0], pt[1], 0]),
            draw: (ctx) =>
              drawLowPolyFestivalLantern(ctx, lx, ly, vp.scale, pal, {
                timeSec,
                phase: idx * 2.1,
                lighting: bLight,
                color: idx === 0 ? [255, 166, 198] : [255, 214, 134],
              }),
          });
          lights.push([lx, ly - vp.scale * 0.9]);
        }
      );
    }
  } else if (id === 'harvest_moon') {
    const hLight = night ? 'moonlit' : 'day';
    const baker = evaluateVisitorAlongRoad(parcel, timeSec, { speed: 0.96, phase: 0.22 });
    pushVisitor(
      baker,
      (ctx, sx, sy, st) => drawLowPolyPieBaker(ctx, sx, sy, vp.scale, pal, st, { lighting: hLight, timeSec }),
      true
    );
    // Crackling Low-Poly 3D Harvest Moon Bonfire in the sunny meadow clearing!
    const firePos = findDryMeadowClearing(parcel, 'bonfire', parcel.mirrored ? 1 : -1);
    const [bfx, bfy] = vp.projectGround(firePos);
    drawables.push({
      kind: 'event',
      depth: cameraDepth([firePos[0], firePos[1], 0]),
      draw: (ctx) => drawLowPolyBonfire(ctx, bfx, bfy, vp.scale, pal, timeSec, hLight),
    });
    lights.push([bfx, bfy - vp.scale * 0.45]);
    // A whole patch of Low-Poly 3D Patchwork Scarecrows dotted across the fair meadow!
    const scareSpecs = [
      { tag: 'scarecrow', side: parcel.mirrored ? -1 : 1, yaw: 0.22 },
      { tag: 'scarecrow_b', side: parcel.mirrored ? 1 : -1, yaw: -0.35 },
      { tag: 'scarecrow_c', side: parcel.mirrored ? -1 : 1, yaw: 0.55 },
    ];
    for (const spec of scareSpecs) {
      const scarePos = findDryMeadowClearing(parcel, spec.tag, spec.side);
      if (!scarePos) continue;
      // Keep secondary scarecrows from stacking right on top of the bonfire clearing
      if (Math.hypot(scarePos[0] - firePos[0], scarePos[1] - firePos[1]) < 4.2) continue;
      const [scx, scy] = vp.projectGround(scarePos);
      drawables.push({
        kind: 'event',
        depth: cameraDepth([scarePos[0], scarePos[1], 0]),
        draw: (ctx) =>
          lowPoly3D
            ? drawLowPolyScarecrow(ctx, scx, scy, vp.scale, pal, timeSec, hLight, spec.yaw)
            : drawScarecrow(ctx, scx, scy, vp.scale, pal, timeSec),
      });
    }
    // Extra fair picnic blankets scattered in the meadow (villagers fill more live ones via Fair Day boost!)
    if (lowPoly3D) {
      for (const [tag, side] of [
        ['fair_picnic_a', parcel.mirrored ? 1 : -1],
        ['fair_picnic_b', parcel.mirrored ? -1 : 1],
      ]) {
        const picPos = findDryMeadowClearing(parcel, tag, side);
        if (!picPos) continue;
        if (Math.hypot(picPos[0] - firePos[0], picPos[1] - firePos[1]) < 5.0) continue;
        const [px, py] = vp.projectGround(picPos);
        drawables.push({
          kind: 'event',
          depth: cameraDepth([picPos[0], picPos[1], 0]) - 0.4,
          draw: (ctx) => drawLowPolyPicnicBlanket(ctx, px, py, vp.scale * 0.92, pal, { lighting: hLight }),
        });
      }
    }
    // Warm Low-Poly 3D Cider Stand — townsfolk sip cider here, get happy, and head off to dance!
    const ciderPos = getActiveCiderStandPos(parcel, { id: 'harvest_moon' });
    if (ciderPos && lowPoly3D) {
      const [cx, cy] = vp.projectGround(ciderPos);
      const standYaw = parcel.farmstand?.position
        ? (() => {
            const dx = parcel.farmstand.position[0] - ciderPos[0];
            const dy = parcel.farmstand.position[1] - ciderPos[1];
            return -worldDirToScreen(dx, dy).screenHeading;
          })()
        : 0.15;
      drawables.push({
        kind: 'event',
        depth: cameraDepth([ciderPos[0], ciderPos[1], 0]),
        draw: (ctx) => drawLowPolyCiderStand(ctx, cx, cy, vp.scale, pal, timeSec, hLight, standYaw),
      });
    }
    // Glowing carved jack-o'-lanterns flanking cottage stoop (facing OUTWARD toward the front path!)
    if (cottage) {
      const h = cottage.heading || 0;
      const outDir = worldDirToScreen(-Math.sin(h), Math.cos(h));
      const stoopYaw = -outDir.screenHeading;
      [localToWorld2D(cottage.position, h, [-2.22, 3.44]), localToWorld2D(cottage.position, h, [2.22, 3.44])].forEach(
        (pt, idx) => {
          const [px, py] = vp.projectGround(pt);
          const yaw = stoopYaw + (idx === 0 ? -0.14 : 0.14);
          drawables.push({
            kind: 'event',
            depth: cameraDepth([pt[0], pt[1], 0]),
            draw: (ctx) => drawLowPolyJackOLantern(ctx, px, py, vp.scale, pal, timeSec, idx * 1.7, night ? 'moonlit' : 'day', yaw),
          });
          lights.push([px, py - vp.scale * 0.16]);
        }
      );
    }
  } else if (id === 'halloween') {
    const hLight = night ? 'moonlit' : 'day';
    // Glowing Low-Poly 3D carved jack-o'-lanterns flanking cottage stoop & bridge landings (facing OUTWARD!)
    const pumpkinEntries = [];
    if (cottage) {
      const h = cottage.heading || 0;
      const outDir = worldDirToScreen(-Math.sin(h), Math.cos(h));
      const stoopYaw = -outDir.screenHeading;
      pumpkinEntries.push({ pt: localToWorld2D(cottage.position, h, [-2.22, 3.44]), yaw: stoopYaw - 0.14 });
      pumpkinEntries.push({ pt: localToWorld2D(cottage.position, h, [2.22, 3.44]), yaw: stoopYaw + 0.14 });
      drawables.push({
        kind: 'event',
        depth: cameraDepth([cottage.position[0], cottage.position[1], 0]) + 1.8,
        draw: (ctx) => drawCottageHolidayLights(ctx, cottage, vp, pal, timeSec, 'halloween', true),
      });
      const [lx, ly] = vp.project([cottage.position[0], cottage.position[1], 2.2]);
      lights.push([lx, ly]);
    }
    if (parcel.bridge) {
      pumpkinEntries.push({ pt: [parcel.bridge.landingWest[0], parcel.bridge.landingWest[1] + 1.5], yaw: -Math.PI * 0.5 - 0.16 });
      pumpkinEntries.push({ pt: [parcel.bridge.landingEast[0], parcel.bridge.landingEast[1] + 1.5], yaw: -Math.PI * 0.5 + 0.16 });
    }
    pumpkinEntries.forEach(({ pt, yaw }, idx) => {
      const [px, py] = vp.projectGround(pt);
      drawables.push({
        kind: 'event',
        depth: cameraDepth([pt[0], pt[1], 0]),
        draw: (ctx) => drawLowPolyJackOLantern(ctx, px, py, vp.scale, pal, timeSec, idx * 1.7, hLight, yaw),
      });
      lights.push([px, py - vp.scale * 0.16]);
    });
    // 2 Shy Bobbing Low-Poly 3D Bedsheet Ghosts peeking playfully across the meadow!
    const ghostA = findDryMeadowClearing(parcel, 'ghost_a', parcel.mirrored ? -1 : 1);
    const ghostB = findDryMeadowClearing(parcel, 'ghost_b', parcel.mirrored ? 1 : -1);
    [ghostA, ghostB].forEach((gp, idx) => {
      const [gx, gy] = vp.projectGround(gp);
      drawables.push({
        kind: 'event',
        depth: cameraDepth([gp[0], gp[1], 0]),
        draw: (ctx) => drawLowPolyGhost(ctx, gx, gy, vp.scale, pal, timeSec, idx * 2.5, hLight),
      });
      lights.push([gx, gy - vp.scale * 0.45]);
    });
    // Unified ONE-WITCH Halloween Visit (ground-layer Y-sorted parked broom & on-foot Witch!):
    const witchVisit = evaluateHalloweenWitchVisit(parcel, timeSec);
    if (witchVisit.broomActive && witchVisit.broom.wz < 1.2) {
      const br = witchVisit.broom;
      const [bx, by] = vp.project([br.wx, br.wy, br.wz]);
      drawables.push({
        kind: 'event',
        depth: cameraDepth([br.wx, br.wy, 0]),
        draw: (ctx) =>
          drawLowPolySkyWitch(ctx, bx, by, vp.scale, pal, timeSec, hLight, br.dir, {
            witchSeated: br.witchSeated,
            parked: br.parked,
            pitch: br.pitch,
          }),
      });
      if (night && br.witchSeated) lights.push([bx, by - vp.scale * 0.45]);
    }
    if (witchVisit.witchOnFoot && witchVisit.witch) {
      pushVisitor(
        witchVisit.witch,
        (ctx, sx, sy, st) =>
          drawLowPolyHalloweenVisitor(ctx, sx, sy, vp.scale, pal, 'witch', st, {
            lighting: hLight,
            timeSec,
          }),
        night
      );
    }
    // Roaming Low-Poly 3D Halloween Troupe: Zombies & Skeletons!
    const roamers = evaluateHalloweenRoamers(parcel, timeSec);
    for (const r of roamers) {
      pushVisitor(
        r,
        (ctx, sx, sy, st) =>
          drawLowPolyHalloweenVisitor(ctx, sx, sy, vp.scale, pal, st.kind, st, {
            lighting: hLight,
            timeSec,
          }),
        false
      );
    }
  } else if (id === 'harvest_supper') {
    const hLight = night ? 'moonlit' : 'day';
    const baker = evaluateVisitorAlongRoad(parcel, timeSec, { speed: 0.90, phase: 0.30 });
    pushVisitor(
      baker,
      (ctx, sx, sy, st) =>
        drawLowPolyPieBaker(ctx, sx, sy, vp.scale, pal, st, { lighting: hLight, timeSec }),
      true
    );
    // Cozy crackling Low-Poly 3D Harvest Supper Campfire in a dry meadow clearing!
    const firePos = findDryMeadowClearing(parcel, 'bonfire', parcel.mirrored ? 1 : -1);
    const [bfx, bfy] = vp.projectGround(firePos);
    drawables.push({
      kind: 'event',
      depth: cameraDepth([firePos[0], firePos[1], 0]),
      draw: (ctx) => drawLowPolyBonfire(ctx, bfx, bfy, vp.scale, pal, timeSec, hLight),
    });
    lights.push([bfx, bfy - vp.scale * 0.45]);
    if (cottage) {
      const h = cottage.heading || 0;
      const tblPos = localToWorld2D(cottage.position, h, [2.35, 3.25]);
      if (!isPointInWater(parcel.creek, tblPos, 0.9)) {
        const [tx, ty] = vp.projectGround(tblPos);
        drawables.push({
          kind: 'event',
          depth: cameraDepth([tblPos[0], tblPos[1], 0]),
          draw: (ctx) =>
            lowPoly3D
              ? drawLowPolyHarvestFeastTable(ctx, tx, ty, vp.scale, pal, timeSec, hLight)
              : drawHarvestFeastTable(ctx, tx, ty, vp.scale, pal, timeSec),
        });
        lights.push([tx, ty - vp.scale * 0.55]);
      }
      drawables.push({
        kind: 'event',
        depth: cameraDepth([cottage.position[0], cottage.position[1], 0]) + 1.8,
        draw: (ctx) => drawCottageHolidayLights(ctx, cottage, vp, pal, timeSec, 'summer', lowPoly3D),
      });
    }
  } else if (id === 'christmas') {
    const xLight = night ? 'moonlit' : 'day';
    if (cottage) {
      const h = cottage.heading || 0;
      const treePos = localToWorld2D(cottage.position, h, [-2.55, 3.15]);
      if (!isPointInWater(parcel.creek, treePos, 0.9)) {
        const [tx, ty] = vp.projectGround(treePos);
        drawables.push({
          kind: 'event',
          depth: cameraDepth([treePos[0], treePos[1], 0]),
          draw: (ctx) => drawLowPolyHolidayTree(ctx, tx, ty, vp.scale, pal, timeSec, xLight),
        });
        lights.push([tx, ty - vp.scale * 1.1]);
      }
      const snowPos = localToWorld2D(cottage.position, h, [2.78, 3.72]);
      if (!isPointInWater(parcel.creek, snowPos, 0.9)) {
        const [sx, sy] = vp.projectGround(snowPos);
        drawables.push({
          kind: 'event',
          depth: cameraDepth([snowPos[0], snowPos[1], 0]),
          draw: (ctx) => drawLowPolySnowman(ctx, sx, sy, vp.scale, pal, xLight),
        });
      }
      drawables.push({
        kind: 'event',
        depth: cameraDepth([cottage.position[0], cottage.position[1], 0]) + 1.8,
        draw: (ctx) => drawCottageHolidayLights(ctx, cottage, vp, pal, timeSec, 'winter', true),
      });
      const [lx, ly] = vp.project([cottage.position[0], cottage.position[1], 2.2]);
      lights.push([lx, ly]);
    }

    // Festive twinkling Christmas lights on landscape trees across the farm!
    const lightRng = createRng(`${parcel.seed}:xmas-tree-lights`);
    for (const obj of parcel.objects || []) {
      if (
        obj.assetId !== 'tree_pine' &&
        obj.assetId !== 'tree_oak' &&
        obj.assetId !== 'tree_willow' &&
        obj.assetId !== 'tree_apple'
      ) {
        continue;
      }
      const prob = obj.assetId === 'tree_pine' ? 0.65 : 0.44;
      if (!lightRng.chance(prob)) continue;
      const [tx, ty] = vp.projectGround(obj.position);
      drawables.push({
        kind: 'event',
        depth: cameraDepth([obj.position[0], obj.position[1], 0]) + 0.08,
        draw: (ctx) => drawLowPolyTreeHolidayLights(ctx, tx, ty, vp.scale, pal, obj, timeSec, night),
      });
      lights.push([tx, ty - vp.scale * 1.35 * (obj.scale ?? 1)]);
    }

    // Unified ONE-SANTA Christmas Visit:
    // Ground-layer Y-sorted parked sleigh + wandering Santa when landed!
    const visit = evaluateChristmasSantaVisit(parcel, timeSec);
    if (visit.sleighActive && visit.sleigh.wz < 1.2) {
      const sl = visit.sleigh;
      const [sx, sy] = vp.project([sl.wx, sl.wy, sl.wz]);
      drawables.push({
        kind: 'event',
        depth: cameraDepth([sl.wx, sl.wy, 0]),
        draw: (ctx) =>
          drawLowPolySleighAndReindeer(ctx, sx, sy, vp.scale, pal, timeSec, xLight, sl.dir, {
            santaSeated: sl.santaSeated,
            parked: sl.parked,
            boarding: sl.boarding,
            pitch: sl.pitch,
          }),
      });
      if (night) lights.push([sx + sl.dir * vp.scale * 1.4, sy - vp.scale * 0.5]);
    }
    if (visit.santaOnFoot && visit.santa) {
      pushVisitor(
        visit.santa,
        (ctx, sx, sy, st) =>
          drawLowPolySanta(ctx, sx, sy, vp.scale, pal, st, {
            lighting: xLight,
            timeSec,
          }),
        night
      );
    }
  } else if (id === 'stargazer_visit') {
    const stargazer = evaluateVisitorAlongRoad(parcel, timeSec, { speed: 0.88, phase: 0.34 });
    pushVisitor(
      stargazer,
      (ctx, sx, sy, st) =>
        drawLowPolyStargazer(ctx, sx, sy, vp.scale, pal, st, { lighting: night ? 'moonlit' : 'day', timeSec }),
      true
    );
  } else if (id === 'white_stag') {
    const wLight = night ? 'moonlit' : 'day';
    const stagPos = findDryMeadowClearing(parcel, 'white_stag', parcel.mirrored ? -1 : 1);
    const [sx, sy] = vp.projectGround(stagPos);
    drawables.push({
      kind: 'event',
      depth: cameraDepth([stagPos[0], stagPos[1], 0]),
      draw: (ctx) =>
        drawLowPolyWhiteStag(ctx, sx, sy, vp.scale, pal, {
          facing: parcel.mirrored ? 1 : -1,
          timeSec,
          lighting: wLight,
        }),
    });
    // Two playful Low-Poly 3D Red Foxes exploring near the opposite meadow glade!
    const foxSpotA = findDryMeadowClearing(parcel, 'fox_a', parcel.mirrored ? 1 : -1);
    const foxSpotB = [foxSpotA[0] + 2.4, foxSpotA[1] + 1.1];
    [foxSpotA, foxSpotB].forEach((pt, idx) => {
      if (isPointInWater(parcel.creek, pt, 1.0)) return;
      const swayX = pt[0] + Math.sin(timeSec * (0.45 + idx * 0.12) + idx * 2.1) * 0.9;
      const swayY = pt[1] + Math.cos(timeSec * (0.38 + idx * 0.1) + idx * 1.4) * 0.55;
      const vx = Math.cos(timeSec * (0.45 + idx * 0.12) + idx * 2.1);
      const [fx, fy] = vp.projectGround([swayX, swayY]);
      drawables.push({
        kind: 'event',
        depth: cameraDepth([swayX, swayY, 0]),
        draw: (ctx) =>
          drawLowPolyRedFox(ctx, fx, fy, vp.scale, pal, {
            facing: vx >= 0 ? 1 : -1,
            timeSec,
            phase: idx * 2.4,
            lighting: wLight,
          }),
      });
    });
  } else if (id === 'river_otters') {
    // 3 Playful Chestnut River Otters swimming & splashing along the farm's creek!
    const otterConfigs = [
      { tMin: 0.14, tMax: 0.44, speed: 0.22, phase: 0.5, laneOffset: -0.20 },
      { tMin: 0.36, tMax: 0.68, speed: 0.25, phase: 1.9, laneOffset: 0.22 },
      { tMin: 0.58, tMax: 0.88, speed: 0.20, phase: 3.4, laneOffset: -0.10 },
    ];
    for (const ot of otterConfigs) {
      const st = evaluateDuckState(parcel.creek, ot, timeSec);
      const [ox, oy] = vp.projectGround(st.pos);
      const screenVx = 0.866 * st.vel[0] - 0.5 * st.vel[1];
      drawables.push({
        kind: 'event',
        depth: cameraDepth([st.pos[0], st.pos[1], 0]) - 0.15,
        draw: (ctx) =>
          drawRiverOtter(ctx, ox, oy, vp.scale, pal, {
            facing: screenVx >= 0 ? 1 : -1,
            timeSec,
            phase: ot.phase,
            night,
          }),
      });
    }
  } else if (id === 'midsummer_solstice') {
    // Pair of graceful Snowy Swans gliding along the creek!
    const swanConfigs = [
      { tMin: 0.18, tMax: 0.54, speed: 0.14, phase: 0.4, laneOffset: -0.22 },
      { tMin: 0.48, tMax: 0.84, speed: 0.12, phase: 2.3, laneOffset: 0.24 },
    ];
    for (const sw of swanConfigs) {
      const st = evaluateDuckState(parcel.creek, sw, timeSec);
      const [wx, wy] = vp.projectGround(st.pos);
      const screenVx = 0.866 * st.vel[0] - 0.5 * st.vel[1];
      drawables.push({
        kind: 'event',
        depth: cameraDepth([st.pos[0], st.pos[1], 0]) - 0.2,
        draw: (ctx) =>
          drawLowPolySnowySwan(ctx, wx, wy, vp.scale, pal, {
            facing: screenVx >= 0 ? 1 : -1,
            timeSec,
            phase: sw.phase,
            lighting: night ? 'moonlit' : 'day',
          }),
      });
    }
    // Warm Midsummer fairy string lights on cottage front!
    if (cottage) {
      drawables.push({
        kind: 'event',
        depth: cameraDepth([cottage.position[0], cottage.position[1], 0]) + 1.8,
        draw: (ctx) => drawCottageHolidayLights(ctx, cottage, vp, pal, timeSec, 'summer', lowPoly3D),
      });
      const [lx, ly] = vp.project([cottage.position[0], cottage.position[1], 2.2]);
      lights.push([lx, ly]);
    }
  } else if (id === 'winter_starlight') {
    if (cottage) {
      const h = cottage.heading || 0;
      const snowPos = localToWorld2D(cottage.position, h, [2.78, 3.72]);
      if (!isPointInWater(parcel.creek, snowPos, 1.0)) {
        const [sx, sy] = vp.projectGround(snowPos);
        drawables.push({
          kind: 'event',
          depth: cameraDepth([snowPos[0], snowPos[1], 0]),
          draw: (ctx) => drawLowPolySnowman(ctx, sx, sy, vp.scale, pal, night ? 'moonlit' : 'day'),
        });
      }
      drawables.push({
        kind: 'event',
        depth: cameraDepth([cottage.position[0], cottage.position[1], 0]) + 1.8,
        draw: (ctx) => drawCottageHolidayLights(ctx, cottage, vp, pal, timeSec, 'winter', lowPoly3D),
      });
      const [lx, ly] = vp.project([cottage.position[0], cottage.position[1], 2.2]);
      lights.push([lx, ly]);
    }
  }

  return { drawables, lights };
}

/**
 * Overhead Magical Atmosphere Layer for Rare Events:
 *  - Blossom Lantern Festival: floating glowing paper sky-lanterns
 *  - Midsummer Firefly Gala: dancing golden-emerald firefly swirls
 *  - Stargazer Visit: gliding Snowy Barn Owl + gentle Meteor Shower shooting stars
 *  - Winter Starlight Eve: shimmering Northern Aurora Borealis curtains
 *  - Harvest Moon Feast: warm drifting autumn hearth embers
 */
export function renderEventAtmosphere(ctx, parcel, activeEvent, vp, pal, options = {}) {
  if (!activeEvent) return;
  const { lighting = 'day', timeSec = 0, pixelArt = false, lowPoly3D = false } = options;
  const { canvasW: cssW, canvasH: cssH } = vp;
  const id = activeEvent.id;

  if (id === 'blossom_festival') {
    // World-anchored paper sky-lanterns — rise through farm space so pan/zoom keeps the illusion.
    // Low-poly path uses faceted Artazen Edged lanterns; flat path keeps soft roundRects.
    ctx.save();
    const count = 18;
    const lanternPalette = ['#ff8e72', '#ffb86c', '#ff9ebc', '#ffd46e'];
    const lanternPaletteRgb = [
      [255, 142, 114],
      [255, 184, 108],
      [255, 158, 188],
      [255, 212, 110],
    ];
    const b = parcel?.bounds || { minX: -32, maxX: 32, minY: -21, maxY: 21 };
    const spanX = Math.max(8, b.maxX - b.minX);
    const spanY = Math.max(8, b.maxY - b.minY);
    const margin = Math.max(48, vp.scale * 2.2);
    for (let i = 0; i < count; i++) {
      const layer = i % 3;
      // Stable world XY seeded per lantern, with a gentle breeze drift
      const baseX = b.minX + ((i * 0.37 + 0.11) % 1) * spanX;
      const baseY = b.minY + ((i * 0.61 + 0.19) % 1) * spanY;
      const breeze =
        Math.sin(timeSec * (0.08 + layer * 0.02) + i * 1.7) * (1.6 + layer * 0.55);
      const wx = baseX + breeze;
      const wy = baseY + Math.cos(timeSec * (0.06 + layer * 0.015) + i * 2.1) * (1.2 + layer * 0.4);
      // Rise slowly in world Z (~60–90s per loft), matching the old serene screen drift
      const zMin = 2.4 + layer * 1.1;
      const zSpan = 14 + layer * 3.5;
      const riseSpeed = 0.012 + layer * 0.004; // fraction of loft band per second
      const z = zMin + ((((i * 0.41 + timeSec * riseSpeed) % 1) + 1) % 1) * zSpan;
      const [x, y] = vp.project([wx, wy, z]);
      if (x < -margin || x > cssW + margin || y < -margin || y > cssH + margin) continue;

      const sizeScale = Math.max(0.55, Math.min(1.85, vp.scale / 19));
      const w = (7.5 + layer * 2.5) * sizeScale * (pixelArt ? 1.05 : 1);
      const h = w * 1.28;

      if (lowPoly3D) {
        drawLowPolySkyLantern(ctx, x, y, Math.max(10, w * 1.55), {
          timeSec,
          phase: i * 1.73,
          lighting,
          color: lanternPaletteRgb[i % lanternPaletteRgb.length],
          yaw: i * 0.61 + layer * 0.35,
        });
        continue;
      }

      // Soft warm lantern aura (flat / pixel path)
      const g = ctx.createRadialGradient(x, y, 1, x, y, w * 2.6);
      g.addColorStop(0, lighting === 'day' ? 'rgba(255, 212, 130, 0.34)' : 'rgba(255, 198, 108, 0.52)');
      g.addColorStop(1, 'rgba(255, 198, 108, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, w * 2.6, 0, Math.PI * 2);
      ctx.fill();

      // Paper lantern body + glowing flame core
      ctx.fillStyle = lanternPalette[i % lanternPalette.length];
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = Math.max(0.9, sizeScale * 1.05);
      ctx.beginPath();
      ctx.roundRect(x - w * 0.5, y - h * 0.5, w, h, w * 0.34);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#fff9d6';
      ctx.beginPath();
      ctx.ellipse(x, y + h * 0.12, w * 0.28, h * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (id === 'midsummer_solstice') {
    // Radiant Midsummer Firefly Gala — swirling golden-emerald light motes!
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 38; i++) {
      const pulse = 0.35 + 0.65 * Math.sin(timeSec * (2.6 + (i % 5) * 0.45) + i * 1.7);
      const wx = Math.sin(timeSec * (0.22 + (i % 4) * 0.05) + i * 1.9) * 26 + ((i * 7.3) % 12) - 6;
      const wy = Math.cos(timeSec * (0.19 + (i % 3) * 0.06) + i * 2.3) * 16;
      const wz = 1.2 + Math.abs(Math.sin(timeSec * 1.3 + i)) * 3.4;
      const [fx, fy] = vp.project([wx, wy, wz]);
      const rad = lighting === 'day' ? 7 : 12;
      const g = ctx.createRadialGradient(fx, fy, 0.6, fx, fy, rad);
      const isEmerald = i % 3 === 0;
      g.addColorStop(
        0,
        isEmerald
          ? `rgba(176, 255, 178, ${0.88 * pulse})`
          : `rgba(255, 236, 128, ${0.92 * pulse})`
      );
      g.addColorStop(1, 'rgba(255, 224, 110, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(fx, fy, rad, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = `rgba(255, 255, 230, ${0.95 * pulse})`;
      ctx.beginPath();
      ctx.arc(fx, fy, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (id === 'stargazer_visit') {
    // 1. Silent gliding Snowy Barn Owl sweeping wide graceful loops overhead!
    ctx.save();
    const ang = timeSec * 0.36;
    const ox = Math.cos(ang) * 18;
    const oy = Math.sin(ang * 1.25) * 11;
    const oz = 6.2 + Math.sin(timeSec * 1.1) * 0.8;
    const vx = -Math.sin(ang) * 18 * 0.36;
    const vy = Math.cos(ang * 1.25) * 11 * 1.25 * 0.36;
    const [sx, sy] = vp.project([ox, oy, oz]);
    const [nx, ny] = vp.project([ox + vx, oy + vy, oz]);
    const rot = Math.atan2(ny - sy, nx - sx);
    const flap = Math.sin(timeSec * 4.8) * 5.2;

    // Soft owl shadow on the meadow below
    const [gx, gy] = vp.projectGround([ox + 1.8, oy + 1.2]);
    ctx.fillStyle = 'rgba(18, 28, 48, 0.18)';
    ctx.beginPath();
    ctx.ellipse(gx, gy, 8.5, 3.6, -0.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(sx, sy);
    ctx.rotate(rot);
    ctx.fillStyle = '#f4f7fc';
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.4;
    // Spread snowy owl wings + body
    ctx.beginPath();
    ctx.moveTo(7, 0);
    ctx.quadraticCurveTo(1, -5, -8, -11 + flap);
    ctx.quadraticCurveTo(-5, -3, -9, 0);
    ctx.quadraticCurveTo(-5, 3, -8, 11 - flap);
    ctx.quadraticCurveTo(1, 5, 7, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 2. Delicate Shooting Star / Meteor Shower streaks (glowing brightest at dusk & night!)
    if (lighting !== 'day') {
      ctx.save();
      for (let i = 0; i < 4; i++) {
        const period = 4.6 + i * 1.3;
        const t = (timeSec + i * 1.9) % period;
        if (t > 1.1) continue;
        const f = t / 1.1;
        const startX = cssW * (0.18 + i * 0.22);
        const startY = cssH * (0.06 + (i % 2) * 0.14);
        const curX = startX + f * 155;
        const curY = startY + f * 72;
        const alpha = Math.sin(f * Math.PI) * 0.92;
        const grad = ctx.createLinearGradient(curX - 46, curY - 21, curX, curY);
        grad.addColorStop(0, 'rgba(255, 252, 224, 0)');
        grad.addColorStop(1, `rgba(255, 248, 200, ${alpha})`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = pixelArt ? 2.4 : 2.0;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(curX - 46, curY - 21);
        ctx.lineTo(curX, curY);
        ctx.stroke();

        ctx.fillStyle = `rgba(255, 255, 242, ${alpha})`;
        ctx.beginPath();
        ctx.arc(curX, curY, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  } else if (id === 'winter_starlight') {
    // Shimmering Northern Aurora Borealis emerald & violet ribbon along the upper winter sky!
    if (lighting !== 'day') {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const bands = [
        { yBase: cssH * 0.08, amp: 20, colA: 'rgba(84, 240, 178, 0.28)', colB: 'rgba(84, 240, 178, 0)' },
        { yBase: cssH * 0.13, amp: 26, colA: 'rgba(136, 152, 255, 0.22)', colB: 'rgba(136, 152, 255, 0)' },
      ];
      for (let b = 0; b < bands.length; b++) {
        const band = bands[b];
        const grad = ctx.createLinearGradient(0, 0, 0, band.yBase + 95);
        grad.addColorStop(0, band.colA);
        grad.addColorStop(1, band.colB);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        for (let x = 0; x <= cssW; x += 28) {
          const wave =
            Math.sin(x * 0.008 + timeSec * (0.45 + b * 0.15) + b * 2) * band.amp +
            Math.cos(x * 0.017 - timeSec * 0.3) * (band.amp * 0.45);
          ctx.lineTo(x, band.yBase + 62 + wave);
        }
        ctx.lineTo(cssW, 0);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  } else if (id === 'harvest_moon' || id === 'harvest_supper') {
    // Cozy drifting golden-amber autumn hearth embers rising softly at Harvest festivals!
    ctx.save();
    for (let i = 0; i < 20; i++) {
      const cyc = (timeSec * (0.18 + (i % 4) * 0.04) + i * 0.31) % 1;
      const x = ((i * 89.3 + Math.sin(timeSec * 1.4 + i) * 24) % cssW + cssW) % cssW;
      const y = cssH * (0.95 - cyc * 0.85);
      const alpha = Math.sin(cyc * Math.PI) * 0.85;
      ctx.fillStyle = i % 2 === 0 ? `rgba(255, 206, 92, ${alpha})` : `rgba(255, 134, 64, ${alpha})`;
      ctx.beginPath();
      ctx.arc(x, y, pixelArt ? 2.2 : 2.0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (id === 'new_years_dawn') {
    // Golden New Year Sky-Sparkler bursts & drifting celebratory confetti!
    ctx.save();
    const bursts = [
      { cx: 0.24, cy: 0.19, period: 4.2, offset: 0.4, col: '#ffe270' },
      { cx: 0.56, cy: 0.14, period: 4.8, offset: 1.9, col: '#ff96b2' },
      { cx: 0.78, cy: 0.21, period: 3.9, offset: 3.0, col: '#8de9ff' },
    ];
    for (const b of bursts) {
      const cyc = ((timeSec + b.offset) % b.period) / b.period;
      if (cyc > 0.72) continue;
      const f = cyc / 0.72;
      const bx = cssW * b.cx;
      const by = cssH * b.cy;
      const alpha = Math.sin(f * Math.PI);
      const radius = 14 + f * 48;
      ctx.strokeStyle = b.col;
      ctx.globalAlpha = alpha * (lighting === 'day' ? 0.65 : 0.92);
      ctx.lineWidth = pixelArt ? 2.0 : 1.6;
      for (let k = 0; k < 12; k++) {
        const ang = (k / 12) * Math.PI * 2 + f * 0.25;
        ctx.beginPath();
        ctx.moveTo(bx + Math.cos(ang) * radius * 0.45, by + Math.sin(ang) * radius * 0.45);
        ctx.lineTo(bx + Math.cos(ang) * radius, by + Math.sin(ang) * radius + f * f * 12);
        ctx.stroke();
      }
    }
    // Gentle fluttering gold & cream confetti flakes
    const confColors = ['#ffd55a', '#ff85a2', '#fff7e0', '#8ecae6'];
    for (let i = 0; i < 24; i++) {
      const cyc = (timeSec * (0.09 + (i % 4) * 0.02) + i * 0.19) % 1;
      const x = ((i * 77.3 + Math.sin(timeSec * 2 + i) * 18) % cssW + cssW) % cssW;
      const y = cyc * cssH;
      ctx.globalAlpha = 0.8;
      ctx.fillStyle = confColors[i % confColors.length];
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(timeSec * 3 + i);
      ctx.fillRect(-2.4, -1.3, 4.8, 2.6);
      ctx.restore();
    }
    ctx.restore();
  } else if (id === 'sweetheart_day') {
    // Drifting crimson & blush rose petals + pair of rosy Courting Lovebirds fluttering in gentle loops!
    ctx.save();
    const petalCols = ['#e63956', '#ff7597', '#ffb3c6', '#d62849'];
    const petalHi = ['#ff85a1', '#ffc2d4', '#ffe5ec', '#ff6b8a'];
    for (let i = 0; i < 26; i++) {
      const cyc = (timeSec * (0.08 + (i % 4) * 0.018) + i * 0.17) % 1;
      const x = (((i * 83.1 + timeSec * 14 + Math.sin(timeSec * 1.8 + i) * 20) % (cssW + 40)) + cssW + 40) % (cssW + 40) - 20;
      const y = cyc * (cssH + 30) - 15;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(timeSec * 2.1 + i * 1.4);
      if (lowPoly3D) {
        // Tumbling split-shaded origami diamond rose petal!
        ctx.fillStyle = petalCols[i % petalCols.length];
        ctx.beginPath();
        ctx.moveTo(-4.8, 0);
        ctx.lineTo(0, -2.9);
        ctx.lineTo(4.8, 0);
        ctx.lineTo(0, 2.9);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = petalHi[i % petalHi.length];
        ctx.beginPath();
        ctx.moveTo(-4.8, 0);
        ctx.lineTo(0, -2.9);
        ctx.lineTo(4.8, 0);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(72, 16, 32, 0.55)';
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(-4.8, 0);
        ctx.lineTo(0, -2.9);
        ctx.lineTo(4.8, 0);
        ctx.lineTo(0, 2.9);
        ctx.closePath();
        ctx.stroke();
      } else {
        ctx.fillStyle = petalCols[i % petalCols.length];
        ctx.beginPath();
        ctx.ellipse(0, 0, 4.2, 2.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    // Twin rosy courting lovebirds tracing a soft figure-8 overhead!
    for (let b = 0; b < 2; b++) {
      const a = timeSec * 0.65 + b * 0.38;
      const wx = Math.sin(a) * 14;
      const wy = Math.sin(a * 2) * 7;
      const wz = 4.6 + Math.cos(a * 1.5) * 0.6;
      const [bx, by] = vp.project([wx, wy, wz]);
      const flap = Math.sin(timeSec * 12 + b * 2) * 3.8;
      if (lowPoly3D) {
        // Faceted Low-Poly 3D origami lovebird facing its direction of flight!
        const vx = Math.cos(a) * 14;
        const vy = Math.cos(a * 2) * 14;
        const [bx2, by2] = vp.project([wx + vx * 0.05, wy + vy * 0.05, wz]);
        const dir = bx2 >= bx ? 1 : -1;
        const bodyLit = b === 0 ? '#ff6f91' : '#ff96b2';
        const bodyDk = b === 0 ? '#d93860' : '#e05c82';
        const wingLit = b === 0 ? '#ff9eb5' : '#ffc2d4';
        const wingDk = b === 0 ? '#b8254a' : '#c9446c';
        ctx.save();
        ctx.translate(bx, by);
        ctx.scale(dir, 1);
        ctx.strokeStyle = pal.ink;
        ctx.lineWidth = 1.0;

        // Back wing (shaded angular triangle)
        ctx.fillStyle = wingDk;
        ctx.beginPath();
        ctx.moveTo(1.5, -1);
        ctx.lineTo(-4.5, -7.2 - flap);
        ctx.lineTo(-4.8, 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Faceted diamond tail
        ctx.fillStyle = bodyDk;
        ctx.beginPath();
        ctx.moveTo(-4.5, 0);
        ctx.lineTo(-9.5, -2.5);
        ctx.lineTo(-8.0, 0.4);
        ctx.lineTo(-9.5, 2.8);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Blocky rosy body diamond (lit top, shaded belly)
        ctx.fillStyle = bodyLit;
        ctx.beginPath();
        ctx.moveTo(6.2, -0.5);
        ctx.lineTo(1.0, -3.6);
        ctx.lineTo(-5.0, -0.4);
        ctx.lineTo(1.0, 0.8);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = bodyDk;
        ctx.beginPath();
        ctx.moveTo(6.2, -0.5);
        ctx.lineTo(1.0, 0.8);
        ctx.lineTo(-5.0, -0.4);
        ctx.lineTo(0.8, 3.2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Front wing (sunlit origami triangle)
        ctx.fillStyle = wingLit;
        ctx.beginPath();
        ctx.moveTo(2.0, 0.2);
        ctx.lineTo(-3.2, 6.8 - flap * 0.9);
        ctx.lineTo(-4.2, 0.8);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Tiny golden triangular beak + dark eye dot
        ctx.fillStyle = '#f5b841';
        ctx.beginPath();
        ctx.moveTo(6.0, -1.2);
        ctx.lineTo(8.8, -0.2);
        ctx.lineTo(6.0, 0.9);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#241418';
        ctx.fillRect(3.6, -1.6, 1.4, 1.4);
        ctx.restore();
      } else {
        ctx.fillStyle = b === 0 ? '#ff6f91' : '#ff96b2';
        ctx.strokeStyle = pal.ink;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(bx + 5, by);
        ctx.quadraticCurveTo(bx, by - 4 - flap, bx - 6, by - 5 + flap);
        ctx.lineTo(bx - 3, by);
        ctx.lineTo(bx - 6, by + 5 - flap);
        ctx.quadraticCurveTo(bx, by + 4 + flap, bx + 5, by);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  } else if (id === 'kite_day') {
    // 3 World-Anchored Paper Diamond Kites tethered directly to the Kite-Maker & cedar meadow stakes!
    // Staying in one true 3D spot so zooming in (2x / 3.5x) magnifies the kites, taut twine & bow tails cleanly!
    const { makerPos, stakes } = getKiteFieldAnchors(parcel);
    const kScaleUnit = vp.scale / 19;
    const kLight = lighting === 'moonlit' || lighting === 'night' ? 'moonlit' : 'day';
    const kites = [
      {
        anchor: [makerPos[0] + 0.32, makerPos[1], 0.92],
        offset: [2.4, -1.8, 5.2],
        colA: '#ff6b6b',
        colB: '#ffd166',
        phase: 0.2,
        scale: 1.05,
      },
      {
        anchor: [stakes[0][0], stakes[0][1], 0.36],
        offset: [1.5, -2.5, 6.2],
        colA: '#4ea8de',
        colB: '#fff3b0',
        phase: 1.9,
        scale: 1.15,
      },
      {
        anchor: [stakes[1][0], stakes[1][1], 0.36],
        offset: [2.9, -1.1, 4.7],
        colA: '#52b788',
        colB: '#ff9ebb',
        phase: 3.4,
        scale: 0.96,
      },
    ];

    ctx.save();
    for (const k of kites) {
      const swayX = Math.sin(timeSec * 0.95 + k.phase) * 0.42;
      const swayY = Math.cos(timeSec * 1.15 + k.phase) * 0.28;
      const bobZ = Math.sin(timeSec * 1.35 + k.phase) * 0.26;
      const kiteW = [
        k.anchor[0] + k.offset[0] + swayX,
        k.anchor[1] + k.offset[1] + swayY,
        k.offset[2] + bobZ,
      ];
      const [ax, ay] = vp.project(k.anchor);
      const [kx, ky] = vp.project(kiteW);
      const s = Math.max(9, vp.scale * 0.72 * k.scale);
      const tilt = -0.24 + Math.sin(timeSec * 1.5 + k.phase) * 0.14;

      // Soft diamond kite shadow cast onto the meadow grass below!
      const [shX, shY] = vp.projectGround([kiteW[0] + 1.3, kiteW[1] + 0.8]);
      ctx.fillStyle = 'rgba(18, 48, 30, 0.16)';
      ctx.beginPath();
      ctx.ellipse(shX, shY, s * 0.52, s * 0.24, -0.25, 0, Math.PI * 2);
      ctx.fill();

      // Real world-space taut curved kite twine connecting anchor straight up to the kite!
      const midX = (ax + kx) * 0.5 + 8 * kScaleUnit;
      const midY = (ay + ky) * 0.5 + 16 * kScaleUnit;
      ctx.strokeStyle = lowPoly3D ? 'rgba(236, 220, 186, 0.72)' : 'rgba(255, 250, 232, 0.76)';
      ctx.lineWidth = Math.max(0.95, 1.1 * kScaleUnit);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.quadraticCurveTo(midX, midY, kx, ky + s * 0.22);
      ctx.stroke();

      if (lowPoly3D) {
        drawLowPolyKite(ctx, kx, ky, s, {
          colA: k.colA,
          colB: k.colB,
          lighting: kLight,
          tilt,
          yaw: 0.32 + Math.sin(timeSec * 0.7 + k.phase) * 0.12,
          timeSec,
          phase: k.phase,
        });
        continue;
      }

      // Fluttering tail ribbon with colorful bow ties (scales cleanly with zoom!)
      const t1x = kx - s * 0.95 + Math.sin(timeSec * 4.5 + k.phase) * s * 0.32;
      const t1y = ky + s * 1.35;
      const t2x = kx - s * 1.85 + Math.cos(timeSec * 4.5 + k.phase) * s * 0.42;
      const t2y = ky + s * 2.35;
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = Math.max(1.1, 1.3 * kScaleUnit);
      ctx.beginPath();
      ctx.moveTo(kx, ky + s * 0.95);
      ctx.quadraticCurveTo(t1x, t1y, t2x, t2y);
      ctx.stroke();

      for (const [bx, by] of [[t1x, t1y], [t2x, t2y]]) {
        ctx.fillStyle = k.colB;
        ctx.strokeStyle = pal.ink;
        ctx.lineWidth = Math.max(0.7, 0.85 * kScaleUnit);
        ctx.beginPath();
        ctx.arc(bx, by, Math.max(2.2, s * 0.20), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Crisp 2-tone paper diamond kite scaled cleanly in world space!
      ctx.save();
      ctx.translate(kx, ky);
      ctx.rotate(tilt);
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = Math.max(1.15, 1.45 * kScaleUnit);
      ctx.fillStyle = k.colA;
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.72, 0);
      ctx.lineTo(0, s);
      ctx.lineTo(-s * 0.72, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = k.colB;
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.72, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, s);
      ctx.lineTo(-s * 0.72, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.72, 0);
      ctx.lineTo(0, s);
      ctx.lineTo(-s * 0.72, 0);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  } else if (id === 'rainbow_day') {
    // World-Woven Low-Poly 3D Prism Rainbow arching directly across the creek & sunlit meadow!
    // Both ends anchor in 3D world coordinates (`z = 0`) and dissolve gently into glowing creek mist
    // and dappled golden ground shimmer so it feels genuinely part of the farm world!
    ctx.save();
    const halfX = parcel?.bounds?.halfX || 26;
    const halfY = parcel?.bounds?.halfY || 18;
    // Anchor the two rainbow feet diagonally across the creek & open meadow in world space
    const footA = [-halfX * 0.62, halfY * 0.28];
    const footB = [halfX * 0.62, -halfY * 0.24];
    const archH = Math.max(15.5, halfX * 0.56);
    const segments = 22;
    const spectral = [
      [255, 102, 102],
      [255, 178, 86],
      [255, 238, 118],
      [112, 224, 148],
      [104, 198, 255],
      [178, 142, 255],
    ];
    const bandStepZ = 0.68;

    // 1) Soft misty ground halos & dappled prismatic sun-glow where each rainbow foot kisses the world!
    for (const foot of [footA, footB]) {
      const [fx, fy] = vp.project([foot[0], foot[1], 0.15]);
      const mistR = Math.max(24, vp.scale * 2.75);
      const mistG = ctx.createRadialGradient(fx, fy, 1, fx, fy, mistR);
      mistG.addColorStop(0, 'rgba(255, 253, 240, 0.44)');
      mistG.addColorStop(0.52, 'rgba(220, 246, 255, 0.22)');
      mistG.addColorStop(1, 'rgba(255, 252, 236, 0)');
      ctx.fillStyle = mistG;
      ctx.beginPath();
      ctx.ellipse(fx, fy, mistR * 1.15, mistR * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2) Faceted Low-Poly 3D Prism Ribbon bands arching smoothly through 3D world space (feathered at both feet!)
    for (let b = 0; b < spectral.length; b++) {
      const [r, g, bl] = spectral[b];
      const zOffTop = (spectral.length * 0.5 - b) * bandStepZ;
      const zOffBot = zOffTop - bandStepZ * 1.04;
      for (let s = 0; s < segments; s++) {
        const t0 = s / segments;
        const t1 = (s + 1) / segments;
        const tMid = (t0 + t1) * 0.5;
        // Soft atmospheric fade right into the ground mist at both ends + gentle faceted shimmer!
        const endFade = Math.pow(Math.sin(tMid * Math.PI), 0.65);
        const shimmer = 0.88 + 0.12 * Math.sin(timeSec * 1.4 + s * 0.6 + b * 0.5);
        const alpha = (0.25 + (s % 2) * 0.04) * endFade * shimmer;
        if (alpha < 0.015) continue;

        const wx0 = footA[0] + (footB[0] - footA[0]) * t0;
        const wy0 = footA[1] + (footB[1] - footA[1]) * t0;
        const wz0 = Math.sin(t0 * Math.PI) * archH;

        const wx1 = footA[0] + (footB[0] - footA[0]) * t1;
        const wy1 = footA[1] + (footB[1] - footA[1]) * t1;
        const wz1 = Math.sin(t1 * Math.PI) * archH;

        const p0 = vp.project([wx0, wy0, Math.max(0.05, wz0 + zOffTop)]);
        const p1 = vp.project([wx1, wy1, Math.max(0.05, wz1 + zOffTop)]);
        const p2 = vp.project([wx1, wy1, Math.max(0.02, wz1 + zOffBot)]);
        const p3 = vp.project([wx0, wy0, Math.max(0.02, wz0 + zOffBot)]);

        ctx.fillStyle = `rgba(${r}, ${g}, ${bl}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(p1[0], p1[1]);
        ctx.lineTo(p2[0], p2[1]);
        ctx.lineTo(p3[0], p3[1]);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 3) Subtle golden dewdrop motes rising gently from both rainbow feet!
    for (let k = 0; k < 10; k++) {
      const foot = k % 2 === 0 ? footA : footB;
      const p = (timeSec * 0.35 + k * 0.17) % 1;
      const ang = k * 2.1 + timeSec * 0.6;
      const rad = 0.6 + (k % 3) * 0.7;
      const [mx, my] = vp.project([foot[0] + Math.cos(ang) * rad, foot[1] + Math.sin(ang) * rad, 0.3 + p * 3.2]);
      const ma = Math.sin(p * Math.PI) * 0.72;
      if (ma > 0.05) {
        const ms = Math.max(1.8, vp.scale * 0.11);
        ctx.fillStyle = `rgba(255, 248, 198, ${ma.toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(mx, my - ms);
        ctx.lineTo(mx + ms * 0.75, my);
        ctx.lineTo(mx, my + ms);
        ctx.lineTo(mx - ms * 0.75, my);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Shimmering golden dragonflies zipping gently above the meadow & creek (world-scaled!)
    const dfS = Math.max(0.75, vp.scale / 22);
    for (let i = 0; i < 10; i++) {
      const a = timeSec * (0.75 + (i % 3) * 0.2) + i * 1.7;
      const wx = Math.cos(a) * (10 + (i % 4) * 3.5);
      const wy = Math.sin(a * 1.4) * (8 + (i % 3) * 2.5);
      const [dx, dy] = vp.project([wx, wy, 2.2 + Math.sin(a * 2) * 0.4]);
      ctx.fillStyle = '#ffe97d';
      ctx.beginPath();
      ctx.ellipse(dx, dy, 4.2 * dfS, 1.4 * dfS, -0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(215, 245, 255, 0.82)';
      ctx.beginPath();
      ctx.ellipse(dx - 1 * dfS, dy - 2.4 * dfS, 3.6 * dfS, 1.3 * dfS, 0.5, 0, Math.PI * 2);
      ctx.ellipse(dx + 1 * dfS, dy + 2.4 * dfS, 3.6 * dfS, 1.3 * dfS, -0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (id === 'halloween') {
    // 1. Crisp Angular Low-Poly Twilight Bats looping in world space above the trees
    ctx.save();
    for (let i = 0; i < 6; i++) {
      const ang = timeSec * (0.52 + (i % 3) * 0.14) + i * 1.25;
      const wx = Math.cos(ang) * (13 + (i % 3) * 4.5);
      const wy = Math.sin(ang * 1.35) * (9 + (i % 2) * 4);
      const [bx, by] = vp.project([wx, wy, 5.2 + Math.sin(timeSec * 2 + i) * 0.7]);
      const bs = Math.max(0.65, vp.scale / 22);
      const flap = Math.sin(timeSec * 11 + i * 1.7) * 3.8 * bs;
      ctx.fillStyle = '#251a33';
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(bx, by - 1.4 * bs);
      ctx.lineTo(bx - 5.2 * bs, by - 4.4 * bs - flap);
      ctx.lineTo(bx - 9.4 * bs, by + flap * 0.6);
      ctx.lineTo(bx - 4.0 * bs, by + 2.2 * bs);
      ctx.lineTo(bx, by + 2.8 * bs);
      ctx.lineTo(bx + 4.0 * bs, by + 2.2 * bs);
      ctx.lineTo(bx + 9.4 * bs, by + flap * 0.6);
      ctx.lineTo(bx + 5.2 * bs, by - 4.4 * bs - flap);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // 2. Unified ONE-WITCH Halloween Visit (airborne phases: fly_in, upper landing glide, takeoff):
    // When wz < 1.2 her broomstick hands off seamlessly into Y-sorted ground drawables!
    const witchVisit = evaluateHalloweenWitchVisit(parcel, timeSec);
    if (witchVisit.broomActive && witchVisit.broom.wz >= 1.2) {
      const br = witchVisit.broom;
      const [sx, sy] = vp.project([br.wx, br.wy, br.wz]);
      const altFade = Math.min(1, Math.max(0, (br.wz - 1.2) / 3.0));
      if (altFade > 0.02) {
        const shadowShift = Math.min(1, br.wz / 7.0);
        const [shX, shY] = vp.project([br.wx + 1.8 * shadowShift, br.wy + 1.4 * shadowShift, 0.05]);
        ctx.fillStyle = `rgba(20, 14, 34, ${(0.14 * altFade).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(shX, shY, vp.scale * 0.85, vp.scale * 0.38, -0.1, 0, Math.PI * 2);
        ctx.fill();
      }
      drawLowPolySkyWitch(ctx, sx, sy, vp.scale, pal, timeSec, lighting, br.dir, {
        witchSeated: br.witchSeated,
        parked: false,
        pitch: br.pitch,
      });
    }
    ctx.restore();
  } else if (id === 'christmas') {
    // Unified ONE-SANTA Christmas Visit (airborne phases: fly_in, upper landing glide, takeoff):
    // When wz < 1.2 the sleigh hands off seamlessly into Y-sorted ground drawables!
    const visit = evaluateChristmasSantaVisit(parcel, timeSec);
    if (visit.sleighActive && visit.sleigh.wz >= 1.2) {
      const sl = visit.sleigh;
      ctx.save();
      const [sx, sy] = vp.project([sl.wx, sl.wy, sl.wz]);
      const altFade = Math.min(1, Math.max(0, (sl.wz - 1.2) / 3.0));
      if (altFade > 0.02) {
        const shadowShift = Math.min(1, sl.wz / 7.0);
        const [shX, shY] = vp.project([sl.wx + 2.2 * shadowShift, sl.wy + 1.5 * shadowShift, 0.05]);
        ctx.fillStyle = `rgba(20, 32, 46, ${(0.14 * altFade).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(shX, shY, vp.scale * 1.85, vp.scale * 0.62, -0.08, 0, Math.PI * 2);
        ctx.fill();
      }
      drawLowPolySleighAndReindeer(ctx, sx, sy, vp.scale, pal, timeSec, lighting, sl.dir, {
        santaSeated: sl.santaSeated,
        parked: false,
        pitch: sl.pitch,
      });
      ctx.restore();
    }
  } else if (id === 'hot_air_balloon') {
    // Vintage Striped Patchwork Hot-Air Balloon drifting serenely in world space above the farm
    // (with full Low-Poly 3D faceted envelope + wicker basket when Low-Poly 3D is active!)
    ctx.save();
    const halfX = parcel?.bounds?.halfX || 24;
    const halfY = parcel?.bounds?.halfY || 18;
    const cycle = (timeSec * 0.026 + 0.42) % 1;
    const wx = lerp(-halfX * 1.08, halfX * 1.08, cycle);
    const wy = -halfY * 0.14 + Math.sin(timeSec * 0.35) * 3.2;
    const wz = 8.4 + Math.sin(timeSec * 0.7) * 0.85;
    const [bx, by] = vp.project([wx, wy, wz]);
    const [shX, shY] = vp.project([wx + 1.8, wy + 1.5, 0.05]);
    const bScale = Math.max(0.65, vp.scale / 22);

    // Soft oval cloud-like shadow gliding far below over the farm
    ctx.fillStyle = 'rgba(20, 32, 24, 0.16)';
    ctx.beginPath();
    ctx.ellipse(shX, shY, 24 * bScale, 10.5 * bScale, -0.12, 0, Math.PI * 2);
    ctx.fill();

    if (lowPoly3D) {
      drawLowPolyHotAirBalloon(ctx, bx, by + 18 * bScale, vp.scale, pal, timeSec, lighting);
      ctx.restore();
      return;
    }

    ctx.translate(bx, by);
    const R = 28 * bScale;
    // Braided suspension ropes + woven wicker basket
    ctx.strokeStyle = '#5c4128';
    ctx.lineWidth = 1.25 * bScale;
    ctx.beginPath();
    ctx.moveTo(-8 * bScale, R * 0.92);
    ctx.lineTo(-6 * bScale, R * 1.38);
    ctx.moveTo(8 * bScale, R * 0.92);
    ctx.lineTo(6 * bScale, R * 1.38);
    ctx.stroke();

    // Warm flickering burner glow inside envelope throat!
    const flame = 0.72 + 0.28 * Math.sin(timeSec * 7.5);
    ctx.fillStyle = `rgba(255, 206, 92, ${flame})`;
    ctx.beginPath();
    ctx.arc(0, R * 0.98, 5.5 * bScale, 0, Math.PI * 2);
    ctx.fill();

    // Wicker gondola basket
    ctx.fillStyle = '#c48a47';
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.35 * bScale;
    ctx.beginPath();
    ctx.roundRect(-8.5 * bScale, R * 1.34, 17 * bScale, 12 * bScale, 3 * bScale);
    ctx.fill();
    ctx.stroke();

    // Iconic bulbous balloon envelope with vertical vintage patchwork gores!
    const buildEnvelopePath = () => {
      ctx.beginPath();
      ctx.moveTo(-9 * bScale, R * 0.95);
      ctx.bezierCurveTo(-R * 1.15, R * 0.25, -R * 1.05, -R * 1.05, 0, -R * 1.08);
      ctx.bezierCurveTo(R * 1.05, -R * 1.05, R * 1.15, R * 0.25, 9 * bScale, R * 0.95);
      ctx.closePath();
    };
    ctx.save();
    buildEnvelopePath();
    ctx.clip();
    // Base cream linen
    ctx.fillStyle = '#fff5e0';
    ctx.fillRect(-R * 1.2, -R * 1.2, R * 2.4, R * 2.4);
    // Bold crimson & teal vertical panels
    ctx.fillStyle = '#d64545';
    ctx.beginPath();
    ctx.ellipse(-R * 0.58, -R * 0.08, R * 0.34, R * 1.08, 0, 0, Math.PI * 2);
    ctx.ellipse(R * 0.58, -R * 0.08, R * 0.34, R * 1.08, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#338a85';
    ctx.beginPath();
    ctx.ellipse(0, -R * 0.08, R * 0.34, R * 1.08, 0, 0, Math.PI * 2);
    ctx.fill();
    // Golden equatorial decorative band
    ctx.fillStyle = '#f2c14e';
    ctx.fillRect(-R * 1.2, -R * 0.16, R * 2.4, R * 0.22);
    ctx.restore();

    // Crisp storybook ink outline around envelope
    buildEnvelopePath();
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.65 * bScale;
    ctx.stroke();
    ctx.restore();
  } else if (id === 'monarch_migration') {
    // Glittering diagonal river of 28 vibrant orange-and-black Monarch butterflies sweeping across the farm!
    ctx.save();
    for (let i = 0; i < 28; i++) {
      const speed = 26 + (i % 5) * 6;
      const x = (((i * 63.7 + timeSec * speed) % (cssW + 100)) + cssW + 100) % (cssW + 100) - 50;
      const y = (((i * 49.3 + timeSec * (speed * 0.36) + Math.sin(timeSec * 2.5 + i) * 18) % (cssH + 80)) + cssH + 80) % (cssH + 80) - 40;
      const wing = 0.25 + 0.75 * Math.abs(Math.sin(timeSec * (8.5 + (i % 4) * 1.1) + i * 1.3));
      const sz = 4.6 + (i % 3) * 1.1;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(0.28 + Math.sin(timeSec * 3 + i) * 0.2);
      ctx.fillStyle = '#ff7b1c';
      ctx.strokeStyle = '#1f1612';
      ctx.lineWidth = 1.0;
      // Upper & lower butterfly wings flapping crisply
      ctx.beginPath();
      ctx.ellipse(-sz * 0.45 * wing, -sz * 0.22, sz * 0.65 * wing, sz * 0.46, -0.3, 0, Math.PI * 2);
      ctx.ellipse(sz * 0.45 * wing, -sz * 0.22, sz * 0.65 * wing, sz * 0.46, 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  } else if (id === 'wild_geese') {
    // Crisp V-Formation Flock of 9 Migrating Wild Geese gliding across the autumn sky with ground shadows!
    ctx.save();
    const cycle = (timeSec * 0.048 + 0.25) % 1;
    const leadX = cssW * (-0.14 + cycle * 1.28);
    const leadY = cssH * (0.20 + Math.sin(cycle * Math.PI) * 0.06);

    for (let i = 0; i < 9; i++) {
      const rank = Math.ceil(i / 2);
      const side = i === 0 ? 0 : i % 2 === 1 ? -1 : 1;
      const gx = leadX - rank * 22 + Math.sin(timeSec * 1.5 + i) * 2.5;
      const gy = leadY + side * rank * 14 + Math.cos(timeSec * 1.8 + i) * 2.0;
      const flap = Math.sin(timeSec * 6.5 + i * 0.6) * 5.2;

      // Tiny V-shadow gliding smoothly across the meadow below
      ctx.fillStyle = 'rgba(20, 26, 22, 0.14)';
      ctx.beginPath();
      ctx.ellipse(gx + 14, Math.min(cssH * 0.90, gy + 165), 6.5, 2.4, 0, 0, Math.PI * 2);
      ctx.fill();

      // Goose silhouette with dark wingtips & crisp white neck collar
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 1.1;
      ctx.fillStyle = '#5c4b3d';
      ctx.beginPath();
      ctx.moveTo(gx + 8, gy);
      ctx.quadraticCurveTo(gx + 1, gy - 4, gx - 5, gy - 9 + flap);
      ctx.lineTo(gx - 2, gy);
      ctx.lineTo(gx - 5, gy + 9 - flap);
      ctx.quadraticCurveTo(gx + 1, gy + 4, gx + 8, gy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // White cheek patch
      ctx.fillStyle = '#f8f5ef';
      ctx.beginPath();
      ctx.arc(gx + 5.5, gy, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (activeEvent.kind === 'crop') {
    // Annual Odd Crop & Market Event Visual Atmosphere (centered over primary farm / apiary / stand!)
    const primaryArea = parcel.farmAreas?.find((a) => a.role === 'primary') || parcel.farmAreas?.[0];
    const apiaryArea = parcel.farmAreas?.find((a) => a.role === 'apiary') || primaryArea;
    const focusCenter =
      activeEvent.id === 'golden_honey_bloom' && apiaryArea
        ? apiaryArea.center
        : activeEvent.id === 'village_market_rush' && parcel.farmstand
        ? parcel.farmstand.position
        : primaryArea
        ? primaryArea.center
        : [0, 0];
    const [fx, fy] = vp.projectGround(focusCenter);
    const spanR = vp.scale * 7.2;
    const eff = activeEvent.visualEffect;

    ctx.save();
    if (eff === 'golden_pollen' || eff === 'miracle_sparkle') {
      // Shimmering golden harvest motes & four-point starlight sparkles rising over the crops/hives!
      const glowGrad = ctx.createRadialGradient(fx, fy - vp.scale * 1.2, spanR * 0.1, fx, fy - vp.scale * 1.2, spanR * 1.35);
      glowGrad.addColorStop(0, eff === 'golden_pollen' ? 'rgba(255, 208, 64, 0.22)' : 'rgba(130, 232, 146, 0.20)');
      glowGrad.addColorStop(1, 'rgba(255, 220, 100, 0)');
      ctx.fillStyle = glowGrad;
      ctx.beginPath();
      ctx.arc(fx, fy - vp.scale * 1.2, spanR * 1.35, 0, Math.PI * 2);
      ctx.fill();

      for (let i = 0; i < 24; i++) {
        const life = (timeSec * 0.42 + i * 0.173) % 1;
        const ang = i * 2.399 + timeSec * 0.25;
        const rad = spanR * (0.18 + ((i * 37) % 100) / 115);
        const px = fx + Math.cos(ang) * rad;
        const py = fy + Math.sin(ang) * rad * 0.56 - life * vp.scale * 3.8;
        const alpha = Math.sin(life * Math.PI) * 0.92;
        const sz = (2.4 + (i % 3) * 1.1) * Math.min(1.5, vp.scale / 16);
        ctx.fillStyle =
          eff === 'golden_pollen'
            ? `rgba(255, 214, 72, ${alpha})`
            : i % 2 === 0
            ? `rgba(255, 240, 128, ${alpha})`
            : `rgba(146, 245, 168, ${alpha})`;
        // Four-point storybook sparkle star
        ctx.beginPath();
        ctx.moveTo(px, py - sz * 1.5);
        ctx.lineTo(px + sz * 0.45, py - sz * 0.45);
        ctx.lineTo(px + sz * 1.5, py);
        ctx.lineTo(px + sz * 0.45, py + sz * 0.45);
        ctx.lineTo(px, py + sz * 1.5);
        ctx.lineTo(px - sz * 0.45, py + sz * 0.45);
        ctx.lineTo(px - sz * 1.5, py);
        ctx.lineTo(px - sz * 0.45, py - sz * 0.45);
        ctx.closePath();
        ctx.fill();
      }
    } else if (eff === 'crows') {
      // 7 cheeky black crows circling & swooping above the crop field with tiny ground shadows!
      for (let i = 0; i < 7; i++) {
        const orbit = timeSec * (0.85 + (i % 3) * 0.16) + i * 1.15;
        const rx = spanR * (0.55 + (i % 3) * 0.22);
        const ry = spanR * (0.32 + (i % 2) * 0.14);
        const cx = fx + Math.cos(orbit) * rx;
        const cy = fy - vp.scale * (2.6 + Math.sin(orbit * 1.7 + i) * 0.9) + Math.sin(orbit) * ry;
        const dir = -Math.sin(orbit) >= 0 ? 1 : -1;
        const flap = Math.sin(timeSec * 11 + i * 1.4) * 5.2;

        // Ground shadow
        ctx.fillStyle = 'rgba(20, 24, 28, 0.16)';
        ctx.beginPath();
        ctx.ellipse(cx + 8, cy + vp.scale * 2.8, 5.5, 2.2, 0, 0, Math.PI * 2);
        ctx.fill();

        // Crow silhouette
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(dir, 1);
        ctx.fillStyle = '#202630';
        ctx.strokeStyle = '#0e1116';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(7, 0);
        ctx.quadraticCurveTo(1, -3.5, -5, -7 + flap);
        ctx.lineTo(-2.5, 0);
        ctx.lineTo(-5.5, 6.5 - flap);
        ctx.quadraticCurveTo(1, 3, 7, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Tiny yellow beak
        ctx.fillStyle = '#e5a832';
        ctx.beginPath();
        ctx.moveTo(6.5, -1);
        ctx.lineTo(9.5, 0);
        ctx.lineTo(6.5, 1.2);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    } else if (eff === 'frost_mist') {
      // Crystalline blue frost mist & drifting ice glints over the farm plot!
      const frostGrad = ctx.createRadialGradient(fx, fy, spanR * 0.15, fx, fy, spanR * 1.45);
      frostGrad.addColorStop(0, 'rgba(154, 214, 248, 0.28)');
      frostGrad.addColorStop(0.65, 'rgba(186, 228, 252, 0.14)');
      frostGrad.addColorStop(1, 'rgba(200, 236, 255, 0)');
      ctx.fillStyle = frostGrad;
      ctx.beginPath();
      ctx.ellipse(fx, fy, spanR * 1.45, spanR * 0.95, 0, 0, Math.PI * 2);
      ctx.fill();

      for (let i = 0; i < 18; i++) {
        const ang = i * 1.9 + timeSec * 0.18;
        const rad = spanR * (0.2 + ((i * 29) % 100) / 110);
        const px = fx + Math.cos(ang) * rad;
        const py = fy + Math.sin(ang) * rad * 0.56 - ((timeSec * 12 + i * 19) % 28);
        const tw = 0.4 + 0.6 * Math.abs(Math.sin(timeSec * 3.6 + i));
        ctx.strokeStyle = `rgba(232, 248, 255, ${tw * 0.85})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(px - 3.5, py);
        ctx.lineTo(px + 3.5, py);
        ctx.moveTo(px, py - 3.5);
        ctx.lineTo(px, py + 3.5);
        ctx.stroke();
      }
    } else if (eff === 'heat_shimmer') {
      // Warm amber solar haze & wavy rising heat shimmer lines over the crops!
      const heatGrad = ctx.createRadialGradient(fx, fy - vp.scale, spanR * 0.1, fx, fy, spanR * 1.5);
      heatGrad.addColorStop(0, 'rgba(255, 162, 62, 0.22)');
      heatGrad.addColorStop(1, 'rgba(255, 180, 90, 0)');
      ctx.fillStyle = heatGrad;
      ctx.beginPath();
      ctx.arc(fx, fy, spanR * 1.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 224, 152, 0.48)';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 9; i++) {
        const bx = fx + (i - 4) * spanR * 0.24;
        const phase = (timeSec * 0.55 + i * 0.23) % 1;
        const by = fy + spanR * 0.22 - phase * spanR * 0.9;
        ctx.globalAlpha = Math.sin(phase * Math.PI) * 0.72;
        ctx.beginPath();
        ctx.moveTo(bx - 12, by);
        ctx.quadraticCurveTo(bx, by - 5 + Math.sin(timeSec * 5 + i) * 3, bx + 12, by);
        ctx.stroke();
      }
    } else if (eff === 'soggy_mist') {
      // Soft rolling damp mist clouds hovering over the wet meadow
      for (let i = 0; i < 7; i++) {
        const mx = fx + Math.sin(timeSec * 0.28 + i * 1.4) * spanR * 0.85;
        const my = fy + Math.cos(timeSec * 0.22 + i * 1.9) * spanR * 0.42;
        const mr = spanR * (0.42 + (i % 3) * 0.12);
        const g = ctx.createRadialGradient(mx, my, mr * 0.1, mx, my, mr);
        g.addColorStop(0, 'rgba(182, 206, 222, 0.22)');
        g.addColorStop(1, 'rgba(182, 206, 222, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(mx, my, mr, mr * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}

/**
 * Festive Midnight Starburst Fireworks rendered during the special 1-hour
 * New Year's Randomization Window (Jan 1 · 12:00 AM – 12:59 AM)!
 */
export function renderNewYearsRolloverFireworks(ctx, vp, timeSec = 0) {
  const cssW = vp.canvasW || vp.width || 1200;
  const cssH = vp.canvasH || vp.height || 675;
  const palettes = [
    ['#ffe066', '#ff9f43', '#fff7d6'],
    ['#7ef5c8', '#38d39f', '#e0fff4'],
    ['#ff8fb8', '#ff5e8a', '#ffe3ee'],
    ['#92d4ff', '#4da8ff', '#e8f6ff'],
  ];
  ctx.save();
  for (let b = 0; b < 5; b++) {
    const period = 2.6 + (b % 3) * 0.45;
    const life = ((timeSec + b * 0.72) % period) / period;
    const cycleNum = Math.floor((timeSec + b * 0.72) / period);
    const bx = cssW * (0.16 + (((b * 37 + cycleNum * 19) % 68) / 100));
    const by = cssH * (0.14 + (((b * 23 + cycleNum * 13) % 28) / 100));
    const cols = palettes[(b + cycleNum) % palettes.length];
    const maxR = Math.min(cssW, cssH) * (0.065 + (b % 2) * 0.024);

    if (life < 0.86) {
      const p = life / 0.86;
      const ease = 1 - Math.pow(1 - p, 2.6);
      const alpha = p < 0.15 ? p / 0.15 : Math.max(0, 1 - (p - 0.15) / 0.85);
      // Soft halo flash at burst center
      if (p < 0.32) {
        const g = ctx.createRadialGradient(bx, by, 1, bx, by, maxR * 0.85);
        g.addColorStop(0, `rgba(255, 246, 200, ${(1 - p / 0.32) * 0.45})`);
        g.addColorStop(1, 'rgba(255, 246, 200, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, maxR * 0.85, 0, Math.PI * 2);
        ctx.fill();
      }
      const rays = 14;
      for (let r = 0; r < rays; r++) {
        const ang = (r / rays) * Math.PI * 2 + b * 0.4;
        const dist = maxR * ease;
        const drop = p * p * 18;
        const px = bx + Math.cos(ang) * dist;
        const py = by + Math.sin(ang) * dist + drop;
        const tx = bx + Math.cos(ang) * Math.max(0, dist - 10);
        const ty = by + Math.sin(ang) * Math.max(0, dist - 10) + drop * 0.75;
        ctx.globalAlpha = alpha * 0.92;
        ctx.strokeStyle = cols[r % cols.length];
        ctx.lineWidth = 1.8 * (1 - p * 0.5);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(px, py);
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(px, py, 1.8 * (1 - p * 0.45), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

/**
 * Returns the world position `[x, y]` of an active crackling campfire/bonfire on the parcel (if lit),
 * so farmers can gather around to roast s'mores, warm their hands, chat, or share a romantic moment!
 */
export function getActiveCampfirePos(parcel, activeEvent) {
  if (!parcel || !activeEvent) return null;
  if (activeEvent.id === 'harvest_moon' || activeEvent.id === 'harvest_supper') {
    return findDryMeadowClearing(parcel, 'bonfire', parcel.mirrored ? 1 : -1);
  }
  return null;
}

/**
 * Live Village Pie Baker stroll during Scarecrow & Cider Fair / Harvest Supper.
 * Returns `{ pos, walking }` so townsfolk & farmers can receive a happy slice of pie!
 */
export function getActivePieBakerPos(parcel, activeEvent, timeSec = 0) {
  if (!parcel || !activeEvent) return null;
  if (activeEvent.id !== 'harvest_moon' && activeEvent.id !== 'harvest_supper') return null;
  const speed = activeEvent.id === 'harvest_moon' ? 0.96 : 0.9;
  const phase = activeEvent.id === 'harvest_moon' ? 0.22 : 0.3;
  const baker = evaluateVisitorAlongRoad(parcel, timeSec, { speed, phase });
  if (!baker?.pos) return null;
  return { pos: [baker.pos[0], baker.pos[1]], walking: Boolean(baker.walking) };
}

/**
 * Clickable / followable holiday & guest characters currently on the parcel
 * (Village Pie Baker, Bell Ringer, Peddler, Postman, etc.).
 */
export function getFollowableEventGuests(parcel, activeEvent, timeSec = 0) {
  if (!parcel || !activeEvent) return [];
  const id = activeEvent.id;
  const guests = [];
  const pushRoad = (key, name, icon, speed, phase) => {
    const st = evaluateVisitorAlongRoad(parcel, timeSec, { speed, phase });
    if (!st?.pos) return;
    guests.push({
      key,
      name,
      icon,
      pos: [st.pos[0], st.pos[1], st.pos[2] || 0],
      walking: Boolean(st.walking),
    });
  };

  if (id === 'harvest_moon' || id === 'harvest_supper') {
    const baker = getActivePieBakerPos(parcel, activeEvent, timeSec);
    if (baker?.pos) {
      guests.push({
        key: 'pie_baker',
        name: 'Village Pie Baker',
        icon: '🥧',
        pos: [baker.pos[0], baker.pos[1], 0],
        walking: Boolean(baker.walking),
      });
    }
  }
  if (id === 'new_years_dawn') pushRoad('bell_ringer', 'Bell Ringer', '🔔', 0.94, 0.24);
  if (id === 'maypole_day' || id === 'blossom_festival') pushRoad('lute_bard', 'Lute Bard', '🎶', 0.94, id === 'maypole_day' ? 0.31 : 0.28);
  if (id === 'traveling_merchant') {
    pushRoad('peddler', 'Traveling Peddler', '🧳', 1.0, 0.16);
    const pony = evaluateVisitorAlongRoad(parcel, timeSec, { speed: 1.0, phase: 0.16, trailBehind: 1.65 });
    if (pony?.pos) {
      guests.push({
        key: 'pack_pony',
        name: 'Pack Pony',
        icon: '🐴',
        pos: [pony.pos[0], pony.pos[1], pony.pos[2] || 0],
        walking: Boolean(pony.walking),
      });
    }
  }
  if (id === 'village_postman') pushRoad('postman', 'Village Postman', '✉️', 1.18, 0.18);
  if (id === 'woodland_herbalist') pushRoad('herbalist', 'Woodland Herbalist', '🌿', 0.9, 0.27);
  if (id === 'stargazer_visit') pushRoad('stargazer', 'Stargazer', '🔭', 0.88, 0.34);
  if (id === 'kite_day') {
    const { makerPos } = getKiteFieldAnchors(parcel);
    if (makerPos) {
      guests.push({ key: 'kite_maker', name: 'Kite Maker', icon: '🪁', pos: [makerPos[0], makerPos[1], 0], walking: false });
    }
  }
  if (id === 'meadow_painter') {
    const paintPos = findDryMeadowClearing(parcel, 'painter', parcel.mirrored ? 1 : -1);
    if (paintPos) {
      guests.push({ key: 'meadow_painter', name: 'Meadow Painter', icon: '🎨', pos: [paintPos[0], paintPos[1], 0], walking: false });
    }
  }
  return guests;
}

/**
 * Scarecrow & Cider Fair booth position — dry meadow clearing near the Farm Stand / bonfire.
 */
export function getActiveCiderStandPos(parcel, activeEvent) {
  if (!parcel || !activeEvent || activeEvent.id !== 'harvest_moon') return null;
  const firePos = findDryMeadowClearing(parcel, 'bonfire', parcel.mirrored ? 1 : -1);
  const standSide = parcel.mirrored ? -1 : 1;
  let ciderPos = findDryMeadowClearing(parcel, 'cider_stand', standSide);
  if (!ciderPos) return null;
  // Prefer a clearing that isn't stacked on the bonfire; retry opposite side once if needed
  if (firePos && Math.hypot(ciderPos[0] - firePos[0], ciderPos[1] - firePos[1]) < 5.2) {
    const alt = findDryMeadowClearing(parcel, 'cider_stand_alt', -standSide);
    if (alt && Math.hypot(alt[0] - firePos[0], alt[1] - firePos[1]) >= 5.2) ciderPos = alt;
  }
  // Nudge toward the Farm Stand when possible so the fair feels like one market cluster
  const fs = parcel.farmstand?.position;
  if (fs) {
    const toward = [ciderPos[0] * 0.72 + fs[0] * 0.28, ciderPos[1] * 0.72 + fs[1] * 0.28];
    if (!isPointInWater(parcel.creek, toward, 2.2)) ciderPos = toward;
  }
  return ciderPos;
}
