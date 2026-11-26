// Leaderboard Durable Object: global top runs. Only GameRoom submits (not exposed publicly).
import { DurableObject } from 'cloudflare:workers';
import type { LeaderboardEntry } from '../shared/protocol';

const KEEP = 50;

export class Leaderboard extends DurableObject<Env> {
  async fetch(req: Request): Promise<Response> {
    const top = (await this.ctx.storage.get<LeaderboardEntry[]>('top')) ?? [];
    if (req.method !== 'POST') return Response.json(top);
    const e = (await req.json()) as LeaderboardEntry;
    if (e.score <= 0) return Response.json({ rank: 0 });
    top.push(e);
    top.sort((a, b) => b.score - a.score);
    const rank = top.indexOf(e) + 1;
    await this.ctx.storage.put('top', top.slice(0, KEEP));
    return Response.json({ rank: rank <= KEEP ? rank : 0 });
  }
}
