# MYHOME

A self-hosted home control page: a 3D model of the house with every device placed where it really is (Dahua CCTV cameras, NVR, router, switch, server, NAS, PCs), plus a widgets area with shortcuts and actions for the services running at home.

## Status

**Phase 1 — 3D house prototype (done, static page)**

- Ground floor modelled from a hand sketch, scaled with the Google Maps satellite view (10 m scale bar) and rotated to match north.
- Click a room to see its approximate size and the devices inside it.
- Place devices on the floor plan: camera, NVR, router, switch, server (`ubuntusv2026`), NAS, PC.
- Each device has an editable name, IP, notes; cameras can be linked to an NVR channel instead of an IP, and have a direction slider with a field-of-view cone.
- Device positions are saved in the browser (`localStorage`, key `casa3d.devices.v1`) and can be exported as JSON.
- Optional translucent volume for the first floor.

Room sizes are estimates and still need confirming.

## Roadmap

**Phase 2 — backend (Node) on `ubuntusv2026`**
- Store devices and layout server-side (import the JSON exported from phase 1).
- Portainer API integration: list endpoints, stacks and containers; restart / pull / recreate actions. The Portainer token stays on the server and never reaches the browser.
- Login; reachable only through the home VPN.

**Phase 3 — CCTV**
- Pull the Dahua NVR streams over RTSP (NVR IP + channel) and serve them to the browser through go2rtc (WebRTC / MSE, low latency).
- Live view from the camera panel in the 3D model; recordings shortcut.
- Keep the cameras/NVR without internet access.

**Phase 4 — widgets dashboard**
- Cards per machine (e.g. `UBUNTUSV2026 → Portainer → stacks → containers`) with actions and links to each service.
- Status from Uptime Kuma / Beszel if installed.

## Run

The page is a single static file in `web/` (Three.js is loaded from jsDelivr).

Locally: open `web/index.html` through any static server, e.g.

```bash
# any machine
npx serve web
```

On the server, as a Portainer stack (Repository → this repo, compose path `docker-compose.yml`), or by hand:

```bash
# ubuntusv2026
docker compose up -d --build
```

It serves on port `8097` by default (set the `MYHOME_PORT` environment variable in the stack to change it) and joins the external Docker network `networksv2026`.

## Layout

```
web/index.html       3D house prototype (phase 1)
Dockerfile           nginx image serving web/
docker-compose.yml   stack for ubuntusv2026 (network networksv2026)
```
