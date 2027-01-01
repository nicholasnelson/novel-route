# Release notes

One file per app version, named after `version` in `app.json` (`1.8.0.txt`).
Plain text in the store listing's default language, at most 500 characters
(Google Play's limit). Short and plain: what's new for the person using the
app, not how it was built.

`scripts/play-promote.mjs` sends the file for the build's version when it
promotes a build, and stops if there's none. A test
(`src/__tests__/releaseNotes.test.ts`) fails CI when the current version has
no notes or they're too long. For a production release made by hand in Play
Console, paste the same file's text.
