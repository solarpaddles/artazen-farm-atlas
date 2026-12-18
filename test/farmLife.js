import assert from 'node:assert/strict';
import { generateParcel } from '../src/generator/parcel.js';
import { createFarmEconomyRuntime, evaluateParcelCrewProfile } from '../src/core/economy.js';
import { createFarmRelationshipGraph } from '../src/core/relationships.js';
import { applyDailyRhythm, farmerIntent, journalPages, recordFarmLife, recordVisit, remember, visitRecap } from '../src/core/farmLife.js';

const parcel = generateParcel('WILLOW-07');
const economy = createFarmEconomyRuntime(parcel, 2026, { ignoreStorage: true });
const graph = createFarmRelationshipGraph(parcel, { ignoreStorage: true });
const journals = new Map();
const notes = [];

// Personal journal keeps the first visit even after newer entries roll through.
for (let i = 0; i < 10; i++) {
  remember(journals, parcel.farmers[0].id, { key: `k${i}`, dayIndex: i, siteId: i === 0 ? 'clearing' : undefined, text: `Note ${i}`, kind: 'life' });
}
const pages = journalPages(journals.get(parcel.farmers[0].id));
assert.equal(pages.length, 9);
assert.equal(pages.at(-1).key, 'k0');

// Visiting a woodland site records for both farmers, updates their bond, and dedupes.
const pairIds = parcel.farmers.slice(0, 2).map(f => f.id);
const trip = { farmerIds: pairIds, siteId: 'clearing', activity: 'Picnicking', planId: 'weekend:WILLOW-07:12' };
const frame = {
  worldHours: 12 * 24 + 13,
  farmerStates: parcel.farmers.map(f => pairIds.includes(f.id) ? { outing: { ...trip, phase: 'visiting' } } : {}),
  weekendPlan: null,
};
recordFarmLife(parcel, frame, journals, graph, e => notes.push(e));
recordFarmLife(parcel, frame, journals, graph, e => notes.push(e));
assert.equal(journals.get(pairIds[0]).favoriteSiteId, 'clearing');
assert.equal(graph.getSummariesForFarmer(pairIds[0]).find(r => r.otherId === pairIds[1]).favoriteSiteId, 'clearing');
assert.equal(notes.length, 0, 'pair outing uses the relationship log instead of duplicating in diary');

// Solo outing notes into the diary.
recordVisit(parcel, journals, graph, { farmerIds: [pairIds[0]], siteId: 'oak', activity: 'Reading', planId: 'solo:13' }, 13 * 24 + 14, e => notes.push(e));
assert.equal(notes.length, 1);

// Energy & intent respond to weekend plans and weekly rhythm.
const profile = applyDailyRhythm(evaluateParcelCrewProfile(parcel, { year: 2026, dayOfYear: 13 }), 12 * 24 + 14, journals);
assert.ok(profile.crew[0].energy > 0 && profile.crew[0].energy <= 100);
const intent = farmerIntent(parcel, parcel.farmers[0], profile.crew[0], { outing: { ...trip, phase: 'outbound' } }, economy, null, 12 * 24 + 13);
assert.ok(intent.thought.includes('Hidden Clearing') || intent.thought.includes('woods'));

// While-you-were-away recap filters noisy stock rows and summarizes sales + highlights.
const recap = visitRecap(
  { atMs: 1000, sales: 10, pay: 0, sold: 2 },
  { atMs: 120000, sales: 34, pay: 20, sold: 6 },
  [{ _ord: 90000, kind: 'outing', text: 'Rowan & Bea visited Hidden Clearing' }, { _ord: 95000, kind: 'stock', text: 'noise' }]
);
assert.equal(recap.length, 3);
assert.ok(recap[0].includes('$24'));
assert.ok(recap[2].includes('Hidden Clearing'));

console.log('✓ farmLife checks passed');
