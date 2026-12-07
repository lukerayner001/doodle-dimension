// Cosy Christmas living room, built from simple shapes so the Quest 1 copes.
// You stand at the origin facing -Z; the drawing space in front of you is kept clear.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const ROOM = { minX: -4.5, maxX: 4.5, minZ: -5.5, maxZ: 3.5, height: 3.2 };

function canvasTex(w, h, draw, repeatX = 1, repeatY = 1) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const lam = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, ...extra });
const basic = (color, extra = {}) => new THREE.MeshBasicMaterial({ color, ...extra });

function mesh(geo, mat, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (parent) parent.add(m);
  return m;
}

export function buildChristmasRoom(scene) {
  // everything lives in `env`, so the whole room can be swapped out
  const env = new THREE.Group();
  scene.add(env);
  const room = new THREE.Group();
  env.add(room);
  scene.fog = null;
  const { minX, maxX, minZ, maxZ, height } = ROOM;
  const W = maxX - minX;
  const D = maxZ - minZ;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;

  scene.background = new THREE.Color(0x1b0f0c);

  // ---------- floor, walls, ceiling ----------
  const floorTex = canvasTex(512, 512, (g, w, h) => {
    const planks = 6;
    for (let i = 0; i < planks; i++) {
      const shade = 90 + Math.floor(Math.random() * 30);
      g.fillStyle = `rgb(${shade + 40},${shade},${shade - 40})`;
      g.fillRect(0, (i * h) / planks, w, h / planks);
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(0, (i * h) / planks, w, 3);
      const cut = Math.random() * w;
      g.fillRect(cut, (i * h) / planks, 3, h / planks);
    }
  }, W / 2, D / 2);
  const floor = mesh(new THREE.PlaneGeometry(W, D), lam(0xffffff, { map: floorTex }), cx, 0, cz, room);
  floor.rotation.x = -Math.PI / 2;

  const wallTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#7a1f24';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#6a1a1f';
    for (let x = 0; x < w; x += 64) g.fillRect(x, 0, 32, h);
    g.fillStyle = 'rgba(255,215,140,0.25)';
    for (let x = 16; x < w; x += 64)
      for (let y = 16; y < h; y += 64) {
        g.beginPath();
        g.arc(x, y, 5, 0, Math.PI * 2);
        g.fill();
      }
  });
  const wallMat = (len) => {
    const t = wallTex.clone();
    t.repeat.set(len / 1.2, height / 1.2);
    t.needsUpdate = true;
    return lam(0xffffff, { map: t });
  };
  const back = mesh(new THREE.PlaneGeometry(W, height), wallMat(W), cx, height / 2, minZ, room);
  const front = mesh(new THREE.PlaneGeometry(W, height), wallMat(W), cx, height / 2, maxZ, room);
  front.rotation.y = Math.PI;
  const left = mesh(new THREE.PlaneGeometry(D, height), wallMat(D), minX, height / 2, cz, room);
  left.rotation.y = Math.PI / 2;
  const right = mesh(new THREE.PlaneGeometry(D, height), wallMat(D), maxX, height / 2, cz, room);
  right.rotation.y = -Math.PI / 2;
  const ceil = mesh(new THREE.PlaneGeometry(W, D), lam(0xf3e9dc), cx, height, cz, room);
  ceil.rotation.x = Math.PI / 2;

  // skirting boards
  const skirtMat = lam(0xf1e8da);
  mesh(new THREE.BoxGeometry(W, 0.15, 0.04), skirtMat, cx, 0.075, minZ + 0.02, room);
  mesh(new THREE.BoxGeometry(W, 0.15, 0.04), skirtMat, cx, 0.075, maxZ - 0.02, room);
  mesh(new THREE.BoxGeometry(0.04, 0.15, D), skirtMat, minX + 0.02, 0.075, cz, room);
  mesh(new THREE.BoxGeometry(0.04, 0.15, D), skirtMat, maxX - 0.02, 0.075, cz, room);

  // round rug where you stand
  const rugTex = canvasTex(256, 256, (g, w, h) => {
    const rings = ['#0f5132', '#e8dcc4', '#b3262e', '#e8dcc4', '#0f5132', '#b3262e'];
    rings.forEach((c, i) => {
      g.fillStyle = c;
      g.beginPath();
      g.arc(w / 2, h / 2, (w / 2) * (1 - i / rings.length), 0, Math.PI * 2);
      g.fill();
    });
  });
  const rug = mesh(new THREE.CircleGeometry(1.6, 40), lam(0xffffff, { map: rugTex }), 0, 0.005, -0.6, room);
  rug.rotation.x = -Math.PI / 2;

  // ---------- lighting ----------
  env.add(new THREE.HemisphereLight(0xffe2c0, 0x3a2418, 1.6));
  const ceilingLight = new THREE.DirectionalLight(0xfff1dd, 0.8);
  ceilingLight.position.set(1, 4, 2);
  env.add(ceilingLight);
  const fireLight = new THREE.PointLight(0xff8a3d, 6, 7, 1.6);
  fireLight.position.set(0, 0.6, minZ + 0.7);
  env.add(fireLight);

  // ---------- fireplace (back wall, behind the drawing) ----------
  const fp = new THREE.Group();
  fp.position.set(0, 0, minZ);
  room.add(fp);
  const brick = canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#d8cfc4';
    g.fillRect(0, 0, w, h);
    for (let r = 0; r < 8; r++)
      for (let c = -1; c < 8; c++) {
        const shade = 120 + Math.floor(Math.random() * 40);
        g.fillStyle = `rgb(${shade + 50},${shade - 40},${shade - 60})`;
        g.fillRect(c * 36 + (r % 2) * 18 + 2, r * 16 + 2, 32, 12);
      }
  }, 2, 1.4);
  mesh(new THREE.BoxGeometry(2.0, 1.3, 0.5), lam(0xffffff, { map: brick }), 0, 0.65, 0.25, fp);
  mesh(new THREE.BoxGeometry(1.0, 0.75, 0.3), basic(0x120806), 0, 0.42, 0.37, fp); // opening
  mesh(new THREE.BoxGeometry(2.3, 0.1, 0.62), lam(0x5a3420), 0, 1.35, 0.3, fp); // mantel
  mesh(new THREE.BoxGeometry(1.4, 0.06, 0.32), lam(0x3b2a20), 0, 0.08, 0.68, fp); // hearth
  // logs + flames
  const logMat = lam(0x4a2c1a);
  const log1 = mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.7, 8), logMat, 0, 0.12, 0.42, fp);
  log1.rotation.z = Math.PI / 2;
  const log2 = mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.6, 8), logMat, 0.05, 0.2, 0.4, fp);
  log2.rotation.set(0, 0.4, Math.PI / 2);
  const flames = [];
  [
    [0, 0.12, 0xffb703, 0.36],
    [-0.15, 0.08, 0xff7b00, 0.26],
    [0.16, 0.09, 0xff5400, 0.24],
    [0.04, 0.05, 0xffe066, 0.18],
  ].forEach(([x, r, c, h]) => {
    const f = mesh(new THREE.ConeGeometry(r, h, 7), basic(c, { transparent: true, opacity: 0.9 }), x, 0.2 + h / 2, 0.42, fp);
    f.userData.h = h;
    flames.push(f);
  });
  // stockings
  const stockingCols = [0xc1121f, 0x2d6a4f, 0xc1121f, 0x2d6a4f, 0xc1121f];
  stockingCols.forEach((c, i) => {
    const s = new THREE.Group();
    s.position.set(-0.8 + i * 0.4, 1.18, 0.63);
    mesh(new THREE.BoxGeometry(0.14, 0.28, 0.06), lam(c), 0, -0.1, 0, s);
    mesh(new THREE.BoxGeometry(0.2, 0.08, 0.06), lam(c), 0.04, -0.27, 0, s);
    mesh(new THREE.BoxGeometry(0.16, 0.06, 0.07), lam(0xffffff), 0, 0.06, 0, s);
    fp.add(s);
  });
  // candles + garland on mantel
  [-0.9, 0.9].forEach((x) => {
    mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.22, 10), lam(0xf8f1e5), x, 1.51, 0.3, fp);
    const fl = mesh(new THREE.ConeGeometry(0.018, 0.06, 6), basic(0xffd166), x, 1.65, 0.3, fp);
    flames.push(Object.assign(fl, { userData: { h: 0.06, small: true } }));
  });
  for (let i = 0; i < 14; i++) {
    const x = -1.05 + i * 0.16;
    mesh(new THREE.IcosahedronGeometry(0.07, 0), lam(0x1b5e3a), x, 1.43, 0.55 + Math.sin(i) * 0.03, fp);
    if (i % 3 === 1) mesh(new THREE.SphereGeometry(0.025, 6, 4), lam(0xd62828), x, 1.44, 0.61, fp);
  }
  // picture of a snowy hill above the mantel
  const picTex = canvasTex(256, 160, (g, w, h) => {
    g.fillStyle = '#1d3557';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#f1faee';
    g.beginPath();
    g.ellipse(w * 0.35, h * 1.05, w * 0.55, h * 0.5, 0, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.ellipse(w * 0.85, h * 1.1, w * 0.4, h * 0.45, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    for (let i = 0; i < 40; i++) g.fillRect(Math.random() * w, Math.random() * h * 0.6, 2, 2);
    g.fillStyle = '#ffd166';
    g.beginPath();
    g.arc(w * 0.78, h * 0.25, 12, 0, Math.PI * 2);
    g.fill();
  });
  mesh(new THREE.BoxGeometry(1.0, 0.68, 0.05), lam(0xb08d57), 0, 2.15, 0.03, fp);
  mesh(new THREE.PlaneGeometry(0.9, 0.58), basic(0xffffff, { map: picTex }), 0, 2.15, 0.06, fp);

  // ---------- Christmas tree (back-left corner) ----------
  const tree = new THREE.Group();
  tree.position.set(-3.1, 0, -3.9);
  room.add(tree);
  mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.3, 12), lam(0xb5473a), 0, 0.15, 0, tree); // pot
  mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.4, 8), lam(0x5c3b23), 0, 0.45, 0, tree); // trunk
  const greens = [0x1b5e3a, 0x21704a, 0x1f6b43, 0x2a7d52];
  const tiers = [
    [1.05, 0.95, 0.55],
    [0.85, 0.85, 1.05],
    [0.65, 0.75, 1.5],
    [0.42, 0.65, 1.9],
    [0.22, 0.5, 2.25],
  ];
  tiers.forEach(([r, h, y], i) => mesh(new THREE.ConeGeometry(r, h, 10), lam(greens[i % greens.length]), 0, y + h / 2 - 0.1, 0, tree));
  // star
  const starShape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 ? 0.07 : 0.17;
    i ? starShape.lineTo(Math.cos(a) * r, Math.sin(a) * r) : starShape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const star = mesh(
    new THREE.ExtrudeGeometry(starShape, { depth: 0.04, bevelEnabled: false }).center(),
    basic(0xffd166),
    0, 2.75, 0, tree
  );
  // baubles
  const baubleCols = [0xd62828, 0xf4a261, 0xe9c46a, 0x4cc9f0, 0xc77dff, 0xffffff];
  for (let i = 0; i < 26; i++) {
    const t = Math.random();
    const y = 0.55 + t * 1.75;
    const r = (1 - t) * 0.95 + 0.08;
    const a = Math.random() * Math.PI * 2;
    mesh(
      new THREE.SphereGeometry(0.045, 8, 6),
      lam(baubleCols[i % baubleCols.length]),
      Math.cos(a) * r * 0.82, y, Math.sin(a) * r * 0.82, tree
    );
  }
  // fairy lights spiralling round the tree (twinkle)
  const LIGHTS = 70;
  const lights = new THREE.InstancedMesh(new THREE.SphereGeometry(0.022, 6, 4), basic(0xffffff), LIGHTS);
  const lightBase = [];
  const lightCols = [0xff3b30, 0xffcc00, 0x34c759, 0x4cc9f0, 0xff9500, 0xffffff];
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < LIGHTS; i++) {
    const t = i / LIGHTS;
    const y = 0.5 + t * 1.9;
    const r = (1 - t) * 0.98 + 0.06;
    const a = t * Math.PI * 2 * 5;
    m4.makeTranslation(Math.cos(a) * r * 0.85, y, Math.sin(a) * r * 0.85);
    lights.setMatrixAt(i, m4);
    const c = new THREE.Color(lightCols[i % lightCols.length]);
    lightBase.push(c);
    lights.setColorAt(i, c);
  }
  tree.add(lights);
  const treeGlow = new THREE.PointLight(0xffd8a8, 1.5, 3.5, 2);
  treeGlow.position.set(0, 1.4, 0.6);
  tree.add(treeGlow);

  // presents under the tree
  const presents = [
    [0.75, 0.2, 0.55, 0.3, 0xd62828, 0xffd166],
    [1.05, 0.15, 0.1, 0.22, 0x2a9d8f, 0xffffff],
    [0.55, 0.12, 0.95, 0.18, 0xe9c46a, 0xd62828],
    [-0.75, 0.18, 0.75, 0.26, 0x6a4c93, 0xffd166],
    [0.25, 0.1, 1.15, 0.2, 0xffffff, 0xd62828],
    [-0.35, 0.22, 1.05, 0.34, 0x1d3557, 0xe9c46a],
  ];
  presents.forEach(([x, h, z, s, col, rib]) => {
    const p = new THREE.Group();
    p.position.set(x, h / 2, z);
    p.rotation.y = Math.random();
    mesh(new THREE.BoxGeometry(s, h, s), lam(col), 0, 0, 0, p);
    mesh(new THREE.BoxGeometry(s + 0.005, h + 0.005, 0.04), lam(rib), 0, 0, 0, p);
    mesh(new THREE.BoxGeometry(0.04, h + 0.006, s + 0.005), lam(rib), 0, 0, 0, p);
    const bow = mesh(new THREE.TorusGeometry(0.04, 0.012, 5, 10), lam(rib), 0, h / 2 + 0.03, 0, p);
    bow.rotation.y = Math.PI / 4;
    tree.add(p);
  });

  // ---------- window with snowy night (left wall) ----------
  const win = new THREE.Group();
  win.position.set(minX + 0.01, 1.7, -1.2);
  win.rotation.y = Math.PI / 2;
  room.add(win);
  const nightTex = canvasTex(256, 256, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#0b1d3a');
    grad.addColorStop(1, '#27466e');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#f1f5fb';
    g.beginPath();
    g.ellipse(w * 0.3, h * 1.02, w * 0.6, h * 0.25, 0, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.ellipse(w * 0.9, h * 1.05, w * 0.4, h * 0.25, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#0d3b2a';
    [[0.2, 0.78], [0.62, 0.8], [0.8, 0.76]].forEach(([x, y]) => {
      g.beginPath();
      g.moveTo(w * x, h * (y - 0.22));
      g.lineTo(w * (x - 0.07), h * y);
      g.lineTo(w * (x + 0.07), h * y);
      g.fill();
    });
    g.fillStyle = '#fff';
    for (let i = 0; i < 70; i++) {
      g.beginPath();
      g.arc(Math.random() * w, Math.random() * h * 0.85, Math.random() * 2 + 0.5, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#fdf0c2';
    g.beginPath();
    g.arc(w * 0.75, h * 0.2, 16, 0, Math.PI * 2);
    g.fill();
  });
  mesh(new THREE.PlaneGeometry(1.4, 1.2), basic(0xffffff, { map: nightTex }), 0, 0, 0.01, win);
  const frameMat = lam(0xf1e8da);
  mesh(new THREE.BoxGeometry(1.55, 0.08, 0.08), frameMat, 0, 0.64, 0.03, win);
  mesh(new THREE.BoxGeometry(1.55, 0.12, 0.16), frameMat, 0, -0.64, 0.06, win);
  mesh(new THREE.BoxGeometry(0.08, 1.3, 0.08), frameMat, -0.74, 0, 0.03, win);
  mesh(new THREE.BoxGeometry(0.08, 1.3, 0.08), frameMat, 0.74, 0, 0.03, win);
  mesh(new THREE.BoxGeometry(0.04, 1.2, 0.05), frameMat, 0, 0, 0.03, win);
  mesh(new THREE.BoxGeometry(1.4, 0.04, 0.05), frameMat, 0, 0, 0.03, win);
  // snow on the sill
  mesh(new THREE.BoxGeometry(1.35, 0.05, 0.12), lam(0xffffff), 0, -0.56, 0.07, win);

  // ---------- armchair (right side) ----------
  const chair = new THREE.Group();
  chair.position.set(3.2, 0, -2.4);
  chair.rotation.y = -Math.PI / 3;
  room.add(chair);
  const fabric = lam(0x2d6a4f);
  mesh(new THREE.BoxGeometry(0.9, 0.42, 0.85), fabric, 0, 0.21, 0, chair);
  mesh(new THREE.BoxGeometry(0.9, 0.62, 0.18), fabric, 0, 0.7, -0.34, chair);
  mesh(new THREE.BoxGeometry(0.16, 0.3, 0.85), fabric, -0.45, 0.55, 0, chair);
  mesh(new THREE.BoxGeometry(0.16, 0.3, 0.85), fabric, 0.45, 0.55, 0, chair);
  mesh(new THREE.BoxGeometry(0.6, 0.12, 0.6), lam(0xc1121f), 0, 0.48, 0.05, chair); // cushion
  // side table with mince pies + milk for Father Christmas
  const table = new THREE.Group();
  table.position.set(3.6, 0, -1.2);
  room.add(table);
  mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.04, 16), lam(0x6b4226), 0, 0.6, 0, table);
  mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.58, 8), lam(0x6b4226), 0, 0.3, 0, table);
  mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.015, 16), lam(0xffffff), 0, 0.63, 0, table);
  [[-0.05, 0.03], [0.06, -0.04], [0.04, 0.07]].forEach(([x, z]) =>
    mesh(new THREE.CylinderGeometry(0.04, 0.035, 0.03, 10), lam(0xc8863b), x, 0.65, z, table)
  );
  mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.12, 10), lam(0xf7f7f7), -0.17, 0.68, -0.08, table);

  // ---------- fairy lights round the top of the walls ----------
  const WALL_LIGHTS = 120;
  const wallLights = new THREE.InstancedMesh(new THREE.SphereGeometry(0.025, 6, 4), basic(0xffffff), WALL_LIGHTS);
  const wallBase = [];
  const perim = 2 * (W + D);
  for (let i = 0; i < WALL_LIGHTS; i++) {
    let d = (i / WALL_LIGHTS) * perim;
    let x, z;
    const inset = 0.05;
    if (d < W) [x, z] = [minX + d, minZ + inset];
    else if ((d -= W) < D) [x, z] = [maxX - inset, minZ + d];
    else if ((d -= D) < W) [x, z] = [maxX - d, maxZ - inset];
    else [x, z] = [minX + inset, maxZ - (d - W)];
    const sag = Math.abs(Math.sin((i / WALL_LIGHTS) * Math.PI * 24)) * 0.12;
    m4.makeTranslation(x, height - 0.12 - sag, z);
    wallLights.setMatrixAt(i, m4);
    const c = new THREE.Color(lightCols[i % lightCols.length]);
    wallBase.push(c);
    wallLights.setColorAt(i, c);
  }
  room.add(wallLights);

  // ---------- gentle indoor snowfall ----------
  const FLAKES = 350;
  const snowPos = new Float32Array(FLAKES * 3);
  const snowSpeed = new Float32Array(FLAKES);
  for (let i = 0; i < FLAKES; i++) {
    snowPos[i * 3] = minX + Math.random() * W;
    snowPos[i * 3 + 1] = Math.random() * height;
    snowPos[i * 3 + 2] = minZ + Math.random() * D;
    snowSpeed[i] = 0.12 + Math.random() * 0.18;
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3).setUsage(THREE.DynamicDrawUsage));
  const flakeTex = canvasTex(32, 32, (g, w, h) => {
    const grad = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  });
  const snow = new THREE.Points(
    snowGeo,
    new THREE.PointsMaterial({ size: 0.035, map: flakeTex, transparent: true, depthWrite: false, opacity: 0.85 })
  );
  snow.frustumCulled = false;
  room.add(snow);

  // ---------- merge static plain-coloured parts into one mesh (far fewer draw calls) ----------
  mergeStatic(room);

  // ---------- animation ----------
  const tmpCol = new THREE.Color();
  let frame = 0;
  function update(time, dt) {
    const t = time / 1000;
    // fire flicker
    fireLight.intensity = 5 + Math.sin(t * 11) * 0.8 + Math.sin(t * 23.7) * 0.6 + Math.random() * 0.6;
    flames.forEach((f, i) => {
      const s = 1 + Math.sin(t * (9 + i * 2.3) + i) * (f.userData.small ? 0.15 : 0.18);
      f.scale.set(1, s, 1);
      f.position.y += 0; // keep base still (cone grows upward visually enough)
    });
    star.rotation.y = t * 0.6;
    // twinkle every other frame to save effort
    if (frame++ % 2 === 0) {
      for (let i = 0; i < LIGHTS; i++) {
        const k = 0.45 + 0.55 * Math.max(0, Math.sin(t * 2.2 + i * 1.7));
        lights.setColorAt(i, tmpCol.copy(lightBase[i]).multiplyScalar(k));
      }
      lights.instanceColor.needsUpdate = true;
      for (let i = 0; i < WALL_LIGHTS; i++) {
        const k = 0.5 + 0.5 * Math.max(0, Math.sin(t * 1.6 + i * 0.9));
        wallLights.setColorAt(i, tmpCol.copy(wallBase[i]).multiplyScalar(k));
      }
      wallLights.instanceColor.needsUpdate = true;
    }
    // snow
    for (let i = 0; i < FLAKES; i++) {
      const j = i * 3;
      snowPos[j + 1] -= snowSpeed[i] * dt;
      snowPos[j] += Math.sin(t * 0.7 + i) * 0.04 * dt;
      if (snowPos[j + 1] < 0) snowPos[j + 1] = height;
    }
    snowGeo.attributes.position.needsUpdate = true;
  }

  return {
    name: 'christmas',
    update,
    clamp: (v) => clampToRoom(v),
    backdrop: true,
    dispose: () => disposeTree(scene, env),
  };
}

function mergeStatic(root) {
  root.updateMatrixWorld(true);
  const parts = [];
  const victims = [];
  const skip = new Set();
  root.traverse((o) => {
    if (o.userData.h !== undefined) skip.add(o); // flames animate
  });
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || skip.has(o)) return;
    const m = o.material;
    if (!m.isMeshLambertMaterial || m.map || m.transparent) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.deleteAttribute('uv');
    g.applyMatrix4(o.matrixWorld);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([m.color.r, m.color.g, m.color.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
    g.morphAttributes = {};
    parts.push(g);
    victims.push(o);
  });
  if (!parts.length) return;
  const merged = mergeGeometries(parts, false);
  victims.forEach((o) => o.removeFromParent());
  // the merged mesh is already in world space, so it goes in the room's parent (the scene)
  const big = new THREE.Mesh(merged, new THREE.MeshLambertMaterial({ vertexColors: true }));
  root.parent.add(big);
}

function disposeTree(scene, root) {
  scene.remove(root);
  root.traverse((o) => {
    o.geometry?.dispose();
    const m = o.material;
    if (m) (Array.isArray(m) ? m : [m]).forEach((x) => {
      x.map?.dispose();
      x.dispose();
    });
  });
}

// ---------- endless white room ----------
export function buildWhiteRoom(scene) {
  const env = new THREE.Group();
  scene.add(env);
  const white = 0xf3f4f6;
  scene.background = new THREE.Color(white);
  scene.fog = new THREE.Fog(white, 6, 26); // floor fades into white: no horizon

  env.add(new THREE.HemisphereLight(0xffffff, 0xd8dbe2, 2.4));
  const key = new THREE.DirectionalLight(0xffffff, 0.9);
  key.position.set(2, 5, 3);
  env.add(key);

  const floor = new THREE.Mesh(new THREE.CircleGeometry(60, 64), new THREE.MeshLambertMaterial({ color: 0xfbfbfc }));
  floor.rotation.x = -Math.PI / 2;
  env.add(floor);

  // very faint grid that fades out with distance – helps judge depth while drawing
  const grid = new THREE.GridHelper(40, 80, 0xd9dce3, 0xe6e8ed);
  grid.position.y = 0.002;
  env.add(grid);

  // soft shadow spot where you stand
  const spotTex = canvasTex(128, 128, (g, w, h) => {
    const grad = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    grad.addColorStop(0, 'rgba(120,125,140,0.35)');
    grad.addColorStop(1, 'rgba(120,125,140,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  });
  const spot = new THREE.Mesh(
    new THREE.CircleGeometry(0.7, 32),
    new THREE.MeshBasicMaterial({ map: spotTex, transparent: true, depthWrite: false })
  );
  spot.rotation.x = -Math.PI / 2;
  spot.position.set(0, 0.004, -0.3);
  env.add(spot);

  return {
    name: 'white',
    update: () => {},
    clamp: (v) => {
      v.x = THREE.MathUtils.clamp(v.x, -18, 18);
      v.z = THREE.MathUtils.clamp(v.z, -18, 18);
    },
    backdrop: false,
    dispose: () => {
      scene.fog = null;
      disposeTree(scene, env);
    },
  };
}

export const ENVIRONMENTS = { christmas: 'Christmas room', white: 'White room' };
export function buildEnvironment(scene, name) {
  return name === 'white' ? buildWhiteRoom(scene) : buildChristmasRoom(scene);
}

// keep a walker inside the room
export function clampToRoom(v, margin = 0.4) {
  v.x = THREE.MathUtils.clamp(v.x, ROOM.minX + margin, ROOM.maxX - margin);
  v.z = THREE.MathUtils.clamp(v.z, ROOM.minZ + margin, ROOM.maxZ - margin);
}
