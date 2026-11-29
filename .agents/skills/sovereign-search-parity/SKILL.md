---
name: sovereign-search-parity
description: Rules and sync map for editing search bars, query normalizers, auto-correct dictionaries, location disambiguators, and taxonomy classifiers across Frontend (shared/, client/, master/) and Backend (server/). Prevents Frontend/Backend drift and enforces Google-level parsing invariants.
---

# Sovereign Search & Taxonomy Parity Contract

Use this skill whenever editing search inputs, autocomplete dropdowns, typo correction, city/state resolution, intent classification, or adding new business/practitioner categories.

## 1. End-to-End Search File Map (Keep All Layers Synchronized)

```
User Input ─▶ shared/search/OmniSearchBar.jsx (or master/.../MasterOmniSearchBar.jsx)
                  │
                  ├─ Client Parse:  shared/data/searchNormalize.js
                  ├─ Client Tax:    shared/data/taxonomyClient.js + intentRules.js + tradeExpansions.js + specialistExpansions.js
                  │
                  ▼ HTTP (/api/search/suggest, /api/search/classify, /api/scrape/auto, /api/omni)
             server/server.js & server/src/routes/publicApi.js
                  │
                  ├─ Server Parse:  server/src/services/queryNormalizer.js
                  ├─ Suggest/Geo:   server/src/services/searchSuggest.js + server/src/geo.js + geo/locationDisambiguator.js
                  └─ Classifier:    server/src/taxonomy/{classifier,umbrellas,intentDifferentiator,universalBrain}.js
```

## 2. Non-Negotiable Parsing Invariants
1. **Whitespace-Bound Hyphen Delimiters**: Split `Query - City` ONLY on `\s+-\s+` (or `·`, `•`, `|`, `–`, `—`). NEVER split on bare `-`, which destroys `multi-speciality`, `co-working`, `e-commerce`, `X-ray`, `24-hour`, and `-exclusion` operators.
2. **Never Coerce Valid Domain Words**: Before running fuzzy Damerau-Levenshtein auto-correction (`investor`, `dental`, `hospital`, etc.), check against canonical terms so valid words never mutate (`investor` -> `inverter`).
3. **Strict Hierarchy of Specificity**:
   - **Particular Niche** (`Dental Implants`, `Orthopedic Doctors`, `Corrugated Box Manufacturers`, `Angel Investors`) MUST beat broad `universalBrain` / `UMBRELLA` matches.
   - **Substring Alias Guard**: Never match aliases with `alias.includes(term)` without word boundaries (`"ac"` -> `"bachelor accommodation"`, `"car"`/`"pet"` -> `"carpet cleaning"`).
4. **US/AU State Code Boundary Guard**: Match 2-letter state codes (`TX`, `CA`, `PA`, `MA`, `CO`, `OR`) ONLY when **uppercase** or comma-preceded (`, pa`), so `"pa system"`, `"co working"`, `"ma degree"` never trigger US state detection.
5. **Country-Mismatch Boundary Guard**: Match place names in `detectCountryMismatch` using word-boundary regexes, never `.includes()`.
6. **Strict 5-Country & Admin-Toggle Rule (`IN`, `US`, `GB`, `AU`, `AE`)**:
   - **Main 5 Countries ONLY (`IN`, `US`, `GB`, `AU`, `AE`)**: Never hardcode 11-country lists or accept unapproved countries in search/geo/scrape flows. Any other country (`CA`, `DE`, `FR`, `IE`, `NZ`, `SG`, etc.) MUST be rejected unless Admin explicitly enabled it (`countryRegistry.isCountryEnabled(cc)`).
   - Never let global city fallback in `server/src/geo.js` overwrite an explicit user country or disambiguated `, FL` / `, Ontario` suffix, nor switch to a disabled country.
7. **Sync Dictionary Changes**: Any typo, city alias, umbrella, or particular niche added to `server/src/services/queryNormalizer.js` MUST also be reflected in `shared/data/searchNormalize.js` and `shared/data/taxonomyClient.js`!

## 3. Search Test Gate
Always run search tests after editing any search/taxonomy file:
```powershell
node tests/omni_ai_normalizer.test.js
node tests/dual_track_precision.test.js
node tests/angel_investor_precision.test.js
```
