import { createRng } from './prng.js';
import {
  FARM_TIME_SCALE, evaluateTemperatureAtHour, evaluateWeatherAtHour,
  formatHour12, generateFarmAlmanac, getFarmNowMoment,
} from './almanac.js';
import { pickCrop } from './crops.js';
import { banditKey, getYearlyBanditNights } from './banditNights.js';
import { recordStandEvent, shelfPlan, shelfPrice, updateStandMarket } from './standStories.js';

const HOUR_MS = 3600000 / FARM_TIME_SCALE;
const HISTORY_HOURS = 30 * 24;

export function farmHours(moment) {
  return moment.year * 8760 + (moment.dayOfYear - 1) * 24 + (moment.exactHour ?? moment.hour);
}

export function deposit(economy, good, qty, {
  worldHours, hour, modifiers, farmerName = 'A farmer', farmerId, catchName,
} = {}) {
  economy.stock[good.id] = (economy.stock[good.id] || 0) + qty;
  economy.stockedCount += qty;
  economy.deliveredCount += qty;
  recordStandEvent(economy, {
    hour, worldHours, modifiers, kind: 'stock', goodId: good.id, qty, farmerName, farmerId,
    icon: good.icon, text: `${farmerName} delivered ${catchName || `${qty}× ${good.shortName}`}`,
  });
}

function weightedPick(goods, rng, weight) {
  const weights = goods.map(weight);
  let roll = rng() * weights.reduce((sum, w) => sum + w, 0);
  for (let i = 0; i < goods.length; i++) {
    roll -= weights[i];
    if (roll < 0) return goods[i];
  }
  return null;
}

export function sellStock(economy, modifiers, preferGoodId = null, tip = 2, {
  worldHours, hour, visitKey, villagerName = 'A shopper',
} = {}) {
  if (economy.deliveredCount <= 0) return null;
  const available = economy.goods.filter((g) => economy.stock[g.id] > 0);
  if (!available.length) return null;
  const ledger = updateStandMarket(economy, worldHours, modifiers);
  const rng = createRng(`${economy.seed}:basket:${visitKey ?? economy.soldCount}`);
  // An abundant display attracts buyers, but a smaller shelf can still sell.
  const good = available.find((g) => g.id === preferGoodId) ||
    weightedPick(available, rng, (g) => {
      const { stock, favorite } = shelfPlan(economy, g);
      return Math.sqrt(stock) * (favorite ? 2 : 1);
    });
  const { stock, demand } = shelfPlan(economy, good);
  const qty = stock >= (demand >= 1.4 ? 2 : demand < 0.8 ? 5 : 3) ? 2 : 1;
  const unitPrice = shelfPrice(good, ledger.market);
  const revenue = unitPrice * qty + tip;
  economy.stock[good.id] -= qty;
  economy.liveEarned += revenue;
  economy.totalEarned += revenue;
  economy.soldCount += qty;
  if (tip) economy.villagerSalesCount++;
  recordStandEvent(economy, {
    hour, worldHours, kind: 'sale', goodId: good.id, qty, unitPrice, amount: revenue, icon: '🛍️',
    text: `${villagerName} bought ${qty}× ${good.shortName} for $${revenue}${stock === qty ? ' · sold out' : ''}`,
  });
  return { good, qty, unitPrice, revenue };
}

function afternoonBreak(relationships, farmers, rng, year, dayOfYear, atMs) {
  if (!relationships || farmers.length < 2 || !rng.chance(0.35)) return;
  const farmerA = rng.pick(farmers);
  const farmerB = rng.pick(farmers.filter((f) => f.id !== farmerA.id));
  const pair = relationships.getPair(farmerA.id, farmerB.id);
  if (!pair || pair.betrayed || pair.lastDayKey === `${year}:${dayOfYear}`) return;
  const kind = relationships.getFriendRoutine(farmerA.id, farmerB.id) ? 'snack_share' : 'chore_help';
  relationships.recordSocialMoment({ farmerA, farmerB, kind, year, dayOfYear, timeLabel: formatHour12(16) });
  if (relationships.log[0]) relationships.log[0].atMs = atMs;
}

// Resolve (last checkpoint, now] on the farm's calendar, never the viewer's
// wall-clock timezone. Stable slot seeds make a split absence additive.
// This is a ledger, not a replay of individual steps, poses or particles.
export function advanceFarmHours(economy, parcel, { almanac, birth, nowMs = Date.now(), relationships }, modifiersFor) {
  const fromMs = Math.max(economy.lastSimulatedRealMs, birth?.bornAtRealMs ?? 0);
  if (!(nowMs > fromMs)) return null;
  const elapsedRealMs = nowMs - fromMs;
  const elapsedFarmHours = Math.min(HISTORY_HOURS, elapsedRealMs / HOUR_MS);
  const endMoment = getFarmNowMoment(almanac, new Date(nowMs), birth);
  const end = farmHours(endMoment);
  const start = end - elapsedFarmHours;
  const before = {
    balance: economy.liveEarned, delivered: economy.deliveredCount, sold: economy.soldCount,
    revenue: economy.totalEarned, payroll: economy.totalPayroll, paydays: economy.paydayCount,
  };
  const farmers = parcel.farmers || [];
  const workers = farmers.filter((f) => f.worksStand);
  if (!workers.length && farmers.length) workers.push(farmers[0]);
  const goods = economy.goods.filter((g) => g.role !== 'fish');
  let calendar = almanac;
  for (let slot = Math.floor(start * 4) + 1; slot <= Math.floor(end * 4); slot++) {
    const h = slot / 4;
    const year = Math.floor(h / 8760);
    const dayOfYear = Math.floor(h / 24) % 365 + 1;
    const hour = h % 24;
    economy.year = year;
    if (hour < 6 || hour >= 20) {
      updateStandMarket(economy, h);
      const night = Math.floor((h + 4) / 24);
      const scheduled = getYearlyBanditNights(parcel.seed, Math.floor(night / 365)).some((n) =>
        n.daySlot === night % 365 && Math.ceil((night * 24 - 4 + n.startOffsetHr) * 4) === slot);
      if (scheduled) {
        const eventKey = banditKey(parcel.seed, night);
        const roll = createRng(eventKey);
        if (farmers.length && roll.chance(0.32)) {
          const farmer = roll.pick(farmers);
          economy.recordBurglarFoiled({ eventKey, farmerId: farmer.id, farmerName: farmer.shortName, hour, timeSec: 0 });
        } else {
          economy.recordBurglarRobbery({ eventKey, amount: roll.int(14, 22), hour, timeSec: 0 });
        }
      }
      continue;
    }
    if (calendar?.year !== year) calendar = generateFarmAlmanac(parcel, { year });
    const day = calendar.days[dayOfYear - 1];
    const weather = evaluateWeatherAtHour(day, hour);
    const mods = modifiersFor(parcel, {
      season: day.season, weather, tempC: evaluateTemperatureAtHour(day, hour).tempC,
      activeEvent: day.cropEvent || day.event,
    });
    updateStandMarket(economy, h, mods);
    const rng = createRng(`${parcel.seed}:market:${slot}`);
    if (hour === 12) {
      economy.processBiweeklyPayday({ parcel, dayOfYear, hour, silentPopups: true });
    }
    if (hour === 16) {
      afternoonBreak(relationships, farmers, rng.fork('break'), year, dayOfYear, nowMs - Math.round((end - h) * HOUR_MS));
    }
    if (weather === 'blizzard' || weather === 'storm') continue;
    for (const farmer of workers) {
      if (!rng.chance(0.16 * mods.yieldMult)) continue;
      // Compact shared profiles have no paths. Allocate the available labor
      // by unfilled demand without inventing a catch or skipping regrowth.
      const good = weightedPick(goods, rng, (g) => {
        const { target, stock } = shelfPlan(economy, g);
        return Math.max(0, target - stock);
      });
      if (!good) continue;
      if (good.role === 'primary' && !pickCrop(parcel, economy.cuts, h, mods.yieldMult)) continue;
      deposit(economy, good, rng.chance(0.35) ? 2 : 1, {
        hour, worldHours: h, farmerId: farmer.id, farmerName: farmer.shortName || farmer.name,
      });
    }
    if (hour >= 8 && rng.chance(0.24 * mods.demandMult)) {
      sellStock(economy, mods, null, 2, { hour, worldHours: h, visitKey: slot });
    }
  }
  economy.year = endMoment.year;
  economy.lastSimulatedRealMs = Math.round(nowMs);
  economy.awayHoursSimulated += elapsedFarmHours;
  const stockedWhileAway = economy.deliveredCount - before.delivered;
  const soldWhileAway = economy.soldCount - before.sold;
  const revenueWhileAway = economy.totalEarned - before.revenue;
  const payrollWhileAway = economy.totalPayroll - before.payroll;
  const paydaysProcessed = economy.paydayCount - before.paydays;
  const minutes = Math.round(elapsedFarmHours * 60);
  const durLabel = minutes < 60 ? `${minutes}m` : minutes < 1440 ? `${Math.round(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`;
  const parts = [];
  if (stockedWhileAway) parts.push(`stocked ${stockedWhileAway}`);
  if (soldWhileAway) parts.push(`visitors bought ${soldWhileAway}`);
  if (paydaysProcessed) parts.push(`paid $${payrollWhileAway} in wages`);
  const summary = parts.length ? `While away (${durLabel}): ${parts.join(' · ')}` : '';
  if (summary) {
    economy.addLog({
      time: formatHour12(endMoment.hour), kind: revenueWhileAway ? 'sale' : 'stock',
      icon: '🕰️', text: summary, amount: revenueWhileAway,
    });
  }
  return {
    elapsedRealMs, elapsedFarmHours, durLabel, stockedWhileAway, soldWhileAway, revenueWhileAway,
    payrollWhileAway, paydaysProcessed, netDelta: economy.liveEarned - before.balance,
    diary: summary && {
      icon: '🕰️', kind: 'away', text: summary, time: formatHour12(endMoment.hour),
      atMs: nowMs, dedupeKey: `away:${nowMs}`, target: 'stand',
    },
  };
}
