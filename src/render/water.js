import { createRng } from '../core/prng.js';
import { dist2, lerp } from '../core/geometry.js';
import { creekAtX, creekAtY } from '../generator/validate.js?v=2';

/**
 * Dedicated Living Water Renderer.
 * Supports both North-South (`ns`) creeks, wide lily-pond pools, and horizontal
 * East-West (`ew`) brooks seamlessly across every seed and lighting mood.
 */

function tracePoly(ctx, pts) {
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
  ctx.closePath();
}

export function renderCreekWater(ctx, parcel, vp, pal, timeSec = 0, options = {}) {
  const { season = pal.season || 'summer', lighting = 'day', activeEvent = null } = options;
  const isSpring = season === 'spring';
  const isAutumn = season === 'autumn';
  const isWinter = season === 'winter' || !!pal.snowy;
  const { leftBank: fullLeft, rightBank: fullRight, centerline: fullCenter, orientation } = parcel.creek;
  const isEW = orientation === 'ew';
  const cssW = vp.canvasW;
  const cssH = vp.canvasH;
  const pad = Math.max(140, vp.scale * 4.2);

  // Project full banks once to determine visible corridor slice (avoids massive 7000px off-screen clip polygons when zoomed in!)
  const allLeftScreen = fullLeft.map((p) => vp.projectGround(p));
  const allRightScreen = fullRight.map((p) => vp.projectGround(p));

  let minIdx = fullLeft.length;
  let maxIdx = -1;
  for (let i = 0; i < fullLeft.length; i++) {
    const lx = allLeftScreen[i][0];
    const ly = allLeftScreen[i][1];
    const rx = allRightScreen[i][0];
    const ry = allRightScreen[i][1];
    const minX = Math.min(lx, rx);
    const maxX = Math.max(lx, rx);
    const minY = Math.min(ly, ry);
    const maxY = Math.max(ly, ry);
    if (maxX >= -pad && minX <= cssW + pad && maxY >= -pad && minY <= cssH + pad) {
      if (i < minIdx) minIdx = i;
      if (i > maxIdx) maxIdx = i;
    }
  }
  if (maxIdx < minIdx) return; // Creek is completely outside the zoomed viewport

  const s0 = Math.max(0, minIdx - 10);
  const s1 = Math.min(fullLeft.length, maxIdx + 11);
  const leftBank = fullLeft.slice(s0, s1);
  const rightBank = fullRight.slice(s0, s1);
  const centerline = fullCenter.slice(s0, s1);
  const leftScreen = allLeftScreen.slice(s0, s1);
  const rightScreen = allRightScreen.slice(s0, s1);
  const poly = [...leftScreen, ...rightScreen.slice().reverse()];
  // Scale factor normalized to 1× full-parcel framing (~19 px/m) so lily pads, ripples & sparkles scale cleanly at 2×/3.5×
  const u = Math.max(0.65, Math.min(2.6, vp.scale / 19));

  ctx.save();

  // 1. Grounded outer grassy bank verge & dark undercut lip
  tracePoly(ctx, poly);
  ctx.strokeStyle = pal.bankEarth;
  ctx.lineWidth = Math.max(7.5, vp.scale * 0.62);
  ctx.lineJoin = 'round';
  ctx.stroke();

  tracePoly(ctx, poly);
  ctx.strokeStyle = pal.bankLip;
  ctx.lineWidth = Math.max(4.5, vp.scale * 0.36);
  ctx.stroke();

  // 2. Main multi-stop luminous creek fill
  const grad = ctx.createLinearGradient(0, 0, vp.canvasW, vp.canvasH);
  grad.addColorStop(0, pal.waterShallow);
  grad.addColorStop(0.45, pal.waterMid);
  grad.addColorStop(1, pal.waterDeep);
  tracePoly(ctx, poly);
  ctx.fillStyle = grad;
  ctx.fill();

  // Clip all interior water optics cleanly inside the creek banks
  ctx.clip();

  // 3. Deeper central channel ribbon for realistic depth contrast
  const deepRibbon = centerline.map((row) => vp.projectGround([row.x, row.y]));
  ctx.strokeStyle = pal.waterDeep;
  ctx.globalAlpha = 0.42;
  ctx.lineWidth = Math.max(12, vp.scale * (parcel.archetype === 'pond-meadow' ? 3.2 : 2.4));
  ctx.lineCap = 'round';
  ctx.beginPath();
  deepRibbon.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
  ctx.stroke();

  // 4. Translucent pale-turquoise bank shallows + gentle breathing shoreline lap shimmer
  const shallowLeft = leftBank.map(([x, y]) =>
    vp.projectGround(isEW ? [x, y + 0.72] : [x + 0.72, y])
  );
  const shallowRight = rightBank.map(([x, y]) =>
    vp.projectGround(isEW ? [x, y - 0.72] : [x - 0.72, y])
  );
  ctx.strokeStyle = pal.bankSand;
  ctx.globalAlpha = 0.48;
  ctx.lineWidth = Math.max(6.5, vp.scale * 0.58);
  ctx.beginPath();
  shallowLeft.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
  ctx.stroke();
  ctx.beginPath();
  shallowRight.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
  ctx.stroke();

  // Crisp rhythmic shoreline foam-lap highlights hugging the shallow rim (open water only —
  // winter banks are frozen solid with crystalline ice shelves!).
  // Locked to true world-space arc length & drift speed (m/s) so zooming in/out
  // never speeds up or jumps the bank animation!
  if (!isWinter) {
    const lapWave = Math.sin(timeSec * 2.1) * 0.14;
    const lapLeft = leftBank.map(([x, y]) =>
      vp.projectGround(isEW ? [x, y + 0.34 + lapWave] : [x + 0.34 + lapWave, y])
    );
    const lapRight = rightBank.map(([x, y]) =>
      vp.projectGround(isEW ? [x, y - 0.34 - lapWave] : [x - 0.34 - lapWave, y])
    );
    let preLeftLen = 0;
    let preRightLen = 0;
    for (let i = 1; i <= s0; i++) {
      preLeftLen += Math.hypot(
        allLeftScreen[i][0] - allLeftScreen[i - 1][0],
        allLeftScreen[i][1] - allLeftScreen[i - 1][1]
      );
      preRightLen += Math.hypot(
        allRightScreen[i][0] - allRightScreen[i - 1][0],
        allRightScreen[i][1] - allRightScreen[i - 1][1]
      );
    }
    const dashOnM = 0.37;
    const dashOffM = 0.47;
    const periodM = dashOnM + dashOffM;
    const periodPx = periodM * vp.scale;
    const driftPx = ((timeSec * 0.36) % periodM) * vp.scale;

    ctx.strokeStyle = pal.rippleBright;
    ctx.globalAlpha = 0.46;
    ctx.lineWidth = Math.max(1.25, 1.35 * u);
    ctx.setLineDash([dashOnM * vp.scale, dashOffM * vp.scale]);
    ctx.lineDashOffset = (((preLeftLen - driftPx) % periodPx) + periodPx) % periodPx;
    ctx.beginPath();
    lapLeft.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
    ctx.stroke();
    ctx.lineDashOffset = (((preRightLen - driftPx) % periodPx) + periodPx) % periodPx;
    ctx.beginPath();
    lapRight.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 5. Soft bank-foliage reflection bands hugging both shorelines
  const reflLeft = leftBank.map(([x, y]) =>
    vp.projectGround(isEW ? [x, y + 0.55] : [x + 0.55, y])
  );
  const reflRight = rightBank.map(([x, y]) =>
    vp.projectGround(isEW ? [x, y - 0.55] : [x - 0.55, y])
  );
  ctx.strokeStyle = pal.waterReflect;
  ctx.globalAlpha = 1;
  ctx.lineWidth = Math.max(9, vp.scale * 0.85);
  ctx.beginPath();
  reflLeft.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0] + 3, p[1] + 3) : ctx.lineTo(p[0] + 3, p[1] + 3)));
  ctx.stroke();
  ctx.beginPath();
  reflRight.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0] - 2, p[1] + 2) : ctx.lineTo(p[0] - 2, p[1] + 2)));
  ctx.stroke();

  // 6. Smooth submerged riverbed pebbles visible in the shallows
  const pebRng = createRng(`${parcel.seed}::river-pebbles`);
  ctx.fillStyle = pal.waterDeep;
  ctx.globalAlpha = 0.28;
  for (let i = 0; i < 58; i++) {
    const rowIdx = pebRng.int(12, fullCenter.length - 13);
    const row = fullCenter[rowIdx];
    const side = pebRng.chance(0.5) ? -1 : 1;
    const offset = side * row.halfWidth * pebRng.range(0.48, 0.88);
    const pt = isEW ? [row.x, row.y + offset] : [row.x + offset, row.y];
    const [px, py] = vp.projectGround(pt);
    const rx = pebRng.range(2.2, 4.6) * u;
    const ry = pebRng.range(1.4, 2.7) * u;
    const rot = pebRng.range(-0.5, 0.5);
    if (px < -30 || px > cssW + 30 || py < -30 || py > cssH + 30) continue;
    ctx.beginPath();
    ctx.ellipse(px, py, rx, ry, rot, 0, Math.PI * 2);
    ctx.fill();
  }

  // 6b. Shy submerged creek trout / minnow silhouettes gently gliding in the deep channel!
  const fishRng = createRng(`${parcel.seed}::creek-fish`);
  ctx.save();
  for (let i = 0; i < 3; i++) {
    const fMin = fishRng.range(-20, -4) + i * 7;
    const fSpan = fishRng.range(5, 11);
    const fSpeed = fishRng.range(0.18, 0.30);
    const fPhase = fishRng.range(0, Math.PI * 2);
    const ping = 0.5 - 0.5 * Math.cos(timeSec * fSpeed + fPhase);
    const axis = fMin + fSpan * ping;
    const dir = Math.sin(timeSec * fSpeed + fPhase) >= 0 ? 1 : -1;
    const lane = fishRng.range(-0.32, 0.32);
    const pNow = isEW
      ? (() => { const r = creekAtX(parcel.creek, axis); return [axis, r.y + lane * r.halfWidth]; })()
      : (() => { const r = creekAtY(parcel.creek, axis); return [r.x + lane * r.halfWidth, axis]; })();
    const pAhead = isEW
      ? (() => { const r = creekAtX(parcel.creek, axis + dir * 0.4); return [axis + dir * 0.4, r.y + lane * r.halfWidth]; })()
      : (() => { const r = creekAtY(parcel.creek, axis + dir * 0.4); return [r.x + lane * r.halfWidth, axis + dir * 0.4]; })();
    const [fx, fy] = vp.projectGround(pNow);
    const [ax, ay] = vp.projectGround(pAhead);
    if (fx < -24 || fx > cssW + 24 || fy < -24 || fy > cssH + 24) continue;
    const ang = Math.atan2(ay - fy, ax - fx);
    const tailWag = Math.sin(timeSec * 7.5 + i * 2.1) * 0.25;
    const fLen = 5.4 * u;
    ctx.save();
    ctx.translate(fx, fy);
    ctx.rotate(ang);
    ctx.fillStyle = pal.waterDeep;
    ctx.globalAlpha = 0.48;
    // Sleek trout body
    ctx.beginPath();
    ctx.ellipse(0, 0, fLen, fLen * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    // Swishing forked tail fin
    ctx.beginPath();
    ctx.moveTo(-fLen * 0.78, 0);
    ctx.lineTo(-fLen * 1.48, -fLen * 0.36 + tailWag * fLen);
    ctx.lineTo(-fLen * 1.48, fLen * 0.36 + tailWag * fLen);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  // 7. Gentle animated sunlit water caustics drifting along current
  const causticRng = createRng(`${parcel.seed}::caustics`);
  ctx.fillStyle = pal.waterCaustic;
  ctx.globalAlpha = 1;
  for (let i = 0; i < 24; i++) {
    const baseAxis = causticRng.range(-52, 52);
    const flowAxis = ((baseAxis + timeSec * 0.42 + 52) % 104) - 52;
    const frac = causticRng.range(-0.48, 0.48);
    let pt;
    if (isEW) {
      const row = creekAtX(parcel.creek, flowAxis);
      pt = [flowAxis, row.y + frac * row.halfWidth];
    } else {
      const row = creekAtY(parcel.creek, flowAxis);
      pt = [row.x + frac * row.halfWidth, flowAxis];
    }
    const [sx, sy] = vp.projectGround(pt);
    const rx = causticRng.range(7.5, 17.5) * u;
    const ry = rx * 0.34;
    const sway = Math.sin(timeSec * 1.4 + i) * 2.5 * u;
    if (sx < -50 || sx > cssW + 50 || sy < -50 || sy > cssH + 50) continue;
    ctx.beginPath();
    ctx.ellipse(sx + sway, sy, rx, ry, isEW ? 0.28 : -0.35, 0, Math.PI * 2);
    ctx.fill();
  }

  // 8. Soft overhanging upper-bank shadow lip on the water surface
  ctx.strokeStyle = pal.bankLip;
  ctx.globalAlpha = 0.42;
  ctx.lineWidth = Math.max(4.5, vp.scale * 0.36);
  ctx.beginPath();
  leftScreen.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0] + 2.5, p[1] + 2.5) : ctx.lineTo(p[0] + 2.5, p[1] + 2.5)));
  ctx.stroke();

  // 9. Bridge shadow cast onto the creek + downstream white water wakes
  if (parcel.bridge) {
    const bw = parcel.bridge.landingWest;
    const be = parcel.bridge.landingEast;
    const bMid = [lerp(bw[0], be[0], 0.5), lerp(bw[1], be[1], 0.5)];
    const [msx, msy] = vp.projectGround([bMid[0] + 0.55, bMid[1] + 1.05]);
    ctx.save();
    ctx.fillStyle = pal.shadow;
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    ctx.ellipse(
      msx,
      msy,
      parcel.bridge.span * vp.scale * 0.46,
      vp.scale * 1.35,
      isEW ? 0.62 : -0.18,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = pal.rippleBright;
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const t = 0.24 + i * 0.17;
      const drift = (timeSec * 0.9 + i * 0.6) % 2.4;
      const wx = lerp(bw[0], be[0], t) + (isEW ? 1.4 + drift : 0);
      const wy = lerp(bw[1], be[1], t) + (isEW ? 0 : 1.4 + drift);
      const fade = 1 - drift / 2.4;
      const [sx, sy] = vp.projectGround([wx, wy]);
      ctx.globalAlpha = Math.max(0, fade * 0.72);
      ctx.lineWidth = Math.max(1.5, 1.65 * u);
      ctx.beginPath();
      ctx.moveTo(sx - 6.5 * u, sy - 1.2 * u);
      ctx.quadraticCurveTo(sx, sy + 2.6 * u, sx + 6.5 * u, sy - 1.2 * u);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // 9b. Rippling Shoreline Tree-Crown Reflections (picks up Spring pink, Summer emerald, Autumn crimson/gold!)
  ctx.save();
  for (const obj of parcel.objects) {
    if (
      obj.assetId !== 'tree_oak' &&
      obj.assetId !== 'tree_willow' &&
      obj.assetId !== 'tree_apple' &&
      obj.assetId !== 'tree_pine'
    ) {
      continue;
    }
    const [tx, ty] = obj.position;
    const row = isEW ? creekAtX(parcel.creek, tx) : creekAtY(parcel.creek, ty);
    const distFromCenter = isEW ? Math.abs(ty - row.y) : Math.abs(tx - row.x);
    if (distFromCenter > row.halfWidth + 5.8) continue;

    // Project inverted crown reflection slightly downstream / into the water
    const reflPt = isEW
      ? [tx + 0.5, lerp(ty, row.y, 0.52)]
      : [lerp(tx, row.x, 0.52), ty + 0.8];
    const [rx, ry] = vp.projectGround(reflPt);
    if (rx < -90 || rx > cssW + 90 || ry < -90 || ry > cssH + 90) continue;

    const treePal =
      obj.assetId === 'tree_oak'
        ? pal.oak
        : obj.assetId === 'tree_willow'
        ? pal.willow
        : obj.assetId === 'tree_apple'
        ? pal.apple
        : pal.pine;
    const rad = vp.scale * (obj.scale ?? 1) * 1.35;
    ctx.fillStyle = treePal[2];
    ctx.globalAlpha = lighting === 'moonlit' ? 0.16 : isAutumn ? 0.24 : 0.20;
    for (let s = 0; s < 3; s++) {
      const wob = Math.sin(timeSec * 2.1 + tx * 0.7 + s * 1.6) * 2.8 * u;
      ctx.beginPath();
      ctx.ellipse(
        rx + wob,
        ry + s * 4.6 * u,
        rad * (1.0 - s * 0.18),
        rad * 0.24,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  }
  ctx.restore();

  // 10. Seasonal Creek Life:
  //   - Winter: Crystalline frost-edged shoreline ice shelves hugging both shallow banks!
  //   - Spring/Summer/Autumn: Handcrafted lily pads (+ floating spring petals / autumn leaves drifting downstream!)
  if (isWinter) {
    ctx.save();
    const iceFill = lighting === 'moonlit' ? 'rgba(176, 214, 240, 0.42)' : 'rgba(232, 246, 255, 0.62)';
    const iceRim = lighting === 'moonlit' ? 'rgba(218, 240, 255, 0.64)' : 'rgba(255, 255, 255, 0.88)';
    const buildIceShelf = (bank, sign) => {
      const outer = bank.map((p) => vp.projectGround(p));
      const inner = bank.map(([x, y], i) => {
        const globalIdx = i + s0;
        const shelfW = 0.72 + Math.sin(globalIdx * 0.65 + (sign > 0 ? 0 : 2.1)) * 0.34;
        return vp.projectGround(isEW ? [x, y + sign * shelfW] : [x + sign * shelfW, y]);
      });
      ctx.fillStyle = iceFill;
      ctx.beginPath();
      outer.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
      for (let i = inner.length - 1; i >= 0; i--) ctx.lineTo(inner[i][0], inner[i][1]);
      ctx.closePath();
      ctx.fill();

      // Crisp faceted crystalline ice shelf rim
      ctx.strokeStyle = iceRim;
      ctx.lineWidth = Math.max(1.3, 1.55 * u);
      ctx.beginPath();
      inner.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
      ctx.stroke();
    };
    buildIceShelf(leftBank, 1);
    buildIceShelf(rightBank, -1);
    ctx.restore();
  } else {
    const lilyRng = createRng(`${parcel.seed}::lilies`);
    const bridgeMid = parcel.bridge
      ? [
          lerp(parcel.bridge.landingWest[0], parcel.bridge.landingEast[0], 0.5),
          lerp(parcel.bridge.landingWest[1], parcel.bridge.landingEast[1], 0.5),
        ]
      : [0, 0];
    const lilyCount = parcel.archetype === 'pond-meadow' ? 16 : 9;

    for (let i = 0; i < lilyCount; i++) {
      let wx;
      let wy;
      if (isEW) {
        wx = lilyRng.range(-28, 28);
        const row = creekAtX(parcel.creek, wx);
        const side = lilyRng.chance(0.5) ? -1 : 1;
        wy = row.y + side * row.halfWidth * lilyRng.range(0.36, 0.70);
      } else {
        wy = parcel.archetype === 'pond-meadow' && i < 9 ? lilyRng.range(-7, 7) : lilyRng.range(-20, 20);
        const row = creekAtY(parcel.creek, wy);
        const side = lilyRng.chance(0.5) ? -1 : 1;
        wx = row.x + side * row.halfWidth * lilyRng.range(0.36, 0.72);
      }
      if (dist2([wx, wy], bridgeMid) < 5.2) continue;

      const bob = Math.sin(timeSec * 1.6 + i * 1.3) * 0.85 * u;
      const [sx, sy] = vp.projectGround([wx, wy]);
      const r = lilyRng.range(4.4, 7.2) * u * (isSpring ? 0.86 : 1.0);
      const notch = lilyRng.range(0, Math.PI * 2);
      if (sx < -40 || sx > cssW + 40 || sy < -40 || sy > cssH + 40) continue;

      // Soft cast reflection underneath pad
      ctx.fillStyle = pal.waterReflect;
      ctx.beginPath();
      ctx.ellipse(sx + 1.4 * u, sy + bob + 2.0 * u, r * 1.06, r * 0.64, 0, 0, Math.PI * 2);
      ctx.fill();

      // Notched emerald/olive lily pad leaf
      ctx.fillStyle = pal.lilyPad[1];
      ctx.strokeStyle = pal.lilyPad[0];
      ctx.lineWidth = Math.max(0.95, 1.05 * u);
      ctx.beginPath();
      ctx.moveTo(sx, sy + bob);
      ctx.ellipse(sx, sy + bob, r, r * 0.62, 0, notch + 0.30, notch + Math.PI * 2 - 0.30);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Sunlit upper-left pad lobe highlight
      ctx.fillStyle = pal.lilyPad[2];
      ctx.beginPath();
      ctx.ellipse(sx - r * 0.20, sy + bob - r * 0.12, r * 0.46, r * 0.25, -0.2, 0, Math.PI * 2);
      ctx.fill();

      // Multi-petal lotus / water-lily blossom in Spring & Summer (dormant in Autumn!)
      if (!isAutumn && i % 3 === 0) {
        const bx = sx + r * 0.08;
        const by = sy + bob - 1.2 * u;
        const br = Math.max(1.8, 1.9 * u);
        ctx.fillStyle = pal.lilyBloom;
        ctx.strokeStyle = pal.lilyPad[0];
        ctx.lineWidth = Math.max(0.7, 0.72 * u);
        for (let p = 0; p < 4; p++) {
          const pa = p * (Math.PI * 0.5) + 0.35;
          ctx.beginPath();
          ctx.ellipse(bx + Math.cos(pa) * br * 0.65, by + Math.sin(pa) * br * 0.45, br * 0.85, br * 0.55, pa, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.fillStyle = '#f5cb5c';
        ctx.beginPath();
        ctx.arc(bx, by, Math.max(1.1, 1.15 * u), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Floating Spring Blossom Petals & Autumn Leaves drifting gently downstream along the creek current!
    if (isAutumn || (isSpring && pal.springBlossoms)) {
      const floatRng = createRng(`${parcel.seed}::creek-floaters`);
      const cols = isAutumn
        ? ['#d94432', '#e87d28', '#f2bd38', '#c43e2b']
        : ['#ffd1e0', '#fff7ed', '#f79fba', '#ffe3ec'];
      const floatCount = isAutumn ? 18 : 14;
      ctx.save();
      for (let i = 0; i < floatCount; i++) {
        const baseAxis = floatRng.range(-48, 48);
        const speed = floatRng.range(0.55, 0.92);
        const flowAxis = ((baseAxis + timeSec * speed + 48) % 96) - 48;
        const lane = floatRng.range(-0.52, 0.52);
        const pt = isEW
          ? (() => { const r = creekAtX(parcel.creek, flowAxis); return [flowAxis, r.y + lane * r.halfWidth]; })()
          : (() => { const r = creekAtY(parcel.creek, flowAxis); return [r.x + lane * r.halfWidth, flowAxis]; })();
        const [fx, fy] = vp.projectGround(pt);
        if (fx < -24 || fx > cssW + 24 || fy < -24 || fy > cssH + 24) continue;
        const spin = Math.sin(timeSec * 1.4 + i * 1.7) * 0.6 + i;
        const rx = (isAutumn ? 3.8 : 2.8) * u;
        const ry = (isAutumn ? 2.1 : 1.7) * u;

        // Delicate trailing water ring around floating leaf
        ctx.strokeStyle = pal.rippleBright;
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = 0.85 * u;
        ctx.beginPath();
        ctx.ellipse(fx, fy + 0.6 * u, rx * 1.55, ry * 1.35, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.save();
        ctx.globalAlpha = lighting === 'moonlit' ? 0.78 : 0.94;
        ctx.translate(fx, fy);
        ctx.rotate(spin);
        ctx.fillStyle = cols[i % cols.length];
        ctx.strokeStyle = pal.ink;
        ctx.lineWidth = 0.65 * u;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        if (isAutumn) ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }
  }

  // 11. Crisp gently drifting surface current chevrons & 4-point star sun sparkles
  const ripRng = createRng(`${parcel.seed}::ripples`);
  ctx.lineCap = 'round';
  for (let i = 0; i < 48; i++) {
    const baseAxis = ripRng.range(-50, 50);
    const flowAxis = ((baseAxis + timeSec * 0.62 + 50) % 100) - 50;
    const frac = ripRng.range(-0.62, 0.62);
    let pt;
    if (isEW) {
      const row = creekAtX(parcel.creek, flowAxis);
      pt = [flowAxis, row.y + frac * row.halfWidth];
    } else {
      const row = creekAtY(parcel.creek, flowAxis);
      pt = [row.x + frac * row.halfWidth, flowAxis];
    }
    const [sx, sy] = vp.projectGround(pt);
    const len = ripRng.range(6.8, 17.5) * u;
    if (sx < -45 || sx > cssW + 45 || sy < -45 || sy > cssH + 45) continue;

    ctx.strokeStyle = i % 3 === 0 ? pal.rippleBright : pal.rippleMid;
    ctx.lineWidth = (i % 3 === 0 ? 1.65 : 1.18) * u;
    ctx.beginPath();
    ctx.moveTo(sx - len * 0.48, sy - 1.3 * u);
    ctx.quadraticCurveTo(sx, sy + 2.2 * u, sx + len * 0.48, sy - 0.8 * u);
    ctx.stroke();

    // Crisp 4-point pixel-friendly diamond star-glint sparkles twinkling on the water!
    if (i % 5 === 0) {
      const pulse = Math.sin(timeSec * 2.8 + i * 2.1);
      if (pulse > 0.15) {
        const starR = (2.2 + pulse * 1.9) * u;
        const gx = sx + 2 * u;
        const gy = sy - 0.6 * u;
        ctx.fillStyle = pal.waterSparkle;
        ctx.globalAlpha = Math.min(1, 0.45 + pulse * 0.65);
        ctx.beginPath();
        ctx.moveTo(gx, gy - starR);
        ctx.lineTo(gx + starR * 0.30, gy - starR * 0.30);
        ctx.lineTo(gx + starR, gy);
        ctx.lineTo(gx + starR * 0.30, gy + starR * 0.30);
        ctx.lineTo(gx, gy + starR);
        ctx.lineTo(gx - starR * 0.30, gy + starR * 0.30);
        ctx.lineTo(gx - starR, gy);
        ctx.lineTo(gx - starR * 0.30, gy - starR * 0.30);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
  }

  // 12. Warm bridge-lantern, cottage/watermill hearth & Aurora Borealis water reflections!
  if (pal.emissiveStrength > 0) {
    ctx.save();
    if (parcel.bridge) {
      const end = parcel.bridge.landingEast;
      let rx;
      let ry;
      if (isEW) {
        const row = creekAtX(parcel.creek, end[0] + 0.5);
        rx = end[0] + 0.5;
        ry = lerp(row.bottomY, row.y, 0.25);
      } else {
        const row = creekAtY(parcel.creek, end[1] + 0.6);
        rx = lerp(row.rightX, row.x, 0.25);
        ry = end[1] + 0.8;
      }
      const [lx, ly] = vp.projectGround([rx, ry]);
      for (let k = 0; k < 5; k++) {
        const wobble = Math.sin(timeSec * 2.8 + k * 1.4) * 3.5 * u;
        const w = (13 - k * 1.6) * u;
        ctx.fillStyle = `rgba(255, 224, 138, ${pal.emissiveStrength * (0.48 - k * 0.07)})`;
        ctx.beginPath();
        ctx.ellipse(lx + wobble, ly + k * 5.2 * u, w, 2.0 * u, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Warm flickering window glow reflected in creek water near Cottage or Stone Watermill!
    for (const obj of parcel.objects) {
      if (obj.assetId !== 'cottage_timber' && obj.assetId !== 'watermill_stone') continue;
      const [bx, by] = obj.position;
      const row = isEW ? creekAtX(parcel.creek, bx) : creekAtY(parcel.creek, by);
      const distC = isEW ? Math.abs(by - row.y) : Math.abs(bx - row.x);
      if (distC > row.halfWidth + 11.5) continue;
      const reflWorld = isEW ? [bx, row.y] : [row.x, by + 1.4];
      const [wx, wy] = vp.projectGround(reflWorld);
      for (let k = 0; k < 6; k++) {
        const wobble = Math.sin(timeSec * 2.5 + k * 1.3 + bx) * 4.2 * u;
        const rw = (18 - k * 2.0) * u;
        ctx.fillStyle = `rgba(255, 212, 118, ${pal.emissiveStrength * (0.38 - k * 0.05)})`;
        ctx.beginPath();
        ctx.ellipse(wx + wobble, wy + k * 5.8 * u, rw, 2.3 * u, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Rippling Emerald-Violet Northern Aurora reflection in the dark winter creek on Starlight Eve!
    if (activeEvent?.id === 'winter_starlight' && lighting !== 'day') {
      ctx.globalCompositeOperation = 'screen';
      for (let k = 0; k < 7; k++) {
        const rowIdx = Math.floor(((k + 0.5) / 7) * (fullCenter.length - 1));
        const row = fullCenter[rowIdx];
        if (!row) continue;
        const [ax, ay] = vp.projectGround([row.x, row.y]);
        const wob = Math.sin(timeSec * 1.6 + k * 1.4) * 7 * u;
        ctx.fillStyle = k % 2 === 0 ? 'rgba(90, 245, 182, 0.24)' : 'rgba(148, 162, 255, 0.20)';
        ctx.beginPath();
        ctx.ellipse(ax + wob, ay, 24 * u, 6.5 * u, -0.25, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  ctx.restore();

  // 13. Crisp overhanging 2-tone grass tufts peeking lightly along both creek banks
  const edgeRng = createRng(`${parcel.seed}::bank-tufts`);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.2, 1.35 * u);
  for (let i = 10; i < allLeftScreen.length - 10; i += 3) {
    if (edgeRng.chance(0.48)) {
      const [bx, by] = allLeftScreen[i];
      if (bx >= -20 && bx <= cssW + 20 && by >= -20 && by <= cssH + 20) {
        ctx.strokeStyle = pal.meadowDeep;
        ctx.beginPath();
        ctx.moveTo(bx - 1 * u, by);
        ctx.lineTo(bx + 3.2 * u, by - 3.6 * u);
        ctx.moveTo(bx - 2 * u, by + 1 * u);
        ctx.lineTo(bx + 1.5 * u, by - 4.4 * u);
        ctx.stroke();
      }
    }
    if (edgeRng.chance(0.48)) {
      const [bx, by] = allRightScreen[i];
      if (bx >= -20 && bx <= cssW + 20 && by >= -20 && by <= cssH + 20) {
        ctx.strokeStyle = pal.meadowSun;
        ctx.beginPath();
        ctx.moveTo(bx + 1 * u, by);
        ctx.lineTo(bx - 3.0 * u, by - 3.6 * u);
        ctx.moveTo(bx + 2 * u, by + 1 * u);
        ctx.lineTo(bx - 1.2 * u, by - 4.2 * u);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

/**
 * Draws etched silver-white figure-8 & oval skate-blade arcs on a frozen winter pond.
 */
function drawFrozenSkateEtchings(ctx, pond, vp, u, night, timeSec = 0) {
  const [cx, cy] = pond.center;
  const rx = (pond.rx || 3.8) * 0.62;
  const ry = (pond.ry || 3.0) * 0.62;
  const cosA = Math.cos(pond.angle || 0);
  const sinA = Math.sin(pond.angle || 0);
  const toScreen = (lx, ly) =>
    vp.projectGround([cx + lx * cosA - ly * sinA, cy + lx * sinA + ly * cosA]);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Primary figure-8 loop carved smoothly by skaters
  const loops = [
    { scale: 1.0, phase: 0, alpha: night ? 0.34 : 0.52, width: 1.15 * u },
    { scale: 0.86, phase: 0.35, alpha: night ? 0.22 : 0.34, width: 0.85 * u },
  ];
  for (const lp of loops) {
    ctx.strokeStyle = night
      ? `rgba(215, 240, 255, ${lp.alpha})`
      : `rgba(255, 255, 255, ${lp.alpha})`;
    ctx.lineWidth = lp.width;
    ctx.beginPath();
    const steps = 44;
    for (let i = 0; i <= steps; i++) {
      const th = (i / steps) * Math.PI * 2 + lp.phase;
      const lx = Math.sin(th) * rx * lp.scale;
      const ly = Math.sin(th) * Math.cos(th) * ry * 1.48 * lp.scale;
      const [sx, sy] = toScreen(lx, ly);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
  }

  // Subtle crystalline ice sparkle glints along the frozen rink
  for (let i = 0; i < 6; i++) {
    const pulse = Math.sin(timeSec * 2.2 + i * 1.7);
    if (pulse <= 0.25) continue;
    const th = (i / 6) * Math.PI * 2 + 0.4;
    const [gx, gy] = toScreen(Math.cos(th) * rx * 0.65, Math.sin(th) * ry * 0.65);
    const r = (2.1 + pulse * 1.6) * u;
    ctx.fillStyle = night ? 'rgba(218, 242, 255, 0.72)' : 'rgba(255, 255, 255, 0.88)';
    ctx.beginPath();
    ctx.moveTo(gx, gy - r);
    ctx.lineTo(gx + r * 0.28, gy - r * 0.28);
    ctx.lineTo(gx + r, gy);
    ctx.lineTo(gx + r * 0.28, gy + r * 0.28);
    ctx.lineTo(gx, gy + r);
    ctx.lineTo(gx - r * 0.28, gy + r * 0.28);
    ctx.lineTo(gx - r, gy);
    ctx.lineTo(gx - r * 0.28, gy - r * 0.28);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Renders a parcel's natural pond (`meadow-pond`) in all 4 seasons —
 * including lush summer lily pads & crystalline frozen winter ice with
 * etched skate marks when farmers skate (for both standalone ponds & `pond-meadow` basins!).
 */
export function renderMeadowPond(ctx, parcel, vp, pal, timeSec = 0, options = {}) {
  const pond = parcel.pond;
  if (!pond) return;

  const { season = pal.season || 'summer', lighting = 'day', skatingActive = false, iceHole = null } = options;
  const isSpring = season === 'spring';
  const isAutumn = season === 'autumn';
  const isWinter = season === 'winter' || !!pal.snowy;
  const night = lighting === 'moonlit';
  const u = Math.max(0.65, Math.min(2.6, vp.scale / 19));

  const drawClassicIceHole = () => {
    if (!iceHole || !iceHole.pos) return;
    const [hx, hy] = iceHole.pos;
    const [sx, sy] = vp.projectGround([hx, hy]);
    const refreeze = Math.max(0, Math.min(1, iceHole.refreezeProgress || 0));
    const rOut = Math.max(5.5, vp.scale * 0.54);
    const rIn = Math.max(2.6, vp.scale * 0.34 * (1 - refreeze * 0.72));
    ctx.save();
    ctx.fillStyle = night ? 'rgba(182, 214, 238, 0.55)' : 'rgba(246, 252, 255, 0.84)';
    ctx.beginPath();
    ctx.ellipse(sx, sy, rOut, rOut * 0.56, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = night ? '#123149' : '#184e6e';
    ctx.strokeStyle = night ? '#5ea4cf' : '#8ec6e6';
    ctx.lineWidth = Math.max(1.0, vp.scale * 0.05);
    ctx.beginPath();
    ctx.ellipse(sx, sy, rIn, rIn * 0.56, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };

  // For `creek-basin` (`pond-meadow` archetype like LILY-44), the creek itself already painted the pool;
  // in Winter, layer a luminous frozen skating sheet + crystal sheen & etched skate trails over the basin!
  if (pond.kind === 'creek-basin') {
    if (!isWinter) return;
    const [cx, cy] = pond.center;
    const rx = pond.rx * 0.92;
    const ry = pond.ry * 0.92;
    const pts = [];
    for (let k = 0; k < 24; k++) {
      const th = (k / 24) * Math.PI * 2;
      pts.push(vp.projectGround([cx + Math.cos(th) * rx, cy + Math.sin(th) * ry]));
    }
    const [scx, scy] = vp.projectGround([cx, cy]);
    const sr = Math.max(24, vp.scale * Math.max(rx, ry));

    ctx.save();
    tracePoly(ctx, pts);
    const iceGrad = ctx.createRadialGradient(scx - sr * 0.16, scy - sr * 0.12, sr * 0.08, scx, scy, sr * 1.15);
    if (night) {
      iceGrad.addColorStop(0, 'rgba(138, 192, 232, 0.56)');
      iceGrad.addColorStop(0.65, 'rgba(98, 152, 202, 0.42)');
      iceGrad.addColorStop(1, 'rgba(196, 226, 248, 0.22)');
    } else if (lighting === 'golden') {
      iceGrad.addColorStop(0, 'rgba(255, 240, 232, 0.62)');
      iceGrad.addColorStop(0.62, 'rgba(192, 218, 242, 0.52)');
      iceGrad.addColorStop(1, 'rgba(242, 248, 255, 0.26)');
    } else {
      iceGrad.addColorStop(0, 'rgba(224, 246, 255, 0.68)');
      iceGrad.addColorStop(0.65, 'rgba(168, 216, 244, 0.52)');
      iceGrad.addColorStop(1, 'rgba(242, 250, 255, 0.25)');
    }
    ctx.fillStyle = iceGrad;
    ctx.fill();
    ctx.clip();

    // Diagonal glassy ice sheen streaks
    ctx.strokeStyle = night ? 'rgba(216, 240, 255, 0.22)' : 'rgba(255, 255, 255, 0.46)';
    ctx.lineWidth = 4.5 * u;
    for (let s = -2; s <= 2; s++) {
      ctx.beginPath();
      ctx.moveTo(scx - sr + s * 14 * u, scy + sr * 0.5);
      ctx.lineTo(scx + sr * 0.5 + s * 14 * u, scy - sr * 0.65);
      ctx.stroke();
    }
    if (skatingActive && !iceHole) {
      drawFrozenSkateEtchings(ctx, pond, vp, u, night, timeSec);
    }
    if (iceHole) drawClassicIceHole();
    ctx.restore();
    return;
  }

  // Standalone natural Meadow Pond (`kind === 'meadow-pond'`)
  if (!pond.outline || pond.outline.length < 3) return;
  const screenPoly = pond.outline.map((p) => vp.projectGround(p));
  const [scx, scy] = vp.projectGround(pond.center);
  const screenR = Math.max(20, vp.scale * Math.max(pond.rx, pond.ry));

  // Quick viewport cull
  const pad = screenR + 60;
  if (scx < -pad || scx > vp.canvasW + pad || scy < -pad || scy > vp.canvasH + pad) return;

  ctx.save();

  // 1. Grounded bank verge & undercut shore lip
  tracePoly(ctx, screenPoly);
  ctx.strokeStyle = isWinter ? (night ? '#6f8ea8' : '#b8cde0') : pal.bankEarth;
  ctx.lineWidth = Math.max(6.5, vp.scale * 0.52);
  ctx.lineJoin = 'round';
  ctx.stroke();

  tracePoly(ctx, screenPoly);
  ctx.strokeStyle = isWinter ? (night ? '#4e6c88' : '#8aaac4') : pal.bankLip;
  ctx.lineWidth = Math.max(3.6, vp.scale * 0.28);
  ctx.stroke();

  // 2. Main fill (Frozen glassy winter ice OR luminous turquoise pond water!)
  tracePoly(ctx, screenPoly);
  if (isWinter) {
    const iceGrad = ctx.createRadialGradient(
      scx - screenR * 0.18,
      scy - screenR * 0.16,
      screenR * 0.08,
      scx,
      scy,
      screenR * 1.15
    );
    if (night) {
      iceGrad.addColorStop(0, '#78aacf');
      iceGrad.addColorStop(0.55, '#598bb4');
      iceGrad.addColorStop(0.86, '#8ab4d4');
      iceGrad.addColorStop(1, '#b8d6ea');
    } else if (lighting === 'golden') {
      iceGrad.addColorStop(0, '#eef4fa');
      iceGrad.addColorStop(0.52, '#bcd6eb');
      iceGrad.addColorStop(0.86, '#dceaf5');
      iceGrad.addColorStop(1, '#f5efe8');
    } else {
      iceGrad.addColorStop(0, '#d8f1ff');
      iceGrad.addColorStop(0.52, '#a2d2ee');
      iceGrad.addColorStop(0.85, '#cde8f8');
      iceGrad.addColorStop(1, '#edf7fd');
    }
    ctx.fillStyle = iceGrad;
  } else {
    const waterGrad = ctx.createRadialGradient(
      scx - screenR * 0.14,
      scy - screenR * 0.12,
      screenR * 0.1,
      scx,
      scy,
      screenR * 1.1
    );
    waterGrad.addColorStop(0, pal.waterDeep);
    waterGrad.addColorStop(0.58, pal.waterMid);
    waterGrad.addColorStop(1, pal.waterShallow);
    ctx.fillStyle = waterGrad;
  }
  ctx.fill();
  ctx.clip();

  if (isWinter) {
    // Translucent frosted shoreline ice rim
    tracePoly(ctx, screenPoly);
    ctx.strokeStyle = night ? 'rgba(205, 232, 250, 0.38)' : 'rgba(255, 255, 255, 0.68)';
    ctx.lineWidth = Math.max(5.5, vp.scale * 0.45);
    ctx.stroke();

    // Diagonal crystalline specular reflection bands
    ctx.strokeStyle = night ? 'rgba(218, 242, 255, 0.22)' : 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 4.0 * u;
    for (let s = -2; s <= 2; s++) {
      ctx.beginPath();
      ctx.moveTo(scx - screenR + s * 13 * u, scy + screenR * 0.55);
      ctx.lineTo(scx + screenR * 0.6 + s * 13 * u, scy - screenR * 0.65);
      ctx.stroke();
    }

    // Subtle trapped winter bubbles beneath the ice
    const bubRng = createRng(`${parcel.seed}::pond-ice-bubbles`);
    ctx.fillStyle = night ? 'rgba(210, 238, 255, 0.24)' : 'rgba(255, 255, 255, 0.44)';
    for (let b = 0; b < 9; b++) {
      const bx = scx + bubRng.range(-screenR * 0.52, screenR * 0.52);
      const by = scy + bubRng.range(-screenR * 0.34, screenR * 0.34);
      ctx.beginPath();
      ctx.arc(bx, by, bubRng.range(1.0, 2.2) * u, 0, Math.PI * 2);
      ctx.fill();
    }

    if (skatingActive && !iceHole) {
      drawFrozenSkateEtchings(ctx, pond, vp, u, night, timeSec);
    }
    if (iceHole) drawClassicIceHole();
  } else {
    // Open water: sandy shallow verge, gentle breathing ripples, lily pads & sparkles!
    tracePoly(ctx, screenPoly);
    ctx.strokeStyle = pal.bankSand;
    ctx.globalAlpha = 0.42;
    ctx.lineWidth = Math.max(5.5, vp.scale * 0.48);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Gentle expanding calm pond rings
    const ringCount = 3;
    for (let r = 0; r < ringCount; r++) {
      const phase = ((timeSec * 0.22 + r / ringCount) % 1);
      const radX = (0.22 + phase * 0.55) * screenR * 0.72;
      const radY = radX * 0.52;
      ctx.strokeStyle = pal.rippleBright;
      ctx.globalAlpha = Math.sin(phase * Math.PI) * 0.35;
      ctx.lineWidth = 1.2 * u;
      ctx.beginPath();
      ctx.ellipse(scx, scy, radX, radY, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Floating lily pads with soft pink/cream water lilies (Spring/Summer) or autumn leaves!
    const padRng = createRng(`${parcel.seed}::pond-pads`);
    const padCount = isAutumn ? 6 : 5;
    for (let i = 0; i < padCount; i++) {
      const ang = (i / padCount) * Math.PI * 2 + padRng.range(-0.35, 0.35);
      const distF = padRng.range(0.32, 0.66);
      const lx = Math.cos(ang) * pond.rx * distF;
      const ly = Math.sin(ang) * pond.ry * distF;
      const cosA = Math.cos(pond.angle || 0);
      const sinA = Math.sin(pond.angle || 0);
      const wx = pond.center[0] + lx * cosA - ly * sinA;
      const wy = pond.center[1] + lx * sinA + ly * cosA;
      const bob = Math.sin(timeSec * 1.4 + i * 1.9) * 0.9 * u;
      const [px, py] = vp.projectGround([wx, wy]);

      if (isAutumn) {
        ctx.fillStyle = i % 2 === 0 ? '#df7230' : '#e8b342';
        ctx.beginPath();
        ctx.ellipse(px, py + bob, 3.8 * u, 2.1 * u, ang, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const pr = padRng.range(4.4, 6.2) * u;
        ctx.fillStyle = night ? '#2e6b4d' : '#4a9858';
        ctx.beginPath();
        ctx.ellipse(px, py + bob, pr, pr * 0.58, 0, 0.35, Math.PI * 2 - 0.15);
        ctx.lineTo(px, py + bob);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = night ? '#1c4732' : '#2e6e3a';
        ctx.lineWidth = 0.9 * u;
        ctx.stroke();
        // Delicate blossom on two lily pads
        if (i < 2) {
          ctx.fillStyle = isSpring ? '#ffd6e6' : '#ffbfd6';
          for (let p = 0; p < 5; p++) {
            const pa = (p / 5) * Math.PI * 2 + timeSec * 0.08;
            ctx.beginPath();
            ctx.ellipse(
              px + Math.cos(pa) * 2.1 * u,
              py + bob - 0.8 * u + Math.sin(pa) * 1.1 * u,
              2.0 * u,
              1.1 * u,
              pa,
              0,
              Math.PI * 2
            );
            ctx.fill();
          }
          ctx.fillStyle = '#ffd55a';
          ctx.beginPath();
          ctx.arc(px, py + bob - 0.8 * u, 1.1 * u, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Twinkling water star sparkles
    for (let i = 0; i < 4; i++) {
      const pulse = Math.sin(timeSec * 2.5 + i * 2.3);
      if (pulse <= 0.2) continue;
      const ang = i * 1.65 + 0.5;
      const [gx, gy] = vp.projectGround([
        pond.center[0] + Math.cos(ang) * pond.rx * 0.45,
        pond.center[1] + Math.sin(ang) * pond.ry * 0.45,
      ]);
      const r = (2.0 + pulse * 1.5) * u;
      ctx.fillStyle = pal.waterSparkle;
      ctx.globalAlpha = 0.5 + pulse * 0.45;
      ctx.beginPath();
      ctx.moveTo(gx, gy - r);
      ctx.lineTo(gx + r * 0.28, gy - r * 0.28);
      ctx.lineTo(gx + r, gy);
      ctx.lineTo(gx + r * 0.28, gy + r * 0.28);
      ctx.lineTo(gx, gy + r);
      ctx.lineTo(gx - r * 0.28, gy + r * 0.28);
      ctx.lineTo(gx - r, gy);
      ctx.lineTo(gx - r * 0.28, gy - r * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  ctx.restore();

  // 3. Soft bank grass tufts around the pond edge (non-winter)
  if (!isWinter) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1.15, 1.3 * u);
    for (let i = 0; i < screenPoly.length; i += 2) {
      const [bx, by] = screenPoly[i];
      ctx.strokeStyle = i % 4 === 0 ? pal.meadowSun : pal.meadowDeep;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + (i % 4 === 0 ? 2.6 : -2.6) * u, by - 3.6 * u);
      ctx.stroke();
    }
    ctx.restore();
  }
}
