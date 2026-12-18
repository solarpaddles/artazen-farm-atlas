import { formatDayOfYear, formatHour12 } from './almanac.js';
import { farmWeekday } from './farmWeek.js';
import { shelfPlan } from './standStories.js';

const familiarPlaces = { porch: 'Cottage Porch', bench: 'Riverside Bench', square: 'Farm Square' };
const stations = {
  barn: 'the barn', watermill: 'the mill', greenhouse: 'the greenhouse', winery: 'the winery',
  apiary: 'the hives', pasture: 'the pasture', cottage: 'the cottage', main_farm: 'the fields',
};

export function placeName(parcel, id) {
  return parcel.woodland?.sites.find(s => s.id === id)?.name || familiarPlaces[id] || 'the woods';
}

// The feed rolls over quickly. Give each farmer a small, separate journal so a
// busy day at the counter doesn't erase their first visit to a clearing.
export function remember(journals, id, entry) {
  if (!id || !entry.text) return false;
  const old = journals.get(id) || {};
  const pages = old.pages || [];
  if (pages.some(p => p.key === entry.key)) return false;
  const next = { ...old, pages: [entry, ...pages].slice(0, 8) };
  if (entry.siteId) {
    const visits = { ...old.visits };
    visits[entry.siteId] = (visits[entry.siteId] || 0) + 1;
    next.visits = visits;
    next.favoriteSiteId = Object.keys(visits).sort((a, b) => visits[b] - visits[a])[0];
    next.lastTripDay = entry.dayIndex;
    next.firstTrip ??= entry;
  }
  if (entry.kind === 'stock') next.firstDelivery ??= entry;
  journals.set(id, next);
  return true;
}

export function journalPages(journal) {
  const pages = journal?.pages?.slice() || [];
  for (const first of [journal?.firstTrip, journal?.firstDelivery]) {
    if (first && !pages.some(p => p.key === first.key)) pages.push(first);
  }
  return pages;
}

export function recordVisit(parcel, journals, graph, trip, worldHours, note) {
  const dayIndex = Math.floor(worldHours / 24);
  const { farmerIds, siteId, activity, planId } = trip;
  const group = farmerIds.map(id => parcel.farmers.find(f => f.id === id)).filter(Boolean);
  if (!group.length || group.some(f => journals.get(f.id)?.lastTripDay === dayIndex)) return false;
  const siteName = placeName(parcel, siteId);
  const names = group.map(f => f.shortName || f.name).join(' & ');
  const text = `${names} at ${siteName} · ${activity}`;
  const timeLabel = formatHour12(worldHours % 24);
  const dayOfYear = dayIndex % 365 + 1;
  const key = `outing:${planId}`;
  for (const farmer of group) {
    remember(journals, farmer.id, { key, dayIndex, siteId, text, kind: 'outing' });
  }
  const shared = group.length > 1 && graph?.recordOuting({
    farmerIds, siteId, siteName, activity, planId, year: Math.floor(dayIndex / 365), dayOfYear, timeLabel,
  });
  if (!shared?.recorded) note({ text, siteId, dayIndex, icon: '🌲', kind: 'outing', time: timeLabel,
    farmerId: farmerIds[0], otherId: farmerIds[1], dedupeKey: key });
  return true;
}

// Plans aren't memories. Both participants have to actually arrive.
export function recordFarmLife(parcel, frame, journals, graph, note) {
  const { worldHours, farmerStates, weekendPlan } = frame;
  const dayIndex = Math.floor(worldHours / 24);
  const hour = worldHours % 24;
  if (weekendPlan?.dayIndex === dayIndex + 1 && hour >= 12 && hour < 21) {
    const [farmerId, otherId] = weekendPlan.farmerIds;
    if (journals.get(farmerId)?.planDay !== dayIndex) {
      journals.set(farmerId, { ...journals.get(farmerId), planDay: dayIndex });
      note({ farmerId, otherId, dayIndex, icon: '🧺', kind: 'plans',
        text: `Saturday plans · ${weekendPlan.description}`, dedupeKey: `plans:${dayIndex}` });
    }
  }
  const trip = farmerStates.find(st => st?.outing?.phase === 'visiting')?.outing;
  if (!trip || journals.get(trip.farmerIds[0])?.lastTripDay === dayIndex) return;
  if (trip.farmerIds.every(id => {
    const outing = farmerStates[parcel.farmers.findIndex(f => f.id === id)]?.outing;
    return outing?.phase === 'visiting' && outing.planId === trip.planId;
  })) recordVisit(parcel, journals, graph, trip, worldHours, note);
}

// An estimate, not another clock to sync. A late shift costs energy; a real
// rest or trip restores it. Break preferences feed the existing route clock.
export function applyDailyRhythm(profile, worldHours, journals) {
  const day = farmWeekday(worldHours);
  const hour = worldHours % 24;
  const weekend = day === 'Sunday' || day === 'Saturday';
  for (const m of profile.crew) {
    const rested = journals.get(m.farmerId)?.lastTripDay === Math.floor(worldHours / 24);
    const morning = hour < 6 ? 35 + hour * 10 : 95 - (hour - 6) * (weekend ? 3 : 4);
    const boost = m.happinessDrivers.some(d => ['Bench break', 'Pet cuddle'].includes(d.label)) ? 10 : 0;
    m.energy = Math.round(Math.max(5, Math.min(100, morning + (m.happiness - 50) / 5 + boost + (rested ? 15 : 0))));
    const extra = day === 'Sunday' ? 0.24 : weekend ? 0.14 : day === 'Friday' && hour >= 16 ? 0.08 : 0;
    m.effectiveBreakShare = Math.min(1, m.breakShare + extra + (m.energy < 38 ? 0.12 : 0));
    m.favoriteSiteId = journals.get(m.farmerId)?.favoriteSiteId;
  }
  return profile;
}

export function farmerIntent(parcel, farmer, member, st, economy, plan, worldHours) {
  const leg = farmer.itinerary?.[st?.legIdx ?? 0] || farmer;
  const good = economy.goods.find(g => g.id === (st?.standGoodId || leg.standGoodId));
  const place = stations[leg.stationKind] || 'the farm';
  const product = good?.shortName || 'produce';
  const low = good && !economy.stock[good.id];
  const plans = plan?.farmerIds.includes(farmer.id) && worldHours < plan.dayIndex * 24 + plan.startHour;
  const later = plans ? `${plan.dayIndex > Math.floor(worldHours / 24) ? 'Tomorrow' : 'Today'} at ${formatHour12(plan.startHour)} · ${plan.activity}` : '';
  let thought, next, icon;
  if (st?.outing) {
    const { phase, siteId, activity } = st.outing;
    const name = placeName(parcel, siteId);
    thought = phase === 'visiting' ? 'I want to remember this spot.' : phase === 'returning' ? 'Time to head back.' : `Off to ${name}!`;
    next = phase === 'outbound' ? activity : phase === 'visiting' ? 'Head back to the farm' : 'Resume chores';
    icon = '🌿';
  } else if (st?.state === 'sleeping') {
    thought = 'Just five more minutes…';
    next = 'Morning chores';
    icon = '🌙';
  } else if (st?.workPhase === 'carrying' && !st.carryingGood) {
    const full = good && economy.stock[good.id] >= shelfPlan(economy, good).target;
    thought = full ? 'The shelf is full. I’ll leave this batch for later.' : 'Nothing to take this round.';
    next = 'Return with an empty basket';
    icon = '🌱';
  } else if (st?.carryingGood || st?.workPhase === 'stocking') {
    thought = low ? `We’re out of ${product.toLowerCase()} at the stand.` : 'I hope someone takes these home today.';
    next = st.handoffComplete ? `Back to ${place}` : 'Stock the roadside stand';
    icon = good?.icon || '🧺';
  } else if (['kissing', 'flirting', 'lovers_picnic', 'bench_date'].includes(st?.state)) {
    thought = 'I could stay here a little longer.';
    icon = '💕';
  } else if (['chatting', 'joking', 'comforting', 'apologizing'].includes(st?.state)) {
    thought = st.state === 'comforting' ? 'I hope that helped.' : 'It’s good to talk.';
    icon = '💬';
  } else if (st?.workPhase === 'gathering' && leg.worksStand) {
    thought = low ? `The stand needs more ${product.toLowerCase()}.` : `A fresh basket of ${product.toLowerCase()} for the stand.`;
    next = 'Take the basket to the stand if ready';
    icon = good?.icon || '🌱';
  } else if (plans) {
    thought = `Can’t wait for ${placeName(parcel, plan.siteId)}.`;
    icon = '🧺';
  } else if (member.energy < 38) {
    thought = 'My feet could use a rest.';
    icon = '💤';
  } else if (member.favoriteSiteId) {
    thought = `I’d love to go back to ${placeName(parcel, member.favoriteSiteId)}.`;
    icon = '🌲';
  } else {
    thought = member.happiness < 40 ? 'One little job at a time.' : member.temperament?.funny > 65
      ? 'I’ve got a new joke for lunch.' : 'A little care goes a long way.';
    icon = '🌾';
  }
  if (!next && st?.workPhase === 'returning') next = `Back to ${place}`;
  if (!next && st?.state === 'indoors') next = `Leave the cottage for ${place}`;
  return { thought, icon, next, later };
}

export function memoryDate(dayIndex) {
  return Number.isFinite(dayIndex) ? formatDayOfYear((dayIndex % 365) + 1) : '';
}

// Per-viewer, not per-room. Other visitors may have kept this farm running.
export function visitSnapshot(economy, now) {
  return { atMs: now, sales: economy.totalEarned, pay: economy.totalPayroll, sold: economy.soldCount };
}

export function visitRecap(last, now, entries) {
  if (!last || !(now.atMs - last.atMs >= 60000)) return [];
  const items = [];
  if (now.sales > last.sales) items.push(`Visitors spent $${now.sales - last.sales} on ${now.sold - last.sold} goods.`);
  if (now.pay > last.pay) items.push(`The crew collected $${now.pay - last.pay} in wages.`);
  for (const e of entries) {
    if (e._ord <= last.atMs || e._ord > now.atMs || ['away', 'stock', 'visit', 'payroll'].includes(e.kind)) continue;
    if (!items.includes(e.text)) items.push(e.text);
    if (items.length >= 4) break;
  }
  return items;
}
