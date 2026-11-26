export const TICK_MS = 50;
export const MAX_PLAYERS = 6;
export const FINAL_FLOOR = 12;
export const BOSS_FLOORS = [4, 8, 12];
export const REVIVE_MS = 3000;
export const DESCEND_COUNTDOWN_MS = 3000;
export const CAMP_TIMEOUT_MS = 90_000;
export const INVULN_MS = 700;
export const WINDUP_MS = 350;
export const BOMB_FUSE_MS = 1500;
export const BOMB_RANGE = 6;
export const WRAITH_FIRST_MS = 150_000;
export const WRAITH_EVERY_MS = 40_000;
export const NAME_MAX = 16;
export const CHAT_MAX = 140;

export const PLAYER_COLORS = ['#ffcc33', '#4fc3ff', '#ff6b8b', '#7dff7a', '#c38bff', '#ff9a3d'];

export const ACTS = [
  { name: 'The Shallows', hidden: '#6b5a48', hiddenHi: '#8a765f', floor: '#2a221c', floorAlt: '#2f2620', accent: '#e8b56a' },
  { name: 'Crystal Caverns', hidden: '#3f4f7a', hiddenHi: '#5a6fa3', floor: '#161b2e', floorAlt: '#1a2036', accent: '#8fd3ff' },
  { name: 'The Abyss', hidden: '#5a2a35', hiddenHi: '#7a3a48', floor: '#160c10', floorAlt: '#1c0f14', accent: '#ff5a6e' },
];

export function actOf(floor: number): number {
  return Math.min(2, Math.floor((floor - 1) / 4));
}
