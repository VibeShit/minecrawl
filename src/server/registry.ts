// Registry Durable Object: tracks public rooms waiting for players so the home screen can list them.
import { DurableObject } from 'cloudflare:workers';
import type { RoomSummary } from '../shared/protocol';

type Entry = RoomSummary & { open: boolean; at: number };
const STALE_MS = 10 * 60_000;

export class Registry extends DurableObject<Env> {
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === 'POST' && url.pathname === '/update') {
      const s = (await req.json()) as Entry;
      if (s.open) await this.ctx.storage.put(`r:${s.code}`, { ...s, at: Date.now() });
      else await this.ctx.storage.delete(`r:${s.code}`);
      return new Response('ok');
    }
    const all = await this.ctx.storage.list<Entry>({ prefix: 'r:' });
    const now = Date.now();
    const rooms: RoomSummary[] = [];
    for (const [k, v] of all) {
      if (now - v.at > STALE_MS) {
        await this.ctx.storage.delete(k);
        continue;
      }
      rooms.push({ code: v.code, players: v.players, host: v.host, phase: v.phase, floor: v.floor });
    }
    rooms.sort((a, b) => Number(a.phase !== 'lobby') - Number(b.phase !== 'lobby') || b.players - a.players);
    return Response.json(rooms.slice(0, 30));
  }
}
