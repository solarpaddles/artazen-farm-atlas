/**
 * Experimental Painterly Pure-Code Flora Green (100% Canvas 2D — zero PNGs).
 *
 * Crafted using `flora-master.png`, `flora-four-directions.png`, and
 * `Flora-Walk-Sprite-Sheet.png` as art & motion direction:
 * - Seamless unified overalls silhouette (torso + bending legs flow as ONE
 *   continuous painted cloth shape with zero rigid hip cut-lines!)
 * - True 2-bone knee-bend walk kinematics in side views (thigh + bending knee
 *   + shin + heel-lift toe-off boot pitch) and natural depth-foreshortened
 *   front/back stride with upturned ribbed boot-sole peek
 * - Lush seamless scalloped chestnut curls with clipped caramel S-curl highlights
 * - Teal botanical bandana with olive-leaf embroidery & 4-lobe knotted bow
 * - Billowy rolled-sleeve cream shirt, bib daisy, tucked suede work glove,
 *   brass buckles, cargo pocket, gold flower earrings, pendulum brass lantern
 *   & dynamic warm amber rim-lighting + ground glow.
 */

const TWO_PI = Math.PI * 2;

const PAL = {
  ink: '#2b160d',
  inkSoft: 'rgba(43, 22, 13, 0.45)',
  skinBase: '#cf8250',
  skinLight: '#e69f6e',
  skinShadow: '#9e5831',
  skinDeep: '#7c3d1e',
  cheek: 'rgba(218, 92, 66, 0.36)',

  hairDeep: '#311509',
  hairMid: '#582a13',
  hairWarm: '#7f401d',
  hairHighlight: '#b76a32',

  bandanaDark: '#123d42',
  bandanaMid: '#1f6469',
  bandanaLight: '#34898c',
  leafGold: '#b4bb69',
  leafLight: '#d8db89',

  shirtDark: '#baa289',
  shirtMid: '#e4d4be',
  shirtLight: '#f8efe0',

  overallDeep: '#2b391d',
  overallDark: '#3d4f29',
  overallMid: '#546938',
  overallLight: '#6f854a',
  overallCuff: '#6c8148',

  gloveDark: '#7a4b23',
  gloveMid: '#a96f3a',
  gloveLight: '#cc9055',

  sock: '#e9dfd0',
  sockShadow: '#c2b49e',

  bootSole: '#311a0f',
  bootTread: '#4a2917',
  bootDark: '#4f2814',
  bootMid: '#764020',
  bootLight: '#9c5930',
  lace: '#381c0e',

  brassDark: '#694516',
  brassMid: '#ab7828',
  brassLight: '#e3b14c',
  flameOuter: '#ff9d2e',
  flameMid: '#ffd666',
  flameCore: '#fffade',
};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function drawGroundGlow(ctx, x, y, radius, vScale, alpha) {
  if (alpha <= 0.004 || radius <= 0.5) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, vScale);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  g.addColorStop(0, `rgba(255, 198, 108, ${alpha})`);
  g.addColorStop(0.45, `rgba(244, 158, 72, ${alpha * 0.42})`);
  g.addColorStop(1, 'rgba(244, 158, 72, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
  ctx.restore();
}

/**
 * Compute 2-bone side-view leg joints (hip -> knee -> ankle) in hip-relative space.
 * Positive angle rotates foot LEFT (-x); negative rotates foot RIGHT (+x).
 * For facing `dir` (+1 right, -1 left), forward stride is `-dir * angle` and
 * anatomical backward knee bend is `+dir * kneeBendRad`.
 */
function solveSideLeg(u, hipX, dir, phase, isWalking, amp, legScaleY = 1) {
  const L1 = 17.6 * legScaleY * u; // hip to knee
  const L2 = 16.4 * legScaleY * u; // knee to ankle

  if (!isWalking || amp < 0.01) {
    return {
      hip: [hipX, 0],
      knee: [hipX + dir * 0.6 * u, L1],
      ankle: [hipX, L1 + L2],
      thighAng: 0,
      shinAng: 0,
      kneeBend: 0,
      pushOff: 0,
    };
  }

  const s = Math.sin(phase) * amp; // +1 = foot forward (heel strike), -1 = foot back (push-off)
  const c = Math.cos(phase) * amp; // +1 = swinging forward through passing, -1 = planted mid-stance

  // Natural human walk cycle knee curve:
  // - Swing-through passing (c > 0): knee bends generously (~32°) so foot clears ground!
  // - Heel-strike contact (s > 0): gentle soft knee bend (~10°)
  // - Push-off trailing (s < 0): knee bends (~24°) as heel lifts onto toes!
  const swingPass = Math.max(0, c);
  const trailing = Math.max(0, -s);
  const leading = Math.max(0, s);

  // Subtle forward knee lift during swing-through
  const thighForward = s * 0.42 + swingPass * 0.14;
  const thighAng = -dir * thighForward;

  const kneeBend = (swingPass * 0.56 + trailing * 0.42 + leading * 0.12) * amp;
  const shinAng = thighAng + dir * kneeBend;

  const kx = hipX - Math.sin(thighAng) * L1;
  const ky = Math.cos(thighAng) * L1;
  const ax = kx - Math.sin(shinAng) * L2;
  const ay = ky + Math.cos(shinAng) * L2;

  return {
    hip: [hipX, 0],
    knee: [kx, ky],
    ankle: [ax, ay],
    thighAng,
    shinAng,
    kneeBend,
    pushOff: clamp(trailing * 0.9 + swingPass * 0.25, 0, 1),
  };
}

/**
 * Draw a chunky laced leather work boot in local coordinates where (0, 0) is the
 * ankle joint and the sole rests around y = +14.5u.
 */
function drawBoot(ctx, u, opts) {
  const {
    view = 'front',
    sideSign = 1,
    dir = 1,
    pushOff = 0,
    rimStrength = 0,
    rimSide = -1,
    inkW = 1,
  } = opts;

  ctx.save();
  ctx.lineWidth = inkW;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // White knit sock peek at ankle
  const sockGrad = ctx.createLinearGradient(-4.2 * u, 0, 4.2 * u, 0);
  sockGrad.addColorStop(0, PAL.sockShadow);
  sockGrad.addColorStop(0.5, PAL.sock);
  sockGrad.addColorStop(1, PAL.sockShadow);
  ctx.fillStyle = sockGrad;
  ctx.strokeStyle = PAL.ink;
  ctx.beginPath();
  ctx.roundRect(-3.6 * u, -2.8 * u, 7.2 * u, 5.4 * u, 1.3 * u);
  ctx.fill();
  ctx.stroke();

  if (view === 'side') {
    ctx.save();
    if (dir < 0) ctx.scale(-1, 1);

    // Heel-up toe-off pitch for trailing push-off boot!
    if (pushOff > 0.02) {
      ctx.translate(4.8 * u, 11.8 * u);
      ctx.rotate(pushOff * 0.44);
      ctx.translate(-4.8 * u, -11.8 * u);
    }

    const bGrad = ctx.createLinearGradient(-5 * u, 1 * u, 9.5 * u, 13 * u);
    bGrad.addColorStop(0, PAL.bootDark);
    bGrad.addColorStop(0.45, PAL.bootMid);
    bGrad.addColorStop(0.84, PAL.bootLight);
    bGrad.addColorStop(1, PAL.bootDark);

    ctx.fillStyle = bGrad;
    ctx.strokeStyle = PAL.ink;
    ctx.beginPath();
    ctx.moveTo(-4.4 * u, 1.4 * u);
    ctx.lineTo(3.4 * u, 1.4 * u);
    ctx.quadraticCurveTo(4.2 * u, 5.8 * u, 7.2 * u, 7.4 * u);
    ctx.quadraticCurveTo(10.8 * u, 8.6 * u, 10.3 * u, 11.8 * u);
    ctx.lineTo(9.4 * u, 13.4 * u);
    ctx.lineTo(-4.8 * u, 13.4 * u);
    ctx.quadraticCurveTo(-5.4 * u, 9.2 * u, -4.4 * u, 1.4 * u);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Thick tread outsole + heel block
    ctx.fillStyle = PAL.bootSole;
    ctx.beginPath();
    ctx.moveTo(-5.0 * u, 12.2 * u);
    ctx.lineTo(10.0 * u, 12.2 * u);
    ctx.quadraticCurveTo(10.3 * u, 14.4 * u, 8.8 * u, 14.6 * u);
    ctx.lineTo(1.2 * u, 14.6 * u);
    ctx.lineTo(0.4 * u, 13.7 * u);
    ctx.lineTo(-1.0 * u, 14.6 * u);
    ctx.lineTo(-4.6 * u, 14.6 * u);
    ctx.quadraticCurveTo(-5.4 * u, 14.3 * u, -5.0 * u, 12.2 * u);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Rounded leather toe-cap highlight
    ctx.fillStyle = 'rgba(228, 154, 96, 0.36)';
    ctx.beginPath();
    ctx.ellipse(6.8 * u, 9.4 * u, 2.4 * u, 1.15 * u, 0.16, 0, TWO_PI);
    ctx.fill();

    // Lace bars
    ctx.strokeStyle = PAL.lace;
    ctx.lineWidth = inkW * 0.85;
    for (let i = 0; i < 3; i++) {
      const ly = (3.4 + i * 1.9) * u;
      ctx.beginPath();
      ctx.moveTo(1.8 * u, ly);
      ctx.lineTo(4.2 * u + i * 0.55 * u, ly + 0.35 * u);
      ctx.stroke();
    }

    if (rimStrength > 0.05) {
      ctx.strokeStyle = `rgba(255, 208, 120, ${0.65 * rimStrength})`;
      ctx.lineWidth = inkW * 1.25;
      ctx.beginPath();
      ctx.moveTo(3.5 * u, 2.2 * u);
      ctx.quadraticCurveTo(6.2 * u, 7.0 * u, 9.6 * u, 9.5 * u);
      ctx.stroke();
    }

    ctx.restore();
    ctx.restore();
    return;
  }

  if (view === 'back') {
    const bGrad = ctx.createLinearGradient(-4.5 * u, 0, 4.5 * u, 0);
    bGrad.addColorStop(0, PAL.bootDark);
    bGrad.addColorStop(0.5, PAL.bootMid);
    bGrad.addColorStop(1, PAL.bootDark);

    ctx.fillStyle = bGrad;
    ctx.strokeStyle = PAL.ink;
    ctx.beginPath();
    ctx.moveTo(-4.0 * u, 1.4 * u);
    ctx.lineTo(4.0 * u, 1.4 * u);
    ctx.quadraticCurveTo(4.8 * u, 8.2 * u, 4.5 * u, 12.6 * u);
    ctx.lineTo(-4.5 * u, 12.6 * u);
    ctx.quadraticCurveTo(-4.8 * u, 8.2 * u, -4.0 * u, 1.4 * u);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = PAL.inkSoft;
    ctx.lineWidth = inkW * 0.72;
    ctx.beginPath();
    ctx.moveTo(0, 2.0 * u);
    ctx.lineTo(0, 11.4 * u);
    ctx.stroke();

    if (pushOff > 0.25) {
      const soleH = (3.4 + pushOff * 5.2) * u;
      ctx.fillStyle = PAL.bootSole;
      ctx.strokeStyle = PAL.ink;
      ctx.lineWidth = inkW;
      ctx.beginPath();
      ctx.ellipse(0, 11.2 * u + soleH * 0.28, 4.2 * u, soleH * 0.62, 0, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = PAL.bootTread;
      ctx.lineWidth = inkW * 0.75;
      for (let t = -1; t <= 1; t++) {
        const ty = 11.2 * u + soleH * 0.28 + t * (soleH * 0.24);
        ctx.beginPath();
        ctx.moveTo(-2.7 * u, ty);
        ctx.lineTo(2.7 * u, ty);
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = PAL.bootSole;
      ctx.strokeStyle = PAL.ink;
      ctx.lineWidth = inkW;
      ctx.beginPath();
      ctx.roundRect(-4.8 * u, 11.8 * u, 9.6 * u, 2.6 * u, 1.1 * u);
      ctx.fill();
      ctx.stroke();
    }

    if (rimStrength > 0.05) {
      ctx.strokeStyle = `rgba(255, 206, 118, ${0.58 * rimStrength})`;
      ctx.lineWidth = inkW * 1.2;
      ctx.beginPath();
      ctx.moveTo(rimSide * 3.9 * u, 2.5 * u);
      ctx.lineTo(rimSide * 4.3 * u, 11.4 * u);
      ctx.stroke();
    }

    ctx.restore();
    return;
  }

  // Front or 3/4 view boot
  const toeShift =
    view === 'threeQuarter'
      ? (sideSign < 0 ? -0.9 : 2.3) * u
      : sideSign * (1.0 - pushOff * 0.35) * u;
  const bGrad = ctx.createLinearGradient(-4.5 * u + toeShift * 0.3, 1 * u, 5.5 * u + toeShift * 0.5, 13 * u);
  bGrad.addColorStop(0, PAL.bootDark);
  bGrad.addColorStop(0.45, PAL.bootMid);
  bGrad.addColorStop(0.85, PAL.bootLight);
  bGrad.addColorStop(1, PAL.bootDark);

  ctx.fillStyle = bGrad;
  ctx.strokeStyle = PAL.ink;
  ctx.beginPath();
  ctx.moveTo(-4.0 * u, 1.4 * u);
  ctx.lineTo(4.0 * u, 1.4 * u);
  ctx.quadraticCurveTo(4.5 * u + toeShift * 0.55, 6.6 * u, 5.3 * u + toeShift, 10.6 * u);
  ctx.quadraticCurveTo(5.5 * u + toeShift, 13.0 * u, 3.5 * u + toeShift * 0.85, 13.4 * u);
  ctx.lineTo(-3.5 * u + toeShift * 0.55, 13.4 * u);
  ctx.quadraticCurveTo(-5.2 * u + toeShift * 0.4, 13.0 * u, -4.8 * u + toeShift * 0.35, 10.4 * u);
  ctx.quadraticCurveTo(-4.4 * u, 6.2 * u, -4.0 * u, 1.4 * u);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Sole
  ctx.fillStyle = PAL.bootSole;
  ctx.beginPath();
  ctx.roundRect(-5.0 * u + toeShift * 0.55, 12.1 * u, 10.4 * u + Math.abs(toeShift) * 0.25, 2.5 * u, 1.2 * u);
  ctx.fill();
  ctx.stroke();

  // Toe dome specular
  ctx.fillStyle = 'rgba(232, 158, 102, 0.36)';
  ctx.beginPath();
  ctx.ellipse(toeShift * 0.72, 10.1 * u, 2.6 * u, 1.3 * u, 0, 0, TWO_PI);
  ctx.fill();

  // Criss-cross laces & bow
  ctx.strokeStyle = PAL.lace;
  ctx.lineWidth = inkW * 0.85;
  for (let i = 0; i < 3; i++) {
    const ly = (3.4 + i * 1.9) * u;
    const lx = toeShift * (0.12 + i * 0.12);
    ctx.beginPath();
    ctx.moveTo(lx - 1.8 * u, ly);
    ctx.lineTo(lx + 1.8 * u, ly + 0.52 * u);
    ctx.moveTo(lx + 1.8 * u, ly);
    ctx.lineTo(lx - 1.8 * u, ly + 0.52 * u);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.ellipse(-1.35 * u, 2.2 * u, 1.2 * u, 0.62 * u, -0.35, 0, TWO_PI);
  ctx.ellipse(1.35 * u, 2.2 * u, 1.2 * u, 0.62 * u, 0.35, 0, TWO_PI);
  ctx.stroke();

  if (rimStrength > 0.05) {
    ctx.strokeStyle = `rgba(255, 206, 118, ${0.65 * rimStrength})`;
    ctx.lineWidth = inkW * 1.25;
    const rx = rimSide * 4.1 * u + toeShift * 0.4;
    ctx.beginPath();
    ctx.moveTo(rimSide * 3.7 * u, 2.2 * u);
    ctx.quadraticCurveTo(rx * 1.05, 7.6 * u, rx, 11.8 * u);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draw a rolled overall ankle cuff centered at (x, y) tilted by `rot`.
 */
function drawRolledCuff(ctx, x, y, rot, width, u, opts = {}) {
  const { dim = 0, rimStrength = 0, rimSide = -1, inkW = 1 } = opts;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);

  const g = ctx.createLinearGradient(-width * 0.55, -2.5 * u, width * 0.55, 2.5 * u);
  g.addColorStop(0, dim > 0.2 ? PAL.overallDeep : PAL.overallDark);
  g.addColorStop(0.5, dim > 0.2 ? PAL.overallDark : PAL.overallCuff);
  g.addColorStop(1, dim > 0.2 ? PAL.overallDeep : PAL.overallDark);

  ctx.fillStyle = g;
  ctx.strokeStyle = PAL.ink;
  ctx.lineWidth = inkW;
  ctx.beginPath();
  ctx.roundRect(-width * 0.56, -3.2 * u, width * 1.12, 5.4 * u, 2.0 * u);
  ctx.fill();
  ctx.stroke();

  if (rimStrength > 0.05) {
    ctx.strokeStyle = `rgba(255, 214, 130, ${0.68 * rimStrength})`;
    ctx.lineWidth = inkW * 1.2;
    ctx.beginPath();
    ctx.moveTo(rimSide * width * 0.5, -2.4 * u);
    ctx.lineTo(rimSide * width * 0.5, 1.4 * u);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Helper: given a 2-segment leg (hip -> knee -> ankle), compute left/right contour points
 * around the thigh, knee, and ankle so we can draw a smooth bending trouser tube OR merge
 * it seamlessly into the overalls torso as ONE continuous polygon!
 */
function sideLegContour(leg, u) {
  const [hx, hy] = leg.hip;
  const [kx, ky] = leg.knee;
  const [ax, ay] = leg.ankle;

  const rHip = 6.3 * u;
  const rKnee = 5.4 * u;
  const rAnkle = 4.4 * u;

  // Normals perpendicular to thigh & shin
  const thC = Math.cos(leg.thighAng);
  const thS = Math.sin(leg.thighAng);
  const shC = Math.cos(leg.shinAng);
  const shS = Math.sin(leg.shinAng);
  const avgAng = (leg.thighAng + leg.shinAng) * 0.5;
  const knC = Math.cos(avgAng);
  const knS = Math.sin(avgAng);

  // Right-side (+x when vertical) and Left-side (-x when vertical) edge points
  return {
    hipR: [hx + thC * rHip, hy + thS * rHip],
    hipL: [hx - thC * rHip, hy - thS * rHip],
    kneeR: [kx + knC * rKnee, ky + knS * rKnee],
    kneeL: [kx - knC * rKnee, ky - knS * rKnee],
    ankleR: [ax + shC * rAnkle, ay + shS * rAnkle],
    ankleL: [ax - shC * rAnkle, ay - shS * rAnkle],
  };
}

/**
 * Draw the glowing brass lantern suspended from (0, 0) (bail grip point).
 */
function drawBrassLantern(ctx, u, opts) {
  const {
    swingRad = 0,
    flamePower = 1,
    lightStrength = 1,
    timeSec = 0,
    inkW = 1,
  } = opts;

  ctx.save();
  ctx.rotate(swingRad);

  ctx.strokeStyle = PAL.brassDark;
  ctx.lineWidth = inkW * 1.5;
  ctx.beginPath();
  ctx.arc(0, 2.4 * u, 2.8 * u, Math.PI * 1.02, Math.PI * 1.98);
  ctx.stroke();
  ctx.strokeStyle = PAL.brassLight;
  ctx.lineWidth = inkW * 0.65;
  ctx.beginPath();
  ctx.arc(0, 2.4 * u, 2.8 * u, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();

  ctx.fillStyle = PAL.brassMid;
  ctx.strokeStyle = PAL.ink;
  ctx.lineWidth = inkW * 0.9;
  ctx.beginPath();
  ctx.roundRect(-2.0 * u, 3.0 * u, 4.0 * u, 2.2 * u, 0.8 * u);
  ctx.fill();
  ctx.stroke();

  const capGrad = ctx.createLinearGradient(-6 * u, 5 * u, 6 * u, 8 * u);
  capGrad.addColorStop(0, PAL.brassDark);
  capGrad.addColorStop(0.45, PAL.brassLight);
  capGrad.addColorStop(1, PAL.brassDark);
  ctx.fillStyle = capGrad;
  ctx.beginPath();
  ctx.moveTo(-3.6 * u, 4.9 * u);
  ctx.lineTo(3.6 * u, 4.9 * u);
  ctx.lineTo(6.4 * u, 8.1 * u);
  ctx.lineTo(-6.4 * u, 8.1 * u);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  const glassGrad = ctx.createRadialGradient(0, 12.8 * u, 0.6 * u, 0, 13.0 * u, 6.2 * u);
  glassGrad.addColorStop(0, PAL.flameCore);
  glassGrad.addColorStop(0.45, PAL.flameMid);
  glassGrad.addColorStop(0.85, PAL.flameOuter);
  glassGrad.addColorStop(1, '#b6611c');
  ctx.fillStyle = glassGrad;
  ctx.beginPath();
  ctx.moveTo(-5.0 * u, 8.1 * u);
  ctx.lineTo(5.0 * u, 8.1 * u);
  ctx.lineTo(4.4 * u, 17.8 * u);
  ctx.lineTo(-4.4 * u, 17.8 * u);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  const flick = Math.sin(timeSec * 14.5) * 0.35 * u;
  const fScale = 0.94 + 0.1 * flamePower;
  ctx.fillStyle = PAL.flameCore;
  ctx.beginPath();
  ctx.moveTo(0, (10.2 - 0.5 * fScale) * u);
  ctx.quadraticCurveTo(2.1 * u * fScale + flick * 0.3, 13.2 * u, 0, 15.4 * u);
  ctx.quadraticCurveTo(-2.1 * u * fScale + flick * 0.3, 13.2 * u, 0, (10.2 - 0.5 * fScale) * u);
  ctx.fill();

  ctx.strokeStyle = PAL.brassDark;
  ctx.lineWidth = inkW * 0.95;
  ctx.beginPath();
  ctx.moveTo(-1.85 * u, 8.1 * u);
  ctx.lineTo(-1.6 * u, 17.8 * u);
  ctx.moveTo(1.85 * u, 8.1 * u);
  ctx.lineTo(1.6 * u, 17.8 * u);
  ctx.stroke();

  ctx.lineWidth = inkW * 0.7;
  ctx.beginPath();
  ctx.moveTo(-4.7 * u, 13.0 * u);
  ctx.lineTo(4.7 * u, 13.0 * u);
  ctx.stroke();

  ctx.fillStyle = capGrad;
  ctx.strokeStyle = PAL.ink;
  ctx.lineWidth = inkW * 0.9;
  ctx.beginPath();
  ctx.roundRect(-5.6 * u, 17.5 * u, 11.2 * u, 2.4 * u, 0.8 * u);
  ctx.fill();
  ctx.stroke();

  const haloAlpha = clamp(0.22 + 0.42 * lightStrength, 0.18, 0.68) * flamePower;
  const haloRadius = (18.5 + 8.5 * lightStrength) * u;
  drawGroundGlow(ctx, 0, 13.0 * u, haloRadius, 1, haloAlpha);

  ctx.restore();
}

/**
 * Draw an articulated billowy rolled-sleeve arm with a seamless wrist-to-hand flow.
 */
function drawArm(ctx, u, opts) {
  const {
    shoulderAngle = 0,
    reachOut = 0,
    sideSign = 1,
    hasLantern = false,
    lanternSwing = 0,
    flamePower = 1,
    lightStrength = 1,
    timeSec = 0,
    rimStrength = 0,
    inkW = 1,
    dim = 0,
  } = opts;

  let flameLocal = null;

  ctx.save();
  ctx.rotate(shoulderAngle);

  const elbowX = reachOut * 0.48 * u;
  const elbowY = 12.2 * u;
  const handX = reachOut * u;
  const handY = 23.0 * u;

  // Billowy puffed cream linen sleeve
  const sleeveGrad = ctx.createLinearGradient(-5.5 * u, -2 * u, 5.5 * u, elbowY + 2 * u);
  if (dim > 0) {
    sleeveGrad.addColorStop(0, PAL.shirtDark);
    sleeveGrad.addColorStop(0.55, PAL.shirtMid);
    sleeveGrad.addColorStop(1, PAL.shirtDark);
  } else {
    sleeveGrad.addColorStop(0, PAL.shirtLight);
    sleeveGrad.addColorStop(0.58, PAL.shirtMid);
    sleeveGrad.addColorStop(1, PAL.shirtDark);
  }

  ctx.fillStyle = sleeveGrad;
  ctx.strokeStyle = PAL.ink;
  ctx.lineWidth = inkW;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-4.0 * u, -2.4 * u);
  ctx.bezierCurveTo(4.2 * u, -3.4 * u, elbowX + 6.4 * u, elbowY * 0.38, elbowX + 4.8 * u, elbowY - 0.6 * u);
  ctx.quadraticCurveTo(elbowX + 4.4 * u, elbowY + 2.6 * u, elbowX + 0.4 * u, elbowY + 2.4 * u);
  ctx.lineTo(elbowX - 4.2 * u, elbowY + 1.6 * u);
  ctx.bezierCurveTo(-6.6 * u, elbowY * 0.52, -5.6 * u, 0.2 * u, -4.0 * u, -2.4 * u);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = 'rgba(130, 104, 82, 0.42)';
  ctx.lineWidth = inkW * 0.72;
  ctx.beginPath();
  ctx.moveTo(elbowX * 0.45 - 2.2 * u, elbowY * 0.68);
  ctx.quadraticCurveTo(elbowX * 0.65, elbowY * 0.8, elbowX * 0.8 + 2.6 * u, elbowY * 0.64);
  ctx.stroke();

  // Rolled sleeve cuff
  ctx.fillStyle = dim > 0 ? PAL.shirtDark : PAL.shirtLight;
  ctx.strokeStyle = PAL.ink;
  ctx.lineWidth = inkW;
  ctx.beginPath();
  ctx.ellipse(elbowX + 0.2 * u, elbowY + 1.2 * u, 4.6 * u, 2.25 * u, reachOut * -0.02, 0, TWO_PI);
  ctx.fill();
  ctx.stroke();

  if (rimStrength > 0.05) {
    ctx.strokeStyle = `rgba(255, 212, 124, ${0.7 * rimStrength})`;
    ctx.lineWidth = inkW * 1.15;
    ctx.beginPath();
    ctx.ellipse(elbowX + 0.2 * u, elbowY + 1.2 * u, 4.45 * u, 2.15 * u, reachOut * -0.02, 0.18, Math.PI - 0.18);
    ctx.stroke();
  }

  // Seamless forearm + hand unit (no harsh horizontal cut line across the wrist!)
  const skinGrad = ctx.createLinearGradient(elbowX - 2.5 * u, elbowY, handX + 2.5 * u, handY + 4 * u);
  skinGrad.addColorStop(0, PAL.skinLight);
  skinGrad.addColorStop(0.55, PAL.skinBase);
  skinGrad.addColorStop(1, PAL.skinShadow);

  const dx = handX - elbowX;
  const dy = handY - elbowY;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const ux = dx / len;
  const uy = dy / len;

  if (hasLantern) {
    // Tapered forearm flowing smoothly into the lantern-gripping hand
    ctx.fillStyle = skinGrad;
    ctx.beginPath();
    ctx.moveTo(elbowX + nx * 2.55 * u, elbowY + ny * 2.55 * u);
    ctx.lineTo(handX + nx * 1.75 * u, handY + ny * 1.75 * u);
    ctx.lineTo(handX - nx * 1.75 * u, handY - ny * 1.75 * u);
    ctx.lineTo(elbowX - nx * 2.55 * u, elbowY - ny * 2.55 * u);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = PAL.ink;
    ctx.lineWidth = inkW;
    ctx.beginPath();
    ctx.moveTo(elbowX + nx * 2.55 * u, elbowY + ny * 2.55 * u);
    ctx.lineTo(handX + nx * 1.75 * u, handY + ny * 1.75 * u);
    ctx.moveTo(elbowX - nx * 2.55 * u, elbowY - ny * 2.55 * u);
    ctx.lineTo(handX - nx * 1.75 * u, handY - ny * 1.75 * u);
    ctx.stroke();

    // Lantern hangs cleanly from the grip point
    ctx.save();
    ctx.translate(handX, handY + 0.8 * u);
    const counterRot = -shoulderAngle + lanternSwing;
    drawBrassLantern(ctx, u, {
      swingRad: counterRot,
      flamePower,
      lightStrength,
      timeSec,
      inkW,
    });
    ctx.restore();

    const fxInArm = handX - Math.sin(lanternSwing - shoulderAngle) * 13.0 * u;
    const fyInArm = handY + 0.8 * u + Math.cos(lanternSwing - shoulderAngle) * 13.0 * u;
    const ca = Math.cos(shoulderAngle);
    const sa = Math.sin(shoulderAngle);
    flameLocal = [fxInArm * ca - fyInArm * sa, fxInArm * sa + fyInArm * ca];

    // Sculpted hand wrapping naturally over the top of the brass lantern bail
    ctx.save();
    ctx.translate(handX, handY + 0.45 * u);
    ctx.rotate(-shoulderAngle * 0.55 + lanternSwing * 0.25);

    const gripGrad = ctx.createLinearGradient(0, -2.4 * u, 0, 2.8 * u);
    gripGrad.addColorStop(0, PAL.skinLight);
    gripGrad.addColorStop(0.55, PAL.skinBase);
    gripGrad.addColorStop(1, PAL.skinShadow);

    // Back of hand / rounded knuckle bridge + 4 scalloped curled fingertips gripping the bail
    ctx.fillStyle = gripGrad;
    ctx.strokeStyle = PAL.ink;
    ctx.lineWidth = inkW * 0.9;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-2.6 * u, -1.2 * u);
    ctx.quadraticCurveTo(0, -2.5 * u, 2.6 * u, -1.2 * u);
    ctx.quadraticCurveTo(3.4 * u, -0.1 * u, 3.0 * u, 1.35 * u);
    // Four softly scalloped curled finger pads wrapping over the brass ring
    ctx.quadraticCurveTo(2.3 * u, 2.35 * u, 1.45 * u, 1.95 * u);
    ctx.quadraticCurveTo(0.75 * u, 2.55 * u, 0.0, 2.05 * u);
    ctx.quadraticCurveTo(-0.75 * u, 2.55 * u, -1.45 * u, 1.95 * u);
    ctx.quadraticCurveTo(-2.3 * u, 2.3 * u, -2.95 * u, 1.3 * u);
    ctx.quadraticCurveTo(-3.35 * u, -0.1 * u, -2.6 * u, -1.2 * u);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Soft tucked thumb tip on the inner side of the bail
    const tSide = -sideSign;
    ctx.fillStyle = PAL.skinBase;
    ctx.beginPath();
    ctx.ellipse(tSide * 2.55 * u, 0.55 * u, 1.05 * u, 1.35 * u, tSide * 0.35, 0, TWO_PI);
    ctx.fill();
    ctx.stroke();

    // Subtle curved finger creases between knuckles
    ctx.strokeStyle = PAL.inkSoft;
    ctx.lineWidth = inkW * 0.62;
    for (const fx of [-1.42 * u, 0, 1.42 * u]) {
      ctx.beginPath();
      ctx.moveTo(fx, -0.35 * u);
      ctx.quadraticCurveTo(fx + 0.1 * u, 0.85 * u, fx, 1.85 * u);
      ctx.stroke();
    }

    // Warm golden lantern glow catching the underside of her curled fingers
    if (rimStrength > 0.05) {
      ctx.strokeStyle = `rgba(255, 212, 126, ${0.72 * rimStrength})`;
      ctx.lineWidth = inkW * 0.95;
      ctx.beginPath();
      ctx.moveTo(-2.2 * u, 1.8 * u);
      ctx.quadraticCurveTo(0, 2.45 * u, 2.2 * u, 1.8 * u);
      ctx.stroke();
    }

    ctx.restore();
  } else {
    // Seamless tapered forearm flowing directly into a sculpted relaxed storybook hand!
    // Forearm body (open at the wrist so palm connects cleanly with zero seam)
    ctx.fillStyle = skinGrad;
    ctx.beginPath();
    ctx.moveTo(elbowX + nx * 2.55 * u, elbowY + ny * 2.55 * u);
    ctx.lineTo(handX + nx * 1.62 * u, handY + ny * 1.62 * u);
    ctx.lineTo(handX - nx * 1.62 * u, handY - ny * 1.62 * u);
    ctx.lineTo(elbowX - nx * 2.55 * u, elbowY - ny * 2.55 * u);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = PAL.ink;
    ctx.lineWidth = inkW;
    ctx.beginPath();
    ctx.moveTo(elbowX + nx * 2.55 * u, elbowY + ny * 2.55 * u);
    ctx.lineTo(handX + nx * 1.62 * u, handY + ny * 1.62 * u);
    ctx.moveTo(elbowX - nx * 2.55 * u, elbowY - ny * 2.55 * u);
    ctx.lineTo(handX - nx * 1.62 * u, handY - ny * 1.62 * u);
    ctx.stroke();

    // Sculpted relaxed hand with natural inward thumb + softly curled fingers
    const armAng = Math.atan2(dy, dx) - Math.PI * 0.5;
    // Flip horizontally so the thumb always faces naturally inward toward Flora's body
    const handFlip = sideSign >= 0 ? 1 : -1;

    ctx.save();
    ctx.translate(handX, handY);
    ctx.rotate(armAng);
    ctx.scale(handFlip, 1);

    const hGrad = ctx.createLinearGradient(-2.4 * u, -0.5 * u, 2.6 * u, 6.2 * u);
    hGrad.addColorStop(0, PAL.skinLight);
    hGrad.addColorStop(0.55, PAL.skinBase);
    hGrad.addColorStop(1, PAL.skinShadow);

    ctx.fillStyle = hGrad;
    ctx.beginPath();
    // Start at inner wrist (-x = thumb/body side, +x = outer pinky side)
    ctx.moveTo(-1.62 * u, -0.4 * u);
    // Softly curved inward thumb
    ctx.quadraticCurveTo(-2.85 * u, 1.0 * u, -3.05 * u, 2.75 * u);
    ctx.quadraticCurveTo(-3.0 * u, 3.75 * u, -2.1 * u, 3.65 * u);
    ctx.quadraticCurveTo(-1.45 * u, 3.45 * u, -1.25 * u, 2.55 * u);
    // Index finger gently curving inward
    ctx.quadraticCurveTo(-1.3 * u, 4.4 * u, -0.75 * u, 5.75 * u);
    ctx.quadraticCurveTo(-0.25 * u, 6.4 * u, 0.32 * u, 5.95 * u);
    // Middle finger (longest, soft natural curve)
    ctx.quadraticCurveTo(0.85 * u, 6.45 * u, 1.42 * u, 5.75 * u);
    // Ring & pinky tapering gracefully along outer palm
    ctx.quadraticCurveTo(2.15 * u, 5.3 * u, 2.35 * u, 4.0 * u);
    ctx.quadraticCurveTo(2.65 * u, 2.1 * u, 1.62 * u, -0.4 * u);
    ctx.closePath();
    ctx.fill();

    // Stroke only the outer hand & finger contour (leaving top wrist open so it blends seamlessly!)
    ctx.strokeStyle = PAL.ink;
    ctx.lineWidth = inkW * 0.92;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-1.62 * u, -0.2 * u);
    ctx.quadraticCurveTo(-2.85 * u, 1.0 * u, -3.05 * u, 2.75 * u);
    ctx.quadraticCurveTo(-3.0 * u, 3.75 * u, -2.1 * u, 3.65 * u);
    ctx.quadraticCurveTo(-1.45 * u, 3.45 * u, -1.25 * u, 2.55 * u);
    ctx.quadraticCurveTo(-1.3 * u, 4.4 * u, -0.75 * u, 5.75 * u);
    ctx.quadraticCurveTo(-0.25 * u, 6.4 * u, 0.32 * u, 5.95 * u);
    ctx.quadraticCurveTo(0.85 * u, 6.45 * u, 1.42 * u, 5.75 * u);
    ctx.quadraticCurveTo(2.15 * u, 5.3 * u, 2.35 * u, 4.0 * u);
    ctx.quadraticCurveTo(2.65 * u, 2.1 * u, 1.62 * u, -0.2 * u);
    ctx.stroke();

    // Delicate inner palm crease & finger separation lines
    ctx.strokeStyle = PAL.inkSoft;
    ctx.lineWidth = inkW * 0.6;
    ctx.beginPath();
    // Between index & middle finger
    ctx.moveTo(0.18 * u, 3.4 * u);
    ctx.quadraticCurveTo(0.26 * u, 4.7 * u, 0.25 * u, 5.75 * u);
    // Between middle & ring finger
    ctx.moveTo(1.18 * u, 3.3 * u);
    ctx.quadraticCurveTo(1.3 * u, 4.45 * u, 1.32 * u, 5.45 * u);
    ctx.stroke();

    ctx.restore();
  }

  ctx.restore();
  return flameLocal;
}

function drawDaisyPin(ctx, x, y, r, inkW) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#fcf8ee';
  ctx.strokeStyle = PAL.ink;
  ctx.lineWidth = inkW * 0.65;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TWO_PI - Math.PI * 0.5;
    ctx.save();
    ctx.rotate(a);
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.68, r * 0.38, r * 0.56, 0, 0, TWO_PI);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = '#e7a432';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.36, 0, TWO_PI);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawTuckedGlove(ctx, x, y, u, tilt, inkW) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);

  const gGrad = ctx.createLinearGradient(-3 * u, 0, 4 * u, 10 * u);
  gGrad.addColorStop(0, PAL.gloveLight);
  gGrad.addColorStop(0.55, PAL.gloveMid);
  gGrad.addColorStop(1, PAL.gloveDark);

  ctx.fillStyle = gGrad;
  ctx.strokeStyle = PAL.ink;
  ctx.lineWidth = inkW * 0.85;
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.moveTo(-2.7 * u, 0);
  ctx.lineTo(2.9 * u, 0);
  ctx.lineTo(3.4 * u, 6.2 * u);
  ctx.quadraticCurveTo(3.5 * u, 9.2 * u, 2.2 * u, 9.2 * u);
  ctx.lineTo(1.5 * u, 6.4 * u);
  ctx.lineTo(1.1 * u, 9.8 * u);
  ctx.quadraticCurveTo(0.2 * u, 10.4 * u, -0.4 * u, 9.4 * u);
  ctx.lineTo(-0.6 * u, 6.4 * u);
  ctx.lineTo(-1.5 * u, 9.0 * u);
  ctx.quadraticCurveTo(-2.6 * u, 9.0 * u, -2.5 * u, 6.6 * u);
  ctx.lineTo(-3.6 * u, 5.2 * u);
  ctx.quadraticCurveTo(-4.0 * u, 3.6 * u, -2.7 * u, 2.6 * u);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = PAL.gloveLight;
  ctx.beginPath();
  ctx.roundRect(-3.2 * u, -1.5 * u, 6.5 * u, 2.4 * u, 0.9 * u);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

/**
 * Draw ONE unified seamless overalls + bending legs silhouette for FRONT, 3/4, or BACK!
 * Zero dark cut-line across the hips: the overalls cloth flows continuously from bib
 * through waist, hips, bending knees, and down to the rolled ankle cuffs!
 */
function drawUnifiedFrontBackOveralls(ctx, u, opts) {
  const {
    view = 'front',
    isWalking = false,
    sSin = 0,
    isMaster34 = false,
    legScaleY = 1,
    rimStrength = 0,
    rimSide = -1,
    inkW = 1,
  } = opts;

  const isBack = view === 'back';
  const shift = isMaster34 ? 1.2 * u : 0;

  // Per-leg stride geometry (smooth foreshortening + subtle knee curve, NO hip cut!)
  const leftFwd = isWalking ? -sSin : 0; // +1 stepping forward, -1 trailing back
  const rightFwd = isWalking ? sSin : 0;

  const buildLegGeom = (sideSign, fwd) => {
    const trailing = clamp(-fwd, 0, 1);
    const leading = clamp(fwd, 0, 1);
    const scale = isWalking ? 1 + leading * 0.03 - trailing * 0.085 : 1;
    const ankleY = (34.2 * legScaleY - trailing * 5.6 * legScaleY + leading * 1.1 * legScaleY) * u;
    const kneeY = ankleY * 0.52;
    // Slight natural knee/ankle shift during stride & contrapposto
    const baseCx = sideSign * 5.7 * u;
    const contrapposto = isMaster34 ? (sideSign < 0 ? -1.4 * u : 1.0 * u) : 0;
    const kneeX = baseCx + contrapposto * 0.55 - sideSign * trailing * 0.65 * u;
    const ankleX = baseCx + contrapposto - sideSign * trailing * 0.9 * u;
    const widthBoost = legScaleY < 0.85 ? 1.08 : 1;
    const outerHalfW = 5.4 * widthBoost * u * scale;
    const kneeHalfW = 4.9 * widthBoost * u * scale;
    const ankleHalfW = 4.35 * widthBoost * u * scale;

    return {
      sideSign,
      fwd,
      trailing,
      leading,
      scale,
      kneeX,
      kneeY,
      ankleX,
      ankleY,
      outerHalfW,
      kneeHalfW,
      ankleHalfW,
      hasCargoPocket: isBack ? sideSign > 0 : sideSign < 0,
      rim: sideSign === rimSide ? rimStrength : rimStrength * 0.25,
    };
  };

  const L = buildLegGeom(-1, leftFwd);
  const R = buildLegGeom(1, rightFwd);

  // Cream collared shirt upper chest/back behind bib
  const shGrad = ctx.createLinearGradient(-11 * u, -26 * u, 11 * u, -12 * u);
  shGrad.addColorStop(0, PAL.shirtDark);
  shGrad.addColorStop(0.45, PAL.shirtLight);
  shGrad.addColorStop(1, PAL.shirtMid);
  ctx.fillStyle = shGrad;
  ctx.strokeStyle = PAL.ink;
  ctx.lineWidth = inkW;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-10.4 * u, -24.0 * u);
  ctx.quadraticCurveTo(0, -27.2 * u, 10.4 * u, -24.0 * u);
  ctx.lineTo(9.4 * u, -10.0 * u);
  ctx.lineTo(-9.4 * u, -10.0 * u);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Draw boots BEHIND the overalls & cuffs (trailing boot first, leading boot second)
  const bootOrder = [L, R].sort((a, b) => a.fwd - b.fwd);
  for (const leg of bootOrder) {
    ctx.save();
    ctx.translate(leg.ankleX, leg.ankleY + 1.8 * u);
    ctx.scale(leg.scale, leg.scale);
    drawBoot(ctx, u, {
      view,
      sideSign: leg.sideSign,
      pushOff: leg.trailing,
      rimStrength: leg.rim,
      rimSide,
      inkW,
    });
    ctx.restore();
  }

  // --- ONE CONTINUOUS UNIFIED OVERALLS SILHOUETTE (bib -> waist -> hips -> BOTH legs!) ---
  const ovGrad = ctx.createLinearGradient(-12 * u, -20 * u, 12 * u, 28 * u);
  ovGrad.addColorStop(0, PAL.overallDark);
  ovGrad.addColorStop(0.42, PAL.overallMid);
  ovGrad.addColorStop(0.76, PAL.overallLight);
  ovGrad.addColorStop(1, PAL.overallDark);

  const crotchY = 5.6 * u;
  const buildUnifiedPath = () => {
    ctx.beginPath();
    // Top of bib / back panel
    ctx.moveTo(-8.4 * u, -11.2 * u);
    if (!isBack) {
      ctx.lineTo(-7.2 * u + shift * 0.4, -21.4 * u);
      ctx.lineTo(7.2 * u + shift * 0.4, -21.4 * u);
      ctx.lineTo(8.4 * u, -11.2 * u);
    } else {
      ctx.lineTo(-6.6 * u, -18.5 * u);
      ctx.quadraticCurveTo(0, -20.2 * u, 6.6 * u, -18.5 * u);
      ctx.lineTo(8.4 * u, -11.2 * u);
    }
    // Right hip -> right outer thigh -> right knee -> right ankle
    ctx.bezierCurveTo(11.6 * u, -5.6 * u, 12.2 * u, 1.5 * u, R.kneeX + R.kneeHalfW, R.kneeY);
    ctx.quadraticCurveTo(R.kneeX + R.kneeHalfW * 0.96, (R.kneeY + R.ankleY) * 0.52, R.ankleX + R.ankleHalfW, R.ankleY);
    // Across right ankle hem
    ctx.lineTo(R.ankleX - R.ankleHalfW, R.ankleY);
    // Up right inner leg to crotch
    ctx.quadraticCurveTo(R.kneeX - R.kneeHalfW * 0.92, (R.kneeY + R.ankleY) * 0.5, R.kneeX - R.kneeHalfW * 0.92, R.kneeY);
    ctx.quadraticCurveTo(1.2 * u, (crotchY + R.kneeY) * 0.45, 0, crotchY);
    // Down left inner leg from crotch
    ctx.quadraticCurveTo(-1.2 * u, (crotchY + L.kneeY) * 0.45, L.kneeX + L.kneeHalfW * 0.92, L.kneeY);
    ctx.quadraticCurveTo(L.kneeX + L.kneeHalfW * 0.92, (L.kneeY + L.ankleY) * 0.5, L.ankleX + L.ankleHalfW, L.ankleY);
    // Across left ankle hem
    ctx.lineTo(L.ankleX - L.ankleHalfW, L.ankleY);
    // Up left outer shin -> knee -> thigh -> hip -> waist
    ctx.quadraticCurveTo(L.kneeX - L.kneeHalfW * 0.96, (L.kneeY + L.ankleY) * 0.52, L.kneeX - L.kneeHalfW, L.kneeY);
    ctx.bezierCurveTo(-12.2 * u, 1.5 * u, -11.6 * u, -5.6 * u, -8.4 * u, -11.2 * u);
    ctx.closePath();
  };

  buildUnifiedPath();
  ctx.fillStyle = ovGrad;
  ctx.fill();

  // Subtle depth shading clipped cleanly INSIDE the unified overalls silhouette!
  ctx.save();
  buildUnifiedPath();
  ctx.clip();

  // Gently darken the trailing leg inside the seamless cloth so stride depth pops!
  for (const leg of [L, R]) {
    const dimAmt = leg.trailing * 0.34 + (isMaster34 && leg.sideSign > 0 ? 0.16 : 0);
    if (dimAmt > 0.02) {
      const sx0 = leg.sideSign < 0 ? -15 * u : 0;
      const dg = ctx.createLinearGradient(0, -1 * u, 0, leg.ankleY);
      dg.addColorStop(0, 'rgba(26, 36, 17, 0)');
      dg.addColorStop(0.25, `rgba(26, 36, 17, ${dimAmt})`);
      dg.addColorStop(1, `rgba(26, 36, 17, ${dimAmt * 1.15})`);
      ctx.fillStyle = dg;
      ctx.fillRect(sx0, -2 * u, 15 * u, leg.ankleY + 4 * u);
    }
  }

  // Warm amber lantern rim-light continuously along lantern-facing hip & trouser edge
  if (rimStrength > 0.05) {
    const rLeg = rimSide < 0 ? L : R;
    const rimGrad = ctx.createLinearGradient(rimSide * 3 * u, 0, rimSide * 12 * u, 0);
    rimGrad.addColorStop(0, 'rgba(255, 206, 118, 0)');
    rimGrad.addColorStop(1, `rgba(255, 206, 118, ${0.52 * rimStrength})`);
    ctx.fillStyle = rimGrad;
    ctx.fillRect(rimSide < 0 ? -14 * u : 0, -14 * u, 14 * u, rLeg.ankleY + 18 * u);
  }

  // Soft curved cloth folds at the hips & knees (gentle painterly shading, NOT hard cut lines!)
  ctx.strokeStyle = 'rgba(30, 42, 19, 0.36)';
  ctx.lineWidth = inkW * 0.78;
  for (const leg of [L, R]) {
    // Hip flexion crease when stepping forward
    if (leg.leading > 0.12) {
      ctx.beginPath();
      ctx.moveTo(leg.sideSign * 1.6 * u, 2.2 * u);
      ctx.quadraticCurveTo(leg.sideSign * 5.6 * u, 4.4 * u, leg.sideSign * 9.8 * u, 2.4 * u);
      ctx.stroke();
    }
    // Subtle knee fabric fold
    ctx.beginPath();
    ctx.moveTo(leg.kneeX - leg.kneeHalfW * 0.55, leg.kneeY);
    ctx.quadraticCurveTo(leg.kneeX, leg.kneeY + (1.2 + leg.leading * 1.0) * u, leg.kneeX + leg.kneeHalfW * 0.55, leg.kneeY - 0.5 * u);
    ctx.stroke();
  }

  ctx.restore();

  // Single clean outer ink contour around the ENTIRE overalls silhouette!
  buildUnifiedPath();
  ctx.strokeStyle = PAL.ink;
  ctx.lineWidth = inkW;
  ctx.stroke();

  // Rolled cuffs over ankles
  for (const leg of [L, R]) {
    drawRolledCuff(ctx, leg.ankleX, leg.ankleY - 1.0 * u, 0, leg.ankleHalfW * 2.08, u, {
      dim: leg.trailing * 0.5,
      rimStrength: leg.rim,
      rimSide,
      inkW,
    });
  }

  // Side thigh cargo pocket (follows the right thigh naturally!)
  const pocketLeg = isBack ? R : L;
  ctx.save();
  const px = pocketLeg.kneeX + pocketLeg.sideSign * 1.8 * u;
  const py = pocketLeg.kneeY - 5.2 * u;
  ctx.fillStyle = pocketLeg.trailing > 0.4 ? PAL.overallDark : PAL.overallMid;
  ctx.strokeStyle = PAL.ink;
  ctx.lineWidth = inkW * 0.82;
  ctx.beginPath();
  ctx.roundRect(px - 2.9 * u, py, 5.8 * u, 7.2 * u, 1.3 * u);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(px - 2.5 * u, py + 1.9 * u);
  ctx.lineTo(px + 2.5 * u, py + 1.9 * u);
  ctx.stroke();
  ctx.restore();

  // Waistband belt strip + belt loops
  ctx.fillStyle = PAL.overallDark;
  ctx.strokeStyle = PAL.ink;
  ctx.lineWidth = inkW;
  ctx.beginPath();
  ctx.roundRect(-9.2 * u, -9.6 * u, 18.4 * u, 2.9 * u, 1.0 * u);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = PAL.overallMid;
  ctx.fillRect(-5.0 * u, -10.0 * u, 1.5 * u, 3.6 * u);
  ctx.fillRect(3.5 * u, -10.0 * u, 1.5 * u, 3.6 * u);

  if (!isBack) {
    // Overall shoulder straps
    ctx.fillStyle = PAL.overallMid;
    ctx.beginPath();
    ctx.moveTo(-7.4 * u + shift * 0.2, -25.2 * u);
    ctx.lineTo(-4.8 * u + shift * 0.3, -25.2 * u);
    ctx.lineTo(-4.2 * u + shift * 0.4, -20.4 * u);
    ctx.lineTo(-7.0 * u + shift * 0.4, -20.4 * u);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(4.8 * u + shift * 0.3, -25.2 * u);
    ctx.lineTo(7.4 * u + shift * 0.2, -25.2 * u);
    ctx.lineTo(7.0 * u + shift * 0.4, -20.4 * u);
    ctx.lineTo(4.2 * u + shift * 0.4, -20.4 * u);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Brass buckles (cleanly above daisy!)
    ctx.fillStyle = PAL.brassLight;
    ctx.lineWidth = inkW * 0.8;
    ctx.beginPath();
    ctx.roundRect(-6.8 * u + shift * 0.4, -21.7 * u, 2.8 * u, 2.3 * u, 0.5 * u);
    ctx.roundRect(4.0 * u + shift * 0.4, -21.7 * u, 2.8 * u, 2.3 * u, 0.5 * u);
    ctx.fill();
    ctx.stroke();

    // Bib front pocket
    ctx.fillStyle = PAL.overallMid;
    ctx.beginPath();
    ctx.roundRect(-4.6 * u + shift * 0.45, -18.2 * u, 9.2 * u, 6.0 * u, [0.8 * u, 0.8 * u, 2.2 * u, 2.2 * u]);
    ctx.fill();
    ctx.stroke();

    // Soft center fly stitch (subtle, not harsh)
    ctx.strokeStyle = PAL.inkSoft;
    ctx.lineWidth = inkW * 0.72;
    ctx.beginPath();
    ctx.moveTo(shift * 0.4, -6.5 * u);
    ctx.lineTo(shift * 0.4, 3.6 * u);
    ctx.stroke();

    // Crisp white daisy pinned neatly on lower-right corner of bib pocket (zero overlap with buckle!)
    drawDaisyPin(ctx, 4.3 * u + shift * 0.45, -16.2 * u, 2.35 * u, inkW);

    // Tucked suede gardening glove on viewer-left hip
    drawTuckedGlove(ctx, -6.9 * u + shift * 0.2, -4.6 * u, u, 0.16, inkW);
  } else {
    // Back Y/V overall straps
    ctx.fillStyle = PAL.overallMid;
    ctx.beginPath();
    ctx.moveTo(-7.2 * u, -25.2 * u);
    ctx.lineTo(-4.4 * u, -25.2 * u);
    ctx.lineTo(-1.2 * u, -18.2 * u);
    ctx.lineTo(-4.4 * u, -17.6 * u);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(4.4 * u, -25.2 * u);
    ctx.lineTo(7.2 * u, -25.2 * u);
    ctx.lineTo(4.4 * u, -17.6 * u);
    ctx.lineTo(1.2 * u, -18.2 * u);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Twin stitched back pockets
    ctx.fillStyle = PAL.overallMid;
    ctx.lineWidth = inkW * 0.85;
    for (const sx of [-5.2 * u, 5.2 * u]) {
      ctx.beginPath();
      ctx.moveTo(sx - 3.3 * u, -4.2 * u);
      ctx.lineTo(sx + 3.3 * u, -4.2 * u);
      ctx.lineTo(sx + 2.9 * u, 1.8 * u);
      ctx.lineTo(sx, 3.3 * u);
      ctx.lineTo(sx - 2.9 * u, 1.8 * u);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
}

/**
 * Draw ONE unified seamless side-view overalls + 2-bone knee-bent legs silhouette!
 * Far leg bends cleanly behind with depth shading; near leg merges seamlessly into the
 * overalls waist/bib with zero dark cut-line across the hip!
 */
function drawUnifiedSideOveralls(ctx, u, opts) {
  const {
    dir = 1,
    isWalking = false,
    walkCycle = 0,
    amp = 1,
    legScaleY = 1,
    rimStrength = 0,
    inkW = 1,
  } = opts;

  // Solve 2-bone knee-bent legs (in canonical facing-right space, mirrored if dir < 0)
  const nearLeg = solveSideLeg(u, 0.8 * u, 1, walkCycle, isWalking, amp, legScaleY);
  const farLeg = solveSideLeg(u, -0.8 * u, 1, walkCycle + Math.PI, isWalking, amp, legScaleY);

  ctx.save();
  if (dir < 0) ctx.scale(-1, 1);

  ctx.lineWidth = inkW;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // --- 1. Far boot + Far 2-bone bent trouser leg (behind torso/near leg) ---
  ctx.save();
  ctx.translate(farLeg.ankle[0], farLeg.ankle[1] + 1.8 * u);
  drawBoot(ctx, u, {
    view: 'side',
    dir: 1,
    pushOff: farLeg.pushOff,
    rimStrength: rimStrength * 0.4,
    inkW,
  });
  ctx.restore();

  {
    const fc = sideLegContour(farLeg, u);
    const fg = ctx.createLinearGradient(-8 * u, 0, 8 * u, 30 * u);
    fg.addColorStop(0, PAL.overallDeep);
    fg.addColorStop(0.55, PAL.overallDark);
    fg.addColorStop(1, PAL.overallDeep);

    ctx.fillStyle = fg;
    ctx.strokeStyle = PAL.ink;
    ctx.beginPath();
    ctx.moveTo(fc.hipL[0], fc.hipL[1] - 4 * u);
    ctx.lineTo(fc.hipR[0], fc.hipR[1] - 4 * u);
    ctx.quadraticCurveTo(fc.kneeR[0] + 0.8 * u, fc.kneeR[1], fc.ankleR[0], fc.ankleR[1]);
    ctx.lineTo(fc.ankleL[0], fc.ankleL[1]);
    ctx.quadraticCurveTo(fc.kneeL[0] - 0.6 * u, fc.kneeL[1], fc.hipL[0], fc.hipL[1] - 4 * u);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    drawRolledCuff(ctx, farLeg.ankle[0], farLeg.ankle[1] - 0.8 * u, farLeg.shinAng, 8.8 * u, u, {
      dim: 0.65,
      rimStrength: rimStrength * 0.35,
      rimSide: 1,
      inkW,
    });
  }

  // --- 2. Cream shirt upper torso ---
  const shGrad = ctx.createLinearGradient(-7 * u, -26 * u, 8 * u, -10 * u);
  shGrad.addColorStop(0, PAL.shirtDark);
  shGrad.addColorStop(0.55, PAL.shirtMid);
  shGrad.addColorStop(1, PAL.shirtLight);
  ctx.fillStyle = shGrad;
  ctx.strokeStyle = PAL.ink;
  ctx.beginPath();
  ctx.moveTo(-6.2 * u, -24.8 * u);
  ctx.quadraticCurveTo(0.5 * u, -27.0 * u, 6.4 * u, -24.0 * u);
  ctx.quadraticCurveTo(8.4 * u, -17.5 * u, 7.0 * u, -9.0 * u);
  ctx.lineTo(-6.8 * u, -9.0 * u);
  ctx.quadraticCurveTo(-8.0 * u, -17.0 * u, -6.2 * u, -24.8 * u);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // --- 3. Near boot (drawn behind near leg + cuff) ---
  ctx.save();
  ctx.translate(nearLeg.ankle[0], nearLeg.ankle[1] + 1.8 * u);
  drawBoot(ctx, u, {
    view: 'side',
    dir: 1,
    pushOff: nearLeg.pushOff,
    rimStrength,
    inkW,
  });
  ctx.restore();

  // --- 4. ONE UNIFIED SIDE OVERALLS (bib -> waist -> near thigh -> BENT KNEE -> near ankle!) ---
  const nc = sideLegContour(nearLeg, u);
  const ovGrad = ctx.createLinearGradient(-9 * u, -18 * u, 10 * u, 30 * u);
  ovGrad.addColorStop(0, PAL.overallDark);
  ovGrad.addColorStop(0.5, PAL.overallMid);
  ovGrad.addColorStop(0.88, PAL.overallLight);
  ovGrad.addColorStop(1, PAL.overallDark);

  const buildSideOverallsPath = () => {
    ctx.beginPath();
    // Back rise -> front bib
    ctx.moveTo(-6.8 * u, -14.2 * u);
    ctx.quadraticCurveTo(-2.5 * u, -12.8 * u, 1.5 * u, -14.4 * u);
    ctx.lineTo(2.4 * u, -22.4 * u);
    ctx.lineTo(7.2 * u, -21.6 * u);
    // Front torso -> front hip -> front of near thigh -> bent knee cap -> front ankle
    ctx.quadraticCurveTo(8.8 * u, -13.0 * u, 8.0 * u, -4.0 * u);
    ctx.quadraticCurveTo(
      Math.max(8.2 * u, nc.hipR[0] + 1.2 * u),
      (nc.hipR[1] + nc.kneeR[1]) * 0.25,
      nc.kneeR[0] + 1.0 * u,
      nc.kneeR[1]
    );
    ctx.quadraticCurveTo(
      (nc.kneeR[0] + nc.ankleR[0]) * 0.5 + 0.6 * u,
      (nc.kneeR[1] + nc.ankleR[1]) * 0.5,
      nc.ankleR[0],
      nc.ankleR[1]
    );
    // Across near ankle hem
    ctx.lineTo(nc.ankleL[0], nc.ankleL[1]);
    // Back of near shin -> inner bent knee crease -> back of near thigh -> seat -> waist
    ctx.quadraticCurveTo(
      (nc.kneeL[0] + nc.ankleL[0]) * 0.5 - 0.3 * u,
      (nc.kneeL[1] + nc.ankleL[1]) * 0.5,
      nc.kneeL[0] - 0.5 * u,
      nc.kneeL[1]
    );
    ctx.quadraticCurveTo(
      Math.min(-8.4 * u, nc.hipL[0] - 1.5 * u),
      (nc.hipL[1] + nc.kneeL[1]) * 0.3,
      -8.0 * u,
      -6.2 * u
    );
    ctx.closePath();
  };

  buildSideOverallsPath();
  ctx.fillStyle = ovGrad;
  ctx.fill();

  // Soft interior knee-fold crease + warm amber rim-light clipped cleanly inside
  ctx.save();
  buildSideOverallsPath();
  ctx.clip();

  // Painterly fabric fold behind bent knee
  ctx.strokeStyle = 'rgba(28, 40, 18, 0.42)';
  ctx.lineWidth = inkW * 0.8;
  ctx.beginPath();
  ctx.moveTo(nc.kneeL[0], nc.kneeL[1] - 1.0 * u);
  ctx.quadraticCurveTo(nearLeg.knee[0] + 0.6 * u, nearLeg.knee[1] + 0.8 * u, nc.kneeR[0] - 1.6 * u, nc.kneeR[1] + 0.6 * u);
  ctx.stroke();

  if (rimStrength > 0.05) {
    ctx.strokeStyle = `rgba(255, 208, 120, ${0.58 * rimStrength})`;
    ctx.lineWidth = inkW * 1.4;
    ctx.beginPath();
    ctx.moveTo(7.2 * u, -21.0 * u);
    ctx.quadraticCurveTo(8.8 * u, -9.0 * u, nc.kneeR[0] + 0.6 * u, nc.kneeR[1]);
    ctx.lineTo(nc.ankleR[0], nc.ankleR[1]);
    ctx.stroke();
  }
  ctx.restore();

  // Single crisp outer ink contour around the ENTIRE side overalls!
  buildSideOverallsPath();
  ctx.strokeStyle = PAL.ink;
  ctx.lineWidth = inkW;
  ctx.stroke();

  // Near rolled ankle cuff tilted naturally with the bent shin!
  drawRolledCuff(ctx, nearLeg.ankle[0], nearLeg.ankle[1] - 0.8 * u, nearLeg.shinAng, 9.0 * u, u, {
    dim: 0,
    rimStrength,
    rimSide: 1,
    inkW,
  });

  // Side cargo pocket on her right thigh (when facing East, dir > 0)
  if (dir > 0) {
    ctx.save();
    const pmx = (nearLeg.hip[0] + nearLeg.knee[0]) * 0.52;
    const pmy = (nearLeg.hip[1] + nearLeg.knee[1]) * 0.56;
    ctx.translate(pmx, pmy);
    ctx.rotate(nearLeg.thighAng);
    ctx.fillStyle = PAL.overallMid;
    ctx.strokeStyle = PAL.ink;
    ctx.lineWidth = inkW * 0.82;
    ctx.beginPath();
    ctx.roundRect(-2.8 * u, -3.2 * u, 5.6 * u, 6.8 * u, 1.2 * u);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-2.4 * u, -1.4 * u);
    ctx.lineTo(2.4 * u, -1.4 * u);
    ctx.stroke();
    ctx.restore();
  }

  // Shoulder strap + brass buckle
  ctx.fillStyle = PAL.overallDark;
  ctx.strokeStyle = PAL.ink;
  ctx.lineWidth = inkW;
  ctx.beginPath();
  ctx.moveTo(-4.0 * u, -25.4 * u);
  ctx.lineTo(1.2 * u, -25.2 * u);
  ctx.lineTo(6.4 * u, -21.6 * u);
  ctx.lineTo(3.4 * u, -21.2 * u);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = PAL.brassLight;
  ctx.beginPath();
  ctx.roundRect(3.4 * u, -22.2 * u, 2.4 * u, 2.4 * u, 0.5 * u);
  ctx.fill();
  ctx.stroke();

  // Subtle waistband seam
  ctx.strokeStyle = PAL.inkSoft;
  ctx.lineWidth = inkW * 0.85;
  ctx.beginPath();
  ctx.moveTo(-7.8 * u, -6.4 * u);
  ctx.lineTo(7.9 * u, -6.4 * u);
  ctx.stroke();

  // Daisy pinned on chest bib
  drawDaisyPin(ctx, 6.2 * u, -17.0 * u, 2.15 * u, inkW);

  ctx.restore();
}

function drawCollarLapels(ctx, u, view, dir, inkW) {
  ctx.save();
  ctx.lineWidth = inkW * 0.85;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = PAL.ink;

  if (view === 'side') {
    ctx.save();
    if (dir < 0) ctx.scale(-1, 1);
    ctx.fillStyle = PAL.shirtLight;
    ctx.beginPath();
    ctx.moveTo(-2.4 * u, -1.6 * u);
    ctx.lineTo(3.8 * u, -0.8 * u);
    ctx.lineTo(5.8 * u, 2.4 * u);
    ctx.lineTo(0.8 * u, 1.8 * u);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.restore();
    return;
  }

  if (view === 'back') {
    ctx.restore();
    return;
  }

  const shift = view === 'threeQuarter' ? 0.55 * u : 0;
  ctx.fillStyle = PAL.skinBase;
  ctx.beginPath();
  ctx.moveTo(-3.2 * u + shift, -1.2 * u);
  ctx.lineTo(3.2 * u + shift, -1.2 * u);
  ctx.lineTo(shift, 3.8 * u);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = PAL.shirtLight;
  ctx.beginPath();
  ctx.moveTo(-5.2 * u + shift * 0.8, -1.2 * u);
  ctx.lineTo(-1.0 * u + shift, 2.2 * u);
  ctx.lineTo(-4.4 * u + shift * 0.8, 3.6 * u);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(5.2 * u + shift * 0.8, -1.2 * u);
  ctx.lineTo(1.0 * u + shift, 2.2 * u);
  ctx.lineTo(4.4 * u + shift * 0.8, 3.6 * u);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function paintCurlLocks(ctx, u, locks, inkW) {
  ctx.save();
  ctx.lineCap = 'round';
  for (const [cx, cy, r, a0, a1, warm] of locks) {
    ctx.strokeStyle = PAL.hairDeep;
    ctx.lineWidth = r * 0.62 * u;
    ctx.beginPath();
    ctx.arc((cx + 0.5) * u, (cy + 0.8) * u, r * u, a0, a1);
    ctx.stroke();

    ctx.strokeStyle = warm > 0.65 ? PAL.hairHighlight : warm > 0.35 ? PAL.hairWarm : PAL.hairMid;
    ctx.lineWidth = r * 0.52 * u;
    ctx.beginPath();
    ctx.arc(cx * u, cy * u, r * u, a0, a1);
    ctx.stroke();

    if (warm > 0.45) {
      ctx.strokeStyle = `rgba(236, 162, 86, ${0.42 * warm})`;
      ctx.lineWidth = Math.max(0.75, inkW * 0.85);
      ctx.beginPath();
      ctx.arc(cx * u, (cy - 0.55) * u, r * 0.9 * u, a0 + 0.2, a1 - 0.25);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawBandana(ctx, u, opts) {
  const { view = 'front', dir = 1, tailWag = 0, inkW = 1 } = opts;

  ctx.save();
  ctx.lineWidth = inkW;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const bandGrad = ctx.createLinearGradient(-14 * u, -26 * u, 14 * u, -8 * u);
  bandGrad.addColorStop(0, PAL.bandanaDark);
  bandGrad.addColorStop(0.45, PAL.bandanaLight);
  bandGrad.addColorStop(1, PAL.bandanaDark);

  const drawLeafSprig = (pts) => {
    ctx.save();
    ctx.strokeStyle = PAL.leafGold;
    ctx.lineWidth = inkW * 0.72;
    ctx.beginPath();
    pts.forEach(([px, py], idx) => {
      if (idx === 0) ctx.moveTo(px * u, py * u);
      else ctx.lineTo(px * u, py * u);
    });
    ctx.stroke();

    ctx.fillStyle = PAL.leafLight;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      const mx = (x0 + x1) * 0.5 * u;
      const my = (y0 + y1) * 0.5 * u;
      const ang = Math.atan2(y1 - y0, x1 - x0);
      for (const s of [-1, 1]) {
        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(ang + s * 0.72);
        ctx.beginPath();
        ctx.ellipse(1.2 * u, 0, 1.55 * u, 0.65 * u, 0, 0, TWO_PI);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  };

  if (view === 'back') {
    ctx.fillStyle = bandGrad;
    ctx.strokeStyle = PAL.ink;
    ctx.beginPath();
    ctx.moveTo(-14.2 * u, -10.8 * u);
    ctx.quadraticCurveTo(-14.2 * u, -26.8 * u, 0, -27.8 * u);
    ctx.quadraticCurveTo(14.2 * u, -26.8 * u, 14.2 * u, -10.8 * u);
    ctx.quadraticCurveTo(0, -7.2 * u, -14.2 * u, -10.8 * u);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    drawLeafSprig([[-10.6, -14.5], [-7.8, -20.5], [-2.5, -23.8]]);
    drawLeafSprig([[10.6, -14.5], [7.8, -20.5], [2.5, -23.8]]);

    for (const s of [-1, 1]) {
      ctx.save();
      ctx.translate(0, -10.6 * u);
      ctx.rotate(s * (-0.36 + tailWag * 0.05));
      ctx.fillStyle = bandGrad;
      ctx.strokeStyle = PAL.ink;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(s * 6.4 * u, -3.6 * u, s * 11.8 * u, -0.6 * u);
      ctx.quadraticCurveTo(s * 6.8 * u, 2.8 * u, 0, 1.6 * u);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.translate(0, -9.8 * u);
      ctx.rotate(s * (0.48 + tailWag * 0.08));
      ctx.fillStyle = bandGrad;
      ctx.strokeStyle = PAL.ink;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(s * 4.8 * u, 2.2 * u, s * 6.8 * u, 8.8 * u);
      ctx.quadraticCurveTo(s * 1.4 * u, 6.8 * u, -s * 0.4 * u, 1.4 * u);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = PAL.bandanaMid;
    ctx.strokeStyle = PAL.ink;
    ctx.beginPath();
    ctx.ellipse(0, -10.2 * u, 3.1 * u, 2.5 * u, 0, 0, TWO_PI);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
    return;
  }

  if (view === 'side') {
    ctx.save();
    if (dir < 0) ctx.scale(-1, 1);

    ctx.fillStyle = bandGrad;
    ctx.strokeStyle = PAL.ink;
    ctx.beginPath();
    ctx.moveTo(4.6 * u, -24.6 * u);
    ctx.quadraticCurveTo(-5.6 * u, -29.0 * u, -15.4 * u, -21.2 * u);
    ctx.quadraticCurveTo(-19.0 * u, -13.8 * u, -16.0 * u, -7.8 * u);
    ctx.quadraticCurveTo(-8.4 * u, -10.8 * u, -1.4 * u, -17.8 * u);
    ctx.quadraticCurveTo(2.4 * u, -20.8 * u, 4.6 * u, -24.6 * u);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    drawLeafSprig([[-12.6, -14.2], [-7.8, -20.8], [-0.6, -24.0]]);

    ctx.save();
    ctx.translate(-15.0 * u, -10.4 * u);
    ctx.rotate(tailWag * 0.12);
    ctx.fillStyle = bandGrad;
    ctx.strokeStyle = PAL.ink;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-6.2 * u, -3.6 * u, -9.8 * u, -1.0 * u);
    ctx.quadraticCurveTo(-6.0 * u, 2.8 * u, 0, 1.4 * u);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, 1.0 * u);
    ctx.quadraticCurveTo(-5.2 * u, 4.2 * u, -7.2 * u, 7.6 * u);
    ctx.quadraticCurveTo(-1.8 * u, 6.2 * u, 0.8 * u, 2.2 * u);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();
    ctx.restore();
    return;
  }

  const tilt = view === 'threeQuarter' ? -0.05 : 0;
  ctx.save();
  ctx.rotate(tilt);

  ctx.save();
  ctx.translate(-12.6 * u, -13.2 * u);
  ctx.rotate(tailWag * 0.1);
  ctx.fillStyle = bandGrad;
  ctx.strokeStyle = PAL.ink;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-6.4 * u, -2.8 * u, -9.8 * u, 1.0 * u);
  ctx.quadraticCurveTo(-5.0 * u, 3.8 * u, 0.5 * u, 1.8 * u);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0.4 * u, 1.6 * u);
  ctx.quadraticCurveTo(-4.2 * u, 5.4 * u, -5.6 * u, 8.8 * u);
  ctx.quadraticCurveTo(-0.4 * u, 6.8 * u, 1.8 * u, 2.6 * u);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = bandGrad;
  ctx.strokeStyle = PAL.ink;
  ctx.beginPath();
  ctx.moveTo(-14.2 * u, -12.4 * u);
  ctx.quadraticCurveTo(-11.8 * u, -27.2 * u, 3.2 * u, -28.2 * u);
  ctx.quadraticCurveTo(10.2 * u, -27.8 * u, 11.8 * u, -23.0 * u);
  ctx.quadraticCurveTo(2.4 * u, -22.2 * u, -5.8 * u, -16.8 * u);
  ctx.quadraticCurveTo(-10.4 * u, -13.6 * u, -14.2 * u, -12.4 * u);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  drawLeafSprig([[-10.0, -16.0], [-4.8, -21.4], [1.4, -24.4], [7.4, -25.0]]);

  ctx.restore();
  ctx.restore();
}

function drawGoldFlowerEarring(ctx, x, y, r, inkW) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#f2b93c';
  ctx.strokeStyle = PAL.ink;
  ctx.lineWidth = inkW * 0.58;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TWO_PI + Math.PI * 0.25;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * r * 0.54, Math.sin(a) * r * 0.54, r * 0.44, 0, TWO_PI);
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = '#fff1b8';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.28, 0, TWO_PI);
  ctx.fill();
  ctx.restore();
}

/**
 * Draw an illustrated organic ear (open along the cheek so it blends seamlessly,
 * with sculpted upper helix, inner concha shadow, and soft rounded earlobe).
 */
function drawSculptedEar(ctx, x, y, u, opts = {}) {
  const { side = -1, mode = 'front', inkW = 1 } = opts;
  ctx.save();
  ctx.translate(x, y);
  if (mode === 'front' && side > 0) ctx.scale(-1, 1);

  const eg = ctx.createRadialGradient(-0.3 * u, -0.4 * u, 0.3 * u, -0.6 * u, 0.2 * u, 3.0 * u);
  eg.addColorStop(0, PAL.skinLight);
  eg.addColorStop(0.6, PAL.skinBase);
  eg.addColorStop(1, PAL.skinShadow);

  ctx.fillStyle = eg;
  ctx.beginPath();
  if (mode === 'side') {
    // Organic side-profile ear tucked smoothly into the cheek/jawline (facing right)
    ctx.moveTo(0.8 * u, -2.2 * u);
    ctx.bezierCurveTo(-1.2 * u, -3.5 * u, -3.2 * u, -1.6 * u, -2.6 * u, 0.9 * u);
    ctx.bezierCurveTo(-2.2 * u, 2.6 * u, -0.3 * u, 3.2 * u, 0.8 * u, 2.0 * u);
    ctx.quadraticCurveTo(1.2 * u, 0.2 * u, 0.8 * u, -2.2 * u);
    ctx.closePath();
    ctx.fill();

    // Stroke ONLY the outer C-rim so the cheek edge stays soft and natural!
    ctx.strokeStyle = PAL.ink;
    ctx.lineWidth = inkW * 0.85;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0.45 * u, -2.15 * u);
    ctx.bezierCurveTo(-1.2 * u, -3.45 * u, -3.15 * u, -1.55 * u, -2.55 * u, 0.9 * u);
    ctx.bezierCurveTo(-2.15 * u, 2.55 * u, -0.35 * u, 3.1 * u, 0.6 * u, 2.1 * u);
    ctx.stroke();

    // Warm inner ear bowl (concha) shadow & delicate antihelix curve
    ctx.fillStyle = 'rgba(134, 68, 36, 0.32)';
    ctx.beginPath();
    ctx.ellipse(-0.9 * u, 0.1 * u, 1.0 * u, 1.35 * u, -0.15, 0, TWO_PI);
    ctx.fill();

    ctx.strokeStyle = PAL.skinDeep;
    ctx.lineWidth = inkW * 0.62;
    ctx.beginPath();
    ctx.moveTo(-0.2 * u, -1.45 * u);
    ctx.quadraticCurveTo(-1.9 * u, -0.85 * u, -1.55 * u, 0.85 * u);
    ctx.quadraticCurveTo(-1.2 * u, 1.45 * u, -0.45 * u, 1.1 * u);
    ctx.stroke();

    // Tiny tragus tuck
    ctx.beginPath();
    ctx.moveTo(0.35 * u, -0.35 * u);
    ctx.quadraticCurveTo(-0.25 * u, 0.15 * u, 0.3 * u, 0.75 * u);
    ctx.stroke();
  } else {
    // Delicate front/3/4 ear peeking softly beside the cheek & curls (-x is outward)
    ctx.moveTo(0.9 * u, -2.1 * u);
    ctx.bezierCurveTo(-0.9 * u, -3.1 * u, -2.5 * u, -1.4 * u, -2.0 * u, 0.9 * u);
    ctx.bezierCurveTo(-1.6 * u, 2.4 * u, -0.1 * u, 2.8 * u, 0.9 * u, 1.9 * u);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = PAL.ink;
    ctx.lineWidth = inkW * 0.82;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0.4 * u, -2.1 * u);
    ctx.bezierCurveTo(-0.9 * u, -3.05 * u, -2.45 * u, -1.4 * u, -1.95 * u, 0.9 * u);
    ctx.bezierCurveTo(-1.55 * u, 2.35 * u, -0.15 * u, 2.75 * u, 0.65 * u, 1.95 * u);
    ctx.stroke();

    // Inner ear curve shadow
    ctx.strokeStyle = PAL.skinDeep;
    ctx.lineWidth = inkW * 0.58;
    ctx.beginPath();
    ctx.moveTo(-0.25 * u, -1.25 * u);
    ctx.quadraticCurveTo(-1.45 * u, -0.4 * u, -0.95 * u, 1.05 * u);
    ctx.stroke();
  }

  ctx.restore();
}

function drawFrontBackHairSilhouette(ctx, u, opts) {
  const { shiftX = 0, isBack = false, inkW = 1 } = opts;

  ctx.save();
  ctx.translate(shiftX, 0);

  const buildPath = () => {
    ctx.beginPath();
    ctx.moveTo(0, -25.2 * u);
    ctx.bezierCurveTo(11.0 * u, -25.4 * u, 16.4 * u, -20.0 * u, 16.0 * u, -14.8 * u);
    ctx.bezierCurveTo(19.2 * u, -12.8 * u, 19.6 * u, -7.2 * u, 16.4 * u, -4.6 * u);
    ctx.bezierCurveTo(18.6 * u, -1.8 * u, 17.0 * u, 3.6 * u, 12.6 * u, 4.4 * u);
    ctx.bezierCurveTo(10.6 * u, 6.6 * u, 6.2 * u, 6.2 * u, 3.8 * u, 4.0 * u);
    if (isBack) {
      ctx.quadraticCurveTo(0, 7.0 * u, -3.8 * u, 4.0 * u);
    } else {
      ctx.quadraticCurveTo(0, 2.2 * u, -3.8 * u, 4.0 * u);
    }
    ctx.bezierCurveTo(-6.2 * u, 6.2 * u, -10.8 * u, 6.8 * u, -13.2 * u, 4.4 * u);
    ctx.bezierCurveTo(-18.2 * u, 3.4 * u, -19.8 * u, -1.6 * u, -17.2 * u, -4.8 * u);
    ctx.bezierCurveTo(-20.4 * u, -7.4 * u, -19.8 * u, -13.4 * u, -16.2 * u, -15.2 * u);
    ctx.bezierCurveTo(-16.4 * u, -20.6 * u, -10.8 * u, -25.4 * u, 0, -25.2 * u);
    ctx.closePath();
  };

  const hairGrad = ctx.createRadialGradient(-2 * u, -14 * u, 2 * u, 0, -8 * u, 22 * u);
  hairGrad.addColorStop(0, PAL.hairWarm);
  hairGrad.addColorStop(0.55, PAL.hairMid);
  hairGrad.addColorStop(1, PAL.hairDeep);

  buildPath();
  ctx.fillStyle = hairGrad;
  ctx.fill();

  ctx.save();
  buildPath();
  ctx.clip();

  const locks = isBack
    ? [
        [-11.5, -9.5, 4.6, 0.2, Math.PI * 1.35, 0.55],
        [11.5, -9.5, 4.6, -0.35, Math.PI * 0.9, 0.55],
        [-5.2, -7.0, 5.2, 0.1, Math.PI * 1.2, 0.8],
        [5.2, -7.0, 5.2, -0.2, Math.PI * 0.95, 0.8],
        [0, -4.2, 4.8, 0.25, Math.PI * 1.15, 0.92],
        [-11.8, -1.6, 4.2, 0.3, Math.PI * 1.45, 0.68],
        [11.8, -1.6, 4.2, -0.4, Math.PI * 0.85, 0.68],
        [-5.6, 0.8, 4.4, 0.15, Math.PI * 1.25, 0.85],
        [5.6, 0.8, 4.4, -0.25, Math.PI * 0.9, 0.85],
        [0, 2.4, 3.8, 0.2, Math.PI * 1.1, 0.95],
      ]
    : [
        [-13.4, -10.8, 4.4, 0.3, Math.PI * 1.45, 0.65],
        [-14.6, -3.8, 4.6, 0.25, Math.PI * 1.4, 0.78],
        [-11.4, 1.4, 4.2, 0.15, Math.PI * 1.25, 0.88],
        [13.4, -10.8, 4.4, -0.45, Math.PI * 0.85, 0.62],
        [14.2, -3.8, 4.4, -0.4, Math.PI * 0.85, 0.72],
        [10.8, 1.4, 4.0, -0.3, Math.PI * 0.8, 0.78],
      ];
  paintCurlLocks(ctx, u, locks, inkW);
  ctx.restore();

  buildPath();
  ctx.strokeStyle = PAL.ink;
  ctx.lineWidth = inkW * 1.05;
  ctx.stroke();

  ctx.restore();
}

function drawHead(ctx, u, opts) {
  const {
    view = 'front',
    dir = 1,
    blink = 0,
    tailWag = 0,
    rimStrength = 0,
    rimSide = -1,
    inkW = 1,
  } = opts;

  ctx.save();
  ctx.lineWidth = inkW;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const isSide = view === 'side';
  const isBack = view === 'back';

  if (isSide) {
    ctx.save();
    if (dir < 0) ctx.scale(-1, 1);

    const buildSideHair = () => {
      ctx.beginPath();
      ctx.moveTo(4.2 * u, -24.0 * u);
      ctx.bezierCurveTo(-5.8 * u, -28.0 * u, -15.8 * u, -23.0 * u, -17.6 * u, -15.4 * u);
      ctx.bezierCurveTo(-21.8 * u, -11.4 * u, -22.2 * u, -4.6 * u, -18.8 * u, -1.6 * u);
      ctx.bezierCurveTo(-20.6 * u, 2.2 * u, -17.4 * u, 7.8 * u, -12.2 * u, 7.6 * u);
      ctx.bezierCurveTo(-8.8 * u, 9.6 * u, -4.2 * u, 7.4 * u, -3.6 * u, 3.2 * u);
      ctx.quadraticCurveTo(-2.0 * u, -4.5 * u, 4.2 * u, -24.0 * u);
      ctx.closePath();
    };

    const hg = ctx.createRadialGradient(-10 * u, -10 * u, 2 * u, -11 * u, -6 * u, 19 * u);
    hg.addColorStop(0, PAL.hairWarm);
    hg.addColorStop(0.58, PAL.hairMid);
    hg.addColorStop(1, PAL.hairDeep);

    buildSideHair();
    ctx.fillStyle = hg;
    ctx.fill();

    ctx.save();
    buildSideHair();
    ctx.clip();
    paintCurlLocks(
      ctx,
      u,
      [
        [-14.2, -11.0, 4.6, 0.25, Math.PI * 1.4, 0.58],
        [-16.4, -3.6, 5.0, 0.2, Math.PI * 1.35, 0.78],
        [-13.8, 3.0, 4.4, 0.15, Math.PI * 1.25, 0.9],
        [-9.2, -5.8, 4.5, 0.3, Math.PI * 1.3, 0.72],
        [-8.2, 2.8, 4.0, 0.2, Math.PI * 1.2, 0.65],
      ],
      inkW
    );
    ctx.restore();

    buildSideHair();
    ctx.strokeStyle = PAL.ink;
    ctx.lineWidth = inkW * 1.05;
    ctx.stroke();

    ctx.restore();
  } else {
    const shiftX = view === 'threeQuarter' ? -1.4 * u : 0;
    drawFrontBackHairSilhouette(ctx, u, { shiftX, isBack, inkW });
  }

  if (isBack) {
    drawBandana(ctx, u, { view: 'back', tailWag, inkW });
    ctx.restore();
    return;
  }

  // Neck flowing cleanly into collar lapels
  const neckGrad = ctx.createLinearGradient(-3 * u, -5 * u, 3 * u, 2 * u);
  neckGrad.addColorStop(0, PAL.skinShadow);
  neckGrad.addColorStop(0.55, PAL.skinBase);
  neckGrad.addColorStop(1, PAL.skinShadow);
  ctx.fillStyle = neckGrad;
  ctx.beginPath();
  ctx.roundRect(-3.3 * u, -6.4 * u, 6.6 * u, 8.0 * u, 2.0 * u);
  ctx.fill();
  ctx.strokeStyle = PAL.ink;
  ctx.lineWidth = inkW * 0.9;
  ctx.beginPath();
  ctx.moveTo(-3.3 * u, -5.8 * u);
  ctx.lineTo(-3.3 * u, 0.4 * u);
  ctx.moveTo(3.3 * u, -5.8 * u);
  ctx.lineTo(3.3 * u, 0.4 * u);
  ctx.stroke();

  ctx.fillStyle = 'rgba(110, 48, 22, 0.32)';
  ctx.beginPath();
  ctx.ellipse(0, -4.4 * u, 3.4 * u, 1.5 * u, 0, 0, TWO_PI);
  ctx.fill();

  drawCollarLapels(ctx, u, view, dir, inkW);

  if (isSide) {
    ctx.save();
    if (dir < 0) ctx.scale(-1, 1);

    const faceGrad = ctx.createRadialGradient(4.5 * u, -13.2 * u, 1.5 * u, 1.0 * u, -12.2 * u, 12.5 * u);
    faceGrad.addColorStop(0, PAL.skinLight);
    faceGrad.addColorStop(0.65, PAL.skinBase);
    faceGrad.addColorStop(1, PAL.skinShadow);

    ctx.fillStyle = faceGrad;
    ctx.strokeStyle = PAL.ink;
    ctx.lineWidth = inkW;
    ctx.beginPath();
    ctx.moveTo(0.2 * u, -22.2 * u);
    ctx.quadraticCurveTo(8.4 * u, -21.6 * u, 9.4 * u, -15.4 * u);
    ctx.quadraticCurveTo(10.8 * u, -12.8 * u, 10.7 * u, -11.8 * u);
    ctx.quadraticCurveTo(10.5 * u, -10.8 * u, 9.4 * u, -10.6 * u);
    ctx.quadraticCurveTo(9.8 * u, -8.5 * u, 8.6 * u, -6.4 * u);
    ctx.quadraticCurveTo(6.6 * u, -3.8 * u, 1.4 * u, -4.4 * u);
    ctx.quadraticCurveTo(-5.8 * u, -5.4 * u, -6.8 * u, -12.6 * u);
    ctx.quadraticCurveTo(-6.8 * u, -21.0 * u, 0.2 * u, -22.2 * u);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = PAL.cheek;
    ctx.beginPath();
    ctx.ellipse(5.0 * u, -10.0 * u, 2.5 * u, 1.6 * u, 0, 0, TWO_PI);
    ctx.fill();

    if (blink > 0.65) {
      ctx.strokeStyle = PAL.ink;
      ctx.lineWidth = inkW * 1.15;
      ctx.beginPath();
      ctx.moveTo(4.2 * u, -13.4 * u);
      ctx.quadraticCurveTo(6.2 * u, -12.4 * u, 8.2 * u, -13.6 * u);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#fff9f2';
      ctx.beginPath();
      ctx.ellipse(6.1 * u, -13.8 * u, 2.15 * u, 2.4 * u, 0, 0, TWO_PI);
      ctx.fill();
      ctx.fillStyle = '#3c1e12';
      ctx.beginPath();
      ctx.ellipse(6.8 * u, -13.8 * u, 1.5 * u, 1.95 * u, 0, 0, TWO_PI);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(6.4 * u, -14.7 * u, 0.62 * u, 0, TWO_PI);
      ctx.fill();
      ctx.strokeStyle = PAL.ink;
      ctx.lineWidth = inkW * 1.25;
      ctx.beginPath();
      ctx.moveTo(3.6 * u, -14.8 * u);
      ctx.quadraticCurveTo(6.2 * u, -16.9 * u, 8.6 * u, -15.0 * u);
      ctx.stroke();
    }

    ctx.strokeStyle = PAL.hairDeep;
    ctx.lineWidth = inkW * 1.1;
    ctx.beginPath();
    ctx.moveTo(4.0 * u, -17.6 * u);
    ctx.quadraticCurveTo(6.5 * u, -19.0 * u, 8.8 * u, -17.6 * u);
    ctx.stroke();

    ctx.strokeStyle = PAL.skinDeep;
    ctx.lineWidth = inkW * 0.92;
    ctx.beginPath();
    ctx.moveTo(6.2 * u, -8.2 * u);
    ctx.quadraticCurveTo(8.0 * u, -8.0 * u, 9.1 * u, -8.8 * u);
    ctx.stroke();

    drawSculptedEar(ctx, -2.1 * u, -11.1 * u, u, { mode: 'side', inkW });
    drawGoldFlowerEarring(ctx, -2.95 * u, -8.8 * u, 1.32 * u, inkW);

    ctx.fillStyle = PAL.hairWarm;
    ctx.strokeStyle = PAL.ink;
    ctx.lineWidth = inkW * 0.92;
    ctx.beginPath();
    ctx.moveTo(4.8 * u, -24.2 * u);
    ctx.bezierCurveTo(8.6 * u, -23.0 * u, 8.4 * u, -18.8 * u, 4.6 * u, -18.6 * u);
    ctx.bezierCurveTo(1.2 * u, -18.4 * u, -0.8 * u, -14.8 * u, -3.8 * u, -13.4 * u);
    ctx.quadraticCurveTo(-8.8 * u, -14.8 * u, -7.8 * u, -20.8 * u);
    ctx.quadraticCurveTo(-2.5 * u, -25.2 * u, 4.8 * u, -24.2 * u);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(232, 158, 86, 0.55)';
    ctx.lineWidth = inkW * 0.8;
    ctx.beginPath();
    ctx.moveTo(4.6 * u, -22.2 * u);
    ctx.quadraticCurveTo(1.5 * u, -20.6 * u, -2.6 * u, -17.0 * u);
    ctx.stroke();

    ctx.restore();
    drawBandana(ctx, u, { view: 'side', dir, tailWag, inkW });
    ctx.restore();
    return;
  }

  const lookX = view === 'threeQuarter' ? 2.2 * u : 0;

  drawSculptedEar(ctx, -9.85 * u + lookX * 0.3, -11.4 * u, u, { side: -1, mode: 'front', inkW });
  if (view === 'front') {
    drawSculptedEar(ctx, 9.85 * u, -11.4 * u, u, { side: 1, mode: 'front', inkW });
  }

  const faceGrad = ctx.createRadialGradient(lookX * 0.8 - 1.5 * u, -15.0 * u, 1.5 * u, lookX * 0.4, -12.8 * u, 13.5 * u);
  faceGrad.addColorStop(0, PAL.skinLight);
  faceGrad.addColorStop(0.62, PAL.skinBase);
  faceGrad.addColorStop(1, PAL.skinShadow);

  ctx.fillStyle = faceGrad;
  ctx.strokeStyle = PAL.ink;
  ctx.lineWidth = inkW;
  ctx.beginPath();
  ctx.moveTo(lookX * 0.2, -23.0 * u);
  ctx.bezierCurveTo(10.8 * u, -23.0 * u, 11.4 * u, -11.8 * u, 8.2 * u + lookX * 0.4, -7.0 * u);
  ctx.quadraticCurveTo(3.4 * u + lookX * 0.6, -3.2 * u, lookX * 0.7, -3.3 * u);
  ctx.quadraticCurveTo(-3.8 * u + lookX * 0.4, -3.4 * u, -8.4 * u + lookX * 0.2, -7.0 * u);
  ctx.bezierCurveTo(-11.4 * u, -11.8 * u, -10.8 * u, -23.0 * u, lookX * 0.2, -23.0 * u);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (rimStrength > 0.05) {
    ctx.strokeStyle = `rgba(255, 208, 128, ${0.48 * rimStrength})`;
    ctx.lineWidth = inkW * 1.15;
    ctx.beginPath();
    ctx.arc(lookX * 0.3, -12.4 * u, 9.6 * u, rimSide < 0 ? Math.PI * 0.62 : -Math.PI * 0.05, rimSide < 0 ? Math.PI * 1.05 : Math.PI * 0.38);
    ctx.stroke();
  }

  ctx.fillStyle = PAL.cheek;
  ctx.beginPath();
  ctx.ellipse(-5.5 * u + lookX * 0.9, -10.0 * u, 2.6 * u, 1.55 * u, 0, 0, TWO_PI);
  ctx.ellipse(5.5 * u + lookX * 0.65, -10.0 * u, 2.4 * u, 1.55 * u, 0, 0, TWO_PI);
  ctx.fill();

  const eyePositions = [
    { ex: -4.3 * u + lookX * 0.92, rx: 2.6 * u, ry: 2.7 * u },
    { ex: 4.4 * u + lookX * 0.74, rx: (view === 'threeQuarter' ? 2.25 : 2.6) * u, ry: 2.7 * u },
  ];
  const ey = -13.5 * u;

  for (const { ex, rx, ry } of eyePositions) {
    if (blink > 0.65) {
      ctx.strokeStyle = PAL.ink;
      ctx.lineWidth = inkW * 1.15;
      ctx.beginPath();
      ctx.moveTo(ex - rx, ey + 0.3 * u);
      ctx.quadraticCurveTo(ex, ey + 1.5 * u, ex + rx, ey + 0.3 * u);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#fff9f2';
      ctx.beginPath();
      ctx.ellipse(ex, ey, rx, ry, 0, 0, TWO_PI);
      ctx.fill();

      const irisGrad = ctx.createRadialGradient(ex, ey + 0.5 * u, 0.2 * u, ex, ey, rx * 0.92);
      irisGrad.addColorStop(0, '#78401e');
      irisGrad.addColorStop(0.62, '#3b1d10');
      irisGrad.addColorStop(1, '#220f08');
      ctx.fillStyle = irisGrad;
      ctx.beginPath();
      ctx.ellipse(ex + lookX * 0.14, ey, rx * 0.75, ry * 0.85, 0, 0, TWO_PI);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ex - rx * 0.28 + lookX * 0.1, ey - ry * 0.32, rx * 0.28, 0, TWO_PI);
      ctx.arc(ex + rx * 0.32, ey + ry * 0.26, rx * 0.14, 0, TWO_PI);
      ctx.fill();

      ctx.strokeStyle = PAL.ink;
      ctx.lineWidth = inkW * 1.3;
      ctx.beginPath();
      ctx.moveTo(ex - rx * 1.14, ey - ry * 0.12);
      ctx.quadraticCurveTo(ex, ey - ry * 1.3, ex + rx * 1.16, ey - ry * 0.22);
      ctx.stroke();
    }
  }

  ctx.strokeStyle = PAL.hairDeep;
  ctx.lineWidth = inkW * 1.2;
  ctx.beginPath();
  ctx.moveTo(-6.8 * u + lookX * 0.92, -17.3 * u);
  ctx.quadraticCurveTo(-4.1 * u + lookX * 0.92, -19.0 * u, -1.8 * u + lookX * 0.9, -17.5 * u);
  ctx.moveTo(2.0 * u + lookX * 0.78, -17.5 * u);
  ctx.quadraticCurveTo(4.4 * u + lookX * 0.74, -19.0 * u, 6.7 * u + lookX * 0.7, -17.2 * u);
  ctx.stroke();

  ctx.strokeStyle = PAL.skinDeep;
  ctx.lineWidth = inkW * 0.82;
  ctx.beginPath();
  ctx.moveTo(0.4 * u + lookX * 0.88, -11.2 * u);
  ctx.quadraticCurveTo(1.2 * u + lookX * 0.88, -10.3 * u, -0.3 * u + lookX * 0.88, -10.2 * u);
  ctx.stroke();

  ctx.strokeStyle = PAL.skinDeep;
  ctx.lineWidth = inkW * 0.96;
  ctx.beginPath();
  ctx.moveTo(-2.9 * u + lookX * 0.82, -7.8 * u);
  ctx.quadraticCurveTo(0.2 * u + lookX * 0.82, -6.2 * u, 3.1 * u + lookX * 0.78, -8.0 * u);
  ctx.stroke();

  drawGoldFlowerEarring(ctx, -10.55 * u + lookX * 0.3, -9.2 * u, 1.32 * u, inkW);
  if (view === 'front') {
    drawGoldFlowerEarring(ctx, 10.55 * u, -9.2 * u, 1.32 * u, inkW);
  }

  const partX = -0.6 * u + lookX * 0.35;
  ctx.fillStyle = PAL.hairWarm;
  ctx.strokeStyle = PAL.ink;
  ctx.lineWidth = inkW * 0.92;
  ctx.beginPath();
  ctx.moveTo(partX, -23.4 * u);
  ctx.bezierCurveTo(-5.8 * u, -24.4 * u, -12.2 * u, -20.2 * u, -12.4 * u, -13.8 * u);
  ctx.quadraticCurveTo(-9.2 * u, -14.8 * u, -7.6 * u, -18.4 * u);
  ctx.quadraticCurveTo(-4.4 * u, -20.2 * u, partX, -20.8 * u);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(partX, -23.4 * u);
  ctx.bezierCurveTo(6.4 * u, -24.6 * u, 12.6 * u, -20.0 * u, 12.4 * u, -13.4 * u);
  ctx.quadraticCurveTo(9.2 * u, -14.6 * u, 7.8 * u, -18.2 * u);
  ctx.quadraticCurveTo(4.6 * u, -20.0 * u, partX, -20.8 * u);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = 'rgba(232, 160, 88, 0.58)';
  ctx.lineWidth = inkW * 0.85;
  ctx.beginPath();
  ctx.moveTo(-2.4 * u, -22.2 * u);
  ctx.quadraticCurveTo(-7.2 * u, -21.2 * u, -10.2 * u, -17.0 * u);
  ctx.moveTo(2.4 * u, -22.0 * u);
  ctx.quadraticCurveTo(7.4 * u, -21.0 * u, 10.4 * u, -16.8 * u);
  ctx.stroke();

  drawBandana(ctx, u, { view, tailWag, inkW });

  ctx.restore();
}

function resolveView(headingDeg, forceThreeQuarter) {
  if (forceThreeQuarter) return { view: 'threeQuarter', dir: 1 };
  const q = (((Math.round(headingDeg / 90) % 4) + 4) % 4) * 90;
  if (q === 180) return { view: 'back', dir: 1 };
  if (q === 90) return { view: 'side', dir: -1 };
  if (q === 270) return { view: 'side', dir: 1 };
  return { view: 'front', dir: 1 };
}

/**
 * Main entry point: draw Painterly Pure-Code Flora anchored at ground foot (sx, sy).
 * Returns { flame: [fx, fy], lanternPower } for dynamic lighting integration.
 */
export function drawFloraPainterlyCode(ctx, sx, sy, scale, palette, opts = {}) {
  const {
    headingDeg = 0,
    variant = 'walking', // 'walking' | 'idle' | 'master34'
    proportions = 'artazen', // 'artazen' (cozy big-head + bold ink) | 'tall' (4.1-head concept)
    timeSec = 0,
    lighting = 'day',
    walking = variant === 'walking',
    walkCycle = timeSec * 6.2,
    strideAmp = 1,
    opacity = 1,
    heightFactor = proportions === 'tall' ? 1.66 : 1.38,
  } = opts;

  const isArtazen = proportions !== 'tall';
  const legScaleY = isArtazen ? 0.68 : 1.0;
  const headScale = isArtazen ? 1.36 : 1.0;
  const bodyScaleX = isArtazen ? 1.14 : 1.0;

  const height = scale * heightFactor;
  const u = height / (isArtazen ? 108 : 120);
  // Zoom-adaptive Artazen storybook ink weight:
  // Thins cleanly as you zoom out (1×) so her colors & shapes stay crisp instead of blobbing,
  // and strengthens into bold confident Artazen ink as you zoom in (2×–3.5× & Workbench)!
  const inkW = isArtazen ? clamp(u * 1.56, 0.48, 3.05) : clamp(u * 0.92, 0.40, 2.35);
  const headInkW = inkW / headScale;

  const isMaster34 = variant === 'master34';
  const isWalking = walking && !isMaster34;
  const { view, dir } = resolveView(headingDeg, isMaster34);

  const breath = Math.sin(timeSec * (TWO_PI / 3.6));
  const flamePower = 0.94 + 0.06 * Math.cos(timeSec * 3.5);
  const lightStrength = lighting === 'moonlit' ? 1.0 : lighting === 'golden' ? 0.62 : 0.24;
  const rimStrength = lighting === 'moonlit' ? 0.94 : lighting === 'golden' ? 0.54 : 0.16;

  const blinkPhase = (timeSec % 4.3) / 4.3;
  const blink = blinkPhase > 0.955 ? Math.sin(((blinkPhase - 0.955) / 0.045) * Math.PI) : 0;

  const amp = isWalking ? clamp(strideAmp, 0, 1.15) : 0;
  const sSin = Math.sin(walkCycle) * amp;
  const bob = isWalking ? Math.abs(Math.sin(walkCycle)) * 2.2 * u * amp : breath * 0.45 * u;
  const hipSwayX = isWalking && view !== 'side' ? sSin * 0.9 * u : 0;
  const torsoTilt = isWalking ? (view === 'side' ? dir * 0.045 * amp : sSin * 0.02) : breath * 0.008;

  // Karim Maaloul (Run Bunny Run) + Julia Miocene (Pigeons) phase-offset secondary motion:
  // Head bobs & tilts a beat behind the torso, and bandana tails / curls sway with inertia!
  const headBobLag = isWalking ? -Math.cos(2 * walkCycle - 0.85) * 0.85 * u * amp : breath * 0.35 * u;
  const headTiltLag = isWalking
    ? Math.sin(walkCycle - Math.PI * 0.45) * (view === 'side' ? dir * 0.042 : 0.032) * amp
    : breath * 0.014;
  const tailWagLag = isWalking ? Math.sin(walkCycle - 0.78) * amp : breath * 0.5;

  const lanternSwing = isWalking
    ? Math.sin(walkCycle - 0.5) * 0.17 * amp
    : Math.sin(timeSec * 1.75) * 0.045;
  const freeArmSwing = isWalking
    ? (view === 'side' ? -sSin * 0.36 : -sSin * 0.16)
    : Math.sin(timeSec * 1.75 + 0.8) * 0.028;
  const lanternArmSwing = isWalking
    ? (view === 'side' ? sSin * 0.10 : sSin * 0.06)
    : Math.sin(timeSec * 1.75) * 0.02;

  const lanternScreenOffsetX =
    view === 'front' ? -17.5 * u :
    view === 'threeQuarter' ? -18.5 * u :
    view === 'back' ? 17.5 * u :
    dir < 0 ? -18.0 * u : 4.5 * u;

  ctx.save();
  if (opacity < 0.999) ctx.globalAlpha *= opacity;

  // --- 1. Ground Amber Lantern Pool + Contact Shadow ---
  if (lightStrength > 0.05) {
    const isNight = lighting === 'moonlit';
    drawGroundGlow(
      ctx,
      sx + lanternScreenOffsetX * 0.65,
      sy - height * 0.02,
      height * (isNight ? 0.56 : 0.42),
      isNight ? 0.46 : 0.32,
      (isNight ? 0.50 : 0.32) * lightStrength * flamePower
    );
  }
  ctx.save();
  ctx.fillStyle = 'rgba(15, 29, 43, 0.34)';
  ctx.beginPath();
  ctx.ellipse(sx, sy - height * 0.01, height * 0.135, height * 0.033, 0, 0, TWO_PI);
  ctx.fill();
  ctx.restore();

  // --- 2. Character Coordinate Space ---
  ctx.save();
  ctx.translate(sx + hipSwayX, sy - bob);

  const hipY = -(34.0 * legScaleY + 16.2) * u;
  const shoulderY = hipY - 23.8 * u;
  const neckY = hipY - (isArtazen ? 27.6 : 28.8) * u;

  let flameWorld = [sx + lanternScreenOffsetX, sy - 44 * u];

  const recordFlame = (ox, oy, localFlame) => {
    if (!localFlame) return;
    const ct = Math.cos(torsoTilt);
    const st = Math.sin(torsoTilt);
    const rx = (ox + localFlame[0]) * ct - (oy + localFlame[1]) * st;
    const ry = (ox + localFlame[0]) * st + (oy + localFlame[1]) * ct;
    flameWorld = [sx + hipSwayX + rx, sy - bob + hipY + ry];
  };

  if (view === 'side') {
    const facingLeft = dir < 0;

    // Far arm behind torso
    ctx.save();
    ctx.translate(0, hipY);
    ctx.rotate(torsoTilt);
    if (facingLeft) {
      ctx.save();
      ctx.translate(-2.2 * u, shoulderY - hipY);
      const fl = drawArm(ctx, u, {
        shoulderAngle: 0.34 + lanternArmSwing * 0.5,
        reachOut: -11.5,
        sideSign: -1,
        hasLantern: true,
        lanternSwing,
        flamePower,
        lightStrength,
        timeSec,
        rimStrength,
        inkW,
        dim: 0.3,
      });
      ctx.restore();
      recordFlame(-2.2 * u, shoulderY - hipY, fl);
    } else {
      ctx.save();
      ctx.translate(2.0 * u, shoulderY - hipY);
      drawArm(ctx, u, {
        shoulderAngle: freeArmSwing,
        reachOut: 2.0,
        sideSign: -1,
        hasLantern: false,
        inkW,
        dim: 0.45,
      });
      ctx.restore();
    }
    ctx.restore();

    // ONE unified side overalls + 2-bone knee-bent legs!
    ctx.save();
    ctx.translate(0, hipY);
    ctx.rotate(torsoTilt * 0.45);
    ctx.scale(bodyScaleX, 1);
    drawUnifiedSideOveralls(ctx, u, {
      dir,
      isWalking,
      walkCycle,
      amp,
      legScaleY,
      rimStrength,
      inkW: inkW / Math.sqrt(bodyScaleX),
    });
    ctx.restore();

    // Head + near arm
    ctx.save();
    ctx.translate(0, hipY);
    ctx.rotate(torsoTilt);
    ctx.save();
    ctx.translate(dir * 1.0 * u, neckY - hipY + headBobLag);
    ctx.rotate(-torsoTilt * 0.4 + headTiltLag);
    ctx.scale(headScale, headScale);
    drawHead(ctx, u, {
      view: 'side',
      dir,
      blink,
      tailWag: tailWagLag,
      rimStrength,
      rimSide: dir,
      inkW: headInkW,
    });
    ctx.restore();

    if (facingLeft) {
      ctx.save();
      ctx.translate(1.2 * u, shoulderY - hipY);
      drawArm(ctx, u, {
        shoulderAngle: freeArmSwing,
        reachOut: 0.8,
        sideSign: 1,
        hasLantern: false,
        rimStrength: rimStrength * 0.32,
        inkW,
        dim: 0,
      });
      ctx.restore();
    } else {
      ctx.save();
      ctx.translate(-0.8 * u, shoulderY - hipY);
      const fl = drawArm(ctx, u, {
        shoulderAngle: -0.10 + lanternArmSwing * 0.45,
        reachOut: 3.6,
        sideSign: 1,
        hasLantern: true,
        lanternSwing: lanternSwing * 0.85,
        flamePower,
        lightStrength,
        timeSec,
        rimStrength,
        inkW,
        dim: 0,
      });
      ctx.restore();
      recordFlame(-0.8 * u, shoulderY - hipY, fl);
    }
    ctx.restore();
  } else {
    // --- Front, 3/4 Master, or Back View ---
    const isBack = view === 'back';
    const lanternSide = isBack ? 1 : -1;
    const freeSide = -lanternSide;

    ctx.save();
    ctx.translate(0, hipY);
    ctx.rotate(torsoTilt * 0.55);

    // Arms tucked cleanly behind shoulder straps
    ctx.save();
    ctx.translate(freeSide * 9.4 * u, shoulderY - hipY);
    drawArm(ctx, u, {
      shoulderAngle: freeSide * -0.14 + freeArmSwing,
      reachOut: freeSide * 3.8,
      sideSign: freeSide,
      hasLantern: false,
      rimStrength: 0,
      inkW,
      dim: isMaster34 ? 0.25 : 0,
    });
    ctx.restore();

    ctx.save();
    ctx.translate(lanternSide * 9.4 * u, shoulderY - hipY);
    const fl = drawArm(ctx, u, {
      shoulderAngle: lanternSide * -0.18 + lanternArmSwing,
      reachOut: lanternSide * 7.8,
      sideSign: lanternSide,
      hasLantern: true,
      lanternSwing,
      flamePower,
      lightStrength,
      timeSec,
      rimStrength,
      inkW,
      dim: 0,
    });
    ctx.restore();
    recordFlame(lanternSide * 9.4 * u, shoulderY - hipY, fl);

    // ONE seamless continuous overalls + legs silhouette!
    ctx.save();
    ctx.scale(bodyScaleX, 1);
    drawUnifiedFrontBackOveralls(ctx, u, {
      view,
      isWalking,
      sSin,
      isMaster34,
      legScaleY,
      rimStrength,
      rimSide: lanternSide,
      inkW: inkW / Math.sqrt(bodyScaleX),
    });
    ctx.restore();

    // Head on top (scaled cleanly for cozy Artazen storybook readability!)
    ctx.save();
    ctx.translate(isMaster34 ? 0.8 * u : 0, neckY - hipY + headBobLag);
    ctx.rotate(-torsoTilt * 0.45 + headTiltLag);
    ctx.scale(headScale, headScale);
    drawHead(ctx, u, {
      view,
      blink,
      tailWag: tailWagLag,
      rimStrength,
      rimSide: lanternSide,
      inkW: headInkW,
    });
    ctx.restore();

    ctx.restore();
  }

  ctx.restore();
  ctx.restore();

  return {
    flame: flameWorld,
    lanternPower: flamePower,
  };
}
