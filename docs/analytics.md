# Usage analytics (plan, 2026-11-24)

Status: **built** (2026-11-24), for version 1.5.0; server endpoint not deployed yet. Mockup: `docs/ux/analytics-mockup.html`.

Goal: know which features are used and how people move around the app, so we know what to
improve. Nothing that identifies a person, nothing about where they are.

## Decisions

| # | Decision | Why |
|---|---|---|
| A1 | **Our own endpoint** `POST /v1/events` on the existing Worker, writing to **Cloudflare Workers Analytics Engine** (a dataset bound to the Worker). | No new third party in the privacy policy or Data safety form; data stays in our Cloudflare account; Analytics Engine is built for high-volume event writes, so it doesn't touch D1's daily write limit. Free plan: 100k data points written and 10k read queries a day (check the live pricing page before relying on it). |
| A2 | **No identifiers.** No install, user, device or advertising ID, nothing persisted that links one app open to the next. A random **session ID** lives in memory only and dies when the app closes. | Makes "not connected to you" true, not just a phrase. The session ID is enough for flows and funnels within one use of the app. |
| A3 | **Active users without IDs:** the first event of each local day, week and month carries a `firstToday` / `firstThisWeek` / `firstThisMonth` flag (last-sent dates kept in `kv`). Counting flagged events gives daily, weekly and monthly users. | Standard counts without a user ID. |
| A3b | **Return stats worked out on the phone:** the first event of each day also carries `streak` (consecutive days used, capped at 30), `daysUsed7` and `daysUsed30` (days used in the last 7 and 30), `sinceInstall` (`0`, `1`, `2-7`, `8-30`, `30+` days) and `sinceLast` (days since the previous open, same buckets). The phone keeps the dates it was used (last 30 days, in `kv`) to work these out. | Answers "how many came back three days running", day-1/7/30 retention and how regular people are, without ever linking two events. Considered and rejected: a persistent random install ID, which is pseudonymous (not "anonymous"), would need declaring as "Device or other IDs", and would contradict the policy's "no device or user ID". |
| A4 | **No places.** Events never carry coordinates, tile IDs, library IDs or names, walk routes, or free text. Numbers are bucketed (e.g. walk stops `1-3`, `4-6`, `7+`). | A library ID would reveal roughly where someone is. Same promise as crash reports (`scrubDeep`). |
| A5 | **Opt-out**, explained by a bottom card on the next open, not a modal (house rule: no modal prompts). Nothing is sent before the card has been seen. "Turn off" on the card, and a switch in My visits. Turning it off drops anything queued and sends nothing more (no "turned off" event). | Same pattern as the sharing card. |
| A6 | **Batched:** events queue in SQLite and go in one request when the app goes to the background, or every 15 minutes, or at 50 events. Queue capped at 500 events and 7 days; older ones are dropped. | One request per session instead of one per tap; works offline. |
| A7 | **Allowlisted on the server:** event and property names come from one list in `packages/shared` (shared by app and Worker); anything else is rejected. Batch max 50 events, body max 16 KB. | Stops typos and junk reaching the dataset, and keeps app and server in sync. |

Alternative considered: **Aptabase** (privacy-first app analytics, React Native SDK, no device
IDs, ready-made dashboards). Less to build, but it's a new processor to disclose, and its free
plan (20k events a month) is small once the app is public. PostHog and Firebase Analytics were
ruled out as heavier than we need, and Firebase brings Google's identifiers.

## What's sent

Every event: `name`, optional `props` (from the allowlist), session ID, app version, Android
major version, light/dark, location permission (`granted` / `denied` / `undetermined`) and the
first-today/week/month flags; the first event of the day adds the return stats (A3b). The server adds the receive time. No IP address is written.

**Screens** (`screen`, with `from`, so moves between screens can be counted):
`map`, `drawer`, `menu`, `nearby_list`, `planner`, `pick_on_map`, `walk`,
`my_visits`, `map_key`.

**Actions:**

| Event | Props |
|---|---|
| `app_open` | `cold` / `warm` |
| `location_permission` | `granted` / `denied` |
| `visit_logged` | `source`: `drawer`, `nearby_card`, `here_card`; `far` (confirmed from > 200 m) |
| `past_visit_logged` | `age`: `today`, `<7d`, `<30d`, `older` |
| `visit_deleted`, `visit_undone`, `history_cleared` | |
| `not_there` | |
| `directions`, `street_library_page`, `share` | |
| `share_app` | (Share Novel Route in the menu, 1.8.0) |
| `review_requested` | (Google Play's review sheet asked for, once ever, 1.8.0; whether it showed isn't known) |
| `walk_planned` | `stops` bucket, `finish`: `start` / `last`, `from`: `list` / `map` |
| `walk_started`, `walk_finished`, `walk_abandoned` | `stops` bucket |
| `route_fallback` | (Mapbox route failed, straight lines used) |
| `nearby_card_tapped`, `suggestion_dismissed` | |
| `hint_dismissed` | `hint` (a `HintKey`; `walk` from 1.8.0) |
| `sharing_switched` | `on` / `off` |
| `feedback_opened` | |

## App

- `src/analytics/` — `track(name, props)`, the queue (new migration: `analytics_queue` table),
  the flush, and the opt-out switch (`kv`). Store functions take a `Db` like the rest of
  `src/store`, so they're testable.
- Screen events from `MapScreen` state changes (drawer, panels, map key), not from each component.
- Hint `analytics` for the card, shown on the next open; if the sharing card is also due, the
  sharing card goes first and this one waits for the following open. New installs see it on
  their second open, so the first run isn't crowded. Events from before it's seen stay queued and
  are sent once it has been (or dropped by "Turn off").
- No events in dev builds or from Play pre-launch devices (environment `prelaunch`, as Sentry).

## Server

- `POST /v1/events`: validate against the allowlist, write one Analytics Engine data point per
  event (`indexes`: event name; `blobs`: props, screen, from, app version, OS, theme, permission,
  session ID, the `sinceInstall` / `sinceLast` buckets; `doubles`: the first-today/week/month flags, `streak`, `daysUsed7`, `daysUsed30`). Returns 204. Rate-limited like
  reports.
- Queries through the Analytics Engine SQL API with an API token kept out of the repo. Saved
  queries in this doc to start with (daily users, feature use per week, screen-to-screen moves);
  a Grafana Cloud dashboard later if it's worth it.

## Privacy and Play

- **Privacy policy:** the short version and "What we don't do" both currently say there's no
  analytics. Add an "Usage statistics" section (what's counted, no IDs or location, how to turn
  it off), a row in the services table, and a new effective date. Note it in the release notes,
  as the policy promises for significant changes.
- **Play Data safety:** declare *App activity → App interactions* (collected, not shared,
  purpose Analytics). Check whether opt-out counts as "optional" in Google's definitions.
- **Australia:** no consent law requires opt-in for this; opt-out with a clear card is fair and
  matches how shared visits were introduced.

## Queries

Analytics Engine SQL API (`https://api.cloudflare.com/client/v4/accounts/<account>/analytics_engine/sql`,
API token with *Account Analytics: Read*). Columns as in `apps/server/src/events.ts`: `blob1` event,
`blob2` session, `blob3` app version, `blob4` os, `blob5` theme, `blob6` location, `blob7`… the
text properties in `ANALYTICS_TEXT_COLUMNS` order (`blob7` screen, `blob8` from, … `blob18`
sinceInstall, `blob19` sinceLast); `double1` event time, `double2`… `ANALYTICS_NUMBER_COLUMNS`
(`double2` streak, `double3` days7, `double4` days30, `double5` newWeek, `double6` newMonth; -1 when
absent). Each row is one event, so counts use `count()` (no sampling at our volume; use
`sum(_sample_interval)` if that changes).

```sql
-- Daily users (first open of each day), last 30 days
SELECT toStartOfDay(timestamp) AS day, count() AS users
FROM novel_route_events WHERE blob1 = 'day_start' AND timestamp > NOW() - INTERVAL '30' DAY
GROUP BY day ORDER BY day;

-- People on their third (or more) day in a row, per day
SELECT toStartOfDay(timestamp) AS day, count() AS users
FROM novel_route_events WHERE blob1 = 'day_start' AND double2 >= 3
GROUP BY day ORDER BY day;

-- Feature use this week
SELECT blob1 AS event, count() AS times
FROM novel_route_events WHERE blob1 NOT IN ('screen', 'day_start', 'app_open') AND timestamp > NOW() - INTERVAL '7' DAY
GROUP BY event ORDER BY times DESC;

-- Screen to screen moves
SELECT blob8 AS from_screen, blob7 AS to_screen, count() AS times
FROM novel_route_events WHERE blob1 = 'screen' GROUP BY from_screen, to_screen ORDER BY times DESC;
```

## Website (novelroute.app)

Added 2026-12-08: which pages get visited, whether the web map is used, and how many people go on
to get the app.

- **Page visits and referrers:** Cloudflare Web Analytics, switched on for the zone in the
  Cloudflare dashboard (the beacon is added at the edge; nothing in the repo). Cookieless. View it
  in the dashboard under *Analytics & Logs → Web Analytics* (novelroute.app).
- **Map use and taps to get the app:** `apps/site/web/stats.ts` posts to the same `POST /v1/events`
  (CORS allows novelroute.app). Its event names and values are typed from the shared allowlist, so
  the type check fails if they drift. Context `os: "web"`, `appVersion` = the site version in stats.ts.
  A random visit ID in the tab's `sessionStorage` links one visit's events (gone when the tab
  closes). Nothing is sent under Global Privacy Control / Do Not Track, or off novelroute.app.
  The events reuse the app's text columns (Analytics Engine allows 20 blobs, 19 are used):

| Event | Props (column) |
|---|---|
| `web_page` | `screen` (blob7): `home`, `map`, `privacy`, `other`; `source` (blob11): `none`, `internal`, `search`, `social`, `other` |
| `web_map_ready` | (libraries drawn on the map) |
| `web_locate` | `result` (blob10): `granted`, `denied`, `error` |
| `web_library_opened` | `from` (blob8): `map`, `list` |
| `web_directions`, `web_street_library_page` | |
| `web_get_app` | `screen` (blob7): the page whose link to Google Play was tapped |

The closed test's sign-up page (`/testing`) was removed in January 2027 and redirects to the home
page. Data from before then also has `web_page` with `screen` = `testing`, and `web_testing` events
with its sign-up steps in `result` (blob10).

The app's own page (`/app`) was removed in January 2027 too, and redirects to Google Play (those
visits aren't counted). Before then `web_page` also has `screen` = `app`, `web_get_app` from other
pages meant a tap through to `/app`, and only `web_get_app` from `app` meant one through to Google
Play (or, before the app was there, to `/testing`).

```sql
-- Website: events per day, last 14 days
SELECT toStartOfDay(timestamp) AS day, blob1 AS event, blob7 AS page, count() AS times
FROM novel_route_events WHERE blob4 = 'web' AND timestamp > NOW() - INTERVAL '14' DAY
GROUP BY day, event, page ORDER BY day, event;

-- Getting the app, last 30 days: visits to each page, and those that tapped through to Google Play
SELECT blob7 AS page, blob1 AS event, count(DISTINCT blob2) AS visits
FROM novel_route_events
WHERE blob4 = 'web' AND timestamp > NOW() - INTERVAL '30' DAY
  AND blob1 IN ('web_page', 'web_get_app')
GROUP BY page, event ORDER BY page, visits DESC;

-- Web map: visits, maps drawn, located, libraries opened, directions
SELECT blob1 AS event, count() AS times, count(DISTINCT blob2) AS visits
FROM novel_route_events
WHERE blob4 = 'web' AND timestamp > NOW() - INTERVAL '30' DAY
  AND (blob1 IN ('web_map_ready', 'web_locate', 'web_library_opened', 'web_directions', 'web_street_library_page') OR (blob1 = 'web_page' AND blob7 = 'map'))
GROUP BY event ORDER BY times DESC;
```

## Rollout

1. Server endpoint and dataset (deploy first, so the app never posts to a missing route).
2. App: queue, events, card and switch, behind the existing release flow; version 1.5.0.
3. Privacy page and Data safety updated before 1.5.0 reaches testers.
4. Log it in `docs/testing-log.md` ("Other changes during testing").
