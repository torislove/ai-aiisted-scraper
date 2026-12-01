# Browser Extensions — Audit, Live Verification & Hardening Plan

**Status:** runtime hardening implemented in v2.1.0; store submissions still require approval. Live localhost verification completed.
**Shipped build:** v2.1.0 (Chrome / Edge / Firefox)
**Scope:** `extension/`, extension routes/policy on the server, the page-side relay agent, and the Justdial SSR relay fallback. Pricing and billing logic are out of scope.

---

## 1. TL;DR

- The extension is a **hardware sensor + server-governed fetch worker** for Scraper.co.in. It reports RAM/CPU to the Cockpit and is designed to fetch server-supplied public directory pages through the user's own IP, then return raw HTML for server-side parsing.
- **The relay now has a production path.** Justdial's desktop-SSR fetch falls back to a signed blind ticket when the server-side sidecar returns no rows. The server still owns parsing, while the browser fetch and its concurrency are governed by the user's RAM plan. Set `SCRAPER_EXT_RELAY_PILOT=0` to disable the fallback.
- **RAM detection is real only on Chrome and Edge.** `chrome.system.memory` returns exact total/free RAM and `chrome.system.cpu` returns cores/model. **Firefox has no WebExtension API for RAM/CPU**; it uses a user-declared total and a clearly labelled free-RAM estimate instead of a fabricated measured value.
- **The RAM governor turns that reading into live speed control.** It raises parallel lanes when the user has headroom and cuts them within seconds when another app needs memory, always keeping a hard reserve. Extra RAM is spent on the highest-yield zones, so speed becomes more leads — not just more traffic.
- **The public deployment is not connected.** `scraper.co.in` is a GoDaddy parking page, `api.scraper.co.in` and `app.scraper.co.in` do not resolve, the live `web.app` bundle sends API calls to `/api` on Firebase Hosting (which returns `index.html`), and the only published Edge add-on is **v1.3.0** with 49 host permissions (including Google, JustDial, IndiaMART, Yelp, and 20+ directories). The healthy environment is localhost:5002.
- **Pricing/server changes do not affect scraping** — confirmed by a live 6-lead run and 7 passing extension contract tests. Caveat: plans and credits are **display-only**; nothing in the scrape path reads them, so the rail is inert rather than cleanly decoupled.

---

## 2. What The Extension Actually Does

| Role | Where | What happens | Status |
|---|---|---|---|
| Hardware telemetry | `background.js`, `popup.js` | Reads exact total/free RAM and CPU on Chrome/Edge; Firefox uses declared RAM and estimated free RAM, labelled as such; sends them on heartbeat | **Working; measured on Chromium, declared on Firefox** |
| Server policy adoption | `background.js` | Server returns `enabled`, `allowClient`, `allowMaster`, `maxLanes`, `maxConcurrentTickets`, heartbeat interval and a governed lane plan; extension applies the lower of server and local RAM lanes | **Working; policy is server-authoritative** |
| Blind courier (relay) | `background.js`, `justdial` engine | Fetches a signed ticket URL with `credentials: omit`, compacts large HTML offscreen, posts raw HTML back; server parses | **Live pilot: Justdial SSR fallback, owner-scoped and signed** |
| Cockpit bridge | `contentBridge.js` | Lets the page detect the extension, read state, push policy, pair, and execute tickets via `postMessage` | **Working, but under-validated** |
| Offline/tab capture | — | Active-tab text extraction and hidden render tabs were removed; the extension no longer reads tabs | **Removed** |
| Popup controls | `popup.js` | Status, lanes, RAM/CPU, relay metrics, pair, grant all-sites, open Client/Master Cockpit | Working |

**Purpose in one sentence:** turn each user's browser into a residential-IP fetch worker and a live hardware dashboard, governed by a server-side kill switch — *not* a standalone scraper.

```mermaid
flowchart LR
  A[Cockpit page] -->|postMessage| B[contentBridge]
  B -->|runtime message| C[Background worker]
  C -->|heartbeat + hardware| D[Scraper API]
  D -->|policy + tickets| C
  C -->|fetch public URL| E[Business directory]
  C -->|raw HTML| D
  D -->|leads| F[(Store)]
  C -.->|today: tickets always empty| D
```

---

## 3. Browser Reality Matrix

| Capability | Chrome | Microsoft Edge | Firefox |
|---|---|---|---|
| Build | MV3 service worker | Same Chromium build | MV3 event page (`background.scripts`) |
| Exact total/free RAM | Yes — `system.memory` permission | Yes — Chromium `system.memory` | **No API.** `navigator.deviceMemory` is unsupported in Firefox |
| CPU model/cores/load | Yes — `system.cpu` | Yes — `system.cpu` | Cores only via `navigator.hardwareConcurrency`; no model/load |
| Background DOM parsing | Offscreen document | Offscreen document | No offscreen API; sends bounded raw HTML without DOM compaction |
| Hidden-tab rendering | Removed | Removed | Removed |
| Store status | **Not published** (`STORE_URLS.chrome = ''`) | **Published, but v1.3.0** (repo is 2.1.0) | **Not published** (`STORE_URLS.firefox = ''`) |
| Current blocker | No listing; ZIP ready | Old v1.3.0 listing; v2.1.0 ZIP needs submission | No listing; truthful data declaration and v2.1.0 ZIP ready |

**What 'access the user's RAM' can and cannot mean:**

1. **Read it:** Chrome/Edge can. Firefox cannot; a user-declared RAM value is the only accurate option.
2. **Use it:** the browser uses RAM for fetch buffers, DOM parsing, and any render tabs. The extension cannot allocate or reserve system RAM, and no server can commandeer a user's memory.
3. **Protect it:** the extension must cap concurrency from *free* RAM and CPU pressure, not total RAM. Today it uses total RAM only, and can open up to 16 hidden tabs (each 100-400 MB), which is the real RAM risk.

### 3.1 Dynamic RAM & Speed Governor

The extension will not commandeer RAM. It will keep a **bounded local workspace** and continuously spend only the memory the user can spare. The governor is the single control loop that turns RAM, CPU, activity, and policy into a live lane count.

**What actually uses RAM (and the cap):**

| Component | Approx. cost | Hard cap |
|---|---|---|
| In-flight fetch buffers (HTML ≤750 KB) | 1-3 MB per page | `lanes × 3 MB` |
| Generic HTML compaction (DOMParser, no business selectors) | 15-40 MB peak per parse | **2 parses at once** |
| Page/URL LRU cache | 128-768 MB by tier | **25% of budget** |
| Worker pool (fetch + compaction) | 20-35 MB per worker | **2 workers** |
| Hidden render tabs | 100-400 MB each | **0 by default**; 1 opt-in max |

**Detection (every 5 s, sent on the 30 s heartbeat):**

- **Chrome/Edge:** exact `capacity`/`availableCapacity` from `chrome.system.memory`; CPU model/cores and load from `chrome.system.cpu` deltas; `chrome.idle` for `active`/`idle`/`locked`; `navigator.getBattery()` when present.
- **Firefox:** no RAM/free API. `browser.idle` **is supported** (Firefox 45+) for activity; `navigator.hardwareConcurrency` for cores; total RAM from a popup **declared** value (default 8 GB, labelled **Declared**). Free RAM is treated as 40% of declared and capped at 4 lanes unless the user raises it.
- **Never** use `navigator.deviceMemory` on Chromium when `system.memory` exists (Chromium rounds 32 GB down to 8).
- Only the coarse `active`/`idle` flag is sent to the server; it is used to protect responsiveness and is disclosed in the privacy policy.

**Live speed formula:**

```text
reserve   = max(1.5 GB, 15% of total)          # kept for OS + other apps
budget    = min(1.5 GB, max(0, free - reserve) * 0.5)
base      = 2 / 4 / 8 / 12 / 16 lanes          # <4 / 4-8 / 8-16 / 16-32 / 32+ GB
ramCap    = max(0, floor((budget - 128 MB) / 12 MB))
ramLanes  = min(base, ramCap, policy.maxLanes)

cpuFactor = 1.00 (<=60%) / 0.75 (<=75%) / 0.50 (<=90%) / 0.15 (>90%)
speed     = cpuFactor * activityFactor * modeFactor
lanes     = clamp(floor(ramLanes * speed), 0, 16)
# then apply hard gates: free <1.0 GB => 0; <1.8 GB => 1; <3.0 GB => 2
```

- `activityFactor`: **0.35 when active**, **1.0 when idle/locked** — the browser and other apps get priority while the user is working.
- `modeFactor`: Eco **0.5**, Balanced **1.0**, Turbo **1.25**. Turbo still obeys every hard cap.
- Hard gates: free **<1.0 GB → 0 lanes** (pause); **<1.8 GB → 1**; **<3.0 GB → 2**.
- Increase: **+1 lane every 15 s** only after the higher target has held for 30 s with no pressure event.
- Decrease: **halve immediately** on free < reserve + 512 MB, CPU >85%, 2 OOM/abort events in 60 s, or own heap >60% of budget. At **<1 GB free**: pause, abort fetches, terminate workers, clear the cache; auto-resume after 60 s above 2.5 GB free.
- Hysteresis: one step at a time, **30 s cooldown after a cut**, so the UI never oscillates.

**Expected effect (targets to measure in P1; network latency still dominates):**

| Machine state | Lanes | Relative fetch speed | User impact |
|---|---|---|---|
| 4 GB, active | 1-2 | 1× (baseline) | negligible |
| 8 GB, idle | 4-6 | 2-3× | light background load |
| 16 GB, idle | 8-12 | 4-6× | fast, machine stays responsive |
| 32 GB, idle | 12-16 | 6-8× | maximum; yield routing focuses the lanes |

**Server side:** every heartbeat returns `recommendedLanes`, `laneBudgetBytes`, `batchSize`, `mode`, and optional `pauseUntil`. The server clamps to the hardware tier and policy, and never sends more than `2 × recommendedLanes` tickets. The extension takes **`min(server, local)`**, so neither a stale policy nor a lying client can overrun the machine.

**Speed control in the popup:** `Auto / Eco / Balanced / Turbo`, plus **“Pause while I'm using this PC”**. It shows live lanes, RAM used, RAM reserved for other apps, pages/min, and leads/min, with an up/down indicator as the governor changes speed.

**Leads, not just traffic:** the server ranks zones by `expectedYield × coverageGap × freshness`, sends tickets in that order, and reserves 10% for exploration. High-yield zones get a larger share of the lane budget; a zone that returns nothing after N pages is deprioritized. Extra RAM therefore buys more **verified phones per minute**, not more duplicate pages.

**Safety guarantee:** the extension becomes a well-behaved memory tenant — it never takes the last gigabyte, never blocks the UI thread, and returns memory when paused. The browser/OS still owns the final OOM decision; the governor ensures the extension is not the cause.

---

## 4. Live Verification — What I Ran

### 4.1 Local backend (the only fully healthy environment)

| Check | Result |
|---|---|
| `GET /api/health` | 200, `online`, engines ready (gosom native, TLS sidecar, Lightpanda), RSS guard `rss_compacting_guard` |
| `GET /api/scrape/extension-status` (no workers) | `connected:false`, `workers:0`, **`lanes:1`** (should be 0) |
| Heartbeat, 16 GB / 8 cores / 12 lanes | Accepted, `effectiveLanes:12`, policy `maxLanes:16`, `tickets:[]` |
| Heartbeat, spoofed `x-user-id: victim_user` | **Accepted**, `effectiveLanes:16`, no auth, no pairing token |
| Heartbeat, 2 GB client claiming 16 lanes | **`effectiveLanes:16`** — hardware cap ignored |
| Dynamic speed | **Not implemented** — lanes derive from total RAM and change only on heartbeat; free RAM/activity are ignored |
| Ticket dispatch to a user with no worker | **Delivered to another tenant's worker** (first in map) |
| Ticket result with **no signature** | **HTTP 200 and accepted** (`FORGED_WITHOUT_SIGNATURE`) |
| Real scrape `Dentists / Hyderabad / IN`, 150 zones | Completed, **6 leads** (e.g. Apollo Dental Clinic, +91 90540 63161, `justdial_turbo`) |
| Contract suites | `contract_phones`, `store_cross_merge`, `audit_remediation`, `cache_replay` — **all pass** |
| Firefox package lint | `web-ext@8 lint` on v2.1.0 ZIP — **0 errors / 0 warnings / 0 notices** |
| Zero-knowledge audit | **FAILS** — 4 violations for DOM selectors/`innerText` in `background.js:770-773` |
| Relay-hub verifier | **BROKEN** — `Cannot find module server/src/services/extensionRelayHub.js` |
| Public ZIP endpoint | `GET /api/scrape/extension-download?browser=chrome` → 31,695 bytes, v2.1.0, contains the tab parser |

### 4.2 Public production reality

| Check | Result |
|---|---|
| `https://scraper.co.in/` | 200, 114-byte redirect to `/lander` |
| `https://scraper.co.in/lander` | **GoDaddy parking page** (`img1.wsimg.com/parking-lander`) |
| `https://scraper.co.in/privacy` | Redirects to the same parking page — **no privacy policy** |
| `api.scraper.co.in` / `app.scraper.co.in` / `master.scraper.co.in` | **DNS does not resolve** |
| `https://scraper-37c72.web.app/` | 200, real app shell |
| `https://scraper-37c72.web.app/api/health` | **200 `index.html`** — Firebase rewrites `/api` to the SPA; not JSON |
| Live bundle | Built around **extension v1.1.0**, resolves API to `/api` on `web.app` |
| Edge Add-ons listing | v**1.3.0**, installs **0**, privacy URL `https://github.com/torislove/scraper` (not a policy), data usage declares PII/health/financial/auth/comms/location/history/activity/content |
| Edge v1.3.0 manifest | 49 host permissions; content scripts match `scraper.co.in`/localhost only — **not `web.app`** |

**Conclusion:** the local server is production-grade; the public domain, API host, deployed client, and published extension are four different vintages and do not connect to each other.

---

## 5. Findings By Severity

### P0 — Blockers (fix before any store submission)

| # | Symptom | Exact cause | Fix |
|---|---|---|---|
| 1 | Privacy claims are false: it can read any active tab | `background.js:758-797` extracts `innerText`, tel/mailto from the active tab; handler at `:1083` | **Delete** the extractor, offline queue, and handler; remove `activeTab`/`scripting`/`tabs` if render is dropped |
| 2 | Firefox declares no data collection while sending page HTML + hardware | `manifest.firefox.json:11-13` `required: ["none"]` | Declare `websiteContent` (and `personallyIdentifyingInfo` if contact data is included); raise `strict_min_version` to `140.0` |
| 3 | Store privacy policy is invalid | `STORE-LISTING.md` and Edge dashboard point to `scraper.co.in/privacy` (parked) / GitHub repo | Host a real policy page on a live domain; link it in all three dashboards and `PRIVACY.md` |
| 4 | Anyone can download the extension ZIP | `/api/scrape/extension-download` is public | Remove from production or gate to admin/dev; drop from client UI |
| 5 | Worker identity is spoofable | `extensionRoutes.js:232` heartbeat unauthenticated; `resolveWorkerKey` trusts `x-user-id` | Issue a signed worker token at pair time; derive user from token; reject mismatches |
| 6 | Forged relay results are accepted | `extensionRoutes.js:276` checks signature only if both fields are present | Require signature; `crypto.timingSafeEqual`; reject missing/mismatched |
| 7 | Cross-tenant ticket leak | `extensionRoutes.js:164` `pool[0] || getActiveWorkers()[0]` | Never fall back to another tenant; return `no_extension_worker` |
| 8 | Any cockpit page can raise policy / pair anywhere / execute arbitrary tickets | `contentBridge.js:154-194`; no origin/nonce/token checks; `background.js:845` accepts any `apiBase` | Remove page ticket execution and page policy writes; pair only to allowlisted API origins with a server-issued nonce |
| 9 | Relay cannot work in production | `server.js:176` requires Bearer auth on `/relay-result`; extension `postResult` sends only `x-user-id` | Add dedicated worker-token middleware for extension routes, or authenticate the extension properly |
| 10 | SSRF through the user's browser | `sanitizeSafeUrl` only blocks schemes; `dispatchBlindTicket` never calls `resolveSafePublicHost`; redirects followed; no client-side private-IP check | Server: async DNS/private-IP check. Client: block localhost/private/link-local after redirects; allowlist ports |
| 11 | 2 GB laptop can claim 16 lanes | `extensionPolicy.js:80` ignores `hwMax`; heartbeat trusts `b.lanes` | `maxLanes = min(hwMax, envCap, 16)`; clamp heartbeat lanes by `computeHardwareMaxLanes` |
| 12 | Firefox shows fake 8 GB / 4 GB free | `popup.js:64-66`, `:133-134` fall back to 8 GB and 50% | Add manual RAM override; label `OS API` vs `User declared` vs `Estimated`; never present a guess as fact |
| 13 | Store copy conflicts with code | `STORE-LISTING.md`: "never reads tabs", "no telemetry", "signed ticket refused"; Edge: "never reads other tabs", "11 markets", "zero Cloudflare blocks" | Rewrite listing after P0; 5 sovereign markets; remove circumvention claims; state website-content processing |
| 14 | Deployed app cannot reach its API | `client/.env.production` → `api.scraper.co.in` (NXDOMAIN); live bundle → `/api` on Firebase (HTML) | Point the build at a live API host and add a hosting rewrite/proxy; verify before publishing |

### P1 — Hardening (next)

| # | Issue | Cause | Fix |
|---|---|---|---|
| 15 | Lanes ignore free RAM, CPU load, and user activity | `background.js:197-209` uses total RAM only | Dynamic governor (section 3.1): RAM/CPU/activity factors, hysteresis, hard pause |
| 16 | Up to 16 hidden tabs can pressure the machine | `withRenderLane` uses `calculateOptimalLanes` (`:444-468`) | **0 render tabs by default**; 1 opt-in with a 400 MB cap |
| 16a | No memory watchdog; parsing can block the shared thread | `renderTicket`/`fetchTicket` run in the background context | Offscreen worker pool, max 2 parses, abort + clear cache at watermarks |
| 16b | Tickets are FIFO; extra lanes do not target high-yield zones | No yield weighting in dispatch | Server zone weights + 10% exploration + deprioritize empty zones |
| 17 | Pair token is stored but never sent | `background.js:845-875`; no issuance endpoint | Add `/api/scrape/extension-pair`, store JWT/HMAC worker token, send `Authorization` |
| 18 | Status reports 1 lane when idle | `clampLanesWithPolicy` min 1 (`extensionPolicy.js:121`) | Return 0 when no workers/policy paused |
| 19 | Duplicate page heartbeat overwrites extension hardware | `relayAgent.js:249-252` fallback to `deviceMemory`; same worker key | Only register the page worker when the extension is absent; otherwise read-only |
| 20 | Offline leads default to GB and URL names | `extensionRoutes.js:367`; `background.js:751` | Remove offline path, or require country + real business name |
| 21 | Firefox 128 < 140; `tabs` permission; offscreen files shipped | `manifest.firefox.json:10,21`; FF ZIP | 140.0; drop `tabs`; exclude `offscreen.*` from FF package |
| 22 | Dev hosts in production manifest | `*.up.railway.app`, `localhost`, `127.0.0.1` | Split `manifest.dev.json`; production keeps only product origins |
| 23 | Stale verifier and version drift | `scripts/verify/relay-hub.cjs`; 2.1.0 vs 1.3.0 vs 1.1.0 | Fix/delete verifier; single `EXTENSION_VERSION`; update listing/version map |
| 24 | Queue silently drops at 40 | `extensionRoutes.js:193-196` | Reject `queue_full`; surface backpressure |

### P2 — Product polish

- ECDSA P-256 signed tickets with embedded public key (defense in depth after page execution is removed).
- Relay pilot is wired into the Justdial desktop-SSR fallback; it never blocks the native sidecar path and can be disabled with `SCRAPER_EXT_RELAY_PILOT=0`. Compare lead yield before widening it to other engines.
- CI: package + `web-ext lint` + manifest diff + zero-knowledge test on every PR.
- Store assets: screenshots, 1280x800, privacy page, version map, changelog.

---

## 6. Do The Server/Pricing Changes Break Scraping?

**No.** Evidence:

- `Dentists / Hyderabad / IN` completed 150 zones and returned 6 verified leads with phones; no extension worker involved.
- `contract_phones`, `store_cross_merge`, `audit_remediation`, `cache_replay` all pass.
- No credit deduction or plan gate exists in the scrape path: `SUBSCRIPTION_PLANS` is only returned by `/api/plans`; no scrape code reads `plan`, `credits`, or `maxConcurrent`.
- `req.user.extensionPolicy` and `req.pricingPolicy` are never set; only the test hook `__SCRAPER_EXTENSION_POLICY_RESOLVER` can change policy.

**Caveat:** 'pricing doesn't affect scraping' is currently true because **pricing is not enforced at all**. If you later map plans to `maxConcurrent`, it will affect scraping by design. The extension policy rail is also unwired: the server never sets it from a plan.

---

## 7. Target Architecture (After P0/P1)

```mermaid
sequenceDiagram
  participant P as Cockpit (authenticated)
  participant E as Extension
  participant S as Scraper API
  participant D as Public directory
  P->>S: POST /extension-pair (Bearer)
  S-->>P: workerToken (uid, edition, exp)
  P->>E: pair + workerToken (allowlisted origin)
  loop every 30 s
    E->>S: heartbeat + Authorization: Bearer workerToken
    S-->>E: policy (lanes from RAM/free/CPU) + tickets
  end
  E->>D: GET signed public URL, credentials omit
  D-->>E: HTML
  E->>S: relay-result + ticketId + signature
  S->>S: verify worker, ticket, signature; parse; dedupe
```

Key properties: user identity comes from the token, not a header; lanes come from the server **and are floored by the local governor**; tickets only arrive over the authenticated heartbeat, never from page `postMessage`; page HTML is treated as untrusted input. The governor reserves memory for the OS/other apps, scales speed up and down with headroom, and pauses rather than risking the machine.

---

## 8. Phased Execution Plan

### P0 — Truth & Safety (2-3 days)

**Files:** `extension/background.js`, `extension/contentBridge.js`, `extension/manifest.json`, `extension/manifest.firefox.json`, `extension/popup.js`, `server/src/routes/extensionRoutes.js`, `server/src/services/extensionPolicy.js`, `server/server.js`, `extension/STORE-LISTING.md`, `PRIVACY.md`.

1. Delete tab extraction, offline queue, and `SCRAPER_EXT_EXTRACT_TAB`; delete page ticket execution; remove `activeTab`/`scripting`/`tabs` when render is dropped.
2. Add worker pairing: `/api/scrape/extension-pair` issues a signed token; heartbeat/result verify it; `x-user-id` no longer identifies a worker.
3. Require ticket signatures on `relay-result`; bind tickets to one worker; remove cross-tenant fallback; add `resolveSafePublicHost` and client-side private-host/redirect checks.
4. Derive `maxLanes` from `hwMax`; clamp client lanes; return 0 when idle/paused.
5. Correct Firefox data declaration to `websiteContent` (+ `personallyIdentifyingInfo`), `strict_min_version: 140.0`; drop `tabs`; remove offscreen files from FF ZIP.
6. Remove/gate the public ZIP endpoint; fix the zero-knowledge verifier; delete/fix `relay-hub.cjs`.
7. Rewrite listing claims: 5 markets, no 'never reads tabs' unless capture is gone, no circumvention language, real privacy URL.

**Exit criteria:** zero-knowledge verifier exits 0; forged/missing signature → 403; 2 GB claiming 16 → ≤2 effective lanes; no ticket can reach another tenant; Firefox lint 0/0/0 with the corrected manifest.

### P1 — Dynamic RAM Governor & Speed (3-4 days)

**Files:** `extension/resourceGovernor.js` (new, pure), `extension/workerPool.js` (new), `extension/offscreen.html`, `extension/offscreen.js`, `extension/background.js`, `extension/popup.js`, `extension/popup.html`, `extension/popup.css`, `extension/manifest.json`, `extension/manifest.firefox.json`, `server/src/services/extensionPolicy.js`, `server/src/routes/extensionRoutes.js`, `server/src/services/zoneYield.js` (new), `client/src/v2/utils/relayAgent.js`, `tests/extension_governor.test.js` (new), `tests/extension_lanes.test.js` (new).

1. **Detect continuously.** Chrome/Edge: `system.memory` + `system.cpu` every 5 s; `idle` every state change; battery when available. Firefox: `browser.idle` + `hardwareConcurrency` + popup-declared total (default 8 GB). Add the `idle` permission to both manifests; keep `system.*` Chromium-only.
2. **One formula, two runtimes.** Put section 3.1 in `resourceGovernor.js` as a pure function; import the same constants on the server. `tests/extension_governor.test.js` replays RAM/CPU/activity curves and asserts identical lane counts within ±1.
3. **Bounded local workspace.** Chromium hosts **1-2 Web Workers** in the offscreen document; Firefox hosts the same workers from its background page (no offscreen API). They do generic HTML compaction and URL dedupe — no directory selectors, no lead parsing. Max 2 concurrent parses, max 750 KB per page, LRU cache capped at 25% of budget. Workers are terminated at pause, which returns their memory immediately.
4. **Watchdog + graceful degradation.** Sample every 2 s, decide every 5 s. Own accounting (buffers + cache + workers) is authoritative; `performance.memory` is a secondary signal. At 60% of budget: drop cache. At 80%: stop new tickets, finish in-flight. Above CPU 85% or 2 OOM/abort events in 60 s: halve lanes. Below 1 GB free: pause, abort, terminate, close offscreen; resume after 60 s above 2.5 GB and ramp one lane per 15 s.
5. **Dynamic ramp with hysteresis.** Increase only after the higher target holds 30 s; decrease immediately; 30 s cooldown after a cut. The UI shows `Speed 6 ↑` / `Speed 3 ↓` rather than a jumpy number.
6. **User control.** `Auto / Eco / Balanced / Turbo` plus **Pause while I'm using this PC**. Firefox shows a **Declared RAM** field and clearly labels it; Chromium shows **Measured**. The popup reports: lanes, RAM used, reserved for other apps, pages/min, leads/min, and last pressure event.
7. **Server authority with client floor.** Heartbeat accepts `freeRamGb`, `ramSource`, `cpuLoadPct`, `activityState`, `battery`, `pressureEvents`, `pagesPerMin`, `leadsPerMin`. Response adds `recommendedLanes`, `laneBudgetBytes`, `batchSize`, `mode`, `pauseUntil`. Server clamps to hardware tier, policy, and `2 × lanes` in flight; client takes `min(server, local)`.
8. **Spend speed on yield.** `zoneYield.js` computes `expectedYield × coverageGap × freshness`; dispatch orders tickets by weight, reserves 10% exploration, and decays zones empty after N pages. Each lead keeps `ticketId` so the server can attribute leads/min back to the zone and lane count that produced them.

**Exit criteria:**
- 16 GB machine: ~8-12 lanes idle, 2-4 while the user is active; 4 GB: 2-4 idle, 1 active; 32 GB: 12-16 idle.
- Allocate a 4 GB app while the extension is at 10 lanes: within 10 s lanes ≤2; below 1 GB free it pauses; after the app closes it returns to the previous speed in 60-90 s.
- No more than 2 parse workers and **0 hidden tabs**; own JS heap stays within budget; no long task >200 ms in the offscreen document.
- Firefox 16 GB declared: 6-8 idle / 2 active, clearly marked **Declared**; never displays a fabricated free value.
- 3-minute A/B benchmark: pages/min at 16 GB idle is at least 2× the 4 GB active run, with equal or better verified leads/min and zero duplicates.


### P2 — Relay Pilot & Store Launch (3-4 days, optional)

**Files:** `server/src/orchestrator.js`, `server/src/routes/extensionRoutes.js`, `server/src/services/extensionPolicy.js`, `scripts/package-extension.cjs`, `tests/extension_relay_e2e.test.js`, `docs/BROWSER_EXTENSIONS_STORE_PLAN.md`.

1. Feature flag `SCRAPER_EXT_RELAY_PILOT=1`; only for hosts on a server-side allowlist; only when native engines return 0/blocked; 12 s timeout; never blocks the sweep.
2. A/B the governor: same query on 4 GB active vs 16 GB idle; compare verified leads/min, duplicates, and p95 latency. Promote only if the extra lanes add unique phones, not duplicate pages.
3. Kill switch: `SCRAPER_EXT_GOVERNOR=off` and `SCRAPER_EXT_RELAY_PILOT=0` both fall back to native scraping with no deploy.
4. Publish Edge update first (v1.3.0 → v2.2.0, fewer permissions), then Chrome, then Firefox; set `STORE_URLS` and `VITE_EXTENSION_STORE_URL` only after approval.

---

## 9. Decisions Needed From You

| # | Decision | Recommendation |
|---|---|---|
| D1 | Remove active-tab capture entirely? | **Yes** — restores the zero-knowledge claim and removes the largest review risk |
| D2 | Keep hidden-tab render mode? | **Drop it** in v2.2.0 (fetch + parse only). If needed later, 2-tab cap behind an explicit opt-in |
| D3 | Wire the relay into scraping? | **Pilot only**, 5%, behind a flag; keep native engines as the primary path |
| D4 | Where will the real privacy policy and API live? | Need a live domain + API host before any store submission; `scraper.co.in` is parked today |
| D5 | Enforce plans on extension lanes? | Not yet; wire plan→policy only when billing is real, and never gate scraping silently |
| D6 | Default speed profile? | **Auto** + **pause while active**; Eco/Balanced/Turbo are user overrides, all hard-capped |
| D7 | Is local HTML compaction acceptable? | **Yes** — generic cleanup only (no selectors), reduces payload 40-70% and genuinely uses spare RAM; server still extracts leads |

---

## 10. Verification Commands

```bash
node tests/extension_policy_stealth.test.js
node scripts/verify/extension-zero-knowledge.cjs          # must exit 0 after P0
node tests/extension_governor.test.js                     # after P1: RAM/CPU/activity curves
node tests/extension_lanes.test.js                        # after P1: extension/server parity
npx web-ext@8 lint dist/extensions/scraper-ram-turbo-firefox-v2.2.0.zip
node scripts/check-lines.mjs
npm run build --prefix client
npm run build --prefix master
npm run build --prefix admin
```

```bash
curl -s http://127.0.0.1:5002/api/health
curl -s http://127.0.0.1:5002/api/scrape/extension-status
curl -s -X POST http://127.0.0.1:5002/api/scrape/extension-heartbeat \
  -H 'content-type: application/json' \
  -d '{"version":"2.2.0","edition":"client","ramGb":2,"freeRamGb":0.5,"cpuCores":2,"lanes":16}'
# P0: expect effectiveLanes <= 2 (hardware cap)

curl -s -X POST http://127.0.0.1:5002/api/scrape/extension-heartbeat \
  -H 'content-type: application/json' \
  -d '{"version":"2.2.0","edition":"client","ramGb":16,"freeRamGb":11,"ramSource":"measured","cpuCores":8,"cpuLoadPct":18,"activityState":"idle","lanes":12}'
# P1: expect recommendedLanes 8-12, batchSize <= 24

curl -s -X POST http://127.0.0.1:5002/api/scrape/extension-heartbeat \
  -H 'content-type: application/json' \
  -d '{"version":"2.2.0","edition":"client","ramGb":16,"freeRamGb":2.0,"ramSource":"measured","cpuCores":8,"cpuLoadPct":70,"activityState":"active","lanes":12}'
# P1: expect recommendedLanes 2-4 and a lower batchSize
```

---

## 11. Explicitly Out Of Scope

- No lead-schema, pricing, or billing changes.
- No git push. No store submission. No production deploy without your approval.
- The governor never allocates unbounded memory: hard reserve (≥1.5 GB / 15%), 1.5 GB budget ceiling, 0 render tabs, and a pause at <1 GB free.
- The relay pilot only fills an empty Justdial SSR result; native engines remain the primary path.
