import { createHouse, TYPES } from './house3d.js';
{
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: body !== undefined ? { 'Content-Type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  if (r.status === 401 && !url.startsWith('/api/login')) { showLogin(false); throw new Error('Sessão expirada'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Erro ${r.status}`);
  return data;
}

let S = null;          // { settings, rooms, devices, links, widgets }
let house = null, grid = null, editing = false;
const cleanups = new Map();

// ---------------- login ----------------
let setupMode = false;
function showLogin(setup) {
  setupMode = setup;
  $('#app').hidden = true; $('#login').hidden = false;
  $('#lp2wrap').hidden = !setup;
  $('#loginSub').textContent = setup ? 'Primeira vez: cria o teu utilizador e password.' : 'Entra para controlar a casa.';
  $('#loginBtn').textContent = setup ? 'Criar conta' : 'Entrar';
  $('#lp').autocomplete = setup ? 'new-password' : 'current-password';
  $('#lu').focus();
}
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('#loginErr'); err.textContent = '';
  const username = $('#lu').value.trim(), password = $('#lp').value;
  try {
    if (setupMode) {
      if (password !== $('#lp2').value) throw new Error('As passwords não coincidem');
      await api('POST', '/api/setup', { username, password });
    } else {
      await api('POST', '/api/login', { username, password });
    }
    $('#lp').value = ''; $('#lp2').value = '';
    start();
  } catch (x) { err.textContent = x.message; }
});
$('#logout').onclick = async () => { await api('POST', '/api/logout').catch(() => {}); location.reload(); };

// ---------------- persistence ----------------
const saveDevices = debounce(() => api('PUT', '/api/devices', S.devices).catch(toastErr), 400);
const saveRooms = debounce(() => api('PUT', '/api/rooms', S.rooms).catch(toastErr), 400);
const saveLinks = debounce(() => api('PUT', '/api/links', S.links).catch(toastErr), 400);
const saveWidgets = debounce(() => api('PUT', '/api/widgets', S.widgets).catch(toastErr), 400);
const saveSettings = (patch) => api('PUT', '/api/settings', patch).then((r) => { S.settings = r.settings; return r; });
function toastErr(e) { console.error(e); }
const devChanged = () => { saveDevices(); house && house.setDevices(S.devices); refreshWidgets(['devices', 'cameras']); renderStrip(); };
const logEvent = (cat, text) => api('POST', '/api/events', { cat, text }).catch(() => {});

// ---------------- start ----------------
async function start() {
  S = await api('GET', '/api/state');
  $('#login').hidden = true; $('#app').hidden = false;
  document.title = S.settings.title;
  $('#title').textContent = S.settings.title;
  if (!house) {
    house = createHouse($('#house'), { onSelect, onPlace });
  }
  house.setRooms(S.rooms); house.setDevices(S.devices);
  set3d(S.settings.show3d !== false, false);
  setView(sessionStorage.getItem('view') || 'exterior', false);
  buildGrid();
  renderStrip();
  showTab('painel');
  tick(); setInterval(tick, 1000 * 15);
  loadWeather(); setInterval(loadWeather, 1000 * 60 * 10);
}

// ---------------- header: greeting, clock, weather ----------------
function tick() {
  const d = new Date(), h = d.getHours();
  $('#clock').textContent = d.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
  const ds = d.toLocaleDateString('pt-PT', { weekday: 'long', day: 'numeric', month: 'long' });
  $('#date').textContent = ds.charAt(0).toUpperCase() + ds.slice(1);
  $('#greet').textContent = h < 6 ? 'Boa noite' : h < 13 ? 'Bom dia' : h < 20 ? 'Boa tarde' : 'Boa noite';
}
const WMO = (c) => c === 0 ? ['☀️', 'Limpo'] : c <= 2 ? ['🌤️', 'Pouco nublado'] : c === 3 ? ['☁️', 'Nublado'] : c <= 48 ? ['🌫️', 'Nevoeiro'] : c <= 67 ? ['🌧️', 'Chuva'] : c <= 77 ? ['❄️', 'Neve'] : c <= 82 ? ['🌦️', 'Aguaceiros'] : ['⛈️', 'Trovoada'];
async function loadWeather() {
  try {
    const w = await api('GET', '/api/weather');
    const el = $('#weather');
    if (!w) { el.hidden = true; return; }
    const [icon, txt] = WMO(w.code);
    el.hidden = false; el.textContent = `${w.day || w.code > 2 ? icon : '🌙'} ${w.temp}° ${txt}`;
  } catch { $('#weather').hidden = true; }
}

// ---------------- floors / views ----------------
const VIEW_NAMES = { exterior: 'Casa completa', piso0: 'Rés-do-chão', piso1: '1.º andar' };
function setView(v, fly = true) {
  if (!VIEW_NAMES[v]) v = 'exterior';
  house.setView(v, fly);
  sessionStorage.setItem('view', v);
  $('#viewName').textContent = VIEW_NAMES[v];
  $('#placebar').hidden = v === 'exterior';
  document.querySelectorAll('#views button').forEach((b) => b.setAttribute('aria-current', String(b.dataset.view === v && !$('#painel').hidden)));
}
document.querySelectorAll('#views button').forEach((b) => (b.onclick = () => { showTab('painel'); setView(b.dataset.view); }));
document.querySelectorAll('#actions button').forEach((b) => (b.onclick = () => b.dataset.go === 'notif' ? openNotif() : showTab(b.dataset.go)));

// TV remote / keyboard: up/down moves through the sidebar, OK (Enter) opens
document.addEventListener('keydown', (e) => {
  if (!['ArrowUp', 'ArrowDown'].includes(e.key) || /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
  if ($('#app').hidden || !$('#notif').hidden) return;
  const items = [...document.querySelectorAll('.side .nav button')];
  let i = items.indexOf(document.activeElement);
  if (i < 0) i = items.findIndex((b) => b.getAttribute('aria-current') === 'true');
  i = (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
  items[i].focus(); e.preventDefault();
});

async function boot() {
  try {
    const me = await api('GET', '/api/me');
    $('#loginTitle').textContent = me.title || 'Casa Nunes';
    if (me.setup) return showLogin(true);
    if (!me.user) return showLogin(false);
    start();
  } catch (e) { showLogin(false); }
}

// ---------------- tabs & 3D toggle ----------------
function showTab(t) {
  for (const id of ['painel', 'vigilancia', 'config']) $('#' + id).hidden = t !== id;
  $('#editW').hidden = t !== 'painel';
  document.querySelectorAll('#actions button').forEach((b) => b.setAttribute('aria-current', String(b.dataset.go === t)));
  document.querySelectorAll('#views button').forEach((b) => b.setAttribute('aria-current', String(t === 'painel' && $('#show3d').checked && b.dataset.view === house.getView())));
  closeDrawer();
  if (t === 'config') renderConfig();
  if (t === 'vigilancia') renderVig();
  window.scrollTo(0, 0);
}
function set3d(on, persist = true) {
  $('#show3d').checked = on;
  $('#houseCard').hidden = !on;
  $('#views').hidden = !on; $('#views').previousElementSibling.hidden = !on;
  $('#painel').classList.toggle('no3d', !on);
  if (persist) saveSettings({ show3d: on });
}
$('#show3d').onchange = (e) => set3d(e.target.checked);

// 3D toolbar
const hint = $('#hint');
function placing(job, text) {
  if (house.getView() === 'exterior') setView('piso0');
  house.startPlacing(job); hint.textContent = text; hint.hidden = false;
  $('#place').classList.add('on'); $('#place').textContent = 'Cancelar';
}
function stopPlacing() { house.cancelPlacing(); hint.hidden = true; $('#place').classList.remove('on'); $('#place').textContent = '+ Colocar'; }
$('#place').onclick = () => house.isPlacing() ? stopPlacing() : placing({ type: $('#ptype').value }, 'Clica no chão onde está o dispositivo');
$('#fov').onclick = (e) => { const on = !e.currentTarget.classList.contains('on'); e.currentTarget.classList.toggle('on', on); house.setFov(on); };
$('#reset').onclick = () => house.resetView();
$('#rotL').onclick = () => house.rotate(-45);
$('#rotR').onclick = () => house.rotate(45);
$('#auto').onclick = (e) => { const on = !e.currentTarget.classList.contains('on'); e.currentTarget.classList.toggle('on', on); house.setAutoRotate(on); };

function onPlace(job, x, z) {
  stopPlacing();
  let d;
  if (job.id) { d = S.devices.find((v) => v.id === job.id); if (!d) return; d.x = x; d.z = z; }
  else {
    const n = S.devices.filter((v) => v.type === job.type).length + 1;
    d = { id: uid(), type: job.type, name: `${TYPES[job.type].label} ${n}`, x, z, rot: 0 };
    S.devices.push(d);
    logEvent('casa', `${d.name} adicionado${roomOf(d) ? ' em ' + roomOf(d).name : ''}`);
  }
  devChanged(); house.select({ dev: d.id }); openDevice(d.id);
}
function onSelect(s) {
  if (s && s.view) setView(s.view);
  else if (s && s.dev) openDevice(s.dev);
  else if (s && s.room) openRoom(s.room);
  else closeDrawer();
}

// ---------------- drawer ----------------
const drawer = $('#drawer');
function closeDrawer() { drawer.hidden = true; drawer.innerHTML = ''; house && house.select(null); }
const roomOf = (d) => typeof d.x === 'number' ? S.rooms.find((r) => d.x >= r.x && d.x <= r.x + r.w && d.z >= r.z && d.z <= r.z + r.d) : null;
const typeLabel = (t) => (TYPES[t] || { label: t }).label;
const httpUrl = (ip) => /^https?:\/\//.test(ip) ? ip : `http://${ip}`;

function openRoom(id) {
  const r = S.rooms.find((x) => x.id === id); if (!r) return;
  const inside = S.devices.filter((d) => roomOf(d) === r);
  drawer.hidden = false;
  drawer.innerHTML = `<button class="btn icon x" aria-label="Fechar">✕</button>
    <h3>Divisão</h3><h2>${esc(r.name)}</h2>
    <p class="note">≈ ${r.w.toFixed(1)} × ${r.d.toFixed(1)} m · ${(r.w * r.d).toFixed(1)} m²</p>
    <h3>Dispositivos aqui</h3><div class="acts">${inside.length ? inside.map((d) => `<button class="btn" data-dev="${esc(d.id)}">${esc(d.name)} <small class="note">${esc(typeLabel(d.type))}</small></button>`).join('') : '<p class="empty">Nenhum ainda.</p>'}</div>`;
  drawer.querySelector('.x').onclick = closeDrawer;
  drawer.querySelectorAll('[data-dev]').forEach((b) => (b.onclick = () => { house.select({ dev: b.dataset.dev }); openDevice(b.dataset.dev); }));
}

function deviceActions(d) {
  const a = [];
  if (d.type === 'servidor' && S.settings.portainer.url) a.push(`<a class="btn" target="_blank" rel="noopener" href="${esc(S.settings.portainer.url)}">Abrir Portainer</a>`);
  if (d.ip && d.type !== 'camera') a.push(`<a class="btn" target="_blank" rel="noopener" href="${esc(httpUrl(d.ip))}">Abrir ${esc(d.ip)}</a>`);
  if (d.type === 'camera') a.push('<button class="btn" disabled>Ver em direto (fase 3)</button>');
  if (d.type === 'nvr') a.push('<button class="btn" disabled>Ver todas as câmaras (fase 3)</button>');
  return a.join('') || '<p class="empty">Sem ações para este tipo ainda.</p>';
}

function openDevice(id) {
  const d = S.devices.find((x) => x.id === id); if (!d) return;
  const nvrs = S.devices.filter((x) => x.type === 'nvr');
  const room = roomOf(d);
  drawer.hidden = false;
  drawer.innerHTML = `<button class="btn icon x" aria-label="Fechar">✕</button>
    <h3>${esc(typeLabel(d.type))}${room ? ' · ' + esc(room.name) : ''}</h3><h2 id="dh"></h2>
    <h3>Ações</h3><div class="acts">${deviceActions(d)}</div>
    <h3>Detalhes</h3>
    <label class="f" for="dn">Nome</label><input type="text" id="dn">
    ${d.type === 'camera' ? `<label class="f" for="dlink">Ligada a</label><select id="dlink"><option value="">Rede (IP próprio)</option>${nvrs.map((n) => `<option value="${esc(n.id)}">${esc(n.name)}</option>`).join('')}</select>
      <div id="chw"><label class="f" for="dch">Canal no NVR</label><input type="number" min="1" id="dch"></div>` : ''}
    <div id="ipw"><label class="f" for="dip">Endereço IP</label><input type="text" id="dip" placeholder="ex. 192.168.0.50"></div>
    ${d.type === 'camera' ? '<label class="f" for="drot">Direção</label><input type="range" id="drot" min="0" max="359" style="width:100%;accent-color:#111">' : ''}
    <label class="f" for="dnote">Notas</label><input type="text" id="dnote" placeholder="modelo, porta do switch…">
    <div class="row" style="margin-top:16px">
      ${$('#show3d').checked ? `<button class="btn" id="dmove">${typeof d.x === 'number' ? 'Mover no 3D' : 'Colocar no 3D'}</button>` : ''}
      <button class="btn danger" id="ddel">Apagar</button>
    </div>`;
  const q = (s) => drawer.querySelector(s);
  q('#dh').textContent = d.name;
  q('.x').onclick = closeDrawer;
  q('#dn').value = d.name; q('#dip').value = d.ip || ''; q('#dnote').value = d.note || '';
  q('#dn').oninput = (e) => { d.name = e.target.value; q('#dh').textContent = d.name; devChanged(); };
  q('#dip').oninput = (e) => { d.ip = e.target.value.trim(); saveDevices(); refreshWidgets(['devices', 'cameras']); };
  q('#dnote').oninput = (e) => { d.note = e.target.value; saveDevices(); };
  if (q('#dlink')) {
    const sync = () => { q('#chw').hidden = !d.nvr; q('#ipw').hidden = !!d.nvr; };
    q('#dlink').value = nvrs.some((n) => n.id === d.nvr) ? d.nvr : '';
    q('#dch').value = d.ch || '';
    q('#dlink').onchange = (e) => { d.nvr = e.target.value || undefined; sync(); saveDevices(); refreshWidgets(['cameras']); };
    q('#dch').oninput = (e) => { d.ch = e.target.value; saveDevices(); refreshWidgets(['cameras']); };
    q('#drot').value = d.rot || 0;
    q('#drot').oninput = (e) => { d.rot = +e.target.value; house.setDevices(S.devices); saveDevices(); };
    sync();
  }
  if (q('#dmove')) q('#dmove').onclick = () => placing({ id: d.id }, `Clica no novo sítio para "${d.name}"`);
  const del = q('#ddel');
  del.onclick = () => {
    if (del.dataset.c) { S.devices = S.devices.filter((x) => x !== d); devChanged(); logEvent('casa', `${d.name} removido`); closeDrawer(); return; }
    del.dataset.c = '1'; del.textContent = 'Confirmar apagar?'; setTimeout(() => { del.dataset.c = ''; del.textContent = 'Apagar'; }, 3000);
  };
}

// ---------------- widgets ----------------
const WIDGETS = {
  sonos: { title: 'Música', w: 12, h: 7, render: renderSonos },
  portainer: { title: 'Portainer', w: 12, h: 5, render: renderPortainer },
  devices: { title: 'Dispositivos', w: 12, h: 4, render: renderDevices },
  cameras: { title: 'Câmaras', w: 12, h: 3, render: renderCameras },
  links: { title: 'Atalhos', w: 12, h: 2, render: renderLinks }
};

function buildGrid() {
  if (grid) { cleanups.forEach((f) => f && f()); cleanups.clear(); grid.removeAll(); }
  else {
    grid = GridStack.init({ cellHeight: 72, margin: 6, column: 12, staticGrid: true, handle: '.wh', columnOpts: { breakpoints: [{ w: 340, c: 1 }] } }, '#grid');
    grid.on('change', () => {
      if (grid.getColumn() !== 12) return; // don't overwrite the desktop layout from the phone layout
      for (const el of grid.getGridItems()) {
        const n = el.gridstackNode, w = S.widgets.find((x) => x.id === n.id);
        if (w) Object.assign(w, { x: n.x, y: n.y, w: n.w, h: n.h });
      }
      saveWidgets();
    });
  }
  S.widgets.forEach((w) => addWidgetEl(w));
  renderAddBar();
}

function addWidgetEl(w) {
  const def = WIDGETS[w.type]; if (!def) return;
  const el = grid.addWidget({ id: w.id, x: w.x, y: w.y, w: w.w || def.w, h: w.h || def.h, autoPosition: w.x === undefined });
  const c = el.querySelector('.grid-stack-item-content');
  c.innerHTML = `<div class="wh"><b>${esc(def.title)}</b><span class="wx"></span><button class="btn sm icon wclose" aria-label="Remover widget">✕</button></div><div class="wb"></div>`;
  c.querySelector('.wclose').onclick = () => {
    cleanups.get(w.id)?.(); cleanups.delete(w.id);
    grid.removeWidget(el); S.widgets = S.widgets.filter((x) => x.id !== w.id); saveWidgets(); renderAddBar();
  };
  el.dataset.type = w.type;
  cleanups.set(w.id, def.render(c.querySelector('.wb'), c.querySelector('.wx')));
  const n = el.gridstackNode; Object.assign(w, { x: n.x, y: n.y, w: n.w, h: n.h });
}

function refreshWidgets(types) {
  for (const el of grid ? grid.getGridItems() : []) {
    if (!types.includes(el.dataset.type)) continue;
    const id = el.gridstackNode.id;
    cleanups.get(id)?.();
    const c = el.querySelector('.grid-stack-item-content');
    c.querySelector('.wx').innerHTML = '';
    cleanups.set(id, WIDGETS[el.dataset.type].render(c.querySelector('.wb'), c.querySelector('.wx')));
  }
}

function renderAddBar() {
  $('#addList').innerHTML = Object.entries(WIDGETS).map(([k, v]) => `<button class="btn sm" data-add="${k}">+ ${esc(v.title)}</button>`).join('');
  $('#addList').querySelectorAll('[data-add]').forEach((b) => (b.onclick = () => {
    const w = { id: 'w-' + uid(), type: b.dataset.add };
    S.widgets.push(w); addWidgetEl(w); saveWidgets();
  }));
}

$('#editW').onclick = () => {
  editing = !editing;
  grid.setStatic(!editing);
  $('#grid').classList.toggle('edit', editing);
  $('#addbar').hidden = !editing;
  $('#editW').classList.toggle('on', editing);
  $('#editW').textContent = editing ? 'Concluir' : 'Editar widgets';
};

const goConfig = (anchor) => { showTab('config'); setTimeout(() => document.getElementById(anchor)?.scrollIntoView({ behavior: 'smooth' }), 50); };
const poll = (fn, ms) => { fn(); const t = setInterval(() => { if (!document.hidden && !$('#painel').hidden) fn(); }, ms); return () => clearInterval(t); };

// Sonos
function renderSonos(body, extra) {
  const ip = S.settings.sonos.ip;
  if (!ip) { body.innerHTML = '<p class="empty">Define o IP da coluna na Configuração.</p><button class="btn sm">Configurar</button>'; body.querySelector('button').onclick = () => goConfig('c-sonos'); return null; }
  extra.innerHTML = `<span class="note">${esc(S.settings.sonos.name || 'Sonos')}</span>`;
  body.innerHTML = `<div class="np"><img class="cover" alt=""><div><div class="t">—</div><div class="a"></div></div></div>
    <div class="ctl"><button class="btn icon" data-c="previous" aria-label="Anterior">⏮</button><button class="btn icon bigplay" data-c="toggle" aria-label="Tocar ou pausar">▶</button><button class="btn icon" data-c="next" aria-label="Seguinte">⏭</button>
    <input type="range" min="0" max="100" aria-label="Volume"><span class="note vol" style="width:2.5em;text-align:right"></span></div>
    <p class="err"></p>
    <div class="row" style="justify-content:space-between;margin-top:4px"><span class="eyebrow">As minhas playlists</span><button class="btn sm" data-addpl>+ Adicionar</button></div>
    <form class="plform" hidden><input type="url" name="url" placeholder="Link do Spotify ou do YouTube" required><input type="text" name="name" placeholder="Nome (opcional)"><div class="row"><button class="btn sm pri" type="submit">Guardar</button><button class="btn sm" type="button" data-cancel>Cancelar</button><span class="note pfmsg"></span></div></form>
    <div class="pls"></div>
    <div class="row" style="justify-content:space-between;margin-top:14px"><span class="eyebrow">Favoritos Sonos</span><button class="btn sm icon" data-r aria-label="Recarregar favoritos">↻</button></div><div class="favs"></div>`;
  const q = (s) => body.querySelector(s), err = q('.err');
  let st = null, lastArt = '';
  async function refresh() {
    try {
      st = await api('GET', '/api/sonos/state'); err.textContent = '';
      const t = st.track || {};
      q('.t').textContent = t.title || 'Nada a tocar'; q('.a').textContent = [t.artist, t.album].filter(Boolean).join(' · ');
      const key = t.art ? (t.title || '') + (t.artist || '') : '';
      if (key !== lastArt) { lastArt = key; q('.cover').src = key ? '/api/sonos/art?k=' + encodeURIComponent(key) : 'data:image/gif;base64,R0lGODlhAQABAAAAACw='; }
      const playing = st.state === 'playing';
      body.classList.toggle('playing', playing); q('[data-c=toggle]').textContent = playing ? '⏸' : '▶';
      if (document.activeElement !== q('input[type=range]') && st.volume != null) { q('input[type=range]').value = st.volume; q('.vol').textContent = st.volume; }
    } catch (e) { err.textContent = `Sem ligação à coluna (${ip}): ${e.message}`; }
  }
  async function loadFavs() {
    const box = q('.favs'); box.innerHTML = '<p class="empty">A carregar…</p>';
    try {
      const favs = await api('GET', '/api/sonos/favorites');
      if (!favs.length) { box.innerHTML = '<p class="empty">Sem favoritos. Na app Sonos, adiciona playlists do Spotify aos "Favoritos Sonos".</p>'; return; }
      box.innerHTML = favs.map((f) => `<button class="fav" data-i="${f.index}"><img alt="" src="${f.art ? '/api/sonos/art?u=' + encodeURIComponent(f.art) : 'data:image/gif;base64,R0lGODlhAQABAAAAACw='}"><span>${esc(f.title)}</span></button>`).join('');
      box.querySelectorAll('.fav').forEach((b) => (b.onclick = async () => {
        b.style.borderColor = 'var(--acc)';
        try { await api('POST', `/api/sonos/favorite/${b.dataset.i}`); setTimeout(refresh, 800); } catch (e) { err.textContent = e.message; }
        b.style.borderColor = '';
      }));
    } catch (e) { box.innerHTML = ''; err.textContent = `Favoritos: ${e.message}`; }
  }
  body.querySelectorAll('[data-c]').forEach((b) => (b.onclick = async () => {
    let c = b.dataset.c; if (c === 'toggle') c = st && st.state === 'playing' ? 'pause' : 'play';
    try { await api('POST', `/api/sonos/${c}`); setTimeout(refresh, 400); } catch (e) { err.textContent = e.message; }
  }));
  const vol = q('input[type=range]');
  vol.oninput = () => { q('.vol').textContent = vol.value; };
  vol.onchange = () => api('POST', '/api/sonos/volume', { value: +vol.value }).catch((e) => (err.textContent = e.message));
  q('[data-r]').onclick = loadFavs;
  // saved playlists (Spotify / YouTube)
  function drawPls() {
    const box = q('.pls');
    box.innerHTML = S.playlists.length ? S.playlists.map((p) => `<button class="pl" data-pl="${esc(p.id)}"><span class="plk ${p.kind}">${p.kind === 'spotify' ? 'S' : '▶'}</span><span class="pln"><b>${esc(p.name)}</b><small>${p.kind === 'spotify' ? 'Spotify' : 'YouTube'}${p.count ? ' · ' + p.count + ' faixa' + (p.count > 1 ? 's' : '') : ''}</small></span><span class="plp">▶</span></button>`).join('')
      : '<p class="empty">Cola um link de uma playlist do Spotify ou do YouTube e fica guardada aqui.</p>';
    box.querySelectorAll('[data-pl]').forEach((b) => (b.onclick = async () => {
      b.classList.add('busy'); err.textContent = '';
      const p = S.playlists.find((x) => x.id === b.dataset.pl);
      if (p && p.kind === 'youtube') err.textContent = 'A preparar o YouTube… a primeira faixa demora uns segundos.';
      try { await api('POST', `/api/playlists/${b.dataset.pl}/play`); err.textContent = ''; setTimeout(refresh, 1500); }
      catch (e) { err.textContent = e.message; }
      b.classList.remove('busy');
    }));
  }
  const form = q('.plform');
  q('[data-addpl]').onclick = () => { form.hidden = !form.hidden; if (!form.hidden) form.url.focus(); };
  form.querySelector('[data-cancel]').onclick = () => { form.hidden = true; };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const msg = form.querySelector('.pfmsg'); msg.textContent = 'A guardar…';
    try {
      const p = await api('POST', '/api/playlists', { url: form.url.value, name: form.name.value });
      S.playlists.push(p); form.reset(); form.hidden = true; msg.textContent = ''; drawPls();
    } catch (x) { msg.textContent = x.message; }
  };
  drawPls();
  loadFavs();
  return poll(refresh, 5000);
}

// Portainer
function renderPortainer(body, extra) {
  if (!S.settings.portainer.hasToken || !S.settings.portainer.url) {
    body.innerHTML = '<p class="empty">Liga o Portainer na Configuração (URL + API key).</p><button class="btn sm">Configurar</button>';
    body.querySelector('button').onclick = () => goConfig('c-portainer'); return null;
  }
  extra.innerHTML = '<button class="btn sm icon" aria-label="Atualizar">↻</button>';
  const open = new Set(JSON.parse(sessionStorage.getItem('pt-open') || '[]'));
  async function load() {
    try {
      const groups = await api('GET', '/api/portainer/containers');
      const host = location.hostname;
      body.innerHTML = groups.map((g) => {
        const up = g.items.filter((i) => i.state === 'running').length;
        return `<details class="grp" data-s="${esc(g.stack)}" ${open.has(g.stack) ? 'open' : ''}><summary><span class="dot ${up === g.items.length ? 'ok' : up ? '' : 'bad'}"></span>${esc(g.stack)} <small class="note">${up}/${g.items.length}</small></summary>
        ${g.items.map((i) => `<div class="it"><span class="n"><span class="dot ${i.state === 'running' ? 'ok' : 'bad'}"></span>${esc(i.name)} ${i.ports.map((p) => `<a class="note" target="_blank" rel="noopener" href="http://${esc(host)}:${p}">:${p}</a>`).join(' ')}</span>
          <span class="acts">${i.state === 'running' ? `<button class="btn sm" data-a="restart" data-id="${esc(i.id)}">Reiniciar</button><button class="btn sm" data-a="stop" data-id="${esc(i.id)}">Parar</button>` : `<button class="btn sm" data-a="start" data-id="${esc(i.id)}">Arrancar</button>`}
          <button class="btn sm" data-a="recreate" data-id="${esc(i.id)}" title="Pull da imagem + recriar">Pull + recriar</button></span></div>`).join('')}</details>`;
      }).join('') || '<p class="empty">Sem containers.</p>';
      body.querySelectorAll('details').forEach((d) => (d.ontoggle = () => { d.open ? open.add(d.dataset.s) : open.delete(d.dataset.s); sessionStorage.setItem('pt-open', JSON.stringify([...open])); }));
      body.querySelectorAll('[data-a]').forEach((b) => (b.onclick = async () => {
        if (['stop', 'recreate'].includes(b.dataset.a) && !b.dataset.c) {
          b.dataset.c = '1'; const t = b.textContent; b.textContent = 'Confirmar?'; setTimeout(() => { b.dataset.c = ''; b.textContent = t; }, 3000); return;
        }
        b.disabled = true; b.textContent = '…';
        try { await api('POST', `/api/portainer/containers/${b.dataset.id}/${b.dataset.a}`, { name: b.closest('.it').querySelector('.n').textContent.trim().split(/\s/)[0] }); } catch (e) { alertIn(body, e.message); }
        load();
      }));
    } catch (e) { body.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  }
  extra.querySelector('button').onclick = load;
  return poll(load, 20000);
}
function alertIn(el, msg) { const p = document.createElement('p'); p.className = 'err'; p.textContent = msg; el.prepend(p); }

// Devices
function renderDevices(body) {
  if (!S.devices.length) { body.innerHTML = '<p class="empty">Ainda sem dispositivos. Coloca-os na casa 3D ou adiciona na Configuração.</p>'; return null; }
  const groups = new Map();
  for (const d of S.devices) { const r = roomOf(d); const k = r ? r.name : 'Sem posição'; (groups.get(k) || groups.set(k, []).get(k)).push(d); }
  body.innerHTML = [...groups].map(([room, list]) => `<details class="grp" open><summary>${esc(room)} <small class="note">${list.length}</small></summary>
    ${list.map((d) => `<div class="it"><span class="n">${esc(d.name)} <small>${esc(typeLabel(d.type))}${d.ip ? ' · ' + esc(d.ip) : ''}</small></span><span class="acts">${d.ip && d.type !== 'camera' ? `<a class="btn sm" target="_blank" rel="noopener" href="${esc(httpUrl(d.ip))}">Abrir</a>` : ''}<button class="btn sm" data-dev="${esc(d.id)}">Detalhes</button></span></div>`).join('')}</details>`).join('');
  body.querySelectorAll('[data-dev]').forEach((b) => (b.onclick = () => { house.select({ dev: b.dataset.dev }); openDevice(b.dataset.dev); }));
  return null;
}

// Cameras
function renderCameras(body) {
  const cams = S.devices.filter((d) => d.type === 'camera'), nvr = S.devices.find((d) => d.type === 'nvr');
  if (!cams.length) { body.innerHTML = '<p class="empty">Sem câmaras. Coloca-as na casa 3D.</p>'; return null; }
  body.innerHTML = (nvr ? `<div class="it"><span class="n"><b>${esc(nvr.name)}</b> <small>${nvr.ip ? esc(nvr.ip) : 'sem IP'}</small></span>${nvr.ip ? `<a class="btn sm" target="_blank" rel="noopener" href="${esc(httpUrl(nvr.ip))}">Abrir NVR</a>` : ''}</div>` : '') +
    cams.map((c) => { const n = S.devices.find((x) => x.id === c.nvr); return `<div class="it"><span class="n">${esc(c.name)} <small>${n ? `${esc(n.name)} · canal ${esc(c.ch || '?')}` : esc(c.ip || 'sem IP')}${roomOf(c) ? ' · ' + esc(roomOf(c).name) : ''}</small></span><span class="acts"><button class="btn sm" disabled title="Fase 3: vídeo via go2rtc">Ver</button><button class="btn sm" data-dev="${esc(c.id)}">Detalhes</button></span></div>`; }).join('');
  body.querySelectorAll('[data-dev]').forEach((b) => (b.onclick = () => { house.select({ dev: b.dataset.dev }); openDevice(b.dataset.dev); }));
  return null;
}

// Links
function renderLinks(body) {
  body.innerHTML = S.links.length
    ? `<div class="links">${S.links.map((l) => `<a class="btn" target="_blank" rel="noopener" href="${esc(l.url)}">${esc(l.name)}</a>`).join('')}</div>`
    : '<p class="empty">Sem atalhos. Adiciona-os na Configuração.</p>';
  return null;
}

// ---------------- config ----------------
function renderConfig() {
  const s = S.settings, el = $('#config');
  const typeOpts = (v) => Object.entries(TYPES).map(([k, t]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${esc(t.label)}</option>`).join('');
  el.innerHTML = `<h1>Configuração</h1>
  <section class="card"><h2>Geral</h2><div class="grid2">
    <div><label class="f" for="cTitle">Nome do painel</label><input type="text" id="cTitle"></div>
    <div><label class="f">&nbsp;</label><label class="switch"><input type="checkbox" id="c3d"> Mostrar casa 3D no painel</label></div></div></section>

  <section class="card" id="c-weather"><h2>Meteorologia</h2><p class="note">Coordenadas da casa (no Google Maps: clique direito na casa → copiar as coordenadas). Fonte: Open-Meteo.</p><div class="grid2">
    <div><label class="f" for="cLat">Latitude</label><input type="text" id="cLat" placeholder="ex. 39.74"></div>
    <div><label class="f" for="cLon">Longitude</label><input type="text" id="cLon" placeholder="ex. -8.80"></div></div>
    <div class="row" style="margin-top:12px"><button class="btn pri" id="cWsave">Guardar</button><span class="note" id="cWmsg"></span></div></section>

  <section class="card" id="c-sonos"><h2>Sonos</h2><p class="note">A coluna tem de ter IP fixo (reserva no router).</p><div class="grid2">
    <div><label class="f" for="cSip">IP da coluna</label><input type="text" id="cSip"></div>
    <div><label class="f" for="cSname">Nome</label><input type="text" id="cSname"></div>
    <div><label class="f" for="cSbase">Endereço do MYHOME visto pela coluna</label><input type="text" id="cSbase" placeholder="automático (ex. http://192.168.0.221:8097)"></div>
    <div><label class="f" for="cSreg">Conta Spotify na Sonos</label><select id="cSreg"><option value="2311">Europa</option><option value="3079">EUA</option></select></div></div>
    <p class="note" style="margin-top:10px">YouTube: o áudio é extraído pelo servidor (yt-dlp) e enviado para a coluna. <span id="cYtv">yt-dlp: …</span> <button class="btn sm" id="cYtup">Atualizar yt-dlp</button></p>
    <h3 style="margin-top:18px;font-size:16px">Playlists guardadas</h3>
    <div class="scroll"><table class="tbl"><thead><tr><th>Nome</th><th>Origem</th><th>Link</th><th></th></tr></thead><tbody id="cPls"></tbody></table></div>
    <div class="row" style="margin-top:12px"><button class="btn pri" id="cSsave">Guardar</button><button class="btn" id="cStest">Testar</button><span class="note" id="cSmsg"></span></div></section>

  <section class="card" id="c-portainer"><h2>Portainer</h2><p class="note">Cria uma API key em Portainer → My account → Access tokens. Fica guardada só no servidor.</p><div class="grid2">
    <div><label class="f" for="cPurl">URL do Portainer</label><input type="url" id="cPurl" placeholder="https://192.168.0.X:9443"></div>
    <div><label class="f" for="cPtok">API key</label><input type="password" id="cPtok" autocomplete="off" placeholder="${s.portainer.hasToken ? 'guardada (deixa vazio para manter)' : 'ptr_…'}"></div>
    <div><label class="f" for="cPep">Ambiente</label><select id="cPep"><option value="">Automático (o primeiro)</option></select></div>
    <div><label class="f">&nbsp;</label><label class="switch"><input type="checkbox" id="cPins"> Aceitar certificado self-signed</label></div></div>
    <div class="row" style="margin-top:12px"><button class="btn pri" id="cPsave">Guardar</button><button class="btn" id="cPtest">Testar e carregar ambientes</button><span class="note" id="cPmsg"></span></div></section>

  <section class="card" id="c-links"><h2>Atalhos</h2><div class="scroll"><table class="tbl"><thead><tr><th>Nome</th><th>URL</th><th></th></tr></thead><tbody id="cLinks"></tbody></table></div>
    <button class="btn" id="cLadd" style="margin-top:8px">+ Atalho</button></section>

  <section class="card" id="c-devices"><h2>Dispositivos</h2><p class="note">Também os podes colocar e mover na casa 3D.</p><div class="scroll"><table class="tbl"><thead><tr><th>Nome</th><th>Tipo</th><th>IP</th><th>NVR · canal</th><th>Notas</th><th>No 3D</th><th></th></tr></thead><tbody id="cDevs"></tbody></table></div>
    <div class="row" style="margin-top:8px"><button class="btn" id="cDadd">+ Dispositivo</button><button class="btn" id="cDcopy">Copiar JSON</button></div></section>

  <section class="card" id="c-import"><h2>Importar posições</h2><p class="note">Na página antiga da maqueta, carrega em "Copiar posições (JSON)" e cola aqui. Dispositivos já existentes não são duplicados.</p>
    <textarea id="cImp" placeholder='[{"id":"…","type":"camera","name":"Câmara 1","x":3.2,"z":4.1}]'></textarea>
    <div class="row" style="margin-top:8px"><button class="btn pri" id="cImpBtn">Importar</button><span class="note" id="cImpMsg"></span></div></section>

  <section class="card" id="c-rooms"><h2>Divisões</h2><p class="note">Medidas em metros a partir do canto da casa junto à rua (x = largura, z = comprimento).</p><div class="scroll"><table class="tbl"><thead><tr><th>Nome</th><th>x</th><th>z</th><th>Largura</th><th>Comprimento</th><th></th></tr></thead><tbody id="cRooms"></tbody></table></div>
    <button class="btn" id="cRadd" style="margin-top:8px">+ Divisão</button></section>

  <section class="card" id="c-account"><h2>Conta</h2><div class="grid2">
    <div><label class="f" for="cPw1">Password atual</label><input type="password" id="cPw1" autocomplete="current-password"></div>
    <div><label class="f" for="cPw2">Nova password</label><input type="password" id="cPw2" autocomplete="new-password"></div></div>
    <div class="row" style="margin-top:12px"><button class="btn pri" id="cPwBtn">Mudar password</button><span class="note" id="cPwMsg"></span></div></section>`;

  const q = (x) => el.querySelector(x);
  // general
  q('#cTitle').value = s.title; q('#c3d').checked = s.show3d !== false;
  q('#cTitle').oninput = debounce((e) => { saveSettings({ title: e.target.value }); $('#title').textContent = e.target.value; document.title = e.target.value; }, 500);
  q('#c3d').onchange = (e) => set3d(e.target.checked);
  // weather
  q('#cLat').value = (s.weather || {}).lat || ''; q('#cLon').value = (s.weather || {}).lon || '';
  q('#cWsave').onclick = async () => {
    const [la, lo] = q('#cLat').value.includes(',') ? q('#cLat').value.split(',') : [q('#cLat').value, q('#cLon').value];
    q('#cLat').value = la.trim(); q('#cLon').value = (lo || '').trim();
    await saveSettings({ weather: { lat: q('#cLat').value, lon: q('#cLon').value } });
    await loadWeather(); q('#cWmsg').textContent = $('#weather').hidden ? 'Guardado (sem dados ainda)' : 'Guardado · ' + $('#weather').textContent;
  };
  // sonos
  q('#cSip').value = s.sonos.ip || ''; q('#cSname').value = s.sonos.name || ''; q('#cSbase').value = s.sonos.baseUrl || ''; q('#cSreg').value = s.sonos.region || '2311';
  const sonosPatch = () => ({ sonos: { ip: q('#cSip').value, name: q('#cSname').value, baseUrl: q('#cSbase').value, region: q('#cSreg').value } });
  q('#cSsave').onclick = async () => { await saveSettings(sonosPatch()); q('#cSmsg').textContent = 'Guardado'; refreshWidgets(['sonos']); };
  api('GET', '/api/media/status').then((r) => { q('#cYtv').textContent = 'yt-dlp: ' + (r.ytdlp || 'não instalado'); }).catch(() => {});
  q('#cYtup').onclick = async (e) => {
    e.target.disabled = true; q('#cYtv').textContent = 'yt-dlp: a atualizar…';
    try { const r = await api('POST', '/api/media/update'); q('#cYtv').textContent = 'yt-dlp: ' + r.ytdlp; } catch (x) { q('#cYtv').textContent = x.message; }
    e.target.disabled = false;
  };
  const savePls = debounce(() => api('PUT', '/api/playlists', S.playlists).then(() => refreshWidgets(['sonos'])).catch(toastErr), 400);
  const drawPls = () => {
    q('#cPls').innerHTML = S.playlists.map((p, i) => `<tr><td><input type="text" data-i="${i}"></td><td class="note">${p.kind === 'spotify' ? 'Spotify' : 'YouTube'}</td><td><a class="note" target="_blank" rel="noopener" href="${esc(p.url)}">abrir</a></td><td><button class="btn sm danger" data-del="${i}" aria-label="Apagar">✕</button></td></tr>`).join('') || '<tr><td colspan="4" class="empty">Adiciona playlists no widget Música.</td></tr>';
    q('#cPls').querySelectorAll('input').forEach((inp) => { inp.value = S.playlists[inp.dataset.i].name; inp.oninput = () => { S.playlists[inp.dataset.i].name = inp.value; savePls(); }; });
    q('#cPls').querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => { S.playlists.splice(+b.dataset.del, 1); savePls(); drawPls(); }));
  };
  drawPls();
  q('#cStest').onclick = async () => {
    await saveSettings(sonosPatch());
    q('#cSmsg').textContent = 'A testar…';
    try { const st = await api('GET', '/api/sonos/state'); q('#cSmsg').textContent = `OK · ${st.state} · volume ${st.volume}`; } catch (e) { q('#cSmsg').textContent = e.message; }
  };
  // portainer
  q('#cPurl').value = s.portainer.url || ''; q('#cPins').checked = s.portainer.insecure !== false;
  if (s.portainer.endpointId) q('#cPep').insertAdjacentHTML('beforeend', `<option value="${esc(s.portainer.endpointId)}" selected>ID ${esc(s.portainer.endpointId)}</option>`);
  const pSave = () => saveSettings({ portainer: { url: q('#cPurl').value, token: q('#cPtok').value, endpointId: q('#cPep').value, insecure: q('#cPins').checked } }).then(() => { q('#cPtok').value = ''; q('#cPtok').placeholder = 'guardada (deixa vazio para manter)'; });
  q('#cPsave').onclick = async () => { try { await pSave(); q('#cPmsg').textContent = 'Guardado'; refreshWidgets(['portainer']); } catch (e) { q('#cPmsg').textContent = e.message; } };
  q('#cPtest').onclick = async () => {
    q('#cPmsg').textContent = 'A testar…';
    try {
      await pSave();
      const eps = await api('GET', '/api/portainer/endpoints');
      const cur = q('#cPep').value;
      q('#cPep').innerHTML = '<option value="">Automático (o primeiro)</option>' + eps.map((e) => `<option value="${esc(e.id)}" ${String(e.id) === cur ? 'selected' : ''}>${esc(e.name)} (ID ${esc(e.id)})</option>`).join('');
      q('#cPmsg').textContent = `OK · ${eps.length} ambiente(s)`; refreshWidgets(['portainer']);
    } catch (e) { q('#cPmsg').textContent = e.message; }
  };
  q('#cPep').onchange = () => pSave().then(() => refreshWidgets(['portainer']));

  // links
  const drawLinks = () => {
    q('#cLinks').innerHTML = S.links.map((l, i) => `<tr><td><input type="text" data-i="${i}" data-k="name"></td><td><input type="url" data-i="${i}" data-k="url" placeholder="http://…"></td><td><button class="btn sm danger" data-del="${i}" aria-label="Apagar">✕</button></td></tr>`).join('') || '<tr><td colspan="3" class="empty">Sem atalhos.</td></tr>';
    q('#cLinks').querySelectorAll('input').forEach((inp) => { inp.value = S.links[inp.dataset.i][inp.dataset.k] || ''; inp.oninput = () => { S.links[inp.dataset.i][inp.dataset.k] = inp.value.trim(); saveLinks(); refreshWidgets(['links']); }; });
    q('#cLinks').querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => { S.links.splice(+b.dataset.del, 1); saveLinks(); drawLinks(); refreshWidgets(['links']); }));
  };
  q('#cLadd').onclick = () => { S.links.push({ id: uid(), name: 'Novo', url: '' }); saveLinks(); drawLinks(); refreshWidgets(['links']); };
  drawLinks();

  // devices
  const drawDevs = () => {
    const nvrs = S.devices.filter((d) => d.type === 'nvr');
    q('#cDevs').innerHTML = S.devices.map((d, i) => `<tr>
      <td><input type="text" data-i="${i}" data-k="name"></td>
      <td><select data-i="${i}" data-k="type">${typeOpts(d.type)}</select></td>
      <td><input type="text" data-i="${i}" data-k="ip" placeholder="—"></td>
      <td>${d.type === 'camera' ? `<div class="row" style="flex-wrap:nowrap"><select data-i="${i}" data-k="nvr"><option value="">—</option>${nvrs.map((n) => `<option value="${esc(n.id)}" ${n.id === d.nvr ? 'selected' : ''}>${esc(n.name)}</option>`).join('')}</select><input class="num" type="number" min="1" data-i="${i}" data-k="ch" placeholder="canal"></div>` : ''}</td>
      <td><input type="text" data-i="${i}" data-k="note"></td>
      <td class="note">${typeof d.x === 'number' ? (roomOf(d)?.name || 'sim') : '—'}</td>
      <td><button class="btn sm danger" data-del="${i}" aria-label="Apagar">✕</button></td></tr>`).join('') || '<tr><td colspan="7" class="empty">Sem dispositivos.</td></tr>';
    q('#cDevs').querySelectorAll('input,select').forEach((inp) => {
      const d = S.devices[inp.dataset.i], k = inp.dataset.k;
      if (inp.tagName === 'INPUT') inp.value = d[k] ?? '';
      const ev = inp.tagName === 'SELECT' ? 'onchange' : 'oninput';
      inp[ev] = () => { d[k] = inp.value.trim() || undefined; if (k === 'name' && !d.name) d.name = 'Sem nome'; devChanged(); if (k === 'type' || (k === 'name' && d.type === 'nvr')) drawDevs(); };
    });
    q('#cDevs').querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => {
      if (!b.dataset.c) { b.dataset.c = '1'; b.textContent = '?'; setTimeout(() => { b.dataset.c = ''; b.textContent = '✕'; }, 3000); return; }
      S.devices.splice(+b.dataset.del, 1); devChanged(); drawDevs();
    }));
  };
  q('#cDadd').onclick = () => { S.devices.push({ id: uid(), type: 'pc', name: 'Novo dispositivo' }); devChanged(); drawDevs(); };
  q('#cDcopy').onclick = async (e) => { try { await navigator.clipboard.writeText(JSON.stringify(S.devices, null, 1)); e.target.textContent = 'Copiado'; } catch { e.target.textContent = 'Não deu para copiar'; } setTimeout(() => (e.target.textContent = 'Copiar JSON'), 1800); };
  drawDevs();

  // import
  q('#cImpBtn').onclick = () => {
    const msg = q('#cImpMsg');
    try {
      let data = JSON.parse(q('#cImp').value);
      if (!Array.isArray(data)) data = data.devices || [];
      let added = 0;
      for (const d of data) {
        if (!d || !TYPES[d.type] || S.devices.some((x) => x.id === d.id)) continue;
        S.devices.push({ id: String(d.id || uid()), type: d.type, name: String(d.name || typeLabel(d.type)), x: Number(d.x), z: Number(d.z), rot: Number(d.rot) || 0, ip: d.ip || undefined, nvr: d.nvr || undefined, ch: d.ch || undefined, note: d.note || undefined });
        added++;
      }
      devChanged(); drawDevs(); msg.textContent = `${added} dispositivo(s) importado(s).`; q('#cImp').value = '';
    } catch (e) { msg.textContent = 'JSON inválido: ' + e.message; }
  };

  // rooms
  const drawRooms = () => {
    q('#cRooms').innerHTML = S.rooms.map((r, i) => `<tr><td><input type="text" data-i="${i}" data-k="name"></td>${['x', 'z', 'w', 'd'].map((k) => `<td><input class="num" type="number" step="0.1" data-i="${i}" data-k="${k}"></td>`).join('')}<td><button class="btn sm danger" data-del="${i}" aria-label="Apagar">✕</button></td></tr>`).join('');
    q('#cRooms').querySelectorAll('input').forEach((inp) => {
      const r = S.rooms[inp.dataset.i], k = inp.dataset.k; inp.value = r[k];
      inp.oninput = () => { if (k === 'name') r.name = inp.value; else { const v = parseFloat(inp.value); if (isNaN(v) || ((k === 'w' || k === 'd') && v <= 0)) return; r[k] = v; } saveRooms(); house.setRooms(S.rooms); refreshWidgets(['devices']); };
    });
    q('#cRooms').querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => { S.rooms.splice(+b.dataset.del, 1); saveRooms(); house.setRooms(S.rooms); drawRooms(); }));
  };
  q('#cRadd').onclick = () => { S.rooms.push({ id: uid(), name: 'Nova divisão', x: 12, z: 0, w: 3, d: 3 }); saveRooms(); house.setRooms(S.rooms); drawRooms(); };
  drawRooms();

  // account
  q('#cPwBtn').onclick = async () => {
    try { await api('POST', '/api/password', { current: q('#cPw1').value, next: q('#cPw2').value }); q('#cPwMsg').textContent = 'Password alterada'; q('#cPw1').value = q('#cPw2').value = ''; }
    catch (e) { q('#cPwMsg').textContent = e.message; }
  };
}

// ---------------- cameras: strip + Vigilância ----------------
function camTiles(list, big) {
  const now = new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
  return list.map((c) => {
    const n = S.devices.find((x) => x.id === c.nvr);
    const src = n ? `${n.name} · canal ${c.ch || '?'}` : (c.ip || 'sem ligação');
    return `<button class="tile" data-dev="${esc(c.id)}" title="${esc(src)}"><span class="tb">${big ? 'VÍDEO NA FASE 3' : 'SEM VÍDEO'}</span><span class="tc"><svg><use href="#i-cam"/></svg></span><span class="tn"><i class="dot ${n || c.ip ? 'ok' : ''}"></i>${esc(c.name)}</span><span class="tt">${now}</span></button>`;
  }).join('');
}
function bindTiles(root) { root.querySelectorAll('.tile').forEach((t) => (t.onclick = () => { showTab('painel'); if (house.getView() === 'exterior') setView('piso0'); house.select({ dev: t.dataset.dev }); openDevice(t.dataset.dev); })); }
function renderStrip() {
  const cams = S.devices.filter((d) => d.type === 'camera');
  const linked = cams.filter((c) => c.nvr || c.ip).length;
  $('#camPill').querySelector('span').textContent = `${linked}/${cams.length} câmaras ligadas`;
  $('#camPill').querySelector('.dot').className = 'dot ' + (cams.length && linked === cams.length ? 'ok' : '');
  $('#camSub').textContent = cams.length ? `${cams.length} câmara(s)` : 'Todas as câmaras';
  const el = $('#strip');
  el.innerHTML = cams.length ? camTiles(cams.slice(0, 6), false) : '<div class="empty-tile">Coloca as câmaras na casa 3D (Rés-do-chão → + Colocar) e aparecem aqui.</div>';
  bindTiles(el);
}
function renderVig() {
  const cams = S.devices.filter((d) => d.type === 'camera');
  $('#vigSub').textContent = cams.length ? `${cams.length} câmara(s) · o vídeo em direto chega na fase 3 (NVR Dahua via go2rtc)` : 'Ainda sem câmaras.';
  $('#camgrid').innerHTML = camTiles(cams, true);
  bindTiles($('#camgrid'));
}

// ---------------- notifications ----------------
const NCATS = [['', 'Tudo', 'i-bell'], ['casa', 'Casa', 'i-home'], ['camaras', 'Câmaras', 'i-cam'], ['musica', 'Música', 'i-sofa'], ['portainer', 'Portainer', 'i-gear'], ['sessao', 'Sessões', 'i-target']];
let ncat = '';
async function openNotif() {
  $('#notif').hidden = false;
  $('#nChips').innerHTML = NCATS.map(([k, t]) => `<button class="chip ${k === ncat ? 'on' : ''}" data-c="${k}">${t}</button>`).join('');
  $('#nChips').querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => { ncat = b.dataset.c; openNotif(); }));
  $('#nClose').focus();
  const list = $('#nList'); list.innerHTML = '<p class="empty">A carregar…</p>';
  try {
    const ev = await api('GET', '/api/events' + (ncat ? '?cat=' + ncat : ''));
    if (!ev.length) { list.innerHTML = '<p class="empty">Sem registos.</p>'; return; }
    let day = '', html = '';
    for (const e of ev) {
      const d = new Date(e.t), k = d.toDateString();
      if (k !== day) {
        day = k; const today = new Date().toDateString() === k;
        html += `<p class="nday">${today ? 'Hoje · ' : ''}${esc(d.toLocaleDateString('pt-PT', { weekday: 'long', day: 'numeric', month: 'long' }))}</p>`;
      }
      const icon = (NCATS.find((c) => c[0] === e.cat) || NCATS[0])[2];
      html += `<div class="nrow"><span class="ni"><svg><use href="#${icon}"/></svg></span><span><b>${esc(e.text)}</b>${e.user ? `<small>por ${esc(e.user)}</small>` : ''}</span><time>${d.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}</time></div>`;
    }
    list.innerHTML = html;
  } catch (e) { list.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}
const closeNotif = () => { $('#notif').hidden = true; };
$('#nClose').onclick = closeNotif;
$('#notif').onclick = (e) => { if (e.target.id === 'notif') closeNotif(); };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (!$('#notif').hidden) closeNotif(); else if (!drawer.hidden) closeDrawer(); } });

boot();
}
