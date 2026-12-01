# Self-Hosted Zone & Address Parsing (5 Sovereign Countries)

The app no longer hardcodes public geo endpoints. Every geocoding call goes
through `server/src/geo/geoFetch.js`, which reads the endpoint from the
environment and enforces the public rate policy only when the endpoint is
actually public.

| Layer | Before | Now |
| :--- | :--- | :--- |
| Boundary + city geocoding | hardcoded `nominatim.openstreetmap.org` | `NOMINATIM_URL` (default public) |
| Locality disambiguation | hardcoded `photon.komoot.io` | `PHOTON_URL`, falls back to Nominatim |
| Wards / zones / POIs | hardcoded QLever + Overpass mirrors | `QLEVER_URL`, `OVERPASS_URLS` |
| Throughput | no queue, bursts > 1 req/s on public | 1 req/s gate on public, 8 parallel locally |
| Diagnostics | none | `/api/diagnostics/selftest` reports mode + country scope |

## Scope: exactly the five sovereign countries

`server/src/countryRegistry.js` already limits the product to **IN, US, GB,
AU, AE** (`PRIMARY_CODES`). The geo stack is imported for those same five
countries, so a query outside them cannot leak to a wider dataset.

Enabling another country from Admin (`CA`, `DE`, `FR`, `IE`, `NZ`, `SG`) will
return no local geocoding until its extract is added to the import - see
*Adding a country* below.

## Sizing before you buy a box

Two different sizes matter: the **download** (`.osm.pbf`) and the **database**
Nominatim builds from it. The database is roughly **6-10x the PBF** with
`IMPORT_STYLE=address` (the full style is about twice that).

| Country | PBF download | Database after import | Total disk |
| :--- | ---: | ---: | ---: |
| UAE (AE, via the GCC extract) | 0.26 GB | ~1.5-2 GB | ~2 GB |
| Australia (AU) | 1.0 GB | ~6-8 GB | ~7-9 GB |
| India (IN) | 1.7 GB | ~10-14 GB | ~12-16 GB |
| United Kingdom (GB) | 2.3 GB | ~14-18 GB | ~16-20 GB |
| United States (US) | 12.3 GB | ~75-110 GB | ~90-120 GB |
| **All five** | **~17.6 GB** | **~105-150 GB** | **~125-165 GB** |

Without the US the import is ~5.3 GB of PBF and ~35-45 GB of database, which
runs comfortably on 8 GB RAM / 100 GB disk. With the US, plan on **16-32 GB
RAM, 8 cores and 200 GB NVMe**; the US import alone takes 12-36 h. Mount the
`flatnode` volume or the import needs far more temporary disk.

### If the server has ~20 GB of disk

A full five-country import does not fit. Pick one of these instead:

1. **Keep the public services (0 GB).** Leave `NOMINATIM_URL` unset; the
   1 req/s policy applies and nothing else changes.
2. **Run the geo stack on a bigger machine and point the server at it.**
   `NOMINATIM_URL=http://<geo-host>:8089` - the small server stores nothing and
   keeps the 8-parallel self-hosted behaviour.
3. **Import a single small country.** AE fits in ~2 GB and AU in ~9 GB; IN at
   ~14 GB is borderline; GB and US do not fit. Note the code uses one
   `NOMINATIM_URL`, so the other countries then have no local coverage.
4. **Attach a block volume.** 200 GB on most clouds costs a few dollars a month.

Geofabrik has no UAE-only download, so the `AE` file is the GCC extract
(UAE, Saudi Arabia, Oman, Qatar, Bahrain, Kuwait). Every lookup passes
`countrycodes=<cc>`, so AE results stay scoped to the UAE.

## Step 1 - download the extracts

```powershell
node scripts/geo/fetch-extracts.mjs              # all five, ~14 GB
node scripts/geo/fetch-extracts.mjs --without-us # ~3.5 GB, 4 countries
node scripts/geo/fetch-extracts.mjs --only=IN,AE # any subset
```

Files land in `geo-data/extracts/<CC>.osm.pbf` (git-ignored, docker-ignored).

## Step 2 - merge into one PBF

`mediagis/nominatim` imports a **single** PBF, so merge first:

```powershell
osmium merge --overwrite geo-data/extracts/*.osm.pbf -o geo-data/sovereign-5.osm.pbf
```

Install `osmium-tool` with `winget install --id OSM.osmium-tool`, or
`conda install -c conda-forge osmium-tool`, or `apt install osmium-tool`.

## Step 3 - start Nominatim

```powershell
docker compose -f docker-compose.geo.yaml up -d
docker logs -f scraper-nominatim   # import progress; leave it alone until done
```

The stack binds `http://<host>:8088` and stores Postgres in the
`scraper_nominatim_pgdata` volume. `IMPORT_STYLE=address` keeps admin
hierarchy, places and boundary polygons while dropping POIs (POIs come from
Overpass), which roughly halves the database.

## Step 4 - point the app at it

Add to `server/.env` (or the compose environment):

```ini
NOMINATIM_URL=http://127.0.0.1:8088      # same host
# NOMINATIM_URL=http://scraper-nominatim:8080  # same docker network
PHOTON_URL=off                            # no Photon: Nominatim fallback is used
QLEVER_URL=off                            # stop depending on the public SPARQL host
GEO_COUNTRIES=IN,US,GB,AU,AE
GEO_CONTACT_EMAIL=ops@scraper.co.in
GEO_MAX_CONCURRENCY=8
```

`NOMINATIM_URL` on a private IP, a docker service name or localhost switches
the server into self-hosted mode: no 1 req/s gate and 8 parallel requests.

## Step 5 - verify

```powershell
node scripts/geo/verify-geo-stack.mjs
curl http://127.0.0.1:8088/status
```

`verify-geo-stack.mjs` resolves the capital of each country **with a boundary
polygon** and exits non-zero on any gap - that is exactly the path
`resolveCityBoundary()` needs. The same state is exposed to the UI through
`/api/diagnostics/selftest` under `geo`.

## Environment reference

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `NOMINATIM_URL` | `https://nominatim.openstreetmap.org` | Geocoding, boundaries, admin hierarchy |
| `PHOTON_URL` | `https://photon.komoot.io` | Typeahead disambiguation; `off` to disable |
| `OVERPASS_URLS` | public mirrors | Comma-separated Overpass interpreters |
| `QLEVER_URL` | public QLever | `off` disables the SPARQL path (Overpass takes over) |
| `GEO_COUNTRIES` | `IN,US,GB,AU,AE` | Data scope reported by diagnostics |
| `GEO_CONTACT_EMAIL` | empty | Appended to the User-Agent, as Nominatim policy requires |
| `GEO_MAX_CONCURRENCY` | 8 local / 2 public | Parallel geo requests |
| `NOMINATIM_PUBLIC_GAP_MS` | `1100` | Spacing between requests to a public Nominatim |

## What is still external

- **Map tiles** (`tile.openstreetmap.org`) are a separate raster-tile service,
  not geocoding; self-host later with a tile server + `VITE_TILE_URL` if needed.
- **Wikipedia GeoSearch** is a last-resort zone fallback in
  `externalHarvesters.js`; it only runs when Overpass finds nothing.
- **Photon** is optional. With `PHOTON_URL=off`, `queryOsmPhoton()` falls back
  to local Nominatim, so disambiguation keeps working with one service.
- **Overpass** can be self-hosted with `wiktorn/overpass-api`
  (`OVERPASS_MODE=init`, `OVERPASS_PLANET_URL` = the merged PBF converted with
  `OVERPASS_PLANET_PREPROCESS`, then serve on the same `/db` volume). Budget
  ~2x the PBF in RAM and hours of area generation; enable it only after
  Nominatim is green, then set `OVERPASS_URLS=http://127.0.0.1:8090/api/interpreter`.

## Updating the data

Geofabrik publishes daily diffs, but a `FREEZE=true` instance is read-only by
design. Refresh weekly or monthly instead:

```powershell
node scripts/geo/fetch-extracts.mjs --force
osmium merge --overwrite geo-data/extracts/*.osm.pbf -o geo-data/sovereign-5.osm.pbf
docker compose -f docker-compose.geo.yaml down
docker volume rm scraper_nominatim_pgdata scraper_nominatim_flatnode
docker compose -f docker-compose.geo.yaml up -d
```

Expect to be without local geocoding for the duration of the import; either
schedule it overnight or keep a second instance and switch `NOMINATIM_URL`.

## Adding a country

1. Add its Geofabrik extract to `scripts/geo/fetch-extracts.mjs`.
2. Re-run download + merge + volume reset (above).
3. Enable it in Admin > Countries.
4. Re-run `node scripts/geo/verify-geo-stack.mjs`.

## Troubleshooting

| Symptom | Cause / fix |
| :--- | :--- |
| Import dies with OOM | Raise `NOMINATIM_SHM` to half the RAM; drop `IMPORT_THREADS` to 4 |
| Container restart-loops with no error | Docker Desktop's VM defaults to 2 GB RAM. Set `"MemoryMiB": 16384` in `%APPDATA%\Docker\settings-store.json` (Docker Desktop 4.101+), or Settings > Resources > Memory, then restart Docker |
| `verify` says `no boundary polygon` | `IMPORT_STYLE` was not `address`/`full`, or the polygon threshold is too aggressive |
| `503` from the app's geocoder | Import still running - `/status` only answers after it completes |
| Every country resolves slowly | Still on public: check `geo.mode` in `/api/diagnostics/selftest` |

## Roll back to public

Delete `NOMINATIM_URL` / `PHOTON_URL` / `QLEVER_URL` from the server env and
restart. The public 1 req/s gate is re-applied automatically.
