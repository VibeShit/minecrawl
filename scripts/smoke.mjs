// End-to-end smoke test against a running `wrangler dev` (default http://127.0.0.1:8787).
// Two WebSocket clients join a room, start a run and spam actions. Fails on errors or missing ticks.
// Usage: npm run smoke -- [baseUrl] [seconds=15]
const base = process.argv[2] ?? 'http://127.0.0.1:8787';
const seconds = Number(process.argv[3] ?? 15);
const wsBase = base.replace(/^http/, 'ws');
const { code } = await (await fetch(`${base}/api/new`)).json();
console.log('room', code);

function client(name, cls) {
  const ws = new WebSocket(`${wsBase}/api/room/${code}/ws`);
  const c = { ws, name, you: '', counts: {}, floor: null, errors: [], last: null };
  ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', name, cls }));
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    c.counts[m.t] = (c.counts[m.t] ?? 0) + 1;
    if (m.t === 'welcome') c.you = m.you;
    if (m.t === 'lobby') c.host = m.host;
    if (m.t === 'floor') c.floor = m;
    if (m.t === 'tick') c.last = m;
    if (m.t === 'error') c.errors.push(m.text);
    if (m.t === 'modal') ws.send(JSON.stringify({ t: 'choose', id: m.id, opt: 0 }));
    if (m.t === 'camp') ws.send(JSON.stringify({ t: 'campReady', v: true }));
  };
  ws.onerror = (e) => c.errors.push(String(e.message ?? e));
  return c;
}

const a = client('Alice', 'sapper');
const b = client('Bob', 'cleric');
// wait until both have joined (a cold Durable Object can take a moment)
for (let k = 0; k < 100 && !(a.you && b.you); k++) await new Promise((r) => setTimeout(r, 100));
const rooms = await (await fetch(`${base}/api/rooms`)).json();
console.log('registry lists room:', rooms.some((r) => r.code === code));
// whoever connected first is host
const host = [a, b].find((c) => c.you && c.you === (a.host || b.host)) ?? a;
host.ws.send(JSON.stringify({ t: 'start' }));
const end = Date.now() + seconds * 1000;
while (Date.now() < end) {
  await new Promise((r) => setTimeout(r, 150));
  for (const c of [a, b]) {
    if (!c.floor || !c.last) continue;
    const me = c.last.p.find((p) => p.id === c.you);
    if (!me) continue;
    const r = Math.random();
    const x = Math.max(0, Math.min(c.floor.w - 1, me.x + Math.floor(Math.random() * 5) - 2));
    const y = Math.max(0, Math.min(c.floor.h - 1, me.y + Math.floor(Math.random() * 5) - 2));
    if (r < 0.7) c.ws.send(JSON.stringify({ t: 'act', x, y }));
    else if (r < 0.8) c.ws.send(JSON.stringify({ t: 'flag', x, y }));
    else if (r < 0.85) c.ws.send(JSON.stringify({ t: 'ability', x, y }));
    else if (r < 0.9) c.ws.send(JSON.stringify({ t: 'item', id: 'bomb', x, y }));
    else if (r < 0.95) c.ws.send(JSON.stringify({ t: 'dir', dx: Math.sign(Math.random() - 0.5), dy: 0 }));
    else c.ws.send(JSON.stringify({ t: 'chat', text: 'hi' }));
  }
}
for (const c of [a, b]) c.ws.close();
console.log('Alice', a.counts, a.errors);
console.log('Bob', b.counts, b.errors);
const ok = a.counts.tick > seconds * 10 && b.counts.tick > seconds * 10 && !a.errors.length && !b.errors.length;
console.log(ok ? 'SMOKE OK' : 'SMOKE FAILED');
process.exit(ok ? 0 : 1);
