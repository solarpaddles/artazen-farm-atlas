/**
 * Persistent Farm Feed / diary — life moments (poop, bandits, dance parties, greets…)
 * merged with relationship gossip so you can look back at what happened on a parcel.
 */

const DIARY_STORAGE_PREFIX = 'artazen_farm_diary_v1:';
const PIN_STORAGE_KEY = 'artazen_farm_feed_pinned_v1';
const MAX_ENTRIES = 48;

function safeStorage() {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

function normalizeSeed(seed) {
  return String(seed || '').trim().toUpperCase();
}

export function isFarmFeedPinnedByDefault() {
  const ls = safeStorage();
  if (!ls) return true;
  try {
    const v = ls.getItem(PIN_STORAGE_KEY);
    if (v === null || v === undefined || v === '') return true;
    return v !== '0';
  } catch {
    return true;
  }
}

export function setFarmFeedPinnedPreference(pinned) {
  const ls = safeStorage();
  if (!ls) return;
  try {
    ls.setItem(PIN_STORAGE_KEY, pinned ? '1' : '0');
  } catch {
    // ignore
  }
}

export function loadFarmDiary(seed) {
  const norm = normalizeSeed(seed);
  if (!norm) return [];
  const ls = safeStorage();
  if (!ls) return [];
  try {
    const raw = ls.getItem(`${DIARY_STORAGE_PREFIX}${norm}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((e) => e && typeof e.text === 'string' && e.text.trim())
      .slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}

function saveFarmDiary(seed, entries) {
  const norm = normalizeSeed(seed);
  if (!norm) return;
  const ls = safeStorage();
  if (!ls) return;
  try {
    ls.setItem(`${DIARY_STORAGE_PREFIX}${norm}`, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
  } catch {
    // ignore quota / private mode
  }
}

/**
 * Push a life moment onto the farm diary (newest first). Returns the entry or null if deduped.
 */
export function pushFarmDiaryEntry(seed, { icon = '🌾', text, kind = 'life', time = '', dedupeKey = null } = {}) {
  const norm = normalizeSeed(seed);
  if (!norm || !text || !String(text).trim()) return null;
  const entries = loadFarmDiary(norm);
  const key = dedupeKey || `${kind}|${String(text).trim()}`;
  // Skip near-duplicate of the newest entry (same moment firing twice in one tick).
  if (entries[0] && (entries[0].dedupeKey === key || entries[0].text === String(text).trim())) {
    return null;
  }
  const entry = {
    icon,
    text: String(text).trim(),
    kind: String(kind || 'life'),
    time: time || '',
    atMs: Date.now(),
    dedupeKey: key,
  };
  entries.unshift(entry);
  if (entries.length > MAX_ENTRIES) entries.length = MAX_ENTRIES;
  saveFarmDiary(norm, entries);
  return entry;
}

export function clearFarmDiary(seed) {
  const norm = normalizeSeed(seed);
  if (!norm) return;
  const ls = safeStorage();
  if (!ls) return;
  try {
    ls.removeItem(`${DIARY_STORAGE_PREFIX}${norm}`);
  } catch {
    // ignore
  }
}

/**
 * Merge persistent life diary + live relationship gossip into one newest-first feed.
 */
export function mergeFarmFeedEntries(seed, relationshipLog = [], maxRows = 12) {
  const life = loadFarmDiary(seed).map((e, i) => ({
    icon: e.icon || '🌾',
    text: e.text,
    kind: e.kind || 'life',
    time: e.time || '',
    _ord: Number(e.atMs) || Date.now() - i * 2000,
    _src: 'life',
  }));
  const rel = (Array.isArray(relationshipLog) ? relationshipLog : []).map((e, i) => ({
    icon: e.icon || '💬',
    text: e.text,
    kind: e.kind || 'chat',
    time: e.time || '',
    _ord: Number(e.atMs) || Date.now() - i * 2000 - 50,
    _src: 'rel',
  }));

  const seen = new Set();
  return [...life, ...rel]
    .filter((e) => e.text)
    .sort((a, b) => b._ord - a._ord)
    .filter((e) => {
      const k = `${e.kind}|${e.text}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, maxRows);
}
