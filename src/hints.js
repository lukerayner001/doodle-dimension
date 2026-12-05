// Real controller models in your hands, with labels pointing at each button.
// Labels show when you look at your hands (and for the first few seconds in VR).
import * as THREE from 'three';
import { XRControllerModelFactory } from 'three/examples/jsm/webxr/XRControllerModelFactory.js';

// what each button does, per hand (component ids from the WebXR input profiles)
const LABELS = {
  right: {
    'xr-standard-trigger': 'Paint',
    'xr-standard-squeeze': 'Undo',
    'xr-standard-thumbstick': '◀▶ Turn   ▲▼ Size',
    'a-button': 'A: Undo',
    'b-button': 'B: Colour ▸  (hold: clear)',
  },
  left: {
    'xr-standard-trigger': 'Paint',
    'xr-standard-squeeze': 'Undo',
    'xr-standard-thumbstick': 'Walk',
    'x-button': 'X: Undo',
    'y-button': 'Y: ◂ Colour  (hold: clear)',
  },
};

// where each label floats, relative to its button (grip space, metres).
// "out" means away from the other hand.
const OFFSETS = {
  'xr-standard-thumbstick': [-0.07, 0.07, 0.0],
  'a-button': [0.08, 0.035, 0.03],
  'x-button': [0.08, 0.035, 0.03],
  'b-button': [0.08, 0.085, -0.005],
  'y-button': [0.08, 0.085, -0.005],
  'xr-standard-trigger': [0.0, -0.02, -0.11],
  'xr-standard-squeeze': [-0.09, -0.06, 0.03],
};

function makeLabel(text) {
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  const font = 'bold 44px sans-serif';
  g.font = font;
  const w = Math.ceil(g.measureText(text).width) + 40;
  c.width = w;
  c.height = 72;
  g.font = font;
  g.fillStyle = 'rgba(15,17,22,0.88)';
  g.beginPath();
  g.roundRect ? g.roundRect(0, 0, w, 72, 20) : g.rect(0, 0, w, 72);
  g.fill();
  g.strokeStyle = '#ffb703';
  g.lineWidth = 4;
  g.stroke();
  g.fillStyle = '#fff';
  g.textBaseline = 'middle';
  g.fillText(text, 20, 38);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const s = new THREE.Sprite(mat);
  const h = 0.016; // label height in metres
  s.scale.set((h * w) / 72, h, 1);
  s.renderOrder = 1000;
  return s;
}

export function addControllerHints(renderer, rig, camera) {
  const factory = new XRControllerModelFactory();
  const hands = [];

  for (let i = 0; i < 2; i++) {
    const grip = renderer.xr.getControllerGrip(i);
    const model = factory.createControllerModel(grip);
    grip.add(model);
    rig.add(grip);
    const hand = { grip, model, handedness: null, labels: null, opacity: 0 };
    grip.addEventListener('connected', (e) => {
      hand.handedness = e.data.handedness;
      hand.labels = null; // rebuild for this hand once the model has loaded
    });
    hands.push(hand);
  }

  // build labels once the controller model (and its button nodes) has loaded
  function tryBuild(hand) {
    const mc = hand.model.motionController;
    if (!mc || !hand.handedness || hand.model.children.length === 0) return;
    const wanted = LABELS[hand.handedness];
    if (!wanted) return;
    const group = new THREE.Group();
    const out = hand.handedness === 'left' ? -1 : 1;
    hand.grip.updateMatrixWorld(true);
    const tmp = new THREE.Vector3();
    for (const [id, text] of Object.entries(wanted)) {
      const comp = mc.components[id];
      if (!comp) continue;
      const node = comp.rootNodeName ? hand.model.getObjectByName(comp.rootNodeName) : null;
      const anchor = new THREE.Vector3();
      if (node) anchor.copy(hand.grip.worldToLocal(node.getWorldPosition(tmp)));
      const [ox, oy, oz] = OFFSETS[id] || [0.06, 0.05, 0];
      const pos = anchor.clone().add(new THREE.Vector3(ox * out, oy, oz));
      const label = makeLabel(text);
      label.position.copy(pos);
      // leader line from button to label
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([anchor, pos]),
        new THREE.LineBasicMaterial({ color: 0xffb703, transparent: true, depthTest: false })
      );
      line.renderOrder = 999;
      // a little dot on the button itself
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.004, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0xffb703, transparent: true, depthTest: false })
      );
      dot.position.copy(anchor);
      dot.renderOrder = 999;
      group.add(line, dot, label);
    }
    hand.grip.add(group);
    hand.labels = group;
    setOpacity(hand, 0);
  }

  function setOpacity(hand, a) {
    hand.opacity = a;
    if (!hand.labels) return;
    hand.labels.visible = a > 0.02;
    hand.labels.traverse((o) => {
      if (o.material) o.material.opacity = a;
    });
  }

  const _head = new THREE.Vector3();
  const _fwd = new THREE.Vector3();
  const _to = new THREE.Vector3();
  let vrStart = 0;

  // call every frame
  function update(now, dt) {
    if (!renderer.xr.isPresenting) {
      vrStart = 0;
      return;
    }
    if (!vrStart) vrStart = now;
    const intro = now - vrStart < 20000; // always show for the first 20 s
    camera.getWorldPosition(_head);
    camera.getWorldDirection(_fwd);
    for (const hand of hands) {
      if (hand.handedness && !hand.labels) tryBuild(hand);
      if (!hand.labels) continue;
      hand.grip.getWorldPosition(_to).sub(_head);
      const dist = _to.length();
      const lookingAt = dist < 0.65 && _to.normalize().dot(_fwd) > 0.82; // within ~35 degrees
      const target = intro || lookingAt ? 1 : 0;
      const a = THREE.MathUtils.damp(hand.opacity, target, 8, dt);
      setOpacity(hand, a);
    }
  }

  return { update };
}
