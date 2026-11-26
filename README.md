# Minecrawl

A co-op multiplayer minesweeper roguelike that runs on Cloudflare Workers. Play it at https://minecrawl.vibeshit.workers.dev

Dig through 12 floors of a mine-riddled cave with up to 6 friends. Numbers tell you where the mines are; monsters hide under the tiles; explosions hurt everyone — including the monsters you lure into them. Pick a class, collect relics from chests and shrines, survive floor events, shop at camp, and beat three bosses.

- **5 classes** — Knight, Rogue, Sapper, Seer, Cleric — each with an active ability and a passive.
- **22 relics**, 3 consumables, 10 shrine events, 7 floor events, 6 floor modifiers.
- **12 monster types** including 3 bosses (the Mine King, the Hive Queen, the Abyssal Eye).
- Real-time co-op: revive downed friends, ping tiles, chat, shared flags.
- Mostly guess-free boards (a solver picks layouts that can be deduced from the spawn).
- Public room browser, quick play, and a global leaderboard.
- All art and sound are procedural — no asset files.

## Run locally

```sh
nix develop        # or: nix shell nixpkgs#nodejs_22
npm install
npm run dev        # http://localhost:8787
```

## Deploy

```sh
npx wrangler login
npm run deploy
```

See [AGENTS.md](AGENTS.md) for architecture and contribution workflow.

## License

[MIT](LICENSE)
