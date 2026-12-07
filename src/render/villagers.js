import { createRng } from '../core/prng.js';
import { isPointInPond, isPointInWater } from '../generator/validate.js';

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function localToWorld2D(origin, heading, [lx, ly]) {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  return [origin[0] + lx * c - ly * s, origin[1] + lx * s + ly * c];
}

function worldDirToScreen(dx, dy) {
  const sx = 0.866 * dx - 0.5 * dy;
  const toward = 0.5 * dx + 0.866 * dy;
  return {
    facing: sx >= -0.02 ? 1 : -1,
    screenHeading: Math.atan2(toward, sx),
  };
}

export const VILLAGER_CAST = [
  {
    id: 'maya',
    name: 'Maya',
    coat: [96, 146, 114],
    shirt: [244, 236, 222],
    pants: [64, 72, 86],
    skin: [216, 162, 126],
    hair: [44, 30, 26],
    hat: [188, 78, 62],
    hatStyle: 'beret',
    bagColor: [218, 176, 118],
    umbrellaColor: [214, 82, 74],
  },
  {
    id: 'theo',
    name: 'Theo',
    coat: [58, 84, 124],
    shirt: [238, 226, 200],
    pants: [78, 66, 56],
    skin: [242, 200, 170],
    hair: [158, 114, 68],
    hat: [92, 74, 58],
    hatStyle: 'cap',
    bagColor: [198, 158, 106],
    umbrellaColor: [68, 142, 188],
  },
  {
    id: 'nora',
    name: 'Nora',
    coat: [232, 182, 74],
    shirt: [252, 246, 236],
    pants: [86, 108, 92],
    skin: [246, 206, 182],
    hair: [148, 66, 42],
    hat: [234, 206, 142],
    hatStyle: 'sunhat',
    bagColor: [226, 192, 134],
    umbrellaColor: [238, 168, 56],
  },
  {
    id: 'julian',
    name: 'Julian',
    coat: [154, 56, 68],
    shirt: [240, 232, 218],
    pants: [58, 62, 74],
    skin: [148, 98, 72],
    hair: [34, 26, 24],
    hat: [74, 78, 88],
    hatStyle: 'cap',
    bagColor: [208, 166, 112],
    umbrellaColor: [84, 158, 114],
  },
  {
    id: 'clara',
    name: 'Clara',
    coat: [146, 118, 178],
    shirt: [248, 242, 236],
    pants: [68, 74, 92],
    skin: [248, 212, 188],
    hair: [212, 174, 96],
    hat: [188, 146, 214],
    hatStyle: 'beanie',
    bagColor: [222, 184, 126],
    umbrellaColor: [164, 112, 206],
  },
  {
    id: 'kenji',
    name: 'Kenji',
    coat: [108, 126, 76],
    shirt: [246, 244, 238],
    pants: [60, 66, 74],
    skin: [234, 194, 160],
    hair: [32, 30, 36],
    hat: [74, 88, 62],
    hatStyle: 'none',
    bagColor: [212, 172, 118],
    umbrellaColor: [56, 152, 146],
  },
  {
    id: 'elena',
    name: 'Elena',
    coat: [212, 108, 84],
    shirt: [250, 240, 224],
    pants: [72, 68, 66],
    skin: [204, 152, 118],
    hair: [78, 44, 30],
    hat: [232, 202, 138],
    hatStyle: 'sunhat',
    bagColor: [224, 184, 128],
    umbrellaColor: [226, 114, 142],
  },
  {
    id: 'otis',
    name: 'Otis',
    coat: [188, 134, 58],
    shirt: [242, 236, 224],
    pants: [66, 62, 58],
    skin: [238, 196, 168],
    hair: [198, 200, 206],
    hat: [102, 82, 64],
    hatStyle: 'beret',
    bagColor: [204, 162, 108],
    umbrellaColor: [104, 126, 168],
  },
];

const villagerRouteCache = new WeakMap();

/**
 * Builds a dry, bridge-aware, pond-safe walking route from the parcel's off-screen entrance road
 * directly to the front counter of the Farm Stand!
 */
export function buildVillagerStandRoute(parcel) {
  const cached = villagerRouteCache.get(parcel);
  if (cached) return cached;

  const stand = parcel?.farmstand || parcel?.objects?.find((o) => o.assetId === 'farmstand_timber');
  if (!stand || !stand.position) return null;

  const b = parcel?.bounds || { minX: -32, maxX: 32, minY: -21, maxY: 21 };
  const isOut = (pt) => pt[0] < b.minX - 2 || pt[0] > b.maxX + 2 || pt[1] < b.minY - 2 || pt[1] > b.maxY + 2;

  // 1. Find off-screen entrance path oriented outer -> inner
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
  if (!entryPts || entryPts.length < 2) return null;

  // Start cleanly just outside the viewport edge (~10m past bounds)
  const trimmed = [];
  for (let i = 0; i < entryPts.length; i++) {
    const pt = entryPts[i];
    const farOut = pt[0] < b.minX - 11 || pt[0] > b.maxX + 11 || pt[1] < b.minY - 11 || pt[1] > b.maxY + 11;
    if (!farOut || trimmed.length > 0 || i === entryPts.length - 1) {
      trimmed.push([pt[0], pt[1], 0, 0]);
    }
  }
  if (trimmed.length >= 2 && !isOut(trimmed[0])) {
    const p0 = entryPts[0];
    const p1 = trimmed[0];
    const dx = p0[0] - p1[0];
    const dy = p0[1] - p1[1];
    const len = Math.hypot(dx, dy) || 1;
    trimmed.unshift([p1[0] + (dx / len) * 9, p1[1] + (dy / len) * 9, 0, 0]);
  }

  // 2. Pick a dry browsing spot directly in front of the Farm Stand counter!
  const sh = stand.heading ?? 0;
  const candLocal = [
    [0, 1.55],
    [0, -1.55],
    [1.65, 0.45],
    [-1.65, 0.45],
  ];
  let browsePt = localToWorld2D(stand.position, sh, candLocal[0]);
  for (const loc of candLocal) {
    const wp = localToWorld2D(stand.position, sh, loc);
    if (!isPointInWater(parcel.creek, wp, 0.65) && !isPointInPond(parcel, wp[0], wp[1], 0.6)) {
      browsePt = wp;
      break;
    }
  }

  // 3. Decide whether stand is on the SAME side of the creek as the entrance road, or ACROSS the bridge!
  const creek = parcel.creek;
  const bridge = parcel.bridge;
  const isEW = creek?.orientation === 'ew';
  const bPos = bridge?.position || [0, 0];
  const sideOf = (pt) => (isEW ? pt[1] - bPos[1] : pt[0] - bPos[0]);

  const entrySide = sideOf(trimmed[0]);
  const standSide = sideOf(browsePt);

  const pts = [];
  const pushSafe = (pt) => {
    const prev = pts[pts.length - 1];
    if (prev && Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) < 0.22) return;
    if (prev && !prev[3] && !pt[3] && parcel.pond?.center) {
      const mx = (prev[0] + pt[0]) * 0.5;
      const my = (prev[1] + pt[1]) * 0.5;
      if (isPointInPond(parcel, mx, my, 0.9)) {
        const dx = pt[0] - prev[0];
        const dy = pt[1] - prev[1];
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const pad = Math.max(parcel.pond.rx || 3.6, parcel.pond.ry || 3.0) + 1.4;
        const c1 = [parcel.pond.center[0] + nx * pad, parcel.pond.center[1] + ny * pad, 0, 0];
        const c2 = [parcel.pond.center[0] - nx * pad, parcel.pond.center[1] - ny * pad, 0, 0];
        const d1 = Math.hypot(c1[0] - mx, c1[1] - my);
        const d2 = Math.hypot(c2[0] - mx, c2[1] - my);
        pts.push(d1 <= d2 ? c1 : c2);
      }
    }
    pts.push(pt);
  };

  if (entrySide * standSide >= -0.25 || !bridge?.landingWest || !bridge?.landingEast) {
    // Same side of creek: follow entrance road up to the closest point to the Farm Stand, then walk to counter!
    let bestI = trimmed.length - 1;
    let bestD = Infinity;
    for (let i = 0; i < trimmed.length; i++) {
      const d = Math.hypot(trimmed[i][0] - browsePt[0], trimmed[i][1] - browsePt[1]);
      if (d < bestD) {
        bestD = d;
        bestI = i;
      }
    }
    for (let i = 0; i <= bestI; i++) pushSafe(trimmed[i]);
    pushSafe([browsePt[0], browsePt[1], 0, 0]);
  } else {
    // Opposite side of creek: follow entrance road -> arched bridge -> Farm Stand counter!
    const wL = bridge.landingWest;
    const eL = bridge.landingEast;
    const entryEnd = trimmed[trimmed.length - 1];
    const dW = Math.hypot(entryEnd[0] - wL[0], entryEnd[1] - wL[1]);
    const dE = Math.hypot(entryEnd[0] - eL[0], entryEnd[1] - eL[1]);
    const firstL = dW <= dE ? wL : eL;
    const secondL = dW <= dE ? eL : wL;
    for (const p of trimmed) pushSafe(p);
    pushSafe([firstL[0], firstL[1], 0, 0]);
    pushSafe([(firstL[0] + secondL[0]) * 0.5, (firstL[1] + secondL[1]) * 0.5, 0.52, 1]);
    pushSafe([secondL[0], secondL[1], 0, 0]);
    pushSafe([browsePt[0], browsePt[1], 0, 0]);
  }

  const segLens = [];
  let totalDist = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    segLens.push(d);
    totalDist += d;
  }

  const faceDx = stand.position[0] - browsePt[0];
  const faceDy = stand.position[1] - browsePt[1];
  const browseDir = worldDirToScreen(faceDx, faceDy);

  const built = {
    pts,
    segLens,
    totalDist,
    browsePt,
    browseDir,
    standPos: stand.position,
  };
  villagerRouteCache.set(parcel, built);
  return built;
}

function sampleRoute(route, dist, forward) {
  let rem = Math.max(0, Math.min(route.totalDist, dist));
  let idx = 0;
  while (idx < route.segLens.length - 1 && rem > route.segLens[idx]) {
    rem -= route.segLens[idx];
    idx++;
  }
  const len = route.segLens[idx] || 1;
  const f = Math.max(0, Math.min(1, rem / len));
  const a = route.pts[idx];
  const b = route.pts[idx + 1] || a;
  const x = lerp(a[0], b[0], f);
  const y = lerp(a[1], b[1], f);
  const z = lerp(a[2] || 0, b[2] || 0, f);
  const dx = forward ? b[0] - a[0] : a[0] - b[0];
  const dy = forward ? b[1] - a[1] : a[1] - b[1];
  const dir = worldDirToScreen(dx, dy);
  return {
    pos: [x, y, z],
    facing: dir.facing,
    screenHeading: dir.screenHeading,
    isBridge: !!(a[3] || b[3] || z > 0.14),
  };
}

/**
 * Evaluates visiting Low-Poly 3D townsfolk strolling in from the off-screen entrance road,
 * browsing & buying fresh goods at the Farm Stand, and walking back off-screen with a shopping bag!
 */
export function evaluateParcelVillagers(parcel, timeSec = 0, options = {}) {
  const { nightSleep = false, weather = 'clear', hasStock = true, farmerStates = null } = options;
  if (nightSleep) return [];
  const route = buildVillagerStandRoute(parcel);
  if (!route || route.totalDist < 2) return [];

  const rng = createRng(`${parcel.seed}:villager-slots`);
  const slotCount = 2;
  const out = [];

  for (let slot = 0; slot < slotCount; slot++) {
    const speed = 1.18 + rng() * 0.14;
    const legSec = Math.max(10.0, route.totalDist / speed);
    const browseDur = 5.4;
    // Stocked stands & clear days draw more frequent shoppers!
    const awayDur = weather === 'rain' || weather === 'snow' ? 68.0 : hasStock ? 38.0 : 54.0;
    const cycleSec = legSec + browseDur + legSec + awayDur;
    const phaseOff = slot === 0 ? 0.04 * cycleSec : 0.54 * cycleSec;

    const absT = Math.max(0, timeSec + phaseOff);
    const visitCycle = Math.floor(absT / cycleSec);
    const t = absT % cycleSec;

    if (t >= legSec * 2 + browseDur) continue; // Currently away off-screen

    // Pick a distinct townsfolk character deterministically for this visit cycle!
    const castIdx = Math.abs((visitCycle * 3 + slot * 5 + Math.floor(rng() * 8)) % VILLAGER_CAST.length);
    const villager = VILLAGER_CAST[castIdx];
    const visitKey = `${parcel.seed}:v${slot}:${visitCycle}`;

    let phase = 'walking_in';
    let dist = 0;
    let forward = true;
    let walking = true;
    let carryingBag = false;
    let purchaseReady = false;

    if (t < legSec) {
      phase = 'walking_in';
      dist = (t / legSec) * route.totalDist;
      forward = true;
      walking = true;
    } else if (t < legSec + browseDur) {
      phase = 'browsing';
      dist = route.totalDist;
      forward = true;
      walking = false;
      const browseProg = (t - legSec) / browseDur;
      purchaseReady = browseProg >= 0.72;
      carryingBag = browseProg >= 0.72;
    } else {
      phase = 'walking_out';
      dist = (1 - (t - legSec - browseDur) / legSec) * route.totalDist;
      forward = false;
      walking = true;
      carryingBag = true;
      purchaseReady = true;
    }

    const sampled = sampleRoute(route, dist, forward);
    const dir = walking ? { facing: sampled.facing, screenHeading: sampled.screenHeading } : route.browseDir;
    // Cheerfully wave hello whenever passing near an outdoor farmer along the lane or stand!
    let waving = false;
    if (Array.isArray(farmerStates) && farmerStates.length > 0) {
      for (const fst of farmerStates) {
        if (!fst || !fst.visible || fst.indoors) continue;
        const df = Math.hypot(fst.pos[0] - sampled.pos[0], fst.pos[1] - sampled.pos[1]);
        if (df <= 3.35) {
          waving = true;
          break;
        }
      }
    }
    // Check if villager just stepped right onto a fresh dog/cat poop pile -> instant mad reaction!
    const activePoops = Array.isArray(options.petPoops) ? options.petPoops : [];
    let steppedInPoop = false;
    if (walking && !sampled.isBridge && activePoops.length > 0) {
      for (const pp of activePoops) {
        if (!pp || !pp.pos) continue;
        if (Math.hypot(sampled.pos[0] - pp.pos[0], sampled.pos[1] - pp.pos[1]) <= 1.05) {
          steppedInPoop = true;
          break;
        }
      }
    }
    out.push({
      slot,
      visitKey,
      visitCycle,
      villager,
      phase,
      pos: sampled.pos,
      facing: dir.facing,
      screenHeading: dir.screenHeading,
      isBridge: sampled.isBridge,
      walking,
      walkCycle: walking ? timeSec * 5.8 + slot * 3.1 : 0,
      carryingBag,
      purchaseReady,
      waving: steppedInPoop ? false : waving,
      steppedInPoop,
      hasUmbrella: weather === 'rain',
      standPos: route.standPos,
    });
  }

  return out;
}
