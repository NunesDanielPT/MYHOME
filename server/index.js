const path = require('path');
const crypto = require('crypto');
const http = require('http');
const express = require('express');
const bcrypt = require('bcryptjs');
const store = require('./db');
const sonos = require('./sonos');
const portainer = require('./portainer');

const PORT = Number(process.env.PORT) || 8080;
const db = store.load();
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

// ---------- sessions (signed cookie, no extra deps) ----------
const COOKIE = 'myhome_session';
const MAX_AGE = 1000 * 60 * 60 * 24 * 30; // 30 days
const sign = (v) => crypto.createHmac('sha256', db.secret).update(v).digest('base64url');
function makeToken(username) {
  const payload = Buffer.from(JSON.stringify({ u: username, e: Date.now() + MAX_AGE })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}
function readToken(req) {
  const raw = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(COOKIE + '='));
  if (!raw) return null;
  const [payload, sig] = raw.slice(COOKIE.length + 1).split('.');
  if (!payload || !sig) return null;
  const good = sign(payload);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try {
    const p = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (p.e < Date.now() || !db.users.some((u) => u.username === p.u)) return null;
    return p.u;
  } catch { return null; }
}
function setCookie(req, res, value, maxAge) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAge / 1000)}${secure}`);
}
const auth = (req, res, next) => {
  const u = readToken(req);
  if (!u) return res.status(401).json({ error: 'Não autenticado' });
  req.user = u;
  next();
};

// simple brute-force brake: 8 failed logins per IP per 15 min
const fails = new Map();
const tooMany = (ip) => {
  const f = fails.get(ip);
  return f && f.n >= 8 && Date.now() - f.t < 15 * 60 * 1000;
};
const fail = (ip) => {
  const f = fails.get(ip);
  if (!f || Date.now() - f.t > 15 * 60 * 1000) fails.set(ip, { n: 1, t: Date.now() });
  else f.n++;
};

const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  res.status(e.status || 500).json({ error: e.message || 'Erro' });
});

// ---------- auth routes ----------
app.get('/api/me', (req, res) => {
  res.json({ setup: db.users.length === 0, user: readToken(req), title: db.settings.title });
});

app.post('/api/setup', wrap(async (req, res) => {
  if (db.users.length) return res.status(403).json({ error: 'Já existe um utilizador' });
  const { username, password } = req.body || {};
  if (!username || !password || password.length < 8) {
    return res.status(400).json({ error: 'Utilizador e password (mínimo 8 caracteres) obrigatórios' });
  }
  db.users.push({ username: String(username).trim(), hash: await bcrypt.hash(password, 12) });
  store.log('sessao', 'Conta criada', username.trim());
  setCookie(req, res, makeToken(username.trim()), MAX_AGE);
  res.json({ ok: true });
}));

app.post('/api/login', wrap(async (req, res) => {
  const ip = req.ip;
  if (tooMany(ip)) return res.status(429).json({ error: 'Demasiadas tentativas. Tenta daqui a 15 minutos.' });
  const { username, password } = req.body || {};
  const u = db.users.find((x) => x.username === String(username || '').trim());
  if (!u || !(await bcrypt.compare(String(password || ''), u.hash))) {
    fail(ip);
    store.log('sessao', `Tentativa de login falhada (${ip})`, String(username || '').slice(0, 40));
    return res.status(401).json({ error: 'Utilizador ou password errados' });
  }
  fails.delete(ip);
  store.log('sessao', 'Entrou no painel', u.username);
  setCookie(req, res, makeToken(u.username), MAX_AGE);
  res.json({ ok: true });
}));

app.post('/api/logout', (req, res) => { setCookie(req, res, '', 0); res.json({ ok: true }); });

app.post('/api/password', auth, wrap(async (req, res) => {
  const { current, next } = req.body || {};
  const u = db.users.find((x) => x.username === req.user);
  if (!(await bcrypt.compare(String(current || ''), u.hash))) return res.status(400).json({ error: 'Password atual errada' });
  if (!next || next.length < 8) return res.status(400).json({ error: 'A nova password precisa de 8 caracteres' });
  u.hash = await bcrypt.hash(next, 12);
  store.save();
  res.json({ ok: true });
}));

// ---------- app state ----------
function publicSettings() {
  const s = db.settings;
  return {
    ...s,
    portainer: { url: s.portainer.url, endpointId: s.portainer.endpointId, insecure: s.portainer.insecure, hasToken: !!s.portainer.token }
  };
}
app.get('/api/state', auth, (req, res) => {
  res.json({ settings: publicSettings(), rooms: db.rooms, devices: db.devices, links: db.links, widgets: db.widgets });
});

const arr = (v) => Array.isArray(v) ? v : null;
for (const key of ['rooms', 'devices', 'links', 'widgets']) {
  app.put(`/api/${key}`, auth, (req, res) => {
    const v = arr(req.body);
    if (!v) return res.status(400).json({ error: 'Esperava uma lista' });
    db[key] = v;
    store.save();
    res.json({ ok: true });
  });
}

app.put('/api/settings', auth, (req, res) => {
  const b = req.body || {};
  const s = db.settings;
  if (typeof b.title === 'string') s.title = b.title.slice(0, 60);
  if (typeof b.show3d === 'boolean') s.show3d = b.show3d;
  if (b.weather) { s.weather = { lat: String(b.weather.lat || '').trim(), lon: String(b.weather.lon || '').trim() }; wcache = null; }
  if (b.sonos) s.sonos = { ip: String(b.sonos.ip || '').trim(), name: String(b.sonos.name || 'Sonos').slice(0, 40) };
  if (b.portainer) {
    const p = b.portainer;
    s.portainer = {
      url: String(p.url || '').trim(),
      endpointId: String(p.endpointId || '').trim(),
      insecure: p.insecure !== false,
      // empty token in the request means "keep the stored one"
      token: p.token ? String(p.token).trim() : (p.clearToken ? '' : s.portainer.token)
    };
  }
  store.save();
  res.json({ ok: true, settings: publicSettings() });
});

// ---------- Sonos ----------
const sip = () => db.settings.sonos.ip;
app.get('/api/sonos/state', auth, wrap(async (req, res) => res.json(await sonos.state(sip()))));
app.get('/api/sonos/favorites', auth, wrap(async (req, res) => {
  const favs = await sonos.favorites(sip());
  res.json(favs.map(({ metadata, ...f }) => f));
}));
app.post('/api/sonos/favorite/:index', auth, wrap(async (req, res) => {
  const r = await sonos.playFavorite(sip(), Number(req.params.index));
  store.log('musica', `A tocar "${r.title}" na ${db.settings.sonos.name || 'Sonos'}`, req.user);
  res.json(r);
}));
const SONOS_TXT = { play: 'Música retomada', pause: 'Música em pausa', next: 'Faixa seguinte', previous: 'Faixa anterior' };
app.post('/api/sonos/:cmd', auth, wrap(async (req, res) => {
  const r = await sonos.command(sip(), req.params.cmd, (req.body || {}).value);
  if (SONOS_TXT[req.params.cmd]) store.log('musica', SONOS_TXT[req.params.cmd], req.user);
  else if (req.params.cmd === 'volume') store.log('musica', `Volume ${req.body.value}`, req.user);
  res.json(r);
}));

// album art proxy (only from the speaker itself, so it also works behind HTTPS)
function pipeImage(url, res) {
  http.get(url, { timeout: 8000 }, (r) => {
    if (r.statusCode !== 200) { r.resume(); return res.status(404).end(); }
    res.setHeader('Content-Type', r.headers['content-type'] || 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=300');
    r.pipe(res);
  }).on('error', () => res.status(404).end());
}
app.get('/api/sonos/art', auth, wrap(async (req, res) => {
  const ip = sip();
  let url = req.query.u ? String(req.query.u) : await sonos.art(ip);
  if (!url) return res.status(404).end();
  const u = new URL(url);
  if (u.hostname !== ip) return res.redirect(url); // external (e.g. Spotify CDN, https)
  pipeImage(u.toString(), res);
}));

// ---------- Portainer ----------
const pcfg = () => db.settings.portainer;
app.get('/api/portainer/endpoints', auth, wrap(async (req, res) => res.json(await portainer.endpoints(pcfg()))));
app.get('/api/portainer/containers', auth, wrap(async (req, res) => res.json(await portainer.containers(pcfg()))));
const PT_TXT = { start: 'arrancou', stop: 'parou', restart: 'reiniciou', recreate: 'pull + recriado' };
app.post('/api/portainer/containers/:id/:action', auth, wrap(async (req, res) => {
  const name = String((req.body || {}).name || req.params.id.slice(0, 12)).slice(0, 60);
  try {
    const r = await portainer.action(pcfg(), req.params.id, req.params.action);
    store.log('portainer', `${name} ${PT_TXT[req.params.action] || req.params.action}`, req.user);
    res.json(r);
  } catch (e) {
    store.log('portainer', `${name}: falhou (${req.params.action}) — ${e.message}`, req.user);
    throw e;
  }
}));

// ---------- activity log ----------
app.get('/api/events', auth, (req, res) => {
  const cat = req.query.cat;
  res.json(db.events.filter((e) => !cat || e.cat === cat).slice(0, 300));
});
app.post('/api/events', auth, (req, res) => { // client-side events (devices moved, etc.)
  const { cat, text } = req.body || {};
  if (['casa', 'camaras'].includes(cat) && text) store.log(cat, text, req.user);
  res.json({ ok: true });
});

// ---------- weather (open-meteo, no key) ----------
let wcache = null;
app.get('/api/weather', auth, wrap(async (req, res) => {
  const { lat, lon } = db.settings.weather || {};
  if (!lat || !lon) return res.json(null);
  if (wcache && Date.now() - wcache.t < 10 * 60 * 1000) return res.json(wcache.v);
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&current=temperature_2m,weather_code,is_day&timezone=auto`);
  if (!r.ok) throw Object.assign(new Error('Meteorologia indisponível'), { status: 502 });
  const j = await r.json();
  const v = { temp: Math.round(j.current.temperature_2m), code: j.current.weather_code, day: !!j.current.is_day };
  wcache = { t: Date.now(), v };
  res.json(v);
}));

// ---------- static ----------
app.use(express.static(path.join(__dirname, '..', 'web'), { index: 'index.html' }));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

app.listen(PORT, () => console.log(`MYHOME on :${PORT}`));
