/**
 * Full-Farm Low-Poly 3D (Artazen Edged) World Renderer — 100% Pure Canvas 2D (zero WebGL!).
 *
 * Inspired by Karim Maaloul's *Run Bunny Run* & *The Aviator* fused with Artazen's warm
 * dark-brown storybook edge aesthetic (`Artazen Edged`):
 * - Faceted triangulated meadow terrain & *The Aviator*-style animated triangular creek waves
 * - Faceted low-poly 3D trees (oak, apple with 3D fruit cubes, tiered pine pyramids, willow),
 *   chiseled mossy boulders, bushes, reeds & geometric wildflowers
 * - All 12 Artazen Farmers in smooth-360° Low-Poly 3D Artazen Edged (using exact official
 *   palettes from `ARTAZEN_FARMERS`, with `floraLowPoly3D` for Flora Green!)
 * - *Run Bunny Run*-style Low-Poly 3D Artazen Edged farm pets (dogs, cats) & livestock
 *   (sheep, cows, pigs, hens, geese, and hopping cottontail rabbits!)
 */

import { CAMERA_TURN, SUN_DIR, worldToCameraSpace } from '../core/camera.js';
import { createRng } from '../core/prng.js';
import { localToWorld } from '../core/geometry.js';
import { ARTAZEN_FARMERS } from './farmers.js';
import { drawFloraLowPoly3D } from './floraLowPoly3D.js';
import { edgedInk, harvestColors } from './palette.js';

const TAU = Math.PI * 2;
// Only local models use this shallower pitch; anchors still use the 40° world camera.
const PITCH_RAD = (28 * Math.PI) / 180;
const COS_P = Math.cos(PITCH_RAD);
const SIN_P = Math.sin(PITCH_RAD);

// Transform the same world key as buildings into model axes: right, up, toward.
const LOCAL_SUN = [
  SUN_DIR[0] * Math.cos(CAMERA_TURN) - SUN_DIR[1] * Math.sin(CAMERA_TURN),
  SUN_DIR[2],
  SUN_DIR[0] * Math.sin(CAMERA_TURN) + SUN_DIR[1] * Math.cos(CAMERA_TURN),
];
const FACET_LIGHT = {
  day:     { fill: [0.76, 0.77, 0.76], key: [0.37, 0.35, 0.30] },
  golden:  { fill: [0.76, 0.70, 0.67], key: [0.43, 0.35, 0.20] },
  moonlit: { fill: [0.51, 0.58, 0.64], key: [0.20, 0.25, 0.32] },
};

// --- Shared Tiny 3D Engine (Flat-Shaded Boxes + Pyramids + Artazen Edged Facets) ---
function matMul(a, b) {
  return [
    a[0] * b[0] + a[1] * b[4] + a[2] * b[8],
    a[0] * b[1] + a[1] * b[5] + a[2] * b[9],
    a[0] * b[2] + a[1] * b[6] + a[2] * b[10],
    a[0] * b[3] + a[1] * b[7] + a[2] * b[11] + a[3],

    a[4] * b[0] + a[5] * b[4] + a[6] * b[8],
    a[4] * b[1] + a[5] * b[5] + a[6] * b[9],
    a[4] * b[2] + a[5] * b[6] + a[6] * b[10],
    a[4] * b[3] + a[5] * b[7] + a[6] * b[11] + a[7],

    a[8] * b[0] + a[9] * b[4] + a[10] * b[8],
    a[8] * b[1] + a[9] * b[5] + a[10] * b[9],
    a[8] * b[2] + a[9] * b[6] + a[10] * b[10],
    a[8] * b[3] + a[9] * b[7] + a[10] * b[11] + a[11],
  ];
}
const matT = (x, y, z) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z];
const matS = (sx, sy, sz) => [sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0];
const matRX = (r) => {
  const c = Math.cos(r), s = Math.sin(r);
  return [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0];
};
const matRY = (r) => {
  const c = Math.cos(r), s = Math.sin(r);
  return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0];
};
const matRZ = (r) => {
  const c = Math.cos(r), s = Math.sin(r);
  return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0];
};
const xfPt = (m, p) => [
  m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3],
  m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7],
  m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11],
];

const BOX_FACES = [
  [3, 2, 1, 0], // -Z back  (normal 0, 0, -1)
  [4, 5, 6, 7], // +Z front (normal 0, 0, +1)
  [0, 4, 7, 3], // -X left  (normal -1, 0, 0)
  [5, 1, 2, 6], // +X right (normal +1, 0, 0)
  [7, 6, 2, 3], // +Y top   (normal 0, +1, 0)
  [0, 1, 5, 4], // -Y bot   (normal 0, -1, 0)
];

const hexCache = new Map();
function hexToRgb(hex) {
  if (Array.isArray(hex)) return hex;
  if (!hex || typeof hex !== 'string') return [150, 150, 150];
  let cached = hexCache.get(hex);
  if (cached) return cached;
  const h = hex.startsWith('#') ? hex.slice(1) : hex;
  if (h.length === 6) {
    cached = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  } else {
    cached = [150, 150, 150];
  }
  hexCache.set(hex, cached);
  return cached;
}

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function mixCol(a, b, f) {
  return `rgb(${clampByte(a[0] + (b[0] - a[0]) * f)},${clampByte(a[1] + (b[1] - a[1]) * f)},${clampByte(a[2] + (b[2] - a[2]) * f)})`;
}

// A short contact, distinct from the longer cast shadow drawn with the parcel.
function drawContact(ctx, sx, sy, radius, pal, strength = 0.6) {
  ctx.save();
  ctx.fillStyle = pal.ao;
  ctx.globalAlpha *= strength;
  ctx.beginPath();
  ctx.ellipse(sx + radius * 0.08, sy + radius * 0.07, radius, radius * 0.44, 0.08, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function pushFace(faces, pts, color, emissive = 0, depthBias = 0) {
  const p0 = pts[0], p1 = pts[1], p2 = pts[2];
  const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
  const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
  let nx = ay * bz - az * by;
  let ny = az * bx - ax * bz;
  let nz = ax * by - ay * bx;
  const nLen = Math.hypot(nx, ny, nz) || 1;
  faces.push({ pts, normal: [nx / nLen, ny / nLen, nz / nLen], color, emissive, depthBias });
}

function pushBox(faces, mat, w, h, d, color, opts = {}) {
  const { topX = 1, topZ = 1, botX = 1, botZ = 1, emissive = 0, shearX = 0, depthBias = 0 } = opts;
  const hx = w * 0.5, hy = h * 0.5, hz = d * 0.5;
  const v = [
    [-hx * botX, -hy, -hz * botZ],
    [ hx * botX, -hy, -hz * botZ],
    [ hx * topX + shearX, hy, -hz * topZ],
    [-hx * topX + shearX, hy, -hz * topZ],
    [-hx * botX, -hy,  hz * botZ],
    [ hx * botX, -hy,  hz * botZ],
    [ hx * topX + shearX, hy,  hz * topZ],
    [-hx * topX + shearX, hy,  hz * topZ],
  ].map((p) => xfPt(mat, p));
  for (let i = 0; i < 6; i++) {
    const idx = BOX_FACES[i];
    pushFace(faces, [v[idx[0]], v[idx[1]], v[idx[2]], v[idx[3]]], color, emissive, depthBias);
  }
}

/** 4-sided low-poly pyramid (for iconic *Run Bunny Run* / *Aviator* pine trees & roofs!) */
function pushPyramid(faces, mat, w, h, d, color, apexOffX = 0, apexOffZ = 0) {
  const hx = w * 0.5, hz = d * 0.5;
  const b0 = xfPt(mat, [-hx, 0, -hz]);
  const b1 = xfPt(mat, [ hx, 0, -hz]);
  const b2 = xfPt(mat, [ hx, 0,  hz]);
  const b3 = xfPt(mat, [-hx, 0,  hz]);
  const top = xfPt(mat, [apexOffX, h, apexOffZ]);
  pushFace(faces, [b1, b0, top], color);
  pushFace(faces, [b2, b1, top], color);
  pushFace(faces, [b3, b2, top], color);
  pushFace(faces, [b0, b3, top], color);
  pushFace(faces, [b0, b1, b2, b3], color);
}

/** Octahedral faceted foliage cluster (ultra-clean low-poly tree canopy diamond!) */
function pushCrystal(faces, mat, rx, ry, rz, color) {
  const top = xfPt(mat, [0, ry, 0]);
  const bot = xfPt(mat, [0, -ry * 0.72, 0]);
  const ring = [
    xfPt(mat, [ rx, 0,  0]),
    xfPt(mat, [ 0,  0,  rz]),
    xfPt(mat, [-rx, 0,  0]),
    xfPt(mat, [ 0,  0, -rz]),
  ];
  for (let i = 0; i < 4; i++) {
    const a = ring[i];
    const b = ring[(i + 1) & 3];
    pushFace(faces, [a, top, b], color);
    pushFace(faces, [b, bot, a], color);
  }
}

/** Grounded 6-sided low-poly foliage dome (flat bottom at y=0, plump mid-belly, soft beveled crown — unmistakable bush!) */
function pushBushDome(faces, mat, rx, h, rz, color) {
  const N = 6;
  const bot = [];
  const mid = [];
  const top = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU + 0.25;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    bot.push(xfPt(mat, [ca * rx * 0.84, 0, sa * rz * 0.84]));
    mid.push(xfPt(mat, [ca * rx * 1.04, h * 0.54, sa * rz * 1.04]));
    top.push(xfPt(mat, [ca * rx * 0.48, h, sa * rz * 0.48]));
  }
  const crown = xfPt(mat, [0, h * 1.08, 0]);
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    pushFace(faces, [bot[i], mid[i], mid[j], bot[j]], color);
    pushFace(faces, [mid[i], top[i], top[j], mid[j]], color);
    pushFace(faces, [top[i], crown, top[j]], color);
  }
}

/** Grounded 5-sided low-poly river boulder (wide flat base embedded at y=-0.16, clean chiseled bevels, zero floating underside!) */
function pushGroundedRock(faces, mat, rx, h, rz, color, skewX = 0, skewZ = 0, sides = 5) {
  const N = sides;
  const bot = [];
  const top = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU + 0.35;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // Subtle organic facet asymmetry so stones feel hand-chiseled, never mechanical
    const jBot = 0.94 + 0.12 * Math.sin(i * 2.1 + 0.5);
    const jTop = 0.52 + 0.10 * Math.cos(i * 2.3 + 0.4);
    bot.push(xfPt(mat, [ca * rx * jBot, -0.16, sa * rz * jBot]));
    top.push(xfPt(mat, [ca * rx * jTop + skewX, h, sa * rz * jTop + skewZ]));
  }
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    pushFace(faces, [bot[i], top[i], top[j], bot[j]], color);
  }
  // Clean single flat chiseled top polygon (zero spiderweb lines!)
  pushFace(faces, top.reverse(), color); // Upward normal, so the cap survives backface culling.
}

function flushFaces(ctx, faces, sx, sy, u, lighting, opts = {}) {
  const {
    edged = true,
    edgeAlpha = 0.54,
    pitchCos = COS_P,
    pitchSin = SIN_P,
    lanternCamPos = null,
    lanternStrength = 0,
  } = opts;

  const { fill, key } = FACET_LIGHT[lighting] || FACET_LIGHT.day;

  const list = [];
  for (let i = 0; i < faces.length; i++) {
    const f = faces[i];
    const n = f.normal;
    if (n[1] * pitchSin + n[2] * pitchCos <= -0.02) continue;

    let cx = 0, cy = 0, cz = 0;
    const sPts = new Array(f.pts.length);
    for (let k = 0; k < f.pts.length; k++) {
      const p = f.pts[k];
      cx += p[0]; cy += p[1]; cz += p[2];
      sPts[k] = [sx + p[0] * u, sy - (p[1] * pitchCos - p[2] * pitchSin) * u];
    }
    const inv = 1 / f.pts.length;
    cx *= inv; cy *= inv; cz *= inv;
    const depth = cz * pitchCos + cy * pitchSin + (f.depthBias || 0);

    const ndl = Math.max(0, n[0] * LOCAL_SUN[0] + n[1] * LOCAL_SUN[1] + n[2] * LOCAL_SUN[2]);
    // Soft sky and camera-side bounce keep faces legible under the backlit key.
    const hemi = 0.96 + 0.14 * n[1] + 0.15 * Math.max(0, n[2]);

    let bounce = 0;
    if (lanternCamPos && lanternStrength > 0.04) {
      const d = Math.hypot(cx - lanternCamPos[0], cy - lanternCamPos[1], cz - lanternCamPos[2]) + 1.4;
      bounce = lanternStrength * Math.max(0, 1 - d / 16) * 0.52;
    }

    const base = f.color;
    let r, g, b;
    if (f.emissive > 0.01) {
      r = base[0] * (0.85 + 0.25 * f.emissive);
      g = base[1] * (0.85 + 0.25 * f.emissive);
      b = base[2] * (0.82 + 0.2 * f.emissive);
    } else {
      r = base[0] * (fill[0] * hemi + key[0] * ndl) + bounce * 255;
      g = base[1] * (fill[1] * hemi + key[1] * ndl) + bounce * 188;
      b = base[2] * (fill[2] * hemi + key[2] * ndl) + bounce * 92;
    }

    list.push({ depth, sPts, fill: `rgb(${clampByte(r)},${clampByte(g)},${clampByte(b)})` });
  }

  list.sort((a, b) => a.depth - b.depth);

  ctx.save();
  ctx.lineJoin = 'round';
  const edgeW = edged ? Math.max(0.43, Math.min(1.38, u * 0.30)) : 0.55;
  const edgeColor = edgedInk(edgeAlpha, lighting === 'moonlit');
  for (let i = 0; i < list.length; i++) {
    const q = list[i];
    const p = q.sPts;
    ctx.beginPath();
    ctx.moveTo(p[0][0], p[0][1]);
    for (let k = 1; k < p.length; k++) ctx.lineTo(p[k][0], p[k][1]);
    ctx.closePath();
    ctx.fillStyle = q.fill;
    ctx.fill();
    ctx.strokeStyle = edged ? edgeColor : q.fill;
    ctx.lineWidth = edgeW;
    ctx.stroke();
  }
  ctx.restore();
}

// =============================================================================
// 1. *THE AVIATOR* ROLLING FACETED MEADOW + 3D GRASS BLADES + LOW-POLY PATHS + RIVER
// =============================================================================
const terrainGridCache = new WeakMap();

function getTerrainTriGrid(parcel) {
  let cached = terrainGridCache.get(parcel);
  if (cached) return cached;
  const rng = createRng(`${parcel.seed}:lp-terrain3`);
  // Cover full isometric viewport even when zoomed all the way out or panned to far corners!
  const minX = -145, maxX = 145;
  const minY = -115, maxY = 115;
  const stepX = 5.4;
  const stepY = 5.2;
  const cols = Math.ceil((maxX - minX) / stepX);
  const rows = Math.ceil((maxY - minY) / stepY);
  const pts = [];
  for (let r = 0; r <= rows; r++) {
    const row = [];
    for (let c = 0; c <= cols; c++) {
      const bx = minX + c * stepX;
      const by = minY + r * stepY;
      const edge = c === 0 || c === cols || r === 0 || r === rows;
      const wx = bx + (edge ? 0 : (rng() - 0.5) * stepX * 0.46);
      const wy = by + (edge ? 0 : (rng() - 0.5) * stepY * 0.46);
      // Gentle virtual 3D hill elevation for true directional sunlit vs shaded facets!
      const wz =
        Math.sin(wx * 0.14 + 0.6) * Math.cos(wy * 0.16 - 0.3) * 0.52 +
        (rng() - 0.5) * 0.34;
      row.push([wx, wy, wz]);
    }
    pts.push(row);
  }
  const tris = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = pts[r][c], b = pts[r][c + 1], d = pts[r + 1][c], e = pts[r + 1][c + 1];
      const flip = ((r + c) & 1) === 0;
      const pair = flip ? [[a, b, e], [a, e, d]] : [[a, b, d], [b, e, d]];
      for (const tri of pair) {
        const ax = tri[1][0] - tri[0][0], ay = tri[1][1] - tri[0][1], az = tri[1][2] - tri[0][2];
        const bx = tri[2][0] - tri[0][0], by = tri[2][1] - tri[0][1], bz = tri[2][2] - tri[0][2];
        let nx = ay * bz - az * by;
        let ny = az * bx - ax * bz;
        let nz = ax * by - ay * bx;
        if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
        const nL = Math.hypot(nx, ny, nz) || 1;
        const ndl = (nx * SUN_DIR[0] + ny * SUN_DIR[1] + nz * SUN_DIR[2]) / nL;
        const shade = Math.round(Math.max(-6, Math.min(6, (ndl - SUN_DIR[2]) * 34)));
        // Even flat faces contribute edges to the meadow linework.
        tris.push({ tri, shade });
      }
    }
  }

  // Scattered 3D low-poly grass tuft blades across the pasture (away from river & paths!)
  const tufts = [];
  const nearPath = (wx, wy) => {
    for (const p of parcel.paths || []) {
      const r2 = ((p.width || 2.2) * 0.72) ** 2;
      for (let i = 0; i < p.samples.length; i += 2) {
        const dx = wx - p.samples[i][0];
        const dy = wy - p.samples[i][1];
        if (dx * dx + dy * dy < r2) return true;
      }
    }
    return false;
  };
  const nearCreek = (wx, wy) => {
    const cl = parcel.creek?.centerline || [];
    const r2 = ((parcel.creek?.width || 5.2) * 0.78) ** 2;
    for (let i = 0; i < cl.length; i += 2) {
      const cx = cl[i].x ?? cl[i][0];
      const cy = cl[i].y ?? cl[i][1];
      const dx = wx - cx;
      const dy = wy - cy;
      if (dx * dx + dy * dy < r2) return true;
    }
    return false;
  };
  for (let i = 0; i < 460; i++) {
    const wx = rng.range(-92, 92);
    const wy = rng.range(-70, 70);
    if (nearPath(wx, wy) || nearCreek(wx, wy)) continue;
    tufts.push({
      pos: [wx, wy],
      size: rng.range(0.82, 1.48),
      phase: rng.range(0, TAU),
      tone: rng.chance(0.55) ? 1 : 0,
      lush: rng.chance(0.38),
    });
  }

  cached = { tris, tufts };
  terrainGridCache.set(parcel, cached);
  return cached;
}

const outerHorizonTreesCache = new WeakMap();

/**
 * Generates a deterministic, cached wilderness ring of Low-Poly border trees in the outer meadow
 * BEYOND the playable parcel bounds so zoomed-out & panned outer corners are framed with lush forest
 * without ever touching gameplay paths, crops, bridges, or parcel placement validation!
 */
export function getOuterHorizonTrees(parcel) {
  if (!parcel) return [];
  let cached = outerHorizonTreesCache.get(parcel);
  if (cached) return cached;
  const rng = createRng(`${parcel.seed}:lp-outer-trees1`);
  const halfW = (parcel.width || 64) * 0.5;
  const halfH = (parcel.height || 42) * 0.5;
  const creek = parcel.creek;
  const cl = creek?.centerline || [];
  const creekClear = (creek?.width || 5.2) * 0.85 + 3.4;

  // Extrapolate creek endpoints linearly so distant outer trees never sit inside the river extensions!
  const firstC = cl.length ? [cl[0].x ?? cl[0][0], cl[0].y ?? cl[0][1]] : null;
  const nextC = cl.length > 1 ? [cl[1].x ?? cl[1][0], cl[1].y ?? cl[1][1]] : null;
  const lastC = cl.length ? [cl[cl.length - 1].x ?? cl[cl.length - 1][0], cl[cl.length - 1].y ?? cl[cl.length - 1][1]] : null;
  const prevC = cl.length > 1 ? [cl[cl.length - 2].x ?? cl[cl.length - 2][0], cl[cl.length - 2].y ?? cl[cl.length - 2][1]] : null;

  const distPointToRay = (px, py, ox, oy, dx, dy) => {
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const proj = Math.max(0, (px - ox) * ux + (py - oy) * uy);
    return Math.hypot(px - (ox + ux * proj), py - (oy + uy * proj));
  };

  const nearExtendedCreek = (wx, wy) => {
    const r2 = creekClear * creekClear;
    for (let i = 0; i < cl.length; i += 2) {
      const cx = cl[i].x ?? cl[i][0];
      const cy = cl[i].y ?? cl[i][1];
      const dx = wx - cx;
      const dy = wy - cy;
      if (dx * dx + dy * dy < r2) return true;
    }
    if (firstC && nextC) {
      if (distPointToRay(wx, wy, firstC[0], firstC[1], firstC[0] - nextC[0], firstC[1] - nextC[1]) < creekClear) {
        return true;
      }
    }
    if (lastC && prevC) {
      if (distPointToRay(wx, wy, lastC[0], lastC[1], lastC[0] - prevC[0], lastC[1] - prevC[1]) < creekClear) {
        return true;
      }
    }
    return false;
  };

  // Keep extended east/west road entry corridors visually open
  const roadYs = [];
  for (const p of parcel.paths || []) {
    if (!p.samples?.length) continue;
    const s0 = p.samples[0];
    const s1 = p.samples[p.samples.length - 1];
    if (Math.abs(s0[0]) > halfW - 3) roadYs.push({ side: Math.sign(s0[0]), y: s0[1] });
    if (Math.abs(s1[0]) > halfW - 3) roadYs.push({ side: Math.sign(s1[0]), y: s1[1] });
  }
  const nearExtendedRoad = (wx, wy) => {
    for (const r of roadYs) {
      if (Math.sign(wx) === r.side && Math.abs(wy - r.y) < 4.6) return true;
    }
    return false;
  };

  const existingTrees = (parcel.objects || []).filter(
    (o) => o.assetId === 'tree_oak' || o.assetId === 'tree_pine' || o.assetId === 'tree_willow' || o.assetId === 'tree_apple'
  );
  const trees = [];
  const treeKinds = ['tree_pine', 'tree_oak', 'tree_pine', 'tree_oak', 'tree_oak'];

  for (let attempt = 0; attempt < 420 && trees.length < 78; attempt++) {
    const wx = rng.range(-86, 86);
    const wy = rng.range(-66, 66);
    // Strictly outside the playable farm parcel margin!
    if (Math.abs(wx) < halfW + 2.6 && Math.abs(wy) < halfH + 2.6) continue;
    if (nearExtendedCreek(wx, wy) || nearExtendedRoad(wx, wy)) continue;

    // Gentle organic clustering so distant woods feel natural (not a rigid grid!)
    const cluster =
      Math.sin(wx * 0.11 + 0.7) * Math.cos(wy * 0.13 - 0.5) +
      Math.sin((wx + wy) * 0.07) * 0.5;
    if (cluster < -0.58 && rng() < 0.72) continue;

    let tooClose = false;
    for (let i = 0; i < trees.length; i++) {
      const dx = wx - trees[i].position[0];
      const dy = wy - trees[i].position[1];
      if (dx * dx + dy * dy < 4.4 * 4.4) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;
    for (let i = 0; i < existingTrees.length; i++) {
      const dx = wx - existingTrees[i].position[0];
      const dy = wy - existingTrees[i].position[1];
      if (dx * dx + dy * dy < 4.0 * 4.0) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const assetId = treeKinds[Math.floor(rng() * treeKinds.length)];
    trees.push({
      id: `outer_tree_${trees.length}`,
      assetId,
      position: [wx, wy, 0],
      scale: rng.range(0.86, 1.24),
      variant: Math.floor(rng() * 3),
      isOuterHorizon: true,
    });
  }

  outerHorizonTreesCache.set(parcel, trees);
  return trees;
}

// Cache just the last view per parcel. Only fills and blade tips move at rest.
function projectMeadow(grid, vp) {
  const cw = vp.canvasW || 1600;
  const ch = vp.canvasH || 900;
  const key = `${cw}:${ch}:${vp.originX}:${vp.originY}:${vp.scale}`;
  if (vp.originX != null && grid.view?.key === key) return grid.view;
  const planes = new Map();
  const edges = [];
  const projected = new Map();
  const project = (point) => {
    if (!projected.has(point)) projected.set(point, vp.projectGround(point));
    return projected.get(point);
  };
  // Neighbours trace their shared edge in opposite directions. Keep just
  // one direction so the line stays equally fine between all pairs of faces.
  const addEdge = (a, b) => {
    if (a[0] < b[0] || (a[0] === b[0] && a[1] < b[1])) edges.push(a, b);
  };
  for (const { tri, shade } of grid.tris) {
    const p0 = project(tri[0]);
    const p1 = project(tri[1]);
    const p2 = project(tri[2]);
    if (
      Math.max(p0[0], p1[0], p2[0]) < -32 ||
      Math.min(p0[0], p1[0], p2[0]) > cw + 32 ||
      Math.max(p0[1], p1[1], p2[1]) < -32 ||
      Math.min(p0[1], p1[1], p2[1]) > ch + 32
    ) {
      continue;
    }
    addEdge(p0, p1);
    addEdge(p1, p2);
    addEdge(p2, p0);
    if (!shade) continue;
    if (!planes.has(shade)) planes.set(shade, []);
    planes.get(shade).push([p0, p1, p2]);
  }
  const tufts = [];
  for (const tuft of grid.tufts) {
    const [sx, sy] = vp.projectGround(tuft.pos);
    if (sx >= -24 && sx <= cw + 24 && sy >= -24 && sy <= ch + 24) tufts.push({ ...tuft, sx, sy });
  }
  grid.view = { key, planes, edges, tufts };
  return grid.view;
}

export function drawLowPolyTerrainFacets(ctx, parcel, vp, pal, lighting, timeSec = 0) {
  const { planes, edges, tufts } = projectMeadow(getTerrainTriGrid(parcel), vp);
  const alpha = ctx.globalAlpha;
  ctx.save();
  ctx.lineJoin = 'round';
  for (const [shade, tris] of planes) {
    ctx.fillStyle = shade > 0 ? pal.meadowSun : pal.meadowShade;
    ctx.globalAlpha = alpha * Math.abs(shade) * (pal.snowy && shade > 0 ? 0.045 : 0.032);
    ctx.beginPath();
    for (const [p0, p1, p2] of tris) {
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.closePath();
    }
    ctx.fill();
  }

  const sc = vp.scale;
  ctx.strokeStyle = pal.snowy ? pal.meadowShade : pal.ink;
  ctx.globalAlpha = alpha * (pal.snowy ? 0.28 : lighting === 'moonlit' ? 0.22 : 0.135);
  ctx.lineWidth = Math.max(0.45, Math.min(1.05, sc * 0.026));
  ctx.beginPath();
  for (let i = 0; i < edges.length; i += 2) {
    const a = edges[i], b = edges[i + 1];
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
  }
  ctx.stroke();

  const bladeHi = pal.meadowSun;
  const bladeMid = pal.meadowMid;
  ctx.globalAlpha = alpha * (pal.snowy ? 0.55 : 0.78);
  ctx.lineWidth = Math.max(0.45, Math.min(0.9, sc * 0.026));
  ctx.strokeStyle = edgedInk(0.26, lighting === 'moonlit');
  for (const tf of tufts) {
    const { sx, sy } = tf;
    const h = sc * 0.235 * tf.size;
    const w = sc * 0.125 * tf.size;
    const sway = Math.sin(timeSec * 0.92 + tf.phase) * w * 0.38;
    // Left angled blade triangle
    ctx.fillStyle = tf.tone ? bladeMid : bladeHi;
    ctx.beginPath();
    ctx.moveTo(sx - w * 1.15, sy);
    ctx.lineTo(sx - w * 0.15, sy);
    ctx.lineTo(sx - w * 1.35 + sway, sy - h * 0.85);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Center tall sunlit prism blade
    ctx.fillStyle = bladeHi;
    ctx.beginPath();
    ctx.moveTo(sx - w * 0.45, sy + h * 0.08);
    ctx.lineTo(sx + w * 0.55, sy + h * 0.08);
    ctx.lineTo(sx + w * 0.25 + sway * 1.15, sy - h * 1.15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Right blade triangle
    ctx.fillStyle = bladeMid;
    ctx.beginPath();
    ctx.moveTo(sx + w * 0.25, sy);
    ctx.lineTo(sx + w * 1.2, sy);
    ctx.lineTo(sx + w * 1.55 + sway * 0.9, sy - h * 0.78);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Extra 4th lush foreground blade on dense meadow clusters
    if (tf.lush && h > 6) {
      ctx.fillStyle = bladeHi;
      ctx.beginPath();
      ctx.moveTo(sx - w * 0.9, sy + h * 0.14);
      ctx.lineTo(sx + w * 0.1, sy + h * 0.14);
      ctx.lineTo(sx - w * 0.55 + sway * 1.1, sy - h * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Crisp Low-Poly 3D Faceted Paths & Raised Beveled Flagstone Slabs!
 */
/**
 * Faceted stepping stones along the painted woodland trails.
 */
export function drawLowPolyWoodlandTrails(ctx, parcel, vp, pal, lighting) {
  const sites = parcel.woodland?.sites;
  if (!sites?.length) return;
  const pathStyle = parcel.style?.pathStyle || 'warm-sand';
  const pathPal = pal.pathStyles?.[pathStyle] || { base: pal.pathBase, light: pal.pathLight, stone: pal.pathBase };
  const night = lighting === 'moonlit';
  const lightRgb = hexToRgb(pathPal.light || pal.pathLight);
  const stoneRgb = hexToRgb(pathPal.stone || pathPal.base || pal.pathBase).map((c, k) => c * 0.55 + [150, 152, 146][k] * 0.45);
  const rng = createRng(`${parcel.seed}::lp-woodland-trail`);
  const stoneStroke = edgedInk(0.12, night);
  const lip = edgedInk(0.24, night);

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(0.45, Math.min(0.9, vp.scale * 0.022));
  for (const { trail, marked } of sites) {
    if (marked === false) continue;
    // Occasional stones, spaced by distance walked and set to either side.
    let walked = 0;
    let next = rng.range(2.2, 3.4);
    for (let i = 1; i < trail.length - 1; i++) {
      const [ax, ay] = trail[i - 1];
      const [x, y] = trail[i];
      walked += Math.hypot(x - ax, y - ay);
      if (walked < next) continue;
      next = walked + rng.range(1.8, 3.6);
      const [bx, by] = trail[i + 1];
      const ang = Math.atan2(by - ay, bx - ax);
      const side = (rng.chance(0.5) ? 1 : -1) * rng.range(0.04, 0.16);
      const cx = x - Math.sin(ang) * side, cy = y + Math.cos(ang) * side;
      const r = rng.range(0.19, 0.27);
      const sides = rng.chance(0.5) ? 5 : 6;
      const spin = rng.range(0, TAU);
      const ring = [];
      for (let k = 0; k < sides; k++) {
        const a = spin + (k / sides) * TAU;
        const rr = r * rng.range(0.78, 1.08);
        ring.push(vp.projectGround([cx + Math.cos(a) * rr * 1.25, cy + Math.sin(a) * rr]));
      }
      const [px, py] = vp.projectGround([cx, cy]);
      const lift = Math.max(0.6, vp.scale * 0.035);
      ctx.fillStyle = lip;
      ctx.beginPath();
      ring.forEach(([u, v], k) => (k ? ctx.lineTo(u, v + lift) : ctx.moveTo(u, v + lift)));
      ctx.closePath();
      ctx.fill();
      for (let k = 0; k < sides; k++) {
        const p0 = ring[k], p1 = ring[(k + 1) % sides];
        const tone = 0.28 + ((k + i) % 3) * 0.2;
        ctx.fillStyle = mixCol(stoneRgb, lightRgb, night ? tone * 0.5 : tone);
        ctx.strokeStyle = stoneStroke;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(p0[0], p0[1]);
        ctx.lineTo(p1[0], p1[1]);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

/**
 * Faceted woodland stops: stones, ferns, blooms, morels, a fallen log, a tent,
 * a fire ring, lookout boulders and fishing reeds, at ~20 units per metre.
 */
export function drawLowPolyWoodlandSite(ctx, sx, sy, scale, pal, id, opts = {}) {
  const { lighting = 'day', timeSec = 0, glow = false } = opts;
  const u = (scale * 1.48) / 30.0;
  const faces = [];
  const rgb = (c) => hexToRgb(c);
  const snow = pal.snowy ? rgb(pal.meadowSun) : null;
  const moss = snow || rgb(pal.stoneMoss || pal.shrub[2]);
  const leaf = rgb(pal.shrub[2]), leafDark = rgb(pal.shrub[1]);
  const bark = rgb(pal.trunk[1]), barkLight = rgb(pal.trunk[2]), heart = rgb(pal.trunk[3]);

  const stone = (x, z, w, h, d, mossy = true, turn = 0) => {
    const m = matMul(matT(x, h * 0.5, z), matRY(turn));
    pushBox(faces, m, w, h, d, rgb(pal.stone[2]), { topX: 0.72, topZ: 0.7 });
    if (mossy) pushBox(faces, matMul(m, matT(0, h * 0.52, 0)), w * 0.66, h * 0.16, d * 0.6, moss, { topX: 0.7, topZ: 0.7 });
  };
  const fern = (x, z, size = 1) => {
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * TAU + 0.4;
      const m = matMul(matT(x, 0, z), matMul(matRY(a), matMul(matRZ(-0.62), matT(0, 3.4 * size, 0))));
      pushBox(faces, m, 0.8 * size, 7 * size, 2.6 * size, k % 2 ? leaf : leafDark, { topX: 0.3, topZ: 0.2 });
    }
  };
  const bloom = (x, z, h, color) => {
    if (pal.snowy) return;
    pushBox(faces, matT(x, h * 0.5, z), 0.6, h, 0.6, leaf);
    pushBox(faces, matT(x, h + 0.9, z), 2, 1.8, 2, color, { topX: 0.7, topZ: 0.7 });
  };
  const morel = (x, z, s) => {
    pushBox(faces, matT(x, 1.6 * s, z), 1.6 * s, 3.2 * s, 1.6 * s, rgb(pal.pathLight));
    const gold = pal.crops?.mushroomGold || ['#8a5a2a', '#c98a44', '#e2b56a'];
    pushBox(faces, matT(x, 4.6 * s, z), 3.2 * s, 3.6 * s, 3.2 * s, rgb(gold[1]), { topX: 0.35, topZ: 0.35 });
  };

  ctx.save();
  ctx.fillStyle = pal.ao || 'rgba(18, 32, 20, 0.22)';
  ctx.beginPath();
  const wide = id === 'log' || id === 'camp' || id === 'lookout';
  ctx.ellipse(sx, sy + u, u * (wide ? 24 : 15), u * (wide ? 24 : 15) * SIN_P * 0.7, 0, 0, TAU);
  ctx.fill();

  if (id === 'log') {
    // Octagonal trunk lying screen-aligned, sat on along its top.
    const ring = (x, r) => Array.from({ length: 8 }, (_, k) => {
      const a = (k + 0.5) * (TAU / 8);
      return [x, 2.9 + Math.sin(a) * r, Math.cos(a) * r];
    });
    const left = ring(-19, 2.75), right = ring(19, 2.6);
    for (let k = 0; k < 8; k++) {
      const n = (k + 1) % 8;
      pushFace(faces, [right[k], right[n], left[n], left[k]], k % 2 ? barkLight : bark);
    }
    pushFace(faces, left, heart);
    pushFace(faces, [...right].reverse(), heart);
    pushBox(faces, matT(-3, 5.75, -0.4), 12, 0.6, 3.2, moss, { topX: 0.8 });
    fern(-21.5, 2.5, 0.8);
    fern(21, -1.5, 0.9);
  } else if (id === 'camp') {
    // Canvas A-frame, opening toward the camera.
    const canvas = snow || rgb(pal.pathLight);
    const lean = 0.69;
    pushBox(faces, matMul(matT(-6.3, 7.6, 0), matRZ(-lean)), 1, 20, 26, canvas);
    pushBox(faces, matMul(matT(6.3, 7.6, 0), matRZ(lean)), 1, 20, 26, canvas.map((c) => c * 0.86));
    pushBox(faces, matT(0, 15.2, 0), 1.3, 1.3, 28, bark);
    pushBox(faces, matT(0, 5.5, 13.2), 7, 11, 0.5, glow ? [255, 210, 120] : [44, 40, 36], { topX: 0.06, emissive: glow ? 0.7 : 0 });
    for (const x of [-13, 13]) pushBox(faces, matT(x, 1, 13.5), 0.8, 2, 0.8, bark);
  } else if (id === 'fire-ring') {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU;
      pushBox(faces, matMul(matT(Math.cos(a) * 6.2, 1.1, Math.sin(a) * 6.2), matRY(a)), 2.8, 2.2, 2.4, rgb(pal.stone[2]));
    }
    pushBox(faces, matT(0, 0.4, 0), 8, 0.8, 8, [52, 44, 40]);
    for (const a of [0.3, 1.9]) pushBox(faces, matMul(matT(0, 1.2, 0), matRY(a)), 8, 1.4, 1.4, bark);
  } else if (id === 'clearing' || id === 'fireflies') {
    const blooms = id === 'fireflies' ? [pal.crops?.lavender?.[2] || '#9b8fd6'] : pal.flowers;
    for (let k = 0; k < 9; k++) {
      const a = k * 2.4, r = 3 + (k % 3) * 3.2;
      bloom(Math.cos(a) * r, Math.sin(a) * r * 0.8, 3 + (k % 4) * 0.9, rgb(blooms[k % blooms.length]));
    }
    fern(-9, 4, 0.8);
    stone(id === 'fireflies' ? -10 : 10, -2, 7, 3.6, 5.5);
  } else if (id === 'oak') {
    stone(-6, 5, 6, 3.2, 5);
    stone(6, 6, 4.6, 2.6, 4, true, 0.6);
    fern(-10, 6, 0.8);
    fern(10, 3, 0.7);
  } else if (id === 'morels') {
    stone(-6, -2, 10, 4.8, 8);
    fern(8, 0, 0.9);
    if (!pal.snowy) {
      morel(-2, 4, 0.9);
      morel(4, 5, 0.72);
      morel(1, 1, 0.62);
    }
  } else if (id === 'lookout') {
    stone(-4, 0, 18, 9, 14);
    stone(-2, -1, 10, 5, 8, true, 0.5);
    stone(10, 4, 8, 4.4, 6, false, 0.3);
    fern(-14, 4, 0.85);
  } else if (id === 'bend') {
    stone(-6, 2, 8, 3.8, 6);
    stone(5, 4, 5, 2.8, 4.4, false, 0.4);
    for (let i = -3; i <= 3; i++) {
      const sway = Math.sin(timeSec * 1.8 + i) * 0.08;
      const m = matMul(matT(i * 2.6, 0, -3 + (i % 2) * 1.5), matRZ(sway));
      pushBox(faces, matMul(m, matT(0, 6, 0)), 0.7, 12 - Math.abs(i), 0.7, rgb(pal.willow[2]));
      if (i % 2 === 0 && !pal.snowy) pushBox(faces, matMul(m, matT(0, 11.5 - Math.abs(i), 0)), 1.3, 2.6, 1.3, bark);
    }
  }
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.5 });
  ctx.restore();
}

export function drawLowPolyPaths(ctx, parcel, vp, pal, lighting) {
  const pathStyle = parcel.style?.pathStyle || 'warm-sand';
  const pathPal = pal.pathStyles?.[pathStyle] || {
    edge: pal.pathEdge,
    base: pal.pathBase,
    light: pal.pathLight,
    speck: pal.pathSpeck,
    stone: pal.pathBase,
  };
  const night = lighting === 'moonlit';
  const baseRgb = hexToRgb(pathPal.base);
  const lightRgb = hexToRgb(pathPal.light);
  const edgeRgb = hexToRgb(pathPal.edge);
  const stoneRgb = hexToRgb(pathPal.stone || pathPal.light);

  const rawPaths = (parcel.paths || []).filter((p) => (p.samples || []).length >= 2);
  if (rawPaths.length === 0) return;

  // Point-to-segment distance helper in world coordinates (meters)
  const ptSegDist = (px, py, ax, ay, bx, by) => {
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 > 1e-6 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  };

  // Precompute deterministic low-poly ribbon geometry for every path
  const built = [];
  for (const path of rawPaths) {
    const raw = path.samples;
    const pRng = createRng(`${parcel.seed}:lp-path:${path.id}`);
    const samples = [];
    for (let i = 0; i < raw.length; i += 2) samples.push(raw[i]);
    if (samples[samples.length - 1] !== raw[raw.length - 1]) samples.push(raw[raw.length - 1]);

    const halfW = (path.width || 2.1) * 0.46;
    const leftW = [];
    const rightW = [];
    const midW = [];
    for (let i = 0; i < samples.length; i++) {
      const prev = samples[Math.max(0, i - 1)];
      const next = samples[Math.min(samples.length - 1, i + 1)];
      const dx = next[0] - prev[0];
      const dy = next[1] - prev[1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const jL = halfW * (0.94 + pRng() * 0.14);
      const jR = halfW * (0.94 + pRng() * 0.14);
      leftW.push([samples[i][0] + nx * jL, samples[i][1] + ny * jL]);
      rightW.push([samples[i][0] - nx * jR, samples[i][1] - ny * jR]);
      midW.push([samples[i][0] + nx * (pRng() - 0.5) * 0.2, samples[i][1] + ny * (pRng() - 0.5) * 0.2]);
    }
    built.push({
      path,
      pRng,
      samples,
      halfW,
      leftW,
      rightW,
      midW,
      leftPts: leftW.map((pt) => vp.projectGround(pt)),
      rightPts: rightW.map((pt) => vp.projectGround(pt)),
      midPts: midW.map((pt) => vp.projectGround(pt)),
      centerPts: samples.map((pt) => vp.projectGround(pt)),
    });
  }

  // Detect true path-to-path T-junctions & crossings so intersections merge cleanly into ONE neat joining point!
  const junctions = [];
  const addJunction = (wx, wy, rad) => {
    for (const j of junctions) {
      if (Math.hypot(j.x - wx, j.y - wy) < 2.65) {
        j.x = (j.x + wx) * 0.5;
        j.y = (j.y + wy) * 0.5;
        j.r = Math.max(j.r, rad);
        return;
      }
    }
    junctions.push({ x: wx, y: wy, r: rad });
  };

  for (let a = 0; a < built.length; a++) {
    const pa = built[a];
    for (let b = 0; b < built.length; b++) {
      if (a === b) continue;
      const pb = built[b];
      // Check if either endpoint of path A terminates on or near path B (T-junction)
      for (const endIdx of [0, pa.samples.length - 1]) {
        const ep = pa.samples[endIdx];
        for (let k = 0; k < pb.samples.length - 1; k++) {
          const d = ptSegDist(ep[0], ep[1], pb.samples[k][0], pb.samples[k][1], pb.samples[k + 1][0], pb.samples[k + 1][1]);
          if (d <= Math.max(pa.halfW, pb.halfW) * 1.35) {
            addJunction(ep[0], ep[1], Math.max(pa.halfW, pb.halfW) * 0.94);
            break;
          }
        }
      }
      // Check mid-path crossings (X-crossings) once per pair (a < b)
      if (a < b) {
        for (let i = 1; i < pa.samples.length - 1; i++) {
          const sp = pa.samples[i];
          for (let k = 0; k < pb.samples.length - 1; k++) {
            const d = ptSegDist(sp[0], sp[1], pb.samples[k][0], pb.samples[k][1], pb.samples[k + 1][0], pb.samples[k + 1][1]);
            if (d <= (pa.halfW + pb.halfW) * 0.65) {
              addJunction(sp[0], sp[1], Math.max(pa.halfW, pb.halfW) * 0.96);
              break;
            }
          }
        }
      }
    }
  }

  // Optional Village Farm Square courtyard plaza seamlessly unified with the central crossroads!
  const farmSquare = parcel.farmSquare || null;
  const makePolygon = (wx, wy, rad, sides = 8, phase = 0.2) => {
    const pts = [];
    for (let k = 0; k < sides; k++) {
      const ang = (k / sides) * Math.PI * 2 + phase;
      pts.push(vp.projectGround([wx + Math.cos(ang) * rad, wy + Math.sin(ang) * rad]));
    }
    return pts;
  };
  const makeOctagon = (wx, wy, rad) => makePolygon(wx, wy, rad, 8, 0.2);

  // Drop smaller redundant junctions already subsumed inside a Farm Square courtyard
  const visibleJunctions = farmSquare
    ? junctions.filter(
        (j) => Math.hypot(j.x - farmSquare.center[0], j.y - farmSquare.center[1]) >= farmSquare.radius * 0.85
      )
    : junctions;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const borderW = Math.max(0.95, Math.min(1.85, vp.scale * 0.044));
  const facetStroke = edgedInk(0.095, night);
  const edgeStroke = edgedInk(0.45, night);

  const traceRibbon = (b) => {
    ctx.beginPath();
    b.leftPts.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
    for (let i = b.rightPts.length - 1; i >= 0; i--) ctx.lineTo(b.rightPts[i][0], b.rightPts[i][1]);
    ctx.closePath();
  };

  // PASS 1: Unified Exterior Dark Border across ALL paths & junction hubs FIRST.
  // Because Pass 2 fills all interiors on top, dark outlines ONLY survive on the true outer
  // perimeter of the merged path network — ZERO overlapping border seams across intersections!
  ctx.strokeStyle = edgeStroke;
  ctx.fillStyle = edgeStroke;
  ctx.lineWidth = borderW * 2.1;
  for (const b of built) {
    traceRibbon(b);
    ctx.stroke();
  }
  for (const j of visibleJunctions) {
    const oct = makeOctagon(j.x, j.y, j.r);
    ctx.beginPath();
    oct.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
    ctx.closePath();
    ctx.stroke();
  }
  if (farmSquare) {
    const sqOuter = makePolygon(farmSquare.center[0], farmSquare.center[1], farmSquare.radius, 12, Math.PI / 12);
    ctx.beginPath();
    sqOuter.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
    ctx.closePath();
    ctx.stroke();
  }

  // PASS 2: Unified Seamless Earth Roadbed Fill (completely erases every interior junction seam!)
  ctx.fillStyle = pathPal.base;
  for (const b of built) {
    traceRibbon(b);
    ctx.fill();
  }
  for (const j of visibleJunctions) {
    const oct = makeOctagon(j.x, j.y, j.r);
    ctx.beginPath();
    oct.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
    ctx.closePath();
    ctx.fill();
  }
  if (farmSquare) {
    const sqOuter = makePolygon(farmSquare.center[0], farmSquare.center[1], farmSquare.radius, 12, Math.PI / 12);
    ctx.beginPath();
    sqOuter.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
    ctx.closePath();
    ctx.fill();
  }

  // PASS 3: Soft Faceted Low-Poly Gravel Triangulation + Unified Radial Crossroads Hubs + Farm Square!
  // Clip facets strictly inside the merged union silhouette and skip overlapping end triangles
  // inside junction hubs & Farm Square so T-junctions & plazas blend cleanly without cut lines.
  const inAnyJunction = (wx, wy, pad = 0.85) =>
    visibleJunctions.some((j) => Math.hypot(wx - j.x, wy - j.y) < j.r * pad) ||
    (farmSquare && Math.hypot(wx - farmSquare.center[0], wy - farmSquare.center[1]) < farmSquare.radius * 0.96);

  ctx.lineWidth = Math.max(0.45, Math.min(0.9, vp.scale * 0.022));
  for (const b of built) {
    for (let i = 0; i < b.samples.length - 1; i++) {
      const aL = b.leftPts[i], bL = b.leftPts[i + 1];
      const aM = b.midPts[i], bM = b.midPts[i + 1];
      const aR = b.rightPts[i], bR = b.rightPts[i + 1];
      const wL0 = b.leftW[i], wL1 = b.leftW[i + 1];
      const wM0 = b.midW[i], wM1 = b.midW[i + 1];
      const wR0 = b.rightW[i], wR1 = b.rightW[i + 1];
      const tris = [
        [aL, bL, aM, wL0, wL1, wM0, 0.34 + (i % 2) * 0.14],
        [bL, bM, aM, wL1, wM1, wM0, 0.60 - (i % 2) * 0.14],
        [aM, bM, aR, wM0, wM1, wR0, 0.68 - (i % 2) * 0.16],
        [bM, bR, aR, wM1, wR1, wR0, 0.28 + (i % 2) * 0.14],
      ];
      for (const [p0, p1, p2, w0, w1, w2, tone] of tris) {
        const cx = (w0[0] + w1[0] + w2[0]) / 3;
        const cy = (w0[1] + w1[1] + w2[1]) / 3;
        if (inAnyJunction(cx, cy, 0.92)) continue;
        ctx.fillStyle = tone > 0.5 ? mixCol(baseRgb, lightRgb, (tone - 0.5) * 1.2) : mixCol(edgeRgb, baseRgb, tone * 1.85);
        ctx.strokeStyle = facetStroke;
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(p1[0], p1[1]);
        ctx.lineTo(p2[0], p2[1]);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  // Faceted octagonal low-poly crossroads hubs seamlessly stitching every junction!
  for (const j of visibleJunctions) {
    const oct = makeOctagon(j.x, j.y, j.r * 0.95);
    const center = vp.projectGround([j.x, j.y]);
    for (let k = 0; k < 8; k++) {
      const p0 = oct[k];
      const p1 = oct[(k + 1) % 8];
      const tone = 0.42 + ((k % 3) * 0.11);
      ctx.fillStyle = tone > 0.5 ? mixCol(baseRgb, lightRgb, (tone - 0.5) * 1.1) : mixCol(edgeRgb, baseRgb, tone * 1.85);
      ctx.strokeStyle = facetStroke;
      ctx.beginPath();
      ctx.moveTo(center[0], center[1]);
      ctx.lineTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  // Cozy Low-Poly 3D Farm Square Courtyard Plaza (faceted radial stone apron + inlaid compass medallion!)
  if (farmSquare) {
    const [sx0, sy0] = farmSquare.center;
    const sqR = farmSquare.radius;
    const sqCenter = vp.projectGround([sx0, sy0]);
    const outerRing = makePolygon(sx0, sy0, sqR * 0.98, 12, Math.PI / 12);
    const midRing = makePolygon(sx0, sy0, sqR * 0.72, 12, Math.PI / 12);
    const innerRing = makePolygon(sx0, sy0, sqR * 0.34, 8, Math.PI / 8);

    // Outer beveled stone apron wedges
    for (let k = 0; k < 12; k++) {
      const a0 = outerRing[k], a1 = outerRing[(k + 1) % 12];
      const b0 = midRing[k], b1 = midRing[(k + 1) % 12];
      const tone = k % 2 === 0 ? 0.58 : 0.44;
      ctx.fillStyle = tone > 0.5 ? mixCol(baseRgb, lightRgb, 0.38) : mixCol(edgeRgb, baseRgb, 0.72);
      ctx.strokeStyle = facetStroke;
      ctx.beginPath();
      ctx.moveTo(a0[0], a0[1]);
      ctx.lineTo(a1[0], a1[1]);
      ctx.lineTo(b1[0], b1[1]);
      ctx.lineTo(b0[0], b0[1]);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Inner sunlit flagstone dance floor ring
    for (let k = 0; k < 12; k++) {
      const b0 = midRing[k], b1 = midRing[(k + 1) % 12];
      ctx.fillStyle = k % 2 === 0 ? mixCol(stoneRgb, lightRgb, 0.58) : mixCol(baseRgb, stoneRgb, 0.52);
      ctx.strokeStyle = facetStroke;
      ctx.beginPath();
      ctx.moveTo(sqCenter[0], sqCenter[1]);
      ctx.lineTo(b0[0], b0[1]);
      ctx.lineTo(b1[0], b1[1]);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Subtle stone ring inlay around dance floor
    ctx.strokeStyle = night ? 'rgba(186, 206, 220, 0.32)' : 'rgba(92, 68, 44, 0.36)';
    ctx.lineWidth = Math.max(0.85, Math.min(1.6, vp.scale * 0.036));
    ctx.beginPath();
    midRing.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
    ctx.closePath();
    ctx.stroke();

    // Central compass / sunburst stone medallion (inviting focal point for dancing & romantic moments!)
    const warmAccent = night ? [136, 152, 168] : [224, 188, 134];
    for (let k = 0; k < 8; k++) {
      const p0 = innerRing[k];
      const p1 = innerRing[(k + 1) % 8];
      ctx.fillStyle = k % 2 === 0 ? mixCol(stoneRgb, warmAccent, 0.52) : mixCol(baseRgb, lightRgb, 0.42);
      ctx.strokeStyle = night ? 'rgba(26, 40, 52, 0.35)' : 'rgba(72, 50, 30, 0.32)';
      ctx.lineWidth = Math.max(0.65, Math.min(1.15, vp.scale * 0.025));
      ctx.beginPath();
      ctx.moveTo(sqCenter[0], sqCenter[1]);
      ctx.lineTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  // PASS 4: De-duplicated Raised 3D Beveled Flagstone Slabs cleanly on top of ALL merged paths!
  const bevelH = Math.max(1.6, vp.scale * 0.09);
  const placedStoneCenters = [];
  for (const b of built) {
    const { samples, halfW, pRng } = b;
    for (let i = 1; i < samples.length - 1; i++) {
      const prev = samples[i - 1];
      const next = samples[i + 1];
      const dx = next[0] - prev[0];
      const dy = next[1] - prev[1];
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len;
      const nx = -uy, ny = ux;
      const lat = (i % 2 === 0 ? -1 : 1) * halfW * pRng.range(0.06, 0.34);
      const cx = samples[i][0] + nx * lat;
      const cy = samples[i][1] + ny * lat;
      const sw = halfW * pRng.range(0.32, 0.48);
      const sd = halfW * pRng.range(0.24, 0.36);
      const brightTop = pRng.chance(0.48);

      // Keep Farm Square dance floor completely smooth & skip piled-up stones at crossings!
      if (farmSquare && Math.hypot(cx - farmSquare.center[0], cy - farmSquare.center[1]) < farmSquare.radius * 1.02) {
        continue;
      }
      if (placedStoneCenters.some((sc) => Math.hypot(sc[0] - cx, sc[1] - cy) < 1.38)) continue;
      placedStoneCenters.push([cx, cy]);

      const poly = [
        [cx - ux * sw - nx * sd * 0.7, cy - uy * sw - ny * sd * 0.7],
        [cx + ux * sw * 0.85 - nx * sd, cy + uy * sw * 0.85 - ny * sd],
        [cx + ux * sw + nx * sd * 0.3, cy + uy * sw + ny * sd * 0.3],
        [cx + ux * sw * 0.6 + nx * sd, cy + uy * sw * 0.6 + ny * sd],
        [cx - ux * sw * 0.85 + nx * sd * 0.85, cy - uy * sw * 0.85 + ny * sd * 0.85],
      ].map((pt) => vp.projectGround(pt));

      // Shaded bottom 3D bevel slab
      ctx.fillStyle = mixCol(edgeRgb, [43, 22, 13], 0.36);
      ctx.strokeStyle = edgeStroke;
      ctx.lineWidth = Math.max(0.65, Math.min(1.2, vp.scale * 0.032));
      ctx.beginPath();
      poly.forEach((p, k) => (k === 0 ? ctx.moveTo(p[0], p[1] + bevelH) : ctx.lineTo(p[0], p[1] + bevelH)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Bright sunlit flat top stone slab!
      ctx.fillStyle = brightTop ? mixCol(stoneRgb, lightRgb, 0.55) : mixCol(baseRgb, stoneRgb, 0.65);
      ctx.beginPath();
      poly.forEach((p, k) => (k === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Cozy Low-Poly 3D Farm Square Corner Lantern Post (stone plinth, warm cedar post, iron bracket & glowing glass lantern!)
 * Gently illuminates the courtyard at dusk/night and whenever farmers or villagers are dancing in the Farm Square!
 */
const PARTY_LANTERN_COLORS = [
  [255, 76, 168],  // hot berry pink
  [64, 224, 255],  // electric sky cyan
  [255, 206, 56],  // festival gold
  [92, 245, 138],  // party mint green
  [186, 108, 255], // neon lavender
  [255, 118, 66],  // sunset coral
];

function samplePartyLanternColor(timeSec, lanternIndex = 0) {
  const n = PARTY_LANTERN_COLORS.length;
  const phase = ((timeSec * 1.45 + lanternIndex * 1.85) % n + n) % n;
  const i0 = Math.floor(phase) % n;
  const i1 = (i0 + 1) % n;
  const f = phase - Math.floor(phase);
  const c0 = PARTY_LANTERN_COLORS[i0];
  const c1 = PARTY_LANTERN_COLORS[i1];
  return [
    Math.round(c0[0] + (c1[0] - c0[0]) * f),
    Math.round(c0[1] + (c1[1] - c0[1]) * f),
    Math.round(c0[2] + (c1[2] - c0[2]) * f),
  ];
}

export function drawLowPolyFarmSquareLantern(ctx, sx, sy, scale, pal, opts = {}) {
  const { lighting = 'day', timeSec = 0, dancingActive = false, partyMode = false, lanternIndex = 0 } = opts;
  const u = (scale * 1.45) / 28.0;
  const night = lighting === 'moonlit';
  const golden = lighting === 'golden';
  const lit = night || golden || dancingActive || partyMode;
  const partyCol = partyMode ? samplePartyLanternColor(timeSec, lanternIndex) : null;
  const faces = [];

  const stoneCol = [166, 158, 144];
  const timberCol = [124, 84, 52];
  const ironCol = [56, 62, 70];
  const glassCol = partyCol ? partyCol : lit ? [255, 224, 126] : [218, 228, 232];

  pushBox(faces, matT(0, 2.2, 0), 5.0, 4.4, 5.0, stoneCol, { topX: 0.78, topZ: 0.78 });
  pushBox(faces, matT(0, 14.5, 0), 2.3, 21.0, 2.3, timberCol, { topX: 0.88, topZ: 0.88 });
  pushBox(faces, matT(2.6, 23.6, 0), 6.2, 1.35, 1.35, ironCol);
  pushBox(faces, matT(4.6, 21.8, 0), 3.4, 3.6, 3.4, glassCol, {
    topX: 0.9,
    topZ: 0.9,
    emissive: partyCol ? 0.78 : lit ? 0.42 : 0,
  });
  pushPyramid(faces, matT(4.6, 24.4, 0), 4.6, 2.2, 4.6, ironCol, 0, 0);

  ctx.save();
  // Festive multicolor party light pool cast onto the courtyard stone floor when >= 3 people are dancing!
  if (partyCol) {
    const beatPulse = 0.86 + Math.sin(timeSec * 5.8 + lanternIndex * 1.7) * 0.14;
    const poolR = u * (night ? 19.5 : golden ? 16.5 : 14.5) * beatPulse;
    const poolGrad = ctx.createRadialGradient(sx + u * 2.4, sy + u * 0.8, u * 1.0, sx + u * 2.4, sy + u * 0.8, poolR);
    poolGrad.addColorStop(0, `rgba(${partyCol[0]}, ${partyCol[1]}, ${partyCol[2]}, ${night ? 0.48 : golden ? 0.36 : 0.28})`);
    poolGrad.addColorStop(1, `rgba(${partyCol[0]}, ${partyCol[1]}, ${partyCol[2]}, 0)`);
    ctx.fillStyle = poolGrad;
    ctx.beginPath();
    ctx.ellipse(sx + u * 2.4, sy + u * 0.8, poolR, poolR * SIN_P * 0.85, 0, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = pal?.ao || 'rgba(18, 30, 20, 0.22)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.4, u * 4.4, u * 4.4 * SIN_P * 0.72, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.56 });

  const lampX = sx + u * 4.2;
  const lampY = sy - u * 21.2;
  if (lit) {
    const pulse = partyCol
      ? 0.86 + Math.sin(timeSec * 5.8 + lanternIndex * 1.7) * 0.16
      : 0.88 + Math.sin(timeSec * 3.6) * 0.12;
    const glowR = u * (partyCol ? (night ? 20.0 : golden ? 17.5 : 15.5) : night ? 14.5 : dancingActive ? 11.0 : 9.0) * pulse;
    const grad = ctx.createRadialGradient(lampX, lampY, u * 0.8, lampX, lampY, glowR);
    if (partyCol) {
      grad.addColorStop(0, `rgba(${partyCol[0]}, ${partyCol[1]}, ${partyCol[2]}, ${night ? 0.82 : golden ? 0.68 : 0.58})`);
      grad.addColorStop(0.55, `rgba(${partyCol[0]}, ${partyCol[1]}, ${partyCol[2]}, ${night ? 0.36 : golden ? 0.28 : 0.22})`);
      grad.addColorStop(1, `rgba(${partyCol[0]}, ${partyCol[1]}, ${partyCol[2]}, 0)`);
    } else {
      grad.addColorStop(0, night ? 'rgba(255, 228, 136, 0.62)' : 'rgba(255, 222, 128, 0.36)');
      grad.addColorStop(1, 'rgba(255, 214, 110, 0)');
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(lampX, lampY, glowR, 0, TAU);
    ctx.fill();

    // Twinkling floating party confetti sparkles orbiting each rainbow lantern during >= 3 dancer parties!
    if (partyCol) {
      for (let k = 0; k < 3; k++) {
        const ang = timeSec * 2.6 + lanternIndex * 2.1 + k * (TAU / 3);
        const rad = u * (5.2 + Math.sin(timeSec * 4.0 + k * 2.0) * 1.6);
        const px = lampX + Math.cos(ang) * rad;
        const py = lampY + Math.sin(ang) * rad * 0.62 - u * 1.2;
        const sc = samplePartyLanternColor(timeSec + k * 0.55, lanternIndex + k);
        ctx.fillStyle = `rgba(${sc[0]}, ${sc[1]}, ${sc[2]}, 0.92)`;
        const sr = Math.max(1.2, u * 0.85);
        ctx.beginPath();
        ctx.moveTo(px, py - sr);
        ctx.lineTo(px + sr * 0.85, py);
        ctx.lineTo(px, py + sr);
        ctx.lineTo(px - sr * 0.85, py);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
  ctx.restore();
  return { lightPos: [lampX, lampY], lit, partyColor: partyCol };
}

// Shade both shores by their inward-facing slope, even around a bend.
function drawBank(ctx, a, b, c, d, dx, dy, pal) {
  const exposure = (SUN_DIR[0] * dx + SUN_DIR[1] * dy) / (Math.hypot(dx, dy) || 1);
  const earth = hexToRgb(pal.bankEarth);
  ctx.fillStyle = exposure < 0
    ? mixCol(earth, hexToRgb(pal.bankLip), -exposure * 0.8)
    : mixCol(earth, hexToRgb(pal.pathLight), exposure * 0.46);
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.lineTo(c[0], c[1]);
  ctx.lineTo(d[0], d[1]);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

// Seal the triangle seams in their own color. A few travelling slivers of sky,
// not white lines around every face, describe the motion at parcel scale.
function drawWaterPlane(ctx, a, b, c, tones, light) {
  const [deep, mid, shallow] = tones;
  const color = light < 0.5 ? mixCol(deep, mid, light * 2) : mixCol(mid, shallow, light * 2 - 1);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.lineTo(c[0], c[1]);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawWaterGlints(ctx, points, scale, pal, timeSec) {
  ctx.fillStyle = pal.rippleMid;
  ctx.beginPath();
  for (let i = 1; i < points.length - 1; i += 4) {
    const [x, y] = points[i];
    const w = scale * (0.13 + 0.11 * Math.sin(timeSec * 1.4 + i * 0.7));
    ctx.moveTo(x - w, y);
    ctx.lineTo(x, y - w * 0.18);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x, y + w * 0.12);
    ctx.closePath();
  }
  ctx.fill();
}

/**
 * TRUE Low-Poly 3D Chiseled River & Pond (replaces smooth illustrated creek when `lowPoly3D` is ON!):
 * - Angled 3D polygonal carved sloped riverbanks (`z = 0 -> z = -0.52`)
 * - Full-width *The Aviator* animated triangulated water mesh (orbiting wave vertices!)
 * - Faceted hexagonal lily pads with angular pink blooms & chunky low-poly swimming ducks!
 */
export function drawLowPolyRiver(ctx, parcel, vp, pal, timeSec = 0, lighting = 'day') {
  const creek = parcel.creek;
  if (!creek?.leftBank || !creek?.rightBank || !creek?.centerline) return;
  const night = lighting === 'moonlit';
  const snowy = !!pal.snowy;

  const fullL = creek.leftBank;
  const fullR = creek.rightBank;
  const fullC = creek.centerline;
  const step = 2; // Bold angular low-poly river segments!

  const idxList = [];
  for (let i = 0; i < fullL.length; i += step) idxList.push(i);
  if (idxList[idxList.length - 1] !== fullL.length - 1) idxList.push(fullL.length - 1);

  const waterZ = -0.46;
  const bankTopL = [], bankTopR = [];
  const waterL = [], waterML = [], waterC = [], waterMR = [], waterR = [];

  for (let k = 0; k < idxList.length; k++) {
    const i = idxList[k];
    const l = fullL[i];
    const r = fullR[i];
    const c = fullC[i];
    const cx = c.x ?? c[0];
    const cy = c.y ?? c[1];

    // Recessed inner water-edge points pulled slightly inward from bank top for crisp 3D sloped embankment!
    const wl = [l[0] + (cx - l[0]) * 0.14, l[1] + (cy - l[1]) * 0.14];
    const wr = [r[0] + (cx - r[0]) * 0.14, r[1] + (cy - r[1]) * 0.14];

    // Goldilocks calm-flowing *The Aviator* wave vertices on interior water nodes!
    const waveA = Math.sin(timeSec * 0.85 + k * 0.85) * 0.09;
    const waveB = Math.cos(timeSec * 0.78 + k * 1.1 + 0.8) * 0.08;
    const waveC = Math.sin(timeSec * 0.95 + k * 0.72 + 2.1) * 0.10;

    const ml = [(wl[0] + cx) * 0.5 + waveA, (wl[1] + cy) * 0.5 + waveB];
    const mr = [(wr[0] + cx) * 0.5 - waveB, (wr[1] + cy) * 0.5 + waveA];
    const mc = [cx + waveC, cy - waveA * 0.7];

    bankTopL.push(vp.project([l[0], l[1], 0]));
    bankTopR.push(vp.project([r[0], r[1], 0]));
    waterL.push(vp.project([wl[0], wl[1], waterZ]));
    waterML.push(vp.project([ml[0], ml[1], waterZ + waveA * 0.35]));
    waterC.push(vp.project([mc[0], mc[1], waterZ + waveC * 0.45]));
    waterMR.push(vp.project([mr[0], mr[1], waterZ + waveB * 0.35]));
    waterR.push(vp.project([wr[0], wr[1], waterZ]));
  }

  const tones = [pal.waterDeep, pal.waterMid, pal.waterShallow].map(hexToRgb);
  ctx.save();
  ctx.lineJoin = 'round';
  const bankEdge = edgedInk(0.42, night);

  // 1. Draw Carved 3D Polygonal Embankments (sunlit vs shaded angled dirt slopes!)
  ctx.lineWidth = Math.max(0.7, Math.min(1.3, vp.scale * 0.035));
  ctx.strokeStyle = bankEdge;
  for (let k = 0; k < idxList.length - 1; k++) {
    const i = idxList[k];
    const dx = fullR[i][0] - fullL[i][0];
    const dy = fullR[i][1] - fullL[i][1];
    drawBank(ctx, bankTopL[k], bankTopL[k + 1], waterL[k + 1], waterL[k], dx, dy, pal);
    drawBank(ctx, bankTopR[k], bankTopR[k + 1], waterR[k + 1], waterR[k], -dx, -dy, pal);
  }

  // 2. Full-Width Animated *The Aviator* Triangulated Water Mesh (4 faceted strips across the river!)
  const strips = [
    [waterL, waterML, 0.65],
    [waterML, waterC, 0.38],
    [waterC, waterMR, 0.30],
    [waterMR, waterR, 0.61],
  ];
  ctx.lineWidth = Math.max(0.55, Math.min(1.05, vp.scale * 0.028));
  for (let sIdx = 0; sIdx < strips.length; sIdx++) {
    const [colA, colB, shallowBias] = strips[sIdx];
    for (let k = 0; k < idxList.length - 1; k++) {
      const a0 = colA[k], a1 = colA[k + 1], b0 = colB[k], b1 = colB[k + 1];
      const flip = ((k + sIdx) & 1) === 0;
      const phase = timeSec * 0.94 + k * 0.68 + sIdx * 1.17;
      drawWaterPlane(ctx, a0, b0, flip ? b1 : a1, tones, shallowBias + Math.sin(phase) * 0.11);
      drawWaterPlane(ctx, flip ? a0 : b0, b1, a1, tones, shallowBias + Math.sin(phase + 1.45) * 0.11);
    }
  }
  drawWaterGlints(ctx, waterC, vp.scale, pal, timeSec);

  // 3. Faceted Hexagonal Lily Pads + Angular Lotus Gems (when not frozen winter)
  if (!snowy) {
    const lRng = createRng(`${parcel.seed}:lp-lilies`);
    const [, padCol, padHi] = pal.lilyPad;
    for (let k = 2; k < idxList.length - 2; k += 3) {
      if (!lRng.chance(0.58)) continue;
      const side = lRng.chance(0.5) ? waterML[k] : waterMR[k];
      const bob = Math.sin(timeSec * 1.15 + k) * 0.85;
      const px = side[0] + (lRng() - 0.5) * vp.scale * 0.45;
      const py = side[1] + bob;
      const r = Math.max(3.2, vp.scale * lRng.range(0.24, 0.36));
      ctx.fillStyle = lRng.chance(0.5) ? padCol : padHi;
      ctx.strokeStyle = bankEdge;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (let a = 0; a < 6; a++) {
        const ang = (a / 6) * TAU + 0.3;
        const vx = px + Math.cos(ang) * r;
        const vy = py + Math.sin(ang) * r * 0.58;
        if (a === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      if (lRng.chance(0.4)) {
        // Faceted pink lotus diamond
        ctx.fillStyle = pal.lilyBloom;
        ctx.beginPath();
        ctx.moveTo(px, py - r * 0.45);
        ctx.lineTo(px + r * 0.36, py - r * 0.1);
        ctx.lineTo(px, py + r * 0.18);
        ctx.lineTo(px - r * 0.36, py - r * 0.1);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  // 4. Chunky Low-Poly 3D Swimming Ducks (tucked away when wide creek basin is frozen solid in winter!)
  if (!(snowy && parcel.pond?.kind === 'creek-basin')) {
    for (const dObj of parcel.fauna?.waterfowl || []) {
      const pos = dObj.position || [0, 0];
      const drift = Math.sin(timeSec * 0.52 + (dObj.phase || 0) * 6) * 0.42;
      const [dx, dy] = vp.project([pos[0] + drift, pos[1] + Math.cos(timeSec * 0.42 + (dObj.phase || 0) * 5) * 0.32, waterZ + 0.04]);
      const du = vp.scale / 19;
      const faces = [];
      const yaw = Math.cos(timeSec * 0.52 + (dObj.phase || 0) * 6) >= 0 ? 0 : Math.PI;
      const m = matRY(-yaw);
      const bodyCol = dObj.variant % 2 === 0 ? [244, 240, 232] : [132, 92, 58];
      const headCol = dObj.variant % 2 === 0 ? [48, 118, 76] : [116, 78, 48];
      pushBox(faces, matMul(m, matT(0, 1.8, 0)), 5.2, 2.6, 3.4, bodyCol, { topX: 0.85 });
      pushBox(faces, matMul(m, matT(2.6, 3.8, 0)), 2.6, 2.6, 2.4, headCol);
      pushBox(faces, matMul(m, matT(4.2, 3.4, 0)), 1.6, 0.9, 1.3, [238, 152, 42]);
      flushFaces(ctx, faces, dx, dy, du, lighting, { edged: true, edgeAlpha: 0.42 });
    }
  }
  ctx.restore();
}

/**
 * TRUE Low-Poly 3D Natural Meadow Pond & Frozen Winter Ice Rink!
 * - Carved angular 3D polygonal dirt/snow embankment around the pond rim
 * - Radial triangulated facet mesh (animated crystalline water waves OR glassy frosted winter ice!)
 * - Angular hexagonal lily pads (Spring/Summer) & etched figure-8 skate arcs (Winter skating!)
 */
export function drawLowPolyPond(ctx, parcel, vp, pal, timeSec = 0, lighting = 'day', options = {}) {
  const pond = parcel.pond;
  if (!pond) return;
  const { season = pal.season || 'summer', skatingActive = false, iceHole = null } = options;
  const isWinter = season === 'winter' || !!pal.snowy;
  const night = lighting === 'moonlit';
  const u = Math.max(0.65, Math.min(2.6, vp.scale / 19));

  // Crisp 100% Low-Poly 3D Cut Ice Fishing Hole (+ faceted snow collar, beveled ice wall, hexagonal ripples & 3D wooden bait bucket!)
  const drawLpIceHole = () => {
    if (!iceHole || !iceHole.pos) return;
    const [hx, hy] = iceHole.pos;
    const [sx, sy] = vp.project([hx, hy, -0.31]);
    const refreeze = Math.max(0, Math.min(1, iceHole.refreezeProgress || 0));
    const openScale = 1 - refreeze * 0.72;
    const rOuter = Math.max(5.5, vp.scale * 0.58);
    const rWall = Math.max(3.4, vp.scale * 0.42 * openScale);
    const rHole = Math.max(2.4, vp.scale * 0.34 * openScale);
    const sides = 7;

    ctx.save();
    ctx.lineJoin = 'miter';
    // 1) Faceted snowy chiseled ice-shaving collar around the cut hole (polygon ring + crisp sunlit/shaded edge!)
    const collarPts = [];
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2 + 0.28;
      const wob = 0.92 + 0.16 * Math.sin(k * 2.3);
      collarPts.push([sx + Math.cos(a) * rOuter * wob, sy + Math.sin(a) * rOuter * 0.56 * wob]);
    }
    ctx.beginPath();
    collarPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
    ctx.closePath();
    ctx.fillStyle = night ? 'rgba(182, 214, 238, 0.58)' : 'rgba(246, 252, 255, 0.88)';
    ctx.strokeStyle = night ? 'rgba(92, 138, 178, 0.58)' : 'rgba(146, 188, 220, 0.68)';
    ctx.lineWidth = Math.max(0.8, vp.scale * 0.036);
    ctx.fill();
    ctx.stroke();

    // 2) Faceted beveled icy cut wall showing frozen slab thickness
    ctx.beginPath();
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2 + 0.28;
      const px = sx + Math.cos(a) * rWall;
      const py = sy + Math.sin(a) * rWall * 0.56;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = night ? '#3c77a3' : '#7ec0e6';
    ctx.strokeStyle = night ? '#5ea4cf' : '#9ed4f0';
    ctx.lineWidth = Math.max(0.85, vp.scale * 0.036);
    ctx.fill();
    ctx.stroke();

    // 3) Deep icy-teal faceted water opening (7-sided polygon + deeper inner facet, shrinking cleanly as hole refreezes!)
    ctx.beginPath();
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2 + 0.28;
      const px = sx + Math.cos(a) * rHole;
      const py = sy + Math.sin(a) * rHole * 0.56 + rWall * 0.06;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = night ? '#112e45' : '#164a6a';
    ctx.strokeStyle = night ? '#275980' : '#2a6f99';
    ctx.lineWidth = Math.max(0.8, vp.scale * 0.035);
    ctx.fill();
    ctx.stroke();

    // Deeper angled center facet inside water hole (pure Low-Poly!)
    ctx.beginPath();
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2 + 0.28;
      const px = sx + Math.cos(a) * rHole * 0.64;
      const py = sy + Math.sin(a) * rHole * 0.56 * 0.64 + rWall * 0.10;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = night ? '#0a1e30' : '#0f3650';
    ctx.fill();

    // 4) Faceted frost-crystal shards while refreezing (or crisp hexagonal water ripple while fishing!)
    if (refreeze > 0.08) {
      ctx.strokeStyle = night ? 'rgba(206, 234, 255, 0.72)' : 'rgba(244, 252, 255, 0.88)';
      ctx.lineWidth = Math.max(0.85, vp.scale * 0.04);
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 + 0.35;
        ctx.beginPath();
        ctx.moveTo(sx + Math.cos(a) * rHole, sy + Math.sin(a) * rHole * 0.56);
        ctx.lineTo(
          sx + Math.cos(a) * rHole * (1 - refreeze * 0.88),
          sy + Math.sin(a) * rHole * 0.56 * (1 - refreeze * 0.88)
        );
        ctx.stroke();
      }
    } else if (iceHole.activeFisher) {
      const rp = (timeSec * 0.75) % 1;
      const rRad = rHole * (0.28 + rp * 0.62);
      ctx.strokeStyle = `rgba(218, 246, 255, ${(0.58 * (1 - rp)).toFixed(2)})`;
      ctx.lineWidth = Math.max(0.75, vp.scale * 0.032);
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.25;
        const px = sx + Math.cos(a) * rRad;
        const py = sy + Math.sin(a) * rRad * 0.56 + rWall * 0.06;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }

    // 5) True Low-Poly 3D Cedar Wooden Bait Bucket (built with pushBox + flushFaces to match our 3D world!)
    if (iceHole.activeFisher && iceHole.bucketPos) {
      const [bx, by] = vp.project([iceHole.bucketPos[0], iceHole.bucketPos[1], -0.28]);
      const bu = (vp.scale * 1.52) / 30.0;
      // Soft faceted polygonal shadow on the ice beneath the bucket
      ctx.fillStyle = night ? 'rgba(12, 26, 44, 0.32)' : 'rgba(62, 96, 128, 0.24)';
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const px = bx + Math.cos(a) * bu * 3.8 + bu * 0.8;
        const py = by + Math.sin(a) * bu * 2.1 + bu * 0.4;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();

      const bFaces = [];
      const bRoot = matRY(0.42);
      const cedar = [166, 110, 62];
      const cedarDark = [128, 82, 44];
      const ironBand = [62, 74, 88];
      const bucketWater = [188, 224, 244];
      const fishBlue = [126, 178, 214];
      // Tapered 3D faceted cedar bucket body (wider top, snug base!)
      pushBox(bFaces, matMul(bRoot, matT(0, 2.7, 0)), 5.0, 5.4, 5.0, cedar, {
        topX: 1.08,
        topZ: 1.08,
        botX: 0.78,
        botZ: 0.78,
      });
      // Lower & upper dark charcoal iron stave hoops
      pushBox(bFaces, matMul(bRoot, matT(0, 1.15, 0)), 4.45, 0.65, 4.45, ironBand, {
        topX: 1.02,
        topZ: 1.02,
        botX: 0.96,
        botZ: 0.96,
        depthBias: 0.35,
      });
      pushBox(bFaces, matMul(bRoot, matT(0, 4.35, 0)), 5.35, 0.68, 5.35, ironBand, {
        topX: 1.02,
        topZ: 1.02,
        botX: 0.98,
        botZ: 0.98,
        depthBias: 0.4,
      });
      // Recessed icy water/snow top surface inside bucket rim
      pushBox(bFaces, matMul(bRoot, matT(0, 5.15, 0)), 4.5, 0.6, 4.5, bucketWater, { depthBias: 0.55 });
      // Tiny wooden rim lugs + angled 3D charcoal iron wire bail handle resting over one side
      for (const side of [-1, 1]) {
        pushBox(bFaces, matMul(bRoot, matT(0, 5.1, side * 2.85)), 0.9, 1.1, 0.65, cedarDark, { depthBias: 0.5 });
      }
      const bailM = matMul(bRoot, matMul(matT(0, 5.4, 0), matRZ(-0.55)));
      pushBox(bFaces, matMul(bailM, matT(0, 1.5, -2.75)), 0.45, 3.0, 0.45, ironBand, { depthBias: 0.6 });
      pushBox(bFaces, matMul(bailM, matT(0, 1.5,  2.75)), 0.45, 3.0, 0.45, ironBand, { depthBias: 0.6 });
      pushBox(bFaces, matMul(bailM, matT(0, 2.95, 0)), 0.52, 0.52, 5.95, ironBand, { depthBias: 0.65 });
      // Cute tiny Low-Poly silver-blue fish tail peeking out of the bait bucket!
      const tailM = matMul(bRoot, matMul(matT(0.6, 5.95, 0.5), matRZ(-0.42)));
      pushBox(bFaces, tailM, 1.65, 1.85, 0.72, fishBlue, { topX: 1.25, botX: 0.45, depthBias: 0.85 });

      flushFaces(ctx, bFaces, bx, by, bu, lighting, { edged: true, edgeAlpha: 0.52 });
    }
    ctx.restore();
  };

  const drawLpSkateArcs = () => {
    const [cx, cy] = pond.center;
    const rx = (pond.rx || 3.8) * 0.62;
    const ry = (pond.ry || 3.0) * 0.62;
    const cosA = Math.cos(pond.angle || 0);
    const sinA = Math.sin(pond.angle || 0);
    const toScreen = (lx, ly) =>
      vp.project([cx + lx * cosA - ly * sinA, cy + lx * sinA + ly * cosA, -0.34]);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = night ? 'rgba(218, 242, 255, 0.46)' : 'rgba(255, 255, 255, 0.68)';
    ctx.lineWidth = 1.15 * u;
    ctx.beginPath();
    const steps = 36;
    for (let i = 0; i <= steps; i++) {
      const th = (i / steps) * Math.PI * 2;
      const lx = Math.sin(th) * rx;
      const ly = Math.sin(th) * Math.cos(th) * ry * 1.48;
      const [sx, sy] = toScreen(lx, ly);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.restore();
  };

  // For `creek-basin` (`pond-meadow` like LILY-44), layer faceted glacial ice over the wide basin in Winter!
  if (pond.kind === 'creek-basin') {
    if (!isWinter) return;
    const [cx, cy] = pond.center;
    const segs = 12;
    const rx = pond.rx * 0.88;
    const ry = pond.ry * 0.88;
    const centerPt = vp.project([cx, cy, -0.36]);
    const ring = [];
    for (let k = 0; k < segs; k++) {
      const th = (k / segs) * Math.PI * 2;
      ring.push(vp.project([cx + Math.cos(th) * rx, cy + Math.sin(th) * ry, -0.36]));
    }
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(0.55, Math.min(0.95, vp.scale * 0.024));
    for (let k = 0; k < segs; k++) {
      const a = ring[k];
      const b = ring[(k + 1) % segs];
      const shade = ((k * 37) % 5) / 5;
      ctx.fillStyle = night
        ? `rgba(${104 + Math.round(shade * 32)}, ${158 + Math.round(shade * 34)}, ${206 + Math.round(shade * 26)}, 0.56)`
        : lighting === 'golden'
        ? `rgba(${214 + Math.round(shade * 26)}, ${226 + Math.round(shade * 18)}, ${242 + Math.round(shade * 10)}, 0.64)`
        : `rgba(${176 + Math.round(shade * 48)}, ${220 + Math.round(shade * 28)}, ${246 + Math.round(shade * 9)}, 0.66)`;
      ctx.strokeStyle = night ? 'rgba(204, 234, 255, 0.15)' : 'rgba(255, 255, 255, 0.22)';
      ctx.beginPath();
      ctx.moveTo(centerPt[0], centerPt[1]);
      ctx.lineTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    if (skatingActive && !iceHole) drawLpSkateArcs();
    if (iceHole) drawLpIceHole();
    ctx.restore();
    return;
  }

  // Standalone natural Low-Poly Meadow Pond
  if (!pond.outline || pond.outline.length < 3) return;
  const waterZ = isWinter ? -0.32 : -0.40;
  const [cx, cy] = pond.center;
  const outline = pond.outline;
  const n = outline.length;

  const bankTop = [];
  const waterOuter = [];
  const waterInner = [];
  for (let i = 0; i < n; i++) {
    const p = outline[i];
    const wo = [p[0] + (cx - p[0]) * 0.14, p[1] + (cy - p[1]) * 0.14];
    const wave = isWinter ? 0 : Math.sin(timeSec * 0.82 + i * 0.72) * 0.06;
    const wi = [cx + (wo[0] - cx) * 0.5 + wave, cy + (wo[1] - cy) * 0.5 - wave * 0.6];
    bankTop.push(vp.project([p[0], p[1], 0]));
    waterOuter.push(vp.project([wo[0], wo[1], waterZ]));
    waterInner.push(vp.project([wi[0], wi[1], waterZ + (isWinter ? 0 : wave * 0.35)]));
  }
  const centerProj = vp.project([cx, cy, waterZ + (isWinter ? 0 : Math.sin(timeSec * 1.2) * 0.04)]);

  const tones = !isWinter
    ? [pal.waterDeep, pal.waterMid, pal.waterShallow].map(hexToRgb)
    : night
    ? [[90, 140, 186], [118, 168, 210], [154, 198, 232]]
    : lighting === 'golden'
    ? [[186, 210, 232], [218, 230, 244], [248, 246, 238]]
    : [[162, 212, 240], [198, 232, 250], [236, 248, 255]];

  ctx.save();
  ctx.lineJoin = 'round';

  // 1. Carved 3D sloped pond embankment
  ctx.lineWidth = Math.max(0.65, Math.min(1.15, vp.scale * 0.032));
  ctx.strokeStyle = edgedInk(0.42, night);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    drawBank(ctx, bankTop[i], bankTop[j], waterOuter[j], waterOuter[i], cx - outline[i][0], cy - outline[i][1], pal);
  }

  // 2. Radial faceted water / glacial ice triangles
  ctx.lineWidth = Math.max(0.5, Math.min(0.95, vp.scale * 0.024));
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const glint = isWinter ? Math.sin(i * 1.45) * 0.15 : Math.sin(timeSec * 0.78 + i * 0.7) * 0.105;
    drawWaterPlane(ctx, waterOuter[i], waterOuter[j], waterInner[j], tones, 0.63 + glint);
    drawWaterPlane(ctx, waterOuter[i], waterInner[j], waterInner[i], tones, 0.42 - glint * 0.5);
    drawWaterPlane(ctx, centerProj, waterInner[i], waterInner[j], tones, 0.28 + glint * 0.65);
  }
  if (!isWinter) drawWaterGlints(ctx, waterInner, vp.scale, pal, timeSec);

  // 3. Winter skate arcs / cut ice-fishing hole OR Summer angular lily pads
  if (isWinter) {
    if (skatingActive && !iceHole) drawLpSkateArcs();
    if (iceHole) drawLpIceHole();
  } else if (season !== 'autumn') {
    const padRng = createRng(`${parcel.seed}::lp-pond-pads`);
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + padRng.range(-0.3, 0.3);
      const distF = padRng.range(0.32, 0.62);
      const lx = Math.cos(ang) * pond.rx * distF;
      const ly = Math.sin(ang) * pond.ry * distF;
      const cosA = Math.cos(pond.angle || 0);
      const sinA = Math.sin(pond.angle || 0);
      const [px, py] = vp.project([cx + lx * cosA - ly * sinA, cy + lx * sinA + ly * cosA, waterZ + 0.04]);
      const r = Math.max(3.6, vp.scale * 0.28);
      ctx.fillStyle = pal.lilyPad[1 + (i % 2)];
      ctx.strokeStyle = edgedInk(0.44, night);
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      for (let v = 0; v < 6; v++) {
        const va = (v / 6) * Math.PI * 2 + i * 0.5;
        const vx = px + Math.cos(va) * r;
        const vy = py + Math.sin(va) * r * 0.58;
        if (v === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      if (i < 2) {
        ctx.fillStyle = pal.lilyBloom;
        ctx.beginPath();
        ctx.moveTo(px, py - r * 0.45);
        ctx.lineTo(px + r * 0.34, py - r * 0.1);
        ctx.lineTo(px, py + r * 0.16);
        ctx.lineTo(px - r * 0.34, py - r * 0.1);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

// =============================================================================
// 1b. LOW-POLY 3D MUSHROOMS & ALL RAISED CROP BEDS (`drawLowPolyBedCrops`)!
// =============================================================================
const unit = (value) => Math.max(0, Math.min(1, value));
const FRUIT_SET = 0.62; // Before this, fullness doesn't remove buds or green fruit.

function pushLeafPair(faces, m, pal) {
  pushPyramid(faces, m, 1.65, 2.5, 1.25, hexToRgb(pal.crops.carrotLeaf[2]), -1.75, 0.45);
  pushPyramid(faces, m, 1.45, 1.95, 1.65, hexToRgb(pal.crops.carrotLeaf[1]), 1.85, -0.55);
}

function pushBedPumpkin(faces, m, color, patch, crop, ripe, pal) {
  if (!ripe) {
    pushLeafPair(faces, matMul(m, matS(1.5, 0.8, 1.4)), pal);
    return;
  }
  const w = patch ? 4.2 : 3.8;
  const h = patch ? 3.2 : 3;
  const taper = patch ? 0.86 : 0.85;
  const base = crop ? 0 : 0.3;
  pushBox(faces, matMul(m, matT(0, h / 2 + base, 0)), w, h, w, color, { topX: taper, topZ: taper });
  const stem = patch ? 0.9 : 0.8;
  pushBox(faces, matMul(m, matT(0, h + base + 0.3, 0)), stem, stem + 0.3, stem, patch ? [74, 114, 46] : [76, 118, 48]);
}

/** crop: { growth, fullness } in [0, 1]. Omit for the mature workbench preview. */
export function drawLowPolyBedCrops(ctx, obj, vp, pal, timeSec = 0, lighting = 'day', crop = null) {
  const w = obj.width ?? 3.5;
  const d = obj.depth ?? 2.2;
  const vine = obj.assetId === 'trellis_vine';
  const mushrooms = obj.assetId === 'bed_mushroom';
  const topZ = obj.assetId === 'bed_flowers' ? 0.28 : crop && vine ? 0.16 : 0.42;
  const variant = obj.variant ?? 0;
  const rng = createRng(`lp-crop:${obj.id}`);
  const night = lighting === 'moonlit';
  const u = vp.scale / 11.5;
  const growth = unit(crop?.growth ?? 1);
  const fullness = unit(crop?.fullness ?? 1);
  const cols = vine || mushrooms ? 4 : 3;
  const rows = vine ? 1 : 2;
  const items = [];
  for (let r = 0; r < rows; r++) {
    // Live mushrooms sit on the two nurse logs; other roots touch the planter soil.
    const rowY = crop && mushrooms ? (r ? d * 0.10 + 0.17 : -d * 0.29 + 0.18) : d * (r - 0.5) * 0.48;
    const z = !crop ? topZ + 0.04 : mushrooms ? (r ? 0.50 : 0.52) : topZ;
    for (let c = 0; c < cols; c++) {
      const lu = -w * 0.34 + (w * 0.68 * c) / (cols - 1) + (mushrooms ? (rng() - 0.5) * 0.28 : 0);
      const lv = vine ? 0 : rowY + (mushrooms ? (rng() - 0.5) * 0.2 : 0);
      const [cx, cy] = vp.project(localToWorld(obj.position, obj.heading ?? 0, [lu, lv, z]));
      const sc = mushrooms ? rng.range(0.75, 1.28) : rng.range(0.85, 1.15);
      items.push({ cx, cy, sc, rot: rng() * TAU });
    }
  }
  if (crop) {
    // A stable per-bed picking order: remaining heads stay in their own slots.
    items.sort((a, b) => a.rot - b.rot);
    items.forEach((it, i) => { it.picked = i >= fullness * items.length; });
  }
  items.sort((a, b) => a.cy - b.cy);

  for (const { cx, cy, sc, rot, picked } of items) {
    const g = growth + Math.sin(rot) * growth * (1 - growth) * 0.32;
    const growing = g < FRUIT_SET;
    const ripe = !growing && !picked;
    const size = sc * (0.48 + 0.52 * g);
    const m = matMul(matRY(rot), matS(size, size, size));
    const faces = [];
    if (crop) drawContact(ctx, cx, cy, u * size * (mushrooms ? 1.5 : 2.25), pal, 0.52);

    if (mushrooms) {
      const isGlow = variant === 3;
      const isLog = variant === 2;
      const isGold = variant === 1;
      const stemCol = isGlow ? [178, 242, 236] : isGold ? [232, 186, 86] : [242, 232, 212];
      const capCol = isGlow ? [78, 228, 212] : isGold ? [238, 174, 52] : isLog ? [144, 88, 52] : [216, 56, 48];
      const spotCol = [252, 248, 238];
      if (!ripe) {
        // Pale pins swell into buttons, or leave a small cut stem on the log.
        const h = growing ? 1.2 + 2.4 * g : 0.54;
        pushBox(faces, matMul(m, matT(0, h / 2, 0)), 1.65, h, 1.65, stemCol, { topX: 0.76, topZ: 0.76 });
        if (growing) pushBox(faces, matMul(m, matT(0, h, 0)), 2.4, 1.2, 2.4, spotCol, { topX: 0.6, topZ: 0.6 });
      } else if (isLog) {
        // Chunky low-poly oak mushroom log + protruding faceted shiitake shelf blocks!
        pushBox(faces, matMul(m, matT(0, 1.1, 0)), 4.2, 1.9, 2.0, [118, 76, 46]);
        pushBox(faces, matMul(m, matT(-0.6, 2.3, 0.3)), 2.2, 1.0, 2.1, capCol, { topX: 0.72, topZ: 0.72 });
        pushBox(faces, matMul(m, matT(1.1, 2.1, -0.3)), 1.8, 0.85, 1.8, capCol, { topX: 0.72, topZ: 0.72 });
      } else {
        // Sculpted low-poly stem + faceted 3D mushroom cap!
        pushBox(faces, matMul(m, matT(0, 1.5, 0)), 1.5, 3.0, 1.5, stemCol, { topX: 0.8, topZ: 0.8, emissive: isGlow && night ? 0.45 : 0 });
        if (isGold) {
          // Inverted faceted funnel chanterelle!
          pushBox(faces, matMul(m, matT(0, 3.3, 0)), 3.6, 1.5, 3.6, capCol, { botX: 0.48, botZ: 0.48 });
        } else {
          // Iconic faceted toadstool / glow-cap crystal dome!
          pushBox(faces, matMul(m, matT(0, 3.1, 0)), 4.4, 1.4, 4.4, capCol, {
            topX: 0.78, topZ: 0.78, emissive: isGlow ? (night ? 0.92 : 0.42) : 0,
          });
          pushPyramid(faces, matMul(m, matT(0, 3.75, 0)), 3.5, 1.4, 3.5, capCol);
          if (!isGlow) {
            // Crisp 3D cream spots on crimson toadstools!
            pushBox(faces, matMul(m, matT(1.1, 3.85, 0.8)), 0.75, 0.5, 0.75, spotCol);
            pushBox(faces, matMul(m, matT(-1.1, 3.7, -0.7)), 0.7, 0.5, 0.7, spotCol);
            pushBox(faces, matMul(m, matT(0.1, 4.35, -0.9)), 0.65, 0.45, 0.65, spotCol);
          }
        }
      }
    } else if (g < 0.28) {
      pushLeafPair(faces, m, pal);
    } else if (obj.assetId === 'bed_vegetable') {
      if (variant === 1) {
        // Pointy orange carrots + green frond pyramids
        if (ripe) {
          const carrot = crop ? hexToRgb(pal.crops.carrotOrange) : [238, 126, 46];
          pushBox(faces, matMul(m, matT(0, crop ? 0.8 : 1.0, 0)), 1.6, 1.6, 1.6, carrot, { botX: 0.65, botZ: 0.65 });
        }
        pushPyramid(faces, matMul(m, matT(0, ripe ? 1.6 : 0, 0)), 2.8, picked && !growing ? 1.15 : 3.0, 2.8, [78, 152, 66]);
      } else if (variant === 2) {
        // Chunky ribbed low-poly pumpkin
        pushBedPumpkin(faces, m, crop ? hexToRgb(pal.crops.pumpkin[1]) : [236, 128, 38], false, crop, ripe, pal);
      } else if (variant === 3) {
        // Tomato stake + leafy vine + bright red tomato cubes
        pushBox(faces, matMul(m, matT(0, 2.6, 0)), 0.7, 5.2, 0.7, [134, 94, 56]);
        pushCrystal(faces, matMul(m, matT(0, 2.6, 0)), 2.4, 2.2, 2.4, [72, 138, 58]);
        if (ripe) {
          const tomato = crop ? hexToRgb(pal.crops.tomatoRed) : [224, 58, 46];
          pushBox(faces, matMul(m, matT(1.3, 2.5, 1.1)), 1.1, 1.1, 1.1, tomato);
          pushBox(faces, matMul(m, matT(-1.1, 3.2, 0.8)), 1.0, 1.0, 1.0, tomato);
        }
      } else {
        // Grounded faceted leafy cabbages nestled snugly on the bed soil
        pushBushDome(faces, matMul(m, matT(0, 0.05, 0)), 2.85, ripe ? 2.15 : 0.98, 2.85, [92, 162, 80]);
        if (ripe) pushBushDome(faces, matMul(m, matT(0, 0.55, 0)), 1.85, 1.85, 1.85, [148, 208, 118]);
      }
    } else if (obj.assetId === 'bed_flowers') {
      const stem = [76, 138, 62];
      const sway = Math.sin(timeSec * 2.1 + rot) * 0.08;
      const sm = matMul(m, matRZ(sway));
      if (!ripe) {
        const h = growing ? (variant === 0 ? 4.5 : 3.2) : 1.35;
        pushBox(faces, matMul(sm, matT(0, h / 2, 0)), 0.75, h, 0.75, stem);
        pushLeafPair(faces, sm, pal);
        if (growing) pushCrystal(faces, matMul(sm, matT(0, h, 0)), 1, 1.3, 1, hexToRgb(pal.crops.carrotLeaf[2]));
      } else if (variant === 0) {
        // Blocky golden sunflowers!
        pushBox(faces, matMul(sm, matT(0, 2.4, 0)), 0.75, 4.8, 0.75, stem);
        pushBox(faces, matMul(sm, matT(0, 5.1, 0)), 3.2, 3.2, 1.1, [246, 198, 48]);
        pushBox(faces, matMul(sm, matT(0, 5.1, 0.35)), 1.6, 1.6, 0.8, [96, 56, 28]);
      } else if (variant === 1) {
        // Vertical purple lavender crystal spikes!
        pushBox(faces, matMul(sm, matT(0, crop ? 1.22 : 1.6, 0)), 2.4, crop ? 2.44 : 1.8, 2.4, stem);
        pushPyramid(faces, matMul(sm, matT(-0.6, 2.2, 0.4)), 1.3, 3.4, 1.3, [154, 118, 212]);
        pushPyramid(faces, matMul(sm, matT(0.7, 2.1, -0.3)), 1.3, 3.2, 1.3, [176, 140, 232]);
      } else {
        // Crimson poppies or white daisies
        const petal = variant === 2 ? [226, 66, 58] : [250, 246, 236];
        pushBox(faces, matMul(sm, matT(0, 1.6, 0)), 0.7, 3.2, 0.7, stem);
        pushBox(faces, matMul(sm, matT(0, 3.4, 0)), 2.6, 1.2, 2.6, petal);
        pushBox(faces, matMul(sm, matT(0, 4.1, 0)), 1.1, 0.7, 1.1, variant === 2 ? [42, 26, 20] : [244, 194, 56]);
      }
    } else if (obj.assetId === 'patch_pumpkin') {
      if (variant === 1) {
        // Grounded leafy blueberry brambles with delicate nestled wild blueberries
        pushBushDome(faces, matMul(m, matT(0, 0.05, 0)), 2.95, 2.65, 2.85, [62, 118, 56]);
        pushBushDome(faces, matMul(m, matT(-1.45, 0.02, 0.75)), 1.95, 1.95, 1.85, [76, 136, 64]);
        const berries = [
          [1.25, 2.45, 1.1],
          [-1.25, 2.15, 1.2],
          [0.2, 2.8, -0.4],
          [1.65, 1.85, -0.5],
          [-0.6, 2.2, 1.95],
        ];
        if (ripe) berries.forEach(([bx, by, bz], bi) => {
          pushCrystal(
            faces,
            matMul(m, matT(bx, by, bz)),
            0.46,
            0.44,
            0.46,
            bi % 2 === 0 ? [70, 108, 204] : [98, 138, 228]
          );
        });
      } else {
        // Chunky heirloom pumpkins!
        const gold = rng.chance(0.25);
        const pCol = crop ? hexToRgb(pal.crops.pumpkin[gold ? 2 : 1]) : gold ? [232, 184, 72] : [234, 122, 36];
        pushBedPumpkin(faces, m, pCol, true, crop, ripe, pal);
      }
    } else if (vine) {
      // Vineyard leafy cubes + hanging grape prisms
      if (crop) pushBox(faces, matMul(m, matT(0, 3.8, 0)), 0.65, 7.6, 0.65, hexToRgb(pal.trunk[2]));
      const canopy = crop ? matMul(m, matT(0, 4, 0)) : m;
      pushCrystal(faces, matMul(canopy, matT(0, 4.2, 0)), 2.8, 2.4, 2.2, [76, 134, 56]);
      if (ripe) {
        pushBox(faces, matMul(canopy, matT(0.6, 2.7, 1.1)), 1.3, 1.8, 1.3, crop ? hexToRgb(pal.crops.grape[1]) : [118, 62, 148], { botX: 0.5, botZ: 0.5 });
        pushBox(faces, matMul(canopy, matT(-0.7, 2.9, 1.0)), 1.2, 1.6, 1.2, crop ? hexToRgb(pal.crops.grape[2]) : [142, 82, 174], { botX: 0.5, botZ: 0.5 });
      }
    }

    flushFaces(ctx, faces, cx, cy, u, lighting, { edged: true, edgeAlpha: mushrooms ? 0.48 : 0.46 });
  }
}

// =============================================================================
// 2. FACETED LOW-POLY 3D TREES, BOULDERS, SHRUBS, REEDS & WILDFLOWERS
// =============================================================================
export function drawLowPolyTree(ctx, sx, sy, scale, pal, obj, timeSec = 0, lighting = 'day', crop = null) {
  const rng = createRng(`${obj.id}:lp-tree`);
  const faces = [];
  // Matches the exact lush silhouette & ground-shadow footprint of Artazen's full-scale trees!
  const u = (scale * (obj.scale ?? 1)) / 4.35;
  const sway = Math.sin(timeSec * 1.4 + rng() * TAU) * 0.035;
  const yaw = rng() * TAU;

  const trunkCol = hexToRgb(pal.trunk?.[1] || pal.wood?.[1] || '#7a5233');
  const leafPal =
    obj.assetId === 'tree_pine'
      ? pal.pine || ['#2c5838', '#3c7348', '#52905c']
      : obj.assetId === 'tree_willow'
      ? pal.willow || ['#5d8c44', '#7ab056', '#98cc6c']
      : obj.assetId === 'tree_apple'
      ? pal.appleTree || pal.apple || pal.oak || ['#3d7a36', '#569c42', '#7ac258']
      : pal.oak || ['#3b7534', '#529642', '#74b856'];

  // The first stop on a full ramp is ink. Keep it out of the large leaf planes.
  const first = leafPal.length >= 4 ? 1 : 0;
  const cDark = hexToRgb(leafPal[first]);
  const cMid = hexToRgb(leafPal[first + 1]);
  const cHi = hexToRgb(leafPal[first + 2]);
  const snowCol = pal.snowy ? hexToRgb(pal.meadowSun) : null;

  const baseMat = matMul(matRY(yaw), matRZ(sway));
  drawContact(ctx, sx, sy, u * (obj.assetId === 'tree_pine' ? 1.75 : 2.15), pal);

  if (obj.assetId === 'tree_pine') {
    // Iconic *Run Bunny Run* / *The Aviator* 3-tier stacked low-poly conifer pyramids!
    pushBox(faces, matMul(baseMat, matT(0, 3.2, 0)), 2.2, 6.4, 2.2, trunkCol, { topX: 0.72, topZ: 0.72 });
    const tiers = [
      { y: 5.5, w: 12.2, h: 9.2, col: cDark, rot: 0.1 },
      { y: 11.2, w: 9.6, h: 8.6, col: cMid, rot: 0.55 },
      { y: 16.4, w: 6.6, h: 7.4, col: snowCol || cHi, rot: 0.95 },
    ];
    for (const tr of tiers) {
      pushPyramid(faces, matMul(baseMat, matMul(matT(0, tr.y, 0), matRY(tr.rot))), tr.w, tr.h, tr.w, tr.col);
    }
  } else if (obj.assetId === 'tree_willow') {
    // Graceful faceted willow trunk + cascading low-poly drapery clusters!
    pushBox(faces, matMul(baseMat, matT(0, 5.2, 0)), 2.8, 10.4, 2.8, trunkCol, {
      topX: 0.7, topZ: 0.7, shearX: 0.8,
    });
    const clusters = [
      [0, 14.5, 0, 7.6, 5.2, 7.6, cHi],
      [-4.8, 11.2, 2.6, 4.6, 6.8, 4.6, cMid],
      [ 4.8, 11.4, -2.2, 4.8, 6.6, 4.8, cMid],
      [ 1.6, 10.6, 4.6, 4.4, 6.2, 4.4, cDark],
      [-2.2, 10.8, -4.6, 4.4, 6.2, 4.4, cDark],
    ];
    for (const [cx, cy, cz, cw, ch, cd, col] of clusters) {
      pushBox(faces, matMul(baseMat, matT(cx, cy, cz)), cw, ch, cd, col, { topX: 0.78, topZ: 0.78, botX: 0.88, botZ: 0.88 });
    }
  } else if (obj.assetId === 'tree_apple') {
    // Pretty orchard apple tree: round leafy crown + bright hanging fruit that reads at farm scale.
    const trunkH = 6.8;
    pushBox(faces, matMul(baseMat, matT(0, trunkH * 0.48, 0)), 2.15, trunkH, 2.15, trunkCol, {
      topX: 0.78,
      topZ: 0.78,
      botX: 1.22,
      botZ: 1.22,
    });
    // Soft forked scaffold branches under the crown
    pushBox(faces, matMul(baseMat, matMul(matT(-1.6, trunkH * 0.92, 0.4), matRZ(-0.55))), 0.7, 3.4, 0.7, trunkCol, {
      topX: 0.55,
      topZ: 0.55,
    });
    pushBox(faces, matMul(baseMat, matMul(matT(1.7, trunkH * 0.9, -0.35), matRZ(0.52))), 0.7, 3.2, 0.7, trunkCol, {
      topX: 0.55,
      topZ: 0.55,
    });

    // Round dense orchard canopy (distinct from oak crystal clusters)
    const crownY = trunkH + 3.4;
    pushBushDome(faces, matMul(baseMat, matT(0, crownY - 1.1, 0)), 6.4, 6.8, 6.2, snowCol || cMid);
    pushBushDome(faces, matMul(baseMat, matT(-2.6, crownY - 1.6, 1.5)), 3.8, 4.2, 3.6, cDark);
    pushBushDome(faces, matMul(baseMat, matT(2.7, crownY - 1.5, -1.3)), 3.9, 4.3, 3.7, cDark);
    pushBushDome(faces, matMul(baseMat, matT(0.4, crownY - 0.35, 0.2)), 4.6, 4.2, 4.4, snowCol || cHi);
    pushBushDome(faces, matMul(baseMat, matT(-1.2, crownY - 1.9, -2.4)), 3.2, 3.6, 3.1, cMid);
    pushBushDome(faces, matMul(baseMat, matT(1.8, crownY - 2.0, 2.2)), 3.1, 3.5, 3.0, cMid);

    // Fruit renews on the same mature tree, not on a shrinking trunk. A live
    // yield overrides the decorative off-season fruit colors used by previews.
    const growth = unit(crop?.growth ?? 1);
    const fullness = unit(crop?.fullness ?? 1);
    const growing = growth < FRUIT_SET;
    const showFruit = growing ? !pal.snowy : fullness > 0 && (crop || !pal.snowy);
    if (showFruit) {
      const fruit = crop ? harvestColors(pal, 'apples') : pal.apples;
      const appleCols = (fruit || ['#e04636', '#f26d3d', '#f7c548']).map(hexToRgb);
      const stemCol = [72, 46, 28];
      // Even spacing around the crown equator + a few lower hangers — reads tidy at farm scale.
      const fruitSpots = [
        [5.05, crownY - 1.35, 0.35, 0],
        [3.55, crownY - 1.15, 3.55, 1],
        [0.15, crownY - 1.45, 5.05, 0],
        [-3.45, crownY - 1.2, 3.65, 2],
        [-5.05, crownY - 1.4, 0.2, 0],
        [-3.6, crownY - 1.25, -3.45, 1],
        [0.05, crownY - 1.5, -5.0, 0],
        [3.5, crownY - 1.2, -3.55, 2],
        [4.15, crownY - 2.55, 2.15, 1],
        [-2.25, crownY - 2.65, 4.05, 0],
        [-4.05, crownY - 2.5, -2.2, 2],
        [2.2, crownY - 2.7, -4.0, 1],
      ];
      // Pick around the crown, saving a camera-facing fruit for last.
      const front = (Math.round(yaw * 8 / TAU) + 2) % 8;
      for (let i = 0; i < fruitSpots.length; i++) {
        const [ax, ay, az, ci] = fruitSpots[i];
        const rank = ((i + fruitSpots.length - front) * 5) % fruitSpots.length;
        if (!growing && rank >= fullness * fruitSpots.length) continue;
        if (growth < 0.32) {
          if (rank % 2) continue;
          const bud = hexToRgb(growth < 0.1 ? pal.crops.carrotLeaf[2] : pal.lilyBloom);
          const radius = 0.44 + growth * 1.45;
          pushCrystal(faces, matMul(baseMat, matT(ax, ay + 0.45, az)), radius, radius, radius, bud);
          continue;
        }
        const size = 0.68 + growth * 0.87;
        const inset = crop ? 0.96 : 0.86;
        const col = growing ? hexToRgb(pal.crops.carrotLeaf[2]) : appleCols[ci % appleCols.length];
        pushBox(faces, matMul(baseMat, matT(ax * inset, ay + 0.95, az * inset)), 0.22, 0.55, 0.22, stemCol);
        pushBox(
          faces,
          matMul(baseMat, matT(ax, ay + (1.55 - size) * 0.5, az)),
          size, size, size, col,
          { topX: 0.9, topZ: 0.9, botX: 0.94, botZ: 0.94 }
        );
      }
    }
  } else {
    // Oak: sculpted timber trunk + faceted octahedral crown lobes
    const trunkH = 9.6;
    pushBox(faces, matMul(baseMat, matT(0, trunkH * 0.5, 0)), 3.0, trunkH, 3.0, trunkCol, {
      topX: 0.74,
      topZ: 0.74,
      botX: 1.15,
      botZ: 1.15,
    });
    const s = 1.08;
    const lobes = [
      [0, trunkH + 5.8 * s, 0, 7.8 * s, 6.0 * s, 7.8 * s, snowCol || cHi, 0.2],
      [-4.4 * s, trunkH + 3.2 * s, 2.4 * s, 5.6 * s, 4.4 * s, 5.6 * s, cMid, 0.8],
      [4.4 * s, trunkH + 3.5 * s, -2.0 * s, 5.8 * s, 4.5 * s, 5.8 * s, cMid, 1.4],
      [1.2 * s, trunkH + 2.8 * s, 4.2 * s, 5.2 * s, 4.1 * s, 5.2 * s, cDark, 0.5],
      [-2.2 * s, trunkH + 3.0 * s, -4.0 * s, 5.0 * s, 4.0 * s, 5.0 * s, cDark, 1.1],
    ];
    for (const [lx, ly, lz, rx, ry, rz, col, rot] of lobes) {
      pushCrystal(faces, matMul(baseMat, matMul(matT(lx, ly, lz), matRY(rot))), rx, ry, rz, col);
    }
  }

  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.46 });
}

export function drawLowPolyNature(ctx, sx, sy, scale, pal, obj, timeSec = 0, lighting = 'day') {
  const rng = createRng(`${obj.id}:lp-nat`);
  const faces = [];
  const u = (scale * (obj.scale ?? 1)) / 5.2;
  const yaw = rng() * TAU;

  if (obj.assetId === 'rock_mossy') {
    // Clean, firmly grounded Low-Poly riverbank stones rooted into the turf (wide base, chiseled flat top).
    // Only ~38% carry a clean subtle sage-moss shoulder drape; ~62% are crisp bare river stone!
    const stoneDark = hexToRgb(pal.stone?.[1] || '#737c84');
    const stoneMid = hexToRgb(pal.stone?.[2] || '#8e969c');
    const stoneLight = hexToRgb(pal.stone?.[3] || '#a7b0b5');
    // Calm, understated sage-moss tone (or fresh snow cap in winter)
    const mossCol = hexToRgb(pal.snowy ? pal.meadowSun : pal.stoneMoss);
    const grassBlade = hexToRgb(pal.meadowSun);
    const style = Math.floor(rng() * 3);
    const hasMoss = pal.snowy ? rng() < 0.68 : rng() < 0.38;
    const m = matRY(yaw);

    // Subtle soft grounded soil/turf shadow tucked right underneath the stone footprint
    drawContact(ctx, sx, sy, u * 4.35, pal);

    if (style === 0) {
      // Wide river-worn flat-topped boulder + 1 small nestled companion pebble
      pushGroundedRock(faces, matMul(m, matT(0, 0, 0)), 3.65, 2.15, 3.05, stoneMid, 0.32, -0.18, 5);
      pushGroundedRock(faces, matMul(m, matT(2.55, 0, 0.95)), 1.75, 1.05, 1.55, stoneDark, -0.15, 0.1, 5);
      if (hasMoss) {
        // Clean, sleek low-profile moss drape hugging one upper shoulder (never a blocky geodesic hat!)
        pushGroundedRock(faces, matMul(m, matT(-0.45, 1.78, 0.15)), 2.15, 0.44, 1.75, mossCol, 0.2, -0.1, 5);
      }
    } else if (style === 1) {
      // Crisp chiseled riverbank granite stone + smaller flanking stone
      pushGroundedRock(faces, matMul(m, matT(-0.15, 0, 0)), 3.2, 2.65, 2.75, stoneLight, -0.35, 0.2, 5);
      pushGroundedRock(faces, matMul(m, matT(-2.15, 0, -0.85)), 1.65, 1.15, 1.55, stoneMid, 0.18, -0.12, 5);
      if (hasMoss) {
        pushGroundedRock(faces, matMul(m, matT(-0.4, 2.32, 0.2)), 1.75, 0.38, 1.45, mossCol, -0.12, 0.08, 5);
      }
    } else {
      // Low twin meadow stones woven smoothly into the bank grass
      pushGroundedRock(faces, matMul(m, matT(-0.85, 0, -0.25)), 2.95, 1.75, 2.45, stoneMid, 0.22, 0.12, 5);
      pushGroundedRock(faces, matMul(m, matT(1.85, 0, 0.65)), 2.25, 1.35, 1.95, stoneLight, -0.2, -0.1, 5);
      if (hasMoss) {
        pushGroundedRock(faces, matMul(m, matT(-0.7, 1.48, -0.15)), 1.65, 0.34, 1.35, mossCol, 0.1, 0.06, 5);
      }
    }

    // Two tiny nestled turf grass blades hugging the rock base so it feels truly woven into the bank!
    pushPyramid(faces, matMul(m, matT(-2.5, 0, 1.4)), 0.72, 1.35, 0.45, grassBlade, -0.22, 0.15);
    pushPyramid(faces, matMul(m, matT(2.2, 0, -1.3)), 0.65, 1.15, 0.42, grassBlade, 0.18, -0.12);
  } else if (obj.assetId === 'shrub_meadow') {
    // Grounded, lush multi-puff low-poly garden berry bush sitting squarely on y=0!
    // Matches the seasonal tree foliage palette (rich warm terracotta/amber in Autumn,
    // fresh lush greens in Spring/Summer, snow-kissed evergreen in Winter) using bright mid-stops
    // so it stays vivid and cohesive with the surrounding orchard & oak trees.
    const leafPal = pal.shrub || pal.oak || ['#2c5c33', '#4b8f3e', '#74b856', '#9cd468'];
    const cDark = hexToRgb(leafPal[1] || leafPal[0]);
    const cMid = hexToRgb(leafPal[2] || leafPal[1] || leafPal[0]);
    const cBright = hexToRgb(leafPal[3] || leafPal[2] || leafPal[1]);
    const cSnow = pal.snowy ? hexToRgb(pal.meadowSun) : null;
    const stemCol = [96, 68, 44];
    const m = matRY(yaw);

    // Subtle grounded woody stem tucked beneath the foliage puffs
    pushBox(faces, matMul(m, matT(0, 0.35, 0)), 1.2, 0.7, 1.2, stemCol, { topX: 1.0, topZ: 1.0 });

    // Four plump overlapping grounded leafy domes matching seasonal tree colors
    pushBushDome(faces, matMul(m, matT(0, 0.08, 0)), 3.25, 3.55, 3.05, cMid);
    pushBushDome(faces, matMul(m, matT(-2.15, 0.04, 0.85)), 2.25, 2.55, 2.15, cDark);
    pushBushDome(faces, matMul(m, matT(2.1, 0.05, -0.5)), 2.25, 2.75, 2.1, cSnow || cBright);
    pushBushDome(faces, matMul(m, matT(0.45, 0.04, 1.85)), 1.9, 2.2, 1.85, cBright);

    // Delicate clustered wild berries / blossom buds perched visibly on the outer foliage surface
    const berryColors = [
      [248, 212, 86],  // sunny golden buttercup / winterberry
      [250, 228, 198], // warm cream meadow blossom (pops cleanly on autumn foliage)
      [242, 118, 134], // bright wild rosehip berry
    ];
    const bloom = berryColors[(obj.variant ?? 0) % berryColors.length];
    const budSpots = [
      [1.35, 3.45, 1.25],
      [-1.55, 2.85, 1.55],
      [2.35, 2.8, 0.35],
      [-0.25, 3.85, -0.45],
      [0.65, 2.35, 2.75],
      [-2.3, 2.4, 0.55],
    ];
    for (const [bx, by, bz] of budSpots) {
      pushCrystal(faces, matMul(m, matT(bx, by, bz)), 0.48, 0.44, 0.48, bloom);
    }
  } else if (obj.assetId === 'reeds_cluster') {
    const reedCol = hexToRgb(pal.willow?.[1] || '#6b9a4a');
    const tipCol = [110, 68, 38];
    const sway = Math.sin(timeSec * 2.1 + rng() * TAU) * 0.09;
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * TAU + yaw;
      const rx = Math.cos(ang) * 1.4;
      const rz = Math.sin(ang) * 1.4;
      const h = 4.5 + (i % 2) * 1.6;
      const m = matMul(matT(rx, 0, rz), matRZ(sway + (i - 1.5) * 0.08));
      pushBox(faces, matMul(m, matT(0, h * 0.5, 0)), 0.65, h, 0.65, reedCol, { topX: 0.45, topZ: 0.45 });
      if (i % 2 === 0) pushBox(faces, matMul(m, matT(0, h * 0.84, 0)), 1.05, 1.4, 1.05, tipCol);
    }
  } else if (obj.assetId === 'wildflowers') {
    // Ground-hugging crisp diamond bloom gems!
    const cols = pal.flowers;
    ctx.save();
    for (let i = 0; i < 4; i++) {
      const fx = sx + (rng() - 0.5) * scale * 1.1;
      const fy = sy + (rng() - 0.5) * scale * 0.6;
      const r = Math.max(1.8, scale * 0.11);
      ctx.fillStyle = cols[i % cols.length];
      ctx.strokeStyle = edgedInk(0.46, lighting === 'moonlit');
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(fx, fy - r);
      ctx.lineTo(fx + r * 1.1, fy);
      ctx.lineTo(fx, fy + r);
      ctx.lineTo(fx - r * 1.1, fy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.48 });
}

// =============================================================================
// 3. *RUN BUNNY RUN* LOW-POLY 3D ARTAZEN-EDGED PETS & LIVESTOCK!
//    Oversized expressive blocky heads, protruding 3D white eye boxes + black
//    pupil cubes with animated blinking, square cheek blocks, dramatic sweeping
//    lagged ears, contrasting rump blocks & crisp springy detached paws!
// =============================================================================
function pushExpressiveEye(faces, headM, x, y, z, side, eyeScaleY) {
  const white = [252, 248, 240];
  const pupil = [24, 15, 11];
  // Protruding 3D white eye box snugly mounted into the side wall (squashes cleanly to flat bar during blink!)
  const eyH = Math.max(0.28, 1.72 * eyeScaleY);
  pushBox(faces, matMul(headM, matT(x, y, side * z)), 1.62, eyH, 0.58, white);
  // Crisp black square pupil cube tucked forward-top inside the white eye block!
  pushBox(
    faces,
    matMul(headM, matT(x + 0.34, y + 0.16 * eyeScaleY, side * (z + 0.2))),
    0.84,
    Math.max(0.24, 0.88 * eyeScaleY),
    0.34,
    pupil
  );
}

function smooth01(x) {
  const c = x < 0 ? 0 : x > 1 ? 1 : x;
  return c * c * (3 - 2 * c);
}

/** Smooth 0..1 envelope active while cyclic phase `u` (0..1) is inside [a, b] with soft ramp `r`. */
function phaseWindow(u, a, b, r = 0.06) {
  return smooth01((u - a) / r) * (1 - smooth01((u - (b - r)) / r));
}

/**
 * Draws a cute low-poly 3D swirled pet poop pile on the grass with gentle olive stink curls!
 */
export function drawLowPolyPoop(ctx, sx, sy, scale, pal, opts = {}) {
  const { size = 1.0, timeSec = 0, lighting = 'day', fade = 1.0 } = opts;
  const u = scale * 0.056 * size;
  const faces = [];

  const cBase = [94, 58, 32];
  const cMid = [116, 74, 42];
  const cTop = [138, 90, 52];

  ctx.save();
  ctx.globalAlpha = Math.max(0.05, Math.min(1, fade));

  // Soft grounded contact shadow
  ctx.fillStyle = pal?.shadow || 'rgba(18, 28, 20, 0.28)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.5, u * 4.4, u * 2.1, 0, 0, Math.PI * 2);
  ctx.fill();

  // Three stacked faceted swirled tiers resting squarely on y=0
  pushBushDome(faces, matT(0, 0, 0), 3.3, 2.2, 3.1, cBase);
  pushBushDome(faces, matT(0.15, 1.55, -0.1), 2.35, 1.85, 2.25, cMid);
  pushPyramid(faces, matMul(matT(-0.1, 2.95, 0.05), matRZ(0.18)), 2.2, 1.95, 2.1, cTop);

  flushFaces(ctx, faces, sx, sy, u, lighting, { strokeAlpha: 0.65, lineWidth: Math.max(0.55, u * 0.22) });

  // Tiny drifting olive-green stink squiggles + occasional buzzing speck
  ctx.strokeStyle = 'rgba(124, 158, 56, 0.78)';
  ctx.lineWidth = Math.max(0.75, u * 0.34);
  ctx.lineCap = 'round';
  for (let i = 0; i < 2; i++) {
    const p = (timeSec * 0.78 + i * 0.5) % 1;
    const ox = sx + (i === 0 ? -u * 1.5 : u * 1.5) + Math.sin(p * Math.PI * 2 + i) * u * 0.7;
    const oy = sy - u * (4.6 + p * 4.8);
    ctx.globalAlpha = Math.sin(p * Math.PI) * 0.78 * fade;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.quadraticCurveTo(ox + u * 0.9, oy - u * 1.1, ox - u * 0.4, oy - u * 2.2);
    ctx.stroke();
  }
  const flyA = timeSec * 4.6;
  ctx.globalAlpha = 0.72 * fade;
  ctx.fillStyle = '#24291e';
  ctx.beginPath();
  ctx.arc(
    sx + Math.cos(flyA) * u * 3.4,
    sy - u * 6.2 + Math.sin(flyA * 1.7) * u * 1.2,
    Math.max(0.85, u * 0.36),
    0,
    Math.PI * 2
  );
  ctx.fill();

  ctx.restore();
}

export function drawLowPolyCreature(ctx, sx, sy, scale, pal, kind, opts = {}) {
  const {
    facing = 1,
    view = 'side',
    headingRad = null,
    variant = 0,
    walkCycle = 0,
    state = null,
    roamingState = null,
    timeSec = 0,
    phase = 0,
    lighting = 'day',
  } = opts;

  const heading =
    headingRad !== null
      ? headingRad
      : view === 'front'
      ? Math.PI * 0.5
      : view === 'back'
      ? -Math.PI * 0.5
      : facing >= 0
      ? 0
      : Math.PI;
  const faces = [];

  // Periodic *Run Bunny Run* crisp eye blink (natural ~4.2s rhythm, staggered per animal!)
  const blinkCycle = (timeSec + phase * 5.3) % 4.2;
  const eyeScaleY = blinkCycle < 0.14 ? Math.max(0.14, Math.abs(Math.cos((blinkCycle / 0.14) * Math.PI))) : 1.0;

  // Gentle shared idle breathing & occasional ear twitch
  const breathe = Math.sin(timeSec * 1.65 + phase * 6) * 0.18;
  const twitchCycle = (timeSec + phase * 7.1) % 5.4;
  const earTwitch = twitchCycle < 0.24 ? Math.sin((twitchCycle / 0.24) * Math.PI) * 0.32 : 0;

  const darkEye = [28, 16, 12];
  const nosePink = [238, 146, 146];
  const creamWhite = [248, 240, 224];

  let heightScale = 1.0;
  let shadowR = 4.8;
  let shadowOffX = 0;

  if (kind === 'dog_farm' || kind === 'cat_farm') {
    const isDog = kind === 'dog_farm';
    heightScale = isDog ? 0.78 : 0.66;
    const coatPal = isDog
      ? [[218, 144, 72], [126, 82, 52], [228, 194, 138]][variant % 3]
      : [[242, 138, 86], [244, 234, 216], [78, 82, 92]][variant % 3];
    const accentPal = isDog
      ? [[248, 236, 210], [238, 220, 192], [148, 102, 62]][variant % 3]
      : [[248, 242, 228], [224, 122, 64], [246, 240, 228]][variant % 3];
    const cheekCol = [246, 186, 144];
    const beingPetted = state === 'being_petted';
    const pooping = state === 'pooping';
    const happyGlow = Math.max(beingPetted ? 1 : 0, opts.happyGlow ?? 0);
    const sitting = state === 'sitting' || beingPetted;
    const petMoving = !sitting && !pooping && (state === 'walking' || state === 'trotting');
    // Unhurried, springy pet stride synced to walkCycle (never frantic!)
    const t = walkCycle ? walkCycle * 0.78 : timeSec * 2.8 + phase * 6;
    const happyBounce = beingPetted
      ? Math.abs(Math.sin(timeSec * (isDog ? 7.2 : 3.8))) * (isDog ? 0.78 : 0.34)
      : 0;
    const poopWiggle = pooping ? Math.sin(timeSec * 14.0) * 0.14 : 0;
    const bob = petMoving ? Math.abs(Math.sin(t)) * (0.68 + happyGlow * 0.22) : breathe * 0.6 + happyBounce + poopWiggle;
    const root = matMul(matT(0, bob, 0), matRY(-heading));

    // When sitting/idle: subtle curious head tilt & sniff cycle! When petted: joyful affectionate nuzzle!
    const idleU = ((timeSec + phase * 9.3) % 8.5) / 8.5;
    const sniffAmt = !petMoving && !beingPetted && !pooping ? phaseWindow(idleU, 0.45, 0.78, 0.08) : 0;
    const lookYaw = beingPetted
      ? Math.sin(timeSec * 3.8) * 0.16
      : !petMoving && !pooping
      ? Math.sin(timeSec * 0.85 + phase * 4) * 0.24 * (1 - sniffAmt)
      : 0;
    const curiousTilt = beingPetted
      ? Math.sin(timeSec * 4.4) * 0.22
      : !petMoving && !pooping
      ? Math.sin(timeSec * 0.6 + phase * 3) * 0.14 * (1 - sniffAmt)
      : 0;
    const bodyTilt = pooping
      ? 0.48
      : beingPetted
      ? isDog
        ? 0.38
        : 0.28
      : sitting
      ? 0.34
      : petMoving
      ? Math.sin(t) * 0.09
      : 0;

    const bodyM = matMul(
      root,
      matMul(matT(0, pooping ? 3.55 : sitting ? 5.0 : 4.8 + breathe * 0.4, 0), matRZ(bodyTilt))
    );
    pushBox(faces, bodyM, isDog ? 7.4 : 6.4, isDog ? 4.4 : 3.9, isDog ? 4.4 : 3.9, coatPal, { topX: 0.92 });
    pushBox(faces, matMul(bodyM, matT(-2.2, 0.2, 0)), 2.8, isDog ? 4.55 : 4.05, isDog ? 4.55 : 4.05, accentPal);

    const headBob = beingPetted
      ? Math.sin(timeSec * (isDog ? 7.2 : 4.2)) * 0.48 + 0.35
      : petMoving
      ? Math.cos(t * 2 - Math.PI * 0.5) * 0.32
      : -sniffAmt * 1.15;
    const headPitch = beingPetted
      ? -bodyTilt * 0.55 + 0.18 + Math.sin(timeSec * 5.6) * 0.12
      : -bodyTilt * 0.65 - sniffAmt * 0.42 + (sniffAmt > 0.1 ? Math.sin(timeSec * 6.5) * 0.06 * sniffAmt : 0);
    const headM = matMul(
      bodyM,
      matMul(
        matT(isDog ? 4.4 : 3.8, 2.6 + headBob, 0),
        matMul(matRY(lookYaw), matMul(matRZ(headPitch), matRX(curiousTilt)))
      )
    );
    pushBox(faces, headM, isDog ? 5.6 : 5.2, isDog ? 5.0 : 4.6, isDog ? 5.2 : 5.0, coatPal, { topX: 0.92, topZ: 0.92 });
    pushBox(faces, matMul(headM, matT(isDog ? 3.2 : 2.5, -0.6, 0)), isDog ? 2.4 : 1.5, 1.9, 2.4, accentPal);
    pushBox(faces, matMul(headM, matT(isDog ? 4.5 : 3.3, 0.0, 0)), 1.0, 1.0, 1.1, isDog ? darkEye : nosePink);
    for (const side of [-1, 1]) {
      pushExpressiveEye(faces, headM, 1.0, 0.55, isDog ? 2.52 : 2.42, side, beingPetted ? 0.42 : eyeScaleY);
      pushBox(faces, matMul(headM, matT(1.15, -1.15, side * (isDog ? 2.56 : 2.46))), 1.5, 1.38, 0.56, cheekCol);
      const earWag = beingPetted
        ? Math.sin(timeSec * 8.5 + side * 0.5) * 0.32
        : petMoving
        ? Math.cos(t - Math.PI * 0.5 + side * 0.25) * 0.24
        : side > 0 ? earTwitch * 0.7 : 0;
      if (isDog) {
        const earM = matMul(headM, matMul(matT(-0.6, 1.9, side * 2.7), matRX(side * 0.22 + earWag)));
        pushBox(faces, matMul(earM, matT(0, -2.0, 0)), 1.7, 4.0, 1.0, accentPal);
      } else {
        pushPyramid(faces, matMul(headM, matMul(matT(-0.2, 2.3, side * 1.65), matRZ(earWag * 0.4))), 1.7, 2.6, 1.5, accentPal);
      }
    }

    // Smooth, phase-continuous tail motion (constant base frequency so fading happyGlow
    // NEVER causes rapid helicopter spinning on cats or dogs at large timeSec!)
    const tailFreq = isDog ? 5.6 : 1.55;
    const tailAmp = isDog
      ? beingPetted
        ? 0.66
        : petMoving
        ? 0.48 + happyGlow * 0.14
        : 0.34 + happyGlow * 0.14
      : beingPetted
      ? 0.30
      : petMoving
      ? 0.22 + happyGlow * 0.06
      : 0.16 + happyGlow * 0.06;
    const tailWag = Math.sin(timeSec * tailFreq + phase * 4) * tailAmp;
    const tailM = matMul(bodyM, matMul(matT(isDog ? -3.6 : -3.1, 1.6, 0), matMul(matRY(tailWag), matRZ(-0.55))));
    pushBox(faces, matMul(tailM, matT(-1.1, 1.6, 0)), 1.35, isDog ? 3.8 : 4.6, 1.35, accentPal);

    for (const fx of [2.3, -2.3]) {
      for (const fz of [-1.65, 1.65]) {
        const legSwing = petMoving ? Math.sin(t + (fx > 0 ? 0 : Math.PI) + (fz > 0 ? 0.3 : 0)) * 0.52 : 0;
        const legM = matMul(bodyM, matMul(matT(fx, -1.6, fz), matRZ(-bodyTilt * 0.6 + legSwing)));
        pushBox(faces, matMul(legM, matT(0, -1.35, 0)), 1.65, 2.9, 1.55, cheekCol);
      }
    }
  } else if (kind === 'rabbit_cottontail') {
    // Natural Meadow Bunnies: White, Black, Chestnut Brown, Sandy Fawn Brown, and Patched Dutch Mix (NO red!)
    // (1) Unhurried pause-and-spring hops -> (2) Grazing/nibbling clover -> (3) Alert periscope sit!
    heightScale = 0.64;
    const bunnyCoats = [
      // 0: Snow White
      { fur: [246, 243, 236], rump: [246, 243, 236], paw: [232, 224, 216], cheek: [238, 228, 222], patch: null, tail: [250, 248, 244] },
      // 1: Midnight Black
      { fur: [52, 48, 48], rump: [58, 54, 54], paw: [84, 78, 76], cheek: [74, 68, 68], patch: null, tail: [72, 68, 68] },
      // 2: Warm Chestnut Brown
      { fur: [138, 92, 58], rump: [158, 112, 76], paw: [188, 152, 118], cheek: [170, 128, 94], patch: null, tail: [234, 224, 208] },
      // 3: Sandy Fawn Brown
      { fur: [188, 148, 106], rump: [210, 178, 142], paw: [224, 198, 168], cheek: [212, 178, 144], patch: null, tail: [244, 238, 226] },
      // 4: Dutch Patched Mix (White & Rich Brown / Charcoal markings!)
      { fur: [244, 240, 232], rump: [112, 78, 52], paw: [234, 226, 214], cheek: [122, 86, 58], patch: [108, 74, 48], tail: [248, 245, 240] },
      // 5: Black & White Spotted Mix
      { fur: [244, 241, 236], rump: [54, 50, 50], paw: [228, 224, 220], cheek: [60, 56, 56], patch: [52, 48, 48], tail: [248, 246, 242] },
    ];
    const coat = bunnyCoats[Math.abs(variant) % bunnyCoats.length];
    const fur = coat.fur;
    const rumpCol = coat.rump;
    const pawCol = coat.paw;

    // Sync with live meadow roaming when `roamingState` is set; otherwise run natural 11.5s cycle!
    const forceHop = roamingState === 'moving' || (roamingState == null && walkCycle > 0);
    const forcePause = roamingState === 'paused';
    const cycleU = ((timeSec + phase * 11.5) % 11.5) / 11.5;
    const hopEnv = forceHop ? 1.0 : forcePause ? 0.0 : phaseWindow(cycleU, 0.0, 0.36, 0.055);
    const grazeEnv = forceHop ? 0.0 : forcePause ? phaseWindow(cycleU, 0.0, 0.62, 0.08) : phaseWindow(cycleU, 0.36, 0.74, 0.065);
    const alertEnv = forceHop ? 0.0 : forcePause ? phaseWindow(cycleU, 0.62, 1.0, 0.08) : phaseWindow(cycleU, 0.74, 1.0, 0.065);

    // Slow, natural spring-and-pause hop (~0.72 hops/sec, landing cleanly between hops!)
    const hopPhase = forceHop && walkCycle > 0 ? walkCycle : timeSec * 2.35 + phase * 6;
    const rawArc = Math.max(0, Math.sin(hopPhase));
    const hopHeight = hopEnv * Math.pow(rawArc, 1.45) * 2.35;
    const hopPitch = hopEnv * (Math.cos(hopPhase) * rawArc * 0.32);
    // Gentle local forward-back drift while hopping so it feels genuinely springy on the grass!
    const hopSlide = hopEnv * Math.sin(hopPhase * 0.5) * 0.75;
    shadowOffX = hopSlide * (facing >= 0 ? 1 : -1);
    shadowR = 4.6 - hopHeight * 0.25;

    // Grazing bows forward gently; Alert periscope sits upright!
    const bodyY = 3.55 + hopHeight - grazeEnv * 0.35 + alertEnv * 0.55 + breathe * 0.5;
    const bodyPitch = hopPitch - grazeEnv * 0.16 + alertEnv * 0.28;
    const bunnyM = matMul(matT(0, bodyY, 0), matMul(matRY(-heading), matMul(matT(hopSlide, 0, 0), matRZ(bodyPitch))));

    // Compact torso + rump block (Dutch/spotted mixes show contrasting saddle!) + puffy tail cube!
    pushBox(faces, matMul(bunnyM, matT(-1.9, 0.2, 0)), 3.6, 3.8, 4.1, fur);
    pushBox(faces, matMul(bunnyM, matT(-3.6, 0.7, 0)), 2.5, 4.1, 4.4, rumpCol);
    if (coat.patch) {
      pushBox(faces, matMul(bunnyM, matT(-1.4, 1.85, 0.4)), 2.2, 1.1, 3.2, coat.patch);
    }
    const tailPuff = grazeEnv * Math.sin(timeSec * 3.5) * 0.12;
    pushBox(faces, matMul(bunnyM, matT(-5.1, 1.6 + tailPuff, 0)), 1.7, 1.7, 1.7, coat.tail);

    // Expressive bunny head: dips to nibble clover OR looks around on alert!
    const nibble = grazeEnv * Math.sin(timeSec * 6.4 + phase * 5) * 0.16;
    const headLookYaw = alertEnv * Math.sin(timeSec * 1.15 + phase * 4) * 0.34;
    const headPitch = -bodyPitch * 0.52 - grazeEnv * 0.44 + nibble + hopEnv * Math.cos(hopPhase - 0.6) * 0.09;
    const headDropY = -grazeEnv * 1.35 + alertEnv * 0.38;
    const headM = matMul(
      bunnyM,
      matMul(matT(2.6 + grazeEnv * 0.55, 0.85 + headDropY, 0), matMul(matRY(headLookYaw), matRZ(headPitch)))
    );
    pushBox(faces, headM, 6.2, 5.4, 5.4, fur);
    // Cute little twitching nose cube!
    const noseWiggle = (grazeEnv + alertEnv) * Math.sin(timeSec * 7.8 + phase * 3) * 0.14;
    pushBox(faces, matMul(headM, matT(3.3, -0.3 + noseWiggle, 0)), 0.9, 1.0, 1.3, [232, 178, 178]);

    // Side-mounted protruding blinking white eyes + soft cheeks + SUPER-TALL expressive ears!
    for (const side of [-1, 1]) {
      pushExpressiveEye(faces, headM, 0.6, 0.62, 2.66, side, eyeScaleY);
      pushBox(faces, matMul(headM, matT(0.55, -1.35, side * 2.68)), 1.85, 1.85, 0.62, coat.cheek);

      // Ears sweep back on hop, relax slightly while nibbling, perk upright + flick on alert!
      const earBase = -0.38 * hopEnv - 0.52 * grazeEnv - 0.12 * alertEnv;
      const earHopLag = hopEnv * (-Math.cos(hopPhase - 0.5 + side * 0.16) * 0.28);
      const earFlick = (side > 0 ? earTwitch : 0) * (1 - hopEnv * 0.7);
      const earRot = earBase + earHopLag + earFlick;
      const earM = matMul(headM, matMul(matT(-1.8, 2.5, side * 1.45), matMul(matRZ(earRot), matRX(side * 0.08))));
      pushBox(faces, matMul(earM, matT(0, 4.2, 0)), 1.25, 8.4, 1.25, coat.patch || fur, { topX: 0.78, topZ: 0.78 });
    }

    // Springy detached paws (kick on hop, tuck neatly on grass while grazing/sitting!)
    const fSwing = hopEnv * Math.sin(hopPhase) * 0.58;
    const bSwing = hopEnv * Math.sin(hopPhase + Math.PI) * 0.58;
    for (const side of [-1, 1]) {
      const fPawM = matMul(
        bunnyM,
        matMul(matT(2.4 + fSwing * 1.25 - alertEnv * 0.4, -2.85 + alertEnv * 0.35, side * 2.0), matRZ(hopEnv * (0.4 + fSwing * 0.45) - bodyPitch * 0.5))
      );
      pushBox(faces, fPawM, 2.1, 1.35, 1.3, pawCol);
      const bPawM = matMul(
        bunnyM,
        matMul(matT(-3.6 + bSwing * 1.35, -2.55, side * 2.1), matRZ(hopEnv * (-0.48 + bSwing * 0.48) - bodyPitch * 0.5))
      );
      pushBox(faces, bPawM, 2.7, 1.45, 1.35, pawCol);
    }
  } else if (kind === 'goat_meadow') {
    // Nimble Low-Poly 3D Meadow Goat with curved swept-back horns, cute goatee beard & upright wagging tail!
    // Grazing (46%) -> Curious Alert Look & Playful Skip (34%) -> Nimble Trot (20%)
    heightScale = 0.88;
    const goatCoats = [
      // 0: Alpine Cream-White
      { coat: [244, 238, 226], patch: null, face: [236, 228, 214], muzzle: [72, 64, 58], beard: [228, 220, 206], hoof: [58, 52, 48], horn: [204, 186, 152] },
      // 1: Warm Caramel Toggenburg Brown
      { coat: [164, 114, 70], patch: [236, 224, 204], face: [148, 100, 60], muzzle: [66, 54, 46], beard: [112, 74, 44], hoof: [54, 46, 42], horn: [196, 178, 146] },
      // 2: Black & White Nigerian Dwarf Spotted
      { coat: [242, 238, 232], patch: [54, 50, 48], face: [62, 58, 56], muzzle: [48, 44, 42], beard: [56, 52, 50], hoof: [46, 42, 40], horn: [188, 174, 148] },
      // 3: Cocoa & Cream Belted
      { coat: [108, 74, 50], patch: [240, 232, 218], face: [96, 66, 44], muzzle: [58, 46, 38], beard: [84, 58, 38], hoof: [50, 44, 40], horn: [208, 192, 160] },
    ];
    const g = goatCoats[Math.abs(variant) % goatCoats.length];
    const forceWalk = roamingState === 'moving' || (roamingState == null && walkCycle > 0);
    const forcePause = roamingState === 'paused';
    const u = ((timeSec + phase * 12.8) % 12.8) / 12.8;
    const graze = forceWalk ? 0 : forcePause ? phaseWindow(u, 0.0, 0.58, 0.08) : phaseWindow(u, 0.0, 0.46, 0.075);
    const look = forceWalk ? 0 : forcePause ? phaseWindow(u, 0.58, 1.0, 0.08) : phaseWindow(u, 0.46, 0.80, 0.065);
    const trot = forceWalk ? 1 : forcePause ? 0 : phaseWindow(u, 0.80, 1.0, 0.05);

    const stepT = forceWalk && walkCycle > 0 ? walkCycle : timeSec * 2.3 + phase * 6;
    const skipHop = look * Math.pow(Math.max(0, Math.sin(timeSec * 2.2 + phase * 5)), 8) * 1.1;
    const stepBob = trot * Math.abs(Math.sin(stepT)) * 0.34 + skipHop + breathe * 0.65;
    const root = matMul(matT(0, stepBob, 0), matRY(-heading));
    const bodyM = matMul(root, matMul(matT(0, 5.7, 0), matRZ(-graze * 0.1 + skipHop * 0.05)));

    // Sleek agile goat torso + optional contrasting belt/saddle patch
    pushBox(faces, bodyM, 8.8, 5.0, 5.2, g.coat, { topX: 0.94, topZ: 0.92 });
    if (g.patch) {
      pushBox(faces, matMul(bodyM, matT(-0.4, 0.25, 0)), 4.0, 5.15, 5.45, g.patch, { topX: 0.95 });
    }
    // Perky upright wagging goat tail!
    const tailWag = Math.sin(timeSec * 5.6 + phase * 5) * 0.36;
    pushBox(faces, matMul(bodyM, matMul(matT(-4.5, 2.5, 0), matMul(matRY(tailWag), matRZ(-0.55)))), 1.3, 2.6, 1.2, g.coat);

    // Upright graceful neck + expressive head with goatee beard & curved swept-back horns!
    const chew = graze * Math.sin(timeSec * 5.0 + phase * 4) * 0.09;
    const headYaw = look * Math.sin(timeSec * 1.05 + phase * 5) * 0.38;
    const neckM = matMul(bodyM, matMul(matT(3.8, 1.9 - graze * 1.1, 0), matRZ(-0.35 - graze * 0.45)));
    pushBox(faces, neckM, 2.8, 4.2, 3.0, g.coat);

    const headM = matMul(
      bodyM,
      matMul(matT(5.5 + graze * 1.15, 3.2 - graze * 3.65, 0), matMul(matRY(headYaw), matRZ(-graze * 0.56 + chew)))
    );
    pushBox(faces, headM, 4.4, 3.6, 3.5, g.face);
    // Elongated goat snout / muzzle
    pushBox(faces, matMul(headM, matT(2.6, -0.5, 0)), 2.2, 2.2, 2.4, g.muzzle, { topX: 0.85 });
    // Iconic cute chin goatee beard!
    pushBox(faces, matMul(headM, matT(1.9, -2.2, 0)), 1.1, 1.85, 1.2, g.beard, { topX: 0.65, topZ: 0.65 });

    for (const side of [-1, 1]) {
      pushExpressiveEye(faces, headM, 0.65, 0.55, 1.80, side, eyeScaleY);
      // Flared sideways goat ears
      const earF = side > 0 ? earTwitch * 0.7 : 0;
      pushBox(faces, matMul(headM, matMul(matT(-0.6, 0.9, side * 2.4), matMul(matRX(side * 0.35), matRZ(earF)))), 1.1, 1.1, 2.2, g.face);
      // Curved swept-back faceted goat horns!
      const hornBaseM = matMul(headM, matMul(matT(-0.7, 2.35, side * 0.92), matMul(matRZ(0.36), matRX(side * 0.22))));
      pushBox(faces, hornBaseM, 0.95, 2.4, 0.9, g.horn, { topX: 0.72, topZ: 0.72 });
      const hornTipM = matMul(hornBaseM, matMul(matT(-0.55, 1.6, side * 0.28), matMul(matRZ(0.45), matRX(side * 0.16))));
      pushBox(faces, hornTipM, 0.72, 1.9, 0.7, g.horn, { topX: 0.45, topZ: 0.45 });
    }

    // Nimble goat legs with dark hooves
    for (const fx of [2.9, -2.9]) {
      for (const fz of [-1.65, 1.65]) {
        const legSwing = trot * Math.sin(stepT + (fx > 0 ? 0 : Math.PI) + (fz > 0 ? 0.35 : 0)) * 0.38;
        const legM = matMul(root, matMul(matT(fx, 3.1, fz), matRZ(legSwing)));
        pushBox(faces, matMul(legM, matT(0, -1.1, 0)), 1.35, 3.0, 1.35, g.coat);
        pushBox(faces, matMul(legM, matT(0, -2.65, 0)), 1.4, 1.1, 1.4, g.hoof);
      }
    }
  } else if (kind === 'sheep_meadow') {
    // Calm pastoral grazing sheep: Grazing (52%) -> Standing/Looking (32%) -> Slow Stroll (16%)
    heightScale = 0.88;
    const wool = [[246, 240, 226], [230, 224, 212], [86, 78, 74]][variant % 3];
    const face = [58, 48, 44];
    const forceWalk = roamingState === 'moving' || (roamingState == null && walkCycle > 0);
    const forcePause = roamingState === 'paused';
    const u = ((timeSec + phase * 14.0) % 14.0) / 14.0;
    const graze = forceWalk ? 0 : forcePause ? phaseWindow(u, 0.0, 0.66, 0.08) : phaseWindow(u, 0.0, 0.52, 0.075);
    const look = forceWalk ? 0 : forcePause ? phaseWindow(u, 0.66, 1.0, 0.08) : phaseWindow(u, 0.52, 0.84, 0.065);
    const stroll = forceWalk ? 1 : forcePause ? 0 : phaseWindow(u, 0.84, 1.0, 0.05);

    const stepT = forceWalk && walkCycle > 0 ? walkCycle : timeSec * 1.9 + phase * 6;
    const stepBob = stroll * Math.abs(Math.sin(stepT)) * 0.28 + breathe * 0.7;
    const root = matMul(matT(0, stepBob, 0), matRY(-heading));
    const bodyM = matMul(root, matMul(matT(0, 5.6, 0), matRZ(-graze * 0.08)));
    pushBox(faces, bodyM, 9.4, 6.2, 6.6, wool, { topX: 0.94, topZ: 0.94 });
    pushBox(faces, matMul(bodyM, matT(0, 3.3, 0)), 7.0, 2.0, 5.0, wool);
    // Cute bobbing wool tail!
    const tailWag = Math.sin(timeSec * 3.1 + phase * 5) * 0.22;
    pushBox(faces, matMul(bodyM, matMul(matT(-4.9, 1.0, 0), matRY(tailWag))), 1.6, 2.2, 1.8, wool);

    // Head dips smoothly down to grass to graze & chew, or lifts & scans pasture!
    const chew = graze * Math.sin(timeSec * 4.4 + phase * 4) * 0.08;
    const headYaw = look * Math.sin(timeSec * 0.75 + phase * 5) * 0.34;
    const headM = matMul(
      bodyM,
      matMul(matT(5.4 + graze * 0.95, 1.6 - graze * 3.15, 0), matMul(matRY(headYaw), matRZ(-graze * 0.62 + chew)))
    );
    pushBox(faces, headM, 4.6, 4.4, 4.4, face);
    pushBox(faces, matMul(headM, matT(-0.3, 2.3, 0)), 3.6, 1.7, 3.8, wool);
    for (const side of [-1, 1]) {
      pushExpressiveEye(faces, headM, 0.8, 0.6, 2.25, side, eyeScaleY);
      const earF = side > 0 ? earTwitch * 0.65 : 0;
      pushBox(faces, matMul(headM, matMul(matT(-0.4, 0.4, side * 2.65), matRZ(earF))), 1.3, 1.3, 1.8, face);
    }
    for (const fx of [3.0, -3.0]) {
      for (const fz of [-2.0, 2.0]) {
        const legSwing = stroll * Math.sin(stepT + (fx > 0 ? 0 : Math.PI)) * 0.3;
        const legM = matMul(root, matMul(matT(fx, 2.8, fz), matRZ(legSwing)));
        pushBox(faces, matMul(legM, matT(0, -1.4, 0)), 1.65, 3.4, 1.65, face);
      }
    }
  } else if (kind === 'cow_dairy') {
    // Unhurried grazing dairy cow: Grazing & Chewing (54%) -> Calm Look + Tail Swish (32%) -> Slow Walk (14%)
    heightScale = 1.1;
    const base = [246, 240, 228];
    const spot = variant % 3 === 1 ? [158, 94, 52] : [50, 42, 38];
    const isBelted = variant % 3 === 2;
    const forceWalk = roamingState === 'moving' || (roamingState == null && walkCycle > 0);
    const forcePause = roamingState === 'paused';
    const u = ((timeSec + phase * 16.0) % 16.0) / 16.0;
    const graze = forceWalk ? 0 : forcePause ? phaseWindow(u, 0.0, 0.66, 0.08) : phaseWindow(u, 0.0, 0.54, 0.08);
    const look = forceWalk ? 0 : forcePause ? phaseWindow(u, 0.66, 1.0, 0.08) : phaseWindow(u, 0.54, 0.86, 0.065);
    const stroll = forceWalk ? 1 : forcePause ? 0 : phaseWindow(u, 0.86, 1.0, 0.05);

    const stepT = forceWalk && walkCycle > 0 ? walkCycle : timeSec * 1.65 + phase * 6;
    const stepBob = stroll * Math.abs(Math.sin(stepT)) * 0.25 + breathe * 0.85;
    const root = matMul(matT(0, stepBob, 0), matRY(-heading));
    const bodyM = matMul(root, matMul(matT(0, 7.0, 0), matRZ(-graze * 0.07)));

    if (isBelted) {
      // Belted Galloway: split cleanly into 3 non-overlapping segments (front dark, center white belt, rear dark)
      pushBox(faces, matMul(bodyM, matT(3.85, 0, 0)), 4.1, 6.4, 6.2, spot);
      pushBox(faces, matMul(bodyM, matT(0.0, 0, 0)), 3.7, 6.42, 6.22, base);
      pushBox(faces, matMul(bodyM, matT(-3.85, 0, 0)), 4.1, 6.4, 6.2, spot);
    } else {
      // Holstein / Warm Jersey: solid cream torso + crisp raised spot plaques with depthBias
      // so every flank & saddle spot renders reliably from all 360° camera & cow headings!
      pushBox(faces, bodyM, 11.8, 6.4, 6.2, base);
      // Left flank (+z) spots: rear hip patch + front shoulder patch
      pushBox(faces, matMul(bodyM, matT(-2.4, 0.5, 3.16)), 4.3, 3.9, 0.28, spot, { depthBias: 1.8 });
      pushBox(faces, matMul(bodyM, matT(2.9, -0.55, 3.16)), 2.9, 2.7, 0.28, spot, { depthBias: 1.8 });
      // Right flank (-z) spots: mid-back saddle patch + rear rump patch
      pushBox(faces, matMul(bodyM, matT(0.9, 0.65, -3.16)), 4.1, 3.8, 0.28, spot, { depthBias: 1.8 });
      pushBox(faces, matMul(bodyM, matT(-3.6, -0.35, -3.16)), 2.8, 3.0, 0.28, spot, { depthBias: 1.8 });
      // Dorsal back spots bridging cleanly across the spine
      pushBox(faces, matMul(bodyM, matT(-2.2, 3.26, 0.85)), 4.1, 0.28, 3.6, spot, { depthBias: 1.8 });
      pushBox(faces, matMul(bodyM, matT(1.8, 3.26, -0.95)), 3.5, 0.28, 3.4, spot, { depthBias: 1.8 });
      // Rear rump spot
      pushBox(faces, matMul(bodyM, matT(-5.96, 0.35, 0.7)), 0.28, 3.4, 3.3, spot, { depthBias: 1.8 });
    }
    // Swishing low-poly cow tail!
    const swish = Math.sin(timeSec * 2.1 + phase * 5) * 0.38;
    const tailM = matMul(bodyM, matMul(matT(-6.1, 1.8, 0), matRX(swish)));
    pushBox(faces, matMul(tailM, matT(-0.3, -2.1, 0)), 0.9, 4.2, 0.9, spot);

    // Grazing head lowers gracefully to meadow with slow cud-chewing nod!
    const chew = (graze + look * 0.5) * Math.sin(timeSec * 3.4 + phase * 3) * 0.06;
    const headYaw = look * Math.sin(timeSec * 0.65 + phase * 4) * 0.28;
    const headM = matMul(
      bodyM,
      matMul(matT(6.8 + graze * 1.15, 2.0 - graze * 4.25, 0), matMul(matRY(headYaw), matRZ(-graze * 0.68 + chew)))
    );
    pushBox(faces, headM, 5.2, 5.0, 5.0, isBelted ? spot : base);
    if (!isBelted) {
      // Cute asymmetric forehead/ear patch on spotted cows
      pushBox(faces, matMul(headM, matT(-0.3, 1.4, 1.25)), 2.8, 2.2, 2.65, spot, { depthBias: 1.4 });
    }
    pushBox(faces, matMul(headM, matT(2.9, -0.9, 0)), 2.0, 2.6, 4.4, nosePink);
    for (const side of [-1, 1]) {
      pushExpressiveEye(faces, headM, 0.9, 0.9, 2.55, side, eyeScaleY);
      pushBox(faces, matMul(headM, matT(-0.5, 3.0, side * 1.9)), 1.1, 2.0, 1.1, [224, 206, 168]);
      // Little ears tucked right below the horns
      pushBox(faces, matMul(headM, matT(-0.7, 1.8, side * 3.05)), 1.3, 1.1, 1.4, spot);
    }
    for (const fx of [4.0, -4.0]) {
      for (const fz of [-2.0, 2.0]) {
        const legSwing = stroll * Math.sin(stepT + (fx > 0 ? 0 : Math.PI)) * 0.24;
        const legM = matMul(root, matMul(matT(fx, 3.6, fz), matRZ(legSwing)));
        const legCol = isBelted ? spot : fx > 0 ? base : fz > 0 ? spot : base;
        pushBox(faces, matMul(legM, matT(0, -1.8, 0)), 1.85, 4.6, 1.85, legCol);
      }
    }
  } else if (kind === 'pig_meadow') {
    // Rooting/truffle-sniffing pig: Snout Rooting (52%) -> Standing + Tail Wiggle (30%) -> Trot (18%)
    heightScale = 0.76;
    const pink = [242, 166, 160];
    const snout = [232, 128, 132];
    const forceWalk = roamingState === 'moving' || (roamingState == null && walkCycle > 0);
    const forcePause = roamingState === 'paused';
    const u = ((timeSec + phase * 12.5) % 12.5) / 12.5;
    const rootGround = forceWalk ? 0 : forcePause ? phaseWindow(u, 0.0, 0.64, 0.08) : phaseWindow(u, 0.0, 0.52, 0.075);
    const look = forceWalk ? 0 : forcePause ? phaseWindow(u, 0.64, 1.0, 0.08) : phaseWindow(u, 0.52, 0.82, 0.065);
    const stroll = forceWalk ? 1 : forcePause ? 0 : phaseWindow(u, 0.82, 1.0, 0.05);

    const stepT = forceWalk && walkCycle > 0 ? walkCycle : timeSec * 2.2 + phase * 6;
    const stepBob = stroll * Math.abs(Math.sin(stepT)) * 0.28 + breathe * 0.6;
    const root = matMul(matT(0, stepBob, 0), matRY(-heading));
    const bodyM = matMul(root, matMul(matT(0, 4.8, 0), matRZ(-rootGround * 0.1)));
    pushBox(faces, bodyM, 9.0, 5.2, 5.6, pink);
    // Wiggly little piggy tail!
    const pigTail = Math.sin(timeSec * 5.2 + phase * 4) * 0.42;
    pushBox(faces, matMul(bodyM, matMul(matT(-4.8, 1.2, 0), matRY(pigTail))), 1.3, 1.3, 1.2, snout);

    // Snout-rooting wiggle into the grass!
    const rootYaw = rootGround * Math.sin(timeSec * 5.2 + phase * 5) * 0.22 + look * Math.sin(timeSec * 0.9 + phase * 3) * 0.28;
    const rootBob = rootGround * Math.sin(timeSec * 6.0) * 0.08;
    const headM = matMul(
      bodyM,
      matMul(matT(5.0 + rootGround * 0.7, 1.0 - rootGround * 2.2, 0), matMul(matRY(rootYaw), matRZ(-rootGround * 0.48 + rootBob)))
    );
    pushBox(faces, headM, 4.8, 4.6, 4.8, pink);
    pushBox(faces, matMul(headM, matT(2.8, -0.4, 0)), 1.6, 2.2, 2.6, snout);
    for (const side of [-1, 1]) {
      pushExpressiveEye(faces, headM, 0.9, 0.8, 2.45, side, eyeScaleY);
      const earF = side > 0 ? earTwitch * 0.55 : 0;
      pushBox(faces, matMul(headM, matMul(matT(0.4, 2.5, side * 1.6), matRZ(earF))), 1.5, 1.6, 1.3, snout);
    }
    for (const fx of [2.8, -2.8]) {
      for (const fz of [-1.8, 1.8]) {
        const legSwing = stroll * Math.sin(stepT + (fx > 0 ? 0 : Math.PI)) * 0.32;
        const legM = matMul(root, matMul(matT(fx, 2.2, fz), matRZ(legSwing)));
        pushBox(faces, matMul(legM, matT(0, -0.8, 0)), 1.65, 2.8, 1.65, snout);
      }
    }
  } else if (kind === 'duck_mallard') {
    // Plump Low-Poly 3D River Ducks in 4 natural plumages:
    // 0 = Emerald Mallard Drake, 1 = Full Pure White Pekin, 2 = Full Sleek Black Cayuga, 3 = Warm Tawny Mallard Hen
    heightScale = 0.94;
    const plumage = ((variant % 4) + 4) % 4;
    const isDrake = plumage === 0;
    const isWhite = plumage === 1;
    const isBlack = plumage === 2;
    const bodyCol = isWhite
      ? [248, 246, 240]
      : isBlack
      ? [44, 46, 52]
      : isDrake
      ? [242, 238, 230]
      : [174, 132, 86];
    const wingCol = isWhite
      ? [228, 226, 220]
      : isBlack
      ? [30, 34, 40]
      : isDrake
      ? [124, 114, 108]
      : [124, 88, 56];
    const headCol = isWhite
      ? [250, 248, 242]
      : isBlack
      ? [36, 40, 46]
      : isDrake
      ? [26, 128, 78]
      : [154, 112, 72];
    const tailCol = isWhite
      ? [232, 230, 224]
      : isBlack
      ? [26, 28, 34]
      : isDrake
      ? [58, 62, 66]
      : [112, 80, 50];
    const billCol = isBlack ? [228, 152, 48] : [248, 166, 38];
    const floatY = Math.sin(timeSec * 1.8 + phase * 4) * 0.4;
    const root = matMul(matT(0, floatY, 0), matRY(-heading));
    const bodyM = matMul(root, matT(0, 2.4, 0));
    pushBox(faces, bodyM, 6.8, 3.4, 4.4, bodyCol, { topX: 0.88 });
    pushBox(faces, matMul(bodyM, matT(-0.3, 0.25, 0)), 4.6, 2.5, 4.7, wingCol);
    // Upturned tail feather wedge
    pushBox(faces, matMul(bodyM, matT(-3.4, 1.1, 0)), 2.0, 1.8, 2.2, tailCol);
    const headM = matMul(bodyM, matT(3.1, 2.8, 0));
    pushBox(faces, headM, 3.3, 3.2, 3.1, headCol);
    if (isDrake) pushBox(faces, matMul(bodyM, matT(2.8, 1.25, 0)), 2.5, 0.85, 2.6, creamWhite);
    pushBox(faces, matMul(headM, matT(2.2, -0.3, 0)), 2.1, 1.1, 1.65, billCol, { topX: 0.72 });
    for (const side of [-1, 1]) {
      pushExpressiveEye(faces, headM, 0.6, 0.48, 1.58, side, eyeScaleY);
    }
  } else if (kind === 'duckling') {
    // Adorable golden-yellow Low-Poly 3D baby duckling trailing Mama Duck on the river!
    heightScale = 0.56;
    const fluffCol = [252, 214, 68];
    const wingCol = [234, 186, 44];
    const billCol = [246, 146, 38];
    const floatY = Math.sin(timeSec * 2.8 + phase * 5) * 0.35;
    const root = matMul(matT(0, floatY, 0), matRY(-heading));
    const bodyM = matMul(root, matT(0, 2.0, 0));
    pushBox(faces, bodyM, 5.0, 2.8, 3.5, fluffCol, { topX: 0.88 });
    pushBox(faces, matMul(bodyM, matT(-0.2, 0.1, 0)), 3.2, 1.9, 3.8, wingCol);
    const headM = matMul(bodyM, matT(2.2, 2.1, 0));
    pushBox(faces, headM, 2.7, 2.6, 2.6, fluffCol);
    pushBox(faces, matMul(headM, matT(1.6, -0.25, 0)), 1.5, 0.85, 1.2, billCol);
    for (const side of [-1, 1]) {
      pushExpressiveEye(faces, headM, 0.45, 0.35, 1.32, side, eyeScaleY);
    }
  } else {
    // Hen or Goose: Crisp 2-3 seed pecks (44%) -> Perky Look-Around (36%) -> Gentle Waddle (20%)
    const isGoose = kind === 'goose_white';
    heightScale = isGoose ? (opts.swimming ? 0.96 : 0.66) : 0.52;
    const bodyCol = isGoose
      ? [248, 245, 238]
      : [[228, 142, 72], [246, 238, 224], [128, 78, 48]][variant % 3];
    const beakCol = [242, 152, 42];
    const combCol = [220, 56, 48];
    const forceWalk = roamingState === 'moving' || (roamingState == null && walkCycle > 0);
    const forcePause = roamingState === 'paused';
    const u = ((timeSec + phase * 9.5) % 9.5) / 9.5;
    const peckWin = forceWalk ? 0 : forcePause ? phaseWindow(u, 0.0, 0.58, 0.07) : phaseWindow(u, 0.0, 0.44, 0.06);
    const lookWin = forceWalk ? 0 : forcePause ? phaseWindow(u, 0.58, 1.0, 0.07) : phaseWindow(u, 0.44, 0.8, 0.06);
    const waddle = forceWalk ? 1 : forcePause ? 0 : phaseWindow(u, 0.8, 1.0, 0.05);

    const stepT = forceWalk && walkCycle > 0 ? walkCycle : timeSec * 2.6 + phase * 5;
    const stepBob = waddle * Math.abs(Math.sin(stepT)) * 0.25 + breathe * 0.45;
    const root = matMul(matT(0, stepBob, 0), matRY(-heading));

    // Crisp double-peck dip toward ground!
    const peckTap = Math.pow(Math.max(0, Math.sin(timeSec * 5.2 + phase * 6)), 2.2);
    const peckAmt = peckWin * (0.45 + 0.55 * peckTap);
    const bodyM = matMul(root, matMul(matT(0, 3.4, 0), matRZ(-peckAmt * 0.26)));
    pushBox(faces, bodyM, isGoose ? 6.6 : 5.4, 4.0, 4.0, bodyCol, { topX: 0.88 });

    const headYaw = lookWin * Math.sin(timeSec * 1.4 + phase * 4) * 0.42;
    const headM = matMul(
      bodyM,
      matMul(
        matT(isGoose ? 3.2 + peckAmt * 0.8 : 2.6 + peckAmt * 0.6, (isGoose ? 4.3 : 2.8) - peckAmt * 2.1, 0),
        matMul(matRY(headYaw), matRZ(-peckAmt * 0.72))
      )
    );
    if (isGoose) {
      pushBox(faces, matMul(bodyM, matMul(matT(2.8 + peckAmt * 0.4, 2.2 - peckAmt * 0.7, 0), matRZ(-peckAmt * 0.45))), 1.8, 3.8, 1.8, bodyCol);
    }
    pushBox(faces, headM, 3.4, 3.4, 3.2, bodyCol);
    pushBox(faces, matMul(headM, matT(2.3, -0.2, 0)), 1.9, 1.15, 1.3, beakCol, { topX: 0.6 });
    for (const side of [-1, 1]) {
      pushExpressiveEye(faces, headM, 0.5, 0.5, 1.65, side, eyeScaleY);
    }
    if (!isGoose) pushBox(faces, matMul(headM, matT(0.2, 2.0, 0)), 2.2, 1.25, 0.9, combCol);
    for (const fz of [-1.0, 1.0]) {
      const legSwing = waddle * Math.sin(stepT + (fz > 0 ? 0 : Math.PI)) * 0.4;
      const legM = matMul(root, matMul(matT(0, 1.8, fz), matRZ(legSwing)));
      pushBox(faces, matMul(legM, matT(0, -0.8, 0)), 1.15, 2.0, 1.05, beakCol);
    }
  }

  const u = (scale * heightScale) / 10.2;
  ctx.save();
  ctx.fillStyle = 'rgba(20, 30, 38, 0.28)';
  ctx.beginPath();
  ctx.ellipse(sx + shadowOffX * u, sy + u * 0.3, u * shadowR, u * shadowR * SIN_P * 0.72, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
  // Crisp flat-shaded *Run Bunny Run* planes with lighter refined edge so the bold facets & contrast pop!
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.34 });
}

// =============================================================================
// 4. ALL 12 ARTAZEN FARMERS IN LOW-POLY 3D ARTAZEN EDGED!
// =============================================================================
const FARMER_BY_ID = new Map(ARTAZEN_FARMERS.map((f) => [f.id, f]));

function shadeRgb(rgb, factor) {
  return [
    clampByte(rgb[0] * factor),
    clampByte(rgb[1] * factor),
    clampByte(rgb[2] * factor),
  ];
}

// Smooth RGB hue rotation for Farmer "Harvest Palette" color-shift variants!
function shiftHueRgb(rgb, deg) {
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const r = rgb[0], g = rgb[1], b = rgb[2];
  const m00 = 0.213 + c * 0.787 - s * 0.213;
  const m01 = 0.715 - c * 0.715 - s * 0.715;
  const m02 = 0.072 - c * 0.072 + s * 0.928;
  const m10 = 0.213 - c * 0.213 + s * 0.143;
  const m11 = 0.715 + c * 0.285 + s * 0.140;
  const m12 = 0.072 - c * 0.072 - s * 0.283;
  const m20 = 0.213 - c * 0.213 - s * 0.787;
  const m21 = 0.715 - c * 0.715 + s * 0.715;
  const m22 = 0.072 + c * 0.928 + s * 0.072;
  return [
    clampByte(r * m00 + g * m01 + b * m02),
    clampByte(r * m10 + g * m11 + b * m12),
    clampByte(r * m20 + g * m21 + b * m22),
  ];
}

function buildFarmerHairAndHat(faces, head, spec, t, timeSec, walking, hair, hairLight, hairDark, skin, hat, hatAcc) {
  const hs = spec.hairStyle || '';
  const sway = (idx) =>
    walking
      ? Math.cos(t * 2 - 0.9 + idx * 0.55) * 0.28
      : Math.sin(timeSec * 2.0 + idx * 0.7) * 0.07;

  // Cute sculpted 3D ears tucked cleanly along jawline (z_inner = 4.62 > 4.60 skull -> zero z-fighting!)
  const pushEars = () => {
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(head, matT(0.65, 3.75, side * 4.94)), 1.05, 1.55, 0.64, skin);
    }
  };

  // Sculpted gold eyeglasses frames for farmers with spec.glasses (Corro, Sage)
  if (spec.glasses) {
    const gl = hexToRgb(spec.glasses);
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(head, matT(4.68, 5.85, side * 2.1)), 0.32, 0.32, 2.55, gl, { depthBias: 2.9 });
      pushBox(faces, matMul(head, matT(4.68, 3.75, side * 2.1)), 0.32, 0.32, 2.55, gl, { depthBias: 2.9 });
      pushBox(faces, matMul(head, matT(4.68, 4.8, side * 3.25)), 0.32, 2.25, 0.32, gl, { depthBias: 2.9 });
      pushBox(faces, matMul(head, matT(4.68, 4.8, side * 0.95)), 0.32, 2.25, 0.32, gl, { depthBias: 2.9 });
      pushBox(faces, matMul(head, matT(2.6, 5.4, side * 4.8)), 3.6, 0.28, 0.28, gl, { depthBias: 2.4 });
    }
    pushBox(faces, matMul(head, matT(4.7, 5.05, 0)), 0.32, 0.32, 1.75, gl, { depthBias: 2.9 });
  }

  // --- Signature Sculpted Low-Poly 3D Hair + Side Hair + Hat per Farmer ---
  if (hs === 'long_pink_cap') {
    // June Berry: Long flowing pink hair framing BOTH sides + flowing back waves + bangs + slate cap!
    pushBox(faces, matMul(head, matT(-5.05, 4.5, 0)), 1.6, 7.6, 10.6, hair);
    for (let i = -1; i <= 1; i++) {
      const col = i === 0 ? hair : hairLight;
      pushBox(faces, matMul(head, matT(-5.15, 0.2 + sway(i + 2), i * 3.2)), 1.7, 5.2, 3.5, col, { botX: 0.86, botZ: 0.9 });
    }
    for (const side of [-1, 1]) {
      // Full upper side curtain wrapping from cheek back to back-hair corner (z_inner = 4.65 > 4.60)
      pushBox(faces, matMul(head, matT(-1.1, 5.0, side * 5.2)), 6.8, 6.2, 1.1, hair);
      // Soft cheek-framing front lock
      pushBox(faces, matMul(head, matT(1.85, 2.7 + sway(side + 4) * 0.6, side * 5.1)), 2.2, 4.9, 0.9, hairLight, { botX: 0.82 });
      // Flowing lower pink lock past jawline & shoulder
      pushBox(faces, matMul(head, matT(-2.1, 0.3 + sway(side + 6), side * 5.32)), 4.6, 5.4, 1.3, side > 0 ? hair : hairLight, { botX: 0.85, botZ: 0.86 });
      // Soft pink parted bangs peeking beneath cap
      pushBox(faces, matMul(head, matMul(matT(4.3, 7.35, side * 2.15), matRX(side * 0.14))), 0.95, 1.6, 3.85, hairLight, { depthBias: 1.5 });
    }
    // Slate field cap cleanly capping skull top
    pushBox(faces, matMul(head, matT(-0.25, 9.25, 0)), 9.6, 2.9, 10.0, hat, { topX: 0.86, topZ: 0.86, depthBias: 1.0 });
    pushBox(faces, matMul(head, matT(5.35, 8.05, 0)), 2.9, 0.8, 7.8, hatAcc, { depthBias: 1.1 });
  } else if (hs === 'long_curls_cap' || hs === 'curly_bandana') {
    // Wren and Flora both wear chestnut curls around their faces.
    pushBox(faces, matMul(head, matT(-5.0, 4.7, 0)), 1.5, 7.4, 10.4, hairDark);
    const backCurls = [
      [-5.3, 5.4, -3.2, 2.1, 3.8, 3.2, hair, 0],
      [-5.4, 5.3,  0.0, 2.2, 4.0, 3.6, hairLight, 1],
      [-5.3, 5.4,  3.2, 2.1, 3.8, 3.2, hair, 2],
      [-5.2, 1.6, -3.4, 2.3, 4.2, 3.4, hairLight, 3],
      [-5.5, 1.5,  0.0, 2.3, 4.4, 3.8, hair, 4],
      [-5.2, 1.6,  3.4, 2.3, 4.2, 3.4, hairLight, 5],
    ];
    for (const [cx, cy, cz, cw, ch, cd, col, idx] of backCurls) {
      pushBox(faces, matMul(head, matT(cx, cy + sway(idx), cz)), cw, ch, cd, col, { botX: 0.88, botZ: 0.88 });
    }
    for (const side of [-1, 1]) {
      // Sculpted tiered curly locks tumbling down BOTH sides (z_inner >= 4.65)
      pushBox(faces, matMul(head, matT(-1.2, 5.6, side * 5.25)), 6.6, 4.6, 1.2, hair);
      pushBox(faces, matMul(head, matT(1.5, 3.6 + sway(side + 7) * 0.7, side * 5.22)), 2.6, 3.6, 1.15, hairLight, { botX: 0.86 });
      pushBox(faces, matMul(head, matT(-1.5, 2.4 + sway(side + 9), side * 5.4)), 3.6, 4.0, 1.45, hair, { botX: 0.88, botZ: 0.88 });
      pushBox(faces, matMul(head, matT(-3.1, 0.3 + sway(side + 11), side * 5.35)), 3.2, 3.8, 1.35, hairLight, { botX: 0.84, botZ: 0.86 });
    }
    // Side-swept curly forehead bangs
    pushBox(faces, matMul(head, matMul(matT(4.32, 7.35, -1.6), matRX(-0.18))), 1.05, 1.75, 4.6, hairLight, { depthBias: 1.5 });
    pushBox(faces, matMul(head, matMul(matT(4.32, 7.45, 2.6), matRX(0.16))), 0.95, 1.45, 2.8, hair, { depthBias: 1.5 });
    if (hs === 'curly_bandana') {
      const scarf = matMul(head, matMul(matT(-0.2, 8.85, 0), matRZ(0.11)));
      pushBox(faces, scarf, 9.5, 3.6, 10.2, hat, { topX: 0.8, topZ: 0.84, depthBias: 1.2 });
      for (let i = -2; i <= 2; i++) {
        const leaf = matMul(scarf, matMul(matT(4.75 - Math.abs(i) * 0.35, -0.35, i * 1.75), matRX(i * 0.35)));
        pushBox(faces, leaf, 0.5, 0.85, 0.85, [196, 204, 106], { depthBias: 2.2 });
      }
      for (const side of [-1, 1]) {
        const tail = matMul(scarf, matMul(matT(-6.2, -0.9, side * 1.35), matRY(side * 0.55 + sway(side))));
        pushBox(faces, tail, 3.4, 0.9, 1.65, hat, { botZ: 0.55 });
      }
    } else {
      // Wren's deep teal field cap
      pushBox(faces, matMul(head, matT(-0.25, 9.25, 0)), 9.6, 2.9, 10.0, hat, { topX: 0.86, topZ: 0.86, depthBias: 1.0 });
      pushBox(faces, matMul(head, matT(5.35, 8.05, 0)), 2.9, 0.8, 7.8, hatAcc, { depthBias: 1.1 });
    }
  } else if (hs === 'newsboy_curls') {
    // Milo Meadows: Fluffy ginger curls framing BOTH temples & back + peeking ears + cream newsboy cap!
    pushEars();
    pushBox(faces, matMul(head, matT(-5.0, 4.8, 0)), 1.5, 7.0, 10.2, hair);
    for (let i = -1; i <= 1; i++) {
      pushBox(faces, matMul(head, matT(-5.25, 2.8 + sway(i + 2) * 0.7, i * 3.1)), 1.9, 3.6, 3.2, i === 0 ? hairLight : hair, { botX: 0.88, botZ: 0.88 });
    }
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(head, matT(-0.7, 6.4, side * 5.2)), 7.2, 3.2, 1.1, hair);
      pushBox(faces, matMul(head, matT(1.85, 5.1, side * 5.12)), 2.0, 2.2, 0.95, hairLight);
      pushBox(faces, matMul(head, matT(-2.5, 3.6 + sway(side + 5) * 0.6, side * 5.28)), 3.8, 3.8, 1.25, hairLight, { botX: 0.88 });
      pushBox(faces, matMul(head, matT(4.32, 7.25, side * 2.0)), 1.05, 1.55, 3.3, side < 0 ? hairLight : hair, { depthBias: 1.5 });
    }
    // Plump cream newsboy cap + top button + short visor
    pushBox(faces, matMul(head, matT(-0.3, 9.45, 0)), 10.2, 3.0, 10.6, hat, { topX: 0.92, topZ: 0.92, botX: 0.92, botZ: 0.92, depthBias: 1.0 });
    pushBox(faces, matMul(head, matT(-0.3, 11.1, 0)), 1.2, 0.7, 1.2, hatAcc, { depthBias: 1.2 });
    pushBox(faces, matMul(head, matT(5.1, 8.0, 0)), 2.6, 0.8, 7.6, hatAcc, { depthBias: 1.1 });
  } else if (hs === 'flatcap_curls') {
    // Corro Creamer: Dark espresso curls hugging BOTH sides & nape + peeking ears + ochre flatcap + gold glasses!
    pushEars();
    pushBox(faces, matMul(head, matT(-5.0, 4.8, 0)), 1.5, 7.0, 10.2, hair);
    for (let i = -1; i <= 1; i++) {
      pushBox(faces, matMul(head, matT(-5.2, 2.7 + sway(i + 2) * 0.5, i * 3.1)), 1.8, 3.4, 3.1, i === 0 ? hairLight : hairDark);
    }
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(head, matT(-0.8, 6.3, side * 5.18)), 7.0, 3.2, 1.05, hair);
      pushBox(faces, matMul(head, matT(1.9, 4.6, side * 5.06)), 1.7, 2.6, 0.82, hairDark);
      pushBox(faces, matMul(head, matT(-2.4, 3.7, side * 5.24)), 3.6, 3.5, 1.18, hairLight);
      pushBox(faces, matMul(head, matT(4.3, 7.35, side * 2.1)), 0.95, 1.35, 3.2, hairLight, { depthBias: 1.5 });
    }
    // Sleek golden ochre flatcap angled gently forward
    const capM = matMul(head, matMul(matT(0.15, 9.2, 0), matRZ(-0.08)));
    pushBox(faces, capM, 10.0, 2.4, 10.2, hat, { topX: 0.9, topZ: 0.88, depthBias: 1.0 });
    pushBox(faces, matMul(capM, matT(5.0, -0.9, 0)), 2.6, 0.75, 7.6, hatAcc, { depthBias: 1.1 });
  } else if (hs === 'sunhat_veil_curls') {
    // Sunny Vale: Rich espresso & ivory-streaked cascading curls on BOTH sides & back + wide straw sunhat + ribbon!
    pushBox(faces, matMul(head, matT(-5.05, 4.9, 0)), 1.6, 7.9, 10.4, hair);
    for (let i = -1; i <= 1; i++) {
      pushBox(faces, matMul(head, matT(-5.35, 1.8 + sway(i + 3), i * 3.2)), 2.2, 4.4, 3.4, i === 0 ? hairLight : hair, { botX: 0.88, botZ: 0.88 });
    }
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(head, matT(-1.1, 5.75, side * 5.25)), 6.6, 5.5, 1.2, hair);
      pushBox(faces, matMul(head, matT(1.55, 3.6 + sway(side + 4) * 0.6, side * 5.22)), 2.4, 4.0, 1.12, side < 0 ? hairLight : hair, { botX: 0.86 });
      pushBox(faces, matMul(head, matT(-1.7, 2.0 + sway(side + 7), side * 5.38)), 4.2, 4.4, 1.4, side > 0 ? hairLight : hair, { botX: 0.88, botZ: 0.88 });
      pushBox(faces, matMul(head, matT(4.3, 7.35, side * 2.15)), 0.95, 1.55, 3.6, side < 0 ? hairLight : hair, { depthBias: 1.5 });
    }
    // Wide straw sunhat + cream ribbon band + fluttering veil ribbon at back
    pushBox(faces, matMul(head, matT(0, 8.65, 0)), 13.8, 1.1, 14.0, hat, { depthBias: 1.0 });
    pushBox(faces, matMul(head, matT(0, 10.45, 0)), 8.6, 2.8, 8.8, hat, { topX: 0.84, topZ: 0.84, depthBias: 1.1 });
    pushBox(faces, matMul(head, matT(0, 9.35, 0)), 8.9, 0.85, 9.1, hatAcc, { depthBias: 1.2 });
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(head, matMul(matT(-5.3, 7.9, side * 1.4), matRZ(0.35 + sway(side) * 0.25))), 3.0, 0.7, 1.35, hatAcc);
    }
  } else if (hs === 'silver_bob_sunhat') {
    // Bea Honeywell: Sculpted silvery-white wavy bob curving cleanly down BOTH cheeks & back + honey-gold sunhat!
    pushBox(faces, matMul(head, matT(-5.0, 4.9, 0)), 1.55, 7.6, 10.4, hair, { botZ: 1.04 });
    pushBox(faces, matMul(head, matT(-5.1, 1.7, 0)), 1.7, 2.5, 10.6, hairLight, { botX: 0.86, botZ: 0.96 });
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(head, matT(-0.9, 5.05, side * 5.22)), 7.2, 7.1, 1.15, hair, { botZ: 1.08 });
      pushBox(faces, matMul(head, matT(1.9, 3.0, side * 5.14)), 2.2, 4.2, 0.98, hairLight, { botX: 0.84 });
      pushBox(faces, matMul(head, matMul(matT(4.3, 7.35, side * 2.15), matRX(side * 0.14))), 0.95, 1.55, 3.6, hairLight, { depthBias: 1.5 });
    }
    // Honey-gold wide sunhat + cream ribbon
    pushBox(faces, matMul(head, matT(0, 8.65, 0)), 13.8, 1.1, 14.0, hat, { depthBias: 1.0 });
    pushBox(faces, matMul(head, matT(0, 10.45, 0)), 8.6, 2.8, 8.8, hat, { topX: 0.84, topZ: 0.84, depthBias: 1.1 });
    pushBox(faces, matMul(head, matT(0, 9.35, 0)), 8.9, 0.85, 9.1, hatAcc, { depthBias: 1.2 });
  } else if (hs === 'curly_undercut') {
    // Rowan Appleby: NO HAT! Fluffy sculpted dark-brown curly crown + tapered undercut sides & sideburns + peeking ears!
    pushEars();
    pushBox(faces, matMul(head, matT(-4.9, 5.2, 0)), 1.3, 6.4, 9.8, hairDark);
    pushBox(faces, matMul(head, matT(-0.2, 9.4, 0)), 9.2, 2.6, 9.8, hair, { topX: 0.9, topZ: 0.92, depthBias: 1.0 });
    const crownCurls = [
      [ 1.8, 10.7, -2.0, 3.4, 2.0, 3.4, hairLight],
      [ 2.1, 10.9,  1.6, 3.6, 2.2, 3.6, hair],
      [-1.4, 10.8, -2.2, 3.6, 2.1, 3.5, hair],
      [-1.2, 10.9,  1.8, 3.8, 2.2, 3.6, hairLight],
      [-3.8,  9.2,  0.0, 3.0, 2.6, 7.6, hair],
    ];
    for (const [cx, cy, cz, cw, ch, cd, col] of crownCurls) {
      pushBox(faces, matMul(head, matT(cx, cy, cz)), cw, ch, cd, col, { topX: 0.86, topZ: 0.86, depthBias: 1.1 });
    }
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(head, matT(-0.8, 6.4, side * 5.08)), 7.2, 3.8, 0.86, hairDark);
      pushBox(faces, matMul(head, matT(1.9, 4.3, side * 5.0)), 1.6, 2.6, 0.72, hair);
      pushBox(faces, matMul(head, matT(0.4, 8.3, side * 5.22)), 6.2, 2.1, 1.12, side > 0 ? hairLight : hair);
    }
    pushBox(faces, matMul(head, matT(4.35, 8.05, -2.1)), 1.15, 1.75, 3.2, hairLight, { depthBias: 1.5 });
    pushBox(faces, matMul(head, matT(4.42, 8.2, 0.6)), 1.25, 1.9, 3.0, hair, { depthBias: 1.5 });
    pushBox(faces, matMul(head, matT(4.35, 7.95, 2.9)), 1.1, 1.6, 2.4, hairLight, { depthBias: 1.5 });
  } else if (hs === 'salt_pepper_locs') {
    // Sage Bell: NO HAT! Iconic cascading salt-and-pepper locs framing BOTH sides & back + purple headband + gold glasses!
    pushBox(faces, matMul(head, matT(-0.2, 9.3, 0)), 9.2, 2.4, 9.8, hair, { topX: 0.88, topZ: 0.9, depthBias: 1.0 });
    pushBox(faces, matMul(head, matMul(matT(1.1, 9.0, 0), matRZ(0.18))), 2.2, 2.3, 10.6, hatAcc, { depthBias: 1.3 });
    for (let i = -2; i <= 2; i++) {
      const col = Math.abs(i) % 2 === 1 ? hairLight : hair;
      pushBox(faces, matMul(head, matT(-5.15, 4.8, i * 2.05)), 1.7, 7.2, 1.85, col);
      pushBox(faces, matMul(head, matT(-5.25, 0.1 + sway(i + 3), i * 2.05)), 1.8, 4.8, 1.75, i === 0 ? hairLight : col, { botX: 0.84, botZ: 0.84 });
    }
    const sideXs = [1.8, -0.6, -3.0];
    for (const side of [-1, 1]) {
      for (let li = 0; li < sideXs.length; li++) {
        const col = (li + (side > 0 ? 1 : 0)) % 2 === 0 ? hair : hairLight;
        const sw = sway(li * 2 + (side > 0 ? 1 : 0));
        pushBox(faces, matMul(head, matT(sideXs[li], 5.1, side * 5.25)), 2.0, 6.2, 1.2, col);
        pushBox(faces, matMul(head, matT(sideXs[li] - 0.15, 0.5 + sw, side * 5.3)), 1.9, 4.5, 1.2, li === 0 ? hairLight : col, { botX: 0.84, botZ: 0.84 });
      }
      pushBox(faces, matMul(head, matT(4.3, 7.65, side * 2.5)), 0.9, 1.5, 2.8, side < 0 ? hairLight : hair, { depthBias: 1.5 });
    }
  } else if (hs === 'pixie_white_streak') {
    // Tess Maker: NO HAT! Sleek jet-black pixie hugging crown, BOTH sides & nape + iconic ivory-white side-swept streak!
    pushEars();
    pushBox(faces, matMul(head, matT(-0.2, 9.3, 0)), 9.2, 2.4, 9.8, hair, { topX: 0.88, topZ: 0.9, depthBias: 1.0 });
    pushBox(faces, matMul(head, matT(-4.95, 5.2, 0)), 1.45, 6.8, 10.0, hair);
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(head, matT(-0.8, 6.0, side * 5.15)), 7.2, 4.8, 1.0, hair);
      pushBox(faces, matMul(head, matT(-2.5, 3.0, side * 5.12)), 3.2, 3.2, 0.95, hair);
      pushBox(faces, matMul(head, matT(1.85, 5.1, side * 5.06)), 1.8, 2.2, 0.82, hair);
    }
    // Iconic crisp ivory-white streak sweeping seamlessly from forehead back along left temple (-Z)!
    pushBox(faces, matMul(head, matMul(matT(4.34, 7.75, -1.95), matRX(-0.2))), 1.0, 1.75, 4.0, hairLight, { depthBias: 1.6 });
    pushBox(faces, matMul(head, matMul(matT(4.3, 7.85, 2.3), matRX(0.18))), 0.95, 1.55, 3.6, hair, { depthBias: 1.5 });
    pushBox(faces, matMul(head, matT(1.9, 8.35, -5.18)), 3.6, 1.55, 0.88, hairLight, { depthBias: 1.2 });
    pushBox(faces, matMul(head, matT(2.15, 6.2, -5.14)), 2.0, 2.5, 0.86, hairLight, { depthBias: 1.2 });
  } else if (hs === 'high_bun_ribbon') {
    // Clover Reed: NO HAT! Smooth auburn hair wrapping crown & BOTH sides + cheek tendrils + high bun + mint-teal ribbon bow!
    pushEars();
    pushBox(faces, matMul(head, matT(-0.2, 9.25, 0)), 9.2, 2.3, 9.8, hair, { topX: 0.88, topZ: 0.9, depthBias: 1.0 });
    pushBox(faces, matMul(head, matT(-4.95, 5.2, 0)), 1.45, 6.8, 10.0, hair);
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(head, matT(-0.9, 5.9, side * 5.15)), 7.0, 4.8, 1.0, hair);
      pushBox(faces, matMul(head, matT(-2.4, 3.0, side * 5.12)), 3.2, 3.0, 0.95, hairDark);
      pushBox(faces, matMul(head, matT(2.0, 3.5 + sway(side + 3) * 0.5, side * 5.08)), 1.55, 4.2, 0.86, hairLight, { botX: 0.8 });
      pushBox(faces, matMul(head, matMul(matT(4.3, 7.7, side * 2.15), matRX(side * 0.16))), 0.95, 1.65, 3.8, hairLight, { depthBias: 1.5 });
    }
    // Plump sculpted high top bun + prominent mint-teal ribbon wrap & cute twin bow loops!
    pushBox(faces, matMul(head, matT(-1.3, 11.85, 0)), 4.9, 3.5, 5.1, hair, { topX: 0.84, topZ: 0.84, botX: 0.86, botZ: 0.86, depthBias: 1.1 });
    pushBox(faces, matMul(head, matT(-1.1, 13.1, 0)), 3.4, 1.2, 3.6, hairLight, { topX: 0.8, topZ: 0.8, depthBias: 1.2 });
    pushBox(faces, matMul(head, matT(-1.3, 10.6, 0)), 5.35, 1.15, 5.55, hat, { depthBias: 1.3 });
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(head, matMul(matT(1.3, 10.95, side * 1.55), matRY(side * 0.32))), 1.35, 1.55, 2.4, hat, { depthBias: 1.5 });
      pushBox(faces, matMul(head, matMul(matT(-3.9, 9.7, side * 1.15), matRZ(0.38 + sway(side) * 0.2))), 2.8, 0.75, 1.15, hatAcc, { depthBias: 1.2 });
    }
  } else if (hs === 'twin_braids') {
    // Poppy Lane: NO HAT! Warm copper-ginger parted hair on BOTH sides + iconic segmented twin braids + red ribbons!
    const ribbon = hexToRgb(spec.neckerchief || '#ae3422');
    pushBox(faces, matMul(head, matT(-0.2, 9.25, 0)), 9.2, 2.3, 9.8, hair, { topX: 0.88, topZ: 0.9, depthBias: 1.0 });
    pushBox(faces, matMul(head, matT(-0.2, 10.4, 0)), 8.2, 0.7, 1.4, hairLight, { depthBias: 1.1 });
    pushBox(faces, matMul(head, matT(-4.95, 5.1, 0)), 1.45, 7.0, 10.0, hair);
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(head, matT(-0.9, 5.8, side * 5.18)), 7.0, 5.2, 1.05, hair);
      pushBox(faces, matMul(head, matMul(matT(4.3, 7.65, side * 2.15), matRX(side * 0.16))), 0.95, 1.65, 3.8, hairLight, { depthBias: 1.5 });
      const bSwing = walking ? Math.cos(t + side * 0.6) * 0.16 : Math.sin(timeSec * 2.0 + side) * 0.04;
      const braidPivot = matMul(head, matMul(matT(-1.0, 3.6, side * 5.35), matRZ(bSwing)));
      pushBox(faces, matMul(braidPivot, matT(0, -0.7, 0)), 2.2, 2.2, 1.65, hairLight, { botX: 0.86, botZ: 0.88 });
      pushBox(faces, matMul(braidPivot, matT(0.1, -2.7, 0)), 2.05, 2.2, 1.55, hair, { botX: 0.86, botZ: 0.88 });
      pushBox(faces, matMul(braidPivot, matT(0.2, -4.6, 0)), 1.9, 2.1, 1.45, hairLight, { botX: 0.84, botZ: 0.86 });
      pushBox(faces, matMul(braidPivot, matT(0.25, -5.8, 0)), 1.55, 0.85, 1.75, ribbon);
      pushBox(faces, matMul(braidPivot, matT(0.3, -6.9, 0)), 1.4, 1.6, 1.25, hair, { botX: 0.55, botZ: 0.55 });
    }
  } else {
    // Fallback for any custom farmer: tidy side hair + back hair + classic farm hat
    pushEars();
    pushBox(faces, matMul(head, matT(-5.0, 4.6, 0)), 1.5, 7.2, 10.0, hair);
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(head, matT(-1.0, 5.4, side * 5.15)), 6.6, 5.0, 1.0, hair);
    }
    pushBox(faces, matMul(head, matT(-0.2, 9.1, 0)), 9.4, 3.0, 9.8, hat, { topX: 0.8, topZ: 0.82, depthBias: 1.0 });
    pushBox(faces, matMul(head, matT(0, 7.8, 0)), 9.7, 1.0, 10.0, hatAcc, { depthBias: 1.1 });
  }
}

const RAIN_PONCHO_SWATCHES = [
  { main: [238, 192, 48], trim: [198, 134, 24], boot: [228, 178, 38] }, // classic sunshine yellow slicker
  { main: [62, 148, 156], trim: [36, 102, 112], boot: [52, 132, 140] }, // coastal teal slicker
  { main: [210, 78, 66], trim: [154, 46, 38], boot: [194, 64, 54] },    // berry red slicker
  { main: [94, 148, 86], trim: [58, 102, 54], boot: [78, 128, 72] },    // fern sage slicker
  { main: [82, 132, 188], trim: [48, 88, 138], boot: [68, 116, 170] },  // raindrop blue slicker
];

function getRainPonchoSwatch(farmerObj) {
  const idx = ARTAZEN_FARMERS.findIndex((f) => f.id === farmerObj?.assetId);
  if (idx >= 0) return RAIN_PONCHO_SWATCHES[idx % RAIN_PONCHO_SWATCHES.length];
  const key = String(farmerObj?.assetId || farmerObj?.id || 'farmer');
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return RAIN_PONCHO_SWATCHES[h % RAIN_PONCHO_SWATCHES.length];
}

function buildLowPolyRainHat(faces, head, rainMain, rainTrim) {
  // Classic cozy sou'wester wide-brimmed 3D rain hat (sits cleanly above eyes & rosy cheeks!)
  const hatBase = matMul(head, matMul(matT(-0.35, 8.75, 0), matRZ(0.09)));
  pushBox(faces, hatBase, 14.4, 1.25, 14.6, rainMain, { topX: 0.90, topZ: 0.90, depthBias: 1.1 });
  pushBox(faces, matMul(hatBase, matT(0.15, 0.95, 0)), 9.5, 1.0, 9.9, rainTrim, { depthBias: 1.2 });
  pushBox(faces, matMul(hatBase, matT(0.15, 2.75, 0)), 9.1, 3.0, 9.5, rainMain, {
    topX: 0.72,
    topZ: 0.74,
    depthBias: 1.15,
  });
}

// Both friends follow the same clock. The initiator offers the pie, but takes
// the other farmer's load when helping with chores.
function friendshipBeat(st) {
  const snack = st.socialKind === 'snack_share';
  if (!snack && st.socialKind !== 'chore_help') return null;
  const p = unit(st.socialProgress ?? 0.5);
  const lead = Boolean(st.socialLead);
  const giving = lead === snack;
  const reach = phaseWindow(p, giving ? 0.08 : 0.22, giving ? 0.72 : 0.84, 0.19);
  const bend = snack ? 0 : giving ? phaseWindow(p, 0, 0.38, 0.15) : phaseWindow(p, 0.58, 0.96, 0.15);
  const bite = snack && !giving ? phaseWindow(p, 0.61, 0.96, 0.13) : 0;
  const nod = lead ? phaseWindow(p, 0.69, 0.86, 0.08) : phaseWindow(p, 0.81, 0.98, 0.08);
  const hand = snack
    ? (0.22 + reach * 1.45) * (1 - bite) + bite * 2.18
    : 0.26 + 1.12 * reach + 0.3 * bend;
  const support = snack ? 0.14 + 0.48 * nod : hand;
  const inward = (snack ? 0.32 : 0.46) * reach + 0.56 * bite;
  return { p, snack, giving, reach, bend, bite, nod, hand, support, inward };
}

function pushFriendProp(faces, arm, beat, st, pal, unitsPerMeter) {
  const { p, snack, giving } = beat;
  if (giving !== (p < 0.5)) return; // Exactly one prop, even on the exchange frame.
  const size = phaseWindow(p, 0, snack ? 0.84 : 1, 0.08);
  if (size < 0.02) return;
  let [x, y, z] = xfPt(arm, [0, -7, 0]);
  y += 0.95;
  const pass = phaseWindow(p, 0.37, 0.63, 0.13);
  if (pass && st.pos && st.socialPartnerPos) {
    // Meet at the same projected midpoint, even with different local pitches
    // for the world and the farmers or a slightly different character height.
    const [dx, dy] = worldToCameraSpace([
      st.socialPartnerPos[0] - st.pos[0], st.socialPartnerPos[1] - st.pos[1],
      (st.socialPartnerPos[2] || 0) - (st.pos[2] || 0),
    ]);
    x += (dx * unitsPerMeter / 2 - x) * pass;
    y += ((snack ? 0.92 : 0.74) * unitsPerMeter - y) * pass;
    z += (dy * unitsPerMeter / (2 * SIN_P) - z) * pass;
  }
  const m = matMul(matT(x, y, z), matMul(matRY(0.35), matS(size, size, size)));
  if (snack) {
    // A little golden hand pie with a berry filling.
    pushBox(faces, m, 3.9, 1.55, 3.1, hexToRgb(pal.crops.pumpkin[2]), { botX: 0.8, botZ: 0.8 });
    pushBox(faces, matMul(m, matT(0, 0.86, 0)), 3.45, 0.55, 2.7, hexToRgb(pal.crops.poppy[1]));
    pushBox(faces, matMul(m, matT(0, 1.26, 0)), 2.85, 0.6, 2.4, [255, 218, 142]);
  } else {
    // The two hands cradle a sheaf of wheat bound with twine.
    const hay = pal.crops.hay;
    pushBox(faces, m, 5.6, 3.3, 4.3, hexToRgb(hay[2]), { topX: 0.96, topZ: 0.88 });
    pushBox(faces, matMul(m, matT(0, 0.1, 0)), 1.05, 3.55, 4.45, hexToRgb(hay[0]));
    pushBox(faces, matMul(m, matT(-1.55, 1.82, 0)), 1.95, 0.55, 3.5, hexToRgb(hay[3]));
  }
}

function pushCarriedBasket(faces, m, kind, pal) {
  const [body, accent, third] = (harvestColors(pal, kind) || pal.apples).map(hexToRgb);
  const block = (x, y, z, w, h, d, color, opts) =>
    pushBox(faces, matMul(m, matT(x, y, z)), w, h, d, color, opts);
  block(0, -0.5, 0, 0.7, 1.3, 3.0, [148, 102, 54]);
  block(0, -2.4, 0, 3.3, 2.5, 3.7, [182, 130, 70], { botX: 0.82, botZ: 0.84 });
  block(0, -1.33, 0, 3.55, 0.46, 3.95, [208, 154, 84]);
  if (kind === 'wine' || kind === 'cider') {
    for (const side of [-1, 1]) {
      block(-side * 0.25, -0.5, side * 0.78, 1.35, 2.5, 1.35, kind === 'wine' && side > 0 ? [62, 74, 46] : body);
      block(-side * 0.25, 1.0, side * 0.78, 0.72, 1.15, 0.72, accent);
    }
  } else if (kind === 'honey' || kind === 'sunleaf' || kind === 'flour' || kind === 'milk') {
    // Cream jar caps, the cinch on flour sacks and the lids on tin churns.
    const h = kind === 'milk' ? 2.1 : kind === 'flour' ? 2 : 1.7;
    for (const side of [-1, 1]) {
      block(-side * 0.25, -0.7, side * 0.75, 1.55, h, 1.55, body);
      block(-side * 0.25, h / 2 - 0.5, side * 0.75, 1.26, 0.45, 1.26, accent);
    }
  } else if (kind === 'fish') {
    pushBox(faces, matMul(m, matMul(matT(0.4, -0.6, -0.8), matRZ(0.42))), 2.8, 1.3, 1.2, body);
    pushBox(faces, matMul(m, matMul(matT(-0.3, -0.5, 0.8), matRZ(-0.38))), 2.6, 1.2, 1.2, accent);
  } else if (kind === 'eggs') {
    block(0, -1.25, 0, 2.9, 0.75, 3.2, hexToRgb(pal.crops.hay[2]));
    block(0.45, -0.5, -0.75, 1.25, 1.45, 1.25, body);
    block(-0.45, -0.5, 0.75, 1.25, 1.45, 1.25, accent);
    block(0, -0.25, 0, 1.2, 1.4, 1.2, [246, 232, 204]);
  } else if (kind === 'hay') {
    block(0, -0.75, 0, 2.9, 1.9, 3.2, body);
    for (const z of [-0.65, 0.65]) block(0, -0.75, z, 3.05, 1.95, 0.35, accent);
  } else if (kind === 'wool') {
    block(0.35, -0.7, -0.7, 1.55, 1.55, 1.55, body);
    block(-0.35, -0.7, 0.7, 1.55, 1.55, 1.55, accent);
    block(0, -0.35, 0, 1.35, 1.35, 1.35, [238, 228, 214]);
  } else if (kind === 'sweater') {
    block(0, -1, 0, 2.8, 1.1, 2.4, body);
    block(0, -0.15, 0, 2.6, 0.85, 2.2, accent);
    for (const x of [-0.85, 0.85]) block(x, 0.15, 0, 0.7, 0.55, 1.8, body);
  } else if (kind === 'mushrooms') {
    for (const side of [-1, 1]) {
      block(0, -0.68, side * 0.85, 0.9, 1.55, 0.9, [246, 228, 198]);
      block(0, 0.18, side * 0.85, 1.95, 0.96, 1.75, side > 0 ? body : accent, { topX: 0.7, topZ: 0.7 });
    }
  } else {
    block(0.5, -0.8, -0.8, 1.55, 1.55, 1.55, body);
    block(-0.4, -0.7, 0.7, 1.55, 1.55, 1.55, accent);
    block(0, -0.15, 0, 1.45, 1.45, 1.45, third || body);
    if (kind === 'pumpkins' || kind === 'grapes') block(0, 0.75, 0, 0.8, 0.65, 0.7, hexToRgb(pal.crops.carrotLeaf[1]));
  }
}

export function drawLowPolyFarmer(ctx, sx, sy, scale, pal, farmerObj, st, opts = {}) {
  const { lighting = 'day', timeSec = 0, variant = 0, forceLantern = false, season = 'summer', weather = 'clear' } = opts;
  const friend = friendshipBeat(st);
  const partnerHeading = friend && st.pos && st.socialPartnerPos
    ? Math.atan2(st.socialPartnerPos[1] - st.pos[1], st.socialPartnerPos[0] - st.pos[0]) + CAMERA_TURN
    : null;
  const headingRad =
    st.screenHeading ?? partnerHeading ??
    (((st.backView ? 180 : (st.profileAmt ?? 0.5) > 0.42 ? (st.facing >= 0 ? 270 : 90) : 0) + 90) *
      Math.PI) /
      180;

  const isFlora = farmerObj.assetId === 'farmer_flora_green';
  const outing = st.outing;
  const visit = outing?.phase === 'visiting' ? outing : null;
  const activity = visit?.activity || '';
  const trail = outing && !['porch', 'square', 'bench'].includes(outing.siteId);
  const forage = /picking|gathering|hunting|forag/i.test(activity);
  const birding = /birdwatch|hiking|lookout|tracking/i.test(activity);
  const picnic = /picnic|pastries/i.test(activity);
  const angling = visit && st.state === 'fishing';
  const picking = st.state === 'harvesting';
  const harvesting = picking || forage || st.state === 'barn_chores' || st.state === 'feeding_chickens' ||
    st.state === 'tending_animals' || st.state === 'making_wine' || st.state === 'ice_drilling' ||
    st.state === 'checking_wheel';
  const stocking = st.workPhase === 'stocking' || st.workPhase === 'stocking_fish' || st.state === 'stocking';
  const handingOff = !friend && stocking && (st.handingOff ?? st.state === 'stocking');
  const handoffReach = handingOff ? unit(st.handoffReach ?? 0.85) : 0;
  const carrying = !friend && !!st.carryingGood && !st.handoffComplete;
  const handsBusy = friend || harvesting || stocking || carrying || outing;
  const role = st.carryingGood || st.harvestKind || st.standGoodRole;
  const roleKind = role === 'livestock' ? 'milk' : role === 'craft' ? 'sweater'
    : role !== 'primary' && role !== 'bonus' ? role : null;
  const crateKind = st.crateKind || roleKind || farmerObj.crateKind || (role === 'bonus' ? 'flowers' : 'apples');
  const nearHand = Math.cos(headingRad) < 0 ? -1 : 1;
  const skating = st.state === 'skating';
  const stargazeRecline = Boolean(st.stargazeRecline);
  const lawnChairSit = st.state === 'lovers_stargaze' && !stargazeRecline;
  const benchSittingTop =
    st.state === 'bench_relaxing' ||
    st.state === 'bench_reading' ||
    st.state === 'bench_date' ||
    st.state === 'lovers_picnic' ||
    lawnChairSit ||
    stargazeRecline;
  const pettingPetTop = st.state === 'petting_pet';
  const wearsScarf = skating || season === 'winter' || weather === 'blizzard';
  const wearsRainGear = weather === 'rain' || weather === 'storm';

  const drawPartyHatAndBouquetOverlay = (uScale) => {
    if (!st.wearingPartyHat && !st.carryingBouquet) return;
    const facing = st.facing ?? 1;
    const ink = pal?.ink || '#1d2b20';
    const sitDrop = stargazeRecline ? uScale * 11.5 : benchSittingTop ? uScale * 4.2 : 0;
    ctx.save();
    ctx.globalAlpha *= st.opacity ?? 1;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (st.wearingPartyHat) {
      // Crisp festive striped low-poly birthday party cone + golden pom-pom right atop the head!
      const hx = sx;
      const hy = sy - uScale * 25.5 + sitDrop;
      ctx.fillStyle = '#e64272';
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.9, uScale * 0.52);
      ctx.beginPath();
      ctx.moveTo(hx - uScale * 3.1, hy);
      ctx.lineTo(hx + uScale * 0.25, hy - uScale * 6.8);
      ctx.lineTo(hx + uScale * 3.1, hy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Diagonal golden ribbon stripe across cone
      ctx.strokeStyle = '#ffd452';
      ctx.lineWidth = Math.max(1.0, uScale * 0.9);
      ctx.beginPath();
      ctx.moveTo(hx - uScale * 1.9, hy - uScale * 1.7);
      ctx.lineTo(hx + uScale * 1.6, hy - uScale * 3.1);
      ctx.stroke();
      // Fluffy golden pom-pom on top
      ctx.fillStyle = '#ffe066';
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.7, uScale * 0.42);
      ctx.beginPath();
      ctx.arc(hx + uScale * 0.25, hy - uScale * 7.2, uScale * 1.25, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
    if (st.carryingBouquet) {
      // Vibrant hand-held wildflower bouquet wrapped in kraft paper!
      const bx = sx + facing * uScale * 5.2;
      const by = sy - uScale * 12.6 + sitDrop;
      ctx.fillStyle = '#d9b282';
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.75, uScale * 0.42);
      ctx.beginPath();
      ctx.moveTo(bx - uScale * 1.2, by + uScale * 2.2);
      ctx.lineTo(bx - uScale * 2.3, by - uScale * 1.1);
      ctx.lineTo(bx + uScale * 2.3, by - uScale * 1.1);
      ctx.lineTo(bx + uScale * 1.2, by + uScale * 2.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Wildflower blossoms (rose, buttercup, cornflower, lavender)
      const blooms = [
        [-1.3, -1.9, '#ff5f87'],
        [1.3, -1.8, '#ffd447'],
        [0.0, -2.8, '#ff8fb3'],
        [-0.4, -1.3, '#6cc4ff'],
        [0.8, -1.1, '#c78bff'],
      ];
      for (const [ox, oy, col] of blooms) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(bx + ox * uScale, by + oy * uScale, uScale * 1.05, 0, TAU);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  // Flora's hero rig has a fixed herb basket. Use the shared articulated hands
  // when the job or exchange needs another prop, including the empty return.
  if (isFlora && !wearsRainGear && !handsBusy && !st.workPhase) {
    const uFlora = (scale * 1.56) / 30.0;
    if (skating) {
      // Glinting steel skate blades + icy spray sparkles when ice skating!
      ctx.save();
      const facing = st.facing ?? 1;
      for (let k = 0; k < 3; k++) {
        const p = ((timeSec * 2.1 + k * 0.33) % 1);
        ctx.fillStyle = `rgba(240, 250, 255, ${(1 - p) * 0.85})`;
        ctx.fillRect(
          sx - facing * (uFlora * (5 + p * 10)),
          sy - uFlora * (1 + Math.sin(p * Math.PI) * 3.5),
          uFlora * 1.5,
          uFlora * 1.5
        );
      }
      ctx.strokeStyle = '#e8f5ff';
      ctx.lineWidth = Math.max(1.2, uFlora * 1.1);
      ctx.beginPath();
      ctx.moveTo(sx - uFlora * 4.2, sy + uFlora * 0.4);
      ctx.lineTo(sx + uFlora * 4.2, sy + uFlora * 0.4);
      ctx.stroke();
      ctx.restore();
    }
    const floraMovingState =
      st.state === 'walking' ||
      st.state === 'entering' ||
      st.state === 'exiting' ||
      st.state === 'entering_barn' ||
      st.state === 'exiting_barn' ||
      st.state === 'entering_mill' ||
      st.state === 'exiting_mill' ||
      st.state === 'fleeing_burglar' ||
      skating ||
      ((st.strideAmp || 0) >= 0.18 && !benchSittingTop && !pettingPetTop && st.state !== 'dancing' && st.state !== 'kissing');
    const floraRes = drawFloraLowPoly3D(ctx, sx, sy - (skating ? uFlora * 1.1 : 0), scale, pal, {
      headingRad,
      lighting,
      walking: floraMovingState,
      walkCycle: st.walkCycle,
      timeSec,
      opacity: st.opacity,
      bouncy: st.state === 'fleeing_burglar',
      edged: true,
      heightFactor: 1.56,
      variant,
      forceLantern,
      wearsScarf,
      sitting: benchSittingTop && !stargazeRecline,
      reclining: stargazeRecline,
      benchBackFacing: Boolean(opts.benchBackFacing),
      pettingPet: pettingPetTop,
    });
    if (!opts.quiet && st.burglarPopup) {
      const calling = st.state === 'calling_out_burglar';
      const py = sy - uFlora * 27.5 + Math.sin(timeSec * 9.0) * uFlora * 1.1;
      const fs = Math.max(10, Math.round(scale * 0.36));
      ctx.save();
      ctx.font = `800 ${fs}px ui-sans-serif, system-ui, sans-serif`;
      const bw = ctx.measureText(st.burglarPopup).width + 10;
      const bh = fs + 6;
      ctx.fillStyle = calling ? 'rgba(255, 248, 224, 0.90)' : 'rgba(255, 236, 238, 0.90)';
      ctx.strokeStyle = calling ? '#c87018' : '#c92a2a';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(sx - bw * 0.5, py - bh * 0.5, bw, bh, bh * 0.5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = calling ? '#5a2d08' : '#7a121a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(st.burglarPopup, sx, py + 0.5);
      ctx.restore();
    }
    drawPartyHatAndBouquetOverlay(uFlora);
    return floraRes;
  }

  // Every other Artazen farmer gets a crisp Low-Poly 3D Artazen Edged rig with their exact official palette, signature hair & hat!
  const spec = FARMER_BY_ID.get(farmerObj.assetId) || ARTAZEN_FARMERS[1];
  const colorShift = variant === 2;
  const shiftOutfit = (c, deg = 135) => (colorShift ? shiftHueRgb(c, deg) : c);

  const skin = hexToRgb(spec.skin);
  const hair = hexToRgb(spec.hair);
  const hairLight = hexToRgb(spec.hairLight || spec.hair);
  const hairDark = shadeRgb(hair, 0.76);
  const hat = shiftOutfit(hexToRgb(spec.hatColor || '#c89b48'), 145);
  const hatAcc = shiftOutfit(hexToRgb(spec.hatAccent || '#8b6830'), 145);
  const rainSwatch = wearsRainGear ? getRainPonchoSwatch(farmerObj) : null;
  const shirt = wearsRainGear ? rainSwatch.main : shiftOutfit(hexToRgb(spec.shirt || '#ece2cc'), -55);
  const main = shiftOutfit(hexToRgb(spec.main || '#4a6442'), 135);
  const pants = shiftOutfit(hexToRgb(spec.pants || spec.main || '#3e5266'), 135);
  const boot = wearsRainGear ? rainSwatch.boot : hexToRgb(spec.boot || '#6e4222');
  const darkEye = [32, 18, 12];
  const white = [248, 244, 236];
  const cheek = [226, 118, 100];
  const brass = [206, 152, 52];
  const flame = [255, 224, 118];
  const skateSteel = [224, 238, 248];
  const scarfRed = [206, 66, 58];
  const scarfCream = [248, 238, 218];

  const porchNightcap = st.state === 'porch_nightcap' || visit?.siteId === 'porch';
  const greenhouseSmoke = st.state === 'greenhouse_smoke';
  const cardGameSit = st.state === 'moonlit_cards' || st.state === 'day_cards' || Boolean(st.holdingCards) || /cards/i.test(activity);
  const cocoaSit = st.state === 'square_cocoa' || st.state === 'day_square_cocoa';
  const logSit = visit?.siteId === 'log';
  // Square cocoa uses the same folding lawn chairs as stargaze.
  const lawnChairSitPose = !logSit &&
    ((st.state === 'lovers_stargaze' && !stargazeRecline) || cocoaSit || picnic || /sketch|cocoa/i.test(activity));
  const readingOnBench = st.state === 'bench_reading' || st.benchActivity === 'reading' || /reading|sketch/i.test(activity);
  const benchSitting =
    visit?.siteId === 'bench' ||
    logSit ||
    st.state === 'bench_relaxing' ||
    st.state === 'bench_reading' ||
    st.state === 'bench_date' ||
    st.state === 'lovers_picnic' ||
    lawnChairSitPose ||
    porchNightcap ||
    cardGameSit ||
    cocoaSit;
  const reclining = stargazeRecline;
  const holdingHands = Boolean(st.holdingHands) && Boolean(st.socialPartnerPos) && lawnChairSitPose;
  const meadowChat = Boolean(st.romanticTalk) && benchSitting;
  const pettingPet = st.state === 'petting_pet';
  const kissing = st.state === 'kissing';
  const flirting = st.state === 'flirting';
  const dancing = st.state === 'dancing' || Boolean(st.dancing) || /dancing/i.test(activity);
  const fleeingSprint = st.state === 'fleeing_burglar' && (st.speed || 0) > 0.1;
  const yieldingPose = st.state === 'yielding';
  const wavingHello = Boolean(st.waving);
  const walkChat = Boolean(st.walkChat) && ((st.strideAmp || 0) >= 0.18 || (st.speed || 0) > 0.2);
  const walking = !friend && (
    st.state === 'walking' ||
    walkChat ||
    st.state === 'entering' ||
    st.state === 'exiting' ||
    st.state === 'entering_barn' ||
    st.state === 'exiting_barn' ||
    st.state === 'entering_mill' ||
    st.state === 'exiting_mill' ||
    skating ||
    fleeingSprint ||
    ((st.strideAmp || 0) >= 0.18 && !benchSitting && !reclining && !dancing && !pettingPet && !kissing && !yieldingPose)
  );
  const t = st.walkCycle ?? timeSec * 5.2;
  const u = (scale * (isFlora ? 1.56 : 1.52)) / 30.0;
  const stride = walking ? unit(st.strideAmp ?? 1) : 0;
  const carrySwing = carrying ? Math.sin(t - 0.65) * stride * 0.11 : 0;
  const night = lighting === 'moonlit';
  // A lantern should never replace the actual delivery, even at dusk.
  const carriesLantern = (forceLantern || night) && !reclining && !handsBusy;
  const lightStrength = carriesLantern ? (night ? 1.0 : lighting === 'golden' ? 0.65 : 0.48) : 0;
  const flamePower = 0.92 + 0.08 * Math.cos(timeSec * 3.9);
  const campfireSmores = st.state === 'campfire_smores' || /marshmallow|cooking/i.test(activity);
  const campfireWarm = st.state === 'campfire_warm';
  const campfireChat = st.state === 'campfire_chat';
  const campfireRomance = st.state === 'campfire_romance';
  const squareRomance = st.state === 'square_romance' || campfireRomance || Boolean(st.romanticMoment);
  const chatting =
    st.state === 'chatting' ||
    st.state === 'apologizing' ||
    st.state === 'soft_spat' ||
    campfireChat ||
    greenhouseSmoke ||
    porchNightcap;
  const heartbrokenShock = st.state === 'heartbroken_shock';
  const steppedInPoop = st.state === 'stepped_in_poop';
  const moodExpress = st.moodExpress || null;
  const cryingPose = moodExpress === 'cry' || heartbrokenShock;
  const angryMood = moodExpress === 'angry' || st.state === 'soft_spat' || steppedInPoop;
  const makingWine = st.state === 'making_wine';
  const sharingWine = st.state === 'sharing_wine';
  const sharingSunleaf = st.state === 'sharing_sunleaf';
  const callingOutBurglar = st.state === 'calling_out_burglar';
  const fleeingBurglar = st.state === 'fleeing_burglar';
  const workCycle = harvesting
    ? (timeSec * 0.57 + (farmerObj.phase || 0) + (st.harvestProgress ?? st.dwellProgress ?? 0) * 0.82) % 1
    : 0;
  const pluck = harvesting ? phaseWindow(workCycle, 0, 0.5, 0.19) : 0;
  const lift = harvesting ? phaseWindow(workCycle, 0.34, 0.92, 0.22) : 0;
  const overhead = picking && crateKind === 'apples';
  const bend = friend ? friend.bend : overhead ? 0 : pluck + handoffReach * 0.32;
  const petWave = pettingPet ? Math.sin(timeSec * 7.8 + (farmerObj.phase || 0) * 4) : 0;
  const danceBeat = timeSec * 6.4 + (farmerObj.phase || 0) * 5;
  const bob = friend || harvesting || handingOff
    ? -1.15 * bend * bend + lift * 0.22
    : reclining
    ? Math.sin(timeSec * 1.05 + (farmerObj.phase || 0) * 4) * 0.1
    : benchSitting
    ? Math.sin(timeSec * 1.45 + (farmerObj.phase || 0) * 5) * 0.22
    : squareRomance
    ? Math.abs(Math.sin(timeSec * 3.1 + (farmerObj.phase || 0) * 3)) * 0.52
    : dancing
    ? Math.abs(Math.sin(danceBeat)) * 1.65
    : kissing
    ? Math.sin(timeSec * 2.8) * 0.22
    : steppedInPoop
    ? Math.abs(Math.sin(timeSec * 15.5)) * 1.25
    : heartbrokenShock
    ? Math.abs(Math.sin(timeSec * 11.5)) * 0.65
    : walking
    ? Math.abs(Math.sin(t)) * (carrying ? 0.86 : walkChat ? 1.15 : 1.3) * stride
    : chatting || flirting || meadowChat
    ? Math.sin(timeSec * 4.4 + (farmerObj.phase || 0) * 3) * 0.35
    : pettingPet
    ? -0.45 + Math.sin(timeSec * 3.9) * 0.28
    : skating
    ? Math.sin(t * 2) * 0.55 + 1.15
    : Math.sin(timeSec * 2.1 + (farmerObj.phase || 0)) * 0.2;
  const hipTwist = reclining || benchSitting || pettingPet || kissing || heartbrokenShock
    ? reclining
      ? Math.sin(timeSec * 0.55 + (farmerObj.phase || 0)) * 0.04
      : 0
    : squareRomance
    ? Math.sin(timeSec * 2.4 + (farmerObj.phase || 0) * 2) * 0.22
    : dancing
    ? Math.sin(danceBeat * 0.5) * 0.42
    : skating
    ? Math.cos(t) * 0.22
    : walking
    ? Math.cos(t) * 0.15 * stride
    : 0;
  const shTwist = friend
    ? nearHand * 0.14 * (friend.reach - friend.bite)
    : reclining
    ? Math.sin(timeSec * 0.6 + (farmerObj.phase || 0) * 3) * 0.08
    : benchSitting
    ? Math.sin(timeSec * 0.72 + (farmerObj.phase || 0) * 4) * (meadowChat ? 0.22 : 0.14)
    : squareRomance
    ? Math.sin(timeSec * 2.4 + (farmerObj.phase || 0) * 2) * 0.26
    : dancing
    ? Math.cos(danceBeat * 0.5) * 0.38
    : flirting
    ? Math.sin(timeSec * 2.6 + (farmerObj.phase || 0) * 3) * 0.18
    : chatting
    ? Math.sin(timeSec * 3.4 + (farmerObj.phase || 0) * 5) * 0.12
    : pettingPet
    ? petWave * 0.12
    : skating
    ? -Math.cos(t) * 0.24
    : walking
    ? -Math.cos(t) * (carrying ? 0.09 : 0.18) * stride
    : harvesting
    ? nearHand * (pluck - lift) * 0.19
    : 0;
  const headBob = walking ? Math.sin(t * 2) * (skating ? 0.22 : 0.36) * stride : reclining ? Math.sin(timeSec * 0.9) * 0.12 : 0;

  const faces = [];
  const skateRoll = skating ? (st.skateLean ?? 0) * 1.1 : 0;
  // When bench-sitting, seatPt sits at the front edge of the bench (ly = 0.36) so walking farmers never step
  // ONTO the wooden bench; shift the seated pelvis back (-5.4 = -0.28m) & to seat height (8.4) so the farmer's
  // butt rests squarely ON the wooden seat plank while knees bend over the front lip & boots hang in front!
  // Stargaze recline: tip nearly flat on the blanket, gaze soft toward the sky.
  const benchBackFacing = Boolean(opts.benchBackFacing) && (!visit || visit.siteId === 'bench');
  const reclinePitch = reclining ? 1.28 + Math.sin(timeSec * 0.7) * 0.025 : 0;
  const pelvisY = reclining ? 2.35 : lawnChairSitPose ? 5.5 : logSit ? 5.8 : porchNightcap ? 6.35 : benchSitting ? 6.4 : pettingPet ? 8.0 : 9.5;
  const seatBackX = reclining ? 1.2 : lawnChairSitPose ? -1.15 : logSit ? -0.9 : porchNightcap ? -1.65 : benchSitting ? -2.0 : 0;
  const root = matMul(
    matT(0, bob, 0),
    matMul(matRY(-headingRad), matMul(matRX(skateRoll), matRZ(reclinePitch)))
  );
  // Cocoa sippers bring their own lawn chair so they never float on the square.
  if (cocoaSit || (visit && lawnChairSitPose)) {
    const chairWood = [118, 78, 42];
    if (visit && !cocoaSit && !['porch', 'bench', 'square'].includes(visit.siteId)) {
      for (const roll of [0, Math.PI / 4]) {
        pushBox(faces, matMul(root, matMul(matT(-1.1, 2.5, 0), matRY(roll))), 7.2, 5, 7.2, roll ? [132, 88, 50] : chairWood, { botX: 1.12, botZ: 1.12 });
      }
      pushBox(faces, matMul(root, matMul(matT(-1.1, 5.05, 0), matRY(Math.PI / 8))), 6.4, 0.3, 6.4, [214, 172, 116]);
    } else {
      const chairCanvas = lighting === 'moonlit' ? [64, 78, 148] : [92, 118, 156];
      const chairTrim = [214, 196, 148];
      pushLowPolyLawnChair(faces, root, 0, 0.4, chairWood, chairCanvas, chairTrim);
    }
  }
  if (forage || picnic) {
    const basket = matMul(root, matT(6, 1.8, nearHand * 6.8));
    pushBox(faces, basket, 5.2, 3.5, 5.8, [165, 93, 44], { botX: 0.75, botZ: 0.75 });
    pushBox(faces, matMul(basket, matT(0, 1.6, 0)), 5.6, 0.8, 6.2, [238, 176, 89]);
    const crop = /berr/i.test(activity) ? [188, 46, 79] : /herbs/i.test(activity) ? [108, 166, 72] : [221, 158, 81];
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(basket, matT(side, 2.5, -side)), 2.4, 2.2, 2.5, crop, { topX: 0.6, topZ: 0.6 });
    }
  }

  const pelvis = matMul(root, matMul(matT(seatBackX, pelvisY, 0), matRY(hipTwist)));
  pushBox(faces, matMul(pelvis, matT(0, 0.8, 0)), 5.8, 3.6, 7.6, pants);

  const torsoLean = friend
    ? -friend.reach * 0.16 - friend.bend * 0.35 + friend.bite * 0.04
    : reclining
    ? 0.08 + Math.sin(timeSec * 0.85) * 0.02
    : benchSitting
    ? 0.16 + Math.sin(timeSec * 1.1) * 0.03
    : kissing
    ? -0.26 - Math.sin(timeSec * 2.4) * 0.04
    : heartbrokenShock
    ? 0.18
    : handingOff
    ? -handoffReach * 0.26
    : flirting
    ? -0.08
    : pettingPet
    ? -0.42 - Math.max(0, petWave) * 0.08
    : fleeingSprint
    ? -0.18
    : harvesting
    ? overhead ? pluck * 0.12 : -0.13 - pluck * 0.32
    : carrying
    ? -0.04 + carrySwing * 0.24
    : 0;
  const torso = matMul(
    pelvis,
    matMul(matT(0, 2.5, 0), matMul(matRY(shTwist - hipTwist), matRZ(torsoLean)))
  );
  if (wearsRainGear) {
    // Cozy flared A-line Low-Poly 3D rain poncho + storm collar, hood drape & snap buttons!
    pushBox(faces, matMul(torso, matT(0, 2.0, 0)), 6.6, 7.2, 8.6, rainSwatch.main, {
      topX: 0.86,
      topZ: 0.88,
      botX: 1.20,
      botZ: 1.18,
      depthBias: 0.4,
    });
    // Contrasting waterproof hem band + folded collar & draped back hood
    pushBox(faces, matMul(torso, matT(0, -1.55, 0)), 8.0, 0.72, 10.2, rainSwatch.trim, { depthBias: 0.5 });
    pushBox(faces, matMul(torso, matT(0.15, 5.55, 0)), 5.8, 1.35, 7.2, rainSwatch.trim, { depthBias: 1.05 });
    pushBox(faces, matMul(torso, matT(-3.1, 4.9, 0)), 2.2, 2.3, 5.6, rainSwatch.main, { botX: 0.85, depthBias: 0.7 });
    // Center storm placket + 3 tiny rain-slicker snap buttons
    pushBox(faces, matMul(torso, matT(3.55, 2.2, 0)), 0.55, 5.8, 1.3, rainSwatch.trim, { depthBias: 0.95 });
    for (const by of [4.1, 2.4, 0.7]) {
      pushBox(faces, matMul(torso, matT(3.88, by, 0)), 0.35, 0.65, 0.65, darkEye, { depthBias: 1.25 });
    }
  } else {
    pushBox(faces, matMul(torso, matT(0, 2.6, 0)), 5.4, 5.4, 7.2, shirt, { topZ: 1.06 });
    const frontBibBias = torso[8] > -0.15 ? 1.15 : 0;
    const backBibBias = -torso[8] > -0.15 ? 1.2 : 0;
    pushBox(faces, matMul(torso, matT(2.94, 2.1, 0)), 0.6, 4.3, 4.6, main, { depthBias: frontBibBias });
    pushBox(faces, matMul(torso, matT(-2.96, 2.0, 0)), 0.62, 4.15, 4.6, main, { depthBias: backBibBias });
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(torso, matT(0, 5.15, side * 1.9)), 5.75, 0.7, 1.05, main, { depthBias: 1.05 });
    }
    if (isFlora) {
      const daisy = matMul(torso, matT(3.22, 2.55, -1.05));
      pushBox(faces, daisy, 0.45, 1.55, 1.55, white, { depthBias: frontBibBias });
      pushBox(faces, matMul(daisy, matT(0.22, 0, 0)), 0.45, 0.75, 0.75, brass, { depthBias: frontBibBias + 0.3 });
    }
  }
  if (trail && !benchSitting) {
    // Spruce canvas pack, rolled blanket and leather lash straps, all moving with the shoulders.
    const pack = matMul(torso, matT(-4.8, 1.3, 0));
    pushBox(faces, pack, 4.3, 7.4, 8.1, [52, 100, 82], { topX: 0.85 });
    pushBox(faces, matMul(pack, matT(-2.2, -0.5, 0)), 1.4, 4.3, 6.2, [93, 139, 93]);
    pushBox(faces, matMul(pack, matT(0, 4.1, 0)), 3.7, 2.9, 10.8, [214, 111, 50]);
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(pack, matT(0, 4.1, side * 3.2)), 3.95, 3.1, 1.0, [102, 60, 37]);
      pushBox(faces, matMul(torso, matT(3.02, 2.95, side * 2.9)), 0.9, 5.4, 0.85, [118, 75, 45]);
    }
  }
  // Cozy fluttering 3D winter scarf in winter or when ice skating!
  if (wearsScarf) {
    const fl = Math.sin(timeSec * 6.4 + (farmerObj.phase || 0) * 6) * 0.24;
    pushBox(faces, matMul(torso, matT(0.1, 5.65, 0)), 5.4, 1.4, 6.4, scarfRed, { depthBias: 1.1 });
    const tailM = matMul(torso, matMul(matT(-3.6, 5.1, -0.6), matRZ(0.32 + fl)));
    pushBox(faces, matMul(tailM, matT(-2.4, -0.2, 0)), 5.4, 1.05, 1.9, scarfRed);
    pushBox(faces, matMul(tailM, matT(-4.8, -0.2, 0)), 1.2, 1.08, 1.95, scarfCream);
  } else if (!wearsRainGear && spec.neckerchief) {
    // Signature neckerchief around collar (e.g. Poppy Lane)
    const nk = hexToRgb(spec.neckerchief);
    pushBox(faces, matMul(torso, matT(0.4, 5.55, 0)), 4.4, 1.05, 5.0, nk, { depthBias: 0.9 });
    pushBox(faces, matMul(torso, matT(2.85, 4.4, 0)), 0.85, 1.8, 2.3, nk, { botZ: 0.35, depthBias: 1.1 });
  }

  // Head counter-rotates torso twist so gaze stays steady (zero dizzy left/right shake!)
  // Eyes, catchlights, eyebrows, cheeks & nose use `depthBias` so BOTH eyes stay crisp at every 3/4 diagonal angle!
  const look = partnerHeading == null ? 0 : Math.sin(headingRad - partnerHeading) * 0.32;
  const nod = friend
    ? -0.18 * friend.nod - 0.16 * friend.bite + 0.08 * friend.reach
    : 0.18 * handoffReach + (overhead ? 0.15 : -0.09) * pluck;
  const eyeOpen = friend ? 1 - 0.55 * friend.nod - 0.16 * friend.bite : 1;
  const turn = matRY(-shTwist * 0.85 + look + (birding ? Math.sin(timeSec * 0.7) * 0.36 : 0));
  const head = matMul(torso, matMul(matT(0.15, 6.2 + headBob, 0), nod ? matMul(turn, matRZ(nod)) : turn));
  if (birding) {
    for (const side of [-1, 1]) {
      const scope = matMul(head, matT(7, 4.75, side * 2.1));
      pushBox(faces, scope, 5, 3.3, 3.35, [46, 66, 63]);
      pushBox(faces, matMul(scope, matT(2.6, 0, 0)), 0.6, 2.5, 2.5, [126, 195, 204]);
    }
  }
  pushBox(faces, matMul(head, matT(0, 4.6, 0)), 8.4, 8.8, 9.2, skin, { topX: 0.92, topZ: 0.92 });
  pushBox(faces, matMul(head, matT(4.45, 3.8, 0)), 0.75, 1.05, 1.2, skin, { depthBias: 1.8 });
  for (const side of [-1, 1]) {
    pushBox(faces, matMul(head, matT(4.32, 3.0, side * 3.0)), 0.55, 1.3, 1.7, cheek, { depthBias: 2.0 });
    pushBox(faces, matMul(head, matT(4.38, 4.8, side * 2.1)), 0.55, 1.9 * eyeOpen, 1.7, darkEye, { depthBias: 2.2 });
    pushBox(faces, matMul(head, matT(4.62, 4.8 + 0.4 * eyeOpen, side * 1.8)), 0.3, 0.65 * eyeOpen, 0.6, white, { depthBias: 2.6 });
    // Angry / cry brows tip harder; sad brows soften downward.
    const browTilt =
      angryMood || cryingPose ? side * -0.22 : moodExpress === 'sad' ? side * 0.12 : side * -0.08;
    pushBox(
      faces,
      matMul(head, matMul(matT(4.35, cryingPose ? 6.05 : 6.25, side * 2.1), matRX(browTilt))),
      0.45,
      0.48,
      1.85,
      hairDark,
      { depthBias: 2.2 }
    );
  }

  // Sculpted character-specific Low-Poly 3D hair & hat (or cozy 3D rain hat with peeking hair in rain!)
  if (wearsRainGear) {
    pushBox(faces, matMul(head, matT(-5.0, 4.7, 0)), 1.5, 7.2, 10.0, hair);
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(head, matT(-1.0, 5.2, side * 5.15)), 6.6, 5.2, 1.0, hair);
      pushBox(faces, matMul(head, matT(4.3, 7.35, side * 2.15)), 0.95, 1.45, 3.4, hairLight, { depthBias: 1.5 });
    }
    buildLowPolyRainHat(faces, head, rainSwatch.main, rainSwatch.trim);
  } else {
    buildFarmerHairAndHat(faces, head, spec, t, timeSec, walking, hair, hairLight, hairDark, skin, hat, hatAcc);
  }

  // Arms (+ glowing Dusk Lantern, OR harvest basket, OR wine goblet / Sunleaf sprig, OR s'mores stick, OR dancing!)
  let flameCam = null;
  for (const side of [-1, 1]) {
    const mainHand = side === nearHand;
    const holdsSmores = campfireSmores && side === 1;
    const holdsWineCup = sharingWine && side === 1;
    const holdsSunleaf = sharingSunleaf && side === 1;
    const holdsMug =
      Boolean(st.holdingMug || (porchNightcap && !readingOnBench) || cocoaSit || /cocoa/i.test(activity)) &&
      side === 1 &&
      !holdsWineCup &&
      !holdsSunleaf &&
      !cardGameSit;
    const holdsCards = cardGameSit && side === 1 && !holdsWineCup && !holdsSunleaf;
    const holdsLantern =
      carriesLantern &&
      !holdsSmores &&
      !holdsWineCup &&
      !holdsSunleaf &&
      !holdsMug &&
      !holdsCards &&
      !campfireWarm &&
      side === 1;
    const holdsBasket = carrying ? mainHand : opts.showProp && !handsBusy && !holdsLantern &&
      !holdsSmores && !holdsWineCup && !holdsSunleaf && !holdsMug && !holdsCards && !campfireWarm && side === 1;
    const holdsBouquet = Boolean(st.carryingBouquet) && side === (st.facing >= 0 ? 1 : -1);
    const offeringBouquet = Boolean(st.bouquetOffering) && holdsBouquet;
    const swing = friend
        ? mainHand ? friend.hand : friend.support
        : birding
        ? 2.4
        : angling
        ? (mainHand ? 1.12 : 0.7) + Math.sin(timeSec * 1.7) * 0.07
        : handingOff
        ? (holdsBasket ? 0.78 : 0.06) * (1 - handoffReach) + (mainHand ? 2.5 : 2.25) * handoffReach
        : holdsSmores
        ? 1.18 + Math.sin(timeSec * 2.6 + (farmerObj.phase || 0) * 4) * 0.08
        : holdsWineCup
        ? 1.52 + Math.sin(timeSec * 3.8 + (farmerObj.phase || 0) * 3) * 0.16
        : holdsSunleaf
        ? 1.32 + Math.sin(timeSec * 2.6 + (farmerObj.phase || 0) * 3) * 0.14
        : holdsMug
        ? 0.98 + Math.sin(timeSec * 1.8 + (farmerObj.phase || 0) * 2) * 0.06
        : holdsCards
        ? 0.82 + Math.sin(timeSec * 2.4 + (farmerObj.phase || 0) * 2) * 0.05
        : offeringBouquet
        ? 1.55 + Math.sin(timeSec * 3.2) * 0.08
        : holdsBouquet
        ? 1.05 + Math.sin(timeSec * 2.1) * 0.05
        : Boolean(st.bouquetReceiving) && side === (st.facing >= 0 ? 1 : -1)
        ? 1.22 + Math.sin(timeSec * 3.6) * 0.1
        : callingOutBurglar && side === 1
        ? 2.48 + Math.sin(timeSec * 14.0) * 0.32
        : fleeingBurglar
        ? 2.25 + Math.sin(timeSec * 16.0 + (side < 0 ? 0 : Math.PI)) * 0.35
        : wavingHello && side === -1 && !holdsBasket
        ? 2.35 + Math.sin(timeSec * 6.5) * 0.28
        : campfireWarm
        ? 1.12 + Math.sin(timeSec * 4.2 + side * 1.4) * 0.10
        : dancing && !holdsLantern && !holdsBasket
        ? 2.15 + Math.sin(danceBeat + (side < 0 ? 0 : Math.PI)) * 0.45
        : holdsBasket
        ? 0.78 + carrySwing
        : holdsLantern
        ? 0.42
        : pettingPet
        ? side === 1
          ? 0.96 + petWave * 0.26
          : 0.38
        : reclining
        ? 0.22 + side * 0.12 + Math.sin(timeSec * 0.9 + side) * 0.05
        : holdingHands && ((st.loversLead && side === -1) || (!st.loversLead && side === 1))
        ? // Inner arms meet between the chairs while both look the same way.
          1.12 + Math.sin(timeSec * 1.15 + side) * 0.05
        : benchSitting
        ? (readingOnBench
            ? 0.88 + side * 0.04
            : meadowChat || porchNightcap || cocoaSit
              ? 0.62
              : cardGameSit
                ? 0.74
                : lawnChairSitPose
                ? 0.4
                : 0.46) +
          side * 0.06 +
          Math.sin(timeSec * 1.4 + side) *
            (readingOnBench
              ? 0.03
              : meadowChat || porchNightcap || cocoaSit
                ? 0.1
                : cardGameSit
                  ? 0.08
                  : 0.04)
        : yieldingPose
        ? 0.28 + side * 0.04

        : cryingPose
        ? // Both hands up covering the face — sob / wipe tears
          2.42 + Math.sin(timeSec * 3.2 + side) * 0.06
        : harvesting
        ? mainHand ? 0.44 + (overhead ? 1.94 : 0.46) * pluck + 1.03 * lift : 0.33 + 0.36 * lift
        : skating
        ? -side * Math.cos(t) * 0.58 + 0.14
        : angryMood && walking
        ? -side * Math.cos(t) * 0.32 * stride
        : walking
        ? -side * Math.cos(t) * 0.22 * stride
        : 0;
    const armRoll = skating && !holdsLantern ? side * 0.32 : campfireWarm ? -side * 0.18 : 0;
    const inward = friend ? friend.inward : handoffReach * 0.58;
    const armRot = matMul(inward ? matRY(side * inward) : matRX(armRoll), matRZ(swing));
    const armM = matMul(torso, matMul(matT(0, 4.4, side * 4.5), armRot));
    pushBox(faces, matMul(armM, matT(0, -1.8, 0)), 3.0, 3.7, 3.0, shirt);
    pushBox(faces, matMul(armM, matT(0, -5.0, 0)), 1.9, 3.5, 1.9, skin);
    if (friend) {
      if (mainHand) pushFriendProp(faces, armM, friend, st, pal, scale / u);
    } else if (forage && mainHand && lift > 0.1) {
      const sprig = matMul(armM, matT(0, -7, 0));
      pushBox(faces, sprig, 2.2, 2.5, 2.2, /berr/i.test(activity) ? [206, 57, 95] : [232, 178, 95]);
      pushBox(faces, matMul(sprig, matT(0, -1.4, 0)), 1.8, 0.7, 1, [92, 153, 59]);
    } else if (picking && mainHand && workCycle > 0.21 && workCycle < 0.84) {
      const size = phaseWindow(workCycle, 0.21, 0.84, 0.1) * 2.45;
      const sample = matMul(armM, matMul(matT(0, -7, 0), matRZ(-swing - torsoLean)));
      const color = harvestColors(pal, crateKind)?.[0] || pal.crops.cabbage[1];
      pushBox(faces, sample, size, size, size, hexToRgb(color), { botX: 0.78, botZ: 0.78 });
      if (overhead) pushBox(faces, matMul(sample, matT(0.12, size * 0.55, 0)), size * 0.48, size * 0.28, size * 0.34, hexToRgb(pal.crops.carrotLeaf[1]));
    } else if (holdsBouquet) {
      // Low-poly kraft wrap + chunky blossom cubes (hand-held, then passed off!)
      const bqM = matMul(armM, matMul(matT(0.35, offeringBouquet ? -7.2 : -6.6, 0.15), matRZ(-swing * 0.35)));
      pushBox(faces, matMul(bqM, matT(0, 0.2, 0)), 2.4, 3.4, 2.4, [214, 176, 118], { topX: 1.25, topZ: 1.25, botX: 0.55, botZ: 0.55 });
      const blooms = [
        [-0.9, 2.4, -0.5, [255, 94, 134]],
        [0.95, 2.5, 0.4, [255, 212, 72]],
        [0.05, 3.3, -0.15, [255, 142, 178]],
        [-0.35, 2.1, 0.85, [108, 196, 255]],
        [0.55, 2.0, -0.9, [198, 138, 255]],
      ];
      for (const [bx, by, bz, col] of blooms) {
        pushBox(faces, matMul(bqM, matT(bx, by, bz)), 1.55, 1.55, 1.55, col);
      }
      pushBox(faces, matMul(bqM, matT(0.1, 1.5, 0.1)), 0.55, 2.2, 0.55, [62, 128, 72]);
    } else if (holdsWineCup) {
      // Gleaming ruby Estate Wine goblet raised in a festive toast!
      const cupM = matMul(armM, matMul(matT(0.4, -6.4, 0), matRZ(-swing)));
      pushBox(faces, matMul(cupM, matT(0, -0.3, 0)), 1.5, 0.55, 1.5, [224, 198, 132]);
      pushBox(faces, matMul(cupM, matT(0, 0.7, 0)), 0.65, 1.4, 0.65, [228, 214, 182]);
      pushBox(faces, matMul(cupM, matT(0, 2.2, 0)), 2.2, 2.2, 2.2, [142, 34, 72]);
      pushBox(faces, matMul(cupM, matT(0, 3.0, 0)), 1.9, 0.5, 1.9, [186, 52, 92]);
    } else if (holdsMug) {
      // Steaming cottage nightcap / square cocoa mug!
      const mugM = matMul(armM, matMul(matT(0.35, -6.35, 0.15), matRZ(-swing * 0.35)));
      pushBox(faces, mugM, 2.35, 2.55, 2.35, [255, 236, 210], { topX: 0.92, topZ: 0.92 });
      pushBox(faces, matMul(mugM, matT(0, 1.05, 0)), 1.85, 0.65, 1.85, [168, 108, 62], { depthBias: 0.8 });
      pushBox(faces, matMul(mugM, matT(1.55, 0.15, 0)), 0.7, 1.35, 0.5, [255, 236, 210]);
    } else if (holdsCards) {
      // Tiny hand of playing cards for porch card games.
      const cardM = matMul(armM, matMul(matT(0.2, -6.1, 0.1), matRZ(-swing * 0.25)));
      pushBox(faces, matMul(cardM, matT(-0.35, 0, 0.15)), 1.55, 2.15, 0.22, [248, 244, 236]);
      pushBox(faces, matMul(cardM, matT(0.45, 0.1, -0.1)), 1.55, 2.15, 0.22, [248, 244, 236]);
      pushBox(faces, matMul(cardM, matT(-0.35, 0.55, 0.22)), 0.55, 0.55, 0.12, [196, 48, 58]);
      pushBox(faces, matMul(cardM, matT(0.45, 0.65, -0.02)), 0.55, 0.55, 0.12, [42, 72, 128]);
    } else if (holdsSunleaf) {
      // Cozy glowing emerald Greenhouse Sunleaf botanical jar & herbal sprig!
      const jarM = matMul(armM, matMul(matT(0.4, -6.3, 0), matRZ(-swing)));
      pushBox(faces, matMul(jarM, matT(0, 0.6, 0)), 2.1, 2.2, 2.1, [104, 196, 128]);
      pushBox(faces, matMul(jarM, matT(0, 1.9, 0)), 1.5, 0.65, 1.5, [196, 148, 86]);
      pushBox(faces, matMul(jarM, matT(0.2, 2.7, 0)), 1.6, 1.3, 1.6, [66, 174, 92], { emissive: 0.28 });
    } else if (holdsSmores) {
      // Wooden roasting stick extending out toward the fire + plump golden-toasted marshmallow!
      const stickM = matMul(armM, matMul(matT(0.4, -6.5, 0), matRZ(-0.22)));
      pushBox(faces, matMul(stickM, matT(0, -5.2, 0)), 0.72, 10.6, 0.72, [132, 86, 48]);
      pushBox(faces, matMul(stickM, matT(0, -10.8, 0)), 2.0, 2.3, 2.0, [252, 244, 224]);
      pushBox(faces, matMul(stickM, matT(0, -11.4, 0)), 2.05, 0.75, 2.05, [218, 152, 74]); // golden toasted tip!
    } else if (holdsLantern) {
      const lanM = matMul(armM, matMul(matT(0.2, -7.2, 0.2), matRZ(-swing)));
      pushBox(faces, matMul(lanM, matT(0, -0.6, 0)), 2.4, 0.7, 2.4, brass);
      pushBox(faces, matMul(lanM, matT(0, -2.3, 0)), 2.1, 2.8, 2.1, flame, { emissive: 0.88 * flamePower });
      pushBox(faces, matMul(lanM, matT(0, -4.0, 0)), 2.6, 0.7, 2.6, brass);
      flameCam = xfPt(lanM, [0, -2.3, 0]);
    } else if (holdsBasket) {
      // Suspend from the moving wrist; counter-rotate to keep the load upright.
      const grip = matMul(armM, matT(0.3, -6.9, side * 0.2));
      const basket = matMul(grip, matRZ(-swing - torsoLean - carrySwing * 0.65));
      pushCarriedBasket(faces, carrying ? matMul(basket, matS(1.25, 1.25, 1.25)) : basket, crateKind, pal);
    }
  }

  // Legs + boots (+ seated bench bend, petting crouch, or glinting 3D steel ice-skate blades!)
  for (let li = 0; li < 2; li++) {
    const side = li ? 1 : -1;
    const ph = t + li * Math.PI;
    // Stargaze: one knee bent skyward, the other loosely stretched — a classic blanket sprawl.
    const bentSkyLeg = reclining && li === (st.loversLead ? 0 : 1);
    const hipSwing = reclining
      ? bentSkyLeg
        ? 0.55 + Math.sin(timeSec * 1.1 + li) * 0.04
        : 0.18
      : benchSitting
      ? 1.54
      : pettingPet
      ? 0.30
      : fleeingSprint
      ? Math.sin(ph) * 0.74
      : skating
      ? Math.sin(ph) * 0.52
      : walking
      ? Math.sin(ph) * 0.44 * stride
      : 0.52 * bend;
    const kneeBend = reclining
      ? bentSkyLeg
        ? -1.72 + Math.sin(timeSec * 1.35 + li) * 0.06
        : -0.42 + Math.sin(timeSec * 0.9 + li) * 0.04
      : benchSitting
      ? -1.48 + Math.sin(timeSec * 1.85 + li * Math.PI) * 0.08
      : pettingPet
      ? -0.36
      : fleeingSprint
      ? -Math.max(0, Math.cos(ph - 0.25)) * 0.85 - 0.12
      : skating
      ? -Math.max(0, -Math.sin(ph)) * 0.52 - 0.12
      : walking
      ? -Math.max(0, Math.cos(ph - 0.25)) * 0.58 * stride - 0.06
      : -0.04 - 1.04 * bend;
    const thighLen = reclining ? (bentSkyLeg ? 5.1 : 4.6) : benchSitting ? 4.8 : 4.1;
    const hipM = matMul(pelvis, matMul(matT(0, -0.3, side * 2.0), matRZ(hipSwing)));
    pushBox(faces, matMul(hipM, matT(0, -thighLen * 0.52, 0)), 3.3, thighLen + 0.2, 3.3, pants);
    // On a back-facing bench viewed from behind the backrest, the solid wooden seat plank cleanly hides
    // the dangling shins & boots hanging off the front edge so boots never paint on top of the seat!
    if (!(benchSitting && benchBackFacing)) {
      const kneeM = matMul(hipM, matMul(matT(0, -thighLen, 0), matRZ(kneeBend)));
      pushBox(faces, matMul(kneeM, matT(0, -1.9, 0)), 2.9, 3.9, 2.9, pants);
      pushBox(faces, matMul(kneeM, matT(0.5, -4.5, 0)), 4.4, 2.2, 2.9, boot);
      if (skating) {
        // Crisp silver-steel ice skate runner & stanchions beneath the boot!
        pushBox(faces, matMul(kneeM, matT(0.8, -6.15, 0)), 5.8, 0.65, 0.72, skateSteel);
        pushBox(faces, matMul(kneeM, matT(-0.6, -5.65, 0)), 0.7, 0.7, 0.65, skateSteel);
        pushBox(faces, matMul(kneeM, matT(1.8, -5.65, 0)), 0.7, 0.7, 0.65, skateSteel);
      }
    }
  }

  ctx.save();
  if (st.opacity < 0.999) ctx.globalAlpha *= st.opacity;
  if (skating) {
    // Crisp white diamond ice-spray flecks trailing off the skating blade!
    const facing = st.facing ?? 1;
    for (let k = 0; k < 3; k++) {
      const p = ((timeSec * 2.2 + k * 0.33) % 1);
      ctx.fillStyle = `rgba(242, 251, 255, ${(1 - p) * 0.85})`;
      ctx.fillRect(
        sx - facing * (u * (4.5 + p * 9.5)),
        sy - u * (0.8 + Math.sin(p * Math.PI) * 3.2),
        u * 1.4,
        u * 1.4
      );
    }
  }
  // Open book held up in both hands, tilted toward the reader's face.
  if (readingOnBench && benchSitting) {
    const bookM = matMul(torso, matMul(matT(4.3, 2.0, 0), matRZ(1.05)));
    const cover = /sketch/i.test(activity) ? [72, 104, 132] : [168, 64, 52];
    pushBox(faces, bookM, 3.4, 0.55, 5.4, cover);
    pushBox(faces, matMul(bookM, matT(0, 0.42, -1.3)), 3.0, 0.35, 2.4, [250, 244, 230]);
    pushBox(faces, matMul(bookM, matT(0, 0.42, 1.3)), 3.0, 0.35, 2.4, [240, 232, 214]);
  }

  if (!benchSitting && !reclining) {
    drawContact(ctx, sx, sy + u * 0.4, u * 5.4, pal, 0.75);
  } else if (reclining) {
    ctx.fillStyle = 'rgba(12, 18, 28, 0.22)';
    ctx.beginPath();
    ctx.ellipse(sx, sy + u * 1.2, u * 9.2, u * 4.8 * SIN_P * 0.72, 0.12, 0, TAU);
    ctx.fill();
  }
  flushFaces(ctx, faces, sx, sy, u, lighting, {
    edged: true,
    edgeAlpha: 0.54,
    lanternCamPos: flameCam,
    lanternStrength: lightStrength * flamePower,
  });
  drawPartyHatAndBouquetOverlay(u);
  // Crisp minimal reaction popup when calling out or fleeing a nighttime burglar!
  if (!opts.quiet && st.burglarPopup) {
    const bobP = Math.sin(timeSec * 9.0) * u * 1.1;
    const py = sy - u * 27.5 + bobP;
    const fs = Math.max(10, Math.round(scale * 0.36));
    ctx.save();
    ctx.font = `800 ${fs}px ui-sans-serif, system-ui, sans-serif`;
    const bw = ctx.measureText(st.burglarPopup).width + 10;
    const bh = fs + 6;
    ctx.fillStyle = callingOutBurglar ? 'rgba(255, 248, 224, 0.90)' : 'rgba(255, 236, 238, 0.90)';
    ctx.strokeStyle = callingOutBurglar ? '#c87018' : '#c92a2a';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(sx - bw * 0.5, py - bh * 0.5, bw, bh, bh * 0.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = callingOutBurglar ? '#5a2d08' : '#7a121a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(st.burglarPopup, sx, py + 0.5);
    ctx.restore();
  }
  // Joyful floating music notes (Farm Square dancing), hearts (Square/Campfire romance), wine/Sunleaf sharing, or warm fire icons!
  if (squareRomance || dancing || campfireSmores || campfireWarm || campfireChat || sharingWine || sharingSunleaf || makingWine) {
    const p = (timeSec * 0.78 + (farmerObj.phase || 0) * 1.7) % 1;
    const ny = sy - u * (24 + p * 8.5);
    const nx = sx + Math.sin(p * Math.PI * 2 + (farmerObj.phase || 0)) * u * 2.4;
    const a = Math.sin(p * Math.PI) * 0.92;
    if (sharingSunleaf) {
      // Soft cozy rising pale-mint botanical wisps!
      for (let w = 0; w < 2; w++) {
        const wp = (timeSec * 0.55 + w * 0.5 + (farmerObj.phase || 0)) % 1;
        const wx = sx + Math.sin(wp * Math.PI * 2.2 + w * 2) * u * 2.8;
        const wy = sy - u * (19 + wp * 11.5);
        const wa = Math.sin(wp * Math.PI) * 0.42;
        if (wa > 0.04) {
          ctx.fillStyle = `rgba(210, 246, 224, ${wa.toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(wx, wy, u * (1.8 + wp * 1.6), 0, TAU);
          ctx.fill();
        }
      }
    }
    if (!opts.quiet && a > 0.06) {
      ctx.globalAlpha = a;
      ctx.font = `${Math.max(10, Math.round(scale * 0.46))}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = squareRomance ? '#f06292' : sharingWine || makingWine ? '#b83260' : sharingSunleaf ? '#46b868' : '#ffcf5c';
      const glyph = squareRomance
        ? '💕'
        : sharingWine
        ? '🍷'
        : makingWine
        ? '🍇'
        : sharingSunleaf
        ? '🌿'
        : campfireSmores
        ? '🔥'
        : campfireChat
        ? '💬'
        : campfireWarm
        ? '✨'
        : Math.floor(timeSec * 1.2 + (farmerObj.phase || 0) * 5) % 2 === 0
        ? '♪'
        : '♫';
      ctx.fillText(glyph, nx, ny);
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();

  const flameScreen = flameCam
    ? [sx + flameCam[0] * u, sy - (flameCam[1] * COS_P - flameCam[2] * SIN_P) * u]
    : null;
  return { flame: flameScreen, lanternPower: night && flameCam ? flamePower : 0 };
}

/**
 * Faceted 3D Low-Poly Hot Air Balloon (Artazen Edged) with 10 rotating patchwork gores,
 * golden equatorial band, flickering burner flame, angled suspension struts & wicker gondola!
 */
export function drawLowPolyHotAirBalloon(ctx, bx, by, scale, pal, timeSec = 0, lighting = 'day') {
  const u = Math.max(0.85, scale / 14.0);
  const faces = [];
  const spin = timeSec * 0.24;
  const tilt = Math.sin(timeSec * 0.85) * 0.055;
  const root = matMul(matRZ(tilt), matRY(spin));

  // Latitudinal rings forming an iconic faceted teardrop hot-air balloon (y grows upward)
  const rings = [
    { y: 12, r: 6.0 },  // throat rim
    { y: 20, r: 12.2 }, // lower skirt
    { y: 30, r: 18.4 }, // lower belly
    { y: 38, r: 19.6 }, // equatorial band bottom
    { y: 44, r: 18.6 }, // equatorial band top
    { y: 53, r: 13.4 }, // upper dome
    { y: 59, r: 5.5 },  // crown cap
  ];
  const segs = 10;
  const crimson = [214, 69, 69];
  const cream = [252, 243, 222];
  const teal = [51, 138, 133];
  const gold = [242, 193, 78];
  const wicker = [196, 138, 71];
  const wickerDark = [148, 96, 44];
  const ropeCol = [94, 66, 40];
  const flameCol = [255, 206, 92];
  const gorePalette = [crimson, cream, teal, cream, crimson, cream, teal, cream, crimson, cream];

  const ringPts = rings.map((rg) => {
    const arr = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * TAU;
      arr.push(xfPt(root, [Math.cos(a) * rg.r, rg.y, Math.sin(a) * rg.r]));
    }
    return arr;
  });

  // Faceted vertical gores + bright golden equatorial sash
  for (let r = 0; r < rings.length - 1; r++) {
    const isBand = r === 3;
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      const col = isBand ? gold : gorePalette[i % gorePalette.length];
      pushFace(faces, [ringPts[r][i], ringPts[r][j], ringPts[r + 1][j], ringPts[r + 1][i]], col);
    }
  }
  // Crown apex pyramid cap
  const apex = xfPt(root, [0, 61.5, 0]);
  const topRing = ringPts[ringPts.length - 1];
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    pushFace(faces, [topRing[i], topRing[j], apex], gold);
  }

  // Flickering 3D burner flame nested inside throat!
  const flamePower = 0.78 + 0.22 * Math.sin(timeSec * 7.5);
  pushCrystal(faces, matMul(root, matT(0, 10.6, 0)), 3.2, 3.8, 3.2, flameCol);
  const flameCam = xfPt(root, [0, 10.6, 0]);

  // 4 suspension rope struts connecting throat rim to wicker gondola corners
  for (const sxSign of [-1, 1]) {
    for (const szSign of [-1, 1]) {
      const strutM = matMul(
        root,
        matMul(matT(sxSign * 4.2, 6.2, szSign * 4.2), matMul(matRZ(sxSign * 0.14), matRX(-szSign * 0.14)))
      );
      pushBox(faces, strutM, 0.85, 11.5, 0.85, ropeCol);
    }
  }

  // Woven 3D wicker gondola basket with darker top rim & base
  pushBox(faces, matMul(root, matT(0, -1.5, 0)), 10.8, 7.6, 10.8, wicker, { botX: 0.84, botZ: 0.84 });
  pushBox(faces, matMul(root, matT(0, 2.5, 0)), 11.6, 1.4, 11.6, wickerDark);
  pushBox(faces, matMul(root, matT(0, -5.6, 0)), 9.4, 1.1, 9.4, wickerDark);

  ctx.save();
  flushFaces(ctx, faces, bx, by, u, lighting, {
    edged: true,
    edgeAlpha: 0.52,
    lanternCamPos: flameCam,
    lanternStrength: 0.65 * flamePower,
  });
  ctx.restore();
}

/**
 * Faceted 3D Low-Poly Woodland Herbalist (Artazen Edged) matching our Low-Poly 3D farmers!
 * Features a layered moss-green cloak, pointed 3D hood, gnarled oak staff & woven herb/mushroom basket.
 */
export function drawLowPolyWoodlandHerbalist(ctx, sx, sy, scale, pal, opts = {}) {
  const { facing = 1, walkCycle = 0, walking = true, lighting = 'day', timeSec = 0 } = opts;
  const headingRad = ((facing >= 0 ? 270 : 90) + 90) * (Math.PI / 180);
  const u = (scale * 1.46) / 30.0;
  const t = walkCycle || timeSec * 4.8;
  const bob = walking ? Math.abs(Math.sin(t)) * 1.25 : Math.sin(timeSec * 2.0) * 0.2;
  const faces = [];

  const cloak = [59, 107, 69];
  const cloakDark = [43, 82, 52];
  const hoodCol = [47, 89, 56];
  const skin = [242, 204, 166];
  const cheek = [224, 136, 118];
  const darkEye = [32, 20, 14];
  const white = [248, 244, 236];
  const leather = [117, 75, 39];
  const boot = [92, 56, 31];
  const staffWood = [99, 61, 32];
  const basketCol = [196, 141, 73];
  const lavender = [180, 120, 230];
  const chanterelle = [242, 164, 56];
  const herbLeaf = [106, 168, 86];

  const root = matMul(matT(0, bob, 0), matRY(-headingRad));

  // Boots stepping smoothly under the flared moss cloak
  for (let li = 0; li < 2; li++) {
    const side = li ? 1 : -1;
    const stride = walking ? Math.sin(t + li * Math.PI) * 1.5 : 0;
    pushBox(faces, matMul(root, matT(stride, 1.8, side * 2.1)), 4.2, 3.2, 3.0, boot);
  }

  // Flared woodland cloak + shoulder mantle + leather herb belt
  pushBox(faces, matMul(root, matT(0, 9.2, 0)), 7.2, 12.2, 8.8, cloak, { topX: 0.72, topZ: 0.78, botX: 1.16, botZ: 1.14 });
  pushBox(faces, matMul(root, matT(0, 14.2, 0)), 6.6, 3.8, 8.2, cloakDark, { topX: 0.82, topZ: 0.86, botX: 1.12, botZ: 1.12 });
  pushBox(faces, matMul(root, matT(0.2, 10.6, 0)), 6.6, 1.3, 8.0, leather, { depthBias: 0.6 });

  // Warm face & expressive eyes peeking out beneath the pointed 3D woodland hood!
  const head = matMul(root, matT(0.2, 16.4, 0));
  pushBox(faces, matMul(head, matT(0.5, 4.2, 0)), 7.4, 7.8, 8.0, skin, { topX: 0.92, topZ: 0.92 });
  for (const side of [-1, 1]) {
    pushBox(faces, matMul(head, matT(4.2, 2.9, side * 2.5)), 0.5, 1.1, 1.4, cheek, { depthBias: 1.8 });
    pushBox(faces, matMul(head, matT(4.25, 4.5, side * 1.8)), 0.5, 1.7, 1.5, darkEye, { depthBias: 2.1 });
    pushBox(faces, matMul(head, matT(4.48, 4.85, side * 1.55)), 0.28, 0.55, 0.55, white, { depthBias: 2.5 });
  }
  // Pointed hooded cowl framing back, sides, and peak
  pushBox(faces, matMul(head, matT(-1.4, 4.4, 0)), 6.8, 8.8, 9.4, hoodCol);
  pushPyramid(faces, matMul(head, matT(-0.6, 8.4, 0)), 8.6, 6.2, 9.2, hoodCol, -2.6, 0);

  // Left arm holding gnarled oak walking staff with glowing herb charm!
  const leftSwing = walking ? Math.cos(t) * 0.34 : 0;
  const leftArm = matMul(root, matMul(matT(0.4, 14.0, -4.6), matRZ(leftSwing)));
  pushBox(faces, matMul(leftArm, matT(0, -2.6, 0)), 2.8, 5.2, 2.8, cloakDark);
  pushBox(faces, matMul(leftArm, matT(0.2, -5.6, 0)), 1.9, 2.2, 1.9, skin);
  // Tall wooden staff reaching from ground to above hood
  const staffM = matMul(leftArm, matMul(matT(1.1, -3.0, -0.6), matRZ(-leftSwing * 0.65 + 0.08)));
  pushBox(faces, matMul(staffM, matT(0, 0.5, 0)), 1.35, 22.0, 1.35, staffWood);
  pushCrystal(faces, matMul(staffM, matT(0.3, 12.0, 0)), 1.8, 2.2, 1.8, [186, 245, 160]);

  // Right arm carrying 3D woven herb & golden chanterelle mushroom basket!
  const rightArm = matMul(root, matMul(matT(0.6, 13.8, 4.6), matRZ(0.36)));
  pushBox(faces, matMul(rightArm, matT(0, -2.4, 0)), 2.8, 4.8, 2.8, cloakDark);
  pushBox(faces, matMul(rightArm, matT(0.2, -5.0, 0)), 1.9, 2.0, 1.9, skin);
  const bskM = matMul(rightArm, matMul(matT(0.8, -6.5, 0.4), matRZ(-0.36)));
  pushBox(faces, matMul(bskM, matT(0, -0.5, 0)), 0.7, 1.6, 3.6, leather);
  pushBox(faces, matMul(bskM, matT(0, -2.6, 0)), 4.2, 3.0, 4.6, basketCol, { botX: 0.82, botZ: 0.84 });
  // Lavender sprigs, green herbs & golden chanterelle mushrooms peeking out!
  pushBox(faces, matMul(bskM, matT(-0.6, -0.5, -0.9)), 1.7, 2.0, 1.7, lavender);
  pushBox(faces, matMul(bskM, matT(0.8, -0.6, 0.9)), 1.8, 1.7, 1.8, chanterelle);
  pushBox(faces, matMul(bskM, matT(0.2, -0.8, -0.1)), 1.6, 1.4, 1.6, herbLeaf);

  ctx.save();
  ctx.fillStyle = 'rgba(20, 30, 38, 0.30)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.4, u * 5.6, u * 5.6 * SIN_P * 0.72, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, {
    edged: true,
    edgeAlpha: 0.54,
  });
  ctx.restore();
}

/**
 * True Low-Poly 3D Christmas Pine Tree with tiered faceted emerald boughs,
 * glowing 3D ornament cubes, golden star topper & 3D wrapped gift boxes at the base!
 */
export function drawLowPolyHolidayTree(ctx, sx, sy, scale, pal, timeSec = 0, lighting = 'day') {
  const u = (scale * 1.55) / 30.0;
  const faces = [];
  const trunk = [110, 68, 38];
  const pineDark = [28, 88, 56];
  const pineMid = [38, 114, 68];
  const pineLight = [54, 138, 82];
  const gold = [255, 218, 82];
  const orbCols = [
    [232, 58, 62],
    [255, 212, 74],
    [110, 212, 248],
    [250, 244, 228],
  ];
  const night = lighting === 'moonlit';

  // Trunk & 3 stacked low-poly emerald pine tiers
  pushBox(faces, matT(0, 4.5, 0), 4.6, 9.0, 4.6, trunk);
  pushPyramid(faces, matT(0, 7.5, 0), 21.5, 16.5, 21.5, pineDark, 0, 0);
  pushPyramid(faces, matT(0, 17.5, 0), 16.5, 14.5, 16.5, pineMid, 0, 0);
  pushPyramid(faces, matT(0, 26.5, 0), 11.4, 12.2, 11.4, pineLight, 0, 0);

  // Gleaming 3D golden star crystal topper!
  const starPulse = 0.85 + 0.15 * Math.sin(timeSec * 4.2);
  const starM = matMul(matT(0, 39.8, 0), matRY(timeSec * 0.45));
  pushCrystal(faces, starM, 3.6, 4.2, 3.6, gold);

  // Twinkling 3D faceted ornament cubes nested around the 3 bough tiers
  const tiers = [
    { y: 12.5, r: 8.6, n: 6 },
    { y: 21.8, r: 6.4, n: 5 },
    { y: 30.2, r: 4.0, n: 4 },
  ];
  let idx = 0;
  for (const tr of tiers) {
    for (let k = 0; k < tr.n; k++) {
      const a = (k / tr.n) * TAU + tr.y * 0.13;
      const ox = Math.cos(a) * tr.r;
      const oz = Math.sin(a) * tr.r;
      const col = orbCols[idx % orbCols.length];
      const twinkle = 0.55 + 0.45 * Math.sin(timeSec * 4.2 + idx * 1.3);
      pushBox(faces, matT(ox, tr.y, oz), 1.9, 1.9, 1.9, col, {
        emissive: (night ? 0.85 : 0.45) * twinkle,
        depthBias: 1.4,
      });
      idx++;
    }
  }

  // 3 colorful wrapped 3D gift cubes with ribbons tucked around the tree trunk
  const gifts = [
    { x: -6.8, z: 5.5, w: 4.8, h: 4.0, col: [218, 56, 62], rib: [255, 214, 78] },
    { x: 6.4, z: 5.0, w: 4.4, h: 4.8, col: [66, 134, 214], rib: [250, 244, 232] },
    { x: 0.2, z: 8.2, w: 5.0, h: 3.4, col: [242, 186, 64], rib: [210, 52, 58] },
  ];
  for (const g of gifts) {
    pushBox(faces, matT(g.x, g.h * 0.5, g.z), g.w, g.h, g.w, g.col);
    pushBox(faces, matT(g.x, g.h * 0.5, g.z), g.w + 0.35, g.h + 0.25, 0.9, g.rib, { depthBias: 0.7 });
    pushBox(faces, matT(g.x, g.h * 0.5, g.z), 0.9, g.h + 0.25, g.w + 0.35, g.rib, { depthBias: 0.7 });
  }

  ctx.save();
  ctx.fillStyle = 'rgba(20, 32, 30, 0.26)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.6, u * 11.8, u * 11.8 * SIN_P * 0.72, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, {
    edged: true,
    edgeAlpha: 0.54,
    lanternCamPos: xfPt(starM, [0, 0, 0]),
    lanternStrength: (night ? 0.75 : 0.35) * starPulse,
  });
  ctx.restore();
}

/**
 * True Low-Poly 3D Doorstep Snowman with stacked faceted snow cubes, carrot pyramid nose,
 * crimson scarf, twig arms & 3D charcoal top hat!
 */
export function drawLowPolySnowman(ctx, sx, sy, scale, pal, lighting = 'day') {
  const u = (scale * 1.48) / 30.0;
  const faces = [];
  const snow = [244, 249, 255];
  const coal = [34, 38, 46];
  const carrot = [238, 124, 42];
  const scarf = [212, 48, 56];
  const scarfTrim = [250, 232, 198];
  const wood = [106, 68, 38];
  const hatDark = [42, 46, 54];

  // Face gently forward-right toward camera
  const root = matRY(-0.35);
  pushBox(faces, matMul(root, matT(0, 4.6, 0)), 10.6, 9.2, 10.6, snow, { topX: 0.88, topZ: 0.88 });
  pushBox(faces, matMul(root, matT(0, 12.6, 0)), 8.2, 7.6, 8.2, snow, { topX: 0.88, topZ: 0.88 });
  pushBox(faces, matMul(root, matT(0, 19.6, 0)), 6.4, 6.4, 6.4, snow, { topX: 0.90, topZ: 0.90 });

  // Crimson scarf wrap + dangling tail
  pushBox(faces, matMul(root, matT(0, 16.4, 0)), 7.4, 1.8, 7.4, scarf, { depthBias: 0.8 });
  pushBox(faces, matMul(root, matT(3.2, 13.8, 2.2)), 1.5, 4.8, 1.8, scarf, { depthBias: 1.0 });
  pushBox(faces, matMul(root, matT(3.2, 11.2, 2.2)), 1.6, 1.0, 1.9, scarfTrim, { depthBias: 1.1 });

  // Coal buttons, eyes & crisp 3D orange carrot pyramid nose!
  for (const by of [11.2, 13.6]) {
    pushBox(faces, matMul(root, matT(4.2, by, 0)), 0.7, 1.1, 1.1, coal, { depthBias: 1.4 });
  }
  for (const side of [-1, 1]) {
    pushBox(faces, matMul(root, matT(3.3, 20.6, side * 1.5)), 0.6, 1.1, 1.0, coal, { depthBias: 1.8 });
    // Angled twig arms
    const armM = matMul(root, matMul(matT(0, 14.0, side * 4.4), matRX(side * 0.55)));
    pushBox(faces, matMul(armM, matT(0, 0, side * 3.0)), 0.9, 0.9, 6.2, wood);
  }
  pushPyramid(
    faces,
    matMul(root, matMul(matT(3.2, 19.3, 0), matRZ(-Math.PI * 0.5))),
    1.5,
    3.8,
    1.5,
    carrot,
    0,
    0
  );

  // Charcoal top hat with crimson ribbon
  pushBox(faces, matMul(root, matT(0, 23.0, 0)), 8.8, 1.1, 8.8, hatDark);
  pushBox(faces, matMul(root, matT(0, 24.1, 0)), 6.0, 1.2, 6.0, scarf, { depthBias: 0.6 });
  pushBox(faces, matMul(root, matT(0, 26.8, 0)), 5.8, 4.4, 5.8, hatDark, { topX: 1.06, topZ: 1.06 });

  ctx.save();
  ctx.fillStyle = 'rgba(24, 38, 52, 0.26)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.4, u * 6.4, u * 6.4 * SIN_P * 0.72, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.50 });
  ctx.restore();
}

/**
 * Twinkling Low-Poly 3D Christmas Lights draped across landscape pine, oak, willow & apple trees!
 */
export function drawLowPolyTreeHolidayLights(ctx, sx, sy, scale, pal, obj, timeSec = 0, night = false) {
  const s = scale * (obj.scale ?? 1);
  const isPine = obj.assetId === 'tree_pine';
  const isApple = obj.assetId === 'tree_apple';
  const bulbCols = ['#ffe36e', '#ff5b57', '#6be89c', '#7ad8ff', '#fff3c4'];
  const seedNum = (obj.position[0] * 17.3 + obj.position[1] * 31.7) * 0.1;

  const tiers = isPine
    ? [
        { yOff: -s * 2.15, halfW: s * 0.52, sag: s * 0.14, n: 4 },
        { yOff: -s * 1.42, halfW: s * 0.86, sag: s * 0.18, n: 5 },
        { yOff: -s * 0.76, halfW: s * 1.14, sag: s * 0.22, n: 6 },
      ]
    : isApple
    ? [
        { yOff: -s * 1.48, halfW: s * 0.72, sag: s * 0.18, n: 5 },
        { yOff: -s * 0.96, halfW: s * 0.88, sag: s * 0.20, n: 6 },
      ]
    : [
        { yOff: -s * 2.10, halfW: s * 0.92, sag: s * 0.20, n: 5 },
        { yOff: -s * 1.42, halfW: s * 1.24, sag: s * 0.24, n: 7 },
      ];

  ctx.save();
  ctx.lineCap = 'round';
  let bulbIdx = Math.abs(Math.floor(seedNum * 13));

  for (const tr of tiers) {
    // Subtle dark festive garland cord draped across the low-poly facets
    ctx.strokeStyle = night ? 'rgba(14, 24, 32, 0.55)' : 'rgba(26, 40, 30, 0.36)';
    ctx.lineWidth = Math.max(0.75, s * 0.045);
    ctx.beginPath();
    for (let i = 0; i < tr.n; i++) {
      const f = tr.n === 1 ? 0.5 : i / (tr.n - 1);
      const bx = sx + (f * 2 - 1) * tr.halfW;
      const by = sy + tr.yOff + Math.sin(f * Math.PI) * tr.sag;
      i === 0 ? ctx.moveTo(bx, by) : ctx.lineTo(bx, by);
    }
    ctx.stroke();

    // Faceted glowing crystal diamond bulbs!
    for (let i = 0; i < tr.n; i++) {
      const f = tr.n === 1 ? 0.5 : i / (tr.n - 1);
      const bx = sx + (f * 2 - 1) * tr.halfW;
      const by = sy + tr.yOff + Math.sin(f * Math.PI) * tr.sag + s * 0.05;
      const col = bulbCols[bulbIdx % bulbCols.length];
      const pulse = 0.68 + 0.32 * Math.sin(timeSec * 3.8 + bulbIdx * 1.37 + seedNum);
      const r = Math.max(1.85, s * 0.115);

      if (night) {
        ctx.globalAlpha = 0.26 * pulse;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(bx, by, r * 2.4, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = Math.min(1, (night ? 0.96 : 0.88) * pulse);
      ctx.fillStyle = col;
      ctx.strokeStyle = 'rgba(28, 22, 26, 0.52)';
      ctx.lineWidth = Math.max(0.55, r * 0.24);
      ctx.beginPath();
      ctx.moveTo(bx, by - r * 1.25);
      ctx.lineTo(bx + r * 0.92, by);
      ctx.lineTo(bx, by + r * 1.25);
      ctx.lineTo(bx - r * 0.92, by);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      bulbIdx++;
    }
  }
  ctx.restore();
}

/**
 * Jolly Low-Poly 3D Roaming Santa Claus — exact same human scale (`u = (scale * 1.52) / 30`)
 * as our Artazen farmers! Crimson fur-trimmed coat, gold belt buckle, fluffy 3D beard,
 * bouncing pom-pom hat, stuffed toy sack bursting with gifts & merry wave when paused!
 */
export function drawLowPolySanta(ctx, sx, sy, scale, pal, st = {}, opts = {}) {
  const { lighting = 'day', timeSec = 0 } = opts;
  const facing = st.facing ?? 1;
  const walking = Boolean(st.walking);
  const headingRad = st.screenHeading != null ? st.screenHeading : ((facing >= 0 ? 270 : 90) + 90) * (Math.PI / 180);
  const u = (scale * 1.52) / 30.0;
  const t = st.walkCycle || timeSec * 5.0;
  const bob = walking ? Math.abs(Math.sin(t)) * 1.25 : Math.sin(timeSec * 2.4) * 0.3;
  const faces = [];

  const red = [208, 42, 48];
  const redDark = [166, 30, 36];
  const fur = [248, 246, 242];
  const belt = [38, 34, 36];
  const buckle = [246, 202, 68];
  const boot = [34, 30, 34];
  const skin = [246, 204, 174];
  const cheek = [234, 126, 120];
  const darkEye = [30, 22, 18];
  const sack = [146, 98, 54];
  const sackDark = [116, 74, 40];

  const root = matMul(matT(0, bob, 0), matRY(-headingRad));
  const pelvis = matMul(root, matT(0, 9.4, 0));

  // Jolly round crimson coat + fluffy white hem, center trim, black belt & gold buckle
  pushBox(faces, matMul(pelvis, matT(0, 0.8, 0)), 6.6, 3.8, 8.4, red);
  const torso = matMul(pelvis, matT(0, 2.5, 0));
  pushBox(faces, matMul(torso, matT(0, 2.6, 0)), 6.8, 6.4, 8.6, red, { botX: 1.12, botZ: 1.12 });
  pushBox(faces, matMul(torso, matT(0, -1.0, 0)), 7.7, 1.35, 9.7, fur, { depthBias: 0.7 });
  pushBox(faces, matMul(torso, matT(3.55, 2.4, 0)), 0.75, 5.8, 1.65, fur, { depthBias: 1.0 });
  pushBox(faces, matMul(torso, matT(0.15, 0.6, 0)), 7.4, 1.35, 9.2, belt, { depthBias: 1.1 });
  pushBox(faces, matMul(torso, matT(3.92, 0.6, 0)), 0.55, 1.65, 2.1, buckle, { depthBias: 1.5 });

  // Plump brown toy sack slung over Santa's back with colorful 3D presents peeking out!
  const sackM = matMul(torso, matMul(matT(-4.8, 3.2, 0), matRZ(0.24)));
  pushBox(faces, sackM, 5.6, 7.6, 6.8, sack, { topX: 0.78, topZ: 0.82, botX: 1.12, botZ: 1.1 });
  pushBox(faces, matMul(sackM, matT(0, 3.9, 0)), 4.2, 1.1, 5.2, sackDark);
  pushBox(faces, matMul(sackM, matT(-0.6, 5.2, -1.2)), 2.2, 2.2, 2.2, [64, 178, 96]);
  pushBox(faces, matMul(sackM, matT(0.6, 5.4, 1.3)), 2.0, 2.4, 2.0, [246, 204, 68]);

  // Rosy face + big sculpted 3D white beard & mustache + bent Santa cap with pom-pom!
  const head = matMul(torso, matT(0.2, 6.2, 0));
  pushBox(faces, matMul(head, matT(0, 4.5, 0)), 8.4, 8.6, 9.0, skin, { topX: 0.92, topZ: 0.92 });
  // Big fluffy beard & mustache
  pushBox(faces, matMul(head, matT(2.9, 0.6, 0)), 4.6, 5.2, 8.2, fur, { botX: 0.72, botZ: 0.68, depthBias: 1.4 });
  pushBox(faces, matMul(head, matT(4.5, 2.7, 0)), 1.4, 1.5, 5.8, fur, { depthBias: 2.0 });
  pushBox(faces, matMul(head, matT(4.65, 3.7, 0)), 1.0, 1.05, 1.25, cheek, { depthBias: 2.1 });
  for (const side of [-1, 1]) {
    pushBox(faces, matMul(head, matT(4.32, 3.4, side * 2.9)), 0.55, 1.2, 1.6, cheek, { depthBias: 1.9 });
    pushBox(faces, matMul(head, matT(4.38, 4.9, side * 2.0)), 0.55, 1.75, 1.6, darkEye, { depthBias: 2.2 });
    pushBox(faces, matMul(head, matT(4.55, 6.1, side * 2.0)), 0.45, 0.65, 2.1, fur, { depthBias: 2.2 });
  }
  // White fur hat brim + tilted red cone + bouncing pom-pom!
  pushBox(faces, matMul(head, matT(0, 8.6, 0)), 9.6, 2.1, 10.2, fur);
  const hatBounce = Math.sin(timeSec * 5.2) * 0.12;
  pushPyramid(faces, matMul(head, matT(0, 9.4, 0)), 8.2, 7.6, 8.6, red, -3.4, 0);
  pushBox(faces, matMul(head, matT(-3.6, 16.6 + hatBounce * 3, 0)), 2.5, 2.5, 2.5, fur);

  // Arms (merry wave when paused!)
  for (const side of [-1, 1]) {
    const wave = !walking && side === 1 ? 2.15 + Math.sin(timeSec * 6.8) * 0.35 : walking ? -side * Math.cos(t) * 0.44 : 0.1;
    const armM = matMul(torso, matMul(matT(0, 4.6, side * 5.0), matRZ(wave)));
    pushBox(faces, matMul(armM, matT(0, -1.9, 0)), 3.2, 3.8, 3.2, redDark);
    pushBox(faces, matMul(armM, matT(0, -4.1, 0)), 3.4, 1.1, 3.4, fur);
    pushBox(faces, matMul(armM, matT(0, -5.5, 0)), 2.2, 2.1, 2.2, belt);
  }

  // Legs + black winter boots
  for (let li = 0; li < 2; li++) {
    const side = li ? 1 : -1;
    const ph = t + li * Math.PI;
    const hipSwing = walking ? Math.sin(ph) * 0.42 : 0;
    const kneeBend = walking ? -Math.max(0, Math.cos(ph - 0.25)) * 0.52 - 0.05 : -0.04;
    const hipM = matMul(pelvis, matMul(matT(0, -0.3, side * 2.1), matRZ(hipSwing)));
    pushBox(faces, matMul(hipM, matT(0, -2.1, 0)), 3.5, 4.3, 3.5, red);
    const kneeM = matMul(hipM, matMul(matT(0, -4.1, 0), matRZ(kneeBend)));
    pushBox(faces, matMul(kneeM, matT(0, -1.9, 0)), 3.1, 3.9, 3.1, redDark);
    pushBox(faces, matMul(kneeM, matT(0.5, -4.5, 0)), 4.6, 2.3, 3.1, boot);
  }

  ctx.save();
  ctx.fillStyle = 'rgba(20, 30, 38, 0.28)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.4, u * 6.0, u * 6.0 * SIN_P * 0.72, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.54 });

  // Merry twinkling sparkles when Santa pauses to greet the farm!
  if (!walking) {
    const ink = pal?.ink || '#1d2b20';
    for (let k = 0; k < 3; k++) {
      const p = (timeSec * 0.75 + k * 0.33) % 1;
      const fx = sx + Math.sin(p * TAU + k * 2.1) * u * 7.2;
      const fy = sy - u * (24 + p * 12);
      const a = Math.sin(p * Math.PI) * 0.92;
      if (a <= 0.05) continue;
      ctx.save();
      ctx.translate(fx, fy);
      ctx.globalAlpha = a;
      ctx.fillStyle = k === 0 ? '#ffe066' : k === 1 ? '#ff5e66' : '#7ae89a';
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.55, u * 0.35);
      const r = u * 2.1;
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
  }
  ctx.restore();
}

/**
 * True World-Scale Low-Poly 3D Flying Santa Sleigh & Prancing Reindeer Team!
 * Santa inside the sleigh uses the EXACT same human unit scale (`u = (scale * 1.52) / 30`)
 * as our ground farmers, and lives in 3D world space so zooming stays locked to his sky spot!
 */
export function drawLowPolySleighAndReindeer(ctx, sx, sy, scale, pal, timeSec = 0, lighting = 'day', dir = 1, opts = {}) {
  const { santaSeated = true, parked = false, pitch: extraPitch = 0, boarding = false } = opts;
  const u = (scale * 1.52) / 30.0;
  const headingRad = dir >= 0 ? 0.0 : Math.PI;
  const faces = [];

  const red = [208, 38, 46];
  const redDark = [154, 24, 32];
  const gold = [248, 206, 74];
  const fur = [248, 246, 242];
  const skin = [246, 204, 174];
  const darkEye = [30, 22, 18];
  const deerBrown = [138, 86, 48];
  const deerTan = [184, 134, 86];
  const antler = [226, 208, 172];
  const rudolphRed = [255, 58, 58];
  const giftCols = [
    [66, 174, 96],
    [72, 140, 222],
    [248, 198, 66],
  ];

  // When parked on the snow, rest runners flush on the ground (`y = 0`) with zero sky bob!
  const bob = parked ? 1.8 : Math.sin(timeSec * 3.1) * 1.6;
  const pitch = parked ? 0 : Math.sin(timeSec * 2.4) * 0.05 + extraPitch;
  const root = matMul(matT(0, bob, 0), matMul(matRY(-headingRad), matRZ(pitch)));

  // ---- 1. FACETED 3D CRIMSON SLEIGH WITH GOLD RUNNERS ----
  for (const side of [-1, 1]) {
    // Swept gold runners + upright stanchions
    pushBox(faces, matMul(root, matT(0, -1.5, side * 6.2)), 25.0, 1.3, 1.2, gold);
    pushBox(faces, matMul(root, matMul(matT(13.2, 0.8, side * 6.2), matRZ(0.62))), 5.2, 1.3, 1.2, gold);
    pushBox(faces, matMul(root, matT(-7.5, 1.4, side * 6.2)), 1.3, 4.8, 1.2, gold);
    pushBox(faces, matMul(root, matT(7.0, 1.4, side * 6.2)), 1.3, 4.8, 1.2, gold);
  }
  // Sleigh hull, curled front prow, high backrest & gold trim
  pushBox(faces, matMul(root, matT(0, 5.2, 0)), 21.5, 5.2, 12.6, red, { botX: 0.88, botZ: 0.86 });
  pushBox(faces, matMul(root, matT(0, 8.1, 0)), 22.4, 1.1, 13.4, gold, { depthBias: 0.5 });
  pushBox(faces, matMul(root, matT(-9.8, 10.6, 0)), 3.2, 7.2, 12.6, redDark);
  pushBox(faces, matMul(root, matMul(matT(10.6, 8.6, 0), matRZ(-0.35))), 3.4, 5.4, 12.2, red);
  // Plush crimson velvet bench seat (visible when Santa steps out to wander!)
  pushBox(faces, matMul(root, matT(1.8, 8.2, 0)), 7.8, 1.8, 10.4, redDark, { depthBias: 0.2 });
  // Stacked 3D wrapped gifts behind Santa
  pushBox(faces, matMul(root, matT(-6.6, 10.4, -2.5)), 4.6, 4.6, 4.6, giftCols[0]);
  pushBox(faces, matMul(root, matT(-6.2, 10.8, 2.4)), 4.4, 5.2, 4.4, giftCols[1]);
  pushBox(faces, matMul(root, matT(-5.4, 14.4, -0.2)), 4.0, 3.8, 4.0, giftCols[2]);

  // ---- 2. HUMAN-SCALE 3D SANTA SEATED IN SLEIGH (OMITTED WHILE OUT WANDERING!) ----
  if (santaSeated) {
    const santa = matMul(root, matT(2.2, 8.6, 0));
    pushBox(faces, matMul(santa, matT(0, 3.2, 0)), 6.6, 6.4, 8.4, red);
    pushBox(faces, matMul(santa, matT(3.4, 3.2, 0)), 0.7, 5.6, 1.6, fur, { depthBias: 1.0 });
    const sHead = matMul(santa, matT(0.2, 6.6, 0));
    pushBox(faces, matMul(sHead, matT(0, 4.4, 0)), 8.2, 8.4, 8.8, skin, { topX: 0.92, topZ: 0.92 });
    pushBox(faces, matMul(sHead, matT(2.8, 0.7, 0)), 4.5, 4.8, 7.8, fur, { botX: 0.72, botZ: 0.68, depthBias: 1.4 });
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(sHead, matT(4.25, 4.8, side * 1.9)), 0.55, 1.65, 1.5, darkEye, { depthBias: 2.2 });
    }
    pushBox(faces, matMul(sHead, matT(0, 8.4, 0)), 9.4, 2.0, 10.0, fur);
    pushPyramid(faces, matMul(sHead, matT(0, 9.2, 0)), 8.0, 7.2, 8.4, red, -3.2, 0);
    pushBox(faces, matMul(sHead, matT(-3.4, 16.0, 0)), 2.4, 2.4, 2.4, fur);
    // Waving right arm + left arm holding reins!
    const waveArm = matMul(santa, matMul(matT(0.4, 5.4, 4.8), matRZ(2.15 + Math.sin(timeSec * 6.5) * 0.34)));
    pushBox(faces, matMul(waveArm, matT(0, -2.5, 0)), 3.0, 5.2, 3.0, redDark);
    pushBox(faces, matMul(waveArm, matT(0, -5.2, 0)), 2.3, 2.0, 2.3, [34, 30, 34]);
    const reinArm = matMul(santa, matMul(matT(0.6, 5.0, -4.8), matRZ(0.85)));
    pushBox(faces, matMul(reinArm, matT(0, -2.5, 0)), 3.0, 5.2, 3.0, redDark);
  }

  // ---- 3. THREE 3D LOW-POLY REINDEER (PRANCING IN FLIGHT, STANDING CALMLY ON SNOW!) ----
  let rudolphNoseCam = null;
  for (let r = 0; r < 3; r++) {
    const rxOff = 24.5 + r * 17.5;
    const gallop = timeSec * (parked ? (boarding ? 5.2 : 1.6) : 8.2) + r * 1.25;
    const rBob = parked ? (boarding ? Math.abs(Math.sin(gallop)) * 0.65 : Math.sin(gallop) * 0.18) : Math.sin(gallop) * 1.85;
    const rPitch = parked ? (boarding ? Math.sin(gallop) * 0.05 : 0) : Math.cos(gallop) * 0.14;
    const deerY = parked ? 5.4 + rBob : 6.2 + rBob;
    const deerM = matMul(root, matMul(matT(rxOff, deerY, (r === 1 ? -1.4 : r === 2 ? 1.4 : 0)), matRZ(rPitch)));
    // Body + tan belly + harness band
    pushBox(faces, deerM, 10.4, 5.2, 5.2, deerBrown, { topX: 0.94 });
    pushBox(faces, matMul(deerM, matT(0.8, 0.2, 0)), 1.6, 5.5, 5.6, red, { depthBias: 0.6 });
    // Neck + head + snout + antlers (gently bobbing/grazing when parked!)
    const headNod = parked ? Math.sin(timeSec * 1.9 + r * 1.7) * 0.09 : 0;
    const dHead = matMul(deerM, matMul(matT(5.4, 4.4, 0), matRZ(-0.18 + headNod)));
    pushBox(faces, matMul(dHead, matT(-0.6, -1.6, 0)), 3.2, 4.2, 3.2, deerBrown);
    pushBox(faces, matMul(dHead, matT(1.4, 1.4, 0)), 5.4, 4.0, 4.0, deerBrown);
    pushBox(faces, matMul(dHead, matT(4.4, 0.8, 0)), 2.2, 2.4, 2.6, deerTan);
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(dHead, matT(2.6, 2.0, side * 2.05)), 0.5, 1.1, 0.6, darkEye, { depthBias: 1.5 });
      pushBox(faces, matMul(dHead, matMul(matT(0.2, 4.8, side * 1.6), matRX(side * 0.35))), 0.9, 4.2, 0.9, antler);
      pushBox(faces, matMul(dHead, matMul(matT(1.2, 5.8, side * 2.4), matRZ(-0.45))), 0.75, 2.4, 0.75, antler);
    }
    // Leader Rudolph's glowing ruby nose!
    if (r === 2) {
      pushBox(faces, matMul(dHead, matT(5.8, 1.1, 0)), 1.7, 1.7, 1.7, rudolphRed, { emissive: 1.0, depthBias: 2.2 });
      rudolphNoseCam = xfPt(dHead, [5.8, 1.1, 0]);
    }
    // Animated prancing legs in flight, calm stance (with occasional pawing) on snow!
    for (const lx of [3.4, -3.4]) {
      for (const lz of [-1.7, 1.7]) {
        const legAng = parked
          ? (boarding ? Math.sin(gallop + (lx > 0 ? 0 : Math.PI)) * 0.28 : (lx > 0 && lz > 0 ? Math.sin(timeSec * 1.6 + r) * 0.08 : 0))
          : Math.sin(gallop + (lx > 0 ? 0 : Math.PI) + (lz > 0 ? 0.3 : 0)) * 0.68;
        const legM = matMul(deerM, matMul(matT(lx, -2.4, lz), matRZ(legAng)));
        pushBox(faces, matMul(legM, matT(0, -2.4, 0)), 1.5, 5.0, 1.5, deerBrown);
      }
    }
  }

  // Project sleigh/reindeer rein anchors for golden reins + starlight trail
  const reinStart = xfPt(root, [10.0, 9.2, 0]);
  const reinEnd = xfPt(root, [62.0, 9.5, 0]);
  const trailStart = xfPt(root, [-14.0, 5.0, 0]);

  ctx.save();
  if (!parked) {
    // Sparkling faceted diamond starlight trail behind the flying sleigh!
    for (let k = 1; k <= 12; k++) {
      const tx = sx + trailStart[0] * u - dir * k * u * 7.5;
      const ty = sy - trailStart[1] * u + Math.sin(timeSec * 4.5 + k) * u * 2.6;
      const a = Math.max(0, 1 - k / 13) * 0.88;
      const r = Math.max(1.2, u * (2.6 - k * 0.14));
      ctx.globalAlpha = a;
      ctx.fillStyle = k % 2 === 0 ? '#ffe87c' : '#d8f4ff';
      ctx.beginPath();
      ctx.moveTo(tx, ty - r * 1.25);
      ctx.lineTo(tx + r, ty);
      ctx.lineTo(tx, ty + r * 1.25);
      ctx.lineTo(tx - r, ty);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Golden reins connecting sleigh to the reindeer team
  ctx.strokeStyle = 'rgba(255, 224, 118, 0.85)';
  ctx.lineWidth = Math.max(1.0, u * 0.75);
  ctx.beginPath();
  ctx.moveTo(sx + reinStart[0] * u, sy - reinStart[1] * u);
  ctx.lineTo(sx + reinEnd[0] * u, sy - reinEnd[1] * u);
  ctx.stroke();

  flushFaces(ctx, faces, sx, sy, u, lighting, {
    edged: true,
    edgeAlpha: 0.52,
    lanternCamPos: rudolphNoseCam,
    lanternStrength: 0.65,
  });

  // Soft warm glow halo right around Rudolph's nose!
  if (rudolphNoseCam) {
    const rx = sx + rudolphNoseCam[0] * u;
    const ry = sy - rudolphNoseCam[1] * u;
    const glowR = Math.max(4, u * 6.5);
    const g = ctx.createRadialGradient(rx, ry, 0, rx, ry, glowR);
    g.addColorStop(0, 'rgba(255, 78, 72, 0.78)');
    g.addColorStop(1, 'rgba(255, 78, 72, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(rx, ry, glowR, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Faceted 3D Low-Poly Carved Jack-o'-Lantern with flickering glowing triangle eyes & grin!
 */
export function drawLowPolyJackOLantern(
  ctx,
  sx,
  sy,
  scale,
  pal,
  timeSec = 0,
  phase = 0,
  lighting = 'day',
  facingYaw = null
) {
  const u = (scale * 1.45) / 30.0;
  const faces = [];
  const flick = 0.78 + 0.22 * Math.sin(timeSec * 8.4 + phase * 3.1);
  const pumpkin = [232, 116, 32];
  const stem = [76, 112, 48];
  const glow = [255, 218, 86];

  // Face outward toward the viewer / cottage front path (defaulting to front-facing screen-south!)
  const yaw = Number.isFinite(facingYaw) ? facingYaw : -Math.PI * 0.5 + Math.sin(phase) * 0.14;
  const root = matRY(yaw);
  pushBox(faces, matMul(root, matT(0, 4.4, 0)), 9.6, 8.2, 9.6, pumpkin, { topX: 0.84, topZ: 0.84, botX: 0.86, botZ: 0.86 });
  pushBox(faces, matMul(root, matMul(matT(0, 9.2, 0), matRZ(0.18))), 2.2, 2.8, 2.2, stem);
  // Glowing carved triangle eyes & grin facing cleanly outward!
  for (const side of [-1, 1]) {
    pushBox(faces, matMul(root, matT(4.7, 5.4, side * 2.0)), 0.6, 1.8, 1.7, glow, { emissive: flick, depthBias: 1.8 });
  }
  pushBox(faces, matMul(root, matT(4.75, 2.8, 0)), 0.6, 1.4, 4.8, glow, { emissive: flick, depthBias: 1.8 });

  ctx.save();
  ctx.fillStyle = 'rgba(24, 18, 28, 0.26)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.4, u * 5.6, u * 5.6 * SIN_P * 0.72, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, {
    edged: true,
    edgeAlpha: 0.55,
    lanternCamPos: xfPt(root, [5.0, 4.2, 0]),
    lanternStrength: 0.55 * flick,
  });
  ctx.restore();
}

/**
 * Playful hovering Low-Poly 3D Bedsheet Ghost!
 */
export function drawLowPolyGhost(ctx, sx, sy, scale, pal, timeSec = 0, phase = 0, lighting = 'day') {
  const u = (scale * 1.48) / 30.0;
  const hover = Math.sin(timeSec * 2.8 + phase) * 2.4;
  const sway = Math.sin(timeSec * 1.9 + phase) * 0.14;
  const faces = [];
  const sheet = [242, 246, 255];
  const eye = [34, 28, 48];

  const root = matMul(matT(0, 6.2 + hover, 0), matMul(matRY(-0.3 + sway), matRZ(sway * 0.6)));
  pushBox(faces, matMul(root, matT(0, 4.5, 0)), 8.2, 11.2, 8.2, sheet, { topX: 0.76, topZ: 0.76, botX: 1.24, botZ: 1.24, emissive: 0.28 });
  pushBox(faces, matMul(root, matT(0, 11.4, 0)), 6.6, 5.2, 6.6, sheet, { topX: 0.82, topZ: 0.82, emissive: 0.28 });
  for (const side of [-1, 1]) {
    pushBox(faces, matMul(root, matT(3.5, 10.6, side * 1.5)), 0.5, 1.8, 1.3, eye, { depthBias: 1.8 });
    const armM = matMul(root, matMul(matT(1.4, 6.8, side * 4.4), matRZ(0.85 + Math.sin(timeSec * 4 + side) * 0.2)));
    pushBox(faces, matMul(armM, matT(0, -1.8, 0)), 2.2, 4.2, 2.2, sheet, { emissive: 0.24 });
  }

  ctx.save();
  ctx.fillStyle = 'rgba(20, 18, 36, 0.20)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.5, u * 5.2, u * 5.2 * SIN_P * 0.68, 0, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 0.90;
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.42 });
  ctx.restore();
}

/**
 * Low-Poly 3D Roaming Halloween Troupe: Zombies, Witches & Skeletons!
 * Same human unit scale (`u = (scale * 1.52) / 30`) as our Artazen farmers.
 * Supports roaming, silly spooky antics (`spooky_random`) & occasional farm helping (`helping_farm`)!
 */
export function drawLowPolyHalloweenVisitor(ctx, sx, sy, scale, pal, kind = 'zombie', st = {}, opts = {}) {
  const { lighting = 'day', timeSec = 0 } = opts;
  const facing = st.facing ?? 1;
  const walking = Boolean(st.walking);
  const helping = st.action === 'helping_farm';
  const spookyAntic = !walking && !helping;
  const headingRad = st.screenHeading != null ? st.screenHeading : ((facing >= 0 ? 270 : 90) + 90) * (Math.PI / 180);
  const u = (scale * 1.52) / 30.0;
  const t = st.walkCycle || timeSec * (kind === 'zombie' ? 3.8 : 5.4);
  const faces = [];

  const darkEye = [26, 18, 30];
  const bob = walking
    ? Math.abs(Math.sin(t)) * (kind === 'zombie' ? 1.55 : 1.15)
    : helping
    ? -Math.max(0, Math.sin(timeSec * 4.8)) * 1.05
    : Math.sin(timeSec * 3.2) * 0.45;
  const lurchRoll = kind === 'zombie' ? Math.sin(t) * (walking ? 0.16 : 0.10) : 0;
  const root = matMul(matT(0, bob, 0), matMul(matRY(-headingRad), matRX(lurchRoll)));
  const pelvis = matMul(root, matT(0, 9.4, 0));

  if (kind === 'zombie') {
    const zSkin = [132, 166, 114];
    const zSkinDark = [98, 128, 86];
    const shirt = [112, 124, 108];
    const pants = [66, 82, 102];
    const boot = [68, 52, 42];
    const hair = [48, 54, 46];

    pushBox(faces, matMul(pelvis, matT(0, 0.8, 0)), 5.8, 3.6, 7.6, pants);
    const lean = helping ? -0.30 : -0.18 + Math.sin(t) * 0.06;
    const torso = matMul(pelvis, matMul(matT(0, 2.5, 0), matRZ(lean)));
    pushBox(faces, matMul(torso, matT(0, 2.6, 0)), 5.6, 5.6, 7.4, shirt);
    pushBox(faces, matMul(torso, matT(2.9, 1.9, 0)), 0.55, 4.0, 4.4, pants, { depthBias: 0.7 });
    // Tattered patch on torso
    pushBox(faces, matMul(torso, matT(3.15, 3.4, -1.6)), 0.45, 1.6, 1.8, zSkinDark, { depthBias: 1.0 });

    const headTilt = spookyAntic ? Math.sin(timeSec * 3.5) * 0.28 : 0.14;
    const head = matMul(torso, matMul(matT(0.3, 6.2, 0), matRX(headTilt)));
    pushBox(faces, matMul(head, matT(0, 4.6, 0)), 8.4, 8.6, 9.0, zSkin, { topX: 0.92, topZ: 0.92 });
    pushBox(faces, matMul(head, matT(0, 8.6, 0)), 8.6, 1.6, 9.2, hair);
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(head, matT(4.35, 4.8, side * 2.1)), 0.55, 1.8, 1.7, darkEye, { depthBias: 2.2 });
      pushBox(faces, matMul(head, matT(4.55, 4.9, side * 2.1)), 0.3, 0.65, 0.65, [218, 245, 128], { emissive: 0.6, depthBias: 2.5 });
    }
    pushBox(faces, matMul(head, matT(4.38, 2.4, 0)), 0.5, 1.1, 3.2, zSkinDark, { depthBias: 2.0 });

    // Classic outstretched shambling zombie arms!
    for (const side of [-1, 1]) {
      const armAng = helping
        ? 0.68 + side * Math.sin(timeSec * 4.8) * 0.36
        : 1.38 + Math.sin(t + side * 0.9) * 0.16;
      const armM = matMul(torso, matMul(matT(0, 4.5, side * 4.5), matRZ(armAng)));
      pushBox(faces, matMul(armM, matT(0, -1.9, 0)), 2.9, 3.8, 2.9, shirt);
      pushBox(faces, matMul(armM, matT(0, -5.0, 0)), 2.0, 3.5, 2.0, zSkin);
    }
    for (let li = 0; li < 2; li++) {
      const side = li ? 1 : -1;
      const ph = t + li * Math.PI;
      const hipSwing = walking ? Math.sin(ph) * 0.38 : 0;
      const hipM = matMul(pelvis, matMul(matT(0, -0.3, side * 2.0), matRZ(hipSwing)));
      pushBox(faces, matMul(hipM, matT(0, -2.1, 0)), 3.3, 4.3, 3.3, pants);
      const kneeM = matMul(hipM, matMul(matT(0, -4.1, 0), matRZ(-0.12)));
      pushBox(faces, matMul(kneeM, matT(0, -1.9, 0)), 2.9, 3.9, 2.9, pants);
      pushBox(faces, matMul(kneeM, matT(0.5, -4.5, 0)), 4.4, 2.2, 2.9, boot);
    }
  } else if (kind === 'witch') {
    const cloak = [48, 30, 74];
    const cloakTrim = [142, 82, 206];
    const hatCol = [34, 22, 52];
    const buckle = [248, 198, 66];
    const skin = [232, 214, 206];
    const hair = [44, 26, 62];
    const broomWood = [122, 76, 38];
    const straw = [232, 184, 72];

    const lean = helping ? -0.24 : 0;
    const torso = matMul(root, matMul(matT(0, 9.6, 0), matRZ(lean)));
    // Flared witch cloak & purple sash
    pushBox(faces, matMul(torso, matT(0, -0.4, 0)), 7.2, 12.6, 8.8, cloak, { topX: 0.72, topZ: 0.76, botX: 1.24, botZ: 1.22 });
    pushBox(faces, matMul(torso, matT(0, 1.4, 0)), 6.6, 1.4, 8.0, cloakTrim, { depthBias: 0.8 });
    for (let li = 0; li < 2; li++) {
      const side = li ? 1 : -1;
      const stride = walking ? Math.sin(t + li * Math.PI) * 1.4 : 0;
      pushBox(faces, matMul(root, matT(stride, 1.5, side * 2.0)), 4.2, 2.8, 2.8, hatCol);
    }

    const head = matMul(torso, matT(0.2, 6.8, 0));
    pushBox(faces, matMul(head, matT(0, 4.4, 0)), 7.8, 8.2, 8.4, skin, { topX: 0.92, topZ: 0.92 });
    // Full 360° raven-plum witch hair: crown cap under brim + layered flowing back hair + framing side locks!
    const hairHi = [64, 38, 88];
    // Seamless crown cap tucked right under hat brim (zero pale gaps from back or sides)
    pushBox(faces, matMul(head, matT(-0.2, 7.65, 0)), 8.4, 1.5, 9.2, hair, { topX: 0.95, topZ: 0.95 });
    // Full back hair panel overlapping cleanly with left & right side locks
    pushBox(faces, matMul(head, matT(-3.75, 3.6, 0)), 2.9, 9.6, 10.2, hair, { botX: 1.16, botZ: 1.06 });
    // Flowing layered lower back hair wave draping gracefully over her cloak shoulders
    pushBox(faces, matMul(head, matMul(matT(-4.45, -1.35, 0), matRZ(0.14))), 2.6, 4.2, 9.6, hairHi, {
      topX: 0.92,
      botX: 1.18,
      botZ: 0.88,
      depthBias: 0.25,
    });
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(head, matT(-0.75, 3.6, side * 4.45)), 6.2, 9.4, 1.9, hair, { botX: 0.86 });
      pushBox(faces, matMul(head, matT(1.5, 4.5, side * 4.4)), 2.4, 6.8, 1.55, hairHi, { botX: 0.72, depthBias: 0.35 });
    }
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(head, matT(4.05, 4.6, side * 1.9)), 0.5, 1.75, 1.55, darkEye, { depthBias: 2.2 });
      pushBox(faces, matMul(head, matT(4.25, 4.9, side * 1.75)), 0.28, 0.55, 0.55, [214, 152, 255], { emissive: 0.6, depthBias: 2.5 });
    }
    // Tall iconic crooked pointed 3D witch hat with purple band & gold buckle!
    pushBox(faces, matMul(head, matT(0, 8.4, 0)), 14.4, 1.2, 14.4, hatCol);
    pushBox(faces, matMul(head, matT(0, 9.5, 0)), 7.8, 1.6, 7.8, cloakTrim, { depthBias: 0.6 });
    pushBox(faces, matMul(head, matT(4.05, 9.5, 0)), 0.5, 1.7, 2.0, buckle, { depthBias: 1.2 });
    pushPyramid(faces, matMul(head, matT(0, 10.2, 0)), 7.4, 11.4, 7.4, hatCol, -3.4, 0);

    // Arms + wooden 3D broomstick!
    for (const side of [-1, 1]) {
      const swing =
        helping
          ? 0.65 + side * Math.sin(timeSec * 5.2) * 0.34
          : spookyAntic && side === 1
          ? 1.25 + Math.sin(timeSec * 6.0) * 0.35
          : side === 1
          ? 0.45
          : walking
          ? -side * Math.cos(t) * 0.36
          : 0.1;
      const armM = matMul(torso, matMul(matT(0.2, 4.6, side * 4.5), matRZ(swing)));
      pushBox(faces, matMul(armM, matT(0, -2.2, 0)), 2.8, 4.4, 2.8, cloak);
      pushBox(faces, matMul(armM, matT(0, -4.8, 0)), 1.9, 2.0, 1.9, skin);
      if (side === 1) {
        if (opts.broomParked) {
          // Her main broomstick is parked on the meadow, so she carries a sparkling star-tipped magic wand!
          const wandM = matMul(armM, matMul(matT(0.6, -4.6, 0.3), matRZ(-swing * 0.4 + 0.55)));
          pushBox(faces, matMul(wandM, matT(0, 3.2, 0)), 0.9, 8.2, 0.9, broomWood);
          pushBox(faces, matMul(wandM, matT(0, 7.8, 0)), 2.1, 2.1, 2.1, [242, 198, 255], {
            emissive: 0.72,
            depthBias: 1.4,
          });
        } else {
          const broomM = matMul(armM, matMul(matT(0.6, -4.2, 0.4), matRZ(-swing * 0.6 + 0.18)));
          pushBox(faces, matMul(broomM, matT(0, 2.0, 0)), 1.2, 20.5, 1.2, broomWood);
          pushPyramid(faces, matMul(broomM, matT(0, -10.8, 0)), 4.6, 5.4, 4.6, straw, 0, 0);
        }
      }
    }
  } else {
    // Crisp Ivory-White 3D Low-Poly Skeleton with articulated skull, ribcage bars & rattling strut!
    const bone = [244, 240, 228];
    const boneShade = [212, 204, 188];
    const spine = [44, 42, 48];

    const rattle = spookyAntic ? Math.sin(timeSec * 10.5) * 0.14 : 0;
    pushBox(faces, matMul(pelvis, matT(0, 0.6, 0)), 4.6, 2.6, 6.8, bone);
    const lean = helping ? -0.28 : 0;
    const torso = matMul(pelvis, matMul(matT(0, 2.4, 0), matMul(matRZ(lean), matRY(rattle))));
    // Dark inner spine + 3 crisp ivory ribcage bars!
    pushBox(faces, matMul(torso, matT(0, 2.8, 0)), 2.2, 6.0, 2.4, spine);
    for (const ry of [1.1, 2.8, 4.5]) {
      pushBox(faces, matMul(torso, matT(0.3, ry, 0)), 4.6, 0.95, 6.6, bone, { depthBias: 0.7 });
    }
    // Faceted 3D skull with dark eye sockets & jaw
    const head = matMul(torso, matMul(matT(0.15, 6.2, 0), matRY(rattle * 1.4)));
    pushBox(faces, matMul(head, matT(0, 4.8, 0)), 8.2, 7.6, 8.6, bone, { topX: 0.92, topZ: 0.92 });
    pushBox(faces, matMul(head, matT(1.4, 1.0, 0)), 5.4, 2.2, 5.2, boneShade);
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(head, matT(4.25, 4.8, side * 2.1)), 0.6, 2.1, 2.0, darkEye, { depthBias: 2.2 });
    }
    pushBox(faces, matMul(head, matT(4.25, 2.9, 0)), 0.55, 1.2, 1.1, darkEye, { depthBias: 2.1 });
    pushBox(faces, matMul(head, matT(4.25, 1.1, 0)), 0.5, 0.85, 3.6, darkEye, { depthBias: 2.1 });

    // Thin bony arms & legs
    for (const side of [-1, 1]) {
      const swing = helping
        ? 0.65 + side * Math.sin(timeSec * 5.0) * 0.35
        : spookyAntic
        ? 1.55 + Math.sin(timeSec * 8.5 + side * 1.6) * 0.45
        : walking
        ? -side * Math.cos(t) * 0.58
        : 0.08;
      const armM = matMul(torso, matMul(matT(0, 4.6, side * 4.2), matRZ(swing)));
      pushBox(faces, matMul(armM, matT(0, -3.2, 0)), 1.6, 6.8, 1.6, bone);
    }
    for (let li = 0; li < 2; li++) {
      const side = li ? 1 : -1;
      const ph = t + li * Math.PI;
      const hipSwing = walking ? Math.sin(ph) * 0.52 : spookyAntic ? Math.sin(timeSec * 7.5 + li * Math.PI) * 0.25 : 0;
      const kneeBend = walking ? -Math.max(0, Math.cos(ph - 0.25)) * 0.62 - 0.05 : -0.06;
      const hipM = matMul(pelvis, matMul(matT(0, -0.3, side * 1.9), matRZ(hipSwing)));
      pushBox(faces, matMul(hipM, matT(0, -2.1, 0)), 1.75, 4.3, 1.75, bone);
      const kneeM = matMul(hipM, matMul(matT(0, -4.1, 0), matRZ(kneeBend)));
      pushBox(faces, matMul(kneeM, matT(0, -1.9, 0)), 1.65, 3.9, 1.65, bone);
      pushBox(faces, matMul(kneeM, matT(0.6, -4.4, 0)), 3.8, 1.4, 2.0, boneShade);
    }
  }

  ctx.save();
  ctx.fillStyle = 'rgba(20, 18, 30, 0.28)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.4, u * 5.4, u * 5.4 * SIN_P * 0.72, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.55 });

  // Floating emotes: rare farm-helping sparkles OR goofy spooky antics!
  if (!walking) {
    const ink = pal?.ink || '#1d2b20';
    for (let k = 0; k < 2; k++) {
      const p = (timeSec * 0.85 + k * 0.5 + (st.phase || 0)) % 1;
      const ex = sx + Math.sin(p * TAU + k * 2.0) * u * 5.2;
      const ey = sy - u * (22 + p * 11);
      const a = Math.sin(p * Math.PI) * 0.92;
      if (a <= 0.05) continue;
      ctx.save();
      ctx.translate(ex, ey);
      ctx.globalAlpha = a;
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.55, u * 0.34);
      const r = u * 2.0;
      if (helping) {
        // Golden-emerald harvest helper sparkle!
        ctx.fillStyle = k === 0 ? '#76e88e' : '#ffd866';
      } else if (kind === 'witch') {
        ctx.fillStyle = k === 0 ? '#c482ff' : '#ffe078';
      } else if (kind === 'zombie') {
        ctx.fillStyle = k === 0 ? '#9be074' : '#d2f0a8';
      } else {
        ctx.fillStyle = k === 0 ? '#f4f0e4' : '#ffb86c';
      }
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.75, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.75, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.restore();
}

/**
 * World-Space, Human-Scale Low-Poly 3D Flying Witch on a Broomstick!
 */
export function drawLowPolySkyWitch(
  ctx,
  sx,
  sy,
  scale,
  pal,
  timeSec = 0,
  lighting = 'day',
  dir = -1,
  opts = {}
) {
  const { witchSeated = true, parked = false, pitch = 0 } = opts;
  const u = (scale * 1.52) / 30.0;
  const headingRad = dir >= 0 ? 0.0 : Math.PI;
  const bob = parked ? 0 : Math.sin(timeSec * 3.4) * 1.8;
  const tilt = parked ? 0.04 : Math.sin(timeSec * 2.2) * 0.07 + pitch * 0.35;
  const faces = [];

  const broomWood = [118, 72, 36];
  const straw = [232, 184, 72];
  const cloak = [48, 30, 74];
  const cloakTrim = [148, 86, 212];
  const hatCol = [34, 22, 52];
  const buckle = [248, 198, 66];
  const skin = [232, 214, 206];
  const hair = [44, 26, 62];
  const hairHi = [64, 38, 88];
  const darkEye = [26, 18, 30];

  const root = matMul(matT(0, bob, 0), matMul(matRY(-headingRad), matRZ(tilt)));
  // Broomstick + bundled straw bristles (parks neatly on the grass when the Witch steps off!)
  pushBox(faces, matMul(root, matT(2.0, 2.0, 0)), 34.0, 1.5, 1.5, broomWood);
  pushBox(faces, matMul(root, matT(-12.2, 2.0, 0)), 1.6, 2.4, 2.4, cloakTrim);
  pushPyramid(faces, matMul(root, matMul(matT(-15.5, 2.0, 0), matRZ(Math.PI * 0.5))), 5.2, 8.8, 5.2, straw, 0, 0);

  if (witchSeated) {
    // Seated human-scale Witch with flowing raven-plum side & back hair, sash & crooked hat!
    pushBox(faces, matMul(root, matT(1.5, 8.0, 0)), 6.6, 10.2, 8.0, cloak, { topX: 0.72, topZ: 0.76, botX: 1.18, botZ: 1.18 });
    pushBox(faces, matMul(root, matT(1.5, 8.8, 0)), 6.2, 1.4, 7.6, cloakTrim, { depthBias: 0.7 });
    const head = matMul(root, matT(2.0, 14.0, 0));
    pushBox(faces, matMul(head, matT(0, 4.2, 0)), 7.6, 7.8, 8.2, skin, { topX: 0.92, topZ: 0.92 });
    // Full 360° raven-plum hair: crown cap + wind-swept layered back hair + lush side locks!
    pushBox(faces, matMul(head, matT(-0.2, 7.35, 0)), 8.2, 1.4, 9.0, hair, { topX: 0.95, topZ: 0.95 });
    pushBox(faces, matMul(head, matMul(matT(-3.85, 3.4, 0), matRZ(0.16))), 2.8, 9.2, 9.8, hair, {
      botX: 1.2,
      botZ: 1.05,
    });
    pushBox(faces, matMul(head, matMul(matT(-5.3, -0.6, 0), matRZ(0.32))), 2.6, 4.2, 9.0, hairHi, {
      botX: 1.25,
      botZ: 0.85,
      depthBias: 0.25,
    });
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(head, matT(-0.75, 3.4, side * 4.35)), 6.0, 9.0, 1.9, hair, { botX: 0.86 });
      pushBox(faces, matMul(head, matT(1.4, 4.2, side * 4.3)), 2.2, 6.2, 1.5, hairHi, { botX: 0.72, depthBias: 0.35 });
      pushBox(faces, matMul(head, matT(3.95, 4.4, side * 1.85)), 0.48, 1.65, 1.5, darkEye, { depthBias: 2.2 });
      pushBox(faces, matMul(head, matT(4.15, 4.65, side * 1.7)), 0.26, 0.5, 0.5, [214, 152, 255], { emissive: 0.6, depthBias: 2.5 });
    }
    pushBox(faces, matMul(head, matT(0, 8.0, 0)), 14.0, 1.2, 14.0, hatCol);
    pushBox(faces, matMul(head, matT(0, 9.0, 0)), 7.6, 1.5, 7.6, cloakTrim);
    pushBox(faces, matMul(head, matT(3.95, 9.0, 0)), 0.45, 1.6, 1.9, buckle, { depthBias: 1.2 });
    pushPyramid(faces, matMul(head, matT(0, 9.8, 0)), 7.2, 10.6, 7.2, hatCol, -3.2, 0);
  }

  ctx.save();
  if (parked) {
    ctx.fillStyle = 'rgba(20, 14, 34, 0.24)';
    ctx.beginPath();
    ctx.ellipse(sx, sy + u * 0.5, u * 16.5, u * 4.8, 0, 0, TAU);
    ctx.fill();
  } else {
    const trailStart = xfPt(root, [-20.0, 2.0, 0]);
    for (let s = 1; s <= 10; s++) {
      const tx = sx + trailStart[0] * u - dir * s * u * 6.5;
      const ty = sy - trailStart[1] * u + Math.sin(timeSec * 5 + s) * u * 2.4;
      const a = Math.max(0, 1 - s / 11) * 0.85;
      const r = Math.max(1.2, u * (2.4 - s * 0.14));
      ctx.globalAlpha = a;
      ctx.fillStyle = s % 2 === 0 ? '#ffe076' : '#c896ff';
      ctx.beginPath();
      ctx.moveTo(tx, ty - r * 1.2);
      ctx.lineTo(tx + r, ty);
      ctx.lineTo(tx, ty + r * 1.2);
      ctx.lineTo(tx - r, ty);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.54 });
  ctx.restore();
}

/**
 * Human-Scale Low-Poly 3D Visiting Townsfolk shopping at the Farm Stand!
 * Carries a kraft paper shopping bag with farm goodies after buying, and an umbrella in rain!
 */
export function drawLowPolyVillager(ctx, sx, sy, scale, pal, st = {}, opts = {}) {
  const { lighting = 'day', timeSec = 0 } = opts;
  const v = st.villager || {
    coat: [96, 146, 114],
    shirt: [244, 236, 222],
    pants: [64, 72, 86],
    skin: [216, 162, 126],
    hair: [44, 30, 26],
    hat: [188, 78, 62],
    hatStyle: 'beret',
    bagColor: [218, 176, 118],
    umbrellaColor: [214, 82, 74],
  };
  const u = (scale * 1.50) / 30.0;
  const headingRad = st.screenHeading ?? (st.facing < 0 ? Math.PI : 0);
  const walking = Boolean(st.walking);
  const sitting = Boolean(st.sitting);
  const fishing = Boolean(st.fishing);
  const pettingDog = Boolean(st.pettingDog);
  const dancing = Boolean(st.dancing || st.phase === 'dancing');
  const wc = st.walkCycle ?? timeSec * 5.8;
  const danceT = timeSec * 6.4 + (st.slot || 0) * 2.1;
  const bob = sitting
    ? Math.sin(timeSec * 2.0) * 0.18
    : dancing
      ? Math.abs(Math.sin(danceT)) * 1.65
      : walking
        ? Math.abs(Math.sin(wc)) * 1.05
        : Math.sin(timeSec * 2.3) * 0.22;
  const faces = [];

  const isBurglar = Boolean(st.isBurglar);
  const sneaking = Boolean(st.sneaking);
  const running = Boolean(st.running);
  const darkEye = [28, 22, 18];
  const boot = isBurglar ? [14, 14, 18] : [74, 48, 32];
  const blush = [232, 134, 136];
  const benchSit = sitting && !st.picnicking;
  const benchBackFacing = Boolean(opts.benchBackFacing);
  const sitDrop = sitting ? (st.picnicking ? -5.8 : -3.8) : 0;
  const seatBackX = benchSit ? -2.0 : 0;
  const leanPitch =
    running
      ? -0.32
      : sneaking
      ? -0.24
      : pettingDog && !st.steppedInPoop
      ? -0.22
      : benchSit
      ? 0.14
      : dancing
      ? Math.sin(danceT * 0.5) * 0.14
      : 0;
  const danceSpinYaw = dancing ? Math.sin(danceT * 0.5) * 0.45 : 0;
  const root = matMul(
    matT(0, bob + sitDrop, 0),
    matMul(matRY(-(headingRad + danceSpinYaw)), matMul(matT(seatBackX, 0, 0), matRZ(leanPitch)))
  );

  // Legs (bent forward cleanly when sitting on a bench or picnic blanket!)
  for (const side of [-1, 1]) {
    if (sitting) {
      const hipM = matMul(root, matT(0.6, 8.2, side * 2.3));
      // Horizontal thighs resting forward across the seat + calves hanging cleanly off the front lip
      pushBox(faces, matMul(hipM, matT(2.6, 0.2, 0)), 5.4, 2.8, 3.0, v.pants);
      if (st.picnicking) {
        pushBox(faces, matMul(hipM, matT(5.0, -0.4, -side * 0.8)), 3.2, 2.4, 2.9, boot);
      } else if (!benchBackFacing) {
        pushBox(faces, matMul(hipM, matT(5.1, -2.2, 0)), 2.8, 4.4, 2.9, v.pants);
        pushBox(faces, matMul(hipM, matT(5.5, -4.6, 0)), 3.6, 2.0, 3.1, boot);
      }
    } else {
      const swing = walking ? Math.sin(wc + (side < 0 ? 0 : Math.PI)) * 0.52 : 0;
      const hipM = matMul(root, matMul(matT(0, 8.8, side * 2.2), matRZ(swing)));
      pushBox(faces, matMul(hipM, matT(0, -3.4, 0)), 3.2, 6.2, 3.2, v.pants);
      pushBox(faces, matMul(hipM, matT(0.4, -7.2, 0)), 3.8, 2.2, 3.3, boot);
    }
  }
  // Coat / Sweater torso + shirt collar
  const torso = matMul(root, matT(0, 12.6, 0));
  pushBox(faces, torso, 6.2, 7.6, 7.8, v.coat, { botX: 1.06, botZ: 1.06 });
  pushBox(faces, matMul(torso, matT(2.9, 2.5, 0)), 0.9, 2.2, 3.4, v.shirt, { depthBias: 0.7 });

  // Head + face + full 360° hair (crown, back, side locks & front bangs) + townsfolk hat
  const head = matMul(root, matT(0.1, 16.6, 0));
  const hairLight = v.hair.map((c) => Math.min(255, Math.round(c * 1.16 + 10)));
  pushBox(faces, matMul(head, matT(0, 4.2, 0)), 7.6, 7.8, 8.0, v.skin, { topX: 0.92, topZ: 0.92 });
  // Full crown hair cap covering top from back all the way past front hairline (+3.8)
  pushBox(faces, matMul(head, matT(-0.1, 7.65, 0)), 8.3, 1.85, 8.6, v.hair, {
    topX: 0.94,
    topZ: 0.94,
    depthBias: 0.35,
  });
  // Back hair slab
  pushBox(faces, matMul(head, matT(-3.45, 4.7, 0)), 2.1, 6.2, 8.5, v.hair, { depthBias: 0.3 });
  // Side framing hair / temples on both sides + eyes & blush (or classic black bandit eye mask for Night Burglar!)
  if (isBurglar) {
    // Classic wrap-around matte-black bandit domino eye mask + crisp white eye slits & shifty pupils!
    pushBox(faces, matMul(head, matT(0.15, 4.55, 0)), 8.25, 2.25, 8.55, [12, 14, 18], { depthBias: 1.9 });
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(head, matT(4.32, 4.62, side * 1.85)), 0.36, 1.05, 1.55, [246, 248, 255], {
        depthBias: 2.4,
        emissive: 0.35,
      });
      pushBox(faces, matMul(head, matT(4.52, 4.58, side * 1.75)), 0.24, 0.72, 0.65, [18, 20, 26], {
        depthBias: 2.7,
      });
    }
  } else {
    for (const side of [-1, 1]) {
      pushBox(faces, matMul(head, matT(-0.7, 5.75, side * 4.15)), 5.6, 3.3, 0.9, v.hair, { depthBias: 0.35 });
      pushBox(faces, matMul(head, matT(3.9, 4.5, side * 1.85)), 0.45, 1.5, 1.35, darkEye, { depthBias: 2.0 });
      pushBox(faces, matMul(head, matT(3.85, 3.0, side * 2.7)), 0.35, 0.95, 1.15, blush, { depthBias: 1.8 });
    }
  }
  // Sculpted side-swept forehead bangs (visible from front, 3/4, and profile!)
  pushBox(faces, matMul(head, matMul(matT(3.85, 7.15, -1.1), matRX(-0.12))), 1.05, 1.55, 4.8, v.hair, {
    depthBias: 1.2,
  });
  pushBox(faces, matMul(head, matMul(matT(3.85, 7.25, 2.35), matRX(0.10))), 0.95, 1.30, 2.8, hairLight, {
    depthBias: 1.2,
  });
  if (v.hatStyle === 'beret') {
    // Soft solid beret that sits into the hairline (no hollow "lid" rim floating above the crown).
    const beret = matMul(head, matMul(matT(-0.35, 8.15, 0.15), matRZ(0.12)));
    pushBox(faces, beret, 9.0, 1.15, 9.2, v.hat, { topX: 1.02, topZ: 1.02, depthBias: 1.35 }); // band seals hair
    pushBox(faces, matMul(beret, matT(-0.35, 1.55, 0.2)), 8.6, 2.55, 8.8, v.hat, {
      topX: 0.78,
      topZ: 0.78,
      botX: 1.04,
      botZ: 1.04,
      depthBias: 1.45,
    });
    // Tiny folded peak so it reads as a beret, not a flat pancake.
    pushBox(faces, matMul(beret, matT(-2.8, 2.55, 0.1)), 2.4, 0.85, 3.2, v.hat, { depthBias: 1.55 });
  } else if (v.hatStyle === 'sunhat') {
    pushBox(faces, matMul(head, matT(0, 8.05, 0)), 13.0, 1.1, 13.0, v.hat);
    pushBox(faces, matMul(head, matT(0, 9.55, 0)), 7.6, 2.9, 7.8, v.hat, { topX: 0.86, topZ: 0.86 });
    pushBox(faces, matMul(head, matT(0, 8.65, 0)), 7.9, 0.85, 8.1, v.coat, { depthBias: 0.4 });
  } else if (v.hatStyle === 'cap') {
    // Solid crown + brim — crown sits onto hair so the top never reads as an empty hoop.
    pushBox(faces, matMul(head, matT(-0.15, 8.05, 0)), 8.6, 1.05, 8.8, v.hat, { depthBias: 1.3 });
    pushBox(faces, matMul(head, matT(-0.2, 9.35, 0)), 8.2, 2.55, 8.4, v.hat, {
      topX: 0.88,
      topZ: 0.88,
      depthBias: 1.4,
    });
    pushBox(faces, matMul(head, matT(4.05, 7.75, 0)), 4.2, 0.85, 6.8, v.hat, { depthBias: 1.35 });
  } else if (v.hatStyle === 'beanie') {
    pushBox(faces, matMul(head, matT(0, 8.15, 0)), 8.6, 1.1, 8.8, v.hat, { depthBias: 1.3 });
    pushBox(faces, matMul(head, matT(0, 9.55, 0)), 8.2, 3.0, 8.4, v.hat, { topX: 0.82, topZ: 0.82, depthBias: 1.4 });
    pushBox(faces, matMul(head, matT(-0.35, 11.35, 0)), 2.15, 1.9, 2.15, v.shirt, { depthBias: 1.5 });
  } else {
    // Styled sculpted crown volume for hatless townsfolk (e.g. Kenji)
    pushBox(faces, matMul(head, matT(0.45, 8.85, -0.25)), 6.8, 1.2, 7.3, hairLight, {
      topX: 0.86,
      topZ: 0.86,
      depthBias: 0.45,
    });
  }

  // Arms + shopping bag / burglar burlap loot sack (right arm) + umbrella in rain (left arm) + cheerful wave / fishing / petting!
  for (const side of [-1, 1]) {
    const holdBag = side === 1 && st.carryingBag;
    const holdLoot = side === 1 && Boolean(st.carryingLoot);
    const holdMug = side === 1 && Boolean(st.holdingMug) && !holdBag && !holdLoot;
    const holdPie = side === 1 && Boolean(st.holdingPie) && !holdBag && !holdLoot && !holdMug;
    const holdUmb = side === -1 && st.hasUmbrella;
    const waveFreeArm =
      Boolean(st.waving) && !holdUmb && !holdBag && !holdLoot && !holdPie && !holdMug && (side === -1 || st.hasUmbrella);
    const swing = holdUmb
      ? 1.15
      : dancing
      ? 2.15 + Math.sin(danceT + (side < 0 ? 0 : Math.PI)) * 0.48
      : fishing && side === 1
      ? 0.92 + Math.sin(timeSec * 2.4) * 0.08
      : pettingDog && side === 1
      ? 0.88 + Math.sin(timeSec * 6.4) * 0.22
      : sitting
      ? 0.34 + (st.picnicking && side === 1 ? Math.sin(timeSec * 2.8) * 0.14 : 0)
      : waveFreeArm
      ? 2.45 + Math.sin(timeSec * 12.0 + (st.slot || 0) * 2.0) * 0.35
      : holdLoot
      ? 0.48 + Math.sin(wc) * 0.18
      : holdMug
      ? 0.95
      : holdPie
      ? 0.72
      : holdBag
      ? 0.25
      : isBurglar && st.phase === 'robbing'
      ? 0.95 + Math.sin(timeSec * 9.0 + side * 2.1) * 0.32
      : isBurglar && sneaking
      ? 0.65 - Math.sin(wc + (side < 0 ? 0 : Math.PI)) * 0.28
      : running
      ? -Math.sin(wc + (side < 0 ? 0 : Math.PI)) * 0.92
      : walking
      ? -Math.sin(wc + (side < 0 ? 0 : Math.PI)) * 0.22
      : st.phase === 'browsing' && side === 1
      ? 0.55 + Math.sin(timeSec * 3.5) * 0.14
      : 0;
    const armM = matMul(root, matMul(matT(0.2, 15.2, side * 4.8), matRZ(swing)));
    pushBox(faces, matMul(armM, matT(0, -2.5, 0)), 2.7, 5.2, 2.7, v.coat);
    // Burglar wears stealth black gloves!
    pushBox(faces, matMul(armM, matT(0, -5.2, 0)), 2.1, 1.8, 2.1, isBurglar ? [14, 16, 20] : v.skin);

    // Chunky burlap loot sack stuffed with glinting gold coins!
    if (holdLoot) {
      const sackM = matMul(armM, matT(1.5, -7.8, 0.5));
      pushBox(faces, sackM, 5.2, 5.6, 4.6, [168, 134, 86], { topX: 0.65, topZ: 0.65, botX: 1.12, botZ: 1.12 });
      pushBox(faces, matMul(sackM, matT(0, 3.0, 0)), 2.6, 1.1, 2.6, [112, 78, 42]); // tied sack neck
      pushBox(faces, matMul(sackM, matT(0.8, 3.6, 0.4)), 1.5, 1.2, 1.5, [250, 206, 64], { emissive: 0.35 }); // gold glint!
    }
    // Warm golden lattice pie slice from the Village Pie Baker!
    if (holdPie) {
      const pieM = matMul(armM, matT(1.15, -6.6, 0.35));
      pushBox(faces, pieM, 3.4, 1.15, 3.4, [232, 162, 60], { botX: 0.72, botZ: 0.72, depthBias: 1.3 });
      pushBox(faces, matMul(pieM, matT(0, 0.75, 0)), 2.6, 0.45, 2.6, [196, 94, 38], { depthBias: 1.5 });
      pushBox(faces, matMul(pieM, matT(0.2, 1.05, 0)), 0.35, 0.35, 2.8, [244, 198, 110], { depthBias: 1.6 }); // lattice rib
    }
    // Steaming fair cider mug!
    if (holdMug) {
      const mugM = matMul(armM, matT(1.1, -6.4, 0.3));
      pushBox(faces, mugM, 2.4, 2.6, 2.4, [255, 236, 210], { topX: 0.92, topZ: 0.92 });
      pushBox(faces, matMul(mugM, matT(0, 1.0, 0)), 1.9, 0.7, 1.9, [210, 130, 55], { depthBias: 0.8 });
      pushBox(faces, matMul(mugM, matT(1.6, 0.2, 0)), 0.7, 1.4, 0.5, [255, 236, 210]);
    }
    // Cute kraft paper shopping bag with baguette & greens poking out!
    if (holdBag) {
      const bagM = matMul(armM, matT(1.2, -7.8, 0.4));
      pushBox(faces, bagM, 4.4, 5.4, 3.4, v.bagColor);
      pushBox(faces, matMul(bagM, matT(0.8, 3.6, 0.4)), 1.6, 2.6, 1.4, [224, 178, 96]); // baguette
      pushBox(faces, matMul(bagM, matT(-0.8, 3.4, -0.4)), 2.0, 2.2, 1.8, [96, 172, 74]); // leafy greens
    }
    // Colorful Low-Poly 3D rain umbrella!
    if (holdUmb) {
      const umbM = matMul(root, matT(1.8, 27.5, -2.2));
      pushBox(faces, matMul(umbM, matT(0, -6.5, 0)), 0.75, 13.0, 0.75, [76, 56, 40]);
      pushPyramid(faces, matMul(umbM, matT(0, -0.2, 0)), 15.5, 4.4, 15.5, v.umbrellaColor, 0, 0);
    }
  }

  ctx.save();
  if (!(sitting && !st.picnicking)) {
    ctx.fillStyle = pal?.ao || 'rgba(18, 32, 20, 0.22)';
    ctx.beginPath();
    ctx.ellipse(sx, sy + u * 0.4, u * 5.2, u * 5.2 * SIN_P * 0.72, 0, 0, TAU);
    ctx.fill();
  }
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.54 });

  if (opts.quiet) {
    ctx.restore();
    return;
  }
  // Nighttime Burglar crisp reaction badge ("😱!", "😈", "💰", "💦")
  if (isBurglar && st.reactionPopup) {
    const bobB = Math.sin(timeSec * 9.5) * u * 1.1;
    const by = sy - u * 27.2 + bobB;
    const fs = Math.max(10, Math.round(scale * 0.38));
    ctx.save();
    ctx.font = `800 ${fs}px ui-sans-serif, system-ui, sans-serif`;
    const bw = ctx.measureText(st.reactionPopup).width + 10;
    const bh = fs + 6;
    ctx.fillStyle = 'rgba(26, 28, 36, 0.88)';
    ctx.strokeStyle = st.phase === 'robbing' || st.carryingLoot ? '#f2c14e' : '#e05263';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(sx - bw * 0.5, by - bh * 0.5, bw, bh, bh * 0.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(st.reactionPopup, sx, by + 0.5);
    ctx.restore();
  }
  // Cheerful browsing sparkle while admiring Farm Stand wares!
  if (st.phase === 'browsing') {
    const p = (timeSec * 0.9 + (st.slot || 0) * 0.4) % 1;
    const ey = sy - u * (24 + p * 8);
    const a = Math.sin(p * Math.PI) * 0.92;
    if (a > 0.06) {
      ctx.globalAlpha = a;
      ctx.fillStyle = st.carryingBag ? '#ffe375' : '#9ee6b0';
      ctx.strokeStyle = pal?.ink || '#1d2b20';
      ctx.lineWidth = Math.max(0.6, u * 0.36);
      const r = u * 2.1;
      ctx.beginPath();
      ctx.moveTo(sx, ey - r);
      ctx.lineTo(sx + r * 0.8, ey);
      ctx.lineTo(sx, ey + r);
      ctx.lineTo(sx - r * 0.8, ey);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  } else if (dancing) {
    // Joyful floating musical notes while dancing in the Farm Square!
    const p = (timeSec * 0.85 + (st.slot || 0) * 0.42) % 1;
    const ny = sy - u * (24 + p * 8.5);
    const nx = sx + Math.sin(p * Math.PI * 2 + (st.slot || 0)) * u * 2.4;
    const a = Math.sin(p * Math.PI) * 0.94;
    if (a > 0.06) {
      ctx.globalAlpha = a;
      ctx.font = `700 ${Math.max(11, Math.round(scale * 0.48))}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = (st.slot || 0) % 2 === 0 ? '#ffd54f' : '#ff8fb1';
      ctx.strokeStyle = 'rgba(28, 22, 18, 0.72)';
      ctx.lineWidth = Math.max(1.2, u * 0.55);
      const glyph = Math.floor(timeSec * 1.4 + (st.slot || 0) * 3) % 2 === 0 ? '♪' : '♫';
      ctx.strokeText(glyph, nx, ny);
      ctx.fillText(glyph, nx, ny);
      ctx.globalAlpha = 1;
    }
  } else if (pettingDog && !st.steppedInPoop) {
    // Floating happy heart while petting a live farm dog/cat (NEVER after stepping in poop!)
    const p = (timeSec * 0.85 + (st.slot || 0) * 0.35) % 1;
    const hy = sy - u * (23 + p * 7.5);
    const hx = sx + Math.sin(p * Math.PI * 2) * u * 1.8;
    const a = Math.sin(p * Math.PI) * 0.94;
    if (a > 0.06) {
      ctx.globalAlpha = a;
      ctx.font = `${Math.max(10, Math.round(scale * 0.48))}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('💕', hx, hy);
      ctx.globalAlpha = 1;
    }
  } else if (st.gotCider || st.holdingMug || st.gotPie || (st.happyGlow ?? 0) > 0.2) {
    // Warm pie / cider-happy hearts after the fair baker & cider booth!
    const p = (timeSec * 0.88 + (st.slot || 0) * 0.37) % 1;
    const hy = sy - u * (23.5 + p * 8);
    const hx = sx + Math.sin(p * Math.PI * 2 + (st.slot || 0)) * u * 2.0;
    const a = Math.sin(p * Math.PI) * 0.95 * Math.min(1, st.happyGlow || 0.85);
    if (a > 0.06) {
      ctx.globalAlpha = a;
      ctx.font = `${Math.max(10, Math.round(scale * 0.46))}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(st.holdingMug || st.gotCider ? '🍎' : st.holdingPie ? '🥧' : '💛', hx, hy);
      ctx.globalAlpha = 1;
    }
  } else if (st.waving) {
    // Friendly waving bubble when greeting a nearby farmer on the road!
    const bobW = Math.sin(timeSec * 6.0 + (st.slot || 0) * 2) * u * 1.1;
    const bx = sx + (st.facing || 1) * u * 3.0;
    const by = sy - u * 27.0 + bobW;
    ctx.globalAlpha = 0.96;
    ctx.fillStyle = '#fffdf4';
    ctx.strokeStyle = pal?.ink || '#1d2b20';
    ctx.lineWidth = Math.max(0.7, u * 0.36);
    ctx.beginPath();
    ctx.roundRect(bx - u * 3.8, by - u * 2.8, u * 7.6, u * 4.8, u * 2.0);
    ctx.fill();
    ctx.stroke();
    // Friendly golden greeting star inside bubble
    ctx.fillStyle = '#f0a832';
    const r = u * 1.35;
    ctx.beginPath();
    ctx.moveTo(bx, by - u * 0.4 - r);
    ctx.lineTo(bx + r * 0.85, by - u * 0.4);
    ctx.lineTo(bx, by - u * 0.4 + r);
    ctx.lineTo(bx - r * 0.85, by - u * 0.4);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Low-Poly 3D Checkered Meadow Picnic Blanket + Woven Wicker Picnic Basket + Fresh Fruit!
 * Placed exclusively in open grass clearings (never on paths) while a visitor picnics!
 */
export function drawLowPolyPicnicBlanket(ctx, sx, sy, scale, pal, opts = {}) {
  const { lighting = 'day' } = opts;
  const u = (scale * 1.48) / 30.0;
  const faces = [];

  const cream = [248, 240, 224];
  const crimson = [196, 62, 58];
  const rose = [226, 134, 126];
  const wicker = [196, 148, 86];
  const wickerDark = [154, 110, 58];
  const appleRed = [214, 54, 52];
  const lemonGold = [244, 212, 92];
  const bread = [216, 168, 92];

  const root = matRY(0.32);

  // Soft blanket drop shadow
  ctx.save();
  ctx.fillStyle = pal?.ao || 'rgba(18, 32, 20, 0.22)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 1.0, u * 26.5, u * 25.5 * SIN_P * 0.74, 0.08, 0, TAU);
  ctx.fill();

  // 4×4 checkered gingham blanket lying flat on the grass!
  const tile = 9.4;
  for (let gx = 0; gx < 4; gx++) {
    for (let gz = 0; gz < 4; gz++) {
      const cx = (gx - 1.5) * tile;
      const cz = (gz - 1.5) * tile;
      const col = (gx + gz) % 2 === 0 ? crimson : gx % 2 === 0 ? rose : cream;
      pushBox(faces, matMul(root, matT(cx, 0.45, cz)), tile - 0.15, 0.75, tile - 0.15, col);
    }
  }

  // Woven wicker picnic basket sitting cleanly on the front-right corner of the blanket
  const basketM = matMul(root, matMul(matT(9.2, 0.9, 6.2), matRY(-0.35)));
  pushBox(faces, matMul(basketM, matT(0, 3.0, 0)), 9.6, 5.8, 6.8, wicker, { topX: 1.06, topZ: 1.06 });
  pushBox(faces, matMul(basketM, matT(0, 6.1, 0)), 10.4, 1.0, 7.4, wickerDark);
  // Arched handle over the wicker basket
  pushBox(faces, matMul(basketM, matT(0, 8.6, 3.2)), 1.2, 4.4, 1.0, wickerDark);
  pushBox(faces, matMul(basketM, matT(0, 8.6, -3.2)), 1.2, 4.4, 1.0, wickerDark);
  pushBox(faces, matMul(basketM, matT(0, 10.5, 0)), 1.2, 1.0, 7.2, wickerDark);

  // Fresh red apples, rustic baguette & golden lemonade pitcher on the blanket!
  pushBox(faces, matMul(root, matT(-7.6, 2.0, 7.5)), 2.4, 2.4, 2.4, appleRed, { topX: 0.85, topZ: 0.85 });
  pushBox(faces, matMul(root, matT(-4.8, 1.9, 9.2)), 2.2, 2.2, 2.2, appleRed, { topX: 0.85, topZ: 0.85 });
  pushBox(faces, matMul(root, matMul(matT(-1.5, 1.8, 8.2), matRY(0.45))), 6.8, 1.9, 2.2, bread);
  pushBox(faces, matMul(root, matT(4.5, 3.2, -7.2)), 3.2, 4.8, 3.2, lemonGold, { topX: 0.78, topZ: 0.78 });

  if (opts.romantic && !opts.stargaze) {
    // Romantic Lovers Picnic centerpiece: ceramic bud vase with blooming red & blush roses!
    pushBox(faces, matMul(root, matT(0, 2.3, 0)), 2.6, 3.4, 2.6, [242, 236, 224], { topX: 0.72, topZ: 0.72 });
    pushBox(faces, matMul(root, matT(-0.9, 4.5, 0.4)), 2.1, 2.0, 2.1, [224, 52, 92]);
    pushBox(faces, matMul(root, matT(0.9, 4.8, -0.4)), 2.0, 2.0, 2.0, [255, 136, 174]);
    pushBox(faces, matMul(root, matT(0, 5.2, 0.2)), 1.9, 1.9, 1.9, [242, 74, 114]);
  }

  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.50 });

  if (opts.stargaze) {
    // Soft twinkling stars hovering just above the night blanket!
    const twinkle = opts.timeSec ?? 0;
    for (let s = 0; s < 7; s++) {
      const ang = s * 0.95 + 0.2;
      const rad = u * (10 + (s % 3) * 4.2);
      const px = sx + Math.cos(ang) * rad * 0.72;
      const py = sy - u * (8 + (s % 4) * 3.1) + Math.sin(twinkle * 2.1 + s) * u * 0.55;
      const a = 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(twinkle * 3.4 + s * 1.7));
      const r = u * (0.55 + (s % 2) * 0.35);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = s % 3 === 0 ? '#fff8d6' : s % 3 === 1 ? '#dce9ff' : '#ffe6f2';
      ctx.beginPath();
      ctx.moveTo(px, py - r);
      ctx.lineTo(px + r * 0.28, py - r * 0.28);
      ctx.lineTo(px + r, py);
      ctx.lineTo(px + r * 0.28, py + r * 0.28);
      ctx.lineTo(px, py + r);
      ctx.lineTo(px - r * 0.28, py + r * 0.28);
      ctx.lineTo(px - r, py);
      ctx.lineTo(px - r * 0.28, py - r * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();
}

/**
 * Single folding lawn chair at a screen point (square cocoa sitters, etc.).
 */
export function drawLowPolyLawnChair(ctx, sx, sy, scale, pal, opts = {}) {
  const { lighting = 'day', heading = 0 } = opts;
  const u = (scale * 1.92) / 30.0;
  const faces = [];
  const chairWood = [118, 78, 42];
  const chairCanvas = lighting === 'moonlit' ? [64, 78, 148] : [92, 118, 156];
  const chairTrim = [214, 196, 148];
  const root = matRY(heading);
  ctx.save();
  ctx.fillStyle = pal?.ao || 'rgba(18, 32, 20, 0.22)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.6, u * 7.2, u * 6.4 * SIN_P * 0.72, 0, 0, TAU);
  ctx.fill();
  pushLowPolyLawnChair(faces, root, 0, 0, chairWood, chairCanvas, chairTrim);
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.46 });
  ctx.restore();
}

/**
 * Folding lawn chair for nighttime stargaze dates (seat + tilted back + armrests + legs).
 */
function pushLowPolyLawnChair(faces, root, lx, lz, wood, canvas, trim) {
  const chair = matMul(root, matT(lx, 0, lz));
  // Seat cushion
  pushBox(faces, matMul(chair, matT(0, 4.1, 0.6)), 8.4, 1.35, 8.0, canvas);
  // Tilted backrest
  pushBox(
    faces,
    matMul(chair, matMul(matT(0, 9.2, -3.15), matRX(-0.42))),
    8.2,
    9.4,
    1.15,
    canvas
  );
  // Frame rails / armrests
  pushBox(faces, matMul(chair, matT(-4.55, 6.4, 0.2)), 1.05, 1.1, 7.8, wood);
  pushBox(faces, matMul(chair, matT(4.55, 6.4, 0.2)), 1.05, 1.1, 7.8, wood);
  pushBox(faces, matMul(chair, matT(-4.55, 7.15, 0.2)), 1.35, 0.75, 8.2, trim);
  pushBox(faces, matMul(chair, matT(4.55, 7.15, 0.2)), 1.35, 0.75, 8.2, trim);
  // Legs
  const legY = 1.85;
  const legH = 3.6;
  for (const [lx2, lz2] of [
    [-3.6, 3.1],
    [3.6, 3.1],
    [-3.6, -2.6],
    [3.6, -2.6],
  ]) {
    pushBox(faces, matMul(chair, matT(lx2, legY, lz2)), 1.05, legH, 1.05, wood);
  }
}

/**
 * Low-Poly nighttime stargazing setup — roomy indigo blanket, two lawn chairs side-by-side,
 * cocoa thermos & lantern between them for rare dating/partners meadow stargaze moments!
 */
export function drawLowPolyStargazeBlanket(ctx, sx, sy, scale, pal, opts = {}) {
  const { lighting = 'moonlit', timeSec = 0 } = opts;
  const u = (scale * 1.92) / 30.0;
  const faces = [];

  const indigo = [48, 58, 112];
  const midnight = [28, 34, 72];
  const lilac = [118, 132, 186];
  const cream = [232, 228, 246];
  const copper = [176, 118, 64];
  const copperDark = [128, 78, 40];
  const cocoa = [92, 58, 36];
  const lanternGlass = [255, 214, 128];
  const chairWood = [118, 78, 42];
  const chairCanvas = [64, 78, 148];
  const chairTrim = [214, 196, 148];

  const root = matRY(-0.12);

  ctx.save();
  ctx.fillStyle = pal?.ao || 'rgba(8, 12, 28, 0.36)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 1.15, u * 34.5, u * 31.5 * SIN_P * 0.74, -0.05, 0, TAU);
  ctx.fill();

  // Bigger gingham quilt so two lawn chairs have room to breathe.
  const tile = 11.2;
  for (let gx = 0; gx < 5; gx++) {
    for (let gz = 0; gz < 5; gz++) {
      const cx = (gx - 2) * tile;
      const cz = (gz - 2) * tile;
      const col = (gx + gz) % 2 === 0 ? indigo : gx % 2 === 0 ? midnight : cream;
      pushBox(faces, matMul(root, matT(cx, 0.42, cz)), tile - 0.18, 0.72, tile - 0.18, col);
    }
  }

  // Twin folding lawn chairs, both facing +Z with the sitters.
  pushLowPolyLawnChair(faces, root, -12.2, 1.2, chairWood, chairCanvas, chairTrim);
  pushLowPolyLawnChair(faces, root, 12.2, 1.2, chairWood, chairCanvas, chairTrim);

  // Shared cocoa thermos + tiny brass lantern tucked between the chairs
  const thermosM = matMul(root, matMul(matT(0.2, 0.9, 8.4), matRY(0.35)));
  pushBox(faces, matMul(thermosM, matT(0, 3.4, 0)), 3.2, 6.2, 3.2, copper, { topX: 0.82, topZ: 0.82 });
  pushBox(faces, matMul(thermosM, matT(0, 6.8, 0)), 3.6, 1.0, 3.6, copperDark);
  pushBox(faces, matMul(root, matT(-3.4, 2.4, 8.8)), 2.8, 3.6, 2.8, cocoa, { topX: 0.78, topZ: 0.78 });
  pushBox(faces, matMul(root, matT(3.6, 2.8, -9.2)), 3.0, 4.2, 3.0, [62, 52, 40], { topX: 0.7, topZ: 0.7 });
  pushBox(faces, matMul(root, matT(3.6, 5.6, -9.2)), 2.4, 2.2, 2.4, lanternGlass, { topX: 0.85, topZ: 0.85 });
  pushBox(faces, matMul(root, matT(0.2, 1.15, 0.4)), 5.4, 0.7, 3.4, lilac);

  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.42 });

  for (let s = 0; s < 10; s++) {
    const ang = s * 0.72 + 0.28;
    const rad = u * (12 + (s % 4) * 4.2);
    const px = sx + Math.cos(ang) * rad * 0.72;
    const py = sy - u * (11 + (s % 5) * 3.0) + Math.sin(timeSec * 2.2 + s) * u * 0.5;
    const a = 0.4 + 0.55 * (0.5 + 0.5 * Math.sin(timeSec * 3.6 + s * 1.4));
    const r = u * (0.55 + (s % 3) * 0.3);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = s % 2 === 0 ? '#fff6d0' : '#e8f0ff';
    ctx.beginPath();
    ctx.moveTo(px, py - r);
    ctx.lineTo(px + r * 0.3, py - r * 0.3);
    ctx.lineTo(px + r, py);
    ctx.lineTo(px + r * 0.3, py + r * 0.3);
    ctx.lineTo(px, py + r);
    ctx.lineTo(px - r * 0.3, py + r * 0.3);
    ctx.lineTo(px - r, py);
    ctx.lineTo(px - r * 0.3, py - r * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

/**
 * Soft rising smoke plume for a greenhouse night wind-down circle.
 */
export function drawLowPolySmokePlume(ctx, sx, sy, scale, pal, opts = {}) {
  const { lighting = 'day', timeSec = 0 } = opts;
  const u = (scale * 1.48) / 30.0;
  ctx.save();
  for (let i = 0; i < 7; i++) {
    const drift = Math.sin(timeSec * 1.15 + i * 1.3) * u * (2.2 + i * 0.35);
    const rise = -u * (4 + i * 5.2) + Math.cos(timeSec * 0.9 + i) * u * 0.8;
    const r = u * (3.4 + i * 1.55);
    const a =
      lighting === 'moonlit'
        ? 0.16 + 0.1 * (0.5 + 0.5 * Math.sin(timeSec * 2.1 + i))
        : 0.12 + 0.08 * (0.5 + 0.5 * Math.sin(timeSec * 2.1 + i));
    ctx.globalAlpha = a;
    ctx.fillStyle = i % 2 === 0 ? '#c8c2b6' : '#a8a296';
    ctx.beginPath();
    ctx.ellipse(sx + drift, sy + rise, r * 1.15, r * 0.72, 0.2 + i * 0.08, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Human-Scale Low-Poly 3D Festival Lute Bard (Blossom Lantern Festival)!
 */
export function drawLowPolyLuteBard(ctx, sx, sy, scale, pal, st = {}, opts = {}) {
  const { lighting = 'day', timeSec = 0 } = opts;
  const u = (scale * 1.50) / 30.0;
  const headingRad = st.screenHeading ?? (st.facing < 0 ? Math.PI : 0);
  const walking = Boolean(st.walking);
  const wc = st.walkCycle ?? timeSec * 5.4;
  const bob = walking ? Math.abs(Math.sin(wc)) * 1.1 : Math.sin(timeSec * 3.0) * 0.35;
  const faces = [];

  const emerald = [45, 138, 94];
  const emeraldDark = [30, 102, 68];
  const pink = [245, 155, 181];
  const luteWood = [214, 146, 68];
  const neckWood = [110, 64, 29];
  const skin = [246, 210, 174];
  const boot = [76, 48, 30];
  const darkEye = [28, 22, 18];

  const root = matMul(matT(0, bob, 0), matRY(-headingRad));
  for (const side of [-1, 1]) {
    const swing = walking ? Math.sin(wc + (side < 0 ? 0 : Math.PI)) * 0.48 : 0;
    const hipM = matMul(root, matMul(matT(0, 8.8, side * 2.2), matRZ(swing)));
    pushBox(faces, matMul(hipM, matT(0, -3.4, 0)), 3.2, 6.2, 3.2, [68, 56, 48]);
    pushBox(faces, matMul(hipM, matT(0.4, -7.2, 0)), 3.8, 2.2, 3.3, boot);
  }
  pushBox(faces, matMul(root, matT(0, 12.6, 0)), 6.2, 7.6, 7.8, emerald, { botX: 1.08, botZ: 1.08 });
  pushBox(faces, matMul(root, matMul(matT(3.1, 12.6, 0), matRX(0.35))), 0.8, 6.8, 2.0, pink, { depthBias: 0.9 });
  // 3D wooden lute held across chest!
  const luteM = matMul(root, matMul(matT(4.4, 12.4, 0.8), matRX(-0.42)));
  pushBox(faces, luteM, 2.2, 4.8, 5.4, luteWood, { topZ: 0.72, botZ: 0.72, depthBias: 1.4 });
  pushBox(faces, matMul(luteM, matT(0.2, 3.2, 4.2)), 1.2, 1.3, 5.6, neckWood, { depthBias: 1.5 });

  const head = matMul(root, matT(0.1, 16.6, 0));
  pushBox(faces, matMul(head, matT(0, 4.2, 0)), 7.6, 7.8, 8.0, skin, { topX: 0.92, topZ: 0.92 });
  for (const side of [-1, 1]) {
    pushBox(faces, matMul(head, matT(3.9, 4.5, side * 1.85)), 0.45, 1.5, 1.35, darkEye, { depthBias: 2.0 });
  }
  // Feathered robin cap
  pushBox(faces, matMul(head, matT(0, 8.1, 0)), 9.0, 1.8, 9.2, emeraldDark);
  pushPyramid(faces, matMul(head, matT(-0.6, 9.0, 0)), 7.6, 5.6, 7.6, emeraldDark, -2.4, 0);
  pushBox(faces, matMul(head, matMul(matT(-3.4, 12.2, 2.2), matRZ(-0.55))), 1.2, 4.6, 1.6, pink);

  for (const side of [-1, 1]) {
    const strum = side === 1 ? Math.sin(timeSec * 8.0) * 0.25 : 0;
    const armM = matMul(root, matMul(matT(1.2, 14.8, side * 4.6), matRZ(0.85 + strum)));
    pushBox(faces, matMul(armM, matT(0, -2.4, 0)), 2.6, 5.0, 2.6, emeraldDark);
  }

  ctx.save();
  ctx.fillStyle = pal?.ao || 'rgba(18, 32, 20, 0.22)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.4, u * 5.2, u * 5.2 * SIN_P * 0.72, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.54 });

  // Floating golden music notes!
  for (let k = 0; k < 2; k++) {
    const cyc = (timeSec * 0.55 + k * 0.5) % 1;
    const nx = sx + (st.facing || 1) * (u * 5.0 + Math.sin(timeSec * 3 + k * 2) * u * 2.4);
    const ny = sy - u * (20 + cyc * 14);
    ctx.globalAlpha = Math.sin(cyc * Math.PI);
    ctx.fillStyle = '#ffe375';
    ctx.strokeStyle = pal?.ink || '#1d2b20';
    ctx.lineWidth = Math.max(0.7, u * 0.42);
    ctx.beginPath();
    ctx.arc(nx, ny, u * 1.4, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(nx + u * 1.2, ny);
    ctx.lineTo(nx + u * 1.2, ny - u * 4.0);
    ctx.lineTo(nx + u * 3.2, ny - u * 3.0);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Human-Scale Low-Poly 3D Village Pie Baker (Harvest Moon Feast) carrying a steaming golden pie!
 */
export function drawLowPolyPieBaker(ctx, sx, sy, scale, pal, st = {}, opts = {}) {
  const { lighting = 'day', timeSec = 0 } = opts;
  const u = (scale * 1.50) / 30.0;
  const headingRad = st.screenHeading ?? (st.facing < 0 ? Math.PI : 0);
  const walking = Boolean(st.walking);
  const wc = st.walkCycle ?? timeSec * 5.4;
  const bob = walking ? Math.abs(Math.sin(wc)) * 1.0 : Math.sin(timeSec * 2.2) * 0.22;
  const faces = [];

  const apron = [181, 76, 42];
  const cream = [252, 244, 228];
  const pieCrust = [232, 162, 60];
  const pieFill = [196, 94, 38];
  const skin = [246, 210, 174];
  const darkEye = [28, 22, 18];

  const root = matMul(matT(0, bob, 0), matRY(-headingRad));
  for (const side of [-1, 1]) {
    const swing = walking ? Math.sin(wc + (side < 0 ? 0 : Math.PI)) * 0.46 : 0;
    const hipM = matMul(root, matMul(matT(0, 8.8, side * 2.2), matRZ(swing)));
    pushBox(faces, matMul(hipM, matT(0, -3.4, 0)), 3.2, 6.2, 3.2, [86, 56, 42]);
    pushBox(faces, matMul(hipM, matT(0.4, -7.2, 0)), 3.8, 2.2, 3.3, [58, 38, 26]);
  }
  pushBox(faces, matMul(root, matT(0, 12.6, 0)), 6.4, 7.6, 8.0, apron, { botX: 1.08, botZ: 1.08 });
  pushBox(faces, matMul(root, matT(3.1, 12.2, 0)), 0.7, 6.2, 4.6, cream, { depthBias: 0.7 });
  // Cream apron tie sash on back so his 360° back & 3/4-back angles look crisp too!
  pushBox(faces, matMul(root, matT(-3.25, 11.8, 0)), 0.7, 1.3, 4.8, cream, { depthBias: 0.6 });
  pushBox(faces, matMul(root, matT(-3.45, 10.6, -1.0)), 0.6, 2.2, 1.1, cream, { depthBias: 0.6 });
  pushBox(faces, matMul(root, matT(-3.45, 10.6, 1.0)), 0.6, 2.2, 1.1, cream, { depthBias: 0.6 });

  // Steaming 3D golden lattice pie held proudly out front!
  const pieM = matMul(root, matT(5.8, 12.8, 0));
  pushBox(faces, pieM, 4.6, 1.5, 4.6, pieCrust, { botX: 0.84, botZ: 0.84, depthBias: 1.4 });
  pushBox(faces, matMul(pieM, matT(0, 0.9, 0)), 3.8, 0.5, 3.8, pieFill, { depthBias: 1.6 });

  const head = matMul(root, matT(0.1, 16.6, 0));
  pushBox(faces, matMul(head, matT(0, 4.2, 0)), 7.6, 7.8, 8.0, skin, { topX: 0.92, topZ: 0.92 });
  // Warm chestnut hair around back & sides beneath the baker's toque!
  const hairCol = [94, 58, 36];
  pushBox(faces, matMul(head, matT(-3.45, 4.8, 0)), 1.5, 5.4, 7.8, hairCol, { depthBias: 0.5 });
  for (const side of [-1, 1]) {
    pushBox(faces, matMul(head, matT(-0.6, 5.2, side * 3.85)), 4.6, 4.2, 1.1, hairCol, { depthBias: 0.5 });
    pushBox(faces, matMul(head, matT(3.9, 4.5, side * 1.85)), 0.45, 1.5, 1.35, darkEye, { depthBias: 2.0 });
  }
  // Puffy white baker toque hat!
  pushBox(faces, matMul(head, matT(0, 8.2, 0)), 8.0, 2.2, 8.2, cream);
  pushBox(faces, matMul(head, matT(0, 11.2, 0)), 9.6, 4.6, 9.8, cream, { topX: 0.88, topZ: 0.88 });

  for (const side of [-1, 1]) {
    const armM = matMul(root, matMul(matT(1.4, 14.6, side * 4.4), matRZ(0.95)));
    pushBox(faces, matMul(armM, matT(0, -2.5, 0)), 2.6, 5.2, 2.6, cream);
  }

  ctx.save();
  ctx.fillStyle = pal?.ao || 'rgba(18, 32, 20, 0.22)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.4, u * 5.2, u * 5.2 * SIN_P * 0.72, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.54 });

  // Soft warm faceted Low-Poly pie steam wisps rising directly from the 3D pie at every heading angle!
  const pieScreenX = sx + Math.cos(headingRad) * u * 5.6;
  const pieScreenY = sy + Math.sin(headingRad) * u * 5.6 * SIN_P;
  for (let k = 0; k < 2; k++) {
    const cyc = (timeSec * 0.7 + k * 0.5) % 1;
    const wx = pieScreenX + Math.sin(timeSec * 3.5 + k) * u * 1.4;
    const wy = pieScreenY - u * (15 + cyc * 9);
    const pr = u * (1.25 + cyc * 1.15);
    ctx.globalAlpha = Math.sin(cyc * Math.PI) * 0.62;
    ctx.fillStyle = '#fff9ee';
    ctx.beginPath();
    for (let v = 0; v < 5; v++) {
      const a = (v / 5) * TAU + cyc * 0.9;
      const px = wx + Math.cos(a) * pr;
      const py = wy + Math.sin(a) * pr * 0.85;
      if (v === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Human-Scale Low-Poly 3D Stargazer Astronomer with indigo starry cloak, brass telescope & lantern!
 */
export function drawLowPolyStargazer(ctx, sx, sy, scale, pal, st = {}, opts = {}) {
  const { lighting = 'day', timeSec = 0 } = opts;
  const u = (scale * 1.50) / 30.0;
  const headingRad = st.screenHeading ?? (st.facing < 0 ? Math.PI : 0);
  const walking = Boolean(st.walking);
  const wc = st.walkCycle ?? timeSec * 5.0;
  const bob = walking ? Math.abs(Math.sin(wc)) * 0.9 : Math.sin(timeSec * 1.8) * 0.22;
  const faces = [];

  const cloak = [44, 54, 118];
  const cloakTrim = [242, 206, 98];
  const brass = [226, 178, 72];
  const skin = [242, 204, 176];
  const darkEye = [26, 22, 20];

  const root = matMul(matT(0, bob, 0), matRY(-headingRad));
  // Flowing starry astronomer cloak
  pushBox(faces, matMul(root, matT(0, 8.6, 0)), 7.2, 15.2, 8.6, cloak, { topX: 0.72, topZ: 0.74, botX: 1.24, botZ: 1.24 });
  pushBox(faces, matMul(root, matT(0, 1.4, 0)), 9.2, 1.3, 10.6, cloakTrim, { depthBias: 0.4 });
  const head = matMul(root, matT(0.1, 16.4, 0));
  pushBox(faces, matMul(head, matT(0, 4.2, 0)), 7.6, 7.8, 8.0, skin, { topX: 0.92, topZ: 0.92 });
  for (const side of [-1, 1]) {
    pushBox(faces, matMul(head, matT(3.9, 4.5, side * 1.85)), 0.45, 1.5, 1.35, darkEye, { depthBias: 2.0 });
  }
  // Conical starry wizard/astronomer hat!
  pushBox(faces, matMul(head, matT(0, 8.0, 0)), 13.4, 1.1, 13.4, cloak);
  pushBox(faces, matMul(head, matT(0, 8.8, 0)), 7.8, 1.1, 7.8, cloakTrim);
  pushPyramid(faces, matMul(head, matT(0, 9.4, 0)), 7.2, 9.6, 7.2, cloak, -2.6, 0);
  // Brass spyglass telescope + glowing lantern
  const scopeM = matMul(root, matMul(matT(4.2, 16.8, 3.2), matRZ(-0.55)));
  pushBox(faces, scopeM, 8.2, 1.6, 1.6, brass, { depthBias: 1.5 });
  pushBox(faces, matMul(root, matT(4.6, 11.4, -4.4)), 2.2, 2.8, 2.2, [255, 224, 124], { emissive: 1.0, depthBias: 1.6 });

  ctx.save();
  ctx.fillStyle = pal?.ao || 'rgba(18, 32, 20, 0.22)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.4, u * 5.6, u * 5.6 * SIN_P * 0.72, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.54 });
  ctx.restore();
}

/**
 * Majestic Low-Poly 3D White Stag with branching golden antlers & soft moonlight shimmer!
 */
export function drawLowPolyWhiteStag(ctx, sx, sy, scale, pal, opts = {}) {
  const { facing = 1, timeSec = 0, lighting = 'day' } = opts;
  const u = (scale * 1.52) / 30.0;
  const headingRad = facing >= 0 ? 0.0 : Math.PI;
  const breathe = Math.sin(timeSec * 2.1) * 0.35;
  const faces = [];

  const snowCoat = [242, 248, 255];
  const snowShade = [214, 228, 242];
  const goldAntler = [246, 212, 126];
  const hoof = [128, 140, 156];
  const darkEye = [28, 34, 46];

  const root = matMul(matT(0, breathe, 0), matRY(-headingRad));
  // Slender legs
  for (const lx of [4.2, -4.2]) {
    for (const lz of [-2.0, 2.0]) {
      pushBox(faces, matMul(root, matT(lx, 4.8, lz)), 1.6, 9.6, 1.6, snowShade);
      pushBox(faces, matMul(root, matT(lx, 0.6, lz)), 1.8, 1.3, 1.8, hoof);
    }
  }
  // Noble white body + tail
  pushBox(faces, matMul(root, matT(0, 11.4, 0)), 13.4, 6.2, 6.0, snowCoat, { topX: 0.94 });
  pushBox(faces, matMul(root, matT(-7.2, 12.6, 0)), 2.4, 2.6, 2.4, snowCoat);
  // Tall arched neck + noble head + branching golden crown antlers!
  const neckM = matMul(root, matMul(matT(5.8, 15.8, 0), matRZ(-0.22 + Math.sin(timeSec * 1.4) * 0.05)));
  pushBox(faces, neckM, 3.8, 7.6, 3.8, snowCoat);
  const headM = matMul(neckM, matT(1.8, 4.6, 0));
  pushBox(faces, headM, 6.4, 4.0, 4.2, snowCoat);
  pushBox(faces, matMul(headM, matT(3.6, -0.4, 0)), 2.2, 2.4, 2.6, snowShade);
  for (const side of [-1, 1]) {
    pushBox(faces, matMul(headM, matT(1.8, 0.8, side * 2.15)), 0.5, 1.1, 0.5, darkEye, { depthBias: 1.5 });
    pushBox(faces, matMul(headM, matMul(matT(-0.6, 5.2, side * 2.2), matRX(side * 0.36))), 1.0, 7.2, 1.0, goldAntler);
    pushBox(faces, matMul(headM, matMul(matT(1.2, 6.4, side * 3.4), matRZ(-0.55))), 0.85, 3.8, 0.85, goldAntler);
    pushBox(faces, matMul(headM, matMul(matT(-1.6, 7.6, side * 3.2), matRZ(0.45))), 0.85, 3.4, 0.85, goldAntler);
  }

  ctx.save();
  // Soft ethereal moonbeam aura around the White Stag!
  const glow = ctx.createRadialGradient(sx, sy - u * 12, u * 2, sx, sy - u * 12, u * 18);
  glow.addColorStop(0, 'rgba(220, 244, 255, 0.28)');
  glow.addColorStop(1, 'rgba(220, 244, 255, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(sx, sy - u * 12, u * 18, 0, TAU);
  ctx.fill();

  ctx.fillStyle = pal?.ao || 'rgba(18, 32, 20, 0.20)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.5, u * 8.2, u * 8.2 * SIN_P * 0.65, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.48 });
  ctx.restore();
}

/**
 * Cozy Low-Poly 3D Autumn Red Fox with fluffy white-tipped tail & pointed ears!
 */
export function drawLowPolyRedFox(ctx, sx, sy, scale, pal, opts = {}) {
  const { facing = 1, timeSec = 0, phase = 0, lighting = 'day' } = opts;
  const u = (scale * 1.48) / 30.0;
  const headingRad = facing >= 0 ? 0.0 : Math.PI;
  const hop = Math.abs(Math.sin(timeSec * 2.4 + phase)) * 0.55;
  const wag = Math.sin(timeSec * 4.2 + phase) * 0.28;
  const faces = [];

  const russet = [224, 94, 40];
  const cream = [252, 242, 224];
  const darkPaw = [44, 34, 32];

  const root = matMul(matT(0, hop, 0), matRY(-headingRad));
  for (const lx of [2.6, -2.6]) {
    for (const lz of [-1.4, 1.4]) {
      pushBox(faces, matMul(root, matT(lx, 2.0, lz)), 1.3, 4.0, 1.3, darkPaw);
    }
  }
  pushBox(faces, matMul(root, matT(0, 5.2, 0)), 8.2, 3.8, 4.2, russet);
  pushBox(faces, matMul(root, matT(3.4, 5.0, 0)), 2.0, 3.0, 3.4, cream, { depthBias: 0.4 });
  // Fluffy white-tipped tail
  const tailM = matMul(root, matMul(matT(-5.6, 5.8, 0), matRY(wag)));
  pushBox(faces, tailM, 5.6, 2.4, 2.4, russet);
  pushBox(faces, matMul(tailM, matT(-3.2, 0.2, 0)), 2.2, 2.2, 2.2, cream);
  // Sharp head + pointed ears
  const headM = matMul(root, matT(4.6, 7.8, 0));
  pushBox(faces, headM, 4.4, 3.4, 3.8, russet);
  pushBox(faces, matMul(headM, matT(2.6, -0.5, 0)), 2.0, 1.6, 2.0, cream);
  pushBox(faces, matMul(headM, matT(3.7, -0.3, 0)), 0.7, 0.7, 0.7, darkPaw, { depthBias: 1.5 });
  for (const side of [-1, 1]) {
    pushPyramid(faces, matMul(headM, matT(-0.4, 1.6, side * 1.3)), 1.4, 2.6, 1.4, russet, 0, 0);
    pushBox(faces, matMul(headM, matT(2.1, 0.4, side * 1.95)), 0.4, 0.85, 0.4, darkPaw, { depthBias: 1.6 });
  }

  ctx.save();
  ctx.fillStyle = pal?.ao || 'rgba(18, 32, 20, 0.20)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.4, u * 5.2, u * 5.2 * SIN_P * 0.72, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.52 });
  ctx.restore();
}

/**
 * Graceful Low-Poly 3D Snowy Creek Swan gliding on the creek with soft ripple wake!
 */
export function drawLowPolySnowySwan(ctx, sx, sy, scale, pal, opts = {}) {
  const { facing = 1, timeSec = 0, phase = 0, lighting = 'day' } = opts;
  const u = (scale * 1.48) / 30.0;
  const headingRad = facing >= 0 ? 0.0 : Math.PI;
  const bob = Math.sin(timeSec * 2.6 + phase) * 0.45;
  const faces = [];

  const white = [250, 252, 255];
  const wing = [228, 238, 248];
  const bill = [242, 140, 40];
  const darkEye = [28, 28, 34];

  const root = matMul(matT(0, bob, 0), matRY(-headingRad));
  pushBox(faces, matMul(root, matT(-0.4, 2.6, 0)), 8.6, 3.6, 4.8, white, { topX: 0.88, botX: 0.82 });
  for (const side of [-1, 1]) {
    pushBox(faces, matMul(root, matT(-1.2, 3.8, side * 2.2)), 6.2, 2.4, 1.2, wing, { topX: 0.8 });
  }
  // Arched swan neck + head + orange bill
  pushBox(faces, matMul(root, matMul(matT(3.8, 5.8, 0), matRZ(-0.22))), 1.8, 5.8, 1.8, white);
  const headM = matMul(root, matT(4.8, 9.2, 0));
  pushBox(faces, headM, 2.8, 2.2, 2.2, white);
  pushBox(faces, matMul(headM, matT(2.1, -0.3, 0)), 1.8, 1.0, 1.2, bill);
  for (const side of [-1, 1]) {
    pushBox(faces, matMul(headM, matT(1.1, 0.2, side * 1.15)), 0.35, 0.65, 0.35, darkEye, { depthBias: 1.5 });
  }

  ctx.save();
  ctx.strokeStyle = lighting === 'moonlit' ? 'rgba(180, 224, 244, 0.48)' : 'rgba(255, 255, 255, 0.72)';
  ctx.lineWidth = Math.max(0.9, u * 0.55);
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.6, u * 6.8, u * 6.8 * SIN_P * 0.65, 0, 0, TAU);
  ctx.stroke();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.46 });
  ctx.restore();
}

/**
 * Low-Poly 3D Glowing Festival Lantern on a cedar garden post!
 */
export function drawLowPolyFestivalLantern(ctx, sx, sy, scale, pal, opts = {}) {
  const { timeSec = 0, phase = 0, lighting = 'day', color = [255, 166, 198] } = opts;
  const u = (scale * 1.48) / 30.0;
  const sway = Math.sin(timeSec * 2.1 + phase) * 0.14;
  const faces = [];

  const post = [118, 76, 44];
  const cap = [56, 38, 30];
  pushBox(faces, matT(0, 10.5, 0), 1.6, 21.0, 1.6, post);
  pushBox(faces, matT(3.0, 20.6, 0), 7.2, 1.3, 1.4, post);
  const lanM = matMul(matT(5.8, 17.6, 0), matRZ(sway));
  pushBox(faces, matMul(lanM, matT(0, 2.2, 0)), 3.2, 0.9, 3.2, cap);
  pushBox(faces, lanM, 4.4, 4.2, 4.4, color, { emissive: 0.92, topX: 0.82, topZ: 0.82, botX: 0.82, botZ: 0.82 });
  pushBox(faces, matMul(lanM, matT(0, -2.2, 0)), 3.0, 0.8, 3.0, cap);

  ctx.save();
  const glow = ctx.createRadialGradient(sx + u * 5.8, sy - u * 17.6, u * 1, sx + u * 5.8, sy - u * 17.6, u * 12);
  glow.addColorStop(0, `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${lighting === 'moonlit' ? 0.55 : 0.28})`);
  glow.addColorStop(1, `rgba(${color[0]}, ${color[1]}, ${color[2]}, 0)`);
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(sx + u * 5.8, sy - u * 17.6, u * 12, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.5 });
  ctx.restore();
}

/**
 * Floating Low-Poly Artazen Edged paper sky-lantern (Blossom Lantern Festival atmosphere).
 * Faceted paper body + dark rings + warm flame core — not flat roundRects.
 */
export function drawLowPolySkyLantern(ctx, sx, sy, size = 14, opts = {}) {
  const {
    timeSec = 0,
    phase = 0,
    lighting = 'day',
    color = [255, 166, 198],
    yaw = 0.35,
  } = opts;
  const u = Math.max(0.55, size / 9.2);
  const sway = Math.sin(timeSec * 1.55 + phase) * 0.2;
  const spin = yaw + Math.sin(timeSec * 0.55 + phase * 0.7) * 0.22;
  const faces = [];
  const cap = [58, 38, 30];
  const flame = [255, 244, 186];
  const root = matMul(matRY(spin), matRZ(sway));

  // Top ring + little hanging loop
  pushBox(faces, matMul(root, matT(0, 5.35, 0)), 3.8, 0.7, 3.8, cap);
  pushBox(faces, matMul(root, matT(0, 6.2, 0)), 1.1, 1.0, 0.55, cap);
  // Faceted paper lantern body (tapered)
  pushBox(faces, matMul(root, matT(0, 2.55, 0)), 5.6, 5.1, 5.6, color, {
    emissive: 0.9,
    topX: 0.7,
    topZ: 0.7,
    botX: 0.78,
    botZ: 0.78,
  });
  // Warm flame core
  pushBox(faces, matMul(root, matT(0, 2.35, 0)), 1.7, 2.4, 1.7, flame, { emissive: 1 });
  // Bottom ring + tassel
  pushBox(faces, matMul(root, matT(0, -0.35, 0)), 3.4, 0.65, 3.4, cap);
  pushBox(faces, matMul(root, matT(0, -1.55, 0)), 0.5, 1.7, 0.5, cap);

  ctx.save();
  const glowA = lighting === 'moonlit' || lighting === 'golden' ? 0.5 : 0.3;
  const glow = ctx.createRadialGradient(sx, sy - u * 2.4, u * 0.8, sx, sy - u * 2.4, u * 11);
  glow.addColorStop(0, `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${glowA})`);
  glow.addColorStop(1, `rgba(${color[0]}, ${color[1]}, ${color[2]}, 0)`);
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(sx, sy - u * 2.4, u * 11, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.48 });
  ctx.restore();
}

/**
 * Cozy Low-Poly 3D Crackling Festival Bonfire with stone ring, crossed cedar logs & faceted flames!
 */
export function drawLowPolyBonfire(ctx, sx, sy, scale, pal, timeSec = 0, lighting = 'day') {
  const u = (scale * 1.48) / 30.0;
  const faces = [];
  const stone = [132, 134, 140];
  const log = [110, 66, 36];
  const flameOuter = [246, 114, 38];
  const flameInner = [255, 224, 92];

  // Ring of 8 faceted hearth stones
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    pushBox(faces, matMul(matT(Math.cos(a) * 7.2, 1.3, Math.sin(a) * 7.2), matRY(a)), 3.2, 2.4, 2.6, stone);
  }
  // Crossed cedar logs
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI + 0.25;
    pushBox(faces, matMul(matT(0, 2.6, 0), matMul(matRY(a), matRZ(0.32))), 10.6, 1.9, 1.9, log);
  }
  // Animated faceted 3D flames!
  const f1 = 1.0 + Math.sin(timeSec * 9.5) * 0.16;
  const f2 = 1.0 + Math.cos(timeSec * 12.2) * 0.18;
  pushPyramid(faces, matT(0, 3.4, 0), 7.4, 11.2 * f1, 7.4, flameOuter, Math.sin(timeSec * 6.5) * 1.2, 0);
  pushPyramid(faces, matT(0, 3.8, 0), 4.6, 7.6 * f2, 4.6, flameInner, -Math.cos(timeSec * 8.2) * 0.8, 0);

  ctx.save();
  const glow = ctx.createRadialGradient(sx, sy - u * 6, u * 2, sx, sy - u * 6, u * 22);
  glow.addColorStop(0, `rgba(255, 168, 66, ${lighting === 'moonlit' ? 0.55 : 0.28})`);
  glow.addColorStop(1, 'rgba(255, 140, 40, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(sx, sy - u * 6, u * 22, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.45 });
  ctx.restore();
}

/**
 * Faceted Low-Poly 3D Artazen Edged Patchwork Scarecrow — wooden post & crossbar, crimson
 * flannel coat with green patch, burlap head, floppy straw hat, tufted straw cuffs & a tiny
 * perched blackbird, gently swaying in the autumn breeze!
 */
export function drawLowPolyScarecrow(ctx, sx, sy, scale, pal, timeSec = 0, lighting = 'day', yaw = 0.18) {
  const u = (scale * 1.62) / 30.0;
  const faces = [];
  const sway = Math.sin(timeSec * 1.8) * 0.075;
  const post = [115, 75, 43];
  const coat = [196, 73, 43];
  const patch = [78, 125, 99];
  const head = [228, 194, 135];
  const hat = [229, 184, 75];
  const straw = [242, 200, 82];
  const ink = [42, 32, 26];
  const bird = [36, 36, 42];
  const beak = [236, 164, 58];

  const root = matMul(matRY(yaw), matRZ(sway));

  // Soft ground AO
  ctx.save();
  ctx.fillStyle = pal?.ao || 'rgba(18, 32, 20, 0.24)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.6, u * 11.5, u * 5.2 * SIN_P, 0, 0, TAU);
  ctx.fill();

  // Wooden stake & crossbar
  pushBox(faces, matMul(root, matT(0, 9.2, 0)), 1.9, 18.4, 1.9, post);
  pushBox(faces, matMul(root, matT(0, 14.8, 0)), 16.4, 1.7, 1.7, post);
  // Tufted golden straw cuffs at each wrist
  pushBox(faces, matMul(root, matT(-8.2, 14.8, 0)), 2.6, 2.6, 2.6, straw, { topX: 0.9, topZ: 0.9 });
  pushBox(faces, matMul(root, matT(8.2, 14.8, 0)), 2.6, 2.6, 2.6, straw, { topX: 0.9, topZ: 0.9 });
  // Loose straw tufts under the coat hem
  pushBox(faces, matMul(root, matT(-2.2, 6.6, 1.4)), 1.6, 2.4, 1.4, straw);
  pushBox(faces, matMul(root, matT(2.4, 6.4, 1.2)), 1.5, 2.2, 1.3, straw);

  // Plaid patchwork autumn flannel coat + cute green patched square
  pushBox(faces, matMul(root, matT(0, 11.4, 0.55)), 7.6, 9.0, 4.4, coat, { topX: 1.05, topZ: 1.02 });
  pushBox(faces, matMul(root, matT(2.1, 9.6, 2.85)), 2.4, 2.6, 0.55, patch);

  // Burlap stitched head + ink-dot eyes
  pushBox(faces, matMul(root, matT(0, 19.4, 0.2)), 5.4, 5.4, 5.2, head, { topX: 0.92, topZ: 0.92 });
  pushBox(faces, matMul(root, matT(-1.25, 19.8, 2.75)), 0.85, 0.85, 0.45, ink);
  pushBox(faces, matMul(root, matT(1.25, 19.8, 2.75)), 0.85, 0.85, 0.45, ink);
  // Stitched smile
  pushBox(faces, matMul(root, matT(0, 18.2, 2.7)), 2.4, 0.45, 0.35, ink);

  // Wide floppy woven straw hat (brim + pointed crown)
  pushBox(faces, matMul(root, matT(0, 21.85, 0)), 11.4, 1.15, 11.4, hat);
  pushPyramid(faces, matMul(root, matT(0, 22.3, 0)), 6.6, 7.8, 6.6, hat, 0.4, -0.3);

  // Tiny blackbird perched on the right crossbar tip
  const birdM = matMul(root, matMul(matT(7.6, 16.6, 0.4), matRY(-0.55)));
  pushBox(faces, matMul(birdM, matT(0, 0.9, 0)), 2.6, 1.7, 1.5, bird, { topX: 0.85, topZ: 0.9 });
  pushBox(faces, matMul(birdM, matT(1.5, 1.15, 0)), 1.2, 1.1, 1.1, bird);
  pushBox(faces, matMul(birdM, matT(2.15, 0.95, 0)), 0.7, 0.45, 0.45, beak);
  pushBox(faces, matMul(birdM, matT(-0.2, 1.5, -0.9)), 1.8, 0.35, 2.4, bird);

  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.48 });
  ctx.restore();
}

/** Shared humanoid LP body for holiday guests (legs/torso/head); caller adds props & hat. */
function pushGuestBody(faces, root, wc, walking, colors) {
  const { coat, pants = [64, 72, 86], skin = [245, 207, 168], boot = [58, 38, 26] } = colors;
  for (const side of [-1, 1]) {
    const swing = walking ? Math.sin(wc + (side < 0 ? 0 : Math.PI)) * 0.48 : 0;
    const hipM = matMul(root, matMul(matT(0, 8.8, side * 2.2), matRZ(swing)));
    pushBox(faces, matMul(hipM, matT(0, -3.4, 0)), 3.2, 6.2, 3.2, pants);
    pushBox(faces, matMul(hipM, matT(0.4, -7.2, 0)), 3.8, 2.2, 3.3, boot);
  }
  pushBox(faces, matMul(root, matT(0, 12.6, 0)), 6.4, 7.6, 8.0, coat, { botX: 1.06, botZ: 1.06 });
  const head = matMul(root, matT(0.1, 16.6, 0));
  pushBox(faces, matMul(head, matT(0, 4.2, 0)), 7.6, 7.8, 8.0, skin, { topX: 0.92, topZ: 0.92 });
  for (const side of [-1, 1]) {
    pushBox(faces, matMul(head, matT(3.9, 4.5, side * 1.85)), 0.45, 1.5, 1.35, [28, 22, 18], { depthBias: 2.0 });
  }
  return head;
}

/**
 * Low-Poly 3D New Year's Bell Ringer — navy coat, gold scarf, swinging brass handbell & tricorne!
 */
export function drawLowPolyBellRinger(ctx, sx, sy, scale, pal, st = {}, opts = {}) {
  const { lighting = 'day', timeSec = 0 } = opts;
  const u = (scale * 1.5) / 30.0;
  const headingRad = st.screenHeading ?? (st.facing < 0 ? Math.PI : 0);
  const walking = Boolean(st.walking);
  const wc = st.walkCycle ?? timeSec * 5.4;
  const bob = walking ? Math.abs(Math.sin(wc)) * 1.0 : Math.sin(timeSec * 2.2) * 0.2;
  const faces = [];
  const root = matMul(matT(0, bob, 0), matRY(-headingRad));
  const head = pushGuestBody(faces, root, wc, walking, { coat: [37, 57, 92], pants: [32, 40, 58] });
  pushBox(faces, matMul(root, matT(0, 16.2, 2.6)), 6.8, 1.4, 1.2, [242, 196, 78], { depthBias: 0.8 });
  // Tricorne + gold button
  pushBox(faces, matMul(head, matT(0, 8.4, 0)), 10.4, 1.5, 9.2, [27, 43, 71]);
  pushBox(faces, matMul(head, matT(0, 9.2, 0)), 1.6, 1.6, 1.6, [255, 213, 90]);
  // Swinging brass bell in right hand
  const ring = Math.sin(timeSec * 8.5) * 0.45;
  const bellM = matMul(root, matMul(matT(5.2, 13.6, 0), matMul(matRZ(0.85 + ring), matT(0, -4.2, 0))));
  pushBox(faces, bellM, 2.8, 1.0, 2.8, [255, 213, 90]);
  pushBox(faces, matMul(bellM, matT(0, -1.6, 0)), 3.6, 2.4, 3.6, [255, 200, 70], { topX: 1.15, topZ: 1.15 });
  for (const side of [-1, 1]) {
    const swing = walking ? Math.sin(wc + (side < 0 ? 0 : Math.PI)) * 0.3 : side > 0 ? 0.9 : 0.2;
    pushBox(faces, matMul(root, matMul(matT(0.4, 14.8, side * 4.4), matRZ(swing))), 2.5, 5.0, 2.5, [37, 57, 92]);
  }
  ctx.save();
  ctx.fillStyle = pal?.ao || 'rgba(18,32,20,0.22)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.4, u * 5.2, u * 5.2 * SIN_P * 0.72, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.54 });
  ctx.restore();
}

/**
 * Tall Low-Poly 3D Maypole with birch pole, pastel ribbons & floral crown!
 */
export function drawLowPolyMaypole(ctx, sx, sy, scale, pal, timeSec = 0, lighting = 'day') {
  const u = (scale * 1.7) / 30.0;
  const faces = [];
  const birch = [248, 240, 223];
  const ribbonColors = [
    [255, 133, 162],
    [255, 209, 102],
    [103, 200, 166],
    [142, 202, 230],
    [200, 155, 255],
    [255, 158, 125],
  ];
  pushBox(faces, matT(0, 20, 0), 2.2, 40, 2.2, birch);
  // Spiral stripe accents
  for (let i = 0; i < 5; i++) {
    pushBox(faces, matMul(matT(0, 6 + i * 7, 0), matRY(i * 0.7)), 2.6, 1.2, 2.6, ribbonColors[i % ribbonColors.length]);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + Math.sin(timeSec * 3 + i) * 0.2;
    const sway = Math.sin(timeSec * 3 + i * 1.15) * 0.35;
    const len = 16 + (i % 3) * 3;
    const rm = matMul(matT(0, 38, 0), matMul(matRY(a), matRZ(1.15 + sway)));
    pushBox(faces, matMul(rm, matT(0, -len * 0.5, 0)), 0.7, len, 0.7, ribbonColors[i]);
  }
  // Floral crown wreath
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    pushBox(faces, matT(Math.cos(a) * 4.2, 39.2, Math.sin(a) * 4.2), 1.8, 1.4, 1.8, [60, 140, 76]);
  }
  const blossoms = [
    [-3.6, 39.2, 0, [255, 124, 168]],
    [3.6, 39.2, 0, [255, 224, 102]],
    [0, 40.6, 0, [255, 255, 255]],
    [-1.8, 38.4, 2.2, [142, 202, 230]],
    [2.0, 38.4, -2.0, [255, 158, 125]],
  ];
  for (const [x, y, z, col] of blossoms) {
    pushBox(faces, matT(x, y, z), 1.8, 1.8, 1.8, col, { topX: 0.85, topZ: 0.85 });
  }
  ctx.save();
  ctx.fillStyle = pal?.ao || 'rgba(18,32,20,0.24)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.5, u * 10, u * 4.5 * SIN_P, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.48 });
  ctx.restore();
}

/**
 * Cozy Low-Poly 3D Harvest Supper doorstep feast table with pie, cider jug & candle!
 */
export function drawLowPolyHarvestFeastTable(ctx, sx, sy, scale, pal, timeSec = 0, lighting = 'day') {
  const u = (scale * 1.45) / 30.0;
  const faces = [];
  const cedar = [112, 69, 38];
  const cloth = [255, 245, 228];
  const runner = [200, 75, 49];
  pushBox(faces, matT(-7.5, 4.2, -4.5), 1.8, 8.4, 1.8, cedar);
  pushBox(faces, matT(7.5, 4.2, -4.5), 1.8, 8.4, 1.8, cedar);
  pushBox(faces, matT(-7.5, 4.2, 4.5), 1.8, 8.4, 1.8, cedar);
  pushBox(faces, matT(7.5, 4.2, 4.5), 1.8, 8.4, 1.8, cedar);
  pushBox(faces, matT(0, 9.0, 0), 18.5, 1.4, 11.5, cloth);
  pushBox(faces, matT(0, 9.85, 0), 17.5, 0.55, 3.2, runner, { depthBias: 0.4 });
  // Pie
  pushBox(faces, matT(-4.2, 10.8, 0), 5.2, 1.3, 5.2, [232, 157, 56], { botX: 0.85, botZ: 0.85 });
  pushBox(faces, matT(-4.2, 11.6, 0), 4.2, 0.45, 4.2, [196, 94, 38], { depthBias: 0.5 });
  // Cider jug
  pushBox(faces, matT(4.5, 11.5, 1.2), 2.6, 3.4, 2.6, [181, 82, 51], { topX: 0.75, topZ: 0.75 });
  pushBox(faces, matT(5.8, 11.8, 1.2), 1.4, 0.7, 1.0, [181, 82, 51]);
  // Candle
  pushBox(faces, matT(0.4, 11.4, -2.2), 1.1, 3.0, 1.1, [255, 248, 220]);
  const flick = 0.55 + 0.35 * Math.sin(timeSec * 8.2);
  pushPyramid(faces, matT(0.4, 13.0, -2.2), 1.8, 2.4, 1.8, [255, 210, 80]);
  ctx.save();
  ctx.fillStyle = pal?.ao || 'rgba(18,32,20,0.22)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.4, u * 11, u * 5 * SIN_P, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.5 });
  ctx.globalAlpha = flick;
  ctx.fillStyle = 'rgba(255, 210, 90, 0.55)';
  ctx.beginPath();
  ctx.arc(sx, sy - u * 12.5, u * 3.2, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/**
 * Low-Poly 3D First-Thaw Kite Maker with sky-blue tunic, coral cap & wooden spool!
 */
export function drawLowPolyKiteMaker(ctx, sx, sy, scale, pal, st = {}, opts = {}) {
  const { lighting = 'day', timeSec = 0 } = opts;
  const u = (scale * 1.5) / 30.0;
  const headingRad = st.screenHeading ?? (st.facing < 0 ? Math.PI : 0);
  const walking = Boolean(st.walking);
  const wc = st.walkCycle ?? timeSec * 5.2;
  const bob = walking ? Math.abs(Math.sin(wc)) * 1.0 : Math.sin(timeSec * 2.2) * 0.22;
  const faces = [];
  const root = matMul(matT(0, bob, 0), matRY(-headingRad));
  const head = pushGuestBody(faces, root, wc, walking, { coat: [63, 136, 184], pants: [72, 88, 110] });
  pushBox(faces, matMul(root, matT(0, 16.2, 2.5)), 6.4, 1.3, 1.1, [255, 209, 102], { depthBias: 0.7 });
  pushBox(faces, matMul(head, matT(0.6, 8.2, 0)), 9.2, 1.4, 8.6, [232, 104, 90]);
  pushBox(faces, matMul(head, matT(3.8, 7.6, 0)), 3.6, 0.7, 5.8, [232, 104, 90]);
  const tug = Math.sin(timeSec * 2.4) * 0.5;
  const spoolM = matMul(root, matMul(matT(5.4, 14.2 + tug, 0), matRZ(0.7)));
  pushBox(faces, spoolM, 2.8, 2.8, 2.8, [196, 129, 65]);
  pushBox(faces, matMul(spoolM, matT(0, 0, 0)), 3.4, 1.2, 3.4, [255, 245, 220]);
  for (const side of [-1, 1]) {
    const swing = side > 0 ? 0.85 : walking ? Math.sin(wc) * 0.35 : 0.15;
    pushBox(faces, matMul(root, matMul(matT(0.3, 14.8, side * 4.3), matRZ(swing))), 2.5, 5.0, 2.5, [63, 136, 184]);
  }
  ctx.save();
  ctx.fillStyle = pal?.ao || 'rgba(18,32,20,0.22)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.4, u * 5, u * 5 * SIN_P * 0.72, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.54 });
  ctx.restore();
}

/** Miniature Low-Poly cedar kite stake with cream twine coil. */
export function drawLowPolyKiteStake(ctx, sx, sy, scale, pal, lighting = 'day') {
  const u = (scale * 0.95) / 30.0;
  const faces = [];
  pushBox(faces, matT(0, 7.5, 0), 1.6, 15, 1.6, [140, 90, 50]);
  pushBox(faces, matT(0, 11.5, 0), 3.4, 2.4, 3.4, [255, 245, 220]);
  ctx.save();
  ctx.fillStyle = pal?.ao || 'rgba(18,32,20,0.2)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.3, u * 3.2, u * 1.5 * SIN_P, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.5 });
  ctx.restore();
}

/**
 * Faceted low-poly diamond kite — thick paper sail, cedar cross-spars,
 * angular ribbon tail & cube bow ties (matches Artazen Edged props).
 */
export function drawLowPolyKite(ctx, sx, sy, scale, opts = {}) {
  const {
    colA = [255, 107, 107],
    colB = [255, 209, 102],
    lighting = 'day',
    tilt = -0.24,
    yaw = 0.38,
    timeSec = 0,
    phase = 0,
  } = opts;
  const a = hexToRgb(colA);
  const b = hexToRgb(colB);
  const wood = [158, 104, 58];
  const woodDark = [118, 74, 40];
  const u = Math.max(0.5, scale / 13.5);
  const flutter = Math.sin(timeSec * 3.6 + phase) * 0.1;
  const faces = [];
  const root = matMul(matMul(matRZ(tilt + flutter * 0.35), matRY(yaw)), matRX(flutter));

  // Thick diamond sail (flattened octahedron) with alternating 2-tone panels.
  const top = xfPt(root, [0, 11.5, 0]);
  const bot = xfPt(root, [0, -11.5, 0]);
  const left = xfPt(root, [-8.4, 0, 0]);
  const right = xfPt(root, [8.4, 0, 0]);
  const front = xfPt(root, [0, 0, 1.35]);
  const back = xfPt(root, [0, 0, -1.35]);
  pushFace(faces, [top, right, front], a);
  pushFace(faces, [right, bot, front], b);
  pushFace(faces, [bot, left, front], a);
  pushFace(faces, [left, top, front], b);
  pushFace(faces, [top, back, right], a);
  pushFace(faces, [right, back, bot], b);
  pushFace(faces, [bot, back, left], a);
  pushFace(faces, [left, back, top], b);

  // Cedar cross-spars (vertical spine + horizontal spar).
  pushBox(faces, root, 0.85, 23.2, 0.85, woodDark, { depthBias: 0.4 });
  pushBox(faces, root, 16.6, 0.85, 0.85, wood, { depthBias: 0.45 });
  // Tiny hub block where spars meet.
  pushBox(faces, root, 1.7, 1.7, 1.7, wood, { depthBias: 0.55 });

  // Angular ribbon tail — short box links + cube bow ties (no smooth curves).
  let tx = 0;
  let ty = -11.8;
  let tz = 0;
  for (let i = 0; i < 5; i++) {
    const sway = Math.sin(timeSec * 4.2 + phase + i * 0.9) * (1.6 + i * 0.35);
    const nx = tx + sway * 0.55 - 1.1;
    const ny = ty - 3.4;
    const nz = tz + Math.cos(timeSec * 3.1 + phase + i) * 0.55;
    const midX = (tx + nx) * 0.5;
    const midY = (ty + ny) * 0.5;
    const midZ = (tz + nz) * 0.5;
    const ang = Math.atan2(nx - tx, ty - ny);
    const linkM = matMul(root, matMul(matT(midX, midY, midZ), matRZ(ang)));
    pushBox(faces, linkM, 0.7, 3.6, 0.55, i % 2 ? a : b, { depthBias: 0.2 });
    if (i === 1 || i === 3) {
      const bowM = matMul(root, matT(nx, ny, nz));
      pushBox(faces, bowM, 2.4, 2.4, 2.4, i === 1 ? b : a, { depthBias: 0.35 });
    }
    tx = nx;
    ty = ny;
    tz = nz;
  }

  ctx.save();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.56 });
  ctx.restore();
}

/**
 * Low-Poly 3D Traveling Peddler — burgundy cloak, emerald beret + gold plume, pack & staff!
 */
export function drawLowPolyTravelingPeddler(ctx, sx, sy, scale, pal, st = {}, opts = {}) {
  const { lighting = 'day', timeSec = 0 } = opts;
  const night = lighting === 'moonlit' || Boolean(st.night);
  const u = (scale * 1.5) / 30.0;
  const headingRad = st.screenHeading ?? (st.facing < 0 ? Math.PI : 0);
  const walking = Boolean(st.walking);
  const wc = st.walkCycle ?? timeSec * 5.5;
  const bob = walking ? Math.abs(Math.sin(wc)) * 1.05 : 0.2;
  const faces = [];
  const root = matMul(matT(0, bob, 0), matRY(-headingRad));
  const cloak = night ? [110, 40, 59] : [156, 50, 74];
  const head = pushGuestBody(faces, root, wc, walking, { coat: cloak, pants: [74, 48, 36] });
  pushBox(faces, matMul(root, matT(0, 12.8, 0)), 2.4, 8.5, 7.2, [232, 182, 72], { depthBias: 0.5 });
  // Pack + turquoise roll + brass trinket
  pushBox(faces, matMul(root, matT(-4.6, 13.5, 0)), 3.8, 7.2, 5.4, [139, 87, 50]);
  pushBox(faces, matMul(root, matT(-4.6, 17.6, 0)), 4.4, 2.0, 5.8, [60, 163, 160]);
  pushBox(faces, matMul(root, matT(-4.6, 9.6, 2.2)), 1.6, 1.6, 1.6, [245, 199, 66], { emissive: 0.25 });
  // Staff
  pushBox(faces, matMul(root, matMul(matT(5.0, 10, 0), matRZ(0.12))), 0.9, 18, 0.9, [107, 69, 40]);
  // Beret + plume
  pushBox(faces, matMul(head, matMul(matT(-0.4, 8.6, 0.3), matRZ(0.12))), 9.2, 2.2, 9.0, [36, 117, 82], { topX: 0.85, topZ: 0.85 });
  pushBox(faces, matMul(head, matT(-2.2, 10.8, -1.2)), 1.2, 4.2, 1.0, [255, 213, 90]);
  for (const side of [-1, 1]) {
    const swing = walking ? Math.sin(wc + (side < 0 ? 0 : Math.PI)) * 0.4 : 0.2;
    pushBox(faces, matMul(root, matMul(matT(0.3, 14.8, side * 4.4), matRZ(swing))), 2.5, 5.0, 2.5, cloak);
  }
  ctx.save();
  ctx.fillStyle = pal?.ao || 'rgba(18,32,20,0.22)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.4, u * 5.4, u * 5.4 * SIN_P * 0.72, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.54 });
  ctx.restore();
}

/**
 * Low-Poly 3D dappled Pack Pony with scarlet saddle-blanket & pannier baskets!
 */
export function drawLowPolyPackPony(ctx, sx, sy, scale, pal, st = {}, opts = {}) {
  const { lighting = 'day', timeSec = 0 } = opts;
  const u = (scale * 1.55) / 30.0;
  const headingRad = st.screenHeading ?? (st.facing < 0 ? Math.PI : 0);
  const walking = Boolean(st.walking);
  const wc = st.walkCycle ?? timeSec * 5.2;
  const bob = walking ? Math.abs(Math.sin(wc)) * 0.7 : 0.15;
  const faces = [];
  const root = matMul(matT(0, bob, 0), matRY(-headingRad));
  const coat = [232, 214, 186];
  const mane = [92, 62, 40];
  for (const side of [-1, 1]) {
    const swing = walking ? Math.sin(wc + (side < 0 ? 0 : Math.PI)) * 0.42 : 0;
    pushBox(faces, matMul(root, matMul(matT(-3.2, 5.2, side * 2.4), matRZ(swing))), 2.2, 6.4, 2.2, coat);
    pushBox(faces, matMul(root, matMul(matT(4.2, 5.2, side * 2.4), matRZ(-swing))), 2.2, 6.4, 2.2, coat);
  }
  pushBox(faces, matMul(root, matT(0.4, 10.2, 0)), 12.5, 6.5, 6.2, coat, { topX: 0.92, topZ: 0.95 });
  pushBox(faces, matMul(root, matT(7.4, 12.4, 0)), 4.4, 4.2, 4.0, coat, { topX: 0.9, topZ: 0.9 });
  pushBox(faces, matMul(root, matT(9.6, 11.6, 0)), 2.2, 1.4, 1.6, [40, 32, 28]);
  pushBox(faces, matMul(root, matT(0.2, 13.6, 0)), 8.8, 1.5, 7.4, [196, 52, 58]);
  pushBox(faces, matMul(root, matT(-1.5, 11.2, 3.6)), 3.4, 3.8, 2.4, [139, 90, 48]);
  pushBox(faces, matMul(root, matT(-1.5, 11.2, -3.6)), 3.4, 3.8, 2.4, [139, 90, 48]);
  pushBox(faces, matMul(root, matT(6.6, 14.6, 0)), 1.6, 3.6, 4.8, mane);
  pushBox(faces, matMul(root, matT(-6.2, 9.5, 0)), 1.4, 1.4, 1.4, mane);
  // Dapple spots
  pushBox(faces, matMul(root, matT(2.2, 11.5, 2.8)), 1.5, 1.2, 0.5, [210, 188, 160], { depthBias: 0.6 });
  pushBox(faces, matMul(root, matT(-2.4, 10.8, -2.6)), 1.3, 1.1, 0.5, [210, 188, 160], { depthBias: 0.6 });
  ctx.save();
  ctx.fillStyle = pal?.ao || 'rgba(18,32,20,0.24)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.4, u * 8, u * 4 * SIN_P, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.5 });
  ctx.restore();
}

/**
 * Low-Poly 3D Village Postman — royal-blue coat, brass buttons, leather satchel & peaked cap!
 */
export function drawLowPolyVillagePostman(ctx, sx, sy, scale, pal, st = {}, opts = {}) {
  const { lighting = 'day', timeSec = 0 } = opts;
  const u = (scale * 1.5) / 30.0;
  const headingRad = st.screenHeading ?? (st.facing < 0 ? Math.PI : 0);
  const walking = Boolean(st.walking);
  const wc = st.walkCycle ?? timeSec * 5.8;
  const bob = walking ? Math.abs(Math.sin(wc)) * 1.05 : 0.2;
  const faces = [];
  const root = matMul(matT(0, bob, 0), matRY(-headingRad));
  const head = pushGuestBody(faces, root, wc, walking, { coat: [45, 94, 166], pants: [36, 48, 72] });
  for (const by of [14.2, 12.4, 10.6]) {
    pushBox(faces, matMul(root, matT(2.4, by, 2.6)), 0.9, 0.9, 0.55, [242, 204, 82], { depthBias: 1.2 });
  }
  // Leather satchel + letter
  pushBox(faces, matMul(root, matT(-4.6, 11.5, 0.5)), 3.6, 4.4, 2.8, [156, 90, 44]);
  pushBox(faces, matMul(root, matT(-4.6, 14.2, 0.5)), 2.8, 1.6, 2.2, [255, 249, 236], { depthBias: 0.6 });
  pushBox(faces, matMul(root, matT(-4.6, 14.0, 1.5)), 0.7, 0.7, 0.5, [217, 61, 66], { depthBias: 1 });
  // Peaked cap
  pushBox(faces, matMul(head, matT(0.3, 8.3, 0)), 8.8, 2.2, 8.6, [35, 74, 133]);
  pushBox(faces, matMul(head, matT(4.2, 7.6, 0)), 3.8, 0.7, 5.6, [27, 40, 64]);
  for (const side of [-1, 1]) {
    const swing = walking ? Math.sin(wc + (side < 0 ? 0 : Math.PI)) * 0.42 : 0.15;
    pushBox(faces, matMul(root, matMul(matT(0.3, 14.8, side * 4.4), matRZ(swing))), 2.5, 5.0, 2.5, [45, 94, 166]);
  }
  ctx.save();
  ctx.fillStyle = pal?.ao || 'rgba(18,32,20,0.22)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.4, u * 5.2, u * 5.2 * SIN_P * 0.72, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.54 });
  ctx.restore();
}

/**
 * Low-Poly 3D Plein-Air Meadow Painter with crimson beret, cream smock & tripod easel!
 */
export function drawLowPolyMeadowPainter(ctx, sx, sy, scale, pal, timeSec = 0, lighting = 'day', yaw = 0.22) {
  const u = (scale * 1.52) / 30.0;
  const faces = [];
  const brush = Math.sin(timeSec * 3.2) * 0.55;
  const root = matMul(matT(-5.5, 0, 0), matRY(-yaw));
  pushGuestBody(faces, root, timeSec * 2, false, { coat: [247, 239, 224], pants: [96, 78, 62], skin: [245, 207, 168] });
  pushBox(faces, matMul(root, matT(-1.2, 10.5, 2.6)), 1.1, 1.1, 0.6, [76, 153, 212], { depthBias: 1 });
  pushBox(faces, matMul(root, matT(1.4, 9.4, 2.6)), 1.0, 1.0, 0.6, [232, 104, 90], { depthBias: 1 });
  const head = matMul(root, matT(0.1, 16.6, 0));
  pushBox(faces, matMul(head, matMul(matT(-0.5, 8.7, 0.4), matRZ(-0.18))), 9.0, 2.2, 9.2, [201, 56, 74], { topX: 0.85, topZ: 0.85 });
  // Brush arm
  pushBox(faces, matMul(root, matMul(matT(2.2, 14.5, 3.2), matRZ(0.9 + brush * 0.15))), 2.2, 5.5, 2.2, [247, 239, 224]);
  pushBox(faces, matMul(root, matMul(matT(5.5, 15.2 + brush, 4.0), matRZ(0.2))), 0.7, 4.5, 0.7, [110, 69, 38]);
  // Tripod easel to the right
  const easel = matT(7.5, 0, 0);
  pushBox(faces, matMul(easel, matMul(matT(0, 12, -3.2), matRZ(0.35))), 0.8, 18, 0.8, [115, 72, 36]);
  pushBox(faces, matMul(easel, matMul(matT(0, 12, 3.2), matRZ(-0.35))), 0.8, 18, 0.8, [115, 72, 36]);
  pushBox(faces, matMul(easel, matT(0, 12, 0)), 0.8, 16, 0.8, [115, 72, 36]);
  pushBox(faces, matMul(easel, matT(0.6, 16.5, 0)), 1.0, 8.5, 10.5, [40, 32, 26]);
  pushBox(faces, matMul(easel, matT(1.0, 17.2, 0)), 0.6, 6.6, 8.8, [188, 230, 255], { depthBias: 0.5 });
  pushBox(faces, matMul(easel, matT(1.05, 15.2, 0)), 0.55, 2.8, 8.8, [109, 184, 106], { depthBias: 0.6 });
  pushBox(faces, matMul(easel, matT(1.1, 18.0, 1.6)), 0.5, 1.4, 1.4, [255, 213, 90], { depthBias: 0.8 });
  ctx.save();
  ctx.fillStyle = pal?.ao || 'rgba(18,32,20,0.22)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.4, u * 12, u * 5 * SIN_P, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.52 });
  ctx.restore();
}

/**
 * Cozy Low-Poly 3D Scarecrow Fair Cider Stand — timber booth, striped awning, barrel & mugs!
 */
export function drawLowPolyCiderStand(ctx, sx, sy, scale, pal, timeSec = 0, lighting = 'day', yaw = 0.15) {
  const u = (scale * 1.7) / 30.0;
  const faces = [];
  const root = matRY(yaw);
  const timber = [130, 82, 46];
  const amber = [232, 140, 52];
  const cream = [255, 236, 210];
  // Counter & posts
  pushBox(faces, matMul(root, matT(0, 6.2, 0)), 16, 7.5, 8.5, timber, { topX: 1.02, topZ: 1.02 });
  pushBox(faces, matMul(root, matT(0, 10.4, 0)), 17.2, 1.3, 9.4, [160, 104, 58]);
  pushBox(faces, matMul(root, matT(-7.2, 16, -3.2)), 1.6, 12, 1.6, timber);
  pushBox(faces, matMul(root, matT(7.2, 16, -3.2)), 1.6, 12, 1.6, timber);
  pushBox(faces, matMul(root, matT(-7.2, 16, 3.2)), 1.6, 12, 1.6, timber);
  pushBox(faces, matMul(root, matT(7.2, 16, 3.2)), 1.6, 12, 1.6, timber);
  // Striped awning
  pushBox(faces, matMul(root, matT(0, 22.2, 0)), 18.5, 1.2, 11.5, amber);
  for (let i = -3; i <= 3; i++) {
    pushBox(faces, matMul(root, matT(i * 2.4, 22.5, 0)), 1.5, 0.7, 11.8, i % 2 === 0 ? cream : amber, { depthBias: 0.4 });
  }
  // Cider barrel + mugs
  pushBox(faces, matMul(root, matT(-3.2, 13.2, 2.4)), 5.2, 5.0, 5.2, [150, 88, 42], { topX: 0.9, topZ: 0.9 });
  pushBox(faces, matMul(root, matT(-3.2, 13.2, 2.4)), 5.5, 0.7, 5.5, [90, 60, 36], { depthBias: 0.5 });
  pushBox(faces, matMul(root, matT(3.6, 11.8, 3.0)), 2.0, 2.2, 2.0, cream);
  pushBox(faces, matMul(root, matT(5.8, 11.8, 2.4)), 2.0, 2.2, 2.0, cream);
  pushBox(faces, matMul(root, matT(4.6, 12.6, 3.0)), 1.4, 1.0, 1.4, [210, 130, 55], { depthBias: 0.6 });
  // Hanging sign board
  pushBox(faces, matMul(root, matT(0, 19.5, 5.6)), 8.5, 3.2, 0.7, [96, 58, 30]);
  pushBox(faces, matMul(root, matT(0, 19.5, 6.0)), 7.2, 2.2, 0.4, [255, 214, 150], { depthBias: 0.5 });
  // Little pumpkin accent
  pushBox(faces, matMul(root, matT(7.5, 11.6, 2.8)), 2.6, 2.4, 2.6, [232, 120, 42], { topX: 0.9, topZ: 0.9 });
  pushBox(faces, matMul(root, matT(7.5, 13.0, 2.8)), 0.5, 1.2, 0.5, [70, 110, 48]);
  ctx.save();
  ctx.fillStyle = pal?.ao || 'rgba(18,32,20,0.24)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + u * 0.5, u * 12, u * 5.5 * SIN_P, 0, 0, TAU);
  ctx.fill();
  flushFaces(ctx, faces, sx, sy, u, lighting, { edged: true, edgeAlpha: 0.5 });
  // Soft steam from warm cider
  for (let k = 0; k < 2; k++) {
    const cyc = (timeSec * 0.65 + k * 0.45) % 1;
    const wx = sx + Math.sin(timeSec * 2.5 + k) * u * 1.6 - u * 3;
    const wy = sy - u * (14 + cyc * 8);
    ctx.globalAlpha = Math.sin(cyc * Math.PI) * 0.5;
    ctx.fillStyle = '#fff6e8';
    ctx.beginPath();
    ctx.ellipse(wx, wy, u * (1.3 + cyc), u * (1.0 + cyc * 0.6), 0, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}
