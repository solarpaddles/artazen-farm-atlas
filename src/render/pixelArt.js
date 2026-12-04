/**
 * Pure-code 16-bit Cozy Pixel Art Post-Processor:
 * 1. Curated hue-shifted Stardew-inspired farm palettes (Day, Golden, Moonlit)
 *    precomputed into O(1) 32x32x32 perceptual Oklab RGB lookup tables.
 * 2. Real-time De-AA edge snapping + crisp ink outline preservation.
 * 3. World-locked subtle 2x2 Bayer ordered dithering (zero pan crawl) for
 *    classic 16-bit water & shadow transitions.
 * 4. 1px sunlit top-left bevel highlight pass on zoomed views (2x / 3.5x) so
 *    roofs, timbers, fences, stone walls, and canopies pop with tactile depth.
 */

// Curated 72-color hue-shifted cozy farm palette (Day)
// Ramps intentionally shift warmer toward sunlit yellow-cream in highlights
// and cooler toward deep teal/indigo/espresso in shadows.
const DAY_COZY_PALETTE = [
  // Crisp warm & cool dark outlines
  '#16261a', '#241812', '#1d2230', '#332016', '#213824', '#2e3342',
  // Cool lush emerald meadow grass ramp (honoring crisp cool Day turf)
  '#2c6634', '#397b3c', '#489444', '#5bb252', '#73c664', '#92da7c',
  // Orchard / foliage / tree canopy & crop greens (hue-shifted deep teal-green -> warm sunlit leaf)
  '#1d442d', '#2b5e34', '#3b7c37', '#529e3d', '#74bf48', '#a0dc5a', '#c6ea78',
  // Warm earth, packed-sand paths & golden cedar timber ramp
  '#4a2818', '#683a1f', '#884f29', '#a96834', '#c78544', '#dda864', '#ecd092', '#f7e7ba',
  // Warm path stone / gravel / sandy soil
  '#6e5b48', '#8d7962', '#ad9a80', '#cbb99a', '#dfd1b6',
  // Terracotta roofs, barn red, apples & poppy blossoms
  '#5a1b20', '#842224', '#b02c28', '#d4482c', '#e66c36', '#f2944c', '#f7bc74',
  // Pink / rose / berry blossoms
  '#8c2848', '#c64068', '#e66c8e', '#f5a2ba', '#fcd2dc',
  // Creek water & sky blue ramp (deep teal shadow -> bright turquoise -> crisp foam)
  '#1b4458', '#275e78', '#367e9c', '#4c9eb8', '#68bdd2', '#90d8e6', '#c8eef6',
  // Slate roofs, cobblestones, bridges & chimneys
  '#38445c', '#4c5e80', '#5f7aa6', '#7a96c2', '#646b70', '#868d90', '#a9b0b0', '#cbd0cc', '#e5e7e0',
  // Sunflowers, wheat, honey & warm lantern gold
  '#9e6816', '#c88c1e', '#eab42c', '#f8d64c', '#fff098',
  // Lavender, grapes & twilight accents
  '#4a346e', '#6c4ea0', '#9272cc', '#b89ee6',
  // Skin tones, cream wool & pure highlights
  '#8a5238', '#bc7c56', '#df9e74', '#f2be96', '#f8f9f2',
];

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function srgbToLinear(c) {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

// Björn Ottosson's Oklab perceptual color space conversion
function rgbToOklab(r, g, b) {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);

  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}

function buildLightingPalette(lighting, season = 'summer') {
  const base = DAY_COZY_PALETTE.map(hexToRgb);

  // Append season-specific hue-shifted color anchors before lighting adjustment
  if (season === 'spring') {
    base.push(
      ...[
        '#72c856', '#8ade66', '#a8ed7e', '#56ad48', // fresh spring grass
        '#6e2f48', '#b85472', '#ec8ea8', '#ffc4d6', '#ffe8f0', // cherry-blossom ramp
      ].map(hexToRgb)
    );
  } else if (season === 'autumn') {
    base.push(
      ...[
        '#5c5224', '#7e7330', '#a4943e', '#c6b04e', '#e2cc6a', // golden harvest turf
        '#421814', '#7c281c', '#bc4622', '#e47c2e', '#f7b848', // blazing crimson-maple oak ramp
        '#6c4816', '#ad7822', '#dda836', '#f7d460', // golden willow ramp
        '#683a24', '#9e5428', '#d47c38', // fallen leaves & russet shrubs
      ].map(hexToRgb)
    );
  } else if (season === 'winter') {
    base.push(
      ...[
        '#203448', '#3c5870', '#66849e', '#92afc6', '#b8d0e2', '#d8e7f2', '#eef6fc', '#ffffff', // crisp snow & frost ramp
        '#204c54', '#387478', '#74a8b0', '#c4dfe6', // snow-frosted evergreen pine ramp
        '#7892aa', '#a4bace', '#cad9e6', '#e4eef6', // snowy path & stone ramp
        '#326c92', '#5296bc', '#88c8e2', '#c8ebf8', // icy winter creek ramp
      ].map(hexToRgb)
    );
  }

  if (lighting === 'day') return base;

  if (lighting === 'golden') {
    // Golden Hour: sunlit hues warm toward honey-amber; shadows shift subtle cozy plum-brown
    const out = base.map(([r, g, b]) => {
      const luma = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
      const nr = Math.min(255, Math.round(r * (1.06 + luma * 0.08) + 8 * luma));
      const ng = Math.min(255, Math.round(g * (0.98 + luma * 0.04) + 2));
      const nb = Math.max(0, Math.min(255, Math.round(b * (0.82 - (1 - luma) * 0.04) + (1 - luma) * 10)));
      return [nr, ng, nb];
    });
    // Guarantee crisp warm-golden grass & lantern amber anchors
    out.push([144, 180, 66], [120, 155, 52], [170, 201, 84], [92, 126, 38], [255, 224, 126], [248, 176, 72]);
    if (season === 'winter') {
      out.push([246, 234, 226], [226, 214, 214], [186, 190, 204], [255, 246, 238]);
    }
    return out;
  }

  // Moonlit Dusk: deep indigo-emerald twilight + crisp warm lantern/window embers & firefly cream
  const out = base.map(([r, g, b]) => {
    const luma = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
    // Preserve bright warm emissive yellows/oranges so cottage windows & lanterns still glow warm!
    const isWarmGlow = r > 205 && g > 140 && b < 130;
    if (isWarmGlow) return [r, g, b];
    const nr = Math.max(0, Math.min(255, Math.round(r * 0.54 + 10 * luma)));
    const ng = Math.max(0, Math.min(255, Math.round(g * 0.66 + 16 * luma)));
    const nb = Math.max(0, Math.min(255, Math.round(b * 0.78 + 26 + 14 * luma)));
    return [nr, ng, nb];
  });
  // Explicit moonlit meadow, silver-water, lantern & glowing spore anchors
  out.push(
    [28, 51, 44], [34, 61, 52], [44, 77, 64], [58, 98, 82],
    [32, 62, 86], [48, 88, 118], [76, 122, 148], [142, 199, 184],
    [255, 240, 156], [255, 212, 112], [242, 166, 68], [156, 252, 224]
  );
  if (season === 'winter') {
    out.push([56, 80, 108], [84, 114, 142], [116, 148, 176], [158, 188, 212], [202, 224, 240]);
  } else if (season === 'autumn') {
    out.push([68, 66, 54], [90, 86, 68], [134, 66, 48], [176, 104, 58], [176, 142, 72]);
  }
  return out;
}

const lutCache = new Map();

/**
 * Returns a cached 32x32x32 RGB -> Cozy Palette lookup table (Uint8Array of length 32768 * 3).
 * Precomputed once per lighting + season pair using perceptual Oklab distance.
 */
export function getCozyPaletteLUT(lighting = 'day', season = 'summer') {
  const key = `${lighting}|${season}`;
  if (lutCache.has(key)) return lutCache.get(key);

  const palRgb = buildLightingPalette(lighting, season);
  const palLab = palRgb.map(([r, g, b]) => rgbToOklab(r, g, b));
  const lut = new Uint8Array(32 * 32 * 32 * 3);

  for (let ri = 0; ri < 32; ri++) {
    const r = (ri << 3) | 4;
    for (let gi = 0; gi < 32; gi++) {
      const g = (gi << 3) | 4;
      for (let bi = 0; bi < 32; bi++) {
        const b = (bi << 3) | 4;
        const [L, A, B] = rgbToOklab(r, g, b);
        let bestDist = 1e9;
        let bestK = 0;
        for (let k = 0; k < palLab.length; k++) {
          const p = palLab[k];
          const dL = (L - p[0]) * 1.15; // slight lightness priority keeps crisp shading ramps
          const dA = A - p[1];
          const dB = B - p[2];
          const d = dL * dL + dA * dA + dB * dB;
          if (d < bestDist) {
            bestDist = d;
            bestK = k;
          }
        }
        const outIdx = ((ri << 10) | (gi << 5) | bi) * 3;
        const c = palRgb[bestK];
        lut[outIdx] = c[0];
        lut[outIdx + 1] = c[1];
        lut[outIdx + 2] = c[2];
      }
    }
  }

  lutCache.set(key, lut);
  return lut;
}

function lookupLut(lut, r, g, b) {
  const ri = Math.max(0, Math.min(31, r >> 3));
  const gi = Math.max(0, Math.min(31, g >> 3));
  const bi = Math.max(0, Math.min(31, b >> 3));
  return ((ri << 10) | (gi << 5) | bi) * 3;
}

// World-locked 2x2 Bayer matrix thresholds scaled to [-0.5, +0.5]
const BAYER_2X2 = [
  [-0.375, 0.125],
  [0.375, -0.125],
];

/**
 * Full-farm world-locked 16-bit Stardew Pixel Art processor:
 * - Oklab hue-shifted cozy palette LUT
 * - Real-time De-AA edge snapping + unbroken ink outlines
 * - Subtle world-locked 2x2 Bayer dithering on smooth gradients (water/shadows)
 * - 1px sunlit top-left bevel highlights at 2x / 3.5x
 */
export function renderStardewPixelBuffer(hiCtx, hiW, hiH, outCtx, pixW, pixH, options = {}) {
  const {
    cellPx = 2,
    phaseX = 0,
    phaseY = 0,
    worldCellOffsetX = 0,
    worldCellOffsetY = 0,
    lighting = 'day',
    season = 'summer',
  } = options;

  const lut = getCozyPaletteLUT(lighting, season);
  const src = hiCtx.getImageData(0, 0, hiW, hiH).data;
  const dstImg = outCtx.createImageData(pixW, pixH);
  const dst = dstImg.data;
  const satBoost = lighting === 'moonlit' ? 1.12 : 1.15;

  // 1x overview fast path: crisp 1:1 Oklab hue-shifted 16-bit map (zero outline bloat!)
  if (cellPx <= 1) {
    for (let py = 0; py < pixH; py++) {
      const bRow = BAYER_2X2[(py + worldCellOffsetY) & 1];
      const rowOff = py * pixW;
      for (let px = 0; px < pixW; px++) {
        const idx = (rowOff + px) << 2;
        const r = src[idx];
        const g = src[idx + 1];
        const b = src[idx + 2];
        const luma = r * 0.299 + g * 0.587 + b * 0.114;
        // Very subtle dither only on midtone water/shadow gradients
        const dither = luma > 68 && luma < 220 ? bRow[(px + worldCellOffsetX) & 1] * 9 : 0;
        const cr = (luma + (r - luma) * satBoost - 128) * 1.05 + 128 + dither;
        const cg = (luma + (g - luma) * satBoost - 128) * 1.05 + 128 + dither;
        const cb = (luma + (b - luma) * satBoost - 128) * 1.05 + 128 + dither;
        const li = lookupLut(lut, cr | 0, cg | 0, cb | 0);
        dst[idx] = lut[li];
        dst[idx + 1] = lut[li + 1];
        dst[idx + 2] = lut[li + 2];
        dst[idx + 3] = 255;
      }
    }
    outCtx.putImageData(dstImg, 0, 0);
    return;
  }

  // Pass 1: Ink-preserving + De-AA sampling + world-locked 2x2 Bayer dither + Oklab LUT
  const half = cellPx * 0.5;
  const off = cellPx >= 3 ? Math.max(1, Math.floor(cellPx * 0.34)) : 1;
  // Track which output pixels are crisp dark ink so Pass 2 can add 1px top-left sunlit bevels!
  const inkMask = new Uint8Array(pixW * pixH);

  for (let py = 0; py < pixH; py++) {
    const cy = Math.max(0, Math.min(hiH - 1, Math.floor(py * cellPx + phaseY + half)));
    const yUp = Math.max(0, cy - off);
    const yDn = Math.min(hiH - 1, cy + off);
    const rowC = cy * hiW;
    const rowU = yUp * hiW;
    const rowD = yDn * hiW;
    const dstRow = py * pixW;
    const bRow = BAYER_2X2[(py + worldCellOffsetY) & 1];

    for (let px = 0; px < pixW; px++) {
      const cx = Math.max(0, Math.min(hiW - 1, Math.floor(px * cellPx + phaseX + half)));
      const xLt = Math.max(0, cx - off);
      const xRt = Math.min(hiW - 1, cx + off);

      const ci = (rowC + cx) << 2;
      let r = src[ci];
      let g = src[ci + 1];
      let b = src[ci + 2];
      const cLuma = r * 0.299 + g * 0.587 + b * 0.114;

      const n1 = (rowU + cx) << 2;
      const n2 = (rowD + cx) << 2;
      const n3 = (rowC + xLt) << 2;
      const n4 = (rowC + xRt) << 2;

      const l1 = src[n1] * 0.299 + src[n1 + 1] * 0.587 + src[n1 + 2] * 0.114;
      const l2 = src[n2] * 0.299 + src[n2 + 1] * 0.587 + src[n2 + 2] * 0.114;
      const l3 = src[n3] * 0.299 + src[n3 + 1] * 0.587 + src[n3 + 2] * 0.114;
      const l4 = src[n4] * 0.299 + src[n4 + 1] * 0.587 + src[n4 + 2] * 0.114;

      let minLuma = cLuma;
      let minIdx = ci;
      let maxLuma = cLuma;
      let maxIdx = ci;

      if (l1 < minLuma) { minLuma = l1; minIdx = n1; }
      if (l1 > maxLuma) { maxLuma = l1; maxIdx = n1; }
      if (l2 < minLuma) { minLuma = l2; minIdx = n2; }
      if (l2 > maxLuma) { maxLuma = l2; maxIdx = n2; }
      if (l3 < minLuma) { minLuma = l3; minIdx = n3; }
      if (l3 > maxLuma) { maxLuma = l3; maxIdx = n3; }
      if (l4 < minLuma) { minLuma = l4; minIdx = n4; }
      if (l4 > maxLuma) { maxLuma = l4; maxIdx = n4; }

      let isInk = cLuma < 66;
      const edgeSpan = maxLuma - minLuma;

      if (minIdx !== ci && minLuma < 80 && minLuma < cLuma - 28) {
        r = src[minIdx];
        g = src[minIdx + 1];
        b = src[minIdx + 2];
        isInk = true;
      } else if (edgeSpan > 50 && cLuma > minLuma + 12 && cLuma < maxLuma - 12) {
        // Real-time De-AA edge snapper
        const snapIdx = cLuma - minLuma < maxLuma - cLuma ? minIdx : maxIdx;
        r = src[snapIdx];
        g = src[snapIdx + 1];
        b = src[snapIdx + 2];
        isInk = (r * 0.299 + g * 0.587 + b * 0.114) < 66;
      }

      const luma = r * 0.299 + g * 0.587 + b * 0.114;
      // Apply world-locked 2x2 Bayer dither ONLY on smooth low-contrast surfaces (water, shadows, gradients),
      // keeping ink outlines and sharp object edges 100% solid and clean!
      const isSmoothGradient = !isInk && edgeSpan < 24 && luma > 64 && luma < 224;
      const dither = isSmoothGradient ? bRow[(px + worldCellOffsetX) & 1] * 14 : 0;

      const cr = (luma + (r - luma) * satBoost - 128) * 1.05 + 128 + dither;
      const cg = (luma + (g - luma) * satBoost - 128) * 1.05 + 128 + dither;
      const cb = (luma + (b - luma) * satBoost - 128) * 1.05 + 128 + dither;

      const li = lookupLut(lut, cr | 0, cg | 0, cb | 0);
      const cellIdx = dstRow + px;
      const di = cellIdx << 2;
      dst[di] = lut[li];
      dst[di + 1] = lut[li + 1];
      dst[di + 2] = lut[li + 2];
      dst[di + 3] = 255;
      if (isInk) inkMask[cellIdx] = 1;
    }
  }

  // Pass 2: 1px Sunlit Top-Left Bevel Highlights ("normal edge" crispness!)
  // Any non-ink, non-grass foreground pixel sitting directly below OR right of a crisp dark
  // outline catches a subtle warm 1-step highlight — making roofs, fences, stones & canopies pop!
  const warmR = lighting === 'moonlit' ? 10 : 20;
  const warmG = lighting === 'moonlit' ? 16 : 18;
  const warmB = lighting === 'moonlit' ? 22 : 9;

  for (let py = 1; py < pixH - 1; py++) {
    const row = py * pixW;
    const upRow = (py - 1) * pixW;
    const dnRow = (py + 1) * pixW;
    for (let px = 1; px < pixW - 1; px++) {
      const idx = row + px;
      if (inkMask[idx]) continue;

      // Must sit directly under or right of a dark ink rim, and have a non-ink interior below-right
      const rimAbove = inkMask[upRow + px];
      const rimLeft = inkMask[idx - 1];
      if (!rimAbove && !rimLeft) continue;
      if (inkMask[dnRow + px] && inkMask[idx + 1]) continue; // skip tiny 1px specks

      const di = idx << 2;
      const r = dst[di];
      const g = dst[di + 1];
      const b = dst[di + 2];
      const luma = r * 0.299 + g * 0.587 + b * 0.114;

      // Skip already-white pixels, very dark shadows, and pure base meadow grass
      if (luma < 72 || luma > 224) continue;
      const isBaseGrass = g > r + 42 && g > b + 40 && luma > 110 && luma < 168;
      if (isBaseGrass) continue;

      const li = lookupLut(
        lut,
        Math.min(255, r + warmR),
        Math.min(255, g + warmG),
        Math.min(255, b + warmB)
      );
      dst[di] = lut[li];
      dst[di + 1] = lut[li + 1];
      dst[di + 2] = lut[li + 2];
    }
  }

  outCtx.putImageData(dstImg, 0, 0);
}

/**
 * Transparent-aware version for isolated Asset Workbench specimens
 * (same hue-shifted Oklab cozy palette LUT + De-AA + 1px sunlit top-left bevel!).
 */
export function renderStardewSpecimenBuffer(hiCtx, hiW, hiH, outCtx, pixW, pixH, options = {}) {
  const { cellPx = 4, lighting = 'day', season = 'summer' } = options;
  const lut = getCozyPaletteLUT(lighting, season);
  const src = hiCtx.getImageData(0, 0, hiW, hiH).data;
  const dstImg = outCtx.createImageData(pixW, pixH);
  const dst = dstImg.data;
  const half = cellPx * 0.5;
  const off = cellPx >= 3 ? Math.max(1, Math.floor(cellPx * 0.30)) : 1;
  const satBoost = lighting === 'moonlit' ? 1.12 : 1.15;
  const inkMask = new Uint8Array(pixW * pixH);

  for (let py = 0; py < pixH; py++) {
    const cy = Math.min(hiH - 1, Math.floor(py * cellPx + half));
    const yUp = Math.max(0, cy - off);
    const yDn = Math.min(hiH - 1, cy + off);
    const rowC = cy * hiW;
    const rowU = yUp * hiW;
    const rowD = yDn * hiW;
    const dstRow = py * pixW;

    for (let px = 0; px < pixW; px++) {
      const cx = Math.min(hiW - 1, Math.floor(px * cellPx + half));
      const xLt = Math.max(0, cx - off);
      const xRt = Math.min(hiW - 1, cx + off);
      const ci = (rowC + cx) << 2;
      const cellIdx = dstRow + px;
      const di = cellIdx << 2;
      const a = src[ci + 3];

      if (a < 28) {
        dst[di + 3] = 0;
        continue;
      }
      if (a < 130) {
        const li = lookupLut(lut, src[ci], src[ci + 1], src[ci + 2]);
        dst[di] = lut[li];
        dst[di + 1] = lut[li + 1];
        dst[di + 2] = lut[li + 2];
        dst[di + 3] = a < 68 ? 64 : 114;
        continue;
      }

      let r = src[ci];
      let g = src[ci + 1];
      let b = src[ci + 2];
      const cLuma = r * 0.299 + g * 0.587 + b * 0.114;

      let minLuma = cLuma;
      let minIdx = ci;
      let maxLuma = cLuma;
      let maxIdx = ci;
      const checks = [(rowU + cx) << 2, (rowD + cx) << 2, (rowC + xLt) << 2, (rowC + xRt) << 2];
      for (let k = 0; k < 4; k++) {
        const ni = checks[k];
        if (src[ni + 3] < 160) continue;
        const nl = src[ni] * 0.299 + src[ni + 1] * 0.587 + src[ni + 2] * 0.114;
        if (nl < minLuma) { minLuma = nl; minIdx = ni; }
        if (nl > maxLuma) { maxLuma = nl; maxIdx = ni; }
      }

      let isInk = cLuma < 66;
      if (minIdx !== ci && minLuma < 82 && minLuma < cLuma - 28) {
        r = src[minIdx];
        g = src[minIdx + 1];
        b = src[minIdx + 2];
        isInk = true;
      } else if (maxLuma - minLuma > 52 && cLuma > minLuma + 12 && cLuma < maxLuma - 12) {
        const snapIdx = cLuma - minLuma < maxLuma - cLuma ? minIdx : maxIdx;
        r = src[snapIdx];
        g = src[snapIdx + 1];
        b = src[snapIdx + 2];
        isInk = (r * 0.299 + g * 0.587 + b * 0.114) < 66;
      }

      const luma = r * 0.299 + g * 0.587 + b * 0.114;
      const cr = (luma + (r - luma) * satBoost - 128) * 1.05 + 128;
      const cg = (luma + (g - luma) * satBoost - 128) * 1.05 + 128;
      const cb = (luma + (b - luma) * satBoost - 128) * 1.05 + 128;
      const li = lookupLut(lut, cr | 0, cg | 0, cb | 0);
      dst[di] = lut[li];
      dst[di + 1] = lut[li + 1];
      dst[di + 2] = lut[li + 2];
      dst[di + 3] = 255;
      if (isInk) inkMask[cellIdx] = 1;
    }
  }

  // 1px sunlit top-left bevel highlight on opaque specimen pixels
  const warmR = lighting === 'moonlit' ? 10 : 18;
  const warmG = lighting === 'moonlit' ? 16 : 16;
  const warmB = lighting === 'moonlit' ? 22 : 8;
  for (let py = 1; py < pixH - 1; py++) {
    const row = py * pixW;
    const upRow = (py - 1) * pixW;
    const dnRow = (py + 1) * pixW;
    for (let px = 1; px < pixW - 1; px++) {
      const idx = row + px;
      const di = idx << 2;
      if (dst[di + 3] < 240 || inkMask[idx]) continue;
      if (!inkMask[upRow + px] && !inkMask[idx - 1]) continue;
      if (inkMask[dnRow + px] && inkMask[idx + 1]) continue;
      const luma = dst[di] * 0.299 + dst[di + 1] * 0.587 + dst[di + 2] * 0.114;
      if (luma < 72 || luma > 224) continue;
      const li = lookupLut(
        lut,
        Math.min(255, dst[di] + warmR),
        Math.min(255, dst[di + 1] + warmG),
        Math.min(255, dst[di + 2] + warmB)
      );
      dst[di] = lut[li];
      dst[di + 1] = lut[li + 1];
      dst[di + 2] = lut[li + 2];
    }
  }

  outCtx.putImageData(dstImg, 0, 0);
}
