#!/usr/bin/env bash
# Backs up Novel Route, uninstalls it and reinstalls it, to check that visits come back
# (docs/backup.md). It DELETES the app's data on the phone: use an emulator or a spare phone.
set -euo pipefail

PKG=app.novelroute
LOCAL=com.android.localtransport/.LocalTransport

if [[ "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" != 1 && "$(adb shell getprop ro.boot.qemu | tr -d '\r')" != 1 && "${1:-}" != --spare-phone ]]; then
  echo "This uninstalls the app and could lose your visits. On a spare phone, run it with --spare-phone." >&2
  exit 1
fi

apks=$(mktemp -d)
paths=$(adb shell pm path "$PKG" | tr -d '\r' | sed 's/^package://') || { echo "$PKG isn't installed." >&2; exit 1; }
i=0
while read -r path; do
  i=$((i + 1))
  adb pull "$path" "$apks/$i.apk" </dev/null >/dev/null
done <<<"$paths"

before=$(adb shell bmgr list transports | tr -d '\r' | sed -n 's/^  \* //p')
cleanup() {
  [[ -n "$before" ]] && adb shell bmgr transport "$before" >/dev/null
  return 0
}
trap cleanup EXIT

adb shell bmgr enable true
adb shell bmgr transport "$LOCAL" | grep -q "Selected transport" || { echo "Couldn't switch to the local test store." >&2; exit 1; }
adb shell settings put secure backup_local_transport_parameters 'is_encrypted=true'

# The system leaves apps on screen alone.
adb shell input keyevent KEYCODE_HOME
sleep 2
result=$(adb shell bmgr backupnow "$PKG" | tr -d '\r')
echo "$result"
# Stop before uninstalling unless the backup worked.
grep -qF "Package $PKG with result: Success" <<<"$result" || { echo "The backup failed, so nothing was uninstalled." >&2; exit 1; }

adb shell pm uninstall --user 0 "$PKG"
adb install-multiple -t --user 0 "$apks"/*.apk
echo "Done. Open Novel Route and check your visit, and that sharing is still off. APK copies: $apks"
