import { cameraDepth, createIllustratedViewport, TOWARD_CAMERA, headingTowardCamera, PORCH_CAMERA_NEAR } from '../core/camera.js';
import { lerp } from '../core/geometry.js';
import { evaluateFarmFrame } from '../simulation/farmFrame.js';
import { getSeasonalPalette } from './palette.js';
import { getTerrainLayer } from './terrain.js';
import { renderCreekWater, renderMeadowPond } from './water.js';
import { renderAtmosphere } from './atmosphere.js';
import {
  collectEventDrawables,
  renderEventAtmosphere,
  renderEventGroundScatter,
  renderNewYearsRolloverFireworks,
} from './events.js';
import { collectWoodlandDrawables } from './woodland.js';
import { renderStardewPixelBuffer } from './pixelArt.js';
import {
  drawAppleTree,
  drawMossyRock,
  drawOakTree,
  drawPineTree,
  drawReeds,
  drawShrub,
  drawWildflowers,
  drawWillowTree,
} from './sprites.js';
import {
  buildBarnMesh,
  buildBridgeMesh,
  buildCartMesh,
  buildCottageMesh,
  buildCrateMesh,
  buildWineBarrelMesh,
  buildDockMesh,
  buildFarmstandMesh,
  getStockedStandMesh,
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
} from './projection3d.js';
import { drawBedCrops } from './crops.js';
import {
  drawCat,
  drawCow,
  drawDog,
  drawGoat,
  drawGoose,
  drawHen,
  drawPig,
  drawRabbit,
  drawSheep,
  evaluateDuckState,
  evaluateLivestockState,
  drawPetPoop,
  evaluatePetState,
  renderWaterFauna,
} from './fauna.js';
import {
  drawFarmer,
  drawFarmerCozyEmote,
  drawFarmerUmbrella,
  drawFishingRodAndBobber,
  drawHarvestWorkProp,
  getActiveLoversPicnic,
  getActiveLoversStargaze,
  getActiveGreenhouseSmoke,
  getActiveSquareCocoa,
} from './farmers.js';
import { drawFloraPaintedTrial } from './floraPaintedTrial.js';
import { drawFloraPainterlyCode } from './floraPainterlyCode.js';
import { drawFloraSpriteStack } from './floraSpriteStack.js';
import { drawFloraLowPoly3D } from './floraLowPoly3D.js';
import {
  drawLowPolyTerrainFacets,
  drawLowPolyPaths,
  drawLowPolyWoodlandTrails,
  drawLowPolyRiver,
  drawLowPolyPond,
  drawLowPolyBedCrops,
  drawLowPolyTree,
  getOuterHorizonTrees,
  drawLowPolyNature,
  drawLowPolyPoop,
  drawLowPolyCreature,
  drawLowPolyFarmer,
  drawLowPolyVillager,
  drawLowPolyPicnicBlanket,
  drawLowPolyStargazeBlanket,
  drawLowPolyLawnChair,
  drawLowPolySmokePlume,
  drawLowPolyFarmSquareLantern,
} from './lowPolyWorld.js';

/**
 * Clean Illustrated View orchestrator.
 * Composes modular terrain, living water, unified shadows, depth-sorted
 * structures, landmarks, crops & foliage, and atmospheric lighting passes.
 */

const rawStructureCache = new WeakMap();

let farmPixelHiCanvas = null;
let farmPixelOutCanvas = null;
let farmPixelCacheKey = '';

function drawWaterRainRipples(ctx, parcel, vp, timeSec, lowPoly3D, isStorm = false) {
  ctx.save();
  const u = vp.scale * 0.06;
  const drawRing = (sx, sy, rad, alpha) => {
    ctx.strokeStyle = `rgba(232, 248, 255, ${alpha.toFixed(3)})`;
    ctx.lineWidth = Math.max(0.75, u * (isStorm ? 0.52 : 0.42));
    ctx.beginPath();
    if (lowPoly3D) {
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.3;
        const rx = sx + Math.cos(a) * rad;
        const ry = sy + Math.sin(a) * rad * 0.54;
        if (k === 0) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      }
      ctx.closePath();
    } else {
      ctx.ellipse(sx, sy, rad, rad * 0.54, 0, 0, Math.PI * 2);
    }
    ctx.stroke();
  };

  // Gentle expanding raindrop rings across the meadow pond (2× denser & faster during massive rain storms!)
  if (parcel.pond && parcel.pond.center) {
    const [pcx, pcy] = parcel.pond.center;
    const rx = (parcel.pond.rx || 4.0) * 0.68;
    const ry = (parcel.pond.ry || 3.2) * 0.68;
    const pondCount = isStorm ? 14 : 6;
    const rate = isStorm ? 1.55 : 0.92;
    for (let i = 0; i < pondCount; i++) {
      const p = (timeSec * rate + i / pondCount) % 1;
      const seed = Math.floor(timeSec * rate + i / pondCount) * 7 + i * 19;
      const ang = (seed * 2.39996) % (Math.PI * 2);
      const dist = 0.18 + ((seed * 37) % 100) / 135;
      const [sx, sy] = vp.projectGround([pcx + Math.cos(ang) * rx * dist, pcy + Math.sin(ang) * ry * dist]);
      drawRing(sx, sy, u * (1.2 + p * (isStorm ? 7.8 : 6.4)), (1 - p) * (isStorm ? 0.68 : 0.52));
    }
  }

  // Gentle raindrop rings along the creek centerline
  const pts = parcel.creek?.centerline || [];
  if (pts.length >= 4) {
    const creekCount = isStorm ? 18 : 8;
    const rate = isStorm ? 1.45 : 0.85;
    for (let i = 0; i < creekCount; i++) {
      const p = (timeSec * rate + i / creekCount + 0.08) % 1;
      const idx = Math.min(pts.length - 1, Math.floor(((i + 0.5) / creekCount) * pts.length));
      const base = pts[idx];
      const jitter = Math.sin(Math.floor(timeSec * 0.85 + i * 0.125) * 3.1 + i * 2.4) * 0.9;
      const [sx, sy] = vp.projectGround([base[0] + jitter, base[1] + jitter * 0.5]);
      drawRing(sx, sy, u * (1.0 + p * 5.2), (1 - p) * 0.44);
    }
  }
  ctx.restore();
}

let lightFadeCanvas = null;
const gateOpenCache = new WeakMap();
const snowTrailCache = new WeakMap(); // parcel -> { prints: Array<{x,y,t,kind,step}>, lastStampById: Map<id, {x,y,step}> }

function updateAndDrawSnowFootprints(ctx, parcel, vp, timeSec, entries, inScreenFn) {
  if (!parcel || !vp) return;
  let store = snowTrailCache.get(parcel);
  if (!store) {
    store = { prints: [], lastStampById: new Map() };
    snowTrailCache.set(parcel, store);
  }
  const LIFETIME = 7.5;
  // Prune expired or time-jumped prints
  store.prints = store.prints.filter((p) => timeSec >= p.t && timeSec - p.t < LIFETIME);

  for (const ent of entries) {
    if (!ent || !ent.pos) continue;
    const prev = store.lastStampById.get(ent.id);
    const minDist = ent.kind === 'pet' ? 0.42 : 0.56;
    if (prev) {
      const d = Math.hypot(ent.pos[0] - prev.x, ent.pos[1] - prev.y);
      if (d < minDist) continue;
      if (d > 4.5) {
        // Large jump/reset: re-anchor without drawing a bogus teleport print
        store.lastStampById.set(ent.id, { x: ent.pos[0], y: ent.pos[1], step: prev.step });
        continue;
      }
      const nextStep = (prev.step + 1) % 2;
      const dx = ent.pos[0] - prev.x;
      const dy = ent.pos[1] - prev.y;
      const len = Math.hypot(dx, dy) || 1;
      // Subtle alternating left/right stride offset perpendicular to travel vector
      const off = (nextStep === 0 ? -1 : 1) * (ent.kind === 'pet' ? 0.08 : 0.14);
      store.prints.push({
        x: ent.pos[0] + (-dy / len) * off,
        y: ent.pos[1] + (dx / len) * off,
        t: timeSec,
        kind: ent.kind,
        angle: Math.atan2(dy, dx),
      });
      store.lastStampById.set(ent.id, { x: ent.pos[0], y: ent.pos[1], step: nextStep });
    } else {
      store.lastStampById.set(ent.id, { x: ent.pos[0], y: ent.pos[1], step: 0 });
    }
  }
  if (store.prints.length > 260) {
    store.prints.splice(0, store.prints.length - 260);
  }
  if (store.prints.length === 0) return;

  ctx.save();
  for (const p of store.prints) {
    const age = timeSec - p.t;
    const alpha = Math.max(0, 1 - age / LIFETIME) * (p.kind === 'pet' ? 0.38 : 0.44);
    if (alpha < 0.02) continue;
    const [sx, sy] = vp.projectGround([p.x, p.y]);
    if (!inScreenFn(sx, sy, 48)) continue;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#7e9cb8';
    if (p.kind === 'pet') {
      // Cute miniature winter pawprint (main pad + 2 tiny front toe dots!)
      const r = Math.max(1.0, vp.scale * 0.055);
      ctx.beginPath();
      ctx.ellipse(sx, sy, r * 1.1, r * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sx - r * 0.7, sy - r * 0.85, r * 0.45, 0, Math.PI * 2);
      ctx.arc(sx + r * 0.7, sy - r * 0.85, r * 0.45, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Crisp boot impression nestled in the snow
      const rx = Math.max(1.3, vp.scale * 0.095);
      const ry = Math.max(0.85, vp.scale * 0.055);
      ctx.beginPath();
      ctx.ellipse(sx, sy, rx, ry, 0.15, 0, Math.PI * 2);
      ctx.fill();
      // Faint sunlit snow rim highlight
      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.beginPath();
      ctx.ellipse(sx, sy + ry * 0.35, rx * 0.75, ry * 0.32, 0.15, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawClearWaterGlints(ctx, parcel, vp, timeSec, lighting) {
  if (lighting === 'moonlit') return;
  ctx.save();
  const u = Math.max(1.2, vp.scale * 0.075);
  const drawSparkle = (sx, sy, pulse) => {
    if (pulse <= 0.08) return;
    const r = u * (0.9 + pulse * 1.5);
    ctx.fillStyle =
      lighting === 'golden'
        ? `rgba(255, 236, 176, ${(pulse * 0.72).toFixed(3)})`
        : `rgba(248, 254, 255, ${(pulse * 0.68).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(sx, sy - r * 0.72);
    ctx.lineTo(sx + r * 1.25, sy);
    ctx.lineTo(sx, sy + r * 0.72);
    ctx.lineTo(sx - r * 1.25, sy);
    ctx.closePath();
    ctx.fill();
  };
  const cl = parcel.creek?.centerline || [];
  if (cl.length >= 6) {
    for (let i = 0; i < 12; i++) {
      const idx = Math.floor(((i + 0.5) / 12) * (cl.length - 2)) + 1;
      const pt = cl[idx];
      const pulse = Math.pow(Math.max(0, Math.sin(timeSec * (1.3 + (i % 4) * 0.35) + i * 2.17)), 4);
      const off = Math.sin(i * 3.7) * 0.9;
      const [sx, sy] = vp.projectGround([pt[0] + off, pt[1] + off * 0.45]);
      drawSparkle(sx, sy, pulse);
    }
  }
  if (parcel.pond && parcel.pond.center) {
    const [pcx, pcy] = parcel.pond.center;
    const rx = (parcel.pond.rx || 3.8) * 0.58;
    const ry = (parcel.pond.ry || 3.0) * 0.58;
    for (let i = 0; i < 6; i++) {
      const ang = i * 1.05 + 0.4;
      const pulse = Math.pow(Math.max(0, Math.sin(timeSec * (1.15 + (i % 3) * 0.3) + i * 2.9)), 4);
      const [sx, sy] = vp.projectGround([pcx + Math.cos(ang) * rx * 0.65, pcy + Math.sin(ang) * ry * 0.65]);
      drawSparkle(sx, sy, pulse);
    }
  }
  ctx.restore();
}

function getFarmOffscreen(existing, w, h) {
  const c = existing || document.createElement('canvas');
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return c;
}

function getRawStructures(parcel) {
  let cached = rawStructureCache.get(parcel);
  if (cached) return cached;
  cached = new Map();
  for (const obj of parcel.objects) {
    let raw = null;
    if (obj.assetId === 'cottage_timber') {
      // Always split the porch cloth so it can depth-sort above sitters from every heading.
      raw = buildCottageMesh(obj, 'base');
      cached.set(`${obj.id}__front`, buildCottageMesh(obj, 'front'));
      cached.set(`${obj.id}__post0`, buildCottageMesh(obj, 'post0'));
      cached.set(`${obj.id}__post1`, buildCottageMesh(obj, 'post1'));
    }
    else if (obj.assetId === 'watermill_stone') raw = buildWatermillMesh(obj);
    else if (obj.assetId === 'greenhouse_glass' || obj.assetId === 'greenhouse_large') raw = buildGreenhouseMesh(obj);
    else if (obj.assetId === 'barn_timber') raw = buildBarnMesh(obj);
    else if (obj.assetId === 'hive_cedar') raw = buildHiveMesh(obj);
    else if (obj.assetId === 'wall_stone') raw = buildWallMesh(obj);
    else if (obj.assetId === 'fence_timber') raw = buildTimberFenceMesh(obj);
    else if (obj.assetId === 'gate_orchard') raw = buildGateMesh(obj);
    else if (obj.assetId === 'gate_timber') raw = buildTimberGateMesh(obj);
    else if (obj.assetId === 'bed_vegetable' || obj.assetId === 'bed_flowers' || obj.assetId === 'patch_pumpkin') {
      raw = buildRaisedBedMesh(obj);
    } else if (obj.assetId === 'bed_mushroom') raw = buildMushroomBedMesh(obj);
    else if (obj.assetId === 'trough_water') raw = buildWaterTroughMesh(obj);
    else if (obj.assetId === 'hay_bale') raw = buildHayBaleMesh(obj);
    else if (obj.assetId === 'trellis_vine') raw = buildTrellisVineMesh(obj);
    else if (obj.assetId === 'crate_apples') raw = buildCrateMesh(obj);
    else if (obj.assetId === 'barrel_wine') raw = buildWineBarrelMesh(obj);
    else if (obj.assetId === 'bridge_stone') {
      raw = buildBridgeMesh(obj, 'base');
      cached.set(`${obj.id}__front`, buildBridgeMesh(obj, 'front'));
    } else if (obj.assetId === 'bridge_timber') {
      raw = buildTimberBridgeMesh(obj, 'base');
      cached.set(`${obj.id}__front`, buildTimberBridgeMesh(obj, 'front'));
    } else if (obj.assetId === 'well_stone') raw = buildWellMesh(obj);
    else if (obj.assetId === 'cart_wooden') raw = buildCartMesh(obj);
    else if (obj.assetId === 'dock_creek') {
      raw = buildDockMesh(obj, 'base');
      const frontRaw = buildDockMesh(obj, 'front');
      if (frontRaw.faces && frontRaw.faces.length > 0) {
        cached.set(`${obj.id}__front`, frontRaw);
      }
    } else if (obj.assetId === 'farmstand_timber') raw = buildFarmstandMesh(obj);
    if (raw) cached.set(obj.id, raw);
  }
  rawStructureCache.set(parcel, cached);
  return cached;
}

function buildFinalizedStructures(parcel, vp, isObjVisible, market) {
  const rawMeshes = getRawStructures(parcel);
  const meshes = new Map();
  for (const obj of parcel.objects) {
    const raw = rawMeshes.get(obj.id);
    if (!raw) continue;
    if (isObjVisible && !isObjVisible(obj)) continue;
    const live = market && obj.assetId === 'farmstand_timber'
      ? getStockedStandMesh(raw, obj, market.goods, market.stock)
      : raw;
    meshes.set(obj.id, finalizeMesh(live, vp));
    for (const suffix of ['__front', '__post0', '__post1']) {
      const partKey = `${obj.id}${suffix}`;
      const rawPart = rawMeshes.get(partKey);
      if (rawPart) meshes.set(partKey, finalizeMesh(rawPart, vp));
    }
  }
  return meshes;
}

const FARMER_THOUGHTS = {
  any: [
    'Tea soon?', 'Nice breeze today', 'Good day for a walk', 'Love this quiet',
    'Could eat a whole pie', 'My boots are muddy', 'Wonder what’s in the woods',
    'Almost break time', 'Fresh air feels good', 'What a sky…', 'Need to check the stand',
    'Heard a songbird', 'Warm cup of cider later', 'Smells like pine',
    'Did I latch the gate?', 'Bread’s probably cooling', 'Creek sounds loud today',
    'Good dirt this year', 'Might read a chapter later', 'That cloud looks like a sheep',
    'Forgot my other hat', 'Hope the neighbors stop by', 'Nice to stretch my legs',
  ],
  rain: [
    'Smells like rain…', 'Puddles everywhere', 'Good day for tea', 'Hope the crops love this',
    'My socks are damp', 'Love the sound of rain', 'Glad I brought a coat', 'Mud up to my ankles',
  ],
  storm: [
    'Big clouds rolling in', 'Better finish up quick', 'Hear that thunder?', 'Wind’s picking up',
  ],
  snow: [
    'Snow’s coming down', 'Cold nose today', 'Cozy fire later', 'Crunch, crunch…',
    'Need thicker mittens', 'Everything’s so quiet', 'Hot cocoa sounds right', 'Breath’s like steam',
  ],
  blossoms: [
    'Petals everywhere', 'Like snow, only warm', 'Smells so sweet out here', 'Caught one on my hat',
  ],
  golden: [
    'Love this light', 'Long shadows already', 'Golden hour…', 'Sky’s turning peach',
    'Best part of the day', 'Supper won’t be long',
  ],
  night: [
    'So many stars', 'Heard an owl', 'Quiet out here', 'Almost bedtime',
    'Cool night air', 'Lantern’s nice and warm', 'Crickets are singing',
  ],
  spring: [
    'Flowers are blooming', 'Bees are busy', 'Spring air!', 'Everything’s waking up',
    'Green shoots everywhere', 'Mud season again',
  ],
  summer: [
    'Warm sun on my back', 'Frogs are loud today', 'Good swimming weather', 'Long sweet afternoon',
    'Lemonade later', 'Shade feels good',
  ],
  autumn: [
    'Crisp air today', 'Leaves are turning', 'Smells like apples', 'Sweater weather',
    'Harvest’s coming along', 'Cider season!',
  ],
  winter: [
    'Short days now', 'Frost on the fence', 'Stove’s gonna feel good', 'Quiet winter woods',
  ],
  tired: [
    'My feet could use a rest', 'Need a sit-down soon', 'Long day already', 'Yawn…',
    'Bench is calling my name', 'One more chore, then tea', 'Heavy boots today',
  ],
  energetic: [
    'Feeling spry today!', 'Could walk for miles', 'Good sleep last night', 'Ready for anything',
  ],
  joyful: [
    'What a good day', 'Feeling lucky out here', 'Hard to beat this', 'Everything’s clicking today',
  ],
  lowMood: [
    'One little job at a time', 'Bit of a slow day', 'Could use a quiet minute', 'Deep breath…',
  ],
  hardWorking: [
    'Plenty to get done', 'Keep up the pace', 'Stand won’t stock itself', 'Let’s make it count',
  ],
  laidBack: [
    'No rush today', 'Take it easy…', 'Plenty of time', 'Nice and slow',
  ],
  shy: [
    'Nice having a quiet corner', 'Peace and quiet', 'Just me and the trees',
  ],
  outgoing: [
    'Wonder who’s at the square', 'Hope someone stops to chat', 'Love a busy farm',
  ],
  funny: [
    'Got a new joke for lunch', 'Wait till they hear this one', 'That chicken’s eyeing me',
  ],
  outing: [
    'Glad I came out here', 'Peaceful spot', 'Could stay all afternoon', 'Smells like moss',
    'Best hideaway on the farm', 'Listen to those leaves',
  ],
  carrying: [
    'Heavy basket!', 'Fresh for the stand', 'Almost there', 'Good haul today',
    'Someone’s gonna love these', 'Don’t trip now…',
  ],
  chores: [
    'Good yield this round', 'Animals look happy', 'Hands in the soil', 'Almost filled the crate',
  ],
};

function drawFarmerThoughtBubble(ctx, sx, sy, scale, farmer, idx, st, { timeSec, season, weather, night, lighting, member }) {
  const period = 26;
  const duration = 4.8;
  const offset = ((farmer?.phase || 0) * 11.3 + idx * 8.7) % period;
  const shifted = timeSec + offset;
  const phase = ((shifted % period) + period) % period;
  if (phase > duration) return;
  const cycle = Math.floor(shifted / period);

  const contextual = [];
  const add = (key) => { if (FARMER_THOUGHTS[key]) contextual.push(...FARMER_THOUGHTS[key]); };
  add(season);
  if (weather === 'storm') add('storm');
  else if (weather === 'rain') add('rain');
  else if (weather === 'snow') add('snow');
  else if (weather === 'blossoms') add('blossoms');
  if (night) add('night');
  else if (lighting === 'golden') add('golden');
  if (st.outing) add('outing');
  if (st.carryingGood) add('carrying');
  if (['harvesting', 'barn_chores', 'feeding_chickens', 'tending_animals'].includes(st.state)) add('chores');
  if (member) {
    if (member.energy < 42) add('tired');
    else if (member.energy > 78) add('energetic');
    if (member.happiness >= 76) add('joyful');
    else if (member.happiness <= 40) add('lowMood');
    const t = member.temperament;
    if (t) {
      if (t.work >= 68) add('hardWorking');
      else if (t.work <= 38) add('laidBack');
      if (t.shy >= 65) add('shy');
      else if (t.shy <= 32) add('outgoing');
      if (t.funny >= 65) add('funny');
    }
  }
  const pool = [...contextual, ...contextual, ...FARMER_THOUGHTS.any];
  const hash = Math.abs(cycle * 37 + idx * 17 + Math.round((farmer?.phase || 0) * 53));
  const text = pool[hash % pool.length];

  const fade = phase < 0.55 ? phase / 0.55 : phase > duration - 0.7 ? (duration - phase) / 0.7 : 1;
  const alpha = Math.max(0, Math.min(1, fade)) * (st.opacity ?? 1) * 0.94;
  if (alpha < 0.04) return;

  const fontSize = Math.max(9.2, Math.min(11.2, scale * 0.28));
  const bob = Math.sin(timeSec * 2.4 + idx * 1.9) * scale * 0.03;
  const bx = sx;
  const by = sy - scale * 1.62 + bob;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `italic 600 ${fontSize.toFixed(1)}px ui-sans-serif, system-ui, sans-serif`;
  const bw = ctx.measureText(text).width + 14;
  const bh = fontSize + 8;

  // Two tiny trailing thought-bubble circles leading down toward the farmer
  ctx.fillStyle = night ? 'rgba(246, 242, 232, 0.92)' : 'rgba(255, 253, 247, 0.94)';
  ctx.strokeStyle = night ? 'rgba(48, 72, 58, 0.45)' : 'rgba(48, 92, 62, 0.30)';
  ctx.lineWidth = 1.1;
  for (const [dx, dy, r] of [[-2.5, bh * 0.5 + 3.5, 2.3], [-5.2, bh * 0.5 + 7.2, 1.4]]) {
    ctx.beginPath();
    ctx.arc(bx + dx, by + dy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.shadowColor = 'rgba(18, 34, 24, 0.14)';
  ctx.shadowBlur = 5;
  ctx.shadowOffsetY = 1.5;
  ctx.beginPath();
  ctx.roundRect(bx - bw * 0.5, by - bh * 0.5, bw, bh, bh * 0.5);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.stroke();

  ctx.fillStyle = '#263e2c';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, bx, by + 0.5);
  ctx.restore();
}

export function renderIllustratedView(canvas, parcel, options = {}) {
  // Live frames are already simulated. A gallery/export may need its own sample.
  // Both halves of a light transition always paint the *same* actors.
  if (!options.frame) {
    const still = evaluateFarmFrame({ ...parcel }, options.timeSec ?? 0, { ...options, ignoreStorage: true });
    options = { ...options, frame: still };
  }
  // Seamless synchronized daylight crossfade (e.g. Day <-> Golden <-> Moonlit over ~0.72s):
  // renders both lighting states at the exact same animation timestamp so moving farmers,
  // animals, water, clouds, window glows, stars & fireflies dissolve smoothly with zero ghosting!
  if (
    options.lightingFrom &&
    options.lightingFrom !== options.lighting &&
    typeof options.lightingBlend === 'number' &&
    options.lightingBlend < 0.995 &&
    options.width === undefined &&
    !options.isFadePass
  ) {
    // Frame 0 (blend ≈ 0): draw previous lighting cleanly with zero 1-frame flash!
    if (options.lightingBlend <= 0.005) {
      renderIllustratedView(canvas, parcel, {
        ...options,
        lighting: options.lightingFrom,
        lightingFrom: null,
        lightingBlend: 1,
        isFadePass: true,
      });
      return;
    }
    renderIllustratedView(canvas, parcel, { ...options, lightingFrom: null, lightingBlend: 1 });
    const cssW = canvas.clientWidth || 1200;
    const cssH = canvas.clientHeight || 675;
    const dpr = canvas.width / Math.max(1, cssW);
    lightFadeCanvas = getFarmOffscreen(lightFadeCanvas, canvas.width, canvas.height);
    renderIllustratedView(lightFadeCanvas, parcel, {
      ...options,
      lighting: options.lightingFrom,
      lightingFrom: null,
      lightingBlend: 1,
      isFadePass: true,
      width: cssW,
      height: cssH,
      dpr,
    });
    const dCtx = canvas.getContext('2d');
    dCtx.save();
    dCtx.setTransform(1, 0, 0, 1, 0, 0);
    dCtx.globalAlpha = Math.max(0, Math.min(1, 1 - options.lightingBlend));
    dCtx.drawImage(lightFadeCanvas, 0, 0);
    dCtx.restore();
    return;
  }

  const {
    lighting = 'day',
    season = 'summer',
    weather = 'clear',
    phenology = null,
    activeEvent = null,
    timeSec = 0,
    zoom = 1,
    panU = 0,
    panV = 0,
    pixelArt = false,
    lowPoly3D = true,
    floraTrial = false,
    frame, market, quiet = false,
    newYearsRollover = false,
    economyPopups = null,
    isFadePass = false,
    width: overrideW,
    height: overrideH,
    dpr: overrideDpr,
  } = options;
  const night = lighting === 'moonlit';
  const {
    worldHours, activeIceHole, skatingActive, barnAnimals, petStates, petPoops: activePoops,
    farmerStates, farmerSquareDancers, villagers, burglarState,
  } = frame;
  const pal = getSeasonalPalette(lighting, season, phenology);
  const phenoKey = `${phenology ? (phenology.blossomActive ? 1 : 0) : 'm'}${
    phenology && phenology.snowOnRoofs ? 1 : 0
  }${phenology && phenology.seasonProgress !== undefined ? `p${Math.round(phenology.seasonProgress * 8)}` : ''}${
    activeEvent ? `:${activeEvent.id}` : ''
  }${skatingActive ? ':sk' : ''}${quiet ? ':quiet' : ''}:${market?.version ?? ''}`;

  const displayCtx = canvas.getContext('2d');
  const dpr = overrideDpr ?? (window.devicePixelRatio || 1);
  const cssW = overrideW ?? (canvas.clientWidth || 1200);
  const cssH = overrideH ?? (canvas.clientHeight || 675);
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  displayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  displayCtx.globalAlpha = 1;
  displayCtx.globalCompositeOperation = 'source-over';

  const clampedZoom = Math.max(1, Math.min(4.5, zoom));
  const isExport = !isFadePass && (overrideW !== undefined || overrideH !== undefined);
  const showLabels = !quiet && !isExport;

  const baseVp = createIllustratedViewport(parcel.bounds, cssW, cssH, 1, 0, 0);
  const vp =
    clampedZoom === 1 && panU === 0 && panV === 0
      ? baseVp
      : createIllustratedViewport(parcel.bounds, cssW, cssH, clampedZoom, panU, panV);

  // In Pixel Art mode: step animation cleanly at 5fps so characters, water & trees click
  // like authentic sprite animation instead of shimmering across pixel boundaries at 60fps.
  const animTick = pixelArt ? Math.floor(timeSec * 5) : 0;
  const renderTimeSec = pixelArt ? animTick / 5 : timeSec;

  let ctx = displayCtx;
  let pixSize = 1;
  let pixW = 0;
  let pixH = 0;
  let hiW = 0;
  let hiH = 0;
  let phaseX = 0;
  let phaseY = 0;

  if (pixelArt) {
    // True crisp Stardew-grade ~19 px/m native world pixel density across ALL zooms:
    // 1× overview -> crisp 1:1 cel-shaded 16-bit map (ZERO outline crunch!)
    // 2× gameplay -> 2px crisp Stardew pixels; 3.5× close-up -> 3px razor-sharp detailed pixels!
    pixSize = clampedZoom <= 1.25 && !isExport ? 1 : Math.max(2, Math.round(vp.scale / 19.5));
    hiW = Math.max(64, Math.ceil(cssW));
    hiH = Math.max(48, Math.ceil(cssH));
    if (pixSize <= 1) {
      pixW = hiW;
      pixH = hiH;
      phaseX = 0;
      phaseY = 0;
    } else {
      phaseX = ((vp.originX % pixSize) + pixSize) % pixSize;
      phaseY = ((vp.originY % pixSize) + pixSize) % pixSize;
      pixW = Math.ceil(hiW / pixSize) + 2;
      pixH = Math.ceil(hiH / pixSize) + 2;
    }

    const cacheKey = `${parcel.seed}|${lighting}|${season}|${weather}|${phenoKey}|${cssW}|${cssH}|${pixSize}|${clampedZoom.toFixed(4)}|${panU.toFixed(4)}|${panV.toFixed(4)}|${animTick}|${floraTrial || ''}|${lowPoly3D ? 'lp' : ''}`;
    if (!isExport && !isFadePass && farmPixelOutCanvas && farmPixelCacheKey === cacheKey) {
      displayCtx.save();
      displayCtx.imageSmoothingEnabled = false;
      const drawX = pixSize <= 1 ? 0 : phaseX - pixSize;
      const drawY = pixSize <= 1 ? 0 : phaseY - pixSize;
      displayCtx.drawImage(
        farmPixelOutCanvas,
        0,
        0,
        pixW,
        pixH,
        drawX,
        drawY,
        pixW * pixSize,
        pixH * pixSize
      );
      displayCtx.restore();
      return;
    }

    farmPixelHiCanvas = getFarmOffscreen(farmPixelHiCanvas, hiW, hiH);
    ctx = farmPixelHiCanvas.getContext('2d', { willReadFrequently: true });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // 1. Cached meadow + paths layer (crisp high-res nearest-neighbor in Pixel Art — zero zoom blur!)
  const terrainDpr = pixelArt
    ? Math.min(3.5, Math.max(2, Math.ceil(clampedZoom)))
    : Math.min(Math.max(dpr, 2), 2.5);
  const ground = getTerrainLayer(parcel, cssW, cssH, terrainDpr, lighting, pixelArt, season, lowPoly3D);
  const gPadX = ground.__padX || 0;
  const gPadY = ground.__padY || 0;
  const gFullW = ground.__fullW || cssW;
  const gFullH = ground.__fullH || cssH;
  if (pixelArt) ctx.imageSmoothingEnabled = false;
  if (clampedZoom === 1 && panU === 0 && panV === 0) {
    const scaleX = ground.width / gFullW;
    const scaleY = ground.height / gFullH;
    ctx.drawImage(ground, gPadX * scaleX, gPadY * scaleY, cssW * scaleX, cssH * scaleY, 0, 0, cssW, cssH);
  } else {
    // Seamless matching meadow backdrop (zero darker-color edge band even at extreme zoom/pan!)
    const fb = ctx.createLinearGradient(0, 0, cssW, cssH);
    fb.addColorStop(0, pal.meadowTop);
    fb.addColorStop(0.52, pal.meadowMid);
    fb.addColorStop(1, pal.meadowDeep);
    ctx.fillStyle = fb;
    ctx.fillRect(0, 0, cssW, cssH);
    const dx = vp.originX - baseVp.originX * clampedZoom - gPadX * clampedZoom;
    const dy = vp.originY - baseVp.originY * clampedZoom - gPadY * clampedZoom;
    const scaleX = ground.width / gFullW;
    const scaleY = ground.height / gFullH;
    // Compute exact visible intersection in ground-CSS coordinates [0..gFullW, 0..gFullH],
    // clamped strictly inside backing bitmap bounds so Safari/WebKit never drops a frame on 1e-13 overshoot.
    const visLeft = Math.max(0, -dx / clampedZoom);
    const visTop = Math.max(0, -dy / clampedZoom);
    const visRight = Math.min(gFullW, (cssW - dx) / clampedZoom);
    const visBottom = Math.min(gFullH, (cssH - dy) / clampedZoom);
    const sx = Math.max(0, Math.min(ground.width - 1, visLeft * scaleX));
    const sy = Math.max(0, Math.min(ground.height - 1, visTop * scaleY));
    const sw = Math.max(0, Math.min(ground.width - sx, (visRight - visLeft) * scaleX));
    const sh = Math.max(0, Math.min(ground.height - sy, (visBottom - visTop) * scaleY));
    if (sw > 0.5 && sh > 0.5) {
      ctx.drawImage(
        ground,
        sx,
        sy,
        sw,
        sh,
        dx + (sx / scaleX) * clampedZoom,
        dy + (sy / scaleY) * clampedZoom,
        (sw / scaleX) * clampedZoom,
        (sh / scaleY) * clampedZoom
      );
    }
  }
  if (pixelArt) ctx.imageSmoothingEnabled = true;

  // 1b & 2. Low-Poly 3D rolling meadow + grass tufts + faceted paths + chiseled river & pond (OR Classic smooth creek & pond!)
  const frozenBasin = parcel.pond?.kind === 'creek-basin' && (season === 'winter' || !!pal.snowy);
  if (lowPoly3D) {
    drawLowPolyTerrainFacets(ctx, parcel, vp, pal, lighting, renderTimeSec);
    drawLowPolyWoodlandTrails(ctx, parcel, vp, pal, lighting);
    drawLowPolyPaths(ctx, parcel, vp, pal, lighting);
    drawLowPolyRiver(ctx, parcel, vp, pal, renderTimeSec, lighting);
    drawLowPolyPond(ctx, parcel, vp, pal, renderTimeSec, lighting, {
      season,
      skatingActive: skatingActive && !activeIceHole,
      iceHole: activeIceHole,
    });
    // Render depth-sorted swimming Low-Poly 3D river ducks, geese & trailing baby ducklings!
    // Sorting back-to-front by cameraDepth ensures baby ducklings ALWAYS stay cleanly behind Mama Duck
    // (never drawing on top of her head/back when swimming toward the camera!).
    if (!frozenBasin && parcel.fauna?.ducks?.length) {
      const waterBirdDrawList = [];
      for (const bird of parcel.fauna.ducks) {
        const dState = evaluateDuckState(parcel.creek, bird, renderTimeSec);
        const [sx, sy] = vp.project([dState.pos[0], dState.pos[1], -0.26]);
        if (sx < -160 || sx > cssW + 160 || sy < -160 || sy > cssH + 160) continue;
        const vLen = Math.hypot(dState.vel[0], dState.vel[1]) || 1;
        const ux = dState.vel[0] / vLen;
        const uy = dState.vel[1] / vLen;
        const screenDx = 0.866 * ux - 0.5 * uy;
        const screenToward = 0.5 * ux + 0.866 * uy;
        const facing = screenDx >= -0.02 ? 1 : -1;
        const view = screenToward > 0.62 ? 'front' : screenToward < -0.62 ? 'back' : 'side';
        waterBirdDrawList.push({
          depth: cameraDepth([dState.pos[0], dState.pos[1], -0.26]),
          draw: () => {
            ctx.save();
            // Expanding double concentric hexagonal water ripples + subtle trailing V-wake behind Mama Duck!
            for (let ring = 0; ring < 2; ring++) {
              const rp = (renderTimeSec * 0.72 + bird.phase + ring * 0.5) % 1;
              const wr = Math.max(4.5, vp.scale * (0.34 + rp * 0.58));
              const aRing = (1 - rp) * (night ? 0.44 : 0.72);
              ctx.strokeStyle = night ? `rgba(175, 222, 248, ${aRing.toFixed(3)})` : `rgba(248, 253, 255, ${aRing.toFixed(3)})`;
              ctx.lineWidth = Math.max(0.85, vp.scale * 0.044);
              ctx.beginPath();
              for (let k = 0; k < 6; k++) {
                const a = (k / 6) * Math.PI * 2 + renderTimeSec * 0.35;
                const rx = sx + Math.cos(a) * wr;
                const ry = sy + Math.sin(a) * wr * 0.52;
                if (k === 0) ctx.moveTo(rx, ry);
                else ctx.lineTo(rx, ry);
              }
              ctx.closePath();
              ctx.stroke();
            }
            // Subtle trailing V-wake chevrons along the duck's travel direction
            const [wTailX, wTailY] = vp.project([dState.pos[0] - ux * 1.15, dState.pos[1] - uy * 1.15, -0.26]);
            const [wLftX, wLftY] = vp.project([dState.pos[0] - ux * 0.95 - uy * 0.48, dState.pos[1] - uy * 0.95 + ux * 0.48, -0.26]);
            const [wRgtX, wRgtY] = vp.project([dState.pos[0] - ux * 0.95 + uy * 0.48, dState.pos[1] - uy * 0.95 - ux * 0.48, -0.26]);
            ctx.strokeStyle = night ? 'rgba(175, 222, 248, 0.30)' : 'rgba(248, 253, 255, 0.52)';
            ctx.lineWidth = Math.max(0.9, vp.scale * 0.04);
            ctx.beginPath();
            ctx.moveTo(wLftX, wLftY);
            ctx.lineTo(sx, sy + vp.scale * 0.05);
            ctx.lineTo(wRgtX, wRgtY);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo((wLftX + wTailX) * 0.5, (wLftY + wTailY) * 0.5);
            ctx.lineTo(wTailX, wTailY);
            ctx.lineTo((wRgtX + wTailX) * 0.5, (wRgtY + wTailY) * 0.5);
            ctx.stroke();
            ctx.restore();
            drawLowPolyCreature(ctx, sx, sy, vp.scale * 1.18, pal, bird.assetId, {
              facing,
              view,
              variant: bird.variant,
              swimming: true,
              timeSec: renderTimeSec,
              phase: bird.phase,
              lighting,
            });
          },
        });
        // Trail cute bobbing Low-Poly 3D golden baby ducklings cleanly BEHIND Mama Duck's tail!
        const nBabies = bird.ducklings || 0;
        for (let b = 1; b <= nBabies; b++) {
          const lag = 0.65 + b * 0.85;
          const sway = Math.sin(renderTimeSec * 2.4 + bird.phase * 3 + b * 1.4) * 0.14;
          const bx = dState.pos[0] - ux * lag - uy * sway;
          const by = dState.pos[1] - uy * lag + ux * sway;
          const [bsx, bsy] = vp.project([bx, by, -0.24]);
          waterBirdDrawList.push({
            depth: cameraDepth([bx, by, -0.24]),
            draw: () => {
              // Tiny ripple ring around each paddling baby duckling
              const brp = (renderTimeSec * 0.9 + bird.phase + b * 0.31) % 1;
              const bwr = Math.max(2.6, vp.scale * (0.18 + brp * 0.28));
              ctx.save();
              ctx.strokeStyle = night
                ? `rgba(175, 222, 248, ${((1 - brp) * 0.36).toFixed(3)})`
                : `rgba(248, 253, 255, ${((1 - brp) * 0.58).toFixed(3)})`;
              ctx.lineWidth = Math.max(0.7, vp.scale * 0.032);
              ctx.beginPath();
              ctx.ellipse(bsx, bsy + vp.scale * 0.02, bwr, bwr * 0.52, 0, 0, Math.PI * 2);
              ctx.stroke();
              ctx.restore();
              drawLowPolyCreature(ctx, bsx, bsy, vp.scale * 1.04, pal, 'duckling', {
                facing,
                view,
                swimming: true,
                timeSec: renderTimeSec,
                phase: bird.phase + b * 0.6,
                lighting,
              });
            },
          });
        }
      }
      waterBirdDrawList.sort((a, b) => a.depth - b.depth);
      for (const item of waterBirdDrawList) item.draw();
    }
  } else {
    renderCreekWater(ctx, parcel, vp, pal, renderTimeSec, { season, lighting, activeEvent });
    renderMeadowPond(ctx, parcel, vp, pal, renderTimeSec, {
      season,
      lighting,
      skatingActive: skatingActive && !activeIceHole,
      iceHole: activeIceHole,
    });
    if (!frozenBasin) {
      renderWaterFauna(ctx, parcel, vp, pal, renderTimeSec, night);
    }
  }

  // Generous viewport cull bounds so zoomed-in frames never rasterize hundreds of huge off-screen
  // curves/shadows (prevents GPU canvas tile/path drops while keeping every visible edge 100% seamless)
  const isZoomed = clampedZoom > 1.02;
  const objMargin = Math.max(320, vp.scale * 11);
  const flowerMargin = Math.max(110, vp.scale * 3.2);
  const bridgeMidPt = [
    lerp(parcel.bridge.landingWest[0], parcel.bridge.landingEast[0], 0.5),
    lerp(parcel.bridge.landingWest[1], parcel.bridge.landingEast[1], 0.5),
  ];
  const inScreen = (sx, sy, m = objMargin) =>
    !isZoomed || (sx >= -m && sx <= cssW + m && sy >= -m && sy <= cssH + m);
  const isObjVisible = (obj) => {
    if (!isZoomed) return true;
    const pt =
      obj.assetId === 'bridge_stone' || obj.assetId === 'bridge_timber' ? bridgeMidPt : obj.position;
    const [sx, sy] = vp.projectGround(pt);
    return sx >= -objMargin && sx <= cssW + objMargin && sy >= -objMargin && sy <= cssH + objMargin;
  };

  // 3. Project all visible 3D constructed structures & signature landmarks
  const meshes = buildFinalizedStructures(parcel, vp, isObjVisible, market);

  // 4. Flat ground wildflowers + seasonal holiday meadow carpets (Rose Day roses, Blossom Fest petals!)
  for (const obj of parcel.objects) {
    if (obj.assetId !== 'wildflowers') continue;
    const [sx, sy] = vp.projectGround(obj.position);
    if (!inScreen(sx, sy, flowerMargin)) continue;
    if (lowPoly3D) {
      drawLowPolyNature(ctx, sx, sy, vp.scale, pal, obj, renderTimeSec, lighting);
    } else {
      drawWildflowers(ctx, sx, sy, vp.scale * (obj.scale ?? 1), pal, obj.id);
    }
  }
  if (activeEvent) {
    renderEventGroundScatter(ctx, parcel, activeEvent, vp, pal, lowPoly3D);
  }
  if ((weather === 'rain' || weather === 'storm') && season !== 'winter') {
    drawWaterRainRipples(ctx, parcel, vp, renderTimeSec, lowPoly3D, weather === 'storm');
  } else if (weather === 'clear' && season !== 'winter' && !frozenBasin) {
    drawClearWaterGlints(ctx, parcel, vp, renderTimeSec, lighting);
  }

  // 5. Unified directional ground shadows (parcel structures/trees + outer horizon forest!)
  const outerTrees = [...getOuterHorizonTrees(parcel), ...(parcel.woodland?.grove || [])];
  ctx.save();
  ctx.fillStyle = pal.shadow;
  for (const obj of outerTrees) {
    const s = vp.scale * (obj.scale ?? 1);
    const r = obj.assetId === 'tree_pine' ? 1.55 : 1.85;
    const [sx, sy] = vp.projectGround([obj.position[0] + r * 0.72, obj.position[1] + r * 0.34]);
    if (sx < -objMargin || sx > cssW + objMargin || sy < -objMargin || sy > cssH + objMargin) continue;
    ctx.beginPath();
    ctx.ellipse(sx, sy, r * s * 1.12, r * s * 0.56, 0.12, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const obj of parcel.objects) {
    const mesh = meshes.get(obj.id);
    if (mesh && mesh.shadowHull.length >= 3) {
      ctx.beginPath();
      mesh.shadowHull.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
      ctx.closePath();
      ctx.fill();
      continue;
    }
    if (
      obj.assetId === 'tree_oak' ||
      obj.assetId === 'tree_apple' ||
      obj.assetId === 'tree_willow' ||
      obj.assetId === 'tree_pine'
    ) {
      const s = vp.scale * (obj.scale ?? 1);
      const r = obj.assetId === 'tree_apple' ? 1.25 : obj.assetId === 'tree_pine' ? 1.55 : 1.85;
      const [sx, sy] = vp.projectGround([obj.position[0] + r * 0.72, obj.position[1] + r * 0.34]);
      if (!inScreen(sx, sy, objMargin)) continue;
      ctx.beginPath();
      ctx.ellipse(sx, sy, r * s * 1.12, r * s * 0.56, 0.12, 0, Math.PI * 2);
      ctx.fill();
    } else if (obj.assetId === 'shrub_meadow') {
      const s = vp.scale * (obj.scale ?? 1);
      const [sx, sy] = vp.projectGround([obj.position[0] + 0.45, obj.position[1] + 0.22]);
      if (!inScreen(sx, sy, flowerMargin)) continue;
      ctx.beginPath();
      ctx.ellipse(sx, sy, s * 0.88, s * 0.42, 0.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // 5b. Cozy Seasonal Details: floating spring petals / autumn leaves on the creek + winter snow footprints!
  if ((season === 'spring' || season === 'autumn') && parcel.creek?.centerline?.length >= 4) {
    const cl = parcel.creek.centerline;
    const isSpring = season === 'spring';
    const colors = isSpring ? ['#ffd1e2', '#ffaec9', '#fff0f5'] : ['#e89634', '#d65a2c', '#f2c44d'];
    ctx.save();
    for (let k = 0; k < 14; k++) {
      const u = (renderTimeSec * 0.028 + k / 14) % 1;
      const fIdx = u * (cl.length - 1);
      const i0 = Math.floor(fIdx);
      const i1 = Math.min(cl.length - 1, i0 + 1);
      const frac = fIdx - i0;
      const wx = cl[i0][0] + (cl[i1][0] - cl[i0][0]) * frac + Math.sin(renderTimeSec * 1.4 + k * 2.3) * 0.55;
      const wy = cl[i0][1] + (cl[i1][1] - cl[i0][1]) * frac + Math.cos(renderTimeSec * 1.1 + k * 1.7) * 0.35;
      const [px, py] = vp.projectGround([wx, wy]);
      if (!inScreen(px, py, flowerMargin)) continue;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(renderTimeSec * 0.9 + k * 1.3);
      const rx = Math.max(2.4, vp.scale * 0.16);
      const ry = Math.max(1.4, vp.scale * 0.095);
      ctx.globalAlpha = 0.88;
      // Faceted Low-Poly diamond leaf / petal drifting down the creek!
      ctx.fillStyle = colors[k % colors.length];
      ctx.beginPath();
      ctx.moveTo(-rx, 0);
      ctx.lineTo(0, -ry);
      ctx.lineTo(rx, 0);
      ctx.lineTo(0, ry);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = pal.ink || '#1d2b20';
      ctx.lineWidth = 0.7;
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  // 6. Camera-depth-sorted render pass (back-to-front: structures, foliage & land fauna)
  const bridgeMidDepth = cameraDepth([bridgeMidPt[0], bridgeMidPt[1], 0]);
  const bridgeFrontRailDepth = bridgeMidDepth + 0.95;
  // Keeps anyone walking on the bridge deck cleanly between the deck/back-rail and the front railing!
  const bridgeDeckSlotDepth = (pos) => {
    const rel = cameraDepth([pos[0], pos[1], (pos[2] || 0) + 0.4]) - bridgeMidDepth;
    return bridgeMidDepth + 0.50 + Math.max(-0.34, Math.min(0.34, rel * 0.12));
  };

  const cottageObj = (parcel.objects || []).find((o) => o.assetId === 'cottage_timber');
  const porchSortInfo = cottageObj?.position
    ? (() => {
        const cx = cottageObj.position[0];
        const cy = cottageObj.position[1];
        const ch = cottageObj.heading || 0;
        const cosH = Math.cos(ch);
        const sinH = Math.sin(ch);
        const porchFacing = headingTowardCamera(ch);
        const porchNear = porchFacing > PORCH_CAMERA_NEAR;
        const deckLocalY = 2.86;
        const deckX = cx - deckLocalY * sinH;
        const deckY = cy + deckLocalY * cosH;
        const deckDepth = cameraDepth([deckX, deckY, 0.35]);
        // When the porch faces us, keep cloth after sitters so hats don't paint through it.
        const roofDepth = porchFacing > 0.08 ? deckDepth + 1.15 : deckDepth + 0.35;
        const posts = [0, 1].flatMap((i) => {
          const postMesh = meshes.get(`${cottageObj.id}__post${i}`);
          if (!postMesh?.porchPostAnchor || !postMesh.porchPostLocal) return [];
          return [{
            lx: postMesh.porchPostLocal[0],
            ly: postMesh.porchPostLocal[1],
            depth: cameraDepth(postMesh.porchPostAnchor),
          }];
        });
        return { cx, cy, cosH, sinH, deckDepth, roofDepth, porchNear, porchFacing, posts };
      })()
    : null;
  const resolvePorchPersonDepth = (pos, rawDepth) => {
    if (!porchSortInfo || !pos) return rawDepth;
    const { cx, cy, cosH, sinH, deckDepth, porchFacing, posts, roofDepth } = porchSortInfo;
    const dx = pos[0] - cx;
    const dy = pos[1] - cy;
    const lx = dx * cosH + dy * sinH;
    const ly = -dx * sinH + dy * cosH;
    // Still slot people under the cloth when the porch is camera-side or camera-near.
    let depth = rawDepth;
    const onPorch = porchFacing > 0.08 && Math.abs(lx) <= 2.72 && ly >= 2.02 && ly <= 3.92;
    if (onPorch) {
      const rel = cameraDepth([pos[0], pos[1], (pos[2] || 0) + 0.4]) - deckDepth;
      depth = deckDepth + 0.22 + Math.max(-0.18, Math.min(0.18, rel * 0.14));
    }
    // A front post is its own sprite. Anyone on its camera side covers it;
    // anyone tucked behind it stays behind, even if the porch slot would say otherwise.
    const bodyDepth = cameraDepth([pos[0], pos[1], 0]);
    for (const post of posts || []) {
      if (Math.abs(lx - post.lx) > 0.78 || Math.abs(ly - post.ly) > 0.72) continue;
      if (bodyDepth >= post.depth - 0.02) depth = Math.max(depth, post.depth + 0.06);
      else depth = Math.min(depth, post.depth - 0.06);
    }
    if (onPorch && ly <= 3.55) depth = Math.min(depth, roofDepth - 0.08);
    return depth;
  };

  const drawables = [];
  for (const obj of outerTrees) {
    const [sx, sy] = vp.projectGround(obj.position);
    if (sx < -objMargin || sx > cssW + objMargin || sy < -objMargin || sy > cssH + objMargin) continue;
    drawables.push({ kind: 'object', obj, depth: cameraDepth([obj.position[0], obj.position[1], 0]) });
  }
  for (const obj of parcel.objects) {
    if (obj.assetId === 'wildflowers') continue;
    if (!isObjVisible(obj)) continue;
    let sortPt = [obj.position[0], obj.position[1], 0];
    if (obj.assetId === 'cottage_timber') {
      drawables.push({ kind: 'object', obj, depth: cameraDepth(sortPt) });
      const frontKey = `${obj.id}__front`;
      const porchMesh = meshes.get(frontKey);
      if (porchMesh) {
        drawables.push({
          kind: 'porchRoof',
          obj,
          meshKey: frontKey,
          depth: porchSortInfo?.roofDepth ?? cameraDepth(porchMesh.porchRoofAnchor || [obj.position[0], obj.position[1], 2.2]),
        });
      }
      for (let postIdx = 0; postIdx < 2; postIdx++) {
        const postKey = `${obj.id}__post${postIdx}`;
        const postMesh = meshes.get(postKey);
        if (!postMesh?.porchPostAnchor) continue;
        drawables.push({
          kind: 'porchPost',
          obj,
          meshKey: postKey,
          depth: cameraDepth(postMesh.porchPostAnchor),
        });
      }
      continue;
    }
    if (obj.assetId === 'bridge_stone' || obj.assetId === 'bridge_timber') {
      sortPt = [bridgeMidPt[0], bridgeMidPt[1], 0];
      drawables.push({ kind: 'object', obj, depth: bridgeMidDepth });
      const frontKey = `${obj.id}__front`;
      if (meshes.has(frontKey)) {
        drawables.push({ kind: 'bridgeFront', obj, meshKey: frontKey, depth: bridgeFrontRailDepth });
      }
      continue;
    }
    if (obj.assetId === 'dock_creek') {
      const benchDepth = cameraDepth(sortPt);
      drawables.push({ kind: 'object', obj, depth: benchDepth });
      const frontKey = `${obj.id}__front`;
      if (meshes.has(frontKey)) {
        drawables.push({ kind: 'benchFront', obj, meshKey: frontKey, depth: benchDepth + 0.55 });
      }
      continue;
    }
    drawables.push({ kind: 'object', obj, depth: cameraDepth(sortPt) });
  }
  (parcel.fauna?.livestock || []).forEach((aObj, idx) => {
    const lst = barnAnimals.states[idx] || evaluateLivestockState(aObj, parcel, renderTimeSec, idx);
    if (lst.visible === false || (lst.opacity ?? 1) <= 0.01) return;
    const [ax, ay] = vp.projectGround(lst.pos);
    if (!inScreen(ax, ay, flowerMargin)) return;
    drawables.push({
      kind: 'fauna',
      obj: aObj,
      state: lst,
      depth: cameraDepth([lst.pos[0], lst.pos[1], 0]),
    });
  });
  for (const pp of activePoops) {
    if (!pp || !pp.pos) continue;
    const [px, py] = vp.project(pp.pos);
    if (!inScreen(px, py, flowerMargin)) continue;
    const remHours = Math.max(0, (pp.expiresWorldHours ?? worldHours + 6) - worldHours);
    const fade = remHours < 0.25 ? Math.max(0.1, remHours / 0.25) : 1.0;
    drawables.push({
      kind: 'pet_poop',
      poop: pp,
      fade,
      depth: cameraDepth([pp.pos[0], pp.pos[1], 0]) - 0.12,
    });
  }
  const cottageSleepingPets = [];
  const barnSleepingPets = [];
  (parcel.fauna?.pets || []).forEach((pet, pIdx) => {
    const st = petStates[pIdx] || evaluatePetState(pet, renderTimeSec);
    if (st.state === 'sleeping' && st.indoors) {
      const icon = pet.assetId === 'cat_farm' ? '🐱' : '🐶';
      if (st.sleepShelter === 'barn') barnSleepingPets.push(icon);
      else cottageSleepingPets.push(icon);
    }
    if (st.visible === false || (st.opacity ?? 1) <= 0.01) return;
    const [px, py] = vp.project(st.pos);
    if (!inScreen(px, py, flowerMargin)) return;
    const pDepth = st.isBridge
      ? bridgeDeckSlotDepth(st.pos)
      : resolvePorchPersonDepth(st.pos, cameraDepth([st.pos[0], st.pos[1], st.pos[2]]));
    drawables.push({
      kind: 'pet',
      obj: pet,
      idx: pIdx,
      state: st,
      depth: pDepth,
    });
  });
  let farmerIndoors = false;
  const indoorsFarmers = [];
  const barnFarmers = [];
  const millFarmers = [];

  // Cute Swinging Blue Gate Animation: smoothly swings both gate leaves inward whenever a farmer or pet passes through!
  const gateObj = (parcel.objects || []).find(
    (o) => o.assetId === 'gate_timber' || o.assetId === 'gate_orchard'
  );
  if (gateObj && meshes.has(gateObj.id)) {
    const gx = gateObj.position[0];
    const gy = gateObj.position[1];
    let minGateDist = Infinity;
    for (const st of farmerStates) {
      if (!st || !st.visible || (st.opacity ?? 1) <= 0.05) continue;
      const d = Math.hypot(st.pos[0] - gx, st.pos[1] - gy);
      if (d < minGateDist) minGateDist = d;
    }
    for (const pst of petStates) {
      if (!pst || !pst.pos || pst.visible === false || (pst.opacity ?? 1) <= 0.05) continue;
      const d = Math.hypot(pst.pos[0] - gx, pst.pos[1] - gy);
      if (d < minGateDist) minGateDist = d;
    }
    const rawTarget =
      minGateDist <= 1.65
        ? 1
        : minGateDist >= 2.75
        ? 0
        : (() => {
            const u = (2.75 - minGateDist) / (2.75 - 1.65);
            return u * u * (3 - 2 * u);
          })();
    let gState = gateOpenCache.get(parcel);
    if (!gState || Math.abs(renderTimeSec - gState.lastTime) > 1.5) {
      gState = { openAmt: rawTarget, lastTime: renderTimeSec, latched: rawTarget < 0.1 };
      gateOpenCache.set(parcel, gState);
    } else {
      const gDt = Math.max(0, Math.min(0.12, renderTimeSec - gState.lastTime));
      gState.lastTime = renderTimeSec;
      const rate = rawTarget > gState.openAmt ? 4.2 : 2.4;
      gState.openAmt += (rawTarget - gState.openAmt) * Math.min(1, rate * gDt);
      if (Math.abs(gState.openAmt - rawTarget) < 0.005) gState.openAmt = rawTarget;
      // Only a fresh swing counts, not a second walker or a lighting redraw.
      if (gState.openAmt < 0.08) gState.latched = true;
      if (gState.latched && gState.openAmt >= 0.25) {
        gState.latched = false;
        options.onGateOpen?.(gateObj.position);
      }
    }
    if (gState.openAmt > 0.005) {
      const primaryArea = (parcel.farmAreas || []).find((fa) => fa.role === 'primary');
      let swingSign = -1;
      if (primaryArea?.center) {
        const dx = primaryArea.center[0] - gx;
        const dy = primaryArea.center[1] - gy;
        const gh = gateObj.heading || 0;
        const localY = -dx * Math.sin(gh) + dy * Math.cos(gh);
        swingSign = localY >= 0 ? 1 : -1;
      }
      const rawGate =
        gateObj.assetId === 'gate_timber'
          ? buildTimberGateMesh(gateObj, gState.openAmt, swingSign)
          : buildGateMesh(gateObj, gState.openAmt, swingSign);
      meshes.set(gateObj.id, finalizeMesh(rawGate, vp));
    }
  }
  const benchDockObj = (parcel.objects || []).find((o) => o.assetId === 'dock_creek');
  const benchHasFrontBackrest = Boolean(benchDockObj && meshes.has(`${benchDockObj.id}__front`));
  const benchSortInfo = benchDockObj?.position
    ? (() => {
        const bx = benchDockObj.position[0];
        const by = benchDockObj.position[1];
        const bh = benchDockObj.heading ?? 0;
        const cosNeg = Math.cos(-bh);
        const sinNeg = Math.sin(-bh);
        const cosP = Math.cos(bh);
        const sinP = Math.sin(bh);
        // Project TOWARD_CAMERA onto bench's local +X (2.12m span) and +Y (seat-forward toward river)
        const camDotX = cosP * TOWARD_CAMERA[0] + sinP * TOWARD_CAMERA[1];
        const camDotY = -sinP * TOWARD_CAMERA[0] + cosP * TOWARD_CAMERA[1];
        const baseDepth = cameraDepth([bx, by, 0]);
        return { bx, by, cosNeg, sinNeg, camDotX, camDotY, baseDepth };
      })()
    : null;
  // Exact 3D separating-plane depth resolver for the 2.12m × 0.66m oriented cedar bench:
  // - Never lets the bench pop in front of anyone standing/walking/sitting on its camera-facing side (even at the far end!)
  // - Always lets the bench cleanly hide anyone walking BEHIND it (even behind the camera-closer end!)
  // - Preserves monotonic relative depth ordering between multiple people near the bench!
  const resolveBenchPersonDepth = (pos, rawDepth, isSitting = false, isBenchTransition = false) => {
    if (!benchSortInfo || !pos) return rawDepth;
    const { bx, by, cosNeg, sinNeg, camDotX, camDotY, baseDepth } = benchSortInfo;
    const dx = pos[0] - bx;
    const dy = pos[1] - by;
    const lx = dx * cosNeg - dy * sinNeg;
    const ly = dx * sinNeg + dy * cosNeg;
    const mono = Math.max(-0.08, Math.min(0.08, (rawDepth - baseDepth) * 0.08));

    if (isSitting) {
      if (benchHasFrontBackrest) {
        // Back-facing bench: seated strictly IN FRONT of seat/legs (`baseDepth`) and BEHIND backrest (`baseDepth + 0.55`)
        const seatMono = Math.max(-0.14, Math.min(0.14, (rawDepth - baseDepth) * 0.14));
        return baseDepth + 0.28 + seatMono;
      }
      // Front-facing bench: seated strictly IN FRONT of the entire bench
      return Math.max(rawDepth, baseDepth + 0.14 + mono);
    }

    // Only adjust depth within the bench's screen-overlap neighborhood
    if (Math.abs(lx) > 2.45 || Math.abs(ly) > 2.25) return rawDepth;

    // Closest point along the bench's 2.12m centerline segment (`[-1.06, +1.06]`)
    const cx = Math.max(-1.06, Math.min(1.06, lx));
    const relDepth = (lx - cx) * camDotX + ly * camDotY;

    if (!benchHasFrontBackrest) {
      // Front-facing bench (`camDotY >= -0.07`, seat faces camera, backrest in back):
      // Anyone on the camera-facing side (in front of seat or stepping onto seat) is strictly IN FRONT of the bench;
      // anyone behind the backrest or past the far end (`relDepth < -0.02`) is strictly BEHIND so the bench hides them!
      const steppingInFront = isBenchTransition && Math.abs(lx) <= 1.25 && ly >= 0.0 && ly <= 1.25;
      if (steppingInFront || relDepth >= -0.02) {
        return Math.max(rawDepth, baseDepth + 0.14 + mono);
      }
      return Math.min(rawDepth, baseDepth - 0.12 + mono);
    }

    // Back-facing bench (`benchHasFrontBackrest === true`, `camDotY < -0.07`):
    // `base` (legs + seat) is at `baseDepth`, `benchFront` (backrest) is at `baseDepth + 0.55`.
    // Walking on the camera side of the backrest (`ly < -0.24` & `relDepth > 0.02`, or `relDepth > 0.08`):
    // strictly IN FRONT of the entire bench including the backrest!
    if ((ly < -0.24 && relDepth > 0.01) || relDepth > 0.08) {
      return Math.max(rawDepth, baseDepth + 0.65 + mono);
    }
    // Walking on the far / river side (`ly >= 0.0`, including walking up to sit down at `ly = 0.78 -> 0.36`):
    // strictly BEHIND the entire bench so nobody ever looks like they're walking ON TOP of the seat!
    return Math.min(rawDepth, baseDepth - 0.12 + mono);
  };
  if (benchSortInfo) {
    for (const d of drawables) {
      if ((d.kind === 'pet' || d.kind === 'fauna') && d.state?.pos && !d.state.isBridge) {
        d.depth = resolveBenchPersonDepth(d.state.pos, d.depth, false, false);
      }
    }
  }
  (parcel.farmers || []).forEach((fObj, idx) => {
    const st = farmerStates[idx];
    if (!st) return;
    if (st.state === 'indoors' || st.state === 'sleeping') {
      farmerIndoors = true;
      indoorsFarmers.push({
        name: fObj.shortName || fObj.name || 'Farmer',
        sleeping: st.state === 'sleeping',
      });
    } else if (st.state === 'inside_barn') {
      barnFarmers.push(fObj.shortName || fObj.name || 'Farmer');
    } else if (st.state === 'milling') {
      millFarmers.push(fObj.shortName || fObj.name || 'Farmer');
    }
    if (!st.visible || st.opacity <= 0.01) return;
    const [fx, fy] = vp.project(st.pos);
    if (!inScreen(fx, fy, objMargin)) return;
    let fDepth = st.isBridge
      ? bridgeDeckSlotDepth(st.pos)
      : resolvePorchPersonDepth(st.pos, cameraDepth([st.pos[0], st.pos[1], st.pos[2]]));
    if (benchSortInfo && !st.isBridge) {
      const isSit =
        st.state === 'bench_relaxing' || st.state === 'bench_reading' || st.state === 'bench_date';
      const isTrans = Boolean(st.benchDockPos) && (st.benchPhase === 'walk_to_bench' || st.benchPhase === 'walk_from_bench');
      fDepth = resolveBenchPersonDepth(st.pos, fDepth, isSit, isTrans);
    }
    drawables.push({
      kind: 'farmer',
      obj: fObj,
      idx,
      state: st,
      depth: fDepth,
    });
  });

  // Visiting Low-Poly 3D Townsfolk shopping at the Farm Stand & enjoying farm activities
  // (sitting on bench, fishing, petting dogs, or picnicking on open grass!)
  for (const vst of villagers) {
    const [vx, vy] = vp.project(vst.pos);
    if (!inScreen(vx, vy, objMargin)) continue;
    let vDepth = vst.isBridge
      ? bridgeDeckSlotDepth(vst.pos)
      : resolvePorchPersonDepth(vst.pos, cameraDepth([vst.pos[0], vst.pos[1], vst.pos[2]]));
    if (benchSortInfo && !vst.isBridge) {
      const isSit = vst.activity === 'bench' && vst.phase === 'sitting_bench';
      const isTrans =
        vst.activity === 'bench' &&
        (vst.phase === 'walking_to_activity' || vst.phase === 'walking_from_activity');
      vDepth = resolveBenchPersonDepth(vst.pos, vDepth, isSit, isTrans);
    }
    if (vst.picnicking && vst.picnicPos) {
      drawables.push({
        kind: 'picnic_blanket',
        pos: vst.picnicPos,
        depth: vDepth - 0.14,
      });
    }
    drawables.push({
      kind: 'villager',
      state: vst,
      depth: vDepth,
    });
  }

  // Romantic Lovers Meadow Picnic Blanket (appears while Lovers sit & share berries on a scenic meadow clearing!)
  const activeLoversPicnic = getActiveLoversPicnic(parcel);
  if (activeLoversPicnic && activeLoversPicnic.pos) {
    const [lpx, lpy] = vp.project(activeLoversPicnic.pos);
    if (inScreen(lpx, lpy, objMargin)) {
      drawables.push({
        kind: 'picnic_blanket',
        pos: activeLoversPicnic.pos,
        romantic: true,
        depth: cameraDepth([activeLoversPicnic.pos[0], activeLoversPicnic.pos[1], 0]) - 0.16,
      });
    }
  }

  // Rare nighttime Lovers stargaze blanket (indigo gingham + cocoa thermos under the stars!)
  const activeLoversStargaze = getActiveLoversStargaze(parcel);
  if (activeLoversStargaze && activeLoversStargaze.pos) {
    const [sgx, sgy] = vp.project(activeLoversStargaze.pos);
    if (inScreen(sgx, sgy, objMargin)) {
      drawables.push({
        kind: 'stargaze_blanket',
        pos: activeLoversStargaze.pos,
        depth: cameraDepth([activeLoversStargaze.pos[0], activeLoversStargaze.pos[1], 0]) - 0.16,
      });
    }
  }

  // Square cocoa lawn chairs under sippers (so nobody floats on the dance floor).
  const activeSquareCocoa = getActiveSquareCocoa(parcel);
  if (activeSquareCocoa?.chairs?.length) {
    for (const chair of activeSquareCocoa.chairs) {
      const [chx, chy] = vp.project(chair.pos);
      if (!inScreen(chx, chy, objMargin)) continue;
      drawables.push({
        kind: 'cocoa_chair',
        pos: chair.pos,
        heading: chair.heading || 0,
        depth: cameraDepth([chair.pos[0], chair.pos[1], 0]) - 0.12,
      });
    }
  }

  // Soft greenhouse smoke plume while friends linger after dark
  const activeSmoke = getActiveGreenhouseSmoke(parcel);
  if (activeSmoke && activeSmoke.pos) {
    const [smx, smy] = vp.project(activeSmoke.pos);
    if (inScreen(smx, smy, objMargin)) {
      drawables.push({
        kind: 'smoke_plume',
        pos: activeSmoke.pos,
        depth: cameraDepth([activeSmoke.pos[0], activeSmoke.pos[1], 0]) - 0.12,
      });
    }
  }

  // Nighttime Masked Burglar (dressed in all-black with bandit mask sneaking toward the Farm Stand!)
  if (burglarState && burglarState.visible) {
    const [bx, by] = vp.project(burglarState.pos);
    if (inScreen(bx, by, objMargin)) {
      let bDepth = burglarState.isBridge
        ? bridgeDeckSlotDepth(burglarState.pos)
        : cameraDepth([burglarState.pos[0], burglarState.pos[1], burglarState.pos[2]]);
      if (benchSortInfo && !burglarState.isBridge) {
        bDepth = resolveBenchPersonDepth(burglarState.pos, bDepth, false, false);
      }
      drawables.push({
        kind: 'villager',
        state: burglarState,
        depth: bDepth,
      });
    }
  }

  // Optional Farm Square corner lantern posts (y-sorted cleanly alongside farmers & villagers!)
  // When >= 3 people (farmers + villagers) are dancing in the Farm Square, lanterns turn multicolor like a party!
  const villagerSquareDancers = villagers.filter((v) => v && v.dancing).length;
  const totalSquareDancers = farmerSquareDancers + villagerSquareDancers;
  const partyLanterns = totalSquareDancers >= 3;
  const anySquareDancer = totalSquareDancers > 0 || villagers.some(
    (v) => v.activity === 'square_dance' && v.phase === 'walking_to_activity'
  );
  if (parcel.farmSquare?.lanternPosts?.length) {
    parcel.farmSquare.lanternPosts.forEach((lp, lpIdx) => {
      const [lx, ly] = vp.project([lp.position[0], lp.position[1], 0]);
      if (!inScreen(lx, ly, objMargin)) return;
      drawables.push({
        kind: 'square_lantern',
        pos: [lp.position[0], lp.position[1], 0],
        dancingActive: anySquareDancer,
        partyMode: partyLanterns,
        lanternIndex: lpIdx,
        depth: cameraDepth([lp.position[0], lp.position[1], 0]),
      });
    });
  }

  const eventBundle = activeEvent
    ? collectEventDrawables(parcel, activeEvent, vp, pal, renderTimeSec, night, lowPoly3D)
    : { drawables: [], lights: [] };
  for (const evItem of eventBundle.drawables) {
    drawables.push(evItem);
  }
  const woodlandBundle = collectWoodlandDrawables(parcel, vp, pal, {
    lighting, season, timeSec: renderTimeSec, farmerStates, lowPoly3D,
  });
  for (const wlItem of woodlandBundle.drawables) {
    drawables.push(wlItem);
  }

  // Persistent world-anchored winter snow footprints & pet pawprints (gently fading over 7.5s!)
  if (pal.snowy) {
    const snowWalkers = [];
    (parcel.farmers || []).forEach((fObj, idx) => {
      const st = farmerStates[idx];
      if (!st || !st.visible || st.opacity <= 0.25 || st.isBridge || st.state === 'skating' || st.state === 'ice_fishing') return;
      if (st.state === 'walking' || (st.strideAmp || 0) >= 0.2) {
        snowWalkers.push({ id: `f_${fObj.id || idx}`, pos: st.pos, kind: 'person' });
      }
    });
    for (const vst of villagers) {
      if (!vst || vst.isBridge || !vst.walking) continue;
      snowWalkers.push({ id: `v_${vst.visitKey || vst.villager?.id || 'v'}`, pos: vst.pos, kind: 'person' });
    }
    (parcel.fauna?.pets || []).forEach((pet, pIdx) => {
      const pst = petStates[pIdx];
      if (!pst || pst.visible === false || (pst.opacity ?? 1) <= 0.25 || pst.isBridge) return;
      if (pst.state === 'walking' || (pst.strideAmp || 0) >= 0.25) {
        snowWalkers.push({ id: `p_${pet.id || pIdx}`, pos: pst.pos, kind: 'pet' });
      }
    });
    updateAndDrawSnowFootprints(ctx, parcel, vp, renderTimeSec, snowWalkers, inScreen);
  }

  drawables.sort((a, b) => a.depth - b.depth);

  const selChar = showLabels && options.selectedCharacter;
  const hovChar = showLabels && options.hoveredCharacter;
  const drawSelectionRing = (sx, sy, isSelected, isPet = false) => {
    const pulse = 0.5 + 0.5 * Math.sin(renderTimeSec * 4.2);
    const baseRx = Math.max(isPet ? 7 : 9, vp.scale * (isPet ? 0.52 : 0.66));
    const rx = baseRx * (isSelected ? 1.0 + pulse * 0.08 : 0.96);
    const ry = rx * 0.54;
    ctx.save();
    if (isSelected) {
      const glow = ctx.createRadialGradient(sx, sy + 1, rx * 0.15, sx, sy + 1, rx * 1.45);
      glow.addColorStop(0, 'rgba(255, 232, 148, 0.34)');
      glow.addColorStop(0.65, 'rgba(255, 220, 120, 0.16)');
      glow.addColorStop(1, 'rgba(255, 220, 120, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.ellipse(sx, sy + 1, rx * 1.45, ry * 1.45, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = isSelected
      ? `rgba(255, 236, 152, ${(0.82 + pulse * 0.16).toFixed(3)})`
      : 'rgba(255, 248, 222, 0.62)';
    ctx.lineWidth = Math.max(1.4, vp.scale * (isSelected ? 0.095 : 0.07));
    ctx.beginPath();
    ctx.ellipse(sx, sy + 1, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    if (isSelected) {
      ctx.strokeStyle = 'rgba(42, 64, 46, 0.42)';
      ctx.lineWidth = Math.max(0.8, vp.scale * 0.036);
      ctx.beginPath();
      ctx.ellipse(sx, sy + 1, rx + 1.4, ry + 0.85, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  };

  const emissiveLights = [...eventBundle.lights, ...woodlandBundle.lights];
  for (const item of drawables) {
    if (item.kind === 'event') {
      item.draw(ctx);
      continue;
    }
    if (item.kind === 'pet_poop') {
      const pp = item.poop;
      const [px, py] = vp.project(pp.pos);
      if (lowPoly3D) {
        drawLowPolyPoop(ctx, px, py, vp.scale, pal, {
          size: pp.size ?? 1.0,
          timeSec: renderTimeSec,
          lighting,
          fade: item.fade ?? 1.0,
        });
      } else {
        drawPetPoop(ctx, px, py, vp.scale, pal, {
          size: pp.size ?? 1.0,
          timeSec: renderTimeSec,
          fade: item.fade ?? 1.0,
        });
      }
      continue;
    }
    if (item.kind === 'picnic_blanket') {
      const [px, py] = vp.project(item.pos);
      drawLowPolyPicnicBlanket(ctx, px, py, vp.scale, pal, { lighting, romantic: Boolean(item.romantic) });
      continue;
    }
    if (item.kind === 'stargaze_blanket') {
      const [px, py] = vp.project(item.pos);
      drawLowPolyStargazeBlanket(ctx, px, py, vp.scale, pal, { lighting, timeSec: renderTimeSec });
      continue;
    }
    if (item.kind === 'cocoa_chair') {
      const [px, py] = vp.project(item.pos);
      drawLowPolyLawnChair(ctx, px, py, vp.scale, pal, {
        lighting,
        heading: item.heading || 0,
      });
      continue;
    }
    if (item.kind === 'smoke_plume') {
      const [px, py] = vp.project(item.pos);
      drawLowPolySmokePlume(ctx, px, py, vp.scale, pal, { lighting, timeSec: renderTimeSec });
      continue;
    }
    if (item.kind === 'square_lantern') {
      const [lx, ly] = vp.project(item.pos);
      const res = drawLowPolyFarmSquareLantern(ctx, lx, ly, vp.scale, pal, {
        lighting,
        timeSec: renderTimeSec,
        dancingActive: item.dancingActive,
        partyMode: Boolean(item.partyMode),
        lanternIndex: item.lanternIndex ?? 0,
      });
      if (night && res?.lightPos && !item.partyMode) {
        emissiveLights.push([res.lightPos[0], res.lightPos[1]]);
      }
      continue;
    }
    if (item.kind === 'villager') {
      const vst = item.state;
      const [vx, vy] = vp.project(vst.pos);
      if (!vst.isBurglar) {
        const vKey = vst.visitKey || vst.villager?.id;
        const isSelV = selChar && selChar.kind === 'villager' && selChar.key === vKey;
        const isHovV = !isSelV && hovChar && hovChar.kind === 'villager' && hovChar.key === vKey;
        if (isSelV || isHovV) drawSelectionRing(vx, vy, isSelV, false);
      }
      drawLowPolyVillager(ctx, vx, vy, vp.scale, pal, vst, {
        quiet: !showLabels,
        lighting,
        timeSec: renderTimeSec,
        benchBackFacing: benchHasFrontBackrest,
      });
      if (vst.fishing && vst.bobberPos) {
        const bobberScreenPos = vp.project(vst.bobberPos);
        drawFishingRodAndBobber(ctx, vx, vy, vp.scale, pal, {
          facing: vst.facing,
          timeSec: renderTimeSec,
          bobberScreenPos,
          lowPoly3D,
        });
      }
      if (showLabels && vst.steppedInPoop) {
        const shakeX = Math.sin(renderTimeSec * 28) * vp.scale * 0.06;
        const bx = vx + shakeX;
        const by = vy - vp.scale * 1.48;
        const fontSize = Math.max(9.5, Math.min(12, vp.scale * 0.32));
        ctx.save();
        ctx.font = `800 ${fontSize.toFixed(1)}px ui-sans-serif, system-ui, sans-serif`;
        const lbl = '💢 Ugh! 💩';
        const bw = ctx.measureText(lbl).width + 11;
        const bh = fontSize + 6.5;
        ctx.fillStyle = '#fff1f0';
        ctx.strokeStyle = '#d62839';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(bx - bw * 0.5, by - bh * 0.5, bw, bh, bh * 0.5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#9e1b29';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(lbl, bx, by + 0.5);
        ctx.restore();
      }
      continue;
    }
    if (item.kind === 'farmer') {
      const f = item.obj;
      const st = item.state;
      const [sx, sy] = vp.project(st.pos);
      const isSelF = selChar && selChar.kind === 'farmer' && selChar.idx === item.idx;
      const isHovF = !isSelF && hovChar && hovChar.kind === 'farmer' && hovChar.idx === item.idx;
      if (isSelF || isHovF) drawSelectionRing(sx, sy, isSelF, false);
      const isAnyFishing = st.state === 'fishing' || st.state === 'ice_fishing';
      const bobberScreenPos = isAnyFishing && st.bobberPos ? vp.project(st.bobberPos) : null;
      if (lowPoly3D && !floraTrial) {
        const res = drawLowPolyFarmer(ctx, sx, sy, vp.scale, pal, f, st, {
          quiet: !showLabels,
          lighting,
          season,
          weather,
          timeSec: renderTimeSec,
          benchBackFacing: benchHasFrontBackrest,
        });
        if (isAnyFishing) {
          drawFishingRodAndBobber(ctx, sx, sy, vp.scale, pal, {
            facing: st.facing,
            timeSec: renderTimeSec,
            bobberScreenPos,
            nibbling: st.nibbling,
            catchingFish: st.catchingFish,
            fishPhase: st.fishPhase,
            lowPoly3D: true,
          });
        } else if (showLabels && (
          st.state === 'petting_pet' ||
          st.state === 'bench_relaxing' ||
          st.state === 'bench_reading' ||
          (st.state === 'bench_date' && st.benchDateLead !== false) ||
          st.state === 'porch_nightcap' ||
          st.state === 'day_cards' ||
          st.state === 'moonlit_cards' ||
          st.state === 'day_square_cocoa' ||
          st.state === 'square_cocoa' ||
          st.state === 'campfire_chat' ||
          st.state === 'birthday_star' ||
          st.state === 'birthday_cheer' ||
          (st.state === 'bouquet_give' && st.loversLead !== false) ||
          (st.state === 'lovers_picnic' && st.loversLead !== false) ||
          (st.state === 'lovers_stargaze' && st.loversLead !== false) ||
          st.state === 'chatting' ||
          st.state === 'joking' ||
          st.state === 'comforting' ||
          st.state === 'flirting' ||
          st.state === 'kissing' ||
          st.state === 'apologizing' ||
          st.state === 'heartbroken_shock' ||
          st.state === 'stepped_in_poop' ||
          st.state === 'stocking'
        )) {
          // Only paired hangouts (annotated before paint) get the chatting dots bubble.
          const emoteKind = st.hangoutChat ? 'chatting' : st.state;
          drawFarmerCozyEmote(ctx, sx, sy, vp.scale, pal, {
            kind: emoteKind,
            facing: st.facing,
            timeSec: renderTimeSec,
            phase: f.phase,
            opacity: st.opacity,
            petScreenPos: st.pettingPos ? vp.project(st.pettingPos) : null,
            partnerScreenPos: st.socialPartnerPos
              ? vp.project(st.socialPartnerPos)
              : st.benchPartnerPos
              ? vp.project(st.benchPartnerPos)
              : null,
          });
        } else if (
          st.state === 'harvesting' ||
          st.state === 'barn_chores' ||
          st.state === 'feeding_chickens' ||
          st.state === 'tending_animals' ||
          st.state === 'checking_wheel'
        ) {
          drawHarvestWorkProp(ctx, sx, sy, vp.scale, pal, {
            facing: st.facing,
            timeSec: renderTimeSec,
            phase: f.phase,
            opacity: st.opacity,
            state: st.state,
            harvestProgress: st.harvestProgress ?? st.dwellProgress ?? 0.5,
            harvestKind: st.harvestKind || f.standGoodRole || 'primary',
            crateKind: st.crateKind || f.crateKind,
            lowPoly3D: true,
          });
        } else if (st.poopDodged && showLabels) {
          // Funny brief sidestep relief pill when an alert farmer spots & dodges a fresh pet poop!
          const bob = Math.sin(renderTimeSec * 9.0) * vp.scale * 0.04;
          const bx = sx;
          const by = sy - vp.scale * 1.48 + bob;
          const fontSize = Math.max(9.0, Math.min(11.5, vp.scale * 0.3));
          ctx.save();
          ctx.font = `700 ${fontSize.toFixed(1)}px ui-sans-serif, system-ui, sans-serif`;
          const lbl = '👀 Phew!';
          const bw = ctx.measureText(lbl).width + 10;
          const bh = fontSize + 6;
          ctx.fillStyle = 'rgba(244, 252, 240, 0.95)';
          ctx.strokeStyle = 'rgba(66, 134, 72, 0.85)';
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.roundRect(bx - bw * 0.5, by - bh * 0.5, bw, bh, bh * 0.5);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#255c2e';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(lbl, bx, by + 0.5);
          ctx.restore();
        } else if (st.goingToBed && (st.opacity ?? 1) > 0.45 && showLabels) {
          // Subtle drifting crescent moon above farmers walking home at dusk
          const bob = Math.sin(renderTimeSec * 3.2 + (f.phase || 0) * 5) * vp.scale * 0.04;
          ctx.save();
          ctx.font = `${Math.max(10, Math.min(13, vp.scale * 0.34)).toFixed(1)}px ui-sans-serif, system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.globalAlpha = 0.88 * (st.opacity ?? 1);
          ctx.fillText('🌙', sx, sy - vp.scale * 1.52 + bob);
          ctx.restore();
        } else if (showLabels && (st.opacity ?? 1) > 0.55 && !st.burglarPopup) {
          drawFarmerThoughtBubble(ctx, sx, sy, vp.scale, f, item.idx, st, {
            timeSec: renderTimeSec, season, weather, night, lighting,
            member: frame?.voiceCrew?.[item.idx] || null,
          });
        }
        if (night && pal.emissiveStrength > 0 && st.opacity > 0.35 && res?.flame) {
          emissiveLights.push(res.flame);
        }
        continue;
      }
      if (floraTrial && f.assetId === 'farmer_flora_green') {
        const prof = st.profileAmt ?? 0.5;
        const headingDeg = st.backView ? 180 : prof > 0.42 ? (st.facing >= 0 ? 270 : 90) : 0;
        const res =
          floraTrial === 'flora-code'
            ? drawFloraPainterlyCode(ctx, sx, sy, vp.scale, pal, {
                headingDeg,
                variant: st.state === 'walking' ? 'walking' : 'idle',
                proportions: 'artazen',
                timeSec: renderTimeSec,
                lighting,
                walking: st.state === 'walking',
                walkCycle: st.walkCycle,
                strideAmp: st.strideAmp ?? 1,
                opacity: st.opacity,
                heightFactor: 1.54,
              })
            : floraTrial === 'flora-stack'
            ? (() => {
                const [baseSx, baseSy] = baseVp.project(st.pos);
                return drawFloraSpriteStack(ctx, sx, sy, vp.scale, pal, {
                  headingRad: st.screenHeading ?? ((headingDeg + 90) * Math.PI) / 180,
                  mode: 'stack',
                  lighting,
                  walking: st.state === 'walking',
                  walkCycle: st.walkCycle,
                  timeSec: renderTimeSec,
                  opacity: st.opacity,
                  heightFactor: 1.54,
                  outline: true,
                  walkerKey: isExport ? null : `${parcel.seed}:${f.id}:${pixelArt ? 'px' : 'il'}`,
                  worldScreenPos: [baseSx * (vp.scale / baseVp.scale), baseSy * (vp.scale / baseVp.scale)],
                });
              })()
            : floraTrial === 'flora-lowpoly'
            ? drawFloraLowPoly3D(ctx, sx, sy, vp.scale, pal, {
                headingRad: st.screenHeading ?? ((headingDeg + 90) * Math.PI) / 180,
                lighting,
                walking: st.state === 'walking',
                walkCycle: st.walkCycle,
                timeSec: renderTimeSec,
                opacity: st.opacity,
                bouncy: false,
                edged: false,
                heightFactor: 1.56,
              })
            : drawFloraPaintedTrial(ctx, sx, sy, vp.scale, pal, {
                headingDeg,
                variant: 'cardinal',
                timeSec: renderTimeSec,
                lighting,
                walking: st.state === 'walking',
                walkCycle: st.walkCycle,
                strideAmp: st.strideAmp ?? 1,
                opacity: st.opacity,
                heightFactor: 1.62,
              });
        if (night && pal.emissiveStrength > 0 && st.opacity > 0.35 && res?.flame) {
          emissiveLights.push(res.flame);
        }
        continue;
      }
      drawFarmer(ctx, sx, sy, vp.scale, pal, {
        assetId: f.assetId,
        facing: st.facing,
        backView: st.backView,
        profileAmt: st.profileAmt ?? 0.5,
        strideAmp: st.strideAmp ?? 1,
        skateLean: st.skateLean ?? 0,
        carryingGood: st.carryingGood || null,
        bobberScreenPos,
        nibbling: st.nibbling,
        catchingFish: st.catchingFish,
        fishPhase: st.fishPhase,
        variant: f.variant,
        tool: f.tool,
        crateKind: st.crateKind || f.crateKind,
        walkCycle: st.walkCycle,
        state: st.state,
        waving: Boolean(st.waving),
        harvestProgress: st.harvestProgress ?? st.dwellProgress ?? 0.5,
        harvestKind: st.harvestKind || f.standGoodRole || 'primary',
        season,
        weather,
        timeSec: renderTimeSec,
        phase: f.phase,
        night,
        opacity: st.opacity,
      });
      if (night && pal.emissiveStrength > 0 && st.opacity > 0.35) {
        emissiveLights.push([sx + st.facing * vp.scale * 0.28, sy - vp.scale * 0.42]);
      }
      continue;
    }
    if (item.kind === 'pet') {
      const pet = item.obj;
      const st = item.state;
      const [sx, sy] = vp.project(st.pos);
      const isSelP = selChar && selChar.kind === 'pet' && selChar.idx === item.idx;
      const isHovP = !isSelP && hovChar && hovChar.kind === 'pet' && hovChar.idx === item.idx;
      if (isSelP || isHovP) drawSelectionRing(sx, sy, isSelP, true);
      const opts = {
        facing: st.facing,
        view: st.view || 'side',
        headingRad: st.headingRad,
        strideAmp: st.strideAmp ?? 1,
        variant: pet.variant,
        walkCycle: st.walkCycle,
        state: st.state,
        happyGlow: st.happyGlow ?? 0,
        timeSec: renderTimeSec,
        phase: pet.phase,
        night,
      };
      const petAlpha = st.opacity ?? 1;
      if (petAlpha < 0.99) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, petAlpha));
      }
      if (lowPoly3D) {
        drawLowPolyCreature(ctx, sx, sy, vp.scale, pal, pet.assetId, { ...opts, lighting });
        // Lingering subtle happy heart above a recently petted cat or dog!
        if ((st.happyGlow ?? 0) > 0.15 && st.state !== 'being_petted') {
          const hp = ((renderTimeSec * 0.55 + (pet.phase || 0) * 4) % 1);
          if (hp < 0.65) {
            const a = Math.sin((hp / 0.65) * Math.PI) * Math.min(1, st.happyGlow) * 0.85;
            const u = vp.scale * 0.056;
            const hx = sx + Math.sin(hp * 7) * u * 1.4;
            const hy = sy - u * (11.5 + hp * 7.5);
            const s = u * 0.92;
            ctx.save();
            ctx.translate(hx, hy);
            ctx.globalAlpha = a * petAlpha;
            ctx.fillStyle = '#ff84a8';
            ctx.strokeStyle = pal.ink || '#1d2b20';
            ctx.lineWidth = Math.max(0.5, u * 0.25);
            ctx.beginPath();
            ctx.moveTo(0, s);
            ctx.lineTo(-s * 1.1, -s * 0.15);
            ctx.lineTo(-s * 0.58, -s * 0.92);
            ctx.lineTo(0, -s * 0.3);
            ctx.lineTo(s * 0.58, -s * 0.92);
            ctx.lineTo(s * 1.1, -s * 0.15);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }
        }
      } else if (pet.assetId === 'dog_farm') drawDog(ctx, sx, sy, vp.scale, pal, opts);
      else if (pet.assetId === 'cat_farm') drawCat(ctx, sx, sy, vp.scale, pal, opts);
      if (petAlpha < 0.99) {
        ctx.restore();
      }
      continue;
    }
    if (item.kind === 'fauna') {
      const a = item.obj;
      const lst = item.state;
      const [sx, sy] = vp.projectGround(lst.pos);
      const opts = {
        facing: lst.facing,
        view: lst.view,
        headingRad: lst.headingRad,
        roamingState: lst.roamingState,
        walkCycle: lst.walkCycle,
        variant: a.variant,
        timeSec: renderTimeSec,
        phase: a.phase,
        night,
      };
      const alpha = lst.opacity ?? 1;
      if (alpha < 0.99) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      }
      if (lowPoly3D) {
        drawLowPolyCreature(ctx, sx, sy, vp.scale, pal, a.assetId, { ...opts, lighting });
      } else if (a.assetId === 'sheep_meadow') drawSheep(ctx, sx, sy, vp.scale, pal, opts);
      else if (a.assetId === 'goat_meadow') drawGoat(ctx, sx, sy, vp.scale, pal, opts);
      else if (a.assetId === 'hen_barnyard') drawHen(ctx, sx, sy, vp.scale, pal, opts);
      else if (a.assetId === 'cow_dairy') drawCow(ctx, sx, sy, vp.scale, pal, opts);
      else if (a.assetId === 'pig_meadow') drawPig(ctx, sx, sy, vp.scale, pal, opts);
      else if (a.assetId === 'goose_white') drawGoose(ctx, sx, sy, vp.scale, pal, opts);
      else if (a.assetId === 'rabbit_cottontail') drawRabbit(ctx, sx, sy, vp.scale, pal, opts);
      if (alpha < 0.99) {
        ctx.restore();
      }
      continue;
    }

    if (item.kind === 'bridgeFront' || item.kind === 'benchFront' || item.kind === 'porchRoof' || item.kind === 'porchPost') {
      const frontMesh = meshes.get(item.meshKey);
      if (frontMesh) {
        drawProjectedMesh(ctx, frontMesh, vp, pal, night, renderTimeSec, false, lowPoly3D);
        if (pal.emissiveStrength > 0 && frontMesh.lights.length) {
          for (const l of frontMesh.lights) emissiveLights.push(vp.project(l));
        }
      }
      continue;
    }

    const obj = item.obj;
    const mesh = meshes.get(obj.id);
    if (mesh) {
      const buildingActive =
        (obj.id === 'cottage_main' && farmerIndoors) ||
        (obj.assetId === 'barn_timber' && (barnFarmers.length > 0 || barnAnimals.shelteredCount > 0)) ||
        (obj.assetId === 'watermill_stone' && millFarmers.length > 0);
      drawProjectedMesh(ctx, mesh, vp, pal, night, renderTimeSec, buildingActive, lowPoly3D);
      if (
        obj.assetId === 'bed_vegetable' ||
        obj.assetId === 'bed_flowers' ||
        obj.assetId === 'trellis_vine' ||
        obj.assetId === 'bed_mushroom' ||
        obj.assetId === 'patch_pumpkin'
      ) {
        if (lowPoly3D) {
          drawLowPolyBedCrops(ctx, obj, vp, pal, renderTimeSec, lighting, market?.crops?.[obj.id]);
        } else {
          drawBedCrops(ctx, obj, vp, pal, renderTimeSec, phenology);
        }
      }
      if (pal.emissiveStrength > 0 && mesh.lights.length) {
        for (const l of mesh.lights) emissiveLights.push(vp.project(l));
      }
      continue;
    }

    const [sx, sy] = vp.projectGround(obj.position);
    const s = vp.scale * (obj.scale ?? 1);
    if (lowPoly3D) {
      if (
        obj.assetId === 'tree_oak' ||
        obj.assetId === 'tree_pine' ||
        obj.assetId === 'tree_apple' ||
        obj.assetId === 'tree_willow'
      ) {
        drawLowPolyTree(ctx, sx, sy, vp.scale, pal, obj, renderTimeSec, lighting, market?.crops?.[obj.id]);
      } else if (
        obj.assetId === 'shrub_meadow' ||
        obj.assetId === 'rock_mossy' ||
        obj.assetId === 'reeds_cluster'
      ) {
        drawLowPolyNature(ctx, sx, sy, vp.scale, pal, obj, renderTimeSec, lighting);
      }
    } else if (obj.assetId === 'tree_oak') {
      drawOakTree(ctx, sx, sy, s * 1.38, pal, `${parcel.seed}:${obj.id}`, obj.variant);
    } else if (obj.assetId === 'tree_pine') {
      drawPineTree(ctx, sx, sy, s * 1.35, pal, `${parcel.seed}:${obj.id}`, obj.variant);
    } else if (obj.assetId === 'tree_apple') {
      drawAppleTree(ctx, sx, sy, s * 1.18, pal, `${parcel.seed}:${obj.id}`, obj.variant);
    } else if (obj.assetId === 'tree_willow') {
      drawWillowTree(ctx, sx, sy, s * 1.32, pal, `${parcel.seed}:${obj.id}`);
    } else if (obj.assetId === 'shrub_meadow') {
      drawShrub(ctx, sx, sy, s * 0.92, pal, obj.variant);
    } else if (obj.assetId === 'rock_mossy') {
      drawMossyRock(ctx, sx, sy, s * 0.95, pal, obj.variant);
    } else if (obj.assetId === 'reeds_cluster') {
      drawReeds(ctx, sx, sy, s * 1.05, pal, renderTimeSec, obj.position[0] + obj.position[1]);
    }
  }

  // 7. Atmosphere, drifting cloud shadows, pollinators, weather, rare events, emissives & vignette
  renderAtmosphere(ctx, parcel, vp, pal, {
    lighting,
    season,
    weather,
    timeSec: renderTimeSec,
    emissiveLights,
    pixelArt,
    weatherMicro: options.weatherMicro || null,
  });
  if (activeEvent) {
    renderEventAtmosphere(ctx, parcel, activeEvent, vp, pal, {
      lighting,
      timeSec: renderTimeSec,
      pixelArt,
      lowPoly3D,
    });
  }
  if (newYearsRollover) {
    renderNewYearsRolloverFireworks(ctx, vp, renderTimeSec);
  }
  // Cozy world-anchored "Inside House" badge above the farmhouse cottage whenever farmers or pets are resting/sleeping indoors!
  if ((indoorsFarmers.length > 0 || cottageSleepingPets.length > 0) && showLabels) {
    const cottage = parcel.objects?.find((o) => o.id === 'cottage_main');
    if (cottage?.position) {
      const allSleeping =
        (indoorsFarmers.length === 0 || indoorsFarmers.every((f) => f.sleeping)) &&
        (indoorsFarmers.some((f) => f.sleeping) || cottageSleepingPets.length > 0);
      const bob = Math.sin(renderTimeSec * 2.1) * 2.2;
      const [hx, hy] = vp.project([cottage.position[0], cottage.position[1], 5.15]);
      const namesTxt = indoorsFarmers.map((f) => f.name).join(', ');
      const petIcons = cottageSleepingPets.join('');
      const bodyTxt = namesTxt && petIcons ? `${namesTxt} · ${petIcons}` : namesTxt || petIcons;
      const label = allSleeping ? `🏠 💤 ${bodyTxt}` : `🏠 ☕ ${bodyTxt}`;
      const fontSize = Math.max(10.5, Math.min(13, vp.scale * 0.36));

      ctx.save();
      ctx.font = `700 ${fontSize.toFixed(1)}px ui-sans-serif, system-ui, sans-serif`;
      const tw = ctx.measureText(label).width;
      const padX = 8.5;
      const bw = tw + padX * 2;
      const bh = fontSize + 8;
      const bx = hx - bw * 0.5;
      const by = hy - bh - 4 + bob;

      // Soft shadow & crisp rounded pill
      ctx.shadowColor = 'rgba(16, 26, 20, 0.24)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = allSleeping ? 'rgba(26, 36, 62, 0.90)' : 'rgba(255, 251, 240, 0.94)';
      ctx.strokeStyle = allSleeping ? 'rgba(245, 214, 128, 0.85)' : 'rgba(62, 114, 76, 0.65)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, bh * 0.5);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.stroke();

      // Tiny speech pointer down toward the cottage roof
      ctx.fillStyle = allSleeping ? 'rgba(26, 36, 62, 0.90)' : 'rgba(255, 251, 240, 0.94)';
      ctx.beginPath();
      ctx.moveTo(hx - 4.5, by + bh - 0.5);
      ctx.lineTo(hx + 4.5, by + bh - 0.5);
      ctx.lineTo(hx, by + bh + 5);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = allSleeping ? '#fff3c4' : '#24452e';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, hx, by + bh * 0.52);

      // Gentle drifting Zzz letters rising above the sleeping cottage!
      if (allSleeping) {
        for (let zi = 0; zi < 3; zi++) {
          const zp = (renderTimeSec * 0.42 + zi * 0.33) % 1;
          const zx = hx + bw * 0.35 + Math.sin(zp * Math.PI * 2 + zi) * 5 + zp * 8;
          const zy = by - 3 - zp * 22;
          ctx.globalAlpha = Math.sin(zp * Math.PI) * 0.9;
          ctx.fillStyle = '#ffe99c';
          ctx.font = `800 ${(9 + zi * 1.6).toFixed(1)}px ui-sans-serif, system-ui, sans-serif`;
          ctx.fillText(zi === 2 ? 'Z' : 'z', zx, zy);
        }
      }
      ctx.restore();
    }
  }
  // Cozy world-anchored status pill above the Timber Barn when a farmer, barn pets, or sheltered animals are inside!
  if ((barnFarmers.length > 0 || barnAnimals.shelteredCount > 0 || barnSleepingPets.length > 0) && showLabels) {
    const barn = parcel.objects?.find((o) => o.assetId === 'barn_timber');
    if (barn?.position) {
      const bob = Math.sin(renderTimeSec * 2.0 + 1.1) * 2.0;
      const [hx, hy] = vp.project([barn.position[0], barn.position[1], 5.65]);
      const animalIcon = barnAnimals.shelteredHens > 0 ? '🐔' : '🐾';
      const barnPetIcons = barnSleepingPets.join('');
      const parts = [];
      if (barnFarmers.length > 0) parts.push(`🌾 ${barnFarmers.join(', ')}`);
      if (barnPetIcons) parts.push(`💤 ${barnPetIcons}`);
      if (barnAnimals.shelteredCount > 0) parts.push(`${animalIcon} ${barnAnimals.shelteredCount}`);
      const label =
        parts.length === 1 && barnAnimals.shelteredCount > 0 && !barnPetIcons && barnFarmers.length === 0
          ? `🏚 ${animalIcon} ${barnAnimals.shelteredCount} inside`
          : `🏚 ${parts.join(' · ')}`;
      const fontSize = Math.max(10.2, Math.min(12.5, vp.scale * 0.34));
      ctx.save();
      ctx.font = `700 ${fontSize.toFixed(1)}px ui-sans-serif, system-ui, sans-serif`;
      const tw = ctx.measureText(label).width;
      const padX = 8.0;
      const bw = tw + padX * 2;
      const bh = fontSize + 7.5;
      const bx = hx - bw * 0.5;
      const by = hy - bh - 4 + bob;
      ctx.shadowColor = 'rgba(16, 26, 20, 0.22)';
      ctx.shadowBlur = 5;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = night ? 'rgba(42, 32, 24, 0.90)' : 'rgba(255, 249, 236, 0.92)';
      ctx.strokeStyle = night ? 'rgba(245, 206, 118, 0.80)' : 'rgba(154, 98, 46, 0.62)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, bh * 0.5);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.stroke();
      ctx.fillStyle = night ? '#ffeec0' : '#523418';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, hx, by + bh * 0.52);

      // Gentle drifting Zzz letters rising above the Timber Barn when pets are curled up asleep inside at night!
      if (barnSleepingPets.length > 0) {
        for (let zi = 0; zi < 3; zi++) {
          const zp = (renderTimeSec * 0.4 + zi * 0.33 + 0.18) % 1;
          const zx = hx + bw * 0.34 + Math.sin(zp * Math.PI * 2 + zi) * 4.5 + zp * 7.5;
          const zy = by - 3 - zp * 20;
          ctx.globalAlpha = Math.sin(zp * Math.PI) * 0.88;
          ctx.fillStyle = '#ffe99c';
          ctx.font = `800 ${(8.8 + zi * 1.5).toFixed(1)}px ui-sans-serif, system-ui, sans-serif`;
          ctx.fillText(zi === 2 ? 'Z' : 'z', zx, zy);
        }
      }
      ctx.restore();
    }
  }
  // Cozy world-anchored status pill above the Stone Watermill when a farmer is actively milling flour!
  if (millFarmers.length > 0 && showLabels) {
    const mill = parcel.objects?.find((o) => o.assetId === 'watermill_stone');
    if (mill?.position) {
      const bob = Math.sin(renderTimeSec * 2.3 + 2.2) * 2.0;
      const [hx, hy] = vp.project([mill.position[0], mill.position[1], 5.35]);
      const label = `⚙️ 🌾 ${millFarmers.join(', ')} milling`;
      const fontSize = Math.max(10.2, Math.min(12.5, vp.scale * 0.34));
      ctx.save();
      ctx.font = `700 ${fontSize.toFixed(1)}px ui-sans-serif, system-ui, sans-serif`;
      const tw = ctx.measureText(label).width;
      const padX = 8.0;
      const bw = tw + padX * 2;
      const bh = fontSize + 7.5;
      const bx = hx - bw * 0.5;
      const by = hy - bh - 4 + bob;
      ctx.shadowColor = 'rgba(16, 26, 20, 0.22)';
      ctx.shadowBlur = 5;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = night ? 'rgba(28, 38, 52, 0.90)' : 'rgba(252, 249, 240, 0.93)';
      ctx.strokeStyle = night ? 'rgba(244, 214, 132, 0.82)' : 'rgba(72, 108, 134, 0.65)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, bh * 0.5);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.stroke();
      ctx.fillStyle = night ? '#fff2c2' : '#263d4f';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, hx, by + bh * 0.52);
      ctx.restore();
    }
  }
  if (economyPopups && economyPopups.length && showLabels) {
    ctx.save();
    const visiblePops = economyPopups.filter((p) => {
      const a = renderTimeSec - p.bornAt;
      return a >= -0.05 && a <= 3.1;
    });
    visiblePops.forEach((pop, popIdx) => {
      const age = Math.max(0, renderTimeSec - pop.bornAt);
      const p = age / 3.1;
      const alpha = p < 0.12 ? p / 0.12 : Math.max(0, 1 - (p - 0.62) / 0.38);
      const [px, py] = vp.project(pop.worldPos || [0, 0, 3.2]);
      const rise = p * 34 + (visiblePops.length - 1 - popIdx) * 22;
      const fontSize = Math.max(10.5, Math.min(13, vp.scale * 0.36));
      ctx.globalAlpha = alpha * 0.92;
      ctx.font = `700 ${fontSize.toFixed(1)}px ui-sans-serif, system-ui, sans-serif`;
      const tw = ctx.measureText(pop.text).width;
      const padX = 6.5;
      const bw = tw + padX * 2;
      const bh = fontSize + 7;
      const bx = px - bw * 0.5;
      const by = py - rise - bh;

      // Subtle translucent floating pill so world popups never shout over the landscape
      const rawBg = pop.bg || 'rgba(255, 252, 244, 0.54)';
      const softBg = rawBg.replace(/rgba\(([^)]+),\s*0\.[789]\d*\)/, 'rgba($1, 0.54)');
      ctx.shadowColor = 'rgba(20, 34, 24, 0.10)';
      ctx.shadowBlur = 3;
      ctx.shadowOffsetY = 1;
      ctx.fillStyle = softBg;
      ctx.strokeStyle =
        pop.kind === 'sale'
          ? 'rgba(186, 128, 22, 0.36)'
          : pop.kind === 'happiness'
            ? 'rgba(34, 138, 68, 0.38)'
            : 'rgba(60, 102, 74, 0.28)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, bh * 0.5);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.stroke();

      ctx.fillStyle = pop.color || '#245232';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pop.text, px, by + bh * 0.52);
    });
    ctx.restore();
  }

  // 8. World-locked Stardew Pixel Art blit (zero AA blur, zero outline crunch at 1×, zero pan swim!)
  if (pixelArt) {
    const outCanvas = isExport
      ? getFarmOffscreen(null, pixW, pixH)
      : (farmPixelOutCanvas = getFarmOffscreen(farmPixelOutCanvas, pixW, pixH));
    const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
    const samplePhaseX = pixSize <= 1 ? 0 : phaseX - pixSize;
    const samplePhaseY = pixSize <= 1 ? 0 : phaseY - pixSize;
    const worldCellOffsetX = -Math.floor(vp.originX / pixSize);
    const worldCellOffsetY = -Math.floor(vp.originY / pixSize);
    renderStardewPixelBuffer(ctx, hiW, hiH, outCtx, pixW, pixH, {
      cellPx: pixSize,
      phaseX: samplePhaseX,
      phaseY: samplePhaseY,
      worldCellOffsetX,
      worldCellOffsetY,
      lighting,
      season,
    });
    if (!isExport && !isFadePass) {
      farmPixelCacheKey = `${parcel.seed}|${lighting}|${season}|${weather}|${phenoKey}|${cssW}|${cssH}|${pixSize}|${clampedZoom.toFixed(4)}|${panU.toFixed(4)}|${panV.toFixed(4)}|${animTick}|${floraTrial || ''}|${lowPoly3D ? 'lp' : ''}`;
    }
    displayCtx.save();
    displayCtx.imageSmoothingEnabled = false;
    displayCtx.drawImage(
      outCanvas,
      0,
      0,
      pixW,
      pixH,
      samplePhaseX,
      samplePhaseY,
      pixW * pixSize,
      pixH * pixSize
    );
    displayCtx.restore();
  }
}
