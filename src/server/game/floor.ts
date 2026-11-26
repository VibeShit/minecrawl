// Floor grid: mines, numbers, reveal state, flags, hidden contents, and generation.
import type { EnemyKind, ModifierId, PickupKind, ShrineId } from '../../shared/content';
import { SHRINES } from '../../shared/content';
import { Rng } from '../../shared/rng';
import type { Hidden } from './types';

export const HIDDEN = 0, REVEALED = 1, CRATER = 2;

const D8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const;

export class Floor {
  readonly n: number;
  readonly mine: Uint8Array;
  readonly num: Uint8Array;
  readonly state: Uint8Array;
  readonly flag: Int8Array;
  readonly mark: Uint8Array;
  readonly content: (Hidden | undefined)[];
  readonly nb: Int32Array[];
  spawn = 0;
  stairs = -1;
  stairsOpen = false;
  stairsKnown = false;
  safeLeft = 0;

  constructor(readonly w: number, readonly h: number) {
    this.n = w * h;
    this.mine = new Uint8Array(this.n);
    this.num = new Uint8Array(this.n);
    this.state = new Uint8Array(this.n);
    this.flag = new Int8Array(this.n).fill(-1);
    this.mark = new Uint8Array(this.n);
    this.content = new Array(this.n);
    this.nb = [];
    for (let i = 0; i < this.n; i++) {
      const x = i % w, y = (i / w) | 0;
      const list: number[] = [];
      for (const [dx, dy] of D8) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h) list.push(ny * w + nx);
      }
      this.nb.push(Int32Array.from(list));
    }
  }

  idx(x: number, y: number): number {
    return y * this.w + x;
  }
  x(i: number): number {
    return i % this.w;
  }
  y(i: number): number {
    return (i / this.w) | 0;
  }
  inb(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }
  passable(i: number): boolean {
    return this.state[i] !== HIDDEN;
  }
  /** Known mines around a cell: flags, truth marks and craters. */
  knownAround(i: number): number {
    let c = 0;
    for (const j of this.nb[i]) if (this.state[j] === CRATER || (this.state[j] === HIDDEN && (this.flag[j] >= 0 || this.mark[j]))) c++;
    return c;
  }
  code(i: number): string {
    if (this.state[i] === CRATER) return 'x';
    if (this.state[i] === REVEALED) return String(this.num[i]);
    return 'h';
  }
  encode(): string {
    let s = '';
    for (let i = 0; i < this.n; i++) s += this.code(i);
    return s;
  }
  computeNumbers(): void {
    this.safeLeft = 0;
    for (let i = 0; i < this.n; i++) {
      let c = 0;
      for (const j of this.nb[i]) c += this.mine[j];
      this.num[i] = c;
      if (!this.mine[i]) this.safeLeft++;
    }
  }
  /** Reveal a safe cell, flooding through zeros. Returns newly revealed cells. */
  flood(start: number): number[] {
    const out: number[] = [];
    if (this.mine[start] || this.state[start] !== HIDDEN) return out;
    const stack = [start];
    this.state[start] = REVEALED;
    while (stack.length) {
      const i = stack.pop()!;
      out.push(i);
      this.safeLeft--;
      if (this.num[i] !== 0) continue;
      for (const j of this.nb[i]) {
        if (this.state[j] !== HIDDEN || this.mine[j]) continue;
        this.state[j] = REVEALED;
        stack.push(j);
      }
    }
    return out;
  }
}

export interface GenParams {
  floor: number;
  act: number;
  players: number;
  seed: number;
  mods: ModifierId[];
  boss: boolean;
  density: number;
  enemyMul: number;
}

const ENEMY_POOLS: [EnemyKind, number][][] = [
  [['slime', 5], ['bat', 3], ['skeleton', 2], ['mole', 1]],
  [['slime', 2], ['bat', 3], ['skeleton', 3], ['mole', 2], ['goblin', 2], ['spider', 3], ['golem', 2]],
  [['bat', 2], ['skeleton', 3], ['mole', 2], ['goblin', 3], ['spider', 3], ['golem', 3]],
];

export function enemyPool(act: number): [EnemyKind, number][] {
  return ENEMY_POOLS[act];
}

export function generateFloor(p: GenParams): { floor: Floor; boss: { x: number; y: number } | null } {
  const rng = new Rng(p.seed);
  const scale = 1 + 0.18 * (p.players - 1);
  const w = Math.min(44, Math.round((18 + p.floor * 1.8) * Math.sqrt(scale)));
  const h = Math.min(30, Math.round((12 + p.floor * 1.1) * Math.sqrt(scale)));
  let density = Math.min(0.21, 0.125 + p.floor * 0.006) * p.density;
  if (p.mods.includes('dense')) density *= 1.25;
  if (p.boss) density *= 1.3;
  density = Math.min(density, 0.22);

  const sx = rng.range(2, Math.max(2, Math.floor(w * 0.25)));
  const sy = rng.range(2, h - 3);
  const bx = Math.floor(w * 0.6), by = Math.floor(h / 2);
  const reserved = (x: number, y: number) =>
    (Math.abs(x - sx) <= 2 && Math.abs(y - sy) <= 2) || (p.boss && Math.abs(x - bx) <= 3 && Math.abs(y - by) <= 3);

  let best: Floor | null = null;
  let bestScore = -1;
  const deadline = Date.now() + 250;
  for (let attempt = 0; attempt < 60; attempt++) {
    const f = new Floor(w, h);
    const cand: number[] = [];
    for (let i = 0; i < f.n; i++) if (!reserved(f.x(i), f.y(i))) cand.push(i);
    rng.shuffle(cand);
    const mines = Math.round(f.n * density);
    for (let k = 0; k < mines && k < cand.length; k++) f.mine[cand[k]] = 1;
    f.computeNumbers();
    f.spawn = f.idx(sx, sy);
    const score = solvableFraction(f, p.boss ? [f.spawn, f.idx(bx, by)] : [f.spawn]);
    if (score > bestScore) {
      best = f;
      bestScore = score;
    }
    if (score >= 1 || Date.now() > deadline) break;
  }
  const f = best!;
  f.flood(f.spawn);
  if (p.boss) f.flood(f.idx(bx, by));

  // Place hidden content on safe, still-hidden cells.
  const free: number[] = [];
  for (let i = 0; i < f.n; i++) if (!f.mine[i] && f.state[i] === HIDDEN) free.push(i);
  rng.shuffle(free);
  const dist = (i: number) => Math.hypot(f.x(i) - sx, f.y(i) - sy);
  if (!p.boss) {
    // stairs: a far cell
    const far = [...free].sort((a, b) => dist(b) - dist(a));
    const pickFrom = far.slice(0, Math.max(1, Math.floor(far.length * 0.15)));
    f.stairs = rng.pick(pickFrom);
    f.content[f.stairs] = { k: 'stairs' };
  }
  const take = (): number | undefined => {
    while (free.length) {
      const i = free.pop()!;
      if (!f.content[i]) return i;
    }
    return undefined;
  };
  const put = (h: Hidden) => {
    const i = take();
    if (i !== undefined) f.content[i] = h;
  };
  const goldMul = (p.mods.includes('treasure') ? 2 : 1) * (p.mods.includes('dense') ? 1.5 : 1);
  const golds = Math.round(f.n * 0.028 * goldMul);
  for (let k = 0; k < golds; k++) put({ k: 'pickup', kind: 'gold', value: rng.range(1, 3) + Math.floor(p.floor / 3) });
  const pk = (kind: PickupKind, n: number) => {
    for (let k = 0; k < n; k++) put({ k: 'pickup', kind, value: 1 });
  };
  pk('potion', rng.range(1, 2) + (p.players > 2 ? 1 : 0));
  pk('bomb', rng.range(1, 2));
  pk('scroll', rng.chance(0.5) ? 1 : 0);
  pk('heart', rng.chance(0.12) ? 1 : 0);
  const chests = 1 + (rng.chance(0.35) ? 1 : 0) + (p.players > 3 ? 1 : 0);
  for (let k = 0; k < chests; k++) {
    if (p.floor >= 3 && rng.chance(0.2)) put({ k: 'enemy', kind: 'mimic' });
    else pk('chest', 1);
  }
  const shrines = p.boss ? 0 : (rng.chance(0.85) ? 1 : 0) + (rng.chance(0.3) ? 1 : 0);
  const shrineIds = rng.shuffle(Object.keys(SHRINES) as ShrineId[]);
  for (let k = 0; k < shrines; k++) put({ k: 'pickup', kind: 'shrine', value: 0, shrine: shrineIds[k] });

  const enemies = Math.round((3 + p.floor * 1.15) * (1 + 0.35 * (p.players - 1)) * p.enemyMul * (p.mods.includes('infested') ? 2 : 1) * (p.boss ? 0.4 : 1));
  const pool = enemyPool(p.act);
  for (let k = 0; k < enemies; k++) {
    // keep monsters away from the spawn
    const i = take();
    if (i === undefined) break;
    if (dist(i) < 5) continue;
    f.content[i] = { k: 'enemy', kind: rng.weighted(pool) };
  }
  return { floor: f, boss: p.boss ? { x: bx, y: by } : null };
}

/** Fraction of safe cells a simple deterministic solver can reach from the given openings. */
export function solvableFraction(src: Floor, openings: number[]): number {
  const n = src.n;
  const rev = new Uint8Array(n);
  const known = new Uint8Array(n);
  let safeTotal = 0;
  for (let i = 0; i < n; i++) if (!src.mine[i]) safeTotal++;
  let revealed = 0;
  const open = (s: number) => {
    if (rev[s] || src.mine[s]) return;
    const st = [s];
    rev[s] = 1;
    while (st.length) {
      const i = st.pop()!;
      revealed++;
      if (src.num[i]) continue;
      for (const j of src.nb[i]) if (!rev[j] && !src.mine[j]) { rev[j] = 1; st.push(j); }
    }
  };
  for (const o of openings) open(o);
  let changed = true;
  while (changed) {
    changed = false;
    const cons: { cells: number[]; m: number }[] = [];
    for (let i = 0; i < n; i++) {
      if (!rev[i] || !src.num[i]) continue;
      const cells: number[] = [];
      let m = src.num[i];
      for (const j of src.nb[i]) {
        if (rev[j]) continue;
        if (known[j]) m--;
        else cells.push(j);
      }
      if (!cells.length) continue;
      if (m === 0) {
        for (const j of cells) open(j);
        changed = true;
      } else if (m === cells.length) {
        for (const j of cells) known[j] = 1;
        changed = true;
      } else cons.push({ cells, m });
    }
    if (changed) continue;
    // subset rule between overlapping constraints
    const byCell = new Map<number, number[]>();
    cons.forEach((c, ci) => c.cells.forEach((j) => (byCell.get(j) ?? byCell.set(j, []).get(j)!).push(ci)));
    for (let a = 0; a < cons.length && !changed; a++) {
      const A = cons[a];
      const seen = new Set<number>();
      for (const j of A.cells) for (const b of byCell.get(j)!) seen.add(b);
      for (const b of seen) {
        if (b === a) continue;
        const B = cons[b];
        if (B.cells.length <= A.cells.length) continue;
        if (!A.cells.every((c) => B.cells.includes(c))) continue;
        const diff = B.cells.filter((c) => !A.cells.includes(c));
        const dm = B.m - A.m;
        if (dm === 0) {
          for (const j of diff) if (!rev[j]) open(j);
          changed = true;
          break;
        }
        if (dm === diff.length) {
          for (const j of diff) known[j] = 1;
          changed = true;
          break;
        }
      }
    }
  }
  return revealed / safeTotal;
}
