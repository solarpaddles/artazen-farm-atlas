import { connectFarmWorldSync } from '../core/worldSync.js';
import { STALE_WRITER_MS } from '../core/worldProtocol.js';
import { applyFarmDiary, loadFarmDiary, pushFarmDiaryEntry } from '../core/farmDiary.js';
import { applyLiveFarmerSync, exportFarmerSimSnapshot } from '../render/farmers.js';
import { applyLivePetSync, applyRemoteParcelPetPoops, exportParcelPetPoops, exportPetSimSnapshot } from '../render/fauna.js';
import { applyLiveVillagerSync, exportVillagerSimSnapshot } from '../render/villagers.js';
import { applyBurglarSnapshot, exportBurglarSnapshot } from '../render/burglar.js';

export const FARM_MEM_PREFIX = 'artazen_farm_mem_v1:';
export const worldSeconds = (ms) => (ms - Date.UTC(2026, 0, 1)) / 1000;

// Each visit owns its connection. Suspended tabs and art previews have none.
export function startFarmSession({
  parcel, economy, relationships, birth, moods, journals = new Map(), onStatus, onBirth, onChange, baseUrl,
}) {
  const key = FARM_MEM_PREFIX + parcel.seed;
  let waitingSince = Date.now();
  let lastFrame = waitingSince;
  let lastSave = waitingSince;
  let lastSharedFrame = 0;
  let local = false;
  let economyVersion, relationshipVersion, diaryKey;
  let lastJournal;

  function restoreJournal(entries) {
    if (!entries) return;
    journals.clear();
    for (const { id } of parcel.farmers) {
      const book = entries[id];
      if (Array.isArray(book?.pages) && book.pages.length <= 8) journals.set(id, book);
    }
  }

  function actors() {
    const effects = {};
    for (const [name, map] of Object.entries(moods)) {
      if (map.size) effects[name] = Object.fromEntries(map);
    }
    return {
      farmerSim: exportFarmerSimSnapshot(parcel), petSim: exportPetSimSnapshot(parcel),
      villagerSim: exportVillagerSimSnapshot(parcel), burglarSim: exportBurglarSnapshot(parcel),
      poops: exportParcelPetPoops(parcel), moods: effects,
    };
  }

  function restoreActors(data, now, welcome) {
    restoreJournal(data.journals);
    const t = worldSeconds(now);
    if (data.farmerSim) applyLiveFarmerSync(parcel, data.farmerSim, t, now, welcome);
    if (data.petSim) applyLivePetSync(parcel, data.petSim, t, now, welcome);
    if (data.villagerSim) applyLiveVillagerSync(parcel, data.villagerSim);
    if (data.burglarSim) applyBurglarSnapshot(parcel, data.burglarSim, t);
    if (data.poops) applyRemoteParcelPetPoops(parcel, data.poops, { ignoreStorage: true });
    if (data.moods || welcome) {
      for (const [name, map] of Object.entries(moods)) {
        map.clear();
        for (const [id, value] of Object.entries(data.moods?.[name] || {})) map.set(id, value);
      }
    }
  }

  function saveLocal() {
    economy.persist();
    try {
      localStorage.setItem(key, JSON.stringify({ ...actors(), journals: Object.fromEntries(journals), savedAtMs: Date.now() }));
    } catch { /* Private browsing can still follow the room. */ }
  }

  function resumeLocal(now) {
    local = true;
    let memory;
    try { memory = JSON.parse(localStorage.getItem(key)); } catch { /* no local copy */ }
    // On connection loss the actors currently on screen may be much newer
    // than this browser's last saved copy, particularly for a follower.
    if (memory?.savedAtMs > lastSharedFrame && Date.now() - memory.savedAtMs < 7200000) {
      restoreActors(memory, now, true);
    } else if (!lastSharedFrame) restoreJournal(memory?.journals);
    const result = economy.simulateElapsedAway({ birth, relationships, journals, nowMs: now });
    for (const entry of result?.trips || []) pushFarmDiaryEntry(parcel.seed, entry);
    if (result?.diary) pushFarmDiaryEntry(parcel.seed, result.diary);
    onChange();
  }

  function checkpoint(full) {
    const patch = actors();
    // Books are immutable between entries, unlike the live actor poses.
    if (full || !lastJournal || parcel.farmers.some(f => lastJournal[f.id] !== journals.get(f.id))) {
      lastJournal = patch.journals = Object.fromEntries(journals);
    }
    const entries = loadFarmDiary(parcel.seed);
    if (full || entries[0]?.dedupeKey !== diaryKey) patch.diary = entries.slice(0, 16);
    if (full || economy.version !== economyVersion) patch.economy = economy.exportState();
    if (full || relationships.version !== relationshipVersion) patch.relationships = relationships.exportState();
    diaryKey = entries[0]?.dedupeKey;
    economyVersion = economy.version;
    relationshipVersion = relationships.version;
    return patch;
  }

  const sync = connectFarmWorldSync(parcel.seed, {
    baseUrl,
    onStatus(status) {
      if (!status.connected && !waitingSince) waitingSince = Date.now();
      onStatus?.(status);
    },
    onRemoteState(data, { serverNowMs, isWelcome }) {
      local = false;
      waitingSince = 0;
      lastSharedFrame = lastFrame = Date.now();
      if (isWelcome && data.farmBirth?.seed === parcel.seed) {
        birth = data.farmBirth;
        onBirth(birth, serverNowMs);
        economy.popups.length = 0;
      }
      if (data.economy) economy.applyRemoteState(data.economy, { persist: false });
      if (data.relationships) relationships.applyRemoteState(data.relationships);
      if (data.lastSimulatedRealMs) economy.touchActive(data.lastSimulatedRealMs);
      const changed = applyFarmDiary(parcel.seed, data.diary);
      restoreActors(data, serverNowMs, isWelcome);
      if (changed || data.relationships || data.economy) onChange();
    },
  });
  return {
    getServerNowMs: sync.getServerNowMs ?? Date.now,
    isFollower: () => !local && !sync.isLeader(),
    beforeFrame() {
      const now = Date.now();
      // Some devices sleep without ever emitting visibilitychange.
      const waking = now - lastFrame > STALE_WRITER_MS;
      if (waking && sync.isConnected()) {
        waitingSince = now;
        sync.resume();
      }
      if (!sync.isConnected() && (!local || waking) &&
          (!sync.enabled || now - waitingSince > 2000)) {
        resumeLocal(sync.getServerNowMs());
      }
      lastFrame = now;
    },
    afterFrame() {
      if (Date.now() - lastSave >= 15000) {
        lastSave = Date.now();
        saveLocal();
      }
      sync.sendCheckpoint(checkpoint);
    },
    disconnect() {
      if (local || sync.isConnected()) saveLocal();
      if (sync.isLeader()) sync.sendCheckpoint(checkpoint, { force: true });
      sync.disconnect();
    },
  };
}
