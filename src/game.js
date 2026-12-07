// The Drawful-style guessing game, run by the TV.
// Quests send their saved drawings; phones join as players; the TV runs the rounds.

const TIMES = { write: 90, vote: 45, reveal: 14, scores: 8 }; // seconds
const POINTS = { truth: 1000, fooled: 500, artistPerGuess: 500 };

export const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const shuffle = (a) => {
  a = [...a];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

export class Game {
  // hooks: { send(conn, m), lockDrawing(bool), showDrawing(drawing|null), panel: HTMLElement, onPhase(phase) }
  constructor(hooks) {
    this.h = hooks;
    this.drawings = new Map(); // id -> {id, artist, prompt, n, strokes[], complete}
    this.players = new Map(); // key -> {key, name, score, conn, online}
    this.phase = 'lobby';
    this.order = [];
    this.index = -1;
    this.round = null;
    this.timer = null;
    this.deadline = 0;
    this.render();
    setInterval(() => this.tick(), 250);
  }

  // ---------- incoming ----------
  onMessage(conn, m) {
    switch (m.t) {
      case 'join':
        return this.join(conn, m.name);
      case 'dup':
        return this.drawingStart(conn, m);
      case 'dstroke':
        return this.drawingStroke(conn, m);
      case 'lie':
        return this.lie(conn, m.text);
      case 'vote':
        return this.vote(conn, m.option);
    }
  }

  onLeave(conn) {
    for (const p of this.players.values()) if (p.conn === conn) p.online = false;
    this.render();
    this.checkAllDone();
  }

  playerFor(conn) {
    for (const p of this.players.values()) if (p.conn === conn) return p;
    return null;
  }

  join(conn, name) {
    name = String(name || '').trim().slice(0, 16);
    const key = norm(name);
    if (!key) return;
    let p = this.players.get(key);
    if (!p) {
      p = { key, name, score: 0 };
      this.players.set(key, p);
    }
    p.conn = conn;
    p.online = true;
    this.h.send(conn, { t: 'joined', name: p.name });
    this.sendState(p);
    this.render();
  }

  // ---------- drawings from the headsets ----------
  drawingStart(conn, m) {
    if (typeof m.id !== 'string' || typeof m.prompt !== 'string') return;
    const old = this.drawings.get(m.id);
    if (old && old.complete) return this.h.send(conn, { t: 'dgot', id: m.id });
    this.drawings.set(m.id, {
      id: m.id,
      artist: String(m.artist || 'Someone').slice(0, 16),
      prompt: m.prompt.slice(0, 80),
      n: Math.max(0, m.n | 0),
      strokes: [],
      got: 0,
      complete: (m.n | 0) === 0,
      conn,
    });
    if ((m.n | 0) === 0) this.h.send(conn, { t: 'dgot', id: m.id });
    this.render();
  }

  drawingStroke(conn, m) {
    const d = this.drawings.get(m.id);
    if (!d || d.complete || !Array.isArray(m.d)) return;
    if (!m.d.every((v) => typeof v === 'number' && Number.isFinite(v))) return;
    if (d.strokes[m.i]) return;
    d.strokes[m.i] = { color: +m.color || 0, width: +m.width || 0.008, d: m.d };
    d.got++;
    if (d.got >= d.n) {
      d.complete = true;
      this.h.send(conn, { t: 'dgot', id: d.id });
      this.render();
    }
  }

  readyDrawings() {
    return [...this.drawings.values()].filter((d) => d.complete && d.strokes.length);
  }

  // ---------- flow ----------
  canStart() {
    return this.phase === 'lobby' && this.readyDrawings().length >= 1 && this.onlinePlayers().length >= 2;
  }

  onlinePlayers() {
    return [...this.players.values()].filter((p) => p.online);
  }

  start() {
    if (!this.canStart()) return;
    for (const p of this.players.values()) p.score = 0;
    this.order = shuffle(this.readyDrawings().map((d) => d.id));
    this.index = -1;
    this.h.lockDrawing(true);
    this.nextRound();
  }

  nextRound() {
    this.index++;
    if (this.index >= this.order.length) return this.finish();
    const drawing = this.drawings.get(this.order[this.index]);
    this.round = { drawing, lies: new Map(), votes: new Map(), options: [], gained: new Map() };
    this.h.showDrawing(drawing);
    this.setPhase('write');
  }

  isArtist(p) {
    return this.round && norm(this.round.drawing.artist) === p.key;
  }

  setPhase(phase) {
    this.phase = phase;
    this.deadline = TIMES[phase] ? Date.now() + TIMES[phase] * 1000 : 0;
    if (phase === 'vote') this.buildOptions();
    if (phase === 'reveal') this.score();
    for (const p of this.players.values()) this.sendState(p);
    this.h.onPhase?.(phase);
    this.render();
  }

  tick() {
    if (!this.deadline) return;
    const left = Math.max(0, Math.ceil((this.deadline - Date.now()) / 1000));
    const el = this.h.panel.querySelector('.timer');
    if (el) el.textContent = left;
    if (Date.now() >= this.deadline) this.advance();
  }

  // host's Next button, or the timer running out
  advance() {
    switch (this.phase) {
      case 'write':
        return this.setPhase('vote');
      case 'vote':
        return this.setPhase('reveal');
      case 'reveal':
        return this.setPhase('scores');
      case 'scores':
        return this.nextRound();
    }
  }

  checkAllDone() {
    if (!this.round) return;
    const needed = this.onlinePlayers().filter((p) => !this.isArtist(p));
    if (this.phase === 'write' && needed.length && needed.every((p) => this.round.lies.has(p.key))) this.setPhase('vote');
    else if (this.phase === 'vote' && needed.length && needed.every((p) => this.round.votes.has(p.key))) this.setPhase('reveal');
  }

  lie(conn, text) {
    const p = this.playerFor(conn);
    if (!p || this.phase !== 'write' || this.isArtist(p)) return;
    text = String(text || '').trim().slice(0, 60);
    const n = norm(text);
    if (!n) return this.h.send(conn, { t: 'lie-bad', reason: 'Write something first!' });
    if (n === norm(this.round.drawing.prompt))
      return this.h.send(conn, { t: 'lie-bad', reason: 'That’s the real title! Write a fake one to fool everyone.' });
    for (const [k, l] of this.round.lies)
      if (k !== p.key && norm(l) === n)
        return this.h.send(conn, { t: 'lie-bad', reason: 'Someone already wrote that – try something else.' });
    this.round.lies.set(p.key, text);
    this.sendState(p);
    this.render();
    this.checkAllDone();
  }

  buildOptions() {
    const r = this.round;
    const opts = [{ id: 'truth', text: r.drawing.prompt, author: null }];
    let n = 0;
    for (const [key, text] of r.lies) opts.push({ id: 'o' + n++, text, author: key });
    r.options = shuffle(opts);
  }

  vote(conn, option) {
    const p = this.playerFor(conn);
    if (!p || this.phase !== 'vote' || this.isArtist(p)) return;
    const o = this.round.options.find((x) => x.id === option);
    if (!o || o.author === p.key) return;
    this.round.votes.set(p.key, option);
    this.sendState(p);
    this.render();
    this.checkAllDone();
  }

  score() {
    const r = this.round;
    const add = (key, pts) => {
      const p = this.players.get(key);
      if (!p) return;
      p.score += pts;
      r.gained.set(key, (r.gained.get(key) || 0) + pts);
    };
    const artistKey = norm(r.drawing.artist);
    for (const [voter, optId] of r.votes) {
      const o = r.options.find((x) => x.id === optId);
      if (!o) continue;
      if (o.author === null) {
        add(voter, POINTS.truth);
        add(artistKey, POINTS.artistPerGuess);
      } else {
        add(o.author, POINTS.fooled);
      }
    }
  }

  finish() {
    this.round = null;
    this.h.showDrawing(null);
    this.setPhase('final');
  }

  backToLobby() {
    this.round = null;
    this.h.lockDrawing(false);
    this.h.showDrawing(null);
    this.setPhase('lobby');
  }

  winners() {
    const rank = this.ranking();
    return rank.filter((p) => p.score === rank[0]?.score).map((p) => p.name);
  }

  winnerText() {
    const w = this.winners();
    if (w.length === 1) return `🏆 ${esc(w[0])} wins!`;
    return `🏆 It’s a tie! ${w.map(esc).join(' & ')}`;
  }

  ranking() {
    return [...this.players.values()].sort((a, b) => b.score - a.score);
  }

  // ---------- what each phone should show ----------
  sendState(p) {
    if (!p.conn || !p.online) return;
    const r = this.round;
    const base = { t: 'state', phase: this.phase, score: p.score };
    let m = base;
    switch (this.phase) {
      case 'lobby':
        m = { ...base, players: this.onlinePlayers().map((x) => x.name) };
        break;
      case 'write':
        m = { ...base, round: this.index + 1, total: this.order.length, isArtist: this.isArtist(p), done: r.lies.has(p.key), mine: r.lies.get(p.key) || '' };
        break;
      case 'vote':
        m = {
          ...base,
          isArtist: this.isArtist(p),
          voted: r.votes.get(p.key) || null,
          options: r.options.filter((o) => o.author !== p.key).map(({ id, text }) => ({ id, text })),
        };
        break;
      case 'reveal':
        m = { ...base, gained: r.gained.get(p.key) || 0, truth: r.drawing.prompt, artist: r.drawing.artist, gotIt: r.options.find((o) => o.id === r.votes.get(p.key))?.author === null };
        break;
      case 'scores':
      case 'final': {
        const rank = this.ranking().findIndex((x) => x.key === p.key) + 1;
        m = { ...base, rank, of: this.players.size, winners: this.winners(), won: this.winners().includes(p.name) };
        break;
      }
    }
    this.h.send(p.conn, m);
  }

  // ---------- TV screen ----------
  render() {
    const el = this.h.panel;
    const r = this.round;
    const chips = (list, cls = '') => list.map((x) => `<span class="chip ${cls}">${esc(x)}</span>`).join('');
    const timer = this.deadline ? `<div class="timer">${Math.max(0, Math.ceil((this.deadline - Date.now()) / 1000))}</div>` : '';
    const next = `<button class="nextBtn" data-act="next">Skip ▶</button>`;
    el.className = 'phase-' + this.phase;

    if (this.phase === 'lobby') {
      const ready = this.readyDrawings();
      const loading = [...this.drawings.values()].filter((d) => !d.complete);
      const players = this.onlinePlayers();
      el.innerHTML = `
        <h2>🎄 Tonight’s game</h2>
        <div class="row"><b>Players</b> ${players.length ? chips(players.map((p) => p.name)) : '<i>On your phone: open the game link, tap <b>Play on your phone</b> and type the code</i>'}</div>
        <div class="row"><b>Drawings</b> ${ready.length ? chips(ready.map((d) => d.artist), 'gold') : '<i>On each headset open <b>is.gd/doodledim</b>, type this code under <b>Game time? / join the TV room</b> and tap Join</i>'}
          ${loading.length ? `<span class="muted">receiving ${loading.length}…</span>` : ''}</div>
        <button class="startBtn" data-act="start" ${this.canStart() ? '' : 'disabled'}>Start the game ▶</button>
        <div class="muted small">${this.canStart() ? `${ready.length} drawing${ready.length === 1 ? '' : 's'} · ${players.length} players` : 'Needs at least 1 drawing and 2 players'}</div>`;
    } else if (this.phase === 'write') {
      const needed = this.onlinePlayers().filter((p) => !this.isArtist(p));
      el.innerHTML = `${timer}
        <div class="muted">Drawing ${this.index + 1} of ${this.order.length}</div>
        <h1>What is this?</h1>
        <p>Write a <b>fake title</b> on your phone to fool everyone.</p>
        <div class="row">${needed.map((p) => `<span class="chip ${r.lies.has(p.key) ? 'done' : ''}">${esc(p.name)}${r.lies.has(p.key) ? ' ✓' : ''}</span>`).join('')}</div>
        ${next}`;
    } else if (this.phase === 'vote') {
      const needed = this.onlinePlayers().filter((p) => !this.isArtist(p));
      el.innerHTML = `${timer}
        <h1>Which is the real title?</h1>
        <ol class="options">${r.options.map((o) => `<li>${esc(o.text)}</li>`).join('')}</ol>
        <p>Pick on your phone!</p>
        <div class="row">${needed.map((p) => `<span class="chip ${r.votes.has(p.key) ? 'done' : ''}">${esc(p.name)}${r.votes.has(p.key) ? ' ✓' : ''}</span>`).join('')}</div>
        ${next}`;
    } else if (this.phase === 'reveal') {
      const pickers = (id) =>
        [...r.votes].filter(([, o]) => o === id).map(([k]) => this.players.get(k)?.name || k);
      const lies = r.options.filter((o) => o.author !== null);
      const truth = r.options.find((o) => o.author === null);
      el.innerHTML = `${timer}
        ${lies
          .map((o) => {
            const who = pickers(o.id);
            return `<div class="reveal lie"><div class="txt">${esc(o.text)}</div>
              <div class="by">fake by <b>${esc(this.players.get(o.author)?.name || '?')}</b>${who.length ? ` · fooled ${chips(who)} <b class="pts">+${who.length * POINTS.fooled}</b>` : ' · fooled nobody'}</div></div>`;
          })
          .join('')}
        <div class="reveal truth"><div class="label">THE TRUTH</div><div class="txt">${esc(truth.text)}</div>
          <div class="by">drawn by <b>${esc(r.drawing.artist)}</b>${pickers('truth').length ? ` · guessed by ${chips(pickers('truth'))}` : ' · nobody guessed it!'}</div></div>
        ${next}`;
    } else if (this.phase === 'scores' || this.phase === 'final') {
      const rank = this.ranking();
      const final = this.phase === 'final';
      el.innerHTML = `${final ? '' : timer}
        <h1>${final ? this.winnerText() : 'Scores'}</h1>
        <ol class="scores">${rank
          .map((p, i) => {
            const g = r?.gained.get(p.key);
            return `<li class="${i === 0 ? 'top' : ''}"><span>${esc(p.name)}</span><b>${p.score}</b>${!final && g ? `<em>+${g}</em>` : ''}</li>`;
          })
          .join('')}</ol>
        ${final ? `<button class="startBtn" data-act="lobby">Back to the lobby</button>` : next}`;
    }
    el.querySelectorAll('[data-act]').forEach((b) => {
      b.onclick = () => {
        const a = b.dataset.act;
        if (a === 'start') this.start();
        if (a === 'next') this.advance();
        if (a === 'lobby') this.backToLobby();
      };
    });
  }
}
