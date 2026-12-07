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

export function renderAtmosphere(ctx, parcel, vp, pal, options = {}) {
  const {
    lighting = 'day',
    season = 'summer',
    weather = 'clear',
    timeSec = 0,
    emissiveLights = [],
    pixelArt = false,
  } = options;
  const { canvasW: cssW, canvasH: cssH } = vp;
  const harshWeather = weather === 'rain' || weather === 'snow';

  // 1. Sculpted soft drifting cumulus cloud shadows gliding gently across the meadow!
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
    for (let i = 0; i < cloudCount; i++) {
      const speed = 13 + i * 4.5;
      const span = cssW + 680;
      const cx = ((timeSec * speed + i * 460) % span) - 340;
      const cy = cssH * (0.20 + i * 0.28) + Math.sin(timeSec * 0.11 + i * 1.7) * 28;
      // Wide, ultra-soft feathered multi-lobe silhouette (never harsh overlapping rings!)
      const lobes = [
        [0, 0, 175 + i * 26, 76 + i * 12],
        [-95, 18, 115 + i * 14, 54 + i * 8],
        [98, -14, 124 + i * 16, 56 + i * 8],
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

    // Gentle ambient Low-Poly 3D faceted petals / tumbling autumn leaves on clear days!
    if (weather === 'clear') {
      ctx.save();
      const petalCount = lighting === 'golden' ? 12 : 9;
      const paletteSet = season === 'autumn' ? AUTUMN_LEAF_COLORS : PETAL_COLORS;
      for (let i = 0; i < petalCount; i++) {
        const driftX = ((timeSec * (1.25 + (i % 4) * 0.28) + i * 9.7) % 68) - 34;
        const driftY = Math.sin(timeSec * 0.65 + i * 1.9) * 14 + ((i * 5.3) % 24) - 12;
        const driftZ = 1.6 + Math.abs(Math.sin(timeSec * 0.8 + i * 1.3)) * 3.8;
        const [px, py] = vp.project([driftX, driftY, driftZ]);
        const spin = timeSec * 1.9 + i * 1.4;
        const tumble = 0.52 + Math.abs(Math.sin(timeSec * 2.3 + i * 1.7)) * 0.48;
        const rx = (season === 'autumn' ? 4.2 : 3.2);
        const ry = (season === 'autumn' ? 2.6 : 1.9) * tumble;
        const baseCol =
          lighting === 'golden' && season !== 'autumn' && i % 2 === 0
            ? '#ffe898'
            : paletteSet[i % paletteSet.length];
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(spin);
        ctx.globalAlpha = lighting === 'golden' ? 0.88 : 0.86;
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
        ctx.globalAlpha = 0.85;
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

    // Softly drifting fireflies (Moonlit + faint early fireflies in Golden Hour; sheltered during rain/snow/winter)
    if (!harshWeather && season !== 'winter') {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const count = lighting === 'moonlit' ? parcel.fireflies.length : Math.min(5, parcel.fireflies.length);
      for (let i = 0; i < count; i++) {
        const f = parcel.fireflies[i];
        const pulse = 0.42 + 0.58 * Math.sin(timeSec * f.speed * 2.2 + f.phase);
        const wx = f.x + Math.cos(timeSec * f.speed + f.phase) * 0.9;
        const wy = f.y + Math.sin(timeSec * f.speed * 0.8 + f.phase) * 0.7;
        const wz = f.z + Math.sin(timeSec * 1.5 + f.phase) * 0.3;
        const [fx, fy] = vp.project([wx, wy, wz]);
        const g = ctx.createRadialGradient(fx, fy, 0.5, fx, fy, 9.5);
        g.addColorStop(0, `rgba(255, 240, 155, ${0.78 * pulse * Math.min(1, pal.emissiveStrength * 1.2)})`);
        g.addColorStop(1, 'rgba(255, 220, 110, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(fx, fy, 9.5, 0, Math.PI * 2);
        ctx.fill();
        // Crisp warm twinkling core in Moonlit
        if (lighting === 'moonlit') {
          ctx.fillStyle = `rgba(255, 252, 224, ${0.92 * pulse})`;
          ctx.beginPath();
          ctx.arc(fx, fy, 1.6, 0, Math.PI * 2);
          ctx.fill();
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

  // 4. Dynamic Weather Layer (Rain, Swirling Blossoms / Autumn Leaves, Falling Snow)
  if (weather === 'rain') {
    ctx.save();
    // Subtle cool overcast rain veil (gentle in Pixel Art so palette stays crisp!)
    ctx.fillStyle =
      lighting === 'moonlit'
        ? pixelArt
          ? 'rgba(18, 30, 56, 0.08)'
          : 'rgba(18, 30, 56, 0.16)'
        : pixelArt
        ? 'rgba(42, 66, 98, 0.08)'
        : 'rgba(42, 66, 98, 0.14)';
    ctx.fillRect(0, 0, cssW, cssH);

    // Expanding ground & creek raindrop splash rings
    const splashCount = 24;
    ctx.lineWidth = pixelArt ? 1.6 : 1.15;
    for (let i = 0; i < splashCount; i++) {
      const rate = 1.35 + (i % 5) * 0.22;
      const life = (timeSec * rate + i * 0.413) % 1;
      const seedX = ((Math.sin(i * 127.1 + Math.floor(timeSec * rate + i * 0.413) * 311.7) * 43758.5453) % 1 + 1) % 1;
      const seedY = ((Math.sin(i * 269.5 + Math.floor(timeSec * rate + i * 0.413) * 183.3) * 43758.5453) % 1 + 1) % 1;
      const rx = 2.2 + life * (pixelArt ? 7.5 : 8.5);
      const alpha = (1 - life) * (lighting === 'moonlit' ? 0.58 : 0.66);
      ctx.strokeStyle = lighting === 'moonlit' ? `rgba(176, 212, 242, ${alpha})` : `rgba(218, 242, 255, ${alpha})`;
      ctx.beginPath();
      ctx.ellipse(seedX * cssW, seedY * cssH, rx, rx * 0.46, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Wind-slanted rain streaks drifting swiftly across the parcel
    const dropCount = 84;
    ctx.lineCap = 'round';
    for (let i = 0; i < dropCount; i++) {
      const layer = i % 3;
      const speed = (320 + layer * 105) * (0.88 + ((i * 37) % 19) * 0.014);
      const spanX = cssW + 140;
      const spanY = cssH + 120;
      const baseX = ((i * 97.3) % spanX);
      const baseY = ((i * 61.7) % spanY);
      const x = ((baseX - timeSec * speed * 0.26) % spanX + spanX) % spanX - 40;
      const y = ((baseY + timeSec * speed) % spanY + spanY) % spanY - 60;
      const len = (14 + layer * 6) * (pixelArt ? 1.05 : 1);
      ctx.strokeStyle =
        lighting === 'moonlit'
          ? `rgba(176, 214, 248, ${0.42 + layer * 0.14})`
          : `rgba(214, 240, 255, ${0.48 + layer * 0.16})`;
      ctx.lineWidth = pixelArt ? (layer === 2 ? 2.1 : 1.5) : (layer === 2 ? 1.6 : 1.05);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - len * 0.26, y + len);
      ctx.stroke();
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
  } else if (weather === 'snow') {
    // Layered drifting winter snowfall swaying softly across the homestead
    ctx.save();
    const flakeCount = 96;
    for (let i = 0; i < flakeCount; i++) {
      const layer = i % 3;
      const fallSpeed = 34 + layer * 20 + (i % 5) * 3;
      const driftSpeed = 14 + layer * 8;
      const spanX = cssW + 100;
      const spanY = cssH + 100;
      const swayX = Math.sin(timeSec * (1.1 + layer * 0.35) + i * 2.3) * (12 + layer * 7);
      const x = (((i * 79.1 + timeSec * driftSpeed + swayX) % spanX) + spanX) % spanX - 50;
      const y = (((i * 53.7 + timeSec * fallSpeed) % spanY) + spanY) % spanY - 50;
      const r = (layer === 0 ? 1.5 : layer === 1 ? 2.4 : 3.4) * (pixelArt ? 1.08 : 1);

      ctx.fillStyle =
        lighting === 'moonlit'
          ? layer === 2
            ? '#eef6ff'
            : '#cfe2f7'
          : layer === 2
          ? '#ffffff'
          : '#e8f4fc';
      ctx.globalAlpha = layer === 0 ? 0.65 : layer === 1 ? 0.84 : 0.96;

      if (pixelArt) {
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
