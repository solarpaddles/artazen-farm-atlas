import { createRng, normalizeSeed } from '../core/prng.js';
import {
  convexPolysOverlap,
  dist2,
  lerp,
  localToWorld2D,
  obbCorners,
  pointInBounds,
  pointInConvexPoly,
  pointToPolylineDist,
  sampleSmoothPath,
} from '../core/geometry.js';
import {
  ARTAZEN_FARMER_ROSTER,
  headingFacingPoint,
  objectFootprint,
  resolveConnection2D,
} from '../catalog/assets.js?v=36';
import { FARM_RECIPES, PRIMARY_FARM_IDS } from '../catalog/recipes.js';
import { creekAtX, creekAtY, isPointInPond, isPointInWater, isPolyDry, validateParcel } from './validate.js?v=3';

export const GENERATOR_VERSION = '1.6.6';

export const PARCEL_BOUNDS = {
  minX: -32,
  maxX: 32,
  minY: -21,
  maxY: 21,
  width: 64,
  depth: 42,
};

export const SHOWCASE_SEEDS = {
  'WILLOW-07': {
    archetype: 'center-creek',
    primaryFarm: 'orchard',
    title: 'Alder Meadow',
    mirrored: false,
    roofStyle: 'slate',
    bridgeType: 'bridge_stone',
    heroBuilding: 'barn_timber',
    barnStyle: 'red',
    pathStyle: 'warm-sand',
    farmAngle: 0,
    groveMotif: 'classic-glade',
  },
  'CLOVER-19': {
    archetype: 'center-creek',
    primaryFarm: 'vegetable',
    title: 'Clover Patch',
    mirrored: false,
    roofStyle: 'terracotta',
    bridgeType: 'bridge_timber',
    heroBuilding: 'greenhouse_glass',
    barnStyle: 'cedar',
    pathStyle: 'river-gravel',
    farmAngle: -0.07,
    groveMotif: 'corner-groves',
  },
  'POPPY-08': {
    archetype: 'edge-creek',
    primaryFarm: 'flower',
    title: 'Poppy Meadow',
    mirrored: false,
    roofStyle: 'moss',
    bridgeType: 'bridge_stone',
    heroBuilding: 'greenhouse_glass',
    barnStyle: 'sage',
    pathStyle: 'flagstone',
    farmAngle: 0.08,
    groveMotif: 'north-woods',
  },
  'VERDANT-64': {
    archetype: 'oxbow-bend',
    primaryFarm: 'vineyard',
    title: 'Verdant Slope',
    mirrored: false,
    roofStyle: 'terracotta',
    bridgeType: 'bridge_stone',
    heroBuilding: 'watermill_stone',
    barnStyle: 'cedar',
    pathStyle: 'red-clay',
    farmAngle: -0.09,
    groveMotif: 'corner-groves',
  },
  'MAPLE-31': {
    archetype: 'winding-brook',
    primaryFarm: 'vegetable',
    title: 'Maple Brook',
    mirrored: false,
    roofStyle: 'terracotta',
    bridgeType: 'bridge_timber',
    heroBuilding: 'watermill_stone',
    barnStyle: 'red',
    pathStyle: 'river-gravel',
    farmAngle: 0.09,
    groveMotif: 'twin-glades',
  },
  'LILY-44': {
    archetype: 'pond-meadow',
    primaryFarm: 'flower',
    title: 'Lily Pond',
    mirrored: true,
    roofStyle: 'moss',
    bridgeType: 'bridge_stone',
    heroBuilding: 'greenhouse_glass',
    barnStyle: 'sage',
    pathStyle: 'flagstone',
    farmAngle: -0.10,
    groveMotif: 'corner-groves',
    // Test swim lake: widen the creek-basin and clear canopy for a dockable swimming pond.
    bigSwimLake: true,
  },
  'CEDAR-14': {
    archetype: 'edge-creek',
    primaryFarm: 'orchard',
    title: 'Cedar Glade',
    mirrored: true,
    roofStyle: 'terracotta',
    bridgeType: 'bridge_timber',
    heroBuilding: 'barn_timber',
    barnStyle: 'red',
    pathStyle: 'red-clay',
    farmAngle: 0.06,
    groveMotif: 'north-woods',
  },
  'ROWAN-22': {
    archetype: 'upstream-crossing',
    primaryFarm: 'vineyard',
    title: 'Rowan Crossing',
    mirrored: false,
    roofStyle: 'slate',
    bridgeType: 'bridge_stone',
    heroBuilding: 'watermill_stone',
    barnStyle: 'cedar',
    pathStyle: 'warm-sand',
    farmAngle: -0.08,
    groveMotif: 'twin-glades',
  },
  'MOREL-52': {
    archetype: 'oxbow-bend',
    primaryFarm: 'mushroom',
    title: 'Morel Hollow',
    mirrored: true,
    roofStyle: 'moss',
    bridgeType: 'bridge_stone',
    heroBuilding: 'watermill_stone',
    barnStyle: 'sage',
    pathStyle: 'flagstone',
    farmAngle: 0.08,
    groveMotif: 'north-woods',
  },
  'DAISY-88': {
    archetype: 'center-creek',
    primaryFarm: 'dairy',
    title: 'Daisy Pasture',
    mirrored: false,
    roofStyle: 'slate',
    bridgeType: 'bridge_timber',
    heroBuilding: 'barn_timber',
    barnStyle: 'red',
    pathStyle: 'warm-sand',
    farmAngle: -0.06,
    groveMotif: 'classic-glade',
  },
  'HARVEST-95': {
    archetype: 'winding-brook',
    primaryFarm: 'pumpkin',
    title: 'Bramble Hollow',
    mirrored: false,
    roofStyle: 'terracotta',
    bridgeType: 'bridge_timber',
    heroBuilding: 'barn_timber',
    barnStyle: 'cedar',
    pathStyle: 'red-clay',
    farmAngle: 0.07,
    groveMotif: 'corner-groves',
  },
};

export const ARCHETYPES = [
  'center-creek',
  'edge-creek',
  'upstream-crossing',
  'oxbow-bend',
  'pond-meadow',
  'winding-brook',
];

const ROOF_STYLES = ['slate', 'terracotta', 'moss'];
const BARN_STYLES = ['red', 'cedar', 'sage'];
const PATH_STYLES = ['warm-sand', 'river-gravel', 'flagstone', 'red-clay'];
const BRIDGE_TYPES = ['bridge_stone', 'bridge_timber'];
const GROVE_MOTIFS = ['corner-groves', 'north-woods', 'twin-glades', 'classic-glade'];

// Evocative one-word homestead brands — never bland place nouns like "Orchard" alone.
const NAME_SINGLE = [
  'Ember', 'Gloam', 'Lark', 'Moss', 'Hearth', 'Thistle', 'Cinder', 'Briar',
  'Quill', 'Marrow', 'Sorrel', 'Wren', 'Pebble', 'Nettle', 'Lumen', 'Fennel',
  'Juniper', 'Sable', 'Yarrow', 'Aster', 'Mallow', 'Russet', 'Tallow', 'Pippin',
  'Bramble', 'Cobble', 'Saffron', 'Mirth', 'Dapple', 'Holloway',
];
// Two-word parts — deliberately disjoint so we never get "Meadow Meadow".
const NAME_FIRST = [
  'Alder', 'Willow', 'Cedar', 'Rowan', 'Hazel', 'Honey', 'Fern', 'Linden',
  'Poppy', 'Maple', 'Lily', 'Birch', 'Bramble', 'Golden', 'Silver', 'Wild',
  'Sunny', 'Quiet', 'North', 'River', 'Amber', 'Copper', 'Soft', 'Far',
  'Little', 'High', 'Low', 'Bright',
];
const NAME_SECOND = [
  'Brook', 'Hollow', 'Bend', 'Glade', 'Patch', 'Crossing', 'Pond', 'Vale',
  'Rise', 'Ridge', 'Haven', 'Acre', 'Field', 'Grove', 'Fold', 'Crest',
  'Orchard', 'Meadow', 'Harbor', 'Bloom', 'Harvest', 'Pasture', 'Copse', 'Nook',
];
// Soft flavor by primary crop so a dairy farm leans pasture-y, etc.
const NAME_BY_FARM = {
  orchard: { singles: ['Pippin', 'Russet', 'Juniper', 'Lark'], seconds: ['Orchard', 'Grove', 'Glade', 'Vale'] },
  vegetable: { singles: ['Hearth', 'Sorrel', 'Fennel', 'Yarrow'], seconds: ['Acre', 'Patch', 'Field', 'Fold'] },
  flower: { singles: ['Thistle', 'Aster', 'Mallow', 'Lumen'], seconds: ['Glade', 'Bloom', 'Vale', 'Nook'] },
  vineyard: { singles: ['Ember', 'Cinder', 'Sable', 'Saffron'], seconds: ['Ridge', 'Crest', 'Vale', 'Rise'] },
  mushroom: { singles: ['Gloam', 'Moss', 'Marrow', 'Nettle'], seconds: ['Hollow', 'Grove', 'Bend', 'Copse'] },
  dairy: { singles: ['Clover', 'Pebble', 'Wren', 'Dapple'], seconds: ['Fold', 'Pasture', 'Haven', 'Meadow'] },
  pumpkin: { singles: ['Briar', 'Ember', 'Quill', 'Russet'], seconds: ['Hollow', 'Patch', 'Harvest', 'Acre'] },
};

function pickArchetype(seed, rng) {
  if (SHOWCASE_SEEDS[seed]) return SHOWCASE_SEEDS[seed].archetype;
  return rng.pick(ARCHETYPES);
}

function pickPrimaryFarm(seed, rng) {
  if (SHOWCASE_SEEDS[seed]) return SHOWCASE_SEEDS[seed].primaryFarm;
  return rng.pick(PRIMARY_FARM_IDS);
}

/**
 * Cool one- or two-word farm names. Showcase seeds keep their hand-picked titles.
 * Generated farms lean two-word (~78%); rare singles are brand-y (Ember, Briar) —
 * never lone generics like "Orchard" or "Meadow".
 */
function pickTitle(seed, rng, primaryFarmId = null) {
  if (SHOWCASE_SEEDS[seed]) return SHOWCASE_SEEDS[seed].title;

  const flavor = NAME_BY_FARM[primaryFarmId] || null;
  const wantSingle = rng.chance(0.22);
  if (wantSingle) {
    const singles = flavor?.singles?.length
      ? [...NAME_SINGLE, ...flavor.singles, ...flavor.singles]
      : NAME_SINGLE;
    return rng.pick(singles);
  }

  const firstPool = NAME_FIRST;
  const secondPool = flavor?.seconds?.length
    ? [...NAME_SECOND, ...flavor.seconds, ...flavor.seconds]
    : NAME_SECOND;
  const first = rng.pick(firstPool);
  let second = rng.pick(secondPool);
  // Extra guard against any accidental same-token compound.
  if (second.toLowerCase() === first.toLowerCase()) {
    second = rng.pick(NAME_SECOND.filter((w) => w.toLowerCase() !== first.toLowerCase())) || 'Vale';
  }
  return `${first} ${second}`;
}

const ENCLOSURE_STYLES = ['stone', 'cobble', 'wood'];
const SHOWCASE_ENCLOSURE_STYLES = {
  'WILLOW-07': 'stone',
  'CLOVER-19': 'wood',
  'POPPY-08': 'cobble',
  'MAPLE-31': 'cobble',
  'AMBER-12': 'wood',
  'LILY-44': 'stone',
  'MOREL-52': 'cobble',
  'VERDANT-64': 'wood',
  'HARVEST-95': 'cobble',
  'CINDER-88': 'stone',
  'BROOK-77': 'wood',
};

function pickStyle(seed, archetype, primaryFarmId, rng) {
  const encRng = createRng(`${seed}:enclosure`);
  const enclosureStyle = SHOWCASE_ENCLOSURE_STYLES[seed] || encRng.pick(ENCLOSURE_STYLES);
  const preset = SHOWCASE_SEEDS[seed];
  if (preset) {
    return {
      mirrored: !!preset.mirrored,
      roofStyle: preset.roofStyle,
      bridgeType: preset.bridgeType,
      heroBuilding: preset.heroBuilding,
      barnStyle: preset.barnStyle || 'red',
      pathStyle: preset.pathStyle || 'warm-sand',
      enclosureStyle,
      farmAngle: preset.farmAngle,
      groveMotif: preset.groveMotif,
      bigSwimLake: Boolean(preset.bigSwimLake),
    };
  }
  // Artful farm-affinity weighting for hero companion building
  const buildingPool =
    primaryFarmId === 'dairy'
      ? ['barn_timber', 'barn_timber', 'barn_timber', 'watermill_stone']
      : primaryFarmId === 'flower' || primaryFarmId === 'vegetable'
      ? ['greenhouse_glass', 'greenhouse_glass', 'watermill_stone', 'barn_timber']
      : primaryFarmId === 'mushroom'
      ? ['watermill_stone', 'watermill_stone', 'greenhouse_glass', 'barn_timber']
      : ['watermill_stone', 'barn_timber', 'barn_timber', 'greenhouse_glass'];
  return {
    mirrored: archetype !== 'winding-brook' && rng.chance(0.48),
    roofStyle: rng.pick(ROOF_STYLES),
    bridgeType: rng.pick(BRIDGE_TYPES),
    heroBuilding: rng.pick(buildingPool),
    barnStyle: rng.pick(BARN_STYLES),
    pathStyle: rng.pick(PATH_STYLES),
    enclosureStyle,
    farmAngle: rng.chance(0.25) ? 0 : rng.range(-0.15, 0.15),
    groveMotif: rng.pick(GROVE_MOTIFS),
  };
}

/**
 * Generates creek centerline & natural bank contours across all 6 watershed shapes.
 * Supports both NS vertical creeks and EW horizontal brooks (`winding-brook`).
 */
function buildCreek(archetype, terrainRng, opts = {}) {
  const phase = terrainRng.range(-1.1, 1.1);
  const bankPhase = terrainRng.range(0, Math.PI * 2);

  if (archetype === 'winding-brook') {
    const baseY = terrainRng.range(-1.4, 1.4);
    const slope = terrainRng.range(-0.04, 0.05);
    const baseHalf = terrainRng.range(2.35, 2.85);
    const amp1 = terrainRng.range(1.6, 2.7);
    const amp2 = terrainRng.range(0.45, 0.95);

    const centerline = [];
    const leftBank = [];
    const rightBank = [];
    for (let x = -78; x <= 78; x += 1.0) {
      const t = x / 32;
      const cy =
        baseY +
        slope * x +
        Math.sin(t * 2.2 + phase) * amp1 +
        Math.cos(t * 4.1 - phase * 0.5) * amp2;
      const half =
        baseHalf *
        (0.92 + 0.14 * Math.sin(t * 2.8 + bankPhase) + 0.06 * Math.cos(t * 5.2));
      const wobbleT = 0.22 * Math.sin(x * 0.42 + bankPhase) + 0.10 * Math.cos(x * 0.85);
      const wobbleB = 0.22 * Math.sin(x * 0.40 - bankPhase) + 0.10 * Math.sin(x * 0.82);
      const topY = cy - half + wobbleT;
      const bottomY = cy + half + wobbleB;

      centerline.push({ x, y: cy, halfWidth: half, topY, bottomY });
      leftBank.push([x, topY]);
      rightBank.push([x, bottomY]);
    }
    return {
      orientation: 'ew',
      centerline,
      leftBank,
      rightBank,
    };
  }

  // North-South watershed shapes (center-creek, edge-creek, upstream-crossing, oxbow-bend, pond-meadow)
  const baseHalf = terrainRng.range(2.45, 3.05);
  const amp1 =
    archetype === 'oxbow-bend'
      ? terrainRng.range(1.2, 1.9)
      : terrainRng.range(2.2, 3.6);
  const amp2 = terrainRng.range(0.6, 1.25);

  let baseX = 0;
  let slope = 0;
  if (archetype === 'center-creek') {
    baseX = terrainRng.range(-1.4, 1.4);
    slope = terrainRng.range(-0.04, 0.05);
  } else if (archetype === 'edge-creek') {
    baseX = terrainRng.range(13.2, 15.0);
    slope = terrainRng.range(-0.04, 0.04);
  } else if (archetype === 'upstream-crossing') {
    baseX = terrainRng.range(-2.2, -0.4);
    slope = terrainRng.range(0.24, 0.32);
  } else if (archetype === 'oxbow-bend') {
    // Sweeps dramatically eastward in the center (-8..+8), creating a sunny western peninsula
    baseX = terrainRng.range(-2.4, -0.6);
    slope = terrainRng.range(-0.03, 0.03);
  } else {
    // pond-meadow: gentle central creek that swells into a wide calm lily pond around y = -2..+2
    baseX = terrainRng.range(-0.8, 1.0);
    slope = terrainRng.range(-0.03, 0.03);
  }

  const pondCenterY = terrainRng.range(-2.4, 1.8);
  const oxbowAmp = terrainRng.range(7.2, 9.2);

  const centerline = [];
  const leftBank = [];
  const rightBank = [];

  for (let y = -74; y <= 74; y += 1.0) {
    const t = y / 21;
    let cx =
      baseX +
      slope * y +
      Math.sin(t * 2.15 + phase) * amp1 +
      Math.cos(t * 4.3 - phase * 0.6) * amp2;

    if (archetype === 'oxbow-bend') {
      const bell = Math.exp(-Math.pow((y - 0.5) / 12.5, 2));
      cx += oxbowAmp * bell;
    }

    let half =
      baseHalf *
      (0.92 + 0.16 * Math.sin(t * 2.8 + bankPhase) + 0.07 * Math.cos(t * 5.7));

    if (archetype === 'pond-meadow') {
      // Lily Pond swim-lake test: a wider, longer basin with room for a dock.
      const bigLake = Boolean(opts.bigSwimLake);
      const bellW = bigLake ? 8.6 : 7.2;
      const bellAmp = bigLake ? 5.55 : 3.15;
      const pondBell = Math.exp(-Math.pow((y - pondCenterY) / bellW, 2));
      half += bellAmp * pondBell;
    }

    const wobbleL = 0.26 * Math.sin(y * 0.45 + bankPhase) + 0.13 * Math.cos(y * 0.9);
    const wobbleR = 0.26 * Math.sin(y * 0.43 - bankPhase) + 0.13 * Math.sin(y * 0.88);
    const leftX = cx - half + wobbleL;
    const rightX = cx + half + wobbleR;

    centerline.push({ y, x: cx, halfWidth: half, leftX, rightX });
    leftBank.push([leftX, y]);
    rightBank.push([rightX, y]);
  }

  return {
    orientation: 'ns',
    pondCenterY: archetype === 'pond-meadow' ? pondCenterY : null,
    centerline,
    leftBank,
    rightBank,
  };
}

/**
 * Generates perimeter enclosure segments + matching gate & harvest crate
 * in rotated local farm coordinates (`farmBox.heading`).
 */
function buildPrimaryEnclosure(farmBox, gateSide, recipe, objects, enclosureStyle = 'stone') {
  const { center, w, d, heading = 0 } = farmBox;
  const hw = w * 0.5;
  const hd = d * 0.5;
  const toWorld = (u, v) => localToWorld2D(center, heading, [u, v]);

  const cNW = toWorld(-hw, -hd);
  const cNE = toWorld(hw, -hd);
  const cSE = toWorld(hw, hd);
  const cSW = toWorld(-hw, hd);

  const enc = recipe.enclosure;
  const isWood = enclosureStyle === 'wood';
  const wallAsset = isWood ? 'fence_timber' : 'wall_stone';
  const gateAsset = isWood ? 'gate_timber' : 'gate_orchard';
  const wallStyle = enclosureStyle === 'cobble' ? 'cobble' : isWood ? 'wood' : 'stone';
  const gateSpan = enc.gateWidth ?? 2.8;
  const segStep = isWood ? 2.0 : enc.segmentStep ?? 1.9;
  const wallDepth = isWood ? 0.45 : enclosureStyle === 'cobble' ? 0.74 : 0.72;
  let gatePos;
  let gateHeading;
  let gateOutside;
  let gateInside;
  let cratePos;

  const edges = [];
  const addWallSpan = (a, b, tag) => {
    const len = dist2(a, b);
    if (len < 0.7) return;
    const count = Math.max(1, Math.round(len / segStep));
    const segLen = len / count;
    const yaw = Math.atan2(b[1] - a[1], b[0] - a[0]);
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      objects.push({
        id: `wall_${tag}_${i}`,
        assetId: wallAsset,
        wallStyle,
        position: [lerp(a[0], b[0], t), lerp(a[1], b[1], t)],
        heading: yaw,
        width: segLen + 0.12,
        depth: wallDepth,
        scale: 1,
        variant: i % 3,
      });
    }
  };

  if (gateSide === 'south') {
    const gu = hw * 0.30;
    const gv = hd;
    gatePos = toWorld(gu, gv);
    gateHeading = heading;
    gateOutside = toWorld(gu, gv + 1.85);
    gateInside = toWorld(gu, gv - 1.7);
    // Park the harvest crate well clear of the gate throat so walkers aren't pinched into the post
    cratePos = toWorld(gu + Math.max(4.15, gateSpan * 0.55 + 2.85), gv + 2.05);

    edges.push([cNW, cNE, 'n'], [cNE, cSE, 'e'], [cSW, cNW, 'w']);
    edges.push([cSW, toWorld(gu - gateSpan * 0.5, gv), 's1']);
    edges.push([toWorld(gu + gateSpan * 0.5, gv), cSE, 's2']);
  } else if (gateSide === 'north') {
    const gu = hw * 0.25;
    const gv = -hd;
    gatePos = toWorld(gu, gv);
    gateHeading = heading + Math.PI;
    gateOutside = toWorld(gu, gv - 1.85);
    gateInside = toWorld(gu, gv + 1.7);
    cratePos = toWorld(gu - Math.max(4.15, gateSpan * 0.55 + 2.85), gv - 2.05);

    edges.push([cSW, cSE, 's'], [cNE, cSE, 'e'], [cSW, cNW, 'w']);
    edges.push([cNW, toWorld(gu - gateSpan * 0.5, gv), 'n1']);
    edges.push([toWorld(gu + gateSpan * 0.5, gv), cNE, 'n2']);
  } else {
    const gu = hw;
    const gv = hd * 0.24;
    gatePos = toWorld(gu, gv);
    gateHeading = heading - Math.PI * 0.5;
    gateOutside = toWorld(gu + 1.85, gv);
    gateInside = toWorld(gu - 1.7, gv);
    cratePos = toWorld(gu + 2.05, gv - Math.max(4.15, gateSpan * 0.55 + 2.85));

    edges.push([cNW, cNE, 'n'], [cSW, cSE, 's'], [cSW, cNW, 'w']);
    edges.push([cNE, toWorld(gu, gv - gateSpan * 0.5), 'e1']);
    edges.push([toWorld(gu, gv + gateSpan * 0.5), cSE, 'e2']);
  }

  for (const [a, b, tag] of edges) addWallSpan(a, b, tag);

  const gateObj = {
    id: 'primary_gate',
    assetId: gateAsset,
    wallStyle,
    position: gatePos,
    heading: gateHeading,
    width: gateSpan,
    depth: wallDepth,
    scale: 1,
    variant: 0,
  };
  objects.push(gateObj);

  objects.push({
    id: 'primary_crate',
    assetId: 'crate_apples',
    crateKind: recipe.crateVariant || 'apples',
    position: cratePos,
    heading: gateHeading + 0.14,
    scale: 1,
    variant: 0,
  });

  return { gateObj, gateOutside, gateInside };
}

/**
 * Mirrors an entire NS-oriented parcel cleanly across X = 0 (`x -> -x`),
 * flipping west/east banks while preserving 100% of clearances & path connectivity.
 */
function mirrorParcelAcrossX(parcel) {
  const mirrorPt = ([x, y]) => [-x, y];

  // 1. Creek banks & centerline
  const newCenterline = parcel.creek.centerline.map((row) => ({
    y: row.y,
    x: -row.x,
    halfWidth: row.halfWidth,
    leftX: -row.rightX,
    rightX: -row.leftX,
  }));
  parcel.creek = {
    ...parcel.creek,
    centerline: newCenterline,
    leftBank: parcel.creek.rightBank.map(mirrorPt),
    rightBank: parcel.creek.leftBank.map(mirrorPt),
  };

  // 1b. Natural Pond (standalone meadow pond or creek basin)
  if (parcel.pond) {
    parcel.pond = {
      ...parcel.pond,
      center: mirrorPt(parcel.pond.center),
      angle: -(parcel.pond.angle || 0),
      outline: parcel.pond.outline ? parcel.pond.outline.map(mirrorPt).reverse() : null,
    };
  }

  // 1c. Guaranteed Working Roadside Farm Stand
  if (parcel.farmstand) {
    parcel.farmstand = {
      ...parcel.farmstand,
      position: mirrorPt(parcel.farmstand.position),
      frontPoint: mirrorPt(parcel.farmstand.frontPoint),
      heading: -(parcel.farmstand.heading || 0),
    };
  }

  // 2. Paths
  for (const p of parcel.paths) {
    p.controlPoints = p.controlPoints.map(mirrorPt);
    p.samples = p.samples.map(mirrorPt);
  }

  // 3. Farm areas
  for (const area of parcel.farmAreas) {
    area.center = mirrorPt(area.center);
    area.heading = -(area.heading || 0);
    area.outline = area.outline.map(mirrorPt).reverse();
    area.accessPoint = mirrorPt(area.accessPoint);
    if (area.gateSide === 'east') area.gateSide = 'west';
    else if (area.gateSide === 'west') area.gateSide = 'east';
  }

  // 4. Bridge (swap landings so landingWest stays west-most)
  const newWest = mirrorPt(parcel.bridge.landingEast);
  const newEast = mirrorPt(parcel.bridge.landingWest);
  const newBridgeHeading = Math.atan2(newEast[1] - newWest[1], newEast[0] - newWest[0]);
  parcel.bridge.landingWest = newWest;
  parcel.bridge.landingEast = newEast;
  parcel.bridge.position = newWest;
  parcel.bridge.heading = newBridgeHeading;

  // 5. Objects
  for (const obj of parcel.objects) {
    if (obj.assetId === 'bridge_stone' || obj.assetId === 'bridge_timber') {
      obj.position = newWest;
      obj.heading = newBridgeHeading;
      continue;
    }
    obj.position = mirrorPt(obj.position);
    if (
      obj.assetId === 'wall_stone' ||
      obj.assetId === 'fence_timber' ||
      obj.assetId === 'watermill_stone'
    ) {
      obj.heading = Math.atan2(Math.sin(obj.heading), -Math.cos(obj.heading));
    } else if (obj.heading) {
      obj.heading = -obj.heading;
    }
  }

  if (parcel.wineBarrelPos) parcel.wineBarrelPos = mirrorPt(parcel.wineBarrelPos);
  if (parcel.wineBarrelWorkPt) parcel.wineBarrelWorkPt = mirrorPt(parcel.wineBarrelWorkPt);

  // 6. Fireflies
  for (const f of parcel.fireflies) {
    f.x = -f.x;
  }

  // 7. Living Fauna & Ambient Bugs (waterfowl, livestock, swallows, dragonflies, ladybugs, spores)
  if (parcel.fauna) {
    for (const d of parcel.fauna.ducks || []) d.laneOffset = -(d.laneOffset || 0);
    for (const a of parcel.fauna.livestock || []) {
      a.position = mirrorPt(a.position);
      a.facing = -(a.facing || 1);
    }
    for (const b of parcel.fauna.birds || []) {
      b.cx = -b.cx;
    }
    const bugs = parcel.fauna.bugs;
    if (bugs) {
      for (const df of bugs.dragonflies || []) df.x = -df.x;
      for (const lb of bugs.ladybugs || []) lb.x = -lb.x;
      for (const sp of bugs.spores || []) sp.x = -sp.x;
    }
    for (const pet of parcel.fauna.pets || []) {
      if (pet.home) pet.home = [-pet.home[0], pet.home[1], pet.home[2] || 0, pet.home[3] || 0];
      if (pet.waypoints) {
        pet.waypoints = pet.waypoints.map((w) => [-w[0], w[1], w[2] || 0, w[3] || 0]);
      }
      pet.facing = -(pet.facing || 1);
    }
  }

  // 8. Living Storybook Farmers (mirror route waypoints & interior harvest spots cleanly across X!)
  if (parcel.farmers) {
    for (const f of parcel.farmers) {
      if (f.home) f.home = [-f.home[0], f.home[1], f.home[2] || 0];
      if (f.waypoints) {
        f.waypoints = f.waypoints.map((w) => [-w[0], w[1], w[2] || 0, w[3] || 0]);
      }
      if (f.harvestSpots) {
        f.harvestSpots = f.harvestSpots.map((p) => [-p[0], p[1]]);
      }
      if (Array.isArray(f.itinerary)) {
        f.itinerary = f.itinerary.map((leg) => ({
          ...leg,
          waypoints: leg.waypoints ? leg.waypoints.map((w) => [-w[0], w[1], w[2] || 0, w[3] || 0]) : leg.waypoints,
          returnWaypoints: leg.returnWaypoints
            ? leg.returnWaypoints.map((w) => [-w[0], w[1], w[2] || 0, w[3] || 0])
            : leg.returnWaypoints,
          harvestSpots: leg.harvestSpots ? leg.harvestSpots.map((p) => [-p[0], p[1]]) : leg.harvestSpots,
        }));
      }
      f.facing = -(f.facing || 1);
    }
  }

  // 9. Optional Farm Square courtyard plaza (mirror center, danceSpots, and lanternPosts cleanly across X!)
  if (parcel.farmSquare) {
    const sq = parcel.farmSquare;
    if (sq.center) sq.center = [-sq.center[0], sq.center[1]];
    if (Array.isArray(sq.danceSpots)) {
      sq.danceSpots = sq.danceSpots.map((pt) => [-pt[0], pt[1]]);
    }
    if (Array.isArray(sq.lanternPosts)) {
      sq.lanternPosts = sq.lanternPosts.map((lp) => ({
        ...lp,
        position: [-lp.position[0], lp.position[1]],
      }));
    }
  }

  parcel.mirrored = true;
  return parcel;
}

/**
 * Evaluates whether a perimeter woodland candidate should be kept under the seed's
 * sculptural grove motif (creates painterly negative space & sunlit vistas!).
 */
/**
 * True when every corner / edge midpoint of a landmark footprint sits on dry land
 * (clear of creek AND pond), with a buffer so seats never overhang the shoreline.
 */
function landmarkFootprintDry(spec, creek, pond, buffer = 0.85) {
  if (!spec?.position) return false;
  const poly = objectFootprint(spec, 0.35);
  if (!poly?.length) return false;
  if (!isPolyDry(creek, poly, buffer)) return false;
  if (pond?.center) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if (isPointInPond(pond, a, buffer)) return false;
      if (isPointInPond(pond, [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5], buffer)) return false;
    }
  }
  return true;
}

/** Nudge a creekside/lakeside bench inland until its full footprint is dry. */
function nudgeBenchOntoDryLand(bench, creek, pond, bounds, maxSteps = 16) {
  if (!bench?.position) return false;
  const h = bench.heading || 0;
  const faceX = -Math.sin(h);
  const faceY = Math.cos(h);
  for (let step = 0; step < maxSteps; step++) {
    if (landmarkFootprintDry(bench, creek, pond, 0.95)) return true;
    let nx = -faceX;
    let ny = -faceY;
    if (pond?.center) {
      const dx = bench.position[0] - pond.center[0];
      const dy = bench.position[1] - pond.center[1];
      const len = Math.hypot(dx, dy) || 1;
      nx = dx / len;
      ny = dy / len;
    } else if (creek) {
      if (creek.orientation === 'ew') {
        const row = creekAtX(creek, bench.position[0]);
        nx = 0;
        ny = bench.position[1] >= row.y ? 1 : -1;
      } else {
        const row = creekAtY(creek, bench.position[1]);
        nx = bench.position[0] >= row.x ? 1 : -1;
        ny = 0;
      }
    }
    bench.position = [bench.position[0] + nx * 0.38, bench.position[1] + ny * 0.38];
    if (!pointInBounds(bench.position, bounds, 2.0)) return false;
  }
  return landmarkFootprintDry(bench, creek, pond, 0.95);
}

function keepInGroveMotif(pt, bounds, motif, rng) {
  const [x, y] = pt;
  // Always keep outer forest skirt outside visible parcel margins well-populated
  const outsideParcel =
    x < bounds.minX - 2.5 ||
    x > bounds.maxX + 2.5 ||
    y < bounds.minY - 2.5 ||
    y > bounds.maxY + 2.5;
  if (outsideParcel) return true;

  if (motif === 'corner-groves') {
    // Open breezy meadow on top-right & bottom-left mid-edges; lush corner groves
    const nearNE = x > 6 && x < 24 && y < -14;
    const nearSW = x < -4 && x > -24 && y > 14;
    if ((nearNE || nearSW) && rng.chance(0.78)) return false;
  } else if (motif === 'north-woods') {
    // Dense storybook northern forest opening into an airy sunlit southern meadow
    if (y > 15 && Math.abs(x) < 22 && rng.chance(0.75)) return false;
  } else if (motif === 'twin-glades') {
    // Lush eastern & western woodland wings with open central valley views north & south
    if (Math.abs(x) < 16 && Math.abs(y) > 15 && rng.chance(0.72)) return false;
  }
  return true;
}

function buildArchetypeAttempt(seed, archetype, primaryFarmId, style, attempt) {
  // Layout v2: full-parcel woven homestead glades, organic curved paths & interior woodland groves!
  const rootRng = createRng(attempt === 0 ? `${seed}::v2` : `${seed}::v2#retry${attempt}`);
  const terrainRng = rootRng.fork('terrain');
  const zoneRng = rootRng.fork('zones');
  const pathRng = rootRng.fork('paths');
  const propRng = rootRng.fork('props');

  const bounds = { ...PARCEL_BOUNDS };
  const bigSwimLake = Boolean(style.bigSwimLake) || seed === 'LILY-44';
  const creek = buildCreek(archetype, terrainRng, { bigSwimLake });
  const objects = [];
  const farmAreas = [];
  const paths = [];
  const landmarks = [];

  let farmBox;
  let gateSide;
  let cottagePos;
  let cottageTarget;
  let apiaryCenter;
  let apiaryAccess;
  let bridgeStart;
  let bridgeEnd;

  const farmHeading = attempt > 2 ? 0 : style.farmAngle || 0;

  if (archetype === 'center-creek') {
    const bridgeY = zoneRng.range(3.5, 7.6);
    const rowB = creekAtY(creek, bridgeY);
    bridgeStart = [rowB.leftX - 1.45, bridgeY + 0.35];
    bridgeEnd = [rowB.rightX + 1.45, bridgeY - 0.35];

    const ow = zoneRng.range(15.6, 17.4);
    const od = zoneRng.range(11.6, 13.0);
    // Spread primary farm deeper into the upper-west quadrant to utilize the full parcel!
    const ocY = zoneRng.range(-10.2, -5.6);
    let minLeft = Infinity;
    for (let y = ocY - od * 0.5 - 2; y <= ocY + od * 0.5 + 2; y += 1) {
      minLeft = Math.min(minLeft, creekAtY(creek, y).leftX);
    }
    const maxCenterX = minLeft - ow * 0.5 - 3.6;
    const minCenterX = bounds.minX + ow * 0.5 + 2.8;
    const ocX = lerp(minCenterX, Math.max(minCenterX, maxCenterX), zoneRng.range(0.22, 0.62));
    farmBox = { center: [ocX, ocY], w: ow, d: od, heading: farmHeading };
    gateSide = 'south';

    const cotY = zoneRng.range(-12.2, -7.8);
    let maxRightCot = -Infinity;
    for (let y = cotY - 4; y <= cotY + 4; y += 1) {
      maxRightCot = Math.max(maxRightCot, creekAtY(creek, y).rightX);
    }
    const cotX = Math.min(bounds.maxX - 6.2, maxRightCot + zoneRng.range(11.0, 15.2));
    cottagePos = [cotX, cotY];
    cottageTarget = [bridgeEnd[0] + 2.5, bridgeEnd[1] - 0.5];

    const apiY = zoneRng.range(10.0, 13.8);
    let maxRightApi = -Infinity;
    for (let y = apiY - 4; y <= apiY + 4; y += 1) {
      maxRightApi = Math.max(maxRightApi, creekAtY(creek, y).rightX);
    }
    const apiX = Math.min(bounds.maxX - 5.8, maxRightApi + zoneRng.range(11.2, 15.8));
    apiaryCenter = [apiX, apiY];
    apiaryAccess = [apiX - 4.4, apiY - 1.2];
  } else if (archetype === 'edge-creek') {
    const bridgeY = zoneRng.range(-2.6, 2.4);
    const rowB = creekAtY(creek, bridgeY);
    bridgeStart = [rowB.leftX - 1.45, bridgeY + 0.25];
    bridgeEnd = [rowB.rightX + 1.45, bridgeY - 0.25];

    const ow = zoneRng.range(15.2, 16.8);
    const od = zoneRng.range(11.6, 12.8);
    const ocX = zoneRng.range(-21.2, -18.0);
    const ocY = zoneRng.range(-11.4, -7.6);
    farmBox = { center: [ocX, ocY], w: ow, d: od, heading: farmHeading };
    gateSide = 'east';

    const cotX = zoneRng.range(-5.5, 1.5);
    const cotY = zoneRng.range(9.2, 13.0);
    cottagePos = [cotX, cotY];
    cottageTarget = [cotX - 3.5, cotY - 7.5];

    const apiY = bridgeY + zoneRng.range(-2.2, 3.2);
    let maxRightApi = -Infinity;
    for (let y = apiY - 4; y <= apiY + 4; y += 1) {
      maxRightApi = Math.max(maxRightApi, creekAtY(creek, y).rightX);
    }
    const apiX = Math.min(bounds.maxX - 5.2, Math.max(maxRightApi + 5.8, bridgeEnd[0] + 4.8));
    apiaryCenter = [apiX, apiY];
    apiaryAccess = [bridgeEnd[0] + 1.4, bridgeEnd[1]];
  } else if (archetype === 'upstream-crossing') {
    const bridgeY = zoneRng.range(-13.2, -9.8);
    const rowB = creekAtY(creek, bridgeY);
    bridgeStart = [rowB.leftX - 1.45, bridgeY + 0.3];
    bridgeEnd = [rowB.rightX + 1.45, bridgeY - 0.3];

    const ow = zoneRng.range(15.2, 16.8);
    const od = zoneRng.range(11.4, 12.6);
    const ocY = zoneRng.range(7.8, 11.4);
    let minLeft = Infinity;
    for (let y = ocY - od * 0.5 - 2; y <= ocY + od * 0.5 + 2; y += 1) {
      minLeft = Math.min(minLeft, creekAtY(creek, y).leftX);
    }
    const maxCenterX = minLeft - ow * 0.5 - 3.4;
    const minCenterX = bounds.minX + ow * 0.5 + 2.8;
    const ocX = lerp(minCenterX, Math.max(minCenterX, maxCenterX), zoneRng.range(0.22, 0.58));
    farmBox = { center: [ocX, ocY], w: ow, d: od, heading: farmHeading };
    gateSide = 'north';

    const cotY = zoneRng.range(-12.0, -7.2);
    let maxRightCot = -Infinity;
    for (let y = cotY - 4; y <= cotY + 4; y += 1) {
      maxRightCot = Math.max(maxRightCot, creekAtY(creek, y).rightX);
    }
    const cotX = Math.min(bounds.maxX - 6.2, maxRightCot + zoneRng.range(11.2, 15.2));
    cottagePos = [cotX, cotY];
    cottageTarget = [bridgeEnd[0] + 2.0, bridgeEnd[1] + 2.2];

    const apiY = zoneRng.range(8.8, 13.2);
    let maxRightApi = -Infinity;
    for (let y = apiY - 4; y <= apiY + 4; y += 1) {
      maxRightApi = Math.max(maxRightApi, creekAtY(creek, y).rightX);
    }
    const apiX = Math.min(bounds.maxX - 5.8, maxRightApi + zoneRng.range(10.8, 14.8));
    apiaryCenter = [apiX, apiY];
    apiaryAccess = [apiX - 4.2, apiY - 1.5];
  } else if (archetype === 'oxbow-bend') {
    const bridgeY = zoneRng.range(9.2, 12.6);
    const rowB = creekAtY(creek, bridgeY);
    bridgeStart = [rowB.leftX - 1.45, bridgeY + 0.25];
    bridgeEnd = [rowB.rightX + 1.45, bridgeY - 0.25];

    const ow = zoneRng.range(15.2, 16.8);
    const od = zoneRng.range(11.4, 12.6);
    const ocY = zoneRng.range(-9.5, -4.6);
    let minLeft = Infinity;
    for (let y = ocY - od * 0.5 - 2; y <= ocY + od * 0.5 + 2; y += 1) {
      minLeft = Math.min(minLeft, creekAtY(creek, y).leftX);
    }
    const maxCenterX = minLeft - ow * 0.5 - 3.2;
    const minCenterX = bounds.minX + ow * 0.5 + 2.8;
    const ocX = lerp(minCenterX, Math.max(minCenterX, maxCenterX), zoneRng.range(0.28, 0.68));
    farmBox = { center: [ocX, ocY], w: ow, d: od, heading: farmHeading };
    gateSide = 'south';

    const cotY = zoneRng.range(-13.4, -9.8);
    let maxRightCot = -Infinity;
    for (let y = cotY - 4; y <= cotY + 4; y += 1) {
      maxRightCot = Math.max(maxRightCot, creekAtY(creek, y).rightX);
    }
    const cotX = Math.min(bounds.maxX - 6.0, Math.max(maxRightCot + 6.8, 17.8));
    cottagePos = [cotX, cotY];
    cottageTarget = [cotX - 1.5, cotY + 7.5];

    const apiY = zoneRng.range(9.4, 13.4);
    let maxRightApi = -Infinity;
    for (let y = apiY - 4; y <= apiY + 4; y += 1) {
      maxRightApi = Math.max(maxRightApi, creekAtY(creek, y).rightX);
    }
    const apiX = Math.min(bounds.maxX - 5.8, Math.max(maxRightApi + 7.4, bridgeEnd[0] + 6.8));
    apiaryCenter = [apiX, apiY];
    apiaryAccess = [apiX - 4.4, apiY - 0.8];
  } else if (archetype === 'pond-meadow') {
    const bridgeY = zoneRng.range(9.4, 12.6);
    const rowB = creekAtY(creek, bridgeY);
    bridgeStart = [rowB.leftX - 1.45, bridgeY + 0.3];
    bridgeEnd = [rowB.rightX + 1.45, bridgeY - 0.3];

    const ow = zoneRng.range(15.0, 16.6);
    const od = zoneRng.range(11.4, 12.6);
    const ocY = zoneRng.range(-10.6, -5.8);
    let minLeft = Infinity;
    for (let y = ocY - od * 0.5 - 2; y <= ocY + od * 0.5 + 2; y += 1) {
      minLeft = Math.min(minLeft, creekAtY(creek, y).leftX);
    }
    const maxCenterX = minLeft - ow * 0.5 - 3.2;
    const minCenterX = bounds.minX + ow * 0.5 + 2.8;
    const ocX = lerp(minCenterX, Math.max(minCenterX, maxCenterX), zoneRng.range(0.24, 0.62));
    farmBox = { center: [ocX, ocY], w: ow, d: od, heading: farmHeading };
    gateSide = 'south';

    const cotY = zoneRng.range(-12.6, -8.4);
    let maxRightCot = -Infinity;
    for (let y = cotY - 4; y <= cotY + 4; y += 1) {
      maxRightCot = Math.max(maxRightCot, creekAtY(creek, y).rightX);
    }
    const cotX = Math.min(bounds.maxX - 6.0, maxRightCot + zoneRng.range(9.6, 13.4));
    cottagePos = [cotX, cotY];
    cottageTarget = [bridgeEnd[0] + 2.0, bridgeEnd[1] - 2.0];

    const apiY = zoneRng.range(9.2, 13.4);
    let maxRightApi = -Infinity;
    for (let y = apiY - 4; y <= apiY + 4; y += 1) {
      maxRightApi = Math.max(maxRightApi, creekAtY(creek, y).rightX);
    }
    const apiX = Math.min(bounds.maxX - 5.8, maxRightApi + zoneRng.range(10.2, 14.0));
    apiaryCenter = [apiX, apiY];
    apiaryAccess = [apiX - 4.4, apiY - 1.0];
  } else {
    // winding-brook: horizontal East-West brook! Bridge crosses North-to-South!
    const bridgeX = zoneRng.range(3.5, 9.8);
    const rowB = creekAtX(creek, bridgeX);
    bridgeStart = [bridgeX - 0.3, rowB.topY - 1.45];
    bridgeEnd = [bridgeX + 0.3, rowB.bottomY + 1.45];

    // Primary farm in sunny north-west meadow above the brook
    const ow = zoneRng.range(15.2, 16.8);
    const od = zoneRng.range(10.8, 12.0);
    const ocX = zoneRng.range(-20.2, -14.8);
    let minTop = Infinity;
    for (let x = ocX - ow * 0.5 - 2; x <= ocX + ow * 0.5 + 2; x += 1) {
      minTop = Math.min(minTop, creekAtX(creek, x).topY);
    }
    const maxCenterY = minTop - od * 0.5 - 2.6;
    const minCenterY = bounds.minY + od * 0.5 + 2.2;
    const ocY = lerp(minCenterY, Math.max(minCenterY, maxCenterY), zoneRng.range(0.24, 0.58));
    farmBox = { center: [ocX, ocY], w: ow, d: od, heading: farmHeading * 0.7 };
    gateSide = 'east';

    // Cottage in cozy south-west meadow below the brook
    const cotX = zoneRng.range(-15.5, -9.2);
    let maxBotCot = -Infinity;
    for (let x = cotX - 4.5; x <= cotX + 4.5; x += 1) {
      maxBotCot = Math.max(maxBotCot, creekAtX(creek, x).bottomY);
    }
    const cotY = Math.min(bounds.maxY - 5.8, maxBotCot + zoneRng.range(7.8, 10.6));
    cottagePos = [cotX, cotY];
    cottageTarget = [bridgeEnd[0] - 2.0, bridgeEnd[1] + 1.0];

    // Honey apiary in south-east sunlit clearing across from cottage
    const apiX = zoneRng.range(16.8, 22.8);
    let maxBotApi = -Infinity;
    for (let x = apiX - 4.5; x <= apiX + 4.5; x += 1) {
      maxBotApi = Math.max(maxBotApi, creekAtX(creek, x).bottomY);
    }
    const apiY = Math.min(bounds.maxY - 5.6, maxBotApi + zoneRng.range(7.4, 10.4));
    apiaryCenter = [apiX, apiY];
    apiaryAccess = [apiX - 4.5, apiY - 1.2];
  }

  // Place Cottage with per-seed roof style oriented cleanly toward its approach
  const rawHeading = headingFacingPoint(cottagePos, cottageTarget);
  const cottageHeading = rawHeading + zoneRng.range(-0.14, 0.14);
  const cottageObj = {
    id: 'cottage_main',
    assetId: 'cottage_timber',
    roofStyle: style.roofStyle,
    position: cottagePos,
    heading: cottageHeading,
    scale: 1,
    variant: ROOF_STYLES.indexOf(style.roofStyle),
  };
  objects.push(cottageObj);
  const cottageDoor = resolveConnection2D(cottageObj, 'doorway');
  const cottageApproach = resolveConnection2D(cottageObj, 'approach');

  // Build Primary Farm enclosure + recipe-specific interior pattern (honoring farmBox.heading!)
  const primaryRecipe = FARM_RECIPES[primaryFarmId] || FARM_RECIPES.orchard;
  const farmOutline = obbCorners(farmBox.center, farmBox.heading, farmBox.w, farmBox.d);
  const { gateObj, gateOutside, gateInside } = buildPrimaryEnclosure(
    farmBox,
    gateSide,
    primaryRecipe,
    objects,
    style.enclosureStyle
  );
  const toFarmWorld = (u, v) => localToWorld2D(farmBox.center, farmBox.heading, [u, v]);

  let patternSummary;
  let hasWineBarrels = false;
  let wineBarrelPos = null;
  let wineBarrelWorkPt = null;
  if (primaryRecipe.farmId === 'orchard') {
    const treeRows = 3;
    const treeCols = farmBox.w > 16.5 ? 4 : 3;
    const innerW = farmBox.w - 4.4;
    const innerD = farmBox.d - 4.0;
    for (let r = 0; r < treeRows; r++) {
      for (let c = 0; c < treeCols; c++) {
        const u =
          -innerW * 0.5 +
          (innerW * c) / Math.max(1, treeCols - 1) +
          propRng.range(-0.26, 0.26);
        const v =
          -innerD * 0.5 +
          (innerD * r) / Math.max(1, treeRows - 1) +
          propRng.range(-0.20, 0.20);
        objects.push({
          id: `apple_${r}_${c}`,
          assetId: 'tree_apple',
          position: toFarmWorld(u, v),
          heading: 0,
          scale: propRng.range(0.92, 1.07),
          variant: (r * treeCols + c) % 3,
        });
      }
    }
    patternSummary = { type: 'rows', rows: treeRows, cols: treeCols };
  } else if (primaryRecipe.farmId === 'vegetable') {
    const bedRows = 2;
    const bedCols = 3;
    const innerW = farmBox.w - 5.4;
    const innerD = farmBox.d - 5.8;
    const bedW = Math.min(3.95, innerW / bedCols + 0.52);
    const bedD = Math.min(2.65, innerD / bedRows + 0.12);
    let idx = 0;
    for (let r = 0; r < bedRows; r++) {
      for (let c = 0; c < bedCols; c++) {
        const u = -innerW * 0.5 + (innerW * c) / (bedCols - 1);
        const v = -innerD * 0.5 + (innerD * r) / (bedRows - 1);
        objects.push({
          id: `veg_bed_${r}_${c}`,
          assetId: 'bed_vegetable',
          position: toFarmWorld(u, v),
          heading: farmBox.heading,
          width: bedW,
          depth: bedD,
          scale: 1,
          variant: (idx++) % 4,
        });
      }
    }
    patternSummary = { type: 'raised-beds', rows: bedRows, cols: bedCols };
  } else if (primaryRecipe.farmId === 'vineyard') {
    const vineRows = 3;
    const vineCols = 2;
    const innerW = farmBox.w - 4.8;
    const innerD = farmBox.d - 4.2;
    const rowW = Math.min(4.8, innerW / vineCols - 0.55);
    for (let r = 0; r < vineRows; r++) {
      for (let c = 0; c < vineCols; c++) {
        const u = -innerW * 0.27 + innerW * 0.54 * c;
        const v = -innerD * 0.5 + (innerD * r) / (vineRows - 1);
        objects.push({
          id: `vine_${r}_${c}`,
          assetId: 'trellis_vine',
          position: toFarmWorld(u, v),
          heading: farmBox.heading,
          width: rowW,
          depth: 0.96,
          scale: 1,
          variant: (r + c) % 2,
        });
      }
    }
    patternSummary = { type: 'vine-trellis', rows: vineRows, cols: vineCols };
    // Some vineyards also have Oak Wine Barrels so farmers can press Estate Wine (to sell OR share & dance!)
    const barrelRng = createRng(`${seed}:vineyard-barrels`);
    const wantBarrels =
      seed === 'VERDANT-64' ? true : seed === 'ROWAN-22' ? false : barrelRng() < 0.62;
    if (wantBarrels) {
      const hwB = farmBox.w * 0.5;
      const hdB = farmBox.d * 0.5;
      const candLocal =
        gateSide === 'south'
          ? [
              [hwB * 0.30 - 2.75, hdB + 1.15, hwB * 0.30 - 2.75, hdB + 2.35, farmBox.heading],
              [-hwB * 0.45, hdB + 1.15, -hwB * 0.45, hdB + 2.35, farmBox.heading],
            ]
          : gateSide === 'north'
          ? [
              [hwB * 0.25 + 2.75, -hdB - 1.15, hwB * 0.25 + 2.75, -hdB - 2.35, farmBox.heading + Math.PI],
              [-hwB * 0.42, -hdB - 1.15, -hwB * 0.42, -hdB - 2.35, farmBox.heading + Math.PI],
            ]
          : [
              [hwB + 1.15, hdB * 0.24 + 2.75, hwB + 2.35, hdB * 0.24 + 2.75, farmBox.heading - Math.PI * 0.5],
              [hwB + 1.15, -hdB * 0.45, hwB + 2.35, -hdB * 0.45, farmBox.heading - Math.PI * 0.5],
            ];
      for (const [bu, bv, wu, wv, bHead] of candLocal) {
        const bp = toFarmWorld(bu, bv);
        const wp = toFarmWorld(wu, wv);
        if (
          pointInBounds(bp, bounds, 2.2) &&
          !isPointInWater(creek, bp, 1.45) &&
          !isPointInWater(creek, wp, 1.15)
        ) {
          hasWineBarrels = true;
          wineBarrelPos = bp;
          wineBarrelWorkPt = wp;
          objects.push({
            id: 'vineyard_barrels',
            assetId: 'barrel_wine',
            position: bp,
            heading: bHead,
            width: 2.15,
            depth: 1.15,
            scale: 1,
            variant: 0,
          });
          break;
        }
      }
    }
  } else if (primaryRecipe.farmId === 'mushroom') {
    const bedRows = 2;
    const bedCols = 3;
    const innerW = farmBox.w - 5.6;
    const innerD = farmBox.d - 5.8;
    const bedW = Math.min(3.5, innerW / bedCols + 0.44);
    const bedD = Math.min(2.2, innerD / bedRows + 0.08);
    const variants = [0, 1, 3, 2, 0, 3]; // Spotted crimson, golden chanterelle, glowing seafoam, shiitake
    let idx = 0;
    for (let r = 0; r < bedRows; r++) {
      for (let c = 0; c < bedCols; c++) {
        const u = -innerW * 0.5 + (innerW * c) / (bedCols - 1);
        const v = -innerD * 0.5 + (innerD * r) / (bedRows - 1);
        objects.push({
          id: `mushroom_bed_${r}_${c}`,
          assetId: 'bed_mushroom',
          position: toFarmWorld(u, v),
          heading: farmBox.heading,
          width: bedW,
          depth: bedD,
          scale: 1,
          variant: variants[idx++ % variants.length],
        });
      }
    }
    patternSummary = { type: 'mushroom-logs', rows: bedRows, cols: bedCols };
  } else if (primaryRecipe.farmId === 'dairy') {
    // Lush open clover dairy pasture with cedar water trough & stacked golden hay bales!
    objects.push({
      id: 'dairy_trough',
      assetId: 'trough_water',
      position: toFarmWorld(-farmBox.w * 0.28, -farmBox.d * 0.28),
      heading: farmBox.heading,
      width: 2.3,
      depth: 1.0,
      scale: 1,
      variant: 0,
    });
    objects.push({
      id: 'dairy_hay',
      assetId: 'hay_bale',
      position: toFarmWorld(farmBox.w * 0.28, -farmBox.d * 0.26),
      heading: farmBox.heading + 0.08,
      scale: 1,
      variant: 0,
    });
    patternSummary = { type: 'dairy-paddock', rows: 2, cols: 2 };
  } else if (primaryRecipe.farmId === 'pumpkin') {
    const bedRows = 2;
    const bedCols = 3;
    const innerW = farmBox.w - 5.4;
    const innerD = farmBox.d - 5.8;
    const bedW = Math.min(3.85, innerW / bedCols + 0.50);
    const bedD = Math.min(2.55, innerD / bedRows + 0.10);
    let idx = 0;
    for (let r = 0; r < bedRows; r++) {
      for (let c = 0; c < bedCols; c++) {
        const u = -innerW * 0.5 + (innerW * c) / (bedCols - 1);
        const v = -innerD * 0.5 + (innerD * r) / (bedRows - 1);
        objects.push({
          id: `pumpkin_bed_${r}_${c}`,
          assetId: 'patch_pumpkin',
          position: toFarmWorld(u, v),
          heading: farmBox.heading,
          width: bedW,
          depth: bedD,
          scale: 1,
          variant: (idx++) % 2, // Alternating giant heirloom pumpkins & blueberry bramble rows
        });
      }
    }
    patternSummary = { type: 'pumpkin-berry', rows: bedRows, cols: bedCols };
  } else {
    const bedRows = 3;
    const bedCols = 3;
    const innerW = farmBox.w - 5.0;
    const innerD = farmBox.d - 4.2;
    const bedW = Math.min(3.65, innerW / bedCols + 0.42);
    const bedD = Math.min(1.80, innerD / bedRows - 0.18);
    for (let r = 0; r < bedRows; r++) {
      for (let c = 0; c < bedCols; c++) {
        const u = -innerW * 0.5 + (innerW * c) / (bedCols - 1);
        const v = -innerD * 0.5 + (innerD * r) / (bedRows - 1);
        objects.push({
          id: `flower_bed_${r}_${c}`,
          assetId: 'bed_flowers',
          position: toFarmWorld(u, v),
          heading: farmBox.heading,
          width: bedW,
          depth: bedD,
          scale: 1,
          variant: (r + c) % 4,
        });
      }
    }
    patternSummary = { type: 'flower-rows', rows: bedRows, cols: bedCols };
  }

  farmAreas.push({
    id: `area_${primaryRecipe.farmId}`,
    farmId: primaryRecipe.farmId,
    role: 'primary',
    label: primaryRecipe.name,
    center: farmBox.center,
    heading: farmBox.heading,
    w: farmBox.w,
    d: farmBox.d,
    outline: farmOutline,
    accessPoint: gateObj.position,
    gateSide,
    pattern: patternSummary,
  });

  // Build Honey Apiary cluster (4-5 hives)
  const hiveCount = zoneRng.chance(0.72) ? 5 : 4;
  const apiW = 8.4;
  const apiD = 6.2;
  const apiOutline = obbCorners(apiaryCenter, 0, apiW, apiD);
  const hiveHeading = headingFacingPoint(apiaryCenter, apiaryAccess) * 0.25;
  const hiveOffsets =
    hiveCount === 5
      ? [
          [-2.6, -1.35],
          [0.0, -1.55],
          [2.6, -1.35],
          [-1.35, 1.25],
          [1.45, 1.25],
        ]
      : [
          [-2.2, -1.25],
          [0.9, -1.4],
          [-1.3, 1.25],
          [1.8, 1.15],
        ];
  hiveOffsets.forEach(([ox, oy], idx) => {
    const pos = [
      apiaryCenter[0] + ox + propRng.range(-0.18, 0.18),
      apiaryCenter[1] + oy + propRng.range(-0.15, 0.15),
    ];
    objects.push({
      id: `hive_${idx}`,
      assetId: 'hive_cedar',
      position: pos,
      heading: hiveHeading + propRng.range(-0.08, 0.08),
      scale: 1,
      variant: idx % 2,
    });
  });

  farmAreas.push({
    id: 'area_honey',
    farmId: 'honey',
    label: 'Honey Apiary',
    center: apiaryCenter,
    heading: 0,
    w: apiW,
    d: apiD,
    outline: apiOutline,
    accessPoint: apiaryAccess,
    pattern: { type: 'hive-cluster', count: hiveCount },
  });

  // Bridge object spanning dry opposite landings (stone or cedar timber)
  const bridgeSpan = dist2(bridgeStart, bridgeEnd);
  const bridgeHeading = Math.atan2(bridgeEnd[1] - bridgeStart[1], bridgeEnd[0] - bridgeStart[0]);
  const bridgeAssetId = style.bridgeType || 'bridge_stone';
  const bridge = {
    id: 'bridge_main',
    assetId: bridgeAssetId,
    position: bridgeStart,
    landingWest: bridgeStart,
    landingEast: bridgeEnd,
    heading: bridgeHeading,
    span: bridgeSpan,
    width: bridgeAssetId === 'bridge_timber' ? 2.45 : 2.55,
  };
  objects.push({
    id: bridge.id,
    assetId: bridgeAssetId,
    roofStyle: style.roofStyle,
    position: bridgeStart,
    heading: bridgeHeading,
    span: bridgeSpan,
    width: bridgeSpan,
    depth: bridge.width,
    scale: 1,
    variant: 0,
  });

  // Route smooth paths based on watershed archetype
  const addPath = (id, ctrlPoints, width) => {
    paths.push({
      id,
      width,
      controlPoints: ctrlPoints,
      samples: sampleSmoothPath(ctrlPoints, 0.6),
    });
  };

  // Helper for natural dry curved midpoints so trails weave organically through groves & meadows!
  const dryCurvedMid = (a, b, bendMag = 2.4, t = 0.52) => {
    const mx = lerp(a[0], b[0], t);
    const my = lerp(a[1], b[1], t);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    if (len < 5.5) return [mx, my];
    const nx = -dy / len;
    const ny = dx / len;
    const sign = pathRng.chance(0.5) ? 1 : -1;
    for (const s of [sign, -sign]) {
      const cand = [mx + nx * bendMag * s, my + ny * bendMag * s];
      if (!isPointInWater(creek, cand, 1.8) && pointInBounds(cand, bounds, 2.2)) {
        return cand;
      }
    }
    return [mx, my];
  };

  let primaryHub = null;
  let throughEastHub = null;
  if (archetype === 'center-creek' || archetype === 'oxbow-bend' || archetype === 'pond-meadow') {
    const westJunction = [gateOutside[0] + pathRng.range(-0.6, 0.8), lerp(gateOutside[1], bridgeStart[1], 0.58)];
    primaryHub = westJunction;
    const westApproach = [
      lerp(bounds.minX, westJunction[0], 0.52),
      lerp(bounds.maxY - 4.5, westJunction[1], 0.52) + pathRng.range(-2.2, 2.2),
    ];
    addPath(
      'west_lane',
      [
        [bounds.minX - 24, bounds.maxY - 1.5],
        [bounds.minX - 6, bounds.maxY - 3.5],
        westApproach,
        westJunction,
        dryCurvedMid(westJunction, bridgeStart, 1.8, 0.55),
        bridgeStart,
      ],
      2.25
    );
    addPath('farm_spur', [westJunction, gateOutside, gateObj.position, gateInside], 1.55);

    const eastHub = [bridgeEnd[0] + 4.4, bridgeEnd[1] - 0.6];
    throughEastHub = eastHub;
    addPath(
      'east_lane',
      [
        bridgeEnd,
        eastHub,
        dryCurvedMid(eastHub, cottageApproach, 2.3, 0.50),
        cottageApproach,
        cottageDoor,
      ],
      2.0
    );
    addPath(
      'apiary_spur',
      [
        eastHub,
        dryCurvedMid(eastHub, apiaryAccess, 2.2, 0.52),
        apiaryAccess,
      ],
      1.5
    );
  } else if (archetype === 'edge-creek') {
    const courtyardHub = [
      lerp(gateOutside[0], bridgeStart[0], 0.48),
      lerp(gateOutside[1], bridgeStart[1], 0.52),
    ];
    primaryHub = courtyardHub;
    throughEastHub = bridgeEnd;
    // Keep incoming west_entry cleanly separated from BOTH the timber/stone farm enclosure
    // and the cottage/greenhouse so all 4 lanes radiate out of ONE crisp joining point (courtyardHub)
    // with generous grassy breathing room (zero fence or lane overlap!).
    const farmMaxY = farmAreas[0]?.outline?.length
      ? Math.max(...farmAreas[0].outline.map((pt) => pt[1]))
      : courtyardHub[1] - 3.0;
    const westEntryMidY = Math.min(
      Math.max(bounds.minY + 4.5, farmMaxY + 4.4),
      Math.min(bounds.maxY - 5.5, (cottageApproach[1] + courtyardHub[1]) * 0.5 + 1.8)
    );
    const westEntryBendX = lerp(bounds.minX, courtyardHub[0], 0.50);
    const westEntryBendY = Math.max(farmMaxY + 3.8, lerp(westEntryMidY, courtyardHub[1], 0.35));
    addPath(
      'west_entry',
      [
        [bounds.minX - 24, westEntryMidY],
        [bounds.minX - 6, westEntryMidY],
        [westEntryBendX, westEntryBendY],
        courtyardHub,
        [lerp(courtyardHub[0], bridgeStart[0], 0.55), lerp(courtyardHub[1], bridgeStart[1], 0.55)],
        bridgeStart,
      ],
      2.2
    );
    addPath('farm_spur', [courtyardHub, gateOutside, gateObj.position, gateInside], 1.55);
    addPath('cottage_spur', [courtyardHub, cottageApproach, cottageDoor], 1.9);
    addPath(
      'apiary_spur',
      [bridgeEnd, apiaryAccess, [apiaryCenter[0] - 2.6, apiaryCenter[1] + 0.2]],
      1.55
    );
  } else if (archetype === 'upstream-crossing') {
    const northWestHub = [
      lerp(gateOutside[0], bridgeStart[0], 0.48),
      lerp(gateOutside[1], bridgeStart[1], 0.52),
    ];
    primaryHub = northWestHub;
    addPath(
      'west_lane',
      [
        [bounds.minX - 24, gateOutside[1] + 6.0],
        [bounds.minX - 6, gateOutside[1] + 4.5],
        [lerp(bounds.minX, gateOutside[0], 0.45), gateOutside[1] + 1.5],
        gateOutside,
        northWestHub,
        [bridgeStart[0] - 2.4, bridgeStart[1] + 0.5],
        bridgeStart,
      ],
      2.2
    );
    addPath('farm_spur', [gateOutside, gateObj.position, gateInside], 1.55);

    const eastHub = [bridgeEnd[0] + 4.5, bridgeEnd[1] + 0.8];
    throughEastHub = eastHub;
    addPath('east_lane', [bridgeEnd, eastHub, cottageApproach, cottageDoor], 2.0);
    addPath(
      'apiary_spur',
      [
        eastHub,
        [lerp(eastHub[0], apiaryAccess[0], 0.52) - 1.2, lerp(eastHub[1], apiaryAccess[1], 0.5)],
        apiaryAccess,
      ],
      1.55
    );
  } else {
    // winding-brook: horizontal brook; entry lane enters from west on south bank,
    // branches to cottage & apiary, and crosses bridge north to the primary farm!
    const southHub = [lerp(cottageApproach[0], bridgeEnd[0], 0.55), bridgeEnd[1] + 2.4];
    primaryHub = southHub;
    throughEastHub = southHub;
    addPath(
      'south_entry',
      [
        [bounds.minX - 24, bounds.maxY - 2.5],
        [bounds.minX - 6, bounds.maxY - 4.0],
        [cottageApproach[0] - 5.5, cottageApproach[1] + 2.2],
        cottageApproach,
        southHub,
        bridgeEnd,
      ],
      2.2
    );
    addPath('cottage_spur', [cottageApproach, cottageDoor], 1.8);
    addPath(
      'apiary_spur',
      [
        southHub,
        [lerp(southHub[0], apiaryAccess[0], 0.5), lerp(southHub[1], apiaryAccess[1], 0.5)],
        apiaryAccess,
      ],
      1.55
    );
    addPath(
      'north_farm_lane',
      [
        bridgeStart,
        [bridgeStart[0] - 2.4, lerp(bridgeStart[1], gateOutside[1], 0.65)],
        gateOutside,
        gateObj.position,
        gateInside,
      ],
      1.85
    );
  }

  // Country through-road continuation out the far (east) edge of the parcel so the lane runs
  // all the way through the farm and villagers can travel in & out from BOTH sides!
  // Curves cleanly AROUND the beehives, cottage, and farm enclosure so hives sit beside the path — NEVER on it!
  if (throughEastHub) {
    const cotGuard = objectFootprint(cottageObj, 1.9);
    const farmGuard = obbCorners(farmBox.center, farmBox.heading, farmBox.w, farmBox.d, 1.6);
    const apiGuard = obbCorners(apiaryCenter, 0, apiW, apiD, 2.05);
    const hiveObjs = objects.filter((o) => o.assetId === 'hive_cedar');
    // If throughEastHub itself sits right next to a beehive (e.g. tight oxbow-bend), anchor east_exit
    // slightly back toward bridgeEnd so even the junction stays cleanly clear of every hive!
    let exitStart = throughEastHub;
    if (hiveObjs.some((h) => dist2(exitStart, h.position) < 2.35)) {
      for (const f of [0.35, 0.65, 1.0]) {
        const cand = [lerp(throughEastHub[0], bridgeEnd[0], f), lerp(throughEastHub[1], bridgeEnd[1], f)];
        if (
          !isPointInWater(creek, cand, 1.1) &&
          hiveObjs.every((h) => dist2(cand, h.position) >= 2.35)
        ) {
          exitStart = cand;
          break;
        }
      }
    }
    const isClearPt = (pt) =>
      !isPointInWater(creek, pt, 1.25) &&
      !pointInConvexPoly(pt, cotGuard) &&
      !pointInConvexPoly(pt, farmGuard) &&
      !pointInConvexPoly(pt, apiGuard) &&
      hiveObjs.every((h) => dist2(pt, h.position) >= 2.25);

    const apiClearSouth = Math.min(bounds.maxY - 2.8, apiaryCenter[1] + apiD * 0.5 + 3.6);
    const apiClearNorth = Math.max(bounds.minY + 2.8, apiaryCenter[1] - apiD * 0.5 - 3.6);
    const prefExitY =
      archetype === 'winding-brook'
        ? Math.min(bounds.maxY - 3.0, Math.max(exitStart[1] + 1.5, 8.5))
        : archetype === 'edge-creek'
          ? Math.abs(apiClearSouth - exitStart[1]) <= Math.abs(apiClearNorth - exitStart[1])
            ? apiClearSouth
            : apiClearNorth
          : cottagePos[1] <= exitStart[1]
            ? Math.min(bounds.maxY - 3.2, Math.max(exitStart[1] + 4.5, 6.5))
            : Math.max(bounds.minY + 3.2, Math.min(exitStart[1] - 4.5, -6.5));

    const exitYs = [
      prefExitY,
      apiClearSouth,
      apiClearNorth,
      bounds.maxY - 3.0,
      bounds.minY + 3.0,
      exitStart[1],
      Math.min(bounds.maxY - 3.0, exitStart[1] + 8.5),
      Math.max(bounds.minY + 3.0, exitStart[1] - 8.5),
    ];

    const evalCtrl = (ctrl) => {
      const samp = sampleSmoothPath(ctrl, 0.8);
      for (const p of samp) {
        if (p[0] > bounds.maxX - 0.5) continue;
        // Skip first ~1.2m right at junction where existing road merges (still enforce hive clearance everywhere!)
        if (hiveObjs.some((h) => dist2(p, h.position) < 2.2)) return false;
        if (dist2(p, exitStart) < 1.35) continue;
        if (!isClearPt(p)) return false;
      }
      return true;
    };

    let bestThrough = null;
    for (const ey of exitYs) {
      const edgeIn = [bounds.maxX - 3.0, ey];
      const ctrlCandidates = [
        // Direct smooth single-bend curves
        [exitStart, [lerp(exitStart[0], edgeIn[0], 0.45), lerp(exitStart[1], ey, 0.72)], edgeIn, [bounds.maxX + 6, ey], [bounds.maxX + 24, ey]],
        [exitStart, [lerp(exitStart[0], edgeIn[0], 0.35), ey], edgeIn, [bounds.maxX + 6, ey], [bounds.maxX + 24, ey]],
        // Early lateral dip/climb BEFORE passing the apiary (graceful winding bend around the hives!)
        [exitStart, [exitStart[0] + 0.9, lerp(exitStart[1], ey, 0.82)], [lerp(exitStart[0], edgeIn[0], 0.62), ey], edgeIn, [bounds.maxX + 6, ey], [bounds.maxX + 24, ey]],
        [exitStart, [exitStart[0] + 0.3, ey], [lerp(exitStart[0], edgeIn[0], 0.55), ey], edgeIn, [bounds.maxX + 6, ey], [bounds.maxX + 24, ey]],
        [exitStart, [exitStart[0] - 0.6, ey], [lerp(exitStart[0], edgeIn[0], 0.55), ey], edgeIn, [bounds.maxX + 6, ey], [bounds.maxX + 24, ey]],
        // Gentle extra swing north/south
        [exitStart, [lerp(exitStart[0], edgeIn[0], 0.55), Math.min(bounds.maxY - 2.6, ey + 2.2)], edgeIn, [bounds.maxX + 6, ey], [bounds.maxX + 24, ey]],
        [exitStart, [lerp(exitStart[0], edgeIn[0], 0.55), Math.max(bounds.minY + 2.6, ey - 2.2)], edgeIn, [bounds.maxX + 6, ey], [bounds.maxX + 24, ey]],
      ];
      for (const ctrl of ctrlCandidates) {
        if (evalCtrl(ctrl)) {
          bestThrough = ctrl;
          break;
        }
      }
      if (bestThrough) break;
    }
    if (!bestThrough) {
      // Safe fallback curving early around whichever vertical side of the apiary has more room
      const ey = Math.abs(apiClearSouth - exitStart[1]) <= Math.abs(apiClearNorth - exitStart[1]) ? apiClearSouth : apiClearNorth;
      bestThrough = [
        exitStart,
        [exitStart[0] + 0.8, ey],
        [bounds.maxX - 3.0, ey],
        [bounds.maxX + 6, ey],
        [bounds.maxX + 24, ey],
      ];
    }
    addPath('east_exit', bestThrough, 2.05);
  }

  // Protected footprint list (primary structures + placed landmarks) with generous storybook breathing room
  const protectedPolys = [
    objectFootprint(cottageObj, 2.15),
    obbCorners(farmBox.center, farmBox.heading, farmBox.w, farmBox.d, 2.35),
    obbCorners(apiaryCenter, 0, apiW, apiD, 1.85),
  ];
  // Balanced canopy clearance zones so woodland trees weave naturally into the grounds
  // around buildings & glades without ever crowding roofs or doorways
  const treeProtectedPolys = [
    objectFootprint(cottageObj, 3.25),
    obbCorners(farmBox.center, farmBox.heading, farmBox.w, farmBox.d, 3.1),
    obbCorners(apiaryCenter, 0, apiW, apiD, 2.7),
  ];
  const allPathLines = paths.map((p) => p.samples);
  const nearAnyPath = (pt, clearance) =>
    allPathLines.some((line) => pointToPolylineDist(pt, line) < clearance);
  // Check EVERY corner, edge midpoint, and center of a footprint polygon against all paths
  const isPolyClearOfPaths = (poly, clearance) => {
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      cx += a[0];
      cy += a[1];
      if (nearAnyPath(a, clearance)) return false;
      if (nearAnyPath([(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5], clearance)) return false;
    }
    return !nearAnyPath([cx / poly.length, cy / poly.length], clearance);
  };
  const inProtected = (pt) => protectedPolys.some((poly) => pointInConvexPoly(pt, poly));
  const inTreeProtected = (pt) => treeProtectedPolys.some((poly) => pointInConvexPoly(pt, poly));

  const tryPlaceBuilding = (
    spec,
    { waterBuf = 0.65, pathBuf = 1.95, edgePad = 3.0, footPad = 0.45 } = {}
  ) => {
    const poly = objectFootprint(spec, footPad);
    if (!pointInBounds(spec.position, bounds, edgePad)) return false;
    if (!isPolyDry(creek, poly, waterBuf)) return false;
    if (protectedPolys.some((p) => convexPolysOverlap(p, poly))) return false;
    if (!isPolyClearOfPaths(poly, pathBuf)) return false;
    if (dist2(spec.position, bridgeStart) < 5.4 || dist2(spec.position, bridgeEnd) < 5.4) return false;
    objects.push(spec);
    protectedPolys.push(objectFootprint(spec, 1.95));
    treeProtectedPolys.push(objectFootprint(spec, 3.85));
    return true;
  };

  // ==================== BESPOKE HERO BUILDING PLACEMENT ====================
  // Every parcel tries its farm-matched hero building using an artful spatial rule:
  // - watermill_stone: hugs the creek bank tightly so its rotating paddlewheel dips straight into the blue current!
  // - greenhouse_glass: nestles comfortably beside the primary farm or sunny cottage yard with lawn clearance
  // - barn_timber: anchors a wide homestead clearing side-by-side with the cottage
  let heroBuildingPlaced = null;
  const heroOrder = [
    style.heroBuilding,
    'greenhouse_glass',
    'watermill_stone',
    'barn_timber',
  ].filter((v, idx, arr) => v && arr.indexOf(v) === idx);

  for (const hb of heroOrder) {
    if (heroBuildingPlaced) break;

    if (hb === 'watermill_stone') {
      if (creek.orientation === 'ew') {
        const xSpots = [-18, -10, 16, 21, -2, 12];
        // Prefer north bank (side -1, wheel pointing south toward camera!)
        for (const side of [-1, 1]) {
          for (const x of xSpots) {
            const row = creekAtX(creek, x);
            const rPrev = creekAtX(creek, x - 1.8);
            const rNext = creekAtX(creek, x + 1.8);
            const bankY = side < 0 ? row.topY : row.bottomY;
            const dyBank = (side < 0 ? rNext.topY - rPrev.topY : rNext.bottomY - rPrev.bottomY) / 3.6;
            // Unit outward normal pointing from bank straight into the water (local +X wheel axis!)
            const tLen = Math.hypot(1, dyBank);
            const nx = side < 0 ? -dyBank / tLen : dyBank / tLen;
            const ny = side < 0 ? 1 / tLen : -1 / tLen;
            const heading = Math.atan2(ny, nx);
            for (const bankDist of [2.56, 2.78, 3.02]) {
              const pt = [x - nx * bankDist, bankY - ny * bankDist];
              if (
                tryPlaceBuilding(
                  {
                    id: 'hero_watermill',
                    assetId: 'watermill_stone',
                    roofStyle: style.roofStyle,
                    position: pt,
                    heading,
                    scale: 1,
                    variant: ROOF_STYLES.indexOf(style.roofStyle),
                  },
                  { waterBuf: 0.05, pathBuf: 1.55, edgePad: 2.8, footPad: 0.0 }
                )
              ) {
                heroBuildingPlaced = 'watermill_stone';
                break;
              }
            }
            if (heroBuildingPlaced) break;
          }
          if (heroBuildingPlaced) break;
        }
      } else {
        const ySpots = [-12, -8, -4, 4, 8, 12, -15, 15, 0];
        // Prefer the bank that ends up as the camera-facing WEST bank after optional X mirroring!
        const preferredSides = style.mirrored ? [1, -1] : [-1, 1];
        for (const side of preferredSides) {
          for (const y of ySpots) {
            const row = creekAtY(creek, y);
            const rPrev = creekAtY(creek, y - 1.8);
            const rNext = creekAtY(creek, y + 1.8);
            const bankX = side < 0 ? row.leftX : row.rightX;
            const dxBank = (side < 0 ? rNext.leftX - rPrev.leftX : rNext.rightX - rPrev.rightX) / 3.6;
            // Unit outward normal pointing from dry bank straight into the creek current (local +X wheel axis!)
            const tLen = Math.hypot(dxBank, 1);
            const nx = side < 0 ? 1 / tLen : -1 / tLen;
            const ny = side < 0 ? -dxBank / tLen : dxBank / tLen;
            const heading = Math.atan2(ny, nx);
            for (const bankDist of [2.56, 2.78, 3.02]) {
              const pt = [bankX - nx * bankDist, y - ny * bankDist];
              if (
                tryPlaceBuilding(
                  {
                    id: 'hero_watermill',
                    assetId: 'watermill_stone',
                    roofStyle: style.roofStyle,
                    position: pt,
                    heading,
                    scale: 1,
                    variant: ROOF_STYLES.indexOf(style.roofStyle),
                  },
                  { waterBuf: 0.05, pathBuf: 1.55, edgePad: 2.8, footPad: 0.0 }
                )
              ) {
                heroBuildingPlaced = 'watermill_stone';
                break;
              }
            }
            if (heroBuildingPlaced) break;
          }
          if (heroBuildingPlaced) break;
        }
      }
    } else if (hb === 'greenhouse_glass') {
      // Conservatory comfortably spaced beside the primary garden or cottage yard (Small or grand Large size!)
      const wantLarge =
        primaryFarmId === 'flower' || primaryFarmId === 'vegetable'
          ? propRng.chance(0.55)
          : propRng.chance(0.35);
      const ghThemeVariant =
        primaryFarmId === 'flower'
          ? 2
          : primaryFarmId === 'vegetable' || primaryFarmId === 'pumpkin'
          ? 1
          : primaryFarmId === 'orchard'
          ? 3
          : 0;
      const ghCandidates = [
        toFarmWorld(0, -farmBox.d * 0.5 - (wantLarge ? 5.2 : 4.7)),
        toFarmWorld(-farmBox.w * 0.5 - (wantLarge ? 5.8 : 5.1), 0),
        toFarmWorld(farmBox.w * 0.5 + (wantLarge ? 5.8 : 5.1), -1.5),
        toFarmWorld(-farmBox.w * 0.35, farmBox.d * 0.5 + (wantLarge ? 5.3 : 4.9)),
        [cottagePos[0] + 8.6, cottagePos[1] - 1.2],
        [cottagePos[0] - 8.6, cottagePos[1] - 1.2],
        [cottagePos[0], cottagePos[1] - 8.0],
        [18, -11],
        [-19, 12],
      ];
      const ghAssetIds = wantLarge ? ['greenhouse_large', 'greenhouse_glass'] : ['greenhouse_glass'];
      for (const ghId of ghAssetIds) {
        for (const pt of ghCandidates) {
          if (
            tryPlaceBuilding(
              {
                id: 'hero_greenhouse',
                assetId: ghId,
                position: pt,
                heading: farmBox.heading,
                scale: 1,
                variant: ghThemeVariant,
              },
              { waterBuf: 0.85, pathBuf: 1.9, edgePad: 3.2 }
            )
          ) {
            heroBuildingPlaced = ghId;
            break;
          }
        }
        if (heroBuildingPlaced) break;
      }
    } else if (hb === 'barn_timber') {
      // Iconic Gambrel Barn anchoring a broad sunlit clearing beside the homestead or farm
      // Prefer side-by-side silhouettes before north-of-cottage slots so the cottage roof never occludes the barn
      const barnCandidates = [
        [cottagePos[0] + 10.0, cottagePos[1] + 0.6],
        [cottagePos[0] - 10.0, cottagePos[1] + 0.6],
        [cottagePos[0] - 2.4, cottagePos[1] - 10.4],
        [cottagePos[0] + 2.4, cottagePos[1] - 10.4],
        toFarmWorld(-farmBox.w * 0.30, -farmBox.d * 0.5 - 5.8),
        toFarmWorld(-farmBox.w * 0.30, farmBox.d * 0.5 + 5.8),
        [18, -12],
        [-20, 12],
        [20, 12],
        [-20, -13],
      ];
      for (const pt of barnCandidates) {
        const lookAt = primaryHub || cottageDoor;
        if (
          tryPlaceBuilding(
            {
              id: 'hero_barn',
              assetId: 'barn_timber',
              roofStyle: style.roofStyle,
              barnStyle: style.barnStyle,
              position: pt,
              heading: headingFacingPoint(pt, lookAt) * 0.35,
              scale: 1,
              variant: BARN_STYLES.indexOf(style.barnStyle),
            },
            { waterBuf: 0.9, pathBuf: 2.0, edgePad: 3.6 }
          )
        ) {
          heroBuildingPlaced = 'barn_timber';
          break;
        }
      }
    }
  }

  // Placement Tidy-Up: Connect the placed Hero Building's front doorway to the nearest dry lane
  // with a clean courtyard gravel spur (when within 8.5m, outside the building footprint, and clear of creek & fences!)
  if (heroBuildingPlaced) {
    const heroObj = objects.find(
      (o) =>
        o.id === 'hero_barn' ||
        o.id === 'hero_greenhouse' ||
        o.id === 'hero_watermill'
    );
    const doorPt = heroObj ? resolveConnection2D(heroObj, 'doorway') : null;
    if (doorPt && !isPointInWater(creek, doorPt, 0.45)) {
      let bestPt = null;
      let bestD = 13.5;
      for (const line of allPathLines) {
        for (const p of line) {
          const d = dist2(doorPt, p);
          if (d < bestD) {
            bestD = d;
            bestPt = p;
          }
        }
      }
      if (bestPt && bestD > 1.5) {
        const farmPolyStrict = obbCorners(farmBox.center, farmBox.heading, farmBox.w, farmBox.d, 0.45);
        const heroStrict = objectFootprint(heroObj, 0.05);
        const midPt = dryCurvedMid(doorPt, bestPt, Math.min(1.6, bestD * 0.16), 0.52);
        let clear = true;
        for (const t of [0.22, 0.45, 0.68, 0.85]) {
          const mid = t < 0.5 ? [lerp(doorPt[0], midPt[0], t * 2), lerp(doorPt[1], midPt[1], t * 2)] : [lerp(midPt[0], bestPt[0], (t - 0.5) * 2), lerp(midPt[1], bestPt[1], (t - 0.5) * 2)];
          if (
            isPointInWater(creek, mid, 0.5) ||
            pointInConvexPoly(mid, farmPolyStrict) ||
            pointInConvexPoly(mid, heroStrict)
          ) {
            clear = false;
            break;
          }
        }
        if (clear) {
          addPath('hero_door_spur', [doorPt, midPt, bestPt], 1.35);
          allPathLines.push(paths[paths.length - 1].samples);
        }
      }
    }
  }

  const tryPlaceLandmark = (spec) => {
    const poly = objectFootprint(spec, 0.45);
    if (!pointInBounds(spec.position, bounds, 2.4)) return false;
    if (!isPolyDry(creek, poly, 0.5)) return false;
    if (protectedPolys.some((p) => convexPolysOverlap(p, poly))) return false;
    if (!isPolyClearOfPaths(poly, 1.55)) return false;
    if (dist2(spec.position, bridgeStart) < 4.2 || dist2(spec.position, bridgeEnd) < 4.2) return false;
    objects.push(spec);
    protectedPolys.push(objectFootprint(spec, 1.35));
    treeProtectedPolys.push(objectFootprint(spec, 3.1));
    landmarks.push(spec.assetId);
    return true;
  };

  // ==================== GUARANTEED WORKING ROADSIDE FARM STAND ====================
  // Every Artazen farm features a charming roadside Farm Stand where farmers deliver
  // harvested crops & golden honey jars to earn coins for the Farm Wallet!
  let farmstand = null;
  {
    const standVariant =
      primaryFarmId === 'flower'
        ? 1
        : primaryFarmId === 'pumpkin' || primaryFarmId === 'vegetable'
        ? 2
        : primaryFarmId === 'dairy' || primaryFarmId === 'mushroom'
        ? 3
        : 0;
    const anchors = [
      primaryHub,
      gateOutside,
      cottageApproach,
      apiaryAccess,
    ].filter(Boolean);
    const ringOffsets = [
      [0, 3.3],
      [-3.7, 2.9],
      [3.7, 2.8],
      [0, -3.5],
      [-4.2, -2.8],
      [4.2, -2.8],
      [-5.2, 1.4],
      [5.2, 1.4],
      [0, 5.1],
      [-5.6, 3.8],
      [5.6, 3.8],
    ];
    outerStand: for (const anchor of anchors) {
      for (const offset of ringOffsets) {
        const pt = [anchor[0] + offset[0], anchor[1] + offset[1]];
        const spec = {
          id: 'landmark_farmstand',
          assetId: 'farmstand_timber',
          crateKind: primaryRecipe.crateVariant || 'apples',
          position: pt,
          heading: headingFacingPoint(pt, anchor),
          scale: 1,
          variant: standVariant,
          withHoney: true,
        };
        if (tryPlaceLandmark(spec)) {
          const frontPoint = resolveConnection2D(spec, 'front') || [pt[0], pt[1] + 1.55];
          farmstand = {
            id: spec.id,
            position: pt,
            frontPoint,
            heading: spec.heading,
            variant: standVariant,
          };
          break outerStand;
        }
      }
    }
    // Gentle wide meadow scan fallback so 100% of seeds ALWAYS place a clean unobstructed Farm Stand
    if (!farmstand) {
      for (let gx = bounds.minX + 6; gx <= bounds.maxX - 6 && !farmstand; gx += 3.2) {
        for (let gy = bounds.minY + 5; gy <= bounds.maxY - 5 && !farmstand; gy += 3.2) {
          const pt = [gx, gy];
          const lookAt = primaryHub || cottageApproach;
          const spec = {
            id: 'landmark_farmstand',
            assetId: 'farmstand_timber',
            crateKind: primaryRecipe.crateVariant || 'apples',
            position: pt,
            heading: headingFacingPoint(pt, lookAt),
            scale: 1,
            variant: standVariant,
            withHoney: true,
          };
          if (tryPlaceLandmark(spec)) {
            const frontPoint = resolveConnection2D(spec, 'front') || [pt[0], pt[1] + 1.55];
            farmstand = {
              id: spec.id,
              position: pt,
              frontPoint,
              heading: spec.heading,
              variant: standVariant,
            };
          }
        }
      }
    }
  }

  // ==================== SIGNATURE LANDMARKS (creekside bench + well/cart per seed) ====================
  const secondaryLandmarks = ['well_stone', 'cart_wooden'];
  if (propRng.chance(0.5)) secondaryLandmarks.reverse();
  const landmarkCandidates = ['dock_creek', ...secondaryLandmarks];

  const maxLandmarks = (farmstand ? 1 : 0) + 2;

  for (const lm of landmarkCandidates) {
    if (landmarks.length >= maxLandmarks) break;
    if (lm === 'well_stone') {
      // Cozy wishing well beside or in front of the cottage yard (never hidden behind the tall cottage roof!)
      for (const offset of [[-6.4, 2.2], [6.4, 2.2], [0, 6.2], [-6.8, -0.6], [6.8, -0.6]]) {
        const pt = [cottagePos[0] + offset[0], cottagePos[1] + offset[1]];
        if (
          tryPlaceLandmark({
            id: 'landmark_well',
            assetId: 'well_stone',
            roofStyle: style.roofStyle,
            position: pt,
            heading: headingFacingPoint(pt, cottageDoor) * 0.2,
            scale: 1,
            variant: ROOF_STYLES.indexOf(style.roofStyle),
          })
        ) {
          break;
        }
      }
    } else if (lm === 'cart_wooden') {
      // Parked harvest cart near the primary farm gate or hub with farm-matched cargo variant!
      const anchor = gateOutside;
      const cartVariant =
        primaryFarmId === 'pumpkin' || primaryFarmId === 'vegetable'
          ? 1
          : primaryFarmId === 'flower'
          ? 2
          : primaryFarmId === 'dairy'
          ? 3
          : primaryFarmId === 'mushroom'
          ? 4
          : 0;
      const cartKinds = ['apples', 'pumpkins', 'flowers', 'hay_milk', 'mushrooms'];
      for (const offset of [[-3.4, 2.2], [3.6, 2.2], [-3.4, -2.4], [3.4, -2.4]]) {
        const pt = [anchor[0] + offset[0], anchor[1] + offset[1]];
        if (
          tryPlaceLandmark({
            id: 'landmark_cart',
            assetId: 'cart_wooden',
            crateKind: cartKinds[cartVariant],
            position: pt,
            heading: propRng.range(-0.45, 0.45),
            scale: 1,
            variant: cartVariant,
          })
        ) {
          break;
        }
      }
    } else if (lm === 'dock_creek') {
      // Quiet creekside cedar bench / lookout facing the water (placed on nearly every farm so farmers can relax!)
      // Sit well back from the bank so the seat + legs never overhang creek or a later pond swell.
      const spots =
        creek.orientation === 'ew'
          ? [-12, -4, 16, -20, 8, -16, 12, 0, 20]
          : creek.pondCenterY != null
          ? [creek.pondCenterY, creek.pondCenterY - 4, creek.pondCenterY + 4, -10, 10, -14, 14, -6, 6]
          : [-10, -3, 12, -14, 7, -7, 15, -16, 16, 3];
      let placedDock = false;
      for (const bankOffset of [2.85, 3.55, 4.25, 5.0]) {
        if (placedDock) break;
        for (const coord of spots) {
          if (placedDock) break;
          const firstSide = propRng.chance(0.5) ? 1 : -1;
          const sides = creek.orientation === 'ew' ? [1, -1] : [firstSide, -firstSide];
          for (const side of sides) {
            let pt;
            let lookAt;
            if (creek.orientation === 'ew') {
              const row = creekAtX(creek, coord);
              pt = [coord, side > 0 ? row.bottomY + bankOffset : row.topY - bankOffset];
              lookAt = [coord, row.y];
            } else {
              const row = creekAtY(creek, coord);
              pt = [side > 0 ? row.rightX + bankOffset : row.leftX - bankOffset, coord];
              lookAt = [row.x, coord];
            }
            const heading = headingFacingPoint(pt, lookAt);
            const spec = {
              id: 'landmark_dock',
              assetId: 'dock_creek',
              position: pt,
              heading,
              scale: 1,
              variant: 0,
            };
            // Extra creek buffer: tryPlaceLandmark uses 0.5; benches need more seat clearance.
            if (!landmarkFootprintDry(spec, creek, null, 1.05)) continue;
            if (tryPlaceLandmark(spec)) {
              placedDock = true;
              break;
            }
          }
        }
      }
    }
  }

  // ==================== NATURAL MEADOW POND (Creek Basin or Standalone Pond!) ====================
  // Ponds form naturally across ~62% of random farms + key showcases so winter ice skating,
  // summer water lilies, and pondside reeds feel like a signature part of the Artazen landscape.
  const pondRng = createRng(`${seed}::pond::${attempt}`);
  const SHOWCASE_POND_SEEDS = new Set(['WILLOW-07', 'DAISY-88', 'CEDAR-14', 'MAPLE-31', 'MOREL-52']);
  let pond = null;

  if (archetype === 'pond-meadow') {
    const pY = creek.pondCenterY ?? 0;
    const row = creekAtY(creek, pY);
    pond = {
      kind: 'creek-basin',
      center: [row.x, pY],
      rx: Math.max(bigSwimLake ? 6.4 : 3.1, row.halfWidth * (bigSwimLake ? 0.94 : 0.8)),
      ry: bigSwimLake ? 7.35 : 5.2,
      angle: 0,
      outline: null,
      swim: bigSwimLake,
    };
  } else if (SHOWCASE_POND_SEEDS.has(seed) || pondRng.chance(0.62)) {
    const rx = pondRng.range(3.55, 4.45);
    const ry = pondRng.range(2.65, 3.45);
    const angle = pondRng.range(-0.32, 0.32);
    const p1 = pondRng.range(0, Math.PI * 2);
    const p2 = pondRng.range(0, Math.PI * 2);
    const maxR = Math.max(rx, ry);
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);

    const makePondGuardOctagon = (cx, cy, pad) => {
      const pts = [];
      for (let k = 0; k < 8; k++) {
        const th = (k / 8) * Math.PI * 2;
        const lx = Math.cos(th) * (rx * 1.12 + pad);
        const ly = Math.sin(th) * (ry * 1.12 + pad);
        pts.push([cx + lx * cosA - ly * sinA, cy + lx * sinA + ly * cosA]);
      }
      return pts;
    };

    const candidates = [];
    for (let x = -25.5; x <= 25.5; x += 2.2) {
      for (let y = -15.0; y <= 15.0; y += 2.0) {
        const pt = [x, y];
        if (!pointInBounds(pt, bounds, maxR + 2.0)) continue;
        if (isPointInWater(creek, pt, maxR + 2.2)) continue;
        if (nearAnyPath(pt, maxR + 1.85)) continue;
        if (dist2(pt, bridgeStart) < maxR + 3.6 || dist2(pt, bridgeEnd) < maxR + 3.6) continue;
        const guard = makePondGuardOctagon(x, y, 1.15);
        if (protectedPolys.some((poly) => convexPolysOverlap(poly, guard))) continue;
        // Prefer scenic open meadow spots comfortably near the cottage/farm without feeling jammed in a corner
        const distCenter = Math.hypot(x * 0.72, y);
        const score = 24 - distCenter + pondRng.range(-2.2, 2.2);
        candidates.push({ pt, score });
      }
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => b.score - a.score);
      const pick = candidates[Math.min(candidates.length - 1, pondRng.int(0, Math.min(3, candidates.length - 1)))];
      const [cx, cy] = pick.pt;
      const outline = [];
      const steps = 22;
      for (let k = 0; k < steps; k++) {
        const th = (k / steps) * Math.PI * 2;
        const wob = 1 + 0.08 * Math.sin(2 * th + p1) + 0.05 * Math.cos(3 * th + p2);
        const lx = Math.cos(th) * rx * wob;
        const ly = Math.sin(th) * ry * wob;
        outline.push([cx + lx * cosA - ly * sinA, cy + lx * sinA + ly * cosA]);
      }
      pond = {
        kind: 'meadow-pond',
        center: [cx, cy],
        rx,
        ry,
        angle,
        outline,
      };
      // Protect pond footprint so trees, wildflowers, livestock, and landmarks never land in the water
      protectedPolys.push(makePondGuardOctagon(cx, cy, 0.85));

      // Tuck 2-3 natural cattail reed clusters & 1-2 mossy stones right along the pond shoreline!
      const shoreAngles = [0.45, 2.35, 4.15, 5.45];
      shoreAngles.forEach((sa, sIdx) => {
        const th = sa + pondRng.range(-0.28, 0.28);
        const wob = 1 + 0.08 * Math.sin(2 * th + p1) + 0.05 * Math.cos(3 * th + p2);
        const isRock = sIdx >= 3;
        const lx = Math.cos(th) * (rx * wob + (isRock ? 0.78 : 0.42));
        const ly = Math.sin(th) * (ry * wob + (isRock ? 0.68 : 0.36));
        const sp = [cx + lx * cosA - ly * sinA, cy + lx * sinA + ly * cosA];
        if (!pointInBounds(sp, bounds, 1.4) || nearAnyPath(sp, 1.5)) return;
        if (sIdx < 3) {
          objects.push({
            id: `pond_reed_${sIdx}`,
            assetId: 'reeds_cluster',
            position: sp,
            heading: 0,
            scale: pondRng.range(0.86, 1.12),
            variant: sIdx % 2,
          });
        } else {
          objects.push({
            id: `pond_rock_${sIdx}`,
            assetId: 'rock_mossy',
            position: sp,
            heading: pondRng.range(0, Math.PI * 2),
            scale: pondRng.range(0.75, 1.05),
            variant: 1,
          });
        }
      });
    }
  }

  const placedTrees = [];
  const tooCloseToTree = (pt, minDist) => placedTrees.some((t) => dist2(pt, t) < minDist);
  // Keep tall tree canopies from visually crowding gates, front doors, crates, or signature landmarks
  const sightlineAnchors = [
    gateObj.position,
    gateOutside,
    cottageDoor,
    ...objects
      .filter((o) =>
        ['well_stone', 'cart_wooden', 'farmstand_timber', 'dock_creek', 'crate_apples', 'barrel_wine'].includes(o.assetId)
      )
      .map((o) => o.position),
  ];
  const crowdsSightline = (pt, minDist = 4.6) =>
    sightlineAnchors.some((a) => dist2(pt, a) < minDist);

  // 1. Weeping willows near the creek banks (away from bridge)
  const willowCoords =
    creek.orientation === 'ew'
      ? [-18, 17]
      : archetype === 'upstream-crossing'
      ? [2.5, 14.5]
      : [-12.5, 14.2];
  willowCoords.forEach((wc, idx) => {
    const side = idx % 2 === 0 ? 1 : -1;
    let pt;
    if (creek.orientation === 'ew') {
      const row = creekAtX(creek, wc);
      pt = [wc, side > 0 ? row.bottomY + propRng.range(2.2, 3.3) : row.topY - propRng.range(2.2, 3.3)];
    } else {
      const row = creekAtY(creek, wc);
      pt = [side > 0 ? row.rightX + propRng.range(2.2, 3.3) : row.leftX - propRng.range(2.2, 3.3), wc];
    }
    if (
      pointInBounds(pt, bounds, 1.5) &&
      !inProtected(pt) &&
      !nearAnyPath(pt, 2.7) &&
      !(pond && isPointInPond(pond, pt, bigSwimLake ? 2.8 : 1.4)) &&
      dist2(pt, bridgeStart) > 4.6 &&
      dist2(pt, bridgeEnd) > 4.6
    ) {
      placedTrees.push(pt);
      objects.push({
        id: `willow_${idx}`,
        assetId: 'tree_willow',
        position: pt,
        heading: 0,
        scale: propRng.range(0.92, 1.12),
        variant: idx % 2,
      });
    }
  });

  // 2. Creek bank river boulders & reed tufts (woven solidly onto the grassy bank shoulder, never hovering over water!)
  const placedMill = objects.find((o) => o.assetId === 'watermill_stone');
  const placedBankRocks = [];
  for (const side of [-1, 1]) {
    const count = creek.orientation === 'ew' ? 12 : 10;
    for (let i = 0; i < count; i++) {
      let pt;
      let reedPt;
      if (creek.orientation === 'ew') {
        const x = -28 + i * 5.2 + propRng.range(-1.1, 1.1);
        const row = creekAtX(creek, x);
        const bankY = side < 0 ? row.topY : row.bottomY;
        // Firmly rooted into the grassy embankment (0.58–1.20m back from water drop-off!)
        pt = [x, bankY + side * propRng.range(0.58, 1.20)];
        reedPt = [x, bankY + side * propRng.range(0.28, 0.92)];
      } else {
        const y = -20 + i * 4.5 + propRng.range(-1.0, 1.0);
        const row = creekAtY(creek, y);
        const bankX = side < 0 ? row.leftX : row.rightX;
        pt = [bankX + side * propRng.range(0.58, 1.20), y];
        reedPt = [bankX + side * propRng.range(0.28, 0.92), y];
      }
      if (dist2(pt, bridgeStart) < 3.9 || dist2(pt, bridgeEnd) < 3.9) continue;
      if (placedMill && dist2(pt, placedMill.position) < 5.0) continue;
      if (nearAnyPath(pt, 2.0) || inProtected(pt)) continue;

      const tooCloseToRock = placedBankRocks.some((r) => dist2(pt, r) < 3.5);
      if (!tooCloseToRock && propRng.chance(0.46)) {
        placedBankRocks.push(pt);
        objects.push({
          id: `rock_${side > 0 ? 'e' : 'w'}_${i}`,
          assetId: 'rock_mossy',
          position: pt,
          heading: propRng.range(0, Math.PI * 2),
          scale: propRng.range(0.72, 1.12),
          variant: i % 3,
        });
      } else {
        objects.push({
          id: `reeds_${side > 0 ? 'e' : 'w'}_${i}`,
          assetId: 'reeds_cluster',
          position: reedPt,
          heading: 0,
          scale: propRng.range(0.85, 1.18),
          variant: i % 2,
        });
      }
    }
  }

  // Optional Cozy Farm Square (Village Courtyard Plaza) on ~60% of farms — NOT all farms!
  // Placed after hero buildings & landmarks so existing barn/mill/stand geometry stays untouched,
  // and protected BEFORE woodland trees/shrubs/rocks so the plaza dance floor stays wide open!
  let farmSquare = null;
  const squareRng = createRng(`${seed}::farm-square`);
  const SHOWCASE_SQUARE_SEEDS = new Set([
    'WILLOW-07',
    'POPPY-08',
    'CLOVER-19',
    'MAPLE-31',
    'LILY-44',
    'HARVEST-95',
  ]);
  // Birch Patch (HAZEL-70): always give the open yard in front of the Farm Stand a town square.
  const FORCE_SQUARE_SEEDS = new Set(['HAZEL-70']);
  const wantsFarmSquare = SHOWCASE_SEEDS[seed]
    ? SHOWCASE_SQUARE_SEEDS.has(seed)
    : FORCE_SQUARE_SEEDS.has(seed) || squareRng.chance(0.58);
  if (wantsFarmSquare && primaryHub) {
    const sqRad = Number((3.05 + squareRng.range(0, 0.35)).toFixed(2));
    const cotCheck = objectFootprint(cottageObj, 0.85);
    const farmCheck = obbCorners(farmBox.center, farmBox.heading, farmBox.w, farmBox.d, 0.95);
    const placedLandmarkChecks = objects
      .filter((o) =>
        [
          'barn_timber',
          'watermill_stone',
          'greenhouse_glass',
          'greenhouse_large',
          'farmstand_timber',
          'farmstand_wood',
          'well_stone',
          'cart_wood',
          'cart_wooden',
        ].includes(o.assetId)
      )
      .map((o) => objectFootprint(o, 0.65));
    const sqClear = (pt, r) => {
      if (!pointInBounds(pt, bounds, r + 1.8)) return false;
      if (isPointInWater(creek, pt, r + 0.95)) return false;
      if (pond && pond.kind === 'meadow-pond' && isPointInPond(pond, pt, r + 0.8)) return false;
      if (dist2(pt, bridgeStart) < r + 1.9 || dist2(pt, bridgeEnd) < r + 1.9) return false;
      const sqPoly = obbCorners(pt, 0, r * 1.82, r * 1.82, 0);
      if (convexPolysOverlap(sqPoly, cotCheck) || convexPolysOverlap(sqPoly, farmCheck)) return false;
      if (placedLandmarkChecks.some((lp) => convexPolysOverlap(sqPoly, lp))) return false;
      return true;
    };
    let sqCenter = null;
    // Prefer the open customer yard in front of the Farm Stand (Birch Patch plaza).
    const standFrontCandidates = [];
    if (farmstand?.frontPoint || farmstand?.position) {
      const fp = farmstand.frontPoint || farmstand.position;
      const sh = farmstand.heading || 0;
      const fx = -Math.sin(sh);
      const fy = Math.cos(sh);
      const sx = Math.cos(sh);
      const sy = Math.sin(sh);
      for (const along of [3.6, 4.2, 3.0, 4.8, 2.6]) {
        for (const side of [0, 1.1, -1.1, 2.0, -2.0]) {
          standFrontCandidates.push([fp[0] + fx * along + sx * side, fp[1] + fy * along + sy * side]);
        }
      }
    }
    const nudgeCandidates = [
      ...(FORCE_SQUARE_SEEDS.has(seed) ? standFrontCandidates : []),
      primaryHub,
      [primaryHub[0] + 0.8, primaryHub[1] + 0.5],
      [primaryHub[0] - 0.8, primaryHub[1] + 0.5],
      [primaryHub[0] + 0.8, primaryHub[1] - 0.5],
      [primaryHub[0] - 0.8, primaryHub[1] - 0.5],
      [primaryHub[0], primaryHub[1] + 1.3],
      [primaryHub[0], primaryHub[1] - 1.3],
      ...(!FORCE_SQUARE_SEEDS.has(seed) ? standFrontCandidates : []),
    ];
    for (const c of nudgeCandidates) {
      if (sqClear(c, sqRad)) {
        sqCenter = [c[0], c[1]];
        break;
      }
    }
    if (!sqCenter) {
      for (const c of nudgeCandidates) {
        if (sqClear(c, 2.55)) {
          sqCenter = [c[0], c[1]];
          break;
        }
      }
    }
    if (sqCenter) {
      const finalR = sqClear(sqCenter, sqRad) ? sqRad : 2.65;
      const spotR = finalR * 0.44;
      const danceSpots = [
        [sqCenter[0] - spotR, sqCenter[1] - spotR * 0.35],
        [sqCenter[0] + spotR, sqCenter[1] + spotR * 0.35],
        [sqCenter[0] + spotR * 0.45, sqCenter[1] - spotR * 0.88],
        [sqCenter[0] - spotR * 0.45, sqCenter[1] + spotR * 0.88],
      ];
      const allLines = paths.map((p) => p.samples);
      const lanternPosts = [];
      const rimR = finalR + 0.32;
      const rimAngles = [-Math.PI * 0.72, Math.PI * 0.28, -Math.PI * 0.28, Math.PI * 0.72, -Math.PI * 0.5, Math.PI * 0.5];
      for (const ang of rimAngles) {
        if (lanternPosts.length >= 2) break;
        const lx = sqCenter[0] + Math.cos(ang) * rimR;
        const ly = sqCenter[1] + Math.sin(ang) * rimR;
        const pt = [lx, ly];
        const nearSpoke = allLines.some((line) => pointToPolylineDist(pt, line) < 1.35);
        if (
          !nearSpoke &&
          !isPointInWater(creek, pt, 1.0) &&
          lanternPosts.every((lp) => dist2(pt, lp.position) >= finalR * 1.35)
        ) {
          lanternPosts.push({ id: `square_lantern_${lanternPosts.length}`, position: pt });
        }
      }
      farmSquare = {
        center: sqCenter,
        radius: finalR,
        danceSpots,
        lanternPosts,
      };
      protectedPolys.push(obbCorners(sqCenter, 0, finalR * 2.1, finalR * 2.1, 0.8));
      treeProtectedPolys.push(obbCorners(sqCenter, 0, finalR * 2.35, finalR * 2.35, 1.2));
    }
  }

  // 3. Sculpted Woodland Groves (pushed cleanly outward with generous breathing room around buildings, fences & lanes!)
  const pineRate = style.groveMotif === 'north-woods' ? 0.38 : 0.28;
  const addWoodlandTreeIfClear = (id, pt, scale, minSpacing = 5.0) => {
    if (!keepInGroveMotif(pt, bounds, style.groveMotif, propRng)) return;
    if (isPointInWater(creek, pt, 3.0)) return;
    if (pond && isPointInPond(pond, pt, bigSwimLake ? 2.6 : 1.6)) return;
    if (inTreeProtected(pt)) return;
    if (nearAnyPath(pt, 4.0)) return;
    if (crowdsSightline(pt, 5.6)) return;
    if (dist2(pt, bridgeStart) < 5.6 || dist2(pt, bridgeEnd) < 5.6) return;
    if (tooCloseToTree(pt, minSpacing)) return;
    placedTrees.push(pt);
    const isPine = propRng.chance(pineRate);
    objects.push({
      id,
      assetId: isPine ? 'tree_pine' : 'tree_oak',
      position: pt,
      heading: 0,
      scale: isPine ? scale * 1.05 : scale,
      variant: Math.floor(propRng() * 3),
    });
  };

  let treeIdx = 0;
  for (let x = -54; x <= 54; x += 5.5) {
    for (const yBand of [-38.5, -32.8, -27.2, -22.2, 22.4, 27.6, 33.2, 39.0]) {
      const pt = [x + propRng.range(-2.0, 2.0), yBand + propRng.range(-1.6, 1.6)];
      addWoodlandTreeIfClear(`wood_ns_${treeIdx++}`, pt, propRng.range(0.92, 1.26), 4.9);
    }
  }
  for (let y = -22; y <= 22; y += 5.5) {
    for (const xBand of [-50.0, -44.2, -38.4, -33.2, 33.2, 38.4, 44.2, 50.0]) {
      const pt = [xBand + propRng.range(-1.9, 1.9), y + propRng.range(-1.9, 1.9)];
      addWoodlandTreeIfClear(`wood_ew_${treeIdx++}`, pt, propRng.range(0.92, 1.24), 4.9);
    }
  }

  // 4. Woven Interior Woodland Groves & Pathside Shade Trees!
  // Weaves oaks & pines organically across the full grounds (including right alongside curving path bends
  // and clustered mini-groves) while preserving open picnic meadows and keeping trunks strictly off paths!
  let interiorTreesPlaced = 0;
  const maxInteriorTrees = 14;
  // Keep interior trees clear of pond fishing banks, riverside benches & all building doorways!
  const benchObjs = objects.filter((o) => o.assetId === 'dock_creek');
  const doorPoints = [
    cottageDoor,
    cottageApproach,
    gateOutside,
    farmstand?.frontPoint,
    ...objects
      .filter((o) => o.id === 'hero_barn' || o.id === 'hero_greenhouse' || o.id === 'hero_watermill')
      .map((o) => resolveConnection2D(o, 'doorway')),
  ].filter(Boolean);
  const nearSpecialSpot = (pt) =>
    benchObjs.some((b) => dist2(pt, b.position) < 4.8) ||
    doorPoints.some((dp) => dist2(pt, dp) < 4.4);
  // 4a. Pathside framing shade trees — placed 2.65..4.1m off curving path samples so paths weave through trees!
  for (let attempt = 0; attempt < 36 && interiorTreesPlaced < 7; attempt++) {
    const line = allPathLines[Math.floor(propRng() * allPathLines.length)];
    if (!line || line.length < 4) continue;
    const sIdx = Math.floor(propRng.range(1, line.length - 2));
    const a = line[sIdx];
    const b = line[Math.min(line.length - 1, sIdx + 1)];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    const side = propRng.chance(0.5) ? 1 : -1;
    const off = propRng.range(3.55, 4.95);
    const pt = [a[0] + (-dy / len) * off * side, a[1] + (dx / len) * off * side];
    if (!pointInBounds(pt, bounds, 2.2)) continue;
    if (isPointInWater(creek, pt, 2.6)) continue;
    if (pond && isPointInPond(pond, pt, bigSwimLake ? 3.2 : 2.4)) continue;
    if (nearSpecialSpot(pt)) continue;
    if (inTreeProtected(pt)) continue;
    if (nearAnyPath(pt, 3.35)) continue;
    if (crowdsSightline(pt, 3.8)) continue;
    if (tooCloseToTree(pt, 4.6)) continue;
    if (dist2(pt, bridgeStart) < 4.8 || dist2(pt, bridgeEnd) < 4.8) continue;
    placedTrees.push(pt);
    const isPine = propRng.chance(pineRate + 0.08);
    objects.push({
      id: `path_grove_tree_${interiorTreesPlaced++}`,
      assetId: isPine ? 'tree_pine' : 'tree_oak',
      position: pt,
      heading: 0,
      scale: propRng.range(0.88, 1.14),
      variant: interiorTreesPlaced % 3,
    });
  }
  // 4b. Interior meadow mini-groves weaving into outer corners & open margins of the parcel!
  for (let attempt = 0; attempt < 48 && interiorTreesPlaced < maxInteriorTrees; attempt++) {
    const pt = [propRng.range(-29.5, 29.5), propRng.range(-18.5, 18.5)];
    if (isPointInWater(creek, pt, 2.8)) continue;
    if (pond && isPointInPond(pond, pt, bigSwimLake ? 3.2 : 2.4)) continue;
    if (nearSpecialSpot(pt)) continue;
    if (inTreeProtected(pt)) continue;
    if (nearAnyPath(pt, 3.35)) continue;
    if (crowdsSightline(pt, 4.2)) continue;
    if (tooCloseToTree(pt, 4.5)) continue;
    if (dist2(pt, bridgeStart) < 5.2 || dist2(pt, bridgeEnd) < 5.2) continue;
    placedTrees.push(pt);
    const isPine = propRng.chance(pineRate + 0.12);
    objects.push({
      id: `meadow_grove_tree_${interiorTreesPlaced++}`,
      assetId: isPine ? 'tree_pine' : 'tree_oak',
      position: pt,
      heading: 0,
      scale: propRng.range(0.90, 1.18),
      variant: interiorTreesPlaced % 3,
    });
  }

  // Sparse accent shrubs near woodland margins & cottage edges
  for (let i = 0; i < 16; i++) {
    const pt = [propRng.range(-30, 30), propRng.range(-19, 19)];
    if (isPointInWater(creek, pt, 1.5)) continue;
    if (pond && isPointInPond(pond, pt, bigSwimLake ? 2.2 : 1.1)) continue;
    if (inProtected(pt)) continue;
    if (nearAnyPath(pt, 2.2)) continue;
    if (tooCloseToTree(pt, 2.6)) continue;
    const edgeDist = Math.min(
      Math.abs(pt[0] - bounds.minX),
      Math.abs(bounds.maxX - pt[0]),
      Math.abs(pt[1] - bounds.minY),
      Math.abs(bounds.maxY - pt[1])
    );
    if (edgeDist > 9 && propRng.chance(0.72)) continue;
    objects.push({
      id: `shrub_${i}`,
      assetId: 'shrub_meadow',
      position: pt,
      heading: 0,
      scale: propRng.range(0.8, 1.18),
      variant: i % 3,
    });
  }

  // Lily Pond swim-lake polish: clear canopy around the basin and park the cedar bench on a sunny shore.
  if (pond?.swim && pond.center) {
    const [pcx, pcy] = pond.center;
    const clearPad = Math.max(pond.rx || 6, pond.ry || 6) + 1.85;
    const canopyIds = new Set(['tree_oak', 'tree_pine', 'tree_willow', 'tree_apple', 'shrub_meadow']);
    for (let oi = objects.length - 1; oi >= 0; oi--) {
      const o = objects[oi];
      if (!canopyIds.has(o.assetId) || !o.position) continue;
      if (isPointInPond(pond, o.position, clearPad * 0.55) || dist2(o.position, [pcx, pcy]) < clearPad) {
        objects.splice(oi, 1);
      }
    }
    // Drop any leftover pier props from older generator versions.
    for (let oi = objects.length - 1; oi >= 0; oi--) {
      if (objects[oi].assetId === 'pier_lake') objects.splice(oi, 1);
    }
    for (let li = landmarks.length - 1; li >= 0; li--) {
      if (landmarks[li].assetId === 'pier_lake') landmarks.splice(li, 1);
    }
    // Prefer a sunny south shore for the lakeside bench — far enough inland that the seat never overhangs.
    const shoreCandidates = [];
    for (let k = 0; k < 16; k++) {
      const th = (k / 16) * Math.PI * 2 + 0.22;
      const ux = Math.cos(th);
      const uy = Math.sin(th);
      let pt = null;
      for (let pad = 1.65; pad <= 4.6; pad += 0.35) {
        const cand = [pcx + ux * ((pond.rx || 6) + pad), pcy + uy * ((pond.ry || 6) + pad * 0.92)];
        if (!pointInBounds(cand, bounds, 2.0)) break;
        const heading = headingFacingPoint(cand, [pcx, pcy]);
        const probe = { assetId: 'dock_creek', position: cand, heading, scale: 1 };
        if (!landmarkFootprintDry(probe, creek, pond, 1.0)) continue;
        pt = cand;
        break;
      }
      if (!pt) continue;
      if (nearAnyPath(pt, 1.45)) continue;
      if (dist2(pt, bridgeStart) < 4.2 || dist2(pt, bridgeEnd) < 4.2) continue;
      const southBias = -pt[1] * 0.6;
      shoreCandidates.push({ pt, lookAt: [pcx, pcy], score: southBias + propRng.range(-0.35, 0.35) });
    }
    shoreCandidates.sort((a, b) => b.score - a.score);
    const pick = shoreCandidates[0] || null;
    if (pick) {
      const benchHeading = headingFacingPoint(pick.pt, pick.lookAt);
      let bench = objects.find((o) => o.assetId === 'dock_creek');
      if (!bench) {
        bench = {
          id: 'landmark_dock',
          assetId: 'dock_creek',
          position: [...pick.pt],
          heading: benchHeading,
          scale: 1,
          variant: 0,
        };
        objects.push(bench);
        landmarks.push('dock_creek');
      } else {
        bench.position = [...pick.pt];
        bench.heading = benchHeading;
      }
      nudgeBenchOntoDryLand(bench, creek, pond, bounds);
    }
  }

  // Final safety: every cedar bench must sit fully on dry ground (creek + pond), never overhanging water.
  for (const bench of objects.filter((o) => o.assetId === 'dock_creek')) {
    if (landmarkFootprintDry(bench, creek, pond, 0.95)) continue;
    if (!nudgeBenchOntoDryLand(bench, creek, pond, bounds)) {
      // Last resort: pull farther inland from pond/creek and re-check.
      nudgeBenchOntoDryLand(bench, creek, pond, bounds, 24);
    }
  }

  // Wildflower clusters around honey apiary + sunny meadow accents
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + propRng.range(-0.25, 0.25);
    const rx = propRng.range(2.6, 4.6);
    const ry = propRng.range(2.0, 3.4);
    const pt = [apiaryCenter[0] + Math.cos(angle) * rx, apiaryCenter[1] + Math.sin(angle) * ry];
    if (!isPointInWater(creek, pt, 0.6) && !(pond && pond.kind === 'meadow-pond' && isPointInPond(pond, pt, 0.55))) {
      objects.push({
        id: `flower_api_${i}`,
        assetId: 'wildflowers',
        position: pt,
        heading: 0,
        scale: propRng.range(0.9, 1.3),
        variant: i % 4,
      });
    }
  }
  for (let i = 0; i < 12; i++) {
    const pt = [propRng.range(-26, 26), propRng.range(-16, 16)];
    if (isPointInWater(creek, pt, 1.1) || nearAnyPath(pt, 1.8)) continue;
    if (pond && pond.kind === 'meadow-pond' && isPointInPond(pond, pt, 0.85)) continue;
    objects.push({
      id: `flower_meadow_${i}`,
      assetId: 'wildflowers',
      position: pt,
      heading: 0,
      scale: propRng.range(0.7, 1.05),
      variant: i % 4,
    });
  }

  // Ambient fireflies (used by Moonlit & Golden Hour renderer)
  const fireflies = [];
  for (let i = 0; i < 18; i++) {
    const anchor = i < 7 ? apiaryCenter : [propRng.range(-24, 24), propRng.range(-15, 15)];
    fireflies.push({
      x: anchor[0] + propRng.range(-5.5, 5.5),
      y: anchor[1] + propRng.range(-4.0, 4.0),
      z: propRng.range(0.7, 2.5),
      phase: propRng.range(0, Math.PI * 2),
      speed: propRng.range(0.7, 1.4),
    });
  }

  // ==================== CURATED LIVING FAUNA & BUG ECOSYSTEM (v1.5.0) ====================
  // Every parcel selects a UNIQUE farm-matched combination of animals & ambient bugs so
  // no two farms feel identical (Dairy cows, woolly sheep, rosy pigs, ducks & ducklings,
  // snowy geese, barnyard hens, cottontail bunnies, dragonflies, ladybugs & glowing spores).
  const faunaRng = rootRng.fork('fauna');

  // 1. Waterfowl Personality: Ducks (+ ducklings), Snowy Geese, OR Quiet Dragonfly Creek
  const cl = creek.centerline;
  const clDenom = Math.max(1, cl.length - 1);
  let visMinIdx = cl.length - 1;
  let visMaxIdx = 0;
  for (let i = 0; i < cl.length; i++) {
    const s = cl[i];
    if (Math.abs(s.x) <= 27 && Math.abs(s.y) <= 17.5) {
      if (i < visMinIdx) visMinIdx = i;
      if (i > visMaxIdx) visMaxIdx = i;
    }
  }
  const tVisMin = visMinIdx / clDenom;
  const tVisMax = visMaxIdx / clDenom;

  const bridgeMid = [lerp(bridgeStart[0], bridgeEnd[0], 0.5), lerp(bridgeStart[1], bridgeEnd[1], 0.5)];
  let bridgeSampleIdx = Math.round((visMinIdx + visMaxIdx) * 0.5);
  let bestBridgeD = Infinity;
  for (let i = visMinIdx; i <= visMaxIdx; i++) {
    const s = cl[i];
    const d = dist2([s.x, s.y], bridgeMid);
    if (d < bestBridgeD) {
      bestBridgeD = d;
      bridgeSampleIdx = i;
    }
  }
  const tBridge = bridgeSampleIdx / clDenom;
  const visSpan = Math.max(0.06, tVisMax - tVisMin);
  const bridgePad = visSpan * 0.16;

  const waterReaches = [];
  if (archetype === 'pond-meadow') {
    const pondCenterT = lerp(tVisMin, tVisMax, 0.46);
    waterReaches.push([
      Math.max(tVisMin + 0.02, pondCenterT - visSpan * 0.16),
      Math.min(tBridge - bridgePad * 0.6, pondCenterT + visSpan * 0.14),
    ]);
    waterReaches.push([
      tVisMin + visSpan * 0.08,
      Math.max(tVisMin + visSpan * 0.24, pondCenterT - visSpan * 0.05),
    ]);
  } else {
    if (tBridge - bridgePad > tVisMin + visSpan * 0.20) {
      waterReaches.push([tVisMin + visSpan * 0.06, tBridge - bridgePad]);
    }
    if (tBridge + bridgePad < tVisMax - visSpan * 0.20) {
      waterReaches.push([tBridge + bridgePad, tVisMax - visSpan * 0.06]);
    }
  }
  if (!waterReaches.length) {
    waterReaches.push([tVisMin + visSpan * 0.08, tVisMin + visSpan * 0.34]);
  }

  let waterfowlKind = faunaRng.chance(0.58) ? 'ducks' : faunaRng.chance(0.72) ? 'geese' : 'quiet';
  if (seed === 'LILY-44' || seed === 'WILLOW-07') waterfowlKind = 'ducks';
  else if (seed === 'DAISY-88' || seed === 'CEDAR-14') waterfowlKind = 'geese';
  else if (seed === 'MOREL-52') waterfowlKind = 'quiet';

  const ducks = [];
  if (waterfowlKind !== 'quiet') {
    const count = archetype === 'pond-meadow' ? 3 : 2;
    // Spread starting phases so one waterfowl is gliding across the visible river on load
    // while companions cruise smoothly in from / out past the off-screen river edges!
    const startPhases = count === 3 ? [0.46, 1.38, 0.16] : [0.44, 1.32];
    for (let i = 0; i < count; i++) {
      const basePhase = startPhases[i % startPhases.length] + faunaRng.range(-0.08, 0.08);
      if (waterfowlKind === 'geese') {
        ducks.push({
          id: `goose_w_${i}`,
          assetId: 'goose_white',
          tMin: 0.015,
          tMax: 0.985,
          fullRiver: true,
          laneOffset: faunaRng.range(-0.28, 0.28),
          speed: faunaRng.range(0.0070, 0.0098),
          phase: ((basePhase % 2) + 2) % 2,
          variant: i % 2,
          ducklings: 0,
        });
      } else {
        ducks.push({
          id: `duck_${i}`,
          assetId: 'duck_mallard',
          tMin: 0.015,
          tMax: 0.985,
          fullRiver: true,
          laneOffset: faunaRng.range(-0.32, 0.32),
          speed: faunaRng.range(0.0082, 0.0116),
          phase: ((basePhase % 2) + 2) % 2,
          // Rich natural plumage variety: 0=Emerald Mallard, 1=Full White, 2=Full Black, 3=Tawny Hen
          variant: (Math.floor(faunaRng.range(0, 4)) + i) % 4,
          ducklings: i === 1 ? 2 : 0,
        });
      }
    }
  }

  // 2. Curated Land Fauna (`livestock`) — unique species mix per farm type & seed!
  const livestock = [];
  const barnObj = objects.find((o) => o.assetId === 'barn_timber');
  const millObj = objects.find((o) => o.assetId === 'watermill_stone');

  const isDryPastureSpot = (pt, extraTreeClear = 2.0) =>
    pointInBounds(pt, bounds, 3.6) &&
    !isPointInWater(creek, pt, 2.0) &&
    !(pond && isPointInPond(pond, pt, 1.7)) &&
    !inProtected(pt) &&
    !nearAnyPath(pt, 2.2) &&
    !tooCloseToTree(pt, extraTreeClear) &&
    (!millObj || dist2(pt, millObj.position) > 4.2) &&
    (!farmstand || dist2(pt, farmstand.position) > 2.6) &&
    dist2(pt, bridgeStart) > 4.2 &&
    dist2(pt, bridgeEnd) > 4.2;

  const findPastureCenter = (preferred = []) => {
    const candidates = [...preferred];
    for (let i = 0; i < 40; i++) {
      candidates.push([faunaRng.range(-23, 23), faunaRng.range(-14, 14)]);
    }
    return candidates.find((c) => isDryPastureSpot(c, 2.4)) || null;
  };

  const spawnMeadowCluster = (assetId, count, minSep, preferred = [], maxVariants = 3) => {
    const center = findPastureCenter(preferred);
    if (!center) return;
    let added = 0;
    for (let i = 0; i < count * 7 && added < count; i++) {
      const ang = (i / Math.max(1, count)) * Math.PI * 2 + faunaRng.range(-0.45, 0.45);
      const rad = i === 0 ? faunaRng.range(0.2, 0.9) : faunaRng.range(1.6, 3.8);
      const pt = [center[0] + Math.cos(ang) * rad, center[1] + Math.sin(ang) * rad];
      if (!isDryPastureSpot(pt, 1.8)) continue;
      if (livestock.some((other) => dist2(other.position, pt) < minSep)) continue;
      livestock.push({
        id: `${assetId}_${livestock.length}`,
        assetId,
        position: pt,
        facing: faunaRng.chance(0.5) ? 1 : -1,
        variant: added % maxVariants,
        phase: faunaRng.range(0, Math.PI * 2),
      });
      added++;
    }
  };

  const barnSpots = barnObj
    ? [
        [barnObj.position[0] + 6.8, barnObj.position[1] + 2.2],
        [barnObj.position[0] - 6.8, barnObj.position[1] + 2.2],
        [barnObj.position[0], barnObj.position[1] + 7.2],
        [barnObj.position[0], barnObj.position[1] - 7.2],
      ]
    : [];

  // Farm-specific signature animals!
  if (primaryFarmId === 'dairy') {
    // 3–4 Dairy Cows grazing peacefully RIGHT INSIDE the fenced clover dairy paddock!
    const cowOffsets = [
      [-farmBox.w * 0.24, farmBox.d * 0.16],
      [farmBox.w * 0.14, farmBox.d * 0.18],
      [-farmBox.w * 0.02, -farmBox.d * 0.08],
      [farmBox.w * 0.26, -farmBox.d * 0.02],
    ];
    cowOffsets.forEach(([u, v], idx) => {
      const pt = toFarmWorld(u + faunaRng.range(-0.45, 0.45), v + faunaRng.range(-0.35, 0.35));
      if (!isPointInWater(creek, pt, 1.0)) {
        livestock.push({
          id: `cow_dairy_${idx}`,
          assetId: 'cow_dairy',
          position: pt,
          facing: idx % 2 === 0 ? 1 : -1,
          variant: idx % 3,
          phase: faunaRng.range(0, Math.PI * 2),
        });
      }
    });
  } else if (primaryFarmId === 'mushroom') {
    // Cottontail bunnies hopping near the mossy grove + optional rosy truffle pigs
    spawnMeadowCluster('rabbit_cottontail', 4, 1.15, [toFarmWorld(0, -farmBox.d * 0.5 - 3.2)], 6);
    if (faunaRng.chance(0.65)) {
      spawnMeadowCluster('pig_meadow', 2, 1.6, barnSpots, 3);
    }
  } else if (primaryFarmId === 'pumpkin') {
    // Rosy meadow pigs rooting near the pumpkin patch & barn!
    spawnMeadowCluster('pig_meadow', 3, 1.65, barnSpots, 3);
    if (faunaRng.chance(0.55)) {
      spawnMeadowCluster('rabbit_cottontail', 2, 1.1, [toFarmWorld(0, farmBox.d * 0.5 + 3.0)], 6);
    }
  } else {
    // Curated per-seed meadow species roll for orchard, vegetable, flower & vineyard!
    const pool = barnObj
      ? ['sheep_meadow', 'goat_meadow', 'cow_dairy', 'pig_meadow']
      : ['sheep_meadow', 'goat_meadow', 'rabbit_cottontail', 'pig_meadow'];
    const chosen =
      seed === 'WILLOW-07'
        ? 'sheep_meadow'
        : seed === 'CLOVER-19'
        ? 'rabbit_cottontail'
        : seed === 'POPPY-08'
        ? 'rabbit_cottontail'
        : seed === 'VERDANT-64'
        ? 'goat_meadow'
        : seed === 'MAPLE-31'
        ? 'pig_meadow'
        : seed === 'CEDAR-14'
        ? 'cow_dairy'
        : seed === 'LILY-44'
        ? 'goat_meadow'
        : faunaRng.pick(pool);
    const count = chosen === 'cow_dairy' ? 2 : chosen === 'pig_meadow' ? 3 : seed === 'LILY-44' ? 4 : 4;
    const minSep = chosen === 'cow_dairy' ? 2.2 : chosen === 'rabbit_cottontail' ? 1.1 : 1.55;
    const variantCount = chosen === 'rabbit_cottontail' ? 6 : chosen === 'goat_meadow' ? 4 : 3;
    // Lily Pond: keep the whole goat flock on the RIGHT / Farm-Square side of the bridge
    // (east landing meadow — the open gray bank from the bridge screenshot).
    if (seed === 'LILY-44' && chosen === 'goat_meadow') {
      const landings = [bridgeStart, bridgeEnd].filter(Boolean);
      const sqc = farmSquare?.center || null;
      // Prefer the landing closer to Farm Square (right bank); fall back to +X landing.
      const goatLanding =
        landings
          .slice()
          .sort((a, b) => {
            if (sqc) return dist2(a, sqc) - dist2(b, sqc);
            return b[0] - a[0];
          })[0] || bridgeEnd || bridgeStart || [0, 10];
      const clearOfSquare = (pt) =>
        !sqc || dist2(pt, sqc) > (farmSquare.radius || 3.2) + 2.6;
      // Push into the open gray meadow: away from pond + slightly up-bank from the landing.
      let ax = 0;
      let ay = 1;
      if (pond?.center) {
        const dx = goatLanding[0] - pond.center[0];
        const dy = goatLanding[1] - pond.center[1];
        const len = Math.hypot(dx, dy) || 1;
        ax = dx / len;
        ay = dy / len;
      }
      const px = -ay;
      const py = ax;
      const bridgeYard = [];
      for (const [along, side] of [
        [2.4, 0.0],
        [3.2, 1.4],
        [3.2, -1.4],
        [4.0, 0.6],
        [4.0, -0.8],
        [2.8, 2.4],
        [2.8, -2.2],
        [4.8, 1.6],
        [4.8, -1.8],
        [3.6, 3.0],
        [5.2, 0.2],
        [1.8, 1.8],
      ]) {
        bridgeYard.push([
          goatLanding[0] + ax * along + px * side,
          goatLanding[1] + ay * along + py * side,
        ]);
      }
      let added = 0;
      for (const pt of bridgeYard) {
        if (added >= count) break;
        if (!pointInBounds(pt, bounds, 2.4)) continue;
        if (isPointInWater(creek, pt, 1.35)) continue;
        if (pond && isPointInPond(pond, pt, 1.35)) continue;
        if (!clearOfSquare(pt)) continue;
        if (dist2(pt, goatLanding) > 6.8) continue;
        if (nearAnyPath(pt, 0.55)) continue;
        if (livestock.some((other) => dist2(other.position, pt) < minSep)) continue;
        livestock.push({
          id: `goat_meadow_${livestock.length}`,
          assetId: 'goat_meadow',
          position: [...pt],
          facing: faunaRng.chance(0.5) ? 1 : -1,
          variant: added % variantCount,
          phase: faunaRng.range(0, Math.PI * 2),
        });
        added++;
      }
      // Fill any missing goats with a tight ring still on this same landing only.
      for (let i = 0; i < 28 && added < count; i++) {
        const ang = (i / 28) * Math.PI * 2;
        const rad = 2.4 + (i % 4) * 0.7;
        const pt = [
          goatLanding[0] + ax * (2.2 + rad * 0.35) + Math.cos(ang) * rad * 0.85,
          goatLanding[1] + ay * (2.2 + rad * 0.35) + Math.sin(ang) * rad * 0.85,
        ];
        if (!pointInBounds(pt, bounds, 2.4)) continue;
        if (isPointInWater(creek, pt, 1.35)) continue;
        if (pond && isPointInPond(pond, pt, 1.35)) continue;
        if (!clearOfSquare(pt)) continue;
        if (nearAnyPath(pt, 0.55)) continue;
        if (livestock.some((other) => dist2(other.position, pt) < minSep)) continue;
        livestock.push({
          id: `goat_meadow_${livestock.length}`,
          assetId: 'goat_meadow',
          position: pt,
          facing: faunaRng.chance(0.5) ? 1 : -1,
          variant: added % variantCount,
          phase: faunaRng.range(0, Math.PI * 2),
        });
        added++;
      }
    } else {
      spawnMeadowCluster(chosen, count, minSep, barnSpots, variantCount);
    }
  }

  // Optional Courtyard Fowl (Barnyard Hens OR Waddling Land Geese — NOT on every farm!)
  const wantsCourtyardFowl =
    seed === 'WILLOW-07' ||
    seed === 'CLOVER-19' ||
    seed === 'HARVEST-95' ||
    (seed !== 'MOREL-52' && faunaRng.chance(0.62));
  if (wantsCourtyardFowl) {
    const fowlAsset =
      waterfowlKind !== 'geese' && faunaRng.chance(0.28) ? 'goose_white' : 'hen_barnyard';
    const fowlTarget = fowlAsset === 'goose_white' ? 2 : 4;
    const yardAnchors = [cottageApproach, cottagePos, gateOutside];
    if (barnObj) yardAnchors.unshift(barnObj.position);
    let added = 0;
    for (const anchor of yardAnchors) {
      if (added >= fowlTarget) break;
      for (let tries = 0; tries < 22 && added < fowlTarget; tries++) {
        const ang = faunaRng.range(0, Math.PI * 2);
        const rad = faunaRng.range(2.4, 4.8);
        const pt = [anchor[0] + Math.cos(ang) * rad, anchor[1] + Math.sin(ang) * rad];
        if (!pointInBounds(pt, bounds, 3.0)) continue;
        if (isPointInWater(creek, pt, 1.4)) continue;
        if (inProtected(pt)) continue;
        if (objects.some((o) => o.assetId !== 'wildflowers' && dist2(o.position, pt) < 2.2)) continue;
        if (livestock.some((a) => dist2(a.position, pt) < 1.15)) continue;
        livestock.push({
          id: `${fowlAsset}_${livestock.length}`,
          assetId: fowlAsset,
          position: pt,
          facing: faunaRng.chance(0.5) ? 1 : -1,
          variant: added % (fowlAsset === 'goose_white' ? 2 : 3),
          phase: faunaRng.range(0, Math.PI * 2),
        });
        added++;
      }
    }
  }

  // 3. Gliding Meadow Swallows (high overhead arcs with delicate ground shadows)
  const birds = [];
  const birdCount = faunaRng.chance(0.8) ? 2 : 1;
  for (let i = 0; i < birdCount; i++) {
    birds.push({
      id: `bird_${i}`,
      cx: faunaRng.range(-10, 10),
      cy: faunaRng.range(-6, 6),
      rx: faunaRng.range(16, 24),
      ry: faunaRng.range(9, 14),
      z: faunaRng.range(9.5, 13.5),
      speed: faunaRng.range(0.16, 0.23) * (i % 2 === 0 ? 1 : -1),
      phase: faunaRng.range(0, Math.PI * 2),
    });
  }

  // 4. Unique Ambient Bugs & Magical Spores (Dragonflies, Ladybugs & Glowing Mushroom Spores!)
  const dragonflies = [];
  if (waterfowlKind === 'quiet' || archetype === 'pond-meadow' || archetype === 'winding-brook' || faunaRng.chance(0.72)) {
    const dfCount = waterfowlKind === 'quiet' || archetype === 'pond-meadow' ? 5 : 3;
    const dfColors = ['#2ec4d6', '#3b8ce6', '#4ad4a2', '#70a8f5'];
    for (let i = 0; i < dfCount; i++) {
      const idx = Math.round(lerp(visMinIdx + 2, visMaxIdx - 2, (i + 0.5) / dfCount));
      const s = cl[Math.max(0, Math.min(cl.length - 1, idx))];
      dragonflies.push({
        x: s.x + faunaRng.range(-1.6, 1.6),
        y: s.y + faunaRng.range(-1.6, 1.6),
        speed: faunaRng.range(0.75, 1.25),
        phase: faunaRng.range(0, Math.PI * 2),
        color: dfColors[i % dfColors.length],
      });
    }
  }

  const ladybugs = [];
  if (
    primaryFarmId === 'vegetable' ||
    primaryFarmId === 'flower' ||
    primaryFarmId === 'pumpkin' ||
    primaryFarmId === 'orchard' ||
    faunaRng.chance(0.45)
  ) {
    const lbCount = 5;
    for (let i = 0; i < lbCount; i++) {
      const pt = toFarmWorld(
        faunaRng.range(-farmBox.w * 0.38, farmBox.w * 0.38),
        faunaRng.range(-farmBox.d * 0.38, farmBox.d * 0.38)
      );
      ladybugs.push({
        x: pt[0],
        y: pt[1],
        speed: faunaRng.range(0.45, 0.85),
        phase: faunaRng.range(0, Math.PI * 2),
      });
    }
  }

  const spores = [];
  if (primaryFarmId === 'mushroom') {
    for (let i = 0; i < 16; i++) {
      const pt = toFarmWorld(
        faunaRng.range(-farmBox.w * 0.42, farmBox.w * 0.42),
        faunaRng.range(-farmBox.d * 0.42, farmBox.d * 0.42)
      );
      spores.push({
        x: pt[0],
        y: pt[1],
        speed: faunaRng.range(0.16, 0.30),
        phase: faunaRng.range(0, 1),
      });
    }
  }

  const fauna = {
    ducks,
    livestock,
    birds,
    bugs: { dragonflies, ladybugs, spores },
  };

  // ==================== LIVING STORYBOOK FARMERS (Path & Bridge Routines!) ====================
  const buildPathGraphRoute = (startPt, endPt) => {
    const nodes = [];
    const polyOf = [];
    const adj = [];
    const addNode = (x, y, z, isBridge, polyId) => {
      const idx = nodes.length;
      nodes.push([x, y, z, isBridge]);
      polyOf.push(polyId);
      adj.push([]);
      return idx;
    };
    const link = (i, j, w) => {
      adj[i].push([j, w]);
      adj[j].push([i, w]);
    };

    // 1. Add all dry path samples (clipped to visible parcel bounds so farmers never wander off-map)
    let polyId = 0;
    for (const p of paths) {
      let prev = -1;
      for (const s of p.samples) {
        if (!pointInBounds(s, bounds, 0.8)) {
          prev = -1;
          continue;
        }
        const cur = addNode(s[0], s[1], 0, 0, polyId);
        if (prev >= 0) link(prev, cur, dist2(nodes[prev], nodes[cur]));
        prev = cur;
      }
      polyId++;
    }

    // 2. Add elevated arched bridge spine connecting landingWest <-> landingEast
    let prevB = -1;
    const bridgePolyId = polyId++;
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const bx = lerp(bridge.landingWest[0], bridge.landingEast[0], t);
      const by = lerp(bridge.landingWest[1], bridge.landingEast[1], t);
      const bz = Math.sin(t * Math.PI) * 0.68;
      const cur = addNode(bx, by, bz, i > 0 && i < 8 ? 1 : 0, bridgePolyId);
      if (prevB >= 0) link(prevB, cur, dist2(nodes[prevB], nodes[cur]));
      prevB = cur;
    }

    // 3. Stitch junctions between different polylines within 2.5m (dry midpoints only)
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        if (polyOf[i] === polyOf[j]) continue;
        const d = dist2(nodes[i], nodes[j]);
        if (d <= 2.55) {
          const mid = [(nodes[i][0] + nodes[j][0]) * 0.5, (nodes[i][1] + nodes[j][1]) * 0.5];
          const bridgeTouch = polyOf[i] === bridgePolyId || polyOf[j] === bridgePolyId;
          if (bridgeTouch || !isPointInWater(creek, mid, 0.25)) {
            link(i, j, d + 0.05);
          }
        }
      }
    }

    const nearestNode = (pt) => {
      let best = -1;
      let bestD = Infinity;
      for (let i = 0; i < nodes.length; i++) {
        const d = dist2(pt, nodes[i]);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      return best;
    };

    const sIdx = nearestNode(startPt);
    const eIdx = nearestNode(endPt);
    if (sIdx < 0 || eIdx < 0) return [[startPt[0], startPt[1], 0, 0]];
    if (sIdx === eIdx) return [nodes[sIdx]];

    // Tiny Dijkstra shortest path along the lane & bridge network
    const n = nodes.length;
    const dist = new Array(n).fill(Infinity);
    const prev = new Array(n).fill(-1);
    const used = new Array(n).fill(false);
    dist[sIdx] = 0;
    for (let step = 0; step < n; step++) {
      let u = -1;
      let best = Infinity;
      for (let i = 0; i < n; i++) {
        if (!used[i] && dist[i] < best) {
          best = dist[i];
          u = i;
        }
      }
      if (u < 0 || u === eIdx) break;
      used[u] = true;
      for (const [v, w] of adj[u]) {
        if (dist[u] + w < dist[v]) {
          dist[v] = dist[u] + w;
          prev[v] = u;
        }
      }
    }
    if (prev[eIdx] < 0) return [nodes[sIdx]];

    const route = [];
    for (let cur = eIdx; cur >= 0; cur = prev[cur]) route.push(nodes[cur]);
    route.reverse();
    return route;
  };

  const farmerRng = rootRng.fork('farmers');
  const farmers = [];
  const primaryTool =
    primaryFarmId === 'dairy'
      ? 'milk_pail'
      : primaryFarmId === 'orchard' || primaryFarmId === 'mushroom' || primaryFarmId === 'pumpkin'
      ? 'harvest_basket'
      : 'watering_can';

  // Compute clean, obstacle-free interior harvest aisle spots INSIDE the stone mini walls!
  const buildInteriorHarvestSpots = () => {
    const id = primaryRecipe.farmId;
    const aisleV =
      id === 'vegetable' || id === 'mushroom' || id === 'pumpkin'
        ? 0
        : id === 'dairy'
        ? farmBox.d * 0.08
        : gateSide === 'north'
        ? -farmBox.d * 0.16
        : farmBox.d * 0.16;
    const spanU = Math.min(2.8, farmBox.w * (id === 'dairy' ? 0.16 : 0.18));
    const spotCenter = toFarmWorld(0, aisleV);
    const spotWest = toFarmWorld(-spanU, aisleV);
    const spotEast = toFarmWorld(spanU, aisleV);
    return [spotCenter, spotWest, spotEast];
  };
  const interiorHarvestSpots = buildInteriorHarvestSpots();
  const gatePortalPt = [gateObj.position[0], gateObj.position[1], 0, 0];
  const insideEntryPt = [gateInside[0], gateInside[1], 0, 0];
  const interiorAnchorPt = [interiorHarvestSpots[0][0], interiorHarvestSpots[0][1], 0, 0];

  // Farmer 1: Homestead Steward strolling from Cottage Doorway -> over the Arched Bridge ->
  // straight through the open stone wall gate to actively tend & harvest INSIDE the stone mini walls!
  // Steps smoothly inside the cottage for a cozy stay (~5–7s) before heading back out along the lane!
  const stewardRoute = buildPathGraphRoute(cottageDoor, gateOutside);
  const cottageThreshold = [
    lerp(cottageDoor[0], cottagePos[0], 0.24),
    lerp(cottageDoor[1], cottagePos[1], 0.24),
    0,
    0,
  ];
  if (stewardRoute.length >= 1 && dist2(stewardRoute[0], cottageThreshold) > 0.35) {
    stewardRoute.unshift(cottageThreshold);
  }
  // Continue through the open stone wall gate into the enclosed farm aisle!
  if (stewardRoute.length >= 1) {
    stewardRoute.push(gatePortalPt, insideEntryPt, interiorAnchorPt);
  }
  const heroObjForHand = objects.find((o) =>
    ['barn_timber', 'greenhouse_glass', 'greenhouse_large', 'watermill_stone'].includes(o.assetId)
  );
  const heroDoorPt = heroObjForHand
    ? resolveConnection2D(heroObjForHand, 'approach') ||
      resolveConnection2D(heroObjForHand, 'doorway') ||
      heroObjForHand.position
    : cottageApproach;

  // Official 12-farmer Artazen roster!
  // Every parcel is GUARANTEED at least 1 farmer, with varied crew sizes of 1–4 unique farmers:
  // ~26% solo steward (1), ~34% cozy pair (2), ~25% lively trio (3), ~15% bustling harvest crew (4).
  const SHOWCASE_FARMER_PLANS = {
    'WILLOW-07': ['farmer_rowan_appleby', 'farmer_bea_honeywell', 'farmer_june_berry'],
    'CLOVER-19': ['farmer_poppy_lane', 'farmer_wren_fields'],
    'POPPY-08': ['farmer_sunny_vale', 'farmer_clover_reed'],
    'VERDANT-64': ['farmer_flora_green'],
    'MAPLE-31': ['farmer_tess_maker', 'farmer_rowan_appleby'],
    'LILY-44': ['farmer_sage_bell', 'farmer_sunny_vale', 'farmer_clover_reed'],
    'CEDAR-14': ['farmer_june_berry'],
    'ROWAN-22': ['farmer_wren_fields', 'farmer_tess_maker'],
    'MOREL-52': ['farmer_flora_green', 'farmer_sage_bell'],
    'DAISY-88': ['farmer_corro_creamer', 'farmer_milo_meadows', 'farmer_bea_honeywell', 'farmer_wren_fields'],
    'HARVEST-95': ['farmer_poppy_lane', 'farmer_milo_meadows', 'farmer_tess_maker'],
  };

  const rosterById = Object.fromEntries(ARTAZEN_FARMER_ROSTER.map((r) => [r.id, r]));
  let chosenFarmerIds = SHOWCASE_FARMER_PLANS[seed] ? [...SHOWCASE_FARMER_PLANS[seed]] : null;

  if (!chosenFarmerIds) {
    const crewRoll = farmerRng();
    const targetCrewCount =
      crewRoll < 0.26 ? 1 : crewRoll < 0.60 ? 2 : crewRoll < 0.85 ? 3 : 4;

    const specialtyPool = ARTAZEN_FARMER_ROSTER.filter(
      (r) => r.farms.includes(primaryFarmId) || r.id === 'farmer_wren_fields'
    );
    const secondaryPool = ARTAZEN_FARMER_ROSTER.filter((r) => !specialtyPool.includes(r));

    const shuffle = (arr) => {
      const copy = [...arr];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(farmerRng() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    };

    const orderedCandidates = [...shuffle(specialtyPool), ...shuffle(secondaryPool)];
    chosenFarmerIds = [];
    for (const cand of orderedCandidates) {
      if (chosenFarmerIds.length >= targetCrewCount) break;
      if (!chosenFarmerIds.includes(cand.id)) {
        chosenFarmerIds.push(cand.id);
      }
    }
    // Occasionally invite Bea Honeywell as slot 2 for the apiary hives if not already picked!
    if (
      targetCrewCount >= 2 &&
      !chosenFarmerIds.includes('farmer_bea_honeywell') &&
      farmerRng.chance(0.32)
    ) {
      chosenFarmerIds[1] = 'farmer_bea_honeywell';
    }
  }

  // Build up to 4 distinct scenic lane routes across the homestead
  const buildApiaryRoute = () => {
    const beeDest =
      archetype === 'edge-creek'
        ? cottageApproach
        : farmerRng.chance(0.55)
        ? gateOutside
        : primaryHub || cottageApproach;
    let route = buildPathGraphRoute(apiaryAccess, beeDest);
    const hiveSpot = [
      lerp(apiaryAccess[0], apiaryCenter[0], 0.32),
      lerp(apiaryAccess[1], apiaryCenter[1], 0.32),
      0,
      0,
    ];
    if (
      !isPointInWater(creek, hiveSpot, 0.35) &&
      route.length >= 1 &&
      dist2(route[0], hiveSpot) > 0.4
    ) {
      route.unshift(hiveSpot);
    }
    if (route.length < 2) {
      route = [hiveSpot, [apiaryAccess[0], apiaryAccess[1], 0, 0]];
    }
    return route;
  };

  const buildHeroRoute = () => {
    const start = !isPointInWater(creek, heroDoorPt, 0.35) ? heroDoorPt : cottageApproach;
    const dest =
      dist2(start, gateOutside) > 8.5
        ? gateOutside
        : dist2(start, cottageApproach) > 8.5
        ? cottageApproach
        : primaryHub || apiaryAccess;
    let route = buildPathGraphRoute(start, dest);
    if (route.length < 2) route = buildPathGraphRoute(cottageApproach, gateOutside);
    return route;
  };

  const buildLandmarkRoute = () => {
    const lmObjs = objects.filter((o) =>
      ['well_stone', 'farmstand_timber', 'dock_creek', 'cart_wooden'].includes(o.assetId)
    );
    const lmAnchor = lmObjs.length
      ? resolveConnection2D(lmObjs[0], 'front') || lmObjs[0].position
      : primaryHub || apiaryAccess;
    const start = !isPointInWater(creek, lmAnchor, 0.35) ? lmAnchor : primaryHub || cottageApproach;
    const destCandidates = [cottageApproach, gateOutside, apiaryAccess, primaryHub].filter(
      (pt) => pt && dist2(pt, start) > 9.0
    );
    const dest = destCandidates.length
      ? farmerRng.pick(destCandidates)
      : dist2(start, gateOutside) > dist2(start, cottageApproach)
      ? gateOutside
      : cottageApproach;
    let route = buildPathGraphRoute(start, dest);
    if (route.length < 2) route = buildPathGraphRoute(apiaryAccess, gateOutside);
    return route;
  };

  // Build Farm Stand delivery routes so farmers actively gather honey & crops and stock the stand!
  const standFrontPt =
    farmstand && farmstand.frontPoint && !isPointInWater(creek, farmstand.frontPoint, 0.45)
      ? farmstand.frontPoint
      : null;

  const appendStandFront = (route) => {
    if (!standFrontPt || !route || route.length === 0) return route;
    const last = route[route.length - 1];
    // Verify the short final step from path edge to stand front stays completely dry!
    const d = dist2(last, standFrontPt);
    if (d <= 0.35) return route;
    const steps = Math.max(2, Math.ceil(d / 0.5));
    for (let k = 1; k <= steps; k++) {
      const f = k / steps;
      const p = [lerp(last[0], standFrontPt[0], f), lerp(last[1], standFrontPt[1], f)];
      if (isPointInWater(creek, p, 0.35)) return route;
    }
    return [...route, [standFrontPt[0], standFrontPt[1], 0, 0]];
  };

  const buildStandDeliveryRoute = (sourcePt) => {
    if (!standFrontPt || !sourcePt) return null;
    const start = !isPointInWater(creek, sourcePt, 0.35) ? sourcePt : cottageApproach;
    let route = buildPathGraphRoute(start, standFrontPt);
    if (route.length >= 1) {
      route = appendStandFront(route);
    }
    return route && route.length >= 2 ? route : null;
  };

  const slotPhaseWindows = [
    [0.16, 0.38],
    [0.44, 0.68],
    [0.04, 0.24],
    [0.72, 0.94],
  ];

  const hasGreenhouse = Boolean(heroBuildingPlaced && heroBuildingPlaced.startsWith('greenhouse'));
  const hasBarn = heroBuildingPlaced === 'barn_timber';
  const hasWatermill = heroBuildingPlaced === 'watermill_stone';

  // Barn Chore & Chicken-Feeding Spots (only when a Timber Barn is on the farm):
  // Farmer gathers hay/feed supplies right at the barn doors (heroDoorPt), then walks
  // smoothly along a guaranteed dry, obstacle-free segment to feed nearby barnyard chickens
  // (or tend nearby barn livestock / stack hay beside the barn) before carrying fresh
  // Pasture Eggs & Hay to the Roadside Farm Stand!
  const isBarnChoreSegClear = (a, b) => {
    const buildingIds = new Set([
      'cottage_stone',
      'barn_timber',
      'greenhouse_glass',
      'greenhouse_large',
      'watermill_stone',
      'farmstand_wood',
    ]);
    const solidBuildings = objects.filter((o) => buildingIds.has(o.assetId));
    const steps = 10;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (!pointInBounds(p, bounds, 2.0)) return false;
      if (isPointInWater(creek, p, 0.52)) return false;
      if (pond && pond.kind === 'meadow-pond' && isPointInPond(pond, p, 0.52)) return false;
      // Stay outside the enclosed stone-wall crop beds
      if (farmAreas.some((fa) => Array.isArray(fa.polygon) && pointInConvexPoly(p, fa.polygon))) return false;
      // Stay outside building interiors (allowing heroDoorPt right beside the barn doorway!)
      for (const bld of solidBuildings) {
        const minR = bld === heroObjForHand ? 2.15 : 2.6;
        if (dist2(p, bld.position) < minR) return false;
      }
    }
    return true;
  };

  let barnChoreSpots = null;
  let barnFeedsChickens = false;
  let barnAnimalKind = 'hay';
  if (hasBarn && heroDoorPt) {
    const hens = livestock
      .filter((a) => a.assetId === 'hen_barnyard')
      .sort((a, b) => dist2(a.position, heroDoorPt) - dist2(b.position, heroDoorPt));
    const barnStock = livestock
      .filter((a) => ['sheep_meadow', 'goat_meadow', 'pig_meadow', 'cow_dairy', 'goose_white'].includes(a.assetId))
      .sort((a, b) => dist2(a.position, heroDoorPt) - dist2(b.position, heroDoorPt));

    let chosenSpot = null;
    const tryAnimalCandidates = (list, isChicken) => {
      for (const animal of list) {
        const d = dist2(heroDoorPt, animal.position);
        if (d > 14.0) continue;
        // Stand ~1.1m on the barn-facing side of the hen/animal so we face them warmly
        const dx = animal.position[0] - heroDoorPt[0];
        const dy = animal.position[1] - heroDoorPt[1];
        const standDist = Math.max(1.2, Math.min(d - 1.05, 7.0));
        const ux = d > 1e-4 ? dx / d : 1;
        const uy = d > 1e-4 ? dy / d : 0;
        const cand = [heroDoorPt[0] + ux * standDist, heroDoorPt[1] + uy * standDist];
        if (dist2(heroDoorPt, cand) >= 1.1 && isBarnChoreSegClear(heroDoorPt, cand)) {
          chosenSpot = cand;
          if (isChicken) {
            barnFeedsChickens = true;
            barnAnimalKind = 'hen_barnyard';
          } else {
            barnAnimalKind = 'livestock';
          }
          return true;
        }
      }
      return false;
    };

    if (!tryAnimalCandidates(hens, true)) {
      tryAnimalCandidates(barnStock, false);
    }

    // Fallback: dry hay-stacking / supply spot ~2.2m beside the barn doors
    if (!chosenSpot) {
      const hayAngles = [0, 0.65, -0.65, 1.35, -1.35, Math.PI, 2.2, -2.2];
      for (const ang of hayAngles) {
        const cand = [heroDoorPt[0] + Math.cos(ang) * 2.2, heroDoorPt[1] + Math.sin(ang) * 2.2];
        if (isBarnChoreSegClear(heroDoorPt, cand)) {
          chosenSpot = cand;
          break;
        }
      }
    }

    barnChoreSpots = chosenSpot ? [heroDoorPt, chosenSpot] : [heroDoorPt];
    // If hens exist anywhere on this Barn farm, the farmer scatters feed & collects Pasture Eggs!
    if (!barnFeedsChickens && hens.length > 0) {
      barnFeedsChickens = true;
      barnAnimalKind = 'hen_barnyard';
    }
  }
  const barnCrateKind = barnFeedsChickens ? 'eggs' : 'hay';

  for (let idx = 0; idx < chosenFarmerIds.length; idx++) {
    const assetId = chosenFarmerIds[idx];
    const spec = rosterById[assetId];
    if (!spec) continue;

    let route;
    let entersHouse = false;
    let worksStand = false;
    let standGoodRole = 'primary';
    let farmerCrateKind = primaryRecipe.crateVariant || 'apples';
    let harvestAt = null;
    let harvestSpots = null;
    let barnChore = false;
    let feedsChickens = false;
    let farmerBarnAnimalKind = null;
    let millChore = false;

    if (idx === 0) {
      route = stewardRoute;
      entersHouse = true;
      harvestAt = 'dest';
      harvestSpots = [interiorHarvestSpots[0], interiorHarvestSpots[1], interiorHarvestSpots[2]];
      if (chosenFarmerIds.length === 1 && standFrontPt) {
        worksStand = true;
        standGoodRole = hasGreenhouse ? 'bonus' : 'primary';
        if (hasGreenhouse) farmerCrateKind = 'flowers';
      }
    } else if (idx === 1) {
      // On 2-farmer Greenhouse farms, dedicate the stand runner to Greenhouse Botanicals -> Stand!
      // On 2- or 3-farmer Barn farms, dedicate idx 1 to Barn Chores + Chicken Feeding -> Stand!
      // On 2- or 3-farmer Watermill farms, dedicate idx 1 to Stone Watermill Milling -> Flour to Stand!
      // (On 4-farmer crews, idx 3 handles Barn/Mill chores so idx 1 still runs Apiary Honey!)
      const greenhouseStandRoute =
        hasGreenhouse && chosenFarmerIds.length === 2 ? buildStandDeliveryRoute(heroDoorPt) : null;
      const barnStandRoute =
        hasBarn && (chosenFarmerIds.length === 2 || chosenFarmerIds.length === 3)
          ? buildStandDeliveryRoute(heroDoorPt)
          : null;
      const millStandRoute =
        hasWatermill && (chosenFarmerIds.length === 2 || chosenFarmerIds.length === 3)
          ? buildStandDeliveryRoute(heroDoorPt)
          : null;
      const honeyStandRoute = buildStandDeliveryRoute(apiaryAccess);
      if (greenhouseStandRoute) {
        route = greenhouseStandRoute;
        worksStand = true;
        standGoodRole = 'bonus';
        farmerCrateKind = 'flowers';
        harvestAt = 'home';
      } else if (barnStandRoute) {
        const barnAnchor =
          dist2(heroDoorPt, barnStandRoute[0]) > 0.25 && isBarnChoreSegClear(heroDoorPt, barnStandRoute[0])
            ? heroDoorPt
            : [barnStandRoute[0][0], barnStandRoute[0][1]];
        route =
          dist2(barnAnchor, barnStandRoute[0]) > 0.25 ? [barnAnchor, ...barnStandRoute] : barnStandRoute;
        worksStand = true;
        standGoodRole = 'bonus';
        farmerCrateKind = barnCrateKind;
        harvestAt = 'home';
        barnChore = true;
        feedsChickens = barnFeedsChickens;
        farmerBarnAnimalKind = barnAnimalKind;
        harvestSpots =
          barnChoreSpots && barnChoreSpots.length >= 2 && isBarnChoreSegClear(barnAnchor, barnChoreSpots[1])
            ? [barnAnchor, barnChoreSpots[1]]
            : [barnAnchor];
      } else if (millStandRoute) {
        const millAnchor =
          dist2(heroDoorPt, millStandRoute[0]) > 0.25 && isBarnChoreSegClear(heroDoorPt, millStandRoute[0])
            ? heroDoorPt
            : [millStandRoute[0][0], millStandRoute[0][1]];
        route =
          dist2(millAnchor, millStandRoute[0]) > 0.25 ? [millAnchor, ...millStandRoute] : millStandRoute;
        worksStand = true;
        standGoodRole = 'bonus';
        farmerCrateKind = 'flour';
        harvestAt = 'home';
        millChore = true;
      } else if (honeyStandRoute) {
        route = honeyStandRoute;
        worksStand = true;
        standGoodRole = 'honey';
        harvestAt = 'home';
      } else {
        route = buildApiaryRoute();
        harvestAt = 'home';
      }
    } else if (idx === 2) {
      // On 3-farmer Greenhouse farms, gather Greenhouse Botanicals -> Roadside Farm Stand!
      // Otherwise harvest INSIDE the stone mini walls -> walk out through the gate -> Roadside Farm Stand!
      const ghRoute = hasGreenhouse ? buildStandDeliveryRoute(heroDoorPt) : null;
      const cropStandBase = buildStandDeliveryRoute(gateOutside);
      const cropStandRoute = cropStandBase
        ? [interiorAnchorPt, insideEntryPt, gatePortalPt, ...cropStandBase]
        : buildStandDeliveryRoute(heroDoorPt);
      if (ghRoute) {
        route = ghRoute;
        worksStand = true;
        standGoodRole = 'bonus';
        farmerCrateKind = 'flowers';
        harvestAt = 'home';
      } else if (cropStandRoute) {
        route = cropStandRoute;
        worksStand = true;
        standGoodRole = 'primary';
        harvestAt = 'home';
        if (cropStandBase) {
          harvestSpots = [interiorHarvestSpots[0], interiorHarvestSpots[2], interiorHarvestSpots[1]];
        }
      } else {
        route = buildHeroRoute();
        harvestAt = 'home';
      }
    } else {
      const bonusStandRoute = buildStandDeliveryRoute(heroDoorPt);
      if (bonusStandRoute) {
        route = bonusStandRoute;
        worksStand = true;
        standGoodRole = 'bonus';
        if (hasGreenhouse) farmerCrateKind = 'flowers';
        else if (hasBarn) {
          const barnAnchor =
            dist2(heroDoorPt, bonusStandRoute[0]) > 0.25 && isBarnChoreSegClear(heroDoorPt, bonusStandRoute[0])
              ? heroDoorPt
              : [bonusStandRoute[0][0], bonusStandRoute[0][1]];
          if (dist2(barnAnchor, bonusStandRoute[0]) > 0.25) {
            route = [barnAnchor, ...bonusStandRoute];
          }
          farmerCrateKind = barnCrateKind;
          barnChore = true;
          feedsChickens = barnFeedsChickens;
          farmerBarnAnimalKind = barnAnimalKind;
          harvestSpots =
            barnChoreSpots && barnChoreSpots.length >= 2 && isBarnChoreSegClear(barnAnchor, barnChoreSpots[1])
              ? [barnAnchor, barnChoreSpots[1]]
              : [barnAnchor];
        } else if (hasWatermill) {
          const millAnchor =
            dist2(heroDoorPt, bonusStandRoute[0]) > 0.25 && isBarnChoreSegClear(heroDoorPt, bonusStandRoute[0])
              ? heroDoorPt
              : [bonusStandRoute[0][0], bonusStandRoute[0][1]];
          if (dist2(millAnchor, bonusStandRoute[0]) > 0.25) {
            route = [millAnchor, ...bonusStandRoute];
          }
          farmerCrateKind = 'flour';
          millChore = true;
        }
        harvestAt = 'home';
      } else {
        route = buildLandmarkRoute();
        harvestAt = 'home';
      }
    }

    if (!route || route.length < 2) route = stewardRoute;
    const [pMin, pMax] = slotPhaseWindows[idx % slotPhaseWindows.length];
    const hasInteriorHarvestHome = harvestAt === 'home' && Array.isArray(harvestSpots) && harvestSpots.length >= 2;
    const hasInteriorHarvestDest = harvestAt === 'dest' && Array.isArray(harvestSpots) && harvestSpots.length >= 2;
    farmers.push({
      id: `${assetId}_${idx}`,
      assetId,
      name: spec.name,
      shortName: spec.shortName,
      specialty: spec.specialty,
      tool: spec.defaultTool,
      crateKind: farmerCrateKind,
      variant: 0,
      entersHouse,
      worksStand,
      standGoodRole,
      harvestAt,
      harvestSpots,
      barnChore,
      feedsChickens,
      barnAnimalKind: farmerBarnAnimalKind,
      millChore,
      walkSpeed: farmerRng.range(0.92, 1.16),
      dwellHome: entersHouse
        ? farmerRng.range(5.2, 7.2)
        : barnChore || millChore
        ? farmerRng.range(13.5, 16.5)
        : hasInteriorHarvestHome
        ? farmerRng.range(15.5, 19.0)
        : farmerRng.range(8.5, 11.5),
      dwellDest: hasInteriorHarvestDest
        ? farmerRng.range(14.5, 17.8)
        : worksStand
        ? farmerRng.range(3.2, 4.6)
        : farmerRng.range(4.2, 5.8),
      phase: farmerRng.range(pMin, pMax),
      facing: idx % 2 === 0 ? 1 : -1,
      home: route[0] || cottageThreshold,
      waypoints: route,
    });
  }

  // ==================== MULTI-STATION VARIED WORK ITINERARIES (ZERO-TELEPORT, ZERO RNG) ====================
  // Farmers rotate naturally across each homestead's real stations (Main Farm inside the blue gate,
  // Apiary Beehives, and Hero Building: Greenhouse / Timber Barn / Stone Watermill) so their paths
  // stay varied, lively, and purposeful while keeping exact 0.000m seams between every leg!
  const makeStandTemplate = (stationKind, pts, extra) => {
    if (!pts || pts.length < 2 || !standFrontPt) return null;
    if (dist2(pts[pts.length - 1], standFrontPt) > 0.45) return null;
    return {
      stationKind,
      waypoints: pts,
      worksStand: true,
      harvestAt: 'home',
      harvestSpots: null,
      barnChore: false,
      feedsChickens: false,
      barnAnimalKind: null,
      millChore: false,
      dwellDest: 3.8,
      ...extra,
    };
  };

  const buildCottageLegRoute = (destPt) => {
    if (!destPt || isPointInWater(creek, destPt, 0.35)) return null;
    const base = buildPathGraphRoute(cottageDoor, destPt);
    if (!base || base.length < 1) return null;
    const r = [...base];
    if (dist2(r[0], cottageThreshold) > 0.35) {
      r.unshift(cottageThreshold);
    } else {
      r[0] = cottageThreshold;
    }
    if (r.length < 2 || dist2(r[0], r[r.length - 1]) < 3.5) return null;
    return r;
  };

  const standPool = [];
  if (standFrontPt) {
    // 1. Main Farm -> Farm Stand (walks straight out through the swinging blue gate!)
    const cropBase = buildStandDeliveryRoute(gateOutside);
    if (cropBase && cropBase.length >= 2) {
      const cropPts = [interiorAnchorPt, insideEntryPt, gatePortalPt, ...cropBase];
      const tpl = makeStandTemplate('main_farm', cropPts, {
        standGoodRole: 'primary',
        crateKind: primaryRecipe.crateVariant || 'apples',
        harvestSpots: [interiorHarvestSpots[0], interiorHarvestSpots[1], interiorHarvestSpots[2]],
        dwellHome: 10.5,
      });
      if (tpl) standPool.push(tpl);
      // 1b. Vineyard Oak Wine Barrels -> press harvested grapes into Estate Wine -> Farm Stand!
      if (hasWineBarrels && wineBarrelWorkPt) {
        const winePts = [wineBarrelWorkPt, ...cropBase];
        const wineTpl = makeStandTemplate('winery', winePts, {
          standGoodRole: 'wine',
          crateKind: 'wine',
          wineChore: true,
          dwellHome: 8.8,
        });
        if (wineTpl) standPool.push(wineTpl);
      }
    }
    // 2. Beehives / Apiary -> Farm Stand
    const beeBase = buildStandDeliveryRoute(apiaryAccess);
    if (beeBase && beeBase.length >= 2) {
      const tpl = makeStandTemplate('apiary', beeBase, {
        standGoodRole: 'honey',
        crateKind: 'honey',
        dwellHome: 7.5,
      });
      if (tpl) standPool.push(tpl);
    }
    // 3. Hero Building (Greenhouse / Timber Barn / Stone Watermill) -> Farm Stand
    if (hasGreenhouse || hasBarn || hasWatermill) {
      const heroBase = buildStandDeliveryRoute(heroDoorPt);
      if (heroBase && heroBase.length >= 2) {
        if (hasBarn) {
          const barnAnchor =
            dist2(heroDoorPt, heroBase[0]) > 0.25 && isBarnChoreSegClear(heroDoorPt, heroBase[0])
              ? heroDoorPt
              : [heroBase[0][0], heroBase[0][1]];
          const barnPts = dist2(barnAnchor, heroBase[0]) > 0.25 ? [barnAnchor, ...heroBase] : heroBase;
          const barnSpots =
            barnChoreSpots && barnChoreSpots.length >= 2 && isBarnChoreSegClear(barnAnchor, barnChoreSpots[1])
              ? [barnAnchor, barnChoreSpots[1]]
              : [barnAnchor];
          const tpl = makeStandTemplate('barn', barnPts, {
            standGoodRole: 'bonus',
            crateKind: barnCrateKind,
            barnChore: true,
            feedsChickens: barnFeedsChickens,
            barnAnimalKind: barnAnimalKind,
            harvestSpots: barnSpots,
            dwellHome: 11.5,
          });
          if (tpl) standPool.push(tpl);
        } else if (hasWatermill) {
          const millAnchor =
            dist2(heroDoorPt, heroBase[0]) > 0.25 && isBarnChoreSegClear(heroDoorPt, heroBase[0])
              ? heroDoorPt
              : [heroBase[0][0], heroBase[0][1]];
          const millPts = dist2(millAnchor, heroBase[0]) > 0.25 ? [millAnchor, ...heroBase] : heroBase;
          const tpl = makeStandTemplate('watermill', millPts, {
            standGoodRole: 'bonus',
            crateKind: 'flour',
            millChore: true,
            dwellHome: 11.5,
          });
          if (tpl) standPool.push(tpl);
        } else if (hasGreenhouse) {
          const tpl = makeStandTemplate('greenhouse', heroBase, {
            standGoodRole: 'bonus',
            crateKind: 'flowers',
            dwellHome: 8.5,
          });
          if (tpl) standPool.push(tpl);
        }
      }
    }
  }

  for (let idx = 0; idx < farmers.length; idx++) {
    const f = farmers[idx];
    if (f.entersHouse && f.waypoints && f.waypoints.length >= 2) {
      // Cottage Steward anchored at cottageThreshold (0.000m seam on every errand!)
      const stewardLegs = [
        {
          stationKind: 'main_farm',
          waypoints: f.waypoints,
          worksStand: false, // Only earns coins when physically depositing at the Farm Stand!
          standGoodRole: 'primary',
          crateKind: primaryRecipe.crateVariant || 'apples',
          harvestAt: 'dest',
          harvestSpots: f.harvestSpots,
          barnChore: false,
          feedsChickens: false,
          barnAnimalKind: null,
          millChore: false,
          dwellHome: f.dwellHome,
          dwellDest: f.dwellDest,
        },
      ];
      // Solo 1-farmer homestead: lead with a physical Farm Stand delivery leg so the solo steward
      // deposits harvest right at the Roadside Farm Stand before rotating to Main Farm & Hero/Bees!
      if (farmers.length === 1 && standFrontPt) {
        const soloStandBase = buildStandDeliveryRoute(cottageDoor);
        if (soloStandBase && soloStandBase.length >= 2) {
          const soloPts = [...soloStandBase];
          if (dist2(soloPts[0], cottageThreshold) > 0.35) soloPts.unshift(cottageThreshold);
          else soloPts[0] = cottageThreshold;
          if (dist2(soloPts[soloPts.length - 1], standFrontPt) <= 0.45) {
            stewardLegs.unshift({
              stationKind: 'farmstand',
              waypoints: soloPts,
              worksStand: true,
              standGoodRole: hasGreenhouse ? 'bonus' : 'primary',
              crateKind: hasGreenhouse ? 'flowers' : primaryRecipe.crateVariant || 'apples',
              harvestAt: null,
              harvestSpots: null,
              barnChore: false,
              feedsChickens: false,
              barnAnimalKind: null,
              millChore: false,
              dwellHome: f.dwellHome,
              dwellDest: 3.8,
            });
          }
        }
      }
      // Hero Building visit (Greenhouse / Barn / Watermill)
      if ((hasGreenhouse || hasBarn || hasWatermill) && dist2(cottageThreshold, heroDoorPt) > 4.5) {
        const heroPts = buildCottageLegRoute(heroDoorPt);
        if (heroPts) {
          stewardLegs.push({
            stationKind: hasGreenhouse ? 'greenhouse' : hasBarn ? 'barn' : 'watermill',
            waypoints: heroPts,
            worksStand: false,
            standGoodRole: 'bonus',
            crateKind: hasGreenhouse ? 'flowers' : hasBarn ? barnCrateKind : 'flour',
            harvestAt: 'dest',
            harvestSpots: null,
            barnChore: false,
            feedsChickens: false,
            barnAnimalKind: null,
            millChore: false,
            dwellHome: f.dwellHome,
            dwellDest: 10.5,
          });
        }
      }
      // Beehives / Apiary visit
      if (stewardLegs.length < 3 && dist2(cottageThreshold, apiaryAccess) > 4.5) {
        const beePts = buildCottageLegRoute(apiaryAccess);
        if (beePts) {
          stewardLegs.push({
            stationKind: 'apiary',
            waypoints: beePts,
            worksStand: false,
            standGoodRole: 'honey',
            crateKind: 'honey',
            harvestAt: 'dest',
            harvestSpots: null,
            barnChore: false,
            feedsChickens: false,
            barnAnimalKind: null,
            millChore: false,
            dwellHome: f.dwellHome,
            dwellDest: 9.5,
          });
        }
      }
      if (stewardLegs.length >= 2) {
        f.itinerary = stewardLegs;
      }
    } else if (
      f.worksStand &&
      standFrontPt &&
      standPool.length >= 2 &&
      f.waypoints &&
      f.waypoints.length >= 2 &&
      dist2(f.waypoints[f.waypoints.length - 1], standFrontPt) <= 0.45
    ) {
      // Stand Runner anchored at standFrontPt (rotates cleanly through Main Farm, Bees & Hero Building!)
      const leg0Kind = f.barnChore
        ? 'barn'
        : f.millChore
        ? 'watermill'
        : f.standGoodRole === 'bonus'
        ? 'greenhouse'
        : f.standGoodRole === 'honey'
        ? 'apiary'
        : 'main_farm';
      const leg0 = {
        stationKind: leg0Kind,
        waypoints: f.waypoints,
        worksStand: true,
        standGoodRole: f.standGoodRole,
        crateKind: f.crateKind,
        harvestAt: f.harvestAt,
        harvestSpots: f.harvestSpots,
        barnChore: f.barnChore,
        feedsChickens: f.feedsChickens,
        barnAnimalKind: f.barnAnimalKind,
        millChore: f.millChore,
        dwellHome: f.dwellHome,
        dwellDest: f.dwellDest,
      };
      const others = standPool.filter((tpl) => tpl.stationKind !== leg0Kind);
      const estPolySec = (pts) => {
        let d = 0;
        for (let k = 0; k < pts.length - 1; k++) d += dist2(pts[k], pts[k + 1]);
        return Math.max(2.0, d / (f.walkSpeed || 1.05));
      };
      const estLegSec = (l) => (l.dwellHome ?? f.dwellHome ?? 11) + (l.dwellDest ?? f.dwellDest ?? 3.8) + 2 * estPolySec(l.waypoints);
      const leg0Sec = estLegSec(leg0);
      // Offset rotation order by crew slot so multi-farmer crews fan out across different stations,
      // and when a farmer's primary station is already a long cross-bridge hike (>75s), pair it
      // with the closest secondary station first so every station rotates briskly!
      const rot = idx % Math.max(1, others.length);
      const orderedOthers =
        leg0Sec > 75
          ? [...others].sort((a, b) => estLegSec(a) - estLegSec(b))
          : [...others.slice(rot), ...others.slice(0, rot)];
      const pickedOthers = [];
      let totalEst = leg0Sec;
      for (const cand of orderedOthers) {
        const cSec = estLegSec(cand);
        if (pickedOthers.length === 0 || totalEst + cSec <= 135) {
          pickedOthers.push(cand);
          totalEst += cSec;
        }
      }
      const runnerLegs = [leg0, ...pickedOthers].map((l) => ({ ...l }));
      if (runnerLegs.length >= 2) {
        for (let k = 0; k < runnerLegs.length; k++) {
          const curLeg = runnerLegs[k];
          const nextLeg = runnerLegs[(k + 1) % runnerLegs.length];
          const ret = [...nextLeg.waypoints].reverse();
          const curEnd = curLeg.waypoints[curLeg.waypoints.length - 1];
          if (dist2(curEnd, ret[0]) > 0.04) {
            ret.unshift(curEnd);
          } else {
            ret[0] = curEnd;
          }
          curLeg.returnWaypoints = ret;
        }
        f.itinerary = runnerLegs;
      }
    }
  }

  // ==================== WANDERING FARM DOGS & CATS (Obstacle-Safe Ground Navigation!) ====================
  // Dogs & cats roam freely across the entire open grounds (and may trot cleanly across the
  // arched bridge to explore both sides), while NEVER crossing rivers off-bridge, walls,
  // fences, gates, buildings, crop beds, hives, trees, shrubs, or rocks!
  const petRng = rootRng.fork('pets');
  const petSolidPolys = [];
  const petSolidCircles = [];

  for (const area of farmAreas) {
    if (area.role === 'primary' && area.outline && area.outline.length >= 3) {
      petSolidPolys.push(area.outline);
    }
  }
  for (const obj of objects) {
    const id = obj.assetId;
    if (id === 'bridge_stone' || id === 'bridge_timber' || id === 'wildflowers') continue;
    if (id === 'tree_oak' || id === 'tree_willow' || id === 'tree_pine') {
      petSolidCircles.push([obj.position[0], obj.position[1], 1.52 * (obj.scale ?? 1)]);
    } else if (id === 'tree_apple') {
      petSolidCircles.push([obj.position[0], obj.position[1], 1.30 * (obj.scale ?? 1)]);
    } else if (id === 'shrub_meadow' || id === 'rock_mossy') {
      petSolidCircles.push([obj.position[0], obj.position[1], 1.12 * (obj.scale ?? 1)]);
    } else if (id === 'reeds_cluster') {
      petSolidCircles.push([obj.position[0], obj.position[1], 0.90 * (obj.scale ?? 1)]);
    } else if (
      id === 'cottage_timber' ||
      id === 'barn_timber' ||
      id === 'watermill_stone' ||
      id === 'greenhouse_glass' ||
      id === 'greenhouse_large'
    ) {
      petSolidPolys.push(objectFootprint(obj, 0.92));
    } else if (
      id === 'wall_stone' ||
      id === 'fence_timber' ||
      id === 'gate_orchard' ||
      id === 'gate_timber'
    ) {
      petSolidPolys.push(objectFootprint(obj, 0.78));
    } else {
      petSolidPolys.push(objectFootprint(obj, 0.72));
    }
  }

  const isGroundClearForPet = (pt, waterBuf = 1.15) => {
    if (!pointInBounds(pt, bounds, 2.1)) return false;
    if (isPointInWater(creek, pt, waterBuf)) return false;
    if (pond && pond.kind === 'meadow-pond' && isPointInPond(pond, pt, waterBuf * 0.78)) return false;
    for (let i = 0; i < petSolidPolys.length; i++) {
      if (pointInConvexPoly(pt, petSolidPolys[i])) return false;
    }
    for (let i = 0; i < petSolidCircles.length; i++) {
      const c = petSolidCircles[i];
      const dx = pt[0] - c[0];
      const dy = pt[1] - c[1];
      if (dx * dx + dy * dy < c[2] * c[2]) return false;
    }
    return true;
  };

  const isSegmentClearForPet = (a, b, waterBuf = 1.15) => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(2, Math.ceil(d / 0.25));
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      if (!isGroundClearForPet([lerp(a[0], b[0], f), lerp(a[1], b[1], f)], waterBuf)) {
        return false;
      }
    }
    return true;
  };

  // Build crisp 1.25m navigation grid + elevated bridge spine
  const gridStep = 1.25;
  const gMinX = bounds.minX + 2.4;
  const gMaxX = bounds.maxX - 2.4;
  const gMinY = bounds.minY + 2.4;
  const gMaxY = bounds.maxY - 2.4;
  const cols = Math.floor((gMaxX - gMinX) / gridStep) + 1;
  const rows = Math.floor((gMaxY - gMinY) / gridStep) + 1;
  const cellNode = new Int32Array(cols * rows).fill(-1);
  const navNodes = [];
  const navAdj = [];
  const addNavNode = (x, y, z, isBridge) => {
    const idx = navNodes.length;
    navNodes.push([x, y, z, isBridge]);
    navAdj.push([]);
    return idx;
  };
  const linkNav = (i, j, w) => {
    navAdj[i].push([j, w]);
    navAdj[j].push([i, w]);
  };

  for (let r = 0; r < rows; r++) {
    const y = gMinY + r * gridStep;
    for (let c = 0; c < cols; c++) {
      const x = gMinX + c * gridStep;
      if (isGroundClearForPet([x, y])) {
        cellNode[r * cols + c] = addNavNode(x, y, 0, 0);
      }
    }
  }
  const dryNodeCount = navNodes.length;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u = cellNode[r * cols + c];
      if (u < 0) continue;
      // Right neighbor
      if (c + 1 < cols) {
        const v = cellNode[r * cols + (c + 1)];
        if (v >= 0 && isSegmentClearForPet(navNodes[u], navNodes[v])) {
          linkNav(u, v, gridStep);
        }
      }
      // Down neighbor
      if (r + 1 < rows) {
        const v = cellNode[(r + 1) * cols + c];
        if (v >= 0 && isSegmentClearForPet(navNodes[u], navNodes[v])) {
          linkNav(u, v, gridStep);
        }
      }
      // Diagonals (only when BOTH orthogonal neighbors are clear — zero corner-cutting!)
      if (r + 1 < rows && c + 1 < cols) {
        const v = cellNode[(r + 1) * cols + (c + 1)];
        if (
          v >= 0 &&
          cellNode[r * cols + (c + 1)] >= 0 &&
          cellNode[(r + 1) * cols + c] >= 0 &&
          isSegmentClearForPet(navNodes[u], navNodes[v])
        ) {
          linkNav(u, v, gridStep * Math.SQRT2);
        }
      }
      if (r + 1 < rows && c - 1 >= 0) {
        const v = cellNode[(r + 1) * cols + (c - 1)];
        if (
          v >= 0 &&
          cellNode[r * cols + (c - 1)] >= 0 &&
          cellNode[(r + 1) * cols + c] >= 0 &&
          isSegmentClearForPet(navNodes[u], navNodes[v])
        ) {
          linkNav(u, v, gridStep * Math.SQRT2);
        }
      }
    }
  }

  // Link the elevated arched bridge spine onto nearest clear dry grid nodes on BOTH banks!
  const bridgeNodeIds = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const bx = lerp(bridge.landingWest[0], bridge.landingEast[0], t);
    const by = lerp(bridge.landingWest[1], bridge.landingEast[1], t);
    const bz = Math.sin(t * Math.PI) * 0.68;
    const id = addNavNode(bx, by, bz, i > 0 && i < 8 ? 1 : 0);
    bridgeNodeIds.push(id);
    if (i > 0) linkNav(bridgeNodeIds[i - 1], id, dist2(navNodes[bridgeNodeIds[i - 1]], navNodes[id]));
  }
  const connectBridgeEnd = (bNodeId) => {
    const bPt = navNodes[bNodeId];
    const candidates = [];
    for (let i = 0; i < dryNodeCount; i++) {
      const d = dist2(bPt, navNodes[i]);
      if (d <= 3.6 && isSegmentClearForPet(bPt, navNodes[i], 0.15)) {
        candidates.push([i, d]);
      }
    }
    candidates.sort((a, b) => a[1] - b[1]);
    for (let k = 0; k < Math.min(3, candidates.length); k++) {
      linkNav(bNodeId, candidates[k][0], candidates[k][1] + 0.1);
    }
  };
  connectBridgeEnd(bridgeNodeIds[0]);
  connectBridgeEnd(bridgeNodeIds[bridgeNodeIds.length - 1]);

  // Min-heap Dijkstra on the obstacle-free pet navigation graph
  const findPetPath = (startIdx, endIdx) => {
    if (startIdx === endIdx) return [startIdx];
    const n = navNodes.length;
    const dist = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const heapNode = [startIdx];
    const heapDist = [0];
    dist[startIdx] = 0;

    const push = (node, d) => {
      let i = heapNode.length;
      heapNode.push(node);
      heapDist.push(d);
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapDist[p] <= d) break;
        heapNode[i] = heapNode[p];
        heapDist[i] = heapDist[p];
        i = p;
      }
      heapNode[i] = node;
      heapDist[i] = d;
    };
    const pop = () => {
      const top = heapNode[0];
      const topD = heapDist[0];
      const lastN = heapNode.pop();
      const lastD = heapDist.pop();
      if (heapNode.length > 0) {
        let i = 0;
        const len = heapNode.length;
        while (true) {
          const l = (i << 1) + 1;
          const r = l + 1;
          let s = i;
          if (l < len && heapDist[l] < lastD) s = l;
          if (r < len && heapDist[r] < (s === i ? lastD : heapDist[s])) s = r;
          if (s === i) break;
          heapNode[i] = heapNode[s];
          heapDist[i] = heapDist[s];
          i = s;
        }
        heapNode[i] = lastN;
        heapDist[i] = lastD;
      }
      return [top, topD];
    };

    while (heapNode.length > 0) {
      const [u, du] = pop();
      if (du > dist[u] + 1e-6) continue;
      if (u === endIdx) break;
      const edges = navAdj[u];
      for (let k = 0; k < edges.length; k++) {
        const [v, w] = edges[k];
        const nd = du + w;
        if (nd < dist[v]) {
          dist[v] = nd;
          prev[v] = u;
          push(v, nd);
        }
      }
    }
    if (prev[endIdx] < 0) return null;
    const chain = [];
    for (let cur = endIdx; cur >= 0; cur = prev[cur]) chain.push(cur);
    chain.reverse();
    return chain;
  };

  // Smooth non-bridge sub-chains via obstacle-verified line-of-sight string-pulling
  const smoothPetChain = (nodeIndices) => {
    if (nodeIndices.length <= 2) return nodeIndices.map((idx) => [...navNodes[idx]]);
    const out = [[...navNodes[nodeIndices[0]]]];
    let i = 0;
    while (i < nodeIndices.length - 1) {
      const a = navNodes[nodeIndices[i]];
      if (a[3] === 1 || navNodes[nodeIndices[i + 1]][3] === 1) {
        out.push([...navNodes[nodeIndices[i + 1]]]);
        i++;
        continue;
      }
      let best = i + 1;
      const limit = Math.min(nodeIndices.length - 1, i + 10);
      for (let j = limit; j > i + 1; j--) {
        // Never skip across bridge nodes!
        let hasBridgeBetween = false;
        for (let k = i + 1; k <= j; k++) {
          if (navNodes[nodeIndices[k]][3] === 1 || navNodes[nodeIndices[k]][2] > 0.05) {
            hasBridgeBetween = true;
            break;
          }
        }
        if (hasBridgeBetween) continue;
        if (isSegmentClearForPet(a, navNodes[nodeIndices[j]])) {
          best = j;
          break;
        }
      }
      out.push([...navNodes[nodeIndices[best]]]);
      i = best;
    }
    return out;
  };

  const nearestDryNode = (pt) => {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < dryNodeCount; i++) {
      const d = dist2(pt, navNodes[i]);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  };

  const buildPetLoop = (seedAnchorPt, targetCount, preferCrossRiver) => {
    const startIdx = nearestDryNode(seedAnchorPt);
    if (startIdx < 0) return null;

    // Collect reachable dry nodes via BFS so every chosen stop is guaranteed reachable!
    const visited = new Uint8Array(navNodes.length);
    const queue = [startIdx];
    visited[startIdx] = 1;
    const reachableDry = [];
    for (let q = 0; q < queue.length; q++) {
      const u = queue[q];
      if (u < dryNodeCount) reachableDry.push(u);
      for (const [v] of navAdj[u]) {
        if (!visited[v]) {
          visited[v] = 1;
          queue.push(v);
        }
      }
    }
    if (reachableDry.length < 6) return null;

    const sideOfRiver = (pt) => {
      if (creek.orientation === 'ew') return pt[1] < creekAtX(creek, pt[0]).y ? -1 : 1;
      return pt[0] < creekAtY(creek, pt[1]).x ? -1 : 1;
    };
    const startSide = sideOfRiver(navNodes[startIdx]);
    const otherSideNodes = reachableDry.filter((id) => sideOfRiver(navNodes[id]) !== startSide);

    const targets = [startIdx];
    for (let s = 1; s < targetCount; s++) {
      const wantOtherSide = preferCrossRiver && s === Math.floor(targetCount / 2) && otherSideNodes.length >= 4;
      const pool = wantOtherSide ? otherSideNodes : reachableDry;
      let chosen = -1;
      let bestScore = -Infinity;
      for (let tries = 0; tries < 28; tries++) {
        const cand = pool[petRng.int(0, pool.length - 1)];
        const pt = navNodes[cand];
        let minD = Infinity;
        for (const tId of targets) {
          minD = Math.min(minD, dist2(pt, navNodes[tId]));
        }
        const dFromPrev = dist2(pt, navNodes[targets[targets.length - 1]]);
        if (minD < 5.5 || dFromPrev > 36) continue;
        const score = minD + petRng.range(0, 4);
        if (score > bestScore) {
          bestScore = score;
          chosen = cand;
        }
      }
      if (chosen >= 0) targets.push(chosen);
    }
    if (targets.length < 3) return null;

    // Stitch closed loop: T0 -> T1 -> ... -> Tk -> T0
    const fullWaypoints = [];
    const stops = [];
    for (let s = 0; s < targets.length; s++) {
      const fromId = targets[s];
      const toId = targets[(s + 1) % targets.length];
      const raw = findPetPath(fromId, toId);
      if (!raw || raw.length < 2) return null;
      const smoothed = smoothPetChain(raw);
      if (s === 0) {
        stops.push({ index: 0 });
        for (const pt of smoothed) fullWaypoints.push(pt);
      } else {
        stops.push({ index: fullWaypoints.length - 1 });
        for (let k = 1; k < smoothed.length; k++) fullWaypoints.push(smoothed[k]);
      }
    }
    // Remove duplicate closing point matching index 0 so closed-loop evaluation wraps seamlessly
    if (fullWaypoints.length > 2 && dist2(fullWaypoints[0], fullWaypoints[fullWaypoints.length - 1]) < 0.1) {
      fullWaypoints.pop();
    }
    return { waypoints: fullWaypoints, stops };
  };

  // Collector pet rarity distribution:
  // ~74% of homesteads have 1 loyal Farm Dog or Barn Cat;
  // ~20% are Rare Double-Pet homesteads (2 pets);
  // ~6% are Ultra-Rare Triple-Pet homesteads (3 pets)!
  const SHOWCASE_PET_PLANS = {
    'WILLOW-07': ['dog_farm'],
    'CLOVER-19': ['cat_farm'],
    'POPPY-08': ['cat_farm'],
    'VERDANT-64': ['dog_farm'],
    'MAPLE-31': ['cat_farm'],
    'LILY-44': ['dog_farm', 'cat_farm'],
    'CEDAR-14': ['dog_farm'],
    'ROWAN-22': ['dog_farm'],
    'MOREL-52': ['cat_farm'],
    'DAISY-88': ['dog_farm', 'cat_farm', 'dog_farm'],
    'HARVEST-95': ['dog_farm', 'cat_farm'],
  };

  let petKinds;
  if (SHOWCASE_PET_PLANS[seed]) {
    petKinds = SHOWCASE_PET_PLANS[seed];
  } else {
    const r = petRng();
    if (r < 0.74) {
      petKinds = [petRng.chance(0.5) ? 'dog_farm' : 'cat_farm'];
    } else if (r < 0.94) {
      petKinds = petRng.chance(0.75)
        ? ['dog_farm', 'cat_farm']
        : petRng.chance(0.5)
        ? ['dog_farm', 'dog_farm']
        : ['cat_farm', 'cat_farm'];
    } else {
      petKinds = petRng.chance(0.5)
        ? ['dog_farm', 'cat_farm', 'dog_farm']
        : ['cat_farm', 'dog_farm', 'cat_farm'];
    }
  }

  const pets = [];
  const dogStartAnchors = [cottageApproach, primaryHub || gateOutside, apiaryAccess];
  const catStartAnchors = [heroDoorPt || cottageApproach, apiaryAccess, gateOutside];
  let dogIdx = 0;
  let catIdx = 0;
  const baseDogVariant = petRng.int(0, 2);
  const baseCatVariant = petRng.int(0, 2);

  for (let i = 0; i < petKinds.length; i++) {
    const kind = petKinds[i];
    const isDog = kind === 'dog_farm';
    const anchor = isDog
      ? dogStartAnchors[dogIdx % dogStartAnchors.length]
      : catStartAnchors[catIdx % catStartAnchors.length];
    const loop = buildPetLoop(anchor, 5, i === 0 || (petKinds.length >= 2 && i === 1));
    if (!loop) continue;
    const stops = loop.stops.map((st, idx) => ({
      index: st.index,
      dwell: isDog ? petRng.range(2.2, 4.2) : petRng.range(3.2, 5.8),
      pose: isDog ? (idx % 2 === 0 ? 'sniffing' : 'sitting') : idx % 2 === 0 ? 'sitting' : 'napping',
    }));
    pets.push({
      id: isDog ? `dog_farm_${dogIdx}` : `cat_farm_${catIdx}`,
      assetId: kind,
      variant: isDog ? (baseDogVariant + dogIdx) % 3 : (baseCatVariant + catIdx) % 3,
      speed: isDog ? petRng.range(1.52, 1.88) : petRng.range(0.95, 1.24),
      phase: petRng.range(0, 1),
      facing: isDog ? 1 : -1,
      home: loop.waypoints[0],
      waypoints: loop.waypoints,
      stops,
    });
    if (isDog) dogIdx++;
    else catIdx++;
  }

  fauna.pets = pets;

  const parcel = {
    seed,
    title: pickTitle(seed, createRng(`${seed}::title`), primaryFarmId),
    generatorVersion: GENERATOR_VERSION,
    archetype,
    primaryFarmId,
    mirrored: false,
    style: {
      roofStyle: style.roofStyle,
      bridgeType: bridgeAssetId,
      heroBuilding: heroBuildingPlaced,
      barnStyle: style.barnStyle,
      pathStyle: style.pathStyle,
      enclosureStyle: style.enclosureStyle,
      hasWineBarrels,
      groveMotif: style.groveMotif,
      farmAngleDeg: Math.round((farmBox.heading * 180) / Math.PI),
    },
    hasWineBarrels,
    wineBarrelPos,
    wineBarrelWorkPt,
    landmarks,
    attempt,
    bounds,
    creek,
    pond,
    farmSquare,
    farmstand,
    bridge,
    paths,
    farmAreas,
    objects,
    fireflies,
    fauna,
    farmers,
  };

  if (style.mirrored && creek.orientation !== 'ew') {
    mirrorParcelAcrossX(parcel);
  }

  return parcel;
}

/**
 * Deterministically generates a validated farm parcel from any seed string.
 * Camera and lighting settings remain strictly outside parcel data.
 */
export function generateParcel(rawSeed) {
  const seed = normalizeSeed(rawSeed);
  const archetype = pickArchetype(seed, createRng(`${seed}::archetype`));
  const primaryFarmId = pickPrimaryFarm(seed, createRng(`${seed}::farmType`));
  const style = pickStyle(seed, archetype, primaryFarmId, createRng(`${seed}::style`));

  let lastParcel = null;
  let lastValidation = null;
  for (let attempt = 0; attempt < 8; attempt++) {
    const parcel = buildArchetypeAttempt(seed, archetype, primaryFarmId, style, attempt);
    const validation = validateParcel(parcel);
    if (validation.ok) {
      parcel.validation = validation;
      return parcel;
    }
    lastParcel = parcel;
    lastValidation = validation;
  }

  lastParcel.validation = lastValidation;
  return lastParcel;
}
