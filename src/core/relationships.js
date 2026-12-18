import { createRng, hashSeed } from './prng.js';
import { getFarmerPersonality, getFarmerTraits } from './economy.js';

const REL_STORAGE_PREFIX = 'artazen_farm_rel_v1:';
const MEMORY_LIMIT = 10;
const OUTING_HISTORY = 32;

// Keep the story separate from the short-lived feed and its wall-clock timestamps.
function bondHistory(s = {}) {
  return {
    memories: Array.isArray(s.memories) ? s.memories.slice(0, MEMORY_LIMIT).map(m => ({ ...m })) : [],
    favoriteSiteId: s.favoriteSiteId ?? null,
    siteVisits: Array.isArray(s.siteVisits) ? s.siteVisits.slice(0, 16).map(v => ({ ...v })) : [],
    outingKeys: Array.isArray(s.outingKeys) ? s.outingKeys.slice(0, OUTING_HISTORY) : [],
  };
}

function remember(graph, rel, dayKey, event, farmerId = rel.aId, kind = event.kind) {
  const otherId = farmerId === rel.aId ? rel.bId : rel.aId;
  const entry = { ...event, dayKey: dayKey || null, farmerId, otherId };
  const memories = rel.memories;
  // Don't let a day's repeated small talk crowd out the picnic or apology.
  if (entry.dayKey && kind !== 'outing') {
    const duplicate = memories.findIndex(m => m.dayKey === entry.dayKey && m.kind === kind && m.text === event.text);
    if (duplicate >= 0) memories.splice(duplicate, 1);
  }
  memories.unshift({ ...entry, kind });
  if (memories.length > MEMORY_LIMIT) memories.pop();
  if (graph) graph.log.unshift(entry);
}

export function relPairKey(idA, idB) {
  return idA < idB ? `${idA}::${idB}` : `${idB}::${idA}`;
}

const VISITOR_REL_PREFIX = 'visitor:';

/** Stable relationship-graph id for a townsfolk cast member (Maya → visitor:maya). */
export function visitorRelId(castId) {
  if (!castId) return null;
  const raw = String(castId);
  if (raw.startsWith(VISITOR_REL_PREFIX)) return raw;
  return `${VISITOR_REL_PREFIX}${raw}`;
}

export function isVisitorRelId(id) {
  return Boolean(id) && String(id).startsWith(VISITOR_REL_PREFIX);
}

export function visitorCastIdFromRelId(id) {
  if (!isVisitorRelId(id)) return null;
  return String(id).slice(VISITOR_REL_PREFIX.length);
}

function makeVisitorFarmerRel(visitorId, visitorName, farmer) {
  return syncPairMetrics({
    ...bondHistory(),
    aId: visitorId,
    bId: farmer.id,
    aName: visitorName || visitorCastIdFromRelId(visitorId) || 'Visitor',
    bName: farmer.shortName || farmer.name || 'Farmer',
    aToB: 2,
    bToA: 4,
    aRomance: 0,
    bRomance: 0,
    affinity: 0,
    romance: 0,
    betrayed: false,
    chatCount: 0,
    kissCount: 0,
    betrayalCount: 0,
    daysShared: 0,
    lastDayKey: null,
    momentsToday: 0,
    greetCount: 0,
    greetCountToday: 0,
    lastGreetDayKey: null,
    sharedMomentCount: 0,
    lastCoFishDay: null,
    lastCoBenchDay: null,
    lastCoDanceDay: null,
    lastCoChatDay: null,
    paceId: 'neighborly',
    paceLabel: 'Neighborly',
    estTime: 'a few visits',
    paceMult: 1.12,
    paceAtoB: 1.08,
    paceBtoA: 1.04,
    kind: 'visitor_farmer',
    stage: 'acquaintances',
  });
}

function restoreVisitorFarmerRel(s) {
  return syncPairMetrics({
    ...bondHistory(s),
    aId: s.aId,
    bId: s.bId,
    aName: s.aName || 'Visitor',
    bName: s.bName || 'Farmer',
    aToB: Number(s.aToB ?? s.affinity ?? 4),
    bToA: Number(s.bToA ?? s.affinity ?? 4),
    aRomance: 0,
    bRomance: 0,
    affinity: Number(s.affinity ?? 0),
    romance: 0,
    betrayed: false,
    chatCount: Number(s.chatCount || 0),
    kissCount: 0,
    betrayalCount: 0,
    daysShared: Number(s.daysShared || 0),
    lastDayKey: s.lastDayKey || null,
    momentsToday: Number(s.momentsToday || 0),
    greetCount: Number(s.greetCount || 0),
    greetCountToday: Number(s.greetCountToday || 0),
    lastGreetDayKey: s.lastGreetDayKey || null,
    // Older edges combined greetings and shared leisure in chatCount.
    sharedMomentCount: Number(s.sharedMomentCount ?? Math.max(0, (s.chatCount || 0) - (s.greetCount || 0))),
    lastCoFishDay: s.lastCoFishDay ?? null,
    lastCoBenchDay: s.lastCoBenchDay ?? null,
    lastCoDanceDay: s.lastCoDanceDay ?? null,
    lastCoChatDay: s.lastCoChatDay ?? null,
    paceId: s.paceId || 'neighborly',
    paceLabel: s.paceLabel || 'Neighborly',
    estTime: s.estTime || 'a few visits',
    paceMult: Number(s.paceMult || 1.12),
    paceAtoB: Number(s.paceAtoB || 1.08),
    paceBtoA: Number(s.paceBtoA || 1.04),
    kind: 'visitor_farmer',
    stage: 'acquaintances',
  });
}

export function clampScore(val, min = -100, max = 100) {
  return Math.max(min, Math.min(max, Math.round(val * 10) / 10));
}

/**
 * Maps a single person's directional feeling (-100..+100) + romantic spark (0..100)
 * onto the unified Enemies -> Friends -> Lovers spectrum (-100..+100).
 */
export function computeSpectrumScore(feeling, romance = 0) {
  if (feeling < 0) return clampScore(feeling, -100, 0);
  // Friendly zone 0..+55, romantic zone +55..+100 when romantic spark blossoms!
  const friendlyPart = Math.min(55, feeling * 0.62);
  const romanticPart = romance > 12 ? ((romance - 12) / 88) * 45 : 0;
  const platonicBonus = romance <= 12 && feeling > 65 ? ((feeling - 65) / 35) * 10 : 0;
  return clampScore(Math.max(feeling * 0.68, friendlyPart + romanticPart + platonicBonus), -100, 100);
}

export function spectrumToPct(score) {
  return Math.max(2, Math.min(98, Math.round(((score + 100) / 200) * 100)));
}

export function getDirectionalFeelingLabel(feeling, romance = 0) {
  if (feeling <= -55) return { emoji: '💢', label: 'Enemy', color: '#9c2323' };
  if (feeling <= -25) return { emoji: '⚡', label: 'Rival', color: '#a83c24' };
  if (feeling < 0) return { emoji: '🌧️', label: 'Frosty', color: '#6b707c' };
  if (romance >= 72 && feeling >= 45) return { emoji: '💞', label: 'In Love', color: '#c4315c' };
  if (romance >= 44 && feeling >= 25) return { emoji: '💕', label: 'Smitten', color: '#d94872' };
  if (romance >= 20 && feeling >= 18) return { emoji: '💘', label: 'Crush', color: '#cf5a28' };
  if (feeling >= 52) return { emoji: '🌟', label: 'Bestie', color: '#2b7a4b' };
  if (feeling >= 24) return { emoji: '🤝', label: 'Friend', color: '#3b7a57' };
  return { emoji: '👋', label: 'Acquaintance', color: '#5c6b5e' };
}

export function syncPairMetrics(rel) {
  const aF = rel.aToB ?? rel.affinity ?? 0;
  const bF = rel.bToA ?? rel.affinity ?? 0;
  const aR = rel.aRomance ?? rel.romance ?? 0;
  const bR = rel.bRomance ?? rel.romance ?? 0;
  rel.aToB = clampScore(aF, -100, 100);
  rel.bToA = clampScore(bF, -100, 100);
  rel.aRomance = clampScore(aR, 0, 100);
  rel.bRomance = clampScore(bR, 0, 100);
  // Aggregate compatibility fields (weighted slightly toward the cooler side so mutual romance takes both!)
  rel.affinity = Math.round((rel.aToB + rel.bToA) * 0.5);
  rel.romance = Math.round((rel.aRomance + rel.bRomance) * 0.5);
  rel.aSpectrum = computeSpectrumScore(rel.aToB, rel.aRomance);
  rel.bSpectrum = computeSpectrumScore(rel.bToA, rel.bRomance);
  rel.stage = computeRelationshipStage(rel);
  return rel;
}

export function computeRelationshipStage(rel) {
  const aF = rel.aToB ?? rel.affinity ?? 0;
  const bF = rel.bToA ?? rel.affinity ?? 0;
  const aR = rel.aRomance ?? rel.romance ?? 0;
  const bR = rel.bRomance ?? rel.romance ?? 0;
  const minF = Math.min(aF, bF);
  const avgF = (aF + bF) * 0.5;
  const minR = Math.min(aR, bR);
  const maxR = Math.max(aR, bR);

  if (rel.betrayed && (minF < 15 || avgF < 15)) return 'heartbroken';
  if (avgF <= -55 || (aF <= -55 && bF <= -55)) return 'enemies';
  if (avgF <= -25 || minF <= -40) return 'rivals';
  // Mutual Lovers / Dating require BOTH people to reciprocate!
  if (minR >= 70 && minF >= 42) return 'partners';
  if (minR >= 40 && minF >= 22) return 'dating';
  // One-sided crush when one person is smitten while the other hasn't caught feelings yet!
  if (maxR >= 24 && minR < 16 && Math.max(aF, bF) >= 20) return 'one_sided_crush';
  if (maxR >= 20 && avgF >= 20) return 'flirting';
  if (minF >= 45) return 'close_friends';
  if (avgF >= 22 && minF >= 8) return 'friends';
  if (minF < 0) return 'strained';
  return 'acquaintances';
}

export function getRelationshipBadge(stage) {
  switch (stage) {
    case 'partners':
      return { emoji: '💞', label: 'Lovers', color: '#c4315c' };
    case 'dating':
      return { emoji: '💕', label: 'Dating', color: '#d94872' };
    case 'one_sided_crush':
      return { emoji: '💘', label: '1-Sided Crush', color: '#d45a2a' };
    case 'flirting':
      return { emoji: '✨', label: 'Mutual Crush', color: '#cf6f28' };
    case 'close_friends':
      return { emoji: '🌟', label: 'Besties', color: '#2b7a4b' };
    case 'friends':
      return { emoji: '🤝', label: 'Friends', color: '#3b7a57' };
    case 'heartbroken':
      return { emoji: '💔', label: 'Heartbroken', color: '#a82634' };
    case 'enemies':
      return { emoji: '💢', label: 'Enemies', color: '#9c2323' };
    case 'rivals':
      return { emoji: '⚡', label: 'Rivals', color: '#9c3626' };
    case 'strained':
      return { emoji: '🌧️', label: 'Strained', color: '#6b707c' };
    default:
      return { emoji: '👋', label: 'Acquaintances', color: '#5c6b5e' };
  }
}

export function isRomanticRelationship(rel) {
  if (!rel) return false;
  return rel.stage === 'dating' || rel.stage === 'partners' || (rel.romance ?? 0) >= 42;
}

export function isFoundFamilyBond(rel) {
  if (!rel) return false;
  if (isRomanticRelationship(rel) || rel.betrayed) return false;
  return (
    rel.stage === 'close_friends' ||
    rel.stage === 'friends' ||
    (Math.min(rel.aToB ?? 0, rel.bToA ?? 0) >= 28 && (rel.romance ?? 0) < 22)
  );
}

const PRIVATE_LANGUAGE_HABITS = [
  { id: 'orchard_nod', icon: '🍃', phrase: 'their quiet orchard nod' },
  { id: 'bridge_whistle', icon: '🎵', phrase: 'a soft bridge whistle only they share' },
  { id: 'joke_tag', icon: '😄', phrase: 'finishing each other’s punchlines' },
  { id: 'gate_wave', icon: '👋', phrase: 'a silly two-finger gate wave' },
  { id: 'barn_tap', icon: '🪵', phrase: 'three taps on the barn rail' },
  { id: 'creek_hum', icon: '🌊', phrase: 'humming the creek tune together' },
];

const KEEPSAKE_LABELS = {
  bouquet: { icon: '💐', label: 'Pressed wildflowers' },
  picnic: { icon: '🧺', label: 'Meadow picnic ribbon' },
  stargaze: { icon: '✨', label: 'Night of the Perseids' },
  birthday_cheer: { icon: '🎂', label: 'Birthday candle stub' },
  chore_cover: { icon: '🌾', label: 'Shared chore coin' },
  barn_repair: { icon: '🔧', label: 'Barn repair splinter' },
  spring_walk: { icon: '🌸', label: 'Spring blossom walk' },
  summer_soak: { icon: '☀️', label: 'Creek-soak afternoon' },
  autumn_fire: { icon: '🔥', label: 'Harvest fire cocoa' },
  winter_stars: { icon: '❄️', label: 'Winter star blanket' },
  porch_nightcap: { icon: '🍵', label: 'Porch nightcap mug' },
  greenhouse_smoke: { icon: '🌿', label: 'Greenhouse wind-down' },
};

export function pickPrivateLanguage(rel) {
  if (!rel) return null;
  if (rel.privateLanguage?.id) return rel.privateLanguage;
  const key = `${rel.aId || ''}:${rel.bId || ''}:privlang`;
  const h = hashSeed(key) | 0;
  const pick = PRIVATE_LANGUAGE_HABITS[Math.abs(h) % PRIVATE_LANGUAGE_HABITS.length];
  return { ...pick };
}

export function maybeUnlockPrivateLanguage(rel) {
  if (!rel || rel.privateLanguage?.id) return rel?.privateLanguage || null;
  const days = rel.daysShared || 0;
  const closeEnough =
    days >= 12 &&
    (rel.stage === 'friends' ||
      rel.stage === 'close_friends' ||
      rel.stage === 'dating' ||
      rel.stage === 'partners' ||
      rel.stage === 'flirting');
  if (!closeEnough) return null;
  rel.privateLanguage = pickPrivateLanguage(rel);
  return rel.privateLanguage;
}

export function pushKeepsake(rel, kind, dayKey = '') {
  if (!rel || !kind) return null;
  const meta = KEEPSAKE_LABELS[kind];
  if (!meta) return null;
  if (!Array.isArray(rel.keepsakes)) rel.keepsakes = [];
  if (rel.keepsakes.some((k) => k.kind === kind)) return null;
  const entry = { kind, icon: meta.icon, label: meta.label, dayKey: dayKey || null };
  rel.keepsakes.push(entry);
  if (rel.keepsakes.length > 8) rel.keepsakes.length = 8;
  return entry;
}

export function conflictStyleFromTemperament(shy01 = 0.5, funny01 = 0.5) {
  if (shy01 >= 0.62) return 'withdraw';
  if (funny01 >= 0.58) return 'deflect';
  if (funny01 <= 0.38) return 'lecture';
  if (shy01 <= 0.35) return 'blurt';
  return funny01 > shy01 ? 'deflect' : 'withdraw';
}

export function seasonalLoveKind(season = 'summer') {
  if (season === 'spring') return 'spring_walk';
  if (season === 'autumn' || season === 'fall') return 'autumn_fire';
  if (season === 'winter') return 'winter_stars';
  return 'summer_soak';
}

/**
 * Computes pair compatibility & multi-season relationship pace from BOTH farmers' personalities & traits.
 * Some pairs spark quickly (1–2 seasons), most deepen over ~1 farm year, and opposite/guarded pairs
 * take 1–2 years (or can even develop friction & rivalry!).
 */
function computePairChemistryProfile(parcel, farmerA, farmerB, rng) {
  const persA = getFarmerPersonality(parcel, farmerA);
  const persB = getFarmerPersonality(parcel, farmerB);
  const traitsA = getFarmerTraits(parcel, farmerA, persA);
  const traitsB = getFarmerTraits(parcel, farmerB, persB);

  const traitPaceA = traitsA.reduce((s, t) => s + (t.paceDelta || 0), 0);
  const traitPaceB = traitsB.reduce((s, t) => s + (t.paceDelta || 0), 0);

  // Friction check for classic clashing temperaments (e.g. Perfectionist vs Laid-Back/Daydreamer)
  const clash =
    (persA.id === 'perfectionist' && (persB.id === 'laid_back' || persB.id === 'daydreamer')) ||
    (persB.id === 'perfectionist' && (persA.id === 'laid_back' || persA.id === 'daydreamer'));

  const harmony =
    persA.id === persB.id ||
    (persA.socialStyle === 'warm' && persB.socialStyle === 'romantic') ||
    (persB.socialStyle === 'warm' && persA.socialStyle === 'romantic');

  const rawAtoB = Math.max(0.48, Math.min(1.75, (persA.relationshipPace || 1) + traitPaceA + (rng() - 0.48) * 0.34));
  const rawBtoA = Math.max(0.48, Math.min(1.75, (persB.relationshipPace || 1) + traitPaceB + (rng() - 0.48) * 0.34));
  const avgPace = (rawAtoB + rawBtoA) * 0.5 + (harmony ? 0.16 : 0) - (clash ? 0.24 : 0);

  let paceId = 'steady_burn';
  let paceLabel = 'Slow Burn';
  let estTime = '~1 yr';
  let paceMult = 0.88;
  if (avgPace >= 1.18) {
    paceId = 'fast_spark';
    paceLabel = 'Fast Spark';
    estTime = '1–2 seasons';
    paceMult = 1.42;
  } else if (avgPace <= 0.78 || clash) {
    paceId = 'guarded';
    paceLabel = 'Guarded';
    estTime = '1–2 yrs';
    paceMult = 0.56;
  }

  return {
    paceId,
    paceLabel,
    estTime,
    paceMult,
    paceAtoB: Number(rawAtoB.toFixed(2)),
    paceBtoA: Number(rawBtoA.toFixed(2)),
    clash,
    harmony,
  };
}

function saveRelationshipGraph(seed, graph) {
  if (!seed || typeof localStorage === 'undefined') return;
  try {
    const payload = {
      v: 2,
      pairs: graph.pairs,
      log: graph.log.slice(0, 18),
      version: graph.version,
    };
    localStorage.setItem(`${REL_STORAGE_PREFIX}${seed}`, JSON.stringify(payload));
  } catch {
    // Ignore private-mode / quota errors
  }
}

function loadRelationshipGraph(seed) {
  if (!seed || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${REL_STORAGE_PREFIX}${seed}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || (parsed.v !== 1 && parsed.v !== 2) || !parsed.pairs) return null;
    return parsed;
  } catch {
    return null;
  }
}

// The same memories must survive both a local reload and a viewer becoming leader.
function crewMemories(s) {
  return {
    ...bondHistory(s),
    bouquetCount: Number(s.bouquetCount || 0),
    picnicCount: Number(s.picnicCount || 0),
    stargazeCount: Number(s.stargazeCount || 0),
    birthdayCheers: Number(s.birthdayCheers || 0),
    choreCoverCount: Number(s.choreCoverCount || 0),
    careCount: Number(s.careCount || 0),
    friendBreakCount: Number(s.friendBreakCount || 0),
    lastFriendBreakDay: s.lastFriendBreakDay ?? null,
    lastPassingChatDay: s.lastPassingChatDay ?? null,
    jokeCount: Number(s.jokeCount || 0),
    jokeHits: Number(s.jokeHits || 0),
    jokeFlops: Number(s.jokeFlops || 0),
    lastConflictStyle: s.lastConflictStyle || null,
    jealousyCount: Number(s.jealousyCount || 0),
    uneasy: Boolean(s.uneasy),
    uneasyUntilDay: s.uneasyUntilDay || null,
    privateLanguage: s.privateLanguage ? { ...s.privateLanguage } : null,
    keepsakes: Array.isArray(s.keepsakes) ? s.keepsakes.slice(0, 8).map((m) => ({ ...m })) : [],
    seasonRituals: { ...s.seasonRituals },
    lastAnniversaryDay: s.lastAnniversaryDay || null,
  };
}

/**
 * Creates (or restores from localStorage) a farm's persistent asymmetric crew relationship graph.
 * Tracks BOTH directions independently (A -> B and B -> A on Enemies -> Friends -> Lovers)
 * with realistic multi-season / year-long pacing tailored to each pair's personalities!
 */
export function createFarmRelationshipGraph(parcel, { ignoreStorage = false } = {}) {
  const farmers = parcel?.farmers || [];
  const saved = ignoreStorage ? null : loadRelationshipGraph(parcel?.seed);
  const rng = createRng(`${parcel?.seed || 'farm'}:crew-chemistry`);
  const pairs = {};

  for (let i = 0; i < farmers.length; i++) {
    for (let j = i + 1; j < farmers.length; j++) {
      const a = farmers[i];
      const b = farmers[j];
      const key = relPairKey(a.id, b.id);
      const chem = computePairChemistryProfile(parcel, a, b, rng);

      if (saved?.pairs?.[key]) {
        const s = saved.pairs[key];
        const baseAff = Number(s.affinity ?? 12);
        const baseRom = Number(s.romance ?? 0);
        const rel = {
          aId: a.id,
          bId: b.id,
          aName: a.shortName || a.name,
          bName: b.shortName || b.name,
          aToB: s.aToB != null ? Number(s.aToB) : clampScore(baseAff + (chem.paceAtoB - chem.paceBtoA) * 8),
          bToA: s.bToA != null ? Number(s.bToA) : clampScore(baseAff - (chem.paceAtoB - chem.paceBtoA) * 8),
          aRomance: s.aRomance != null ? Number(s.aRomance) : baseRom,
          bRomance: s.bRomance != null ? Number(s.bRomance) : baseRom,
          affinity: baseAff,
          romance: baseRom,
          betrayed: Boolean(s.betrayed),
          chatCount: Number(s.chatCount || 0),
          kissCount: Number(s.kissCount || 0),
          betrayalCount: Number(s.betrayalCount || 0),
          daysShared: Number(s.daysShared || 0),
          lastDayKey: s.lastDayKey || null,
          momentsToday: Number(s.momentsToday || 0),
          paceId: s.paceId || chem.paceId,
          paceLabel: s.paceLabel || chem.paceLabel,
          estTime: s.estTime || chem.estTime,
          paceMult: Number(s.paceMult || chem.paceMult),
          paceAtoB: Number(s.paceAtoB || chem.paceAtoB),
          paceBtoA: Number(s.paceBtoA || chem.paceBtoA),
          ...crewMemories(s),
          stage: 'acquaintances',
        };
        pairs[key] = syncPairMetrics(rel);
      } else {
        // Gentle, organically asymmetric starting chemistry!
        // Some pairs start as cautious acquaintances or mild rivals; some already have a slight 1-sided spark!
        const baseA = chem.clash ? -14 + rng() * 20 : 6 + rng() * 24;
        const baseB = chem.clash ? -12 + rng() * 22 : 4 + rng() * 24;
        const aToB = Math.round(baseA + (chem.paceAtoB - 1.0) * 10);
        const bToA = Math.round(baseB + (chem.paceBtoA - 1.0) * 10);
        const aRomance = aToB >= 24 && rng() < 0.42 ? Math.round(14 + rng() * 18) : 0;
        const bRomance = bToA >= 24 && rng() < 0.34 ? Math.round(10 + rng() * 16) : 0;
        const rel = {
          ...bondHistory(),
          aId: a.id,
          bId: b.id,
          aName: a.shortName || a.name,
          bName: b.shortName || b.name,
          aToB,
          bToA,
          aRomance,
          bRomance,
          affinity: 0,
          romance: 0,
          betrayed: false,
          chatCount: 0,
          kissCount: 0,
          betrayalCount: 0,
          daysShared: 0,
          lastDayKey: null,
          momentsToday: 0,
          paceId: chem.paceId,
          paceLabel: chem.paceLabel,
          estTime: chem.estTime,
          paceMult: chem.paceMult,
          paceAtoB: chem.paceAtoB,
          paceBtoA: chem.paceBtoA,
          stage: 'acquaintances',
        };
        pairs[key] = syncPairMetrics(rel);
      }
    }
  }

  // Restore visitor↔farmer acquaintance edges (created lazily as townsfolk greet the crew).
  if (saved?.pairs) {
    for (const [key, s] of Object.entries(saved.pairs)) {
      if (pairs[key] || !s) continue;
      const isVisitorPair =
        s.kind === 'visitor_farmer' || isVisitorRelId(s.aId) || isVisitorRelId(s.bId);
      if (!isVisitorPair) continue;
      pairs[key] = restoreVisitorFarmerRel(s);
    }
  }

  return {
    seed: parcel?.seed || '',
    pairs,
    log: Array.isArray(saved?.log) ? saved.log.slice(0, 18) : [],
    version: Number(saved?.version || 0),
    persist: !ignoreStorage,

    commitMoment() {
      if (this.log.length > 20) this.log.length = 20;
      const now = Date.now();
      for (const entry of this.log) {
        if (entry.atMs) break;
        entry.atMs = now;
      }
      this.version++;
      if (this.persist) saveRelationshipGraph(this.seed, this);
    },

    getPair(idA, idB) {
      return this.pairs[relPairKey(idA, idB)] || null;
    },

    /** Complete one plan for each distinct crew pair. Replays after a leadership change are harmless. */
    recordOuting({ farmerIds = [], siteId, siteName = siteId, activity = '', planId = null,
      year = null, dayOfYear = null, timeLabel = '' } = {}) {
      const dayKey = year != null && dayOfYear != null ? `${year}:${dayOfYear}` : null;
      const recorded = [];
      if (!siteId || (!planId && !dayKey) || !Array.isArray(farmerIds)) return { recorded: false, pairs: recorded };
      const ids = [...new Set(farmerIds)];
      const key = planId || `${dayKey}:${siteId}`;
      for (let i = 0; i < ids.length; i++) {
        for (const other of ids.slice(i + 1)) {
          const rel = this.getPair(ids[i], other);
          if (!rel || rel.kind === 'visitor_farmer' || rel.outingKeys.includes(key)) continue;
          rel.outingKeys.unshift(key);
          if (rel.outingKeys.length > OUTING_HISTORY) rel.outingKeys.pop();
          const { scaleA, scaleB } = this._computeStepScale(rel, { year, dayOfYear });
          rel.aToB = clampScore(rel.aToB + Math.max(1, 14 * scaleA));
          rel.bToA = clampScore(rel.bToA + Math.max(1, 14 * scaleB));
          syncPairMetrics(rel);

          // The most visited spot wins; a tie keeps the established favorite.
          const visit = rel.siteVisits.find(v => v.siteId === siteId);
          if (visit) visit.count++;
          else rel.siteVisits.push({ siteId, count: 1 });
          rel.siteVisits.sort((a, b) => b.count - a.count);
          if (rel.siteVisits.length > 16) rel.siteVisits.pop();
          rel.favoriteSiteId = rel.siteVisits[0].siteId;
          // A group outing is one feed item, but each pair gets its own memory.
          remember(recorded.length ? null : this, rel, dayKey, {
            icon: '🌿', kind: 'outing', time: timeLabel, planId, siteId, siteName, activity,
            text: `${rel.aName} & ${rel.bName} visited ${siteName || siteId}${activity ? ` — ${activity}` : ''}`,
          }, ids[i]);
          recorded.push(rel);
        }
      }
      if (recorded.length) this.commitMoment();
      return { recorded: recorded.length > 0, pairs: recorded };
    },

    // A pair keeps its usual tea hour across days, reloads, and changes of leader.
    getFriendRoutine(idA, idB) {
      const rel = this.getPair(idA, idB);
      if (!isFoundFamilyBond(rel) || rel.kind === 'visitor_farmer' || rel.uneasy || rel.uneasyUntilDay) return null;
      const key = relPairKey(idA, idB);
      const hours = [9.5, 12, 16.5];
      return { key, hour: hours[hashSeed(`${this.seed}:${key}:tea`) % hours.length], spot: 'bench' };
    },

    /** 0–1, a read-only preference: seeing a passer-by never creates a relationship. */
    getVisitorFamiliarity(visitorCastId, farmerId) {
      const rel = this.getPair(visitorRelId(visitorCastId), farmerId);
      if (!rel || rel.kind !== 'visitor_farmer') return 0;
      const visits = (rel.greetCount || 0) + (rel.sharedMomentCount || 0);
      if (!visits) return 0;
      const warmth = Math.max(0, Math.min(rel.aToB, rel.bToA));
      return Math.min(1, visits * 0.13 + rel.daysShared * 0.08 + warmth / 150);
    },

    ensureVisitorFarmerPair(visitorCastId, visitorName, farmer) {
      if (!farmer?.id || !visitorCastId) return null;
      const vId = visitorRelId(visitorCastId);
      const key = relPairKey(vId, farmer.id);
      if (this.pairs[key]) return this.pairs[key];
      const rel = makeVisitorFarmerRel(vId, visitorName, farmer);
      this.pairs[key] = rel;
      return rel;
    },

    /**
     * Records a reciprocal roadside hello between a townsfolk cast member and a farmer.
     * Soft acquaintance → friend pacing; no romance. At most one recorded greet per farm-day.
     */
    recordVisitorGreeting({
      visitorCastId,
      visitorName = null,
      farmer,
      timeLabel = '',
      dayKey = null,
    } = {}) {
      if (!farmer?.id || !visitorCastId) return { rel: null, recorded: false };
      const rel = this.ensureVisitorFarmerPair(visitorCastId, visitorName, farmer);
      if (!rel) return { rel: null, recorded: false };

      const key = dayKey != null ? String(dayKey) : null;
      if (key && rel.lastGreetDayKey === key && (rel.greetCountToday || 0) >= 1) {
        return { rel, recorded: false };
      }
      if (key && rel.lastDayKey !== key) {
        rel.daysShared = (rel.daysShared || 0) + 1;
        rel.lastDayKey = key;
        rel.momentsToday = 0;
      }
      if (key) {
        if (rel.lastGreetDayKey !== key) rel.greetCountToday = 0;
        rel.lastGreetDayKey = key;
        rel.greetCountToday = (rel.greetCountToday || 0) + 1;
      }

      const nameV = visitorName || rel.aName || 'Visitor';
      const nameF = farmer.shortName || farmer.name || rel.bName || 'Farmer';
      const familiar = rel.greetCount > 0 || rel.sharedMomentCount > 0;
      // Visitor warms a touch faster; farmer is friendly but a little reserved.
      rel.aToB = clampScore(rel.aToB + 10);
      rel.bToA = clampScore(rel.bToA + 8);
      rel.greetCount = (rel.greetCount || 0) + 1;
      rel.chatCount = (rel.chatCount || 0) + 1;
      rel.momentsToday = (rel.momentsToday || 0) + 1;
      syncPairMetrics(rel);

      const badge = getRelationshipBadge(rel.stage);
      const shared = rel.memories.find(m => m.kind === 'co_fish' || m.kind === 'co_dance' || m.kind === 'co_bench');
      const greeting = {
        co_fish: `${nameF} waved to ${nameV}, their fishing buddy`,
        co_dance: `${nameF} recognized ${nameV} from the dance and waved`,
        co_bench: `${nameF} waved to ${nameV}, remembering their break by the river`,
      }[shared?.kind];
      remember(this, rel, key, {
        icon: '👋',
        text:
          greeting || (rel.stage === 'friends' || rel.stage === 'close_friends'
            ? `${nameV} & ${nameF} waved like old friends`
            : familiar
            ? `${nameF} recognized ${nameV} and waved back`
            : `${nameV} waved hello to ${nameF} — they paused to greet back!`),
        time: timeLabel,
        kind: 'visitor_greet',
        stage: rel.stage,
        badgeLabel: badge.label,
      }, farmer.id);
      this.commitMoment();
      return { rel, recorded: true };
    },

    getSummariesForVisitor(visitorCastId) {
      const vId = visitorRelId(visitorCastId);
      if (!vId) return [];
      return this.getSummariesForFarmer(vId);
    },

    /**
     * Picks the natural social interaction type when two farmers meet on the farm!
     * Humor/shy/mood (0–1) shape joke vs flirt vs chat odds.
     */
    pickInteractionKind(
      idA,
      idB,
      roll = null,
      {
        tellerHumor = 0.5,
        listenerHumor = 0.5,
        tellerShy = 0.5,
        listenerShy = 0.5,
        tellerMoodNudge = 0,
        listenerMoodNudge = 0,
        tellerJokeNudge = 0,
        listenerRomanceNudge = 0,
        tellerHappiness = 55,
        listenerHappiness = 55,
        careNeeded = false,
      } = {}
    ) {
      const rel = this.getPair(idA, idB);
      if (!rel) return 'chat';
      roll ??= createRng(`${this.seed}:${idA}:${idB}:meet:${rel.chatCount}:${rel.kissCount}`)();
      const minF = Math.min(rel.aToB, rel.bToA);
      if (rel.uneasy || rel.uneasyUntilDay) {
        // Soft jealousy clears with reassurance or a careful apology.
        if (roll < 0.55) return 'comfort';
        if (roll < 0.78) return 'apologize';
      }
      if (rel.betrayed || rel.stage === 'heartbroken' || minF < 0) {
        // Temperament shapes how conflict cools: funny deflects with a joke; serious wants apology.
        if (minF < 0 && !rel.betrayed && tellerHumor >= 0.58 && roll < 0.34) return 'joke';
        const forgiveChance = minF <= -45 ? 0.25 : 0.46;
        if (roll < forgiveChance) return 'apologize';
        if (!rel.betrayed && (rel.stage === 'rivals' || rel.stage === 'enemies') &&
            tellerShy < 0.62 && roll < forgiveChance + 0.18) return 'soft_spat';
        return 'avoid';
      }
      // Care asymmetry: when a friend/partner is glum, check in with soup-level kindness.
      const closeForCare =
        rel.stage === 'partners' ||
        rel.stage === 'dating' ||
        rel.stage === 'close_friends' ||
        rel.stage === 'friends' ||
        Math.min(rel.aToB, rel.bToA) >= 24;
      if (
        closeForCare &&
        (careNeeded || tellerHappiness <= 34 || listenerHappiness <= 34) &&
        roll < 0.62
      ) {
        return 'comfort';
      }
      if (closeForCare && listenerHappiness <= 42 && tellerHappiness > 42 && roll < 0.78) {
        return 'chore_help';
      }
      // Soft spat: both a bit low / strained acquaintances briefly clash, then cool off later.
      if (
        minF >= -18 &&
        minF < 18 &&
        tellerHappiness <= 48 &&
        listenerHappiness <= 52 &&
        roll < 0.16 + (1 - Math.min(tellerHappiness, listenerHappiness) / 100) * 0.12
      ) {
        return 'soft_spat';
      }
      // Shy + low mood: sometimes just nod and keep walking.
      const skipChance = Math.max(0, tellerShy * 0.18 + listenerShy * 0.1 - tellerMoodNudge * 0.35);
      if (roll < skipChance) return 'avoid';
      const r2 = (roll - skipChance) / Math.max(0.001, 1 - skipChance);

      // A timid crush often finds a practical excuse to approach before flirting.
      if (rel.stage === 'one_sided_crush' && tellerShy >= 0.65 &&
          (idA === rel.aId ? rel.aRomance : rel.bRomance) >= 24) {
        if (r2 < 0.32) return 'chore_help';
        return minF >= 10 && r2 > 0.8 ? 'flirt' : 'chat';
      }

      const romanceReady =
        rel.stage === 'dating' || rel.stage === 'partners' || Math.min(rel.aRomance, rel.bRomance) >= 40;
      if (romanceReady) {
        // Shy lovers still kiss, but less often when either is bashful / glum.
        const kissChance = Math.max(0.35, 0.82 - tellerShy * 0.28 - listenerShy * 0.18 + listenerRomanceNudge);
        if (r2 < kissChance) return 'kiss';
        return r2 < kissChance + 0.22 ? 'comfort' : 'chat';
      }
      // Friends help with chores or share a snack — everyday human texture.
      if (closeForCare && r2 < 0.14) return 'chore_help';
      if (closeForCare && Math.max(tellerHappiness, listenerHappiness) >= 58 && r2 < 0.24) {
        return 'snack_share';
      }
      // Warmth alone isn't a crush. Old friends usually swap news or a joke;
      // only some pairs have an occasional spark of their own.
      if (isFoundFamilyBond(rel) && Math.max(rel.aRomance, rel.bRomance) < 18) {
        if (r2 < 0.24) return 'snack_share';
        if (r2 < 0.3 + tellerHumor * 0.26 + tellerJokeNudge) return 'joke';
        const spark = hashSeed(`${this.seed}:${relPairKey(idA, idB)}:spark`) % 3 === 0;
        return spark && r2 > 0.91 ? 'flirt' : 'chat';
      }
      if (Math.max(rel.aToB, rel.bToA) >= 28) {
        const flirtOpen = Math.max(0.2, 0.72 - tellerShy * 0.4 - listenerShy * 0.22 + listenerRomanceNudge);
        const jokeWhileWarm = Math.max(0.06, 0.1 + tellerHumor * 0.24 + tellerJokeNudge - tellerShy * 0.08);
        if (r2 < jokeWhileWarm) return 'joke';
        return r2 < jokeWhileWarm + flirtOpen ? 'flirt' : 'chat';
      }
      // A first introduction is usually a quiet chat; jokesters can break the ice early.
      if (!rel.chatCount && rel.stage === 'acquaintances' && tellerHumor < 0.65) return 'chat';
      const jokeChance = Math.max(
        0.05,
        0.12 + tellerHumor * 0.36 + listenerHumor * 0.06 + tellerJokeNudge - tellerShy * 0.1
      );
      return r2 < jokeChance ? 'joke' : 'chat';
    },

    /**
     * Shared leisure between a townsfolk cast member and a farmer (co-fish / co-dance / co-bench).
     * Soft friend pacing; once per kind per farm-day.
     */
    recordVisitorSharedMoment({
      visitorCastId,
      visitorName = null,
      farmer,
      kind = 'co_chat',
      timeLabel = '',
      dayKey = null,
    } = {}) {
      if (!farmer?.id || !visitorCastId) return { rel: null, recorded: false };
      const rel = this.ensureVisitorFarmerPair(visitorCastId, visitorName, farmer);
      if (!rel) return { rel: null, recorded: false };
      const key = dayKey != null ? String(dayKey) : null;
      const stampField =
        kind === 'co_fish' ? 'lastCoFishDay' : kind === 'co_dance' ? 'lastCoDanceDay' : kind === 'co_bench' ? 'lastCoBenchDay' : 'lastCoChatDay';
      if (key && rel[stampField] === key) return { rel, recorded: false };
      if (key) rel[stampField] = key;
      if (key && rel.lastDayKey !== key) {
        rel.daysShared = (rel.daysShared || 0) + 1;
        rel.lastDayKey = key;
        rel.momentsToday = 0;
      }
      const nameV = visitorName || rel.aName || 'Visitor';
      const nameF = farmer.shortName || farmer.name || rel.bName || 'Farmer';
      const boost = kind === 'co_dance' ? 12 : kind === 'co_fish' ? 11 : kind === 'co_bench' ? 10 : 8;
      rel.aToB = clampScore(rel.aToB + boost);
      rel.bToA = clampScore(rel.bToA + boost - 1);
      rel.sharedMomentCount = (rel.sharedMomentCount || 0) + 1;
      rel.chatCount = (rel.chatCount || 0) + 1;
      rel.momentsToday = (rel.momentsToday || 0) + 1;
      syncPairMetrics(rel);
      const label =
        kind === 'co_fish'
          ? `${nameV} & ${nameF} fished the same bank together`
          : kind === 'co_dance'
          ? `${nameV} danced alongside ${nameF}`
          : kind === 'co_bench'
          ? `${nameV} shared the riverside bench with ${nameF}`
          : `${nameV} spent a quiet moment with ${nameF}`;
      const icon = kind === 'co_fish' ? '🎣' : kind === 'co_dance' ? '🎶' : kind === 'co_bench' ? '🪑' : '👋';
      remember(this, rel, key, { icon, text: label, time: timeLabel, kind: 'visitor_leisure', activity: kind }, farmer.id, kind);
      this.commitMoment();
      return { rel, recorded: true };
    },

    /**
     * Finds the best available romantic partner/crush among `candidateIds` for a cozy cedar bench date!
     */
    findBenchDatePartner(farmerId, candidateIds = []) {
      let bestId = null;
      let bestScore = -1;
      for (const cid of candidateIds) {
        if (!cid || cid === farmerId) continue;
        const rel = this.getPair(farmerId, cid);
        if (!rel || rel.betrayed || Math.min(rel.aToB, rel.bToA) < 10) continue;
        if (
          rel.stage === 'partners' ||
          rel.stage === 'dating' ||
          rel.stage === 'flirting' ||
          rel.stage === 'one_sided_crush' ||
          Math.max(rel.aRomance, rel.bRomance) >= 18
        ) {
          const score = (rel.romance || 0) * 1.5 + (rel.affinity || 0);
          if (score > bestScore) {
            bestScore = score;
            bestId = cid;
          }
        }
      }
      return bestId;
    },

    /**
     * Computes live calendar-paced scaling (slow multi-season / year-long progression)
     * when `year` and `dayOfYear` are provided, vs crisp deterministic step when omitted (tests/previews).
     */
    _computeStepScale(rel, { year = null, dayOfYear = null, holidayBoost = false } = {}) {
      if (year == null || dayOfYear == null) {
        return { livePaced: false, scaleA: 1.0, scaleB: 1.0 };
      }
      const dayKey = `${year}:${dayOfYear}`;
      let anniversary = false;
      if (rel.lastDayKey !== dayKey) {
        rel.lastDayKey = dayKey;
        rel.momentsToday = 0;
        rel.daysShared = (rel.daysShared || 0) + 1;
        // Soft jealousy expires with a new calendar day unless refreshed.
        if (rel.uneasyUntilDay && rel.uneasyUntilDay !== dayKey) {
          rel.uneasy = false;
          rel.uneasyUntilDay = null;
        }
        // Anniversary glow every ~30 shared days once the bond is warm.
        if (
          rel.daysShared >= 30 &&
          rel.daysShared % 30 === 0 &&
          rel.lastAnniversaryDay !== dayKey &&
          (rel.stage === 'dating' ||
            rel.stage === 'partners' ||
            rel.stage === 'close_friends' ||
            (rel.keepsakes || []).length > 0)
        ) {
          anniversary = true;
          rel.lastAnniversaryDay = dayKey;
          rel.aToB = clampScore(rel.aToB + 5);
          rel.bToA = clampScore(rel.bToA + 5);
          if (isRomanticRelationship(rel) || Math.min(rel.aRomance, rel.bRomance) >= 20) {
            rel.aRomance = clampScore(rel.aRomance + 6, 0, 100);
            rel.bRomance = clampScore(rel.bRomance + 6, 0, 100);
          }
          remember(this, rel, dayKey, {
            icon: '🕯️',
            text: `${rel.aName} & ${rel.bName} marked an anniversary on the farm`,
            time: '',
            kind: 'anniversary',
          });
        }
        maybeUnlockPrivateLanguage(rel);
      }
      rel.momentsToday = (rel.momentsToday || 0) + 1;
      // Realistic slow-burn daily cadence:
      // 1st meaningful moment of the day: ~0.22× base (scaled by pair pace & individual pace -> ~120–360 days to reach Lovers!)
      // 2nd moment same day: diminishing return (~0.08×); 3rd+: subtle maintenance (~0.03×)
      const dailyMult = rel.momentsToday === 1 ? 0.24 : rel.momentsToday === 2 ? 0.08 : 0.03;
      const festMult = holidayBoost ? 1.65 : 1.0;
      const anniMult = anniversary ? 1.35 : 1.0;
      const scaleA = dailyMult * festMult * anniMult * (rel.paceMult || 0.9) * (rel.paceAtoB || 1.0);
      const scaleB = dailyMult * festMult * anniMult * (rel.paceMult || 0.9) * (rel.paceBtoA || 1.0);
      return { livePaced: true, scaleA, scaleB, anniversary };
    },

    /**
     * Records a cozy couple bench date beside the creek!
     */
    recordBenchDate({ farmerA, farmerB, timeLabel = '', year = null, dayOfYear = null, holidayBoost = false }) {
      const rel = this.getPair(farmerA.id, farmerB.id);
      if (!rel) return null;
      const nameA = farmerA.shortName || farmerA.name || 'Farmer';
      const nameB = farmerB.shortName || farmerB.name || 'Farmer';
      const { livePaced, scaleA, scaleB } = this._computeStepScale(rel, { year, dayOfYear, holidayBoost });
      const dateMult = livePaced ? 1.85 : 1.0; // Bench dates are special milestones!

      rel.aToB = clampScore(rel.aToB + 10 * scaleA * dateMult);
      rel.bToA = clampScore(rel.bToA + 10 * scaleB * dateMult);
      rel.aRomance = clampScore(rel.aRomance + 12 * scaleA * dateMult, 0, 100);
      rel.bRomance = clampScore(rel.bRomance + 12 * scaleB * dateMult, 0, 100);
      rel.chatCount += 1;
      if (rel.betrayed && Math.min(rel.aToB, rel.bToA) >= 15) rel.betrayed = false;
      syncPairMetrics(rel);

      remember(this, rel, livePaced ? rel.lastDayKey : null, {
        icon: '🪑💕',
        text: `${nameA} & ${nameB} shared a cozy bench date by the creek`,
        time: timeLabel,
        kind: 'bench_date',
      }, farmerA.id);
      this.commitMoment();
      return rel;
    },

    /**
     * Returns high-level counts across all crew pairs for the Farm Gossip header!
     */
    getRelationshipSummary() {
      let couples = 0;
      let crushes = 0;
      let friends = 0;
      let rivals = 0;
      let heartbroken = 0;
      let visitorBonds = 0;
      for (const rel of Object.values(this.pairs)) {
        if (rel.kind === 'visitor_farmer' || isVisitorRelId(rel.aId) || isVisitorRelId(rel.bId)) {
          if (rel.greetCount > 0 || rel.sharedMomentCount > 0 || rel.stage === 'friends' || rel.stage === 'close_friends') {
            visitorBonds++;
          }
          if (rel.stage === 'friends' || rel.stage === 'close_friends') friends++;
          continue;
        }
        if (rel.stage === 'partners' || rel.stage === 'dating') couples++;
        else if (rel.stage === 'flirting' || rel.stage === 'one_sided_crush') crushes++;
        else if (rel.stage === 'friends' || rel.stage === 'close_friends') friends++;
        else if (rel.stage === 'heartbroken') heartbroken++;
        else if (rel.stage === 'enemies' || rel.stage === 'rivals' || rel.stage === 'strained') rivals++;
      }
      return {
        couples,
        crushes,
        friends,
        rivals,
        heartbroken,
        visitorBonds,
        totalPairs: Object.keys(this.pairs).length,
      };
    },

    /**
     * Finds any 3rd farmer who is romantically involved with either `idA` or `idB`
     * (used to detect witnessed-kiss heartbreak drama!).
     */
    findRomanticPartnerOf(targetId, excludeId) {
      const partners = [];
      for (const rel of Object.values(this.pairs)) {
        if (!isRomanticRelationship(rel)) continue;
        if (rel.aId === targetId && rel.bId !== excludeId) partners.push({ partnerId: rel.bId, rel });
        else if (rel.bId === targetId && rel.aId !== excludeId) partners.push({ partnerId: rel.aId, rel });
      }
      return partners;
    },

    /**
     * Records a completed social interaction (`chat`, `joke`, `flirt`, `apologize`, or `kiss`) between farmers A & B.
     * Updates BOTH directional feelings asymmetrically (`aToB` vs `bToA`), respects multi-season calendar pacing
     * when `year` + `dayOfYear` are provided, and handles witnessed-kiss heartbreak drama!
     * For jokes, farmerA is the teller; `tellerHumor` / `listenerHumor` (0–1) decide if it lands.
     */
    recordSocialMoment({
      farmerA,
      farmerB,
      kind = 'chat',
      witnessFarmers = [],
      timeLabel = '',
      year = null,
      dayOfYear = null,
      holidayBoost = false,
      tellerHumor = 0.5,
      listenerHumor = 0.5,
      tellerShy = 0.5,
      listenerShy = 0.5,
      tellerJokeNudge = 0,
      listenerJokeNudge = 0,
      tellerRomanceNudge = 0,
      listenerRomanceNudge = 0,
      jokeRoll = null,
    }) {
      const rel = this.getPair(farmerA.id, farmerB.id);
      if (!rel) return { rel: null, betrayals: [] };
      const dayKey = year != null && dayOfYear != null ? `${year}:${dayOfYear}` : null;
      if (dayKey && ((kind === 'friend_break' && rel.lastFriendBreakDay === dayKey) ||
          (kind === 'passing_chat' && rel.lastPassingChatDay === dayKey))) {
        return { rel, betrayals: [], jealousies: [], jokeLanded: null };
      }

      const nameA = farmerA.shortName || farmerA.name || 'Farmer';
      const nameB = farmerB.shortName || farmerB.name || 'Farmer';
      const prevStage = rel.stage;
      let jokeLanded = null;
      const { livePaced, scaleA, scaleB } = this._computeStepScale(rel, { year, dayOfYear, holidayBoost });
      const tell = (event) => remember(this, rel, dayKey, event, farmerA.id);

      // Subtle directional asymmetry: even in non-live instant mode, each person's natural pace
      // lets one farmer warm up slightly faster than the other!
      const asymA = livePaced ? scaleA : 0.85 + (rel.paceAtoB || 1) * 0.18;
      const asymB = livePaced ? scaleB : 0.85 + (rel.paceBtoA || 1) * 0.18;
      // Shy farmers fall slower; outgoing ones warm up romantically faster.
      const leadIsA = farmerA.id === rel.aId;
      const leadRomance = Math.max(0.28, 1 - tellerShy * 0.62 + tellerRomanceNudge);
      const replyRomance = Math.max(0.28, 1 - listenerShy * 0.62 + listenerRomanceNudge);
      const romanceA = leadIsA ? leadRomance : replyRomance;
      const romanceB = leadIsA ? replyRomance : leadRomance;
      const warm = (lead, reply) => {
        rel.aToB = clampScore(rel.aToB + (leadIsA ? lead : reply) * asymA);
        rel.bToA = clampScore(rel.bToA + (leadIsA ? reply : lead) * asymB);
      };

      if (kind === 'friend_break') {
        rel.aToB = clampScore(rel.aToB + 9 * asymA);
        rel.bToA = clampScore(rel.bToA + 9 * asymB);
        rel.chatCount += 1;
        rel.friendBreakCount = (rel.friendBreakCount || 0) + 1;
        rel.lastFriendBreakDay = rel.lastDayKey;
        tell({
          icon: '🪑',
          text: rel.friendBreakCount > 1
            ? `${nameA} & ${nameB} met at their usual bench by the creek`
            : `${nameA} & ${nameB} took a quiet break by the creek`,
          time: timeLabel,
          kind: 'friend_break',
        });
      } else if (kind === 'passing_chat') {
        warm(4, 4);
        rel.chatCount += 1;
        rel.lastPassingChatDay = dayKey;
        tell({
          icon: '💬', kind, time: timeLabel,
          text: `${nameA} & ${nameB} traded a few words as they passed`,
        });
      } else if (kind === 'chat') {
        warm(10 * (1 + tellerRomanceNudge * 0.15), 10 * (1 + listenerRomanceNudge * 0.15));
        rel.chatCount += 1;
        if (rel.betrayed && Math.min(rel.aToB, rel.bToA) >= 10) rel.betrayed = false;
        if (rel.uneasy) {
          rel.uneasy = false;
          rel.uneasyUntilDay = null;
        }
        maybeUnlockPrivateLanguage(rel);
        const gap = Math.abs(rel.aToB - rel.bToA);
        const warmer = rel.aToB > rel.bToA ? rel.aName : rel.bName;
        const habit = rel.privateLanguage;
        const outing = rel.memories.find(m => m.kind === 'outing' && m.siteId === rel.favoriteSiteId);
        tell({
          icon: habit?.icon || '💬',
          text: outing?.siteName && rel.memories[0]?.kind === 'outing'
            ? `${nameA} & ${nameB} reminisced about ${outing.siteName}`
            : habit
            ? `${nameA} & ${nameB} chatted — ${habit.phrase}`
            : gap >= 14
            ? `${nameA} & ${nameB} chatted (${warmer} seemed extra warm!)`
            : `${nameA} & ${nameB} had a warm chat`,
          time: timeLabel,
          kind: 'chat',
        });
      } else if (kind === 'soft_spat') {
        warm(-7, -6);
        rel.chatCount += 1;
        rel.uneasy = true;
        rel.uneasyUntilDay = year != null && dayOfYear != null ? `${year}:${dayOfYear}` : rel.uneasyUntilDay;
        tell({
          icon: '😤',
          text: prevStage === 'rivals' || prevStage === 'enemies'
            ? `${nameA} & ${nameB} argued over whose rows were straighter`
            : `${nameA} & ${nameB} had a soft spat — then walked it off`,
          time: timeLabel,
          kind: 'soft_spat',
        });
      } else if (kind === 'chore_help') {
        warm(11, 12);
        rel.chatCount += 1;
        rel.choreCoverCount = (rel.choreCoverCount || 0) + 1;
        if (rel.uneasy) {
          rel.uneasy = false;
          rel.uneasyUntilDay = null;
        }
        tell({
          icon: '🌾',
          text: `${nameA} helped ${nameB} with a chore`,
          time: timeLabel,
          kind: 'chore_help',
        });
      } else if (kind === 'snack_share') {
        warm(9, 11);
        rel.chatCount += 1;
        rel.careCount = (rel.careCount || 0) + 1;
        if (rel.uneasy) {
          rel.uneasy = false;
          rel.uneasyUntilDay = null;
        }
        tell({
          icon: '🥧',
          text: `${nameA} shared a snack with ${nameB}`,
          time: timeLabel,
          kind: 'snack_share',
        });
      } else if (kind === 'comfort') {
        // Care asymmetry: comforter warms; the low-mood farmer softens faster.
        const careMult = livePaced ? 1.55 : 1.15;
        warm(12 * careMult, 14 * careMult);
        if (isRomanticRelationship(rel) || Math.min(rel.aRomance, rel.bRomance) >= 18) {
          rel.aRomance = clampScore(rel.aRomance + (leadIsA ? 4 : 5) * asymA * romanceA, 0, 100);
          rel.bRomance = clampScore(rel.bRomance + (leadIsA ? 5 : 4) * asymB * romanceB, 0, 100);
        }
        // Serious caretakers soften a touch after looking after someone.
        if (tellerHumor < 0.4) {
          const giver = leadIsA ? 'aToB' : 'bToA';
          rel[giver] = clampScore(rel[giver] + 2);
        }
        rel.chatCount += 1;
        rel.careCount = (rel.careCount || 0) + 1;
        if (rel.betrayed && Math.min(rel.aToB, rel.bToA) >= 10) rel.betrayed = false;
        if (rel.uneasy) {
          rel.uneasy = false;
          rel.uneasyUntilDay = null;
        }
        tell({
          icon: '🍲',
          text: `${nameA} checked in on ${nameB} with quiet care`,
          time: timeLabel,
          kind: 'comfort',
        });
      } else if (kind === 'joke') {
        // Funny tellers land more; serious listeners groan — unless both are dry/unfunny (shared deadpan).
        const affinityEase = Math.max(-0.12, Math.min(0.14, ((rel.aToB + rel.bToA) * 0.5) / 200));
        const guardedPair = rel.paceId === 'guarded' || Math.min(rel.aToB, rel.bToA) < 4;
        const dryDuo = tellerHumor < 0.38 && listenerHumor < 0.38;
        const seriousListener = listenerHumor < 0.42 && !dryDuo;
        const landChance = Math.max(
          0.08,
          Math.min(
            0.94,
            0.18 +
              tellerHumor * 0.36 +
              listenerHumor * 0.22 +
              tellerJokeNudge * 0.5 +
              listenerJokeNudge * 0.55 +
              affinityEase +
              (dryDuo ? 0.24 : 0) -
              (seriousListener ? 0.22 : 0) -
              (guardedPair ? 0.1 : 0)
          )
        );
        jokeRoll ??= createRng(`${this.seed}:${farmerA.id}:${farmerB.id}:joke:${rel.jokeCount || 0}`)();
        jokeLanded = jokeRoll < landChance;
        rel.chatCount += 1;
        rel.jokeCount = (rel.jokeCount || 0) + 1;
        if (jokeLanded) {
          rel.jokeHits = (rel.jokeHits || 0) + 1;
          const bondMult = dryDuo ? 1.25 : 1;
          warm(8 * bondMult, 14 * bondMult);
          if (rel.betrayed && Math.min(rel.aToB, rel.bToA) >= 10) rel.betrayed = false;
          tell({
            icon: dryDuo ? '😐😂' : '😂',
            text: dryDuo
              ? `${nameA} & ${nameB} shared a dry joke — both cracked a rare smile`
              : `${nameA} told ${nameB} a joke — ${nameB} cracked up!`,
            time: timeLabel,
            kind: 'joke',
          });
        } else {
          rel.jokeFlops = (rel.jokeFlops || 0) + 1;
          const style = conflictStyleFromTemperament(tellerShy, tellerHumor);
          let hitA = 5;
          let hitB = 11;
          let flopIcon = '😬';
          let flopText = seriousListener
            ? `${nameB} was too serious for ${nameA}'s joke`
            : `${nameA}'s joke fell flat with ${nameB}`;
          if (style === 'withdraw') {
            hitA = 3;
            hitB = 7;
            flopIcon = '🌫️';
            flopText = `${nameA} went quiet after the joke missed with ${nameB}`;
          } else if (style === 'blurt') {
            hitA = 6;
            hitB = 14;
            flopIcon = '💢';
            flopText = `${nameA} blurted something sharp when ${nameB} didn't laugh`;
          } else if (style === 'lecture') {
            hitA = 4;
            hitB = 12;
            flopIcon = '📒';
            flopText = `${nameB} wanted a clearer apology after ${nameA}'s joke`;
          } else if (style === 'deflect') {
            hitA = 2;
            hitB = 5;
            flopIcon = '😅';
            flopText = `${nameA} tried to laugh off the flop with ${nameB}`;
          }
          warm(-hitA, -hitB);
          rel.lastConflictStyle = style;
          tell({
            icon: flopIcon,
            text: flopText,
            time: timeLabel,
            kind: 'joke_flop',
          });
        }
      } else if (kind === 'flirt') {
        rel.aToB = clampScore(rel.aToB + 8 * asymA);
        rel.bToA = clampScore(rel.bToA + 8 * asymB);
        rel.aRomance = clampScore(rel.aRomance + 18 * asymA * romanceA, 0, 100);
        rel.bRomance = clampScore(rel.bRomance + 18 * asymB * romanceB, 0, 100);
        rel.chatCount += 1;
        const romGap = Math.abs(rel.aRomance - rel.bRomance);
        const smitten = rel.aRomance > rel.bRomance ? rel.aName : rel.bName;
        tell({
          icon: romGap >= 14 ? '💘' : '✨',
          text:
            tellerShy >= 0.65 && prevStage === 'one_sided_crush'
              ? `${nameA} worked up the courage to compliment ${nameB}, then looked away`
            : romGap >= 14
              ? `${smitten} blushed hard talking to ${smitten === rel.aName ? rel.bName : rel.aName}`
              : `${nameA} & ${nameB} shared a sweet blush`,
          time: timeLabel,
          kind: 'flirt',
        });
      } else if (kind === 'apologize') {
        const wasBetrayed = Boolean(rel.betrayed);
        const healMult = livePaced ? 2.2 : 1.0; // Heartfelt apologies make real headway
        rel.aToB = clampScore(rel.aToB + 20 * (livePaced ? scaleA * healMult : 1.0));
        rel.bToA = clampScore(rel.bToA + 20 * (livePaced ? scaleB * healMult : 1.0));
        if (rel.betrayalCount > 0) {
          rel.aRomance = clampScore(rel.aRomance + 6 * (livePaced ? scaleA * healMult : 1.0), 0, 100);
          rel.bRomance = clampScore(rel.bRomance + 6 * (livePaced ? scaleB * healMult : 1.0), 0, 100);
        }
        rel.chatCount += 1;
        if (rel.uneasy) {
          rel.uneasy = false;
          rel.uneasyUntilDay = null;
        }
        const reconciled = wasBetrayed && Math.min(rel.aToB, rel.bToA) >= 15;
        if (reconciled) {
          rel.betrayed = false;
          tell({
            icon: '🌈',
            text: `${nameA} & ${nameB} forgave each other & reconciled!`,
            time: timeLabel,
            kind: 'reconcile',
          });
        } else {
          tell({
            icon: '🕊️',
            text: `${nameA} apologized to ${nameB} — mending trust`,
            time: timeLabel,
            kind: 'apologize',
          });
        }
      } else if (kind === 'kiss') {
        const kissMult = livePaced ? 1.75 : 1.0;
        rel.aToB = clampScore(rel.aToB + 12 * asymA * kissMult);
        rel.bToA = clampScore(rel.bToA + 12 * asymB * kissMult);
        rel.aRomance = clampScore(rel.aRomance + 18 * asymA * kissMult * romanceA, 0, 100);
        rel.bRomance = clampScore(rel.bRomance + 18 * asymB * kissMult * romanceB, 0, 100);
        rel.kissCount += 1;
        tell({
          icon: '💕',
          text: `${nameA} & ${nameB} shared a kiss!`,
          time: timeLabel,
          kind: 'kiss',
        });
      }

      syncPairMetrics(rel);

      // Milestone toast in gossip feed when a pair crosses into Dating or Lovers!
      if (prevStage !== rel.stage && (rel.stage === 'dating' || rel.stage === 'partners')) {
        tell({
          icon: rel.stage === 'partners' ? '💞' : '💕',
          text:
            rel.stage === 'partners'
              ? `${nameA} & ${nameB} fell deeply in love (Lovers!)`
              : `${nameA} & ${nameB}'s feelings became mutual — now Dating!`,
          time: timeLabel,
          kind: rel.stage,
        });
      }

      // Soft jealousy: witnessing a flirt (not a kiss) makes a partner uneasy — trust can still mend.
      const jealousies = [];
      if (kind === 'flirt' && witnessFarmers.length > 0) {
        for (const w of witnessFarmers) {
          if (!w || w.id === farmerA.id || w.id === farmerB.id) continue;
          for (const [flirter, other] of [
            [farmerA, farmerB],
            [farmerB, farmerA],
          ]) {
            const wRel = this.getPair(w.id, flirter.id);
            if (!wRel || !isRomanticRelationship(wRel)) continue;
            const wName = w.shortName || w.name || 'Farmer';
            const cName = flirter.shortName || flirter.name || 'Farmer';
            const oName = other.shortName || other.name || 'Farmer';
            const trusty = (wRel.daysShared || 0) >= 40 || wRel.paceId === 'steady';
            const dip = trusty ? 8 : 14;
            const romDip = trusty ? 4 : 8;
            if (wRel.aId === w.id) {
              wRel.aToB = clampScore(wRel.aToB - dip);
              wRel.aRomance = clampScore(wRel.aRomance - romDip, 0, 100);
            } else {
              wRel.bToA = clampScore(wRel.bToA - dip);
              wRel.bRomance = clampScore(wRel.bRomance - romDip, 0, 100);
            }
            wRel.uneasy = true;
            wRel.uneasyUntilDay = dayKey || 'soft';
            wRel.jealousyCount = (wRel.jealousyCount || 0) + 1;
            syncPairMetrics(wRel);
            jealousies.push({
              witnessId: w.id,
              witnessName: wName,
              flirterId: flirter.id,
              flirterName: cName,
              otherId: other.id,
              otherName: oName,
            });
            remember(this, wRel, dayKey, {
              icon: '😟',
              text: `${wName} looked a little uneasy seeing ${cName} flirt with ${oName}`,
              time: timeLabel,
              kind: 'jealous',
            }, w.id);
          }
        }
      }

      // Witnessed-kiss heartbreak drama! (Strongly asymmetric: witness's feeling toward cheater crashes hardest!)
      const betrayals = [];
      if (kind === 'kiss' && witnessFarmers.length > 0) {
        for (const w of witnessFarmers) {
          if (!w || w.id === farmerA.id || w.id === farmerB.id) continue;
          const wName = w.shortName || w.name || 'Farmer';
          for (const [cheater, other] of [
            [farmerA, farmerB],
            [farmerB, farmerA],
          ]) {
            const wRel = this.getPair(w.id, cheater.id);
            if (!wRel || !isRomanticRelationship(wRel)) continue;

            const cName = cheater.shortName || cheater.name || 'Farmer';
            const oName = other.shortName || other.name || 'Farmer';
            const prevAff = wRel.affinity;
            const prevRom = wRel.romance;

            // Major relationship damage — witness's feelings plunge sharply, cheater also drops from guilt/rift!
            const witnessIsA = wRel.aId === w.id;
            if (witnessIsA) {
              wRel.aToB = clampScore(Math.min(-24, wRel.aToB - 72));
              wRel.bToA = clampScore(Math.min(-6, wRel.bToA - 48));
              wRel.aRomance = clampScore(wRel.aRomance - 75, 0, 100);
              wRel.bRomance = clampScore(wRel.bRomance - 60, 0, 100);
            } else {
              wRel.bToA = clampScore(Math.min(-24, wRel.bToA - 72));
              wRel.aToB = clampScore(Math.min(-6, wRel.aToB - 48));
              wRel.bRomance = clampScore(wRel.bRomance - 75, 0, 100);
              wRel.aRomance = clampScore(wRel.aRomance - 60, 0, 100);
            }
            wRel.betrayed = true;
            wRel.betrayalCount += 1;
            syncPairMetrics(wRel);

            // Chills witness's feelings toward the other person (asymmetric grudge!)
            const oRel = this.getPair(w.id, other.id);
            if (oRel) {
              if (oRel.aId === w.id) {
                oRel.aToB = clampScore(oRel.aToB - 30);
                oRel.bToA = clampScore(oRel.bToA - 10);
                oRel.aRomance = clampScore(oRel.aRomance - 25, 0, 100);
              } else {
                oRel.bToA = clampScore(oRel.bToA - 30);
                oRel.aToB = clampScore(oRel.aToB - 10);
                oRel.bRomance = clampScore(oRel.bRomance - 25, 0, 100);
              }
              syncPairMetrics(oRel);
            }

            const entry = {
              witnessId: w.id,
              witnessName: wName,
              cheaterId: cheater.id,
              cheaterName: cName,
              otherId: other.id,
              otherName: oName,
              affinityDelta: wRel.affinity - prevAff,
              romanceDelta: wRel.romance - prevRom,
              newStage: wRel.stage,
            };
            betrayals.push(entry);
            remember(this, wRel, dayKey, {
              icon: '💔',
              text: `${wName} saw ${cName} kissing ${oName}! (${wRel.stage})`,
              time: timeLabel,
              kind: 'heartbreak',
            }, w.id);
          }
        }
      }

      this.commitMoment();
      return { rel, betrayals, jealousies, jokeLanded };
    },

    /**
     * Records a special Lovers milestone (Wildflower Bouquet Gift or Meadow Picnic)
     * or a Birthday Cheer on the relationship pair so it persists across sessions & screens!
     */
    recordMilestone(idA, idB, kind, { timeLabel = '', giverName = '', dayKey = '', season = '' } = {}) {
      const rel = this.getPair(idA, idB);
      if (!rel) return null;
      const tell = (event) => remember(this, rel, dayKey, event, idA, kind);
      const lead = idA === rel.aId ? rel.aName : rel.bName;
      const partner = idA === rel.aId ? rel.bName : rel.aName;
      if (kind === 'bouquet') {
        rel.bouquetCount = (rel.bouquetCount || 0) + 1;
        rel.aToB = clampScore(rel.aToB + 5);
        rel.bToA = clampScore(rel.bToA + 6);
        rel.aRomance = clampScore(rel.aRomance + 6, 0, 100);
        rel.bRomance = clampScore(rel.bRomance + 7, 0, 100);
        const who = giverName || lead;
        const other = who === rel.aName ? rel.bName : rel.aName;
        tell({
          icon: '💐',
          text: `${who} gifted ${other} a wildflower bouquet!`,
          time: timeLabel,
          kind: 'lovers_milestone',
        });
        pushKeepsake(rel, 'bouquet', dayKey);
        if (season === 'spring') {
          rel.seasonRituals = { ...(rel.seasonRituals || {}), spring: ((rel.seasonRituals || {}).spring || 0) + 1 };
          pushKeepsake(rel, 'spring_walk', dayKey);
        }
      } else if (kind === 'picnic') {
        rel.picnicCount = (rel.picnicCount || 0) + 1;
        rel.aToB = clampScore(rel.aToB + 6);
        rel.bToA = clampScore(rel.bToA + 6);
        rel.aRomance = clampScore(rel.aRomance + 8, 0, 100);
        rel.bRomance = clampScore(rel.bRomance + 8, 0, 100);
        tell({
          icon: '🧺',
          text: `${rel.aName} & ${rel.bName} shared a Lovers meadow picnic!`,
          time: timeLabel,
          kind: 'lovers_milestone',
        });
        pushKeepsake(rel, 'picnic', dayKey);
        if (season === 'summer') {
          rel.seasonRituals = { ...(rel.seasonRituals || {}), summer: ((rel.seasonRituals || {}).summer || 0) + 1 };
          pushKeepsake(rel, 'summer_soak', dayKey);
        }
      } else if (kind === 'stargaze') {
        rel.stargazeCount = (rel.stargazeCount || 0) + 1;
        rel.aToB = clampScore(rel.aToB + 7);
        rel.bToA = clampScore(rel.bToA + 7);
        rel.aRomance = clampScore(rel.aRomance + 9, 0, 100);
        rel.bRomance = clampScore(rel.bRomance + 9, 0, 100);
        tell({
          icon: '✨',
          text: `${rel.aName} & ${rel.bName} stargazed together on a blanket!`,
          time: timeLabel,
          kind: 'lovers_milestone',
        });
        pushKeepsake(rel, 'stargaze', dayKey);
        if (season === 'winter') {
          rel.seasonRituals = { ...(rel.seasonRituals || {}), winter: ((rel.seasonRituals || {}).winter || 0) + 1 };
          pushKeepsake(rel, 'winter_stars', dayKey);
        }
      } else if (kind === 'autumn_fire' || kind === 'campfire_romance') {
        rel.seasonRituals = { ...(rel.seasonRituals || {}), autumn: ((rel.seasonRituals || {}).autumn || 0) + 1 };
        rel.aToB = clampScore(rel.aToB + 5);
        rel.bToA = clampScore(rel.bToA + 5);
        rel.aRomance = clampScore(rel.aRomance + 6, 0, 100);
        rel.bRomance = clampScore(rel.bRomance + 6, 0, 100);
        tell({
          icon: '🔥',
          text: `${rel.aName} & ${rel.bName} shared cocoa by the harvest fire`,
          time: timeLabel,
          kind: 'lovers_milestone',
        });
        pushKeepsake(rel, 'autumn_fire', dayKey);
      } else if (kind === 'chore_cover' || kind === 'barn_repair') {
        rel.choreCoverCount = (rel.choreCoverCount || 0) + 1;
        rel.aToB = clampScore(rel.aToB + 7);
        rel.bToA = clampScore(rel.bToA + 7);
        // Found-family: affinity only — no romance bump.
        tell({
          icon: kind === 'barn_repair' ? '🔧' : '🌾',
          text:
            kind === 'barn_repair'
              ? `${rel.aName} & ${rel.bName} fixed up the barn together`
              : `${lead} covered chores so ${partner} could rest`,
          time: timeLabel,
          kind: 'found_family',
        });
        pushKeepsake(rel, kind === 'barn_repair' ? 'barn_repair' : 'chore_cover', dayKey);
      } else if (kind === 'porch_nightcap') {
        rel.aToB = clampScore(rel.aToB + 6);
        rel.bToA = clampScore(rel.bToA + 6);
        // Found-family night ritual — affinity only.
        tell({
          icon: '🍵',
          text: `${rel.aName} & ${rel.bName} shared a porch nightcap`,
          time: timeLabel,
          kind: 'found_family',
        });
        pushKeepsake(rel, 'porch_nightcap', dayKey);
      } else if (kind === 'greenhouse_smoke') {
        rel.aToB = clampScore(rel.aToB + 5);
        rel.bToA = clampScore(rel.bToA + 5);
        tell({
          icon: '🌿',
          text: `${rel.aName} & ${rel.bName} lingered by the greenhouse after dark`,
          time: timeLabel,
          kind: 'found_family',
        });
        pushKeepsake(rel, 'greenhouse_smoke', dayKey);
      } else if (kind === 'birthday_cheer') {
        rel.birthdayCheers = (rel.birthdayCheers || 0) + 1;
        rel.aToB = clampScore(rel.aToB + 4);
        rel.bToA = clampScore(rel.bToA + 4);
        tell({
          icon: '🎂',
          text: `${rel.aName} & ${rel.bName} celebrated a farm birthday together!`,
          time: timeLabel,
          kind: 'birthday',
        });
        pushKeepsake(rel, 'birthday_cheer', dayKey);
      }
      syncPairMetrics(rel);
      this.commitMoment();
      return rel;
    },

    /**
     * Returns rich asymmetric relationship summaries for a specific farmer (for UI Crew cards & Spectrum Bars!).
     */
    getSummariesForFarmer(farmerId) {
      const list = [];
      for (const rel of Object.values(this.pairs)) {
        if (rel.aId !== farmerId && rel.bId !== farmerId) continue;
        const isA = rel.aId === farmerId;
        const myName = isA ? rel.aName : rel.bName;
        const otherName = isA ? rel.bName : rel.aName;
        const otherId = isA ? rel.bId : rel.aId;
        const myFeeling = Math.round(isA ? rel.aToB : rel.bToA);
        const theirFeeling = Math.round(isA ? rel.bToA : rel.aToB);
        const myRomance = Math.round(isA ? rel.aRomance : rel.bRomance);
        const theirRomance = Math.round(isA ? rel.bRomance : rel.aRomance);
        const mySpectrum = Math.round(isA ? rel.aSpectrum : rel.bSpectrum);
        const theirSpectrum = Math.round(isA ? rel.bSpectrum : rel.aSpectrum);
        const myTag = getDirectionalFeelingLabel(myFeeling, myRomance);
        const theirTag = getDirectionalFeelingLabel(theirFeeling, theirRomance);
        const badge = getRelationshipBadge(rel.stage);

        const myCrushUnrequited = myRomance >= 24 && theirRomance < 16 && myFeeling >= 20;
        const theirCrushUnrequited = theirRomance >= 24 && myRomance < 16 && theirFeeling >= 20;
        const myGrudgeOneSided = myFeeling <= -22 && theirFeeling >= 8;
        const theirGrudgeOneSided = theirFeeling <= -22 && myFeeling >= 8;

        let dynamicLabel = badge.label;
        if (rel.uneasy) dynamicLabel = `Uneasy about ${otherName}`;
        else if (myCrushUnrequited) dynamicLabel = `Crushing on ${otherName}`;
        else if (theirCrushUnrequited) dynamicLabel = `${otherName} has a crush`;
        else if (myGrudgeOneSided) dynamicLabel = `Cold toward ${otherName}`;
        else if (theirGrudgeOneSided) dynamicLabel = `${otherName} holds a grudge`;
        else if (isFoundFamilyBond(rel) && (rel.choreCoverCount || 0) > 0) dynamicLabel = `Ride-or-die with ${otherName}`;

        const otherIsVisitor = isVisitorRelId(otherId);
        list.push({
          otherId,
          memories: rel.memories.map(m => ({ ...m })),
          favoriteSiteId: rel.favoriteSiteId,
          otherName,
          myName,
          myFeeling,
          theirFeeling,
          myRomance,
          theirRomance,
          mySpectrum,
          theirSpectrum,
          mySpectrumPct: spectrumToPct(mySpectrum),
          theirSpectrumPct: spectrumToPct(theirSpectrum),
          myTag,
          theirTag,
          affinity: rel.affinity,
          romance: rel.romance,
          stage: rel.stage,
          badge,
          dynamicLabel:
            otherIsVisitor && !rel.uneasy
              ? rel.stage === 'friends' || rel.stage === 'close_friends'
                ? `Friends with visitor ${otherName}`
                : `Met visitor ${otherName}`
              : dynamicLabel,
          myCrushUnrequited,
          theirCrushUnrequited,
          paceId: rel.paceId,
          paceLabel: rel.paceLabel,
          estTime: rel.estTime,
          daysShared: rel.daysShared || 0,
          betrayed: rel.betrayed,
          uneasy: Boolean(rel.uneasy),
          bouquetCount: rel.bouquetCount || 0,
          picnicCount: rel.picnicCount || 0,
          stargazeCount: rel.stargazeCount || 0,
          birthdayCheers: rel.birthdayCheers || 0,
          choreCoverCount: rel.choreCoverCount || 0,
          careCount: rel.careCount || 0,
          friendBreakCount: rel.friendBreakCount || 0,
          privateLanguage: rel.privateLanguage || null,
          keepsakes: Array.isArray(rel.keepsakes) ? rel.keepsakes.slice(0, 6) : [],
          seasonRituals: rel.seasonRituals || null,
          foundFamily: isFoundFamilyBond(rel),
          isVisitorBond: rel.kind === 'visitor_farmer' || otherIsVisitor || isVisitorRelId(farmerId),
          greetCount: rel.greetCount || 0,
          sharedMomentCount: rel.sharedMomentCount || 0,
        });
      }
      // Prioritize dramatic/romantic/closest/most asymmetric bonds first!
      list.sort((x, y) => {
        const prio = (r) =>
          r.stage === 'heartbroken'
            ? 500
            : r.stage === 'partners'
            ? 450
            : r.stage === 'dating'
            ? 400
            : r.stage === 'one_sided_crush'
            ? 350
            : r.stage === 'flirting'
            ? 300
            : r.stage === 'enemies'
            ? 280
            : Math.max(Math.abs(r.mySpectrum), Math.abs(r.theirSpectrum));
        return prio(y) - prio(x);
      });
      return list;
    },

    exportState() {
      const pairsCopy = {};
      for (const [k, rel] of Object.entries(this.pairs)) {
        pairsCopy[k] = { ...rel, ...(rel.kind === 'visitor_farmer' ? bondHistory(rel) : crewMemories(rel)) };
      }
      return {
        v: 2,
        pairs: pairsCopy,
        log: this.log.slice(0, 20).map((entry) => ({ ...entry })),
        version: this.version,
      };
    },

    applyRemoteState(remote) {
      if (!remote || typeof remote !== 'object' || !remote.pairs) return false;
      for (const [key, rel] of Object.entries(this.pairs)) {
        if (rel.kind === 'visitor_farmer' && !remote.pairs[key]) delete this.pairs[key];
      }
      for (const [k, s] of Object.entries(remote.pairs)) {
        if (!s) continue;
        if (!this.pairs[k]) {
          const isVisitorPair =
            s.kind === 'visitor_farmer' || isVisitorRelId(s.aId) || isVisitorRelId(s.bId);
          if (!isVisitorPair) continue;
          this.pairs[k] = restoreVisitorFarmerRel(s);
          continue;
        }
        const target = this.pairs[k];
        if (target.kind === 'visitor_farmer') {
          Object.assign(target, restoreVisitorFarmerRel({ ...target, ...s }));
          continue;
        }
        if (s.aToB != null) target.aToB = Number(s.aToB);
        if (s.bToA != null) target.bToA = Number(s.bToA);
        if (s.aRomance != null) target.aRomance = Number(s.aRomance);
        if (s.bRomance != null) target.bRomance = Number(s.bRomance);
        if (s.betrayed != null) target.betrayed = Boolean(s.betrayed);
        if (s.chatCount != null) target.chatCount = Number(s.chatCount);
        if (s.kissCount != null) target.kissCount = Number(s.kissCount);
        if (s.betrayalCount != null) target.betrayalCount = Number(s.betrayalCount);
        if (s.daysShared != null) target.daysShared = Number(s.daysShared);
        if (s.lastDayKey !== undefined) target.lastDayKey = s.lastDayKey;
        if (s.momentsToday != null) target.momentsToday = Number(s.momentsToday);
        Object.assign(target, crewMemories(s));
        syncPairMetrics(target);
      }
      if (Array.isArray(remote.log)) this.log = remote.log.slice(0, 20).map((entry) => ({ ...entry }));
      this.version = Number(remote.version || 0);
      if (this.persist) saveRelationshipGraph(this.seed, this);
      return true;
    },
  };
}
