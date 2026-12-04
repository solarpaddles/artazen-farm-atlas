/**
 * Experimental 3D Sprite-Stack Flora Green (100% Pure Canvas 2D — zero WebGL / zero PNGs).
 *
 * Synthesizes three iconic pure-code animation techniques researched for Artazen Farm Atlas:
 * 1. Loktar's Sprite Stack Animation (`stack.js` + `rig.js`):
 *    - Procedural pixel-art slice strips with baked 3-tone shading ([shade, side, top])
 *    - `drawImage` bottom-to-top height-sorted stacking at Artazen's exact 40° camera pitch
 *    - True 360° continuous turning (never snaps to 4 angles!)
 *    - Distance-driven gait + world-planted feet + analytic two-bone IK (zero foot sliding!)
 * 2. Karim Maaloul's *Run Bunny Run* & *The Aviator*:
 *    - Faceted tactile 3-tone charm bridging cozy illustration & crisp pixel art
 *    - Parameterized phase offsets: hips/shoulders counter-twist, phase-lagged head bob,
 *      staggered bouncy curl cluster & fluttering bandana bow tails
 * 3. Julia Miocene's *Pigeons* (*Invisible Friends* rhythm):
 *    - Clean readable color-blocked shapes, lively eye blink, independent secondary motion,
 *      and warm Artazen silhouette readability across every zoom level.
 */

const TAU = Math.PI * 2;
// Storybook front-readable 28° isometric tilt: clearly shows eyes, face, bib daisy & bending knees
// while preserving crisp 3D depth on the ground plane!
const PITCH_RAD = (28 * Math.PI) / 180;
const YS = Math.sin(PITCH_RAD);
const COS_PITCH = Math.cos(PITCH_RAD);

// Three-tone faceted materials: [side in shade, sunlit side, bright top]
const MATERIALS = {
  skin:      ['#9f5a32', '#cf8250', '#eca776'],
  cheek:     ['#c45743', '#df705a', '#f08e7a'],
  eye:       ['#1a0d07', '#2b160d', '#3e2114'],
  glint:     ['#e8dfd3', '#faf3e8', '#ffffff'],
  hair:      ['#3b180a', '#643016', '#944f22'],
  curlHi:    ['#7d3e1a', '#a95f2a', '#d18240'],
  bandana:   ['#123d42', '#1f666b', '#369396'],
  leaf:      ['#8f9748', '#b7be68', '#dfe38e'],
  shirt:     ['#b9a48d', '#e4d5c0', '#fbf3e5'],
  overall:   ['#304020', '#4f6535', '#718a4d'],
  daisy:     ['#d8cfc0', '#f5efe2', '#ffffff'],
  daisyGold: ['#c8881e', '#ebb234', '#ffdc6b'],
  glove:     ['#7d4c24', '#b1733b', '#d99a5b'],
  brass:     ['#744c16', '#b7812a', '#ebb84f'],
  flame:     ['#ff9c2c', '#ffd45e', '#fffbe0'],
  boot:      ['#482311', '#733e1f', '#9c5a30'],
  sole:      ['#24120a', '#351c10', '#4a2817'],
  earring:   ['#b88222', '#e8b33c', '#ffe27c'],
  sock:      ['#c9bca6', '#e8dfd0', '#f8f2e8'],
};

const ell = (x, y, rx, ry) => (x * x) / (rx * rx) + (y * y) / (ry * ry) <= 1;

// Procedural pixel-art slice definitions for Flora Green (cozy Artazen big-head proportions!)
// +x = forward, +y = character's right, +z = upward
const FLORA_PARTS = [
  {
    name: 'head',
    w: 15,
    h: 16,
    layers: 12,
    fn(x, y, z) {
      // Cozy rounded Artazen storybook head (centered at x=0, y=0, z=5.5)
      const zc = z + 0.5 - 5.5;
      const rx = 4.7, ry = 5.1, rz = 5.4;
      const headDist = (x * x) / (rx * rx) + (y * y) / (ry * ry) + (zc * zc) / (rz * rz);

      // Sculpted ears + gold flower earring studs on sides (|y| around 4.9..6.1)
      if (z >= 3 && z <= 5 && x > -1.3 && x < 1.1 && Math.abs(y) >= 4.7 && Math.abs(y) <= 6.1) {
        if (z === 3 && Math.abs(y) >= 5.1) return 'earring';
        return 'skin';
      }

      // Lush scalloped chestnut curls framing sides & cascading down back!
      const inBackArc = x < 1.3 && z >= 0 && z <= 8;
      if (inBackArc) {
        const ang = Math.atan2(y, x);
        const scallop = 0.75 * Math.sin(ang * 5 + z * 0.55);
        const curlRx = 5.8 + (z <= 3 ? 0.45 : 0) + scallop * 0.4;
        const curlRy = 6.4 + (z <= 4 ? 0.5 : -0.3) + scallop * 0.45;
        const cDist = ((x + 1.0) * (x + 1.0)) / (curlRx * curlRx) + (y * y) / (curlRy * curlRy);
        if (cDist <= 1 && headDist > 0.9 && (x < 0.4 || Math.abs(y) > 3.8)) {
          const wave = Math.sin(y * 0.9 + z * 0.9 + x * 0.5);
          if (wave > 0.46 && z >= 2 && z <= 7) return 'curlHi';
          return 'hair';
        }
      }

      if (headDist > 1.0) return null;

      // Teal botanical bandana wrapping crown higher over forehead so face & eyes read brightly!
      const bandanaCut = 7.9 - x * 0.34;
      if (z >= bandanaCut) {
        const onSideVine = Math.abs(z - (bandanaCut + 1.1)) < 0.8 && Math.abs(y) > 1.3 && x > -3.2 && x < 3.9;
        if (onSideVine && ((Math.round(x + y) & 1) === 0)) return 'leaf';
        return 'bandana';
      }

      // Warm chestnut parted bangs sweeping over upper brow
      if (z >= 7 && x > 0.8 && Math.abs(y) > 1.3) {
        return Math.abs(y) > 2.8 && z === 7 ? 'curlHi' : 'hair';
      }
      if (x < -1.1) {
        return Math.sin(y * 0.9 + z * 0.8) > 0.55 ? 'curlHi' : 'hair';
      }

      // Expressive front face: crisp eyes + white specular glint + rosy cheeks!
      if (x > 2.1) {
        const ay = Math.abs(y);
        // Eyes (z = 4..6, |y| = 1.3..3.0)
        if (z >= 4 && z <= 6 && ay >= 1.3 && ay <= 3.0) {
          if (z === 6 && ay >= 1.9 && ay <= 2.6) return 'glint';
          return 'eye';
        }
        // Soft rosy cheeks (z = 2..3, |y| = 2.4..4.2)
        if (z >= 2 && z <= 3 && ay >= 2.4 && ay <= 4.2) {
          return 'cheek';
        }
      }

      return 'skin';
    },
  },
  {
    // Phase-lagged bouncy back curl cluster (Karim Maaloul / Aviator hair motion!)
    name: 'hairTail',
    w: 6,
    h: 10,
    layers: 4,
    fn(x, y, z) {
      const lobe = 0.55 * Math.cos(y * 1.15 + z * 0.7);
      if (!ell(x, y, 2.2 + lobe * 0.35, 4.1 - z * 0.3 + lobe * 0.35)) return null;
      return Math.sin(y * 0.9 + z * 1.1) > 0.45 ? 'curlHi' : 'hair';
    },
  },
  {
    // Phase-lagged fluttering teal bandana bow knot & twin tails!
    name: 'bandanaBow',
    w: 7,
    h: 9,
    layers: 3,
    fn(x, y, z) {
      // Center knot
      if (ell(x - 1.2, y, 1.4, 1.5) && z >= 1) return 'bandana';
      // Twin fluttering tails fanning backward (-x)
      const tailY = Math.abs(y) - (1.2 + Math.max(0, -x) * 0.65);
      if (x < 0.8 && x > -3.1 && Math.abs(tailY) < 1.25 && z <= 1) {
        return x < -1.5 && z === 1 ? 'leaf' : 'bandana';
      }
      return null;
    },
  },
  {
    name: 'torso',
    w: 11,
    h: 13,
    layers: 9,
    fn(x, y, z) {
      // Neck collar at very top
      if (z === 8) return ell(x, y, 2.1, 2.3) ? 'shirt' : null;

      // Tucked suede work glove hanging from right hip pocket (+y side, z = 0..3)
      if (z <= 3 && y > 3.6 && y < 5.6 && x > -1.3 && x < 1.8) {
        return 'glove';
      }

      // Rounded overalls + cream blouse silhouette
      const rx = z >= 6 ? 3.2 : z <= 2 ? 3.6 : 3.4;
      const ry = z >= 6 ? 5.1 : z <= 2 ? 4.7 : 4.5;
      if (!ell(x, y, rx, ry)) return null;

      // Lower pelvis & hips (solid sage overalls + back pockets)
      if (z <= 2) {
        if (x < -2.3 && Math.abs(y) > 0.7 && Math.abs(y) < 3.4 && z === 1) return 'overall';
        return 'overall';
      }

      // Mid waist & front bib + cream rolled-sleeve shirt sides
      if (z <= 6) {
        // Cream blouse wraps sides & upper back
        const onFrontBib = x > 0.8 && Math.abs(y) < 3.0;
        const onBackBib = x < -0.8 && Math.abs(y) < 2.8 && z <= 5;
        if (onFrontBib) {
          // Signature white & gold bib daisy on left chest (y < 0)!
          if (x > 2.0 && z >= 4 && z <= 6 && y <= -0.4 && y >= -2.5) {
            if (z === 5 && y <= -1.0 && y >= -1.9) return 'daisyGold';
            return 'daisy';
          }
          // Brass bib buttons at z=6
          if (z === 6 && x > 1.7 && Math.abs(Math.abs(y) - 2.1) < 0.7) return 'brass';
          return 'overall';
        }
        if (onBackBib) return 'overall';
        return z <= 3 ? 'overall' : 'shirt';
      }

      // Upper shoulders (z = 7): cream shirt + sage overall straps!
      if (Math.abs(Math.abs(y) - 2.1) < 0.95 && x > -2.4 && x < 2.6) {
        return 'overall';
      }
      return 'shirt';
    },
  },
  // Limb discs & boots
  { name: 'sleeve',  w: 6, h: 6, layers: 1, fn: (x, y) => (ell(x, y, 2.3, 2.3) ? 'shirt' : null) },
  { name: 'forearm', w: 5, h: 5, layers: 1, fn: (x, y) => (ell(x, y, 1.55, 1.55) ? 'skin' : null) },
  { name: 'hand',    w: 5, h: 5, layers: 1, fn: (x, y) => (ell(x, y, 1.65, 1.65) ? 'skin' : null) },
  { name: 'thigh',   w: 6, h: 6, layers: 1, fn: (x, y) => (ell(x, y, 2.35, 2.35) ? 'overall' : null) },
  { name: 'shin',    w: 5, h: 5, layers: 1, fn: (x, y) => (ell(x, y, 2.0, 2.0) ? 'overall' : null) },
  { name: 'cuff',    w: 6, h: 6, layers: 1, fn: (x, y) => (ell(x, y, 2.25, 2.25) ? 'overall' : null) },
  {
    name: 'boot',
    w: 7,
    h: 5,
    layers: 3,
    fn(x, y, z) {
      if (Math.abs(y) > 1.95) return null;
      if (z === 0) return x > -2.5 && x < 3.2 ? 'sole' : null;
      if (z === 1) return x > -2.3 && x < 2.9 ? 'boot' : null;
      return x > -2.1 && x < 1.3 ? (x < -1.1 ? 'sock' : 'boot') : null;
    },
  },
  {
    // Glowing brass dusk lantern (bottom base -> warm flame glass -> brass cap!)
    name: 'lantern',
    w: 6,
    h: 6,
    layers: 6,
    fn(x, y, z) {
      if (z === 0 || z === 4) return ell(x, y, 2.4, 2.4) ? 'brass' : null;
      if (z === 5) return ell(x, y, 1.4, 1.4) ? 'brass' : null;
      // Glowing glass chamber (z = 1..3) with brass corner ribs
      if (!ell(x, y, 2.1, 2.1)) return null;
      if (Math.abs(x) > 1.35 && Math.abs(y) > 1.35) return 'brass';
      return 'flame';
    },
  },
];

// --- Rig Configuration (Cozy Artazen proportions in art-pixel units!) ---
export const FLORA_STACK_RIG = {
  thigh: 4.8,
  shin: 4.8,
  ankle: 1.5,
  hipHalf: 2.3,
  kneeHint: 1,        // knees bend forward
  standHip: 9.0,      // cozy Artazen leg height (big head + snug legs!)
  stride: 14.5,       // ground covered in art-pixels per 2-step cycle
  duty: 0.58,         // 58% stance (grounded, zero sliding!)
  lift: 2.2,          // brisk storybook foot lift
  bob: 0.42,          // double-bounce hip weight
  twist: 0.17,        // hips/shoulders counter-twist
  spine: 7.4,         // pelvis to shoulders
  arms: true,
  shoulderHalf: 5.5,
  upperArm: 3.6,
  foreArm: 3.6,
  armSwing: 0.52,
};

// --- Cached Offscreen Slice Strips ---
let cachedArt = null;

function parseHex(hex) {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function buildPartCanvas(part) {
  const { w, h, layers, fn } = part;
  // 1px transparent gutter around each slice cell prevents Canvas2D rotated drawImage
  // from ever sampling an adjacent slice pixel at arbitrary 360° angles!
  const pad = 1;
  const strideX = w + pad * 2;
  const cellH = h + pad * 2;
  const W = strideX * layers;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = cellH;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(W, cellH);
  const px = img.data;

  const at = (x, y, z) => {
    if (x < 0 || y < 0 || x >= w || y >= h || z < 0 || z >= layers) return null;
    return fn(x + 0.5 - w / 2, y + 0.5 - h / 2, z);
  };

  for (let z = 0; z < layers; z++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const m = at(x, y, z);
        if (!m) continue;
        const mat = MATERIALS[m];
        // Loktar's 3-tone faceted auto-shading:
        // exposed top pixel -> bright top tone (2)
        // lower side pixel -> deep shade (0), upper side -> sunlit side (1)
        const exposedTop = !at(x, y, z + 1);
        const tone = exposedTop ? 2 : z < layers / 3 ? 0 : 1;
        const [r, g, b] = parseHex(mat[tone]);
        const j = ((y + pad) * W + z * strideX + x + pad) * 4;
        px[j] = r;
        px[j + 1] = g;
        px[j + 2] = b;
        px[j + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  // Dark silhouette copy used under slices in Spread view (Loktar's signature visual!)
  const dark = document.createElement('canvas');
  dark.width = W;
  dark.height = cellH;
  const dctx = dark.getContext('2d');
  dctx.drawImage(c, 0, 0);
  dctx.globalCompositeOperation = 'source-in';
  dctx.fillStyle = '#1b110c';
  dctx.fillRect(0, 0, W, cellH);

  return { name: part.name, img: c, dark, cw: w, ch: h, strideX, pad, n: layers };
}

function getFloraArt() {
  if (cachedArt) return cachedArt;
  if (typeof document === 'undefined') return null;
  const out = {};
  for (const p of FLORA_PARTS) {
    out[p.name] = buildPartCanvas(p);
  }
  cachedArt = out;
  return out;
}

// --- Analytic Two-Bone IK & Distance-Driven Gait (from Loktar's `rig.js`) ---
function smoothstep(t) {
  return t * t * (3 - 2 * t);
}

function lerpAngle(a, b, t) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return a + d * t;
}

export function solveTwoBoneIK(root, target, a, b, hint) {
  let dx = target[0] - root[0];
  let dy = target[1] - root[1];
  let dz = target[2] - root[2];
  const len = Math.hypot(dx, dy, dz) || 1e-6;
  dx /= len;
  dy /= len;
  dz /= len;
  const d = Math.min(Math.max(len, Math.abs(a - b) + 1e-3), a + b - 1e-3);
  const cosA = (a * a + d * d - b * b) / (2 * a * d);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const along = hint[0] * dx + hint[1] * dy + hint[2] * dz;
  let px = hint[0] - along * dx;
  let py = hint[1] - along * dy;
  let pz = hint[2] - along * dz;
  const pl = Math.hypot(px, py, pz);
  if (pl < 1e-6) {
    px = 0;
    py = 0;
    pz = 1;
  } else {
    px /= pl;
    py /= pl;
    pz /= pl;
  }
  return [
    root[0] + dx * a * cosA + px * a * sinA,
    root[1] + dy * a * cosA + py * a * sinA,
    root[2] + dz * a * cosA + pz * a * sinA,
  ];
}

function hipGround(w, i, h) {
  const side = i ? 1 : -1;
  return [w.x - Math.sin(h) * side * w.c.hipHalf, w.y + Math.cos(h) * side * w.c.hipHalf];
}

export function createFloraWalker(cfg = {}) {
  const c = { ...FLORA_STACK_RIG, ...cfg };
  const w = {
    c,
    x: 0,
    y: 0,
    h: Math.PI / 2,
    dx: 0,
    dy: 1,
    phase: 0,
    hipZ: c.standHip,
    steps: 0,
    feet: [
      { x: 0, y: 0, z: 0, rot: 0, planted: true, fx: 0, fy: 0, frot: 0 },
      { x: 0, y: 0, z: 0, rot: 0, planted: true, fx: 0, fy: 0, frot: 0 },
    ],
  };
  placeFloraWalker(w, 0, 0, Math.PI / 2);
  return w;
}

export function placeFloraWalker(w, x, y, h) {
  w.x = x;
  w.y = y;
  w.h = h;
  w.dx = Math.cos(h);
  w.dy = Math.sin(h);
  w.hipZ = w.c.standHip;
  for (let i = 0; i < 2; i++) {
    const g = hipGround(w, i, h);
    const f = w.feet[i];
    f.x = g[0];
    f.y = g[1];
    f.z = 0;
    f.rot = h;
    f.planted = true;
  }
}

export function stepFloraWalker(w, x, y, h, dt = 1 / 60) {
  const c = w.c;
  const mx = x - w.x;
  const my = y - w.y;
  const dist = Math.hypot(mx, my);
  w.x = x;
  w.y = y;
  w.h = h;
  if (dist > 1e-5) {
    w.dx = mx / dist;
    w.dy = my / dist;
  }
  w.phase = (w.phase + dist / c.stride) % 1;
  const stance = c.duty * c.stride;
  let far = 0;

  for (let i = 0; i < 2; i++) {
    const f = w.feet[i];
    const g = hipGround(w, i, h);
    const p = (w.phase + i * 0.5) % 1;
    if (p < c.duty) {
      if (!f.planted) {
        const ahead = stance / 2 - p * c.stride;
        f.planted = true;
        f.x = g[0] + w.dx * ahead;
        f.y = g[1] + w.dy * ahead;
        f.rot = h;
        w.steps++;
      }
      f.z = 0;
      far = Math.max(far, Math.hypot(f.x - g[0], f.y - g[1]));
    } else {
      if (f.planted) {
        f.planted = false;
        f.fx = f.x;
        f.fy = f.y;
        f.frot = f.rot;
      }
      const u = (p - c.duty) / (1 - c.duty);
      const e = smoothstep(u);
      const ahead = (1 - p) * c.stride + stance / 2;
      f.x = f.fx + (g[0] + w.dx * ahead - f.fx) * e;
      f.y = f.fy + (g[1] + w.dy * ahead - f.fy) * e;
      f.z = c.lift * Math.sin(Math.PI * u);
      f.rot = lerpAngle(f.frot, h, e);
    }
  }

  const reach = c.thigh + c.shin - 0.25;
  const most = c.ankle + Math.sqrt(Math.max(1, reach * reach - far * far));
  const want = Math.min(c.standHip, most);
  w.hipZ += (want - w.hipZ) * Math.min(1, dt * 14);
  if (w.hipZ > most) w.hipZ = most;
}

/**
 * Compute deterministic treadmill-free pose (for Workbench or instant replay)
 * OR full world-planted pose from a stepped walker!
 */
function buildPose(w, moving = true, timeSec = 0) {
  const c = w.c;
  const ph = w.phase * TAU;
  const fwd = [Math.cos(w.h), Math.sin(w.h), 0];
  const amp = moving ? 1 : 0;

  // Counter-twisting hips & shoulders + Run-Bunny-Run phase-offset head/hair/bow secondary motion!
  const twist = c.twist * Math.cos(ph) * amp;
  const hipsAngle = w.h + twist;
  const shouldersAngle = w.h - twist * 1.25;
  const breath = Math.sin(timeSec * 2.1) * 0.18;
  const pz = w.hipZ - c.bob * Math.cos(2 * ph) * amp + breath * (1 - amp);

  // Phase-lagged head yaw & bounce (Karim Maaloul `headCycleOffset: -PI/2`)
  const headYaw = w.h + 0.08 * Math.sin(ph - Math.PI * 0.45) * amp + Math.sin(timeSec * 1.1) * 0.03 * (1 - amp);
  const headBobLag = -0.32 * Math.cos(2 * ph - 0.85) * amp;
  // Staggered bounce for lush back curls & fluttering bandana bow (The Aviator!)
  const curlLagZ = 0.42 * Math.sin(2 * ph - 1.35) * amp;
  const bowWag = 0.24 * Math.sin(ph - 0.75) * amp + Math.sin(timeSec * 2.4) * 0.06;

  const P = {
    x: w.x,
    y: w.y,
    heading: w.h,
    phase: w.phase,
    pelvis: [w.x, w.y, pz],
    top: [w.x, w.y, pz + c.spine],
    hipsAngle,
    shouldersAngle,
    headYaw,
    headBobLag,
    curlLagZ,
    bowWag,
    legs: [],
    arms: [],
  };

  for (let i = 0; i < 2; i++) {
    const side = i ? 1 : -1; // i=0: left (-1), i=1: right (+1, holds lantern!)
    const f = w.feet[i];
    const hip = [w.x - Math.sin(hipsAngle) * side * c.hipHalf, w.y + Math.cos(hipsAngle) * side * c.hipHalf, pz];
    const ankle = [f.x, f.y, f.z + c.ankle];
    P.legs.push({
      hip,
      knee: solveTwoBoneIK(hip, ankle, c.thigh, c.shin, [fwd[0] * c.kneeHint, fwd[1] * c.kneeHint, 0]),
      ankle,
      sole: [f.x, f.y, f.z],
      rot: f.rot,
      planted: f.planted,
    });

    const sh = [
      w.x - Math.sin(shouldersAngle) * side * c.shoulderHalf,
      w.y + Math.cos(shouldersAngle) * side * c.shoulderHalf,
      pz + c.spine,
    ];
    // Right arm (i === 1) carries her glowing brass lantern slightly forward & steady;
    // Left arm swings freely against her opposite leg!
    const isLanternArm = i === 1;
    const armAngle = isLanternArm
      ? 0.36 + 0.14 * Math.cos(ph) * amp
      : side * c.armSwing * Math.cos(ph) * amp;
    const L = (c.upperArm + c.foreArm) * (isLanternArm ? 0.88 : 0.92);
    const outX = -Math.sin(shouldersAngle) * side * (isLanternArm ? 1.4 : 0.6);
    const outY = Math.cos(shouldersAngle) * side * (isLanternArm ? 1.4 : 0.6);
    const hand = [
      sh[0] + outX + fwd[0] * Math.sin(armAngle) * L,
      sh[1] + outY + fwd[1] * Math.sin(armAngle) * L,
      sh[2] - Math.cos(armAngle) * L,
    ];
    P.arms.push({
      shoulder: sh,
      elbow: solveTwoBoneIK(sh, hand, c.upperArm, c.foreArm, [-fwd[0], -fwd[1], 0]),
      hand,
      isLanternArm,
    });
  }
  return P;
}

/**
 * Compute an analytic planted-foot pose along a heading given a walkCycle (radians),
 * so Workbench previews & deterministic exports NEVER need mutable global state!
 */
function buildAnalyticPose(heading, walkCycle, walking, timeSec) {
  const c = FLORA_STACK_RIG;
  const w = createFloraWalker();
  const phase = (((walkCycle / TAU) % 1) + 1) % 1;
  w.h = heading;
  w.dx = Math.cos(heading);
  w.dy = Math.sin(heading);
  w.phase = walking ? phase : 0;

  if (!walking) {
    placeFloraWalker(w, 0, 0, heading);
    return buildPose(w, false, timeSec);
  }

  const stance = c.duty * c.stride;
  let far = 0;
  for (let i = 0; i < 2; i++) {
    const f = w.feet[i];
    const g = hipGround(w, i, heading);
    const p = (w.phase + i * 0.5) % 1;
    if (p < c.duty) {
      // Foot is planted: linearly travels from +stance/2 ahead to -stance/2 behind hip!
      const along = stance * 0.5 - p * c.stride;
      f.planted = true;
      f.x = g[0] + w.dx * along;
      f.y = g[1] + w.dy * along;
      f.z = 0;
      f.rot = heading;
      far = Math.max(far, Math.hypot(f.x - g[0], f.y - g[1]));
    } else {
      // Swinging foot arcs smoothly from back (-stance/2) to front (+stance/2)
      const u = (p - c.duty) / (1 - c.duty);
      const e = smoothstep(u);
      const along = -stance * 0.5 + stance * e;
      f.planted = false;
      f.x = g[0] + w.dx * along;
      f.y = g[1] + w.dy * along;
      f.z = c.lift * Math.sin(Math.PI * u);
      f.rot = heading;
    }
  }
  const reach = c.thigh + c.shin - 0.25;
  const most = c.ankle + Math.sqrt(Math.max(1, reach * reach - far * far));
  w.hipZ = Math.min(c.standHip, most);
  return buildPose(w, true, timeSec);
}

// Persistent world-space walkers for live farms (keyed by seed/id so feet genuinely plant on the path!)
const liveWalkers = new Map();

function getWorldSteppedPose(walkerKey, worldScreenX, worldScreenY, heading, pxPerArtPx, walking, timeSec, walkCycle) {
  if (!walkerKey || !walking) {
    return buildAnalyticPose(heading, walkCycle, walking, timeSec);
  }
  const artX = worldScreenX / pxPerArtPx;
  const artY = worldScreenY / (pxPerArtPx * YS);
  let entry = liveWalkers.get(walkerKey);
  if (!entry || Math.hypot(artX - entry.w.x, artY - entry.w.y) > 40 || timeSec < entry.lastT - 0.05) {
    const w = createFloraWalker();
    placeFloraWalker(w, artX, artY, heading);
    entry = { w, lastT: timeSec };
    liveWalkers.set(walkerKey, entry);
  } else {
    const dt = Math.max(1 / 120, Math.min(0.1, timeSec - entry.lastT));
    if (dt > 1e-4) {
      stepFloraWalker(entry.w, artX, artY, heading, dt);
      entry.lastT = timeSec;
    }
  }
  // Return pose translated into local origin (centered at current walker x, y)
  const P = buildPose(entry.w, true, timeSec);
  const bx = P.x;
  const by = P.y;
  P.x = 0;
  P.y = 0;
  P.pelvis = [0, 0, P.pelvis[2]];
  P.top = [0, 0, P.top[2]];
  for (const L of P.legs) {
    L.hip = [L.hip[0] - bx, L.hip[1] - by, L.hip[2]];
    L.knee = [L.knee[0] - bx, L.knee[1] - by, L.knee[2]];
    L.ankle = [L.ankle[0] - bx, L.ankle[1] - by, L.ankle[2]];
    L.sole = [L.sole[0] - bx, L.sole[1] - by, L.sole[2]];
  }
  for (const A of P.arms) {
    A.shoulder = [A.shoulder[0] - bx, A.shoulder[1] - by, A.shoulder[2]];
    A.elbow = [A.elbow[0] - bx, A.elbow[1] - by, A.elbow[2]];
    A.hand = [A.hand[0] - bx, A.hand[1] - by, A.hand[2]];
  }
  return P;
}

// --- Offscreen Scratch Canvas for Optional Warm Artazen Silhouette Outline ---
let scratchCanvas = null;
let silhouetteCanvas = null;

function ensureScratch(w, h) {
  if (!scratchCanvas) scratchCanvas = document.createElement('canvas');
  if (scratchCanvas.width < w || scratchCanvas.height < h) {
    scratchCanvas.width = Math.max(scratchCanvas.width, w);
    scratchCanvas.height = Math.max(scratchCanvas.height, h);
  }
  if (!silhouetteCanvas) silhouetteCanvas = document.createElement('canvas');
  if (silhouetteCanvas.width < w || silhouetteCanvas.height < h) {
    silhouetteCanvas.width = Math.max(silhouetteCanvas.width, w);
    silhouetteCanvas.height = Math.max(silhouetteCanvas.height, h);
  }
}

function drawGroundGlow(ctx, x, y, radius, vScale, alpha) {
  if (alpha <= 0.005 || radius <= 0.5) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, vScale);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  g.addColorStop(0, `rgba(255, 204, 114, ${alpha})`);
  g.addColorStop(0.5, `rgba(244, 160, 74, ${alpha * 0.42})`);
  g.addColorStop(1, 'rgba(244, 160, 74, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
  ctx.restore();
}

/**
 * Main Entry Point: Draw 3D Sprite-Stacked Flora Green anchored at ground foot (sx, sy).
 *
 * Options:
 * - headingRad: continuous 360° screen-space heading (preferred for live farms!)
 * - headingDeg: fallback compass degrees (0° S, 90° W, 180° N, 270° E)
 * - mode: 'stack' (normal) | 'spread' (exploded 3D slices) | 'skeleton' (live IK overlay)
 * - lighting: 'day' | 'golden' | 'moonlit'
 * - walking: boolean
 * - walkCycle: radians (for Workbench / analytic stride)
 * - walkerKey: string (optional live-farm key for real world-planted feet!)
 * - worldScreenPos: [px, py] in un-panned world screen space (for live-farm distance clock)
 * - heightFactor: scale relative to Artazen's `scale` (px/m)
 */
export function drawFloraSpriteStack(ctx, sx, sy, scale, palette, opts = {}) {
  const art = getFloraArt();
  if (!art) return { flame: [sx, sy - scale * 0.45], lanternPower: 0 };

  const {
    headingDeg = 0,
    headingRad = null,
    mode = 'stack',
    lighting = 'day',
    walking = true,
    walkCycle = 0,
    timeSec = 0,
    opacity = 1,
    heightFactor = 1.54,
    outline = true,
    walkerKey = null,
    worldScreenPos = null,
  } = opts;

  const heading = headingRad !== null ? headingRad : ((headingDeg + 90) * Math.PI) / 180;
  const spread = mode === 'spread' ? 0.82 : 0;
  const showSkeleton = mode === 'skeleton';

  // Total stacked character height is ~29 art-pixels (9 hip + 7.4 torso + 12 head)
  const targetHeight = scale * heightFactor;
  const pxPerArt = Math.max(0.75, targetHeight / 28.5);
  const zk = pxPerArt * COS_PITCH;

  const P =
    walkerKey && worldScreenPos
      ? getWorldSteppedPose(walkerKey, worldScreenPos[0], worldScreenPos[1], heading, pxPerArt, walking, timeSec, walkCycle)
      : buildAnalyticPose(heading, walkCycle, walking, timeSec);

  const flamePower = 0.93 + 0.07 * Math.cos(timeSec * 3.8);
  const lightStrength = lighting === 'moonlit' ? 1.0 : lighting === 'golden' ? 0.58 : 0.2;

  // --- Queue all slices (Loktar's painter-sorted height stack!) ---
  const items = [];
  const projectLocal = (x, y, z) => [
    pxPerArt * x,
    pxPerArt * y * YS - z * zk * (1 + 1.15 * spread),
  ];

  const queueSlice = (stack, i, x, y, z, rot, thick = 1) => {
    const px = pxPerArt * x;
    const py = pxPerArt * y * YS;
    const up = z * zk * (1 + 1.15 * spread);
    const rows = Math.max(1, Math.ceil(zk * thick * (1 - 0.78 * spread) - 0.02));
    if (spread > 0) {
      items.push({
        s: stack,
        i,
        x: px,
        y: py - up + Math.max(1.5, pxPerArt * 0.45),
        rot,
        h: up - 0.01,
        yDepth: py,
        n: items.length,
        edge: true,
      });
    }
    for (let k = 0; k < rows; k++) {
      items.push({
        s: stack,
        i,
        x: px,
        y: py - up - k,
        rot,
        h: up + k,
        yDepth: py,
        n: items.length,
        edge: false,
      });
    }
  };

  const queueStack = (stack, x, y, z, rot) => {
    for (let i = 0; i < stack.n; i++) {
      queueSlice(stack, i, x, y, z + i, rot, 1);
    }
  };

  const queueLimb = (stack, a, b, n) => {
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      queueSlice(
        stack,
        0,
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t - 0.5,
        0,
        1
      );
    }
  };

  // 1. Legs (boots + shins + cuffs + thighs via two-bone IK!)
  for (let i = 0; i < 2; i++) {
    const L = P.legs[i];
    queueStack(art.boot, L.sole[0], L.sole[1], L.sole[2], L.rot);
    queueLimb(art.shin, L.ankle, L.knee, 4);
    queueSlice(art.cuff, 0, L.ankle[0], L.ankle[1], L.ankle[2] + 0.7, 0, 1);
    queueLimb(art.thigh, L.knee, L.hip, 4);
  }

  // 2. Arms (rolled cream sleeves -> skin forearms -> hands + swinging brass lantern!)
  let lanternFlameLocal = [0, 0, 12];
  for (let i = 0; i < 2; i++) {
    const A = P.arms[i];
    queueLimb(art.sleeve, A.shoulder, A.elbow, 4);
    queueLimb(art.forearm, A.elbow, A.hand, 3);
    queueSlice(art.hand, 0, A.hand[0], A.hand[1], A.hand[2] - 0.4, 0, 1);

    if (A.isLanternArm) {
      const swing = walking ? Math.sin(P.phase * TAU - 0.65) * 1.1 : Math.sin(timeSec * 1.9) * 0.35;
      const lx = A.hand[0] + Math.cos(P.heading) * (0.9 + swing * 0.45);
      const ly = A.hand[1] + Math.sin(P.heading) * (0.9 + swing * 0.45);
      const lz = Math.max(0.8, A.hand[2] - 5.6);
      queueStack(art.lantern, lx, ly, lz, P.heading);
      lanternFlameLocal = [lx, ly, lz + 2.5];
    }
  }

  // 3. Torso (each slice smoothly twists from hipsAngle -> shouldersAngle!)
  const T = art.torso;
  const torsoZ0 = P.pelvis[2] - 0.8;
  for (let i = 0; i < T.n; i++) {
    const t = Math.min(1, i / Math.max(1, T.n - 2));
    queueSlice(T, i, P.x, P.y, torsoZ0 + i, P.hipsAngle + (P.shouldersAngle - P.hipsAngle) * t, 1);
  }

  // 4. Head + Phase-Lagged Back Curls + Fluttering Bandana Bow!
  const headZ0 = torsoZ0 + T.n - 0.4 + P.headBobLag;
  queueStack(art.head, P.x, P.y, headZ0, P.headYaw);

  // Secondary-motion back curls bouncing slightly behind her head
  const backX = -Math.cos(P.headYaw);
  const backY = -Math.sin(P.headYaw);
  queueStack(
    art.hairTail,
    P.x + backX * 4.3,
    P.y + backY * 4.3,
    headZ0 + 0.6 + P.curlLagZ,
    P.headYaw + P.bowWag * 0.35
  );
  // Fluttering bandana bow knot & twin tails
  queueStack(
    art.bandanaBow,
    P.x + backX * 4.9,
    P.y + backY * 4.9,
    headZ0 + 7.4 + P.curlLagZ * 0.55,
    P.headYaw + P.bowWag
  );

  // Sort bottom-to-top (and back-to-front on ties)
  items.sort((a, b) => a.h - b.h || a.yDepth - b.yDepth || a.n - b.n);

  const [flX, flY] = projectLocal(lanternFlameLocal[0], lanternFlameLocal[1], lanternFlameLocal[2]);
  const flameWorld = [sx + flX, sy + flY];

  ctx.save();
  if (opacity < 0.999) ctx.globalAlpha *= opacity;

  // --- Ground Warm Amber Lantern Pool + Soft Contact Shadow ---
  if (lightStrength > 0.05) {
    const isNight = lighting === 'moonlit';
    drawGroundGlow(
      ctx,
      sx + flX * 0.75,
      sy - targetHeight * 0.02,
      targetHeight * (isNight ? 0.58 : 0.4),
      isNight ? 0.48 : 0.35,
      (isNight ? 0.5 : 0.28) * lightStrength * flamePower
    );
  }
  ctx.fillStyle = 'rgba(18, 28, 36, 0.34)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + pxPerArt * 0.3, pxPerArt * 5.8, pxPerArt * 5.8 * YS * 0.65, 0, 0, TAU);
  ctx.fill();

  // --- Flush Slices (with optional crisp 1px Artazen warm-ink outer silhouette!) ---
  const flushTo = (targetCtx, ox, oy) => {
    targetCtx.save();
    targetCtx.imageSmoothingEnabled = false;
    for (let q = 0; q < items.length; q++) {
      const it = items[q];
      const s = it.s;
      targetCtx.save();
      targetCtx.translate(ox + it.x, oy + it.y);
      targetCtx.scale(1, YS);
      targetCtx.rotate(it.rot);
      if (it.edge) targetCtx.globalAlpha = spread * 0.85;
      targetCtx.drawImage(
        it.edge ? s.dark : s.img,
        it.i * s.strideX + s.pad,
        s.pad,
        s.cw,
        s.ch,
        (-s.cw * pxPerArt) / 2,
        (-s.ch * pxPerArt) / 2,
        s.cw * pxPerArt,
        s.ch * pxPerArt
      );
      targetCtx.restore();
    }
    targetCtx.restore();
  };

  const useOutline = outline && spread === 0 && typeof document !== 'undefined';
  if (useOutline) {
    // Generous scratch box + full canvas clear so zero stray edges ever clip!
    const pad = Math.ceil(pxPerArt * 22) + 18;
    const boxW = Math.ceil(pad * 2);
    const boxH = Math.ceil(targetHeight * 1.7 + pad);
    ensureScratch(boxW, boxH);
    const sctx = scratchCanvas.getContext('2d');
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.clearRect(0, 0, scratchCanvas.width, scratchCanvas.height);
    const ox = Math.round(boxW * 0.5);
    const oy = Math.round(boxH - pad * 0.55);
    flushTo(sctx, ox, oy);

    // Warm dark-brown Artazen outer silhouette (1px at 1× zoom, up to 2px close-up!)
    const oPx = Math.max(1, Math.min(2, Math.round(pxPerArt * 0.32)));
    const octx = silhouetteCanvas.getContext('2d');
    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.clearRect(0, 0, silhouetteCanvas.width, silhouetteCanvas.height);
    octx.drawImage(scratchCanvas, 0, 0, boxW, boxH, 0, 0, boxW, boxH);
    octx.globalCompositeOperation = 'source-in';
    octx.fillStyle = '#2b160d';
    octx.fillRect(0, 0, boxW, boxH);
    octx.globalCompositeOperation = 'source-over';

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    const dx = Math.round(sx - ox);
    const dy = Math.round(sy - oy);
    for (const [ex, ey] of [
      [-oPx, 0],
      [oPx, 0],
      [0, -oPx],
      [0, oPx],
    ]) {
      ctx.drawImage(silhouetteCanvas, 0, 0, boxW, boxH, dx + ex, dy + ey, boxW, boxH);
    }
    ctx.drawImage(scratchCanvas, 0, 0, boxW, boxH, dx, dy, boxW, boxH);
    ctx.restore();
  } else {
    flushTo(ctx, sx, sy);
  }

  // Warm glowing lantern halo over the flame glass
  if (lightStrength > 0.08) {
    drawGroundGlow(
      ctx,
      flameWorld[0],
      flameWorld[1],
      pxPerArt * (6.2 + 3.2 * lightStrength),
      1,
      (0.24 + 0.42 * lightStrength) * flamePower
    );
  }

  // --- Optional Live Two-Bone IK Skeleton Overlay (`mode === 'skeleton'`) ---
  if (showSkeleton) {
    const pt = (p) => {
      const [x, y] = projectLocal(p[0], p[1], p[2]);
      return [sx + x, sy + y];
    };
    const seg = (a, b, color, w = 2.6) => {
      const p1 = pt(a);
      const p2 = pt(b);
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.stroke();
    };
    const dot = (p, color, r = 4.2) => {
      const [x, y] = pt(p);
      ctx.fillStyle = color;
      ctx.strokeStyle = '#141a1d';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
      ctx.stroke();
    };

    // Spine & pelvis
    seg(P.pelvis, P.top, '#ffe07d', 3);
    seg(P.legs[0].hip, P.legs[1].hip, '#ffe07d', 2.4);
    seg(P.arms[0].shoulder, P.arms[1].shoulder, '#9be2ff', 2.4);

    for (let i = 0; i < 2; i++) {
      const L = P.legs[i];
      const A = P.arms[i];
      const legCol = L.planted ? '#7af098' : '#ffb464';
      seg(L.hip, L.knee, legCol, 3);
      seg(L.knee, L.ankle, legCol, 3);
      seg(L.ankle, L.sole, legCol, 2.5);
      dot(L.hip, '#ffe07d', 4);
      dot(L.knee, '#ffffff', 4.5);
      dot(L.sole, L.planted ? '#58e882' : '#ff9f43', 5);

      seg(A.shoulder, A.elbow, '#9be2ff', 2.4);
      seg(A.elbow, A.hand, '#9be2ff', 2.4);
      dot(A.elbow, '#ffffff', 3.4);
      dot(A.hand, A.isLanternArm ? '#ffd45e' : '#9be2ff', 4);
    }
    dot(P.pelvis, '#ffe07d', 4.5);
    dot(P.top, '#9be2ff', 4.5);
  }

  ctx.restore();
  return { flame: flameWorld, lanternPower: flamePower };
}
