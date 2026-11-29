---
name: sovereign-lead-harvester
description: Authoritative architecture contract for the Zero-Chromium Sovereign Lead Harvesting & Contact Enrichment System across the Main 5 Sovereign Countries (IN, US, GB, AU, AE) with Admin-Controlled Country Governance. Rejects all other countries unless explicitly enabled from Admin Panel. Covers Dual-Track Entity Splitting, Multi-Engine Streaming, Contact Enrichment, Security, and Immutable Admin Vaults.
---

# Sovereign Lead Harvester & Contact Enrichment Engine (Present Codebase Contract)

The Sovereign Lead Harvester is a zero-Chromium, multi-engine lead extraction, entity-classification, and async contact-enrichment platform operating **strictly on our Main 5 Sovereign Countries**:
1. **`IN`** — India
2. **`US`** — United States
3. **`GB`** — United Kingdom
4. **`AU`** — Australia
5. **`AE`** — United Arab Emirates

**Strict Admin-Controlled Country Gate (`server/src/countryRegistry.js`)**:
- By default, **ONLY the Main 5 countries (`IN`, `US`, `GB`, `AU`, `AE`)** are enabled.
- Every other country (`CA`, `DE`, `FR`, `IE`, `NZ`, `SG`, etc.) is **strictly disabled and rejected (`400 Bad Request`)** across scrape, search, and geo endpoints unless explicitly turned **ON** by the Admin inside `AdminCountries.jsx` (`POST /api/admin/countries/:code/toggle`).
- Frontends (`OmniCountryPicker.jsx`, `client/`, `master/`) sync active markets live from `GET /api/countries/active` so turning a country ON/OFF in Admin immediately updates Frontend pickers.

---

## 1. Real Codebase Map (Verified Structure)

| Layer | Key Files |
| :--- | :--- |
| **Search UI & Client NLP** | `shared/search/OmniSearchBar.jsx`, `shared/search/suggestionBuilder.js`, `shared/data/searchNormalize.js`, `shared/data/taxonomyClient.js`, `shared/data/intentRules.js`, `shared/data/specialistExpansions.js`, `shared/data/tradeExpansions.js` |
| **Master Search & Command** | `master/src/v2/components/MasterOmniSearchBar.jsx`, `master/src/v2/CommandCenter.jsx`, `server/src/master/masterRoutes.js`, `server/src/master/masterOrchestrator.js` |
| **Server Entry & Routes** | `server/server.js`, `server/src/routes/publicApi.js`, `server/src/routes/geoRoutes.js`, `server/src/routes/folderRoutes.js`, `server/src/routes/extensionRoutes.js` |
| **Query Parsing & Taxonomy** | `server/src/services/queryNormalizer.js`, `server/src/services/searchSuggest.js`, `server/src/taxonomy/classifier.js`, `server/src/taxonomy/umbrellas.js`, `server/src/taxonomy/intentDifferentiator.js`, `server/src/taxonomy/universalBrain.js`, `server/src/taxonomy/adaptiveLearner.js` |
| **Dual-Track Scrapers** | `server/src/orchestrator.js`, `server/src/engines/contract.js`, `server/src/engines/phoneUtils.js`, `server/src/engines/gosom/`, `server/src/engines/gmapDirect/`, `server/src/engines/justdial/`, `server/src/engines/directories/`, `server/src/engines/osmPoi/`, `server/src/engines/serp/`, `server/src/engines/socialDork/`, `server/src/engines/sulekha/` |
| **Individual Practitioner Track** | `server/src/engines/registries/index.js`, `practoEngine.js`, `nppesEngine.js`, `angelEngine.js`, `intlPractitionerEngine.js` |
| **Python `:5003` TLS Sidecar** | `server/python/gmap_rpc.py`, `server/python/tls_engine.py`, `server/python/directories.py`, `server/src/engines/tlsSidecar/index.js` |
| **Enrichment, Dedupe & Storage** | `server/src/services/leadEnricher.js`, `server/src/services/goldenMerger.js`, `server/src/engines/contactExtractor/index.js`, `server/src/store.js`, `server/src/folderStore.js`, `server/src/sse.js` |
| **Auth, Security & Admin** | `server/src/auth.js`, `server/src/middleware/security.js`, `admin/src/App.jsx`, `admin/src/views/AdminLogin.jsx`, `AdminOverview.jsx`, `AdminDataVault.jsx`, `AdminClients.jsx`, `AdminCountries.jsx` |
| **Client Cockpit & Dossier** | `client/src/v2/CommandCenter.jsx`, `client/src/v2/hooks/useLeadsVault.js`, `client/src/v2/components/dossier/CockpitDossierDrawer.jsx`, `client/src/v2/utils/leadSource.js`, `client/src/v2/ui.jsx`, `client/src/v2/uiFormatters.js`, `client/src/v2/context/ExtensionContext.jsx`, `client/src/v2/context/extensionState.js` |

---

## 2. Core Architectural Contracts

1. **Dual-Track Entity Architecture (Track A vs Track B)**:
   - **Track A (`establishment` / `venue` / `store` / `b2b`)**: Hospitals, clinics, schools, retail stores, manufacturers via Gosom Go, Direct GMap RPC, JustDial/YellowPages/Yelp, QLever OSM POI, SERP.
   - **Track B (`individual`)**: Individual doctors, specialists, angel investors, lawyers, CPAs, architects via `practoEngine.js` (IN + JSON-LD fallback), `nppesEngine.js` (US), `intlPractitionerEngine.js` (GB/AU/AE), `angelEngine.js`, and LinkedIn/SERP (`site:linkedin.com/in`).
   - Registry engines explicitly emit `entityType: 'individual'` so `orchestrator.js` and `contract.js` preserve direct practitioner classification.

2. **Unified Search & Purity Contract ("What You Search Is What You Get")**:
   - **Intent Types**: `service` (contractors/doctors/lawyers), `store` (retail/supply shops/products), `venue` (hospitals/schools/hotels/restaurants), `b2b` (manufacturers/wholesalers). Never leak retail supply stores into `service` sweeps (`passesUniversalPurityGate`).
   - **Semantic Typo Shield**: Never coerce valid financial/professional nouns (e.g., `investor` must NEVER become `inverter`). Only correct genuine non-dictionary typos.
   - **Hyphen & Operator Safety**: Never split compound niches (`multi-speciality`, `co-working`, `e-commerce`) on bare `-`; delimiter hyphens must require surrounding whitespace (`\s+-\s+`).

3. **Zero-Data-Loss Persistence & Immutable Admin Vault**:
   - Every scraped lead is written to `store.js` (`vendors_journal.jsonl` + `cityIndex` inverted lookup).
   - User folder deletion in `folderStore.js` performs soft archival (`userArchived: true`, `archivedAt`), preserving scraped leads and folder telemetry intact for the Admin Panel (`AdminOverview` + `AdminDataVault`).
   - Restart recovery preserves `userArchived`, `archivedAt`, `isMaster`, and `scope` across server restarts.

4. **Security & Environment Separation**:
   - `server/src/auth.js`: RS256 Firebase JWT signature/issuer/audience (`scraper-37c72`) verification against Google x509 certs, backward-compatible PBKDF2 hashing (auto-upgrading 1k -> 310k iterations), `crypto.timingSafeEqual`, token revocation, last-admin guard.
   - `server/src/middleware/security.js`: Security headers, origin allowlist CORS (`buildCorsOptions()`), sliding-window `authRateLimiter`.
   - `requireAdmin` locks `/api/admin/*` strictly behind admin JWT; local dev bypass only when `ALLOW_DEV_AUTO_AUTH=1` in non-production.

5. **Desktop Extension-First vs. Mobile-Only PWA & Bounded RAM**:
   - **Desktop PCs**: Always remain 100% **Browser Extension-First** (`extension/` + Blind Ticket Relay via `deviceRamEngine.js`). Desktop NEVER registers `mobile-sw.js`, `manifest.webmanifest`, or PWA install prompts.
   - **Mobile Devices (`isMobileDevice()`)**: Desktop browser extensions are unsupported on mobile phones, so mobile activates **Mobile-Only PWA** (`shared/utils/mobilePwa.js`, `/manifest.webmanifest`, `/mobile-sw.js`) combined with **Bounded Mobile RAM** (`getMobileRamProfile()`: `200` / `300` / `600` active lead caps + IndexedDB spill vault `shared/utils/idbLeadVault.js` + off-thread Web Worker CSV/dedupe `shared/utils/leadWorkerClient.js`) so iOS Safari and Android Chrome stay fast without OOM crashes.

6. **UI, Modularity & Fast Refresh Standards**:
   - **500-Line Ceiling**: Every `.js` / `.jsx` file in `shared/`, `client/src/`, `master/src/` MUST stay `<= 500` lines (`node scripts/check-lines.mjs`).
   - **Liquid Pearl Theme**: Zero `indigo-*` or `violet-*` Tailwind classes in JS/JSX (`node scripts/check-parity.mjs`).
   - **Fast Refresh & Windows Case Safety**: Keep hooks/state (`extensionState.js`) and pure formatters (`uiFormatters.js`) in separate distinctly named `.js` files from React component modules (`ExtensionContext.jsx`, `ui.jsx`).

---

## 3. Mandatory Verification Gate

Before marking any non-trivial change complete, run and verify:
1. `node scripts/check-lines.mjs` — `<= 500` lines across `shared/`, `client/src/`, `master/src/`
2. `node scripts/check-parity.mjs` — `@shared` integrity + zero `indigo`/`violet` classes
3. Relevant test suites in `tests/` (`node tests/audit_remediation.test.js`, `tests/omni_ai_normalizer.test.js`, `tests/dual_track_precision.test.js`, `tests/contract_phones.test.js`, etc.) and `scripts/verify/`
4. Production Vite builds for modified frontends:
   - `npm run build --prefix client`
   - `npm run build --prefix master`
   - `npm run build --prefix admin`
