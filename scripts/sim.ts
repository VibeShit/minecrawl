// Headless simulation: bots play the pure Game for many ticks to catch crashes and balance issues.
// Usage: npm run sim -- [runs=3] [players=3] [seconds=900]
import { Game } from '../src/server/game/game';
import { TICK_MS } from '../src/shared/constants';
import type { ClassId } from '../src/shared/content';
import type { ServerMsg } from '../src/shared/protocol';
import { HIDDEN } from '../src/server/game/floor';

const [runs = 3, players = 3, seconds = 900] = process.argv.slice(2).map(Number);
const classes: ClassId[] = ['knight', 'rogue', 'sapper', 'seer', 'cleric'];
let failures = 0;

for (let r = 0; r < runs; r++) {
  const g = new Game();
  const ids: string[] = [];
  for (let k = 0; k < players; k++) ids.push(g.join(`Bot${k}`, undefined, classes[(r + k) % classes.length]).player!.id);
  g.handle(ids[0], { t: 'start' });
  let now = 1000, maxFloor = 0, over: Extract<ServerMsg, { t: 'over' }> | null = null;
  const modals = new Map<string, number>();
  const dmgLog: Record<string, number> = {};
  const orig = g.damagePlayer.bind(g);
  const origExplode = g.explode.bind(g);
  let blastKind = '';
  g.explode = (x, y, r, o) => {
    blastKind = o.kind;
    origExplode(x, y, r, o);
    blastKind = '';
  };
  g.damagePlayer = (p, dmg, src, explosion) => {
    const key = src ? src.kind : explosion ? blastKind || 'telegraph' : 'projectile';
    const before = p.hp + p.shield;
    orig(p, dmg, src, explosion);
    dmgLog[key] = (dmgLog[key] ?? 0) + before - p.hp - p.shield;
  };
  try {
    for (let t = 0; t < (seconds * 1000) / TICK_MS && !over; t++) {
      now += TICK_MS;
      g.tick(now);
      for (const { to, msg } of g.drain()) {
        if (msg.t === 'modal' && to) modals.set(to, msg.id);
        if (msg.t === 'over') over = msg;
      }
      maxFloor = Math.max(maxFloor, g.floorNum);
      if (t % 4) continue;
      for (const id of ids) {
        const p = g.players.get(id)!;
        if (modals.has(id)) {
          g.handle(id, { t: 'choose', id: modals.get(id)!, opt: Math.floor(Math.random() * 2) });
          modals.delete(id);
        }
        if (g.phase === 'camp') {
          if (g.shop.length) g.handle(id, { t: 'buy', offer: g.shop[Math.floor(Math.random() * g.shop.length)].id });
          g.handle(id, { t: 'campReady', v: true });
          continue;
        }
        if (g.phase !== 'floor' || !g.floor || p.intent) continue;
        const f = g.floor;
        const down = [...g.players.values()].find((q) => q.downed && !p.downed);
        if (down) {
          g.handle(id, { t: 'act', x: down.x, y: down.y });
          continue;
        }
        // prefer: stairs if open, attack enemies nearby, dig frontier cells, sometimes abilities/items
        if (f.stairsOpen && Math.random() < 0.3) {
          g.handle(id, { t: 'act', x: f.x(f.stairs), y: f.y(f.stairs) });
          continue;
        }
        const enemy = [...g.enemies.values()].find((e) => Math.abs(e.x - p.x) + Math.abs(e.y - p.y) < 4 && !e.burrowed);
        if (enemy && Math.random() < 0.7) {
          g.handle(id, { t: 'act', x: enemy.x, y: enemy.y });
          continue;
        }
        const roll = Math.random();
        if (roll < 0.05) g.handle(id, { t: 'ability', x: p.x + 1, y: p.y });
        else if (roll < 0.07) g.handle(id, { t: 'item', id: 'bomb', x: Math.min(f.w - 1, p.x + 4), y: p.y });
        else if (roll < 0.08) g.handle(id, { t: 'item', id: 'potion', x: p.x, y: p.y });
        else if (roll < 0.09) g.handle(id, { t: 'item', id: 'scroll', x: p.x, y: p.y });
        // cheat-y bot: dig safe frontier cells most of the time so runs progress
        const frontier: number[] = [];
        for (let i = 0; i < f.n; i++) if (f.state[i] === HIDDEN && !f.mark[i] && f.nb[i].some((j) => f.state[j] !== HIDDEN)) frontier.push(i);
        if (!frontier.length) continue;
        const safe = frontier.filter((i) => !f.mine[i]);
        if (!safe.length) continue;
        const pool = Math.random() < 0.998 ? safe : frontier;
        pool.sort((a, b) => Math.hypot(f.x(a) - p.x, f.y(a) - p.y) - Math.hypot(f.x(b) - p.x, f.y(b) - p.y));
        const i = pool[Math.floor(Math.random() * Math.min(3, pool.length))];
        if (Math.random() < 0.05 && f.mine[i]) g.handle(id, { t: 'flag', x: f.x(i), y: f.y(i) });
        else g.handle(id, { t: 'act', x: f.x(i), y: f.y(i) });
      }
    }
    await new Promise((res) => setTimeout(res, 0));
    console.log(`run ${r}: floor ${maxFloor}, phase ${g.phase}, ${over ? (over.victory ? 'VICTORY' : 'defeat') + ' score ' + over.score : 'timeout'}, gold ${g.totalGold}, kills ${g.totalKills}, dmg ${JSON.stringify(dmgLog)}`);
  } catch (err) {
    failures++;
    console.error(`run ${r} crashed on floor ${g.floorNum}:`, err);
  }
}
process.exit(failures ? 1 : 0);
