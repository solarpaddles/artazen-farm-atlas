import { cameraDepth } from '../core/camera.js';
import { drawLowPolyBonfire, drawLowPolyWoodlandSite } from './lowPolyWorld.js';
import { edgedInk } from './palette.js';

// Small faceted vignettes for the locked illustrated camera. Coordinates are
// projected centimetres relative to each prop's own world-space ground anchor.
function face(ctx, color, points, outline = false) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
  ctx.closePath();
  ctx.fill();
  if (outline) ctx.stroke();
}

function chip(ctx, color, x, y, w, h) {
  face(ctx, color, [x - w, y, x - w * 0.5, y - h, x + w * 0.6, y - h * 0.85,
    x + w, y + h * 0.1, x + w * 0.45, y + h, x - w * 0.65, y + h * 0.75]);
}

function stone(ctx, pal, x, y, w, h, moss = false) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w / 50, h / 30);
  face(ctx, pal.stone[1], [-50, -9, -31, -27, 23, -30, 50, -16, 42, -1, 4, 4, -39, 1], true);
  face(ctx, pal.stone[2], [-50, -9, -30, -24, 4, -14, -5, 3, -39, 1]);
  face(ctx, pal.snowy ? pal.meadowSun : moss ? pal.stoneMoss : pal.stone[3],
    [-47, -11, -31, -27, 23, -30, 48, -16, 8, -12]);
  ctx.restore();
}

function fern(ctx, pal, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  for (const i of [-2, 2, -1, 1, 0]) {
    const u = 15 * i, v = -38 + 11 * Math.abs(i);
    face(ctx, pal.shrub[1], [0, 2, u * 0.6 - 8, v * 0.55, u, v, u * 0.6 + 6, v * 0.5]);
    face(ctx, pal.snowy ? pal.meadowSun : pal.shrub[3], [0, 0, u * 0.6 - 8, v * 0.55, u, v]);
  }
  ctx.restore();
}

function bloomBank(ctx, pal, bluebells) {
  for (let i = -2; i <= 2; i++) {
    const u = i * 32, h = 76 - 9 * Math.abs(i) + Math.sin(i * 4) * 12;
    const tint = bluebells ? pal.crops.lavender[2] : pal.flowers[i + 2 === 4 ? 0 : i + 2];
    face(ctx, pal.shrub[1], [u - 3, 0, u + i * 6, -h, u + 2, 0]);
    if (!pal.snowy) {
      for (let j = 0; j < 4; j++) {
        const x = u + i * 4 + (j % 2 ? 5 : -5), y = -h + 9 * j;
        chip(ctx, tint, x, y, 5 + j, 6);
        chip(ctx, pal.lilyBloom, x - 2, y - 3, 3, 2);
      }
    }
    fern(ctx, pal, u, 4, i % 2 ? 1 : 0.72);
  }
}

function morel(ctx, pal, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  const gold = pal.crops.mushroomGold;
  face(ctx, pal.pathLight, [-10, 0, -6, -37, 7, -37, 12, -1, 0, 3], true);
  face(ctx, pal.wood[3], [1, 2, 2, -33, 7, -33, 12, -1]);
  face(ctx, gold[1], [-19, -29, -17, -50, -7, -72, 6, -74, 17, -54, 21, -31, 5, -24], true);
  face(ctx, gold[2], [-19, -29, -17, -50, -7, -72, 6, -74, -2, -30]);
  for (const [cx, cy] of [[-7, -41], [6, -54], [9, -37], [-3, -59]]) chip(ctx, gold[0], cx, cy, 4, 4.4);
  ctx.restore();
}

function logSeat(ctx, pal) {
  const moss = pal.snowy ? pal.meadowSun : pal.stoneMoss;
  face(ctx, pal.trunk[1], [-94, 4, -90, -26, 86, -42, 92, -11, -86, 12], true);
  face(ctx, pal.trunk[2], [-90, -26, -64, -37, 81, -50, 86, -42, -88, -19]);
  face(ctx, pal.wood[3], [-90, -26, -99, -11, -93, 9, -81, 6, -80, -14], true);
  face(ctx, pal.trunk[1], [-90, -18, -94, -10, -90, 2, -84, 0, -84, -12]);
  face(ctx, moss, [-34, -34, 18, -42, 29, -32, -22, -22]);
  fern(ctx, pal, -97, 8, 0.72);
  fern(ctx, pal, 86, -8, 0.85);
}

function tent(ctx, pal, glow) {
  const cloth = pal.snowy ? pal.meadowSun : pal.pathLight;
  const side = pal.snowy ? pal.meadowMid : pal.oak[3];
  face(ctx, pal.oak[1], [-92, 0, -5, -116, 48, -129, 98, -28, 12, 14], true);
  face(ctx, cloth, [-92, 0, -5, -116, 12, 14], true);
  face(ctx, side, [-5, -116, 48, -129, 98, -28, 12, 14], true);
  face(ctx, glow ? pal.glassHighlight : pal.ink, [-44, 6, -14, -76, 6, 12], true);
  if (glow) face(ctx, pal.glass, [-33, 5, -14, -57, 2, 11]);
  face(ctx, pal.trunk[2], [-7, -114, -3, -125, 2, -114]);
}

function drawVignette(ctx, site, sx, sy, scale, pal, lighting, timeSec, occupied) {
  const u = scale / 100;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(u, u);
  ctx.strokeStyle = edgedInk(0.45, lighting === 'moonlit');
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  chip(ctx, pal.ao, 0, 5, site.id === 'camp' || site.id === 'log' ? 98 : 66, 30);

  if (site.id === 'clearing') {
    bloomBank(ctx, pal, false);
    stone(ctx, pal, 52, 8, 30, 18, true);
  } else if (site.id === 'oak') {
    stone(ctx, pal, -26, 22, 28, 16, true);
    stone(ctx, pal, 28, 25, 22, 13, true);
    fern(ctx, pal, -44, 24, 0.8);
    fern(ctx, pal, 46, 20, 0.72);
  } else if (site.id === 'morels') {
    stone(ctx, pal, -24, -4, 46, 24, true);
    fern(ctx, pal, 42, 4, 0.9);
    if (!pal.snowy) {
      morel(ctx, pal, -14, 14, 0.92);
      morel(ctx, pal, 18, 18, 0.72);
      morel(ctx, pal, 4, 5, 0.62);
    }
  } else if (site.id === 'fireflies') {
    bloomBank(ctx, pal, true);
    stone(ctx, pal, -46, 9, 26, 15, true);
  } else if (site.id === 'lookout') {
    stone(ctx, pal, -20, 6, 78, 44, true);
    stone(ctx, pal, 50, 16, 40, 22, false);
    fern(ctx, pal, -64, 12, 0.82);
  } else if (site.id === 'camp') {
    tent(ctx, pal, occupied && lighting === 'moonlit');
  } else if (site.id === 'log') {
    logSeat(ctx, pal);
  } else if (site.id === 'bend') {
    stone(ctx, pal, -26, 4, 38, 20, true);
    stone(ctx, pal, 28, 10, 26, 15, false);
    for (let i = -3; i <= 3; i++) {
      const sway = Math.sin(timeSec * 1.8 + i) * 7;
      face(ctx, pal.willow[2], [i * 15 - 3, 2, i * 16 + sway, -84 + Math.abs(i) * 9, i * 15 + 3, 2]);
      if (i % 2 === 0 && !pal.snowy) {
        face(ctx, pal.trunk[1], [i * 16 + sway - 3, -64, i * 16 + sway + 3, -64, i * 16 + sway + 2, -84, i * 16 + sway - 2, -84]);
      }
    }
  }
  ctx.restore();
}

function drawFireflies(ctx, sx, sy, scale, timeSec, sitePos) {
  const glow = ctx.createRadialGradient(sx, sy - scale * 0.6, 0, sx, sy - scale * 0.6, scale * 1.9);
  glow.addColorStop(0, 'rgba(214, 255, 130, 0.16)');
  glow.addColorStop(1, 'rgba(214, 255, 130, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(sx, sy - scale * 0.6, scale * 1.9, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 9; i++) {
    const t = timeSec * (0.65 + (i % 3) * 0.18) + i * 1.7 + sitePos[0];
    const pulse = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(t * 2.1), 2);
    const fx = sx + Math.cos(t * 0.8 + i) * scale * (0.45 + (i % 4) * 0.34);
    const fy = sy - scale * (0.35 + (i % 3) * 0.32) + Math.sin(t * 1.3) * scale * 0.26;
    const r = Math.max(1.1, scale * 0.055 * (0.7 + pulse * 0.6));
    ctx.fillStyle = `rgba(226, 255, 138, ${(pulse * 0.85).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(fx, fy, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function collectWoodlandDrawables(parcel, vp, pal, { lighting, season, timeSec, farmerStates = [], lowPoly3D = true }) {
  const sites = parcel.woodland?.sites;
  if (!sites?.length) return { drawables: [], lights: [] };
  const occupied = new Set();
  for (const st of farmerStates) {
    if (st?.outing?.phase === 'visiting' && st.outing.siteId) occupied.add(st.outing.siteId);
  }
  const drawables = [];
  const lights = [];
  const night = lighting === 'moonlit';
  const warm = season === 'summer' || season === 'spring';

  for (const site of sites) {
    const [fx, fy] = site.feature;
    const [sx, sy] = vp.projectGround(site.feature);
    const busy = occupied.has(site.id);
    drawables.push({
      kind: 'event',
      depth: cameraDepth([fx, fy, 0]) + (site.id === 'oak' ? 0.05 : 0),
      draw: (ctx) => (lowPoly3D
        ? drawLowPolyWoodlandSite(ctx, sx, sy, vp.scale, pal, site.id, { lighting, timeSec, glow: busy && night })
        : drawVignette(ctx, site, sx, sy, vp.scale, pal, lighting, timeSec, busy)),
    });

    if (site.id === 'camp' && site.firePos) {
      const [rx, ry] = site.firePos;
      const [bx, by] = vp.projectGround(site.firePos);
      const lit = busy || (night && season !== 'winter');
      drawables.push({
        kind: 'event',
        depth: cameraDepth([rx, ry, 0]),
        draw: (ctx) => {
          if (lit) {
            drawLowPolyBonfire(ctx, bx, by, vp.scale * 0.72, pal, timeSec, lighting);
            return;
          }
          if (lowPoly3D) {
            drawLowPolyWoodlandSite(ctx, bx, by, vp.scale, pal, 'fire-ring', { lighting });
            return;
          }
          ctx.save();
          ctx.translate(bx, by);
          ctx.scale(vp.scale / 100, vp.scale / 100);
          ctx.strokeStyle = edgedInk(0.45, night);
          ctx.lineWidth = 4;
          chip(ctx, pal.soil[1], 0, 0, 32, 16);
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2;
            stone(ctx, pal, Math.cos(a) * 28, Math.sin(a) * 14, 15, 9, false);
          }
          ctx.restore();
        },
      });
      if (lit) lights.push([bx, by - vp.scale * 0.32]);
    }

    if (site.id === 'fireflies' && warm && (night || lighting === 'golden')) {
      const [gx, gy] = vp.projectGround(site.pos);
      drawables.push({
        kind: 'event',
        depth: cameraDepth([site.pos[0], site.pos[1], 0.9]) + 0.5,
        draw: (ctx) => drawFireflies(ctx, gx, gy, vp.scale, timeSec, site.pos),
      });
      if (night) lights.push([gx, gy - vp.scale * 0.55]);
    }
  }
  return { drawables, lights };
}
