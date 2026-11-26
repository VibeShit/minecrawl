// Class abilities, consumables, shrines, relic rolls, floor events and the camp shop.
import { BOMB_FUSE_MS, BOMB_RANGE } from '../../shared/constants';
import { CLASSES, FLOOR_EVENTS, ITEMS, RELICS, SHRINES } from '../../shared/content';
import type { FloorEventId, ItemId, RelicId, ShopItemId } from '../../shared/content';
import { HIDDEN, REVEALED, enemyPool } from './floor';
import { spawnEnemy, summonAround } from './enemies';
import type { Game } from './game';
import type { Pickup, Player, ScheduledEvent, ShopOfferS } from './types';

const cheb = (ax: number, ay: number, bx: number, by: number) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

export function useAbility(g: Game, p: Player, x: number, y: number): void {
  const f = g.floor!;
  const def = CLASSES[p.cls].ability;
  if (g.now < p.abilityReadyAt) {
    g.emit({ t: 'sfx', s: 'error' });
    return;
  }
  if (def.targeted && cheb(p.x, p.y, x, y) > def.range) {
    g.toast(p, `${def.name}: out of range (${def.range}).`, 'bad');
    g.emit({ t: 'sfx', s: 'error' });
    return;
  }
  const i = f.idx(x, y);
  switch (p.cls) {
    case 'knight':
      for (const q of g.alivePlayers()) {
        if (cheb(q.x, q.y, p.x, p.y) > 3) continue;
        q.shield = Math.max(q.shield, 3);
        q.shieldUntil = g.now + 8000;
      }
      g.emit({ t: 'aura', x: p.x, y: p.y, r: 3, c: '#9fd8ff' });
      break;
    case 'rogue': {
      if (!f.passable(i) || g.enemyAt(x, y, true)) {
        g.toast(p, 'Shadowstep needs an open, uncovered tile.', 'bad');
        return;
      }
      g.emit({ t: 'blink', x: p.x, y: p.y, tx: x, ty: y });
      p.x = x;
      p.y = y;
      p.intent = null;
      p.empowered = true;
      p.invulnUntil = g.now + 400;
      break;
    }
    case 'sapper': {
      if (f.state[i] !== HIDDEN) {
        g.toast(p, 'Detonate targets a covered tile.', 'bad');
        return;
      }
      if (f.mine[i]) {
        g.detonateMine(i, p, true);
        g.emit({ t: 'text', x, y, s: 'Mine!', c: '#ffb35c' });
      } else {
        g.dig(p, i);
        g.emit({ t: 'text', x, y, s: 'Safe', c: '#9fff9f' });
      }
      break;
    }
    case 'seer': {
      let found = 0;
      for (let yy = y - 1; yy <= y + 1; yy++) {
        for (let xx = x - 1; xx <= x + 1; xx++) {
          if (!f.inb(xx, yy)) continue;
          const j = f.idx(xx, yy);
          if (f.mine[j] && f.state[j] === HIDDEN && !f.mark[j]) {
            g.markMine(j);
            found++;
          }
          const c = f.content[j];
          if (c && f.state[j] === HIDDEN) g.emit({ t: 'text', x: xx, y: yy, s: c.k === 'enemy' ? '☠' : c.k === 'stairs' ? '🪜' : '✦', c: '#e0c8ff' });
        }
      }
      g.emit({ t: 'aura', x, y, r: 1.5, c: '#c99bff' });
      g.emit({ t: 'text', x, y, s: found ? `${found} mine${found > 1 ? 's' : ''}` : 'All clear', c: '#e0c8ff' });
      break;
    }
    case 'cleric':
      for (const q of g.players.values()) {
        if (q.spectator || cheb(q.x, q.y, p.x, p.y) > 3) continue;
        if (q.downed) g.revive(q, 2);
        else g.heal(q, 2);
      }
      g.emit({ t: 'aura', x: p.x, y: p.y, r: 3, c: '#fff2a8' });
      break;
  }
  p.abilityReadyAt = g.now + g.abilityCd(p);
  g.emit({ t: 'sfx', s: 'ability', x: p.x, y: p.y });
}

export function useItem(g: Game, p: Player, id: ItemId, x: number, y: number): void {
  const f = g.floor!;
  if (p.items[id] <= 0) {
    g.toast(p, `No ${ITEMS[id].name}s left.`, 'bad');
    g.emit({ t: 'sfx', s: 'error' });
    return;
  }
  if (id === 'potion') {
    if (p.hp >= p.maxHp) {
      g.toast(p, 'Already at full health.', 'info');
      return;
    }
    g.heal(p, 3);
    g.emit({ t: 'sfx', s: 'heal', x: p.x, y: p.y });
  }
  if (id === 'bomb') {
    if (cheb(p.x, p.y, x, y) > BOMB_RANGE) {
      g.toast(p, `Too far to throw (range ${BOMB_RANGE}).`, 'bad');
      return;
    }
    const big = g.has(p, 'bombbag');
    g.bombs.push({ id: g.id(), x, y, at: g.now + BOMB_FUSE_MS, radius: big ? 2 : 1, owner: p.id, dmgP: 2, friendly: false });
    g.emit({ t: 'sfx', s: 'throw', x: p.x, y: p.y });
  }
  if (id === 'scroll') {
    const mines = g.nearestUnmarkedMines(p.x, p.y, 4);
    for (const i of mines) {
      g.markMine(i);
      g.emit({ t: 'ping', x: f.x(i), y: f.y(i), c: '#e0c8ff' });
    }
    g.emit({ t: 'aura', x: p.x, y: p.y, r: 2, c: '#e0c8ff' });
    g.emit({ t: 'sfx', s: 'ability', x: p.x, y: p.y });
  }
  p.items[id]--;
  g.dirtyParty();
}

export function rollRelics(g: Game, p: Player, n: number): RelicId[] {
  const pool = (Object.keys(RELICS) as RelicId[]).filter((r) => !g.has(p, r));
  const out: RelicId[] = [];
  while (out.length < n && pool.length) {
    const weighted = pool.map((r) => [r, RELICS[r].rarity === 1 ? 6 : RELICS[r].rarity === 2 ? 3 : 1] as [RelicId, number]);
    const r = g.rng.weighted(weighted);
    out.push(r);
    pool.splice(pool.indexOf(r), 1);
  }
  return out;
}

export function openShrine(g: Game, p: Player, pk: Pickup): void {
  const def = SHRINES[pk.shrine as keyof typeof SHRINES];
  if (!def) return;
  p.modal = { id: g.id(), kind: 'shrine', pickupId: pk.id, shrine: def.id };
  g.emit({ t: 'sfx', s: 'shrine', x: pk.x, y: pk.y });
  g.send(p.id, { t: 'modal', id: p.modal.id, title: def.name, icon: def.icon, text: def.text, options: def.options.map((label) => ({ label })) });
}

/** Apply a shrine choice. Returns true if the shrine should stay. */
export function chooseShrine(g: Game, p: Player, shrine: string, opt: number, sx: number, sy: number): boolean {
  const f = g.floor!;
  const relic = () => {
    const [r] = rollRelics(g, p, 1);
    if (r) g.addRelic(p, r);
    else g.giveGold(p, 30);
  };
  const loseMax = (n: number) => {
    p.maxHp = Math.max(1, p.maxHp - n);
    p.hp = Math.min(p.hp, p.maxHp);
    g.emit({ t: 'dmg', x: p.x, y: p.y, n, p: true });
  };
  switch (shrine) {
    case 'altar':
      if (opt !== 0) return true;
      loseMax(1);
      relic();
      return false;
    case 'fountain':
      if (opt === 0) g.heal(p, 99);
      else p.items.potion = Math.min(ITEMS.potion.max, p.items.potion + 2);
      g.emit({ t: 'sfx', s: 'heal', x: p.x, y: p.y });
      g.dirtyParty();
      return false;
    case 'gambler':
      if (opt === 0) {
        if (p.gold < 10) {
          g.toast(p, 'You need 10 gold.', 'bad');
          return true;
        }
        p.gold -= 10;
        // one bet per idol, paid directly so gold bonuses and score can't be farmed
        if (g.rng.chance(0.55)) {
          p.gold += 25;
          g.emit({ t: 'gold', x: p.x, y: p.y, n: 25 });
          g.toast(p, '🎲 You win!', 'good');
        } else g.toast(p, '🎲 The idol keeps your gold.', 'bad');
        g.dirtyParty();
        return false;
      }
      if (opt === 1) {
        if (g.rng.chance(0.5)) {
          p.gold *= 2;
          p.stats.gold += p.gold / 2;
          g.toast(p, '🎲 Doubled!', 'good');
          g.emit({ t: 'sfx', s: 'coin' });
        } else {
          p.gold = Math.floor(p.gold / 2);
          g.toast(p, '🎲 Half your gold vanishes.', 'bad');
        }
        g.dirtyParty();
        return false;
      }
      return true;
    case 'oracle':
      if (opt === 0 || f.stairs < 0) {
        for (let y = sy - 4; y <= sy + 4; y++) for (let x = sx - 4; x <= sx + 4; x++) if (f.inb(x, y)) g.markMine(f.idx(x, y));
        g.emit({ t: 'aura', x: sx, y: sy, r: 4, c: '#c99bff' });
      } else {
        f.stairsKnown = true;
        g.broadcast({ t: 'toast', text: `👁️ ${p.name} learned where the stairs are!`, kind: 'good' });
        g.emit({ t: 'ping', x: f.x(f.stairs), y: f.y(f.stairs), c: '#ffe27a' });
      }
      return false;
    case 'cursed': {
      if (opt !== 0) return true;
      relic();
      const pool = enemyPool(Math.min(2, Math.floor((g.floorNum - 1) / 4))).map(([k]) => k);
      for (let k = 0; k < 3; k++) summonAround(g, g.rng.pick(pool), sx, sy, 1, 3);
      g.emit({ t: 'sfx', s: 'roar' });
      return false;
    }
    case 'armory':
      if (opt === 0) p.items.bomb = Math.min(ITEMS.bomb.max, p.items.bomb + 3);
      else {
        p.items.potion = Math.min(ITEMS.potion.max, p.items.potion + 1);
        p.items.scroll = Math.min(ITEMS.scroll.max, p.items.scroll + 1);
      }
      g.emit({ t: 'sfx', s: 'pickup' });
      g.dirtyParty();
      return false;
    case 'adventurer':
      if (opt === 0) {
        p.gold = Math.max(0, p.gold - 10);
        for (const q of g.alivePlayers()) g.heal(q, 2);
        g.emit({ t: 'sfx', s: 'heal' });
        g.broadcast({ t: 'toast', text: `${p.name} helped the adventurer. The party feels better.`, kind: 'good' });
      } else {
        g.giveGold(p, 25);
        const s = spawnEnemy(g, 'wraith', sx, sy, true);
        s.nextAtkAt = g.now + 1500;
        g.broadcast({ t: 'toast', text: `👻 ${p.name} robbed the adventurer... their ghost wants revenge!`, kind: 'bad' });
      }
      g.dirtyParty();
      return false;
    case 'mirror':
      if (opt === 0) {
        loseMax(2);
        relic();
        relic();
      } else g.giveGold(p, 15);
      return false;
    case 'mushroom': {
      if (opt !== 0) return true;
      const roll = g.rng.int(4);
      if (roll === 0) {
        p.maxHp++;
        g.heal(p, 1);
        g.toast(p, '🍄 You feel sturdier! (+1 max HP)', 'good');
      } else if (roll === 1) {
        g.heal(p, 99);
        g.toast(p, '🍄 Fully restored!', 'good');
      } else if (roll === 2) {
        const d = Math.min(2, p.hp - 1);
        if (d > 0) {
          p.hp -= d;
          g.emit({ t: 'dmg', x: p.x, y: p.y, n: d, p: true });
        }
        g.toast(p, '🍄 Ugh. Poisonous.', 'bad');
      } else {
        p.hasteFloor = true;
        g.toast(p, '🍄 Your legs tingle. You feel fast! (this floor)', 'good');
      }
      return false;
    }
    case 'totem':
      if (opt === 0) {
        for (const q of g.alivePlayers()) {
          q.abilityReadyAt = g.now;
          q.shield = Math.max(q.shield, 2);
          q.shieldUntil = g.now + 15000;
        }
        g.emit({ t: 'aura', x: sx, y: sy, r: 4, c: '#9fd8ff' });
        g.broadcast({ t: 'toast', text: `🗿 ${p.name} prayed. Abilities refreshed!`, kind: 'good' });
      } else g.giveGold(p, 20);
      return false;
  }
  return false;
}

export function scheduleFloorEvents(g: Game): ScheduledEvent[] {
  const out: ScheduledEvent[] = [];
  let t = g.now + 30000 + g.rng.int(20000);
  const act = Math.min(2, Math.floor((g.floorNum - 1) / 4));
  const pool: [FloorEventId, number][] = [
    ['tremor', 3], ['swarm', 2 + act], ['goldrush', 2], ['darkness', 1 + act], ['meteor', 1 + act], ['cavein', 1 + act], ['blessing', 2],
  ];
  for (let k = 0; k < 6; k++) {
    out.push({ at: t, id: g.rng.weighted(pool) });
    t += 40000 + g.rng.int(30000);
  }
  return out;
}

export function runFloorEvent(g: Game, id: FloorEventId): void {
  const f = g.floor!;
  const ps = g.alivePlayers();
  if (!ps.length) return;
  const def = FLOOR_EVENTS[id];
  g.broadcast({ t: 'banner', title: def.name, sub: def.desc, kind: def.good ? 'good' : 'event', event: id });
  g.emit({ t: 'sfx', s: 'event' });
  const act = Math.min(2, Math.floor((g.floorNum - 1) / 4));
  switch (id) {
    case 'tremor': {
      // mark mines next to the uncovered frontier so it's useful
      const frontier: number[] = [];
      for (let i = 0; i < f.n; i++) if (f.mine[i] && !f.mark[i] && f.state[i] === HIDDEN && f.nb[i].some((j) => f.state[j] === REVEALED)) frontier.push(i);
      g.rng.shuffle(frontier);
      for (const i of frontier.slice(0, 4 + act)) {
        g.markMine(i);
        g.emit({ t: 'ping', x: f.x(i), y: f.y(i), c: '#ffe27a' });
      }
      break;
    }
    case 'swarm':
      for (const p of ps.slice(0, 3)) summonAround(g, 'bat', p.x, p.y, 2 + act, 6);
      break;
    case 'goldrush':
      g.rushUntil = g.now + 20000;
      break;
    case 'darkness':
      g.darkUntil = g.now + 25000;
      break;
    case 'meteor': {
      const n = 8 + act * 3;
      for (let k = 0; k < n; k++) {
        const p = g.rng.pick(ps);
        const x = Math.max(1, Math.min(f.w - 2, p.x + g.rng.range(-5, 5)));
        const y = Math.max(1, Math.min(f.h - 2, p.y + g.rng.range(-5, 5)));
        const cells: number[] = [];
        for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) cells.push(f.idx(xx, yy));
        g.telegraphs.push({ id: g.id(), cells, at: g.now + 1800 + k * 250, start: g.now, dmg: 1, kind: 'rock' });
      }
      break;
    }
    case 'cavein': {
      const busy = new Set<number>();
      for (const p of g.players.values()) busy.add(f.idx(p.x, p.y));
      for (const e of g.enemies.values()) busy.add(f.idx(e.x, e.y));
      for (const pk of g.pickups.values()) busy.add(f.idx(pk.x, pk.y));
      const cand: number[] = [];
      for (let i = 0; i < f.n; i++) {
        if (f.state[i] !== REVEALED || f.num[i] === 0 || busy.has(i)) continue;
        if (Math.min(...ps.map((p) => Math.hypot(p.x - f.x(i), p.y - f.y(i)))) < 6) continue;
        cand.push(i);
      }
      g.rng.shuffle(cand);
      g.recover(cand.slice(0, 10 + act * 5));
      break;
    }
    case 'blessing':
      for (const p of g.players.values()) {
        if (p.spectator) continue;
        if (p.downed) g.revive(p, 1);
        else g.heal(p, 2);
      }
      g.emit({ t: 'sfx', s: 'heal' });
      break;
  }
}

const SHOP_BASE: [ShopItemId, number, number][] = [
  ['potion', 12, 99], ['bomb', 10, 99], ['scroll', 14, 99], ['heal', 18, 99], ['maxhp', 35, 2],
];

export function makeShopOffers(g: Game): ShopOfferS[] {
  const bump = Math.floor(g.floorNum / 2);
  const offers: ShopOfferS[] = SHOP_BASE.map(([item, price, stock]) => ({ id: g.id(), item, price: price + bump, stock }));
  const pool = g.rng.shuffle(Object.keys(RELICS) as RelicId[]).slice(0, 3);
  for (const r of pool) offers.push({ id: g.id(), item: 'relic', relic: r, price: [0, 40, 55, 75][RELICS[r].rarity] + g.floorNum * 2, stock: 1 });
  offers.push({ id: g.id(), item: 'reroll', price: 10 + bump, stock: 99 });
  return offers;
}

export function buyOffer(g: Game, p: Player, offerId: number): void {
  const o = g.shop.find((s) => s.id === offerId);
  const fail = (text: string) => g.send(p.id, { t: 'toast', text, kind: 'bad' });
  if (!o || o.stock <= 0) return fail('Sold out.');
  if (p.gold < o.price) return fail('Not enough gold.');
  if (o.item === 'relic' && o.relic && g.has(p, o.relic)) return fail('You already have that relic.');
  if ((o.item === 'potion' || o.item === 'bomb' || o.item === 'scroll') && p.items[o.item] >= ITEMS[o.item].max) return fail('Your pack is full.');
  if (o.item === 'heal' && p.hp >= p.maxHp) return fail('Already at full health.');
  p.gold -= o.price;
  o.stock--;
  switch (o.item) {
    case 'potion':
    case 'bomb':
    case 'scroll':
      p.items[o.item]++;
      break;
    case 'heal':
      p.hp = p.maxHp;
      break;
    case 'maxhp':
      p.maxHp++;
      p.hp++;
      break;
    case 'relic':
      g.addRelic(p, o.relic!);
      break;
    case 'reroll': {
      g.shop = g.shop.filter((s) => s.item !== 'relic');
      const fresh = makeShopOffers(g).filter((s) => s.item === 'relic');
      g.shop.splice(g.shop.length - 1, 0, ...fresh);
      break;
    }
  }
  g.send(p.id, { t: 'toast', text: 'Purchased!', kind: 'good' });
  g.dirtyParty();
  g.flushParty();
  g.sendCamp();
}

