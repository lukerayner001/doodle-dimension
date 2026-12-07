// Room networking over WebRTC (PeerJS), same approach as TV Heads.
// The TV is the host: it owns the room code and keeps the drawing.
// Each Quest connects to the host; the host passes strokes on to everyone.
import { Peer } from 'peerjs';

export const PREFIX = 'doodledim-';
const qs = new URLSearchParams(location.search);

// STUN finds a direct route; TURN relays when there isn't one (ExpressTURN free tier, shared with TV Heads).
const iceServers = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: 'stun:stun.cloudflare.com:3478' },
  {
    urls: ['turn:free.expressturn.com:3478?transport=udp', 'turn:free.expressturn.com:3478?transport=tcp'],
    username: '000000002108901705',
    credential: '+dyhhWeT4XsCsbLO6yWExNws2pM=',
  },
];

function peerOptions() {
  const o = { debug: 1, config: { iceServers } };
  if (qs.has('relay')) o.config.iceTransportPolicy = 'relay'; // ?relay forces the relay (testing)
  if (qs.get('peerhost')) {
    // local testing only
    o.host = qs.get('peerhost');
    o.port = +qs.get('peerport') || 9000;
    o.path = '/';
    o.secure = false;
    o.config = { iceServers: [] };
  }
  return o;
}

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O
export const makeCode = () => Array.from({ length: 4 }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join('');
export const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const MAX_POINTS_PER_STROKE = 6 * 3000;
const send = (c, m) => {
  if (c && c.open) {
    try {
      c.send(m);
    } catch {}
  }
};


// ---------------- per-person undo history ----------------
// Undo only ever reverses YOUR OWN last action: a stroke you drew, a stroke you rubbed out,
// or clearing your strokes. Rubbed-out strokes are kept so undo can bring them back.
class History {
  constructor(strokes) {
    this.strokes = strokes; // Map id -> {id, owner, color, width, d}
    this.byCid = new Map();
  }
  push(cid, entry) {
    if (!this.byCid.has(cid)) this.byCid.set(cid, []);
    const h = this.byCid.get(cid);
    h.push(entry);
    if (h.length > 200) h.shift();
  }
  drew(cid, id) {
    this.push(cid, { k: 'draw', id });
  }
  erase(cid, id) {
    const s = this.strokes.get(id);
    if (!s) return null;
    this.strokes.delete(id);
    this.push(cid, { k: 'erase', list: [s] });
    return s;
  }
  clearMine(cid) {
    const mine = [...this.strokes.values()].filter((s) => s.owner === cid);
    if (!mine.length) return [];
    mine.forEach((s) => this.strokes.delete(s.id));
    this.push(cid, { k: 'erase', list: mine });
    return mine;
  }
  // returns what changed: { removed: [ids], restored: [strokes] }
  undo(cid) {
    const h = this.byCid.get(cid) || [];
    while (h.length) {
      const e = h.pop();
      if (e.k === 'draw') {
        if (!this.strokes.has(e.id)) continue; // already rubbed out by someone: skip
        this.strokes.delete(e.id);
        return { removed: [e.id], restored: [] };
      }
      const back = e.list.filter((s) => !this.strokes.has(s.id));
      if (!back.length) continue;
      back.forEach((s) => this.strokes.set(s.id, s));
      return { removed: [], restored: back };
    }
    return { removed: [], restored: [] };
  }
  reset() {
    this.byCid.clear();
  }
}

// ---------------- host (TV) ----------------
export class HostRoom {
  // onLocal(msg): apply to the TV's own scene. onStatus(text, ok). onPlayers(count)
  // localArtist: this device also draws (a Quest hosting free draw) as artist "H"
  constructor({ onLocal, onStatus, onPlayers, onCode, onGame, onLeave, localArtist = false }) {
    Object.assign(this, { onLocal, onStatus, onPlayers, onCode, onGame, onLeave, localArtist });
    this.version = 0; // goes up whenever the drawing changes (for autosave)
    this.locked = false; // true during the game: no live drawing
    this.conns = new Set();
    this.strokes = new Map(); // id -> {id, owner, color, width, d}
    this.history = new History(this.strokes);
    this.heads = new Map(); // cid -> {p, q}
    this.nextCid = 1;
    this.code = qs.get('room') ? cleanCode(qs.get('room')) : makeCode();
    this.open();
  }

  open() {
    this.onStatus('Opening room…', false);
    const peer = new Peer(PREFIX + this.code, peerOptions());
    this.peer = peer;
    peer.on('open', () => {
      this.onCode(this.code);
      this.onStatus('Room open', true);
    });
    peer.on('connection', (c) => this.setup(c));
    peer.on('disconnected', () => {
      if (!peer.destroyed) {
        this.onStatus('Lost lobby server – reconnecting…', false);
        setTimeout(() => !peer.destroyed && peer.reconnect(), 1000);
      }
    });
    peer.on('error', (err) => {
      if (err.type === 'unavailable-id') {
        // code already in use somewhere: pick another
        peer.destroy();
        this.code = makeCode();
        this.open();
      } else if (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error') {
        this.onStatus('Can’t reach the lobby server – retrying…', false);
      } else {
        console.warn('host error', err.type, err);
      }
    });
  }

  setup(conn) {
    conn.on('open', () => {
      conn.cid = this.nextCid++;
      this.conns.add(conn);
      send(conn, {
        t: 'hello',
        cid: conn.cid,
        strokes: [...this.strokes.values()].map(({ id, color, width, d }) => ({ id, color, width, d })),
        heads: [...this.heads.entries()].map(([cid, h]) => ({ cid, ...h })),
      });
      this.onPlayers(this.conns.size);
    });
    conn.on('data', (m) => this.handle(conn, m));
    conn.on('close', () => this.drop(conn));
    conn.on('error', () => this.drop(conn));
  }

  drop(conn) {
    if (!this.conns.delete(conn)) return;
    this.onLeave?.(conn);
    if (this.heads.delete(conn.cid)) this.emit({ t: 'bye', cid: conn.cid });
    this.onPlayers(this.conns.size);
  }

  // send to everyone except `except`, and to this device's own scene (unless it made the change itself)
  emit(m, except, skipLocal = false) {
    for (const c of this.conns) if (c !== except) send(c, m);
    if (!skipLocal) this.onLocal(m);
  }

  // send a whole stroke to everyone (used when undo brings one back)
  emitStroke(st) {
    this.emit({ t: 'start', id: st.id, color: st.color, width: st.width });
    this.emit({ t: 'pts', id: st.id, d: st.d });
  }

  // load a saved drawing into the room (strokes belong to nobody, so undo won't remove them)
  load(saved) {
    saved.forEach((s, i) => {
      const id = `L-${i + 1}`;
      this.strokes.set(id, { id, owner: 'L', color: s.color, width: s.width, d: [...s.d] });
      this.onLocal({ t: 'start', id, color: s.color, width: s.width });
      this.onLocal({ t: 'pts', id, d: s.d });
    });
  }

  // the drawing as plain data, for saving
  snapshot() {
    return [...this.strokes.values()].filter((s) => s.d.length >= 12).map(({ color, width, d }) => ({ color, width, d }));
  }

  // conn = null means this device itself (the TV, or the hosting Quest)
  handle(conn, m) {
    if (!m || typeof m !== 'object') return;
    const local = !conn;
    const cid = conn ? conn.cid : this.localArtist ? 'H' : 0;
    const canDraw = conn || this.localArtist;
    if (['start', 'pts', 'undo', 'clear', 'erase', 'clearMine'].includes(m.t)) this.version++;
    switch (m.t) {
      case 'start':
        if (this.locked) return;
        if (!canDraw || typeof m.id !== 'string' || !m.id.startsWith(cid + '-')) return;
        if (this.strokes.has(m.id)) return;
        if (!isNum(m.color) || !isNum(m.width)) return;
        this.strokes.set(m.id, { id: m.id, owner: cid, color: m.color, width: m.width, d: [] });
        this.history.drew(cid, m.id);
        this.emit({ t: 'start', id: m.id, color: m.color, width: m.width }, conn, local);
        break;
      case 'pts': {
        const s = this.strokes.get(m.id);
        if (!s || s.owner !== cid || !Array.isArray(m.d) || !m.d.every(isNum)) return;
        if (s.d.length + m.d.length > MAX_POINTS_PER_STROKE) return;
        for (const v of m.d) s.d.push(v);
        this.emit({ t: 'pts', id: m.id, d: m.d }, conn, local);
        break;
      }
      case 'undo': {
        if (this.locked || !canDraw) return;
        const { removed, restored } = this.history.undo(cid);
        removed.forEach((id) => this.emit({ t: 'remove', id }));
        restored.forEach((st) => this.emitStroke(st));
        break;
      }
      case 'erase': {
        // the rubber: anyone can rub out any stroke they touch (undo brings it back)
        if (this.locked || !canDraw || typeof m.id !== 'string') return;
        if (this.history.erase(cid, m.id)) this.emit({ t: 'remove', id: m.id });
        break;
      }
      case 'clearMine': {
        if (this.locked || !canDraw) return;
        this.history.clearMine(cid).forEach((st) => this.emit({ t: 'remove', id: st.id }));
        break;
      }
      case 'tv':
        if (conn) conn.isTV = true; // a TV watching: allowed to clear everything
        break;
      case 'clear':
        // wiping the WHOLE drawing: only from a TV (so nobody can do it from a headset)
        if (conn && !conn.isTV) return;
        if (this.locked && conn) return;
        this.strokes.clear();
        this.history.reset();
        this.emit({ t: 'clear' });
        break;
      case 'head':
        if (!canDraw || !Array.isArray(m.p) || !Array.isArray(m.q)) return;
        if (!m.p.every(isNum) || !m.q.every(isNum)) return;
        this.heads.set(cid, { p: m.p, q: m.q });
        this.emit({ t: 'head', cid, p: m.p, q: m.q }, conn, local);
        break;
      default:
        if (conn) this.onGame?.(conn, m);
    }
  }

  sendTo(conn, m) {
    send(conn, m);
  }

  // actions from the TV's own buttons
  clear() {
    this.handle(null, { t: 'clear' });
  }
}

// ---------------- artist (Quest) ----------------
export class ArtistLink {
  constructor(code, onMsg, onStatus) {
    this.code = code;
    this.onMsg = onMsg;
    this.onStatus = onStatus;
    this.cid = null;
    this.conn = null;
    this.retry = null;
    this.onStatus('Connecting…', false);
    const peer = new Peer(peerOptions());
    this.peer = peer;
    peer.on('open', () => this.connect());
    peer.on('disconnected', () => {
      if (!peer.destroyed) setTimeout(() => !peer.destroyed && peer.reconnect(), 1000);
    });
    peer.on('error', (err) => {
      if (err.type === 'peer-unavailable') {
        this.onStatus(`No room ${this.code} – is the TV page open?`, false);
        this.conn = null;
        this.later();
      } else if (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error') {
        this.onStatus('Can’t reach the lobby server – retrying…', false);
      } else {
        console.warn('artist error', err.type, err);
      }
    });
  }

  later() {
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.connect(), 3000);
  }

  connect() {
    clearTimeout(this.retry);
    if (!this.peer.open) return this.later();
    const conn = this.peer.connect(PREFIX + this.code, { serialization: 'json', reliable: true });
    this.conn = conn;
    conn.on('open', () => this.onStatus(`Connected to room ${this.code}`, true));
    conn.on('data', (m) => {
      if (m && m.t === 'hello') this.cid = m.cid;
      this.onMsg(m);
    });
    const lost = () => {
      if (this.conn !== conn) return;
      this.conn = null;
      this.cid = null;
      this.onStatus('Lost the TV – reconnecting…', false);
      this.later();
    };
    conn.on('close', lost);
    conn.on('error', lost);
  }

  send(m) {
    send(this.conn, m);
  }
}

// ---------------- the hosting Quest's own pen (free draw) ----------------
export class HostLink {
  constructor(room) {
    this.room = room;
    this.cid = 'H';
  }
  send(m) {
    this.room.handle(null, m);
  }
}

// ---------------- offline (turn mode on the headset) ----------------
// Behaves like a room with just you in it, and remembers the strokes so they can be saved.
export class LocalLink {
  constructor(onMsg) {
    this.onMsg = onMsg;
    this.cid = 1;
    this.strokes = new Map();
    this.history = new History(this.strokes);
  }
  send(m) {
    switch (m.t) {
      case 'start':
        this.strokes.set(m.id, { id: m.id, owner: 1, color: m.color, width: m.width, d: [] });
        this.history.drew(1, m.id);
        break;
      case 'pts': {
        const s = this.strokes.get(m.id);
        if (s) for (const v of m.d) s.d.push(v);
        break;
      }
      case 'undo': {
        const { removed, restored } = this.history.undo(1);
        removed.forEach((id) => this.onMsg({ t: 'remove', id }));
        restored.forEach((st) => {
          this.onMsg({ t: 'start', id: st.id, color: st.color, width: st.width });
          this.onMsg({ t: 'pts', id: st.id, d: st.d });
        });
        break;
      }
      case 'erase':
        if (this.history.erase(1, m.id)) this.onMsg({ t: 'remove', id: m.id });
        break;
      case 'clearMine':
      case 'clear':
        this.history.clearMine(1).forEach((st) => this.onMsg({ t: 'remove', id: st.id }));
        break;
    }
  }
  // strokes worth keeping (at least two points)
  drawing() {
    return [...this.strokes.values()].filter((s) => s.d.length >= 12).map(({ color, width, d }) => ({ color, width, d }));
  }
}
