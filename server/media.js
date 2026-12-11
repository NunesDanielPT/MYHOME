// Saved playlists for the Sonos: Spotify links (played by the speaker's own Spotify account)
// and YouTube links (audio extracted with yt-dlp, transcoded to MP3 and streamed by this server).
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const YTDLP = process.env.YTDLP || 'yt-dlp';
const YT_ARGS = ['--js-runtimes', 'node', '--no-warnings', '--no-playlist'];

// ---------- link parsing ----------
function parseLink(raw) {
  const s = String(raw || '').trim();
  let m = s.match(/^spotify:(playlist|album|track|artist):([A-Za-z0-9]+)/);
  if (!m) m = s.match(/open\.spotify\.com\/(?:intl-[a-z]+\/)?(playlist|album|track|artist)\/([A-Za-z0-9]+)/);
  if (m) return { kind: 'spotify', type: m[1], id: m[2], uri: m[1] === 'artist' ? `spotify:artistTopTracks:${m[2]}` : `spotify:${m[1]}:${m[2]}` };
  if (/(youtube\.com|youtu\.be|music\.youtube\.com)\//.test(s)) {
    const list = s.match(/[?&]list=([\w-]+)/);
    const vid = s.match(/(?:v=|youtu\.be\/|shorts\/)([\w-]{11})/);
    return { kind: 'youtube', type: list ? 'playlist' : 'video', url: s, list: list && list[1], vid: vid && vid[1] };
  }
  return null;
}

// ---------- yt-dlp ----------
function run(cmd, args, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args);
    let out = '', err = '';
    const t = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => { clearTimeout(t); reject(Object.assign(new Error(e.code === 'ENOENT' ? 'yt-dlp não está instalado' : e.message), { status: 500 })); });
    p.on('close', (code) => { clearTimeout(t); code === 0 ? resolve(out) : reject(Object.assign(new Error((err.trim().split('\n').pop() || 'yt-dlp falhou').slice(0, 300)), { status: 502 })); });
  });
}

// Returns { title, entries: [{ id, title }] } for a video or a playlist (max 100 entries).
async function ytInfo(link) {
  const url = link.type === 'playlist' ? `https://www.youtube.com/playlist?list=${link.list}` : `https://www.youtube.com/watch?v=${link.vid}`;
  const args = ['--js-runtimes', 'node', '--no-warnings', '--flat-playlist', '--playlist-end', '100', '-J', url];
  const j = JSON.parse(await run(YTDLP, args, 90000));
  const entries = j._type === 'playlist'
    ? (j.entries || []).filter((e) => e && e.id && e.id.length === 11).map((e) => ({ id: e.id, title: e.title || e.id }))
    : [{ id: j.id, title: j.title }];
  return { title: j.title || entries[0]?.title || 'YouTube', entries };
}

// ---------- MP3 stream with a small disk cache ----------
const CACHE = path.join(process.env.DATA_DIR || path.join(__dirname, '..', 'data'), 'cache', 'yt');
const MAX_CACHE_FILES = 300;
const inflight = new Map();

function pruneCache() {
  try {
    const files = fs.readdirSync(CACHE).filter((f) => f.endsWith('.mp3')).map((f) => ({ f, t: fs.statSync(path.join(CACHE, f)).atimeMs }));
    if (files.length <= MAX_CACHE_FILES) return;
    files.sort((a, b) => a.t - b.t).slice(0, files.length - MAX_CACHE_FILES).forEach(({ f }) => fs.rmSync(path.join(CACHE, f), { force: true }));
  } catch {}
}

function streamYouTube(id, req, res) {
  fs.mkdirSync(CACHE, { recursive: true });
  const file = path.join(CACHE, id + '.mp3');
  if (fs.existsSync(file)) return res.sendFile(file, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } });
  res.setHeader('Content-Type', 'audio/mpeg');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'HEAD') return res.end();

  // yt-dlp -> stdout -> ffmpeg (mp3 192k) -> HTTP response (+ cache file)
  const yt = spawn(YTDLP, [...YT_ARGS, '-f', 'bestaudio/best', '-o', '-', '--quiet', `https://www.youtube.com/watch?v=${id}`]);
  const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-vn', '-c:a', 'libmp3lame', '-b:a', '192k', '-f', 'mp3', 'pipe:1']);
  yt.stdout.pipe(ff.stdin);
  yt.stdout.on('error', () => {}); ff.stdin.on('error', () => {});
  let ytErr = '';
  yt.stderr.on('data', (d) => (ytErr += d));
  const tmp = file + '.' + process.pid + '.' + Date.now() + '.part';
  const cacheOut = inflight.has(id) ? null : fs.createWriteStream(tmp);
  if (cacheOut) inflight.set(id, true);
  ff.stdout.on('data', (chunk) => { res.write(chunk); if (cacheOut) cacheOut.write(chunk); });
  ff.on('close', (code) => {
    res.end();
    if (!cacheOut) return;
    cacheOut.end(() => {
      inflight.delete(id);
      if (code === 0 && fs.statSync(tmp).size > 10000) { fs.renameSync(tmp, file); pruneCache(); }
      else { fs.rmSync(tmp, { force: true }); if (ytErr) console.error(`[yt ${id}]`, ytErr.trim().split('\n').pop()); }
    });
  });
  const stop = () => { yt.kill('SIGKILL'); ff.kill('SIGKILL'); };
  res.on('close', () => { if (!res.writableFinished) stop(); });
  yt.on('error', () => { stop(); if (!res.headersSent) res.status(500); res.end(); });
  ff.on('error', () => { stop(); res.end(); });
}

// signed stream URLs so the speaker can fetch them without a login cookie
const streamSig = (secret, id) => crypto.createHmac('sha256', secret).update('yt:' + id).digest('base64url').slice(0, 22);

async function ytdlpVersion() {
  try { return (await run(YTDLP, ['--version'], 15000)).trim(); } catch (e) { return null; }
}

module.exports = { parseLink, ytInfo, streamYouTube, streamSig, ytdlpVersion };
