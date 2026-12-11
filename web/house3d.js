// 3D house model (Three.js). Rooms, walls, plot and devices; click to select, click floor to place.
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
const WALL_H = 1.4, T = 0.14, CX = 12, CZ = 13, NORTH = 0.75; // NORTH: rotation matching Google Maps

export function createHouse(stage, { onSelect, onPlace }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  stage.prepend(renderer.domElement);
  const labelsEl = document.createElement('div');
  labelsEl.className = 'labels3d';
  stage.append(labelsEl);
  const labelR = new CSS2DRenderer({ element: labelsEl });

  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(40, 1, .1, 300);
  const controls = new OrbitControls(cam, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * .47;
  controls.minDistance = 6;
  controls.maxDistance = 110;
  const resetView = () => { cam.position.set(10, 34, 30); controls.target.set(-4, 0, 0); controls.update(); };
  resetView();

  scene.add(new THREE.HemisphereLight(0xffffff, 0x888880, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(12, 22, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30 });
  scene.add(sun);

  const pivot = new THREE.Group(); pivot.rotation.y = NORTH; scene.add(pivot);
  const house = new THREE.Group(); house.position.set(-CX, 0, -CZ); pivot.add(house);

  const lbl = (text, cls = 'lbl') => { const el = document.createElement('div'); el.className = cls; el.textContent = text; return el; };
  const nO = new CSS2DObject(lbl('N ↑', 'lbl dev')); nO.position.set(0, .3, -24); scene.add(nO);

  const lotMat = new THREE.MeshStandardMaterial({ color: 0xdfe3d6, roughness: 1 });
  const lot = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(LOT.map(([x, z]) => new THREE.Vector2(x, -z)))), lotMat);
  lot.rotation.x = -Math.PI / 2; lot.receiveShadow = true; house.add(lot);
  const groundMat = new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 1 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), groundMat);
  ground.rotation.x = -Math.PI / 2; ground.position.y = -.01; ground.receiveShadow = true; scene.add(ground);
  const exO = new CSS2DObject(lbl('Exterior')); exO.position.set(20, .3, 12); house.add(exO);

  const floorMats = [0xd8d8d4, 0xcfcfca].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: .95 }));
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xfafaf8, roughness: .9 });
  const selMat = new THREE.MeshStandardMaterial({ color: 0xffe600, roughness: .8 });
  const inkMat = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: .5 });
  const pinMat = new THREE.MeshStandardMaterial({ color: 0x777777 });
  const fovMat = new THREE.MeshBasicMaterial({ color: 0xffe600, transparent: true, opacity: .18, depthWrite: false, side: THREE.DoubleSide });

  const roomGroup = new THREE.Group(); house.add(roomGroup);
  const devGroup = new THREE.Group(); house.add(devGroup);
  let floors = [], roomEls = new Map(), meshes = new Map(), fovOn = true, sel = null, placing = null;

  const upMat = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: .28, depthWrite: false });
  const upG = new THREE.BoxGeometry(9.6, 2.7, 14.5);
  const upper = new THREE.Group();
  upper.add(new THREE.Mesh(upG, upMat));
  upper.add(new THREE.LineSegments(new THREE.EdgesGeometry(upG), new THREE.LineBasicMaterial({ color: 0x111111 })));
  upper.position.set(4.8, WALL_H + .1 + 2.9, 7.25); upper.visible = false; house.add(upper);

  function clearGroup(g) {
    for (const o of [...g.children]) {
      o.traverse((c) => { if (c.isCSS2DObject) c.element.remove(); if (c.geometry) c.geometry.dispose(); });
      g.remove(o);
    }
  }

  function buildRooms(rooms) {
    clearGroup(roomGroup); floors = []; roomEls.clear();
    rooms.forEach((r, i) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(r.w - .02, .05), .1, Math.max(r.d - .02, .05)), floorMats[i % 2]);
      m.position.set(r.x + r.w / 2, .05, r.z + r.d / 2); m.receiveShadow = true;
      m.userData = { room: r, base: floorMats[i % 2] };
      roomGroup.add(m); floors.push(m);
      const el = lbl(r.name); roomEls.set(r.id, el);
      const o = new CSS2DObject(el); o.position.set(r.x + r.w / 2, WALL_H + .25, r.z + r.d / 2); roomGroup.add(o);
      if (r.stairs) {
        for (let s = 0; s < 8; s++) {
          const st = new THREE.Mesh(new THREE.BoxGeometry(r.w - .2, .18 * (s + 1), r.d / 8), floorMats[0]);
          st.position.set(r.x + r.w / 2, .1 + .09 * (s + 1), r.z + r.d - (s + .5) * r.d / 8); st.castShadow = true; roomGroup.add(st);
        }
      }
    });
    const seen = new Set();
    rooms.forEach((r) => [[r.x, r.z, r.x + r.w, r.z], [r.x + r.w, r.z, r.x + r.w, r.z + r.d], [r.x, r.z + r.d, r.x + r.w, r.z + r.d], [r.x, r.z, r.x, r.z + r.d]].forEach(([a, b, c, d]) => {
      const k = [a, b, c, d].map((v) => v.toFixed(2)).join(); if (seen.has(k)) return; seen.add(k);
      const L = Math.hypot(c - a, d - b) + T, horiz = b === d;
      const w = new THREE.Mesh(new THREE.BoxGeometry(horiz ? L : T, WALL_H, horiz ? T : L), wallMat);
      w.position.set((a + c) / 2, WALL_H / 2 + .1, (b + d) / 2); w.castShadow = true; w.receiveShadow = true; roomGroup.add(w);
    }));
    for (let s = 0; s < 2; s++) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(1.4, .1 * (2 - s), .35), floorMats[1]);
      st.position.set(9.8 + s * .35, .05 * (2 - s), 12.5); st.rotation.y = Math.PI / 2; roomGroup.add(st);
    }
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
    devices.filter((d) => typeof d.x === 'number').forEach(buildDevice);
    if (sel && sel.dev) highlight(sel);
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

  // picking
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2(); let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const r = renderer.domElement.getBoundingClientRect();
    ptr.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
    ray.setFromCamera(ptr, cam);
    if (placing) {
      const hit = ray.intersectObjects([...floors, lot])[0]; if (!hit) return;
      const p = house.worldToLocal(hit.point.clone());
      const job = placing; placing = null;
      onPlace(job, +p.x.toFixed(2), +p.z.toFixed(2));
      return;
    }
    const dh = ray.intersectObjects(devGroup.children, true).find((h) => h.object.name !== 'fov' && !h.object.isCSS2DObject);
    if (dh) { let o = dh.object; while (o && !o.userData.dev) o = o.parent; if (o) { highlight({ dev: o.userData.dev.id }); return onSelect({ dev: o.userData.dev.id }); } }
    const fh = ray.intersectObjects(floors)[0];
    if (fh) { highlight({ room: fh.object.userData.room.id }); onSelect({ room: fh.object.userData.room.id }); }
    else { highlight(null); onSelect(null); }
  });

  function theme() {
    const bg = getComputedStyle(stage).backgroundColor;
    const dark = new THREE.Color(bg).getHSL({}).l < .5;
    scene.background = new THREE.Color(bg); scene.fog = new THREE.Fog(bg, 60, 140);
    groundMat.color.set(dark ? 0x242423 : 0xeeeeea); lotMat.color.set(dark ? 0x2f332b : 0xdfe3d6);
    floorMats[0].color.set(dark ? 0x6a6a66 : 0xd8d8d4); floorMats[1].color.set(dark ? 0x5e5e5a : 0xcfcfca);
    wallMat.color.set(dark ? 0xb9b8b2 : 0xfafaf8);
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', theme);

  const ro = new ResizeObserver(() => {
    const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h); labelR.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix();
  });
  ro.observe(stage);
  theme();
  renderer.setAnimationLoop(() => {
    if (!stage.offsetParent) return; // hidden: don't burn CPU
    controls.update(); renderer.render(scene, cam); labelR.render(scene, cam);
  });

  return {
    setRooms: buildRooms,
    setDevices,
    select: highlight,
    resetView,
    setUpper: (v) => { upper.visible = v; },
    setFov: (v) => { fovOn = v; meshes.forEach((m) => { const f = m.g.getObjectByName('fov'); if (f) f.visible = v; }); },
    startPlacing: (job) => { placing = job; },
    cancelPlacing: () => { placing = null; },
    isPlacing: () => !!placing
  };
}
