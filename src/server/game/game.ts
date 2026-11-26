// Authoritative game simulation. Pure TypeScript (no Cloudflare APIs) so it can run in scripts/sim.mjs.
import {
  BOSS_FLOORS, CAMP_TIMEOUT_MS, CHAT_MAX, DESCEND_COUNTDOWN_MS, FINAL_FLOOR, INVULN_MS, MAX_PLAYERS, NAME_MAX,
  PLAYER_COLORS, REVIVE_MS, TICK_MS, WRAITH_EVERY_MS, WRAITH_FIRST_MS, actOf,
} from '../../shared/constants';
import { CLASSES, ENEMIES, ITEMS, MODIFIERS, RELICS } from '../../shared/content';
import type { ClassId, EnemyKind, ItemId, ModifierId, PickupKind, RelicId } from '../../shared/content';
import type {
  ClientMsg, Difficulty, Fx, HudInfo, LobbyPlayer, Phase, PickupView, PlayerInfo, PlayerTick, RunStat, ServerMsg,
} from '../../shared/protocol';
import { ES_ASLEEP, ES_BURROWED, ES_ENRAGED, ES_WINDUP, PS_DOWNED, PS_EMPOWERED, PS_INVULN, PS_SPECTATOR, PS_STAIRS } from '../../shared/protocol';
import { Rng } from '../../shared/rng';
import { CRATER, Floor, HIDDEN, REVEALED, generateFloor } from './floor';
import { tickEnemies, spawnEnemy } from './enemies';
import { useAbility, useItem, openShrine, chooseShrine, rollRelics, scheduleFloorEvents, runFloorEvent, makeShopOffers, buyOffer } from './effects';
import type { Bomb, Enemy, Pickup, Player, Projectile, ScheduledEvent, ShopOfferS, Telegraph } from './types';

const DIFF: Record<Difficulty, { mineDmg: number; density: number; enemies: number; score: number; wraith: number }> = {
  casual: { mineDmg: 1, density: 0.85, enemies: 0.8, score: 0.5, wraith: 1.4 },
  normal: { mineDmg: 2, density: 1, enemies: 1, score: 1, wraith: 1 },
  brutal: { mineDmg: 3, density: 1.12, enemies: 1.3, score: 1.6, wraith: 0.75 },
};

export interface RunResult { victory: boolean; floor: number; score: number; seconds: number; names: string[]; classes: ClassId[]; difficulty: Difficulty; daily?: string }

export class Game {
  phase: Phase = 'lobby';
  cheats = false;
  cheated = false;
  players = new Map<string, Player>();
  host = '';
  isPublic = true;
  difficulty: Difficulty = 'normal';
  /** Daily challenge: floors and modifiers come from a seed shared by everyone on the same UTC day. */
  daily = false;
  dailyDate = '';
  private dailySeed = 0;
  rng = new Rng((Math.random() * 2 ** 32) >>> 0);
  now = 0;

  floorNum = 0;
  floor: Floor | null = null;
  floorStart = 0;
  mods: ModifierId[] = [];
  enemies = new Map<number, Enemy>();
  pickups = new Map<number, Pickup>();
  projectiles: Projectile[] = [];
  bombs: Bomb[] = [];
  telegraphs: Telegraph[] = [];
  events: ScheduledEvent[] = [];
  pendingBlasts: { at: number; x: number; y: number }[] = [];
  bossId = 0;
  darkUntil = 0;
  rushUntil = 0;
  nextWraithAt = 0;
  descendAt = 0;
  clearedBonus = false;
  overAt = 0;
  runStart = 0;
  totalGold = 0;
  totalKills = 0;

  shop: ShopOfferS[] = [];
  campEndsAt = 0;

  private nextId = 1;
  private out: { to: string | null; msg: ServerMsg }[] = [];
  private fx: Fx[] = [];
  private cellDelta = new Map<number, string>();
  private flagDelta = new Map<number, number>();
  private markDelta: number[] = [];
  private padd: PickupView[] = [];
  private pdel: number[] = [];
  private partyDirty = false;
  /** Sleeping mimics, sent to clients as fake chest pickups (id = -enemyId) so they can't be told apart. */
  private disguised = new Set<number>();
  onRunEnd: ((r: RunResult) => Promise<number>) | null = null;
  onLobbyChange: (() => void) | null = null;

  id(): number {
    return this.nextId++;
  }

  // ---------- messaging ----------
  send(to: string, msg: ServerMsg): void {
    this.out.push({ to, msg });
  }
  broadcast(msg: ServerMsg): void {
    this.out.push({ to: null, msg });
  }
  emit(f: Fx): void {
    this.fx.push(f);
  }
  toast(p: Player, text: string, kind: 'good' | 'bad' | 'info' = 'info'): void {
    this.send(p.id, { t: 'toast', text, kind });
  }
  drain(): { to: string | null; msg: ServerMsg }[] {
    const o = this.out;
    this.out = [];
    return o;
  }
  dirtyParty(): void {
    this.partyDirty = true;
  }

  // ---------- players ----------
  join(name: string, token: string | undefined, cls: ClassId | undefined): { player: Player | null; error?: string } {
    const cleanName = (name || 'Delver').replace(/[^\p{L}\p{N} _\-.!?']/gu, '').trim().slice(0, NAME_MAX) || 'Delver';
    if (token) {
      for (const p of this.players.values()) {
        if (p.token !== token) continue;
        p.connected = true;
        p.name = cleanName;
        if (!this.host || !this.players.get(this.host)?.connected) this.host = p.id;
        this.afterJoin(p);
        return { player: p };
      }
    }
    if (this.players.size >= MAX_PLAYERS) {
      // drop a disconnected player to make room
      const gone = [...this.players.values()].find((p) => !p.connected);
      if (!gone) return { player: null, error: 'Room is full' };
      this.players.delete(gone.id);
    }
    const used = new Set([...this.players.values()].map((p) => p.slot));
    let slot = 0;
    while (used.has(slot)) slot++;
    const p = this.newPlayer(cleanName, slot, cls && Object.hasOwn(CLASSES, cls) ? cls : 'knight');
    this.players.set(p.id, p);
    if (!this.host || !this.players.get(this.host)?.connected) this.host = p.id;
    if (this.phase === 'floor') p.spectator = true;
    if (this.phase === 'floor' && this.floor) {
      p.x = this.floor.x(this.floor.spawn);
      p.y = this.floor.y(this.floor.spawn);
      this.resetForRun(p);
    }
    if (this.phase === 'camp') this.resetForRun(p);
    this.afterJoin(p);
    return { player: p };
  }

  private afterJoin(p: Player): void {
    this.broadcast({ t: 'chat', name: '', color: '#888', text: `${p.name} joined.` });
    this.sendLobby();
    this.dirtyParty();
    if (this.phase === 'floor') {
      this.send(p.id, this.floorMsg());
      if (p.spectator) this.toast(p, 'You will join the party on the next floor. You can still flag and ping!', 'info');
    }
    if (this.phase === 'camp') this.sendCamp();
  }

  leave(id: string): void {
    const p = this.players.get(id);
    if (!p) return;
    p.connected = false;
    p.dir = null;
    p.intent = null;
    p.modal = null;
    if (this.phase === 'lobby') this.players.delete(id);
    if (this.host === id) {
      const next = [...this.players.values()].find((q) => q.connected);
      this.host = next ? next.id : '';
    }
    this.broadcast({ t: 'chat', name: '', color: '#888', text: `${p.name} left.` });
    this.sendLobby();
    this.dirtyParty();
    if (this.phase === 'camp') this.checkCampDone();
  }

  connectedCount(): number {
    let n = 0;
    for (const p of this.players.values()) if (p.connected) n++;
    return n;
  }

  private newPlayer(name: string, slot: number, cls: ClassId): Player {
    const p: Player = {
      id: crypto.randomUUID().slice(0, 8), token: crypto.randomUUID(), slot, name, cls, color: PLAYER_COLORS[slot % PLAYER_COLORS.length],
      connected: true, ready: false, campReady: false, spectator: false, x: 0, y: 0, hp: 1, maxHp: 1, shield: 0, shieldUntil: 0,
      nextStepAt: 0, nextAtkAt: 0, invulnUntil: 0, abilityReadyAt: 0, hasteFloor: false, dir: null, intent: null, downed: false,
      reviveMs: 0, phoenixUsed: false, charmUsed: false, empowered: false, gold: 0, items: { potion: 0, bomb: 0, scroll: 0 },
      relics: [], modal: null, nextWispAt: 0, nextSonarAt: 0, nextRegenAt: 0,
      stats: { gold: 0, kills: 0, digs: 0, mines: 0, flags: 0, downs: 0 },
    };
    return p;
  }

  private resetForRun(p: Player): void {
    const c = CLASSES[p.cls];
    p.maxHp = c.maxHp;
    p.hp = c.maxHp;
    p.shield = 0;
    p.gold = 0;
    p.items = { potion: 1, bomb: 1, scroll: 0 };
    p.relics = [];
    p.downed = false;
    p.phoenixUsed = false;
    p.modal = null;
    p.stats = { gold: 0, kills: 0, digs: 0, mines: 0, flags: 0, downs: 0 };
  }

  has(p: Player, r: RelicId): boolean {
    return p.relics.includes(r);
  }
  atk(p: Player): number {
    return CLASSES[p.cls].atk + (this.has(p, 'whetstone') ? 1 : 0) + (this.has(p, 'glass') ? 2 : 0);
  }
  stepMs(p: Player): number {
    let ms = CLASSES[p.cls].stepMs;
    if (this.has(p, 'boots')) ms *= 0.8;
    if (p.hasteFloor) ms *= 0.75;
    if (this.mods.includes('haste')) ms *= 0.8;
    return ms;
  }
  abilityCd(p: Player): number {
    return CLASSES[p.cls].ability.cooldownMs * (this.has(p, 'hourglass') ? 0.65 : 1);
  }
  activePlayers(): Player[] {
    return [...this.players.values()].filter((p) => !p.spectator && p.connected);
  }
  alivePlayers(): Player[] {
    return [...this.players.values()].filter((p) => !p.spectator && !p.downed);
  }
  addRelic(p: Player, r: RelicId): void {
    if (this.has(p, r)) return;
    p.relics.push(r);
    if (r === 'heart') {
      p.maxHp += 2;
      p.hp += 2;
    }
    if (r === 'glass') {
      p.maxHp = Math.max(1, p.maxHp - 2);
      p.hp = Math.min(p.hp, p.maxHp);
    }
    this.emit({ t: 'text', x: p.x, y: p.y, s: `${RELICS[r].icon} ${RELICS[r].name}`, c: '#ffe27a' });
    this.emit({ t: 'sfx', s: 'pickup', x: p.x, y: p.y });
    this.dirtyParty();
  }
  giveGold(p: Player, n: number, x = p.x, y = p.y): void {
    let g = n;
    if (p.cls === 'rogue') g *= 1.25;
    if (this.has(p, 'greed')) g *= 1.6;
    g = Math.max(1, Math.round(g));
    p.gold += g;
    p.stats.gold += g;
    this.totalGold += g;
    this.emit({ t: 'gold', x, y, n: g });
    this.emit({ t: 'sfx', s: 'coin', x, y });
    this.dirtyParty();
  }
  heal(p: Player, n: number): void {
    if (p.downed) return;
    const before = p.hp;
    p.hp = Math.min(p.maxHp, p.hp + n);
    if (p.hp > before) this.emit({ t: 'heal', x: p.x, y: p.y, n: p.hp - before });
  }
  revive(p: Player, hp: number): void {
    if (!p.downed) return;
    p.downed = false;
    p.hp = Math.min(p.maxHp, hp);
    p.reviveMs = 0;
    p.invulnUntil = this.now + 1500;
    this.emit({ t: 'sfx', s: 'revive', x: p.x, y: p.y });
    this.emit({ t: 'text', x: p.x, y: p.y, s: 'Revived!', c: '#9fffb0' });
  }

  // ---------- input ----------
  handle(pid: string, m: ClientMsg): void {
    const p = this.players.get(pid);
    if (!p) return;
    switch (m.t) {
      case 'cls':
        if (this.phase === 'lobby' && Object.hasOwn(CLASSES, m.cls)) {
          p.cls = m.cls;
          this.sendLobby();
        }
        return;
      case 'ready':
        if (this.phase === 'lobby') {
          p.ready = !!m.v;
          this.sendLobby();
        }
        return;
      case 'settings':
        if (pid !== this.host || this.phase !== 'lobby') return;
        if (typeof m.isPublic === 'boolean') this.isPublic = m.isPublic;
        if (m.difficulty && Object.hasOwn(DIFF, m.difficulty)) this.difficulty = m.difficulty;
        if (typeof m.daily === 'boolean') this.daily = m.daily;
        this.sendLobby();
        return;
      case 'start':
        if (pid === this.host && this.phase === 'lobby') this.startRun();
        return;
      case 'restart':
        if (this.phase === 'over') this.toLobby();
        return;
      case 'chat': {
        const text = String(m.text ?? '').slice(0, CHAT_MAX).trim();
        if (text) this.broadcast({ t: 'chat', name: p.name, color: p.color, text });
        return;
      }
      case 'ping':
        if (this.phase === 'floor' && this.validXY(m.x, m.y)) {
          this.emit({ t: 'ping', x: m.x, y: m.y, c: p.color });
        }
        return;
      case 'flag':
        if (this.phase === 'floor' && this.validXY(m.x, m.y)) this.toggleFlag(p, this.floor!.idx(m.x, m.y));
        return;
      case 'campReady':
        if (this.phase === 'camp') {
          p.campReady = !!m.v;
          this.sendCamp();
          this.checkCampDone();
        }
        return;
      case 'buy':
        if (this.phase === 'camp') buyOffer(this, p, m.offer);
        return;
      case 'choose':
        if (this.phase === 'floor' && p.modal && p.modal.id === m.id && Number.isInteger(m.opt) && m.opt >= 0) this.resolveModal(p, m.opt);
        return;
      case 'cheat':
        if (!this.cheats) return;
        this.cheated = true;
        if (m.gold) p.gold += m.gold;
        if (m.god) {
          p.maxHp = 99;
          p.hp = 99;
        }
        if (m.floor && this.phase !== 'lobby') {
          this.floorNum = Math.max(0, Math.min(FINAL_FLOOR, m.floor) - 1);
          this.nextFloor();
        }
        if (m.camp && this.phase === 'floor') this.enterCamp();
        this.dirtyParty();
        return;
    }
    if (this.phase !== 'floor' || p.spectator || p.downed) return;
    const f = this.floor!;
    switch (m.t) {
      case 'dir': {
        const dx = Math.sign(m.dx | 0), dy = Math.sign(m.dy | 0);
        p.dir = dx || dy ? { dx, dy } : null;
        if (p.dir) p.intent = null;
        return;
      }
      case 'act': {
        if (!this.validXY(m.x, m.y)) return;
        const i = f.idx(m.x, m.y);
        const e = this.enemyAt(m.x, m.y, true);
        const here = m.x === p.x && m.y === p.y;
        const loot = [...this.pickups.values()].some((pk) => pk.x === m.x && pk.y === m.y);
        if (e) p.intent = { k: 'attack', eid: e.id };
        else if (here && loot) {
          // clicking your own tile reopens a chest/shrine you walked away from
          p.intent = null;
          this.collect(p);
        } else if (loot) p.intent = { k: 'goto', i };
        else if (f.state[i] === HIDDEN) {
          if (f.flag[i] >= 0 || f.mark[i]) {
            this.toast(p, f.mark[i] ? 'That tile is a known mine.' : 'Flagged! Right-click to remove the flag first.', 'bad');
            this.emit({ t: 'sfx', s: 'error' });
            return;
          }
          p.intent = { k: 'dig', i };
        } else if (f.state[i] === REVEALED && f.num[i] > 0 && f.nb[i].some((j) => f.state[j] === HIDDEN && f.flag[j] < 0 && !f.mark[j])) p.intent = { k: 'chord', i };
        else p.intent = { k: 'goto', i };
        p.dir = null;
        return;
      }
      case 'ability':
        if (this.validXY(m.x, m.y)) useAbility(this, p, m.x, m.y);
        return;
      case 'item':
        if (Object.hasOwn(ITEMS, m.id) && this.validXY(m.x, m.y)) useItem(this, p, m.id, m.x, m.y);
        return;
    }
  }

  validXY(x: unknown, y: unknown): x is number {
    return typeof x === 'number' && typeof y === 'number' && !!this.floor && this.floor.inb(x | 0, y | 0) && x === (x | 0) && y === (y | 0);
  }

  toggleFlag(p: Player, i: number): void {
    const f = this.floor!;
    if (f.state[i] !== HIDDEN || f.mark[i]) return;
    if (f.flag[i] >= 0) {
      f.flag[i] = -1;
      this.flagDelta.set(i, -1);
      this.emit({ t: 'sfx', s: 'unflag', x: f.x(i), y: f.y(i) });
      return;
    }
    f.flag[i] = p.slot;
    this.flagDelta.set(i, p.slot);
    this.emit({ t: 'sfx', s: 'flag', x: f.x(i), y: f.y(i) });
  }

  markMine(i: number): void {
    const f = this.floor!;
    if (!f.mine[i] || f.mark[i] || f.state[i] !== HIDDEN) return;
    f.mark[i] = 1;
    this.markDelta.push(i);
    if (f.flag[i] >= 0) {
      f.flag[i] = -1;
      this.flagDelta.set(i, -1);
    }
  }

  private resolveModal(p: Player, opt: number): void {
    const m = p.modal!;
    p.modal = null;
    this.send(p.id, { t: 'modalClose', id: m.id });
    const pk = this.pickups.get(m.pickupId);
    if (m.kind === 'chest') {
      // the chest may already have been claimed by someone else
      if (!pk) return;
      const relics = m.relics ?? [];
      const r = opt < relics.length ? relics[opt] : undefined;
      if (r) this.addRelic(p, r);
      else if (opt === relics.length) this.giveGold(p, 10 + this.floorNum * 2);
      else return;
      this.removePickup(pk);
      return;
    }
    if (m.kind === 'shrine' && pk) {
      const keep = chooseShrine(this, p, m.shrine!, opt, pk.x, pk.y);
      if (!keep) this.removePickup(pk);
    }
  }

  // ---------- phases ----------
  sendLobby(): void {
    const players: LobbyPlayer[] = [...this.players.values()].map((p) => ({
      id: p.id, slot: p.slot, name: p.name, cls: p.cls, ready: p.ready, connected: p.connected, color: p.color,
    }));
    this.broadcast({ t: 'lobby', players, host: this.host, isPublic: this.isPublic, difficulty: this.difficulty, daily: this.daily, phase: this.phase });
    this.onLobbyChange?.();
  }

  private partyMsg(): ServerMsg {
    const players: PlayerInfo[] = [...this.players.values()].map((p) => ({
      id: p.id, slot: p.slot, name: p.name, cls: p.cls, color: p.color, connected: p.connected, gold: p.gold, hp: p.hp, maxHp: p.maxHp, atk: this.atk(p),
      items: p.items, relics: p.relics, kills: p.stats.kills, abilityMs: this.abilityCd(p),
    }));
    return { t: 'party', players };
  }

  startRun(): void {
    this.cheated = false;
    this.runStart = this.now;
    this.dailyDate = this.daily ? new Date(this.now).toISOString().slice(0, 10) : '';
    this.dailySeed = [...this.dailyDate].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
    this.totalGold = 0;
    this.totalKills = 0;
    for (const p of this.players.values()) {
      p.spectator = !p.connected;
      this.resetForRun(p);
    }
    this.floorNum = 0;
    this.nextFloor();
  }

  toLobby(): void {
    this.phase = 'lobby';
    this.floor = null;
    this.pickups.clear();
    this.enemies.clear();
    for (const [id, p] of this.players) {
      if (!p.connected) this.players.delete(id);
      p.ready = false;
      p.spectator = false;
      p.modal = null;
    }
    this.sendLobby();
  }

  private floorMsg(): ServerMsg {
    const f = this.floor!;
    const flags: [number, number][] = [];
    const marks: number[] = [];
    for (let i = 0; i < f.n; i++) {
      if (f.flag[i] >= 0) flags.push([i, f.flag[i]]);
      if (f.mark[i]) marks.push(i);
    }
    return {
      t: 'floor', floor: this.floorNum, act: actOf(this.floorNum), w: f.w, h: f.h, cells: f.encode(), flags, marks,
      pickups: [...[...this.pickups.values()].map(pv), ...[...this.disguised].flatMap((id) => {
        const e = this.enemies.get(id);
        return e ? [{ id: -id, k: 'chest' as const, x: e.x, y: e.y }] : [];
      })], mods: this.mods, boss: BOSS_FLOORS.includes(this.floorNum),
      stairs: f.stairsKnown && f.stairs >= 0 ? [f.x(f.stairs), f.y(f.stairs)] : undefined, seed: this.floorNum * 7919,
    };
  }

  nextFloor(): void {
    this.floorNum++;
    const act = actOf(this.floorNum);
    const boss = BOSS_FLOORS.includes(this.floorNum);
    this.mods = [];
    const frng = this.dailyDate ? new Rng(this.dailySeed + this.floorNum * 7919) : this.rng;
    if (!boss && this.floorNum >= 2 && frng.chance(0.55)) {
      const ids = Object.keys(MODIFIERS) as ModifierId[];
      this.mods.push(frng.pick(ids));
      if (this.floorNum >= 7 && frng.chance(0.35)) {
        const second = frng.pick(ids);
        if (!this.mods.includes(second)) this.mods.push(second);
      }
    }
    for (const p of this.players.values()) if (p.connected && p.spectator) p.spectator = false;
    const active = this.activePlayers();
    const d = DIFF[this.difficulty];
    const { floor, boss: bossPos } = generateFloor({
      floor: this.floorNum, act, players: Math.max(1, active.length), seed: frng.int(2 ** 31), mods: this.mods, boss,
      density: d.density, enemyMul: d.enemies,
    });
    this.floor = floor;
    this.phase = 'floor';
    this.floorStart = this.now;
    this.enemies.clear();
    this.pickups.clear();
    this.disguised.clear();
    this.projectiles = [];
    this.bombs = [];
    this.telegraphs = [];
    this.pendingBlasts = [];
    this.cellDelta.clear();
    this.flagDelta.clear();
    this.markDelta = [];
    this.padd = [];
    this.pdel = [];
    this.fx = [];
    this.darkUntil = 0;
    this.rushUntil = 0;
    this.descendAt = 0;
    this.clearedBonus = false;
    this.bossId = 0;
    this.nextWraithAt = this.now + (boss ? 1e12 : WRAITH_FIRST_MS * d.wraith + this.floorNum * 4000);
    this.events = boss ? [] : scheduleFloorEvents(this);
    const sx = floor.x(floor.spawn), sy = floor.y(floor.spawn);
    for (const p of this.players.values()) {
      p.x = sx;
      p.y = sy;
      p.dir = null;
      p.intent = null;
      p.charmUsed = false;
      p.hasteFloor = false;
      p.empowered = false;
      p.campReady = false;
      p.abilityReadyAt = this.now;
      p.nextSonarAt = this.now + 20000;
      p.nextRegenAt = this.now + 25000;
      if (p.modal) p.modal = null;
      if (p.downed) this.revive(p, 1);
      if (p.cls === 'sapper') p.items.bomb = Math.min(ITEMS.bomb.max, p.items.bomb + 1);
      if (this.has(p, 'bombbag')) p.items.bomb = Math.min(ITEMS.bomb.max, p.items.bomb + 2);
      if (this.has(p, 'sprout')) this.heal(p, 2);
      if (this.has(p, 'map')) floor.stairsKnown = true;
    }
    if (bossPos) {
      const kind: EnemyKind = this.floorNum === 4 ? 'king' : this.floorNum === 8 ? 'queen' : 'eye';
      const e = spawnEnemy(this, kind, bossPos.x, bossPos.y, false);
      e.asleep = true;
      e.wakeAt = Infinity;
      this.bossId = e.id;
    }
    this.broadcast(this.floorMsg());
    this.dirtyParty();
    const title = boss ? ENEMIES[this.enemies.get(this.bossId)!.kind].name : `Floor ${this.floorNum}`;
    const sub = boss ? `Floor ${this.floorNum} — defeat the guardian to descend` : this.mods.length ? this.mods.map((m) => `${MODIFIERS[m].icon} ${MODIFIERS[m].name}: ${MODIFIERS[m].desc}`).join('  ') : 'Find the stairs. Mind the mines.';
    this.broadcast({ t: 'banner', title, sub, kind: boss ? 'boss' : 'floor' });
  }

  private enterCamp(): void {
    const f = this.floor!;
    // end-of-floor bookkeeping: flag stats and bounty
    for (let i = 0; i < f.n; i++) {
      if (f.flag[i] < 0 || !f.mine[i]) continue;
      const owner = [...this.players.values()].find((p) => p.slot === f.flag[i]);
      if (!owner) continue;
      owner.stats.flags++;
      if (this.has(owner, 'bounty')) {
        owner.gold += 3;
        owner.stats.gold += 3;
      }
    }
    this.phase = 'camp';
    this.campEndsAt = this.now + CAMP_TIMEOUT_MS;
    for (const p of this.players.values()) {
      p.campReady = false;
      p.modal = null;
      if (p.downed) this.revive(p, 1);
      this.heal(p, 1);
    }
    this.shop = makeShopOffers(this);
    this.dirtyParty();
    this.sendCamp();
  }

  sendCamp(): void {
    this.broadcast({
      t: 'camp', nextFloor: this.floorNum + 1, offers: this.shop.map((o) => ({ ...o })),
      ready: [...this.players.values()].filter((p) => p.campReady).map((p) => p.id), endsIn: Math.max(0, this.campEndsAt - this.now),
    });
  }

  private checkCampDone(): void {
    const active = [...this.players.values()].filter((p) => p.connected);
    if (active.length && active.every((p) => p.campReady)) this.nextFloor();
  }

  private async endRun(victory: boolean): Promise<void> {
    this.phase = 'over';
    const seconds = Math.round((this.now - this.runStart) / 1000);
    const reached = victory ? FINAL_FLOOR : this.floorNum;
    const d = DIFF[this.difficulty];
    const score = Math.round(((reached - 1) * 1000 + this.totalGold * 5 + this.totalKills * 25 + (victory ? 10000 : 0)) * d.score);
    const ps = [...this.players.values()].filter((p) => !p.spectator || p.stats.digs > 0);
    const stats: RunStat[] = ps.map((p) => ({ name: p.name, cls: p.cls, color: p.color, ...p.stats }));
    let rank = 0;
    if (this.onRunEnd && !this.cheated) {
      try {
        rank = await this.onRunEnd({ victory, floor: reached, score, seconds, names: ps.map((p) => p.name), classes: ps.map((p) => p.cls), difficulty: this.difficulty, daily: this.dailyDate || undefined });
      } catch {
        rank = 0;
      }
    }
    if (this.phase !== 'over') return;
    this.broadcast({ t: 'over', victory, floor: reached, score, rank, seconds, stats, daily: this.dailyDate || undefined });
    this.sendLobby();
  }

  // ---------- world queries ----------
  enemyAt(x: number, y: number, includeHiddenMimic = false): Enemy | undefined {
    for (const e of this.enemies.values()) {
      if (e.x !== x || e.y !== y) continue;
      if (e.burrowed) continue;
      if (e.asleep && e.kind === 'mimic' && !includeHiddenMimic) continue;
      return e;
    }
    return undefined;
  }

  // ---------- reveal / dig ----------
  dig(p: Player | null, i: number): void {
    const f = this.floor!;
    if (f.state[i] !== HIDDEN) return;
    const x = f.x(i), y = f.y(i);
    if (p) p.stats.digs++;
    if (f.mine[i]) {
      if (p) p.stats.mines++;
      this.detonateMine(i, p);
      return;
    }
    const cells = this.revealCells(f.flood(i), p);
    this.emit({ t: 'dig', x, y, n: cells });
    this.emit({ t: 'sfx', s: cells > 6 ? 'cascade' : 'dig', x, y });
    if (p && this.has(p, 'dowsing') && this.rng.chance(0.12)) this.giveGold(p, this.rng.range(1, 3), x, y);
  }

  /** Process newly revealed cells: deltas, contents, gold rush. Returns count. */
  revealCells(cells: number[], p: Player | null): number {
    const f = this.floor!;
    for (const i of cells) {
      this.cellDelta.set(i, f.code(i));
      if (f.flag[i] >= 0) {
        f.flag[i] = -1;
        this.flagDelta.set(i, -1);
      }
      const c = f.content[i];
      if (!c) continue;
      f.content[i] = undefined;
      const x = f.x(i), y = f.y(i);
      if (c.k === 'stairs') {
        f.stairsOpen = true;
        f.stairsKnown = true;
        this.addPickup('stairs', x, y, 0);
        this.broadcast({ t: 'toast', text: '🪜 The stairs down have been found!', kind: 'good' });
      } else if (c.k === 'pickup') {
        this.addPickup(c.kind, x, y, c.value, c.shrine);
      } else if (c.k === 'enemy') {
        const e = spawnEnemy(this, c.kind, x, y, false);
        if (c.kind === 'mimic') {
          e.asleep = true;
          e.wakeAt = Infinity;
          this.disguised.add(e.id);
          this.padd.push({ id: -e.id, k: 'chest', x, y });
        } else {
          e.asleep = true;
          e.wakeAt = this.now + 700;
          this.emit({ t: 'text', x, y, s: '!', c: '#ff5050' });
          this.emit({ t: 'sfx', s: 'wake', x, y });
        }
      }
    }
    if (p && this.now < this.rushUntil && cells.length) this.giveGold(p, Math.ceil(cells.length / 2), f.x(cells[0]), f.y(cells[0]));
    if (!this.clearedBonus && f.safeLeft <= 0) this.fullClear();
    return cells.length;
  }

  private fullClear(): void {
    this.clearedBonus = true;
    this.broadcast({ t: 'banner', title: 'Floor Cleared!', sub: 'Every safe tile uncovered. Bonus treasure!', kind: 'good' });
    for (const p of this.activePlayers()) this.giveGold(p, 5 + this.floorNum * 2);
    const alive = this.alivePlayers()[0];
    if (alive) this.addPickup('chest', alive.x, alive.y, 1);
  }

  chord(p: Player, i: number): void {
    const f = this.floor!;
    if (f.state[i] !== REVEALED || f.num[i] === 0) return;
    if (f.knownAround(i) !== f.num[i]) {
      this.emit({ t: 'text', x: f.x(i), y: f.y(i), s: `${f.knownAround(i)}/${f.num[i]}`, c: '#ffb0b0' });
      this.emit({ t: 'sfx', s: 'error' });
      return;
    }
    for (const j of f.nb[i]) {
      if (f.state[j] !== HIDDEN || f.flag[j] >= 0 || f.mark[j]) continue;
      this.dig(p, j);
    }
  }

  detonateMine(i: number, p: Player | null, friendly = false): void {
    const f = this.floor!;
    if (!f.mine[i] || f.state[i] !== HIDDEN) return;
    f.state[i] = CRATER;
    f.mark[i] = 0;
    if (f.flag[i] >= 0) {
      f.flag[i] = -1;
      this.flagDelta.set(i, -1);
    }
    this.cellDelta.set(i, 'x');
    const r = this.mods.includes('volatile') ? 2 : 1;
    const dmg = DIFF[this.difficulty].mineDmg;
    const c = f.content[i];
    if (c) f.content[i] = undefined;
    this.explode(f.x(i), f.y(i), r, { dmgP: friendly ? 0 : dmg, dmgE: 4, triggerMines: false, revealSafe: false, mineOwner: p, kind: 'mine' });
  }

  explode(
    cx: number, cy: number, r: number,
    o: { dmgP: number; dmgE: number; triggerMines: boolean; revealSafe: boolean; mineOwner?: Player | null; owner?: Player | null; kind: 'mine' | 'bomb' | 'rock' },
  ): void {
    const f = this.floor!;
    this.emit({ t: 'boom', x: cx, y: cy, r });
    this.emit({ t: 'sfx', s: 'boom', x: cx, y: cy });
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        if (!f.inb(x, y)) continue;
        const i = f.idx(x, y);
        if (f.state[i] !== HIDDEN) continue;
        if (f.mine[i]) {
          if (o.triggerMines) this.pendingBlasts.push({ at: this.now + 150 + this.rng.int(150), x, y });
        } else if (o.revealSafe) this.revealCells(f.flood(i), o.owner ?? null);
      }
    }
    if (o.dmgP > 0) {
      for (const p of this.alivePlayers()) {
        if (Math.abs(p.x - cx) > r || Math.abs(p.y - cy) > r) continue;
        let d = o.dmgP;
        if (o.kind === 'mine' && o.mineOwner === p && this.has(p, 'charm') && !p.charmUsed) {
          p.charmUsed = true;
          this.emit({ t: 'text', x: p.x, y: p.y, s: '🍀 Lucky!', c: '#9fff9f' });
          continue;
        }
        if (o.kind === 'mine' && this.has(p, 'greed')) d += 1;
        if (p.cls === 'sapper') d = Math.floor(d / 2);
        if (this.has(p, 'plate')) d -= 1;
        if (d > 0) this.damagePlayer(p, d, null, true);
      }
    }
    if (o.dmgE > 0) {
      for (const e of [...this.enemies.values()]) {
        if (e.burrowed || Math.abs(e.x - cx) > r || Math.abs(e.y - cy) > r) continue;
        this.damageEnemy(e, o.dmgE, o.owner ?? o.mineOwner ?? null);
      }
    }
  }

  // ---------- pickups ----------
  addPickup(kind: PickupKind, x: number, y: number, value: number, shrine?: string): Pickup {
    const pk: Pickup = { id: this.id(), kind, x, y, value, shrine };
    this.pickups.set(pk.id, pk);
    this.padd.push(pv(pk));
    return pk;
  }
  removePickup(pk: Pickup): void {
    if (!this.pickups.delete(pk.id)) return;
    this.pdel.push(pk.id);
  }
  private collect(p: Player): void {
    const reach = this.has(p, 'magnet') ? 2 : 0;
    for (const pk of [...this.pickups.values()]) {
      const dx = Math.abs(pk.x - p.x), dy = Math.abs(pk.y - p.y);
      const here = dx === 0 && dy === 0;
      if (!here && (dx > reach || dy > reach)) continue;
      switch (pk.kind) {
        case 'gold':
          this.giveGold(p, pk.value, pk.x, pk.y);
          this.removePickup(pk);
          break;
        case 'potion':
        case 'bomb':
        case 'scroll': {
          const id = pk.kind as ItemId;
          if (p.items[id] >= ITEMS[id].max) break;
          p.items[id]++;
          this.emit({ t: 'text', x: pk.x, y: pk.y, s: `+1 ${ITEMS[id].name}`, c: '#bfe8ff' });
          this.emit({ t: 'sfx', s: 'pickup', x: pk.x, y: pk.y });
          this.removePickup(pk);
          this.dirtyParty();
          break;
        }
        case 'heart':
          if (!here) break;
          p.maxHp += 1;
          this.heal(p, 1);
          this.emit({ t: 'text', x: pk.x, y: pk.y, s: '+1 Max HP', c: '#ff8fa8' });
          this.emit({ t: 'sfx', s: 'heal', x: pk.x, y: pk.y });
          this.removePickup(pk);
          break;
        case 'chest':
          if (!here || p.modal) break;
          this.openChest(p, pk);
          break;
        case 'shrine':
          if (!here || p.modal) break;
          openShrine(this, p, pk);
          break;
      }
    }
  }

  private openChest(p: Player, pk: Pickup): void {
    const relics = rollRelics(this, p, 3);
    if (!relics.length) {
      this.giveGold(p, 25, pk.x, pk.y);
      this.removePickup(pk);
      return;
    }
    p.modal = { id: this.id(), kind: 'chest', pickupId: pk.id, relics };
    this.emit({ t: 'sfx', s: 'shrine', x: pk.x, y: pk.y });
    this.send(p.id, {
      t: 'modal', id: p.modal.id, title: 'Treasure Chest', icon: '🧰', text: 'Choose one relic to keep.',
      options: [...relics.map((r) => ({ label: RELICS[r].name, desc: RELICS[r].desc, icon: RELICS[r].icon })), { label: `Take gold instead`, desc: `+${10 + this.floorNum * 2} gold`, icon: '🪙' }],
    });
  }

  // ---------- combat ----------
  damagePlayer(p: Player, dmg: number, src: Enemy | null, explosion = false): void {
    if (p.downed || p.spectator || this.now < p.invulnUntil) return;
    if (!explosion && p.cls === 'rogue' && this.rng.chance(0.25)) {
      this.emit({ t: 'text', x: p.x, y: p.y, s: 'Dodge!', c: '#c8ffc8' });
      p.invulnUntil = this.now + 300;
      return;
    }
    if (p.shield > 0) {
      const a = Math.min(p.shield, dmg);
      p.shield -= a;
      dmg -= a;
      this.emit({ t: 'text', x: p.x, y: p.y, s: 'Blocked', c: '#9fd8ff' });
    }
    if (src && this.has(p, 'thorns')) this.damageEnemy(src, 2, p);
    p.invulnUntil = this.now + INVULN_MS;
    if (dmg <= 0) return;
    p.hp -= dmg;
    this.emit({ t: 'dmg', x: p.x, y: p.y, n: dmg, p: true });
    this.emit({ t: 'hit', id: p.id });
    this.emit({ t: 'sfx', s: 'hurt', x: p.x, y: p.y });
    if (p.hp > 0) return;
    if (this.has(p, 'phoenix') && !p.phoenixUsed) {
      p.phoenixUsed = true;
      p.hp = p.maxHp;
      p.invulnUntil = this.now + 2000;
      this.emit({ t: 'text', x: p.x, y: p.y, s: '🪶 Phoenix!', c: '#ffb347' });
      this.emit({ t: 'aura', x: p.x, y: p.y, r: 2, c: '#ffb347' });
      return;
    }
    p.hp = 0;
    p.downed = true;
    p.reviveMs = 0;
    p.dir = null;
    p.intent = null;
    p.stats.downs++;
    this.emit({ t: 'sfx', s: 'down', x: p.x, y: p.y });
    this.broadcast({ t: 'toast', text: `💀 ${p.name} is down! Stand next to them to revive.`, kind: 'bad' });
  }

  damageEnemy(e: Enemy, dmg: number, by: Player | null): void {
    if (!this.enemies.has(e.id) || e.burrowed) return;
    e.hp -= dmg;
    if (e.asleep && e.wakeAt === Infinity) {
      e.asleep = false;
      if (ENEMIES[e.kind].boss) this.wakeBoss(e);
    }
    this.emit({ t: 'dmg', x: e.x, y: e.y, n: dmg, p: false });
    this.emit({ t: 'hit', id: e.id });
    if (e.hp > 0) return;
    this.enemies.delete(e.id);
    this.emit({ t: 'die', x: e.x, y: e.y, k: e.kind });
    this.emit({ t: 'sfx', s: 'kill', x: e.x, y: e.y });
    const def = ENEMIES[e.kind];
    if (!e.summoned || def.boss) this.addPickup('gold', e.x, e.y, def.gold + Math.floor(this.floorNum / 2));
    this.totalKills++;
    if (by) {
      by.stats.kills++;
      if (this.has(by, 'fangs') && this.rng.chance(0.3)) this.heal(by, 1);
      this.dirtyParty();
    }
    if (def.boss) this.bossDefeated(e);
  }

  wakeBoss(e: Enemy): void {
    e.asleep = false;
    this.emit({ t: 'sfx', s: 'roar' });
    this.broadcast({ t: 'banner', title: ENEMIES[e.kind].name, sub: 'has awoken!', kind: 'boss' });
  }

  private bossDefeated(e: Enemy): void {
    const f = this.floor!;
    for (const o of [...this.enemies.values()]) if (o.summoned) this.enemies.delete(o.id);
    this.telegraphs = [];
    if (this.floorNum >= FINAL_FLOOR) {
      this.broadcast({ t: 'banner', title: 'Victory!', sub: 'The Abyss falls silent. You have conquered Minecrawl.', kind: 'good' });
      this.overAt = this.now + 4000;
      return;
    }
    // flyers can die over covered tiles: put the stairs on the nearest uncovered one
    let i = f.idx(e.x, e.y);
    if (!f.passable(i)) {
      let bd = Infinity;
      for (let j = 0; j < f.n; j++) {
        const d = Math.hypot(f.x(j) - e.x, f.y(j) - e.y);
        if (f.passable(j) && d < bd) {
          bd = d;
          i = j;
        }
      }
    }
    e.x = f.x(i);
    e.y = f.y(i);
    f.stairs = i;
    f.stairsOpen = true;
    f.stairsKnown = true;
    this.addPickup('stairs', e.x, e.y, 0);
    for (const p of this.activePlayers()) {
      this.addPickup('chest', e.x, e.y, 1);
      if (p.downed) this.revive(p, 2);
    }
    this.broadcast({ t: 'banner', title: 'Guardian Defeated!', sub: 'The way down is open. Claim your treasure.', kind: 'good' });
  }

  playerAttack(p: Player, e: Enemy): void {
    if (this.now < p.nextAtkAt) return;
    let dmg = this.atk(p);
    if (p.empowered) {
      dmg *= 3;
      p.empowered = false;
    }
    p.nextAtkAt = this.now + 380;
    p.nextStepAt = Math.max(p.nextStepAt, this.now + 200);
    this.emit({ t: 'swing', x: p.x, y: p.y, tx: e.x, ty: e.y, c: p.color });
    this.emit({ t: 'sfx', s: 'hit', x: e.x, y: e.y });
    if (e.kind === 'mimic' && e.asleep) {
      e.asleep = false;
      this.emit({ t: 'text', x: e.x, y: e.y, s: 'Mimic!', c: '#ff7070' });
    }
    this.damageEnemy(e, dmg, p);
  }

  // ---------- movement ----------
  private reach(p: Player): number {
    return this.has(p, 'quiver') ? 2 : 1;
  }

  /** BFS from player over passable tiles to any goal; returns the first step index or -1. */
  private pathStep(p: Player, goal: (i: number) => boolean): number {
    const f = this.floor!;
    const start = f.idx(p.x, p.y);
    if (goal(start)) return start;
    const prev = new Int32Array(f.n).fill(-1);
    prev[start] = start;
    const q = [start];
    const blocked = new Set<number>();
    for (const e of this.enemies.values()) if (!e.burrowed) blocked.add(f.idx(e.x, e.y));
    for (let h = 0; h < q.length; h++) {
      const i = q[h];
      for (const j of f.nb[i]) {
        if (prev[j] !== -1 || !f.passable(j) || blocked.has(j)) continue;
        prev[j] = i;
        if (goal(j)) {
          let k = j;
          while (prev[k] !== start) k = prev[k];
          return k;
        }
        q.push(j);
      }
    }
    return -1;
  }

  private moveTo(p: Player, i: number): void {
    const f = this.floor!;
    p.x = f.x(i);
    p.y = f.y(i);
    p.nextStepAt = this.now + this.stepMs(p);
    this.collect(p);
  }

  private tickPlayer(p: Player): void {
    const f = this.floor!;
    if (p.shield > 0 && this.now > p.shieldUntil) p.shield = 0;
    if (p.downed) {
      const helpers = this.alivePlayers().filter((q) => Math.abs(q.x - p.x) <= 1 && Math.abs(q.y - p.y) <= 1);
      if (helpers.length) {
        const rate = helpers.some((q) => q.cls === 'cleric') ? 2 : 1;
        p.reviveMs += TICK_MS * rate * helpers.length;
        if (p.reviveMs >= REVIVE_MS) this.revive(p, 2);
      } else p.reviveMs = Math.max(0, p.reviveMs - TICK_MS);
      return;
    }
    if (p.cls === 'cleric' && this.now >= p.nextRegenAt) {
      p.nextRegenAt = this.now + 25000;
      this.heal(p, 1);
    }
    if (this.has(p, 'sonar') && this.now >= p.nextSonarAt) {
      p.nextSonarAt = this.now + 20000;
      const t = this.nearestUnmarkedMines(p.x, p.y, 1);
      for (const i of t) {
        this.markMine(i);
        this.emit({ t: 'ping', x: f.x(i), y: f.y(i), c: '#7fe0ff' });
      }
    }
    if (this.has(p, 'wisp') && this.now >= p.nextWispAt) {
      const e = [...this.enemies.values()].find((e) => !e.burrowed && !(e.asleep && e.kind === 'mimic') && Math.abs(e.x - p.x) <= 1 && Math.abs(e.y - p.y) <= 1);
      if (e) {
        p.nextWispAt = this.now + 1500;
        this.emit({ t: 'zap', x: p.x, y: p.y, tx: e.x, ty: e.y });
        this.damageEnemy(e, 1, p);
      }
    }
    if (this.now < p.nextStepAt) return;

    if (p.dir) {
      const nx = p.x + p.dir.dx, ny = p.y + p.dir.dy;
      if (!f.inb(nx, ny)) return;
      const e = this.enemyAt(nx, ny, true);
      if (e) return this.playerAttack(p, e);
      const i = f.idx(nx, ny);
      if (f.state[i] === HIDDEN) {
        if (f.flag[i] >= 0 || f.mark[i]) return;
        this.dig(p, i);
        p.nextStepAt = this.now + Math.max(200, this.stepMs(p));
        return;
      }
      this.moveTo(p, i);
      return;
    }
    const it = p.intent;
    if (!it) return;
    const here = f.idx(p.x, p.y);
    const adj = (i: number) => Math.abs(f.x(i) - p.x) <= 1 && Math.abs(f.y(i) - p.y) <= 1;
    switch (it.k) {
      case 'dig': {
        if (f.state[it.i] !== HIDDEN || f.flag[it.i] >= 0 || f.mark[it.i]) return void (p.intent = null);
        if (adj(it.i)) {
          p.intent = null;
          this.dig(p, it.i);
          p.nextStepAt = this.now + 120;
          return;
        }
        this.follow(p, (j) => f.nb[it.i].includes(j), 'Can\'t reach that tile — dig towards it.');
        return;
      }
      case 'chord': {
        if (adj(it.i) || here === it.i) {
          p.intent = null;
          this.chord(p, it.i);
          p.nextStepAt = this.now + 120;
          return;
        }
        this.follow(p, (j) => j === it.i || f.nb[it.i].includes(j), 'Can\'t reach that tile.');
        return;
      }
      case 'goto': {
        if (here === it.i || !f.passable(it.i)) return void (p.intent = null);
        this.follow(p, (j) => j === it.i, 'Can\'t reach that tile.');
        return;
      }
      case 'attack': {
        const e = this.enemies.get(it.eid);
        if (!e || e.burrowed) return void (p.intent = null);
        const r = this.reach(p);
        if (Math.abs(e.x - p.x) <= r && Math.abs(e.y - p.y) <= r) return this.playerAttack(p, e);
        this.follow(p, (j) => Math.abs(f.x(j) - e.x) <= 1 && Math.abs(f.y(j) - e.y) <= 1, 'Can\'t reach that monster.');
        return;
      }
    }
  }

  private follow(p: Player, goal: (i: number) => boolean, fail: string): void {
    const step = this.pathStep(p, goal);
    if (step < 0) {
      p.intent = null;
      this.toast(p, fail, 'bad');
      return;
    }
    if (step === this.floor!.idx(p.x, p.y)) return;
    this.moveTo(p, step);
  }

  nearestUnmarkedMines(x: number, y: number, n: number): number[] {
    const f = this.floor!;
    const list: number[] = [];
    for (let i = 0; i < f.n; i++) if (f.mine[i] && !f.mark[i] && f.state[i] === HIDDEN) list.push(i);
    list.sort((a, b) => Math.hypot(f.x(a) - x, f.y(a) - y) - Math.hypot(f.x(b) - x, f.y(b) - y));
    return list.slice(0, n);
  }

  // ---------- main loop ----------
  tick(now: number): void {
    this.now = now;
    if (this.phase === 'camp') {
      this.flushParty();
      if (now >= this.campEndsAt) this.nextFloor();
      return;
    }
    if (this.phase === 'lobby' || this.phase === 'over') this.flushParty();
    if (this.phase !== 'floor' || !this.floor) return;
    const f = this.floor;

    if (!this.activePlayers().length) {
      // everyone active left; let connected spectators take over instead of soft-locking the room
      for (const p of this.players.values()) if (p.connected && p.spectator) p.spectator = false;
    }
    for (const p of this.players.values()) if (!p.spectator && p.connected) this.tickPlayer(p);
    // disconnected players stand still but can still be hurt; drop their intents
    for (let k = this.pendingBlasts.length - 1; k >= 0; k--) {
      const b = this.pendingBlasts[k];
      if (now < b.at) continue;
      this.pendingBlasts.splice(k, 1);
      this.detonateMine(f.idx(b.x, b.y), null);
    }
    for (const b of [...this.bombs]) {
      if (now < b.at) continue;
      this.bombs.splice(this.bombs.indexOf(b), 1);
      const owner = b.owner ? this.players.get(b.owner) ?? null : null;
      this.explode(b.x, b.y, b.radius, { dmgP: b.friendly ? 0 : b.dmgP, dmgE: 4, triggerMines: true, revealSafe: true, owner, kind: 'bomb' });
    }
    for (const t of [...this.telegraphs]) {
      if (now < t.at) continue;
      this.telegraphs.splice(this.telegraphs.indexOf(t), 1);
      if (t.kind === 'rock') {
        const i = t.cells[4] ?? t.cells[0];
        this.explode(f.x(i), f.y(i), 1, { dmgP: 1, dmgE: 3, triggerMines: true, revealSafe: true, kind: 'rock' });
        continue;
      }
      if (t.kind === 'laser') this.emit({ t: 'beam', cells: t.cells });
      else this.emit({ t: 'boom', x: f.x(t.cells[Math.floor(t.cells.length / 2)]), y: f.y(t.cells[Math.floor(t.cells.length / 2)]), r: 2 });
      const set = new Set(t.cells);
      for (const p of this.alivePlayers()) if (set.has(f.idx(p.x, p.y))) this.damagePlayer(p, t.dmg, null, true);
    }
    this.tickProjectiles();
    tickEnemies(this);

    if (now >= this.nextWraithAt) {
      this.nextWraithAt = now + WRAITH_EVERY_MS * DIFF[this.difficulty].wraith;
      this.spawnWraith();
    }
    while (this.events.length && now >= this.events[0].at) runFloorEvent(this, this.events.shift()!.id);

    // descend check
    const needed = this.alivePlayers().filter((p) => p.connected);
    const stairs = f.stairsOpen ? f.stairs : -1;
    const onStairs = needed.filter((p) => f.idx(p.x, p.y) === stairs).length;
    if (stairs >= 0 && needed.length && onStairs === needed.length) {
      if (!this.descendAt) {
        this.descendAt = now + DESCEND_COUNTDOWN_MS;
        this.emit({ t: 'sfx', s: 'stairs' });
      }
      if (now >= this.descendAt) {
        this.descendAt = 0;
        this.enterCamp();
        return;
      }
    } else this.descendAt = 0;

    if (this.overAt && now >= this.overAt) {
      this.overAt = 0;
      const victory = this.floorNum >= FINAL_FLOOR && !this.enemies.has(this.bossId);
      // a late revive (e.g. Blessing) cancels a pending defeat
      if (victory || this.activePlayers().every((p) => p.downed)) {
        void this.endRun(victory);
        return;
      }
    }
    if (!this.overAt && this.activePlayers().length && this.activePlayers().every((p) => p.downed)) {
      this.overAt = now + 2500;
      this.broadcast({ t: 'banner', title: 'The party has fallen', sub: `Reached floor ${this.floorNum}`, kind: 'bad' });
    }
    if (!this.activePlayers().length && [...this.players.values()].some((p) => !p.spectator)) {
      // everyone disconnected mid-run: pause by holding wraith timer
      this.nextWraithAt += TICK_MS;
    }
    this.flushTick(needed.length, onStairs);
  }

  private spawnWraith(): void {
    const f = this.floor!;
    const ps = this.alivePlayers();
    if (!ps.length) return;
    let best = 0, bd = -1;
    for (let k = 0; k < 30; k++) {
      const i = this.rng.int(f.n);
      const d = Math.min(...ps.map((p) => Math.hypot(f.x(i) - p.x, f.y(i) - p.y)));
      if (d > bd && d < 18) {
        bd = d;
        best = i;
      }
    }
    spawnEnemy(this, 'wraith', f.x(best), f.y(best), true, true);
    this.broadcast({ t: 'toast', text: '👻 A Wraith has come for you. Hurry!', kind: 'bad' });
  }

  private tickProjectiles(): void {
    const f = this.floor!;
    const dt = TICK_MS / 1000;
    for (let k = this.projectiles.length - 1; k >= 0; k--) {
      const pr = this.projectiles[k];
      pr.x += pr.dx * pr.speed * dt;
      pr.y += pr.dy * pr.speed * dt;
      const cx = Math.round(pr.x), cy = Math.round(pr.y);
      if (!f.inb(cx, cy) || f.state[f.idx(cx, cy)] === HIDDEN) {
        this.projectiles.splice(k, 1);
        continue;
      }
      const hit = this.alivePlayers().find((p) => p.x === cx && p.y === cy);
      if (hit) {
        this.damagePlayer(hit, pr.dmg, null);
        this.projectiles.splice(k, 1);
      }
    }
  }

  private senseFor(p: Player): [number, PickupKind | 'enemy'][] | undefined {
    const r = p.cls === 'seer' ? 3 : this.has(p, 'tremor') ? 3 : 0;
    if (!r || p.spectator) return undefined;
    const f = this.floor!;
    const out: [number, PickupKind | 'enemy'][] = [];
    for (let y = p.y - r; y <= p.y + r; y++) {
      for (let x = p.x - r; x <= p.x + r; x++) {
        if (!f.inb(x, y)) continue;
        const i = f.idx(x, y);
        const c = f.content[i];
        if (!c || f.state[i] !== HIDDEN) continue;
        out.push([i, c.k === 'enemy' ? 'enemy' : c.k === 'stairs' ? 'stairs' : c.kind]);
      }
    }
    return out;
  }

  private flushTick(needed: number, onStairs: number): void {
    const f = this.floor!;
    const boss = this.bossId ? this.enemies.get(this.bossId) : undefined;
    const hud: HudInfo = {
      wraithIn: Math.max(0, this.nextWraithAt - this.now), dark: Math.max(0, this.darkUntil - this.now), rush: Math.max(0, this.rushUntil - this.now),
      onStairs, needed, descendIn: this.descendAt ? this.descendAt - this.now : 0,
    };
    if (boss && !boss.asleep) {
      hud.bossHp = boss.hp;
      hud.bossMax = boss.maxHp;
      hud.bossName = ENEMIES[boss.kind].name;
    }
    if (f.stairsKnown && f.stairs >= 0) hud.stairs = [f.x(f.stairs), f.y(f.stairs)];
    this.flushParty();
    const p: PlayerTick[] = [...this.players.values()].filter((q) => !q.spectator || q.connected).map((q) => {
      let s = 0;
      if (q.downed) s |= PS_DOWNED;
      if (this.now < q.invulnUntil) s |= PS_INVULN;
      if (q.empowered) s |= PS_EMPOWERED;
      if (f.stairsOpen && f.idx(q.x, q.y) === f.stairs) s |= PS_STAIRS;
      if (q.spectator) s |= PS_SPECTATOR;
      const t: PlayerTick = { id: q.id, x: q.x, y: q.y, hp: q.hp, mhp: q.maxHp, sh: q.shield, s, cd: Math.max(0, q.abilityReadyAt - this.now), rv: q.downed ? q.reviveMs / REVIVE_MS : 0 };
      if (this.has(q, 'detector')) {
        let c = 0;
        for (let y = q.y - 2; y <= q.y + 2; y++) for (let x = q.x - 2; x <= q.x + 2; x++) if (f.inb(x, y) && f.mine[f.idx(x, y)] && f.state[f.idx(x, y)] === HIDDEN) c++;
        t.det = c;
      }
      return t;
    });
    for (const id of this.disguised) {
      const e = this.enemies.get(id);
      if (e && e.asleep) continue;
      this.disguised.delete(id);
      this.pdel.push(-id);
    }
    const msg: Extract<ServerMsg, { t: 'tick' }> = {
      t: 'tick', now: this.now - this.floorStart, p,
      e: [...this.enemies.values()].filter((e) => !this.disguised.has(e.id)).map((e) => {
        let s = 0;
        if (this.now < e.windupUntil) s |= ES_WINDUP;
        if (e.burrowed) s |= ES_BURROWED;
        if (e.asleep) s |= ES_ASLEEP;
        if (e.enraged) s |= ES_ENRAGED;
        return { id: e.id, k: e.kind, x: e.x, y: e.y, hp: e.hp, mhp: e.maxHp, s };
      }),
      pr: this.projectiles.map((q) => ({ id: q.id, x: +q.x.toFixed(2), y: +q.y.toFixed(2), dx: q.dx, dy: q.dy, k: q.kind })),
      b: this.bombs.map((b) => ({ id: b.id, x: b.x, y: b.y, t: b.at - this.now, r: b.radius })),
      tg: this.telegraphs.map((t) => ({ id: t.id, cells: t.cells, t: t.at - this.now, total: t.at - t.start })),
      hud,
    };
    if (this.cellDelta.size) msg.cells = [...this.cellDelta];
    if (this.flagDelta.size) msg.flags = [...this.flagDelta];
    if (this.markDelta.length) msg.marks = this.markDelta;
    if (this.padd.length) msg.padd = this.padd;
    if (this.pdel.length) msg.pdel = this.pdel;
    if (this.fx.length) msg.fx = this.fx;
    this.cellDelta = new Map();
    this.flagDelta = new Map();
    this.markDelta = [];
    this.padd = [];
    this.pdel = [];
    this.fx = [];
    const senses = new Map<string, [number, PickupKind | 'enemy'][]>();
    for (const q of this.players.values()) {
      const s = q.connected ? this.senseFor(q) : undefined;
      if (s) senses.set(q.id, s);
    }
    if (!senses.size) return this.broadcast(msg);
    for (const q of this.players.values()) {
      if (!q.connected) continue;
      const s = senses.get(q.id);
      this.send(q.id, s ? { ...msg, sense: s } : msg);
    }
  }

  /** Re-cover uncovered tiles (cave-in event). */
  recover(cells: number[]): void {
    const f = this.floor!;
    for (const i of cells) {
      if (f.state[i] !== REVEALED) continue;
      f.state[i] = HIDDEN;
      f.safeLeft++;
      this.cellDelta.set(i, 'h');
      this.emit({ t: 'dig', x: f.x(i), y: f.y(i), n: 2 });
    }
  }

  flushParty(): void {
    if (!this.partyDirty) return;
    this.partyDirty = false;
    this.broadcast(this.partyMsg());
  }
}

function pv(pk: Pickup): PickupView {
  const v: PickupView = { id: pk.id, k: pk.kind, x: pk.x, y: pk.y };
  if (pk.kind === 'gold') v.v = pk.value;
  if (pk.shrine) v.s = pk.shrine;
  return v;
}
