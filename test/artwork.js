// node test/artwork.js — deterministic Canvas command checks, no DOM or rasterizer.
import assert from 'node:assert/strict';
import { cameraDepth, createIllustratedViewport } from '../src/core/camera.js';
import { BONUS_GOODS, FARM_GOODS_CATALOG, FISH_GOOD, HONEY_GOOD } from '../src/core/economy.js';
import { getSeasonalPalette, harvestColors, PALETTES, SEASONS } from '../src/render/palette.js';
import {
  drawLowPolyBedCrops, drawLowPolyFarmer, drawLowPolyPond, drawLowPolyRiver,
  drawLowPolyTerrainFacets, drawLowPolyTree,
} from '../src/render/lowPolyWorld.js';
import {
  buildFarmstandMesh, drawProjectedMesh, finalizeMesh, getStockedStandMesh,
} from '../src/render/projection3d.js';

const vp = createIllustratedViewport({ minX: -32, minY: -21, maxX: 32, maxY: 21 }, 1360, 760);
const pal = PALETTES.day;

function frame(draw) {
  const paths = [], strokes = [], translations = [], stack = [];
  let path = [];
  const point = (...coords) => {
    assert.ok(coords.every(Number.isFinite), 'non-finite geometry');
    path.push(...coords);
  };
  const ctx = {
    globalAlpha: 1,
    save() { stack.push([this.fillStyle, this.globalAlpha]); },
    restore() { [this.fillStyle, this.globalAlpha] = stack.pop(); },
    beginPath() { path = []; },
    moveTo: point, lineTo: point, ellipse: point,
    closePath() {},
    stroke() {
      strokes.push({ color: this.strokeStyle, width: this.lineWidth, alpha: this.globalAlpha, path });
    },
    translate(x, y) { translations.push([x, y]); },
    fill() {
      assert.doesNotMatch(this.fillStyle, /NaN|undefined/);
      assert.ok(this.globalAlpha >= 0 && this.globalAlpha <= 1);
      paths.push([this.fillStyle, this.globalAlpha, path]);
    },
  };
  const result = draw(ctx);
  assert.equal(stack.length, 0);
  assert.ok(paths.length > 0);
  return { paths, strokes, translations, result };
}

for (const light of Object.keys(PALETTES)) {
  assert.equal(getSeasonalPalette(light), PALETTES[light]);
  for (const season of SEASONS) {
    const early = getSeasonalPalette(light, season, { seasonProgress: 0.2 });
    assert.equal(early, getSeasonalPalette(light, season, { seasonProgress: 0.24 }));
    assert.notDeepEqual(early.oak, getSeasonalPalette(light, season, { seasonProgress: 0.8 }).oak);
    assert.deepEqual(harvestColors(early, 'apples'), PALETTES[light].apples);
  }
}

const centerline = Array.from({ length: 17 }, (_, i) => [i - 8, -10]);
const parcel = {
  seed: 'artwork',
  creek: { centerline, leftBank: centerline.map(([x]) => [x, -12]), rightBank: centerline.map(([x]) => [x, -8]) },
  pond: { center: [0, 0], rx: 3, ry: 3, outline: [[-3, -3], [3, -3], [3, 3], [-3, 3]] },
};
let projections = 0;
const view = { ...vp, projectGround(p) { projections++; return vp.projectGround(p); } };
const meadow = (light, time) => frame(ctx =>
  drawLowPolyTerrainFacets(ctx, parcel, view, PALETTES[light], light, time)
).strokes[0];
const mesh = meadow('day', 0);
assert.ok(projections > 0);
assert.equal(mesh.color, pal.ink);
assert.ok(mesh.alpha > 0 && mesh.alpha < 0.2 && mesh.width > 0 && mesh.width <= 1.05);
const edges = new Set();
for (let i = 0; i < mesh.path.length; i += 4) {
  const [x, y, u, v] = mesh.path.slice(i, i + 4);
  edges.add([`${x},${y}`, `${u},${v}`].sort().join(':'));
}
assert.ok(edges.size > 100, 'missing meadow triangles');
assert.equal(edges.size * 4, mesh.path.length, 'shared edges should be drawn only once');
projections = 0;
assert.deepEqual(meadow('golden', 1).path, mesh.path, 'the grass mesh should not drift');
assert.equal(projections, 0, 'changing time or light should reuse the meadow projection');
for (const water of [drawLowPolyRiver, drawLowPolyPond]) {
  const draw = t => frame(ctx => water(ctx, parcel, vp, pal, t));
  assert.notDeepEqual(draw(0), draw(1), 'water should still move');
}

const crops = { bed_vegetable: 4, bed_flowers: 4, bed_mushroom: 4, patch_pumpkin: 2, trellis_vine: 1, tree_apple: 1 };
for (const [assetId, variants] of Object.entries(crops)) {
  for (let variant = 0; variant < variants; variant++) {
    const obj = { id: `${assetId}-${variant}`, assetId, variant, position: [0, 0, 0], heading: 0.7 };
    const draw = (...crop) => frame(ctx => assetId === 'tree_apple'
      ? drawLowPolyTree(ctx, 200, 240, vp.scale, pal, obj, 0, 'day', ...crop)
      : drawLowPolyBedCrops(ctx, obj, vp, pal, 0, 'day', ...crop)).paths;
    assert.deepEqual(draw(), draw(null), `preview: ${obj.id}`);
    const stages = [[0, 0], [0.45, 0], [1, 1], [1, 0.5], [1, 0]];
    const frames = stages.map(([growth, fullness]) => draw({ growth, fullness }));
    assert.equal(new Set(frames.map(paths => JSON.stringify(paths))).size, stages.length, obj.id);
    assert.deepEqual(draw({ growth: 1, fullness: 0.5 }), frames[3], `stable harvest slots: ${obj.id}`);
    if (assetId === 'tree_apple') {
      assert.ok(frames[2].length > frames[3].length && frames[3].length > frames[4].length);
    }
  }
}

const goods = [...Object.values(FARM_GOODS_CATALOG), ...Object.values(BONUS_GOODS), HONEY_GOOD, FISH_GOOD];
for (const heading of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
  const obj = { id: 'stand', heading, position: [3, 2, 0], crateKind: 'apples', withHoney: true };
  const raw = buildFarmstandMesh(obj);
  const preview = JSON.stringify(raw);
  const stock = {};
  const live = () => getStockedStandMesh(raw, obj, goods, stock);
  assert.deepEqual(live().cargoItems, []);
  for (const good of goods) {
    stock[good.id] = 2;
    const mesh = live();
    assert.equal(live(), mesh);
    assert.equal(mesh.faces, raw.faces);
    assert.ok(mesh.cargoUnderAwning && !mesh.visibleFaces);
    assert.ok(harvestColors(pal, good.crateKind)?.length >= 2, good.id);
    assert.equal(mesh.cargoItems.length, 2);
    assert.ok(mesh.cargoItems.every(item => item.goodId === good.id && item.crateKind === good.crateKind));
    const rendered = frame(ctx => drawProjectedMesh(ctx, finalizeMesh(mesh, vp), vp, pal, false, 0, false, true));
    const order = [...mesh.cargoItems].sort((a, b) => cameraDepth(a.pt) - cameraDepth(b.pt));
    assert.deepEqual(rendered.translations, order.map(item => vp.project(item.pt)));
    stock[good.id] = 0;
  }
  const mixed = goods.slice(-6);
  for (const good of mixed) stock[good.id] = 30;
  const full = live();
  assert.equal(full.cargoItems.length, 12);
  assert.deepEqual(new Set(full.cargoItems.map(item => item.goodId)), new Set(mixed.map(g => g.id)));
  for (const good of mixed) stock[good.id] = 0;
  assert.deepEqual(live().cargoItems, []);
  assert.equal(full.cargoItems.length, 12);
  assert.equal(JSON.stringify(raw), preview);
}

for (const assetId of ['farmer_milo_meadows', 'farmer_flora_green']) {
  const pose = (st, crateKind = 'wine', lighting = 'day') =>
    frame(ctx => drawLowPolyFarmer(ctx, 100, 200, vp.scale, PALETTES[lighting], { assetId, crateKind },
      { screenHeading: 0.4, pos: [0, 0, 0], ...st }, { timeSec: 0.8, lighting }));
  const exchange = (socialKind, socialLead, socialProgress) => pose({
    state: 'chatting', socialPartnerPos: [1, 0, 0], socialKind, socialLead, socialProgress,
  }).paths;
  assert.notDeepEqual(exchange('snack_share', true, 0.3), exchange('chore_help', true, 0.3));
  for (const kind of ['snack_share', 'chore_help']) {
    const giver = kind === 'snack_share';
    // Same pose at full extension: only the transferred prop changes owner.
    const count = (lead, p) => exchange(kind, lead, p).length;
    assert.ok(count(giver, 0.49) > count(!giver, 0.49));
    assert.ok(count(giver, 0.50) < count(!giver, 0.50));
    assert.notDeepEqual(exchange(kind, false, 0.25), exchange(kind, false, 0.78));
  }
  const sky = {
    state: 'lovers_stargaze', screenHeading: Math.PI * 0.5, holdingHands: true, socialPartnerPos: [1, 0, 0],
  };
  assert.notDeepEqual(
    pose({ ...sky, loversLead: true }).paths,
    pose({ ...sky, screenHeading: -Math.PI * 0.5, loversLead: true }).paths
  );
  const harvest = { state: 'harvesting', crateKind: 'apples' };
  assert.notDeepEqual(pose(harvest), pose({ ...harvest, crateKind: 'produce' }));
  const walk = { state: 'walking', strideAmp: 0.9, walkCycle: 0.8 };
  assert.deepEqual(pose(walk).paths, pose({ ...walk, moodExpress: 'sing' }).paths);
  assert.notDeepEqual(pose(walk).paths, pose({ state: 'yielding', waving: true }).paths);
  const carry = { state: 'walking', carryingGood: 'primary', crateKind: 'fish', strideAmp: 0.9 };
  const night = pose(carry, 'wine', 'moonlit');
  assert.equal(night.result.flame, null);
  assert.deepEqual(night, pose(carry, 'eggs', 'moonlit'));
  assert.notDeepEqual(night, pose({ ...carry, crateKind: 'eggs' }, 'wine', 'moonlit'));
  const drop = { ...carry, state: 'stocking', strideAmp: 0, handingOff: true, handoffReach: 1 };
  assert.notDeepEqual(pose(drop), pose({ ...drop, handoffReach: 0.2 }));
  assert.ok(pose(drop).paths.length > pose({ ...drop, handoffComplete: true }).paths.length);
}

console.log('Artwork checks passed: seasons, meadow, water, crop stages, stock, friendship and deliveries.');
