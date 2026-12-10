/**
 * Global Persistent Farm World WebSocket Sync Client.
 *
 * Connects the browser view to the farm's authoritative Cloudflare Durable Object (`FarmWorldDO`):
 *   - Aligns every viewer's world clock to `serverNowMs` so weather, villagers, dance phases & bandits stay in lockstep
 *   - Receives the canonical global farm state on join (`welcome`) and live broadcasts (`state`)
 *   - Hybrid C: sticky alone; ~1s soft-handoff to a watching tab; hidden leader keeps ticking; frozen ~75s fallback
 *   - Degrades silently & cleanly to local-only mode if offline or if no backend URL is configured yet!
 */

// Once deployed with `npm --prefix worker run deploy`, set this to your workers.dev URL
// (e.g. 'https://artazen-farm-world.<your-subdomain>.workers.dev').
// Can also be overridden anytime via `?sync=https://...` or `localStorage.setItem('artazen_sync_url', ...)`.
export const DEFAULT_WORLD_SYNC_URL = 'https://artazen-farm-world.solarpaddles.workers.dev';

export function resolveWorldSyncUrl() {
  try {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search || '');
      const q = sp.get('sync');
      if (q) {
        if (q === 'off' || q === 'none' || q === '0') return '';
        return q.replace(/\/+$/, '');
      }
      const saved = window.localStorage?.getItem('artazen_sync_url');
      if (saved && /^https?:\/\//i.test(saved)) {
        return saved.replace(/\/+$/, '');
      }
    }
  } catch {
    // Ignore storage/URL errors
  }
  return DEFAULT_WORLD_SYNC_URL ? DEFAULT_WORLD_SYNC_URL.replace(/\/+$/, '') : '';
}

function toWsBase(httpBase) {
  if (httpBase.startsWith('https://')) return 'wss://' + httpBase.slice('https://'.length);
  if (httpBase.startsWith('http://')) return 'ws://' + httpBase.slice('http://'.length);
  return httpBase;
}

export function connectFarmWorldSync(seed, handlers = {}) {
  const baseUrl = handlers.baseUrl ?? resolveWorldSyncUrl();
  if (!baseUrl || !seed || typeof WebSocket === 'undefined') {
    return {
      enabled: false,
      isConnected: () => false,
      isLeader: () => false,
      getViewerCount: () => 1,
      getClockOffsetMs: () => 0,
      sendCheckpoint: () => false,
      disconnect: () => {},
    };
  }

  let ws = null;
  let closed = false;
  let connected = false;
  let leader = false;
  let active = typeof document === 'undefined' ? true : document.visibilityState === 'visible';
  let viewerCount = 1;
  let clockOffsetMs = 0;
  let retryMs = 1500;
  let reconnectTimer = null;
  let pingTimer = null;
  let watchdogTimer = null;
  let softYieldTimer = null;
  let lastCheckpointMs = 0;
  let lastRemoteStateMs = Date.now();

  const clearSoftYieldTimer = () => {
    if (softYieldTimer) {
      clearTimeout(softYieldTimer);
      softYieldTimer = null;
    }
  };

  const sendSoftHandoff = () => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify({ type: 'soft_handoff' }));
    } catch {
      // Ignore transient send error
    }
  };

  const buildWsUrl = () =>
    `${toWsBase(baseUrl)}/api/farm/${encodeURIComponent(seed)}/ws?pv=3&active=${active ? 1 : 0}`;

  const sendStatus = () => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: 'status', active }));
      } catch {
        // Ignore transient send error
      }
    }
  };

  const updateClock = (serverNowMs) => {
    if (!Number.isFinite(serverNowMs)) return;
    const sample = serverNowMs - Date.now();
    clockOffsetMs = connected ? Math.round(clockOffsetMs * 0.7 + sample * 0.3) : sample;
  };

  const notifyStatus = () => {
    handlers.onStatus?.({
      connected,
      isLeader: leader,
      viewerCount,
      clockOffsetMs,
    });
  };

  const scheduleReconnect = () => {
    if (closed) return;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      openSocket();
    }, retryMs);
    retryMs = Math.min(15000, Math.round(retryMs * 1.6));
  };

  const openSocket = () => {
    if (closed) return;
    try {
      ws = new WebSocket(buildWsUrl());
    } catch {
      scheduleReconnect();
      return;
    }

    ws.addEventListener('open', () => {
      if (closed) {
        ws.close();
        return;
      }
      connected = true;
      retryMs = 1500;
      lastRemoteStateMs = Date.now();
      sendStatus();
      notifyStatus();
      if (pingTimer) clearInterval(pingTimer);
      // Keepalive ~50s so the Durable Object can hibernate between pings (free-tier duration).
      pingTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(JSON.stringify({ type: 'ping' }));
          } catch {
            // Ignore transient send error
          }
        }
      }, 50000);
      if (watchdogTimer) clearInterval(watchdogTimer);
      // Hybrid C: active watchers nudge soft handoff ~1/s; frozen ~75s still hard-claims.
      watchdogTimer = setInterval(() => {
        if (closed || !connected || leader || !active) return;
        if (!ws || ws.readyState !== WebSocket.OPEN) return;
        const quietMs = Date.now() - lastRemoteStateMs;
        try {
          if (quietMs > 75000) {
            ws.send(JSON.stringify({ type: 'claim_leader' }));
          } else {
            sendSoftHandoff();
          }
        } catch {
          // Ignore transient send error
        }
      }, 1000);
    });

    ws.addEventListener('message', (evt) => {
      if (closed) return;
      try {
        const msg = JSON.parse(String(evt.data || '{}'));
        if (msg.serverNowMs) updateClock(msg.serverNowMs);
        if (Number.isFinite(msg.viewerCount)) viewerCount = Math.max(1, Number(msg.viewerCount));
        if (typeof msg.isLeader === 'boolean') leader = msg.isLeader;

        if (msg.type === 'welcome' && msg.state) {
          lastRemoteStateMs = Date.now();
          handlers.onRemoteState?.(msg.state, {
            isWelcome: true,
            isLeader: leader,
            viewerCount,
            serverNowMs: msg.serverNowMs || Date.now() + clockOffsetMs,
          });
          notifyStatus();
        } else if (msg.type === 'state' && msg.state) {
          lastRemoteStateMs = Date.now();
          handlers.onRemoteState?.(msg.state, {
            isWelcome: false,
            isLeader: leader,
            viewerCount,
            serverNowMs: msg.serverNowMs || Date.now() + clockOffsetMs,
          });
          notifyStatus();
        } else if (msg.type === 'presence' || msg.type === 'pong') {
          notifyStatus();
        }
      } catch {
        // Ignore malformed messages
      }
    });

    ws.addEventListener('close', () => {
      connected = false;
      leader = false;
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      if (watchdogTimer) {
        clearInterval(watchdogTimer);
        watchdogTimer = null;
      }
      clearSoftYieldTimer();
      notifyStatus();
      scheduleReconnect();
    });

    ws.addEventListener('error', () => {
      // Close event handles cleanup & reconnect
    });
  };

  openSocket();

  return {
    enabled: true,
    isConnected: () => connected,
    isLeader: () => leader,
    getViewerCount: () => viewerCount,
    getClockOffsetMs: () => clockOffsetMs,
    getServerNowMs: () => Date.now() + clockOffsetMs,
    setActive(isActive) {
      const next = Boolean(isActive);
      if (next === active) return;
      active = next;
      clearSoftYieldTimer();
      sendStatus();
      if (next) {
        // Becoming visible: ask to take over if the sticky leader has been hidden long enough.
        sendSoftHandoff();
      } else if (leader) {
        // Going hidden as leader: after the grace window, yield if a watcher is present.
        softYieldTimer = setTimeout(() => {
          softYieldTimer = null;
          if (closed || active || !leader) return;
          sendSoftHandoff();
        }, 1100);
      }
    },
    sendCheckpoint(statePayload, { force = false } = {}) {
      if (!connected || !leader || !ws || ws.readyState !== WebSocket.OPEN) return false;
      const now = Date.now();
      // Sync fast (~400ms) when multiple viewers are watching live together; ~1s when solo so reloads are always fresh!
      const minGapMs = viewerCount > 1 ? 400 : 1000;
      if (!force && now - lastCheckpointMs < minGapMs) return false;
      lastCheckpointMs = now;
      try {
        ws.send(JSON.stringify({ type: 'checkpoint', state: statePayload }));
        return true;
      } catch {
        return false;
      }
    },
    sendBeaconCheckpoint(statePayload) {
      if (!leader || !statePayload || typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') {
        return false;
      }
      try {
        const syncUrl = `${baseUrl}/api/farm/${encodeURIComponent(seed)}/sync`;
        const blob = new Blob([JSON.stringify(statePayload)], { type: 'text/plain;charset=UTF-8' });
        return navigator.sendBeacon(syncUrl, blob);
      } catch {
        return false;
      }
    },
    disconnect() {
      closed = true;
      connected = false;
      leader = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      if (watchdogTimer) clearInterval(watchdogTimer);
      clearSoftYieldTimer();
      try {
        ws?.close();
      } catch {
        // Ignore close errors
      }
      ws = null;
    },
  };
}
