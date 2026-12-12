import { DurableObject } from 'cloudflare:workers';
import { WORLD_PROTOCOL } from '../../src/core/worldProtocol.js';
import { FarmRoom } from './farmRoom.js';

// One durable value per seed. No scheduled simulation and no HTTP writer.
export class FarmWorldDO extends DurableObject {
  async room(seed) {
    this.loading ??= this.ctx.storage.get('farmState').then((stored) => {
      const room = new FarmRoom(this.ctx.storage, seed, stored, Date.now());
      for (const ws of this.ctx.getWebSockets()) {
        const meta = ws.deserializeAttachment();
        if (meta?.seed === seed) room.restore(ws, meta);
        else ws.close(1012, 'Reload farm');
      }
      return room;
    });
    return this.loading;
  }

  // Drain the one outstanding alarm, if any, from an older deployment.
  async alarm() {}

  async webSocketMessage(ws, message) {
    const seed = ws.deserializeAttachment()?.seed;
    if (!seed || typeof message !== 'string' || message.length > 120000) return;
    let msg;
    try { msg = JSON.parse(message); } catch { return; }
    const room = await this.room(seed);
    if (msg) await room.receive(ws, msg, Date.now());
  }

  async webSocketClose(ws) {
    const seed = ws.deserializeAttachment()?.seed;
    if (ws.readyState < WebSocket.CLOSED) ws.close(1000);
    if (!seed) return;
    const room = await this.room(seed);
    await room.leave(ws, Date.now());
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }

  async fetch(request) {
    const url = new URL(request.url);
    const seed = url.searchParams.get('seed');
    if (request.method !== 'GET' || !seed) return new Response(null, { status: 405 });
    const upgrading = request.headers.get('Upgrade')?.toLowerCase() === 'websocket';
    if (upgrading && url.searchParams.get('pv') !== String(WORLD_PROTOCOL)) {
      return new Response('Reload farm', { status: 426 });
    }
    const room = await this.room(seed);
    const now = Date.now();
    if (upgrading) {
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      room.join(server, now);
      return new Response(null, { status: 101, webSocket: client });
    }
    return Response.json({ ok: true, serverNowMs: now, viewerCount: room.clients.size, state: room.state });
  }
}
