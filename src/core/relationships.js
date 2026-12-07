import { createRng } from './prng.js';

const REL_STORAGE_PREFIX = 'artazen_farm_rel_v1:';

export function relPairKey(idA, idB) {
  return idA < idB ? `${idA}::${idB}` : `${idB}::${idA}`;
}

export function computeRelationshipStage(rel) {
  const aff = rel.affinity ?? 0;
  const rom = rel.romance ?? 0;
  if (rel.betrayed && aff < 15) return 'heartbroken';
  if (aff <= -25) return 'rivals';
  if (rom >= 75 && aff >= 45) return 'partners';
  if (rom >= 45 && aff >= 25) return 'dating';
  if (rom >= 20 && aff >= 20) return 'flirting';
  if (aff >= 45) return 'close_friends';
  if (aff >= 20) return 'friends';
  if (aff >= 0) return 'acquaintances';
  return 'strained';
}

export function getRelationshipBadge(stage) {
  switch (stage) {
    case 'partners':
      return { emoji: '💞', label: 'Partners', color: '#c4315c' };
    case 'dating':
      return { emoji: '💕', label: 'Dating', color: '#d94872' };
    case 'flirting':
      return { emoji: '✨', label: 'Crush', color: '#cf6f28' };
    case 'close_friends':
      return { emoji: '🌟', label: 'Besties', color: '#2b7a4b' };
    case 'friends':
      return { emoji: '🤝', label: 'Friends', color: '#3b7a57' };
    case 'heartbroken':
      return { emoji: '💔', label: 'Heartbroken', color: '#a82634' };
    case 'rivals':
      return { emoji: '⚡', label: 'Rivals', color: '#9c3626' };
    case 'strained':
      return { emoji: '🌧️', label: 'Strained', color: '#6b707c' };
    default:
      return { emoji: '👋', label: 'Neighbors', color: '#5c6b5e' };
  }
}

export function isRomanticRelationship(rel) {
  if (!rel) return false;
  return rel.stage === 'dating' || rel.stage === 'partners' || (rel.romance ?? 0) >= 42;
}

function saveRelationshipGraph(seed, graph) {
  if (!seed || typeof localStorage === 'undefined') return;
  try {
    const payload = {
      v: 1,
      pairs: graph.pairs,
      log: graph.log.slice(0, 14),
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
    if (!parsed || parsed.v !== 1 || !parsed.pairs) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Creates (or restores from localStorage) a farm's persistent crew relationship graph.
 * Seeds subtle initial chemistry between every pair of farmers so each farm has its own
 * organic friendships, crushes, romances & potential heartbreak drama!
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
      if (saved?.pairs?.[key]) {
        const s = saved.pairs[key];
        const rel = {
          aId: a.id,
          bId: b.id,
          aName: a.shortName || a.name,
          bName: b.shortName || b.name,
          affinity: Number(s.affinity ?? 12),
          romance: Number(s.romance ?? 0),
          betrayed: Boolean(s.betrayed),
          chatCount: Number(s.chatCount || 0),
          kissCount: Number(s.kissCount || 0),
          betrayalCount: Number(s.betrayalCount || 0),
          stage: 'acquaintances',
        };
        rel.stage = computeRelationshipStage(rel);
        pairs[key] = rel;
      } else {
        // Gentle initial crew chemistry (neighbors & budding friends, with occasional early sparks!)
        const initAff = Math.round(8 + rng() * 24);
        const initRom = initAff >= 26 && rng() < 0.45 ? Math.round(12 + rng() * 18) : 0;
        const rel = {
          aId: a.id,
          bId: b.id,
          aName: a.shortName || a.name,
          bName: b.shortName || b.name,
          affinity: initAff,
          romance: initRom,
          betrayed: false,
          chatCount: 0,
          kissCount: 0,
          betrayalCount: 0,
          stage: 'acquaintances',
        };
        rel.stage = computeRelationshipStage(rel);
        pairs[key] = rel;
      }
    }
  }

  return {
    seed: parcel?.seed || '',
    pairs,
    log: Array.isArray(saved?.log) ? saved.log.slice(0, 14) : [],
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
      if (rel.betrayed || rel.stage === 'heartbroken' || rel.affinity < 0) {
        // Real emotional distance after heartbreak, with a gentle chance to apologize & begin healing!
        const forgiveChance = rel.affinity <= -45 ? 0.28 : 0.48;
        return roll < forgiveChance ? 'apologize' : 'avoid';
      }
      if (rel.stage === 'dating' || rel.stage === 'partners' || rel.romance >= 45) return 'kiss';
      if (rel.affinity >= 28) return 'flirt';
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
        if (!rel || rel.betrayed || rel.affinity < 12) continue;
        if (rel.stage === 'partners' || rel.stage === 'dating' || rel.stage === 'flirting' || (rel.romance || 0) >= 18) {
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
     * Records a cozy couple bench date beside the creek!
     */
    recordBenchDate({ farmerA, farmerB, timeLabel = '' }) {
      const rel = this.getPair(farmerA.id, farmerB.id);
      if (!rel) return null;
      const nameA = farmerA.shortName || farmerA.name || 'Farmer';
      const nameB = farmerB.shortName || farmerB.name || 'Farmer';
      rel.affinity = Math.min(100, rel.affinity + 10);
      rel.romance = Math.min(100, rel.romance + 12);
      rel.chatCount += 1;
      if (rel.betrayed && rel.affinity >= 15) rel.betrayed = false;
      rel.stage = computeRelationshipStage(rel);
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
      let heartbroken = 0;
      for (const rel of Object.values(this.pairs)) {
        if (rel.stage === 'partners' || rel.stage === 'dating') couples++;
        else if (rel.stage === 'flirting') crushes++;
        else if (rel.stage === 'friends' || rel.stage === 'close_friends') friends++;
        else if (rel.stage === 'heartbroken' || rel.stage === 'rivals' || rel.stage === 'strained') heartbroken++;
      }
      return { couples, crushes, friends, heartbroken, totalPairs: Object.keys(this.pairs).length };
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
     * Records a completed social interaction (`chat`, `flirt`, or `kiss`) between farmers A & B.
     * If `kind === 'kiss'` and any romantic partner of A or B is in `witnessIds`, triggers
     * severe heartbreak & relationship damage on the betrayed pair!
     */
    recordSocialMoment({ farmerA, farmerB, kind = 'chat', witnessFarmers = [], timeLabel = '' }) {
      const rel = this.getPair(farmerA.id, farmerB.id);
      if (!rel) return { rel: null, betrayals: [] };

      const nameA = farmerA.shortName || farmerA.name || 'Farmer';
      const nameB = farmerB.shortName || farmerB.name || 'Farmer';

      if (kind === 'chat') {
        rel.affinity = Math.min(100, rel.affinity + 10);
        rel.chatCount += 1;
        if (rel.betrayed && rel.affinity >= 10) rel.betrayed = false;
        this.log.unshift({
          icon: '💬',
          text: `${nameA} & ${nameB} had a warm chat`,
          time: timeLabel,
          kind: 'chat',
        });
      } else if (kind === 'flirt') {
        rel.affinity = Math.min(100, rel.affinity + 8);
        rel.romance = Math.min(100, rel.romance + 18);
        rel.chatCount += 1;
        this.log.unshift({
          icon: '✨',
          text: `${nameA} & ${nameB} shared a sweet blush`,
          time: timeLabel,
          kind: 'flirt',
        });
      } else if (kind === 'apologize') {
        const wasBetrayed = Boolean(rel.betrayed);
        rel.affinity = Math.min(100, rel.affinity + 20);
        if (rel.betrayalCount > 0) rel.romance = Math.min(100, rel.romance + 6);
        rel.chatCount += 1;
        const reconciled = wasBetrayed && rel.affinity >= 15;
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
        rel.affinity = Math.min(100, rel.affinity + 12);
        rel.romance = Math.min(100, rel.romance + 18);
        rel.kissCount += 1;
        this.log.unshift({
          icon: '💕',
          text: `${nameA} & ${nameB} shared a kiss!`,
          time: timeLabel,
          kind: 'kiss',
        });
      }
      rel.stage = computeRelationshipStage(rel);

      // Witnessed-kiss heartbreak drama!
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

            // Major relationship damage — catching a romantic partner kissing someone else shatters trust immediately!
            wRel.affinity = Math.max(-100, Math.min(-14, wRel.affinity - 60));
            wRel.romance = Math.max(0, wRel.romance - 68);
            wRel.betrayed = true;
            wRel.betrayalCount += 1;
            wRel.stage = computeRelationshipStage(wRel);

            // Also chills witness's feelings toward the other person slightly
            const oRel = this.getPair(w.id, other.id);
            if (oRel) {
              oRel.affinity = Math.max(-100, oRel.affinity - 18);
              oRel.romance = Math.max(0, oRel.romance - 20);
              oRel.stage = computeRelationshipStage(oRel);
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
     * Returns top relationship summaries for a specific farmer (for UI Crew cards!).
     */
    getSummariesForFarmer(farmerId) {
      const list = [];
      for (const rel of Object.values(this.pairs)) {
        if (rel.aId !== farmerId && rel.bId !== farmerId) continue;
        const otherName = rel.aId === farmerId ? rel.bName : rel.aName;
        const otherId = rel.aId === farmerId ? rel.bId : rel.aId;
        const badge = getRelationshipBadge(rel.stage);
        list.push({
          otherId,
          otherName,
          affinity: rel.affinity,
          romance: rel.romance,
          stage: rel.stage,
          badge,
          betrayed: rel.betrayed,
        });
      }
      // Prioritize dramatic/romantic/closest bonds first!
      list.sort((x, y) => {
        const prio = (r) =>
          r.stage === 'heartbroken'
            ? 500
            : r.stage === 'partners'
            ? 450
            : r.stage === 'dating'
            ? 400
            : r.stage === 'flirting'
            ? 300
            : Math.abs(r.affinity);
        return prio(y) - prio(x);
      });
      return list;
    },
  };
}
