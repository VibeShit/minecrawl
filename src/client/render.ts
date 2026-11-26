// Canvas renderer for the dungeon floor. Reads ClientState + fx; never mutates game state.
import { ACTS, PLAYER_COLORS } from '../shared/constants';
import { CLASSES, ENEMIES, SHRINES } from '../shared/content';
import type { PickupKind } from '../shared/content';
import { ES_ASLEEP, ES_BURROWED, ES_ENRAGED, ES_WINDUP, PS_DOWNED, PS_EMPOWERED, PS_INVULN, PS_SPECTATOR } from '../shared/protocol';
import { hash2 } from '../shared/rng';
import { fx, updateFx } from './fx';
import { drawBombSprite, drawEnemy, drawFlag, drawGhost, drawMineMark, drawPickup, drawPlayer } from './sprites';
import { state } from './state';

const NUM_COLORS = ['', '#5fb0ff', '#6be07a', '#ff6b6b', '#c08bff', '#ffb347', '#4fe0d0', '#f0f0f0', '#b0b0b0'];

const PICKUP_NAMES: Record<PickupKind, string> = {
  gold: 'Gold', potion: 'Potion', bomb: 'Bomb', scroll: 'Scroll of Insight', heart: 'Heart Container (+1 max HP)',
  chest: 'Treasure chest', shrine: 'Shrine', stairs: 'Stairs down',
};

export interface Aim { kind: 'ability' | 'bomb'; range: number; radius: number }

export class Renderer {
  c: CanvasRenderingContext2D;
  W = 0;
  H = 0;
  dpr = 1;
  camX = 0;
  camY = 0;
  zoom = 1;
  ts = 40;
  mouseX = -1;
  mouseY = -1;
  aim: Aim | null = null;
  camOverride: [number, number] | null = null;
  fade = 0;
  /** Pixels at the bottom of the screen covered by the HUD bar; the camera keeps the focus above it. */
  padBottom = 0;
  private darkCanvas = document.createElement('canvas');

  constructor(public canvas: HTMLCanvasElement) {
    this.c = canvas.getContext('2d')!;
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize(): void {
    this.dpr = Math.min(2, devicePixelRatio || 1);
    this.W = innerWidth;
    this.H = innerHeight;
    this.canvas.width = this.W * this.dpr;
    this.canvas.height = this.H * this.dpr;
    this.darkCanvas.width = this.canvas.width;
    this.darkCanvas.height = this.canvas.height;
  }

  baseTile(): number {
    const touch = matchMedia('(pointer: coarse)').matches;
    return Math.max(touch ? 34 : 26, Math.min(56, Math.min(this.W / 22, this.H / 14)));
  }

  toScreen(x: number, y: number): [number, number] {
    return [(x - this.camX) * this.ts + this.W / 2, (y - this.camY) * this.ts + this.H / 2];
  }
  toTile(sx: number, sy: number): [number, number] {
    return [Math.round((sx - this.W / 2) / this.ts + this.camX), Math.round((sy - this.H / 2) / this.ts + this.camY)];
  }
  hoverTile(): [number, number] | null {
    if (this.mouseX < 0) return null;
    const [x, y] = this.toTile(this.mouseX, this.mouseY);
    return state.inb(x, y) ? [x, y] : null;
  }

  private focus(): [number, number] {
    const me = state.me();
    if (me && !(me.s & PS_SPECTATOR) && !(me.s & PS_DOWNED)) return [me.rx, me.ry];
    const alive = [...state.players.values()].filter((p) => !(p.s & PS_DOWNED) && !(p.s & PS_SPECTATOR));
    const list = alive.length ? alive : [...state.players.values()];
    if (!list.length) return [state.w / 2, state.h / 2];
    return [list.reduce((s, p) => s + p.rx, 0) / list.length, list.reduce((s, p) => s + p.ry, 0) / list.length];
  }

  draw(dt: number, t: number): void {
    const c = this.c;
    updateFx(dt);
    // smooth entity positions
    const k = 1 - Math.exp(-dt * 18);
    for (const p of state.players.values()) {
      p.rx += (p.x - p.rx) * k;
      p.ry += (p.y - p.ry) * k;
    }
    for (const e of state.enemies.values()) {
      e.rx += (e.x - e.rx) * k;
      e.ry += (e.y - e.ry) * k;
    }
    this.ts = this.baseTile() * this.zoom;
    const [fx0, fy0] = this.focus();
    // keep the board on screen where possible
    // follow the focus but stop at the board edges (with a 1-tile margin), treating `pad` px at the far edge as covered
    const clampAxis = (f: number, view: number, size: number, pad: number) => {
      const half = view / this.ts / 2;
      const p = pad / this.ts;
      if (half * 2 - p >= size + 2) return (size - 1) / 2 + p / 2;
      return Math.max(half - 1.5, Math.min(size - half + 0.5 + p, f + p / 2));
    };
    const cx = clampAxis(fx0, this.W, state.w, 0);
    const cy = clampAxis(fy0, this.H, state.h, this.camOverride ? 0 : this.padBottom);
    const ck = 1 - Math.exp(-dt * 8);
    if (Math.abs(this.camX - cx) > 20 || Math.abs(this.camY - cy) > 20) {
      this.camX = cx;
      this.camY = cy;
    }
    this.camX += (cx - this.camX) * ck;
    this.camY += (cy - this.camY) * ck;
    if (this.camOverride) [this.camX, this.camY] = this.camOverride;

    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const act = ACTS[state.act] ?? ACTS[0];
    c.fillStyle = '#070506';
    c.fillRect(0, 0, this.W, this.H);
    if (!state.w) return;

    c.save();
    if (fx.shake > 0) c.translate((Math.random() - 0.5) * fx.shake * 14, (Math.random() - 0.5) * fx.shake * 14);

    const ts = this.ts;
    const x0 = Math.max(0, Math.floor(this.camX - this.W / 2 / ts) - 1);
    const x1 = Math.min(state.w - 1, Math.ceil(this.camX + this.W / 2 / ts) + 1);
    const y0 = Math.max(0, Math.floor(this.camY - this.H / 2 / ts) - 1);
    const y1 = Math.min(state.h - 1, Math.ceil(this.camY + this.H / 2 / ts) + 1);
    const now = performance.now();
    const fog = state.mods.includes('fog');
    const lit = [...state.players.values()].filter((p) => !(p.s & PS_SPECTATOR));

    // board border
    const [bx, by] = this.toScreen(-0.5, -0.5);
    c.fillStyle = '#000';
    c.fillRect(bx - ts * 0.25, by - ts * 0.25, state.w * ts + ts * 0.5, state.h * ts + ts * 0.5);

    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const numFont = `700 ${Math.round(ts * 0.58)}px 'Pixelify Sans', sans-serif`;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = state.idx(x, y);
        const code = state.cells[i];
        const [sx, sy] = this.toScreen(x, y);
        const l = sx - ts / 2, tp = sy - ts / 2;
        if (code === 'h') {
          this.drawHidden(l, tp, ts, x, y, act);
          continue;
        }
        const rAt = state.revealedAt.get(i);
        const age = rAt ? (now - rAt) / 1000 : 1;
        if (age < 0) {
          this.drawHidden(l, tp, ts, x, y, act);
          continue;
        }
        c.fillStyle = (x + y) % 2 ? act.floor : act.floorAlt;
        c.fillRect(l, tp, ts + 0.5, ts + 0.5);
        const hsh = hash2(x, y, state.seed);
        if (hsh > 0.8) {
          c.fillStyle = 'rgba(255,255,255,0.025)';
          c.fillRect(l + ts * hsh * 0.5, tp + ts * 0.3, ts * 0.2, ts * 0.06);
        }
        if (age < 0.35) {
          // pop-in: shrinking cover
          const a = 1 - age / 0.35;
          c.globalAlpha = a;
          const inset = (1 - a) * ts * 0.5;
          c.fillStyle = act.hiddenHi;
          c.fillRect(l + inset, tp + inset, ts - inset * 2, ts - inset * 2);
          c.globalAlpha = 1;
        }
        if (code === 'x') {
          const g = c.createRadialGradient(sx, sy, 0, sx, sy, ts * 0.5);
          g.addColorStop(0, '#000');
          g.addColorStop(0.6, 'rgba(20,10,5,.9)');
          g.addColorStop(1, 'rgba(60,30,10,0)');
          c.fillStyle = g;
          c.fillRect(l, tp, ts, ts);
          for (let q = 0; q < 3; q++) {
            c.fillStyle = '#3a2a20';
            c.fillRect(sx + (hash2(x, y, q) - 0.5) * ts * 0.7, sy + (hash2(y, x, q) - 0.5) * ts * 0.7, ts * 0.08, ts * 0.08);
          }
          continue;
        }
        const n = +code;
        if (n > 0) {
          if (fog && !lit.some((p) => Math.hypot(p.rx - x, p.ry - y) < 4.5)) continue;
          const satisfied = this.knownAround(i, x, y) === n;
          c.font = numFont;
          c.globalAlpha = satisfied ? 0.38 : 1;
          c.fillStyle = 'rgba(0,0,0,.5)';
          c.fillText(code, sx + ts * 0.03, sy + ts * 0.06);
          c.fillStyle = NUM_COLORS[n];
          c.fillText(code, sx, sy + ts * 0.03);
          c.globalAlpha = 1;
        }
      }
    }

    // marks, flags, senses, stairs hint
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = state.idx(x, y);
        if (state.cells[i] !== 'h') continue;
        const [sx, sy] = this.toScreen(x, y);
        if (state.marks[i]) drawMineMark(c, sx, sy, ts, t + i);
        else if (state.flags[i] >= 0) drawFlag(c, sx, sy, ts, t, PLAYER_COLORS[state.flags[i] % PLAYER_COLORS.length]);
      }
    }
    c.font = `${Math.round(ts * 0.36)}px sans-serif`;
    for (const [i, k] of state.sense) {
      if (state.cells[i] !== 'h') continue;
      const [sx, sy] = this.toScreen(i % state.w, Math.floor(i / state.w));
      c.globalAlpha = 0.45 + Math.sin(t * 4 + i) * 0.15;
      const glyph = k === 'enemy' ? '☠' : k === 'stairs' ? '🪜' : k === 'gold' ? '🪙' : k === 'chest' ? '🧰' : k === 'shrine' ? '✨' : '✦';
      c.fillText(glyph, sx + ts * 0.22, sy - ts * 0.22);
      c.globalAlpha = 1;
    }
    if (state.hud.stairs) {
      const [x, y] = state.hud.stairs;
      if (state.cells[state.idx(x, y)] === 'h') {
        const [sx, sy] = this.toScreen(x, y);
        c.strokeStyle = `rgba(255,226,122,${0.5 + Math.sin(t * 4) * 0.3})`;
        c.lineWidth = 3;
        c.setLineDash([6, 4]);
        c.strokeRect(sx - ts * 0.42, sy - ts * 0.42, ts * 0.84, ts * 0.84);
        c.setLineDash([]);
        c.fillText('🪜', sx, sy);
      }
    }

    // telegraphs
    for (const tg of state.telegraphs) {
      const p = 1 - Math.max(0, tg.t) / Math.max(1, tg.total);
      for (const i of tg.cells) {
        const x = i % state.w, y = Math.floor(i / state.w);
        if (x < x0 || x > x1 || y < y0 || y > y1) continue;
        const [sx, sy] = this.toScreen(x, y);
        c.fillStyle = `rgba(255,40,40,${0.15 + p * 0.35 + Math.sin(t * 20) * 0.05})`;
        c.fillRect(sx - ts / 2, sy - ts / 2, ts, ts);
        c.strokeStyle = 'rgba(255,90,90,.7)';
        c.lineWidth = 1;
        c.strokeRect(sx - ts / 2 + 1, sy - ts / 2 + 1, ts - 2, ts - 2);
        c.fillStyle = 'rgba(255,60,60,.45)';
        const inner = ts * p * 0.9;
        c.fillRect(sx - inner / 2, sy - inner / 2, inner, inner);
      }
    }
    // laser beams
    for (const b of fx.beams) {
      c.fillStyle = `rgba(255,${120 + b.life * 200},${120 + b.life * 200},${Math.min(1, b.life * 3)})`;
      for (const i of b.cells) {
        const [sx, sy] = this.toScreen(i % state.w, Math.floor(i / state.w));
        c.fillRect(sx - ts / 2, sy - ts * 0.3, ts, ts * 0.6);
      }
    }

    // aim preview + hover
    if (!this.camOverride) this.drawHover(t);

    // entities sorted by y
    type D = { y: number; f: () => void };
    const list: D[] = [];
    for (const pk of state.pickups.values()) {
      if (pk.x < x0 || pk.x > x1 || pk.y < y0 || pk.y > y1) continue;
      const [sx, sy] = this.toScreen(pk.x, pk.y);
      list.push({ y: pk.y - (pk.k === 'stairs' ? 0.5 : 0.1), f: () => drawPickup(c, pk.k, sx, sy, ts, t, pk.id, pk.s) });
    }
    for (const e of state.enemies.values()) {
      const [sx, sy] = this.toScreen(e.rx, e.ry);
      const def = ENEMIES[e.k];
      list.push({
        y: e.ry,
        f: () => {
          const flash = now - e.hitAt < 120;
          drawEnemy(c, e.k, sx, sy, ts, t, { windup: !!(e.s & ES_WINDUP), asleep: !!(e.s & ES_ASLEEP), enraged: !!(e.s & ES_ENRAGED), burrowed: !!(e.s & ES_BURROWED), id: e.id });
          if (flash) {
            c.save();
            c.globalCompositeOperation = 'lighter';
            c.fillStyle = 'rgba(255,255,255,.5)';
            c.beginPath();
            c.arc(sx, sy, ts * (def.boss ? 0.5 : 0.3), 0, Math.PI * 2);
            c.fill();
            c.restore();
          }
          if (e.s & ES_WINDUP) {
            c.fillStyle = '#ff3b3b';
            c.font = `900 ${Math.round(ts * 0.42)}px 'Pixelify Sans', sans-serif`;
            c.fillText('!', sx, sy - ts * (def.boss ? 0.95 : 0.55));
          }
          if (!def.boss && e.hp < e.mhp && !(e.s & ES_BURROWED)) {
            const w = ts * 0.6;
            c.fillStyle = 'rgba(0,0,0,.6)';
            c.fillRect(sx - w / 2, sy - ts * 0.5, w, 4);
            c.fillStyle = '#ff5a5a';
            c.fillRect(sx - w / 2, sy - ts * 0.5, (w * e.hp) / e.mhp, 4);
          }
        },
      });
    }
    // fan out players sharing a tile so everyone stays visible
    const stacks = new Map<number, string[]>();
    for (const p of state.players.values()) {
      if (p.s & PS_SPECTATOR) continue;
      const k = state.idx(p.x, p.y);
      stacks.set(k, [...(stacks.get(k) ?? []), p.id]);
    }
    for (const p of state.players.values()) {
      const info = state.party.get(p.id);
      if (!info) continue;
      const stack = stacks.get(state.idx(p.x, p.y)) ?? [p.id];
      const n = stack.length, k = stack.indexOf(p.id);
      const ox = n > 1 ? Math.cos((k / n) * Math.PI * 2) * 0.22 : 0, oy = n > 1 ? Math.sin((k / n) * Math.PI * 2) * 0.12 : 0;
      const [sx, sy] = this.toScreen(p.rx + ox, p.ry + oy);
      list.push({ y: p.ry + oy + 0.01, f: () => this.drawPlayerEntity(p, info, sx, sy, t, now, n > 1 ? k : 0) });
    }
    list.sort((a, b) => a.y - b.y);
    for (const d of list) d.f();

    // bombs
    for (const b of state.bombs) {
      const [sx, sy] = this.toScreen(b.x, b.y);
      const urgency = 1 - Math.min(1, b.t / 1500);
      c.strokeStyle = `rgba(255,${120 - urgency * 100},60,${0.3 + Math.abs(Math.sin(t * (6 + urgency * 20))) * 0.5})`;
      c.lineWidth = 2;
      c.strokeRect(sx - ts * (b.r + 0.5), sy - ts * (b.r + 0.5), ts * (b.r * 2 + 1), ts * (b.r * 2 + 1));
      drawBombSprite(c, sx, sy, ts * (1 + Math.sin(t * 20) * 0.04 * urgency), t, true);
    }
    // projectiles
    for (const pr of state.projectiles) {
      const [sx, sy] = this.toScreen(pr.x, pr.y);
      if (pr.k === 'arrow') {
        c.strokeStyle = '#e8dcc0';
        c.lineWidth = Math.max(2, ts * 0.05);
        c.beginPath();
        c.moveTo(sx - pr.dx * ts * 0.3, sy - pr.dy * ts * 0.3);
        c.lineTo(sx + pr.dx * ts * 0.2, sy + pr.dy * ts * 0.2);
        c.stroke();
      } else {
        c.fillStyle = pr.k === 'sting' ? '#ffd23a' : '#c99bff';
        c.beginPath();
        c.arc(sx, sy, ts * 0.1, 0, Math.PI * 2);
        c.fill();
      }
    }

    this.drawFx(t);
    c.restore();
    if (!this.camOverride && !this.aim) this.drawHoverLabel();

    // darkness
    if (state.hud.dark > 0) this.drawDarkness(Math.min(1, state.hud.dark / 1500));
    // vignette
    const vg = c.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.35, this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.55)');
    c.fillStyle = vg;
    c.fillRect(0, 0, this.W, this.H);
    const me = state.me();
    if (!this.camOverride && me && !(me.s & (PS_DOWNED | PS_SPECTATOR)) && me.hp <= Math.max(1, Math.floor(me.mhp / 4))) {
      // low health: pulsing red edges
      const a = 0.25 + Math.sin(t * 5) * 0.12;
      const lg = c.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.3, this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.7);
      lg.addColorStop(0, 'rgba(160,0,20,0)');
      lg.addColorStop(1, `rgba(160,0,20,${a})`);
      c.fillStyle = lg;
      c.fillRect(0, 0, this.W, this.H);
    }
    if (this.fade > 0) {
      this.fade = Math.max(0, this.fade - dt * 1.4);
      c.fillStyle = `rgba(0,0,0,${this.fade})`;
      c.fillRect(0, 0, this.W, this.H);
    }
    if (fx.flash > 0) {
      c.globalAlpha = fx.flash * 0.35;
      c.fillStyle = fx.flashColor;
      c.fillRect(0, 0, this.W, this.H);
      c.globalAlpha = 1;
    }
  }

  private drawHoverLabel(): void {
    const hv = this.hoverTile();
    if (!hv) return;
    const [x, y] = hv;
    let label = '';
    const e = [...state.enemies.values()].find((e) => e.x === x && e.y === y && !(e.s & ES_BURROWED));
    if (e) label = e.k === 'mimic' && e.s & ES_ASLEEP ? PICKUP_NAMES.chest : `${ENEMIES[e.k].name}  ${e.hp}/${e.mhp}`;
    const pk = !label && [...state.pickups.values()].find((p) => p.x === x && p.y === y);
    if (pk) label = pk.k === 'shrine' ? SHRINES[pk.s as keyof typeof SHRINES]?.name ?? 'Shrine' : pk.k === 'gold' ? `${pk.v ?? ''} gold` : PICKUP_NAMES[pk.k];
    if (!label) return;
    const c = this.c;
    c.font = `600 13px Inter, sans-serif`;
    const w = c.measureText(label).width + 14;
    const lx = Math.min(this.W - w - 4, this.mouseX + 14), ly = this.mouseY + 18;
    c.fillStyle = 'rgba(15,11,13,.9)';
    c.strokeStyle = 'rgba(255,220,170,.3)';
    c.lineWidth = 1;
    c.beginPath();
    c.roundRect(lx, ly, w, 22, 6);
    c.fill();
    c.stroke();
    c.fillStyle = '#f3e9dc';
    c.textAlign = 'left';
    c.fillText(label, lx + 7, ly + 11);
    c.textAlign = 'center';
  }

  private knownAround(i: number, x: number, y: number): number {
    let n = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (!state.inb(nx, ny)) continue;
        const j = i + dy * state.w + dx;
        const cd = state.cells[j];
        if (cd === 'x' || cd === 'm' || (cd === 'h' && (state.flags[j] >= 0 || state.marks[j]))) n++;
      }
    }
    return n;
  }

  private drawHidden(l: number, t: number, ts: number, x: number, y: number, act: (typeof ACTS)[number]): void {
    const c = this.c;
    const h = hash2(x, y, state.seed);
    c.fillStyle = act.hidden;
    c.fillRect(l, t, ts + 0.5, ts + 0.5);
    c.fillStyle = h > 0.5 ? `rgba(255,255,255,${(h - 0.5) * 0.08})` : `rgba(0,0,0,${(0.5 - h) * 0.14})`;
    c.fillRect(l, t, ts + 0.5, ts + 0.5);
    const b = Math.max(2, ts * 0.09);
    c.fillStyle = act.hiddenHi;
    c.fillRect(l, t, ts, b);
    c.fillRect(l, t, b, ts);
    c.fillStyle = 'rgba(0,0,0,.35)';
    c.fillRect(l, t + ts - b, ts, b);
    c.fillRect(l + ts - b, t, b, ts);
    if (h > 0.55) {
      c.fillStyle = 'rgba(0,0,0,.18)';
      c.beginPath();
      c.arc(l + ts * (0.25 + h * 0.4), t + ts * (0.3 + (1 - h) * 0.4), ts * 0.06, 0, Math.PI * 2);
      c.fill();
    }
    if (h < 0.12) {
      c.fillStyle = 'rgba(255,255,255,.07)';
      c.fillRect(l + ts * 0.3, t + ts * 0.55, ts * 0.12, ts * 0.12);
    }
  }

  private drawHover(t: number): void {
    const c = this.c;
    const ts = this.ts;
    const me = state.me();
    const hv = this.hoverTile();
    if (this.aim && me) {
      c.fillStyle = 'rgba(232,181,106,.07)';
      c.strokeStyle = 'rgba(232,181,106,.5)';
      c.lineWidth = 2;
      const r = this.aim.range;
      const [sx, sy] = this.toScreen(me.x - r - 0.5, me.y - r - 0.5);
      c.fillRect(sx, sy, ts * (r * 2 + 1), ts * (r * 2 + 1));
      c.strokeRect(sx, sy, ts * (r * 2 + 1), ts * (r * 2 + 1));
      if (hv) {
        const inRange = Math.max(Math.abs(hv[0] - me.x), Math.abs(hv[1] - me.y)) <= r;
        const rad = this.aim.radius;
        const [ax, ay] = this.toScreen(hv[0] - rad - 0.5, hv[1] - rad - 0.5);
        c.fillStyle = inRange ? `rgba(255,140,60,${0.25 + Math.sin(t * 8) * 0.08})` : 'rgba(120,120,120,.25)';
        c.fillRect(ax, ay, ts * (rad * 2 + 1), ts * (rad * 2 + 1));
        c.strokeStyle = inRange ? '#ffb35c' : '#888';
        c.strokeRect(ax, ay, ts * (rad * 2 + 1), ts * (rad * 2 + 1));
      }
      return;
    }
    if (!hv) return;
    const [sx, sy] = this.toScreen(hv[0], hv[1]);
    c.strokeStyle = 'rgba(255,240,200,.55)';
    c.lineWidth = 2;
    c.strokeRect(sx - ts / 2 + 1, sy - ts / 2 + 1, ts - 2, ts - 2);
  }

  private drawPlayerEntity(p: ReturnType<typeof state.me> & object, info: NonNullable<ReturnType<typeof state.meInfo>>, sx: number, sy: number, t: number, now: number, stackIdx: number): void {
    const c = this.c;
    const ts = this.ts;
    const downed = !!(p.s & PS_DOWNED);
    const spectator = !!(p.s & PS_SPECTATOR);
    if (spectator) return;
    if (downed) {
      drawGhost(c, sx, sy, ts, t, info.color);
      if (p.rv > 0) {
        c.strokeStyle = '#9fffb0';
        c.lineWidth = 4;
        c.beginPath();
        c.arc(sx, sy, ts * 0.42, -Math.PI / 2, -Math.PI / 2 + p.rv * Math.PI * 2);
        c.stroke();
      }
    } else {
      const moving = Math.abs(p.rx - p.x) + Math.abs(p.ry - p.y) > 0.05;
      const blink = p.s & PS_INVULN && Math.floor(now / 80) % 2 === 0;
      if (blink) c.globalAlpha = 0.45;
      if (p.s & PS_EMPOWERED) {
        c.save();
        c.shadowColor = '#9cff8a';
        c.shadowBlur = ts * 0.5;
      }
      drawPlayer(c, sx, sy, ts, t + info.slot, info.cls, info.color, CLASSES[info.cls].color, moving);
      if (p.s & PS_EMPOWERED) c.restore();
      c.globalAlpha = 1;
      if (p.sh > 0) {
        c.strokeStyle = `rgba(140,200,255,${0.5 + Math.sin(t * 6) * 0.2})`;
        c.lineWidth = 3;
        c.beginPath();
        c.arc(sx, sy, ts * 0.45, 0, Math.PI * 2);
        c.stroke();
      }
      if (now - p.hitAt < 150) {
        c.fillStyle = 'rgba(255,60,60,.35)';
        c.beginPath();
        c.arc(sx, sy, ts * 0.4, 0, Math.PI * 2);
        c.fill();
      }
    }
    // name + hp
    c.font = `600 ${Math.max(10, Math.round(ts * 0.26))}px Inter, sans-serif`;
    const name = info.name;
    const ny = sy - ts * 0.72 - stackIdx * ts * 0.28;
    c.fillStyle = 'rgba(0,0,0,.6)';
    c.fillText(name, sx + 1, ny + 1);
    c.fillStyle = info.color;
    c.fillText(name, sx, ny);
    if (!downed) {
      const w = ts * 0.7;
      const pip = w / Math.max(1, p.mhp);
      for (let k = 0; k < p.mhp; k++) {
        c.fillStyle = k < p.hp ? '#ff5a6e' : 'rgba(0,0,0,.5)';
        c.fillRect(sx - w / 2 + k * pip + 0.5, sy - ts * 0.56, pip - 1, 4);
      }
    }
    if (p.id === state.you && p.det !== undefined) {
      c.font = `700 ${Math.round(ts * 0.26)}px 'Pixelify Sans', sans-serif`;
      c.fillStyle = 'rgba(0,0,0,.6)';
      c.beginPath();
      c.arc(sx + ts * 0.36, sy + ts * 0.3, ts * 0.17, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = p.det > 0 ? '#ff8a5a' : '#8dff9a';
      c.fillText(String(p.det), sx + ts * 0.36, sy + ts * 0.31);
    }
  }

  private drawFx(_t: number): void {
    const c = this.c;
    const ts = this.ts;
    for (const r of fx.rings) {
      const p = 1 - r.life / r.max;
      const [sx, sy] = this.toScreen(r.x, r.y);
      c.globalAlpha = Math.max(0, 1 - p);
      c.strokeStyle = r.color;
      c.lineWidth = 3;
      c.beginPath();
      c.arc(sx, sy, ts * (r.r + 0.5) * (0.3 + p * 0.7), 0, Math.PI * 2);
      if (r.fill) {
        c.fillStyle = r.color;
        c.globalAlpha = Math.max(0, 0.25 * (1 - p));
        c.fill();
        c.globalAlpha = Math.max(0, 1 - p);
      }
      c.stroke();
    }
    c.globalAlpha = 1;
    for (const l of fx.lines) {
      const [sx, sy] = this.toScreen(l.x, l.y);
      const [tx, ty] = this.toScreen(l.tx, l.ty);
      c.globalAlpha = l.life / l.max;
      c.strokeStyle = l.color;
      c.lineWidth = ts * l.width;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(sx, sy);
      c.lineTo(tx, ty);
      c.stroke();
    }
    c.globalAlpha = 1;
    for (const p of fx.particles) {
      const [sx, sy] = this.toScreen(p.x, p.y);
      c.globalAlpha = Math.min(1, (p.life / p.max) * 1.5);
      c.fillStyle = p.color;
      const sz = p.size * ts;
      if (p.glow) c.globalCompositeOperation = 'lighter';
      c.fillRect(sx - sz / 2, sy - sz / 2, sz, sz);
      if (p.glow) c.globalCompositeOperation = 'source-over';
    }
    c.globalAlpha = 1;
    for (const tx of fx.texts) {
      const [sx, sy] = this.toScreen(tx.x, tx.y);
      const a = Math.min(1, tx.life / tx.max * 2);
      const pop = 1 + Math.max(0, (tx.life - tx.max + 0.15) / 0.15) * 0.4;
      c.globalAlpha = a;
      c.font = `700 ${Math.round(ts * (tx.big ? 0.42 : 0.32) * pop)}px 'Pixelify Sans', sans-serif`;
      c.fillStyle = 'rgba(0,0,0,.75)';
      c.fillText(tx.text, sx + 1.5, sy + 1.5);
      c.fillStyle = tx.color;
      c.fillText(tx.text, sx, sy);
    }
    c.globalAlpha = 1;
  }

  private drawDarkness(strength: number): void {
    const d = this.darkCanvas.getContext('2d')!;
    d.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    d.globalCompositeOperation = 'source-over';
    d.clearRect(0, 0, this.W, this.H);
    d.fillStyle = `rgba(0,0,0,${0.94 * strength})`;
    d.fillRect(0, 0, this.W, this.H);
    d.globalCompositeOperation = 'destination-out';
    for (const p of state.players.values()) {
      if (p.s & (PS_DOWNED | PS_SPECTATOR)) continue;
      const [sx, sy] = this.toScreen(p.rx, p.ry);
      const r = this.ts * (3.2 + Math.sin(performance.now() / 300 + p.x) * 0.1);
      const g = d.createRadialGradient(sx, sy, r * 0.3, sx, sy, r);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      d.fillStyle = g;
      d.fillRect(sx - r, sy - r, r * 2, r * 2);
    }
    this.c.setTransform(1, 0, 0, 1, 0, 0);
    this.c.drawImage(this.darkCanvas, 0, 0);
    this.c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  drawMinimap(mc: HTMLCanvasElement): void {
    if (!state.w) return;
    const scale = Math.max(2, Math.min(5, Math.floor(180 / Math.max(state.w, state.h))));
    const w = state.w * scale, h = state.h * scale;
    if (mc.width !== w || mc.height !== h) {
      mc.width = w;
      mc.height = h;
    }
    const c = mc.getContext('2d')!;
    const act = ACTS[state.act] ?? ACTS[0];
    c.fillStyle = act.hidden;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < state.cells.length; i++) {
      const cd = state.cells[i];
      if (cd === 'h' && !state.marks[i] && state.flags[i] < 0) continue;
      c.fillStyle = cd === 'h' ? (state.marks[i] ? '#ff6b8b' : '#ffcc33') : cd === 'x' ? '#000' : act.floorAlt;
      c.fillRect((i % state.w) * scale, Math.floor(i / state.w) * scale, scale, scale);
    }
    for (const pk of state.pickups.values()) {
      c.fillStyle = pk.k === 'stairs' ? '#fff' : pk.k === 'chest' || pk.k === 'shrine' ? '#c99bff' : '';
      if (!c.fillStyle || pk.k === 'gold') continue;
      c.fillRect(pk.x * scale - 1, pk.y * scale - 1, scale + 2, scale + 2);
    }
    if (state.hud.stairs) {
      c.fillStyle = '#fff';
      c.fillRect(state.hud.stairs[0] * scale - 1, state.hud.stairs[1] * scale - 1, scale + 2, scale + 2);
    }
    c.fillStyle = '#ff4040';
    for (const e of state.enemies.values()) if (!(e.s & ES_BURROWED)) c.fillRect(e.x * scale, e.y * scale, scale, scale);
    for (const p of state.players.values()) {
      const info = state.party.get(p.id);
      if (!info || p.s & PS_SPECTATOR) continue;
      c.fillStyle = info.color;
      c.fillRect(p.x * scale - 1, p.y * scale - 1, scale + 2, scale + 2);
    }
    // view rect
    c.strokeStyle = 'rgba(255,255,255,.4)';
    c.lineWidth = 1;
    const vw = (this.W / this.ts) * scale, vh = (this.H / this.ts) * scale;
    c.strokeRect((this.camX + 0.5) * scale - vw / 2, (this.camY + 0.5) * scale - vh / 2, vw, vh);
  }
}
