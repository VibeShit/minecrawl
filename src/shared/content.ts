// Static game content shared by server (rules) and client (names, text, icons).
// Server-side effects live in src/server/game/*; keep ids in sync.

export type ClassId = 'knight' | 'rogue' | 'sapper' | 'seer' | 'cleric';

export interface ClassDef {
  id: ClassId;
  name: string;
  icon: string;
  color: string;
  maxHp: number;
  atk: number;
  stepMs: number;
  ability: { name: string; desc: string; cooldownMs: number; range: number; targeted: boolean };
  passive: string;
}

export const CLASSES: Record<ClassId, ClassDef> = {
  knight: {
    id: 'knight', name: 'Knight', icon: '🛡️', color: '#c9d6e8', maxHp: 8, atk: 2, stepMs: 150,
    ability: { name: 'Bulwark', desc: 'You and allies within 3 tiles gain 3 shield for 8s.', cooldownMs: 18000, range: 0, targeted: false },
    passive: 'Sturdy: +2 max HP and +1 attack.',
  },
  rogue: {
    id: 'rogue', name: 'Rogue', icon: '🗡️', color: '#9cff8a', maxHp: 5, atk: 1, stepMs: 115,
    ability: { name: 'Shadowstep', desc: 'Blink to a revealed tile within 5. Your next hit deals triple damage.', cooldownMs: 7000, range: 5, targeted: true },
    passive: 'Nimble: fastest mover, +25% gold, 25% chance to dodge.',
  },
  sapper: {
    id: 'sapper', name: 'Sapper', icon: '💣', color: '#ffb35c', maxHp: 6, atk: 1, stepMs: 140,
    ability: { name: 'Detonate', desc: 'Target a hidden tile within 6. A mine explodes harmlessly to allies; otherwise the tile is safely dug.', cooldownMs: 11000, range: 6, targeted: true },
    passive: 'Demolitions: +1 bomb each floor, half damage from explosions.',
  },
  seer: {
    id: 'seer', name: 'Seer', icon: '🔮', color: '#c99bff', maxHp: 5, atk: 1, stepMs: 140,
    ability: { name: 'Scry', desc: 'Reveal the truth of a 3x3 area within 8: mines are marked, secrets shown.', cooldownMs: 14000, range: 8, targeted: true },
    passive: 'Second Sight: senses hidden monsters and treasure within 3 tiles.',
  },
  cleric: {
    id: 'cleric', name: 'Cleric', icon: '✨', color: '#fff2a8', maxHp: 6, atk: 1, stepMs: 140,
    ability: { name: 'Sanctuary', desc: 'Heal 2 to everyone within 3 tiles and instantly revive downed allies there.', cooldownMs: 20000, range: 0, targeted: false },
    passive: 'Devotion: revives allies twice as fast, regenerates 1 HP every 25s.',
  },
};

export type RelicId =
  | 'boots' | 'heart' | 'whetstone' | 'charm' | 'magnet' | 'fangs' | 'thorns' | 'bombbag' | 'map'
  | 'bounty' | 'phoenix' | 'hourglass' | 'tremor' | 'glass' | 'greed' | 'detector' | 'plate'
  | 'wisp' | 'sprout' | 'dowsing' | 'sonar' | 'quiver';

export interface RelicDef { id: RelicId; name: string; icon: string; desc: string; rarity: 1 | 2 | 3 }

export const RELICS: Record<RelicId, RelicDef> = {
  boots: { id: 'boots', name: 'Swift Boots', icon: '👢', desc: 'Move 20% faster.', rarity: 1 },
  heart: { id: 'heart', name: 'Heart Container', icon: '❤️', desc: '+2 max HP and heal 2.', rarity: 1 },
  whetstone: { id: 'whetstone', name: 'Whetstone', icon: '🪨', desc: '+1 attack damage.', rarity: 1 },
  charm: { id: 'charm', name: 'Lucky Clover', icon: '🍀', desc: 'The first mine you trigger each floor deals no damage to you.', rarity: 2 },
  magnet: { id: 'magnet', name: 'Lodestone', icon: '🧲', desc: 'Collect gold and items within 2 tiles.', rarity: 1 },
  fangs: { id: 'fangs', name: 'Vampire Fang', icon: '🦷', desc: '30% chance to heal 1 when you kill a monster.', rarity: 2 },
  thorns: { id: 'thorns', name: 'Thorn Mail', icon: '🌵', desc: 'Monsters that hit you take 2 damage.', rarity: 1 },
  bombbag: { id: 'bombbag', name: 'Bomb Bag', icon: '🎒', desc: '+2 bombs each floor. Your bombs blast 5x5.', rarity: 2 },
  map: { id: 'map', name: "Cartographer's Map", icon: '🗺️', desc: 'The stairs are marked at the start of each floor.', rarity: 1 },
  bounty: { id: 'bounty', name: 'Flag Bounty', icon: '🚩', desc: '+3 gold for every correct flag you placed when a floor ends.', rarity: 1 },
  phoenix: { id: 'phoenix', name: 'Phoenix Feather', icon: '🪶', desc: 'Once: when downed, rise again at full HP.', rarity: 3 },
  hourglass: { id: 'hourglass', name: 'Hourglass', icon: '⏳', desc: 'Ability cooldown -35%.', rarity: 2 },
  tremor: { id: 'tremor', name: 'Tremor Sense', icon: '👂', desc: 'Sense hidden monsters and treasure within 3 tiles.', rarity: 1 },
  glass: { id: 'glass', name: 'Glass Cannon', icon: '🔪', desc: '+2 attack damage, -2 max HP.', rarity: 2 },
  greed: { id: 'greed', name: 'Greedy Gloves', icon: '🧤', desc: '+60% gold, but mines hurt you 1 more.', rarity: 1 },
  detector: { id: 'detector', name: 'Mine Detector', icon: '📡', desc: 'Shows how many mines lie within 2 tiles of you.', rarity: 2 },
  plate: { id: 'plate', name: 'Blast Plate', icon: '🦺', desc: 'Explosions deal 1 less damage to you.', rarity: 1 },
  wisp: { id: 'wisp', name: 'Guardian Wisp', icon: '🔥', desc: 'A wisp zaps an adjacent monster every 1.5s.', rarity: 2 },
  sprout: { id: 'sprout', name: 'Regrowth Seed', icon: '🌱', desc: 'Heal 2 at the start of every floor.', rarity: 1 },
  dowsing: { id: 'dowsing', name: 'Dowsing Rod', icon: '🪄', desc: 'Digging has a 12% chance to unearth gold.', rarity: 1 },
  sonar: { id: 'sonar', name: 'Sonar Shell', icon: '🐚', desc: 'Every 20s, marks the nearest unmarked mine.', rarity: 3 },
  quiver: { id: 'quiver', name: 'Sling', icon: '🎯', desc: 'Your attacks reach 2 tiles away.', rarity: 2 },
};

export type ItemId = 'potion' | 'bomb' | 'scroll';
export interface ItemDef { id: ItemId; name: string; icon: string; key: string; desc: string; max: number }
export const ITEMS: Record<ItemId, ItemDef> = {
  potion: { id: 'potion', name: 'Potion', icon: '🧪', key: '1', desc: 'Heal 3 HP.', max: 5 },
  bomb: { id: 'bomb', name: 'Bomb', icon: '💣', key: '2', desc: 'Throw at a tile (range 6). Blasts 3x3 after a short fuse, revealing tiles and setting off mines.', max: 9 },
  scroll: { id: 'scroll', name: 'Scroll of Insight', icon: '📜', desc: 'Marks the 4 mines nearest to you.', key: '3', max: 5 },
};
export const ITEM_ORDER: ItemId[] = ['potion', 'bomb', 'scroll'];

export type EnemyKind =
  | 'slime' | 'bat' | 'skeleton' | 'mole' | 'goblin' | 'mimic' | 'wraith' | 'golem' | 'spider'
  | 'king' | 'queen' | 'eye';

export interface EnemyDef {
  kind: EnemyKind; name: string; hp: number; dmg: number; stepMs: number; atkMs: number;
  gold: number; flying?: boolean; burrow?: boolean; phase?: boolean; boss?: boolean; size?: number; desc: string;
}

export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  slime: { kind: 'slime', name: 'Slime', hp: 2, dmg: 1, stepMs: 480, atkMs: 900, gold: 2, desc: 'Slow and squishy. Crawls toward you over uncovered ground.' },
  bat: { kind: 'bat', name: 'Bat', hp: 1, dmg: 1, stepMs: 230, atkMs: 900, gold: 2, flying: true, desc: 'Fast and erratic. Flies over covered tiles.' },
  skeleton: { kind: 'skeleton', name: 'Skeleton Archer', hp: 3, dmg: 1, stepMs: 520, atkMs: 1800, gold: 4, desc: 'Shoots arrows along straight lines. Covered tiles block its shots.' },
  mole: { kind: 'mole', name: 'Mole', hp: 2, dmg: 1, stepMs: 330, atkMs: 1000, gold: 3, burrow: true, desc: 'Burrows through anything and pops up next to you. Hit it while it is above ground.' },
  goblin: { kind: 'goblin', name: 'Goblin Bomber', hp: 2, dmg: 2, stepMs: 400, atkMs: 4200, gold: 5, desc: 'Lobs bombs at you from range — bombs also set off nearby mines!' },
  mimic: { kind: 'mimic', name: 'Mimic', hp: 6, dmg: 2, stepMs: 320, atkMs: 1000, gold: 15, desc: 'Looks exactly like a treasure chest. Wakes when you get close.' },
  wraith: { kind: 'wraith', name: 'Wraith', hp: 8, dmg: 2, stepMs: 620, atkMs: 1200, gold: 10, phase: true, desc: 'Comes for parties that linger. Passes through walls.' },
  golem: { kind: 'golem', name: 'Crystal Golem', hp: 7, dmg: 2, stepMs: 700, atkMs: 1400, gold: 8, desc: 'Slow but heavy: its slam hits everyone next to it.' },
  spider: { kind: 'spider', name: 'Cave Spider', hp: 2, dmg: 1, stepMs: 260, atkMs: 800, gold: 3, desc: 'Quick skittering biter.' },
  king: { kind: 'king', name: 'The Mine King', hp: 34, dmg: 2, stepMs: 520, atkMs: 1100, gold: 60, boss: true, desc: 'Summons slimes and slams the ground around it. Lure it into mine blasts.' },
  queen: { kind: 'queen', name: 'The Hive Queen', hp: 48, dmg: 2, stepMs: 380, atkMs: 1000, gold: 90, boss: true, flying: true, desc: 'Flies, summons bats and fires stingers in every direction.' },
  eye: { kind: 'eye', name: 'The Abyssal Eye', hp: 64, dmg: 3, stepMs: 900, atkMs: 1200, gold: 150, boss: true, flying: true, desc: 'Fires lasers along your row and column, teleports, and calls wraiths.' },
};

export type PickupKind = 'gold' | 'potion' | 'bomb' | 'scroll' | 'chest' | 'shrine' | 'heart' | 'stairs';

export type ModifierId = 'fog' | 'volatile' | 'treasure' | 'infested' | 'dense' | 'haste';
export const MODIFIERS: Record<ModifierId, { name: string; desc: string; icon: string }> = {
  fog: { name: 'Fog', desc: 'Numbers are only visible near the party.', icon: '🌫️' },
  volatile: { name: 'Volatile', desc: 'Mines blast in a 5x5 area.', icon: '☢️' },
  treasure: { name: 'Treasure Vault', desc: 'Double gold.', icon: '💰' },
  infested: { name: 'Infested', desc: 'Twice the monsters.', icon: '🕷️' },
  dense: { name: 'Dense', desc: 'More mines, more gold.', icon: '🧨' },
  haste: { name: 'Haste', desc: 'Everyone moves 25% faster.', icon: '⚡' },
};

export type FloorEventId = 'tremor' | 'swarm' | 'goldrush' | 'darkness' | 'meteor' | 'cavein' | 'blessing';
export const FLOOR_EVENTS: Record<FloorEventId, { name: string; desc: string; good: boolean }> = {
  tremor: { name: 'Tremor', desc: 'The ground shakes loose some secrets: mines marked!', good: true },
  swarm: { name: 'Swarm!', desc: 'A swarm of bats pours from the walls.', good: false },
  goldrush: { name: 'Gold Rush', desc: 'Every tile dug yields gold for 20s!', good: true },
  darkness: { name: 'Darkness', desc: 'The lights go out...', good: false },
  meteor: { name: 'Cave-in Rocks', desc: 'Rocks are falling! Watch the red tiles.', good: false },
  cavein: { name: 'Collapse', desc: 'Part of the cave collapses and must be dug again.', good: false },
  blessing: { name: 'Blessing', desc: 'A warm light heals the party.', good: true },
};

export type ShrineId =
  | 'altar' | 'fountain' | 'gambler' | 'oracle' | 'cursed' | 'armory' | 'adventurer' | 'mirror' | 'mushroom' | 'totem';

export interface ShrineDef { id: ShrineId; name: string; icon: string; text: string; options: string[] }
export const SHRINES: Record<ShrineId, ShrineDef> = {
  altar: { id: 'altar', name: 'Blood Altar', icon: '🩸', text: 'A stone altar, stained dark. It hungers.', options: ['Offer blood (-1 max HP, gain a relic)', 'Walk away'] },
  fountain: { id: 'fountain', name: 'Fountain', icon: '⛲', text: 'Clear water bubbles from the rock.', options: ['Drink (heal to full)', 'Bottle it (+2 potions)'] },
  gambler: { id: 'gambler', name: "Gambler's Idol", icon: '🎲', text: 'A grinning idol holds out a cup of dice.', options: ['Bet 10 gold (55%: win 25)', 'Bet it all (50%: double or lose half)', 'Walk away'] },
  oracle: { id: 'oracle', name: 'Oracle', icon: '👁️', text: 'A blind statue whispers. It will answer one question.', options: ['Where are the mines? (mark mines nearby)', 'Where is the exit? (reveal stairs)'] },
  cursed: { id: 'cursed', name: 'Cursed Chest', icon: '⚰️', text: 'A chest wrapped in chains. Something scratches inside.', options: ['Open it (relic + monsters)', 'Leave it'] },
  armory: { id: 'armory', name: 'Forgotten Armory', icon: '⚔️', text: 'Rusted racks, but some supplies remain.', options: ['Take bombs (+3 bombs)', 'Take supplies (+1 potion, +1 scroll)'] },
  adventurer: { id: 'adventurer', name: 'Lost Adventurer', icon: '🧔', text: 'A wounded adventurer begs for help.', options: ['Help (-10 gold, party heals 2)', 'Rob them (+25 gold... but at what cost?)'] },
  mirror: { id: 'mirror', name: 'Mirror of Fate', icon: '🪞', text: 'Your reflection smiles back. It is not you.', options: ['Step through (-2 max HP, gain 2 relics)', 'Shatter it (+15 gold)'] },
  mushroom: { id: 'mushroom', name: 'Glowing Mushroom', icon: '🍄', text: 'It pulses with a soft light. Smells... edible?', options: ['Eat it (???)', 'Leave it'] },
  totem: { id: 'totem', name: 'Ancient Totem', icon: '🗿', text: 'A totem hums with old power.', options: ['Pray (party: reset abilities, +2 shield)', 'Chip off a gem (+20 gold)'] },
};

export type ShopItemId = 'potion' | 'bomb' | 'scroll' | 'maxhp' | 'heal' | 'relic' | 'reroll';
