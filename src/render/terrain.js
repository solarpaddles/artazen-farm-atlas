import { createIllustratedViewport } from '../core/camera.js';
import { localToWorld2D } from '../core/geometry.js';
import { createRng } from '../core/prng.js';
import { getSeasonalPalette } from './palette.js';

/**
 * Cached painterly meadow, orchard turf, and organic packed-earth paths layer.
 * Updating anything here automatically propagates across every parcel seed.
 */

const groundCache = new Map();
let paperPatternCache = null;

function getPaperGrainCanvas() {
  if (paperPatternCache) return paperPatternCache;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  const rng = createRng('artazen-gouache-paper');
  for (let i = 0; i < 650; i++) {
    const x = rng.range(0, 128);
    const y = rng.range(0, 128);
    const r = rng.range(0.6, 1.8);
    g.fillStyle = rng.chance(0.5) ? 'rgba(255,255,240,0.045)' : 'rgba(18,52,32,0.038)';
    g.fillRect(x, y, r, r);
  }
  paperPatternCache = c;
  return c;
}

function hexToRgba(hex, alpha) {
  const num = parseInt(hex.slice(1), 16);
  return `rgba(${(num >> 16) & 255},${(num >> 8) & 255},${num & 255},${alpha})`;
}

// Worn earth, not another paved farm lane. Bake this underneath both path
// renderers so the main roads always own their junctions. Widths are in metres.
function drawWoodlandFloor(ctx, parcel, vp, pal) {
  if (!parcel.woodland?.sites.length) return;
  const rng = createRng(`${parcel.seed}::forest-floor`);
  const sc = vp.scale;
  const fleck = (x, y, r, color, alpha) => {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x - r, y);
    ctx.lineTo(x - r * 0.25, y - r * 0.48);
    ctx.lineTo(x + r, y - r * 0.15);
    ctx.lineTo(x + r * 0.45, y + r * 0.38);
    ctx.lineTo(x - r * 0.55, y + r * 0.46);
    ctx.fill();
  };
  ctx.save();
  const trails = [];
  for (const { id, pos, trail, marked } of parcel.woodland.sites) {
    const [sx, sy] = vp.projectGround(pos);
    const sunlit = id === 'clearing' || id === 'lookout';
    for (let i = 0; i < 16; i++) {
      const r = rng.range(0.15, sunlit ? 2.0 : 1.5) * sc;
      const a = rng.range(0, Math.PI * 2);
      fleck(sx + Math.cos(a) * r, sy + Math.sin(a) * r * 0.64, rng.range(0.35, 1.05) * sc,
        sunlit ? pal.meadowSun : pal.meadowShade, 0.13);
    }
    if (marked === false) continue;
    trails.push(trail.map(([x, y], i) => {
      const prev = trail[Math.max(0, i - 1)], next = trail[Math.min(i + 1, trail.length - 1)];
      const dx = next[0] - prev[0], dy = next[1] - prev[1];
      const width = (0.4 + 0.08 * Math.sin(x * 2 + y) + rng.range(-0.07, 0.05)) *
        Math.min(1, (trail.length - i) / 6);
      const f = width / (Math.hypot(dx, dy) || 1);
      return { x, y, nx: -dy * f, ny: dx * f };
    }));
  }
  // One fill per material, so shared trailheads don't accumulate dark seams.
  for (const [size, color, alpha] of [[1.3, pal.pathSpeck, 0.26], [1, pal.pathEdge, 0.52], [0.72, pal.pathBase, 0.46]]) {
    ctx.beginPath();
    for (const trail of trails) {
      for (const side of [1, -1]) {
        for (let k = 0; k < trail.length; k++) {
          const { x, y, nx, ny } = trail[side === 1 ? k : trail.length - 1 - k];
          const [u, v] = vp.projectGround([x + nx * size * side, y + ny * size * side]);
          if (side === 1 && k === 0) ctx.moveTo(u, v);
          else ctx.lineTo(u, v);
        }
      }
      ctx.closePath();
    }
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fill();
  }
  const litter = pal.season === 'autumn' ? pal.oak[3] : pal.meadowDeep;
  for (const trail of trails) {
    for (const { x, y, nx, ny } of trail) {
      const side = rng.chance(0.5) ? -1 : 1;
      const [u, v] = vp.projectGround([x + nx * side, y + ny * side]);
      fleck(u, v, sc * rng.range(0.07, 0.2), rng.chance(0.7) ? litter : pal.meadowSun, 0.5);
      const [cx, cy] = vp.projectGround([x - nx * side * 0.5, y - ny * side * 0.5]);
      fleck(cx, cy, sc * rng.range(0.04, 0.11), rng.chance(0.5) ? pal.pathSpeck : pal.pathLight, 0.38);
    }
  }
  ctx.restore();
}

export function getTerrainLayer(parcel, cssW, cssH, dpr, lighting, pixelArt = false, season = 'summer', lowPoly3D = false) {
  const pathStyle = parcel.style?.pathStyle || 'warm-sand';
  const key = `${parcel.seed}:${parcel.attempt}:${cssW}x${cssH}:${dpr}:${lighting}:${season}:${pathStyle}:${pixelArt ? 'px6' : 't9'}:${lowPoly3D ? 'lp' : ''}`;
  if (groundCache.has(key)) return groundCache.get(key);

  // Overscan margin so 1× drag & vertical/horizontal scroll panning NEVER exposes a hard ground color seam!
  const padX = Math.round(cssW * 0.25);
  const padY = Math.round(cssH * 0.28);
  const fullW = cssW + padX * 2;
  const fullH = cssH + padY * 2;

  const off = document.createElement('canvas');
  off.width = Math.round(fullW * dpr);
  off.height = Math.round(fullH * dpr);
  off.__padX = padX;
  off.__padY = padY;
  off.__fullW = fullW;
  off.__fullH = fullH;
  const ctx = off.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, padX * dpr, padY * dpr);

  const pal = getSeasonalPalette(lighting, season);
  const vp = createIllustratedViewport(parcel.bounds, cssW, cssH);
  const rng = createRng(`${parcel.seed}::ground`);

  // Season-tuned Pixel Art turf colors (preserving exact cool emerald Day turf for Summer!)
  const getPixelTurf = () => {
    if (season === 'winter') {
      return lighting === 'moonlit'
        ? { base: '#587490', dark: '#425c78', light: '#7490ac', accent: '#304660', orchard: '#506c88', strip: '#405a74' }
        : lighting === 'golden'
        ? { base: '#e4d8d6', dark: '#c4bcc8', light: '#f8eee8', accent: '#9ea6ba', orchard: '#dcd0d2', strip: '#c2bac6' }
        : { base: '#dceaf4', dark: '#bdd4e6', light: '#f4f9fc', accent: '#9ab6ce', orchard: '#d2e2f0', strip: '#b6cee0' };
    }
    if (season === 'autumn') {
      return lighting === 'moonlit'
        ? { base: '#464538', dark: '#36362c', light: '#5a5846', accent: '#282822', orchard: '#3f3e32', strip: '#313028' }
        : lighting === 'golden'
        ? { base: '#b08e3e', dark: '#8c6e2d', light: '#cca852', accent: '#6b5120', orchard: '#a28238', strip: '#86692b' }
        : { base: '#a69642', dark: '#887832', light: '#c4b256', accent: '#665a24', orchard: '#99893a', strip: '#7e702e' };
    }
    if (season === 'spring') {
      return lighting === 'moonlit'
        ? { base: '#305446', dark: '#244238', light: '#406c5a', accent: '#1d362e', orchard: '#2b4c40', strip: '#213c34' }
        : lighting === 'golden'
        ? { base: '#96be48', dark: '#7ca238', light: '#b4d65e', accent: '#5f842a', orchard: '#8cb242', strip: '#749834' }
        : { base: '#66be56', dark: '#4ea246', light: '#82d46c', accent: '#388236', orchard: '#5cb24e', strip: '#489642' };
    }
    return lighting === 'moonlit'
      ? { base: '#2c4d40', dark: '#223d34', light: '#3a6252', accent: '#1c332c', orchard: '#427768', strip: '#36685c' }
      : lighting === 'golden'
      ? { base: '#90b442', dark: '#789b34', light: '#aac954', accent: '#5c7e26', orchard: '#a1ca54', strip: '#89b74a' }
      : { base: '#5eb352', dark: '#489643', light: '#74c664', accent: '#337534', orchard: '#53a64c', strip: '#438d40' };
  };
  const pxTurf = getPixelTurf();

  if (pixelArt) {
    // Crisp, rich 16-bit Stardew-inspired textured seasonal turf
    const baseMeadow = pxTurf.base;
    const meadowDark = pxTurf.dark;
    const meadowLight = pxTurf.light;
    const meadowAccent = pxTurf.accent;

    ctx.fillStyle = baseMeadow;
    ctx.fillRect(-padX, -padY, fullW, fullH);

    // Organic Stardew-style pixel grass turf clusters, autumn fallen leaves, or winter snowdrifts!
    for (let i = 0; i < 1450; i++) {
      const wx = rng.range(-48, 48);
      const wy = rng.range(-36, 36);
      const [sx, sy] = vp.projectGround([wx, wy]);
      const roll = rng();
      if (season === 'winter') {
        if (roll < 0.56) {
          // Soft wind-sculpted pixel snowdrift shadow & sunlit snow crust bars
          ctx.fillStyle = roll < 0.28 ? meadowLight : meadowDark;
          ctx.fillRect(sx, sy, rng.range(3.2, 6.2), 1.8);
        } else if (roll < 0.88) {
          // Frosty snow crest speck
          ctx.fillStyle = roll < 0.72 ? meadowAccent : meadowLight;
          ctx.fillRect(sx, sy, 2.2, 1.5);
        } else {
          // Crisp sparkling ice crystal glint on sunlit snow
          ctx.fillStyle = lighting === 'moonlit' ? '#a6c6e0' : '#ffffff';
          ctx.fillRect(sx, sy, 1.8, 1.8);
        }
      } else if (roll < 0.34) {
        // Subtle 2-pixel meadow turf texture block
        ctx.fillStyle = roll < 0.17 ? meadowLight : meadowDark;
        ctx.fillRect(sx, sy, 2.6, 1.8);
        if (rng.chance(0.45)) ctx.fillRect(sx + 2.4, sy + 1.2, 2.0, 1.5);
      } else if (roll < 0.76) {
        // Crisp 3-blade Stardew grass tuft
        ctx.fillStyle = roll < 0.52 ? meadowAccent : meadowDark;
        ctx.fillRect(sx - 2.2, sy - 2.4, 1.3, 2.6);
        ctx.fillRect(sx - 0.3, sy - 3.4, 1.3, 3.6);
        ctx.fillRect(sx + 1.5, sy - 2.2, 1.3, 2.4);
      } else if (roll < 0.91) {
        // Sunlit bright grass tip
        ctx.fillStyle = meadowLight;
        ctx.fillRect(sx - 1.2, sy - 2.0, 1.4, 2.2);
        ctx.fillRect(sx + 0.8, sy - 2.6, 1.4, 2.6);
      } else if (season === 'autumn') {
        // Scattered fallen crimson, burnt-orange & gold autumn leaves resting in the meadow!
        ctx.fillStyle =
          lighting === 'moonlit'
            ? (roll < 0.95 ? '#8c4434' : '#b38844')
            : roll < 0.94
            ? '#c94524'
            : roll < 0.97
            ? '#e8822e'
            : '#f2c444';
        ctx.fillRect(sx, sy, 2.3, 1.6);
      } else {
        // Tiny wildflowers / clover blossom speck (extra pink cherry petals in Spring!)
        ctx.fillStyle =
          lighting === 'moonlit'
            ? '#8ec7b8'
            : season === 'spring'
            ? (roll < 0.955 ? '#ffc4d8' : roll < 0.98 ? '#fff6c4' : '#b8e0ff')
            : roll < 0.96
            ? '#fff5b8'
            : roll < 0.98
            ? '#ffd2e4'
            : '#d4f0ff';
        ctx.fillRect(sx, sy, 1.9, 1.9);
      }
    }
  } else {
    // 1. Fresh sunlit base meadow gradient (extends seamlessly across full overscan margin!)
    const bg = ctx.createLinearGradient(-padX, -padY, cssW + padX, cssH + padY);
    bg.addColorStop(0, pal.meadowTop);
    bg.addColorStop(0.52, pal.meadowMid);
    bg.addColorStop(1, pal.meadowDeep);
    ctx.fillStyle = bg;
    ctx.fillRect(-padX, -padY, fullW, fullH);

    // Subtle sunlit warm pool across the central clearing (fades cleanly to own RGB!)
    const clearingGlow = ctx.createRadialGradient(
      cssW * 0.48,
      cssH * 0.48,
      cssH * 0.05,
      cssW * 0.5,
      cssH * 0.5,
      cssW * 0.62
    );
    clearingGlow.addColorStop(0, hexToRgba(pal.meadowSun, lighting === 'moonlit' ? 0.14 : 0.28));
    clearingGlow.addColorStop(1, hexToRgba(pal.meadowSun, 0));
    ctx.fillStyle = clearingGlow;
    ctx.fillRect(-padX, -padY, fullW, fullH);

    // 2. Calm, velvety dappled sunlit & clover pools (zero dark halo!)
    for (let i = 0; i < 24; i++) {
      const wx = rng.range(-48, 48);
      const wy = rng.range(-34, 34);
      const [sx, sy] = vp.projectGround([wx, wy]);
      const rx = rng.range(5.5, 13.5) * vp.scale;
      const ry = rx * 0.54;
      const isSun = rng.chance(0.58);
      const col = isSun ? pal.meadowSun : pal.meadowShade;
      const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, rx);
      grad.addColorStop(0, hexToRgba(col, isSun ? 0.24 : 0.15));
      grad.addColorStop(1, hexToRgba(col, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(sx, sy, rx, ry, -0.25, 0, Math.PI * 2);
      ctx.fill();
    }

    // Tactile gouache paper grain overlay
    const pat = ctx.createPattern(getPaperGrainCanvas(), 'repeat');
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(-padX, -padY, fullW, fullH);
    }
  }

  // 3. Soft warm primary farm floor + subtle row bands
  const primaryArea = parcel.farmAreas.find((f) => f.role === 'primary' || f.farmId === 'orchard');
  if (primaryArea) {
    const corners = primaryArea.outline.map((pt) => vp.projectGround(pt));
    ctx.save();
    ctx.beginPath();
    corners.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
    ctx.closePath();
    ctx.fillStyle = pixelArt ? pxTurf.orchard : pal.orchardFloor;
    ctx.fill();
    ctx.clip();

    const rows = primaryArea.pattern.rows || 3;
    const h = primaryArea.heading || 0;
    const toW = (u, v) => localToWorld2D(primaryArea.center, h, [u, v]);
    for (let r = 0; r < rows; r++) {
      const v0 = -primaryArea.d * 0.5 + (primaryArea.d * (r + 0.15)) / rows;
      const v1 = -primaryArea.d * 0.5 + (primaryArea.d * (r + 0.62)) / rows;
      const band = [
        toW(-primaryArea.w * 0.5, v0),
        toW(primaryArea.w * 0.5, v0),
        toW(primaryArea.w * 0.5, v1),
        toW(-primaryArea.w * 0.5, v1),
      ].map((pt) => vp.projectGround(pt));
      ctx.fillStyle = pixelArt ? pxTurf.strip : pal.orchardStrip;
      ctx.globalAlpha = 0.36;
      ctx.beginPath();
      band.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
      ctx.closePath();
      ctx.fill();
    }

    // Cozy central sandy garden aisle for vegetable & flower gardens
    if (primaryArea.farmId === 'vegetable' || primaryArea.farmId === 'flower') {
      const aisleHalf = primaryArea.farmId === 'vegetable' ? 0.82 : 0.48;
      const aisle = [
        toW(-primaryArea.w * 0.44, -aisleHalf),
        toW(primaryArea.w * 0.44, -aisleHalf),
        toW(primaryArea.w * 0.44, aisleHalf),
        toW(-primaryArea.w * 0.44, aisleHalf),
      ].map((pt) => vp.projectGround(pt));
      ctx.fillStyle = pal.pathBase;
      ctx.globalAlpha = primaryArea.farmId === 'vegetable' ? 0.56 : 0.3;
      ctx.beginPath();
      aisle.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  drawWoodlandFloor(ctx, parcel, vp, pal);

  // In Low-Poly 3D mode, crisp faceted meadow triangles, 3D grass blades & beveled polygonal paths
  // are drawn natively at full viewport resolution on top of the clean meadow/orchard base!
  if (lowPoly3D) {
    groundCache.set(key, off);
    if (groundCache.size > 16) {
      const oldest = groundCache.keys().next().value;
      groundCache.delete(oldest);
    }
    return off;
  }

  // 4. Sparse, delicate meadow grass tufts
  ctx.lineCap = 'round';
  for (let i = 0; i < 110; i++) {
    const wx = rng.range(-38, 38);
    const wy = rng.range(-26, 26);
    const [sx, sy] = vp.projectGround([wx, wy]);
    const h = rng.range(3.0, 6.0);
    ctx.strokeStyle = rng.chance(0.5) ? pal.meadowDeep : pal.meadowSun;
    ctx.globalAlpha = 0.50;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(sx - 2.4, sy);
    ctx.lineTo(sx - 3.8, sy - h);
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + 0.4, sy - h * 1.15);
    ctx.moveTo(sx + 2.4, sy);
    ctx.lineTo(sx + 4.0, sy - h * 0.9);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // 5. Organic variable-width farm lanes across 4 distinct gravel & stone surfaces
  // (`warm-sand`, `river-gravel`, `flagstone`, `red-clay`)
  const pathPal = pal.pathStyles?.[pathStyle] || {
    edge: pal.pathEdge,
    base: pal.pathBase,
    light: pal.pathLight,
    speck: pal.pathSpeck,
    stone: pal.pathBase,
  };
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Precompute projected organic ribbons for all paths so borders, fills, highlights,
  // and pebbles render in unified passes (seamless junctions with zero overlapping cap seams!)
  const pathGeom = parcel.paths.map((path) => {
    const pts = path.samples.map((p) => vp.projectGround(p));
    const baseHalf = path.width * vp.scale * 0.46;
    const pRng = createRng(`${parcel.seed}::path:${path.id}`);
    const phase = pRng.range(0, Math.PI * 2);

    const leftEdge = [];
    const rightEdge = [];
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      const dx = next[0] - prev[0];
      const dy = next[1] - prev[1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const wL = baseHalf * (1 + 0.14 * Math.sin(i * 0.65 + phase) + 0.07 * Math.cos(i * 1.4));
      const wR = baseHalf * (1 + 0.14 * Math.cos(i * 0.58 - phase) + 0.07 * Math.sin(i * 1.3));
      leftEdge.push([pts[i][0] + nx * wL, pts[i][1] + ny * wL, nx, ny, wL]);
      rightEdge.push([pts[i][0] - nx * wR, pts[i][1] - ny * wR, nx, ny, wR]);
    }
    return { path, pts, baseHalf, pRng, leftEdge, rightEdge };
  });

  const fillRibbon = ({ pts, leftEdge, rightEdge }, scale, color, alpha = 1) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const x = pts[i][0] + leftEdge[i][2] * leftEdge[i][4] * scale;
      const y = pts[i][1] + leftEdge[i][3] * leftEdge[i][4] * scale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let i = pts.length - 1; i >= 0; i--) {
      const x = pts[i][0] - rightEdge[i][2] * rightEdge[i][4] * scale;
      const y = pts[i][1] - rightEdge[i][3] * rightEdge[i][4] * scale;
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();

    const rStart = (leftEdge[0][4] + rightEdge[0][4]) * 0.5 * scale;
    const last = pts.length - 1;
    const rEnd = (leftEdge[last][4] + rightEdge[last][4]) * 0.5 * scale;
    ctx.beginPath();
    ctx.arc(pts[0][0], pts[0][1], rStart, 0, Math.PI * 2);
    ctx.arc(pts[last][0], pts[last][1], rEnd, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Pass 1: Unified earth borders across all lanes & spurs (hard opaque Stardew rim in Pixel Art!)
  for (const g of pathGeom) fillRibbon(g, pixelArt ? 1.14 : 1.20, pathPal.edge, pixelArt ? 1.0 : 0.54);
  // Pass 2: Unified main gravel/sand surface fills
  for (const g of pathGeom) fillRibbon(g, 1.00, pathPal.base, pixelArt ? 1.0 : 0.98);
  // Pass 3: Sunlit center crown highlights
  for (const g of pathGeom)
    fillRibbon(g, 0.56, pathPal.light, pixelArt ? 0.72 : pathStyle === 'flagstone' ? 0.34 : 0.52);

  // Pass 4: Surface-specific pebble, crushed-gravel, or hand-laid flagstone brushwork
  for (const { pts, baseHalf, pRng, leftEdge, rightEdge } of pathGeom) {
    if (pathStyle === 'flagstone') {
      // Hand-laid flat stepping flagstones following the lane tangent!
      for (let i = 1; i < pts.length - 1; i += 2) {
        const [px, py] = pts[i];
        const prev = pts[Math.max(0, i - 1)];
        const next = pts[Math.min(pts.length - 1, i + 1)];
        const ang = Math.atan2(next[1] - prev[1], next[0] - prev[0]);
        const perp = ang + Math.PI * 0.5;
        const lat = (i % 4 === 1 ? -1 : 1) * baseHalf * pRng.range(0.08, 0.34);
        const sx = px + Math.cos(perp) * lat;
        const sy = py + Math.sin(perp) * lat;
        const rx = Math.max(3.2, baseHalf * pRng.range(0.32, 0.46));
        const ry = Math.max(2.1, baseHalf * pRng.range(0.19, 0.28));
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(ang + pRng.range(-0.18, 0.18));
        ctx.fillStyle = pRng.chance(0.45) ? pathPal.light : pathPal.stone;
        ctx.strokeStyle = pathPal.speck;
        ctx.globalAlpha = pixelArt ? 0.92 : 0.72;
        ctx.lineWidth = pixelArt ? 1.0 : 0.85;
        ctx.beginPath();
        ctx.roundRect(-rx, -ry, rx * 2, ry * 2, Math.min(rx, ry) * 0.65);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    } else if (pathStyle === 'river-gravel' || pathStyle === 'red-clay') {
      // Dense crisp crushed-stone / river-pebble texture across the full roadbed
      const pebblesPerStep = pathStyle === 'river-gravel' ? 4 : 3;
      for (let i = 1; i < pts.length - 1; i++) {
        const [px, py] = pts[i];
        for (let k = 0; k < pebblesPerStep; k++) {
          const ox = pRng.range(-baseHalf * 0.86, baseHalf * 0.86);
          const oy = pRng.range(-baseHalf * 0.58, baseHalf * 0.58);
          const roll = pRng();
          ctx.fillStyle =
            roll < 0.36 ? pathPal.speck : roll < 0.72 ? pathPal.stone : pathPal.light;
          ctx.globalAlpha = roll < 0.36 ? 0.56 : 0.64;
          ctx.beginPath();
          ctx.ellipse(
            px + ox,
            py + oy,
            pRng.range(1.2, 2.7),
            pRng.range(0.8, 1.7),
            pRng.range(0, Math.PI),
            0,
            Math.PI * 2
          );
          ctx.fill();
        }
      }
    } else {
      // Classic warm packed-sand subtle mineral specks
      for (let i = 1; i < pts.length - 1; i += 2) {
        const [px, py] = pts[i];
        const ox = pRng.range(-baseHalf * 0.72, baseHalf * 0.72);
        const oy = pRng.range(-baseHalf * 0.5, baseHalf * 0.5);
        ctx.fillStyle = pRng.chance(0.5) ? pathPal.speck : pathPal.light;
        ctx.globalAlpha = 0.48;
        ctx.beginPath();
        ctx.ellipse(px + ox, py + oy, pRng.range(1.2, 2.5), pRng.range(0.8, 1.6), 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Stardew-style overhanging seasonal turf/snow scallops along path shoulders (skipping junctions!)
    if (pixelArt) {
      const grassBase = pxTurf.base;
      const grassShade = pxTurf.accent;
      const grassTip = pxTurf.light;

      const insideOtherPath = (x, y, selfPath) => {
        for (const other of pathGeom) {
          if (other.path === selfPath) continue;
          const r2 = (other.baseHalf * 0.96) ** 2;
          for (let j = 0; j < other.pts.length; j += 2) {
            const dx = x - other.pts[j][0];
            const dy = y - other.pts[j][1];
            if (dx * dx + dy * dy < r2) return true;
          }
        }
        return false;
      };

      const selfPath = pathGeom.find((g) => g.pts === pts)?.path;
      for (let i = 1; i < pts.length - 1; i += 2) {
        for (const edge of [leftEdge[i], rightEdge[i]]) {
          const ex = edge[0];
          const ey = edge[1];
          if (insideOtherPath(ex, ey, selfPath)) continue;
          const toothW = pRng.range(2.2, 3.8);
          const toothH = pRng.range(2.2, 3.6);
          // Crisp dark-green under-lip + emerald grass scallop tooth dipping gently over the dirt edge
          ctx.fillStyle = grassShade;
          ctx.fillRect(ex - toothW * 0.5, ey - 0.5, toothW, toothH + 0.9);
          ctx.fillStyle = grassBase;
          ctx.fillRect(ex - toothW * 0.5, ey - 1.4, toothW, toothH);
          if (pRng.chance(0.42)) {
            ctx.fillStyle = grassTip;
            ctx.fillRect(ex - 0.9, ey - 2.4, 1.7, 1.7);
          }
        }
      }
    } else {
      // Gentle meadow grass tufts hugging path shoulders
      for (let i = 1; i < pts.length - 1; i += 6) {
        const side = i % 12 === 1 ? leftEdge[i] : rightEdge[i];
        ctx.strokeStyle = pal.meadowDeep;
        ctx.globalAlpha = 0.65;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(side[0], side[1] + 1);
        ctx.lineTo(side[0] - 2.5, side[1] - 4.2);
        ctx.moveTo(side[0], side[1] + 1);
        ctx.lineTo(side[0] + 2.2, side[1] - 3.8);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  if (groundCache.size > 9) {
    const oldest = groundCache.keys().next().value;
    groundCache.delete(oldest);
  }
  groundCache.set(key, off);
  return off;
}
