// Client entry: routing between screens, server message handling, input, and the render loop.
// Dev helper: /?auto=1[&cls=seer&name=Bot] creates a room and starts a solo run immediately.
import { ACTS, BOMB_RANGE } from '../shared/constants';
import { CLASSES, ENEMIES } from '../shared/content';
import type { ClassId, ItemId } from '../shared/content';
import type { Fx, RoomSummary, ServerMsg } from '../shared/protocol';
import { PS_DOWNED, PS_SPECTATOR } from '../shared/protocol';
import { ambientOn, isMuted, play, startAmbient, stopAmbient, toggleMute, unlockAudio } from './audio';
import { burst, flash, floatText, fx, line, ring, shake } from './fx';
import { Net } from './net';
import { Renderer } from './render';
import { state } from './state';
import * as ui from './ui';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('game') as HTMLCanvasElement;
const renderer = new Renderer(canvas);
let net: Net | null = null;
let name = params.get('name') ?? localStorage.getItem('mc-name') ?? '';
let myClass: ClassId = (params.get('cls') as ClassId) || (localStorage.getItem('mc-cls') as ClassId) || 'knight';
if (!CLASSES[myClass]) myClass = 'knight';
let minimap: HTMLCanvasElement | null = null;
let aiming: 'ability' | ItemId | null = null;
let autoStart = params.get('auto') === '1';
let campDeadline = 0;

// ---------- routing ----------
function goHome(): void {
  stopAmbient();
  net?.close();
  net = null;
  state.phase = 'lobby';
  state.code = '';
  history.replaceState(null, '', '/');
  ui.hideHud();
  ui.closeModal();
  ui.resetLobbyEl();
  setBackdrop();
  ui.renderHome(name, (n) => {
    name = n;
    localStorage.setItem('mc-name', n);
  }, {
    create: () => void createRoom(),
    quick: () => void quickPlay(),
    join: (code) => joinRoom(code),
  });
}

async function createRoom(): Promise<void> {
  const { code } = (await (await fetch('/api/new')).json()) as { code: string };
  joinRoom(code);
}

async function quickPlay(): Promise<void> {
  try {
    const rooms = (await (await fetch('/api/rooms')).json()) as RoomSummary[];
    const open = rooms.find((r) => r.phase === 'lobby') ?? rooms[0];
    if (open) return joinRoom(open.code);
  } catch {
    /* fall through to a new room */
  }
  await createRoom();
}

function joinRoom(code: string): void {
  unlockAudio();
  if (!name.trim()) {
    name = `Delver${Math.floor(Math.random() * 900 + 100)}`;
    localStorage.setItem('mc-name', name);
  }
  net?.close();
  state.code = code;
  history.replaceState(null, '', `/r/${code}${autoStart ? location.search : ''}`);
  ui.clearScreen();
  ui.resetLobbyEl();
  net = new Net(code, () => name, () => myClass);
  net.onMessage = onMessage;
  net.onStatus = (s) => {
    if (s === 'connecting') ui.setConn('Connecting…');
    if (s === 'open') ui.setConn(null);
    if (s === 'lost') ui.setConn('Connection lost — reconnecting…');
    if (s === 'failed') ui.setConn(null);
  };
  net.connect();
}

// ---------- server messages ----------
function onMessage(m: ServerMsg): void {
  switch (m.t) {
    case 'welcome':
      state.you = m.you;
      state.code = m.code || state.code;
      return;
    case 'error':
      ui.toast(m.text, 'bad');
      setTimeout(goHome, 1200);
      return;
    case 'lobby': {
      state.lobby = m.players;
      state.host = m.host;
      state.isPublic = m.isPublic;
      state.difficulty = m.difficulty;
      state.daily = m.daily;
      const me = m.players.find((p) => p.id === state.you);
      if (me) myClass = me.cls;
      if (m.phase === 'lobby' && state.phase !== 'lobby') enterLobby();
      if (m.phase === 'lobby') {
        state.phase = 'lobby';
        ui.renderLobby(lobbyHandlers);
        if (autoStart && m.host === state.you) {
          autoStart = false;
          net?.send({ t: 'start' });
          // dev cheats (localhost only): ?floor=8&god=1&gold=500&camp=1
          const floor = Number(params.get('floor') ?? 0), gold = Number(params.get('gold') ?? 0);
          const god = params.get('god') === '1', camp = params.get('camp') === '1';
          if (floor || gold || god || camp) net?.send({ t: 'cheat', floor: floor || undefined, gold: gold || undefined, god, camp });
        }
      }
      return;
    }
    case 'party':
      state.party = new Map(m.players.map((p) => [p.id, p]));
      if (state.phase === 'camp') ui.renderCamp(buy, campReady);
      return;
    case 'floor':
      ui.closeModal();
      ui.clearScreen();
      ui.resetLobbyEl();
      state.applyFloor(m);
      minimap = ui.showHud(hudHandlers, isMuted());
      startAmbient(m.act);
      renderer.fade = 1;
      if (m.floor === 1 && !localStorage.getItem('mc-tips')) {
        localStorage.setItem('mc-tips', '1');
        const touch = matchMedia('(pointer: coarse)').matches;
        const tips = touch
          ? ['⛏️ Tap a covered tile to walk over and dig it.', '🚩 Long-press to flag a mine. Tap a number to clear around it.', '🪜 Find the stairs — tap ❔ for help.']
          : ['⛏️ Left-click a covered tile to walk over and dig it.', '🚩 Right-click to flag a mine. Click a number to clear around it.', '🪜 Find the stairs — press H any time for help.'];
        tips.forEach((t, k) => setTimeout(() => ui.toast(t, 'info'), 3500 + k * 3600));
      }
      renderer.zoom = renderer.zoom || 1;
      return;
    case 'tick':
      if (state.phase !== 'floor') return;
      for (const p of m.p) {
        const old = state.players.get(p.id);
        if (p.id === state.you && old && !(old.s & PS_DOWNED) && p.s & PS_DOWNED) flash('#ff2040', 1);
      }
      state.applyTick(m, performance.now());
      if (m.fx) for (const f of m.fx) handleFx(f);
      return;
    case 'modal':
      ui.showModal(m, (opt) => {
        net?.send({ t: 'choose', id: m.id, opt });
        ui.closeModal(m.id);
      });
      return;
    case 'modalClose':
      ui.closeModal(m.id);
      return;
    case 'camp':
      if (state.phase !== 'camp') {
        state.phase = 'camp';
        stopAmbient();
        ui.hideHud();
        ui.closeModal();
        aiming = null;
        renderer.aim = null;
        play('stairs');
        setBackdrop();
      }
      state.camp = m;
      campDeadline = performance.now() + m.endsIn;
      ui.renderCamp(buy, campReady);
      return;
    case 'toast':
      ui.toast(m.text, m.kind);
      return;
    case 'banner':
      ui.banner(m.title, m.sub, m.kind);
      if (m.kind === 'boss') play('roar');
      return;
    case 'chat':
      ui.addChat(m.name, m.color, m.text);
      return;
    case 'over':
      state.phase = 'over';
      state.over = m;
      stopAmbient();
      ui.recordRun(m.victory, m.floor, m.score);
      ui.hideHud();
      ui.closeModal();
      setBackdrop();
      play(m.victory ? 'revive' : 'down');
      ui.renderOver(m, () => net?.send({ t: 'restart' }), goHome);
      return;
  }
}

function enterLobby(): void {
  stopAmbient();
  state.phase = 'lobby';
  ui.hideHud();
  ui.closeModal();
  ui.clearScreen();
  ui.resetLobbyEl();
  setBackdrop();
}

const lobbyHandlers: ui.LobbyHandlers = {
  cls: (c) => {
    myClass = c;
    localStorage.setItem('mc-cls', c);
    net?.send({ t: 'cls', cls: c });
  },
  ready: (v) => net?.send({ t: 'ready', v }),
  start: () => net?.send({ t: 'start' }),
  settings: (s) => net?.send({ t: 'settings', ...s }),
  leave: goHome,
};
const buy = (offer: number) => {
  net?.send({ t: 'buy', offer });
  play('buy');
};
const campReady = (v: boolean) => net?.send({ t: 'campReady', v });
const hudHandlers: ui.HudHandlers = {
  ability: () => startAbility(),
  item: (id) => useItem(id),
  help: () => ui.toggleHelp(),
  mute: () => toggleMute(),
  zoom: (d) => zoom(d),
};
ui.setChatSender((text) => net?.send({ t: 'chat', text }));

// ---------- fx ----------
function vol(x?: number, y?: number): number {
  const me = state.me();
  if (x === undefined || y === undefined || !me) return 1;
  return Math.max(0, 1 - Math.hypot(me.x - x, me.y - y) / 18);
}

const ENEMY_COLORS: Record<string, string[]> = {
  slime: ['#78e06a', '#4caa40'], bat: ['#5a3a7a', '#3e2858'], skeleton: ['#ece6d6', '#bbb'], mole: ['#6b4a35', '#8a6a50'],
  goblin: ['#7cc35c', '#222'], mimic: ['#8a5a2a', '#ffcc44'], wraith: ['#b48cff', '#2a1d40'], golem: ['#5a8fd0', '#8fc4ff'],
  spider: ['#3a2e44', '#ff5050'], king: ['#ffd24a', '#6b4a3a'], queen: ['#f2c230', '#2a2018'], eye: ['#ff2040', '#f4ece4'],
};

function handleFx(f: Fx): void {
  const act = ACTS[state.act] ?? ACTS[0];
  switch (f.t) {
    case 'boom': {
      const v = vol(f.x, f.y);
      burst(f.x, f.y, 30 + f.r * 20, ['#ffe27a', '#ffb347', '#ff6b3d', '#fff'], 5 + f.r * 2, 0.6, 0.14, 2, true);
      burst(f.x, f.y, 18, ['#3a302a', '#555', '#2a2420'], 3, 1.1, 0.2, -1);
      ring(f.x, f.y, f.r + 0.3, '#ffb347', 0.45, true);
      shake(0.25 + 0.35 * v);
      if (v > 0.6) flash('#ffb347', 0.5 * v);
      return;
    }
    case 'dmg':
      floatText(f.x, f.y - 0.4, `-${f.n}`, f.p ? '#ff5a6e' : '#fff', f.p);
      return;
    case 'heal':
      floatText(f.x, f.y - 0.4, `+${f.n}`, '#8dff9a', true);
      burst(f.x, f.y, 10, ['#8dff9a', '#d8ffe0'], 1.5, 0.8, 0.08, -2, true);
      return;
    case 'gold':
      floatText(f.x, f.y - 0.3, `+${f.n}`, '#ffd257');
      burst(f.x, f.y, 6, ['#ffd257', '#fff2a8'], 2, 0.5, 0.07, 5, true);
      return;
    case 'dig':
      burst(f.x, f.y, Math.min(24, 6 + f.n), [act.hiddenHi, act.hidden, '#00000080'], 2.5, 0.45, 0.1, 8);
      return;
    case 'hit': {
      const now = performance.now();
      if (typeof f.id === 'string') {
        const p = state.players.get(f.id);
        if (p) p.hitAt = now;
        if (f.id === state.you) {
          flash('#ff2040', 0.6);
          shake(0.35);
        }
      } else {
        const e = state.enemies.get(f.id);
        if (e) e.hitAt = now;
      }
      return;
    }
    case 'die':
      burst(f.x, f.y, ENEMIES[f.k].boss ? 120 : 22, ENEMY_COLORS[f.k] ?? ['#fff'], ENEMIES[f.k].boss ? 8 : 4, 0.8, 0.12, 5);
      if (ENEMIES[f.k].boss) {
        shake(1);
        flash('#fff', 0.8);
      }
      return;
    case 'swing':
      line(f.x, f.y, f.x + (f.tx - f.x) * 1.1, f.y + (f.ty - f.y) * 1.1, f.c, 0.15, 0.1);
      burst(f.tx, f.ty, 5, ['#fff', f.c], 2.5, 0.25, 0.06, 0);
      return;
    case 'text':
      floatText(f.x, f.y - 0.5, f.s, f.c, f.s.length > 3);
      return;
    case 'zap':
      line(f.x, f.y, f.tx, f.ty, '#7fe0ff', 0.25, 0.08);
      burst(f.tx, f.ty, 6, ['#7fe0ff', '#fff'], 2, 0.3, 0.06, 0, true);
      return;
    case 'blink':
      burst(f.x, f.y, 16, ['#9cff8a', '#2f6b37', '#c99bff'], 2.5, 0.5, 0.09, -1, true);
      burst(f.tx, f.ty, 16, ['#9cff8a', '#2f6b37', '#c99bff'], 2.5, 0.5, 0.09, -1, true);
      line(f.x, f.y, f.tx, f.ty, 'rgba(180,255,170,.4)', 0.25, 0.25);
      return;
    case 'ping':
      ring(f.x, f.y, 0.2, f.c, 0.7);
      setTimeout(() => ring(f.x, f.y, 0.2, f.c, 0.7), 250);
      setTimeout(() => ring(f.x, f.y, 0.2, f.c, 0.7), 500);
      play('flag', 0.5 * vol(f.x, f.y));
      return;
    case 'aura':
      ring(f.x, f.y, f.r, f.c, 0.8, true);
      burst(f.x, f.y, 24, [f.c, '#fff'], f.r * 2, 0.7, 0.07, -1, true);
      return;
    case 'beam':
      fx.beams.push({ cells: f.cells, life: 0.45 });
      shake(0.5);
      play('boom', 0.6);
      return;
    case 'sfx':
      play(f.s, vol(f.x, f.y));
      return;
  }
}

// ---------- input ----------
function zoom(d: number): void {
  renderer.zoom = Math.max(0.55, Math.min(2.2, renderer.zoom * d));
}

function canAct(): boolean {
  const me = state.me();
  return state.phase === 'floor' && !!net && !!me && !(me.s & PS_SPECTATOR) && !(me.s & PS_DOWNED) && ui.modalOpen() < 0;
}

function startAbility(): void {
  if (!canAct()) return;
  const info = state.meInfo()!;
  const def = CLASSES[info.cls].ability;
  if ((state.me()?.cd ?? 0) > 0) {
    play('error');
    return;
  }
  if (!def.targeted) {
    const me = state.me()!;
    net!.send({ t: 'ability', x: me.x, y: me.y });
    return;
  }
  if (aiming === 'ability') return confirmAim();
  aiming = 'ability';
  renderer.aim = { kind: 'ability', range: def.range, radius: info.cls === 'seer' ? 1 : 0 };
}

function useItem(id: ItemId): void {
  if (!canAct()) return;
  const info = state.meInfo()!;
  if (info.items[id] <= 0) {
    play('error');
    return;
  }
  const me = state.me()!;
  if (id !== 'bomb') {
    net!.send({ t: 'item', id, x: me.x, y: me.y });
    return;
  }
  if (aiming === 'bomb') return confirmAim();
  aiming = 'bomb';
  renderer.aim = { kind: 'bomb', range: BOMB_RANGE, radius: info.relics.includes('bombbag') ? 2 : 1 };
}

function confirmAim(): void {
  const hv = renderer.hoverTile();
  if (hv && aiming && net) {
    if (aiming === 'ability') net.send({ t: 'ability', x: hv[0], y: hv[1] });
    else net.send({ t: 'item', id: aiming, x: hv[0], y: hv[1] });
  }
  cancelAim();
}
function cancelAim(): void {
  aiming = null;
  renderer.aim = null;
}

canvas.addEventListener('mousemove', (ev) => {
  renderer.mouseX = ev.clientX;
  renderer.mouseY = ev.clientY;
});
canvas.addEventListener('mouseleave', () => (renderer.mouseX = -1));
canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
canvas.addEventListener('mousedown', (ev) => {
  unlockAudio();
  if (state.phase === 'floor' && !ambientOn()) startAmbient(state.act);
  ui.hideTip();
  if (state.phase !== 'floor' || !net) return;
  const hv = renderer.hoverTile();
  if (!hv) return;
  const [x, y] = hv;
  if (ev.button === 1) {
    ev.preventDefault();
    net.send({ t: 'ping', x, y });
    return;
  }
  if (ev.button === 2) {
    if (aiming) return cancelAim();
    net.send({ t: 'flag', x, y });
    return;
  }
  if (ev.button !== 0) return;
  if (aiming) return confirmAim();
  if (canAct()) net.send({ t: 'act', x, y });
});
canvas.addEventListener('wheel', (ev) => {
  ev.preventDefault();
  zoom(ev.deltaY < 0 ? 1.1 : 1 / 1.1);
}, { passive: false });

// touch: tap = act, long press = flag
let touchTimer = 0;
let touchFlagged = false;
canvas.addEventListener('touchstart', (ev) => {
  unlockAudio();
  const t = ev.touches[0];
  renderer.mouseX = t.clientX;
  renderer.mouseY = t.clientY;
  touchFlagged = false;
  clearTimeout(touchTimer);
  touchTimer = window.setTimeout(() => {
    const hv = renderer.hoverTile();
    if (hv && net) net.send({ t: 'flag', x: hv[0], y: hv[1] });
    touchFlagged = true;
  }, 380);
}, { passive: true });
canvas.addEventListener('touchend', (ev) => {
  ev.preventDefault();
  clearTimeout(touchTimer);
  if (touchFlagged) return;
  const hv = renderer.hoverTile();
  if (!hv || !net) return;
  if (aiming) return confirmAim();
  if (canAct()) net.send({ t: 'act', x: hv[0], y: hv[1] });
});

const held = new Set<string>();
let lastDir = '0,0';
function sendDir(): void {
  let dx = 0, dy = 0;
  if (held.has('a') || held.has('arrowleft')) dx--;
  if (held.has('d') || held.has('arrowright')) dx++;
  if (held.has('w') || held.has('arrowup')) dy--;
  if (held.has('s') || held.has('arrowdown')) dy++;
  const k = `${dx},${dy}`;
  if (k === lastDir) return;
  lastDir = k;
  net?.send({ t: 'dir', dx, dy });
}
const MOVE_KEYS = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);

addEventListener('keydown', (ev) => {
  if (ui.isChatOpen()) return;
  const k = ev.key.toLowerCase();
  if (ui.modalOpen() >= 0 && /^[1-9]$/.test(k)) {
    const btn = document.querySelectorAll<HTMLButtonElement>('#layer-modal .opt')[+k - 1];
    btn?.click();
    return;
  }
  if (k === 'escape') {
    if (aiming) cancelAim();
    else ui.toggleHelp(false);
    return;
  }
  if (k === 'h' || k === '?') return ui.toggleHelp();
  if (k === 'm') {
    ui.setMuteIcon(toggleMute());
    return;
  }
  if (state.phase !== 'floor') return;
  if (k === 'enter') {
    ev.preventDefault();
    ui.openChat();
    return;
  }
  if (MOVE_KEYS.has(k)) {
    ev.preventDefault();
    if (!canAct()) return;
    held.add(k);
    sendDir();
    return;
  }
  if (ev.repeat) return;
  if (k === 'q' || k === ' ') {
    ev.preventDefault();
    return startAbility();
  }
  if (k === '1') return useItem('potion');
  if (k === '2') return useItem('bomb');
  if (k === '3') return useItem('scroll');
  if (k === 'g') {
    const hv = renderer.hoverTile();
    if (hv) net?.send({ t: 'ping', x: hv[0], y: hv[1] });
    return;
  }
  if (k === 'f') {
    const hv = renderer.hoverTile();
    if (hv) net?.send({ t: 'flag', x: hv[0], y: hv[1] });
    return;
  }
  if (k === '+' || k === '=') zoom(1.15);
  if (k === '-') zoom(1 / 1.15);
});
addEventListener('keyup', (ev) => {
  const k = ev.key.toLowerCase();
  if (!MOVE_KEYS.has(k)) return;
  held.delete(k);
  sendDir();
});
addEventListener('blur', () => {
  held.clear();
  sendDir();
});

// ---------- backdrop for menus ----------
function setBackdrop(): void {
  const w = 64, h = 40;
  state.w = w;
  state.h = h;
  state.act = Math.floor(Math.random() * 3);
  state.seed = Math.floor(Math.random() * 1000);
  // real minesweeper numbers around random mines, uncovered in organic blobs
  const mine = new Uint8Array(w * h).map(() => (Math.random() < 0.16 ? 1 : 0));
  state.cells = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const open = Math.sin(x * 0.21 + state.seed) + Math.cos(y * 0.27 - state.seed) + Math.sin((x + y) * 0.13) > 0.5;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (state.inb(x + dx, y + dy)) n += mine[(y + dy) * w + x + dx];
      state.cells.push(open && !mine[y * w + x] ? String(n) : 'h');
    }
  }
  state.flags = new Int8Array(w * h).fill(-1);
  state.marks = new Uint8Array(w * h);
  for (let i = 0, k = 0; i < w * h; i++) if (mine[i] && state.cells[i] === 'h' && Math.random() < 0.3) state.flags[i] = k++ % 6;
  state.players.clear();
  state.enemies.clear();
  state.pickups.clear();
  state.projectiles = [];
  state.bombs = [];
  state.telegraphs = [];
  state.sense = [];
  state.mods = [];
  state.hud = { wraithIn: 0, dark: 0, rush: 0, onStairs: 0, needed: 0, descendIn: 0 };
}

// ---------- main loop ----------
let last = performance.now();
let hudAcc = 0;
function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = now / 1000;
  // menus: gentle drifting camera over the decorative board
  renderer.camOverride = state.phase === 'floor' ? null : [state.w / 2 + Math.sin(t * 0.05) * 14, state.h / 2 + Math.cos(t * 0.04) * 8];
  renderer.draw(dt, t);
  hudAcc += dt;
  if (hudAcc > 0.1) {
    hudAcc = 0;
    if (state.phase === 'floor') {
      ui.updateHud(aiming);
      const bar = document.querySelector('.hud-bottom');
      renderer.padBottom = bar ? Math.max(0, innerHeight - bar.getBoundingClientRect().top + 6) : 0;
      if (minimap) renderer.drawMinimap(minimap);
    }
    if (state.phase === 'camp') ui.updateCampTimer(campDeadline - now);
  }
  requestAnimationFrame(frame);
}

// ---------- boot ----------
setBackdrop();
const m = location.pathname.match(/^\/r\/([A-Z0-9]{4,8})$/i);
if (autoStart && !m) {
  void createRoom();
} else if (m && (name || autoStart)) {
  joinRoom(m[1].toUpperCase());
} else {
  goHome();
  if (m) {
    const code = document.querySelector('#code') as HTMLInputElement | null;
    if (code) code.value = m[1].toUpperCase();
    ui.toast(`Enter your name, then join room ${m[1].toUpperCase()}`, 'info');
  }
}
requestAnimationFrame(frame);

// Debug handle for automated browser testing (see AGENTS.md).
(window as unknown as { __mc: unknown }).__mc = { state, renderer, send: (m: Parameters<Net['send']>[0]) => net?.send(m) };
