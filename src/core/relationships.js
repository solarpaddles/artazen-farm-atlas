import { createRng } from './prng.js';
import { getFarmerPersonality, getFarmerTraits } from './economy.js?v=21';

const REL_STORAGE_PREFIX = 'artazen_farm_rel_v1:';

export function relPairKey(idA, idB) {
  return idA < idB ? `${idA}::${idB}` : `${idB}::${idA}`;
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

  return {
    seed: parcel?.seed || '',
    pairs,
    log: Array.isArray(saved?.log) ? saved.log.slice(0, 18) : [],
    version: 0,
    persist: !ignoreStorage,

    getPair(idA, idB) {
      return this.pairs[relPairKey(idA, idB)] || null;
    },

    /**
     * Picks the natural social interaction type when two farmers meet on the farm!
     */
    pickInteractionKind(idA, idB, roll = Math.random()) {
      const rel = this.getPair(idA, idB);
      if (!rel) return 'chat';
      const minF = Math.min(rel.aToB, rel.bToA);
      if (rel.betrayed || rel.stage === 'heartbroken' || minF < 0) {
        const forgiveChance = minF <= -45 ? 0.25 : 0.46;
        return roll < forgiveChance ? 'apologize' : 'avoid';
      }
      if (rel.stage === 'dating' || rel.stage === 'partners' || Math.min(rel.aRomance, rel.bRomance) >= 40) {
        return 'kiss';
      }
      if (Math.max(rel.aToB, rel.bToA) >= 28) return 'flirt';
      return 'chat';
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
      if (rel.lastDayKey !== dayKey) {
        rel.lastDayKey = dayKey;
        rel.momentsToday = 0;
        rel.daysShared = (rel.daysShared || 0) + 1;
      }
      rel.momentsToday = (rel.momentsToday || 0) + 1;
      // Realistic slow-burn daily cadence:
      // 1st meaningful moment of the day: ~0.22× base (scaled by pair pace & individual pace -> ~120–360 days to reach Lovers!)
      // 2nd moment same day: diminishing return (~0.08×); 3rd+: subtle maintenance (~0.03×)
      const dailyMult = rel.momentsToday === 1 ? 0.24 : rel.momentsToday === 2 ? 0.08 : 0.03;
      const festMult = holidayBoost ? 1.65 : 1.0;
      const scaleA = dailyMult * festMult * (rel.paceMult || 0.9) * (rel.paceAtoB || 1.0);
      const scaleB = dailyMult * festMult * (rel.paceMult || 0.9) * (rel.paceBtoA || 1.0);
      return { livePaced: true, scaleA, scaleB };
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

      this.log.unshift({
        icon: '🪑💕',
        text: `${nameA} & ${nameB} shared a cozy bench date by the creek`,
        time: timeLabel,
        kind: 'bench_date',
      });
      if (this.log.length > 20) this.log.length = 20;
      this.version += 1;
      if (this.persist) saveRelationshipGraph(this.seed, this);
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
      for (const rel of Object.values(this.pairs)) {
        if (rel.stage === 'partners' || rel.stage === 'dating') couples++;
        else if (rel.stage === 'flirting' || rel.stage === 'one_sided_crush') crushes++;
        else if (rel.stage === 'friends' || rel.stage === 'close_friends') friends++;
        else if (rel.stage === 'heartbroken') heartbroken++;
        else if (rel.stage === 'enemies' || rel.stage === 'rivals' || rel.stage === 'strained') rivals++;
      }
      return { couples, crushes, friends, rivals, heartbroken, totalPairs: Object.keys(this.pairs).length };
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
     * Records a completed social interaction (`chat`, `flirt`, `apologize`, or `kiss`) between farmers A & B.
     * Updates BOTH directional feelings asymmetrically (`aToB` vs `bToA`), respects multi-season calendar pacing
     * when `year` + `dayOfYear` are provided, and handles witnessed-kiss heartbreak drama!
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
    }) {
      const rel = this.getPair(farmerA.id, farmerB.id);
      if (!rel) return { rel: null, betrayals: [] };

      const nameA = farmerA.shortName || farmerA.name || 'Farmer';
      const nameB = farmerB.shortName || farmerB.name || 'Farmer';
      const prevStage = rel.stage;
      const { livePaced, scaleA, scaleB } = this._computeStepScale(rel, { year, dayOfYear, holidayBoost });

      // Subtle directional asymmetry: even in non-live instant mode, each person's natural pace
      // lets one farmer warm up slightly faster than the other!
      const asymA = livePaced ? scaleA : 0.85 + (rel.paceAtoB || 1) * 0.18;
      const asymB = livePaced ? scaleB : 0.85 + (rel.paceBtoA || 1) * 0.18;

      if (kind === 'chat') {
        rel.aToB = clampScore(rel.aToB + 10 * asymA);
        rel.bToA = clampScore(rel.bToA + 10 * asymB);
        rel.chatCount += 1;
        if (rel.betrayed && Math.min(rel.aToB, rel.bToA) >= 10) rel.betrayed = false;
        const gap = Math.abs(rel.aToB - rel.bToA);
        const warmer = rel.aToB > rel.bToA ? rel.aName : rel.bName;
        this.log.unshift({
          icon: '💬',
          text:
            gap >= 14
              ? `${nameA} & ${nameB} chatted (${warmer} seemed extra warm!)`
              : `${nameA} & ${nameB} had a warm chat`,
          time: timeLabel,
          kind: 'chat',
        });
      } else if (kind === 'flirt') {
        rel.aToB = clampScore(rel.aToB + 8 * asymA);
        rel.bToA = clampScore(rel.bToA + 8 * asymB);
        rel.aRomance = clampScore(rel.aRomance + 18 * asymA, 0, 100);
        rel.bRomance = clampScore(rel.bRomance + 18 * asymB, 0, 100);
        rel.chatCount += 1;
        const romGap = Math.abs(rel.aRomance - rel.bRomance);
        const smitten = rel.aRomance > rel.bRomance ? rel.aName : rel.bName;
        this.log.unshift({
          icon: romGap >= 14 ? '💘' : '✨',
          text:
            romGap >= 14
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
        const reconciled = wasBetrayed && Math.min(rel.aToB, rel.bToA) >= 15;
        if (reconciled) {
          rel.betrayed = false;
          this.log.unshift({
            icon: '🌈',
            text: `${nameA} & ${nameB} forgave each other & reconciled!`,
            time: timeLabel,
            kind: 'reconcile',
          });
        } else {
          this.log.unshift({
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
        rel.aRomance = clampScore(rel.aRomance + 18 * asymA * kissMult, 0, 100);
        rel.bRomance = clampScore(rel.bRomance + 18 * asymB * kissMult, 0, 100);
        rel.kissCount += 1;
        this.log.unshift({
          icon: '💕',
          text: `${nameA} & ${nameB} shared a kiss!`,
          time: timeLabel,
          kind: 'kiss',
        });
      }

      syncPairMetrics(rel);

      // Milestone toast in gossip feed when a pair crosses into Dating or Lovers!
      if (prevStage !== rel.stage && (rel.stage === 'dating' || rel.stage === 'partners')) {
        this.log.unshift({
          icon: rel.stage === 'partners' ? '💞' : '💕',
          text:
            rel.stage === 'partners'
              ? `${nameA} & ${nameB} fell deeply in love (Lovers!)`
              : `${nameA} & ${nameB}'s feelings became mutual — now Dating!`,
          time: timeLabel,
          kind: 'kiss',
        });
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
            this.log.unshift({
              icon: '💔',
              text: `${wName} saw ${cName} kissing ${oName}! (${wRel.stage})`,
              time: timeLabel,
              kind: 'heartbreak',
            });
          }
        }
      }

      if (this.log.length > 20) this.log.length = 20;
      this.version += 1;
      if (this.persist) saveRelationshipGraph(this.seed, this);
      return { rel, betrayals };
    },

    /**
     * Records a special Lovers milestone (Wildflower Bouquet Gift or Meadow Picnic)
     * or a Birthday Cheer on the relationship pair so it persists across sessions & screens!
     */
    recordMilestone(idA, idB, kind, { timeLabel = '', giverName = '' } = {}) {
      const rel = this.getPair(idA, idB);
      if (!rel) return null;
      if (kind === 'bouquet') {
        rel.bouquetCount = (rel.bouquetCount || 0) + 1;
        rel.aToB = clampScore(rel.aToB + 5);
        rel.bToA = clampScore(rel.bToA + 6);
        rel.aRomance = clampScore(rel.aRomance + 6, 0, 100);
        rel.bRomance = clampScore(rel.bRomance + 7, 0, 100);
        const who = giverName || rel.aName;
        const other = who === rel.aName ? rel.bName : rel.aName;
        this.log.unshift({
          icon: '💐',
          text: `${who} gifted ${other} a wildflower bouquet!`,
          time: timeLabel,
          kind: 'lovers_milestone',
        });
      } else if (kind === 'picnic') {
        rel.picnicCount = (rel.picnicCount || 0) + 1;
        rel.aToB = clampScore(rel.aToB + 6);
        rel.bToA = clampScore(rel.bToA + 6);
        rel.aRomance = clampScore(rel.aRomance + 8, 0, 100);
        rel.bRomance = clampScore(rel.bRomance + 8, 0, 100);
        this.log.unshift({
          icon: '🧺',
          text: `${rel.aName} & ${rel.bName} shared a Lovers meadow picnic!`,
          time: timeLabel,
          kind: 'lovers_milestone',
        });
      } else if (kind === 'birthday_cheer') {
        rel.birthdayCheers = (rel.birthdayCheers || 0) + 1;
        rel.aToB = clampScore(rel.aToB + 4);
        rel.bToA = clampScore(rel.bToA + 4);
        this.log.unshift({
          icon: '🎂',
          text: `${rel.aName} & ${rel.bName} celebrated a farm birthday together!`,
          time: timeLabel,
          kind: 'birthday',
        });
      }
      syncPairMetrics(rel);
      if (this.log.length > 20) this.log.length = 20;
      this.version += 1;
      if (this.persist) saveRelationshipGraph(this.seed, this);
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
        if (myCrushUnrequited) dynamicLabel = `Crushing on ${otherName}`;
        else if (theirCrushUnrequited) dynamicLabel = `${otherName} has a crush`;
        else if (myGrudgeOneSided) dynamicLabel = `Cold toward ${otherName}`;
        else if (theirGrudgeOneSided) dynamicLabel = `${otherName} holds a grudge`;

        list.push({
          otherId,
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
          dynamicLabel,
          myCrushUnrequited,
          theirCrushUnrequited,
          paceId: rel.paceId,
          paceLabel: rel.paceLabel,
          estTime: rel.estTime,
          daysShared: rel.daysShared || 0,
          betrayed: rel.betrayed,
          bouquetCount: rel.bouquetCount || 0,
          picnicCount: rel.picnicCount || 0,
          birthdayCheers: rel.birthdayCheers || 0,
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
        pairsCopy[k] = { ...rel };
      }
      return {
        v: 2,
        pairs: pairsCopy,
        log: this.log.slice(0, 20),
        version: this.version,
      };
    },

    applyRemoteState(remote) {
      if (!remote || typeof remote !== 'object' || !remote.pairs) return false;
      for (const [k, s] of Object.entries(remote.pairs)) {
        if (!this.pairs[k] || !s) continue;
        const target = this.pairs[k];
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
        syncPairMetrics(target);
      }
      if (Array.isArray(remote.log)) this.log = remote.log.slice(0, 20);
      this.version = Math.max(this.version + 1, Number(remote.version || 0));
      if (this.persist) saveRelationshipGraph(this.seed, this);
      return true;
    },
  };
}
