# Aurora Landing + White Precision Workspace — Implementation Walkthrough

**Status:** Implemented and build-verified
**Scope:** Landing, Cockpit, Login, Admin, Master, shared search/design, server auth, preview privacy, phone/store integrity, Python sidecar guard
**Date:** 30 November 2026

---

## 1. What Was Built (plain English)

### Landing — "Aurora" cinematic search hero
- The landing is now a **dark, cinematic 3D liquid-glass scene**: animated aurora blobs, a cursor-following spotlight, drifting grid and dust, floating glass orbs, and a slow rotating conic halo behind the search.
- **The search bar is the hero.** Above it: the Scraper.co.in glass brand lockup. Below it: the **five sovereign markets as 3D glass cards** — India, United States, United Kingdom, Australia, UAE.
- The five-country rail is interactive: click a country to switch the active market. The selected card gets a gold rim, glow, check, and a specular sweep.
- Copy makes the coverage boundary explicit: *“Live in 5 sovereign markets · more markets unlock from the Admin panel.”*
- The search pod is **pointer-reactive 3D glass**: mouse movement tilts it up to ~2.6°, moves a spotlight, and animates a gradient border plus a glass sheen.
- The old hero clutter is gone: no flags strip, no zone explorer, no live-preview cards, no category atlas, no sample chips. Only brand → headline → search → 5-country rail → explanation.
- **Mobile first page is intentionally minimal:** header + a small “Search 5 sovereign markets” label + the large 3D glass search bar + the five glass market cards + the admin-expansion note. No headline, story, or zone content appears above the fold; the value sections start on the next screen.
- **Mobile header is purpose-built:** 24px brand, 42px “Sign in”, 44px menu, 44px menu links/actions, and the layout still fits at 320px. Below 360px the search pod stacks into a full-width gold CTA and the five market cards reflow to a balanced 3+2 grid.
- The landing copy was rewritten to explain **outcomes** (verified contacts, market-native search, team-ready exports, enterprise controls) without exposing how zones/subcategories are produced.
- Landing nav is dark glass with light text and a white “Sign in” CTA. Dead links (`#live-proof`, `#markets`, `#editions`) were replaced with real sections.

### Search — one implementation, two skins
- **Desktop landing**: dark glass panel, grouped Best match → Locations → Recent, 52px rows, gold match highlight, keyboard footer.
- **Workspace**: the same panel in white, and the cockpit keeps a persistent search pod in both hero and results modes, on desktop and mobile.
- Full combobox ARIA, `Home`/`End`, active-row scroll-into-view, IME-safe Enter, outside-click close, abort + request-id + 60s cache.
- Mobile landing opens a **dark full-screen sheet**; mobile cockpit opens the white sheet. Both have focus traps, `visualViewport` handling, recent/popular searches, and sticky CTAs.

### Workspace — White Precision
- Cockpit, login, and admin use a **pure white canvas**, hairline borders, ink primary buttons, and a neutral type scale.
- Cockpit: persistent search, one-line coverage deck instead of the zone-chip wall, 2×2 mobile stats, neutral folder pills and header tabs.
- Login: white two-pane layout, ink “Sign in”, no dev bypass panel, no admin/demo quick-fill, no particle canvas.
- Admin: shared tokens, white cards, ink primary action.

### Auth & security
- Public registration always assigns `starter`; `allowAdminPlan` is no longer read from the body.
- `dev-local-bypass-token` requires `ALLOW_DEV_AUTO_AUTH=1` and non-production.
- `.env` is loaded via `dotenv`; compose and k8s now require/pass `JWT_SECRET`.
- Added `forgot-password`, `reset-password`, and `logout-all`.
- Reset codes are 6 digits, hashed, 15-minute TTL, 5 attempts, single-use, and bump `tokenVersion`.
- Cookie is `HttpOnly` + `SameSite=Lax`; rate limiting uses `req.ip` behind `trust proxy`.
- Public preview now **masks all contact fields and never persists** leads into the vault, and enforces the admin country gate.
- Python sidecar now rejects non-public hosts (SSRF guard) in both direct URL fetch and website crawl; enrich timeout aligned (Node 20s, sidecar 22s).

### Scraper data integrity
- US/CA NANP landlines survive as landlines (no fake WhatsApp).
- Indian landlines with repeated digits survive (`044 2222 2222`), while dummy mobiles are still rejected.
- Folder leads survive an admin purge (`sessionLeadsMap` rebuild).
- Unverified merged phones no longer get stamped `mobileVerified:'Yes'`.

---

## 2. File-by-File Map

| File | Role | Change |
|---|---|---|
| [shared/landing/AuroraLandingHero.jsx](file:///C:/Users/manoj/Desktop/scraper/shared/landing/AuroraLandingHero.jsx) | Aurora hero | Brand above search, pointer reactive tilt/spotlight, 5-market rail, proof copy |
| [shared/landing/AuroraMarketRail.jsx](file:///C:/Users/manoj/Desktop/scraper/shared/landing/AuroraMarketRail.jsx) | 5-country rail | 3D glass cards, active gold state, admin-expansion note |
| [shared/landing/auroraLanding.css](file:///C:/Users/manoj/Desktop/scraper/shared/landing/auroraLanding.css) | Landing styles | Aurora blobs, grid/dust, orbs, spinning halo, rail, value sections, responsive, reduced motion |
| [shared/landing/LandingValueSections.jsx](file:///C:/Users/manoj/Desktop/scraper/shared/landing/LandingValueSections.jsx) | Landing story | Outcome copy, stats, pillars, 3 steps, enterprise controls, CTA — no zone/subcategory mechanics |
| [shared/landing/SinglePageLanding.jsx](file:///C:/Users/manoj/Desktop/scraper/shared/landing/SinglePageLanding.jsx) | Landing orchestrator | Removed zones/preview; launches cockpit with query/city/country only |
| [shared/ui/HeroBrandLockup.jsx](file:///C:/Users/manoj/Desktop/scraper/shared/ui/HeroBrandLockup.jsx) | Brand lockup | Added dark glass theme for the hero |
| [shared/ui/heroBrand.css](file:///C:/Users/manoj/Desktop/scraper/shared/ui/heroBrand.css) | Brand styles | Dark glass variant |
| [shared/search/OmniSearchBar.jsx](file:///C:/Users/manoj/Desktop/scraper/shared/search/OmniSearchBar.jsx) | Search presenter | `aurora` variant, dark panel/sheet wiring, taxonomy, typo fix, focus events |
| [shared/search/useOmniSearch.js](file:///C:/Users/manoj/Desktop/scraper/shared/search/useOmniSearch.js) | State machine | Debounce, abort, cache, recents, keyboard, select/sweep |
| [shared/search/suggestionGroups.js](file:///C:/Users/manoj/Desktop/scraper/shared/search/suggestionGroups.js) | Pure grouping | Best/correction/categories/locations/recent |
| [shared/search/SearchPanel.jsx](file:///C:/Users/manoj/Desktop/scraper/shared/search/SearchPanel.jsx) | Desktop panel | Dark/white variants, anchor measurement, scroll-sync |
| [shared/search/MobileSearchSheet.jsx](file:///C:/Users/manoj/Desktop/scraper/shared/search/MobileSearchSheet.jsx) | Mobile sheet | Dark/white variants, focus trap, sticky CTA |
| [shared/search/search.css](file:///C:/Users/manoj/Desktop/scraper/shared/search/search.css) | Search base styles | `.os-*` system, motion, responsive, reduced motion |
| [shared/search/searchDark.css](file:///C:/Users/manoj/Desktop/scraper/shared/search/searchDark.css) | Dark search | Liquid-glass pod, animated border/sheen, dark panel/sheet |
| [client/src/v2/landing/LandingNavbar.jsx](file:///C:/Users/manoj/Desktop/scraper/client/src/v2/landing/LandingNavbar.jsx) | Landing nav | Dark glass, real section links, no category atlas |
| [client/src/v2/landing/landingNav.css](file:///C:/Users/manoj/Desktop/scraper/client/src/v2/landing/landingNav.css) | Nav styles | Dark glass, light links, inverted primary CTA |
| [client/src/v2/CommandCenter.jsx](file:///C:/Users/manoj/Desktop/scraper/client/src/v2/CommandCenter.jsx) | Cockpit | Persistent pod, coverage deck, mobile layout |
| [shared/cockpit/CityZonesExplorer.jsx](file:///C:/Users/manoj/Desktop/scraper/shared/cockpit/CityZonesExplorer.jsx) | Zones | Chip wall replaced with one-line coverage deck + drawer |
| [shared/design/tokens.css](file:///C:/Users/manoj/Desktop/scraper/shared/design/tokens.css) | Workspace tokens | White canvas, neutral hairlines, coverage deck, calm motion |
| [shared/ui/LiquidButton.jsx](file:///C:/Users/manoj/Desktop/scraper/shared/ui/LiquidButton.jsx) | Buttons | Flat ink/outline/ghost/danger system |
| [client/src/v2/LoginV2.jsx](file:///C:/Users/manoj/Desktop/scraper/client/src/v2/LoginV2.jsx) | Login | White/ink layout, no dev bypass |
| [server/src/auth.js](file:///C:/Users/manoj/Desktop/scraper/server/src/auth.js) | Auth engine | Plan hardening, dev-token gate, 6-digit reset, logout-all |
| [server/server.js](file:///C:/Users/manoj/Desktop/scraper/server/server.js) | Routes | Missing auth routes, sanitized register, SameSite, trust proxy |
| [server/src/routes/publicApi.js](file:///C:/Users/manoj/Desktop/scraper/server/src/routes/publicApi.js) | Preview | Country gate, contact masking, no persistence, rate-map pruning |
| [server/python/tls_engine.py](file:///C:/Users/manoj/Desktop/scraper/server/python/tls_engine.py) | Sidecar | SSRF public-host guard, aligned timeout |
| [server/src/engines/phoneUtils.js](file:///C:/Users/manoj/Desktop/scraper/server/src/engines/phoneUtils.js) | Phones | NANP + Indian landline fixes |
| [server/src/store.js](file:///C:/Users/manoj/Desktop/scraper/server/src/store.js) | Vault | Session index rebuild, verified-only WhatsApp stamping |
| [tests/auth_reset.test.cjs](file:///C:/Users/manoj/Desktop/scraper/tests/auth_reset.test.cjs) | Tests | Auth hardening regressions |
| [tests/contract_phones.test.js](file:///C:/Users/manoj/Desktop/scraper/tests/contract_phones.test.js) | Tests | US/Indian landline + dummy mobile |

**Deleted:** `shared/search/OmniSearchDropdown.jsx`, `shared/search/GoogleMobileSearchSheet.jsx`, `shared/search/suggestionBuilder.js`, `shared/landing/SovereignOrbitBackdrop.jsx`, `shared/landing/LandingHeroPreview.jsx`, `shared/landing/LandingStorySections.jsx`, `shared/landing/LandingFoldersSection.jsx`, `shared/ui/SovereignFlagCards.jsx` — all replaced by the new landing/search system.

---

## 3. Before vs After

| Area | Before | After |
|---|---|---|
| Landing | Pearl background, flags, chips, zone explorer, preview cards | Dark Aurora stage, brand above search, 5 glass country cards, no mechanics exposed |
| Landing search | Light pod, plain dropdown | 3D liquid-glass pod, animated border/sheen, pointer tilt, dark grouped panel |
| Mobile landing | Cluttered hero, no dedicated sheet | Compact hero + dark full-screen search sheet |
| Coverage copy | Zone/ward/subcategory detail | Outcome copy + “5 markets, more via Admin” |
| Workspace canvas | Pearl / gradients | Pure white |
| Cockpit search | Disappeared after sweep | Persistent in both modes |
| Below bar | Zone-chip wall | One coverage row + drawer |
| Buttons | Gold 3D gradients | Ink primary, flat system |
| Login | Dev bypass + quick-fill | White/ink, no bypass |
| Signup plan | Body-controlled | Always `starter` |
| Reset | Broken routes/format | 6-digit hashed, single-use |
| Public preview | Real contacts + persisted | Masked, country-gated, never persisted |
| Sidecar | Arbitrary URL fetch | Public-host SSRF guard |
| US/Indian landlines | Dropped | Preserved |

### Screenshots

Landing (desktop): ![Landing](assets/revamp/landing.png)

Landing (mobile): ![Landing mobile](assets/revamp/landing-mobile.png)

Mobile menu: ![Mobile menu](assets/revamp/mobile-menu.png)

Dark search panel: ![Search panel](assets/revamp/search-panel.png)

Dark mobile search: ![Mobile search](assets/revamp/mobile-search.png)

Workspace cockpit: ![Cockpit](assets/revamp/cockpit.png)

Login: ![Login](assets/revamp/login.png)

---

## 4. 3-Step Easy Verification

### Step 1 — Gates and builds

```powershell
node scripts/check-lines.mjs
node scripts/check-parity.mjs
npm run build --prefix client
npm run build --prefix master
npm run build --prefix admin
```

**Observed:** `check-lines OK — 271 JS/JSX files`, `check-parity OK`, client/master/admin all `✓ built`.

> On Windows, if `master` fails with `spawn EPERM`, rerun with full sandbox access; it is a sandbox artifact.

### Step 2 — Regression suites

```powershell
node tests/auth_reset.test.cjs
node tests/contract_phones.test.js
node tests/omni_ai_normalizer.test.js
node tests/dual_track_precision.test.js
node tests/audit_remediation.test.js
node tests/store_cross_merge.test.js
node tests/cache_replay.test.js
node tests/ui_phone_dedupe.test.mjs
node tests/pincode_and_virtual_quarantine.test.js
node tests/enrichment_drain.test.js
node tests/photo_logo_pipeline.test.js
node tests/angel_investor_precision.test.js
node tests/rigorous_e2e_audit.test.js
```

**Observed:** all 12 suites pass. `rigorous_e2e_audit` additionally exercises the admin country toggle, client provisioning, 6-digit reset redemption, and admin lifecycle over live HTTP.

### Step 3 — Landing visual QA

```powershell
npm run build --prefix client
npm run preview --prefix client -- --port 4173
# open http://127.0.0.1:4173/
```

Check: brand above the search, 3D glass pod, five country cards switch the active market, dark grouped panel, mobile sheet, and the “5 sovereign markets · Admin panel” note.

> Restart the backend (`npm start`) to load the auth/preview/sidecar changes. The running dev process keeps old modules until restarted.

---

## 5. Remaining Work (honest scope)

1. **Broader auth HTTP coverage**: reset/admin lifecycle is covered by `rigorous_e2e_audit`; add direct HTTP tests for `forgot-password`, `reset-password`, and `logout-all`.
2. **Multi-tenant decision**: `/api/vendors` and `/api/export/csv` still read the shared vault; this needs the deployment model decision.
3. **Master/Admin visual QA**: both build and inherit the new tokens; screenshot QA on 5174/5175 is still pending.
4. **Performance**: initial client JS is ~543 kB; Phase 6 (lazy Three.js, split cockpit, consolidate 26k CSS lines) is unchanged.
5. **Fonts**: still Google Fonts; subset/self-host is planned.
6. **Flags**: served from flagcdn; consider bundling the five SVGs for offline/desktop.

---

## 6. Recommended Next Pass

1. Restart backend + run a real signup → landing search → cockpit sweep → folder → CSV journey.
2. Master/Admin screenshot QA.
3. Phase 6 performance and CSS consolidation.
4. Replace flagcdn with five bundled flag assets for zero-network reliability.
