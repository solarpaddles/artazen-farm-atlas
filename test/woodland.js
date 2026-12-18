import assert from 'node:assert/strict';
import { createIllustratedViewport } from '../src/core/camera.js';
import { dist2, pointInBounds, pointInConvexPoly, pointToPolylineDist } from '../src/core/geometry.js';
import { generateParcel, SHOWCASE_SEEDS } from '../src/generator/parcel.js';
import { isPointInPond, isPointInWater } from '../src/generator/validate.js';
import { getSeasonalPalette } from '../src/render/palette.js';
import { collectWoodlandDrawables } from '../src/render/woodland.js';

const EXPECTED_NAMES = {
  clearing: 'Hidden Clearing',
  oak: 'Old Oak',
  morels: 'Mushroom Hollow',
  fireflies: 'Firefly Grove',
  lookout: 'Lookout',
  camp: 'Woodland Campsite',
  log: 'Fallen Log',
  bend: 'Secret Fishing Bend',
};

const seeds = [...Object.keys(SHOWCASE_SEEDS), 'ALDER-11', 'CEDAR-73', 'HAZEL-42', 'LINDEN-09', 'MEADOW-55'];
const seenTypes = new Set();

function mockCtx() {
  const grad = { addColorStop() {} };
  return new Proxy({
    createRadialGradient: () => grad,
    createLinearGradient: () => grad,
  }, {
    get(target, prop) {
      return prop in target ? target[prop] : () => {};
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  });
}

for (const seed of seeds) {
  const parcel = generateParcel(seed);
  const repeat = generateParcel(seed);
  assert.deepEqual(parcel.woodland, repeat.woodland, `${seed}: woodland must be deterministic`);

  const sites = parcel.woodland?.sites;
  assert.ok(Array.isArray(sites) && sites.length >= 4 && sites.length <= 6,
    `${seed}: expected 4-6 woodland sites, got ${sites?.length}`);

  const ids = new Set();
  for (const site of sites) {
    assert.ok(EXPECTED_NAMES[site.id], `${seed}: unexpected site id ${site.id}`);
    assert.equal(site.name, EXPECTED_NAMES[site.id], `${seed}: wrong name for ${site.id}`);
    assert.ok(!ids.has(site.id), `${seed}: duplicate site id ${site.id}`);
    ids.add(site.id);
    seenTypes.add(site.id);

    const [x, y] = site.pos;
    assert.ok(pointInBounds(site.pos, parcel.bounds, 2.0), `${seed} ${site.id}: pos too close to parcel edge`);
    assert.ok(!isPointInWater(parcel.creek, site.pos, 0.8), `${seed} ${site.id}: pos in creek`);
    assert.ok(!isPointInPond(parcel.pond, site.pos, 0.75), `${seed} ${site.id}: pos in pond`);

    // Room for two visitors at +/- 0.4m around site.pos
    for (const [dx, dy] of [[-0.4, -0.4], [0.4, 0.4], [-0.4, 0.4], [0.4, -0.4]]) {
      const pt = [x + dx, y + dy];
      assert.ok(!isPointInWater(parcel.creek, pt, 0.45), `${seed} ${site.id}: visitor offset wet`);
      assert.ok(!isPointInPond(parcel.pond, pt, 0.45), `${seed} ${site.id}: visitor offset in pond`);
      for (const area of parcel.farmAreas) {
        assert.ok(!pointInConvexPoly(pt, area.outline), `${seed} ${site.id}: visitor offset inside farm area`);
      }
    }

    assert.ok(Array.isArray(site.trail) && site.trail.length >= 2, `${seed} ${site.id}: missing trail`);
    assert.ok(dist2(site.trail.at(-1), site.pos) < 1e-6, `${seed} ${site.id}: trail must end at site.pos`);
    const laneDist = Math.min(...parcel.paths.map((p) => pointToPolylineDist(site.trail[0], p.samples) - p.width / 2));
    assert.ok(laneDist <= 0.8, `${seed} ${site.id}: trailhead ${laneDist.toFixed(2)}m from nearest lane`);
    for (const pt of site.trail) {
      assert.ok(!isPointInWater(parcel.creek, pt, 0.55), `${seed} ${site.id}: trail enters creek`);
      assert.ok(!isPointInPond(parcel.pond, pt, 0.55), `${seed} ${site.id}: trail enters pond`);
    }

    assert.ok(Array.isArray(site.feature) && site.feature.length === 2, `${seed} ${site.id}: missing feature anchor`);
    if (site.id === 'oak') {
      assert.ok(parcel.objects.some((o) => o.id === site.treeId && o.assetId === 'tree_oak'),
        `${seed}: oak site must reference an existing oak tree`);
    }
    if (site.id === 'camp') {
      assert.ok(Array.isArray(site.firePos), `${seed}: camp site missing firePos`);
    }
    if (site.id === 'bend') {
      assert.ok(Array.isArray(site.bobberPt), `${seed}: bend site missing bobberPt`);
    }
  }

  for (let i = 0; i < sites.length; i++) {
    for (let j = i + 1; j < sites.length; j++) {
      assert.ok(dist2(sites[i].pos, sites[j].pos) >= 5.9, `${seed}: sites ${sites[i].id} and ${sites[j].id} too close`);
    }
  }

  const trails = sites.filter((s) => s.marked).length;
  assert.ok(trails >= 1 && trails <= 2, `${seed}: expected 1-2 worn trails, got ${trails}`);

  const routes = [...parcel.farmers, ...parcel.fauna.pets].map((f) => f.waypoints);
  for (const tree of parcel.woodland.grove) {
    const p = tree.position;
    assert.ok(!isPointInWater(parcel.creek, p, 1.2) && !isPointInPond(parcel.pond, p, 1.2), `${seed} ${tree.id}: grove tree in water`);
    for (const line of routes) {
      assert.ok(pointToPolylineDist(p, line) >= 1.6, `${seed} ${tree.id}: grove tree on a farmer or pet route`);
    }
    for (const lane of parcel.paths) {
      assert.ok(pointToPolylineDist(p, lane.samples) >= lane.width / 2 + 1.6, `${seed} ${tree.id}: grove tree on a lane`);
    }
    for (const site of sites) {
      assert.ok(dist2(p, site.pos) >= 2.85, `${seed} ${tree.id}: grove tree crowds ${site.id} visitors`);
      assert.ok(pointToPolylineDist(p, site.trail) >= 1.45, `${seed} ${tree.id}: grove tree blocks ${site.id} approach`);
    }
  }
}

assert.equal(seenTypes.size, Object.keys(EXPECTED_NAMES).length, 'all 8 woodland site types should appear across seeds');

// Verify seasonal/time-of-day rendering and occupied-camp fire activation
const campParcel = seeds.map(generateParcel).find((p) => p.woodland.sites.some((s) => s.id === 'camp'));
const fireflyParcel = seeds.map(generateParcel).find((p) => p.woodland.sites.some((s) => s.id === 'fireflies'));
const vp = createIllustratedViewport(campParcel.bounds, 1200, 675);
const ctx = mockCtx();

const dayEmpty = collectWoodlandDrawables(campParcel, vp, getSeasonalPalette('day', 'summer'), {
  lighting: 'day', season: 'summer', timeSec: 12, farmerStates: [],
});
const dayOccupied = collectWoodlandDrawables(campParcel, vp, getSeasonalPalette('day', 'summer'), {
  lighting: 'day', season: 'summer', timeSec: 12,
  farmerStates: [{ outing: { siteId: 'camp', phase: 'visiting', activity: 'camp' } }],
});
assert.equal(dayEmpty.lights.length, 0, 'unoccupied daytime camp should not emit firelight');
assert.equal(dayOccupied.lights.length, 1, 'occupied daytime camp should light the fire');
for (const item of dayOccupied.drawables) item.draw(ctx);

const summerNight = collectWoodlandDrawables(fireflyParcel, vp, getSeasonalPalette('moonlit', 'summer'), {
  lighting: 'moonlit', season: 'summer', timeSec: 12, farmerStates: [],
});
const winterNight = collectWoodlandDrawables(fireflyParcel, vp, getSeasonalPalette('moonlit', 'winter'), {
  lighting: 'moonlit', season: 'winter', timeSec: 12, farmerStates: [],
});
assert.ok(summerNight.drawables.length > winterNight.drawables.length, 'summer night should draw fireflies');
for (const item of summerNight.drawables) item.draw(ctx);
for (const item of winterNight.drawables) item.draw(ctx);

console.log(`✓ Woodland checks passed across ${seeds.length} seeds (all ${seenTypes.size} site types covered)`);
