# MVP data server

Status: **deployed** (2026-10-07) at `https://api.novelroute.app` (the `workers.dev` address was turned off on 2026-10-17) (the owner's Cloudflare account; D1 `novel-route` in Oceania). Code: `apps/server`; deployment steps: [apps/server/README.md](../apps/server/README.md).

## Purpose

1. Serve street library data to app clients.
2. Fetch data from the Street Library API on demand and cache it, so the upstream site is called as rarely as possible and only from one place.

**Out of scope for v1:** user-submitted libraries, accounts, syncing visit logs. The ID scheme reserves space for submissions later.

## Responsibilities split

- **Server ↔ Street Library:** the server owns nonce handling, Referer/User-Agent, retries and upstream rate limiting. A change to the Street Library site is fixed here without an app release.
- **App ↔ server:** the app caches server responses in SQLite and only re-requests a tile when its local copy is stale. The app uses the server whenever `EXPO_PUBLIC_API_URL` is set; without it (development) it calls the Street Library site directly, one call per tile at its centre.
- **Shared code** (`packages/shared`): the Street Library client, HTML clean-up, geohash/distance helpers and the API types are used by both.

## Stack

- TypeScript + [Hono](https://hono.dev/) — small, and runs on Cloudflare Workers, Node or Bun unchanged.
- SQLite: Cloudflare D1 if on Workers, plain SQLite file if on Node.
- Host: **Cloudflare Workers + D1** (free tier), with the Workers rate limiting binding.
- **Confirmed on deploy:** the Street Library endpoint accepts requests from Cloudflare's network (Adelaide: 3 cells / 37 libraries from one call; Melbourne: 2 cells / 28 libraries). If that ever changes (cells stuck `pending`, `wrangler tail` shows upstream errors), the same Hono app can run on Node with SQLite on a small VM.
- **Placement pinned to Sydney** (`"placement"` in `wrangler.jsonc`, since 2026-10-26). A Worker normally runs in the data centre nearest the caller, and calls from US data centres (Play pre-launch test devices) got HTTP 403 from Street Library on 22–24 Oct while the cron's calls kept working. Pinned, every Street Library call leaves from Australia, and D1 (primary in Oceania) is close too. The edge cache then lives in the placed location rather than in each caller's data centre.

## Tiles and coverage circles

Built 2026-10-08, replacing per-cell freshness (see "Why tiles and circles" below).

The upstream returns the **200 nearest libraries** to a point, searching up to **100 km**, with no radius parameter. Two different shapes matter:

- **Circles (server only).** Each Street Library call proves its results complete within a circle: out to the 200th result with a full page, otherwise the whole 99 km search radius (`coverageRadius`). Each call adds one circle to the `coverage` table, filed under every precision-3 geohash area (~156 km) it overlaps (1 row usually, at most ~9), indexed on `(area, fetched_at)`. Circles older than 48 h are pruned when new ones are added to the same area.
- **Tiles (what clients get).** Geohash precision 4, ~39 × 20 km. Zoomed in (a 3–6 km view) the app needs 1–4 tiles; at zoom 10 (~50 × 100 km) it loads up to 12, nearest the centre first. One request per tile, so whole responses are cacheable.

**A tile is complete** when the circles from the last 24 h together cover it (`src/coverage.ts`). The check reads the circles of the tile's precision-3 parent area (one indexed query) and tests a grid of sample points ~800 m apart. Each circle is shrunk by the grid's margin (half a grid cell's diagonal), so when every sample point is inside a shrunk circle, every point of the tile is inside a real one: slivers between circles can't be missed. Points outside Australia/NZ are ignored (the endpoint doesn't answer there).

**Filling a tile.** If it isn't complete, the next query point is chosen from the uncovered sample points: estimate the next circle's reach from the nearest existing circle, then pick the point that covers the most uncovered ground while still reaching the gap nearest the tile's centre (`nextQueryPoint`). Querying the gap itself wastes half of every circle; this placement cut a simulated dense tile from 53 calls to 33. When a tile becomes complete, `tiles.complete_at` is set to its oldest covering circle's time, so for the next 24 h it's served without reading circles.

**Libraries** are stored by location with their precision-5 geohash (`libraries.cell`); a tile's libraries are an index range scan on that prefix. Rows are **only written when something changed**. Descriptions (`excerpt`) aren't stored (null since 2026-10-16): the app doesn't show them, and keeper edits cost writes. If a library previously seen inside a new circle is missing from that call's results, `removed_at` is set instead of deleting it (it stays in users' visit history); the API returns it with `removed: true` and the app hides it. A removal circuit breaker guards against bad upstream pages: if one call would remove more than 20 libraries, or more than 10% of those known inside its circle (beyond a 2-library allowance), nothing is marked removed, no circle is stored and the call is reported to Sentry (`where: removal-breaker`). Whether a page was full (200 results) is judged by the raw item count before malformed items are dropped, and a `success` response without a libraries list is an upstream error.

Freshness and politeness:
- A tile is `fresh` for **24 hours** from its oldest covering call.
- **Single-flight per tile:** a lock (`tiles.refreshing_until`, 70 s: one call can be four 15 s requests) taken with an atomic conditional upsert, and released only by its holder.
- **Global upstream limit:** at most 1 call every 2 seconds across the whole server (atomic compare-and-set on `meta.upstream_last_call`). A request that can't get a slot isn't queued; the tile comes back `pending` and the app retries.
- A request waits for at most **one** upstream call (never-complete tiles only). Remaining gaps, or a stale tile's refresh, are filled in the background (`waitUntil`, up to 4 calls per request), paced by the 2 s interval. Only **one background fill per tile** runs at a time (`tiles.background_until`, 30 s); other requests meanwhile just get what's there. The app re-requests pending tiles with growing gaps for about 90 s.
- **Backoff:** after 3 failed upstream calls in a row, calls are allowed every 5 minutes instead of every 2 s, until one succeeds.
- **Daily cap on request-triggered calls:** 2,000 per UTC day (`meta.request_calls`; seeds have their own caps). Normal use is far below it; reaching it is reported to Sentry (`where: request-cap`), and tiles then stay as they are until the next UTC day.
- Nonce cached server-side (written only when it changes); on nonce expiry, including WordPress's bare `-1` reply, refresh and retry once.

**Edge cache.** Complete (`fresh`) tile responses are stored in the Workers Cache API for 1 hour, keyed by tile. It's per Cloudflare data centre, free, and doesn't touch D1; Australian users go through a handful of data centres, so popular tiles are nearly always cached. Pending tiles are never cached. A cached response can be up to an hour behind the database, which is fine for data that changes daily at most. (The Cache API only works on the custom domain, not on workers.dev.)

### Seed areas

A Cron Trigger (every 5 minutes, `src/seeds.ts`) keeps a disc around each major city fully covered, so most users never wait for Street Library. Only each city's **centre and target radius** are fixed (e.g. Sydney 25 km, Melbourne 30 km, Adelaide 25 km, plus regional cities and Auckland, Wellington and Christchurch). Each run finds the first seed with a point not covered by a circle from the last **20 h** and queries there: first any of yesterday's centres in the disc that's now uncovered (they usually still fit), otherwise a point chosen as for tiles, aiming at the gap nearest the city centre. As density changes, circles shrink or grow and new gaps get filled; there are no hand-placed circles to maintain. Refreshing at 20 h keeps seeded tiles from ever going stale.

Guard rails: up to 3 calls per run; a per-city cap of 40 calls/day and 300 in total; a 20k-row daily write budget; all tracked in `meta.seed_stats`. Past a city's cap its outer edge just loads when viewed. Each call is logged with the city and the radius reached (`npx wrangler tail`).

Tested locally against the real endpoint (2026-10-08): Adelaide's central tile was complete after 4 calls (about 8 s, 173 libraries, 5 coverage rows written); Sydney's seed placed a 4.7 km circle at the CBD, then 5.9–8.7 km circles around it.

### Measured coverage (2026-10-08)

One upstream call at each capital's centre; distance to the 200th result (or the farthest, when fewer came back):

| City | Results | 50th | 100th | 200th / farthest |
|---|---|---|---|---|
| Sydney | 200 | 2.7 km | 3.6 km | **4.7 km** |
| Brisbane | 200 | 3.3 km | 5.1 km | 7.5 km |
| Melbourne | 200 | 4.1 km | 5.9 km | 7.8 km |
| Adelaide | 200 | 3.8 km | 6.0 km | 12.2 km |
| Canberra | 200 | 6.9 km | 9.6 km | 13.9 km |
| Perth | 200 | 5.7 km | 9.6 km | 15.6 km |
| Hobart | 137 | 4.9 km | 20.8 km | 96 km |
| Darwin | 7 | – | – | 16 km |

What this means:
- **Tiles are precision 4.** Even so, a cold inner-Sydney tile needs tens of calls to complete (a 4.7 km circle covers ~70 km²), about a minute at the 2 s limit; precision 3 would need hundreds. So a pending tile returns **the libraries known so far**, and the app shows them while it waits. In practice the seeds keep these areas warm.
- **The endpoint searches within 100 km.** Probed by querying points out to sea west of Darwin: from 101 km out one library came back (at 99.6 km), from 102 km none (nearest ~100.6 km). The `distance` field matches our own calculation. So **a partial page (< 200 results) is complete out to 100 km**: its circle radius is 99 km (a small margin for rounding), whatever the farthest result. One call covers e.g. all of southern Tasmania or the whole Darwin area.
- **Seed targets and cost (estimates, see `src/seeds.ts`):** Sydney 25 km (~40–60 calls/day), Melbourne 30 km (~20–30), Brisbane 25 km (~15–20), Adelaide 25 km (~5–8), Perth 25 km (~5), Canberra 15 km (~2–3), Hobart and Darwin 1 each. Roughly 100–130 calls/day in total; circles widen in the outer suburbs, so likely fewer.

### Budget (free tier, estimates)

| Limit | Expected use |
|---|---|
| D1 reads, 5M/day | Only edge-cache misses reach D1. A fresh tile: 1 tile row + its libraries (up to a few hundred in a city). A non-fresh tile adds its area's recent circles (tens to ~100 rows). The snapshot reads every library (~6k rows) at most 24 times a day, from the cron (plus a version check of the same rows, also at most hourly). |
| D1 writes, 100k/day | ~1–9 circle rows per call + changed libraries + a few tile/meta rows. Bounded by the daily caps: request-triggered calls 2,000/day (~25k rows at most), seeds 300 calls and a 20k-row budget. |
| KV, 1k writes and 100k reads/day | Snapshot only: at most 24 writes a day from the cron, and one read per snapshot edge-cache miss. |
| Worker requests, 100k/day | Likely the first ceiling: every tile request runs the Worker, even on an edge-cache hit. One client looping at the per-IP limit could use it up in a few hours (see "Abuse protection"). |
| Street Library | Seeds ~100–150 calls/day, plus on-view refreshes (at most once per area per 24 h, whatever the number of users). |

If a limit is ever reached, the Workers paid plan ($5/month) raises all of them far beyond what the app will need.

### Why tiles and circles

On 2026-10-07 the API went down for the rest of the UTC day after D1's free-tier **daily row-read limit** (5M) was hit: background warming scanned whole tables every 2 minutes, made worse by a `cells` table that grew quickly once each call marked every precision-5 cell inside its circle. The emergency fix (`f19f387`, `dd555cb`) used index-only queries and seed-only warming. The per-cell design still had three structural problems:

- **Writes:** marking every covered cell wrote up to 600 rows per call in sparse areas, so ~170 rural loads would use the whole 100k/day write limit.
- **Reads:** a zoomed-out view asked for 20 small cells, and every request (including retries) read every library in all of them.
- **Caching:** requests were arbitrary sets of up to 20 cells, so whole responses were rarely reusable.

The root cause was one grid doing two jobs. Precision 5 was chosen so a single 200-library call could always fill a cell (needed when the app called Street Library directly). But the unit the upstream naturally covers is a **circle** whose size depends on density, while the unit clients and caches want is a **tile** sized to the map view. Circles stay a server-side detail: tiles are cache keys, "is this loaded?" is a row lookup on the phone, the grey "not loaded" veil stays a set of squares, and freshness is one timestamp per tile.

## API (v1)

All responses JSON. Versioned under `/v1`.

### `GET /v1/tiles/:tile`

One precision-4 geohash tile (e.g. `r1f9`, central Adelaide).

```json
{
  "tile": "r1f9",
  "status": "fresh",
  "fetchedAt": "2026-10-08T00:37:02Z",
  "libraries": [
    {
      "id": "sl:45760",
      "title": "Flinders St Baptist Courtyard Library",
      "latitude": -34.9272319,
      "longitude": 138.6031511,
      "permalink": "https://streetlibrary.org.au/library/flinders-st-baptist-courtyard-library/",
      "updatedAt": "2026-10-08T00:37:02Z",
      "removed": false
    }
  ]
}
```

- `status`: `fresh` (complete within 24 h) | `stale` (was complete; served as-is while a refresh runs in the background) | `pending` (never complete yet: still filling, rate limited or upstream failed; the libraries found so far are included, and the app retries).
- `fetchedAt`: the time of the tile's oldest covering call, or null if never complete. `updatedAt`: when the library last changed.
- Only libraries inside the tile are returned. Tiles outside Australia/NZ answer `fresh` and empty without calling upstream.
- The server normalises data: numeric lat/lng, HTML stripped, entities decoded and whitespace trimmed in `title`. `permalink` is only kept if it's a `streetlibrary.org.au` page (the app opens it). `excerpt` is no longer stored, so it's left out.
- `ETag` / `If-None-Match` supported so unchanged responses are a cheap `304`.

### `GET /v1/snapshot`

Every library the server knows, so the app has the whole map from its first launch (added 2026-10-09). Rows are compact arrays, `[id, title, latitude, longitude, excerpt, permalink, removed]` (`removed` is 1 for libraries gone upstream):

```json
{
  "version": "5938-1791539070229-1791539031750",
  "generatedAt": "2026-10-09T10:38:18Z",
  "libraries": [["sl:45760", "Flinders St Baptist Courtyard Library", -34.9272319, 138.6031511, "Let's Get Reading!!…", "https://streetlibrary.org.au/library/…/", 0]]
}
```

- About 1.6 MB of JSON for ~6k libraries; Cloudflare compresses it on the way out (~490 KB brotli).
- `version` (row count, latest `last_seen`, latest `removed_at`) changes whenever any library does. It's the weak `ETag`, so an unchanged snapshot is a `304`.
- SQLite builds the JSON (`json_group_array`, in 8 groups to stay under D1's 2 MB value limit) and the Worker only joins strings: the free plan allows ~10 ms CPU per request. Measured: 10–28 ms on a build (no errors), ~1.5 ms on a hit.
- **Prebuilt in KV** (since 2026-12-14, `src/snapshot.ts`): building on an edge-cache miss timed out (HTTP 504) for Play's US pre-launch devices, whose data centres were always cold. Now the cron, once an hour at most, compares the libraries' `version` with the stored copy and rebuilds it into the KV namespace `SNAPSHOT` (key `snapshot`, with `version` and `generatedAt` as metadata) when it changed or is 6 h old. That's at most 24 builds and KV writes a day. A request that misses the 6 h edge cache reads that one KV value. If KV is empty, or its copy is over 12 h old (the cron stopped), the request builds from D1 as before and stores the result. Responses, `ETag` and `304`s are unchanged, so the app needed no update. Rebuild failures go to Sentry (`where: snapshot`).
- It only repackages the server's cache: no upstream calls.
- **CORS:** `/v1/snapshot` and `/v1/sightings` (only) answer cross-origin `GET`s from `https://novelroute.app` and `localhost:8787` (`WEB_ORIGINS` in `src/index.ts`), for the web map (docs/maps.md). Other sites get no CORS headers.

### `GET /v1/libraries/:id`

Single library (for deep links / detail refresh). IDs other than `sl:<number>` are a 404 without a database read.

### `POST /v1/reports` and `GET /v1/sightings` (shared visits)

- `POST /v1/reports` takes `{ libraryId, kind: 'seen' | 'missing', date: 'YYYY-MM-DD' }` in the body (not the URL, which request logs keep). The library must exist and not be removed; the date must be from 8 days ago to tomorrow (UTC; the app sends local dates). It adds to `reports` (`0004_reports.sql`): per library and month, `seen_count`/`missing_count` and the latest `last_seen`/`last_missing`. No IP, device or individual report is stored. Its own rate limit: 10 a minute per IP (`REPORT_LIMITER`), as each is two D1 writes; the app sends one every few minutes, and the headroom is for a few phones behind one carrier IP. Past `REPORT_DAILY_CAP` reports in a UTC day (default 2,000) every report gets a `429` until the next day, so fake reports from many addresses can't use up the day's D1 writes; the app keeps a refused report queued and sends it later. `204` when stored.
- `GET /v1/sightings`: `[id, lastSeen, lastMissing]` for every library reported in the last 12 months (`SightingsResponse`), edge-cached for an hour. The app downloads it at most daily.
- The monthly counts are kept for "popular libraries" later; nothing reads them yet. They're rough: one person visiting often counts each time.

#### Fake reports

Reports aren't authenticated: anyone could POST one. The damage is limited to a wrong "last seen" or "reported not there" line, and the app only sends reports for visits marked within 200 m (and "Not there?" only that close), so honest mistakes are rare. Watching for abuse:

- Each report adds to a per-day count in `meta` (`reports_day:YYYY-MM-DD`, a week kept). When a day reaches `REPORT_ALERT_PER_DAY` (default 500) the Worker sends one Sentry error, "Unusual number of shared-visit reports today".
- To clean up, reset the affected rows with `npx wrangler d1 execute novel-route --remote --command "…"`, e.g. one library's "not there" reports this month: `UPDATE reports SET missing_count = 0, last_missing = NULL WHERE library_id = 'sl:123' AND month = '2026-11'`, or a whole month's reports: `DELETE FROM reports WHERE month = '2026-11'`. The edge cache serves the old sightings for up to an hour, and phones keep theirs until their next daily check.
- If it keeps happening: Play Integrity (Android) / App Attest (iOS) tokens with each report would show it came from the real app on a real device (Future, below).

### `POST /v1/events` (usage statistics)

A batch of up to 50 events from the app (`AnalyticsBatch` in `packages/shared/src/analytics.ts`),
each written as one data point to the Workers Analytics Engine dataset `novel_route_events`
(binding `EVENTS`; created on the first write). Events, properties and values off the shared
allowlist are dropped; a body that isn't a batch is a 400, over 16 KB a 413. Rate-limited per IP
(`EVENTS_LIMITER`, 30 a minute). No IP address or ID is written. Free plan: 100k data points a day,
kept for three months. Columns and saved queries: docs/analytics.md.

### `GET /v1/config`

Small remote config, e.g. the Mapbox style URL (see maps.md), minimum supported app version, a message banner. Lets us switch base style or show a notice without an app release.

### `GET /v1/health`

Last successful upstream call time, and `ok`. It's a **503** when the last 3 Street Library calls failed or none has succeeded for 26 h (seeds re-query at 20 h, so a quiet day can go ~20 h without a call; a stopped cron also alerts through its Sentry check-in), so an uptime monitor catches upstream breakage, not just downtime (docs/monitoring.md).

Errors (e.g. the database unavailable) are a JSON `503`.

## App-side caching rules

- The app stores libraries and per-tile `fetchedAt` in SQLite.
- **Snapshot:** on first launch, and then when its copy was last checked over **24 h** ago (on app start or resume), the app asks for `GET /v1/snapshot` with its version (`If-None-Match`). A new snapshot is stored in one statement; rows the phone has newer tile data for are kept. Once a snapshot is on the device every area counts as loaded: no grey veil, no "zoom in" pill, and routine tile refreshes (and their failures, e.g. offline) are quiet. "Updating libraries…" still shows while an area is checked for the first time: when the server reports the tile `pending`, or when a tile the phone has never loaded takes over 1.2 s (the server is asking Street Library; cached answers are quicker).
- Tiles still refresh as they're viewed. That's what makes the server fetch from Street Library, so it keeps the snapshot current too.
- On pan (from zoom 10) or a location change: the visible tiles, nearest the centre first, up to 12. Only tiles whose local copy is older than **24 h** (or missing) are requested, one request per tile, up to 6 in parallel.
- Render from SQLite immediately; merge server results when they arrive. A pending tile's libraries are shown, but the tile stays unloaded (grey veil) and is re-requested.
- On network failure: keep showing cached data, show the error pill, retry on tap.

## Abuse protection (server)

- Per-IP rate limit: 300 requests/min on `/v1/*` (Workers rate limiting binding). It's one request per tile, so a zoomed-out view with retries can need a few dozen a minute.
- Tile IDs are validated (precision 4, geohash alphabet).
- Upstream calls are only ever triggered by tile staleness, never directly by a client parameter. Requests for many never-seen tiles (e.g. random tiles in the outback) could still keep the server calling upstream every 2 s, so request-triggered calls are capped at 2,000 a day (above).
- D1 writes: reports stop at `REPORT_DAILY_CAP` a day whoever sends them, and once request-triggered upstream calls reach their daily cap, requests for unfilled tiles no longer write a background claim (a fill couldn't call upstream anyway). Before that cap, each unfilled tile can still cost a claim write every 30 s.
- Not covered: the per-IP limit still lets one client make ~430k requests a day against the free plan's 100k Worker requests. A **Cloudflare WAF rate limiting rule** on `api.novelroute.app` (the free plan includes one) blocks at the edge before the Worker runs, so blocked requests don't count. The `workers.dev` address had no edge cache (each snapshot request there read the whole libraries table), so it's off (`"workers_dev": false`).

## Data model

`apps/server/migrations/`: `libraries` (with its precision-5 `cell`, `first_seen`, `last_seen` = last change, `removed_at`), `coverage` (`area`, centre, `radius_m`, `fetched_at`), `tiles` (`complete_at`, `refreshing_until`, `last_error`, `background_until` from `0003_tile_background.sql`) and `meta` (upstream nonce, rate-limit slot, last upstream success and failures, seed stats, request-triggered calls today). `0002_coverage_circles.sql` replaced the old `cells` table.

## Privacy / logging

- The server receives the tiles the user is viewing (approximate location, ~39 × 20 km) and their IP.
- The server stores nothing about clients: no IPs or tiles against IPs in D1 (the `tiles` table records which tiles anyone has requested, not who). Request logs exist only in Cloudflare Workers observability (default retention) and the rate limiter's short window.

## Future (not v1)

- `POST /v1/submissions` with moderation queue, duplicate detection (~30 m), per-install token + rate limits, later Play Integrity / App Attest.
- Community libraries shown with a distinct "unverified" marker.
- Optional visit-log sync (requires accounts).
- If Street Library Australia offers a supported feed, replace the scraping adapter.
- Route planning proxy (Mapbox Optimization / Directions APIs, walking profile) — see maps.md.
