// Portainer API client. The API key never leaves the server.
const http = require('http');
const https = require('https');

function request(cfg, method, path, body) {
  if (!cfg.url || !cfg.token) {
    return Promise.reject(Object.assign(new Error('Portainer not configured'), { status: 400 }));
  }
  const u = new URL(path, cfg.url.replace(/\/+$/, '') + '/');
  const lib = u.protocol === 'https:' ? https : http;
  const data = body ? JSON.stringify(body) : null;
  return new Promise((resolve, reject) => {
    const req = lib.request(u, {
      method,
      headers: {
        'X-API-Key': cfg.token,
        ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {})
      },
      rejectUnauthorized: !cfg.insecure,
      timeout: 15000
    }, (res) => {
      let buf = '';
      res.on('data', (c) => (buf += c));
      res.on('end', () => {
        if (res.statusCode >= 400) {
          let msg = buf;
          try { msg = JSON.parse(buf).message || JSON.parse(buf).details || buf; } catch {}
          return reject(Object.assign(new Error(`Portainer ${res.statusCode}: ${String(msg).slice(0, 200)}`), { status: 502 }));
        }
        if (!buf) return resolve(null);
        try { resolve(JSON.parse(buf)); } catch { resolve(buf); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('Portainer timeout')));
    req.on('error', (e) => reject(Object.assign(e, { status: 502 })));
    if (data) req.write(data);
    req.end();
  });
}

async function endpoints(cfg) {
  const list = await request(cfg, 'GET', 'api/endpoints');
  return (list || []).map((e) => ({ id: e.Id, name: e.Name }));
}

async function endpointId(cfg) {
  if (cfg.endpointId) return cfg.endpointId;
  const list = await endpoints(cfg);
  if (!list.length) throw Object.assign(new Error('No Portainer environments'), { status: 502 });
  return list[0].id;
}

// Containers grouped by compose project (= Portainer stack).
async function containers(cfg) {
  const eid = await endpointId(cfg);
  const list = await request(cfg, 'GET', `api/endpoints/${eid}/docker/containers/json?all=1`);
  const groups = {};
  for (const c of list || []) {
    const stack = (c.Labels && c.Labels['com.docker.compose.project']) || '(sem stack)';
    (groups[stack] ||= []).push({
      id: c.Id,
      name: (c.Names && c.Names[0] || '').replace(/^\//, ''),
      image: c.Image,
      state: c.State, // running | exited | ...
      status: c.Status,
      ports: [...new Set((c.Ports || []).filter((p) => p.PublicPort).map((p) => p.PublicPort))]
    });
  }
  return Object.entries(groups)
    .map(([stack, items]) => ({ stack, items: items.sort((a, b) => a.name.localeCompare(b.name)) }))
    .sort((a, b) => a.stack.localeCompare(b.stack));
}

async function action(cfg, id, act) {
  if (!/^[a-f0-9]{12,64}$/.test(id)) throw Object.assign(new Error('Bad container id'), { status: 400 });
  const eid = await endpointId(cfg);
  if (['start', 'stop', 'restart'].includes(act)) {
    await request(cfg, 'POST', `api/endpoints/${eid}/docker/containers/${id}/${act}`);
  } else if (act === 'recreate') {
    // pulls the image again and recreates the container with the same config
    await request(cfg, 'POST', `api/docker/${eid}/containers/${id}/recreate`, { PullImage: true });
  } else {
    throw Object.assign(new Error('Unknown action'), { status: 400 });
  }
  return { ok: true };
}

module.exports = { endpoints, containers, action };
