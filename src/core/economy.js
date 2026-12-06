import { createRng } from './prng.js';
import {
  ODD_CROP_EVENTS,
  ODD_CROP_EVENT_IDS,
  isNewYearsRolloverHour,
  formatHour12,
} from './almanac.js?v=27';

export { ODD_CROP_EVENTS, ODD_CROP_EVENT_IDS, isNewYearsRolloverHour };

/**
 * Living Farm Economy, Roadside Farm Stand Inventory, Odd Crop Events &
 * Annual New Year's Rollover Engine.
 *
 * Key design principles:
 *  - Every farm produces its primary specialty harvest + Wildflower Honey (from its cedar beehives)
 *    + an optional secondary artisan good tied to its hero building or livestock.
 *  - Farmers actively gather from crops/hives, carry goods to the Roadside Farm Stand,
 *    stock the counter, and earn coins into the Farm Wallet as goods sell.
 *  - Weather, temperature, and rare Annual Odd Crop Events directly shift yields, market demand,
 *    and stand prices.
 *  - Annual random events are locked for the calendar year and ONLY regenerate during the
 *    New Year's Midnight Hour (Jan 1, 12:00 AM – 12:59 AM local farm time) or when rolling into
 *    a new calendar year!
 */

export const FARM_GOODS_CATALOG = {
  orchard: {
    id: 'heirloom_apples',
    name: 'Heirloom Apples',
    shortName: 'Apples',
    icon: '🍎',
    unit: 'basket',
    basePrice: 8,
    crateKind: 'apples',
    color: '#d9483b',
  },
  vegetable: {
    id: 'market_greens',
    name: 'Heirloom Greens',
    shortName: 'Produce',
    icon: '🥕',
    unit: 'crate',
    basePrice: 7,
    crateKind: 'produce',
    color: '#e07a32',
  },
  flower: {
    id: 'meadow_bouquets',
    name: 'Meadow Bouquets',
    shortName: 'Bouquets',
    icon: '💐',
    unit: 'bunch',
    basePrice: 9,
    crateKind: 'flowers',
    color: '#de5b8a',
  },
  vineyard: {
    id: 'estate_grapes',
    name: 'Estate Grapes',
    shortName: 'Grapes',
    icon: '🍇',
    unit: 'lug',
    basePrice: 11,
    crateKind: 'grapes',
    color: '#73449e',
  },
  mushroom: {
    id: 'woodland_morels',
    name: 'Woodland Morels',
    shortName: 'Morels',
    icon: '🍄',
    unit: 'basket',
    basePrice: 14,
    crateKind: 'mushrooms',
    color: '#b0643b',
  },
  dairy: {
    id: 'farmstead_cream',
    name: 'Farmstead Cream',
    shortName: 'Dairy',
    icon: '🥛',
    unit: 'churn',
    basePrice: 10,
    crateKind: 'milk',
    color: '#f2ead9',
  },
  pumpkin: {
    id: 'autumn_pumpkins',
    name: 'Heirloom Pumpkins',
    shortName: 'Pumpkins',
    icon: '🎃',
    unit: 'pair',
    basePrice: 12,
    crateKind: 'pumpkins',
    color: '#df6b24',
  },
};

export const HONEY_GOOD = {
  id: 'wildflower_honey',
  name: 'Wildflower Honey',
  shortName: 'Honey',
  icon: '🍯',
  unit: 'jar',
  basePrice: 13,
  crateKind: 'honey',
  color: '#e5a324',
};

export const BONUS_GOODS = {
  watermill: {
    id: 'millstone_flour',
    name: 'Stoneground Flour',
    shortName: 'Flour',
    icon: '🌾',
    unit: 'sack',
    basePrice: 11,
    crateKind: 'flour',
    color: '#e2cba0',
  },
  greenhouse: {
    id: 'hothouse_herbs',
    name: 'Hothouse Herbs',
    shortName: 'Herbs',
    icon: '🌿',
    unit: 'bundle',
    basePrice: 10,
    crateKind: 'herbs',
    color: '#4e9e5c',
  },
  barn: {
    id: 'pasture_eggs',
    name: 'Pasture Eggs & Wool',
    shortName: 'Farm Eggs',
    icon: '🥚',
    unit: 'dozen',
    basePrice: 9,
    crateKind: 'eggs',
    color: '#ebd8b4',
  },
  cider: {
    id: 'spiced_cider',
    name: 'Farmhouse Cider',
    shortName: 'Cider',
    icon: '🧃',
    unit: 'jug',
    basePrice: 12,
    crateKind: 'cider',
    color: '#c96f2d',
  },
};

/**
 * Returns the catalog of 2–3 goods produced by a given parcel.
 */
export function getFarmGoodsCatalog(parcel) {
  if (!parcel) return [FARM_GOODS_CATALOG.orchard, HONEY_GOOD];
  const primary = FARM_GOODS_CATALOG[parcel.primaryFarmId] || FARM_GOODS_CATALOG.orchard;
  const goods = [{ ...primary, role: 'primary' }, { ...HONEY_GOOD, role: 'honey' }];
  const hero = parcel.style?.heroBuilding;
  if (hero === 'watermill') {
    goods.push({ ...BONUS_GOODS.watermill, role: 'bonus' });
  } else if (hero === 'greenhouse' || hero === 'greenhouse_large') {
    goods.push({ ...BONUS_GOODS.greenhouse, role: 'bonus' });
  } else if (hero === 'barn') {
    goods.push({ ...BONUS_GOODS.barn, role: 'bonus' });
  } else if (parcel.primaryFarmId === 'orchard' || parcel.primaryFarmId === 'pumpkin') {
    goods.push({ ...BONUS_GOODS.cider, role: 'bonus' });
  }
  return goods;
}

/**
 * Evaluates how today's season, weather, temperature, and any active Odd Crop Event
 * impact farm yields and Roadside Farm Stand market prices.
 */
export function evaluateEconomicModifiers(parcel, { season, weather, tempC = 16, activeEvent = null } = {}) {
  let yieldMult = 1.0;
  let priceMult = 1.0;
  let demandMult = 1.0;
  const notes = [];

  // Season effect
  if (season === 'autumn') {
    yieldMult *= 1.18;
    demandMult *= 1.15;
    notes.push('Autumn Harvest (+18% yield)');
  } else if (season === 'summer') {
    yieldMult *= 1.12;
    demandMult *= 1.1;
    notes.push('Peak Summer (+12% yield)');
  } else if (season === 'spring') {
    yieldMult *= 1.04;
    notes.push('Spring Growth');
  } else if (season === 'winter') {
    yieldMult *= 0.62;
    priceMult *= 1.18;
    demandMult *= 0.78;
    notes.push('Winter Stores (−38% harvest, +18% rarity)');
  }

  // Weather & temperature effect
  if (weather === 'clear') {
    demandMult *= 1.15;
    notes.push('Sunny Stand Traffic (+15%)');
  } else if (weather === 'blossoms') {
    demandMult *= 1.22;
    priceMult *= 1.06;
    notes.push(season === 'autumn' ? 'Crisp Foliage Market (+22%)' : 'Blossom Visitors (+22%)');
  } else if (weather === 'rain') {
    demandMult *= 0.74;
    if (parcel?.primaryFarmId === 'mushroom') {
      yieldMult *= 1.25;
      notes.push('Rainy Day (Morels +25%, traffic −26%)');
    } else {
      notes.push('Rainy Stand (−26% traffic)');
    }
  } else if (weather === 'snow') {
    demandMult *= 0.65;
    priceMult *= 1.1;
    notes.push('Snowfall (−35% traffic)');
  }

  if (Number.isFinite(tempC)) {
    if (tempC <= -2) {
      yieldMult *= 0.88;
      notes.push('Deep Freeze (−12% yield)');
    } else if (tempC >= 27) {
      yieldMult *= 0.9;
      notes.push('Hot Afternoon (−10% yield)');
    }
  }

  // Active Odd Crop Event OR Holiday market boost!
  let honeyMult = 1.0;
  if (activeEvent) {
    if (activeEvent.kind === 'crop') {
      let evYield = activeEvent.yieldMult ?? 1;
      if (activeEvent.id === 'soggy_blight' && parcel?.primaryFarmId === 'mushroom') {
        evYield = activeEvent.mushroomBonus || 1.45;
      }
      yieldMult *= evYield;
      priceMult *= activeEvent.priceMult ?? 1;
      honeyMult *= activeEvent.honeyMult ?? 1;
      notes.unshift(`${activeEvent.icon || '⚡'} ${activeEvent.name}`);
    } else if (activeEvent.kind === 'holiday') {
      demandMult *= 1.35;
      priceMult *= 1.15;
      notes.unshift(`★ ${activeEvent.shortName} (+35% visitors)`);
    } else if (activeEvent.kind === 'guest') {
      demandMult *= 1.2;
      notes.unshift(`★ ${activeEvent.shortName} visiting`);
    }
  }

  const combinedMult = Math.max(0.35, Math.min(3.2, yieldMult * priceMult * demandMult));
  return {
    yieldMult: Number(yieldMult.toFixed(2)),
    priceMult: Number(priceMult.toFixed(2)),
    demandMult: Number(demandMult.toFixed(2)),
    honeyMult: Number(honeyMult.toFixed(2)),
    combinedMult: Number(combinedMult.toFixed(2)),
    notes,
  };
}

/**
 * Computes deterministic Year-to-Date treasury & daily sales summary for days 1..dayOfYear
 * using this farm's Almanac weather, seasons, and rolled Annual Odd Crop Events.
 * Every year & New Year's roll produces a real, distinct annual financial story!
 */
export function computeYearToDateEconomy(parcel, almanac, dayOfYear = 1, hour = 13.5, overrideCropEvent = null) {
  if (!parcel || !almanac || !almanac.days) {
    return {
      ytdEarned: 0,
      todayEstimated: 0,
      avgDaily: 0,
      bestDay: null,
      boonCount: 0,
      mishapCount: 0,
      annualProjection: 0,
    };
  }

  const goods = getFarmGoodsCatalog(parcel);
  const baseBasket =
    goods.reduce((sum, g) => sum + g.basePrice, 0) * (1.2 + Math.min(4, parcel.farmers?.length || 1) * 0.28);

  const clampedDay = Math.max(1, Math.min(365, Math.round(dayOfYear)));
  let ytdEarned = 0;
  let fullYearTotal = 0;
  let bestDay = { dayOfYear: 1, dateLabel: 'Jan 1', earned: 0, reason: '' };
  let boonCount = 0;
  let mishapCount = 0;

  const dayEarnings = new Float32Array(365);

  for (let i = 0; i < 365; i++) {
    const d = almanac.days[i];
    const ev = i + 1 === clampedDay && overrideCropEvent ? overrideCropEvent : d.cropEvent || d.event;
    if (d.cropEvent?.polarity === 'boon') boonCount++;
    if (d.cropEvent?.polarity === 'mishap') mishapCount++;
    const mods = evaluateEconomicModifiers(parcel, {
      season: d.season,
      weather: d.weather,
      tempC: d.tempC,
      activeEvent: ev,
    });
    const earned = Math.round(baseBasket * mods.combinedMult);
    dayEarnings[i] = earned;
    fullYearTotal += earned;
    if (i + 1 < clampedDay) {
      ytdEarned += earned;
    } else if (i + 1 === clampedDay) {
      // Partial day progress based on current solar hour (farmstand runs ~7 AM – 8 PM)
      const dayFrac = Math.max(0.05, Math.min(1, (hour - 6.5) / 13.5));
      ytdEarned += Math.round(earned * dayFrac);
    }
    if (earned > bestDay.earned) {
      bestDay = {
        dayOfYear: d.dayOfYear,
        dateLabel: d.dateLabel,
        earned,
        reason: ev ? ev.shortName : d.phaseLabel,
      };
    }
  }

  const todayFull = dayEarnings[clampedDay - 1] || 0;
  const dayFrac = Math.max(0.05, Math.min(1, (hour - 6.5) / 13.5));
  const todaySoFar = Math.round(todayFull * dayFrac);

  return {
    ytdEarned,
    todaySoFar,
    todayFull,
    avgDaily: Math.round(ytdEarned / Math.max(1, clampedDay)),
    bestDay,
    boonCount,
    mishapCount,
    annualProjection: fullYearTotal,
  };
}

// ==================== Safe Persistence for New Year Rolls & Live Wallet Bonus ====================

function safeStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // ignore storage errors in restricted environments
  }
  return null;
}

const ROLL_STORAGE_KEY = 'artazen_almanac_rolls_v1';
const WALLET_STORAGE_KEY = 'artazen_farm_wallet_v1';

export function getSavedYearRollNonce(seed, year) {
  const ls = safeStorage();
  if (!ls) return 0;
  try {
    const raw = JSON.parse(ls.getItem(ROLL_STORAGE_KEY) || '{}');
    return Number(raw[`${seed}:${year}`] || 0);
  } catch {
    return 0;
  }
}

export function incrementYearRollNonce(seed, year) {
  const ls = safeStorage();
  const next = getSavedYearRollNonce(seed, year) + 1;
  if (ls) {
    try {
      const raw = JSON.parse(ls.getItem(ROLL_STORAGE_KEY) || '{}');
      raw[`${seed}:${year}`] = next;
      ls.setItem(ROLL_STORAGE_KEY, JSON.stringify(raw));
    } catch {
      // ignore quota errors
    }
  }
  return next;
}

export function loadLiveWalletBonus(seed, year) {
  const ls = safeStorage();
  if (!ls) return { liveEarned: 0, soldCount: 0, stockedCount: 0, log: [] };
  try {
    const raw = JSON.parse(ls.getItem(WALLET_STORAGE_KEY) || '{}');
    const rec = raw[`${seed}:${year}`];
    if (!rec) return { liveEarned: 0, soldCount: 0, stockedCount: 0, log: [] };
    return {
      liveEarned: Number(rec.liveEarned || 0),
      soldCount: Number(rec.soldCount || 0),
      stockedCount: Number(rec.stockedCount || 0),
      log: Array.isArray(rec.log) ? rec.log.slice(0, 10) : [],
    };
  } catch {
    return { liveEarned: 0, soldCount: 0, stockedCount: 0, log: [] };
  }
}

export function saveLiveWalletBonus(seed, year, data) {
  const ls = safeStorage();
  if (!ls) return;
  try {
    const raw = JSON.parse(ls.getItem(WALLET_STORAGE_KEY) || '{}');
    raw[`${seed}:${year}`] = {
      liveEarned: Math.round(data.liveEarned || 0),
      soldCount: Math.round(data.soldCount || 0),
      stockedCount: Math.round(data.stockedCount || 0),
      log: (data.log || []).slice(0, 10),
    };
    ls.setItem(WALLET_STORAGE_KEY, JSON.stringify(raw));
  } catch {
    // ignore quota errors
  }
}

/**
 * Live Farm Stand & Wallet Runtime Controller (one per loaded farm + year).
 * Tracks real-time farmer stocking deliveries, stand inventory counts, customer sales,
 * world-space floating coin/goods popups, and recent ledger entries!
 */
export function createFarmEconomyRuntime(parcel, year) {
  const goods = getFarmGoodsCatalog(parcel);
  const saved = loadLiveWalletBonus(parcel.seed, year);
  const initRng = createRng(`${parcel.seed}:stand-init:${year}`);

  // Start each stand pleasantly stocked with a few baskets/jars so it always feels alive
  const stock = {};
  for (const g of goods) {
    stock[g.id] = initRng.int(2, 5);
  }

  return {
    seed: parcel.seed,
    year,
    goods,
    stock,
    liveEarned: saved.liveEarned,
    soldCount: saved.soldCount,
    stockedCount: saved.stockedCount,
    log: [...saved.log],
    popups: [], // { text, color, kind: 'stock'|'sale', bornAt, worldPos, offsetY }
    lastSaleSec: -10,
    lastFarmerCycleSeen: new Map(), // farmerId -> last cycle index delivered
    version: 0,

    addLog(entry) {
      this.log.unshift(entry);
      if (this.log.length > 10) this.log.length = 10;
      this.version++;
      saveLiveWalletBonus(this.seed, this.year, this);
    },

    recordDelivery({ farmerName, good, qty = 2, timeSec, hour = 13.5, standPos }) {
      const g = good || this.goods[0];
      const maxCap = 12;
      this.stock[g.id] = Math.min(maxCap, (this.stock[g.id] || 0) + qty);
      this.stockedCount += qty;
      this.popups.push({
        text: `+${qty} ${g.icon} ${g.shortName}`,
        color: '#2e6b3f',
        bg: 'rgba(255, 252, 240, 0.94)',
        kind: 'stock',
        bornAt: timeSec,
        worldPos: standPos ? [standPos[0], standPos[1], 3.15] : [0, 0, 3.15],
      });
      this.addLog({
        time: formatHour12(hour),
        kind: 'stock',
        icon: g.icon,
        text: `${farmerName} stocked +${qty} ${g.name}`,
        amount: 0,
      });
      return { good: g, qty };
    },

    recordSale({ timeSec, hour = 13.5, standPos, modifiers, preferGoodId = null }) {
      // Pick an in-stock good (prefer highest stock or specified good)
      const stocked = this.goods.filter((g) => (this.stock[g.id] || 0) > 0);
      if (!stocked.length) return null;
      let picked = preferGoodId ? stocked.find((g) => g.id === preferGoodId) : null;
      if (!picked) {
        stocked.sort((a, b) => (this.stock[b.id] || 0) - (this.stock[a.id] || 0));
        picked = stocked[0];
      }
      const avail = this.stock[picked.id] || 1;
      const qty = Math.min(avail, avail >= 3 ? 2 : 1);
      this.stock[picked.id] = Math.max(0, avail - qty);

      const priceMult = modifiers?.priceMult ?? 1;
      const honeyBonus = picked.role === 'honey' ? (modifiers?.honeyMult ?? 1) : 1;
      const unitPrice = Math.max(2, Math.round(picked.basePrice * priceMult * honeyBonus));
      const revenue = unitPrice * qty;

      this.liveEarned += revenue;
      this.soldCount += qty;
      this.lastSaleSec = timeSec;
      this.popups.push({
        text: `+$${revenue} ${picked.icon}`,
        color: '#8c5308',
        bg: 'rgba(255, 245, 204, 0.96)',
        kind: 'sale',
        bornAt: timeSec,
        worldPos: standPos ? [standPos[0] + 0.35, standPos[1] - 0.1, 3.45] : [0, 0, 3.45],
      });
      this.addLog({
        time: formatHour12(hour),
        kind: 'sale',
        icon: '🪙',
        text: `Stand sold ${qty}× ${picked.shortName}`,
        amount: revenue,
      });
      return { good: picked, qty, revenue, unitPrice };
    },

    prunePopups(timeSec) {
      if (!this.popups.length) return;
      this.popups = this.popups.filter((p) => timeSec - p.bornAt >= -0.05 && timeSec - p.bornAt < 4.3);
    },
  };
}
