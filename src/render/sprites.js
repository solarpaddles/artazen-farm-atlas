import { ASSETS } from '../catalog/assets.js?v=33';
import { createRng } from '../core/prng.js';

/**
 * Pluggable sprite loader + handcrafted pure-code storybook foliage & nature renderer.
 * Uses multi-scalloped organic leaf silhouettes, tiered canopy lighting,
 * rooted trunks with grass-tuft grounding, and subtle varied brushwork — zero plastic circles.
 */

const loadedImages = new Map();

export function preloadAssetSprites(onReady) {
  let pending = 0;
  for (const def of Object.values(ASSETS)) {
    if (!def.spriteUrl || loadedImages.has(def.id)) continue;
    pending++;
    const img = new Image();
    img.onload = () => {
      loadedImages.set(def.id, img);
      if (--pending === 0 && onReady) onReady();
    };
    img.onerror = () => {
      if (--pending === 0 && onReady) onReady();
    };
    img.src = def.spriteUrl;
  }
  if (pending === 0 && onReady) onReady();
}

export function drawExternalSpriteIfPresent(ctx, assetId, screenX, screenY, pixelWidth) {
  const img = loadedImages.get(assetId);
  if (!img || !img.naturalWidth) return false;
  const def = ASSETS[assetId];
  const [ax, ay] = def.groundAnchor || [0.5, 0.9];
  const aspect = img.naturalHeight / img.naturalWidth;
  const w = pixelWidth;
  const h = w * aspect;
  ctx.drawImage(img, screenX - w * ax, screenY - h * ay, w, h);
  return true;
}

/**
 * Traces an organic scalloped foliage bough (leafy undulating silhouette instead of a smooth circle).
 */
function traceScallopedCloud(ctx, cx, cy, rx, ry, bumps, rng, jitter = 0.14) {
  const pts = [];
  for (let i = 0; i < bumps; i++) {
    const a = (i / bumps) * Math.PI * 2;
    const rMod = 1 + rng.range(-jitter, jitter);
    pts.push([cx + Math.cos(a) * rx * rMod, cy + Math.sin(a) * ry * rMod]);
  }
  ctx.beginPath();
  for (let i = 0; i < bumps; i++) {
    const p0 = pts[i];
    const p1 = pts[(i + 1) % bumps];
    const midX = (p0[0] + p1[0]) * 0.5;
    const midY = (p0[1] + p1[1]) * 0.5;
    // Push control point slightly outward for lush scalloped leaf puff curves
    const vx = midX - cx;
    const vy = midY - cy;
    const puff = 1.13;
    const ctrlX = cx + vx * puff;
    const ctrlY = cy + vy * puff;
    if (i === 0) ctx.moveTo(p0[0], p0[1]);
    ctx.quadraticCurveTo(ctrlX, ctrlY, p1[0], p1[1]);
  }
  ctx.closePath();
}

function drawScallopedCluster(ctx, cx, cy, rx, ry, bumps, seedStr, fill, stroke = null, lw = 1, jitter = 0.12) {
  const rng = createRng(seedStr);
  traceScallopedCloud(ctx, cx, cy, rx, ry, bumps, rng, jitter);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

/** Tiny organic grass tufts at trunk/rock base so objects sit physically rooted in the lawn. */
function drawRootTufts(ctx, x, y, s, palette) {
  const tufts = [
    [-0.48, 0.12, 0.24],
    [-0.14, 0.18, 0.21],
    [0.24, 0.16, 0.23],
    [0.52, 0.10, 0.22],
  ];
  ctx.lineCap = 'round';
  for (const [tx, ty, h] of tufts) {
    const bx = x + tx * s;
    const by = y + ty * s;
    // Crisp dark backing stroke so root tufts stay vivid in Pixel Art
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = Math.max(1.5, s * 0.085);
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx - h * 0.45 * s, by - h * s);
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + h * 0.35 * s, by - h * 0.9 * s);
    ctx.stroke();

    ctx.strokeStyle = palette.meadowDeep;
    ctx.lineWidth = Math.max(1.0, s * 0.052);
    ctx.stroke();
  }
}

/**
 * Handcrafted Stardew-style clustered leaf-tuft rosette (3 overlapping leaf puffs).
 * Breaks smooth canopy blobs into tactile layered 16-bit foliage clusters.
 */
function drawLeafRosette(ctx, cx, cy, r, fill, shadowFill = null) {
  if (shadowFill) {
    ctx.fillStyle = shadowFill;
    ctx.beginPath();
    ctx.arc(cx + r * 0.18, cy + r * 0.34, r * 0.76, 0, Math.PI * 2);
    ctx.arc(cx - r * 0.48, cy + r * 0.32, r * 0.58, 0, Math.PI * 2);
    ctx.arc(cx + r * 0.56, cy + r * 0.28, r * 0.56, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.12, r * 0.72, 0, Math.PI * 2);
  ctx.arc(cx - r * 0.56, cy + r * 0.14, r * 0.56, 0, Math.PI * 2);
  ctx.arc(cx + r * 0.56, cy + r * 0.12, r * 0.54, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Handcrafted pure-code Storybook Oak Tree.
 * Sculpted multi-tier scalloped leafy crown, tactile clustered leaf rosettes,
 * tucked tier shadows, and bark-grooved gnarled trunk.
 */
export function drawOakTree(ctx, x, y, scalePx, palette, seedStr, variant = 0) {
  if (drawExternalSpriteIfPresent(ctx, 'tree_oak', x, y, scalePx * 4.4)) return;
  const rng = createRng(seedStr);
  const s = scalePx;
  const cols = palette.oak;
  const ink = cols[0];
  const lw = Math.max(1.15, s * 0.062);

  // Soft ground contact AO
  ctx.fillStyle = palette.ao;
  ctx.beginPath();
  ctx.ellipse(x + s * 0.08, y + s * 0.10, s * 0.82, s * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();

  // Gnarled oak trunk with graceful root buttresses & fork
  const lean = (variant - 1) * 0.08;
  ctx.fillStyle = palette.trunk[1];
  ctx.strokeStyle = palette.trunk[0];
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x - s * 0.58, y + s * 0.14);
  ctx.quadraticCurveTo(x - s * 0.22, y - s * 0.18, x - s * 0.24 + lean * s, y - s * 1.12);
  ctx.lineTo(x - s * 0.64 + lean * s, y - s * 1.66);
  ctx.lineTo(x - s * 0.40 + lean * s, y - s * 1.76);
  ctx.lineTo(x - s * 0.06 + lean * s, y - s * 1.38);
  ctx.lineTo(x + s * 0.44 + lean * s, y - s * 1.72);
  ctx.lineTo(x + s * 0.60 + lean * s, y - s * 1.58);
  ctx.lineTo(x + s * 0.24 + lean * s, y - s * 1.12);
  ctx.quadraticCurveTo(x + s * 0.22, y - s * 0.18, x + s * 0.58, y + s * 0.14);
  ctx.quadraticCurveTo(x + s * 0.14, y + s * 0.22, x, y + s * 0.14);
  ctx.quadraticCurveTo(x - s * 0.18, y + s * 0.24, x - s * 0.58, y + s * 0.14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Sunlit left bark bevel + warm highlight ridge
  ctx.fillStyle = palette.trunk[2];
  ctx.beginPath();
  ctx.moveTo(x - s * 0.36, y + s * 0.08);
  ctx.quadraticCurveTo(x - s * 0.16, y - s * 0.42, x - s * 0.17 + lean * s, y - s * 1.24);
  ctx.lineTo(x - s * 0.01 + lean * s, y - s * 1.24);
  ctx.quadraticCurveTo(x - s * 0.04, y - s * 0.42, x - s * 0.12, y + s * 0.10);
  ctx.closePath();
  ctx.fill();

  // Deep shaded right-side bark plane + vertical bark fissures & cozy knothole
  ctx.strokeStyle = palette.trunk[0];
  ctx.lineWidth = Math.max(0.95, s * 0.048);
  ctx.lineCap = 'round';
  ctx.beginPath();
  // Two vertical bark grooves following trunk curve
  ctx.moveTo(x - s * 0.05, y + s * 0.05);
  ctx.quadraticCurveTo(x - s * 0.02 + lean * s * 0.4, y - s * 0.46, x - s * 0.04 + lean * s * 0.8, y - s * 0.96);
  ctx.moveTo(x + s * 0.16, y + s * 0.06);
  ctx.quadraticCurveTo(x + s * 0.12 + lean * s * 0.5, y - s * 0.44, x + s * 0.12 + lean * s * 0.8, y - s * 0.92);
  ctx.stroke();

  // Subtle dark oak knothole nestled mid-trunk
  ctx.fillStyle = palette.trunk[0];
  ctx.beginPath();
  ctx.ellipse(x + s * 0.04 + lean * s * 0.45, y - s * 0.56, Math.max(1.4, s * 0.065), Math.max(1.9, s * 0.09), 0.1, 0, Math.PI * 2);
  ctx.fill();

  // Soft cast shadow from canopy directly onto upper trunk neck
  ctx.fillStyle = 'rgba(20, 32, 22, 0.32)';
  ctx.beginPath();
  ctx.ellipse(x + lean * s * 0.9, y - s * 1.18, s * 0.30, s * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();

  drawRootTufts(ctx, x, y, s, palette);

  // 6 organic scalloped bough masses (back-bottom to top-crown)
  const flip = variant === 1 ? -1 : 1;
  const cxBase = x + lean * s;
  const boughs = [
    // [dx, dy, rx, ry, bumps]
    [-0.96 * flip, -1.96, 0.96, 0.72, 9],
    [0.92 * flip, -1.92, 0.94, 0.70, 9],
    [-0.08 * flip, -1.86, 1.18, 0.76, 10],
    [-0.64 * flip, -2.74, 0.96, 0.76, 9],
    [0.64 * flip, -2.68, 0.92, 0.74, 9],
    [0.04 * flip, -3.14, 1.08, 0.80, 10],
  ].map(([dx, dy, rx, ry, bumps], i) => ({
    x: cxBase + (dx + rng.range(-0.08, 0.08)) * s,
    y: y + (dy + rng.range(-0.06, 0.06)) * s,
    rx: rx * rng.range(0.95, 1.07) * s,
    ry: ry * rng.range(0.94, 1.06) * s,
    bumps,
    id: `${seedStr}:b${i}`,
  }));

  // 1. Unified outer contour silhouette (clean storybook ink edge)
  for (const b of boughs) {
    drawScallopedCluster(ctx, b.x, b.y, b.rx + lw * 0.95, b.ry + lw * 0.95, b.bumps, b.id, ink);
  }
  // 2. Deep cool-forest canopy shadow base
  for (const b of boughs) {
    drawScallopedCluster(ctx, b.x, b.y, b.rx, b.ry, b.bumps, b.id, cols[1]);
  }
  // 3. Tiered vibrant emerald mid-foliage (with crisp tucked underside shade between tiers)
  for (let i = 0; i < boughs.length; i++) {
    const b = boughs[i];
    if (i >= 3) {
      drawScallopedCluster(ctx, b.x + s * 0.05, b.y + s * 0.18, b.rx * 0.92, b.ry * 0.86, b.bumps, b.id, cols[1]);
    }
    drawScallopedCluster(
      ctx,
      b.x - s * 0.06,
      b.y - s * 0.14,
      b.rx * 0.89,
      b.ry * 0.81,
      b.bumps,
      b.id,
      cols[2]
    );
  }

  // 4. Tactile clustered leaf-tuft rosettes carving depth pockets across lower & mid crown!
  const midTufts = [
    [-1.18, -1.78, 0.24],
    [-0.56, -1.62, 0.25],
    [0.14, -1.56, 0.26],
    [0.78, -1.66, 0.24],
    [1.12, -1.96, 0.22],
    [-0.92, -2.38, 0.25],
    [-0.18, -2.26, 0.26],
    [0.54, -2.32, 0.25],
    [0.98, -2.52, 0.22],
  ];
  for (const [dx, dy, tr] of midTufts) {
    drawLeafRosette(
      ctx,
      cxBase + (dx * flip + rng.range(-0.05, 0.05)) * s,
      y + (dy + rng.range(-0.04, 0.04)) * s,
      tr * s,
      cols[2],
      cols[1]
    );
  }

  // 5. Sunlit upper-left scalloped leaf clouds + overlapping bright leaf rosettes
  const sunBoughs = [boughs[0], boughs[3], boughs[5], boughs[4], boughs[2]];
  sunBoughs.forEach((b, idx) => {
    const shrink = idx < 3 ? 0.68 : 0.50;
    drawScallopedCluster(
      ctx,
      b.x - s * 0.14,
      b.y - s * 0.24,
      b.rx * shrink,
      b.ry * shrink * 0.82,
      Math.max(7, b.bumps - 2),
      `${b.id}:sun`,
      cols[3],
      null,
      0,
      0.14
    );
  });

  const sunTufts = [
    [-1.02, -2.14, 0.23],
    [-0.46, -2.02, 0.22],
    [-0.78, -2.84, 0.25],
    [-0.16, -2.68, 0.24],
    [0.44, -2.82, 0.22],
    [-0.36, -3.28, 0.25],
    [0.16, -3.22, 0.23],
  ];
  for (const [dx, dy, tr] of sunTufts) {
    drawLeafRosette(
      ctx,
      cxBase + (dx * flip + rng.range(-0.05, 0.05)) * s,
      y + (dy + rng.range(-0.04, 0.04)) * s,
      tr * s,
      cols[3],
      cols[2]
    );
  }

  // 6. Crisp spring-lime crown highlight leaf tufts (upper-left sun catchers)
  const hiTufts = [
    [-0.88, -2.96, 0.19],
    [-0.42, -3.44, 0.21],
    [0.08, -3.46, 0.18],
    [-1.12, -2.26, 0.17],
  ];
  for (const [dx, dy, tr] of hiTufts) {
    drawLeafRosette(
      ctx,
      cxBase + (dx * flip + rng.range(-0.04, 0.04)) * s,
      y + (dy + rng.range(-0.04, 0.04)) * s,
      tr * s,
      cols[4]
    );
  }
}

/**
 * Handcrafted Storybook Apple Tree — lush clustered bright-emerald crown,
 * bark-grooved trunk, jewel-like apples with tiny stems & fallen orchard fruit.
 */
export function drawAppleTree(ctx, x, y, scalePx, palette, seedStr, variant = 0) {
  if (drawExternalSpriteIfPresent(ctx, 'tree_apple', x, y, scalePx * 3.0)) return;
  const rng = createRng(seedStr);
  const s = scalePx;
  const cols = palette.apple;
  const ink = cols[0];
  const lw = Math.max(1.05, s * 0.058);

  // Subtle warm soil mulch ring under orchard tree
  ctx.fillStyle = palette.pathEdge;
  ctx.globalAlpha = 0.28;
  ctx.beginPath();
  ctx.ellipse(x, y + s * 0.08, s * 0.68, s * 0.30, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.fillStyle = palette.ao;
  ctx.beginPath();
  ctx.ellipse(x + s * 0.05, y + s * 0.07, s * 0.54, s * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();

  // Neat branching apple trunk with bark bevel
  ctx.fillStyle = palette.trunk[1];
  ctx.strokeStyle = palette.trunk[0];
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(x - s * 0.32, y + s * 0.09);
  ctx.quadraticCurveTo(x - s * 0.14, y - s * 0.28, x - s * 0.16, y - s * 1.14);
  ctx.lineTo(x + s * 0.16, y - s * 1.14);
  ctx.quadraticCurveTo(x + s * 0.14, y - s * 0.28, x + s * 0.32, y + s * 0.09);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = palette.trunk[2];
  ctx.beginPath();
  ctx.moveTo(x - s * 0.17, y + s * 0.05);
  ctx.lineTo(x - s * 0.09, y - s * 1.05);
  ctx.lineTo(x - s * 0.01, y - s * 1.05);
  ctx.lineTo(x - s * 0.04, y + s * 0.06);
  ctx.closePath();
  ctx.fill();

  // Bark fissure + canopy neck shadow
  ctx.strokeStyle = palette.trunk[0];
  ctx.lineWidth = Math.max(0.85, s * 0.044);
  ctx.beginPath();
  ctx.moveTo(x + s * 0.06, y + s * 0.02);
  ctx.lineTo(x + s * 0.04, y - s * 0.85);
  ctx.stroke();

  drawRootTufts(ctx, x, y, s * 0.65, palette);

  const flip = variant === 1 ? -1 : 1;
  const boughs = [
    [-0.64 * flip, -1.66, 0.68, 0.54, 8],
    [0.64 * flip, -1.64, 0.66, 0.52, 8],
    [0.0, -1.58, 0.80, 0.56, 9],
    [-0.38 * flip, -2.20, 0.72, 0.58, 8],
    [0.40 * flip, -2.16, 0.68, 0.56, 8],
    [0.02 * flip, -2.44, 0.78, 0.60, 9],
  ].map(([dx, dy, rx, ry, bumps], i) => ({
    x: x + (dx + rng.range(-0.05, 0.05)) * s,
    y: y + (dy + rng.range(-0.05, 0.05)) * s,
    rx: rx * rng.range(0.95, 1.06) * s,
    ry: ry * rng.range(0.95, 1.05) * s,
    bumps,
    id: `${seedStr}:ab${i}`,
  }));

  for (const b of boughs) {
    drawScallopedCluster(ctx, b.x, b.y, b.rx + lw * 0.95, b.ry + lw * 0.95, b.bumps, b.id, ink);
  }
  for (const b of boughs) {
    drawScallopedCluster(ctx, b.x, b.y, b.rx, b.ry, b.bumps, b.id, cols[1]);
  }
  for (let i = 0; i < boughs.length; i++) {
    const b = boughs[i];
    if (i >= 3) {
      drawScallopedCluster(ctx, b.x + s * 0.03, b.y + s * 0.13, b.rx * 0.9, b.ry * 0.84, b.bumps, b.id, cols[1]);
    }
    drawScallopedCluster(ctx, b.x - s * 0.05, b.y - s * 0.12, b.rx * 0.88, b.ry * 0.80, b.bumps, b.id, cols[2]);
  }

  // Tactile clustered orchard leaf rosettes across mid & sunlit crown
  const appleMidTufts = [
    [-0.78, -1.52, 0.18],
    [-0.22, -1.42, 0.19],
    [0.36, -1.46, 0.18],
    [0.74, -1.68, 0.17],
    [-0.50, -2.02, 0.19],
    [0.24, -1.96, 0.18],
  ];
  for (const [dx, dy, tr] of appleMidTufts) {
    drawLeafRosette(ctx, x + dx * flip * s, y + dy * s, tr * s, cols[2], cols[1]);
  }

  for (const idx of [0, 3, 5, 4]) {
    const b = boughs[idx];
    drawScallopedCluster(ctx, b.x - s * 0.11, b.y - s * 0.20, b.rx * 0.64, b.ry * 0.54, 7, `${b.id}:s`, cols[3]);
  }
  const appleHiTufts = [
    [-0.56, -2.32, 0.17],
    [-0.14, -2.62, 0.18],
    [0.26, -2.56, 0.15],
  ];
  for (const [dx, dy, tr] of appleHiTufts) {
    drawLeafRosette(ctx, x + dx * flip * s, y + dy * s, tr * s, cols[4], cols[3]);
  }

  // Crisp bright red & golden-blush apples (or delicate cherry blossoms in Spring!)
  // Plenty of fruit around the outer canopy so orchard trees always read as apple trees.
  const appleSpots = [
    [-0.78, -1.58],
    [-0.42, -1.92],
    [-0.12, -2.28],
    [0.28, -2.36],
    [0.62, -2.02],
    [0.82, -1.62],
    [0.48, -1.48],
    [0.08, -1.38],
    [-0.34, -1.44],
    [-0.58, -2.22],
    [0.18, -2.58],
    [-0.22, -2.62],
    [0.52, -2.34],
    [-0.68, -1.88],
  ];
  const r = Math.max(2.45, s * 0.132);
  if (palette.springBlossoms) {
    // Delicate spring orchard cherry blossoms with warm golden centers
    for (const [ax, ay] of appleSpots) {
      const px = x + (ax * flip + rng.range(-0.07, 0.07)) * s;
      const py = y + (ay + rng.range(-0.07, 0.07)) * s;
      ctx.fillStyle = palette.apples[rng.int(0, palette.apples.length - 1)];
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.65, lw * 0.45);
      ctx.beginPath();
      ctx.arc(px, py, r * 1.06, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffe566';
      ctx.beginPath();
      ctx.arc(px, py, r * 0.36, 0, Math.PI * 2);
      ctx.fill();
    }
    // Scattered pink fallen blossom petals around the trunk
    for (let k = 0; k < 3; k++) {
      const fx = x + rng.range(-0.62, 0.62) * s;
      const fy = y + rng.range(0.03, 0.20) * s;
      ctx.fillStyle = palette.apples[k % palette.apples.length];
      ctx.beginPath();
      ctx.ellipse(fx, fy, Math.max(1.3, r * 0.65), Math.max(0.9, r * 0.42), rng.range(0, Math.PI), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (!palette.snowy) {
    for (const [ax, ay] of appleSpots) {
      const px = x + (ax * flip + rng.range(-0.07, 0.07)) * s;
      const py = y + (ay + rng.range(-0.07, 0.07)) * s;
      // Tiny dark apple stem
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.85, lw * 0.55);
      ctx.beginPath();
      ctx.moveTo(px, py - r * 0.8);
      ctx.lineTo(px + r * 0.25, py - r * 1.45);
      ctx.stroke();

      ctx.fillStyle = palette.apples[rng.chance(0.72) ? 0 : rng.int(1, 2)];
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = 'rgba(255,255,235,0.82)';
      ctx.beginPath();
      ctx.arc(px - r * 0.30, py - r * 0.30, r * 0.34, 0, Math.PI * 2);
      ctx.fill();
    }

    // 1-2 charming fallen apples nestled in the mulch ring
    if (rng.chance(0.75)) {
      const fx = x + rng.range(-0.48, 0.48) * s;
      const fy = y + rng.range(0.06, 0.16) * s;
      const fr = Math.max(1.6, r * 0.72);
      ctx.fillStyle = palette.apples[0];
      ctx.strokeStyle = ink;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(fx, fy, fr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
}

/**
 * Graceful Weeping Willow with bark-grooved trunk, scalloped crown cap &
 * layered cascading leaf-tuft vine curtains.
 */
export function drawWillowTree(ctx, x, y, scalePx, palette, seedStr) {
  if (drawExternalSpriteIfPresent(ctx, 'tree_willow', x, y, scalePx * 4.0)) return;
  const rng = createRng(seedStr);
  const s = scalePx;
  const cols = palette.willow;
  const ink = cols[0];
  const lw = Math.max(1.15, s * 0.065);

  ctx.fillStyle = palette.ao;
  ctx.beginPath();
  ctx.ellipse(x + s * 0.06, y + s * 0.09, s * 0.68, s * 0.28, 0, 0, Math.PI * 2);
  ctx.fill();

  // Gently leaning willow trunk with flared roots & bark grooves
  ctx.fillStyle = palette.trunk[1];
  ctx.strokeStyle = palette.trunk[0];
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(x - s * 0.44, y + s * 0.11);
  ctx.quadraticCurveTo(x - s * 0.08, y - s * 0.58, x - s * 0.19, y - s * 1.55);
  ctx.lineTo(x + s * 0.19, y - s * 1.55);
  ctx.quadraticCurveTo(x + s * 0.26, y - s * 0.58, x + s * 0.44, y + s * 0.11);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = palette.trunk[2];
  ctx.beginPath();
  ctx.moveTo(x - s * 0.24, y + s * 0.07);
  ctx.quadraticCurveTo(x - s * 0.04, y - s * 0.58, x - s * 0.12, y - s * 1.48);
  ctx.lineTo(x - s * 0.01, y - s * 1.48);
  ctx.quadraticCurveTo(x + s * 0.04, y - s * 0.58, x - s * 0.06, y + s * 0.08);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = palette.trunk[0];
  ctx.lineWidth = Math.max(0.85, s * 0.045);
  ctx.beginPath();
  ctx.moveTo(x + s * 0.09, y + s * 0.06);
  ctx.quadraticCurveTo(x + s * 0.14, y - s * 0.48, x + s * 0.08, y - s * 1.05);
  ctx.stroke();

  drawRootTufts(ctx, x, y, s, palette);

  // Drooping scalloped vine curtains
  const curtains = [
    [-1.16, -1.55, 0.44, 0.96, 1],
    [1.14, -1.55, 0.44, 0.94, 1],
    [-0.78, -1.80, 0.54, 1.06, 2],
    [0.78, -1.78, 0.52, 1.02, 2],
    [-0.36, -1.96, 0.58, 1.12, 3],
    [0.36, -1.94, 0.56, 1.08, 2],
    [0.0, -2.14, 0.68, 1.08, 3],
  ];

  // Silhouette
  for (let i = 0; i < curtains.length; i++) {
    const [dx, dy, rx, ry] = curtains[i];
    drawScallopedCluster(ctx, x + dx * s, y + dy * s, rx * s + lw * 0.9, ry * s + lw * 0.9, 8, `${seedStr}:wc${i}`, ink, null, 0, 0.08);
  }
  // Layered drapes
  for (let i = 0; i < curtains.length; i++) {
    const [dx, dy, rx, ry, tone] = curtains[i];
    const cx = x + dx * s;
    const cy = y + dy * s;
    drawScallopedCluster(ctx, cx, cy, rx * s, ry * s, 8, `${seedStr}:wc${i}`, cols[tone], null, 0, 0.08);
    drawScallopedCluster(
      ctx,
      cx - rx * s * 0.14,
      cy - ry * s * 0.28,
      rx * s * 0.64,
      ry * s * 0.48,
      7,
      `${seedStr}:wh${i}`,
      cols[Math.min(4, tone + 1)],
      null,
      0,
      0.09
    );
  }

  // Sunlit crown leaf rosettes perched along top arch of willow canopy
  for (const [dx, dy, tr] of [[-0.64, -2.42, 0.21], [-0.14, -2.74, 0.23], [0.34, -2.62, 0.20]]) {
    drawLeafRosette(ctx, x + dx * s, y + dy * s, tr * s, cols[4], cols[3]);
  }

  // Layered cascading willow vine strands with beaded leaf-cluster accents!
  ctx.lineCap = 'round';
  for (let i = -3; i <= 3; i++) {
    const fx = x + (i * 0.34 + rng.range(-0.04, 0.04)) * s;
    const topY = y - s * (2.52 - Math.abs(i) * 0.12);
    const botY = y - s * (0.64 + Math.abs(i) * 0.08);
    ctx.strokeStyle = i <= 0 ? cols[1] : ink;
    ctx.globalAlpha = 0.62;
    ctx.lineWidth = Math.max(1.0, lw * 0.7);
    ctx.beginPath();
    ctx.moveTo(fx, topY);
    ctx.quadraticCurveTo(fx + i * s * 0.07, (topY + botY) * 0.5, fx + i * s * 0.05, botY);
    ctx.stroke();

    // Subtle sunlit weeping leaf tufts stepping down sunlit left/center drapes
    ctx.globalAlpha = 1;
    if (i <= 1) {
      ctx.fillStyle = i <= -1 ? cols[4] : cols[3];
      for (let k = 0; k < 3; k++) {
        const t = 0.24 + k * 0.26;
        const lx = fx + i * s * 0.05 * t - s * 0.04;
        const ly = topY + (botY - topY) * t;
        ctx.beginPath();
        ctx.ellipse(lx, ly, Math.max(1.6, s * 0.075), Math.max(2.4, s * 0.12), 0.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.globalAlpha = 1;
}

export function drawShrub(ctx, x, y, scalePx, palette, variant = 0) {
  if (drawExternalSpriteIfPresent(ctx, 'shrub_meadow', x, y, scalePx * 1.8)) return;
  const s = scalePx;
  const cols = palette.shrub;
  const ink = cols[0];
  const lw = Math.max(1.0, s * 0.065);

  ctx.fillStyle = palette.ao;
  ctx.beginPath();
  ctx.ellipse(x + s * 0.04, y + s * 0.06, s * 0.88, s * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();

  const blobs = [
    [-0.46, -0.22, 0.50, 0.38, 'l'],
    [0.46, -0.20, 0.48, 0.36, 'r'],
    [0.0, -0.38, 0.58, 0.44, 'c'],
  ];
  for (const [dx, dy, rx, ry, k] of blobs) {
    drawScallopedCluster(ctx, x + dx * s, y + dy * s, rx * s + lw, ry * s + lw, 7, `sh:${variant}:${k}`, ink);
  }
  for (const [dx, dy, rx, ry, k] of blobs) {
    drawScallopedCluster(ctx, x + dx * s, y + dy * s, rx * s, ry * s, 7, `sh:${variant}:${k}`, cols[1]);
  }
  for (const [dx, dy, rx, ry, k] of blobs) {
    drawScallopedCluster(ctx, x + (dx - 0.06) * s, y + (dy - 0.09) * s, rx * s * 0.82, ry * s * 0.76, 7, `sh:${variant}:${k}`, cols[2]);
  }

  // Tactile clustered leaf tufts perched across shrub dome
  drawLeafRosette(ctx, x - 0.42 * s, y - 0.32 * s, 0.18 * s, cols[3], cols[2]);
  drawLeafRosette(ctx, x - 0.08 * s, y - 0.56 * s, 0.21 * s, cols[3], cols[2]);
  drawLeafRosette(ctx, x + 0.34 * s, y - 0.34 * s, 0.16 * s, cols[2], cols[1]);

  // Crisp outlined wildflowers or wild berries nestled in the bush
  if (variant === 0 || variant === 2) {
    const spots = variant === 0
      ? [[-0.28, -0.34], [0.16, -0.46], [0.34, -0.22], [-0.52, -0.18]]
      : [[-0.18, -0.42], [0.24, -0.32], [-0.42, -0.22]];
    const dotCol = variant === 0 ? palette.flowers[0] : (palette.apples ? palette.apples[0] : palette.flowers[2]);
    const r = Math.max(1.7, s * 0.09);
    for (const [bx, by] of spots) {
      const fx = x + bx * s;
      const fy = y + by * s;
      ctx.fillStyle = dotCol;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.arc(fx, fy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff9d6';
      ctx.beginPath();
      ctx.arc(fx - r * 0.25, fy - r * 0.25, r * 0.32, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export function drawMossyRock(ctx, x, y, scalePx, palette, variant = 0) {
  if (drawExternalSpriteIfPresent(ctx, 'rock_mossy', x, y, scalePx * 1.4)) return;
  const s = scalePx;
  const cols = palette.stone;
  const lw = Math.max(1.05, s * 0.072);

  // Layered white water-side foam curl around creek boulders
  ctx.strokeStyle = palette.rippleBright;
  ctx.lineWidth = Math.max(1.4, s * 0.09);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.ellipse(x, y + s * 0.12, s * 0.78, s * 0.35, 0, 0.14, Math.PI - 0.14);
  ctx.stroke();
  ctx.strokeStyle = palette.rippleMid;
  ctx.lineWidth = Math.max(1.0, s * 0.055);
  ctx.beginPath();
  ctx.ellipse(x, y + s * 0.18, s * 0.94, s * 0.42, 0, 0.30, Math.PI - 0.30);
  ctx.stroke();

  ctx.fillStyle = palette.ao;
  ctx.beginPath();
  ctx.ellipse(x + s * 0.06, y + s * 0.09, s * 0.68, s * 0.30, 0, 0, Math.PI * 2);
  ctx.fill();

  const w = variant === 1 ? 0.66 : 0.58;
  const h = variant === 2 ? 0.44 : 0.38;

  // Sculpted boulder base
  ctx.fillStyle = cols[1];
  ctx.strokeStyle = cols[0];
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(x - w * s, y + 0.06 * s);
  ctx.quadraticCurveTo(x - w * 0.96 * s, y - h * 1.08 * s, x - w * 0.12 * s, y - h * 1.24 * s);
  ctx.quadraticCurveTo(x + w * 0.86 * s, y - h * 1.04 * s, x + w * s, y + 0.03 * s);
  ctx.quadraticCurveTo(x, y + 0.28 * s, x - w * s, y + 0.06 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Midstone plane
  ctx.fillStyle = cols[2];
  ctx.beginPath();
  ctx.ellipse(x - w * 0.08 * s, y - h * 0.42 * s, w * 0.72 * s, h * 0.54 * s, -0.1, 0, Math.PI * 2);
  ctx.fill();

  // Sunlit top facet
  ctx.fillStyle = cols[3];
  ctx.beginPath();
  ctx.ellipse(x - w * 0.20 * s, y - h * 0.66 * s, w * 0.54 * s, h * 0.36 * s, -0.18, 0, Math.PI * 2);
  ctx.fill();

  // Subtle chiseled stone crevice line
  ctx.strokeStyle = cols[0];
  ctx.lineWidth = Math.max(0.85, s * 0.045);
  ctx.beginPath();
  ctx.moveTo(x + w * 0.18 * s, y - h * 0.52 * s);
  ctx.lineTo(x + w * 0.36 * s, y - h * 0.14 * s);
  ctx.lineTo(x + w * 0.52 * s, y - h * 0.02 * s);
  ctx.stroke();

  // Velvety scalloped moss cap with sunlit highlight tuft
  if (variant !== 2) {
    drawScallopedCluster(ctx, x - w * 0.22 * s, y - h * 0.80 * s, w * 0.42 * s, h * 0.25 * s, 6, `rm:${variant}`, palette.stoneMoss, cols[0], Math.max(0.7, lw * 0.55), 0.12);
    ctx.fillStyle = palette.oak[3];
    ctx.beginPath();
    ctx.ellipse(x - w * 0.30 * s, y - h * 0.88 * s, w * 0.20 * s, h * 0.11 * s, -0.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawReeds(ctx, x, y, scalePx, palette, timeSec = 0, phase = 0) {
  if (drawExternalSpriteIfPresent(ctx, 'reeds_cluster', x, y, scalePx * 1.1)) return;
  const s = scalePx;
  const sway = Math.sin(timeSec * 1.8 + phase) * s * 0.06;

  // Grounding dark reed base collar
  ctx.fillStyle = palette.ao;
  ctx.beginPath();
  ctx.ellipse(x, y + s * 0.04, s * 0.34, s * 0.12, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.lineCap = 'round';
  const blades = [
    [-0.26, 0.84, -0.38, false],
    [-0.10, 1.06, -0.14, true],
    [0.08, 0.98, 0.14, true],
    [0.26, 0.78, 0.36, false],
  ];
  for (const [bx, bh, tipX, hasCattail] of blades) {
    const tx = x + tipX * s + sway;
    const ty = y - bh * s;
    const cx = x + (bx + tipX * 0.4) * s;
    const cy = y - bh * 0.55 * s;

    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = Math.max(1.9, s * 0.108);
    ctx.beginPath();
    ctx.moveTo(x + bx * s, y);
    ctx.quadraticCurveTo(cx, cy, tx, ty);
    ctx.stroke();

    ctx.strokeStyle = palette.oak[3];
    ctx.lineWidth = Math.max(1.1, s * 0.062);
    ctx.stroke();

    // Velvety brown cattail head perched on tall stalks!
    if (hasCattail) {
      const headX = x + (bx * 0.18 + tipX * 0.82) * s + sway * 0.82;
      const headY = y - bh * 0.82 * s;
      const tilt = (tipX - bx) * 0.5;
      ctx.fillStyle = palette.trunk[1];
      ctx.strokeStyle = palette.ink;
      ctx.lineWidth = Math.max(0.85, s * 0.048);
      ctx.beginPath();
      ctx.ellipse(headX, headY, Math.max(1.7, s * 0.075), Math.max(3.2, s * 0.165), tilt, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
}

export function drawWildflowers(ctx, x, y, scalePx, palette, seedStr) {
  const rng = createRng(seedStr);
  const s = scalePx;
  const isWinter = !!palette.snowy;
  const count = isWinter ? 4 : 6;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rng.range(-0.4, 0.4);
    const r = rng.range(0.18, 0.78) * s;
    const fx = x + Math.cos(a) * r;
    const fy = y + Math.sin(a) * r * 0.56;
    const pr = Math.max(1.8, s * 0.105);

    if (isWinter) {
      // Soft snow-tuft & occasional scarlet winter holly berry peeking through the snow!
      ctx.fillStyle = palette.meadowSun;
      ctx.beginPath();
      ctx.ellipse(fx, fy + pr * 0.4, pr * 1.45, pr * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
      if (i % 2 === 0) {
        ctx.fillStyle = '#c93838';
        ctx.beginPath();
        ctx.arc(fx, fy - pr * 0.1, pr * 0.55, 0, Math.PI * 2);
        ctx.fill();
      }
      continue;
    }

    const col = palette.flowers[rng.int(0, palette.flowers.length - 1)];

    // Leafy base + crisp stem
    ctx.fillStyle = palette.meadowDeep;
    ctx.beginPath();
    ctx.ellipse(fx, fy + pr * 0.85, pr * 1.35, pr * 0.65, 0, 0, Math.PI * 2);
    ctx.fill();

    // Outlined blossom with warm golden center
    ctx.fillStyle = col;
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.arc(fx, fy, pr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffe566';
    ctx.beginPath();
    ctx.arc(fx, fy, pr * 0.38, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Handcrafted pure-code Storybook Meadow Pine / Conifer.
 * Tiered scalloped evergreen boughs with tucked under-tier cast shadows,
 * needle-tuft clusters, sunlit upper-left sprigs & bark-grooved trunk.
 */
export function drawPineTree(ctx, x, y, scalePx, palette, seedStr, variant = 0) {
  if (drawExternalSpriteIfPresent(ctx, 'tree_pine', x, y, scalePx * 3.6)) return;
  const rng = createRng(seedStr);
  const s = scalePx;
  const cols = palette.pine || palette.oak;
  const ink = cols[0];
  const lw = Math.max(1.1, s * 0.06);

  // Soft ground contact AO
  ctx.fillStyle = palette.ao;
  ctx.beginPath();
  ctx.ellipse(x + s * 0.05, y + s * 0.10, s * 0.74, s * 0.35, 0, 0, Math.PI * 2);
  ctx.fill();

  // Sturdy conifer trunk with bark highlight & grain
  const tr = palette.trunk;
  ctx.fillStyle = tr[1];
  ctx.strokeStyle = tr[0];
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(x - s * 0.25, y + s * 0.14);
  ctx.lineTo(x - s * 0.16, y - s * 0.95);
  ctx.lineTo(x + s * 0.17, y - s * 0.95);
  ctx.lineTo(x + s * 0.26, y + s * 0.14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = tr[2];
  ctx.beginPath();
  ctx.moveTo(x - s * 0.17, y + s * 0.10);
  ctx.lineTo(x - s * 0.10, y - s * 0.85);
  ctx.lineTo(x - s * 0.01, y - s * 0.85);
  ctx.lineTo(x - s * 0.04, y + s * 0.10);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = tr[0];
  ctx.lineWidth = Math.max(0.85, s * 0.045);
  ctx.beginPath();
  ctx.moveTo(x + s * 0.08, y + s * 0.09);
  ctx.lineTo(x + s * 0.06, y - s * 0.78);
  ctx.stroke();

  drawRootTufts(ctx, x, y, s * 0.72, palette);

  // 4 overlapping tiered evergreen bough skirts (bottom widest -> crisp tapered crown)
  const tallMod = variant === 1 ? 1.12 : variant === 2 ? 0.94 : 1.02;
  const tiers = [
    { y0: -0.78, h: 1.18, w: 1.20, fill: cols[1], mid: cols[2], hi: cols[3] },
    { y0: -1.48, h: 1.12, w: 1.00, fill: cols[1], mid: cols[2], hi: cols[3] },
    { y0: -2.14, h: 1.04, w: 0.78, fill: cols[2], mid: cols[3], hi: cols[4] },
    { y0: -2.74, h: 0.94, w: 0.52, fill: cols[2], mid: cols[3], hi: cols[4] },
  ];

  const traceTier = (baseY, tipY, hw) => {
    ctx.beginPath();
    ctx.moveTo(x, tipY);
    ctx.quadraticCurveTo(x + hw * 0.52, baseY - (baseY - tipY) * 0.34, x + hw, baseY);
    ctx.quadraticCurveTo(x + hw * 0.62, baseY + s * 0.19, x + hw * 0.30, baseY + s * 0.06);
    ctx.quadraticCurveTo(x, baseY + s * 0.25, x - hw * 0.30, baseY + s * 0.06);
    ctx.quadraticCurveTo(x - hw * 0.62, baseY + s * 0.19, x - hw, baseY);
    ctx.quadraticCurveTo(x - hw * 0.52, baseY - (baseY - tipY) * 0.34, x, tipY);
    ctx.closePath();
  };

  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    const baseY = y + t.y0 * tallMod * s;
    const tipY = baseY - t.h * tallMod * s;
    const hw = t.w * (1 + rng.range(-0.04, 0.04)) * s;

    // Tucked dark drop-shadow cast by this upper tier onto the tier below!
    if (i > 0) {
      ctx.fillStyle = ink;
      ctx.globalAlpha = 0.32;
      ctx.beginPath();
      ctx.ellipse(x + s * 0.03, baseY + s * 0.14, hw * 0.88, s * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Deep pine bough silhouette
    traceTier(baseY, tipY, hw);
    ctx.fillStyle = t.fill;
    ctx.fill();

    // Mid-tone needle clusters draping down the center & left-center boughs
    ctx.fillStyle = t.mid;
    ctx.beginPath();
    ctx.moveTo(x, tipY + s * 0.05);
    ctx.quadraticCurveTo(x + hw * 0.26, baseY - (baseY - tipY) * 0.30, x + hw * 0.52, baseY + s * 0.02);
    ctx.quadraticCurveTo(x + hw * 0.18, baseY + s * 0.16, x - hw * 0.12, baseY + s * 0.06);
    ctx.quadraticCurveTo(x - hw * 0.52, baseY + s * 0.14, x - hw * 0.90, baseY - s * 0.02);
    ctx.quadraticCurveTo(x - hw * 0.46, baseY - (baseY - tipY) * 0.34, x, tipY + s * 0.05);
    ctx.closePath();
    ctx.fill();

    // Sunlit upper-left needle sprig facet
    ctx.fillStyle = t.hi;
    ctx.beginPath();
    ctx.moveTo(x - s * 0.02, tipY + s * 0.08);
    ctx.quadraticCurveTo(x - hw * 0.44, baseY - (baseY - tipY) * 0.34, x - hw * 0.82, baseY - s * 0.06);
    ctx.quadraticCurveTo(x - hw * 0.40, baseY + s * 0.02, x - hw * 0.14, baseY - s * 0.10);
    ctx.closePath();
    ctx.fill();

    // Crisp hanging needle-tuft scallops along bough hem
    drawLeafRosette(ctx, x - hw * 0.48, baseY - s * 0.02, Math.max(2.2, hw * 0.16), t.hi, t.mid);
    drawLeafRosette(ctx, x + hw * 0.04, baseY + s * 0.04, Math.max(2.2, hw * 0.17), t.mid, t.fill);

    // Re-stroke clean outer silhouette
    traceTier(baseY, tipY, hw);
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}
