import { localToWorld } from '../core/geometry.js';
import { createRng } from '../core/prng.js';

/**
 * Pure-code Storybook Crop & Flower Bed Renderer with Living 365-Day Phenology!
 * Scales proportionally with viewport scale (`k = vp.scale / 16`) so both full
 * atlas views and zoomed-in Asset Workbench specimens render lush & crisp across
 * Spring (seedlings & buds), Summer (lush peak), Autumn (harvest abundance &
 * crimson vines), and Winter (snow-blanketed dormant beds & bare frosted canes).
 */

function drawSnowBlanket(ctx, projectLocal, w, d, topZ, pal, k) {
  const night = (pal.ink || '') === '#142436' || (pal.meadowTop || '') === '#7592ad';
  const snowMain = night ? '#bdd4e8' : '#f2f8fc';
  const snowShade = night ? '#89a8c4' : '#cde0ef';
  const snowHi = night ? '#dcebf7' : '#ffffff';

  const hw = w * 0.44;
  const hd = d * 0.40;
  const pts = [
    projectLocal(-hw, -hd, topZ + 0.05),
    projectLocal(hw, -hd, topZ + 0.05),
    projectLocal(hw, hd, topZ + 0.05),
    projectLocal(-hw, hd, topZ + 0.05),
  ];

  ctx.save();
  ctx.fillStyle = snowShade;
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1] + 1.2 * k) : ctx.lineTo(p[0], p[1] + 1.2 * k)));
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = snowMain;
  ctx.strokeStyle = snowShade;
  ctx.lineWidth = Math.max(0.8, 0.9 * k);
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Soft pillowy snow-drift crests inside the raised bed
  for (const [fu, fv, rx, ry] of [
    [-0.22, -0.06, 0.24, 0.20],
    [0.18, 0.06, 0.26, 0.22],
    [0.0, -0.10, 0.20, 0.16],
  ]) {
    const [sx, sy] = projectLocal(w * fu, d * fv, topZ + 0.09);
    ctx.fillStyle = snowHi;
    ctx.beginPath();
    ctx.ellipse(sx, sy, Math.max(4.5 * k, w * rx * 4.2 * k), Math.max(2.6 * k, d * ry * 3.4 * k), -0.15, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawBedCrops(ctx, obj, vp, pal, timeSec = 0, phenology = null) {
  const w = obj.width ?? 3.5;
  const d = obj.depth ?? 2.2;
  const topZ = obj.assetId === 'bed_flowers' ? 0.28 : 0.42;
  const rng = createRng(`crop:${obj.id}`);
  const c = pal.crops;
  const s = vp.scale;
  const k = Math.max(0.72, s / 16);
  const variant = obj.variant ?? 0;

  const season = pal.season || (pal.snowy ? 'winter' : 'summer');
  const prog = Math.max(0, Math.min(1, phenology?.seasonProgress ?? 0.55));
  const isSpring = season === 'spring';
  const isAutumn = season === 'autumn';
  const isWinter = season === 'winter' || !!pal.snowy;

  const projectLocal = (u, v, z = topZ) =>
    vp.project(localToWorld(obj.position, obj.heading ?? 0, [u, v, z]));

  // ==================== VEGETABLE RAISED BEDS ====================
  if (obj.assetId === 'bed_vegetable') {
    if (isWinter) {
      drawSnowBlanket(ctx, projectLocal, w, d, topZ, pal, k);
      if (variant === 3) {
        // Frosted bare tomato wooden stakes standing neatly through winter snow!
        for (let col = 0; col < 3; col++) {
          for (let r = 0; r < 2; r++) {
            const u = -w * 0.32 + (w * 0.64 * col) / 2;
            const v = -d * 0.22 + d * 0.44 * r;
            const [bx, by] = projectLocal(u, v, topZ + 0.05);
            const [tx, ty] = projectLocal(u, v, topZ + 0.85);
            ctx.strokeStyle = pal.wood[1];
            ctx.lineWidth = 1.7 * k;
            ctx.beginPath();
            ctx.moveTo(bx, by);
            ctx.lineTo(tx, ty);
            ctx.stroke();
            // Tiny snow cap atop each wooden stake
            ctx.fillStyle = '#f2f8fc';
            ctx.beginPath();
            ctx.arc(tx, ty, 1.8 * k, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else {
        // Subtle dark winter earth furrow peeks & tiny hardy frost-dusted sprouts
        ctx.strokeStyle = pal.soil[1];
        ctx.lineWidth = 1.2 * k;
        ctx.globalAlpha = 0.45;
        for (let r = -1; r <= 1; r += 2) {
          const [a0, a1] = projectLocal(-w * 0.32, d * 0.18 * r, topZ + 0.08);
          const [b0, b1] = projectLocal(w * 0.32, d * 0.18 * r, topZ + 0.08);
          ctx.beginPath();
          ctx.moveTo(a0, a1);
          ctx.lineTo(b0, b1);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      return;
    }

    const springScale = isSpring ? 0.46 + prog * 0.44 : isAutumn ? 1.08 : 1.0;

    if (variant === 0) {
      // Ruffled leafy cabbages (tender baby spring shoots -> lush summer -> hearty harvest autumn!)
      for (let r = 0; r < 2; r++) {
        for (let col = 0; col < 4; col++) {
          const u = -w * 0.36 + (w * 0.72 * col) / 3 + rng.range(-0.06, 0.06);
          const v = -d * 0.24 + d * 0.48 * r + rng.range(-0.05, 0.05);
          const [sx, sy] = projectLocal(u, v, topZ + 0.05);
          const rad = Math.max(4.5 * k, s * 0.34) * springScale;

          ctx.fillStyle = isAutumn ? '#2d5c3b' : c.cabbage[0];
          ctx.beginPath();
          ctx.ellipse(sx, sy + 1.5 * k * springScale, rad * 1.12, rad * 0.82, 0, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = isSpring ? '#59c75a' : isAutumn ? '#4c9450' : c.cabbage[1];
          ctx.beginPath();
          ctx.ellipse(sx, sy, rad, rad * 0.76, 0, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = isSpring ? '#a5ed7c' : isAutumn ? '#a8cc6e' : c.cabbage[2];
          ctx.beginPath();
          ctx.ellipse(sx - rad * 0.16, sy - rad * 0.14, rad * 0.56, rad * 0.44, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (variant === 1) {
      // Feathery carrot tops (tiny spring shoots -> plump orange harvest carrots!)
      for (let r = 0; r < 2; r++) {
        for (let col = 0; col < 5; col++) {
          const u = -w * 0.38 + (w * 0.76 * col) / 4;
          const v = -d * 0.24 + d * 0.48 * r;
          const [sx, sy] = projectLocal(u, v, topZ);
          const sway = Math.sin(timeSec * 2.1 + col + r) * 1.2 * k * springScale;

          // Orange carrot shoulder peeks out once grown past early spring!
          if (!isSpring || prog > 0.55) {
            const cr = isAutumn ? 1.15 : isSpring ? 0.72 : 1.0;
            ctx.fillStyle = c.carrotOrange;
            ctx.strokeStyle = pal.ink;
            ctx.lineWidth = 0.7 * k;
            ctx.beginPath();
            ctx.ellipse(sx, sy + 0.8 * k, 3.0 * k * cr, 2.0 * k * cr, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }

          // Feathery fronds
          ctx.strokeStyle = isAutumn ? '#5c8a36' : c.carrotLeaf[0];
          ctx.lineWidth = 2.0 * k;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx - 3.6 * k * springScale + sway, sy - 7.5 * k * springScale);
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + 0.5 * k * springScale + sway, sy - 9.0 * k * springScale);
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + 3.8 * k * springScale + sway, sy - 7.0 * k * springScale);
          ctx.stroke();

          ctx.strokeStyle = isSpring ? '#9cf070' : isAutumn ? '#c4b847' : c.carrotLeaf[2];
          ctx.lineWidth = 1.15 * k;
          ctx.stroke();
        }
      }
    } else if (variant === 2) {
      // Trailing pumpkin vines: Spring yellow squash blossoms -> Summer young green -> Autumn plump orange!
      ctx.strokeStyle = isAutumn ? '#6e7a34' : c.cabbage[1];
      ctx.lineWidth = 2.0 * k;
      ctx.beginPath();
      const [v0x, v0y] = projectLocal(-w * 0.36, -d * 0.15, topZ + 0.04);
      const [v1x, v1y] = projectLocal(0, d * 0.2, topZ + 0.04);
      const [v2x, v2y] = projectLocal(w * 0.36, -d * 0.1, topZ + 0.04);
      ctx.moveTo(v0x, v0y);
      ctx.quadraticCurveTo(v1x, v1y, v2x, v2y);
      ctx.stroke();

      // Broad vine leaves
      for (let i = 0; i < 6; i++) {
        const u = rng.range(-w * 0.38, w * 0.38);
        const v = rng.range(-d * 0.30, d * 0.30);
        const [lx, ly] = projectLocal(u, v, topZ + 0.05);
        ctx.fillStyle = isAutumn ? '#948a38' : c.cabbage[1];
        ctx.strokeStyle = isAutumn ? '#574e1e' : c.cabbage[0];
        ctx.lineWidth = 0.8 * k;
        ctx.beginPath();
        ctx.ellipse(lx, ly, 4.6 * k * springScale, 3.2 * k * springScale, rng.range(-0.5, 0.5), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      const spots = [
        [-0.30, -0.16],
        [0.08, -0.20],
        [-0.14, 0.18],
        [0.28, 0.14],
      ];
      for (const [fu, fv] of spots) {
        const [px, py] = projectLocal(fu * w, fv * d, topZ + 0.14);
        if (isSpring) {
          // Bright golden squash blossoms in Spring!
          ctx.fillStyle = '#ffe052';
          ctx.strokeStyle = '#c47b18';
          ctx.lineWidth = 0.75 * k;
          ctx.beginPath();
          ctx.arc(px, py, 3.1 * k * (0.7 + prog * 0.3), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else {
          // Summer growing pumpkins (0.88x) -> Autumn giant harvest pumpkins (1.14x)!
          const pScale = isAutumn ? 1.14 : 0.88;
          const pr = Math.max(5.0 * k, s * 0.36) * pScale;
          ctx.fillStyle = c.pumpkin[0];
          ctx.strokeStyle = pal.ink;
          ctx.lineWidth = 0.9 * k;
          ctx.beginPath();
          ctx.ellipse(px, py, pr * 1.15, pr * 0.85, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = c.pumpkin[1];
          ctx.beginPath();
          ctx.ellipse(px - 0.8 * k, py - 0.8 * k, pr * 0.92, pr * 0.72, 0, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = c.pumpkin[2];
          ctx.beginPath();
          ctx.ellipse(px - pr * 0.28, py - pr * 0.22, pr * 0.38, pr * 0.30, -0.2, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = c.cabbage[0];
          ctx.lineWidth = 1.6 * k;
          ctx.beginPath();
          ctx.moveTo(px, py - pr * 0.65);
          ctx.quadraticCurveTo(px + 2 * k, py - pr * 1.1, px + 3.5 * k, py - pr * 0.95);
          ctx.stroke();
        }
      }
    } else {
      // Staked cherry tomatoes: Spring tiny climbing vines -> Summer lush & red -> Autumn abundant crimson!
      for (let col = 0; col < 3; col++) {
        for (let r = 0; r < 2; r++) {
          const u = -w * 0.32 + (w * 0.64 * col) / 2;
          const v = -d * 0.22 + d * 0.44 * r;
          const [bx, by] = projectLocal(u, v, topZ);
          const [tx, ty] = projectLocal(u, v, topZ + 0.92);

          ctx.strokeStyle = pal.wood[1];
          ctx.lineWidth = 1.8 * k;
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(tx, ty);
          ctx.stroke();

          const cy = isSpring ? by + (ty - by) * (0.28 + prog * 0.22) : (by + ty) * 0.5;
          ctx.fillStyle = isAutumn ? '#4c6e32' : c.carrotLeaf[0];
          ctx.beginPath();
          ctx.ellipse(bx, cy, 6.2 * k * springScale, 5.2 * k * springScale, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = isAutumn ? '#7d943c' : c.carrotLeaf[1];
          ctx.beginPath();
          ctx.ellipse(bx - 0.8 * k, cy - 1.0 * k, 5.2 * k * springScale, 4.2 * k * springScale, 0, 0, Math.PI * 2);
          ctx.fill();

          if (isSpring) {
            // Tiny yellow spring tomato flowers!
            ctx.fillStyle = '#ffe966';
            ctx.beginPath();
            ctx.arc(bx + 1.5 * k, cy - 1.2 * k, 1.3 * k, 0, Math.PI * 2);
            ctx.fill();
          } else {
            // Ripe bright red cherry tomatoes!
            ctx.fillStyle = c.tomatoRed;
            const dots = isAutumn
              ? [[-2.5, -1.5], [2.4, 0.8], [0.2, -3.5], [-1.2, 2.0]]
              : [[-2.4, -1.5], [2.2, 0.8], [0.2, -3.4]];
            for (const [ox, oy] of dots) {
              ctx.beginPath();
              ctx.arc(bx + ox * k, cy + oy * k, 1.9 * k, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }
    }
    return;
  }

  // ==================== BLOOMING FLOWER BEDS ====================
  if (obj.assetId === 'bed_flowers') {
    if (isWinter) {
      drawSnowBlanket(ctx, projectLocal, w, d, topZ, pal, k);
      // Tiny dormant frosted seed-heads & winter evergreen sprigs peeking through!
      for (let i = 0; i < 6; i++) {
        const u = -w * 0.34 + (w * 0.68 * i) / 5;
        const v = (i % 2 === 0 ? -0.14 : 0.16) * d;
        const [bx, by] = projectLocal(u, v, topZ + 0.08);
        ctx.strokeStyle = '#6c7c8a';
        ctx.lineWidth = 1.1 * k;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + (i % 2 ? 2 : -2) * k, by - 5.5 * k);
        ctx.stroke();
        ctx.fillStyle = i % 3 === 0 ? '#d94848' : '#e6f2fa';
        ctx.beginPath();
        ctx.arc(bx + (i % 2 ? 2 : -2) * k, by - 6.0 * k, 1.6 * k, 0, Math.PI * 2);
        ctx.fill();
      }
      return;
    }

    const rows = 2;
    const cols = 6;
    const bloomGrowth = isSpring ? 0.56 + prog * 0.44 : 1.0;

    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        const u = -w * 0.40 + (w * 0.80 * col) / (cols - 1) + rng.range(-0.07, 0.07);
        const v = -d * 0.22 + d * 0.44 * r + rng.range(-0.06, 0.06);
        const sway = Math.sin(timeSec * 1.9 + col * 0.8 + r) * 1.4 * k;
        const [bx, by] = projectLocal(u, v, topZ);

        // Leafy stem base
        ctx.fillStyle = isAutumn ? '#7a8a38' : c.carrotLeaf[1];
        ctx.beginPath();
        ctx.ellipse(bx, by, 4.2 * k * bloomGrowth, 2.5 * k * bloomGrowth, 0, 0, Math.PI * 2);
        ctx.fill();

        if (variant === 0) {
          // Sunflowers: Spring budding stalks -> Summer radiant gold -> Autumn warm seed-heavy harvest gold!
          const [hx, hy] = projectLocal(u, v, topZ + 0.72 * bloomGrowth);
          ctx.strokeStyle = isAutumn ? '#6e732f' : c.carrotLeaf[0];
          ctx.lineWidth = 1.6 * k;
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(hx + sway, hy);
          ctx.stroke();

          const headR = 4.6 * k * (isSpring ? 0.65 + prog * 0.35 : 1.0);
          ctx.fillStyle = isAutumn ? '#e39624' : c.sunflower[1];
          ctx.strokeStyle = pal.ink;
          ctx.lineWidth = 0.7 * k;
          ctx.beginPath();
          ctx.arc(hx + sway, hy, headR, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = isAutumn ? '#f7bd48' : c.sunflower[2];
          ctx.beginPath();
          ctx.arc(hx + sway - 0.8 * k, hy - 0.8 * k, headR * 0.70, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = c.sunflower[0];
          ctx.beginPath();
          ctx.arc(hx + sway, hy, headR * (isAutumn ? 0.50 : 0.41), 0, Math.PI * 2);
          ctx.fill();
        } else if (variant === 1) {
          // Lavender spikes: Spring tender lilac buds -> Summer lush violet -> Autumn warm dried heather!
          for (const dx of [-2.2, 0, 2.2]) {
            const h = (8.5 + (dx === 0 ? 2.5 : 0)) * k * bloomGrowth;
            ctx.strokeStyle = isAutumn ? '#6b4d78' : c.lavender[0];
            ctx.lineWidth = 2.6 * k;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(bx + dx * k, by - 1 * k);
            ctx.lineTo(bx + dx * k + sway, by - h);
            ctx.stroke();

            ctx.strokeStyle = isAutumn
              ? dx === 0 ? '#b38eb8' : '#8f6c99'
              : dx === 0 ? c.lavender[2] : c.lavender[1];
            ctx.lineWidth = 1.8 * k;
            ctx.stroke();
          }
        } else if (variant === 2) {
          // Coral poppies (Spring tulips/buds -> Summer coral -> Autumn burnt-orange marigolds!)
          const [hx, hy] = projectLocal(u, v, topZ + 0.45 * bloomGrowth);
          ctx.strokeStyle = isAutumn ? '#6e732f' : c.carrotLeaf[0];
          ctx.lineWidth = 1.2 * k;
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(hx + sway, hy);
          ctx.stroke();

          ctx.fillStyle = isAutumn ? '#e87826' : c.poppy[1];
          ctx.strokeStyle = isAutumn ? '#8a3a14' : c.poppy[0];
          ctx.lineWidth = 0.7 * k;
          ctx.beginPath();
          ctx.arc(hx + sway, hy, 3.8 * k * bloomGrowth, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = isAutumn ? '#ffbe4f' : c.poppy[2];
          ctx.beginPath();
          ctx.arc(hx + sway - 0.8 * k, hy - 0.8 * k, 2.0 * k * bloomGrowth, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Daisies & sky bluebells (Autumn turns into warm ivory & amber mums!)
          const [hx, hy] = projectLocal(u, v, topZ + 0.42 * bloomGrowth);
          const isAlt = (col + r) % 3 === 1;
          ctx.fillStyle = isAutumn
            ? isAlt ? '#f2a43a' : '#fff0cc'
            : isAlt ? c.daisy[2] : c.daisy[1];
          ctx.strokeStyle = pal.ink;
          ctx.lineWidth = 0.6 * k;
          ctx.beginPath();
          ctx.arc(hx + sway, hy, 3.4 * k * bloomGrowth, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = c.daisy[0];
          ctx.beginPath();
          ctx.arc(hx + sway, hy, 1.3 * k * bloomGrowth, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    return;
  }

  // ==================== HILLSIDE VINEYARD TRELLIS ROWS ====================
  if (obj.assetId === 'trellis_vine') {
    const grapes = c.grape || ['#2b1542', '#683099', '#a665db'];
    const segs = 7;

    if (isWinter) {
      // Bare sculpted woody winter grapevine canes + crisp white snow ridge along top trellis wire!
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = pal.trunk[0];
      ctx.lineWidth = Math.max(2.0, 2.4 * k);
      ctx.beginPath();
      for (let i = 0; i < segs; i++) {
        const frac = i / (segs - 1);
        const u = -w * 0.44 + w * 0.88 * frac;
        const zMid = 1.02 + Math.sin(frac * Math.PI * 3) * 0.14;
        const [gx, gy] = projectLocal(u, 0, zMid);
        if (i === 0) ctx.moveTo(gx, gy);
        else ctx.lineTo(gx, gy);
      }
      ctx.stroke();

      // Delicate snow crust resting atop the bare woody vine rail!
      ctx.strokeStyle = '#f2f8fc';
      ctx.lineWidth = Math.max(1.8, 2.1 * k);
      ctx.beginPath();
      for (let i = 0; i < segs; i++) {
        const frac = i / (segs - 1);
        const u = -w * 0.42 + w * 0.84 * frac;
        const zMid = 1.08 + Math.sin(frac * Math.PI * 3) * 0.14;
        const [gx, gy] = projectLocal(u, 0, zMid);
        if (i === 0) ctx.moveTo(gx, gy);
        else ctx.lineTo(gx, gy);
      }
      ctx.stroke();
      ctx.restore();
      return;
    }

    const vineScale = isSpring ? 0.62 + prog * 0.34 : isAutumn ? 1.04 : 1.0;
    const leafDark = isAutumn ? '#6e2018' : isSpring ? '#2c7538' : c.cabbage[0];
    const leafMid = isAutumn ? '#bf4624' : isSpring ? '#64c452' : c.cabbage[1];
    const leafHi = isAutumn ? '#f2a43a' : isSpring ? '#b0eb78' : c.cabbage[2];

    // Draped grapevine canopy puffs along the trellis bar
    for (let i = 0; i < segs; i++) {
      const frac = i / (segs - 1);
      const u = -w * 0.44 + w * 0.88 * frac;
      const sway = Math.sin(timeSec * 1.7 + i * 0.9) * 1.1 * k;
      const zMid = 1.05 + Math.sin(frac * Math.PI * 2) * 0.12;
      const [gx, gy] = projectLocal(u, 0, zMid);
      const rx = Math.max(6.8 * k, s * 0.45) * vineScale;
      const ry = Math.max(5.2 * k, s * 0.35) * vineScale;

      ctx.fillStyle = leafDark;
      ctx.beginPath();
      ctx.ellipse(gx + sway, gy + 1.4 * k, rx * 1.05, ry * 0.95, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = leafMid;
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 0.8 * k;
      ctx.beginPath();
      ctx.ellipse(gx + sway, gy, rx, ry * 0.86, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = leafHi;
      ctx.beginPath();
      ctx.ellipse(gx + sway - rx * 0.22, gy - ry * 0.20, rx * 0.54, ry * 0.44, 0, 0, Math.PI * 2);
      ctx.fill();

      // Grape phenology: Spring tiny lime buds -> Summer ripening green/violet -> Autumn heavy deep-burgundy wine clusters!
      if (!isSpring && (i % 2 === 1 || i === 0 || i === segs - 1)) {
        const [bx, by] = projectLocal(u, 0.16, zMid - 0.36);
        const br = Math.max(2.1 * k, s * 0.13) * (isAutumn ? 1.12 : 0.94);
        const berries = [
          [-br * 0.75, 0],
          [br * 0.75, 0],
          [0, br * 0.35],
          [-br * 0.42, br * 1.15],
          [br * 0.42, br * 1.15],
          [0, br * 1.95],
        ];
        const gDark = isAutumn ? '#260d36' : grapes[0];
        const gMid = isAutumn ? '#5c1e7a' : grapes[1];
        const gHi = isAutumn ? '#a85cd6' : grapes[2];
        for (const [ox, oy] of berries) {
          ctx.fillStyle = gMid;
          ctx.strokeStyle = gDark;
          ctx.lineWidth = 0.6 * k;
          ctx.beginPath();
          ctx.arc(bx + sway + ox, by + oy, br, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.fillStyle = gHi;
        ctx.beginPath();
        ctx.arc(bx + sway - br * 0.5, by - br * 0.15, br * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return;
  }

  // ==================== WOODLAND MUSHROOM GROVE BEDS ====================
  if (obj.assetId === 'bed_mushroom') {
    const mType = (obj.variant ?? 0) % 4;
    const mPal =
      mType === 0
        ? c.mushroomRed || ['#7a1d24', '#d93d38', '#fff5e4']
        : mType === 1
        ? c.mushroomGold || ['#8f5519', '#eb9e2d', '#ffe078']
        : mType === 2
        ? c.mushroomBrown || ['#4a2d1d', '#8c5a3c', '#d6b492']
        : c.mushroomGlow || ['#1e5e54', '#54c4a2', '#b8fce2'];

    if (isWinter) {
      drawSnowBlanket(ctx, projectLocal, w * 0.94, d * 0.94, 0.48, pal, k);
    }

    const isGlow = mType === 3;
    // Autumn dampness brings the most abundant mushroom flush; winter keeps hardy smaller caps peeking through frost!
    const clusters = isAutumn ? 9 : isWinter ? 4 : 7;
    const seasonMScale = isAutumn ? 1.18 : isWinter ? 0.78 : isSpring ? 0.96 : 0.90;

    for (let i = 0; i < clusters; i++) {
      const row = i % 2 === 0 ? -0.38 : 0.36;
      const frac = i / Math.max(1, clusters - 1);
      const u = -w * 0.36 + w * 0.72 * frac;
      const v = d * row * 0.62 + ((i % 3) - 1) * 0.08;
      const zBase = isWinter ? 0.54 : 0.50;
      const [mx, my] = projectLocal(u, v, zBase);
      const scaleM = (0.85 + ((i * 7) % 5) * 0.11) * k * seasonMScale;
      const stemH = 5.4 * scaleM;
      const capRx = 6.2 * scaleM;
      const capRy = 4.2 * scaleM;

      // Soft bioluminescent aura for glow-cap mushrooms (extra radiant in Autumn & Winter!)
      if (isGlow) {
        const pulse = 0.75 + 0.25 * Math.sin(timeSec * 2.2 + i * 1.1);
        const boost = isAutumn || isWinter ? 0.48 : 0.38;
        const g = ctx.createRadialGradient(mx, my - stemH, 1, mx, my - stemH, capRx * 2.5);
        g.addColorStop(0, `rgba(148, 255, 224, ${boost * pulse})`);
        g.addColorStop(1, 'rgba(148, 255, 224, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(mx, my - stemH, capRx * 2.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Creamy plump mushroom stalk
      ctx.fillStyle = '#f5ecd8';
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 0.85 * k;
      ctx.beginPath();
      ctx.roundRect(mx - 2.2 * scaleM, my - stemH, 4.4 * scaleM, stemH + 1.5 * scaleM, 1.8 * scaleM);
      ctx.fill();
      ctx.stroke();

      // Domed mushroom cap
      ctx.fillStyle = mPal[1];
      ctx.strokeStyle = mPal[0];
      ctx.lineWidth = 0.9 * k;
      ctx.beginPath();
      ctx.ellipse(mx, my - stemH, capRx, capRy, 0, Math.PI, 0, false);
      ctx.quadraticCurveTo(mx, my - stemH + capRy * 0.45, mx - capRx, my - stemH);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Spotted fairy-tale dots or highlight crescent
      ctx.fillStyle = mPal[2];
      if (mType === 0) {
        for (const [dx, dy, dr] of [[-0.42, -0.35, 1.3], [0.05, -0.58, 1.5], [0.44, -0.28, 1.2]]) {
          ctx.beginPath();
          ctx.arc(mx + dx * capRx, my - stemH + dy * capRy, dr * scaleM, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.beginPath();
        ctx.ellipse(mx - capRx * 0.22, my - stemH - capRy * 0.35, capRx * 0.42, capRy * 0.24, -0.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return;
  }

  // ==================== PUMPKIN & BERRY PATCH ====================
  if (obj.assetId === 'patch_pumpkin') {
    const isBerryRow = (obj.variant ?? 0) % 2 === 1;
    const berry = c.berry || ['#1f3269', '#4169c4', '#7ca6f7'];

    if (isWinter) {
      drawSnowBlanket(ctx, projectLocal, w, d, topZ, pal, k);
      if (isBerryRow) {
        // Frost-dusted dormant berry brambles with tiny snowy caps
        for (let i = 0; i < 4; i++) {
          const u = -w * 0.34 + (w * 0.68 * i) / 3;
          for (const vSide of [-0.24, 0.24]) {
            const [bx, by] = projectLocal(u, d * vSide, topZ + 0.22);
            ctx.fillStyle = '#5c788a';
            ctx.strokeStyle = pal.ink;
            ctx.lineWidth = 0.8 * k;
            ctx.beginPath();
            ctx.ellipse(bx, by, 6.2 * k, 4.4 * k, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            // Snow puff on bush crown
            ctx.fillStyle = '#f2f8fc';
            ctx.beginPath();
            ctx.ellipse(bx, by - 2.0 * k, 4.6 * k, 2.2 * k, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      return;
    }

    if (isBerryRow) {
      // Berry bushes: Spring white-pink blossoms -> Summer glossy blueberries -> Autumn crimson-russet foliage!
      const bushes = 4;
      for (let i = 0; i < bushes; i++) {
        const u = -w * 0.34 + (w * 0.68 * i) / (bushes - 1);
        for (const vSide of [-0.26, 0.26]) {
          const [bx, by] = projectLocal(u, d * vSide, topZ + 0.24);
          const rx = 7.4 * k * (isSpring ? 0.86 : 1.0);
          const ry = 5.4 * k * (isSpring ? 0.86 : 1.0);
          ctx.fillStyle = isAutumn ? '#66261d' : c.cabbage[0];
          ctx.beginPath();
          ctx.ellipse(bx, by + 1.5 * k, rx * 1.05, ry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = isAutumn ? '#b8482c' : c.cabbage[1];
          ctx.strokeStyle = pal.ink;
          ctx.lineWidth = 0.85 * k;
          ctx.beginPath();
          ctx.ellipse(bx, by, rx, ry * 0.9, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          if (isSpring) {
            // Delicate cream & blush spring berry blossoms!
            for (const [ox, oy] of [[-0.36, -0.22], [0.08, -0.40], [0.38, -0.14], [-0.08, 0.18]]) {
              ctx.fillStyle = '#fff5f8';
              ctx.beginPath();
              ctx.arc(bx + ox * rx, by + oy * ry, 1.8 * k, 0, Math.PI * 2);
              ctx.fill();
            }
          } else {
            // Glossy indigo berries (fullest in Summer, jewel-like late berries in Autumn!)
            const dots = isAutumn
              ? [[-0.35, -0.18], [0.12, -0.35], [0.35, 0.16]]
              : [[-0.4, -0.2], [0.05, -0.45], [0.42, -0.15], [-0.12, 0.18], [0.28, 0.24]];
            for (const [ox, oy] of dots) {
              ctx.fillStyle = berry[1];
              ctx.strokeStyle = berry[0];
              ctx.lineWidth = 0.6 * k;
              ctx.beginPath();
              ctx.arc(bx + ox * rx, by + oy * ry, 2.0 * k, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
              ctx.fillStyle = berry[2];
              ctx.beginPath();
              ctx.arc(bx + ox * rx - 0.5 * k, by + oy * ry - 0.5 * k, 0.7 * k, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }
    } else {
      // Heirloom Pumpkin Patch: Spring trailing vines & golden blossoms -> Summer young sage pumpkins -> Autumn GIANT harvest pumpkins!
      const spots = [
        [-0.30, -0.22, 0, 1.15],
        [0.02, 0.20, 1, 1.25],
        [0.32, -0.18, 2, 1.08],
        [-0.24, 0.24, 0, 0.96],
        [0.28, 0.22, 0, 1.12],
      ];
      for (const [fu, fv, kind, sc] of spots) {
        const [px, py] = projectLocal(w * fu, d * fv, topZ + 0.14);
        const leafSc = isSpring ? 0.68 + prog * 0.25 : 1.0;
        ctx.fillStyle = isAutumn ? '#8a8234' : c.cabbage[1];
        ctx.strokeStyle = isAutumn ? '#524b1c' : c.cabbage[0];
        ctx.lineWidth = 0.7 * k;
        for (const [lx, ly] of [[-6.5, 2.2], [6.2, 2.4], [-3.8, -3.5]]) {
          ctx.beginPath();
          ctx.ellipse(px + lx * k * sc * leafSc, py + ly * k * sc * leafSc, 4.6 * k * sc * leafSc, 2.8 * k * sc * leafSc, lx * 0.08, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }

        if (isSpring) {
          // Bright golden pumpkin vine blossoms in Spring!
          ctx.fillStyle = '#ffe052';
          ctx.strokeStyle = '#c47b18';
          ctx.lineWidth = 0.75 * k;
          ctx.beginPath();
          ctx.arc(px, py, 3.0 * k * sc, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else {
          // Summer growing green-blush pumpkins (0.82x) -> Autumn giant ripe heirloom pumpkins (1.16x)!
          const pScale = isAutumn ? 1.16 : 0.82;
          const pFill =
            !isAutumn && kind === 0
              ? '#78b068'
              : kind === 1
              ? '#f5ecd4'
              : kind === 2
              ? '#78a883'
              : c.pumpkin[1];
          const pShade =
            !isAutumn && kind === 0
              ? '#3d6938'
              : kind === 1
              ? '#b8a88a'
              : kind === 2
              ? '#3d694b'
              : c.pumpkin[0];
          const pHi =
            !isAutumn && kind === 0
              ? '#b2de96'
              : kind === 1
              ? '#ffffff'
              : kind === 2
              ? '#a5d4ab'
              : c.pumpkin[2];
          const rx = 6.2 * k * sc * pScale;
          const ry = 4.6 * k * sc * pScale;
          ctx.fillStyle = pFill;
          ctx.strokeStyle = pShade;
          ctx.lineWidth = 0.95 * k;
          ctx.beginPath();
          ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = pHi;
          ctx.beginPath();
          ctx.ellipse(px - rx * 0.22, py - ry * 0.14, rx * 0.36, ry * 0.62, -0.12, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = c.cabbage[0];
          ctx.lineWidth = 1.5 * k;
          ctx.beginPath();
          ctx.moveTo(px, py - ry * 0.75);
          ctx.quadraticCurveTo(px + 2.2 * k, py - ry * 1.45, px + 3.8 * k, py - ry * 1.15);
          ctx.stroke();
        }
      }
    }
    return;
  }
}
