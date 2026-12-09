---
name: zone-to-zone-swarm-routing
description: Deterministic Zone-to-Zone P2P dispatch, multi-slot RAM scaling, India-first territory waves, and crash-proof 60s checkpoint failover rules across unlimited PCs, laptops, and mobile workers.
---

# Zone-to-Zone Swarm Dispatch & Fault-Tolerant Routing

## Priority Geography Execution Order
1. **Wave 1 — India (`IN`) First (100% Priority):**
   - Tier-1 Metros first (`Hyderabad`, `Bengaluru`, `Mumbai`, `Delhi`, `Chennai`, `Pune`, `Kolkata`, `Ahmedabad`, `Guntur`, `Vijayawada`), then **36 States -> 844 Districts -> 7,511 Cities (103,844 municipal zones)** across all commercial umbrellas and IndiaMART MSME sectors.
2. **Wave 2 — Active Global Markets:** `US` (`145,322` zones), `GB` (`32,532` zones), `AU` (`22,298` zones), `AE` (`5,766` zones).
3. **Wave 3 — Secondary Sovereign Atlases:** `CA`, `DE`, `FR`, `IE`, `NZ`, `SG` (`311,349` total zones globally).

## Hardware-Matched Multi-Slot Assignment
- **Desktop Server (`>= 24 GB RAM`):** Runs `2` slots (`Work-Safe`), `3` slots (`Balanced`), or `4–6` slots (`Turbo`) concurrently with `6–12 GB` Node heaps.
- **Desktop Compute (`16 GB RAM`, RTX 3050 / RX 580):** Runs `2–3` slots concurrently; monitors `GPU <= 75°C`.
- **Gaming Laptop (`16 GB RAM`, battery/heat sensitive):** Runs `1` cool slot (`<= 4` engine concurrency, `GPU <= 72°C`, `qwen2.5:0.5b`), handing unfinished `checkpoint_json` back instantly on AC loss or sleep.
- **Android / Mobile (`mobile-android`):** Runs HTTP-only jobs (`osm_poi`, `serp`, `practo`, `nppes`, `contact_enrich`) over separate mobile carrier IP without desktop binaries.

## Fail-Safe Checkpoint Invariant
- Deterministic job identity: `sha1(country|state|zone|category)[:16]` guarantees every PC derives identical queues.
- Flush every **25 leads** (`5` on UPS/battery) with `PRAGMA synchronous=FULL;` + `done_engines` bitmask so a dead node's unfinished zone resumes seamlessly at the exact incomplete engines within 60 seconds.
