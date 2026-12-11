# Release pipeline

How a change goes from an approved request to closed testers. Set up
2026-12-11. Nic approves twice: the design, and the internal build before it
goes to closed testing.

## The flow

1. **Request.** Nic gives a feature request, or approves one that came in from
   a user.
2. **Design.** Claude adds an HTML mockup under `docs/ux/` and a section in
   `docs/ux.md`, as for earlier screens. **Gate 1: Nic approves the design.**
3. **Build the change.** Claude works on a `claude/...` branch, bumps
   `version` in `apps/mobile/app.json` (the build number is set by EAS), and
   opens a pull request so CI runs.
4. **Internal release.** From that branch:

   ```sh
   cd apps/mobile
   npx eas-cli workflow:run .eas/workflows/internal-release.yml -F message="1.7.0: <feature>"
   ```

   This builds in Expo's cloud (one of the 15 free Android builds a month) and
   sends the build to the Play **internal testing** track as a completed
   release, so internal testers can install it straight away.
5. **Nic tests it.** **Gate 2: Nic approves the internal build.**
6. **Promote to closed testing.** Only after Nic's yes:

   ```sh
   cd apps/mobile
   npx eas-cli workflow:run .eas/workflows/promote-closed.yml -F version_code=<code>
   ```

   This moves that exact build from internal to the closed (alpha) track.
   Google reviews closed-track changes before testers get them. Add
   `-F dry_run=true` to check the change with Google without making it.
   Started without inputs (for example from the Expo dashboard or Expo's MCP
   tools), it promotes the newest internal build, so only start it after the
   approval.

   To check the key without any risk, run
   `.eas/workflows/check-promote-key.yml`, which is always a dry run.
7. **Wrap up.** Merge the pull request and add the release to
   `docs/testing-log.md`.

## Pieces

| Piece | Where |
| --- | --- |
| Build and send to internal | `apps/mobile/.eas/workflows/internal-release.yml` |
| Promote internal to closed | `apps/mobile/.eas/workflows/promote-closed.yml` |
| Promotion script | `apps/mobile/scripts/play-promote.mjs` (Play Developer API, no packages) |
| Upload key | The `eas-submit` service account's key held in Expo credentials, used by `eas submit` |
| Promotion key | `GOOGLE_PLAY_PROMOTE_KEY`, an Expo file variable (production, secret): a second JSON key for the same `eas-submit` service account |

The `eas-submit` service account (Google Cloud project `novel-route`) can
release to testing tracks only, so neither key can touch production.

## Running the promotion by hand

The script also runs on its own, for example from WSL:

```sh
GOOGLE_PLAY_PROMOTE_KEY=/path/to/key.json node apps/mobile/scripts/play-promote.mjs --version-code 26 --dry-run
```

Options: `--from internal` (default), `--to alpha` (default),
`--version-code N` (default: newest build on the `--from` track), `--dry-run`.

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
