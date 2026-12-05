// Phone player: join the TV room, write fake titles, vote.
import { ArtistLink } from './net.js';

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function startPhone(code, name) {
  const top = document.getElementById('phoneTop');
  const body = document.getElementById('phoneBody');
  let state = null;
  let status = 'Connecting…';
  let error = '';
  let draft = '';

  const link = new ArtistLink(
    code,
    (m) => {
      if (m.t === 'hello') link.send({ t: 'join', name });
      if (m.t === 'state') {
        if (!state || state.phase !== m.phase) {
          error = '';
          if (m.phase === 'write') draft = '';
        }
        state = m;
        render();
      }
      if (m.t === 'lie-bad') {
        error = m.reason;
        render();
      }
    },
    (text, ok) => {
      status = ok ? '' : text;
      renderTop();
    }
  );
  window.__phone = link; // handy for testing

  function renderTop() {
    top.innerHTML = `${esc(name)} · room ${esc(code)}${state ? ` · <span class="score">${state.score} pts</span>` : ''}${
      status ? ` · <span class="err">${esc(status)}</span>` : ''
    }`;
  }

  function render() {
    renderTop();
    const s = state;
    if (!s) {
      body.innerHTML = `<p class="big-msg">Joining…</p>`;
      return;
    }
    switch (s.phase) {
      case 'lobby':
        body.innerHTML = `<h1>You’re in! 🎄</h1><p class="big-msg">Waiting for the game to start…</p>
          <p class="muted">${s.players.map(esc).join(' · ')}</p>`;
        break;
      case 'write':
        if (s.isArtist) {
          body.innerHTML = `<h1>This is your drawing! 🎨</h1><p class="big-msg">Sit back and watch everyone try to work it out.</p>`;
        } else if (s.done) {
          body.innerHTML = `<h1>Sent ✓</h1><p class="big-msg">“${esc(s.mine)}”</p><p class="muted">Waiting for the others…</p>`;
        } else {
          body.innerHTML = `<div class="muted">Drawing ${s.round} of ${s.total}</div>
            <h1>What is it?</h1>
            <p>Look at the TV and write a <b>fake title</b> that will fool everyone.</p>
            <input id="lieIn" class="txtIn" maxlength="60" placeholder="e.g. Rudolph at the dentist" autocomplete="off">
            <div class="err">${esc(error)}</div>
            <button id="lieBtn" class="big gold">Send</button>`;
          const input = body.querySelector('#lieIn');
          input.value = draft;
          input.oninput = () => (draft = input.value);
          const go = () => {
            if (!input.value.trim()) return;
            error = '';
            link.send({ t: 'lie', text: input.value.trim() });
          };
          body.querySelector('#lieBtn').onclick = go;
          input.onkeydown = (e) => e.key === 'Enter' && go();
          input.focus();
        }
        break;
      case 'vote':
        if (s.isArtist) {
          body.innerHTML = `<h1>Your drawing 🎨</h1><p class="big-msg">You get points for everyone who picks the real title.</p>`;
        } else {
          body.innerHTML = `<h1>Which is real?</h1>
            ${s.options
              .map((o) => `<button class="optBtn ${s.voted === o.id ? 'picked' : ''}" data-id="${esc(o.id)}">${esc(o.text)}</button>`)
              .join('')}
            ${s.voted ? '<p class="muted">Picked! You can change your mind until everyone has voted.</p>' : ''}`;
          body.querySelectorAll('.optBtn').forEach((b) => (b.onclick = () => link.send({ t: 'vote', option: b.dataset.id })));
        }
        break;
      case 'reveal':
        body.innerHTML = `<h1>${s.gained ? `+${s.gained} points! 🎉` : 'Look at the TV!'}</h1>
          <p class="big-msg">${s.gotIt ? 'You spotted the real one!' : ''}</p>
          <p>It was really <b>“${esc(s.truth)}”</b> by ${esc(s.artist)}</p>`;
        break;
      case 'scores':
        body.innerHTML = `<h1>You’re ${ordinal(s.rank)}</h1><p class="big-msg">${s.score} points</p>`;
        break;
      case 'final':
        body.innerHTML = `<h1>${s.won ? (s.winners.length > 1 ? '🏆 You tied for first!' : '🏆 You won!') : `${s.winners.map(esc).join(' & ')} ${s.winners.length > 1 ? 'tied!' : 'wins!'}`}</h1>
          <p class="big-msg">You came ${ordinal(s.rank)} with ${s.score} points</p><p class="muted">Happy Christmas! 🎄</p>`;
        break;
    }
  }

  render();
}

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
