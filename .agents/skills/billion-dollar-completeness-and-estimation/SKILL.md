---
name: billion-dollar-completeness-and-estimation
description: State, District, and Zone expected lead universe estimation, completeness percentage tracking, and 4-quadrant micro-grid zoom + native synonym multi-pass extraction to eliminate missed leads.
---

# Billion-Dollar Completeness & District Estimation Engine

## 1. Overcoming Single-Radius Directory Caps
Maps and directories cap a single search at **60–120 results**. Dense Indian, US, and UK wards routinely hold **250–1,200+ businesses** in broad umbrellas (e.g. `Restaurants`, `Doctors`, `Retail`, `Contractors`).

## 2. Expected Universe Estimation (`estimator.py`)
Every `Country -> State -> District -> Zone` calculates a baseline expected lead count:
- Metro Zone Baseline (`lat/lng` metro density + OSM commercial density factor + category prevalence weight), aggregated dynamically to District, State, and Country levels:
  `completeness_pct = min(100, round(actual_leads / estimated_leads * 100, 1))`

## 3. Automatic 4-Quadrant Micro-Grid Zoom (`engine_bridge.js`)
Whenever initial Wave A extraction in a zone returns **`>= 50` Map hits** OR leaves completeness **`< 65%`** of the expected zone baseline:
1. Automatically subdivide the zone radius `R` around `(lat, lng)` into **4 overlapping sub-quadrants (`NW, NE, SW, SE`)** offset by `±0.42 * R / 111.0°` with sub-radius `max(0.8, 0.55 * R)`.
2. Inject **3 localized Country Buyer Psychology synonyms** into each quadrant sweep (`country-buyer-psychology-and-taxonomies`).
3. Pass every raw result through **`lead_cleaner.py`** (E.164 phone repair, junk URL stripping, fuzzy coordinate+name merging) and keep multi-engine fields (`Phone + Email + WhatsApp + Socials`).
4. Stop expanding a zone only when a full sweep yields `0` net new deduplicated leads or micro-grid depth completes cleanly.
