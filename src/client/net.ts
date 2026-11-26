// WebSocket connection to a GameRoom with automatic reconnect (token kept per tab+room in sessionStorage).
import type { ClassId } from '../shared/content';
import type { ClientMsg, ServerMsg } from '../shared/protocol';

export class Net {
  private ws: WebSocket | null = null;
  private retry = 0;
  private closed = false;
  onMessage: (m: ServerMsg) => void = () => {};
  onStatus: (s: 'connecting' | 'open' | 'lost' | 'failed') => void = () => {};

  constructor(public code: string, private name: () => string, private cls: () => ClassId) {}

  connect(): void {
    this.closed = false;
    this.onStatus('connecting');
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/api/room/${this.code}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.onStatus('open');
      const token = sessionStorage.getItem(`mc-token-${this.code}`) ?? undefined;
      this.send({ t: 'hello', name: this.name(), token, cls: this.cls() });
    };
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data as string) as ServerMsg;
      if (m.t === 'welcome') sessionStorage.setItem(`mc-token-${this.code}`, m.token);
      if (m.t === 'error') this.closed = true;
      this.onMessage(m);
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.closed || ev.code === 4000 || ev.code === 4001) {
        this.onStatus('failed');
        return;
      }
      this.onStatus('lost');
      const delay = Math.min(5000, 400 * 2 ** this.retry++);
      setTimeout(() => !this.closed && this.connect(), delay);
    };
  }

  send(m: ClientMsg): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  close(): void {
    this.closed = true;
    this.ws?.close();
    this.ws = null;
  }
}
