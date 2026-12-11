# MYHOME

Self-hosted home control panel ("Casa Nunes"): a 3D model of the house with every device placed where it really is, next to a board of movable widgets — Sonos, Portainer, devices, cameras and shortcuts.

## Features (v0.2)

- **Login** — first visit creates the user; password hashed with bcrypt, signed session cookie, brute-force brake.
- **3D house** (Three.js) — ground floor from a hand sketch, scaled with the satellite view and rotated to north. Click rooms and devices; place and move devices on the floor. Can be hidden: everything is also available in widgets.
- **Widgets** (GridStack) — add, remove, drag and resize; layout saved on the server.
  - **Music (Sonos)** — now playing with cover art, play/pause/next/previous, volume, and Sonos Favorites (Spotify playlists, radios…) one click away.
  - **Portainer** — containers grouped by stack, with start / stop / restart / pull + recreate and links to published ports. The API key stays on the server.
  - **Devices** — grouped by room, with details and quick links.
  - **Cameras** — Dahua cameras linked to the NVR by channel (live view comes in phase 3).
  - **Shortcuts** — your own links.
- **Settings tab** — panel name, Sonos IP, Portainer URL/key/environment, shortcuts, devices table, rooms (sizes in metres), JSON import of positions from the first prototype, password change.

All data lives in one JSON file in the `myhome-data` Docker volume.

## Deploy (Portainer on ubuntusv2026)

Stacks → Add stack → **Repository**
- Repository URL: `https://github.com/NunesDanielPT/myhome`
- Reference: `refs/heads/main`
- Compose path: `docker-compose.yml`
- Optional env var `MYHOME_PORT` (default `8097`).

Open `http://<server>:8097` and create the user. Turn on GitOps updates (or use *Pull and redeploy*) to get new versions.

### Portainer widget
Create an API key in Portainer → My account → Access tokens, then fill it in Settings. If MYHOME and Portainer share the `networksv2026` network you can use `http://portainer:9000`; otherwise use the server IP (`https://<ip>:9443`, keep "accept self-signed" on).

### Sonos widget
Give the speaker a fixed IP (DHCP reservation). Playlists from Spotify show up in the widget once you add them to **Sonos Favorites** in the Sonos app.

## Roadmap

- **Phase 3 — CCTV**: Dahua NVR streams (RTSP, NVR IP + channel) through go2rtc; live view from the camera panel and widget.
- **Spotify** — search and play directly (Spotify Web API + Spotify Connect to the Sonos).
- **YouTube → Sonos** — paste a link, the server extracts the audio (yt-dlp) and streams it to the speaker (`sonos.playUrl` is already in place).
- Device status (online/offline), Uptime Kuma / Beszel widgets.

## Development

```bash
npm install
DATA_DIR=./data PORT=8080 npm start
```

```
server/index.js      Express API: auth, state, Sonos, Portainer
server/db.js         JSON store + default rooms/widgets
server/sonos.js      Sonos UPnP control (fixed IP)
server/portainer.js  Portainer API client
web/index.html       app shell (login, panel, settings)
web/app.js           widgets, drawer, settings
web/house3d.js       Three.js house model
```
