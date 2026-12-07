import { createIllustratedViewport } from '../core/camera.js';
import { localToWorld, localToWorld2D, obbCorners } from '../core/geometry.js';
import { ASSETS, ARTAZEN_FARMER_ROSTER, getAsset } from '../catalog/assets.js?v=34';
import { getSeasonalPalette } from '../render/palette.js?v=21';
import { renderStardewSpecimenBuffer } from '../render/pixelArt.js?v=20';
import {
  buildBarnMesh,
  buildBridgeMesh,
  buildCartMesh,
  buildCottageMesh,
  buildCrateMesh,
  buildWineBarrelMesh,
  buildDockMesh,
  buildFarmstandMesh,
  buildGateMesh,
  buildGreenhouseMesh,
  buildHayBaleMesh,
  buildHiveMesh,
  buildMushroomBedMesh,
  buildRaisedBedMesh,
  buildTimberBridgeMesh,
  buildTimberFenceMesh,
  buildTimberGateMesh,
  buildTrellisVineMesh,
  buildWallMesh,
  buildWatermillMesh,
  buildWaterTroughMesh,
  buildWellMesh,
  drawProjectedMesh,
  finalizeMesh,
} from '../render/projection3d.js?v=45';
import { drawBedCrops } from '../render/crops.js?v=25';
import {
  drawCat,
  drawCow,
  drawDog,
  drawDuck,
  drawGoat,
  drawGoose,
  drawHen,
  drawPig,
  drawRabbit,
  drawSheep,
} from '../render/fauna.js?v=52';
import { drawFarmer } from '../render/farmers.js?v=86';
import { drawFloraPaintedTrial } from '../render/floraPaintedTrial.js?v=1';
import { drawFloraPainterlyCode } from '../render/floraPainterlyCode.js?v=9';
import { drawFloraSpriteStack } from '../render/floraSpriteStack.js?v=3';
import { drawFloraLowPoly3D } from '../render/floraLowPoly3D.js?v=9';
import {
  drawLowPolyBedCrops,
  drawLowPolyTree,
  drawLowPolyNature,
  drawLowPolyCreature,
  drawLowPolyFarmer,
} from '../render/lowPolyWorld.js?v=48';
import {
  drawAppleTree,
  drawMossyRock,
  drawOakTree,
  drawPineTree,
  drawReeds,
  drawShrub,
  drawWildflowers,
  drawWillowTree,
} from '../render/sprites.js?v=25';

/**
 * Curated Asset Workbench catalog — lets artists and collectors inspect every
 * pure-code asset up close under the locked 40°/30° orthographic camera,
 * rotate its heading, toggle variants, and preview Day / Golden / Moonlit.
 */
export const WORKBENCH_GROUPS = [
  {
    group: 'Structures & Bridges',
    items: [
      { id: 'cottage_timber', name: 'Timber Cottage', rotatable: true, defaultZoom: 1.0, variants: ['Slate Roof', 'Terracotta', 'Moss Shingle'] },
      { id: 'watermill_stone', name: 'Creekside Watermill', rotatable: true, defaultZoom: 1.0, variants: ['Slate Roof', 'Terracotta', 'Moss Shingle'] },
      { id: 'greenhouse_glass', name: 'Small Greenhouse', rotatable: true, defaultZoom: 1.08, variants: ['Herbs & Seedlings', 'Tomato Vines', 'Orchid Blooms', 'Citrus Saplings'] },
      { id: 'greenhouse_large', name: 'Large Conservatory', rotatable: true, defaultZoom: 0.94, variants: ['Herbs & Seedlings', 'Tomato Vines', 'Orchid Blooms', 'Citrus Saplings'] },
      { id: 'barn_timber', name: 'Gambrel Barn', rotatable: true, defaultZoom: 0.94, variants: ['Barn Red', 'Warm Cedar', 'Sage Timber'] },
      { id: 'bridge_stone', name: 'Arched Stone Bridge', rotatable: true, defaultZoom: 0.9, variants: ['7.5m Span'] },
      { id: 'bridge_timber', name: 'Cedar Footbridge', rotatable: true, defaultZoom: 0.9, variants: ['7.5m Span'] },
      { id: 'hive_cedar', name: 'Cedar Beehive', rotatable: true, defaultZoom: 1.7, variants: ['Standard'] },
      { id: 'gate_orchard', name: 'Orchard Stone Gate', rotatable: true, defaultZoom: 1.4, variants: ['Dressed Stone · Blue', 'Cobblestone · Blue'] },
      { id: 'gate_timber', name: 'Cedar Farm Gate', rotatable: true, defaultZoom: 1.4, variants: ['Wooden Fence · Blue'] },
      { id: 'wall_stone', name: 'Stone / Cobble Wall', rotatable: true, defaultZoom: 1.5, variants: ['Dressed Stone', 'Cobblestone'] },
      { id: 'fence_timber', name: 'Split-Rail Fence', rotatable: true, defaultZoom: 1.5, variants: ['Cedar'] },
    ],
  },
  {
    group: 'Signature Landmarks',
    items: [
      { id: 'well_stone', name: 'Stone Wishing Well', rotatable: true, defaultZoom: 1.45, variants: ['Slate', 'Terracotta', 'Moss'] },
      { id: 'farmstand_timber', name: 'Roadside Farmstand', rotatable: true, defaultZoom: 1.35, variants: ['Orchard (Red)', 'Honey & Flowers', 'Pumpkins & Berries', 'Dairy & Mushrooms'] },
      { id: 'cart_wooden', name: 'Wooden Harvest Cart', rotatable: true, defaultZoom: 1.55, variants: ['Apple Harvest', 'Pumpkins & Squash', 'Cut Flowers', 'Hay & Milk Churns', 'Mushrooms & Berries'] },
      { id: 'dock_creek', name: 'Creekside Bench', rotatable: true, defaultZoom: 1.5, variants: ['Cedar'] },
    ],
  },
  {
    group: 'Crops & Harvest',
    items: [
      { id: 'bed_vegetable', name: 'Vegetable Bed', rotatable: true, defaultZoom: 1.25, variants: ['Cabbages', 'Carrots', 'Pumpkins', 'Tomatoes'] },
      { id: 'bed_flowers', name: 'Flower Bed', rotatable: true, defaultZoom: 1.25, variants: ['Sunflowers', 'Lavender', 'Poppies', 'Daisies & Bluebells'] },
      { id: 'trellis_vine', name: 'Vineyard Trellis', rotatable: true, defaultZoom: 1.25, variants: ['Deep Concord', 'Autumn Pinot', 'Heirloom'] },
      { id: 'bed_mushroom', name: 'Mushroom Bed', rotatable: true, defaultZoom: 1.32, variants: ['Crimson Toadstool', 'Golden Chanterelle', 'Shiitake Logs', 'Glow-Caps'] },
      { id: 'patch_pumpkin', name: 'Pumpkin & Berry Bed', rotatable: true, defaultZoom: 1.25, variants: ['Heirloom Pumpkins', 'Blueberry Brambles'] },
      { id: 'trough_water', name: 'Water Trough', rotatable: true, defaultZoom: 1.55, variants: ['Cedar Basin'] },
      { id: 'hay_bale', name: 'Stacked Hay Bales', rotatable: true, defaultZoom: 1.55, variants: ['Golden Straw'] },
      { id: 'crate_apples', name: 'Harvest Crate', rotatable: true, defaultZoom: 1.85, variants: ['Apples', 'Vegetables', 'Cut Flowers', 'Vine Grapes', 'Mushrooms', 'Milk Churns', 'Pumpkins'] },
      { id: 'barrel_wine', name: 'Oak Wine Barrels', rotatable: true, defaultZoom: 1.65, variants: ['Estate Vintage'] },
    ],
  },
  {
    group: 'Foliage & Nature',
    items: [
      { id: 'tree_apple', name: 'Apple Tree', rotatable: false, defaultZoom: 1.15, variants: ['Crown A', 'Crown B', 'Crown C'] },
      { id: 'tree_oak', name: 'Woodland Oak', rotatable: false, defaultZoom: 0.95, variants: ['Crown A', 'Crown B', 'Crown C'] },
      { id: 'tree_pine', name: 'Meadow Pine', rotatable: false, defaultZoom: 1.0, variants: ['Tall', 'Spire', 'Compact'] },
      { id: 'tree_willow', name: 'Weeping Willow', rotatable: false, defaultZoom: 1.0, variants: ['Willow A', 'Willow B'] },
      { id: 'rock_mossy', name: 'Mossy Creek Stone', rotatable: false, defaultZoom: 1.8, variants: ['Boulder A', 'Boulder B', 'Boulder C'] },
      { id: 'shrub_meadow', name: 'Meadow Shrub', rotatable: false, defaultZoom: 1.7, variants: ['Cluster A', 'Cluster B', 'Cluster C'] },
      { id: 'reeds_cluster', name: 'Bank Reeds', rotatable: false, defaultZoom: 1.7, variants: ['Tuft A', 'Tuft B'] },
      { id: 'wildflowers', name: 'Wildflower Patch', rotatable: false, defaultZoom: 1.85, variants: ['Meadow Mix'] },
    ],
  },
  {
    group: 'Farm Life & Critters',
    items: [
      { id: 'cow_dairy', name: 'Dairy Cow', rotatable: true, defaultZoom: 1.85, variants: ['Holstein Spotted', 'Warm Jersey', 'Belted Galloway'] },
      { id: 'sheep_meadow', name: 'Meadow Sheep', rotatable: true, defaultZoom: 2.15, variants: ['Cream Fleece', 'Oatmeal Wool', 'Grazing'] },
      { id: 'goat_meadow', name: 'Meadow Goat', rotatable: true, defaultZoom: 2.15, variants: ['Alpine Cream', 'Caramel Brown', 'Spotted Dwarf', 'Belted Cocoa'] },
      { id: 'pig_meadow', name: 'Meadow Pig', rotatable: true, defaultZoom: 2.15, variants: ['Rosy Pink', 'Spotted Heritage', 'Warm Ginger'] },
      { id: 'duck_mallard', name: 'Creek Duck', rotatable: true, defaultZoom: 2.25, variants: ['Emerald Drake', 'Meadow Duck', 'Mother & Ducklings'] },
      { id: 'goose_white', name: 'Snowy Goose', rotatable: true, defaultZoom: 2.15, variants: ['Snowy White', 'Grey-Backed', 'Swimming'] },
      { id: 'hen_barnyard', name: 'Barnyard Hen', rotatable: true, defaultZoom: 2.45, variants: ['Russet Hen', 'Cream Hen', 'Speckled Hen'] },
      { id: 'rabbit_cottontail', name: 'Cottontail Bunny', rotatable: true, defaultZoom: 2.45, variants: ['Snow White', 'Midnight Black', 'Chestnut Brown', 'Fawn Brown', 'Brown & White Mix', 'Black & White Mix'] },
      { id: 'dog_farm', name: 'Farm Dog', rotatable: true, defaultZoom: 2.2, variants: ['Golden Retriever', 'Border Collie', 'Barn Hound'] },
      { id: 'cat_farm', name: 'Barn Cat', rotatable: true, defaultZoom: 2.35, variants: ['Ginger Tabby', 'Tuxedo Cat', 'Calico Cat'] },
    ],
  },
  {
    group: 'Artazen Farmers (12)',
    items: ARTAZEN_FARMER_ROSTER.map((f) => ({
      id: f.id,
      name: f.name,
      rotatable: true,
      defaultZoom: 2.0,
      variants: [f.toolLabel, 'Dusk Lantern', 'Harvest Palette'],
    })),
  },
];

export const WORKBENCH_ITEMS = WORKBENCH_GROUPS.flatMap((g) => g.items);

export const WORKBENCH_EXPERIMENTS = [
  {
    group: 'Style Experiments',
    items: [
      {
        id: 'flora_painterly_code',
        name: 'Flora (Painterly Code)',
        rotatable: true,
        defaultZoom: 1.55,
        variants: ['Artazen Walk', 'Artazen Idle', 'Artazen 3/4', 'Tall Concept'],
      },
      {
        id: 'flora_sprite_stack',
        name: 'Flora (Sprite Stack 3D)',
        rotatable: true,
        defaultZoom: 1.5,
        variants: ['360° Turntable', 'Compass Walk', 'Spread Slices', 'IK Skeleton'],
      },
      {
        id: 'flora_lowpoly_3d',
        name: 'Flora (Low-Poly 3D)',
        rotatable: true,
        defaultZoom: 1.5,
        variants: ['360° Run Cycle', 'Compass Stride', 'Artazen Edged', 'Bouncy Sprint'],
      },
      {
        id: 'flora_painted_trial',
        name: 'Flora (Painted PNG)',
        rotatable: true,
        defaultZoom: 1.45,
        variants: ['4-Dir Painted', '3/4 Layered Cutout', 'Master Still'],
      },
    ],
  },
];

const EXPERIMENT_ITEMS = WORKBENCH_EXPERIMENTS.flatMap((g) => g.items);

const EXPERIMENT_ASSET_DEFS = {
  flora_painterly_code: {
    id: 'flora_painterly_code',
    label: 'Flora Green (Painterly Code)',
    footprint: { w: 0.65, d: 0.55 },
    height: 1.55,
    connections: {},
  },
  flora_sprite_stack: {
    id: 'flora_sprite_stack',
    label: 'Flora Green (Sprite Stack 3D · Two-Bone IK)',
    footprint: { w: 0.65, d: 0.55 },
    height: 1.55,
    connections: {},
  },
  flora_lowpoly_3d: {
    id: 'flora_lowpoly_3d',
    label: 'Flora Green (Low-Poly 3D · Run Bunny Run Style)',
    footprint: { w: 0.65, d: 0.55 },
    height: 1.56,
    connections: {},
  },
  flora_painted_trial: {
    id: 'flora_painted_trial',
    label: 'Flora Green (Painted PNG Trial)',
    footprint: { w: 0.65, d: 0.55 },
    height: 1.55,
    connections: {},
  },
};

export function getWorkbenchItem(assetId) {
  return (
    WORKBENCH_ITEMS.find((i) => i.id === assetId) ||
    EXPERIMENT_ITEMS.find((i) => i.id === assetId) ||
    WORKBENCH_ITEMS[0]
  );
}

export function getWorkbenchAssetDef(assetId) {
  return EXPERIMENT_ASSET_DEFS[assetId] || getAsset(assetId);
}

function buildSpecimenObject(assetId, heading, variant) {
  const def = getWorkbenchAssetDef(assetId);
  const base = {
    id: `workbench_${assetId}_${variant}`,
    assetId,
    position: [0, 0],
    heading,
    scale: 1,
    variant,
  };

  if (assetId === 'cottage_timber' || assetId === 'watermill_stone' || assetId === 'well_stone') {
    base.roofStyle = ['slate', 'terracotta', 'moss'][variant % 3];
  } else if (assetId === 'barn_timber') {
    base.barnStyle = ['red', 'cedar', 'sage'][variant % 3];
  } else if (assetId === 'bridge_stone' || assetId === 'bridge_timber') {
    const span = 7.4;
    const dx = Math.cos(heading) * (span * 0.5);
    const dy = Math.sin(heading) * (span * 0.5);
    base.position = [-dx, -dy];
    base.span = span;
    base.width = span;
    base.depth = assetId === 'bridge_timber' ? 2.45 : 2.55;
  } else if (assetId === 'bed_vegetable') {
    base.width = 3.9;
    base.depth = 2.6;
  } else if (assetId === 'bed_flowers') {
    base.width = 3.8;
    base.depth = 1.95;
  } else if (assetId === 'trellis_vine') {
    base.width = 4.6;
    base.depth = 1.05;
  } else if (assetId === 'bed_mushroom') {
    base.width = 3.4;
    base.depth = 2.1;
  } else if (assetId === 'patch_pumpkin') {
    base.width = 3.6;
    base.depth = 2.3;
  } else if (assetId === 'trough_water') {
    base.width = 2.3;
    base.depth = 1.0;
  } else if (assetId === 'wall_stone') {
    base.width = 3.2;
    base.depth = variant % 2 === 1 ? 0.74 : 0.72;
    base.wallStyle = variant % 2 === 1 ? 'cobble' : 'stone';
  } else if (assetId === 'fence_timber') {
    base.width = 3.4;
    base.depth = 0.42;
  } else if (assetId === 'gate_orchard' || assetId === 'gate_timber') {
    base.width = 2.8;
    base.depth = def.footprint.d;
    if (assetId === 'gate_orchard') {
      base.wallStyle = variant % 2 === 1 ? 'cobble' : 'stone';
    }
  } else if (assetId === 'crate_apples') {
    base.crateKind = ['apples', 'produce', 'flowers', 'grapes', 'mushrooms', 'milk', 'pumpkins'][variant % 7];
  } else if (assetId === 'cart_wooden') {
    base.crateKind = ['apples', 'pumpkins', 'flowers', 'hay_milk', 'mushrooms'][variant % 5];
  }

  return base;
}

function buildStructureMesh(obj) {
  if (obj.assetId === 'cottage_timber') return buildCottageMesh(obj);
  if (obj.assetId === 'watermill_stone') return buildWatermillMesh(obj);
  if (obj.assetId === 'greenhouse_glass' || obj.assetId === 'greenhouse_large') return buildGreenhouseMesh(obj);
  if (obj.assetId === 'barn_timber') return buildBarnMesh(obj);
  if (obj.assetId === 'hive_cedar') return buildHiveMesh(obj);
  if (obj.assetId === 'wall_stone') return buildWallMesh(obj);
  if (obj.assetId === 'fence_timber') return buildTimberFenceMesh(obj);
  if (obj.assetId === 'gate_orchard') return buildGateMesh(obj);
  if (obj.assetId === 'gate_timber') return buildTimberGateMesh(obj);
  if (obj.assetId === 'bed_vegetable' || obj.assetId === 'bed_flowers' || obj.assetId === 'patch_pumpkin') return buildRaisedBedMesh(obj);
  if (obj.assetId === 'bed_mushroom') return buildMushroomBedMesh(obj);
  if (obj.assetId === 'trough_water') return buildWaterTroughMesh(obj);
  if (obj.assetId === 'hay_bale') return buildHayBaleMesh(obj);
  if (obj.assetId === 'trellis_vine') return buildTrellisVineMesh(obj);
  if (obj.assetId === 'crate_apples') return buildCrateMesh(obj);
  if (obj.assetId === 'barrel_wine') return buildWineBarrelMesh(obj);
  if (obj.assetId === 'bridge_stone') return buildBridgeMesh(obj);
  if (obj.assetId === 'bridge_timber') return buildTimberBridgeMesh(obj);
  if (obj.assetId === 'well_stone') return buildWellMesh(obj);
  if (obj.assetId === 'cart_wooden') return buildCartMesh(obj);
  if (obj.assetId === 'dock_creek') return buildDockMesh(obj);
  if (obj.assetId === 'farmstand_timber') return buildFarmstandMesh(obj);
  return null;
}

function hexToRgba(hex, alpha) {
  const num = parseInt(hex.slice(1), 16);
  return `rgba(${(num >> 16) & 255},${(num >> 8) & 255},${num & 255},${alpha})`;
}

let pixelHiCanvas = null;
let pixelOutCanvas = null;

function getOffscreen(ref, w, h) {
  const c = ref || document.createElement('canvas');
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return c;
}

/**
 * Renders a single isolated asset onto the Workbench canvas using the exact
 * locked 40°/30° orthographic camera and pure-code render pipeline.
 */
export function renderAssetWorkbench(canvas, options = {}) {
  const {
    assetId = 'cottage_timber',
    lighting = 'day',
    season = 'summer',
    heading = 0,
    variant = 0,
    zoom = 1.0,
    panX = 0,
    panY = 0,
    showGrid = true,
    showGuides = true,
    pixelArt = false,
    lowPoly3D = true,
    timeSec = 0,
    width: overrideW,
    height: overrideH,
    dpr: overrideDpr,
  } = options;

  const pal = getSeasonalPalette(lighting, season);
  const night = lighting === 'moonlit';
  const def = getWorkbenchAssetDef(assetId);
  const item = getWorkbenchItem(assetId);

  const ctx = canvas.getContext('2d');
  const dpr = overrideDpr ?? (window.devicePixelRatio || 1);
  const cssW = overrideW ?? (canvas.clientWidth || 760);
  const cssH = overrideH ?? (canvas.clientHeight || 540);
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Studio backdrop tuned to current lighting mood
  const bg = ctx.createLinearGradient(0, 0, cssW, cssH);
  bg.addColorStop(0, pal.meadowTop);
  bg.addColorStop(0.55, pal.meadowMid);
  bg.addColorStop(1, pal.meadowDeep);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, cssW, cssH);

  // Soft studio spotlight on center turntable
  const spot = ctx.createRadialGradient(
    cssW * 0.5,
    cssH * 0.56,
    cssH * 0.04,
    cssW * 0.5,
    cssH * 0.56,
    Math.min(cssW, cssH) * 0.48
  );
  spot.addColorStop(0, hexToRgba(pal.meadowSun, night ? 0.18 : 0.42));
  spot.addColorStop(1, hexToRgba(pal.meadowSun, 0));
  ctx.fillStyle = spot;
  ctx.fillRect(0, 0, cssW, cssH);

  // Build zoomed orthographic viewport centered on [0, 0]
  const effectiveZoom = (item.defaultZoom || 1.0) * zoom;
  const halfSpanX = 7.4 / effectiveZoom;
  const halfSpanY = 5.4 / effectiveZoom;
  const vp = createIllustratedViewport(
    {
      minX: -halfSpanX,
      maxX: halfSpanX,
      minY: -halfSpanY,
      maxY: halfSpanY,
      width: halfSpanX * 2,
      depth: halfSpanY * 2,
    },
    cssW,
    cssH
  );
  const origProject = vp.project;
  const yBias = cssH * 0.085;
  vp.project = (pt) => {
    const [sx, sy] = origProject(pt);
    return [sx + panX, sy + yBias + panY];
  };
  vp.projectGround = ([x, y]) => vp.project([x, y, 0]);

  // 1. Optional 1m Studio Ground Grid (projected onto z=0 plane)
  if (showGrid) {
    const gridN = 6;
    ctx.save();
    for (let i = -gridN; i <= gridN; i++) {
      const isAxis = i === 0;
      ctx.strokeStyle = isAxis
        ? night
          ? 'rgba(180, 224, 198, 0.32)'
          : 'rgba(24, 58, 38, 0.28)'
        : night
        ? 'rgba(180, 224, 198, 0.13)'
        : 'rgba(24, 58, 38, 0.13)';
      ctx.lineWidth = isAxis ? 1.5 : 1;

      const [ax0, ay0] = vp.projectGround([i, -gridN]);
      const [ax1, ay1] = vp.projectGround([i, gridN]);
      ctx.beginPath();
      ctx.moveTo(ax0, ay0);
      ctx.lineTo(ax1, ay1);
      ctx.stroke();

      const [bx0, by0] = vp.projectGround([-gridN, i]);
      const [bx1, by1] = vp.projectGround([gridN, i]);
      ctx.beginPath();
      ctx.moveTo(bx0, by0);
      ctx.lineTo(bx1, by1);
      ctx.stroke();
    }

    const ringR = Math.max(def.footprint.w, def.footprint.d) * 0.65 + 0.8;
    ctx.strokeStyle = night ? 'rgba(220, 240, 225, 0.22)' : 'rgba(255, 255, 240, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    for (let a = 0; a <= 48; a++) {
      const ang = (a / 48) * Math.PI * 2;
      const [rx, ry] = vp.projectGround([Math.cos(ang) * ringR, Math.sin(ang) * ringR]);
      if (a === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  // 2. Build specimen object + render footprint guide underneath
  const obj = buildSpecimenObject(assetId, heading, variant);
  const isBridge = assetId === 'bridge_stone' || assetId === 'bridge_timber';

  if (showGuides) {
    const fw = obj.width ?? def.footprint.w;
    const fd = obj.depth ?? def.footprint.d;
    const center = isBridge ? [0, 0] : obj.position;
    const fp = obbCorners(center, obj.heading, fw, fd);
    ctx.save();
    ctx.fillStyle = night ? 'rgba(130, 210, 235, 0.14)' : 'rgba(46, 118, 168, 0.12)';
    ctx.strokeStyle = night ? 'rgba(145, 226, 245, 0.72)' : 'rgba(28, 92, 138, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    fp.forEach((pt, idx) => {
      const [sx, sy] = vp.projectGround(pt);
      if (idx === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

    if (item.rotatable) {
      const [c0x, c0y] = vp.projectGround(center);
      const frontPt = localToWorld2D(center, obj.heading, [0, fd * 0.5 + 1.15]);
      const [fx, fy] = vp.projectGround(frontPt);
      ctx.strokeStyle = '#e04f3d';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(c0x, c0y);
      ctx.lineTo(fx, fy);
      ctx.stroke();

      ctx.fillStyle = '#e04f3d';
      ctx.beginPath();
      ctx.arc(fx, fy, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 3. Render Specimen Shadow + 3D Structure or Pure-Code Foliage
  // (In Pixel Art mode: render at crisp full resolution on a stepped 4fps sprite clock,
  // then center-pixel point-sample onto an integer pixel grid — ZERO AA blur & ZERO shimmer!)
  const rawMesh = buildStructureMesh(obj);
  const emissiveLights = [];

  let targetCtx = ctx;
  let pixSize = 1;
  let pixW = 0;
  let pixH = 0;
  let hiW = 0;
  let hiH = 0;
  let hiCtx = null;

  if (pixelArt) {
    // Keep the sprite's art-pixel resolution constant across 1× / 1.4× / 1.9× zoom (like Aseprite!)
    pixSize = Math.max(2, Math.round(3.5 * zoom * (cssW / 760)));
    pixW = Math.max(16, Math.ceil(cssW / pixSize));
    pixH = Math.max(16, Math.ceil(cssH / pixSize));
    hiW = Math.ceil(cssW);
    hiH = Math.ceil(cssH);
    pixelHiCanvas = getOffscreen(pixelHiCanvas, hiW, hiH);
    hiCtx = pixelHiCanvas.getContext('2d', { willReadFrequently: true });
    hiCtx.setTransform(1, 0, 0, 1, 0, 0);
    hiCtx.clearRect(0, 0, hiW, hiH);
    targetCtx = hiCtx;
  }

  // Discrete 4fps sprite animation step in Pixel Art mode so pixels NEVER swim or blur during motion!
  const renderTimeSec = pixelArt ? Math.floor(timeSec * 4) / 4 : timeSec;

  if (rawMesh) {
    const mesh = finalizeMesh(rawMesh, vp);
    if (mesh.shadowHull.length >= 3) {
      targetCtx.save();
      targetCtx.fillStyle = pal.shadow;
      targetCtx.beginPath();
      mesh.shadowHull.forEach((p, i) =>
        i === 0 ? targetCtx.moveTo(p[0], p[1]) : targetCtx.lineTo(p[0], p[1])
      );
      targetCtx.closePath();
      targetCtx.fill();
      targetCtx.restore();
    }
    drawProjectedMesh(targetCtx, mesh, vp, pal, night, renderTimeSec, false, lowPoly3D);
    if (
      assetId === 'bed_vegetable' ||
      assetId === 'bed_flowers' ||
      assetId === 'trellis_vine' ||
      assetId === 'bed_mushroom' ||
      assetId === 'patch_pumpkin'
    ) {
      if (lowPoly3D) {
        drawLowPolyBedCrops(targetCtx, obj, vp, pal, renderTimeSec, lighting);
      } else {
        drawBedCrops(targetCtx, obj, vp, pal, renderTimeSec);
      }
    }
    if (pal.emissiveStrength > 0 && mesh.lights.length) {
      for (const l of mesh.lights) emissiveLights.push(vp.project(l));
    }
  } else {
    const s = vp.scale;
    targetCtx.save();
    targetCtx.fillStyle = pal.shadow;
    if (
      assetId === 'tree_oak' ||
      assetId === 'tree_apple' ||
      assetId === 'tree_willow' ||
      assetId === 'tree_pine'
    ) {
      const r = assetId === 'tree_apple' ? 1.25 : assetId === 'tree_pine' ? 1.55 : 1.85;
      const [shX, shY] = vp.projectGround([r * 0.72, r * 0.34]);
      targetCtx.beginPath();
      targetCtx.ellipse(shX, shY, r * s * 1.12, r * s * 0.56, 0.12, 0, Math.PI * 2);
      targetCtx.fill();
    } else if (assetId === 'shrub_meadow' || assetId === 'rock_mossy') {
      const [shX, shY] = vp.projectGround([0.45, 0.22]);
      targetCtx.beginPath();
      targetCtx.ellipse(shX, shY, s * 0.88, s * 0.42, 0.1, 0, Math.PI * 2);
      targetCtx.fill();
    }
    targetCtx.restore();

    const [sx, sy] = vp.projectGround(obj.position);
    if (
      lowPoly3D &&
      (assetId === 'tree_oak' ||
        assetId === 'tree_pine' ||
        assetId === 'tree_apple' ||
        assetId === 'tree_willow')
    ) {
      drawLowPolyTree(
        targetCtx,
        sx,
        sy,
        s * (assetId === 'tree_apple' ? 1.18 : 1.32),
        pal,
        { id: `wb:${assetId}:${variant}`, assetId, scale: 1 },
        renderTimeSec,
        lighting
      );
    } else if (
      lowPoly3D &&
      (assetId === 'shrub_meadow' ||
        assetId === 'rock_mossy' ||
        assetId === 'reeds_cluster' ||
        assetId === 'wildflowers')
    ) {
      drawLowPolyNature(
        targetCtx,
        sx,
        sy,
        s * 1.15,
        pal,
        { id: `wb:${assetId}:${variant}`, assetId, scale: 1 },
        renderTimeSec,
        lighting
      );
    } else if (assetId === 'tree_oak') drawOakTree(targetCtx, sx, sy, s * 1.38, pal, `wb:oak:${variant}`, variant);
    else if (assetId === 'tree_pine') drawPineTree(targetCtx, sx, sy, s * 1.35, pal, `wb:pine:${variant}`, variant);
    else if (assetId === 'tree_apple') drawAppleTree(targetCtx, sx, sy, s * 1.18, pal, `wb:apple:${variant}`, variant);
    else if (assetId === 'tree_willow') drawWillowTree(targetCtx, sx, sy, s * 1.32, pal, `wb:willow:${variant}`);
    else if (assetId === 'shrub_meadow') drawShrub(targetCtx, sx, sy, s * 0.92, pal, variant);
    else if (assetId === 'rock_mossy') drawMossyRock(targetCtx, sx, sy, s * 0.95, pal, variant);
    else if (assetId === 'reeds_cluster') drawReeds(targetCtx, sx, sy, s * 1.05, pal, renderTimeSec, 1.3);
    else if (assetId === 'wildflowers') drawWildflowers(targetCtx, sx, sy, s * 1.15, pal, `wb:wf:${variant}`);
    else if (
      assetId === 'duck_mallard' ||
      assetId === 'sheep_meadow' ||
      assetId === 'goat_meadow' ||
      assetId === 'hen_barnyard' ||
      assetId === 'cow_dairy' ||
      assetId === 'pig_meadow' ||
      assetId === 'goose_white' ||
      assetId === 'rabbit_cottontail' ||
      assetId === 'dog_farm' ||
      assetId === 'cat_farm'
    ) {
      const fwdX = -Math.sin(heading);
      const fwdY = Math.cos(heading);
      const screenDx = 0.866 * fwdX - 0.5 * fwdY;
      const screenToward = 0.5 * fwdX + 0.866 * fwdY;
      const animalView = screenToward > 0.62 ? 'front' : screenToward < -0.62 ? 'back' : 'side';
      const animalFacing = screenDx >= -0.02 ? 1 : -1;

      if (lowPoly3D) {
        // Smooth 360° Low-Poly 3D turntable for every pet & livestock animal!
        const wbHeadingRad = heading + Math.PI * 0.5;
        const isPet = assetId === 'dog_farm' || assetId === 'cat_farm';
        drawLowPolyCreature(targetCtx, sx, sy, s * 1.38, pal, assetId, {
          headingRad: wbHeadingRad,
          facing: animalFacing,
          view: animalView,
          variant,
          walkCycle: isPet ? (variant === 1 ? 0 : renderTimeSec * 4.8) : 0,
          state: isPet ? (variant === 1 ? 'sitting' : 'walking') : null,
          timeSec: renderTimeSec,
          phase: 0.4,
          lighting,
        });
      } else if (assetId === 'duck_mallard') {
        drawDuck(targetCtx, sx, sy, s * 1.25, pal, {
          facing: animalFacing,
          view: animalView,
          variant,
          timeSec: renderTimeSec,
          phase: 0.4,
          night,
          showWake: true,
        });
      } else if (assetId === 'sheep_meadow') {
        drawSheep(targetCtx, sx, sy, s * 1.22, pal, {
          facing: animalFacing,
          view: animalView,
          variant,
          timeSec: renderTimeSec,
          phase: 0.6,
          night,
        });
      } else if (assetId === 'goat_meadow') {
        drawGoat(targetCtx, sx, sy, s * 1.22, pal, {
          facing: animalFacing,
          view: animalView,
          variant,
          timeSec: renderTimeSec,
          phase: 0.6,
          night,
        });
      } else if (assetId === 'hen_barnyard') {
        drawHen(targetCtx, sx, sy, s * 1.35, pal, {
          facing: animalFacing,
          view: animalView,
          variant,
          timeSec: renderTimeSec,
          phase: 0.5,
          night,
        });
      } else if (assetId === 'cow_dairy') {
        drawCow(targetCtx, sx, sy, s * 1.15, pal, {
          facing: animalFacing,
          view: animalView,
          variant,
          timeSec: renderTimeSec,
          phase: 0.4,
          night,
        });
      } else if (assetId === 'pig_meadow') {
        drawPig(targetCtx, sx, sy, s * 1.25, pal, {
          facing: animalFacing,
          view: animalView,
          variant,
          timeSec: renderTimeSec,
          phase: 0.5,
          night,
        });
      } else if (assetId === 'goose_white') {
        drawGoose(targetCtx, sx, sy, s * 1.25, pal, {
          facing: animalFacing,
          view: animalView,
          variant,
          timeSec: renderTimeSec,
          phase: 0.4,
          night,
        });
      } else if (assetId === 'rabbit_cottontail') {
        drawRabbit(targetCtx, sx, sy, s * 1.38, pal, {
          facing: animalFacing,
          view: animalView,
          variant,
          timeSec: renderTimeSec,
          phase: 0.4,
          night,
        });
      } else if (assetId === 'dog_farm') {
        drawDog(targetCtx, sx, sy, s * 1.35, pal, {
          facing: animalFacing,
          view: animalView,
          variant,
          walkCycle: renderTimeSec * 9.5,
          strideAmp: 1,
          state: variant === 1 ? 'sitting' : 'walking',
          timeSec: renderTimeSec,
          phase: 0.3,
          night,
        });
      } else if (assetId === 'cat_farm') {
        drawCat(targetCtx, sx, sy, s * 1.42, pal, {
          facing: animalFacing,
          view: animalView,
          variant,
          walkCycle: renderTimeSec * 7.2,
          strideAmp: 1,
          state: variant === 2 ? 'sitting' : 'walking',
          timeSec: renderTimeSec,
          phase: 0.5,
          night,
        });
      }
    } else if (assetId === 'flora_painterly_code') {
      const headingDeg = ((heading * 180) / Math.PI + 360) % 360;
      const isTall = variant === 3;
      const mode = isTall ? 'walking' : ['walking', 'idle', 'master34'][variant % 3] || 'walking';
      const res = drawFloraPainterlyCode(targetCtx, sx, sy, s, pal, {
        headingDeg,
        variant: mode,
        proportions: isTall ? 'tall' : 'artazen',
        timeSec: renderTimeSec,
        lighting,
        walking: mode === 'walking',
        walkCycle: renderTimeSec * 5.2,
        strideAmp: 1,
        heightFactor: isTall ? 1.72 : 1.52,
      });
      if (pal.emissiveStrength > 0 && res?.flame) {
        emissiveLights.push(res.flame);
      }
    } else if (assetId === 'flora_sprite_stack') {
      const headingDeg = ((heading * 180) / Math.PI + 360) % 360;
      const isTurntable = variant === 0;
      const mode = variant === 2 ? 'spread' : variant === 3 ? 'skeleton' : 'stack';
      const headingRad = isTurntable
        ? ((headingDeg + 90) * Math.PI) / 180 + renderTimeSec * 0.72
        : ((headingDeg + 90) * Math.PI) / 180;
      const res = drawFloraSpriteStack(targetCtx, sx, sy, s, pal, {
        headingRad,
        mode,
        lighting,
        walking: true,
        walkCycle: renderTimeSec * 5.2,
        timeSec: renderTimeSec,
        heightFactor: 1.55,
        outline: mode !== 'spread',
      });
      if (pal.emissiveStrength > 0 && res?.flame) {
        emissiveLights.push(res.flame);
      }
    } else if (assetId === 'flora_lowpoly_3d') {
      const headingDeg = ((heading * 180) / Math.PI + 360) % 360;
      const isTurntable = variant === 0 || variant === 3;
      const headingRad = isTurntable
        ? ((headingDeg + 90) * Math.PI) / 180 + renderTimeSec * 0.72
        : ((headingDeg + 90) * Math.PI) / 180;
      const res = drawFloraLowPoly3D(targetCtx, sx, sy, s, pal, {
        headingRad,
        lighting,
        walking: true,
        walkCycle: renderTimeSec * 5.6,
        timeSec: renderTimeSec,
        bouncy: variant === 3,
        edged: variant === 2,
        heightFactor: 1.56,
      });
      if (pal.emissiveStrength > 0 && res?.flame) {
        emissiveLights.push(res.flame);
      }
    } else if (assetId === 'flora_painted_trial') {
      const headingDeg = ((heading * 180) / Math.PI + 360) % 360;
      const mode = ['cardinal', 'layered', 'master'][variant % 3] || 'cardinal';
      const res = drawFloraPaintedTrial(targetCtx, sx, sy, s, pal, {
        headingDeg,
        variant: mode,
        timeSec: renderTimeSec,
        lighting,
        heightFactor: 1.72,
      });
      if (pal.emissiveStrength > 0 && res?.flame) {
        emissiveLights.push(res.flame);
      }
    } else if (assetId.startsWith('farmer_')) {
      const def = ASSETS[assetId];
      const fwdX = -Math.sin(heading);
      const fwdY = Math.cos(heading);
      const screenDx = 0.866 * fwdX - 0.5 * fwdY;
      const screenToward = 0.5 * fwdX + 0.866 * fwdY;
      const profileAmt = Math.max(0, Math.min(1, (Math.abs(screenDx) - 0.35) / 0.55));
      if (lowPoly3D) {
        const res = drawLowPolyFarmer(
          targetCtx,
          sx,
          sy,
          s * 1.28,
          pal,
          { assetId, phase: 0.25 },
          {
            screenHeading: heading + Math.PI * 0.5,
            facing: screenDx >= -0.02 ? 1 : -1,
            backView: screenToward < -0.58,
            profileAmt,
            walkCycle: renderTimeSec * 4.6,
            state: 'walking',
            opacity: 1,
          },
          {
            lighting,
            timeSec: renderTimeSec,
            variant,
            forceLantern: variant === 1,
            showProp: true,
          }
        );
        if ((pal.emissiveStrength > 0 || variant === 1) && res?.flame) {
          emissiveLights.push(res.flame);
        }
      } else {
        drawFarmer(targetCtx, sx, sy, s * 1.28, pal, {
          assetId,
          facing: screenDx >= -0.02 ? 1 : -1,
          backView: screenToward < -0.58,
          profileAmt,
          strideAmp: 1,
          variant: variant === 2 ? 1 : 0,
          tool: def?.defaultTool || 'watering_can',
          crateKind: 'apples',
          walkCycle: renderTimeSec * 5.0,
          state: 'walking',
          timeSec: renderTimeSec,
          phase: 0.25,
          night,
          forceLantern: variant === 1,
        });
      }
    }
  }

  if (pixelArt && hiCtx) {
    pixelOutCanvas = getOffscreen(pixelOutCanvas, pixW, pixH);
    const outCtx = pixelOutCanvas.getContext('2d', { willReadFrequently: true });
    renderStardewSpecimenBuffer(hiCtx, hiW, hiH, outCtx, pixW, pixH, {
      cellPx: pixSize,
      lighting,
      season,
    });
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(pixelOutCanvas, 0, 0, pixW, pixH, 0, 0, pixW * pixSize, pixH * pixSize);
    ctx.restore();
  }

  // Soft warm hearth glow for cottage/mill/barn windows in Golden & Moonlit
  if (emissiveLights.length) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (const [lx, ly] of emissiveLights) {
      const r = vp.scale * 1.35;
      const g = ctx.createRadialGradient(lx, ly, 2, lx, ly, r);
      g.addColorStop(0, `rgba(255, 220, 134, ${0.34 * pal.emissiveStrength})`);
      g.addColorStop(0.5, `rgba(255, 188, 90, ${0.12 * pal.emissiveStrength})`);
      g.addColorStop(1, 'rgba(255, 188, 90, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(lx, ly, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 4. Connection pins overlay
  if (showGuides && def.connections) {
    const entries = Object.entries(def.connections);
    for (const [name, local] of entries) {
      let worldPt;
      if (isBridge && name === 'landingEnd') {
        worldPt = localToWorld(obj.position, obj.heading, [obj.span, 0, 0]);
      } else {
        worldPt = localToWorld(obj.position, obj.heading, local);
      }
      const [px, py] = vp.project(worldPt);
      ctx.save();
      ctx.fillStyle = '#208a7e';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif';
      const tw = ctx.measureText(name).width + 10;
      ctx.fillStyle = 'rgba(251, 252, 248, 0.92)';
      ctx.fillRect(px + 8, py - 10, tw, 18);
      ctx.fillStyle = '#1b3826';
      ctx.textAlign = 'left';
      ctx.fillText(name, px + 13, py + 3);
      ctx.restore();
    }
  }

  // 5. Subtle directional lighting tint & vignette
  if (pal.lightWash) {
    ctx.fillStyle = pal.lightWash;
    ctx.fillRect(0, 0, cssW, cssH);
  }
  const vig = ctx.createRadialGradient(
    cssW * 0.5,
    cssH * 0.5,
    Math.min(cssW, cssH) * 0.34,
    cssW * 0.5,
    cssH * 0.5,
    Math.max(cssW, cssH) * 0.72
  );
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, pal.vignette);
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, cssW, cssH);

  // Top-right studio scale legend
  ctx.save();
  const barPx = Math.max(88, 2 * vp.scale);
  const pillW = Math.max(barPx + 24, 152);
  const pillX = cssW - pillW - 14;
  const pillY = 14;
  ctx.fillStyle = 'rgba(251, 252, 248, 0.88)';
  ctx.strokeStyle = 'rgba(48, 92, 62, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, 34, 8);
  ctx.fill();
  ctx.stroke();

  const bx = pillX + (pillW - barPx) * 0.5;
  const by = pillY + 26;
  ctx.strokeStyle = '#254432';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(bx, by - 4);
  ctx.lineTo(bx, by);
  ctx.lineTo(bx + barPx, by);
  ctx.lineTo(bx + barPx, by - 4);
  ctx.stroke();
  ctx.fillStyle = '#1b3826';
  ctx.font = '700 10.5px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    lowPoly3D && pixelArt
      ? '2 m · LOW-POLY PIXEL'
      : lowPoly3D
      ? '2 m · LOW-POLY 3D'
      : pixelArt
      ? '2 m · CRISP PIXEL ART'
      : '2 m · 40°/30° ORTHO',
    pillX + pillW * 0.5,
    pillY + 14
  );
  ctx.restore();
}
