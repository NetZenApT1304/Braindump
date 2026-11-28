// Co-op networking over WebRTC, using PeerJS (loaded from a CDN in index.html).
// The host's game runs the world; everyone else mirrors it and sends their
// actions. Connections are direct peer-to-peer; PeerJS's free public server
// is only used to introduce players to each other.
const PREFIX = 'scrapledger-v1-';
const MAX_GUESTS = 3;

export class Net {
  constructor() {
    this.role = 'solo';     // 'solo' | 'host' | 'client'
    this.peer = null;
    this.conns = new Map(); // host: pid -> connection, client: 'h' -> connection
    this.myId = 'h';
    this.code = null;
    this.seq = 0;
    this.onMessage = null;  // (fromPid, msg)
    this.onPeer = null;     // host: (pid, joined)
    this.onLost = null;     // client: host connection dropped
  }
  get available() { return typeof window.Peer === 'function'; }
  get peers() { return [...this.conns.keys()]; }

  host(onReady, onError) {
    const code = String(1000 + Math.floor(Math.random() * 9000));
    this.peer = new window.Peer(PREFIX + code, { debug: 0 });
    this.peer.on('open', () => { this.role = 'host'; this.code = code; this.myId = 'h'; onReady(code); });
    this.peer.on('connection', (c) => this.accept(c));
    this.peer.on('error', (e) => {
      if (e.type === 'unavailable-id') { this.peer.destroy(); this.host(onReady, onError); } // code taken: pick another
      else onError?.(e);
    });
  }

  accept(c) {
    if (this.conns.size >= MAX_GUESTS) { c.on('open', () => c.close()); return; }
    const pid = 'p' + (++this.seq);
    c.on('open', () => { this.conns.set(pid, c); c.send({ t: 'welcome', pid }); this.onPeer?.(pid, true); });
    c.on('data', (m) => this.onMessage?.(pid, m));
    c.on('close', () => { if (this.conns.delete(pid)) this.onPeer?.(pid, false); });
    c.on('error', () => {});
  }

  join(code, onReady, onError) {
    this.peer = new window.Peer({ debug: 0 });
    this.peer.on('open', () => {
      const c = this.peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
      const timer = setTimeout(() => onError?.({ type: 'timeout' }), 12000);
      c.on('open', () => { clearTimeout(timer); this.role = 'client'; this.conns.set('h', c); });
      c.on('data', (m) => {
        if (m.t === 'welcome') { this.myId = m.pid; onReady(m.pid); }
        else this.onMessage?.('h', m);
      });
      c.on('close', () => { this.conns.clear(); this.onLost?.(); });
      c.on('error', (e) => onError?.(e));
    });
    this.peer.on('error', (e) => onError?.(e));
  }

  // Host: to everyone (optionally except one). Client: to the host.
  send(m, except) { for (const [pid, c] of this.conns) if (pid !== except && c.open) c.send(m); }
  sendTo(pid, m) { const c = this.conns.get(pid); if (c?.open) c.send(m); }

  leave() {
    try { this.peer?.destroy(); } catch { /* already gone */ }
    this.peer = null; this.conns.clear(); this.role = 'solo'; this.code = null;
  }
}
