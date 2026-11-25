# Release plan (Android v1)

Status: **closed testing** — the closed (Alpha) track has been live since 2026-10-09 (see [testing-log.md](./testing-log.md)). Written 2026-10-07, before build work started; the checklist below is kept up to date.
Target: Google Play (Android). iOS is not in scope for v1, but no decision here should rule it out.

Related docs:
- [maps.md](./maps.md) — map provider decision (Mapbox) and implementation plan
- [server.md](./server.md) — MVP data server
- [visit-log.md](./visit-log.md) — visit log replacing the visited flag

---

## Decisions

| # | Topic | Decision | Status |
|---|-------|----------|--------|
| D1 | Local storage | Move from AsyncStorage to `expo-sqlite` (libraries cache + visit log) | Decided |
| D2 | Data source | App talks to our own server; the server is the only thing that calls the Street Library API | Decided |
| D3 | Rate limiting | Server caches the upstream API and never spams it; app caches server responses and never spams the server. The old "one API call per area per day, on device" rule is retired | Decided |
| D4 | Submissions | **Not in v1.** Server MVP is read-only. ID scheme reserves room for community submissions later | Decided |
| D5 | Visited state | Replace boolean visited set with a visit log (see visit-log.md) | Decided |
| D6 | App name | **Novel Route** | Decided (store and trade mark checks clear) |
| D7 | Package / bundle ID | `app.novelroute` (reverse of the novelroute.app domain). Permanent once uploaded to Play | Decided |
| D8 | Map provider | Mapbox via `@rnmapbox/maps` (free up to 25k MAU; data-driven marker layers; native clustering). See maps.md | Decided |
| D9 | Privacy policy hosting | Cloudflare (Workers static assets) at https://novelroute.app/privacy | Done |
| D10 | Closed testing | Ask Street Library Australia for a tester group (see below) | In progress |

---

## D6 — App name

**Novel Route** — "novel" as in a book *and* something new, "route" as in doing your rounds of local book boxes (and the planned walk-route feature). Suits the target audience: regular street library visitors checking their boxes for fresh stock.

Store title (30 char max), e.g. `Novel Route: Book Box Finder` (28). Keep "Street Library" out of the title; ask Street Library Australia before using their name in the description.

Constraints it meets:
- No "Street Library" (Street Library Australia's name; Play impersonation policy).
- No "Little Free Library" (US registered trade mark) or "Nook" (Barnes & Noble's e-reading brand).
- Nothing that echoes Pokémon.

Availability checks (2026-10-07):
| Check | Result |
|-------|--------|
| Web search for apps named "Novel Route" | None found. Nearest: "LiteraryTrip: Book Routes" (iOS, literary walking tours — different concept) |
| Web search for "Novel Route" trade marks | None found |
| GitHub `novelroute` | Available |
| `novelroute.com` | Taken (registered 2020) |
| `novelroute.app` | Being registered by the owner |
| `novelroute.com.au` | Appears unregistered (needs an ABN / Australian presence to register) |
| Google Play / App Store exact search | No clashes (checked by owner) |
| IP Australia trade mark search, classes 9 and 42 | No clashes (checked by owner) |

`novelroute.app` hosts the landing page and privacy policy (Cloudflare).

## D7 — Package / bundle ID

A domain is **not** required. Android only needs the application ID to be unique on Play and syntactically valid (letters, digits, underscores, dot-separated, each segment starting with a letter — **no hyphens**). Reverse-domain is a convention, not ownership proof.

Options:
- `io.github.nicholasnelson.<appname>` — the original plan before a domain was registered. Backed by the GitHub account; survives domain lapses.
- `com.<personal-domain>.<appname>` — fine, but ties the app's permanent ID to your personal domain.
- Registering a project domain is optional. Worth it only if you want a nice home for the privacy policy / landing page; it doesn't affect the package ID.

Rules:
- Use the **same ID** for `android.package` and `ios.bundleIdentifier` in `app.json`.
- **Chosen: `app.novelroute`**, the reverse of the `novelroute.app` domain (registered by the owner). The app keeps working even if the domain lapses, but keep it renewed so the ID stays unambiguously ours.
- It's visible in the Play URL but not prominent; it doesn't need to match the display name forever. Pick something neutral enough to survive a rename.

## D9 — Privacy policy

Play requires a privacy policy URL because the app uses location. Requirements: publicly accessible, active, not geo-blocked, not a PDF, and it must name the app/developer.

Hosted at **https://novelroute.app/privacy** (`apps/site`, Cloudflare Workers static assets; moved from GitHub Pages so domain, DNS, API and site live in one Cloudflare account). Linked from the app's map key; add it to the Play listing.

Content to cover (must match the Data safety form):
- Precise location is used **on device** to centre the map and detect nearby libraries. It is not stored on our server.
- The app sends the visible map area (approximate location) to our server to load libraries. State what the server logs (IP, request) and for how long.
- Visit history is stored only on the device.
- Mapbox receives map tile requests (IP, approximate viewed area) and, unless telemetry is disabled in-app, SDK telemetry. Name Mapbox and link its privacy policy.
- No accounts, no ads, no third-party analytics. From 1.5.0, usage statistics go to our own server (docs/analytics.md: no ID, no place; opt-out card and switch). Crash reports go to Sentry (EU): error, stack trace, app version, device model, OS version; no IP (Sentry setting), location scrubbed on device (`packages/shared/src/scrub.ts`).

Data safety form (Play Console) answers to give:
- **Location — approximate**: collected, sent to service providers (our library data service, Mapbox; not "shared") for app functionality; not stored by us; **optional**: with location permission the app loads the grid square around you, and without it nothing derived from your position is sent (the map still works). The area you pan to is always requested, but that's where you look, not where you are.
- **Location — precise**: collected (from the first build after 1.2.0, 2026-10-26) when you plan a walk from your location: sent once to Mapbox (a service provider, so not "shared") to work out the walking route; not stored by us. And (from the shared-visits build, 2026-11-10) as shared-visit reports: "library X was seen / couldn't be found on date D" sent to our server, which keeps only per-library monthly counts and latest dates (a library is an exact place, so this counts as precise location even with no ID attached; Google's anonymity exemption covers sharing, not collection). Collected, not shared; optional (walks can start elsewhere, and "Share what I find" in My visits turns reports off); app functionality. The in-app card before the first report is the prominent disclosure.
- **App activity — visit history**: the history itself stays on the device. Shared-visit reports are visit events leaving the phone, so also declare **App activity > Other actions**: collected, not shared, optional, app functionality (same reports as the precise-location entry above; declaring both is the conservative reading).
- **App activity — App interactions** (from 1.5.0, usage statistics, docs/analytics.md): collected, not shared, purpose Analytics; not linked to an identity (no ID of any kind). Optional? Users can turn it off (card and My visits); check Google's definition, which may mean opt-in only.
- **Photos and precise location in "Add a missing library"**: not collected. The app hands the photo and coordinates to the user's own email app, addressed to Street Library Australia; nothing goes through our server, and sending is the user's action (Play's user-initiated sharing exception). The camera photo stays in the app's cache.
- **App info and performance — crash logs and diagnostics**: collected (Sentry) for app functionality/analytics of crashes; not shared for advertising.
- **Device or other IDs**: not collected (Sentry has `sendDefaultPii` off and IP storage disabled).
- Data encrypted in transit: yes (HTTPS). Users can request deletion: crash reports via the contact address.

## D10 — Closed testing (the long pole)

New personal Play developer accounts must run a closed test with **at least 12 testers, opted in continuously for 14 days**, before production access. If the count drops below 12, the clock resets. Google also checks testers actually use the app. Organisation accounts are exempt, but need a D-U-N-S number — not worth it here.

Plan:
- Re-contact Street Library Australia. Ask for:
  1. A small group of volunteer testers (library stewards would be ideal real-world testers).
  2. Their blessing for the app using their public library data, and whether they'd prefer a supported data feed over the website endpoint.
  3. Whether they're happy with how the app is described/branded.
- Aim for 15–20 testers so drop-outs don't reset the clock.
- Start the closed test as soon as Phase 1 is stable; build the server while the 14 days run.
- Fallbacks: friends/family, local community groups; paid "tester" services are a last resort and risky given Google's engagement checks.

### Testers and feedback (decided 2026-10-09)

- **Opt-in: a Google Group**, `novel-route-testers@googlegroups.com`, added as the closed track's tester list. Testers join and leave themselves and we never hold a list of addresses. Settings: anyone can join (no approval wait; the group can't be misused since only managers post and members are hidden), members hidden from each other, only managers can post (so the group can carry the odd update and the survey, nothing else).
- **Joining:** https://novelroute.app/testing explains the three steps (join the group, opt in at `https://play.google.com/apps/testing/app.novelroute`, install), what to try, and how to leave. The site's "Help us test" button points there.
- **Feedback channels:** Sentry for crashes (automatic); in-app *Send feedback* in the map key (email to hello@novelroute.app with app version, build and phone model, never location: `apps/mobile/src/feedback.ts`); the Play testing feedback channel, set to hello@novelroute.app; one five-question Google Form about a week in, sent through the group.
- **Privacy:** tester reports can mention where people live, so they're triaged privately; GitHub issues are written up in our own words.

---

## Work phases

### Phase 1 — Foundations
- [x] Finish D6 store and trade mark checks (no clashes found)
- [x] Update `app.json`: `name` "Novel Route", `slug` `novel-route`, `android.package` / `ios.bundleIdentifier` `app.novelroute`; remove duplicate permissions
- [x] `package.json` name and README renamed
- [x] Old EAS project ID removed from `app.json`
- [x] `eas init`: new `novel-route` EAS project (owner `ausshb`)
- [x] Rename the GitHub repo (`nicholasnelson/novel-route`)
- [x] Upgrade to the current stable Expo SDK (57)
- [x] Fix `start` script (`expo start`); add `typecheck`, lint (`eslint-config-expo`), tests (`jest-expo`)
- [x] `expo-sqlite` storage layer (no import of pre-SQLite data: the app ID changed, so old installs are a separate app)
- [x] Visit log (visit-log.md), including migration of existing visited IDs and `sl:` ID prefix
- [x] Mapbox account and dedicated public token (in `.env.local`, not in git)
- [x] Token as an EAS env var (all environments, plaintext)
- [x] Mapbox usage alerts (maps.md)
- [x] Map spike on the emulator: 3,000 points, freshness colours, clustering, taps
- [ ] Repeat the map check on a real mid-range Android phone
- [x] Replace WebView/Leaflet with `LibraryMap` on `@rnmapbox/maps`; remove `react-native-webview`
- [x] Strip/decode HTML in excerpts (`<br />`, entities)
- [x] Fetch hardening: `res.ok`, timeouts, user-visible offline/error state
- [x] Error boundary
- [x] Crash reporting: Sentry (EU region, errors only, no IPs/PII, location scrubbed on device, disabled in dev builds)
- [x] `SENTRY_AUTH_TOKEN` in EAS (preview + production) so builds upload source maps
- [x] Monitoring in code: `/v1/health` 503 on upstream failure, server errors and seed cron check-ins to Sentry, app sync failures (docs/monitoring.md)
- [x] Monitoring setup in Sentry (docs/monitoring.md "One-off setup"): server project + `SENTRY_DSN` secret, uptime monitor on `/v1/health`, alert rules on every new or regressed issue, `seed-cron` alerts, Spike Protection
- [ ] Play Console Android vitals emails; domain auto-renew check (docs/monitoring.md step 4)
- [x] App spike alert rule in Sentry, before public release (docs/monitoring.md step 3)
- [x] "About" screen: privacy policy link, data source disclaimer (in the map key; Mapbox attribution stays on the map itself)

### Phase 2 — Closed testing (≥14 days)
- [x] Play Console app created; Play App Signing with EAS-managed keystore (local builds use the same EAS key)
- [x] Landing page and privacy policy live at https://novelroute.app (`apps/site`, Cloudflare)
- [x] API at https://api.novelroute.app; EAS `EXPO_PUBLIC_API_URL` points there
- [x] Set up `hello@novelroute.app` (Cloudflare Email Routing → Gmail; used on the site and in the policy)
- [x] Privacy policy URL in Play Console (also linked from the app's map key)
- [x] Update the privacy policy when the server replaces the direct Street Library calls
- [x] Data safety form (updated for shared visits 2026-11-10), content rating questionnaire, store listing (icon, screenshots, feature graphic)
- [x] Confirm target API level and 16 KB page size compliance with the upgraded SDK (build 8: target and compile SDK 36, min 24; all 40 64-bit native libraries 16 KB aligned; checked 2026-10-17)
- [x] Google Group `novel-route-testers` created (settings above)
- [x] Google Group set as the closed track's testers (2026-10-09)
- [x] Testers page (https://novelroute.app/testing) and in-app *Send feedback*
- [ ] Play testing feedback channel set to hello@novelroute.app
- [x] ~~Week-one survey~~ dropped: feedback collected individually from testers instead (2026-11-10)
- [x] Closed test track live with ≥12 opted-in testers for 14 days (production access available 2026-11-10)
- [x] Street Library Australia's OK for the app and its use of their data (2026-11-10)

### Phase 3 — Server (in parallel with Phase 2)
- [x] Monorepo: `apps/mobile`, `apps/server`, `apps/site`, `packages/shared`
- [x] Build MVP server (server.md): Hono on Workers + D1, tested locally against the real Street Library endpoint
- [x] App uses the server when `EXPO_PUBLIC_API_URL` is set; direct Street Library client otherwise (dev)
- [x] CI: typecheck, lint, tests and Worker bundle on every push (`.github/workflows/ci.yml`)
- [x] Deployed to `https://novel-route-api.novel-route-server.workers.dev`; Street Library accepts requests from Cloudflare
- [x] Privacy policy updated for the server as data source
- [x] `EXPO_PUBLIC_API_URL` set in EAS preview/production
- [x] Ship server-backed build to the closed test track (build 5, 2026-10-09)

### Phase 4 — Production
- [ ] Check Mapbox usage against the free tier before launch
- [x] `eas submit` service account configured (2026-11-10): Google Cloud project `novel-route`, service account `eas-submit` with Play Console access to Novel Route only (release to testing tracks, nothing for production); its key is stored only in EAS credentials. `submit.production` sends to the **internal** track as a **draft**, so nothing reaches testers until it's rolled out in Play Console. From WSL: `eas submit -p android --profile production --path ~/builds/<file>.aab`.
- [ ] Production release

---

## Versions

- **Version name** (`version` in `apps/mobile/app.json`, shown in the Play Store and in the feedback email): bumped by hand for every build that goes to testers or users, from 1.0.1 onwards (2026-10-14). Bug fixes bump the last number (1.0.2), bigger changes the middle one (1.1.0).
- **Build number** (Android version code, the number in brackets in "1.0.1 (9)"): raised automatically by EAS for every build, including local and failed ones, so it can skip numbers. Play only needs it to go up.

## Local builds

The EAS free plan includes 15 Android cloud builds a month (resetting on the 1st). Release builds can also be made locally in WSL (Ubuntu) with `eas build --local`, which uses the same signing key and remote build numbers as cloud builds but not the allowance:

- One-off: `bash scripts/wsl-build-setup.sh` in WSL (Node 22, eas-cli, Java 17 and the Android SDK, all under `$HOME`), then `eas login` in WSL.
- Each build: `bash scripts/wsl-build.sh` in WSL. It builds the latest commit on `main` of the Windows checkout (commit first) and copies the `.aab` to Windows Downloads.
- EAS "secret" variables aren't available locally, so the Sentry auth token comes from `~/.config/novel-route/build.env` (`export SENTRY_AUTH_TOKEN=…`, `chmod 600`). Without it the build works, but its source maps aren't uploaded and Sentry stack traces from it stay minified.

## Reference: facts established so far

From a live call to the Street Library endpoint (2026-10-07, Adelaide CBD):
- Returns at most **200** libraries, nearest first. In Adelaide CBD the 200th was 12.2 km away. There is no radius parameter.
- IDs are stable WordPress post IDs (`"45760"`).
- `latitude`/`longitude` are strings; `distance` is km.
- `excerpt` contains HTML (`<br />`) and typographic characters.
- Nonce endpoint returns `{"success":true,"data":{"nonce":"…"}}`.
