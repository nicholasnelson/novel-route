#!/usr/bin/env bash
set -euo pipefail
api=$1
sudo chmod 666 /dev/kvm
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
printf '%s\n' "$ANDROID_HOME/platform-tools" "$ANDROID_HOME/emulator" >> "$GITHUB_PATH"
img="system-images;android-$api;google_apis;x86_64"
# No licence is accepted here: this fails if the runner image hasn't already done so.
sdkmanager --install emulator platform-tools "$img" </dev/null >/dev/null
echo no | avdmanager create avd -n t -k "$img" -d pixel_5 --force >/dev/null
nohup emulator -avd t -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 4096 >/tmp/emu.log 2>&1 &
timeout 300 adb wait-for-device
timeout 300 bash -c 'until [ "$(adb shell getprop sys.boot_completed | tr -d "\r")" = 1 ]; do sleep 3; done'
adb shell getprop ro.build.fingerprint
