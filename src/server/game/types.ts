import type { ClassId, EnemyKind, FloorEventId, ItemId, PickupKind, RelicId, ShopItemId } from '../../shared/content';

export type Intent =
  | { k: 'dig'; i: number }
  | { k: 'chord'; i: number }
  | { k: 'goto'; i: number }
  | { k: 'attack'; eid: number };

export interface Modal {
  id: number;
  kind: 'shrine' | 'chest';
  pickupId: number;
  shrine?: string;
  relics?: RelicId[];
}

export interface Player {
  id: string;
  token: string;
  slot: number;
  name: string;
  cls: ClassId;
  color: string;
  connected: boolean;
  ready: boolean;
  campReady: boolean;
  spectator: boolean;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  shield: number;
  shieldUntil: number;
  nextStepAt: number;
  nextAtkAt: number;
  invulnUntil: number;
  abilityReadyAt: number;
  hasteFloor: boolean;
  dir: { dx: number; dy: number } | null;
  intent: Intent | null;
  downed: boolean;
  reviveMs: number;
  phoenixUsed: boolean;
  charmUsed: boolean;
  empowered: boolean;
  gold: number;
  items: Record<ItemId, number>;
  relics: RelicId[];
  modal: Modal | null;
  nextWispAt: number;
  nextSonarAt: number;
  nextRegenAt: number;
  stats: { gold: number; kills: number; digs: number; mines: number; flags: number; downs: number };
}

export interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  nextStepAt: number;
  nextAtkAt: number;
  windupUntil: number;
  windupTarget: string | null;
  asleep: boolean;
  wakeAt: number;
  burrowed: boolean;
  surfaceUntil: number;
  enraged: boolean;
  timers: Record<string, number>;
  summoned: boolean;
}

export interface Pickup { id: number; kind: PickupKind; x: number; y: number; value: number; shrine?: string }

export type Hidden =
  | { k: 'pickup'; kind: PickupKind; value: number; shrine?: string }
  | { k: 'enemy'; kind: EnemyKind }
  | { k: 'stairs' };

export interface Projectile { id: number; x: number; y: number; dx: number; dy: number; speed: number; dmg: number; kind: 'arrow' | 'sting' | 'bolt' }
export interface Bomb { id: number; x: number; y: number; at: number; radius: number; owner: string | null; dmgP: number; friendly: boolean }
export interface Telegraph { id: number; cells: number[]; at: number; start: number; dmg: number; kind: 'slam' | 'laser' | 'rock' }

export interface ShopOfferS { id: number; item: ShopItemId; relic?: RelicId; price: number; stock: number }

export interface ScheduledEvent { at: number; id: FloorEventId }
