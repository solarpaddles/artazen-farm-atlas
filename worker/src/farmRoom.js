import { generateParcel } from '../../src/generator/parcel.js';
import { generateFarmAlmanac, getOrCreateFarmBirth } from '../../src/core/almanac.js';
import { createFarmEconomyRuntime } from '../../src/core/economy.js';
import { createFarmRelationshipGraph } from '../../src/core/relationships.js';
import { cropPatches } from '../../src/core/crops.js';
import { WORLD_PROTOCOL, STALE_WRITER_MS } from '../../src/core/worldProtocol.js';

const SAVE_MS = 60_000;

// Build the layout once. The stored profile only needs enough information for
// the calendar, wages, recipes, planted rows and friendships, not paths/meshes.
export function farmProfile(parcel) {
  const { seed, primaryFarmId, archetype, hasWineBarrels } = parcel;
  return {
    seed, primaryFarmId, archetype, hasWineBarrels, style: { heroBuilding: parcel.style?.heroBuilding },
    woodland: { sites: (parcel.woodland?.sites || []).map(({ id, name }) => ({ id, name })) },
    pond: Boolean(parcel.pond), creek: Boolean(parcel.creek),
    farmers: parcel.farmers.map(({ id, name, shortName, assetId, worksStand }) => ({ id, name, shortName, assetId, worksStand })),
    fauna: { livestock: parcel.fauna.livestock.map(({ assetId }) => ({ assetId })) },
    farmAreas: parcel.farmAreas.map(({ farmId }) => ({ farmId })),
    objects: [...cropPatches(parcel), ...parcel.objects.filter((o) => o.assetId === 'hive_cedar')]
      .map(({ id, assetId }) => ({ id, assetId })),
  };
}

export class FarmRoom {
  constructor(storage, seed, stored, now) {
    this.storage = storage;
    this.clients = new Map();
    this.writer = null;
    this.lastSave = now;
    this.lastSignal = now;
    this.dirty = !stored?.profile?.woodland;
    this.profile = this.dirty ? farmProfile(generateParcel(seed)) : stored.profile;
    // Accept both the previous unwrapped v1 save and the compact-profile format.
    const saved = stored?.state ?? stored;
    const birth = saved?.farmBirth || getOrCreateFarmBirth(
      this.profile, generateFarmAlmanac(this.profile), saved?.birthRealMs || now, { ignoreStorage: true }
    );
    const last = saved?.lastSimulatedRealMs ?? birth.bornAtRealMs;
    const initial = createFarmEconomyRuntime(this.profile, birth.startYear, {
      ignoreStorage: true, startingFunds: birth.startingFunds, bornAtRealMs: last,
    });
    this.state = {
      v: 1, serverVersion: 0, diary: [], poops: [], ...saved,
      seed, farmBirth: birth, lastSimulatedRealMs: last,
      economy: saved?.economy || initial.exportState(),
      relationships: saved?.relationships || createFarmRelationshipGraph(this.profile, { ignoreStorage: true }).exportState(),
    };
  }

  catchUp(now) {
    const state = this.state;
    if (now <= state.lastSimulatedRealMs) return;
    const economy = createFarmEconomyRuntime(this.profile, state.economy.year, { ignoreStorage: true });
    economy.applyRemoteState(state.economy);
    economy.lastSimulatedRealMs = state.lastSimulatedRealMs;
    const relationships = createFarmRelationshipGraph(this.profile, { ignoreStorage: true });
    relationships.applyRemoteState(state.relationships);
    const journals = new Map(Object.entries(state.journals || {}));
    const result = economy.simulateElapsedAway({ birth: state.farmBirth, relationships, journals, nowMs: now });
    if (!result) return;
    state.journals = Object.fromEntries(journals);
    for (const entry of result.trips || []) state.diary = [entry, ...state.diary].slice(0, 16);
    if (result.diary) state.diary = [result.diary, ...state.diary].slice(0, 16);
    state.economy = economy.exportState();
    state.relationships = relationships.exportState();
    state.lastSimulatedRealMs = now;
    state.serverVersion++;
    this.dirty = true;
  }

  async save(now, final = false) {
    if (!this.dirty || (!final && now - this.lastSave < SAVE_MS)) return;
    this.lastSave = now;
    this.dirty = false;
    try {
      await this.storage.put('farmState', { profile: this.profile, state: this.state });
    } catch (error) {
      this.dirty = true;
      throw error;
    }
  }

  send(ws, type, now, state) {
    // A close can be queued while we are broadcasting a frame to the room.
    if (ws.readyState != null && ws.readyState !== WebSocket.OPEN) return;
    const isLeader = ws === this.writer;
    ws.send(JSON.stringify({
      type, isLeader, serverNowMs: now, viewerCount: this.clients.size,
      protocol: type === 'welcome' ? WORLD_PROTOCOL : undefined,
      lease: isLeader ? this.clients.get(ws).lease : undefined, state,
    }));
  }

  restore(ws, meta) {
    if (!meta) return;
    this.clients.set(ws, meta);
    if (meta.lease) {
      this.writer = ws;
      this.lastSignal = Math.max(meta.since, this.state.lastSimulatedRealMs);
    }
  }

  assign(ws, now) {
    for (const socket of new Set([this.writer, ws])) {
      if (!socket || !this.clients.has(socket)) continue;
      const meta = this.clients.get(socket);
      meta.lease = socket === ws ? crypto.randomUUID() : null;
      meta.since = now;
      socket.serializeAttachment(meta);
    }
    this.writer = ws;
    this.lastSignal = now;
    this.sequence = 0;
    // On takeover, everybody receives the same frame, including any elapsed
    // time. The previous writer may have speculative changes to discard.
    for (const other of this.clients.keys()) this.send(other, 'welcome', now, this.state);
  }

  join(ws, now) {
    const meta = { since: now, lease: null, seed: this.state.seed };
    this.clients.set(ws, meta);
    if (!this.writer || now - this.lastSignal > STALE_WRITER_MS) {
      this.catchUp(now);
      this.assign(ws, now);
    } else {
      ws.serializeAttachment(meta);
      this.send(ws, 'welcome', now, this.state);
      for (const other of this.clients.keys()) {
        if (other !== ws) this.send(other, 'presence', now);
      }
    }
  }

  async leave(ws, now) {
    if (!this.clients.delete(ws)) return;
    if (ws === this.writer) {
      const next = this.clients.keys().next().value || null;
      if (next && now - this.lastSignal > STALE_WRITER_MS) this.catchUp(now);
      this.assign(next, now);
    } else {
      for (const other of this.clients.keys()) this.send(other, 'presence', now);
    }
    if (this.clients.size === 0) await this.save(now, true);
  }

  async receive(ws, msg, now) {
    const client = this.clients.get(ws);
    if (!client) return;
    if (msg.type === 'claim_leader' || msg.type === 'resume') {
      if (!this.writer || now - this.lastSignal > STALE_WRITER_MS) {
        this.catchUp(now);
        this.assign(ws, now);
      } else if (ws === this.writer) this.assign(ws, now);
      else this.send(ws, 'welcome', now, this.state);
      return;
    }
    if (msg.type !== 'checkpoint' || ws !== this.writer || msg.lease !== client.lease ||
        !Number.isSafeInteger(msg.seq) || msg.seq <= (this.sequence || 0) || !msg.state) return;
    if (now - this.lastSignal > STALE_WRITER_MS) {
      // A suspended writer cannot overwrite the elapsed interval with an old frame.
      this.catchUp(now);
      this.assign(ws, now);
      return;
    }
    const incoming = msg.state;
    const state = this.state;
    if (incoming.economy && (incoming.economy.seed !== state.seed || incoming.economy.version < state.economy.version)) return;
    if (incoming.relationships && incoming.relationships.version < state.relationships.version) return;
    this.sequence = msg.seq;
    this.lastSignal = now;
    const patch = {};
    for (const key of ['farmerSim', 'petSim', 'villagerSim', 'burglarSim', 'moods', 'journals', 'weatherMicro', 'relationships', 'economy']) {
      if (incoming[key] && typeof incoming[key] === 'object') patch[key] = incoming[key];
    }
    for (const key of ['farmerSim', 'petSim', 'villagerSim']) {
      if (patch[key]) patch[key].savedAtMs = now;
    }
    if (Array.isArray(incoming.poops)) patch.poops = incoming.poops.slice(-8);
    if (Array.isArray(incoming.diary)) patch.diary = incoming.diary.slice(0, 16);
    patch.serverVersion = state.serverVersion + 1;
    patch.lastSimulatedRealMs = now;
    Object.assign(state, patch);
    state.economy.lastSimulatedRealMs = now;
    this.dirty = true;
    for (const other of this.clients.keys()) {
      if (other !== ws) this.send(other, 'state', now, patch);
    }
    await this.save(now);
  }
}
