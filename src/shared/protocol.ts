// Wire protocol between client and GameRoom. JSON over WebSocket.
import type { ClassId, EnemyKind, FloorEventId, ItemId, ModifierId, PickupKind, RelicId, ShopItemId } from './content';

export type Difficulty = 'casual' | 'normal' | 'brutal';
export type Phase = 'lobby' | 'floor' | 'camp' | 'over';

// Cell codes in `cells` strings / deltas: 'h' hidden, '0'-'8' revealed number, 'x' crater (exploded mine), 'm' mine shown at floor end.
export type CellCode = string;

export interface LobbyPlayer { id: string; slot: number; name: string; cls: ClassId; ready: boolean; connected: boolean; color: string }

export interface PlayerInfo {
  id: string; slot: number; name: string; cls: ClassId; color: string; connected: boolean;
  gold: number; hp: number; maxHp: number; atk: number; items: Record<ItemId, number>; relics: RelicId[]; kills: number; abilityMs: number;
}

// Status bits for PlayerTick.s
export const PS_DOWNED = 1, PS_INVULN = 2, PS_EMPOWERED = 4, PS_STAIRS = 8, PS_SPECTATOR = 16;
export interface PlayerTick { id: string; x: number; y: number; hp: number; mhp: number; sh: number; s: number; cd: number; rv: number; det?: number }

// Status bits for EnemyView.s
export const ES_WINDUP = 1, ES_BURROWED = 2, ES_ASLEEP = 4, ES_ENRAGED = 8;
export interface EnemyView { id: number; k: EnemyKind; x: number; y: number; hp: number; mhp: number; s: number }
export interface ProjectileView { id: number; x: number; y: number; dx: number; dy: number; k: 'arrow' | 'sting' | 'bolt' }
export interface BombView { id: number; x: number; y: number; t: number; r: number }
export interface TelegraphView { id: number; cells: number[]; t: number; total: number }
export interface PickupView { id: number; k: PickupKind; x: number; y: number; v?: number; s?: string }

export type Fx =
  | { t: 'boom'; x: number; y: number; r: number }
  | { t: 'dmg'; x: number; y: number; n: number; p: boolean }
  | { t: 'heal'; x: number; y: number; n: number }
  | { t: 'gold'; x: number; y: number; n: number }
  | { t: 'dig'; x: number; y: number; n: number }
  | { t: 'hit'; id: string | number }
  | { t: 'die'; x: number; y: number; k: EnemyKind }
  | { t: 'swing'; x: number; y: number; tx: number; ty: number; c: string }
  | { t: 'text'; x: number; y: number; s: string; c: string }
  | { t: 'zap'; x: number; y: number; tx: number; ty: number }
  | { t: 'blink'; x: number; y: number; tx: number; ty: number }
  | { t: 'ping'; x: number; y: number; c: string }
  | { t: 'aura'; x: number; y: number; r: number; c: string }
  | { t: 'beam'; cells: number[] }
  | { t: 'sfx'; s: Sfx; x?: number; y?: number };

export type Sfx =
  | 'dig' | 'cascade' | 'flag' | 'unflag' | 'boom' | 'hit' | 'hurt' | 'coin' | 'pickup' | 'kill' | 'ability'
  | 'heal' | 'down' | 'revive' | 'stairs' | 'roar' | 'shrine' | 'event' | 'throw' | 'shoot' | 'buy' | 'error' | 'wake';

export interface HudInfo { stairs?: [number, number]; wraithIn: number; dark: number; rush: number; onStairs: number; needed: number; descendIn: number; bossHp?: number; bossMax?: number; bossName?: string }

export type ServerMsg =
  | { t: 'welcome'; you: string; token: string; code: string }
  | { t: 'lobby'; players: LobbyPlayer[]; host: string; isPublic: boolean; difficulty: Difficulty; daily: boolean; phase: Phase }
  | { t: 'party'; players: PlayerInfo[] }
  | {
      t: 'floor'; floor: number; act: number; w: number; h: number; cells: string; flags: [number, number][];
      marks: number[]; pickups: PickupView[]; mods: ModifierId[]; boss: boolean; stairs?: [number, number]; seed: number;
    }
  | {
      t: 'tick'; now: number; p: PlayerTick[]; e: EnemyView[]; pr: ProjectileView[]; b: BombView[]; tg: TelegraphView[];
      cells?: [number, CellCode][]; flags?: [number, number][]; marks?: number[]; padd?: PickupView[]; pdel?: number[];
      sense?: [number, PickupKind | 'enemy'][]; fx?: Fx[]; hud: HudInfo;
    }
  | { t: 'modal'; id: number; title: string; icon: string; text: string; options: { label: string; desc?: string; icon?: string }[] }
  | { t: 'modalClose'; id: number }
  | { t: 'camp'; nextFloor: number; offers: ShopOffer[]; ready: string[]; endsIn: number }
  | { t: 'toast'; text: string; kind?: 'good' | 'bad' | 'info' }
  | { t: 'banner'; title: string; sub: string; kind: 'floor' | 'event' | 'boss' | 'good' | 'bad'; event?: FloorEventId }
  | { t: 'chat'; name: string; color: string; text: string }
  | { t: 'over'; victory: boolean; floor: number; score: number; rank: number; seconds: number; stats: RunStat[]; daily?: string }
  | { t: 'error'; text: string };

export interface ShopOffer { id: number; item: ShopItemId; relic?: RelicId; price: number; stock: number }
export interface RunStat { name: string; cls: ClassId; color: string; gold: number; kills: number; digs: number; mines: number; flags: number; downs: number }

export type ClientMsg =
  | { t: 'hello'; name: string; token?: string; cls?: ClassId }
  | { t: 'cls'; cls: ClassId }
  | { t: 'ready'; v: boolean }
  | { t: 'start' }
  | { t: 'settings'; isPublic?: boolean; difficulty?: Difficulty; daily?: boolean }
  | { t: 'act'; x: number; y: number }
  | { t: 'flag'; x: number; y: number }
  | { t: 'dir'; dx: number; dy: number }
  | { t: 'ability'; x: number; y: number }
  | { t: 'item'; id: ItemId; x: number; y: number }
  | { t: 'ping'; x: number; y: number }
  | { t: 'chat'; text: string }
  | { t: 'choose'; id: number; opt: number }
  | { t: 'buy'; offer: number }
  | { t: 'campReady'; v: boolean }
  | { t: 'restart' }
  // Dev only: honoured when the room was opened from localhost (see AGENTS.md).
  | { t: 'cheat'; floor?: number; gold?: number; god?: boolean; camp?: boolean };

export interface RoomSummary { code: string; players: number; host: string; phase: Phase; floor: number }
export interface LeaderboardEntry { names: string[]; classes: ClassId[]; floor: number; score: number; victory: boolean; seconds: number; difficulty: Difficulty; at: number; daily?: string }
