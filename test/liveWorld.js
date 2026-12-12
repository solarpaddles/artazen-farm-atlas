import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { connectFarmWorldSync } from '../src/core/worldSync.js';
import { createFarmEconomyRuntime } from '../src/core/economy.js';
import { createFarmRelationshipGraph } from '../src/core/relationships.js';
import { generateParcel } from '../src/generator/parcel.js';
import { exportFarmerSimSnapshot } from '../src/render/farmers.js';
import { evaluateFarmFrame } from '../src/simulation/farmFrame.js';
import { startFarmSession, worldSeconds } from '../src/simulation/farmSession.js';

// Only run against Wrangler on loopback. Use a fresh local farm per run.
const baseUrl = 'http://127.0.0.1:8787';
const seed = `TEST-${Date.now()}`;
const clients = [];

async function until(predicate, message) {
  const end = Date.now() + 5000;
  while (!predicate() && Date.now() < end) await delay(25);
  assert.ok(predicate(), message);
}

async function open() {
  const welcomes = [];
  const state = {};
  const sync = connectFarmWorldSync(seed, {
    baseUrl,
    onRemoteState(patch, meta) {
      Object.assign(state, patch);
      if (meta.isWelcome) welcomes.push(structuredClone(state));
    },
  });
  clients.push(sync);
  await until(() => welcomes.length, 'No welcome. Start the local Wrangler server on port 8787.');
  return { sync, welcomes, state };
}

// Exercise the same hydration and frame boundaries as the illustrated view.
async function watch() {
  const parcel = generateParcel(`FRAME-${seed}`);
  const economy = createFarmEconomyRuntime(parcel, 2026, { ignoreStorage: true });
  const relationships = createFarmRelationshipGraph(parcel, { ignoreStorage: true });
  const viewer = { parcel, economy, relationships, moods: { snack: new Map() } };
  const session = startFarmSession({
    ...viewer, baseUrl, onChange() {},
    onBirth(birth) { viewer.birth = birth; },
    onStatus(status) { viewer.status = status; },
  });
  clients.push(session);
  await until(() => viewer.status?.connected, 'session never joined');
  return { viewer, session };
}

try {
  const first = await open();
  assert.ok(first.sync.isLeader());
  const second = await open();
  await until(() => first.sync.getViewerCount() === 2, 'second watcher missing');
  assert.equal(second.sync.isLeader(), false);
  assert.equal(second.sync.sendCheckpoint(() => assert.fail('follower serialized a save')), false);
  assert.deepEqual(first.state.farmBirth, second.state.farmBirth);
  const entry = { atMs: Date.now(), text: 'A quiet afternoon', dedupeKey: seed };
  const marker = { v: 1, localTimes: [15, 32] };
  first.sync.sendCheckpoint(() => ({ diary: [entry], farmerSim: marker }));
  await until(() => second.state.diary[0]?.dedupeKey === seed, 'second watcher missed the diary');
  first.sync.disconnect();
  await until(() => second.sync.isLeader(), 'remaining viewer did not take over');
  assert.deepEqual(second.welcomes.at(-1).farmerSim.localTimes, marker.localTimes);
  assert.equal(second.sync.getViewerCount(), 1);
  const last = { ...entry, text: 'The last basket', dedupeKey: `${seed}-last` };
  second.sync.sendCheckpoint(() => ({ diary: [last, entry] }), { force: true });
  second.sync.disconnect();
  const read = async () => (await fetch(`${baseUrl}/api/farm/${seed}/state`)).json();
  const deadline = Date.now() + 3000;
  while ((await read()).viewerCount && Date.now() < deadline) await delay(50);
  assert.equal((await read()).viewerCount, 0);
  const next = await open();
  assert.ok(next.sync.isLeader());
  assert.deepEqual(next.state.diary, [last, entry]);
  assert.deepEqual(next.state.farmBirth, first.state.farmBirth);
  console.log('✓ Local WebSockets: two viewers, promotion, final snapshot, empty room and return');

  const a = await watch();
  const b = await watch();
  assert.ok(!a.session.isFollower() && b.session.isFollower());
  a.session.beforeFrame();
  const { parcel, economy, moods } = a.viewer;
  const timeSec = worldSeconds(a.session.getServerNowMs());
  evaluateFarmFrame(parcel, timeSec, { hour: 11, worldHours: 11 });
  const snapshot = exportFarmerSimSnapshot(parcel);
  const id = parcel.farmers[0].id;
  moods.snack.set(id, timeSec + 10);
  economy.recordDelivery({ farmerName: 'Maya', good: economy.goods[0], timeSec, qty: 2 });
  a.session.afterFrame();
  await until(() => b.viewer.economy.deliveredCount === 2, 'saleable stock not shared');
  assert.deepEqual(exportFarmerSimSnapshot(b.viewer.parcel).localTimes, snapshot.localTimes);
  assert.equal(b.viewer.moods.snack.get(id), timeSec + 10);
  assert.deepEqual(b.viewer.birth, a.viewer.birth);
  economy.recordVillagerPurchase({ visitKey: 'visit-one', timeSec });
  a.session.disconnect();
  await until(() => !b.session.isFollower(), 'second session never promoted');
  const promoted = b.viewer.economy;
  assert.equal(promoted.liveEarned, economy.liveEarned);
  assert.ok(promoted.liveEarned > promoted.startingFunds);
  assert.equal(promoted.recordVillagerPurchase({ visitKey: 'visit-one', timeSec }), null);
  console.log('✓ Live sessions: matching actor clocks, moods, stock and no duplicate purchase on promotion');
} finally {
  for (const sync of clients) sync.disconnect();
}
