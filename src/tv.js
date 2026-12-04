// TV / PC screen: hosts the room, shows the join code and the drawing spinning in 3D.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { StrokeSet } from './ribbon.js';
import { HostRoom } from './net.js';

export function startTV() {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1a1d24);
  scene.fog = new THREE.Fog(0x1a1d24, 6, 14);
  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.01, 100);
  camera.position.set(0.6, 1.8, 1.8);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x445066, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(1, 3, 2);
  scene.add(sun);
  scene.add(new THREE.GridHelper(10, 20, 0x556070, 0x2c323d));

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1.3, -0.5);
  controls.enableDamping = true;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 1.2;
  controls.update();

  const strokes = new StrokeSet(scene);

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
  const room = new HostRoom({
    onLocal: (m) => {
      if (strokes.handle(m)) return;
      if (m.t === 'head') setHead(m.cid, m.p, m.q);
      if (m.t === 'bye') removeHead(m.cid);
    },
    onStatus: (text, ok) => {
      $('tvStatus').textContent = text;
      $('tvStatus').className = ok ? 'ok' : 'bad';
    },
    onPlayers: (n) => {
      $('players').textContent = n === 0 ? 'No artists yet' : n === 1 ? '1 artist joined' : `${n} artists joined`;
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
  window.__room = room; // handy for testing

  // ---- buttons ----
  $('spinBtn').onclick = () => {
    controls.autoRotate = !controls.autoRotate;
    $('spinBtn').textContent = `Spin: ${controls.autoRotate ? 'on' : 'off'}`;
  };
  $('clearBtn').onclick = () => {
    if (confirm('Clear the whole drawing?')) room.clear();
  };
  $('fullBtn').onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.();
  };
  document.addEventListener('fullscreenchange', () => document.body.classList.toggle('tv', !!document.fullscreenElement));

  const goal = { target: null, pos: null };
  $('frameBtn').onclick = () => {
    const box = strokes.box();
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3()).length();
    const dir = camera.position.clone().sub(controls.target).normalize();
    goal.target = center;
    goal.pos = center.clone().add(dir.multiplyScalar(Math.max(size * 1.3, 0.8)));
  };

  renderer.setAnimationLoop(() => {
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
    renderer.render(scene, camera);
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
}
