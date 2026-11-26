// DOM overlays: home, lobby, HUD, camp, game over, modals, banners, toasts, chat, help, tooltips.
import { ACTS, FINAL_FLOOR, MAX_PLAYERS } from '../shared/constants';
import { CLASSES, ENEMIES, ITEMS, ITEM_ORDER, MODIFIERS, RELICS } from '../shared/content';
import type { ClassId, RelicId, ShopItemId } from '../shared/content';
import type { Difficulty, LeaderboardEntry, RoomSummary, ServerMsg } from '../shared/protocol';
import { PS_DOWNED, PS_SPECTATOR } from '../shared/protocol';
import { state } from './state';

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

const root = document.getElementById('ui')!;
const layers: Record<string, HTMLDivElement> = {};
for (const name of ['hud', 'chatl', 'screen', 'banner', 'toasts', 'modal', 'help', 'tip', 'conn']) {
  const d = el('div');
  d.id = `layer-${name}`;
  d.style.pointerEvents = 'none';
  root.appendChild(d);
  layers[name] = d;
}
layers.toasts.className = 'toasts';

export function clearScreen(): void {
  layers.screen.innerHTML = '';
}

// ---------- tooltips ----------
const tip = el('div', 'tip panel hidden');
layers.tip.appendChild(tip);
document.addEventListener('mouseover', (ev) => {
  const t = (ev.target as HTMLElement).closest('[data-tip]') as HTMLElement | null;
  if (!t) return void tip.classList.add('hidden');
  tip.innerHTML = t.dataset.tip!;
  tip.classList.remove('hidden');
});
document.addEventListener('mousemove', (ev) => {
  if (tip.classList.contains('hidden')) return;
  const r = tip.getBoundingClientRect();
  tip.style.left = `${Math.min(innerWidth - r.width - 8, ev.clientX + 14)}px`;
  tip.style.top = `${Math.max(8, Math.min(innerHeight - r.height - 8, ev.clientY - r.height - 10))}px`;
});
export function hideTip(): void {
  tip.classList.add('hidden');
}
const relicTip = (r: RelicId) => `<b>${RELICS[r].icon} ${esc(RELICS[r].name)}</b>${esc(RELICS[r].desc)}`;

// ---------- connection overlay ----------
export function setConn(text: string | null): void {
  layers.conn.innerHTML = text ? `<div class="conn panel">${esc(text)}</div>` : '';
}

// ---------- banners / toasts ----------
export function banner(title: string, sub: string, kind: string): void {
  layers.banner.innerHTML = '';
  const b = el('div', `banner ${kind}`, `<h1>${esc(title)}</h1><p>${esc(sub)}</p>`);
  layers.banner.appendChild(b);
  setTimeout(() => b.remove(), 3300);
}
export function toast(text: string, kind = 'info'): void {
  const t = el('div', `toast ${kind}`, esc(text));
  layers.toasts.appendChild(t);
  while (layers.toasts.children.length > 5) layers.toasts.firstChild!.remove();
  setTimeout(() => t.remove(), 3500);
}

// ---------- chat ----------
const chatLines: { name: string; color: string; text: string }[] = [];
let chatOpen = false;
let chatSend: (text: string) => void = () => {};
export function setChatSender(fn: (text: string) => void): void {
  chatSend = fn;
}
export function isChatOpen(): boolean {
  return chatOpen || document.activeElement?.tagName === 'INPUT';
}
export function addChat(name: string, color: string, text: string): void {
  chatLines.push({ name, color, text });
  if (chatLines.length > 60) chatLines.shift();
  for (const log of document.querySelectorAll('.chat .log')) appendChatLine(log as HTMLElement, chatLines[chatLines.length - 1]);
}
function appendChatLine(log: HTMLElement, l: { name: string; color: string; text: string }): void {
  const d = el('div');
  d.innerHTML = l.name ? `<b style="color:${esc(l.color)}">${esc(l.name)}:</b> ${esc(l.text)}` : `<i class="muted">${esc(l.text)}</i>`;
  log.appendChild(d);
  while (log.children.length > 60) log.firstChild!.remove();
  log.scrollTop = log.scrollHeight;
}
function chatBox(alwaysInput: boolean): HTMLDivElement {
  const box = el('div', 'chat');
  const log = el('div', 'log');
  for (const l of chatLines.slice(-30)) appendChatLine(log, l);
  const input = el('input');
  input.placeholder = alwaysInput ? 'Say something…' : 'Enter to chat, Esc to close';
  input.maxLength = 140;
  if (!alwaysInput) input.classList.add('hidden');
  input.addEventListener('keydown', (ev) => {
    ev.stopPropagation();
    if (ev.key === 'Enter') {
      if (input.value.trim()) chatSend(input.value.trim());
      input.value = '';
      if (!alwaysInput) closeChat();
    }
    if (ev.key === 'Escape' && !alwaysInput) closeChat();
  });
  box.append(log, input);
  return box;
}
export function showGameChat(): void {
  layers.chatl.innerHTML = '';
  layers.chatl.appendChild(chatBox(false));
}
export function hideGameChat(): void {
  layers.chatl.innerHTML = '';
  chatOpen = false;
}
export function openChat(): void {
  const box = layers.chatl.querySelector('.chat');
  if (!box) return;
  chatOpen = true;
  box.classList.add('open');
  const input = box.querySelector('input')!;
  input.classList.remove('hidden');
  input.focus();
}
function closeChat(): void {
  chatOpen = false;
  const box = layers.chatl.querySelector('.chat');
  if (!box) return;
  box.classList.remove('open');
  const input = box.querySelector('input')!;
  input.blur();
  input.classList.add('hidden');
}

// ---------- help ----------
export function toggleHelp(force?: boolean): void {
  const open = force ?? !layers.help.innerHTML;
  if (!open) return void (layers.help.innerHTML = '');
  layers.help.innerHTML = `<div class="modal-wrap" style="pointer-events:auto"><div class="help panel">
    <h2>How to play</h2>
    <p class="muted">Minecrawl is minesweeper with a party, monsters and loot. Uncover tiles, deduce where the mines are, find the stairs, and descend ${FINAL_FLOOR} floors to defeat the Abyssal Eye.</p>
    <div class="grid">
      <div><kbd>Left click</kbd> walk / dig a covered tile / attack</div>
      <div><kbd>Right click</kbd> place or remove a flag</div>
      <div><kbd>Click a number</kbd> chord: dig around it if flags match</div>
      <div><kbd>WASD</kbd> / arrows: move, dig, or attack</div>
      <div><kbd>Q</kbd> or <kbd>Space</kbd> class ability (aim, then click)</div>
      <div><kbd>1</kbd> potion · <kbd>2</kbd> bomb (aim) · <kbd>3</kbd> scroll</div>
      <div><kbd>G</kbd> / middle click: ping a tile for your team</div>
      <div><kbd>Enter</kbd> chat · <kbd>M</kbd> mute · <kbd>H</kbd> help</div>
      <div><kbd>Mouse wheel</kbd> / <kbd>+</kbd> <kbd>-</kbd> zoom</div>
      <div><kbd>Esc</kbd> cancel aiming / close</div>
    </div>
    <h3>Rules of the cave</h3>
    <ul>
      <li>You can only stand on uncovered tiles. Covered tiles are walls you dig into from an adjacent tile.</li>
      <li>Numbers count the mines in the 8 surrounding tiles. Faded numbers are already satisfied by flags.</li>
      <li>Digging a mine blasts everyone nearby, but explosions also hurt monsters. Bombs set off mines in their blast!</li>
      <li>Most monsters can only walk on uncovered tiles. Bats fly, moles burrow, wraiths pass through everything.</li>
      <li>A downed ally can be revived by standing next to them. Downed players can still flag and ping.</li>
      <li>Every living player must stand on the stairs to descend. Linger too long and wraiths come hunting.</li>
      <li>Spend gold at camp between floors. Shrines and chests offer relics that shape your build.</li>
    </ul>
    <h3>Bestiary</h3>
    <ul>${Object.values(ENEMIES).map((e) => `<li><b>${esc(e.name)}</b>${e.boss ? ' 👑' : ''} — ${esc(e.desc)}</li>`).join('')}</ul>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="primary" id="help-close">Got it</button></div>
  </div></div>`;
  layers.help.querySelector('#help-close')!.addEventListener('click', () => toggleHelp(false));
}

// ---------- personal bests (per browser) ----------
interface Bests { runs: number; wins: number; floor: number; score: number }
function loadBests(): Bests {
  try {
    return { runs: 0, wins: 0, floor: 0, score: 0, ...JSON.parse(localStorage.getItem('mc-bests') ?? '{}') };
  } catch {
    return { runs: 0, wins: 0, floor: 0, score: 0 };
  }
}
export function recordRun(victory: boolean, floor: number, score: number): void {
  const b = loadBests();
  b.runs++;
  if (victory) b.wins++;
  b.floor = Math.max(b.floor, floor);
  b.score = Math.max(b.score, score);
  localStorage.setItem('mc-bests', JSON.stringify(b));
}

// ---------- home ----------
export interface HomeHandlers { create: () => void; quick: () => void; join: (code: string) => void }
export function renderHome(name: string, setName: (n: string) => void, h: HomeHandlers): void {
  clearScreen();
  const s = el('div', 'screen');
  s.innerHTML = `<div class="home">
    <div class="hero"><div class="logo">MINE<span>CRAWL</span></div><div class="tagline">Co-op minesweeper roguelike · dig, deduce, descend · 1–${MAX_PLAYERS} players</div></div>
    <div class="card panel col">
      <h2>Play</h2>
      <label class="muted">Your name</label>
      <input class="name" maxlength="16" value="${esc(name)}" placeholder="Delver" />
      <div class="row"><button class="primary" id="create" style="flex:1">Create room</button><button id="quick" style="flex:1">Quick play</button></div>
      <div class="row"><input class="code-input" id="code" maxlength="5" placeholder="CODE" /><button id="join">Join room</button></div>
      ${(() => {
        const b = loadBests();
        return b.runs ? `<div class="muted" style="font-size:13px">🏆 Your best: floor ${b.floor} · ${b.score.toLocaleString()} pts · ${b.runs} run${b.runs > 1 ? 's' : ''}${b.wins ? ` · ${b.wins} 👑` : ''}</div>` : '';
      })()}
      <h3 style="font-size:15px;margin-top:6px" class="muted">Open rooms</h3>
      <div class="rooms" id="rooms"><div class="muted">Looking for rooms…</div></div>
    </div>
    <div class="card panel">
      <div class="tabs"><button class="on" data-tab="how">How to play</button><button data-tab="lb">Leaderboard</button></div>
      <div id="tab-how" class="how">
        <div>⛏️ <b>Dig</b> covered tiles to uncover the cave. Numbers count adjacent mines.</div>
        <div>🚩 <b>Flag</b> mines with right click, then click a number to clear around it.</div>
        <div>👾 <b>Fight</b> the monsters hiding under tiles. Lure them into mine blasts.</div>
        <div>🪜 <b>Descend</b> by finding the stairs. Everyone alive must stand on them.</div>
        <div>💰 <b>Loot</b> chests, shrines and the camp shop for relics and supplies.</div>
        <div>👑 <b>Bosses</b> guard floors 4, 8 and 12. Their arenas are full of mines — use that.</div>
        <div class="muted" style="margin-top:6px">Five classes: Knight, Rogue, Sapper, Seer, Cleric. Each has a unique ability. Press <kbd>H</kbd> in game for controls.</div>
      </div>
      <div id="tab-lb" class="hidden"><div class="tabs"><button class="on" data-lb="all">All-time</button><button data-lb="daily">📅 Today's daily</button></div><div id="lb-body"><div class="muted">Loading…</div></div></div>
    </div>
  </div>`;
  layers.screen.appendChild(s);
  const nameIn = s.querySelector('input.name') as HTMLInputElement;
  nameIn.addEventListener('input', () => setName(nameIn.value));
  const code = s.querySelector('#code') as HTMLInputElement;
  s.querySelector('#create')!.addEventListener('click', h.create);
  s.querySelector('#quick')!.addEventListener('click', h.quick);
  s.querySelector('#join')!.addEventListener('click', () => code.value.trim() && h.join(code.value.trim().toUpperCase()));
  code.addEventListener('keydown', (ev) => ev.key === 'Enter' && code.value.trim() && h.join(code.value.trim().toUpperCase()));
  for (const b of s.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
    b.addEventListener('click', () => {
      s.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === b));
      s.querySelector('#tab-how')!.classList.toggle('hidden', b.dataset.tab !== 'how');
      s.querySelector('#tab-lb')!.classList.toggle('hidden', b.dataset.tab !== 'lb');
    });
  }
  const loadRooms = async () => {
    const box = s.querySelector('#rooms');
    if (!box || !s.isConnected) return;
    try {
      const rooms = (await (await fetch('/api/rooms')).json()) as RoomSummary[];
      box.innerHTML = rooms.length
        ? rooms.map((r) => `<div class="room-item"><span><b>${esc(r.code)}</b> <span class="muted">${esc(r.host)}'s room · ${r.players}/${MAX_PLAYERS} · ${r.phase === 'lobby' ? 'in lobby' : `floor ${r.floor}`}</span></span><button data-code="${esc(r.code)}">Join</button></div>`).join('')
        : '<div class="muted">No open rooms. Create one and invite friends!</div>';
      box.querySelectorAll<HTMLButtonElement>('[data-code]').forEach((b) => b.addEventListener('click', () => h.join(b.dataset.code!)));
    } catch {
      box.innerHTML = '<div class="muted">Could not load rooms.</div>';
    }
    setTimeout(loadRooms, 5000);
  };
  void loadRooms();
  const loadLb = async (daily: boolean) => {
    const box = s.querySelector('#lb-body')!;
    try {
      const lb = (await (await fetch(`/api/leaderboard${daily ? `?daily=${new Date().toISOString().slice(0, 10)}` : ''}`)).json()) as LeaderboardEntry[];
      box.innerHTML = lb.length
        ? `<table class="lb"><tr><th>#</th><th>Party</th><th>Floor</th><th>Score</th></tr>${lb.slice(0, 15).map((e, i) => `<tr><td>${i + 1}</td><td>${e.classes.map((c) => CLASSES[c]?.icon ?? '').join('')} ${esc(e.names.join(', '))}<div class="muted" style="font-size:11px">${esc(e.difficulty)} · ${fmtTime(e.seconds)}</div></td><td class="${e.victory ? 'win' : ''}">${e.victory ? '👑 ' : ''}${e.floor}</td><td>${e.score.toLocaleString()}</td></tr>`).join('')}</table>`
        : `<div class="muted">${daily ? 'No daily runs yet today. Tick “Daily challenge” in a lobby!' : 'No runs yet. Be the first legend.'}</div>`;
    } catch {
      box.innerHTML = '<div class="muted">Could not load the leaderboard.</div>';
    }
  };
  for (const b of s.querySelectorAll<HTMLButtonElement>('[data-lb]')) {
    b.addEventListener('click', () => {
      s.querySelectorAll('[data-lb]').forEach((x) => x.classList.toggle('on', x === b));
      void loadLb(b.dataset.lb === 'daily');
    });
  }
  void loadLb(false);
}

export function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// ---------- lobby ----------
export interface LobbyHandlers { cls: (c: ClassId) => void; ready: (v: boolean) => void; start: () => void; settings: (s: { isPublic?: boolean; difficulty?: Difficulty; daily?: boolean }) => void; leave: () => void }
let lobbyEl: HTMLDivElement | null = null;
export function renderLobby(h: LobbyHandlers): void {
  const me = state.lobby.find((p) => p.id === state.you);
  const isHost = state.host === state.you;
  if (!lobbyEl || !lobbyEl.isConnected) {
    clearScreen();
    lobbyEl = el('div', 'screen');
    lobbyEl.innerHTML = `<div class="lobby">
      <div class="card panel col">
        <div class="row" style="justify-content:space-between;align-items:flex-start">
          <div><div class="muted">Room code — click to copy invite link</div><div class="code" id="code"></div></div>
          <button class="ghost" id="leave">Leave</button>
        </div>
        <h2 style="margin-top:6px">Choose your class</h2>
        <div class="classes" id="classes"></div>
        <div class="class-detail" id="detail"></div>
        <div class="row" style="flex-wrap:wrap;margin-top:4px">
          <label class="muted">Difficulty</label>
          <select id="diff"><option value="casual">Casual</option><option value="normal">Normal</option><option value="brutal">Brutal</option></select>
          <label class="row muted" style="gap:6px"><input type="checkbox" id="pub" /> Listed publicly</label>
          <label class="row muted" style="gap:6px" data-tip="<b>📅 Daily challenge</b>Everyone gets the same floors and modifiers today, with a separate leaderboard."><input type="checkbox" id="daily" /> Daily challenge</label>
        </div>
      </div>
      <div class="card panel col">
        <h2>Party</h2>
        <div class="plist" id="plist"></div>
        <div class="row"><button id="ready" style="flex:1">Ready</button><button class="primary" id="start" style="flex:1">Start run</button></div>
        <div class="muted" id="hint" style="font-size:12px"></div>
        <div id="chatbox"></div>
      </div>
    </div>`;
    layers.screen.appendChild(lobbyEl);
    const L = lobbyEl;
    L.querySelector('#code')!.addEventListener('click', () => {
      void navigator.clipboard?.writeText(`${location.origin}/r/${state.code}`);
      toast('Invite link copied!', 'good');
    });
    L.querySelector('#leave')!.addEventListener('click', h.leave);
    L.querySelector('#start')!.addEventListener('click', h.start);
    L.querySelector('#ready')!.addEventListener('click', () => h.ready(!state.lobby.find((p) => p.id === state.you)?.ready));
    (L.querySelector('#diff') as HTMLSelectElement).addEventListener('change', (ev) => h.settings({ difficulty: (ev.target as HTMLSelectElement).value as Difficulty }));
    (L.querySelector('#pub') as HTMLInputElement).addEventListener('change', (ev) => h.settings({ isPublic: (ev.target as HTMLInputElement).checked }));
    (L.querySelector('#daily') as HTMLInputElement).addEventListener('change', (ev) => h.settings({ daily: (ev.target as HTMLInputElement).checked }));
    const cl = L.querySelector('#classes')!;
    for (const c of Object.values(CLASSES)) {
      const card = el('div', 'class-card', `<div class="ic">${c.icon}</div><h3 style="color:${c.color}">${c.name}</h3><div class="stats">❤️ ${c.maxHp} · ⚔️ ${c.atk}</div>`);
      card.dataset.cls = c.id;
      card.addEventListener('click', () => h.cls(c.id));
      cl.appendChild(card);
    }
    L.querySelector('#chatbox')!.appendChild(chatBox(true));
  }
  const L = lobbyEl;
  L.querySelector('#code')!.textContent = state.code;
  const cls = me?.cls ?? 'knight';
  L.querySelectorAll<HTMLElement>('.class-card').forEach((c) => c.classList.toggle('on', c.dataset.cls === cls));
  const def = CLASSES[cls];
  L.querySelector('#detail')!.innerHTML = `<div style="font:700 18px var(--pixel);color:${def.color}">${def.icon} ${def.name}</div>
    <div style="margin-top:6px"><b>${esc(def.ability.name)}</b> <span class="muted">(${def.ability.cooldownMs / 1000}s cooldown)</span> — ${esc(def.ability.desc)}</div>
    <div style="margin-top:4px"><b>Passive</b> — ${esc(def.passive)}</div>`;
  const diff = L.querySelector('#diff') as HTMLSelectElement;
  diff.value = state.difficulty;
  diff.disabled = !isHost;
  const pub = L.querySelector('#pub') as HTMLInputElement;
  pub.checked = state.isPublic;
  pub.disabled = !isHost;
  const daily = L.querySelector('#daily') as HTMLInputElement;
  daily.checked = state.daily;
  daily.disabled = !isHost;
  L.querySelector('#plist')!.innerHTML = state.lobby
    .map((p) => `<div class="pitem"><span class="dot" style="background:${p.color}"></span><span class="nm">${CLASSES[p.cls].icon} ${esc(p.name)}${p.id === state.you ? ' <span class="muted">(you)</span>' : ''}</span>${p.id === state.host ? '<span class="tag host">host</span>' : ''}${p.ready ? '<span class="tag ready">ready</span>' : ''}</div>`)
    .join('');
  const ready = L.querySelector('#ready') as HTMLButtonElement;
  ready.textContent = me?.ready ? 'Not ready' : 'Ready';
  const start = L.querySelector('#start') as HTMLButtonElement;
  start.disabled = !isHost;
  const allReady = state.lobby.every((p) => p.ready || p.id === state.host);
  L.querySelector('#hint')!.textContent = isHost
    ? allReady ? 'Everyone is ready. Start when you like!' : 'You can start any time — waiting for others to ready up.'
    : 'Waiting for the host to start the run.';
}
export function resetLobbyEl(): void {
  lobbyEl = null;
}

// ---------- HUD ----------
export interface HudHandlers { ability: () => void; item: (i: (typeof ITEM_ORDER)[number]) => void; help: () => void; mute: () => boolean; zoom: (d: number) => void }
let hudEl: HTMLDivElement | null = null;
let lastPartyKey = '';
export function showHud(h: HudHandlers, muted: boolean): HTMLCanvasElement {
  layers.hud.innerHTML = '';
  hudEl = el('div');
  hudEl.innerHTML = `
    <div class="hud-top-left panel"><h3 id="h-floor"></h3><div class="muted" id="h-act" style="font-size:12px"></div><div class="mods" id="h-mods"></div><div class="timer" id="h-wraith"></div></div>
    <div class="bossbar hidden" id="h-boss"><div class="nm" id="h-bossname"></div><div class="bar"><div class="fill" id="h-bossfill"></div></div></div>
    <div class="effects" id="h-effects"></div>
    <div class="party" id="h-party"></div>
    <div class="help-btn"><button id="h-zoomout" data-tip="Zoom out (-)">➖</button><button id="h-zoomin" data-tip="Zoom in (+)">➕</button><button id="h-mute" data-tip="Mute (M)">${muted ? '🔇' : '🔊'}</button><button id="h-help" data-tip="Help (H)">❔</button></div>
    <div class="stairs-ind panel hidden" id="h-stairs"></div>
    <div class="hud-bottom panel">
      <div class="vitals"><div class="hearts" id="h-hearts"></div><div class="gold" id="h-gold"></div></div>
      <div class="slot ability" id="h-ability"><kbd class="key">Q</kbd><span id="h-abic"></span><div class="cd" id="h-abcd"></div><span class="cdt" id="h-abt"></span></div>
      ${ITEM_ORDER.map((id) => `<div class="slot" id="h-item-${id}" data-tip="<b>${ITEMS[id].icon} ${ITEMS[id].name}</b>${esc(ITEMS[id].desc)}"><kbd class="key">${ITEMS[id].key}</kbd>${ITEMS[id].icon}<span class="cnt" id="h-cnt-${id}"></span></div>`).join('')}
    </div>
    <div class="relics" id="h-relics"></div>
    <canvas class="minimap" id="h-mini"></canvas>`;
  layers.hud.appendChild(hudEl);
  hudEl.querySelector('#h-ability')!.addEventListener('click', h.ability);
  for (const id of ITEM_ORDER) hudEl.querySelector(`#h-item-${id}`)!.addEventListener('click', () => h.item(id));
  hudEl.querySelector('#h-help')!.addEventListener('click', h.help);
  hudEl.querySelector('#h-zoomin')!.addEventListener('click', () => h.zoom(1.15));
  hudEl.querySelector('#h-zoomout')!.addEventListener('click', () => h.zoom(1 / 1.15));
  const mute = hudEl.querySelector('#h-mute') as HTMLButtonElement;
  mute.addEventListener('click', () => (mute.textContent = h.mute() ? '🔇' : '🔊'));
  lastPartyKey = '';
  showGameChat();
  return hudEl.querySelector('#h-mini') as HTMLCanvasElement;
}
export function hideHud(): void {
  layers.hud.innerHTML = '';
  hudEl = null;
  hideGameChat();
}
export function setMuteIcon(muted: boolean): void {
  const b = hudEl?.querySelector('#h-mute');
  if (b) b.textContent = muted ? '🔇' : '🔊';
}

const heartSvg = (fill: string, stroke = '#2a0a10') => `<svg class="heart" viewBox="0 0 20 18"><path d="M10 17 C2 11 0 7 3 3.5 C5.5 1 8.5 2 10 4.5 C11.5 2 14.5 1 17 3.5 C20 7 18 11 10 17Z" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/></svg>`;

export function updateHud(aiming: string | null): void {
  if (!hudEl) return;
  const H = hudEl;
  const me = state.me();
  const info = state.meInfo();
  const q = (s: string) => H.querySelector(s) as HTMLElement;
  q('#h-floor').textContent = state.boss ? `Floor ${state.floorNum} · Guardian` : `Floor ${state.floorNum}`;
  q('#h-act').textContent = `${ACTS[state.act]?.name ?? ''} · ${state.floorNum}/${FINAL_FLOOR}`;
  const modsKey = state.mods.join(',');
  if (q('#h-mods').dataset.k !== modsKey) {
    q('#h-mods').dataset.k = modsKey;
    q('#h-mods').innerHTML = state.mods.map((m) => `<span class="mod" data-tip="<b>${MODIFIERS[m].icon} ${MODIFIERS[m].name}</b>${esc(MODIFIERS[m].desc)}">${MODIFIERS[m].icon} ${MODIFIERS[m].name}</span>`).join('');
  }
  const w = state.hud.wraithIn;
  const wr = q('#h-wraith');
  if (state.boss) wr.textContent = '';
  else if (w > 0 && w < 1e9) {
    wr.textContent = `👻 Wraith in ${fmtTime(w / 1000)}`;
    wr.classList.toggle('warn', w < 20000);
  } else {
    wr.textContent = '👻 Wraiths are hunting!';
    wr.classList.add('warn');
  }
  const hb = q('#h-boss');
  hb.classList.toggle('hidden', !state.hud.bossMax);
  if (state.hud.bossMax) {
    q('#h-bossname').textContent = state.hud.bossName ?? '';
    q('#h-bossfill').style.width = `${(100 * (state.hud.bossHp ?? 0)) / state.hud.bossMax}%`;
  }
  const eff: string[] = [];
  if (state.hud.dark > 0) eff.push(`🌑 Darkness ${Math.ceil(state.hud.dark / 1000)}s`);
  if (state.hud.rush > 0) eff.push(`💰 Gold Rush ${Math.ceil(state.hud.rush / 1000)}s`);
  const effKey = eff.join('|');
  if (q('#h-effects').dataset.k !== effKey) {
    q('#h-effects').dataset.k = effKey;
    q('#h-effects').innerHTML = eff.map((e) => `<div class="effect">${e}</div>`).join('');
  }
  const st = q('#h-stairs');
  if (state.hud.onStairs > 0) {
    st.classList.remove('hidden');
    st.textContent = state.hud.descendIn > 0 ? `🪜 Descending in ${(state.hud.descendIn / 1000).toFixed(1)}…` : `🪜 ${state.hud.onStairs}/${state.hud.needed} on the stairs`;
  } else st.classList.add('hidden');

  if (me && info) {
    const hearts: string[] = [];
    for (let k = 0; k < me.mhp; k++) hearts.push(heartSvg(k < me.hp ? '#ff4d6d' : '#3a2228'));
    for (let k = 0; k < me.sh; k++) hearts.push(heartSvg('#8fd3ff', '#123'));
    const hk = `${me.hp}/${me.mhp}/${me.sh}/${me.s & PS_DOWNED}`;
    if (q('#h-hearts').dataset.k !== hk) {
      q('#h-hearts').dataset.k = hk;
      const compact = `${heartSvg('#ff4d6d')}<span style="font:700 16px var(--pixel)"> ${me.hp}/${me.mhp}</span>${me.sh ? ` ${heartSvg('#8fd3ff', '#123')}<span style="font:700 16px var(--pixel)"> ${me.sh}</span>` : ''}`;
      q('#h-hearts').innerHTML = me.s & PS_DOWNED ? '<span style="color:#ff8a8a;font:700 15px var(--pixel)">💀 Downed — wait for a revive</span>' : me.mhp + me.sh > 20 ? compact : hearts.join('');
    }
    q('#h-gold').textContent = `🪙 ${info.gold}`;
    const def = CLASSES[info.cls];
    q('#h-abic').textContent = def.icon;
    q('#h-ability').dataset.tip = `<b>${def.icon} ${esc(def.ability.name)}</b>${esc(def.ability.desc)}<br><span class="muted">${esc(def.passive)}</span>`;
    const cdFrac = me.cd > 0 ? me.cd / info.abilityMs : 0;
    q('#h-abcd').style.background = cdFrac > 0 ? `conic-gradient(rgba(0,0,0,.7) ${cdFrac * 360}deg, transparent 0)` : '';
    q('#h-abt').textContent = me.cd > 0 ? String(Math.ceil(me.cd / 1000)) : '';
    q('#h-ability').classList.toggle('aiming', aiming === 'ability');
    for (const id of ITEM_ORDER) {
      q(`#h-cnt-${id}`).textContent = String(info.items[id]);
      q(`#h-item-${id}`).classList.toggle('empty', info.items[id] <= 0);
      q(`#h-item-${id}`).classList.toggle('aiming', aiming === id);
    }
    const rk = info.relics.join(',');
    if (q('#h-relics').dataset.k !== rk) {
      q('#h-relics').dataset.k = rk;
      q('#h-relics').innerHTML = info.relics.map((r) => `<div class="relic" data-tip="${esc(relicTip(r))}">${RELICS[r].icon}</div>`).join('');
      q('#h-relics').classList.toggle('panel', info.relics.length > 0);
    }
  }
  const party = [...state.party.values()].filter((p) => p.id !== state.you);
  const pk = party.map((p) => {
    const t = state.players.get(p.id);
    return `${p.id}:${t?.hp}:${t?.mhp}:${t?.s}:${p.connected}`;
  }).join('|');
  if (pk !== lastPartyKey) {
    lastPartyKey = pk;
    q('#h-party').innerHTML = party.map((p) => {
      const t = state.players.get(p.id);
      const down = t ? !!(t.s & PS_DOWNED) : false;
      const spec = t ? !!(t.s & PS_SPECTATOR) : true;
      const status = !p.connected ? 'disconnected' : spec ? 'joining next floor' : down ? '💀 downed' : '';
      return `<div class="member ${down ? 'down' : ''}" style="border-left-color:${p.color}"><div class="top"><span>${CLASSES[p.cls].icon} ${esc(p.name)}</span><span class="muted">🪙${p.gold}</span></div>
        <div class="bar"><i style="width:${t && t.mhp ? (100 * t.hp) / t.mhp : 0}%"></i></div>${status ? `<div class="st">${status}</div>` : ''}</div>`;
    }).join('');
  }
}

// ---------- modal ----------
let modalId = -1;
export function showModal(m: Extract<ServerMsg, { t: 'modal' }>, choose: (opt: number) => void): void {
  modalId = m.id;
  layers.modal.innerHTML = '';
  const wrap = el('div', 'modal-wrap');
  wrap.style.pointerEvents = 'auto';
  wrap.innerHTML = `<div class="modal panel"><div class="ic">${m.icon}</div><h2>${esc(m.title)}</h2><p>${esc(m.text)}</p><div class="opts"></div></div>`;
  const opts = wrap.querySelector('.opts')!;
  m.options.forEach((o, i) => {
    const b = el('button', 'opt', `${o.icon ? `<span class="oi">${o.icon}</span>` : ''}<span><div>${esc(o.label)}</div>${o.desc ? `<div class="od">${esc(o.desc)}</div>` : ''}</span><kbd>${i + 1}</kbd>`);
    b.addEventListener('click', () => choose(i));
    opts.appendChild(b);
  });
  layers.modal.appendChild(wrap);
}
export function closeModal(id?: number): void {
  if (id !== undefined && id !== modalId) return;
  modalId = -1;
  layers.modal.innerHTML = '';
}
export function modalOpen(): number {
  return modalId;
}

// ---------- camp ----------
const SHOP_INFO: Record<ShopItemId, { icon: string; name: string; desc: string }> = {
  potion: { icon: '🧪', name: 'Potion', desc: 'Heal 3 HP when used.' },
  bomb: { icon: '💣', name: 'Bomb', desc: 'Blast a 3x3 area and set off mines.' },
  scroll: { icon: '📜', name: 'Scroll of Insight', desc: 'Marks the 4 nearest mines.' },
  heal: { icon: '🍲', name: 'Hearty Stew', desc: 'Restore all HP now.' },
  maxhp: { icon: '❤️', name: 'Vitality Tonic', desc: '+1 max HP.' },
  relic: { icon: '✨', name: 'Relic', desc: '' },
  reroll: { icon: '🔄', name: 'Restock relics', desc: 'Swap the relics on offer.' },
};
export function renderCamp(buy: (id: number) => void, ready: (v: boolean) => void): void {
  const c = state.camp;
  if (!c) return;
  const info = state.meInfo();
  const me = [...state.party.values()];
  let s = layers.screen.querySelector('.camp-screen') as HTMLDivElement | null;
  if (!s) {
    clearScreen();
    s = el('div', 'screen camp-screen');
    s.innerHTML = `<div class="camp">
      <div class="card panel col"><div class="row" style="justify-content:space-between"><h2>🔥 Camp — the merchant's stall</h2><span class="gold" id="c-gold"></span></div>
        <div class="muted">Rest by the fire. Everyone healed 1 HP. Spend your gold, then ready up for floor <b id="c-next"></b>.</div>
        <div class="shop" id="c-shop"></div></div>
      <div class="card panel col"><h2>Party</h2><div class="plist" id="c-party"></div>
        <div id="c-relics" class="row" style="flex-wrap:wrap;gap:5px"></div>
        <button class="primary" id="c-ready">Ready</button><div class="muted" id="c-timer" style="font-size:12px"></div><div id="c-chat"></div></div>
    </div>`;
    layers.screen.appendChild(s);
    s.querySelector('#c-chat')!.appendChild(chatBox(true));
    s.querySelector('#c-ready')!.addEventListener('click', () => ready(!state.camp?.ready.includes(state.you)));
    s.querySelector('#c-shop')!.addEventListener('click', (ev) => {
      const b = (ev.target as HTMLElement).closest('[data-offer]') as HTMLElement | null;
      if (b) buy(+b.dataset.offer!);
    });
  }
  (s.querySelector('#c-next') as HTMLElement).textContent = String(c.nextFloor);
  (s.querySelector('#c-gold') as HTMLElement).textContent = `🪙 ${info?.gold ?? 0}`;
  s.querySelector('#c-shop')!.innerHTML = c.offers.map((o) => {
    const si = SHOP_INFO[o.item];
    const r = o.relic ? RELICS[o.relic] : null;
    const owned = r && info?.relics.includes(r.id);
    const afford = (info?.gold ?? 0) >= o.price;
    return `<div class="offer ${o.stock <= 0 ? 'sold' : ''}" ${r ? `data-tip="${esc(relicTip(r.id))}"` : ''}><div class="ic">${r ? r.icon : si.icon}</div><div class="nm">${esc(r ? r.name : si.name)}</div><div class="ds">${esc(r ? r.desc : si.desc)}</div>
      <button data-offer="${o.id}" ${o.stock <= 0 || !afford || owned ? 'disabled' : ''}>${o.stock <= 0 ? 'Sold' : owned ? 'Owned' : `<span class="price">🪙 ${o.price}</span>`}</button></div>`;
  }).join('');
  s.querySelector('#c-party')!.innerHTML = me.map((p) => `<div class="pitem"><span class="dot" style="background:${p.color}"></span><span class="nm">${CLASSES[p.cls].icon} ${esc(p.name)}</span><span class="muted">❤️${p.hp}/${p.maxHp} 🪙${p.gold}</span>${c.ready.includes(p.id) ? '<span class="tag ready">ready</span>' : ''}</div>`).join('');
  s.querySelector('#c-relics')!.innerHTML = (info?.relics ?? []).map((r) => `<div class="relic" data-tip="${esc(relicTip(r))}">${RELICS[r].icon}</div>`).join('');
  (s.querySelector('#c-ready') as HTMLButtonElement).textContent = c.ready.includes(state.you) ? 'Not ready' : `Ready — descend to floor ${c.nextFloor}`;
}
export function updateCampTimer(msLeft: number): void {
  const t = layers.screen.querySelector('#c-timer');
  if (t) t.textContent = `Leaving automatically in ${fmtTime(Math.max(0, msLeft) / 1000)}`;
}

// ---------- game over ----------
export function renderOver(m: Extract<ServerMsg, { t: 'over' }>, again: () => void, home: () => void): void {
  clearScreen();
  const s = el('div', 'screen');
  s.innerHTML = `<div class="over panel">
    <h1 style="color:${m.victory ? '#ffd257' : '#ff7a7a'}">${m.victory ? '👑 Victory!' : '💀 Defeat'}</h1>
    <div class="muted">${m.victory ? 'You conquered the Abyss.' : `The cave claimed your party on floor ${m.floor}.`} · ${fmtTime(m.seconds)}</div>
    <div class="score">${m.score.toLocaleString()}</div>
    <div class="muted">${m.rank ? `#${m.rank} on the ${m.daily ? `daily (${m.daily})` : 'global'} leaderboard!` : 'Not quite leaderboard material — yet.'}</div>
    <table class="stats"><tr><th></th><th>Gold</th><th>Kills</th><th>Digs</th><th>Mines hit</th><th>Correct flags</th><th>Downs</th></tr>
      ${m.stats.map((p) => `<tr><td style="color:${p.color};text-align:left">${CLASSES[p.cls].icon} ${esc(p.name)}</td><td>${p.gold}</td><td>${p.kills}</td><td>${p.digs}</td><td>${p.mines}</td><td>${p.flags}</td><td>${p.downs}</td></tr>`).join('')}
    </table>
    <div class="row" style="justify-content:center"><button class="primary" id="again">Back to lobby</button><button id="home">Main menu</button></div>
  </div>`;
  layers.screen.appendChild(s);
  s.querySelector('#again')!.addEventListener('click', again);
  s.querySelector('#home')!.addEventListener('click', home);
}
