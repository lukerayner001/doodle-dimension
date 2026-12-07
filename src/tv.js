// TV / PC screen: hosts the room, shows the join code and the drawing spinning in 3D.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { StrokeSet } from './ribbon.js';
import { buildEnvironment, ENVIRONMENTS } from './room.js';
import { getSettings, setSettings } from './store.js';
import { HostRoom, ArtistLink } from './net.js';
import { Game } from './game.js';

// opts.watch = room code: just watch someone's free-draw room (no game)
export function startTV(opts = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  document.body.appendChild(renderer.domElement);

  window.__tvRenderer = renderer; // for testing
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.01, 100);
  camera.position.set(0.6, 1.8, 1.8);

  let christmas = buildEnvironment(scene, getSettings().env);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1.3, -0.5);
  controls.enableDamping = true;
  controls.maxDistance = 7;
  controls.maxPolarAngle = Math.PI * 0.55;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 1.2;
  controls.update();

  const strokes = new StrokeSet(scene);
  window.__strokes = strokes; // for testing

  // ---- artist heads ----
  const heads = new Map();
  const headColors = [0xffb703, 0x8ecae6, 0xf28482, 0x90be6d, 0xcdb4db];
  function makeHead(cid) {
    const g = new THREE.Group();
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.22, 0.24),
      new THREE.MeshLambertMaterial({ color: headColors[cid % headColors.length] })
    );
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.09, 0.02), new THREE.MeshBasicMaterial({ color: 0x111111 }));
    visor.position.set(0, 0.01, -0.125);
    g.add(box, visor);
    scene.add(g);
    return g;
  }
  function setHead(cid, p, q) {
    let h = heads.get(cid);
    if (!h) heads.set(cid, (h = makeHead(cid)));
    h.userData.p = new THREE.Vector3().fromArray(p);
    h.userData.q = new THREE.Quaternion().fromArray(q);
    if (!h.userData.seen) {
      h.position.copy(h.userData.p);
      h.quaternion.copy(h.userData.q);
      h.userData.seen = true;
    }
  }
  function removeHead(cid) {
    const h = heads.get(cid);
    if (h) {
      h.removeFromParent();
      heads.delete(cid);
    }
  }

  // ---- room ----
  const $ = (id) => document.getElementById(id);
  let game = null;
  const onLocal = (m) => {
    if (m.t === 'hello') {
      for (const cid of [...heads.keys()]) removeHead(cid);
      for (const h of m.heads || []) setHead(h.cid, h.p, h.q);
    }
    if (strokes.handle(m)) return;
    if (m.t === 'head') setHead(m.cid, m.p, m.q);
    if (m.t === 'bye') removeHead(m.cid);
  };
  let room;
  if (opts.watch) {
    // watching only: join the room like a quiet guest
    document.body.classList.add('watching');
    $('roomCode').textContent = opts.watch;
    $('codeBox').querySelector('.label').textContent = 'Watching room';
    $('joinLink').textContent = 'Join to draw: is.gd/doodledim';
    $('players').textContent = '';
    const link = new ArtistLink(opts.watch, (m) => {
      if (m.t === 'hello') link.send({ t: 'tv' }); // tell the host this is a TV (allowed to clear everything)
      onLocal(m);
    }, (text, ok) => {
      $('tvStatus').textContent = text;
      $('tvStatus').className = ok ? 'ok' : 'bad';
    });
    room = { clear: () => link.send({ t: 'clear' }), sendTo() {}, locked: false, link };
  } else {
  room = new HostRoom({
    onGame: (conn, m) => game?.onMessage(conn, m),
    onLeave: (conn) => game?.onLeave(conn),
    onLocal,
    onStatus: (text, ok) => {
      $('tvStatus').textContent = text;
      $('tvStatus').className = ok ? 'ok' : 'bad';
    },
    onPlayers: (n) => {
      $('players').textContent = n === 0 ? 'Nobody connected yet' : n === 1 ? '1 connected' : `${n} connected`;
    },
    onCode: (code) => {
      $('roomCode').textContent = code;
      const link = `${location.origin}${location.pathname}?code=${code}`;
      $('joinLink').textContent = link.replace(/^https?:\/\//, '');
      $('copyBtn').onclick = () => {
        navigator.clipboard?.writeText(link).then(() => {
          $('copyBtn').textContent = 'Copied!';
          setTimeout(() => ($('copyBtn').textContent = 'Copy invite'), 1500);
        });
      };
      // keep the same code if the page is refreshed
      history.replaceState(null, '', `?host&room=${code}`);
    },
  });
  }
  window.__room = room; // handy for testing

  // ---- buttons ----
  $('spinBtn').onclick = () => {
    controls.autoRotate = !controls.autoRotate;
    $('spinBtn').textContent = `Spin: ${controls.autoRotate ? 'on' : 'off'}`;
  };
  if ($('clearBtn')) $('clearBtn').onclick = () => {
    if (confirm('Clear the WHOLE drawing for everyone? This can’t be undone.')) room.clear();
  };
  const envBtn = $('envBtn');
  const showEnv = () => (envBtn.textContent = `Room: ${ENVIRONMENTS[christmas.name]}`);
  showEnv();
  envBtn.onclick = () => {
    const next = christmas.name === 'white' ? 'christmas' : 'white';
    christmas.dispose();
    christmas = buildEnvironment(scene, next);
    setSettings({ env: next });
    if (!christmas.backdrop) backdrop.visible = false;
    showEnv();
  };
  $('fullBtn').onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.();
  };
  document.addEventListener('fullscreenchange', () => document.body.classList.toggle('tv', !!document.fullscreenElement));

  const goal = { target: null, pos: null };
  function frameDrawing(fromFront) {
    const box = strokes.box();
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3()).length();
    const dir = fromFront
      ? new THREE.Vector3(0.35, 0.2, 1).normalize()
      : camera.position.clone().sub(controls.target).normalize();
    goal.target = center;
    goal.pos = center.clone().add(dir.multiplyScalar(Math.max(size * 1.4, 0.9)));
  }
  $('frameBtn').onclick = () => frameDrawing(false);

  // dark backdrop behind the drawing during the game, so it stands out from the room
  const backdrop = new THREE.Mesh(
    new THREE.CircleGeometry(1, 48),
    new THREE.MeshBasicMaterial({ color: 0x07080b, transparent: true, opacity: 0.72, depthWrite: false })
  );
  backdrop.visible = false;
  scene.add(backdrop);
  const backdropInfo = { center: new THREE.Vector3(), size: 1 };
  const _toCam = new THREE.Vector3();
  function updateBackdrop() {
    if (!backdrop.visible) return;
    _toCam.copy(camera.position).sub(backdropInfo.center).normalize();
    backdrop.position.copy(backdropInfo.center).addScaledVector(_toCam, -(backdropInfo.size * 0.6 + 0.05));
    backdrop.lookAt(camera.position);
    backdrop.scale.setScalar(backdropInfo.size * 0.85 + 0.15);
  }

  // ---- the guessing game ----
  // during rounds the game panel sits on the right, so shift the 3D view left
  let sidebar = false;
  function applyViewOffset() {
    const w = window.innerWidth, h = window.innerHeight;
    if (sidebar) camera.setViewOffset(w, h, w * 0.21, 0, w, h);
    else camera.clearViewOffset();
  }
  if (!opts.watch) game = new Game({
    panel: $('gamePanel'),
    send: (conn, m) => room.sendTo(conn, m),
    lockDrawing: (on) => {
      room.locked = on;
      if (on) room.clear();
    },
    showDrawing: (d) => {
      strokes.clear();
      for (const h of heads.values()) h.visible = !d;
      backdrop.visible = false;
      if (!d) return;
      d.strokes.forEach((s, i) => strokes.start(`game-${d.id}-${i}`, s.color, s.width).addMany(s.d));
      const box = strokes.box();
      backdrop.visible = !box.isEmpty() && christmas.backdrop;
      if (!box.isEmpty()) {
        box.getCenter(backdropInfo.center);
        backdropInfo.size = box.getSize(new THREE.Vector3()).length();
      }
      frameDrawing(true);
      controls.autoRotate = true;
    },
    onPhase: (phase) => {
      sidebar = ['write', 'vote', 'reveal', 'scores'].includes(phase);
      document.body.classList.toggle('in-game', phase !== 'lobby');
      applyViewOffset();
    },
  });
  window.__game = game; // handy for testing

  let lastFrame = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    christmas.update(now, Math.min((now - lastFrame) / 1000, 0.1));
    lastFrame = now;
    for (const h of heads.values()) {
      if (!h.userData.p) continue;
      h.position.lerp(h.userData.p, 0.25);
      h.quaternion.slerp(h.userData.q, 0.25);
    }
    if (goal.target) {
      controls.target.lerp(goal.target, 0.08);
      camera.position.lerp(goal.pos, 0.08);
      if (controls.target.distanceTo(goal.target) < 0.005) goal.target = null;
    }
    controls.update();
    updateBackdrop();
    renderer.render(scene, camera);
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    applyViewOffset();
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
}
