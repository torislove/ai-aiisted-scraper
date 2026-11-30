# Scraper — Full-Stack Audit & "White Precision" Redesign Plan

**Status:** Implementation underway — see [REVAMP_WALKTHROUGH.md](./REVAMP_WALKTHROUGH.md) for what shipped, what was verified, and what remains.
**Audited:** 30 November 2026
**Scope:** `client/`, `master/`, `admin/`, `shared/`, `server/`, `extension/`
**Companion docs:** [UI_UX_WHITE_SPEC.md](./UI_UX_WHITE_SPEC.md) · [BUG_REGISTER.csv](./BUG_REGISTER.csv)

---

## 1. TL;DR

Your scrapers are not the weak point. The weak point is the product surface around them:

1. **The search experience is a flat list of inline-styled `<div>`s** with no entry motion, no keyboard scroll-sync, no combobox ARIA, no request-abort guard, and a cream/gold glass container instead of white.
2. **Mobile has no search bar in the cockpit at all.** `isHeroMode` is desktop-only, and the search pod is rendered only inside the hero branch.
3. **"White theme" is four override layers** (26,321 CSS lines across 9 files, three competing `.v2-suggest` definitions) painted over an older dark theme, so the canvas is pearl `#faf9f6` in one place and `#f8fafc` in another, with gold borders on every surface.
4. **Auth has P0 defects:** public signup can grant an enterprise plan, a universal dev token grants admin on any non-production deployment, and production boot is broken because compose/k8s set `SESSION_SECRET` while the code requires `JWT_SECRET`.
5. **The local password-reset path cannot work:** the UI's 6-digit code screen, the server's `CODE-XXXXXXXX` format, and the two routes the client calls (`/auth/forgot-password`, `/auth/reset-password`) do not agree. With Firebase configured, reset works only through the Firebase email link; without it, reset is a dead end.

**Outcome after this plan:** one white design language, one search component shared by Client + Master + Landing, a persistent search command surface on desktop and mobile, a single motion spec, and an auth surface whose routes, codes, limits, and screens agree.

---

## 2. Evidence & Baseline (what was actually run)

| Check | Result | Notes |
|---|---|---|
| `node scripts/check-lines.mjs` | **PASS** | 268 JS/JSX files ≤ 500 lines |
| `node scripts/check-parity.mjs` | **PASS** | `@shared` integrity + zero indigo/violet classes |
| `npm run build --prefix client` | **PASS** | 479 ms; `index` 543 kB, `CommandCenter` 354 kB, `ThreeBrandLogo` 565 kB |
| `npm run build --prefix master` | **PASS** | 469 ms; only after full sandbox access — Vite's path resolver hits a sandbox `spawn EPERM` |
| `npm run build --prefix admin` | **PASS** | 241 ms; `index` 418 kB |
| `node tests/contract_phones.test.js` | **PASS** | multi-phone dedupe |
| `node tests/omni_ai_normalizer.test.js` | **PASS** | 6 suites |
| `node tests/dual_track_precision.test.js` | **PASS** | Track A/B separation |

**Measured scale**

| Metric | Value |
|---|---|
| CSS lines (client) | 26,321 across 9 files |
| Largest CSS files | `v2.css` 8,083 · `designSystem.css` 3,483 · `landingExecutive.css` 3,227 · `whiteTheme.css` 2,631 |
| JS/JSX files ≤ 500 lines | 268 |
| Search pod | `shared/search/OmniSearchBar.jsx` — **498 / 500 lines** (one edit from breaking the gate) |
| Duplicate search implementations | 3 (`shared/search/OmniSearchBar.jsx`, `master/.../MasterOmniSearchBar.jsx` 463 lines, client wrapper) |
| Inline `style={{…}}` objects in `shared/search/` | 51 |
| Google Fonts families loaded | 3 families, 18 weights (`index.css:2`) |
| Mobile cockpit search bar | **0** |

---

## 3. Scorecard

| Area | Score /10 | Why |
|---|---:|---|
| Search UX | **3** | Flat list, no grouping, no animation, no scroll-sync, no ARIA, no abort |
| Visual consistency | **4** | Pearl + white + green gradients + gold borders; 4 overlay themes |
| Mobile UX | **3** | No cockpit search; dense hero rail; no sheet motion; small tap targets |
| Motion design | **4** | Only ambient infinite loops; dropdown/sheet have no entrance/exit |
| Accessibility | **2** | No combobox/listbox semantics, no focus trap, low-contrast muted text |
| Auth correctness | **4** | Broken reset routes/format, plan escalation, dead endpoints |
| Security posture | **5** | Good PBKDF2/Firebase/CORS core, but dev-admin token, CSRF, XFF spoof, no tenancy |
| Scraper data quality | **8** | Dual-track + dedupe solid; two real phone bugs and one index-wipe bug |
| Code modularity | **6** | Clean engines; search duplicated 3×; 51 inline style objects |
| CSS/theme health | **2** | 26k lines of appended overrides with `!important` wars |
| Performance | **5** | 543 kB + 354 kB + 565 kB JS chunks; render-blocking 3-family font import |
| Test coverage | **4** | 12 strong logic suites; zero React component/UI tests |

**Plain English:** the engine is an 8/10, the cockpit around it is a 3–4/10, and the auth screens are a 4/10 with two blockers.

---

## 4. How It Works Today

```mermaid
flowchart LR
  U[User types] --> OSB[OmniSearchBar<br/>498-line component]
  OSB -->|280ms debounce, no abort| SUG["GET /api/search/suggest"]
  SUG --> SB[suggestionBuilder<br/>typed + correction + backend]
  SB --> DROP[OmniSearchDropdown<br/>inline-styled divs]
  DROP -->|click row| FILL[Fills input only]
  OSB -->|Enter / CTA| SWEEP["POST /api/scrape/start"]
  SWEEP --> SSE[SSE stream] --> VAULT[(store.js vault)]
  VAULT --> FOLDERS[folders + CSV]
  AUTH[JWT / cookie] -.->|requireAuth| SWEEP
```

**Where it breaks today**

- The dropdown is rendered inside the pod wrapper (`OmniSearchBar.jsx:351`), so it spans the flag picker **and** the CTA — not the input.
- The suggestion list has no error state, no loading state, no empty state, and no request sequencing.
- On mobile the sheet is portaled to `document.body`, but the outside-click handler listens on `document` `mousedown` against `wrapRef` — a press inside the portal can close the sheet before `click` fires.
- On `/command` the pod is only rendered when `isHeroMode` is true. `isHeroMode = IS_DESKTOP && !hasExecutedSearch`; mobile initializes `hasExecutedSearch` to `true`, so mobile never gets a search field in the cockpit.

---

## 5. What Is Actually Good

- **Scraper contracts:** dual-track entity model, phone canonical keys, `normalizeLead`, and aggregator-host protection are coherent and tested.
- **Security core:** PBKDF2-SHA256 310k with transparent legacy upgrade + `timingSafeEqual` (`server/src/auth.js:72-101`); Firebase RS256 verification with `kid`, `aud`, `iss`, `exp` (`auth.js:383-434`); HMAC tokens with persisted revocation list; CORS allowlist with no wildcard; CSV formula-injection escaping; SSRF DNS guard on the Node side.
- **Folders:** soft archive preserves scraped leads and admin telemetry instead of deleting them.
- **Client/Master parity tooling:** `check-lines` and `check-parity` are real, fast gates.
- **Search parsing:** hyphen/typo/state-code guards already exist and pass 6+ suites.
- **Resilience:** chunk-load recovery, error boundary, SSE reconnect, mobile RAM caps and IndexedDB spill.

---

## 6. Root-Cause Diagnosis: Why the Search Area Feels Wrong

### 6.1 The pod is an ornament, not a control
`shared/design/tokens.css:190-216` wraps the search in an 8-second animated gold/sapphire gradient ring. `tokens.css:234-244` runs a 6.5-second light sweep across the pod forever. `tokens.css:218-232` fills the pod with a cream gradient and 28px blur.

**Effect:** the eye is pulled to a shimmering gold frame instead of the input; the "white" request is contradicted; on low-end phones two infinite animations run behind every keystroke.

**Fix:** flat white surface, 1px `#E6EAF0` border, one focus ring that animates once, zero ambient loops.

### 6.2 The dropdown has no information architecture
`shared/search/OmniSearchDropdown.jsx:90-202` renders every item as the same row: one circle icon, one line of text, one subtitle, flag + arrow. There is no grouping, no "best match", no location section, no category section, no footer, no count, no empty/loading/error state.

`OmniSearchDropdown.jsx:43-52` positions it `left:0; right:0` of the **pod**, so on a 900px pod the panel is 900px wide and starts under the country picker.

**Fix:** anchor to the input, group into Best match → Did you mean → Categories → Locations → Recent, add section headers and a keyboard footer.

### 6.3 Motion is ambient, not responsive
There is no `animation` on the dropdown (`OmniSearchDropdown.jsx:54-55` has only `lp-glass`), no stagger, no active-row transition, no sheet slide. The only motion is decorative and infinite.

**Fix:** purposeful micro-motion: 160 ms panel enter, 16 ms row stagger, 90 ms active-row tint, 260 ms sheet spring; `prefers-reduced-motion` respected.

### 6.4 White is an override pass, not a system
- `client/src/index.css:55-56` sets `#f8fafc`, then a second block at `index.css:766-801` re-sets `#ffffff !important` with green radial gradients.
- `shared/design/tokens.css:11` sets `--lp-canvas: #faf9f6` (pearl) used by `.lp-canvas-bg` on the cockpit.
- `client/src/v2/whiteTheme.css:10,56` forces `#f8fafc !important`.
- `client/src/App.jsx:12-15` imports `v2.css` → `whiteTheme.css` → `designSystem.css` → `console3d.css` after `index.css`, so the last layer wins by import order, not intent.

**Effect:** "white" is a different hex on the landing, the cockpit, the auth screen, and the admin console.

**Fix:** one canvas token (`#FFFFFF`), one subtle surface (`#F7F9FC`), one line token; delete the appended override passes instead of adding a fifth.

### 6.5 Mobile cockpit has no search
`client/src/v2/CommandCenter.jsx:272` — `isHeroMode = IS_DESKTOP && !hasExecutedSearch`.
`CommandCenter.jsx:43` — `hasExecutedSearch` initializes `true` on mobile.
`CommandCenter.jsx:296-312` — `<OmniSearchBar>` exists only inside the hero branch.

**Effect:** on a phone, `/command` shows a mission bar, stats, and a table — the only way to search is to leave the cockpit via the header `Search` button or `New Search`, both of which navigate back to `/` (`CommandCenter.jsx:242-244`, `CommandCenterHeader.jsx:260-271`).

**Fix:** render the pod in both modes; make the hero variant a layout state, not a gate on the component.

### 6.6 The hero stack below the bar is a telemetry dump
`shared/cockpit/CityZonesExplorer.jsx:61-130` puts 6 zone chips + zone count + boundary label + area + 3 mode controls directly under the input. `CommandCenter.jsx:313-325` then adds the flag strip.

**Effect:** the first screen has no single focal point. It reads like a dashboard that was assembled before the search was designed.

**Fix:** one line of coverage context + `Inspect zones`; expand on demand. Keep the 5-market rail, but shrink it to 44–56px.

### 6.7 Keyboard, IME, and race correctness
- `OmniSearchBar.jsx:301-319` changes `selectedIdx` but never scrolls the active row into view; `OmniSearchDropdown.jsx:89` caps height at `min(48vh, 340px)`, so arrow navigation past ~6 rows is invisible.
- `OmniSearchBar.jsx:309-315` treats `Enter` as sweep even during IME composition.
- `OmniSearchBar.jsx:156-179` has no `AbortController` and no request id; a slow response for "hosp" can overwrite results for "hospitals".
- `OmniSearchBar.jsx:39,155` never clears the debounce timer on unmount.
- `OmniSearchDropdown.jsx:100` uses a `<div>` with `onClick`; the input has `aria-label` only — no `role="combobox"`, `aria-expanded`, `aria-controls`, `aria-activedescendant`, or `aria-selected`.
- `OmniSearchBar.jsx:377` clear button is ~22px; `GoogleMobileSearchSheet.jsx:79-98` back button is 38px — both below 44px.

---

## 7. Target Experience — "White Precision"

> Detailed tokens, component anatomy, and motion curves are in [UI_UX_WHITE_SPEC.md](./UI_UX_WHITE_SPEC.md). This is the executive summary.

### 7.1 Principles

1. **The query is the hero.** White space and type hierarchy, not gradients, create focus.
2. **One accent, used for meaning.** Ink `#0B1220` for primary actions; amber `#D97706` only for brand/live/warning; emerald `#059669` only for success.
3. **Motion confirms, never decorates.** Every animation must communicate a state change (open, select, load, complete).
4. **Progressive disclosure.** Coverage, zones, and advanced filters are one click away, not stacked under the input.
5. **Same component, same behavior.** Client, Master, and Landing consume one search implementation with props, not three copies.

### 7.2 Search pod (desktop)

```
┌──────────────────────────────────────────────────────────────┐
│  🇮🇳 IN ▾  │  ⌕  Search category and city…              [/]  │  ▣ Sweep leads  │
└──────────────────────────────────────────────────────────────┘
  56px high · white · 1px #E6EAF0 · radius 14 · shadow e2
  focus-within: 3px rgba(217,119,6,.16) ring, no movement
  intent strip appears below only when query/city/typo state exists
```

- No gradient ring, no sweep, no blur.
- Country picker is a 36px ghost control, separated by a 1px divider.
- CTA is ink `#0B1220` (or gold — see Decision D2), 40px high, radius 10.
- Secondary export is a ghost button, not a gold gradient.

### 7.3 Suggestion panel (desktop)

```
┌─────────────────────────────────────────────────────────┐
│ SUGGESTIONS                                  8 results  │
├─────────────────────────────────────────────────────────┤
│ ⌕  hospitals in hyderabad                    ↵ Search    │  ← best match
│ ✦  Did you mean: hospitals                              │
│ ── CATEGORIES ─────────────────────────────────────────  │
│ 🏥  Hospitals            Healthcare · 1,284 leads        │
│ 🏥  Multi-speciality     Healthcare · 312 leads          │
│ ── LOCATIONS ──────────────────────────────────────────  │
│ 📍  Hyderabad, Telangana  42 zones · IN                  │
│ ── RECENT ─────────────────────────────────────────────  │
│ 🕘  dental clinics in Pune                              │
├─────────────────────────────────────────────────────────┤
│ ↑↓ Navigate   ↵ Select   esc Close        Press / focus │
└─────────────────────────────────────────────────────────┘
```

- Width = input group width (min 420, max 720), offset 8px, radius 12.
- 52px rows, 16px radius nowhere (12 max), 1px separators only between sections.
- Active row: `#F7F9FC` + 2px amber inset bar; icon tile scales to 1.04.
- Enter/exit: 160 ms fade + 6px rise + 0.985 scale; rows stagger 16 ms (max 8).

### 7.4 Mobile search sheet

- Full-screen white portal, `100dvh`, safe-area insets, `visualViewport` keyboard handling.
- Top: 44px back, country pill, 44px input, Cancel.
- Body: Recent chips → "Popular in {country}" → category grid → results.
- Bottom: sticky 52px CTA.
- Motion: backdrop fade 180 ms + sheet rise 260 ms `cubic-bezier(.32,.72,0,1)`; focus trap; return focus on close.

### 7.5 Below-search deck (hero)

Replace the current zone-chip wall with:

```
┌────────────────────────────────────────────────────────────┐
│ 🇮🇳 Hyderabad · 42 zones · 61 km²        [Smart ▾] [Zones] │
└────────────────────────────────────────────────────────────┘
   one line · 44px · muted labels · expands to the zone grid
```

- Landing: 5-market rail at 56px + "Popular searches" chips.
- Cockpit: this deck sits under the pod in **both** hero and results modes.
- Zone detail opens the existing `CityZonesExplorer` drawer instead of being permanently expanded.

### 7.6 The motion language

| Token | Duration | Curve | Used for |
|---|---:|---|---|
| `micro` | 90 ms | `ease-out` | hover tint, icon scale |
| `enter` | 160 ms | `cubic-bezier(.22,1,.36,1)` | dropdown, popovers |
| `sheet` | 260 ms | `cubic-bezier(.32,.72,0,1)` | mobile sheet |
| `emphasize` | 320 ms | `cubic-bezier(.22,1,.36,1)` | hero copy, result count |
| `exit` | 100 ms | `ease-in` | close, dismiss |

Rules: never animate `height`/`width` on the hot path (use `transform`/`opacity`); no infinite animation except a 1.8s "live" dot while a sweep is running; all of it collapses under `prefers-reduced-motion`.

### 7.7 Responsive contract

| Range | Search | Layout |
|---|---|---|
| `< 768px` | Full-screen sheet | Single column, 16px gutters, sticky CTA |
| `768–1023px` | Inline pod | 2-column stats, zones drawer |
| `≥ 1024px` | Inline pod + dropdown | 4-column stats, table, side dossier |
| `≥ 1440px` | Centered max 1360px | Same, more breathing room |

### 7.8 Accessibility contract

- WAI-ARIA combobox: `role="combobox"`, `aria-expanded`, `aria-controls`, `aria-activedescendant`, `aria-autocomplete="list"`; listbox + option roles; `aria-selected`.
- `aria-live="polite"` count ("8 suggestions").
- Focus trap in the mobile sheet; background `inert`; Esc closes; focus returns to trigger.
- 44×44 minimum touch targets; visible `:focus-visible` ring; text contrast ≥ 4.5:1 (muted `#64748B` on white is 4.76; `#94A3B8` is decorative only).
- IME-safe Enter (`event.nativeEvent.isComposing`).
- Home/End/PageUp/PageDown + scroll-into-view for the active option.

---

## 8. Bug Register

> Severity: **P0** = data loss, auth bypass, cannot ship · **P1** = broken feature or serious risk · **P2** = quality/scale issue.
> `Confirmed` = reproduced by reading code or running a probe. `Likely` = clear code path, needs a device/browser check. `Reported` = surfaced by the audit pass and still to be reproduced.

### 8.1 P0 — fix before any redesign work

| ID | Area | Evidence | Issue | Fix |
|---|---|---|---|---|
| AUTH-01 | Privilege escalation | `server/src/auth.js:312-323`, `server/server.js:198` | `register()` reads `allowAdminPlan` from the request body, so `POST /api/auth/register {"plan":"pro","allowAdminPlan":true}` returns a **pro** plan with 50,000 credits; `enterprise` maps to starter only by accident | Strip `plan`/`allowAdminPlan` from the HTTP path; assign `starter` server-side; upgrades only via admin |
| AUTH-02 | Auth bypass | `server/src/auth.js:147-162`, `client/src/v2/auth.js:32-49` | `Bearer dev-local-bypass-token` mints an **admin** identity whenever `NODE_ENV !== 'production'`, with no loopback and no `ALLOW_DEV_AUTO_AUTH` check; the client ships this token | Delete the token path; gate any dev login behind loopback + explicit env + a non-admin user |
| AUTH-03 | Production boot | `server/src/auth.js:19-23`, `docker-compose.prod.yaml:45-46`, `k8s/secrets.yaml:9-10` | Code requires `JWT_SECRET` and calls `process.exit(1)`; compose/k8s only define `SESSION_SECRET`/`MASTER_KEY`; **`dotenv` is never loaded** despite being a dependency | Add `JWT_SECRET` to compose/k8s; load `.env` at server entry (`require('dotenv').config()`); fail with a clear message |
| AUTH-04 | Multi-tenant read | `server/server.js:500-511`, `:533-540` | `/api/vendors`, `/api/leads`, and `/api/export/csv` return the entire vault to any authenticated user; there is **no `ownerId` anywhere** in `server/` | Either document one deployment per client, or add `ownerId` to sessions/folders/leads and scope every read/export |
| AUTH-05 | Public PII | `server/src/routes/publicApi.js:183-289` | Unauthenticated `/api/public/preview` returns up to 10 **real leads with phones** from the vault (`:213-227`) and writes new ones into it (`:243`) | Mask phones, return demo rows only, never persist, enforce the country gate |

### 8.2 P1 — broken features / serious risk

| ID | Area | Evidence | Issue | Fix |
|---|---|---|---|---|
| AUTH-06 | Reset flow | `client/src/v2/auth.js:337-361`, `server/server.js:296` | The local reset fallback calls `/auth/forgot-password`; only `/auth/reset-with-code` exists, so `requestPasswordReset` turns a working Firebase-link flow into a 404 when it falls back | Implement the two routes or remove the local fallback |
| AUTH-07 | Reset format | `server/src/auth.js:501`, `client/src/v2/LoginV2.jsx:377` | The only server-issued code is `CODE-XXXXXXXX` (13 chars) and is admin-only; the UI's 6-digit input can never receive it | 6-digit numeric codes, hashed at rest, attempt counter |
| AUTH-08 | Dead routes | `client/src/v2/auth.js:287,383` | `/auth/google` and `/auth/logout-all` do not exist; `logoutAll` swallows the 404 | Implement logout-all via `tokenVersion` bump; remove Google password path or add route |
| AUTH-09 | Rate-limit bypass | `server/src/middleware/security.js:175-181` | Key = first `X-Forwarded-For` value, fully client-controlled; rotating it grants unlimited login attempts | Use `req.ip` with `trust proxy`; never trust the raw header |
| AUTH-10 | CSRF | `server/server.js:70-80` | `SameSite=None` on HTTPS + cookie auth + no CSRF token; state-changing POSTs accept form encoding | `SameSite=Lax` (ports are same-site), `__Host-` prefix, double-submit token or custom header |
| AUTH-11 | Session lifetime | `server/server.js:258-270`, `auth.js:255` | `/auth/refresh` issues a fresh 30-day token every call and never revokes the old one | Rotate + revoke on refresh; absolute max lifetime |
| AUTH-12 | Last admin | `server/src/auth.js:484-492` vs `:539` | `deleteUser` guards the last admin, but `updateUser({role:'user'})` can demote it | One shared `assertNotLastAdmin()` for delete + role change |
| ENG-01 | US/CA phones | `server/src/engines/phoneUtils.js:153-174` | **Reproduced:** `(415) 555-2671` → mobile `''`, landline `''`, `isLandline:false`; NANP `FIXED_LINE_OR_MOBILE` falls through | Treat ambiguous NANP as landline |
| ENG-02 | Indian landlines | `server/src/engines/phoneUtils.js:30,80` | **Reproduced:** `044 2222 2222` → fully empty; the 5-identical-digit dummy filter runs on every number | Apply the 5-run rule only to 10-digit mobiles |
| ENG-03 | Data loss | `server/src/store.js:789-797`, `:829` | `rebuildAllIndexes()` clears `sessionLeadsMap` and never repopulates it; after an admin purge every folder returns 0 leads until restart | Rebuild session sets from `lead.sessionIds` |
| ENG-04 | Fake WhatsApp | `server/src/store.js:284-291` | Merging any `incoming.mobilePhone` sets `mobileVerified:'Yes'`, `verified:true`, `whatsappAvailable:true` even with no verification or link | Only trust `incoming.mobileVerified === 'Yes'`; copy link only when present |
| ENG-05 | SSRF | `server/python/tls_engine.py:473-493` | Sidecar fetches arbitrary `url`/`website` with no private-host check; the Node path has `resolveSafePublicHost` | Port the resolver into `_tls_get` |
| ENG-06 | Timeout mismatch | `server/src/services/leadEnricher.js:588-590`, `tls_engine.py:389` | Node aborts at 5.5 s; Python handler can run ~20 s and the socket timeout is 18 s | Derive the caller budget from the handler worst case |
| ENG-07 | Vault poisoning | `server/src/routes/publicApi.js:194,243` | Preview bypasses `assertCountryEnabled` and persists unauthenticated results | Gate country, tag `source:'preview'`, do not persist |
| UI-01 | Mobile search | `client/src/v2/CommandCenter.jsx:43,272,296-312` | Mobile cockpit renders **no search bar**; the pod exists only when `IS_DESKTOP && !hasExecutedSearch` | Render the pod in both modes |
| UI-02 | Search disappears | `CommandCenter.jsx:242-244` | After the first sweep the pod unmounts; "New Search" navigates to `/`, dropping the workspace | Keep a persistent pod with an inline edit state |
| UI-03 | Panel position | `shared/search/OmniSearchDropdown.jsx:43-52`, `OmniSearchBar.jsx:351` | Panel is `left:0; right:0` of the **pod**, so it starts under the country picker and spans the CTA | Anchor to the input group |
| UI-04 | No motion | `OmniSearchDropdown.jsx:54-114`, `GoogleMobileSearchSheet.jsx:46-65` | No enter/exit/stagger; sheet mounts instantly | Apply the motion spec |
| UI-05 | Keyboard scroll | `OmniSearchBar.jsx:301-319`, `OmniSearchDropdown.jsx:89` | Active row never scrolls into view; list capped at 340px | Row refs + `scrollIntoView({block:'nearest'})` |
| UI-06 | ARIA | `OmniSearchBar.jsx:361-372`, `OmniSearchDropdown.jsx:100` | Rows are `<div onClick>`; no combobox/listbox roles, no `aria-activedescendant` | Full combobox pattern |
| UI-07 | Fetch race | `OmniSearchBar.jsx:156-179` | No abort/sequence guard; stale responses overwrite newer ones; debounce not cleared on unmount | `AbortController` + request id + cleanup |
| UI-08 | Mobile click loss | `OmniSearchBar.jsx:83-89,469-495`, `GoogleMobileSearchSheet.jsx:48` | Sheet is portaled outside `wrapRef`; the document `mousedown` handler can close it before the row's `click` fires | Ignore events inside the portal; use `pointerdown` + containment check |
| UI-09 | White ≠ white | `tokens.css:11,218-232`, `index.css:55-56,795-801`, `whiteTheme.css:10,56` | Canvas is pearl `#faf9f6` / `#f8fafc` / white + green gradients depending on route | One `#FFFFFF` canvas token |
| UI-10 | Theme war | `App.jsx:12-15`, `v2.css:1781-1806`, `whiteTheme.css:1275-1284`, `designSystem.css:962-981` | Three definitions of `.v2-suggest`; last import wins by accident | Delete dead layers, keep one `.os-*` namespace |
| UI-11 | Hero clutter | `CityZonesExplorer.jsx:61-130`, `CommandCenter.jsx:313-325` | 6 zone chips + count + area + 3 controls + flag cards under the input | One-line coverage deck + drawer |
| UI-12 | Type token drift | `tokens.css:57`, `index.css:2` | `--lp-font-sans` asks for "Plus Jakarta Sans", which is never loaded | Load it or remove it |
| UI-13 | Ambient distraction | `tokens.css:190-201,234-244`, `CommandCenter.jsx:279` | 8 s ring + 6.5 s sweep + particle canvas run forever | Remove loops; keep the particle canvas behind hero-only and pause offscreen |
| UI-14 | Touch targets | `OmniSearchBar.jsx:377`, `GoogleMobileSearchSheet.jsx:79-98` | Clear ~22px, back 38px | ≥44px |
| PERF-01 | Bundle | build output | `index` 543 kB, `CommandCenter` 354 kB, `ThreeBrandLogo` 565 kB | Lazy-load three.js; split table/dossier; replace hero 3D with SVG on mobile |
| PERF-02 | Fonts | `index.css:2` | 3 families, 18 weights, third-party, render-blocking | 2 families, 6 weights, subset/preconnect |
| PERF-03 | CSS | 26,321 lines | Four override layers | Target < 8,000 lines after consolidation |

### 8.3 P2 — quality, scale, and polish

| ID | Area | Evidence | Issue | Fix |
|---|---|---|---|---|
| ENG-08 | Dedupe | `store.js:85-109` | `mob:`/`ph:`/`nc:`/`bc:` keys lack a country prefix; same-name chains can collapse across markets | Prefix keys with `lead.country` |
| ENG-09 | Folders | `store.js:645-648,778-782`, `folderStore.js:419-424` | Soft-archived `userHidden` is never cleared on re-harvest; replay skips the lead | Clear `userHidden`/`archivedAt` in merge |
| ENG-10 | Country gate | `countryRegistry.js:49-51` | Invalid/empty `enabledCountries` silently re-enables all 5 primaries | Fail closed + warn |
| ENG-11 | Purge | `store.js:807` | Substring purge: "plumber" also removes "plumbing services" | Exact match or explicit wildcard |
| ENG-12 | Queue | `leadEnricher.js:607,648` | `websiteQueue` has no cap (others are capped) | Cap + drain |
| ENG-13 | Resume | `leadEnricher.js:473-479,604` | `stoppedSessions` is FIFO-evicted and never cleared on resume | Key stops to a run token |
| ENG-14 | Leak | `gosom/index.js:108-112` | Abort listener not removed on timeout | Remove in the timer |
| ENG-15 | Memory | `publicApi.js:18-33` | `previewRateMap` never pruned | TTL/LRU |
| ENG-16 | Crash | `sulekha/index.js:72` | Unguarded `decodeURIComponent` on scraped `tel:` href | try/catch per card |
| ENG-17 | Silence | `store.js:405,446` | Journal write failures swallowed | Log + counter |
| ENG-18 | Perf | `folderRoutes.js:21-44` | No pagination; serializes every lead | Limit/offset + stream CSV |
| UI-15 | Header label | `OmniSearchDropdown.jsx:75` | `headerLabel` ignored for suggestions; hardcoded "Instant Suggestions" | Honor the prop |
| UI-16 | Emphasis | `OmniSearchDropdown.jsx:11-25` | Typed prefix is lighter, completion is bold — inverted | Bold the matched prefix |
| UI-17 | Duplicate row | `suggestionBuilder.js:30-40` | "Search exact" row always duplicates the query | Collapse into the best-match row |
| UI-18 | IME | `OmniSearchBar.jsx:309-315` | Enter during composition sweeps | Check `isComposing` |
| UI-19 | Sheet nesting | `GoogleMobileSearchSheet.jsx:141`, `OmniSearchDropdown.jsx:89` | Scroll inside scroll | Single scroll owner |
| UI-20 | Copy | `CommandCenter.jsx:148` | Says "on the Search page" but the route is the cockpit | Reword |
| UI-21 | Deps | `CommandCenter.jsx:142-192` | `handleStartSweep` uses `searchParams`/`setSearchParams` but omits both deps | Add deps or move the URL cleanup |
| UI-22 | Data loss | `CommandCenter.jsx:171` | Vault is cleared before `startSweep`; a failed start leaves an empty screen | Clear after `started` |
| UI-23 | Duplication | `MasterOmniSearchBar.jsx:1-463` | 463-line copy of the shared bar with drifting labels/recent key | Delete, use shared + `edition` props |
| UI-24 | File size | `OmniSearchBar.jsx` 498 lines | One edit from the 500-line gate | Extract `useOmniSearch`, rows, footer |
| A11Y-01 | Dialog | `GoogleMobileSearchSheet.jsx:48-64` | No focus trap, no `inert` background | Trap + restore |
| A11Y-02 | Contrast | `OmniSearchBar.jsx:377`, `shared/search/OmniSearchDropdown.jsx:81` | `#94A3B8` text on white (2.6:1) | Use `#64748B` for text, reserve `#94A3B8` for icons |
| AUTH-13 | Storage | `admin/src/views/AdminLogin.jsx:28-30`, `admin/src/App.jsx:33` | Admin JWT in `localStorage`; guard is "token string exists" | Memory + HttpOnly cookie; validate via `/auth/me` |
| AUTH-14 | Logging | `server/src/auth.js:238` | Generated bootstrap admin password printed to stdout | Write once to a 0600 file or require env |
| AUTH-15 | Tokens in URL | `server/server.js:95,101` | `?token=` accepted for any URL containing `/stream` or `/export` | Short-lived single-use stream tickets |
| AUTH-16 | Headers | `server/src/middleware/security.js:147-157`, `firebase.json` | No CSP / `frame-ancestors` | Add to API + all hosting targets |
| AUTH-17 | Firebase | `auth.js:432-447` | `email_verified` enforced only for existing users | Enforce for all |
| AUTH-18 | Reset entropy | `auth.js:501` | 32-bit code, no per-code attempt counter | 6-digit + 5 attempts |
| AUTH-19 | Login fallback | `client/src/v2/auth.js:262-273` | Falls back to local password on Firebase `invalid-credential`, bypassing Firebase throttling | Fall back only on configuration errors |
| DATA-01 | Docs | `suggestionBuilder.js:3`, `CityZonesExplorer.jsx:4`, `SinglePageLanding.jsx:4` | Comments claim "11 countries" while the policy is 5 | Rewrite comments; remove root `test_all_11_countries.js` |

**Totals:** 5 × P0 · 31 × P1 · 31 × P2 (67 tracked findings in [BUG_REGISTER.csv](./BUG_REGISTER.csv)).

---

## 9. Auth Routes — Current vs Target

### 9.1 Endpoint matrix (current server)

| Endpoint | Auth | Exists | Problem | Target |
|---|---|---|---|---|
| `GET /api/auth/config` | public | yes | Hardcodes `authRequired:true`, `allowSelfSignup:true`, `firebaseAuthEnabled:true` regardless of env | Read from env/country registry |
| `POST /api/auth/login` | rate-limited | yes | OK core; falls back from Firebase client-side | Keep; add per-account lockout |
| `POST /api/auth/register` | rate-limited | yes | Accepts `plan` + `allowAdminPlan` from body | Force `starter` |
| `POST /api/auth/firebase` | rate-limited | yes | New unverified email auto-provisioned | Require `email_verified` |
| `POST /api/auth/sso-ticket` | bearer | yes | 60 s ticket in URL | Keep; shorten to 30 s |
| `POST /api/auth/sso-exchange` | rate-limited | yes | Good single-use | Keep |
| `GET /api/auth/me` | bearer/cookie | yes | Echoes token | Return user only |
| `POST /api/auth/refresh` | bearer | yes | No rotation/revocation, no limiter | Rotate + revoke + limit |
| `POST /api/auth/logout` | bearer | yes | Revokes one token | Revoke + clear |
| `POST /api/auth/logout-all` | — | **NO** | Client calls it | Add: bump `tokenVersion` |
| `POST /api/auth/change-password` | bearer | yes | Min 8 vs register min 6 | Unify at 8 |
| `POST /api/auth/forgot-password` | — | **NO** | Client calls it | Add: issue 6-digit code |
| `POST /api/auth/reset-password` | — | **NO** | Client calls it | Add: consume code |
| `POST /api/auth/reset-with-code` | rate-limited | yes | `CODE-XXXXXXXX`, no attempt cap | Replace with the two above |
| `POST /api/auth/google` | — | **NO** | Client calls it | Remove or implement |
| `POST /api/admin/*` | admin JWT | yes | Guard is real (`server.js:633`) | Keep; add audit log |

### 9.2 Target auth flow

```mermaid
flowchart TD
  L[Login screen] -->|email + password| FB{Firebase enabled?}
  FB -->|yes| FBA[Firebase ID token] --> BE["POST /api/auth/firebase"]
  FB -->|config error| LOCAL["POST /api/auth/login"]
  FBA --> JWT[Signed JWT + HttpOnly cookie]
  LOCAL --> JWT
  JWT --> ME["GET /api/auth/me"]
  ME --> APP[Protected workspace]
  R[Forgot password] --> FP["POST /api/auth/forgot-password"]
  FP -->|6-digit code| RC["POST /api/auth/reset-password"]
  RC --> L
  APP -->|logout| LO["POST /api/auth/logout"] --> JWT
  APP -->|switch portal| SSO["POST /api/auth/sso-ticket"] --> EX["POST /api/auth/sso-exchange"] --> APP
```

### 9.3 Auth acceptance criteria

- No endpoint accepts a client-supplied role or plan.
- `NODE_ENV=production` boots only with a real secret; dev token cannot mint admin.
- Login/register/forgot/reset/refresh are rate-limited by `req.ip` behind a configured proxy.
- Reset: 6 numeric digits, hashed, 15 min, max 5 attempts, single use, invalidates all sessions.
- Refresh rotates and revokes the previous token; absolute session max 30 days.
- State-changing cookie-authenticated requests require a CSRF token or a custom header.
- Every `/api/admin/*` route is reachable only with a live admin user re-read from storage.

---

## 10. Phased Roadmap

> Effort is for one focused engineer. Phases 2–5 can run in parallel with 1.

### Phase 0 — Safety net (0.5 day)

- Create a branch `redesign/white-precision`; tag `audit-baseline`.
- Add `docs/BUG_REGISTER.csv` to the repo and open one issue per P0/P1.
- Record current screenshots of `/`, `/command` desktop + mobile, `/login` before touching CSS.
- **Exit:** baseline captured, builds green, no code change.

### Phase 1 — Security & auth correctness (1.5–2 days)

**Files:** `server/src/auth.js`, `server/server.js`, `server/src/middleware/security.js`, `server/src/routes/publicApi.js`, `docker-compose.prod.yaml`, `k8s/secrets.yaml`, `client/src/v2/auth.js`, `client/src/v2/LoginV2.jsx`, `admin/src/views/AdminLogin.jsx`.

1. Force server-side plan assignment; delete `allowAdminPlan` from the request path.
2. Delete `dev-local-bypass-token`; keep `ALLOW_DEV_AUTO_AUTH` loopback-only and never admin.
3. Load `dotenv` at boot; add `JWT_SECRET` to compose/k8s; make boot fail with an actionable message.
4. Implement `forgot-password` / `reset-password` with 6-digit numeric codes; align UI copy/inputs; delete `reset-with-code` or alias it.
5. Add `logout-all`; rotate + revoke on refresh; rate-limit refresh.
6. Rate-limit on `req.ip` behind `trust proxy`; `SameSite=Lax` + CSRF token.
7. Add ownership decision (see D1): either scope by `ownerId` or document single-tenant and remove open signup.
8. Mask preview phones and stop persisting unauthenticated leads.

**Exit:** new auth tests pass; `POST /register` with plan=pro returns starter; production boot dry-run succeeds with compose env; reset flow works end-to-end on localhost.

### Phase 1B — Data-integrity fixes (1 day)

**Files:** `server/src/engines/phoneUtils.js`, `server/src/store.js`, `server/src/services/leadEnricher.js`, `server/python/tls_engine.py`, `tests/contract_phones.test.js`.

1. Treat ambiguous NANP (`FIXED_LINE_OR_MOBILE`) as a landline so US/CA numbers are not dropped (ENG-01).
2. Apply the 5-identical-digit dummy rule only to 10-digit mobiles so `044 2222 2222` survives (ENG-02).
3. Rebuild `sessionLeadsMap` from `lead.sessionIds` after purge/index rebuild (ENG-03).
4. Only set `mobileVerified:'Yes'` and `whatsappAvailable` when the incoming record is actually verified (ENG-04).
5. Port `resolveSafePublicHost` into the Python sidecar and align the 5.5s caller timeout with the handler budget (ENG-05, ENG-06).
6. Add regression tests for each reproduced phone/index case.

**Exit:** the probe cases return a landline/mobile as expected; folder leads survive an admin purge; `contract_phones.test.js` extended and green.

### Phase 2 — White design foundation (2–3 days)

**Files:** `shared/design/tokens.css` (rewrite top layer), `client/src/index.css`, `client/src/v2/whiteTheme.css`, `client/src/v2/designSystem.css`, `client/src/App.jsx`, `shared/ui/LiquidButton.jsx`, `shared/ui/Primitives.jsx`.

1. Introduce the `--ui-*` token layer from the spec (canvas, ink, line, accent, radii, elevation, motion).
2. Set one canvas: `#FFFFFF`; one subtle surface: `#F7F9FC`; remove green radial gradients.
3. Flatten the pod: white, 1px line, no gradient ring, no sweep, one focus ring.
4. Reduce radii to 8/12/16; replace gold borders with `#E6EAF0`.
5. Add `ink` button variant; map primary CTA to it (pending D2).
6. Fonts: 2 families, 6 weights, preconnect; fix or remove "Plus Jakarta Sans".
7. Do not add a fourth override; the three dead `.v2-suggest` blocks are removed in Phase 6 after the new panel lands.

**Exit:** landing, cockpit, login, admin all render on pure white with one accent; `check-parity` clean; no visual diff on functionality.

### Phase 3 — Search command surface (3–4 days)

**New files:** `shared/search/useOmniSearch.js`, `shared/search/OmniSearchProvider.jsx`, `shared/search/SearchPanel.jsx`, `shared/search/SearchRow.jsx`, `shared/search/SearchSection.jsx`, `shared/search/SearchFooter.jsx`, `shared/search/MobileSearchSheet.jsx`, `shared/search/suggestionGroups.js`, `shared/search/search.css`.

**Rewrite:** `shared/search/OmniSearchBar.jsx` (target ≤ 220 lines), `shared/search/OmniSearchDropdown.jsx` (delete), `shared/search/GoogleMobileSearchSheet.jsx` (delete/replace), `master/src/v2/components/MasterOmniSearchBar.jsx` (delete; use shared).

1. Extract state into `useOmniSearch` (debounce 200 ms, `AbortController`, request id, 60 s cache, recents, keyboard index, open state).
2. Build `suggestionGroups.js`: best match, correction, categories, locations, recent; dedupe; cap 8; pure + testable.
3. Rebuild the panel with sections, 52px rows, active tint, footer, loading/empty/error states.
4. Anchor the panel to the input group; portal it to `document.body` with a measured rect (or CSS anchor positioning with a fallback).
5. Implement the full combobox ARIA + scroll-into-view + IME guard.
6. Rebuild the mobile sheet: white, motion, focus trap, sticky CTA, keyboard handling.
7. Wire Client + Master + Landing to the same component with `edition`/`variant` props.
8. Add `tests/search_ui_logic.test.mjs` for grouping, dedupe, keyboard index, and parse-to-row mapping.

**Exit:** one implementation; no inline styles in the search folder; keyboard-only flow works; panel 160 ms enter; `OmniSearchBar.jsx` < 250 lines; mobile sheet selectable.

### Phase 4 — Cockpit & hero composition (2–3 days)

**Files:** `client/src/v2/CommandCenter.jsx`, `shared/cockpit/CityZonesExplorer.jsx`, `shared/cockpit/CockpitMissionBar.jsx`, `shared/ui/SovereignFlagCards.jsx`, `shared/landing/LandingHeroPreview.jsx`, `client/src/v2/components/CommandCenterHeader.jsx`.

1. Render the pod in **both** hero and results modes; delete the `isHeroMode` gate on the component.
2. Replace the zone-chip wall with the one-line coverage deck + drawer.
3. Shrink the 5-market rail; keep it under the pod.
4. Remove the "New Search navigates to `/`" behavior; make it reset/focus the pod in place. Turn the header `Search` button into a focus trigger, not a navigation.
5. Fix `handleStartSweep` deps and clear-after-start ordering.
6. Mobile: verify one-hand reach, sticky CTA, no horizontal scroll.

**Exit:** mobile `/command` has a working search; desktop keeps the pod after a sweep; below-bar area has one focal row.

### Phase 5 — Motion, a11y, and polish (1–2 days)

- Apply the motion tokens to dropdown, sheet, chips, stats, result rows.
- Add `prefers-reduced-motion` checks per component (not only the global kill).
- Fix contrast (`#94A3B8` text), touch targets, focus rings.
- Add `aria-live` result counts; audit with keyboard + VoiceOver/NVDA script.
- Add `:focus-visible` to every interactive element in the cockpit.

**Exit:** Lighthouse accessibility ≥ 95 on `/` and `/command`; keyboard-only sweep possible; reduced-motion run has zero non-essential animation.

### Phase 6 — Performance & CSS consolidation (2 days)

- Lazy-load `ThreeBrandLogo` (565 kB) only on desktop hero, behind `requestIdleCallback`; SVG fallback on mobile.
- Split `CommandCenter` table/dossier/stream chunks.
- Delete dead CSS and merge the four theme layers into `tokens.css` + `whiteTheme.css`.
- Font subsetting/preconnect; measure LCP/CLS/INP.

**Exit:** initial JS on `/` < 250 kB gzip; CSS < 8,000 lines; LCP < 2.5 s on a throttled 4G profile.

### Phase 7 — Regression & release (1 day)

- Run all builds, all 12 test suites, `check-lines`, `check-parity`.
- Manual matrix: iPhone SE, iPhone 15, Pixel 7, iPad, 1366 laptop, 1920 desktop; Chrome/Safari/Firefox/Edge.
- Verify auth: register, login, refresh, logout, logout-all, forgot/reset, SSO client↔master, admin guard.
- Ship behind a flag if possible; keep the old search until the new one passes the matrix.

---

## 11. File-by-File Change Map

| Current file | Lines | Action | Target |
|---|---:|---|---|
| `shared/search/OmniSearchBar.jsx` | 498 | Rewrite | ≤ 220, presentation only |
| `shared/search/OmniSearchDropdown.jsx` | 206 | Delete | Replaced by `SearchPanel` + rows |
| `shared/search/GoogleMobileSearchSheet.jsx` | 195 | Delete | `MobileSearchSheet.jsx` |
| `shared/search/suggestionBuilder.js` | 84 | Replace | `suggestionGroups.js` (pure, grouped) |
| `master/src/v2/components/MasterOmniSearchBar.jsx` | 463 | Delete | Shared bar + `edition="master"` |
| `client/src/v2/components/OmniSearchBar.jsx` | 6 | Keep | Thin wrapper |
| `shared/design/tokens.css` | 434 | Rewrite top layer | `--ui-*` tokens, no ambient loops |
| `client/src/index.css` | 868 | Rewrite | One canvas, no appended override block |
| `client/src/v2/whiteTheme.css` | 2,631 | Shrink/merge | ≤ 600 after consolidation |
| `client/src/v2/designSystem.css` | 3,483 | Shrink/merge | Keep component rules only |
| `client/src/v2/v2.css` | 8,083 | Prune | Remove dead suggest/console styles |
| `client/src/v2/CommandCenter.jsx` | 497 | Edit | Pod in both modes; extract hero deck |
| `shared/cockpit/CityZonesExplorer.jsx` | 375 | Edit | Inline summary + drawer |
| `server/src/auth.js` | 587 | Edit | Plan/role guards, reset codes |
| `server/server.js` | 1,163 | Edit | Missing routes, refresh rotation, CSRF |
| `server/src/middleware/security.js` | 211 | Edit | IP-based limiter, CSP |
| `server/src/store.js` | ~960 | Edit | Rebuild sessions, merge verification |

**New files:** `shared/search/useOmniSearch.js`, `SearchPanel.jsx`, `SearchRow.jsx`, `SearchSection.jsx`, `SearchFooter.jsx`, `MobileSearchSheet.jsx`, `suggestionGroups.js`, `search.css`, `shared/design/white.css` (optional), `tests/search_ui_logic.test.mjs`.

---

## 12. Verification & Acceptance

### 12.1 Commands (run after every phase)

```powershell
node scripts/check-lines.mjs
node scripts/check-parity.mjs
npm run build --prefix client
npm run build --prefix master
npm run build --prefix admin
node tests/contract_phones.test.js
node tests/omni_ai_normalizer.test.js
node tests/dual_track_precision.test.js
node tests/audit_remediation.test.js
node tests/store_cross_merge.test.js
```

> Windows note: if the master build fails with `spawn EPERM` under the agent sandbox, rerun it with full access; it is a sandbox artifact, not a project failure (verified: passes with full access in 469 ms).

### 12.2 UI acceptance criteria

- Search pod and panel are pure white (`#FFFFFF`) with `#E6EAF0` hairlines; no gold gradients.
- Panel opens in ≤ 160 ms, closes in ≤ 100 ms, rows stagger, active row is visible when arrowing.
- Typing "hosp" then "hospitals" quickly never shows stale "hosp" results.
- Keyboard: `/` focus, `↑↓`, `Home/End`, `Enter`, `Esc`; screen reader announces the count and active option.
- Mobile: `/command` has a visible search field; sheet opens/closes with motion; rows are selectable; no horizontal scroll at 375px.
- Below the bar: one coverage row, not a chip wall.
- No layout shift when the panel opens; no scrollbar jump.

### 12.3 Auth acceptance criteria

- Register with `plan:"pro"` → starter.
- `dev-local-bypass-token` → 401 in every environment.
- Production boot with compose env → succeeds; without `JWT_SECRET` → clear failure.
- Forgot → 6-digit code → reset → login works; code is single-use and expires.
- Refresh rotates; old token returns 401; logout-all kills all sessions.
- 6 failed logins from one IP → 429 even with a spoofed `X-Forwarded-For`.

### 12.4 Performance budgets

| Metric | Target |
|---|---|
| Initial JS on `/` | < 250 kB gzip |
| CSS | < 8,000 lines |
| LCP (4G throttle) | < 2.5 s |
| CLS | < 0.05 |
| INP | < 200 ms |
| Lighthouse a11y | ≥ 95 |

---

## 13. Decisions Needed

| ID | Decision | Recommendation | Why |
|---|---|---|---|
| D1 | Is one server shared by multiple client accounts, or one deployment per client? | **Answer required** | Determines whether AUTH-04 is a P0 tenancy build or a documentation fix |
| D2 | Primary CTA: ink-black or keep gold? | **Ink** `#0B1220`, gold only for brand/live | Reads professional; removes the "gold on cream" cast |
| D3 | Motion engine: CSS only or framer-motion? | CSS for micro, framer-motion only for panel/sheet presence | Already a dependency; avoids adding weight |
| D4 | Search placement after a sweep | Persistent pod at the top of the cockpit | Removes the "New Search → landing" context loss |
| D5 | CSS strategy | Replace the override layers, do not add a fifth | 26k lines is the root cause of inconsistency |
| D6 | Password reset | Implement 6-digit email codes; remove `reset-with-code` | Matches the existing UI copy and screens |

---

## 14. Open Questions (answer these to start Phase 0)

1. **Deployment model:** shared server for many clients, or one server per client? (D1)
2. **"Below the search bar":** do you mean the suggestion dropdown, the zones/flags stack in the hero, or both? (This plan covers both; I will prioritize the dropdown first.)
3. **CTA color:** are you open to an ink-black primary button with gold reserved for the brand and live states? (D2)
4. **Scope of this pass:** should the plan include the Master and Admin consoles in the same redesign, or Client + Landing first?

---

## 15. Recommended Start

Start with **Phase 0 + Phase 1 + Phase 1B** (3–3.5 days). They are independent of the visual redesign, they remove the two auth bypasses and the production boot failure, and they stop two silent phone-loss bugs before the UI starts showing that data. Then do **Phase 2 → Phase 3** together (5–7 days) so the white foundation and the new search land as one coherent change.

**Definition of done for the first milestone:** production boots, reset works, no admin token in the client, US/Indian landlines survive normalization, mobile has a search bar, the dropdown is white and animated, and `check-lines` / `check-parity` / all builds / all tests are green.
