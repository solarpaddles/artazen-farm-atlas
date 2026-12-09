/**
 * Dedicated Atmospheric, Lighting & Gentle Living Details pass:
 * - Soft drifting cloud shadows gliding slowly across the meadow
 * - Warm sunlit / golden-hour / moonlit color washes
 * - Daytime bees & occasional colorful butterflies crossing the clearing
 * - Golden Hour & Moonlit emissive window/lantern blooms + drifting fireflies
 */

const BUTTERFLY_COLORS = ['#ffd452', '#fff7e0', '#f79ab2', '#8fd3ff'];
const PETAL_COLORS = ['#ffd6e3', '#fff7e8', '#ffe3a8', '#f5b5cb'];
const AUTUMN_LEAF_COLORS = ['#d94432', '#e87d28', '#f2bd38', '#b83828', '#d96b27'];

function seedHash01(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 10000) / 10000;
}

/**
 * Computes deterministic, server-clock-aligned weather micro-state (wind gusts, cloud drift phase,
 * and storm intensity pulse) so multiple screens viewing the same farm share identical gusts & clouds!
 */
export function computeWeatherMicroState(parcel, timeSec = 0, weather = 'clear', weatherMicro = null) {
  const seedPhase =
    weatherMicro && Number.isFinite(weatherMicro.gustSeed)
      ? weatherMicro.gustSeed
      : seedHash01(parcel?.seed || 'WILLOW-07') * 62.83;
  const gustBias =
    weatherMicro && Number.isFinite(weatherMicro.gustBias) ? weatherMicro.gustBias : 0;
  const rawWave =
    0.5 +
    0.32 * Math.sin(timeSec * 0.23 + seedPhase) +
    0.18 * Math.sin(timeSec * 0.57 + seedPhase * 1.7 + 1.3);
  const gust = Math.max(0, Math.min(1, rawWave + gustBias));
  // Bounded analytic integral of the AC gust wave so adding `gustOffset` to `timeSec * baseSpeed`
  // smoothly modulates particle speed without EVER multiplying epoch `timeSec` by a time-varying term!
  const gustOffset =
    -(0.32 / 0.23) * Math.cos(timeSec * 0.23 + seedPhase) -
    (0.18 / 0.57) * Math.cos(timeSec * 0.57 + seedPhase * 1.7 + 1.3);
  const baseWind =
    weather === 'storm' || weather === 'blizzard'
      ? 1.55
      : weather === 'rain' || weather === 'snow' || weather === 'blossoms'
        ? 1.1
        : 0.72;
  return {
    gust,
    gustOffset,
    windSpeed: baseWind * (0.72 + gust * 0.65),
    seedPhase,
  };
}

export function renderAtmosphere(ctx, parcel, vp, pal, options = {}) {
  const {
    lighting = 'day',
    season = 'summer',
    weather = 'clear',
    timeSec = 0,
    emissiveLights = [],
    pixelArt = false,
    weatherMicro = null,
  } = options;
  const { canvasW: cssW, canvasH: cssH } = vp;
  const harshWeather = weather === 'rain' || weather === 'storm' || weather === 'snow' || weather === 'blizzard';
  const micro = computeWeatherMicroState(parcel, timeSec, weather, weatherMicro);

  // 1. World-anchored sculpted drifting cumulus cloud shadows (identical world position across every screen & zoom!)
  if (!pixelArt && !harshWeather) {
    ctx.save();
    const cloudCount = lighting === 'moonlit' ? 2 : 3;
    const baseOpacity =
      season === 'winter'
        ? 0.36
        : lighting === 'moonlit'
        ? 0.48
        : lighting === 'golden'
        ? 0.72
        : 0.78;
    ctx.globalAlpha = baseOpacity;
    const worldSpanX = 112;
    const scaleRatio = Math.max(0.45, Math.min(2.4, (vp.scale || 18) / 18));
    for (let i = 0; i < cloudCount; i++) {
      const worldSpeed = 0.75 + i * 0.24;
      const wx = (((timeSec * worldSpeed + micro.seedPhase * 3.1 + i * 37.5) % worldSpanX) + worldSpanX) % worldSpanX - worldSpanX * 0.5;
      const wy = -14 + i * 13.5 + Math.sin(timeSec * 0.11 + i * 1.7 + micro.seedPhase) * 3.8;
      const [cx, cy] = vp.projectGround([wx, wy]);
      // Wide, ultra-soft feathered multi-lobe silhouette scaled cleanly with zoom
      const lobes = [
        [0, 0, (175 + i * 26) * scaleRatio, (76 + i * 12) * scaleRatio],
        [-95 * scaleRatio, 18 * scaleRatio, (115 + i * 14) * scaleRatio, (54 + i * 8) * scaleRatio],
        [98 * scaleRatio, -14 * scaleRatio, (124 + i * 16) * scaleRatio, (56 + i * 8) * scaleRatio],
      ];
      for (const [ox, oy, rx, ry] of lobes) {
        const g = ctx.createRadialGradient(cx + ox, cy + oy, rx * 0.05, cx + ox, cy + oy, rx);
        g.addColorStop(0, pal.cloudShadow);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(cx + ox, cy + oy, rx, ry, -0.20, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // 1b. Soft diagonal Golden Hour warm sunbeams filtering lazily across the upper-left meadow!
  if (!pixelArt && !harshWeather && lighting === 'golden') {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 3; i++) {
      const shift = Math.sin(timeSec * 0.18 + i * 2.1) * 24;
      const x0 = cssW * (0.04 + i * 0.24) + shift;
      const wTop = 90 + i * 22;
      const wBot = 175 + i * 30;
      const rayGrad = ctx.createLinearGradient(x0, 0, x0 + 220, cssH * 0.72);
      rayGrad.addColorStop(0, 'rgba(255, 224, 142, 0.11)');
      rayGrad.addColorStop(0.55, 'rgba(255, 206, 118, 0.04)');
      rayGrad.addColorStop(1, 'rgba(255, 206, 118, 0)');
      ctx.fillStyle = rayGrad;
      ctx.beginPath();
      ctx.moveTo(x0, 0);
      ctx.lineTo(x0 + wTop, 0);
      ctx.lineTo(x0 + 235 + wBot, cssH * 0.76);
      ctx.lineTo(x0 + 235, cssH * 0.76);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // 2. Daytime / Golden Hour ambient pollinators (sheltered indoors during rain, snow & winter!)
  if (lighting !== 'moonlit' && !harshWeather && season !== 'winter') {
    const hives = (parcel.objects || []).filter((o) => o.assetId === 'hive_cedar');
    const apiary = parcel.farmAreas.find((f) => f.farmId === 'honey');
    if (hives.length || apiary) {
      const beeCount = hives.length ? Math.min(10, hives.length * 2) : 6;
      for (let i = 0; i < beeCount; i++) {
        const host = hives.length ? hives[i % hives.length].position : apiary.center;
        const speed = 1.05 + (i % 3) * 0.26;
        const a = timeSec * speed + i * 1.95;
        const rx = hives.length ? 0.95 + (i % 2) * 0.55 : 2.2 + (i % 2) * 1.2;
        const ry = hives.length ? 0.72 + ((i + 1) % 2) * 0.45 : 1.55;
        const bx = host[0] + Math.cos(a) * rx;
        const by = host[1] + Math.sin(a * 1.35) * ry + 0.35;
        const bz = 1.12 + Math.sin(timeSec * 3.6 + i * 1.3) * 0.38;
        const [sx, sy] = vp.project([bx, by, bz]);
        const dir = -Math.sin(a) >= 0 ? 1 : -1;
        const wingBeat = Math.abs(Math.sin(timeSec * 24 + i * 2.1));

        ctx.save();
        ctx.translate(sx, sy);
        // Tiny fluttering translucent wings on top
        ctx.fillStyle = 'rgba(250, 253, 255, 0.92)';
        ctx.strokeStyle = 'rgba(56, 44, 28, 0.62)';
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.ellipse(-1.5, -2.6 - wingBeat * 1.3, 2.7, 1.55, -0.45, 0, Math.PI * 2);
        ctx.ellipse(1.5, -2.6 - wingBeat * 1.3, 2.7, 1.55, 0.45, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Cute golden oval body with crisp dark honeybee stripes!
        ctx.fillStyle = '#ffd54a';
        ctx.strokeStyle = pal.ink;
        ctx.lineWidth = 0.95;
        ctx.beginPath();
        ctx.ellipse(0, 0, 3.6, 2.45, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = '#24180d';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(-1.0, -2.1);
        ctx.lineTo(-1.0, 2.1);
        ctx.moveTo(1.1, -2.0);
        ctx.lineTo(1.1, 2.0);
        ctx.stroke();

        // Tiny dark head dot facing flight direction
        ctx.fillStyle = '#24180d';
        ctx.beginPath();
        ctx.arc(dir * 2.8, -0.1, 1.05, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Cheerful butterflies drifting across the meadow (+ extra flutterers over flower farms!)
    const flowerFarm = parcel.farmAreas.find((f) => f.farmId === 'flower');
    const butterflyCount = flowerFarm ? 7 : 3;
    for (let i = 0; i < butterflyCount; i++) {
      const overFlowers = flowerFarm && i >= 3;
      const t = timeSec * (0.22 + (i % 4) * 0.05) + i * 2.1;
      const wx = overFlowers
        ? flowerFarm.center[0] + Math.sin(t * 1.1) * (flowerFarm.w * 0.34)
        : Math.sin(t * 0.7) * 18 + (i - 1) * 7;
      const wy = overFlowers
        ? flowerFarm.center[1] + Math.cos(t * 0.9) * (flowerFarm.d * 0.34)
        : Math.cos(t * 0.55) * 11 + (i - 1) * 3;
      const wz = (overFlowers ? 1.5 : 2.0) + Math.sin(timeSec * 2.8 + i) * 0.55;
      const [sx, sy] = vp.project([wx, wy, wz]);
      const flap = Math.abs(Math.sin(timeSec * 8.5 + i * 1.9));
      const wingW = 1.4 + flap * 3.0;
      ctx.fillStyle = BUTTERFLY_COLORS[i % BUTTERFLY_COLORS.length];
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.ellipse(sx - wingW * 0.7, sy, wingW, 2.2, -0.3, 0, Math.PI * 2);
      ctx.ellipse(sx + wingW * 0.7, sy, wingW, 2.2, 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Gentle ambient Low-Poly 3D faceted petals / tumbling autumn leaves on clear days (plus tree-canopy falls!)
    if (weather === 'clear') {
      ctx.save();
      const petalCount = season === 'autumn' ? 18 : season === 'spring' ? 16 : lighting === 'golden' ? 12 : 9;
      const paletteSet = season === 'autumn' ? AUTUMN_LEAF_COLORS : PETAL_COLORS;
      const deciduousTrees = (parcel.objects || []).filter(
        (o) => (o.assetId === 'tree_oak' || o.assetId === 'tree_apple' || o.assetId === 'tree_willow') && o.position
      );
      const windPush = micro.windSpeed;
      for (let i = 0; i < petalCount; i++) {
        let wx;
        let wy;
        let wz;
        let fadeAlpha = lighting === 'golden' ? 0.88 : 0.86;
        if ((season === 'autumn' || season === 'spring') && deciduousTrees.length > 0 && i < Math.min(10, deciduousTrees.length * 2)) {
          // Leaves & petals detaching gently from actual tree canopies and fluttering down to the grass!
          const tr = deciduousTrees[i % deciduousTrees.length];
          const fallPeriod = 7.5 + (i % 4) * 1.4;
          const cyc = ((timeSec / fallPeriod + i * 0.37) % 1 + 1) % 1;
          const swayX = Math.sin(cyc * Math.PI * 3.0 + i * 2.1) * 0.85;
          const swayY = Math.cos(cyc * Math.PI * 2.4 + i * 1.7) * 0.45;
          wx = tr.position[0] + cyc * 3.4 * windPush + swayX;
          wy = tr.position[1] + cyc * 1.5 * windPush + swayY;
          wz = Math.max(0.08, (1 - cyc) * 4.4);
          fadeAlpha *= Math.sin(Math.min(1, cyc * 5) * Math.PI * 0.5) * (cyc > 0.82 ? (1 - cyc) / 0.18 : 1);
          // Subtle ground shadow directly underneath descending canopy leaf/petal!
          if (wz > 0.25 && !pixelArt) {
            const [gx, gy] = vp.projectGround([wx, wy]);
            ctx.fillStyle = `rgba(22, 34, 20, ${(0.18 * fadeAlpha * (1 - wz / 5.2)).toFixed(3)})`;
            ctx.beginPath();
            ctx.ellipse(gx, gy, 2.6, 1.2, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          const baseDrift = 1.15 + (i % 4) * 0.25;
          wx = (((timeSec * baseDrift + micro.gustOffset * 0.55 + i * 9.7) % 68) + 68) % 68 - 34;
          wy = Math.sin(timeSec * 0.65 + i * 1.9) * 14 + ((i * 5.3) % 24) - 12;
          wz = 1.6 + Math.abs(Math.sin(timeSec * 0.8 + i * 1.3)) * 3.8;
        }
        const [px, py] = vp.project([wx, wy, wz]);
        const spin = timeSec * 1.85 + micro.gustOffset * 0.45 + i * 1.4;
        const tumble = 0.52 + Math.abs(Math.sin(timeSec * 2.3 + i * 1.7)) * 0.48;
        const rx = season === 'autumn' ? 4.2 : 3.2;
        const ry = (season === 'autumn' ? 2.6 : 1.9) * tumble;
        const baseCol =
          lighting === 'golden' && season !== 'autumn' && i % 2 === 0
            ? '#ffe898'
            : paletteSet[i % paletteSet.length];
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(spin);
        ctx.globalAlpha = fadeAlpha;
        // Faceted two-plane Low-Poly diamond leaf (sunlit top facet + shaded bottom facet + crisp ink edge)
        ctx.fillStyle = baseCol;
        ctx.beginPath();
        ctx.moveTo(-rx, 0);
        ctx.lineTo(0, -ry);
        ctx.lineTo(rx, 0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(28, 18, 12, 0.22)';
        ctx.beginPath();
        ctx.moveTo(-rx, 0);
        ctx.lineTo(rx, 0);
        ctx.lineTo(0, ry);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = baseCol;
        ctx.globalAlpha *= 0.82;
        ctx.beginPath();
        ctx.moveTo(-rx, 0);
        ctx.lineTo(rx, 0);
        ctx.lineTo(0, ry);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = fadeAlpha;
        ctx.strokeStyle = pal.ink || '#1d2b20';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(-rx, 0);
        ctx.lineTo(0, -ry);
        ctx.lineTo(rx, 0);
        ctx.lineTo(0, ry);
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }

    // Iridescent Creek Dragonflies hovering & darting swiftly over water/lily pads
    const bugs = parcel.fauna?.bugs || {};
    if (bugs.dragonflies && bugs.dragonflies.length) {
      ctx.save();
      for (const df of bugs.dragonflies) {
        const t = timeSec * df.speed + df.phase;
        const dart = Math.sin(t) + 0.35 * Math.sin(t * 2.7);
        const wx = df.x + Math.cos(t * 0.9) * 2.4 + dart * 0.7;
        const wy = df.y + Math.sin(t * 1.1) * 1.8;
        const wz = 1.1 + Math.sin(timeSec * 4.5 + df.phase) * 0.24;
        const [dx, dy] = vp.project([wx, wy, wz]);
        const wingShimmer = 0.5 + 0.5 * Math.sin(timeSec * 28 + df.phase);

        ctx.strokeStyle = df.color || '#2ec4d6';
        ctx.lineWidth = 1.8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(dx - 4.2, dy + 1.2);
        ctx.lineTo(dx + 4.2, dy - 1.2);
        ctx.stroke();

        ctx.fillStyle = `rgba(225, 250, 255, ${0.45 + 0.4 * wingShimmer})`;
        ctx.beginPath();
        ctx.ellipse(dx - 0.5, dy - 2.6, 3.6, 1.3, -0.35, 0, Math.PI * 2);
        ctx.ellipse(dx + 0.5, dy + 2.4, 3.4, 1.2, 0.35, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Spotted Crimson Garden Ladybugs fluttering gently around crops & flowers
    if (bugs.ladybugs && bugs.ladybugs.length) {
      ctx.save();
      for (const lb of bugs.ladybugs) {
        const a = timeSec * lb.speed + lb.phase;
        const wx = lb.x + Math.cos(a) * 1.8;
        const wy = lb.y + Math.sin(a * 1.3) * 1.4;
        const wz = 0.9 + Math.abs(Math.sin(timeSec * 2.4 + lb.phase)) * 0.55;
        const [lx, ly] = vp.project([wx, wy, wz]);
        ctx.fillStyle = '#e63935';
        ctx.strokeStyle = pal.ink;
        ctx.lineWidth = 0.75;
        ctx.beginPath();
        ctx.arc(lx, ly, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#1d1c1a';
        ctx.beginPath();
        ctx.arc(lx - 0.8, ly - 0.4, 0.6, 0, Math.PI * 2);
        ctx.arc(lx + 0.8, ly + 0.3, 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // High-gliding storybook meadow swallows with soft drifting ground shadows
    const birds = parcel.fauna?.birds || [];
    if (birds.length) {
      ctx.save();
      for (const b of birds) {
        const ang = timeSec * b.speed + b.phase;
        const bx = b.cx + Math.cos(ang) * b.rx;
        const by = b.cy + Math.sin(ang) * b.ry;
        const bz = b.z + Math.sin(ang * 2) * 0.8;
        const vx = -Math.sin(ang) * b.rx * b.speed;
        const vy = Math.cos(ang) * b.ry * b.speed;

        // Soft drifting shadow on the meadow below
        const [gx, gy] = vp.projectGround([bx + 2.2, by + 1.4]);
        ctx.fillStyle = 'rgba(20, 48, 30, 0.14)';
        ctx.beginPath();
        ctx.ellipse(gx, gy, 5.2, 2.2, -0.25, 0, Math.PI * 2);
        ctx.fill();

        // Gliding swallow silhouette in sky
        const [sx, sy] = vp.project([bx, by, bz]);
        const [nx, ny] = vp.project([bx + vx, by + vy, bz]);
        const rot = Math.atan2(ny - sy, nx - sx);
        const flap = Math.sin(timeSec * 6.8 + b.phase) * 3.4;

        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(rot);
        ctx.strokeStyle = lighting === 'golden' ? '#3a3242' : '#2a4159';
        ctx.lineWidth = 2.0;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-6, -3.5 + flap * 0.5);
        ctx.quadraticCurveTo(-1, -1, 4.5, 0);
        ctx.quadraticCurveTo(-1, 1, -6, 3.5 - flap * 0.5);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }
  }

  // 3. Soft, painterly window & lantern hearth blooms (never washing out building details)
  if (pal.emissiveStrength > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (const item of emissiveLights) {
      const lx = Array.isArray(item) ? item[0] : item?.x;
      const ly = Array.isArray(item) ? item[1] : item?.y;
      if (!Number.isFinite(lx) || !Number.isFinite(ly)) continue;
      const radius = lighting === 'moonlit' ? 34 : 22;
      const g = ctx.createRadialGradient(lx, ly, 1.5, lx, ly, radius);
      g.addColorStop(0, `rgba(255, 218, 136, ${0.30 * pal.emissiveStrength})`);
      g.addColorStop(0.45, `rgba(255, 192, 98, ${0.11 * pal.emissiveStrength})`);
      g.addColorStop(1, 'rgba(255, 192, 98, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(lx, ly, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Softly drifting fireflies (Moonlit + cozy early dusk fireflies in Golden Hour near riverbanks & cottage porch lantern!)
    if (!harshWeather && season !== 'winter') {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const drawFirefly = (wx, wy, wz, pulse, warmGold = false) => {
        // Skip during viewport resize / bad camera frames — createRadialGradient throws on NaN/Infinity
        if (![wx, wy, wz, pulse].every(Number.isFinite)) return;
        const projected = vp.project([wx, wy, wz]);
        const fx = projected?.[0];
        const fy = projected?.[1];
        if (!Number.isFinite(fx) || !Number.isFinite(fy)) return;
        const rad = lighting === 'moonlit' ? 10.2 : 8.4;
        const g = ctx.createRadialGradient(fx, fy, 0.5, fx, fy, rad);
        const a = (warmGold ? 0.84 : 0.78) * pulse * Math.min(1, pal.emissiveStrength * 1.25);
        if (!Number.isFinite(a)) return;
        g.addColorStop(0, warmGold ? `rgba(255, 232, 134, ${a.toFixed(3)})` : `rgba(232, 255, 148, ${a.toFixed(3)})`);
        g.addColorStop(1, 'rgba(255, 220, 110, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(fx, fy, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(255, 252, 224, ${(0.9 * pulse).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(fx, fy, lighting === 'moonlit' ? 1.65 : 1.25, 0, Math.PI * 2);
        ctx.fill();
      };

      const count = lighting === 'moonlit' ? parcel.fireflies.length : Math.min(6, parcel.fireflies.length);
      for (let i = 0; i < count; i++) {
        const f = parcel.fireflies[i];
        const pulse = 0.42 + 0.58 * Math.sin(timeSec * f.speed * 2.2 + f.phase);
        const wx = f.x + Math.cos(timeSec * f.speed + f.phase) * 0.9;
        const wy = f.y + Math.sin(timeSec * f.speed * 0.8 + f.phase) * 0.7;
        const wz = f.z + Math.sin(timeSec * 1.5 + f.phase) * 0.3;
        drawFirefly(wx, wy, wz, pulse, true);
      }

      // Riverbank reed fireflies hovering softly along the creek edge!
      const cl = parcel.creek?.centerline || [];
      if (cl.length >= 6) {
        const bankCount = lighting === 'moonlit' ? 8 : 4;
        for (let i = 0; i < bankCount; i++) {
          const idx = Math.floor(((i + 0.5) / bankCount) * (cl.length - 2)) + 1;
          const pt = cl[idx];
          const side = i % 2 === 0 ? 1 : -1;
          const ph = i * 2.31 + micro.seedPhase;
          const pulse = 0.32 + 0.68 * Math.max(0, Math.sin(timeSec * (1.5 + (i % 3) * 0.35) + ph));
          const wx = pt[0] + side * 2.5 + Math.cos(timeSec * 0.75 + ph) * 0.85;
          const wy = pt[1] + side * 1.1 + Math.sin(timeSec * 0.68 + ph) * 0.65;
          const wz = 0.75 + Math.sin(timeSec * 1.4 + ph) * 0.32;
          drawFirefly(wx, wy, wz, pulse, false);
        }
      }

      // Cozy lantern moths / fireflies orbiting gently around the Farmhouse Cottage porch & Farm Stand lantern!
      const cottage = parcel.objects?.find((o) => o.id === 'cottage_main');
      const porchAnchors = [];
      if (cottage?.position) porchAnchors.push([cottage.position[0] + 0.8, cottage.position[1] + 2.3, 1.9]);
      if (parcel.farmstand?.position) porchAnchors.push([parcel.farmstand.position[0] + 0.9, parcel.farmstand.position[1] + 0.9, 2.05]);
      for (let aIdx = 0; aIdx < porchAnchors.length; aIdx++) {
        const [ax, ay, az] = porchAnchors[aIdx];
        const orbCount = lighting === 'moonlit' ? 3 : 2;
        for (let k = 0; k < orbCount; k++) {
          const ph = aIdx * 4.1 + k * 2.09;
          const ang = timeSec * (1.25 + k * 0.25) + ph;
          const pulse = 0.5 + 0.5 * Math.sin(timeSec * 2.4 + ph);
          drawFirefly(
            ax + Math.cos(ang) * (0.75 + k * 0.22),
            ay + Math.sin(ang * 1.15) * (0.55 + k * 0.16),
            az + Math.sin(timeSec * 1.8 + ph) * 0.22,
            pulse,
            true
          );
        }
      }
      ctx.restore();
    }
  }

  // Luminous Forest Mushroom Spores & Pale Luna Moths (drift softly around Mushroom Groves!)
  const spores = parcel.fauna?.bugs?.spores || [];
  if (spores.length) {
    ctx.save();
    for (const sp of spores) {
      const cyc = (timeSec * sp.speed + sp.phase) % 1;
      const wx = sp.x + Math.sin(timeSec * 1.1 + sp.phase * 6) * 0.9;
      const wy = sp.y + Math.cos(timeSec * 0.9 + sp.phase * 5) * 0.7;
      const wz = 0.5 + cyc * 3.2;
      const [sx, sy] = vp.project([wx, wy, wz]);
      if (!Number.isFinite(sx) || !Number.isFinite(sy)) continue;
      const fade = Math.sin(cyc * Math.PI);
      const rad = lighting === 'moonlit' ? 7.5 : 4.5;
      const g = ctx.createRadialGradient(sx, sy, 0.4, sx, sy, rad);
      g.addColorStop(
        0,
        lighting === 'moonlit'
          ? `rgba(155, 255, 226, ${0.85 * fade})`
          : `rgba(220, 255, 238, ${0.65 * fade})`
      );
      g.addColorStop(1, 'rgba(155, 255, 226, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sx, sy, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 4. Dynamic Weather Layer (Rain, Rare Massive Thunderstorm, Swirling Blossoms/Leaves, Falling Snow, Rare Blizzard!)
  if (weather === 'rain' || weather === 'storm') {
    const isStorm = weather === 'storm';
    ctx.save();
    // Overcast rain veil — dramatically darker brooding thundercloud sky & lighting during massive rain storms!
    if (isStorm) {
      ctx.fillStyle =
        lighting === 'moonlit'
          ? pixelArt ? 'rgba(6, 12, 28, 0.34)' : 'rgba(6, 12, 28, 0.44)'
          : pixelArt ? 'rgba(14, 24, 46, 0.28)' : 'rgba(14, 24, 46, 0.38)';
      ctx.fillRect(0, 0, cssW, cssH);
      const stormSky = ctx.createLinearGradient(0, 0, 0, cssH * 0.62);
      stormSky.addColorStop(0, lighting === 'moonlit' ? 'rgba(4, 10, 24, 0.52)' : 'rgba(10, 18, 36, 0.46)');
      stormSky.addColorStop(1, 'rgba(12, 22, 42, 0)');
      ctx.fillStyle = stormSky;
      ctx.fillRect(0, 0, cssW, cssH * 0.62);
    } else {
      ctx.fillStyle =
        lighting === 'moonlit'
          ? pixelArt
            ? 'rgba(18, 30, 56, 0.08)'
            : 'rgba(18, 30, 56, 0.16)'
          : pixelArt
          ? 'rgba(42, 66, 98, 0.08)'
          : 'rgba(42, 66, 98, 0.14)';
      ctx.fillRect(0, 0, cssW, cssH);
    }

    // Periodic dramatic lightning strikes + full-farm flash during massive rain storms!
    let flashIntensity = 0;
    let boltSlot = 0;
    let boltAlpha = 0;
    if (isStorm) {
      const period = 6.2;
      boltSlot = Math.floor(timeSec / period);
      const ph = ((timeSec % period) + period) % period / period;
      // Realistic double-flicker strike (bright main flash + rapid secondary after-flicker!)
      if (ph >= 0.10 && ph <= 0.145) {
        const u = (ph - 0.10) / 0.045;
        flashIntensity = Math.sin(u * Math.PI);
        boltAlpha = flashIntensity;
      } else if (ph >= 0.16 && ph <= 0.195) {
        const u = (ph - 0.16) / 0.035;
        flashIntensity = Math.sin(u * Math.PI) * 0.62;
        boltAlpha = flashIntensity * 0.85;
      }
      if (flashIntensity > 0.02) {
        ctx.fillStyle = `rgba(220, 238, 255, ${(flashIntensity * (pixelArt ? 0.32 : 0.44)).toFixed(3)})`;
        ctx.fillRect(0, 0, cssW, cssH);
      }
    }

    // Expanding ground & creek raindrop splash rings (2.3× denser during storm!)
    const splashCount = isStorm ? 56 : 24;
    ctx.lineWidth = pixelArt ? 1.6 : isStorm ? 1.3 : 1.15;
    for (let i = 0; i < splashCount; i++) {
      const rate = (isStorm ? 2.15 : 1.35) + (i % 5) * 0.24;
      const life = (timeSec * rate + i * 0.413) % 1;
      const seedX = ((Math.sin(i * 127.1 + Math.floor(timeSec * rate + i * 0.413) * 311.7) * 43758.5453) % 1 + 1) % 1;
      const seedY = ((Math.sin(i * 269.5 + Math.floor(timeSec * rate + i * 0.413) * 183.3) * 43758.5453) % 1 + 1) % 1;
      const rx = 2.2 + life * (pixelArt ? 7.5 : isStorm ? 10.5 : 8.5);
      const alpha = (1 - life) * (isStorm ? 0.78 : lighting === 'moonlit' ? 0.58 : 0.66);
      ctx.strokeStyle =
        lighting === 'moonlit' || isStorm
          ? `rgba(196, 226, 252, ${alpha})`
          : `rgba(218, 242, 255, ${alpha})`;
      ctx.beginPath();
      ctx.ellipse(seedX * cssW, seedY * cssH, rx, rx * 0.46, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Wind-slanted rain streaks drifting swiftly across the parcel (modulated by synced wind gusts!)
    const dropCount = isStorm ? 230 : 84;
    const baseSlant = isStorm ? 0.42 : 0.26;
    const windSlant = (isStorm ? 0.38 : 0.22) + micro.gust * (isStorm ? 0.16 : 0.10);
    ctx.lineCap = 'round';
    for (let i = 0; i < dropCount; i++) {
      const layer = i % 3;
      const speed = ((isStorm ? 520 : 320) + layer * (isStorm ? 155 : 105)) * (0.88 + ((i * 37) % 19) * 0.014);
      const spanX = cssW + 200;
      const spanY = cssH + 140;
      const baseX = ((i * 97.3) % spanX);
      const baseY = ((i * 61.7) % spanY);
      const x = ((baseX - timeSec * speed * baseSlant - micro.gustOffset * speed * (isStorm ? 0.14 : 0.08)) % spanX + spanX) % spanX - 50;
      const y = ((baseY + timeSec * speed) % spanY + spanY) % spanY - 70;
      const len = ((isStorm ? 22 : 14) + layer * (isStorm ? 9 : 6)) * (pixelArt ? 1.05 : 1);
      ctx.strokeStyle = isStorm
        ? `rgba(202, 232, 255, ${Math.min(0.95, 0.52 + layer * 0.16 + flashIntensity * 0.24)})`
        : lighting === 'moonlit'
        ? `rgba(176, 214, 248, ${0.42 + layer * 0.14})`
        : `rgba(214, 240, 255, ${0.48 + layer * 0.16})`;
      ctx.lineWidth = pixelArt
        ? layer === 2 ? 2.2 : 1.5
        : isStorm
        ? layer === 2 ? 2.1 : 1.35
        : layer === 2 ? 1.6 : 1.05;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - len * windSlant, y + len);
      ctx.stroke();
    }

    // Crisp forked lightning bolt cracking down from the storm clouds!
    if (isStorm && boltAlpha > 0.08) {
      const hash = (n) => (((Math.sin(n * 127.1 + 311.7) * 43758.5453) % 1) + 1) % 1;
      const startX = cssW * (0.14 + hash(boltSlot * 7 + 1) * 0.72);
      const boltH = cssH * (0.44 + hash(boltSlot * 13 + 3) * 0.26);
      const segs = 9;
      const pts = [[startX, 0]];
      let bx = startX;
      let by = 0;
      for (let s = 1; s <= segs; s++) {
        bx += (hash(boltSlot * 31 + s * 17) - 0.5) * 64;
        by = (s / segs) * boltH;
        pts.push([bx, by]);
      }
      // Upper thundercloud flash glow around bolt origin
      const glow = ctx.createRadialGradient(startX, 10, 6, startX, 10, cssW * 0.34);
      glow.addColorStop(0, `rgba(228, 244, 255, ${(boltAlpha * 0.62).toFixed(3)})`);
      glow.addColorStop(0.5, `rgba(148, 198, 255, ${(boltAlpha * 0.22).toFixed(3)})`);
      glow.addColorStop(1, 'rgba(148, 198, 255, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, cssW, cssH * 0.55);

      const strokeBoltPath = (pathPts, w, col) => {
        ctx.strokeStyle = col;
        ctx.lineWidth = w;
        ctx.lineJoin = 'miter';
        ctx.beginPath();
        pathPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
        ctx.stroke();
      };
      // Outer electric-blue halo + blinding white-blue bolt core
      strokeBoltPath(pts, pixelArt ? 6.5 : 8.5, `rgba(130, 198, 255, ${(boltAlpha * 0.45).toFixed(3)})`);
      strokeBoltPath(pts, pixelArt ? 3.2 : 3.6, `rgba(232, 246, 255, ${(boltAlpha * 0.96).toFixed(3)})`);
      strokeBoltPath(pts, pixelArt ? 1.5 : 1.7, `rgba(255, 255, 255, ${boltAlpha.toFixed(3)})`);

      // Secondary forked branch splitting off mid-bolt
      const branchIdx = 3 + Math.floor(hash(boltSlot * 19 + 5) * 3);
      const bOrigin = pts[Math.min(pts.length - 2, branchIdx)];
      const bDir = hash(boltSlot * 23 + 9) < 0.5 ? -1 : 1;
      const bPts = [
        bOrigin,
        [bOrigin[0] + bDir * 34, bOrigin[1] + 46],
        [bOrigin[0] + bDir * 58, bOrigin[1] + 92],
        [bOrigin[0] + bDir * 84, bOrigin[1] + 132],
      ];
      strokeBoltPath(bPts, 4.5, `rgba(130, 198, 255, ${(boltAlpha * 0.34).toFixed(3)})`);
      strokeBoltPath(bPts, 1.8, `rgba(240, 250, 255, ${(boltAlpha * 0.88).toFixed(3)})`);
    }
    ctx.restore();
  } else if (weather === 'blossoms') {
    // Swirling spring cherry petals (or blazing crimson/amber/gold autumn leaves in Autumn!)
    ctx.save();
    const isAutumn = season === 'autumn';
    const colors = isAutumn ? AUTUMN_LEAF_COLORS : PETAL_COLORS;
    const count = 56;
    for (let i = 0; i < count; i++) {
      const layer = i % 3;
      const vx = 42 + layer * 18 + (i % 5) * 4;
      const vy = 26 + layer * 12 + (i % 4) * 3;
      const spanX = cssW + 120;
      const spanY = cssH + 120;
      const x = (((i * 83.7 + timeSec * vx) % spanX) + spanX) % spanX - 60;
      const sway = Math.sin(timeSec * (1.7 + layer * 0.45) + i * 1.9) * (14 + layer * 6);
      const y = (((i * 59.3 + timeSec * vy + sway) % spanY) + spanY) % spanY - 60;
      const spin = timeSec * (1.8 + (i % 4) * 0.55) + i * 1.3;
      const tumble = 0.5 + Math.abs(Math.sin(timeSec * 2.4 + i * 1.6)) * 0.5;
      const rx = (isAutumn ? 5.2 : 4.0) + layer * 1.25;
      const ry = ((isAutumn ? 3.1 : 2.3) + layer * 0.7) * tumble;
      const col = colors[i % colors.length];
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(spin);
      ctx.globalAlpha = lighting === 'moonlit' ? 0.84 : 0.95;
      // Faceted Low-Poly 3D diamond leaf with sunlit top facet & shaded lower facet!
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(-rx, 0);
      ctx.lineTo(0, -ry);
      ctx.lineTo(rx, 0);
      ctx.lineTo(0, ry);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(26, 16, 10, 0.22)';
      ctx.beginPath();
      ctx.moveTo(-rx, 0);
      ctx.lineTo(rx, 0);
      ctx.lineTo(0, ry);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = pal.ink || '#1d2b20';
      ctx.lineWidth = pixelArt ? 1.05 : 0.85;
      ctx.beginPath();
      ctx.moveTo(-rx, 0);
      ctx.lineTo(0, -ry);
      ctx.lineTo(rx, 0);
      ctx.lineTo(0, ry);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  } else if (weather === 'snow' || weather === 'blizzard') {
    const isBlizzard = weather === 'blizzard';
    ctx.save();
    if (isBlizzard) {
      // Darker brooding winter storm sky + icy blowing gale haze!
      ctx.fillStyle =
        lighting === 'moonlit'
          ? pixelArt ? 'rgba(8, 16, 36, 0.34)' : 'rgba(8, 16, 36, 0.42)'
          : pixelArt ? 'rgba(20, 36, 58, 0.26)' : 'rgba(20, 36, 58, 0.33)';
      ctx.fillRect(0, 0, cssW, cssH);
      const stormTop = ctx.createLinearGradient(0, 0, 0, cssH * 0.58);
      stormTop.addColorStop(0, lighting === 'moonlit' ? 'rgba(8, 16, 34, 0.44)' : 'rgba(18, 34, 58, 0.38)');
      stormTop.addColorStop(1, 'rgba(210, 232, 248, 0)');
      ctx.fillStyle = stormTop;
      ctx.fillRect(0, 0, cssW, cssH * 0.58);

      // Sweeping diagonal whiteout snow-squall gust bands whipping across the farm!
      for (let g = 0; g < 6; g++) {
        const gustSpan = cssW + 520;
        const gx = (((g * 310 + timeSec * (210 + g * 28)) % gustSpan) + gustSpan) % gustSpan - 260;
        const gy = cssH * (0.12 + g * 0.16) + Math.sin(timeSec * 1.4 + g * 2.1) * 28;
        const gGrad = ctx.createLinearGradient(gx - 190, gy - 32, gx + 190, gy + 32);
        gGrad.addColorStop(0, 'rgba(226, 240, 255, 0)');
        gGrad.addColorStop(0.5, lighting === 'moonlit' ? 'rgba(196, 222, 248, 0.14)' : 'rgba(240, 248, 255, 0.20)');
        gGrad.addColorStop(1, 'rgba(226, 240, 255, 0)');
        ctx.strokeStyle = gGrad;
        ctx.lineWidth = 24 + (g % 3) * 14;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(gx - 190, gy - 44);
        ctx.lineTo(gx + 190, gy + 44);
        ctx.stroke();
      }
    }

    // Layered drifting snowfall (or howling diagonal 2.8× blizzard snow!)
    const flakeCount = isBlizzard ? 265 : 96;
    for (let i = 0; i < flakeCount; i++) {
      const layer = i % 3;
      const fallSpeed = isBlizzard
        ? 115 + layer * 68 + (i % 5) * 12
        : 34 + layer * 20 + (i % 5) * 3;
      const driftSpeed = isBlizzard
        ? 155 + layer * 92 + (i % 7) * 14
        : 14 + layer * 8;
      const spanX = cssW + 140;
      const spanY = cssH + 120;
      const swayX = Math.sin(timeSec * (isBlizzard ? 3.2 : 1.1 + layer * 0.35) + i * 2.3) * (isBlizzard ? 18 + layer * 10 : 12 + layer * 7);
      const x = (((i * 79.1 + timeSec * driftSpeed + swayX) % spanX) + spanX) % spanX - 70;
      const y = (((i * 53.7 + timeSec * fallSpeed) % spanY) + spanY) % spanY - 60;
      const r = (layer === 0 ? 1.6 : layer === 1 ? 2.6 : isBlizzard ? 4.1 : 3.4) * (pixelArt ? 1.08 : 1);

      ctx.fillStyle =
        lighting === 'moonlit'
          ? layer === 2
            ? '#eef6ff'
            : '#cfe2f7'
          : layer === 2
          ? '#ffffff'
          : '#e8f4fc';
      ctx.globalAlpha = isBlizzard
        ? layer === 0 ? 0.68 : layer === 1 ? 0.88 : 0.98
        : layer === 0 ? 0.65 : layer === 1 ? 0.84 : 0.96;

      if (isBlizzard && !pixelArt && i % 3 === 0) {
        // Fast wind-whipped snow streaks mixing with swirling heavy flakes!
        ctx.strokeStyle = ctx.fillStyle;
        ctx.lineWidth = Math.max(1.2, r * 0.72);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 9 + layer * 6, y + 6 + layer * 4);
        ctx.stroke();
      } else if (pixelArt) {
        // Crisp 16-bit square & plus-shaped pixel snowflakes!
        const s = Math.max(2, Math.round(r * 1.4));
        ctx.fillRect(Math.round(x), Math.round(y), s, s);
        if (layer === 2) {
          ctx.fillRect(Math.round(x - s * 0.5), Math.round(y + s * 0.25), s * 2, Math.max(1, s * 0.5));
          ctx.fillRect(Math.round(x + s * 0.25), Math.round(y - s * 0.5), Math.max(1, s * 0.5), s * 2);
        }
      } else {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // 5. Directional sunlight / atmospheric wash & storybook vignette (skip hazy washes in Pixel Art!)
  if (!pixelArt) {
    const wash = ctx.createLinearGradient(0, 0, cssW * 0.85, cssH * 0.85);
    wash.addColorStop(0, pal.sunWash);
    wash.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, cssW, cssH);

    // 6. Soft storybook edge vignette
    const vig = ctx.createRadialGradient(
      cssW * 0.5,
      cssH * 0.48,
      cssH * 0.34,
      cssW * 0.5,
      cssH * 0.5,
      cssW * 0.68
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, pal.vignette);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, cssW, cssH);
  }
}
