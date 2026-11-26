// Monster spawning and AI. Ground monsters walk only on uncovered tiles; flyers, burrowers and wraiths ignore that.
import { WINDUP_MS } from '../../shared/constants';
import { ENEMIES } from '../../shared/content';
import type { EnemyKind } from '../../shared/content';
import { HIDDEN } from './floor';
import type { Game } from './game';
import type { Enemy, Player } from './types';

export function spawnEnemy(g: Game, kind: EnemyKind, x: number, y: number, awake: boolean, summoned = false): Enemy {
  const def = ENEMIES[kind];
  const scale = def.boss ? 1 + 0.3 * (g.activePlayers().length - 1) : 1 + 0.12 * Math.floor((g.floorNum - 1) / 4);
  const hp = Math.round(def.hp * scale);
  const e: Enemy = {
    id: g.id(), kind, x, y, hp, maxHp: hp, nextStepAt: g.now + 400, nextAtkAt: g.now + 600, windupUntil: 0, windupTarget: null,
    asleep: !awake, wakeAt: awake ? 0 : g.now + 700, burrowed: false, surfaceUntil: 0, enraged: false, timers: {}, summoned,
  };
  if (def.boss) e.timers = { summon: g.now + 4000, special: g.now + 6000, tele: g.now + 9000, dark: g.now + 15000 };
  g.enemies.set(e.id, e);
  return e;
}

/** Multi-source BFS distance from living players over uncovered tiles (-1 = unreachable). */
export function distanceField(g: Game): Int32Array {
  const f = g.floor!;
  const d = new Int32Array(f.n).fill(-1);
  const q: number[] = [];
  for (const p of g.alivePlayers()) {
    const i = f.idx(p.x, p.y);
    if (d[i] === 0) continue;
    d[i] = 0;
    q.push(i);
  }
  for (let h = 0; h < q.length; h++) {
    const i = q[h];
    for (const j of f.nb[i]) {
      if (d[j] !== -1 || !f.passable(j)) continue;
      d[j] = d[i] + 1;
      q.push(j);
    }
  }
  return d;
}

const cheb = (ax: number, ay: number, bx: number, by: number) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

function nearest(g: Game, e: Enemy): Player | null {
  let best: Player | null = null, bd = Infinity;
  for (const p of g.alivePlayers()) {
    const d = cheb(p.x, p.y, e.x, e.y);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

export function tickEnemies(g: Game): void {
  if (!g.enemies.size) return;
  const f = g.floor!;
  const dist = distanceField(g);
  const occupied = new Set<number>();
  for (const e of g.enemies.values()) if (!e.burrowed) occupied.add(f.idx(e.x, e.y));
  const playerCells = new Set(g.alivePlayers().map((p) => f.idx(p.x, p.y)));
  const free = (i: number) => !occupied.has(i) && !playerCells.has(i);
  const move = (e: Enemy, i: number) => {
    occupied.delete(f.idx(e.x, e.y));
    e.x = f.x(i);
    e.y = f.y(i);
    if (!e.burrowed) occupied.add(i);
  };
  const stepMul = (e: Enemy) => (g.mods.includes('haste') ? 0.8 : 1) * (e.enraged ? 0.75 : 1);

  for (const e of [...g.enemies.values()]) {
    if (!g.enemies.has(e.id)) continue;
    const def = ENEMIES[e.kind];
    const target = nearest(g, e);
    if (e.asleep) {
      if (e.wakeAt !== Infinity && g.now >= e.wakeAt) e.asleep = false;
      else if (e.kind === 'mimic' && target && cheb(target.x, target.y, e.x, e.y) <= 1) {
        e.asleep = false;
        e.nextAtkAt = g.now + 300;
        g.emit({ t: 'text', x: e.x, y: e.y, s: 'Mimic!', c: '#ff7070' });
        g.emit({ t: 'sfx', s: 'roar', x: e.x, y: e.y });
      } else if (def.boss && target && cheb(target.x, target.y, e.x, e.y) <= 5) g.wakeBoss(e);
      else continue;
    }
    if (!target) continue;
    if (def.boss && !e.enraged && e.hp <= e.maxHp / 2) {
      e.enraged = true;
      g.broadcast({ t: 'toast', text: `${def.name} is enraged!`, kind: 'bad' });
      g.emit({ t: 'sfx', s: 'roar' });
    }

    // resolve pending wind-up
    if (e.windupUntil) {
      if (g.now < e.windupUntil) continue;
      e.windupUntil = 0;
      e.nextAtkAt = g.now + def.atkMs * (e.enraged ? 0.75 : 1);
      resolveAttack(g, e);
      continue;
    }
    if (def.boss) bossAbilities(g, e, target);
    if (!g.enemies.has(e.id)) continue;

    const d = cheb(target.x, target.y, e.x, e.y);
    const here = f.idx(e.x, e.y);

    // melee range attack start (moles must surface first)
    const melee = e.kind !== 'skeleton' && e.kind !== 'goblin' && e.kind !== 'eye';
    if (melee && d <= 1 && g.now >= e.nextAtkAt && !(e.kind === 'mole' && e.burrowed)) {
      e.windupUntil = g.now + WINDUP_MS + (def.boss ? 150 : 0);
      e.windupTarget = target.id;
      continue;
    }
    if (e.kind === 'skeleton' && g.now >= e.nextAtkAt && d <= 7 && aligned(g, e, target)) {
      e.windupUntil = g.now + 500;
      e.windupTarget = target.id;
      continue;
    }
    if (e.kind === 'goblin' && g.now >= e.nextAtkAt && d <= 6 && d >= 2) {
      e.windupUntil = g.now + 450;
      e.windupTarget = target.id;
      continue;
    }

    if (g.now < e.nextStepAt) continue;
    e.nextStepAt = g.now + def.stepMs * stepMul(e);

    if (e.kind === 'mole') {
      moleStep(g, e, target, free, move);
      continue;
    }
    if (def.flying || def.phase) {
      if (d <= 1 && def.kind !== 'eye') continue;
      if (e.kind === 'eye' && d <= 3) continue;
      const jitter = e.kind === 'bat' ? 0.35 : e.kind === 'queen' ? 0.2 : 0;
      const opts = [...f.nb[here]].filter((j) => free(j));
      if (!opts.length) continue;
      let pick: number;
      if (g.rng.chance(jitter)) pick = g.rng.pick(opts);
      else pick = opts.reduce((a, b) => (dd(f, b, target) < dd(f, a, target) ? b : a));
      if (dd(f, pick, target) <= dd(f, here, target) || jitter) move(e, pick);
      continue;
    }
    // ground: kite or chase along distance field
    const kite = (e.kind === 'skeleton' && d <= 2) || (e.kind === 'goblin' && d <= 2);
    const opts = [...f.nb[here]].filter((j) => f.passable(j) && free(j) && dist[j] >= 0);
    if (dist[here] < 0 || dist[here] > 16) {
      if (opts.length && g.rng.chance(0.4)) move(e, g.rng.pick(opts));
      continue;
    }
    if (!opts.length) continue;
    if (kite) {
      const best = opts.reduce((a, b) => (dist[b] > dist[a] ? b : a));
      if (dist[best] > dist[here]) move(e, best);
      continue;
    }
    if ((e.kind === 'skeleton' || e.kind === 'goblin') && d <= 4) {
      // try to line up a shot
      const al = opts.find((j) => lineClear(g, f.x(j), f.y(j), target.x, target.y));
      if (al !== undefined && e.kind === 'skeleton') move(e, al);
      continue;
    }
    const best = opts.reduce((a, b) => (dist[b] < dist[a] || (dist[b] === dist[a] && dd(f, b, target) < dd(f, a, target)) ? b : a));
    if (dist[best] < dist[here]) move(e, best);
  }
}

function dd(f: NonNullable<Game['floor']>, i: number, p: Player): number {
  return Math.hypot(f.x(i) - p.x, f.y(i) - p.y);
}

function moleStep(g: Game, e: Enemy, target: Player, free: (i: number) => boolean, move: (e: Enemy, i: number) => void): void {
  const f = g.floor!;
  const here = f.idx(e.x, e.y);
  if (!e.burrowed) {
    if (g.now > e.surfaceUntil) {
      e.burrowed = true;
      g.emit({ t: 'dig', x: e.x, y: e.y, n: 1 });
    }
    return;
  }
  const d = cheb(target.x, target.y, e.x, e.y);
  if (d <= 1 && f.state[here] !== HIDDEN && free(here)) {
    e.burrowed = false;
    e.surfaceUntil = g.now + 2200;
    e.nextAtkAt = Math.max(e.nextAtkAt, g.now + 250);
    g.emit({ t: 'dig', x: e.x, y: e.y, n: 3 });
    return;
  }
  const opts = [...f.nb[here]].filter((j) => !g.alivePlayers().some((p) => f.idx(p.x, p.y) === j));
  if (!opts.length) return;
  const score = (j: number) => dd(f, j, target) + (cheb(f.x(j), f.y(j), target.x, target.y) <= 1 && f.state[j] !== HIDDEN ? -2 : 0);
  move(e, opts.reduce((a, b) => (score(b) < score(a) ? b : a)));
}

function aligned(g: Game, e: Enemy, t: Player): boolean {
  const dx = t.x - e.x, dy = t.y - e.y;
  if (!(dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy))) return false;
  return lineClear(g, e.x, e.y, t.x, t.y);
}

function lineClear(g: Game, x0: number, y0: number, x1: number, y1: number): boolean {
  const f = g.floor!;
  const dx = x1 - x0, dy = y1 - y0;
  if (!(dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy))) return false;
  const n = Math.max(Math.abs(dx), Math.abs(dy));
  const sx = Math.sign(dx), sy = Math.sign(dy);
  for (let k = 1; k < n; k++) if (f.state[f.idx(x0 + sx * k, y0 + sy * k)] === HIDDEN) return false;
  return true;
}

function resolveAttack(g: Game, e: Enemy): void {
  const t = e.windupTarget ? g.players.get(e.windupTarget) : null;
  e.windupTarget = null;
  const def = ENEMIES[e.kind];
  if (!t || t.downed) return;
  if (e.kind === 'skeleton') {
    const dx = Math.sign(t.x - e.x), dy = Math.sign(t.y - e.y);
    const len = Math.hypot(dx, dy) || 1;
    g.projectiles.push({ id: g.id(), x: e.x, y: e.y, dx: dx / len, dy: dy / len, speed: 11, dmg: def.dmg, kind: 'arrow' });
    g.emit({ t: 'sfx', s: 'shoot', x: e.x, y: e.y });
    return;
  }
  if (e.kind === 'goblin') {
    g.bombs.push({ id: g.id(), x: t.x, y: t.y, at: g.now + 1500, radius: 1, owner: null, dmgP: def.dmg, friendly: false });
    g.emit({ t: 'sfx', s: 'throw', x: e.x, y: e.y });
    return;
  }
  if (e.kind === 'golem') {
    g.emit({ t: 'boom', x: e.x, y: e.y, r: 1 });
    for (const p of g.alivePlayers()) if (cheb(p.x, p.y, e.x, e.y) <= 1) g.damagePlayer(p, def.dmg, e);
    return;
  }
  if (cheb(t.x, t.y, e.x, e.y) > 1) return;
  g.emit({ t: 'swing', x: e.x, y: e.y, tx: t.x, ty: t.y, c: '#ff4d4d' });
  g.damagePlayer(t, def.dmg, e);
  if (e.kind === 'mole') e.surfaceUntil = Math.min(e.surfaceUntil, g.now + 500);
}

function nearbyFree(g: Game, x: number, y: number, r: number, n: number, allowHidden = false): number[] {
  const f = g.floor!;
  const out: number[] = [];
  const taken = new Set<number>();
  for (const e of g.enemies.values()) taken.add(f.idx(e.x, e.y));
  for (const p of g.alivePlayers()) taken.add(f.idx(p.x, p.y));
  for (let k = 0; k < 40 && out.length < n; k++) {
    const nx = x + g.rng.range(-r, r), ny = y + g.rng.range(-r, r);
    if (!f.inb(nx, ny)) continue;
    const i = f.idx(nx, ny);
    if (taken.has(i) || (!allowHidden && !f.passable(i))) continue;
    taken.add(i);
    out.push(i);
  }
  return out;
}

export function summonAround(g: Game, kind: EnemyKind, x: number, y: number, n: number, r = 3): void {
  const f = g.floor!;
  const flying = ENEMIES[kind].flying || ENEMIES[kind].phase;
  for (const i of nearbyFree(g, x, y, r, n, !!flying)) {
    const s = spawnEnemy(g, kind, f.x(i), f.y(i), true, true);
    s.nextAtkAt = g.now + 900;
    g.emit({ t: 'aura', x: s.x, y: s.y, r: 0.6, c: '#ff5a6e' });
  }
}

function bossAbilities(g: Game, e: Enemy, target: Player): void {
  const f = g.floor!;
  const T = e.timers;
  const rage = e.enraged ? 0.7 : 1;
  const minions = [...g.enemies.values()].filter((m) => m.summoned).length;
  if (e.kind === 'king') {
    if (g.now >= T.summon) {
      T.summon = g.now + 7000 * rage;
      if (minions < 6) summonAround(g, 'slime', e.x, e.y, e.enraged ? 3 : 2);
    }
    if (g.now >= T.special) {
      T.special = g.now + 8000 * rage;
      const cells: number[] = [];
      for (let y = e.y - 2; y <= e.y + 2; y++) for (let x = e.x - 2; x <= e.x + 2; x++) if (f.inb(x, y)) cells.push(f.idx(x, y));
      g.telegraphs.push({ id: g.id(), cells, at: g.now + 1300, start: g.now, dmg: 2, kind: 'slam' });
      e.nextStepAt = g.now + 1500;
    }
  }
  if (e.kind === 'queen') {
    if (g.now >= T.summon) {
      T.summon = g.now + 5500 * rage;
      if (minions < 8) summonAround(g, 'bat', e.x, e.y, e.enraged ? 3 : 2);
    }
    if (g.now >= T.special) {
      T.special = g.now + 6000 * rage;
      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2 + (e.enraged ? Math.PI / 8 : 0);
        g.projectiles.push({ id: g.id(), x: e.x, y: e.y, dx: Math.cos(ang), dy: Math.sin(ang), speed: 6.5, dmg: 1, kind: 'sting' });
      }
      g.emit({ t: 'sfx', s: 'shoot', x: e.x, y: e.y });
    }
  }
  if (e.kind === 'eye') {
    if (g.now >= T.special) {
      T.special = g.now + 4500 * rage;
      const cells: number[] = [];
      for (let x = 0; x < f.w; x++) cells.push(f.idx(x, target.y));
      for (let y = 0; y < f.h; y++) if (y !== target.y) cells.push(f.idx(target.x, y));
      g.telegraphs.push({ id: g.id(), cells, at: g.now + 1150, start: g.now, dmg: 2, kind: 'laser' });
    }
    if (g.now >= T.summon) {
      T.summon = g.now + 14000 * rage;
      if ([...g.enemies.values()].filter((m) => m.kind === 'wraith').length < 2) summonAround(g, 'wraith', e.x, e.y, 1, 4);
    }
    if (g.now >= T.tele) {
      T.tele = g.now + 9000;
      const opts: number[] = [];
      for (let i = 0; i < f.n; i++) {
        if (!f.passable(i) || [...g.enemies.values()].some((o) => f.idx(o.x, o.y) === i)) continue;
        const md = Math.min(...g.alivePlayers().map((p) => cheb(p.x, p.y, f.x(i), f.y(i))));
        if (md >= 4 && md <= 9) opts.push(i);
      }
      if (opts.length) {
        const i = g.rng.pick(opts);
        g.emit({ t: 'blink', x: e.x, y: e.y, tx: f.x(i), ty: f.y(i) });
        e.x = f.x(i);
        e.y = f.y(i);
      }
    }
    if (e.enraged && g.now >= T.dark) {
      T.dark = g.now + 22000;
      g.darkUntil = g.now + 8000;
      g.broadcast({ t: 'toast', text: 'The Eye drowns the cavern in darkness!', kind: 'bad' });
    }
  }
}
