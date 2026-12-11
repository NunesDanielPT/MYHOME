// 3D house model (Three.js).
// Views: 'exterior' (solid massing + roof), 'piso0' (cut-away ground floor with devices), 'piso1' (ground floor + first floor volume).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

export const TYPES = {
  camera:   { label: 'Câmara',   size: [.3, .22, .42], y: 2.4 },
  nvr:      { label: 'NVR',      size: [.38, .06, .3], y: .9 },
  router:   { label: 'Router',   size: [.42, .08, .3], y: .9 },
  switch:   { label: 'Switch',   size: [.46, .06, .2], y: .9 },
  servidor: { label: 'Servidor', size: [.34, .03, .24], y: .8 },
  nas:      { label: 'NAS',      size: [.24, .26, .3], y: .13 },
  pc:       { label: 'PC',       size: [.22, .46, .46], y: .23 },
  sonos:    { label: 'Sonos',    size: [.16, .26, .16], y: .13 }
};

// plot measured on the satellite view (10 m scale bar), in house coordinates
const LOT = [[-0.6, -0.6], [36.5, 11], [33, 15.5], [18, 22], [8, 28], [-0.6, 26.6]];
const CUT_H = 1.4, FLOOR_H = 2.8, T = 0.14, CX = 6, CZ = 13, NORTH = 0.75; // NORTH: rotation matching Google Maps

const VIEWS = {
  exterior: { pos: [-20, 27, 30], target: [3, 1.5, 2] },
  piso0: { pos: [8, 30, 26], target: [-1, 0, 0] },
  piso1: { pos: [4, 32, 28], target: [-1, 2, 0] }
};

export function createHouse(stage, { onSelect, onPlace }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x000000, 0);
  stage.prepend(renderer.domElement);
  const labelsEl = document.createElement('div');
  labelsEl.className = 'labels3d';
  stage.append(labelsEl);
  const labelR = new CSS2DRenderer({ element: labelsEl });

  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(36, 1, .1, 300);
  const controls = new OrbitControls(cam, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * .47;
  controls.minDistance = 6;
  controls.maxDistance = 120;
  controls.autoRotateSpeed = .6;

  scene.add(new THREE.HemisphereLight(0xffffff, 0x9a9cb0, 1.7));
  const sun = new THREE.DirectionalLight(0xfff6e8, 2.1);
  sun.position.set(-14, 26, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  Object.assign(sun.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32 });
  scene.add(sun);

  const pivot = new THREE.Group(); pivot.rotation.y = NORTH; scene.add(pivot);
  const house = new THREE.Group(); house.position.set(-CX, 0, -CZ); pivot.add(house);

  const lbl = (text, cls = 'lbl') => { const el = document.createElement('div'); el.className = cls; el.textContent = text; return el; };

  // ground: soft shadow catcher, plot, street
  const shadowGround = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), new THREE.ShadowMaterial({ opacity: .14 }));
  shadowGround.rotation.x = -Math.PI / 2; shadowGround.position.y = -.02; shadowGround.receiveShadow = true; scene.add(shadowGround);
  const lotMat = new THREE.MeshStandardMaterial({ color: 0xe6e8ef, roughness: 1 });
  const lot = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(LOT.map(([x, z]) => new THREE.Vector2(x, -z)))), lotMat);
  lot.rotation.x = -Math.PI / 2; lot.receiveShadow = true; house.add(lot);
  const street = new THREE.Mesh(new THREE.BoxGeometry(5.5, .06, 46), new THREE.MeshStandardMaterial({ color: 0x2c2f3a, roughness: .95 }));
  street.position.set(-3.6, .03, 11); street.receiveShadow = true; house.add(street);
  const kerb = new THREE.Mesh(new THREE.BoxGeometry(.5, .14, 46), new THREE.MeshStandardMaterial({ color: 0xf1f2f6 }));
  kerb.position.set(-.6, .07, 11); house.add(kerb);
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xf5f5f5 });
  for (let z = -10; z < 34; z += 3) { const d = new THREE.Mesh(new THREE.BoxGeometry(.12, .07, 1.4), dashMat); d.position.set(-3.6, .04, z); house.add(d); }

  // materials
  const floorMats = [0xe9e9ee, 0xdfe0e7].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: .95 }));
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xfbfbfd, roughness: .85 });
  const facadeMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f6, roughness: .9 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xc8643c, roughness: .8, side: THREE.DoubleSide });
  const winMat = new THREE.MeshStandardMaterial({ color: 0x2b3350, roughness: .3, metalness: .2 });
  const selMat = new THREE.MeshStandardMaterial({ color: 0x4f6bff, roughness: .7 });
  const inkMat = new THREE.MeshStandardMaterial({ color: 0x131735, roughness: .5 });
  const pinMat = new THREE.MeshStandardMaterial({ color: 0x8a8ea3 });
  const fovMat = new THREE.MeshBasicMaterial({ color: 0x4f6bff, transparent: true, opacity: .13, depthWrite: false, side: THREE.DoubleSide });
  const upMat = new THREE.MeshStandardMaterial({ color: 0xc9d0ff, transparent: true, opacity: .32, depthWrite: false });

  const cutGroup = new THREE.Group(); house.add(cutGroup);    // ground floor cut-away
  const shellGroup = new THREE.Group(); house.add(shellGroup); // exterior massing + roof
  const upperGroup = new THREE.Group(); house.add(upperGroup); // first floor volume
  const devGroup = new THREE.Group(); house.add(devGroup);
  let rooms = [], floors = [], roomEls = new Map(), meshes = new Map(), fovOn = true, sel = null, placing = null, view = 'piso0';

  function clearGroup(g) {
    for (const o of [...g.children]) {
      o.traverse((c) => { if (c.isCSS2DObject) c.element.remove(); if (c.geometry) c.geometry.dispose(); });
      g.remove(o);
    }
  }
  const box = (w, h, d, mat, x, y, z, shadow = true) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z);
    m.castShadow = shadow; m.receiveShadow = true; return m;
  };

  // two blocks for the roof: the long block on the street and the side wing
  function blocks(list) {
    const bb = (rs) => rs.length ? rs.reduce((a, r) => ({ x0: Math.min(a.x0, r.x), z0: Math.min(a.z0, r.z), x1: Math.max(a.x1, r.x + r.w), z1: Math.max(a.z1, r.z + r.d) }), { x0: 1e9, z0: 1e9, x1: -1e9, z1: -1e9 }) : null;
    const main = list.filter((r) => r.x < 7), wing = list.filter((r) => r.x >= 7);
    return [bb(main), bb(wing)].filter(Boolean);
  }

  function gable(b, baseY, mat) {
    const W = b.x1 - b.x0, L = b.z1 - b.z0, alongZ = L >= W;
    const span = alongZ ? W : L, len = alongZ ? L : W, h = span * .32, o = .35;
    const sh = new THREE.Shape([new THREE.Vector2(-span / 2 - o, 0), new THREE.Vector2(span / 2 + o, 0), new THREE.Vector2(0, h)]);
    const g = new THREE.ExtrudeGeometry(sh, { depth: len + o * 2, bevelEnabled: false });
    const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true;
    if (alongZ) m.position.set((b.x0 + b.x1) / 2, baseY, b.z0 - o);
    else { m.rotation.y = Math.PI / 2; m.position.set(b.x0 - o, baseY, (b.z0 + b.z1) / 2); }
    return m;
  }

  function buildRooms(list) {
    rooms = list;
    clearGroup(cutGroup); clearGroup(shellGroup); clearGroup(upperGroup);
    floors = []; roomEls.clear();
    // --- cut-away ground floor
    list.forEach((r, i) => {
      const m = box(Math.max(r.w - .02, .05), .1, Math.max(r.d - .02, .05), floorMats[i % 2], r.x + r.w / 2, .05, r.z + r.d / 2, false);
      m.userData = { room: r, base: floorMats[i % 2] };
      cutGroup.add(m); floors.push(m);
      const el = lbl(r.name); roomEls.set(r.id, el);
      const o = new CSS2DObject(el); o.position.set(r.x + r.w / 2, CUT_H + .3, r.z + r.d / 2); cutGroup.add(o);
      if (r.stairs) for (let s = 0; s < 8; s++) cutGroup.add(box(r.w - .2, .18 * (s + 1), r.d / 8, floorMats[0], r.x + r.w / 2, .1 + .09 * (s + 1), r.z + r.d - (s + .5) * r.d / 8));
    });
    const seen = new Set();
    list.forEach((r) => [[r.x, r.z, r.x + r.w, r.z], [r.x + r.w, r.z, r.x + r.w, r.z + r.d], [r.x, r.z + r.d, r.x + r.w, r.z + r.d], [r.x, r.z, r.x, r.z + r.d]].forEach(([a, b, c, d]) => {
      const k = [a, b, c, d].map((v) => v.toFixed(2)).join(); if (seen.has(k)) return; seen.add(k);
      const L = Math.hypot(c - a, d - b) + T, horiz = b === d;
      cutGroup.add(box(horiz ? L : T, CUT_H, horiz ? T : L, wallMat, (a + c) / 2, CUT_H / 2 + .1, (b + d) / 2));
    }));
    // --- exterior massing (2 floors) + windows + roof
    list.forEach((r) => {
      shellGroup.add(box(r.w, FLOOR_H * 2, r.d, facadeMat, r.x + r.w / 2, FLOOR_H, r.z + r.d / 2));
      // windows on the street facade (x = 0) and the yard facades
      const ws = [];
      if (r.x === 0) for (let z = r.z + 1; z < r.z + r.d - .8; z += 2.4) ws.push([-.03, z, 'x']);
      if (r.x + r.w >= 9.5) for (let z = r.z + .8; z < r.z + r.d - .8; z += 2.4) ws.push([r.x + r.w + .03, z, 'x']);
      ws.forEach(([x, z]) => [1.5, 4.3].forEach((y) => shellGroup.add(box(.06, 1.2, 1, winMat, x, y, z + .5, false))));
    });
    blocks(list).forEach((b) => shellGroup.add(gable(b, FLOOR_H * 2, roofMat)));
    // --- first floor volume (same footprint, translucent)
    list.forEach((r) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(r.w, FLOOR_H - .1, r.d), upMat);
      m.position.set(r.x + r.w / 2, FLOOR_H + FLOOR_H / 2, r.z + r.d / 2); upperGroup.add(m);
    });
    const ul = new CSS2DObject(lbl('1.º andar · planta por desenhar', 'lbl soft')); ul.position.set(3.5, FLOOR_H * 2 + .4, 6); upperGroup.add(ul);
    applyView();
  }

  function buildDevice(d) {
    const t = TYPES[d.type] || TYPES.pc, g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(...t.size), inkMat); body.castShadow = true; g.add(body);
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, t.y), pinMat); pin.position.y = -t.y / 2; g.add(pin);
    if (d.type === 'camera') {
      const cg = new THREE.ConeGeometry(2.2, 5, 24, 1, true); cg.translate(0, -2.5, 0); cg.rotateX(Math.PI / 2);
      const cone = new THREE.Mesh(cg, fovMat); cone.rotation.x = -.32; cone.name = 'fov'; cone.visible = fovOn; g.add(cone);
    }
    g.position.set(d.x, t.y, d.z); g.rotation.y = THREE.MathUtils.degToRad(d.rot || 0); g.userData = { dev: d };
    const el = lbl(d.name, 'lbl dev'); const o = new CSS2DObject(el); o.position.y = .45; g.add(o);
    devGroup.add(g); meshes.set(d.id, { g, el, body });
  }

  function setDevices(devices) {
    clearGroup(devGroup); meshes.clear();
    devices.filter((d) => typeof d.x === 'number' && !isNaN(d.x)).forEach(buildDevice);
    if (sel) highlight(sel);
    applyView();
  }

  function highlight(s) {
    floors.forEach((f) => (f.material = f.userData.base));
    roomEls.forEach((el) => el.classList.remove('sel'));
    meshes.forEach((m) => { m.el.classList.remove('sel'); m.body.material = inkMat; });
    sel = s;
    if (!s) return;
    if (s.room) {
      const f = floors.find((f) => f.userData.room.id === s.room); if (f) f.material = selMat;
      roomEls.get(s.room)?.classList.add('sel');
    }
    if (s.dev) { const m = meshes.get(s.dev); if (m) { m.el.classList.add('sel'); m.body.material = selMat; } }
  }

  // CSS2DRenderer ignores parent visibility, so labels are toggled one by one
  function setVisible(g, v) { g.visible = v; g.traverse((o) => { if (o.isCSS2DObject) { o.visible = v; if (!v) o.element.style.display = 'none'; } }); }
  function applyView() {
    setVisible(shellGroup, view === 'exterior');
    setVisible(cutGroup, view !== 'exterior');
    setVisible(upperGroup, view === 'piso1');
    setVisible(devGroup, view !== 'exterior');
  }

  // smooth camera moves
  let anim = null;
  function flyTo(pos, target, ms = 700) {
    const p0 = cam.position.clone(), t0 = controls.target.clone(), p1 = new THREE.Vector3(...pos), t1 = new THREE.Vector3(...target), st = performance.now();
    anim = (now) => {
      const k = Math.min(1, (now - st) / ms), e = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      cam.position.lerpVectors(p0, p1, e); controls.target.lerpVectors(t0, t1, e);
      if (k >= 1) anim = null;
    };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { cam.position.copy(p1); controls.target.copy(t1); anim = null; }
  }
  function setView(v, fly = true) {
    view = VIEWS[v] ? v : 'piso0'; applyView();
    const p = VIEWS[view];
    if (fly) flyTo(p.pos, p.target); else { cam.position.set(...p.pos); controls.target.set(...p.target); controls.update(); }
  }
  function rotate(deg) {
    const off = cam.position.clone().sub(controls.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(deg));
    flyTo(controls.target.clone().add(off).toArray(), controls.target.toArray(), 500);
  }

  // picking
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2(); let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; controls.autoRotate = false; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const r = renderer.domElement.getBoundingClientRect();
    ptr.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
    ray.setFromCamera(ptr, cam);
    if (view === 'exterior') { onSelect({ view: 'piso0' }); return; } // click the house to go inside
    if (placing) {
      const hit = ray.intersectObjects([...floors, lot])[0]; if (!hit) return;
      const p = house.worldToLocal(hit.point.clone());
      const job = placing; placing = null;
      onPlace(job, +p.x.toFixed(2), +p.z.toFixed(2));
      return;
    }
    const dh = ray.intersectObjects(devGroup.children, true).find((h) => h.object.name !== 'fov');
    if (dh) { let o = dh.object; while (o && !o.userData.dev) o = o.parent; if (o) { highlight({ dev: o.userData.dev.id }); return onSelect({ dev: o.userData.dev.id }); } }
    const fh = ray.intersectObjects(floors)[0];
    if (fh) { highlight({ room: fh.object.userData.room.id }); onSelect({ room: fh.object.userData.room.id }); }
    else { highlight(null); onSelect(null); }
  });

  const ro = new ResizeObserver(() => {
    const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h); labelR.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix();
  });
  ro.observe(stage);
  setView('piso0', false);
  renderer.setAnimationLoop((now) => {
    if (!stage.offsetParent) return; // hidden: don't burn CPU
    if (anim) anim(now);
    controls.update(); renderer.render(scene, cam); labelR.render(scene, cam);
  });

  return {
    setRooms: buildRooms,
    setDevices,
    select: highlight,
    setView,
    getView: () => view,
    rotate,
    resetView: () => setView(view),
    setAutoRotate: (v) => { controls.autoRotate = v; },
    setFov: (v) => { fovOn = v; meshes.forEach((m) => { const f = m.g.getObjectByName('fov'); if (f) f.visible = v; }); },
    startPlacing: (job) => { if (view === 'exterior') setView('piso0'); placing = job; },
    cancelPlacing: () => { placing = null; },
    isPlacing: () => !!placing
  };
}
