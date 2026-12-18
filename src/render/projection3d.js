import { SUN_DIR, TOWARD_CAMERA, headingTowardCamera, PORCH_CAMERA_NEAR, PORCH_CAMERA_SIDE } from '../core/camera.js';
import { createRng } from '../core/prng.js';
import { localToWorld } from '../core/geometry.js';
import { edgedInk, harvestColors, shadeHex } from './palette.js';

/**
 * Clean, crisp stylized 3D structure projector using the shared orthographic camera.
 * Keeps silhouettes bold and interior surface detail tidy and storybook-readable
 * at any ground heading (4-heading verified).
 */

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function normalOf(a, b, c) {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

function convexHull2D(pts) {
  if (pts.length <= 3) return pts;
  const sorted = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

export function createMesh(origin, heading, seed, extra = {}) {
  return {
    origin,
    heading,
    seed,
    roofStyle: extra.roofStyle || 'slate',
    barnStyle: extra.barnStyle || 'red',
    awningStyle: extra.awningStyle || 'red',
    put: (u, v, z = 0) => localToWorld(origin, heading, [u, v, z]),
    layer: 0,
    faces: [],
    lights: [],
    apples: [],
    cargoItems: [],
    interiorPlants: [],
    wheels: [],
    waterwheel: null,
    smokeOrigin: null,
  };
}

function addFace(mesh, localVerts, material, flipNormal = false, detail = null) {
  const world = localVerts.map((v) => mesh.put(v[0], v[1], v[2]));
  let normal = normalOf(world[0], world[1], world[world.length - 1]);
  if (flipNormal) normal = [-normal[0], -normal[1], -normal[2]];
  const facing = dot3(normal, TOWARD_CAMERA);
  const depth = world.reduce((acc, p) => acc + dot3(p, TOWARD_CAMERA), 0) / world.length;
  mesh.faces.push({
    world,
    material,
    normal,
    facing,
    layer: mesh.layer,
    depth,
    detail,
    seed: `${mesh.seed}:f${mesh.faces.length}`,
  });
}

function addBox(mesh, x, y, z, w, d, h, material, details = {}) {
  const a = [x, y, z];
  const b = [x + w, y, z];
  const c = [x + w, y + d, z];
  const d0 = [x, y + d, z];
  const A = [x, y, z + h];
  const B = [x + w, y, z + h];
  const C = [x + w, y + d, z + h];
  const D = [x, y + d, z + h];

  addFace(mesh, [a, b, B, A], material, false, details.back || null);
  addFace(mesh, [b, c, C, B], material, false, details.right || null);
  addFace(mesh, [d0, c, C, D], material, true, details.front || null);
  addFace(mesh, [a, d0, D, A], material, true, details.left || null);
  if (details.top !== false) {
    addFace(mesh, [A, B, C, D], details.top || material, false, details.topDetail || null);
  }
}

export function finalizeMesh(mesh, viewport) {
  const visibleFaces = mesh.faces
    .filter((f) => f.facing > 1e-5)
    .sort((a, b) => a.layer - b.layer || a.depth - b.depth)
    .map((f) => ({
      ...f,
      points: f.world.map((p) => viewport.project(p)),
    }));

  const shadowPts = mesh.faces.flatMap((f) =>
    f.world.map((p) => viewport.project(viewport.shadowGroundPoint(p)))
  );

  return {
    ...mesh,
    visibleFaces,
    shadowHull: convexHull2D(shadowPts),
  };
}

function drawQuad(ctx, pts, fill, stroke = null, lineW = 1) {
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineW;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

function paintFace(ctx, face, palette, night, roofStyle = 'slate', barnStyle = 'red', awningStyle = 'red', lowPoly = false, warmWindows = false) {
  const { points, world, material, normal, detail, seed } = face;
  const rng = createRng(seed);
  const sunAmt = Math.max(0, dot3(normal, SUN_DIR));
  // Keep a clear light plane without clipping the pale timber, stone and snow.
  const light = lowPoly
    ? 0.73 + 0.35 * sunAmt + 0.10 * Math.max(0, normal[2])
    : 0.80 + 0.28 * sunAmt + 0.08 * Math.max(0, normal[2]);

  const roofPal = (palette.roofStyles && palette.roofStyles[roofStyle]) || palette.roof;
  const gateBluePal = (palette.roofStyles && palette.roofStyles.slate) || palette.roof;
  const barnPal = (palette.barnStyles && palette.barnStyles[barnStyle]) || palette.wood;
  const matColors =
    material === 'gate'
      ? gateBluePal
      : material === 'roof'
      ? roofPal
      : material === 'barn-wall'
      ? barnPal
      : material === 'stone'
      ? palette.stone
      : material === 'stone-cap'
      ? (night
          ? ['#192d35', '#55727a', '#7c969c', '#a2b8bc']
          : ['#2a3d39', '#829188', '#b2bdb2', '#dde3d8'])
      : material === 'cobble-mortar'
      ? (night
          ? ['#15252c', '#33484e', '#455c62', '#5b7278']
          : ['#2a3532', '#525c57', '#67706a', '#7c847e'])
      : material === 'cobble-light'
      ? (night
          ? ['#192d35', '#5a737a', '#7d959b', '#a0b5b9']
          : ['#2f3c38', '#869088', '#b4bbb1', '#d9ded4'])
      : material === 'cobble-warm'
      ? (night
          ? ['#202c32', '#546468', '#748283', '#96a2a0']
          : ['#3b332c', '#8c7e6d', '#b5a590', '#d4c7b4'])
      : material === 'cobble-dark'
      ? (night
          ? ['#16262d', '#3e555c', '#587176', '#768d90']
          : ['#283532', '#606d66', '#838e85', '#a6b0a6'])
      : material === 'soil'
      ? palette.soil
      : material === 'fence'
      ? palette.fence
      : material === 'hive'
      ? palette.hive
      : material === 'awning'
      ? palette.oak
      : material === 'water-well'
      ? [palette.ink, palette.waterDeep, palette.waterMid, palette.waterShallow]
      : material === 'hay'
      ? palette.crops?.hay || ['#6b4c18', '#c79734', '#ebd06b', '#faea9e']
      : material === 'awning-stripe'
      ? [palette.ink, palette.roofTrim, palette.roofTrim, palette.roofTrim]
      : material === 'welcome-mat'
      ? [palette.ink, '#7d2022', '#b83230', '#d44c44']
      : material === 'flour-sack'
      ? [palette.ink, '#c9ba9b', '#ede2c8', '#faf3e1']
      : material === 'lantern-glass'
      ? [palette.ink, '#e8b948', night ? '#fff3a8' : '#fae078', '#fffce0']
      : material === 'barrel-oak'
      ? (night
          ? ['#1c1614', '#573c2a', '#75513a', '#91684c']
          : ['#352014', '#865432', '#ad7246', '#c98e5e'])
      : material === 'iron-hoop'
      ? (night
          ? ['#10151a', '#242d34', '#38434c', '#4c5964']
          : ['#1b1f22', '#394046', '#505860', '#69727a'])
      : material === 'wine-ruby'
      ? (night
          ? ['#1c0b14', '#4c182c', '#6c243f', '#8a3454']
          : ['#310e1c', '#6e1e3a', '#962c4f', '#b84268'])
      : material === 'firewood'
      ? palette.wood
      : palette.wood;

  const ink = material === 'glass-wall' || material === 'glass-roof' ? palette.ink : matColors[0];

  // Translucent Victorian conservatory glass walls & roof (bilinear UV + crisp structural glazing bars!)
  if (material === 'glass-wall' || material === 'glass-roof') {
    const fill =
      material === 'glass-roof'
        ? (night ? 'rgba(118, 168, 210, 0.46)' : 'rgba(146, 206, 228, 0.56)')
        : (night ? 'rgba(104, 152, 196, 0.42)' : 'rgba(134, 198, 222, 0.50)');
    drawQuad(ctx, points, fill, null);
    // Cozy warm amber botanical glow visible inside the conservatory at dusk/moonlit!
    if (night) {
      drawQuad(ctx, points, 'rgba(255, 224, 140, 0.24)', null);
    }
    if (points.length === 4) {
      const [a, b, c, d] = points;
      const uv = (u, v) => [
        (1 - v) * ((1 - u) * a[0] + u * b[0]) + v * ((1 - u) * d[0] + u * c[0]),
        (1 - v) * ((1 - u) * a[1] + u * b[1]) + v * ((1 - u) * d[1] + u * c[1]),
      ];
      // Twin crisp diagonal glass reflection glints
      ctx.save();
      ctx.strokeStyle = night ? 'rgba(255, 245, 200, 0.24)' : 'rgba(255, 255, 255, 0.40)';
      ctx.lineWidth = 1.85;
      const [s0x, s0y] = uv(0.16, 0.84);
      const [s1x, s1y] = uv(0.44, 0.20);
      ctx.beginPath();
      ctx.moveTo(s0x, s0y);
      ctx.lineTo(s1x, s1y);
      ctx.stroke();

      ctx.strokeStyle = night ? 'rgba(255, 245, 200, 0.16)' : 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = 1.1;
      const [t0x, t0y] = uv(0.54, 0.80);
      const [t1x, t1y] = uv(0.74, 0.34);
      ctx.beginPath();
      ctx.moveTo(t0x, t0y);
      ctx.lineTo(t1x, t1y);
      ctx.stroke();

      // Bold structural Victorian glazing bars (solid dark backing + bright ivory frame so panes never wash out in Pixel Art!)
      const cols = material === 'glass-roof' ? 4 : 3;
      const traceMuntins = () => {
        ctx.beginPath();
        for (let i = 1; i < cols; i++) {
          const [p0x, p0y] = uv(i / cols, 0);
          const [p1x, p1y] = uv(i / cols, 1);
          ctx.moveTo(p0x, p0y);
          ctx.lineTo(p1x, p1y);
        }
        const [m0x, m0y] = uv(0, 0.5);
        const [m1x, m1y] = uv(1, 0.5);
        ctx.moveTo(m0x, m0y);
        ctx.lineTo(m1x, m1y);
        ctx.stroke();
      };
      ctx.strokeStyle = ink;
      ctx.lineWidth = 3.2;
      traceMuntins();
      ctx.strokeStyle = palette.glassFrame || '#f5f2e4';
      ctx.lineWidth = 1.5;
      traceMuntins();
      ctx.restore();
    } else if (points.length === 3) {
      // Victorian gable mullion vertical bar
      const [l, r, t] = points;
      const mid = [(l[0] + r[0]) * 0.5, (l[1] + r[1]) * 0.5];
      ctx.save();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 3.0;
      ctx.beginPath();
      ctx.moveTo(mid[0], mid[1]);
      ctx.lineTo(t[0], t[1]);
      ctx.stroke();
      ctx.strokeStyle = palette.glassFrame || '#f5f2e4';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();
    }
    drawQuad(ctx, points, null, ink, 2.2);
    drawQuad(ctx, points, null, palette.glassFrame || '#f5f2e4', 1.15);
    return;
  }

  const baseIdx = material === 'roof' || material === 'beam' ? 2 : 2;
  const baseFill = shadeHex(matColors[Math.min(baseIdx, matColors.length - 1)], light);

  drawQuad(ctx, points, baseFill, null);

  if (points.length === 4) {
    const [a, b, c, d] = points;
    const uv = (u, v) => [
      (1 - v) * ((1 - u) * a[0] + u * b[0]) + v * ((1 - u) * d[0] + u * c[0]),
      (1 - v) * ((1 - u) * a[1] + u * b[1]) + v * ((1 - u) * d[1] + u * c[1]),
    ];
    const subQuad = (u0, v0, u1, v1, fill, stroke = null, lw = 0.8) =>
      drawQuad(ctx, [uv(u0, v0), uv(u1, v0), uv(u1, v1), uv(u0, v1)], fill, stroke, lw);

    const span = Math.hypot(
      world[1][0] - world[0][0],
      world[1][1] - world[0][1],
      world[1][2] - world[0][2]
    );
    const rise = Math.hypot(
      world[3][0] - world[0][0],
      world[3][1] - world[0][1],
      world[3][2] - world[0][2]
    );

    // Clean handcrafted architectural surface treatments (skipped in Low-Poly 3D mode for crisp flat facets!)
    if (!lowPoly) {
    if (material === 'firewood' && normal[2] < 0.6) {
      // Stardew-inspired neatly stacked cut firewood cord with round log end-grain & bark rings!
      subQuad(0, 0, 1, 1, shadeHex(matColors[0], light * 0.92), ink, 0.9);
      const logCols = Math.max(4, Math.min(7, Math.round(span * 4.2)));
      const logRows = Math.max(4, Math.min(6, Math.round(rise * 4.0)));
      const isFrontCut = Math.abs(normal[1]) >= Math.abs(normal[0]);
      if (isFrontCut) {
        // Cut circular log end-grain stacked in cozy staggered rows
        for (let r = 0; r < logRows; r++) {
          const stagger = (r % 2) * 0.35;
          const v = (r + 0.5) / logRows;
          for (let c = 0; c < logCols; c++) {
            const u = (c + 0.5 + stagger * 0.5) / (logCols + 0.3);
            if (u < 0.08 || u > 0.92) continue;
            const [lx, ly] = uv(u, v);
            const [ux, uy] = uv(u + 0.44 / logCols, v);
            const [vx, vy] = uv(u, v + 0.44 / logRows);
            const rad = Math.max(1.8, Math.min(Math.hypot(ux - lx, uy - ly), Math.hypot(vx - lx, vy - ly)));
            ctx.fillStyle = shadeHex(matColors[1], light * rng.range(0.86, 1.05));
            ctx.strokeStyle = ink;
            ctx.lineWidth = 0.85;
            ctx.beginPath();
            ctx.arc(lx, ly, rad, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            // Warm sunlit cut sapwood core
            ctx.fillStyle = shadeHex(palette.roofTrim, light * rng.range(0.84, 0.98));
            ctx.beginPath();
            ctx.arc(lx, ly, rad * 0.62, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else {
        // Side bark lengths of stacked logs
        for (let r = 0; r < logRows; r++) {
          const v0 = r / logRows;
          const v1 = (r + 1) / logRows;
          subQuad(0, v0, 1, v1, shadeHex(matColors[1], light * rng.range(0.88, 1.08)), ink, 0.75);
        }
      }
      // Sturdy timber rack frame posts on left & right
      subQuad(0, 0, 0.07, 1, shadeHex(matColors[1], light * 0.9), ink, 0.8);
      subQuad(0.93, 0, 1, 1, shadeHex(matColors[1], light * 0.9), ink, 0.8);
    } else if (material === 'welcome-mat') {
      subQuad(0.08, 0.14, 0.92, 0.86, shadeHex(matColors[2], light), shadeHex(matColors[1], light), 0.75);
    } else if (material === 'flour-sack') {
      // Cozy tied canvas grain/flour sack with dark twine cinch band & stitched seam
      subQuad(0, 0, 1, 1, shadeHex(matColors[2], light), ink, 0.85);
      if (normal[2] < 0.6) {
        subQuad(0, 0.68, 1, 0.78, shadeHex(palette.wood[1], light * 0.95), ink, 0.7);
      } else {
        subQuad(0.28, 0.28, 0.72, 0.72, shadeHex(matColors[1], light), ink, 0.7);
      }
    } else if (material === 'water-well') {
      // Deep luminous well water with crisp pale shimmer crescent
      subQuad(0.04, 0.04, 0.96, 0.96, shadeHex(matColors[1], 1.0));
      subQuad(0.14, 0.16, 0.82, 0.80, shadeHex(matColors[2], 1.05));
      subQuad(0.22, 0.54, 0.62, 0.72, palette.rippleBright);
    } else if (material === 'lantern-glass') {
      // Warm glowing wrought-iron lantern pane with dark corner muntin frame
      subQuad(0, 0, 1, 1, matColors[2], ink, 1.0);
      subQuad(0.22, 0.22, 0.78, 0.78, night ? '#fffbe0' : '#fff4b8');
    } else if (material === 'fence' && detail === 'deck-plank') {
      // Crisp crosswise cedar bridge / pier deck planks with warm board seams & grain alternate
      const planks = 4;
      for (let i = 0; i < planks; i++) {
        const u0 = i / planks;
        const u1 = (i + 1) / planks;
        const alt = i % 2 === 0 ? 1.04 : 0.94;
        subQuad(
          u0,
          0,
          u1,
          1,
          shadeHex(matColors[2], light * alt * rng.range(0.95, 1.05)),
          shadeHex(matColors[1], light * 0.78),
          0.85
        );
        // Soft wood grain tick
        if (i < planks - 1) {
          const [gx0, gy0] = uv(u1, 0.12);
          const [gx1, gy1] = uv(u1, 0.88);
          ctx.strokeStyle = shadeHex(matColors[0], light * 0.9);
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(gx0, gy0);
          ctx.lineTo(gx1, gy1);
          ctx.stroke();
        }
      }
    } else if (material === 'fence' && detail === 'well-roller') {
      // Rope-wound cedar crank drum with dark hemp coil lines
      subQuad(0, 0, 1, 1, shadeHex(matColors[2], light), ink, 0.85);
      for (let i = 1; i <= 5; i++) {
        const u = 0.26 + (i * 0.48) / 6;
        const [r0x, r0y] = uv(u, 0.05);
        const [r1x, r1y] = uv(u, 0.95);
        ctx.strokeStyle = shadeHex('#d9c292', light);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(r0x, r0y);
        ctx.lineTo(r1x, r1y);
        ctx.stroke();
      }
    } else if (material === 'fence' && detail === 'well-bucket') {
      // Iron-hooped cedar well bucket
      subQuad(0, 0, 1, 1, shadeHex(matColors[2], light), ink, 0.85);
      if (normal[2] < 0.6) {
        subQuad(0, 0.18, 1, 0.30, ink);
        subQuad(0, 0.72, 1, 0.84, ink);
      } else {
        subQuad(0.18, 0.18, 0.82, 0.82, palette.waterMid, ink, 0.75);
      }
    } else if (material === 'timber' && normal[2] < 0.6) {
      // Rich vertical cedar plank siding (skip ground stone plinth on elevated mill lofts & wooden market counters!)
      const hasPlinth = detail !== 'upper-timber' && detail !== 'farmstand-counter' && detail !== 'timber-plain';
      const vStart = hasPlinth ? 0.15 : 0;
      const planks = Math.max(7, Math.min(14, Math.round(span * 2.15)));
      for (let i = 0; i < planks; i++) {
        const u0 = i / planks;
        const u1 = (i + 1) / planks;
        const alt = i % 2 === 0 ? 1.025 : 0.965;
        const shade = shadeHex(matColors[2], light * alt * rng.range(0.96, 1.04));
        subQuad(u0, vStart, u1, 1, shade, shadeHex(matColors[1], light * 0.82), 0.82);
      }
      // Corner half-timber beams for cozy storybook framing
      subQuad(0, vStart, 0.065, 1, shadeHex(matColors[1], light * 0.94), ink, 0.88);
      subQuad(0.935, vStart, 1, 1, shadeHex(matColors[1], light * 0.94), ink, 0.88);
      if (hasPlinth) {
        // Dressed individual stone plinth blocks along foundation base
        const baseBlocks = Math.max(4, Math.min(9, Math.round(span * 1.45)));
        for (let i = 0; i < baseBlocks; i++) {
          const u0 = i / baseBlocks;
          const u1 = (i + 1) / baseBlocks;
          subQuad(u0, 0, u1, 0.15, shadeHex(palette.stone[2], light * rng.range(0.92, 1.08)), ink, 0.85);
        }
      }
      // Crisp under-eave cast shadow band + dark timber frieze beam along top of wall
      ctx.save();
      ctx.globalAlpha = 0.34;
      subQuad(0, 0.83, 1, 1.0, ink);
      ctx.restore();
      subQuad(0, 0.93, 1, 1.0, shadeHex(matColors[1], light * 0.85), ink, 0.75);
    } else if (material === 'hive' && normal[2] < 0.6) {
      // 3 crisp stacked cedar super boxes + landing ledge
      for (let i = 0; i < 3; i++) {
        const v0 = i / 3;
        const v1 = (i + 1) / 3;
        subQuad(0, v0, 1, v1, shadeHex(matColors[2], light * (0.94 + i * 0.045)), ink, 0.82);
      }
      subQuad(0.28, 0.04, 0.72, 0.14, ink);
      subQuad(0.24, 0.0, 0.76, 0.06, shadeHex(matColors[3], light), ink, 0.65);
    } else if (material === 'roof') {
      const cols = Math.max(5, Math.min(11, Math.round(span * 1.45)));
      const rows = Math.max(4, Math.min(7, Math.round(rise * 1.45)));
      for (let r = 0; r < rows; r++) {
        const v0 = r / rows;
        const v1 = (r + 1) / rows;
        const stagger = (r % 2) * 0.5;
        for (let c = -1; c <= cols; c++) {
          const u0 = Math.max(0, (c + stagger) / cols);
          const u1 = Math.min(1, (c + stagger + 1) / cols);
          if (u1 - u0 < 0.045) continue;
          const tileShade = shadeHex(matColors[2], light * rng.range(0.90, 1.10));
          subQuad(u0, v0, u1, v1, tileShade, shadeHex(matColors[1], light * 0.76), 0.85);
          // Crisp dark cast-shadow lip along bottom of each shingle course for layered depth
          if (r > 0) {
            subQuad(u0, v0, u1, v0 + (v1 - v0) * 0.14, shadeHex(matColors[1], light * 0.74));
          }
        }
      }
      // Crisp cream-timber bargeboard fascia trim along lower eave edge (suppressed on upper gambrel slopes)
      if (detail !== 'roof-upper') {
        subQuad(0, 0, 1, 0.088, shadeHex(palette.roofTrim, light), ink, 0.95);
      }
      // Winter snow-blanketed shingle drift caps resting across upper roof courses!
      if (palette.snowy || palette.roofSnow) {
        const snowLight = night ? '#b4cce0' : '#f2f8fc';
        const snowShade = night ? '#82a2be' : '#cbe0f0';
        const drifts = 5;
        for (let i = 0; i < drifts; i++) {
          const u0 = i / drifts;
          const u1 = (i + 1) / drifts;
          const dip = 0.28 + rng.range(0, 0.16);
          subQuad(u0, dip, u1, 1.0, snowLight, snowShade, 0.75);
          subQuad(u0, dip - 0.06, u1, dip + 0.03, snowShade);
        }
      }
    } else if (material === 'stone') {
      const courses = Math.max(2, Math.min(4, Math.round(rise * 1.5)));
      const blocks = Math.max(2, Math.min(5, Math.round(span * 1.15)));
      for (let r = 0; r < courses; r++) {
        const v0 = r / courses;
        const v1 = (r + 1) / courses;
        const stagger = (r % 2) * 0.45 + rng.range(-0.07, 0.07);
        for (let c = -1; c <= blocks; c++) {
          const u0 = Math.max(0, (c + stagger) / blocks);
          const u1 = Math.min(1, (c + stagger + 1) / blocks);
          if (u1 - u0 < 0.08) continue;
          const stoneShade = shadeHex(matColors[2], light * rng.range(0.90, 1.09));
          subQuad(u0, v0, u1, v1, stoneShade, shadeHex(matColors[0], 0.85), 0.72);
        }
      }
      // Occasional bright velvety moss accent on top stone faces
      if (normal[2] > 0.75 && rng.chance(0.42)) {
        const mu = rng.range(0.12, 0.58);
        const mv = rng.range(0.15, 0.55);
        subQuad(mu, mv, mu + rng.range(0.18, 0.30), mv + rng.range(0.18, 0.30), palette.stoneMoss);
      }
    } else if (material === 'soil' && normal[2] > 0.7) {
      // Soft tilled garden furrows across raised bed top
      for (let r = 0; r < 4; r++) {
        const v0 = 0.08 + r * 0.22;
        subQuad(0.05, v0, 0.95, v0 + 0.09, shadeHex(matColors[1], light * 0.96));
      }
    } else if (material === 'awning-stripe') {
      // Cheerful striped canvas awning for roadside farmstands (4 distinct colorways!)
      const awningColors = {
        red: palette.farmstandStripe || '#d95345',
        honey: '#dda136',
        sage: '#5a8f63',
        slate: '#4f7396',
      };
      const stripeCol = awningColors[awningStyle] || awningColors.red;
      const stripes = 6;
      for (let i = 0; i < stripes; i++) {
        const col = i % 2 === 0 ? stripeCol : palette.roofTrim;
        subQuad(i / stripes, 0, (i + 1) / stripes, 1, shadeHex(col, light), ink, 0.65);
      }
    } else if (material === 'hay') {
      // Textured golden straw bale with two dark twine binding straps
      for (let r = 0; r < 4; r++) {
        const v0 = r / 4;
        const v1 = (r + 1) / 4;
        subQuad(0, v0, 1, v1, shadeHex(matColors[2], light * rng.range(0.92, 1.08)), shadeHex(matColors[1], light * 0.85), 0.55);
      }
      subQuad(0.24, 0, 0.30, 1, shadeHex(matColors[0], light * 0.9));
      subQuad(0.70, 0, 0.76, 1, shadeHex(matColors[0], light * 0.9));
    }
    }
    if (lowPoly && material === 'awning-stripe') {
      const stripes = Math.max(4, Math.min(7, Math.round(span * 2.2)));
      const aCol =
        awningStyle === 'slate' || awningStyle === 'blue'
          ? '#4f7396'
          : awningStyle === 'sage' || awningStyle === 'green'
          ? '#5a8f63'
          : awningStyle === 'honey' || awningStyle === 'gold'
          ? '#dda136'
          : palette.farmstandStripe || '#d95345';
      for (let i = 0; i < stripes; i++) {
        if (i % 2 === 0) subQuad(i / stripes, 0, (i + 1) / stripes, 1, shadeHex(aCol, light));
      }
    }
    // Keep pier / bridge deck boards readable in Low-Poly 3D (normally skipped with other surface treatments)
    if (lowPoly && material === 'fence' && detail === 'deck-plank') {
      const planks = Math.max(3, Math.min(6, Math.round(span * 1.8)));
      for (let i = 0; i < planks; i++) {
        const u0 = i / planks;
        const u1 = (i + 1) / planks;
        const alt = i % 2 === 0 ? 1.06 : 0.9;
        subQuad(
          u0 + 0.012,
          0.02,
          u1 - 0.012,
          0.98,
          shadeHex(matColors[i % 2 === 0 ? 2 : 1], light * alt),
          shadeHex(matColors[0], light * 0.85),
          1.05
        );
      }
    }
    if (detail === 'hive-front-brood') {
      // Recessed dark bee entrance slot right above the protruding landing board + warm golden wax lip
      subQuad(0.24, 0.04, 0.76, 0.30, '#2a1b10', ink, 0.85);
      subQuad(0.28, 0.08, 0.72, 0.22, '#18100a');
      // Subtle golden honey-wax gleam inside the entrance reducer
      subQuad(0.32, 0.08, 0.68, 0.13, shadeHex('#e6a832', light * 0.85));
      // Small arched vent notch above the entrance
      subQuad(0.45, 0.56, 0.55, 0.72, '#3a2614', ink, 0.65);
    } else if (detail === 'hive-front-top') {
      // Cute painted golden honeycomb medallion badge + cream trim strip on the top honey super
      subQuad(0.0, 0.82, 1.0, 0.94, shadeHex(palette.roofTrim, light * 0.96), ink, 0.55);
      subQuad(0.40, 0.22, 0.60, 0.68, shadeHex('#f0b429', light * 1.05), ink, 0.75);
      subQuad(0.45, 0.33, 0.55, 0.57, shadeHex('#ffd966', light * 1.08));
    }

    // Cottage windows with painted timber shutters, crisp mullions & overflowing flower boxes
    const drawWindow = (u, v, w, h, withBox = false, withShutters = false) => {
      if (withShutters) {
        // Painted louvered shutters harmonizing with roof style (sage green on terracotta/slate, slate blue on moss)
        const shutterBase = roofStyle === 'moss' ? '#4a6b8a' : '#4f854d';
        const shutterCol = shadeHex(shutterBase, light);
        const sw = w * 0.28;
        for (const [su0, su1] of [
          [u - w * 0.5 - sw, u - w * 0.5],
          [u + w * 0.5, u + w * 0.5 + sw],
        ]) {
          subQuad(su0, v - h * 0.48, su1, v + h * 0.48, shutterCol, ink, 0.95);
          // Crisp horizontal shutter louver slats
          ctx.strokeStyle = ink;
          ctx.lineWidth = 0.75;
          for (let lv = 1; lv <= 3; lv++) {
            const yy = v - h * 0.48 + (h * 0.96 * lv) / 4;
            const [lx0, ly0] = uv(su0 + sw * 0.14, yy);
            const [lx1, ly1] = uv(su1 - sw * 0.14, yy);
            ctx.beginPath();
            ctx.moveTo(lx0, ly0);
            ctx.lineTo(lx1, ly1);
            ctx.stroke();
          }
        }
      }
      // Outer timber frame + warm cream inner sash + glowing glass pane
      const isLit = night || warmWindows || palette.emissiveStrength > 0;
      subQuad(u - w * 0.5, v - h * 0.5, u + w * 0.5, v + h * 0.5, shadeHex(palette.wood[1], light), ink, 1.05);
      subQuad(u - w * 0.42, v - h * 0.42, u + w * 0.42, v + h * 0.42, shadeHex(palette.roofTrim, light * (night ? 0.8 : 0.96)), ink, 0.7);
      subQuad(u - w * 0.34, v - h * 0.34, u + w * 0.34, v + h * 0.34, warmWindows && !night ? '#f4cd60' : palette.glass, ink, 0.75);
      // Subtle daytime sky glint or warm hearth/barn lantern core inside glass
      if (!isLit) {
        subQuad(u - w * 0.30, v + h * 0.04, u - w * 0.04, v + h * 0.28, 'rgba(240, 250, 255, 0.35)');
      } else {
        subQuad(u - w * 0.24, v - h * 0.22, u + w * 0.24, v + h * 0.20, 'rgba(255, 244, 184, 0.40)');
      }
      // Clean cross mullion
      ctx.strokeStyle = shadeHex(palette.wood[3], night ? 0.78 : 1.0);
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      const [mx0, my0] = uv(u, v - h * 0.34);
      const [mx1, my1] = uv(u, v + h * 0.34);
      const [hx0, hy0] = uv(u - w * 0.34, v);
      const [hx1, hy1] = uv(u + w * 0.34, v);
      ctx.moveTo(mx0, my0);
      ctx.lineTo(mx1, my1);
      ctx.moveTo(hx0, hy0);
      ctx.lineTo(hx1, hy1);
      ctx.stroke();

      if (withBox) {
        // Cozy timber planter box + lush foliage + colorful flower dots beneath window sill
        subQuad(u - w * 0.58, v - h * 0.66, u + w * 0.58, v - h * 0.46, shadeHex(palette.wood[1], light), ink, 0.88);
        for (let i = -1; i <= 1; i++) {
          const [fx, fy] = uv(u + i * w * 0.30, v - h * 0.44);
          ctx.fillStyle = palette.oak[2];
          ctx.strokeStyle = ink;
          ctx.lineWidth = 0.65;
          ctx.beginPath();
          ctx.arc(fx, fy, 2.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = palette.flowers[(i + 2) % palette.flowers.length];
          ctx.beginPath();
          ctx.arc(fx, fy - 0.9, 1.55, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    if (detail === 'cottage-front') {
      // Cozy handcrafted front door with dark timber header lintel, upper glass pane & wood planks
      subQuad(0.36, 0.68, 0.64, 0.74, shadeHex(palette.wood[1], light * 0.9), ink, 0.95);
      subQuad(0.38, 0.03, 0.62, 0.68, shadeHex(palette.wood[1], light), ink, 1.15);
      subQuad(0.41, 0.05, 0.59, 0.64, shadeHex(roofPal[2], light), ink, 0.95);
      // Recessed upper cottage door window pane (glows warm at dusk/night!)
      subQuad(0.445, 0.42, 0.555, 0.59, shadeHex(palette.roofTrim, light * 0.95), ink, 0.75);
      subQuad(0.46, 0.44, 0.54, 0.57, palette.glass, ink, 0.65);
      // Recessed lower door wood panel
      subQuad(0.445, 0.11, 0.555, 0.35, shadeHex(roofPal[1], light * 1.05), ink, 0.75);
      // Brass doorknob
      const [kx, ky] = uv(0.555, 0.34);
      ctx.fillStyle = '#f2d06b';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.arc(kx, ky, 2.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Shuttered cottage windows with flower boxes (keep right window clear of firewood awning!)
      drawWindow(0.20, 0.48, 0.16, 0.27, true, true);
      drawWindow(0.80, 0.48, 0.15, 0.25, true, true);
    } else if (detail === 'cottage-side') {
      drawWindow(0.50, 0.49, 0.20, 0.27, true, true);
    } else if (detail === 'mill-front') {
      // Heavy stone-lintel arched-feel oak millhouse door with wrought-iron straps & glowing brass lantern
      subQuad(0.18, 0.72, 0.50, 0.80, shadeHex(palette.stone[1], light * 0.96), ink, 0.95);
      subQuad(0.20, 0.03, 0.48, 0.72, shadeHex(palette.wood[1], light), ink, 1.15);
      subQuad(0.23, 0.05, 0.45, 0.68, shadeHex(palette.wood[2], light), ink, 0.9);
      // Vertical oak door plank seams
      for (const du of [0.29, 0.34, 0.39]) {
        const [d0x, d0y] = uv(du, 0.06);
        const [d1x, d1y] = uv(du, 0.67);
        ctx.strokeStyle = ink;
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(d0x, d0y);
        ctx.lineTo(d1x, d1y);
        ctx.stroke();
      }
      // Wrought-iron hinge straps & brass door ring
      subQuad(0.23, 0.18, 0.34, 0.23, ink);
      subQuad(0.23, 0.52, 0.34, 0.57, ink);
      const [rx, ry] = uv(0.41, 0.36);
      ctx.fillStyle = '#f2d06b';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      ctx.arc(rx, ry, 2.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Glowing brass mill lantern mounted beside the doorway
      const [lx, ly] = uv(0.55, 0.62);
      ctx.fillStyle = ink;
      ctx.fillRect(lx - 2.4, ly - 3.4, 4.8, 5.8);
      ctx.fillStyle = night ? '#fff098' : '#f2c852';
      ctx.fillRect(lx - 1.5, ly - 2.1, 3.0, 3.4);
      // Shuttered warm millhouse window
      drawWindow(0.75, 0.50, 0.18, 0.32, false, true);
    } else if (detail === 'farmstand-counter') {
      // Hand-painted wooden chalkboard menu sign framed right on the front market counter!
      subQuad(0.22, 0.22, 0.78, 0.80, shadeHex(palette.wood[1], light), ink, 1.0);
      subQuad(0.26, 0.27, 0.74, 0.75, '#2b3830', ink, 0.8);
      // Crisp cream chalk lettering strokes across the board
      ctx.strokeStyle = '#f5f0d8';
      ctx.lineWidth = 1.25;
      ctx.lineCap = 'round';
      for (const [vRow, uEnd] of [[0.61, 0.68], [0.47, 0.62], [0.35, 0.55]]) {
        const [c0x, c0y] = uv(0.32, vRow);
        const [c1x, c1y] = uv(uEnd, vRow);
        ctx.beginPath();
        ctx.moveTo(c0x, c0y);
        ctx.lineTo(c1x, c1y);
        ctx.stroke();
      }
    } else if (material === 'barn-wall' && normal[2] < 0.6 && detail !== 'barn-loft-window') {
      // Crisp vertical board-and-batten barn siding across ALL barn walls (front, sides, back & gambrel gables!)
      const isGable = detail === 'barn-gable';
      const isCupola = detail === 'barn-cupola';
      const trim = shadeHex(palette.roofTrim, light);

      if (isCupola) {
        // Cream-trimmed barn cupola with dark horizontal louver vents
        subQuad(0, 0, 1, 1, shadeHex(barnPal[2], light), ink, 0.9);
        subQuad(0.14, 0.16, 0.86, 0.84, trim, ink, 0.85);
        subQuad(0.22, 0.24, 0.78, 0.76, shadeHex(barnPal[0], light * 0.9), ink, 0.75);
        ctx.strokeStyle = trim;
        ctx.lineWidth = 0.85;
        for (let lv = 1; lv <= 3; lv++) {
          const yy = 0.24 + (0.52 * lv) / 4;
          const [lx0, ly0] = uv(0.24, yy);
          const [lx1, ly1] = uv(0.76, yy);
          ctx.beginPath();
          ctx.moveTo(lx0, ly0);
          ctx.lineTo(lx1, ly1);
          ctx.stroke();
        }
      } else if (isGable) {
        // Plumb vertical board-and-batten planks cleanly clipped to the gambrel gable trapezoid!
        const [p0, p1, p2, p3] = points;
        // Identify bottom (wider) edge vs top (narrower) edge regardless of flip order
        const d01 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
        const d32 = Math.hypot(p2[0] - p3[0], p2[1] - p3[1]);
        const botA = d01 >= d32 ? p0 : p3;
        const botB = d01 >= d32 ? p1 : p2;
        const topMid = d01 >= d32
          ? [(p2[0] + p3[0]) * 0.5, (p2[1] + p3[1]) * 0.5]
          : [(p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5];
        const botMid = [(botA[0] + botB[0]) * 0.5, (botA[1] + botB[1]) * 0.5];
        const upX = topMid[0] - botMid[0];
        const upY = topMid[1] - botMid[1];
        const boards = 10;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(points[0][0], points[0][1]);
        for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
        ctx.closePath();
        ctx.clip();
        for (let i = 0; i < boards; i++) {
          const t0 = i / boards;
          const t1 = (i + 1) / boards;
          const bx0 = botA[0] + (botB[0] - botA[0]) * t0;
          const by0 = botA[1] + (botB[1] - botA[1]) * t0;
          const bx1 = botA[0] + (botB[0] - botA[0]) * t1;
          const by1 = botA[1] + (botB[1] - botA[1]) * t1;
          const alt = i % 2 === 0 ? 1.03 : 0.96;
          drawQuad(
            ctx,
            [
              [bx0, by0],
              [bx1, by1],
              [bx1 + upX * 1.15, by1 + upY * 1.15],
              [bx0 + upX * 1.15, by0 + upY * 1.15],
            ],
            shadeHex(barnPal[2], light * alt * rng.range(0.96, 1.04)),
            shadeHex(barnPal[1], light * 0.78),
            0.78
          );
        }
        ctx.restore();
      } else {
        const boards = Math.max(7, Math.min(13, Math.round(span * 1.9)));
        for (let i = 0; i < boards; i++) {
          const alt = i % 2 === 0 ? 1.03 : 0.96;
          subQuad(
            i / boards,
            0.10,
            (i + 1) / boards,
            1,
            shadeHex(barnPal[2], light * alt * rng.range(0.96, 1.04)),
            shadeHex(barnPal[1], light * 0.80),
            0.78
          );
        }

        // Dressed stone plinth foundation along barn base
        const blocks = Math.max(5, Math.min(9, Math.round(span * 1.4)));
        for (let i = 0; i < blocks; i++) {
          subQuad(i / blocks, 0, (i + 1) / blocks, 0.10, shadeHex(palette.stone[2], light * rng.range(0.92, 1.08)), ink, 0.82);
        }
        // Under-eave cast shadow band
        ctx.save();
        ctx.globalAlpha = 0.28;
        subQuad(0, 0.85, 1, 1.0, ink);
        ctx.restore();
        // Crisp cream corner trim pilasters
        subQuad(0.0, 0.10, 0.065, 1.0, trim, ink, 0.9);
        subQuad(0.935, 0.10, 1.0, 1.0, trim, ink, 0.9);

        if (detail === 'barn-front') {
          // Iconic cream-trimmed double barn doors with bold solid-polygon X cross-braces & wrought-iron hardware
          subQuad(0.24, 0.02, 0.76, 0.76, trim, ink, 1.15);
          subQuad(0.28, 0.05, 0.49, 0.72, shadeHex(barnPal[1], light), ink, 0.95);
          subQuad(0.51, 0.05, 0.72, 0.72, shadeHex(barnPal[1], light), ink, 0.95);
          // Subtle vertical plank seams inside barn doors
          for (const du of [0.35, 0.42, 0.58, 0.65]) {
            const [p0x, p0y] = uv(du, 0.06);
            const [p1x, p1y] = uv(du, 0.71);
            ctx.strokeStyle = ink;
            ctx.lineWidth = 0.7;
            ctx.beginPath();
            ctx.moveTo(p0x, p0y);
            ctx.lineTo(p1x, p1y);
            ctx.stroke();
          }
          // Bold solid cream diagonal X cross-braces (drawn as crisp filled beams so they stay 100% solid in Pixel Art!)
          const bw = 0.024;
          for (const [u0, u1] of [
            [0.29, 0.48],
            [0.52, 0.71],
          ]) {
            drawQuad(
              ctx,
              [uv(u0, 0.075), uv(u0 + bw, 0.06), uv(u1, 0.695), uv(u1 - bw, 0.71)],
              trim,
              ink,
              0.8
            );
            drawQuad(
              ctx,
              [uv(u1 - bw, 0.06), uv(u1, 0.075), uv(u0 + bw, 0.71), uv(u0, 0.695)],
              trim,
              ink,
              0.8
            );
          }
          // Wrought-iron strap hinges & warm barn lantern mounted over doors
          for (const hv of [0.20, 0.56]) {
            subQuad(0.28, hv, 0.34, hv + 0.045, ink);
            subQuad(0.66, hv, 0.72, hv + 0.045, ink);
          }
          // Glowing brass barn lantern centered above double doors
          const [lx, ly] = uv(0.50, 0.86);
          ctx.fillStyle = ink;
          ctx.fillRect(lx - 2.6, ly - 3.6, 5.2, 6.2);
          ctx.fillStyle = night ? '#fff098' : '#f2c852';
          ctx.fillRect(lx - 1.6, ly - 2.2, 3.2, 3.6);
        } else if (detail === 'barn-side') {
          drawWindow(0.22, 0.56, 0.14, 0.25, false, false);
          drawWindow(0.50, 0.56, 0.14, 0.25, false, false);
          drawWindow(0.78, 0.56, 0.14, 0.25, false, false);
        }
      }
    } else if (detail === 'barn-loft-window') {
      // Plumb, square-framed cream-trimmed hayloft window on barn gable (glows warm amber when occupied!)
      const trim = shadeHex(palette.roofTrim, light);
      subQuad(0.0, 0.0, 1.0, 1.0, trim, ink, 1.05);
      subQuad(0.12, 0.12, 0.88, 0.88, warmWindows && !night ? '#f4cd60' : palette.glass, ink, 0.8);
      if (warmWindows || night) {
        subQuad(0.24, 0.24, 0.76, 0.76, 'rgba(255, 244, 184, 0.52)');
      }
      ctx.strokeStyle = trim;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      const [mx0, my0] = uv(0.5, 0.12);
      const [mx1, my1] = uv(0.5, 0.88);
      const [hx0, hy0] = uv(0.12, 0.5);
      const [hx1, hy1] = uv(0.88, 0.5);
      ctx.moveTo(mx0, my0);
      ctx.lineTo(mx1, my1);
      ctx.moveTo(hx0, hy0);
      ctx.lineTo(hx1, hy1);
      ctx.stroke();
    }
  } else if (points.length === 3 && (detail === 'cottage-gable' || detail === 'mill-gable' || detail === 'barn-gable-top')) {
    // Vertical cedar / barn planks clipped cleanly inside the gable triangle!
    const [l, r, t] = points;
    const mid = [(l[0] + r[0]) * 0.5, (l[1] + r[1]) * 0.5];
    const triPt = (u, v) => [
      mid[0] + (r[0] - l[0]) * u + (t[0] - mid[0]) * v,
      mid[1] + (r[1] - l[1]) * u + (t[1] - mid[1]) * v,
    ];

    if (detail === 'cottage-gable' || detail === 'mill-gable' || detail === 'barn-gable-top') {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(l[0], l[1]);
      ctx.lineTo(r[0], r[1]);
      ctx.lineTo(t[0], t[1]);
      ctx.closePath();
      ctx.clip();
      const cols = detail === 'cottage-gable' ? 10 : detail === 'mill-gable' ? 9 : 7;
      for (let i = 0; i < cols; i++) {
        const u0 = -0.5 + i / cols;
        const u1 = -0.5 + (i + 1) / cols;
        const alt = i % 2 === 0 ? 1.03 : 0.96;
        const plankPoly = [triPt(u0, 0), triPt(u1, 0), triPt(u1, 1.05), triPt(u0, 1.05)];
        drawQuad(ctx, plankPoly, shadeHex(matColors[2], light * alt), shadeHex(matColors[1], light * 0.82), 0.78);
      }
      ctx.restore();
    }

    if (detail === 'cottage-gable' || detail === 'mill-gable') {
      // True 3D perspective-aligned timber attic loft window projected right onto the gable triangle!
      const isMill = detail === 'mill-gable';
      const hw = isMill ? 0.13 : 0.095;
      const v0 = isMill ? 0.14 : 0.22;
      const v1 = isMill ? 0.56 : 0.58;
      const framePoly = [triPt(-hw, v0), triPt(hw, v0), triPt(hw, v1), triPt(-hw, v1)];
      const sashPoly = [
        triPt(-hw * 0.82, v0 + (v1 - v0) * 0.10),
        triPt(hw * 0.82, v0 + (v1 - v0) * 0.10),
        triPt(hw * 0.82, v1 - (v1 - v0) * 0.10),
        triPt(-hw * 0.82, v1 - (v1 - v0) * 0.10),
      ];
      const panePoly = [
        triPt(-hw * 0.68, v0 + (v1 - v0) * 0.17),
        triPt(hw * 0.68, v0 + (v1 - v0) * 0.17),
        triPt(hw * 0.68, v1 - (v1 - v0) * 0.17),
        triPt(-hw * 0.68, v1 - (v1 - v0) * 0.17),
      ];
      drawQuad(ctx, framePoly, shadeHex(palette.wood[1], light), ink, 1.1);
      drawQuad(ctx, sashPoly, shadeHex(palette.roofTrim, light * 0.94), ink, 0.7);
      drawQuad(ctx, panePoly, palette.glass, ink, 0.8);
      // Warm timber cross-mullions + subtle windowsill bar
      const vm = (v0 + v1) * 0.5;
      const mTop = triPt(0, v1 - (v1 - v0) * 0.17);
      const mBot = triPt(0, v0 + (v1 - v0) * 0.17);
      const mL = triPt(-hw * 0.68, vm);
      const mR = triPt(hw * 0.68, vm);
      ctx.strokeStyle = shadeHex(palette.wood[2], light * 1.12);
      ctx.lineWidth = isMill ? 1.3 : 1.05;
      ctx.beginPath();
      ctx.moveTo(mTop[0], mTop[1]);
      ctx.lineTo(mBot[0], mBot[1]);
      ctx.moveTo(mL[0], mL[1]);
      ctx.lineTo(mR[0], mR[1]);
      ctx.stroke();
      const sillPoly = [
        triPt(-hw * 1.18, v0 - 0.045),
        triPt(hw * 1.18, v0 - 0.045),
        triPt(hw * 1.18, v0 + 0.015),
        triPt(-hw * 1.18, v0 + 0.015),
      ];
      drawQuad(ctx, sillPoly, shadeHex(palette.wood[2], light), ink, 0.9);
    }
  }

  // Crisp outer silhouette stroke for storybook readability (warm Artazen facet edge in Low-Poly 3D!)
  if (lowPoly) {
    drawQuad(ctx, points, null, edgedInk(0.49, night), material === 'roof' ? 1.18 : 0.87);
  } else {
    drawQuad(ctx, points, null, ink, material === 'roof' ? 1.45 : 1.08);
  }
}

/* ==================== STRUCTURE MODEL BUILDERS (METERS) ==================== */

/** Cottage-local seats on the porch nightcap bench (left of the door, facing +Y). */
export const COTTAGE_PORCH_NIGHTCAP_SEATS = [
  [-1.9, 2.44],
  [-1.02, 2.44],
];

export function buildCottageMesh(obj, part = 'all') {
  const roofStyle = obj.roofStyle || ['slate', 'terracotta', 'moss'][(obj.variant ?? 0) % 3] || 'slate';
  const mesh = createMesh(obj.position, obj.heading, obj.id, { roofStyle });
  const includeBase = part === 'all' || part === 'base';
  const includePorchRoof = part === 'all' || part === 'front';
  const frontPostIndex = part === 'post0' ? 0 : part === 'post1' ? 1 : -1;
  // A whole wall or deck can have a nearer centroid than a bench leg resting on it.
  // Order the visible porch by support, but leave a far porch in natural depth order.
  const porchFacing = headingTowardCamera(obj.heading);
  const nextPorchLayer = () => {
    if (porchFacing > PORCH_CAMERA_SIDE) mesh.layer++;
  };
  const w = 5.6;
  const d = 4.2;
  const hw = w * 0.5;
  const hd = d * 0.5;
  const eave = 2.65;
  const peak = 4.75;

  const porchW = 5.18;
  const porchD = 1.56;
  const porchH = 0.34;
  const porchX = -porchW * 0.5;
  const porchY = hd - 0.05;
  const porchFront = porchY + porchD;
  const postW = 0.15;
  const postFrontY = porchFront - 0.28;
  const postXs = [porchX + 0.16, porchW * 0.5 - 0.31];
  const awningHalfW = postXs[1] + postW + 0.11;
  const awningBackY = hd + 0.28;
  const postBackY = awningBackY + 0.03;
  const awningFrontY = postFrontY + postW + 0.05;
  // Keep the cloth clearly above seated farmers (hats included) — old eave-0.05 sat too low.
  const awningBackZ = eave + 0.28;
  const awningFrontZ = awningBackZ - 0.14;
  const awningZAt = (y) => {
    const t = (y - awningBackY) / (awningFrontY - awningBackY);
    return awningBackZ + t * (awningFrontZ - awningBackZ);
  };
  const postUnder = (y) => awningZAt(y) - porchH;

  if (includeBase) {
    // Main timber walls
    addBox(mesh, -hw, -hd, 0, w, d, eave, 'timber', {
      front: 'cottage-front',
      left: 'cottage-side',
      right: 'cottage-side',
      top: false,
    });
    addFace(mesh, [[-hw, hd, eave], [hw, hd, eave], [0, hd, peak]], 'timber', true, 'cottage-gable');
    addFace(mesh, [[-hw, -hd, eave], [hw, -hd, eave], [0, -hd, peak]], 'timber', false, 'cottage-gable');

    // Farmhouse front porch deck, step, and back posts — roof draws later so walkers tuck under it.
    nextPorchLayer();
    addBox(mesh, porchX, porchY, 0, porchW, porchD, porchH, 'beam');
    nextPorchLayer();
    addBox(mesh, -1.08, porchFront - 0.08, 0, 2.16, 0.42, 0.16, 'stone');
    addFace(
      mesh,
      [
        [-0.46, hd + 0.28, porchH + 0.012],
        [0.46, hd + 0.28, porchH + 0.012],
        [0.46, hd + 0.78, porchH + 0.012],
        [-0.46, hd + 0.78, porchH + 0.012],
      ],
      'welcome-mat',
      false
    );
    for (const px of postXs) {
      addBox(mesh, px, postBackY, porchH, postW, postW, postUnder(postBackY), 'beam', { top: false });
    }
    nextPorchLayer();
    addBox(mesh, porchW * 0.5 - 1.24, hd + 0.14, porchH, 0.92, 0.5, 0.9, 'firewood');

    // Chunky two-seater in the open bay left of the door — porch nightcap sits here.
    const benchW = 1.64;
    const benchX = -2.28;
    const benchY = hd + 0.14;
    for (const x of [benchX + 0.1, benchX + benchW - 0.26]) {
      addBox(mesh, x, benchY + 0.06, porchH, 0.16, 0.50, 0.38, 'beam');
      addBox(mesh, x, benchY - 0.06, porchH, 0.16, 0.12, 1, 'beam');
    }
    nextPorchLayer();
    addBox(mesh, benchX, benchY + 0.06, porchH + 0.38, benchW, 0.54, 0.12, 'fence', {
      topDetail: 'deck-plank',
    });
    nextPorchLayer();
    addBox(mesh, benchX, benchY - 0.04, porchH + 0.50, benchW, 0.14, 0.5, 'fence');
    nextPorchLayer();
    for (const x of [benchX, benchX + benchW - 0.16]) {
      addBox(mesh, x, benchY + 0.10, porchH + 0.5, 0.16, 0.48, 0.16, 'beam');
    }
  }

  // Front posts sort on their own so a farmer walking past covers the post.
  // The awning stays a separate, later layer and still covers sitters.
  const addFrontPost = (px) => {
    addBox(mesh, px, postFrontY, porchH, postW, postW, postUnder(postFrontY), 'beam', { top: false });
    mesh.porchPostLocal = [px + postW * 0.5, postFrontY + postW * 0.5];
    mesh.porchPostAnchor = mesh.put(px + postW * 0.5, postFrontY + postW * 0.5, 0);
  };
  if (frontPostIndex >= 0) {
    addFrontPost(postXs[frontPostIndex]);
    return mesh;
  }

  if (includePorchRoof) {
    if (part === 'all') {
      nextPorchLayer();
      for (const px of postXs) addFrontPost(px);
    }
    nextPorchLayer();
    addFace(
      mesh,
      [
        [-awningHalfW, awningBackY, awningBackZ],
        [awningHalfW, awningBackY, awningBackZ],
        [awningHalfW, awningFrontY, awningFrontZ],
        [-awningHalfW, awningFrontY, awningFrontZ],
      ],
      'awning',
      false
    );
    mesh.lights.push(mesh.put(postXs[1] + 0.08, postFrontY + 0.08, awningZAt(postFrontY) - 0.08));
    mesh.porchRoofAnchor = mesh.put(0, awningFrontY, awningFrontZ);
  }

  if (!includeBase) return mesh;

  // The roof must cover the inset gable even when the roof's centroid is farther away.
  // The rake boards are the last strip of each slope, not a second, offset roof.
  mesh.layer++;
  const roofX = hw + 0.52;
  const roofY = hd + 0.46;
  const ridge = peak + 0.14;
  const lip = eave - 0.22;
  const slateY = roofY - 0.12;
  const roofZ = (x) => ridge + (lip - ridge) * Math.abs(x) / roofX;
  for (const x of [-roofX, roofX]) {
    const slope = (y0, y1, material, detail) => addFace(mesh, [
      [0, y0, ridge], [x, y0, lip], [x, y1, lip], [0, y1, ridge],
    ], material, x < 0, detail);
    slope(-slateY, slateY, 'roof');
    slope(-roofY, -slateY, 'beam', 'roof-ridge');
    slope(slateY, roofY, 'beam', 'roof-ridge');
    for (const y of [-roofY, roofY]) {
      addFace(mesh, [
        [0, y, ridge], [x, y, lip], [x, y, lip - 0.12], [0, y, ridge - 0.12],
      ], 'beam', x * y < 0, 'roof-ridge');
    }
  }

  mesh.layer++;
  const ridgeDetail = {
    front: 'roof-ridge',
    back: 'roof-ridge',
    left: 'roof-ridge',
    right: 'roof-ridge',
    topDetail: 'roof-ridge',
  };
  addBox(mesh, -0.14, -roofY, roofZ(0.14), 0.28, roofY * 2, 0.22, 'beam', ridgeDetail);

  // Cut the chimney's foot to the same pitch so it stops flush at the slate.
  const chX = -hw * 0.55;
  const chY = -hd * 0.35;
  const chTop = eave + 2.9;
  const corners = [[chX, chY], [chX + 0.92, chY], [chX + 0.92, chY + 0.92], [chX, chY + 0.92]];
  for (let i = 0; i < corners.length; i++) {
    const [x0, y0] = corners[i];
    const [x1, y1] = corners[(i + 1) % corners.length];
    addFace(mesh, [
      [x0, y0, roofZ(x0)], [x1, y1, roofZ(x1)], [x1, y1, chTop], [x0, y0, chTop],
    ], 'stone', false, 'chimney');
  }
  mesh.layer++;
  const chimneyDetail = {
    front: 'chimney',
    back: 'chimney',
    left: 'chimney',
    right: 'chimney',
    topDetail: 'chimney',
  };
  addBox(mesh, chX - 0.1, chY - 0.1, chTop, 1.12, 1.12, 0.24, 'stone', chimneyDetail);
  mesh.smokeOrigin = mesh.put(chX + 0.46, chY + 0.46, eave + 3.25);

  // Warm window light anchors for Moonlit bloom
  mesh.lights.push(mesh.put(-hw * 0.58, hd + 0.1, 1.25));
  mesh.lights.push(mesh.put(hw * 0.58, hd + 0.1, 1.25));
  mesh.lights.push(mesh.put(hw + 0.1, 0, 1.25));
  mesh.lights.push(mesh.put(-hw - 0.1, 0, 1.25));

  return mesh;
}

export function buildHiveMesh(obj) {
  const roofStyle = obj.roofStyle || ['slate', 'moss', 'terracotta'][(obj.variant ?? 0) % 3] || 'slate';
  const mesh = createMesh(obj.position, obj.heading, obj.id, { roofStyle });
  const w = 1.18;
  const d = 0.96;
  const hw = w * 0.5;
  const hd = d * 0.5;

  // 1. Sturdy timber hive stand with 4 legs + front/back horizontal cross-braces
  for (const lx of [-0.48, 0.36]) {
    for (const ly of [-0.38, 0.26]) {
      addBox(mesh, lx, ly, 0, 0.12, 0.12, 0.28, 'beam');
    }
  }
  addBox(mesh, -0.44, -0.36, 0.10, 0.88, 0.08, 0.09, 'beam');
  addBox(mesh, -0.44, 0.28, 0.10, 0.88, 0.08, 0.09, 'beam');

  // 2. Wide cedar bottom board base + real 3D protruding bee landing board (alighting shelf) on front (+Y)
  addBox(mesh, -hw - 0.05, -hd - 0.04, 0.26, w + 0.10, d + 0.08, 0.09, 'fence');
  addBox(mesh, -hw + 0.04, hd + 0.02, 0.26, w - 0.08, 0.24, 0.08, 'fence');

  // 3. Three distinct 3D stacked Langstroth cedar super boxes with stepped reveal seams & side lift cleats!
  // Deep brood box (bottom) with dark bee entrance slot facing the landing board
  addBox(mesh, -hw, -hd, 0.35, w, d, 0.34, 'hive', {
    top: false,
    front: 'hive-front-brood',
  });
  // Mid honey super (slightly inset by 0.025m for crisp shadow band & dimensional stacking)
  addBox(mesh, -hw + 0.025, -hd + 0.02, 0.69, w - 0.05, d - 0.04, 0.27, 'hive', {
    top: false,
  });
  // Top honey super with painted honeycomb badge & cream fascia accent
  addBox(mesh, -hw, -hd, 0.96, w, d, 0.26, 'hive', {
    top: false,
    front: 'hive-front-top',
  });
  // Carved cedar side hand-hold lift cleats on left & right walls of brood + upper super
  for (const cz of [0.55, 0.84, 1.09]) {
    addBox(mesh, -hw - 0.05, -0.22, cz, 0.055, 0.44, 0.07, 'beam');
    addBox(mesh, hw - 0.005, -0.22, cz, 0.055, 0.44, 0.07, 'beam');
  }

  // 4. Charming pitched 2-slope gabled shingle roof cap + overhanging eaves + cedar ridge beam!
  const eaveZ = 1.21;
  const peakZ = 1.56;
  const rx = hw + 0.16;
  const ry = hd + 0.16;
  // Front & back gable triangles closing cleanly under the pitched cap (outward-facing normals!)
  addFace(
    mesh,
    [
      [-hw, hd, eaveZ],
      [hw, hd, eaveZ],
      [0, hd, peakZ - 0.02],
    ],
    'hive'
  );
  addFace(
    mesh,
    [
      [hw, -hd, eaveZ],
      [-hw, -hd, eaveZ],
      [0, -hd, peakZ - 0.02],
    ],
    'hive'
  );
  // Left & right pitched shingle roof slopes (CCW outward-upward normals!)
  addFace(
    mesh,
    [
      [-rx, ry, eaveZ - 0.03],
      [-rx, -ry, eaveZ - 0.03],
      [0, -ry, peakZ],
      [0, ry, peakZ],
    ],
    'roof'
  );
  addFace(
    mesh,
    [
      [rx, -ry, eaveZ - 0.03],
      [rx, ry, eaveZ - 0.03],
      [0, ry, peakZ],
      [0, -ry, peakZ],
    ],
    'roof'
  );
  // Crisp eave fascia thickness strips along left & right overhangs so the cap feels chunky & solid!
  addBox(mesh, -rx - 0.02, -ry, eaveZ - 0.09, 0.07, ry * 2, 0.08, 'roofTrim');
  addBox(mesh, rx - 0.05, -ry, eaveZ - 0.09, 0.07, ry * 2, 0.08, 'roofTrim');
  // Crisp cedar ridge beam capping the gabled roof peak
  addBox(mesh, -0.065, -ry - 0.02, peakZ - 0.03, 0.13, ry * 2 + 0.04, 0.09, 'beam');

  // 5. Little golden honey jar resting neatly on a mini side shelf on alternating hives!
  if ((obj.variant ?? 0) % 2 === 0) {
    addBox(mesh, hw + 0.02, -0.16, 0.27, 0.28, 0.32, 0.07, 'fence');
    mesh.cargoItems = mesh.cargoItems || [];
    mesh.cargoItems.push({ kind: 'honey_jar', pt: mesh.put(hw + 0.16, 0.0, 0.35), r: 0.13 });
  }

  return mesh;
}

export function buildWallMesh(obj) {
  const mesh = createMesh(obj.position, obj.heading, obj.id);
  const w = obj.width ?? 1.9;
  const d = obj.depth ?? 0.72;
  const isCobble = obj.wallStyle === 'cobble';

  if (isCobble) {
    // True 3D Low-Poly Stacked Fieldstone Cobblestone Wall!
    // Recessed mortar spine wrapped in 3 staggered courses of chunky multi-tone 3D cobble stones.
    const rng = createRng(`${obj.id}:cobble`);
    const coreH = 0.88;
    addBox(mesh, -w * 0.5, -d * 0.42, 0, w, d * 0.84, coreH, 'cobble-mortar');
    const cobbleMats = ['cobble-light', 'cobble-warm', 'stone', 'cobble-dark'];
    const courses = [
      { z0: 0.0, h: 0.31, count: Math.max(2, Math.round(w / 0.62)) },
      { z0: 0.30, h: 0.30, count: Math.max(2, Math.round(w / 0.56)) },
      { z0: 0.59, h: 0.32, count: Math.max(2, Math.round(w / 0.52)) },
    ];
    courses.forEach((course, ci) => {
      const step = w / course.count;
      const offset = (ci % 2) * step * 0.24;
      for (let i = 0; i < course.count; i++) {
        const x0 = -w * 0.5 + i * step + (i === 0 ? 0 : offset * 0.18) + rng.range(-0.02, 0.02);
        const bw = Math.min(w * 0.5 - x0, step * rng.range(0.84, 0.96));
        if (bw < 0.22) continue;
        const depthRelief = d * rng.range(0.92, 1.12);
        const yOff = rng.range(-0.035, 0.035);
        const bh = course.h * rng.range(0.90, 1.08);
        const mat = cobbleMats[(i * 3 + ci * 2 + (obj.variant ?? 0)) % cobbleMats.length];
        addBox(mesh, x0, -depthRelief * 0.5 + yOff, course.z0, bw, depthRelief, bh, mat);
      }
    });
    return mesh;
  }

  // Dressed Architectural Hewn Stone Wall: base plinth + smooth stone body + overhanging coping capstone!
  const h = 0.88 + ((obj.variant ?? 0) % 2) * 0.06;
  addBox(mesh, -w * 0.5, -d * 0.54, 0, w, d * 1.08, 0.15, 'cobble-dark');
  addBox(mesh, -w * 0.5, -d * 0.5, 0.14, w, d, h - 0.14, 'stone');
  addBox(mesh, -w * 0.5, -d * 0.57, h - 0.01, w, d * 1.14, 0.13, 'stone-cap');
  return mesh;
}

export function buildTimberFenceMesh(obj) {
  const mesh = createMesh(obj.position, obj.heading, obj.id);
  const w = obj.width ?? 2.05;
  const hw = w * 0.5;
  // End cedar fence posts with crisp beveled post caps
  addBox(mesh, -hw - 0.1, -0.14, 0, 0.22, 0.28, 1.02, 'fence');
  addBox(mesh, -hw - 0.12, -0.16, 1.00, 0.26, 0.32, 0.07, 'beam');
  addBox(mesh, hw - 0.12, -0.14, 0, 0.22, 0.28, 1.02, 'fence');
  addBox(mesh, hw - 0.14, -0.16, 1.00, 0.26, 0.32, 0.07, 'beam');
  // Two horizontal split cedar rails
  addBox(mesh, -hw, -0.07, 0.30, w, 0.14, 0.16, 'fence');
  addBox(mesh, -hw, -0.07, 0.70, w, 0.14, 0.16, 'fence');
  return mesh;
}

function addSwungBox(mesh, pivotX, pivotY, angle, x, y, z, w, d, h, material, details = {}) {
  if (Math.abs(angle) < 1e-4) {
    addBox(mesh, x, y, z, w, d, h, material, details);
    return;
  }
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const rot = (px, py, pz) => {
    const dx = px - pivotX;
    const dy = py - pivotY;
    return [pivotX + dx * ca - dy * sa, pivotY + dx * sa + dy * ca, pz];
  };
  const a = rot(x, y, z);
  const b = rot(x + w, y, z);
  const c = rot(x + w, y + d, z);
  const d0 = rot(x, y + d, z);
  const A = rot(x, y, z + h);
  const B = rot(x + w, y, z + h);
  const C = rot(x + w, y + d, z + h);
  const D = rot(x, y + d, z + h);

  addFace(mesh, [a, b, B, A], material, false, details.back || null);
  addFace(mesh, [b, c, C, B], material, false, details.right || null);
  addFace(mesh, [d0, c, C, D], material, true, details.front || null);
  addFace(mesh, [a, d0, D, A], material, true, details.left || null);
  if (details.top !== false) {
    addFace(mesh, [A, B, C, D], details.top || material, false, details.topDetail || null);
  }
}

export function buildTimberGateMesh(obj, openAmt = 0, swingSign = -1) {
  const mesh = createMesh(obj.position, obj.heading, obj.id);
  const span = obj.width ?? 2.8;
  const half = span * 0.5;
  // Sturdy cedar gateposts (stationary!)
  addBox(mesh, -half - 0.20, -0.22, 0, 0.40, 0.44, 1.28, 'fence');
  addBox(mesh, half - 0.20, -0.22, 0, 0.40, 0.44, 1.28, 'fence');
  // Double-swing blue wooden gate leaves pivoting cleanly on their cedar hinge posts!
  const inner = span - 0.55;
  const leafW = inner * 0.5 - 0.02;
  const hingeL = -inner * 0.5;
  const hingeR = inner * 0.5;
  const swing = Math.max(0, Math.min(1, openAmt)) * 1.26 * (swingSign >= 0 ? 1 : -1);

  // Left swing leaf (hinged at hingeL, rotates by +swing)
  addSwungBox(mesh, hingeL, 0, swing, hingeL, -0.08, 0.26, leafW, 0.16, 0.14, 'gate');
  addSwungBox(mesh, hingeL, 0, swing, hingeL, -0.08, 0.72, leafW, 0.16, 0.14, 'gate');
  addSwungBox(mesh, hingeL, 0, swing, -0.11, -0.09, 0.18, 0.10, 0.18, 0.80, 'gate');
  for (const fx of [-0.36, -0.18]) {
    addSwungBox(mesh, hingeL, 0, swing, inner * fx - 0.07, -0.07, 0.20, 0.14, 0.14, 0.76, 'gate');
  }

  // Right swing leaf (hinged at hingeR, rotates by -swing)
  addSwungBox(mesh, hingeR, 0, -swing, 0.02, -0.08, 0.26, leafW, 0.16, 0.14, 'gate');
  addSwungBox(mesh, hingeR, 0, -swing, 0.02, -0.08, 0.72, leafW, 0.16, 0.14, 'gate');
  addSwungBox(mesh, hingeR, 0, -swing, 0.01, -0.09, 0.18, 0.10, 0.18, 0.80, 'gate');
  for (const fx of [0.18, 0.36]) {
    addSwungBox(mesh, hingeR, 0, -swing, inner * fx - 0.07, -0.07, 0.20, 0.14, 0.14, 0.76, 'gate');
  }
  return mesh;
}

export function buildRaisedBedMesh(obj) {
  const mesh = createMesh(obj.position, obj.heading ?? 0, obj.id);
  const w = obj.width ?? 3.5;
  const d = obj.depth ?? 2.2;
  const h = obj.assetId === 'bed_flowers' ? 0.28 : 0.42;
  const hw = w * 0.5;
  const hd = d * 0.5;
  // Timber planter frame + rich dark tilled soil top
  addBox(mesh, -hw, -hd, 0, w, d, h, 'fence', { top: 'soil' });
  // Corner timber pegs
  for (const cx of [-hw - 0.05, hw - 0.13]) {
    for (const cy of [-hd - 0.05, hd - 0.13]) {
      addBox(mesh, cx, cy, 0, 0.18, 0.18, h + 0.08, 'beam');
    }
  }
  return mesh;
}

export function buildGateMesh(obj, openAmt = 0, swingSign = -1) {
  const mesh = createMesh(obj.position, obj.heading, obj.id);
  const span = obj.width ?? 2.8;
  const half = span * 0.5;
  const isCobble = obj.wallStyle === 'cobble';

  if (isCobble) {
    // Rustic 3D stacked cobblestone gate piers flanking the signature blue door!
    const pierMats = ['cobble-warm', 'cobble-light', 'cobble-dark', 'stone'];
    for (const px of [-half - 0.36, half - 0.36]) {
      addBox(mesh, px + 0.04, -0.38, 0, 0.64, 0.76, 1.24, 'cobble-mortar');
      for (let tier = 0; tier < 4; tier++) {
        const z0 = tier * 0.30;
        const jx = (tier % 2 === 0 ? -0.03 : 0.03);
        addBox(mesh, px + jx, -0.44, z0, 0.40, 0.46, 0.28, pierMats[(tier + 0) % 4]);
        addBox(mesh, px + 0.34 - jx * 0.5, -0.42, z0, 0.38, 0.44, 0.28, pierMats[(tier + 1) % 4]);
        addBox(mesh, px + 0.02, -0.02, z0, 0.38, 0.46, 0.28, pierMats[(tier + 2) % 4]);
        addBox(mesh, px + 0.34, 0.0, z0, 0.38, 0.44, 0.28, pierMats[(tier + 3) % 4]);
      }
      // Flagstone pier capstone
      addBox(mesh, px - 0.05, -0.47, 1.21, 0.82, 0.94, 0.14, 'cobble-warm');
    }
  } else {
    // Two sturdy dressed stone gateposts with overhanging coping caps (stationary!)
    for (const px of [-half - 0.35, half - 0.35]) {
      addBox(mesh, px - 0.03, -0.45, 0, 0.76, 0.90, 0.16, 'cobble-dark');
      addBox(mesh, px, -0.42, 0.15, 0.70, 0.84, 1.12, 'stone');
      addBox(mesh, px - 0.06, -0.48, 1.26, 0.82, 0.96, 0.14, 'stone-cap');
    }
  }

  // Double-swing arched slate-blue wooden picket leaves pivoting cleanly on left & right hinges!
  const count = 7;
  const inner = span - 0.8;
  const hingeL = -inner * 0.5 - 0.08;
  const hingeR = inner * 0.5 + 0.08;
  const swing = Math.max(0, Math.min(1, openAmt)) * 1.26 * (swingSign >= 0 ? 1 : -1);
  const railHalf = inner * 0.5 + 0.06;

  // Left & Right cross rails
  addSwungBox(mesh, hingeL, 0, swing, hingeL, -0.11, 0.28, railHalf, 0.22, 0.12, 'gate');
  addSwungBox(mesh, hingeL, 0, swing, hingeL, -0.11, 0.74, railHalf, 0.22, 0.12, 'gate');
  addSwungBox(mesh, hingeR, 0, -swing, 0.02, -0.11, 0.28, railHalf, 0.22, 0.12, 'gate');
  addSwungBox(mesh, hingeR, 0, -swing, 0.02, -0.11, 0.74, railHalf, 0.22, 0.12, 'gate');

  // Arched pickets split cleanly across left & right swinging doors
  for (let i = 0; i < count; i++) {
    const px = -inner * 0.5 + (inner * i) / (count - 1) - 0.09;
    const archH = 0.86 + 0.24 * Math.sin(((i + 0.5) / count) * Math.PI);
    if (i < 3) {
      addSwungBox(mesh, hingeL, 0, swing, px, -0.08, 0.08, 0.18, 0.16, archH, 'gate');
    } else if (i > 3) {
      addSwungBox(mesh, hingeR, 0, -swing, px, -0.08, 0.08, 0.18, 0.16, archH, 'gate');
    } else {
      // Split center picket neatly into left & right meeting stiles so both leaves swing apart cleanly!
      addSwungBox(mesh, hingeL, 0, swing, -0.10, -0.08, 0.08, 0.09, 0.16, archH, 'gate');
      addSwungBox(mesh, hingeR, 0, -swing, 0.01, -0.08, 0.08, 0.09, 0.16, archH, 'gate');
    }
  }
  return mesh;
}

export function buildWineBarrelMesh(obj) {
  const mesh = createMesh(obj.position, obj.heading ?? 0, obj.id);
  const segs = 8;

  // Helper: faceted 3D octagonal barrel along vertical Z axis (upright fermentation cask)
  const addUprightCask = (cx, cy, z0, h, rEnd, rMid) => {
    const zBands = [
      { z: z0, r: rEnd },
      { z: z0 + h * 0.24, r: rMid * 0.96 },
      { z: z0 + h * 0.50, r: rMid },
      { z: z0 + h * 0.76, r: rMid * 0.96 },
      { z: z0 + h, r: rEnd },
    ];
    for (let bi = 0; bi < zBands.length - 1; bi++) {
      const b0 = zBands[bi];
      const b1 = zBands[bi + 1];
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2 + Math.PI / segs;
        const a1 = ((i + 1) / segs) * Math.PI * 2 + Math.PI / segs;
        const p0 = [cx + Math.cos(a0) * b0.r, cy + Math.sin(a0) * b0.r, b0.z];
        const p1 = [cx + Math.cos(a1) * b0.r, cy + Math.sin(a1) * b0.r, b0.z];
        const p2 = [cx + Math.cos(a1) * b1.r, cy + Math.sin(a1) * b1.r, b1.z];
        const p3 = [cx + Math.cos(a0) * b1.r, cy + Math.sin(a0) * b1.r, b1.z];
        addFace(mesh, [p0, p1, p2, p3], 'barrel-oak');
      }
    }
    // Forged-iron barrel hoops at lower & upper stave bands
    for (const hz of [z0 + h * 0.22, z0 + h * 0.76]) {
      const hr = rMid * 1.015;
      const hh = 0.085;
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2 + Math.PI / segs;
        const a1 = ((i + 1) / segs) * Math.PI * 2 + Math.PI / segs;
        addFace(
          mesh,
          [
            [cx + Math.cos(a0) * hr, cy + Math.sin(a0) * hr, hz - hh * 0.5],
            [cx + Math.cos(a1) * hr, cy + Math.sin(a1) * hr, hz - hh * 0.5],
            [cx + Math.cos(a1) * hr, cy + Math.sin(a1) * hr, hz + hh * 0.5],
            [cx + Math.cos(a0) * hr, cy + Math.sin(a0) * hr, hz + hh * 0.5],
          ],
          'iron-hoop'
        );
      }
    }
    // Recessed oak rim + deep-ruby fermenting wine pool inside!
    const topPts = [];
    const winePts = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2 + Math.PI / segs;
      topPts.push([cx + Math.cos(a) * rEnd, cy + Math.sin(a) * rEnd, z0 + h]);
      winePts.push([cx + Math.cos(a) * (rEnd * 0.76), cy + Math.sin(a) * (rEnd * 0.76), z0 + h + 0.025]);
    }
    addFace(mesh, topPts, 'beam');
    addFace(mesh, winePts, 'wine-ruby');
  };

  // Helper: horizontal aging wine cask resting on a sturdy timber cradle (facing +Y spigot!)
  // Staves are double-sided so the barrel stays a closed cask from the high camera
  // (single-sided cylinders cull into a floating arch).
  const addHorizontalCask = (cx, cy, len, rEnd, rMid) => {
    const cradleH = 0.16;
    addBox(mesh, cx - rMid * 0.92, cy - len * 0.36, 0, rMid * 1.84, 0.14, cradleH, 'beam');
    addBox(mesh, cx - rMid * 0.92, cy + len * 0.22, 0, rMid * 1.84, 0.14, cradleH, 'beam');
    const cz = cradleH + rEnd * 0.62;
    const yBands = [
      { y: cy - len * 0.5, r: rEnd },
      { y: cy - len * 0.22, r: rMid * 0.96 },
      { y: cy, r: rMid },
      { y: cy + len * 0.22, r: rMid * 0.96 },
      { y: cy + len * 0.5, r: rEnd },
    ];
    const addShell = (poly, material) => {
      addFace(mesh, poly, material);
      addFace(mesh, poly.slice().reverse(), material);
    };
    for (let bi = 0; bi < yBands.length - 1; bi++) {
      const b0 = yBands[bi];
      const b1 = yBands[bi + 1];
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2 + Math.PI / segs;
        const a1 = ((i + 1) / segs) * Math.PI * 2 + Math.PI / segs;
        const p0 = [cx + Math.cos(a0) * b0.r, b0.y, cz + Math.sin(a0) * b0.r];
        const p1 = [cx + Math.cos(a1) * b0.r, b0.y, cz + Math.sin(a1) * b0.r];
        const p2 = [cx + Math.cos(a1) * b1.r, b1.y, cz + Math.sin(a1) * b1.r];
        const p3 = [cx + Math.cos(a0) * b1.r, b1.y, cz + Math.sin(a0) * b1.r];
        addShell([p0, p1, p2, p3], 'barrel-oak');
      }
    }
    for (const hy of [cy - len * 0.28, cy + len * 0.28]) {
      const hr = rMid * 1.02;
      const hw = 0.07;
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2 + Math.PI / segs;
        const a1 = ((i + 1) / segs) * Math.PI * 2 + Math.PI / segs;
        addShell(
          [
            [cx + Math.cos(a0) * hr, hy - hw * 0.5, cz + Math.sin(a0) * hr],
            [cx + Math.cos(a1) * hr, hy - hw * 0.5, cz + Math.sin(a1) * hr],
            [cx + Math.cos(a1) * hr, hy + hw * 0.5, cz + Math.sin(a1) * hr],
            [cx + Math.cos(a0) * hr, hy + hw * 0.5, cz + Math.sin(a0) * hr],
          ],
          'iron-hoop'
        );
      }
    }
    const frontHead = [];
    const backHead = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2 + Math.PI / segs;
      frontHead.push([cx + Math.cos(a) * rEnd, cy + len * 0.5, cz + Math.sin(a) * rEnd]);
      backHead.unshift([cx + Math.cos(a) * rEnd, cy - len * 0.5, cz + Math.sin(a) * rEnd]);
    }
    addShell(frontHead, 'beam');
    addShell(backHead, 'beam');
    // Brass spigot on the near head + small bung on the top stave
    addBox(mesh, cx - 0.05, cy + len * 0.5, cz - 0.12, 0.10, 0.16, 0.10, 'lantern-glass');
    addBox(mesh, cx - 0.05, cy - 0.05, cz + rMid * 0.72, 0.10, 0.10, 0.06, 'wine-ruby');
  };

  // Left: Upright open fermentation oak barrel with purple grape bunches beside it!
  addUprightCask(-0.54, -0.02, 0, 1.02, 0.36, 0.44);
  // Right: Cradled horizontal aging oak wine cask with brass tap!
  addHorizontalCask(0.46, 0.02, 0.98, 0.34, 0.42);
  // Standing estate wine bottle tucked beside the cradle!
  addBox(mesh, 0.96, 0.18, 0, 0.14, 0.14, 0.34, 'wine-ruby');
  addBox(mesh, 0.99, 0.21, 0.34, 0.08, 0.08, 0.14, 'wine-ruby');
  addBox(mesh, 0.99, 0.21, 0.47, 0.08, 0.08, 0.06, 'lantern-glass');

  // Plump fresh harvest grapes perched right on the fermentation cask rim!
  mesh.cargoItems.push(
    { kind: 'grape_bunch', pt: mesh.put(-0.62, 0.12, 1.08), r: 0.14, variant: 0 },
    { kind: 'grape_bunch', pt: mesh.put(-0.42, -0.10, 1.07), r: 0.13, variant: 1 }
  );
  return mesh;
}

export function buildCrateMesh(obj) {
  const mesh = createMesh(obj.position, obj.heading, obj.id);
  const kind = obj.crateKind || 'apples';
  mesh.crateKind = kind;

  // Open-top handcrafted slatted cedar harvest crate (1.12 × 0.82 × 0.50m)
  // Camera-near slats & posts are tagged `canopy-post-front` so nested cargo draws cleanly INSIDE the crate!
  const originDepth = dot3(mesh.put(0, 0, 0.25), TOWARD_CAMERA);
  const FRONT_DET = {
    back: 'canopy-post-front',
    right: 'canopy-post-front',
    front: 'canopy-post-front',
    left: 'canopy-post-front',
    topDetail: 'canopy-post-front',
  };
  const detFor = (cx, cy) => (dot3(mesh.put(cx, cy, 0.25), TOWARD_CAMERA) > originDepth ? FRONT_DET : {});

  // Recessed slatted plank floor + warm dark interior bed so goods sit inside an open box
  addBox(mesh, -0.50, -0.35, 0.05, 1.00, 0.70, 0.11, 'timber', { top: 'soil' });

  // Four sturdy cedar corner posts with subtle ground feet
  const posts = [
    [-0.56, -0.41],
    [0.46, -0.41],
    [-0.56, 0.31],
    [0.46, 0.31],
  ];
  for (const [px, py] of posts) {
    addBox(mesh, px, py, 0, 0.10, 0.10, 0.50, 'beam', detFor(px + 0.05, py + 0.05));
  }

  // Two horizontal slatted side rails + crisp top lip rim on all 4 sides (visible gap between slats!)
  const slatZ = [
    [0.12, 0.13, 'fence'],
    [0.30, 0.13, 'fence'],
    [0.45, 0.05, 'beam'],
  ];
  for (const [z0, zh, mat] of slatZ) {
    // Back (-Y) & Front (+Y) long slats
    addBox(mesh, -0.52, -0.40, z0, 1.04, 0.07, zh, mat, detFor(0, -0.37));
    addBox(mesh, -0.52, 0.33, z0, 1.04, 0.07, zh, mat, detFor(0, 0.37));
    // Left (-X) & Right (+X) end slats
    addBox(mesh, -0.55, -0.34, z0, 0.07, 0.68, zh, mat, detFor(-0.52, 0));
    addBox(mesh, 0.48, -0.34, z0, 0.07, 0.68, zh, mat, detFor(0.52, 0));
  }

  // Crisp, recognizable harvest cargo nested snugly INSIDE the open slatted crate!
  const rng = createRng(`${obj.id}:${kind}`);
  if (kind === 'milk') {
    // Three gleaming tin dairy milk churns + stacked golden farmstead cheese wheel!
    mesh.cargoItems.push({ kind: 'milk_churn', pt: mesh.put(-0.27, -0.10, 0.42), r: 0.185 });
    mesh.cargoItems.push({ kind: 'milk_churn', pt: mesh.put(-0.22, 0.14, 0.42), r: 0.18 });
    mesh.cargoItems.push({ kind: 'milk_churn', pt: mesh.put(0.05, -0.09, 0.42), r: 0.185 });
    mesh.cargoItems.push({ kind: 'cheese_wheel', pt: mesh.put(0.24, 0.11, 0.36), r: 0.22 });
  } else if (kind === 'pumpkins') {
    mesh.cargoItems.push({ kind: 'pumpkin', pt: mesh.put(-0.24, -0.05, 0.44), r: 0.21, variant: 0 });
    mesh.cargoItems.push({ kind: 'pumpkin', pt: mesh.put(0.18, 0.08, 0.45), r: 0.22, variant: 1 });
    mesh.cargoItems.push({ kind: 'pumpkin', pt: mesh.put(0.02, -0.14, 0.42), r: 0.18, variant: 2 });
  } else if (kind === 'flowers') {
    const fPts = [
      [-0.28, -0.10, 0.46, 0],
      [0.0, -0.12, 0.49, 1],
      [0.26, -0.08, 0.46, 2],
      [-0.20, 0.12, 0.48, 3],
      [0.12, 0.12, 0.50, 0],
      [0.30, 0.10, 0.45, 1],
    ];
    for (const [fx, fy, fz, fv] of fPts) {
      mesh.cargoItems.push({ kind: 'flower_bunch', pt: mesh.put(fx, fy, fz), r: 0.17, variant: fv });
    }
  } else if (kind === 'mushrooms') {
    const mPts = [
      [-0.26, -0.08, 0.44, 0],
      [0.0, -0.12, 0.46, 1],
      [0.24, -0.06, 0.44, 2],
      [-0.14, 0.12, 0.45, 1],
      [0.14, 0.12, 0.46, 0],
    ];
    for (const [mx, my, mz, mv] of mPts) {
      mesh.cargoItems.push({ kind: 'mushroom', pt: mesh.put(mx, my, mz), r: 0.165, variant: mv });
    }
  } else if (kind === 'grapes') {
    const gPts = [
      [-0.26, -0.10, 0.44, 0],
      [0.02, -0.10, 0.46, 1],
      [0.26, -0.06, 0.44, 0],
      [-0.16, 0.11, 0.46, 1],
      [0.14, 0.12, 0.45, 0],
    ];
    for (const [gx, gy, gz, gv] of gPts) {
      mesh.cargoItems.push({ kind: 'grape_bunch', pt: mesh.put(gx, gy, gz), r: 0.16, variant: gv });
    }
  } else if (kind === 'produce') {
    const pPts = [
      [-0.25, -0.08, 0.44, 0],
      [0.04, -0.10, 0.45, 1],
      [0.26, -0.05, 0.44, 2],
      [-0.12, 0.12, 0.45, 1],
      [0.16, 0.11, 0.44, 0],
    ];
    for (const [px, py, pz, pv] of pPts) {
      mesh.cargoItems.push({ kind: 'produce', pt: mesh.put(px, py, pz), r: 0.17, variant: pv });
    }
  } else {
    // Orchard apples heaped inside the slatted cedar crate!
    for (let i = 0; i < 7; i++) {
      mesh.cargoItems.push({
        kind: 'apple',
        pt: mesh.put(rng.range(-0.34, 0.34), rng.range(-0.20, 0.20), rng.range(0.42, 0.50)),
        r: 0.145,
        variant: i % 3,
      });
    }
  }
  return mesh;
}

export function buildBridgeMesh(obj, part = 'all') {
  const mesh = createMesh(obj.position, obj.heading, obj.id);
  const span = obj.span ?? 7.5;
  const width = obj.depth ?? 2.55;
  const halfW = width * 0.5;
  const steps = 10;

  const pNeg = mesh.put(span * 0.5, -halfW, 0.5);
  const pPos = mesh.put(span * 0.5, halfW, 0.5);
  const frontSide = dot3(pPos, TOWARD_CAMERA) >= dot3(pNeg, TOWARD_CAMERA) ? 1 : -1;
  const includeBase = part === 'all' || part === 'base';
  const includeSide = (side) =>
    part === 'all' || (part === 'front' ? side === frontSide : side !== frontSide);

  const deckZ = (t) => 0.18 + 1.05 * Math.sin(t * Math.PI);
  const archZ = (t) => Math.max(0, 0.85 * Math.sin(Math.max(0, Math.min(1, (t - 0.12) / 0.76)) * Math.PI));

  for (let i = 0; i < steps; i++) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    const u0 = t0 * span;
    const u1 = t1 * span;
    const d0 = deckZ(t0);
    const d1 = deckZ(t1);
    const a0 = archZ(t0);
    const a1 = archZ(t1);
    const p0 = d0 + 0.58;
    const p1 = d1 + 0.58;

    // Deck top paving
    if (includeBase) {
      addFace(
        mesh,
        [
          [u0, -halfW + 0.26, d0],
          [u1, -halfW + 0.26, d1],
          [u1, halfW - 0.26, d1],
          [u0, halfW - 0.26, d0],
        ],
        'stone',
        false
      );
    }

    // Both arched stone parapets & side spandrels
    for (const side of [-1, 1]) {
      if (!includeSide(side)) continue;
      const outer = side * halfW;
      const inner = outer - side * 0.28;
      // Outer arch face
      addFace(
        mesh,
        [
          [u0, outer, a0],
          [u1, outer, a1],
          [u1, outer, p1],
          [u0, outer, p0],
        ],
        'stone',
        side > 0
      );
      // Inner parapet wall
      addFace(
        mesh,
        [
          [u0, inner, d0],
          [u1, inner, d1],
          [u1, inner, p1],
          [u0, inner, p0],
        ],
        'stone',
        side < 0
      );
      // Parapet coping top
      const yLo = Math.min(outer, inner);
      const yHi = Math.max(outer, inner);
      addFace(
        mesh,
        [
          [u0, yLo, p0],
          [u1, yLo, p1],
          [u1, yHi, p1],
          [u0, yHi, p0],
        ],
        'stone',
        false
      );
    }
  }

  // Four dressed stone corner end-posts with overhanging flat capstone coping
  for (const ux of [0, span - 0.44]) {
    for (const side of [-1, 1]) {
      if (!includeSide(side)) continue;
      const py = side * halfW - (side > 0 ? 0.36 : 0);
      addBox(mesh, ux, py, 0, 0.44, 0.36, 1.02, 'stone');
      addBox(mesh, ux - 0.05, py - 0.05, 1.02, 0.54, 0.46, 0.14, 'stone');
    }
  }

  // Handcrafted wrought-iron post lantern with glowing glass lantern box & peaked cap (sits on side = -1)
  if (includeSide(-1)) {
    const lx = span - 0.24;
    const ly = -halfW - 0.15;
    addBox(mesh, lx - 0.11, ly - 0.11, 0, 0.22, 0.22, 0.22, 'stone');
    addBox(mesh, lx - 0.06, ly - 0.06, 0.22, 0.12, 0.12, 1.56, 'beam');
    addBox(mesh, lx - 0.14, ly - 0.14, 1.76, 0.28, 0.28, 0.08, 'beam');
    addBox(mesh, lx - 0.14, ly - 0.14, 1.84, 0.28, 0.28, 0.32, 'lantern-glass');
    addBox(mesh, lx - 0.21, ly - 0.21, 2.16, 0.42, 0.42, 0.14, 'roof');
    mesh.lights.push(mesh.put(lx, ly, 2.02));
  }

  return mesh;
}

export function buildTimberBridgeMesh(obj, part = 'all') {
  const mesh = createMesh(obj.position, obj.heading, obj.id, { roofStyle: obj.roofStyle || 'slate' });
  const span = obj.span ?? 7.5;
  const width = obj.depth ?? 2.45;
  const halfW = width * 0.5;
  const steps = 10;
  const deckZ = (t) => 0.22 + 0.92 * Math.sin(t * Math.PI);

  const pNeg = mesh.put(span * 0.5, -halfW, 0.5);
  const pPos = mesh.put(span * 0.5, halfW, 0.5);
  const frontSide = dot3(pPos, TOWARD_CAMERA) >= dot3(pNeg, TOWARD_CAMERA) ? 1 : -1;
  const includeBase = part === 'all' || part === 'base';
  const includeSide = (side) =>
    part === 'all' || (part === 'front' ? side === frontSide : side !== frontSide);

  // Stone bank abutments at both ends
  if (includeBase) {
    addBox(mesh, -0.15, -halfW - 0.12, 0, 0.65, width + 0.24, 0.42, 'stone');
    addBox(mesh, span - 0.50, -halfW - 0.12, 0, 0.65, width + 0.24, 0.42, 'stone');
  }

  for (let i = 0; i < steps; i++) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    const u0 = t0 * span;
    const u1 = t1 * span;
    const d0 = deckZ(t0);
    const d1 = deckZ(t1);
    const r0 = d0 + 0.92;
    const r1 = d1 + 0.92;

    // Arched transverse plank deck top
    if (includeBase) {
      addFace(
        mesh,
        [
          [u0, -halfW + 0.12, d0],
          [u1, -halfW + 0.12, d1],
          [u1, halfW - 0.12, d1],
          [u0, halfW - 0.12, d0],
        ],
        'fence',
        false,
        'deck-plank'
      );
    }

    for (const side of [-1, 1]) {
      if (!includeSide(side)) continue;
      const yOut = side * halfW;
      const yIn = side * (halfW - 0.11);
      // Helper to build a true 3D cedar rail beam (outer, inner & top faces so BOTH front & back railings render cleanly!)
      const addRailBar = (z0Lo, z1Lo, z0Hi, z1Hi, mat) => {
        // Outer face
        addFace(
          mesh,
          [
            [u0, yOut, z0Lo],
            [u1, yOut, z1Lo],
            [u1, yOut, z1Hi],
            [u0, yOut, z0Hi],
          ],
          mat,
          side > 0
        );
        // Inner face (facing toward deck — visible on the back railing!)
        addFace(
          mesh,
          [
            [u0, yIn, z0Lo],
            [u1, yIn, z1Lo],
            [u1, yIn, z1Hi],
            [u0, yIn, z0Hi],
          ],
          mat,
          side < 0
        );
        // Top cap face
        addFace(
          mesh,
          [
            [u0, Math.min(yIn, yOut), z0Hi],
            [u1, Math.min(yIn, yOut), z1Hi],
            [u1, Math.max(yIn, yOut), z1Hi],
            [u0, Math.max(yIn, yOut), z0Hi],
          ],
          mat,
          false
        );
      };

      // Side curved beam skirt
      addFace(
        mesh,
        [
          [u0, yOut, Math.max(0, d0 - 0.30)],
          [u1, yOut, Math.max(0, d1 - 0.30)],
          [u1, yOut, d1 + 0.08],
          [u0, yOut, d0 + 0.08],
        ],
        'beam',
        side > 0
      );
      // Top 3D cedar handrail
      addRailBar(r0 - 0.10, r1 - 0.10, r0 + 0.06, r1 + 0.06, 'fence');
      // Mid 3D safety rail
      const m0 = d0 + 0.46;
      const m1 = d1 + 0.46;
      addRailBar(m0 - 0.06, m1 - 0.06, m0 + 0.06, m1 + 0.06, 'fence');
    }
  }

  // Timber handrail posts with carved cap finials along both sides
  for (let i = 0; i <= 4; i++) {
    const t = i / 4;
    const ux = t * (span - 0.22);
    const dz = deckZ(t);
    for (const side of [-1, 1]) {
      if (!includeSide(side)) continue;
      const py = side * (halfW - 0.08) - 0.11;
      addBox(mesh, ux, py, dz - 0.12, 0.22, 0.22, 1.12, 'beam');
      addBox(mesh, ux - 0.03, py - 0.03, dz + 1.00, 0.28, 0.28, 0.10, 'fence');
    }
  }

  // Handcrafted glowing post lantern at far end (sits on side = -1)
  if (includeSide(-1)) {
    const lx = span - 0.22;
    const ly = -halfW - 0.16;
    addBox(mesh, lx - 0.10, ly - 0.10, 0, 0.20, 0.20, 0.22, 'stone');
    addBox(mesh, lx - 0.06, ly - 0.06, 0.22, 0.12, 0.12, 1.56, 'beam');
    addBox(mesh, lx - 0.14, ly - 0.14, 1.78, 0.28, 0.28, 0.32, 'lantern-glass');
    addBox(mesh, lx - 0.21, ly - 0.21, 2.10, 0.42, 0.42, 0.14, 'roof');
    mesh.lights.push(mesh.put(lx, ly, 1.98));
  }

  return mesh;
}

export function buildWellMesh(obj) {
  const roofStyle = obj.roofStyle || ['slate', 'terracotta', 'moss'][(obj.variant ?? 0) % 3] || 'slate';
  const mesh = createMesh(obj.position, obj.heading ?? 0, obj.id, { roofStyle });
  // Dry-stone well curb + overhanging dressed stone coping rim + shimmering inner well water
  addBox(mesh, -0.78, -0.78, 0, 1.56, 1.56, 0.88, 'stone', { top: 'stone' });
  addBox(mesh, -0.84, -0.84, 0.86, 1.68, 1.68, 0.14, 'stone', { top: 'stone' });
  addFace(
    mesh,
    [
      [-0.56, -0.56, 1.02],
      [0.56, -0.56, 1.02],
      [0.56, 0.56, 1.02],
      [-0.56, 0.56, 1.02],
    ],
    'water-well',
    false
  );
  // Twin cedar posts + rope-wound crank roller + wrought-iron side crank handle
  addBox(mesh, -0.86, -0.10, 0.94, 0.18, 0.20, 1.36, 'beam');
  addBox(mesh, 0.68, -0.10, 0.94, 0.18, 0.20, 1.36, 'beam');
  addBox(mesh, -0.76, -0.09, 1.52, 1.52, 0.18, 0.18, 'fence', {
    front: 'well-roller',
    back: 'well-roller',
    topDetail: 'well-roller',
  });
  // L-shaped iron hand crank on right post (+X)
  addBox(mesh, 0.84, -0.04, 1.57, 0.22, 0.08, 0.08, 'beam');
  addBox(mesh, 0.98, -0.04, 1.34, 0.08, 0.08, 0.28, 'beam');
  addBox(mesh, 1.02, -0.04, 1.34, 0.16, 0.08, 0.08, 'fence');
  // Rope line dropping down to an iron-banded cedar water bucket
  addBox(mesh, -0.03, -0.03, 1.36, 0.06, 0.06, 0.22, 'flour-sack');
  addBox(mesh, -0.19, -0.19, 1.06, 0.38, 0.38, 0.36, 'fence', {
    front: 'well-bucket',
    back: 'well-bucket',
    left: 'well-bucket',
    right: 'well-bucket',
    topDetail: 'well-bucket',
  });

  // Mini pitched shingle canopy roof with ridge beam
  const eave = 2.15;
  const peak = 2.96;
  addFace(
    mesh,
    [
      [-1.14, -0.98, eave],
      [1.14, -0.98, eave],
      [1.14, 0, peak],
      [-1.14, 0, peak],
    ],
    'roof',
    false
  );
  addFace(
    mesh,
    [
      [1.14, 0.98, eave],
      [-1.14, 0.98, eave],
      [-1.14, 0, peak],
      [1.14, 0, peak],
    ],
    'roof',
    false
  );
  addBox(mesh, -1.12, -0.08, peak - 0.04, 2.24, 0.16, 0.15, 'beam');
  return mesh;
}

export function buildCartMesh(obj) {
  const mesh = createMesh(obj.position, obj.heading ?? 0, obj.id);
  const cartKinds = ['apples', 'pumpkins', 'flowers', 'hay_milk', 'mushrooms'];
  const kind = obj.crateKind && cartKinds.includes(obj.crateKind)
    ? obj.crateKind
    : cartKinds[(obj.variant ?? 0) % cartKinds.length];
  mesh.crateKind = kind;

  // Recessed timber wagon bed + 4 sturdy side walls so cargo sits snugly inside!
  addBox(mesh, -0.92, -0.54, 0.42, 1.84, 1.08, 0.30, 'fence', { top: 'timber' });
  addBox(mesh, -0.96, -0.58, 0.68, 1.92, 0.10, 0.36, 'fence'); // back rail (-Y)
  addBox(mesh, -0.96, 0.48, 0.68, 1.92, 0.10, 0.36, 'fence');  // front rail (+Y)
  addBox(mesh, -0.96, -0.54, 0.68, 0.10, 1.08, 0.36, 'fence'); // left end (-X)
  addBox(mesh, 0.86, -0.54, 0.68, 0.10, 1.08, 0.36, 'fence');  // right end (+X)
  // Top cedar cap rails
  addBox(mesh, -1.0, -0.60, 1.02, 2.0, 0.12, 0.08, 'beam');
  addBox(mesh, -1.0, 0.48, 1.02, 2.0, 0.12, 0.08, 'beam');
  // Twin pull handles extending forward (+X) + support rest legs
  addBox(mesh, 0.92, -0.44, 0.44, 0.85, 0.10, 0.10, 'beam');
  addBox(mesh, 0.92, 0.34, 0.44, 0.85, 0.10, 0.10, 'beam');
  addBox(mesh, 0.76, -0.44, 0, 0.10, 0.10, 0.44, 'beam');
  addBox(mesh, 0.76, 0.34, 0, 0.10, 0.10, 0.44, 'beam');

  // True 3D wooden spoke wheel descriptors on both sides (depth-sorted cleanly relative to cart body!)
  mesh.wheels.push({
    pt: mesh.put(-0.14, -0.60, 0.44),
    origin: obj.position,
    heading: obj.heading ?? 0,
    u: -0.14,
    v: -0.60,
    z: 0.44,
    radius: 0.44,
    thickness: 0.13,
    side: -1,
  });
  mesh.wheels.push({
    pt: mesh.put(-0.14, 0.60, 0.44),
    origin: obj.position,
    heading: obj.heading ?? 0,
    u: -0.14,
    v: 0.60,
    z: 0.44,
    radius: 0.44,
    thickness: 0.13,
    side: 1,
  });

  // Rich variant-specific cargo nested snugly inside the wagon bed!
  const rng = createRng(`${obj.id}:${kind}`);
  if (kind === 'hay_milk') {
    // Tied golden straw bale + twin gleaming tin milk churns!
    addBox(mesh, -0.78, -0.42, 0.72, 0.92, 0.84, 0.56, 'hay');
    mesh.cargoItems.push({ kind: 'milk_churn', pt: mesh.put(0.42, -0.20, 0.74), r: 0.20 });
    mesh.cargoItems.push({ kind: 'milk_churn', pt: mesh.put(0.46, 0.22, 0.74), r: 0.20 });
  } else if (kind === 'pumpkins') {
    const spots = [
      [-0.50, -0.18, 0.94, 0.26, 0],
      [0.02, 0.16, 0.96, 0.28, 1],
      [0.48, -0.14, 0.92, 0.24, 0],
      [-0.22, 0.22, 0.90, 0.22, 2],
      [0.24, -0.22, 0.88, 0.21, 1],
    ];
    for (const [ux, vy, uz, r, v] of spots) {
      mesh.cargoItems.push({ kind: 'pumpkin', pt: mesh.put(ux, vy, uz), r, variant: v });
    }
  } else if (kind === 'flowers') {
    for (let i = 0; i < 14; i++) {
      mesh.cargoItems.push({
        kind: 'flower_bunch',
        pt: mesh.put(rng.range(-0.68, 0.68), rng.range(-0.34, 0.34), rng.range(0.86, 1.12)),
        r: rng.range(0.15, 0.21),
        variant: i % 4,
      });
    }
  } else if (kind === 'mushrooms') {
    for (let i = 0; i < 10; i++) {
      mesh.cargoItems.push({
        kind: 'mushroom',
        pt: mesh.put(rng.range(-0.66, 0.66), rng.range(-0.34, 0.34), rng.range(0.84, 1.04)),
        r: rng.range(0.14, 0.19),
        variant: i % 3,
      });
    }
  } else {
    // Classic overflowing crisp red & golden orchard apples snugly piled in the center!
    for (let i = 0; i < 14; i++) {
      const layer = i < 9 ? 0 : 1;
      const spreadX = layer === 0 ? 0.66 : 0.42;
      const spreadY = layer === 0 ? 0.33 : 0.22;
      mesh.cargoItems.push({
        kind: 'apple',
        pt: mesh.put(
          rng.range(-spreadX, spreadX),
          rng.range(-spreadY, spreadY),
          layer === 0 ? rng.range(0.84, 0.96) : rng.range(1.00, 1.12)
        ),
        r: 0.14,
        variant: i % 3,
      });
    }
  }
  return mesh;
}

export function buildDockMesh(obj, part = 'all') {
  const mesh = createMesh(obj.position, obj.heading ?? 0, obj.id);
  // Standalone cozy low-poly cedar park bench sitting directly on the ground (facing +Y toward the creek!)
  // Compare backrest vs seat at the SAME ground z = 0 so backrest height never skews XY camera depth!
  const pBack = mesh.put(0, -0.28, 0);
  const pSeat = mesh.put(0, 0.28, 0);
  const backIsFront = dot3(pBack, TOWARD_CAMERA) > dot3(pSeat, TOWARD_CAMERA) + 0.04;
  const includeBase = part === 'all' || part === 'base';
  const includeBackrest =
    part === 'all' || (part === 'front' ? backIsFront : !backIsFront);

  if (includeBase) {
    // Sturdy cedar legs & side frames grounded cleanly at z = 0 (roomy 2.12m 2-seater park bench!)
    addBox(mesh, -0.96, -0.26, 0.0, 0.14, 0.56, 0.42, 'beam');
    addBox(mesh, 0.82, -0.26, 0.0, 0.14, 0.56, 0.42, 'beam');
    // Beveled cedar seat plank
    addBox(mesh, -1.06, -0.24, 0.38, 2.12, 0.56, 0.12, 'fence');
    // Cozy low cedar armrests on left & right ends
    addBox(mesh, -1.06, -0.24, 0.50, 0.14, 0.54, 0.14, 'beam');
    addBox(mesh, 0.92, -0.24, 0.50, 0.14, 0.54, 0.14, 'beam');
  }
  if (includeBackrest) {
    // Solid cedar backrest slats + rear backrest posts
    addBox(mesh, -0.96, -0.32, 0.42, 0.14, 0.12, 0.56, 'beam');
    addBox(mesh, 0.82, -0.32, 0.42, 0.14, 0.12, 0.56, 'beam');
    addBox(mesh, -1.06, -0.34, 0.52, 2.12, 0.12, 0.46, 'fence');
  }
  return mesh;
}

export function buildFarmstandMesh(obj) {
  const awningPalette = ['red', 'honey', 'sage', 'slate'];
  const standKinds = ['apples', 'honey_flowers', 'pumpkins', 'dairy_mushrooms'];
  const vIdx = (obj.variant ?? 0) % 4;
  // Match awning & stock colorway cleanly to parcel crateKind when placed on a farm!
  const kindIdx =
    obj.variant != null
      ? vIdx
      : obj.crateKind === 'flowers' || obj.crateKind === 'honey'
      ? 1
      : obj.crateKind === 'pumpkins' || obj.crateKind === 'produce'
      ? 2
      : obj.crateKind === 'milk' || obj.crateKind === 'mushrooms'
      ? 3
      : 0;
  const awningStyle = awningPalette[kindIdx];
  const standKind = standKinds[kindIdx];
  const mesh = createMesh(obj.position, obj.heading ?? 0, obj.id, { awningStyle });
  mesh.crateKind = standKind;

  // Timber market counter with hand-painted chalkboard sign + front cedar overhang shelf
  addBox(mesh, -1.35, -0.55, 0, 2.70, 1.15, 0.96, 'timber', {
    front: 'farmstand-counter',
    back: 'timber-plain',
    left: 'timber-plain',
    right: 'timber-plain',
  });
  addBox(mesh, -1.48, -0.62, 0.94, 2.96, 1.32, 0.12, 'fence');

  // 4 corner canopy posts sized cleanly to the sloping awning underside
  // Awning slopes from y=-0.78 (z=2.92) to y=+0.96 (z=2.42)
  // Determine which long side of the farmstand (py = -0.52 vs py = +0.46) is closer to the camera
  // so BOTH camera-near front posts draw cleanly IN FRONT of stocked counter products!
  const negSideDepth = dot3(mesh.put(0, -0.52, 0), TOWARD_CAMERA);
  const posSideDepth = dot3(mesh.put(0, 0.46, 0), TOWARD_CAMERA);
  const nearPostPy = negSideDepth >= posSideDepth ? -0.52 : 0.46;
  const frontPostDetails = {
    front: 'canopy-post-front',
    back: 'canopy-post-front',
    left: 'canopy-post-front',
    right: 'canopy-post-front',
    top: 'canopy-post-front',
  };
  for (const px of [-1.32, 1.16]) {
    for (const [py, ph] of [
      [-0.52, 1.82],
      [0.46, 1.48],
    ]) {
      const isNearPost = py === nearPostPy;
      addBox(mesh, px, py, 0.96, 0.16, 0.16, ph, 'beam', isNearPost ? frontPostDetails : {});
    }
  }
  // Cozy warm hanging market lantern tucked beneath the front-right canopy corner
  const lanternNear = nearPostPy === 0.46;
  addBox(mesh, 1.12, 0.62, 2.16, 0.22, 0.22, 0.26, 'lantern-glass', lanternNear ? frontPostDetails : {});
  mesh.lights.push(mesh.put(1.23, 0.73, 2.28));

  // Twin recessed wooden display trays shifted toward the bright sunlit counter front
  for (const bx of [-0.62, 0.62]) {
    addBox(mesh, bx - 0.46, -0.14, 1.06, 0.92, 0.66, 0.22, 'fence');
  }

  // Variant-specific stocked goods tucked neatly inside the trays (drawn BEFORE the striped awning!)
  const rng = createRng(`${obj.id}:${standKind}`);
  if (standKind === 'honey_flowers') {
    // Left tray: golden honey jars; Right tray: fresh cut meadow bouquets!
    for (const dx of [-0.26, 0, 0.26]) {
      mesh.cargoItems.push({ kind: 'honey_jar', pt: mesh.put(-0.62 + dx, 0.18, 1.32), r: 0.16 });
    }
    for (let i = 0; i < 7; i++) {
      mesh.cargoItems.push({
        kind: 'flower_bunch',
        pt: mesh.put(0.62 + rng.range(-0.30, 0.30), rng.range(0.02, 0.36), 1.38),
        r: 0.16,
        variant: i % 4,
      });
    }
  } else if (standKind === 'pumpkins') {
    // Left tray: heirloom pumpkins; Right tray: honey jars + berry baskets!
    for (const [dx, dy, v] of [[-0.22, 0.14, 0], [0.20, 0.24, 1], [-0.02, 0.04, 2]]) {
      mesh.cargoItems.push({ kind: 'pumpkin', pt: mesh.put(-0.62 + dx, dy, 1.36), r: 0.22, variant: v });
    }
    if (obj.withHoney) {
      for (const dx of [-0.24, 0.02, 0.26]) {
        mesh.cargoItems.push({ kind: 'honey_jar', pt: mesh.put(0.62 + dx, 0.18, 1.32), r: 0.155 });
      }
    } else {
      for (let i = 0; i < 8; i++) {
        mesh.cargoItems.push({
          kind: 'berry',
          pt: mesh.put(0.62 + rng.range(-0.30, 0.30), rng.range(0.02, 0.34), 1.34),
          r: 0.12,
        });
      }
    }
  } else if (standKind === 'dairy_mushrooms') {
    // Left tray: gleaming milk churns or mushrooms; Right tray: honey jars + woodland mushrooms!
    for (const dx of [-0.22, 0.20]) {
      mesh.cargoItems.push({ kind: 'milk_churn', pt: mesh.put(-0.62 + dx, 0.18, 1.32), r: 0.19 });
    }
    if (obj.withHoney) {
      for (const dx of [-0.22, 0.04]) {
        mesh.cargoItems.push({ kind: 'honey_jar', pt: mesh.put(0.62 + dx, 0.18, 1.32), r: 0.155 });
      }
      for (let i = 0; i < 3; i++) {
        mesh.cargoItems.push({
          kind: 'mushroom',
          pt: mesh.put(0.62 + 0.24 + rng.range(-0.1, 0.1), rng.range(0.05, 0.32), 1.34),
          r: 0.14,
          variant: i % 3,
        });
      }
    } else {
      for (let i = 0; i < 6; i++) {
        mesh.cargoItems.push({
          kind: 'mushroom',
          pt: mesh.put(0.62 + rng.range(-0.28, 0.28), rng.range(0.04, 0.34), 1.34),
          r: 0.15,
          variant: i % 3,
        });
      }
    }
  } else {
    // Orchard / Vineyard Stand: fresh apples in left tray + golden honey jars in right tray (when on farm)!
    for (let i = 0; i < 7; i++) {
      mesh.cargoItems.push({
        kind: 'apple',
        pt: mesh.put(-0.62 + rng.range(-0.30, 0.30), rng.range(0.02, 0.34), 1.34),
        r: 0.125,
        variant: i % 3,
      });
    }
    if (obj.withHoney) {
      for (const dx of [-0.26, 0, 0.26]) {
        mesh.cargoItems.push({ kind: 'honey_jar', pt: mesh.put(0.62 + dx, 0.18, 1.32), r: 0.16 });
      }
    } else {
      for (let i = 0; i < 7; i++) {
        mesh.cargoItems.push({
          kind: 'apple',
          pt: mesh.put(0.62 + rng.range(-0.30, 0.30), rng.range(0.02, 0.34), 1.34),
          r: 0.125,
          variant: i % 3,
        });
      }
    }
  }

  // Striped market canvas awning sloping toward front (+Y) + drooping scalloped front valance flap!
  addFace(
    mesh,
    [
      [-1.58, -0.78, 2.92],
      [1.58, -0.78, 2.92],
      [1.58, 0.96, 2.42],
      [-1.58, 0.96, 2.42],
    ],
    'awning-stripe',
    false
  );
  addFace(
    mesh,
    [
      [-1.58, 0.96, 2.18],
      [1.58, 0.96, 2.18],
      [1.58, 0.96, 2.42],
      [-1.58, 0.96, 2.42],
    ],
    'awning-stripe',
    true
  );
  mesh.cargoUnderAwning = true;
  return mesh;
}

const STAND_PROPS = {
  apples: 'apple', flowers: 'flower_bunch', mushrooms: 'mushroom', grapes: 'grape_bunch',
  pumpkins: 'pumpkin', milk: 'milk_churn', honey: 'honey_jar',
};
const standStockCache = new WeakMap();

/**
 * Substitute live stock on a raw farmstand before finalizeMesh. The static
 * mesh, preview cargo and canopy/post ordering remain untouched. Each tray
 * holds two rows of three representative items, not an inventory ledger.
 */
export function getStockedStandMesh(mesh, obj, goods, stock) {
  const groups = [];
  let key = '';
  for (const good of goods || []) {
    const quantity = Number(stock?.[good.id]);
    if (!Number.isFinite(quantity) || quantity < 1) continue;
    const count = Math.min(12, Math.floor(quantity));
    const crateKind = good.crateKind || (good.role === 'primary' ? obj.crateKind : good.role) || 'apples';
    groups.push({ goodId: good.id, crateKind, count });
    key += `${good.id}:${crateKind}:${count};`;
  }
  const cached = standStockCache.get(mesh);
  if (cached?.key === key) return cached.raw;

  const cargoItems = [];
  const near = dot3(mesh.put(0, 1), TOWARD_CAMERA) > dot3(mesh.put(0, 0), TOWARD_CAMERA) ? 1 : -1;
  const slots = [0, 0];
  // Give every kind a place before repeating any. Keep like goods together,
  // spilling onto the opposite tray only when their own is full.
  for (let variant = 0; variant < 12; variant++) {
    const before = cargoItems.length;
    for (let i = 0; i < groups.length && cargoItems.length < 12; i++) {
      const { goodId, crateKind, count } = groups[i];
      if (variant >= count) continue;
      let tray = i % 2;
      if (slots[tray] === 6) tray = 1 - tray;
      const slot = slots[tray]++;
      const x = (tray ? 0.62 : -0.62) + [0, -0.29, 0.29][slot % 3];
      const y = 0.19 + near * (slot < 3 ? 0.15 : -0.15);
      cargoItems.push({
        goodId, crateKind, variant, kind: STAND_PROPS[crateKind] || crateKind,
        pt: mesh.put(x, y, 1.33), r: crateKind === 'pumpkins' ? 0.17 : 0.15,
      });
    }
    if (cargoItems.length === before) break;
  }
  const raw = { ...mesh, cargoItems };
  standStockCache.set(mesh, { key, raw });
  return raw;
}

export function buildWatermillMesh(obj) {
  const roofStyle = obj.roofStyle || ['slate', 'terracotta', 'moss'][(obj.variant ?? 0) % 3] || 'slate';
  const mesh = createMesh(obj.position, obj.heading ?? 0, obj.id, { roofStyle });
  const w = 4.6;
  const d = 3.8;
  const hw = w * 0.5;
  const hd = d * 0.5;
  const stoneH = 1.95;
  const eave = 3.05;
  const peak = 4.85;

  // Solid dry-stone lower millhouse (door & window on both front + back so east-bank 180° N also reads richly!)
  addBox(mesh, -hw, -hd, 0, w, d, stoneH, 'stone', {
    front: 'mill-front',
    back: 'mill-front',
    top: false,
  });
  // Dressed stone threshold step + two cozy tied flour sacks stacked beside front door
  addBox(mesh, -1.50, hd, 0, 1.42, 0.52, 0.16, 'stone');
  addBox(mesh, -2.06, hd + 0.04, 0, 0.48, 0.44, 0.54, 'flour-sack');
  addBox(mesh, -1.96, hd + 0.06, 0.54, 0.42, 0.38, 0.42, 'flour-sack');

  // Heavy dark timber belt-course sill ledge supporting the overhanging granary loft
  addBox(mesh, -hw - 0.12, -hd - 0.12, stoneH - 0.10, w + 0.24, d + 0.24, 0.14, 'beam');

  // Clean warm half-timber upper granary loft (sits cleanly atop belt course with no stone plinth!)
  addBox(mesh, -hw - 0.08, -hd - 0.08, stoneH, w + 0.16, d + 0.16, eave - stoneH, 'timber', {
    front: 'upper-timber',
    back: 'upper-timber',
    left: 'upper-timber',
    right: 'upper-timber',
    top: false,
  });
  // Gable triangles with vertical cedar planks & crisp attic loft windows on both front & back!
  addFace(mesh, [[-hw - 0.08, hd + 0.08, eave], [hw + 0.08, hd + 0.08, eave], [0, hd + 0.08, peak]], 'timber', true, 'mill-gable');
  addFace(mesh, [[-hw - 0.08, -hd - 0.08, eave], [hw + 0.08, -hd - 0.08, eave], [0, -hd - 0.08, peak]], 'timber', false, 'mill-gable');
  // Protruding grain-sack hoist pulley beam jutting above front attic window
  addBox(mesh, -0.10, hd + 0.06, peak - 0.52, 0.20, 0.68, 0.16, 'beam');

  // Overhanging pitched shingle roof
  const ovX = 0.48;
  const ovY = 0.44;
  const lip = eave - 0.18;
  addFace(
    mesh,
    [
      [-hw - ovX, -hd - ovY, lip],
      [-hw - ovX, hd + ovY, lip],
      [0, hd + ovY, peak + 0.14],
      [0, -hd - ovY, peak + 0.14],
    ],
    'roof',
    true
  );
  addFace(
    mesh,
    [
      [hw + ovX, hd + ovY, lip],
      [hw + ovX, -hd - ovY, lip],
      [0, -hd - ovY, peak + 0.14],
      [0, hd + ovY, peak + 0.14],
    ],
    'roof',
    true
  );
  // Crisp flush cedar ridge beam spanning cleanly across roof peak
  addBox(mesh, -0.13, -hd - ovY, peak + 0.06, 0.26, d + ovY * 2, 0.16, 'beam');

  // Stone chimney with overhanging coping cap on opposite side from wheel (-X)
  addBox(mesh, -hw * 0.65, -hd * 0.3, eave + 0.35, 0.82, 0.82, 2.20, 'stone');
  addBox(mesh, -hw * 0.65 - 0.07, -hd * 0.3 - 0.07, eave + 2.52, 0.96, 0.96, 0.14, 'stone');
  mesh.smokeOrigin = mesh.put(-hw * 0.65 + 0.41, -hd * 0.3 + 0.41, eave + 2.82);

  // Sturdy oak axle & wheel housing beam + live animated waterwheel on +X wall (dips cleanly into creek below roof eave!)
  addBox(mesh, hw - 0.05, -0.15, 1.04, 0.72, 0.30, 0.28, 'beam');
  mesh.waterwheel = {
    origin: obj.position,
    heading: obj.heading ?? 0,
    u: hw + 0.56,
    v: 0,
    z: 1.18,
    radius: 1.22,
  };

  mesh.lights.push(mesh.put(hw * 0.48, hd + 0.12, 1.15));
  mesh.lights.push(mesh.put(0, hd + 0.14, eave + 0.48));
  mesh.lights.push(mesh.put(-hw * 0.48, -hd - 0.12, 1.15));
  return mesh;
}

export function buildGreenhouseMesh(obj) {
  const isLarge = obj.assetId === 'greenhouse_large' || obj.size === 'large';
  const mesh = createMesh(obj.position, obj.heading ?? 0, obj.id);
  const w = isLarge ? 6.0 : 4.4;
  const d = isLarge ? 3.7 : 3.1;
  const hw = w * 0.5;
  const hd = d * 0.5;
  const knee = 0.70;
  const eave = isLarge ? 2.38 : 2.18;
  const peak = isLarge ? 3.78 : 3.35;

  // Interior botanical theme: 0 = Herbs & Seedlings, 1 = Heirloom Tomatoes, 2 = Orchid Blooms, 3 = Citrus Saplings
  const plantThemes = ['herbs', 'tomatoes', 'orchids', 'citrus'];
  const theme = plantThemes[(obj.variant ?? 0) % plantThemes.length];

  // Low dry-stone conservatory knee-wall foundation split cleanly around the front (+Y) doorway opening!
  addBox(mesh, -hw, -hd, 0, w, d - 0.26, knee, 'stone', { top: 'soil' });
  // Front-left & front-right stone knee-wall wings framing the cedar entrance door (x in [-0.52, +0.52])
  addBox(mesh, -hw, hd - 0.26, 0, hw - 0.52, 0.26, knee, 'stone');
  addBox(mesh, 0.52, hd - 0.26, 0, hw - 0.52, 0.26, knee, 'stone');
  // Stone entrance threshold step flush with front doorway
  addBox(mesh, -0.56, hd - 0.22, 0, 1.12, 0.32, 0.14, 'stone');

  // Lush interior cedar potting benches visible inside through the glass!
  const benchW = w - 0.85;
  const benchD = isLarge ? 0.88 : 0.72;
  addBox(mesh, -benchW * 0.5, -hd + 0.32, knee, benchW, benchD, 0.34, 'fence', { top: 'soil' });
  addBox(mesh, -benchW * 0.5, hd - 0.32 - benchD, knee, benchW * 0.38, benchD, 0.34, 'fence', { top: 'soil' });
  addBox(mesh, benchW * 0.12, hd - 0.32 - benchD, knee, benchW * 0.38, benchD, 0.34, 'fence', { top: 'soil' });
  if (isLarge) {
    // Grand Large Conservatory gets an extra central botanical display table!
    addBox(mesh, -1.75, -0.34, knee, 3.5, 0.68, 0.38, 'fence', { top: 'soil' });
  }

  // Populate lush terracotta pots & living botanicals on every bench (drawn INSIDE the glass panes!)
  const addPlantRow = (uMin, uMax, vCenter, zBase, count) => {
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const u = uMin + (uMax - uMin) * t;
      mesh.interiorPlants.push({
        pt: mesh.put(u, vCenter, zBase),
        theme,
        variant: (i + Math.round(vCenter * 3)) % 3,
        scale: isLarge ? 1.05 : 0.94,
      });
    }
  };
  addPlantRow(-benchW * 0.42, benchW * 0.42, -hd + 0.32 + benchD * 0.5, knee + 0.36, isLarge ? 6 : 4);
  addPlantRow(-benchW * 0.44, -benchW * 0.18, hd - 0.32 - benchD * 0.5, knee + 0.36, isLarge ? 3 : 2);
  addPlantRow(benchW * 0.18, benchW * 0.44, hd - 0.32 - benchD * 0.5, knee + 0.36, isLarge ? 3 : 2);
  if (isLarge) {
    addPlantRow(-1.4, 1.4, 0, knee + 0.40, 4);
  }

  // Flush cedar-framed Victorian glass conservatory door + flanking potted entryway blooms!
  addBox(mesh, -0.52, hd - 0.12, 0.14, 0.10, 0.14, 1.82, 'fence');
  addBox(mesh, 0.42, hd - 0.12, 0.14, 0.10, 0.14, 1.82, 'fence');
  addBox(mesh, -0.52, hd - 0.12, 1.88, 1.04, 0.14, 0.10, 'fence');
  addBox(mesh, -0.42, hd - 0.10, 0.14, 0.84, 0.08, 0.56, 'timber');
  // Twin terracotta flower pots flanking the front conservatory steps (depth-tested via frontApplesOnly!)
  addBox(mesh, -0.98, hd + 0.04, 0, 0.36, 0.36, 0.36, 'fence', { top: 'soil' });
  addBox(mesh, 0.62, hd + 0.04, 0, 0.36, 0.36, 0.36, 'fence', { top: 'soil' });
  mesh.crateKind = 'flowers';
  mesh.frontApplesOnly = true;
  mesh.apples.push(
    mesh.put(-0.84, hd + 0.22, 0.44),
    mesh.put(-0.74, hd + 0.26, 0.40),
    mesh.put(0.76, hd + 0.22, 0.44),
    mesh.put(0.86, hd + 0.26, 0.40)
  );

  // Translucent Victorian glass side walls
  addBox(mesh, -hw + 0.04, -hd + 0.04, knee, w - 0.08, d - 0.08, eave - knee, 'glass-wall', {
    top: false,
  });

  // Glass gable triangles
  addFace(mesh, [[-hw + 0.04, hd - 0.04, eave], [hw - 0.04, hd - 0.04, eave], [0, hd - 0.04, peak]], 'glass-wall', true);
  addFace(mesh, [[-hw + 0.04, -hd + 0.04, eave], [hw - 0.04, -hd + 0.04, eave], [0, -hd + 0.04, peak]], 'glass-wall', false);

  // Pitched glass conservatory roof slopes
  const ovX = 0.16;
  const ovY = 0.14;
  addFace(
    mesh,
    [
      [-hw - ovX, -hd - ovY, eave - 0.04],
      [-hw - ovX, hd + ovY, eave - 0.04],
      [0, hd + ovY, peak + 0.06],
      [0, -hd - ovY, peak + 0.06],
    ],
    'glass-roof',
    true
  );
  addFace(
    mesh,
    [
      [hw + ovX, hd + ovY, eave - 0.04],
      [hw + ovX, -hd - ovY, eave - 0.04],
      [0, -hd - ovY, peak + 0.06],
      [0, hd + ovY, peak + 0.06],
    ],
    'glass-roof',
    true
  );
  // Crisp Victorian roof crest ridge bar + ornamental front/back spire finials
  addBox(mesh, -0.09, -hd - ovY, peak, 0.18, d + ovY * 2, 0.16, 'fence');
  addBox(mesh, -0.05, hd + ovY - 0.12, peak + 0.16, 0.10, 0.10, 0.34, 'beam');
  addBox(mesh, -0.05, -hd - ovY + 0.02, peak + 0.16, 0.10, 0.10, 0.34, 'beam');

  // Warm interior botanical lantern glow for dusk/moonlit
  mesh.lights.push(mesh.put(-w * 0.22, 0, 1.55));
  mesh.lights.push(mesh.put(w * 0.22, 0, 1.55));
  return mesh;
}

export function buildBarnMesh(obj) {
  const barnStyle = obj.barnStyle || ['red', 'cedar', 'sage'][(obj.variant ?? 0) % 3] || 'red';
  const roofStyle = obj.roofStyle || 'slate';
  const mesh = createMesh(obj.position, obj.heading ?? 0, obj.id, { roofStyle, barnStyle });
  // Classic longer storybook Gambrel Barn proportions (longer front-to-back along ridge!)
  const w = 4.9;
  const d = 6.2;
  const hw = w * 0.5;
  const hd = d * 0.5;
  const eave = 2.55;
  const midZ = 3.98;
  const midX = hw * 0.58;
  const peak = 4.86;

  // Barn timber walls with double X-braced doors on front (+Y) & 3 windows per long flank
  addBox(mesh, -hw, -hd, 0, w, d, eave, 'barn-wall', {
    front: 'barn-front',
    left: 'barn-side',
    right: 'barn-side',
    top: false,
  });

  // Gambrel gable end polygons + true plumb rectangular hayloft windows on front & back
  for (const [yVal, flip, winOffset] of [[hd, true, 0.03], [-hd, false, -0.03]]) {
    addFace(
      mesh,
      [
        [-hw, yVal, eave],
        [hw, yVal, eave],
        [midX, yVal, midZ],
        [-midX, yVal, midZ],
      ],
      'barn-wall',
      flip,
      'barn-gable'
    );
    addFace(mesh, [[-midX, yVal, midZ], [midX, yVal, midZ], [0, yVal, peak]], 'barn-wall', flip, 'barn-gable-top');

    // True orthogonal rectangular hayloft window (never skewed by trapezoid UV!)
    const wy = yVal + winOffset;
    const winW = 0.56;
    const winZ0 = eave + 0.28;
    const winZ1 = eave + 1.24;
    addFace(
      mesh,
      [
        [-winW, wy, winZ0],
        [winW, wy, winZ0],
        [winW, wy, winZ1],
        [-winW, wy, winZ1],
      ],
      'barn-wall',
      flip,
      'barn-loft-window'
    );
  }

  // Hay-hoist beam over the loft window, tucked under the roof overhang.
  addBox(mesh, -0.11, hd, peak - 0.50, 0.22, 0.68, 0.18, 'beam');

  // 4-slope gambrel roof. Like the cottage, it draws after the walls so it
  // always covers the inset gables, and the rake boards are the last strip of
  // each slope. Front and back bays stay split for a clean sort at all headings.
  mesh.layer++;
  const ovX = 0.28;
  const ovY = 0.24;
  const lip = eave - 0.14;
  const roofY = hd + ovY;
  const slateY = roofY - 0.12;
  const L0 = [-hw - ovX, lip], L1 = [-midX - 0.05, midZ + 0.06];
  const R0 = [hw + ovX, lip], R1 = [midX + 0.05, midZ + 0.06];
  const P = [0, peak + 0.1];
  const segments = [[L0, L1, -1, 'roof-lower'], [L1, P, -1, 'roof-upper'], [R0, R1, 1, 'roof-lower'], [R1, P, 1, 'roof-upper']];
  const slope = ([ax, az], [bx, bz], side, ya, yb, material, detail) => {
    const [y0, y1] = side < 0 ? [ya, yb] : [yb, ya];
    addFace(mesh, [[ax, y0, az], [ax, y1, az], [bx, y1, bz], [bx, y0, bz]], material, true, detail);
  };
  for (const [a, b, side, detail] of segments) {
    const slate = detail === 'roof-upper' ? 'roof-upper' : undefined;
    slope(a, b, side, -slateY, 0, 'roof', slate);
    slope(a, b, side, 0, slateY, 'roof', slate);
    slope(a, b, side, -roofY, -slateY, 'beam', 'roof-ridge');
    slope(a, b, side, slateY, roofY, 'beam', 'roof-ridge');
    for (const y of [-roofY, roofY]) {
      addFace(mesh, [
        [b[0], y, b[1]], [a[0], y, a[1]], [a[0], y, a[1] - 0.12], [b[0], y, b[1] - 0.12],
      ], 'beam', side * y < 0, 'roof-ridge');
    }
  }

  mesh.layer++;
  addBox(mesh, -0.14, -roofY, peak + 0.06, 0.28, roofY, 0.20, 'beam');
  addBox(mesh, -0.14, 0, peak + 0.06, 0.28, roofY, 0.20, 'beam');

  mesh.layer++;
  // Charming barn cupola with louvered vents & rooftop weathervane spire centered right on the ridge peak
  addBox(mesh, -0.46, -0.50, peak + 0.14, 0.92, 1.00, 0.68, 'barn-wall', {
    front: 'barn-cupola',
    back: 'barn-cupola',
    left: 'barn-cupola',
    right: 'barn-cupola',
    top: false,
  });
  addBox(mesh, -0.60, -0.64, peak + 0.80, 1.20, 1.28, 0.24, 'roof', {
    front: 'roof-upper',
    back: 'roof-upper',
    left: 'roof-upper',
    right: 'roof-upper',
    topDetail: 'roof-upper',
  });
  // Delicate rooftop cupola spire & weathervane crossbar
  addBox(mesh, -0.05, -0.05, peak + 1.04, 0.10, 0.10, 0.54, 'beam');
  addBox(mesh, -0.34, -0.04, peak + 1.44, 0.68, 0.08, 0.08, 'beam');

  // Soft warm lantern glow above front double doors
  mesh.lights.push(mesh.put(0, hd + 0.22, 2.35));
  return mesh;
}

export function buildTrellisVineMesh(obj) {
  const mesh = createMesh(obj.position, obj.heading ?? 0, obj.id);
  const w = obj.width ?? 4.6;
  const d = obj.depth ?? 0.95;
  const hw = w * 0.5;
  const hd = d * 0.5;

  // Low tilled vineyard soil mound
  addBox(mesh, -hw, -hd, 0, w, d, 0.16, 'soil');
  // 3 sturdy cedar trellis stakes along the row
  for (const ux of [-hw + 0.18, 0, hw - 0.18]) {
    addBox(mesh, ux - 0.09, -0.09, 0.10, 0.18, 0.18, 1.48, 'beam');
  }
  // Top cedar crossbar wire rail
  addBox(mesh, -hw + 0.18, -0.05, 1.32, w - 0.36, 0.10, 0.10, 'fence');
  return mesh;
}

export function buildMushroomBedMesh(obj) {
  const mesh = createMesh(obj.position, obj.heading ?? 0, obj.id);
  const w = obj.width ?? 3.4;
  const d = obj.depth ?? 2.1;
  const hw = w * 0.5;
  const hd = d * 0.5;

  // Low mossy stone-edged shaded forest mulch bed
  addBox(mesh, -hw, -hd, 0, w, d, 0.30, 'stone', { top: 'soil' });
  // Two dark oak mushroom-inoculated nurse logs resting across the mulch
  addBox(mesh, -hw + 0.32, -hd * 0.58, 0.26, w - 0.64, 0.36, 0.26, 'beam');
  addBox(mesh, -hw + 0.42, hd * 0.20, 0.26, w - 0.84, 0.34, 0.24, 'beam');
  return mesh;
}

export function buildWaterTroughMesh(obj) {
  const mesh = createMesh(obj.position, obj.heading ?? 0, obj.id);
  const w = obj.width ?? 2.3;
  const d = obj.depth ?? 1.0;
  const hw = w * 0.5;
  const hd = d * 0.5;

  // Sturdy cedar trough feet + plank basin with bright blue water surface
  addBox(mesh, -hw + 0.18, -hd + 0.08, 0, 0.24, d - 0.16, 0.18, 'beam');
  addBox(mesh, hw - 0.42, -hd + 0.08, 0, 0.24, d - 0.16, 0.18, 'beam');
  addBox(mesh, -hw, -hd, 0.14, w, d, 0.62, 'timber', { top: 'water-well' });
  addBox(mesh, -hw - 0.04, -hd - 0.04, 0.70, w + 0.08, 0.12, 0.09, 'fence');
  addBox(mesh, -hw - 0.04, hd - 0.08, 0.70, w + 0.08, 0.12, 0.09, 'fence');
  return mesh;
}

export function buildHayBaleMesh(obj) {
  const mesh = createMesh(obj.position, obj.heading ?? 0, obj.id);
  // Three tied golden hay bales stacked in a cozy pyramid
  addBox(mesh, -1.02, -0.58, 0, 0.96, 1.16, 0.62, 'hay');
  addBox(mesh, 0.06, -0.54, 0, 0.96, 1.16, 0.62, 'hay');
  addBox(mesh, -0.46, -0.56, 0.62, 0.96, 1.12, 0.62, 'hay');
  return mesh;
}

/**
 * True 3D flat-shaded Low-Poly quad renderer for spoked cart wheels & spinning watermill wheels.
 * Computes exact 3D sun-lit facet shading (`SUN_DIR`), sorts back-to-front along `TOWARD_CAMERA`,
 * and projects every polygon cleanly through the shared orthographic viewport.
 */
function render3DFacetedQuads(ctx, quads, viewport, defaultEdge = edgedInk()) {
  const prepared = [];
  for (const q of quads) {
    const pts = q.pts;
    if (!pts || pts.length < 3) continue;
    let n = normalOf(pts[0], pts[1], pts[2]);
    const camDot = dot3(n, TOWARD_CAMERA);
    if (q.cullBack && camDot <= -0.02) continue;
    if (camDot < 0) n = [-n[0], -n[1], -n[2]];
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const p of pts) {
      cx += p[0];
      cy += p[1];
      cz += p[2];
    }
    const inv = 1 / pts.length;
    const depth = dot3([cx * inv, cy * inv, cz * inv], TOWARD_CAMERA) + (q.depthBias || 0);
    const sunDot = Math.max(0, dot3(n, SUN_DIR));
    const shade = (q.ambient ?? 0.72) + sunDot * (q.sunGain ?? 0.36);
    prepared.push({
      pts2d: pts.map((p) => viewport.project(p)),
      fill: shadeHex(q.color, shade),
      edge: q.edgeColor || defaultEdge,
      lw: q.lw ?? 0.78,
      depth,
    });
  }
  prepared.sort((a, b) => a.depth - b.depth);
  ctx.lineJoin = 'round';
  for (const f of prepared) {
    ctx.beginPath();
    ctx.moveTo(f.pts2d[0][0], f.pts2d[0][1]);
    for (let i = 1; i < f.pts2d.length; i++) {
      ctx.lineTo(f.pts2d[i][0], f.pts2d[i][1]);
    }
    ctx.closePath();
    ctx.fillStyle = f.fill;
    ctx.fill();
    if (f.lw > 0) {
      ctx.strokeStyle = f.edge;
      ctx.lineWidth = f.lw;
      ctx.stroke();
    }
  }
}

/**
 * Helper to append a closed 6-face 3D beam (box) defined by 8 world-space corner points:
 * `b0..b3` = bottom/back quad (CCW), `t0..t3` = top/front quad (matching order).
 */
function push3DPrism8(quads, b0, b1, b2, b3, t0, t1, t2, t3, color, opts = {}) {
  const { capColor = color, sideColor = color, edgeColor, lw = 0.75, depthBias = 0 } = opts;
  quads.push({ pts: [b3, b2, b1, b0], color: capColor, edgeColor, lw, depthBias });
  quads.push({ pts: [t0, t1, t2, t3], color: capColor, edgeColor, lw, depthBias });
  quads.push({ pts: [b0, b1, t1, t0], color: sideColor, edgeColor, lw, depthBias });
  quads.push({ pts: [b1, b2, t2, t1], color: sideColor, edgeColor, lw, depthBias });
  quads.push({ pts: [b2, b3, t3, t2], color: sideColor, edgeColor, lw, depthBias });
  quads.push({ pts: [b3, b0, t0, t3], color: sideColor, edgeColor, lw, depthBias });
}

/**
 * True 3D Faceted Low-Poly Spinning Stone Watermill Wheel!
 * Builds solid 12-sided twin cedar shroud rims, 8 angled 3D timber paddle buckets,
 * 16 solid 3D oak spokes, an octagonal iron-banded axle hub, and faceted Low-Poly creek splash shards.
 */
function drawWaterwheel(ctx, ww, viewport, palette, timeSec) {
  const spin = timeSec * 1.15;
  const ptW = (uOff, ang, rad) =>
    localToWorld(ww.origin, ww.heading, [
      ww.u + uOff,
      ww.v + Math.cos(ang) * rad,
      ww.z + Math.sin(ang) * rad,
    ]);
  const ptLocal = (uOff, vOff, zOff) =>
    localToWorld(ww.origin, ww.heading, [ww.u + uOff, ww.v + vOff, ww.z + zOff]);

  const quads = [];
  const woodDark = palette.wood[0];
  const woodMid = palette.wood[1];
  const woodLit = palette.wood[2];
  const ironDark = '#3a3c42';
  const rimSegs = 12;
  const rOuter = ww.radius * 0.90;
  const rInner = ww.radius * 0.73;

  // 1. Twin 12-sided 3D faceted wooden shroud rims (inner shroud @ u-0.20, outer shroud @ u+0.21)
  for (const [uA, uB] of [[-0.24, -0.15], [0.16, 0.25]]) {
    for (let s = 0; s < rimSegs; s++) {
      const a0 = spin + (s / rimSegs) * Math.PI * 2;
      const a1 = spin + ((s + 1) / rimSegs) * Math.PI * 2;
      const oA0 = ptW(uA, a0, rOuter);
      const oA1 = ptW(uA, a1, rOuter);
      const oB0 = ptW(uB, a0, rOuter);
      const oB1 = ptW(uB, a1, rOuter);
      const iA0 = ptW(uA, a0, rInner);
      const iA1 = ptW(uA, a1, rInner);
      const iB0 = ptW(uB, a0, rInner);
      const iB1 = ptW(uB, a1, rInner);
      // Outer tread band (dark weathered iron-bound rim) + inner rim wall + both side felloe faces
      quads.push({ pts: [oA0, oA1, oB1, oB0], color: woodDark, lw: 0.72 });
      quads.push({ pts: [iB0, iB1, iA1, iA0], color: woodDark, lw: 0.65 });
      quads.push({ pts: [iA0, oA0, oA1, iA1], color: woodMid, lw: 0.68 });
      quads.push({ pts: [iB1, oB1, oB0, iB0], color: woodLit, lw: 0.72 });
    }
  }

  // 2. 8 Solid 3D Rotating Timber Paddle Buckets + 16 Solid 3D Oak Spokes!
  const numPaddles = 8;
  const spokeHalfW = 0.055;
  const paddleHalfT = 0.038;
  for (let i = 0; i < numPaddles; i++) {
    const a = spin + (i / numPaddles) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const tv = -sa;
    const tz = ca;

    // Solid 3D paddle slab spanning between inner & outer rims (from rInner*0.96 out to ww.radius*1.03)
    const rP0 = ww.radius * 0.71;
    const rP1 = ww.radius * 1.03;
    const pU0 = -0.20;
    const pU1 = 0.21;
    const pPt = (u, r, t) => ptLocal(u, ca * r + tv * t, sa * r + tz * t);
    push3DPrism8(
      quads,
      pPt(pU0, rP0, -paddleHalfT),
      pPt(pU0, rP1, -paddleHalfT),
      pPt(pU0, rP1, paddleHalfT),
      pPt(pU0, rP0, paddleHalfT),
      pPt(pU1, rP0, -paddleHalfT),
      pPt(pU1, rP1, -paddleHalfT),
      pPt(pU1, rP1, paddleHalfT),
      pPt(pU1, rP0, paddleHalfT),
      woodLit,
      { sideColor: woodMid, capColor: woodLit, lw: 0.76 }
    );

    // Solid 3D spoke beams on both inner & outer shrouds
    for (const [sU0, sU1, col] of [[-0.22, -0.16, woodMid], [0.17, 0.23, woodLit]]) {
      const rS0 = 0.16;
      const rS1 = rInner + 0.03;
      push3DPrism8(
        quads,
        pPt(sU0, rS0, -spokeHalfW),
        pPt(sU0, rS1, -spokeHalfW),
        pPt(sU0, rS1, spokeHalfW),
        pPt(sU0, rS0, spokeHalfW),
        pPt(sU1, rS0, -spokeHalfW),
        pPt(sU1, rS1, -spokeHalfW),
        pPt(sU1, rS1, spokeHalfW),
        pPt(sU1, rS0, spokeHalfW),
        col,
        { sideColor: woodDark, capColor: col, lw: 0.65 }
      );
    }
  }

  // 3. Solid 3D Octagonal Iron-Banded Wooden Axle Hub spanning from wall beam through outer rim!
  const hubSegs = 8;
  const hubR = 0.22;
  const hU0 = -0.34;
  const hU1 = 0.32;
  const hubCapOut = [];
  const hubCapIn = [];
  for (let s = 0; s < hubSegs; s++) {
    const a0 = spin + (s / hubSegs) * Math.PI * 2;
    const a1 = spin + ((s + 1) / hubSegs) * Math.PI * 2;
    const p0 = ptW(hU0, a0, hubR);
    const p1 = ptW(hU0, a1, hubR);
    const q0 = ptW(hU1, a0, hubR);
    const q1 = ptW(hU1, a1, hubR);
    quads.push({ pts: [p0, p1, q1, q0], color: s % 2 === 0 ? woodDark : ironDark, lw: 0.68, depthBias: 0.04 });
    hubCapOut.push(q0);
    hubCapIn.unshift(p0);
  }
  quads.push({ pts: hubCapOut, color: woodLit, lw: 0.78, depthBias: 0.06 });
  quads.push({ pts: hubCapIn, color: woodDark, lw: 0.72, depthBias: 0.02 });
  // Iron axle end-cap stud protruding at the outer hub center
  const capR = 0.10;
  const capOut = [];
  for (let s = 0; s < 6; s++) {
    const a0 = spin + (s / 6) * Math.PI * 2;
    const a1 = spin + ((s + 1) / 6) * Math.PI * 2;
    const c0 = ptW(hU1, a0, capR);
    const c1 = ptW(hU1, a1, capR);
    const d0 = ptW(hU1 + 0.09, a0, capR * 0.85);
    const d1 = ptW(hU1 + 0.09, a1, capR * 0.85);
    quads.push({ pts: [c0, c1, d1, d0], color: ironDark, lw: 0.65, depthBias: 0.08 });
    capOut.push(d0);
  }
  quads.push({ pts: capOut, color: '#5b5f68', lw: 0.7, depthBias: 0.10 });

  ctx.save();
  // Faceted Low-Poly creek foam polygon directly under the dipping paddles!
  const splashBase = viewport.project(localToWorld(ww.origin, ww.heading, [ww.u + 0.02, ww.v, 0.04]));
  const fRx = Math.max(7.5, viewport.scale * 0.62);
  const fRy = Math.max(3.2, viewport.scale * 0.25);
  ctx.fillStyle = palette.rippleBright;
  ctx.globalAlpha = 0.44;
  ctx.beginPath();
  for (let s = 0; s < 7; s++) {
    const a = (s / 7) * Math.PI * 2 + Math.sin(timeSec * 2.5 + s) * 0.12;
    const rMul = 0.86 + (s % 2) * 0.24;
    const fx = splashBase[0] + Math.cos(a) * fRx * rMul;
    const fy = splashBase[1] + 2 + Math.sin(a) * fRy * rMul;
    if (s === 0) ctx.moveTo(fx, fy);
    else ctx.lineTo(fx, fy);
  }
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  // Render all true 3D depth-sorted waterwheel facets!
  render3DFacetedQuads(ctx, quads, viewport);

  // Crisp Low-Poly angular diamond water-splash shards kicked up by the turning paddles!
  for (let k = 0; k < 5; k++) {
    const cyc = (timeSec * 2.1 + k * 0.2) % 1;
    const sx = splashBase[0] + (k - 2) * (viewport.scale * 0.14) + Math.sin(cyc * 4.2 + k) * 2.0;
    const sy = splashBase[1] - Math.sin(cyc * Math.PI) * Math.max(5.5, viewport.scale * 0.34);
    const dr = Math.max(1.8, viewport.scale * 0.095) * (0.65 + (1 - cyc) * 0.55);
    ctx.fillStyle = palette.rippleBright;
    ctx.globalAlpha = Math.sin(cyc * Math.PI) * 0.88;
    ctx.beginPath();
    ctx.moveTo(sx, sy - dr * 1.2);
    ctx.lineTo(sx + dr, sy);
    ctx.lineTo(sx, sy + dr * 0.9);
    ctx.lineTo(sx - dr, sy);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawIsoCube(ctx, cx, cy, rx, ry, h, baseHex, lw = 0.62) {
  // Crisp 3-face Low-Poly isometric square cube (top diamond, lit left, shaded right) with Artazen Edged hairline!
  const topCol = shadeHex(baseHex, 1.09);
  const leftCol = shadeHex(baseHex, 0.98);
  const rightCol = shadeHex(baseHex, 0.78);
  const edgeCol = edgedInk(0.44);
  ctx.lineWidth = lw;
  ctx.strokeStyle = edgeCol;

  // Left face
  ctx.fillStyle = leftCol;
  ctx.beginPath();
  ctx.moveTo(cx - rx, cy - h);
  ctx.lineTo(cx, cy + ry - h);
  ctx.lineTo(cx, cy + ry);
  ctx.lineTo(cx - rx, cy);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Right face
  ctx.fillStyle = rightCol;
  ctx.beginPath();
  ctx.moveTo(cx, cy + ry - h);
  ctx.lineTo(cx + rx, cy - h);
  ctx.lineTo(cx + rx, cy);
  ctx.lineTo(cx, cy + ry);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Top face
  ctx.fillStyle = topCol;
  ctx.beginPath();
  ctx.moveTo(cx, cy - ry - h);
  ctx.lineTo(cx + rx, cy - h);
  ctx.lineTo(cx, cy + ry - h);
  ctx.lineTo(cx - rx, cy - h);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

/**
 * True 3D Faceted Low-Poly Wooden Spoked Cart Wheel!
 * Lies cleanly in the cart's actual 3D side plane (rotated with `wheel.heading`),
 * with a 10-sided iron-bound wooden rim tread, beveled felloe rings, 8 solid 3D oak spokes,
 * and a protruding 3D hexagonal axle hub cap!
 */
function drawSpokedWheel(ctx, wheelSpec, viewport, palette, lowPoly = false) {
  // Support rich 3D wheel descriptors `{ origin, heading, u, v, z, radius, thickness, side }`
  if (wheelSpec && !Array.isArray(wheelSpec) && wheelSpec.origin) {
    const {
      origin,
      heading = 0,
      u = -0.14,
      v = 0.60,
      z = 0.44,
      radius = 0.44,
      thickness = 0.13,
      side = 1,
    } = wheelSpec;
    const halfT = thickness * 0.5;
    const rOuter = radius;
    const rTireIn = radius * 0.89;
    const rInner = radius * 0.72;
    const segs = 10;

    const ptLocal = (du, dv, dz) => localToWorld(origin, heading, [u + du, v + dv, z + dz]);
    const ptRim = (vOff, ang, rad) => ptLocal(Math.cos(ang) * rad, vOff, Math.sin(ang) * rad);

    const quads = [];
    const ironCol = '#3b3532';
    const woodDark = palette.wood[0];
    const woodMid = palette.wood[1];
    const woodLit = palette.wood[2];

    // 1. 10-sided 3D Rim: Outer iron tire tread + inner cedar rim wall + both front/back faceted felloe rings!
    for (let s = 0; s < segs; s++) {
      const a0 = (s / segs) * Math.PI * 2 + Math.PI / segs;
      const a1 = ((s + 1) / segs) * Math.PI * 2 + Math.PI / segs;
      const oA0 = ptRim(-halfT, a0, rOuter);
      const oA1 = ptRim(-halfT, a1, rOuter);
      const oB0 = ptRim(halfT, a0, rOuter);
      const oB1 = ptRim(halfT, a1, rOuter);

      const tA0 = ptRim(-halfT, a0, rTireIn);
      const tA1 = ptRim(-halfT, a1, rTireIn);
      const tB0 = ptRim(halfT, a0, rTireIn);
      const tB1 = ptRim(halfT, a1, rTireIn);

      const iA0 = ptRim(-halfT, a0, rInner);
      const iA1 = ptRim(-halfT, a1, rInner);
      const iB0 = ptRim(halfT, a0, rInner);
      const iB1 = ptRim(halfT, a1, rInner);

      // Outer dark iron tire tread
      quads.push({ pts: [oA0, oA1, oB1, oB0], color: ironCol, lw: 0.72 });
      // Inner rim wall
      quads.push({ pts: [iB0, iB1, iA1, iA0], color: woodDark, lw: 0.65 });
      // Both sides: thin iron outer tire rim band + warm cedar wooden felloe ring!
      quads.push({ pts: [tA0, oA0, oA1, tA1], color: ironCol, lw: 0.58 });
      quads.push({ pts: [iA0, tA0, tA1, iA1], color: side < 0 ? woodLit : woodMid, lw: 0.68 });
      quads.push({ pts: [tB1, oB1, oB0, tB0], color: ironCol, lw: 0.58 });
      quads.push({ pts: [iB1, tB1, tB0, iB0], color: side > 0 ? woodLit : woodMid, lw: 0.68 });
    }

    // 2. 8 Solid 3D Faceted Oak Spokes radiating cleanly inside the rim!
    const numSpokes = 8;
    const spHalfW = 0.032;
    const spV0 = -halfT * 0.58;
    const spV1 = halfT * 0.58;
    const rSp0 = 0.09;
    const rSp1 = rInner + 0.02;
    for (let i = 0; i < numSpokes; i++) {
      const a = (i / numSpokes) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const tu = -sa;
      const tz = ca;
      const sPt = (vOff, r, t) => ptLocal(ca * r + tu * t, vOff, sa * r + tz * t);
      push3DPrism8(
        quads,
        sPt(spV0, rSp0, -spHalfW),
        sPt(spV0, rSp1, -spHalfW),
        sPt(spV0, rSp1, spHalfW),
        sPt(spV0, rSp0, spHalfW),
        sPt(spV1, rSp0, -spHalfW),
        sPt(spV1, rSp1, -spHalfW),
        sPt(spV1, rSp1, spHalfW),
        sPt(spV1, rSp0, spHalfW),
        woodMid,
        { sideColor: woodDark, capColor: woodLit, lw: 0.62 }
      );
    }

    // 3. Solid 3D Hexagonal Wooden Axle Hub + Protruding Iron Lynchpin Cap!
    const hubSegs = 6;
    const hubR = 0.115;
    const hubIn = side > 0 ? -halfT - 0.04 : halfT + 0.04;
    const hubOut = side > 0 ? halfT + 0.065 : -halfT - 0.065;
    const capOutPts = [];
    const capInPts = [];
    for (let s = 0; s < hubSegs; s++) {
      const a0 = (s / hubSegs) * Math.PI * 2;
      const a1 = ((s + 1) / hubSegs) * Math.PI * 2;
      const p0 = ptRim(hubIn, a0, hubR);
      const p1 = ptRim(hubIn, a1, hubR);
      const q0 = ptRim(hubOut, a0, hubR * 0.92);
      const q1 = ptRim(hubOut, a1, hubR * 0.92);
      quads.push({ pts: [p0, p1, q1, q0], color: woodMid, lw: 0.65, depthBias: 0.02 });
      capOutPts.push(q0);
      capInPts.unshift(p0);
    }
    quads.push({ pts: capOutPts, color: woodLit, lw: 0.72, depthBias: 0.04 });
    quads.push({ pts: capInPts, color: woodDark, lw: 0.68, depthBias: 0.01 });

    // Iron axle stud at outer center
    const studOut = hubOut + side * 0.035;
    const studPts = [];
    for (let s = 0; s < 6; s++) {
      const a0 = (s / 6) * Math.PI * 2;
      const a1 = ((s + 1) / 6) * Math.PI * 2;
      const p0 = ptRim(hubOut, a0, hubR * 0.45);
      const p1 = ptRim(hubOut, a1, hubR * 0.45);
      const q0 = ptRim(studOut, a0, hubR * 0.38);
      const q1 = ptRim(studOut, a1, hubR * 0.38);
      quads.push({ pts: [p0, p1, q1, q0], color: ironCol, lw: 0.58, depthBias: 0.05 });
      studPts.push(q0);
    }
    quads.push({ pts: studPts, color: '#565352', lw: 0.62, depthBias: 0.06 });

    ctx.save();
    // Subtle faceted wheel ground contact shadow directly under the tire
    const shPts = [
      viewport.project(ptLocal(-radius * 0.72, -halfT * 1.15, 0.01)),
      viewport.project(ptLocal(radius * 0.72, -halfT * 1.15, 0.01)),
      viewport.project(ptLocal(radius * 0.72, halfT * 1.15, 0.01)),
      viewport.project(ptLocal(-radius * 0.72, halfT * 1.15, 0.01)),
    ];
    ctx.fillStyle = 'rgba(24, 38, 22, 0.22)';
    ctx.beginPath();
    ctx.moveTo(shPts[0][0], shPts[0][1]);
    for (let i = 1; i < 4; i++) ctx.lineTo(shPts[i][0], shPts[i][1]);
    ctx.closePath();
    ctx.fill();

    render3DFacetedQuads(ctx, quads, viewport);
    ctx.restore();
    return;
  }

  // Fallback for plain `[x, y, z]` wheel point
  const pt = wheelSpec;
  const r = Math.max(4.5, viewport.scale * 0.42);
  const [wx, wy] = viewport.project(pt);
  ctx.save();
  if (lowPoly) {
    const rw = r * 0.88;
    const rh = r * 0.98;
    const ch = 0.24;
    const traceSquareRim = (sx, sy) => {
      ctx.beginPath();
      ctx.moveTo(wx - sx * (1 - ch), wy - sy);
      ctx.lineTo(wx + sx * (1 - ch), wy - sy);
      ctx.lineTo(wx + sx, wy - sy * (1 - ch));
      ctx.lineTo(wx + sx, wy + sy * (1 - ch));
      ctx.lineTo(wx + sx * (1 - ch), wy + sy);
      ctx.lineTo(wx - sx * (1 - ch), wy + sy);
      ctx.lineTo(wx - sx, wy + sy * (1 - ch));
      ctx.lineTo(wx - sx, wy - sy * (1 - ch));
      ctx.closePath();
    };
    ctx.strokeStyle = palette.wood[0];
    ctx.lineWidth = Math.max(2.3, r * 0.30);
    ctx.lineJoin = 'miter';
    traceSquareRim(rw, rh);
    ctx.stroke();
    ctx.strokeStyle = palette.wood[2];
    ctx.lineWidth = Math.max(1.15, r * 0.14);
    traceSquareRim(rw * 0.92, rh * 0.92);
    ctx.stroke();
    ctx.restore();
    return;
  }

  ctx.strokeStyle = palette.wood[0];
  ctx.lineWidth = Math.max(2.2, r * 0.28);
  ctx.beginPath();
  ctx.ellipse(wx, wy, r * 0.88, r, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = palette.wood[2];
  ctx.lineWidth = Math.max(1.2, r * 0.15);
  ctx.stroke();
  for (let a = 0; a < 4; a++) {
    const ang = (a / 4) * Math.PI;
    ctx.beginPath();
    ctx.moveTo(wx - Math.cos(ang) * r * 0.78, wy - Math.sin(ang) * r * 0.88);
    ctx.lineTo(wx + Math.cos(ang) * r * 0.78, wy + Math.sin(ang) * r * 0.88);
    ctx.stroke();
  }
  ctx.fillStyle = palette.wood[1];
  ctx.beginPath();
  ctx.arc(wx, wy, r * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawInteriorPlant(ctx, item, viewport, palette, lowPoly = false) {
  const [sx, sy] = viewport.project(item.pt);
  const s = viewport.scale * (item.scale || 1);
  const ink = palette.ink;
  ctx.save();
  ctx.translate(sx, sy);

  const pw = Math.max(3.6, s * 0.22);
  const ph = Math.max(3.2, s * 0.20);

  if (lowPoly) {
    // Crisp faceted 3D Low-Poly terracotta pot + angular foliage & geometric blooms!
    const vIdx = Math.abs(Math.floor(item.variant || 0));
    const lw = Math.min(0.85, Math.max(0.55, s * 0.032));
    drawIsoCube(ctx, 0, -ph * 0.05, pw * 0.96, pw * 0.52, ph * 0.92, '#c86842', lw);
    drawIsoCube(ctx, 0, -ph * 0.95, pw * 1.12, pw * 0.60, ph * 0.30, '#de8057', lw);

    const drawFacetLeaf = (ox, oy, lx, ly, col) => {
      ctx.fillStyle = col;
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox + lx * 0.52, oy + ly - s * 0.06);
      ctx.lineTo(ox + lx, oy + ly * 0.45);
      ctx.lineTo(ox + lx * 0.48, oy + ly + s * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };

    if (item.theme === 'tomatoes') {
      // Faceted wooden stake + angular foliage cubes + red/gold tomato cubes!
      drawIsoCube(ctx, 0, -ph * 1.15, Math.max(1.1, s * 0.038), Math.max(0.7, s * 0.022), s * 0.72, '#9c7847', lw);
      drawIsoCube(ctx, -s * 0.13, -ph - s * 0.22, s * 0.14, s * 0.08, s * 0.16, '#4f9c4d', lw);
      drawIsoCube(ctx, s * 0.13, -ph - s * 0.38, s * 0.14, s * 0.08, s * 0.16, '#428741', lw);
      drawIsoCube(ctx, 0, -ph - s * 0.54, s * 0.13, s * 0.08, s * 0.15, '#59ab56', lw);
      const tCol = item.variant === 2 ? '#ebb634' : '#e04238';
      for (const [tx, ty] of [[-s * 0.13, -ph - s * 0.19], [s * 0.13, -ph - s * 0.37], [-s * 0.03, -ph - s * 0.52]]) {
        drawIsoCube(ctx, tx, ty, Math.max(1.8, s * 0.085), Math.max(1.1, s * 0.05), Math.max(1.8, s * 0.085), tCol, lw);
      }
    } else if (item.theme === 'orchids') {
      // Faceted diamond emerald leaves + angled stems + crisp Low-Poly 3D flower blossom cubes!
      drawFacetLeaf(-s * 0.04, -ph - s * 0.06, -s * 0.30, -s * 0.06, '#3d8754');
      drawFacetLeaf(s * 0.04, -ph - s * 0.06, s * 0.30, -s * 0.06, '#337547');
      drawFacetLeaf(0, -ph - s * 0.10, -s * 0.14, -s * 0.16, '#4fa165');
      // Crisp angular flower stems
      ctx.strokeStyle = '#367549';
      ctx.lineWidth = Math.max(1.1, s * 0.045);
      ctx.beginPath();
      ctx.moveTo(0, -ph - s * 0.10);
      ctx.lineTo(-s * 0.12, -ph - s * 0.30);
      ctx.moveTo(0, -ph - s * 0.10);
      ctx.lineTo(0, -ph - s * 0.43);
      ctx.moveTo(0, -ph - s * 0.10);
      ctx.lineTo(s * 0.13, -ph - s * 0.32);
      ctx.stroke();

      const bloomCols = ['#f27ca6', '#b885eb', '#ffd966'];
      const bCol = bloomCols[vIdx % bloomCols.length];
      for (const [bx, by, bs] of [
        [-s * 0.13, -ph - s * 0.28, Math.max(2.4, s * 0.105)],
        [s * 0.13, -ph - s * 0.30, Math.max(2.4, s * 0.105)],
        [0, -ph - s * 0.42, Math.max(2.6, s * 0.115)],
      ]) {
        drawIsoCube(ctx, bx, by, bs, bs * 0.58, bs * 1.05, bCol, lw);
      }
    } else if (item.theme === 'citrus') {
      // Faceted mini potted citrus tree with square trunk, crystal canopy & bright citrus cubes!
      drawIsoCube(ctx, 0, -ph * 1.15, Math.max(1.6, s * 0.065), Math.max(1.0, s * 0.038), s * 0.34, '#6b4728', lw);
      drawIsoCube(ctx, 0, -ph - s * 0.32, s * 0.24, s * 0.14, s * 0.28, '#479447', lw);
      drawIsoCube(ctx, 0, -ph - s * 0.56, s * 0.18, s * 0.10, s * 0.18, '#58ab58', lw);
      const fCol = vIdx % 2 === 0 ? '#f2952c' : '#f7d84a';
      for (const [fx, fy] of [[-s * 0.13, -ph - s * 0.44], [s * 0.12, -ph - s * 0.52], [s * 0.02, -ph - s * 0.38]]) {
        drawIsoCube(ctx, fx, fy, Math.max(1.7, s * 0.075), Math.max(1.0, s * 0.045), Math.max(1.7, s * 0.075), fCol, lw);
      }
    } else {
      // Faceted Low-Poly rosemary, basil & leafy green herb cube mounds!
      const herbCols = ['#52a650', '#69ba59', '#418f58'];
      const hCol = herbCols[vIdx % herbCols.length];
      drawIsoCube(ctx, -s * 0.12, -ph - s * 0.06, s * 0.14, s * 0.08, s * 0.16, hCol, lw);
      drawIsoCube(ctx, s * 0.12, -ph - s * 0.07, s * 0.13, s * 0.08, s * 0.15, '#418f58', lw);
      drawIsoCube(ctx, 0, -ph - s * 0.16, s * 0.15, s * 0.09, s * 0.18, '#69ba59', lw);
    }
    ctx.restore();
    return;
  }

  // Warm terracotta clay planter pot (Classic Illustrated)
  ctx.fillStyle = '#c86842';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-pw, -ph);
  ctx.lineTo(pw, -ph);
  ctx.lineTo(pw * 0.72, 0);
  ctx.lineTo(-pw * 0.72, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Terracotta rim lip
  ctx.fillStyle = '#de8057';
  ctx.fillRect(-pw * 1.12, -ph * 1.18, pw * 2.24, ph * 0.32);

  if (item.theme === 'tomatoes') {
    // Tall bamboo stake + lush green vine + bright crimson & gold tomatoes!
    ctx.strokeStyle = '#9c7847';
    ctx.lineWidth = Math.max(1.1, s * 0.05);
    ctx.beginPath();
    ctx.moveTo(0, -ph);
    ctx.lineTo(0, -ph - s * 0.76);
    ctx.stroke();
    ctx.fillStyle = '#4f9c4d';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.85;
    for (const [lx, ly, lr] of [[-s * 0.14, -ph - s * 0.28, s * 0.18], [s * 0.14, -ph - s * 0.44, s * 0.17], [0, -ph - s * 0.62, s * 0.16]]) {
      ctx.beginPath();
      ctx.arc(lx, ly, Math.max(2.6, lr), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = item.variant === 2 ? '#ebb634' : '#e04238';
    for (const [tx, ty] of [[-s * 0.12, -ph - s * 0.22], [s * 0.12, -ph - s * 0.40], [-s * 0.04, -ph - s * 0.56]]) {
      ctx.beginPath();
      ctx.arc(tx, ty, Math.max(1.8, s * 0.085), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  } else if (item.theme === 'orchids') {
    // Broad emerald orchid leaves + delicate arched pink/lavender/buttercup blooms!
    ctx.fillStyle = '#3d8754';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.ellipse(-s * 0.14, -ph - s * 0.10, s * 0.20, s * 0.09, -0.45, 0, Math.PI * 2);
    ctx.ellipse(s * 0.14, -ph - s * 0.10, s * 0.20, s * 0.09, 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    const bloomCols = ['#f27ca6', '#b885eb', '#ffd966'];
    ctx.fillStyle = bloomCols[item.variant % bloomCols.length];
    for (const [bx, by] of [[-s * 0.12, -ph - s * 0.34], [0, -ph - s * 0.48], [s * 0.13, -ph - s * 0.36]]) {
      ctx.beginPath();
      ctx.arc(bx, by, Math.max(2.2, s * 0.11), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  } else if (item.theme === 'citrus') {
    // Mini potted citrus sapling with sturdy trunk, round glossy crown & bright oranges/lemons!
    ctx.strokeStyle = '#6b4728';
    ctx.lineWidth = Math.max(1.8, s * 0.09);
    ctx.beginPath();
    ctx.moveTo(0, -ph);
    ctx.lineTo(0, -ph - s * 0.36);
    ctx.stroke();
    ctx.fillStyle = '#479447';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(0, -ph - s * 0.56, Math.max(4.5, s * 0.28), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = item.variant % 2 === 0 ? '#f2952c' : '#f7d84a';
    for (const [fx, fy] of [[-s * 0.12, -ph - s * 0.50], [s * 0.11, -ph - s * 0.62], [s * 0.02, -ph - s * 0.44]]) {
      ctx.beginPath();
      ctx.arc(fx, fy, Math.max(1.6, s * 0.075), 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Lush rosemary, basil & leafy green herb mounds!
    const herbCols = ['#52a650', '#69ba59', '#418f58'];
    ctx.fillStyle = herbCols[item.variant % herbCols.length];
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.85;
    for (const [hx, hy, hr] of [[-s * 0.12, -ph - s * 0.14, s * 0.16], [s * 0.12, -ph - s * 0.15, s * 0.15], [0, -ph - s * 0.26, s * 0.17]]) {
      ctx.beginPath();
      ctx.arc(hx, hy, Math.max(2.6, hr), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

// Small specialty goods use the same facet primitive as the cart cargo.
function drawStandSpecialty(ctx, kind, colors, r, lw) {
  const [body, accent] = colors;
  const block = (x, y, w, h, color) => drawIsoCube(ctx, x * r, y * r, w * r, 0.54 * w * r, h * r, color, lw);
  if (kind === 'fish') {
    block(-0.15, 0.28, 0.87, 0.55, body);
    block(0.73, 0.12, 0.42, 0.66, accent);
  } else if (kind === 'eggs' || kind === 'wool') {
    block(-0.36, 0.35, 0.56, 0.80, body);
    block(0.36, 0.29, 0.55, 0.85, accent);
    if (kind === 'wool') block(0, -0.28, 0.56, 0.64, body);
  } else if (kind === 'hay' || kind === 'sweater') {
    block(0, 0.35, 1, 0.70, body);
    block(0, -0.35, kind === 'sweater' ? 0.93 : 0.60, 0.35, accent);
  } else {
    // Flour sacks, cider jugs, wine bottles and Sunleaf jars.
    const bottle = kind === 'wine' || kind === 'cider';
    const h = bottle ? 1.35 : 1.05;
    block(0, 0.35, bottle ? 0.6 : 0.85, h, body);
    block(0, 0.35 - h, bottle ? 0.32 : 0.52, bottle ? 0.58 : 0.32, accent);
  }
}

function drawCargoItem(ctx, item, viewport, palette, lowPoly = false) {
  const [sx, sy] = viewport.project(item.pt);
  const r = Math.max(2.1, viewport.scale * (item.r || 0.14));
  const ink = palette.ink;
  ctx.save();
  ctx.translate(sx, sy);

  if (lowPoly || item.goodId) {
    // Low-Poly Square Cube Design for ALL Wooden Harvest Cart & Roadside Farmstand goods!
    const lw = Math.min(0.68, 0.48 + r * 0.03);
    const colors = item.goodId && harvestColors(palette, item.crateKind);
    if (item.kind === 'pumpkin') {
      const pCols = colors || ['#e87d2c', '#f2e0bd', '#88a878'];
      const col = pCols[(item.variant || 0) % pCols.length];
      drawIsoCube(ctx, 0, r * 0.42, r * 1.12, r * 0.62, r * 1.15, col, lw);
      // Cute square green stem block on top!
      drawIsoCube(ctx, 0, -r * 0.75, r * 0.28, r * 0.16, r * 0.46, '#3b6633', lw * 0.9);
    } else if (item.kind === 'milk_churn') {
      // Crisp blocky square tin dairy churn + cream lid + metallic top handle!
      const [tin, lid] = colors || harvestColors(palette, 'milk');
      drawIsoCube(ctx, 0, r * 0.35, r * 0.78, r * 0.44, r * 1.48, tin, lw);
      drawIsoCube(ctx, 0, -r * 1.12, r * 0.62, r * 0.35, r * 0.34, lid, lw);
      drawIsoCube(ctx, 0, -r * 1.46, r * 0.24, r * 0.14, r * 0.22, '#9eb4bf', lw * 0.9);
    } else if (item.kind === 'cheese_wheel') {
      // Warm golden artisan farmstead cheese wheel with pale cream wax top!
      drawIsoCube(ctx, 0, r * 0.38, r * 1.05, r * 0.60, r * 0.64, '#ecc048', lw);
      drawIsoCube(ctx, 0, -r * 0.24, r * 0.96, r * 0.54, r * 0.16, '#fae8a6', lw * 0.85);
    } else if (item.kind === 'grape_bunch') {
      const gCols = colors || harvestColors(palette, 'grapes');
      const col = gCols[(item.variant || 0) % gCols.length];
      drawIsoCube(ctx, -r * 0.26, r * 0.36, r * 0.58, r * 0.34, r * 0.58, col, lw);
      drawIsoCube(ctx, r * 0.28, r * 0.32, r * 0.58, r * 0.34, r * 0.58, col, lw);
      drawIsoCube(ctx, 0, -r * 0.14, r * 0.66, r * 0.38, r * 0.54, col, lw);
      drawIsoCube(ctx, 0, -r * 0.68, r * 0.42, r * 0.24, r * 0.22, '#4d8a3c', lw * 0.85);
    } else if (item.kind === 'produce') {
      const v = (item.variant || 0) % 3;
      if (v === 0) {
        // Crisp leafy garden cabbage
        drawIsoCube(ctx, 0, r * 0.36, r * 0.96, r * 0.56, r * 0.86, palette.crops.cabbage[1], lw);
        drawIsoCube(ctx, 0, -r * 0.48, r * 0.66, r * 0.38, r * 0.22, '#a7d688', lw * 0.85);
      } else if (v === 1) {
        // Bright heirloom carrot + green leafy top
        drawIsoCube(ctx, 0, r * 0.38, r * 0.72, r * 0.42, r * 0.92, palette.crops.carrotOrange, lw);
        drawIsoCube(ctx, 0, -r * 0.54, r * 0.46, r * 0.26, r * 0.38, '#4d9242', lw * 0.85);
      } else {
        // Golden harvest squash
        drawIsoCube(ctx, 0, r * 0.38, r * 0.92, r * 0.52, r * 0.84, '#e89d38', lw);
        drawIsoCube(ctx, 0, -r * 0.46, r * 0.26, r * 0.15, r * 0.28, '#4a7536', lw * 0.85);
      }
    } else if (item.kind === 'honey_jar') {
      // Blocky golden square glass honey jar + square cream cloth cap!
      const [honey, lid] = colors || harvestColors(palette, 'honey');
      drawIsoCube(ctx, 0, r * 0.32, r * 0.80, r * 0.46, r * 1.18, honey, lw);
      drawIsoCube(ctx, 0, -r * 0.86, r * 0.86, r * 0.48, r * 0.34, lid, lw);
    } else if (item.kind === 'flower_bunch') {
      const fCols = colors || [palette.crops.sunflower[1], palette.crops.lavender[1], palette.crops.poppy[1], '#f48ab0'];
      const col = fCols[(item.variant || 0) % fCols.length];
      drawIsoCube(ctx, 0, r * 0.45, r * 0.92, r * 0.52, r * 0.65, '#4c944c', lw);
      drawIsoCube(ctx, 0, -r * 0.14, r * 0.78, r * 0.45, r * 0.72, col, lw);
      // Tiny bright gold square pollen center
      drawIsoCube(ctx, 0, -r * 0.82, r * 0.26, r * 0.15, r * 0.20, '#ffd859', lw * 0.8);
    } else if (item.kind === 'mushroom') {
      const mCols = colors || harvestColors(palette, 'mushrooms');
      const col = mCols[(item.variant || 0) % mCols.length];
      drawIsoCube(ctx, 0, r * 0.48, r * 0.44, r * 0.26, r * 0.68, '#f2e8d5', lw);
      drawIsoCube(ctx, 0, -r * 0.12, r * 1.02, r * 0.56, r * 0.62, col, lw);
      if ((item.variant || 0) % 3 === 0) {
        // Tiny square white toadstool spot on red mushroom caps!
        drawIsoCube(ctx, -r * 0.18, -r * 0.74, r * 0.22, r * 0.13, r * 0.12, '#fff8f0', lw * 0.75);
      }
    } else if (item.kind === 'berry') {
      drawIsoCube(ctx, 0, r * 0.36, r * 0.88, r * 0.50, r * 0.88, palette.crops.berry[1], lw);
    } else if (item.goodId && item.kind !== 'apple') {
      drawStandSpecialty(ctx, item.kind, colors || palette.wood, r, lw);
    } else {
      // Crisp 3D Low-Poly Square Apple Cube + tiny square stem!
      const apples = colors || palette.apples;
      const col = apples[(item.variant || 0) % apples.length];
      drawIsoCube(ctx, 0, r * 0.38, r * 0.94, r * 0.54, r * 0.96, col, lw);
      drawIsoCube(ctx, 0, -r * 0.58, r * 0.22, r * 0.13, r * 0.26, '#4d7a36', lw * 0.8);
    }
    ctx.restore();
    return;
  }

  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.85;

  if (item.kind === 'pumpkin') {
    const pCols = ['#e87d2c', '#f2e0bd', '#88a878'];
    ctx.fillStyle = pCols[(item.variant || 0) % pCols.length];
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.15, r * 0.90, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Little curved green stem
    ctx.strokeStyle = '#3b6633';
    ctx.lineWidth = Math.max(1.2, r * 0.25);
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.72);
    ctx.lineTo(r * 0.24, -r * 1.18);
    ctx.stroke();
  } else if (item.kind === 'milk_churn') {
    // Gleaming tin dairy churn with rounded shoulders & lid
    ctx.fillStyle = '#d4e0e6';
    ctx.beginPath();
    ctx.roundRect(-r * 0.75, -r * 1.25, r * 1.5, r * 1.55, r * 0.35);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f5fafc';
    ctx.fillRect(-r * 0.45, -r * 1.05, r * 0.32, r * 1.15);
    ctx.fillStyle = '#fff9e6';
    ctx.beginPath();
    ctx.ellipse(0, -r * 1.25, r * 0.65, r * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (item.kind === 'honey_jar') {
    // Golden glass honey pot with cream cloth cap
    ctx.fillStyle = '#ebb038';
    ctx.beginPath();
    ctx.roundRect(-r * 0.78, -r * 1.0, r * 1.56, r * 1.25, r * 0.42);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#faf0d7';
    ctx.beginPath();
    ctx.ellipse(0, -r * 1.02, r * 0.82, r * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (item.kind === 'flower_bunch') {
    const fCols = [palette.crops.sunflower[1], palette.crops.lavender[1], palette.crops.poppy[1], '#f48ab0'];
    ctx.fillStyle = '#4c944c';
    ctx.beginPath();
    ctx.arc(0, r * 0.25, r * 0.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = fCols[(item.variant || 0) % fCols.length];
    ctx.beginPath();
    ctx.arc(0, -r * 0.15, r * 0.85, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (item.kind === 'mushroom') {
    const mCols = [palette.crops.mushroomRed[1], palette.crops.mushroomGold[1], palette.crops.mushroomGlow[1]];
    ctx.fillStyle = '#f2e8d5';
    ctx.fillRect(-r * 0.35, -r * 0.2, r * 0.7, r * 0.65);
    ctx.fillStyle = mCols[(item.variant || 0) % mCols.length];
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.22, r * 1.05, r * 0.65, 0, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (item.kind === 'berry') {
    ctx.fillStyle = palette.crops.berry[1];
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillStyle = palette.apples[(item.variant || 0) % palette.apples.length];
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

export function drawProjectedMesh(
  ctx,
  finalizedMesh,
  viewport,
  palette,
  night,
  timeSec = 0,
  extraSmoke = false,
  lowPoly = false
) {
  const ww = finalizedMesh.waterwheel;
  const wheelNormal = ww ? [Math.cos(ww.heading), Math.sin(ww.heading), 0] : null;
  const wheelInFront = ww ? dot3(wheelNormal, TOWARD_CAMERA) >= -0.02 : false;

  // When the waterwheel sits on the far/back side of the mill (e.g. 180° N), draw it BEHIND the millhouse!
  const wheelTime = extraSmoke ? timeSec * 1.85 : timeSec;
  if (ww && !wheelInFront) {
    drawWaterwheel(ctx, ww, viewport, palette, wheelTime);
  }

  // Split cart spoked wheels by camera depth so the far-side wheel NEVER draws through the wooden wagon!
  const farWheels = [];
  const nearWheels = [];
  if (finalizedMesh.wheels && finalizedMesh.wheels.length) {
    const centerDepth = dot3([finalizedMesh.origin[0], finalizedMesh.origin[1], 0.44], TOWARD_CAMERA);
    for (const wItem of finalizedMesh.wheels) {
      const wPt = Array.isArray(wItem) ? wItem : wItem.pt;
      if (dot3(wPt, TOWARD_CAMERA) < centerDepth) farWheels.push(wItem);
      else nearWheels.push(wItem);
    }
  }
  for (const wItem of farWheels) drawSpokedWheel(ctx, wItem, viewport, palette, lowPoly);

  const roofStyle = finalizedMesh.roofStyle || 'slate';
  const barnStyle = finalizedMesh.barnStyle || 'red';
  const awningStyle = finalizedMesh.awningStyle || 'red';

  const hasInteriorPlants = finalizedMesh.interiorPlants && finalizedMesh.interiorPlants.length > 0;
  const hasUnderAwningCargo = finalizedMesh.cargoUnderAwning && finalizedMesh.cargoItems?.length > 0;
  let drewInteriorPlants = false;
  let drewAwningCargo = false;

  const drawSortedCargo = () => {
    const sorted = finalizedMesh.cargoItems
      .slice()
      .sort((a, b) => dot3(a.pt, TOWARD_CAMERA) - dot3(b.pt, TOWARD_CAMERA));
    for (const item of sorted) drawCargoItem(ctx, item, viewport, palette, lowPoly);
  };

  // Defer camera-near canopy posts (`canopy-post-front`) to draw IN FRONT of counter goods,
  // and overhead market canopy faces (`awning-stripe`) to draw cleanly ABOVE all posts & goods!
  // Cottage cloth: only defer when the porch faces the camera. At 180°/270° the roof must
  // stay above the awning, so those headings keep the cloth in normal depth order.
  const porchFacing = headingTowardCamera(finalizedMesh.heading);
  const hasCottagePorch = Boolean(finalizedMesh.porchRoofAnchor);
  const porchNear = hasCottagePorch && porchFacing > PORCH_CAMERA_NEAR;
  const porchSide = hasCottagePorch && !porchNear && porchFacing > PORCH_CAMERA_SIDE;
  const frontPostFaces = [];
  const canopyFaces = [];
  const porchRoofFaces = [];
  const porchChimneyFaces = [];
  const isCottageRoofFace = (face) => face.material === 'roof' || face.detail === 'roof-ridge';
  const isCottageChimneyFace = (face) => face.detail === 'chimney';

  for (const face of finalizedMesh.visibleFaces) {
    if (
      face.material === 'awning-stripe' ||
      (face.material === 'awning' && (!hasCottagePorch || porchNear || porchSide))
    ) {
      canopyFaces.push(face);
      continue;
    }
    if (porchSide && isCottageRoofFace(face)) {
      porchRoofFaces.push(face);
      continue;
    }
    if (porchSide && isCottageChimneyFace(face)) {
      porchChimneyFaces.push(face);
      continue;
    }
    if (face.detail === 'canopy-post-front') {
      frontPostFaces.push(face);
      continue;
    }

    // Draw potted greenhouse botanicals right AFTER opaque benches and BEFORE translucent glass panes!
    if (
      hasInteriorPlants &&
      !drewInteriorPlants &&
      (face.material === 'glass-wall' || face.material === 'glass-roof')
    ) {
      const sortedPlants = finalizedMesh.interiorPlants
        .slice()
        .sort((a, b) => dot3(a.pt, TOWARD_CAMERA) - dot3(b.pt, TOWARD_CAMERA));
      for (const pl of sortedPlants) drawInteriorPlant(ctx, pl, viewport, palette, lowPoly);
      drewInteriorPlants = true;
    }

    paintFace(ctx, face, palette, night, roofStyle, barnStyle, awningStyle, lowPoly, Boolean(extraSmoke));
  }

  if (hasInteriorPlants && !drewInteriorPlants) {
    for (const pl of finalizedMesh.interiorPlants) drawInteriorPlant(ctx, pl, viewport, palette, lowPoly);
  }

  // Draw cart / farmstand cargo AFTER back posts & counter, BEFORE front canopy posts & awning!
  if (finalizedMesh.cargoItems && finalizedMesh.cargoItems.length) {
    drawSortedCargo();
    drewAwningCargo = true;
  }

  for (const face of frontPostFaces) {
    paintFace(ctx, face, palette, night, roofStyle, barnStyle, awningStyle, lowPoly, Boolean(extraSmoke));
  }

  for (const face of canopyFaces) {
    paintFace(ctx, face, palette, night, roofStyle, barnStyle, awningStyle, lowPoly, Boolean(extraSmoke));
  }
  for (const face of porchRoofFaces) {
    paintFace(ctx, face, palette, night, roofStyle, barnStyle, awningStyle, lowPoly, Boolean(extraSmoke));
  }
  for (const face of porchChimneyFaces) {
    paintFace(ctx, face, palette, night, roofStyle, barnStyle, awningStyle, lowPoly, Boolean(extraSmoke));
  }

  // When the waterwheel sits on the camera-facing side of the mill (e.g. 0° S / 90° W), draw it IN FRONT!
  if (ww && wheelInFront) {
    drawWaterwheel(ctx, ww, viewport, palette, wheelTime);
  }
  // Near-side spoked cart wheels
  for (const wItem of nearWheels) drawSpokedWheel(ctx, wItem, viewport, palette, lowPoly);
  // Harvest contents inside crate, cart, or farmstand (apples, produce, or cut flower blooms)
  if (finalizedMesh.apples.length) {
    const r = Math.max(2.1, viewport.scale * 0.14);
    const kind = finalizedMesh.crateKind || 'apples';
    const colors =
      kind === 'flowers'
        ? [palette.crops.sunflower[1], palette.crops.lavender[1], palette.crops.poppy[1], palette.crops.daisy[1]]
        : kind === 'produce'
        ? [palette.crops.pumpkin[1], palette.crops.cabbage[1], palette.crops.carrotOrange]
        : kind === 'grapes'
        ? [palette.crops.grape[1], palette.crops.grape[2], palette.crops.cabbage[1]]
        : kind === 'mushrooms'
        ? [palette.crops.mushroomRed[1], palette.crops.mushroomGold[1], palette.crops.mushroomGlow[1]]
        : kind === 'milk'
        ? ['#fffcf2', '#dcecf2', '#f7e5b4']
        : kind === 'pumpkins'
        ? [palette.crops.pumpkin[1], palette.crops.pumpkin[2], palette.crops.berry[1]]
        : palette.apples;
    const originDepth = finalizedMesh.frontApplesOnly
      ? dot3([finalizedMesh.origin[0], finalizedMesh.origin[1], 0.5], TOWARD_CAMERA)
      : -Infinity;
    finalizedMesh.apples.forEach((pt, idx) => {
      if (finalizedMesh.frontApplesOnly && dot3(pt, TOWARD_CAMERA) < originDepth) return;
      const [sx, sy] = viewport.project(pt);
      const col = colors[idx % colors.length];
      if (lowPoly) {
        drawIsoCube(ctx, sx, sy + r * 0.36, r * 0.92, r * 0.52, r * 0.92, col, Math.min(0.65, 0.45 + r * 0.03));
      } else {
        ctx.fillStyle = col;
        ctx.strokeStyle = palette.ink;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    });
  }
  // Soft drifting chimney smoke puffs (warmer & fuller when a farmer is cozily indoors OR in crisp winter cold!)
  if (finalizedMesh.smokeOrigin) {
    const [sx, sy] = viewport.project(finalizedMesh.smokeOrigin);
    const cozyFire = extraSmoke || !!palette.snowy || !!palette.roofSnow;
    const puffCount = cozyFire ? 7 : 4;
    ctx.save();
    for (let i = 0; i < puffCount; i++) {
      const cycle = ((timeSec * (cozyFire ? 0.24 : 0.22) + i / puffCount) % 1);
      const px = sx + Math.sin(cycle * 5 + i) * 6 + cycle * 16;
      const py = sy - cycle * (cozyFire ? 56 : 44);
      const rad = (cozyFire ? 5.6 : 4.5) + cycle * (cozyFire ? 11.5 : 10.5);
      ctx.globalAlpha = Math.sin(cycle * Math.PI) * (night ? (cozyFire ? 0.48 : 0.35) : (cozyFire ? 0.72 : 0.55));
      ctx.fillStyle = cozyFire ? '#fbf6eb' : '#f5faf5';
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
