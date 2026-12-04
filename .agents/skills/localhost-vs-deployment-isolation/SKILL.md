---
name: localhost-vs-deployment-isolation
description: >-
  Enforces strict code, runtime, and RAM separation between the 6-10 GB localhost
  System-RAM compute worker (local-engine) and the 512 MB cloud deployment
  (server + client/master/admin web apps). Load whenever modifying scraping
  execution, RAM budgets, dev.js launchers, or server uplink ingestion endpoints.
---

# Localhost vs Deployment Isolation Guide

Always keep **local PC compute** and **cloud deployment** strictly separated so neither code path confuses or destabilizes the other.

## Architecture Boundary Rules

1. **Deployment Code (`server/`, `client/`, `master/`, `admin/`)**
   - Designed for **512 MB container safety** (Railway `api.scraper.co.in`, `MEMORY_LIMIT_MB=512`).
   - **MUST NEVER import anything from `local-engine/`** (`tests/local_compute_uplink.test.js` verifies this invariant).
   - **MUST NEVER assume 6–10 GB heap, local Chrome extensions, or persistent container memory.**
   - When receiving leads scraped on a user's PC, accept ONLY compact normalized lead batches (`<= 100` leads/call) + folder progress via lightweight routes (`server/src/routes/localUplinkRoutes.js`: `POST /api/local-uplink/session-start`, `POST /api/local-uplink/leads`).

2. **Localhost Compute Code (`local-engine/` + `scripts/start-local-engine.js` + `dev.js`)**
   - Uses **6 GB to 10 GB of PC System RAM** (`--max-old-space-size=6144..10240`, `local-engine/hardwareProfile.js`) depending on `os.totalmem()` and `os.freemem()`.
   - Runs as an independent localhost worker (`http://127.0.0.1:5055`) paired with the local Python TLS Keep-Alive sidecar (`http://127.0.0.1:5003`).
   - Uses pre-warmed bundled 11-country zone atlases (`server/data/atlas/*.json.gz` + `zones_topology.sqlite`) via `local-engine/zoneRunner.js`.
   - Streams **ONLY final clean, deduplicated leads** to the target server (`local-engine/leadUplink.js`), emptying RAM buffers immediately on `HTTP 200` ACK without duplicating outbox caches.
   - Displays live localhost memory telemetry (`RSS MB / X GB`) cleanly in UI (`shared/cockpit/ZoneActivityHud.jsx`).

3. **Localhost Auto-Resume Invariant**
   - Restarting localhost (`node dev.js` / Ctrl+C / `SIGTERM`) must NEVER strand an interrupted scrape or overwrite it with a fresh empty run.
   - `server/server.js` flushes `completedZones` + `completedZoneIndices` with `stopReason: 'server_restarted'` on exit and calls `autoResumeInterruptedOnBoot()` on localhost startup.
   - `server/src/orchestrator.js` automatically attaches interrupted matching folders (`findInterruptedMatchingFolder`) on localhost instead of starting from zone `0`, while UI hooks (`useSweepStream.js`, `useMasterStream.js`) latch onto live resumed sessions automatically.

4. **Frontend Connection Bridge (`shared/api/localEngineBridge.js`)**
   - Live deployed websites (`scraper.co.in`, `master.scraper.co.in`, `admin.scraper.co.in`) always work independently against `api.scraper.co.in`.
   - Local compute bridging (`127.0.0.1:5055`) is cleanly isolated inside `shared/api/localEngineBridge.js` so web builds contain zero localhost-only server logic.

## Verification Checklist After Any Change
1. Confirm zero `local-engine` imports exist inside `server/`.
2. Verify `local-engine` health (`http://127.0.0.1:5055/health`) reports `6–10 GB` heap profile on localhost.
3. Run `node scripts/check-lines.mjs`, `node scripts/check-parity.mjs`, Vite builds (`client`, `master`, `admin`), and all CI tests including `tests/local_compute_uplink.test.js` & `tests/instant_zones_atlas_dispatch.test.js`.
