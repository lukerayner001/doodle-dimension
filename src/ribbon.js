// A flat paint ribbon (like Tilt Brush) that grows as points are added.
import * as THREE from 'three';

export const MAX_POINTS = 3000;
let sharedIndex = null;

function getIndex() {
  if (sharedIndex) return sharedIndex;
  const idx = new Uint32Array((MAX_POINTS - 1) * 6);
  for (let i = 0; i < MAX_POINTS - 1; i++) {
    const a = 2 * i;
    idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6);
  }
  sharedIndex = new THREE.BufferAttribute(idx, 1);
  return sharedIndex;
}

const _d = new THREE.Vector3();
const _u = new THREE.Vector3();
const _n = new THREE.Vector3();

export class Ribbon {
  constructor(color, width) {
    this.width = width;
    this.n = 0;
    this.pos = new Float32Array(MAX_POINTS * 6);
    this.nor = new Float32Array(MAX_POINTS * 6);
    this.last = new THREE.Vector3();
    const g = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.norAttr = new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.posAttr);
    g.setAttribute('normal', this.norAttr);
    g.setIndex(getIndex());
    g.setDrawRange(0, 0);
    this.geo = g;
    this.mesh = new THREE.Mesh(
      g,
      new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide })
    );
    this.mesh.frustumCulled = false;
  }

  get full() {
    return this.n >= MAX_POINTS;
  }

  // p = brush tip, u = brush "up" direction (sets which way the ribbon faces)
  add(px, py, pz, ux, uy, uz) {
    if (this.full) return false;
    const h = this.width / 2;
    _u.set(ux, uy, uz).normalize();
    if (this.n > 0) _d.set(px - this.last.x, py - this.last.y, pz - this.last.z);
    else _d.set(0, 0, -1);
    _n.crossVectors(_d, _u);
    if (_n.lengthSq() < 1e-12) _n.set(0, 0, 1);
    _n.normalize();

    const i = this.n * 6;
    this.pos[i] = px + _u.x * h;
    this.pos[i + 1] = py + _u.y * h;
    this.pos[i + 2] = pz + _u.z * h;
    this.pos[i + 3] = px - _u.x * h;
    this.pos[i + 4] = py - _u.y * h;
    this.pos[i + 5] = pz - _u.z * h;
    for (let k = 0; k < 2; k++) this.nor.set([_n.x, _n.y, _n.z], i + k * 3);
    if (this.n === 1) this.nor.set([_n.x, _n.y, _n.z, _n.x, _n.y, _n.z], 0);

    this.last.set(px, py, pz);
    this.n++;
    if (this.n > 1) this.geo.setDrawRange(0, (this.n - 1) * 6);
    this.posAttr.needsUpdate = true;
    this.norAttr.needsUpdate = true;
    return true;
  }

  // flat array [px,py,pz,ux,uy,uz, ...]
  addMany(d) {
    for (let i = 0; i + 5 < d.length; i += 6) this.add(d[i], d[i + 1], d[i + 2], d[i + 3], d[i + 4], d[i + 5]);
  }

  expandBox(box) {
    const v = new THREE.Vector3();
    for (let i = 0; i < this.n * 2; i++) box.expandByPoint(v.fromArray(this.pos, i * 3));
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mesh.material.dispose();
  }
}

// Keeps all strokes in a scene in sync with server messages.
export class StrokeSet {
  constructor(scene) {
    this.scene = scene;
    this.map = new Map();
  }
  start(id, color, width) {
    this.remove(id);
    const r = new Ribbon(color, width);
    this.scene.add(r.mesh);
    this.map.set(id, r);
    return r;
  }
  remove(id) {
    const r = this.map.get(id);
    if (r) {
      r.dispose();
      this.map.delete(id);
    }
  }
  clear() {
    for (const r of this.map.values()) r.dispose();
    this.map.clear();
  }
  // returns true if the message was a stroke message
  handle(m) {
    switch (m.t) {
      case 'hello':
        this.clear();
        for (const s of m.strokes) this.start(s.id, s.color, s.width).addMany(s.d);
        return true;
      case 'start':
        this.start(m.id, m.color, m.width);
        return true;
      case 'pts':
        this.map.get(m.id)?.addMany(m.d);
        return true;
      case 'remove':
        this.remove(m.id);
        return true;
      case 'clear':
        this.clear();
        return true;
    }
    return false;
  }
  box() {
    const b = new THREE.Box3();
    for (const r of this.map.values()) r.expandBox(b);
    return b;
  }
}
