// Tiny JSON-file store. Everything lives in DATA_DIR/db.json (a Docker volume).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'db.json');

const uid = () => crypto.randomBytes(5).toString('hex');

// Default ground-floor layout (metres), estimated from the sketch + satellite view.
const DEFAULT_ROOMS = [
  { id: 'q1', name: 'Quarto 1', x: 0, z: 0, w: 7, d: 5.5 },
  { id: 'sala', name: 'Sala', x: 0, z: 5.5, w: 2.6, d: 9 },
  { id: 'q2', name: 'Quarto 2', x: 2.6, z: 5.5, w: 3.2, d: 5 },
  { id: 'esc', name: 'Escadas', x: 5.8, z: 5.5, w: 1.6, d: 5, stairs: true },
  { id: 'wc', name: 'WC', x: 7.4, z: 5.5, w: 2.2, d: 2.2 },
  { id: 'serv', name: 'Serviço', x: 7.4, z: 7.7, w: 2.2, d: 2.8 },
  { id: 'corr', name: 'Corredor', x: 2.6, z: 10.5, w: 4.8, d: 4 },
  { id: 'hall', name: 'Hall', x: 7.4, z: 10.5, w: 2.2, d: 4 },
  { id: 'coz', name: 'Cozinha', x: 0, z: 14.5, w: 6.4, d: 5.5 },
  { id: 'div', name: 'Divisão sem nome', x: 0, z: 20, w: 6.4, d: 6 }
];

const DEFAULT_WIDGETS = [
  { id: 'w-sonos', type: 'sonos', x: 0, y: 0, w: 12, h: 7 },
  { id: 'w-portainer', type: 'portainer', x: 0, y: 7, w: 12, h: 5 },
  { id: 'w-devices', type: 'devices', x: 0, y: 12, w: 12, h: 4 },
  { id: 'w-links', type: 'links', x: 0, y: 16, w: 12, h: 2 }
];

function fresh() {
  return {
    version: 1,
    secret: crypto.randomBytes(32).toString('hex'),
    users: [],
    settings: {
      title: 'Casa Nunes',
      show3d: true,
      sonos: { ip: '192.168.0.99', name: 'Sonos', baseUrl: '', region: '2311' },
      portainer: { url: '', token: '', endpointId: '', insecure: true },
      weather: { lat: '', lon: '' }
    },
    events: [],
    rooms: DEFAULT_ROOMS,
    devices: [],
    playlists: [],
    links: [],
    widgets: DEFAULT_WIDGETS
  };
}

let db;
function load() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(FILE)) {
    db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    const base = fresh();
    for (const k of Object.keys(base)) if (db[k] === undefined) db[k] = base[k];
    db.settings = { ...base.settings, ...db.settings };
  } else {
    db = fresh();
    save();
  }
  return db;
}

let timer = null;
function save() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, FILE);
  }, 50);
}

// activity log shown in "Notificações" (newest first, capped)
function log(cat, text, user) {
  db.events.unshift({ t: Date.now(), cat, text: String(text).slice(0, 200), user: user || null });
  if (db.events.length > 500) db.events.length = 500;
  save();
}

module.exports = { load, save, log, get: () => db, uid };
