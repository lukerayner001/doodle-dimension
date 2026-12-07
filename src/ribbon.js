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


// ---------------- round tube brush ----------------
// Each point is [px,py,pz, ux,uy,uz]. The "up" vector sets which way the tube starts,
// and its LENGTH is the pen pressure (0.12..1) – so old saved drawings (length 1) still
// load as full-thickness tubes.
const SIDES = 7; // corners round the tube (kept low for the Quest 1)
let tubeIndex = null;
function getTubeIndex() {
  if (tubeIndex) return tubeIndex;
  const idx = new Uint32Array((MAX_POINTS - 1) * SIDES * 6);
  let o = 0;
  for (let i = 0; i < MAX_POINTS - 1; i++)
    for (let k = 0; k < SIDES; k++) {
      const a = i * SIDES + k;
      const b = i * SIDES + ((k + 1) % SIDES);
      const c = a + SIDES;
      const d = b + SIDES;
      idx[o++] = a; idx[o++] = c; idx[o++] = b;
      idx[o++] = b; idx[o++] = c; idx[o++] = d;
    }
  tubeIndex = new THREE.BufferAttribute(idx, 1);
  return tubeIndex;
}
const COS = [], SIN = [];
for (let k = 0; k < SIDES; k++) {
  COS.push(Math.cos((k / SIDES) * Math.PI * 2));
  SIN.push(Math.sin((k / SIDES) * Math.PI * 2));
}
const _t = new THREE.Vector3();
const _b = new THREE.Vector3();
const _dir = new THREE.Vector3();

export class Tube {
  constructor(color, width) {
    this.width = width;
    this.n = 0;
    this.pos = new Float32Array(MAX_POINTS * SIDES * 3);
    this.nor = new Float32Array(MAX_POINTS * SIDES * 3);
    this.last = new THREE.Vector3();
    this.firstU = new THREE.Vector3();
    this.firstR = 0;
    this.N = new THREE.Vector3(); // frame carried along the stroke
    this.ctr = new Float32Array(MAX_POINTS * 3); // centre line, for the eraser to find
    this.bmin = new THREE.Vector3(Infinity, Infinity, Infinity);
    this.bmax = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    const g = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.norAttr = new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.posAttr);
    g.setAttribute('normal', this.norAttr);
    g.setIndex(getTubeIndex());
    g.setDrawRange(0, 0);
    this.geo = g;
    this.mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
  }

  get full() {
    return this.n >= MAX_POINTS;
  }

  ring(i, cx, cy, cz, r) {
    _b.crossVectors(_t, this.N);
    let o = i * SIDES * 3;
    for (let k = 0; k < SIDES; k++, o += 3) {
      _dir.copy(this.N).multiplyScalar(COS[k]).addScaledVector(_b, SIN[k]);
      this.pos[o] = cx + _dir.x * r;
      this.pos[o + 1] = cy + _dir.y * r;
      this.pos[o + 2] = cz + _dir.z * r;
      this.nor[o] = _dir.x;
      this.nor[o + 1] = _dir.y;
      this.nor[o + 2] = _dir.z;
    }
  }

  add(px, py, pz, ux, uy, uz) {
    if (this.full) return false;
    const len = Math.hypot(ux, uy, uz);
    const pressure = len > 0 ? Math.min(1, Math.max(0.12, len)) : 1;
    const r = (this.width / 2) * pressure;
    this.ctr[this.n * 3] = px;
    this.ctr[this.n * 3 + 1] = py;
    this.ctr[this.n * 3 + 2] = pz;
    this.bmin.min(_dir.set(px, py, pz));
    this.bmax.max(_dir);
    if (this.n === 0) {
      this.last.set(px, py, pz);
      this.firstU.set(ux, uy, uz);
      this.firstR = r;
      this.n = 1;
      return true;
    }
    _t.set(px - this.last.x, py - this.last.y, pz - this.last.z);
    if (_t.lengthSq() < 1e-12) return true;
    _t.normalize();
    // keep the ring's "up" at right angles to the direction of travel (parallel transport)
    const seed = this.n === 1 ? this.firstU : this.N;
    this.N.copy(seed).addScaledVector(_t, -seed.dot(_t));
    if (this.N.lengthSq() < 1e-8) {
      this.N.set(Math.abs(_t.y) < 0.9 ? 0 : 1, Math.abs(_t.y) < 0.9 ? 1 : 0, 0);
      this.N.addScaledVector(_t, -this.N.dot(_t));
    }
    this.N.normalize();
    const firstRing = this.n === 1 ? 0 : this.n;
    if (this.n === 1) this.ring(0, this.last.x, this.last.y, this.last.z, this.firstR);
    this.ring(this.n, px, py, pz, r);
    this.last.set(px, py, pz);
    this.n++;
    this.geo.setDrawRange(0, (this.n - 1) * SIDES * 6);
    if (!this.bulk) {
      // only send the new ring(s) to the graphics chip, not the whole stroke
      const start = firstRing * SIDES * 3;
      const count = (this.n - firstRing) * SIDES * 3;
      // ranges pile up until the next frame is drawn (three.js clears them after uploading)
      for (const a of [this.posAttr, this.norAttr]) {
        a.addUpdateRange(start, count);
        a.needsUpdate = true;
      }
    }
    return true;
  }

  addMany(d) {
    this.bulk = true;
    for (let i = 0; i + 5 < d.length; i += 6) this.add(d[i], d[i + 1], d[i + 2], d[i + 3], d[i + 4], d[i + 5]);
    this.bulk = false;
    for (const a of [this.posAttr, this.norAttr]) {
      a.clearUpdateRanges();
      a.needsUpdate = true;
    }
  }

  // how close is point p to this stroke's centre line? (Infinity if clearly far away)
  distanceTo(p, reach) {
    const r = reach + this.width / 2;
    if (p.x < this.bmin.x - r || p.y < this.bmin.y - r || p.z < this.bmin.z - r) return Infinity;
    if (p.x > this.bmax.x + r || p.y > this.bmax.y + r || p.z > this.bmax.z + r) return Infinity;
    let best = Infinity;
    for (let i = 0; i < this.n; i++) {
      const dx = this.ctr[i * 3] - p.x, dy = this.ctr[i * 3 + 1] - p.y, dz = this.ctr[i * 3 + 2] - p.z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < best) best = d;
    }
    return Math.sqrt(best) - this.width / 2;
  }

  highlight(on) {
    this.mesh.material.emissive.setHex(on ? 0x8a6d00 : 0x000000);
  }

  expandBox(box) {
    const v = new THREE.Vector3();
    const count = this.n > 1 ? this.n * SIDES : 0;
    for (let i = 0; i < count; i++) box.expandByPoint(v.fromArray(this.pos, i * 3));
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
    const r = new Tube(color, width);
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
  // the stroke nearest to point p within `reach` metres (for the eraser)
  hit(p, reach) {
    let best = null, bestD = reach;
    for (const [id, r] of this.map) {
      if (!r.distanceTo) continue;
      const d = r.distanceTo(p, reach);
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    return best;
  }

  box() {
    const b = new THREE.Box3();
    for (const r of this.map.values()) r.expandBox(b);
    return b;
  }
}
