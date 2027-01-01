# Release pipeline

How a change goes from an approved request to open testers and then
production. Set up 2026-12-11. Nic approves each step: the design, the
internal build before it goes to open testing, and production.

Tracks (since 2027-01-02, after production access): **internal** (Nic, Jess,
maybe family) → **open testing** (Play's `beta` track, anyone who joins) →
**production**. Closed testing (`alpha`) was only needed for production
access and is no longer used.

## The flow

1. **Request.** Nic gives a feature request, or approves one that came in from
   a user.
2. **Design.** Claude adds an HTML mockup under `docs/ux/` and a section in
   `docs/ux.md`, as for earlier screens. **Gate 1: Nic approves the design.**
3. **Build the change.** Claude works on a `claude/...` branch, bumps
   `version` in `apps/mobile/app.json` (the build number is set by EAS),
   writes short release notes for that version in
   `apps/mobile/release-notes/<version>.txt` (plain words, at most 500
   characters; a test fails CI without them), and opens a pull request so CI
   runs. Every release carries notes (Nic, 2027-01-01).
4. **Internal release.** From that branch:

   ```sh
   cd apps/mobile
   npx eas-cli workflow:run .eas/workflows/internal-release.yml -F message="1.7.0: <feature>"
   ```

   This builds in Expo's cloud (one of the 15 free Android builds a month) and
   sends the build to the Play **internal testing** track as a completed
   release, so internal testers can install it straight away.
5. **Nic tests it.** **Gate 2: Nic approves the internal build.**
6. **Promote to open testing.** Only after Nic's yes:

   ```sh
   cd apps/mobile
   npx eas-cli workflow:run .eas/workflows/promote-open.yml -F version_code=<code>
   ```

   This moves that exact build from internal to the open testing (beta) track,
   with the release notes from `release-notes/<version>.txt` in the store
   listing's default language. It stops if that file is missing.
   Google reviews testing-track changes before testers get them. Add
   `-F dry_run=true` to check the change with Google without making it.
   Started without inputs (for example from the Expo dashboard or Expo's MCP
   tools), it promotes the newest internal build, so only start it after the
   approval.

   To check the key without any risk, run
   `.eas/workflows/check-promote-key.yml`, which is always a dry run.
7. **Wrap up.** Merge the pull request and add the release to
   `docs/testing-log.md`.
8. **Production.** Only after Nic's yes. The service account can't release to production, so Nic
   promotes in Play Console and pastes the same `release-notes/<version>.txt`
   text into the release notes box.

## Pieces

| Piece | Where |
| --- | --- |
| Build and send to internal | `apps/mobile/.eas/workflows/internal-release.yml` |
| Promote internal to open testing | `apps/mobile/.eas/workflows/promote-open.yml` |
| Promotion script | `apps/mobile/scripts/play-promote.mjs` (Play Developer API, no packages) |
| Release notes | `apps/mobile/release-notes/<version>.txt`, sent by the promotion script |
| Upload key | The `eas-submit` service account's key held in Expo credentials, used by `eas submit` |
| Promotion key | `GOOGLE_PLAY_PROMOTE_KEY`, an Expo file variable (production, secret): a second JSON key for the same `eas-submit` service account |

The `eas-submit` service account (Google Cloud project `novel-route`) can
release to testing tracks only, so neither key can touch production.

## Running the promotion by hand

The script also runs on its own, for example from WSL:

```sh
GOOGLE_PLAY_PROMOTE_KEY=/path/to/key.json node apps/mobile/scripts/play-promote.mjs --version-code 26 --dry-run
```

Options: `--from internal` (default), `--to beta` (default; `alpha` is closed testing),
`--version-code N` (default: newest build on the `--from` track), `--dry-run`,
`--no-notes` (promote without release notes; otherwise it stops when
`release-notes/<version>.txt` is missing and the release has none),
`--language xx-XX` (the notes' language; default: the listing's default language from Play).

## Local builds

`scripts/wsl-build.sh` still works for local builds that save cloud builds.
Upload a local `.aab` with
`eas submit -p android --profile production --path <file>.aab`, then promote
as in step 6.

## Notes

- `eas submit` can't move a build that is already on Play to another track
  (it fails with "version code was already uploaded"), which is why
  promotion uses the Play Developer API.
- Never commit a key file. `.gitignore` blocks the usual names.

## Code optimisation (R8)

Release builds run R8, Android's code shrinker, renamer and optimiser.
`app.json` turns on shrinking (`enableMinifyInReleaseBuilds`), and since 1.8.2
`plugins/withR8Optimisation.js` turns on the optimising step, which Expo's
template leaves off: it uses Android's old rules file, `proguard-android.txt`,
which contains `-dontoptimize`. From 15 February 2027 Google Play wants at
least 25% each for shrinking, obfuscation and optimisation from apps with more
than 10 MB of DEX
([product requirements](https://support.google.com/googleplay/android-developer/answer/18852573)).
Play Console > App bundle explorer shows the figures for each build.

Measured on the same code, 2027-01-02:

| | DEX | Optimised | Shrunk | Obfuscated |
| --- | --- | --- | --- | --- |
| Without the plugin (1.8.1 and before) | 12.3 MB | 0% | 79% | 79% |
| With it | 8.8 MB | 64% | 64% | 64% |

The last two percentages fall because the code that's left is smaller, while
the code the libraries' keep rules protect stays the same size.

- The plugin edits `android/app/build.gradle` during prebuild. It stops the
  build if Expo's template no longer names a rules file it knows, and its test
  runs it on the template in the installed `expo` package, so an Expo upgrade
  that changes the template fails CI first.
- Android Gradle plugin 9 drops the old file. Once Expo's template uses
  `proguard-android-optimize.txt` itself, the plugin does nothing and can be
  deleted.
- R8 can remove or change code that is only reached by name, from native code
  or from JavaScript. That shows up only in a release build, and CI builds
  none. **After a change to R8 settings, or an Expo, React Native or Mapbox
  upgrade, run this on a phone with the internal testing build:**

  1. Install it over the version before, open it, then close it fully and open
     it again. Visits from before are still there.
  2. Map: it draws, zooms and turns, groups split into markers, and tapping a
     marker opens its card.
  3. Location: allow it when asked; the dot appears and the map goes to it.
  4. Mark a visit and change its date with the date picker. Close the app fully
     and open it again: the visit is still there.
  5. Plan a walk and start it: the route draws.
  6. Add a missing library: the camera opens, and the email draft has the photo
     and the place. Don't send it.
  7. ••• menu: search for a town, Share, and Send feedback all open.
  8. Turn on dark mode and turn the phone sideways.
  9. Sentry (`novel-route-mobile`): no new crash for the version, and Play
     Console > Android vitals is clear after a day.

  The rating sheet shows once per install, on the first open after the third
  visit, and Google may choose not to show it. So check that nothing breaks at
  that point, not that it appears.

## Server and site

The API (`apps/server`) and the website (`apps/site`) deploy themselves from
GitHub Actions (`.github/workflows/deploy.yml`, set up 2026-12-14). Merging to
main is the approval: Claude merges only when Nic says so.

1. A push to main runs CI first. Nothing deploys unless it passes.
2. The server deploys when `apps/server/`, `packages/` or the lockfile
   changed: new D1 migrations are applied, then `wrangler deploy`. The site
   deploys when `apps/site/`, `packages/` or the lockfile changed (its browser
   scripts bundle `packages/shared`; `wrangler deploy` builds them first).
3. Each deploy then checks the live site (`/v1/config` and `/v1/snapshot` for
   the API, the home page for the site) and fails the run if either is wrong.
4. **Rollback:** Cloudflare dashboard > Workers & Pages > the Worker >
   Deployments, then roll back to the previous version. A migration is not
   rolled back with it (D1 Time Travel can restore the database).

To deploy main without a new commit (for example after changing a secret), use
**Run workflow** on the Deploy workflow in the Actions tab and pick server,
site or both.

Setup:

- GitHub environment `production`, limited to the `main` branch. Its
  secrets: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Pull requests
  never run in it, so they can't read the token.
- The token: Cloudflare dashboard > My Profile > API Tokens, "Edit Cloudflare
  Workers" template, plus Account > D1 > Edit. Account resources: only this
  account; zone resources: only `novelroute.app`; with an expiry date (renew
  it before then, or deploys start failing).
- Branch protection on main: the CI `check` must pass before a merge.
- Secrets used by the Worker itself (`SENTRY_DSN`) stay in Cloudflare and are
  kept across deploys.

