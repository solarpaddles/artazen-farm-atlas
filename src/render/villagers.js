import { createRng } from '../core/prng.js';
import { isPointInPond, isPointInWater } from '../generator/validate.js';
import {
  buildFarmDanceVenues,
  findFishingSpot,
  findFishingSpots,
  findRiversideBench,
  noteBenchSeatClaims,
  pointHitsCottage,
  pushOutOfCottage,
  segmentHitsCottage,
} from './farmers.js';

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

function distToSegment2D(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const l2 = vx * vx + vy * vy;
  if (l2 < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / l2));
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

/**
 * Returns the minimum distance in meters from `pt` to ANY path segment on `parcel`.
 */
export function minDistToAnyPath(parcel, pt) {
  let best = Infinity;
  for (const p of parcel?.paths || []) {
    const s = p.samples || [];
    for (let i = 0; i < s.length - 1; i++) {
      const d = distToSegment2D(pt[0], pt[1], s[i][0], s[i][1], s[i + 1][0], s[i + 1][1]);
      if (d < best) best = d;
    }
    if (s.length === 1) {
      const d = Math.hypot(pt[0] - s[0][0], pt[1] - s[0][1]);
      if (d < best) best = d;
    }
  }
  return best;
}

function isInsideFarmAreaMargin(fa, pt, pad = 2.0) {
  if (!fa || !fa.center) return false;
  const h = fa.heading || 0;
  const dx = pt[0] - fa.center[0];
  const dy = pt[1] - fa.center[1];
  const c = Math.cos(-h);
  const s = Math.sin(-h);
  const lx = dx * c - dy * s;
  const ly = dx * s + dy * c;
  return Math.abs(lx) < (fa.width || 6) * 0.5 + pad && Math.abs(ly) < (fa.depth || 6) * 0.5 + pad;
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
const picnicSpotCache = new WeakMap();
const dogVisitRouteCache = new WeakMap(); // parcel -> Map<visitKey, { subRoute, petId, petPos, standPt }>
const villagerPetCuddlesByParcel = new WeakMap(); // parcel -> Array<{ petId, farmerPos, farmerName, phase, progress }>
const villagerPoopMadCache = new WeakMap(); // parcel -> Map<visitKey, madUntilSec>
const visitFishSpotCache = new WeakMap(); // parcel -> Map<visitKey, spotId>
const visitPicnicSpotCache = new WeakMap(); // parcel -> Map<visitKey, spotIdx>
const visitBenchSeatCache = new WeakMap(); // parcel -> Map<visitKey, 'left'|'right'>
const visitSquarePlanCache = new WeakMap(); // parcel -> Map<visitKey, { activity, spotIdx }>
const activeCastByParcel = new WeakMap(); // visitKey -> cast index, or null once off-screen
const treeObsCache = new WeakMap();
const lastWavingHintsByParcel = new WeakMap(); // parcel -> waving visitor hints for farmer reciprocal greets

/**
 * Returns active villager-to-pet cuddle holds on a parcel so `evaluateParcelPets`
 * immediately stops the pet, sits it happily facing the villager, and prevents ghost petting!
 */
export function getActiveVillagerPetCuddles(parcel) {
  return villagerPetCuddlesByParcel.get(parcel) || [];
}

/** Prior-frame waving visitors (pos + cast id) so farmers can pause & greet them back. */
export function getLastWavingVillagerHints(parcel) {
  return lastWavingHintsByParcel.get(parcel) || [];
}

const TREE_ASSET_RADII = {
  tree_oak: 1.05,
  tree_pine: 1.02,
  tree_willow: 1.12,
  tree_apple: 0.88,
};

function getParcelTrees(parcel) {
  let cached = treeObsCache.get(parcel);
  if (cached) return cached;
  cached = [];
  for (const obj of parcel?.objects || []) {
    const baseR = TREE_ASSET_RADII[obj.assetId];
    if (!baseR || !obj.position) continue;
    cached.push({
      x: obj.position[0],
      y: obj.position[1],
      r: baseR * Math.max(0.85, Math.min(1.25, obj.scale ?? 1)),
    });
  }
  treeObsCache.set(parcel, cached);
  return cached;
}

function pointHitsAnyTree(parcel, pt, extraPad = 0.05) {
  for (const tr of getParcelTrees(parcel)) {
    if (Math.hypot(pt[0] - tr.x, pt[1] - tr.y) < tr.r + extraPad) return tr;
  }
  return null;
}

function segmentHitsAnyTree(parcel, a, b, extraPad = 0.08) {
  const trees = getParcelTrees(parcel);
  for (const tr of trees) {
    if (distToSegment2D(tr.x, tr.y, a[0], a[1], b[0], b[1]) < tr.r + extraPad) return tr;
  }
  return null;
}

const standObbCache = new WeakMap();

function getFarmstandOBB(parcel) {
  if (!parcel) return null;
  if (standObbCache.has(parcel)) return standObbCache.get(parcel);
  const st =
    parcel.farmstand ||
    parcel.objects?.find((o) => o.assetId === 'farmstand_timber' || o.assetId === 'farmstand_wood') ||
    null;
  if (!st || !st.position) {
    standObbCache.set(parcel, null);
    return null;
  }
  const h = st.heading ?? 0;
  const cosP = Math.cos(h);
  const sinP = Math.sin(h);
  const shiftY = 0.04;
  const obb = {
    cx: st.position[0] - shiftY * sinP,
    cy: st.position[1] + shiftY * cosP,
    cosH: Math.cos(-h),
    sinH: Math.sin(-h),
    cosP,
    sinP,
    hw: 1.48 + 0.32,
    hd: 0.66 + 0.28,
  };
  standObbCache.set(parcel, obb);
  return obb;
}

function pointHitsFarmstand(parcel, pt, extraPad = 0.04) {
  const obb = getFarmstandOBB(parcel);
  if (!obb || !pt) return null;
  const dx = pt[0] - obb.cx;
  const dy = pt[1] - obb.cy;
  const u = dx * obb.cosH - dy * obb.sinH;
  const v = dx * obb.sinH + dy * obb.cosH;
  if (Math.abs(u) < obb.hw + extraPad && Math.abs(v) < obb.hd + extraPad) return obb;
  return null;
}

function segmentHitsFarmstand(parcel, a, b, extraPad = 0.06) {
  const obb = getFarmstandOBB(parcel);
  if (!obb || !a || !b) return null;
  const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const steps = Math.max(6, Math.ceil(dist * 3.0));
  for (let i = 1; i < steps; i++) {
    const f = i / steps;
    const px = a[0] + (b[0] - a[0]) * f;
    const py = a[1] + (b[1] - a[1]) * f;
    if (pointHitsFarmstand(parcel, [px, py], extraPad)) return obb;
  }
  return null;
}

function pushOutOfFarmstand(parcel, pt) {
  const obb = pointHitsFarmstand(parcel, pt, 0.02);
  if (!obb) return pt;
  const dx = pt[0] - obb.cx;
  const dy = pt[1] - obb.cy;
  const u = dx * obb.cosH - dy * obb.sinH;
  const v = dx * obb.sinH + dy * obb.cosH;
  const penU = obb.hw + 0.08 - Math.abs(u);
  const penV = obb.hd + 0.08 - Math.abs(v);
  let nu = u;
  let nv = v;
  if (penU < penV) nu = (u >= 0 ? 1 : -1) * (obb.hw + 0.12);
  else nv = (v >= 0 ? 1 : -1) * (obb.hd + 0.12);
  return [obb.cx + nu * obb.cosP - nv * obb.sinP, obb.cy + nu * obb.sinP + nv * obb.cosP, pt[2] || 0, pt[3] || 0];
}

/**
 * Finds an open-grass meadow clearing suitable for a visitor picnic:
 *  - Strictly OFF ALL paths (`minDistToAnyPath >= 2.75 m`)
 *  - Strictly dry (well away from creek & pond)
 *  - Outside every fenced/walled `farmArea` enclosure
 *  - Clear of all buildings, trees, rocks, bushes, crops, hives, benches & bridges
 */
/**
 * Finds up to `maxCount` scenic open-grass picnic clearings (well clear of paths, buildings & water).
 * Used for everyday single picnic spots AND Scarecrow & Cider Fair multi-blanket meadows!
 */
export function findOpenPicnicSpots(parcel, maxCount = 1) {
  if (!parcel) return [];
  const cacheKey = Math.max(1, Math.min(6, Math.round(maxCount) || 1));
  let cacheMap = picnicSpotCache.get(parcel);
  if (!cacheMap || !(cacheMap instanceof Map)) {
    cacheMap = new Map();
    picnicSpotCache.set(parcel, cacheMap);
  }
  if (cacheMap.has(cacheKey)) return cacheMap.get(cacheKey);

  const b = parcel.bounds || { minX: -32, maxX: 32, minY: -21, maxY: 21 };
  const standPos =
    parcel.farmstand?.position ||
    parcel.objects?.find((o) => o.assetId === 'farmstand_timber')?.position ||
    [0, 0];
  const creek = parcel.creek;
  const bridge = parcel.bridge;
  const isEW = creek?.orientation === 'ew';
  const bPos = bridge?.position || [0, 0];
  const sideOf = (pt) => (isEW ? pt[1] - bPos[1] : pt[0] - bPos[0]);
  const standSide = sideOf(standPos);

  const bigBuildings = new Set([
    'cottage_farmhouse',
    'barn_timber',
    'greenhouse_glass',
    'mill_water',
    'farmstand_timber',
    'coop_chicken',
  ]);

  const candidates = [];

  for (const minPathDist of [2.95, 2.55, 2.2]) {
    for (let x = b.minX + 4.0; x <= b.maxX - 4.0; x += 2.0) {
      for (let y = b.minY + 3.6; y <= b.maxY - 3.6; y += 2.0) {
        const pt = [x, y];
        if (isPointInWater(creek, pt, 2.4)) continue;
        if (isPointInPond(parcel, x, y, 2.4)) continue;

        const pathDist = minDistToAnyPath(parcel, pt);
        if (pathDist < minPathDist) continue;

        let blocked = false;
        for (const fa of parcel.farmAreas || []) {
          if (isInsideFarmAreaMargin(fa, pt, 2.25)) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;

        if (bridge) {
          for (const bp of [bridge.position, bridge.landingWest, bridge.landingEast]) {
            if (bp && Math.hypot(x - bp[0], y - bp[1]) < 3.4) {
              blocked = true;
              break;
            }
          }
          if (blocked) continue;
        }

        let minObjDist = Infinity;
        for (const obj of parcel.objects || []) {
          if (!obj.position) continue;
          const d = Math.hypot(x - obj.position[0], y - obj.position[1]);
          const minReq = bigBuildings.has(obj.assetId)
            ? 4.4
            : obj.assetId?.startsWith('tree_')
              ? 2.85
              : obj.assetId === 'wall_stone' || obj.assetId === 'fence_timber'
                ? 2.2
                : 2.35;
          if (d < minReq) {
            blocked = true;
            break;
          }
          if (d < minObjDist) minObjDist = d;
        }
        if (blocked) continue;

        const dStand = Math.hypot(x - standPos[0], y - standPos[1]);
        if (dStand < 4.0) continue;
        const sameBank = sideOf(pt) * standSide >= 0 ? 1 : 0;
        // Prefer scenic open meadow on the same side of the creek, comfortably 6–15m from the Stand!
        const distScore = -Math.abs(dStand - 9.5) * 0.45;
        const openScore = Math.min(pathDist, 7.0) * 0.65 + Math.min(minObjDist, 6.0) * 0.55;
        const score = sameBank * 6.5 + openScore + distScore;
        candidates.push({
          pos: [x, y, 0],
          radius: 1.55,
          pathClearance: pathDist,
          score,
        });
      }
    }
    if (candidates.length >= cacheKey * 4) break;
  }

  candidates.sort((a, b) => b.score - a.score);
  const picked = [];
  for (const c of candidates) {
    if (picked.some((p) => Math.hypot(p.pos[0] - c.pos[0], p.pos[1] - c.pos[1]) < 5.4)) continue;
    picked.push({ pos: c.pos, radius: c.radius, pathClearance: c.pathClearance });
    if (picked.length >= cacheKey) break;
  }

  cacheMap.set(cacheKey, picked);
  return picked;
}

export function findOpenPicnicSpot(parcel) {
  return findOpenPicnicSpots(parcel, 1)[0] || null;
}

function buildPolylineMetrics(pts) {
  const segLens = [];
  let totalDist = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    segLens.push(d);
    totalDist += d;
  }
  return { pts, segLens, totalDist };
}

function pushSafePoint(pts, pt, parcel) {
  const safePt = pt[3] ? pt : pushOutOfCottage(parcel, pushOutOfFarmstand(parcel, pt));
  const prev = pts[pts.length - 1];
  if (prev && Math.hypot(safePt[0] - prev[0], safePt[1] - prev[1]) < 0.22) return;
  if (prev && !prev[3] && !safePt[3] && parcel?.pond?.center) {
    const mx = (prev[0] + safePt[0]) * 0.5;
    const my = (prev[1] + safePt[1]) * 0.5;
    if (isPointInPond(parcel, mx, my, 0.95)) {
      const dx = safePt[0] - prev[0];
      const dy = safePt[1] - prev[1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const pad = Math.max(parcel.pond.rx || 3.6, parcel.pond.ry || 3.0) + 1.45;
      const c1 = [parcel.pond.center[0] + nx * pad, parcel.pond.center[1] + ny * pad, 0, 0];
      const c2 = [parcel.pond.center[0] - nx * pad, parcel.pond.center[1] - ny * pad, 0, 0];
      const d1 = Math.hypot(c1[0] - mx, c1[1] - my);
      const d2 = Math.hypot(c2[0] - mx, c2[1] - my);
      pts.push(d1 <= d2 ? c1 : c2);
    }
  }
  pts.push(safePt);
}

function creekSideAt(creek, pt) {
  if (!creek?.centerline?.length) return 0;
  const isEW = creek.orientation === 'ew';
  let best = creek.centerline[0];
  let bestD = Infinity;
  for (const r of creek.centerline) {
    const rx = r.x ?? 0;
    const ry = r.y ?? 0;
    const d = isEW ? Math.abs(pt[0] - rx) : Math.abs(pt[1] - ry);
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return isEW ? pt[1] - (best.y ?? 0) : pt[0] - (best.x ?? 0);
}

function segmentHitsCreek(creek, a, b, pad = 0.55) {
  if (!creek) return false;
  const steps = Math.max(8, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2.5));
  for (let i = 1; i < steps; i++) {
    const f = i / steps;
    const px = a[0] + (b[0] - a[0]) * f;
    const py = a[1] + (b[1] - a[1]) * f;
    if (isPointInWater(creek, [px, py], pad)) return true;
  }
  return false;
}

function segmentHitsPond(parcel, a, b, pad = 0.55) {
  if (!parcel?.pond?.center) return false;
  const steps = Math.max(8, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2.5));
  for (let i = 1; i < steps; i++) {
    const f = i / steps;
    const px = a[0] + (b[0] - a[0]) * f;
    const py = a[1] + (b[1] - a[1]) * f;
    if (isPointInPond(parcel.pond, [px, py], pad)) return true;
  }
  return false;
}

function isPolylineDry(parcel, pts) {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (a[3] || b[3]) continue; // bridge deck segment
    if (segmentHitsCreek(parcel.creek, a, b, 0.45) || segmentHitsPond(parcel, a, b, 0.45)) return false;
  }
  return true;
}

function pushDrySegment(pts, toPt, parcel) {
  const fromPt = pts[pts.length - 1];
  if (!fromPt || fromPt[3] || toPt[3]) {
    pushSafePoint(pts, toPt, parcel);
    return;
  }
  const hitWater = segmentHitsCreek(parcel.creek, fromPt, toPt, 0.55) || segmentHitsPond(parcel, fromPt, toPt, 0.55);
  const hitTree = !hitWater ? segmentHitsAnyTree(parcel, fromPt, toPt, 0.14) : null;
  const hitStand = !hitWater && !hitTree ? segmentHitsFarmstand(parcel, fromPt, toPt, 0.08) : null;
  const hitCottage =
    !hitWater && !hitTree && !hitStand ? segmentHitsCottage(parcel, fromPt, toPt, 0.06) : null;
  if (!hitWater && !hitTree && !hitStand && !hitCottage) {
    pushSafePoint(pts, toPt, parcel);
    return;
  }
  // Curve smoothly around creek, trees, Farm Stand, or timber cottage walls!
  const dx = toPt[0] - fromPt[0];
  const dy = toPt[1] - fromPt[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const boxHit = hitStand || hitCottage;
  const mx = boxHit ? boxHit.cx : hitTree ? hitTree.x : (fromPt[0] + toPt[0]) * 0.5;
  const my = boxHit ? boxHit.cy : hitTree ? hitTree.y : (fromPt[1] + toPt[1]) * 0.5;
  const mags = hitCottage
    ? [3.2, 4.2, 5.4]
    : hitStand
      ? [2.4, 3.2, 4.2]
      : hitTree
        ? [hitTree.r + 0.9, hitTree.r + 1.8, 3.2, 5.2]
        : [3.0, 5.5, 8.5, 12.0];
  const clearOfSolids = (pt, a, b) =>
    !isPointInWater(parcel.creek, pt, 0.75) &&
    !isPointInPond(parcel, pt[0], pt[1], 0.85) &&
    !pointHitsAnyTree(parcel, pt, 0.15) &&
    !pointHitsFarmstand(parcel, pt, 0.12) &&
    !pointHitsCottage(parcel, pt, 0.08) &&
    !segmentHitsCreek(parcel.creek, a, pt, 0.5) &&
    !segmentHitsCreek(parcel.creek, pt, b, 0.5) &&
    !segmentHitsPond(parcel, a, pt, 0.45) &&
    !segmentHitsPond(parcel, pt, b, 0.45) &&
    !segmentHitsAnyTree(parcel, a, pt, 0.08) &&
    !segmentHitsAnyTree(parcel, pt, b, 0.08) &&
    !segmentHitsFarmstand(parcel, a, pt, 0.04) &&
    !segmentHitsFarmstand(parcel, pt, b, 0.04) &&
    !segmentHitsCottage(parcel, a, pt, 0.04) &&
    !segmentHitsCottage(parcel, pt, b, 0.04);
  for (const mag of mags) {
    for (const sgn of [1, -1]) {
      const mid = [mx + nx * mag * sgn, my + ny * mag * sgn, 0, 0];
      if (clearOfSolids(mid, fromPt, toPt)) {
        pushSafePoint(pts, mid, parcel);
        pushSafePoint(pts, toPt, parcel);
        return;
      }
    }
  }
  // Fallback corner wrap for Farm Stand / cottage when pinched against creek or trees
  if (boxHit) {
    const corners = [
      [boxHit.hw + 0.45, boxHit.hd + 0.45],
      [-(boxHit.hw + 0.45), boxHit.hd + 0.45],
      [boxHit.hw + 0.45, -(boxHit.hd + 0.45)],
      [-(boxHit.hw + 0.45), -(boxHit.hd + 0.45)],
    ].map(([cu, cv]) => [
      boxHit.cx + cu * boxHit.cosP - cv * boxHit.sinP,
      boxHit.cy + cu * boxHit.sinP + cv * boxHit.cosP,
      0,
      0,
    ]);
    corners.sort(
      (p1, p2) =>
        Math.hypot(p1[0] - fromPt[0], p1[1] - fromPt[1]) +
        Math.hypot(p1[0] - toPt[0], p1[1] - toPt[1]) -
        (Math.hypot(p2[0] - fromPt[0], p2[1] - fromPt[1]) + Math.hypot(p2[0] - toPt[0], p2[1] - toPt[1]))
    );
    for (const c of corners) {
      if (
        !isPointInWater(parcel.creek, c, 0.45) &&
        !isPointInPond(parcel, c[0], c[1], 0.45) &&
        !segmentHitsFarmstand(parcel, fromPt, c, 0.02) &&
        !segmentHitsFarmstand(parcel, c, toPt, 0.02) &&
        !segmentHitsCottage(parcel, fromPt, c, 0.02) &&
        !segmentHitsCottage(parcel, c, toPt, 0.02)
      ) {
        pushSafePoint(pts, c, parcel);
        pushSafePoint(pts, toPt, parcel);
        return;
      }
    }
  }
  pushSafePoint(pts, toPt, parcel);
}

/**
 * Builds a dry, bridge-aware, meander-safe, pond-safe walking route between any two points on `parcel`.
 */
export function buildDrySubRoute(parcel, fromPt, toPt) {
  const pts = [];
  const start = [fromPt[0], fromPt[1], 0, 0];
  const end = [toPt[0], toPt[1], 0, 0];
  pts.push(start);

  const creek = parcel?.creek;
  const bridge = parcel?.bridge;
  const sideA = creekSideAt(creek, start);
  const sideB = creekSideAt(creek, end);
  const needBridge =
    bridge?.landingWest &&
    bridge?.landingEast &&
    sideA * sideB < -0.1;

  if (needBridge) {
    const wL = bridge.landingWest;
    const eL = bridge.landingEast;
    const wSide = creekSideAt(creek, wL);
    const firstL = wSide * sideA >= 0 ? wL : eL;
    const secondL = firstL === wL ? eL : wL;
    pushDrySegment(pts, [firstL[0], firstL[1], 0, 0], parcel);
    pushSafePoint(pts, [(firstL[0] + secondL[0]) * 0.5, (firstL[1] + secondL[1]) * 0.5, 0.52, 1], parcel);
    pushSafePoint(pts, [secondL[0], secondL[1], 0, 0], parcel);
    pushDrySegment(pts, end, parcel);
  } else {
    pushDrySegment(pts, end, parcel);
  }
  if (!isPolylineDry(parcel, pts)) return null;
  return buildPolylineMetrics(pts);
}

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

  // 1. Discover ALL distinct off-screen road entrances (e.g. both west & east ends of the country through-road!)
  const rawEntrances = [];
  for (const p of parcel?.paths || []) {
    const s = p.samples || [];
    if (s.length < 2) continue;
    let oriented = null;
    if (isOut(s[0])) oriented = s;
    else if (isOut(s[s.length - 1])) oriented = [...s].reverse();
    if (!oriented) continue;
    const outerPt = oriented[0];
    if (rawEntrances.some((ex) => Math.hypot(ex[0][0] - outerPt[0], ex[0][1] - outerPt[1]) < 18)) {
      continue;
    }
    rawEntrances.push(oriented);
  }
  if (rawEntrances.length === 0) return null;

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

  const creek = parcel.creek;
  const bridge = parcel.bridge;
  const isEW = creek?.orientation === 'ew';
  const bPos = bridge?.position || [0, 0];
  const sideOf = (pt) => (isEW ? pt[1] - bPos[1] : pt[0] - bPos[0]);
  const standSide = sideOf(browsePt);

  const buildRouteForEntrance = (entryPts) => {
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
    if (trimmed.length < 2) return null;

    const entrySide = sideOf(trimmed[0]);
    const pts = [];
    if (entrySide * standSide >= -0.25 || !bridge?.landingWest || !bridge?.landingEast) {
      let bestI = trimmed.length - 1;
      let bestD = Infinity;
      for (let i = 0; i < trimmed.length; i++) {
        const d = Math.hypot(trimmed[i][0] - browsePt[0], trimmed[i][1] - browsePt[1]);
        if (d < bestD) {
          bestD = d;
          bestI = i;
        }
      }
      for (let i = 0; i <= bestI; i++) pushSafePoint(pts, trimmed[i], parcel);
      pushDrySegment(pts, [browsePt[0], browsePt[1], 0, 0], parcel);
    } else {
      const wL = bridge.landingWest;
      const eL = bridge.landingEast;
      const entryEnd = trimmed[trimmed.length - 1];
      const dW = Math.hypot(entryEnd[0] - wL[0], entryEnd[1] - wL[1]);
      const dE = Math.hypot(entryEnd[0] - eL[0], entryEnd[1] - eL[1]);
      const firstL = dW <= dE ? wL : eL;
      const secondL = dW <= dE ? eL : wL;
      for (const p of trimmed) pushSafePoint(pts, p, parcel);
      pushDrySegment(pts, [firstL[0], firstL[1], 0, 0], parcel);
      pushSafePoint(pts, [(firstL[0] + secondL[0]) * 0.5, (firstL[1] + secondL[1]) * 0.5, 0.52, 1], parcel);
      pushSafePoint(pts, [secondL[0], secondL[1], 0, 0], parcel);
      pushDrySegment(pts, [browsePt[0], browsePt[1], 0, 0], parcel);
    }
    if (!isPolylineDry(parcel, pts)) return null;
    const m = buildPolylineMetrics(pts);
    const ox = trimmed[0][0];
    const oy = trimmed[0][1];
    const sideTag =
      ox < b.minX ? 'west' : ox > b.maxX ? 'east' : oy < b.minY ? 'north' : 'south';
    return { ...m, sideTag, entryPt: trimmed[0] };
  };

  const entranceRoutes = rawEntrances.map(buildRouteForEntrance).filter(Boolean);
  if (entranceRoutes.length === 0) return null;

  const metrics = entranceRoutes[0];
  const faceDx = stand.position[0] - browsePt[0];
  const faceDy = stand.position[1] - browsePt[1];
  const browseDir = worldDirToScreen(faceDx, faceDy);

  // Precompute optional leisure routes from the Farm Stand (bench, MULTIPLE fishing spots, open-grass picnic!)
  const benchSpot = findRiversideBench(parcel);
  const fishSpots = findFishingSpots(parcel);
  const fishOptions = fishSpots
    .map((spot) => ({
      spot,
      route: spot?.bankPt ? buildDrySubRoute(parcel, browsePt, spot.bankPt) : null,
    }))
    .filter((opt) => opt.route);
  const fishSpot = fishOptions[0]?.spot || findFishingSpot(parcel);
  const picnicSpots = findOpenPicnicSpots(parcel, 3);
  const picnicSpot = picnicSpots[0] || null;
  const picnicOptions = picnicSpots
    .map((spot, spotIdx) => ({
      spot,
      spotIdx,
      route: spot?.pos ? buildDrySubRoute(parcel, browsePt, spot.pos) : null,
    }))
    .filter((opt) => opt.route);

  /** Build a dry walk-up onto one side of the cedar bench (left/right seats — never the shared center). */
  const buildBenchSeatRoute = (side) => {
    if (!benchSpot) return null;
    const approachTarget =
      side === 'left'
        ? benchSpot.approachLeftPt || benchSpot.approachPt
        : benchSpot.approachRightPt || benchSpot.approachPt;
    const approach = buildDrySubRoute(parcel, browsePt, approachTarget);
    if (!approach) return null;
    const seq =
      side === 'left'
        ? benchSpot.deckEntryLeftPts
        : benchSpot.deckEntryRightPts ||
          benchSpot.deckEntryPts || [
            benchSpot.sideStepPt,
            benchSpot.frontCornerPt,
            benchSpot.frontSeatRightPt || benchSpot.frontSeatPt,
            benchSpot.seatRightPt || benchSpot.seatPt,
          ];
    if (!seq) return null;
    const pts = [...approach.pts];
    for (const wp of seq) {
      if (wp) pushSafePoint(pts, [wp[0], wp[1], wp[2] || 0, 0], parcel);
    }
    if (!isPolylineDry(parcel, pts)) return null;
    const seatPt = side === 'left' ? benchSpot.seatLeftPt : benchSpot.seatRightPt || benchSpot.seatPt;
    return {
      side,
      seatPt,
      route: buildPolylineMetrics(pts),
    };
  };
  const benchSeatOptions = ['right', 'left']
    .map((side) => buildBenchSeatRoute(side))
    .filter(Boolean);
  // Prefer the right seat for visitors (farmers default to left). Keep a legacy `benchRoute` alias.
  const benchRoute = benchSeatOptions[0]?.route || null;

  const squareOptions = parcel.farmSquare?.danceSpots?.length
    ? parcel.farmSquare.danceSpots
        .map((pos, spotIdx) => ({
          spotIdx,
          pos,
          route: buildDrySubRoute(parcel, browsePt, pos),
          kind: 'square',
        }))
        .filter((o) => o.route)
    : [];

  // Alternate venues (meadow / dock / barn yard) so visitors dance beyond Farm Square alone.
  const altVenues = buildFarmDanceVenues(parcel).filter((v) => v.kind !== 'square');
  const meadowDanceSpots = [];
  for (const venue of altVenues) {
    for (let i = 0; i < venue.danceSpots.length; i++) {
      const pos = venue.danceSpots[i];
      const route = buildDrySubRoute(parcel, browsePt, pos);
      if (!route) continue;
      meadowDanceSpots.push({
        spotIdx: (venue.baseSpotIdx || 100) + i,
        pos,
        route,
        meadow: true,
        kind: venue.kind,
      });
    }
  }
  if (meadowDanceSpots.length === 0) {
    findOpenPicnicSpots(parcel, 4).forEach((spot, spotIdx) => {
      const route = spot?.pos ? buildDrySubRoute(parcel, browsePt, spot.pos) : null;
      if (!route) return;
      meadowDanceSpots.push({
        spotIdx: 100 + spotIdx,
        pos: spot.pos,
        route,
        meadow: true,
        kind: 'meadow',
      });
    });
  }

  const built = {
    ...metrics,
    entranceRoutes,
    browsePt,
    browseDir,
    standPos: stand.position,
    benchSpot,
    benchRoute,
    benchSeatOptions,
    fishSpot,
    fishSpots,
    fishOptions,
    fishRoute: fishOptions[0]?.route || (fishSpot?.bankPt ? buildDrySubRoute(parcel, browsePt, fishSpot.bankPt) : null),
    picnicSpot,
    picnicSpots,
    picnicOptions,
    picnicRoute: picnicOptions[0]?.route || (picnicSpot ? buildDrySubRoute(parcel, browsePt, picnicSpot.pos) : null),
    squareOptions,
    meadowDanceSpots,
  };
  villagerRouteCache.set(parcel, built);
  return built;
}

export function sampleRoute(route, dist, forward) {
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

function pickSafePetStandPt(parcel, petPos, browsePt, activePoops = []) {
  const px = petPos[0];
  const py = petPos[1];
  const bdx = (browsePt?.[0] ?? px + 1) - px;
  const bdy = (browsePt?.[1] ?? py + 0.5) - py;
  const baseAng = Math.atan2(bdy, bdx);
  const dirs = [0, 0.55, -0.55, 1.15, -1.15, 2.0, -2.0, Math.PI];
  for (const dAng of dirs) {
    const a = baseAng + dAng;
    const cand = [px + Math.cos(a) * 1.05, py + Math.sin(a) * 1.05];
    if (isPointInWater(parcel.creek, cand, 0.75)) continue;
    if (isPointInPond(parcel, cand[0], cand[1], 0.75)) continue;
    const nearPoop =
      Array.isArray(activePoops) &&
      activePoops.some((pp) => pp?.pos && Math.hypot(cand[0] - pp.pos[0], cand[1] - pp.pos[1]) < 1.55);
    if (nearPoop) continue;
    return cand;
  }
  return [px + Math.cos(baseAng) * 0.95, py + Math.sin(baseAng) * 0.95];
}

function getStableDogTarget(parcel, petStates, browsePt = null, activePoops = []) {
  // Prefer the closest live awake outdoor dog (or cat) on open dry land — never pooping or indoors!
  if (Array.isArray(petStates) && petStates.length > 0) {
    const candidates = petStates.filter(
      (p) =>
        p &&
        !p.indoors &&
        p.visible !== false &&
        p.state !== 'pooping' &&
        !p.isBridge &&
        p.pos &&
        !isPointInWater(parcel.creek, p.pos, 0.45) &&
        !isPointInPond(parcel, p.pos[0], p.pos[1], 0.45)
    );
    const dogsOnly = candidates.filter((p) => (p.pet?.assetId || '') === 'dog_farm');
    const pool = dogsOnly.length > 0 ? dogsOnly : candidates;
    if (pool.length > 0) {
      let best = pool[0];
      if (browsePt) {
        let bestD = Infinity;
        for (const p of pool) {
          const d = Math.hypot(p.pos[0] - browsePt[0], p.pos[1] - browsePt[1]);
          if (d < bestD) {
            bestD = d;
            best = p;
          }
        }
      }
      const petId = best.petId || best.pet?.id || null;
      const standPt = pickSafePetStandPt(parcel, best.pos, browsePt, activePoops);
      return { petId, standPt, petPos: [best.pos[0], best.pos[1], 0] };
    }
  }
  const dogs = (parcel?.fauna?.pets || []).filter((p) => p.assetId === 'dog_farm' || p.assetId === 'cat_farm');
  const first = dogs.find((d) => d.assetId === 'dog_farm') || dogs[0];
  if (first?.position) {
    const standPt = pickSafePetStandPt(parcel, first.position, browsePt, activePoops);
    return {
      petId: first.id || null,
      standPt,
      petPos: [first.position[0], first.position[1], 0],
    };
  }
  return null;
}

function getLockedDogPlan(parcel, route, visitKey, petStates, activePoops = []) {
  let byVisit = dogVisitRouteCache.get(parcel);
  if (!byVisit) {
    byVisit = new Map();
    dogVisitRouteCache.set(parcel, byVisit);
  }
  if (byVisit.has(visitKey)) return byVisit.get(visitKey);
  if (byVisit.size >= 24) byVisit.delete(byVisit.keys().next().value);

  const target = getStableDogTarget(parcel, petStates, route.browsePt, activePoops);
  if (!target) {
    byVisit.set(visitKey, null);
    return null;
  }
  const subRoute = buildDrySubRoute(parcel, route.browsePt, target.standPt);
  const plan = subRoute
    ? { subRoute, petId: target.petId, petPos: target.petPos, standPt: target.standPt }
    : null;
  byVisit.set(visitKey, plan);
  return plan;
}

/**
 * Evaluates visiting Low-Poly 3D townsfolk strolling in from the off-screen entrance road,
 * browsing & buying fresh goods at the Farm Stand, and occasionally enjoying the farm:
 *   - sitting on the riverside bench (`sitting_bench`)
 *   - casting a fishing line at the pond/creek (`fishing`)
 *   - petting a farm dog (`petting_dog`)
 *   - having a checkered-blanket picnic in an open grass clearing (`picnicking`, NEVER on a path!)
 * Uses a strictly CONSTANT cycle period per slot & locked visit plans so visitors NEVER warp,
 * jump, or zoom when stock changes or dogs move!
 * Other visitors smoothly steer around any active picnic so nobody walks through it!
 */
export function evaluateParcelVillagers(parcel, timeSec = 0, options = {}) {
  const {
    nightSleep = false,
    weather = 'clear',
    purchasedVisits = null,
    farmerStates = null,
    petStates = null,
    forceActivity = null,
    activeEvent = null,
  } = options;
  if (nightSleep) {
    villagerPetCuddlesByParcel.set(parcel, []);
    activeCastByParcel.delete(parcel);
    lastWavingHintsByParcel.set(parcel, []);
    noteBenchSeatClaims(parcel, new Set());
    return [];
  }
  const route = buildVillagerStandRoute(parcel);
  if (!route || route.totalDist < 2) {
    villagerPetCuddlesByParcel.set(parcel, []);
    return [];
  }

  // Scarecrow & Cider Fair Day: denser crowds, more picnics, square dancing & Farm Stand shopping!
  const fairDay = activeEvent?.id === 'harvest_moon' || Boolean(options.forceFairDay);
  const holidayFest =
    activeEvent?.kind === 'holiday' ||
    activeEvent?.id === 'scarecrow_fair' ||
    Boolean(options.festivityBoost);
  const pieDay =
    fairDay || activeEvent?.id === 'harvest_supper' || Boolean(options.forcePieDay);
  // Live pie baker stroll (same road cycle as the holiday guest) so townsfolk can receive a slice!
  let bakerPos = null;
  if (pieDay && Array.isArray(options.bakerPos) && options.bakerPos.length >= 2) {
    bakerPos = options.bakerPos;
  } else if (pieDay && parcel.farmers?.[0]?.waypoints?.length >= 2) {
    // Approximate baker yard dwell toward the cottage end of the steward road
    const wps = parcel.farmers[0].waypoints;
    const tip = wps[Math.max(0, wps.length - 2)];
    bakerPos = [tip[0], tip[1]];
  }
  const ciderStandPos =
    fairDay && Array.isArray(options.ciderStandPos) && options.ciderStandPos.length >= 2
      ? options.ciderStandPos
      : null;
  const ciderRoute =
    ciderStandPos && route?.browsePt ? buildDrySubRoute(parcel, route.browsePt, ciderStandPos) : null;
  const rng = createRng(`${parcel.seed}:villager-slots`);
  const slotCount = fairDay ? (parcel.farmSquare ? 5 : 4) : parcel.farmSquare ? 3 : 2;
  const out = [];
  const activePetCuddles = [];
  const activePoops = Array.isArray(options.petPoops) ? options.petPoops : [];
  let poopMadByVisit = villagerPoopMadCache.get(parcel);
  if (!poopMadByVisit) {
    poopMadByVisit = new Map();
    villagerPoopMadCache.set(parcel, poopMadByVisit);
  }
  for (const [key, until] of poopMadByVisit) {
    if (timeSec >= until || timeSec < until - 6) poopMadByVisit.delete(key);
  }
  const rainOrSnow = weather === 'rain' || weather === 'storm' || weather === 'snow' || weather === 'blizzard';
  const hasAnyPets = (parcel?.fauna?.pets?.length || 0) > 0;

  const entranceRoutes = route.entranceRoutes && route.entranceRoutes.length > 0 ? route.entranceRoutes : [route];
  const maxLegDist = Math.max(...entranceRoutes.map((r) => r.totalDist || 12));

  // Keep the cached routes and visit clock season-independent. Only farmers use ice holes.
  const allFishOptions = route.fishOptions || [];
  const fishOptions = options.season === 'winter'
    ? allFishOptions.filter(o => o.spot.kind !== 'pond')
    : allFishOptions;
  // Prefer Farm Square; else rotate meadow / dock / barn / cider rings so dances feel placeful!
  let squareOptions = route.squareOptions && route.squareOptions.length > 0 ? [...route.squareOptions] : [];
  const meadow = route.meadowDanceSpots && route.meadowDanceSpots.length > 0 ? route.meadowDanceSpots : [];
  if (squareOptions.length === 0) {
    if (ciderStandPos) {
      const ciderRing = [];
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        const pos = [ciderStandPos[0] + Math.cos(a) * 3.4, ciderStandPos[1] + Math.sin(a) * 3.4, 0];
        const r = buildDrySubRoute(parcel, route.browsePt, pos);
        if (r) ciderRing.push({ spotIdx: 200 + i, pos, route: r, meadow: true, kind: 'cider' });
      }
      squareOptions = ciderRing.length > 0 ? ciderRing : meadow;
    } else {
      squareOptions = meadow;
    }
  } else if (meadow.length > 0 && !parcel.farmSquare) {
    squareOptions = [...squareOptions, ...meadow];
  }
  const danceCenter =
    parcel.farmSquare?.center ||
    ciderStandPos ||
    (squareOptions[0]?.pos ? [squareOptions[0].pos[0], squareOptions[0].pos[1]] : route.browsePt);
  // Compute the worst-case excursion length ONCE so `cycleSec` is 100% invariant across frames!
  const picnicOptions =
    route.picnicOptions && route.picnicOptions.length > 0
      ? route.picnicOptions
      : route.picnicRoute && route.picnicSpot
        ? [{ spot: route.picnicSpot, spotIdx: 0, route: route.picnicRoute }]
        : [];
  const maxSubDist = Math.max(
    route.benchRoute?.totalDist || 0,
    ...allFishOptions.map((o) => o.route?.totalDist || 0),
    ...squareOptions.map((o) => o.route?.totalDist || 0),
    ...picnicOptions.map((o) => o.route?.totalDist || 0),
    ciderRoute?.totalDist || 0,
    route.fishRoute?.totalDist || 0,
    route.picnicRoute?.totalDist || 0,
    24
  );

  // Track if a farmer or earlier villager is dancing in the Farm Square -> contagious dance boost!
  const claimedSquareSpots = new Set();
  let someoneDancingInSquare = Boolean(options.squareDanceBoost);
  let liveFarmerSquareDancers = 0;
  let activeVillagerDancersNow = 0;
  if (Array.isArray(farmerStates)) {
    for (const fst of farmerStates) {
      if (!fst || !fst.visible) continue;
      if (fst.state === 'dancing' || fst.state === 'square_romance' || fst.dancing) {
        someoneDancingInSquare = true;
        liveFarmerSquareDancers++;
        if (typeof fst.squareSpotIdx === 'number') claimedSquareSpots.add(fst.squareSpotIdx);
      }
    }
  }
  let squarePlanCache = visitSquarePlanCache.get(parcel);
  if (!squarePlanCache) {
    squarePlanCache = new Map();
    visitSquarePlanCache.set(parcel, squarePlanCache);
  }

  // Track ALL fishing spots currently claimed by live fishing farmers (or earlier villager slots in this frame)
  // so no two people ever fish on top of each other!
  const claimedFishSpotIds = new Set();
  if (Array.isArray(farmerStates)) {
    for (const fst of farmerStates) {
      if (!fst || !fst.visible) continue;
      if (fst.state === 'fishing' || fst.fishingPhase === 'walk_to_pond') {
        if (fst.fishingSpotId) {
          claimedFishSpotIds.add(fst.fishingSpotId);
        } else if (fst.pos) {
          for (const opt of fishOptions) {
            if (Math.hypot(fst.pos[0] - opt.spot.bankPt[0], fst.pos[1] - opt.spot.bankPt[1]) < 2.6) {
              claimedFishSpotIds.add(opt.spot.id);
            }
          }
        }
      }
    }
  }
  let visitFishCache = visitFishSpotCache.get(parcel);
  if (!visitFishCache) {
    visitFishCache = new Map();
    visitFishSpotCache.set(parcel, visitFishCache);
  }

  // Two-seat cedar bench occupancy (farmers default left; visitors prefer right — never stack on center!)
  const benchSeatOptions =
    Array.isArray(route.benchSeatOptions) && route.benchSeatOptions.length > 0
      ? route.benchSeatOptions
      : [];
  const claimedBenchSeats = new Set();
  if (route.benchSpot && Array.isArray(farmerStates)) {
    const leftPt = route.benchSpot.seatLeftPt || route.benchSpot.seatPt;
    const rightPt = route.benchSpot.seatRightPt || route.benchSpot.seatPt;
    for (const fst of farmerStates) {
      if (!fst?.pos || !fst.visible) continue;
      const onBench =
        fst.state === 'bench_relaxing' ||
        fst.state === 'bench_reading' ||
        fst.state === 'bench_date' ||
        fst.benchPhase === 'sitting' ||
        fst.benchPhase === 'walk_to_bench' ||
        fst.onBenchDeck;
      if (!onBench) continue;
      if (fst.benchSeat === 'left' || fst.benchSeat === 'right') {
        claimedBenchSeats.add(fst.benchSeat);
        continue;
      }
      const dL = leftPt ? Math.hypot(fst.pos[0] - leftPt[0], fst.pos[1] - leftPt[1]) : Infinity;
      const dR = rightPt ? Math.hypot(fst.pos[0] - rightPt[0], fst.pos[1] - rightPt[1]) : Infinity;
      if (dL <= dR) claimedBenchSeats.add('left');
      else claimedBenchSeats.add('right');
    }
  }
  let visitBenchCache = visitBenchSeatCache.get(parcel);
  if (!visitBenchCache) {
    visitBenchCache = new Map();
    visitBenchSeatCache.set(parcel, visitBenchCache);
  }

  const claimOpenBenchSeat = (visitKey) => {
    if (benchSeatOptions.length === 0) return null;
    const lockedSide = visitBenchCache.get(visitKey);
    if (lockedSide && !claimedBenchSeats.has(lockedSide)) {
      const locked = benchSeatOptions.find((o) => o.side === lockedSide);
      if (locked?.route) {
        claimedBenchSeats.add(locked.side);
        return locked;
      }
    }
    const ordered = [...benchSeatOptions].sort((a, b) => {
      if (a.side === b.side) return 0;
      if (a.side === 'right') return -1;
      if (b.side === 'right') return 1;
      return 0;
    });
    const free = ordered.find((o) => o?.route && !claimedBenchSeats.has(o.side));
    if (!free) return null;
    visitBenchCache.set(visitKey, free.side);
    claimedBenchSeats.add(free.side);
    return free;
  };

  let visitPicnicCache = visitPicnicSpotCache.get(parcel);
  if (!visitPicnicCache) {
    visitPicnicCache = new Map();
    visitPicnicSpotCache.set(parcel, visitPicnicCache);
  }
  const claimedPicnicIdx = new Set();

  // Retire old plans individually: a full cache mustn't reroute a visitor
  // midway through an outing. Reserve returning faces before assigning arrivals.
  for (const cache of [squarePlanCache, visitFishCache, visitBenchCache, visitPicnicCache]) {
    while (cache.size > 16) cache.delete(cache.keys().next().value);
  }
  const previousCast = activeCastByParcel.get(parcel) || new Map();
  const reserved = new Set(previousCast.values());
  const cast = new Map();
  const used = new Set();

  for (let slot = 0; slot < slotCount; slot++) {
    const speed = 1.18 + rng() * 0.14;
    const castBias = Math.floor(rng() * 8);
    const maxLegSec = Math.max(10.0, maxLegDist / speed);
    const browseDur = fairDay ? 6.8 : 5.4;

    // Strictly CONSTANT cycle length regardless of stock, weather, or chosen activity/direction!
    // On Farm Square parcels, reserve room for a full 84s (~14 in-game min) 3+ dancer party!
    const maxActDwell = parcel.farmSquare ? 84.0 : fairDay ? 22.0 : 18.0;
    const maxExcursionDur = (maxSubDist / (speed * 0.94)) * 2 + maxActDwell;
    const cycleSec = maxLegSec * 2 + browseDur + maxExcursionDur + (fairDay ? 18.0 : 26.0);
    const phaseOff =
      slotCount >= 5
        ? (0.03 + slot * 0.19) * cycleSec
        : slotCount === 4
          ? (0.04 + slot * 0.24) * cycleSec
          : slotCount === 3
            ? (slot === 0 ? 0.04 : slot === 1 ? 0.14 : 0.54) * cycleSec
            : (slot === 0 ? 0.04 : 0.52) * cycleSec;

    const absT = Math.max(0, timeSec + phaseOff);
    const visitCycle = Math.floor(absT / cycleSec);
    const t = absT % cycleSec;

    const visitKey = `${parcel.seed}:v${slot}:${visitCycle}`;
    // Preferred cast index (resolved to a unique on-screen visitor after the active-window check).
    const preferredIdx = Math.abs((visitCycle * 3 + slot * 5 + castBias) % VILLAGER_CAST.length);

    // Pick entry side (west or east), exit side (same way back OR continue through the far side!),
    // and leisure activity deterministically for this entire visitCycle!
    const actRng = createRng(`${parcel.seed}:v-act:${slot}:${visitCycle}`);
    const entryIdx = entranceRoutes.length > 1 ? (visitCycle + slot + (actRng() < 0.5 ? 0 : 1)) % entranceRoutes.length : 0;
    const exitIdx = entranceRoutes.length > 1 ? (actRng() < 0.5 ? entryIdx : (entryIdx + 1) % entranceRoutes.length) : 0;
    const inRoute = entranceRoutes[entryIdx];
    const outRoute = entranceRoutes[exitIdx];
    const legInSec = Math.max(10.0, inRoute.totalDist / speed);
    const legOutSec = Math.max(10.0, outRoute.totalDist / speed);
    const avail = ['shop'];
    if (!rainOrSnow) {
      if (benchSeatOptions.some((o) => o?.route && !claimedBenchSeats.has(o.side))) avail.push('bench');
      if (fishOptions.length) avail.push('fish');
      if (picnicOptions.length > 0 || (route.picnicRoute && route.picnicSpot)) avail.push('picnic');
      if (squareOptions.length > 0) avail.push('square_dance');
      if (ciderRoute && ciderStandPos) avail.push('cider');
    }
    if (hasAnyPets) avail.push('pet_dog');

    // Lock activity once chosen for this visitKey (prevents mid-excursion teleporting when dance boost changes!)
    const lockedSquarePlan = !forceActivity ? squarePlanCache.get(visitKey) : null;
    let activity = lockedSquarePlan ? lockedSquarePlan.activity : 'shop';
    if (forceActivity && (forceActivity === 'shop' || avail.includes(forceActivity))) {
      activity = forceActivity;
    } else if (!lockedSquarePlan && avail.length > 1) {
      // Contagious dancing! If someone is already dancing (square OR meadow), join them.
      // Scarecrow Fair: cider sipping makes folks even more likely to dance afterward!
      const ciderHappyBoost = Boolean(options.ciderDanceBoost) || Boolean(lockedSquarePlan?.drankCider);
      if (
        someoneDancingInSquare &&
        avail.includes('square_dance') &&
        actRng() <
          (fairDay || holidayFest
            ? ciderHappyBoost
              ? 0.96
              : 0.9
            : 0.82)
      ) {
        activity = 'square_dance';
      } else if (fairDay || holidayFest) {
        // Holidays & fair days: townsfolk linger for cider, dancing, and picnics more than shopping.
        const roll = actRng();
        const ciderOdds = fairDay ? 0.28 : 0.22;
        const danceOdds = ciderHappyBoost ? 0.74 : fairDay ? 0.58 : 0.52;
        if (roll < ciderOdds && avail.includes('cider')) activity = 'cider';
        else if (roll < danceOdds && avail.includes('square_dance')) activity = 'square_dance';
        else if (roll < 0.8 && avail.includes('picnic')) activity = 'picnic';
        else if (roll < 0.9) activity = 'shop';
        else {
          const leisure = avail.filter((a) => a !== 'shop');
          activity = leisure.length ? leisure[Math.floor(actRng() * leisure.length)] : 'shop';
        }
      } else if (actRng() < 0.72) {
        const leisure = avail.filter((a) => a !== 'shop');
        activity = leisure[Math.floor(actRng() * leisure.length)];
      }
      squarePlanCache.set(visitKey, { activity, spotIdx: null });
    }

    // Build the selected leisure excursion sub-route & dwell duration (locked for this visitKey!)
    let subRoute = null;
    let actDwell = 0;
    let actFacingDir = null;
    let extraMeta = {};

    if (activity === 'bench' && route.benchSpot) {
      const seat = claimOpenBenchSeat(visitKey);
      if (seat?.route) {
        subRoute = seat.route;
        actDwell = 12.0;
        const bh = route.benchSpot.heading ?? 0;
        actFacingDir = worldDirToScreen(-Math.sin(bh), Math.cos(bh));
        extraMeta = { benchSeat: seat.side };
      } else {
        activity = 'shop';
      }
    } else if (activity === 'fish') {
      // Pick an UNOCCUPIED fishing spot! Prefer spots 1, 2, 3, ..., 0 so spot 0 stays open for the farm's primary angler
      // by default, while rotating by slot so two fishing visitors naturally fan out across distinct spots!
      let chosenOpt = null;
      const lockedId = visitFishCache.get(visitKey);
      if (lockedId) {
        const locked = fishOptions.find((o) => o.spot.id === lockedId);
        if (locked && !claimedFishSpotIds.has(locked.spot.id)) {
          chosenOpt = locked;
        }
      }
      if (!chosenOpt) {
        const ordered = [];
        const len = fishOptions.length;
        const startOffset = len > 1 ? 1 + (slot % (len - 1)) : 0;
        for (let k = 0; k < len; k++) {
          ordered.push(fishOptions[(startOffset + k) % len]);
        }
        chosenOpt = ordered.find((o) => !claimedFishSpotIds.has(o.spot.id)) || null;
        if (chosenOpt) {
          visitFishCache.set(visitKey, chosenOpt.spot.id);
        }
      }
      if (chosenOpt) {
        claimedFishSpotIds.add(chosenOpt.spot.id);
        subRoute = chosenOpt.route;
        actDwell = 14.0;
        actFacingDir = worldDirToScreen(
          chosenOpt.spot.bobberPt[0] - chosenOpt.spot.bankPt[0],
          chosenOpt.spot.bobberPt[1] - chosenOpt.spot.bankPt[1]
        );
        extraMeta = { bobberPos: chosenOpt.spot.bobberPt, fishingSpotId: chosenOpt.spot.id };
      } else {
        // Every fishing spot is occupied -> try a free bench seat, else just shop.
        const seat = claimOpenBenchSeat(visitKey);
        if (seat?.route) {
          activity = 'bench';
          subRoute = seat.route;
          actDwell = 12.0;
          const bh = route.benchSpot.heading ?? 0;
          actFacingDir = worldDirToScreen(-Math.sin(bh), Math.cos(bh));
          extraMeta = { benchSeat: seat.side };
        } else {
          activity = 'shop';
        }
      }
    } else if (activity === 'cider' && ciderRoute && ciderStandPos) {
      // Sip cider at the booth, then spontaneous happy dancing right beside the stand!
      subRoute = ciderRoute;
      actDwell = fairDay ? 26.0 : 14.0;
      actFacingDir = worldDirToScreen(
        ciderStandPos[0] - (route.browsePt?.[0] || 0),
        ciderStandPos[1] - (route.browsePt?.[1] || 0)
      );
      extraMeta = { ciderStandPos, drinkingCider: true, ciderDanceAfter: fairDay };
      squarePlanCache.set(visitKey, {
        activity: 'cider',
        spotIdx: null,
        drankCider: true,
      });
    } else if (activity === 'square_dance' && squareOptions.length > 0) {
      // Claim an unoccupied dance spot (Farm Square floor OR open meadow / cider-ring when no square!)
      const lockedIdx = squarePlanCache.get(visitKey)?.spotIdx;
      let chosenSq =
        typeof lockedIdx === 'number'
          ? squareOptions.find((o) => o.spotIdx === lockedIdx)
          : null;
      if (!chosenSq || claimedSquareSpots.has(chosenSq.spotIdx)) {
        const startI = slot % squareOptions.length;
        for (let k = 0; k < squareOptions.length; k++) {
          const cand = squareOptions[(startI + k) % squareOptions.length];
          if (!claimedSquareSpots.has(cand.spotIdx)) {
            chosenSq = cand;
            break;
          }
        }
      }
      chosenSq = chosenSq || squareOptions[slot % squareOptions.length];
      claimedSquareSpots.add(chosenSq.spotIdx);
      const existingPlan = squarePlanCache.get(visitKey);
      const sqSubLegSec = Math.max(3.2, chosenSq.route.totalDist / (speed * 0.94));
      const tBaseActEnd = legInSec + browseDur + sqSubLegSec + 16.0;
      // Only allow upgrading to the extended 14-min party BEFORE they finish their base dance (zero teleports!)
      const canUpgradeParty = t < tBaseActEnd - 0.5;
      const partyTriggeredNow = Boolean(
        options.squarePartyMode ||
          liveFarmerSquareDancers + activeVillagerDancersNow + 1 >= 3 ||
          (options.squareDanceBoost && liveFarmerSquareDancers >= 1)
      );
      const bigPartyDwell = Boolean(existingPlan?.partyExtended || (canUpgradeParty && partyTriggeredNow));
      squarePlanCache.set(visitKey, {
        activity: 'square_dance',
        spotIdx: chosenSq.spotIdx,
        partyExtended: bigPartyDwell,
        drankCider: Boolean(existingPlan?.drankCider),
      });
      someoneDancingInSquare = true;
      subRoute = chosenSq.route;
      // When >= 3 people gather to dance, dance for ~14 in-game minutes (84 real seconds)!
      actDwell = bigPartyDwell ? 84.0 : fairDay ? 20.0 : 16.0;
      const [sqCx, sqCy] = danceCenter || chosenSq.pos;
      actFacingDir = worldDirToScreen(sqCx - chosenSq.pos[0], sqCy - chosenSq.pos[1]);
      extraMeta = {
        squareSpotIdx: chosenSq.spotIdx,
        squareCenter: danceCenter,
        meadowDance: Boolean(chosenSq.meadow) || !parcel.farmSquare,
      };
      if (t >= legInSec + browseDur && t < legInSec + browseDur + sqSubLegSec + actDwell) {
        activeVillagerDancersNow++;
      }
    } else if (activity === 'picnic' && picnicOptions.length > 0) {
      let chosenPic = null;
      const lockedPicIdx = visitPicnicCache.get(visitKey);
      if (Number.isInteger(lockedPicIdx)) {
        const locked = picnicOptions.find((o) => o.spotIdx === lockedPicIdx);
        if (locked && !claimedPicnicIdx.has(locked.spotIdx)) chosenPic = locked;
      }
      if (!chosenPic) {
        for (let k = 0; k < picnicOptions.length; k++) {
          const opt = picnicOptions[(slot + k) % picnicOptions.length];
          if (!claimedPicnicIdx.has(opt.spotIdx)) {
            chosenPic = opt;
            break;
          }
        }
        if (!chosenPic) chosenPic = picnicOptions[slot % picnicOptions.length];
      }
      if (chosenPic) {
        claimedPicnicIdx.add(chosenPic.spotIdx);
        visitPicnicCache.set(visitKey, chosenPic.spotIdx);
        subRoute = chosenPic.route;
        actDwell = fairDay ? 22.0 : 18.0;
        actFacingDir = { facing: 1, screenHeading: Math.PI * 0.42 };
        extraMeta = {
          picnicPos: chosenPic.spot.pos,
          picnicRadius: chosenPic.spot.radius,
          picnicSpotIdx: chosenPic.spotIdx,
        };
      } else {
        activity = 'shop';
      }
    } else if (activity === 'pet_dog') {
      // Wait until the villager finishes shopping at the Farm Stand (`t >= legInSec + browseDur`)
      // before locking onto the live pet's exact position so the pet is actually right there when they arrive!
      if (t >= legInSec + browseDur) {
        const dogPlan = getLockedDogPlan(parcel, route, visitKey, petStates, activePoops);
        if (dogPlan && dogPlan.subRoute) {
          subRoute = dogPlan.subRoute;
          actDwell = 7.5;
          actFacingDir = worldDirToScreen(
            dogPlan.petPos[0] - dogPlan.standPt[0],
            dogPlan.petPos[1] - dogPlan.standPt[1]
          );
          extraMeta = { petId: dogPlan.petId, petPos: dogPlan.petPos };
        } else {
          activity = 'shop';
        }
      }
    } else {
      activity = 'shop';
    }

    const subLegSec = subRoute ? Math.max(3.2, subRoute.totalDist / (speed * 0.94)) : 0;
    const excursionDur = subRoute ? subLegSec + actDwell + subLegSec : 0;
    const activeDur = legInSec + browseDur + excursionDur + legOutSec;

    if (t >= activeDur) {
      // Share their completed plan until the slot turns over, too. A newcomer
      // must not reroll a longer outing and bring someone back onto the road.
      cast.set(visitKey, null);
      continue;
    }

    let castIdx = previousCast.get(visitKey);
    if (!VILLAGER_CAST[castIdx] || used.has(castIdx)) {
      for (let attempt = 0; attempt < VILLAGER_CAST.length; attempt++) {
        const cand = (preferredIdx + attempt * 3) % VILLAGER_CAST.length;
        if (used.has(cand)) continue;
        castIdx = cand;
        if (!reserved.has(cand)) break;
      }
    }
    cast.set(visitKey, castIdx);
    used.add(castIdx);
    const villager = VILLAGER_CAST[castIdx];

    let phase = 'walking_in';
    let sampled;
    let dir;
    let walking = true;
    let sitting = false;
    let fishing = false;
    let pettingDog = false;
    let picnicking = false;
    let dancing = false;
    // A visit can include a walk, picnic or dance even when the counter is empty.
    // A bag, on the other hand, belongs to a specific *completed* transaction.
    const bought = purchasedVisits?.has(visitKey) === true;
    let carryingBag = false;
    let purchaseReady = false;

    const tBrowseEnd = legInSec + browseDur;
    const tSubGoEnd = tBrowseEnd + subLegSec;
    const tActEnd = tSubGoEnd + actDwell;
    const tSubBackEnd = tActEnd + subLegSec;

    if (t < legInSec) {
      phase = 'walking_in';
      sampled = sampleRoute(inRoute, (t / legInSec) * inRoute.totalDist, true);
      dir = { facing: sampled.facing, screenHeading: sampled.screenHeading };
    } else if (t < tBrowseEnd) {
      phase = 'browsing';
      sampled = sampleRoute(inRoute, inRoute.totalDist, true);
      dir = route.browseDir;
      walking = false;
      const browseProg = (t - legInSec) / browseDur;
      purchaseReady = !bought && browseProg >= 0.72;
      carryingBag = bought;
    } else if (subRoute && t < tSubGoEnd) {
      phase = 'walking_to_activity';
      sampled = sampleRoute(subRoute, ((t - tBrowseEnd) / subLegSec) * subRoute.totalDist, true);
      dir = { facing: sampled.facing, screenHeading: sampled.screenHeading };
      carryingBag = bought;
    } else if (subRoute && t < tActEnd) {
      sampled = sampleRoute(subRoute, subRoute.totalDist, true);
      dir = actFacingDir || route.browseDir;
      walking = false;
      if (activity === 'bench') {
        phase = 'sitting_bench';
        sitting = true;
        // About half of quiet bench visits include a paperback by the water.
        extraMeta.reading = createRng(`${visitKey}:paperback`)() < 0.5;
      } else if (activity === 'fish') {
        phase = 'fishing';
        fishing = true;
      } else if (activity === 'picnic') {
        phase = 'picnicking';
        sitting = true;
        picnicking = true;
      } else if (activity === 'pet_dog') {
        // Verify a real outdoor pet is actually right here before showing petting hearts!
        let livePet = null;
        if (Array.isArray(petStates) && petStates.length > 0) {
          const matched = extraMeta.petId
            ? petStates.find(
                (p) =>
                  p &&
                  !p.indoors &&
                  p.visible !== false &&
                  p.pos &&
                  (p.petId === extraMeta.petId || p.pet?.id === extraMeta.petId)
              )
            : null;
          if (matched && Math.hypot(matched.pos[0] - sampled.pos[0], matched.pos[1] - sampled.pos[1]) <= 2.6) {
            livePet = matched;
          } else {
            // Check if any other outdoor pet is right beside them
            livePet =
              petStates.find(
                (p) =>
                  p &&
                  !p.indoors &&
                  p.visible !== false &&
                  p.pos &&
                  Math.hypot(p.pos[0] - sampled.pos[0], p.pos[1] - sampled.pos[1]) <= 2.4
              ) || null;
          }
          if (livePet) {
            phase = 'petting_dog';
            pettingDog = true;
            dir = worldDirToScreen(livePet.pos[0] - sampled.pos[0], livePet.pos[1] - sampled.pos[1]);
            extraMeta = {
              petId: livePet.petId || livePet.pet?.id || extraMeta.petId,
              petPos: [livePet.pos[0], livePet.pos[1], 0],
            };
          } else {
            // Pet wandered off or went indoors -> calmly stand idle instead of petting thin air!
            phase = 'browsing';
            pettingDog = false;
          }
        } else {
          phase = 'petting_dog';
          pettingDog = true;
        }
      } else if (activity === 'square_dance') {
        phase = 'dancing';
        dancing = true;
      } else if (activity === 'cider') {
        // First ~8s sip cider with a mug, then cider-happy dance in place beside the booth!
        const drinkDur = 8.0;
        const intoAct = t - tSubGoEnd;
        if (extraMeta.ciderDanceAfter && intoAct >= drinkDur) {
          phase = 'dancing';
          dancing = true;
          someoneDancingInSquare = true;
          activeVillagerDancersNow++;
        } else {
          phase = 'drinking_cider';
        }
      }
    } else if (subRoute && t < tSubBackEnd) {
      phase = 'walking_from_activity';
      sampled = sampleRoute(subRoute, (1 - (t - tActEnd) / subLegSec) * subRoute.totalDist, false);
      dir = { facing: sampled.facing, screenHeading: sampled.screenHeading };
      carryingBag = bought;
    } else {
      phase = 'walking_out';
      sampled = sampleRoute(outRoute, (1 - (t - tSubBackEnd) / legOutSec) * outRoute.totalDist, false);
      dir = { facing: sampled.facing, screenHeading: sampled.screenHeading };
      carryingBag = bought;
    }

    // Check if villager just stepped right onto a fresh dog/cat poop pile -> stay mad for ~4s (never love poop!)
    let steppedInPoop = false;
    if (!sitting && !fishing && !sampled.isBridge && activePoops.length > 0) {
      for (const pp of activePoops) {
        if (!pp || !pp.pos) continue;
        if (Math.hypot(sampled.pos[0] - pp.pos[0], sampled.pos[1] - pp.pos[1]) <= 1.05) {
          steppedInPoop = true;
          poopMadByVisit.set(visitKey, timeSec + 4.2);
          break;
        }
      }
    }
    if (!steppedInPoop) {
      const madUntil = poopMadByVisit.get(visitKey);
      if (typeof madUntil === 'number' && timeSec < madUntil && timeSec >= madUntil - 6.0) {
        steppedInPoop = true;
      }
    }
    if (steppedInPoop && pettingDog) {
      // Never float love hearts right after stepping in poop!
      pettingDog = false;
      phase = 'browsing';
    }

    // Signal `evaluateParcelPets` to stop, sit & happily face this villager while approaching OR petting!
    if (
      activity === 'pet_dog' &&
      extraMeta.petId &&
      !steppedInPoop &&
      (phase === 'walking_to_activity' || (phase === 'petting_dog' && pettingDog))
    ) {
      activePetCuddles.push({
        petId: extraMeta.petId,
        farmerPos: [sampled.pos[0], sampled.pos[1]],
        farmerName: villager.name,
        phase: pettingDog ? 'petting' : 'to_pet',
        progress: pettingDog ? Math.max(0, Math.min(1, (t - tSubGoEnd) / Math.max(0.1, actDwell))) : 0,
      });
    }

    // Cheerfully wave hello only when a farmer is truly close by on the lane or stand!
    let waving = false;
    let wavingAtFarmerId = null;
    let wavingAtFarmerIdx = -1;
    if (
      !sitting &&
      !fishing &&
      !pettingDog &&
      !steppedInPoop &&
      !dancing &&
      Array.isArray(farmerStates) &&
      farmerStates.length > 0
    ) {
      let bestScore = Infinity;
      for (let fi = 0; fi < farmerStates.length; fi++) {
        const fst = farmerStates[fi];
        if (!fst || !fst.visible || fst.indoors) continue;
        if (
          fst.state === 'sleeping' ||
          fst.state === 'indoors' ||
          fst.state === 'inside_barn' ||
          fst.opacity < 0.45
        ) {
          continue;
        }
        const df = Math.hypot(fst.pos[0] - sampled.pos[0], fst.pos[1] - sampled.pos[1]);
        if (df > 1.68 || fst.isBridge || sampled.isBridge) continue;
        const farmerId = fst.farmerId || parcel.farmers?.[fi]?.id;
        const familiarity = options.relationshipGraph?.getVisitorFamiliarity?.(villager.id, farmerId) || 0;
        const score = df - familiarity * 0.8;
        if (score < bestScore) {
          bestScore = score;
          waving = true;
          wavingAtFarmerIdx = fi;
          wavingAtFarmerId = farmerId || null;
        }
      }
    }

    // Scarecrow Fair / Harvest Supper: Village Pie Baker hands out warm slices — everyone gets happy!
    let gotPie = false;
    let holdingPie = false;
    let gotCider = false;
    let holdingMug = false;
    let happyGlow = 0;
    const browsing = phase === 'browsing';
    const drinkingCider = phase === 'drinking_cider';
    if (pieDay && !steppedInPoop) {
      const nearBaker =
        bakerPos && Math.hypot(sampled.pos[0] - bakerPos[0], sampled.pos[1] - bakerPos[1]) <= 3.6;
      const settledFair =
        browsing ||
        sitting ||
        fishing ||
        picnicking ||
        dancing ||
        pettingDog ||
        drinkingCider ||
        phase === 'walking_from_activity' ||
        carryingBag;
      // Fair day: pie for anyone settled into the festivities; supper/fair also gift anyone near the baker
      if (nearBaker || (fairDay && settledFair) || (pieDay && browsing)) {
        gotPie = true;
        happyGlow = Math.max(happyGlow, nearBaker ? 1.0 : 0.82);
        // Carry a cute slice while strolling / browsing (hands free for fishing, dancing, petting, sitting, cider)
        holdingPie = !sitting && !fishing && !dancing && !pettingDog && !drinkingCider && activity !== 'cider';
      }
    }
    if (fairDay && !steppedInPoop && (drinkingCider || activity === 'cider' || squarePlanCache.get(visitKey)?.drankCider)) {
      gotCider = true;
      happyGlow = Math.max(happyGlow, drinkingCider ? 1.0 : 0.88);
      holdingMug = drinkingCider || (activity === 'cider' && !dancing && !sitting && !fishing && !pettingDog);
      if (holdingMug) holdingPie = false;
    }

    out.push({
      slot,
      visitKey,
      visitCycle,
      villager,
      activity,
      phase,
      pos: [sampled.pos[0], sampled.pos[1], sampled.pos[2]],
      facing: dir.facing,
      screenHeading: dir.screenHeading,
      isBridge: sampled.isBridge,
      walking,
      sitting,
      benchSeat: extraMeta.benchSeat ?? null,
      reading: Boolean(sitting && activity === 'bench' && extraMeta.reading),
      fishing,
      pettingDog,
      picnicking,
      dancing,
      walkCycle: walking ? timeSec * 5.8 + slot * 3.1 : 0,
      carryingBag,
      purchaseReady,
      waving: steppedInPoop || dancing || holdingPie || holdingMug ? false : waving,
      wavingAtFarmerId:
        steppedInPoop || dancing || holdingPie || holdingMug ? null : wavingAtFarmerId,
      wavingAtFarmerIdx:
        steppedInPoop || dancing || holdingPie || holdingMug ? -1 : wavingAtFarmerIdx,
      steppedInPoop,
      gotPie,
      holdingPie,
      gotCider,
      holdingMug,
      drinkingCider,
      happyGlow,
      hasUmbrella: weather === 'rain' || weather === 'storm',
      standPos: route.standPos,
      entrySide: inRoute.sideTag,
      exitSide: outRoute.sideTag,
      ...(picnicking ? { picnicPos: extraMeta.picnicPos, picnicRadius: extraMeta.picnicRadius } : {}),
      ...(fishing ? { bobberPos: extraMeta.bobberPos, fishingSpotId: extraMeta.fishingSpotId } : {}),
      ...(activity === 'fish' && extraMeta.fishingSpotId ? { fishingSpotId: extraMeta.fishingSpotId } : {}),
      ...(dancing || activity === 'square_dance'
        ? { squareSpotIdx: extraMeta.squareSpotIdx, squareCenter: extraMeta.squareCenter, meadowDance: extraMeta.meadowDance }
        : {}),
      ...(pettingDog ? { petPos: extraMeta.petPos } : {}),
      ...(drinkingCider || activity === 'cider' ? { ciderStandPos: extraMeta.ciderStandPos || ciderStandPos } : {}),
    });
  }

  // Ensure NO OTHER visitor can ever walk through an active picnic blanket!
  const activePicnics = out.filter((v) => v.picnicking && v.picnicPos);
  if (activePicnics.length > 0) {
    for (const v of out) {
      if (v.picnicking || v.isBridge) continue;
      for (const pic of activePicnics) {
        const minClear = (pic.picnicRadius || 1.55) + 0.95;
        const dx = v.pos[0] - pic.picnicPos[0];
        const dy = v.pos[1] - pic.picnicPos[1];
        const dist = Math.hypot(dx, dy);
        if (dist < minClear) {
          const ang = dist > 0.01 ? Math.atan2(dy, dx) : 0.4;
          const candA = [pic.picnicPos[0] + Math.cos(ang) * (minClear + 0.12), pic.picnicPos[1] + Math.sin(ang) * (minClear + 0.12)];
          const candB = [pic.picnicPos[0] - Math.cos(ang) * (minClear + 0.12), pic.picnicPos[1] - Math.sin(ang) * (minClear + 0.12)];
          const dryA = !isPointInWater(parcel.creek, candA, 0.7) && !isPointInPond(parcel, candA[0], candA[1], 0.7);
          const pick = dryA ? candA : candB;
          v.pos = [pick[0], pick[1], v.pos[2]];
        }
      }
    }
  }

  // Ensure NO visitor can ever clip through a solid tree trunk!
  const trees = getParcelTrees(parcel);
  if (trees.length > 0) {
    for (const v of out) {
      if (v.isBridge) continue;
      for (const tr of trees) {
        const minClear = tr.r + 0.08;
        const dx = v.pos[0] - tr.x;
        const dy = v.pos[1] - tr.y;
        const dist = Math.hypot(dx, dy);
        if (dist < minClear) {
          const ang = dist > 0.01 ? Math.atan2(dy, dx) : 0.7;
          const candA = [tr.x + Math.cos(ang) * (minClear + 0.06), tr.y + Math.sin(ang) * (minClear + 0.06)];
          const candB = [tr.x - Math.cos(ang) * (minClear + 0.06), tr.y - Math.sin(ang) * (minClear + 0.06)];
          const dryA = !isPointInWater(parcel.creek, candA, 0.55) && !isPointInPond(parcel, candA[0], candA[1], 0.55);
          const pick = dryA ? candA : candB;
          v.pos = [pick[0], pick[1], v.pos[2]];
        }
      }
    }
  }

  villagerPetCuddlesByParcel.set(parcel, activePetCuddles);
  // Publish seat occupancy so next farmer frame won't stack onto a visitor.
  activeCastByParcel.set(parcel, cast);
  noteBenchSeatClaims(parcel, claimedBenchSeats);
  lastWavingHintsByParcel.set(
    parcel,
    out
      .filter((v) => v.waving && v.pos && v.villager?.id)
      .map((v) => ({
        villagerId: v.villager.id,
        villagerName: v.villager.name || 'Visitor',
        visitKey: v.visitKey,
        wavingAtFarmerId: v.wavingAtFarmerId || null,
        wavingAtFarmerIdx: v.wavingAtFarmerIdx ?? -1,
        pos: [v.pos[0], v.pos[1], v.pos[2] || 0],
        waving: true,
      }))
  );
  return out;
}

/**
 * Returns active visitor picnic zones as circular obstacle descriptors
 * so farmers (and other visitors) cleanly steer AROUND every picnic blanket!
 */
export function getActiveVillagerPicnics(parcel, timeSec = 0, options = {}) {
  return picnicZones(evaluateParcelVillagers(parcel, timeSec, options));
}

export function picnicZones(villagers) {
  return villagers
    .filter((v) => v.picnicking && v.picnicPos)
    .map((v) => ({
      id: `picnic_${v.visitKey}`,
      pos: [v.picnicPos[0], v.picnicPos[1]],
      r: (v.picnicRadius || 1.55) + 0.25,
      steerR: (v.picnicRadius || 1.55) + 1.25,
      villagerName: v.villager?.name || 'Visitor',
    }));
}

/**
 * Returns whether any visiting villager is currently dancing (Farm Square OR open-meadow/cider-ring),
 * along with the danceSpot indices they have claimed so farmers can smoothly join an unoccupied spot!
 */
export function getActiveSquareDancers(parcel, timeSec = 0, options = {}) {
  return squareDancers(evaluateParcelVillagers(parcel, timeSec, options));
}

export function squareDancers(villagers) {
  const spots = [];
  let ciderBoost = false;
  for (const v of villagers) {
    if (v.gotCider || v.drinkingCider || v.holdingMug) ciderBoost = true;
    if (v.dancing || (v.activity === 'square_dance' && v.phase === 'walking_to_activity')) {
      if (typeof v.squareSpotIdx === 'number') spots.push(v.squareSpotIdx);
    }
  }
  return { active: spots.length > 0, spots, ciderDanceBoost: ciderBoost };
}

/**
 * Exports dynamic per-visit villager caches (dance spot choices, fishing spots,
 * pet-cuddle target plans, and poop anger timers) so multiple screens stay in lockstep!
 */
export function exportVillagerSimSnapshot(parcel) {
  if (!parcel) return null;
  // Only the current cast travels over the socket. Keep the whole plan:
  // omitting partyExtended can put a late viewer 68 seconds ahead on the path.
  const cast = activeCastByParcel.get(parcel) || new Map();
  const current = (cache) => Object.fromEntries(
    [...(cache.get(parcel) || [])].filter(([key]) => cast.has(key))
  );
  const dogVisits = {};
  const dMap = dogVisitRouteCache.get(parcel);
  if (dMap) {
    for (const [k, v] of dMap) {
      if (!cast.has(k)) continue;
      if (!v) dogVisits[k] = null;
      else if (v.standPt && v.petPos) {
        dogVisits[k] = {
          petId: v.petId,
          petPos: [Number(v.petPos[0].toFixed(2)), Number(v.petPos[1].toFixed(2)), 0],
          standPt: [Number(v.standPt[0].toFixed(2)), Number(v.standPt[1].toFixed(2))],
        };
      }
    }
  }
  return {
    v: 1,
    savedAtMs: Date.now(),
    cast: Object.fromEntries(cast),
    benchSeats: current(visitBenchSeatCache),
    squarePlans: current(visitSquarePlanCache),
    picnicSpots: current(visitPicnicSpotCache),
    fishSpots: current(visitFishSpotCache),
    dogVisits,
    poopMads: current(villagerPoopMadCache),
  };
}

/**
 * Applies a leader's villager snapshot on follower screens so dance partners,
 * fishing spots, pet-cuddle visits, and poop reactions match seamlessly!
 */
export function applyLiveVillagerSync(parcel, snap) {
  if (!parcel || !snap || snap.v !== 1) return false;
  const restore = (cache, entries) => {
    if (entries) cache.set(parcel, new Map(Object.entries(entries)));
  };
  restore(activeCastByParcel, snap.cast);
  restore(visitBenchSeatCache, snap.benchSeats);
  restore(visitSquarePlanCache, snap.squarePlans);
  restore(visitPicnicSpotCache, snap.picnicSpots);
  restore(visitFishSpotCache, snap.fishSpots);
  restore(villagerPoopMadCache, snap.poopMads);
  if (snap.dogVisits && typeof snap.dogVisits === 'object') {
    const route = buildVillagerStandRoute(parcel);
    if (route?.browsePt) {
      const prev = dogVisitRouteCache.get(parcel);
      const dMap = new Map();
      dogVisitRouteCache.set(parcel, dMap);
      for (const [k, v] of Object.entries(snap.dogVisits)) {
        if (!v) {
          dMap.set(k, null);
          continue;
        }
        if (!Array.isArray(v.standPt) || !Array.isArray(v.petPos)) continue;
        const old = prev?.get(k);
        if (old && old.petId === v.petId && old.standPt[0] === v.standPt[0] && old.standPt[1] === v.standPt[1]) {
          dMap.set(k, old);
          continue;
        }
        const subRoute = buildDrySubRoute(parcel, route.browsePt, v.standPt);
        if (subRoute) {
          dMap.set(k, {
            subRoute,
            petId: v.petId,
            petPos: v.petPos,
            standPt: v.standPt,
          });
        }
      }
    }
  }
  return true;
}
