// GameRoom Durable Object: one per room code. Owns WebSockets and drives the Game tick loop.
import { DurableObject } from 'cloudflare:workers';
import { TICK_MS } from '../shared/constants';
import type { ClientMsg, RoomSummary } from '../shared/protocol';
import { Game } from './game/game';

export class GameRoom extends DurableObject<Env> {
  private game = new Game();
  private sockets = new Map<WebSocket, string | null>();
  private loop: ReturnType<typeof setInterval> | null = null;
  private code = '';
  private lastRegistry = '';
  private pausedMs = 0;
  private pausedAt = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.game.onRunEnd = async (r) => {
      const stub = this.env.LEADERBOARD.get(this.env.LEADERBOARD.idFromName('global'));
      const res = await stub.fetch('https://lb/submit', { method: 'POST', body: JSON.stringify({ ...r, at: Date.now() }) });
      const { rank } = (await res.json()) as { rank: number };
      return rank;
    };
    this.game.onLobbyChange = () => this.updateRegistry();
  }

  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    const url = new URL(req.url);
    this.code = url.searchParams.get('code') ?? this.code;
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') this.game.cheats = true;
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    server.accept();
    this.sockets.set(server, null);
    server.addEventListener('message', (ev) => this.onMessage(server, ev.data));
    server.addEventListener('close', () => this.onClose(server));
    server.addEventListener('error', () => this.onClose(server));
    this.startLoop();
    return new Response(null, { status: 101, webSocket: client });
  }

  private onMessage(ws: WebSocket, data: string | ArrayBuffer): void {
    try {
      this.handleMessage(ws, data);
    } catch (err) {
      console.error('message failed', err);
    }
  }

  /** Game time: wall clock minus time spent with nobody connected, so timers don't all fire on reconnect. */
  private time(): number {
    return Date.now() - this.pausedMs - (this.pausedAt ? Date.now() - this.pausedAt : 0);
  }

  private handleMessage(ws: WebSocket, data: string | ArrayBuffer): void {
    let m: ClientMsg;
    try {
      m = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data));
    } catch {
      return;
    }
    if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
    const pid = this.sockets.get(ws);
    this.game.now = this.time();
    if (m.t === 'hello') {
      if (pid) return;
      const { player, error } = this.game.join(String(m.name ?? ''), m.token, m.cls);
      if (!player) {
        ws.send(JSON.stringify({ t: 'error', text: error }));
        ws.close(4000, error);
        return;
      }
      // a reconnect replaces any stale socket for the same player
      for (const [other, id] of this.sockets) if (id === player.id && other !== ws) {
        this.sockets.set(other, null);
        try { other.close(4001, 'Replaced'); } catch { /* already closed */ }
      }
      this.sockets.set(ws, player.id);
      ws.send(JSON.stringify({ t: 'welcome', you: player.id, token: player.token, code: this.code }));
      this.flush();
      return;
    }
    if (!pid) return;
    this.game.handle(pid, m);
    this.flush();
  }

  private onClose(ws: WebSocket): void {
    const pid = this.sockets.get(ws);
    this.game.now = this.time();
    this.sockets.delete(ws);
    if (pid && ![...this.sockets.values()].includes(pid)) this.game.leave(pid);
    this.flush();
    if (!this.sockets.size) this.stopLoop();
  }

  private startLoop(): void {
    if (this.loop) return;
    if (this.pausedAt) {
      this.pausedMs += Date.now() - this.pausedAt;
      this.pausedAt = 0;
    }
    this.loop = setInterval(() => {
      try {
        this.game.tick(this.time());
      } catch (err) {
        console.error('tick failed', err);
      }
      this.flush();
    }, TICK_MS);
  }

  private stopLoop(): void {
    if (!this.loop) return;
    clearInterval(this.loop);
    this.loop = null;
    this.pausedAt = Date.now();
    this.updateRegistry();
  }

  private flush(): void {
    const out = this.game.drain();
    if (!out.length) return;
    const cache = new Map<object, string>();
    const enc = (m: object) => cache.get(m) ?? (cache.set(m, JSON.stringify(m)), cache.get(m)!);
    for (const { to, msg } of out) {
      for (const [ws, pid] of this.sockets) {
        if (!pid || (to && to !== pid)) continue;
        try {
          ws.send(enc(msg));
        } catch {
          /* socket closing */
        }
      }
    }
  }

  private updateRegistry(): void {
    if (!this.code) return;
    const g = this.game;
    const host = g.players.get(g.host);
    const summary: RoomSummary & { open: boolean } = {
      code: this.code, players: g.connectedCount(), host: host?.name ?? '', phase: g.phase, floor: g.floorNum,
      open: g.isPublic && g.connectedCount() > 0 && g.connectedCount() < 6,
    };
    const key = JSON.stringify(summary);
    if (key === this.lastRegistry) return;
    this.lastRegistry = key;
    const stub = this.env.REGISTRY.get(this.env.REGISTRY.idFromName('global'));
    this.ctx.waitUntil(stub.fetch('https://registry/update', { method: 'POST', body: key }).catch(() => undefined));
  }
}
