import assert from 'node:assert/strict';
import { generateParcel, SHOWCASE_SEEDS } from '../src/generator/parcel.js';
import { FARM_TIME_SCALE, generateFarmAlmanac, getOrCreateFarmBirth } from '../src/core/almanac.js';
import { cropAppearance, pickCrop } from '../src/core/crops.js';
import { computeCrewPayroll, createFarmEconomyRuntime, getFarmGoodsCatalog } from '../src/core/economy.js';
import { createFarmRelationshipGraph } from '../src/core/relationships.js';
import { applyFarmDiary, loadFarmDiary, pushFarmDiaryEntry } from '../src/core/farmDiary.js';
import { applyLiveVillagerSync, evaluateParcelVillagers, exportVillagerSimSnapshot } from '../src/render/villagers.js';
import { evaluateFarmFrame, recordSharedLeisure } from '../src/simulation/farmFrame.js';
import { startFarmSession } from '../src/simulation/farmSession.js';
import { settleFarmerWork, settleVisitors } from '../src/simulation/farmTrade.js';
import { farmProfile, FarmRoom } from '../worker/src/farmRoom.js';

const start = Date.UTC(2026, 11, 9);
const hourMs = 3600000 / FARM_TIME_SCALE;
const parcel = generateParcel('WILLOW-07');
const birth = { seed: parcel.seed, bornAtRealMs: start, startYear: 2026, startDayOfYear: 364, startHour: 8 };
const memory = { ignoreStorage: true, bornAtRealMs: start };
const wallet = () => createFarmEconomyRuntime(parcel, 2026, memory);
const graph = () => createFarmRelationshipGraph(parcel, memory);
const mods = { priceMult: 1, yieldMult: 1, honeyMult: 1 };
const json = (value) => JSON.parse(JSON.stringify(value));

for (const seed of Object.keys(SHOWCASE_SEEDS)) {
  const p = generateParcel(seed);
  const compact = farmProfile(p);
  const year = generateFarmAlmanac(p, { year: 2027 });
  const compactYear = generateFarmAlmanac(compact, { year: 2027 });
  assert.deepEqual(getFarmGoodsCatalog(compact), getFarmGoodsCatalog(p));
  assert.deepEqual(computeCrewPayroll(compact), computeCrewPayroll(p));
  assert.deepEqual(compactYear.days, year.days);
  assert.deepEqual(getOrCreateFarmBirth(compact, compactYear, start, memory), getOrCreateFarmBirth(p, year, start, memory));
}

// Use real actor timelines, not just stand method calls. Exercise a promotion
// with a full basket between pickup and release.
{
  let market = wallet();
  let carried = false;
  const feed = [];
  for (let i = 0; i < 2400; i++) {
    const frame = evaluateFarmFrame(parcel, i / 10, {
      hour: 10, worldHours: 10 + i / 3600, weather: 'clear', purchasedVisits: market.villagerVisitsSeen,
    });
    const before = market.deliveredCount;
    settleFarmerWork(parcel, market, frame, [], 10, mods);
    if (!carried && market.lastCarryingCycleSeen.size) {
      const snapshot = json(market.exportState());
      market = wallet();
      market.applyRemoteState(snapshot);
      assert.deepEqual(json(market.exportState()), snapshot);
      carried = true;
    }
    if (market.deliveredCount !== before) {
      assert.ok(frame.farmerStates.some((st) => st.handoffComplete));
      const delivered = market.deliveredCount;
      settleFarmerWork(parcel, market, frame, [], 10, mods);
      assert.equal(market.deliveredCount, delivered);
    }
    settleVisitors(parcel, market, frame, 10, mods, (entry) => feed.push(entry));
    for (const v of frame.villagers) {
      if (v.carryingBag) assert.ok(market.villagerVisitsSeen.has(v.visitKey));
    }
  }
  assert.ok(carried && market.deliveredCount && market.soldCount && Object.keys(market.cuts).length);
  assert.equal(Object.values(market.stock).reduce((a, b) => a + b, 0), market.deliveredCount - market.soldCount);
  assert.equal(feed.length, market.villagerSalesCount);
  assert.equal(market.liveEarned, market.startingFunds + market.totalEarned);
  const visit = { visitKey: 'empty', phase: 'browsing', purchaseReady: true, villager: { name: 'Maya' } };
  settleVisitors(parcel, wallet(), { villagers: [visit], timeSec: 1 }, 10, mods, () => assert.fail('false sale'));
  assert.ok(!visit.carryingBag);
}

{
  const cuts = {};
  assert.ok(pickCrop(parcel, cuts, 8));
  const [id] = Object.keys(cuts);
  assert.equal(cropAppearance(cuts, 8)[id].fullness, 0);
  assert.ok(cropAppearance(cuts, 8 + cuts[id].duration / 2)[id].growth > 0.5);
  assert.deepEqual(cropAppearance(cuts, 10), {});
  const market = wallet();
  const fisher = { farmerId: 'angler', farmerName: 'Bea', timeSec: 4 };
  assert.equal(market.recordFishDelivery(fisher), null);
  market.recordFishCatch(fisher);
  const next = wallet();
  next.applyRemoteState(json(market.exportState()));
  assert.equal(next.recordFishDelivery(fisher).revenue, 0);
  assert.equal(next.recordFishDelivery(fisher), null);
}

// A winter outing includes several tugs, but only one basket for the stand.
{
  const winter = generateParcel(parcel.seed);
  const market = wallet();
  let drilled = false;
  let carried = false;
  for (let i = 0; i < 800 && !market.lastFishDropSeen.size; i++) {
    const frame = evaluateFarmFrame(winter, i * 0.15, {
      season: 'winter', hour: 10, worldHours: 10 + i / 2400, forceIceFishing: !drilled,
    });
    drilled ||= Boolean(frame.activeIceHole);
    carried ||= frame.farmerStates.some((s) => s.onFrozenIce && s.carryingGood === 'fish');
    settleFarmerWork(winter, market, frame, [], 10, mods);
  }
  assert.ok(drilled && carried);
  assert.equal(market.fishCount, 1);
  assert.equal(market.stock.fresh_pond_fish, 1);
  assert.equal(market.pendingFishByFarmer.size, 0);
  assert.equal(market.liveEarned, market.startingFunds);
}

// Being near a bench isn't enough. Only actually sitting together counts.
{
  const bonds = graph();
  const visitor = { visitKey: 'abc', villager: { id: 'maya', name: 'Maya' }, activity: 'bench', sitting: true, pos: [1, 0] };
  const frame = { villagers: [visitor], farmerStates: [{ pos: [0, 0], visible: true, benchPhase: 'sitting' }] };
  for (let i = 0; i <= 60; i++) {
    recordSharedLeisure(parcel, { ...frame, timeSec: i / 10 }, bonds, '2026:1', '9:00 AM');
    if (i < 20) assert.equal(bonds.version, 0);
  }
  assert.equal(bonds.version, 1);
  const follower = graph();
  follower.applyRemoteState(json(bonds.exportState()));
  assert.ok(follower.getVisitorFamiliarity('maya', parcel.farmers[0].id) > 0);
  assert.equal(follower.version, 1);
  applyFarmDiary(parcel.seed, [{ text: 'Old story', atMs: start, dedupeKey: 'old' }]);
  pushFarmDiaryEntry(parcel.seed, { text: 'New story', dedupeKey: 'new' });
  assert.equal(pushFarmDiaryEntry(parcel.seed, { text: 'Old story', dedupeKey: 'old' }), null);
  assert.equal(loadFarmDiary(parcel.seed).length, 2);
}

// A late viewer must see the same dance, even after the original invitation
// expired. A visitor who already headed home must not appear again mid-party.
{
  const host = generateParcel('CLOVER-19');
  const guest = generateParcel(host.seed);
  const names = new Map();
  const view = (group) => group.map((v) => [v.visitKey, v.villager.id, v.phase, v.pos]);
  let joins = 0;
  for (let t = 0; t < 2000; t += 0.5) {
    const party = t % 100 < 20;
    const visitors = evaluateParcelVillagers(host, t, { squareDanceBoost: party, squarePartyMode: party });
    assert.equal(new Set(visitors.map((v) => v.villager.id)).size, visitors.length);
    for (const { visitKey, villager } of visitors) {
      if (names.has(visitKey)) assert.equal(names.get(visitKey), villager.id);
      names.set(visitKey, villager.id);
    }
    const snap = exportVillagerSimSnapshot(host);
    if (!visitors.some((v) => v.dancing && snap.squarePlans[v.visitKey]?.partyExtended)) continue;
    joins++;
    applyLiveVillagerSync(guest, json(snap));
    assert.deepEqual(view(evaluateParcelVillagers(guest, t)), view(visitors), `late arrival at ${t}s`);
  }
  assert.ok(joins > 100);
}

const end = start + 16 * 24 * hourMs;
const whole = wallet();
const friends = graph();
const result = whole.simulateElapsedAway({ birth, nowMs: end, relationships: friends });
assert.equal(result.paydaysProcessed, 2);
assert.deepEqual(whole.paidPeriods, ['2026:p26', '2027:p1']);
assert.ok(whole.paydayState.paid > 0);
assert.equal(whole.simulateElapsedAway({ birth, nowMs: end }), null);
assert.equal(whole.simulateElapsedAway({ birth, nowMs: start }), null);
assert.equal(whole.lastSimulatedRealMs, end);
assert.ok(friends.version > 0);
const split = wallet();
const otherFriends = graph();
for (const t of [start + 37500, start + 777777, end - 100001, end]) {
  split.simulateElapsedAway({ birth, nowMs: t, relationships: otherFriends });
}
for (const key of ['liveEarned', 'totalPayroll', 'stock', 'paidPeriods', 'paydayState', 'cuts', 'soldCount', 'deliveredCount']) {
  assert.deepEqual(whole[key], split[key], `splitting the absence changed ${key}`);
}
assert.deepEqual(otherFriends.pairs, friends.pairs);
assert.equal(split.popups.length, 0);
const restored = wallet();
restored.applyRemoteState(json(whole.exportState()));
assert.deepEqual(restored.paydayState, whole.paydayState);
restored.applyRemoteState(wallet().exportState());
assert.equal(restored.paydayState, null);
const longReturn = start + 365 * 24 * hourMs;
assert.equal(restored.simulateElapsedAway({ birth, nowMs: longReturn }).elapsedFarmHours, 30 * 24);
assert.equal(restored.year, 2027);
assert.equal(restored.simulateElapsedAway({ birth, nowMs: longReturn }), null);

// Simulate sleep with no page lifecycle events, both offline and against a
// legacy welcome that lacks the current checkpoint protocol.
for (const legacyServer of [false, true]) {
  const originalNow = Date.now;
  const originalSocket = globalThis.WebSocket;
  let session;
  try {
    let now = start;
    Date.now = () => now;
    let socket;
    globalThis.WebSocket = class extends EventTarget {
      constructor() { super(); socket = this; }
      close() { this.closed = true; }
    };
    const economy = wallet();
    let changes = 0;
    session = startFarmSession({
      parcel, economy, birth, relationships: graph(), moods: {},
      baseUrl: legacyServer ? 'http://localhost' : '',
      onChange() { changes++; },
      onBirth() { assert.fail('accepted an incompatible shared farm'); },
    });
    if (legacyServer) {
      const data = JSON.stringify({ type: 'welcome', isLeader: true, serverNowMs: start, state: { farmBirth: birth } });
      socket.dispatchEvent(new MessageEvent('message', { data }));
      assert.ok(socket.closed);
    }
    session.beforeFrame();
    assert.equal(session.isFollower(), false);
    now = end;
    session.beforeFrame();
    assert.equal(economy.liveEarned, whole.liveEarned);
    assert.deepEqual(economy.stock, whole.stock);
    assert.deepEqual(economy.paidPeriods, whole.paidPeriods);
    now += 16;
    session.beforeFrame();
    assert.equal(changes, 2, 'only initial visit and return should run catch-up');
    assert.equal(economy.lastSimulatedRealMs, end);
  } finally {
    Date.now = originalNow;
    globalThis.WebSocket = originalSocket;
    session?.disconnect();
  }
}

// A real room with fake time, in-memory sockets, and storage that can only
// write a single checkpoint. Any attempt to schedule an alarm fails the test.
class Viewer {
  messages = [];
  serializeAttachment(meta) { this.attachment = json(meta); }
  send(message) { this.messages.push(JSON.parse(message)); }
  get last() { return this.messages.at(-1); }
}
const writes = [];
const storage = { put(key, data) { assert.equal(key, 'farmState'); writes.push(json(data)); } };
const legacy = {
  v: 1, seed: parcel.seed, farmBirth: birth, lastSimulatedRealMs: start, economy: wallet().exportState(),
  relationships: graph().exportState(),
};
const room = new FarmRoom(storage, parcel.seed, legacy, start);
const first = new Viewer();
const second = new Viewer();
room.join(first, start);
await room.leave(first, start);
assert.equal(writes.length, 1);
room.join(first, end);
const lease = first.last.lease;
assert.deepEqual(first.last.state.economy.stock, whole.stock);
assert.equal(first.last.state.economy.liveEarned, whole.liveEarned);
assert.deepEqual(first.last.state.economy.paydayState, whole.paydayState);
assert.deepEqual(first.last.state.relationships, json(friends.exportState()));
assert.ok(first.last.state.diary[0].text.includes('While away'));
room.join(second, end + 1);
assert.deepEqual(second.last.state, first.messages.at(-2).state);
assert.equal(writes.length, 1, 'no idle writes or additional write for a second viewer');
const checkpoint = { type: 'checkpoint', lease, seq: 1, state: { farmerSim: { localTimes: [1, 2, 3] } } };
await room.receive(first, checkpoint, end + 2);
const revision = room.state.serverVersion;
await room.receive(first, checkpoint, end + 3);
await room.receive(second, { ...checkpoint, seq: 2 }, end + 4);
assert.equal(room.state.serverVersion, revision);
for (let i = 2; i <= 120; i++) {
  await room.receive(first, { ...checkpoint, seq: i }, end + i * 500);
}
assert.equal(writes.length, 2, '120 actor updates should be coalesced');
await room.leave(first, end + 60001);
assert.equal(second.last.type, 'welcome');
assert.equal(second.last.isLeader, true);
assert.deepEqual(second.last.state.farmerSim.localTimes, [1, 2, 3]);
const oldLease = second.last.lease;
const thaw = end + 6 * hourMs;
await room.receive(second, { ...checkpoint, lease: oldLease }, thaw);
assert.notEqual(second.last.lease, oldLease);
const caughtUp = json(room.state);
await room.receive(second, { ...checkpoint, lease: oldLease, seq: 200 }, thaw + 1);
assert.deepEqual(json(room.state), caughtUp, 'stale writer overwrote a recovered farm');
await room.leave(second, thaw + 2);
assert.equal(writes.length, 3);
const cold = new FarmRoom(storage, parcel.seed, writes.at(-1), thaw);
cold.join(first, thaw);
assert.deepEqual(first.last.state, caughtUp, 'cold load replayed elapsed time');
const frozenLease = first.last.lease;
cold.join(second, thaw + 1);
await cold.receive(second, { type: 'claim_leader' }, thaw + 3000);
assert.equal(second.last.isLeader, false);
await cold.receive(second, { type: 'claim_leader' }, thaw + 15000);
assert.equal(second.last.isLeader, true);
assert.equal(first.last.isLeader, false);
assert.deepEqual(first.last.state, second.last.state);
await cold.receive(first, { ...checkpoint, lease: frozenLease, seq: 999 }, thaw + 15001);
assert.equal(cold.state.serverVersion, second.last.state.serverVersion);
console.log('✓ Live receipts, regrowth, shared breaks, cross-year wages, idle storage, handoff and stale writer recovery');
