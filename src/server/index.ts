// Worker entry: routes /api/* to Durable Objects; everything else is served from public/ by the assets binding.
export { GameRoom } from './room';
export { Registry } from './registry';
export { Leaderboard } from './leaderboard';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newCode(): string {
  let s = '';
  for (let i = 0; i < 5; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    if (path.startsWith('/api/')) {
      const { success } = await env.API_LIMIT.limit({ key: req.headers.get('cf-connecting-ip') ?? '' });
      if (!success) return new Response('Too many requests', { status: 429 });
    }
    if (path === '/api/new') return Response.json({ code: newCode() });
    if (path === '/api/rooms') return env.REGISTRY.get(env.REGISTRY.idFromName('global')).fetch('https://registry/list');
    if (path === '/api/leaderboard') return env.LEADERBOARD.get(env.LEADERBOARD.idFromName('global')).fetch(`https://lb/list${url.search}`);
    const m = path.match(/^\/api\/room\/([A-Z0-9]{4,8})\/ws$/);
    if (m) {
      // plain HTTP requests never reach the room
      if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
      const code = m[1];
      const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
      const fwd = new URL(req.url);
      fwd.searchParams.set('code', code);
      return stub.fetch(new Request(fwd, req));
    }
    if (path.startsWith('/api/')) return new Response('Not found', { status: 404 });
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
