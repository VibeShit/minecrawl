// Client-side mirror of what the server tells us. Rendering reads from here; net.ts writes to it.
import type { ModifierId, PickupKind } from '../shared/content';
import type {
  BombView, Difficulty, EnemyView, HudInfo, LobbyPlayer, Phase, PickupView, PlayerInfo, PlayerTick, ProjectileView, ServerMsg, ShopOffer, TelegraphView,
} from '../shared/protocol';

export interface Smooth { rx: number; ry: number; hitAt: number }

export class ClientState {
  you = '';
  code = '';
  phase: Phase = 'lobby';
  host = '';
  isPublic = true;
  difficulty: Difficulty = 'normal';
  daily = false;
  lobby: LobbyPlayer[] = [];
  party = new Map<string, PlayerInfo>();

  floorNum = 0;
  act = 0;
  w = 0;
  h = 0;
  cells: string[] = [];
  flags = new Int8Array(0);
  marks = new Uint8Array(0);
  mods: ModifierId[] = [];
  boss = false;
  seed = 0;
  pickups = new Map<number, PickupView>();
  players = new Map<string, PlayerTick & Smooth>();
  enemies = new Map<number, EnemyView & Smooth>();
  projectiles: ProjectileView[] = [];
  bombs: BombView[] = [];
  telegraphs: TelegraphView[] = [];
  sense: [number, PickupKind | 'enemy'][] = [];
  hud: HudInfo = { wraithIn: 0, dark: 0, rush: 0, onStairs: 0, needed: 0, descendIn: 0 };
  serverNow = 0;
  tickAt = 0;
  revealedAt = new Map<number, number>();

  camp: Extract<ServerMsg, { t: 'camp' }> | null = null;
  offers: ShopOffer[] = [];
  over: Extract<ServerMsg, { t: 'over' }> | null = null;

  me(): (PlayerTick & Smooth) | undefined {
    return this.players.get(this.you);
  }
  meInfo(): PlayerInfo | undefined {
    return this.party.get(this.you);
  }
  idx(x: number, y: number): number {
    return y * this.w + x;
  }
  inb(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  applyFloor(m: Extract<ServerMsg, { t: 'floor' }>): void {
    this.phase = 'floor';
    this.floorNum = m.floor;
    this.act = m.act;
    this.w = m.w;
    this.h = m.h;
    this.cells = m.cells.split('');
    this.flags = new Int8Array(m.w * m.h).fill(-1);
    for (const [i, s] of m.flags) this.flags[i] = s;
    this.marks = new Uint8Array(m.w * m.h);
    for (const i of m.marks) this.marks[i] = 1;
    this.mods = m.mods;
    this.boss = m.boss;
    this.seed = m.seed;
    this.pickups = new Map(m.pickups.map((p) => [p.id, p]));
    this.enemies.clear();
    this.players.clear();
    this.projectiles = [];
    this.bombs = [];
    this.telegraphs = [];
    this.sense = [];
    this.revealedAt.clear();
    this.hud = { wraithIn: 0, dark: 0, rush: 0, onStairs: 0, needed: 0, descendIn: 0, stairs: m.stairs };
  }

  applyTick(m: Extract<ServerMsg, { t: 'tick' }>, now: number): void {
    this.serverNow = m.now;
    this.tickAt = now;
    this.hud = m.hud;
    const seenP = new Set<string>();
    for (const p of m.p) {
      seenP.add(p.id);
      const old = this.players.get(p.id);
      const jump = !old || Math.abs(old.rx - p.x) > 3 || Math.abs(old.ry - p.y) > 3;
      this.players.set(p.id, { ...p, rx: jump ? p.x : old!.rx, ry: jump ? p.y : old!.ry, hitAt: old?.hitAt ?? 0 });
    }
    for (const id of [...this.players.keys()]) if (!seenP.has(id)) this.players.delete(id);
    const seenE = new Set<number>();
    for (const e of m.e) {
      seenE.add(e.id);
      const old = this.enemies.get(e.id);
      const jump = !old || Math.abs(old.rx - e.x) > 3 || Math.abs(old.ry - e.y) > 3;
      this.enemies.set(e.id, { ...e, rx: jump ? e.x : old!.rx, ry: jump ? e.y : old!.ry, hitAt: old?.hitAt ?? 0 });
    }
    for (const id of [...this.enemies.keys()]) if (!seenE.has(id)) this.enemies.delete(id);
    this.projectiles = m.pr;
    this.bombs = m.b;
    this.telegraphs = m.tg;
    if (m.cells) {
      // ripple outward from the first uncovered tile of this batch
      const o = m.cells[0][0];
      const ox = o % this.w, oy = Math.floor(o / this.w);
      for (const [i, c] of m.cells) {
        const d = Math.hypot((i % this.w) - ox, Math.floor(i / this.w) - oy);
        if (this.cells[i] === 'h' && c !== 'h') this.revealedAt.set(i, now + Math.min(d * 22, 500));
        this.cells[i] = c;
      }
    }
    if (m.flags) for (const [i, s] of m.flags) this.flags[i] = s;
    if (m.marks) for (const i of m.marks) this.marks[i] = 1;
    if (m.padd) for (const p of m.padd) this.pickups.set(p.id, p);
    if (m.pdel) for (const id of m.pdel) this.pickups.delete(id);
    this.sense = m.sense ?? [];
  }
}

export const state = new ClientState();
