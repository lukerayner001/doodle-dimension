import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { StrokeSet } from './ribbon.js';
import { buildChristmasRoom, clampToRoom } from './room.js';
import { addControllerHints } from './hints.js';
import { ArtistLink } from './net.js';

export function startArtist(code) {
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

const christmas = buildChristmasRoom(scene);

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
const net = new ArtistLink(
  code,
  (m) => strokes.handle(m),
  (text, ok) => {
    statusEl.textContent = text;
    statusEl.className = ok ? 'ok' : 'bad';
    floorRing.material.color.set(ok ? 0x55ff55 : 0xff4444);
  }
);

window.__artist = net; // handy for testing

// ---- controllers ----
const tipGeo = new THREE.SphereGeometry(1, 16, 12);
const stickGeo = new THREE.CylinderGeometry(0.004, 0.006, TIP_OFFSET, 8).rotateX(Math.PI / 2).translate(0, 0, -TIP_OFFSET / 2);
const controllers = [];
const MOVE_SPEED = 1.5; // metres per second

for (let i = 0; i < 2; i++) {
  const c = renderer.xr.getController(i);
  const tip = new THREE.Mesh(tipGeo, new THREE.MeshBasicMaterial({ color: COLORS[colorIdx] }));
  tip.position.set(0, 0, -TIP_OFFSET);
  c.add(tip);
  c.add(new THREE.Mesh(stickGeo, new THREE.MeshLambertMaterial({ color: 0x888888 })));
  c.userData = { tip, src: null, stroke: null, stickReady: true, aWas: false, bHeldSince: 0, cleared: false };
  c.addEventListener('connected', (e) => {
    c.userData.src = e.data;
    placeHelp();
  });
  c.addEventListener('squeezestart', () => undo());
  c.addEventListener('disconnected', () => {
    endStroke(c);
    c.userData.src = null;
  });
  c.addEventListener('selectstart', () => startStroke(c));
  c.addEventListener('selectend', () => endStroke(c));
  rig.add(c);
  controllers.push(c);
}

// ---- in-VR help card (on the left controller) ----
const COLOR_NAMES = ['Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Blue', 'Purple', 'Pink', 'White', 'Black'];
const SIZE_NAMES = ['Fine', 'Medium', 'Thick', 'Chunky'];
const helpCanvas = document.createElement('canvas');
helpCanvas.width = 512;
helpCanvas.height = 384;
window.__helpCanvas = helpCanvas; // for testing
const helpTex = new THREE.CanvasTexture(helpCanvas);
const help = new THREE.Mesh(
  new THREE.PlaneGeometry(0.15, 0.1125),
  new THREE.MeshBasicMaterial({ map: helpTex, transparent: true, side: THREE.DoubleSide })
);
// sits just above the controller, tilted towards your face
help.position.set(0, 0.07, 0.03);
help.rotation.x = -0.9;
let flashText = '';
let flashUntil = 0;

function drawHelp() {
  const g = helpCanvas.getContext('2d');
  const W = helpCanvas.width, H = helpCanvas.height;
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(15,17,22,0.88)';
  g.beginPath();
  g.roundRect ? g.roundRect(0, 0, W, H, 36) : g.rect(0, 0, W, H);
  g.fill();
  // current brush
  const col = '#' + COLORS[colorIdx].toString(16).padStart(6, '0');
  g.fillStyle = col;
  g.beginPath();
  g.arc(70, 70, 16 + sizeIdx * 10, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#fff';
  g.lineWidth = 3;
  g.stroke();
  g.fillStyle = '#fff';
  g.font = 'bold 40px sans-serif';
  const flashing = flashText && performance.now() < flashUntil;
  if (flashing) g.fillStyle = '#5f5';
  g.fillText(flashing ? flashText : `${COLOR_NAMES[colorIdx]} · ${SIZE_NAMES[sizeIdx]}`, 135, 84);
  // controls
  const rows = [
    ['Trigger', 'paint'],
    ['Left stick', 'walk'],
    ['Right stick ◀▶', 'turn'],
    ['Right stick ▲▼', 'size'],
    ['Tap B / Y', 'colour'],
    ['Grip or A / X', 'undo'],
    ['Hold B / Y', 'clear all'],
  ];
  g.font = 'bold 28px sans-serif';
  rows.forEach(([k, v], i) => {
    const y = 138 + i * 36;
    g.fillStyle = '#ffb703';
    g.fillText(k, 40, y);
    g.fillStyle = '#ddd';
    g.fillText(v, 330, y);
  });
  helpTex.needsUpdate = true;
}

function flash(text) {
  flashText = text;
  flashUntil = performance.now() + 1200;
  drawHelp();
  setTimeout(drawHelp, 1250);
}

function placeHelp() {
  const left = controllers.find((c) => c.userData.src?.handedness === 'left') || controllers[0];
  if (left && help.parent !== left) left.add(help);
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
  clampToRoom(rig.position);
}

const SNAP_TURN = Math.PI / 6; // 30 degrees per flick
const _head = new THREE.Vector3();

// turn on the spot: rotate the rig around where your head is
function snapTurn(dir) {
  camera.getWorldPosition(_head);
  const angle = -dir * SNAP_TURN;
  rig.position.sub(_head).applyAxisAngle(_up, angle).add(_head);
  rig.rotation.y += angle;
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
  const a = !!gp.buttons[std ? 4 : 3]?.pressed; // A or X
  if (a && !ud.aWas) undo();
  ud.aWas = a;

  // B / Y: quick tap = colour (B next, Y previous), hold 1.5 s = clear everything
  const b = !!gp.buttons[std ? 5 : 4]?.pressed;
  if (b) {
    if (!ud.bHeldSince) ud.bHeldSince = now;
    const held = now - ud.bHeldSince;
    if (!ud.cleared && held > 1500) {
      net.send({ t: 'clear' });
      flash('Cleared!');
      ud.cleared = true;
    } else if (!ud.cleared && held > 500 && !ud.warned) {
      flash('Hold to clear…');
      ud.warned = true;
    }
  } else {
    if (ud.bHeldSince && !ud.cleared && now - ud.bHeldSince < 500) nextColour(isLeft ? -1 : 1);
    ud.bHeldSince = 0;
    ud.cleared = false;
    ud.warned = false;
  }
}

function paint(c) {
  const s = c.userData.stroke;
  if (!s) return;
  c.userData.tip.getWorldPosition(_p);
  c.getWorldQuaternion(_q);
  _u.set(0, 1, 0).applyQuaternion(_q);
  if (s.r.n > 0 && _p.distanceTo(s.r.last) < MIN_STEP) return;
  if (s.r.full) {
    // stroke hit its length limit: carry on as a new stroke
    endStroke(c);
    startStroke(c);
    return paint(c);
  }
  s.r.add(_p.x, _p.y, _p.z, _u.x, _u.y, _u.z);
  s.buf.push(
    +_p.x.toFixed(4), +_p.y.toFixed(4), +_p.z.toFixed(4),
    +_u.x.toFixed(3), +_u.y.toFixed(3), +_u.z.toFixed(3)
  );
}

let lastFrame = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min((now - lastFrame) / 1000, 0.1);
  lastFrame = now;
  christmas.update(now, dt);
  hints.update(now, dt);
  for (const c of controllers) {
    readButtons(c, now, dt);
    paint(c);
    flush(c);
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

}
