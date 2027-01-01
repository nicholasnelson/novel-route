# Phone backup

Visits live only on the phone ([visit-log.md](./visit-log.md)). If the phone backs up to a Google
account (Android's Auto Backup, the person's own setting), the app's database goes with it and comes
back when the app is reinstalled or set up on a new phone. Since 1.8.1.

## What is backed up

Only `files/SQLite/`, where expo-sqlite keeps `novelroute.db`: visits, settings and opt-outs, which
hints were seen, and the library list (a few MB in all). The folder is included rather than the one
file, because recent changes can still be in `novelroute.db-wal` when Android closes the app to back
it up.

Everything else stays out, above all Mapbox's map cache (`files/.mapbox/`). Google skips an app's
cloud backup **completely** once it passes 25 MB, and the map cache alone can do that. It downloads
again as the map is used.

The map cache stays where Mapbox puts it. Moving it to Android's cache folder would also keep it out,
but Android may then clear it at any time, and the map would load from the network more often (each
tile is a Mapbox request). So "User data" in Android's storage screen still counts it, and can be
over 25 MB with a working backup.

The rules are in `apps/mobile/plugins/backup-rules/`, put in the Android project by
`apps/mobile/plugins/withBackupRules.js`. There are two files because Android 11 and lower read
`fullBackupContent`, and Android 12 and higher `dataExtractionRules`, which has a section each for
cloud backup and phone-to-phone transfer. They use `<include>`, so a library that starts storing
something new isn't backed up by accident. Anything of ours that should survive a reinstall belongs
in the database.

## After a restore

`store/restore.ts` notices that the database came from another install: it remembers the install
time, which updates keep and a reinstall or new phone changes. Before anything is sent, it then:

- marks visit reports still waiting in the backup as sent. The old install most likely sent them
  after the backup was made, and the server would count them twice. The cost is that a report that
  really was unsent is lost; the visit itself stays.
- drops usage statistics still waiting, for the same reason.

Opt-outs ("Share what I find", "Help improve Novel Route"), seen hints and the one-time review
request are kept. The library list and last-seen dates are refreshed on their usual schedule.

A backup made by 1.8.0 or earlier has no install time in it, so reports waiting in one of those can
be sent once more.

## Testing

**On your own phone, safe:** ask for a backup now. This only makes a backup, in your Google account.

```sh
adb shell bmgr backupnow app.novelroute
```

`Success` means it fits. `Size quota exceeded` means it's over 25 MB (expected before 1.8.1 on a
phone that has used the map a lot).

**A real restore, on an emulator or spare phone only:** it uninstalls the app, so anything that
wasn't backed up is gone. Install the app from Play, open it, mark a visit, turn "Share what I find"
off and look around the map, then close it and run:

```sh
scripts/restore-test.sh
```

It backs up to Android's local test store (nothing goes to Google), uninstalls, reinstalls the same
build and switches the phone back to its usual backup. Open the app: the visit is there, sharing is
still off, and the first-run hints don't come back. The script refuses to run on anything but an
emulator unless you pass `--spare-phone`.
