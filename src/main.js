import { startTV } from './tv.js';
import { startArtist } from './artist.js';
import { startPhone } from './phone.js';
import { cleanCode } from './net.js';
import { deckFor } from './prompts.js';
import { saveDrawing, listDrawings, clearDrawings, getSettings, setSettings, newId, saveSketch, getSketch, listSketches, deleteSketch } from './store.js';

const qs = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const show = (id) => {
  for (const s of document.querySelectorAll('.screen')) s.classList.add('hidden');
  $(id).classList.remove('hidden');
};
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ---------------- TV ----------------
function host() {
  show('tvUI');
  startTV();
}

function watch(code) {
  code = cleanCode(code);
  if (code.length !== 4) return ($('watchErr').textContent = 'Type the 4-letter code shown in the headset');
  history.replaceState(null, '', `?watch=${code}`);
  show('tvUI');
  startTV({ watch: code });
}

// ---------------- Quest: free draw (this headset hosts, friends join, TV can watch) ----------------
const fmtWhen = (t) => {
  const d = new Date(t);
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
};

async function studio() {
  show('studioUI');
  const list = await listSketches().catch(() => []);
  const box = $('sketchList');
  if (list.length) {
    box.innerHTML = list
      .map(
        (k) => `<div class="sketchRow" data-id="${esc(k.id)}">
          <div class="nm"><b>${esc(k.name)}</b><span class="muted small">${fmtWhen(k.updated)} · ${k.strokes.length} strokes · ${k.env === 'white' ? 'White room' : 'Christmas room'}</span></div>
          <button class="green" data-act="open">Continue</button><button class="alt" data-act="del">🗑</button></div>`
      )
      .join('');
    box.querySelectorAll('.sketchRow').forEach((row) => {
      const id = row.dataset.id;
      row.querySelector('[data-act=open]').onclick = async () => openSketch(await getSketch(id));
      row.querySelector('[data-act=del]').onclick = async () => {
        if (!confirm('Delete this drawing? This can’t be undone.')) return;
        await deleteSketch(id);
        studio();
      };
    });
  }
  $('sketchNew').onclick = () => {
    const name = $('sketchName').value.trim() || `Drawing ${fmtWhen(Date.now())}`;
    const now = Date.now();
    openSketch({ id: newId(), name: name.slice(0, 30), created: now, updated: now, env: getSettings().env || 'christmas', strokes: [] });
  };
  $('studioHome').onclick = () => (location.href = location.pathname);
}

function openSketch(sketch) {
  setSettings({ env: sketch.env || 'christmas' }); // draw it in the room it was made in
  history.replaceState(null, '', '?studio');
  show('artistUI');
  $('artistInfo').innerHTML = `<h2>✏️ ${esc(sketch.name)}</h2>
    <div>Room code: <span id="studioCode" class="promptBox" style="display:inline-block;padding:4px 14px;margin:6px 0;font-size:1.6rem;letter-spacing:6px">····</span></div>
    <div class="small">Friends: on their Quest open <b>is.gd/doodledim</b> and type the code to draw with you.<br>
      TV: open the same link, under <b>On the TV</b> type the code and tap <b>Watch</b>.</div>
    <p><span id="artistStatus">Opening room…</span> · <span id="studioPeople">just you</span></p>
    <p><span id="saveState" class="muted small"></span> <button id="saveNow" class="green" style="padding:8px 14px">Save now</button>
      <button id="studioBack" class="alt" style="padding:8px 14px">Saved drawings</button></p>
    <p class="small muted">Press <b>Enter VR</b> at the bottom. It saves by itself every 20 seconds and when you leave VR.</p>`;
  let handle = null;
  let savedVersion = -1;
  const save = async (why) => {
    const room = handle?.room;
    if (!room || room.version === savedVersion) return;
    const version = room.version;
    sketch.strokes = room.snapshot();
    sketch.updated = Date.now();
    try {
      await saveSketch(sketch);
      savedVersion = version;
      $('saveState').textContent = `Saved ✓ ${new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
    } catch (e) {
      $('saveState').textContent = 'Couldn’t save – is the headset storage full?';
    }
  };
  handle = startArtist({
    host: {
      saved: sketch.strokes,
      onCode: (code) => ($('studioCode').textContent = code),
      onExitVR: () => save('left VR'),
      onPeople: (n) => ($('studioPeople').textContent = n === 0 ? 'just you' : `${n} other${n === 1 ? '' : 's'} connected`),
    },
  });
  savedVersion = handle.room.version; // nothing new yet
  setInterval(() => save('auto'), 20000);
  handle.room && document.addEventListener('visibilitychange', () => document.hidden && save('hidden'));
  window.addEventListener('pagehide', () => save('leaving'));
  $('saveNow').onclick = () => {
    savedVersion = -1;
    save('button');
  };
  $('studioBack').onclick = async () => {
    await save('back');
    location.href = location.pathname + '?studio';
  };
  window.__studio = { handle, save, sketch }; // for testing
  return handle;
}

// ---------------- Quest: join the TV room (live draw + send saved drawings) ----------------
async function joinRoom(code) {
  code = cleanCode(code);
  if (code.length !== 4) {
    $('codeInput').focus();
    $('joinErr').textContent = 'Type the 4-letter code shown on the TV';
    return;
  }
  $('artistCode').textContent = code;
  show('artistUI');
  const saved = await listDrawings().catch(() => []);
  const sent = new Set();
  const sendEl = $('sendStatus');
  sendEl.textContent = saved.length ? `${saved.length} saved drawing${saved.length === 1 ? '' : 's'} on this headset` : '';
  startArtist({
    code,
    onMessage: (m, net) => {
      if (m.t === 'hello' && saved.length) {
        sendEl.textContent = `Sending ${saved.length} drawing${saved.length === 1 ? '' : 's'} to the TV…`;
        for (const d of saved) {
          net.send({ t: 'dup', id: d.id, artist: d.artist, prompt: d.prompt, n: d.strokes.length });
          d.strokes.forEach((s, i) => net.send({ t: 'dstroke', id: d.id, i, color: s.color, width: s.width, d: s.d }));
        }
      }
      if (m.t === 'dgot') {
        sent.add(m.id);
        sendEl.textContent =
          sent.size >= saved.length
            ? `✓ Sent all ${saved.length} drawing${saved.length === 1 ? '' : 's'} to the TV`
            : `Sent ${sent.size} of ${saved.length}…`;
      }
    },
  });
}

// ---------------- Quest: take your turn ----------------
async function turn() {
  show('turnUI');
  let settings = getSettings();
  const saved = await listDrawings().catch(() => []);
  $('savedInfo').textContent = saved.length
    ? `Saved on this headset: ${saved.length} drawing${saved.length === 1 ? '' : 's'} (${saved.map((d) => d.artist).join(', ')})`
    : 'No drawings saved on this headset yet.';
  $('deleteAll').classList.toggle('hidden', !saved.length);
  $('deleteAll').onclick = async () => {
    if (!confirm('Delete ALL saved drawings on this headset? This can’t be undone.')) return;
    if (!confirm('Really delete them? Only do this after the game.')) return;
    await clearDrawings();
    setSettings({ used: [] });
    location.reload();
  };

  // straight to the TV room from here (the turn screen is where the headset usually is)
  const goJoin = () => {
    const c = cleanCode($('turnCode').value);
    if (c.length !== 4) return ($('turnJoinErr').textContent = 'Type the 4-letter code shown on the TV');
    history.replaceState(null, '', `?code=${c}`);
    joinRoom(c);
  };
  $('turnJoin').onclick = goJoin;
  $('turnCode').oninput = (e) => {
    e.target.value = cleanCode(e.target.value);
    $('turnJoinErr').textContent = '';
  };
  $('turnCode').onkeydown = (e) => e.key === 'Enter' && goJoin();

  const pickDeck = () => {
    $('deckPick').classList.remove('hidden');
    $('nameStep').classList.add('hidden');
    $('deckPick').querySelectorAll('button').forEach(
      (b) =>
        (b.onclick = () => {
          settings = setSettings({ deck: +b.dataset.deck });
          $('deckPick').classList.add('hidden');
          $('nameStep').classList.remove('hidden');
          $('turnName').focus();
        })
    );
  };
  if (!settings.deck) pickDeck();
  else $('turnName').focus();

  let skips = 1;
  let artistHandle = null;
  const state = { prompt: '', name: '' };

  function choosePrompt() {
    const used = new Set(getSettings().used || []);
    const deck = deckFor(settings.deck);
    let left = deck.filter((p) => !used.has(p) && p !== state.prompt);
    if (!left.length) left = deck.filter((p) => p !== state.prompt); // ran out: start again
    state.prompt = left[Math.floor(Math.random() * left.length)];
    if (artistHandle) artistHandle.refresh();
  }

  $('turnGo').onclick = () => {
    const name = $('turnName').value.trim();
    if (!name) {
      $('turnErr').textContent = 'Type your name first';
      return;
    }
    state.name = name.slice(0, 16);
    choosePrompt();
    // the drawing room (offline) – Enter VR button appears at the bottom
    const turnInfo = {
      get prompt() {
        return state.prompt;
      },
      onExitVR: () => {
        const strokes = artistHandle.net.drawing();
        $('doneMsg').textContent = strokes.length
          ? `“${state.prompt}” by ${state.name}`
          : 'You haven’t drawn anything yet!';
        $('saveBtn').disabled = !strokes.length;
        $('doneBox').classList.remove('hidden');
      },
    };
    show('artistUI');
    $('artistInfo').innerHTML = `<h2>🎨 ${esc(state.name)}, draw this:</h2>
      <div class="promptBox">${esc(state.prompt)}</div>
      ${skips > 0 ? '<button id="skip2" class="alt" style="padding:8px 14px">Give me a different one</button>' : ''}
      <p>Press <b>Enter VR</b> at the bottom. When you’ve finished, <b>hold A + X together</b> for 2 seconds.</p>`;
    const skip2 = $('skip2');
    if (skip2)
      skip2.onclick = () => {
        skips--;
        choosePrompt();
        $('artistInfo').querySelector('.promptBox').textContent = state.prompt;
        skip2.remove();
      };
    artistHandle = startArtist({ turn: turnInfo });
    window.__turn = { state, handle: artistHandle, turnInfo }; // for testing
  };
  $('turnName').onkeydown = (e) => e.key === 'Enter' && $('turnGo').click();

  $('backBtn').onclick = () => $('doneBox').classList.add('hidden');
  $('saveBtn').onclick = async () => {
    const strokes = artistHandle.net.drawing();
    if (!strokes.length) return;
    $('saveBtn').disabled = true;
    await saveDrawing({ id: newId(), artist: state.name, prompt: state.prompt, deck: settings.deck, at: Date.now(), strokes });
    const used = new Set(getSettings().used || []);
    used.add(state.prompt);
    setSettings({ used: [...used] });
    $('doneBox').querySelector('main').innerHTML = `<h1>Saved! 🎉</h1>
      <p class="big-msg" style="font-size:1.3rem">Your drawing is kept on this headset for tonight’s game.<br><br>Pass the headset to the next person.</p>
      <button id="nextPerson" class="big red">Next person</button>`;
    $('nextPerson').onclick = () => (location.href = location.pathname + '?turn');
  };
}

// ---------------- phone ----------------
function phone() {
  const name = $('phoneName').value.trim().slice(0, 16);
  const code = cleanCode($('phoneCode').value);
  if (!name) return ($('phoneErr').textContent = 'Type your name');
  if (code.length !== 4) return ($('phoneErr').textContent = 'Type the 4-letter code shown on the TV');
  setSettings({ phoneName: name });
  history.replaceState(null, '', `?play=${code}`);
  show('phoneUI');
  startPhone(code, name);
}

// ---------------- room choice (Christmas room / white room) ----------------
function setupEnvButtons() {
  const mark = () => {
    const env = getSettings().env || 'christmas';
    document.querySelectorAll('.envSeg button').forEach((b) => b.classList.toggle('on', b.dataset.env === env));
  };
  document.querySelectorAll('.envSeg button').forEach(
    (b) =>
      (b.onclick = () => {
        setSettings({ env: b.dataset.env });
        mark();
      })
  );
  mark();
}
setupEnvButtons();

// ---------------- home ----------------
$('hostBtn').onclick = host;
$('studioBtn').onclick = () => {
  history.replaceState(null, '', '?studio');
  studio();
};
$('watchBtn').onclick = () => watch($('watchCode').value);
$('watchCode').addEventListener('input', (e) => {
  e.target.value = cleanCode(e.target.value);
  $('watchErr').textContent = '';
});
$('watchCode').addEventListener('keydown', (e) => e.key === 'Enter' && watch(e.target.value));
$('turnBtn').onclick = () => {
  history.replaceState(null, '', '?turn');
  turn();
};
$('joinBtn').onclick = () => joinRoom($('codeInput').value);
for (const id of ['codeInput', 'phoneCode'])
  $(id).addEventListener('input', (e) => {
    e.target.value = cleanCode(e.target.value);
    $('joinErr').textContent = '';
    $('phoneErr').textContent = '';
  });
$('codeInput').addEventListener('keydown', (e) => e.key === 'Enter' && joinRoom(e.target.value));
$('phoneBtn').onclick = phone;
$('phoneCode').addEventListener('keydown', (e) => e.key === 'Enter' && phone());
$('phoneName').value = getSettings().phoneName || '';

if (qs.has('host')) host();
else if (qs.get('watch')) watch(qs.get('watch'));
else if (qs.has('studio')) studio();
else if (qs.has('turn')) turn();
else {
  const c = cleanCode(qs.get('code') || qs.get('play') || '');
  if (c) {
    $('codeInput').value = c;
    $('phoneCode').value = c;
  }
  show('home');
}
