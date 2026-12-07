/**
 * Experimental 100% Pure *Run Bunny Run* / *The Aviator* Flat-Shaded Low-Poly 3D Flora Green.
 * (Pure Canvas 2D hierarchical 3D engine — zero Three.js, zero WebGL, zero PNGs!)
 *
 * Faithful to Karim Maaloul's signature style:
 * - Articulated boxy & tapered-prism geometry (`CubeGeometry` + vertex tapering)
 * - Hierarchical transform tree (root -> body -> torso -> head -> curls/bandana/ears/eyes/cheeks,
 *   arms -> elbows -> hands -> pendulum brass lantern, thighs -> knees -> shins -> boots)
 * - Parameterized phase-offset timing (`headCycleOffset: -PI/2`, staggered *Aviator* curl bounce,
 *   lagging bandana bow tails, Run-Bunny-Run eye blink scale & lively ankle pitch)
 * - Crisp flat-shaded 3D facets (`FlatShading`) with warm directional sun, sky/ground hemisphere
 *   fill, subtle backlight, and warm amber rim-light from Flora's brass lantern!
 */

const TAU = Math.PI * 2;
const PITCH_RAD = (28 * Math.PI) / 180; // Cozy storybook isometric pitch showing face, bib & boots!
const COS_P = Math.cos(PITCH_RAD);
const SIN_P = Math.sin(PITCH_RAD);

// --- Tiny 3D Matrix / Vector Math (4x4 column-major / affine 3x4) ---
function matIdentity() {
  return [1, 0, 0, 0,  0, 1, 0, 0,  0, 0, 1, 0];
}

function matMul(a, b) {
  return [
    a[0] * b[0] + a[1] * b[4] + a[2] * b[8],
    a[0] * b[1] + a[1] * b[5] + a[2] * b[9],
    a[0] * b[2] + a[1] * b[6] + a[2] * b[10],
    a[0] * b[3] + a[1] * b[7] + a[2] * b[11] + a[3],

    a[4] * b[0] + a[5] * b[4] + a[6] * b[8],
    a[4] * b[1] + a[5] * b[5] + a[6] * b[9],
    a[4] * b[2] + a[5] * b[6] + a[6] * b[10],
    a[4] * b[3] + a[5] * b[7] + a[6] * b[11] + a[7],

    a[8] * b[0] + a[9] * b[4] + a[10] * b[8],
    a[8] * b[1] + a[9] * b[5] + a[10] * b[9],
    a[8] * b[2] + a[9] * b[6] + a[10] * b[10],
    a[8] * b[3] + a[9] * b[7] + a[10] * b[11] + a[11],
  ];
}

function matTranslate(x, y, z) {
  return [1, 0, 0, x,  0, 1, 0, y,  0, 0, 1, z];
}

function matScale(sx, sy, sz) {
  return [sx, 0, 0, 0,  0, sy, 0, 0,  0, 0, sz, 0];
}

function matRotX(rad) {
  const c = Math.cos(rad), s = Math.sin(rad);
  return [1, 0, 0, 0,  0, c, -s, 0,  0, s, c, 0];
}

function matRotY(rad) {
  const c = Math.cos(rad), s = Math.sin(rad);
  return [c, 0, s, 0,  0, 1, 0, 0,  -s, 0, c, 0];
}

function matRotZ(rad) {
  const c = Math.cos(rad), s = Math.sin(rad);
  return [c, -s, 0, 0,  s, c, 0, 0,  0, 0, 1, 0];
}

function xfPt(m, p) {
  return [
    m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3],
    m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7],
    m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11],
  ];
}

// --- Faceted Flat-Shading Palette (Karim Maaloul warm matte colors!) ---
const COLORS = {
  skin:      [214, 134, 84],
  skinWarm:  [226, 152, 102],
  cheek:     [228, 114, 96],
  eyeWhite:  [246, 240, 232],
  eyeDark:   [34, 18, 12],
  hairDark:  [88, 42, 20],
  hairMid:   [118, 58, 26],
  hairLight: [164, 90, 42],
  bandana:   [34, 112, 116],
  leaf:      [196, 204, 106],
  shirt:     [238, 226, 208],
  overall:   [88, 112, 58],
  overallDk: [66, 86, 44],
  daisy:     [250, 246, 238],
  daisyGold: [242, 188, 56],
  glove:     [184, 120, 62],
  brass:     [206, 152, 52],
  flame:     [255, 224, 118],
  boot:      [126, 68, 36],
  sole:      [54, 28, 16],
  sock:      [238, 229, 214],
  gold:      [238, 188, 66],
};

// --- Tapered 3D Box Primitive (Like `CubeGeometry` + Karim's vertex tweaks!) ---
// Local box centered at (0,0,0), with optional top-face taper (tx, tz) for organic low-poly charm!
// Coordinate system in character space: +X = forward, +Y = up, +Z = character's right
const BOX_FACES = [
  [3, 2, 1, 0], // -Z (left)   normal (0, 0, -1)
  [4, 5, 6, 7], // +Z (right)  normal (0, 0, +1)
  [0, 4, 7, 3], // -X (back)   normal (-1, 0, 0)
  [5, 1, 2, 6], // +X (front)  normal (+1, 0, 0)
  [7, 6, 2, 3], // +Y (top)    normal (0, +1, 0)
  [0, 1, 5, 4], // -Y (bottom) normal (0, -1, 0)
];

function pushBox(faces, mat, w, h, d, color, opts = {}) {
  const {
    topScaleX = 1,
    topScaleZ = 1,
    botScaleX = 1,
    botScaleZ = 1,
    emissive = 0,
    shearX = 0,
    depthBias = 0,
  } = opts;
  const hx = w * 0.5;
  const hy = h * 0.5;
  const hz = d * 0.5;

  const verts = [
    [-hx * botScaleX, -hy, -hz * botScaleZ], // 0
    [ hx * botScaleX, -hy, -hz * botScaleZ], // 1
    [ hx * topScaleX + shearX,  hy, -hz * topScaleZ], // 2
    [-hx * topScaleX + shearX,  hy, -hz * topScaleZ], // 3
    [-hx * botScaleX, -hy,  hz * botScaleZ], // 4
    [ hx * botScaleX, -hy,  hz * botScaleZ], // 5
    [ hx * topScaleX + shearX,  hy,  hz * topScaleZ], // 6
    [-hx * topScaleX + shearX,  hy,  hz * topScaleZ], // 7
  ].map((v) => xfPt(mat, v));

  for (let fi = 0; fi < 6; fi++) {
    const idx = BOX_FACES[fi];
    const p0 = verts[idx[0]];
    const p1 = verts[idx[1]];
    const p2 = verts[idx[2]];
    const p3 = verts[idx[3]];

    // Face normal in view/world space
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
    const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
    let nx = ay * bz - az * by;
    let ny = az * bx - ax * bz;
    let nz = ax * by - ay * bx;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    nx /= nLen;
    ny /= nLen;
    nz /= nLen;

    faces.push({
      pts: [p0, p1, p2, p3],
      normal: [nx, ny, nz],
      color,
      emissive,
      depthBias,
    });
  }
}

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function drawGroundGlow(ctx, x, y, radius, vScale, alpha) {
  if (alpha <= 0.005 || radius <= 0.5) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, vScale);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  g.addColorStop(0, `rgba(255, 206, 118, ${alpha})`);
  g.addColorStop(0.48, `rgba(244, 162, 76, ${alpha * 0.42})`);
  g.addColorStop(1, 'rgba(244, 162, 76, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
  ctx.restore();
}

/**
 * Main Entry Point: Draw *Run Bunny Run* / *The Aviator* Flat-Shaded Low-Poly 3D Flora!
 *
 * Options:
 * - headingRad: continuous 360° screen-space heading (0 = right, +PI/2 = toward camera)
 * - headingDeg: compass degrees fallback (0° S, 90° W, 180° N, 270° E)
 * - lighting: 'day' | 'golden' | 'moonlit'
 * - walking: boolean
 * - walkCycle: radians
 * - timeSec: seconds
 * - bouncy: boolean (extra playful Run-Bunny-Run sprint energy!)
 * - edged: boolean (subtle warm Artazen facet/contour edges hybrid!)
 * - heightFactor: scale relative to Artazen's `scale` (px/m)
 */
export function drawFloraLowPoly3D(ctx, sx, sy, scale, palette, opts = {}) {
  const {
    headingDeg = 0,
    headingRad = null,
    lighting = 'day',
    walking = true,
    walkCycle = 0,
    timeSec = 0,
    opacity = 1,
    bouncy = false,
    edged = false,
    heightFactor = 1.56,
    variant = 0,
    forceLantern = false,
    wearsScarf = false,
    sitting = false,
    pettingPet = false,
  } = opts;

  // Variant 2 shifts Flora's outfit to her warm Harvest Festival palette (cranberry-plum bandana, honey blouse, pine-teal overalls)!
  const C =
    variant === 2
      ? {
          ...COLORS,
          bandana:   [164, 54, 76],
          leaf:      [242, 206, 108],
          shirt:     [246, 224, 174],
          overall:   [48, 86, 84],
          overallDk: [34, 62, 62],
          glove:     [148, 82, 54],
        }
      : COLORS;
  const carriesLantern = forceLantern || lighting === 'moonlit';

  // Screen-space heading: 0 = facing right (+X_cam), +PI/2 = facing viewer (+Z_cam)
  // Note: in our camera space (+X right, +Y up, +Z toward viewer),
  // a Y-rotation of `-heading` turns character +X (forward) to (cos(h), 0, sin(h))!
  const heading = headingRad !== null ? headingRad : ((headingDeg + 90) * Math.PI) / 180;
  const targetHeight = scale * heightFactor;
  // Character height in local model units is ~30 units -> `u` pixels per model unit
  const u = targetHeight / 30.0;

  const t = walkCycle * (bouncy ? 1.25 : 1.0);
  const amp = walking ? (bouncy ? 1.25 : 1.0) : 0;
  const breath = Math.sin(timeSec * 2.2);

  const petWave = pettingPet ? Math.sin(timeSec * 7.8) : 0;
  // --- Karim Maaloul's *Run Bunny Run* Parameterized Phase Offsets! ---
  const bodyBob = sitting
    ? Math.sin(timeSec * 1.45) * 0.18
    : pettingPet
    ? -0.45 + Math.sin(timeSec * 3.9) * 0.24
    : walking
    ? Math.abs(Math.sin(t)) * (bouncy ? 2.1 : 1.35)
    : breath * 0.22;
  const bodyTilt = sitting
    ? 0.16 + Math.sin(timeSec * 1.1) * 0.025
    : pettingPet
    ? -0.38 - Math.max(0, petWave) * 0.08
    : walking
    ? -0.08 * amp - Math.sin(t * 2 - Math.PI * 0.5) * (bouncy ? 0.09 : 0.045)
    : breath * 0.012;
  const hipTwist = sitting || pettingPet ? 0 : walking ? Math.cos(t) * (bouncy ? 0.22 : 0.16) : 0;
  const shoulderTwist = sitting
    ? Math.sin(timeSec * 0.72) * 0.12
    : pettingPet
    ? petWave * 0.12
    : walking
    ? -Math.cos(t) * (bouncy ? 0.26 : 0.19)
    : 0;

  // Head lags gently vertically while counter-rotating torso twist so gaze stays steady (no left/right head shake!)
  const headBob = walking ? Math.cos(t * 2 - Math.PI * 0.5) * (bouncy ? 0.58 : 0.34) : breath * 0.16;
  const headNod = walking ? Math.sin(t * 2 - Math.PI * 0.5) * (bouncy ? 0.08 : 0.04) : breath * 0.018;
  const headYaw = walking
    ? -shoulderTwist * 0.86 + Math.sin(t - Math.PI * 0.45) * 0.02
    : Math.sin(timeSec * 0.9) * 0.03;

  // *Run Bunny Run* eye blink (`eye.scaleY` dips smoothly to 0.12!)
  const blinkPhase = (timeSec % 4.1) / 4.1;
  const eyeScaleY =
    blinkPhase > 0.94
      ? 0.12 + 0.88 * (1 - Math.sin(((blinkPhase - 0.94) / 0.06) * Math.PI))
      : 1.0;

  const flamePower = 0.92 + 0.08 * Math.cos(timeSec * 4.1);
  const lightStrength = carriesLantern
    ? lighting === 'moonlit'
      ? 1.0
      : lighting === 'golden'
      ? 0.65
      : 0.42
    : 0;

  // --- Build Hierarchical 3D Geometry (Character Space -> Camera World Rotation) ---
  const faces = [];
  const rootMat = matMul(matTranslate(0, bodyBob, 0), matRotY(-heading));

  // 1. Pelvis + Hips (at y = 9.5 standing; shifted back -5.4 onto the seat plank at y = 8.4 when seated!)
  const benchBackFacing = Boolean(opts.benchBackFacing);
  const pelvisY = sitting ? 6.4 : pettingPet ? 8.1 : 9.5;
  const seatBackX = sitting ? -2.0 : 0;
  const pelvisMat = matMul(
    rootMat,
    matMul(matTranslate(seatBackX, pelvisY, 0), matMul(matRotY(hipTwist), matRotZ(bodyTilt * 0.5)))
  );
  // Chunky tapered sage-olive overalls shorts/hips block
  pushBox(faces, matMul(pelvisMat, matTranslate(0, 0.8, 0)), 5.8, 3.6, 7.6, C.overall, {
    topScaleX: 0.94,
    topScaleZ: 0.92,
    botScaleX: 1.02,
    botScaleZ: 1.04,
  });
  // Back pockets + hip belt trim (camera-facing bias prevents shirt/pelvis z-flip from behind!)
  const pelvisBackBias = -pelvisMat[8] > -0.15 ? 1.4 : 0;
  pushBox(faces, matMul(pelvisMat, matTranslate(-3.02, 0.7, -1.7)), 0.55, 1.9, 2.2, C.overallDk, { depthBias: pelvisBackBias });
  pushBox(faces, matMul(pelvisMat, matTranslate(-3.02, 0.7,  1.7)), 0.55, 1.9, 2.2, C.overallDk, { depthBias: pelvisBackBias });
  // Tucked suede work glove hanging off right hip (+Z)!
  const gloveSwing = walking ? Math.sin(t - 0.7) * 0.18 : 0.03;
  const gloveMat = matMul(pelvisMat, matMul(matTranslate(0.7, 1.1, 3.95), matRotX(gloveSwing)));
  pushBox(faces, matMul(gloveMat, matTranslate(0, -1.0, 0)), 2.2, 2.8, 1.1, C.glove, {
    botScaleX: 0.78,
  });

  // 2. Upper Torso + Rolled-Sleeve Cream Blouse + Overalls Bib + Bib Daisy!
  const torsoMat = matMul(
    pelvisMat,
    matMul(
      matTranslate(0, 2.5, 0),
      matMul(matRotY(shoulderTwist - hipTwist), matRotZ(bodyTilt * 0.65))
    )
  );
  // Cream linen blouse torso block (tapers slightly wider at shoulders!)
  pushBox(faces, matMul(torsoMat, matTranslate(0, 2.6, 0)), 5.4, 5.4, 7.2, C.shirt, {
    topScaleX: 0.96,
    topScaleZ: 1.08,
    botScaleX: 0.98,
    botScaleZ: 0.96,
  });
  // Overalls front bib + back bib + twin shoulder straps (cleanly outside shirt + camera-facing depthBias so green overalls NEVER vanish from behind!)
  const torsoFrontBias = torsoMat[8] > -0.15 ? 1.5 : 0;
  const torsoBackBias = -torsoMat[8] > -0.15 ? 1.55 : 0;
  pushBox(faces, matMul(torsoMat, matTranslate(2.78, 2.2, 0)), 0.75, 4.4, 4.7, C.overall, {
    topScaleZ: 0.9,
    depthBias: torsoFrontBias,
  });
  pushBox(faces, matMul(torsoMat, matTranslate(-2.94, 2.05, 0)), 0.68, 4.25, 4.8, C.overall, {
    topScaleZ: 0.94,
    depthBias: torsoBackBias,
  });
  // Shoulder straps wrapping cleanly over top of shirt
  for (const side of [-1, 1]) {
    pushBox(faces, matMul(torsoMat, matTranslate(0, 5.18, side * 1.95)), 5.85, 0.72, 1.1, C.overall, { depthBias: 1.4 });
    // Brass buckle cubes on front bib corners
    pushBox(faces, matMul(torsoMat, matTranslate(3.15, 4.1, side * 1.85)), 0.55, 0.85, 0.85, COLORS.brass, {
      depthBias: torsoFrontBias > 0 ? 1.9 : 0,
    });
  }
  // Signature 3D white & gold bib daisy on left chest (-Z)!
  const daisyBias = torsoFrontBias > 0 ? 2.0 : 0;
  const daisyMat = matMul(torsoMat, matTranslate(3.22, 2.55, -1.05));
  pushBox(faces, daisyMat, 0.45, 1.55, 1.55, COLORS.daisy, { depthBias: daisyBias });
  pushBox(faces, matMul(daisyMat, matRotX(Math.PI * 0.25)), 0.45, 1.55, 1.55, COLORS.daisy, { depthBias: daisyBias });
  pushBox(faces, matMul(daisyMat, matTranslate(0.22, 0, 0)), 0.45, 0.75, 0.75, COLORS.daisyGold, {
    depthBias: daisyBias > 0 ? 2.3 : 0,
  });

  // Cozy sculpted 3D winter scarf wrap & fluttering tail (replaces flat 2D red strip!)
  if (wearsScarf) {
    const scarfRed = [206, 66, 58];
    const scarfCream = [248, 238, 218];
    const fl = Math.sin(timeSec * 6.0 + 1.2) * 0.22;
    pushBox(faces, matMul(torsoMat, matTranslate(0.1, 5.65, 0)), 5.5, 1.45, 6.6, scarfRed, { depthBias: 1.45 });
    const tailM = matMul(torsoMat, matMul(matTranslate(-3.3, 5.05, -0.7), matRotZ(0.30 + fl)));
    pushBox(faces, matMul(tailM, matTranslate(-2.1, -0.2, 0)), 4.6, 1.0, 1.85, scarfRed, {
      depthBias: torsoBackBias > 0 ? 1.65 : 0,
    });
    pushBox(faces, matMul(tailM, matTranslate(-4.2, -0.2, 0)), 1.15, 1.04, 1.9, scarfCream, {
      depthBias: torsoBackBias > 0 ? 1.7 : 0,
    });
  }

  // Neck cube
  pushBox(faces, matMul(torsoMat, matTranslate(0, 5.8, 0)), 2.8, 1.6, 2.8, COLORS.skin);

  // 3. BIG EXPRESSIVE LOW-POLY HEAD (*Run Bunny Run* blocky cheeks + blinking 3D eyes + *Aviator* bouncing curls!)
  const headMat = matMul(
    torsoMat,
    matMul(
      matTranslate(0.2, 6.2 + headBob, 0),
      matMul(matRotY(headYaw), matRotZ(headNod))
    )
  );
  // Main cozy big blocky head (top at y = 9.0 so teal bandana crown cleanly caps it with ZERO skin poke-through!)
  pushBox(faces, matMul(headMat, matTranslate(0, 4.6, 0)), 8.6, 8.8, 9.4, COLORS.skin, {
    topScaleX: 0.92,
    topScaleZ: 0.92,
    botScaleX: 0.94,
    botScaleZ: 0.92,
  });

  // Cute protruding 3D button nose + rosy *Run Bunny Run* cheek blocks!
  // `depthBias: 2.2` keeps BOTH eyes, eyebrows & cheeks crisp in front of the face plane at every 3/4 diagonal angle!
  pushBox(faces, matMul(headMat, matTranslate(4.45, 3.85, 0)), 1.0, 1.15, 1.25, COLORS.skinWarm, { depthBias: 1.8 });
  for (const side of [-1, 1]) {
    // Rosy protruding cheek cubes
    pushBox(faces, matMul(headMat, matTranslate(4.1, 3.1, side * 3.15)), 0.8, 1.45, 1.85, COLORS.cheek, { depthBias: 2.0 });
    // 3D protruding eyes + dark irises + white catchlights (animated blink via eyeScaleY!)
    const eyeBase = matMul(
      headMat,
      matMul(matTranslate(4.25, 4.85, side * 2.15), matScale(1, eyeScaleY, 1))
    );
    pushBox(faces, eyeBase, 0.7, 2.05, 1.85, COLORS.eyeDark, { depthBias: 2.2 });
    pushBox(faces, matMul(eyeBase, matTranslate(0.28, 0.45, side * -0.35)), 0.35, 0.7, 0.65, COLORS.eyeWhite, { depthBias: 2.6 });
    // Expressive eyebrows
    pushBox(
      faces,
      matMul(headMat, matMul(matTranslate(4.35, 6.35, side * 2.15), matRotX(side * -0.1))),
      0.55,
      0.55,
      1.95,
      COLORS.hairDark,
      { depthBias: 2.2 }
    );
    // Sculpted 3D ear cubes + gold flower stud earrings tucked cleanly along jawline!
    pushBox(faces, matMul(headMat, matTranslate(0.55, 3.85, side * 4.82)), 1.05, 1.55, 0.68, COLORS.skin);
    pushBox(faces, matMul(headMat, matTranslate(0.65, 2.95, side * 5.12)), 0.8, 0.8, 0.65, COLORS.gold);
  }

  // Warm parted chestnut bangs sitting cleanly outside forehead (zero skull intersection!)
  pushBox(faces, matMul(headMat, matMul(matTranslate(4.25, 7.65, -2.35), matRotX(-0.2))), 1.35, 2.25, 4.1, COLORS.hairMid, { depthBias: 1.5 });
  pushBox(faces, matMul(headMat, matMul(matTranslate(4.25, 7.65,  2.35), matRotX( 0.2))), 1.35, 2.25, 4.1, COLORS.hairMid, { depthBias: 1.5 });

  // Faceted Teal Botanical Bandana wrapping cleanly over the crown (zero skin-top poke-through!)
  const bandanaMat = matMul(headMat, matMul(matTranslate(-0.2, 8.85, 0), matRotZ(0.11)));
  pushBox(faces, bandanaMat, 9.5, 3.6, 10.2, C.bandana, {
    topScaleX: 0.8,
    topScaleZ: 0.84,
    botScaleX: 1.02,
    botScaleZ: 1.02,
    depthBias: 1.2,
  });
  // Olive-leaf golden embroidery diamonds along the front & sides of the bandana
  for (let li = -2; li <= 2; li++) {
    const lz = li * 1.75;
    const lx = 4.75 - Math.abs(li) * 0.35;
    pushBox(
      faces,
      matMul(bandanaMat, matMul(matTranslate(lx, -0.35, lz), matRotX(li * 0.35))),
      0.5,
      0.85,
      0.85,
      C.leaf,
      { depthBias: 2.2 }
    );
  }
  // Fluttering twin bandana bow tails at back (*Run Bunny Run* lagged ears energy!)
  const bowPhase = t - Math.PI * 0.5 + 0.3;
  const bowMat = matMul(bandanaMat, matTranslate(-4.8, -0.5, 0));
  pushBox(faces, bowMat, 1.6, 1.6, 1.8, C.bandana);
  for (const side of [-1, 1]) {
    const tailFlap = walking
      ? Math.cos(bowPhase + side * 0.25) * (bouncy ? 0.35 : 0.2)
      : Math.sin(timeSec * 2.2 + side) * 0.08;
    const tailMat = matMul(
      bowMat,
      matMul(
        matTranslate(-0.4, 0, side * 0.8),
        matMul(matRotY(side * 0.55 + tailFlap * 0.5), matRotZ(0.28 + tailFlap))
      )
    );
    pushBox(faces, matMul(tailMat, matTranslate(-1.6, -0.4, 0)), 3.4, 0.9, 1.65, C.bandana, {
      botScaleZ: 0.55,
    });
  }

  // *The Aviator* Staggered Animated Chestnut Curl Cubes cleanly outside skull (zero skin-flash z-fighting at ANY angle!)
  const curlDefs = [
    // [x, y, z, w, h, d, color, phaseIdx, region]
    [-5.0, 5.2, -3.5, 2.6, 4.2, 3.4, COLORS.hairMid,   0, 'back'],
    [-5.2, 5.4,  0.0, 2.6, 4.4, 4.0, COLORS.hairDark,  1, 'back'],
    [-5.0, 5.2,  3.5, 2.6, 4.2, 3.4, COLORS.hairMid,   2, 'back'],
    [-4.8, 2.0, -3.9, 2.8, 4.0, 3.6, COLORS.hairLight, 3, 'back'],
    [-5.3, 2.1, -1.2, 2.8, 4.2, 3.4, COLORS.hairMid,   4, 'back'],
    [-5.3, 2.1,  1.4, 2.8, 4.2, 3.4, COLORS.hairDark,  5, 'back'],
    [-4.8, 2.0,  3.9, 2.8, 4.0, 3.6, COLORS.hairLight, 6, 'back'],
    [-1.7, 2.25, -5.45, 3.2, 3.85, 1.52, COLORS.hairMid,   7, 'side'],
    [-1.7, 2.25,  5.45, 3.2, 3.85, 1.52, COLORS.hairMid,   8, 'side'],
    [-2.6, 5.55, -5.38, 2.8, 3.45, 1.50, COLORS.hairLight, 9, 'side'],
    [-2.6, 5.55,  5.38, 2.8, 3.45, 1.50, COLORS.hairLight, 10, 'side'],
  ];
  const headBackCamZ = -headMat[8];
  for (const [cx, cy, cz, cw, ch, cd, ccol, idx, region] of curlDefs) {
    // Staggered bounce straight from *The Aviator*'s `Pilot.updateHairs`!
    const bounce = walking
      ? Math.cos(t * 2 - 1.1 + idx * 0.45) * (bouncy ? 0.55 : 0.3)
      : Math.sin(timeSec * 2.1 + idx * 0.6) * 0.08;
    const scaleY = 1 + bounce * 0.08;
    // Camera-facing depthBias ensures lower/side curl blocks NEVER flash behind the skull's side/back face
    // at oblique 3/4 angles, while far-side curls stay at bias 0 so they never pop through her face!
    let curlBias = 0;
    if (region === 'side') {
      const sideCamZ = Math.sign(cz) * headMat[10];
      if (sideCamZ > 0.06) curlBias = 1.95;
    } else if (region === 'back') {
      const sideBonus = cz !== 0 ? Math.sign(cz) * headMat[10] : 0;
      if (headBackCamZ > 0.06 || sideBonus > 0.45) curlBias = 1.45;
    }
    pushBox(
      faces,
      matMul(headMat, matMul(matTranslate(cx, cy + bounce, cz), matScale(1, scaleY, 1))),
      cw,
      ch,
      cd,
      ccol,
      { botScaleX: 0.9, botScaleZ: 0.9, depthBias: curlBias }
    );
  }

  // 4. Articulated Arms + Rolled Cream Sleeves + Swinging Glowing Brass Lantern OR Herb & Flower Basket!
  let flameCamPos = null;
  for (const side of [-1, 1]) {
    const isCarryArm = side === 1; // Right arm (+Z) carries her brass lantern or woven herb basket!
    const swing = sitting
      ? (isCarryArm ? 0.46 : 0.36) + Math.sin(timeSec * 1.4 + side) * 0.03
      : pettingPet && side === 1
      ? 0.92 + petWave * 0.24
      : isCarryArm
      ? 0.42 + (walking ? Math.cos(t) * 0.14 : Math.sin(timeSec * 1.8) * 0.03)
      : walking
      ? -Math.cos(t) * (bouncy ? 0.65 : 0.48)
      : Math.sin(timeSec * 1.8 + 0.8) * 0.04;
    const shMat = matMul(
      torsoMat,
      matMul(
        matTranslate(0.1, 4.4, side * 4.55),
        matMul(matRotZ(swing), matRotX(side * (sitting ? 0.08 : isCarryArm ? 0.22 : 0.12)))
      )
    );
    // Puffed cream rolled sleeve block
    pushBox(faces, matMul(shMat, matTranslate(0, -1.8, 0)), 3.1, 3.8, 3.1, C.shirt, {
      topScaleX: 0.9,
      topScaleZ: 0.9,
      botScaleX: 1.12,
      botScaleZ: 1.12,
    });
    // Forearm + hand (bends gently forward at elbow!)
    const elbowBend = sitting
      ? 0.48
      : pettingPet && side === 1
      ? 0.26
      : isCarryArm
      ? 0.34
      : walking
      ? Math.max(0, Math.cos(t)) * 0.35 + 0.12
      : 0.1;
    const faMat = matMul(shMat, matMul(matTranslate(0, -3.5, 0), matRotZ(elbowBend)));
    pushBox(faces, matMul(faMat, matTranslate(0, -1.8, 0)), 1.9, 3.6, 1.9, C.skin, {
      botScaleX: 0.85,
      botScaleZ: 0.85,
    });
    pushBox(faces, matMul(faMat, matTranslate(0, -3.9, 0)), 2.1, 1.5, 2.0, C.skinWarm);

    if (isCarryArm) {
      const propSwing = walking
        ? Math.sin(t - 0.65) * (bouncy ? 0.28 : 0.18)
        : Math.sin(timeSec * 1.9) * 0.06;
      const propMat = matMul(
        faMat,
        matMul(matTranslate(0.1, -4.3, 0.2), matRotZ(-swing - elbowBend + propSwing))
      );
      if (carriesLantern) {
        // Counter-rotating pendulum brass lantern hanging cleanly from Flora's right hand!
        pushBox(faces, matMul(propMat, matTranslate(0, -1.25, 0)), 2.6, 0.75, 2.6, C.brass, {
          topScaleX: 0.65,
          topScaleZ: 0.65,
        });
        pushBox(faces, matMul(propMat, matTranslate(0, -3.1, 0)), 2.3, 3.0, 2.3, C.flame, {
          emissive: 0.88 * flamePower,
        });
        pushBox(faces, matMul(propMat, matTranslate(0, -4.85, 0)), 2.8, 0.75, 2.8, C.brass);
        flameCamPos = xfPt(propMat, [0, -3.1, 0]);
      } else {
        // Cute Low-Poly 3D woven cedar Herb & Flower Basket tucked under Flora's right hand!
        pushBox(faces, matMul(propMat, matTranslate(0, -1.0, 0)), 0.7, 1.5, 3.4, [154, 108, 58]);
        pushBox(faces, matMul(propMat, matTranslate(0, -3.1, 0)), 3.6, 2.7, 4.1, [186, 134, 72], { botScaleX: 0.82, botScaleZ: 0.84 });
        // Lush herbs + bright blossom cubes peeking out of basket!
        pushBox(faces, matMul(propMat, matTranslate(0.3, -1.6, -0.7)), 2.0, 1.3, 1.9, [84, 152, 76]);
        pushBox(faces, matMul(propMat, matTranslate(-0.3, -1.5, 0.7)), 1.9, 1.4, 1.9, [66, 132, 68]);
        pushBox(faces, matMul(propMat, matTranslate(0.5, -1.1, 0.4)), 1.3, 1.1, 1.3, [238, 126, 148]);
        pushBox(faces, matMul(propMat, matTranslate(-0.4, -1.1, -0.6)), 1.2, 1.1, 1.2, [246, 212, 86]);
      }
    }
  }

  // 5. Two-Segment Articulated Legs + Laced Boots (*Run Bunny Run* bouncy ankle pitch + seated bench bend!)
  for (let li = 0; li < 2; li++) {
    const side = li ? 1 : -1;
    const phase = t + li * Math.PI;
    const hipSwing = sitting
      ? 1.54
      : pettingPet
      ? 0.30
      : walking
      ? Math.sin(phase) * (bouncy ? 0.62 : 0.46)
      : 0;
    const kneeBend = sitting
      ? -1.48 + Math.sin(timeSec * 1.85 + li * Math.PI) * 0.08
      : pettingPet
      ? -0.36
      : walking
      ? -Math.max(0, Math.cos(phase - 0.25)) * (bouncy ? 0.88 : 0.62) - 0.08
      : -0.04;
    const anklePitch = sitting
      ? 0.08
      : walking
      ? Math.cos(phase + 0.35) * (bouncy ? 0.34 : 0.2)
      : 0;

    const thighLen = sitting ? 4.8 : 4.1;
    const hipMat = matMul(
      pelvisMat,
      matMul(matTranslate(0, -0.3, side * 2.05), matRotZ(hipSwing))
    );
    // Thigh (sage overalls)
    pushBox(faces, matMul(hipMat, matTranslate(0, -thighLen * 0.52, 0)), 3.4, thighLen + 0.3, 3.4, C.overall, {
      botScaleX: 0.88,
      botScaleZ: 0.88,
    });

    // When seated on a back-facing bench viewed from behind, the solid wooden seat plank hides the
    // dangling shins & boots hanging off the front lip so boots never paint on top of the seat!
    if (!(sitting && benchBackFacing)) {
      // Knee -> Shin -> Rolled Cuff
      const kneeMat = matMul(hipMat, matMul(matTranslate(0, -thighLen, 0), matRotZ(kneeBend)));
      pushBox(faces, matMul(kneeMat, matTranslate(0, -1.9, 0)), 3.0, 4.0, 3.0, C.overall, {
        botScaleX: 0.92,
        botScaleZ: 0.92,
      });
      // Rolled cuff + cream sock peek
      pushBox(faces, matMul(kneeMat, matTranslate(0, -3.55, 0)), 3.4, 1.0, 3.4, C.overallDk);
      pushBox(faces, matMul(kneeMat, matTranslate(0, -4.2, 0)), 2.5, 0.8, 2.5, COLORS.sock);

      // Chunky leather boot + dark ribbed sole!
      const bootMat = matMul(kneeMat, matMul(matTranslate(0.45, -4.7, 0), matRotZ(anklePitch)));
      pushBox(faces, matMul(bootMat, matTranslate(0.25, -0.45, 0)), 4.6, 1.9, 3.0, COLORS.boot, {
        topScaleX: 0.78,
      });
      pushBox(faces, matMul(bootMat, matTranslate(0.3, -1.55, 0)), 4.9, 0.75, 3.2, COLORS.sole);
    }
  }

  // --- Camera Projection (28° Isometric Pitch) + Flat-Shaded Lighting ---
  // Project (x, y, z) -> screen (sx + x*u, sy - (y*COS_P - z*SIN_P)*u), depth = z*COS_P + y*SIN_P
  const projectPt = (p) => [sx + p[0] * u, sy - (p[1] * COS_P - p[2] * SIN_P) * u];
  const flameScreen = flameCamPos ? projectPt(flameCamPos) : null;

  // Lighting setup matched to Artazen's Day / Golden Hour / Moonlit palettes!
  const sunDir = lighting === 'golden'
    ? [-0.62, 0.56, 0.55]
    : lighting === 'moonlit'
    ? [-0.35, 0.72, 0.60]
    : [-0.48, 0.72, 0.50];
  const sLen = Math.hypot(...sunDir);
  sunDir[0] /= sLen;
  sunDir[1] /= sLen;
  sunDir[2] /= sLen;

  const skyTint = lighting === 'moonlit'
    ? [125, 165, 185]
    : lighting === 'golden'
    ? [255, 214, 152]
    : [248, 245, 232];
  const ambBoost = lighting === 'moonlit' ? 0.52 : lighting === 'golden' ? 0.68 : 0.72;
  const sunBoost = lighting === 'moonlit' ? 0.34 : lighting === 'golden' ? 0.46 : 0.42;

  // View vector pointing from scene toward orthographic camera: (0, SIN_P, COS_P)
  const renderList = [];
  for (let i = 0; i < faces.length; i++) {
    const f = faces[i];
    const n = f.normal;
    // Back-face cull!
    if (n[1] * SIN_P + n[2] * COS_P <= -0.02) continue;

    // Average depth for painter's sort
    const pts = f.pts;
    const cx = (pts[0][0] + pts[1][0] + pts[2][0] + pts[3][0]) * 0.25;
    const cy = (pts[0][1] + pts[1][1] + pts[2][1] + pts[3][1]) * 0.25;
    const cz = (pts[0][2] + pts[1][2] + pts[2][2] + pts[3][2]) * 0.25;
    const depth = cz * COS_P + cy * SIN_P + (f.depthBias || 0);

    // Directional diffuse + hemisphere top/bottom bounce + warm lantern proximity glow!
    const ndl = Math.max(0, n[0] * sunDir[0] + n[1] * sunDir[1] + n[2] * sunDir[2]);
    const hemi = 0.5 + 0.5 * n[1]; // brighter top faces, softer undersides
    const shade = ambBoost * (0.76 + 0.36 * hemi) + sunBoost * ndl;

    // Subtle warm lantern bounce on faces near the lantern!
    let lanternBounce = 0;
    if (flameCamPos && lightStrength > 0.01) {
      const dxL = cx - flameCamPos[0];
      const dyL = cy - flameCamPos[1];
      const dzL = cz - flameCamPos[2];
      const distL = Math.hypot(dxL, dyL, dzL) + 1.5;
      lanternBounce = lightStrength * flamePower * Math.max(0, 1 - distL / 18) * 0.55;
    }

    const base = f.color;
    let r, g, b;
    if (f.emissive > 0.01) {
      r = base[0] * (0.85 + 0.25 * f.emissive);
      g = base[1] * (0.85 + 0.25 * f.emissive);
      b = base[2] * (0.82 + 0.2 * f.emissive);
    } else {
      r = base[0] * shade * (0.86 + 0.14 * (skyTint[0] / 255)) + lanternBounce * 255;
      g = base[1] * shade * (0.86 + 0.14 * (skyTint[1] / 255)) + lanternBounce * 188;
      b = base[2] * shade * (0.86 + 0.14 * (skyTint[2] / 255)) + lanternBounce * 92;
    }

    renderList.push({
      depth,
      sPts: [projectPt(pts[0]), projectPt(pts[1]), projectPt(pts[2]), projectPt(pts[3])],
      fill: `rgb(${clampByte(r)},${clampByte(g)},${clampByte(b)})`,
    });
  }

  renderList.sort((a, b) => a.depth - b.depth);

  ctx.save();
  if (opacity < 0.999) ctx.globalAlpha *= opacity;

  // --- Ground Warm Amber Lantern Pool + Soft Faceted Contact Shadow ---
  if (flameScreen && lightStrength > 0.05) {
    const isNight = lighting === 'moonlit';
    drawGroundGlow(
      ctx,
      sx + (flameScreen[0] - sx) * 0.72,
      sy - targetHeight * 0.02,
      targetHeight * (isNight ? 0.58 : 0.4),
      isNight ? 0.46 : 0.34,
      (isNight ? 0.52 : 0.3) * lightStrength * flamePower
    );
  }
  if (!sitting) {
    ctx.fillStyle = 'rgba(20, 30, 38, 0.32)';
    ctx.beginPath();
    ctx.ellipse(sx, sy + u * 0.4, u * 5.6, u * 5.6 * SIN_P * 0.72, 0, 0, TAU);
    ctx.fill();
  }

  // --- Draw Flat-Shaded 3D Facets! ---
  ctx.lineJoin = 'round';
  const edgeW = edged ? Math.max(0.45, Math.min(1.6, u * 0.32)) : 0.55;
  for (let i = 0; i < renderList.length; i++) {
    const q = renderList[i];
    const p = q.sPts;
    ctx.beginPath();
    ctx.moveTo(p[0][0], p[0][1]);
    ctx.lineTo(p[1][0], p[1][1]);
    ctx.lineTo(p[2][0], p[2][1]);
    ctx.lineTo(p[3][0], p[3][1]);
    ctx.closePath();
    ctx.fillStyle = q.fill;
    ctx.fill();
    // Subtle same-color stroke seals sub-pixel seams; `edged` adds warm Artazen facet lines!
    ctx.strokeStyle = edged ? 'rgba(43, 22, 13, 0.58)' : q.fill;
    ctx.lineWidth = edgeW;
    ctx.stroke();
  }

  // Warm lantern halo glow over glass core
  if (flameScreen && lightStrength > 0.08) {
    drawGroundGlow(
      ctx,
      flameScreen[0],
      flameScreen[1],
      u * (5.6 + 3.0 * lightStrength),
      1,
      (0.24 + 0.42 * lightStrength) * flamePower
    );
  }

  ctx.restore();
  return { flame: flameScreen, lanternPower: flamePower };
}
