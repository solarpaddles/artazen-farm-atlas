import assert from 'node:assert/strict';
import { createFarmRelationshipGraph, syncPairMetrics } from '../src/core/relationships.js';
import { generateParcel } from '../src/generator/parcel.js';
import {
  applyLiveFarmerSync, evaluateFarmerState, evaluateParcelFarmers as step,
  exportFarmerSimSnapshot as snapshot, noteBenchSeatClaims, restoreFarmerSimSnapshot,
  resyncFarmerSimClock,
} from '../src/render/farmers.js';

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const wire = (value) => JSON.parse(JSON.stringify(value));
const graphFor = (p) => createFarmRelationshipGraph(p, { ignoreStorage: true });
function meadow(bench = false) {
  return {
    seed: 'QUIET-FIELD', farmAreas: [], fauna: {},
    objects: bench ? [{ assetId: 'dock_creek', position: [0, 0, 0], heading: 0 }] : [],
    farmers: ['Jo', 'Kit'].map((id, i) => ({
      id, name: id, waypoints: [bench ? [i ? 2 : -2, -2.2] : [i * 1.25, 0]],
    })),
  };
}

function friends(p) {
  const graph = graphFor(p);
  syncPairMetrics(Object.assign(graph.getPair('Jo', 'Kit'), {
    aToB: 60, bToA: 68, aRomance: 0, bRomance: 0, daysShared: 11,
  }));
  return graph;
}

// No preview flags: a pair has a usual hour, walks to separate seats, shares one
// real pause, and remembers it even if the other viewer takes over mid-visit.
{
  let p = meadow(true);
  let g = friends(p);
  const routine = g.getFriendRoutine('Jo', 'Kit');
  assert.deepEqual(g.getFriendRoutine('Kit', 'Jo'), routine);
  const options = (day) => ({
    relationshipGraph: g, weather: 'clear', worldHours: 2026 * 8760 + 24 * (day - 1) + routine.hour,
  });
  for (const claimed of [true, false]) {
    const other = meadow(true);
    if (claimed) noteBenchSeatClaims(other, ['left']);
    for (let n = 0; n < 250; n++) {
      const states = step(other, n / 10, { ...options(1), hour: routine.hour + (claimed ? 0 : 3) });
      assert.ok(!states.some((s) => s.benchActivity === 'friends' || (claimed && s.benchSeat === 'left')));
    }
  }
  let promoted = false;
  let previous;
  const visits = [];
  for (let n = 0; n < 1630; n++) {
    const day = n < 900 ? 1 : 2;
    const states = step(p, n / 10, options(day));
    assert.ok(!states.some((s) => s.benchDateCompleted || s.state === 'bench_date'));
    if (previous) states.forEach((s, i) => assert.ok(distance(s.pos, previous[i].pos) < 0.55));
    if (states.every((s) => s.benchActivity === 'friends')) {
      assert.deepEqual(states.map((s) => s.benchSeat), ['left', 'right']);
      assert.ok(distance(states[0].pos, states[1].pos) >= 1);
      if (!promoted) {
        const snap = wire(snapshot(p));
        const viewer = meadow(true);
        assert.ok(applyLiveFarmerSync(viewer, snap, n / 10, snap.savedAtMs, true));
        const mirror = step(viewer, n / 10, { ...options(day), isFollower: true });
        assert.ok(mirror.every((s) => s.benchActivity === 'friends' && !s.socialCompleted));
        assert.deepEqual(snapshot(viewer).benchDetour.routine, snap.benchDetour.routine);
        const nextGraph = graphFor(viewer);
        nextGraph.applyRemoteState(wire(g.exportState()));
        g = nextGraph;
        p = viewer;
        promoted = true;
      }
    }
    for (const { socialCompleted: event } of states) {
      if (event?.kind !== 'friend_break') continue;
      assert.ok(states.every((s) => s.benchActivity === 'friends'));
      const moment = { farmerA: p.farmers[event.idxA], farmerB: p.farmers[event.idxB],
        kind: event.kind, year: 2026, dayOfYear: day };
      g.recordSocialMoment(moment);
      g.recordSocialMoment(moment); // duplicate delivery after promotion
      visits.push(day);
    }
    previous = states;
  }
  assert.deepEqual(visits, [1, 2]);
  assert.equal(snapshot(p).friendBreakDays[routine.key], '2026:2');
  const remote = graphFor(p);
  remote.applyRemoteState(wire(g.exportState()));
  const rel = remote.getPair('Jo', 'Kit');
  assert.equal(rel.romance, 0);
  assert.equal(rel.friendBreakCount, 2);
  assert.equal(rel.lastFriendBreakDay, '2026:2');
  assert.ok(rel.privateLanguage?.id);
  assert.deepEqual(remote.getFriendRoutine('Jo', 'Kit'), routine);
  rel.uneasy = true;
  assert.equal(remote.getFriendRoutine('Jo', 'Kit'), null);
}

// Two different hand animations, one clock, no reroll on sync or promotion.
for (const [kind, roll] of [['chore_help', 0.2], ['snack_share', 0.31]]) {
  const p = meadow();
  const graph = friends(p);
  assert.equal(graph.pickInteractionKind('Jo', 'Kit', roll), kind);
  const options = {
    relationshipGraph: graph, forceDrama: kind,
    crewProfiles: [{ temperament: { funny: 84 }, behavior: { joke: 0.12 } }],
  };
  const start = step(p, 0, options);
  assert.deepEqual(start.map((s) => s.socialLead), [true, false]);
  assert.ok(start.every((s) => s.socialProgress === 0 && s.socialKind === kind));
  assert.ok(resyncFarmerSimClock(p, 1000));
  const viewer = meadow();
  step(viewer, 1000, { isFollower: true });
  let progress = 0;
  let completed = 0;
  for (let frame = 1; frame <= 65; frame++) {
    const time = 1000 + frame / 10;
    const lead = step(p, time, options);
    if (frame === 10) {
      const snap = wire(snapshot(p));
      assert.ok(applyLiveFarmerSync(viewer, snap, time, snap.savedAtMs));
      assert.equal(snap.socialPair.tellerHumor, 0.84);
      assert.equal(snap.socialPair.tellerJokeNudge, 0.12);
      assert.deepEqual(snap.localTimes, [0, 0]);
    }
    if (frame < 10) continue;
    const states = step(viewer, time, { isFollower: frame < 20 });
    if (states[0].socialKind) {
      const [a, b] = states;
      assert.equal(a.socialKind, kind);
      assert.equal(b.socialKind, kind);
      assert.equal(a.socialProgress, b.socialProgress);
      assert.ok(a.socialProgress > progress && a.socialProgress <= 1);
      assert.ok(Math.abs(a.socialProgress - lead[0].socialProgress) < 1e-6);
      progress = a.socialProgress;
    }
    for (const s of states) {
      if (s.socialCompleted) {
        assert.equal(s.socialCompleted.kind, kind);
        assert.equal(s.socialCompleted.seq, 1);
        completed++;
      }
    }
  }
  assert.equal(completed, 1);
  assert.ok(progress > 0.95);
  const resumed = meadow();
  const snap = wire(snapshot(viewer));
  assert.ok(restoreFarmerSimSnapshot(resumed, { ...snap, savedAtMs: Date.now() - 1000 }, 3));
  assert.equal(snapshot(resumed).socialSeq, 1);
  assert.ok(snapshot(resumed).socialCooldownUntil.every((t) => t > 20));
}

// A familiar wave can win over a slightly nearer stranger. Mere proximity,
// distant or misdirected waves, repeat samples and viewer replays don't count.
{
  const p = meadow();
  const g = graphFor(p);
  const farmer = p.farmers[0];
  const edge = { visitorCastId: 'maya', visitorName: 'Maya', farmer, dayKey: '2026:8' };
  assert.equal(g.getVisitorFamiliarity('maya', farmer.id), 0);
  assert.equal(g.getPair('visitor:maya', farmer.id), null);
  assert.ok(g.recordVisitorGreeting(edge).recorded);
  const first = g.getVisitorFamiliarity('maya', farmer.id);
  for (const kind of ['co_bench', 'co_fish', 'co_dance']) {
    assert.ok(g.recordVisitorSharedMoment({ ...edge, kind }).recorded);
  }
  const remote = graphFor(p);
  remote.applyRemoteState(wire(g.exportState()));
  assert.equal(remote.getPair('visitor:maya', farmer.id).sharedMomentCount, 3);
  assert.equal(remote.getPair('visitor:maya', farmer.id).daysShared, 1);
  assert.ok(!remote.recordVisitorGreeting(edge).recorded);
  for (const kind of ['co_bench', 'co_fish', 'co_dance']) {
    assert.ok(!remote.recordVisitorSharedMoment({ ...edge, kind }).recorded);
  }
  const known = remote.getVisitorFamiliarity('maya', farmer.id);
  assert.ok(known > first && known <= 1);
  const wave = { villagerId: 'maya', waving: true, pos: [0, 1.1], visitKey: 'visit:1' };
  for (const h of [{ waving: false }, { pos: [0, 3] }, { wavingAtFarmerId: 'elsewhere' }, { isBridge: true }]) {
    assert.ok(!step(p, 0, { relationshipGraph: remote, wavingVillagers: [{ ...wave, ...h }] }).some((s) => s.waving));
  }
  const options = { relationshipGraph: remote, wavingVillagers: [{ ...wave, villagerId: 'new', pos: [0, 0.9] }, wave] };
  const states = step(p, 0.1, options);
  assert.equal(states.filter((s) => s.greetingVisitor).length, 1);
  assert.equal(states[0].visitorGreetCompleted.visitorId, 'maya');
  assert.equal(states[0].visitorFamiliarity, known);
  assert.ok(states[0].waving && states[0].happyGlow > 0);
  const snap = wire(snapshot(p));
  const viewer = meadow();
  applyLiveFarmerSync(viewer, snap, 80, snap.savedAtMs, true);
  assert.ok(step(viewer, 80, { isFollower: true })[0].greetingVisitor);
  for (let i = 1; i <= 40; i++) {
    const [s] = step(viewer, 80 + i / 10, options);
    assert.ok(!s.visitorGreetCompleted);
    if (i >= 16) assert.ok(!s.greetingVisitor);
  }
}

// Even a requested social beat and a wave right by the counter must wait for
// the job to finish. The basket and its metadata stay with this errand.
{
  const p = meadow();
  const courier = p.farmers[0];
  const leg = {
    waypoints: [[0, 0], [0, 2]], stationKind: 'apiary', worksStand: true,
    crateKind: 'honey', standGoodRole: 'honey', dwellHome: 2, dwellDest: 3,
  };
  courier.itinerary = [leg];
  const options = {
    forceDrama: 'snack_share', relationshipGraph: friends(p),
    wavingVillagers: [{ villagerId: 'maya', waving: true, wavingAtFarmerId: courier.id, pos: [0.7, 1] }],
  };
  const seen = new Set();
  for (let n = 0; n < 70; n++) {
    const [s] = step(p, n / 10, options);
    seen.add(s.workPhase);
    assert.equal(s.crateKind, leg.crateKind);
    assert.equal(s.cycleIdx, 0);
    assert.ok(!s.socialKind && !s.greetingVisitor && !s.visitorGreetCompleted);
  }
  assert.deepEqual(seen, new Set(['gathering', 'carrying', 'stocking']));
}

// A checkpoint may arrive before the local livestock pass. Keep the leader's
// actual indoor/outdoor choice until this shift is over.
{
  const p = meadow();
  Object.assign(p.farmers[0], {
    waypoints: [[0, 0], [0, 2]], stationKind: 'barn', barnChore: true, dwellHome: 12,
    worksStand: true, crateKind: 'eggs', standGoodRole: 'bonus',
  });
  const viewer = wire(p);
  assert.equal(step(p, 5, { barnContext: { barnShelter: true } })[0].state, 'inside_barn');
  const snap = wire(snapshot(p));
  assert.ok(applyLiveFarmerSync(viewer, snap, 5, snap.savedAtMs, true));
  for (const opts of [{ isFollower: true }, { barnContext: { barnShelter: false } }]) {
    const [s] = step(viewer, 5, opts);
    assert.equal(s.state, 'inside_barn');
    assert.equal(s.crateKind, 'eggs');
    assert.equal(s.visible, false);
  }
}

// Mixed cottage and working legs must not inherit the steward's indoor break,
// default crate or a different route phase when the crew's mood changes.
let release;
{
  const p = generateParcel('CLOVER-19');
  const farmer = { ...p.farmers[0], phase: 0 };
  assert.ok(farmer.itinerary.some((l) => l.entersHouse) && farmer.itinerary.some((l) => l.worksStand));
  const observed = new Set();
  for (let i = 0; i < 5000; i++) {
    const st = evaluateFarmerState(farmer, i / 20, { parcel: p });
    const leg = farmer.itinerary[st.legIdx];
    if (st.indoors) assert.ok(leg.entersHouse);
    if (!leg.worksStand) continue;
    observed.add(st.workPhase);
    assert.equal(st.stationKind, leg.stationKind);
    assert.equal(st.crateKind, leg.crateKind);
    assert.equal(st.standGoodRole, leg.standGoodRole);
    if (st.workPhase === 'stocking') {
      assert.equal(st.carryingGood, st.handoffComplete ? null : leg.standGoodRole);
      if (st.handoffComplete) release ??= st.dwellProgress;
    }
  }
  assert.ok(release > 0.5 && release < 0.75);
  assert.deepEqual(observed, new Set(['gathering', 'carrying', 'stocking', 'returning']));
  let prev;
  for (let i = 0; i < 600; i++) {
    const [st] = step(p, 6_000_000 + i / 10, {
      weather: 'rain', crewProfiles: [{ effectiveBreakShare: i % 2 ? 0.2 : 0.9 }],
    });
    if (prev?.visible && st.visible) assert.ok(distance(prev.pos, st.pos) < 0.55);
    prev = st;
  }
}

// Start a real trip mid-shift. Closing the fishery after the catch can't take
// the basket away or make someone else deliver it.
{
  const p = generateParcel('WILLOW-07');
  let caught, previous, released;
  for (let n = 0; n <= 900; n++) {
    const states = step(p, n / 10, { fishingActive: n >= 30 && !caught });
    states.forEach((s, i) => {
      if (previous?.[i].visible && s.visible) assert.ok(distance(s.pos, previous[i].pos) < 0.55);
      if (s.catchingFish) caught ??= { i, cycle: s.fishCatchCycle };
      if (s.carryingGood === 'fish' || s.workPhase === 'stocking_fish') {
        assert.deepEqual(caught, { i, cycle: s.cycleIdx });
        assert.equal(s.crateKind, 'fish');
        assert.equal(s.standGoodRole, 'fish');
        assert.equal(s.carryingGood, s.handoffComplete ? null : 'fish');
        if (s.handoffComplete) {
          assert.ok(distance(s.pos, p.farmstand.frontPoint) < 0.1);
          released ??= s.dwellProgress;
        }
      }
    });
    previous = states;
  }
  assert.ok(Math.abs(released - release) < 0.04);
}

{
  const p = generateParcel('WILLOW-07');
  const g = graphFor(p);
  const rel = g.getPair(p.farmers[0].id, p.farmers[1].id);
  Object.assign(rel, { stage: 'partners', aRomance: 80, bRomance: 80 });
  let sitters = [];
  for (let t = 0; t < 40 && sitters.length < 2; t += 0.25) {
    sitters = step(p, t, {
      hour: 20.2, lighting: 'moonlit', season: 'summer', weather: 'clear',
      forceStargaze: true, relationshipGraph: g, ignoreStorage: true,
    }).filter((s) => s.state === 'lovers_stargaze');
  }
  assert.equal(sitters.length, 2);
  assert.equal(sitters[0].screenHeading, sitters[1].screenHeading);
  assert.equal(sitters[0].screenHeading, Math.PI * 0.5);
  assert.ok(Math.abs(sitters[0].pos[1] - sitters[1].pos[1]) < 0.05);
}

console.log('✓ Friendship routines, paired gestures, visitor recognition, promotion, cottage routes and handoffs');
