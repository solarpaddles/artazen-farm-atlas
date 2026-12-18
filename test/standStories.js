import assert from 'node:assert/strict';
import { generateParcel } from '../src/generator/parcel.js';
import { FARM_TIME_SCALE } from '../src/core/almanac.js';
import { createFarmEconomyRuntime, evaluateEconomicModifiers } from '../src/core/economy.js';
import { getStandReport } from '../src/core/standStories.js';
import { settleFarmerWork, settleVisitors } from '../src/simulation/farmTrade.js';

const parcel = generateParcel('WILLOW-07');
const bornAtRealMs = Date.UTC(2026, 0, 1);
const wallet = (startingFunds = 100) => createFarmEconomyRuntime(parcel, 2026, {
  startingFunds, bornAtRealMs, ignoreStorage: true,
});
const today = 2026 * 8760 + 12 * 24 + 10;
const farmer = parcel.farmers.find((f) => f.worksStand && f.standGoodRole === 'primary');
const tx = { farmerId: farmer.id, farmerName: farmer.shortName, worldHours: today, hour: 10, timeSec: 1 };
const sunny = evaluateEconomicModifiers(parcel, { season: 'summer', weather: 'clear' });
const fair = evaluateEconomicModifiers(parcel, {
  season: 'summer', weather: 'clear', activeEvent: { kind: 'holiday', shortName: 'County Fair' },
});
const snow = evaluateEconomicModifiers(parcel, { season: 'winter', weather: 'snow' });

{
  const e = wallet();
  const honey = e.goods.find((g) => g.role === 'honey');
  const visit = { ...tx, visitKey: 'visit', villagerName: 'Maya', modifiers: fair };
  assert.equal(e.recordVillagerPurchase(visit), null);
  assert.equal(e.recordDelivery({ ...tx, qty: -2 }), null);
  assert.deepEqual(getStandReport(e, today).recent, []);
  e.recordDelivery({ ...tx, good: honey, qty: 2, modifiers: fair });
  const before = getStandReport(e, today);
  assert.equal(before.sales, 0);
  assert.equal(before.deliveries, 1);
  assert.equal(before.stocked, 2);
  assert.match(before.market, /County Fair/);
  assert.equal(before.recent[0].farmerId, farmer.id);
  assert.equal(e.liveEarned, 100);
  const receipt = e.recordVillagerPurchase(visit);
  assert.equal(receipt.unitPrice, before.goods.find((g) => g.id === honey.id).price);
  assert.equal(receipt.revenue, receipt.unitPrice * 2 + 2);
  assert.equal(e.recordVillagerPurchase(visit), null);
  const sold = getStandReport(e, today);
  assert.equal(sold.customers, 1);
  assert.equal(sold.sales, receipt.revenue);
  assert.equal(sold.sales, e.liveEarned - 100);
  assert.equal(sold.shortages[0].sold, 2);
  assert.equal(sold.shortages[0].status, 'sold-out');
  assert.match(sold.recent[0].text, /Maya/);
  assert.equal(sold.recent[0].time, '10:00 AM');
  e.recordFishCatch(tx);
  assert.equal(getStandReport(e, today).deliveries, 1);
  e.recordFishDelivery(tx);
  assert.equal(e.recordFishDelivery(tx), null);
  e.recordDelivery({ ...tx, qty: 3 });
  e.recordBurglarRobbery({ ...tx, eventKey: 'thief' });
  const after = getStandReport(e, today);
  assert.equal(after.stolen, 2);
  assert.equal(after.sales, receipt.revenue);
  assert.equal(after.stock, after.stocked - after.sold - after.stolen);

  // A follower can look across midnight without mutating the writer's ledger.
  const snapshot = e.exportState();
  const follower = wallet();
  follower.applyRemoteState(JSON.parse(JSON.stringify(snapshot)));
  assert.deepEqual(getStandReport(follower, today), after);
  const tomorrow = getStandReport(follower, today + 24);
  assert.equal(tomorrow.sales + tomorrow.sold + tomorrow.deliveries + tomorrow.customers, 0);
  assert.equal(tomorrow.stock, after.stock);
  assert.deepEqual(tomorrow.recent, []);
  assert.deepEqual(follower.exportState(), snapshot);
  const carryover = follower.recordSale({ ...tx, worldHours: today + 24 });
  assert.equal(getStandReport(follower, today + 24).sales, carryover.revenue);
  assert.equal(getStandReport(follower, today + 24).deliveries, 0);
  const legacy = { ...snapshot };
  delete legacy.standDay;
  follower.applyRemoteState(legacy);
  assert.equal(getStandReport(follower, today).sales, 0, 'no fabricated receipts from a legacy log');
  assert.equal(getStandReport(follower, today).stock, after.stock);
}

{
  const e = wallet();
  const notes = [];
  const good = e.goods[0];
  const frame = { worldHours: today, timeSec: 2, farmerStates: [] };
  const work = (cycleIdx, workPhase, modifiers, pos = parcel.farmstand.position) => {
    const state = {
      visible: true, cycleIdx, workPhase, pos, standGoodId: good.id, handoffComplete: workPhase === 'stocking',
    };
    frame.farmerStates[parcel.farmers.indexOf(farmer)] = state;
    settleFarmerWork(parcel, e, frame, [], 10, modifiers, (entry) => notes.push(entry));
  };
  e.recordDelivery({ ...tx, qty: 3, modifiers: snow });
  work(1, 'carrying', snow);
  assert.deepEqual(e.cuts, {}, 'full shelf should leave ripe crops uncut');
  assert.equal(getStandReport(e, today).goods[0].status, 'full');
  work(1, 'stocking', fair);
  assert.equal(e.deliveredCount, 3, 'a change in demand cannot fill an empty basket');
  work(2, 'carrying', fair);
  assert.ok(Object.keys(e.cuts).length);
  work(2, 'stocking', snow, [1000, 1000]);
  assert.equal(e.deliveredCount, 3, 'must reach the counter');
  work(2, 'stocking', snow);
  work(2, 'stocking', snow);
  assert.equal(notes.length, 1, 'deliver a real basket once even if demand subsides');
  assert.equal(notes[0].farmerId, farmer.id);
  const visit = { visitKey: 'test', villager: { name: 'Maya' }, phase: 'browsing', purchaseReady: true };
  settleVisitors(parcel, e, { ...frame, villagers: [visit] }, 10, snow, (entry) => notes.push(entry));
  assert.equal(notes.length, 2);
  assert.ok(notes.every((n) => n.target === 'stand'));
  assert.ok(visit.carryingBag);
  assert.equal(getStandReport(e, today).sold, 1, 'small baskets in poor weather');
  assert.match(getStandReport(e, today).market, /snow/);
}

{
  const e = wallet(5);
  assert.equal(getStandReport(e, today).payday.shortfall, e.crewWage - 5);
  const result = e.processBiweeklyPayday({ dayOfYear: 14, hour: 12 });
  assert.equal(result.status, 'short');
  const report = getStandReport(e, today + 26);
  assert.equal(report.payday.shortfall, result.owed - result.paid);
  assert.equal(report.sales, 0);
  assert.match(report.headline, /short/);
  assert.equal(e.processBiweeklyPayday({ dayOfYear: 14, hour: 12 }), null);
  assert.equal(getStandReport(e, today + 26).recent.length, 1);
}

{
  const birth = { bornAtRealMs, startYear: 2026, startDayOfYear: 365, startHour: 6 };
  const away = (e, h) => e.simulateElapsedAway({ birth, nowMs: bornAtRealMs + h * 3600000 / FARM_TIME_SCALE });
  const all = wallet();
  const split = wallet();
  away(all, 37);
  away(split, 18);
  const morningStock = Object.values(split.stock).reduce((sum, n) => sum + n, 0);
  const finalDay = away(split, 37);
  const now = 2027 * 8760 + 19;
  const report = getStandReport(all, now);
  assert.deepEqual(getStandReport(split, now), report);
  assert.equal(report.sales, finalDay.revenueWhileAway);
  assert.equal(report.stocked, finalDay.stockedWhileAway);
  assert.equal(report.sold, finalDay.soldWhileAway);
  assert.equal(report.stock, morningStock + report.stocked - report.sold - report.stolen);
  assert.ok(report.sales > 0 && report.customers + report.deliveries > report.recent.length);
  assert.equal(away(split, 37), null);
  assert.ok(report.recent.every((event) => !event.text.includes('While away')));
}

{
  const store = new Map();
  globalThis.window = { localStorage: { getItem: (k) => store.get(k), setItem: (k, v) => store.set(k, v) } };
  try {
    const e = createFarmEconomyRuntime(parcel, 2026);
    e.recordDelivery({ ...tx, qty: 4, modifiers: sunny });
    e.recordVillagerPurchase({ ...tx, visitKey: 'saved' });
    const restored = createFarmEconomyRuntime(parcel, 2026);
    assert.deepEqual(getStandReport(restored, today), getStandReport(e, today));
    assert.equal(restored.recordVillagerPurchase({ ...tx, visitKey: 'saved' }), null);
  } finally {
    delete globalThis.window;
  }
}

console.log('✓ Farm stand activity, pressure, payday, calendar rollover, offline totals and reload');
