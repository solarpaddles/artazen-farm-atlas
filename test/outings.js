import assert from 'node:assert/strict';
import { FARM_TIME_SCALE } from '../src/core/almanac.js';
import { getWeekendPlan } from '../src/core/farmWeek.js';
import { dist2 } from '../src/core/geometry.js';
import { generateParcel, SHOWCASE_SEEDS } from '../src/generator/parcel.js';
import { isPointInPond, isPointInWater } from '../src/generator/validate.js';
import {
  applyLiveFarmerSync, exportFarmerSimSnapshot, restoreFarmerSimSnapshot,
} from '../src/render/farmers.js';
import { drawLowPolyFarmer } from '../src/render/lowPolyWorld.js';
import { PALETTES } from '../src/render/palette.js';
import { evaluateFarmFrame } from '../src/simulation/farmFrame.js';

const HOUR = 3600 / FARM_TIME_SCALE;
const step = (parcel, t, opts = {}) => evaluateFarmFrame(parcel, t, { ignoreStorage: true, ...opts });

// 1. Friday previews Saturday without pulling anyone off their weekday work.
{
  const parcel = generateParcel('WILLOW-07');
  const frame = step(parcel, 0, { worldHours: 4 * 24 + 15.5, hour: 15.5 });
  assert.equal(frame.weekendPlan?.dayIndex, 5);
  assert.ok(frame.farmerStates.every((st) => !st.outing));
}

// 2. Full Saturday pair trip with a companion dog: dry continuous steps out,
// visiting, and back home, plus clean reload and follower handoff mid-outing.
{
  const parcel = generateParcel('WILLOW-07');
  const plan = getWeekendPlan(parcel, { worldHours: 5 * 24 });
  assert.equal(plan.farmerIds.length, 2);
  const phases = new Map(plan.farmerIds.map((id) => [id, new Set()]));
  let prev = [], petJoined = false, synced = false, restored = false;
  let maxJump = 0, returningAt = null;

  for (let i = 0; i <= 3000; i++) {
    const t = i / 10;
    const wh = 5 * 24 + plan.startHour + t / HOUR;
    const frame = step(parcel, t, { worldHours: wh, hour: wh % 24 });
    assert.equal(frame.weekendPlan?.id, plan.id);
    for (const [idx, st] of frame.farmerStates.entries()) {
      const id = parcel.farmers[idx].id;
      if (st.outing) {
        assert.equal(st.outing.planId, plan.id);
        assert.equal(st.outing.siteId, plan.siteId);
        assert.deepEqual(st.outing.farmerIds, plan.farmerIds);
        assert.ok(plan.farmerIds.includes(id));
        phases.get(id).add(st.outing.phase);
        if (st.outing.phase === 'returning' && returningAt == null) returningAt = t;
        if (!st.isBridge) {
          assert.ok(!isPointInWater(parcel.creek, st.pos, 0.1), 'outing stepped in creek');
          assert.ok(!isPointInPond(parcel, st.pos, 0.1), 'outing stepped in pond');
        }
        if (prev[idx]?.outing) maxJump = Math.max(maxJump, dist2(prev[idx].pos, st.pos));
      }
      if (prev[idx]?.carryingGood && st.outing) assert.fail('interrupted an active delivery');
    }
    if (frame.petStates.some((p) => p.outing === plan.id)) petJoined = true;
    if (!synced && frame.farmerStates.filter((s) => s.outing?.phase === 'visiting').length === 2) {
      const snap = JSON.parse(JSON.stringify(exportFarmerSimSnapshot(parcel)));
      const follower = generateParcel('WILLOW-07');
      assert.ok(applyLiveFarmerSync(follower, snap, t, Date.now(), true));
      const fFrame = step(follower, t + 0.1, { worldHours: wh, hour: wh % 24, isFollower: true });
      assert.equal(fFrame.farmerStates.filter((s) => s.outing?.phase === 'visiting').length, 2);
      synced = true;

      const reloaded = generateParcel('WILLOW-07');
      assert.ok(restoreFarmerSimSnapshot(reloaded, snap, t));
      const rFrame = step(reloaded, t + 0.1, { worldHours: wh, hour: wh % 24 });
      assert.equal(rFrame.farmerStates.filter((s) => s.outing?.phase === 'visiting').length, 2);
      restored = true;
    }
    prev = frame.farmerStates;
    if (returningAt != null && frame.farmerStates.every((s) => !s.outing)) break;
  }

  assert.ok(petJoined, 'expected companion pet on Saturday woodland hike');
  assert.ok(synced && restored);
  assert.ok(maxJump < 0.35, `unexpected step jump ${maxJump}`);
  for (const seen of phases.values()) {
    assert.deepEqual([...seen].sort(), ['outbound', 'returning', 'visiting']);
  }
}

// 3. Sudden rain turns a woodland outing around; a rainy-day plan moves to the porch.
{
  const parcel = generateParcel('WILLOW-07');
  const plan = getWeekendPlan(parcel, { worldHours: 5 * 24 });
  let leftAt = null, turned = false;
  for (let i = 0; i < 600; i++) {
    const t = i / 10;
    const wh = 5 * 24 + plan.startHour + t / HOUR;
    const raining = leftAt != null && t >= leftAt + 2;
    const frame = step(parcel, t, { worldHours: wh, hour: wh % 24, weather: raining ? 'rain' : 'clear' });
    if (leftAt == null && frame.farmerStates.some((s) => s.outing?.phase === 'outbound')) leftAt = t;
    if (raining && frame.farmerStates.some((s) => s.outing?.phase === 'returning')) {
      turned = true;
      break;
    }
  }
  assert.ok(leftAt != null && turned);

  const wet = generateParcel('WILLOW-07');
  const porchPlan = getWeekendPlan(wet, { worldHours: 5 * 24, weather: 'rain' });
  assert.equal(porchPlan.siteId, 'porch');
  let seated = false;
  for (let i = 0; i < 900 && !seated; i++) {
    const t = i / 10;
    const wh = 5 * 24 + porchPlan.startHour + t / HOUR;
    const frame = step(wet, t, { worldHours: wh, hour: wh % 24, weather: 'rain' });
    seated = frame.farmerStates.some((s) => s.outing?.siteId === 'porch' && s.outing.phase === 'visiting');
  }
  assert.ok(seated);
}

// 4. Night sleep stays respected even if an outing window is forced at bedtime.
{
  const parcel = generateParcel('WILLOW-07');
  const frame = step(parcel, 0, { worldHours: 5 * 24 + 22, hour: 22, lighting: 'moonlit' });
  assert.ok(frame.farmerStates.every((s) => s.indoors && !s.outing));
}

// 5. Low-poly trail props and poses draw finite geometry for every activity style.
{
  const drawCount = (st) => {
    let fills = 0;
    const noop = () => {};
    const ctx = {
      globalAlpha: 1, save: noop, restore: noop, beginPath: noop, closePath: noop,
      moveTo: noop, lineTo: noop, ellipse: noop, stroke: noop, translate: noop, fillText: noop,
      fill() { fills++; },
    };
    drawLowPolyFarmer(ctx, 100, 200, 24, PALETTES.day, { assetId: 'farmer_rowan_appleby' }, st, { timeSec: 4 });
    return fills;
  };
  const plain = drawCount({ state: 'walking', strideAmp: 0.9, walkCycle: 2, pos: [0, 0, 0] });
  const packed = drawCount({
    state: 'walking', strideAmp: 0.9, walkCycle: 2, pos: [0, 0, 0],
    outing: { siteId: 'clearing', phase: 'outbound', activity: 'Picking berries' },
  });
  assert.ok(packed > plain, 'woodland hikers should wear a backpack');
  for (const [siteId, activity, state] of [
    ['clearing', 'Picking berries', 'weekend_break'],
    ['lookout', 'Hiking', 'weekend_break'],
    ['bend', 'Fishing', 'fishing'],
    ['porch', 'Reading', 'weekend_break'],
    ['camp', 'Toasting marshmallows', 'weekend_break'],
  ]) {
    assert.ok(drawCount({ state, pos: [0, 0, 0], outing: { siteId, phase: 'visiting', activity } }) > 40);
  }
}

// 6. Every showcase farm completes its Saturday plan cleanly.
for (const seed of Object.keys(SHOWCASE_SEEDS)) {
  const parcel = generateParcel(seed);
  const plan = getWeekendPlan(parcel, { worldHours: 5 * 24 });
  let arrived = 0;
  for (let i = 0; i < 1100; i++) {
    const t = i / 10;
    const wh = 5 * 24 + plan.startHour + t / HOUR;
    const frame = step(parcel, t, { worldHours: wh, hour: wh % 24 });
    arrived = frame.farmerStates.filter((s) => s.outing?.phase === 'visiting').length;
    if (arrived === plan.farmerIds.length) break;
  }
  assert.equal(arrived, plan.farmerIds.length, `${seed} did not reach ${plan.siteId}`);
}

console.log('Outing checks passed: schedule, dry routes, pet companion, weather, sync, props and all showcase farms.');
