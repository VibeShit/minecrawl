// Leaderboard Durable Object: global top runs, plus one board per daily challenge. Only GameRoom submits.
import { DurableObject } from 'cloudflare:workers';
import type { LeaderboardEntry } from '../shared/protocol';

const KEEP = 50;

export class Leaderboard extends DurableObject<Env> {
  async fetch(req: Request): Promise<Response> {
    if (req.method !== 'POST') {
      const daily = new URL(req.url).searchParams.get('daily');
      const key = daily && /^\d{4}-\d{2}-\d{2}$/.test(daily) ? `daily:${daily}` : 'top';
      return Response.json((await this.ctx.storage.get<LeaderboardEntry[]>(key)) ?? []);
    }
    const e = (await req.json()) as LeaderboardEntry;
    if (e.score <= 0) return Response.json({ rank: 0 });
    const key = e.daily ? `daily:${e.daily}` : 'top';
    const top = (await this.ctx.storage.get<LeaderboardEntry[]>(key)) ?? [];
    top.push(e);
    top.sort((a, b) => b.score - a.score);
    const rank = top.indexOf(e) + 1;
    await this.ctx.storage.put(key, top.slice(0, KEEP));
    return Response.json({ rank: rank <= KEEP ? rank : 0 });
  }
}
