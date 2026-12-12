/**
 * Pure-Code Storybook Fauna Renderer:
 * - Creek & Pond Ducks (emerald drakes, warm fawn ducks, trailing golden ducklings + animated water wakes)
 * - Grazing Meadow Sheep (fluffy scalloped wool fleece, dark faces, floppy ears, grazing head dip)
 * - Speckled Barnyard Hens (russet, cream & speckled hens with red combs & rhythmic pecking)
 *
 * All sprites scale cleanly with `unit` (vp.scale) so they read crisply both at full
 * 64m×42m parcel scale AND zoomed-in inside the pure-code Asset Workbench.
 */

import { lerp, pointInConvexPoly } from '../core/geometry.js';
import { createRng } from '../core/prng.js';
import { resolveConnection2D } from '../catalog/assets.js';
import { creekAtX, creekAtY, isPointInPond, isPointInWater } from '../generator/validate.js';

function mixHex(a, b, t) {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
  const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
  const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
  return `rgb(${r},${g},${bl})`;
}

/**
 * Evaluates a duck's deterministic smooth world-space swim position & direction along the creek.
 */
export function evaluateDuckState(creek, duck, timeSec) {
  const samples = creek.centerline;
  if (!samples || samples.length < 2) {
    return { pos: [0, 0], vel: [1, 0], phase: duck.phase || 0 };
  }

  const span = Math.max(0.02, (duck.tMax ?? 0.985) - (duck.tMin ?? 0.015));
  const useFullRiver = Boolean(duck.fullRiver) || span > 0.55;
  let t;
  let dt;
  if (useFullRiver) {
    // Steady, calm full-river cruise from off-screen to off-screen with gentle off-screen turnarounds!
    const cyc = (((timeSec * duck.speed + (duck.phase || 0)) % 2) + 2) % 2;
    const forward = cyc < 1.0;
    const rawU = forward ? cyc : 2.0 - cyc;
    // Soft ease only in the outer 4% far off-screen so on-screen swimming stays smooth & steady
    const easeEdge = (u) => {
      if (u < 0.04) {
        const k = u / 0.04;
        return 0.04 * (0.5 * k * k);
      }
      if (u > 0.96) {
        const k = (1 - u) / 0.04;
        return 1 - 0.04 * (0.5 * k * k);
      }
      return u;
    };
    const ping = easeEdge(rawU);
    t = Math.max(0.012, Math.min(0.988, (duck.tMin ?? 0.015) + span * ping));
    dt = 0.0025 * (forward ? 1 : -1);
  } else {
    const ping = 0.5 - 0.5 * Math.cos(timeSec * duck.speed + duck.phase);
    t = Math.max(0.02, Math.min(0.98, duck.tMin + span * ping));
    dt = 0.0025 * (Math.sin(timeSec * duck.speed + duck.phase) >= 0 ? 1 : -1);
  }
  const tNext = Math.max(0.01, Math.min(0.99, t + dt));

  const sampleAt = (u) => {
    const f = u * (samples.length - 1);
    const i0 = Math.floor(f);
    const i1 = Math.min(samples.length - 1, i0 + 1);
    const frac = f - i0;
    const s0 = samples[i0];
    const s1 = samples[i1];
    const cx = lerp(s0.x, s1.x, frac);
    const cy = lerp(s0.y, s1.y, frac);
    const hw = lerp(s0.halfWidth, s1.halfWidth, frac);
    // Gentle sinusoidal meander across the safe middle third of the channel
    const sway = Math.sin(timeSec * 0.28 + (duck.phase || 0) * 3.1) * 0.14;
    const off = (duck.laneOffset + sway) * Math.max(0.4, hw - 0.9);
    if (creek.orientation === 'ew') {
      return [cx, cy + off];
    }
    return [cx + off, cy];
  };

  const pos = sampleAt(t);
  const next = sampleAt(tNext);
  return {
    pos,
    vel: [next[0] - pos[0], next[1] - pos[1]],
    t,
    sampleAt,
  };
}

/**
 * Draws a single storybook Creek Duck (+ optional trailing golden ducklings & water ripples).
 */
export function drawDuck(ctx, sx, sy, unit, pal, options = {}) {
  const {
    facing = 1,
    view = 'side', // 'front' | 'side' | 'back'
    variant = 0, // 0 = Emerald Drake, 1 = Warm Meadow Duck, 2 = Mother Duck + Ducklings
    timeSec = 0,
    phase = 0,
    night = false,
    showWake = true,
    ducklings = 0,
  } = options;

  const s = unit * 0.44;
  const bob = Math.sin(timeSec * 3.4 + phase) * s * 0.09;
  const isDrake = variant === 0;
  const numDucklings = ducklings || (variant === 2 ? 2 : 0);

  const ink = pal.ink;
  const lineW = Math.max(0.85, Math.min(3.0, s * 0.088));
  const tint = night ? 0.42 : 0;

  const bodyBase = isDrake ? '#e8e5dc' : '#c99b66';
  const bodyShade = isDrake ? '#a69e90' : '#9c6e42';
  const chestColor = isDrake ? '#8f4c34' : '#b88552';
  const headColor = isDrake ? '#1f7a53' : '#b88754';
  const billColor = isDrake ? '#f0b637' : '#e0892b';

  // Helper to draw a single adorable golden duckling in matching directional view!
  const drawOneDuckling = (dx, dy) => {
    const ds = s * 0.52;
    ctx.save();
    ctx.translate(dx, dy);

    // Tiny water ripple
    ctx.strokeStyle = night ? 'rgba(170, 212, 232, 0.28)' : 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = Math.max(0.6, Math.min(2.0, ds * 0.11));
    ctx.beginPath();
    ctx.ellipse(0, ds * 0.2, ds * (view === 'side' ? 0.85 : 0.68), ds * 0.3, 0, 0, Math.PI * 2);
    ctx.stroke();

    const dlw = Math.max(0.7, Math.min(2.2, ds * 0.13));
    ctx.strokeStyle = ink;
    ctx.lineWidth = dlw;
    ctx.lineJoin = 'round';

    if (view === 'front') {
      // Plump golden front chest
      ctx.fillStyle = mixHex('#f7d556', '#3d5870', tint);
      ctx.beginPath();
      ctx.ellipse(0, ds * 0.04, ds * 0.48, ds * 0.38, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Centered tiny round head + two eyes + tiny orange bill
      ctx.fillStyle = mixHex('#ffe473', '#496780', tint);
      ctx.beginPath();
      ctx.arc(0, -ds * 0.34, ds * 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = mixHex('#eb8c2c', '#5e4c4a', tint);
      ctx.beginPath();
      ctx.ellipse(0, -ds * 0.22, ds * 0.16, ds * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = ink;
      for (const ex of [-ds * 0.13, ds * 0.13]) {
        ctx.beginPath();
        ctx.arc(ex, -ds * 0.38, Math.max(0.6, ds * 0.075), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (view === 'back') {
      // Round back of head peeking over golden duckling rump
      ctx.fillStyle = mixHex('#ffe473', '#496780', tint);
      ctx.beginPath();
      ctx.arc(0, -ds * 0.34, ds * 0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = mixHex('#f7d556', '#3d5870', tint);
      ctx.beginPath();
      ctx.ellipse(0, ds * 0.04, ds * 0.48, ds * 0.38, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Tiny upturned fluff tail
      ctx.beginPath();
      ctx.moveTo(-ds * 0.16, -ds * 0.04);
      ctx.lineTo(0, -ds * 0.24);
      ctx.lineTo(ds * 0.16, -ds * 0.04);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.scale(facing, 1);
      // Plump golden fluff body
      ctx.fillStyle = mixHex('#f7d556', '#3d5870', tint);
      ctx.beginPath();
      ctx.ellipse(-ds * 0.05, 0, ds * 0.62, ds * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Tiny round head + orange bill
      ctx.fillStyle = mixHex('#ffe473', '#496780', tint);
      ctx.beginPath();
      ctx.arc(ds * 0.36, -ds * 0.36, ds * 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = mixHex('#eb8c2c', '#5e4c4a', tint);
      ctx.beginPath();
      ctx.ellipse(ds * 0.70, -ds * 0.32, ds * 0.22, ds * 0.11, 0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.arc(ds * 0.46, -ds * 0.42, Math.max(0.65, ds * 0.08), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  // 1. Animated directional V-shaped water wake ripples trailing behind the duck
  if (showWake) {
    ctx.save();
    const wakeColor = night ? 'rgba(170, 212, 232, 0.34)' : 'rgba(255, 255, 255, 0.52)';
    ctx.strokeStyle = wakeColor;
    ctx.lineCap = 'round';
    const pulse = (timeSec * 1.15 + phase) % 1;
    // Soft oval water ring right around hull
    ctx.lineWidth = Math.max(0.8, Math.min(2.6, s * 0.09));
    ctx.beginPath();
    ctx.ellipse(
      sx,
      sy + s * 0.18,
      s * ((view === 'side' ? 0.95 : 0.78) + pulse * 0.30),
      s * (0.36 + pulse * 0.12),
      0,
      0,
      Math.PI * 2
    );
    ctx.stroke();

    // Directional trailing V-wake behind tail!
    ctx.lineWidth = Math.max(0.75, Math.min(2.2, s * 0.08));
    ctx.beginPath();
    if (view === 'front') {
      // Swimming toward camera -> V-wake trails UPWARD behind duck!
      ctx.moveTo(sx - s * 0.26, sy - s * 0.02);
      ctx.quadraticCurveTo(sx - s * 0.72, sy - s * 0.48, sx - s * 1.05, sy - s * 0.92);
      ctx.moveTo(sx + s * 0.26, sy - s * 0.02);
      ctx.quadraticCurveTo(sx + s * 0.72, sy - s * 0.48, sx + s * 1.05, sy - s * 0.92);
    } else if (view === 'back') {
      // Swimming away from camera -> V-wake trails DOWNWARD behind duck!
      ctx.moveTo(sx - s * 0.26, sy + s * 0.28);
      ctx.quadraticCurveTo(sx - s * 0.78, sy + s * 0.68, sx - s * 1.15, sy + s * 1.08);
      ctx.moveTo(sx + s * 0.26, sy + s * 0.28);
      ctx.quadraticCurveTo(sx + s * 0.78, sy + s * 0.68, sx + s * 1.15, sy + s * 1.08);
    } else {
      // Classic horizontal V-wake behind side profile
      ctx.moveTo(sx - facing * s * 0.45, sy + s * 0.14);
      ctx.quadraticCurveTo(
        sx - facing * s * 1.15,
        sy + s * 0.38,
        sx - facing * s * 1.85,
        sy + s * 0.56
      );
      ctx.moveTo(sx - facing * s * 0.45, sy + s * 0.06);
      ctx.quadraticCurveTo(
        sx - facing * s * 1.1,
        sy - s * 0.18,
        sx - facing * s * 1.75,
        sy - s * 0.28
      );
    }
    ctx.stroke();
    ctx.restore();
  }

  // 2. Trailing golden ducklings (drawn BEFORE mother in front/side views so depth is accurate!)
  if (numDucklings > 0 && view !== 'back') {
    for (let i = numDucklings; i >= 1; i--) {
      const ds = s * 0.52;
      const dBob = Math.sin(timeSec * 4.2 + phase - i * 0.9) * ds * 0.14;
      if (view === 'front') {
        const dx = sx + (i % 2 === 1 ? -1 : 1) * s * 0.34;
        const dy = sy - s * (0.58 + i * 0.48) + dBob;
        drawOneDuckling(dx, dy);
      } else {
        const dx = sx - facing * s * (1.05 + i * 0.78);
        const dy = sy + s * (0.14 + (i % 2 === 1 ? 0.12 : -0.06)) + dBob;
        drawOneDuckling(dx, dy);
      }
    }
  }

  // 3. Adult Creek Duck body
  ctx.save();
  ctx.translate(sx, sy + bob);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Submerged soft shadow under hull
  ctx.fillStyle = night ? 'rgba(12, 28, 44, 0.42)' : 'rgba(24, 72, 98, 0.26)';
  ctx.beginPath();
  ctx.ellipse(0, s * 0.24, s * (view === 'side' ? 0.86 : 0.64), s * 0.30, 0, 0, Math.PI * 2);
  ctx.fill();

  if (view === 'front') {
    // ---- FRONT VIEW (swimming cheerfully toward camera!) ----
    ctx.fillStyle = mixHex(bodyBase, '#2d4660', tint);
    ctx.strokeStyle = ink;
    ctx.lineWidth = lineW;
    ctx.beginPath();
    ctx.ellipse(0, s * 0.02, s * 0.58, s * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Tucked wing curves framing sides + warm chestnut breast
    ctx.fillStyle = mixHex(bodyShade, '#23384d', tint);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(side * s * 0.42, -s * 0.02, s * 0.16, s * 0.24, side * -0.18, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = mixHex(chestColor, '#2b3c54', tint);
    ctx.beginPath();
    ctx.ellipse(0, s * 0.04, s * 0.36, s * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();

    // Crisp white collar ring for Emerald Drake
    if (isDrake) {
      ctx.strokeStyle = mixHex('#fffcf2', '#64819c', tint);
      ctx.lineWidth = Math.max(1.0, Math.min(3.2, s * 0.14));
      ctx.beginPath();
      ctx.arc(0, -s * 0.32, s * 0.26, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
    }

    // Centered round head
    const headY = -s * 0.50;
    ctx.fillStyle = mixHex(headColor, '#1f3e4f', tint);
    ctx.strokeStyle = ink;
    ctx.lineWidth = lineW;
    ctx.beginPath();
    ctx.arc(0, headY, s * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Two bright expressive eyes + tiny white glints
    for (const ex of [-s * 0.14, s * 0.14]) {
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.arc(ex, headY - s * 0.06, Math.max(0.8, s * 0.068), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ex + s * 0.02, headY - s * 0.085, Math.max(0.35, s * 0.026), 0, Math.PI * 2);
      ctx.fill();
    }

    // Adorable centered golden-orange duck bill!
    ctx.fillStyle = mixHex(billColor, '#5d4b3f', tint);
    ctx.strokeStyle = ink;
    ctx.lineWidth = lineW * 0.88;
    ctx.beginPath();
    ctx.ellipse(0, headY + s * 0.14, s * 0.21, s * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (view === 'back') {
    // ---- BACK VIEW (swimming gracefully away from camera!) ----
    // Round head visible above shoulders
    const headY = -s * 0.52;
    ctx.fillStyle = mixHex(headColor, '#1f3e4f', tint);
    ctx.strokeStyle = ink;
    ctx.lineWidth = lineW;
    ctx.beginPath();
    ctx.arc(0, headY, s * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (isDrake) {
      ctx.strokeStyle = mixHex('#fffcf2', '#64819c', tint);
      ctx.lineWidth = Math.max(1.0, Math.min(3.0, s * 0.13));
      ctx.beginPath();
      ctx.arc(0, headY + s * 0.14, s * 0.24, Math.PI * 0.18, Math.PI * 0.82);
      ctx.stroke();
    }

    // Plump rounded duck back & wing contours
    ctx.fillStyle = mixHex(bodyBase, '#2d4660', tint);
    ctx.strokeStyle = ink;
    ctx.lineWidth = lineW;
    ctx.beginPath();
    ctx.ellipse(0, s * 0.0, s * 0.58, s * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = mixHex(bodyShade, '#23384d', tint);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(side * s * 0.24, -s * 0.04, s * 0.22, s * 0.26, side * 0.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Cute centered upturned duck tail tip!
    ctx.fillStyle = mixHex(isDrake ? '#3c454a' : bodyShade, '#1d2d3d', tint);
    ctx.strokeStyle = ink;
    ctx.lineWidth = lineW * 0.9;
    ctx.beginPath();
    ctx.moveTo(-s * 0.22, s * 0.06);
    ctx.quadraticCurveTo(0, -s * 0.30, s * 0.22, s * 0.06);
    ctx.quadraticCurveTo(0, s * 0.22, -s * 0.22, s * 0.06);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    // ---- SIDE / 3/4 PROFILE VIEW ----
    ctx.scale(facing, 1);

    ctx.fillStyle = mixHex(bodyBase, '#2d4660', tint);
    ctx.strokeStyle = ink;
    ctx.lineWidth = lineW;
    ctx.beginPath();
    ctx.moveTo(-s * 0.86, -s * 0.08);
    ctx.quadraticCurveTo(-s * 0.65, -s * 0.44, s * 0.15, -s * 0.34);
    ctx.quadraticCurveTo(s * 0.78, -s * 0.26, s * 0.76, s * 0.06);
    ctx.quadraticCurveTo(s * 0.66, s * 0.32, -s * 0.05, s * 0.30);
    ctx.quadraticCurveTo(-s * 0.76, s * 0.28, -s * 0.86, -s * 0.08);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Warm chestnut breast + tucked wing feather highlight
    ctx.fillStyle = mixHex(chestColor, '#2b3c54', tint);
    ctx.beginPath();
    ctx.ellipse(s * 0.42, s * 0.02, s * 0.28, s * 0.24, 0.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = mixHex(bodyShade, '#23384d', tint);
    ctx.beginPath();
    ctx.ellipse(-s * 0.12, -s * 0.06, s * 0.46, s * 0.20, -0.1, 0, Math.PI * 2);
    ctx.fill();

    // White collar ring for emerald drake
    if (isDrake) {
      ctx.strokeStyle = mixHex('#fffcf2', '#64819c', tint);
      ctx.lineWidth = Math.max(1.0, Math.min(3.2, s * 0.14));
      ctx.beginPath();
      ctx.moveTo(s * 0.34, -s * 0.25);
      ctx.lineTo(s * 0.64, -s * 0.22);
      ctx.stroke();
    }

    // Head + bill
    const headX = s * 0.50;
    const headY = -s * 0.54;
    ctx.fillStyle = mixHex(headColor, '#1f3e4f', tint);
    ctx.strokeStyle = ink;
    ctx.lineWidth = lineW;
    ctx.beginPath();
    ctx.arc(headX, headY, s * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Golden-orange duck bill
    ctx.fillStyle = mixHex(billColor, '#5d4b3f', tint);
    ctx.beginPath();
    ctx.ellipse(headX + s * 0.36, headY + s * 0.05, s * 0.25, s * 0.11, 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Expressive eye + tiny glint
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(headX + s * 0.11, headY - s * 0.05, Math.max(0.8, s * 0.075), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(headX + s * 0.13, headY - s * 0.08, Math.max(0.35, s * 0.03), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // Trailing ducklings drawn AFTER mother duck when swimming away (`back` view) so they trail behind her tail!
  if (numDucklings > 0 && view === 'back') {
    for (let i = 1; i <= numDucklings; i++) {
      const ds = s * 0.52;
      const dBob = Math.sin(timeSec * 4.2 + phase - i * 0.9) * ds * 0.14;
      const dx = sx + (i % 2 === 1 ? -1 : 1) * s * 0.34;
      const dy = sy + s * (0.52 + i * 0.46) + dBob;
      drawOneDuckling(dx, dy);
    }
  }
}

/**
 * Draws a fluffy Woolly Meadow Sheep with gentle grazing head-bob animation.
 */
/**
 * Illustrated 2D Meadow Goat (fallback for non-lowPoly view) with curved horns, goatee beard & nimble legs.
 */
export function drawGoat(ctx, sx, sy, unit, pal, options = {}) {
  const { facing = 1, variant = 0, timeSec = 0, phase = 0, night = false } = options;
  const s = unit * 0.44;
  const ink = pal.ink;
  const lineW = Math.max(0.9, Math.min(2.8, s * 0.09));
  const tint = night ? 0.42 : 0;
  const coats = ['#f4eee2', '#a67448', '#eceae4', '#6c4a32'];
  const coatC = mixHex(coats[Math.abs(variant) % coats.length], '#3d5166', tint);
  const hoofC = mixHex('#3e3834', '#26303d', tint);
  const hornC = mixHex('#d2c09a', '#647082', tint);
  const bob = Math.sin(timeSec * 2.2 + phase) * s * 0.04;

  ctx.save();
  ctx.translate(sx, sy);
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.08, s * 0.72, s * 0.28, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(facing, 1);
  ctx.translate(0, -bob);
  ctx.strokeStyle = ink;
  ctx.lineWidth = lineW;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Legs + dark hooves
  for (const lx of [-s * 0.42, -s * 0.22, s * 0.24, s * 0.42]) {
    ctx.fillStyle = hoofC;
    ctx.beginPath();
    ctx.roundRect(lx - s * 0.07, -s * 0.48, s * 0.14, s * 0.50, s * 0.04);
    ctx.fill();
    ctx.stroke();
  }
  // Torso
  ctx.fillStyle = coatC;
  ctx.beginPath();
  ctx.ellipse(0, -s * 0.64, s * 0.58, s * 0.30, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Upright tail
  ctx.beginPath();
  ctx.moveTo(-s * 0.52, -s * 0.72);
  ctx.lineTo(-s * 0.68, -s * 0.96);
  ctx.stroke();
  // Head + goatee beard + curved horns
  ctx.beginPath();
  ctx.ellipse(s * 0.60, -s * 0.96, s * 0.24, s * 0.18, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(s * 0.74, -s * 0.84);
  ctx.lineTo(s * 0.72, -s * 0.66);
  ctx.stroke();
  ctx.strokeStyle = hornC;
  ctx.lineWidth = lineW * 1.25;
  ctx.beginPath();
  ctx.moveTo(s * 0.52, -s * 1.12);
  ctx.quadraticCurveTo(s * 0.36, -s * 1.38, s * 0.20, -s * 1.32);
  ctx.stroke();
  ctx.restore();
}

export function drawSheep(ctx, sx, sy, unit, pal, options = {}) {
  const {
    facing = 1,
    view = 'side', // 'front' | 'side' | 'back'
    variant = 0, // 0 = Cream Fleece, 1 = Oatmeal Wool, 2 = Grazing Down
    timeSec = 0,
    phase = 0,
    night = false,
  } = options;

  const s = unit * 0.54;
  const ink = pal.ink;
  const lineW = Math.max(0.95, Math.min(3.1, s * 0.082));
  const tint = night ? 0.44 : 0;

  // Periodic peaceful grazing dip
  const grazeWave = Math.sin(timeSec * 0.65 + phase);
  const graze = variant === 2 ? 0.92 : Math.max(0, grazeWave * 0.85);
  const breath = Math.sin(timeSec * 2.1 + phase) * s * 0.025;

  const woolLight = variant === 1 ? '#f2e8d5' : '#fcf8ee';
  const woolMid = variant === 1 ? '#ded0b6' : '#eae2cf';
  const woolShade = variant === 1 ? '#bfb096' : '#c9bfa8';
  const faceColor = '#403833';

  const drawFleeceCloud = (puffs) => {
    ctx.fillStyle = ink;
    for (const [px, py, pr] of puffs) {
      ctx.beginPath();
      ctx.arc(px, py, pr + lineW * 0.85, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = mixHex(woolShade, '#2c4057', tint);
    for (const [px, py, pr] of puffs) {
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = mixHex(woolMid, '#3f5770', tint);
    for (const [px, py, pr] of puffs) {
      ctx.beginPath();
      ctx.arc(px - s * 0.02, py - s * 0.05, pr * 0.90, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = mixHex(woolLight, '#56708a', tint);
    for (let i = 0; i < Math.min(4, puffs.length); i++) {
      const [px, py, pr] = puffs[i];
      ctx.beginPath();
      ctx.arc(px - s * 0.04, py - s * 0.10, pr * 0.68, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  ctx.save();
  ctx.translate(sx, sy);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Soft meadow contact shadow
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(s * 0.04, s * 0.06, s * (view === 'side' ? 0.92 : 0.68), s * 0.34, 0.04, 0, Math.PI * 2);
  ctx.fill();

  if (view === 'front' || view === 'back') {
    // 4 cute dark hooves/legs arranged symmetrically in front/back depth
    ctx.strokeStyle = mixHex(faceColor, '#1d2738', tint);
    ctx.lineWidth = Math.max(1.2, Math.min(4.2, s * 0.13));
    for (const [x0, y0, x1, y1] of [
      [-s * 0.30, -s * 0.34, -s * 0.32, s * 0.03],
      [s * 0.30, -s * 0.34, s * 0.32, s * 0.03],
      [-s * 0.17, -s * 0.32, -s * 0.17, s * 0.08],
      [s * 0.17, -s * 0.32, s * 0.17, s * 0.08],
    ]) {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }

    if (view === 'back') {
      // Floppy dark ears peeking just behind the upper fleece cloud
      ctx.fillStyle = mixHex(faceColor, '#1d2738', tint);
      ctx.strokeStyle = ink;
      ctx.lineWidth = lineW * 0.85;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(side * s * 0.36, -s * 0.90 + breath, s * 0.16, s * 0.09, side * 0.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Symmetrical scalloped fleece cloud
    drawFleeceCloud([
      [-s * 0.34, -s * 0.72 + breath, s * 0.34],
      [0, -s * 0.84 + breath, s * 0.38],
      [s * 0.34, -s * 0.72 + breath, s * 0.34],
      [-s * 0.36, -s * 0.46 + breath, s * 0.30],
      [s * 0.36, -s * 0.46 + breath, s * 0.30],
      [0, -s * 0.56 + breath, s * 0.42],
    ]);

    if (view === 'back') {
      // Adorable centered fluffy bobtail!
      ctx.fillStyle = mixHex(woolLight, '#4c657e', tint);
      ctx.strokeStyle = ink;
      ctx.lineWidth = lineW * 0.9;
      ctx.beginPath();
      ctx.arc(0, -s * 0.48 + breath, s * 0.19, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      // Centered adorable sheep face (dips gently down toward grass when grazing!)
      const hy = -s * 0.62 + graze * s * 0.38 + breath;
      ctx.save();
      ctx.translate(0, hy);

      // Symmetrical floppy espresso ears
      ctx.fillStyle = mixHex(faceColor, '#1d2738', tint);
      ctx.strokeStyle = ink;
      ctx.lineWidth = lineW * 0.85;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(side * s * 0.34, -s * 0.04, s * 0.17, s * 0.09, side * 0.38, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Cute espresso face oval
      ctx.beginPath();
      ctx.ellipse(0, s * 0.05, s * 0.28, s * 0.25, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Fluffy wool topknot tuft
      ctx.fillStyle = mixHex(woolLight, '#56708a', tint);
      ctx.beginPath();
      ctx.arc(0, -s * 0.17, s * 0.17, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Two bright eyes
      for (const ex of [-s * 0.11, s * 0.11]) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(ex, -s * 0.01, Math.max(0.85, s * 0.062), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.arc(ex, -s * 0.01, Math.max(0.45, s * 0.034), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.restore();
    return;
  }

  ctx.scale(facing, 1);

  // 4 cute dark hooves/legs
  ctx.strokeStyle = mixHex(faceColor, '#1d2738', tint);
  ctx.lineWidth = Math.max(1.2, Math.min(4.2, s * 0.13));
  const legs = [
    [-s * 0.44, -s * 0.36, -s * 0.48, s * 0.04],
    [-s * 0.22, -s * 0.34, -s * 0.22, s * 0.08],
    [s * 0.24, -s * 0.34, s * 0.24, s * 0.08],
    [s * 0.44, -s * 0.36, s * 0.48, s * 0.04],
  ];
  for (const [x0, y0, x1, y1] of legs) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }

  // Fluffy scalloped cloud-like fleece body
  drawFleeceCloud([
    [-s * 0.56, -s * 0.58 + breath, s * 0.34],
    [-s * 0.26, -s * 0.78 + breath, s * 0.42],
    [s * 0.14, -s * 0.78 + breath, s * 0.42],
    [s * 0.48, -s * 0.58 + breath, s * 0.34],
    [-s * 0.32, -s * 0.44 + breath, s * 0.34],
    [s * 0.18, -s * 0.44 + breath, s * 0.34],
    [-s * 0.06, -s * 0.58 + breath, s * 0.44],
  ]);

  // Tiny fluffy bobtail at back
  ctx.fillStyle = mixHex(woolLight, '#4c657e', tint);
  ctx.strokeStyle = ink;
  ctx.lineWidth = lineW * 0.85;
  ctx.beginPath();
  ctx.arc(-s * 0.82, -s * 0.52 + breath, s * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Head + floppy ears (dips smoothly toward grass when grazing!)
  const hx = s * 0.72 + graze * s * 0.14;
  const hy = -s * 0.66 + graze * s * 0.44 + breath;
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(graze * 0.48);

  // Floppy ears
  ctx.fillStyle = mixHex(faceColor, '#1d2738', tint);
  ctx.strokeStyle = ink;
  ctx.lineWidth = lineW * 0.85;
  ctx.beginPath();
  ctx.ellipse(-s * 0.16, -s * 0.06, s * 0.18, s * 0.09, -0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Storybook espresso oval head
  ctx.beginPath();
  ctx.ellipse(s * 0.06, s * 0.04, s * 0.28, s * 0.22, 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Fluffy cream wool forelock tuft on top of head
  ctx.fillStyle = mixHex(woolLight, '#56708a', tint);
  ctx.beginPath();
  ctx.arc(-s * 0.04, -s * 0.14, s * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Bright little eye
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(s * 0.14, -s * 0.02, Math.max(0.85, s * 0.065), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(s * 0.16, -s * 0.02, Math.max(0.45, s * 0.036), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  ctx.restore();
}

/**
 * Draws a plump Speckled Barnyard Hen with rhythmic pecking animation.
 */
export function drawHen(ctx, sx, sy, unit, pal, options = {}) {
  const {
    facing = 1,
    view = 'side', // 'front' | 'side' | 'back'
    variant = 0, // 0 = Russet Red, 1 = Warm Cream, 2 = Speckled Amber
    timeSec = 0,
    phase = 0,
    night = false,
  } = options;

  const s = unit * 0.34;
  const ink = pal.ink;
  const lineW = Math.max(0.85, Math.min(2.8, s * 0.095));
  const tint = night ? 0.42 : 0;

  // Quick cute rhythmic pecks every ~2.6 seconds
  const cycle = (timeSec * 0.8 + phase) % 2.6;
  const peck = cycle < 0.45 ? Math.sin((cycle / 0.45) * Math.PI) : 0;

  const bodyColors = [
    ['#c95e36', '#9e3e22', '#e88b58'], // Russet
    ['#faf2df', '#d9ccb2', '#ffffff'], // Cream
    ['#d99748', '#a86927', '#f5c476'], // Speckled Amber
  ][variant % 3];

  ctx.save();
  ctx.translate(sx, sy);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Soft contact shadow
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.06, s * (view === 'side' ? 0.72 : 0.56), s * 0.28, 0, 0, Math.PI * 2);
  ctx.fill();

  if (view === 'front' || view === 'back') {
    // Tiny golden legs
    ctx.strokeStyle = mixHex('#e09b2d', '#544638', tint);
    ctx.lineWidth = Math.max(1.0, Math.min(3.4, s * 0.12));
    ctx.beginPath();
    ctx.moveTo(-s * 0.16, -s * 0.32);
    ctx.lineTo(-s * 0.18, s * 0.05);
    ctx.moveTo(s * 0.16, -s * 0.32);
    ctx.lineTo(s * 0.18, s * 0.05);
    ctx.stroke();

    ctx.strokeStyle = ink;
    ctx.lineWidth = lineW;

    if (view === 'front') {
      // Subtle tail tuft peeking behind upper body
      ctx.fillStyle = mixHex(bodyColors[1], '#2b394d', tint);
      ctx.beginPath();
      ctx.moveTo(-s * 0.22, -s * 0.54);
      ctx.lineTo(0, -s * 0.94);
      ctx.lineTo(s * 0.22, -s * 0.54);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Plump front rounded hen body + wing shoulders
      ctx.fillStyle = mixHex(bodyColors[0], '#35485e', tint);
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.46, s * 0.52, s * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = mixHex(bodyColors[2], '#4b637c', tint);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(side * s * 0.34, -s * 0.44, s * 0.14, s * 0.24, side * -0.18, 0, Math.PI * 2);
        ctx.fill();
      }

      // Centered head nodding smoothly on peck
      const hy = -s * 0.84 + peck * s * 0.24;
      ctx.fillStyle = mixHex(bodyColors[0], '#35485e', tint);
      ctx.beginPath();
      ctx.arc(0, hy, s * 0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Bright crimson comb on top
      ctx.fillStyle = mixHex('#d93829', '#572830', tint);
      ctx.beginPath();
      ctx.arc(-s * 0.06, hy - s * 0.32, s * 0.12, 0, Math.PI * 2);
      ctx.arc(s * 0.07, hy - s * 0.30, s * 0.11, 0, Math.PI * 2);
      ctx.fill();

      // Tiny red wattle + centered golden beak
      ctx.fillStyle = mixHex('#d93829', '#572830', tint);
      ctx.beginPath();
      ctx.arc(0, hy + s * 0.22, s * 0.085, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = mixHex('#f5bc38', '#68553b', tint);
      ctx.lineWidth = lineW * 0.68;
      ctx.beginPath();
      ctx.moveTo(-s * 0.12, hy + s * 0.04);
      ctx.lineTo(0, hy + s * 0.22);
      ctx.lineTo(s * 0.12, hy + s * 0.04);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Two bright tiny eyes
      ctx.fillStyle = ink;
      for (const ex of [-s * 0.13, s * 0.13]) {
        ctx.beginPath();
        ctx.arc(ex, hy - s * 0.04, Math.max(0.7, s * 0.072), 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // BACK VIEW: head + comb peeking over shoulders, plump back, centered fanned tail!
      const hy = -s * 0.84 + peck * s * 0.16;
      ctx.fillStyle = mixHex('#d93829', '#572830', tint);
      ctx.beginPath();
      ctx.arc(0, hy - s * 0.32, s * 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = mixHex(bodyColors[0], '#35485e', tint);
      ctx.beginPath();
      ctx.arc(0, hy, s * 0.30, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Plump rounded hen back
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.46, s * 0.54, s * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Centered fanned tail feathers!
      ctx.fillStyle = mixHex(bodyColors[1], '#2b394d', tint);
      ctx.beginPath();
      ctx.moveTo(-s * 0.26, -s * 0.44);
      ctx.lineTo(-s * 0.34, -s * 0.86);
      ctx.lineTo(0, -s * 0.96);
      ctx.lineTo(s * 0.34, -s * 0.86);
      ctx.lineTo(s * 0.26, -s * 0.44);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
    return;
  }

  ctx.scale(facing, 1);

  // Tiny golden legs
  ctx.strokeStyle = mixHex('#e09b2d', '#544638', tint);
  ctx.lineWidth = Math.max(1.0, Math.min(3.4, s * 0.12));
  ctx.beginPath();
  ctx.moveTo(-s * 0.14, -s * 0.32);
  ctx.lineTo(-s * 0.16, s * 0.05);
  ctx.moveTo(s * 0.14, -s * 0.32);
  ctx.lineTo(s * 0.16, s * 0.05);
  ctx.stroke();

  // Body pivots gently forward when pecking
  ctx.save();
  ctx.translate(0, -s * 0.32);
  ctx.rotate(peck * 0.48);

  // Perky fanned tail feathers
  ctx.fillStyle = mixHex(bodyColors[1], '#2b394d', tint);
  ctx.strokeStyle = ink;
  ctx.lineWidth = lineW;
  ctx.beginPath();
  ctx.moveTo(-s * 0.45, -s * 0.18);
  ctx.lineTo(-s * 0.92, -s * 0.62);
  ctx.lineTo(-s * 0.68, -s * 0.04);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Plump rounded hen body
  ctx.fillStyle = mixHex(bodyColors[0], '#35485e', tint);
  ctx.beginPath();
  ctx.ellipse(0, -s * 0.16, s * 0.66, s * 0.46, -0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Wing feather highlight
  ctx.fillStyle = mixHex(bodyColors[2], '#4b637c', tint);
  ctx.beginPath();
  ctx.ellipse(-s * 0.06, -s * 0.14, s * 0.38, s * 0.22, -0.12, 0, Math.PI * 2);
  ctx.fill();

  // Neck & head
  const hx = s * 0.50;
  const hy = -s * 0.56;
  ctx.fillStyle = mixHex(bodyColors[0], '#35485e', tint);
  ctx.beginPath();
  ctx.arc(hx, hy, s * 0.32, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Bright crimson comb on top of head
  ctx.fillStyle = mixHex('#d93829', '#572830', tint);
  ctx.beginPath();
  ctx.arc(hx - s * 0.04, hy - s * 0.32, s * 0.13, 0, Math.PI * 2);
  ctx.arc(hx + s * 0.10, hy - s * 0.28, s * 0.12, 0, Math.PI * 2);
  ctx.fill();

  // Cute red wattle + golden triangular beak
  ctx.fillStyle = mixHex('#d93829', '#572830', tint);
  ctx.beginPath();
  ctx.arc(hx + s * 0.24, hy + s * 0.14, s * 0.09, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = mixHex('#f5bc38', '#68553b', tint);
  ctx.lineWidth = lineW * 0.62;
  ctx.beginPath();
  ctx.moveTo(hx + s * 0.24, hy - s * 0.09);
  ctx.lineTo(hx + s * 0.62, hy + s * 0.03);
  ctx.lineTo(hx + s * 0.24, hy + s * 0.15);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Tiny eye
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(hx + s * 0.10, hy - s * 0.06, Math.max(0.7, s * 0.08), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  ctx.restore();
}

/**
 * Draws a plump Storybook Dairy Cow (Holstein spotted, Warm Jersey, or Belted Galloway).
 */
export function drawCow(ctx, sx, sy, unit, pal, options = {}) {
  const {
    facing = 1,
    view = 'side', // 'front' | 'side' | 'back'
    variant = 0, // 0 = Holstein Black & White, 1 = Warm Jersey, 2 = Belted Galloway
    timeSec = 0,
    phase = 0,
    night = false,
  } = options;

  const s = unit * 0.68;
  const ink = pal.ink;
  const lineW = Math.max(0.95, Math.min(3.2, s * 0.075));
  const tint = night ? 0.44 : 0;

  const graze = Math.max(0, Math.sin(timeSec * 0.55 + phase) * 0.72);
  const tailWag = Math.sin(timeSec * 2.8 + phase) * 0.35;

  const coat = variant === 1 ? '#c78b4e' : variant === 2 ? '#3b322c' : '#fcf9f0';
  const patch = variant === 1 ? '#faf4e6' : variant === 2 ? '#f7f3e8' : '#2e2b2a';
  const coatC = mixHex(coat, '#3e546b', tint);
  const patchC = mixHex(patch, '#233548', tint);
  const legC = mixHex(variant === 2 ? '#2e2722' : '#4a423c', '#1a2433', tint);

  ctx.save();
  ctx.translate(sx, sy);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Soft meadow shadow
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(s * 0.04, s * 0.06, s * (view === 'side' ? 1.05 : 0.72), s * 0.38, 0.04, 0, Math.PI * 2);
  ctx.fill();

  if (view === 'front' || view === 'back') {
    // 4 sturdy legs arranged symmetrically
    ctx.strokeStyle = legC;
    ctx.lineWidth = Math.max(1.5, Math.min(4.8, s * 0.135));
    for (const [x0, y0, x1, y1] of [
      [-s * 0.36, -s * 0.40, -s * 0.38, s * 0.03],
      [s * 0.36, -s * 0.40, s * 0.38, s * 0.03],
      [-s * 0.21, -s * 0.38, -s * 0.21, s * 0.08],
      [s * 0.21, -s * 0.38, s * 0.21, s * 0.08],
    ]) {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }

    if (view === 'back') {
      // Ivory horns & floppy ears peeking above shoulders
      ctx.strokeStyle = mixHex('#ebe0c3', '#637a8c', tint);
      ctx.lineWidth = Math.max(1.2, Math.min(3.4, s * 0.10));
      ctx.beginPath();
      ctx.moveTo(-s * 0.16, -s * 0.96);
      ctx.lineTo(-s * 0.28, -s * 1.14);
      ctx.moveTo(s * 0.16, -s * 0.96);
      ctx.lineTo(s * 0.28, -s * 1.14);
      ctx.stroke();

      ctx.fillStyle = coatC;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lineW * 0.9;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(side * s * 0.38, -s * 0.94, s * 0.16, s * 0.08, side * 0.28, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Pale pink udder peeking subtly between hind legs
      ctx.fillStyle = mixHex('#f5b8bd', '#5d4d5e', tint);
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.32, s * 0.19, s * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Rounded barrel torso
    ctx.fillStyle = coatC;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lineW;
    ctx.beginPath();
    ctx.roundRect(-s * 0.50, -s * 1.02, s * 1.00, s * 0.70, s * 0.34);
    ctx.fill();
    ctx.stroke();

    // Breed spots / white belt
    ctx.fillStyle = patchC;
    if (variant === 2) {
      ctx.fillRect(-s * 0.46, -s * 0.78, s * 0.92, s * 0.22);
    } else {
      ctx.beginPath();
      ctx.ellipse(-s * 0.22, -s * 0.78, s * 0.20, s * 0.16, 0.2, 0, Math.PI * 2);
      ctx.ellipse(s * 0.20, -s * 0.56, s * 0.18, s * 0.14, -0.2, 0, Math.PI * 2);
      ctx.fill();
    }

    if (view === 'back') {
      // Centered swishing cow tail with fluffy tip!
      ctx.strokeStyle = mixHex('#4a423c', '#1d2838', tint);
      ctx.lineWidth = Math.max(1.1, Math.min(3.2, s * 0.085));
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.76);
      ctx.quadraticCurveTo(tailWag * s * 0.18, -s * 0.50, tailWag * s * 0.32, -s * 0.22);
      ctx.stroke();
      ctx.fillStyle = mixHex('#4a423c', '#1d2838', tint);
      ctx.beginPath();
      ctx.ellipse(tailWag * s * 0.32, -s * 0.20, s * 0.08, s * 0.10, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Centered adorable cow head dipping gently to graze!
      const hy = -s * 0.80 + graze * s * 0.36;
      ctx.save();
      ctx.translate(0, hy);

      // Symmetrical ivory horns
      ctx.strokeStyle = mixHex('#ebe0c3', '#637a8c', tint);
      ctx.lineWidth = Math.max(1.2, Math.min(3.4, s * 0.105));
      ctx.beginPath();
      ctx.moveTo(-s * 0.16, -s * 0.22);
      ctx.lineTo(-s * 0.30, -s * 0.40);
      ctx.moveTo(s * 0.16, -s * 0.22);
      ctx.lineTo(s * 0.30, -s * 0.40);
      ctx.stroke();

      // Symmetrical floppy ears
      ctx.fillStyle = coatC;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lineW * 0.9;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(side * s * 0.36, -s * 0.10, s * 0.18, s * 0.09, side * 0.30, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Head oval
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.32, s * 0.29, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Wide warm pink muzzle snout + cute nostrils
      ctx.fillStyle = mixHex('#f2b3b8', '#685263', tint);
      ctx.beginPath();
      ctx.ellipse(0, s * 0.16, s * 0.26, s * 0.17, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = mixHex('#854c54', '#382a34', tint);
      for (const nx of [-s * 0.09, s * 0.09]) {
        ctx.beginPath();
        ctx.arc(nx, s * 0.15, Math.max(0.6, s * 0.036), 0, Math.PI * 2);
        ctx.fill();
      }

      // Two gentle dark eyes
      ctx.fillStyle = ink;
      for (const ex of [-s * 0.13, s * 0.13]) {
        ctx.beginPath();
        ctx.arc(ex, -s * 0.07, Math.max(0.85, s * 0.062), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.restore();
    return;
  }

  ctx.scale(facing, 1);

  // 4 sturdy legs with dark hooves
  ctx.strokeStyle = legC;
  ctx.lineWidth = Math.max(1.5, Math.min(4.8, s * 0.135));
  for (const [x0, y0, x1, y1] of [
    [-s * 0.56, -s * 0.44, -s * 0.58, s * 0.05],
    [-s * 0.30, -s * 0.42, -s * 0.28, s * 0.08],
    [s * 0.28, -s * 0.42, s * 0.28, s * 0.08],
    [s * 0.54, -s * 0.44, s * 0.58, s * 0.05],
  ]) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }

  // Gently swishing tail
  ctx.strokeStyle = mixHex('#4a423c', '#1d2838', tint);
  ctx.lineWidth = Math.max(1.0, Math.min(3.0, s * 0.085));
  ctx.beginPath();
  ctx.moveTo(-s * 0.78, -s * 0.78);
  ctx.quadraticCurveTo(-s * 1.02, -s * 0.52, -s * 0.90 + tailWag * s * 0.22, -s * 0.26);
  ctx.stroke();

  // Plump rounded barrel body
  ctx.fillStyle = coatC;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lineW;
  ctx.beginPath();
  ctx.roundRect(-s * 0.82, -s * 1.02, s * 1.56, s * 0.70, s * 0.32);
  ctx.fill();
  ctx.stroke();

  // Signature dairy patches / white belt
  ctx.fillStyle = patchC;
  if (variant === 2) {
    ctx.fillRect(-s * 0.24, -s * 1.00, s * 0.48, s * 0.66);
  } else {
    ctx.beginPath();
    ctx.ellipse(-s * 0.34, -s * 0.76, s * 0.30, s * 0.22, 0.2, 0, Math.PI * 2);
    ctx.ellipse(s * 0.22, -s * 0.58, s * 0.26, s * 0.18, -0.25, 0, Math.PI * 2);
    ctx.fill();
  }

  // Cute pale pink udder underneath
  ctx.fillStyle = mixHex('#f5b8bd', '#5d4d5e', tint);
  ctx.beginPath();
  ctx.ellipse(-s * 0.16, -s * 0.31, s * 0.22, s * 0.12, 0, 0, Math.PI * 2);
  ctx.fill();

  // Head + little golden horns + rosy muzzle (dips gently to graze!)
  const hx = s * 0.76 + graze * s * 0.12;
  const hy = -s * 0.84 + graze * s * 0.44;
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(graze * 0.42);

  // Little ivory horns + floppy ears
  ctx.strokeStyle = mixHex('#ebe0c3', '#637a8c', tint);
  ctx.lineWidth = Math.max(1.2, Math.min(3.4, s * 0.105));
  ctx.beginPath();
  ctx.moveTo(-s * 0.06, -s * 0.24);
  ctx.lineTo(-s * 0.16, -s * 0.42);
  ctx.moveTo(s * 0.10, -s * 0.24);
  ctx.lineTo(s * 0.20, -s * 0.42);
  ctx.stroke();

  ctx.fillStyle = coatC;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lineW * 0.9;
  ctx.beginPath();
  ctx.ellipse(-s * 0.22, -s * 0.10, s * 0.18, s * 0.09, -0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Head oval
  ctx.beginPath();
  ctx.ellipse(s * 0.08, 0, s * 0.34, s * 0.28, 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Warm pink muzzle snout
  ctx.fillStyle = mixHex('#f2b3b8', '#685263', tint);
  ctx.beginPath();
  ctx.ellipse(s * 0.30, s * 0.12, s * 0.20, s * 0.16, 0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Expressive eye
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(s * 0.14, -s * 0.08, Math.max(0.9, s * 0.07), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  ctx.restore();
}

/**
 * Draws a cheerful Rosy Meadow Pig with curly corkscrew tail & snout-rooting bob.
 */
export function drawPig(ctx, sx, sy, unit, pal, options = {}) {
  const {
    facing = 1,
    view = 'side', // 'front' | 'side' | 'back'
    variant = 0, // 0 = Rosy Pink, 1 = Spotted Heritage, 2 = Warm Ginger
    timeSec = 0,
    phase = 0,
    night = false,
  } = options;

  const s = unit * 0.50;
  const ink = pal.ink;
  const lineW = Math.max(0.9, Math.min(3.0, s * 0.085));
  const tint = night ? 0.44 : 0;

  const rootBob = Math.sin(timeSec * 1.9 + phase) * 0.12;
  const bodyCol = variant === 2 ? '#dba079' : '#f5b3ba';
  const shadeCol = variant === 2 ? '#b3754f' : '#d68995';
  const snoutCol = variant === 2 ? '#ebae8a' : '#f79aa8';
  const bodyC = mixHex(bodyCol, '#485a70', tint);
  const shadeC = mixHex(shadeCol, '#3a4b60', tint);
  const snoutC = mixHex(snoutCol, '#536073', tint);

  ctx.save();
  ctx.translate(sx, sy);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.06, s * (view === 'side' ? 0.86 : 0.64), s * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();

  if (view === 'front' || view === 'back') {
    // 4 cute trotters arranged symmetrically
    ctx.strokeStyle = mixHex('#594446', '#212d3d', tint);
    ctx.lineWidth = Math.max(1.3, Math.min(4.2, s * 0.14));
    for (const [lx, by] of [
      [-s * 0.30, s * 0.03],
      [s * 0.30, s * 0.03],
      [-s * 0.17, s * 0.07],
      [s * 0.17, s * 0.07],
    ]) {
      ctx.beginPath();
      ctx.moveTo(lx, -s * 0.28);
      ctx.lineTo(lx, by);
      ctx.stroke();
    }

    if (view === 'back') {
      // Floppy ears peeking over upper shoulders
      ctx.fillStyle = shadeC;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lineW;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(side * s * 0.28, -s * 0.86, s * 0.16, s * 0.10, side * 0.38, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Plump oval pig body
    ctx.fillStyle = bodyC;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lineW;
    ctx.beginPath();
    ctx.ellipse(0, -s * 0.48, s * 0.54, s * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (variant === 1) {
      ctx.fillStyle = mixHex('#54484b', '#223142', tint);
      ctx.beginPath();
      ctx.ellipse(-s * 0.18, -s * 0.56, s * 0.22, s * 0.18, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }

    if (view === 'back') {
      // Adorable centered curly corkscrew pig tail!
      ctx.strokeStyle = shadeC;
      ctx.lineWidth = Math.max(1.2, Math.min(3.4, s * 0.11));
      ctx.beginPath();
      ctx.arc(0, -s * 0.52, s * 0.14, -Math.PI * 0.35, Math.PI * 1.45);
      ctx.stroke();
    } else {
      // Centered adorable pig head + symmetrical ears + oval snout!
      ctx.save();
      ctx.translate(0, -s * 0.50 + rootBob * s * 0.35);

      // Symmetrical floppy triangular ears
      ctx.fillStyle = shadeC;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lineW;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(side * s * 0.26, -s * 0.26, s * 0.17, s * 0.10, side * 0.42, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      ctx.fillStyle = bodyC;
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Cute centered pig snout + two tiny nostrils
      ctx.fillStyle = snoutC;
      ctx.beginPath();
      ctx.ellipse(0, s * 0.11, s * 0.19, s * 0.14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = mixHex('#78454e', '#32252e', tint);
      for (const nx of [-s * 0.06, s * 0.06]) {
        ctx.beginPath();
        ctx.arc(nx, s * 0.11, Math.max(0.55, s * 0.036), 0, Math.PI * 2);
        ctx.fill();
      }

      // Two bright eyes
      ctx.fillStyle = ink;
      for (const ex of [-s * 0.14, s * 0.14]) {
        ctx.beginPath();
        ctx.arc(ex, -s * 0.08, Math.max(0.8, s * 0.068), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.restore();
    return;
  }

  ctx.scale(facing, 1);

  // Cute trotters
  ctx.strokeStyle = mixHex('#594446', '#212d3d', tint);
  ctx.lineWidth = Math.max(1.3, Math.min(4.2, s * 0.14));
  for (const lx of [-s * 0.44, -s * 0.20, s * 0.22, s * 0.44]) {
    ctx.beginPath();
    ctx.moveTo(lx, -s * 0.28);
    ctx.lineTo(lx, s * 0.06);
    ctx.stroke();
  }

  // Curly corkscrew tail
  ctx.strokeStyle = shadeC;
  ctx.lineWidth = Math.max(1.1, Math.min(3.2, s * 0.11));
  ctx.beginPath();
  ctx.arc(-s * 0.78, -s * 0.48, s * 0.14, -Math.PI * 0.3, Math.PI * 1.4);
  ctx.stroke();

  // Plump oval pig body
  ctx.fillStyle = bodyC;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lineW;
  ctx.beginPath();
  ctx.ellipse(0, -s * 0.48, s * 0.78, s * 0.46, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (variant === 1) {
    ctx.fillStyle = mixHex('#54484b', '#223142', tint);
    ctx.beginPath();
    ctx.ellipse(-s * 0.18, -s * 0.54, s * 0.26, s * 0.20, 0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Head + floppy pink ear + upturned snout
  ctx.save();
  ctx.translate(s * 0.62, -s * 0.48);
  ctx.rotate(rootBob);

  ctx.fillStyle = bodyC;
  ctx.beginPath();
  ctx.arc(0, 0, s * 0.34, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Floppy triangular ear
  ctx.fillStyle = shadeC;
  ctx.beginPath();
  ctx.ellipse(-s * 0.08, -s * 0.28, s * 0.18, s * 0.11, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Round pig snout
  ctx.fillStyle = snoutC;
  ctx.beginPath();
  ctx.ellipse(s * 0.32, s * 0.04, s * 0.16, s * 0.13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Eye
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(s * 0.12, -s * 0.08, Math.max(0.85, s * 0.075), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  ctx.restore();
}

/**
 * Draws a graceful Snowy Farm Goose (glides on water with V-wake OR waddles on land).
 */
export function drawGoose(ctx, sx, sy, unit, pal, options = {}) {
  const {
    facing = 1,
    view = 'side', // 'front' | 'side' | 'back'
    variant = 0, // 0 = Snowy White, 1 = Grey-Backed Embden, 2 = Swimming w/ Wake
    timeSec = 0,
    phase = 0,
    night = false,
    showWake = false,
  } = options;

  const s = unit * 0.48;
  const ink = pal.ink;
  const lineW = Math.max(0.85, Math.min(3.0, s * 0.082));
  const tint = night ? 0.42 : 0;
  const bob = Math.sin(timeSec * 3.0 + phase) * s * 0.08;
  const onWater = showWake || variant === 2;
  const whiteC = mixHex('#fdfbf4', '#506b82', tint);
  const greyC = mixHex('#b8bdb8', '#3c5368', tint);
  const billC = mixHex('#f08c26', '#664a38', tint);

  if (onWater) {
    ctx.save();
    ctx.strokeStyle = night ? 'rgba(170, 212, 232, 0.34)' : 'rgba(255, 255, 255, 0.54)';
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(0.8, Math.min(2.4, s * 0.088));
    ctx.beginPath();
    ctx.ellipse(sx, sy + s * 0.18, s * (view === 'side' ? 1.05 : 0.80), s * 0.36, 0, 0, Math.PI * 2);
    ctx.stroke();
    if (view === 'front' || view === 'back') {
      const dir = view === 'front' ? -1 : 1;
      ctx.lineWidth = Math.max(0.75, Math.min(2.1, s * 0.075));
      ctx.beginPath();
      ctx.moveTo(sx - s * 0.28, sy + dir * s * 0.16);
      ctx.quadraticCurveTo(sx - s * 0.78, sy + dir * s * 0.58, sx - s * 1.12, sy + dir * s * 0.98);
      ctx.moveTo(sx + s * 0.28, sy + dir * s * 0.16);
      ctx.quadraticCurveTo(sx + s * 0.78, sy + dir * s * 0.58, sx + s * 1.12, sy + dir * s * 0.98);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.save();
  ctx.translate(sx, sy + (onWater ? bob : 0));
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (!onWater) {
    ctx.fillStyle = pal.shadow;
    ctx.beginPath();
    ctx.ellipse(0, s * 0.06, s * (view === 'side' ? 0.78 : 0.58), s * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const baseY = onWater ? 0 : -s * 0.32;

  if (view === 'front' || view === 'back') {
    if (!onWater) {
      ctx.strokeStyle = mixHex('#eb8826', '#614a39', tint);
      ctx.lineWidth = Math.max(1.1, Math.min(3.6, s * 0.12));
      ctx.beginPath();
      ctx.moveTo(-s * 0.16, -s * 0.30);
      ctx.lineTo(-s * 0.18, s * 0.05);
      ctx.moveTo(s * 0.16, -s * 0.30);
      ctx.lineTo(s * 0.18, s * 0.05);
      ctx.stroke();
    }

    if (view === 'back') {
      // Tall white neck & back of head rising ahead of plump snowy rump
      ctx.strokeStyle = ink;
      ctx.lineWidth = s * 0.22 + lineW * 1.65;
      ctx.beginPath();
      ctx.moveTo(0, baseY - s * 0.12);
      ctx.lineTo(0, baseY - s * 0.90);
      ctx.stroke();
      ctx.strokeStyle = whiteC;
      ctx.lineWidth = s * 0.22;
      ctx.stroke();

      ctx.fillStyle = whiteC;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lineW;
      ctx.beginPath();
      ctx.arc(0, baseY - s * 0.94, s * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Plump snowy back & wing curves
      ctx.beginPath();
      ctx.ellipse(0, baseY, s * 0.52, s * 0.38, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (variant === 1) {
        ctx.fillStyle = greyC;
        ctx.beginPath();
        ctx.ellipse(0, baseY - s * 0.04, s * 0.36, s * 0.24, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // Upturned white tail tip
      ctx.fillStyle = whiteC;
      ctx.beginPath();
      ctx.moveTo(-s * 0.20, baseY + s * 0.04);
      ctx.lineTo(0, baseY - s * 0.24);
      ctx.lineTo(s * 0.20, baseY + s * 0.04);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      // FRONT VIEW: plump white chest + tall centered neck + head + orange bill!
      ctx.fillStyle = whiteC;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lineW;
      ctx.beginPath();
      ctx.ellipse(0, baseY, s * 0.52, s * 0.38, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (variant === 1) {
        ctx.fillStyle = greyC;
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(side * s * 0.36, baseY - s * 0.02, s * 0.14, s * 0.24, side * -0.18, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Tall graceful white neck
      ctx.strokeStyle = ink;
      ctx.lineWidth = s * 0.22 + lineW * 1.65;
      ctx.beginPath();
      ctx.moveTo(0, baseY - s * 0.14);
      ctx.lineTo(0, baseY - s * 0.90);
      ctx.stroke();
      ctx.strokeStyle = whiteC;
      ctx.lineWidth = s * 0.22;
      ctx.stroke();

      // Round head
      ctx.fillStyle = whiteC;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lineW;
      ctx.beginPath();
      ctx.arc(0, baseY - s * 0.94, s * 0.23, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Two bright eyes + centered bright orange goose bill
      ctx.fillStyle = ink;
      for (const ex of [-s * 0.10, s * 0.10]) {
        ctx.beginPath();
        ctx.arc(ex, baseY - s * 0.98, Math.max(0.7, s * 0.055), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = billC;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lineW * 0.82;
      ctx.beginPath();
      ctx.ellipse(0, baseY - s * 0.84, s * 0.15, s * 0.095, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
    return;
  }

  ctx.scale(facing, 1);

  if (!onWater) {
    ctx.strokeStyle = mixHex('#eb8826', '#614a39', tint);
    ctx.lineWidth = Math.max(1.1, Math.min(3.6, s * 0.12));
    ctx.beginPath();
    ctx.moveTo(-s * 0.12, -s * 0.30);
    ctx.lineTo(-s * 0.14, s * 0.05);
    ctx.moveTo(s * 0.14, -s * 0.30);
    ctx.lineTo(s * 0.16, s * 0.05);
    ctx.stroke();
  }

  // Plump white goose body
  ctx.fillStyle = whiteC;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lineW;
  ctx.beginPath();
  ctx.ellipse(-s * 0.06, baseY, s * 0.74, s * 0.38, -0.06, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (variant === 1) {
    ctx.fillStyle = greyC;
    ctx.beginPath();
    ctx.ellipse(-s * 0.18, baseY - s * 0.04, s * 0.46, s * 0.22, -0.08, 0, Math.PI * 2);
    ctx.fill();
  }

  // Graceful tall curved neck + head
  ctx.strokeStyle = ink;
  ctx.lineWidth = s * 0.22 + lineW * 1.65;
  ctx.beginPath();
  ctx.moveTo(s * 0.42, baseY - s * 0.12);
  ctx.quadraticCurveTo(s * 0.56, baseY - s * 0.68, s * 0.46, baseY - s * 0.94);
  ctx.stroke();

  ctx.strokeStyle = whiteC;
  ctx.lineWidth = s * 0.22;
  ctx.stroke();

  ctx.fillStyle = whiteC;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lineW;
  ctx.beginPath();
  ctx.arc(s * 0.48, baseY - s * 0.96, s * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Bright orange goose bill
  ctx.fillStyle = billC;
  ctx.beginPath();
  ctx.ellipse(s * 0.76, baseY - s * 0.93, s * 0.22, s * 0.09, 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(s * 0.54, baseY - s * 1.00, Math.max(0.7, s * 0.06), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Draws an adorable Cottontail Meadow Bunny with long upright ears & periodic little hop.
 */
export function drawRabbit(ctx, sx, sy, unit, pal, options = {}) {
  const {
    facing = 1,
    view = 'side', // 'front' | 'side' | 'back'
    variant = 0, // 0 = Cinnamon Cottontail, 1 = Cream Lop, 2 = Warm Grey
    timeSec = 0,
    phase = 0,
    night = false,
  } = options;

  const s = unit * 0.35;
  const ink = pal.ink;
  const lineW = Math.max(0.8, Math.min(2.8, s * 0.095));
  const tint = night ? 0.42 : 0;

  // Cute tiny periodic hop every ~3.4 seconds
  const cyc = (timeSec * 0.7 + phase) % 3.4;
  const hopFrac = cyc < 0.42 ? Math.sin((cyc / 0.42) * Math.PI) : 0;
  const hop = hopFrac * s * 0.55;

  const fur =
    variant % 6 === 0
      ? '#f5f2ea' // Snow White
      : variant % 6 === 1
        ? '#383434' // Midnight Black
        : variant % 6 === 2
          ? '#8c5e3c' // Chestnut Brown
          : variant % 6 === 3
            ? '#bc946a' // Sandy Fawn Brown
            : variant % 6 === 4
              ? '#e8dfd1' // Dutch White & Brown Mix
              : '#e6e3dd'; // Spotted Black & White Mix
  const furC = mixHex(fur, '#3d5166', tint);
  const innerEar = variant % 6 === 1 ? '#5e5656' : '#e6c2c6';

  ctx.save();
  ctx.translate(sx, sy);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Soft shadow shrinks slightly during hop (dimensionless hopFrac so radius never goes negative when zoomed!)
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.06, Math.max(0.5, s * ((view === 'side' ? 0.70 : 0.54) - hopFrac * 0.14)), Math.max(0.5, s * 0.25), 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(0, -hop);

  if (view === 'front' || view === 'back') {
    // Tall symmetrical upright bunny ears
    for (const [ex, rot] of [[-s * 0.16, -0.14], [s * 0.16, 0.14]]) {
      ctx.save();
      ctx.translate(ex, -s * 0.86);
      ctx.rotate(rot);
      ctx.fillStyle = furC;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lineW;
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.28, s * 0.125, s * 0.36, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (view === 'front') {
        ctx.fillStyle = mixHex(innerEar, '#5e4f63', tint);
        ctx.beginPath();
        ctx.ellipse(0, -s * 0.26, s * 0.058, s * 0.22, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (view === 'back') {
      // Back of round head + plump bunny rump + big fluffy white cotton tail!
      ctx.fillStyle = furC;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lineW;
      ctx.beginPath();
      ctx.arc(0, -s * 0.68, s * 0.30, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(0, -s * 0.34, s * 0.44, s * 0.38, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Iconic centered fluffy white cotton-puff tail!
      ctx.fillStyle = mixHex('#ffffff', '#637a8e', tint);
      ctx.lineWidth = lineW * 0.9;
      ctx.beginPath();
      ctx.arc(0, -s * 0.24, s * 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      // FRONT VIEW: plump bunny body, tucked front paws, centered head, eyes & twitchy pink nose!
      ctx.fillStyle = furC;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lineW;
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.34, s * 0.42, s * 0.36, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Cute tucked front paws
      for (const px of [-s * 0.15, s * 0.15]) {
        ctx.beginPath();
        ctx.ellipse(px, -s * 0.08, s * 0.11, s * 0.14, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Round bunny head
      ctx.beginPath();
      ctx.arc(0, -s * 0.66, s * 0.33, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Two bright eyes + twitchy pink nose
      ctx.fillStyle = ink;
      for (const ex of [-s * 0.13, s * 0.13]) {
        ctx.beginPath();
        ctx.arc(ex, -s * 0.70, Math.max(0.7, s * 0.068), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = mixHex('#f299a8', '#685060', tint);
      ctx.beginPath();
      ctx.arc(0, -s * 0.60, s * 0.075, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
    return;
  }

  ctx.scale(facing, 1);

  // Fluffy white cotton tail
  ctx.fillStyle = mixHex('#ffffff', '#637a8e', tint);
  ctx.strokeStyle = ink;
  ctx.lineWidth = lineW * 0.85;
  ctx.beginPath();
  ctx.arc(-s * 0.62, -s * 0.34, s * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Plump bunny body
  ctx.fillStyle = furC;
  ctx.lineWidth = lineW;
  ctx.beginPath();
  ctx.ellipse(-s * 0.08, -s * 0.36, s * 0.56, s * 0.40, -0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Long upright ears
  for (const [ex, rot] of [[s * 0.22, -0.22], [s * 0.38, 0.08]]) {
    ctx.save();
    ctx.translate(ex, -s * 0.82);
    ctx.rotate(rot);
    ctx.fillStyle = furC;
    ctx.beginPath();
    ctx.ellipse(0, -s * 0.28, s * 0.13, s * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = mixHex(innerEar, '#5e4f63', tint);
    ctx.beginPath();
    ctx.ellipse(0, -s * 0.26, s * 0.06, s * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Round head + twitchy pink nose
  ctx.fillStyle = furC;
  ctx.beginPath();
  ctx.arc(s * 0.38, -s * 0.64, s * 0.32, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = mixHex('#f299a8', '#685060', tint);
  ctx.beginPath();
  ctx.arc(s * 0.68, -s * 0.62, s * 0.08, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(s * 0.48, -s * 0.70, Math.max(0.7, s * 0.075), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Evaluates a wandering Farm Dog or Barn Cat along its obstacle-free closed loop.
 * Smoothly trots/prowls between scenic stops and pauses naturally to sniff, sit, or curl up!
 */
export function evaluatePetState(pet, timeSec = 0) {
  const pts = pet.waypoints || [];
  if (pts.length === 0) {
    const p = pet.home || [0, 0, 0, 0];
    return {
      pos: [p[0], p[1], p[2] || 0],
      facing: pet.facing || 1,
      view: 'side',
      strideAmp: 0,
      walkCycle: 0,
      state: pet.assetId === 'cat_farm' ? 'sitting' : 'sniffing',
      isBridge: false,
    };
  }
  if (pts.length === 1) {
    const p = pts[0];
    return {
      pos: [p[0], p[1], p[2] || 0],
      facing: pet.facing || 1,
      view: 'side',
      strideAmp: 0,
      walkCycle: 0,
      state: pet.assetId === 'cat_farm' ? 'sitting' : 'sniffing',
      isBridge: !!(p[3] || (p[2] || 0) > 0.14),
    };
  }

  const speed = pet.speed || (pet.assetId === 'dog_farm' ? 1.65 : 1.08);
  const stopMap = new Map();
  for (const st of pet.stops || []) {
    stopMap.set(st.index, st);
  }

  const dirToView = (dx, dy) => {
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const screenDx = 0.866 * ux - 0.5 * uy;
    const screenToward = 0.5 * ux + 0.866 * uy;
    const facing = screenDx >= -0.02 ? 1 : -1;
    const view = screenToward > 0.62 ? 'front' : screenToward < -0.62 ? 'back' : 'side';
    return { facing, view };
  };

  // Build deterministic closed-loop timeline of walk segments + cozy dwell stops
  const segments = [];
  let totalTime = 0;
  for (let i = 0; i < pts.length; i++) {
    const stop = stopMap.get(i);
    if (stop && stop.dwell > 0) {
      const prevPt = pts[(i - 1 + pts.length) % pts.length];
      const curPt = pts[i];
      const { facing, view } = dirToView(curPt[0] - prevPt[0], curPt[1] - prevPt[1]);
      segments.push({
        kind: 'dwell',
        startT: totalTime,
        dur: stop.dwell,
        pt: curPt,
        facing,
        view,
        pose: stop.pose || (pet.assetId === 'cat_farm' ? 'sitting' : 'sniffing'),
      });
      totalTime += stop.dwell;
    }
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d > 0.01) {
      const dur = d / speed;
      segments.push({
        kind: 'walk',
        startT: totalTime,
        dur,
        a,
        b,
        hasStartDwell: !!(stop && stop.dwell > 0),
        hasEndDwell: !!((stopMap.get((i + 1) % pts.length)?.dwell || 0) > 0),
      });
      totalTime += dur;
    }
  }

  if (totalTime <= 0.01) {
    const p = pts[0];
    return {
      pos: [p[0], p[1], p[2] || 0],
      facing: pet.facing || 1,
      view: 'side',
      strideAmp: 0,
      walkCycle: 0,
      state: 'sitting',
      isBridge: false,
    };
  }

  const phaseSec = ((pet.phase || 0) * totalTime) % totalTime;
  const t = (((timeSec + phaseSec) % totalTime) + totalTime) % totalTime;

  for (const seg of segments) {
    if (t <= seg.startT + seg.dur + 1e-6) {
      if (seg.kind === 'dwell') {
        const p = seg.pt;
        return {
          pos: [p[0], p[1], p[2] || 0],
          facing: seg.facing,
          view: seg.view,
          strideAmp: 0,
          walkCycle: 0,
          state: seg.pose,
          isBridge: !!(p[3] || (p[2] || 0) > 0.14),
        };
      }
      const rawF = Math.max(0, Math.min(1, (t - seg.startT) / seg.dur));
      // Smooth ease-in/out when starting from or arriving at a dwell stop
      const rampIn = seg.hasStartDwell ? Math.min(1, rawF / 0.14) : 1;
      const rampOut = seg.hasEndDwell ? Math.min(1, (1 - rawF) / 0.14) : 1;
      const strideAmp = Math.sin(Math.min(rampIn, rampOut) * Math.PI * 0.5);
      const x = lerp(seg.a[0], seg.b[0], rawF);
      const y = lerp(seg.a[1], seg.b[1], rawF);
      const z = lerp(seg.a[2] || 0, seg.b[2] || 0, rawF);
      const { facing, view } = dirToView(seg.b[0] - seg.a[0], seg.b[1] - seg.a[1]);
      const isBridge = !!(seg.a[3] || seg.b[3] || z > 0.14);
      const cycleRate = pet.assetId === 'dog_farm' ? 11.5 : 8.2;
      return {
        pos: [x, y, z],
        facing,
        view,
        strideAmp,
        walkCycle: timeSec * cycleRate + (pet.phase || 0) * 19,
        state: 'walking',
        isBridge,
      };
    }
  }

  const p = pts[0];
  return {
    pos: [p[0], p[1], p[2] || 0],
    facing: pet.facing || 1,
    view: 'side',
    strideAmp: 0,
    walkCycle: 0,
    state: 'sitting',
    isBridge: false,
  };
}

const petSimCache = new WeakMap();

/**
 * Evaluates all farm pets (dogs & cats) on a parcel with continuous zero-teleport
 * cuddle pauses: when a nearby farmer stops to pet a cat or dog, the pet pauses
 * smoothly right where it is, turns happily toward the farmer, and keeps an extra
 * happy tail-wag / purr glow for ~32s afterwards!
 */
/**
 * Picks each farm pet's cozy nighttime sleep shelter:
 * - On farms with a Timber Barn, barn cats (and alternating extra pets) curl up inside the warm Timber Barn,
 *   while house dogs & primary pets sleep cozily inside the Farmhouse Cottage!
 * - On farms without a Timber Barn, every pet sleeps inside the Farmhouse Cottage.
 */
export function getPetSleepShelter(parcel, pet, idx = 0) {
  const cottage = parcel?.objects?.find((o) => o.id === 'cottage_main') || null;
  const barn = parcel?.objects?.find((o) => o.assetId === 'barn_timber') || null;
  const prefersBarn =
    Boolean(barn) && (pet?.assetId === 'cat_farm' || (idx % 2 === 1 && (parcel?.fauna?.pets?.length || 0) >= 2));
  if (prefersBarn && barn?.position) {
    const doorPt =
      resolveConnection2D(barn, 'approach') ||
      resolveConnection2D(barn, 'doorway') ||
      barn.position;
    return { kind: 'barn', pos: barn.position, doorPt: [doorPt[0], doorPt[1], 0] };
  }
  if (cottage?.position) {
    const doorPt =
      resolveConnection2D(cottage, 'doorway') ||
      resolveConnection2D(cottage, 'approach') ||
      cottage.position;
    return { kind: 'cottage', pos: cottage.position, doorPt: [doorPt[0], doorPt[1], 0] };
  }
  const p = pet?.position || [0, 0];
  return { kind: 'cottage', pos: p, doorPt: [p[0], p[1], 0] };
}

function petCreekSideOf(creek, pt) {
  if (!creek?.centerline?.length || !pt) return 0;
  if (creek.orientation === 'ew') return pt[1] - creekAtX(creek, pt[0]).y;
  return pt[0] - creekAtY(creek, pt[1]).x;
}

function pushPetOffWater(parcel, pt, preferSide = 0, pad = 0.65) {
  let x = pt[0];
  let y = pt[1];
  const creek = parcel?.creek;
  const pond = parcel?.pond;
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
      const dx = x - cx;
      const dy = y - cy;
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

function buildPetPondArc(parcel, fromPt, toPt, pad = 1.05) {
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
    let wetCount = 0;
    for (let k = 0; k <= steps; k++) {
      const th = a1 + (delta * k) / steps;
      const lx = Math.cos(th) * Rx;
      const ly = Math.sin(th) * Ry;
      const wx = cx + lx * cPos - ly * sPos;
      const wy = cy + lx * sPos + ly * cPos;
      if (Math.hypot(wx - fromPt[0], wy - fromPt[1]) < 0.65) continue;
      if (Math.hypot(wx - toPt[0], wy - toPt[1]) < 0.65) continue;
      if (creek && isPointInWater(creek, [wx, wy], 0.45)) wetCount++;
      arcPts.push([wx, wy, 0, 0]);
    }
    if (!arcPts.length) continue;
    let dist = Math.hypot(arcPts[0][0] - fromPt[0], arcPts[0][1] - fromPt[1]);
    for (let i = 0; i < arcPts.length - 1; i++) {
      dist += Math.hypot(arcPts[i + 1][0] - arcPts[i][0], arcPts[i + 1][1] - arcPts[i][1]);
    }
    dist += Math.hypot(toPt[0] - arcPts[arcPts.length - 1][0], toPt[1] - arcPts[arcPts.length - 1][1]);
    const score = dist + wetCount * 200;
    if (score < bestScore) {
      bestScore = score;
      bestArc = arcPts;
    }
  }
  return bestArc;
}

/** Builds a dry, bridge-crossing route for a pet walking home to the Cottage or Timber Barn at dusk (or back out at dawn). */
function buildPetBedRoute(parcel, startPt, targetPt) {
  const a = [startPt[0], startPt[1], startPt[2] || 0, 0];
  const b = [targetPt[0], targetPt[1], targetPt[2] || 0, 0];
  const pts = [a];
  const bridge = parcel?.bridge;
  const creek = parcel?.creek;

  const pushPondSafe = (fromPt, toPt) => {
    const pond = parcel?.pond;
    const segLen = Math.hypot(toPt[0] - fromPt[0], toPt[1] - fromPt[1]);
    const sA = creek ? petCreekSideOf(creek, fromPt) : 0;
    const sB = creek ? petCreekSideOf(creek, toPt) : 0;
    const bankSign = Math.abs(sA) >= Math.abs(sB) ? (sA >= 0 ? 1 : -1) : sB >= 0 ? 1 : -1;
    if (segLen > 0.65 && (creek || pond?.center)) {
      const steps = Math.max(4, Math.min(20, Math.ceil(segLen / 1.0)));
      const wetSamples = [];
      for (let s = 1; s < steps; s++) {
        const f = s / steps;
        const sp = [fromPt[0] + (toPt[0] - fromPt[0]) * f, fromPt[1] + (toPt[1] - fromPt[1]) * f, 0, 0];
        const hitC = Boolean(creek && isPointInWater(creek, sp, 0.45));
        const hitP = Boolean(pond?.center && isPointInPond(pond, sp, 0.5));
        if (hitC || hitP) wetSamples.push({ sp, hitC, hitP });
      }
      if (wetSamples.length > 0) {
        const hitsPond = wetSamples.some((w) => w.hitP);
        if (hitsPond && pond?.center) {
          const arcPts = buildPetPondArc(parcel, fromPt, toPt, 1.05);
          if (arcPts && arcPts.length) {
            for (const ap of arcPts) {
              const safeAp =
                creek && isPointInWater(creek, ap, 0.45) ? pushPetOffWater(parcel, ap, bankSign, 0.7) : ap;
              pts.push(safeAp);
            }
            pts.push(toPt);
            return;
          }
        }
        let lastAdded = fromPt;
        for (const w of wetSamples) {
          const dryWp = pushPetOffWater(parcel, w.sp, bankSign, 0.72);
          if (
            Math.hypot(dryWp[0] - lastAdded[0], dryWp[1] - lastAdded[1]) >= 0.8 &&
            Math.hypot(dryWp[0] - toPt[0], dryWp[1] - toPt[1]) >= 0.7
          ) {
            pts.push(dryWp);
            lastAdded = dryWp;
          }
        }
      }
    }
    pts.push(toPt);
  };

  if (bridge && creek && bridge.landingWest && bridge.landingEast) {
    const wL = bridge.landingWest;
    const eL = bridge.landingEast;
    const sideA = petCreekSideOf(creek, a);
    const sideB = petCreekSideOf(creek, b);
    const sideW = petCreekSideOf(creek, wL);
    const startOnBridge =
      a[3] === 1 ||
      (a[2] || 0) > 0.14 ||
      (isPointInWater(creek, a, 0.35) &&
        bridge.position &&
        Math.hypot(a[0] - bridge.position[0], a[1] - bridge.position[1]) < 5.5);
    if (startOnBridge) {
      const exitL = sideW * sideB >= 0 ? wL : eL;
      pts[0] = [a[0], a[1], a[2] || 0.42, 1];
      pts.push([exitL[0], exitL[1], 0, 0]);
      pushPondSafe([exitL[0], exitL[1], 0, 0], b);
      return pts;
    }
    if (sideA * sideB < -0.25) {
      const firstL = sideW * sideA >= 0 ? wL : eL;
      const secondL = firstL === wL ? eL : wL;
      const midDeck = [(firstL[0] + secondL[0]) * 0.5, (firstL[1] + secondL[1]) * 0.5, 0.52, 1];
      pushPondSafe(a, [firstL[0], firstL[1], 0, 0]);
      pts.push(midDeck);
      pts.push([secondL[0], secondL[1], 0, 0]);
      pushPondSafe([secondL[0], secondL[1], 0, 0], b);
      return pts;
    }
  }
  pushPondSafe(a, b);
  return pts;
}

function measureRouteDist(pts) {
  let tot = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    tot += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
  }
  return tot;
}

function samplePetBedRoute(pts, distTarget) {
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
        view: screenToward > 0.62 ? 'front' : screenToward < -0.62 ? 'back' : 'side',
        headingRad: Math.atan2(screenToward, screenDx),
        isBridge: Boolean(a[3] || b[3] || z > 0.14),
      };
    }
    rem -= d;
  }
  const last = pts[pts.length - 1];
  return { pos: [last[0], last[1], last[2] || 0], facing: 1, view: 'side', headingRad: 0, isBridge: false };
}

export const POOP_LIFETIME_HOURS = 6.0;
const POOP_STORAGE_PREFIX = 'artazen_pet_poops_v1:';
const petPoopCache = new WeakMap();

function loadStoredPoops(seed) {
  if (!seed || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(POOP_STORAGE_PREFIX + seed);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p) =>
        p &&
        Array.isArray(p.pos) &&
        Number.isFinite(p.pos[0]) &&
        Number.isFinite(p.pos[1]) &&
        Number.isFinite(p.createdWorldHours) &&
        Number.isFinite(p.expiresWorldHours)
    );
  } catch {
    return [];
  }
}

function saveStoredPoops(seed, list) {
  if (!seed || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(POOP_STORAGE_PREFIX + seed, JSON.stringify(list.slice(-8)));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

function getPoopStore(parcel, { ignoreStorage = false } = {}) {
  let store = petPoopCache.get(parcel);
  if (!store) {
    store = {
      seq: 1,
      items: ignoreStorage ? [] : loadStoredPoops(parcel?.seed),
    };
    petPoopCache.set(parcel, store);
  }
  return store;
}

/**
 * Returns all currently active pet poop piles on a parcel, pruning any that have
 * decomposed after 6 in-game hours (or lie in the future after a clock rewind).
 */
export function getParcelPetPoops(parcel, worldHours = null, options = {}) {
  if (!parcel) return [];
  const store = getPoopStore(parcel, options);
  if (Number.isFinite(worldHours)) {
    const before = store.items.length;
    store.items = store.items.filter(
      (p) => worldHours >= p.createdWorldHours - 0.15 && worldHours < p.expiresWorldHours
    );
    if (store.items.length !== before && !options.ignoreStorage) {
      saveStoredPoops(parcel.seed, store.items);
    }
  }
  return store.items;
}

export function exportParcelPetPoops(parcel) {
  if (!parcel) return [];
  const store = getPoopStore(parcel);
  return store.items.slice(-8).map((p) => ({
    id: p.id,
    petId: p.petId,
    petKind: p.petKind,
    pos: [Number(p.pos[0].toFixed(3)), Number(p.pos[1].toFixed(3))],
    createdWorldHours: p.createdWorldHours,
    expiresWorldHours: p.expiresWorldHours,
  }));
}

export function applyRemoteParcelPetPoops(parcel, items, { ignoreStorage = false } = {}) {
  if (!parcel || !Array.isArray(items)) return false;
  const store = getPoopStore(parcel, { ignoreStorage });
  store.items = items
    .filter(
      (p) =>
        p &&
        Array.isArray(p.pos) &&
        Number.isFinite(p.pos[0]) &&
        Number.isFinite(p.pos[1]) &&
        Number.isFinite(p.createdWorldHours) &&
        Number.isFinite(p.expiresWorldHours)
    )
    .slice(-8);
  if (!ignoreStorage && parcel.seed) {
    saveStoredPoops(parcel.seed, store.items);
  }
  return true;
}

/**
 * Exports lightweight live pet simulation state (`localTimes`, happy glow timers,
 * poop cooldowns & active squatting progress) for multi-screen global sync!
 */
export function exportPetSimSnapshot(parcel) {
  if (!parcel) return null;
  const sim = petSimCache.get(parcel);
  const pets = parcel?.fauna?.pets || [];
  if (!sim || pets.length === 0) return null;
  return {
    v: 1,
    seed: parcel.seed || null,
    savedAtMs: Date.now(),
    lastTime: Number((sim.lastTime || 0).toFixed(3)),
    localTimes: sim.localTimes.map((t) => Number((t || 0).toFixed(3))),
    happyRem: sim.happyUntil.map((u) => Math.max(0, Number(((u || 0) - sim.lastTime).toFixed(2)))),
    nextPoopRem: (sim.nextPoopAt || []).map((u) => Math.max(0, Number(((u || 0) - sim.lastTime).toFixed(1)))),
    poopAct: (sim.poopAct || []).map((a) =>
      a ? { elapsed: Number((a.elapsed || 0).toFixed(2)), dur: a.dur || 2.3, dropped: !!a.dropped } : null
    ),
    bedPhases: (sim.bedStates || []).map((bs) => (bs ? bs.phase || 'sleeping' : null)),
  };
}

/**
 * Smoothly synchronizes follower screens' dogs & cats with the leader tab's live pet timeline
 * so pets stroll, cuddle, and wag tails in lockstep across all devices with zero teleport jumps!
 */
export function applyLivePetSync(parcel, snap, currentTimeSec, serverNowMs = Date.now(), isWelcome = false) {
  const pets = parcel?.fauna?.pets || [];
  if (!parcel || !snap || snap.v !== 1 || pets.length === 0) return false;
  if (!Array.isArray(snap.localTimes) || snap.localTimes.length !== pets.length) return false;

  const elapsedSec = Math.max(0, (serverNowMs - (snap.savedAtMs || serverNowMs)) * 0.001);
  let sim = petSimCache.get(parcel);
  if (!sim || sim.localTimes.length !== pets.length) {
    sim = {
      lastTime: currentTimeSec,
      localTimes: snap.localTimes.map((t) => (Number(t) || currentTimeSec) + elapsedSec),
      happyUntil: pets.map((_, i) => currentTimeSec + Math.max(0, (snap.happyRem?.[i] || 0) - elapsedSec)),
      nextPoopAt: pets.map((p, i) =>
        currentTimeSec +
        Math.max(15, (snap.nextPoopRem?.[i] ?? (180 + (((p.phase || 0.3) * 180 + i * 73) % 180))) - elapsedSec)
      ),
      poopAct: pets.map(() => null),
      lastPos: pets.map((p, i) => {
        const targetT = (Number(snap.localTimes[i]) || currentTimeSec) + elapsedSec;
        const pos = evaluatePetState(p, targetT)?.pos;
        return pos ? [pos[0], pos[1], pos[2] || 0] : p.position ? [p.position[0], p.position[1], 0] : null;
      }),
      bedStates: pets.map(() => null),
    };
    petSimCache.set(parcel, sim);
  }

  // A welcome already includes elapsed time; don't advance it again on the
  // next draw or let a long sleep reset the snapshot to the default route.
  if (isWelcome) sim.lastTime = currentTimeSec;
  for (let i = 0; i < pets.length; i++) {
    const targetLocal = (Number(snap.localTimes[i]) || currentTimeSec) + elapsedSec;
    const diff = targetLocal - sim.localTimes[i];
    if (isWelcome || Math.abs(diff) > 6.0) {
      sim.localTimes[i] = targetLocal;
      if (sim.lastPos) {
        const snapPos = evaluatePetState(pets[i], targetLocal)?.pos;
        sim.lastPos[i] = snapPos ? [snapPos[0], snapPos[1], snapPos[2] || 0] : null;
      }
    } else if (Math.abs(diff) > 0.04) {
      // Gentle catch-up blend so pets walk smoothly into lockstep with zero visible jumps!
      sim.localTimes[i] += diff * 0.45;
    }
    if (Array.isArray(snap.bedPhases) && sim.bedStates) {
      const bp = snap.bedPhases[i];
      if (bp === null && sim.bedStates[i]) {
        sim.bedStates[i] = null;
      } else if (bp === 'sleeping' && (!sim.bedStates[i] || sim.bedStates[i].phase !== 'sleeping')) {
        sim.bedStates[i] = { phase: 'sleeping', shelter: getPetSleepShelter(parcel, pets[i], i) };
      }
    }
    if (Array.isArray(snap.happyRem)) {
      const rem = Math.max(0, (Number(snap.happyRem[i]) || 0) - elapsedSec);
      if (isWelcome) sim.happyUntil[i] = currentTimeSec + rem;
      else if (rem > 0.5) sim.happyUntil[i] = Math.max(sim.happyUntil[i], currentTimeSec + rem);
    }
    if (Array.isArray(snap.nextPoopRem) && sim.nextPoopAt) {
      const remP = Math.max(10, (Number(snap.nextPoopRem[i]) || 180) - elapsedSec);
      sim.nextPoopAt[i] = currentTimeSec + remP;
    }
    if (Array.isArray(snap.poopAct) && sim.poopAct) {
      const pa = snap.poopAct[i];
      if (pa && pa.elapsed + elapsedSec < (pa.dur || 2.3)) {
        sim.poopAct[i] = {
          elapsed: pa.elapsed + elapsedSec,
          dur: pa.dur || 2.3,
          dropped: !!pa.dropped,
        };
      } else if (isWelcome) sim.poopAct[i] = null;
    }
  }
  return true;
}

/**
 * Re-anchors `petSim.lastTime` when the WebSocket server clock offset arrives on connect.
 */
export function resyncPetSimClock(parcel, newTimeSec) {
  const sim = petSimCache.get(parcel);
  if (!sim || !Number.isFinite(newTimeSec)) return false;
  const delta = newTimeSec - (sim.lastTime || newTimeSec);
  if (Math.abs(delta) < 0.001) return true;
  sim.lastTime = newTimeSec;
  if (Array.isArray(sim.happyUntil)) sim.happyUntil = sim.happyUntil.map((t) => (t > 0 ? t + delta : t));
  if (Array.isArray(sim.nextPoopAt)) sim.nextPoopAt = sim.nextPoopAt.map((t) => t + delta);
  return true;
}

export function addParcelPetPoop(parcel, poop, options = {}) {
  if (!parcel || !poop || !Array.isArray(poop.pos)) return null;
  const store = getPoopStore(parcel, options);
  const created = Number.isFinite(poop.createdWorldHours) ? poop.createdWorldHours : 0;
  const item = {
    id: poop.id || `poop_${parcel.seed || 'farm'}_${Math.round(created * 1000)}_${store.seq++}`,
    pos: [poop.pos[0], poop.pos[1], poop.pos[2] || 0],
    petId: poop.petId || 'pet_0',
    petKind: poop.petKind || 'dog_farm',
    size: poop.size ?? (poop.petKind === 'cat_farm' ? 0.78 : 1.0),
    createdWorldHours: created,
    expiresWorldHours: Number.isFinite(poop.expiresWorldHours)
      ? poop.expiresWorldHours
      : created + POOP_LIFETIME_HOURS,
  };
  store.items.push(item);
  if (store.items.length > 6) store.items.splice(0, store.items.length - 6);
  if (!options.ignoreStorage) saveStoredPoops(parcel.seed, store.items);
  return item;
}

export function clearParcelPetPoops(parcel, options = {}) {
  if (!parcel) return;
  const store = getPoopStore(parcel, options);
  store.items = [];
  if (!options.ignoreStorage) saveStoredPoops(parcel.seed, []);
}

/**
 * Draws a cute storybook swirled pet poop pile (Classic mode) with tiny stink curls!
 */
export function drawPetPoop(ctx, sx, sy, unit, pal, options = {}) {
  const { size = 1.0, timeSec = 0, fade = 1.0 } = options;
  const s = unit * 0.24 * size;
  const ink = pal?.ink || '#1d2b20';
  ctx.save();
  ctx.globalAlpha = Math.max(0.05, Math.min(1, fade));
  ctx.fillStyle = pal?.shadow || 'rgba(18, 28, 20, 0.28)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + s * 0.16, s * 1.15, s * 0.45, 0, 0, Math.PI * 2);
  ctx.fill();

  const tiers = [
    { y: 0, rx: s * 0.92, ry: s * 0.46, col: '#5c381f' },
    { y: -s * 0.42, rx: s * 0.68, ry: s * 0.36, col: '#724626' },
    { y: -s * 0.76, rx: s * 0.42, ry: s * 0.26, col: '#865632' },
  ];
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(0.65, unit * 0.025);
  for (const t of tiers) {
    ctx.fillStyle = t.col;
    ctx.beginPath();
    ctx.ellipse(sx, sy + t.y, t.rx, t.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  // Tiny wavy stink lines drifting gently upward
  ctx.strokeStyle = 'rgba(116, 146, 56, 0.72)';
  ctx.lineWidth = Math.max(0.7, unit * 0.024);
  ctx.lineCap = 'round';
  for (let i = 0; i < 2; i++) {
    const phase = (timeSec * 0.85 + i * 0.5) % 1;
    const ox = sx + (i === 0 ? -s * 0.45 : s * 0.45);
    const oy = sy - s * 1.05 - phase * s * 1.1;
    ctx.globalAlpha = Math.sin(phase * Math.PI) * 0.75 * fade;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.quadraticCurveTo(ox + s * 0.25, oy - s * 0.3, ox - s * 0.12, oy - s * 0.6);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Stateful parcel-level pet evaluator — supports pausing & facing a farmer when being petted,
 * happy tail-wag / purr glow for ~32s afterwards, tucking pets cozily inside the Farmhouse Cottage
 * or Timber Barn to sleep at night, and occasional dog/cat poop stops (6-hour persistence)!
 */
export function evaluateParcelPets(parcel, timeSec = 0, options = {}) {
  const pets = parcel?.fauna?.pets || [];
  if (pets.length === 0) return [];

  const worldHours = Number.isFinite(options.worldHours) ? options.worldHours : timeSec / 360;
  // Always keep active poops pruned to their 6-hour in-game lifetime (even at night!)
  const activePoops = getParcelPetPoops(parcel, worldHours, options);
  const nightSleep = Boolean(options.nightSleep);

  let sim = petSimCache.get(parcel);
  // Tolerate tab switches / background pauses up to 1 hour (3600s) WITHOUT resetting sim or teleporting pets!
  const isFreshOrJump =
    !sim ||
    sim.localTimes.length !== pets.length ||
    timeSec < sim.lastTime - 0.05 ||
    timeSec - sim.lastTime > 3600.0;

  if (isFreshOrJump) {
    sim = {
      lastTime: timeSec,
      localTimes: pets.map(() => timeSec),
      happyUntil: pets.map(() => -1),
      nextPoopAt: pets.map((p, idx) => timeSec + 180 + (((p.phase || 0.3) * 180 + idx * 73) % 180)),
      poopAct: pets.map(() => null),
      lastPos: pets.map((p) => (p.position ? [p.position[0], p.position[1], 0] : null)),
      bedStates: pets.map((pet, idx) =>
        nightSleep ? { phase: 'sleeping', shelter: getPetSleepShelter(parcel, pet, idx) } : null
      ),
    };
    petSimCache.set(parcel, sim);
  }
  if (!sim.nextPoopAt) {
    sim.nextPoopAt = pets.map((p, idx) => timeSec + 180 + (((p.phase || 0.3) * 180 + idx * 73) % 180));
    sim.poopAct = pets.map(() => null);
  }
  if (!sim.bedStates) {
    sim.bedStates = pets.map((pet, idx) =>
      nightSleep ? { phase: 'sleeping', shelter: getPetSleepShelter(parcel, pet, idx) } : null
    );
  }
  if (!sim.lastPos) {
    sim.lastPos = pets.map((p) => (p.position ? [p.position[0], p.position[1], 0] : null));
  }
  const dt = Math.max(0, Math.min(0.12, timeSec - sim.lastTime));
  sim.lastTime = timeSec;

  const cuddles = options.activePetCuddles || null;
  const cuddleByPetId = new Map();
  if (cuddles instanceof Map) {
    for (const [k, v] of cuddles.entries()) cuddleByPetId.set(k, v);
  } else if (Array.isArray(cuddles)) {
    for (const c of cuddles) {
      if (c?.petId) cuddleByPetId.set(c.petId, c);
    }
  }

  return pets.map((pet, idx) => {
    const shelter = getPetSleepShelter(parcel, pet, idx);
    let bs = sim.bedStates[idx];

    // Smooth dusk bedtime walk-home (trots to Farmhouse Cottage or Timber Barn doorway, fades inside, curls up asleep!)
    if (nightSleep) {
      sim.poopAct[idx] = null;
      if (!bs) {
        const startPt = sim.lastPos[idx] || evaluatePetState(pet, sim.localTimes[idx]).pos;
        const route = buildPetBedRoute(parcel, startPt, shelter.doorPt);
        const totalDist = measureRouteDist(route);
        bs =
          totalDist < 0.4
            ? { phase: 'entering', shelter, fadeT: 0, route, totalDist, dist: totalDist }
            : { phase: 'to_bed', shelter, fadeT: 0, route, totalDist, dist: 0 };
        sim.bedStates[idx] = bs;
      } else if (bs.phase === 'exiting' || bs.phase === 'from_bed') {
        // Dusk returned mid-morning-exit: smoothly turn back toward the shelter door
        const curPt =
          bs.phase === 'from_bed' && bs.route
            ? samplePetBedRoute(bs.route, bs.dist).pos
            : shelter.doorPt;
        const route = buildPetBedRoute(parcel, curPt, shelter.doorPt);
        const totalDist = measureRouteDist(route);
        bs = { phase: 'to_bed', shelter, fadeT: 0, route, totalDist, dist: 0 };
        sim.bedStates[idx] = bs;
      }

      if (bs.phase === 'to_bed') {
        bs.dist = Math.min(bs.totalDist, bs.dist + 2.15 * dt);
        const samp = samplePetBedRoute(bs.route, bs.dist);
        sim.lastPos[idx] = samp.pos;
        if (bs.dist >= bs.totalDist - 0.02) {
          bs.phase = 'entering';
          bs.fadeT = 0;
        }
        return {
          ...samp,
          walkCycle: timeSec * 7.2 + idx * 1.9,
          strideAmp: 0.92,
          state: 'walking',
          goingToBed: true,
          sleepShelter: shelter.kind,
          visible: true,
          opacity: 1,
          happyGlow: 0,
          petId: pet.id,
        };
      }
      if (bs.phase === 'entering') {
        bs.fadeT += dt;
        const op = Math.max(0, 1 - bs.fadeT / 0.65);
        sim.lastPos[idx] = shelter.doorPt;
        if (bs.fadeT >= 0.65) {
          bs.phase = 'sleeping';
        }
        return {
          pos: [shelter.doorPt[0], shelter.doorPt[1], 0],
          facing: pet.facing || 1,
          view: 'side',
          headingRad: null,
          walkCycle: timeSec * 4.2,
          strideAmp: 0.4,
          state: 'walking',
          goingToBed: true,
          sleepShelter: shelter.kind,
          visible: op > 0.02,
          opacity: op,
          isBridge: false,
          happyGlow: 0,
          petId: pet.id,
        };
      }
      // Cozily asleep inside the Farmhouse Cottage or Timber Barn!
      return {
        pos: [shelter.pos[0], shelter.pos[1], 0],
        facing: pet.facing || 1,
        view: 'side',
        headingRad: null,
        walkCycle: 0,
        strideAmp: 0,
        state: 'sleeping',
        indoors: true,
        sleepShelter: shelter.kind,
        visible: false,
        opacity: 0,
        isBridge: false,
        happyGlow: 0,
        petId: pet.id,
      };
    }

    // Smooth dawn wake-up walk-out from the Cottage / Barn doorway back to daytime roaming!
    if (bs) {
      const daytimeTarget = evaluatePetState(pet, sim.localTimes[idx]).pos;
      if (bs.phase === 'sleeping' || bs.phase === 'entering') {
        const route = buildPetBedRoute(parcel, shelter.doorPt, daytimeTarget);
        bs = { phase: 'exiting', shelter, fadeT: 0, route, totalDist: measureRouteDist(route), dist: 0 };
        sim.bedStates[idx] = bs;
      } else if (bs.phase === 'to_bed') {
        const curPt = bs.route ? samplePetBedRoute(bs.route, bs.dist).pos : shelter.doorPt;
        const route = buildPetBedRoute(parcel, curPt, daytimeTarget);
        bs = { phase: 'from_bed', shelter, fadeT: 0, route, totalDist: measureRouteDist(route), dist: 0 };
        sim.bedStates[idx] = bs;
      }

      if (bs.phase === 'exiting') {
        bs.fadeT += dt;
        const op = Math.min(1, bs.fadeT / 0.65);
        sim.lastPos[idx] = shelter.doorPt;
        if (bs.fadeT >= 0.65) {
          bs.phase = 'from_bed';
          bs.dist = 0;
        }
        return {
          pos: [shelter.doorPt[0], shelter.doorPt[1], 0],
          facing: pet.facing || 1,
          view: 'side',
          headingRad: null,
          walkCycle: timeSec * 4.5,
          strideAmp: 0.45,
          state: 'walking',
          visible: true,
          opacity: Math.max(0.05, op),
          isBridge: false,
          happyGlow: 0,
          petId: pet.id,
        };
      }
      if (bs.phase === 'from_bed') {
        bs.dist = Math.min(bs.totalDist, bs.dist + 1.65 * dt);
        const samp = samplePetBedRoute(bs.route, bs.dist);
        sim.lastPos[idx] = samp.pos;
        if (bs.dist >= bs.totalDist - 0.05) {
          sim.bedStates[idx] = null;
        }
        return {
          ...samp,
          walkCycle: timeSec * 7.0 + idx * 1.9,
          strideAmp: 0.92,
          state: 'walking',
          visible: true,
          opacity: 1,
          happyGlow: 0,
          petId: pet.id,
        };
      }
    }

    const cuddle = cuddleByPetId.get(pet.id) || null;
    let act = sim.poopAct[idx];
    if (cuddle) {
      // Cuddles immediately interrupt / defer squatting
      sim.poopAct[idx] = null;
      act = null;
      sim.happyUntil[idx] = Math.max(sim.happyUntil[idx], timeSec + 32);
    } else if (!act) {
      sim.localTimes[idx] += dt;
    }

    const st = evaluatePetState(pet, sim.localTimes[idx]);
    sim.lastPos[idx] = st.pos;
    const happyRem = Math.max(0, sim.happyUntil[idx] - timeSec);
    const happyGlow = cuddle ? 1.0 : Math.min(1, happyRem / 26);

    if (cuddle) {
      let facing = st.facing;
      let view = st.view;
      let headingRad = null;
      if (cuddle.farmerPos) {
        const dx = cuddle.farmerPos[0] - st.pos[0];
        const dy = cuddle.farmerPos[1] - st.pos[1];
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const screenDx = 0.866 * ux - 0.5 * uy;
        const screenToward = 0.5 * ux + 0.866 * uy;
        facing = screenDx >= -0.02 ? 1 : -1;
        view = screenToward > 0.62 ? 'front' : screenToward < -0.62 ? 'back' : 'side';
        headingRad = Math.atan2(screenToward, screenDx);
      }
      return {
        ...st,
        facing,
        view,
        headingRad,
        strideAmp: 0,
        walkCycle: 0,
        state: 'being_petted',
        pettedBy: cuddle.farmerName || 'Farmer',
        petProgress: cuddle.progress ?? 0.5,
        happyGlow: 1.0,
        petId: pet.id,
      };
    }

    // Trigger a rare cute dog/cat poop pause on open dry ground (never on a bridge!)
    if (
      !act &&
      !st.isBridge &&
      (options.forcePoop || (!options.isFollower && timeSec >= sim.nextPoopAt[idx] && activePoops.length < 3))
    ) {
      const tooClose = activePoops.some(
        (p) => Math.hypot(p.pos[0] - st.pos[0], p.pos[1] - st.pos[1]) < 2.6
      );
      if (!tooClose || options.forcePoop) {
        act = { elapsed: 0, dur: 2.3, dropped: false };
        sim.poopAct[idx] = act;
      } else {
        sim.nextPoopAt[idx] = timeSec + 30;
      }
    }

    if (act) {
      act.elapsed += dt;
      if (!act.dropped && (act.elapsed >= 1.45 || options.forcePoop)) {
        act.dropped = true;
        // Drop the fresh pile right behind the dog or cat's tail!
        const backOffset = pet.assetId === 'cat_farm' ? 0.22 : 0.28;
        const fx = st.facing >= 0 ? -1 : 1;
        const poopPos = [st.pos[0] + fx * backOffset * 0.85, st.pos[1] + backOffset * 0.35, 0];
        addParcelPetPoop(
          parcel,
          {
            pos: poopPos,
            petId: pet.id,
            petKind: pet.assetId,
            size: pet.assetId === 'cat_farm' ? 0.78 : 1.0,
            createdWorldHours: worldHours,
            expiresWorldHours: worldHours + POOP_LIFETIME_HOURS,
          },
          options
        );
      }
      if (act.elapsed >= act.dur) {
        sim.poopAct[idx] = null;
        sim.nextPoopAt[idx] = timeSec + 360 + (((pet.phase || 0.4) * 240 + idx * 89) % 240);
      } else {
        return {
          ...st,
          strideAmp: 0,
          walkCycle: 0,
          state: 'pooping',
          poopProgress: Math.min(1, act.elapsed / act.dur),
          happyGlow,
          petId: pet.id,
        };
      }
    }

    return {
      ...st,
      happyGlow,
      petId: pet.id,
    };
  });
}

/**
 * Draws an adorable wandering Farm Dog (`dog_farm`) in our cohesive storybook ink style!
 * 3 breeds: 0 = Golden Farm Retriever, 1 = Border Collie, 2 = Spotted Barn Hound.
 */
export function drawDog(ctx, sx, sy, unit, pal, options = {}) {
  const {
    facing = 1,
    view = 'side', // 'front' | 'side' | 'back'
    variant = 0, // 0 = Golden Retriever, 1 = Border Collie, 2 = Spotted Barn Hound
    walkCycle = 0,
    strideAmp = 1,
    state = 'walking', // 'walking' | 'sniffing' | 'sitting'
    timeSec = 0,
    phase = 0,
    night = false,
  } = options;

  const s = unit * 0.48;
  const ink = pal.ink;
  const lw = Math.max(0.9, Math.min(3.2, s * 0.072));
  const tint = night ? 0.38 : 0;

  const walking = state === 'walking';
  const sniffing = state === 'sniffing';
  const sitting = state === 'sitting';
  const amp = walking ? Math.max(0, Math.min(1, strideAmp)) : 0;
  const stride = walking ? Math.sin(walkCycle) * amp : 0;
  const trotBob = walking ? Math.abs(Math.cos(walkCycle)) * s * 0.11 * amp : 0;
  const wagSpeed = walking ? 11.0 : sitting ? 8.5 : 6.5;
  const wag = Math.sin(timeSec * wagSpeed + phase * 9) * (walking ? 0.36 : 0.48);

  const breed = Math.abs(variant) % 3;
  const coat =
    breed === 1 ? '#2e343b' : breed === 2 ? '#c9884c' : '#e0a958';
  const coatDark =
    breed === 1 ? '#1e2228' : breed === 2 ? '#8f5228' : '#ba7f36';
  const belly =
    breed === 1 ? '#f5f2ea' : breed === 2 ? '#f7ead6' : '#f7dca4';
  const earCol =
    breed === 1 ? '#22272e' : breed === 2 ? '#6e3d20' : '#b87a32';
  const collar =
    breed === 0 ? '#cf3f36' : breed === 1 ? '#387d7a' : '#d68f2c';

  const coatC = mixHex(coat, '#334860', tint);
  const coatDarkC = mixHex(coatDark, '#27384d', tint);
  const bellyC = mixHex(belly, '#485d74', tint);
  const earC = mixHex(earCol, '#263649', tint);
  const collarC = mixHex(collar, '#3b4a5e', tint);
  const legColFront = mixHex(breed === 1 ? '#f5f2ea' : coat, '#31455c', tint);
  const legColBack = mixHex(breed === 1 ? '#e8e4da' : coatDark, '#293a4f', tint);

  ctx.save();
  ctx.translate(sx, sy);

  // Soft ground shadow
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  const shRx = view === 'side' ? (sitting ? 0.68 : 0.88) : 0.60;
  ctx.ellipse(0, s * 0.06, Math.max(0.5, s * shRx), Math.max(0.5, s * 0.30), 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // ---- FRONT VIEW (trotting / sitting facing camera!) ----
  if (view === 'front') {
    const lean = facing * 0.04;
    ctx.save();
    ctx.scale(1, 1);

    // Cheerful wagging tail peeking behind the rump
    ctx.save();
    ctx.translate(-facing * s * 0.16, -s * 0.62 - trotBob);
    ctx.rotate(wag * 0.9 - facing * 0.25);
    ctx.strokeStyle = ink;
    ctx.lineWidth = s * 0.13 + lw * 1.65;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-facing * s * 0.12, -s * 0.30, -facing * s * 0.04, -s * 0.50);
    ctx.stroke();
    ctx.strokeStyle = mixHex(breed === 1 ? '#f5f2ea' : coat, '#364a60', tint);
    ctx.lineWidth = Math.max(1.0, s * 0.13);
    ctx.stroke();
    ctx.restore();

    // Hind paws peeking gently behind hips
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    if (sitting) {
      for (const hx of [-s * 0.30, s * 0.30]) {
        ctx.fillStyle = coatDarkC;
        ctx.beginPath();
        ctx.ellipse(hx, -s * 0.20, Math.max(0.5, s * 0.17), Math.max(0.5, s * 0.18), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else {
      for (const [hx, step] of [[-s * 0.26, stride], [s * 0.26, -stride]]) {
        const lift = Math.max(0, step) * s * 0.12;
        ctx.fillStyle = legColBack;
        ctx.beginPath();
        ctx.roundRect(hx - s * 0.09, -s * 0.34 - lift, s * 0.18, s * 0.34, s * 0.07);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Plump front-facing chest & body
    ctx.save();
    ctx.translate(0, -trotBob);
    ctx.rotate(lean);
    ctx.fillStyle = coatC;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.ellipse(0, sitting ? -s * 0.44 : -s * 0.50, Math.max(0.5, s * 0.40), Math.max(0.5, s * 0.38), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Warm chest ruff / cream belly
    ctx.fillStyle = bellyC;
    ctx.beginPath();
    ctx.ellipse(0, -s * 0.46, Math.max(0.5, s * 0.23), Math.max(0.5, s * 0.24), 0, 0, Math.PI * 2);
    ctx.fill();

    // Alternating front paws stepping forward cleanly in depth
    for (const [fx, step] of [[-s * 0.16, -stride], [s * 0.16, stride]]) {
      const lift = walking ? Math.max(0, step) * s * 0.14 : 0;
      const forwardY = walking ? step * s * 0.07 : 0;
      ctx.fillStyle = legColFront;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.roundRect(fx - s * 0.085, -s * 0.36 - lift + forwardY, s * 0.17, s * 0.38, s * 0.07);
      ctx.fill();
      ctx.stroke();
    }

    // Cozy farm bandana at chest
    ctx.fillStyle = collarC;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    ctx.moveTo(-s * 0.24, -s * 0.64);
    ctx.quadraticCurveTo(0, -s * 0.58, s * 0.24, -s * 0.64);
    ctx.lineTo(0, -s * 0.38);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Adorable front-facing head + symmetrical ears
    const hy = sniffing ? -s * 0.56 + Math.sin(timeSec * 8 + phase) * s * 0.03 : sitting ? -s * 0.90 : -s * 0.84;
    ctx.save();
    ctx.translate(0, hy);

    // Symmetrical floppy / perky ears behind/framing head
    ctx.fillStyle = earC;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.92;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      if (breed === 1) {
        ctx.moveTo(side * s * 0.14, -s * 0.22);
        ctx.lineTo(side * s * 0.36, -s * 0.44);
        ctx.lineTo(side * s * 0.30, -s * 0.12);
        ctx.closePath();
      } else {
        ctx.ellipse(side * s * 0.33, s * 0.06, Math.max(0.5, s * 0.13), Math.max(0.5, s * 0.25), side * -0.18, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();
    }

    // Round head
    ctx.fillStyle = coatC;
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(0.5, s * 0.35), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cute centered snout/muzzle
    ctx.fillStyle = bellyC;
    ctx.beginPath();
    ctx.ellipse(0, s * 0.11, Math.max(0.5, s * 0.20), Math.max(0.5, s * 0.14), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Happy rosy tongue
    if (!sniffing) {
      ctx.fillStyle = mixHex('#f07d8b', '#5d4658', tint);
      ctx.beginPath();
      ctx.ellipse(0, s * 0.23, Math.max(0.5, s * 0.065), Math.max(0.5, s * 0.09), 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Shiny button nose
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.ellipse(0, s * 0.06, Math.max(0.85, s * 0.09), Math.max(0.65, s * 0.065), 0, 0, Math.PI * 2);
    ctx.fill();

    // Two bright dark eyes + white highlight glints
    for (const ex of [-s * 0.13, s * 0.13]) {
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.arc(ex, -s * 0.07, Math.max(0.75, s * 0.068), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ex + s * 0.02, -s * 0.09, Math.max(0.32, s * 0.024), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
    ctx.restore();
    ctx.restore();
    ctx.restore();
    return;
  }

  // ---- BACK VIEW (trotting / sitting facing away from camera!) ----
  if (view === 'back') {
    ctx.save();
    // Alternating front paws peeking subtly ahead
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    if (!sitting) {
      for (const [fx, step] of [[-s * 0.22, stride], [s * 0.22, -stride]]) {
        const lift = Math.max(0, step) * s * 0.12;
        ctx.fillStyle = legColBack;
        ctx.beginPath();
        ctx.roundRect(fx - s * 0.08, -s * 0.34 - lift, s * 0.16, s * 0.34, s * 0.07);
        ctx.fill();
        ctx.stroke();
      }
    }

    ctx.save();
    ctx.translate(0, -trotBob);

    // Head + symmetrical ears visible above shoulders
    const hy = sitting ? -s * 0.88 : -s * 0.80;
    ctx.fillStyle = earC;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw * 0.92;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      if (breed === 1) {
        ctx.moveTo(side * s * 0.12, hy - s * 0.20);
        ctx.lineTo(side * s * 0.34, hy - s * 0.42);
        ctx.lineTo(side * s * 0.28, hy - s * 0.10);
        ctx.closePath();
      } else {
        ctx.ellipse(side * s * 0.32, hy + s * 0.06, Math.max(0.5, s * 0.13), Math.max(0.5, s * 0.24), side * -0.18, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = coatC;
    ctx.beginPath();
    ctx.arc(0, hy, Math.max(0.5, s * 0.33), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Collar band at nape
    ctx.strokeStyle = collarC;
    ctx.lineWidth = Math.max(1.5, s * 0.12);
    ctx.beginPath();
    ctx.arc(0, hy + s * 0.16, s * 0.24, Math.PI * 0.15, Math.PI * 0.85);
    ctx.stroke();

    // Plump hindquarters
    ctx.fillStyle = coatC;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.ellipse(0, sitting ? -s * 0.42 : -s * 0.48, Math.max(0.5, s * 0.42), Math.max(0.5, s * 0.36), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Hound saddle or Collie white collar ruff
    if (breed === 2) {
      ctx.fillStyle = mixHex('#5c341d', '#243448', tint);
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.56, Math.max(0.5, s * 0.28), Math.max(0.5, s * 0.16), 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Hind legs stepping away smoothly
    for (const [hx, step] of [[-s * 0.18, -stride], [s * 0.18, stride]]) {
      const lift = walking ? Math.max(0, step) * s * 0.14 : 0;
      const depthY = walking ? step * s * 0.06 : 0;
      ctx.fillStyle = legColFront;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw;
      ctx.beginPath();
      if (sitting) {
        ctx.ellipse(hx * 1.15, -s * 0.18, Math.max(0.5, s * 0.16), Math.max(0.5, s * 0.16), 0, 0, Math.PI * 2);
      } else {
        ctx.roundRect(hx - s * 0.09, -s * 0.34 - lift + depthY, s * 0.18, s * 0.36, s * 0.07);
      }
      ctx.fill();
      ctx.stroke();
    }

    // Centered fluffy wagging tail!
    ctx.save();
    ctx.translate(0, sitting ? -s * 0.28 : -s * 0.50);
    ctx.rotate(wag * 1.15);
    ctx.strokeStyle = ink;
    ctx.lineWidth = s * 0.15 + lw * 1.65;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(s * 0.06, -s * 0.24, 0, -s * 0.48);
    ctx.stroke();
    ctx.strokeStyle = mixHex(breed === 1 ? '#f5f2ea' : coat, '#364a60', tint);
    ctx.lineWidth = Math.max(1.15, s * 0.15);
    ctx.stroke();
    ctx.restore();

    ctx.restore();
    ctx.restore();
    ctx.restore();
    return;
  }

  // ---- SIDE / 3/4 PROFILE VIEW ----
  ctx.scale(facing, 1);

  // ---- Animated wagging tail (drawn behind rump) ----
  ctx.save();
  ctx.translate(sitting ? -s * 0.44 : -s * 0.62, sitting ? -s * 0.28 : -s * 0.56 - trotBob);
  ctx.rotate(-0.65 + wag);
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(2.0, s * 0.24);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-s * 0.24, -s * 0.28, -s * 0.12, -s * 0.52);
  ctx.stroke();
  ctx.strokeStyle = mixHex(breed === 1 ? '#f5f2ea' : coat, '#364a60', tint);
  ctx.lineWidth = Math.max(1.1, s * 0.13);
  ctx.stroke();
  ctx.restore();

  // ---- Back legs ----
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  if (sitting) {
    // Tucked haunch when happily sitting
    ctx.fillStyle = coatDarkC;
    ctx.beginPath();
    ctx.ellipse(-s * 0.26, -s * 0.24, Math.max(0.5, s * 0.28), Math.max(0.5, s * 0.20), -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    for (const [lx, swing] of [[-s * 0.46, -stride], [s * 0.26, stride]]) {
      ctx.save();
      ctx.translate(lx, -s * 0.36 - trotBob * 0.4);
      ctx.rotate(swing * 0.42);
      ctx.fillStyle = legColBack;
      ctx.beginPath();
      ctx.roundRect(-s * 0.09, 0, s * 0.18, s * 0.38, s * 0.07);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // ---- Plump storybook torso ----
  ctx.save();
  ctx.translate(0, -trotBob);
  const bodyAngle = sitting ? -0.45 : sniffing ? 0.16 : 0;
  ctx.fillStyle = coatC;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.ellipse(
    sitting ? -s * 0.06 : -s * 0.05,
    sitting ? -s * 0.46 : -s * 0.50,
    Math.max(0.5, s * (sitting ? 0.50 : 0.68)),
    Math.max(0.5, s * 0.34),
    bodyAngle,
    0,
    Math.PI * 2
  );
  ctx.fill();
  ctx.stroke();

  // Breed markings: Collie white chest ruff / Hound saddle patch / Retriever warm belly highlight
  if (breed === 1) {
    ctx.fillStyle = mixHex(belly, '#4c6178', tint);
    ctx.beginPath();
    ctx.ellipse(s * 0.30, sitting ? -s * 0.62 : -s * 0.48, Math.max(0.5, s * 0.24), Math.max(0.5, s * 0.24), 0.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (breed === 2) {
    ctx.fillStyle = mixHex('#5c341d', '#243448', tint);
    ctx.beginPath();
    ctx.ellipse(-s * 0.14, sitting ? -s * 0.50 : -s * 0.62, Math.max(0.5, s * 0.28), Math.max(0.5, s * 0.16), bodyAngle, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = bellyC;
    ctx.beginPath();
    ctx.ellipse(s * 0.08, sitting ? -s * 0.44 : -s * 0.38, Math.max(0.5, s * 0.38), Math.max(0.5, s * 0.15), bodyAngle, 0, Math.PI * 2);
    ctx.fill();
  }

  // ---- Front legs ----
  if (sitting) {
    for (const lx of [s * 0.14, s * 0.30]) {
      ctx.fillStyle = legColFront;
      ctx.beginPath();
      ctx.roundRect(lx - s * 0.08, -s * 0.42, s * 0.16, s * 0.44, s * 0.07);
      ctx.fill();
      ctx.stroke();
    }
  } else {
    for (const [lx, swing] of [[-s * 0.34, stride], [s * 0.38, -stride]]) {
      ctx.save();
      ctx.translate(lx, -s * 0.36);
      ctx.rotate(swing * 0.48);
      ctx.fillStyle = legColFront;
      ctx.beginPath();
      ctx.roundRect(-s * 0.09, 0, s * 0.18, s * 0.40, s * 0.07);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // ---- Cozy bandana / farm collar ----
  const neckX = sitting ? s * 0.24 : s * 0.44;
  const neckY = sitting ? -s * 0.72 : sniffing ? -s * 0.50 : -s * 0.64;
  ctx.fillStyle = collarC;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw * 0.85;
  ctx.beginPath();
  ctx.moveTo(neckX - s * 0.16, neckY + s * 0.02);
  ctx.lineTo(neckX + s * 0.16, neckY + s * 0.06);
  ctx.lineTo(neckX + s * 0.06, neckY + s * 0.26);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // ---- Expressive head, muzzle, floppy ears & happy panting tongue! ----
  const headX = sitting ? s * 0.30 : sniffing ? s * 0.68 : s * 0.56;
  const headY = sitting ? -s * 0.94 : sniffing ? -s * 0.44 + Math.sin(timeSec * 8 + phase) * s * 0.04 : -s * 0.82;
  const headRot = sniffing ? 0.52 : Math.sin(timeSec * 2.4 + phase) * 0.05;

  ctx.save();
  ctx.translate(headX, headY);
  ctx.rotate(headRot);

  // Round head
  ctx.fillStyle = coatC;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(0.5, s * 0.34), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Snout / muzzle
  ctx.fillStyle = mixHex(breed === 1 ? '#f5f2ea' : belly, '#465b70', tint);
  ctx.beginPath();
  ctx.ellipse(s * 0.28, s * 0.08, Math.max(0.5, s * 0.22), Math.max(0.5, s * 0.15), 0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Happy rosy panting tongue when sitting or trotting!
  if (!sniffing) {
    ctx.fillStyle = mixHex('#f07d8b', '#5d4658', tint);
    ctx.beginPath();
    ctx.ellipse(s * 0.32, s * 0.22, Math.max(0.5, s * 0.075), Math.max(0.5, s * 0.10), 0.15, 0, Math.PI * 2);
    ctx.fill();
  }

  // Shiny button nose
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(s * 0.46, s * 0.03, Math.max(0.8, s * 0.085), 0, Math.PI * 2);
  ctx.fill();

  // Bright dark eye + highlight glint
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(s * 0.12, -s * 0.07, Math.max(0.75, s * 0.075), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(s * 0.14, -s * 0.09, Math.max(0.35, s * 0.028), 0, Math.PI * 2);
  ctx.fill();

  // Floppy / perky ears
  ctx.fillStyle = earC;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw * 0.9;
  ctx.beginPath();
  if (breed === 1) {
    // Perky folded Border Collie ear
    ctx.moveTo(-s * 0.12, -s * 0.22);
    ctx.lineTo(-s * 0.28, -s * 0.50);
    ctx.lineTo(s * 0.02, -s * 0.34);
    ctx.closePath();
  } else {
    // Soft floppy Retriever / Hound ear
    ctx.ellipse(-s * 0.14, s * 0.04, Math.max(0.5, s * 0.14), Math.max(0.5, s * 0.26), 0.22, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.stroke();

  ctx.restore();
  ctx.restore();
  ctx.restore();
}

/**
 * Draws a sleek, charming wandering Barn & Meadow Cat (`cat_farm`)!
 * 3 coats: 0 = Ginger Tabby, 1 = Tuxedo Barn Cat, 2 = Calico Meadow Cat.
 */
export function drawCat(ctx, sx, sy, unit, pal, options = {}) {
  const {
    facing = 1,
    view = 'side', // 'front' | 'side' | 'back'
    variant = 0, // 0 = Ginger Tabby, 1 = Tuxedo, 2 = Calico
    walkCycle = 0,
    strideAmp = 1,
    state = 'walking', // 'walking' | 'sitting' | 'napping'
    timeSec = 0,
    phase = 0,
    night = false,
  } = options;

  const s = unit * 0.40;
  const ink = pal.ink;
  const lw = Math.max(0.85, Math.min(3.0, s * 0.075));
  const tint = night ? 0.36 : 0;

  const walking = state === 'walking';
  const napping = state === 'napping';
  const sitting = state === 'sitting';
  const amp = walking ? Math.max(0, Math.min(1, strideAmp)) : 0;
  const stride = walking ? Math.sin(walkCycle) * amp : 0;
  const bob = walking ? Math.abs(Math.cos(walkCycle)) * s * 0.065 * amp : 0;
  const tailSway = Math.sin(timeSec * (walking ? 3.8 : 2.1) + phase * 7) * 0.24;

  const coatIdx = Math.abs(variant) % 3;
  const bodyCol =
    coatIdx === 1 ? '#292e36' : coatIdx === 2 ? '#faf3e6' : '#e68c3e';
  const stripeCol =
    coatIdx === 1 ? '#1a1e24' : coatIdx === 2 ? '#d97630' : '#b85a1c';
  const bibCol =
    coatIdx === 1 ? '#f7f4ec' : coatIdx === 2 ? '#3d2d24' : '#fbe6c2';

  const bodyC = mixHex(bodyCol, '#334860', tint);
  const stripeC = mixHex(stripeCol, '#3b4a5e', tint);
  const bibC = mixHex(bibCol, '#4c6178', tint);
  const pawCol = mixHex(coatIdx === 1 ? '#f7f4ec' : coatIdx === 0 ? '#fbe6c2' : bodyCol, '#3a4e64', tint);
  const tailC = mixHex(coatIdx === 2 ? '#d97630' : bodyCol, '#364a60', tint);

  ctx.save();
  ctx.translate(sx, sy);

  // Soft ground shadow
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  const shRx = view === 'side' ? (sitting ? 0.62 : 0.80) : 0.54;
  ctx.ellipse(0, s * 0.05, Math.max(0.5, s * shRx), Math.max(0.5, s * 0.26), 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // ---- FRONT VIEW (prowling / sitting facing camera!) ----
  if (!napping && view === 'front') {
    ctx.save();

    // Graceful curved S-tail peeking up behind rump
    ctx.save();
    ctx.translate(-facing * s * 0.14, -s * 0.52 - bob);
    ctx.rotate(tailSway);
    ctx.strokeStyle = ink;
    ctx.lineWidth = s * 0.12 + lw * 1.65;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-facing * s * 0.26, -s * 0.22, -facing * s * 0.30, -s * 0.64, -facing * s * 0.06, -s * 0.78);
    ctx.stroke();
    ctx.strokeStyle = tailC;
    ctx.lineWidth = Math.max(1.0, s * 0.12);
    ctx.stroke();
    ctx.restore();

    // Back paws tucked gently behind
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    if (!sitting) {
      for (const [hx, step] of [[-s * 0.22, stride], [s * 0.22, -stride]]) {
        const lift = Math.max(0, step) * s * 0.10;
        ctx.fillStyle = pawCol;
        ctx.beginPath();
        ctx.roundRect(hx - s * 0.07, -s * 0.28 - lift, s * 0.14, s * 0.30, s * 0.06);
        ctx.fill();
        ctx.stroke();
      }
    }

    ctx.save();
    ctx.translate(0, -bob);

    // Sleek chest & body
    ctx.fillStyle = bodyC;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.ellipse(0, sitting ? -s * 0.38 : -s * 0.42, Math.max(0.5, s * 0.34), Math.max(0.5, s * (sitting ? 0.36 : 0.31)), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Coat bib / markings
    if (coatIdx === 1) {
      ctx.fillStyle = bibC;
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.40, Math.max(0.5, s * 0.16), Math.max(0.5, s * 0.20), 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (coatIdx === 2) {
      ctx.fillStyle = stripeC;
      ctx.beginPath();
      ctx.ellipse(-s * 0.14, -s * 0.44, Math.max(0.5, s * 0.13), Math.max(0.5, s * 0.12), -0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = mixHex('#3d2d24', '#243448', tint);
      ctx.beginPath();
      ctx.ellipse(s * 0.14, -s * 0.36, Math.max(0.5, s * 0.11), Math.max(0.5, s * 0.11), 0.2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = bibC;
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.38, Math.max(0.5, s * 0.14), Math.max(0.5, s * 0.16), 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Dainty alternating front paws stepping cleanly forward
    for (const [fx, step] of [[-s * 0.12, -stride], [s * 0.12, stride]]) {
      const lift = walking ? Math.max(0, step) * s * 0.12 : 0;
      const depthY = walking ? step * s * 0.06 : 0;
      ctx.fillStyle = pawCol;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.roundRect(fx - s * 0.065, -s * 0.32 - lift + depthY, s * 0.13, s * 0.34, s * 0.06);
      ctx.fill();
      ctx.stroke();
    }

    // Symmetrical front feline head, pointed ears & whiskers
    const hy = sitting ? -s * 0.78 : -s * 0.70;
    ctx.fillStyle = bodyC;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * s * 0.07, hy - s * 0.18);
      ctx.lineTo(side * s * 0.24, hy - s * 0.45);
      ctx.lineTo(side * s * 0.24, hy - s * 0.10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, hy, Math.max(0.5, s * 0.29), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Forehead tabby M-stripes
    if (coatIdx === 0) {
      ctx.strokeStyle = stripeC;
      ctx.lineWidth = Math.max(0.7, lw * 0.55);
      for (const mx of [-s * 0.065, 0, s * 0.065]) {
        ctx.beginPath();
        ctx.moveTo(mx, hy - s * 0.22);
        ctx.lineTo(mx, hy - s * 0.13);
        ctx.stroke();
      }
    }

    // Bright emerald/amber cat eyes
    for (const ex of [-s * 0.11, s * 0.11]) {
      ctx.fillStyle = coatIdx === 1 ? '#5ad47b' : '#e0a22d';
      ctx.beginPath();
      ctx.arc(ex, hy - s * 0.02, Math.max(0.8, s * 0.068), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.arc(ex, hy - s * 0.02, Math.max(0.42, s * 0.034), 0, Math.PI * 2);
      ctx.fill();
    }

    // Tiny pink nose
    ctx.fillStyle = '#f299a8';
    ctx.beginPath();
    ctx.arc(0, hy + s * 0.06, Math.max(0.55, s * 0.048), 0, Math.PI * 2);
    ctx.fill();

    // Crisp symmetrical whiskers
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.55, lw * 0.52);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * s * 0.18, hy + s * 0.04);
      ctx.lineTo(side * s * 0.40, hy + s * 0.01);
      ctx.moveTo(side * s * 0.18, hy + s * 0.09);
      ctx.lineTo(side * s * 0.39, hy + s * 0.12);
      ctx.stroke();
    }

    ctx.restore();
    ctx.restore();
    ctx.restore();
    return;
  }

  // ---- BACK VIEW (prowling / sitting facing away from camera!) ----
  if (!napping && view === 'back') {
    ctx.save();
    // Front paws peeking ahead
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    if (!sitting) {
      for (const [fx, step] of [[-s * 0.18, stride], [s * 0.18, -stride]]) {
        const lift = Math.max(0, step) * s * 0.10;
        ctx.fillStyle = pawCol;
        ctx.beginPath();
        ctx.roundRect(fx - s * 0.065, -s * 0.28 - lift, s * 0.13, s * 0.30, s * 0.06);
        ctx.fill();
        ctx.stroke();
      }
    }

    ctx.save();
    ctx.translate(0, -bob);

    // Back of head + perky pointed ears
    const hy = sitting ? -s * 0.76 : -s * 0.68;
    ctx.fillStyle = bodyC;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * s * 0.07, hy - s * 0.16);
      ctx.lineTo(side * s * 0.24, hy - s * 0.44);
      ctx.lineTo(side * s * 0.23, hy - s * 0.08);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, hy, Math.max(0.5, s * 0.28), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Sleek hindquarters
    ctx.fillStyle = bodyC;
    ctx.beginPath();
    ctx.ellipse(0, sitting ? -s * 0.36 : -s * 0.40, Math.max(0.5, s * 0.36), Math.max(0.5, s * (sitting ? 0.35 : 0.30)), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Coat back markings
    if (coatIdx === 0) {
      ctx.strokeStyle = stripeC;
      ctx.lineWidth = Math.max(0.85, s * 0.085);
      for (const syOff of [-s * 0.56, -s * 0.44, -s * 0.32]) {
        ctx.beginPath();
        ctx.moveTo(-s * 0.18, syOff);
        ctx.lineTo(s * 0.18, syOff);
        ctx.stroke();
      }
    } else if (coatIdx === 2) {
      ctx.fillStyle = stripeC;
      ctx.beginPath();
      ctx.ellipse(-s * 0.14, -s * 0.46, Math.max(0.5, s * 0.15), Math.max(0.5, s * 0.12), -0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = mixHex('#3d2d24', '#243448', tint);
      ctx.beginPath();
      ctx.ellipse(s * 0.14, -s * 0.38, Math.max(0.5, s * 0.13), Math.max(0.5, s * 0.11), 0.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Alternating hind paws
    for (const [hx, step] of [[-s * 0.15, -stride], [s * 0.15, stride]]) {
      const lift = walking ? Math.max(0, step) * s * 0.12 : 0;
      const depthY = walking ? step * s * 0.05 : 0;
      ctx.fillStyle = pawCol;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw;
      ctx.beginPath();
      if (sitting) {
        ctx.ellipse(hx * 1.15, -s * 0.15, Math.max(0.5, s * 0.12), Math.max(0.5, s * 0.13), 0, 0, Math.PI * 2);
      } else {
        ctx.roundRect(hx - s * 0.07, -s * 0.30 - lift + depthY, s * 0.14, s * 0.32, s * 0.06);
      }
      ctx.fill();
      ctx.stroke();
    }

    // Centered graceful swaying S-tail rising over back!
    ctx.save();
    ctx.translate(0, sitting ? -s * 0.24 : -s * 0.38);
    ctx.rotate(tailSway * 1.15);
    ctx.strokeStyle = ink;
    ctx.lineWidth = s * 0.13 + lw * 1.65;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-s * 0.18, -s * 0.22, s * 0.22, -s * 0.56, 0, -s * 0.80);
    ctx.stroke();
    ctx.strokeStyle = tailC;
    ctx.lineWidth = Math.max(1.05, s * 0.13);
    ctx.stroke();
    ctx.restore();

    ctx.restore();
    ctx.restore();
    ctx.restore();
    return;
  }

  // ---- SIDE / 3/4 PROFILE & NAPPING VIEW ----
  ctx.scale(facing, 1);

  // ---- Graceful curved S-tail ----
  ctx.save();
  ctx.translate(napping ? -s * 0.36 : sitting ? -s * 0.32 : -s * 0.56, napping ? -s * 0.14 : -s * 0.42 - bob);
  ctx.rotate(tailSway);
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(1.8, s * 0.22);
  ctx.beginPath();
  if (napping) {
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-s * 0.35, s * 0.18, s * 0.08, s * 0.18);
  } else {
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-s * 0.36, -s * 0.18, -s * 0.46, -s * 0.72, -s * 0.14, -s * 0.86);
  }
  ctx.stroke();
  ctx.strokeStyle = tailC;
  ctx.lineWidth = Math.max(1.0, s * 0.12);
  ctx.stroke();
  ctx.restore();

  if (napping) {
    // Cozy curled-up sleeping cat loaf!
    ctx.fillStyle = bodyC;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.ellipse(0, -s * 0.26, Math.max(0.5, s * 0.64), Math.max(0.5, s * 0.32), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (coatIdx === 0 || coatIdx === 2) {
      ctx.fillStyle = stripeC;
      ctx.beginPath();
      ctx.ellipse(-s * 0.16, -s * 0.34, Math.max(0.5, s * 0.22), Math.max(0.5, s * 0.12), -0.15, 0, Math.PI * 2);
      ctx.fill();
    }
    if (coatIdx === 2) {
      ctx.fillStyle = mixHex('#3d2d24', '#223142', tint);
      ctx.beginPath();
      ctx.ellipse(s * 0.16, -s * 0.36, Math.max(0.5, s * 0.18), Math.max(0.5, s * 0.11), 0.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Tucked head with peacefully closed sleeping eyes
    ctx.fillStyle = bodyC;
    ctx.beginPath();
    ctx.arc(s * 0.36, -s * 0.32, Math.max(0.5, s * 0.26), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    for (const ex of [s * 0.22, s * 0.44]) {
      ctx.beginPath();
      ctx.moveTo(ex - s * 0.08, -s * 0.50);
      ctx.lineTo(ex, -s * 0.72);
      ctx.lineTo(ex + s * 0.09, -s * 0.48);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.7, lw * 0.7);
    ctx.beginPath();
    ctx.arc(s * 0.44, -s * 0.30, Math.max(0.5, s * 0.07), 0.1, Math.PI - 0.1);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // ---- Paws / Legs ----
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  if (!sitting) {
    for (const [lx, swing] of [[-s * 0.40, -stride], [s * 0.24, stride]]) {
      ctx.save();
      ctx.translate(lx, -s * 0.30 - bob * 0.4);
      ctx.rotate(swing * 0.38);
      ctx.fillStyle = pawCol;
      ctx.beginPath();
      ctx.roundRect(-s * 0.075, 0, s * 0.15, s * 0.34, s * 0.06);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // ---- Sleek body ----
  ctx.save();
  ctx.translate(0, -bob);
  ctx.fillStyle = bodyC;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.ellipse(
    sitting ? -s * 0.06 : -s * 0.04,
    sitting ? -s * 0.40 : -s * 0.42,
    Math.max(0.5, s * (sitting ? 0.42 : 0.60)),
    Math.max(0.5, s * (sitting ? 0.38 : 0.28)),
    sitting ? -0.35 : 0,
    0,
    Math.PI * 2
  );
  ctx.fill();
  ctx.stroke();

  // Tabby stripes / Tuxedo bib / Calico spots
  if (coatIdx === 0) {
    ctx.strokeStyle = stripeC;
    ctx.lineWidth = Math.max(0.9, s * 0.09);
    for (const sxOff of [-s * 0.22, -s * 0.04, s * 0.14]) {
      ctx.beginPath();
      ctx.moveTo(sxOff, sitting ? -s * 0.66 : -s * 0.66);
      ctx.lineTo(sxOff - s * 0.05, sitting ? -s * 0.44 : -s * 0.46);
      ctx.stroke();
    }
  } else if (coatIdx === 1) {
    ctx.fillStyle = bibC;
    ctx.beginPath();
    ctx.ellipse(s * 0.24, sitting ? -s * 0.48 : -s * 0.40, Math.max(0.5, s * 0.18), Math.max(0.5, s * 0.20), 0.1, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = stripeC;
    ctx.beginPath();
    ctx.ellipse(-s * 0.20, -s * 0.50, Math.max(0.5, s * 0.20), Math.max(0.5, s * 0.13), -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = mixHex(bibCol, '#243448', tint);
    ctx.beginPath();
    ctx.ellipse(s * 0.10, -s * 0.54, Math.max(0.5, s * 0.16), Math.max(0.5, s * 0.12), 0.25, 0, Math.PI * 2);
    ctx.fill();
  }

  // Front legs
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  if (sitting) {
    for (const lx of [s * 0.10, s * 0.24]) {
      ctx.fillStyle = pawCol;
      ctx.beginPath();
      ctx.roundRect(lx - s * 0.065, -s * 0.36, s * 0.13, s * 0.38, s * 0.06);
      ctx.fill();
      ctx.stroke();
    }
  } else {
    for (const [lx, swing] of [[-s * 0.28, stride], [s * 0.34, -stride]]) {
      ctx.save();
      ctx.translate(lx, -s * 0.30);
      ctx.rotate(swing * 0.44);
      ctx.fillStyle = pawCol;
      ctx.beginPath();
      ctx.roundRect(-s * 0.075, 0, s * 0.15, s * 0.34, s * 0.06);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // ---- Perky feline head, pointed ears & dainty whiskers ----
  const hx = sitting ? s * 0.22 : s * 0.48;
  const hy = sitting ? -s * 0.82 : -s * 0.68;
  ctx.fillStyle = bodyC;
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;

  // Pointed triangular cat ears
  for (const [ex, tipX] of [[-s * 0.14, -s * 0.22], [s * 0.08, s * 0.16]]) {
    ctx.beginPath();
    ctx.moveTo(hx + ex - s * 0.08, hy - s * 0.16);
    ctx.lineTo(hx + tipX, hy - s * 0.46);
    ctx.lineTo(hx + ex + s * 0.10, hy - s * 0.18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Round feline head
  ctx.beginPath();
  ctx.arc(hx, hy, Math.max(0.5, s * 0.28), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Bright emerald/amber cat eye
  ctx.fillStyle = coatIdx === 1 ? '#5ad47b' : '#e0a22d';
  ctx.beginPath();
  ctx.arc(hx + s * 0.12, hy - s * 0.03, Math.max(0.85, s * 0.075), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(hx + s * 0.14, hy - s * 0.03, Math.max(0.45, s * 0.038), 0, Math.PI * 2);
  ctx.fill();

  // Tiny pink nose
  ctx.fillStyle = '#f299a8';
  ctx.beginPath();
  ctx.arc(hx + s * 0.26, hy + s * 0.04, Math.max(0.55, s * 0.05), 0, Math.PI * 2);
  ctx.fill();

  // Crisp delicate whiskers
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(0.55, lw * 0.55);
  ctx.beginPath();
  ctx.moveTo(hx + s * 0.24, hy + s * 0.04);
  ctx.lineTo(hx + s * 0.46, hy);
  ctx.moveTo(hx + s * 0.24, hy + s * 0.08);
  ctx.lineTo(hx + s * 0.45, hy + s * 0.12);
  ctx.stroke();

  ctx.restore();
  ctx.restore();
}

/**
 * Renders all creek/pond swimming waterfowl (ducks, ducklings & snowy geese) directly onto the water pass.
 */
export function renderWaterFauna(ctx, parcel, vp, pal, timeSec, night) {
  const ducks = parcel.fauna?.ducks;
  if (!ducks || !ducks.length) return;

  for (const bird of ducks) {
    const state = evaluateDuckState(parcel.creek, bird, timeSec);
    const [sx, sy] = vp.projectGround(state.pos);
    const vLen = Math.hypot(state.vel[0], state.vel[1]) || 1;
    const ux = state.vel[0] / vLen;
    const uy = state.vel[1] / vLen;
    const screenDx = 0.866 * ux - 0.5 * uy;
    const screenToward = 0.5 * ux + 0.866 * uy;
    const facing = screenDx >= -0.02 ? 1 : -1;
    const view = screenToward > 0.62 ? 'front' : screenToward < -0.62 ? 'back' : 'side';
    if (bird.assetId === 'goose_white') {
      drawGoose(ctx, sx, sy, vp.scale, pal, {
        facing,
        view,
        variant: bird.variant,
        timeSec,
        phase: bird.phase,
        night,
        showWake: true,
      });
    } else {
      drawDuck(ctx, sx, sy, vp.scale, pal, {
        facing,
        view,
        variant: bird.variant,
        ducklings: bird.ducklings || 0,
        timeSec,
        phase: bird.phase,
        night,
        showWake: true,
      });
    }
  }
}

// =============================================================================
// LOCAL MEADOW ROAMING / HOPPING FOR BUNNIES, HENS, GEESE, PIGS, SHEEP & COWS!
// =============================================================================
const livestockRoamCache = new WeakMap();

function getParcelLivestockBlockers(parcel) {
  let entry = livestockRoamCache.get(parcel);
  if (!entry) {
    const blockers = [];
    for (const obj of parcel.objects || []) {
      const id = obj.assetId || '';
      if (id === 'wildflowers' || id === 'reeds_cluster') continue;
      let r = 1.45;
      if (id.startsWith('cottage') || id.startsWith('barn') || id.startsWith('watermill')) r = 4.5;
      else if (id.startsWith('greenhouse')) r = 4.0;
      else if (id.startsWith('tree_')) r = 1.65;
      else if (id.startsWith('bed_') || id.startsWith('patch_') || id.startsWith('trellis_')) r = 2.45;
      else if (id === 'wall_stone' || id === 'fence_timber' || id.startsWith('gate_')) r = 1.15;
      else if (id.startsWith('bridge_')) r = 2.4;
      else if (id === 'farmstand_timber' || id === 'cart_wooden' || id === 'well_stone') r = 1.95;
      else if (id === 'hive_cedar' || id === 'rock_mossy' || id === 'shrub_meadow' || id === 'trough_water' || id === 'hay_bale') r = 1.25;
      blockers.push([obj.position[0], obj.position[1], r]);
    }
    entry = { blockers, loops: new Map() };
    livestockRoamCache.set(parcel, entry);
  }
  return entry;
}

const ROAM_PROFILES = {
  rabbit_cottontail: { minR: 1.35, maxR: 2.8, speed: 1.08, minDwell: 2.5, maxDwell: 5.0, cycleFreq: 5.0, pts: 4, pad: 0.32 },
  hen_barnyard:      { minR: 1.15, maxR: 2.4, speed: 0.78, minDwell: 2.4, maxDwell: 4.8, cycleFreq: 6.2, pts: 4, pad: 0.30 },
  goose_white:       { minR: 1.25, maxR: 2.5, speed: 0.72, minDwell: 2.8, maxDwell: 5.5, cycleFreq: 4.6, pts: 3, pad: 0.38 },
  pig_meadow:        { minR: 1.10, maxR: 2.2, speed: 0.68, minDwell: 3.2, maxDwell: 6.0, cycleFreq: 4.8, pts: 3, pad: 0.48 },
  goat_meadow:       { minR: 1.15, maxR: 2.35, speed: 0.66, minDwell: 3.0, maxDwell: 6.2, cycleFreq: 4.6, pts: 3, pad: 0.48 },
  sheep_meadow:      { minR: 1.05, maxR: 2.1, speed: 0.52, minDwell: 4.0, maxDwell: 7.4, cycleFreq: 3.8, pts: 3, pad: 0.50 },
  cow_dairy:         { minR: 0.90, maxR: 1.8, speed: 0.44, minDwell: 4.8, maxDwell: 8.6, cycleFreq: 3.2, pts: 3, pad: 0.68 },
};

const BARN_ROAM_ANIMALS = new Set([
  'hen_barnyard',
  'goose_white',
  'sheep_meadow',
  'goat_meadow',
  'pig_meadow',
  'cow_dairy',
]);

function getBarnDoorForParcel(parcel) {
  const barnObj = (parcel?.objects || []).find((o) => o.assetId === 'barn_timber');
  if (!barnObj) return null;
  const pt = resolveConnection2D(barnObj, 'approach') || resolveConnection2D(barnObj, 'doorway');
  if (!pt) return null;
  return { barnObj, doorPt: [pt[0], pt[1]] };
}

function buildLivestockLoop(aObj, parcel, idx) {
  const entry = getParcelLivestockBlockers(parcel);
  const key = aObj.id || `${aObj.assetId}:${idx}:${aObj.position[0].toFixed(2)},${aObj.position[1].toFixed(2)}`;
  if (entry.loops.has(key)) return entry.loops.get(key);

  const prof = ROAM_PROFILES[aObj.assetId] || ROAM_PROFILES.hen_barnyard;
  const rng = createRng(`${parcel.seed}:roam:${key}`);
  const home = [aObj.position[0], aObj.position[1]];
  const halfW = (parcel.width || 64) * 0.5 - 2.4;
  const halfH = (parcel.height || 42) * 0.5 - 2.4;

  const isClear = (x, y) => {
    if (Math.abs(x) > halfW || Math.abs(y) > halfH) return false;
    if (parcel.creek && isPointInWater(parcel.creek, [x, y], 1.05 + prof.pad)) return false;
    if (parcel.pond && parcel.pond.kind === 'meadow-pond' && isPointInPond(parcel.pond, [x, y], 0.85 + prof.pad)) {
      return false;
    }
    for (const [bx, by, br] of entry.blockers) {
      if (Math.hypot(x - bx, y - by) < br + prof.pad) return false;
    }
    return true;
  };

  const segmentClear = (a, b) => {
    for (let s = 1; s <= 5; s++) {
      const f = s / 5;
      if (!isClear(lerp(a[0], b[0], f), lerp(a[1], b[1], f))) return false;
    }
    return true;
  };

  // Check if this roaming barnyard animal can periodically walk into the Timber Barn to rest/shelter!
  // Excludes fenced dairy pasture animals (inside farmAreas) and any animal separated by water/walls.
  const barnInfo = BARN_ROAM_ANIMALS.has(aObj.assetId) ? getBarnDoorForParcel(parcel) : null;
  const farmAreas = parcel.farmAreas || [];
  const inFencedArea = farmAreas.some((fa) => Array.isArray(fa.polygon) && pointInConvexPoly(home, fa.polygon));
  let canEnterBarn = false;
  let barnDoorPt = null;
  if (barnInfo && !inFencedArea) {
    const dToBarn = Math.hypot(barnInfo.doorPt[0] - home[0], barnInfo.doorPt[1] - home[1]);
    if (dToBarn >= 1.1 && dToBarn <= 14.5) {
      const otherBuildings = (parcel.objects || []).filter(
        (o) =>
          o !== barnInfo.barnObj &&
          ['cottage_stone', 'cottage_timber', 'greenhouse_glass', 'greenhouse_large', 'watermill_stone'].includes(
            o.assetId
          )
      );
      let clearToBarn = true;
      for (let s = 1; s <= 8; s++) {
        const f = s / 8;
        const px = lerp(home[0], barnInfo.doorPt[0], f);
        const py = lerp(home[1], barnInfo.doorPt[1], f);
        if (Math.abs(px) > halfW || Math.abs(py) > halfH) {
          clearToBarn = false;
          break;
        }
        if (parcel.creek && isPointInWater(parcel.creek, [px, py], 0.55)) {
          clearToBarn = false;
          break;
        }
        if (parcel.pond && parcel.pond.kind === 'meadow-pond' && isPointInPond(parcel.pond, [px, py], 0.55)) {
          clearToBarn = false;
          break;
        }
        if (farmAreas.some((fa) => Array.isArray(fa.polygon) && pointInConvexPoly([px, py], fa.polygon))) {
          clearToBarn = false;
          break;
        }
        if (otherBuildings.some((b) => Math.hypot(px - b.position[0], py - b.position[1]) < 2.6)) {
          clearToBarn = false;
          break;
        }
        if (s < 7 && Math.hypot(px - barnInfo.barnObj.position[0], py - barnInfo.barnObj.position[1]) < 2.15) {
          clearToBarn = false;
          break;
        }
      }
      if (clearToBarn) {
        canEnterBarn = true;
        barnDoorPt = barnInfo.doorPt;
      }
    }
  }

  const pts = [home];
  const baseAng = rng.range(0, Math.PI * 2);
  for (let wi = 1; wi < prof.pts; wi++) {
    let picked = null;
    for (let attempt = 0; attempt < 26; attempt++) {
      const ang = baseAng + (wi / prof.pts) * Math.PI * 2 + rng.range(-0.95, 0.95);
      const shrink = attempt < 14 ? 1.0 : 0.65;
      const dist = rng.range(prof.minR * shrink, prof.maxR * shrink);
      const cand = [home[0] + Math.cos(ang) * dist, home[1] + Math.sin(ang) * dist];
      // Avoid clustering two waypoints right on top of each other
      if (pts.some((p) => Math.hypot(p[0] - cand[0], p[1] - cand[1]) < 0.72)) continue;
      if (segmentClear(pts[pts.length - 1], cand)) {
        picked = cand;
        break;
      }
    }
    if (picked) pts.push(picked);
  }
  // Ensure closing return leg back to home is obstacle-free too; otherwise ping-pong safely!
  const closed = pts.length >= 3 && segmentClear(pts[pts.length - 1], pts[0]);
  const pathPts = closed ? pts : pts.length >= 2 ? [...pts, ...pts.slice(1, -1).reverse()] : pts;

  const segments = [];
  let totalTime = 0;
  for (let i = 0; i < pathPts.length; i++) {
    const cur = pathPts[i];
    const next = pathPts[(i + 1) % pathPts.length];
    const prev = pathPts[(i - 1 + pathPts.length) % pathPts.length];
    const dwell = rng.range(prof.minDwell, prof.maxDwell);
    segments.push({
      kind: 'dwell',
      startT: totalTime,
      dur: dwell,
      pt: cur,
      dx: cur[0] - prev[0] || next[0] - cur[0] || (aObj.facing >= 0 ? 1 : -1),
      dy: cur[1] - prev[1] || next[1] - cur[1] || 0,
    });
    totalTime += dwell;

    const dist = Math.hypot(next[0] - cur[0], next[1] - cur[1]);
    if (dist > 0.15) {
      const moveDur = dist / prof.speed;
      segments.push({
        kind: 'move',
        startT: totalTime,
        dur: moveDur,
        a: cur,
        b: next,
        dx: next[0] - cur[0],
        dy: next[1] - cur[1],
      });
      totalTime += moveDur;
    }
  }

  // Append a smooth, zero-teleport visit into the Timber Barn (walk home -> barnDoorPt,
  // slip inside to nap/roost for ~14-21s, emerge back out & stroll home to graze!).
  if (canEnterBarn && barnDoorPt) {
    const toBarnDist = Math.hypot(barnDoorPt[0] - home[0], barnDoorPt[1] - home[1]);
    const walkDur = Math.max(1.2, toBarnDist / Math.max(0.45, prof.speed * 1.05));
    const dxIn = barnDoorPt[0] - home[0];
    const dyIn = barnDoorPt[1] - home[1];
    segments.push({
      kind: 'move',
      startT: totalTime,
      dur: walkDur,
      a: home,
      b: barnDoorPt,
      dx: dxIn,
      dy: dyIn,
    });
    totalTime += walkDur;
    const fadeDur = 0.75;
    segments.push({
      kind: 'enter_barn',
      startT: totalTime,
      dur: fadeDur,
      pt: barnDoorPt,
      dx: dxIn,
      dy: dyIn,
    });
    totalTime += fadeDur;
    const napDur = rng.range(14.0, 21.0);
    segments.push({
      kind: 'in_barn',
      startT: totalTime,
      dur: napDur,
      pt: barnDoorPt,
      dx: -dxIn,
      dy: -dyIn,
    });
    totalTime += napDur;
    segments.push({
      kind: 'exit_barn',
      startT: totalTime,
      dur: fadeDur,
      pt: barnDoorPt,
      dx: -dxIn,
      dy: -dyIn,
    });
    totalTime += fadeDur;
    segments.push({
      kind: 'move',
      startT: totalTime,
      dur: walkDur,
      a: barnDoorPt,
      b: home,
      dx: -dxIn,
      dy: -dyIn,
    });
    totalTime += walkDur;
  }

  const loop = {
    segments,
    totalTime: Math.max(0.01, totalTime),
    timeOffset: rng.range(0, Math.max(1, totalTime)),
    cycleFreq: prof.cycleFreq,
    staticOnly: pathPts.length < 2 && !canEnterBarn,
    canEnterBarn,
    barnDoorPt,
  };
  entry.loops.set(key, loop);
  return loop;
}

/**
 * Evaluates a meadow animal's (bunny, hen, goose, pig, sheep, cow) obstacle-safe local
 * roaming position, heading, view & stride so farm critters hop, scratch & wander naturally,
 * and periodically walk into the Timber Barn to rest or shelter during rain/snow/night!
 */
export function evaluateLivestockState(aObj, parcel, timeSec = 0, idx = 0, options = {}) {
  const dirRoll = ((aObj.phase * 1.61803) % 1 + 1) % 1;
  const fallbackView = aObj.view || (dirRoll < 0.24 ? 'front' : dirRoll < 0.42 ? 'back' : 'side');
  const fallbackFacing = aObj.facing >= 0 ? 1 : -1;

  if (!parcel || !aObj.position) {
    return {
      pos: aObj.position || [0, 0],
      facing: fallbackFacing,
      view: fallbackView,
      headingRad: null,
      moving: false,
      roamingState: null,
      walkCycle: 0,
      visible: true,
      opacity: 1,
      inBarn: false,
      canEnterBarn: false,
    };
  }

  const loop = buildLivestockLoop(aObj, parcel, idx);

  // Weather / Night Barn Shelter: during rain, snow, freezing cold, or night, barn-eligible
  // animals tuck warmly inside the Timber Barn!
  if (loop.canEnterBarn && options.barnShelter) {
    return {
      pos: [loop.barnDoorPt[0], loop.barnDoorPt[1]],
      facing: fallbackFacing,
      view: fallbackView,
      headingRad: null,
      moving: false,
      roamingState: 'in_barn',
      walkCycle: 0,
      visible: false,
      opacity: 0,
      inBarn: true,
      canEnterBarn: true,
    };
  }

  if (loop.staticOnly || loop.segments.length === 0) {
    return {
      pos: [aObj.position[0], aObj.position[1]],
      facing: fallbackFacing,
      view: fallbackView,
      headingRad: null,
      moving: false,
      roamingState: null,
      walkCycle: 0,
      visible: true,
      opacity: 1,
      inBarn: false,
      canEnterBarn: loop.canEnterBarn,
    };
  }

  const tLoop = (((timeSec + loop.timeOffset) % loop.totalTime) + loop.totalTime) % loop.totalTime;
  let seg = loop.segments[0];
  for (let i = 0; i < loop.segments.length; i++) {
    const s = loop.segments[i];
    if (tLoop >= s.startT && tLoop <= s.startT + s.dur) {
      seg = s;
      break;
    }
  }

  const len = Math.hypot(seg.dx, seg.dy) || 1;
  const ux = seg.dx / len;
  const uy = seg.dy / len;
  const screenDx = 0.8660254 * ux - 0.5 * uy;
  const screenToward = 0.5 * ux + 0.8660254 * uy;
  const facing = screenDx >= -0.02 ? 1 : -1;
  const view = screenToward > 0.62 ? 'front' : screenToward < -0.62 ? 'back' : 'side';
  const headingRad = Math.atan2(screenToward, screenDx);

  if (seg.kind === 'in_barn') {
    return {
      pos: [seg.pt[0], seg.pt[1]],
      facing,
      view,
      headingRad,
      moving: false,
      roamingState: 'in_barn',
      walkCycle: 0,
      visible: false,
      opacity: 0,
      inBarn: true,
      canEnterBarn: true,
    };
  }
  if (seg.kind === 'enter_barn' || seg.kind === 'exit_barn') {
    const f = Math.max(0, Math.min(1, (tLoop - seg.startT) / Math.max(0.01, seg.dur)));
    return {
      pos: [seg.pt[0], seg.pt[1]],
      facing,
      view,
      headingRad,
      moving: true,
      roamingState: 'moving',
      walkCycle: (tLoop - seg.startT) * loop.cycleFreq + (aObj.phase || 0) * 6 + 0.01,
      visible: true,
      opacity: seg.kind === 'enter_barn' ? 1 - f : f,
      inBarn: false,
      canEnterBarn: true,
    };
  }

  if (seg.kind === 'dwell') {
    return {
      pos: [seg.pt[0], seg.pt[1]],
      facing,
      view,
      headingRad,
      moving: false,
      roamingState: 'paused',
      walkCycle: 0,
      visible: true,
      opacity: 1,
      inBarn: false,
      canEnterBarn: loop.canEnterBarn,
    };
  }

  const localT = tLoop - seg.startT;
  const frac = Math.max(0, Math.min(1, localT / Math.max(0.01, seg.dur)));
  // Smooth ease-in / ease-out start & landing so hops and waddles feel organic!
  const smoothFrac = frac < 0.12
    ? (frac * frac) / (0.12 * 1.88)
    : frac > 0.88
    ? 1 - ((1 - frac) * (1 - frac)) / (0.12 * 1.88)
    : (frac - 0.06) / 0.88;
  const f = Math.max(0, Math.min(1, smoothFrac));

  return {
    pos: [lerp(seg.a[0], seg.b[0], f), lerp(seg.a[1], seg.b[1], f)],
    facing,
    view,
    headingRad,
    moving: true,
    roamingState: 'moving',
    walkCycle: localT * loop.cycleFreq + (aObj.phase || 0) * 6 + 0.01,
    visible: true,
    opacity: 1,
    inBarn: false,
    canEnterBarn: loop.canEnterBarn,
  };
}

/**
 * Summarizes live Timber Barn animal shelter & outdoor presence so farmers can smartly
 * adapt between outdoor feeding/petting and tending animals cozily inside the barn!
 */
export function evaluateParcelBarnAnimals(parcel, timeSec = 0, options = {}) {
  const barnShelter = Boolean(
    options.barnShelter ||
      options.weather === 'rain' ||
      options.weather === 'storm' ||
      options.weather === 'snow' ||
      options.weather === 'blizzard' ||
      options.lighting === 'moonlit' ||
      (typeof options.tempC === 'number' && options.tempC <= 1)
  );
  const livestock = parcel?.fauna?.livestock || [];
  let eligibleCount = 0;
  let shelteredCount = 0;
  let shelteredHens = 0;
  let outdoorHens = 0;
  let outdoorBarnLivestock = 0;
  const states = livestock.map((aObj, idx) => {
    const lst = evaluateLivestockState(aObj, parcel, timeSec, idx, { barnShelter });
    if (lst.canEnterBarn) {
      eligibleCount++;
      if (lst.inBarn) {
        shelteredCount++;
        if (aObj.assetId === 'hen_barnyard') shelteredHens++;
      } else if (aObj.assetId === 'hen_barnyard') {
        outdoorHens++;
      } else {
        outdoorBarnLivestock++;
      }
    } else if (aObj.assetId === 'hen_barnyard') {
      outdoorHens++;
    }
    return lst;
  });
  return {
    barnShelter,
    eligibleCount,
    shelteredCount,
    shelteredHens,
    outdoorHens,
    outdoorBarnLivestock,
    states,
  };
}
