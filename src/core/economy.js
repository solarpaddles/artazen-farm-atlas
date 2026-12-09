import { createRng } from './prng.js';
import {
  ODD_CROP_EVENTS,
  ODD_CROP_EVENT_IDS,
  FARM_TIME_SCALE,
  isNewYearsRolloverHour,
  formatHour12,
  computeFarmStartingFunds,
  getFarmNowMoment,
  evaluateTemperatureAtHour,
  evaluateWeatherAtHour,
  getFarmerBirthday,
} from './almanac.js?v=37';

export { ODD_CROP_EVENTS, ODD_CROP_EVENT_IDS, isNewYearsRolloverHour, computeFarmStartingFunds };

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

export const FISH_GOOD = {
  id: 'fresh_pond_fish',
  name: 'Fresh Pond Fish',
  shortName: 'Pond Fish',
  icon: '🐟',
  unit: 'catch',
  basePrice: 16,
  crateKind: 'fish',
  color: '#4c9bb8',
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
    name: 'Greenhouse Blooms',
    shortName: 'Blooms',
    icon: '💐',
    unit: 'bundle',
    basePrice: 11,
    crateKind: 'flowers',
    color: '#d96ba0',
  },
  winery: {
    id: 'estate_wine',
    name: 'Estate Wine',
    shortName: 'Wine',
    icon: '🍷',
    unit: 'bottle',
    basePrice: 18,
    crateKind: 'wine',
    color: '#882448',
  },
  sunleaf: {
    id: 'sunleaf_herb',
    name: 'Sunleaf Herb',
    shortName: 'Sunleaf',
    icon: '🌿',
    unit: 'jar',
    basePrice: 16,
    crateKind: 'sunleaf',
    color: '#3ea35c',
  },
  barn: {
    id: 'pasture_eggs',
    name: 'Pasture Eggs & Hay',
    shortName: 'Farm Eggs',
    icon: '🥚',
    unit: 'dozen',
    basePrice: 10,
    crateKind: 'eggs',
    color: '#ebd8b4',
  },
  barn_hay: {
    id: 'barn_hay_wool',
    name: 'Barn Hay & Supplies',
    shortName: 'Barn Hay',
    icon: '🌾',
    unit: 'bale',
    basePrice: 9,
    crateKind: 'hay',
    color: '#d9b45a',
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
 * Distinct Farmer Personalities — deterministically assigned per farm+farmer!
 * Shapes both harvest effectiveness AND how often/long they slip away for skating or fishing breaks!
 */
export const FARMER_PERSONALITIES = {
  diligent: {
    id: 'diligent',
    label: 'Diligent',
    badge: '🌾',
    workMult: 1.24,
    breakTendency: 0.34,
    fishingMult: 0.95,
    moodBias: 0.08,
    humorBias: 0.44,
    socialStyle: 'steady',
    relationshipPace: 0.88,
    summary: 'Steady early riser who keeps the Farm Stand brimming (+24% harvest, short breaks).',
  },
  perfectionist: {
    id: 'perfectionist',
    label: 'Perfectionist',
    badge: '✨',
    workMult: 1.3,
    breakTendency: 0.42,
    fishingMult: 1.0,
    moodBias: -0.04,
    humorBias: 0.26,
    socialStyle: 'guarded',
    relationshipPace: 0.68,
    summary: 'Meticulous grower producing blue-ribbon yields (+30% harvest, slow to open up).',
  },
  cheerful: {
    id: 'cheerful',
    label: 'Cheerful',
    badge: '☀️',
    workMult: 1.12,
    breakTendency: 0.56,
    fishingMult: 1.05,
    moodBias: 0.28,
    humorBias: 0.82,
    socialStyle: 'warm',
    relationshipPace: 1.32,
    summary: 'Sunny optimist who makes friends quickly and brings lively spirit to the stand.',
  },
  daydreamer: {
    id: 'daydreamer',
    label: 'Daydreamer',
    badge: '☁️',
    workMult: 0.9,
    breakTendency: 0.78,
    fishingMult: 1.15,
    moodBias: 0.06,
    humorBias: 0.58,
    socialStyle: 'romantic',
    relationshipPace: 1.15,
    summary: 'Hopeless romantic who loves wandering by the water and falls hard (frequent breaks).',
  },
  laid_back: {
    id: 'laid_back',
    label: 'Laid-Back',
    badge: '🍃',
    workMult: 0.86,
    breakTendency: 0.84,
    fishingMult: 1.28,
    moodBias: 0.14,
    humorBias: 0.74,
    socialStyle: 'breezy',
    relationshipPace: 0.96,
    summary: 'Unhurried soul who takes generous fishing & skating breaks (−14% crops, +28% fishing).',
  },
  angler: {
    id: 'angler',
    label: 'Pond Angler',
    badge: '🎣',
    workMult: 0.98,
    breakTendency: 0.74,
    fishingMult: 1.5,
    moodBias: 0.1,
    humorBias: 0.48,
    socialStyle: 'patient',
    relationshipPace: 0.82,
    summary: 'Patient creekside soul who reels in prized trout & forms deep, lasting bonds (+50% fishing).',
  },
};

export const FARMER_TRAITS = {
  early_riser: { id: 'early_riser', icon: '🌅', label: 'Early Riser', paceDelta: 0.0 },
  hopeless_romantic: { id: 'hopeless_romantic', icon: '💘', label: 'Hopeless Romantic', paceDelta: 0.22 },
  slow_to_trust: { id: 'slow_to_trust', icon: '🛡️', label: 'Slow to Trust', paceDelta: -0.22 },
  animal_lover: { id: 'animal_lover', icon: '🐾', label: 'Animal Lover', paceDelta: 0.05 },
  sunshine_soul: { id: 'sunshine_soul', icon: '🌻', label: 'Sunshine Soul', paceDelta: 0.16 },
  bench_thinker: { id: 'bench_thinker', icon: '☕', label: 'Bench Thinker', paceDelta: -0.06 },
  keeps_diary: { id: 'keeps_diary', icon: '📖', label: 'Keeps a Diary', paceDelta: 0.04 },
  whistles_at_work: { id: 'whistles_at_work', icon: '🎵', label: 'Whistles at Work', paceDelta: 0.10 },
  fiercely_loyal: { id: 'fiercely_loyal', icon: '💛', label: 'Fiercely Loyal', paceDelta: -0.08 },
  shy_blusher: { id: 'shy_blusher', icon: '🌸', label: 'Shy Blusher', paceDelta: -0.10 },
};

const PERSONALITY_TRAIT_POOLS = {
  diligent: ['early_riser', 'fiercely_loyal', 'whistles_at_work', 'animal_lover'],
  perfectionist: ['slow_to_trust', 'keeps_diary', 'early_riser', 'fiercely_loyal'],
  cheerful: ['sunshine_soul', 'whistles_at_work', 'animal_lover', 'hopeless_romantic'],
  daydreamer: ['hopeless_romantic', 'keeps_diary', 'bench_thinker', 'shy_blusher'],
  laid_back: ['bench_thinker', 'whistles_at_work', 'animal_lover', 'sunshine_soul'],
  angler: ['bench_thinker', 'fiercely_loyal', 'slow_to_trust', 'shy_blusher'],
};

export const PERSONALITY_IDS = Object.keys(FARMER_PERSONALITIES);

export const PAYDAY_INTERVAL_DAYS = 14;

const BIWEEKLY_WAGE_BY_PERSONALITY = {
  perfectionist: 28,
  diligent: 26,
  cheerful: 22,
  angler: 22,
  daydreamer: 18,
  laid_back: 18,
};

export function isPaydayDay(dayOfYear) {
  const d = Math.floor(Number(dayOfYear) || 0);
  return d > 0 && d % PAYDAY_INTERVAL_DAYS === 0;
}

export function getNextPaydayInfo(dayOfYear) {
  const d = Math.max(1, Math.min(365, Math.floor(Number(dayOfYear) || 1)));
  if (isPaydayDay(d)) {
    return {
      isPaydayToday: true,
      nextPaydayDay: d,
      daysUntil: 0,
      cycleNumber: Math.floor(d / PAYDAY_INTERVAL_DAYS),
    };
  }
  const nextRaw = Math.ceil(d / PAYDAY_INTERVAL_DAYS) * PAYDAY_INTERVAL_DAYS;
  if (nextRaw <= 365) {
    return {
      isPaydayToday: false,
      nextPaydayDay: nextRaw,
      daysUntil: nextRaw - d,
      cycleNumber: Math.floor(nextRaw / PAYDAY_INTERVAL_DAYS),
    };
  }
  // Day 365 wraps to Day 14 of next year
  return {
    isPaydayToday: false,
    nextPaydayDay: PAYDAY_INTERVAL_DAYS,
    daysUntil: 365 - d + PAYDAY_INTERVAL_DAYS,
    cycleNumber: 1,
  };
}

export function getFarmerBiweeklyWage(personality) {
  const id = typeof personality === 'string' ? personality : personality?.id;
  return BIWEEKLY_WAGE_BY_PERSONALITY[id] ?? 22;
}

export function computeCrewPayroll(parcel) {
  const farmers = parcel?.farmers || [];
  const items = farmers.map((f) => {
    const personality = getFarmerPersonality(parcel, f);
    const wage = getFarmerBiweeklyWage(personality);
    return {
      farmerId: f.id,
      name: f.shortName || f.name || 'Farmer',
      personality,
      wage,
    };
  });
  const totalWage = items.reduce((sum, it) => sum + it.wage, 0);
  return { totalWage, items };
}

/**
 * Daily Farmer Moods — rolled fresh each day per farmer (nudged by personality, weather & crop events!)
 * Happier farmers harvest noticeably more; glum farmers slow down & seek restorative pond breaks!
 */
export const DAILY_MOODS = {
  joyful: { id: 'joyful', label: 'Joyful', emoji: '😄', harvestMult: 1.22, breakBoost: -0.06, color: '#277a3f' },
  happy: { id: 'happy', label: 'Happy', emoji: '🙂', harvestMult: 1.1, breakBoost: 0.0, color: '#3b824d' },
  content: { id: 'content', label: 'Content', emoji: '😌', harvestMult: 1.0, breakBoost: 0.04, color: '#566b5c' },
  sluggish: { id: 'sluggish', label: 'Sluggish', emoji: '😕', harvestMult: 0.84, breakBoost: 0.14, color: '#9c6626' },
  glum: { id: 'glum', label: 'Glum', emoji: '😔', harvestMult: 0.72, breakBoost: 0.22, color: '#8f4742' },
};

export const FISH_CATALOG = [
  { id: 'silver_minnow', name: 'Silver Minnow', shortName: 'Minnow', icon: '🐟', basePrice: 8, weight: 32 },
  { id: 'sunlit_perch', name: 'Sunlit Perch', shortName: 'Perch', icon: '🐠', basePrice: 12, weight: 30 },
  { id: 'brook_trout', name: 'Brook Trout', shortName: 'Brook Trout', icon: '🐟', basePrice: 16, weight: 22 },
  { id: 'creek_salmon', name: 'Creek Salmon', shortName: 'Salmon', icon: '🐟', basePrice: 20, weight: 11 },
  { id: 'golden_carp', name: 'Golden Pond Carp', shortName: 'Golden Carp', icon: '🎏', basePrice: 28, weight: 5 },
];

export function getFarmerPersonality(parcel, farmer) {
  if (!parcel || !farmer) return FARMER_PERSONALITIES.cheerful;
  const rng = createRng(`${parcel.seed}:personality:${farmer.id || farmer.assetId}`);
  const id = PERSONALITY_IDS[rng.int(0, PERSONALITY_IDS.length - 1)];
  return FARMER_PERSONALITIES[id] || FARMER_PERSONALITIES.cheerful;
}

export function getFarmerTraits(parcel, farmer, personality = null) {
  const pers = personality || getFarmerPersonality(parcel, farmer);
  const pool = PERSONALITY_TRAIT_POOLS[pers.id] || PERSONALITY_TRAIT_POOLS.cheerful;
  const rng = createRng(`${parcel?.seed || 'ATLAS'}:traits:${farmer?.id || farmer?.assetId || 'f'}`);
  const firstIdx = rng.int(0, pool.length - 1);
  let secondIdx = rng.int(0, pool.length - 2);
  if (secondIdx >= firstIdx) secondIdx += 1;
  return [FARMER_TRAITS[pool[firstIdx]], FARMER_TRAITS[pool[secondIdx]]].filter(Boolean);
}

/**
 * Continuous temperament bars (0–100) for UI + social rolls:
 * Work (hard-working ↔ easygoing),
 * Shy (shy ↔ outgoing; high = shy),
 * Funny (funny ↔ serious; high = funny / low = serious).
 */
export function getFarmerTemperament(parcel, farmer, personality = null) {
  const pers = personality || getFarmerPersonality(parcel, farmer);
  const traits = getFarmerTraits(parcel, farmer, pers);
  const rng = createRng(`${parcel?.seed || 'ATLAS'}:temper:${farmer?.id || farmer?.assetId || 'f'}`);
  const traitIds = new Set(traits.map((t) => t.id));

  let work = ((pers.workMult - 0.8) / 0.55) * 62 + (1 - pers.breakTendency) * 34;
  work += (rng() - 0.5) * 10;
  if (traitIds.has('early_riser')) work += 6;
  if (traitIds.has('whistles_at_work')) work += 3;

  const shyBase = {
    guarded: 78,
    patient: 64,
    steady: 46,
    romantic: 40,
    warm: 26,
    breezy: 20,
  }[pers.socialStyle] ?? 45;
  let shy = shyBase + (rng() - 0.5) * 12;
  if (traitIds.has('shy_blusher')) shy += 14;
  if (traitIds.has('slow_to_trust')) shy += 8;
  if (traitIds.has('sunshine_soul')) shy -= 12;
  if (traitIds.has('hopeless_romantic')) shy -= 4;

  let funny = (pers.humorBias ?? 0.5) * 72 + rng() * 26;
  if (traitIds.has('whistles_at_work')) funny += 8;
  if (traitIds.has('sunshine_soul')) funny += 6;
  if (traitIds.has('keeps_diary')) funny -= 4;
  if (traitIds.has('slow_to_trust')) funny -= 5;

  const clampBar = (v) => Math.max(6, Math.min(96, Math.round(v)));
  return {
    work: clampBar(work),
    shy: clampBar(shy),
    funny: clampBar(funny),
  };
}

/** How today's mood nudges talking, joking, working & romance openness (0–1 scales). */
export function getMoodBehaviorNudge(mood, happiness = 50) {
  const hap = Math.max(0, Math.min(1, (Number(happiness) || 50) / 100));
  const id = mood?.id || 'content';
  const base = {
    joyful: { talk: 0.28, joke: 0.22, work: 0.12, romance: 0.16 },
    happy: { talk: 0.16, joke: 0.12, work: 0.06, romance: 0.1 },
    content: { talk: 0.04, joke: 0.02, work: 0.0, romance: 0.02 },
    sluggish: { talk: -0.12, joke: -0.1, work: -0.1, romance: -0.08 },
    glum: { talk: -0.22, joke: -0.18, work: -0.16, romance: -0.14 },
  }[id] || { talk: 0, joke: 0, work: 0, romance: 0 };
  return {
    talk: Math.max(-0.35, Math.min(0.4, base.talk + (hap - 0.5) * 0.18)),
    joke: Math.max(-0.35, Math.min(0.4, base.joke + (hap - 0.5) * 0.14)),
    work: Math.max(-0.3, Math.min(0.28, base.work + (hap - 0.5) * 0.1)),
    romance: Math.max(-0.3, Math.min(0.32, base.romance + (hap - 0.5) * 0.12)),
  };
}

export function evaluateFarmerDailyMood(
  parcel,
  farmer,
  {
    year = 2026,
    dayOfYear = 1,
    weather = 'clear',
    activeEvent = null,
    moodNonce = 0,
    paydayState = null,
    petCuddleBoostIds = null,
    benchRelaxBoostIds = null,
    loveBoostIds = null,
    birthdayBoostIds = null,
    bouquetBoostIds = null,
    picnicBoostIds = null,
    pieBoostIds = null,
    ciderBoostIds = null,
    heartbreakPenaltyIds = null,
    uneasyPenaltyIds = null,
    comfortBoostIds = null,
    nearbyMoodById = null,
    poopPenaltyIds = null,
    relationshipGraph = null,
  } = {}
) {
  const personality = getFarmerPersonality(parcel, farmer);
  const traits = getFarmerTraits(parcel, farmer, personality);
  const temperament = getFarmerTemperament(parcel, farmer, personality);
  const birthday = getFarmerBirthday(farmer);
  const isBirthdayToday = Boolean(
    (birthday && birthday.dayOfYear === dayOfYear) ||
      (farmer?.id && birthdayBoostIds?.has?.(farmer.id))
  );
  const rng = createRng(`${parcel?.seed || 'ATLAS'}:mood:${farmer?.id || 'f'}:${year}:${dayOfYear}:${moodNonce}`);
  const happinessDrivers = [];

  // Overnight wake-up mood: strong daily randomness (you can just wake up grumpy or sunny!).
  const wakeRoll = rng();
  const wakeSwing = (wakeRoll - 0.5) * 0.72;
  let score = 0.5 + wakeSwing;
  const wakeDelta = Math.round(wakeSwing * 100);
  if (Math.abs(wakeDelta) >= 8) {
    happinessDrivers.push({
      icon: wakeDelta > 0 ? '🌅' : '☁️',
      label: wakeDelta >= 22 ? 'Woke up great' : wakeDelta > 0 ? 'Woke up cheerful' : wakeDelta <= -22 ? 'Woke up foul' : 'Woke up grumpy',
      delta: wakeDelta,
    });
  }
  const persBias = personality.moodBias || 0;
  score += persBias;
  if (persBias >= 0.14) {
    happinessDrivers.push({ icon: personality.badge, label: `${personality.label} spirit`, delta: Math.round(persBias * 100) });
  }
  if (weather === 'clear' || weather === 'blossoms') {
    score += 0.08;
    happinessDrivers.push({ icon: weather === 'blossoms' ? '🌸' : '☀️', label: weather === 'blossoms' ? 'Blossom breeze' : 'Sunny skies', delta: 8 });
  } else if (weather === 'storm') {
    score -= 0.16;
    happinessDrivers.push({ icon: '⛈️', label: 'Heavy thunderstorm', delta: -16 });
  } else if (weather === 'rain') {
    score -= 0.10;
    happinessDrivers.push({ icon: '🌧️', label: 'Rainy shift', delta: -10 });
  } else if (weather === 'blizzard') {
    score -= 0.12;
    happinessDrivers.push({ icon: '🌨️', label: 'Howling snowstorm', delta: -12 });
  } else if (weather === 'snow') {
    score -= 0.04;
    happinessDrivers.push({ icon: '❄️', label: 'Chilly snow', delta: -4 });
  }
  if (activeEvent?.polarity === 'boon' || activeEvent?.kind === 'holiday') {
    score += 0.14;
    happinessDrivers.push({ icon: '🎉', label: activeEvent.name || 'Festival cheer', delta: 14 });
  } else if (activeEvent?.polarity === 'mishap') {
    score -= 0.16;
    happinessDrivers.push({ icon: '⚠️', label: activeEvent.name || 'Farm mishap', delta: -16 });
  }

  let paydayBadge = '';
  const paydayActive =
    paydayState &&
    (paydayState.sticky ||
      (dayOfYear >= paydayState.dayOfYear && dayOfYear <= (paydayState.expiresDayOfYear ?? paydayState.dayOfYear + 3)));
  if (paydayActive) {
    if (paydayState.status === 'paid') {
      score += 0.26;
      paydayBadge = '🪙 Paid';
      happinessDrivers.push({ icon: '🪙', label: 'Paid on time', delta: 26 });
    } else if (paydayState.status === 'short') {
      score -= 0.10;
      paydayBadge = '🪙 Partial';
      happinessDrivers.push({ icon: '🪙', label: 'Partial pay', delta: -10 });
    } else if (paydayState.status === 'unpaid') {
      score -= 0.24;
      paydayBadge = '📝 IOU';
      happinessDrivers.push({ icon: '📝', label: 'Missed payday', delta: -24 });
    }
  }

  // Organic relationship feelings impact daily happiness (close friends, mutual love, unrequited crush, rivalries!)
  if (relationshipGraph && farmer?.id && typeof relationshipGraph.getSummariesForFarmer === 'function') {
    const bonds = relationshipGraph.getSummariesForFarmer(farmer.id);
    const mutualLove = bonds.find((b) => b.stage === 'partners' || b.stage === 'dating');
    const oneSidedCrush = bonds.find((b) => b.myCrushUnrequited);
    const enemyOrRival = bonds.find((b) => b.stage === 'enemies' || b.stage === 'rivals' || b.myFeeling <= -30);
    const bestie = bonds.find((b) => b.stage === 'close_friends' || b.myFeeling >= 45);
    if (mutualLove) {
      score += 0.10;
      happinessDrivers.push({ icon: '💞', label: `Sweet on ${mutualLove.otherName}`, delta: 10 });
    } else if (oneSidedCrush) {
      score -= 0.08;
      happinessDrivers.push({ icon: '💘', label: `Pining for ${oneSidedCrush.otherName}`, delta: -8 });
    } else if (bestie) {
      score += 0.06;
      happinessDrivers.push({ icon: '🤝', label: `Close with ${bestie.otherName}`, delta: 6 });
    }
    if (enemyOrRival) {
      score -= 0.10;
      happinessDrivers.push({ icon: '⚡', label: `Tension w/ ${enemyOrRival.otherName}`, delta: -10 });
    }
    const uneasyBond = bonds.find((s) => s.uneasy);
    if (uneasyBond) {
      score -= 0.06;
      happinessDrivers.push({
        icon: '😟',
        label: `Uneasy about ${uneasyBond.otherName}`,
        delta: -6,
      });
    }
  }

  let cozyBadge = '';
  const hasPetBoost = Boolean(farmer?.id && petCuddleBoostIds?.has?.(farmer.id));
  const hasBenchBoost = Boolean(farmer?.id && benchRelaxBoostIds?.has?.(farmer.id));
  const hasLoveBoost = Boolean(farmer?.id && loveBoostIds?.has?.(farmer.id));
  const hasBouquetBoost = Boolean(farmer?.id && bouquetBoostIds?.has?.(farmer.id));
  const hasPicnicBoost = Boolean(farmer?.id && picnicBoostIds?.has?.(farmer.id));
  const hasPieBoost = Boolean(farmer?.id && pieBoostIds?.has?.(farmer.id));
  const hasCiderBoost = Boolean(farmer?.id && ciderBoostIds?.has?.(farmer.id));
  const hasHeartbreak = Boolean(farmer?.id && heartbreakPenaltyIds?.has?.(farmer.id));
  const hasUneasy = Boolean(farmer?.id && uneasyPenaltyIds?.has?.(farmer.id));
  const hasComfortBoost = Boolean(farmer?.id && comfortBoostIds?.has?.(farmer.id));
  const hasPoopMishap = Boolean(farmer?.id && poopPenaltyIds?.has?.(farmer.id));
  const nearbyMoodDelta = Number(nearbyMoodById?.[farmer?.id] || 0);
  if (isBirthdayToday) {
    score += 0.18;
    cozyBadge = '🎂 Birthday!';
    happinessDrivers.push({ icon: '🎂', label: 'Birthday today!', delta: 18 });
  }
  if (hasPoopMishap) {
    score -= 0.14;
    if (!isBirthdayToday) cozyBadge = '💩 Poop Shoe';
    happinessDrivers.push({ icon: '💩', label: 'Stepped in pet poop', delta: -14 });
  }
  if (hasHeartbreak) {
    score -= 0.28;
    cozyBadge = '💔 Heartbroken';
    happinessDrivers.push({ icon: '💔', label: 'Heartbroken', delta: -28 });
  } else {
    if (hasUneasy) {
      score -= 0.06;
      if (!cozyBadge) cozyBadge = '😟 Uneasy';
      happinessDrivers.push({ icon: '😟', label: 'Soft jealousy', delta: -6 });
    }
    if (hasComfortBoost) {
      score += 0.12;
      if (!cozyBadge) cozyBadge = '🍲 Cared For';
      happinessDrivers.push({ icon: '🍲', label: 'Someone checked in', delta: 12 });
    }
    if (hasPicnicBoost) {
      score += 0.14;
      if (!cozyBadge) cozyBadge = '🧺 Lovers Picnic';
      happinessDrivers.push({ icon: '🧺', label: 'Lovers picnic', delta: 14 });
    }
    if (hasBouquetBoost) {
      score += 0.12;
      if (!cozyBadge) cozyBadge = '💐 Bouquet Gift';
      happinessDrivers.push({ icon: '💐', label: 'Wildflower bouquet', delta: 12 });
    }
    if (hasPieBoost) {
      score += 0.18;
      if (!cozyBadge) cozyBadge = '🥧 Fair Pie';
      happinessDrivers.push({ icon: '🥧', label: 'Baker shared pie', delta: 18 });
    }
    if (hasCiderBoost) {
      score += 0.16;
      if (!cozyBadge) cozyBadge = '🍎 Fair Cider';
      happinessDrivers.push({ icon: '🍎', label: 'Warm fair cider', delta: 16 });
    }
    if (hasLoveBoost) {
      score += 0.22;
      if (!hasPoopMishap && !cozyBadge) cozyBadge = '💕 In Love';
      happinessDrivers.push({ icon: '💕', label: 'Romantic moment', delta: 22 });
    }
    if (hasPetBoost) {
      score += 0.22;
      if (!cozyBadge) cozyBadge = '🐾 Pet Boost';
      happinessDrivers.push({ icon: '🐾', label: 'Pet cuddle', delta: 22 });
    }
    if (hasBenchBoost) {
      score += 0.12;
      if (!cozyBadge) cozyBadge = '🪑 Rested';
      happinessDrivers.push({ icon: '🪑', label: 'Bench break', delta: 12 });
    }
    if (nearbyMoodDelta > 0) {
      score += nearbyMoodDelta / 100;
      happinessDrivers.push({ icon: '🙂', label: 'Nearby cheer', delta: nearbyMoodDelta });
    } else if (nearbyMoodDelta < 0) {
      score += nearbyMoodDelta / 100;
      happinessDrivers.push({ icon: '😔', label: 'Nearby gloom', delta: nearbyMoodDelta });
    }
  }

  score = Math.max(0, Math.min(1, score));
  const happiness = Math.round(score * 100);
  // Sort drivers so the strongest active emotional influences surface first
  happinessDrivers.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  let mood;
  if (score >= 0.80) mood = DAILY_MOODS.joyful;
  else if (score >= 0.56) mood = DAILY_MOODS.happy;
  else if (score >= 0.34) mood = DAILY_MOODS.content;
  else if (score >= 0.16) mood = DAILY_MOODS.sluggish;
  else mood = DAILY_MOODS.glum;

  const behavior = getMoodBehaviorNudge(mood, happiness);
  const workMoodMult = 1 + behavior.work * 0.22;
  const effectiveHarvestMult = Number((personality.workMult * mood.harvestMult * workMoodMult).toFixed(2));
  const breakShare = Math.max(
    0.22,
    Math.min(0.88, personality.breakTendency + mood.breakBoost - behavior.work * 0.08)
  );

  return {
    farmerId: farmer?.id || 'farmer',
    name: farmer?.shortName || farmer?.name || 'Farmer',
    personality,
    traits,
    temperament,
    birthday,
    isBirthdayToday,
    mood,
    happiness,
    happinessDrivers: happinessDrivers.slice(0, 4),
    behavior,
    effectiveHarvestMult,
    breakShare: Number(breakShare.toFixed(2)),
    fishingMult: personality.fishingMult,
    biweeklyWage: getFarmerBiweeklyWage(personality),
    paydayBadge,
    cozyBadge,
  };
}

export function evaluateParcelCrewProfile(parcel, context = {}) {
  const farmers = parcel?.farmers || [];
  if (!farmers.length) return { crew: [], avgHarvestMult: 1.0 };
  const crew = farmers.map((f) => evaluateFarmerDailyMood(parcel, f, context));
  const avgHarvestMult = Number(
    (crew.reduce((s, c) => s + c.effectiveHarvestMult, 0) / crew.length).toFixed(2)
  );
  return { crew, avgHarvestMult };
}

export function pickFishCatch(seedKey, fishingMult = 1.0) {
  const rng = createRng(seedKey);
  // Higher fishingMult (Angler / Laid-Back) gently boosts rarer trophy fish weights!
  const bonus = Math.max(0, fishingMult - 1.0);
  const weighted = FISH_CATALOG.map((f, idx) => ({
    fish: f,
    w: f.weight * (idx >= 2 ? 1 + bonus * 1.4 : 1),
  }));
  const total = weighted.reduce((s, x) => s + x.w, 0);
  let r = rng() * total;
  for (const item of weighted) {
    r -= item.w;
    if (r <= 0) return item.fish;
  }
  return FISH_CATALOG[0];
}

/**
 * Returns the catalog of 2–3 goods produced by a given parcel.
 */
export function getFarmGoodsCatalog(parcel) {
  if (!parcel) return [FARM_GOODS_CATALOG.orchard, HONEY_GOOD];
  const primary = FARM_GOODS_CATALOG[parcel.primaryFarmId] || FARM_GOODS_CATALOG.orchard;
  const goods = [{ ...primary, role: 'primary' }, { ...HONEY_GOOD, role: 'honey' }];
  const hero = parcel.style?.heroBuilding || '';
  if (hero.startsWith('watermill')) {
    goods.push({ ...BONUS_GOODS.watermill, role: 'bonus' });
  } else if (hero.startsWith('greenhouse')) {
    goods.push({ ...BONUS_GOODS.greenhouse, role: 'bonus' });
  } else if (hero.startsWith('barn')) {
    const hasChickens = Boolean(parcel.fauna?.livestock?.some((a) => a.assetId === 'hen_barnyard'));
    goods.push({
      ...(hasChickens ? BONUS_GOODS.barn : BONUS_GOODS.barn_hay),
      role: 'bonus',
    });
  } else if (parcel.primaryFarmId === 'orchard' || parcel.primaryFarmId === 'pumpkin') {
    goods.push({ ...BONUS_GOODS.cider, role: 'bonus' });
  }
  if (parcel.primaryFarmId === 'vineyard' && parcel.hasWineBarrels) {
    goods.push({ ...BONUS_GOODS.winery, role: 'wine' });
  }
  if (parcel.pond || parcel.creek) {
    goods.push({ ...FISH_GOOD, role: 'fish' });
  }
  return goods;
}

/**
 * Evaluates how today's season, weather, temperature, and any active Odd Crop Event
 * impact farm yields and Roadside Farm Stand market prices.
 */
export function evaluateEconomicModifiers(parcel, { season, weather, tempC = 16, activeEvent = null, crewHarvestMult = null } = {}) {
  let yieldMult = 1.0;
  let priceMult = 1.0;
  let demandMult = 1.0;
  const notes = [];

  if (Number.isFinite(crewHarvestMult) && Math.abs(crewHarvestMult - 1.0) >= 0.03) {
    yieldMult *= crewHarvestMult;
    const pct = Math.round((crewHarvestMult - 1) * 100);
    notes.push(pct > 0 ? `Crew Morale & Ethic (+${pct}%)` : `Crew Low Spirits (${pct}%)`);
  }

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
  } else if (weather === 'storm') {
    demandMult *= 0.56;
    priceMult *= 1.08;
    notes.push('Thunderstorm (−44% traffic)');
  } else if (weather === 'rain') {
    demandMult *= 0.74;
    if (parcel?.primaryFarmId === 'mushroom') {
      yieldMult *= 1.25;
      notes.push('Rainy Day (Morels +25%, traffic −26%)');
    } else {
      notes.push('Rainy Stand (−26% traffic)');
    }
  } else if (weather === 'blizzard') {
    demandMult *= 0.48;
    priceMult *= 1.18;
    notes.push('Blizzard (−52% traffic)');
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
const WALLET_STORAGE_KEY = 'artazen_farm_wallet_v4';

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
  const empty = {
    initialized: false,
    startingFunds: 0,
    liveEarned: 0,
    totalEarned: 0,
    totalPayroll: 0,
    paydayCount: 0,
    paidPeriods: [],
    paydayState: null,
    soldCount: 0,
    stockedCount: 0,
    deliveredCount: 0,
    fishCount: 0,
    lastSimulatedRealMs: 0,
    awayHoursSimulated: 0,
    stock: null,
    log: [],
  };
  if (!ls) return empty;
  try {
    const raw = JSON.parse(ls.getItem(WALLET_STORAGE_KEY) || '{}');
    const rec = raw[`${seed}:${year}`];
    if (!rec) return empty;
    const startingFunds = Math.max(0, Number(rec.startingFunds || 0));
    const liveEarned = Math.max(0, Number(rec.liveEarned || 0));
    const totalPayroll = Math.max(0, Number(rec.totalPayroll || 0));
    const totalEarned = Math.max(0, Number(rec.totalEarned || 0));
    return {
      initialized: true,
      startingFunds,
      liveEarned,
      totalEarned,
      totalPayroll,
      paydayCount: Number(rec.paydayCount || 0),
      paidPeriods: Array.isArray(rec.paidPeriods) ? rec.paidPeriods.slice(-30) : [],
      paydayState: rec.paydayState && typeof rec.paydayState === 'object' ? rec.paydayState : null,
      soldCount: Number(rec.soldCount || 0),
      stockedCount: Number(rec.stockedCount || 0),
      deliveredCount: Number(rec.deliveredCount || 0),
      fishCount: Number(rec.fishCount || 0),
      lastSimulatedRealMs: Number(rec.lastSimulatedRealMs || 0),
      awayHoursSimulated: Number(rec.awayHoursSimulated || 0),
      stock: rec.stock && typeof rec.stock === 'object' ? rec.stock : null,
      log: Array.isArray(rec.log) ? rec.log.slice(0, 12) : [],
    };
  } catch {
    return empty;
  }
}

export function saveLiveWalletBonus(seed, year, data) {
  const ls = safeStorage();
  if (!ls) return;
  try {
    const raw = JSON.parse(ls.getItem(WALLET_STORAGE_KEY) || '{}');
    raw[`${seed}:${year}`] = {
      startingFunds: Math.max(0, Math.round(data.startingFunds || 0)),
      liveEarned: Math.max(0, Math.round(data.liveEarned || 0)),
      totalEarned: Math.max(0, Math.round(data.totalEarned || 0)),
      totalPayroll: Math.max(0, Math.round(data.totalPayroll || 0)),
      paydayCount: Math.round(data.paydayCount || 0),
      paidPeriods: Array.isArray(data.paidPeriods) ? data.paidPeriods.slice(-30) : [],
      paydayState: data.paydayState || null,
      soldCount: Math.round(data.soldCount || 0),
      stockedCount: Math.round(data.stockedCount || 0),
      deliveredCount: Math.round(data.deliveredCount || 0),
      fishCount: Math.round(data.fishCount || 0),
      lastSimulatedRealMs: Math.round(data.lastSimulatedRealMs || 0),
      awayHoursSimulated: Number((data.awayHoursSimulated || 0).toFixed(2)),
      stock: data.stock ? { ...data.stock } : {},
      log: (data.log || []).slice(0, 12),
    };
    ls.setItem(WALLET_STORAGE_KEY, JSON.stringify(raw));
  } catch {
    // ignore quota errors
  }
}

/**
 * Live Farm Stand & Wallet Runtime Controller (one per loaded farm + year).
 * Tracks real-time farmer stocking deliveries, stand inventory counts, customer sales,
 * world-space floating coin/goods popups, offline away-time catch-up, and recent ledger entries!
 *
 * Each farm begins at birth with a varied starting bankroll ($65–$220) and EMPTY Stand shelves (0 stock).
 * Farmers strictly deposit goods onto the Stand ($0 earned on deposit); the farm ONLY earns new money
 * when visiting townsfolk purchase stocked goods from the Farm Stand!
 */
export function createFarmEconomyRuntime(parcel, year, options = {}) {
  const goods = getFarmGoodsCatalog(parcel);
  const saved = options.ignoreStorage
    ? {
        initialized: false,
        startingFunds: 0,
        liveEarned: 0,
        totalEarned: 0,
        totalPayroll: 0,
        paydayCount: 0,
        paidPeriods: [],
        paydayState: null,
        soldCount: 0,
        stockedCount: 0,
        deliveredCount: 0,
        fishCount: 0,
        lastSimulatedRealMs: 0,
        awayHoursSimulated: 0,
        stock: null,
        log: [],
      }
    : loadLiveWalletBonus(parcel.seed, year);

  const startingFunds = saved.initialized
    ? saved.startingFunds
    : Number.isFinite(options.startingFunds)
    ? Math.max(0, Math.round(options.startingFunds))
    : computeFarmStartingFunds(parcel);

  const initialBalance = saved.initialized ? saved.liveEarned : startingFunds;
  const initialLastSimMs = saved.initialized && saved.lastSimulatedRealMs > 0
    ? saved.lastSimulatedRealMs
    : Number.isFinite(options.bornAtRealMs)
    ? Math.round(options.bornAtRealMs)
    : Date.now();

  const initialLog = saved.initialized
    ? [...saved.log]
    : startingFunds > 0
    ? [
        {
          time: options.birthTimeLabel || 'Day 1',
          kind: 'founding',
          icon: '🌱',
          text: `Farm founded · starting funds`,
          amount: startingFunds,
        },
      ]
    : [];

  // Start shelves strictly at 0 unless restored from real prior farmer deliveries!
  const stock = {};
  for (const g of goods) {
    stock[g.id] = saved.stock && saved.deliveredCount > 0 ? Math.max(0, Number(saved.stock[g.id] || 0)) : 0;
  }

  const runtime = {
    seed: parcel.seed,
    year,
    goods,
    stock,
    startingFunds,
    liveEarned: initialBalance,
    totalEarned: saved.initialized ? saved.totalEarned : 0,
    totalPayroll: saved.totalPayroll,
    paydayCount: saved.paydayCount,
    paidPeriods: [...saved.paidPeriods],
    paydayState: saved.paydayState,
    soldCount: saved.soldCount,
    stockedCount: saved.stockedCount,
    deliveredCount: saved.deliveredCount,
    fishCount: saved.fishCount,
    lastSimulatedRealMs: initialLastSimMs,
    awayHoursSimulated: saved.awayHoursSimulated || 0,
    log: initialLog,
    popups: [], // { text, color, kind: 'stock'|'sale'|'payroll', bornAt, worldPos, offsetY }
    lastSaleSec: -10,
    lastFarmerCycleSeen: new Map(), // farmerId -> last cycle index delivered
    lastCarryingCycleSeen: new Map(), // farmerId -> last cycle index seen physically carrying goods to Stand
    lastFishCatchSeen: new Map(), // farmerId -> last catch cycle caught at pond
    lastFishDropSeen: new Map(), // farmerId -> last trip index dropped at stand
    pendingFishByFarmer: new Map(), // farmerId -> { fish, catchPrice } carried in basket to Farm Stand!
    villagerVisitsSeen: new Set(), // visitKey -> prevents duplicate purchase per villager visit
    burglarEventsSeen: new Set(), // eventKey -> prevents duplicate robbery/foiled entries
    villagerSalesCount: 0,
    burglarRobberiesCount: 0,
    burglarFoiledCount: 0,
    version: 0,

    addLog(entry) {
      this.log.unshift(entry);
      if (this.log.length > 12) this.log.length = 12;
      this.version++;
      saveLiveWalletBonus(this.seed, this.year, this);
    },

    recordDelivery({ farmerName, moodEmoji = '', good, qty = 2, timeSec, hour = 13.5, standPos, modifiers = null }) {
      const g = good || this.goods[0];

      // Farmers strictly deposit fresh produce onto the Farm Stand shelves;
      // NO cash is earned until a visiting townsfolk actually buys from the Stand!
      this.stock[g.id] = (this.stock[g.id] || 0) + qty;
      this.stockedCount += qty;
      this.deliveredCount += qty;
      this.popups.push({
        text: `+${qty} ${g.icon}`,
        color: '#20522e',
        bg: 'rgba(240, 252, 242, 0.56)',
        kind: 'stock',
        bornAt: timeSec,
        worldPos: standPos ? [standPos[0], standPos[1], 3.35] : [0, 0, 3.35],
      });
      const who = moodEmoji ? `${moodEmoji} ${farmerName}` : farmerName;
      this.addLog({
        time: formatHour12(hour),
        kind: 'stock',
        icon: g.icon,
        text: `${who} stocked ${qty}× ${g.shortName} at Stand`,
        amount: 0,
      });
      return { good: g, qty, unitPrice: 0, revenue: 0 };
    },

    /**
     * Step 1 of fishing economy: farmer catches a fish at the pond/creek and puts it in their basket!
     * Does NOT cash in money yet — farmer must walk back to the Roadside Farm Stand to stock & sell it!
     */
    recordFishCatch({ farmerId = 'angler', farmerName, moodEmoji = '', fishingMult = 1.0, timeSec, hour = 13.5, fishPos, catchKey = null }) {
      const fish = pickFishCatch(
        catchKey || `${this.seed}:fish:${this.year}:${Math.round(timeSec * 10)}:${this.fishCount}`,
        fishingMult
      );
      this.pendingFishByFarmer.set(farmerId, { fish, fishingMult });
      this.popups.push({
        text: `${fish.icon}`,
        color: '#1b5575',
        bg: 'rgba(238, 250, 255, 0.54)',
        kind: 'stock',
        bornAt: timeSec,
        worldPos: fishPos ? [fishPos[0], fishPos[1], 2.55] : [0, 0, 2.55],
      });
      const who = moodEmoji ? `${moodEmoji} ${farmerName}` : farmerName;
      this.addLog({
        time: formatHour12(hour),
        kind: 'fish',
        icon: fish.icon,
        text: `${who} caught ${fish.name} (heading to Stand)`,
        amount: 0,
      });
      return { fish, pending: true };
    },

    /**
     * Step 2 of fishing economy: farmer walks up to the Roadside Farm Stand and brings in their fresh catch!
     * Immediately earns the farm real coins right at the Farm Stand!
     */
    recordFishDelivery({ farmerId = 'angler', farmerName, moodEmoji = '', fishingMult = 1.0, timeSec, hour = 13.5, standPos, modifiers = null, catchKey = null }) {
      const held = this.pendingFishByFarmer.get(farmerId);
      const fish =
        held?.fish ||
        pickFishCatch(
          catchKey || `${this.seed}:fish-drop:${this.year}:${this.fishCount}`,
          fishingMult
        );
      this.pendingFishByFarmer.delete(farmerId);
      const fishGood = this.goods.find((g) => g.role === 'fish') || FISH_GOOD;
      fishGood.basePrice = fish.basePrice;
      const priceMult = modifiers?.priceMult ?? 1;
      const revenue = Math.max(6, Math.round(fish.basePrice * priceMult * (0.9 + fishingMult * 0.1)));

      // Deposit the fresh catch onto the Farm Stand shelves; cash is earned when a visitor buys it!
      this.stock[fishGood.id] = (this.stock[fishGood.id] || 0) + 1;
      this.stockedCount += 1;
      this.deliveredCount += 1;
      this.fishCount += 1;
      this.popups.push({
        text: `+1 ${fish.icon}`,
        color: '#174f6e',
        bg: 'rgba(236, 250, 255, 0.54)',
        kind: 'stock',
        bornAt: timeSec,
        worldPos: standPos ? [standPos[0], standPos[1], 3.35] : [0, 0, 3.35],
      });
      const who = moodEmoji ? `${moodEmoji} ${farmerName}` : farmerName;
      this.addLog({
        time: formatHour12(hour),
        kind: 'fish',
        icon: fish.icon,
        text: `${who} stocked ${fish.name} at Stand`,
        amount: 0,
      });
      return { good: fishGood, fish, qty: 1, revenue: 0 };
    },

    recordBurglarRobbery({ eventKey, amount = 18, timeSec, hour = 23.0, standPos }) {
      if (eventKey && this.burglarEventsSeen.has(eventKey)) return null;
      if (eventKey) this.burglarEventsSeen.add(eventKey);
      // Steal up to 2 stocked items from the stand shelves + modest cash from the stand till (never below $0)
      let stolenItems = 0;
      let stolenIcon = '💰';
      const stocked = this.goods.filter((g) => (this.stock[g.id] || 0) > 0);
      if (stocked.length > 0) {
        stocked.sort((a, b) => (this.stock[b.id] || 0) - (this.stock[a.id] || 0));
        const pick = stocked[0];
        stolenItems = Math.min(2, this.stock[pick.id] || 0);
        this.stock[pick.id] = Math.max(0, (this.stock[pick.id] || 0) - stolenItems);
        stolenIcon = pick.icon || '💰';
      }
      const stolenCash = Math.min(this.liveEarned, Math.max(0, Math.round(amount)));
      this.liveEarned = Math.max(0, this.liveEarned - stolenCash);
      this.burglarRobberiesCount++;
      const popupText =
        stolenCash > 0 ? `🦝 -$${stolenCash}` : stolenItems > 0 ? `🦝 -${stolenItems} ${stolenIcon}` : '🦝 Robbed!';
      this.popups.push({
        text: popupText,
        color: '#8f1924',
        bg: 'rgba(255, 236, 238, 0.78)',
        kind: 'robbery',
        bornAt: timeSec,
        worldPos: standPos ? [standPos[0], standPos[1], 3.55] : [0, 0, 3.55],
      });
      const desc =
        stolenCash > 0 && stolenItems > 0
          ? `Masked Burglar robbed Stand (-$${stolenCash} & ${stolenItems}× stock)`
          : stolenCash > 0
          ? `Masked Burglar robbed Farm Stand (-$${stolenCash})`
          : stolenItems > 0
          ? `Masked Burglar swiped ${stolenItems}× goods from Stand`
          : `Masked Burglar raided the empty Farm Stand`;
      this.addLog({
        time: formatHour12(hour),
        kind: 'robbery',
        icon: '🦝',
        text: desc,
        amount: -stolenCash,
      });
      return { stolenCash, stolenItems };
    },

    recordBurglarFoiled({ eventKey, farmerName = 'Farmer', timeSec, hour = 23.0, standPos }) {
      const k = eventKey ? `${eventKey}:foiled` : null;
      if (k && this.burglarEventsSeen.has(k)) return null;
      if (k) this.burglarEventsSeen.add(k);
      this.burglarFoiledCount++;
      this.popups.push({
        text: '🚨 Foiled!',
        color: '#1b4f72',
        bg: 'rgba(232, 246, 255, 0.78)',
        kind: 'hero',
        bornAt: timeSec,
        worldPos: standPos ? [standPos[0], standPos[1], 3.55] : [0, 0, 3.55],
      });
      this.addLog({
        time: formatHour12(hour),
        kind: 'hero',
        icon: '🚨',
        text: `${farmerName} called out & scared off a Night Burglar!`,
        amount: 0,
      });
      return { foiled: true };
    },

    recordSale({ timeSec, hour = 13.5, standPos, modifiers, preferGoodId = null }) {
      // Strictly ONLY sell goods that farmers have actually dropped off at the Farm Stand!
      if (this.deliveredCount <= 0) return null;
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
      this.totalEarned += revenue;
      this.soldCount += qty;
      this.lastSaleSec = timeSec;
      this.popups.push({
        text: `${picked.icon} +$${revenue}`,
        color: '#804c06',
        bg: 'rgba(255, 248, 220, 0.58)',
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

    /**
     * Records a Visiting Villager purchase at the Farm Stand!
     * Strictly requires real farm production (`deliveredCount > 0`), buys stocked shelf goods
     * when available (with a friendly neighborhood tip!) and adds directly to the Farm Wallet!
     */
    recordVillagerPurchase({ visitKey, villagerName = 'Townsfolk', timeSec, hour = 13.5, standPos, modifiers }) {
      if (visitKey && this.villagerVisitsSeen.has(visitKey)) return null;
      if (this.deliveredCount <= 0) return null;

      // Strictly require real farmer-deposited stock on the Farm Stand shelves (never sell phantom goods!)
      const stocked = this.goods.filter((g) => (this.stock[g.id] || 0) > 0);
      if (stocked.length === 0) return null;
      stocked.sort((a, b) => (this.stock[b.id] || 0) - (this.stock[a.id] || 0));
      const picked = stocked[0];
      const avail = this.stock[picked.id] || 1;
      const qty = Math.min(avail, avail >= 3 ? 2 : 1);
      this.stock[picked.id] = Math.max(0, avail - qty);

      const priceMult = modifiers?.priceMult ?? 1;
      const honeyBonus = picked.role === 'honey' ? (modifiers?.honeyMult ?? 1) : 1;
      const unitPrice = Math.max(2, Math.round(picked.basePrice * priceMult * honeyBonus));
      const tip = 2;
      const revenue = unitPrice * qty + tip;

      if (visitKey) this.villagerVisitsSeen.add(visitKey);
      this.liveEarned += revenue;
      this.totalEarned += revenue;
      this.soldCount += qty;
      this.villagerSalesCount += 1;
      this.lastSaleSec = timeSec;
      this.popups.push({
        text: `${picked.icon} +$${revenue}`,
        color: '#804c06',
        bg: 'rgba(255, 248, 220, 0.58)',
        kind: 'sale',
        bornAt: timeSec,
        worldPos: standPos ? [standPos[0] + 0.25, standPos[1] - 0.1, 3.65] : [0, 0, 3.65],
      });
      this.addLog({
        time: formatHour12(hour),
        kind: 'sale',
        icon: '🛍️',
        text: `${villagerName} bought ${qty}× ${picked.shortName}`,
        amount: revenue,
      });
      return { good: picked, qty, revenue, unitPrice, villagerName };
    },

    /**
     * Biweekly Farmer Payday (every 14 days on the farm's calendar).
     * Automatically pays each farmer their biweekly wage from the Farm Wallet,
     * pops floating Payday coin badges above the crew, logs to the net ledger,
     * and sets a 3-day crew mood effect (warm boost when paid in full, gentle IOU slump when short).
     */
    processBiweeklyPayday({
      parcel: targetParcel = parcel,
      dayOfYear = 14,
      hour = 13.5,
      timeSec = 0,
      farmerPositions = [],
      standPos = null,
      force = false,
      silentPopups = false,
    } = {}) {
      const cycleNum = Math.max(1, Math.floor(dayOfYear / PAYDAY_INTERVAL_DAYS));
      const cycleKey = `${this.year}:p${cycleNum}`;
      if (!force) {
        if (!isPaydayDay(dayOfYear)) return null;
        if (this.paidPeriods.includes(cycleKey)) return null;
      }

      const payroll = computeCrewPayroll(targetParcel);
      if (!payroll.items.length || payroll.totalWage <= 0) return null;

      const available = Math.max(0, Math.round(this.liveEarned));
      const paid = Math.min(available, payroll.totalWage);
      this.liveEarned = Math.max(0, available - paid);
      this.totalPayroll += paid;
      this.paydayCount += 1;
      if (!force && !this.paidPeriods.includes(cycleKey)) {
        this.paidPeriods.push(cycleKey);
      }

      const status = paid >= payroll.totalWage ? 'paid' : paid > 0 ? 'short' : 'unpaid';
      this.paydayState = {
        status,
        dayOfYear,
        expiresDayOfYear: Math.min(365, dayOfYear + 3),
        paid,
        owed: payroll.totalWage,
        cycleKey,
        sticky: Boolean(force),
      };

      if (!silentPopups) {
        const fallbackPos = standPos || targetParcel?.farmstand?.position || [0, 0];
        if (status === 'paid') {
          payroll.items.forEach((item, idx) => {
            const pos = farmerPositions[idx] || [fallbackPos[0] + (idx - 1) * 1.1, fallbackPos[1]];
            this.popups.push({
              text: `🪙 Payday! $${item.wage}`,
              color: '#235e36',
              bg: 'rgba(233, 250, 236, 0.96)',
              kind: 'payroll',
              bornAt: timeSec + idx * 0.14,
              worldPos: [pos[0], pos[1], 2.95],
            });
          });
        } else if (status === 'short') {
          const pos = farmerPositions[0] || fallbackPos;
          this.popups.push({
            text: `🪙 Partial Pay $${paid}/$${payroll.totalWage}`,
            color: '#8a520a',
            bg: 'rgba(255, 246, 224, 0.96)',
            kind: 'payroll',
            bornAt: timeSec,
            worldPos: [pos[0], pos[1], 3.1],
          });
        } else {
          const pos = farmerPositions[0] || fallbackPos;
          this.popups.push({
            text: `📝 Payday IOU ($${payroll.totalWage})`,
            color: '#7f382e',
            bg: 'rgba(255, 238, 236, 0.96)',
            kind: 'payroll',
            bornAt: timeSec,
            worldPos: [pos[0], pos[1], 3.1],
          });
        }
      }

      const n = payroll.items.length;
      const crewWord = n === 1 ? payroll.items[0].name : `${n} farmers`;
      if (status === 'paid') {
        this.addLog({
          time: formatHour12(hour),
          kind: 'payroll',
          icon: '💸',
          text: `Biweekly Payday · Paid ${crewWord}`,
          amount: -paid,
        });
      } else if (status === 'short') {
        this.addLog({
          time: formatHour12(hour),
          kind: 'payroll',
          icon: '💸',
          text: `Partial Payday · Paid $${paid} of $${payroll.totalWage}`,
          amount: -paid,
        });
      } else {
        this.addLog({
          time: formatHour12(hour),
          kind: 'payroll',
          icon: '📝',
          text: `Payday IOU · Wallet at $0 (owed $${payroll.totalWage})`,
          amount: 0,
        });
      }

      return { status, paid, owed: payroll.totalWage, balanceAfter: this.liveEarned, items: payroll.items };
    },

    /**
     * Stamps the current wall-clock time while the player is actively viewing the farm
     * so live play and offline catch-up never double-count elapsed time.
     */
    touchActive(nowMs = Date.now(), persist = false) {
      if (Number.isFinite(nowMs) && nowMs > (this.lastSimulatedRealMs || 0)) {
        this.lastSimulatedRealMs = Math.round(nowMs);
        if (persist && !options.ignoreStorage) {
          saveLiveWalletBonus(this.seed, this.year, this);
        }
      }
    },

    /**
     * Deterministic Offline Away-Time Catch-Up Simulation.
     * Advances a living farm across elapsed real-world time while off-screen or closed:
     *   1. Daytime farmers (6 AM – 7 PM) harvest & deposit goods onto the Stand ($0 earned on deposit).
     *   2. Daytime visitors (8 AM – 7 PM) buy STRICTLY from available Stand stock (never phantom goods!)
     *      and pay coins directly into the Farm Wallet.
     *   3. Any crossed biweekly payday (every 14 farm days) pays the crew automatically.
     */
    simulateElapsedAway({
      parcel: targetParcel = parcel,
      almanac = null,
      nowMs = Date.now(),
      birth = null,
      force = false,
    } = {}) {
      const prevMs = this.lastSimulatedRealMs || birth?.bornAtRealMs || nowMs;
      const elapsedRealMs = Math.max(0, nowMs - prevMs);
      if (!force && elapsedRealMs < 45_000) {
        if (nowMs > prevMs) this.lastSimulatedRealMs = Math.round(nowMs);
        return null;
      }

      const rawFarmHours = (elapsedRealMs / 3600000) * FARM_TIME_SCALE;
      const elapsedFarmHours = Math.min(30 * 24, rawFarmHours); // cap at 30 farm days per catch-up pass
      if (elapsedFarmHours < 0.08 && !force) {
        this.lastSimulatedRealMs = Math.round(nowMs);
        return null;
      }

      const startMoment = getFarmNowMoment(almanac, new Date(prevMs), birth);
      const startTotalHours =
        ((startMoment.year - 2026) * 365 + (startMoment.dayOfYear - 1)) * 24 +
        (startMoment.exactHour ?? startMoment.hour);

      const standWorkers = (targetParcel?.farmers || []).filter((f) => f.worksStand);
      const workerCount = Math.max(1, standWorkers.length || (targetParcel?.farmers || []).length || 1);
      const nonFishGoods = this.goods.filter((g) => g.role !== 'fish');
      const stockPool = nonFishGoods.length > 0 ? nonFishGoods : this.goods;
      const rng = createRng(`${this.seed}:away:${Math.floor(prevMs / 60000)}:${Math.round(elapsedFarmHours * 10)}`);

      const wholeHours = Math.floor(elapsedFarmHours);
      const fracTail = elapsedFarmHours - wholeHours;
      const steps = [];
      for (let s = 0; s < wholeHours; s++) steps.push({ offsetH: s + 0.5, weight: 1.0 });
      if (fracTail >= 0.15) steps.push({ offsetH: wholeHours + fracTail * 0.5, weight: fracTail });

      let stockedWhileAway = 0;
      let soldWhileAway = 0;
      let revenueWhileAway = 0;
      let payrollWhileAway = 0;
      let paydaysProcessed = 0;
      const seenPaydays = new Set();

      for (const step of steps) {
        const curTotalH = startTotalHours + step.offsetH;
        const totalDays = Math.floor(curTotalH / 24);
        const simDayOfYear = ((((totalDays % 365) + 365) % 365) + 1);
        const simHour = ((curTotalH % 24) + 24) % 24;
        const dayInfo = almanac?.days?.[Math.max(0, Math.min(364, simDayOfYear - 1))] || null;
        const season = dayInfo?.season || 'summer';
        const weather = dayInfo ? evaluateWeatherAtHour(dayInfo, simHour) : 'clear';
        const tempInfo = dayInfo ? evaluateTemperatureAtHour(dayInfo, simHour) : { tempC: 18 };
        const activeEv = dayInfo?.cropEvent || dayInfo?.event || null;
        const mods = evaluateEconomicModifiers(targetParcel, {
          season,
          weather,
          tempC: tempInfo.tempC,
          activeEvent: activeEv,
        });

        // 1. Daytime farmer stocking (6:00 AM – 7:59 PM) — strictly deposit only ($0 earned!)
        if (simHour >= 6 && simHour < 20) {
          const expectedDeposits = workerCount * 0.58 * mods.yieldMult * step.weight;
          const baseUnits = Math.floor(expectedDeposits);
          const extraUnit = rng() < expectedDeposits - baseUnits ? 1 : 0;
          const depositUnits = baseUnits + extraUnit;
          for (let d = 0; d < depositUnits; d++) {
            const g = stockPool[Math.floor(rng() * stockPool.length)] || this.goods[0];
            if ((this.stock[g.id] || 0) >= 28) continue;
            const qty = rng() < 0.35 ? 2 : 1;
            this.stock[g.id] = Math.min(30, (this.stock[g.id] || 0) + qty);
            this.stockedCount += qty;
            this.deliveredCount += qty;
            stockedWhileAway += qty;
          }
        }

        // 2. Daytime visiting townsfolk purchases (8:00 AM – 7:59 PM) — strictly from available Stand stock!
        if (simHour >= 8 && simHour < 20 && this.deliveredCount > 0) {
          const expectedVisitors = 0.85 * mods.demandMult * step.weight;
          const baseVisitors = Math.floor(expectedVisitors);
          const extraVisitor = rng() < expectedVisitors - baseVisitors ? 1 : 0;
          const visitors = baseVisitors + extraVisitor;
          for (let v = 0; v < visitors; v++) {
            const stocked = this.goods.filter((g) => (this.stock[g.id] || 0) > 0);
            if (stocked.length === 0) break;
            stocked.sort((a, b) => (this.stock[b.id] || 0) - (this.stock[a.id] || 0));
            const picked = stocked[0];
            const avail = this.stock[picked.id] || 0;
            if (avail <= 0) break;
            const qty = Math.min(avail, avail >= 3 && rng() < 0.5 ? 2 : 1);
            this.stock[picked.id] = Math.max(0, avail - qty);

            const honeyBonus = picked.role === 'honey' ? (mods.honeyMult ?? 1) : 1;
            const unitPrice = Math.max(2, Math.round(picked.basePrice * mods.priceMult * honeyBonus));
            const revenue = unitPrice * qty + 2; // matches live recordVillagerPurchase tip

            this.liveEarned += revenue;
            this.totalEarned += revenue;
            this.soldCount += qty;
            this.villagerSalesCount += 1;
            soldWhileAway += qty;
            revenueWhileAway += revenue;
          }
        }

        // 3. Crossed biweekly payday (processed once per payday day around noon)
        if (isPaydayDay(simDayOfYear) && simHour >= 11 && !seenPaydays.has(simDayOfYear)) {
          seenPaydays.add(simDayOfYear);
          const payRes = this.processBiweeklyPayday({
            parcel: targetParcel,
            dayOfYear: simDayOfYear,
            hour: 12,
            timeSec: 0,
            silentPopups: true,
          });
          if (payRes) {
            paydaysProcessed += 1;
            payrollWhileAway += payRes.paid || 0;
          }
        }
      }

      this.lastSimulatedRealMs = Math.round(nowMs);
      this.awayHoursSimulated = Number(((this.awayHoursSimulated || 0) + elapsedFarmHours).toFixed(2));

      const awayDays = Math.floor(elapsedFarmHours / 24);
      const awayRemH = Math.round(elapsedFarmHours % 24);
      const durLabel =
        awayDays > 0
          ? awayRemH > 0
            ? `${awayDays}d ${awayRemH}h`
            : `${awayDays}d`
          : elapsedFarmHours >= 1
          ? `${Math.round(elapsedFarmHours)}h`
          : `${Math.max(1, Math.round(elapsedFarmHours * 60))}m`;

      const endMoment = getFarmNowMoment(almanac, new Date(nowMs), birth);
      if (stockedWhileAway > 0 || soldWhileAway > 0) {
        const parts = [];
        if (stockedWhileAway > 0) parts.push(`stocked ${stockedWhileAway}`);
        if (soldWhileAway > 0) parts.push(`visitors bought ${soldWhileAway}`);
        this.addLog({
          time: formatHour12(endMoment.hour),
          kind: revenueWhileAway > 0 ? 'sale' : 'stock',
          icon: '🕰️',
          text: `While away (${durLabel}): ${parts.join(' · ')}`,
          amount: revenueWhileAway,
        });
      } else {
        this.version++;
        if (!options.ignoreStorage) saveLiveWalletBonus(this.seed, this.year, this);
      }

      return {
        elapsedRealMs,
        elapsedFarmHours,
        durLabel,
        stockedWhileAway,
        soldWhileAway,
        revenueWhileAway,
        payrollWhileAway,
        paydaysProcessed,
        netDelta: revenueWhileAway - payrollWhileAway,
      };
    },

    prunePopups(timeSec) {
      if (!this.popups.length) return;
      this.popups = this.popups.filter((p) => timeSec - p.bornAt >= -1.0 && timeSec - p.bornAt < 4.3);
    },

    exportState() {
      return {
        v: 1,
        seed: this.seed,
        year: this.year,
        startingFunds: this.startingFunds,
        liveEarned: this.liveEarned,
        totalEarned: this.totalEarned,
        totalPayroll: this.totalPayroll,
        paydayCount: this.paydayCount,
        paidPeriods: [...this.paidPeriods],
        paydayState: this.paydayState,
        soldCount: this.soldCount,
        stockedCount: this.stockedCount,
        deliveredCount: this.deliveredCount,
        fishCount: this.fishCount,
        lastSimulatedRealMs: this.lastSimulatedRealMs,
        awayHoursSimulated: this.awayHoursSimulated,
        stock: { ...this.stock },
        log: this.log.slice(0, 12),
        villagerSalesCount: this.villagerSalesCount || 0,
        burglarRobberiesCount: this.burglarRobberiesCount || 0,
        burglarFoiledCount: this.burglarFoiledCount || 0,
        villagerVisitsSeen: [...this.villagerVisitsSeen].slice(-64),
        burglarEventsSeen: [...this.burglarEventsSeen].slice(-32),
        version: this.version,
      };
    },

    applyRemoteState(remote) {
      if (!remote || typeof remote !== 'object') return false;
      if (Number.isFinite(remote.startingFunds)) this.startingFunds = Number(remote.startingFunds);
      if (Number.isFinite(remote.liveEarned)) this.liveEarned = Number(remote.liveEarned);
      if (Number.isFinite(remote.totalEarned)) this.totalEarned = Number(remote.totalEarned);
      if (Number.isFinite(remote.totalPayroll)) this.totalPayroll = Number(remote.totalPayroll);
      if (Number.isFinite(remote.paydayCount)) this.paydayCount = Number(remote.paydayCount);
      if (Array.isArray(remote.paidPeriods)) this.paidPeriods = [...remote.paidPeriods];
      if (typeof remote.paydayState === 'string') this.paydayState = remote.paydayState;
      if (Number.isFinite(remote.soldCount)) this.soldCount = Number(remote.soldCount);
      if (Number.isFinite(remote.stockedCount)) this.stockedCount = Number(remote.stockedCount);
      if (Number.isFinite(remote.deliveredCount)) this.deliveredCount = Number(remote.deliveredCount);
      if (Number.isFinite(remote.fishCount)) this.fishCount = Number(remote.fishCount);
      if (Number.isFinite(remote.lastSimulatedRealMs)) this.lastSimulatedRealMs = Number(remote.lastSimulatedRealMs);
      if (Number.isFinite(remote.awayHoursSimulated)) this.awayHoursSimulated = Number(remote.awayHoursSimulated);
      if (remote.stock && typeof remote.stock === 'object') {
        for (const g of this.goods) {
          this.stock[g.id] = Math.max(0, Number(remote.stock[g.id] || 0));
        }
      }
      if (Array.isArray(remote.log)) this.log = remote.log.slice(0, 12);
      if (Number.isFinite(remote.villagerSalesCount)) this.villagerSalesCount = Number(remote.villagerSalesCount);
      if (Number.isFinite(remote.burglarRobberiesCount)) this.burglarRobberiesCount = Number(remote.burglarRobberiesCount);
      if (Number.isFinite(remote.burglarFoiledCount)) this.burglarFoiledCount = Number(remote.burglarFoiledCount);
      if (Array.isArray(remote.villagerVisitsSeen)) {
        for (const k of remote.villagerVisitsSeen) this.villagerVisitsSeen.add(k);
      }
      if (Array.isArray(remote.burglarEventsSeen)) {
        for (const k of remote.burglarEventsSeen) this.burglarEventsSeen.add(k);
      }
      this.version = Math.max(this.version + 1, Number(remote.version || 0));
      if (!options.ignoreStorage) saveLiveWalletBonus(this.seed, this.year, this);
      return true;
    },
  };

  if (!saved.initialized && !options.ignoreStorage) {
    saveLiveWalletBonus(parcel.seed, year, runtime);
  }
  return runtime;
}
