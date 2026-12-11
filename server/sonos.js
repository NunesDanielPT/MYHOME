// Sonos control over UPnP (port 1400) with a fixed IP — no discovery needed,
// so it works from a Docker bridge network.
const { Sonos } = require('sonos');

let current = { ip: null, dev: null };
function device(ip) {
  if (!ip) throw Object.assign(new Error('Sonos IP not configured'), { status: 400 });
  if (current.ip !== ip) current = { ip, dev: new Sonos(ip) };
  return current.dev;
}

const decode = (s) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1]) : '';
};

const timeout = (p, ms = 5000) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(Object.assign(new Error('Sonos não respondeu'), { status: 504 })), ms))]);

async function state(ip) {
  const d = device(ip);
  const [track, playState, volume, muted] = await timeout(Promise.all([
    d.currentTrack().catch(() => null),
    d.getCurrentState().catch(() => 'unknown'),
    d.getVolume().catch(() => null),
    d.getMuted().catch(() => false)
  ]));
  if (!track && volume == null) throw Object.assign(new Error('Sem resposta da coluna'), { status: 502 });
  return {
    state: playState, // playing | paused | stopped | transitioning
    volume, muted,
    track: track ? {
      title: track.title || '', artist: track.artist || '', album: track.album || '',
      art: track.albumArtURI ? true : false,
      position: track.position || 0, duration: track.duration || 0
    } : null
  };
}

async function art(ip) {
  const t = await device(ip).currentTrack();
  return t && t.albumArtURI ? t.albumArtURI : null;
}

// Favorites ("My Sonos"): we read the raw DIDL so we keep r:resMD,
// which Sonos needs to start Spotify playlists, albums and radio.
async function favorites(ip) {
  const d = device(ip);
  const res = await timeout(d.contentDirectoryService().Browse({
    BrowseFlag: 'BrowseDirectChildren', Filter: '*', StartingIndex: '0',
    RequestedCount: '100', SortCriteria: '', ObjectID: 'FV:2'
  }));
  const xml = res.Result || '';
  const items = [];
  const re = /<item\b[\s\S]*?<\/item>/g;
  let m; let i = 0;
  while ((m = re.exec(xml))) {
    const it = m[0];
    let artUri = tag(it, 'upnp:albumArtURI');
    if (artUri && !/^https?:\/\//.test(artUri)) artUri = `http://${ip}:1400${artUri}`;
    items.push({
      index: i++,
      title: tag(it, 'dc:title'),
      uri: tag(it, 'res'),
      metadata: tag(it, 'r:resMD'),
      art: artUri,
      service: tag(it, 'r:description')
    });
  }
  return items;
}

async function playFavorite(ip, index) {
  const d = device(ip);
  const fav = (await favorites(ip))[index];
  if (!fav) throw Object.assign(new Error('Favorite not found'), { status: 404 });
  if (/^(x-rincon-cpcontainer|x-rincon-playlist|file:|x-file-cifs)/.test(fav.uri)) {
    // playlists / albums go through the queue
    await d.flush();
    await d.queue({ uri: fav.uri, metadata: fav.metadata });
    await d.selectQueue();
    await d.play();
  } else {
    // radio, streams, single tracks
    await d.setAVTransportURI({ uri: fav.uri, metadata: fav.metadata });
  }
  return { ok: true, title: fav.title };
}

async function command(ip, cmd, value) {
  const d = device(ip);
  switch (cmd) {
    case 'play': await d.play(); break;
    case 'pause': await d.pause(); break;
    case 'next': await d.next(); break;
    case 'previous': await d.previous(); break;
    case 'volume': await d.setVolume(Math.max(0, Math.min(100, Number(value) || 0))); break;
    case 'mute': await d.setMuted(!!value); break;
    default: throw Object.assign(new Error('Unknown command'), { status: 400 });
  }
  return { ok: true };
}

// Play any HTTP audio URL reachable by the speaker (used later for YouTube audio).
async function playUrl(ip, url, title = 'MYHOME') {
  return device(ip).setAVTransportURI({
    uri: url,
    metadata: `<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/"><item id="1" parentID="0" restricted="true"><dc:title>${title.replace(/[<>&]/g, '')}</dc:title><upnp:class>object.item.audioItem.musicTrack</upnp:class></item></DIDL-Lite>`
  });
}

module.exports = { state, art, favorites, playFavorite, command, playUrl };
