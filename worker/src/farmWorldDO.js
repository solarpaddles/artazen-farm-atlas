/**
 * Authoritative Per-Farm Durable Object (`FarmWorldDO`)
 *
 * One SQLite-backed Durable Object instance per farm seed (`WILLOW-07`, `MAPLE-31`, etc.).
 * Keeps every farm genuinely alive across the entire globe — even when 0 people are watching:
 *   - Persists canonical wallet, stand stock, activity log, relationships, farmer sim snapshot & pet poops
 *   - Runs deterministic always-alive catch-up (stand sales, stocking, rare 2–3/yr bandit nights, relationship drift)
 *     on cold start, viewer arrival, and periodic 30-minute Durable Object alarms
 *   - Broadcasts live real-time WebSocket updates & viewer counts so multiple screens viewing the same farm
 *     stay tightly synchronized!
 */

import { DurableObject } from 'cloudflare:workers';
import { createRng } from '../../src/core/prng.js';
import { FARM_TIME_SCALE, computeFarmStartingFunds } from '../../src/core/almanac.js';

const WORLD_EPOCH_MS = Date.UTC(2026, 0, 1, 0, 0, 0);
const ALARM_INTERVAL_MS = 30 * 60 * 1000; // Wake every 30 real min (= 5 farm hours) when unattended
const SAVE_THROTTLE_MS = 4500;

function formatHour12(hour) {
  const hNorm = ((Number(hour) || 0) % 24 + 24) % 24;
  const h24 = Math.floor(hNorm);
  const mins = Math.floor((hNorm - h24) * 60);
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${suffix}`;
}

/** Matches `getYearlyBanditNights` in `src/render/burglar.js` identically! */
function getYearlyBanditNights(seed, farmYear) {
  const rng = createRng(`${seed}:yearly-bandits:${farmYear}`);
  const count = rng() < 0.45 ? 3 : 2;
  const slots = [];
  const seg = Math.floor(365 / count);
  for (let i = 0; i < count; i++) {
    const minD = i * seg + 12;
    const maxD = Math.min(362, (i + 1) * seg - 14);
    const daySlot = minD + Math.floor(rng() * Math.max(1, maxD - minD));
    const startOffsetHr = 2.2 + rng() * 5.2;
    slots.push({ daySlot, startOffsetHr });
  }
  return slots;
}

function realMsToWorldHours(realMs) {
  const elapsedRealHours = Math.max(0, (realMs - WORLD_EPOCH_MS) / 3600000);
  return 2026 * 8760 + elapsedRealHours * FARM_TIME_SCALE;
}

export class FarmWorldDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx;
    this.env = env;
    this.state = null;
    this.seed = null;
    this.sessions = new Map(); // WebSocket -> { id, joinedAt, isLeader }
    this.leaderSocket = null;
    this.lastPersistMs = 0;
    this.nextClientId = 1;
  }

  async ensureLoaded(seed) {
    if (seed) this.seed = seed;
    if (this.state) return this.state;

    const stored = await this.ctx.storage.get('farmState');
    const nowMs = Date.now();
    if (stored && stored.v === 1) {
      this.state = stored;
      this.seed = stored.seed || this.seed;
    } else {
      const s = this.seed || 'WILLOW-07';
      const startingFunds = computeFarmStartingFunds(s);
      this.state = {
        v: 1,
        seed: s,
        birthRealMs: nowMs,
        lastSimulatedRealMs: nowMs,
        serverVersion: 1,
        economy: {
          v: 1,
          seed: s,
          year: 2026,
          startingFunds,
          liveEarned: startingFunds,
          totalEarned: 0,
          totalPayroll: 0,
          paydayCount: 0,
          paidPeriods: [],
          paydayState: 'none',
          soldCount: 0,
          stockedCount: 0,
          deliveredCount: 0,
          fishCount: 0,
          lastSimulatedRealMs: nowMs,
          awayHoursSimulated: 0,
          stock: {},
          log: [
            {
              time: formatHour12(realMsToWorldHours(nowMs) % 24),
              kind: 'birth',
              icon: '🌱',
              text: `Global farm founded with $${startingFunds} starting funds`,
              amount: startingFunds,
            },
          ],
          villagerSalesCount: 0,
          burglarRobberiesCount: 0,
          burglarFoiledCount: 0,
          villagerVisitsSeen: [],
          burglarEventsSeen: [],
          version: 1,
        },
        relationships: null,
        farmerSim: null,
        petSim: null,
        villagerSim: null,
        weatherMicro: null,
        poops: [],
      };
      await this.persistNow();
    }

    await this.runServerCatchUp(nowMs);
    await this.ensureAlarm();
    return this.state;
  }

  async ensureAlarm() {
    const existing = await this.ctx.storage.getAlarm();
    if (!existing || existing < Date.now() + 60_000) {
      await this.ctx.storage.setAlarm(Date.now() + ALARM_INTERVAL_MS);
    }
  }

  async persistNow() {
    if (!this.state) return;
    this.lastPersistMs = Date.now();
    await this.ctx.storage.put('farmState', this.state);
  }

  async maybePersist(force = false) {
    if (force || Date.now() - this.lastPersistMs >= SAVE_THROTTLE_MS) {
      await this.persistNow();
    }
  }

  /**
   * Advances the global farm world across any unattended real-time gap (when 0 viewers are connected!),
   * including stand stocking, visitor purchases, and any rare scheduled bandit nights that happened overnight!
   */
  async runServerCatchUp(nowMs = Date.now()) {
    const st = this.state;
    if (!st || !st.economy) return false;
    const prevMs = Number(st.lastSimulatedRealMs || st.economy.lastSimulatedRealMs || nowMs);
    const elapsedRealMs = nowMs - prevMs;
    // Skip tiny gaps (< 2 real minutes = < 20 farm min) when viewers are already actively ticking
    if (elapsedRealMs < 120_000 || this.sessions.size > 0) return false;

    const cappedRealMs = Math.min(elapsedRealMs, 14 * 24 * 3600 * 1000); // cap at 14 real days (= 140 farm days)
    const elapsedFarmHours = (cappedRealMs / 3600000) * FARM_TIME_SCALE;
    const econ = st.economy;
    const rng = createRng(`${st.seed}:do-catchup:${Math.floor(prevMs / 60000)}`);

    // 1. Off-screen Stand stocking & visitor purchases during daylight hours
    const daylightHours = elapsedFarmHours * 0.56;
    const stocked = Math.max(0, Math.round(daylightHours * (0.9 + rng() * 0.5)));
    const sold = Math.min(stocked + Object.values(econ.stock || {}).reduce((a, b) => a + Number(b || 0), 0), Math.round(daylightHours * (0.65 + rng() * 0.45)));
    const avgPrice = 10 + Math.floor(rng() * 5);
    const revenue = sold * avgPrice;

    if (stocked > 0 || sold > 0) {
      econ.stockedCount = (econ.stockedCount || 0) + stocked;
      econ.deliveredCount = (econ.deliveredCount || 0) + stocked;
      econ.soldCount = (econ.soldCount || 0) + sold;
      econ.villagerSalesCount = (econ.villagerSalesCount || 0) + sold;
      econ.totalEarned = (econ.totalEarned || 0) + revenue;
      econ.liveEarned = (econ.liveEarned || 0) + revenue;

      const awayDays = Math.floor(elapsedFarmHours / 24);
      const awayRemH = Math.round(elapsedFarmHours % 24);
      const durLabel =
        awayDays > 0
          ? awayRemH > 0
            ? `${awayDays}d ${awayRemH}h`
            : `${awayDays}d`
          : `${Math.max(1, Math.round(elapsedFarmHours))}h`;

      const endHour = realMsToWorldHours(nowMs) % 24;
      econ.log = econ.log || [];
      econ.log.unshift({
        time: formatHour12(endHour),
        kind: revenue > 0 ? 'sale' : 'stock',
        icon: '🌐',
        text: `While unattended (${durLabel}): stocked ${stocked} · visitors bought ${sold}`,
        amount: revenue,
      });
    }

    // 2. Check if any of the farm's rare 2–3/yr Bandit Nights occurred during [prevMs, nowMs]!
    const startWH = realMsToWorldHours(prevMs);
    const endWH = realMsToWorldHours(nowMs);
    const startNightIdx = Math.floor((startWH + 4) / 24);
    const endNightIdx = Math.floor((endWH + 4) / 24);
    const seenBandits = new Set(Array.isArray(econ.burglarEventsSeen) ? econ.burglarEventsSeen : []);

    for (let nIdx = startNightIdx; nIdx <= endNightIdx; nIdx++) {
      const fYear = Math.floor(nIdx / 365);
      const dSlot = ((nIdx % 365) + 365) % 365;
      const sched = getYearlyBanditNights(st.seed, fYear);
      const hit = sched.find((s) => s.daySlot === dSlot);
      if (!hit) continue;
      const eventWH = nIdx * 24 - 4 + hit.startOffsetHr;
      if (eventWH < startWH || eventWH > endWH) continue;
      const eventKey = `${st.seed}:bandit-night:${nIdx}`;
      if (seenBandits.has(eventKey)) continue;
      seenBandits.add(eventKey);

      const bRng = createRng(`${eventKey}:resolve`);
      const roll = bRng();
      const timeStr = formatHour12(((eventWH % 24) + 24) % 24);
      if (roll < 0.34) {
        // Brave farmer called the bandit out!
        econ.burglarFoiledCount = (econ.burglarFoiledCount || 0) + 1;
        econ.log.unshift({
          time: timeStr,
          kind: 'burglar_foiled',
          icon: '🚨',
          text: `Overnight: Farmer spotted & chased off a masked bandit! ($0 lost)`,
          amount: 0,
        });
      } else {
        // Bandit robbed the Farm Stand (unnoticed or farmer ran indoors)
        const stolen = Math.min(Math.max(0, econ.liveEarned || 0), 14 + Math.floor(bRng() * 9));
        econ.liveEarned = Math.max(0, (econ.liveEarned || 0) - stolen);
        econ.burglarRobberiesCount = (econ.burglarRobberiesCount || 0) + 1;
        econ.log.unshift({
          time: timeStr,
          kind: 'burglar_robbery',
          icon: '🦝',
          text:
            roll < 0.72
              ? `Overnight: Masked bandit robbed the Farm Stand (-$${stolen})`
              : `Overnight: Masked bandit spooked a farmer & robbed the Stand (-$${stolen})`,
          amount: -stolen,
        });
      }
    }
    econ.burglarEventsSeen = [...seenBandits].slice(-32);
    if (Array.isArray(econ.log) && econ.log.length > 12) econ.log.length = 12;

    // 3. Gentle off-screen relationship aging
    if (st.relationships?.pairs && elapsedFarmHours >= 18) {
      const addDays = Math.max(1, Math.floor(elapsedFarmHours / 24));
      for (const rel of Object.values(st.relationships.pairs)) {
        if (!rel) continue;
        rel.daysShared = (rel.daysShared || 0) + addDays;
      }
      st.relationships.version = (st.relationships.version || 0) + 1;
    }

    econ.lastSimulatedRealMs = Math.round(nowMs);
    econ.awayHoursSimulated = Number(((econ.awayHoursSimulated || 0) + elapsedFarmHours).toFixed(2));
    econ.version = (econ.version || 0) + 1;
    st.lastSimulatedRealMs = Math.round(nowMs);
    st.serverVersion = (st.serverVersion || 0) + 1;
    await this.persistNow();
    return true;
  }

  async alarm() {
    await this.ensureLoaded(this.seed);
    await this.runServerCatchUp(Date.now());
    await this.ctx.storage.setAlarm(Date.now() + ALARM_INTERVAL_MS);
  }

  electLeader() {
    const now = Date.now();
    // Prefer an actively rendering visible session with the highest protocol version (`pv`),
    // and never keep a backgrounded or silent (>3.5s) leader when an active viewer is ready!
    let bestWs = null;
    let bestScore = -1;
    for (const [ws, meta] of this.sessions.entries()) {
      const pv = Number(meta.pv || 1);
      const isActive = meta.active !== false;
      const isCurrent = ws === this.leaderSocket;
      const leaderSilent = isCurrent && now - (meta.lastCheckpointMs || meta.joinedAt || 0) > 3500;
      const score =
        (isActive ? 1_000_000 : 0) +
        pv * 1000 +
        (isCurrent && !leaderSilent ? 100 : 0) -
        (leaderSilent ? 500 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestWs = ws;
      }
    }
    const changed = bestWs !== this.leaderSocket;
    this.leaderSocket = bestWs;
    for (const [ws, meta] of this.sessions.entries()) {
      meta.isLeader = ws === bestWs;
      if (meta.isLeader && changed) {
        meta.lastCheckpointMs = now;
      }
    }
    return this.leaderSocket;
  }

  broadcastPresence() {
    const viewerCount = this.sessions.size;
    for (const [ws, meta] of this.sessions.entries()) {
      try {
        ws.send(
          JSON.stringify({
            type: 'presence',
            serverNowMs: Date.now(),
            viewerCount,
            isLeader: meta.isLeader,
          })
        );
      } catch {
        // Ignore broken sockets; cleaned up on close
      }
    }
  }

  broadcastState(excludeWs = null) {
    const viewerCount = this.sessions.size;
    const payload = JSON.stringify({
      type: 'state',
      serverNowMs: Date.now(),
      viewerCount,
      state: this.state,
    });
    for (const ws of this.sessions.keys()) {
      if (ws === excludeWs) continue;
      try {
        ws.send(payload);
      } catch {
        // Ignore broken sockets
      }
    }
  }

  mergeClientCheckpoint(incoming) {
    if (!incoming || typeof incoming !== 'object' || !this.state) return false;
    let majorChange = false;
    const nowMs = Date.now();

    if (incoming.economy && typeof incoming.economy === 'object') {
      const curE = this.state.economy;
      const inE = incoming.economy;
      const curV = Number(curE?.version || 0);
      const inV = Number(inE.version || 0);
      if (!curE || inV >= curV || (inE.deliveredCount || 0) > (curE.deliveredCount || 0) || (inE.soldCount || 0) > (curE.soldCount || 0)) {
        const mergedBurglars = new Set([
          ...(Array.isArray(curE?.burglarEventsSeen) ? curE.burglarEventsSeen : []),
          ...(Array.isArray(inE.burglarEventsSeen) ? inE.burglarEventsSeen : []),
        ]);
        const mergedVisits = new Set([
          ...(Array.isArray(curE?.villagerVisitsSeen) ? curE.villagerVisitsSeen : []),
          ...(Array.isArray(inE.villagerVisitsSeen) ? inE.villagerVisitsSeen : []),
        ]);
        if (
          !curE ||
          inE.liveEarned !== curE.liveEarned ||
          inE.soldCount !== curE.soldCount ||
          inE.burglarRobberiesCount !== curE.burglarRobberiesCount ||
          inE.burglarFoiledCount !== curE.burglarFoiledCount
        ) {
          majorChange = true;
        }
        this.state.economy = {
          ...inE,
          seed: this.state.seed,
          lastSimulatedRealMs: nowMs,
          burglarEventsSeen: [...mergedBurglars].slice(-32),
          villagerVisitsSeen: [...mergedVisits].slice(-64),
          version: Math.max(curV, inV),
        };
      }
    }

    if (incoming.relationships && typeof incoming.relationships === 'object') {
      const curR = this.state.relationships;
      const inR = incoming.relationships;
      if (!curR || Number(inR.version || 0) >= Number(curR.version || 0)) {
        if (!curR || Number(inR.version || 0) > Number(curR.version || 0)) majorChange = true;
        this.state.relationships = inR;
      }
    }

    if (incoming.farmBirth && typeof incoming.farmBirth === 'object' && !this.state.farmBirth) {
      this.state.farmBirth = incoming.farmBirth;
      majorChange = true;
    }

    if (incoming.farmerSim && typeof incoming.farmerSim === 'object') {
      this.state.farmerSim = {
        ...incoming.farmerSim,
        savedAtMs: nowMs,
      };
    }

    if (incoming.petSim && typeof incoming.petSim === 'object') {
      this.state.petSim = {
        ...incoming.petSim,
        savedAtMs: nowMs,
      };
    }

    if (incoming.villagerSim && typeof incoming.villagerSim === 'object') {
      this.state.villagerSim = {
        ...incoming.villagerSim,
        savedAtMs: nowMs,
      };
    }

    if (incoming.weatherMicro && typeof incoming.weatherMicro === 'object') {
      this.state.weatherMicro = {
        ...incoming.weatherMicro,
        updatedAtMs: nowMs,
      };
    }

    if (Array.isArray(incoming.poops)) {
      this.state.poops = incoming.poops.slice(-8);
    }

    this.state.lastSimulatedRealMs = nowMs;
    this.state.serverVersion = (this.state.serverVersion || 0) + 1;
    return majorChange;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const seed = url.searchParams.get('seed') || this.seed || 'WILLOW-07';
    await this.ensureLoaded(seed);

    // WebSocket upgrade for real-time live farm sync!
    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();

      const meta = {
        id: this.nextClientId++,
        joinedAt: Date.now(),
        lastCheckpointMs: Date.now(),
        pv: Number(url.searchParams.get('pv') || 1),
        active: url.searchParams.get('active') !== '0',
        isLeader: false,
      };
      this.sessions.set(server, meta);
      this.electLeader();

      server.send(
        JSON.stringify({
          type: 'welcome',
          serverNowMs: Date.now(),
          viewerCount: this.sessions.size,
          isLeader: meta.isLeader,
          state: this.state,
        })
      );
      this.broadcastPresence();

      server.addEventListener('message', async (evt) => {
        try {
          const msg = JSON.parse(String(evt.data || '{}'));
          if (msg.type === 'ping') {
            server.send(JSON.stringify({ type: 'pong', serverNowMs: Date.now(), viewerCount: this.sessions.size }));
            return;
          }
          if (msg.type === 'status') {
            meta.active = msg.active !== false;
            const prevLeader = this.leaderSocket;
            this.electLeader();
            if (this.leaderSocket !== prevLeader) {
              this.broadcastPresence();
            }
            return;
          }
          if (msg.type === 'claim_leader') {
            meta.active = true;
            const prevLeader = this.leaderSocket;
            this.electLeader();
            if (this.leaderSocket !== prevLeader) {
              this.broadcastPresence();
            }
            return;
          }
          if (msg.type === 'checkpoint' && msg.state) {
            // Only accept checkpoints from the designated leader (or promote an active sender if current leader is silent)
            if (this.leaderSocket && server !== this.leaderSocket) {
              const curLeaderMeta = this.sessions.get(this.leaderSocket);
              const leaderAge = Date.now() - (curLeaderMeta?.lastCheckpointMs || curLeaderMeta?.joinedAt || 0);
              if (curLeaderMeta?.active !== false && leaderAge <= 3500) return;
              meta.active = true;
              this.electLeader();
              if (server !== this.leaderSocket) return;
              this.broadcastPresence();
            }
            meta.lastCheckpointMs = Date.now();
            const major = this.mergeClientCheckpoint(msg.state);
            await this.maybePersist(major);
            this.broadcastState(server);
          }
        } catch {
          // Ignore malformed client messages
        }
      });

      const handleDisconnect = async () => {
        const wasLeader = server === this.leaderSocket;
        this.sessions.delete(server);
        if (wasLeader) {
          this.leaderSocket = null;
          this.electLeader();
          await this.persistNow();
        }
        this.broadcastPresence();
      };
      server.addEventListener('close', handleDisconnect);
      server.addEventListener('error', handleDisconnect);

      return new Response(null, { status: 101, webSocket: client });
    }

    if (request.method === 'POST' && url.pathname.endsWith('/sync')) {
      try {
        const body = await request.json();
        const major = this.mergeClientCheckpoint(body);
        await this.maybePersist(major || true);
        this.broadcastState(null);
        return Response.json({
          ok: true,
          serverNowMs: Date.now(),
          viewerCount: this.sessions.size,
          serverVersion: this.state.serverVersion,
        });
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message || err) }, { status: 400 });
      }
    }

    // Default GET /state
    return Response.json({
      ok: true,
      serverNowMs: Date.now(),
      viewerCount: this.sessions.size,
      state: this.state,
    });
  }
}
