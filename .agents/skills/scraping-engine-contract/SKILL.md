---
name: scraping-engine-contract
description: Engineering guardrails for scraping engines (server/src/engines/), orchestrator.js, leadEnricher.js, goldenMerger.js, store.js, and Python TLS/GMap sidecars (server/python/). Prevents phone corruption, shared-directory collapse, IPC hangs, and schema drift.
---

# Scraping Engine, Enrichment & Storage Contract

Load this skill before touching any scraper engine, phone parser, deduplication merger, lead enricher, Python `:5003` RPC handler, or `store.js` / `folderStore.js`.

## 1. Canonical Schema & Phone Invariants (`contract.js`, `phoneUtils.js`)
- Every emitted lead passes `normalizeLead` in `server/src/engines/contract.js`. Canonical keys: `mobilePhone`, `phone`, `landlinePhone`, `whatsappLink`, `whatsappAvailable`, `isMobile`, `mobileVerified`, `entityType`, `mapsLink`, `zone`, `matchedSubcategory`.
- **+91 vs US `91x` Area-Code Guard**: Never strip/reject unprefixed 10-digit non-India numbers just for starting with `91` (`917` NYC, `916` Sacramento, `919` Raleigh). Only India `+91` 12-digit numbers (`^(\+?91)[6-9]\d{9}$`) represent country code `91`.
- **No Fake Mobile / `wa.me` Stamping**: Registry engines (`angelEngine.js`, `nppesEngine.js`) must NEVER hardcode `isMobile: true` on practice landlines or generate `wa.me/` links without verified mobile classification + dial code.
- **No Silent Landline Phone Drops**: Always normalize country BEFORE calling `normalizeLead` (never pass synthetic labels like `'BING_LOCAL'` as `country`).

## 2. Entity & Directory Domain Protection
- **Preserve `entityType`**: Individual practitioner engines (`practoEngine`, `nppesEngine`, `intlPractitionerEngine`) set `entityType: 'individual'`; keep `orchestrator.js` from overwriting it with `'institution'`.
- **Shared Directory Hosts (`safetyFilter.js`)**: NEVER assign aggregator URLs (`practo.com`, `doctify.com`, `healthengine.com.au`, `hotdoc.com.au`, `okadoc.com`, `justdial.com`, `yellowpages.com`, `sulekha.com`, `tradeindia.com`, `bbb.org`) to `lead.website` — they collapse distinct doctors/businesses during domain deduplication and waste enricher workers crawling aggregator homepages.

## 3. Concurrency, IPC Timeout & Memory Budgets
- **Matched Timeouts**: Node caller timeout (`leadEnricher.js`, `gmapDirect/index.js`, `tlsSidecar/index.js`) MUST exceed Python handler worst-case execution (`tls_engine.py`, `gmap_rpc.py`, `directories.py`), with `AbortSignal` propagation and `'timeout'` event -> `req.destroy()` on raw `http`/`https` requests.
- **No Unthrottled Zone×Subcat Storms**: Bound concurrent YellowPages/SERP/directory requests per sweep via semaphores; close/recycle `curl_cffi` sessions properly in Python.
- **No Silent Swallowed Errors**: Log concise structured warnings on SPARQL, RPC, or FTS errors instead of `catch (_) {}`.
- **Regex Injection Shield**: Always escape user/city strings (`str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')`) before constructing `new RegExp(...)` (especially in `goldenMerger.js`).

## 4. Storage & Engine Tests
```powershell
node tests/contract_phones.test.js
node tests/enrichment_drain.test.js
node tests/store_cross_merge.test.js
node tests/cache_replay.test.js
node tests/audit_remediation.test.js
```
