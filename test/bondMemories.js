import assert from 'node:assert/strict';
import { createFarmRelationshipGraph, syncPairMetrics } from '../src/core/relationships.js';
import { generateParcel } from '../src/generator/parcel.js';
import { evaluateParcelFarmers, exportFarmerSimSnapshot, applyLiveFarmerSync } from '../src/render/farmers.js';

const parcel = { seed: 'BOND-STORIES', farmers: ['Jo', 'Kit', 'Lee'].map(id => ({ id, name: id })) };
const [farmerA, farmerB, farmerC] = parcel.farmers;
const graph = () => createFarmRelationshipGraph(parcel, { ignoreStorage: true });
const wire = obj => JSON.parse(JSON.stringify(obj));
const walk = {
  farmerIds: ['Kit', 'Jo'], siteId: 'oak', siteName: 'Old Oak', activity: 'Picking acorns',
  planId: 'weekend:1', year: 2026, dayOfYear: 8, timeLabel: '2:00 PM',
};

// A shared visit is per pair, not per frame or per person. Ties keep the usual
// place until another site wins outright. Leader swaps and reloads cannot re-award it.
{
  const storage = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value),
  } });
  try {
    const g = createFarmRelationshipGraph(parcel);
    const rel = g.getPair('Jo', 'Kit');
    const before = { ...rel };
    assert.equal(g.recordOuting({ ...walk, farmerIds: ['Jo', 'Jo', 'unknown'] }).recorded, false);
    assert.equal(g.version, 0);
    assert.ok(g.recordOuting(walk).recorded);
    assert.ok(rel.aToB > before.aToB && rel.bToA > before.bToA);
    assert.equal(rel.romance, before.romance);
    assert.equal(rel.daysShared, 1);
    assert.equal(rel.favoriteSiteId, 'oak');
    assert.equal(rel.memories[0].kind, 'outing');
    assert.equal(rel.memories[0].dayKey, '2026:8');
    assert.equal(rel.memories[0].planId, walk.planId);
    assert.match(rel.memories[0].text, /Old Oak.*Picking acorns/);
    assert.equal(g.log[0].farmerId, 'Kit');
    assert.equal(g.log[0].otherId, 'Jo');

    const restored = createFarmRelationshipGraph(parcel);
    assert.deepEqual(restored.getPair('Kit', 'Jo').memories, rel.memories);
    assert.ok(!restored.recordOuting({ ...walk, farmerIds: ['Jo', 'Kit', 'Kit'] }).recorded);
    const bend = { ...walk, siteId: 'bend', siteName: 'River Bend', planId: 'weekend:2', dayOfYear: 9 };
    restored.recordOuting(bend);
    assert.equal(restored.getPair('Jo', 'Kit').favoriteSiteId, 'oak');
    const viewer = graph();
    const state = restored.exportState();
    viewer.applyRemoteState(state);
    const pair = viewer.getPair('Jo', 'Kit');
    assert.equal(pair.daysShared, 2);
    assert.ok(!viewer.recordOuting(walk).recorded);
    assert.equal(viewer.version, 2);
    const group = viewer.recordOuting({ ...bend, planId: 'weekend:3', dayOfYear: 15,
      farmerIds: ['Jo', 'Kit', 'Lee', 'Lee'] });
    assert.equal(group.pairs.length, 3);
    assert.equal(viewer.version, 3);
    assert.equal(viewer.log.length, 3);
    assert.ok(group.pairs.every(p => p.favoriteSiteId === 'bend'));
    const summary = viewer.getSummariesForFarmer('Kit').find(s => s.otherId === 'Jo');
    assert.equal(summary.favoriteSiteId, 'bend');
    assert.equal(summary.myFeeling, Math.round(pair.bToA));
    assert.deepEqual(summary.memories.map(m => m.dayKey), ['2026:15', '2026:9', '2026:8']);
    summary.memories[0].text = 'edited';
    state.pairs['Jo::Kit'].memories[0].text = 'edited';
    assert.ok(pair.memories.every(m => m.text !== 'edited'));
    assert.equal(restored.getPair('Jo', 'Kit').siteVisits[0].count, 1);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
}

// Keep outcomes, not a fabricated list of stories reconstructed from counters.
{
  const g = graph();
  const rel = g.getPair('Jo', 'Kit');
  const moment = { farmerA, farmerB, year: 2026, dayOfYear: 12 };
  g.recordSocialMoment({ ...moment, kind: 'joke', jokeRoll: 1 });
  g.recordMilestone('Kit', 'Jo', 'chore_cover', { dayKey: '2026:13' });
  assert.deepEqual(rel.memories.map(m => m.kind), ['chore_cover', 'joke_flop']);
  assert.match(rel.memories[0].text, /Kit covered chores so Jo could rest/);
  assert.equal(g.log[0].kind, 'found_family');
  assert.equal(g.log[0].farmerId, 'Kit');
  const partner = g.getPair('Jo', 'Lee');
  syncPairMetrics(Object.assign(partner, { aRomance: 80, bRomance: 80, aToB: 85, bToA: 85 }));
  g.recordSocialMoment({ ...moment, dayOfYear: 14, kind: 'kiss', witnessFarmers: [farmerC] });
  assert.equal(partner.memories[0].kind, 'heartbreak');
  assert.equal(partner.memories[0].dayKey, '2026:14');
  assert.equal(g.log[0].farmerId, 'Lee');
  assert.equal(g.log[0].otherId, 'Jo');
  g.recordBenchDate({ ...moment, dayOfYear: 15 });
  assert.equal(rel.memories[0].kind, 'bench_date');
  for (let d = 16; d <= 42; d++) g.recordSocialMoment({ ...moment, dayOfYear: d });
  assert.equal(rel.memories.length, 10);
  assert.equal(rel.memories[0].dayKey, '2026:42');
  assert.ok(g.log.every(entry => entry.farmerId && entry.otherId));
  assert.equal(partner.memories[0].kind, 'heartbreak', 'a busy feed cannot erase a different pair’s past');
}

{
  const g = graph();
  const visit = { visitorCastId: 'maya', visitorName: 'Maya', farmer: farmerA, dayKey: '2026:8' };
  g.recordVisitorSharedMoment({ ...visit, kind: 'co_fish' });
  const viewer = graph();
  viewer.applyRemoteState(wire(g.exportState()));
  viewer.recordVisitorGreeting({ ...visit, dayKey: '2026:9' });
  const [summary] = viewer.getSummariesForVisitor('maya');
  assert.deepEqual(summary.memories.map(m => m.kind), ['visitor_greet', 'co_fish']);
  assert.match(summary.memories[0].text, /fishing buddy/);
  assert.equal(viewer.log[0].farmerId, 'Jo');
  assert.equal(viewer.log[0].otherId, 'visitor:maya');
  assert.equal(summary.romance, 0);
}

{
  const g = graph();
  const rel = g.getPair('Jo', 'Kit');
  syncPairMetrics(Object.assign(rel, { aToB: -36, bToA: -30, aRomance: 0, bRomance: 0 }));
  assert.equal(g.pickInteractionKind('Jo', 'Kit', 0.55), 'soft_spat');
  assert.equal(g.pickInteractionKind('Jo', 'Kit', 0.55, { tellerShy: 0.85 }), 'avoid');
  syncPairMetrics(Object.assign(rel, { aToB: 60, bToA: 55 }));
  assert.equal(g.pickInteractionKind('Jo', 'Kit', 0.55, { tellerHappiness: 65, listenerHappiness: 38 }), 'chore_help');
  syncPairMetrics(Object.assign(rel, { aToB: 32, bToA: 24, aRomance: 30, bRomance: 4 }));
  assert.equal(g.pickInteractionKind('Jo', 'Kit', 0.35, { tellerShy: 0.8 }), 'chore_help');
  assert.equal(g.pickInteractionKind('Jo', 'Kit', 0.9, { tellerShy: 0.8 }), 'flirt');
  g.recordSocialMoment({ farmerA, farmerB, kind: 'flirt', tellerShy: 0.8, year: 2026, dayOfYear: 20 });
  assert.match(rel.memories[0].text, /worked up the courage/);
}

// Passing chats stay on the walkers' routes, sync across viewers, and only the leader logs them.
{
  const farm = generateParcel('WILLOW-07');
  const g = createFarmRelationshipGraph(farm, { ignoreStorage: true });
  let completed = 0;
  let seen = 0;
  for (let n = 0; n <= 1200; n++) {
    const t = n / 10;
    const states = evaluateParcelFarmers(farm, t, { weather: 'clear', relationshipGraph: g });
    for (const s of states) {
      if (s.walkChat && s.socialKind === 'passing_chat') {
        seen++;
        if (seen === 1) {
          const viewer = generateParcel('WILLOW-07');
          const snap = wire(exportFarmerSimSnapshot(farm));
          assert.ok(applyLiveFarmerSync(viewer, snap, t, snap.savedAtMs, true));
          const mirrored = evaluateParcelFarmers(viewer, t, { isFollower: true, relationshipGraph: g });
          assert.ok(mirrored.some(m => m.walkChat && m.socialKind === 'passing_chat'));
          assert.ok(mirrored.every(m => !m.socialCompleted));
        }
      }
      if (s.socialCompleted?.kind === 'passing_chat') {
        completed++;
        const pair = { farmerA: farm.farmers[s.socialCompleted.idxA], farmerB: farm.farmers[s.socialCompleted.idxB],
          kind: 'passing_chat', year: 2026, dayOfYear: 10 };
        g.recordSocialMoment(pair);
        g.recordSocialMoment(pair);
      }
    }
  }
  assert.ok(seen > 20 && completed >= 1);
  assert.equal(g.log.filter(e => e.kind === 'passing_chat').length, completed);
}

console.log('✓ Bond memories, favorite places, social nuance and passing chats');
