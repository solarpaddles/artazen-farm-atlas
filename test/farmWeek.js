import assert from 'node:assert/strict';
import { evaluateParcelCrewProfile } from '../src/core/economy.js';
import { farmWeekday, getWeekendPlan } from '../src/core/farmWeek.js';
import { createFarmRelationshipGraph, syncPairMetrics } from '../src/core/relationships.js';

const farmers = [{ id: 'a', shortName: 'Poppy' }, { id: 'b', name: 'June' }];
const sites = [
  ['morels', 'Mushroom Hollow'], ['fireflies', 'Firefly Grove'], ['lookout', 'Lookout'],
  ['oak', 'Old Oak'], ['bend', 'Secret Fishing Bend'],
].map(([id, name], i) => ({ id, name, pos: [i * 5, 9] }));
const parcel = { seed: 'WEEKEND', farmers, woodland: { sites }, farmSquare: { center: [0, 0] } };
const plan = (day, options = {}) => getWeekendPlan(parcel, { worldHours: day * 24, ...options });
const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
days.forEach((day, i) => {
  assert.equal(farmWeekday(i * 24), day);
  assert.equal(farmWeekday(i * 24 + 23.999), day);
  if (i < 4) assert.equal(plan(i), null);
});
assert.equal(farmWeekday(-0.01), 'Sunday');
assert.equal(farmWeekday(8760), 'Tuesday');
assert.equal(getWeekendPlan({ farmers: [] }, { worldHours: 120 }), null);
assert.equal(getWeekendPlan(parcel), null);

// The last Friday of year four runs straight into the next year's Saturday.
const saturday = 5 * 365;
const preview = plan(saturday - 1);
assert.equal(preview.dayIndex, saturday);
assert.deepEqual(plan(saturday), preview);
assert.equal(plan(saturday + 1).dayIndex, saturday + 1);
assert.notEqual(plan(saturday + 1).id, preview.id);

const fridayCrew = evaluateParcelCrewProfile(parcel, { moodNonce: 12 }).crew;
const saturdayCrew = evaluateParcelCrewProfile(parcel, { moodNonce: 99, dayOfYear: 2 }).crew.reverse();
const seen = new Set();
const seasons = ['spring', 'summer', 'autumn', 'winter'];
const nearby = ['bench', 'porch', 'square'];
let slowSundays = 0;
for (let week = 0; week < 104; week++) {
  const day = saturday + week * 7;
  const season = seasons[Math.floor(week / 13) % 4];
  const friday = plan(day - 1, { crew: fridayCrew, season });
  assert.deepEqual(plan(day, { crew: saturdayCrew, season }), friday);
  assert.deepEqual(plan(day, { worldHours: day * 24 + 23.99, season }), friday);
  const sunday = plan(day + 1, { season });
  if (nearby.includes(sunday.siteId)) slowSundays++;
  for (const p of [friday, sunday]) {
    assert.ok(p.startHour >= 11 && p.endHour <= 20);
    const duration = p.endHour - p.startHour;
    assert.ok(duration >= 0.35 && duration <= 0.9);
    assert.equal(Math.floor(p.startHour), Math.ceil(p.endHour) - 1);
    assert.ok(p.activity.length > 0 && p.activity.length <= 24);
    assert.ok([1, 2].includes(p.farmerIds.length));
    assert.equal(p.farmerIds.length, new Set(p.farmerIds).size);
    for (const id of p.farmerIds) {
      const farmer = farmers.find((f) => f.id === id);
      assert.ok(p.description.includes(farmer.shortName || farmer.name));
    }
    const site = sites.find((s) => s.id === p.siteId);
    assert.ok(site || nearby.includes(p.siteId));
    assert.ok(p.description.toLowerCase().includes((site?.name || p.siteId).toLowerCase()));
    if (p.activity === 'Picking morels') assert.equal(season, 'spring');
    if (p.activity === 'Watching fireflies') {
      assert.equal(season, 'summer');
      assert.ok(p.startHour >= 18);
    }
    seen.add(p.activity);
    seen.add(p.farmerIds.length);
    const wet = plan(p.dayIndex, { season, weather: ['rain', 'storm', 'snow', 'blizzard'][week % 4] });
    assert.equal(wet.siteId, 'porch');
    assert.match(wet.description, /porch/);
    assert.deepEqual([wet.id, wet.startHour, wet.endHour, wet.farmerIds], [p.id, p.startHour, p.endHour, p.farmerIds]);
  }
}
assert.ok(slowSundays > 52);
for (const example of ['Picking morels', 'Watching fireflies', 'Gathering acorns', 'Hiking', 1, 2]) {
  assert.ok(seen.has(example), `missing outing: ${example}`);
}

// An invitation reads bonds without recording a visit or promoting a friend to a date.
const graph = createFarmRelationshipGraph(parcel, { ignoreStorage: true });
const pair = graph.getPair('a', 'b');
const invitations = () => Array.from({ length: 16 }, (_, i) => plan(5 + 7 * i, { relationships: graph }))
  .filter((p) => p.farmerIds.length === 2);
syncPairMetrics(Object.assign(pair, { aToB: 60, bToA: 60, aRomance: 0, bRomance: 0, favoriteSiteId: 'bench' }));
const before = graph.exportState();
const friends = invitations();
assert.ok(friends.some((p) => p.siteId === 'bench'));
assert.ok(friends.some((p) => p.siteId !== 'bench'), 'favorites still leave room for new places');
assert.ok(friends.every((p) => !p.activity.includes('date')));
assert.deepEqual(graph.exportState(), before);
syncPairMetrics(Object.assign(pair, { aRomance: 80, bRomance: 80 }));
assert.ok(invitations().some((p) => p.activity === 'Creekside date'));
pair.favoriteSiteId = 'oak';
const oakTrips = invitations();
pair.favoriteSiteId = 'camp';
const noCamp = invitations();
assert.ok(noCamp.every((p) => p.siteId !== 'camp'));
assert.ok(oakTrips.some((p, i) => p.siteId === 'oak' && noCamp[i].siteId !== 'oak'));
syncPairMetrics(Object.assign(pair, { aToB: -35, bToA: -35 }));
assert.equal(invitations().length, 0);

const solo = { seed: 'SMALL', farmers: farmers.slice(0, 1) };
for (let day = 5; day < 100; day += 7) {
  const p = getWeekendPlan(solo, { worldHours: day * 24 });
  assert.deepEqual(p.farmerIds, ['a']);
  assert.ok(['porch', 'bench'].includes(p.siteId));
}
console.log('Farm week and weekend invitations passed.');
