import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { StrokeSet } from './ribbon.js';
import { buildEnvironment } from './room.js';
import { getSettings } from './store.js';
import { addControllerHints } from './hints.js';
import { DrawSound, unlockAudio } from './sound.js';
import { ArtistLink, LocalLink, HostRoom, HostLink } from './net.js';

// opts.host  -> { saved, onCode(code), onPeople(n), onStatus } : this Quest hosts a free-draw room
// opts.code  -> live drawing in a TV room (or a friend's free-draw room)
// opts.turn  -> { prompt, onExitVR } : offline "take your turn" drawing, kept on this headset
// opts.onMessage -> extra handler for room messages
export function startArtist(opts) {
const turn = opts.turn || null;
unlockAudio();
const sound = new DrawSound();
const COLORS = [0xff3b30, 0xff9500, 0xffcc00, 0x34c759, 0x00c7be, 0x007aff, 0xaf52de, 0xff2d92, 0xffffff, 0x333333];
const SIZES = [0.004, 0.008, 0.016, 0.03];
const MIN_STEP = 0.004; // metres between points
const TIP_OFFSET = 0.07; // brush tip in front of the controller

let colorIdx = 5;
let sizeIdx = 1;
let strokeCount = 0;

// ---- scene ----
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
document.body.appendChild(renderer.domElement);
document.getElementById('vrSlot').appendChild(VRButton.createButton(renderer));

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.01, 50);
camera.position.set(0, 1.6, 0.5);
// "rig" carries you around: the headset and controllers sit inside it,
// so moving the rig moves you through the world
const rig = new THREE.Group();
rig.add(camera);

const christmas = buildEnvironment(scene, getSettings().env);

const floorRing = new THREE.Mesh(
  new THREE.RingGeometry(0.45, 0.5, 48).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x5f5 })
);
floorRing.position.y = 0.01; // just above the rug
scene.add(floorRing); // green = connected, red = not connected

scene.add(rig);
const hints = addControllerHints(renderer, rig, camera);
const strokes = new StrokeSet(scene);

// ---- network ----
const statusEl = document.getElementById('artistStatus');
// other artists' heads, so you can see who you're drawing with
const others = new Map();
const headColors = [0xffb703, 0x8ecae6, 0xf28482, 0x90be6d, 0xcdb4db];
function otherHead(cid, p, q) {
  let h = others.get(cid);
  if (!h) {
    h = new THREE.Group();
    const n = typeof cid === 'number' ? cid : 0;
    h.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.22, 0.24), new THREE.MeshLambertMaterial({ color: headColors[n % headColors.length] })));
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.09, 0.02), new THREE.MeshBasicMaterial({ color: 0x111111 }));
    visor.position.set(0, 0.01, -0.125);
    h.add(visor);
    scene.add(h);
    others.set(cid, h);
  }
  h.userData.p = new THREE.Vector3().fromArray(p);
  h.userData.q = new THREE.Quaternion().fromArray(q);
  if (!h.userData.seen) {
    h.position.copy(h.userData.p);
    h.quaternion.copy(h.userData.q);
    h.userData.seen = true;
  }
}
function dropHead(cid) {
  others.get(cid)?.removeFromParent();
  others.delete(cid);
}

const setStatus = (text, ok) => {
  if (statusEl) {
    statusEl.textContent = text;
    statusEl.className = ok ? 'ok' : 'bad';
  }
  floorRing.material.color.set(ok ? 0x55ff55 : 0xff4444);
  opts.host?.onStatus?.(text, ok);
};
const onRoomMsg = (m) => {
  strokes.handle(m);
  if (m.t === 'hello') {
    for (const cid of [...others.keys()]) dropHead(cid);
    for (const h of m.heads || []) if (h.cid !== net?.cid) otherHead(h.cid, h.p, h.q);
  }
  if (m.t === 'head' && m.cid !== net?.cid) otherHead(m.cid, m.p, m.q);
  if (m.t === 'bye') dropHead(m.cid);
  opts.onMessage?.(m, net);
};
let hostRoom = null;
let hostCode = '';
let net;
if (turn) net = new LocalLink(onRoomMsg);
else if (opts.host) {
  hostRoom = new HostRoom({
    localArtist: true,
    onLocal: onRoomMsg,
    onStatus: setStatus,
    onPlayers: (n) => opts.host.onPeople?.(n),
    onCode: (code) => {
      hostCode = code;
      opts.host.onCode?.(code);
      drawHelp();
    },
  });
  net = new HostLink(hostRoom);
  if (opts.host.saved?.length) hostRoom.load(opts.host.saved);
} else net = new ArtistLink(opts.code, onRoomMsg, setStatus);
if (turn) floorRing.visible = false;
renderer.xr.addEventListener('sessionend', () => {
  turn?.onExitVR?.();
  opts.host?.onExitVR?.();
});

window.__artist = net; // handy for testing

// ---- controllers ----
const tipGeo = new THREE.SphereGeometry(1, 16, 12);
const stickGeo = new THREE.CylinderGeometry(0.004, 0.006, TIP_OFFSET, 8).rotateX(Math.PI / 2).translate(0, 0, -TIP_OFFSET / 2);
const controllers = [];
const MOVE_SPEED = 1.5; // metres per second

for (let i = 0; i < 2; i++) {
  const c = renderer.xr.getController(i);
  const hand = i;
  const tip = new THREE.Mesh(tipGeo, new THREE.MeshBasicMaterial({ color: COLORS[colorIdx] }));
  tip.position.set(0, 0, -TIP_OFFSET);
  c.add(tip);
  c.add(new THREE.Mesh(stickGeo, new THREE.MeshLambertMaterial({ color: 0x888888 })));
  c.userData = { tip, src: null, stroke: null, stickReady: true, aWas: false, bHeldSince: 0, cleared: false };
  c.addEventListener('connected', (e) => (c.userData.src = e.data));
  // grip = eraser while held (see penInput); undo is on A / X
  c.addEventListener('disconnected', () => {
    endStroke(c);
    c.userData.src = null;
  });
  // drawing is driven by how far the trigger is squeezed (see penInput below)
  c.userData.hand = hand;
  rig.add(c);
  controllers.push(c);
}

// ---- help board: floats low on your left and follows you ----
const COLOR_NAMES = ['Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Blue', 'Purple', 'Pink', 'White', 'Black'];
if (christmas.name === 'white') {
  COLORS[8] = 0xa9afba; // white would vanish on white
  COLOR_NAMES[8] = 'Grey';
}
const SIZE_NAMES = ['Fine', 'Medium', 'Thick', 'Chunky'];
const helpCanvas = document.createElement('canvas');
helpCanvas.width = 1024;
helpCanvas.height = 640;
window.__helpCanvas = helpCanvas; // for testing
const helpTex = new THREE.CanvasTexture(helpCanvas);
helpTex.colorSpace = THREE.SRGBColorSpace;
const help = new THREE.Mesh(
  new THREE.PlaneGeometry(0.44, 0.275),
  new THREE.MeshBasicMaterial({ map: helpTex, transparent: true, side: THREE.DoubleSide })
);
help.renderOrder = 10;
scene.add(help);
let helpPlaced = false;
let flashText = '';
let flashUntil = 0;

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, r);
  else g.rect(x, y, w, h);
}

// top-down picture of one controller with its buttons labelled
function drawController(g, ox, hand) {
  const right = hand === 'right';
  const inward = right ? -1 : 1; // thumbstick sits on the inner side
  const cx = ox + (right ? 160 : 352);
  const cy = 290;
  const lx = right ? ox + 285 : ox + 228; // label column
  g.textAlign = right ? 'left' : 'right';

  // body + handle
  g.fillStyle = '#3a3f4a';
  g.strokeStyle = '#8a93a6';
  g.lineWidth = 4;
  roundRect(g, cx - 38, cy + 30, 76, 120, 30);
  g.fill();
  g.stroke();
  g.beginPath();
  g.ellipse(cx, cy - 10, 92, 72, 0, 0, Math.PI * 2);
  g.fill();
  g.stroke();

  const stick = [cx + inward * 38, cy - 22];
  const top = [cx - inward * 38, cy - 42]; // B / Y
  const low = [cx - inward * 22, cy + 22]; // A / X

  const leader = ([x, y], ty, lines, colour) => {
    g.strokeStyle = colour;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(lx + (right ? -12 : 12), ty - 9);
    g.stroke();
    lines.forEach((t, i) => {
      g.fillStyle = i === 0 ? '#fff' : '#bbb';
      g.font = i === 0 ? 'bold 30px sans-serif' : '24px sans-serif';
      g.fillText(t, lx, ty + i * 30);
    });
  };
  leader(stick, 180, right ? ['Stick: turn ◀▶', '▲▼: brush size'] : ['Stick: walk'], '#cfd6e4');
  leader(top, 270, ['Tap: colour ' + (right ? '▸' : '◂'), 'Hold: clear yours'], '#ffb703');
  leader(low, 360, ['Undo', 'your last thing'], '#8ecae6');


  // thumbstick
  g.fillStyle = '#20242c';
  g.beginPath();
  g.arc(stick[0], stick[1], 30, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#596173';
  g.beginPath();
  g.arc(stick[0], stick[1], 17, 0, Math.PI * 2);
  g.fill();

  const button = ([x, y], letter, colour) => {
    g.fillStyle = colour;
    g.beginPath();
    g.arc(x, y, 22, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#111';
    g.font = 'bold 26px sans-serif';
    const a = g.textAlign;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(letter, x, y + 1);
    g.textAlign = a;
    g.textBaseline = 'alphabetic';
  };
  button(top, right ? 'B' : 'Y', '#ffb703');
  button(low, right ? 'A' : 'X', '#8ecae6');

  // under the controller
  g.textAlign = 'center';
  g.fillStyle = '#ddd';
  g.font = '24px sans-serif';
  g.fillText(right ? 'Right hand' : 'Left hand', cx, cy + 182);
}

function drawHelp() {
  const g = helpCanvas.getContext('2d');
  const W = helpCanvas.width, H = helpCanvas.height;
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(15,17,22,0.9)';
  roundRect(g, 0, 0, W, H, 40);
  g.fill();

  // current brush + messages
  const col = '#' + COLORS[colorIdx].toString(16).padStart(6, '0');
  g.fillStyle = col;
  g.beginPath();
  g.arc(70, 62, 14 + sizeIdx * 8, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#fff';
  g.lineWidth = 3;
  g.stroke();
  const flashing = flashText && performance.now() < flashUntil;
  g.textAlign = 'left';
  g.fillStyle = flashing ? '#5f5' : '#fff';
  g.font = 'bold 44px sans-serif';
  let title = `${COLOR_NAMES[colorIdx]} · ${SIZE_NAMES[sizeIdx]}`;
  if (turn) {
    title = `Draw: ${turn.prompt}`;
    if (!flashing) g.fillStyle = '#ffb703';
  }
  if (flashing) title = flashText;
  let size = 44;
  do {
    g.font = `bold ${size}px sans-serif`;
  } while (g.measureText(title).width > 870 && --size > 22);
  g.fillText(title, 125, 78);

  // divider
  g.strokeStyle = 'rgba(255,255,255,0.15)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(W / 2, 130);
  g.lineTo(W / 2, 500);
  g.stroke();

  drawController(g, 0, 'left');
  drawController(g, W / 2, 'right');

  // both hands
  g.textAlign = 'center';
  g.fillStyle = '#ffb703';
  g.font = 'bold 30px sans-serif';
  g.fillText('Trigger: paint (harder = thicker)   ·   Hold grip: rubber', W / 2, 560);
  g.fillStyle = '#999';
  g.font = '24px sans-serif';
  if (turn) {
    g.fillStyle = '#5f5';
    g.font = 'bold 26px sans-serif';
    g.fillText('Finished? Hold A + X together for 2 seconds', W / 2, 605);
  } else if (opts.host) {
    g.fillStyle = '#ffb703';
    g.font = 'bold 28px sans-serif';
    g.fillText(hostCode ? `Room code ${hostCode}  ·  friends join at is.gd/doodledim` : 'Opening room…', W / 2, 605);
  } else {
    g.fillText('Press the left stick in to hide / show this board', W / 2, 605);
  }
  g.textAlign = 'left';
  helpTex.needsUpdate = true;
}

function flash(text) {
  flashText = text;
  flashUntil = performance.now() + 1200;
  drawHelp();
  setTimeout(drawHelp, 1250);
}

// The board stays where it is while you look around (so you can look at it).
// It only moves when you walk away, snap-turn, or turn your back on it for a while.
const _hp = new THREE.Vector3();
const _hd = new THREE.Vector3();
const _ht = new THREE.Vector3();
const helpAnchor = new THREE.Vector3();
let helpYaw = 0;
let awayTime = 0;
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function headYaw() {
  camera.getWorldDirection(_hd);
  return Math.atan2(_hd.x, _hd.z);
}

function recentreHelp() {
  camera.getWorldPosition(helpAnchor);
  helpYaw = headYaw();
}

function updateHelp(dt) {
  if (!renderer.xr.isPresenting) {
    helpPlaced = false;
    return;
  }
  camera.getWorldPosition(_hp);
  const yaw = headYaw();
  if (!helpPlaced) recentreHelp();

  // walked more than ~60 cm away: drift the anchor after you
  const dx = _hp.x - helpAnchor.x, dz = _hp.z - helpAnchor.z;
  if (dx * dx + dz * dz > 0.36) helpAnchor.lerp(_hp, 1 - Math.exp(-3 * dt));
  helpAnchor.y += (_hp.y - helpAnchor.y) * (1 - Math.exp(-1 * dt));

  // turned your back on it for 2.5 s: bring it round in front again
  if (Math.abs(wrapAngle(yaw - helpYaw)) > 1.75) awayTime += dt;
  else awayTime = 0;
  if (awayTime > 2.5) {
    helpYaw = yaw;
    awayTime = 0;
  }

  // in front, a little to the left, below eye level
  const fx = Math.sin(helpYaw), fz = Math.cos(helpYaw);
  const lx = fz, lz = -fx;
  _ht.set(helpAnchor.x + fx * 0.55 + lx * 0.3, helpAnchor.y - 0.42, helpAnchor.z + fz * 0.55 + lz * 0.3);
  if (!helpPlaced) {
    help.position.copy(_ht);
    helpPlaced = true;
  } else {
    help.position.lerp(_ht, 1 - Math.exp(-4 * dt));
  }
  help.lookAt(_hp);
}

function undo() {
  net.send({ t: 'undo' });
  flash('↶ Undone');
}

function startStroke(c) {
  if (!net.cid) return;
  const id = `${net.cid}-${++strokeCount}`;
  const color = COLORS[colorIdx];
  const width = SIZES[sizeIdx];
  const r = strokes.start(id, color, width);
  c.userData.stroke = { id, r, buf: [], color, width };
  net.send({ t: 'start', id, color, width });
}

function flush(c) {
  const s = c.userData.stroke;
  if (s && s.buf.length) {
    net.send({ t: 'pts', id: s.id, d: s.buf });
    s.buf = [];
  }
}

function endStroke(c) {
  flush(c);
  c.userData.stroke = null;
}

function updateTips() {
  for (const c of controllers) {
    if (c.userData.rubber) continue;
    c.userData.tip.material.color.set(COLORS[colorIdx]);
    c.userData.tip.scale.setScalar(Math.max(SIZES[sizeIdx] / 2, 0.004));
  }
  drawHelp();
}
updateTips();

// ---- per-frame ----
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _u = new THREE.Vector3();
let lastHeadSend = 0;

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

function move(ax, ay, dt) {
  const dead = 0.15;
  if (Math.abs(ax) < dead && Math.abs(ay) < dead) return;
  // walk the way you're looking (flattened, so looking down doesn't sink you)
  camera.getWorldDirection(_fwd);
  _fwd.y = 0;
  if (_fwd.lengthSq() < 1e-6) return;
  _fwd.normalize();
  _right.crossVectors(_fwd, _up);
  rig.position.addScaledVector(_fwd, -ay * MOVE_SPEED * dt);
  rig.position.addScaledVector(_right, ax * MOVE_SPEED * dt);
  christmas.clamp(rig.position);
}

const SNAP_TURN = Math.PI / 6; // 30 degrees per flick
const _head = new THREE.Vector3();

// turn on the spot: rotate the rig around where your head is
function snapTurn(dir) {
  camera.getWorldPosition(_head);
  const angle = -dir * SNAP_TURN;
  rig.position.sub(_head).applyAxisAngle(_up, angle).add(_head);
  rig.rotation.y += angle;
  helpYaw += angle;
}

function nextColour(step) {
  colorIdx = (colorIdx + step + COLORS.length) % COLORS.length;
  updateTips();
}

function readButtons(c, now, dt) {
  const gp = c.userData.src?.gamepad;
  if (!gp) return;
  const ud = c.userData;
  const isLeft = ud.src.handedness === 'left';
  const ax = gp.axes.length >= 4 ? gp.axes[2] : gp.axes[0] || 0;
  const ay = gp.axes.length >= 4 ? gp.axes[3] : gp.axes[1] || 0;
  if (isLeft) {
    move(ax, ay, dt);
  } else if (ud.stickReady) {
    if (Math.abs(ax) > 0.7) {
      snapTurn(Math.sign(ax));
      ud.stickReady = false;
    } else if (Math.abs(ay) > 0.7) {
      sizeIdx = THREE.MathUtils.clamp(sizeIdx + (ay < 0 ? 1 : -1), 0, SIZES.length - 1);
      ud.stickReady = false;
      updateTips();
    }
  } else if (Math.abs(ax) < 0.3 && Math.abs(ay) < 0.3) {
    ud.stickReady = true;
  }

  const std = gp.mapping === 'xr-standard';
  if (std && isLeft) {
    const click = !!gp.buttons[3]?.pressed; // left stick pressed in
    if (click && !ud.clickWas) {
      help.visible = !help.visible;
      if (help.visible) recentreHelp();
    }
    ud.clickWas = click;
  }
  const a = !!gp.buttons[std ? 4 : 3]?.pressed; // A or X: quick tap = undo
  if (a && !ud.aWas) ud.aSince = now;
  if (!a && ud.aWas && now - ud.aSince < 400 && !finishing) undo();
  ud.aWas = a;

  // B / Y: quick tap = colour (B next, Y previous), hold 1.5 s = clear your own strokes
  const b = !!gp.buttons[std ? 5 : 4]?.pressed;
  if (b) {
    if (!ud.bHeldSince) ud.bHeldSince = now;
    const held = now - ud.bHeldSince;
    if (!ud.cleared && held > 1500) {
      net.send({ t: 'clearMine' }); // only YOUR strokes – clearing everything is done from the TV
      flash('Cleared your strokes');
      ud.cleared = true;
    } else if (!ud.cleared && held > 500 && !ud.warned) {
      flash('Hold to clear yours…');
      ud.warned = true;
    }
  } else {
    if (ud.bHeldSince && !ud.cleared && now - ud.bHeldSince < 500) nextColour(isLeft ? -1 : 1);
    ud.bHeldSince = 0;
    ud.cleared = false;
    ud.warned = false;
  }
}

// ---- pen: trigger squeeze = pressure, smoothing takes out hand shake ----
const PEN_ON = 0.12; // trigger amount that starts a stroke
const PEN_OFF = 0.05; // ...and that ends it
const _raw = new THREE.Vector3();

// ---- eraser: hold the grip, touch a stroke (it lights up), pull the trigger ----
const ERASE_REACH = 0.035; // how close the rubber has to be (metres)
const RUBBER = 0xff8fab;
let hovered = new Map(); // controller -> stroke id it's touching
function eraserInput(c, gp) {
  const ud = c.userData;
  const v = gp.buttons[0]?.value ?? 0;
  ud.tip.getWorldPosition(_raw);
  const id = strokes.hit(_raw, ERASE_REACH);
  const old = hovered.get(c);
  if (old !== id) {
    if (old) strokes.map.get(old)?.highlight?.(false);
    if (id) strokes.map.get(id)?.highlight?.(true);
    if (id) hovered.set(c, id);
    else hovered.delete(c);
  }
  // erase on trigger pull (or keep the trigger held and sweep through strokes)
  if (id && v > 0.5) {
    net.send({ t: 'erase', id });
    hovered.delete(c);
    sound.burst(ud.hand, { dur: 0.09, freq: 1400, q: 0.6, gain: 0.35 });
  }
}
function setRubber(c, on) {
  const ud = c.userData;
  if (ud.rubber === on) return;
  ud.rubber = on;
  ud.tip.material.color.set(on ? RUBBER : COLORS[colorIdx]);
  ud.tip.scale.setScalar(on ? ERASE_REACH * 0.7 : Math.max(SIZES[sizeIdx] / 2, 0.004));
  if (!on) {
    const id = hovered.get(c);
    if (id) strokes.map.get(id)?.highlight?.(false);
    hovered.delete(c);
  }
}

function penInput(c, dt) {
  const ud = c.userData;
  const gp = ud.src?.gamepad;
  if (!gp) return;
  const v = gp.buttons[0]?.value ?? (gp.buttons[0]?.pressed ? 1 : 0);
  const grip = !!gp.buttons[1]?.pressed;
  // holding the grip turns the brush into a rubber (finish any stroke first)
  if (grip && !ud.stroke) {
    setRubber(c, true);
    return eraserInput(c, gp);
  }
  if (!grip) setRubber(c, false);
  if (ud.rubber) return;
  if (!ud.stroke && v > PEN_ON) {
    ud.tip.getWorldPosition(_raw);
    ud.sm = (ud.sm || new THREE.Vector3()).copy(_raw);
    ud.pr = 0.15; // start thin: natural taper in
    startStroke(c);
    if (ud.stroke) sound.down(ud.hand, sizeIdx);
  } else if (ud.stroke && v < PEN_OFF) {
    sound.up(ud.hand, sizeIdx);
    endStroke(c);
  }
  // light squeeze = thin line, full squeeze = full brush size
  ud.target = 0.15 + 0.85 * THREE.MathUtils.clamp((v - PEN_OFF) / (0.95 - PEN_OFF), 0, 1);
}

function paint(c, dt) {
  const ud = c.userData;
  const s = ud.stroke;
  if (!s) return;
  ud.tip.getWorldPosition(_raw);
  // smoothing: the ink follows the brush tip slightly lazily (catches up faster when you move fast)
  const gap = _raw.distanceTo(ud.sm);
  const k = 1 - Math.exp(-dt * (16 + gap * 900));
  ud.sm.lerp(_raw, k);
  ud.pr += (ud.target - ud.pr) * (1 - Math.exp(-dt * 12));
  _p.copy(ud.sm);
  c.getWorldQuaternion(_q);
  _u.set(0, 1, 0).applyQuaternion(_q).multiplyScalar(ud.pr); // length = pressure
  if (s.r.n > 0 && _p.distanceTo(s.r.last) < MIN_STEP) return;
  if (s.r.full) {
    endStroke(c); // stroke hit its length limit: carry straight on (no pen sounds)
    startStroke(c);
    return paint(c, dt);
  }
  s.r.add(_p.x, _p.y, _p.z, _u.x, _u.y, _u.z);
  s.buf.push(
    +_p.x.toFixed(4), +_p.y.toFixed(4), +_p.z.toFixed(4),
    +_u.x.toFixed(3), +_u.y.toFixed(3), +_u.z.toFixed(3)
  );
}

// scratch sound follows how fast the brush tip moves
const _tipNow = new THREE.Vector3();
const _lf = new THREE.Vector3();
const _lu = new THREE.Vector3();
const _lp = new THREE.Vector3();
const _lq = new THREE.Quaternion();
function penSound(c, dt) {
  const ud = c.userData;
  if (ud.hand === undefined) return;
  ud.tip.getWorldPosition(_tipNow);
  if (ud.stroke && ud.lastTip && dt > 0) {
    const speed = _tipNow.distanceTo(ud.lastTip) / dt;
    sound.place(ud.hand, _tipNow);
    sound.scratch(ud.hand, speed, sizeIdx);
  } else if (!ud.stroke) {
    sound.stopScratch(ud.hand);
  }
  ud.lastTip = (ud.lastTip || new THREE.Vector3()).copy(_tipNow);
}
function placeListener() {
  camera.getWorldPosition(_lp);
  camera.getWorldQuaternion(_lq);
  _lf.set(0, 0, -1).applyQuaternion(_lq);
  _lu.set(0, 1, 0).applyQuaternion(_lq);
  sound.listener(_lp, _lf, _lu);
}

// turn mode: hold A and X together to finish
let finishing = false;
let bothSince = 0;
let warnedFinish = false;
function checkFinish(now) {
  if (!turn) return;
  const both = controllers.length === 2 && controllers.every((c) => c.userData.aWas);
  if (!both) {
    bothSince = 0;
    warnedFinish = false;
    if (!controllers.some((c) => c.userData.aWas)) finishing = false;
    return;
  }
  finishing = true;
  if (!bothSince) bothSince = now;
  if (!warnedFinish && now - bothSince > 300) {
    flash('Keep holding to finish…');
    warnedFinish = true;
  }
  if (now - bothSince > 1500) {
    bothSince = 0;
    flash('Finished!');
    renderer.xr.getSession()?.end();
  }
}

let lastFrame = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min((now - lastFrame) / 1000, 0.1);
  lastFrame = now;
  christmas.update(now, dt);
  hints.update(now, dt);
  updateHelp(dt);
  for (const c of controllers) {
    readButtons(c, now, dt);
    penInput(c, dt);
    paint(c, dt);
    penSound(c, dt);
    flush(c);
  }
  checkFinish(now);
  placeListener();
  for (const h of others.values()) {
    if (!h.userData.p) continue;
    h.position.lerp(h.userData.p, 0.25);
    h.quaternion.slerp(h.userData.q, 0.25);
  }
  if (renderer.xr.isPresenting && now - lastHeadSend > 100) {
    lastHeadSend = now;
    camera.getWorldPosition(_p);
    camera.getWorldQuaternion(_q);
    net.send({
      t: 'head',
      p: [_p.x, _p.y, _p.z].map((v) => +v.toFixed(3)),
      q: [_q.x, _q.y, _q.z, _q.w].map((v) => +v.toFixed(3)),
    });
  }
  renderer.render(scene, camera);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

return { net, refresh: drawHelp, room: hostRoom };
}
