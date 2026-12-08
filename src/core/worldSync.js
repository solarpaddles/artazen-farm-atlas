/**
 * Global Persistent Farm World WebSocket Sync Client.
 *
 * Connects the browser view to the farm's authoritative Cloudflare Durable Object (`FarmWorldDO`):
 *   - Aligns every viewer's world clock to `serverNowMs` so weather, villagers, dance phases & bandits stay in lockstep
 *   - Receives the canonical global farm state on join (`welcome`) and live broadcasts (`state`)
 *   - Elects 1 active leader tab to stream lightweight state checkpoints back to the Durable Object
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
  let viewerCount = 1;
  let clockOffsetMs = 0;
  let retryMs = 1500;
  let reconnectTimer = null;
  let pingTimer = null;
  let lastCheckpointMs = 0;

  const wsUrl = `${toWsBase(baseUrl)}/api/farm/${encodeURIComponent(seed)}/ws?pv=2`;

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
      ws = new WebSocket(wsUrl);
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
      notifyStatus();
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(JSON.stringify({ type: 'ping' }));
          } catch {
            // Ignore transient send error
          }
        }
      }, 25000);
    });

    ws.addEventListener('message', (evt) => {
      if (closed) return;
      try {
        const msg = JSON.parse(String(evt.data || '{}'));
        if (msg.serverNowMs) updateClock(msg.serverNowMs);
        if (Number.isFinite(msg.viewerCount)) viewerCount = Math.max(1, Number(msg.viewerCount));
        if (typeof msg.isLeader === 'boolean') leader = msg.isLeader;

        if (msg.type === 'welcome' && msg.state) {
          handlers.onRemoteState?.(msg.state, {
            isWelcome: true,
            isLeader: leader,
            viewerCount,
            serverNowMs: msg.serverNowMs || Date.now() + clockOffsetMs,
          });
          notifyStatus();
        } else if (msg.type === 'state' && msg.state) {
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
    sendCheckpoint(statePayload, { force = false } = {}) {
      if (!connected || !leader || !ws || ws.readyState !== WebSocket.OPEN) return false;
      const now = Date.now();
      // Sync fast (~450ms) when multiple viewers are watching live together; ~1.2s when solo so reloads are always fresh!
      const minGapMs = viewerCount > 1 ? 450 : 1200;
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
      try {
        ws?.close();
      } catch {
        // Ignore close errors
      }
      ws = null;
    },
  };
}
