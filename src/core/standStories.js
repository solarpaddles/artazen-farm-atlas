import { formatHour12 } from './almanac.js';
import { hashSeed } from './prng.js';

// A farm day, not a browser date. The wallet and shelves outlive this ledger.
// Never reconstruct income from the short wallet log (it also has away summaries).
function dayNumber(economy, worldHours) {
  return Number.isFinite(worldHours) ? Math.floor(worldHours / 24) : economy.standDay?.day ?? 0;
}

function newDay(economy, day) {
  const regulars = economy.goods.filter((g) => g.role !== 'fish');
  const favorite = regulars[(hashSeed(economy.seed) + day) % regulars.length];
  return { day, favoriteId: favorite?.id, items: {}, recent: [], market: {} };
}

// Called from the writer's frame and the offline quarter-hour slots. Only
// checkpoint market changes, not each tick of the simulation clock.
export function updateStandMarket(economy, worldHours, modifiers) {
  const day = dayNumber(economy, worldHours);
  if (economy.standDay?.day !== day) {
    economy.standDay = newDay(economy, day);
    economy.version++;
  }
  const ledger = economy.standDay;
  if (modifiers) {
    const { demandMult = 1, priceMult = 1, honeyMult = 1, weather = '', eventName = '' } = modifiers;
    const m = ledger.market;
    if (m.demandMult !== demandMult || m.priceMult !== priceMult || m.honeyMult !== honeyMult ||
        m.weather !== weather || m.eventName !== eventName) {
      ledger.market = { demandMult, priceMult, honeyMult, weather, eventName };
      economy.version++;
    }
  }
  return ledger;
}

export function copyStandDay(ledger) {
  if (!Number.isInteger(ledger?.day) || !ledger.items || !Array.isArray(ledger.recent)) return null;
  return {
    day: ledger.day, favoriteId: ledger.favoriteId, market: { ...ledger.market },
    items: Object.fromEntries(Object.entries(ledger.items).map(([id, item]) => [id, { ...item }])),
    recent: ledger.recent.slice(0, 8).map((entry) => ({ ...entry })),
  };
}

// Only committed transactions reach here. Per-good totals survive journal eviction.
export function recordStandEvent(economy, { worldHours, hour, modifiers, ...entry }) {
  const ledger = updateStandMarket(economy, worldHours, modifiers);
  const { goodId, kind, qty, amount, farmerName, farmerId } = entry;
  if (goodId) {
    const item = ledger.items[goodId] ??= {
      stocked: 0, deliveries: 0, sold: 0, sales: 0, customers: 0, stolen: 0,
    };
    if (kind === 'stock') {
      item.stocked += qty;
      item.deliveries++;
      item.farmerName = farmerName;
      item.farmerId = farmerId;
    } else if (kind === 'sale') {
      item.sold += qty;
      item.sales += amount;
      item.customers++;
    } else if (kind === 'robbery') {
      item.stolen += qty;
    }
  }
  const time = formatHour12(hour ?? worldHours % 24);
  ledger.recent.unshift({ ...entry, time, target: 'stand' });
  if (ledger.recent.length > 8) ledger.recent.pop();
}

// A different local favorite each day. Busy shelves earn more room, but
// yesterday's rush can't keep farmers harvesting a full shelf indefinitely.
export function shelfPlan(economy, good, ledger = economy.standDay) {
  const stock = economy.stock[good.id] || 0;
  const sold = ledger?.items[good.id]?.sold || 0;
  const favorite = ledger?.favoriteId === good.id;
  const demand = (ledger?.market.demandMult ?? 1) * (favorite ? 1.5 : 1);
  const target = Math.max(2, Math.min(12, Math.ceil(4 * demand) + Math.min(4, Math.floor(sold / 2))));
  return { stock, favorite, demand, target };
}

export function shelfPrice(good, market) {
  const honey = good.role === 'honey' ? market?.honeyMult ?? 1 : 1;
  return Math.max(2, Math.round(good.basePrice * (market?.priceMult ?? 1) * honey));
}

function marketOutlook({ weather, eventName, demandMult = 1 }) {
  const conditions = [eventName, weather].filter(Boolean).join(' · ');
  const pct = Math.round((demandMult - 1) * 100);
  const traffic = pct ? `Expect ${Math.abs(pct)}% ${pct > 0 ? 'more' : 'fewer'} shoppers` : 'Steady foot traffic expected';
  return conditions ? `${conditions} · ${traffic}` : traffic;
}

function paydayOutlook(economy, day) {
  const dayOfYear = day % 365 + 1;
  const next = economy.getNextPaydayInfo(dayOfYear);
  const last = economy.paydayState;
  if (last?.year === Math.floor(day / 365) && last.dayOfYear === dayOfYear) {
    const shortfall = last.owed - last.paid;
    const text = shortfall ? `Payday fell $${shortfall} short` : `Crew paid $${last.paid} today`;
    return { ...next, status: last.status, paid: last.paid, owed: last.owed, shortfall, text };
  }
  const owed = economy.crewWage;
  const shortfall = Math.max(0, owed - economy.liveEarned);
  const when = next.daysUntil === 0 ? 'today at noon' : `in ${next.daysUntil} ${next.daysUntil === 1 ? 'day' : 'days'}`;
  const text = `Payday ${when} · ${shortfall ? `$${shortfall} still needed` : `$${owed} covered`}`;
  return { ...next, status: 'upcoming', owed, shortfall, text };
}

/** Read-only, including on followers. Customers count purchases, deliveries
 * count handoffs, stocked/sold count units, and sales include visitor tips. */
export function getStandReport(economy, worldHours) {
  const day = dayNumber(economy, worldHours);
  const ledger = economy.standDay?.day === day ? economy.standDay : newDay(economy, day);
  const market = marketOutlook(ledger.market);
  const payday = paydayOutlook(economy, day);
  const totals = { sales: 0, customers: 0, deliveries: 0, stocked: 0, sold: 0, stock: 0, stolen: 0 };
  const goods = economy.goods.map((good) => {
    const { id, name, shortName, icon, unit } = good;
    const item = ledger.items[id];
    const { stock, target, demand, favorite } = shelfPlan(economy, good, ledger);
    const row = {
      id, name, shortName, icon, unit, stock, target, demand, favorite, price: shelfPrice(good, ledger.market),
      sold: item?.sold || 0, stocked: item?.stocked || 0, sales: item?.sales || 0,
      customers: item?.customers || 0, deliveries: item?.deliveries || 0, stolen: item?.stolen || 0,
      farmerName: item?.farmerName, farmerId: item?.farmerId,
    };
    for (const key of Object.keys(totals)) totals[key] += row[key];
    row.status = !stock ? (row.sold && !row.stolen ? 'sold-out' : 'empty')
      : stock >= target ? 'full' : stock <= Math.ceil(target / 3) ? 'low' : 'stocked';
    row.reason = {
      'sold-out': `Sold out · ${row.sold} sold today`,
      empty: row.stolen ? 'Shelf emptied by a bandit' : good.role === 'fish' ? 'Waiting for a catch' : 'Waiting for a delivery',
      low: `Running low · ${stock} left`,
      full: good.role === 'fish' ? 'Well stocked' : 'Shelf full · harvest on hold',
      stocked: favorite ? 'Today’s market favorite' : row.farmerName ? `Stocked by ${row.farmerName}` : 'In stock',
    }[row.status];
    return row;
  });
  const shortages = goods.filter((g) => g.status === 'sold-out' || g.status === 'low');
  const favorite = goods.find((g) => g.favorite);
  const urgent = shortages.find((g) => !g.stock) || shortages[0];
  let headline = market;
  if (payday.status !== 'upcoming' || (payday.daysUntil <= 1 && payday.shortfall)) headline = payday.text;
  else if (urgent) headline = `${urgent.shortName}: ${urgent.reason}`;
  else if (!totals.stock) headline = 'Empty shelves · waiting for the next delivery';
  else if (favorite?.stock) headline = `${favorite.shortName} in demand · ${favorite.stock} on the shelf`;
  return {
    ...totals, day, headline, market, payday, goods, shortages,
    recent: ledger.recent.map((entry) => ({ ...entry })),
  };
}
