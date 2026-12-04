/**
 * Experimental Painted Flora Green Trial (isolated from the core pure-code Flora).
 *
 * Uses the supplied 4-direction painted sprite atlas, 3/4 layered cutout rig,
 * and master pose from the Flora-Cursor-Handoff package. Loads PNG textures
 * once lazily in the browser (safe no-op in Node verification tests).
 */

const DEGREES_TO_RADIANS = Math.PI / 180;
const FULL_TURN = 2 * Math.PI;

export const FLORA_PAINTED_RIG = {
  version: 1,
  loopMs: 3600,
  textures: {
    directions: 'assets/experiments/flora-painted/flora-four-directions.png',
    layers: 'assets/experiments/flora-painted/flora-atlas.png',
    master: 'assets/experiments/flora-painted/flora-master.png',
  },
  directions: {
    0: {
      label: 'S',
      rect: [174, 15, 280, 598],
      foot: [343, 607],
      flame: [210, 375],
      nativeHeight: 587,
    },
    90: {
      label: 'W',
      rect: [777, 16, 270, 597],
      foot: [922, 607],
      flame: [815, 367],
      nativeHeight: 586,
    },
    180: {
      label: 'N',
      rect: [216, 645, 273, 595],
      foot: [334, 1234],
      flame: [452, 996],
      nativeHeight: 584,
    },
    270: {
      label: 'E',
      rect: [816, 646, 190, 599],
      foot: [938, 1239],
      flame: [961, 1013],
      nativeHeight: 588,
    },
  },
  master: {
    rect: [329, 25, 526, 1198],
    foot: [622, 1217],
    flame: [394, 746],
    nativeHeight: 1186,
  },
  layered: {
    foot: [621, 1216],
    nativeHeight: 1192,
    lanternPart: 'lanternArm',
    flameSource: [846, 539],
    parts: [
      {
        id: 'farArm',
        rect: [785, 691, 242, 524],
        sourcePivot: [855, 759],
        position: [739, 353],
        scale: 0.79,
        restDegrees: 0,
        swayDegrees: 1.1,
        phaseOffset: 0.4,
      },
      {
        id: 'body',
        rect: [164, 390, 352, 864],
        sourcePivot: [357, 416],
        position: [624, 303],
        scale: 1.1,
        restDegrees: 0,
        swayDegrees: 0,
        phaseOffset: 0,
      },
      {
        id: 'lanternArm',
        rect: [762, 37, 351, 582],
        sourcePivot: [1045, 112],
        position: [555, 362],
        scale: 0.86,
        restDegrees: 0,
        swayDegrees: 2,
        phaseOffset: 0,
      },
      {
        id: 'head',
        rect: [143, 14, 405, 369],
        sourcePivot: [398, 305],
        position: [628, 297],
        scale: 0.96,
        restDegrees: 0,
        swayDegrees: 0.65,
        phaseOffset: 0.7,
      },
    ],
  },
};

let textureCache = null;

export function getFloraPaintedTextures(onReady = null) {
  if (typeof Image === 'undefined') return null;
  if (!textureCache) {
    textureCache = {};
    for (const [key, src] of Object.entries(FLORA_PAINTED_RIG.textures)) {
      const img = new Image();
      img.decoding = 'async';
      img.src = src;
      if (onReady) img.addEventListener('load', onReady, { once: true });
      textureCache[key] = img;
    }
  }
  return textureCache;
}

export function snapHeading(headingDeg) {
  const quarterTurn = Math.round(headingDeg / 90);
  return (((quarterTurn % 4) + 4) % 4) * 90;
}

function projectPoint(part, source) {
  const x = (source[0] - part.sourcePivot[0]) * part.scale;
  const y = (source[1] - part.sourcePivot[1]) * part.scale;
  const cosine = Math.cos(part.angle);
  const sine = Math.sin(part.angle);
  return [
    part.position[0] + x * cosine - y * sine,
    part.position[1] + x * sine + y * cosine,
  ];
}

export function sampleFloraPose(
  rig,
  { heading = 0, elapsedMs = 0, motion = true, variant = 'cardinal' } = {}
) {
  const phase = FULL_TURN * ((elapsedMs % rig.loopMs) / rig.loopMs);
  const lanternPower = motion ? 0.95 + 0.05 * Math.cos(2 * phase) : 1;

  if (variant === 'layered') {
    const { foot, nativeHeight, lanternPart, flameSource } = rig.layered;
    const parts = rig.layered.parts.map((part) => {
      const sway = motion ? part.swayDegrees * Math.sin(phase + part.phaseOffset) : 0;
      return { ...part, angle: (part.restDegrees + sway) * DEGREES_TO_RADIANS };
    });
    const arm = parts.find((part) => part.id === lanternPart);
    return {
      texture: 'layers',
      parts,
      foot,
      nativeHeight,
      flame: projectPoint(arm, flameSource),
      lanternPower,
      heightScale: 1,
    };
  }

  const isMaster = variant === 'master';
  const art = isMaster ? rig.master : rig.directions[snapHeading(heading)];
  return {
    texture: isMaster ? 'master' : 'directions',
    parts: [
      {
        rect: art.rect,
        sourcePivot: [0, 0],
        position: [0, 0],
        scale: 1,
        angle: 0,
      },
    ],
    foot: art.foot,
    nativeHeight: art.nativeHeight,
    flame: art.flame,
    lanternPower,
    heightScale: motion && !isMaster ? 1 + 0.0045 * Math.sin(phase) : 1,
  };
}

export function floraFlameAt(pose, actor) {
  const scale = actor.height / pose.nativeHeight;
  return [
    actor.x + (pose.flame[0] - pose.foot[0]) * scale,
    actor.y + (pose.flame[1] - pose.foot[1]) * scale * pose.heightScale,
  ];
}

function drawGlow(ctx, x, y, radius, verticalScale, opacity) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, verticalScale);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  glow.addColorStop(0, `rgba(255, 196, 104, ${opacity})`);
  glow.addColorStop(0.5, `rgba(244, 161, 78, ${opacity * 0.4})`);
  glow.addColorStop(1, 'rgba(244, 161, 78, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(-radius, -radius, 2 * radius, 2 * radius);
  ctx.restore();
}

export function drawFloraGround(ctx, pose, actor) {
  const { x, y, height } = actor;
  const [lampX, lampY] = floraFlameAt(pose, actor);
  const light = (actor.light ?? 1) * pose.lanternPower;
  if (light > 0) {
    drawGlow(ctx, lampX, y - height * 0.014, height * 0.44, 0.29, 0.46 * light);
    drawGlow(ctx, lampX, lampY, height * 0.155, 1, 0.19 * light);
  }
  ctx.save();
  ctx.fillStyle = 'rgba(15, 29, 43, .34)';
  ctx.beginPath();
  ctx.ellipse(x, y - height * 0.009, height * 0.125, height * 0.031, 0, 0, FULL_TURN);
  ctx.fill();
  ctx.restore();
}

export function drawFloraSprite(ctx, textures, pose, actor) {
  const art = textures?.[pose.texture];
  if (!art || !art.complete || !art.naturalWidth) return false;
  const scale = actor.height / pose.nativeHeight;
  ctx.save();
  ctx.translate(actor.x, actor.y);
  ctx.scale(scale, scale * pose.heightScale);
  ctx.translate(-pose.foot[0], -pose.foot[1]);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  for (const part of pose.parts) {
    const [sx, sy, width, height] = part.rect;
    ctx.save();
    ctx.translate(...part.position);
    ctx.rotate(part.angle);
    ctx.scale(part.scale, part.scale);
    ctx.drawImage(
      art,
      sx,
      sy,
      width,
      height,
      sx - part.sourcePivot[0],
      sy - part.sourcePivot[1],
      width,
      height
    );
    ctx.restore();
  }
  ctx.restore();
  return true;
}

/**
 * High-level Artazen integration helper for rendering the Painted Flora trial
 * at a given foot anchor (sx, sy) and world meter pixel scale.
 * Returns { flame: [fx, fy], loaded: boolean } so callers can hook into emissive lights.
 */
export function drawFloraPaintedTrial(ctx, sx, sy, scale, palette, opts = {}) {
  const {
    headingDeg = 0,
    variant = 'cardinal', // 'cardinal' | 'layered' | 'master'
    timeSec = 0,
    lighting = 'day',
    walking = false,
    walkCycle = 0,
    strideAmp = 0,
    opacity = 1,
    heightFactor = 1.62,
  } = opts;

  const textures = getFloraPaintedTextures();
  const height = scale * heightFactor;
  const bob = walking ? Math.abs(Math.sin(walkCycle)) * height * 0.028 * strideAmp : 0;
  const lightStrength =
    lighting === 'moonlit' ? 1.0 : lighting === 'golden' ? 0.58 : 0.24;

  const pose = sampleFloraPose(FLORA_PAINTED_RIG, {
    heading: headingDeg,
    elapsedMs: Math.max(0, timeSec) * 1000,
    motion: true,
    variant,
  });

  const actor = {
    x: sx,
    y: sy - bob,
    height,
    light: lightStrength,
  };

  ctx.save();
  if (opacity < 0.999) ctx.globalAlpha *= opacity;

  // Ground contact shadow + amber lantern pool anchored at fixed foot (sx, sy)
  drawFloraGround(ctx, pose, { ...actor, y: sy });

  // Painted sprite anchored cleanly by foot
  const loaded = drawFloraSprite(ctx, textures, pose, actor);
  if (!loaded) {
    // Graceful placeholder silhouette only for the first frame while PNG decodes
    ctx.fillStyle = 'rgba(47, 122, 122, 0.35)';
    ctx.beginPath();
    ctx.ellipse(sx, sy - height * 0.48, height * 0.16, height * 0.44, 0, 0, FULL_TURN);
    ctx.fill();
  }

  ctx.restore();
  return {
    flame: floraFlameAt(pose, actor),
    loaded,
    lanternPower: pose.lanternPower,
  };
}
