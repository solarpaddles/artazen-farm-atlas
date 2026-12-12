import { WORLD_PROTOCOL, SOLO_CHECKPOINT_MS, SHARED_CHECKPOINT_MS, STALE_WRITER_MS } from './worldProtocol.js';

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

// Only visible, live views connect. A socket is not a writer until its
// welcome snapshot has been applied. Old sockets cannot win a reconnect race.
export function connectFarmWorldSync(seed, handlers = {}) {
  const url = handlers.baseUrl ?? resolveWorldSyncUrl();
  let enabled = Boolean(seed && url && typeof WebSocket !== 'undefined');
  let socket, retryTimer, watchdog;
  let closed = false;
  let connected = false;
  let lease = null;
  let seq = 0;
  let viewers = 1;
  let offset = 0;
  let retry = 1500;
  let lastSend = 0;
  let lastState = 0;

  function status() {
    handlers.onStatus?.({ connected, isLeader: Boolean(lease), viewerCount: viewers });
  }

  function stop() {
    clearTimeout(retryTimer);
    clearInterval(watchdog);
    const old = socket;
    socket = null;
    connected = false;
    lease = null;
    old?.close(1000);
  }

  function reconnect() {
    stop();
    if (closed) return;
    status();
    retryTimer = setTimeout(open, retry);
    retry = Math.min(30000, retry * 1.6);
  }

  function open() {
    if (closed || !enabled) return;
    try {
      socket = new WebSocket(`${toWsBase(url)}/api/farm/${encodeURIComponent(seed)}/ws?pv=${WORLD_PROTOCOL}`);
    } catch {
      reconnect();
      return;
    }
    const ws = socket;
    lastState = Date.now();
    watchdog = setInterval(() => {
      if (ws !== socket) return;
      if (lease) {
        if (ws.bufferedAmount > 65536 && Date.now() - lastSend > STALE_WRITER_MS) reconnect();
        return;
      }
      const gap = Date.now() - lastState;
      if (gap > 18000 || (!connected && gap > 8000)) reconnect();
      else if (connected && gap > STALE_WRITER_MS && ws.readyState === WebSocket.OPEN) ws.send('{"type":"claim_leader"}');
    }, 3000);
    ws.addEventListener('close', () => { if (socket === ws) reconnect(); });
    ws.addEventListener('message', (event) => {
      if (closed || socket !== ws) return;
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      // An older Worker can accept the URL but never issue a writer lease.
      // Stay local until reload instead of silently freezing the economy.
      if (msg?.type === 'welcome' && msg.protocol !== WORLD_PROTOCOL) {
        enabled = false;
        stop();
        status();
        return;
      }
      if (!Number.isFinite(msg?.serverNowMs)) return;
      const now = Date.now();
      const sample = msg.serverNowMs - now;
      offset = connected && Math.abs(sample - offset) < 1000 ? Math.round(offset * 0.8 + sample * 0.2) : sample;
      viewers = Math.max(1, msg.viewerCount || 1);
      if (!msg.isLeader) lease = null;
      if (msg.type === 'presence') {
        if (connected) status();
        return;
      }
      const welcome = msg.type === 'welcome';
      if (!msg.state || (!welcome && (!connected || msg.type !== 'state'))) return;
      if (welcome) {
        lease = null;
        lastSend = 0;
        seq = 0;
        connected = true;
      }
      lastState = now;
      try {
        handlers.onRemoteState?.(msg.state, { isWelcome: welcome, serverNowMs: msg.serverNowMs });
      } catch (error) {
        console.error('Could not restore the shared farm', error);
        reconnect();
        return;
      }
      if (welcome) {
        lease = msg.isLeader ? msg.lease : null;
        retry = 1500;
        status();
      }
    });
  }
  open();
  return {
    get enabled() { return enabled; },
    isConnected: () => connected,
    isLeader: () => Boolean(lease),
    getViewerCount: () => viewers,
    getClockOffsetMs: () => offset,
    getServerNowMs: () => Date.now() + offset,
    resume() {
      if (!connected || socket?.readyState !== WebSocket.OPEN) return false;
      lease = null;
      connected = false;
      lastState = Date.now();
      status();
      socket.send('{"type":"resume"}');
      return true;
    },
    sendCheckpoint(build, { force = false } = {}) {
      if (!lease || socket?.readyState !== WebSocket.OPEN) return false;
      const now = Date.now();
      const interval = viewers > 1 ? SHARED_CHECKPOINT_MS : SOLO_CHECKPOINT_MS;
      if (!force && (now - lastSend < interval || socket.bufferedAmount > 65536)) return false;
      const state = build(force || seq === 0);
      if (!state) return false;
      socket.send(JSON.stringify({ type: 'checkpoint', seq: ++seq, lease, state }));
      lastSend = now;
      return true;
    },
    disconnect() {
      closed = true;
      stop();
    },
  };
}
