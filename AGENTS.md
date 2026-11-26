# Minecrawl — agent guide

Co-op multiplayer minesweeper roguelike on Cloudflare Workers + Durable Objects. This repo is maintained by AI agents; this file is the source of truth for how to work in it. `CLAUDE.md` is a symlink to this file.

## Commands

The dev shell comes from `flake.nix` (`nix develop`, or prefix commands with `nix shell nixpkgs#nodejs_22 -c`).

| Command | What it does |
| --- | --- |
| `npm run dev` | `wrangler dev` on :8787. Rebuilds the client on changes to `src/client` / `src/shared`. |
| `npm run check` | Typecheck server (`tsconfig.json`) and client (`src/client/tsconfig.json`). Must pass before committing. |
| `npm run sim -- [runs] [players] [seconds]` | Headless bot simulation of the pure `Game` class. Catches crashes; prints floors reached and damage by source. |
| `npm run smoke -- [baseUrl] [seconds]` | End-to-end WebSocket test against a running dev server (2 clients, start, spam actions). |
| `npm run build` | Bundle the client to `public/app.js` (gitignored; wrangler's build step runs this). |
| `npm run deploy` | Deploy to Cloudflare. |

After changing `wrangler.jsonc`, run `npm run types` to regenerate `worker-configuration.d.ts`.

## Verifying changes

1. `npm run check`
2. `npm run sim -- 4 3 1500` for any server/game-logic change. No run may crash.
3. With `npm run dev` running: `npm run smoke`.
4. For visual/UI changes, screenshot with headless Chromium (Puppeteer works; keep it outside the repo, e.g. `/tmp`). Useful URLs:
   - `/?auto=1&name=Bot&cls=seer` creates a room and starts a solo run.
   - Dev cheats (only honoured when the page is served from `localhost`/`127.0.0.1`): `&floor=8` jump to a floor, `&god=1` 99 HP, `&gold=500`, `&camp=1` go to camp. Cheated runs never reach the leaderboard.
   - `window.__mc` exposes `{ state, renderer, send }` for driving the game from a test script (`renderer.toScreen(x, y)` gives pixel coords of a tile).

## Architecture

```
src/shared/      Used by both sides. Keep free of DOM and Cloudflare APIs.
  constants.ts   Tunables (tick rate, timers, act themes/colors).
  content.ts     Static content: classes, relics, items, enemies, modifiers, floor events, shrines (names/text/icons).
  protocol.ts    Every client<->server message type. JSON over WebSocket.
  rng.ts         Seeded PRNG + hash.
src/server/
  index.ts       Worker entry: /api/new, /api/rooms, /api/leaderboard, /api/room/:code/ws. Everything else = static assets.
  room.ts        GameRoom DO (one per room code). Owns sockets, runs a 50ms setInterval tick, fans out messages.
  registry.ts    Registry DO: public rooms list (rooms POST their summary on lobby changes).
  leaderboard.ts Leaderboard DO: top 50 runs. Only GameRoom writes to it.
  game/          Pure game simulation (no Cloudflare APIs) — runs in Node for scripts/sim.
    game.ts      Game class: players, phases (lobby/floor/camp/over), input handling, dig/chord/flag, damage,
                 explosions, pickups, descend, per-tick state broadcast.
    floor.ts     Grid data (mines, numbers, reveal state, flags, truth marks, hidden contents), generation,
                 no-guess solver used to pick solvable layouts.
    enemies.ts   Monster spawning, distance-field pathing, AI per kind, boss abilities.
    effects.ts   Class abilities, consumables, shrine outcomes, relic rolls, floor events, camp shop.
    types.ts     Server-side entity types.
src/client/      Vanilla TS + Canvas 2D, bundled by esbuild into public/app.js.
  main.ts        Routing, server message handling, input, fx dispatch, render loop.
  state.ts       Client mirror of server state (cells, entities, hud) + interpolation fields.
  render.ts      Canvas renderer (tiles, entities, telegraphs, fx, darkness, minimap).
  sprites.ts     All art is procedural canvas drawing — there are no image assets.
  ui.ts          DOM overlays: home, lobby, HUD, camp shop, game over, modals, banners, toasts, chat, help.
  fx.ts          Particles, floating text, rings, beams, shake.
  audio.ts       WebAudio-synthesized sound effects (no audio files).
  net.ts         WebSocket with reconnect; token per tab+room in sessionStorage.
public/          index.html, style.css (+ built app.js).
scripts/         build-client.mjs, sim.ts/sim.mjs, smoke.mjs.
```

## Game rules in one screen

- Players stand on uncovered tiles only; covered tiles are walls you dig from an adjacent tile. Clicking far away pathfinds (BFS) then acts.
- Digging a mine explodes (3x3, 5x5 on Volatile floors) hurting players and monsters; the tile becomes a crater, which counts as a known mine for numbers/chords.
- Bombs (and goblin bombs, falling rocks) reveal safe tiles in their blast and set off mines inside it (mine blasts don't chain further).
- "Marks" are server-truth mine markers (Seer, scrolls, Tremor, Oracle, Sonar). Flags are player guesses. Both block digging.
- Hidden cell contents (`Floor.content`) are never sent to clients, except via `sense` to a Seer/Tremor Sense player within 3 tiles. Sleeping mimics are sent as fake chest pickups (negative id) until they wake.
- Validate every client-supplied id with `Object.hasOwn(TABLE, id)` (plain `TABLE[id]` accepts `'constructor'`, `'toString'`, ...).
- Stairs are hidden on a far safe tile (boss floors: appear when the boss dies). All living connected players must stand on them for 3s.
- Wraiths spawn on a timer per floor (HUD shows it). Floor events fire every ~40-70s. Bosses on floors 4, 8, 12; beating floor 12 wins.
- Downed players are revived by standing adjacent (3s). All players downed = run over. Between floors: camp shop with per-player gold.

## Conventions

- Server is authoritative. The client only sends intents (`act`, `flag`, `dir`, `ability`, `item`, ...). Never trust client data: validate coordinates with `Game.validXY`.
- Game time is `Game.now` (ms). `GameRoom` sets it before every `tick` and every `handle`/`join`/`leave`. Never call `Date.now()` inside `game/`.
- Per-tick state goes out in one `tick` message (deltas for cells/flags/marks/pickups, full lists for small entity sets). Visual/audio feedback goes through `Game.emit(fx)` — the client turns `Fx` into particles/sounds in `main.ts#handleFx`.
- Call `game.dirtyParty()` whenever gold/items/relics/hp-outside-ticks change; the party message is flushed on the next tick (or `flushParty()` in camp).
- Content ids in `shared/content.ts` must match the `switch` statements in `effects.ts` / `enemies.ts` / `sprites.ts`. Adding content:
  - Relic: add to `RelicId` + `RELICS`, implement via `g.has(p, 'id')` checks where relevant.
  - Enemy: add to `EnemyKind` + `ENEMIES`, a pool weight in `floor.ts#ENEMY_POOLS`, AI branches in `enemies.ts`, a sprite case in `sprites.ts#drawEnemy`, particle colors in `main.ts#ENEMY_COLORS`.
  - Shrine: add to `ShrineId` + `SHRINES`, outcome in `effects.ts#chooseShrine` (return `true` to keep the shrine).
  - Floor event: add to `FloorEventId` + `FLOOR_EVENTS`, weight in `scheduleFloorEvents`, effect in `runFloorEvent`.
- Style: 2-space indent, single quotes, semicolons, no frameworks on the client, no new dependencies without a strong reason.
- Commit in small, focused steps with a descriptive message.
